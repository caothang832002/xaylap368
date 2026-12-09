// PL-66 (CHUA-DOI-CHIEU, Issue #37, docs/55 mục 4.6 và 4.10): đọc XML hóa đơn điện tử đầu vào.
// Cô lập ở tệp này. Cấu trúc theo Thông tư 78/2021/TT-BTC và Quyết định 1450/QĐ-TCT đang dùng rộng rãi
// (HDon/DLHDon/TTChung, NDHDon, TToan). Chưa đối chiếu văn bản gốc trong docs/van-ban-goc/.
// Không kiểm chữ ký số, không tra cứu mã cơ quan thuế, không kết luận hóa đơn hợp pháp.
// Tiền lưu số nguyên đồng. Phần lẻ làm tròn nửa lên (xa 0) và ghi cảnh báo — quy tắc làm tròn của hợp đồng không áp vào tệp XML.
import { XMLParser, XMLValidator } from 'fast-xml-parser';

export const EINVOICE_PARSER_CODE = 'TT78-1450';
export const EINVOICE_LEGAL_STATUS = 'CHUA-DOI-CHIEU';
const LEGAL_NOTE = 'Đọc theo cấu trúc TT78/2021 và QĐ 1450/QĐ-TCT đang dùng rộng rãi. Chưa đối chiếu văn bản gốc (PL-66, Issue #37). Không kết luận hóa đơn hợp pháp, không tra cứu cơ quan thuế, không kiểm chữ ký số.';

export interface ParsedEInvoiceLine {
  stt: number;
  ten: string;
  donVi: string | null;
  soLuong: string;
  donGia: string;
  thanhTien: string;
  thueSuat: string | null;
}

export interface ParsedEInvoice {
  kyHieu: string;
  so: string;
  ngay: string;
  tienTe: string;
  nguoiBan: { ten: string; mst: string; diaChi: string | null };
  nguoiMua: { ten: string | null; mst: string | null };
  tienHang: string;
  tienThue: string;
  tongTien: string;
  soTienBangChu: string | null;
  maCoQuanThue: string | null;
  dong: ParsedEInvoiceLine[];
}

export interface EInvoiceParseResult {
  hopLe: boolean;
  maBoDoc: typeof EINVOICE_PARSER_CODE;
  trangThaiPhapLy: typeof EINVOICE_LEGAL_STATUS;
  loi: string[];
  canhBao: string[];
  hoaDon: ParsedEInvoice | null;
}

type XmlNode = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
  processEntities: false,
  removeNSPrefix: true,
  isArray: (name) => name === 'HHDVu' || name === 'LTSuat',
});

function asNode(value: unknown): XmlNode | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as XmlNode;
}

function findFirst(node: unknown, name: string): XmlNode | null {
  const current = asNode(node);
  if (!current) return null;
  if (name in current) {
    const value = current[name];
    if (Array.isArray(value)) return asNode(value[0]);
    return asNode(value);
  }
  for (const value of Object.values(current)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = findFirst(item, name);
        if (found) return found;
      }
    } else {
      const found = findFirst(value, name);
      if (found) return found;
    }
  }
  return null;
}

/** Chữ của một thẻ. Thẻ có thuộc tính thì fast-xml-parser để chữ ở `#text`. */
function scalarText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (value && typeof value === 'object' && !Array.isArray(value) && '#text' in value) return scalarText((value as XmlNode)['#text']);
  return null;
}

function text(node: XmlNode | null, key: string): string | null {
  if (!node) return null;
  return scalarText(node[key]);
}

function childList(node: XmlNode | null, key: string): XmlNode[] {
  if (!node) return [];
  const value = node[key];
  if (Array.isArray(value)) return value.map(asNode).filter((item): item is XmlNode => item !== null);
  const one = asNode(value);
  return one ? [one] : [];
}

/** Số tiền VND trong XML: không phân tách nghìn; dấu chấm hoặc phẩy là phần thập phân. Làm tròn nửa lên. */
export function parseVnd(raw: string): { dong: bigint; lamTron: boolean } | { loi: string } {
  const textValue = raw.trim().replace(/\s/g, '');
  if (!textValue) return { loi: 'Thiếu số tiền.' };
  const negative = textValue.startsWith('-');
  const body = negative ? textValue.slice(1) : textValue;
  if (body.includes(',') && body.includes('.')) return { loi: `Số tiền "${raw}" vừa có dấu chấm vừa có dấu phẩy.` };
  const separator = body.includes(',') ? ',' : body.includes('.') ? '.' : null;
  const pieces = separator ? body.split(separator) : [body];
  if (pieces.length > 2) return { loi: `Số tiền "${raw}" không phải số nguyên đồng.` };
  const whole = pieces[0] ?? '';
  const frac = pieces[1] ?? '';
  if (!/^\d+$/.test(whole) || (frac && !/^\d+$/.test(frac))) return { loi: `Số tiền "${raw}" không phải số.` };
  let dong = BigInt(whole || '0');
  const lamTron = frac.length > 0 && /[1-9]/.test(frac);
  if (frac && Number(frac[0]) >= 5) dong += 1n;
  if (negative) dong = -dong;
  return { dong, lamTron };
}

function money(raw: string | null, label: string, errors: string[], warnings: string[]): bigint | null {
  if (!raw) {
    errors.push(`Thiếu ${label}.`);
    return null;
  }
  const parsed = parseVnd(raw);
  if ('loi' in parsed) {
    errors.push(`${label}: ${parsed.loi}`);
    return null;
  }
  if (parsed.lamTron) warnings.push(`${label} có phần lẻ ("${raw}"), đã làm tròn nửa lên thành ${parsed.dong.toString()} đồng.`);
  return parsed.dong;
}

function parseDate(raw: string | null): string | null {
  if (!raw) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const vn = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  const value = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : vn ? `${vn[3]}-${vn[2]}-${vn[1]}` : null;
  if (!value) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.toISOString().slice(0, 10) === value ? value : null;
}

function quantityText(raw: string | null): { text: string } | { loi: string } {
  if (!raw) return { text: '0.0000' };
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return { loi: `Số lượng "${raw}" không hợp lệ.` };
  const [whole, frac = ''] = normalized.split('.');
  if (frac.length > 4) return { loi: `Số lượng "${raw}" quá 4 chữ số lẻ.` };
  return { text: `${whole}.${frac.padEnd(4, '0')}` };
}

export function parseEInvoiceXml(source: string): EInvoiceParseResult {
  const warnings = [LEGAL_NOTE];
  const errors: string[] = [];
  const fail = (): EInvoiceParseResult => ({ hopLe: false, maBoDoc: EINVOICE_PARSER_CODE, trangThaiPhapLy: EINVOICE_LEGAL_STATUS, loi: errors, canhBao: warnings, hoaDon: null });
  const xml = source.replace(/^\uFEFF/, '');
  if (xml.length > 2_000_000) {
    errors.push('Tệp XML dài quá 2 MB.');
    return fail();
  }
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) {
    errors.push('Tệp XML có khai báo DOCTYPE hoặc thực thể (ENTITY) nên bị từ chối vì lý do an toàn.');
    return fail();
  }
  if (XMLValidator.validate(xml) !== true) {
    errors.push('Không đọc được tệp XML (tệp hỏng hoặc không đúng định dạng XML).');
    return fail();
  }
  let root: unknown;
  try {
    root = parser.parse(xml);
  } catch {
    errors.push('Không đọc được tệp XML (tệp hỏng hoặc không đúng định dạng XML).');
    return fail();
  }
  const invoice = findFirst(root, 'HDon');
  const data = findFirst(invoice, 'DLHDon') ?? invoice;
  const common = findFirst(data, 'TTChung');
  const body = findFirst(data, 'NDHDon');
  if (!invoice || !common || !body) {
    errors.push('Tệp không có cấu trúc hóa đơn điện tử (thiếu HDon, TTChung hoặc NDHDon).');
    return fail();
  }
  const form = text(common, 'KHMSHDon') ?? '';
  const symbol = text(common, 'KHHDon') ?? '';
  const series = `${form}${symbol}`.trim();
  const number = text(common, 'SHDon');
  const issuedOn = parseDate(text(common, 'NLap'));
  if (!series) errors.push('Thiếu ký hiệu hóa đơn (KHMSHDon, KHHDon).');
  if (!number || !/^\d{1,8}$/.test(number)) errors.push('Thiếu số hóa đơn (SHDon) hoặc số không hợp lệ.');
  if (!issuedOn) errors.push('Ngày lập (NLap) phải là YYYY-MM-DD hoặc DD/MM/YYYY.');
  const currency = (text(common, 'DVTTe') ?? 'VND').toUpperCase();
  if (currency !== 'VND' && currency !== 'VNĐ') errors.push(`Tiền tệ "${currency}" chưa nhập được. Bộ đọc này chỉ nhận VND (PL-66, CHUA-DOI-CHIEU).`);

  const seller = findFirst(body, 'NBan');
  const buyer = findFirst(body, 'NMua');
  const sellerName = text(seller, 'Ten');
  const sellerTax = (text(seller, 'MST') ?? '').replace(/\s/g, '');
  if (!sellerName) errors.push('Thiếu tên người bán.');
  if (!/^\d{10}(-\d{3})?$/.test(sellerTax)) errors.push('Mã số thuế người bán phải là 10 số hoặc 10 số kèm đuôi 3 số.');
  const buyerTax = (text(buyer, 'MST') ?? '').replace(/\s/g, '');
  if (buyerTax && !/^\d{10}(-\d{3})?$/.test(buyerTax)) errors.push('Mã số thuế người mua không đúng dạng 10 số hoặc 13 số.');

  const linesNode = findFirst(body, 'DSHHDVu');
  const rawLines = childList(linesNode, 'HHDVu');
  const payment = findFirst(body, 'TToan');
  const goods = money(text(payment, 'TgTCThue'), 'Tiền hàng (TgTCThue)', errors, warnings);
  const vat = money(text(payment, 'TgTThue'), 'Tiền thuế (TgTThue)', errors, warnings);
  const total = money(text(payment, 'TgTTTBSo'), 'Tổng tiền thanh toán (TgTTTBSo)', errors, warnings);
  if (goods !== null && vat !== null && total !== null && goods + vat !== total) {
    errors.push(`Tổng thanh toán ${total.toString()} không bằng tiền hàng ${goods.toString()} cộng tiền thuế ${vat.toString()}.`);
  }

  const lines: ParsedEInvoiceLine[] = [];
  let lineSum = 0n;
  rawLines.forEach((line, index) => {
    const name = text(line, 'THHDVu');
    const nature = text(line, 'TChat');
    if (nature === '4') return; // dòng ghi chú, không tính tiền — theo cách dùng phổ biến của TT78, CHUA-DOI-CHIEU
    if (!name) {
      errors.push(`Dòng ${index + 1}: thiếu tên hàng hóa, dịch vụ.`);
      return;
    }
    const qty = quantityText(text(line, 'SLuong'));
    if ('loi' in qty) errors.push(`Dòng ${index + 1} (${name}): ${qty.loi}`);
    const price = money(text(line, 'DGia') ?? '0', `Đơn giá dòng ${index + 1}`, errors, warnings);
    const lineTotal = money(text(line, 'ThTien'), `Thành tiền dòng ${index + 1}`, errors, warnings);
    if (!('loi' in qty) && price !== null && lineTotal !== null) {
      lineSum += lineTotal;
      lines.push({
        stt: Number(text(line, 'STT')) || index + 1,
        ten: name,
        donVi: text(line, 'DVTinh'),
        soLuong: qty.text,
        donGia: price.toString(),
        thanhTien: lineTotal.toString(),
        thueSuat: text(line, 'TSuat'),
      });
    }
  });
  if (!lines.length) errors.push('Hóa đơn không có dòng hàng hóa, dịch vụ.');
  if (goods !== null && lines.length && lineSum !== goods) {
    errors.push(`Cộng thành tiền các dòng (${lineSum.toString()}) không bằng tiền hàng (TgTCThue ${goods.toString()}).`);
  }

  if (!/<MCCQT[\s>]/i.test(xml)) warnings.push('Chưa thấy mã của cơ quan thuế (MCCQT). Phần mềm không tra cứu trên hệ thống thuế.');
  if (!/<DSCKS[\s>]/i.test(xml)) warnings.push('Chưa thấy khối chữ ký số (DSCKS). Phần mềm không kiểm chữ ký.');

  if (errors.length || goods === null || vat === null || total === null || !sellerName || !number || !issuedOn) return fail();
  return {
    hopLe: true,
    maBoDoc: EINVOICE_PARSER_CODE,
    trangThaiPhapLy: EINVOICE_LEGAL_STATUS,
    loi: [],
    canhBao: warnings,
    hoaDon: {
      kyHieu: series,
      so: number,
      ngay: issuedOn,
      tienTe: 'VND',
      nguoiBan: { ten: sellerName, mst: sellerTax, diaChi: text(seller, 'DChi') },
      nguoiMua: { ten: text(buyer, 'Ten'), mst: buyerTax || null },
      tienHang: goods.toString(),
      tienThue: vat.toString(),
      tongTien: total.toString(),
      soTienBangChu: text(payment, 'TgTTTBChu'),
      maCoQuanThue: text(invoice, 'MCCQT'),
      dong: lines,
    },
  };
}

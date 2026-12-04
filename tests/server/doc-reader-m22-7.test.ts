// M22-7 (docs/55 mục 3.4, 4.6, 4.7; PL-10, PL-16, PL-17, PL-18, PL-41 — CHUA-DOI-CHIEU): đọc phiếu giao hàng, phiếu cân, hóa đơn — máy chủ.
// Kiểm thử M22 số 11 (trích đúng, tô màu, ghép), 12 (chỉ tạo nháp, vết AiProposal.reviewed), 13 (cảnh báo không chặn), 14 (OCR chưa cấu hình,
// chức năng bị tắt), và phần của số 7 (dịch vụ đọc ngoài), số 15 (phạm vi). Dữ liệu đều là giả lập (data/gia-lap/m22-van-ban-phieu-mau.json).
import { readFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_DOC_PHIEU_CONFIG, extractDocument, mergeDocPhieuConfig, parseVnDate, parseVnMoney, parseVnQuantity, DocPhieuConfigInput } from '../../app/server/src/ai/document-extract.js';
import { buildWarnings, canonicalUnit, conversionFor, matchMaterial, matchSupplier, pickOrder, similarity, type OrderLite } from '../../app/server/src/ai/document-match.js';
import { SimulatedDocumentReader, overrideDocumentReader, type DocumentFile, type DocumentReader } from '../../app/server/src/ai/document-reader.js';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const SAMPLES = JSON.parse(readFileSync(new URL('../../data/gia-lap/m22-van-ban-phieu-mau.json', import.meta.url), 'utf8')) as { mau: Record<'phieuGiao' | 'phieuCan' | 'hoaDon', string[]> };
const fill = (lines: string[], values: Record<string, string>) => lines.map((l) => l.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => values[k] ?? `{{${k}}}`)).join('\n');
const config = DEFAULT_DOC_PHIEU_CONFIG;
const block = (text: string, confidence = 9500, page = 1) => ({ page, text, confidence, box: null });
const blocksOf = (text: string) => text.split('\n').map((t) => block(t));

const BASE = { tenNhaCungCap: 'VẬT LIỆU GIẢ LẬP SỐ 1', maSoThue: '0099000001', soPhieu: 'PG-000123', soDonMua: 'DM-XXX', tenXiMang: 'Xi măng PC40 giả lập', slXiMang: '10,5', giaXiMang: '1.500.000', tienXiMang: '15.750.000', tenCat: 'Cát vàng giả lập', slCat: '20', giaCat: '200.000', tienCat: '4.000.000', congTienHang: '19.750.000', thue: '1.975.000', tongTien: '21.725.000' };

describe('M22-7: trích trường bằng quy tắc cấu hình (hàm thuần, kiểm thử M22 số 11)', () => {
  it('phiếu giao hàng: số phiếu, ngày, mã số thuế, biển số, người giao và các dòng hàng', () => {
    const r = extractDocument(blocksOf(fill(SAMPLES.mau.phieuGiao, BASE)), config);
    expect(r.loai).toBe('PHIEU_GIAO');
    expect(r.truong.soChungTu?.giaTri).toBe('PG-000123');
    expect(r.truong.ngay?.giaTri).toBe('2026-12-05');
    expect(r.truong.maSoThue?.giaTri).toBe('0099000001');
    expect(r.truong.bienSo?.giaTri).toBe('29C-123.45');
    expect(r.truong.nguoiGiao?.giaTri).toBe('Nguyễn Văn Giả');
    expect(r.truong.nhaCungCap?.giaTri).toContain('VẬT LIỆU GIẢ LẬP SỐ 1');
    expect(r.truong.tienHang?.giaTri).toBe('19750000');
    expect(r.truong.thue?.giaTri).toBe('1975000');
    expect(r.truong.tongTien?.giaTri).toBe('21725000');
    expect(r.dong).toHaveLength(2);
    expect(r.dong[0]).toMatchObject({ tenHang: 'Xi măng PC40 giả lập', donVi: 'tấn', soLuong: '10.5000', donGia: '1500000', thanhTien: '15750000' });
    expect(r.dong[1]).toMatchObject({ tenHang: 'Cát vàng giả lập', donVi: 'm3', soLuong: '20.0000', donGia: '200000', thanhTien: '4000000' });
  });

  it('phiếu cân: cả bì, bì, hàng đổi ra kg; "bì" không lẫn với "cả bì"', () => {
    const r = extractDocument(blocksOf(fill(SAMPLES.mau.phieuCan, { tenNhaCungCap: 'VẬT LIỆU GIẢ LẬP SỐ 1', soPhieu: 'PC-0456', caBi: '25.400 kg', bi: '14.900 kg', hang: '10,5 tấn' })), config);
    expect(r.loai).toBe('PHIEU_CAN');
    expect(r.truong.soChungTu?.giaTri).toBe('PC-0456');
    expect(r.truong.ngay?.giaTri).toBe('2026-12-06');
    expect(r.truong.bienSo?.giaTri).toBe('30A-678.90');
    expect(r.truong.canCaBiKg?.giaTri).toBe('25400.0000');
    expect(r.truong.canBiKg?.giaTri).toBe('14900.0000');
    expect(r.truong.canHangKg?.giaTri).toBe('10500.0000');
  });

  it('hóa đơn: ký hiệu, số, ngày, hai mã số thuế (bên bán và bên mua), dòng hàng', () => {
    const r = extractDocument(blocksOf(fill(SAMPLES.mau.hoaDon, { ...BASE, soHoaDon: '0000789' })), config);
    expect(r.loai).toBe('HOA_DON');
    expect(r.truong.kyHieu?.giaTri).toBe('GL26E');
    expect(r.truong.soChungTu?.giaTri).toBe('0000789');
    expect(r.truong.ngay?.giaTri).toBe('2026-12-07');
    expect(r.truong.cacMaSoThue).toEqual(['0099000001', '0099000368']);
    expect(r.truong.maSoThue?.giaTri).toBe('0099000001');
    expect(r.dong.map((d) => d.tenHang)).toEqual(['Xi măng PC40 giả lập', 'Cát vàng giả lập']);
  });

  it('độ tin cậy = độ tin cậy OCR × hệ số khớp mẫu; số lượng mơ hồ ("1.250") và dòng thiếu ô bị giảm; dòng không đọc được được báo', () => {
    const lines = fill(SAMPLES.mau.phieuGiao, { ...BASE, slXiMang: '1.250' }).split('\n');
    const blocks = lines.map((t) => block(t, t.startsWith('1 |') ? 6000 : 9500));
    const r = extractDocument(blocks, config);
    expect(r.truong.soChungTu?.doTinCay).toBe(9500);
    // Tên đơn vị lấy từ dòng tiêu đề in sẵn (không có từ khóa): hệ số 80%.
    expect(r.truong.nhaCungCap?.doTinCay).toBe(7600);
    expect(r.dong[0]!.soLuong).toBe('1250.0000');
    expect(r.dong[0]!.doTinCay.soLuong).toBe(3600); // 6000 × 60% (mơ hồ hàng nghìn)
    expect(r.dong[0]!.doTinCay.ten).toBe(6000);
    expect(r.dong[1]!.doTinCay.ten).toBe(9500);
    const broken = extractDocument([...blocks.slice(0, 10), block('3 | Đá dăm giả lập'), ...blocks.slice(10)], config);
    expect(broken.dongKhongDoc).toEqual(['3 | Đá dăm giả lập']);
    expect(broken.dong).toHaveLength(2);
  });

  it('số, ngày, tiền kiểu Việt Nam', () => {
    expect(parseVnMoney('1.250.000 đ')).toBe('1250000');
    expect(parseVnMoney('1,250,000')).toBe('1250000');
    expect(parseVnMoney('12a')).toBeNull();
    expect(parseVnQuantity('12,5')).toEqual({ value: '12.5000', ambiguous: false });
    expect(parseVnQuantity('12.5')).toEqual({ value: '12.5000', ambiguous: false });
    expect(parseVnQuantity('1.250')).toEqual({ value: '1250.0000', ambiguous: true });
    expect(parseVnQuantity('1.250,5')).toEqual({ value: '1250.5000', ambiguous: false });
    expect(parseVnDate('Ngày 05 tháng 12 năm 2026')).toBe('2026-12-05');
    expect(parseVnDate('05-12-2026')).toBe('2026-12-05');
    expect(parseVnDate('31/02/2026')).toBeNull();
  });

  it('tiêu đề cột, từ khóa là cấu hình: đổi tiêu đề thì đọc được bảng có tiêu đề khác; cấu hình sai bị từ chối', () => {
    const text = ['PHIẾU GIAO HÀNG', 'Mặt hàng | ĐV | Khối lượng giao', 'Cát | m3 | 5'].join('\n');
    expect(extractDocument(blocksOf(text), config).dong).toHaveLength(0);
    const custom = mergeDocPhieuConfig({ tieuDeCot: { donVi: ['dv'], soLuong: ['khoi luong giao'] } });
    expect(extractDocument(blocksOf(text), custom).dong).toMatchObject([{ tenHang: 'Cát', donVi: 'm3', soLuong: '5.0000' }]);
    expect(DocPhieuConfigInput.safeParse({ ...config, nguongDo: 9000, nguongVang: 8000 }).success).toBe(false);
    expect(DocPhieuConfigInput.safeParse({ ...config, mauBienSo: '(' }).success).toBe(false);
    expect(mergeDocPhieuConfig({ nguongVang: 99_999 })).toEqual(config);
  });
});

describe('M22-7: ghép và cảnh báo (hàm thuần, kiểm thử M22 số 11, 13)', () => {
  const materials = [
    { id: 'm1', code: 'XM-PC40', name: 'Xi măng PC40 Hà Tiên', unit: 'tấn', altUnit: 'bao', altFactor: '0.0500' },
    { id: 'm2', code: 'CAT-V', name: 'Cát vàng', unit: 'm3', altUnit: null, altFactor: null },
  ];
  it('vật tư: theo mã trong tên hàng → bí danh (riêng nhà cung cấp thắng chung) → tên gần đúng; không chắc thì để trống', () => {
    expect(matchMaterial('XM-PC40 bao 50kg', materials, [], null, config)).toEqual({ materialId: 'm1', cach: 'MA' });
    const aliases = [
      { materialId: 'm2', normalized: 'cat song loai 1', partnerId: null },
      { materialId: 'm1', normalized: 'cat song loai 1', partnerId: 's1' },
    ];
    expect(matchMaterial('Cát sông loại 1', materials, aliases, 's1', config)).toEqual({ materialId: 'm1', cach: 'BI_DANH' });
    expect(matchMaterial('Cát sông loại 1', materials, aliases, 's2', config)).toEqual({ materialId: 'm2', cach: 'BI_DANH' });
    expect(matchMaterial('Xi măng PC40 Hà Tiên', materials, [], null, config)).toEqual({ materialId: 'm1', cach: 'TEN_GAN_DUNG' });
    expect(matchMaterial('Thép cuộn D10', materials, [], null, config)).toBeNull();
    // Hai vật tư giống nhau ngang nhau: không ghép (ghép sai nguy hiểm hơn không ghép).
    const twins = [{ ...materials[1]!, id: 'a', code: 'C1' }, { ...materials[1]!, id: 'b', code: 'C2' }];
    expect(matchMaterial('Cát vàng', twins, [], null, config)).toBeNull();
    expect(similarity('Xi măng  PC40', 'xi mang pc40')).toBe(10_000);
  });

  it('nhà cung cấp theo mã số thuế rồi tên gần đúng; đơn mua theo số trên phiếu hoặc đơn duy nhất', () => {
    const partners = [{ id: 's1', name: 'Công ty TNHH Vật liệu Giả lập 1', taxCode: '0099000001' }, { id: 's2', name: 'Công ty CP Thép Giả lập', taxCode: null }];
    expect(matchSupplier(['0099000368', '0099000001'], null, partners, config)).toEqual({ id: 's1', cach: 'MA_SO_THUE' });
    expect(matchSupplier([], 'CÔNG TY CP THÉP GIẢ LẬP', partners, config)).toEqual({ id: 's2', cach: 'TEN_GAN_DUNG' });
    expect(matchSupplier([], 'Công ty khác hẳn', partners, config)).toBeNull();
    const line = (id: string) => ({ id, materialId: 'm1', sortOrder: 0, quantity: 100_000n, received: 0n, remaining: 100_000n, unitCost: 1n, directDelivery: false });
    const orders: OrderLite[] = [{ id: 'o1', number: 'DM-0001', supplierId: 's1', lines: [line('l1')] }, { id: 'o2', number: 'DM-0002', supplierId: 's1', lines: [line('l2')] }];
    expect(pickOrder(orders, 's1', 'theo đơn mua DM-0002').order?.id).toBe('o2');
    expect(pickOrder(orders, 's1', 'không ghi số đơn').order).toBeNull();
    expect(pickOrder(orders.slice(0, 1), 's1', 'không ghi số đơn').order?.id).toBe('o1');
    expect(pickOrder(orders, 's2', '').order).toBeNull();
  });

  it('đơn vị: nhóm tương đương; khác đơn vị chính thì dùng quy đổi của danh mục, không có thì người chọn', () => {
    expect(canonicalUnit('m³', config)).toBe(canonicalUnit('khối', config));
    expect(conversionFor('tấn', materials[0]!, config)).toEqual({ factor: '1.0000', canNguoiChon: false });
    expect(conversionFor('bao', materials[0]!, config)).toEqual({ factor: '0.0500', canNguoiChon: false });
    expect(conversionFor('kg', materials[0]!, config)).toEqual({ factor: null, canNguoiChon: true });
  });

  it('cảnh báo (không chặn): vượt đơn mua, lệch đơn giá, tổng tiền khác tổng dòng, phiếu cân lệch, khác nhà cung cấp, trùng', () => {
    const order: OrderLite = { id: 'o1', number: 'DM-0001', supplierId: 's1', lines: [{ id: 'l1', materialId: 'm1', sortOrder: 0, quantity: 100_000n, received: 20_000n, remaining: 80_000n, unitCost: 1_500_000n, directDelivery: false }] };
    const warnings = buildWarnings(
      {
        loai: 'PHIEU_GIAO', soChungTu: 'PG-1', supplierId: 's2', supplierName: 'NCC B', order,
        lines: [{ tenHang: 'Xi măng', donVi: 'tấn', soLuong: 90_000n, donGia: 1_600_000n, thanhTien: 14_400_000n, materialId: 'm1', materialUnit: 'tấn', orderLine: order.lines[0]!, conversion: 10_000n, needsConversion: false }],
        tongTien: null, tienHang: 15_000_000n, thue: null, canCaBi: 25_400_0000n, canBi: 14_900_0000n, canHang: 10_000_0000n,
        trungSo: ['phiếu nhập PN-1'], trungAnh: ['lần đọc abc'], orderSupplierName: 'NCC A',
      },
      config,
    ).map((w) => w.ma);
    expect(warnings.sort()).toEqual(['KHAC_NHA_CUNG_CAP', 'LECH_DON_GIA', 'LECH_TONG_TIEN', 'PHIEU_CAN_LECH', 'TRUNG_MA_BAM_ANH', 'TRUNG_SO_PHIEU', 'VUOT_DON_MUA']);
    // Số khớp hết thì không có cảnh báo.
    const clean = buildWarnings({ loai: 'PHIEU_GIAO', soChungTu: null, supplierId: 's1', supplierName: null, order, lines: [{ tenHang: 'Xi măng', donVi: 'tấn', soLuong: 50_000n, donGia: 1_500_000n, thanhTien: 7_500_000n, materialId: 'm1', materialUnit: 'tấn', orderLine: order.lines[0]!, conversion: 10_000n, needsConversion: false }], tongTien: 8_250_000n, tienHang: 7_500_000n, thue: 750_000n, canCaBi: null, canBi: null, canHang: null, trungSo: [], trungAnh: [], orderSupplierName: null }, config);
    expect(clean).toEqual([]);
  });

  it('sổ AI có ba chức năng đọc phiếu, đủ mục đích, dữ liệu đầu vào, người quyết định, nơi lưu vết', () => {
    for (const code of ['DOC_PHIEU_GIAO', 'DOC_PHIEU_CAN', 'DOC_HOA_DON']) {
      const f = AI_FUNCTIONS.find((x) => x.ma === code);
      expect(f, code).toBeDefined();
      for (const key of ['ten', 'phanHe', 'mucDich', 'duLieuDauVao', 'nguoiQuyetDinh', 'luuVet'] as const) expect(f![key].length, `${code}.${key}`).toBeGreaterThan(10);
    }
  });

  it('bộ giả lập đọc tệp văn bản, tiền tố [60%] đặt độ tin cậy; không nhận ảnh', async () => {
    const file = (content: string, mimeType = 'text/plain'): DocumentFile => ({ fileName: 'a.txt', mimeType, content: Buffer.from(content), page: 2 });
    const result = await SimulatedDocumentReader.readImage(file('dòng một\n[60%] dòng hai\n\n'));
    expect(result.blocks).toMatchObject([{ text: 'dòng một', confidence: 9500, page: 2 }, { text: 'dòng hai', confidence: 6000 }]);
    await expect(SimulatedDocumentReader.readImage(file('x', 'image/png'))).rejects.toThrow(/văn bản/);
  });
});

describe.skipIf(!hasDatabase)('M22-7: đọc phiếu qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let keeper: TestUser;
  let accountant: TestUser;
  let supply: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let po: { id: string; so: string; dong: { id: string }[] };
  let supplierId: string;
  let warehouseId: string;
  let cementId: string;
  let sandId: string;
  const tag = uniq('gl').replace('-', '');
  const taxCode = `00${randomInt(10_000_000, 99_999_999)}`;
  const names = { tenXiMang: `Xi măng PC40 ${tag}`, tenCat: `Cát vàng ${tag}` };
  const supplierName = `VẬT LIỆU ${tag.toUpperCase()}`;
  let seq = 0;

  const values = (extra: Record<string, string> = {}) => ({ ...BASE, ...names, tenNhaCungCap: supplierName, maSoThue: taxCode, soDonMua: po.so, soPhieu: `PG-${tag}-${++seq}`, slXiMang: '10', giaXiMang: '1.500.000', tienXiMang: '15.000.000', slCat: '20', giaCat: '200.000', tienCat: '4.000.000', congTienHang: '19.000.000', thue: '1.900.000', tongTien: '20.900.000', ...extra });
  const send = async (user: TestUser, text: string, status = 201, fileName = `phieu-${++seq}.txt`) => {
    const res = await api(t.app, user).upload(`/du-an/${projectId}/doc-phieu`, Buffer.from(text, 'utf8'), fileName);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const putJson = async (user: TestUser, url: string, body: object, status = 200) => {
    const res = await api(t.app, user).put(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = async (user: TestUser, url: string, body: object | undefined, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const setOcr = (dichVuOcr: string, extra: object = {}) => putJson(admin, '/cau-hinh/doc-phieu', { ...DEFAULT_DOC_PHIEU_CONFIG, dichVuOcr, ...extra });
  const toggle = (code: string, dangBat: boolean) => putJson(admin, `/ai/so-dang-ky/${code}/dang-bat`, { dangBat });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (đọc phiếu)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (đọc phiếu)');
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    supplierId = (await createPartner(t.prisma, `Công ty TNHH ${supplierName}`, ['NHA_CUNG_CAP'])).id;
    await t.prisma.partner.update({ where: { id: supplierId }, data: { taxCode } });
    cementId = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: names.tenXiMang, donVi: 'tấn' })).id;
    sandId = (await post(supply, '/vat-tu', { ma: uniq('CAT'), ten: names.tenCat, donVi: 'm3' })).id;
    warehouseId = (await post(supply, '/kho', { ma: uniq('KHO'), ten: 'Kho giả lập (đọc phiếu)', loai: 'CONG_TRINH', projectId })).id;
    const requisition = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-10-01', dong: [{ vatTuId: cementId, soLuong: '10' }, { vatTuId: sandId, soLuong: '50' }] });
    await post(chief, `/de-xuat-vat-tu/${requisition.id}/gui`, undefined);
    await post(director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {});
    const [reqCement, reqSand] = requisition.dong.map((d: { id: string }) => d.id);
    const order = await post(supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-10-02', nhaCungCapId: supplierId, thueSuatPhanVan: 1000, dong: [{ dongDeXuatId: reqCement, soLuong: '10', donGia: '1500000' }, { dongDeXuatId: reqSand, soLuong: '50', donGia: '200000' }] });
    await post(supply, `/don-mua/${order.id}/trinh`, undefined);
    po = await post(director, `/don-mua/${order.id}/duyet`, {});
  });

  afterAll(async () => {
    for (const code of ['DOC_PHIEU_GIAO', 'DOC_PHIEU_CAN', 'DOC_HOA_DON']) await t.prisma.aiFunctionRegistration.deleteMany({ where: { code } });
    await t.prisma.appSetting.deleteMany({ where: { key: 'docPhieu' } });
    await t?.close();
  });

  it('M22 số 14: dịch vụ OCR chưa cấu hình → báo không khả dụng, API trả lỗi tiếng Việt rõ ràng, vẫn đính kèm ảnh như cũ', async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: 'docPhieu' } });
    const status = await get(keeper, `/du-an/${projectId}/doc-phieu/kha-dung`);
    expect(status.khaDung).toBe(false);
    expect(status.lyDo[0]).toMatch(/Chưa cấu hình dịch vụ đọc chữ/);
    const res = await send(keeper, 'x', 409);
    expect(res.message).toMatch(/Chưa cấu hình dịch vụ đọc chữ \(OCR\)/);
    // Chỉ quản trị sửa cấu hình; người nội bộ xem được.
    await putJson(keeper, '/cau-hinh/doc-phieu', DEFAULT_DOC_PHIEU_CONFIG, 403);
    expect((await get(keeper, '/cau-hinh/doc-phieu')).dichVuOcr).toBe('');
    await setOcr('gia-lap');
    expect((await get(keeper, `/du-an/${projectId}/doc-phieu/kha-dung`)).khaDung).toBe(true);
  });

  it('M22 số 11, 12: đọc phiếu giao → ghép nhà cung cấp (mã số thuế), đơn mua (số trên phiếu), vật tư (tên), dòng đơn mua; CHỈ tạo phiếu nhập NHÁP, không ghi sổ; vết AiProposal', async () => {
    const view = await send(keeper, fill(SAMPLES.mau.phieuGiao, values()));
    expect(view).toMatchObject({ trangThai: 'CHO_KIEM', loai: 'PHIEU_GIAO', soTrang: 1, nhaCungCapId: supplierId, donMuaId: po.id, donMua: { so: po.so }, nhaCungCapDoc: { ma: 'gia-lap', goiRaNgoai: false } });
    expect(view.truong.maSoThue.giaTri).toBe(taxCode);
    expect(view.truong.bienSo.giaTri).toBe('29C-123.45');
    expect(view.dong).toHaveLength(2);
    expect(view.dong[0]).toMatchObject({ tenHang: names.tenXiMang, vatTuId: cementId, cachGhep: 'TEN_GAN_DUNG', dongDonMuaId: po.dong[0]!.id, heSoQuyDoi: '1.0000', soLuongThucNhan: '10.0000' });
    expect(view.dong[1]).toMatchObject({ vatTuId: sandId, dongDonMuaId: po.dong[1]!.id });
    expect(view.canhBao).toEqual([]);
    // Thủ kho không có KHO_XEM_GIA: không thấy giá trong kết quả đọc; kế toán thấy.
    expect(view.dong[0].donGia).toBeNull();
    expect(view.truong.tongTien).toBeUndefined();
    const seen = await get(accountant, `/doc-phieu/${view.id}`);
    expect(seen.dong[0].donGia).toBe('1500000');
    expect(seen.truong.tongTien.giaTri).toBe('20900000');
    // Vết: AiProposal ghi đầu ra AI gốc, không gửi ra ngoài.
    const proposal = await t.prisma.aiProposal.findUnique({ where: { id: view.vetAiId } });
    expect(proposal).toMatchObject({ feature: 'DOC_PHIEU_GIAO', providerCode: 'gia-lap', external: false, reviewedAt: null });

    // Người kiểm sửa: ngày và số lượng thực nhận. Tạo phiếu cần thủ kho xác nhận.
    await putJson(keeper, `/doc-phieu/${view.id}`, { truong: { ngay: '2026-12-05' }, dong: [{ id: view.dong[0].id, soLuongThucNhan: '9,5' }] });
    expect((await post(keeper, `/doc-phieu/${view.id}/tao-phieu-nhap`, { khoId: warehouseId }, 400)).chiTiet[0]).toMatch(/thuKhoXacNhan/);
    const made = await post(keeper, `/doc-phieu/${view.id}/tao-phieu-nhap`, { thuKhoXacNhan: true });
    const voucher = await get(keeper, `/phieu-kho/${made.phieuNhapId}`);
    expect(voucher).toMatchObject({ trangThai: 'NHAP', loai: 'PHIEU_NHAP', nhaCungCapId: supplierId, donMuaId: po.id, khoId: warehouseId });
    expect(voucher.dong.map((d: { soLuong: string; soLuongChungTu: string }) => [d.soLuong, d.soLuongChungTu])).toEqual([['9.5000', '10.0000'], ['20.0000', '20.0000']]);
    expect(await t.prisma.stockEntry.count({ where: { voucherId: made.phieuNhapId } })).toBe(0);
    expect(made.lanDoc).toMatchObject({ trangThai: 'DA_TAO_NHAP', phieuNhapId: made.phieuNhapId });
    // Ảnh phiếu gốc đính kèm vào phiếu nháp, cùng mã băm.
    const attached = await t.prisma.attachment.findMany({ where: { entityType: 'StockVoucher', entityId: made.phieuNhapId } });
    const original = await t.prisma.attachment.findMany({ where: { entityType: 'DocumentExtraction', entityId: view.id } });
    expect(attached.map((a) => a.sha256)).toEqual(original.map((a) => a.sha256));
    // AiProposal.reviewed ghi đúng trường người kiểm đã sửa (số lượng thực nhận không phải trường AI nên không ghi; ngày giống bản AI nên không ghi).
    const reviewed = await t.prisma.aiProposal.findUnique({ where: { id: view.vetAiId } });
    expect(reviewed?.reviewedById).toBe(keeper.id);
    expect(reviewed?.reviewed).toMatchObject({ loaiNhap: 'PHIEU_NHAP', tao: { loai: 'StockVoucher', id: made.phieuNhapId }, cacTruongDaSua: [] });
    // Đã tạo nháp thì không sửa, không tạo lại.
    await putJson(keeper, `/doc-phieu/${view.id}`, { truong: { ngay: '2026-12-06' } }, 409);
    await post(keeper, `/doc-phieu/${view.id}/tao-phieu-nhap`, { thuKhoXacNhan: true }, 409);
  });

  it('M22 số 11, 12: tên in trên phiếu không giống danh mục → người kiểm chọn vật tư → nhớ bí danh → lần sau ghép đúng; reviewed ghi trường đã sửa', async () => {
    const printed = `Cát sông loại 1 ${tag}`;
    const first = await send(keeper, fill(SAMPLES.mau.phieuGiao, values({ tenCat: printed })));
    expect(first.dong[1]).toMatchObject({ tenHang: printed, vatTuId: null, cachGhep: null, dongDonMuaId: null });
    expect(first.canhBao.map((w: { ma: string }) => w.ma)).toContain('CHUA_GHEP');
    // Chưa chọn vật tư thì chưa tạo được phiếu.
    expect((await post(keeper, `/doc-phieu/${first.id}/tao-phieu-nhap`, { thuKhoXacNhan: true }, 400)).chiTiet.join(' ')).toMatch(/Dòng 2: chưa chọn vật tư/);
    expect(await t.prisma.materialAlias.count({ where: { materialId: sandId } })).toBe(0);
    const fixed = await putJson(keeper, `/doc-phieu/${first.id}`, { truong: { soChungTu: 'PG-SUA-1' }, dong: [{ id: first.dong[1].id, vatTuId: sandId }, { id: first.dong[0].id, soLuong: '9' }] });
    expect(fixed.dong[1]).toMatchObject({ vatTuId: sandId, cachGhep: 'NGUOI_CHON', dongDonMuaId: po.dong[1]!.id, heSoQuyDoi: '1.0000' });
    expect(fixed.truong.soChungTu).toMatchObject({ giaTri: 'PG-SUA-1', doTinCay: 10_000, mau: 'XANH', daSua: true });
    expect(await t.prisma.materialAlias.count({ where: { materialId: sandId, partnerId: supplierId } })).toBe(1);
    await post(keeper, `/doc-phieu/${first.id}/tao-phieu-nhap`, { thuKhoXacNhan: true });
    const reviewed = (await t.prisma.aiProposal.findUnique({ where: { id: first.vetAiId } }))!.reviewed as { cacTruongDaSua: { truong: string; giaTriAi: unknown; giaTriNguoi: unknown }[] };
    const edits = Object.fromEntries(reviewed.cacTruongDaSua.map((e) => [e.truong, e]));
    expect(edits.soChungTu).toMatchObject({ giaTriAi: expect.stringContaining('PG-'), giaTriNguoi: 'PG-SUA-1' });
    expect(edits['dong[2].vatTuId']).toMatchObject({ giaTriAi: null, giaTriNguoi: sandId });
    expect(edits['dong[2].dongDonMuaId']).toMatchObject({ giaTriAi: null, giaTriNguoi: po.dong[1]!.id });
    expect(edits['dong[1].soLuong']).toMatchObject({ giaTriAi: '10.0000', giaTriNguoi: '9.0000' });
    expect(edits.ngay).toBeUndefined();
    // Lần sau cùng tên in trên phiếu → ghép theo bí danh, không cần chọn tay.
    const second = await send(keeper, fill(SAMPLES.mau.phieuGiao, values({ tenCat: printed })));
    expect(second.dong[1]).toMatchObject({ vatTuId: sandId, cachGhep: 'BI_DANH' });
    // Không tự thêm bí danh khi người kiểm không sửa: lưu lại chỗ ghép tự động không thêm dòng bí danh.
    await putJson(keeper, `/doc-phieu/${second.id}`, { dong: [{ id: second.dong[1].id, vatTuId: sandId }] });
    expect(await t.prisma.materialAlias.count({ where: { materialId: sandId } })).toBe(1);
  });

  it('M22 số 13: cảnh báo trùng số phiếu cùng nhà cung cấp, trùng mã băm ảnh, vượt đơn mua, lệch đơn giá, tổng tiền khác tổng dòng — đều cảnh báo, không chặn', async () => {
    const text = fill(SAMPLES.mau.phieuGiao, values({ soPhieu: `PG-TRUNG-${tag}` }));
    const a = await send(keeper, text);
    expect(a.canhBao).toEqual([]);
    const b = await send(keeper, text);
    expect(b.trangThai).toBe('CHO_KIEM');
    const codes = b.canhBao.map((w: { ma: string }) => w.ma);
    expect(codes).toEqual(expect.arrayContaining(['TRUNG_SO_PHIEU', 'TRUNG_MA_BAM_ANH']));
    expect(b.canhBao.find((w: { ma: string }) => w.ma === 'TRUNG_SO_PHIEU').noiDung).toContain(`lần đọc ${a.id.slice(0, 8)}`);
    // Bỏ qua lần đọc trước thì không còn trùng khi tính lại.
    await post(keeper, `/doc-phieu/${a.id}/bo-qua`, { lyDo: 'Gửi nhầm' });
    expect((await putJson(keeper, `/doc-phieu/${b.id}`, {})).canhBao).toEqual([]);

    const over = await send(accountant, fill(SAMPLES.mau.phieuGiao, values({ slXiMang: '10,5', slCat: '20', giaCat: '210.000', congTienHang: '19.750.000', tienXiMang: '15.750.000', tienCat: '4.200.000' })));
    const wc = over.canhBao.map((w: { ma: string }) => w.ma);
    expect(wc).toEqual(expect.arrayContaining(['VUOT_DON_MUA', 'LECH_DON_GIA', 'LECH_TONG_TIEN']));
    expect(over.canhBao.find((w: { ma: string }) => w.ma === 'VUOT_DON_MUA').noiDung).toMatch(/vượt phần còn lại/);
    // Thủ kho (không xem giá) thấy cảnh báo nhưng không thấy số tiền.
    const masked = await get(keeper, `/doc-phieu/${over.id}`);
    expect(masked.canhBao.find((w: { ma: string }) => w.ma === 'LECH_DON_GIA').noiDung).not.toMatch(/\d{3}\.\d{3}/);
    // Cảnh báo không chặn: vẫn tạo được phiếu nhập nháp (đơn mua cho nhận vượt trong dung sai cấu hình sẽ báo ở bước ghi sổ M9).
    // Thủ kho không có quyền xem giá nên cũng không sửa được giá.
    await putJson(keeper, `/doc-phieu/${over.id}`, { dong: [{ id: over.dong[0].id, donGia: '1.600.000' }] }, 403);
    const fixedOver = await putJson(accountant, `/doc-phieu/${over.id}`, { dong: [{ id: over.dong[0].id, soLuong: '10' }] });
    expect(fixedOver.canhBao.map((w: { ma: string }) => w.ma)).not.toContain('VUOT_DON_MUA');
    await post(keeper, `/doc-phieu/${over.id}/tao-phieu-nhap`, { thuKhoXacNhan: true });

    // Phiếu cân: hàng khác cả bì − bì.
    const scale = await send(keeper, fill(SAMPLES.mau.phieuCan, { tenNhaCungCap: supplierName, soPhieu: `PC-${tag}`, caBi: '25.400 kg', bi: '14.900 kg', hang: '10.000 kg' }));
    expect(scale).toMatchObject({ loai: 'PHIEU_CAN', nhaCungCapId: supplierId, trangThai: 'CHO_KIEM' });
    expect(scale.canhBao.map((w: { ma: string }) => w.ma)).toContain('PHIEU_CAN_LECH');
    const scaleOk = await send(keeper, fill(SAMPLES.mau.phieuCan, { tenNhaCungCap: supplierName, soPhieu: `PC-${tag}-2`, caBi: '25.400 kg', bi: '14.900 kg', hang: '10.500 kg' }));
    expect(scaleOk.canhBao.map((w: { ma: string }) => w.ma)).not.toContain('PHIEU_CAN_LECH');
  });

  it('M22 số 11, 12: màu ô theo độ tin cậy (vàng dưới 80%, đỏ dưới 50%); hóa đơn → hóa đơn nhà cung cấp chưa duyệt, người nhập không tự duyệt; có ghi chú chưa tra cứu với cơ quan thuế', async () => {
    const text = fill(SAMPLES.mau.hoaDon, { ...values(), soHoaDon: `HD-${tag}` }).split('\n').map((l) => (l.startsWith('1 |') ? `[60%] ${l}` : l.startsWith('2 |') ? `[40%] ${l}` : l)).join('\n');
    const view = await send(accountant, text);
    expect(view).toMatchObject({ loai: 'HOA_DON', trangThai: 'CHO_KIEM', luuY: [expect.stringMatching(/Chưa tra cứu hóa đơn với cơ quan thuế/)], nguong: { vang: 8000, do: 5000 } });
    expect(view.truong.kyHieu.giaTri).toBe('GL26E');
    expect(view.dong[0].doTinCay.soLuong).toMatchObject({ doTinCay: 6000, mau: 'VANG' });
    expect(view.dong[1].doTinCay.ten).toMatchObject({ doTinCay: 4000, mau: 'DO' });
    expect(view.truong.soChungTu.mau).toBe('XANH');
    expect(view.khoiChu.find((b: { chu: string }) => b.chu.startsWith('2 |'))).toMatchObject({ mau: 'DO', trang: 1 });
    // Thủ kho có DOC_PHIEU nhưng không có quyền nhập hóa đơn của M9.
    const asKeeper = await send(keeper, fill(SAMPLES.mau.hoaDon, { ...values(), soHoaDon: `HD-${tag}-K` }));
    await post(keeper, `/doc-phieu/${asKeeper.id}/tao-hoa-don`, {}, 403);
    const made = await post(accountant, `/doc-phieu/${view.id}/tao-hoa-don`, {});
    const invoice = await get(accountant, `/hoa-don-nha-cung-cap/${made.hoaDonId}`);
    expect(['GIU_LAI', 'CHO_DUYET']).toContain(invoice.trangThai);
    expect(invoice).toMatchObject({ so: `HD-${tag}`, kyHieu: 'GL26E', nhaCungCapId: supplierId, donMuaId: po.id });
    expect(invoice.dong).toHaveLength(2);
    await post(accountant, `/hoa-don-nha-cung-cap/${made.hoaDonId}/duyet-tra`, {}, 403);
    expect(made.lanDoc).toMatchObject({ trangThai: 'DA_TAO_NHAP', hoaDonId: made.hoaDonId });
    const reviewed = await t.prisma.aiProposal.findUnique({ where: { id: view.vetAiId } });
    expect(reviewed?.reviewed).toMatchObject({ loaiNhap: 'HOA_DON', tao: { loai: 'SupplierInvoice', id: made.hoaDonId } });
    expect(await t.prisma.attachment.count({ where: { entityType: 'SupplierInvoice', entityId: made.hoaDonId } })).toBe(1);
    // Cùng ký hiệu và số hóa đơn: bị M9-4 từ chối (không trả hai lần).
    const dup = await send(accountant, text);
    await post(accountant, `/doc-phieu/${dup.id}/tao-hoa-don`, {}, 409);
  });

  it('TC-PL-016: dịch vụ đọc nằm ngoài hệ thống 368 → dự án chưa bật cho phép thì KHÔNG gọi (đếm 0); bật rồi mới gọi', async () => {
    let calls = 0;
    const external: DocumentReader = { code: 'dich-vu-ngoai-gia-lap', name: 'Dịch vụ ngoài giả lập', external: true, acceptsText: true, readImage: async (file) => { calls++; return SimulatedDocumentReader.readImage(file); } };
    const restore = overrideDocumentReader(external);
    try {
      await setOcr('https://ocr.ngoai.example/doc', { dichVuOcrNgoai: true });
      const refused = await send(keeper, fill(SAMPLES.mau.phieuGiao, values()), 403);
      expect(refused.message).toMatch(/chưa bật cho phép gửi dữ liệu ra ngoài/);
      expect(calls).toBe(0);
      await putJson(admin, `/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true });
      const ok = await send(keeper, fill(SAMPLES.mau.phieuGiao, values()));
      expect(calls).toBe(1);
      expect(ok.nhaCungCapDoc).toEqual({ ma: 'dich-vu-ngoai-gia-lap', goiRaNgoai: true });
      expect(await t.prisma.aiProposal.findUnique({ where: { id: ok.vetAiId } })).toMatchObject({ external: true, providerCode: 'dich-vu-ngoai-gia-lap' });
    } finally {
      restore();
      await t.prisma.projectAiSetting.deleteMany({ where: { projectId } });
      await setOcr('gia-lap');
    }
  });

  it('dịch vụ đọc lỗi → lần đọc ở trạng thái LOI kèm lý do, không tạo gì; bỏ qua được; tệp sai loại, quá lớn, quá số trang bị từ chối', async () => {
    const failing: DocumentReader = { code: 'hong', name: 'Hỏng', external: false, acceptsText: true, readImage: async () => { throw new Error('máy đọc chữ không trả lời'); } };
    const restore = overrideDocumentReader(failing);
    try {
      const view = await send(keeper, 'x');
      expect(view).toMatchObject({ trangThai: 'LOI', dong: [] });
      expect(view.loi).toMatch(/Không đọc được phiếu: máy đọc chữ không trả lời/);
      expect((await post(keeper, `/doc-phieu/${view.id}/bo-qua`, {})).trangThai).toBe('BO_QUA');
    } finally {
      restore();
    }
    const png = await api(t.app, keeper).upload(`/du-an/${projectId}/doc-phieu`, Buffer.from('x'), 'a.exe');
    expect(png.status).toBe(400);
    await setOcr('gia-lap', { kichThuocToiDaMB: 1, soTrangToiDa: 2 });
    try {
      const big = await api(t.app, keeper).upload(`/du-an/${projectId}/doc-phieu`, Buffer.alloc(1024 * 1024 + 1, 97), 'lon.txt');
      expect(big.status).toBe(400);
      expect(big.body.message).toMatch(/lớn hơn 1 MB/);
    } finally {
      await setOcr('gia-lap');
    }
  });

  it('M22 số 14, 7: người giám sát tắt chức năng trong sổ AI → nút ẩn, API từ chối; tắt riêng loại hóa đơn thì chỉ lần đọc hóa đơn bị lỗi', async () => {
    await toggle('DOC_HOA_DON', false);
    try {
      expect((await get(keeper, `/du-an/${projectId}/doc-phieu/kha-dung`)).khaDung).toBe(true);
      const view = await send(accountant, fill(SAMPLES.mau.hoaDon, { ...values(), soHoaDon: `HD-${tag}-T` }));
      expect(view.trangThai).toBe('LOI');
      expect(view.loi).toMatch(/đã bị người giám sát tắt/);
      await toggle('DOC_PHIEU_GIAO', false);
      await toggle('DOC_PHIEU_CAN', false);
      const status = await get(keeper, `/du-an/${projectId}/doc-phieu/kha-dung`);
      expect(status.khaDung).toBe(false);
      expect(status.lyDo.join(' ')).toMatch(/người giám sát tắt/);
      expect((await send(keeper, 'x', 409)).message).toMatch(/đã bị người giám sát tắt/);
      const registry = await get(keeper, '/ai/so-dang-ky');
      expect(registry.chucNang.find((f: { ma: string }) => f.ma === 'DOC_PHIEU_GIAO')).toMatchObject({ dangBat: false });
      // Người không phải giám sát và không có quyền sửa sổ không bật, tắt được.
      await putJson(keeper, '/ai/so-dang-ky/DOC_PHIEU_GIAO/dang-bat', { dangBat: true }, 403);
      // Người giám sát của chức năng tự bật lại được.
      await putJson(admin, '/ai/so-dang-ky/DOC_PHIEU_GIAO', { mucRuiRo: 'THAP', ghiChuRuiRo: null, nguoiGiamSatId: keeper.id });
      await putJson(keeper, '/ai/so-dang-ky/DOC_PHIEU_GIAO/dang-bat', { dangBat: true });
    } finally {
      for (const code of ['DOC_PHIEU_GIAO', 'DOC_PHIEU_CAN', 'DOC_HOA_DON']) await toggle(code, true);
    }
    expect((await send(keeper, fill(SAMPLES.mau.phieuGiao, values()))).trangThai).toBe('CHO_KIEM');
  });

  it('M22 số 15: phạm vi và quyền — người ngoài dự án không thấy lần đọc; vai trò không có DOC_PHIEU bị từ chối; không có cổng cho tài khoản ngoài', async () => {
    const view = await send(keeper, fill(SAMPLES.mau.phieuGiao, values()));
    await get(outsider, `/doc-phieu/${view.id}`, 404);
    await get(outsider, `/du-an/${projectId}/doc-phieu`, 404);
    await putJson(outsider, `/doc-phieu/${view.id}`, {}, 404);
    await get(chief, `/doc-phieu/${view.id}`, 403);
    await get(chief, `/du-an/${projectId}/doc-phieu`, 403);
    const external = await t.prisma.user.create({ data: { username: uniq('ben-ngoai'), fullName: 'Tài khoản ngoài giả lập', passwordHash: 'x', external: true, roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId }] } } });
    const { issueToken } = await import('../../app/server/src/auth/token.js');
    const ext: TestUser = { id: external.id, token: issueToken(external.id) };
    expect((await api(t.app, ext).get(`/doc-phieu/${view.id}`)).status).toBe(403);
    expect((await api(t.app, ext).get(`/du-an/${projectId}/doc-phieu`)).status).toBe(403);
    const list = await get(keeper, `/du-an/${projectId}/doc-phieu?trangThai=CHO_KIEM`);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((r: { trangThai: string }) => r.trangThai === 'CHO_KIEM')).toBe(true);
  });
});

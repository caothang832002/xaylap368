// PL-16: kiểm chữ ký PAdES (CMS tách rời trong PDF). Kiểm ba việc: tài liệu không đổi, thời điểm ký, chuỗi chứng thư.
// Không kết luận chữ ký có giá trị pháp lý. Chưa cấu hình chứng thư tin cậy thì ghi CHUA_CAU_HINH.
import { X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';

export const LEGAL_NOTE =
  'PL-16: đây là kết quả kiểm kỹ thuật (chữ ký CMS/PAdES, chuỗi chứng thư, thời điểm ký, tài liệu không đổi). Chưa phải kết luận giá trị pháp lý. Chưa chọn nhà cung cấp ký từ xa — chờ pháp chế 368 xác nhận.';

export type ChainStatus = 'HOP_LE' | 'HET_HAN' | 'CHUA_TOI_HAN' | 'KHONG_TIN_CAY' | 'THIEU_CHUOI' | 'CHUA_CAU_HINH' | 'KHONG_DOC_DUOC';

export interface PadesReport {
  taiLieuKhongDoi: boolean;
  thoiDiemKy: string | null;
  chuoi: ChainStatus;
  nguoiKy: string | null;
  /** Chỉ đúng khi cả ba kiểm kỹ thuật đều đạt. Vẫn không phải kết luận pháp lý. */
  hopLeKyThuat: boolean;
  chiTiet: string[];
  giaTriPhapLy: 'CHUA_XAC_NHAN';
  ghiChuPhapLy: string;
}

const HEX_LEN = 16_000;
const BYTE_RANGE_SLOT = '[0000000000 0000000000 0000000000 0000000000]';
const SIGNING_TIME = '1.2.840.113549.1.9.5';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function pemOf(der: ArrayBuffer): string {
  const b64 = Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n');
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----`;
}

export function pemToCertificate(pem: string): pkijs.Certificate {
  const der = Buffer.from(pem.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s/g, ''), 'base64');
  const asn1 = asn1js.fromBER(toArrayBuffer(der));
  if (asn1.offset === -1) throw new Error('Chứng thư PEM không đọc được.');
  return new pkijs.Certificate({ schema: asn1.result });
}

export function certificatePem(certificate: pkijs.Certificate): string {
  return pemOf(certificate.toSchema().toBER(false));
}

/** Chèn từ điển chữ ký với chỗ trống cố định, rồi ghi ByteRange. Hex Contents còn toàn số 0 cho đến khi gắn CMS. */
export function appendSignaturePlaceholder(pdf: Uint8Array): Buffer {
  const suffix = Buffer.from(
    `\n% chu-ky-pades\n999 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange ${BYTE_RANGE_SLOT} /Contents <${'0'.repeat(HEX_LEN)}> >>\nendobj\n`,
    'latin1',
  );
  const prepared = Buffer.concat([Buffer.from(pdf), suffix]);
  const marker = Buffer.from('/Contents <');
  const at = prepared.lastIndexOf(marker);
  if (at < 0) throw new Error('Không chèn được chỗ chữ ký vào PDF.');
  const lt = at + '/Contents '.length;
  const gt = lt + 1 + HEX_LEN;
  const range: [number, number, number, number] = [0, lt, gt + 1, prepared.length - (gt + 1)];
  const slot = prepared.lastIndexOf(Buffer.from(BYTE_RANGE_SLOT));
  const text = range.map((n) => String(n).padStart(10, '0')).join(' ');
  if (text.length !== BYTE_RANGE_SLOT.length - 2) throw new Error('ByteRange lệch độ dài.');
  prepared.set(Buffer.from(text), slot + 1);
  return prepared;
}

export function coveredBytes(pdf: Buffer, range: number[]): Buffer {
  const [start, length, start2, length2] = range;
  if ([start, length, start2, length2].some((n) => !Number.isInteger(n) || n < 0)) throw new Error('ByteRange không hợp lệ.');
  if (start + length > pdf.length || start2 + length2 > pdf.length || start2 < start + length) throw new Error('ByteRange nằm ngoài tệp.');
  return Buffer.concat([pdf.subarray(start, start + length), pdf.subarray(start2, start2 + length2)]);
}

/** Vùng ký phải bắt đầu từ byte 0, kết thúc đúng cuối tệp, và chỉ chừa chỗ `/Contents <hex>`. */
export function byteRangeCoversFile(pdf: Buffer, range: number[]): boolean {
  const [start, length, start2, length2] = range;
  if (start !== 0 || start2 + length2 !== pdf.length || start2 < start + length) return false;
  const gap = pdf.subarray(start + length, start2).toString('latin1');
  return /^<[0-9A-Fa-f\s]*>$/.test(gap);
}

/** Gắn CMS vào chỗ Contents (đệm số 0 nếu ngắn hơn chỗ trống). */
export function writeCms(prepared: Buffer, cms: Uint8Array): Buffer {
  const hex = Buffer.from(cms).toString('hex').toUpperCase();
  if (hex.length > HEX_LEN) throw new Error('Chữ ký dài hơn chỗ trống trong PDF.');
  const marker = Buffer.from('/Contents <');
  const at = prepared.lastIndexOf(marker);
  const hexStart = at + marker.length;
  const out = Buffer.from(prepared);
  out.set(Buffer.from(hex.padEnd(HEX_LEN, '0')), hexStart);
  return out;
}

interface FoundSignature {
  byteRange: number[];
  cms: Buffer;
}

export function findSignatures(pdf: Buffer): FoundSignature[] {
  const text = pdf.toString('latin1');
  const found: FoundSignature[] = [];
  const re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const objStart = text.lastIndexOf('obj', match.index);
    const objEnd = text.indexOf('endobj', match.index);
    const dict = text.slice(objStart === -1 ? Math.max(0, match.index - 20_000) : objStart, objEnd === -1 ? match.index + 80_000 : objEnd);
    const contents = /\/Contents\s*<([0-9A-Fa-f\s]+)>/.exec(dict);
    if (!contents) continue;
    found.push({
      byteRange: [match[1], match[2], match[3], match[4]].map((n) => Number(n)),
      cms: Buffer.from(contents[1].replace(/\s/g, ''), 'hex'),
    });
  }
  return found;
}

function subjectOf(certificate: pkijs.Certificate): string {
  return certificate.subject.typesAndValues.map((part) => String(part.value.valueBlock?.value ?? part.value.valueBeforeDecodeView ?? '')).filter(Boolean).join(', ') || 'Không đọc được tên';
}

function signingTimeOf(signed: pkijs.SignedData): Date | null {
  const attrs = signed.signerInfos[0]?.signedAttrs?.attributes ?? [];
  const attr = attrs.find((item) => item.type === SIGNING_TIME);
  const value = attr?.values?.[0] as { toDate?: () => Date } | undefined;
  if (!value || typeof value.toDate !== 'function') return null;
  const date = value.toDate();
  return Number.isNaN(date.getTime()) ? null : date;
}

function asX509(certificate: pkijs.Certificate): X509Certificate | null {
  try {
    return new X509Certificate(certificatePem(certificate));
  } catch {
    return null;
  }
}

function certificatesIn(signed: pkijs.SignedData): pkijs.Certificate[] {
  return (signed.certificates ?? []).filter((item): item is pkijs.Certificate => item instanceof pkijs.Certificate);
}

function validAt(cert: X509Certificate, at: Date): boolean {
  const from = new Date(cert.validFrom).getTime();
  const to = new Date(cert.validTo).getTime();
  const time = at.getTime();
  return time >= from && time <= to;
}

/**
 * Đi từ chứng thư người ký lên chứng thư tin cậy, tối đa năm bậc.
 * Đúng chứng thư tự ký nằm trong kho thì được tin (không đòi cờ CA).
 * Chứng thư đứng giữa phải có BasicConstraints CA và còn hiệu lực tại thời điểm kiểm.
 */
function chainReachesTrust(signer: pkijs.Certificate, extras: pkijs.Certificate[], trusted: pkijs.Certificate[], at: Date): boolean {
  const anchors = trusted.map(asX509).filter((item): item is X509Certificate => item !== null);
  const pool = [...extras, ...trusted].map(asX509).filter((item): item is X509Certificate => item !== null);
  let current = asX509(signer);
  if (!current) return false;
  const seen = new Set<string>();
  for (let step = 0; step < 5 && current; step += 1) {
    if (seen.has(current.fingerprint256)) return false;
    seen.add(current.fingerprint256);
    const trustedAnchor = anchors.find((anchor) => anchor.fingerprint256 === current!.fingerprint256);
    if (trustedAnchor && current.verify(current.publicKey)) return validAt(current, at);
    const issuer = pool.find((candidate) => candidate.fingerprint256 !== current!.fingerprint256 && current!.verify(candidate.publicKey));
    if (!issuer) return anchors.some((anchor) => anchor.ca && current!.verify(anchor.publicKey) && validAt(anchor, at) && validAt(current!, at));
    if (!issuer.ca || !validAt(issuer, at) || !validAt(current, at)) return false;
    current = issuer;
  }
  return false;
}

function unreadable(reason: string): PadesReport {
  return {
    taiLieuKhongDoi: false,
    thoiDiemKy: null,
    chuoi: 'KHONG_DOC_DUOC',
    nguoiKy: null,
    hopLeKyThuat: false,
    chiTiet: [reason],
    giaTriPhapLy: 'CHUA_XAC_NHAN',
    ghiChuPhapLy: LEGAL_NOTE,
  };
}

/** Kiểm chữ ký tách rời cuối cùng trong tệp. `trustedPem` rỗng thì không kết luận chuỗi tin cậy. */
export async function verifyPades(pdf: Buffer, trustedPem: string | null, now = new Date()): Promise<PadesReport> {
  const signatures = findSignatures(pdf);
  if (!signatures.length) return unreadable('Không thấy ByteRange và Contents của chữ ký PAdES/CMS trong PDF.');
  const signature = signatures[signatures.length - 1];
  const coversFile = byteRangeCoversFile(pdf, signature.byteRange);
  let covered: Buffer;
  try {
    covered = coveredBytes(pdf, signature.byteRange);
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : 'ByteRange không đọc được.');
  }
  const asn1 = asn1js.fromBER(toArrayBuffer(signature.cms));
  if (asn1.offset === -1) return unreadable('Khối CMS không phải ASN.1.');
  let signed: pkijs.SignedData;
  try {
    const info = new pkijs.ContentInfo({ schema: asn1.result });
    if (info.contentType !== pkijs.ContentInfo.SIGNED_DATA) return unreadable('CMS không phải SignedData.');
    signed = new pkijs.SignedData({ schema: info.content });
  } catch (error) {
    return unreadable(error instanceof Error ? error.message : 'Không đọc được SignedData.');
  }
  const signedAt = signingTimeOf(signed);
  const trusted = (trustedPem ?? '')
    .split(/(?=-----BEGIN CERTIFICATE-----)/)
    .map((part) => part.trim())
    .filter((part) => part.includes('BEGIN CERTIFICATE'))
    .map((part) => pemToCertificate(part));
  let signatureOk = false;
  let signer: pkijs.Certificate | null = null;
  let detail = '';
  try {
    const result = await signed.verify({
      signer: 0,
      data: toArrayBuffer(covered),
      checkChain: false,
      extendedMode: true,
    });
    signatureOk = result.signatureVerified === true;
    signer = result.signerCertificate ?? null;
    detail = result.message;
  } catch (error) {
    if (error instanceof pkijs.SignedDataVerifyError) {
      signatureOk = error.signatureVerified === true;
      signer = error.signerCertificate ?? null;
      detail = error.message;
    } else {
      detail = error instanceof Error ? error.message : 'Không kiểm được chữ ký.';
    }
  }
  if (!signer && signed.certificates?.length) {
    const first = signed.certificates[0];
    if (first instanceof pkijs.Certificate) signer = first;
  }
  let chuoi: ChainStatus = 'KHONG_DOC_DUOC';
  const notes: string[] = [];
  if (detail) notes.push(detail);
  const unchanged = signatureOk && coversFile;
  if (!coversFile) notes.push('ByteRange không phủ hết tệp, hoặc chừa thêm byte ngoài chỗ chữ ký. Không kết luận tài liệu không đổi.');
  if (!signatureOk) notes.push('Mã băm phần ByteRange không khớp chữ ký, hoặc chữ ký không kiểm được. Tài liệu có thể đã đổi sau khi ký.');
  if (!signedAt) notes.push('Không thấy thuộc tính thời điểm ký (signingTime) trong CMS. Hiệu lực chứng thư đối chiếu tại lúc kiểm.');
  const checkAt = signedAt ?? now;
  if (!trusted.length) {
    chuoi = signatureOk ? 'CHUA_CAU_HINH' : 'KHONG_DOC_DUOC';
    notes.push('Chưa cấu hình chứng thư tin cậy (CHU_KY_CA_PEM). Không kết luận chuỗi chứng thư.');
  } else if (!signer) {
    chuoi = 'THIEU_CHUOI';
    notes.push('CMS không kèm chứng thư người ký.');
  } else if (checkAt < signer.notBefore.value) {
    chuoi = 'CHUA_TOI_HAN';
    notes.push('Thời điểm đối chiếu sớm hơn ngày bắt đầu hiệu lực của chứng thư.');
  } else if (checkAt > signer.notAfter.value) {
    chuoi = 'HET_HAN';
    notes.push('Thời điểm đối chiếu sau ngày hết hiệu lực của chứng thư.');
  } else if (signatureOk && chainReachesTrust(signer, certificatesIn(signed), trusted, checkAt)) {
    chuoi = 'HOP_LE';
    notes.push('Chữ ký khớp phần ByteRange và chuỗi chứng thư nối được tới chứng thư tin cậy đã cấu hình. Chứng thư đứng giữa phải là CA và còn hiệu lực.');
  } else {
    chuoi = 'KHONG_TIN_CAY';
    notes.push('Chữ ký hoặc chuỗi không khớp chứng thư tin cậy đã cấu hình.');
  }
  const nguoiKy = signer ? subjectOf(signer) : null;
  return {
    taiLieuKhongDoi: unchanged,
    thoiDiemKy: signedAt ? signedAt.toISOString() : null,
    chuoi,
    nguoiKy,
    hopLeKyThuat: unchanged && chuoi === 'HOP_LE' && signedAt !== null,
    chiTiet: notes,
    giaTriPhapLy: 'CHUA_XAC_NHAN',
    ghiChuPhapLy: LEGAL_NOTE,
  };
}

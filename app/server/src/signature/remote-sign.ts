// PL-16: chỗ cắm nhà cung cấp ký từ xa. VNPT SmartCA và Viettel MySign chưa được pháp chế chọn.
// Bộ ký GIA chỉ tạo CMS tự ký để kiểm thử, không dùng trên bản chạy.
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { appendSignaturePlaceholder, certificatePem, coveredBytes, findSignatures, writeCms } from './pades.js';

export const PROVIDERS = ['VNPT_SMARTCA', 'VIETTEL_MYSIGN', 'GIA'] as const;
export type ProviderCode = (typeof PROVIDERS)[number];

export interface RemoteSignAdapter {
  ma: ProviderCode;
  ten: string;
  /** false: chưa được phép gọi. Bộ ký giả cũng false khi không bật biến môi trường kiểm thử. */
  sanSang: boolean;
  lyDo: string;
  ky(pdf: Uint8Array, nguoiKy: string): Promise<Uint8Array>;
}

const PENDING = 'Chưa chọn nhà cung cấp ký từ xa. Pháp chế 368 cần xác nhận (PL-16) trước khi nối VNPT SmartCA hoặc Viettel MySign.';

export function adapterOf(code: string): RemoteSignAdapter {
  if (code === 'VNPT_SMARTCA') return pending('VNPT_SMARTCA', 'VNPT SmartCA');
  if (code === 'VIETTEL_MYSIGN') return pending('VIETTEL_MYSIGN', 'Viettel MySign');
  if (code === 'GIA') return fakeAdapter();
  throw new Error('Không có nhà cung cấp ký này.');
}

function pending(ma: 'VNPT_SMARTCA' | 'VIETTEL_MYSIGN', ten: string): RemoteSignAdapter {
  return {
    ma,
    ten,
    sanSang: false,
    lyDo: PENDING,
    ky: () => Promise.reject(new Error(PENDING)),
  };
}

function fakeAdapter(): RemoteSignAdapter {
  const enabled = process.env.CHU_KY_CHO_PHEP_GIA === '1';
  return {
    ma: 'GIA',
    ten: 'Bộ ký giả (chỉ kiểm thử)',
    sanSang: enabled,
    lyDo: enabled ? 'Chỉ dùng trong kiểm thử. Chứng thư tự ký, không có giá trị pháp lý.' : 'Bộ ký giả tắt. Đặt CHU_KY_CHO_PHEP_GIA=1 chỉ khi chạy kiểm thử.',
    ky: (pdf, nguoiKy) => {
      if (!enabled) return Promise.reject(new Error('Bộ ký giả tắt.'));
      return signDetached(pdf, { commonName: nguoiKy }).then((signed) => signed.pdf);
    },
  };
}

export interface SignOptions {
  commonName?: string;
  notBefore?: Date;
  notAfter?: Date;
  signedAt?: Date;
}

function name(value: string): pkijs.RelativeDistinguishedNames {
  const rdn = new pkijs.RelativeDistinguishedNames();
  rdn.typesAndValues.push(new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value }) }));
  return rdn;
}

/** Ký CMS tách rời lên PDF. Chứng thư tự ký. Trả kèm PEM để bài kiểm thử đưa vào kho tin cậy. */
export async function signDetached(pdf: Uint8Array, options: SignOptions = {}): Promise<{ pdf: Buffer; certificatePem: string }> {
  const prepared = appendSignaturePlaceholder(pdf);
  const found = findSignatures(prepared);
  const signature = found[found.length - 1];
  if (!signature) throw new Error('Không tạo được chỗ chữ ký.');
  const covered = coveredBytes(prepared, signature.byteRange);
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const certificate = new pkijs.Certificate();
  certificate.version = 2;
  certificate.serialNumber = new asn1js.Integer({ value: Date.now() % 1_000_000_000 });
  certificate.issuer = name(options.commonName ?? 'Ký giả kiểm thử');
  certificate.subject = name(options.commonName ?? 'Ký giả kiểm thử');
  certificate.notBefore.value = options.notBefore ?? new Date(Date.now() - 60_000);
  certificate.notAfter.value = options.notAfter ?? new Date(Date.now() + 86_400_000);
  await certificate.subjectPublicKeyInfo.importKey(keys.publicKey);
  await certificate.sign(keys.privateKey, 'SHA-256');
  const signedAt = options.signedAt ?? new Date();
  // Bản sao Uint8Array: Buffer của Node không gán được vào BufferSource khi kiểm kiểu kèm lib DOM.
  const payload = Uint8Array.from(covered);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  const signedData = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: pkijs.ContentInfo.DATA }),
    certificates: [certificate],
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: certificate.issuer, serialNumber: certificate.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            new pkijs.Attribute({ type: '1.2.840.113549.1.9.3', values: [new asn1js.ObjectIdentifier({ value: pkijs.ContentInfo.DATA })] }),
            new pkijs.Attribute({ type: '1.2.840.113549.1.9.4', values: [new asn1js.OctetString({ valueHex: digest })] }),
            new pkijs.Attribute({ type: '1.2.840.113549.1.9.5', values: [new asn1js.UTCTime({ valueDate: signedAt })] }),
          ],
        }),
      }),
    ],
  });
  await signedData.sign(keys.privateKey, 0, 'SHA-256', payload);
  const cms = new pkijs.ContentInfo({ contentType: pkijs.ContentInfo.SIGNED_DATA, content: signedData.toSchema(true) });
  const raw = Buffer.from(cms.toSchema().toBER(false));
  return { pdf: writeCms(prepared, raw), certificatePem: certificatePem(certificate) };
}

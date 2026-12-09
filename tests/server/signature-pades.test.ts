// PL-16: kiểm PAdES/CMS — tài liệu không đổi, thời điểm ký, chuỗi chứng thư. Không kết luận pháp lý.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDong, renderTextPdf } from '../../app/server/src/signature/pdf-text.js';
import { findSignatures, verifyPades } from '../../app/server/src/signature/pades.js';
import { adapterOf, signDetached } from '../../app/server/src/signature/remote-sign.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const barePdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');

describe('chữ ký PAdES (PL-16)', () => {
  it('định dạng tiền nguyên đồng và PDF để ký bắt đầu bằng %PDF', async () => {
    expect(formatDong(1_250_000n)).toBe('1.250.000 đồng');
    expect(formatDong(-20n)).toBe('-20 đồng');
    const pdf = Buffer.from(await renderTextPdf('Biên bản để ký', ['Số: NT-GL-01', 'Không có đơn giá.']));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('CMS khớp thì tài liệu không đổi và có thời điểm ký; sửa một byte thì không còn khớp; hết hạn thì báo hết hạn', async () => {
    const signed = await signDetached(barePdf, { commonName: 'Người ký giả lập' });
    const fresh = await verifyPades(signed.pdf, signed.certificatePem);
    expect(fresh.taiLieuKhongDoi).toBe(true);
    expect(fresh.thoiDiemKy).toBeTruthy();
    expect(fresh.chuoi).toBe('HOP_LE');
    expect(fresh.hopLeKyThuat).toBe(true);
    expect(fresh.giaTriPhapLy).toBe('CHUA_XAC_NHAN');
    expect(fresh.ghiChuPhapLy).toMatch(/PL-16/);
    expect(fresh.nguoiKy).toMatch(/giả lập|gia lap|Người ký/i);

    const untrusted = await verifyPades(signed.pdf, null);
    expect(untrusted.taiLieuKhongDoi).toBe(true);
    expect(untrusted.chuoi).toBe('CHUA_CAU_HINH');
    expect(untrusted.hopLeKyThuat).toBe(false);

    const tampered = Buffer.from(signed.pdf);
    tampered[20] = tampered[20] === 65 ? 66 : 65;
    const broken = await verifyPades(tampered, signed.certificatePem);
    expect(broken.taiLieuKhongDoi).toBe(false);
    expect(broken.hopLeKyThuat).toBe(false);

    const appended = Buffer.concat([signed.pdf, Buffer.from('\n% them byte sau chu ky')]);
    const extra = await verifyPades(appended, signed.certificatePem);
    expect(extra.taiLieuKhongDoi).toBe(false);
    expect(extra.hopLeKyThuat).toBe(false);

    const swapped = Buffer.from('999 0 obj << /Contents <00> /ByteRange [0 1 2 3] >> endobj');
    expect(findSignatures(swapped)).toHaveLength(1);

    const expired = await signDetached(barePdf, {
      commonName: 'Chứng thư hết hạn giả lập',
      notBefore: new Date('2020-01-01T00:00:00.000Z'),
      notAfter: new Date('2020-02-01T00:00:00.000Z'),
      signedAt: new Date('2024-06-01T00:00:00.000Z'),
    });
    const late = await verifyPades(expired.pdf, expired.certificatePem);
    expect(late.taiLieuKhongDoi).toBe(true);
    expect(late.chuoi).toBe('HET_HAN');
    expect(late.hopLeKyThuat).toBe(false);
  });

  it('VNPT và Viettel chưa sẵn sàng; bộ ký giả tắt khi không bật biến môi trường', async () => {
    expect(adapterOf('VNPT_SMARTCA').sanSang).toBe(false);
    expect(adapterOf('VIETTEL_MYSIGN').lyDo).toMatch(/PL-16/);
    const previous = process.env.CHU_KY_CHO_PHEP_GIA;
    delete process.env.CHU_KY_CHO_PHEP_GIA;
    expect(adapterOf('GIA').sanSang).toBe(false);
    await expect(adapterOf('GIA').ky(barePdf, 'A')).rejects.toThrow(/tắt/);
    if (previous === undefined) delete process.env.CHU_KY_CHO_PHEP_GIA;
    else process.env.CHU_KY_CHO_PHEP_GIA = previous;
  });
});

describe.skipIf(!hasDatabase)('xuất PDF và tải PDF đã ký (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let tech: TestUser;
  let recordId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án chữ ký giả lập');
    tech = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }, { role: 'PHONG_HOP_DONG', projectId }]);
    const partyA = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả lập', roles: ['CHU_DAU_TU'] } });
    const partyB = await t.prisma.partner.create({ data: { code: uniq('NT'), name: 'Nhà thầu giả lập', roles: ['THAU_PHU'], isInternal: true } });
    const contractId = (await t.prisma.contract.create({
      data: { projectId, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: new Date('2026-12-01T00:00:00.000Z'), partyAId: partyA.id, partyBId: partyB.id, value: 0n },
    })).id;
    recordId = (await api(t.app, tech).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: contractId, loai: 'CONG_VIEC', so: uniq('BB'), ngay: '2026-12-08', dong: [] }).expect(201)).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('xuất PDF, tải bản đã ký, kiểm thấy tài liệu không đổi và chưa cấu hình chuỗi', async () => {
    const exported = await api(t.app, tech)
      .get(`/nghiem-thu/bien-ban/${recordId}/pdf-de-ky`)
      .buffer()
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(exported.headers['content-type']).toMatch(/pdf/);
    const pdf = exported.body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const signed = await signDetached(pdf);
    const checked = (await api(t.app, tech).upload(`/nghiem-thu/bien-ban/${recordId}/pdf-da-ky`, signed.pdf, 'da-ky.pdf').expect(201)).body;
    expect(checked).toMatchObject({ taiLieuKhongDoi: true, chuoi: 'CHUA_CAU_HINH', giaTriPhapLy: 'CHUA_XAC_NHAN', hopLeKyThuat: false });
    expect(checked.ghiChuPhapLy).toMatch(/PL-16/);
    const remote = await api(t.app, tech).post('/chu-ky/ky-tu-xa', { nhaCungCap: 'VIETTEL_MYSIGN', loai: 'NGHIEM_THU', doiTuongId: recordId });
    expect(remote.status).toBe(501);
    expect(remote.body.ma).toBe('CHUA_CHON_NHA_CUNG_CAP');
    const outsider = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: await createProject(t.prisma) }]);
    await api(t.app, outsider).get(`/nghiem-thu/bien-ban/${recordId}/pdf-de-ky`).expect(404);
  });
});

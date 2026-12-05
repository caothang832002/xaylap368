// M28-2 (docs/61 mục 7 số 6, 7, 8, 9 — PL-16, PL-73 CHUA-DOI-CHIEU): kho hồ sơ — chống trùng theo mã băm (chỉ báo chỗ người tải xem
// được), lưu tệp một lần, kiểm loại tệp theo chữ ký đầu tệp, mục lục ZIP, ban hành – khóa – thay thế, sửa sau ban hành có lịch sử,
// lỗi toàn vẹn khi tải, thời hạn lưu và tiến trình đến hạn (không tự xóa), giữ hồ sơ. Dữ liệu đều là giả lập.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { assertAllowedFile, detectContent, FILE_TYPE_REFUSED, readArchiveIndex } from '../../app/server/src/doc-store/file-check.js';
import { computeRetentionUntil, markDueDocuments } from '../../app/server/src/doc-store/lifecycle.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);
const CONFIG = { duoiTep: ['pdf', 'zip', 'docx', 'txt', 'rar', 'exe'], kichThuocToiDaMb: 1 };

async function zipOf(files: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, text] of Object.entries(files)) zip.file(name, text);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}

/** Bật cờ mã hóa (bit 0) ở mọi đầu mục, như gói ZIP có mật khẩu. */
function markEncrypted(buf: Buffer): Buffer {
  const out = Buffer.from(buf);
  for (let i = 0; i + 4 <= out.length; i++) {
    if (out[i] === 0x50 && out[i + 1] === 0x4b && out[i + 2] === 0x03 && out[i + 3] === 0x04) out.writeUInt16LE(out.readUInt16LE(i + 6) | 1, i + 6);
    if (out[i] === 0x50 && out[i + 1] === 0x4b && out[i + 2] === 0x01 && out[i + 3] === 0x02) out.writeUInt16LE(out.readUInt16LE(i + 8) | 1, i + 8);
  }
  return out;
}

describe('M28-2: kiểm loại tệp và thời hạn lưu (hàm thuần)', () => {
  it('docs/61 mục 7 số 7: đuôi hợp lệ nhưng nội dung là tệp chạy được → từ chối; đuôi chạy được luôn bị từ chối dù cấu hình ghi; quá kích thước → từ chối', () => {
    expect(() => assertAllowedFile('hop-dong.pdf', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]), CONFIG)).toThrow(FILE_TYPE_REFUSED);
    expect(() => assertAllowedFile('ghi-chu.txt', Buffer.from('#!/bin/sh\necho gia-lap'), CONFIG)).toThrow(FILE_TYPE_REFUSED);
    expect(() => assertAllowedFile('cai-dat.exe', Buffer.from('%PDF-1.4'), CONFIG)).toThrow(FILE_TYPE_REFUSED);
    expect(() => assertAllowedFile('bang-tinh.xlsx', Buffer.from('PK\u0003\u0004'), CONFIG)).toThrow(FILE_TYPE_REFUSED); // đuôi không có trong cấu hình
    expect(() => assertAllowedFile('gia-mao.pdf', Buffer.from('PK\u0003\u0004 khong phai pdf'), CONFIG)).toThrow(FILE_TYPE_REFUSED); // nội dung lệch đuôi
    expect(() => assertAllowedFile('lon.pdf', Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(1024 * 1024 + 10)]), CONFIG)).toThrow(/vượt quá 1 MB/);
    expect(assertAllowedFile('van-ban.pdf', Buffer.from('%PDF-1.7\n'), CONFIG)).toBe('PDF');
    expect(detectContent(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).toBe('OLE');
  });

  it('docs/61 mục 7 số 7: ZIP đọc được mục lục; ZIP có mật khẩu hoặc hỏng → không đọc được mục lục (vẫn lưu); RAR chỉ lưu', async () => {
    const good = await zipOf({ 'ho-so/bien-ban-coc-T3.pdf': 'gia lap', 'ghi-chu.txt': 'gia lap' });
    const index = await readArchiveIndex('goi.zip', 'ZIP', good);
    expect(index?.status).toBe('DA_DOC');
    expect(index?.entries.map((e) => e.path).sort()).toEqual(['ghi-chu.txt', 'ho-so/bien-ban-coc-T3.pdf']);
    expect((await readArchiveIndex('goi.zip', 'ZIP', markEncrypted(good)))?.status).toBe('KHONG_DOC_DUOC');
    expect((await readArchiveIndex('goi.zip', 'ZIP', Buffer.from('PK\u0003\u0004 hong')))?.status).toBe('KHONG_DOC_DUOC');
    expect((await readArchiveIndex('goi.rar', 'RAR', Buffer.from('Rar!\u001a\u0007')))?.status).toBe('KHONG_DOC_DUOC');
    expect(await readArchiveIndex('bao-cao.docx', 'ZIP', good)).toBeNull();
  });

  it('docs/61 mục 7 số 9 (PL-73): nhóm để trống số năm hoặc vĩnh viễn thì không đến hạn; có số năm tính đúng theo mốc', () => {
    const base = { ma: 'G', ten: 'Nhóm giả lập', vinhVien: false, canCu: null };
    const anchors = { documentDate: new Date('2020-02-29T00:00:00.000Z'), issuedAt: new Date('2020-03-05T08:00:00.000Z') };
    expect(computeRetentionUntil(undefined, anchors)).toBeNull();
    expect(computeRetentionUntil({ ...base, soNam: null, mocTinh: 'NGAY_VAN_BAN' }, anchors)).toBeNull();
    expect(computeRetentionUntil({ ...base, soNam: 10, vinhVien: true, mocTinh: 'NGAY_VAN_BAN' }, anchors)).toBeNull();
    expect(computeRetentionUntil({ ...base, soNam: 5, mocTinh: 'NGAY_VAN_BAN' }, anchors)?.toISOString().slice(0, 10)).toBe('2025-02-28');
    expect(computeRetentionUntil({ ...base, soNam: 10, mocTinh: 'KET_THUC_NAM' }, anchors)?.toISOString().slice(0, 10)).toBe('2030-12-31');
    expect(computeRetentionUntil({ ...base, soNam: 10, mocTinh: 'KET_THUC_NAM' }, { documentDate: null, issuedAt: anchors.issuedAt })?.toISOString().slice(0, 10)).toBe('2030-12-31');
    // Mốc kết thúc dự án, hợp đồng chưa xảy ra → trống.
    expect(computeRetentionUntil({ ...base, soNam: 10, mocTinh: 'KET_THUC_DU_AN' }, anchors)).toBeNull();
    expect(computeRetentionUntil({ ...base, soNam: 10, mocTinh: 'KET_THUC_HOP_DONG' }, anchors)).toBeNull();
  });
});

interface DocView {
  id: string;
  ten: string;
  trangThai: string;
  banHanhLuc: string | null;
  soVanBan: string | null;
  trichYeu: string | null;
  thayTheBoi: string | null;
  giuHoSo: boolean;
  trangThaiHuy: string;
  phienBan: { id: string; so: number; mucLucNen: string | null; tep: { id: string; sha256: string } | null }[];
  canhBao?: { trungThongTin: { taiLieuId: string }[] } | null;
}

describe.skipIf(!hasDatabase)('M28-2: kho hồ sơ — tải lên, chống trùng, ban hành – khóa, thời hạn lưu (PostgreSQL)', () => {
  let t: TestApp;
  let director: TestUser;
  let clerk: TestUser;
  let siteChief: TestUser;
  let workFolder: string; // 05 Quy chế, quy trình nội bộ
  let decisionFolder: string; // 02 Nghị quyết, quyết định

  const up = (user: TestUser, folderId: string, bytes: Buffer, fileName: string, fields: Record<string, string> = {}) =>
    api(t.app, user).upload('/kho-ho-so/tai-lieu', bytes, fileName, { thuMucId: folderId, ten: fileName, ...fields });

  const created = async (user: TestUser, folderId: string, bytes: Buffer, fileName: string, fields: Record<string, string> = {}) => {
    const res = await up(user, folderId, bytes, fileName, fields);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as DocView;
  };

  const storageKeyOf = async (versionId: string) =>
    (await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: versionId } })).storageKey;

  beforeAll(async () => {
    t = await createTestApp();
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-2' });
    expect(project.status).toBe(201);
    siteChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project.body.id as string }]);
    // Thư mục riêng của bài này (không sinh cây mẫu — bài M28-1 kiểm việc sinh cây trên cùng cơ sở dữ liệu).
    const folder = async (ten: string) => {
      const res = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `${ten} ${uniq('m28-2')}` });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.id as string;
    };
    workFolder = await folder('Tài liệu làm việc giả lập');
    decisionFolder = await folder('Quyết định giả lập');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 7 số 6: tải lại cùng tệp báo trùng kèm chỗ đã có; chọn tài liệu mới phải có lý do; tệp vật lý lưu một lần; thêm làm phiên bản', async () => {
    const bytes = pdf('quy-che-gia-lap');
    const first = await created(director, workFolder, bytes, 'quy-che-1.pdf');
    const again = await up(director, workFolder, bytes, 'quy-che-1-ban-sao.pdf');
    expect(again.status).toBe(409);
    expect(again.body.trung.map((d: { taiLieuId: string }) => d.taiLieuId)).toEqual([first.id]);
    expect(again.body.message).toContain('Tệp này đã có ở');
    expect((await up(director, workFolder, bytes, 'quy-che-1-ban-sao.pdf', { xuLyTrung: 'TAI_LIEU_MOI' })).status).toBe(400);
    const second = await created(director, workFolder, bytes, 'quy-che-1-ban-sao.pdf', { xuLyTrung: 'TAI_LIEU_MOI', lyDoTrung: 'Lưu thêm ở thư mục khác để tra cứu' });
    expect(second.id).not.toBe(first.id);
    // Một tệp vật lý, hai dòng Attachment.
    expect(await storageKeyOf(second.phienBan[0]!.id)).toBe(await storageKeyOf(first.phienBan[0]!.id));
    expect(await t.prisma.attachment.count({ where: { sha256: first.phienBan[0]!.tep!.sha256 } })).toBe(2);
    // Xóa một dòng không làm mất tệp của dòng khác.
    await t.prisma.attachment.deleteMany({ where: { entityType: 'ProjectDocumentVersion', entityId: second.phienBan[0]!.id } });
    await api(t.app, director).get(`/kho-ho-so/tai-lieu/${first.id}/phien-ban/${first.phienBan[0]!.id}/tep`).expect(200);
    // Thêm làm phiên bản của tài liệu đã có.
    const versioned = await up(director, workFolder, bytes, 'quy-che-1-v2.pdf', { xuLyTrung: 'PHIEN_BAN', taiLieuTrungId: first.id });
    expect(versioned.status, JSON.stringify(versioned.body)).toBe(201);
    expect((versioned.body as DocView).id).toBe(first.id);
    expect((versioned.body as DocView).phienBan.map((v) => v.so)).toEqual([1, 2]);
  });

  it('docs/61 mục 7 số 6: không báo trùng khi tài liệu trùng nằm ở chỗ người tải không xem được (tài liệu MAT)', async () => {
    const bytes = pdf('nghi-quyet-mat-gia-lap');
    await created(director, decisionFolder, bytes, 'nghi-quyet-mat.pdf', { doMat: 'MAT' });
    const res = await up(clerk, decisionFolder, bytes, 'ban-cua-van-thu.pdf');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(JSON.stringify(res.body)).not.toContain('nghi-quyet-mat');
  });

  it('docs/61 mục 7 số 7: tải lên qua API — nội dung tệp chạy được bị từ chối; ZIP có mục lục tìm được tên tệp bên trong; ZIP có mật khẩu vẫn lưu', async () => {
    const bad = await up(director, workFolder, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100, 1)]), 'tai-lieu.pdf');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toBe(FILE_TYPE_REFUSED);
    expect((await up(director, workFolder, Buffer.from('%PDF-1.4'), 'cai-dat.exe')).status).toBe(400);
    const good = await zipOf({ [`bien-ban-coc-${uniq('t')}.pdf`]: 'gia lap' });
    const doc = await created(director, workFolder, good, 'goi-ho-so.zip');
    expect(doc.phienBan[0]!.mucLucNen).toBe('DA_DOC');
    const index = await api(t.app, director).get(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban/${doc.phienBan[0]!.id}/muc-luc`);
    expect(index.status).toBe(200);
    expect(index.body.tep[0].duongDan).toMatch(/^bien-ban-coc-/);
    const locked = await created(director, workFolder, markEncrypted(await zipOf({ 'mat-khau.txt': uniq('x') })), 'co-mat-khau.zip');
    expect(locked.phienBan[0]!.mucLucNen).toBe('KHONG_DOC_DUOC');
  });

  it('docs/61 mục 7 số 8 (PL-16): ban hành kiểm trường bắt buộc; sau ban hành không thêm phiên bản, không sửa mô tả, chỉ quản lý kho sửa có lý do và lịch sử', async () => {
    const doc = await created(director, decisionFolder, pdf('quyet-dinh-gia-lap'), 'quyet-dinh.pdf', { loai: 'QUYET_DINH' });
    const missing = await api(t.app, director).post(`/kho-ho-so/tai-lieu/${doc.id}/ban-hanh`, {});
    expect(missing.status).toBe(400);
    expect(missing.body.thieu).toEqual(expect.arrayContaining(['soVanBan', 'ngayVanBan', 'noiBanHanh', 'trichYeu', 'nguoiKy']));
    await api(t.app, director).patch(`/kho-ho-so/tai-lieu/${doc.id}`, {
      soVanBan: `01/${uniq('QĐ')}`, ngayVanBan: '2026-11-02', noiBanHanh: 'Công ty giả lập', trichYeu: 'Quyết định giả lập', nguoiKy: 'Người ký giả lập',
    }).expect(200);
    await api(t.app, siteChief).post(`/kho-ho-so/tai-lieu/${doc.id}/ban-hanh`, {}).expect((res) => expect([403, 404]).toContain(res.status));
    const issued = await api(t.app, director).post(`/kho-ho-so/tai-lieu/${doc.id}/ban-hanh`, {});
    expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    expect(issued.body.banHanhLuc).toBeTruthy();
    expect(issued.body.khoa).toBe(true);
    expect(issued.body.ghiChuKySo).toContain('chưa kiểm chữ ký số');
    // Khóa: không thêm phiên bản, không sửa mô tả thường.
    expect((await api(t.app, director).upload(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban`, pdf('v2'), 'quyet-dinh-v2.pdf')).status).toBe(400);
    expect((await api(t.app, director).patch(`/kho-ho-so/tai-lieu/${doc.id}`, { trichYeu: 'Sửa lén' })).status).toBe(400);
    // Sửa sau ban hành: người không có KHO_HO_SO_QUAN_LY bị chặn; thiếu lý do bị chặn; văn thư (quản lý kho) sửa được, có lịch sử.
    expect((await api(t.app, director).post(`/kho-ho-so/tai-lieu/${doc.id}/sua-sau-ban-hanh`, { trichYeu: 'Sửa lỗi chính tả', lyDo: 'Gõ sai' })).status).toBe(403);
    expect((await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${doc.id}/sua-sau-ban-hanh`, { trichYeu: 'Sửa lỗi chính tả' })).status).toBe(400);
    const fixed = await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${doc.id}/sua-sau-ban-hanh`, { trichYeu: 'Quyết định giả lập (đã sửa chính tả)', lyDo: 'Gõ sai chính tả' });
    expect(fixed.status, JSON.stringify(fixed.body)).toBe(201);
    expect(fixed.body.trichYeu).toBe('Quyết định giả lập (đã sửa chính tả)');
    const history = await api(t.app, director).get(`/kho-ho-so/tai-lieu/${doc.id}/lich-su`);
    const fix = (history.body as { hanhDong: string; truoc: Record<string, unknown>; sau: Record<string, unknown> }[]).find((h) => h.hanhDong === 'SUA_SAU_BAN_HANH');
    expect(fix?.truoc.trichYeu).toBe('Quyết định giả lập');
    expect(fix?.sau.trichYeu).toBe('Quyết định giả lập (đã sửa chính tả)');
    expect(fix?.sau.lyDo).toBe('Gõ sai chính tả');
    // Tệp không đổi: vẫn một phiên bản, cùng mã băm.
    const after = (await api(t.app, director).get(`/kho-ho-so/tai-lieu/${doc.id}`)).body as DocView;
    expect(after.phienBan.map((v) => v.tep?.sha256)).toEqual(doc.phienBan.map((v) => v.tep?.sha256));
    // Thay thế: lập tài liệu mới, cũ chuyển THAY_THE, vẫn xem được, trỏ sang tài liệu mới.
    const newer = await created(director, decisionFolder, pdf('quyet-dinh-thay-the'), 'quyet-dinh-moi.pdf', { loai: 'QUYET_DINH' });
    const replaced = await api(t.app, director).post(`/kho-ho-so/tai-lieu/${doc.id}/thay-the`, { taiLieuMoiId: newer.id, lyDo: 'Ban hành quyết định mới' });
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(201);
    expect(replaced.body.trangThai).toBe('THAY_THE');
    expect(replaced.body.thayTheBoi).toBe(newer.id);
    await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${doc.id}`).expect(200);
  });

  it('docs/61 mục 7 số 8: tải về kiểm lại mã băm — lệch thì báo lỗi toàn vẹn và ghi nhật ký truy cập', async () => {
    const doc = await created(director, workFolder, pdf('toan-ven-gia-lap'), 'toan-ven.pdf');
    const version = doc.phienBan[0]!;
    const path = join(uploadDir(), await storageKeyOf(version.id));
    const original = await readFile(path);
    await writeFile(path, Buffer.concat([original, Buffer.from('sua-trai-phep')]));
    const res = await api(t.app, director).get(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban/${version.id}/tep`);
    expect(res.status).toBe(500);
    expect(res.body.message).toContain('toàn vẹn');
    const log = await t.prisma.accessLog.findFirst({ where: { userId: director.id, category: 'LOI_TOAN_VEN' }, orderBy: { at: 'desc' } });
    expect((log?.detail as { taiLieuId?: string } | null)?.taiLieuId).toBe(doc.id);
    await writeFile(path, original);
    await api(t.app, director).get(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban/${version.id}/tep`).expect(200);
  });

  it('docs/61 mục 7 số 9 (PL-73): tiến trình hằng ngày chuyển DEN_HAN, không xóa gì; giữ hồ sơ chặn đến hạn; đặt giữ cần lý do và quyền quản lý', async () => {
    const due = await created(director, workFolder, pdf('het-han-gia-lap'), 'het-han.pdf');
    const held = await created(director, workFolder, pdf('dang-giu-gia-lap'), 'dang-giu.pdf');
    const never = await created(director, workFolder, pdf('khong-han-gia-lap'), 'khong-han.pdf');
    await t.prisma.projectDocument.updateMany({ where: { id: { in: [due.id, held.id] } }, data: { retentionUntil: new Date('2020-01-01T00:00:00.000Z') } });
    expect((await api(t.app, director).post(`/kho-ho-so/tai-lieu/${held.id}/giu-ho-so`, { giu: true, lyDo: 'Đang thanh tra' })).status).toBe(403);
    expect((await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${held.id}/giu-ho-so`, { giu: true })).status).toBe(400);
    const hold = await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${held.id}/giu-ho-so`, { giu: true, lyDo: 'Đang thanh tra (giả lập)' });
    expect(hold.status, JSON.stringify(hold.body)).toBe(201);
    expect(hold.body.giuHoSo).toBe(true);
    const filesBefore = await t.prisma.attachment.count({ where: { entityType: 'ProjectDocumentVersion' } });
    const marked = await markDueDocuments(t.prisma, new Date());
    expect(marked).toContain(due.id);
    expect(marked).not.toContain(held.id);
    expect(marked).not.toContain(never.id);
    const rows = await t.prisma.projectDocument.findMany({ where: { id: { in: [due.id, held.id, never.id] } } });
    expect(rows.find((r) => r.id === due.id)?.disposalStatus).toBe('DEN_HAN');
    expect(rows.find((r) => r.id === held.id)?.disposalStatus).toBe('KHONG');
    expect(rows.find((r) => r.id === never.id)?.retentionUntil).toBeNull();
    // Không xóa gì: bản ghi, tệp còn nguyên, tải được.
    expect(await t.prisma.attachment.count({ where: { entityType: 'ProjectDocumentVersion' } })).toBeGreaterThanOrEqual(filesBefore);
    await api(t.app, director).get(`/kho-ho-so/tai-lieu/${due.id}/phien-ban/${due.phienBan[0]!.id}/tep`).expect(200);
    // Danh sách Đến hạn xem xét cho người quản lý kho; người không quản lý bị chặn.
    const list = await api(t.app, clerk).get('/kho-ho-so/den-han');
    expect(list.status).toBe(200);
    expect((list.body as DocView[]).map((d) => d.id)).toContain(due.id);
    expect((await api(t.app, siteChief).get('/kho-ho-so/den-han')).status).toBe(403);
  });

  it('docs/61 mục 4.2: trùng theo thông tin (cùng loại, số, ngày, nơi ban hành) chỉ cảnh báo, không chặn', async () => {
    const info = { loai: 'CONG_VAN_DEN', soVanBan: `15/${uniq('CV')}`, ngayVanBan: '2026-10-01', noiBanHanh: 'Ban quản lý giả lập' };
    const first = await created(clerk, workFolder, pdf('cong-van-ban-1'), 'cong-van.pdf', info);
    const second = await created(clerk, workFolder, pdf('cong-van-ban-scan-lai'), 'cong-van-scan.pdf', info);
    expect(second.canhBao?.trungThongTin.map((d) => d.taiLieuId)).toEqual([first.id]);
  });
});

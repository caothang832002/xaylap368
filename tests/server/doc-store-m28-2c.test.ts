// M28-2c (docs/61 mục 4.2, 4.4, 4.10, 4.11; mục 7 số 6, 7, 9 — PL-73, PL-16 CHUA-DOI-CHIEU): phần còn lại của M28-2b.
// Gói nén kho công ty (chỉ tài liệu người tải được tải, AccessLog HO_SO_MAT khi có tài liệu hạn chế, mật); nhánh dự án M27 áp kiểm loại tệp
// theo chữ ký đầu tệp, chống trùng, lưu tệp một lần, mục lục ZIP; mốc kết thúc dự án (giai đoạn DA_DONG) để tính lại hạn lưu nhóm
// KET_THUC_DU_AN và bỏ loại trừ tài liệu đã ban hành của dự án đã kết thúc khỏi đề nghị hủy. Dữ liệu đều là giả lập.
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NON_SENSITIVE_EXPORTS, SENSITIVE_CATEGORY_LABELS } from '../../app/server/src/access/sensitive-routes.js';
import { RETENTION_KEY, defaultGeneralConfig } from '../../app/server/src/doc-store/config.js';
import { disposalProblem } from '../../app/server/src/doc-store/disposal.controller.js';
import { computeRetentionUntil, syncProjectEnd, vietnamDate } from '../../app/server/src/doc-store/lifecycle.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);

describe('M28-2c: mốc kết thúc dự án, đề nghị hủy, nhóm nhật ký (hàm thuần)', () => {
  const group = { ma: 'XD', ten: 'Hồ sơ xây dựng giả lập', soNam: 10, vinhVien: false, mocTinh: 'KET_THUC_DU_AN' as const, canCu: null };
  const anchors = { documentDate: new Date('2026-03-01T00:00:00.000Z'), issuedAt: new Date('2026-03-02T00:00:00.000Z') };

  it('docs/61 mục 4.4 (PL-73): mốc KET_THUC_DU_AN chưa xảy ra → trống; dự án đã kết thúc → ngày kết thúc + số năm; mặc định coi DA_DONG là kết thúc', () => {
    expect(computeRetentionUntil(group, anchors)).toBeNull();
    expect(computeRetentionUntil(group, { ...anchors, projectEndedAt: null })).toBeNull();
    expect(computeRetentionUntil(group, { ...anchors, projectEndedAt: new Date('2027-06-30T00:00:00.000Z') })?.toISOString().slice(0, 10)).toBe('2037-06-30');
    expect(computeRetentionUntil({ ...group, soNam: null }, { ...anchors, projectEndedAt: new Date('2027-06-30T00:00:00.000Z') })).toBeNull();
    expect(defaultGeneralConfig().giaiDoanKetThuc).toEqual(['DA_DONG']);
    // Ngày Việt Nam: 20:00 UTC ngày 05/12 là 03:00 ngày 06/12 giờ Việt Nam.
    expect(vietnamDate(new Date('2026-12-05T20:00:00.000Z')).toISOString().slice(0, 10)).toBe('2026-12-06');
  });

  it('docs/61 mục 4.4 gạch cuối: tài liệu đã ban hành của dự án chưa kết thúc bị loại trừ; dự án đã kết thúc thì đề nghị hủy được', () => {
    const base = { id: 'x', name: 'Tài liệu giả lập', scope: 'DU_AN' as const, projectId: 'p', orgUnitId: null, status: 'HIEN_HANH', issuedAt: new Date(), legalHold: false, disposalStatus: 'DEN_HAN', retentionUntil: new Date('2020-01-01') };
    expect(disposalProblem(base)).toMatch(/dự án chưa kết thúc/);
    expect(disposalProblem({ ...base, projectEndedAt: null })).toMatch(/dự án chưa kết thúc/);
    expect(disposalProblem({ ...base, projectEndedAt: new Date('2025-01-01') })).toBeNull();
    // Giữ hồ sơ vẫn chặn dù dự án đã kết thúc.
    expect(disposalProblem({ ...base, projectEndedAt: new Date('2025-01-01'), legalHold: true })).toMatch(/giữ hồ sơ/);
  });

  it('docs/61 mục 4.10: nhóm nhật ký HO_SO_MAT có nhãn; gói kho công ty được phân loại ở danh sách đường dẫn xuất (bài soát M8-2)', () => {
    expect(SENSITIVE_CATEGORY_LABELS.HO_SO_MAT).toBe('Hồ sơ hạn chế, mật');
    expect(NON_SENSITIVE_EXPORTS['kho-ho-so/thu-muc/:folderId/goi']).toMatch(/HO_SO_MAT/);
  });
});

interface DocView { id: string; trangThaiHuy: string; phienBan: { id: string; so: number; mucLucNen: string | null; tep: { id: string; sha256: string } | null }[] }

describe.skipIf(!hasDatabase)('M28-2c: gói kho công ty, nhánh dự án áp quy tắc kho, mốc kết thúc dự án (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let clerk: TestUser;
  let projectId: string;
  let legalFolder: string; // thư mục 01 của cây dự án M27

  const download = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url).buffer(true).parse((stream, cb) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status, res.status === 200 ? '' : String(res.body)).toBe(status);
    return res;
  };
  const catalogOf = async (body: Buffer) => (await (await JSZip.loadAsync(body)).file('MUC-LUC.txt')!.async('string'));
  const projectUpload = (user: TestUser, bytes: Buffer, fileName: string, fields: Record<string, string> = {}) =>
    api(t.app, user).upload(`/du-an/${projectId}/ho-so/tai-lieu`, bytes, fileName, { thuMucId: legalFolder, ten: fileName, ...fields });
  const storageKeyOf = async (versionId: string) => (await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: versionId } })).storageKey;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-2c' });
    expect(project.status).toBe(201);
    projectId = project.body.id as string;
    const tree = (await api(t.app, director).get(`/du-an/${projectId}/ho-so/thu-muc`)).body as { id: string; maMau: string | null }[];
    legalFolder = tree.find((folder) => folder.maMau === '01')!.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 4.1, 4.9, 4.10: gói thư mục kho công ty chỉ có tài liệu người tải được tải; có tài liệu HAN_CHE/MAT thì ghi AccessLog HO_SO_MAT kèm mã tài liệu', async () => {
    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Gói giả lập ${uniq('m28-2c')}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    const folderId = folder.body.id as string;
    const child = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: 'Thư mục con giả lập', chaId: folderId });
    expect(child.status, JSON.stringify(child.body)).toBe(201);
    const put = async (target: string, fileName: string, doMat: string) => {
      const res = await api(t.app, director).upload('/kho-ho-so/tai-lieu', pdf(fileName), fileName, { thuMucId: target, ten: fileName, doMat });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body as DocView;
    };
    const normal = await put(folderId, 'thong-bao-chung.pdf', 'BINH_THUONG');
    const nested = await put(child.body.id as string, 'bao-cao-con.pdf', 'BINH_THUONG');
    const limited = await put(folderId, 'bang-luong-han-che.pdf', 'HAN_CHE');
    const secret = await put(folderId, 'nghi-quyet-mat.pdf', 'MAT');
    const destroyed = await put(folderId, 'da-huy-tep.pdf', 'BINH_THUONG');
    await t.prisma.projectDocument.update({ where: { id: destroyed.id }, data: { disposalStatus: 'DA_HUY_TEP' } });
    const url = `/kho-ho-so/thu-muc/${folderId}/goi`;

    // Ban giám đốc: xem được cả HAN_CHE và MAT (vai trò mặc định) → gói đủ, một dòng nhật ký có hai mã tài liệu.
    const full = await download(director, url);
    expect(full.headers['content-type']).toContain('application/zip');
    const fullCatalog = await catalogOf(full.body as Buffer);
    for (const name of ['thong-bao-chung.pdf', 'bao-cao-con.pdf', 'bang-luong-han-che.pdf', 'nghi-quyet-mat.pdf']) expect(fullCatalog).toContain(name);
    expect(fullCatalog).toMatch(/da-huy-tep\.pdf\tTài liệu \(tệp đã hủy theo biên bản/);
    const pack = await JSZip.loadAsync(full.body as Buffer);
    expect(Object.keys(pack.files).some((path) => path.includes('Thư mục con giả lập/bao-cao-con.pdf'))).toBe(true);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: director.id, category: 'HO_SO_MAT', path: `/api${url}` } });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.kind).toBe('XUAT_NHAY_CAM');
    expect(((logs[0]!.detail as { taiLieuIds: string[] }).taiLieuIds).sort()).toEqual([limited.id, secret.id].sort());

    // Văn thư: không có KHO_HO_SO_XEM_HAN_CHE, không thuộc vai trò xem mật → chỉ tài liệu thường, không ghi nhật ký.
    const plain = await catalogOf((await download(clerk, url)).body as Buffer);
    expect(plain).toContain('thong-bao-chung.pdf');
    expect(plain).toContain('bao-cao-con.pdf');
    expect(plain).not.toContain('bang-luong-han-che.pdf');
    expect(plain).not.toContain('nghi-quyet-mat.pdf');
    expect(await t.prisma.accessLog.count({ where: { userId: clerk.id, category: 'HO_SO_MAT' } })).toBe(0);

    // Chỉ định mức XEM (chỉ xem trực tuyến) không vào gói; mức XEM_TAI vào gói và ghi nhật ký.
    await t.prisma.documentAccessGrant.create({ data: { documentId: limited.id, userId: clerk.id, level: 'XEM', reason: 'Xem để đối chiếu (giả lập)', grantedById: admin.id } });
    await t.prisma.documentAccessGrant.create({ data: { documentId: secret.id, userId: clerk.id, level: 'XEM_TAI', reason: 'Lưu bản sao (giả lập)', grantedById: admin.id } });
    const granted = await catalogOf((await download(clerk, url)).body as Buffer);
    expect(granted).not.toContain('bang-luong-han-che.pdf');
    expect(granted).toContain('nghi-quyet-mat.pdf');
    const clerkLog = await t.prisma.accessLog.findFirstOrThrow({ where: { userId: clerk.id, category: 'HO_SO_MAT' } });
    expect((clerkLog.detail as { taiLieuIds: string[] }).taiLieuIds).toEqual([secret.id]);
    expect(normal.id && nested.id).toBeTruthy();

    // Người ngoài phạm vi: tài khoản ngoài không dùng được; thư mục dự án không đi qua đường dẫn này.
    const external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    expect((await api(t.app, external).get(url)).status).toBe(404);
    expect((await api(t.app, director).get(`/kho-ho-so/thu-muc/${legalFolder}/goi`)).status).toBe(404);
  });

  it('docs/61 mục 7 số 6, 7 (nhánh dự án M27): nội dung lệch đuôi bị từ chối; tải lại cùng tệp báo trùng kèm chỗ đã có; vẫn lưu cần lý do và dùng chung tệp vật lý; thêm làm phiên bản; ZIP đọc mục lục', async () => {
    const fake = await projectUpload(director, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)]), 'gia-mao.pdf');
    expect(fake.status).toBe(400);
    expect(String(fake.body.message)).toMatch(/Loại tệp không được phép/);
    expect((await projectUpload(director, Buffer.from('noi-dung-khong-phai-pdf'), 'khong-phai.pdf')).status).toBe(400);

    const bytes = pdf('giay-phep-xay-dung');
    const first = await projectUpload(director, bytes, 'giay-phep-xay-dung.pdf');
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const original = first.body as DocView;

    const again = await projectUpload(director, bytes, 'giay-phep-ban-sao.pdf');
    expect(again.status).toBe(409);
    expect(String(again.body.message)).toMatch(/Tệp này đã có ở:.*giay-phep-xay-dung\.pdf/);
    expect((again.body.trung as { taiLieuId: string }[]).map((item) => item.taiLieuId)).toContain(original.id);

    expect((await projectUpload(director, bytes, 'giay-phep-ban-sao.pdf', { xuLyTrung: 'TAI_LIEU_MOI' })).status).toBe(400);
    const copy = await projectUpload(director, bytes, 'giay-phep-ban-sao.pdf', { xuLyTrung: 'TAI_LIEU_MOI', lyDoTrung: 'Lưu thêm bản để tra cứu (giả lập)' });
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    const copyDoc = copy.body as DocView;
    expect(await storageKeyOf(copyDoc.phienBan[0]!.id)).toBe(await storageKeyOf(original.phienBan[0]!.id));

    const asVersion = await projectUpload(director, bytes, 'giay-phep-phien-ban.pdf', { xuLyTrung: 'PHIEN_BAN', taiLieuTrungId: original.id });
    expect(asVersion.status, JSON.stringify(asVersion.body)).toBe(201);
    expect((asVersion.body as DocView).id).toBe(original.id);
    expect((asVersion.body as DocView).phienBan.map((version) => version.so)).toEqual([1, 2]);

    // Tệp trùng ở tài liệu người tải KHÔNG xem được (MAT của người khác): không báo, lưu bình thường.
    const secretBytes = pdf('ho-so-mat-du-an');
    expect((await projectUpload(director, secretBytes, 'mat-du-an.pdf', { doMat: 'MAT' })).status).toBe(201);
    const chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const silent = await projectUpload(chief, secretBytes, 'tep-cua-chi-huy.pdf');
    expect(silent.status, JSON.stringify(silent.body)).toBe(201);

    const zip = new JSZip();
    zip.file('ban-ve/mat-bang-T3.pdf', 'gia lap');
    const zipped = await projectUpload(director, Buffer.from(await zip.generateAsync({ type: 'nodebuffer' })), 'goi-ban-ve.zip');
    expect(zipped.status, JSON.stringify(zipped.body)).toBe(201);
    const versionId = (zipped.body as DocView).phienBan[0]!.id;
    expect(await t.prisma.archiveEntry.findMany({ where: { versionId }, select: { path: true } })).toEqual([{ path: 'ban-ve/mat-bang-T3.pdf' }]);
  });

  it('docs/61 mục 4.4 (PL-73): giai đoạn DA_DONG ghi mốc kết thúc dự án, tính lại hạn lưu nhóm KET_THUC_DU_AN; mở lại thì xóa mốc, tài liệu đến hạn về KHONG; đề nghị hủy chỉ khi dự án đã kết thúc', async () => {
    const res = await projectUpload(director, pdf('bien-ban-ban-giao'), 'bien-ban-ban-giao.pdf');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const docId = (res.body as DocView).id;
    const groupCode = uniq('XD').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { issuedAt: new Date('2026-03-02T00:00:00.000Z'), documentDate: new Date('2026-03-01T00:00:00.000Z'), retentionGroup: groupCode } });

    // Nhóm thời hạn có số năm chỉ trong bài này (không sửa cấu hình chung đang dùng ở bài khác chạy song song).
    const groups = { nhom: [{ ma: groupCode, ten: 'Hồ sơ xây dựng giả lập', soNam: 1, vinhVien: false, mocTinh: 'KET_THUC_DU_AN', canCu: null }] };
    const db = new Proxy(t.prisma, {
      get(target, prop, receiver) {
        if (prop === 'appSetting') {
          return { findUnique: async (args: { where: { key: string } }) => (args.where.key === RETENTION_KEY ? { value: groups } : target.appSetting.findUnique(args)) };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    // Qua API: đổi giai đoạn sang DA_DONG → có mốc kết thúc là hôm nay (giờ Việt Nam), nhật ký thay đổi.
    const closed = await api(t.app, admin).patch(`/du-an/${projectId}`, { giaiDoan: 'DA_DONG' });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const today = vietnamDate(new Date()).toISOString().slice(0, 10);
    expect(String(closed.body.endedAt).slice(0, 10)).toBe(today);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'Project', entityId: projectId, action: 'KET_THUC_DU_AN' } })).toBe(1);

    // Tính lại hạn lưu theo nhóm có số năm: mốc kết thúc + 1 năm.
    await t.prisma.project.update({ where: { id: projectId }, data: { endedAt: new Date('2024-06-30T00:00:00.000Z') } });
    const sync = await syncProjectEnd(db, projectId, admin.id);
    expect(sync.changed).toBe(false);
    expect(sync.recomputed).toBe(1);
    const recomputed = await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } });
    expect(recomputed.retentionUntil?.toISOString().slice(0, 10)).toBe('2025-06-30');

    // Đến hạn (tiến trình hằng ngày) → dự án đã kết thúc nên tài liệu đã ban hành đề nghị hủy được (quản trị có quyền quản lý kho).
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { disposalStatus: 'DEN_HAN' } });
    const made = await api(t.app, admin).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [docId], lyDo: 'Hết hạn lưu trữ sau khi dự án kết thúc (giả lập)' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId }, select: { disposalStatus: true } })).toEqual({ disposalStatus: 'DE_NGHI_HUY' });
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { disposalStatus: 'DEN_HAN' } });

    // Mở lại dự án: xóa mốc, hạn lưu trống, tài liệu đến hạn về KHONG; đề nghị hủy bị loại trừ lại.
    const reopened = await api(t.app, admin).patch(`/du-an/${projectId}`, { giaiDoan: 'THI_CONG' });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    expect((await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } })).endedAt).toBeNull();
    await syncProjectEnd(db, projectId, admin.id);
    const back = await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } });
    expect(back.retentionUntil).toBeNull();
    expect(back.disposalStatus).toBe('KHONG');
    await t.prisma.projectDocument.update({ where: { id: docId }, data: { disposalStatus: 'DEN_HAN' } });
    const refused = await api(t.app, admin).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [docId], lyDo: 'Thử lại (giả lập)' });
    expect(refused.status).toBe(400);
    expect(String(refused.body.message)).toMatch(/dự án chưa kết thúc/);
    // Tiến trình không xóa gì: bản ghi và tệp còn nguyên.
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: docId } })).status).not.toBe('HUY');
  });
});

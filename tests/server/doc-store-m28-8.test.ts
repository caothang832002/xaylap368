// M28-8 (docs/61 mục 3.9, 4.9, 4.10, 4.11; mục 7 số 14, 15 — PL-17, PL-44, PL-45 CHUA-DOI-CHIEU): kho hồ sơ — chia sẻ cho tài khoản ngoài
// (DocumentShare có hạn, tài liệu MAT không chia sẻ, HAN_CHE cần KHO_HO_SO_QUAN_LY), nhật ký truy cập theo độ mật (HO_SO_MAT có mã tài liệu),
// writeAudit chia sẻ – thu hồi, bảng kê dữ liệu cá nhân M8-3. Dữ liệu đều là giả lập.
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NON_SENSITIVE_EXPORTS, SENSITIVE_CATEGORY_LABELS } from '../../app/server/src/access/sensitive-routes.js';
import { shareActive, shareExpiryProblem } from '../../app/server/src/doc-store/share.controller.js';
import { PERSONAL_DATA_INVENTORY, USER_DOCUMENT_REFERENCES } from '../../app/server/src/privacy/personal-data.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DAY = 24 * 60 * 60 * 1000;
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

describe('M28-8: chia sẻ ra ngoài, nhóm nhật ký, bảng kê dữ liệu cá nhân (hàm thuần)', () => {
  it('docs/61 mục 3.9: hạn chia sẻ bắt buộc sau hiện tại, không quá số ngày cấu hình; hết hạn hoặc thu hồi thì mất hiệu lực', () => {
    const now = new Date('2026-12-06T00:00:00.000Z');
    expect(shareExpiryProblem(new Date('2026-12-05T23:00:00.000Z'), 30, now)).toMatch(/sau thời điểm hiện tại/);
    expect(shareExpiryProblem(new Date('2026-12-20T00:00:00.000Z'), 30, now)).toBeNull();
    expect(shareExpiryProblem(new Date('2027-01-05T00:00:00.000Z'), 30, now)).toBeNull();
    expect(shareExpiryProblem(new Date('2027-01-05T00:00:01.000Z'), 30, now)).toMatch(/tối đa 30 ngày/);
    expect(shareActive({ revokedAt: null, expiresAt: new Date('2026-12-07T00:00:00.000Z') }, now)).toBe(true);
    expect(shareActive({ revokedAt: null, expiresAt: now }, now)).toBe(false);
    expect(shareActive({ revokedAt: new Date('2026-12-05T00:00:00.000Z'), expiresAt: new Date('2026-12-07T00:00:00.000Z') }, now)).toBe(false);
  });

  it('docs/61 mục 4.10, 4.11 (PL-17): nhóm nhật ký có nhãn; bảng kê M8-3 có danh sách chỉ định – chia sẻ, nơi gửi cá nhân, chữ trong văn bản (không tự xóa)', () => {
    expect(SENSITIVE_CATEGORY_LABELS.HO_SO_MAT).toBe('Hồ sơ hạn chế, mật');
    expect(SENSITIVE_CATEGORY_LABELS.HO_SO_CHIA_SE_NGOAI).toBe('Hồ sơ chia sẻ cho tài khoản ngoài');
    // Bài soát đường dẫn xuất của M8-2: gói kho công ty và gói hồ sơ dự án vẫn được phân loại.
    expect(NON_SENSITIVE_EXPORTS['kho-ho-so/thu-muc/:folderId/goi']).toBeTruthy();
    expect(NON_SENSITIVE_EXPORTS['du-an/:projectId/ho-so/thu-muc/:folderId/goi']).toBeTruthy();
    const byCode = new Map(PERSONAL_DATA_INVENTORY.map((entry) => [entry.ma, entry]));
    expect(byCode.get('KHO_HO_SO_NGUOI_XEM')?.truong).toEqual(expect.arrayContaining(['DocumentAccessGrant.userId', 'DocumentShare.userId']));
    expect(byCode.get('VAN_THU_NOI_GUI_CA_NHAN')?.truong).toContain('Correspondence.senderName');
    const text = byCode.get('KHO_HO_SO_CHU_TRONG_VAN_BAN');
    expect(text?.khiXoa).toBe('THU_CONG');
    expect(text?.ghiChu).toMatch(/KHÔNG tự xóa.*PL-17/);
    expect(USER_DOCUMENT_REFERENCES).toEqual(expect.arrayContaining(['DocumentShare.userId', 'DocumentShare.sharedById', 'DocumentShare.revokedById']));
  });
});

interface DocView { id: string; phienBan: { id: string; tep: { id: string } | null }[] }

describe.skipIf(!hasDatabase)('M28-8: chia sẻ cho tài khoản ngoài và nhật ký truy cập theo độ mật (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let clerk: TestUser; // VAN_THU: KHO_HO_SO_CHIA_SE + KHO_HO_SO_QUAN_LY, không xem HAN_CHE
  let contracts: TestUser; // PHONG_HOP_DONG: KHO_HO_SO_CHIA_SE, không quản lý kho
  let supervisor: TestUser; // tài khoản ngoài, tư vấn giám sát của dự án
  let otherOutsider: TestUser; // tài khoản ngoài khác
  let projectId: string;
  let folderId: string;
  let normal: DocView;
  let limited: DocView;
  let secret: DocView;

  const getBytes = (user: TestUser, url: string) => api(t.app, user).get(url).buffer(true).parse((stream, cb) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  const put = async (user: TestUser, target: string, fileName: string, doMat: string) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', pdf(fileName), fileName, { thuMucId: target, ten: fileName, doMat });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as DocView;
  };
  const share = (user: TestUser, body: Record<string, unknown>) => api(t.app, user).post('/kho-ho-so/chia-se', { nguoiDungId: supervisor.id, hetHan: inDays(7), lyDo: 'Gửi tư vấn giám sát đối chiếu (giả lập)', ...body });
  const shareLogs = (shareId: string) => t.prisma.accessLog.findMany({ where: { userId: supervisor.id, category: 'HO_SO_CHIA_SE_NGOAI' }, orderBy: { at: 'asc' } })
    .then((rows) => rows.filter((row) => (row.detail as { chiaSeId?: string }).chiaSeId === shareId));

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-8' });
    expect(project.status).toBe(201);
    projectId = project.body.id as string;
    supervisor = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    otherOutsider = await createUser(t.prisma, [{ role: 'CHU_DAU_TU', projectId }]);
    await t.prisma.user.updateMany({ where: { id: { in: [supervisor.id, otherOutsider.id] } }, data: { external: true } });
    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Chia sẻ giả lập ${uniq('m28-8')}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    folderId = folder.body.id as string;
    normal = await put(director, folderId, 'thong-bao-thi-cong.pdf', 'BINH_THUONG');
    limited = await put(director, folderId, 'bao-cao-han-che.pdf', 'HAN_CHE');
    secret = await put(director, folderId, 'nghi-quyet-mat.pdf', 'MAT');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 7 số 14: không có chia sẻ → 403; chia sẻ còn hạn → mở đúng tài liệu, mỗi lần mở ghi AccessLog và tăng số lần mở; thu hồi, hết hạn → 403', async () => {
    // Không có chia sẻ: đường dẫn nội bộ của kho, sổ văn thư đóng với tài khoản ngoài; mã chia sẻ bịa ra cũng 403.
    expect((await api(t.app, supervisor).get(`/kho-ho-so/tai-lieu/${normal.id}`)).status).toBe(403);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/tai-lieu/${normal.id}/phien-ban/${normal.phienBan[0]!.id}/tep`)).status).toBe(403);
    expect((await api(t.app, supervisor).get('/van-thu/so')).status).toBe(403);
    expect((await api(t.app, supervisor).get('/van-thu/muc')).status).toBe(403);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${randomUUID()}`)).status).toBe(403);
    expect((await api(t.app, supervisor).get('/kho-ho-so/duoc-chia-se')).body).toEqual([]);

    // Phòng hợp đồng (KHO_HO_SO_CHIA_SE) chia sẻ tài liệu thường, chỉ cho xem.
    const created = await share(contracts, { taiLieuId: normal.id });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const shareId = created.body.id as string;
    expect(created.body).toMatchObject({ choTai: false, conHieuLuc: true, soLanMo: 0 });
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'DocumentShare', entityId: shareId, action: 'CHIA_SE_NGOAI' } });
    expect(audit?.userId).toBe(contracts.id);

    const mine = await api(t.app, supervisor).get('/kho-ho-so/duoc-chia-se');
    expect(mine.status).toBe(200);
    expect(mine.body).toEqual([expect.objectContaining({ id: shareId, loai: 'TAI_LIEU', ten: 'thong-bao-thi-cong.pdf', choTai: false })]);
    const opened = await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${shareId}`);
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    expect(opened.body.taiLieu.map((doc: { id: string }) => doc.id)).toEqual([normal.id]);
    // Chỉ cho xem: tải → 403, xem trực tuyến được.
    const versionId = normal.phienBan[0]!.id;
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${shareId}/phien-ban/${versionId}/tep`)).status).toBe(403);
    const viewed = await getBytes(supervisor, `/kho-ho-so/duoc-chia-se/${shareId}/phien-ban/${versionId}/tep?xem=1`);
    expect(viewed.status).toBe(200);
    expect(viewed.headers['content-disposition']).toMatch(/^inline/);
    // Phiên bản không thuộc chia sẻ → 404, không lộ tệp khác.
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${shareId}/phien-ban/${secret.phienBan[0]!.id}/tep?xem=1`)).status).toBe(404);

    const logs = await shareLogs(shareId);
    expect(logs.map((row) => row.kind)).toEqual(['XEM_NHAY_CAM', 'XEM_NHAY_CAM']);
    expect(logs[0]!.detail).toMatchObject({ taiLieuIds: [normal.id] });
    expect(logs[1]!.detail).toMatchObject({ taiLieuId: normal.id, phienBanId: versionId, thaoTac: 'XEM_TRUC_TUYEN' });
    expect((await t.prisma.documentShare.findUniqueOrThrow({ where: { id: shareId } })).openCount).toBe(2);

    // Tài khoản ngoài khác không mở được chia sẻ không dành cho mình.
    expect((await api(t.app, otherOutsider).get(`/kho-ho-so/duoc-chia-se/${shareId}`)).status).toBe(403);
    // Danh sách chia sẻ của tài liệu (người có quyền chia sẻ) có số lần mở.
    const list = await api(t.app, clerk).get(`/kho-ho-so/chia-se?taiLieuId=${normal.id}`);
    expect(list.status).toBe(200);
    expect(list.body[0]).toMatchObject({ id: shareId, soLanMo: 2, nguoiDungId: supervisor.id });

    // Thu hồi: người đã chia sẻ thu hồi được; sau đó 403.
    const revoked = await api(t.app, contracts).post(`/kho-ho-so/chia-se/${shareId}/thu-hoi`, { lyDo: 'Đã hết việc đối chiếu' });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(201);
    expect(revoked.body.conHieuLuc).toBe(false);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${shareId}`)).status).toBe(403);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'DocumentShare', entityId: shareId, action: 'THU_HOI_CHIA_SE' } })).toBe(1);

    // Chia sẻ cho tải; hết hạn → 403.
    const download = await share(clerk, { taiLieuId: normal.id, choTai: true });
    expect(download.status, JSON.stringify(download.body)).toBe(201);
    const got = await getBytes(supervisor, `/kho-ho-so/duoc-chia-se/${download.body.id}/phien-ban/${versionId}/tep`);
    expect(got.status).toBe(200);
    expect((got.body as Buffer).subarray(0, 8).toString()).toBe('%PDF-1.4');
    expect((await shareLogs(download.body.id as string)).at(-1)).toMatchObject({ kind: 'XUAT_NHAY_CAM' });
    await t.prisma.documentShare.update({ where: { id: download.body.id as string }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${download.body.id}`)).status).toBe(403);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${download.body.id}/phien-ban/${versionId}/tep`)).status).toBe(403);
  });

  it('docs/61 mục 3.9, 4.9: tài liệu MAT không chia sẻ được; HAN_CHE cần KHO_HO_SO_QUAN_LY; hạn quá cấu hình, người nhận trong công ty bị từ chối; đổi sang MAT sau khi chia sẻ thì đóng', async () => {
    expect((await share(director, { taiLieuId: secret.id })).status).toBe(400);
    // Phòng hợp đồng tự tải tài liệu HAN_CHE của mình (xem được vì là người tạo) nhưng không có quyền quản lý kho → 403.
    const own = await put(contracts, folderId, 'han-che-cua-phong-hop-dong.pdf', 'HAN_CHE');
    expect((await share(contracts, { taiLieuId: own.id })).status).toBe(403);
    // Văn thư không xem được tài liệu HAN_CHE của người khác → như không có.
    expect((await share(clerk, { taiLieuId: limited.id })).status).toBe(404);
    // Người có quyền quản lý kho và xem được → chia sẻ được.
    await t.prisma.documentAccessGrant.create({ data: { documentId: limited.id, userId: clerk.id, level: 'XEM_TAI', reason: 'Gửi đối chiếu (giả lập)', grantedById: admin.id } });
    const okLimited = await share(clerk, { taiLieuId: limited.id });
    expect(okLimited.status, JSON.stringify(okLimited.body)).toBe(201);
    // Hạn quá 30 ngày, thiếu lý do, người nhận nội bộ.
    expect((await share(clerk, { taiLieuId: normal.id, hetHan: inDays(31) })).status).toBe(400);
    expect((await share(clerk, { taiLieuId: normal.id, lyDo: '' })).status).toBe(400);
    expect((await share(clerk, { taiLieuId: normal.id, nguoiDungId: director.id })).status).toBe(400);
    // Ban giám đốc không có quyền chia sẻ ra ngoài.
    expect((await share(director, { taiLieuId: normal.id })).status).toBe(403);

    // Tài liệu đổi sang MAT sau khi chia sẻ → không mở được nữa, không còn trong danh sách.
    const other = await put(director, folderId, 'se-doi-thanh-mat.pdf', 'BINH_THUONG');
    const later = await share(clerk, { taiLieuId: other.id });
    expect(later.status).toBe(201);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${later.body.id}`)).status).toBe(200);
    await t.prisma.projectDocument.update({ where: { id: other.id }, data: { confidentiality: 'MAT' } });
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${later.body.id}`)).status).toBe(403);
    expect(((await api(t.app, supervisor).get('/kho-ho-so/duoc-chia-se')).body as { id: string }[]).some((row) => row.id === later.body.id)).toBe(false);

    // Chia sẻ thư mục: chỉ tài liệu BINH_THUONG trong thư mục (không HAN_CHE, không MAT).
    const byFolder = await share(clerk, { thuMucId: folderId });
    expect(byFolder.status, JSON.stringify(byFolder.body)).toBe(201);
    const content = await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${byFolder.body.id}`);
    expect(content.status).toBe(200);
    const names = (content.body.taiLieu as { ten: string }[]).map((doc) => doc.ten);
    expect(names).toContain('thong-bao-thi-cong.pdf');
    expect(names).not.toContain('bao-cao-han-che.pdf');
    expect(names).not.toContain('nghi-quyet-mat.pdf');
    expect(names).not.toContain('han-che-cua-phong-hop-dong.pdf');
  });

  it('docs/61 mục 7 số 15: xem, tải tài liệu HAN_CHE/MAT ghi AccessLog nhóm HO_SO_MAT có mã tài liệu (kho, đường dẫn tệp chung, hồ sơ dự án); BINH_THUONG không ghi', async () => {
    const count = (documentId: string) => t.prisma.accessLog.findMany({ where: { userId: director.id, category: 'HO_SO_MAT' }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })
      .then((rows) => rows.filter((row) => (row.detail as { taiLieuId?: string }).taiLieuId === documentId));
    const before = await t.prisma.accessLog.count({ where: { userId: director.id, category: 'HO_SO_MAT' } });
    expect((await api(t.app, director).get(`/kho-ho-so/tai-lieu/${normal.id}`)).status).toBe(200);
    expect((await getBytes(director, `/kho-ho-so/tai-lieu/${normal.id}/phien-ban/${normal.phienBan[0]!.id}/tep`)).status).toBe(200);
    expect(await t.prisma.accessLog.count({ where: { userId: director.id, category: 'HO_SO_MAT' } })).toBe(before);

    expect((await api(t.app, director).get(`/kho-ho-so/tai-lieu/${limited.id}`)).status).toBe(200);
    const viewed = await getBytes(director, `/kho-ho-so/tai-lieu/${limited.id}/phien-ban/${limited.phienBan[0]!.id}/tep?xem=1`);
    expect(viewed.headers['content-disposition']).toMatch(/^inline/);
    expect((await getBytes(director, `/kho-ho-so/tai-lieu/${secret.id}/phien-ban/${secret.phienBan[0]!.id}/tep`)).status).toBe(200);
    expect((await getBytes(director, `/tep/${secret.phienBan[0]!.tep!.id}`)).status).toBe(200);
    const limitedLogs = await count(limited.id);
    expect(limitedLogs.map((row) => [row.kind, (row.detail as { thaoTac: string }).thaoTac]).sort()).toEqual([['XEM_NHAY_CAM', 'XEM_CHI_TIET'], ['XEM_NHAY_CAM', 'XEM_TRUC_TUYEN']]);
    const secretLogs = await count(secret.id);
    expect(secretLogs.map((row) => [row.kind, row.path]).sort()).toEqual([
      ['XUAT_NHAY_CAM', `/api/kho-ho-so/tai-lieu/${secret.id}/phien-ban/${secret.phienBan[0]!.id}/tep`],
      ['XUAT_NHAY_CAM', `/api/tep/${secret.phienBan[0]!.tep!.id}`],
    ].sort());
    expect(secretLogs.find((row) => row.path?.startsWith('/api/kho-ho-so'))!.detail).toMatchObject({ doMat: 'MAT', phienBanId: secret.phienBan[0]!.id });

    // Nhánh dự án (M27): xem chi tiết và gói thư mục có tài liệu HAN_CHE → nhóm HO_SO_MAT kèm mã tài liệu.
    const tree = (await api(t.app, director).get(`/du-an/${projectId}/ho-so/thu-muc`)).body as { id: string; maMau: string | null }[];
    const legal = tree.find((folder) => folder.maMau === '01')!.id;
    const up = await api(t.app, director).upload(`/du-an/${projectId}/ho-so/tai-lieu`, pdf('ho-so-du-an-han-che'), 'ho-so-du-an-han-che.pdf', { thuMucId: legal, ten: 'ho-so-du-an-han-che.pdf', doMat: 'HAN_CHE' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const projectDoc = up.body.id as string;
    expect((await api(t.app, director).get(`/du-an/${projectId}/ho-so/tai-lieu/${projectDoc}`)).status).toBe(200);
    expect((await count(projectDoc)).map((row) => [row.kind, row.projectId])).toEqual([['XEM_NHAY_CAM', projectId]]);
    const zip = await getBytes(director, `/du-an/${projectId}/ho-so/thu-muc/${legal}/goi`);
    expect(zip.status).toBe(200);
    const catalog = await (await JSZip.loadAsync(zip.body as Buffer)).file('MUC-LUC.txt')!.async('string');
    expect(catalog).toContain('ho-so-du-an-han-che.pdf');
    const zipLog = await t.prisma.accessLog.findFirst({ where: { userId: director.id, category: 'HO_SO_MAT', path: `/api/du-an/${projectId}/ho-so/thu-muc/${legal}/goi` } });
    expect(zipLog?.kind).toBe('XUAT_NHAY_CAM');
    expect((zipLog?.detail as { taiLieuIds: string[] }).taiLieuIds).toEqual([projectDoc]);
  });
});

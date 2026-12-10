// VC-3 (docs/74): phiếu chuyển giao tài liệu kho hồ sơ cho tài khoản ngoài — số phiếu, mục đích, danh mục đúng phiên bản, chia sẻ có hạn
// (dùng lại M28-8), bên nhận xác nhận đã nhận, hủy phiếu thu hồi chia sẻ, dấu vết. Dữ liệu đều là giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { transmittalNumber, transmittalProblem, type TransmittalCandidate } from '../../app/server/src/doc-store/transmittal.controller.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DAY = 24 * 60 * 60 * 1000;
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

describe('VC-3: phiếu chuyển giao (hàm thuần)', () => {
  it('số phiếu PCG-<năm giờ Việt Nam>-<4 chữ số>, tăng trong năm, sang năm mới bắt đầu lại từ 1', () => {
    expect(transmittalNumber(new Date('2026-12-10T05:00:00.000Z'), null)).toBe('PCG-2026-0001');
    expect(transmittalNumber(new Date('2026-12-10T05:00:00.000Z'), 'PCG-2026-0041')).toBe('PCG-2026-0042');
    // 31/12/2026 18:00 UTC là 01:00 ngày 01/01/2027 giờ Việt Nam.
    expect(transmittalNumber(new Date('2026-12-31T18:00:00.000Z'), 'PCG-2026-0099')).toBe('PCG-2027-0001');
  });

  it('nội dung phiếu: cùng một kho, không MAT, không hủy, có tệp; để thi công không gửi bản bị thay thế, hồ sơ thiết kế chưa Phát hành', () => {
    const base: TransmittalCandidate = {
      name: 'Bản vẽ A', scope: 'DU_AN', projectId: 'p1', orgUnitId: null, confidentiality: 'BINH_THUONG', status: 'HIEN_HANH',
      disposalStatus: 'KHONG', versionCount: 1, usableForConstruction: null,
    };
    expect(transmittalProblem('DE_THI_CONG', [base])).toBeNull();
    expect(transmittalProblem('DE_BIET', [])).toMatch(/ít nhất một/);
    expect(transmittalProblem('DE_BIET', [base, { ...base, name: 'B', projectId: 'p2' }])).toMatch(/cùng một dự án/);
    expect(transmittalProblem('DE_BIET', [base, { ...base, name: 'B', scope: 'CONG_TY', projectId: null }])).toMatch(/cùng một dự án/);
    expect(transmittalProblem('DE_BIET', [{ ...base, confidentiality: 'MAT' }])).toMatch(/mật/);
    expect(transmittalProblem('DE_BIET', [{ ...base, status: 'HUY' }])).toMatch(/đã hủy/);
    expect(transmittalProblem('DE_BIET', [{ ...base, disposalStatus: 'DA_HUY_TEP' }])).toMatch(/đã hủy/);
    expect(transmittalProblem('DE_BIET', [{ ...base, versionCount: 0 }])).toMatch(/chưa có tệp/);
    // Bản bị thay thế: gửi để biết, để duyệt được; để thi công thì không.
    expect(transmittalProblem('DE_BIET', [{ ...base, status: 'THAY_THE' }])).toBeNull();
    expect(transmittalProblem('DE_THI_CONG', [{ ...base, status: 'THAY_THE' }])).toMatch(/bị thay thế/);
    // Hồ sơ thiết kế (VC-1d): chỉ bản được dùng thi công mới gửi để thi công.
    expect(transmittalProblem('DE_THI_CONG', [{ ...base, usableForConstruction: false }])).toMatch(/chưa Phát hành/);
    expect(transmittalProblem('DE_DUYET', [{ ...base, usableForConstruction: false }])).toBeNull();
    expect(transmittalProblem('DE_THI_CONG', [{ ...base, usableForConstruction: true }])).toBeNull();
  });
});

interface DocView { id: string; phienBan: { id: string; so: number; tep: { sha256: string } | null }[] }

describe.skipIf(!hasDatabase)('VC-3: phiếu chuyển giao tài liệu (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser; // ban giám đốc: tải lên, ban hành; không có quyền chia sẻ ra ngoài
  let clerk: TestUser; // văn thư: KHO_HO_SO_CHIA_SE + KHO_HO_SO_QUAN_LY
  let contracts: TestUser; // phòng hợp đồng: KHO_HO_SO_CHIA_SE, không quản lý kho
  let supervisor: TestUser; // tài khoản ngoài, tư vấn giám sát
  let otherOutsider: TestUser; // tài khoản ngoài khác
  let folderId: string;
  let normal: DocView;
  let secret: DocView;

  const put = async (user: TestUser, fileName: string, extra: Record<string, string> = {}) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', pdf(fileName), fileName, { thuMucId: folderId, ten: fileName, doMat: 'BINH_THUONG', ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as DocView;
  };
  const send = (user: TestUser, body: Record<string, unknown>) => api(t.app, user).post('/kho-ho-so/phieu-chuyen-giao', {
    nguoiNhanId: supervisor.id, mucDich: 'DE_BIET', hetHan: inDays(14), ...body,
  });

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập VC-3' });
    expect(project.status).toBe(201);
    const projectId = project.body.id as string;
    supervisor = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    otherOutsider = await createUser(t.prisma, [{ role: 'CHU_DAU_TU', projectId }]);
    await t.prisma.user.updateMany({ where: { id: { in: [supervisor.id, otherOutsider.id] } }, data: { external: true } });
    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Chuyển giao giả lập ${uniq('vc3')}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    folderId = folder.body.id as string;
    normal = await put(director, 'thong-bao-khoi-cong.pdf');
    secret = await put(director, 'nghi-quyet-mat.pdf', { doMat: 'MAT' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('lập phiếu: số phiếu, danh mục ghi đúng phiên bản và mã băm, mỗi dòng là một chia sẻ có hạn; bên nhận xem, mở tài liệu qua chia sẻ, xác nhận đã nhận; dấu vết đủ', async () => {
    const second = await put(director, 'bien-ban-ban-giao-mat-bang.pdf');
    const created = await send(contracts, { taiLieuIds: [normal.id, second.id], mucDich: 'DE_DUYET', choTai: true, ghiChu: 'Gửi tư vấn giám sát xem xét (giả lập)' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const phieu = created.body;
    expect(phieu.so).toMatch(/^PCG-\d{4}-\d{4}$/);
    expect(phieu).toMatchObject({ mucDich: 'DE_DUYET', mucDichNhan: 'Để duyệt', trangThai: 'DA_GUI', nguoiNhanId: supervisor.id, choTai: true, soTaiLieu: 2, nguoiLapId: contracts.id });
    expect(phieu.danhMuc.map((row: { stt: number; taiLieuId: string }) => [row.stt, row.taiLieuId])).toEqual([[1, normal.id], [2, second.id]]);
    expect(phieu.danhMuc[0]).toMatchObject({ phienBan: 1, phienBanId: normal.phienBan[0]!.id, sha256: normal.phienBan[0]!.tep!.sha256, tenTep: 'thong-bao-khoi-cong.pdf', conHieuLuc: true, soLanMo: 0 });

    // Mỗi dòng là một DocumentShare cho đúng người nhận, cùng hạn, cho tải; lý do ghi số phiếu.
    const shares = await t.prisma.documentShare.findMany({ where: { id: { in: phieu.danhMuc.map((row: { chiaSeId: string }) => row.chiaSeId) } } });
    expect(shares).toHaveLength(2);
    for (const share of shares) expect(share).toMatchObject({ userId: supervisor.id, canDownload: true, sharedById: contracts.id, reason: expect.stringContaining(phieu.so) });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'DocumentTransmittal', entityId: phieu.id, action: 'LAP_PHIEU_CHUYEN_GIAO' } })).toBe(1);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'DocumentShare', entityId: { in: shares.map((s) => s.id) }, action: 'CHIA_SE_NGOAI' } })).toBe(2);

    // Số phiếu kế tiếp tăng 1.
    const next = await send(clerk, { taiLieuIds: [normal.id] });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect(Number(next.body.so.slice(-4))).toBe(Number(phieu.so.slice(-4)) + 1);

    // Bên nhận: danh sách phiếu đến, chi tiết (ghi nhật ký), mở tài liệu qua chia sẻ sẵn có.
    const incoming = await api(t.app, supervisor).get('/kho-ho-so/phieu-chuyen-giao-den');
    expect(incoming.status).toBe(200);
    expect((incoming.body as { id: string }[]).map((row) => row.id)).toEqual(expect.arrayContaining([phieu.id, next.body.id]));
    const seen = await api(t.app, supervisor).get(`/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}`);
    expect(seen.status, JSON.stringify(seen.body)).toBe(200);
    expect(seen.body.danhMuc[0]).not.toHaveProperty('soLanMo');
    const log = await t.prisma.accessLog.findFirst({ where: { userId: supervisor.id, category: 'HO_SO_CHIA_SE_NGOAI', path: `/api/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}` } });
    expect(log?.detail).toMatchObject({ phieuChuyenGiaoId: phieu.id, so: phieu.so });
    const opened = await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${seen.body.danhMuc[0].chiaSeId}`);
    expect(opened.status).toBe(200);
    expect(opened.body.taiLieu.map((doc: { id: string }) => doc.id)).toEqual([normal.id]);

    // Người khác: tài khoản ngoài khác 403; nội bộ không mở được đường của bên nhận; tài khoản ngoài không mở được đường nội bộ.
    expect((await api(t.app, otherOutsider).get(`/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}`)).status).toBe(403);
    expect((await api(t.app, otherOutsider).post(`/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}/xac-nhan`, {})).status).toBe(403);
    expect((await api(t.app, otherOutsider).get('/kho-ho-so/phieu-chuyen-giao-den')).body).toEqual([]);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/phieu-chuyen-giao-den/${randomUUID()}`)).status).toBe(403);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/phieu-chuyen-giao/${phieu.id}`)).status).toBe(403);
    expect((await api(t.app, supervisor).post('/kho-ho-so/phieu-chuyen-giao', { taiLieuIds: [normal.id], nguoiNhanId: supervisor.id, mucDich: 'DE_BIET', hetHan: inDays(3) })).status).toBe(403);
    expect((await api(t.app, clerk).post(`/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}/xac-nhan`, {})).status).toBe(403);

    // Xác nhận đã nhận: một lần; sau đó không hủy được phiếu.
    const confirmed = await api(t.app, supervisor).post(`/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}/xac-nhan`, { ghiChu: 'Đã nhận đủ 2 tài liệu' });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(201);
    expect(confirmed.body).toMatchObject({ trangThai: 'DA_NHAN', ghiChuNhan: 'Đã nhận đủ 2 tài liệu' });
    expect(confirmed.body.daNhanLuc).toBeTruthy();
    expect((await api(t.app, supervisor).post(`/kho-ho-so/phieu-chuyen-giao-den/${phieu.id}/xac-nhan`, {})).status).toBe(400);
    expect((await api(t.app, contracts).post(`/kho-ho-so/phieu-chuyen-giao/${phieu.id}/huy`, { lyDo: 'Gửi nhầm' })).status).toBe(400);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'DocumentTransmittal', entityId: phieu.id, action: 'XAC_NHAN_DA_NHAN' } });
    expect(audit?.userId).toBe(supervisor.id);

    // Người lập xem chi tiết: số lần mở, trạng thái; lọc danh sách theo tài liệu (tài liệu này đã giao cho ai).
    const detail = await api(t.app, contracts).get(`/kho-ho-so/phieu-chuyen-giao/${phieu.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ trangThai: 'DA_NHAN', nguoiNhan: expect.any(String) });
    expect(detail.body.danhMuc[0].soLanMo).toBe(1);
    const bySecond = await api(t.app, clerk).get(`/kho-ho-so/phieu-chuyen-giao?taiLieuId=${second.id}`);
    expect(bySecond.status).toBe(200);
    expect((bySecond.body as { id: string }[]).map((row) => row.id)).toEqual([phieu.id]);
    // Ban giám đốc không lập, không có quyền chia sẻ ra ngoài → không thấy phiếu.
    expect((await api(t.app, director).get(`/kho-ho-so/phieu-chuyen-giao/${phieu.id}`)).status).toBe(404);
    expect(((await api(t.app, director).get('/kho-ho-so/phieu-chuyen-giao')).body as { id: string }[]).some((row) => row.id === phieu.id)).toBe(false);

    // Dấu vết của phiếu: lập và xác nhận.
    const trail = await t.prisma.auditLog.findMany({ where: { entityType: 'DocumentTransmittal', entityId: phieu.id } });
    expect(trail.map((row) => row.action).sort()).toEqual(['LAP_PHIEU_CHUYEN_GIAO', 'XAC_NHAN_DA_NHAN']);
  });

  it('hủy phiếu chưa xác nhận: bắt buộc lý do, chỉ người lập hoặc quản lý kho, thu hồi mọi chia sẻ, bên nhận không còn thấy phiếu', async () => {
    const created = await send(contracts, { taiLieuIds: [normal.id] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;
    const shareId = created.body.danhMuc[0].chiaSeId as string;
    expect((await api(t.app, contracts).post(`/kho-ho-so/phieu-chuyen-giao/${id}/huy`, {})).status).toBe(400);
    // Văn thư là người quản lý kho → hủy được dù không lập.
    const cancelled = await api(t.app, clerk).post(`/kho-ho-so/phieu-chuyen-giao/${id}/huy`, { lyDo: 'Gửi nhầm người nhận' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(201);
    expect(cancelled.body).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Gửi nhầm người nhận', nguoiHuyId: clerk.id });
    expect(cancelled.body.danhMuc[0]).toMatchObject({ conHieuLuc: false });
    expect((await t.prisma.documentShare.findUniqueOrThrow({ where: { id: shareId } })).revokedAt).toBeTruthy();
    expect((await api(t.app, supervisor).get(`/kho-ho-so/duoc-chia-se/${shareId}`)).status).toBe(403);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/phieu-chuyen-giao-den/${id}`)).status).toBe(403);
    expect(((await api(t.app, supervisor).get('/kho-ho-so/phieu-chuyen-giao-den')).body as { id: string }[]).some((row) => row.id === id)).toBe(false);
    expect((await api(t.app, supervisor).post(`/kho-ho-so/phieu-chuyen-giao-den/${id}/xac-nhan`, {})).status).toBe(403);
    expect((await api(t.app, clerk).post(`/kho-ho-so/phieu-chuyen-giao/${id}/huy`, { lyDo: 'Lần nữa' })).status).toBe(400);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'DocumentTransmittal', entityId: id, action: 'HUY_PHIEU_CHUYEN_GIAO' } })).toBe(1);

    // Phòng hợp đồng (không quản lý kho) không hủy được phiếu do văn thư lập.
    const byClerk = await send(clerk, { taiLieuIds: [normal.id] });
    expect(byClerk.status).toBe(201);
    expect((await api(t.app, contracts).post(`/kho-ho-so/phieu-chuyen-giao/${byClerk.body.id}/huy`, { lyDo: 'Không phải của tôi' })).status).toBe(403);
  });

  it('từ chối: tài liệu mật, trùng, không có quyền, người nhận nội bộ, hạn quá cấu hình, cho tải khi chỉ được xem, khác kho; để thi công cần hồ sơ thiết kế đã Phát hành', async () => {
    expect((await send(director, { taiLieuIds: [normal.id] })).status).toBe(403);
    // Văn thư không xem được tài liệu mật (404 như không có); ban giám đốc xem được nhưng tài liệu mật không chuyển giao ra ngoài (400).
    expect((await send(clerk, { taiLieuIds: [secret.id] })).status).toBe(404);
    expect((await send(director, { taiLieuIds: [secret.id] })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [normal.id, normal.id] })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [] })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [normal.id], mucDich: 'DE_XEM' })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [normal.id], nguoiNhanId: director.id })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [normal.id], hetHan: inDays(31) })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [randomUUID()] })).status).toBe(404);
    // Chỉ được chỉ định XEM thì không chuyển giao cho tải.
    const limited = await put(director, 'bao-cao-han-che.pdf', { doMat: 'HAN_CHE' });
    expect((await send(clerk, { taiLieuIds: [limited.id] })).status).toBe(404); // văn thư không xem được
    await t.prisma.documentAccessGrant.create({ data: { documentId: limited.id, userId: clerk.id, level: 'XEM', reason: 'Chỉ xem (giả lập)', grantedById: admin.id } });
    expect((await send(clerk, { taiLieuIds: [limited.id], choTai: true })).status).toBe(403);
    expect((await send(clerk, { taiLieuIds: [limited.id] })).status).toBe(201);

    // Hai thư mục khác nhau của cùng kho công ty thì chung một phiếu được (khác kho bị từ chối — bài hàm thuần ở trên).
    const folder2 = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Chuyển giao giả lập 2 ${uniq('vc3')}` });
    const res = await api(t.app, director).upload('/kho-ho-so/tai-lieu', pdf('khac-thu-muc'), 'khac-thu-muc.pdf', { thuMucId: folder2.body.id, ten: 'khac-thu-muc.pdf' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await send(clerk, { taiLieuIds: [normal.id, res.body.id] })).status).toBe(201);

    // Để thi công: bản vẽ (hồ sơ thiết kế, VC-1d) đang soạn → 400; ban hành (Phát hành) → được; bản đã bị thay thế → 400.
    const drawing = await put(clerk, 'ban-ve-mat-bang.pdf', { loai: 'BAN_VE' });
    const refused = await send(clerk, { taiLieuIds: [drawing.id], mucDich: 'DE_THI_CONG' });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toMatch(/chưa Phát hành/);
    expect((await send(clerk, { taiLieuIds: [drawing.id], mucDich: 'DE_DUYET' })).status).toBe(201);
    expect((await api(t.app, director).post(`/kho-ho-so/tai-lieu/${drawing.id}/ban-hanh`, {})).status).toBe(201);
    const forBuild = await send(clerk, { taiLieuIds: [drawing.id], mucDich: 'DE_THI_CONG' });
    expect(forBuild.status, JSON.stringify(forBuild.body)).toBe(201);
    expect(forBuild.body.mucDichNhan).toBe('Để thi công');
    const newer = await put(clerk, 'ban-ve-mat-bang-sua-1.pdf', { loai: 'BAN_VE' });
    expect((await api(t.app, director).post(`/kho-ho-so/tai-lieu/${drawing.id}/thay-the`, { taiLieuMoiId: newer.id })).status).toBe(201);
    expect((await send(clerk, { taiLieuIds: [drawing.id], mucDich: 'DE_THI_CONG' })).status).toBe(400);
    expect((await send(clerk, { taiLieuIds: [drawing.id], mucDich: 'DE_BIET' })).status).toBe(201);
  });
});

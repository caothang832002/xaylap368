// M28-2b (docs/61 mục 4.4, 4.11, 7 số 9 — PL-73, PL-16 CHUA-DOI-CHIEU): hủy tài liệu kho hồ sơ hết hạn lưu trữ — đề nghị hủy nhiều tài liệu
// đến hạn qua M14 (HUY_TAI_LIEU), giữ hồ sơ và tài liệu loại trừ chặn đề nghị, hủy tệp chỉ sau duyệt và có biên bản, giữ bản ghi và mã băm,
// tệp vật lý chỉ xóa khi không còn chỗ khác trỏ tới; nhắc M7-2 đến hạn lưu trữ. Dữ liệu đều là giả lập.
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { DEFAULT_TIERS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { disposalProblem } from '../../app/server/src/doc-store/disposal.controller.js';
import { docStoreReminders } from '../../app/server/src/doc-store/lifecycle.js';
import { REMINDER_KINDS } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);

describe('M28-2b: quy tắc đề nghị hủy (hàm thuần)', () => {
  const base = { id: 'x', name: 'Tài liệu giả lập', scope: 'CONG_TY' as const, projectId: null, orgUnitId: null, status: 'HIEN_HANH', issuedAt: null, legalHold: false, disposalStatus: 'DEN_HAN', retentionUntil: new Date('2020-01-01') };

  it('docs/61 mục 4.4 (PL-73): chỉ tài liệu đến hạn; giữ hồ sơ, đang trong đề nghị khác, đã hủy tệp, tài liệu đã ban hành của dự án chưa kết thúc → không đề nghị được', () => {
    expect(disposalProblem(base)).toBeNull();
    expect(disposalProblem({ ...base, legalHold: true })).toMatch(/giữ hồ sơ/);
    expect(disposalProblem({ ...base, disposalStatus: 'KHONG' })).toMatch(/chưa đến hạn/);
    expect(disposalProblem({ ...base, disposalStatus: 'DE_NGHI_HUY' })).toMatch(/đề nghị hủy khác/);
    expect(disposalProblem({ ...base, disposalStatus: 'DA_HUY_TEP' })).toMatch(/đã hủy/);
    expect(disposalProblem({ ...base, scope: 'DU_AN', projectId: 'p', issuedAt: new Date() })).toMatch(/dự án chưa kết thúc/);
    expect(disposalProblem({ ...base, scope: 'DU_AN', projectId: 'p' })).toBeNull();
    expect(disposalProblem({ ...base, issuedAt: new Date() })).toBeNull();
  });

  it('docs/61 mục 4.11: loại chứng từ M14 HUY_TAI_LIEU (luồng mặc định trưởng đơn vị → ban giám đốc, không có điều kiện tiền); loại nhắc KHO_HO_SO', () => {
    expect(DOC_TYPES).toContain('HUY_TAI_LIEU');
    const tiers = DEFAULT_TIERS.HUY_TAI_LIEU;
    expect(tiers[0]!.cap.map((c) => c.nguoiDuyet ?? c.vaiTro.join(','))).toEqual(['TRUONG_DON_VI_NHAN_VIEN', 'BAN_GIAM_DOC']);
    expect(tiers.at(-1)!.dieuKien).toEqual([]);
    expect(tiers.at(-1)!.cap.map((c) => c.vaiTro)).toEqual([['BAN_GIAM_DOC']]);
    expect(tiers.flatMap((t) => t.dieuKien).some((d) => d.loai === 'SO_TIEN')).toBe(false);
    expect(REMINDER_KINDS).toContain('KHO_HO_SO');
  });
});

interface DocView { id: string; phienBan: { id: string; tep: { id: string; sha256: string } | null }[] }

describe.skipIf(!hasDatabase)('M28-2b: hủy tài liệu kho hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let director: TestUser;
  let clerk: TestUser;
  let staffClerk: TestUser;
  let unitHead: TestUser;
  let siteChief: TestUser;
  let folder: string;

  const created = async (user: TestUser, bytes: Buffer, fileName: string, fields: Record<string, string> = {}) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', bytes, fileName, { thuMucId: folder, ten: fileName, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as DocView;
  };
  const due = async (...ids: string[]) => t.prisma.projectDocument.updateMany({ where: { id: { in: ids } }, data: { retentionUntil: new Date('2020-01-01T00:00:00.000Z'), disposalStatus: 'DEN_HAN' } });
  const storageKeyOf = async (versionId: string) => (await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: versionId } })).storageKey;
  const exists = async (key: string) => access(join(uploadDir(), key)).then(() => true, () => false);
  const statusOf = async (id: string) => (await t.prisma.projectDocument.findUniqueOrThrow({ where: { id } })).disposalStatus;
  const minutes = (user: TestUser, id: string, bytes = pdf('bien-ban-huy-gia-lap')) => api(t.app, user).upload(`/kho-ho-so/de-nghi-huy/${id}/huy-tep`, bytes, 'bien-ban-huy.pdf');

  beforeAll(async () => {
    t = await createTestApp();
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    staffClerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    unitHead = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-2b' });
    expect(project.status).toBe(201);
    siteChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project.body.id as string }]);
    const res = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Lưu trữ giả lập ${uniq('m28-2b')}` });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    folder = res.body.id as string;
    // Văn thư thứ hai là nhân viên thường của một phòng có trưởng phòng (bậc 1 của luồng mặc định).
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('PB'), name: 'Phòng hành chính giả lập', type: 'PHONG', validFrom: new Date('2026-01-01T00:00:00.000Z') } });
    const headEmp = await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Trưởng phòng giả lập', orgUnitId: unit.id, userId: unitHead.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Văn thư giả lập', orgUnitId: unit.id, userId: staffClerk.id } });
    await t.prisma.orgUnit.update({ where: { id: unit.id }, data: { headEmployeeId: headEmp.id } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 7 số 9 (PL-73): giữ hồ sơ và tài liệu chưa đến hạn chặn đề nghị; hủy tệp chỉ sau đề nghị đã duyệt (M14) và có biên bản; bản ghi, mã băm còn; tệp dùng chung không mất', async () => {
    const shared = pdf('tep-dung-chung-gia-lap');
    const a = await created(clerk, pdf('het-han-a'), 'het-han-a.pdf');
    const b = await created(clerk, shared, 'het-han-b.pdf');
    const keeper = await created(clerk, shared, 'ban-luu-con-dung.pdf', { xuLyTrung: 'TAI_LIEU_MOI', lyDoTrung: 'Lưu thêm bản tra cứu' });
    const notDue = await created(clerk, pdf('chua-den-han'), 'chua-den-han.pdf');
    const held = await created(clerk, pdf('dang-giu'), 'dang-giu.pdf');
    await due(a.id, b.id, held.id);
    await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${held.id}/giu-ho-so`, { giu: true, lyDo: 'Đang thanh tra (giả lập)' }).expect(201);

    // Chặn: tài liệu chưa đến hạn, đang giữ hồ sơ — không lập gì.
    const blocked = await api(t.app, clerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [a.id, notDue.id, held.id], lyDo: 'Hết hạn lưu trữ' });
    expect(blocked.status).toBe(400);
    expect((blocked.body.khongDuoc as { taiLieuId: string }[]).map((p) => p.taiLieuId).sort()).toEqual([notDue.id, held.id].sort());
    expect(await statusOf(a.id)).toBe('DEN_HAN');
    // Người không quản lý kho không lập được; thiếu lý do bị chặn.
    expect((await api(t.app, director).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [a.id], lyDo: 'x' })).status).toBe(403);
    expect((await api(t.app, clerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [a.id] })).status).toBe(400);

    const made = await api(t.app, clerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [a.id, b.id], lyDo: 'Hết hạn lưu trữ theo nhóm (giả lập)' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.id as string;
    expect(made.body.so).toMatch(/^HTL-\d{4}-\d{4}$/);
    expect(made.body.trangThai).toBe('CHO_DUYET');
    expect(made.body.phienDuyet.trangThai).toBe('DANG_DUYET');
    expect(await statusOf(a.id)).toBe('DE_NGHI_HUY');
    // Tài liệu đang trong đề nghị không vào đề nghị khác.
    expect((await api(t.app, clerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [b.id], lyDo: 'Lặp' })).status).toBe(400);
    // Chưa duyệt → không hủy tệp được.
    expect((await minutes(clerk, id)).status).toBe(409);
    // Người lập không tự duyệt; người chịu duyệt mặc định (ban giám đốc — người lập chưa có hồ sơ nhân viên) duyệt.
    expect((await api(t.app, clerk).post(`/kho-ho-so/de-nghi-huy/${id}/duyet`, {})).status).toBe(403);
    const approved = await api(t.app, director).post(`/kho-ho-so/de-nghi-huy/${id}/duyet`, {});
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    expect(approved.body.trangThai).toBe('DA_DUYET');
    // Đã duyệt: vẫn chưa xóa gì — tệp tải được.
    await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${a.id}/phien-ban/${a.phienBan[0]!.id}/tep`).expect(200);
    // Hủy tệp: bắt buộc biên bản; chỉ người quản lý kho.
    expect((await api(t.app, clerk).post(`/kho-ho-so/de-nghi-huy/${id}/huy-tep`, {})).status).toBe(400);
    expect([403, 404]).toContain((await minutes(siteChief, id)).status);
    const keyA = await storageKeyOf(a.phienBan[0]!.id);
    const keyB = await storageKeyOf(b.phienBan[0]!.id);
    expect(keyB).toBe(await storageKeyOf(keeper.phienBan[0]!.id));
    const done = await minutes(clerk, id);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.trangThai).toBe('DA_HUY_TEP');
    expect(done.body.coBienBan).toBe(true);
    const items = new Map((done.body.taiLieu as { id: string; daXoaTep: boolean }[]).map((d) => [d.id, d.daXoaTep]));
    expect(items.get(a.id)).toBe(true);
    expect(items.get(b.id)).toBe(false);
    // Giữ bản ghi, mô tả, mã băm; tệp riêng bị xóa, tệp dùng chung còn và tài liệu còn dùng vẫn tải được.
    const rows = await t.prisma.projectDocument.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(rows.map((r) => r.disposalStatus)).toEqual(['DA_HUY_TEP', 'DA_HUY_TEP']);
    expect(await t.prisma.attachment.count({ where: { entityType: 'ProjectDocumentVersion', entityId: a.phienBan[0]!.id, sha256: a.phienBan[0]!.tep!.sha256 } })).toBe(1);
    expect(await exists(keyA)).toBe(false);
    expect(await exists(keyB)).toBe(true);
    await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${keeper.id}/phien-ban/${keeper.phienBan[0]!.id}/tep`).expect(200);
    const gone = await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${a.id}/phien-ban/${a.phienBan[0]!.id}/tep`);
    expect(gone.status).toBe(400);
    expect(gone.body.message).toContain('đã hủy');
    await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${a.id}`).expect(200);
    // Biên bản tải được (quản lý kho), không lộ qua đường dẫn tệp chung.
    await api(t.app, clerk).get(`/kho-ho-so/de-nghi-huy/${id}/bien-ban`).expect(200);
    const row = await t.prisma.documentDisposalRequest.findUniqueOrThrow({ where: { id } });
    await api(t.app, director).get(`/tep/${row.minutesAttachmentId}`).expect(404);
    // Lịch sử tài liệu và vết thao tác.
    const history = (await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${a.id}/lich-su`)).body as { hanhDong: string }[];
    expect(history.map((h) => h.hanhDong)).toEqual(expect.arrayContaining(['DE_NGHI_HUY', 'HUY_TEP']));
    // Hủy tệp lần hai bị chặn.
    expect((await minutes(clerk, id)).status).toBe(409);
  });

  it('docs/61 mục 4.4: luồng mặc định — trưởng đơn vị của người lập duyệt cấp 1, ban giám đốc cấp 2; trả lại thì tài liệu về đến hạn', async () => {
    const doc = await created(staffClerk, pdf('het-han-c'), 'het-han-c.pdf');
    await due(doc.id);
    const made = await api(t.app, staffClerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [doc.id], lyDo: 'Hết hạn (giả lập)' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.id as string;
    // Ban giám đốc chưa duyệt được ở cấp 1.
    expect((await api(t.app, director).post(`/kho-ho-so/de-nghi-huy/${id}/duyet`, {})).status).toBe(403);
    const first = await api(t.app, unitHead).post(`/kho-ho-so/de-nghi-huy/${id}/duyet`, {});
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.trangThai).toBe('CHO_DUYET');
    expect(first.body.phienDuyet.capDangCho).toBe(2);
    // Cấp 2 trả lại: phải có lý do; tài liệu về DEN_HAN.
    expect((await api(t.app, director).post(`/kho-ho-so/de-nghi-huy/${id}/tra-lai`, {})).status).toBe(400);
    const back = await api(t.app, director).post(`/kho-ho-so/de-nghi-huy/${id}/tra-lai`, { lyDo: 'Cần giữ thêm một năm (giả lập)' });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect(back.body.trangThai).toBe('TRA_LAI');
    expect(await statusOf(doc.id)).toBe('DEN_HAN');
    // Lập lại đề nghị khác được.
    const again = await api(t.app, staffClerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [doc.id], lyDo: 'Trình lại' });
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    // Hủy đề nghị: tài liệu về DEN_HAN, phiên duyệt hủy.
    const cancelled = await api(t.app, staffClerk).post(`/kho-ho-so/de-nghi-huy/${again.body.id}/huy`, { lyDo: 'Lập nhầm' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(201);
    expect(cancelled.body.trangThai).toBe('HUY');
    expect(cancelled.body.phienDuyet.trangThai).toBe('HUY');
    expect(await statusOf(doc.id)).toBe('DEN_HAN');
  });

  it('docs/61 mục 4.4: giữ hồ sơ đặt sau khi duyệt vẫn chặn hủy tệp; tệp còn nguyên', async () => {
    const doc = await created(clerk, pdf('het-han-d'), 'het-han-d.pdf');
    await due(doc.id);
    const made = await api(t.app, clerk).post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [doc.id], lyDo: 'Hết hạn (giả lập)' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    await api(t.app, director).post(`/kho-ho-so/de-nghi-huy/${made.body.id}/duyet`, {}).expect(201);
    await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${doc.id}/giu-ho-so`, { giu: true, lyDo: 'Phát sinh tranh chấp (giả lập)' }).expect(201);
    const refused = await minutes(clerk, made.body.id as string);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain('giữ hồ sơ');
    expect(await exists(await storageKeyOf(doc.phienBan[0]!.id))).toBe(true);
    expect(await statusOf(doc.id)).toBe('DE_NGHI_HUY');
  });

  it('docs/61 mục 4.11: nhắc M7-2 đến hạn lưu trữ cho người quản lý kho, không nêu tên tài liệu; người không quản lý không nhận', async () => {
    const doc = await created(clerk, pdf('het-han-nhac'), 'tai-lieu-mat-nhac.pdf', { doMat: 'MAT' });
    await due(doc.id);
    const mine = await docStoreReminders(t.prisma, (await loadUserContext(t.prisma, clerk.id))!, new Date());
    const company = mine.find((m) => m.id === 'cong-ty');
    expect(company?.loai).toBe('KHO_HO_SO');
    expect(company?.moTa).toMatch(/tài liệu kho công ty đến hạn lưu trữ/);
    expect(JSON.stringify(mine)).not.toContain('tai-lieu-mat-nhac');
    expect(await docStoreReminders(t.prisma, (await loadUserContext(t.prisma, siteChief.id))!, new Date())).toEqual([]);
    const board = await api(t.app, clerk).get('/nhac-han?loai=KHO_HO_SO');
    expect(board.status).toBe(200);
    expect((board.body.muc as { loai: string }[]).some((m) => m.loai === 'KHO_HO_SO')).toBe(true);
  });
});

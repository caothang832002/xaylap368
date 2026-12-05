// M28-4 (docs/61 mục 3.4, 4.5, 4.9; kiểm thử mục 7 số 11 — PL-72 CHUA-DOI-CHIEU): văn thư — chuyển xử lý và phát hành.
// Giao xử lý chính tạo đúng việc M20 có liên kết VAN_BAN_DEN và hạn = hạn xử lý; việc được duyệt xong thì mục sổ DA_XU_LY; người nhận việc
// xem được tệp văn bản dù không có quyền thư mục; dòng chuyển xử lý chỉ thêm (không có API sửa, xóa; cơ sở dữ liệu chặn).
// Văn bản đi trình duyệt M14 (VAN_BAN_DI), cấp số khi phát hành, tài liệu kho ban hành và khóa. Văn bản, tên, nội dung tệp đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { endOfVnDay, vnDate } from '../../app/server/src/work/work-calendar.js';
import { LINK_TYPES, openLink } from '../../app/server/src/work/work-links.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

interface EntryView {
  id: string;
  so: number | null;
  kyHieu: string | null;
  trangThai: string;
  hanXuLy?: string | null;
  ghiChuKetQua?: string | null;
  taiLieuId?: string | null;
}

interface RoutingView {
  id: string;
  vaiTro: string;
  nguoiNhanThucTeId: string;
  viec: { id: string; so: string | null; trangThai: string | null } | null;
  han: string | null;
  daXemLuc: string | null;
}

function ctx(user: TestUser, roles: { role: string; projectId: string | null }[]) {
  return { userId: user.id, username: 'gia-lap', fullName: 'Người dùng giả lập', external: false, roles, grants: [] } as never;
}

describe('M28-4: hằng loại chứng từ và liên kết (không cần cơ sở dữ liệu)', () => {
  it('docs/61 mục 10: loại chứng từ M14 VAN_BAN_DI (trưởng đơn vị người soạn → ban giám đốc, không có điều kiện tiền); liên kết VAN_BAN_DEN, VAN_BAN_DI, TAI_LIEU_KHO', () => {
    expect(DOC_TYPES).toContain('VAN_BAN_DI');
    const tiers = DEFAULT_TIERS.VAN_BAN_DI;
    expect(tiers[0]!.dieuKien).toEqual([{ loai: 'NHAN_VIEN_THUONG' }]);
    expect(tiers[0]!.cap.map((level) => level.vaiTro)).toEqual([[], ['BAN_GIAM_DOC']]);
    expect(tiers.flatMap((tier) => tier.dieuKien).some((condition) => condition.loai === 'SO_TIEN')).toBe(false);
    for (const type of ['VAN_BAN_DEN', 'VAN_BAN_DI', 'TAI_LIEU_KHO']) expect(LINK_TYPES).toContain(type);
  });
});

describe.skipIf(!hasDatabase)('M28-4: chuyển xử lý văn bản đến, trình duyệt và phát hành văn bản đi (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let clerk: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let helper: TestUser;
  let drafter: TestUser;
  let outsider: TestUser;
  let incomingBook: string;
  let outgoingBook: string;
  let legalFolder: string;

  const register = async (body: Record<string, unknown> = {}) => {
    const res = await api(t.app, clerk).post(`/van-thu/so/${incomingBook}/vao-so`, { trichYeu: 'Công văn giả lập đề nghị báo cáo tiến độ', noiGui: 'Ban quản lý giả lập', ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as EntryView;
  };

  const upload = async (user: TestUser, name: string, fields: Record<string, string> = {}) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', Buffer.from(`%PDF-1.4\nvan-ban-gia-lap-${name}-${uniq('x')}`), `${name}.pdf`, { thuMucId: legalFolder, ten: name, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  };

  const route = (user: TestUser, entryId: string, body: Record<string, unknown>) => api(t.app, user).post(`/van-thu/muc/${entryId}/chuyen-xu-ly`, body);

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    drafter = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    helper = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const projectId = (await api(t.app, admin).post('/du-an', { ma: uniq('DAVT4'), ten: 'Dự án văn thư giả lập M28-4' })).body.id as string;
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const seeded = await api(t.app, admin).post('/kho-ho-so/cong-ty/bo-sung-tu-mau');
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(201);
    const folders = (await api(t.app, admin).get('/kho-ho-so/thu-muc?phamVi=CONG_TY')).body as { id: string; maMau: string | null }[];
    legalFolder = folders.find((folder) => folder.maMau === '01')!.id;
    incomingBook = (await api(t.app, clerk).post('/van-thu/so', { ma: uniq('DEN4'), ten: 'Sổ đến kiểm thử M28-4', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' })).body.id as string;
    outgoingBook = (await api(t.app, clerk).post('/van-thu/so', { ma: uniq('DI4'), ten: 'Sổ đi kiểm thử M28-4', chieu: 'DI', phamVi: 'CONG_TY', mauSo: '{so}/{nam}/CV-GL' })).body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('PL-72 kiểm thử 11: giao xử lý chính tạo việc M20 liên kết VAN_BAN_DEN, hạn = hạn xử lý; người nhận việc xem được tệp; việc duyệt xong → DA_XU_LY', async () => {
    // Tệp HAN_CHE: kỹ thuật hiện trường không có KHO_HO_SO_XEM_HAN_CHE → không xem được qua quyền thư mục, độ mật.
    // Văn thư quét, tải lên (người tạo xem được tài liệu mình tạo) rồi vào sổ.
    const docId = await upload(clerk, 'cong-van-den-han-che-gia-lap', { doMat: 'HAN_CHE' });
    const entry = await register({ taiLieuId: docId, doKhan: 'KHAN' });
    expect(entry.hanXuLy).toBeTruthy();
    expect((await api(t.app, engineer).get(`/van-thu/muc/${entry.id}`)).status).toBe(404);
    expect((await api(t.app, engineer).get(`/kho-ho-so/tai-lieu/${docId}`)).status).toBe(404);

    // Văn thư chuyển lãnh đạo cho ý kiến; văn thư không tự giao xử lý.
    const opinion = await route(clerk, entry.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] });
    expect(opinion.status, JSON.stringify(opinion.body)).toBe(201);
    expect(opinion.body.muc.trangThai).toBe('CHO_Y_KIEN');
    expect(opinion.body.chuyenXuLy[0]).toMatchObject({ vaiTro: 'CHO_Y_KIEN', viec: null });
    const clerkAssign = await route(clerk, entry.id, { nguoiNhan: [{ nguoiId: engineer.id, vaiTro: 'XU_LY_CHINH' }] });
    expect(clerkAssign.status).toBe(403);
    // Người ngoài cuộc không thấy mục → 404.
    expect((await route(outsider, entry.id, { nguoiNhan: [{ nguoiId: outsider.id, vaiTro: 'XU_LY_CHINH' }] })).status).toBe(404);
    // Hai xử lý chính trong một lần → 400.
    const twoMain = await route(director, entry.id, { nguoiNhan: [{ nguoiId: engineer.id, vaiTro: 'XU_LY_CHINH' }, { nguoiId: helper.id, vaiTro: 'XU_LY_CHINH' }] });
    expect(twoMain.status).toBe(400);

    // Lãnh đạo ghi ý kiến chỉ đạo, giao xử lý chính, phối hợp, để biết.
    const assigned = await route(director, entry.id, {
      yKienChiDao: 'Chuẩn bị báo cáo tiến độ giả lập, gửi trước hạn.',
      nguoiNhan: [{ nguoiId: engineer.id, vaiTro: 'XU_LY_CHINH' }, { nguoiId: helper.id, vaiTro: 'PHOI_HOP' }, { nguoiId: clerk.id, vaiTro: 'DE_BIET' }],
    });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(201);
    expect(assigned.body.muc.trangThai).toBe('DANG_XU_LY');
    const rows = assigned.body.chuyenXuLy as RoutingView[];
    expect(rows.map((row) => row.vaiTro)).toEqual(['XU_LY_CHINH', 'PHOI_HOP', 'DE_BIET']);
    expect(rows[2]!.viec).toBeNull();
    const mainTaskId = rows[0]!.viec!.id;
    const mainTask = await t.prisma.workTask.findUniqueOrThrow({ where: { id: mainTaskId }, include: { links: true } });
    expect(mainTask).toMatchObject({ assigneeId: engineer.id, assignerId: director.id, source: 'DOI_TUONG', needsResultApproval: true, private: true, status: 'CHO_NHAN', priority: 'KHAN' });
    expect(mainTask.links.map((link) => ({ loai: link.objectType, ma: link.objectId }))).toEqual([{ loai: 'VAN_BAN_DEN', ma: entry.id }]);
    expect(mainTask.effectiveDueAt.toISOString()).toBe(endOfVnDay(entry.hanXuLy!).toISOString());
    expect(mainTask.title).not.toContain('đề nghị báo cáo'); // văn bản HAN_CHE: tên việc không lộ trích yếu
    const helperTask = await t.prisma.workTask.findUniqueOrThrow({ where: { id: rows[1]!.viec!.id }, include: { links: true } });
    expect(helperTask).toMatchObject({ assigneeId: helper.id, needsResultApproval: false });
    expect(helperTask.links[0]).toMatchObject({ objectType: 'VAN_BAN_DEN', objectId: entry.id });

    // Người nhận việc xem được mục sổ và tệp (xem, tải) dù không có quyền thư mục / độ mật.
    const seen = await api(t.app, engineer).get(`/van-thu/muc/${entry.id}`);
    expect(seen.status, JSON.stringify(seen.body)).toBe(200);
    expect(seen.body).toMatchObject({ mucXem: 'DAY_DU', duocTaiTep: true });
    const doc = await api(t.app, engineer).get(`/kho-ho-so/tai-lieu/${docId}`);
    expect(doc.status, JSON.stringify(doc.body)).toBe(200);
    expect(doc.body.duocTai).toBe(true);
    const version = await t.prisma.projectDocumentVersion.findFirstOrThrow({ where: { documentId: docId } });
    expect((await api(t.app, engineer).get(`/kho-ho-so/tai-lieu/${docId}/phien-ban/${version.id}/tep`)).status).toBe(200);
    expect(await openLink(t.prisma, ctx(engineer, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]), 'VAN_BAN_DEN', entry.id)).toBe(`van-thu/muc/${entry.id}`);
    expect((await api(t.app, outsider).get(`/kho-ho-so/tai-lieu/${docId}`)).status).toBe(404);
    // Người nhận mở danh sách chuyển xử lý: ghi đã xem.
    const list = await api(t.app, engineer).get(`/van-thu/muc/${entry.id}/chuyen-xu-ly`);
    expect(list.status).toBe(200);
    expect((list.body as RoutingView[]).find((row) => row.vaiTro === 'XU_LY_CHINH')!.daXemLuc).toBeTruthy();

    // Người phối hợp xong trước: mục sổ vẫn DANG_XU_LY.
    for (const step of ['nhan', 'bat-dau']) expect((await api(t.app, helper).post(`/cong-viec/${helperTask.id}/${step}`, {})).status).toBeLessThan(300);
    expect((await api(t.app, helper).post(`/cong-viec/${helperTask.id}/bao-xong`, { ketQua: 'Đã gửi số liệu phối hợp giả lập.' })).status).toBe(201);
    expect((await t.prisma.correspondence.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe('DANG_XU_LY');

    // Người xử lý chính báo xong → chờ duyệt; mục sổ chưa xong. Người giao duyệt → DA_XU_LY, ghi kết quả.
    expect((await api(t.app, engineer).post(`/cong-viec/${mainTaskId}/nhan`, {})).status).toBeLessThan(300);
    const done = await api(t.app, engineer).post(`/cong-viec/${mainTaskId}/bao-xong`, { ketQua: 'Đã gửi báo cáo tiến độ giả lập.' });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await t.prisma.correspondence.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe('DANG_XU_LY');
    const approved = await api(t.app, director).post(`/cong-viec/${mainTaskId}/duyet-ket-qua`, { chatLuong: 4 });
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    const after = (await api(t.app, clerk).get(`/van-thu/muc/${entry.id}`)).body as EntryView;
    expect(after.trangThai).toBe('DA_XU_LY');
    expect(after.ghiChuKetQua).toContain('Đã gửi báo cáo tiến độ giả lập.');
    // Xử lý xong vẫn xem được tệp; không chuyển xử lý thêm.
    expect((await api(t.app, engineer).get(`/kho-ho-so/tai-lieu/${docId}`)).status).toBe(200);
    expect((await route(director, entry.id, { nguoiNhan: [{ nguoiId: helper.id, vaiTro: 'DE_BIET' }] })).status).toBe(400);
  });

  it('PL-72 kiểm thử 11: dòng chuyển xử lý chỉ thêm — không có API sửa, xóa; cơ sở dữ liệu chặn sửa, xóa (trừ đã xem lúc)', async () => {
    const entry = await register();
    // Lãnh đạo thấy mục khi văn thư chuyển cho ý kiến (người trong chuyển xử lý — docs/61 mục 4.9).
    expect((await route(director, entry.id, { nguoiNhan: [{ nguoiId: helper.id, vaiTro: 'DE_BIET' }] })).status).toBe(404);
    expect((await route(clerk, entry.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] })).status).toBe(201);
    const res = await route(director, entry.id, { nguoiNhan: [{ nguoiId: helper.id, vaiTro: 'DE_BIET' }] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const rowId = (res.body.chuyenXuLy as RoutingView[])[0]!.id;
    for (const call of [
      api(t.app, director).patch(`/van-thu/muc/${entry.id}/chuyen-xu-ly/${rowId}`, { vaiTro: 'XU_LY_CHINH' }),
      api(t.app, director).delete(`/van-thu/muc/${entry.id}/chuyen-xu-ly/${rowId}`),
      api(t.app, admin).put(`/van-thu/muc/${entry.id}/chuyen-xu-ly`, {}),
    ]) {
      expect((await call).status).toBe(404);
    }
    await expect(t.prisma.correspondenceRouting.update({ where: { id: rowId }, data: { role: 'XU_LY_CHINH' } })).rejects.toThrow();
    await expect(t.prisma.correspondenceRouting.delete({ where: { id: rowId } })).rejects.toThrow();
    await t.prisma.correspondenceRouting.update({ where: { id: rowId }, data: { seenAt: new Date() } });
    expect((await t.prisma.correspondenceRouting.findUniqueOrThrow({ where: { id: rowId } })).role).toBe('DE_BIET');
    // Để biết không đổi trạng thái mục sổ (vẫn chờ ý kiến).
    expect((await t.prisma.correspondence.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe('CHO_Y_KIEN');
  });

  it('Giao đơn vị: trưởng đơn vị nhận việc rồi giao tiếp; đơn vị chưa có trưởng → 400; tự giao cho mình xong (không cần duyệt) → DA_XU_LY; lưu tham khảo', async () => {
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('PB4'), name: 'Phòng giả lập M28-4', type: 'PHONG', validFrom: new Date('2024-01-01') } });
    const empty = await t.prisma.orgUnit.create({ data: { code: uniq('PB4'), name: 'Phòng trống giả lập M28-4', type: 'PHONG', validFrom: new Date('2024-01-01') } });
    const headUser = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const head = await t.prisma.employee.create({ data: { code: uniq('NV4'), fullName: 'Trưởng phòng giả lập', orgUnitId: unit.id, userId: headUser.id } });
    await t.prisma.orgUnit.update({ where: { id: unit.id }, data: { headEmployeeId: head.id } });

    const entry = await register();
    expect((await route(clerk, entry.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] })).status).toBe(201);
    expect((await route(director, entry.id, { nguoiNhan: [{ donViId: empty.id, vaiTro: 'XU_LY_CHINH' }] })).status).toBe(400);
    const both = await route(director, entry.id, { nguoiNhan: [{ donViId: unit.id, nguoiId: helper.id, vaiTro: 'XU_LY_CHINH' }] });
    expect(both.status).toBe(400);
    const toUnit = await route(director, entry.id, { yKienChiDao: 'Phòng giả lập chủ trì.', nguoiNhan: [{ donViId: unit.id, vaiTro: 'XU_LY_CHINH' }] });
    expect(toUnit.status, JSON.stringify(toUnit.body)).toBe(201);
    const row = (toUnit.body.chuyenXuLy as RoutingView[])[0]!;
    expect(row.nguoiNhanThucTeId).toBe(headUser.id);
    const task = await t.prisma.workTask.findUniqueOrThrow({ where: { id: row.viec!.id } });
    expect(task).toMatchObject({ assigneeId: headUser.id, orgUnitId: unit.id, private: false });
    // Trưởng đơn vị (không có VAN_THU_CHI_DAO) giao tiếp cho người trong phòng — chuyển tiếp, mỗi lần một dòng.
    const onward = await route(headUser, entry.id, { nguoiNhan: [{ nguoiId: headUser.id, vaiTro: 'XU_LY_CHINH' }] });
    expect(onward.status, JSON.stringify(onward.body)).toBe(201);
    const ownTaskId = (onward.body.chuyenXuLy as RoutingView[])[0]!.viec!.id;
    expect(await t.prisma.correspondenceRouting.count({ where: { correspondenceId: entry.id } })).toBe(3);
    // Việc của lần giao trước xong không đóng mục (lần giao mới nhất mới tính).
    expect((await api(t.app, headUser).post(`/cong-viec/${task.id}/nhan`, {})).status).toBeLessThan(300);
    expect((await api(t.app, headUser).post(`/cong-viec/${task.id}/bao-xong`, { ketQua: 'Đã giao tiếp trong phòng.' })).status).toBe(201);
    expect((await api(t.app, director).post(`/cong-viec/${task.id}/duyet-ket-qua`, { chatLuong: 5 })).status).toBe(201);
    expect((await t.prisma.correspondence.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe('DANG_XU_LY');
    // Tự giao cho mình: đã nhận, không cần duyệt — báo xong là hoàn thành → mục sổ DA_XU_LY.
    const own = await t.prisma.workTask.findUniqueOrThrow({ where: { id: ownTaskId } });
    expect(own).toMatchObject({ status: 'DA_NHAN', needsResultApproval: false });
    const done = await api(t.app, headUser).post(`/cong-viec/${ownTaskId}/bao-xong`, { ketQua: 'Phòng giả lập đã trả lời.' });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await t.prisma.correspondence.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe('DA_XU_LY');

    // Lưu tham khảo: lãnh đạo chọn khi văn bản chỉ để biết; người không có quyền chỉ đạo → 403.
    const info = await register({ trichYeu: 'Thông báo giả lập để biết' });
    expect((await route(clerk, info.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] })).status).toBe(201);
    expect((await api(t.app, clerk).post(`/van-thu/muc/${info.id}/luu-tham-khao`, {})).status).toBe(403);
    const kept = await api(t.app, director).post(`/van-thu/muc/${info.id}/luu-tham-khao`, { yKien: 'Lưu để biết.' });
    expect(kept.status, JSON.stringify(kept.body)).toBe(201);
    expect(kept.body).toMatchObject({ trangThai: 'LUU_THAM_KHAO', ghiChuKetQua: 'Lưu để biết.' });
    expect((await route(director, info.id, { nguoiNhan: [{ nguoiId: helper.id, vaiTro: 'XU_LY_CHINH' }] })).status).toBe(400);
  });

  it('Văn bản đi: trình duyệt M14 (VAN_BAN_DI) → duyệt → phát hành cấp số; tài liệu kho ban hành và khóa; trả lại, rút trình về nháp', async () => {
    const draftDoc = await upload(drafter, 'du-thao-cong-van-di-gia-lap', { loai: 'CONG_VAN_DI' });
    const created = await api(t.app, drafter).post(`/van-thu/so/${outgoingBook}/du-thao`, {
      trichYeu: 'Công văn giả lập đề nghị thanh toán đợt', nguoiKy: 'Giám đốc giả lập', loai: 'CONG_VAN_DI', noiNhan: [{ loai: 'KHAC', ten: 'Chủ đầu tư giả lập' }],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;
    // Chưa có dự thảo → không trình được.
    expect((await api(t.app, drafter).post(`/van-thu/muc/${id}/trinh`, {})).status).toBe(400);
    expect((await api(t.app, drafter).patch(`/van-thu/muc/${id}`, { taiLieuId: draftDoc })).status).toBe(200);
    // Người không phải người lập, không giữ sổ → 403/404.
    expect((await api(t.app, helper).post(`/van-thu/muc/${id}/trinh`, {})).status).toBeGreaterThanOrEqual(403);
    const submitted = await api(t.app, drafter).post(`/van-thu/muc/${id}/trinh`, {});
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
    expect(submitted.body).toMatchObject({ trangThai: 'CHO_DUYET', so: null });
    expect(submitted.body.phienDuyet).toMatchObject({ trangThai: 'DANG_DUYET' });
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'VAN_BAN_DI', docId: id } })).toBe(1);
    // Chưa duyệt thì chưa phát hành.
    expect((await api(t.app, clerk).post(`/van-thu/muc/${id}/phat-hanh`, {})).status).toBe(400);
    // Người lập không tự duyệt.
    expect((await api(t.app, drafter).post(`/van-thu/muc/${id}/duyet`, {})).status).toBeGreaterThanOrEqual(400);
    // Trả lại → nháp; trình lại; rút trình → nháp; trình lại.
    const back = await api(t.app, director).post(`/van-thu/muc/${id}/tra-lai`, { lyDo: 'Bổ sung số liệu giả lập.' });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect(back.body.trangThai).toBe('NHAP');
    expect((await api(t.app, drafter).post(`/van-thu/muc/${id}/trinh`, {})).status).toBe(201);
    const withdrawn = await api(t.app, drafter).post(`/van-thu/muc/${id}/rut-trinh`, { lyDo: 'Sửa lại dự thảo.' });
    expect(withdrawn.status, JSON.stringify(withdrawn.body)).toBe(201);
    expect(withdrawn.body.trangThai).toBe('NHAP');
    expect((await api(t.app, drafter).post(`/van-thu/muc/${id}/trinh`, {})).status).toBe(201);
    const approved = await api(t.app, director).post(`/van-thu/muc/${id}/duyet`, { yKien: 'Đồng ý phát hành.' });
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    expect(approved.body).toMatchObject({ trangThai: 'DA_DUYET', so: null });

    // Phát hành: văn thư cấp số; tài liệu kho ban hành (điền số ký hiệu, nơi ban hành) và khóa.
    const issued = await api(t.app, clerk).post(`/van-thu/muc/${id}/phat-hanh`, { cachGui: 'THU_DIEN_TU' });
    expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    const year = Number(vnDate(new Date()).slice(0, 4));
    expect(issued.body).toMatchObject({ trangThai: 'DA_PHAT_HANH', so: 1, kyHieu: `1/${year}/CV-GL` });
    const document = await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: draftDoc } });
    expect(document.issuedAt).toBeTruthy();
    expect(document).toMatchObject({ documentNumber: `1/${year}/CV-GL`, signerName: 'Giám đốc giả lập', issuedBy: 'Công ty Cổ phần Xây lắp 368', correspondenceId: id });
    const newVersion = await api(t.app, clerk).upload(`/kho-ho-so/tai-lieu/${draftDoc}/phien-ban`, Buffer.from(`%PDF-1.4\nsua-sau-${uniq('x')}`), 'sua.pdf', {});
    expect(newVersion.status).toBeGreaterThanOrEqual(400);
  });

  it('Phát hành kèm bản đã ký thay dự thảo; thiếu trường bắt buộc để ban hành → không phát hành, không tốn số', async () => {
    const draftDoc = await upload(drafter, 'du-thao-quyet-dinh-gia-lap', { loai: 'CONG_VAN_DI' });
    const created = await api(t.app, drafter).post(`/van-thu/so/${outgoingBook}/du-thao`, { trichYeu: 'Văn bản giả lập không ghi người ký', loai: 'CONG_VAN_DI', taiLieuId: draftDoc });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;
    await t.prisma.correspondence.update({ where: { id }, data: { status: 'DA_DUYET' } });
    const book = await t.prisma.correspondenceBook.findUniqueOrThrow({ where: { id: outgoingBook } });
    // Loại CONG_VAN_DI bắt buộc người ký: thiếu → 400, số của sổ không tăng.
    const missing = await api(t.app, clerk).post(`/van-thu/muc/${id}/phat-hanh`, {});
    expect(missing.status, JSON.stringify(missing.body)).toBe(400);
    expect((await t.prisma.correspondenceBook.findUniqueOrThrow({ where: { id: outgoingBook } })).currentNumber).toBe(book.currentNumber);
    // Bản đã ký (đủ người ký) thay dự thảo.
    const signed = await upload(clerk, 'ban-da-ky-gia-lap', { loai: 'CONG_VAN_DI', nguoiKy: 'Phó giám đốc giả lập' });
    const issued = await api(t.app, clerk).post(`/van-thu/muc/${id}/phat-hanh`, { taiLieuId: signed });
    expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    expect(issued.body).toMatchObject({ trangThai: 'DA_PHAT_HANH', taiLieuId: signed, so: book.currentNumber + 1 });
    expect((await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: signed } })).issuedAt).toBeTruthy();
    const old = await t.prisma.projectDocument.findUniqueOrThrow({ where: { id: draftDoc } });
    expect(old).toMatchObject({ correspondenceId: null, issuedAt: null });
  });
});

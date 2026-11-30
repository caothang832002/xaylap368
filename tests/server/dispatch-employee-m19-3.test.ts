// M19-3 (docs/52 mục 3.3, 4.3; kiểm thử M19 số 6, 7; PL-09, PL-43): điều động nhân viên trên bảng điều động của M13 — tỷ lệ thời gian
// (kiêm nhiệm), nối nhân sự chủ chốt với hồ sơ, PL-09 đọc từ hồ sơ khi đã nối và từ cột cũ khi chưa nối, công trình đã làm sinh từ điều
// động kết thúc (gộp điều động liền nhau), tổng kinh nghiệm, đề xuất vai trò theo dự án (không tự gán) và nhắc gỡ. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conflictsOf, maxShareSum, type AssignmentLike } from '../../app/server/src/machines/dispatch-calc.js';
import { mergeHistory, suggestedRoles, totalExperienceMonths, wholeMonthsBetween } from '../../app/server/src/personnel/employee-dispatch.js';
import { DEFAULT_NHAN_SU_CONFIG, nhanSuConfigFrom } from '../../app/server/src/personnel/hr-config.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const e = (id: string, from: string, to: string | null, share: number, status: AssignmentLike['status'] = 'XAC_NHAN', projectId = 'p'): AssignmentLike => ({
  id, projectId, kind: 'NHAN_VIEN', targetId: 'nv1', fromDate: d(from), toDate: to ? d(to) : null, status, timeShareBp: share,
});

describe('M19-3: hàm thuần điều động nhân viên', () => {
  it('kiểm thử 6: kiêm nhiệm — tổng tỷ lệ thời gian phủ cùng ngày ≤ 10.000 thì không trùng, vượt thì trùng; máy vẫn trùng như cũ', () => {
    const others = [e('a', '2026-12-01', '2026-12-10', 5000), e('b', '2026-12-05', '2026-12-20', 5000), e('h', '2026-12-01', null, 9000, 'HUY')];
    // 11–15/12: chỉ B (5.000) + mới (5.000) = 10.000 → được.
    expect(conflictsOf(e('n', '2026-12-11', '2026-12-15', 5000), others)).toEqual([]);
    // 08–12/12: ngày 08 có A + B + mới = 15.000 → trùng, trả các điều động chồng ngày.
    expect(conflictsOf(e('n', '2026-12-08', '2026-12-12', 5000), others).map((x) => x.id)).toEqual(['a', 'b']);
    expect(maxShareSum(e('n', '2026-12-08', '2026-12-12', 5000), others.slice(0, 2))).toBe(15000);
    // Toàn thời gian mặc định (thiếu tỷ lệ) như M13: chồng ngày là trùng.
    expect(conflictsOf({ id: 'n', kind: 'NHAN_VIEN', targetId: 'nv1', fromDate: d('2026-12-02'), toDate: d('2026-12-03') }, [e('a', '2026-12-01', '2026-12-10', 1)]).map((x) => x.id)).toEqual(['a']);
    const machine = (id: string): AssignmentLike => ({ id, projectId: 'p', kind: 'MAY', targetId: 'm', fromDate: d('2026-12-01'), toDate: null, status: 'XAC_NHAN', timeShareBp: 1 });
    expect(conflictsOf(machine('x'), [machine('y')]).map((x) => x.id)).toEqual(['y']);
  });

  it('kiểm thử 6: công trình đã làm gộp điều động liền nhau cùng vai trò; cách ngày hoặc khác vai trò thì tách', () => {
    const rows = [
      { keyRole: 'CHI_HUY_TRUONG', roleText: null, fromDate: d('2026-12-11'), toDate: d('2026-12-20') },
      { keyRole: 'CHI_HUY_TRUONG', roleText: null, fromDate: d('2026-12-01'), toDate: d('2026-12-10') },
      { keyRole: 'CHI_HUY_TRUONG', roleText: null, fromDate: d('2027-02-01'), toDate: d('2027-02-28') },
      { keyRole: null, roleText: 'Kỹ sư dự toán', fromDate: d('2026-12-05'), toDate: d('2026-12-06') },
      { keyRole: null, roleText: null, fromDate: d('2027-03-01'), toDate: null }, // chưa kết thúc: bỏ qua
    ];
    expect(mergeHistory(rows).map((s) => [s.role, s.fromDate.toISOString().slice(0, 10), s.toDate.toISOString().slice(0, 10)])).toEqual([
      ['Chỉ huy trưởng', '2026-12-01', '2026-12-20'],
      ['Kỹ sư dự toán', '2026-12-05', '2026-12-06'],
      ['Chỉ huy trưởng', '2027-02-01', '2027-02-28'],
    ]);
  });

  it('tổng kinh nghiệm = trước khi vào 368 + tháng tròn từ ngày vào đến hôm nay (hoặc ngày nghỉ)', () => {
    expect(wholeMonthsBetween(d('2020-01-15'), d('2020-03-14'))).toBe(1);
    expect(wholeMonthsBetween(d('2020-01-15'), d('2020-03-15'))).toBe(2);
    expect(wholeMonthsBetween(d('2020-03-15'), d('2020-01-15'))).toBe(0);
    expect(totalExperienceMonths({ priorExperienceMonths: 24, joinDate: d('2024-01-01'), leaveDate: null }, d('2026-12-01'))).toBe(24 + 35);
    expect(totalExperienceMonths({ priorExperienceMonths: 24, joinDate: d('2024-01-01'), leaveDate: d('2025-01-01') }, d('2026-12-01'))).toBe(24 + 12);
    expect(totalExperienceMonths({ priorExperienceMonths: 5, joinDate: null, leaveDate: null }, d('2026-12-01'))).toBe(5);
  });

  it('kiểm thử 7: vai trò đề xuất theo ánh xạ chức danh (cấu hình), bỏ vai trò đã có; cấu hình lọc vai trò không được đề xuất', () => {
    const map = DEFAULT_NHAN_SU_CONFIG.anhXaChucDanhVaiTro;
    expect(suggestedRoles(map, 'CHI_HUY_TRUONG', [])).toEqual(['CHI_HUY_TRUONG']);
    expect(suggestedRoles(map, 'CHI_HUY_TRUONG', ['CHI_HUY_TRUONG'])).toEqual([]);
    expect(suggestedRoles(map, null, [])).toEqual([]);
    expect(suggestedRoles(map, 'KE_TOAN_VIEN', [])).toEqual([]);
    const cfg = nhanSuConfigFrom({ anhXaChucDanhVaiTro: [{ chucDanh: 'KS', vaiTro: 'KY_THUAT_HIEN_TRUONG' }, { chucDanh: 'QT', vaiTro: 'QUAN_TRI' }, { chucDanh: 'TV', vaiTro: 'TU_VAN_GIAM_SAT' }] });
    expect(cfg.anhXaChucDanhVaiTro).toEqual([{ chucDanh: 'KS', vaiTro: 'KY_THUAT_HIEN_TRUONG' }]);
    expect(nhanSuConfigFrom({ anhXaChucDanhVaiTro: [] }).anhXaChucDanhVaiTro).toEqual([]);
    expect(nhanSuConfigFrom({ anhXaChucDanhVaiTro: 'hỏng' }).anhXaChucDanhVaiTro).toEqual(map);
  });
});

describe.skipIf(!hasDatabase)('M19-3: điều động nhân viên qua API (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let hr: TestUser;
  let hr2: TestUser;
  let admin: TestUser;
  let pm1: TestUser;
  let engineer1: TestUser;
  let staffUser: TestUser;
  let otherStaff: TestUser;
  let employeeId: string;
  let employeeName: string;
  const ids: Record<string, string> = {};

  const call = async (method: 'post' | 'patch' | 'get' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án giả lập 1 (điều động nhân viên)');
    p2 = await createProject(t.prisma, 'Dự án giả lập 2 (điều động nhân viên)');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    hr2 = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    pm1 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: p1 }]);
    engineer1 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p1 }]);
    staffUser = await createUser(t.prisma, []);
    otherStaff = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-3', type: 'PHONG', validFrom: d('2024-01-01') } });
    const title = await t.prisma.jobTitle.upsert({ where: { code: 'CHI_HUY_TRUONG' }, create: { code: 'CHI_HUY_TRUONG', name: 'Chỉ huy trưởng', group: 'QUAN_LY' }, update: {} });
    employeeName = `Nhân viên giả lập ${uniq('M193')}`;
    const emp = await t.prisma.employee.create({
      data: { code: uniq('NV193'), fullName: employeeName, orgUnitId: unit.id, jobTitleId: title.id, userId: staffUser.id, education: 'DAI_HOC', priorExperienceMonths: 60, joinDate: d('2020-01-01') },
    });
    employeeId = emp.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử 6: quyền DIEU_DONG_NHAN_VIEN; kiêm nhiệm vượt 10.000 không xác nhận được; sửa tỷ lệ rồi xác nhận được', async () => {
    const base = { loai: 'NHAN_VIEN', nhanVienId: employeeId };
    await call('post', engineer1, '/dieu-dong', { ...base, duAnId: p1, tuNgay: '2026-12-01' }, 403);
    await call('post', pm1, '/dieu-dong', { ...base, duAnId: p2, tuNgay: '2026-12-01' }, 403); // giám đốc dự án chỉ điều về dự án mình
    await call('post', hr, '/dieu-dong', { ...base, duAnId: p1, tuNgay: '2026-12-01', chiPhiVanChuyen: '1000' }, 400);
    await call('post', admin, '/dieu-dong', { loai: 'MAY', mayId: employeeId, duAnId: p1, tuNgay: '2026-12-01', tyLeThoiGian: 5000 }, 400); // tỷ lệ chỉ cho nhân viên

    // Điều động 1: p1, 60%, chỉ huy trưởng — lập kế hoạch rồi xác nhận (phòng nhân sự không có DU_AN_XEM vẫn lập được).
    const a1 = await call('post', hr, '/dieu-dong', { ...base, duAnId: p1, tuNgay: '2026-12-01', denNgay: '2026-12-31', tyLeThoiGian: 6000, vaiTroChuChot: 'CHI_HUY_TRUONG', soQuyetDinh: 'QĐ-GL/01' }, 201);
    expect(a1).toMatchObject({ loai: 'NHAN_VIEN', tyLeThoiGian: 6000, vaiTroChuChot: 'CHI_HUY_TRUONG', nhanVaiTroChuChot: 'Chỉ huy trưởng', soQuyetDinh: 'QĐ-GL/01', tenDuAn: expect.any(String) });
    expect(a1.tenDoiTuong).toContain(employeeName);
    ids.a1 = a1.id;
    const confirmed1 = await call('post', hr, `/dieu-dong/${ids.a1}/chuyen`, { trangThai: 'XAC_NHAN' }, 201);
    expect(confirmed1.trangThai).toBe('XAC_NHAN');

    // Điều động 2: p2, 50% chồng 15–31/12 → 110% → không lưu thẳng ở XAC_NHAN; lưu kế hoạch thì có cảnh báo trùng.
    await call('post', hr, '/dieu-dong', { ...base, duAnId: p2, tuNgay: '2026-12-15', denNgay: '2027-01-15', tyLeThoiGian: 5000, trangThai: 'XAC_NHAN' }, 409);
    const a2 = await call('post', hr, '/dieu-dong', { ...base, duAnId: p2, tuNgay: '2026-12-15', denNgay: '2027-01-15', tyLeThoiGian: 5000 }, 201);
    ids.a2 = a2.id;
    const conflict = await call('post', hr, `/dieu-dong/${ids.a2}/chuyen`, { trangThai: 'XAC_NHAN' }, 409);
    expect(conflict.trungLich).toHaveLength(1);
    // Giảm tỷ lệ về 40%: 60% + 40% = 100% → kiêm nhiệm được.
    expect((await call('patch', hr, `/dieu-dong/${ids.a2}`, { tyLeThoiGian: 4000 }, 200)).trungLich).toEqual([]);
    await call('post', hr, `/dieu-dong/${ids.a2}/chuyen`, { trangThai: 'XAC_NHAN' }, 201);
    // Đang giữ chỗ thì không sửa được thành vượt.
    await call('patch', hr, `/dieu-dong/${ids.a2}`, { tyLeThoiGian: 5000 }, 409);

    // Phòng nhân sự thấy điều động NHAN_VIEN mọi dự án; giám đốc dự án 1 chỉ thấy điều động về dự án mình (lớp lọc).
    const hrList = await call('get', hr, `/dieu-dong?loai=NHAN_VIEN&doiTuongId=${employeeId}&tuNgay=2026-12-01&denNgay=2027-01-31`, undefined, 200);
    expect(hrList.dieuDong.map((x: { id: string }) => x.id).sort()).toEqual([ids.a1, ids.a2].sort());
    const pmList = await call('get', pm1, `/dieu-dong?loai=NHAN_VIEN&doiTuongId=${employeeId}&tuNgay=2026-12-01&denNgay=2027-01-31`, undefined, 200);
    expect(pmList.dieuDong.map((x: { id: string }) => x.id)).toEqual([ids.a1]);
    // Khối sắp về – sắp đi của dự án 1 có cả nhân viên.
    const upcoming = await call('get', pm1, `/du-an/${p1}/sap-ve-sap-di?ngay=2026-11-28`, undefined, 200);
    expect(upcoming.muc.some((m: { loai: string; huong: string; dieuDongId: string }) => m.loai === 'NHAN_VIEN' && m.huong === 'DEN' && m.dieuDongId === ids.a1)).toBe(true);
  });

  it('kiểm thử 6 (PL-09, PL-43): xác nhận có vai trò chủ chốt nối dòng nhân sự chủ chốt với hồ sơ; PL-09 đọc từ hồ sơ khi đã nối, từ cột cũ khi chưa nối', async () => {
    const rows = await t.prisma.keyPersonnel.findMany({ where: { projectId: p1, employeeId } });
    expect(rows).toHaveLength(1);
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    expect(rows[0]).toMatchObject({ role: 'CHI_HUY_TRUONG', personName: employeeName, education: 'DAI_HOC', assignmentDecision: 'QĐ-GL/01', assessment: 'CHO_DANH_GIA' });
    expect(rows[0]!.experienceMonths).toBe(totalExperienceMonths({ priorExperienceMonths: 60, joinDate: d('2020-01-01'), leaveDate: null }, today));

    // Đủ chứng chỉ để chỉ còn xét kinh nghiệm; dòng cũ chưa nối (nhập tay) có kinh nghiệm 200 tháng ở cột.
    await t.prisma.keyPersonnel.update({ where: { id: rows[0]!.id }, data: { certGrade: 'I', certExpiry: d('2030-01-01'), requiredGrade: 'I', assessedGrade: 'I' } });
    const legacy = await t.prisma.keyPersonnel.create({
      data: { projectId: p1, personName: 'Người nhập tay giả lập', role: 'CHI_HUY_TRUONG', education: 'DAI_HOC', experienceMonths: 200, certGrade: 'I', certExpiry: d('2030-01-01'), requiredGrade: 'I', assessedGrade: 'I' },
    });
    // Hồ sơ đổi (vào 368 gần đây, không có kinh nghiệm trước): cột của dòng vẫn số cũ nhưng PL-09 đọc hồ sơ nên cảnh báo thiếu kinh nghiệm.
    await t.prisma.employee.update({ where: { id: employeeId }, data: { priorExperienceMonths: 0, joinDate: d(today.toISOString().slice(0, 10)) } });
    const list = await call('get', pm1, `/du-an/${p1}/nhan-su`, undefined, 200);
    const warn = (id: string) => list.find((p: { id: string }) => p.id === id).canhBao.filter((c: { outcome: string }) => c.outcome === 'CANH_BAO').map((c: { message: string }) => c.message).join(' ');
    expect(warn(rows[0]!.id)).toMatch(/Thiếu số năm kinh nghiệm hoặc trình độ cho hạng I.*0,0 năm/);
    expect(warn(legacy.id)).toBe('');
    // PL-43 đọc họ tên từ hồ sơ: người trong hồ sơ dự thầu khác họ tên hồ sơ thì cảnh báo.
    await t.prisma.keyPersonnel.update({ where: { id: rows[0]!.id }, data: { bidPersonName: 'Người dự thầu giả lập', personName: 'Người dự thầu giả lập' } });
    const list2 = await call('get', pm1, `/du-an/${p1}/nhan-su`, undefined, 200);
    expect(list2.find((p: { id: string }) => p.id === rows[0]!.id).canhBao.some((c: { ruleCode: string }) => c.ruleCode === 'PL-43')).toBe(true);
    await t.prisma.employee.update({ where: { id: employeeId }, data: { priorExperienceMonths: 60, joinDate: d('2020-01-01') } });
  });

  it('kiểm thử 7: xác nhận chỉ ĐỀ XUẤT vai trò, không tạo phân quyền cho đến khi người quản lý người dùng bấm áp', async () => {
    const view = await call('get', hr, `/dieu-dong/${ids.a1}`, undefined, 200);
    expect(view.deXuatVaiTro).toEqual({ taiKhoanId: staffUser.id, vaiTro: ['CHI_HUY_TRUONG'] });
    expect(await t.prisma.roleAssignment.count({ where: { userId: staffUser.id, projectId: p1 } })).toBe(0);
    // Điều động 2 không có vai trò ở p2 nhưng chức danh vẫn được đề xuất; chưa áp thì không có vai trò.
    expect((await call('get', hr, `/dieu-dong/${ids.a2}`, undefined, 200)).deXuatVaiTro).toEqual({ taiKhoanId: staffUser.id, vaiTro: ['CHI_HUY_TRUONG'] });

    await call('post', hr, `/dieu-dong/${ids.a1}/ap-vai-tro`, { vaiTro: 'CHI_HUY_TRUONG' }, 403); // phòng nhân sự không quản lý người dùng
    await call('post', admin, `/dieu-dong/${ids.a1}/ap-vai-tro`, { vaiTro: 'KE_TOAN' }, 409); // không nằm trong đề xuất
    const applied = await call('post', admin, `/dieu-dong/${ids.a1}/ap-vai-tro`, { vaiTro: 'CHI_HUY_TRUONG' }, 201);
    expect(applied).toMatchObject({ taiKhoanId: staffUser.id, vaiTro: 'CHI_HUY_TRUONG', duAnId: p1 });
    expect(await t.prisma.roleAssignment.count({ where: { userId: staffUser.id, projectId: p1 } })).toBe(1);
    expect((await call('get', hr, `/dieu-dong/${ids.a1}`, undefined, 200)).deXuatVaiTro).toBeNull();
    await call('post', admin, `/dieu-dong/${ids.a1}/ap-vai-tro`, { vaiTro: 'CHI_HUY_TRUONG' }, 409); // đã có
  });

  it('kiểm thử 6, 7: kết thúc sinh đúng một dòng công trình đã làm (gộp điều động liền nhau); nhắc gỡ vai trò, không tự gỡ', async () => {
    await call('post', hr, `/dieu-dong/${ids.a1}/chuyen`, { trangThai: 'KET_THUC', ngay: '2026-12-10' }, 201);
    // Còn điều động liền sau ở cùng dự án nên chưa nhắc gỡ khi điều động đó còn giữ chỗ.
    const a3 = await call('post', hr, '/dieu-dong', { loai: 'NHAN_VIEN', nhanVienId: employeeId, duAnId: p1, tuNgay: '2026-12-11', denNgay: '2026-12-20', tyLeThoiGian: 6000, vaiTroChuChot: 'CHI_HUY_TRUONG', trangThai: 'XAC_NHAN' }, 201);
    expect((await call('get', hr, `/dieu-dong/${ids.a1}`, undefined, 200)).nhacGoVaiTro).toBeNull();
    let history = await t.prisma.employeeProjectHistory.findMany({ where: { employeeId, projectId: p1 } });
    expect(history.map((h) => [h.source, h.fromDate.toISOString().slice(0, 10), h.toDate?.toISOString().slice(0, 10)])).toEqual([['DIEU_DONG', '2026-12-01', '2026-12-10']]);

    const ended = await call('post', hr, `/dieu-dong/${a3.id}/chuyen`, { trangThai: 'KET_THUC', ngay: '2026-12-20' }, 201);
    expect(ended.nhacGoVaiTro).toEqual({ hoTen: employeeName, vaiTro: ['CHI_HUY_TRUONG'] });
    history = await t.prisma.employeeProjectHistory.findMany({ where: { employeeId, projectId: p1 } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ source: 'DIEU_DONG', role: 'Chỉ huy trưởng', fromDate: d('2026-12-01'), toDate: d('2026-12-20') });
    // Vai trò vẫn còn (không tự gỡ); người quản lý người dùng có nhắc trong ứng dụng.
    expect(await t.prisma.roleAssignment.count({ where: { userId: staffUser.id, projectId: p1 } })).toBe(1);
    const notes = await t.prisma.reminderNotification.findMany({ where: { userId: admin.id, key: `DIEU_DONG_GO_VAI_TRO:${a3.id}` } });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.message).toMatch(/phần mềm không tự gỡ/);
  });

  it('công trình đã làm: nhập tay, dòng từ điều động không sửa tay, xác nhận không tự xác nhận; tổng kinh nghiệm; chính mình xem được', async () => {
    const manual = await call('post', hr, `/nhan-vien/${employeeId}/cong-trinh`, { tenCongTrinh: 'Cầu giả lập trước khi vào 368', cap: 'II', vaiTro: 'Kỹ sư', tuNgay: '2015-01-01', denNgay: '2016-06-30', chuDauTu: 'Chủ đầu tư giả lập' }, 201);
    expect(manual).toMatchObject({ nguon: 'NHAP_TAY', daXacNhan: false });
    await call('post', hr, `/nhan-vien/${employeeId}/cong-trinh`, { tuNgay: '2015-01-01' }, 400); // thiếu dự án và tên
    await call('post', engineer1, `/nhan-vien/${employeeId}/cong-trinh`, { tenCongTrinh: 'X', tuNgay: '2015-01-01' }, 403);
    const fromDispatch = (await t.prisma.employeeProjectHistory.findFirstOrThrow({ where: { employeeId, source: 'DIEU_DONG' } })).id;
    await call('patch', hr, `/cong-trinh-da-lam/${fromDispatch}`, { tenCongTrinh: 'Sửa', tuNgay: '2026-12-01' }, 409);
    await call('delete', hr, `/cong-trinh-da-lam/${fromDispatch}`, undefined, 409);
    await call('post', hr, `/cong-trinh-da-lam/${manual.id}/xac-nhan`, undefined, 403); // người nhập không tự xác nhận
    await call('post', staffUser, `/cong-trinh-da-lam/${manual.id}/xac-nhan`, undefined, 403);
    expect((await call('post', hr2, `/cong-trinh-da-lam/${manual.id}/xac-nhan`, undefined, 201)).daXacNhan).toBe(true);
    // Sửa dòng đã xác nhận thì bỏ xác nhận.
    expect((await call('patch', hr, `/cong-trinh-da-lam/${manual.id}`, { tenCongTrinh: 'Cầu giả lập (sửa)', tuNgay: '2015-01-01', denNgay: '2016-06-30' }, 200)).daXacNhan).toBe(false);

    const mine = await call('get', staffUser, `/nhan-vien/${employeeId}/cong-trinh`, undefined, 200);
    expect(mine.congTrinh.map((c: { nguon: string }) => c.nguon).sort()).toEqual(['DIEU_DONG', 'NHAP_TAY']);
    expect(mine.tongKinhNghiemThang).toBe(totalExperienceMonths({ priorExperienceMonths: 60, joinDate: d('2020-01-01'), leaveDate: null }, new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`)));
    await call('get', otherStaff, `/nhan-vien/${employeeId}/cong-trinh`, undefined, 404);
    expect((await call('get', hr, `/nhan-vien/${employeeId}`, undefined, 200)).tongKinhNghiemThang).toBe(mine.tongKinhNghiemThang);
    await call('delete', hr, `/cong-trinh-da-lam/${manual.id}`, undefined, 200);
  });
});

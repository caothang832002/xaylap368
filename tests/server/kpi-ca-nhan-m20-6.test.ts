// M20-6 (docs/53 mục 3.3, 4.6, 4.8, 4.9; kiểm thử M20 số 10, 13 và phần xếp loại của số 12): KPI cá nhân trên khung M18.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SENSITIVE_ROUTES } from '../../app/server/src/access/sensitive-routes.js';
import {
  averagePointX100, DEFAULT_KPI_CA_NHAN_CONFIG, gradeOf, gradeTableAt, gradeTableProblems, kpiCaNhanConfigFrom, PERSONAL_KPIS, regulationNotice,
} from '../../app/server/src/kpi/kpi-personal.js';
import { PERSONAL_DATA_INVENTORY } from '../../app/server/src/privacy/personal-data.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M20-6: hàm thuần KPI cá nhân', () => {
  it('điểm chất lượng trung bình × 100 làm tròn nửa lên bằng số nguyên', () => {
    expect(averagePointX100([5, 4, 3])).toBe(400n);
    expect(averagePointX100([5, 4])).toBe(450n);
    expect(averagePointX100([5, 4, 4])).toBe(433n); // 433,33
    expect(averagePointX100([5, 5, 4])).toBe(467n); // 466,67
    expect(averagePointX100([])).toBeNull();
  });

  it('cấu hình mặc định: kỳ quý, có tự đánh giá, hạn 5/10/15, không tính việc tự giao, không có bảng xếp loại, phân bổ, thưởng, quy chế', () => {
    expect(kpiCaNhanConfigFrom(undefined)).toEqual(DEFAULT_KPI_CA_NHAN_CONFIG);
    expect(DEFAULT_KPI_CA_NHAN_CONFIG).toMatchObject({ ky: 'QUY', coTuDanhGia: true, hanBuoc: { tuDanhGia: 5, quanLy: 10, duyet: 15 }, tinhViecTuGiao: false, xepLoai: [], phanBo: [], thuong: [], quyChe: { danhGia: null, thuong: null } });
    // Giá trị hỏng thì về mặc định của phần đó.
    expect(kpiCaNhanConfigFrom({ ky: 'TUAN', tinhViecTuGiao: 'co', hanBuoc: { tuDanhGia: -1 } })).toMatchObject({ ky: 'QUY', tinhViecTuGiao: false, hanBuoc: { tuDanhGia: 5 } });
  });

  it('kiểm thử M20 số 12 (phần xếp loại): bảng trống thì chỉ có điểm; bảng hiệu lực tại ngày cuối kỳ; khoảng chồng nhau bị báo lỗi', () => {
    expect(gradeOf(gradeTableAt(DEFAULT_KPI_CA_NHAN_CONFIG, '2026-10-31'), 91000n)).toBeNull();
    const config = kpiCaNhanConfigFrom({ xepLoai: [
      { hieuLucTu: '2026-01-01', muc: [{ ten: 'Tốt', tu: '8', den: '10' }, { ten: 'Đạt', tu: '0', den: '7.9999' }] },
      { hieuLucTu: '2026-11-01', muc: [{ ten: 'Xuất sắc', tu: '9.5', den: '10' }, { ten: 'Khá', tu: '0', den: '9.4999' }] },
    ] });
    expect(gradeOf(gradeTableAt(config, '2026-10-31'), 91000n)).toBe('Tốt');
    expect(gradeOf(gradeTableAt(config, '2026-11-30'), 91000n)).toBe('Khá');
    expect(gradeOf(gradeTableAt(config, '2025-12-31'), 91000n)).toBeNull();
    expect(gradeTableProblems({ hieuLucTu: '2026-01-01', muc: [{ ten: 'A', tu: '8', den: '10' }, { ten: 'B', tu: '5', den: '8' }] })).toEqual([expect.stringContaining('chồng nhau')]);
    expect(gradeTableProblems({ hieuLucTu: '2026-01-01', muc: [{ ten: 'A', tu: '9', den: '8' }] })).toEqual([expect.stringContaining('lớn hơn')]);
  });

  it('kiểm thử M20 số 13 (PL-63, PL-17): quy chế trống thì chỉ để tham khảo; bảng kê dữ liệu cá nhân và đường xuất đã khai', () => {
    expect(regulationNotice(DEFAULT_KPI_CA_NHAN_CONFIG)).toMatchObject({ chiDeThamKhao: true, ghiChu: expect.stringContaining('chỉ để tham khảo') });
    expect(regulationNotice(kpiCaNhanConfigFrom({ quyChe: { danhGia: { so: '01/QC-368', ngayBanHanh: '2026-01-05' } } }))).toMatchObject({ chiDeThamKhao: false, ghiChu: expect.stringContaining('01/QC-368') });
    expect(PERSONAL_DATA_INVENTORY.find((e) => e.ma === 'NHAN_VIEN_KPI_CA_NHAN')?.truong).toContain('KpiScorecard.employeeId');
    expect(SENSITIVE_ROUTES).toContainEqual(expect.objectContaining({ path: 'chi-tieu/ca-nhan/xuat-excel', category: 'HO_SO_NHAN_SU', kind: 'XUAT_NHAY_CAM' }));
    expect(PERSONAL_KPIS.map((k) => k.code)).toEqual(['VIEC_HOAN_THANH_KY', 'VIEC_DUNG_HAN', 'VIEC_QUA_HAN_TON', 'DIEM_CHAT_LUONG_VIEC', 'BAO_CAO_DUNG_HAN', 'NHAT_KY_DUNG_HAN_CA_NHAN', 'TON_TAI_DONG_DUNG_HAN_CA_NHAN', 'DE_TRINH_DUNG_HAN_CA_NHAN']); // M20-6d thêm ba chỉ tiêu M18 theo người
  });
});

describe.skipIf(!hasDatabase)('M20-6: API bộ chỉ tiêu cá nhân (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let unitId: string;
  let jobTitleId: string;
  let staff: TestUser;
  let mid: TestUser;
  let boss: TestUser;
  let head: TestUser;
  let peer: TestUser;
  let chief: TestUser;
  let hr: TestUser;
  let board: TestUser;
  const ids: Record<string, string> = {};
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  /** Giờ Việt Nam 10:00 của một ngày. */
  const vn = (s: string) => new Date(`${s}T03:00:00.000Z`);
  /** Hạn chỉ có ngày: hết ngày theo giờ Việt Nam. */
  const due = (s: string) => new Date(`${s}T16:59:59.999Z`);
  const PERIOD = { loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' };
  const band = (nguong: number | string, diem: string) => ({ nguong: String(nguong), diem });
  const PERSONAL_LINES = [
    { maChiTieu: 'VIEC_HOAN_THANH_KY', trongSoPhanVan: 1800, bac: [band(0, '10')] },
    { maChiTieu: 'VIEC_DUNG_HAN', trongSoPhanVan: 1800, bac: [band(0, '10')] },
    { maChiTieu: 'DIEM_CHAT_LUONG_VIEC', trongSoPhanVan: 1800, bac: [band(0, '10')] },
    { maChiTieu: 'BAO_CAO_DUNG_HAN', trongSoPhanVan: 1800, bac: [band(0, '10')] },
    { maChiTieu: 'VIEC_QUA_HAN_TON', trongSoPhanVan: 1800, bac: [band(0, '10'), band(5, '5')] },
  ];

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  type LineView = { id: string; maChiTieu: string; giaTri: string | null; diem: string | null; chuThichSauChot: string | null; tenDuAnTapThe: string | null };
  const lineOf = (card: { dong: LineView[] }, code: string) => card.dong.find((l) => l.maChiTieu === code)!;
  const personalLogs = (userId: string, kind = 'XEM_NHAY_CAM') => t.prisma.accessLog.count({ where: { userId, kind: kind as 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU' } });
  const baseConfig = { ky: 'QUY', coTuDanhGia: true, hanBuoc: { tuDanhGia: 5, quanLy: 10, duyet: 15 }, tinhViecTuGiao: false, xepLoai: [], phanBo: [], thuong: [], quyChe: { danhGia: null, thuong: null } };

  let seq = 1_000_000 + Math.floor(Math.random() * 100_000_000);
  const task = async (data: { assignerId: string; assigneeId: string; status: string; due: string; completedAt?: string | null; reportedDoneAt?: string | null; autoCompleted?: boolean; private?: boolean; createdAt?: string; review?: { quality: number; lateDays: number } }) => {
    seq += 1;
    const row = await t.prisma.workTask.create({
      data: {
        id: randomUUID(), seq, number: `CV-KPI-${seq}`, title: `Việc giả lập ${seq}`, assignerId: data.assignerId, assigneeId: data.assigneeId,
        originalDueAt: due(data.due), effectiveDueAt: due(data.due), needsResultApproval: true, status: data.status as 'HOAN_THANH', private: data.private ?? false,
        completedAt: data.completedAt ? vn(data.completedAt) : null, reportedDoneAt: data.reportedDoneAt ? vn(data.reportedDoneAt) : null,
        approvedReportAt: data.review && data.reportedDoneAt ? vn(data.reportedDoneAt) : null, autoCompleted: data.autoCompleted ?? false,
        createdAt: vn(data.createdAt ?? '2026-09-20'),
      },
    });
    if (data.review) await t.prisma.workTaskReview.create({ data: { taskId: row.id, reviewerId: data.assignerId, quality: data.review.quality, lateDays: data.review.lateDays, extensionCount: 0, returnCount: 0 } });
    return row.id;
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    projectId = await createProject(t.prisma, 'Dự án tập thể giả lập');
    [staff, mid, boss, peer] = await Promise.all([createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, [])]);
    // Trưởng phòng có vai trò toàn công ty (không có quyền KPI) — M14 chỉ nhận người có vai trò toàn công ty trình chứng từ không thuộc dự án.
    head = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const parent = await t.prisma.orgUnit.create({ data: { code: uniq('KHOI'), name: 'Khối giả lập', type: 'PHONG', validFrom: day('2026-01-01') } });
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('PHG'), name: 'Phòng KPI giả lập', type: 'PHONG', parentId: parent.id, validFrom: day('2026-01-01') } })).id;
    jobTitleId = (await t.prisma.jobTitle.create({ data: { code: uniq('CD'), name: 'Kỹ sư giả lập', group: 'KY_THUAT' } })).id;
    const emp = (userId: string, orgUnitId: string, extra: object = {}) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập', orgUnitId, userId, ...extra } });
    ids.bossEmp = (await emp(boss.id, parent.id)).id;
    ids.midEmp = (await emp(mid.id, parent.id, { managerId: ids.bossEmp })).id;
    ids.headEmp = (await emp(head.id, unitId)).id;
    await t.prisma.orgUnit.update({ where: { id: unitId }, data: { headEmployeeId: ids.headEmp } });
    ids.staffEmp = (await emp(staff.id, unitId, { managerId: ids.midEmp, jobTitleId })).id;
    ids.peerEmp = (await emp(peer.id, unitId)).id;
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên đã nghỉ giả lập', orgUnitId: unitId, status: 'DA_NGHI', jobTitleId } });

    // Việc của nhân viên (người giao: quản lý trực tiếp). Kỳ tháng 10/2026.
    ids.t1 = await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-10', reportedDoneAt: '2026-10-10', completedAt: '2026-10-10', review: { quality: 5, lateDays: 0 } });
    ids.t2 = await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-16', reportedDoneAt: '2026-10-20', completedAt: '2026-10-20', review: { quality: 4, lateDays: 2 } });
    ids.t3 = await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-27', reportedDoneAt: '2026-10-24', completedAt: '2026-10-25', autoCompleted: true });
    ids.t4 = await task({ assignerId: staff.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-12', reportedDoneAt: '2026-10-12', completedAt: '2026-10-12' }); // tự giao
    await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-11-02', reportedDoneAt: '2026-11-02', completedAt: '2026-11-02', review: { quality: 1, lateDays: 0 } }); // ngoài kỳ
    ids.t6 = await task({ assignerId: mid.id, assigneeId: staff.id, status: 'DANG_LAM', due: '2026-10-15' }); // quá hạn còn mở
    await task({ assignerId: mid.id, assigneeId: staff.id, status: 'CHO_DUYET_KET_QUA', due: '2026-10-20', reportedDoneAt: '2026-10-30' }); // đã báo xong trước cuối kỳ
    await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HUY', due: '2026-10-05' });
    ids.t9 = await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-10', reportedDoneAt: '2026-11-04', completedAt: '2026-11-05', review: { quality: 2, lateDays: 18 } }); // còn mở cuối tháng 10
    await task({ assignerId: mid.id, assigneeId: staff.id, status: 'DANG_LAM', due: '2026-10-20', createdAt: '2026-11-03' }); // tạo sau cuối kỳ
    ids.t10 = await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-16', reportedDoneAt: '2026-10-15', completedAt: '2026-10-15', private: true, review: { quality: 3, lateDays: -1 } });
    await task({ assignerId: mid.id, assigneeId: peer.id, status: 'HOAN_THANH', due: '2026-10-16', reportedDoneAt: '2026-10-15', completedAt: '2026-10-15', review: { quality: 1, lateDays: 5 } }); // người khác

    // Báo cáo định kỳ người nhân viên lập.
    const template = await t.prisma.reportTemplate.create({ data: { code: uniq('BC'), name: 'Báo cáo tuần giả lập', subjectType: 'CA_NHAN', cycle: 'TUAN', dueDay: 5, createdById: mid.id } });
    const report = (from: string, dueAt: string, extra: object) => t.prisma.periodicReport.create({ data: { templateId: template.id, periodKey: from, periodFrom: day(from), periodTo: day(from), subjectType: 'CA_NHAN', subjectId: staff.id, authorId: staff.id, dueAt: new Date(dueAt), ...extra } });
    ids.r1 = (await report('2026-09-28', '2026-10-05T10:00:00Z', { status: 'DA_NOP', submittedAt: new Date('2026-10-04T10:00:00Z'), firstSubmittedAt: new Date('2026-10-04T10:00:00Z') })).id;
    ids.r2 = (await report('2026-10-12', '2026-10-20T10:00:00Z', { status: 'DA_XEM', late: true, submittedAt: new Date('2026-10-22T10:00:00Z'), firstSubmittedAt: new Date('2026-10-22T10:00:00Z') })).id;
    ids.r3 = (await report('2026-10-19', '2026-10-28T10:00:00Z', {})).id;
    await report('2026-11-02', '2026-11-05T10:00:00Z', {});
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    await t?.close();
  });

  it('mẫu cá nhân theo chức danh; chỉ tiêu tập thể không đưa vào mẫu; tạo bộ cho cả đơn vị bỏ qua người đã nghỉ, chính người lập, người không có mẫu', async () => {
    const lib = await get(hr, '/chi-tieu/thu-vien');
    // M20-6d: thêm ba chỉ tiêu M18 theo người; chỉ xét chỉ tiêu tự động (chỉ tiêu nhập tay do bài kiểm thử khác tạo có thể có trong cơ sở dữ liệu).
    expect(lib.chiTieu.filter((k: { apDung: string[]; nguon: string }) => k.apDung.includes('CA_NHAN') && k.nguon === 'TU_DONG').map((k: { ma: string }) => k.ma)).toEqual(['VIEC_HOAN_THANH_KY', 'VIEC_DUNG_HAN', 'VIEC_QUA_HAN_TON', 'DIEM_CHAT_LUONG_VIEC', 'BAO_CAO_DUNG_HAN', 'NHAT_KY_DUNG_HAN_CA_NHAN', 'TON_TAI_DONG_DUNG_HAN_CA_NHAN', 'DE_TRINH_DUNG_HAN_CA_NHAN']);
    await post(hr, '/chi-tieu/mau', { ten: 'Mẫu sai', doiTuong: 'CA_NHAN', dong: [{ maChiTieu: 'SU_CO_AN_TOAN', trongSoPhanVan: 10000, bac: [band(0, '10')] }] }, 400);
    await post(board, '/chi-tieu/mau', { ten: 'Mẫu dự án có chức danh', doiTuong: 'DU_AN', chucDanhId: jobTitleId, dong: [] }, 400);
    await post(board, '/chi-tieu/mau', { ten: 'Mẫu dự án dùng chỉ tiêu cá nhân', doiTuong: 'DU_AN', dong: [{ maChiTieu: 'VIEC_DUNG_HAN', trongSoPhanVan: 10000, bac: [band(0, '10')] }] }, 400);
    await post(hr, '/chi-tieu/mau', { ten: 'Mẫu dự án', doiTuong: 'DU_AN', dong: [] }, 403); // phòng nhân sự chỉ lập mẫu cá nhân
    const tpl = await post(hr, '/chi-tieu/mau', { ten: 'Mẫu kỹ sư giả lập', doiTuong: 'CA_NHAN', chucDanhId: jobTitleId, dong: PERSONAL_LINES });
    expect(tpl.chucDanhId).toBe(jobTitleId);

    await post(peer, '/chi-tieu/ca-nhan/tao-cho-don-vi', { donViId: unitId, ...PERIOD }, 403); // không phải trưởng đơn vị
    const bulk = await post(head, '/chi-tieu/ca-nhan/tao-cho-don-vi', { donViId: unitId, ...PERIOD });
    expect(bulk.taoMoi.map((c: { nhanVienId: string }) => c.nhanVienId)).toEqual([ids.staffEmp]);
    expect(bulk.taoMoi[0].mauId).toBe(tpl.id);
    const skipped = new Map(bulk.boQua.map((s: { nhanVienId: string; lyDo: string }) => [s.nhanVienId, s.lyDo]));
    expect(skipped.get(ids.headEmp)).toContain('chính mình');
    expect(skipped.get(ids.peerEmp)).toContain('chưa có mẫu');
    expect(bulk.boQua).toHaveLength(2); // người đã nghỉ không có trong danh sách
    ids.card = bulk.taoMoi[0].boId;
    const again = await post(head, '/chi-tieu/ca-nhan/tao-cho-don-vi', { donViId: unitId, ...PERIOD });
    expect(again.taoMoi).toEqual([]);
    expect(new Map(again.boQua.map((s: { nhanVienId: string; lyDo: string }) => [s.nhanVienId, s.lyDo])).get(ids.staffEmp)).toContain('Đã có');
    await post(head, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: ids.staffEmp, ...PERIOD }, 409);
    await post(staff, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: ids.staffEmp, loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30' }, 403); // tự lập
  });

  it('kiểm thử M20 số 10: chỉ tiêu việc và báo cáo khớp bộ số tính tay; bấm số ra đúng danh sách; việc tự giao không tính khi cấu hình tắt', async () => {
    const card = await get(mid, `/chi-tieu/bo/${ids.card}`);
    expect(card).toMatchObject({ doiTuong: 'CA_NHAN', nhanVienId: ids.staffEmp, trangThai: 'NHAP', xepLoai: null, coBangXepLoai: false, quyChe: { chiDeThamKhao: true } });
    expect(lineOf(card, 'VIEC_HOAN_THANH_KY').giaTri).toBe('4'); // T1, T2, T3, T10 — không tính T4 tự giao, việc tháng 11, việc của người khác
    expect(lineOf(card, 'VIEC_DUNG_HAN').giaTri).toBe('7500'); // T1 (0), T3 (tính lịch: báo xong trước hạn), T10 (−1) / 4
    expect(lineOf(card, 'DIEM_CHAT_LUONG_VIEC').giaTri).toBe('400'); // (5 + 4 + 3) / 3 — bỏ T3 tự hoàn thành
    expect(lineOf(card, 'VIEC_QUA_HAN_TON').giaTri).toBe('2'); // T6 đang làm, T9 còn mở cuối tháng 10
    expect(lineOf(card, 'BAO_CAO_DUNG_HAN').giaTri).toBe('3333'); // 1 / 3 kỳ đến hạn trong tháng 10

    const recs = async (code: string) => get(mid, `/chi-tieu/bo/${ids.card}/dong/${lineOf(card, code).id}/ban-ghi`);
    const onTime = await recs('VIEC_DUNG_HAN');
    expect(onTime.banGhi.map((r: { id: string }) => r.id).sort()).toEqual([ids.t1, ids.t2, ids.t3, ids.t10].sort());
    expect(Object.fromEntries(onTime.banGhi.map((r: { id: string; dat: boolean }) => [r.id, r.dat]))).toEqual({ [ids.t1]: true, [ids.t2]: false, [ids.t3]: true, [ids.t10]: true });
    expect(onTime.banGhi.find((r: { id: string }) => r.id === ids.t10).nhan).toContain('Việc riêng tư');
    expect(onTime.ghiChu).toContain('theo hạn gốc 3/4');
    expect((await recs('VIEC_QUA_HAN_TON')).banGhi.map((r: { id: string }) => r.id).sort()).toEqual([ids.t6, ids.t9].sort());
    const reports = await recs('BAO_CAO_DUNG_HAN');
    expect(reports.banGhi.map((r: { id: string; dat: boolean }) => [r.id, r.dat])).toEqual([[ids.r1, true], [ids.r2, false], [ids.r3, false]]);

    await put(staff, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, tinhViecTuGiao: true }, 403);
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, tinhViecTuGiao: true });
    const withSelf = await get(mid, `/chi-tieu/bo/${ids.card}`);
    expect(lineOf(withSelf, 'VIEC_HOAN_THANH_KY').giaTri).toBe('5');
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', baseConfig);
    expect(lineOf(await get(mid, `/chi-tieu/bo/${ids.card}`), 'VIEC_HOAN_THANH_KY').giaTri).toBe('4');
  });

  it('kiểm thử M20 số 13: chỉ nhân viên, chuỗi quản lý, trưởng đơn vị, nhân sự thấy bộ; xem của người khác ghi nhật ký HO_SO_NHAN_SU, xem của mình thì không', async () => {
    const before = { mid: await personalLogs(mid.id), staff: await personalLogs(staff.id), boss: await personalLogs(boss.id) };
    await get(staff, `/chi-tieu/bo/${ids.card}`);
    await get(boss, `/chi-tieu/bo/${ids.card}`); // quản lý cấp trên hai bậc
    await get(head, `/chi-tieu/bo/${ids.card}`);
    await get(hr, `/chi-tieu/bo/${ids.card}`);
    await get(board, `/chi-tieu/bo/${ids.card}`);
    await get(mid, `/chi-tieu/bo/${ids.card}`);
    expect(await personalLogs(staff.id)).toBe(before.staff);
    expect(await personalLogs(boss.id)).toBe(before.boss + 1);
    expect(await personalLogs(mid.id)).toBe(before.mid + 1);
    // Người cùng đơn vị, chỉ huy trưởng dự án (có KPI_XEM) không thấy.
    await get(peer, `/chi-tieu/bo/${ids.card}`, 404);
    await get(chief, `/chi-tieu/bo/${ids.card}`, 404);
    expect((await get(chief, '/chi-tieu/ca-nhan')).bo).toEqual([]);
    expect((await get(chief, '/chi-tieu/bo')).map((c: { id: string }) => c.id)).not.toContain(ids.card);
    expect((await get(peer, '/chi-tieu/ca-nhan')).bo).toEqual([]);
    const mine = await get(staff, '/chi-tieu/ca-nhan');
    expect(mine.bo.map((c: { id: string }) => c.id)).toEqual([ids.card]);
    expect(mine.quyChe.chiDeThamKhao).toBe(true);
    expect(await personalLogs(staff.id)).toBe(before.staff);
    const listBefore = await personalLogs(head.id);
    expect((await get(head, `/chi-tieu/ca-nhan?donViId=${unitId}`)).bo.map((c: { id: string }) => c.id)).toEqual([ids.card]);
    expect(await personalLogs(head.id)).toBe(listBefore + 1);

    const exportBefore = await personalLogs(hr.id, 'XUAT_NHAY_CAM');
    const res = await api(t.app, hr).get('/chi-tieu/ca-nhan/xuat-excel');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(await personalLogs(hr.id, 'XUAT_NHAY_CAM')).toBe(exportBefore + 1);
  });

  it('chỉ tiêu tập thể gắn cho cá nhân lấy đúng hàm M18 của dự án chọn; người được đánh giá không tự sửa, không duyệt; chốt chụp số, sửa số gốc sau chốt không đổi kết quả; xếp loại theo bảng', async () => {
    const collective = { maChiTieu: 'SU_CO_AN_TOAN', trongSoPhanVan: 1000, bac: [band(0, '10'), band(3, '4')] };
    await put(head, `/chi-tieu/bo/${ids.card}/dong`, { dong: [...PERSONAL_LINES, collective] }, 400); // chưa chọn dự án
    await put(head, `/chi-tieu/bo/${ids.card}/dong`, { dong: [{ ...PERSONAL_LINES[0], duAnTapTheId: projectId }, ...PERSONAL_LINES.slice(1), collective] }, 400); // chỉ tiêu cá nhân không chọn dự án
    await put(staff, `/chi-tieu/bo/${ids.card}/dong`, { dong: [...PERSONAL_LINES, { ...collective, duAnTapTheId: projectId }] }, 403);
    await put(peer, `/chi-tieu/bo/${ids.card}/dong`, { dong: [...PERSONAL_LINES, { ...collective, duAnTapTheId: projectId }] }, 404);
    const card = await put(head, `/chi-tieu/bo/${ids.card}/dong`, { dong: [...PERSONAL_LINES, { ...collective, duAnTapTheId: projectId }] });
    expect(lineOf(card, 'SU_CO_AN_TOAN')).toMatchObject({ giaTri: '0', tenDuAnTapThe: expect.stringContaining('Dự án tập thể giả lập') });

    await post(staff, `/chi-tieu/bo/${ids.card}/theo-doi`, {}, 403);
    await post(head, `/chi-tieu/bo/${ids.card}/theo-doi`);
    const closed = await post(head, `/chi-tieu/bo/${ids.card}/chot`);
    // 4 dòng × 10 điểm × 1800 + quá hạn tồn 2 (bậc ≤ 5 → 5 điểm) × 1800 + tập thể 0 sự việc × 1000 → 9,1.
    expect(closed).toMatchObject({ trangThai: 'CHO_DUYET', tongDiem: '9.1000', xepLoai: null });
    await post(staff, `/chi-tieu/bo/${ids.card}/duyet`, {}, 403);
    await post(staff, `/chi-tieu/bo/${ids.card}/dong/${lineOf(closed, 'VIEC_HOAN_THANH_KY').id}/dieu-chinh`, { giaTri: 9, lyDo: 'Tự sửa' }, 403);

    // Thêm một việc hoàn thành trong tháng 10 sau khi chốt: kết quả đã chốt giữ nguyên, có chú thích.
    await task({ assignerId: mid.id, assigneeId: staff.id, status: 'HOAN_THANH', due: '2026-10-30', reportedDoneAt: '2026-10-29', completedAt: '2026-10-29', review: { quality: 5, lateDays: -1 } });
    const after = await get(mid, `/chi-tieu/bo/${ids.card}`);
    expect(lineOf(after, 'VIEC_HOAN_THANH_KY').giaTri).toBe('4');
    expect(lineOf(after, 'VIEC_HOAN_THANH_KY').chuThichSauChot).toContain('5');
    expect(after.tongDiem).toBe('9.1000');

    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: [{ hieuLucTu: '2026-01-01', muc: [{ ten: 'A', tu: '8', den: '8.5' }, { ten: 'B', tu: '8.2', den: '10' }] }] }, 400); // chồng nhau
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', { ...baseConfig, xepLoai: [{ hieuLucTu: '2026-01-01', muc: [{ ten: 'Hoàn thành tốt', tu: '9', den: '10' }, { ten: 'Hoàn thành', tu: '0', den: '8.9999' }] }], quyChe: { danhGia: { so: '01/QC-368-GL', ngayBanHanh: '2026-01-05' }, thuong: null } });
    const graded = await get(staff, `/chi-tieu/bo/${ids.card}`);
    expect(graded).toMatchObject({ xepLoai: 'Hoàn thành tốt', coBangXepLoai: true, quyChe: { chiDeThamKhao: false } });
    expect((await get(staff, '/chi-tieu/ca-nhan')).bo[0]).toMatchObject({ tongDiem: '9.1000', xepLoai: 'Hoàn thành tốt' });
    await put(hr, '/chi-tieu/ca-nhan/cau-hinh', baseConfig);
  });
});

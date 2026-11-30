// M19-4 (docs/52 mục 3.4, 4.4; kiểm thử M19 số 8, 9; PL-52, PL-58 CHUA-DOI-CHIEU): chấm công văn phòng, ngày lễ, đơn nghỉ, phép năm,
// bảng công tháng hợp nhất đọc thẻ M13 đã duyệt, chốt và mở lại, kỳ quản trị đã khóa. Dữ liệu đều là giả lập (năm 2031 để không đụng bài khác).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { overtimeBreaches, PL52_RULE_CODE } from '../../app/server/src/labor/timesheet-calc.js';
import {
  bpText,
  decimalToBp,
  leaveDays,
  missingWorkdays,
  overBalanceWarning,
  overtimeTotalsAt,
  summarizeMonth,
  type HrCalendar,
} from '../../app/server/src/personnel/attendance-calc.js';
import { DEFAULT_NHAN_SU_CONFIG, nhanSuConfigFrom } from '../../app/server/src/personnel/hr-config.js';
import { scheduleConfig } from '../../app/server/src/schedule/schedule-queries.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
// Thứ hai – thứ bảy làm việc (mặc định lịch M12), 10/3/2031 (thứ hai) là ngày lễ đã nhập.
const CAL: HrCalendar = { workdays: new Set([1, 2, 3, 4, 5, 6]), holidays: new Map([['2031-03-10', true]]) };
const SYMBOLS = DEFAULT_NHAN_SU_CONFIG.kyHieuCong;

describe('M19-4: hàm thuần chấm công văn phòng', () => {
  it('kiểm thử M19 số 8: đơn nghỉ chỉ tính ngày làm việc — bỏ chủ nhật và ngày lễ đã nhập; nửa ngày đầu/cuối tính 0,5', () => {
    // 7/3 (thứ sáu) → 11/3 (thứ ba): 7, 8 (thứ bảy làm việc), 11; bỏ 9 (chủ nhật), 10 (lễ).
    expect(leaveDays(d('2031-03-07'), d('2031-03-11'), false, false, CAL)).toEqual([
      { ngay: '2031-03-07', phanVan: 10_000 },
      { ngay: '2031-03-08', phanVan: 10_000 },
      { ngay: '2031-03-11', phanVan: 10_000 },
    ]);
    expect(leaveDays(d('2031-03-07'), d('2031-03-11'), true, true, CAL).map((x) => x.phanVan)).toEqual([5_000, 10_000, 5_000]);
    expect(leaveDays(d('2031-03-09'), d('2031-03-10'), false, false, CAL)).toEqual([]);
    expect(leaveDays(d('2031-03-12'), d('2031-03-11'), false, false, CAL)).toEqual([]);
  });

  it('kiểm thử M19 số 8: vượt phép chỉ cảnh báo (có câu "vượt phép"); không vượt thì null; số phần vạn ra chữ không qua số thực', () => {
    expect(overBalanceWarning(30_000, 20_000)).toMatch(/Vượt phép: đơn xin 3 ngày.*còn lại 2 ngày.*vẫn duyệt được/);
    expect(overBalanceWarning(20_000, 20_000)).toBeNull();
    expect([bpText(25_000), bpText(5_000), bpText(0), bpText(-12_500)]).toEqual(['2,5', '0,5', '0', '-1,25']);
    expect([decimalToBp('1.0000'), decimalToBp('0.5'), decimalToBp('2.1250'), decimalToBp(null), decimalToBp('x')]).toEqual([10_000, 5_000, 21_250, 0, 0]);
  });

  it('kiểm thử M19 số 8: bảng công hợp nhất — công từ thẻ M13 thay cho chấm văn phòng cùng ngày; nghỉ có lương theo ký hiệu; giờ làm thêm phân loại theo lịch', () => {
    const month = d('2031-03-01');
    const s = summarizeMonth(month, CAL, SYMBOLS, [
      { ngay: '2031-03-03', kyHieu: 'DI_LAM', phanVan: 10_000, phutLamThem: 60, nguon: 'NHAP_TAY' },
      { ngay: '2031-03-04', kyHieu: 'NUA_NGAY', phanVan: 5_000, phutLamThem: 0, nguon: 'NHAP_TAY' },
      { ngay: '2031-03-05', kyHieu: 'PHEP_NAM', phanVan: 10_000, phutLamThem: 0, nguon: 'DON_NGHI' },
      { ngay: '2031-03-06', kyHieu: 'NGHI_KHONG_LUONG', phanVan: 10_000, phutLamThem: 0, nguon: 'NHAP_TAY' },
      { ngay: '2031-03-07', kyHieu: 'DI_LAM', phanVan: 10_000, phutLamThem: 0, nguon: 'NHAP_TAY' }, // bị thẻ M13 cùng ngày thay
      { ngay: '2031-03-09', kyHieu: 'DI_LAM', phanVan: 10_000, phutLamThem: 120, nguon: 'NHAP_TAY' }, // chủ nhật
    ], [
      { ngay: '2031-03-07', phanVan: 10_000, phutLamThem: 30 },
      { ngay: '2031-03-10', phanVan: 5_000, phutLamThem: 90 }, // ngày lễ
    ]);
    expect(s.actualBp).toBe(10_000 + 5_000 + 10_000 + 10_000 + 5_000);
    expect(s.paidLeave).toEqual({ PHEP_NAM: 10_000 });
    expect(s.unpaidBp).toBe(10_000);
    expect([s.overtimeRegularMin, s.overtimeRestDayMin, s.overtimeHolidayMin]).toEqual([90, 120, 90]);
    // Tháng 3/2031: 31 ngày − 5 chủ nhật − 1 ngày lễ = 25 ngày làm việc.
    expect(s.standardBp).toBe(250_000);
    expect(s.days.find((x) => x.ngay === '2031-03-07')).toEqual({ ngay: '2031-03-07', kyHieu: null, cong: 10_000, nguon: 'THE_CHAM_CONG' });
    expect(missingWorkdays(month, CAL, new Set(['2031-03-03']), d('2031-03-01'), d('2031-03-04'))).toEqual(['2031-03-01', '2031-03-04']); // 1/3 là thứ bảy (ngày làm việc)
  });

  it('cấu hình ký hiệu công: mặc định đủ bảy ký hiệu; ký hiệu hỏng bị bỏ; công quy đổi là số nguyên phần vạn', () => {
    expect(SYMBOLS.map((s) => s.ma)).toEqual(['DI_LAM', 'NUA_NGAY', 'CONG_TAC', 'PHEP_NAM', 'NGHI_OM', 'NGHI_KHONG_LUONG', 'NGHI_LE']);
    const cfg = nhanSuConfigFrom({ kyHieuCong: [{ ma: 'X', ten: 'Đi làm', congPhanVan: 10_000, tinhLuong: true, truPhepNam: false, loai: 'DI_LAM' }, { ma: 'H', ten: 'Nửa', congPhanVan: 0.5, loai: 'DI_LAM' }, { ma: 'L', ten: 'Lạ', congPhanVan: 1, loai: 'KHAC' }] });
    expect(cfg.kyHieuCong.map((s) => s.ma)).toEqual(['X']);
    expect(nhanSuConfigFrom({ kyHieuCong: 'hỏng' }).kyHieuCong).toEqual(SYMBOLS);
  });

  it('kiểm thử M19 số 9 (PL-52): giờ làm thêm cộng cả chấm công văn phòng và thẻ M13; dùng đúng một quy tắc PL-52 đã nạp', () => {
    const totals = overtimeTotalsAt(d('2031-03-12'), [{ ngay: '2031-03-12', phut: 60 }, { ngay: '2031-03-02', phut: 600 }, { ngay: '2030-12-31', phut: 999 }], [{ ngay: '2031-03-12', phut: 120 }, { ngay: '2031-01-05', phut: 300 }]);
    expect(totals).toEqual({ day: 180, month: 780, year: 1080 });
    // Ngưỡng tháng 10 giờ: riêng văn phòng (660 phút) chưa vượt, cộng thẻ M13 thì vượt.
    expect(overtimeBreaches({ day: 0, month: 660, year: 0 }, { gioiHanGioNgay: null, gioiHanGioThang: 11, gioiHanGioNam: null })).toEqual([]);
    expect(overtimeBreaches(totals, { gioiHanGioNgay: null, gioiHanGioThang: 10, gioiHanGioNam: null })).toEqual(['13 giờ làm thêm trong tháng, vượt ngưỡng 10 giờ']);
    const pl52 = INITIAL_RULES.filter((r) => r.code.startsWith('PL-52'));
    expect(pl52.map((r) => r.code)).toEqual([PL52_RULE_CODE]);
    expect(pl52[0].legalStatus).toBe('CHUA_DOI_CHIEU');
  });
});

describe.skipIf(!hasDatabase)('M19-4: chấm công văn phòng (PostgreSQL)', () => {
  let t: TestApp;
  let mark = '';
  let unitId = '';
  let projectId = '';
  let hr: TestUser;
  let staffUser: TestUser;
  let managerUser: TestUser;
  let outsider: TestUser;
  let cal: HrCalendar;

  async function employee(over: { userId?: string | null; managerId?: string | null } = {}) {
    return t.prisma.employee.create({ data: { code: uniq(mark), fullName: `Nhân viên giả lập ${mark}`, orgUnitId: unitId, status: 'CHINH_THUC', joinDate: d('2024-01-01'), userId: over.userId ?? null, managerId: over.managerId ?? null } });
  }

  async function approvedSheet(workerId: string, date: string, workdays: string, overtimeMinutes: number) {
    const sheet = await t.prisma.timesheet.create({ data: { projectId, date: d(date), shift: 'CA_NGAY', crewId: randomUUID(), authorId: hr.id, status: 'DA_DUYET', syncKey: uniq('TS'), approvedAt: new Date(), minutesPerWorkday: 480 } });
    return t.prisma.timesheetWorker.create({ data: { projectId, timesheetId: sheet.id, workerId, attendance: 'CO_MAT', regularMinutes: 480, overtimeMinutes, workdaysRegular: workdays } });
  }

  beforeAll(async () => {
    t = await createTestApp();
    mark = uniq('M194');
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-4', type: 'PHONG', validFrom: d('2024-01-01') } })).id;
    projectId = await createProject(t.prisma, 'Dự án giả lập M19-4');
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    staffUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    managerUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const config = await scheduleConfig(t.prisma);
    // Ngày lễ giả lập do phòng nhân sự nhập (PL-58: phần mềm không nạp sẵn).
    const holiday = await api(t.app, hr).post('/ngay-le', { ngay: '2031-03-10', ten: 'Ngày lễ giả lập', huongLuong: true });
    expect([201, 409]).toContain(holiday.status);
    cal = { workdays: new Set(config.ngayLamViec), holidays: new Map([['2031-03-10', true]]) };
  });

  afterAll(async () => {
    await t?.prisma.managementPeriod.deleteMany({ where: { month: d('2031-03-01') } });
    await t?.close();
  });

  it('kiểm thử M19 số 8: đơn nghỉ đã duyệt tự điền, bỏ ngày nghỉ tuần và ngày lễ; vượt phép cảnh báo nhưng duyệt được; không tự duyệt; chồng ngày bị chặn; ngày từ đơn không sửa tay', async () => {
    const manager = await employee({ userId: managerUser.id });
    const staff = await employee({ userId: staffUser.id, managerId: manager.id });
    await api(t.app, outsider).post('/ngay-le', { ngay: '2031-03-11', ten: 'Không có quyền' }).expect(403);
    expect((await api(t.app, staffUser).get('/ngay-le?nam=2031').expect(200)).body).toMatchObject({ doiChieu: 'CHUA-DOI-CHIEU' });
    await api(t.app, staffUser).put(`/nhan-vien/${staff.id}/phep-nam/2031`, { duocHuongPhanVan: 20_000, canCu: 'x' }).expect(403);
    await api(t.app, hr).put(`/nhan-vien/${staff.id}/phep-nam/2031`, { duocHuongPhanVan: 20_000 }).expect(400); // thiếu căn cứ
    expect((await api(t.app, hr).put(`/nhan-vien/${staff.id}/phep-nam/2031`, { duocHuongPhanVan: 20_000, canCu: 'Quyết định giả lập' }).expect(200)).body).toMatchObject({ duocHuong: '2', daDung: '0', conLai: '2' });

    const expected = leaveDays(d('2031-03-07'), d('2031-03-11'), false, false, cal);
    expect(expected.map((x) => x.ngay)).not.toContain('2031-03-10');
    expect(expected.map((x) => x.ngay)).not.toContain('2031-03-09');
    await api(t.app, outsider).post('/don-nghi', { nhanVienId: staff.id, kyHieu: 'PHEP_NAM', tuNgay: '2031-03-07', denNgay: '2031-03-11' }).expect(403);
    await api(t.app, staffUser).post('/don-nghi', { nhanVienId: staff.id, kyHieu: 'DI_LAM', tuNgay: '2031-03-07', denNgay: '2031-03-11' }).expect(400);
    const leave = (await api(t.app, staffUser).post('/don-nghi', { nhanVienId: staff.id, kyHieu: 'PHEP_NAM', tuNgay: '2031-03-07', denNgay: '2031-03-11', lyDo: 'Việc gia đình (giả lập)' }).expect(201)).body;
    expect(leave).toMatchObject({ trangThai: 'NHAP', soNgay: bpText(expected.length * 10_000) });
    const sent = (await api(t.app, staffUser).post(`/don-nghi/${leave.id}/gui`).expect(201)).body;
    expect(sent.trangThai).toBe('CHO_DUYET');
    expect(sent.canhBao.join(' ')).toMatch(/Vượt phép/);
    await api(t.app, staffUser).post(`/don-nghi/${leave.id}/duyet`).expect(403); // không tự duyệt
    await api(t.app, outsider).post(`/don-nghi/${leave.id}/duyet`).expect(403);
    const approved = (await api(t.app, managerUser).post(`/don-nghi/${leave.id}/duyet`, { yKien: 'Đồng ý (giả lập)' }).expect(201)).body;
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', vuotPhep: true });
    expect(approved.ngayDaDien).toEqual(expected.map((x) => x.ngay));
    const grid = (await api(t.app, staffUser).get(`/cham-cong-vp?nhanVienId=${staff.id}&thang=2031-03`).expect(200)).body;
    const byDay = new Map(grid.ngay.map((x: { ngay: string }) => [x.ngay, x]));
    expect(byDay.get('2031-03-07')).toMatchObject({ kyHieu: 'PHEP_NAM', nguon: 'DON_NGHI', chiDoc: true });
    expect(byDay.get('2031-03-10')).toMatchObject({ nguon: 'TRONG', loaiNgay: 'LE' });
    expect((await api(t.app, hr).get(`/nhan-vien/${staff.id}/phep-nam?nam=2031`).expect(200)).body).toMatchObject({ daDung: bpText(expected.length * 10_000) });
    // Ngày từ đơn nghỉ không sửa tay.
    await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: staff.id, ngay: '2031-03-07', kyHieu: 'DI_LAM' }).expect(409);
    // Đơn thứ hai chồng ngày với đơn đã duyệt.
    const overlap = (await api(t.app, staffUser).post('/don-nghi', { nhanVienId: staff.id, kyHieu: 'NGHI_KHONG_LUONG', tuNgay: '2031-03-11', denNgay: '2031-03-12' }).expect(201)).body;
    await api(t.app, staffUser).post(`/don-nghi/${overlap.id}/gui`).expect(409);
    // Hủy đơn đã duyệt gỡ các ngày đã điền.
    await api(t.app, outsider).post(`/don-nghi/${leave.id}/huy`).expect(403);
    await api(t.app, staffUser).post(`/don-nghi/${leave.id}/huy`, { yKien: 'Đổi kế hoạch (giả lập)' }).expect(201);
    expect(await t.prisma.attendanceEntry.count({ where: { employeeId: staff.id } })).toBe(0);
  });

  it('kiểm thử M19 số 8: công nhân có thẻ M13 đã duyệt thì không chấm văn phòng trùng ngày; bảng đã chốt không đổi khi số gốc đổi; kỳ quản trị khóa thì không mở lại, không sửa', async () => {
    const unit2 = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Đội giả lập M19-4', type: 'PHONG', validFrom: d('2024-01-01') } })).id;
    const worker = await t.prisma.employee.create({ data: { code: uniq(mark), fullName: 'Công nhân biên chế giả lập', orgUnitId: unit2, status: 'CHINH_THUC', joinDate: d('2031-03-12'), kind: 'TRUC_TIEP' } });
    const w = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân biên chế giả lập', trade: 'NE', kind: 'BIEN_CHE', employeeId: worker.id } });
    const line = await approvedSheet(w.id, '2031-03-12', '1.0000', 120);
    // Thẻ M13 còn nháp trong tháng: là mục thiếu khi chốt.
    const draftSheet = await t.prisma.timesheet.create({ data: { projectId, date: d('2031-03-20'), shift: 'CA_NGAY', crewId: randomUUID(), authorId: hr.id, status: 'NHAP', syncKey: uniq('TS') } });
    await t.prisma.timesheetWorker.create({ data: { projectId, timesheetId: draftSheet.id, workerId: w.id, attendance: 'CO_MAT', regularMinutes: 480 } });

    await api(t.app, outsider).put('/cham-cong-vp', { nhanVienId: worker.id, ngay: '2031-03-13', kyHieu: 'DI_LAM' }).expect(403);
    const blocked = await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: worker.id, ngay: '2031-03-12', kyHieu: 'DI_LAM' }).expect(409);
    expect(blocked.body.message).toMatch(/thẻ chấm công công trường đã duyệt/);
    await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: worker.id, ngay: '2031-03-13', kyHieu: 'KHONG_CO' }).expect(400);
    const saved = (await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: worker.id, ngay: '2031-03-13', kyHieu: 'DI_LAM', phutLamThem: 60 }).expect(200)).body;
    expect(saved).toMatchObject({ kyHieu: 'DI_LAM', cong: '1', nguon: 'NHAP_TAY' });
    // PL-52: cộng giờ làm thêm hai nguồn (120 phút trên thẻ + 60 phút văn phòng).
    expect(saved.pl52.phutLamThem).toMatchObject({ ngay: 60, thang: 180, nam: 180 });
    expect((await api(t.app, hr).get(`/cham-cong-vp/lam-them?nhanVienId=${worker.id}&ngay=2031-03-12`).expect(200)).body.phutLamThem).toEqual({ ngay: 120, thang: 180, nam: 180 });
    // Điền cả tháng: chỉ ngày làm việc còn trống, không đè ngày có thẻ, ngày đã chấm, ngày lễ.
    const fill = (await api(t.app, hr).post('/cham-cong-vp/dien-ca-thang', { nhanVienId: worker.id, thang: '2031-03' }).expect(201)).body;
    expect(fill.ngay).not.toContain('2031-03-12');
    expect(fill.ngay).not.toContain('2031-03-13');
    expect(fill.ngay).not.toContain('2031-03-10');
    expect(fill.ngay[0] >= '2031-03-14').toBe(true); // trước ngày vào làm thì không điền

    // Chốt: còn thẻ nháp → phải ghi lý do; chỉ CHAM_CONG_VP_DUYET toàn công ty.
    const preview = (await api(t.app, hr).get(`/bang-cong/kiem-tra?thang=2031-03&donViId=${unit2}`).expect(200)).body;
    expect(preview.thieu.theChuaDuyet.map((x: { theId: string }) => x.theId)).toEqual([draftSheet.id]);
    await api(t.app, outsider).post('/bang-cong/chot', { thang: '2031-03', donViId: unit2, lyDo: 'x' }).expect(403);
    await api(t.app, hr).post('/bang-cong/chot', { thang: '2031-03', donViId: unit2 }).expect(400);
    const closed = (await api(t.app, hr).post('/bang-cong/chot', { thang: '2031-03', donViId: unit2, lyDo: 'Thẻ ngày 20 sẽ điều chỉnh tháng sau (giả lập)' }).expect(201)).body;
    expect(closed).toMatchObject({ trangThai: 'DA_CHOT', lanChot: 1 });
    const row1 = closed.dong.find((x: { nhanVienId: string }) => x.nhanVienId === worker.id);
    const workdays = fill.ngay.length + 2; // ngày 12 (thẻ) + ngày 13 (văn phòng) + các ngày đã điền
    expect(row1).toMatchObject({ congThucTe: String(workdays), phutLamThemThuong: 180 });
    await api(t.app, hr).post('/bang-cong/chot', { thang: '2031-03', donViId: unit2, lyDo: 'x' }).expect(409);
    // Đã chốt: không sửa chấm công tháng đó.
    await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: worker.id, ngay: '2031-03-13', kyHieu: 'NUA_NGAY' }).expect(409);
    // Số gốc đổi (thẻ M13 đính chính còn nửa công) → bảng đã chốt giữ nguyên.
    await t.prisma.timesheetWorker.update({ where: { id: line.id }, data: { workdaysRegular: '0.5000' } });
    const still = (await api(t.app, hr).get(`/bang-cong/${closed.id}`).expect(200)).body;
    expect(still.dong.find((x: { nhanVienId: string }) => x.nhanVienId === worker.id).congThucTe).toBe(String(workdays));
    await api(t.app, outsider).get(`/bang-cong/${closed.id}`).expect(403);

    // Mở lại: bắt buộc lý do; kỳ quản trị tháng đó đã khóa thì không mở lại được, không sửa chấm công.
    await api(t.app, hr).post(`/bang-cong/${closed.id}/mo-lai`, {}).expect(400);
    await t.prisma.managementPeriod.upsert({ where: { month: d('2031-03-01') }, create: { month: d('2031-03-01'), status: 'KHOA', lockedAt: new Date() }, update: { status: 'KHOA' } });
    const locked = await api(t.app, hr).post(`/bang-cong/${closed.id}/mo-lai`, { lyDo: 'Sửa thẻ (giả lập)' }).expect(409);
    expect(locked.body.message).toMatch(/Kỳ quản trị tháng 03\/2031 đã khóa/);
    const other = await employee();
    await api(t.app, hr).put('/cham-cong-vp', { nhanVienId: other.id, ngay: '2031-03-14', kyHieu: 'DI_LAM' }).expect(409);
    await t.prisma.managementPeriod.delete({ where: { month: d('2031-03-01') } });
    expect((await api(t.app, hr).post(`/bang-cong/${closed.id}/mo-lai`, { lyDo: 'Sửa thẻ (giả lập)' }).expect(201)).body).toMatchObject({ trangThai: 'MO', lyDoMoLai: 'Sửa thẻ (giả lập)' });
    // Chốt lại: lần chốt mới đọc số gốc mới; bộ dòng lần 1 vẫn còn.
    const again = (await api(t.app, hr).post('/bang-cong/chot', { thang: '2031-03', donViId: unit2, lyDo: 'Chốt lại (giả lập)' }).expect(201)).body;
    expect(again.lanChot).toBe(2);
    expect(again.dong.find((x: { nhanVienId: string }) => x.nhanVienId === worker.id).congThucTe).toBe(bpText(workdays * 10_000 - 5_000));
    expect(await t.prisma.attendanceSummary.count({ where: { periodId: closed.id } })).toBe(2);
  });

  it('chỉ huy trưởng chấm công ban chỉ huy: chỉ dòng của dự án mình cho người được điều động về dự án', async () => {
    const chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const engineer = await employee();
    await api(t.app, chief).put('/cham-cong-vp', { nhanVienId: engineer.id, ngay: '2031-03-17', kyHieu: 'DI_LAM' }).expect(403);
    await api(t.app, chief).put('/cham-cong-vp', { nhanVienId: engineer.id, ngay: '2031-03-17', kyHieu: 'DI_LAM', duAnId: projectId }).expect(403);
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'NHAN_VIEN', employeeId: engineer.id, fromDate: d('2031-03-01'), status: 'XAC_NHAN' } });
    await api(t.app, chief).put('/cham-cong-vp', { nhanVienId: engineer.id, ngay: '2031-03-17', kyHieu: 'DI_LAM', duAnId: projectId }).expect(200);
    const preview = (await api(t.app, chief).get(`/bang-cong/kiem-tra?thang=2031-03&duAnId=${projectId}`).expect(200)).body;
    expect(preview.dong.map((x: { nhanVienId: string }) => x.nhanVienId)).toContain(engineer.id);
    await api(t.app, chief).post('/bang-cong/chot', { thang: '2031-03', duAnId: projectId, lyDo: 'x' }).expect(403);
  });
});

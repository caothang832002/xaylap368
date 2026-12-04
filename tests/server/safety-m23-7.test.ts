// M23-7 (docs/56 mục 4.7, 3.7, 10; kiểm thử M23 số 12, phần chỉ số của số 10 và 14): chỉ số an toàn và báo cáo. Dữ liệu giả lập.
// - Giờ công lấy đúng từ thẻ chấm công đã duyệt còn hiệu lực; tháng chưa có thẻ thì giờ nhập tay; tháng có thẻ bỏ qua số nhập tay.
// - Số ngày không tai nạn: tai nạn không có ngày nghỉ không đặt lại; tai nạn đã hủy không tính.
// - Tỷ lệ tần suất đúng công thức và hệ số cấu hình; chỉ số không làm lộ số ngày nghỉ từng người (PL-17).
// - Tỷ lệ họp, kiểm tra đúng hạn, tồn tại quá hạn, suýt xảy ra (quan sát camera chưa xác nhận không tính).
// - Sáu chỉ tiêu AT_* của M18; nguồn việc cần xử lý M22; người phụ trách an toàn nhận nhắc KIEM_DINH; xuất Excel theo kỳ.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { buildAttentionItems, DEFAULT_PRIORITY, safetyAttentionSource, type ReminderLike } from '../../app/server/src/command/attention.js';
import { AUTO_KPI_BY_CODE, type KpiContext } from '../../app/server/src/kpi/kpi-library.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import {
  combineManhours,
  daysWithoutLostTime,
  exportPeriod,
  frequencyRateHundredths,
  hundredthsText,
  monthStartsIn,
  monthsOfPeriod,
  overdueAt,
} from '../../app/server/src/safety/safety-metrics-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Thời điểm theo giờ Việt Nam. */
const vn = (s: string) => new Date(`${s}+07:00`);

describe('M23-7: hàm thuần', () => {
  it('TC M23 số 12 — tỷ lệ tần suất đúng công thức, làm tròn nửa lên một lần, không chia cho 0', () => {
    // 1 tai nạn × 1.000.000 ÷ 200.000 giờ = 5,00
    expect(frequencyRateHundredths(1, 1_000_000, 200_000 * 60)).toBe(500n);
    // 1 × 1.000.000 ÷ 300.000 giờ = 3,333… → 3,33; 2 × 1.000.000 ÷ 300.000 = 6,666… → 6,67
    expect(frequencyRateHundredths(1, 1_000_000, 300_000 * 60)).toBe(333n);
    expect(frequencyRateHundredths(2, 1_000_000, 300_000 * 60)).toBe(667n);
    // Hệ số cấu hình khác: 200.000 giờ
    expect(frequencyRateHundredths(1, 200_000, 100_000 * 60)).toBe(200n);
    expect(frequencyRateHundredths(0, 1_000_000, 60)).toBe(0n);
    expect(frequencyRateHundredths(1, 1_000_000, 0)).toBeNull();
    expect(hundredthsText(667n)).toBe('6.67');
    expect(hundredthsText(5n)).toBe('0.05');
  });

  it('TC M23 số 12 — số ngày không tai nạn: từ tai nạn mất ngày công gần nhất, chưa có thì từ ngày bắt đầu dự án', () => {
    expect(daysWithoutLostTime(['2026-10-02', '2026-10-20'], '2026-01-01', '2026-10-31')).toEqual({ soNgay: 11, tinhTu: '2026-10-20', coTaiNan: true });
    // Tai nạn sau ngày tính không tính.
    expect(daysWithoutLostTime(['2026-10-02', '2026-11-20'], '2026-01-01', '2026-10-31')).toEqual({ soNgay: 29, tinhTu: '2026-10-02', coTaiNan: true });
    expect(daysWithoutLostTime([], '2026-10-01', '2026-10-31')).toEqual({ soNgay: 30, tinhTu: '2026-10-01', coTaiNan: false });
    expect(daysWithoutLostTime([], null, '2026-10-31')).toEqual({ soNgay: null, tinhTu: null, coTaiNan: false });
    expect(daysWithoutLostTime([], '2026-12-01', '2026-10-31').soNgay).toBe(0);
  });

  it('giờ công: tháng có thẻ đã duyệt thì bỏ qua số nhập tay; tháng chưa có thẻ thì dùng', () => {
    const r = combineManhours({ timesheetMinutesByMonth: new Map([['2026-10', 600]]), manualHoursByMonth: new Map([['2026-10', 999], ['2026-11', 100]]) });
    expect(r).toEqual({ phut: 600 + 6000, phutTuThe: 600, phutNhapTay: 6000, thangNhapTay: ['2026-11'], thangBoQuaNhapTay: ['2026-10'] });
    expect(monthStartsIn(d('2026-10-15'), d('2026-12-01'))).toEqual(['2026-11', '2026-12']);
    expect(monthStartsIn(d('2026-10-01'), d('2026-10-31'))).toEqual(['2026-10']);
  });

  it('tồn tại quá hạn tại một ngày: chưa sửa đến hết ngày đó; hủy không tính; lập sau ngày đó không tính', () => {
    const base = { dueDate: d('2026-10-03'), createdAt: vn('2026-10-01T08:00:00'), fixedAt: null, closedAt: null };
    expect(overdueAt({ ...base, status: 'MO' }, '2026-10-05')).toBe(true);
    expect(overdueAt({ ...base, status: 'MO' }, '2026-10-03')).toBe(false); // đúng ngày hạn chưa quá
    expect(overdueAt({ ...base, status: 'HUY' }, '2026-10-05')).toBe(false);
    expect(overdueAt({ ...base, status: 'DA_SUA', fixedAt: vn('2026-10-02T10:00:00') }, '2026-10-05')).toBe(false);
    expect(overdueAt({ ...base, status: 'DONG', fixedAt: vn('2026-10-10T10:00:00'), closedAt: vn('2026-10-11T10:00:00') }, '2026-10-05')).toBe(true);
    expect(overdueAt({ ...base, status: 'MO', createdAt: vn('2026-10-06T08:00:00') }, '2026-10-05')).toBe(false);
  });

  it('kỳ xuất Excel: tháng, 6 tháng, năm; sai thì null', () => {
    expect(exportPeriod('THANG', { thang: '2026-02' })).toMatchObject({ kieu: 'THANG', from: d('2026-02-01'), to: d('2026-02-28') });
    expect(exportPeriod('SAU_THANG', { nam: '2026', nua: '2' })).toMatchObject({ from: d('2026-07-01'), to: d('2026-12-31') });
    expect(exportPeriod('NAM', { nam: '2026' })).toMatchObject({ from: d('2026-01-01'), to: d('2026-12-31') });
    expect(exportPeriod('SAU_THANG', { nam: '2026', nua: '3' })).toBeNull();
    expect(exportPeriod('QUY', { nam: '2026' })).toBeNull();
    expect(exportPeriod('THANG', { thang: '2026-13' })).toBeNull();
    expect(monthsOfPeriod(d('2026-10-15'), d('2026-11-10')).map((m) => [m.thang, m.from.toISOString().slice(0, 10), m.to.toISOString().slice(0, 10)])).toEqual([
      ['2026-10', '2026-10-15', '2026-10-31'],
      ['2026-11', '2026-11-01', '2026-11-10'],
    ]);
  });

  it('docs/56 mục 4.7 — sáu chỉ tiêu AT_* khai cho M18, đều có hàm tính, không có quyền xem tiền', () => {
    const codes = ['AT_GIO_CONG', 'AT_NGAY_KHONG_TAI_NAN', 'AT_TAN_SUAT', 'AT_TY_LE_HOP', 'AT_KIEM_TRA_DUNG_HAN', 'AT_TON_TAI_QUA_HAN'];
    for (const code of codes) expect(AUTO_KPI_BY_CODE.get(code), code).toMatchObject({ coHam: true, moneyPermission: null, appliesTo: ['DU_AN'] });
    expect(AUTO_KPI_BY_CODE.get('AT_TAN_SUAT')).toMatchObject({ unit: 'HE_SO', direction: 'THAP_TOT' });
    expect(AUTO_KPI_BY_CODE.get('AT_NGAY_KHONG_TAI_NAN')).toMatchObject({ unit: 'NGAY', direction: 'CAO_TOT' });
    expect(AUTO_KPI_BY_CODE.get('AT_TY_LE_HOP')).toMatchObject({ unit: 'PHAN_VAN' });
    expect(AUTO_KPI_BY_CODE.get('AT_TON_TAI_QUA_HAN')).toMatchObject({ unit: 'SO_LUONG', direction: 'THAP_TOT' });
  });

  it('docs/56 mục 4.7 — nguồn việc cần xử lý M22: chỉ sự cố chưa tiếp nhận, giấy phép quá giờ, tồn tại nghiêm trọng đã quá hạn', () => {
    const base = { duAnId: 'p1', hetHan: d('2026-12-01') };
    const reminders: ReminderLike[] = [
      { ...base, loai: 'AN_TOAN', id: 'e1', moTa: 'Sự cố SC-0001 đã báo quá 24 giờ mà chưa tiếp nhận', muc: { kind: 'QUA_HAN', daysLeft: 0 }, khoa: 'AN_TOAN:su-co-chua-tiep-nhan:e1:QUA_HAN' },
      { ...base, loai: 'AN_TOAN', id: 'g1', moTa: 'Giấy phép GP-0001 quá giờ', muc: { kind: 'QUA_HAN', daysLeft: 0 }, khoa: 'AN_TOAN:giay-phep-het-han:g1:QUA_HAN' },
      { ...base, loai: 'AN_TOAN', id: 'i1', moTa: 'Tồn tại nghiêm trọng quá hạn', muc: { kind: 'QUA_HAN', daysLeft: -2 }, khoa: 'AN_TOAN:kiem-tra-nghiem-trong:i1:QUA_HAN' },
      // Tồn tại nghiêm trọng chưa quá hạn sửa: chưa thành việc.
      { ...base, loai: 'AN_TOAN', id: 'i2', moTa: 'Tồn tại nghiêm trọng còn hạn', muc: { kind: 'QUA_HAN', daysLeft: 3 }, khoa: 'AN_TOAN:kiem-tra-nghiem-trong:i2:QUA_HAN' },
      // Nhắc an toàn khác (thẻ sắp hết hạn): ở trung tâm nhắc hạn, không thành việc cần xử lý.
      { ...base, loai: 'AN_TOAN', id: 'w1', moTa: 'Thẻ an toàn sắp hết hạn', muc: { kind: 'QUA_HAN', daysLeft: 5 }, khoa: 'AN_TOAN:the-sap-het-han:w1:QUA_HAN' },
      { ...base, loai: 'TON_TAI', id: 't1', moTa: 'Tồn tại thường', muc: { kind: 'QUA_HAN', daysLeft: -1 }, khoa: 'TON_TAI:t1:QUA_HAN' },
    ];
    const items = buildAttentionItems(reminders, () => false);
    expect(items.map((i) => i.nguonId).sort()).toEqual(['e1', 'g1', 'i1', 't1']);
    expect(items.find((i) => i.nguonId === 'e1')!.deXuat).toContain('tiếp nhận');
    expect(items.find((i) => i.nguonId === 'g1')!.deXuat).toContain('giấy phép');
    expect(items.find((i) => i.nguonId === 'i1')!.deXuat).toContain('lệnh dừng');
    expect(safetyAttentionSource(reminders[4]!)).toBeNull();
    // Thứ tự mặc định: an toàn sau tiền, mốc hợp đồng và chi phí, trước tiến độ.
    expect(DEFAULT_PRIORITY.indexOf('AN_TOAN')).toBeGreaterThan(DEFAULT_PRIORITY.indexOf('CHI_PHI'));
    expect(DEFAULT_PRIORITY.indexOf('AN_TOAN')).toBeLessThan(DEFAULT_PRIORITY.indexOf('TIEN_DO'));
  });
});

describe.skipIf(!hasDatabase)('M23-7: chỉ số an toàn trên dữ liệu (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let emptyProjectId: string;
  let officer: TestUser; // cán bộ an toàn: AN_TOAN_TAI_LIEU_SUA, SU_CO_NHAY_CAM_XEM
  let accountant: TestUser; // kế toán: AN_TOAN_XEM, không sửa
  let foreman: TestUser; // đội trưởng
  let outsider: TestUser;
  let crewA: string;
  let crewB: string;
  let seq = 0;

  const call = async (method: 'get' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url} ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const worker = async (name: string) => (await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: name, trade: 'Nề', kind: 'THAU_PHU' } })).id;
  const timesheet = async (date: string, crewId: string, minutes: { r: number; o: number }[], extra: object = {}) => {
    const workers = [];
    for (const [i, m] of minutes.entries()) workers.push({ projectId, workerId: await worker(`Công nhân giả lập ${i}`), attendance: 'CO_MAT' as const, regularMinutes: m.r, overtimeMinutes: m.o });
    return t.prisma.timesheet.create({ data: { projectId, date: d(date), shift: 'CA_NGAY', crewId, authorId: foreman.id, status: 'DA_DUYET', syncKey: uniq('the'), approvedAt: new Date(), workers: { create: workers }, ...extra } });
  };
  const event = async (kind: 'TAI_NAN_LAO_DONG' | 'SUYT_XAY_RA' | 'SO_CUU', occurredAt: Date, daysOff: number | null, extra: object = {}) => {
    seq += 1;
    const e = await t.prisma.safetyEvent.create({ data: { projectId, seq, number: `SC-${String(seq).padStart(4, '0')}`, kind, occurredAt, description: 'Sự cố giả lập M23-7', reporterId: foreman.id, syncKey: uniq('sc'), status: 'DA_TIEP_NHAN', ...extra } });
    if (daysOff !== null) {
      const p = await t.prisma.safetyEventPerson.create({ data: { projectId, eventId: e.id, outsiderName: 'Người bị nạn giả lập', role: 'NGUOI_BI_NAN' } });
      await t.prisma.safetyEventSensitive.create({ data: { projectId, eventId: e.id, personId: p.id, injury: 'THUONG-TICH-GIA-LAP-M237', daysOff, updatedById: officer.id } });
    }
    return e;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (M23-7)');
    emptyProjectId = await createProject(t.prisma, 'Dự án giả lập trống (M23-7)');
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }, { role: 'CAN_BO_AN_TOAN', projectId: emptyProjectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: emptyProjectId }]);
    crewA = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ nề giả lập', kind: 'THAU_PHU', costMode: 'THEO_CONG' } })).id;
    crewB = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ sắt giả lập', kind: 'THAU_PHU', costMode: 'THEO_CONG' } })).id;

    // Tháng 10/2026: thẻ đã duyệt. Tổ A ngày 01 (8 giờ + 2 giờ làm thêm, và 8 giờ), tổ B ngày 01 và 02 (8 giờ mỗi ngày).
    await timesheet('2026-10-01', crewA, [{ r: 480, o: 120 }, { r: 480, o: 0 }]);
    await timesheet('2026-10-01', crewB, [{ r: 480, o: 0 }]);
    await timesheet('2026-10-02', crewB, [{ r: 480, o: 0 }]);
    // Không tính: thẻ chờ duyệt; thẻ đã bị đính chính (hết hiệu lực).
    await timesheet('2026-10-03', crewA, [{ r: 600, o: 0 }], { status: 'CHO_DUYET' });
    await timesheet('2026-10-04', crewA, [{ r: 600, o: 0 }], { supersededAt: new Date() });
    // Giờ nhập tay: tháng 10 (bỏ qua vì có thẻ), tháng 11 (dùng).
    await t.prisma.safetyManhourEntry.create({ data: { projectId, month: d('2026-10-01'), hours: 9999, createdById: officer.id, updatedById: officer.id } });

    // Họp đầu ca: tổ A ngày 01 đã ghi; tổ B ngày 02 chỉ nháp (không tính); buổi bị đính chính có tổ B ngày 01 (không tính).
    let b = 0;
    const briefing = async (date: string, crewIds: string[], extra: object = {}) =>
      t.prisma.safetyBriefing.create({ data: { projectId, seq: ++b, number: `HAT-${b}`, date: d(date), shift: 'CA_NGAY', crewIds, leaderUserId: foreman.id, syncKey: uniq('hop'), status: 'DA_GHI', recordedAt: new Date(), createdById: foreman.id, ...extra } });
    await briefing('2026-10-01', [crewA]);
    await briefing('2026-10-02', [crewB], { status: 'NHAP', recordedAt: null });
    await briefing('2026-10-01', [crewB], { supersededAt: new Date() });

    // Sự cố: tai nạn 05/10 có 3 ngày nghỉ (mất ngày công); tai nạn 20/10 không có ngày nghỉ (không đặt lại); tai nạn đã hủy 25/10 có ngày
    // nghỉ (không tính); suýt xảy ra 10/10; quan sát camera chưa xác nhận (không tính).
    await event('TAI_NAN_LAO_DONG', vn('2026-10-05T23:30:00'), 3);
    await event('TAI_NAN_LAO_DONG', vn('2026-10-20T09:00:00'), 0);
    await event('TAI_NAN_LAO_DONG', vn('2026-10-25T09:00:00'), 5, { status: 'HUY', cancelledAt: new Date(), cancelReason: 'Báo nhầm' });
    await event('SUYT_XAY_RA', vn('2026-10-10T09:00:00'), null);
    await t.prisma.safetyObservation.create({ data: { projectId, source: 'CAMERA', externalKey: uniq('cam'), kind: 'KHONG_DOI_MU', observedAt: vn('2026-10-11T09:00:00') } });

    // Kế hoạch kiểm tra hằng ngày 01–05/10: lượt 01 gửi đúng ngày, lượt 02 gửi trễ (04/10), các lượt khác chưa có phiếu → 1/5.
    const schedule = await t.prisma.inspectionSchedule.create({ data: { projectId, templateCode: 'KT-GIA-LAP', frequency: 'HANG_NGAY', startDate: d('2026-10-01'), endDate: d('2026-10-05'), createdById: officer.id } });
    let k = 0;
    const inspection = async (round: string, submitted: Date) =>
      t.prisma.safetyInspection.create({ data: { projectId, seq: ++k, number: `KT-${k}`, templateId: schedule.id, templateVersion: 1, group: 'AN_TOAN', scheduleId: schedule.id, roundDate: d(round), inspectedAt: submitted, inspectorId: officer.id, status: 'DA_GUI', syncKey: uniq('kt'), submittedAt: submitted, passRate: 10_000, createdById: officer.id } });
    await inspection('2026-10-01', vn('2026-10-01T16:00:00'));
    await inspection('2026-10-02', vn('2026-10-04T08:00:00'));

    // Tồn tại: an toàn quá hạn chưa sửa (nghiêm trọng); môi trường sửa sau ngày tính; an toàn sửa trước hạn; chất lượng (không tính); đã hủy.
    let n = 0;
    const issue = async (kind: 'AN_TOAN' | 'MOI_TRUONG' | 'CHAT_LUONG', severity: 'NHE' | 'NGHIEM_TRONG', due: string, extra: object = {}) =>
      t.prisma.siteIssue.create({ data: { projectId, seq: ++n, number: `TT-${n}`, kind, severity, title: `Tồn tại giả lập ${n}`, location: 'Khu A', responsibleName: 'Tổ nề', dueDate: d(due), createdAt: vn('2026-10-01T08:00:00'), ...extra } });
    await issue('AN_TOAN', 'NGHIEM_TRONG', '2026-10-03');
    await issue('MOI_TRUONG', 'NHE', '2026-10-03', { status: 'DA_SUA', fixedAt: vn('2026-10-10T08:00:00') });
    await issue('AN_TOAN', 'NHE', '2026-10-03', { status: 'DA_SUA', fixedAt: vn('2026-10-02T08:00:00') });
    await issue('CHAT_LUONG', 'NHE', '2026-10-03');
    await issue('AN_TOAN', 'NHE', '2026-10-03', { status: 'HUY', cancelReason: 'Trùng' });
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M23 số 12 — giờ công lấy đúng từ thẻ đã duyệt; số ngày không tai nạn (tai nạn không ngày nghỉ không đặt lại); tần suất đúng hệ số', async () => {
    const body = await call('get', accountant, `/du-an/${projectId}/an-toan/chi-so?tuNgay=2026-10-01&denNgay=2026-10-31`, undefined, 200);
    // (480+120+480) + 480 + 480 = 2040 phút = 34 giờ. Thẻ chờ duyệt, thẻ đã đính chính không tính; tháng 10 có thẻ nên bỏ 9999 giờ nhập tay.
    expect(body.gioCong).toMatchObject({ gio: 34, phut: 2040, phutTuThe: 2040, phutNhapTay: 0, thangNhapTay: [], thangBoQuaNhapTay: ['2026-10'] });
    // Tai nạn mất ngày công gần nhất 05/10 (giờ Việt Nam, dù là 16:30 UTC ngày 05); tai nạn 20/10 không ngày nghỉ, tai nạn 25/10 đã hủy.
    expect(body.ngayKhongTaiNan).toEqual({ soNgay: 26, tinhTu: '2026-10-05', coTaiNan: true });
    // 1 × 1.000.000 ÷ 34 giờ = 29411,7647… → 29411,76
    expect(body.tanSuat).toMatchObject({ giaTri: '29411.76', soTaiNanMatNgayCong: 1, heSo: 1_000_000, ghiChu: null });
    // Suýt xảy ra: 1 (quan sát camera chưa xác nhận không tính); sự cố theo loại không gồm bản đã hủy.
    expect(body.suytXayRa).toBe(1);
    expect(body.suCo.theoLoai).toEqual({ TAI_NAN_LAO_DONG: 2, SUYT_XAY_RA: 1 });
    expect(body.suCo.theoThang).toEqual([{ thang: '2026-10', theoLoai: { TAI_NAN_LAO_DONG: 2, SUYT_XAY_RA: 1 } }]);
    expect(body.congThuc.tanSuat).toContain('hệ số');
    expect(body.ghiChu).toContain('PL-69');
  });

  it('TC M23 số 10, 12 — chỉ số không làm lộ số ngày nghỉ, thương tích từng người (kể cả với người có quyền xem nhạy cảm)', async () => {
    for (const user of [accountant, officer]) {
      const text = JSON.stringify(await call('get', user, `/du-an/${projectId}/an-toan/chi-so?tuNgay=2026-10-01&denNgay=2026-10-31`, undefined, 200));
      expect(text).not.toContain('THUONG-TICH-GIA-LAP-M237');
      expect(text).not.toMatch(/daysOff|soNgayNghi|ngayNghi"/);
    }
    // Chỉ tiêu M18 cũng chỉ trả số đếm.
    const me = (await loadUserContext(t.prisma, accountant.id))!;
    const ctx: KpiContext = { prisma: t.prisma, scoped: t.prisma.forUser(me), me, projectId, from: d('2026-10-01'), to: d('2026-10-31') };
    const freq = await AUTO_KPI_BY_CODE.get('AT_TAN_SUAT')!.compute!(ctx);
    expect(freq.value).toBe(2_941_176n);
    expect(JSON.stringify(freq.records, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toMatch(/THUONG-TICH|daysOff/);
    expect(freq.records.map((r) => r.nhan)).toEqual(['Tai nạn lao động mất ngày công SC-0001']);
  });

  it('tỷ lệ họp, kiểm tra đúng hạn, tồn tại an toàn quá hạn', async () => {
    const body = await call('get', accountant, `/du-an/${projectId}/an-toan/chi-so?tuNgay=2026-10-01&denNgay=2026-10-05`, undefined, 200);
    // Ngày – tổ có thẻ: (01, A), (01, B), (02, B) → có họp đã ghi còn hiệu lực: (01, A) → 1/3 = 33,33%.
    expect(body.tyLeHop).toMatchObject({ soNgayToCoHop: 1, soNgayToCoThe: 3, phanVan: '3333', phanTram: '33.33' });
    expect(body.tyLeHop.chuaHop.map((c: { ngay: string }) => c.ngay)).toEqual(['2026-10-01', '2026-10-02']);
    // 5 lượt đến hạn, 1 đúng hạn.
    expect(body.kiemTraDungHan).toEqual({ phanVan: '2000', phanTram: '20.00', dungHan: 1, tong: 5 });
    // Tại 05/10: an toàn nghiêm trọng chưa sửa + môi trường sửa ngày 10/10 → 2 (1 nghiêm trọng).
    expect(body.tonTaiQuaHan).toEqual({ tong: 2, nghiemTrong: 1 });
    expect(body.ngayTinh).toBe('2026-10-05');
    // Tại hôm nay: tồn tại môi trường đã sửa → còn 1.
    const now = await call('get', accountant, `/du-an/${projectId}/an-toan/chi-so?tuNgay=2026-10-01`, undefined, 200);
    expect(now.tonTaiQuaHan).toEqual({ tong: 1, nghiemTrong: 1 });

    const me = (await loadUserContext(t.prisma, accountant.id))!;
    const ctx: KpiContext = { prisma: t.prisma, scoped: t.prisma.forUser(me), me, projectId, from: d('2026-10-01'), to: d('2026-10-05') };
    expect((await AUTO_KPI_BY_CODE.get('AT_TY_LE_HOP')!.compute!(ctx)).value).toBe(3333n);
    expect((await AUTO_KPI_BY_CODE.get('AT_KIEM_TRA_DUNG_HAN')!.compute!(ctx)).value).toBe(2000n);
    const tonTai = await AUTO_KPI_BY_CODE.get('AT_TON_TAI_QUA_HAN')!.compute!(ctx);
    expect(tonTai.value).toBe(2n);
    expect(tonTai.records).toHaveLength(2);
    expect((await AUTO_KPI_BY_CODE.get('AT_GIO_CONG')!.compute!(ctx)).value).toBe(34n);
    expect((await AUTO_KPI_BY_CODE.get('AT_NGAY_KHONG_TAI_NAN')!.compute!(ctx)).value).toBe(0n); // tai nạn ngày 05, tính tại 05
  });

  it('giờ công nhập tay theo tháng: chỉ người sửa tài liệu an toàn; tháng chưa có thẻ thì dùng; xóa được', async () => {
    await call('put', accountant, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-11`, { soGio: 100 }, 403);
    await call('put', officer, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-11`, { soGio: -1 }, 400);
    await call('put', officer, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-13`, { soGio: 1 }, 400);
    await call('put', officer, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-11`, { soGio: 100, ghiChu: 'Số liệu giả lập' }, 200);
    await call('put', officer, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-11`, { soGio: 166 }, 200);
    const list = await call('get', accountant, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay`, undefined, 200);
    expect(list.map((r: { thang: string; soGio: number; boQuaVi: string | null }) => [r.thang, r.soGio, r.boQuaVi !== null])).toEqual([['2026-11', 166, false], ['2026-10', 9999, true]]);
    const body = await call('get', accountant, `/du-an/${projectId}/an-toan/chi-so?tuNgay=2026-10-01&denNgay=2026-11-30`, undefined, 200);
    expect(body.gioCong).toMatchObject({ gio: 34 + 166, phutNhapTay: 166 * 60, thangNhapTay: ['2026-11'], thangBoQuaNhapTay: ['2026-10'] });
    // 1 tai nạn × 1.000.000 ÷ 200 giờ = 5000,00
    expect(body.tanSuat.giaTri).toBe('5000.00');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'SafetyManhourEntry', projectId } })).toBe(2);
    await call('delete', officer, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-11`, undefined, 200);
    await call('delete', officer, `/du-an/${projectId}/an-toan/gio-cong-nhap-tay/2026-11`, undefined, 404);
  });

  it('dự án chưa có số liệu: không chia cho 0, chưa biết ngày bắt đầu thì để trống; phạm vi và quyền', async () => {
    const body = await call('get', officer, `/du-an/${emptyProjectId}/an-toan/chi-so?tuNgay=2026-10-01&denNgay=2026-10-31`, undefined, 200);
    expect(body.gioCong.gio).toBe(0);
    expect(body.tanSuat.giaTri).toBeNull();
    expect(body.tanSuat.ghiChu).toContain('Chưa có giờ công');
    expect(body.ngayKhongTaiNan).toEqual({ soNgay: null, tinhTu: null, coTaiNan: false });
    expect(body.tyLeHop.phanVan).toBeNull();
    expect(body.kiemTraDungHan.phanVan).toBeNull();
    // Người dự án khác: 404. Sai kỳ: 400.
    await call('get', outsider, `/du-an/${projectId}/an-toan/chi-so`, undefined, 404);
    await call('get', accountant, `/du-an/${projectId}/an-toan/chi-so?tuNgay=2026-11-01&denNgay=2026-10-01`, undefined, 400);
  });

  it('xuất Excel theo kỳ: mỗi tháng một dòng và dòng cả kỳ, có ghi chú chỉ số nội bộ, không có chi tiết nhạy cảm; có vết', async () => {
    const res = await api(t.app, accountant).get(`/du-an/${projectId}/an-toan/chi-so/xuat-excel?kieu=SAU_THANG&nam=2026&nua=2`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    const texts: string[] = [];
    ws.eachRow((row) => texts.push((row.values as unknown[]).slice(1).map((v) => (v === null || v === undefined ? '' : String(v))).join('|')));
    const all = texts.join('\n');
    expect(all).toContain('6 tháng cuối năm 2026');
    expect(all).toContain('PL-69');
    expect(all).not.toContain('THUONG-TICH-GIA-LAP-M237');
    const october = texts.find((r) => r.startsWith('10/2026'));
    expect(october).toBeDefined();
    expect(october).toContain('34.00'); // giờ công
    expect(october).toContain('29411.76'); // tần suất
    expect(texts.some((r) => r.startsWith('Cả kỳ'))).toBe(true);
    expect(texts.filter((r) => /^\d{2}\/2026/.test(r))).toHaveLength(6);
    expect(await t.prisma.auditLog.count({ where: { action: 'XUAT_EXCEL_CHI_SO_AN_TOAN', projectId } })).toBe(1);
    await call('get', accountant, `/du-an/${projectId}/an-toan/chi-so/xuat-excel?kieu=QUY&nam=2026`, undefined, 400);
    await call('get', outsider, `/du-an/${projectId}/an-toan/chi-so/xuat-excel?kieu=NAM&nam=2026`, undefined, 404);
  });

  it('docs/56 mục 3.7, 10 — người phụ trách an toàn nhận nhắc KIEM_DINH của dự án mình phụ trách, kể cả khi không có vai trò ở dự án', async () => {
    const at = new Date();
    const vnDay = d(new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10));
    const plus = (n: number) => new Date(vnDay.getTime() + n * 86_400_000);
    const keeper = await createUser(t.prisma, []); // không có vai trò ở dự án nào
    const center = new ReminderCenterService(t.prisma);
    const eq = await t.prisma.equipment.create({ data: { projectId, code: uniq('TB'), name: 'Vận thăng giả lập' } });
    const insp = await t.prisma.equipmentInspection.create({ data: { projectId, equipmentId: eq.id, inspectionType: 'Định kỳ', certificateNumber: uniq('KD'), inspectorName: 'Đơn vị kiểm định giả lập', inspectedDate: plus(-300), expiryDate: plus(5) } });
    const kinds = async (userId: string) => (await center.board((await loadUserContext(t.prisma, userId))!, at, projectId, 'KIEM_DINH')).muc.map((m) => m.id);
    expect(await kinds(keeper.id)).toEqual([]);
    // Người phụ trách an toàn đã hết hiệu lực: không nhận.
    const kp = await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Người phụ trách an toàn giả lập', role: 'PHU_TRACH_AN_TOAN', userId: keeper.id, fromDate: plus(-100), toDate: plus(-1) } });
    expect(await kinds(keeper.id)).toEqual([]);
    await t.prisma.keyPersonnel.update({ where: { id: kp.id }, data: { toDate: null } });
    expect(await kinds(keeper.id)).toEqual([insp.id]);
    // Người có vai trò ở dự án vẫn nhận đúng một dòng (không trùng).
    expect((await kinds(officer.id)).filter((id) => id === insp.id)).toHaveLength(1);
  });
});

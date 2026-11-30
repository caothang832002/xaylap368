// M12-13 (docs/58 mục A.3, A.4.5, A.5; kiểm thử bắt buộc A.7 số 7, 8; docs/54 mục 4.1):
// Kế hoạch kỳ (tháng, tuần) — hàm chia theo ngày làm việc dùng chung với M21, sinh từ tiến độ, sinh tuần từ tháng,
// nhận thầu và giao thầu (che đơn giá theo XEM_DON_GIA_GIAO_THAU), giao lại tạo phiên bản mới giữ bản cũ,
// so thực hiện (nhật ký đã xác nhận hoặc kỳ thầu phụ đã duyệt nội bộ), tự đóng sau 7 ngày, xuất Excel và nhật ký truy cập,
// nối khối "Kế hoạch tuần này" trên trang Hôm nay (M26-1).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueToken } from '../../app/server/src/auth/token.js';
import { readWorkbook } from '../../app/server/src/boq/excel.js';
import { today } from '../../app/server/src/contracts/versioning.js';
import { formatQuantity, parseQuantity } from '../../app/server/src/money/money.js';
import {
  achievementPercentBp, addDays, adjustForPriorActual, isExactMonthRange, isExactWeekRange,
  monthsCovering, parseMonthText, shouldAutoClose, splitQuantityByMonths, splitQuantityByWeeks,
  splitQuantityByWorkdays, weeksCovering,
} from '../../app/server/src/schedule/period-plan-calc.js';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG, scheduleConfigOf } from '../../app/server/src/schedule/schedule-calc.js';
import { currentWeek } from '../../app/server/src/today/task-item.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const qty = (text: string) => parseQuantity(text)!;

describe('M12-13: hàm thuần của kế hoạch kỳ và hàm chia theo ngày làm việc dùng chung với M21', () => {
  const calendar = calendarOf(DEFAULT_SCHEDULE_CONFIG);

  it('A.7 số 7: chia khối lượng theo ngày làm việc (dùng chung M12/M21) — phần lẻ dồn kỳ cuối, tổng các tháng bằng đúng khối lượng kế hoạch', () => {
    // Công việc từ 20/10/2026 đến 10/12/2026, nghỉ Chủ nhật và thêm ngày lễ giả lập 02/11/2026.
    const cal = calendarOf(DEFAULT_SCHEDULE_CONFIG, ['2026-11-02']);
    const task = { plannedStart: day('2026-10-20'), plannedEnd: day('2026-12-10'), plannedQuantity: qty('100') };

    // Gọi kiểu M21 (chia một lượt ra mọi tháng của công việc)
    const m21Months = splitQuantityByMonths(cal, task);
    expect(m21Months).toHaveLength(3);

    // Gọi kiểu M12-13 (gọi từng tháng riêng qua splitQuantityByWorkdays) — kết quả PHẢI khớp từng dòng
    const m12Months = monthsCovering(task.plannedStart, task.plannedEnd).map((m) =>
      splitQuantityByWorkdays(task, { ...m, kind: 'THANG' }, cal),
    );

    expect(m12Months.map((s) => s.quantity)).toEqual(m21Months.map((s) => s.quantity));
    // Tổng các tháng bằng đúng 100,0000
    const sum = m12Months.reduce((acc, s) => acc + s.quantity, 0n);
    expect(sum).toBe(qty('100'));
    // Tháng 10 và 11 làm tròn xuống, tháng 12 (kỳ cuối) nhận phần lẻ nên lớn hơn phần cắt xuống của nó
    expect(m12Months[0].isLastPeriod).toBe(false);
    expect(m12Months[1].isLastPeriod).toBe(false);
    expect(m12Months[2].isLastPeriod).toBe(true);
    expect(m12Months[1].scheduledBefore).toBe(m12Months[0].quantity);
    expect(m12Months[2].scheduledBefore).toBe(m12Months[0].quantity + m12Months[1].quantity);
  });

  it('A.7 số 7: chia 100 thành 3 phần bằng nhau theo ngày làm việc → 33,3333 + 33,3333 + 33,3334 = 100,0000 (phần lẻ 0,0001 vào kỳ cuối)', () => {
    // 3 tuần trọn vẹn (thứ Hai .. Chủ nhật), mỗi tuần 6 ngày làm việc → 18 ngày làm việc
    const task = { plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-22'), plannedQuantity: qty('100') };
    const weeks = splitQuantityByWeeks(calendar, task);
    expect(weeks.map((w) => formatQuantity(w.quantity))).toEqual(['33.3333', '33.3333', '33.3334']);
    expect(weeks.reduce((s, w) => s + w.quantity, 0n)).toBe(qty('100'));
  });

  it('A.7 số 7: kế hoạch tuần sinh từ kế hoạch tháng cộng lại bằng đúng tháng (kể cả tuần cắt ranh giới đầu/cuối tháng)', () => {
    const month = parseMonthText('2026-11')!; // 01/11/2026 (CN) .. 30/11/2026 (T2)
    const monthTask = { plannedStart: month.from, plannedEnd: month.to, plannedQuantity: qty('250.5') };
    const weeks = weeksCovering(month.from, month.to);
    expect(weeks.length).toBeGreaterThanOrEqual(5);
    const shares = weeks.map((w) => splitQuantityByWorkdays(monthTask, { ...w, kind: 'TUAN' }, calendar));
    // Tuần 26/10..01/11 chỉ giao tháng 11 đúng Chủ nhật 01/11 → 0 ngày làm việc → 0
    expect(shares[0].quantity).toBe(0n);
    // Tuần cuối 30/11..06/12 có 1 ngày làm việc trong tháng 11 và nhận phần lẻ
    expect(shares.at(-1)!.isLastPeriod).toBe(true);
    expect(shares.reduce((s, x) => s + x.quantity, 0n)).toBe(qty('250.5'));
  });

  it('công việc 1 ngày rơi vào Chủ nhật (0 ngày làm việc): toàn bộ khối lượng vào kỳ cuối giao với công việc', () => {
    const sunday = day('2026-11-01');
    const task = { plannedStart: sunday, plannedEnd: sunday, plannedQuantity: qty('12') };
    const res = splitQuantityByWorkdays(task, { ...parseMonthText('2026-11')!, kind: 'THANG' }, calendar);
    expect(res.quantity).toBe(qty('12'));
  });

  it('trừ khối lượng đã thực hiện trước kỳ: min(phần theo lịch + phần chậm trước đó, khối lượng còn lại)', () => {
    // Theo lịch trước kỳ 50, kỳ này 30, tổng 100.
    // Chậm: mới làm 40 → phần chậm 10, còn lại 60 → min(30 + 10, 60) = 40
    expect(adjustForPriorActual(qty('30'), qty('50'), qty('100'), qty('40')).planned).toBe(qty('40'));
    // Vượt tiến độ: đã làm 85 → phần chậm 0, còn lại 15 → min(30 + 0, 15) = 15
    expect(adjustForPriorActual(qty('30'), qty('50'), qty('100'), qty('85')).planned).toBe(qty('15'));
    // Đã xong hết: đã làm 105 → còn lại 0 → 0
    expect(adjustForPriorActual(qty('30'), qty('50'), qty('100'), qty('105')).planned).toBe(0n);
  });

  it('A.7 số 8 (phần tính): % đạt làm tròn MỘT lần (HALF_UP), cho phép vượt 100%, kế hoạch 0 trả null', () => {
    expect(achievementPercentBp(qty('10'), qty('30'))).toBe(3333); // 33,333...% → 3333
    expect(achievementPercentBp(qty('20'), qty('30'))).toBe(6667); // 66,666...% → 6667
    expect(achievementPercentBp(qty('120'), qty('100'))).toBe(12000); // 120%
    expect(achievementPercentBp(0n, qty('100'))).toBe(0);
    expect(achievementPercentBp(qty('10'), 0n)).toBeNull();
  });

  it('kiểm tra biên kỳ tháng, kỳ tuần, tự đóng sau N ngày và cấu hình keHoachKy trong tienDo', () => {
    expect(isExactMonthRange(day('2026-02-01'), day('2026-02-28'))).toBe(true);
    expect(isExactMonthRange(day('2026-02-01'), day('2026-02-27'))).toBe(false);
    expect(isExactWeekRange(day('2026-11-02'), day('2026-11-08'))).toBe(true);
    expect(isExactWeekRange(day('2026-11-03'), day('2026-11-09'))).toBe(false);
    expect(shouldAutoClose(day('2026-10-31'), day('2026-11-06'), 7)).toBe(false);
    expect(shouldAutoClose(day('2026-10-31'), day('2026-11-07'), 7)).toBe(true);
    expect(scheduleConfigOf(null).keHoachKy).toEqual({ thuocDoNhanThau: 'NHAT_KY', thuocDoGiaoThau: 'KY_THAU_PHU_DA_DUYET', tuDongSauNgay: 7 });
    expect(scheduleConfigOf({ keHoachKy: { thuocDoGiaoThau: 'NHAT_KY', tuDongSauNgay: 10 } }).keHoachKy).toEqual({
      thuocDoNhanThau: 'NHAT_KY', thuocDoGiaoThau: 'NHAT_KY', tuDongSauNgay: 10,
    });
    expect(scheduleConfigOf({ keHoachKy: { thuocDoGiaoThau: 'SAI' } }).keHoachKy).toEqual(DEFAULT_SCHEDULE_CONFIG.keHoachKy);
  });
});

interface PlanLineView {
  id: string;
  taskKey: string | null;
  dongBoqKey: string | null;
  maDong: string | null;
  noiDung: string;
  hangMucId: string | null;
  toDoiId: string | null;
  ngoaiTienDo: boolean;
  khoiLuongKeHoach: string;
  khoiLuongThucHien: string | null;
  chenhLechKhoiLuong: string | null;
  tyLeDatPhanVan: number | null;
  donGia: string | null;
  thanhTienKeHoach: string | null;
  thanhTienThucHien: string | null;
  dangBiLenhDung: boolean;
}

interface PlanDetailView {
  id: string;
  hopDongId: string;
  chieuHopDong: 'NHAN_THAU' | 'GIAO_THAU';
  loai: 'THANG' | 'TUAN';
  tuNgay: string;
  denNgay: string;
  phienBan: number;
  trangThai: 'NHAP' | 'DA_GIAO' | 'DA_DONG';
  thuocDoThucHien: string;
  tuDongDong: boolean;
  thayTheBoiId: string | null;
  duLieuChotTuSnapshot: boolean;
  daCheDonGia: boolean;
  dong: PlanLineView[];
  tongHop: {
    soDong: number;
    soDongDat: number;
    soDongNgoaiTienDo: number;
    tongThanhTienKeHoach: string | null;
    tongThanhTienThucHien: string | null;
    tyLeDatGiaTriPhanVan: number | null;
    theoDonVi: { donVi: string; keHoach: string; thucHien: string; tyLeDatPhanVan: number | null }[];
  };
  theoHangMuc: { hangMucId: string | null; tenHangMuc: string; soDong: number; tongThanhTienKeHoach: string | null }[];
  theoDonViThucHien: { loai: string; toDoiId: string | null; hopDongGiaoThauId: string | null; ten: string; soDong: number; tongThanhTienKeHoach: string | null }[];
  canhBao: string[];
  cacPhienBan: { id: string; phienBan: number; trangThai: string; thayTheBoiId: string | null }[];
}

describe.skipIf(!hasDatabase)('M12-13: kế hoạch kỳ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let contractOfficer: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let externalUser: TestUser;

  let mainContract: ContractFixture;
  let subContract: ContractFixture;
  let mainBoqLine1Key: string;
  let mainBoqLine2Key: string;
  let subBoqLineKey: string;
  let wbs1Id: string;
  let wbs2Id: string;
  let crewId: string;
  let scheduleId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M12-13 (kế hoạch kỳ)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M12-13');

    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    contractOfficer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    const ext = await t.prisma.user.create({
      data: {
        username: uniq('ngoai_khk'),
        fullName: 'Tư vấn giám sát giả lập',
        passwordHash: 'khong-dung',
        external: true,
        roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId }] },
      },
    });
    externalUser = { id: ext.id, token: issueToken(ext.id) };

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M12-13', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M12-13', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M12-13', ['THAU_PHU']);

    wbs1Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Mố cầu M1', sortOrder: 1 } })).id;
    wbs2Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-2', name: 'Đường dẫn đầu cầu', sortOrder: 2 } })).id;
    crewId = (await t.prisma.crew.create({ data: { code: uniq('TO_KHK'), name: 'Tổ bê tông 1 (giả lập)', kind: 'CUA_368', costMode: 'THEO_CONG' } })).id;

    mainContract = await createContractViaApi(t.app, contractOfficer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-KHK'), ngayKy: '2026-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu và đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const b1 = (await api(t.app, contractOfficer).post(`/phien-ban/${mainContract.versions[0].id}/boq`, {
      phanId: mainContract.parts[0].id, maHieu: 'BT-01', noiDung: 'Bê tông thân mố M300', donVi: 'm3', khoiLuong: '100', donGia: '2500000', hangMucId: wbs1Id,
    }).expect(201)).body as { lineKey: string };
    const b2 = (await api(t.app, contractOfficer).post(`/phien-ban/${mainContract.versions[0].id}/boq`, {
      phanId: mainContract.parts[0].id, maHieu: 'DD-01', noiDung: 'Đắp đất nền đường K98', donVi: 'm3', khoiLuong: '500', donGia: '180000', hangMucId: wbs2Id,
    }).expect(201)).body as { lineKey: string };
    mainBoqLine1Key = b1.lineKey;
    mainBoqLine2Key = b2.lineKey;
    await activateVersion(t.prisma, mainContract.versions[0].id, '2026-01-01');

    subContract = await createContractViaApi(t.app, contractOfficer, projectId, {
      chieu: 'GIAO_THAU', so: uniq('HDTP-KHK'), ngayKy: '2026-01-10', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '1200000000', hopDongChaId: mainContract.id,
      phan: [{ ma: 'P1', ten: 'Khoan cọc nhồi', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const sb = (await api(t.app, contractOfficer).post(`/phien-ban/${subContract.versions[0].id}/boq`, {
      phanId: subContract.parts[0].id, maHieu: 'CKN-01', noiDung: 'Cọc khoan nhồi D1000', donVi: 'm', khoiLuong: '200', donGia: '4200000', hangMucId: wbs1Id,
    }).expect(201)).body as { lineKey: string };
    subBoqLineKey = sb.lineKey;
    await activateVersion(t.prisma, subContract.versions[0].id, '2026-01-10');

    // Bản tiến độ đang dùng gắn hợp đồng nhận thầu: công việc trải qua 3 tháng 10–12/2027 (chọn năm 2027 để không bị tự đóng khi kiểm).
    const createdSchedule = (await api(t.app, chief).post(`/du-an/${projectId}/tien-do`, { ten: 'Tiến độ tổng M12-13', hopDongId: mainContract.id }).expect(201)).body as { id: string };
    scheduleId = createdSchedule.id;
    const t1 = (await api(t.app, chief).post(`/tien-do/${scheduleId}/cong-viec`, {
      ten: 'Đổ bê tông thân mố M1', batDau: '2027-10-20', ketThuc: '2027-12-10', hangMucId: wbs1Id,
    }).expect(201)).body as { id: string };
    await api(t.app, chief).put(`/cong-viec-tien-do/${t1.id}/khoi-luong`, {
      dong: [{ dongBoqKey: mainBoqLine1Key, khoiLuong: '100' }],
    }).expect(200);
    await api(t.app, director).post(`/tien-do/${scheduleId}/dat-dang-dung`).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('A.7 số 7: sinh kế hoạch tháng từ tiến độ bằng hàm chia dùng chung với M21; tổng các tháng = khối lượng kế hoạch; tuần sinh từ tháng cộng lại = tháng', async () => {
    // Thêm 1 ngày nghỉ riêng của dự án để chứng minh dùng lịch của dự án.
    await api(t.app, director).put(`/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: ['2027-11-04'] }).expect(200);
    const cal = calendarOf(DEFAULT_SCHEDULE_CONFIG, ['2027-11-04']);
    const taskSpec = { plannedStart: day('2027-10-20'), plannedEnd: day('2027-12-10'), plannedQuantity: qty('100') };
    const expectedM21 = splitQuantityByMonths(cal, taskSpec);

    const months = ['2027-10', '2027-11', '2027-12'];
    const generated: PlanDetailView[] = [];
    for (const thang of months) {
      const res = await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky/sinh-tu-tien-do`, {
        hopDongId: mainContract.id, loai: 'THANG', thang, truDaThucHienTruocKy: false,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      generated.push(res.body as PlanDetailView);
    }

    // Khớp từng tháng với hàm M21 và tổng bằng đúng 100,0000
    generated.forEach((plan, i) => {
      expect(plan.dong).toHaveLength(1);
      expect(plan.dong[0].khoiLuongKeHoach).toBe(formatQuantity(expectedM21[i].quantity));
    });
    const sumMonths = generated.reduce((sum, p) => sum + qty(p.dong[0].khoiLuongKeHoach), 0n);
    expect(sumMonths).toBe(qty('100'));

    // Giao kế hoạch tháng 11/2027, rồi sinh kế hoạch tuần cho MỌI tuần giao tháng 11
    const novPlan = generated[1];
    // Chưa giao thì chưa sinh tuần được
    await api(t.app, chief).post(`/ke-hoach-ky/${novPlan.id}/sinh-tuan`, { tuNgay: '2027-11-01' }).expect(409);
    const issuedNov = (await api(t.app, chief).post(`/ke-hoach-ky/${novPlan.id}/giao`).expect(200)).body as PlanDetailView;
    expect(issuedNov.trangThai).toBe('DA_GIAO');

    const novRange = parseMonthText('2027-11')!;
    const weeksInNov = weeksCovering(novRange.from, novRange.to);
    let sumWeeks = 0n;
    for (const w of weeksInNov) {
      const wRes = await api(t.app, chief).post(`/ke-hoach-ky/${novPlan.id}/sinh-tuan`, { tuNgay: iso(w.from), denNgay: iso(w.to) });
      expect(wRes.status, JSON.stringify(wRes.body)).toBe(201);
      const wBody = wRes.body as PlanDetailView;
      for (const line of wBody.dong) sumWeeks += qty(line.khoiLuongKeHoach);
    }
    expect(sumWeeks).toBe(qty(novPlan.dong[0].khoiLuongKeHoach));
  });

  it('sinh từ tiến độ có trừ thực hiện trước kỳ (mặc định true): cộng phần chậm trước đó và không vượt khối lượng còn lại', async () => {
    // Tạo nhật ký đã xác nhận trong tháng 10/2027 làm được 10 m³ (ít hơn kế hoạch tháng 10 ~24 m³ → chậm)
    await t.prisma.siteDiary.create({
      data: {
        projectId, contractId: mainContract.id, date: day('2027-10-25'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk_trc'), round: 1,
        workLines: { create: [{ projectId, boqLineKey: mainBoqLine1Key, wbsNodeId: wbs1Id, description: 'Bê tông thân mố', quantity: '10.0000', sortOrder: 0 }] },
      },
    });
    const res = await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky/sinh-tu-tien-do`, {
      hopDongId: mainContract.id, loai: 'THANG', thang: '2027-11',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = res.body as PlanDetailView;
    const cal = calendarOf(DEFAULT_SCHEDULE_CONFIG, ['2027-11-04']);
    const splitNov = splitQuantityByWorkdays(
      { plannedStart: day('2027-10-20'), plannedEnd: day('2027-12-10'), plannedQuantity: qty('100') },
      { ...parseMonthText('2027-11')!, kind: 'THANG' },
      cal,
    );
    // Phải lớn hơn phần theo lịch thuần túy vì cộng phần chậm của tháng 10
    const expected = adjustForPriorActual(splitNov.quantity, splitNov.scheduledBefore, qty('100'), qty('10')).planned;
    expect(body.dong[0].khoiLuongKeHoach).toBe(formatQuantity(expected));
    expect(qty(body.dong[0].khoiLuongKeHoach)).toBeGreaterThan(splitNov.quantity);
  });

  it('A.7 số 8: so thực hiện nhận thầu chỉ tính nhật ký đã xác nhận trong kỳ, % đạt làm tròn một lần; giao lại tạo phiên bản mới giữ nguyên bản cũ', async () => {
    // Kỳ tháng 06/2028 (không trùng dữ liệu bài trên)
    const v1 = (await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky`, {
      hopDongId: mainContract.id, loai: 'THANG', thang: '2028-06', ghiChu: 'Kế hoạch tháng 6 bản 1',
      dong: [
        { dongBoqKey: mainBoqLine1Key, hangMucId: wbs1Id, khoiLuongKeHoach: '30', toDoiId: crewId, nguoiPhuTrachId: engineer.id, ngoaiTienDo: false },
        { noiDung: 'Dọn dẹp mặt bằng ngoài tiến độ', donVi: 'm2', hangMucId: wbs2Id, khoiLuongKeHoach: '150', ngoaiTienDo: true },
      ],
    }).expect(201)).body as PlanDetailView;
    expect(v1.phienBan).toBe(1);
    expect(v1.tongHop.soDongNgoaiTienDo).toBe(1);

    // Giao bản 1
    const v1Issued = (await api(t.app, chief).post(`/ke-hoach-ky/${v1.id}/giao`).expect(200)).body as PlanDetailView;
    expect(v1Issued.trangThai).toBe('DA_GIAO');
    // Bản đã giao không sửa, không xóa được
    await api(t.app, chief).put(`/ke-hoach-ky/${v1.id}`, { ghiChu: 'Sửa lậu' }).expect(409);
    await api(t.app, chief).delete(`/ke-hoach-ky/${v1.id}`).expect(409);

    // Tạo 4 nhật ký:
    // 1) ĐÃ XÁC NHẬN trong tháng 6: 20 m³ → TÍNH
    await t.prisma.siteDiary.create({
      data: {
        projectId, contractId: mainContract.id, date: day('2028-06-10'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk1'), round: 1,
        workLines: { create: [{ projectId, boqLineKey: mainBoqLine1Key, wbsNodeId: wbs1Id, description: 'Đổ bê tông', quantity: '20.0000', sortOrder: 0 }] },
      },
    });
    // 2) NHÁP trong tháng 6: 5 m³ → KHÔNG tính
    await t.prisma.siteDiary.create({
      data: {
        projectId, contractId: mainContract.id, date: day('2028-06-12'), shift: 'CA_NGAY', authorId: engineer.id, status: 'NHAP', syncKey: uniq('nk2'), round: 1,
        workLines: { create: [{ projectId, boqLineKey: mainBoqLine1Key, wbsNodeId: wbs1Id, description: 'Nháp', quantity: '5.0000', sortOrder: 0 }] },
      },
    });
    // 3) TỪ CHỐI trong tháng 6: 7 m³ → KHÔNG tính
    await t.prisma.siteDiary.create({
      data: {
        projectId, contractId: mainContract.id, date: day('2028-06-15'), shift: 'CA_NGAY', authorId: engineer.id, status: 'TU_CHOI', syncKey: uniq('nk3'), round: 1,
        workLines: { create: [{ projectId, boqLineKey: mainBoqLine1Key, wbsNodeId: wbs1Id, description: 'Từ chối', quantity: '7.0000', sortOrder: 0 }] },
      },
    });
    // 4) ĐÃ XÁC NHẬN ngoài kỳ (tháng 7): 9 m³ → KHÔNG tính vào tháng 6
    await t.prisma.siteDiary.create({
      data: {
        projectId, contractId: mainContract.id, date: day('2028-07-02'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk4'), round: 1,
        workLines: { create: [{ projectId, boqLineKey: mainBoqLine1Key, wbsNodeId: wbs1Id, description: 'Tháng 7', quantity: '9.0000', sortOrder: 0 }] },
      },
    });

    const compared = (await api(t.app, chief).get(`/ke-hoach-ky/${v1.id}`).expect(200)).body as PlanDetailView;
    const boqRow = compared.dong.find((d) => d.dongBoqKey === mainBoqLine1Key)!;
    expect(boqRow.khoiLuongThucHien).toBe('20.0000');
    expect(boqRow.chenhLechKhoiLuong).toBe('-10.0000');
    expect(boqRow.tyLeDatPhanVan).toBe(6667); // 20 / 30 = 66,67% (làm tròn một lần HALF_UP)
    expect(boqRow.thanhTienKeHoach).toBe('75000000'); // 30 × 2.500.000
    expect(boqRow.thanhTienThucHien).toBe('50000000'); // 20 × 2.500.000
    // Dòng ngoài tiến độ không gắn BOQ → không so khối lượng
    const extraRow = compared.dong.find((d) => d.ngoaiTienDo)!;
    expect(extraRow.khoiLuongThucHien).toBeNull();
    expect(extraRow.tyLeDatPhanVan).toBeNull();
    // Tổng hợp theo hạng mục và theo tổ đội
    expect(compared.theoHangMuc.some((g) => g.hangMucId === wbs1Id && g.tongThanhTienKeHoach === '75000000')).toBe(true);
    expect(compared.theoDonViThucHien.some((g) => g.toDoiId === crewId && g.soDong === 1)).toBe(true);

    // Giao lại: tạo phiên bản 2, sửa khối lượng lên 40, bấm giao → bản 1 chuyển sang DA_DONG (giữ nguyên 30 m³), bản 2 là DA_GIAO duy nhất
    const v2Draft = (await api(t.app, chief).post(`/ke-hoach-ky/${v1.id}/phien-ban-moi`).expect(201)).body as PlanDetailView;
    expect(v2Draft.phienBan).toBe(2);
    expect(v2Draft.trangThai).toBe('NHAP');
    await api(t.app, chief).put(`/ke-hoach-ky/${v2Draft.id}`, {
      ghiChu: 'Điều chỉnh tăng khối lượng',
      dong: [{ dongBoqKey: mainBoqLine1Key, hangMucId: wbs1Id, khoiLuongKeHoach: '40', toDoiId: crewId, ngoaiTienDo: false }],
    }).expect(200);
    const v2Issued = (await api(t.app, director).post(`/ke-hoach-ky/${v2Draft.id}/giao`).expect(200)).body as PlanDetailView;
    expect(v2Issued.trangThai).toBe('DA_GIAO');
    expect(v2Issued.dong[0].khoiLuongKeHoach).toBe('40.0000');
    expect(v2Issued.dong[0].tyLeDatPhanVan).toBe(5000); // 20 / 40 = 50%

    const v1After = (await api(t.app, chief).get(`/ke-hoach-ky/${v1.id}`).expect(200)).body as PlanDetailView;
    expect(v1After.trangThai).toBe('DA_DONG');
    expect(v1After.thayTheBoiId).toBe(v2Issued.id);
    expect(v1After.duLieuChotTuSnapshot).toBe(true);
    expect(v1After.dong.find((d) => d.dongBoqKey === mainBoqLine1Key)!.khoiLuongKeHoach).toBe('30.0000');
  });

  it('A.7 số 8 & che đơn giá giao thầu: hợp đồng giao thầu so theo kỳ thầu phụ đã duyệt; chỉ huy trưởng bị che giá trên API, snapshot và Excel; Excel ghi nhật ký truy cập', async () => {
    const plan = (await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky`, {
      hopDongId: subContract.id, loai: 'THANG', thang: '2028-08',
      dong: [{ dongBoqKey: subBoqLineKey, hangMucId: wbs1Id, khoiLuongKeHoach: '50', hopDongGiaoThauId: subContract.id, ngoaiTienDo: false }],
    }).expect(201)).body as PlanDetailView;
    await api(t.app, chief).post(`/ke-hoach-ky/${plan.id}/giao`).expect(200);

    // Kỳ thanh toán thầu phụ:
    // 1) NHAP trong tháng 8 (15 m) → KHÔNG tính
    await t.prisma.paymentPeriod.create({
      data: {
        projectId, contractId: subContract.id, periodNo: 1, fromDate: day('2028-08-01'), toDate: day('2028-08-10'), status: 'NHAP',
        lines: { create: [{ projectId, contractId: subContract.id, partId: subContract.parts[0].id, boqLineKey: subBoqLineKey, basis: 'KHOI_LUONG', isSubcontract: true, unitPrice: 4200000n, quantity: '15.0000', amount: 63000000n }] },
      },
    });
    // 2) DA_DUYET trong tháng 8 (30 m) → TÍNH
    await t.prisma.paymentPeriod.create({
      data: {
        projectId, contractId: subContract.id, periodNo: 2, fromDate: day('2028-08-11'), toDate: day('2028-08-25'), status: 'DA_DUYET',
        lines: { create: [{ projectId, contractId: subContract.id, partId: subContract.parts[0].id, boqLineKey: subBoqLineKey, basis: 'KHOI_LUONG', isSubcontract: true, unitPrice: 4200000n, quantity: '30.0000', amount: 126000000n }] },
      },
    });
    // 3) DA_CHOT ở tháng 7 (10 m) → KHÔNG tính vào tháng 8
    await t.prisma.paymentPeriod.create({
      data: {
        projectId, contractId: subContract.id, periodNo: 3, fromDate: day('2028-07-01'), toDate: day('2028-07-31'), status: 'DA_CHOT',
        lines: { create: [{ projectId, contractId: subContract.id, partId: subContract.parts[0].id, boqLineKey: subBoqLineKey, basis: 'KHOI_LUONG', isSubcontract: true, unitPrice: 4200000n, quantity: '10.0000', amount: 42000000n }] },
      },
    });

    // Phòng hợp đồng (có XEM_DON_GIA_GIAO_THAU) thấy đủ đơn giá và thành tiền
    const officerView = (await api(t.app, contractOfficer).get(`/ke-hoach-ky/${plan.id}`).expect(200)).body as PlanDetailView;
    expect(officerView.thuocDoThucHien).toBe('KY_THAU_PHU_DA_DUYET');
    expect(officerView.daCheDonGia).toBe(false);
    expect(officerView.dong[0].khoiLuongThucHien).toBe('30.0000');
    expect(officerView.dong[0].tyLeDatPhanVan).toBe(6000); // 30 / 50 = 60%
    expect(officerView.dong[0].donGia).toBe('4200000');
    expect(officerView.dong[0].thanhTienKeHoach).toBe('210000000');
    expect(officerView.dong[0].thanhTienThucHien).toBe('126000000');

    // Chỉ huy trưởng (KHÔNG có XEM_DON_GIA_GIAO_THAU): thấy khối lượng, % đạt, nhưng mọi tiền đều null
    const chiefView = (await api(t.app, chief).get(`/ke-hoach-ky/${plan.id}`).expect(200)).body as PlanDetailView;
    expect(chiefView.daCheDonGia).toBe(true);
    expect(chiefView.dong[0].khoiLuongThucHien).toBe('30.0000');
    expect(chiefView.dong[0].tyLeDatPhanVan).toBe(6000);
    expect(chiefView.dong[0].donGia).toBeNull();
    expect(chiefView.dong[0].thanhTienKeHoach).toBeNull();
    expect(chiefView.tongHop.tongThanhTienKeHoach).toBeNull();

    // Đóng kỳ → đọc từ snapshot vẫn che tiền với chỉ huy trưởng và giữ đủ tiền với phòng hợp đồng
    await api(t.app, director).post(`/ke-hoach-ky/${plan.id}/dong`).expect(200);
    const chiefClosed = (await api(t.app, chief).get(`/ke-hoach-ky/${plan.id}`).expect(200)).body as PlanDetailView;
    expect(chiefClosed.duLieuChotTuSnapshot).toBe(true);
    expect(chiefClosed.dong[0].donGia).toBeNull();
    const officerClosed = (await api(t.app, contractOfficer).get(`/ke-hoach-ky/${plan.id}`).expect(200)).body as PlanDetailView;
    expect(officerClosed.dong[0].thanhTienThucHien).toBe('126000000');

    // Xuất Excel: chỉ huy trưởng bị che "(không có quyền xem)"; phòng hợp đồng thấy số tiền; cả hai đều ghi AccessLog XUAT_NHAY_CAM
    const downloadXlsx = async (u: TestUser) => (await api(t.app, u)
      .get(`/ke-hoach-ky/${plan.id}/xuat-excel`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200)).body as Buffer;

    const chiefSheets = await readWorkbook(await downloadXlsx(chief));
    const chiefText = JSON.stringify(chiefSheets);
    expect(chiefText).toContain('(không có quyền xem)');
    expect(chiefText).not.toContain('4200000');

    const officerSheets = await readWorkbook(await downloadXlsx(contractOfficer));
    const officerText = JSON.stringify(officerSheets);
    expect(officerText).toContain('210000000');
    expect(officerText).not.toContain('(không có quyền xem)');

    const logs = (await api(t.app, admin).get(`/nhat-ky-truy-cap?loai=XUAT_NHAY_CAM&duAnId=${projectId}`).expect(200)).body as {
      dong: { duongDan: string; nhom: string; nguoiDungId: string; chiTiet: { duocXemDonGiaGiaoThau?: boolean } }[];
    };
    const planExports = logs.dong.filter((d) => d.duongDan === `/api/ke-hoach-ky/${plan.id}/xuat-excel`);
    expect(planExports).toHaveLength(2);
    expect(planExports.find((d) => d.nguoiDungId === chief.id)?.chiTiet.duocXemDonGiaGiaoThau).toBe(false);
    expect(planExports.find((d) => d.nguoiDungId === contractOfficer.id)?.chiTiet.duocXemDonGiaGiaoThau).toBe(true);
  });

  it('cảnh báo vượt khối lượng còn lại của hợp đồng, cảnh báo lệnh dừng (PL-08), phân quyền, phạm vi và tài khoản ngoài', async () => {
    // Mở lệnh dừng ở hạng mục wbs2Id (PL-08)
    const stopOrder = await t.prisma.stopWorkOrder.create({
      data: { projectId, wbsNodeId: wbs2Id, reason: 'Mưa lớn kéo dài (giả lập)', issuedAt: day('2028-09-01'), status: 'DANG_DUNG' },
    });
    try {
      // Kế hoạch 600 m³ vượt khối lượng hợp đồng 500 m³ và gắn hạng mục bị lệnh dừng → vẫn lưu, có đủ hai cảnh báo
      const plan = (await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky`, {
        hopDongId: mainContract.id, loai: 'THANG', thang: '2028-09',
        dong: [{ dongBoqKey: mainBoqLine2Key, hangMucId: wbs2Id, khoiLuongKeHoach: '600', ngoaiTienDo: true }],
      }).expect(201)).body as PlanDetailView;
      expect(plan.dong[0].dangBiLenhDung).toBe(true);
      expect(plan.canhBao.some((w) => w.includes('vượt khối lượng còn lại'))).toBe(true);
      expect(plan.canhBao.some((w) => w.includes('lệnh dừng thi công'))).toBe(true);

      // Kỹ thuật hiện trường (không có TIEN_DO_SUA, không có TIEN_DO_DUYET) bị chặn lập và giao
      await api(t.app, engineer).post(`/du-an/${projectId}/ke-hoach-ky`, {
        hopDongId: mainContract.id, loai: 'THANG', thang: '2028-10',
      }).expect(403);
      await api(t.app, engineer).post(`/ke-hoach-ky/${plan.id}/giao`).expect(403);

      // Người ngoài dự án nhận 404; tài khoản ngoài nhận 403
      await api(t.app, outsider).get(`/ke-hoach-ky/${plan.id}`).expect(404);
      await api(t.app, externalUser).get(`/ke-hoach-ky/${plan.id}`).expect(403);
    } finally {
      await t.prisma.stopWorkOrder.delete({ where: { id: stopOrder.id } });
    }
  });

  it('tự đóng sau 7 ngày (chụp snapshot không đổi khi nhật ký đến muộn) và nối kế hoạch tuần đã giao vào trang Hôm nay (M26-1)', async () => {
    // 1) Kỳ quá khứ đã kết thúc hơn 7 ngày trước hôm nay → gọi tự đóng (và kiểm tra tự đóng chụp snapshot cố định)
    const pastMonth = (await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky`, {
      hopDongId: mainContract.id, loai: 'THANG', thang: '2025-01',
      dong: [{ dongBoqKey: mainBoqLine2Key, hangMucId: wbs2Id, khoiLuongKeHoach: '100', ngoaiTienDo: true }],
    }).expect(201)).body as PlanDetailView;
    await api(t.app, chief).post(`/ke-hoach-ky/${pastMonth.id}/giao`).expect(200);

    // Chạy đóng tự động cho dự án tại hôm nay
    const autoRes = (await api(t.app, director).post('/ke-hoach-ky/tu-dong-dong', { duAnId: projectId }).expect(200)).body as { daDong: number; ids: string[] };
    expect(autoRes.ids).toContain(pastMonth.id);
    const closedPast = (await api(t.app, chief).get(`/ke-hoach-ky/${pastMonth.id}`).expect(200)).body as PlanDetailView;
    expect(closedPast.trangThai).toBe('DA_DONG');
    expect(closedPast.tuDongDong).toBe(true);
    expect(closedPast.duLieuChotTuSnapshot).toBe(true);
    expect(closedPast.dong[0].khoiLuongThucHien).toBe('0.0000');

    // Ghi thêm nhật ký vào tháng 01/2025 SAU khi đã tự đóng → snapshot đã chốt không đổi
    await t.prisma.siteDiary.create({
      data: {
        projectId, contractId: mainContract.id, date: day('2025-01-15'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk_muon'), round: 1,
        workLines: { create: [{ projectId, boqLineKey: mainBoqLine2Key, wbsNodeId: wbs2Id, description: 'Bổ sung muộn', quantity: '25.0000', sortOrder: 0 }] },
      },
    });
    const stillFrozen = (await api(t.app, chief).get(`/ke-hoach-ky/${pastMonth.id}`).expect(200)).body as PlanDetailView;
    expect(stillFrozen.dong[0].khoiLuongThucHien).toBe('0.0000');

    // 1b) Kỳ quá khứ khác tự đóng ngay khi mở xem (GET /ke-hoach-ky/:id) mà không cần gọi tu-dong-dong
    const pastMonth2 = (await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky`, {
      hopDongId: mainContract.id, loai: 'THANG', thang: '2025-02',
      dong: [{ dongBoqKey: mainBoqLine2Key, hangMucId: wbs2Id, khoiLuongKeHoach: '50', ngoaiTienDo: true }],
    }).expect(201)).body as PlanDetailView;
    const issuedPast2 = (await api(t.app, chief).post(`/ke-hoach-ky/${pastMonth2.id}/giao`).expect(200)).body as PlanDetailView;
    expect(issuedPast2.trangThai).toBe('DA_GIAO');
    const autoClosedOnGet = (await api(t.app, chief).get(`/ke-hoach-ky/${pastMonth2.id}`).expect(200)).body as PlanDetailView;
    expect(autoClosedOnGet.trangThai).toBe('DA_DONG');
    expect(autoClosedOnGet.tuDongDong).toBe(true);
    expect(autoClosedOnGet.duLieuChotTuSnapshot).toBe(true);

    // 1c) Danh sách kế hoạch kỳ có lọc theo loại, chiMoiNhat và che đơn giá giao thầu
    const subListChief = (await api(t.app, chief).get(`/du-an/${projectId}/ke-hoach-ky?hopDongId=${subContract.id}&chiMoiNhat=true`).expect(200)).body as {
      tongThanhTienKeHoach: string | null; daCheDonGia: boolean;
    }[];
    expect(subListChief.length).toBeGreaterThanOrEqual(1);
    expect(subListChief.every((r) => r.daCheDonGia && r.tongThanhTienKeHoach === null)).toBe(true);

    // 2) Kế hoạch tuần hiện tại: khi NHAP chưa hiện trên /hom-nay; khi DA_GIAO hiện đúng ở khối keHoachTuan
    const week = currentWeek(today());
    const weekDraft = (await api(t.app, chief).post(`/du-an/${projectId}/ke-hoach-ky`, {
      hopDongId: mainContract.id, loai: 'TUAN', tuNgay: iso(week.from), denNgay: iso(week.to),
      dong: [{ dongBoqKey: mainBoqLine1Key, hangMucId: wbs1Id, khoiLuongKeHoach: '15', toDoiId: crewId, ngoaiTienDo: false }],
    }).expect(201)).body as PlanDetailView;

    const beforeIssue = (await api(t.app, chief).get('/hom-nay').expect(200)).body as {
      keHoachTuan: { coPhanHe: boolean; ghiChu: string | null; keHoach: { duAnId: string; hopDongId: string; tieuDe: string }[] };
    };
    expect(beforeIssue.keHoachTuan.coPhanHe).toBe(true);
    expect(beforeIssue.keHoachTuan.keHoach.some((k) => k.hopDongId === mainContract.id)).toBe(false);

    await api(t.app, chief).post(`/ke-hoach-ky/${weekDraft.id}/giao`).expect(200);
    const afterIssue = (await api(t.app, chief).get('/hom-nay').expect(200)).body as {
      keHoachTuan: { coPhanHe: boolean; keHoach: { duAnId: string; hopDongId: string; tieuDe: string }[] };
    };
    expect(afterIssue.keHoachTuan.keHoach.some((k) => k.duAnId === projectId && k.hopDongId === mainContract.id)).toBe(true);

    // Người ngoài dự án không thấy kế hoạch tuần của dự án này trên trang Hôm nay
    const outsiderToday = (await api(t.app, outsider).get('/hom-nay').expect(200)).body as {
      keHoachTuan: { keHoach: { duAnId: string }[] };
    };
    expect(outsiderToday.keHoachTuan.keHoach.some((k) => k.duAnId === projectId)).toBe(false);

    // Kiểm tra biên ngày tự đóng với tham số ngay: kỳ tuần kết thúc 6 ngày trước chưa đóng, 7 ngày trước thì đóng
    const recentWeekEnd = addDays(week.to, 7);
    const testSixDays = (await api(t.app, director).post('/ke-hoach-ky/tu-dong-dong', { duAnId: projectId, ngay: iso(addDays(week.to, 6)) }).expect(200)).body as { ids: string[] };
    expect(testSixDays.ids).not.toContain(weekDraft.id);
    const testSevenDays = (await api(t.app, director).post('/ke-hoach-ky/tu-dong-dong', { duAnId: projectId, ngay: iso(recentWeekEnd) }).expect(200)).body as { ids: string[] };
    expect(testSevenDays.ids).toContain(weekDraft.id);
  });
});

// M22-2 (docs/55 mục 3.1, 4.2, 4.4, 4.8): dự báo tiến độ và chi phí theo quy tắc, chụp hằng tuần, bản tin sáng.
// Kiểm thử M22 số 3 (dự báo tiến độ: năng suất 14 ngày làm việc chỉ tính nhật ký đã xác nhận, lịch làm việc M12, mốc hợp đồng theo
// ngày hiện hành M11, "không dự báo được") và số 4 (dự báo chi phí: số lớn hơn của M12 và đơn giá thực tế, ngưỡng vàng/đỏ, người không
// có CHI_PHI_XEM không nhận dự báo chi phí). Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG } from '../../app/server/src/schedule/schedule-calc.js';
import {
  chooseCostForecast, combineForecasts, costForecastLevel, forecastLeaf, judgeSchedule, lateWorkdays, mondayOf, recentProductivity, remainingAtUnitCost, windowStart,
} from '../../app/server/src/command/forecast.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (v: string) => new Date(`${v}T00:00:00.000Z`);
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const Q = (v: number) => BigInt(Math.round(v * 10_000));

describe('M22-2: dự báo — hàm thuần (kiểm thử M22 số 3, 4)', () => {
  const cal = calendarOf(DEFAULT_SCHEDULE_CONFIG, ['2026-11-10']); // thứ Hai–thứ Bảy, nghỉ 10/11

  it('M22 bài 3: khoảng 14 ngày làm việc gần nhất bỏ Chủ nhật và ngày nghỉ; năng suất = khối lượng ÷ số ngày có hoạt động', () => {
    // 21/11 (thứ Bảy) lùi 13 ngày làm việc: bỏ 15/11 (CN), 10/11 (nghỉ), 08/11 (CN) → 05/11.
    expect(iso(windowStart(cal, day('2026-11-21'), 14))).toBe('2026-11-05');
    // Ngày xem là Chủ nhật: khoảng gồm 14 ngày làm việc trước đó.
    expect(iso(windowStart(cal, day('2026-11-22'), 14))).toBe('2026-11-05');
    const p = recentProductivity(cal, [
      { date: day('2026-11-04'), quantity: Q(500) }, // ngoài khoảng
      { date: day('2026-11-06'), quantity: Q(30) },
      { date: day('2026-11-15'), quantity: Q(20) }, // Chủ nhật vẫn là ngày có hoạt động
      { date: day('2026-11-20'), quantity: Q(40) },
      { date: day('2026-11-20'), quantity: Q(10) },
    ], day('2026-11-21'), 14);
    expect(p).toEqual({ tuNgay: day('2026-11-05'), khoiLuong: Q(100), soNgayHoatDong: 3 });
  });

  it('M22 bài 3: ngày làm việc cần thêm làm tròn lên; ngày kết thúc dự báo dời theo lịch (bỏ Chủ nhật, ngày nghỉ); đủ khối lượng thì xong', () => {
    // Còn 301, năng suất 50/ngày → 7 ngày (làm tròn lên). Từ thứ Bảy 07/11: 9, 11 (bỏ 10), 12, 13, 14, 16 (bỏ 15), 17.
    const f = forecastLeaf(cal, { start: day('2026-11-02'), end: day('2026-11-12'), planned: Q(401), done: Q(100), entries: [{ date: day('2026-11-03'), quantity: Q(50) }, { date: day('2026-11-04'), quantity: Q(50) }] }, day('2026-11-07'), 14);
    expect(f).toMatchObject({ trangThai: 'DU_BAO', conLai: Q(301), soNgayCanThem: 7 });
    expect(iso(f.ngayDuBao)).toBe('2026-11-17');
    expect(forecastLeaf(cal, { start: day('2026-11-02'), end: day('2026-11-12'), planned: Q(100), done: Q(120), entries: [] }, day('2026-11-07'), 14)).toMatchObject({ trangThai: 'XONG', conLai: 0n });
    expect(forecastLeaf(cal, { start: day('2026-11-02'), end: day('2026-11-12'), planned: 0n, done: 0n, entries: [] }, day('2026-11-07'), 14).trangThai).toBe('KHONG_THEO_KHOI_LUONG');
    // Không có hoạt động trong khoảng mà còn khối lượng → không dự báo được.
    const none = forecastLeaf(cal, { start: day('2026-11-02'), end: day('2026-11-12'), planned: Q(400), done: Q(100), entries: [{ date: day('2026-10-01'), quantity: Q(100) }] }, day('2026-11-07'), 14);
    expect(none).toMatchObject({ trangThai: 'KHONG_DU_BAO', ngayDuBao: null });
  });

  it('M22 bài 3: mức — trễ ≥ 1 ngày làm việc vàng, trễ quá ngưỡng hoặc sau ngày hiện hành của mốc hợp đồng đỏ; không dự báo được thì vàng khi đã quá ngày bắt đầu', () => {
    const plan = { start: day('2026-11-02'), end: day('2026-11-12') };
    const at = day('2026-11-07');
    expect(lateWorkdays(cal, day('2026-11-12'), day('2026-11-17'))).toBe(4); // 13, 14, 16, 17
    expect(judgeSchedule(cal, { trangThai: 'DU_BAO', ngayDuBao: day('2026-11-12') }, plan, null, at, 10)).toEqual({ treNgayLamViec: 0, treMocHopDong: false, muc: null });
    expect(judgeSchedule(cal, { trangThai: 'DU_BAO', ngayDuBao: day('2026-11-17') }, plan, null, at, 10)).toMatchObject({ treNgayLamViec: 4, muc: 'VANG' });
    expect(judgeSchedule(cal, { trangThai: 'DU_BAO', ngayDuBao: day('2026-11-17') }, plan, null, at, 3)).toMatchObject({ muc: 'DO' }); // ngưỡng cấu hình
    expect(judgeSchedule(cal, { trangThai: 'DU_BAO', ngayDuBao: day('2026-11-17') }, plan, day('2026-11-16'), at, 10)).toMatchObject({ treMocHopDong: true, muc: 'DO' });
    expect(judgeSchedule(cal, { trangThai: 'DU_BAO', ngayDuBao: day('2026-11-17') }, plan, day('2026-11-17'), at, 10)).toMatchObject({ treMocHopDong: false, muc: 'VANG' });
    expect(judgeSchedule(cal, { trangThai: 'KHONG_DU_BAO', ngayDuBao: null }, plan, null, at, 10).muc).toBe('VANG');
    expect(judgeSchedule(cal, { trangThai: 'KHONG_DU_BAO', ngayDuBao: null }, plan, null, day('2026-11-01'), 10).muc).toBeNull();
    // Việc tóm tắt / mốc: ngày muộn nhất của các việc con; đếm việc con chưa dự báo được.
    expect(combineForecasts([{ trangThai: 'DU_BAO', ngayDuBao: day('2026-11-12') }, { trangThai: 'DU_BAO', ngayDuBao: day('2026-11-20') }, { trangThai: 'KHONG_DU_BAO', ngayDuBao: null }, { trangThai: 'KHONG_THEO_KHOI_LUONG', ngayDuBao: null }]))
      .toEqual({ trangThai: 'DU_BAO', ngayDuBao: day('2026-11-20'), soViecKhongDuBao: 1 });
    expect(combineForecasts([{ trangThai: 'XONG', ngayDuBao: null }]).trangThai).toBe('XONG');
    expect(iso(mondayOf(day('2026-11-07')))).toBe('2026-11-02');
    expect(iso(mondayOf(day('2026-11-02')))).toBe('2026-11-02');
  });

  it('M22 bài 4: phần còn lại × đơn giá thực tế cộng phân số rồi làm tròn MỘT lần mỗi ô; dòng thiếu khối lượng 30 ngày không tính', () => {
    // Mỗi dòng 1 × 100 ÷ 3 = 33,33…; làm tròn từng dòng sẽ ra 66, làm tròn một lần ra 67.
    const r = remainingAtUnitCost([
      { boqLineKey: 'a', remaining: Q(1), amount30: 100n, quantity30: Q(3) },
      { boqLineKey: 'b', remaining: Q(1), amount30: 100n, quantity30: Q(3) },
      { boqLineKey: 'c', remaining: Q(5), amount30: 999n, quantity30: 0n },
    ]);
    expect(r).toEqual({ amount: 67n, soDongThieu: 1 });
    expect(remainingAtUnitCost([{ boqLineKey: 'c', remaining: Q(5), amount30: 999n, quantity30: 0n }]).amount).toBeNull();
  });

  it('M22 bài 4: lấy số lớn hơn của hai dự báo; vượt đến 5% vàng, trên 5% đỏ; không vượt thì không có mức; bị che thì không chọn', () => {
    expect(chooseCostForecast(1_000n, 1_200n, false)).toBe(1_200n);
    expect(chooseCostForecast(1_300n, 1_200n, false)).toBe(1_300n);
    expect(chooseCostForecast(1_300n, null, false)).toBe(1_300n);
    expect(chooseCostForecast(null, 1_200n, true)).toBeNull();
    expect(costForecastLevel(1_000_000n, 1_000_000n, 500)).toEqual({ vuotPhanVan: 0, muc: null });
    expect(costForecastLevel(1_000_000n, 1_050_000n, 500)).toEqual({ vuotPhanVan: 500, muc: 'VANG' });
    expect(costForecastLevel(1_000_000n, 1_050_001n, 500)).toEqual({ vuotPhanVan: 500, muc: 'DO' });
    expect(costForecastLevel(1_000_000n, 1_200_000n, 2_500)).toMatchObject({ muc: 'VANG' }); // ngưỡng cấu hình
    expect(costForecastLevel(null, 1_200_000n, 500)).toEqual({ vuotPhanVan: null, muc: null });
  });
});

describe.skipIf(!hasDatabase)('M22-2: dự báo, chụp hằng tuần, bản tin sáng (PostgreSQL)', () => {
  let t: TestApp;
  let p1: string;
  let p2: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let editor: TestUser;
  let chief2: TestUser;
  let accountant2: TestUser;
  let staff: TestUser;
  let admin: TestUser;
  let contractId: string;
  let milestoneId: string;
  let taskA: string;
  let wbs2: string;
  const codes: Record<'NC' | 'MTC' | 'VL', string> = { NC: '', MTC: '', VL: '' };

  type TaskRow = { loai: string; doiTuongId: string; ten: string; trangThai: string; ngayDuBao: string | null; treNgayLamViec: number; treMocHopDong: boolean; muc: string | null; keHoachKetThuc: string | null; duKienM12: string | null; mocHopDong: { ngayHienHanh: string } | null; dauVao: Record<string, unknown>; ghiChu: string | null };
  type Cell = { khoanMucId: string; duToan: string | null; thucTe: string | null; duBaoM12: string | null; duBaoDonGia: string | null; duBaoChon: string | null; nguonChon: string | null; vuotPhanVan: number | null; muc: string | null; dauVao: { dong: { conLai: string; khoiLuong30Ngay: string; donGiaThucTe: string | null }[] } };
  type Forecast = { nhan: string; quyTac: { tienDo: string; chiPhi: string }; tongHop: Record<string, number | null>; duAn: { duAnId: string; tienDo: TaskRow[]; chiPhi: { o: Cell[] } | null; chiPhiKhongDuocXem: boolean }[] };
  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const put = async (user: TestUser, url: string, body: object, status = 200) => {
    const res = await api(t.app, user).put(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const forecast = async (user: TestUser, duAnId: string, ngay: string) => {
    const res = await api(t.app, user).get(`/dieu-hanh/du-bao?duAnId=${duAnId}&ngay=${ngay}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as Forecast;
  };
  const task = (f: Forecast) => f.duAn[0]!.tienDo.find((r) => r.doiTuongId === taskA)!;
  const milestone = (f: Forecast) => f.duAn[0]!.tienDo.find((r) => r.loai === 'MOC_HOP_DONG')!;
  const diary = (projectId: string, cId: string, date: string, status: 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN' | 'TU_CHOI', lines: { boqLineKey: string; quantity: string }[]) =>
    t.prisma.siteDiary.create({
      data: { projectId, contractId: cId, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('nk-m222'), workLines: { create: lines.map((l) => ({ projectId, boqLineKey: l.boqLineKey, quantity: l.quantity, description: 'Thi công (giả lập)' })) } },
    });

  beforeAll(async () => {
    t = await createTestApp();
    p1 = await createProject(t.prisma, 'Dự án dự báo tiến độ giả lập (M22-2)');
    p2 = await createProject(t.prisma, 'Dự án dự báo chi phí giả lập (M22-2)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p1 }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: p1 }, { role: 'GIAM_DOC_DU_AN', projectId: p2 }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p1 }, { role: 'KY_THUAT_HIEN_TRUONG', projectId: p2 }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: p1 }, { role: 'PHONG_HOP_DONG', projectId: p2 }]);
    chief2 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: p2 }]);
    accountant2 = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: p2 }]);
    staff = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: p1 }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M22-2)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập M22-2)', ['THANH_VIEN_LIEN_DANH'], true);

    // Dự án 1: một công việc theo khối lượng gắn mốc hợp đồng.
    const c1 = await createContractViaApi(t.app, editor, p1, {
      chieu: 'NHAN_THAU', so: 'HĐ-M222-01', ngayKy: '2026-09-20', ngayHieuLuc: '2026-10-01', thoiHanNgay: 120, benGiaoId: investor.id, benNhanId: self.id, giaTri: '4000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = c1.id;
    const lineA = (await api(t.app, editor).post(`/phien-ban/${c1.versions[0].id}/boq`, { phanId: c1.parts[0].id, maHieu: 'BT-M222', noiDung: 'Bê tông mố (giả lập)', donVi: 'm3', khoiLuong: '500', donGia: '2500000' }).expect(201)).body.lineKey as string;
    await activateViaApi(t.app, editor, director, c1.versions[0].id, { ngayHieuLuc: '2026-10-01' });
    milestoneId = (await post(editor, `/hop-dong/${contractId}/moc`, { ma: 'TG-M222', ten: 'Xong mố (giả lập)', loai: 'TRUNG_GIAN', ngayGoc: '2026-11-13' })).id;
    const scheduleId = (await post(chief, `/du-an/${p1}/tien-do`, { ten: 'Tiến độ dự báo (giả lập)', hopDongId: contractId })).id;
    taskA = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Bê tông mố', batDau: '2026-11-02', ketThuc: '2026-11-12', mocHopDongId: milestoneId })).id;
    await put(chief, `/cong-viec-tien-do/${taskA}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] });
    await t.prisma.schedule.update({ where: { id: scheduleId }, data: { status: 'DANG_DUNG' } });
    // Nhật ký: chỉ bản ĐÃ XÁC NHẬN được tính; 15/10 nằm ngoài 14 ngày làm việc gần nhất của ngày 07/11.
    await diary(p1, contractId, '2026-10-15', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '100' }]);
    await diary(p1, contractId, '2026-11-03', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '50' }]);
    await diary(p1, contractId, '2026-11-04', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '50' }]);
    await diary(p1, contractId, '2026-11-05', 'NHAP', [{ boqLineKey: lineA, quantity: '100' }]);
    await diary(p1, contractId, '2026-11-06', 'CHO_XAC_NHAN', [{ boqLineKey: lineA, quantity: '100' }]);
    await diary(p1, contractId, '2026-11-06', 'TU_CHOI', [{ boqLineKey: lineA, quantity: '100' }]);

    // Dự án 2: chi phí — dự toán, sổ chi phí, giá thành ngày.
    const c2 = await createContractViaApi(t.app, editor, p2, {
      chieu: 'NHAN_THAU', so: 'HĐ-M222-02', ngayKy: '2026-09-20', ngayHieuLuc: '2026-10-01', thoiHanNgay: 120, benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Phần đường', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    const line2 = (await api(t.app, editor).post(`/phien-ban/${c2.versions[0].id}/boq`, { phanId: c2.parts[0].id, maHieu: 'DD-M222', noiDung: 'Đắp nền (giả lập)', donVi: 'm3', khoiLuong: '100', donGia: '300000' }).expect(201)).body.lineKey as string;
    await activateViaApi(t.app, editor, director, c2.versions[0].id, { ngayHieuLuc: '2026-10-01' });
    wbs2 = (await t.prisma.wbsNode.create({ data: { projectId: p2, code: 'N1', name: 'Nền đường đoạn 1', kind: 'HANG_MUC' } })).id;
    for (const k of ['NC', 'MTC', 'VL'] as const) codes[k] = (await t.prisma.costCode.create({ data: { code: uniq(`${k}-M222`), name: `${k} (giả lập M22-2)` } })).id;
    await t.prisma.costBudget.create({
      data: {
        projectId: p2, version: 1, status: 'DA_DUYET', effectiveDate: day('2026-10-01'),
        lines: { create: [{ projectId: p2, wbsNodeId: wbs2, costCodeId: codes.NC, amount: 10_000_000n }, { projectId: p2, wbsNodeId: wbs2, costCodeId: codes.MTC, amount: 2_400_000n }, { projectId: p2, wbsNodeId: wbs2, costCodeId: codes.VL, amount: 5_000_000n }] },
      },
    });
    await t.prisma.costEntry.createMany({
      data: [
        { projectId: p2, entryDate: day('2026-11-20'), wbsNodeId: wbs2, costCodeId: codes.NC, amount: 6_000_000n, source: 'CHAM_CONG', boqLineKey: line2, description: 'Nhân công (giả lập)' },
        { projectId: p2, entryDate: day('2026-11-20'), wbsNodeId: wbs2, costCodeId: codes.MTC, amount: 1_000_000n, source: 'CA_MAY', boqLineKey: line2, description: 'Ca máy (giả lập)' },
        { projectId: p2, entryDate: day('2026-11-20'), wbsNodeId: wbs2, costCodeId: codes.VL, amount: 5_200_000n, source: 'NHAP_TAY', reference: 'GL-01', description: 'Vật liệu ghi tay (giả lập)' },
      ],
    });
    await t.prisma.dailyUnitCost.create({
      data: { projectId: p2, date: day('2026-11-20'), boqLineKey: line2, contractId: c2.id, wbsNodeId: wbs2, quantity: '40', standardQuantity: '40', laborMinutes: 4800, workdays: '10', machineMinutes: [], materials: [], laborAmount: 6_000_000n, machineAmount: 1_000_000n, materialAmount: 0n, flags: [], evaluation: {} },
    });
    await diary(p2, c2.id, '2026-11-20', 'DA_XAC_NHAN', [{ boqLineKey: line2, quantity: '40' }]);
  }, 180_000);

  afterAll(async () => {
    await t?.close();
  });

  it('M22 bài 3: năng suất 14 ngày làm việc chỉ tính nhật ký đã xác nhận; ngày dự báo theo lịch làm việc; trễ mốc hợp đồng thì đỏ; hiện đầu vào và nhãn tham khảo', async () => {
    const f = await forecast(chief, p1, '2026-11-07');
    expect(f.nhan).toBe('Dự báo tham khảo, tính theo quy tắc');
    expect(f.quyTac.tienDo).toContain('năng suất gần đây');
    // Kế hoạch 500, đã xác nhận 200 (cả bản 15/10), còn 300. Năng suất: 03/11 và 04/11 (bản nháp, chờ xác nhận, bị từ chối không tính;
    // 15/10 ngoài khoảng) = 100 ÷ 2 = 50/ngày → 6 ngày làm việc từ 07/11: 9…14 → 14/11.
    const a = task(f);
    expect(a).toMatchObject({ trangThai: 'DU_BAO', ngayDuBao: '2026-11-14', treNgayLamViec: 2, keHoachKetThuc: '2026-11-12', treMocHopDong: true, muc: 'DO', mocHopDong: { ngayHienHanh: '2026-11-13' } });
    expect(a.dauVao).toMatchObject({ keHoach: '500.0000', daXacNhan: '200.0000', conLai: '300.0000', khoiLuongGanDay: '100.0000', soNgayHoatDong: 2, nangSuatNgay: '50.0000', soNgayCanThem: 6 });
    expect(a.duKienM12).not.toBeNull(); // dự kiến tuyến tính của M12 hiện cạnh để so cách tính
    expect(milestone(f)).toMatchObject({ loai: 'MOC_HOP_DONG', doiTuongId: milestoneId, ngayDuBao: '2026-11-14', treMocHopDong: true, muc: 'DO' });
    expect(f.tongHop).toMatchObject({ mocNguyCoTre: 1, tienDoDo: 1 });
    // Chỉ huy trưởng không có CHI_PHI_XEM: không có dự báo chi phí.
    expect(f.duAn[0]!.chiPhi).toBeNull();
    expect(f.duAn[0]!.chiPhiKhongDuocXem).toBe(true);

    // Ngày nghỉ của dự án (10/11) đẩy ngày dự báo sang 16/11 (bỏ cả Chủ nhật 15/11).
    await put(director, `/du-an/${p1}/tien-do/ngay-nghi`, { ngayNghi: ['2026-11-10'] });
    expect(task(await forecast(chief, p1, '2026-11-07'))).toMatchObject({ ngayDuBao: '2026-11-16', treNgayLamViec: 3 });
    await put(director, `/du-an/${p1}/tien-do/ngay-nghi`, { ngayNghi: null });

    // Không có hoạt động trong 14 ngày làm việc gần nhất mà còn khối lượng: không dự báo được, vàng vì đã quá ngày bắt đầu.
    const late = task(await forecast(chief, p1, '2026-12-05'));
    expect(late).toMatchObject({ trangThai: 'KHONG_DU_BAO', ngayDuBao: null, muc: 'VANG' });
    expect(late.ghiChu).toContain('chưa có năng suất gần đây');
    // Người không có DIEU_HANH_XEM, người ngoài dự án.
    await api(t.app, staff).get(`/dieu-hanh/du-bao?duAnId=${p1}`).expect(403);
    await api(t.app, chief2).get(`/dieu-hanh/du-bao?duAnId=${p1}`).expect(404);
  });

  it('M22 bài 3: sau gia hạn mốc được chấp thuận, ngày hiện hành của mốc dời theo M11 và hết đỏ vì mốc (còn vàng vì trễ kế hoạch)', async () => {
    const ext = await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: 'Gia hạn mốc mố 3 ngày (giả lập)', nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: '2026-11-04', giaHan: [{ mocId: milestoneId, soNgay: 3 }], canCu: [] });
    await post(editor, `/thay-doi/${ext.id}/trinh-duyet`);
    await post(director, `/thay-doi/${ext.id}/duyet`);
    await post(editor, `/thay-doi/${ext.id}/gui`);
    await post(editor, `/thay-doi/${ext.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-11-06', soVanBan: 'QĐ-GH-M222' });
    const f = await forecast(chief, p1, '2026-11-07');
    expect(task(f)).toMatchObject({ ngayDuBao: '2026-11-14', treMocHopDong: false, muc: 'VANG', mocHopDong: { ngayHienHanh: '2026-11-16' } });
    expect(milestone(f)).toMatchObject({ treMocHopDong: false, muc: null });
    // Xem lại tại ngày trước quyết định gia hạn: mốc vẫn là ngày gốc (truy theo ngày như M11).
    expect(task(await forecast(chief, p1, '2026-11-05')).mocHopDong).toMatchObject({ ngayHienHanh: '2026-11-13' });
  });

  it('M22 bài 4: dự báo chi phí lấy số lớn hơn của M12 và đơn giá thực tế 30 ngày; ngưỡng vàng/đỏ; người không có CHI_PHI_XEM không nhận', async () => {
    const f = await forecast(accountant2, p2, '2026-11-25');
    expect(f.quyTac.chiPhi).toContain('số lớn hơn');
    const cells = f.duAn[0]!.chiPhi!.o;
    const nc = cells.find((c) => c.khoanMucId === codes.NC)!;
    // Nhân công: thực tế 6.000.000 cho 40 m3 → 150.000/m3; còn 60 m3 → 9.000.000; dự báo 15.000.000 > M12 6.000.000; vượt 50% → đỏ.
    expect(nc).toMatchObject({ duToan: '10000000', thucTe: '6000000', duBaoM12: '6000000', duBaoDonGia: '15000000', duBaoChon: '15000000', nguonChon: 'DON_GIA', vuotPhanVan: 5000, muc: 'DO' });
    expect(nc.dauVao.dong).toEqual([expect.objectContaining({ conLai: '60.0000', khoiLuong30Ngay: '40.0000', donGiaThucTe: '150000' })]);
    // Máy: 1.000.000 + 60 × 25.000 = 2.500.000 so dự toán 2.400.000 → vượt 4,17% → vàng.
    expect(cells.find((c) => c.khoanMucId === codes.MTC)).toMatchObject({ duBaoDonGia: '2500000', duBaoChon: '2500000', vuotPhanVan: 417, muc: 'VANG' });
    // Vật liệu ghi tay (không có giá thành ngày): chỉ có dự báo M12 = 5.200.000 → vượt 4% → vàng.
    expect(cells.find((c) => c.khoanMucId === codes.VL)).toMatchObject({ duBaoDonGia: null, duBaoChon: '5200000', nguonChon: 'M12', vuotPhanVan: 400, muc: 'VANG' });
    expect(f.tongHop).toMatchObject({ chiPhiDo: 1, chiPhiVang: 2 });
    // Ngoài 30 ngày không còn số liệu giá thành ngày → chỉ còn dự báo M12 (6.000.000 < dự toán) → không cảnh báo.
    const after = (await forecast(accountant2, p2, '2026-12-25')).duAn[0]!.chiPhi!.o.find((c) => c.khoanMucId === codes.NC)!;
    expect(after).toMatchObject({ duBaoDonGia: null, duBaoChon: '6000000', muc: null });

    // Chỉ huy trưởng (không có CHI_PHI_XEM): không có dự báo chi phí, không lộ số tiền.
    const blind = await forecast(chief2, p2, '2026-11-25');
    expect(blind.duAn[0]).toMatchObject({ chiPhi: null, chiPhiKhongDuocXem: true });
    expect(blind.tongHop).toMatchObject({ chiPhiDo: null, chiPhiVang: null });
    expect(JSON.stringify(blind)).not.toMatch(/6000000|15000000|10000000/);
    // Mở dự báo có số tiền thì ghi nhật ký truy cập.
    expect(await t.prisma.accessLog.count({ where: { userId: accountant2.id, path: 'dieu-hanh/du-bao' } })).toBeGreaterThan(0);
    expect(await t.prisma.accessLog.count({ where: { userId: chief2.id, path: 'dieu-hanh/du-bao' } })).toBe(0);
  });

  it('chụp dự báo hằng tuần: một bản mỗi thứ Hai, chụp lại thì ghi đè; xu hướng che dự báo chi phí với người không có CHI_PHI_XEM', async () => {
    await post(chief, '/dieu-hanh/du-bao/chup', { ngay: '2026-11-07', duAnId: p1 }, 403);
    expect(await post(admin, '/dieu-hanh/du-bao/chup', { ngay: '2026-10-31', duAnId: p1 })).toMatchObject({ ngayChup: '2026-10-26', soDuAn: 1 });
    expect(await post(admin, '/dieu-hanh/du-bao/chup', { ngay: '2026-11-07', duAnId: p1 })).toMatchObject({ ngayChup: '2026-11-02', soDuAn: 1 });
    expect(await post(admin, '/dieu-hanh/du-bao/chup', { ngay: '2026-11-07', duAnId: p1 })).toMatchObject({ ngayChup: '2026-11-02' });
    expect(await t.prisma.forecastSnapshot.count({ where: { projectId: p1, snapshotDate: day('2026-11-02') } })).toBe(2); // công việc + mốc, không nhân đôi
    await post(admin, '/dieu-hanh/du-bao/chup', { ngay: '2026-11-25', duAnId: p2 });
    const trend = (await api(t.app, chief).get(`/dieu-hanh/du-bao/xu-huong?duAnId=${p1}&ngay=2026-11-07`).expect(200)).body;
    const a = trend.chup.filter((r: { khoa: string }) => r.khoa === taskA);
    expect(a.map((r: { ngayChup: string; muc: string | null }) => [r.ngayChup, r.muc])).toEqual([['2026-10-26', null], ['2026-11-02', 'VANG']]);
    const blind = (await api(t.app, chief2).get(`/dieu-hanh/du-bao/xu-huong?duAnId=${p2}&ngay=2026-11-25`).expect(200)).body;
    expect(blind.chup.filter((r: { loai: string }) => r.loai === 'CHI_PHI')).toEqual([]);
    const seen = (await api(t.app, accountant2).get(`/dieu-hanh/du-bao/xu-huong?duAnId=${p2}&ngay=2026-11-25`).expect(200)).body;
    expect(seen.chup.find((r: { khoa: string }) => r.khoa === `${wbs2}:${codes.NC}`)).toMatchObject({ duBao: '15000000', muc: 'DO' });
  });

  it('bản tin sáng: chỉ người có DIEU_HANH_XEM bật nhận; một ngày một bản, gửi qua thông báo trong ứng dụng không trùng; số liệu hôm qua và dự báo đổi mức theo quyền', async () => {
    await put(staff, '/ban-tin-sang/cai-dat', { nhan: true }, 403);
    expect((await api(t.app, chief).get('/ban-tin-sang/cai-dat').expect(200)).body).toMatchObject({ nhan: false, duocNhan: true, gioBanTinSang: '06:30' });
    await put(chief, '/ban-tin-sang/cai-dat', { nhan: true });
    const first = await post(chief, '/ban-tin-sang/tao', { ngay: '2026-11-05' });
    expect(first.moi).toBe(true);
    // Hôm qua 04/11: một nhật ký đã xác nhận; chỉ huy trưởng không có quyền xem tiền nên không có số thu, chi.
    expect(first.noiDung.homQua).toEqual({ ngay: '2026-11-04', duAn: [expect.objectContaining({ duAnId: p1, soNhatKyXacNhan: 1, daThu: null, chiPhiGhiSo: null })] });
    expect(first.noiDung.nhan).toContain('không do AI viết');
    expect((await post(chief, '/ban-tin-sang/tao', { ngay: '2026-11-05' })).moi).toBe(false);
    const notes = await t.prisma.reminderNotification.findMany({ where: { userId: chief.id, kind: 'BAN_TIN_SANG' } });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ key: 'BAN_TIN_SANG:2026-11-05', projectId: null, channels: ['UNG_DUNG'] });
    // Dự báo đổi mức so với tuần trước (hai bản chụp 26/10 và 02/11).
    const brief = await post(chief, '/ban-tin-sang/tao', { ngay: '2026-11-07' });
    expect(brief.noiDung.doiMuc).toEqual(expect.arrayContaining([expect.objectContaining({ loai: 'TIEN_DO', ten: 'Bê tông mố', mucTuanTruoc: null, mucNay: 'VANG' })]));
    // Gửi cho mọi người đang bật nhận: chạy lại không tạo thêm.
    await post(chief, '/ban-tin-sang/gui-tat-ca', { ngay: '2026-11-09' }, 403);
    const run = await post(admin, '/ban-tin-sang/gui-tat-ca', { ngay: '2026-11-09' });
    expect(run.soBanTinMoi).toBeGreaterThanOrEqual(1);
    expect((await post(admin, '/ban-tin-sang/gui-tat-ca', { ngay: '2026-11-09' })).soBanTinMoi).toBe(0);
    const mine = (await api(t.app, chief).get('/ban-tin-sang').expect(200)).body.banTin;
    expect(mine.map((b: { ngay: string }) => b.ngay)).toEqual(['2026-11-09', '2026-11-07', '2026-11-05']);
    await post(chief, `/ban-tin-sang/${mine[0].id}/da-doc`);
    await post(director, `/ban-tin-sang/${mine[0].id}/da-doc`, undefined, 404); // bản tin của người khác
    // Tắt nhận thì không còn được tạo trong lượt gửi chung.
    await put(chief, '/ban-tin-sang/cai-dat', { nhan: false });
    await post(admin, '/ban-tin-sang/gui-tat-ca', { ngay: '2026-11-10' });
    expect(await t.prisma.dailyBrief.count({ where: { userId: chief.id, briefDate: day('2026-11-10') } })).toBe(0);
  });
});

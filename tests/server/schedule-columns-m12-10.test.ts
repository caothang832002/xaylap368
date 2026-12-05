// M12-10 (docs/58 mục A.3, A.4.2, A.4.3; kiểm thử A.7 số 3, 4, 5): cột mới của bảng tiến độ (cần đạt đến hôm nay, chênh lệch khối lượng,
// số ngày đạt, chênh lệch ngày, thành tiền che như BOQ), ba kiểu so baseline, tùy chỉnh cột theo người, kéo thả qua API có lý do và
// cảnh báo, lịch sử chỉnh chỉ thêm. Không có quy tắc pháp lý mới (mốc hợp đồng và PL-27 do M11 giữ).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG, nearestWorkday, scheduleConfigOf } from '../../app/server/src/schedule/schedule-calc.js';
import { plannedPercentBp, scheduleColumns } from '../../app/server/src/schedule/schedule-progress.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const Q = (value: number) => BigInt(Math.round(value * 10_000));

describe('M12-10: hàm thuần của cột mới và làm tròn ngày thả', () => {
  // Lịch giả lập: thứ Hai – thứ Bảy, nghỉ Chủ nhật và ngày 04/11/2026.
  const calendar = calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-04'] });
  const cols = (at: string, actualBp: number, planned: bigint | null, done: bigint | null, start = '2026-11-02', end = '2026-11-14') => {
    const plannedBp = plannedPercentBp(calendar, 'CONG_VIEC', day(start), day(end), day(at));
    return { plannedBp, ...scheduleColumns(calendar, { kind: 'CONG_VIEC', start: day(start), end: day(end), duration: 11, actualBp, plannedBp, planned, done }, day(at)) };
  };

  it('M12-10 bài A.7 số 3 (phần tính): cần đạt, chênh lệch khối lượng, số ngày đạt, chênh lệch ngày đúng trên lịch có Chủ nhật và ngày nghỉ cấu hình', () => {
    // 02/11–14/11 bỏ 04/11 và Chủ nhật 08/11: 11 ngày làm việc. Đến 07/11 đã qua 5 ngày → kế hoạch 5/11 = 45,45%.
    expect(cols('2026-11-07', 5500, Q(400), Q(220))).toEqual({ plannedBp: 4545, soNgayDaQua: 5, khoiLuongCanDat: Q(181.8), chenhLechKhoiLuong: Q(38.2), soNgayDat: 6, chenhLechNgay: 1 });
    // Chủ nhật không tính thêm ngày nào.
    expect(cols('2026-11-08', 5500, Q(400), Q(220))).toMatchObject({ soNgayDaQua: 5, khoiLuongCanDat: Q(181.8) });
    // Chậm: 10/11 đã qua 7 ngày, kế hoạch 63,63% → cần 254,52; thực tế 20% → đạt 2 ngày, chậm 5 ngày.
    expect(cols('2026-11-10', 2000, Q(400), Q(80))).toEqual({ plannedBp: 6363, soNgayDaQua: 7, khoiLuongCanDat: Q(254.52), chenhLechKhoiLuong: Q(-174.52), soNgayDat: 2, chenhLechNgay: -5 });
    // Làm tròn 4 chữ số (nửa lên): 1 × 33,33% = 0,3333; 0,0003 × 50% = 0,00015 → 0,0002.
    expect(scheduleColumns(calendar, { kind: 'CONG_VIEC', start: day('2026-11-02'), end: day('2026-11-02'), duration: 1, actualBp: 0, plannedBp: 3333, planned: Q(1), done: 0n }, day('2026-11-02')).khoiLuongCanDat).toBe(Q(0.3333));
    expect(scheduleColumns(calendar, { kind: 'CONG_VIEC', start: day('2026-11-02'), end: day('2026-11-02'), duration: 1, actualBp: 0, plannedBp: 5000, planned: 3n, done: 0n }, day('2026-11-02')).khoiLuongCanDat).toBe(2n);
    // Sau ngày kết thúc: số ngày đã qua tối đa bằng thời lượng.
    expect(cols('2026-11-30', 10_000, Q(400), Q(400))).toMatchObject({ soNgayDaQua: 11, soNgayDat: 11, chenhLechNgay: 0, chenhLechKhoiLuong: 0n });
  });

  it('M12-10 bài A.7 số 3 (phần tính): việc chưa bắt đầu có số ngày đã qua = 0; việc không có dòng khối lượng thì cột khối lượng trống (null), không hiện 0', () => {
    expect(cols('2026-11-01', 0, Q(400), 0n)).toEqual({ plannedBp: 0, soNgayDaQua: 0, khoiLuongCanDat: 0n, chenhLechKhoiLuong: 0n, soNgayDat: 0, chenhLechNgay: 0 });
    expect(cols('2026-11-07', 3000, null, null)).toMatchObject({ khoiLuongCanDat: null, chenhLechKhoiLuong: null, soNgayDaQua: 5, soNgayDat: 3, chenhLechNgay: -2 });
  });

  it('ngày thả làm tròn về ngày làm việc gần nhất (cách đều thì lấy ngày sau); cấu hình kéo thả và cột mặc định có giá trị mặc định', () => {
    expect(iso(nearestWorkday(calendar, day('2026-11-07')))).toBe('2026-11-07'); // thứ Bảy là ngày làm việc
    expect(iso(nearestWorkday(calendar, day('2026-11-08')))).toBe('2026-11-09'); // Chủ nhật: thứ Bảy và thứ Hai cách đều → thứ Hai
    expect(iso(nearestWorkday(calendar, day('2026-11-04')))).toBe('2026-11-05'); // ngày nghỉ cấu hình
    const twoOff = calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-10', '2026-11-11'] });
    expect(iso(nearestWorkday(twoOff, day('2026-11-10')))).toBe('2026-11-09'); // thứ Hai gần hơn thứ Năm
    expect(iso(nearestWorkday(twoOff, day('2026-11-11')))).toBe('2026-11-12');
    expect(scheduleConfigOf(null).keoTha).toEqual({ bat: true, buocLyDoKhiDangDung: true });
    expect(scheduleConfigOf({ keoTha: { bat: false } }).keoTha).toEqual({ bat: false, buocLyDoKhiDangDung: true });
    expect(scheduleConfigOf(null).cotMacDinh).toContain('chenhLechNgay');
    expect(scheduleConfigOf({ cotMacDinh: ['ten', 'SAI'] })).toEqual(DEFAULT_SCHEDULE_CONFIG); // hỏng thì về mặc định
  });
});

describe.skipIf(!hasDatabase)('M12-10: cột mới, ba kiểu so, tùy chỉnh cột, kéo thả qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let officer: TestUser;
  let contractId: string;
  let scheduleId: string;
  let subScheduleId: string;
  let milestoneId: string;
  const ids = { S: '', A: '', B: '', C: '' };

  type Row = {
    id: string; ten: string; loai: string; batDau: string; ketThuc: string; baselineBatDau: string | null; baselineKetThuc: string | null; lechBatDauNgay: number | null; lechKetThucNgay: number | null;
    tyLeThucTePhanVan: number; tyLeKeHoachPhanVan: number; soNgayDaQua: number; soNgayDat: number; chenhLechNgay: number;
    khoiLuongKeHoach: string | null; khoiLuongCanDat: string | null; khoiLuongThucTe: string | null; chenhLechKhoiLuong: string | null;
    thanhTienKeHoach: string | null; thanhTienThucTe: string | null; thanhTienConLai: string | null;
  };
  type Progress = { kieuSo: string; moTaKieuSo: string; xemDuocTien: boolean; soVoi: { loai: string; baseline: { id: string } | null }; tongHop: { thanhTienKeHoach: string | null; thanhTienThucTe: string | null; thanhTienConLai: string | null }; congViec: Row[] };
  type Warning = { loai: string; noiDung: string; doiTuongId: string | null };
  type Change = { id: string; taskKey: string; tenCongViec: string; kieu: string; cu: { batDau: string; ketThuc: string; thoiLuongNgay: number | null }; moi: { batDau: string; ketThuc: string; thoiLuongNgay: number | null }; lyDo: string | null; canhBao: Warning[]; nguoiChinhId: string | null };

  const send = async (method: 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = await api(t.app, user)[method](url).send(body ?? {});
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const progress = async (ngay: string, extra = '', user = chief) => (await api(t.app, user).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=${ngay}${extra}`).expect(200)).body as Progress;
  const row = (p: Progress, key: keyof typeof ids) => p.congViec.find((c) => c.id === ids[key])!;
  const history = async (user = chief, sid = scheduleId) => (await api(t.app, user).get(`/tien-do/${sid}/lich-su-chinh`).expect(200)).body as Change[];
  const taskRow = (key: keyof typeof ids) => t.prisma.scheduleTask.findUniqueOrThrow({ where: { id: ids[key] } });
  const diary = (date: string, lines: { boqLineKey: string; quantity: string }[]) =>
    t.prisma.siteDiary.create({
      data: { projectId, contractId, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk-m1210'), workLines: { create: lines.map((l) => ({ projectId, boqLineKey: l.boqLineKey, quantity: l.quantity, description: 'Thi công (giả lập)' })) } },
    });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập M12-10');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập M12-10', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M12-10', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập M12-10', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HD-M1210'), ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '4000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = main.id;
    const boq = async (c: typeof main, body: object) => ((await api(t.app, officer).post(`/phien-ban/${c.versions[0].id}/boq`).send({ phanId: c.parts[0].id, ...body }).expect(201)).body as { lineKey: string }).lineKey;
    const lineA = await boq(main, { maHieu: 'BT-M1', noiDung: 'Bê tông mố M1 (giả lập)', donVi: 'm3', khoiLuong: '400', donGia: '2500000' });
    const lineB = await boq(main, { maHieu: 'BT-T1', noiDung: 'Bê tông trụ T1 (giả lập)', donVi: 'm3', khoiLuong: '600', donGia: '1000000' });
    await activateVersion(t.prisma, main.versions[0].id, '2026-11-01');
    milestoneId = (await send('post', officer, `/hop-dong/${contractId}/moc`, { ma: 'TG1', ten: 'Xong gối cầu mố M1 (giả lập)', loai: 'TRUNG_GIAN', ngayGoc: '2026-11-20' }, 201)).id;
    // Ngày nghỉ riêng của dự án: 04/11 (cùng với Chủ nhật).
    await send('put', director, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: ['2026-11-04'] }, 200);

    scheduleId = (await send('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giả lập M12-10', hopDongId: contractId }, 201)).id;
    const add = async (key: keyof typeof ids, body: object) => { ids[key] = (await send('post', chief, `/tien-do/${scheduleId}/cong-viec`, body, 201)).id; };
    await add('S', { ten: 'Kết cấu phần dưới', batDau: '2026-11-02', ketThuc: '2026-11-28' });
    await add('A', { ten: 'Bê tông mố M1', chaId: ids.S, batDau: '2026-11-02', ketThuc: '2026-11-14' });
    await add('B', { ten: 'Bê tông trụ T1', chaId: ids.S, batDau: '2026-11-16', ketThuc: '2026-11-28' });
    await add('C', { ten: 'Lắp gối cầu mố M1', batDau: '2026-11-09', ketThuc: '2026-11-14', cachTinh: 'NHAP_TAY', mocHopDongId: milestoneId });
    await send('put', chief, `/cong-viec-tien-do/${ids.A}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] }, 200);
    await send('put', chief, `/cong-viec-tien-do/${ids.B}/khoi-luong`, { dong: [{ dongBoqKey: lineB }] }, 200);
    await send('post', chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: ids.A, viecSauId: ids.B }, 201);
    await diary('2026-11-03', [{ boqLineKey: lineA, quantity: '100' }]);
    await diary('2026-11-05', [{ boqLineKey: lineA, quantity: '120' }]);

    // Hợp đồng giao thầu: thành tiền chỉ người có XEM_DON_GIA_GIAO_THAU thấy (chỉ huy trưởng không có).
    const sub = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'GIAO_THAU', so: uniq('HDTP-M1210'), ngayKy: '2026-10-25', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '100000000', hopDongChaId: contractId,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const subLine = await boq(sub, { noiDung: 'Bê tông trụ (giao thầu, giả lập)', donVi: 'm3', khoiLuong: '30', donGia: '700000', dongChaLineKey: lineB });
    await activateVersion(t.prisma, sub.versions[0].id, '2026-11-01');
    subScheduleId = (await send('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ thầu phụ giả lập M12-10', hopDongId: sub.id }, 201)).id;
    const subTask = (await send('post', chief, `/tien-do/${subScheduleId}/cong-viec`, { ten: 'Bê tông trụ (thầu phụ)', batDau: '2026-11-16', ketThuc: '2026-11-28' }, 201)).id;
    await send('put', chief, `/cong-viec-tien-do/${subTask}/khoi-luong`, { dong: [{ dongBoqKey: subLine }] }, 200);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12-10 bài A.7 số 3: cột mới tại ngày X trên lịch có Chủ nhật và ngày nghỉ của dự án; việc chưa bắt đầu có số ngày đã qua = 0; thành tiền KH – TT – còn lại', async () => {
    const at7 = await progress('2026-11-07');
    expect(at7).toMatchObject({ kieuSo: 'HIEN_TAI_THUC_TE', xemDuocTien: true, soVoi: { loai: 'KE_HOACH_HIEN_TAI', baseline: null } });
    expect(row(at7, 'A')).toMatchObject({
      tyLeKeHoachPhanVan: 4545, tyLeThucTePhanVan: 5500, soNgayDaQua: 5, soNgayDat: 6, chenhLechNgay: 1,
      khoiLuongKeHoach: '400.0000', khoiLuongCanDat: '181.8000', khoiLuongThucTe: '220.0000', chenhLechKhoiLuong: '38.2000',
      thanhTienKeHoach: '1000000000', thanhTienThucTe: '550000000', thanhTienConLai: '450000000',
    });
    expect((await progress('2026-11-08')).congViec.find((c) => c.id === ids.A)!.soNgayDaQua).toBe(5); // Chủ nhật
    // B chưa bắt đầu.
    expect(row(at7, 'B')).toMatchObject({ soNgayDaQua: 0, soNgayDat: 0, chenhLechNgay: 0, khoiLuongCanDat: '0.0000', chenhLechKhoiLuong: '0.0000', thanhTienKeHoach: '600000000', thanhTienThucTe: '0', thanhTienConLai: '600000000' });
    // Việc tóm tắt cộng tiền việc con; không có cột khối lượng (khác đơn vị). Việc không có dòng BOQ: không có cột khối lượng, không tiền.
    expect(row(at7, 'S')).toMatchObject({ khoiLuongKeHoach: null, khoiLuongCanDat: null, thanhTienKeHoach: '1600000000', thanhTienThucTe: '550000000', thanhTienConLai: '1050000000' });
    expect(row(at7, 'C')).toMatchObject({ khoiLuongCanDat: null, thanhTienKeHoach: null, soNgayDaQua: 0 });
    expect(at7.tongHop).toMatchObject({ thanhTienKeHoach: '1600000000', thanhTienThucTe: '550000000', thanhTienConLai: '1050000000' });
    // Sau ngày kết thúc: số ngày đã qua tối đa bằng thời lượng (11 ngày làm việc).
    expect(row(await progress('2026-11-20'), 'A')).toMatchObject({ soNgayDaQua: 11, soNgayDat: 6, chenhLechNgay: -5 });
  });

  it('M12-10 bài A.7 số 3 (che như BOQ): tiến độ hợp đồng giao thầu — chỉ huy trưởng không có XEM_DON_GIA_GIAO_THAU nhận null, phòng hợp đồng thấy số', async () => {
    const hidden = (await api(t.app, chief).get(`/tien-do/${subScheduleId}/tinh-hinh?ngay=2026-11-20`).expect(200)).body as Progress;
    expect(hidden.xemDuocTien).toBe(false);
    expect(hidden.congViec[0]).toMatchObject({ thanhTienKeHoach: null, thanhTienThucTe: null, thanhTienConLai: null, khoiLuongKeHoach: '30.0000' });
    expect(hidden.tongHop.thanhTienKeHoach).toBeNull();
    expect(JSON.stringify(hidden)).not.toContain('21000000');
    const shown = (await api(t.app, officer).get(`/tien-do/${subScheduleId}/tinh-hinh?ngay=2026-11-20`).expect(200)).body as Progress;
    expect(shown.xemDuocTien).toBe(true);
    expect(shown.congViec[0]).toMatchObject({ thanhTienKeHoach: '21000000', thanhTienThucTe: '0', thanhTienConLai: '21000000' });
  });

  it('M12-10 bài A.7 số 4: ba kiểu so trả đúng ngày theo baseline được chọn; chưa có baseline thì không so với baseline được', async () => {
    await api(t.app, chief).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=2026-11-07&kieuSo=HIEN_TAI_BASELINE`).expect(400);
    await api(t.app, chief).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=2026-11-07&kieuSo=SAI`).expect(400);
    const b0 = await send('post', chief, `/tien-do/${scheduleId}/baseline`, {}, 201);
    await send('post', director, `/baseline-tien-do/${b0.id}/duyet`, {}, 201);
    // Sửa ngày A bằng form (bản nháp, lý do không bắt buộc): 03/11–17/11 — có dòng lịch sử SUA_FORM.
    await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Bê tông mố M1', chaId: ids.S, batDau: '2026-11-03', ketThuc: '2026-11-17', lyDo: 'Chờ thép (giả lập)' }, 200);
    const [formChange] = await history();
    expect(formChange).toMatchObject({ kieu: 'SUA_FORM', tenCongViec: 'Bê tông mố M1', lyDo: 'Chờ thép (giả lập)', cu: { batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-11-14T00:00:00.000Z' }, moi: { batDau: '2026-11-03T00:00:00.000Z', ketThuc: '2026-11-17T00:00:00.000Z' }, nguoiChinhId: chief.id });

    // (1) Hiện tại – thực tế: % kế hoạch theo ngày hiện tại 03/11–17/11 (12 ngày làm việc; đến 07/11 đã qua 4) → 33,33%; không có cột baseline.
    const k1 = await progress('2026-11-07', '&kieuSo=HIEN_TAI_THUC_TE');
    expect(k1).toMatchObject({ kieuSo: 'HIEN_TAI_THUC_TE', soVoi: { loai: 'KE_HOACH_HIEN_TAI', baseline: null } });
    expect(row(k1, 'A')).toMatchObject({ tyLeKeHoachPhanVan: 3333, soNgayDaQua: 4, baselineBatDau: null, lechKetThucNgay: null });
    // (2) Hiện tại – baseline: lệch ngày bắt đầu, kết thúc so với baseline đã duyệt; % kế hoạch vẫn theo ngày hiện tại.
    const k2 = await progress('2026-11-07', '&kieuSo=HIEN_TAI_BASELINE');
    expect(k2).toMatchObject({ kieuSo: 'HIEN_TAI_BASELINE', soVoi: { loai: 'BASELINE', baseline: { id: b0.id } } });
    expect(k2.moTaKieuSo).toContain('Baseline 0');
    expect(row(k2, 'A')).toMatchObject({ baselineBatDau: '2026-11-02T00:00:00.000Z', baselineKetThuc: '2026-11-14T00:00:00.000Z', lechBatDauNgay: 1, lechKetThucNgay: 3, tyLeKeHoachPhanVan: 3333 });
    // (3) Baseline – thực tế (mặc định khi có baseline đã duyệt): % kế hoạch và số ngày theo ngày baseline 02/11–14/11.
    const k3 = await progress('2026-11-07');
    expect(k3.kieuSo).toBe('BASELINE_THUC_TE');
    expect(row(k3, 'A')).toMatchObject({ tyLeKeHoachPhanVan: 4545, soNgayDaQua: 5, khoiLuongCanDat: '181.8000', lechKetThucNgay: 3 });
    // Chọn baseline cụ thể bằng baselineId: cùng kết quả.
    expect(row(await progress('2026-11-07', `&baselineId=${b0.id}&kieuSo=BASELINE_THUC_TE`), 'A').tyLeKeHoachPhanVan).toBe(4545);
    // Đưa A về như cũ cho bài sau.
    await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Bê tông mố M1', chaId: ids.S, batDau: '2026-11-02', ketThuc: '2026-11-14' }, 200);
  });

  it('M12-10 bài A.7 số 5: kéo thả — xem trước không ghi; bản đang dùng phải có lý do; lưu ghi lịch sử đủ trước – sau và cảnh báo; baseline không đổi; việc sau không tự dời; việc tóm tắt không kéo được; trễ mốc có cảnh báo', async () => {
    await send('post', director, `/tien-do/${scheduleId}/dat-dang-dung`, {}, 201);
    const baselineBefore = await t.prisma.scheduleBaselineTask.findMany({ where: { baseline: { scheduleId } }, orderBy: { taskKey: 'asc' } });
    const before = { A: await taskRow('A'), C: await taskRow('C') };
    const historyCount = (await history()).length;

    // Kéo B lên 14/11 – 22/11 (Chủ nhật → làm tròn sang thứ Hai 23/11): vi phạm FS với A (kết thúc 14/11).
    const preview = await send('post', chief, `/cong-viec-tien-do/${ids.B}/keo-tha`, { batDau: '2026-11-14', ketThuc: '2026-11-22', xemTruoc: true }, 201);
    expect(preview).toMatchObject({ xemTruoc: true, daLuu: false, canLyDo: true, daLamTronNgayLamViec: true, cu: { batDau: '2026-11-16T00:00:00.000Z', ketThuc: '2026-11-28T00:00:00.000Z', thoiLuongNgay: 12 }, moi: { batDau: '2026-11-14T00:00:00.000Z', ketThuc: '2026-11-23T00:00:00.000Z', thoiLuongNgay: 8 } });
    expect(preview.canhBao).toEqual([expect.objectContaining({ loai: 'PHU_THUOC', doiTuongId: ids.A })]);
    expect(iso((await taskRow('B')).plannedStart)).toBe('2026-11-16'); // xem trước không ghi
    expect(await history()).toHaveLength(historyCount);

    // Không có lý do khi bản đang dùng → từ chối.
    await send('post', chief, `/cong-viec-tien-do/${ids.B}/keo-tha`, { batDau: '2026-11-14', ketThuc: '2026-11-22' }, 400);
    await send('post', chief, `/cong-viec-tien-do/${ids.B}/keo-tha`, { batDau: '2026-11-14', ketThuc: '2026-11-22', lyDo: '   ' }, 400);
    const saved = await send('post', chief, `/cong-viec-tien-do/${ids.B}/keo-tha`, { batDau: '2026-11-14', ketThuc: '2026-11-22', lyDo: 'Đẩy nhanh trụ T1 theo yêu cầu chủ đầu tư (giả lập)' }, 201);
    expect(saved).toMatchObject({ daLuu: true, xemTruoc: false });
    const [dragChange] = await history();
    expect(dragChange).toMatchObject({
      id: saved.lichSuId, kieu: 'KEO_THA', tenCongViec: 'Bê tông trụ T1', lyDo: 'Đẩy nhanh trụ T1 theo yêu cầu chủ đầu tư (giả lập)', nguoiChinhId: chief.id,
      cu: { batDau: '2026-11-16T00:00:00.000Z', ketThuc: '2026-11-28T00:00:00.000Z', thoiLuongNgay: 12 }, moi: { batDau: '2026-11-14T00:00:00.000Z', ketThuc: '2026-11-23T00:00:00.000Z', thoiLuongNgay: 8 },
    });
    expect(dragChange.canhBao.map((w) => w.loai)).toEqual(['PHU_THUOC']);
    expect(dragChange.canhBao[0].noiDung).toContain('Bê tông mố M1');
    // B đổi ngày; A (việc trước) và C không đổi; baseline không đổi.
    expect([iso((await taskRow('B')).plannedStart), iso((await taskRow('B')).plannedEnd)]).toEqual(['2026-11-14', '2026-11-23']);
    expect(await taskRow('A')).toMatchObject({ plannedStart: before.A.plannedStart, plannedEnd: before.A.plannedEnd });
    expect(await taskRow('C')).toMatchObject({ plannedStart: before.C.plannedStart, plannedEnd: before.C.plannedEnd });
    expect(await t.prisma.scheduleBaselineTask.findMany({ where: { baseline: { scheduleId } }, orderBy: { taskKey: 'asc' } })).toEqual(baselineBefore);
    // Kéo A (việc trước) ra sau: việc sau B KHÔNG tự dời, chỉ cảnh báo.
    const moveA = await send('post', chief, `/cong-viec-tien-do/${ids.A}/keo-tha`, { batDau: '2026-11-05', ketThuc: '2026-11-18', lyDo: 'Mưa lớn (giả lập)' }, 201);
    expect(moveA.canhBao[0]).toMatchObject({ loai: 'PHU_THUOC', doiTuongId: ids.B });
    expect(iso((await taskRow('B')).plannedStart)).toBe('2026-11-14');

    // Việc tóm tắt không kéo được qua API.
    await send('post', chief, `/cong-viec-tien-do/${ids.S}/keo-tha`, { batDau: '2026-11-09', ketThuc: '2026-11-30', lyDo: 'Thử (giả lập)' }, 409);
    // Kéo việc gắn mốc TG1 (ngày hiện hành 20/11) ra 25/11 → cảnh báo trễ mốc; bắt đầu trước ngày hiệu lực hợp đồng → ngoài thời hạn.
    const late = await send('post', chief, `/cong-viec-tien-do/${ids.C}/keo-tha`, { batDau: '2026-11-19', ketThuc: '2026-11-25', xemTruoc: true }, 201);
    expect(late.canhBao).toEqual([expect.objectContaining({ loai: 'TRE_MOC', doiTuongId: milestoneId })]);
    expect(late.canhBao[0].noiDung).toContain('20/11/2026');
    const early = await send('post', chief, `/cong-viec-tien-do/${ids.C}/keo-tha`, { batDau: '2026-10-28', ketThuc: '2026-11-02', xemTruoc: true }, 201);
    expect(early.canhBao.map((w: Warning) => w.loai)).toEqual(['NGOAI_THOI_HAN']);
    // Ngày không đổi thì không lưu.
    await send('post', chief, `/cong-viec-tien-do/${ids.C}/keo-tha`, { batDau: '2026-11-09', ketThuc: '2026-11-14', lyDo: 'Không đổi' }, 400);

    // Quyền: kỹ thuật hiện trường không có TIEN_DO_SUA; xem lịch sử thì được (xem được dự án).
    await send('post', engineer, `/cong-viec-tien-do/${ids.B}/keo-tha`, { batDau: '2026-11-16', ketThuc: '2026-11-28', lyDo: 'Thử' }, 403);
    expect((await history(engineer)).length).toBe(historyCount + 2);
    // Lịch sử chỉ thêm: cơ sở dữ liệu chặn sửa.
    await expect(t.prisma.scheduleTaskChange.update({ where: { id: saved.lichSuId }, data: { reason: 'sửa lén' } })).rejects.toThrow(/chỉ được thêm/);
    // Bản lưu trữ không kéo được.
    await send('post', director, `/tien-do/${scheduleId}/luu-tru`, {}, 201);
    await send('post', chief, `/cong-viec-tien-do/${ids.B}/keo-tha`, { batDau: '2026-11-16', ketThuc: '2026-11-28', lyDo: 'Thử' }, 409);
  });

  it('tùy chỉnh cột theo người (UserTablePreference): mặc định theo cấu hình, lưu và sắp thứ tự, cột lạ bị từ chối, về mặc định; mỗi người một bản', async () => {
    const initial = (await api(t.app, chief).get('/tuy-chinh-bang/tien-do').expect(200)).body;
    expect(initial).toMatchObject({ maBang: 'tien-do', macDinh: true, cot: DEFAULT_SCHEDULE_CONFIG.cotMacDinh });
    expect(initial.cotCoThe).toContain('thanhTienConLai');
    const saved = await send('put', chief, '/tuy-chinh-bang/tien-do', { cot: ['ten', 'chenhLechNgay', 'ma', 'ten'] }, 200);
    expect(saved).toMatchObject({ macDinh: false, cot: ['ten', 'chenhLechNgay', 'ma'] });
    expect((await api(t.app, chief).get('/tuy-chinh-bang/tien-do').expect(200)).body.cot).toEqual(['ten', 'chenhLechNgay', 'ma']);
    expect((await api(t.app, engineer).get('/tuy-chinh-bang/tien-do').expect(200)).body.macDinh).toBe(true); // người khác không bị ảnh hưởng
    await send('put', chief, '/tuy-chinh-bang/tien-do', { cot: ['ten', 'donGia'] }, 400);
    await send('put', chief, '/tuy-chinh-bang/tien-do', { cot: [] }, 400);
    await api(t.app, chief).get('/tuy-chinh-bang/bang-khong-co').expect(404);
    // Dữ liệu lưu bị hỏng (cột không còn) → về mặc định.
    await t.prisma.userTablePreference.update({ where: { userId_code: { userId: chief.id, code: 'bang:tien-do' } }, data: { value: { cot: ['cotDaBo'] } } });
    expect((await api(t.app, chief).get('/tuy-chinh-bang/tien-do').expect(200)).body.macDinh).toBe(true);
    await send('put', chief, '/tuy-chinh-bang/tien-do', { cot: ['ma'] }, 200);
    expect((await send('delete', chief, '/tuy-chinh-bang/tien-do', undefined, 200)).macDinh).toBe(true);
  });
});

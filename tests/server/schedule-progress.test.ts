// M12-3 (docs/48 mục 4.2–4.4): % thực tế từ nhật ký đã xác nhận, % kế hoạch theo ngày làm việc, so với baseline được chọn,
// cảnh báo chậm, nguy cơ trễ mốc hợp đồng M11, nhắc hạn loại TIEN_DO. Mục 7: bài 5, 6, 7, 8 (phần so sánh theo baseline).
// Mọi cảnh báo ở đây chỉ để hiện và nhắc — không chặn, không có quy tắc pháp lý mới (mốc hợp đồng và PL-27 do M11 giữ).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG } from '../../app/server/src/schedule/schedule-calc.js';
import {
  actualDatesFromDiary, actualDependencyViolated, allocateDiaryLines, computeProgress, delayLevel, forecastEnd, manualPercentAt, plannedPercentBp, quantityPercentBp, weightedPercentBp, type ProgressTask,
} from '../../app/server/src/schedule/schedule-progress.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);
const Q = (value: number) => BigInt(Math.round(value * 10_000)); // khối lượng × 10.000

describe('M12-3: hàm thuần của tình hình tiến độ', () => {
  const calendar = calendarOf(DEFAULT_SCHEDULE_CONFIG);
  const limits = { vangDiem: 10, doDiem: 20 };

  it('M12 bài 6 (phần tính): % kế hoạch theo ngày làm việc — bỏ Chủ nhật và ngày nghỉ cấu hình; trước ngày bắt đầu 0%, từ ngày kết thúc 100%; mốc đến ngày là 100%', () => {
    const p = (at: string, cal = calendar) => plannedPercentBp(cal, 'CONG_VIEC', day('2026-11-02'), day('2026-11-14'), day(at)); // 12 ngày làm việc
    expect(p('2026-11-01')).toBe(0);
    expect(p('2026-11-02')).toBe(833); // 1/12, làm tròn xuống
    expect(p('2026-11-07')).toBe(5000); // thứ Bảy: 6/12
    expect(p('2026-11-08')).toBe(5000); // Chủ nhật không tính
    expect(p('2026-11-13')).toBe(9166);
    expect(p('2026-11-14')).toBe(10_000);
    expect(p('2026-12-31')).toBe(10_000);
    const holiday = calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-04'] });
    expect(p('2026-11-07', holiday)).toBe(4545); // 5/11
    expect(plannedPercentBp(calendar, 'MOC', day('2026-11-14'), day('2026-11-14'), day('2026-11-13'))).toBe(0);
    expect(plannedPercentBp(calendar, 'MOC', day('2026-11-14'), day('2026-11-14'), day('2026-11-14'))).toBe(10_000);
  });

  it('M12 bài 6 (phần tính): mức cảnh báo đúng ngưỡng (≤ −10 điểm % vàng, ≤ −20 đỏ, quá ngày kết thúc chưa xong là đỏ); đổi ngưỡng cấu hình thì mức đổi theo', () => {
    expect(delayLevel(-999, limits, false)).toBeNull();
    expect(delayLevel(-1000, limits, false)).toBe('VANG');
    expect(delayLevel(-1999, limits, false)).toBe('VANG');
    expect(delayLevel(-2000, limits, false)).toBe('DO');
    expect(delayLevel(500, limits, false)).toBeNull();
    expect(delayLevel(0, limits, true)).toBe('DO');
    const task: ProgressTask = { id: 'a', parentId: null, kind: 'CONG_VIEC', mode: 'NHAP_TAY', start: day('2026-11-02'), end: day('2026-11-14'), duration: 12, manualBp: 3500, planned: 0n, done: 0n };
    const at = day('2026-11-07'); // kế hoạch 50%, thực tế 35%: chậm 15 điểm
    expect(computeProgress(calendar, [task], at, limits).get('a')).toEqual({ actualBp: 3500, plannedBp: 5000, varianceBp: -1500, overdue: false, level: 'VANG' });
    expect(computeProgress(calendar, [task], at, { vangDiem: 5, doDiem: 15 }).get('a')!.level).toBe('DO');
    expect(computeProgress(calendar, [task], at, { vangDiem: 20, doDiem: 40 }).get('a')!.level).toBeNull();
    expect(computeProgress(calendar, [task], day('2026-11-16'), limits).get('a')).toMatchObject({ overdue: true, level: 'DO' });
    expect(computeProgress(calendar, [{ ...task, manualBp: 10_000 }], day('2026-11-16'), limits).get('a')).toMatchObject({ overdue: false, level: null });
  });

  it('M12 bài 5 (phần tính): % theo khối lượng tối đa 100%; việc tóm tắt bình quân theo thời lượng; % tay lấy lần ghi không sau ngày xem; dự kiến kết thúc; ngày thực tế từ nhật ký', () => {
    expect(quantityPercentBp(Q(220), Q(400))).toBe(5500);
    expect(quantityPercentBp(Q(470), Q(400))).toBe(10_000);
    expect(quantityPercentBp(Q(1), Q(3))).toBe(3333);
    expect(quantityPercentBp(0n, Q(400))).toBe(0);
    expect(quantityPercentBp(Q(5), 0n)).toBeNull();
    expect(weightedPercentBp([{ percentBp: 5500, weight: 12 }, { percentBp: 1000, weight: 12 }])).toBe(3250);
    expect(weightedPercentBp([{ percentBp: 10_000, weight: 2 }, { percentBp: 0, weight: 18 }])).toBe(1000);
    expect(weightedPercentBp([{ percentBp: 10_000, weight: 0 }, { percentBp: 0, weight: 0 }])).toBe(5000); // toàn mốc: bình quân đều
    expect(weightedPercentBp([])).toBeNull();
    const logs = [{ percentBp: 2000, recordedDate: day('2026-11-05'), createdAt: new Date('2026-11-05T02:00:00Z') }, { percentBp: 3000, recordedDate: day('2026-11-05'), createdAt: new Date('2026-11-05T09:00:00Z') }, { percentBp: 8000, recordedDate: day('2026-11-20'), createdAt: new Date('2026-11-20T02:00:00Z') }];
    expect([manualPercentAt(logs, day('2026-11-04')), manualPercentAt(logs, day('2026-11-05')), manualPercentAt(logs, day('2026-11-19')), manualPercentAt(logs, day('2026-11-20'))]).toEqual([null, 3000, 3000, 8000]);
    // Việc tóm tắt: hai việc con 12 ngày — thực tế (55% + 10%) / 2, kế hoạch (33,33% + 0%) / 2.
    const tree: ProgressTask[] = [
      { id: 's', parentId: null, kind: 'TOM_TAT', mode: 'THEO_VIEC_CON', start: day('2026-11-02'), end: day('2026-11-28'), duration: 24, manualBp: null, planned: 0n, done: 0n },
      { id: 'a', parentId: 's', kind: 'CONG_VIEC', mode: 'THEO_KHOI_LUONG', start: day('2026-11-02'), end: day('2026-11-14'), duration: 12, manualBp: null, planned: Q(400), done: Q(220) },
      { id: 'b', parentId: 's', kind: 'CONG_VIEC', mode: 'THEO_KHOI_LUONG', start: day('2026-11-16'), end: day('2026-11-28'), duration: 12, manualBp: null, planned: Q(600), done: Q(60) },
    ];
    const r = computeProgress(calendar, tree, day('2026-11-05'), limits);
    expect(r.get('a')).toMatchObject({ actualBp: 5500, plannedBp: 3333, varianceBp: 2167, level: null });
    expect(r.get('s')).toMatchObject({ actualBp: 3250, plannedBp: 1666, level: null });
    // Dự kiến kết thúc: còn 45% của 12 ngày = 6 ngày làm việc (làm tròn lên) kể từ ngày xem.
    expect(iso(forecastEnd(calendar, 12, 5500, day('2026-11-05')))).toBe('2026-11-12');
    expect(forecastEnd(calendar, 12, 0, day('2026-11-05'))).toBeNull();
    expect(forecastEnd(calendar, 12, 10_000, day('2026-11-05'))).toBeNull();
    const entries = [{ date: day('2026-11-10'), quantity: Q(250) }, { date: day('2026-11-03'), quantity: Q(100) }, { date: day('2026-11-05'), quantity: Q(100) }];
    expect(actualDatesFromDiary(entries, Q(400))).toEqual({ start: day('2026-11-03'), end: day('2026-11-10') });
    expect(actualDatesFromDiary(entries.slice(1), Q(400))).toEqual({ start: day('2026-11-03'), end: null });
    expect(actualDatesFromDiary([], Q(400))).toEqual({ start: null, end: null });
    expect([actualDependencyViolated('FS', 5500, 1000), actualDependencyViolated('FS', 10_000, 1000), actualDependencyViolated('FS', 5500, 0), actualDependencyViolated('SS', 0, 1000)]).toEqual([true, false, false, false]);
  });

  it('một dòng BOQ gắn nhiều công việc: khối lượng nhật ký chia theo hạng mục (trùng hoặc cấp trên gần nhất); không phân định được thì không tính cho việc nào', () => {
    const parent = new Map<string, string | null>([['M1', null], ['M1a', 'M1'], ['T1', null], ['X', null]]);
    const links = [{ taskId: 'd1', lineKey: 'L', wbsNodeId: 'M1' }, { taskId: 'd2', lineKey: 'L', wbsNodeId: 'T1' }, { taskId: 'a', lineKey: 'K', wbsNodeId: null }];
    const lines = [
      { lineKey: 'L', quantity: Q(100), wbsNodeId: 'M1a', date: day('2026-11-12') }, // hạng mục con của M1 → d1
      { lineKey: 'L', quantity: Q(200), wbsNodeId: 'T1', date: day('2026-11-12') }, // → d2
      { lineKey: 'L', quantity: Q(50), wbsNodeId: null, date: day('2026-11-12') }, // không ghi hạng mục
      { lineKey: 'L', quantity: Q(7), wbsNodeId: 'X', date: day('2026-11-12') }, // hạng mục không thuộc việc nào
      { lineKey: 'K', quantity: Q(9), wbsNodeId: 'X', date: day('2026-11-12') }, // dòng chỉ gắn một việc: luôn về việc đó
      { lineKey: 'Z', quantity: Q(1), wbsNodeId: null, date: day('2026-11-12') }, // dòng không gắn việc nào: bỏ qua
    ];
    const allocation = allocateDiaryLines(links, lines, parent);
    const total = (taskId: string, lineKey: string) => (allocation.byTask.get(taskId)?.get(lineKey) ?? []).reduce((s, e) => s + e.quantity, 0n);
    expect([total('d1', 'L'), total('d2', 'L'), total('a', 'K')]).toEqual([Q(100), Q(200), Q(9)]);
    expect([...allocation.unallocated]).toEqual([['L', Q(57)]]);
    // Hai công việc cùng hạng mục: không phân định được.
    expect(allocateDiaryLines([{ taskId: 'x', lineKey: 'L', wbsNodeId: 'M1' }, { taskId: 'y', lineKey: 'L', wbsNodeId: 'M1' }], lines.slice(0, 1), parent).unallocated.get('L')).toBe(Q(100));
  });
});

describe.skipIf(!hasDatabase)('M12-3: tình hình tiến độ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let editor: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let scheduleId: string;
  let lineA: string;
  let lineB: string;
  let lineC: string;
  let wbsM1: string;
  let wbsM1a: string;
  let wbsT1: string;
  let milestoneTg1: string;
  const ids: Record<'S' | 'A' | 'B' | 'C' | 'D1' | 'D2', string> = { S: '', A: '', B: '', C: '', D1: '', D2: '' };

  type Row = {
    id: string; ten: string; loai: string; cachTinh: string; batDau: string; ketThuc: string; baselineBatDau: string | null; baselineKetThuc: string | null; coTrongBaseline: boolean | null; lechKetThucNgay: number | null;
    tyLeThucTePhanVan: number; tyLeKeHoachPhanVan: number; chenhLechPhanVan: number; mucCham: string | null; quaHan: boolean; duKienKetThuc: string | null; batDauThucTe: string | null; ketThucThucTe: string | null;
    mocHopDong: { id: string; ngayHienHanh: string; nguyCoTre: boolean } | null; khoiLuong: { dongBoqKey: string; keHoach: string; daXacNhan: string; khongPhanDinh: string; tyLePhanVan: number | null }[]; canhBao: string[];
  };
  type Progress = { soVoi: { loai: string; baseline: { id: string; so: number } | null }; tongHop: { tyLeThucTePhanVan: number; tyLeKeHoachPhanVan: number; chenhLechPhanVan: number; soViecCham: number; soViecChamDo: number; soMocNguyCoTre: number }; congViec: Row[]; phuThuocViPham: { viecTruoc: string; viecSau: string }[]; canhBao: string[]; ghiChu: string };
  type Item = { loai: string; id: string; duAnId: string; moTa: string; hetHan: string; khoa: string; muc: { kind: string; moc?: number; daysLeft: number } };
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
  const progress = async (ngay: string, extra = '', user = chief) => (await api(t.app, user).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=${ngay}${extra}`).expect(200)).body as Progress;
  const row = (p: Progress, key: keyof typeof ids) => p.congViec.find((c) => c.id === ids[key])!;
  const board = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/nhac-han?ngay=${ngay}&duAnId=${projectId}&loai=TIEN_DO`).expect(200)).body.muc as Item[]).sort((a, b) => a.khoa.localeCompare(b.khoa));
  const diary = (date: string, status: 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN' | 'TU_CHOI', lines: { boqLineKey: string; quantity: string; wbsNodeId?: string }[], correctsDiaryId?: string) =>
    t.prisma.siteDiary.create({
      data: { projectId, contractId, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('nk-td'), correctsDiaryId: correctsDiaryId ?? null, workLines: { create: lines.map((l) => ({ projectId, boqLineKey: l.boqLineKey, quantity: l.quantity, wbsNodeId: l.wbsNodeId ?? null, description: 'Thi công (giả lập)' })) } },
    });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (tình hình tiến độ)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (tình hình tiến độ)');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (tình hình tiến độ)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-THTD-01', ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', thoiHanNgay: 120, benGiaoId: investor.id, benNhanId: self.id, giaTri: '4000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    const boq = async (maHieu: string, noiDung: string, khoiLuong: string) => (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, maHieu, noiDung, donVi: 'm3', khoiLuong, donGia: '2500000' }).expect(201)).body.lineKey as string;
    lineA = await boq('BT-M1', 'Bê tông mố M1', '400');
    lineB = await boq('BT-T1', 'Bê tông trụ T1', '600');
    lineC = await boq('DD-01', 'Đắp đất hố móng', '1000');
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-11-01' });
    wbsM1 = (await t.prisma.wbsNode.create({ data: { projectId, code: 'M1', name: 'Mố M1', kind: 'MO' } })).id;
    wbsM1a = (await t.prisma.wbsNode.create({ data: { projectId, code: 'M1-BE', name: 'Bệ mố M1', kind: 'CAU_KIEN', parentId: wbsM1 } })).id;
    wbsT1 = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T1', name: 'Trụ T1', kind: 'TRU' } })).id;
    milestoneTg1 = (await post(editor, `/hop-dong/${contractId}/moc`, { ma: 'TG1', ten: 'Xong gối cầu mố M1', loai: 'TRUNG_GIAN', ngayGoc: '2026-11-10' })).id;

    scheduleId = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ phần dưới (giả lập)', hopDongId: contractId })).id;
    const add = async (key: keyof typeof ids, body: object) => {
      ids[key] = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, body)).id;
    };
    await add('S', { ten: 'Kết cấu phần dưới', batDau: '2026-11-02', ketThuc: '2026-11-28' });
    await add('A', { ten: 'Bê tông mố M1', chaId: ids.S, batDau: '2026-11-02', ketThuc: '2026-11-14', hangMucId: wbsM1 });
    await add('B', { ten: 'Bê tông trụ T1', chaId: ids.S, batDau: '2026-11-16', ketThuc: '2026-11-28', hangMucId: wbsT1 });
    await add('C', { ten: 'Lắp gối cầu mố M1', batDau: '2026-11-09', ketThuc: '2026-11-14', cachTinh: 'NHAP_TAY', mocHopDongId: milestoneTg1 });
    await add('D1', { ten: 'Đắp đất mố M1', batDau: '2026-12-01', ketThuc: '2026-12-12', hangMucId: wbsM1 });
    await add('D2', { ten: 'Đắp đất trụ T1', batDau: '2026-12-01', ketThuc: '2026-12-12', hangMucId: wbsT1 });
    await put(chief, `/cong-viec-tien-do/${ids.A}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] });
    await put(chief, `/cong-viec-tien-do/${ids.B}/khoi-luong`, { dong: [{ dongBoqKey: lineB }] });
    await put(chief, `/cong-viec-tien-do/${ids.D1}/khoi-luong`, { dong: [{ dongBoqKey: lineC, khoiLuong: '300' }] });
    await put(chief, `/cong-viec-tien-do/${ids.D2}/khoi-luong`, { dong: [{ dongBoqKey: lineC, khoiLuong: '700' }] });
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: ids.A, viecSauId: ids.B });

    // Nhật ký: chỉ bản ĐÃ XÁC NHẬN được tính; bản đã có đính chính được xác nhận thì bản đính chính thay cho nó.
    await diary('2026-11-03', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '100' }]);
    const wrong = await diary('2026-11-04', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '40' }]);
    await diary('2026-11-04', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '20' }], wrong.id);
    await diary('2026-11-05', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '100' }, { boqLineKey: lineB, quantity: '60' }]);
    await diary('2026-11-06', 'NHAP', [{ boqLineKey: lineA, quantity: '50' }]);
    await diary('2026-11-07', 'CHO_XAC_NHAN', [{ boqLineKey: lineA, quantity: '50' }]);
    await diary('2026-11-09', 'TU_CHOI', [{ boqLineKey: lineA, quantity: '50' }]);
    await diary('2026-11-10', 'DA_XAC_NHAN', [{ boqLineKey: lineA, quantity: '250' }]);
    await diary('2026-11-12', 'DA_XAC_NHAN', [{ boqLineKey: lineC, quantity: '100', wbsNodeId: wbsM1a }, { boqLineKey: lineC, quantity: '200', wbsNodeId: wbsT1 }, { boqLineKey: lineC, quantity: '50' }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12 bài 5: % thực tế theo khối lượng chỉ tính nhật ký đã xác nhận (nháp, chờ xác nhận, bị từ chối không tính); tối đa 100%; việc tóm tắt bình quân theo thời lượng', async () => {
    const at5 = await progress('2026-11-05');
    expect(at5.soVoi).toEqual({ loai: 'KE_HOACH_HIEN_TAI', baseline: null });
    expect(at5.ghiChu).toContain('tuyến tính');
    // A: 100 + 20 (bản đính chính thay bản 40) + 100 = 220 / 400.
    expect(row(at5, 'A')).toMatchObject({ cachTinh: 'THEO_KHOI_LUONG', tyLeThucTePhanVan: 5500, tyLeKeHoachPhanVan: 3333, chenhLechPhanVan: 2167, mucCham: null, quaHan: false, khoiLuong: [{ dongBoqKey: lineA, keHoach: '400.0000', daXacNhan: '220.0000', khongPhanDinh: '0.0000', tyLePhanVan: 5500 }] });
    expect(row(at5, 'A').batDauThucTe).toBe('2026-11-03T00:00:00.000Z'); // tự lấy ngày nhật ký đầu tiên
    expect(row(at5, 'A').ketThucThucTe).toBeNull();
    expect(row(at5, 'A').duKienKetThuc).toBe('2026-11-12T00:00:00.000Z');
    expect(row(at5, 'B')).toMatchObject({ tyLeThucTePhanVan: 1000, tyLeKeHoachPhanVan: 0 });
    expect(row(at5, 'S')).toMatchObject({ loai: 'TOM_TAT', cachTinh: 'THEO_VIEC_CON', tyLeThucTePhanVan: 3250, tyLeKeHoachPhanVan: 1666 });
    // Toàn bản tiến độ: bình quân các việc gốc theo thời lượng (S 24, C 6, D1 11, D2 11 ngày làm việc).
    expect(at5.tongHop).toMatchObject({ tyLeThucTePhanVan: 1500, tyLeKeHoachPhanVan: 768, chenhLechPhanVan: 732 });

    // Đến 09/11 vẫn 220: nhật ký nháp 06/11, chờ xác nhận 07/11, bị từ chối 09/11 không được tính.
    expect(row(await progress('2026-11-09'), 'A')).toMatchObject({ tyLeThucTePhanVan: 5500, khoiLuong: [{ daXacNhan: '220.0000' }] });
    // 10/11: lũy kế 470 > 400 → tối đa 100%; ngày kết thúc thực tế tự lấy ngày đạt 100%.
    const at10 = await progress('2026-11-10');
    expect(row(at10, 'A')).toMatchObject({ tyLeThucTePhanVan: 10_000, ketThucThucTe: '2026-11-10T00:00:00.000Z', duKienKetThuc: null, khoiLuong: [{ daXacNhan: '470.0000', tyLePhanVan: 10_000 }] });
    expect(row(at10, 'S').tyLeThucTePhanVan).toBe(5500); // (100% + 10%) / 2
    // Người xem được dự án thì xem được; người ngoài dự án không thấy; không có số tiền.
    expect((await progress('2026-11-10', '', engineer)).congViec).toHaveLength(6);
    await api(t.app, outsider).get(`/tien-do/${scheduleId}/tinh-hinh`).expect(404);
    await api(t.app, chief).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=10-11-2026`).expect(400);
    // M12-10 thêm cột thành tiền (che như BOQ); đơn giá vẫn không trả về, và khi không có người xem (nhắc hạn) thì không có tiền.
    expect(JSON.stringify(at10)).not.toMatch(/donGia|2500000"/);
  });

  it('một dòng BOQ gắn hai công việc: nhật ký chia theo hạng mục; phần không phân định được có cảnh báo; phụ thuộc FS bị vi phạm theo thực tế chỉ cảnh báo', async () => {
    const at12 = await progress('2026-11-12');
    expect(row(at12, 'D1')).toMatchObject({ tyLeThucTePhanVan: 3333, khoiLuong: [{ keHoach: '300.0000', daXacNhan: '100.0000', khongPhanDinh: '50.0000' }] }); // nhật ký ghi hạng mục con của mố M1
    expect(row(at12, 'D2')).toMatchObject({ tyLeThucTePhanVan: 2857, khoiLuong: [{ keHoach: '700.0000', daXacNhan: '200.0000', khongPhanDinh: '50.0000' }] });
    expect(row(at12, 'D1').canhBao.join(' ')).toMatch(/gắn nhiều công việc; có 50\.0000 khối lượng nhật ký không phân định được/);
    expect(at12.canhBao.some((w) => w.startsWith('Đắp đất trụ T1: Dòng BOQ "DD-01" gắn nhiều công việc'))).toBe(true);
    // 05/11: B đã có khối lượng khi A (việc trước, FS) mới 55%.
    const at5 = await progress('2026-11-05');
    expect(at5.phuThuocViPham).toMatchObject([{ viecTruoc: 'Bê tông mố M1', viecSau: 'Bê tông trụ T1' }]);
    expect(at5.canhBao.join(' ')).toContain('"Bê tông trụ T1" đã có khối lượng khi "Bê tông mố M1" chưa xong (55%)');
    expect((await progress('2026-11-10')).phuThuocViPham).toEqual([]); // A đã xong
  });

  it('M12 bài 6: % kế hoạch theo ngày làm việc — bỏ Chủ nhật và ngày nghỉ của dự án; chênh lệch và mức cảnh báo đúng ngưỡng mặc định 10 và 20 điểm %', async () => {
    expect(row(await progress('2026-11-07'), 'A').tyLeKeHoachPhanVan).toBe(5000); // thứ Bảy: 6/12
    expect(row(await progress('2026-11-08'), 'A').tyLeKeHoachPhanVan).toBe(5000); // Chủ nhật
    await put(director, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: ['2026-11-04'] });
    expect(row(await progress('2026-11-07'), 'A').tyLeKeHoachPhanVan).toBe(4545); // 5/11
    await put(director, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: null });
    expect(row(await progress('2026-11-07'), 'A').tyLeKeHoachPhanVan).toBe(5000);

    // B (16/11–28/11, thực tế 10%): 17/11 kế hoạch 16,66% → chưa cảnh báo; 18/11 25% → vàng (chậm 15 điểm); 19/11 33,33% → đỏ.
    const b = async (ngay: string) => row(await progress(ngay), 'B');
    expect(await b('2026-11-17')).toMatchObject({ tyLeKeHoachPhanVan: 1666, chenhLechPhanVan: -666, mucCham: null });
    const yellow = await b('2026-11-18');
    expect(yellow).toMatchObject({ tyLeKeHoachPhanVan: 2500, chenhLechPhanVan: -1500, mucCham: 'VANG', quaHan: false });
    expect(yellow.canhBao).toEqual(['Chậm 15 điểm % so với kế hoạch (thực tế 10%, kế hoạch 25%).']);
    expect(await b('2026-11-19')).toMatchObject({ chenhLechPhanVan: -2333, mucCham: 'DO', quaHan: false });
    // Quá ngày kết thúc kế hoạch mà chưa 100%: đỏ.
    const late = await b('2026-11-30');
    expect(late).toMatchObject({ tyLeKeHoachPhanVan: 10_000, mucCham: 'DO', quaHan: true });
    expect(late.canhBao[0]).toBe('Đã quá ngày kết thúc kế hoạch 28/11/2026 mà mới đạt 10%.');
    const sum = (await progress('2026-11-19')).tongHop;
    expect(sum).toMatchObject({ soViecCham: 2, soViecChamDo: 2 }); // B (đỏ) và C (nhập tay, chưa ghi %, đã quá ngày)
  });

  it('M12 bài 7: việc gắn mốc hợp đồng M11 — kế hoạch kết thúc sau ngày hiện hành của mốc thì cảnh báo nguy cơ trễ; sau khi gia hạn được chấp thuận, cảnh báo tự hết', async () => {
    const before = row(await progress('2026-11-13'), 'C');
    expect(before.mocHopDong).toMatchObject({ id: milestoneTg1, ngayHienHanh: '2026-11-10T00:00:00.000Z', nguyCoTre: true });
    expect(before.canhBao.join(' ')).toContain('Có nguy cơ trễ mốc hợp đồng "Xong gối cầu mố M1": kế hoạch kết thúc 14/11/2026, sau ngày hiện hành của mốc 10/11/2026.');
    expect((await progress('2026-11-13')).tongHop.soMocNguyCoTre).toBe(1);

    const extension = await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: 'Gia hạn mốc gối cầu 5 ngày (giả lập)', nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: '2026-11-05', giaHan: [{ mocId: milestoneTg1, soNgay: 5 }], canCu: [] });
    await post(editor, `/thay-doi/${extension.id}/trinh-duyet`);
    await post(director, `/thay-doi/${extension.id}/duyet`);
    await post(editor, `/thay-doi/${extension.id}/gui`);
    // Chưa có quyết định: vẫn cảnh báo.
    expect(row(await progress('2026-11-13'), 'C').mocHopDong!.nguyCoTre).toBe(true);
    await post(editor, `/thay-doi/${extension.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-11-12', soVanBan: 'QĐ-GH-TG1' });

    const after = row(await progress('2026-11-13'), 'C');
    expect(after.mocHopDong).toMatchObject({ ngayHienHanh: '2026-11-15T00:00:00.000Z', nguyCoTre: false });
    expect(after.canhBao.join(' ')).not.toContain('nguy cơ trễ mốc');
    expect((await progress('2026-11-13')).tongHop.soMocNguyCoTre).toBe(0);
    // Xem lại tại ngày trước quyết định gia hạn: lúc đó mốc chưa được gia hạn nên vẫn là nguy cơ (truy theo ngày như M11).
    expect(row(await progress('2026-11-11'), 'C').mocHopDong).toMatchObject({ ngayHienHanh: '2026-11-10T00:00:00.000Z', nguyCoTre: true });
    // Kế hoạch lại trượt quá ngày hiện hành mới: cảnh báo trở lại; kéo về thì hết.
    await put(chief, `/cong-viec-tien-do/${ids.C}`, { ten: 'Lắp gối cầu mố M1', batDau: '2026-11-09', ketThuc: '2026-11-17' });
    expect(row(await progress('2026-11-13'), 'C').mocHopDong!.nguyCoTre).toBe(true);
    await put(chief, `/cong-viec-tien-do/${ids.C}`, { ten: 'Lắp gối cầu mố M1', batDau: '2026-11-09', ketThuc: '2026-11-14' });
    // Việc đã xong (ghi tay 100%) thì không còn nguy cơ dù ngày kế hoạch thế nào.
    await put(chief, `/cong-viec-tien-do/${ids.C}`, { ten: 'Lắp gối cầu mố M1', batDau: '2026-11-09', ketThuc: '2026-11-17' });
    await post(chief, `/cong-viec-tien-do/${ids.C}/phan-tram-tay`, { tyLePhanVan: 10_000, ngay: '2026-11-16' });
    expect(row(await progress('2026-11-16'), 'C')).toMatchObject({ tyLeThucTePhanVan: 10_000, mocHopDong: { nguyCoTre: false } });
    expect(row(await progress('2026-11-15'), 'C')).toMatchObject({ tyLeThucTePhanVan: 0, mocHopDong: { nguyCoTre: true } }); // % tay có hiệu lực từ ngày ghi
    await put(chief, `/cong-viec-tien-do/${ids.C}`, { ten: 'Lắp gối cầu mố M1', batDau: '2026-11-09', ketThuc: '2026-11-14' });
  });

  it('M12 bài 8 (phần so sánh): mặc định so với baseline đã duyệt mới nhất; chọn baseline nào thì % kế hoạch tính theo baseline đó; luôn chỉ rõ đang so với gì', async () => {
    const b0 = await post(chief, `/tien-do/${scheduleId}/baseline`, {});
    // Baseline chưa duyệt: mặc định vẫn so với kế hoạch hiện tại.
    expect((await progress('2026-11-18')).soVoi.loai).toBe('KE_HOACH_HIEN_TAI');
    await post(director, `/baseline-tien-do/${b0.id}/duyet`);
    // Kế hoạch mới: B lùi một tuần. Baseline 1 chụp theo kế hoạch mới, chưa duyệt.
    await put(chief, `/cong-viec-tien-do/${ids.B}`, { ten: 'Bê tông trụ T1', batDau: '2026-11-23', ketThuc: '2026-12-05' });
    const b1 = await post(chief, `/tien-do/${scheduleId}/baseline`, { lyDo: 'Lùi thi công trụ T1 một tuần (giả lập)' });

    const byDefault = await progress('2026-11-18');
    expect(byDefault.soVoi).toMatchObject({ loai: 'BASELINE', baseline: { id: b0.id, so: 0 } });
    expect(row(byDefault, 'B')).toMatchObject({
      batDau: '2026-11-23T00:00:00.000Z', baselineBatDau: '2026-11-16T00:00:00.000Z', baselineKetThuc: '2026-11-28T00:00:00.000Z', coTrongBaseline: true, lechKetThucNgay: 7,
      tyLeKeHoachPhanVan: 2500, chenhLechPhanVan: -1500, mucCham: 'VANG',
    });
    const byNew = await progress('2026-11-18', `&baselineId=${b1.id}`);
    expect(byNew.soVoi).toMatchObject({ loai: 'BASELINE', baseline: { id: b1.id, so: 1 } });
    expect(row(byNew, 'B')).toMatchObject({ baselineBatDau: '2026-11-23T00:00:00.000Z', lechKetThucNgay: 0, tyLeKeHoachPhanVan: 0, chenhLechPhanVan: 1000, mucCham: null });
    expect((await progress('2026-11-18', `&baselineId=${b0.id}`)).soVoi.baseline!.so).toBe(0);
    // Việc thêm sau khi chụp không có trong baseline: so theo ngày kế hoạch hiện tại của chính nó, có đánh dấu.
    const extra = await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Việc thêm sau baseline', batDau: '2026-11-16', ketThuc: '2026-11-21', cachTinh: 'NHAP_TAY' });
    expect((await progress('2026-11-18')).congViec.find((c) => c.id === extra.id)).toMatchObject({ coTrongBaseline: false, baselineBatDau: null, lechKetThucNgay: null, tyLeKeHoachPhanVan: 5000 });
    await api(t.app, chief).delete(`/cong-viec-tien-do/${extra.id}`).expect(200);
    // Baseline không thuộc bản tiến độ này: không tìm thấy.
    const other = await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Bản khác (giả lập)', hopDongId: contractId });
    await post(chief, `/tien-do/${other.id}/cong-viec`, { ten: 'Việc khác', batDau: '2026-11-02', ketThuc: '2026-11-03' });
    const foreign = await post(chief, `/tien-do/${other.id}/baseline`, {});
    await api(t.app, chief).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=2026-11-18&baselineId=${foreign.id}`).expect(404);
    await api(t.app, chief).get(`/tien-do/${scheduleId}/tinh-hinh?ngay=2026-11-18&baselineId=khong-phai-ma`).expect(404);
  });

  it('nhắc hạn loại TIEN_DO: chỉ bản tiến độ đang dùng; việc chậm và nguy cơ trễ mốc thành mục nhắc; khóa đổi khi mức chậm đổi (không nhắc trùng trong cùng mức); chỉ người của dự án thấy', async () => {
    expect(await board(chief, '2026-11-18')).toEqual([]); // bản tiến độ còn nháp
    await post(director, `/tien-do/${scheduleId}/dat-dang-dung`);

    // 18/11 (so với baseline 0 đã duyệt): B chậm mức vàng, hạn theo baseline 28/11 — còn 10 ngày, mốc nhắc 15.
    const at18 = await board(chief, '2026-11-18');
    const b18 = at18.find((i) => i.id === ids.B)!;
    expect(b18).toMatchObject({ loai: 'TIEN_DO', duAnId: projectId, hetHan: '2026-11-28T00:00:00.000Z', khoa: `TIEN_DO:${ids.B}:VANG:MOC-15`, muc: { kind: 'MOC', moc: 15, daysLeft: 10 } });
    expect(b18.moTa).toBe('Công việc "Bê tông trụ T1" (Tiến độ phần dưới (giả lập)) chậm 15 điểm % (thực tế 10%, kế hoạch 25%)');
    expect(at18.filter((i) => i.id === ids.A)).toEqual([]); // A đã xong
    expect(at18.every((i) => i.id !== ids.S)).toBe(true); // việc tóm tắt không nhắc riêng
    // 19/11: sang mức đỏ → khóa khác (được nhắc lại một lần); 30/11 và 01/12: quá ngày kết thúc → cùng một khóa.
    expect((await board(chief, '2026-11-19')).find((i) => i.id === ids.B)!.khoa).toBe(`TIEN_DO:${ids.B}:DO:MOC-15`);
    const late1 = (await board(chief, '2026-11-30')).find((i) => i.id === ids.B)!;
    const late2 = (await board(chief, '2026-12-01')).find((i) => i.id === ids.B)!;
    expect(late1).toMatchObject({ khoa: `TIEN_DO:${ids.B}:QUA_NGAY:QUA_HAN`, muc: { kind: 'QUA_HAN', daysLeft: -2 } });
    expect(late2.khoa).toBe(late1.khoa);
    expect(late1.moTa).toContain('quá ngày kết thúc kế hoạch, mới đạt 10%');

    // 11/11 (trước quyết định gia hạn 12/11): việc C có nguy cơ trễ mốc hợp đồng → mục riêng, hạn là ngày hiện hành của mốc.
    const risk = (await board(chief, '2026-11-11')).filter((i) => i.id === ids.C);
    expect(risk.map((i) => i.khoa).sort()).toEqual([`TIEN_DO:${ids.C}:DO:MOC-7`, `TIEN_DO:${ids.C}:MOC_HOP_DONG:QUA_HAN`].sort());
    expect(risk.find((i) => i.khoa.includes('MOC_HOP_DONG'))).toMatchObject({ hetHan: '2026-11-10T00:00:00.000Z', moTa: 'Công việc "Lắp gối cầu mố M1" (Tiến độ phần dưới (giả lập)) có nguy cơ trễ mốc hợp đồng "Xong gối cầu mố M1" (ngày hiện hành 10/11/2026)' });
    expect((await board(chief, '2026-11-13')).some((i) => i.khoa.includes('MOC_HOP_DONG'))).toBe(false); // đã gia hạn

    // Việc chậm còn xa hạn hơn mốc nhắc lớn nhất vẫn được nhắc (theo nấc 30 ngày).
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Việc dài chậm sớm', batDau: '2026-11-02', ketThuc: '2027-02-27', cachTinh: 'NHAP_TAY' });
    const far = (await board(chief, '2026-12-14')).find((i) => i.moTa.includes('Việc dài chậm sớm'))!;
    expect(far.muc).toEqual({ kind: 'MOC', moc: 90, daysLeft: 75 });

    // Ai xem được dự án thì thấy (tiến độ không có số tiền); người ngoài dự án không thấy; đếm theo loại; có trong danh sách loại.
    expect((await board(engineer, '2026-11-18')).map((i) => i.khoa)).toEqual((await board(chief, '2026-11-18')).map((i) => i.khoa));
    const mine = (await api(t.app, chief).get(`/nhac-han?ngay=2026-11-18&duAnId=${projectId}`).expect(200)).body as { cacLoai: string[]; tongHop: { theoLoai: Record<string, { quaHan: number; sapDenHan: number }> }; muc: Item[] };
    expect(mine.cacLoai).toContain('TIEN_DO');
    expect(mine.tongHop.theoLoai.TIEN_DO).toEqual({ quaHan: mine.muc.filter((i) => i.loai === 'TIEN_DO' && i.muc.kind === 'QUA_HAN').length, sapDenHan: mine.muc.filter((i) => i.loai === 'TIEN_DO' && i.muc.kind === 'MOC').length });
    expect(((await api(t.app, outsider).get('/nhac-han?ngay=2026-11-18&loai=TIEN_DO').expect(200)).body.muc as Item[]).filter((i) => i.duAnId === projectId)).toEqual([]);
    // Lưu trữ bản tiến độ: hết nhắc.
    await post(director, `/tien-do/${scheduleId}/luu-tru`);
    expect(await board(chief, '2026-11-18')).toEqual([]);
  });
});

// M12-1 (docs/48 mục 3.1, 4.4 phần dữ liệu, 5): tiến độ thi công — bản tiến độ, công việc dạng cây, dòng khối lượng, phụ thuộc,
// baseline, lịch làm việc cấu hình, quyền TIEN_DO_SUA / TIEN_DO_DUYET. Mục 7: phần dữ liệu của bài 8 (baseline) và phần lịch làm
// việc của bài 6 (bỏ Chủ nhật và ngày nghỉ cấu hình), phần quyền xem của bài 12. Không có quy tắc pháp lý nào ở việc này.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  baselineName, calendarOf, checkDependency, createsCycle, DEFAULT_SCHEDULE_CONFIG, defaultProgressMode, descendantIds, outline, progressModeAllowed, rollupDates, scheduleConfigOf,
  shiftWorkdays, taskDuration, workdaysBetween,
} from '../../app/server/src/schedule/schedule-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

describe('M12-1: hàm thuần của tiến độ', () => {
  const calendar = calendarOf(DEFAULT_SCHEDULE_CONFIG);

  it('M12 bài 6 (phần lịch): thời lượng tính theo ngày làm việc — bỏ Chủ nhật và ngày nghỉ cấu hình; ngày nghỉ riêng của dự án thay danh sách chung', () => {
    // 01/11/2026 là Chủ nhật; mặc định làm thứ Hai đến thứ Bảy.
    expect(workdaysBetween(calendar, day('2026-11-02'), day('2026-11-14'))).toBe(12);
    expect(workdaysBetween(calendar, day('2026-11-01'), day('2026-11-01'))).toBe(0);
    expect(workdaysBetween(calendar, day('2026-11-14'), day('2026-11-02'))).toBe(0);
    const withHoliday = calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-10'] });
    expect(workdaysBetween(withHoliday, day('2026-11-02'), day('2026-11-14'))).toBe(11);
    // Dự án ghi đè: danh sách của dự án THAY danh sách chung (kể cả khi rỗng).
    expect(workdaysBetween(calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-10'] }, []), day('2026-11-02'), day('2026-11-14'))).toBe(12);
    expect(workdaysBetween(calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-10'] }, ['2026-11-03', '2026-11-04']), day('2026-11-02'), day('2026-11-14'))).toBe(10);
    // Làm cả tuần thì Chủ nhật cũng tính.
    expect(workdaysBetween(calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayLamViec: [0, 1, 2, 3, 4, 5, 6] }), day('2026-11-01'), day('2026-11-07'))).toBe(7);
    expect(taskDuration(calendar, { kind: 'MOC', plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-02') })).toBe(0);
    expect(taskDuration(calendar, { kind: 'CONG_VIEC', plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-02') })).toBe(1);
  });

  it('dời theo ngày làm việc: qua Chủ nhật, qua ngày nghỉ, lùi; lịch bất thường không làm treo', () => {
    expect(iso(shiftWorkdays(calendar, day('2026-11-07'), 0))).toBe('2026-11-07');
    expect(iso(shiftWorkdays(calendar, day('2026-11-07'), 1))).toBe('2026-11-09');
    expect(iso(shiftWorkdays(calendar, day('2026-11-07'), 3))).toBe('2026-11-11');
    expect(iso(shiftWorkdays(calendar, day('2026-11-09'), -1))).toBe('2026-11-07');
    expect(iso(shiftWorkdays(calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-11-10'] }), day('2026-11-07'), 3))).toBe('2026-11-12');
    expect(shiftWorkdays({ workdays: new Set(), holidays: new Set() }, day('2026-11-07'), 2)).toBeInstanceOf(Date);
  });

  it('cấu hình tiến độ: thiếu hoặc hỏng thì dùng mặc định (thứ Hai đến thứ Bảy, ngưỡng 10 và 20 điểm %); ngày nghỉ trùng được gộp, xếp tăng dần', () => {
    expect(scheduleConfigOf(null)).toEqual(DEFAULT_SCHEDULE_CONFIG);
    expect(scheduleConfigOf({ ngayLamViec: [] })).toEqual(DEFAULT_SCHEDULE_CONFIG);
    expect(scheduleConfigOf({ nguongChamVangDiem: 30, nguongChamDoDiem: 20 })).toEqual(DEFAULT_SCHEDULE_CONFIG); // đỏ nhỏ hơn vàng: hỏng
    expect(scheduleConfigOf({ ngayNghi: ['2027-01-01', '2026-09-02', '2027-01-01'], ngayLamViec: [5, 1, 1] })).toMatchObject({ ngayNghi: ['2026-09-02', '2027-01-01'], ngayLamViec: [1, 5], nguongChamVangDiem: 10 });
    expect(scheduleConfigOf({ ngayNghi: ['2026-02-30'] })).toEqual(DEFAULT_SCHEDULE_CONFIG); // ngày không tồn tại
  });

  it('cây công việc: xếp cha trước con, đánh số 1.2.3, tìm hậu duệ; ngày việc tóm tắt lấy theo việc con (nhiều cấp)', () => {
    const t = (id: string, parentId: string | null, sortOrder: number, start: string, end: string) => ({ id, parentId, sortOrder, plannedStart: day(start), plannedEnd: day(end) });
    const tasks = [t('b', null, 1, '2026-12-01', '2026-12-05'), t('a2', 'a', 1, '2026-11-10', '2026-11-20'), t('a', null, 0, '2026-01-01', '2026-01-02'), t('a1', 'a', 0, '2026-11-02', '2026-11-07'), t('a2x', 'a2', 0, '2026-11-12', '2026-11-25')];
    expect(outline(tasks).map((r) => `${r.number}:${r.task.id}:${r.level}`)).toEqual(['1:a:1', '1.1:a1:2', '1.2:a2:2', '1.2.1:a2x:3', '2:b:1']);
    expect([...descendantIds(tasks, 'a')].sort()).toEqual(['a1', 'a2', 'a2x']);
    expect(descendantIds(tasks, 'b').size).toBe(0);
    const spans = rollupDates(tasks);
    expect([...spans.keys()].sort()).toEqual(['a', 'a2']);
    expect(iso(spans.get('a2')!.start)).toBe('2026-11-12');
    expect(iso(spans.get('a2')!.end)).toBe('2026-11-25');
    expect(iso(spans.get('a')!.start)).toBe('2026-11-02');
    expect(iso(spans.get('a')!.end)).toBe('2026-11-25');
  });

  it('phụ thuộc: phát hiện vòng lặp; kiểm FS, SS, FF, SF theo ngày kế hoạch với độ trễ dương và âm (ngày làm việc); việc trước là mốc', () => {
    const deps = [{ predecessorId: 'a', successorId: 'b' }, { predecessorId: 'b', successorId: 'c' }];
    expect(createsCycle(deps, 'c', 'a')).toBe(true);
    expect(createsCycle(deps, 'a', 'a')).toBe(true);
    expect(createsCycle(deps, 'a', 'c')).toBe(false);
    expect(createsCycle(deps, 'c', 'd')).toBe(false);

    const pred = { kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07') }; // kết thúc thứ Bảy
    const succ = (start: string, end: string) => ({ plannedStart: day(start), plannedEnd: day(end) });
    const fs = checkDependency(calendar, pred, succ('2026-11-09', '2026-11-14'), 'FS', 0);
    expect([iso(fs.earliest), fs.violated]).toEqual(['2026-11-09', false]); // thứ Hai kế tiếp
    expect(checkDependency(calendar, pred, succ('2026-11-07', '2026-11-14'), 'FS', 0).violated).toBe(true);
    const fsLag = checkDependency(calendar, pred, succ('2026-11-10', '2026-11-14'), 'FS', 2);
    expect([iso(fsLag.earliest), fsLag.violated]).toEqual(['2026-11-11', true]);
    expect(iso(checkDependency(calendar, pred, succ('2026-11-07', '2026-11-14'), 'FS', -1).earliest)).toBe('2026-11-07'); // gối đầu một ngày
    expect(checkDependency(calendar, pred, succ('2026-11-07', '2026-11-14'), 'FS', -1).violated).toBe(false);
    const ss = checkDependency(calendar, pred, succ('2026-11-03', '2026-11-14'), 'SS', 2);
    expect([iso(ss.earliest), ss.violated]).toEqual(['2026-11-04', true]);
    const ff = checkDependency(calendar, pred, succ('2026-11-02', '2026-11-06'), 'FF', 0);
    expect([iso(ff.earliest), ff.violated]).toEqual(['2026-11-07', true]);
    expect(checkDependency(calendar, pred, succ('2026-10-20', '2026-11-02'), 'SF', 0).violated).toBe(false);
    expect(checkDependency(calendar, pred, succ('2026-10-20', '2026-10-31'), 'SF', 0).violated).toBe(true);
    const milestone = { kind: 'MOC' as const, plannedStart: day('2026-11-07'), plannedEnd: day('2026-11-07') };
    expect(iso(checkDependency(calendar, milestone, succ('2026-11-07', '2026-11-14'), 'FS', 0).earliest)).toBe('2026-11-07');
  });

  it('cách lấy % thực tế mặc định và hợp lệ theo loại việc; tên baseline mặc định', () => {
    expect([defaultProgressMode('TOM_TAT'), defaultProgressMode('CONG_VIEC'), defaultProgressMode('MOC')]).toEqual(['THEO_VIEC_CON', 'THEO_KHOI_LUONG', 'NHAP_TAY']);
    expect(progressModeAllowed('TOM_TAT', 'THEO_KHOI_LUONG')).toBe(false);
    expect(progressModeAllowed('CONG_VIEC', 'THEO_VIEC_CON')).toBe(false);
    expect(progressModeAllowed('MOC', 'THEO_KHOI_LUONG')).toBe(false);
    expect(progressModeAllowed('MOC', 'NHAP_TAY') && progressModeAllowed('TOM_TAT', 'NHAP_TAY') && progressModeAllowed('CONG_VIEC', 'THEO_KHOI_LUONG')).toBe(true);
    expect(baselineName(0)).toBe('Baseline 0');
  });
});

describe.skipIf(!hasDatabase)('M12-1: tiến độ thi công — dữ liệu và API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let editor: TestUser;
  let contractId: string;
  let otherContractId: string;
  let lineA: string;
  let lineB: string;
  let completion: string;
  let wbsId: string;
  let scheduleId: string;
  let summaryId: string;
  let taskA: string;
  let taskB: string;
  let milestoneTask: string;

  type TaskView = { id: string; taskKey: string; ma: string; maWbs: string | null; ten: string; chaId: string | null; cap: number; loai: string; batDau: string; ketThuc: string; thoiLuongNgay: number; cachTinh: string; tyLeTayPhanVan: number | null; hangMucId: string | null; mocHopDongId: string | null; khoiLuong: { dongBoqKey: string; khoiLuong: string; maDong: string | null }[]; canhBao?: string[] };
  type ScheduleView = { id: string; ten: string; trangThai: string; hopDongId: string | null; lich: { ngayLamViec: number[]; ngayNghi: string[]; nguonNgayNghi: string }; congViec: TaskView[]; phuThuoc: { id: string; viecTruocId: string; viecSauId: string; kieu: string; doTre: number; ngaySomNhat: string; viPham: boolean }[]; baseline: { id: string; so: number; ten: string; trangThai: string }[]; canhBao: string[] };
  const call = async (user: TestUser, method: 'post' | 'put' | 'delete' | 'get', url: string, body: object | undefined, status: number) => {
    const res = method === 'get' || method === 'delete' ? await api(t.app, user)[method](url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call(user, 'post', url, body, status);
  const put = (user: TestUser, url: string, body?: object, status = 200) => call(user, 'put', url, body, status);
  const del = (user: TestUser, url: string, status = 200) => call(user, 'delete', url, undefined, status);
  const get = (user: TestUser, url: string, status = 200) => call(user, 'get', url, undefined, status);
  const view = async (id = scheduleId, user = chief) => (await get(user, `/tien-do/${id}`)) as ScheduleView;
  const taskOf = async (id: string) => (await view()).congViec.find((c) => c.id === id)!;
  const task = (ten: string, batDau: string, ketThuc: string, extra: object = {}) => ({ ten, batDau, ketThuc, ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (tiến độ)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (tiến độ)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }, { role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (tiến độ)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-TD-01', ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', thoiHanNgay: 120, benGiaoId: investor.id, benNhanId: self.id, giaTri: '4000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    const boq = async (maHieu: string, noiDung: string, khoiLuong: string) => (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, maHieu, noiDung, donVi: 'm3', khoiLuong, donGia: '2500000' }).expect(201)).body.lineKey as string;
    lineA = await boq('BT-M1', 'Bê tông mố M1 C30', '400');
    lineB = await boq('BT-T1', 'Bê tông thân trụ T1 C30', '600');
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-11-01' });
    completion = ((await get(chief, `/hop-dong/${contractId}/moc`)).moc as { id: string; ma: string }[]).find((m) => m.ma === 'HT')!.id;
    const other = await createContractViaApi(t.app, editor, otherProjectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-TD-KHAC', ngayKy: '2026-10-20', ngayHieuLuc: '2026-11-01', thoiHanNgay: 90, benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Phần đường', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    otherContractId = other.id;
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'M1', name: 'Mố M1 (giả lập)', kind: 'MO' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12 bài 12 (phần tiến độ): chỉ huy trưởng lập bản tiến độ; người xem được dự án đều xem được và không có số tiền nào; người không có quyền không sửa được; người ngoài dự án không thấy', async () => {
    await post(engineer, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ thi công cầu (giả lập)', hopDongId: contractId }, 403);
    await post(accountant, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ thi công cầu (giả lập)' }, 403);
    await post(chief, `/du-an/${projectId}/tien-do`, { ten: ' ' }, 400);
    await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Sai hợp đồng', hopDongId: otherContractId }, 404); // hợp đồng dự án khác: không thấy
    const created = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ thi công cầu (giả lập)', hopDongId: contractId })) as ScheduleView;
    expect(created).toMatchObject({ trangThai: 'NHAP', hopDongId: contractId, congViec: [], phuThuoc: [], baseline: [], lich: { ngayLamViec: [1, 2, 3, 4, 5, 6], nguonNgayNghi: 'CHUNG' } });
    scheduleId = created.id;

    expect((await get(engineer, `/tien-do/${scheduleId}`)).ten).toBe('Tiến độ thi công cầu (giả lập)');
    expect(await get(accountant, `/du-an/${projectId}/tien-do`)).toMatchObject([{ id: scheduleId, soHopDong: 'HĐ-TD-01', soCongViec: 0, batDau: null, baselineDaDuyetMoiNhat: null }]);
    await post(engineer, `/tien-do/${scheduleId}/cong-viec`, task('Việc lén', '2026-11-02', '2026-11-03'), 403);
    await get(outsider, `/tien-do/${scheduleId}`, 404);
    await get(outsider, `/du-an/${projectId}/tien-do`, 404);
    await post(outsider, `/tien-do/${scheduleId}/cong-viec`, task('Việc lén', '2026-11-02', '2026-11-03'), 404);
    expect(JSON.stringify(created)).not.toMatch(/donGia|thanhTien|giaTri/);
  });

  it('công việc dạng cây: việc có việc con tự thành việc tóm tắt, ngày lấy theo việc con; thời lượng theo ngày làm việc; mã theo cây khi không ghi mã; mốc có thời lượng 0', async () => {
    const summary = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Thi công mố M1', '2026-11-02', '2026-11-03', { hangMucId: wbsId }))) as TaskView;
    expect(summary).toMatchObject({ loai: 'CONG_VIEC', cachTinh: 'THEO_KHOI_LUONG', ma: '1', maWbs: null, cap: 1, thoiLuongNgay: 2, hangMucId: wbsId });
    expect(summary.canhBao!.join(' ')).toContain('chưa gắn dòng BOQ');
    summaryId = summary.id;

    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Kết thúc trước bắt đầu', '2026-11-10', '2026-11-05'), 400);
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Thiếu ngày kết thúc', batDau: '2026-11-10' }, 400);
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Sai cha', '2026-11-02', '2026-11-03', { chaId: '00000000-0000-4000-8000-000000000001' }), 400);
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Sai hạng mục', '2026-11-02', '2026-11-03', { hangMucId: '00000000-0000-4000-8000-000000000001' }), 400);
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Sai cách tính', '2026-11-02', '2026-11-03', { cachTinh: 'THEO_VIEC_CON' }), 400);
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Ngày thực tế tương lai', '2026-11-02', '2026-11-03', { batDauThucTe: '2999-01-01' }), 400);

    const a = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Đổ bê tông bệ mố', '2026-11-02', '2026-11-07', { chaId: summaryId, ma: 'M1.BT1', gang: true, maNgoai: '12' }))) as TaskView;
    const b = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Đổ bê tông thân mố', '2026-11-09', '2026-11-21', { chaId: summaryId }))) as TaskView;
    taskA = a.id;
    taskB = b.id;
    expect(a).toMatchObject({ ma: 'M1.BT1', maWbs: 'M1.BT1', cap: 2, chaId: summaryId, thoiLuongNgay: 6, loai: 'CONG_VIEC' });
    expect(b).toMatchObject({ ma: '1.2', cap: 2, thoiLuongNgay: 12 });
    const milestone = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Hoàn thành mố M1', loai: 'MOC', batDau: '2026-11-21', mocHopDongId: completion })) as TaskView;
    milestoneTask = milestone.id;
    expect(milestone).toMatchObject({ loai: 'MOC', thoiLuongNgay: 0, cachTinh: 'NHAP_TAY', ma: '2', mocHopDongId: completion });
    expect(milestone.ketThuc).toBe(milestone.batDau);

    const rolled = await taskOf(summaryId);
    expect(rolled).toMatchObject({ loai: 'TOM_TAT', cachTinh: 'THEO_VIEC_CON', thoiLuongNgay: 18 });
    expect([rolled.batDau.slice(0, 10), rolled.ketThuc.slice(0, 10)]).toEqual(['2026-11-02', '2026-11-21']);
    expect((await view()).congViec.map((c) => c.ma)).toEqual(['1', 'M1.BT1', '1.2', '2']);

    // Sửa việc con: việc tóm tắt đổi ngày theo; không việc nào khác bị dời.
    await put(chief, `/cong-viec-tien-do/${taskB}`, task('Đổ bê tông thân mố', '2026-11-09', '2026-11-28'));
    expect((await taskOf(summaryId)).ketThuc.slice(0, 10)).toBe('2026-11-28');
    expect((await taskOf(milestoneTask)).batDau.slice(0, 10)).toBe('2026-11-21');
    // Không chuyển việc vào chính nó hoặc vào việc con của nó; mốc không có việc con; việc có con không thành mốc.
    await put(chief, `/cong-viec-tien-do/${summaryId}`, task('Thi công mố M1', '2026-11-02', '2026-11-03', { chaId: taskA }), 400);
    await put(chief, `/cong-viec-tien-do/${taskA}`, task('Đổ bê tông bệ mố', '2026-11-02', '2026-11-07', { chaId: milestoneTask }), 400);
    await put(chief, `/cong-viec-tien-do/${summaryId}`, { ten: 'Thi công mố M1', loai: 'MOC', batDau: '2026-11-02' }, 400);
    // Việc tóm tắt không xóa được khi còn việc con.
    await del(chief, `/cong-viec-tien-do/${summaryId}`, 409);
    // Thêm rồi xóa một việc con duy nhất của việc khác: việc đó thành tóm tắt rồi trở lại công việc thường.
    const temp = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Ván khuôn bệ mố', '2026-11-02', '2026-11-07', { chaId: taskA }))) as TaskView;
    expect((await taskOf(taskA)).loai).toBe('TOM_TAT');
    expect(await del(chief, `/cong-viec-tien-do/${temp.id}`)).toEqual({ daXoa: true });
    expect(await taskOf(taskA)).toMatchObject({ loai: 'CONG_VIEC', cachTinh: 'THEO_KHOI_LUONG', ma: 'M1.BT1' });
  });

  it('mốc hợp đồng M11 chỉ gắn vào: mốc phải thuộc hợp đồng của bản tiến độ', async () => {
    const foreign = ((await get(editor, `/hop-dong/${otherContractId}/moc`)).moc as { id: string }[])[0].id;
    await put(chief, `/cong-viec-tien-do/${milestoneTask}`, { ten: 'Hoàn thành mố M1', loai: 'MOC', batDau: '2026-11-21', mocHopDongId: foreign }, 400);
    expect((await put(chief, `/cong-viec-tien-do/${milestoneTask}`, { ten: 'Hoàn thành mố M1', loai: 'MOC', batDau: '2026-11-21', mocHopDongId: null })) as TaskView).toMatchObject({ mocHopDongId: null });
    expect((await put(chief, `/cong-viec-tien-do/${milestoneTask}`, { ten: 'Hoàn thành mố M1', loai: 'MOC', batDau: '2026-11-21', mocHopDongId: completion })) as TaskView).toMatchObject({ mocHopDongId: completion });
  });

  it('dòng khối lượng: mặc định lấy khối lượng BOQ hiện hành khi dòng chỉ gắn một công việc; dòng đã gắn việc khác thì phải ghi khối lượng; vượt khối lượng hợp đồng chỉ cảnh báo', async () => {
    const first = (await put(chief, `/cong-viec-tien-do/${taskA}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] })) as TaskView;
    expect(first.khoiLuong).toMatchObject([{ dongBoqKey: lineA, khoiLuong: '400.0000' }]);
    expect(first.canhBao!.join(' ')).not.toContain('"Đổ bê tông bệ mố" lấy %');

    await put(chief, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] }, 400); // đã gắn việc khác: phải ghi số
    await put(chief, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [{ dongBoqKey: '00000000-0000-4000-8000-000000000002', khoiLuong: '5' }] }, 400);
    await put(chief, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [{ dongBoqKey: lineB, khoiLuong: '0' }] }, 400);
    await put(chief, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [{ dongBoqKey: lineB }, { dongBoqKey: lineB, khoiLuong: '5' }] }, 400);
    await put(chief, `/cong-viec-tien-do/${summaryId}/khoi-luong`, { dong: [{ dongBoqKey: lineB }] }, 409); // việc tóm tắt
    await put(chief, `/cong-viec-tien-do/${milestoneTask}/khoi-luong`, { dong: [{ dongBoqKey: lineB }] }, 409); // mốc
    await put(engineer, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [] }, 403);

    const second = (await put(chief, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [{ dongBoqKey: lineB }, { dongBoqKey: lineA, khoiLuong: '50,5' }] })) as TaskView;
    expect(second.khoiLuong.map((q) => [q.dongBoqKey, q.khoiLuong]).sort()).toEqual([[lineA, '50.5000'], [lineB, '600.0000']].sort());
    expect(second.canhBao!.some((w) => w.includes('lớn hơn khối lượng hợp đồng') && w.includes('450.5000') && w.includes('400.0000'))).toBe(true);
    // Sửa lại cho vừa: hết cảnh báo. Ghi lại là ghi toàn bộ.
    const fixed = (await put(chief, `/cong-viec-tien-do/${taskB}/khoi-luong`, { dong: [{ dongBoqKey: lineB }] })) as TaskView;
    expect(fixed.khoiLuong).toHaveLength(1);
    expect(fixed.canhBao!.some((w) => w.includes('lớn hơn khối lượng hợp đồng'))).toBe(false);
    // Việc đang gắn dòng khối lượng thì không nhận việc con, không đổi thành mốc.
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Việc con sai chỗ', '2026-11-02', '2026-11-03', { chaId: taskA }), 400);
    await put(chief, `/cong-viec-tien-do/${taskA}`, { ten: 'Đổ bê tông bệ mố', loai: 'MOC', batDau: '2026-11-02' }, 400);

    // Bản tiến độ không gắn hợp đồng: không gắn được dòng BOQ.
    const loose = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ chuẩn bị (giả lập, không gắn hợp đồng)' })) as ScheduleView;
    const looseTask = (await post(chief, `/tien-do/${loose.id}/cong-viec`, task('Dựng lán trại', '2026-11-02', '2026-11-05'))) as TaskView;
    await put(chief, `/cong-viec-tien-do/${looseTask.id}/khoi-luong`, { dong: [{ dongBoqKey: lineA }] }, 409);
    expect(await del(chief, `/tien-do/${loose.id}`)).toEqual({ daXoa: true });
    await get(chief, `/tien-do/${loose.id}`, 404);
  });

  it('phụ thuộc: kiểu và độ trễ; chặn vòng lặp, trùng, tự phụ thuộc, việc tóm tắt với việc con; vi phạm ngày chỉ cảnh báo và không dời việc nào', async () => {
    type Dep = ScheduleView['phuThuoc'][number];
    const dep = (await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskA, viecSauId: taskB })) as Dep;
    expect(dep).toMatchObject({ kieu: 'FS', doTre: 0, viPham: false }); // A xong thứ Bảy 07/11, B bắt đầu thứ Hai 09/11
    expect(dep.ngaySomNhat.slice(0, 10)).toBe('2026-11-09');
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskA, viecSauId: taskB, kieu: 'SS' }, 409); // đã có
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskB, viecSauId: taskA }, 409); // vòng lặp
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskA, viecSauId: taskA }, 400);
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: summaryId, viecSauId: taskA }, 400);
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskA, viecSauId: '00000000-0000-4000-8000-000000000003' }, 400);
    await post(engineer, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskB, viecSauId: milestoneTask }, 403);
    const toMilestone = (await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskB, viecSauId: milestoneTask, kieu: 'FF', doTre: 0 })) as Dep;
    expect(toMilestone.viPham).toBe(true); // B kết thúc 28/11, mốc đang để 21/11
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: milestoneTask, viecSauId: taskA }, 409); // vòng lặp qua ba việc

    const lagged = (await put(chief, `/phu-thuoc-tien-do/${dep.id}`, { kieu: 'FS', doTre: 2 })) as Dep;
    expect(lagged).toMatchObject({ doTre: 2, viPham: true });
    expect(lagged.ngaySomNhat.slice(0, 10)).toBe('2026-11-11');
    const after = await view();
    expect(after.canhBao.filter((w) => w.startsWith('Phụ thuộc bị vi phạm'))).toHaveLength(2);
    expect(after.canhBao.some((w) => w.includes('"Đổ bê tông thân mố" phải chờ "Đổ bê tông bệ mố"') && w.includes('11/11/2026'))).toBe(true);
    expect(after.congViec.find((c) => c.id === taskB)!.batDau.slice(0, 10)).toBe('2026-11-09'); // không tự dời

    await put(chief, `/phu-thuoc-tien-do/${dep.id}`, { kieu: 'FS', doTre: 0 });
    expect(await del(chief, `/phu-thuoc-tien-do/${toMilestone.id}`)).toEqual({ daXoa: true });
    await put(chief, `/cong-viec-tien-do/${milestoneTask}`, { ten: 'Hoàn thành mố M1', loai: 'MOC', batDau: '2026-11-28' });
    expect((await view()).canhBao.filter((w) => w.startsWith('Phụ thuộc bị vi phạm'))).toEqual([]);
    await get(outsider, `/tien-do/${scheduleId}`, 404);
  });

  it('% thực tế nhập tay: chỉ cho việc có cách lấy % là nhập tay; mỗi lần ghi lưu một dòng lịch sử; không ghi ngày tương lai', async () => {
    await post(chief, `/cong-viec-tien-do/${taskA}/phan-tram-tay`, { tyLePhanVan: 2500 }, 409); // đang theo khối lượng
    await post(chief, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`, { tyLePhanVan: 10_001 }, 400);
    await post(chief, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`, { tyLePhanVan: 5000, ngay: '2999-01-01' }, 400);
    await post(engineer, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`, { tyLePhanVan: 5000 }, 403);
    await post(chief, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`, { tyLePhanVan: 0, ngay: '2026-11-20', ghiChu: 'Chưa đạt' });
    expect((await post(chief, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`, { tyLePhanVan: 10_000, ngay: '2026-11-26' })) as TaskView).toMatchObject({ tyLeTayPhanVan: 10_000 });
    const history = (await get(engineer, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`)) as { tyLePhanVan: number; ghiChu: string | null }[];
    expect(history.map((h) => h.tyLePhanVan).sort((x, y) => x - y)).toEqual([0, 10_000]);
    expect(history.find((h) => h.tyLePhanVan === 0)!.ghiChu).toBe('Chưa đạt');
    await get(outsider, `/cong-viec-tien-do/${milestoneTask}/phan-tram-tay`, 404);
  });

  it('M12 bài 8 (phần dữ liệu): người chụp baseline không tự duyệt; baseline đã duyệt không sửa, không xóa; baseline sau phải có lý do; căn cứ phải là gia hạn đã chấp thuận; baseline giữ ngày lúc chụp', async () => {
    type Baseline = { id: string; so: number; ten: string; trangThai: string; nguoiChupId: string; nguoiDuyetId: string | null; lyDo: string | null; thayDoiCanCuId: string | null; thayDoiCanCu: { so: string } | null; dong: { taskKey: string; ten: string | null; batDau: string; ketThuc: string; khoiLuong: { boqLineKey: string; khoiLuong: string }[]; conTrongTienDo: boolean }[] };
    await post(engineer, `/tien-do/${scheduleId}/baseline`, {}, 403);
    const b0 = (await post(director, `/tien-do/${scheduleId}/baseline`, {})) as Baseline;
    expect(b0).toMatchObject({ so: 0, ten: 'Baseline 0', trangThai: 'NHAP', nguoiChupId: director.id, lyDo: null });
    expect(b0.dong).toHaveLength(4);
    const keyB = (await taskOf(taskB)).taskKey;
    expect(b0.dong.find((d) => d.taskKey === keyB)).toMatchObject({ ten: 'Đổ bê tông thân mố', conTrongTienDo: true, khoiLuong: [{ boqLineKey: lineB, khoiLuong: '600' }] });
    expect(b0.dong.find((d) => d.taskKey === keyB)!.ketThuc.slice(0, 10)).toBe('2026-11-28');

    // Người chụp (giám đốc dự án, có quyền duyệt) không tự duyệt; chỉ huy trưởng không có quyền duyệt.
    await post(director, `/baseline-tien-do/${b0.id}/duyet`, undefined, 403);
    await post(chief, `/baseline-tien-do/${b0.id}/duyet`, undefined, 403);
    // Còn nháp: sửa tên được, xóa được. Chụp lại bằng chỉ huy trưởng để giám đốc dự án duyệt.
    expect((await put(chief, `/baseline-tien-do/${b0.id}`, { ten: 'Kế hoạch gốc' })) as Baseline).toMatchObject({ ten: 'Kế hoạch gốc', trangThai: 'NHAP' });
    expect(await del(chief, `/baseline-tien-do/${b0.id}`)).toEqual({ daXoa: true });
    const base = (await post(chief, `/tien-do/${scheduleId}/baseline`, { ten: 'Kế hoạch gốc' })) as Baseline;
    expect(base.so).toBe(0);
    const approved = (await post(director, `/baseline-tien-do/${base.id}/duyet`)) as Baseline;
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyetId: director.id });
    await post(director, `/baseline-tien-do/${base.id}/duyet`, undefined, 409);
    await put(chief, `/baseline-tien-do/${base.id}`, { ten: 'Sửa lén' }, 409);
    await put(director, `/baseline-tien-do/${base.id}`, { ten: 'Sửa lén' }, 409);
    await del(director, `/baseline-tien-do/${base.id}`, 409);

    // Kế hoạch đổi sau khi chụp: baseline giữ nguyên ngày cũ.
    await put(chief, `/cong-viec-tien-do/${taskB}`, task('Đổ bê tông thân mố', '2026-11-09', '2026-12-05'));
    const kept = (await get(engineer, `/baseline-tien-do/${base.id}`)) as Baseline;
    expect(kept.dong.find((d) => d.taskKey === keyB)!.ketThuc.slice(0, 10)).toBe('2026-11-28');
    expect((await taskOf(taskB)).ketThuc.slice(0, 10)).toBe('2026-12-05');

    // Baseline 1: phải có lý do; căn cứ phải là thay đổi GIA_HAN đã được chấp thuận.
    await post(chief, `/tien-do/${scheduleId}/baseline`, {}, 400);
    const extension = await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: 'Gia hạn 10 ngày (giả lập)', nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: '2026-11-10', giaHan: [{ mocId: completion, soNgay: 10 }], canCu: [] });
    await post(chief, `/tien-do/${scheduleId}/baseline`, { lyDo: 'Gia hạn chưa được chấp thuận', thayDoiCanCuId: extension.id }, 400);
    await post(editor, `/thay-doi/${extension.id}/trinh-duyet`);
    await post(director, `/thay-doi/${extension.id}/duyet`);
    await post(editor, `/thay-doi/${extension.id}/gui`);
    await post(editor, `/thay-doi/${extension.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-11-20', soVanBan: 'QĐ-GH-TD-01' });
    const b1 = (await post(chief, `/tien-do/${scheduleId}/baseline`, { lyDo: `Gia hạn ${extension.so} đã chấp thuận`, thayDoiCanCuId: extension.id })) as Baseline;
    expect(b1).toMatchObject({ so: 1, ten: 'Baseline 1', trangThai: 'NHAP', thayDoiCanCuId: extension.id, thayDoiCanCu: { so: extension.so } });
    expect(b1.dong.find((d) => d.taskKey === keyB)!.ketThuc.slice(0, 10)).toBe('2026-12-05');
    await put(chief, `/baseline-tien-do/${b1.id}`, { ten: 'Baseline 1', lyDo: '' }, 400); // không xóa trắng lý do của baseline sau

    const list = (await view()).baseline;
    expect(list.map((b) => [b.so, b.trangThai])).toEqual([[0, 'DA_DUYET'], [1, 'NHAP']]);
    expect(await get(accountant, `/du-an/${projectId}/tien-do`)).toMatchObject([{ id: scheduleId, soCongViec: 4, soBaseline: 2, baselineDaDuyetMoiNhat: { so: 0, ten: 'Kế hoạch gốc' } }]);
    await get(outsider, `/baseline-tien-do/${base.id}`, 404);
    // Xóa một công việc: dòng baseline vẫn còn, đánh dấu việc không còn trong bản tiến độ.
    const extra = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Việc tạm', '2026-11-02', '2026-11-03'))) as TaskView;
    const b2 = (await post(chief, `/tien-do/${scheduleId}/baseline`, { lyDo: 'Thử xóa việc' })) as Baseline;
    await del(chief, `/cong-viec-tien-do/${extra.id}`);
    expect(((await get(chief, `/baseline-tien-do/${b2.id}`)) as Baseline).dong.find((d) => d.taskKey === extra.taskKey)).toMatchObject({ conTrongTienDo: false, ten: null });
    await del(chief, `/baseline-tien-do/${b2.id}`);
  });

  it('lịch làm việc là cấu hình: chỉ quản trị toàn công ty sửa lịch chung; giám đốc dự án ghi ngày nghỉ riêng của dự án; thời lượng đổi theo', async () => {
    const original = await get(chief, '/cau-hinh-tien-do');
    expect(original).toMatchObject({ ngayLamViec: [1, 2, 3, 4, 5, 6], nguongChamVangDiem: 10, nguongChamDoDiem: 20 });
    await put(director, '/cau-hinh-tien-do', original, 403);
    await put(admin, '/cau-hinh-tien-do', { ...original, ngayLamViec: [] }, 400);
    await put(admin, '/cau-hinh-tien-do', { ...original, nguongChamVangDiem: 30 }, 400);
    // Dùng một công việc ở năm 2031 để ngày nghỉ CHUNG đặt tạm ở đây không đụng tới các tệp kiểm thử tiến độ khác chạy song song.
    const far = (await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Việc thử lịch (giả lập)', '2031-03-03', '2031-03-08', { cachTinh: 'NHAP_TAY' }))) as TaskView;
    expect(far.thoiLuongNgay).toBe(6); // thứ Hai đến thứ Bảy
    try {
      // Thêm ngày nghỉ chung 04/03/2031 → 5 ngày làm việc.
      expect(await put(admin, '/cau-hinh-tien-do', { ...original, ngayNghi: ['2031-03-04'] })).toMatchObject({ ngayNghi: ['2031-03-04'] });
      expect((await taskOf(far.id)).thoiLuongNgay).toBe(5);
      // Dự án ghi đè: nghỉ 05/03 và 06/03 thay cho danh sách chung → 4.
      await put(chief, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: ['2031-03-06', '2031-03-05'] }, 403);
      await put(director, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: ['2031-02-30'] }, 400);
      expect(await put(director, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: ['2031-03-06', '2031-03-05'] })).toEqual({ ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: ['2031-03-05', '2031-03-06'], nguonNgayNghi: 'DU_AN' });
      expect((await taskOf(far.id)).thoiLuongNgay).toBe(4);
      expect((await view()).lich.nguonNgayNghi).toBe('DU_AN');
      expect(await get(engineer, `/du-an/${projectId}/tien-do/lich`)).toMatchObject({ nguonNgayNghi: 'DU_AN' });
      await get(outsider, `/du-an/${projectId}/tien-do/lich`, 404);
      // Bỏ ghi đè: quay về danh sách chung.
      expect(await put(director, `/du-an/${projectId}/tien-do/ngay-nghi`, { ngayNghi: null })).toMatchObject({ ngayNghi: ['2031-03-04'], nguonNgayNghi: 'CHUNG' });
      expect((await taskOf(far.id)).thoiLuongNgay).toBe(5);
    } finally {
      await put(admin, '/cau-hinh-tien-do', original);
    }
    expect((await taskOf(far.id)).thoiLuongNgay).toBe(6);
    await del(chief, `/cong-viec-tien-do/${far.id}`);
  });

  it('mỗi hợp đồng tối đa một bản đang dùng: đặt bản mới thì bản cũ sang lưu trữ; bản lưu trữ chỉ để xem; chỉ xóa được bản nháp chưa có baseline đã duyệt', async () => {
    await post(chief, `/tien-do/${scheduleId}/dat-dang-dung`, undefined, 403); // cần TIEN_DO_DUYET
    expect((await post(director, `/tien-do/${scheduleId}/dat-dang-dung`)) as ScheduleView).toMatchObject({ trangThai: 'DANG_DUNG' });
    await post(director, `/tien-do/${scheduleId}/dat-dang-dung`, undefined, 409);
    await del(chief, `/tien-do/${scheduleId}`, 409);

    const second = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ điều chỉnh (giả lập)', hopDongId: contractId })) as ScheduleView;
    await post(director, `/tien-do/${second.id}/dat-dang-dung`, undefined, 409); // chưa có công việc
    await post(chief, `/tien-do/${second.id}/cong-viec`, task('Thi công mố M1 (điều chỉnh)', '2026-11-09', '2026-12-12'));
    expect((await put(chief, `/tien-do/${second.id}`, { ten: 'Tiến độ điều chỉnh lần 1 (giả lập)' })) as ScheduleView).toMatchObject({ ten: 'Tiến độ điều chỉnh lần 1 (giả lập)' });
    // Bản tiến độ không gắn hợp đồng là một "ô" riêng: đặt đang dùng không đụng bản của hợp đồng.
    const loose = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ chuẩn bị (giả lập)' })) as ScheduleView;
    await post(chief, `/tien-do/${loose.id}/cong-viec`, task('Dựng lán trại', '2026-11-02', '2026-11-05'));
    await post(director, `/tien-do/${loose.id}/dat-dang-dung`);
    expect((await view()).trangThai).toBe('DANG_DUNG');

    await post(director, `/tien-do/${second.id}/dat-dang-dung`);
    const states = (await get(chief, `/du-an/${projectId}/tien-do`)) as { id: string; trangThai: string }[];
    expect(Object.fromEntries(states.map((s) => [s.id, s.trangThai]))).toEqual({ [scheduleId]: 'LUU_TRU', [second.id]: 'DANG_DUNG', [loose.id]: 'DANG_DUNG' });
    expect(states.filter((s) => s.trangThai === 'DANG_DUNG')).toHaveLength(2);

    // Bản lưu trữ: xem được, không sửa, không chụp baseline.
    expect((await view()).congViec).toHaveLength(4);
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, task('Việc thêm sau', '2026-11-02', '2026-11-03'), 409);
    await put(chief, `/cong-viec-tien-do/${taskA}`, task('Đổi tên', '2026-11-02', '2026-11-07'), 409);
    await del(chief, `/cong-viec-tien-do/${milestoneTask}`, 409);
    await put(chief, `/cong-viec-tien-do/${taskA}/khoi-luong`, { dong: [] }, 409);
    await post(chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: taskB, viecSauId: milestoneTask }, 409);
    await post(chief, `/tien-do/${scheduleId}/baseline`, { lyDo: 'Chụp trên bản lưu trữ' }, 409);
    await put(chief, `/tien-do/${scheduleId}`, { ten: 'Đổi tên' }, 409);
    await post(director, `/tien-do/${scheduleId}/luu-tru`, undefined, 409);
    // Lưu trữ bản đang dùng; dùng lại bản cũ thì bản kia sang lưu trữ.
    await post(chief, `/tien-do/${loose.id}/luu-tru`, undefined, 403);
    expect((await post(director, `/tien-do/${loose.id}/luu-tru`)) as ScheduleView).toMatchObject({ trangThai: 'LUU_TRU' });
    await post(director, `/tien-do/${scheduleId}/dat-dang-dung`);
    expect(((await get(chief, `/tien-do/${second.id}`)) as ScheduleView).trangThai).toBe('LUU_TRU');

    // Mọi thao tác đều có vết trong nhật ký thay đổi.
    const audit = await t.prisma.auditLog.findMany({ where: { projectId, entityType: { in: ['Schedule', 'ScheduleTask', 'ScheduleDependency', 'ScheduleBaseline', 'ScheduleSetting'] } }, select: { action: true } });
    expect(new Set(audit.map((a) => a.action))).toEqual(new Set(['LAP', 'SUA', 'XOA', 'GHI_KHOI_LUONG', 'GHI_PHAN_TRAM_TAY', 'CHUP', 'DUYET', 'SUA_NGAY_NGHI', 'DAT_DANG_DUNG', 'LUU_TRU']));
  });
});

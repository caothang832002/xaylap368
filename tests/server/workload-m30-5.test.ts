// M30-5 (docs/63 mục 3.3, 4.4, 4.10; kiểm thử bắt buộc số 6, 7, 8; PL-17, PL-63): khối lượng việc từng người.
// Số 6: bộ dữ liệu giả (việc có giờ, không giờ, quá hạn, tạm dừng, chờ duyệt; nghỉ cả ngày, nửa ngày; ngày lễ) → phút từng ngày khớp
// bảng tính tay dưới đây. Số 7: ngưỡng trống không bao giờ cảnh báo; có ngưỡng thì giao cho người quá tải trả canhBao và chỉ tạo khi
// gửi lại có xacNhanQuaTai; sự kiện GIAO ghi "giao khi quá tải"; người giao chỉ nhận mức tải. Số 8: quyền xem, nhật ký truy cập,
// việc riêng tư hiện "Việc riêng tư". Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { addCalendarDays, vnDate, type WorkCalendar } from '../../app/server/src/work/work-calendar.js';
import {
  assignWarning, capacityOf, DEFAULT_KHOI_LUONG_VIEC_CONFIG, khoiLuongViecConfigFrom, levelOf, loadBp, remainingMinutes, spreadMinutes, workloadOf,
  type KhoiLuongViecConfig, type LeaveSpan, type WorkloadTask,
} from '../../app/server/src/work/workload.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

// Lịch giả: thứ hai–thứ sáu, ngày lễ thứ tư 04/03/2026. "Hôm nay" cố định thứ hai 02/03/2026.
const CAL: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-03-04'] };
const TODAY = '2026-03-02';
// Nghỉ cả ngày thứ năm 05/03, nghỉ nửa ngày thứ sáu 06/03 (đơn đã duyệt).
const LEAVES: LeaveSpan[] = [
  { from: '2026-03-05', to: '2026-03-05', halfStart: false, halfEnd: false },
  { from: '2026-03-06', to: '2026-03-06', halfStart: true, halfEnd: false },
];
const task = (id: string, status: string, estimatedMinutes: number | null, effectiveBp: number, startDay: string | null, dueDay: string): WorkloadTask => ({ id, status, estimatedMinutes, effectiveBp, startDay, dueDay });
const TASKS: WorkloadTask[] = [
  task('A', 'DANG_LAM', 600, 0, null, '2026-03-06'), // 3 ngày có sức chứa (02, 03, 06): 200 mỗi ngày
  task('B', 'DA_NHAN', 100, 2500, '2026-03-03', '2026-03-03'), // còn 75 phút, cả vào 03
  task('C', 'DANG_LAM', 61, 5000, '2026-03-02', '2026-03-09'), // còn ceil(30,5) = 31; 4 ngày (02, 03, 06, 09): 7, 7, 7, 10
  task('D', 'CHO_NHAN', 120, 0, null, '2026-02-27'), // quá hạn: cả 120 vào hôm nay
  task('E', 'DANG_LAM', null, 0, null, '2026-03-03'), // không giờ: chỉ đếm (giờ mặc định trống)
  task('F', 'TAM_DUNG', 500, 0, null, '2026-03-06'), // tạm dừng: không giờ, đếm riêng
  task('G', 'CHO_DUYET_KET_QUA', 300, 9000, null, '2026-03-06'), // chờ duyệt kết quả: chỉ đếm
];
const config = (extra: Partial<KhoiLuongViecConfig> = {}): KhoiLuongViecConfig => ({ ...DEFAULT_KHOI_LUONG_VIEC_CONFIG, ...extra });
const run = (cfg: KhoiLuongViecConfig, tasks = TASKS) => workloadOf({ tasks, fromDay: TODAY, toDay: '2026-03-09', today: TODAY, calendar: CAL, leaves: LEAVES, config: cfg });
const minutesOf = (load: ReturnType<typeof run>) => Object.fromEntries(load.ngay.map((d) => [d.ngay, d.phut]));

describe('M30-5: tính tải (kiểm thử số 6)', () => {
  it('giờ còn lại làm tròn lên đến phút; sức chứa theo lịch, ngày lễ, nghỉ cả ngày và nửa ngày', () => {
    expect(remainingMinutes(61, 5000)).toBe(31);
    expect(remainingMinutes(100, 2500)).toBe(75);
    expect(remainingMinutes(100, 10_000)).toBe(0);
    expect(remainingMinutes(7, 1)).toBe(7);
    expect(capacityOf('2026-03-02', CAL, LEAVES, 480)).toBe(480);
    expect(capacityOf('2026-03-04', CAL, LEAVES, 480)).toBe(0); // ngày lễ
    expect(capacityOf('2026-03-05', CAL, LEAVES, 480)).toBe(0); // nghỉ cả ngày
    expect(capacityOf('2026-03-06', CAL, LEAVES, 480)).toBe(240); // nghỉ nửa ngày
    expect(capacityOf('2026-03-07', CAL, LEAVES, 480)).toBe(0); // thứ bảy
    expect(capacityOf('2026-03-10', CAL, [{ from: '2026-03-09', to: '2026-03-11', halfStart: true, halfEnd: true }], 480)).toBe(0); // giữa đơn nghỉ
    expect(capacityOf('2026-03-11', CAL, [{ from: '2026-03-09', to: '2026-03-11', halfStart: true, halfEnd: true }], 480)).toBe(240);
    expect(loadBp(327, 480)).toBe(6813); // 6812,5 → nửa lên
    expect(loadBp(5, 0)).toBeNull();
  });

  it('rải đều trên ngày làm việc, phần dư vào ngày cuối; quá hạn dồn hôm nay; không có ngày làm việc thì dồn ngày hạn', () => {
    const cap = (day: string) => capacityOf(day, CAL, LEAVES, 480);
    expect([...spreadMinutes(31, '2026-03-02', '2026-03-09', TODAY, cap)]).toEqual([['2026-03-02', 7], ['2026-03-03', 7], ['2026-03-06', 7], ['2026-03-09', 10]]);
    expect([...spreadMinutes(120, null, '2026-02-27', TODAY, cap)]).toEqual([[TODAY, 120]]);
    expect([...spreadMinutes(90, '2026-03-04', '2026-03-05', TODAY, cap)]).toEqual([['2026-03-05', 90]]);
    expect([...spreadMinutes(2, null, '2026-03-06', TODAY, cap)]).toEqual([['2026-03-06', 2]]); // 2 phút / 3 ngày: 0, 0, 2
    expect(spreadMinutes(0, null, '2026-03-06', TODAY, cap).size).toBe(0);
  });

  it('bộ dữ liệu giả khớp bảng tính tay đến phút; giờ mặc định trống thì việc không giờ chỉ được đếm', () => {
    const load = run(config());
    expect(minutesOf(load)).toEqual({
      '2026-03-02': 327, // A 200 + C 7 + D 120
      '2026-03-03': 282, // A 200 + B 75 + C 7
      '2026-03-04': 0,
      '2026-03-05': 0,
      '2026-03-06': 207, // A 200 + C 7
      '2026-03-07': 0,
      '2026-03-08': 0,
      '2026-03-09': 10, // C 10
    });
    const byDay = Object.fromEntries(load.ngay.map((d) => [d.ngay, d]));
    expect(byDay['2026-03-02']).toMatchObject({ sucChua: 480, taiPhanVan: 6813, nghiCoViec: false, muc: 'BINH_THUONG' });
    expect(byDay['2026-03-06']).toMatchObject({ sucChua: 240, taiPhanVan: 8625 });
    expect(byDay['2026-03-05']).toMatchObject({ sucChua: 0, taiPhanVan: null, nghiCoViec: false });
    expect(load).toMatchObject({ soViecMo: 6, soViecTamDung: 1, soViecChoDuyet: 1, soViecChuaCoGio: 1, mucTai: 'BINH_THUONG' });
    // Giờ mặc định 60 phút: việc E (hạn 03/03) góp 30 + 30, không còn việc "chưa có giờ".
    const withDefault = run(config({ phutMacDinh: 60 }));
    expect(minutesOf(withDefault)['2026-03-02']).toBe(357);
    expect(minutesOf(withDefault)['2026-03-03']).toBe(312);
    expect(withDefault.soViecChuaCoGio).toBe(0);
    // Nghỉ mà vẫn có việc dồn vào: hiện riêng, không tính quá tải.
    const onLeave = run(config({ nguongTaiPhanVan: 100 }), [task('H', 'DANG_LAM', 90, 0, '2026-03-05', '2026-03-05')]);
    expect(onLeave.ngay.find((d) => d.ngay === '2026-03-05')).toMatchObject({ phut: 90, sucChua: 0, nghiCoViec: true, muc: 'BINH_THUONG' });
  });

  it('cấu hình hỏng về mặc định; ngưỡng mặc định trống', () => {
    expect(khoiLuongViecConfigFrom(null)).toEqual(DEFAULT_KHOI_LUONG_VIEC_CONFIG);
    expect(DEFAULT_KHOI_LUONG_VIEC_CONFIG).toMatchObject({ nguongTaiPhanVan: null, nguongSoViecMo: null, phutMacDinh: null, soTuanXem: 2, soNgayNghiNhacChuyenGiao: 3 });
    expect(khoiLuongViecConfigFrom({ nguongTaiPhanVan: '10000', nguongSoViecMo: -1, phutMacDinh: 1.5, soTuanXem: 99, phutLamMoiNgay: 420 })).toEqual({ ...DEFAULT_KHOI_LUONG_VIEC_CONFIG, phutLamMoiNgay: 420 });
  });
});

describe('M30-5: ngưỡng và cảnh báo khi giao (kiểm thử số 7, phần tính)', () => {
  it('ngưỡng trống: không bao giờ quá tải, không bao giờ cảnh báo dù tải rất cao', () => {
    const heavy = [...TASKS, task('X', 'DANG_LAM', 100_000, 0, null, '2026-03-03')];
    expect(run(config(), heavy).ngay.every((d) => d.muc === 'BINH_THUONG')).toBe(true);
    expect(run(config(), heavy).mucTai).toBe('BINH_THUONG');
    expect(assignWarning(heavy, task('moi', 'DA_NHAN', 5000, 0, null, '2026-03-03'), { today: TODAY, calendar: CAL, leaves: LEAVES, config: config() })).toBeNull();
    expect(levelOf(99_999, null)).toBe('BINH_THUONG');
  });

  it('có ngưỡng: vượt là quá tải, trên 80% ngưỡng là gần ngưỡng; ngưỡng số việc mở', () => {
    const load = run(config({ nguongTaiPhanVan: 8000 }));
    const muc = Object.fromEntries(load.ngay.map((d) => [d.ngay, d.muc]));
    expect(muc['2026-03-06']).toBe('QUA_TAI'); // 8625 > 8000
    expect(muc['2026-03-02']).toBe('GAN_NGUONG'); // 6813 > 6400
    expect(muc['2026-03-03']).toBe('BINH_THUONG'); // 5875
    expect(load.mucTai).toBe('QUA_TAI');
    expect(run(config({ nguongSoViecMo: 5 })).mucTai).toBe('QUA_TAI'); // 6 việc mở > 5
    expect(run(config({ nguongSoViecMo: 7 })).mucTai).toBe('GAN_NGUONG'); // 6 > 5,6
    expect(run(config({ nguongSoViecMo: 8 })).mucTai).toBe('BINH_THUONG');
  });

  it('cảnh báo tính SAU khi thêm việc mới, chỉ trong khoảng ngày của việc; chỉ có mức, ngày, tải — không có danh sách việc', () => {
    const rest = { today: TODAY, calendar: CAL, leaves: LEAVES, config: config({ nguongTaiPhanVan: 10_000 }) };
    const warning = assignWarning(TASKS, task('moi', 'DA_NHAN', 300, 0, '2026-03-03', '2026-03-03'), rest);
    expect(warning).toEqual({ mucTai: 'QUA_TAI', ngayQuaTai: [{ ngay: '2026-03-03', taiPhanVan: 12125 }], soViecMo: 7, nguongTaiPhanVan: 10_000, nguongSoViecMo: null }); // (282 + 300) / 480
    expect(JSON.stringify(warning)).not.toMatch(/"id"|tieuDe|"A"/);
    expect(assignWarning(TASKS, task('moi', 'DA_NHAN', 60, 0, '2026-03-09', '2026-03-09'), rest)).toBeNull(); // 70/480
    // Ngày 06/03 đã cao nhưng việc mới chỉ ở 09/03: không cảnh báo theo ngày ngoài khoảng của việc.
    expect(assignWarning(TASKS, task('moi', 'DA_NHAN', 60, 0, '2026-03-09', '2026-03-09'), { ...rest, config: config({ nguongTaiPhanVan: 8000 }) })).toBeNull();
    expect(assignWarning(TASKS, task('moi', 'DA_NHAN', null, 0, null, '2026-03-09'), { ...rest, config: config({ nguongSoViecMo: 6 }) })).toMatchObject({ mucTai: 'QUA_TAI', soViecMo: 7, ngayQuaTai: [] });
  });

  it('quyền cấu hình và đường dẫn ghi nhật ký truy cập nhóm HO_SO_NHAN_SU (của mình thì không ghi)', () => {
    expect(ROLE_PERMISSIONS.QUAN_TRI).toContain('KHOI_LUONG_VIEC_CAU_HINH');
    expect(ROLE_PERMISSIONS.PHONG_NHAN_SU).toContain('KHOI_LUONG_VIEC_CAU_HINH');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('KHOI_LUONG_VIEC_CAU_HINH');
    expect(findSensitiveRoute('GET', '/api/cong-viec/khoi-luong')?.category).toBe('HO_SO_NHAN_SU');
    expect(findSensitiveRoute('GET', '/api/cong-viec/khoi-luong/nguoi/:userId')?.category).toBe('HO_SO_NHAN_SU');
    expect(findSensitiveRoute('GET', '/api/cong-viec/khoi-luong/cua-toi')).toBeNull();
    expect(findSensitiveRoute('GET', '/api/cong-viec/khoi-luong/muc-tai')).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M30-5: API khối lượng việc (kiểm thử số 7, 8, PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let director: TestUser;
  let boss2: TestUser;
  let boss1: TestUser;
  let worker: TestUser;
  let peer: TestUser;
  let external: TestUser;
  const today = vnDate(new Date());
  const later = (days: number) => addCalendarDays(today, days);

  type Res = { status: number; body: Record<string, unknown> };
  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body?: object): Promise<Res> => {
    const client = api(t.app, user);
    const res = method === 'get' ? await client.get(url) : await client[method](url, body);
    return { status: res.status, body: res.body as Record<string, unknown> };
  };
  const createTask = (user: TestUser, body: Record<string, unknown>) => call('post', user, '/cong-viec', { duAnId: projectId, han: later(14), ...body });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án khối lượng việc M30-5');
    const site = (role: 'KY_THUAT_HIEN_TRUONG' | 'DOI_TRUONG') => [{ role, projectId }];
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    boss2 = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    boss1 = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    worker = await createUser(t.prisma, site('DOI_TRUONG'));
    peer = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Đội thi công giả lập', type: 'PHONG', validFrom: new Date('2026-01-01') } });
    const employee = (user: TestUser, managerId: string | null) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập', orgUnitId: unit.id, managerId, userId: user.id } });
    const e2 = await employee(boss2, null);
    const e1 = await employee(boss1, e2.id);
    await employee(worker, e1.id);
    await employee(peer, null);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('quyền xem: quản lý hai bậc xem được và có nhật ký; người cùng dự án không phải quản lý bị từ chối; việc riêng tư ẩn tên (số 8)', async () => {
    const open = await createTask(boss1, { tieuDe: 'Đổ bê tông móng giả lập', nguoiThucHienId: worker.id, ngayBatDau: today, gioUocTinhPhut: 600 });
    expect(open.status).toBe(201);
    const secret = await createTask(peer, { tieuDe: 'Việc bí mật giả lập', nguoiThucHienId: worker.id, riengTu: true, duAnId: undefined, gioUocTinhPhut: 120 });
    expect(secret.status).toBe(201);

    // Người cùng dự án, không phải quản lý: không xem được (cả lưới và chi tiết).
    expect((await call('get', peer, `/cong-viec/khoi-luong/nguoi/${worker.id}`)).status).toBe(403);
    expect((await call('get', peer, `/cong-viec/khoi-luong?nguoiId=${worker.id}`)).status).toBe(403);
    expect((await call('get', external, `/cong-viec/khoi-luong/cua-toi`)).status).toBe(403);

    const before = await t.prisma.accessLog.count({ where: { userId: boss2.id, category: 'HO_SO_NHAN_SU' } });
    const detail = await call('get', boss2, `/cong-viec/khoi-luong/nguoi/${worker.id}?soTuan=4`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ nguoiId: worker.id, tuNgay: today, denNgay: later(27), coNguong: false, ghiChu: ['Chỉ để điều phối việc, không dùng đánh giá nhân sự.', 'Chưa đặt ngưỡng quá tải — chỉ hiện số giờ.'] });
    const viec = detail.body.viec as { tieuDe: string; id: string | null; riengTu: boolean; gioUocTinhPhut: number | null }[];
    expect(viec.map((v) => v.tieuDe).sort()).toEqual(['Việc riêng tư', 'Đổ bê tông móng giả lập']);
    const hidden = viec.find((v) => v.tieuDe === 'Việc riêng tư')!;
    expect(hidden).toMatchObject({ id: null, riengTu: true, gioUocTinhPhut: null });
    expect(JSON.stringify(detail.body)).not.toContain('bí mật');
    const minutes = (detail.body.ngay as { phut: number }[]).reduce((sum, d) => sum + d.phut, 0);
    expect(minutes).toBe(720); // việc riêng tư vẫn cộng vào tải
    expect(await t.prisma.accessLog.count({ where: { userId: boss2.id, category: 'HO_SO_NHAN_SU' } })).toBe(before + 1);

    // Lưới mặc định của quản lý: chính mình và mọi cấp dưới.
    const grid = await call('get', boss2, '/cong-viec/khoi-luong');
    expect(grid.status).toBe(200);
    expect((grid.body.nguoi as { nguoiId: string }[]).map((p) => p.nguoiId).sort()).toEqual([boss2.id, boss1.id, worker.id].sort());
    // Theo đơn vị: người không xem được bị lọc bỏ (peer cùng đơn vị nhưng không phải cấp dưới).
    const director2 = await call('get', director, `/cong-viec/khoi-luong?nguoiId=${worker.id},${peer.id}`);
    expect(director2.status).toBe(200);
    expect((director2.body.nguoi as unknown[]).length).toBe(2);
    // Người làm xem việc của mình: thấy cả tên việc riêng tư; không ghi nhật ký truy cập.
    const own = await call('get', worker, '/cong-viec/khoi-luong/cua-toi');
    expect(own.status).toBe(200);
    expect((own.body.viec as { tieuDe: string }[]).map((v) => v.tieuDe)).toContain('Việc bí mật giả lập');
    expect(await t.prisma.accessLog.count({ where: { userId: worker.id, category: 'HO_SO_NHAN_SU' } })).toBe(0);
  });

  it('ngưỡng trống không cảnh báo; có ngưỡng thì cần xacNhanQuaTai, sự kiện ghi giao khi quá tải, người giao chỉ nhận mức tải (số 7)', async () => {
    const heavy = await createTask(boss1, { tieuDe: 'Việc nặng giả lập', nguoiThucHienId: worker.id, ngayBatDau: today, han: later(13), gioUocTinhPhut: 40_000 });
    expect(heavy.status).toBe(201); // ngưỡng trống: tạo ngay, không cảnh báo
    expect(heavy.body.canhBao).toBeUndefined();

    const key = 'khoiLuongViec';
    const saved = await t.prisma.appSetting.findUnique({ where: { key } });
    try {
      expect((await call('put', boss1, '/cau-hinh/khoi-luong-viec', { ...DEFAULT_KHOI_LUONG_VIEC_CONFIG, nguongTaiPhanVan: 10_000 })).status).toBe(403);
      const put = await call('put', admin, '/cau-hinh/khoi-luong-viec', { ...DEFAULT_KHOI_LUONG_VIEC_CONFIG, nguongTaiPhanVan: 10_000 });
      expect(put.status).toBe(200);
      const countBefore = await t.prisma.workTask.count({ where: { assigneeId: worker.id } });
      const first = await createTask(boss1, { tieuDe: 'Việc thêm giả lập', nguoiThucHienId: worker.id, ngayBatDau: today, han: later(13), gioUocTinhPhut: 60 });
      expect(first.status).toBe(409);
      expect(first.body).toMatchObject({ canXacNhanQuaTai: true, canhBao: { mucTai: 'QUA_TAI', nguongTaiPhanVan: 10_000 } });
      expect(String(first.body.message)).toContain('quá tải');
      expect(((first.body.canhBao as { ngayQuaTai: unknown[] }).ngayQuaTai).length).toBeGreaterThan(0);
      expect(JSON.stringify(first.body)).not.toContain('Việc nặng giả lập'); // không lộ danh sách việc của người nhận
      expect(await t.prisma.workTask.count({ where: { assigneeId: worker.id } })).toBe(countBefore);

      const confirmed = await createTask(boss1, { tieuDe: 'Việc thêm giả lập', nguoiThucHienId: worker.id, ngayBatDau: today, han: later(13), gioUocTinhPhut: 60, xacNhanQuaTai: true });
      expect(confirmed.status).toBe(201);
      const giao = await t.prisma.workTaskEvent.findFirstOrThrow({ where: { taskId: confirmed.body.id as string, kind: 'GIAO' } });
      expect(giao.content).toContain('Giao khi người nhận quá tải.');
      expect(giao.after).toMatchObject({ quaTai: true });

      // Chuyển người sang người quá tải cũng cần xác nhận.
      const light = await createTask(boss1, { tieuDe: 'Việc nhẹ giả lập', nguoiThucHienId: peer.id, gioUocTinhPhut: 30 });
      expect(light.status).toBe(201);
      const move = await call('post', boss1, `/cong-viec/${light.body.id as string}/chuyen-nguoi`, { nguoiThucHienId: worker.id });
      expect(move.status).toBe(409);
      expect(move.body).toMatchObject({ canXacNhanQuaTai: true });
      const moved = await call('post', boss1, `/cong-viec/${light.body.id as string}/chuyen-nguoi`, { nguoiThucHienId: worker.id, xacNhanQuaTai: true });
      expect(moved.status).toBe(201);
      const chuyen = await t.prisma.workTaskEvent.findFirstOrThrow({ where: { taskId: light.body.id as string, kind: 'CHUYEN_NGUOI' } });
      expect(chuyen.content).toContain('Giao khi người nhận quá tải.');

      // Người giao chỉ nhận mức tải của người nhận.
      const level = await call('get', peer, `/cong-viec/khoi-luong/muc-tai?nguoiId=${worker.id}&han=${later(13)}&gioUocTinhPhut=60`);
      expect(level.status).toBe(200);
      expect(level.body).toMatchObject({ coNguong: true, mucTai: 'QUA_TAI' });
      expect(Object.keys(level.body).sort()).toEqual(['coNguong', 'mucTai', 'ngayQuaTai']);
      // Người nhận còn nhẹ: bình thường.
      const calm = await call('get', boss1, `/cong-viec/khoi-luong/muc-tai?nguoiId=${boss2.id}&han=${later(13)}&gioUocTinhPhut=60`);
      expect(calm.body).toMatchObject({ mucTai: 'BINH_THUONG', ngayQuaTai: [] });
    } finally {
      if (saved) await t.prisma.appSetting.update({ where: { key }, data: { value: saved.value as object } });
      else await t.prisma.appSetting.deleteMany({ where: { key } });
    }
    // Trả về ngưỡng trống: giao thêm không còn cảnh báo.
    const after = await createTask(boss1, { tieuDe: 'Việc sau giả lập', nguoiThucHienId: worker.id, gioUocTinhPhut: 60 });
    expect(after.status).toBe(201);
  });
});

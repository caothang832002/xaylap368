// M30-6 (docs/63 mục 3.3, 4.5, 4.10; kiểm thử bắt buộc số 9; PL-17): chuyển giao hàng loạt.
// Số 9: một lô chuyển 5 việc trong một giao dịch, mỗi việc một sự kiện CHUYEN_NGUOI mang mã lô; việc riêng tư mà người làm lô không có
// quyền → BO_QUA có lý do, việc khác vẫn chuyển; người không phải quản lý và không có GIAO_VIEC_CHUYEN_HANG_LOAT bị từ chối; lô tạm
// thời đến ngày trả lại sinh nhắc và KHÔNG tự chuyển lại; nhân viên DA_NGHI còn việc mở sinh nhắc hằng ngày cho quản lý, không tự
// chuyển. Thêm: xem trước, việc đổi trạng thái trong lúc chọn, lô trả lại, nhắc đơn nghỉ dài ngày, cảnh báo quá tải, lô chỉ thêm.
// Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { addCalendarDays, vnDate, type WorkCalendar } from '../../app/server/src/work/work-calendar.js';
import { workReminders } from '../../app/server/src/work/work-reminders.js';
import { batchNumber, workingDaysIn } from '../../app/server/src/work/work-transfer.js';
import { DEFAULT_KHOI_LUONG_VIEC_CONFIG } from '../../app/server/src/work/workload.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M30-6: phần tính (không cần cơ sở dữ liệu)', () => {
  it('số lô, đếm ngày làm việc của kỳ nghỉ (bỏ ngày nghỉ tuần, ngày lễ)', () => {
    expect(batchNumber(7)).toBe('CG-00007');
    const cal: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-03-04'] };
    expect(workingDaysIn('2026-03-02', '2026-03-08', cal)).toBe(4); // T2, T3, T5, T6
    expect(workingDaysIn('2026-03-07', '2026-03-08', cal)).toBe(0);
  });

  it('quyền GIAO_VIEC_CHUYEN_HANG_LOAT của ban giám đốc; đường dẫn xem lô ghi nhật ký HO_SO_NHAN_SU', () => {
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toContain('GIAO_VIEC_CHUYEN_HANG_LOAT');
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).not.toContain('GIAO_VIEC_CHUYEN_HANG_LOAT');
    expect(findSensitiveRoute('GET', '/api/cong-viec/chuyen-giao')?.category).toBe('HO_SO_NHAN_SU');
    expect(findSensitiveRoute('GET', '/api/cong-viec/chuyen-giao/:id')?.category).toBe('HO_SO_NHAN_SU');
    expect(findSensitiveRoute('GET', '/api/cong-viec/chuyen-giao/nguon/:userId')?.category).toBe('HO_SO_NHAN_SU');
  });
});

describe.skipIf(!hasDatabase)('M30-6: chuyển giao hàng loạt (kiểm thử số 9, PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let boss: TestUser; // quản lý trực tiếp của worker và helper
  let worker: TestUser; // người nguồn
  let helper: TestUser; // người nhận
  let peer: TestUser; // cùng dự án, không phải quản lý
  let director: TestUser; // ban giám đốc
  let external: TestUser;
  let workerEmployeeId: string;
  const today = vnDate(new Date());
  const later = (days: number) => addCalendarDays(today, days);

  type Res = { status: number; body: Record<string, unknown> };
  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body?: object): Promise<Res> => {
    const client = api(t.app, user);
    const res = method === 'get' ? await client.get(url) : await client[method](url, body);
    return { status: res.status, body: res.body as Record<string, unknown> };
  };
  const createTask = async (user: TestUser, body: Record<string, unknown>) => {
    const res = await call('post', user, '/cong-viec', { duAnId: projectId, han: later(14), ...body });
    expect(res.status).toBe(201);
    return res.body.id as string;
  };
  const remindersOf = async (user: TestUser, at: Date) => workReminders(t.prisma, (await loadUserContext(t.prisma, user.id))!, at);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án chuyển giao M30-6');
    const site = (role: 'KY_THUAT_HIEN_TRUONG' | 'DOI_TRUONG') => [{ role, projectId }];
    boss = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    worker = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    helper = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    peer = await createUser(t.prisma, site('KY_THUAT_HIEN_TRUONG'));
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M30-6', type: 'PHONG', validFrom: new Date('2026-01-01') } });
    const employee = (user: TestUser, managerId: string | null) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName: `Nhân viên giả lập ${user.id.slice(0, 4)}`, orgUnitId: unit.id, managerId, userId: user.id } });
    const eb = await employee(boss, null);
    workerEmployeeId = (await employee(worker, eb.id)).id;
    await employee(helper, eb.id);
    await employee(peer, null);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('một lô chuyển 5 việc, mỗi việc một CHUYEN_NGUOI mang mã lô; việc riêng tư không xem được → BO_QUA; người không phải quản lý bị từ chối', async () => {
    const five: string[] = [];
    for (let i = 1; i <= 5; i += 1) five.push(await createTask(boss, { tieuDe: `Việc chuyển giao giả lập ${i}`, nguoiThucHienId: worker.id }));
    const secret = await createTask(peer, { tieuDe: 'Việc riêng tư giả lập M30-6', nguoiThucHienId: worker.id, riengTu: true, duAnId: undefined });
    const coop = await createTask(boss, { tieuDe: 'Việc phối hợp giả lập', nguoiThucHienId: peer.id, phoiHop: [worker.id] });
    const template = await t.prisma.recurringTask.create({ data: { title: 'Mẫu định kỳ giả lập M30-6', assignerId: boss.id, assigneeId: worker.id, rule: 'HANG_TUAN', weekday: 1, dueOffsetDays: 0, checklist: [], startsOn: new Date(`${today}T00:00:00.000Z`) } });

    // Người cùng dự án, không phải quản lý, không có quyền: bị từ chối (cả danh sách nguồn lẫn tạo lô). Tài khoản ngoài bị chặn.
    expect((await call('get', peer, `/cong-viec/chuyen-giao/nguon/${worker.id}`)).status).toBe(403);
    const denied = await call('post', peer, '/cong-viec/chuyen-giao', { nguonId: worker.id, lyDo: 'DIEU_DONG', nguoiMoiChoTatCa: helper.id, viec: five.map((id) => ({ id })) });
    expect(denied.status).toBe(403);
    expect(String(denied.body.message)).toContain('GIAO_VIEC_CHUYEN_HANG_LOAT');
    expect((await call('post', external, '/cong-viec/chuyen-giao', { nguonId: worker.id, lyDo: 'KHAC', nguoiMoiChoTatCa: helper.id, viec: [{ id: five[0] }] })).status).toBe(403);
    expect(await t.prisma.workTaskTransferBatch.count({ where: { sourceUserId: worker.id } })).toBe(0);

    // Danh sách việc mở của người nguồn: việc riêng tư hiện "Việc riêng tư", không chọn được.
    const source = await call('get', boss, `/cong-viec/chuyen-giao/nguon/${worker.id}?phoiHop=1&mauDinhKy=1`);
    expect(source.status).toBe(200);
    const viec = source.body.viec as { id: string; tieuDe: string; chuyenDuoc: boolean; lyDoKhongChuyen: string | null }[];
    expect(viec).toHaveLength(6);
    expect(viec.find((v) => v.id === secret)).toMatchObject({ tieuDe: 'Việc riêng tư', chuyenDuoc: false });
    expect(JSON.stringify(source.body)).not.toContain('Việc riêng tư giả lập M30-6');
    expect((source.body.thanhVien as { id: string; vaiTro: string }[]).map((m) => [m.id, m.vaiTro])).toEqual([[coop, 'PHOI_HOP']]);
    expect((source.body.mauDinhKy as { id: string }[]).map((m) => m.id)).toEqual([template.id]);

    const body = {
      nguonId: worker.id, lyDo: 'DIEU_DONG', ghiChu: 'Điều động sang công trường khác (giả lập)', nguoiMoiChoTatCa: helper.id,
      viec: [...five, secret].map((id) => ({ id })), thanhVien: [{ id: coop, vaiTro: 'PHOI_HOP' }], mauDinhKy: [{ id: template.id }],
    };
    // Xem trước: không ghi gì, dòng riêng tư BO_QUA có lý do, ngưỡng trống thì không cảnh báo quá tải.
    const preview = await call('post', boss, '/cong-viec/chuyen-giao/xem-truoc', body);
    expect(preview.status).toBe(201);
    const dong = preview.body.dong as { ketQua: string; lyDoBoQua: string | null; tieuDe: string; id: string | null }[];
    expect(dong.filter((d) => d.ketQua === 'DA_CHUYEN')).toHaveLength(7);
    expect(dong.filter((d) => d.ketQua === 'BO_QUA')).toEqual([expect.objectContaining({ tieuDe: 'Việc riêng tư', id: null, lyDoBoQua: expect.stringContaining('riêng tư') })]);
    expect(preview.body).toMatchObject({ canhBao: [], canXacNhanQuaTai: false });
    expect(await t.prisma.workTaskTransferBatch.count({ where: { sourceUserId: worker.id } })).toBe(0);

    const created = await call('post', boss, '/cong-viec/chuyen-giao', body);
    expect(created.status).toBe(201);
    const batchId = created.body.id as string;
    const so = created.body.so as string;
    expect(so).toMatch(/^CG-\d{5}$/);
    expect(created.body).toMatchObject({ nguonId: worker.id, lyDo: 'DIEU_DONG', nguoiLamId: boss.id, tamThoi: false });
    const lines = await t.prisma.workTaskTransferLine.findMany({ where: { batchId } });
    expect(lines).toHaveLength(8);
    expect(lines.filter((l) => l.result === 'BO_QUA')).toEqual([expect.objectContaining({ taskId: secret, skipReason: expect.stringContaining('riêng tư') })]);

    // Năm việc: đổi người, mỗi việc đúng một sự kiện CHUYEN_NGUOI mang mã lô. Quản lý trực tiếp của người mới làm lô → tự nhận.
    for (const id of five) {
      const task = await t.prisma.workTask.findUniqueOrThrow({ where: { id } });
      expect(task).toMatchObject({ assigneeId: helper.id, status: 'DA_NHAN' });
      const events = await t.prisma.workTaskEvent.findMany({ where: { taskId: id, kind: 'CHUYEN_NGUOI' } });
      expect(events).toHaveLength(1);
      expect(events[0]!.content).toContain(so);
      expect(events[0]!.after).toMatchObject({ nguoiThucHienId: helper.id, loChuyenGiaoId: batchId, loChuyenGiao: so });
      expect(lines.find((l) => l.taskId === id)).toMatchObject({ result: 'DA_CHUYEN', eventId: events[0]!.id, statusAfter: 'DA_NHAN' });
    }
    // Việc riêng tư vẫn ở người cũ; phối hợp và mẫu định kỳ đã chuyển.
    expect((await t.prisma.workTask.findUniqueOrThrow({ where: { id: secret } })).assigneeId).toBe(worker.id);
    expect(await t.prisma.workTaskMember.findMany({ where: { taskId: coop }, select: { userId: true, role: true } })).toEqual([{ userId: helper.id, role: 'PHOI_HOP' }]);
    expect((await t.prisma.recurringTask.findUniqueOrThrow({ where: { id: template.id } })).assigneeId).toBe(helper.id);

    // Chi tiết lô: người nguồn xem được, việc riêng tư hiện "Việc riêng tư"; người ngoài phạm vi bị từ chối. Lô không sửa, không xóa.
    const detail = await call('get', worker, `/cong-viec/chuyen-giao/${batchId}`);
    expect(detail.status).toBe(200);
    expect((await call('get', peer, `/cong-viec/chuyen-giao/${batchId}`)).status).toBe(403);
    const list = await call('get', boss, `/cong-viec/chuyen-giao?nguoiId=${worker.id}`);
    expect((list.body as unknown as { id: string; soDaChuyen: number; soBoQua: number }[]).find((b) => b.id === batchId)).toMatchObject({ soDaChuyen: 7, soBoQua: 1 });
    await expect(t.prisma.workTaskTransferBatch.update({ where: { id: batchId }, data: { note: 'sửa' } })).rejects.toThrow();
    await expect(t.prisma.workTaskTransferLine.deleteMany({ where: { batchId } })).rejects.toThrow();
  });

  it('việc đổi trạng thái trong lúc chọn → BO_QUA, việc khác vẫn chuyển; kiểm đầu vào', async () => {
    const a = await createTask(boss, { tieuDe: 'Việc A giả lập', nguoiThucHienId: worker.id });
    const b = await createTask(boss, { tieuDe: 'Việc B giả lập', nguoiThucHienId: worker.id });
    const body = { nguonId: worker.id, lyDo: 'KHAC', nguoiMoiChoTatCa: helper.id, viec: [{ id: a }, { id: b }] };
    expect(((await call('post', boss, '/cong-viec/chuyen-giao/xem-truoc', body)).body.dong as { ketQua: string }[]).every((d) => d.ketQua === 'DA_CHUYEN')).toBe(true);
    expect((await call('post', boss, `/cong-viec/${b}/tam-dung`, { lyDo: 'Chờ vật tư (giả lập)' })).status).toBe(201);
    const created = await call('post', boss, '/cong-viec/chuyen-giao', body);
    expect(created.status).toBe(201);
    const dong = created.body.dong as { viecId: string; ketQua: string; lyDoBoQua: string | null }[];
    expect(dong.find((d) => d.viecId === a)).toMatchObject({ ketQua: 'DA_CHUYEN' });
    expect(dong.find((d) => d.viecId === b)).toMatchObject({ ketQua: 'BO_QUA', lyDoBoQua: 'Việc đang tạm dừng.' });
    expect((await t.prisma.workTask.findUniqueOrThrow({ where: { id: b } })).assigneeId).toBe(worker.id);

    expect((await call('post', boss, '/cong-viec/chuyen-giao', { ...body, tamThoi: true })).status).toBe(400); // thiếu ngày trả lại
    expect((await call('post', boss, '/cong-viec/chuyen-giao', { ...body, ngayTraLai: later(3) })).status).toBe(400); // không tạm thời
    expect((await call('post', boss, '/cong-viec/chuyen-giao', { ...body, nguoiMoiChoTatCa: worker.id })).status).toBe(400); // người mới trùng người nguồn
    expect((await call('post', boss, '/cong-viec/chuyen-giao', { ...body, nguoiMoiChoTatCa: undefined })).status).toBe(400); // chưa chọn người mới
  });

  it('lô tạm thời: đến ngày trả lại sinh nhắc cho người làm lô, KHÔNG tự chuyển lại; lô trả lại điền sẵn đưa việc về người cũ', async () => {
    const x = await createTask(boss, { tieuDe: 'Việc tạm chuyển giả lập', nguoiThucHienId: worker.id });
    const created = await call('post', boss, '/cong-viec/chuyen-giao', { nguonId: worker.id, lyDo: 'NGHI_PHEP', tamThoi: true, ngayTraLai: later(2), nguoiMoiChoTatCa: helper.id, viec: [{ id: x }] });
    expect(created.status).toBe(201);
    const batchId = created.body.id as string;
    expect(created.body).toMatchObject({ tamThoi: true, ngayTraLai: later(2) });
    const key = `cg:${batchId}:tra-lai`;
    // Trước ngày trả lại: chưa nhắc.
    expect((await remindersOf(boss, new Date(`${later(1)}T03:00:00.000Z`))).map((r) => r.khoaId)).not.toContain(key);
    // Đến ngày trả lại: nhắc người làm lô; việc vẫn ở người mới.
    const due = await remindersOf(boss, new Date(`${later(2)}T03:00:00.000Z`));
    expect(due.find((r) => r.khoaId === key)?.moTa).toContain('trả việc cho');
    expect((await remindersOf(helper, new Date(`${later(2)}T03:00:00.000Z`))).map((r) => r.khoaId)).not.toContain(key);
    expect((await t.prisma.workTask.findUniqueOrThrow({ where: { id: x } })).assigneeId).toBe(helper.id);

    // Lô trả lại điền sẵn.
    const preview = await call('post', boss, `/cong-viec/chuyen-giao/${batchId}/tra-lai/xem-truoc`, {});
    expect(preview.status).toBe(201);
    expect(preview.body).toMatchObject({ traLaiLoId: batchId, dong: [expect.objectContaining({ nguoiCuId: helper.id, nguoiMoiId: worker.id, ketQua: 'DA_CHUYEN' })] });
    const back = await call('post', boss, `/cong-viec/chuyen-giao/${batchId}/tra-lai`, {});
    expect(back.status).toBe(201);
    expect(back.body).toMatchObject({ traLaiLoId: batchId, nguonId: worker.id });
    expect((await t.prisma.workTask.findUniqueOrThrow({ where: { id: x } })).assigneeId).toBe(worker.id);
    expect((await remindersOf(boss, new Date(`${later(3)}T03:00:00.000Z`))).map((r) => r.khoaId)).not.toContain(key);
    expect((await call('post', boss, `/cong-viec/chuyen-giao/${batchId}/tra-lai`, {})).status).toBe(409); // đã trả lại
  });

  it('cảnh báo quá tải khi xem trước; xác nhận mới tạo lô; sự kiện ghi giao khi quá tải', async () => {
    const y = await createTask(boss, { tieuDe: 'Việc quá tải giả lập', nguoiThucHienId: worker.id });
    const key = 'khoiLuongViec';
    const saved = await t.prisma.appSetting.findUnique({ where: { key } });
    try {
      await t.prisma.appSetting.upsert({ where: { key }, create: { key, value: { ...DEFAULT_KHOI_LUONG_VIEC_CONFIG, nguongSoViecMo: 1 } }, update: { value: { ...DEFAULT_KHOI_LUONG_VIEC_CONFIG, nguongSoViecMo: 1 } } });
      const body = { nguonId: worker.id, lyDo: 'DIEU_DONG', nguoiMoiChoTatCa: helper.id, viec: [{ id: y }] };
      const preview = await call('post', boss, '/cong-viec/chuyen-giao/xem-truoc', body);
      expect(preview.body).toMatchObject({ canXacNhanQuaTai: true, canhBao: [expect.objectContaining({ nguoiId: helper.id, mucTai: 'QUA_TAI' })] });
      const before = await t.prisma.workTaskTransferBatch.count({ where: { sourceUserId: worker.id } });
      expect((await call('post', boss, '/cong-viec/chuyen-giao', body)).status).toBe(409);
      expect(await t.prisma.workTaskTransferBatch.count({ where: { sourceUserId: worker.id } })).toBe(before);
      expect((await call('post', boss, '/cong-viec/chuyen-giao', { ...body, xacNhanQuaTai: true })).status).toBe(201);
      const event = await t.prisma.workTaskEvent.findFirstOrThrow({ where: { taskId: y, kind: 'CHUYEN_NGUOI' } });
      expect(event.content).toContain('Giao khi người nhận quá tải.');
    } finally {
      if (saved) await t.prisma.appSetting.update({ where: { key }, data: { value: saved.value as object } });
      else await t.prisma.appSetting.deleteMany({ where: { key } });
    }
  });

  it('đơn nghỉ dài ngày có việc đến hạn trong kỳ nghỉ → nhắc quản lý trực tiếp; nhân viên DA_NGHI còn việc → nhắc hằng ngày, không tự chuyển', async () => {
    const at = new Date(`${today}T03:00:00.000Z`);
    // Đơn nghỉ đã duyệt hai tuần, việc mở đến hạn giữa kỳ nghỉ.
    await createTask(boss, { tieuDe: 'Việc đến hạn khi nghỉ giả lập', nguoiThucHienId: worker.id, han: later(10) });
    const leave = await t.prisma.leaveRequest.create({ data: { employeeId: workerEmployeeId, symbol: 'P', fromDate: new Date(`${later(7)}T00:00:00.000Z`), toDate: new Date(`${later(20)}T00:00:00.000Z`), status: 'DA_DUYET' } });
    const leaveKey = `cg:nghi:${leave.id}`;
    const bossItems = await remindersOf(boss, at);
    expect(bossItems.find((r) => r.khoaId === leaveKey)?.moTa).toContain('cân nhắc chuyển giao');
    expect((await remindersOf(peer, at)).map((r) => r.khoaId)).not.toContain(leaveKey);

    // Nhân viên chuyển sang DA_NGHI còn việc mở: nhắc quản lý trực tiếp và ban giám đốc (có quyền toàn công ty), khóa theo ngày.
    const open = await t.prisma.workTask.count({ where: { assigneeId: worker.id, status: { in: ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TAM_DUNG'] } } });
    expect(open).toBeGreaterThan(0);
    await t.prisma.employee.update({ where: { id: workerEmployeeId }, data: { status: 'DA_NGHI' } });
    const day1 = await remindersOf(boss, at);
    expect(day1.find((r) => r.khoaId === `cg:da-nghi:${worker.id}:${today}`)?.moTa).toContain('đã nghỉ việc');
    expect((await remindersOf(director, at)).map((r) => r.khoaId)).toContain(`cg:da-nghi:${worker.id}:${today}`);
    expect((await remindersOf(peer, at)).map((r) => r.khoaId)).not.toContain(`cg:da-nghi:${worker.id}:${today}`);
    const nextDay = addCalendarDays(today, 1);
    expect((await remindersOf(boss, new Date(`${nextDay}T03:00:00.000Z`))).map((r) => r.khoaId)).toContain(`cg:da-nghi:${worker.id}:${nextDay}`);
    // Không tự chuyển: số việc mở của người đã nghỉ không đổi.
    expect(await t.prisma.workTask.count({ where: { assigneeId: worker.id, status: { in: ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TAM_DUNG'] } } })).toBe(open);
    // Lô chuyển giao của nhân viên đã nghỉ ghi nhân viên liên quan.
    const ids = (await t.prisma.workTask.findMany({ where: { assigneeId: worker.id, status: { in: ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM'] }, private: false }, select: { id: true } })).map((r) => r.id);
    const created = await call('post', director, '/cong-viec/chuyen-giao', { nguonId: worker.id, lyDo: 'NGHI_VIEC', nguoiMoiChoTatCa: helper.id, viec: ids.map((id) => ({ id })) });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ nhanVienDaNghiId: workerEmployeeId, lyDo: 'NGHI_VIEC' });
    // Người làm lô là ban giám đốc, không phải quản lý trực tiếp của người mới: việc về CHO_NHAN.
    expect((await t.prisma.workTask.findUniqueOrThrow({ where: { id: ids[0]! } })).status).toBe('CHO_NHAN');
  });
});

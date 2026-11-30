// M20-1 (docs/53 mục 4, kiểm thử 1–5 và 8): giao việc — luồng, hạn, tự hoàn thành, quyền xem.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import {
  addCalendarWorkingDays,
  approvalWaitExceeded,
  averageQuality,
  endOfVnDay,
  lateWorkingDays,
  parseDue,
  pausedWorkingDays,
  qualityPointForKpi,
  shiftDue,
  vnDate,
  workingDaysAfter,
  type WorkCalendar,
} from '../../app/server/src/work/work-calendar.js';
import { DEFAULT_GIAO_VIEC_CONFIG, giaoViecConfigFrom } from '../../app/server/src/work/work-config.js';
import { linkPath } from '../../app/server/src/work/work-links.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const WEEKDAY: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: [] };
const INTERNAL: Role[] = ['QUAN_TRI', 'PHONG_HOP_DONG', 'THU_KHO', 'PHONG_VAT_TU', 'KE_TOAN', 'KE_TOAN_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'CHI_HUY_TRUONG', 'PHAP_CHE', 'KY_THUAT_HIEN_TRUONG', 'DOI_TRUONG', 'PHONG_THIET_BI', 'TRAM_TRUONG', 'PHONG_KE_HOACH', 'PHONG_NHAN_SU'];
const EXTERNAL: Role[] = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'];

describe('M20-1: hàm thuần lịch, cấu hình, liên kết, điểm chất lượng', () => {
  it('ngày trễ theo ngày lịch Việt Nam; cùng ngày là 0 dù khác giờ; âm là sớm', () => {
    const due = endOfVnDay('2026-03-02');
    expect(vnDate(due)).toBe('2026-03-02');
    expect(lateWorkingDays(new Date('2026-03-02T02:00:00.000Z'), due, WEEKDAY)).toBe(0);
    expect(lateWorkingDays(new Date('2026-03-02T10:00:00.000Z'), new Date('2026-03-02T01:00:00.000Z'), WEEKDAY)).toBe(0);
    expect(lateWorkingDays(new Date('2026-03-03T02:00:00.000Z'), due, WEEKDAY)).toBe(1);
    expect(lateWorkingDays(due, endOfVnDay('2026-03-04'), WEEKDAY)).toBe(-2);
    expect(workingDaysAfter('2026-03-02', '2026-03-04', WEEKDAY)).toBe(2);
    expect(workingDaysAfter('2026-03-02', '2026-03-05', WEEKDAY)).toBe(3);
    expect(approvalWaitExceeded(new Date('2026-03-02T02:00:00.000Z'), new Date('2026-03-04T04:00:00.000Z'), 1, WEEKDAY)).toBe(false);
    expect(approvalWaitExceeded(new Date('2026-03-02T02:00:00.000Z'), new Date('2026-03-05T04:00:00.000Z'), 1, WEEKDAY)).toBe(true);
  });

  it('tạm dừng cộng ngày làm việc; hạn chỉ ngày vẫn hết ngày Việt Nam; hạn có giờ giữ giờ', () => {
    const paused = new Date('2026-03-02T03:00:00.000Z');
    const resumed = new Date('2026-03-04T03:00:00.000Z');
    expect(pausedWorkingDays(paused, resumed, WEEKDAY)).toBe(2);
    expect(pausedWorkingDays(paused, new Date('2026-03-02T12:00:00.000Z'), WEEKDAY)).toBe(0);
    const holiday: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-03-03'] };
    expect(pausedWorkingDays(paused, resumed, holiday)).toBe(1);
    expect(vnDate(shiftDue(endOfVnDay('2026-03-06'), true, 1, WEEKDAY))).toBe('2026-03-09');
    expect(shiftDue(endOfVnDay('2026-03-06'), true, 1, WEEKDAY).toISOString()).toBe(endOfVnDay('2026-03-09').toISOString());
    expect(shiftDue(new Date('2026-03-06T08:00:00.000Z'), false, 1, WEEKDAY).toISOString()).toBe('2026-03-09T08:00:00.000Z');
    expect(addCalendarWorkingDays('2026-03-09', -1, WEEKDAY)).toBe('2026-03-06');
    expect(parseDue('2026-03-02')?.dateOnly).toBe(true);
    expect(parseDue('không-phải-ngày')).toBeNull();
  });

  it('cấu hình hỏng thì về mặc định từng trường; điểm tự hoàn thành không vào DIEM_CHAT_LUONG_VIEC', () => {
    expect(giaoViecConfigFrom(undefined)).toEqual(DEFAULT_GIAO_VIEC_CONFIG);
    expect(giaoViecConfigFrom({ tuNhanKhiQuanLyGiao: 'co', gioChoNhan: -1, ngayLamViec: [8, 'hai'], ngayNghi: ['2026-02-31', '2026-04-30'] })).toMatchObject({
      tuNhanKhiQuanLyGiao: true,
      gioChoNhan: 24,
      ngayLamViec: [1, 2, 3, 4, 5],
      ngayNghi: ['2026-04-30'],
    });
    expect(giaoViecConfigFrom({ tuNhanKhiQuanLyGiao: false, ngayChoDuyetKetQua: 1 }).tuNhanKhiQuanLyGiao).toBe(false);
    expect(qualityPointForKpi({ autoCompleted: true, quality: 5 })).toBeNull();
    expect(qualityPointForKpi({ autoCompleted: false, quality: null })).toBeNull();
    expect(qualityPointForKpi({ autoCompleted: false, quality: 4 })).toBe(4);
    expect(averageQuality([qualityPointForKpi({ autoCompleted: true, quality: 1 }), 4, null])).toBe(4);
  });

  it('đường dẫn liên kết không có dấu #; nhân viên và khác không mở; mã sai thì không có đường', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(linkPath('NHAT_KY', { id })).toBe(`nhat-ky/${id}`);
    expect(linkPath('PHU_LUC', { id, contractId: id })).toBe(`hop-dong/${id}`);
    expect(linkPath('CONG_VIEC_TIEN_DO', { id, projectId: id })).toBe(`du-an/${id}/tien-do/viec/${id}`);
    expect(linkPath('DON_MUA', { id, projectId: id })).toBe(`du-an/${id}/kho/don-mua/${id}`);
    expect(linkPath('CO_HOI_DU_THAU', { id })).toBe(`dau-thau/co-hoi/${id}`);
    expect(linkPath('NHAN_VIEN', { id })).toBeNull();
    expect(linkPath('KHAC', { id: 'ghi-chu' })).toBeNull();
    expect(linkPath('HOP_DONG', { id: 'không-phải-mã' })).toBeNull();
  });

  it('mọi vai trò nội bộ giao được việc; tài khoản ngoài không có quyền này', () => {
    for (const role of INTERNAL) expect(ROLE_PERMISSIONS[role], role).toContain('GIAO_VIEC');
    for (const role of EXTERNAL) expect(ROLE_PERMISSIONS[role], role).not.toContain('GIAO_VIEC');
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toEqual(expect.arrayContaining(['GIAO_VIEC_XEM_TOAN_CONG_TY', 'VIEC_DINH_KY_SUA', 'BAO_CAO_MAU_SUA', 'BAO_CAO_XEM_TAT_CA', 'KPI_CA_NHAN_XEM_TOAN_BO']));
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toContain('VIEC_DINH_KY_SUA');
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toContain('VIEC_DINH_KY_SUA');
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).not.toContain('GIAO_VIEC_XEM_TOAN_CONG_TY');
    expect(ROLE_PERMISSIONS.QUAN_TRI).toContain('KPI_CA_NHAN_CAU_HINH');
  });
});

describe.skipIf(!hasDatabase)('M20-1: API giao việc (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let assigner: TestUser;
  let assignee: TestUser;
  let boss: TestUser;
  let worker: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let reviewer: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let board: TestUser;
  let office: TestUser;
  let head: TestUser;
  let staff: TestUser;
  let follower: TestUser;
  let external: TestUser;
  let direct: TestUser;
  let childUnitId: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const message = (body: { message?: string }) => body.message ?? '';

  async function unit(name: string, parentId?: string) {
    const row = await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name, type: 'PHONG', parentId: parentId ?? null, validFrom: new Date('2026-01-01') } });
    return row.id;
  }
  async function employ(user: TestUser, orgUnitId: string, managerId?: string) {
    return t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập', orgUnitId, managerId: managerId ?? null, userId: user.id } });
  }
  const taskBody = (nguoiThucHienId: string, extra: Record<string, unknown> = {}) => ({ tieuDe: 'Việc giả lập', han: '2026-06-15', nguoiThucHienId, ...extra });

  async function withConfig(value: object, run: () => Promise<void>) {
    const key = 'giaoViec';
    const before = await t.prisma.appSetting.findUnique({ where: { key } });
    await t.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    try {
      await run();
    } finally {
      if (before) await t.prisma.appSetting.update({ where: { key }, data: { value: before.value ?? {} } });
      else await t.prisma.appSetting.delete({ where: { key } }).catch(() => undefined);
    }
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án giao việc giả lập');
    projectB = await createProject(t.prisma, 'Dự án khác giao việc giả lập');
    assigner = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    assignee = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    boss = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    worker = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    reviewer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    outsider = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectB }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    office = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    head = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    staff = await createUser(t.prisma, [{ role: 'TRAM_TRUONG', projectId: null }]);
    follower = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    const rootId = await unit('Khối giả lập');
    const parentId = await unit('Phòng cha giả lập', rootId);
    childUnitId = await unit('Tổ con giả lập', parentId);
    const headEmployee = await employ(head, parentId);
    await t.prisma.orgUnit.update({ where: { id: parentId }, data: { headEmployeeId: headEmployee.id } });
    await employ(staff, childUnitId);
    const bossEmployee = await employ(boss, rootId);
    direct = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    await employ(direct, rootId, bossEmployee.id);
    const mid = await employ(await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]), rootId, bossEmployee.id);
    await employ(worker, rootId, mid.id);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử 1: nhận, từ chối, tự nhận khi quản lý giao, giao cho mình, mỗi thao tác một sự kiện, sự kiện không sửa xóa', async () => {
    const waiting = await post(assigner, '/cong-viec', taskBody(assignee.id, { duAnId: projectA, theoDoi: [follower.id] }));
    expect(waiting.trangThai).toBe('CHO_NHAN');
    expect(waiting.canDuyetKetQua).toBe(true);
    expect(waiting.suKien).toHaveLength(1);
    expect(waiting.suKien[0].loai).toBe('GIAO');
    const accepted = await post(assignee, `/cong-viec/${waiting.id}/nhan`);
    expect(accepted.trangThai).toBe('DA_NHAN');
    expect(accepted.suKien).toHaveLength(2);
    expect(accepted.suKien[1].loai).toBe('NHAN');
    const todayAssignee = await get(assignee, '/hom-nay');
    expect(todayAssignee.muc).toEqual(expect.arrayContaining([expect.objectContaining({ doiTuongId: waiting.id, nhom: 'TOI_LAM', loai: 'CONG_VIEC', maNguon: 'CONG_VIEC' })]));
    const todayFollower = await get(follower, '/hom-nay');
    expect(todayFollower.muc).toEqual(expect.arrayContaining([expect.objectContaining({ doiTuongId: waiting.id, nhom: 'TOI_THEO_DOI' })]));

    const refused = await post(assigner, '/cong-viec', taskBody(assignee.id));
    expect((await post(assignee, `/cong-viec/${refused.id}/tu-choi`, {}, 400)).message).toBeTruthy();
    const declined = await post(assignee, `/cong-viec/${refused.id}/tu-choi`, { lyDo: 'Không đúng việc của tôi.' });
    expect(declined.trangThai).toBe('TU_CHOI_NHAN');
    expect(declined.suKien.map((event: { loai: string }) => event.loai)).toEqual(['GIAO', 'TU_CHOI']);

    const managed = await post(boss, '/cong-viec', taskBody(direct.id));
    expect(managed.trangThai).toBe('DA_NHAN');
    expect(managed.suKien).toHaveLength(1);
    const refuseManaged = await post(direct, `/cong-viec/${managed.id}/tu-choi`, { lyDo: 'Không nhận.' }, 409);
    expect(message(refuseManaged)).toBe('Việc do quản lý giao đã được nhận, không từ chối được.');

    const commanded = await post(chief, '/cong-viec', taskBody(engineer.id, { duAnId: projectA }));
    expect(commanded.trangThai).toBe('DA_NHAN');
    expect(message(await post(engineer, `/cong-viec/${commanded.id}/tu-choi`, { lyDo: 'Không.' }, 409))).toBe('Việc do quản lý giao đã được nhận, không từ chối được.');

    const own = await post(assigner, '/cong-viec', taskBody(assigner.id));
    expect(own.trangThai).toBe('DA_NHAN');
    expect(own.canDuyetKetQua).toBe(false);
    expect(own.suKien).toEqual([expect.objectContaining({ loai: 'GIAO' })]);

    await withConfig({ tuNhanKhiQuanLyGiao: false }, async () => {
      const manual = await post(boss, '/cong-viec', taskBody(direct.id, { tieuDe: 'Tắt tự nhận' }));
      expect(manual.trangThai).toBe('CHO_NHAN');
      const declinedManual = await post(direct, `/cong-viec/${manual.id}/tu-choi`, { lyDo: 'Xin giao người khác.' });
      expect(declinedManual.trangThai).toBe('TU_CHOI_NHAN');
    });

    const eventId = waiting.suKien[0].id as string;
    await expect(t.prisma.workTaskEvent.update({ where: { id: eventId }, data: { content: 'sửa' } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.workTaskEvent.delete({ where: { id: eventId } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.$executeRawUnsafe('TRUNCATE TABLE "WorkTaskEvent"')).rejects.toThrow(/chỉ được thêm/);
  });

  it('kiểm thử 2: duyệt và không duyệt gia hạn; người khác không duyệt; tự giao thì đổi hạn ngay', async () => {
    const created = await post(assigner, '/cong-viec', taskBody(assignee.id, { han: '2026-06-01', nguoiDuyetKetQuaId: reviewer.id, theoDoi: [follower.id] }));
    await post(assignee, `/cong-viec/${created.id}/nhan`);
    const asked = await post(assignee, `/cong-viec/${created.id}/gia-han`, { hanMoi: '2026-06-20', lyDo: 'Chờ vật tư giả lập.' });
    expect(asked.giaHanCho.lyDo).toBe('Chờ vật tư giả lập.');
    expect(asked.soLanGiaHan).toBe(0);
    expect(message(await post(assignee, `/cong-viec/${created.id}/gia-han`, { hanMoi: '2026-06-21', lyDo: 'Thêm.' }, 409))).toBe('Đang có đề nghị gia hạn chờ duyệt.');
    expect(message(await post(reviewer, `/cong-viec/${created.id}/duyet-gia-han`, { dongY: true }, 403))).toBe('Chỉ người giao mới duyệt gia hạn.');
    expect(message(await post(follower, `/cong-viec/${created.id}/duyet-gia-han`, { dongY: true }, 403))).toBe('Chỉ người giao mới duyệt gia hạn.');
    const rejected = await post(assigner, `/cong-viec/${created.id}/duyet-gia-han`, { dongY: false, lyDo: 'Chưa đủ căn cứ.' });
    expect(rejected.hanHieuLuc).toBe(created.hanHieuLuc);
    expect(rejected.hanGoc).toBe(created.hanGoc);
    expect(rejected.soLanGiaHan).toBe(0);
    expect(rejected.giaHanCho).toBeNull();
    await post(assignee, `/cong-viec/${created.id}/gia-han`, { hanMoi: '2026-06-18', lyDo: 'Xin lại.' });
    const approved = await post(assigner, `/cong-viec/${created.id}/duyet-gia-han`, { dongY: true });
    expect(approved.hanGoc).toBe(created.hanGoc);
    expect(approved.hanHieuLuc).not.toBe(created.hanHieuLuc);
    expect(vnDate(new Date(approved.hanHieuLuc))).toBe('2026-06-18');
    expect(approved.soLanGiaHan).toBe(1);
    expect(approved.suKien.filter((event: { loai: string }) => event.loai === 'DUYET_GIA_HAN')).toHaveLength(1);

    const own = await post(assigner, '/cong-viec', taskBody(assigner.id, { han: '2026-06-01', tieuDe: 'Việc tự giao gia hạn' }));
    const before = own.suKien.length as number;
    const shifted = await post(assigner, `/cong-viec/${own.id}/gia-han`, { hanMoi: '2026-06-10', lyDo: 'Tự dời.' });
    expect(shifted.soLanGiaHan).toBe(1);
    expect(vnDate(new Date(shifted.hanHieuLuc))).toBe('2026-06-10');
    expect(shifted.hanGoc).toBe(own.hanGoc);
    expect(shifted.giaHanCho).toBeNull();
    expect(shifted.suKien).toHaveLength(before + 1);
    expect(shifted.suKien.at(-1).loai).toBe('DUYET_GIA_HAN');
  });

  it('kiểm thử 3: việc con, danh mục kiểm, chất lượng 1–5, trả lại, người làm không tự duyệt', async () => {
    const parent = await post(assignee, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Việc cha', cheDoTienDo: 'THEO_VIEC_CON' }));
    const child = await post(assignee, '/cong-viec', taskBody(engineer.id, { tieuDe: 'Việc con còn mở', viecChaId: parent.id, canDuyetKetQua: false }));
    expect(child.viecChaId).toBe(parent.id);
    expect(child.nguoiGiao.id).toBe(assignee.id);
    const blocked = await post(assignee, `/cong-viec/${parent.id}/bao-xong`, { ketQua: 'Xong cha.' }, 409);
    expect(message(blocked)).toContain(`${child.so} — Việc con còn mở`);
    await post(engineer, `/cong-viec/${child.id}/nhan`);
    await post(engineer, `/cong-viec/${child.id}/bao-xong`, { ketQua: 'Xong con.' });
    const parentAfterChild = await get(assignee, `/cong-viec/${parent.id}`);
    expect(parentAfterChild.phanTram).toBe(100);
    expect(parentAfterChild.suKien).toHaveLength(1);

    const checks = await post(assigner, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Việc có mục kiểm', danhMuc: [{ noiDung: 'Chụp ảnh hiện trường' }, { noiDung: 'Ghi biên bản' }] }));
    await post(assignee, `/cong-viec/${checks.id}/nhan`);
    const missing = await post(assignee, `/cong-viec/${checks.id}/bao-xong`, {}, 400);
    expect(message(missing)).toContain('Chụp ảnh hiện trường');
    const itemId = checks.danhMuc[0].id as string;
    await post(assignee, `/cong-viec/${checks.id}/muc/${itemId}`, { xong: true });
    const reported = await post(assignee, `/cong-viec/${checks.id}/bao-xong`, { ketQua: 'Đã làm', boQua: [{ mucId: checks.danhMuc[1].id, lyDo: 'Không áp dụng giả lập.' }] });
    expect(reported.trangThai).toBe('CHO_DUYET_KET_QUA');
    expect(reported.suKien.filter((event: { loai: string }) => event.loai === 'BAO_XONG')).toHaveLength(1);
    expect(message(await post(assigner, `/cong-viec/${checks.id}/duyet-ket-qua`, { chatLuong: 0 }, 400))).toBeTruthy();
    expect(message(await post(assigner, `/cong-viec/${checks.id}/duyet-ket-qua`, { chatLuong: 6 }, 400))).toBeTruthy();
    expect(message(await post(assignee, `/cong-viec/${checks.id}/duyet-ket-qua`, { chatLuong: 4 }, 403))).toBe('Người thực hiện không tự duyệt kết quả và không tự đánh giá.');
    const returned = await post(assigner, `/cong-viec/${checks.id}/tra-lai`, { lyDo: 'Thiếu ảnh.' });
    expect(returned.trangThai).toBe('DANG_LAM');
    expect(returned.soLanTraLai).toBe(1);
    await post(assignee, `/cong-viec/${checks.id}/bao-xong`, { ketQua: 'Đã bổ sung.' });
    const graded = await post(assigner, `/cong-viec/${checks.id}/duyet-ket-qua`, { chatLuong: 4, nhanXet: 'Đạt.', soNgayTre: 99 });
    expect(graded.trangThai).toBe('HOAN_THANH');
    expect(graded.danhGia.chatLuong).toBe(4);
    expect(graded.danhGia.soNgayTre).not.toBe(99);
    await expect(t.prisma.workTaskReview.update({ where: { taskId: checks.id }, data: { quality: 5 } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.workTaskReview.delete({ where: { taskId: checks.id } })).rejects.toThrow(/chỉ được thêm/);
    const noted = await post(assigner, `/cong-viec/${checks.id}/binh-luan`, { noiDung: 'Nhận xét bổ sung.' });
    expect(noted.trangThai).toBe('HOAN_THANH');
    expect(noted.danhGia.chatLuong).toBe(4);
    expect(noted.suKien.at(-1).loai).toBe('BINH_LUAN');
  });

  it('kiểm thử 4: số ngày trễ theo lúc báo xong, duyệt chậm không tăng, tạm dừng dời hạn, không nhận số nhập tay', async () => {
    const sameDay = await post(assigner, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Cùng ngày', han: '2026-06-01' }));
    await post(assignee, `/cong-viec/${sameDay.id}/nhan`);
    await post(assignee, `/cong-viec/${sameDay.id}/bao-xong`, { ketQua: 'Xong.' });
    await t.prisma.workTask.update({
      where: { id: sameDay.id },
      data: { reportedDoneAt: new Date('2026-06-01T02:00:00.000Z'), effectiveDueAt: new Date('2026-06-01T08:00:00.000Z'), dueDateOnly: false },
    });
    const gradedSame = await post(assigner, `/cong-viec/${sameDay.id}/duyet-ket-qua`, { chatLuong: 3, soNgayTre: 99 });
    expect(gradedSame.danhGia.soNgayTre).toBe(0);
    expect(gradedSame.lucBaoXongDuocDuyet).toBe(new Date('2026-06-01T02:00:00.000Z').toISOString());

    const late = await post(assigner, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Trễ một ngày', han: '2026-06-01' }));
    await post(assignee, `/cong-viec/${late.id}/nhan`);
    await post(assignee, `/cong-viec/${late.id}/bao-xong`, { ketQua: 'Xong trễ.' });
    await t.prisma.workTask.update({
      where: { id: late.id },
      data: { reportedDoneAt: new Date('2026-06-02T02:00:00.000Z'), effectiveDueAt: endOfVnDay('2026-06-01') },
    });
    const gradedLate = await post(assigner, `/cong-viec/${late.id}/duyet-ket-qua`, { chatLuong: 2 });
    expect(gradedLate.danhGia.soNgayTre).toBe(1);

    const paused = await post(assigner, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Việc tạm dừng', han: '2026-06-01' }));
    await post(assignee, `/cong-viec/${paused.id}/nhan`);
    await post(assigner, `/cong-viec/${paused.id}/tam-dung`, { lyDo: 'Chờ mặt bằng.' });
    const pausedAt = new Date(Date.now() - 14 * 86_400_000);
    await t.prisma.workTask.update({ where: { id: paused.id }, data: { pausedAt } });
    const resumed = await post(assigner, `/cong-viec/${paused.id}/tiep-tuc`);
    expect(new Date(resumed.hanHieuLuc).getTime()).toBeGreaterThan(new Date(paused.hanHieuLuc).getTime());
    expect(resumed.hanGoc).toBe(paused.hanGoc);
    await post(assignee, `/cong-viec/${paused.id}/bao-xong`, { ketQua: 'Làm tiếp.' });
    const reportedAt = new Date('2026-06-02T02:00:00.000Z');
    await t.prisma.workTask.update({ where: { id: paused.id }, data: { reportedDoneAt: reportedAt } });
    const gradedPause = await post(assigner, `/cong-viec/${paused.id}/duyet-ket-qua`, { chatLuong: 4, soNgayTre: 99 });
    const againstOriginal = lateWorkingDays(reportedAt, new Date(paused.hanHieuLuc), WEEKDAY);
    expect(gradedPause.danhGia.soNgayTre).toBeLessThan(againstOriginal);
    expect(gradedPause.danhGia.soNgayTre).not.toBe(99);
  });

  it('kiểm thử 5: quá 2N ngày làm việc thì tự hoàn thành, không có điểm; tắt cấu hình thì không tự hoàn thành', async () => {
    await withConfig({ ...DEFAULT_GIAO_VIEC_CONFIG, ngayChoDuyetKetQua: 1, tuHoanThanh: true }, async () => {
      const created = await post(assigner, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Chờ duyệt quá hạn' }));
      await post(assignee, `/cong-viec/${created.id}/nhan`);
      await post(assignee, `/cong-viec/${created.id}/bao-xong`, { ketQua: 'Đã xong, chờ duyệt.' });
      await t.prisma.workTask.update({ where: { id: created.id }, data: { reportedDoneAt: new Date('2026-03-02T02:00:00.000Z') } });
      const early = await post(admin, '/cong-viec/tien-trinh', { luc: '2026-03-04T04:00:00.000Z' });
      expect((await get(assigner, `/cong-viec/${created.id}`)).trangThai).toBe('CHO_DUYET_KET_QUA');
      expect(early.daXuLy).toBe(0);
      const ran = await post(admin, '/cong-viec/tien-trinh', { luc: '2026-03-05T04:00:00.000Z' });
      expect(ran.daXuLy).toBeGreaterThanOrEqual(1);
      const done = await get(assigner, `/cong-viec/${created.id}`);
      expect(done.trangThai).toBe('HOAN_THANH');
      expect(done.tuHoanThanh).toBe(true);
      expect(done.danhGia).toBeNull();
      expect(done.lucBaoXongDuocDuyet).toBeNull();
      const auto = done.suKien.filter((event: { loai: string }) => event.loai === 'TU_HOAN_THANH');
      expect(auto).toEqual([expect.objectContaining({ noiDung: 'Tự hoàn thành do người giao không duyệt', nguoiId: null })]);
      expect(qualityPointForKpi({ autoCompleted: true, quality: null })).toBeNull();
      expect(await t.prisma.workTaskReview.findUnique({ where: { taskId: created.id } })).toBeNull();
    });

    await withConfig({ ...DEFAULT_GIAO_VIEC_CONFIG, tuHoanThanh: false, ngayChoDuyetKetQua: 1 }, async () => {
      const created = await post(assigner, '/cong-viec', taskBody(assignee.id, { tieuDe: 'Không tự hoàn thành' }));
      await post(assignee, `/cong-viec/${created.id}/nhan`);
      await post(assignee, `/cong-viec/${created.id}/bao-xong`, { ketQua: 'Vẫn chờ.' });
      await t.prisma.workTask.update({ where: { id: created.id }, data: { reportedDoneAt: new Date('2026-03-02T02:00:00.000Z') } });
      await post(admin, '/cong-viec/tien-trinh', { luc: '2026-04-01T04:00:00.000Z' });
      expect((await get(assigner, `/cong-viec/${created.id}`)).trangThai).toBe('CHO_DUYET_KET_QUA');
    });
  });

  it('kiểm thử 8: người ngoài không thấy, riêng tư, chuỗi quản lý, trưởng đơn vị, dự án, tài khoản ngoài, liên kết chỉ nhãn', async () => {
    const open = await post(assigner, '/cong-viec', taskBody(engineer.id, { duAnId: projectA, tieuDe: 'Việc của dự án' }));
    const hidden = await post(assigner, '/cong-viec', taskBody(worker.id, { tieuDe: 'Việc không dự án', riengTu: false }));
    const secret = await post(assigner, '/cong-viec', taskBody(worker.id, { tieuDe: 'Việc riêng', riengTu: true }));
    const unitTask = await post(staff, '/cong-viec', taskBody(staff.id, { donViId: childUnitId, tieuDe: 'Việc của tổ', riengTu: false }));
    const unitSecret = await post(staff, '/cong-viec', taskBody(staff.id, { donViId: childUnitId, tieuDe: 'Việc riêng của tổ', riengTu: true }));

    const outsiderList = await get(outsider, '/cong-viec');
    for (const id of [open.id, hidden.id, secret.id, unitTask.id]) expect(outsiderList.map((row: { id: string }) => row.id)).not.toContain(id);
    expect(message(await get(outsider, `/cong-viec/${open.id}`, 404))).toBe('Không tìm thấy việc.');

    expect(message(await get(engineer, `/cong-viec/${secret.id}`, 404))).toBe('Không tìm thấy việc.');
    expect(message(await get(head, `/cong-viec/${secret.id}`, 404))).toBe('Không tìm thấy việc.');
    expect(message(await get(boss, `/cong-viec/${secret.id}`, 404))).toBe('Không tìm thấy việc.');
    expect((await get(board, `/cong-viec/${secret.id}`)).id).toBe(secret.id);
    expect((await get(worker, `/cong-viec/${secret.id}`)).id).toBe(secret.id);

    expect((await get(boss, `/cong-viec/${hidden.id}`)).id).toBe(hidden.id);
    expect((await get(head, `/cong-viec/${unitTask.id}`)).id).toBe(unitTask.id);
    expect(message(await get(head, `/cong-viec/${unitSecret.id}`, 404))).toBe('Không tìm thấy việc.');

    const officeList = (await get(office, '/cong-viec')).map((row: { id: string }) => row.id);
    expect(officeList).toContain(open.id);
    expect(officeList).not.toContain(secret.id);
    expect(officeList).not.toContain(hidden.id);

    for (const url of ['/cong-viec', `/cong-viec/${open.id}`, '/cau-hinh/giao-viec']) {
      expect(message(await get(external, url, 403))).toBe('Tài khoản ngoài không được dùng chức năng này.');
    }
    expect(message(await post(external, '/cong-viec', taskBody(engineer.id), 403))).toBe('Tài khoản ngoài không được dùng chức năng này.');

    const diary = await t.prisma.siteDiary.create({
      data: { projectId: projectB, date: new Date('2026-06-02'), shift: 'CA_NGAY', authorId: admin.id, syncKey: uniq('nk') },
    });
    const linked = await post(assigner, '/cong-viec', taskBody(engineer.id, {
      duAnId: projectA,
      tieuDe: 'Việc gắn nhật ký',
      lienKet: [{ loai: 'NHAT_KY', ma: diary.id, nhan: 'Nhật ký công trường khác' }],
    }));
    const seenByAssignee = (await get(engineer, `/cong-viec/${linked.id}`)).lienKet[0];
    expect(seenByAssignee).toEqual({ loai: 'NHAT_KY', nhan: 'Nhật ký công trường khác', moDuoc: false });
    expect(seenByAssignee.ma).toBeUndefined();
    expect(seenByAssignee.duongDan).toBeUndefined();
    const seenByAdmin = (await get(admin, `/cong-viec/${linked.id}`)).lienKet[0];
    expect(seenByAdmin.moDuoc).toBe(true);
    expect(seenByAdmin.ma).toBe(diary.id);
    expect(seenByAdmin.duongDan).toBe(`nhat-ky/${diary.id}`);
  });

  it('cấu hình giao việc: người nội bộ xem, chỉ người xem toàn công ty sửa; giá trị hỏng đọc ra mặc định', async () => {
    const current = await get(assigner, '/cau-hinh/giao-viec');
    expect(current.tuNhanKhiQuanLyGiao).toBe(true);
    expect(message(await put(assigner, '/cau-hinh/giao-viec', { ...DEFAULT_GIAO_VIEC_CONFIG }, 403))).toContain('toàn công ty');
    const saved = await put(board, '/cau-hinh/giao-viec', { ...DEFAULT_GIAO_VIEC_CONFIG, mocNhacNgay: 2 });
    expect(saved.mocNhacNgay).toBe(2);
    await put(board, '/cau-hinh/giao-viec', DEFAULT_GIAO_VIEC_CONFIG);
    await t.prisma.appSetting.update({ where: { key: 'giaoViec' }, data: { value: { gioChoNhan: 'nhiều' } } });
    expect((await get(admin, '/cau-hinh/giao-viec')).gioChoNhan).toBe(24);
    await t.prisma.appSetting.delete({ where: { key: 'giaoViec' } });
  });
});

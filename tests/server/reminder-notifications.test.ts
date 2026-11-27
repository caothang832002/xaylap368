// M7-2 (docs/46 mục M7): lớp gửi nhắc — thông báo trong ứng dụng, giao diện Notifier để sau thêm email, Zalo.
// Bài bắt buộc của đặc tả: một mục không nhắc trùng trong cùng mốc; người dùng chỉ nhận nhắc của dự án mình.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { dueText, IN_APP_CHANNEL, InAppNotifier, NOTIFIERS, ReminderNotificationService, type Notifier, type ReminderMessage } from '../../app/server/src/reminders/notifier.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M7-2: hàm thuần', () => {
  it('câu thời hạn của lần nhắc: còn mấy ngày, đến hạn hôm nay, quá hạn mấy ngày', () => {
    expect(dueText({ kind: 'MOC', moc: 15, daysLeft: 9 })).toBe('còn 9 ngày');
    expect(dueText({ kind: 'MOC', moc: 7, daysLeft: 0 })).toBe('đến hạn hôm nay');
    expect(dueText({ kind: 'QUA_HAN', daysLeft: -4 })).toBe('đã quá hạn 4 ngày');
  });
});

describe.skipIf(!hasDatabase)('M7-2: gửi nhắc trong ứng dụng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let editor: TestUser;
  let keeper: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let service: ReminderNotificationService;
  let policyId: string;

  const ctx = async (u: TestUser) => (await loadUserContext(t.prisma, u.id))!;
  const mine = (u: TestUser) => t.prisma.reminderNotification.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } });
  const policy = (extra: object = {}) => ({ loai: 'BEN_THU_BA', benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Xây lắp 368 (giả lập)', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega', soHopDong: 'BH-GL-GN', hieuLucTu: '2029-01-01', hieuLucDen: '2029-12-31', ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    service = t.app.get(ReminderNotificationService);
    projectId = await createProject(t.prisma, 'Dự án gửi nhắc giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (gửi nhắc)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    policyId = (await api(t.app, editor).post(`/du-an/${projectId}/bao-hiem`, policy()).expect(201)).body.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('một mục không nhắc trùng trong cùng mốc: gửi lại trong mốc 15 không thêm thông báo; sang mốc 7 và khi quá hạn mới nhắc lại một lần', async () => {
    const me = await ctx(keeper);
    expect(await service.dispatchFor(me, day('2029-11-01'))).toBe(0); // còn 60 ngày: chưa đến mốc nào
    expect(await service.dispatchFor(me, day('2029-12-17'))).toBe(1); // còn 14 ngày: mốc 15
    expect(await service.dispatchFor(me, day('2029-12-17'))).toBe(0); // chạy lại cùng ngày
    expect(await service.dispatchFor(me, day('2029-12-22'))).toBe(0); // còn 9 ngày: vẫn mốc 15
    expect(await mine(keeper)).toHaveLength(1);
    expect(await service.dispatchFor(me, day('2029-12-26'))).toBe(1); // còn 5 ngày: mốc 7
    expect(await service.dispatchFor(me, day('2029-12-30'))).toBe(0);
    expect(await service.dispatchFor(me, day('2030-01-02'))).toBe(1); // quá hạn
    expect(await service.dispatchFor(me, day('2030-01-20'))).toBe(0); // quá hạn lâu hơn: không nhắc lại
    const rows = await mine(keeper);
    expect(rows.map((r) => r.key)).toEqual([`BAO_HIEM:${policyId}:MOC-15`, `BAO_HIEM:${policyId}:MOC-7`, `BAO_HIEM:${policyId}:QUA_HAN`]);
    expect(rows[0]).toMatchObject({ kind: 'BAO_HIEM', entityId: policyId, projectId, level: 'MOC', milestone: 15, channels: [IN_APP_CHANNEL], readAt: null });
    expect(rows[0].message).toMatch(/BH-GL-GN/);
    // Hai lượt gửi chạy cùng lúc cũng không trùng (ràng buộc duy nhất theo người nhận và khóa).
    const me2 = await ctx(editor);
    const both = await Promise.all([service.dispatchFor(me2, day('2029-12-17')), service.dispatchFor(me2, day('2029-12-17'))]);
    expect(both[0] + both[1]).toBe(1);
    expect(await mine(editor)).toHaveLength(1);
  });

  it('người dùng chỉ nhận nhắc của dự án mình; hộp thông báo chỉ có thông báo của chính mình', async () => {
    expect(await service.dispatchFor(await ctx(outsider), day('2029-12-17'))).toBe(0);
    expect(await mine(outsider)).toEqual([]);
    const inbox = (await api(t.app, keeper).get('/thong-bao').expect(200)).body;
    expect(inbox.muc).toHaveLength(3);
    expect(inbox.chuaDoc).toBe(3);
    expect(inbox.muc.every((m: { duAnId: string; loai: string; kenh: string[] }) => m.duAnId === projectId && m.loai === 'BAO_HIEM' && m.kenh.includes('UNG_DUNG'))).toBe(true);
    expect((await api(t.app, outsider).get('/thong-bao').expect(200)).body.muc.filter((m: { duAnId: string }) => m.duAnId === projectId)).toEqual([]);
    // Không đánh dấu được thông báo của người khác.
    await api(t.app, outsider).post(`/thong-bao/${inbox.muc[0].id}/da-doc`).expect(404);
    await api(t.app, editor).post(`/thong-bao/${inbox.muc[0].id}/da-doc`).expect(404);
    expect((await api(t.app, keeper).post(`/thong-bao/${inbox.muc[0].id}/da-doc`).expect(201)).body.chuaDoc).toBe(2);
    expect((await api(t.app, keeper).get('/thong-bao?chuaDoc=1').expect(200)).body.muc).toHaveLength(2);
    expect((await api(t.app, keeper).post('/thong-bao/da-doc-tat-ca').expect(201)).body).toEqual({ daDanhDau: 2, chuaDoc: 0 });
    expect((await api(t.app, keeper).get('/thong-bao').expect(200)).body.chuaDoc).toBe(0);
    // Người bị rút khỏi dự án không còn thấy thông báo cũ của dự án đó.
    await t.prisma.roleAssignment.deleteMany({ where: { userId: keeper.id, projectId } });
    expect((await api(t.app, keeper).get('/thong-bao').expect(200)).body.muc).toEqual([]);
  });

  it('lớp Notifier: mặc định chỉ có kênh trong ứng dụng; kênh thêm sau nhận đúng một lần cho mỗi mốc; kênh hỏng không làm mất thông báo', async () => {
    const registered = t.app.get<Notifier[]>(NOTIFIERS);
    expect(registered.map((n) => n.kenh)).toEqual([IN_APP_CHANNEL]); // bản mặc định không gọi dịch vụ ngoài
    expect(registered[0]).toBeInstanceOf(InAppNotifier);
    const got: ReminderMessage[] = [];
    const fake: Notifier = { kenh: 'THU_GIA_LAP', gui: async (tin) => void got.push(tin) };
    const broken: Notifier = { kenh: 'KENH_HONG', gui: async () => { throw new Error('mất kết nối (giả lập)'); } };
    const custom = new ReminderNotificationService(t.prisma, t.app.get(ReminderCenterService), [new InAppNotifier(), broken, fake]);
    const reader = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    const me = await ctx(reader);
    expect(await custom.dispatchFor(me, day('2029-12-17'))).toBe(1);
    expect(await custom.dispatchFor(me, day('2029-12-20'))).toBe(0);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ nguoiNhanId: reader.id, khoa: `BAO_HIEM:${policyId}:MOC-15`, loai: 'BAO_HIEM', duAnId: projectId, muc: { kind: 'MOC', moc: 15, daysLeft: 14 } });
    expect((await mine(reader))[0].channels).toEqual([IN_APP_CHANNEL, 'KENH_HONG', 'THU_GIA_LAP']);
  });

  it('chỉ quản trị cho gửi nhắc cho mọi người', async () => {
    await api(t.app, editor).post('/nhac-han/gui-nhac', {}).expect(403);
    await api(t.app, admin).post('/nhac-han/gui-nhac', { ngay: 'hôm nay' }).expect(400);
  });
});

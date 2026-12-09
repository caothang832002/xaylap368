// M24-7 (docs/57 mục 4.6, 6.4; kiểm thử M24 số 12 phần phạm vi, 14 phần nhắc): nhắc hạn loại CAMERA — máy phân tích mất kết nối,
// camera mất tín hiệu, đối chiếu chờ xem quá 3 ngày. Dữ liệu giả lập, không có camera thật.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { generateCameraKey } from '../../app/server/src/camera/camera-keys.js';
import { RECON_WAIT_DAYS } from '../../app/server/src/camera/camera-reminders.js';
import { REMINDER_KINDS, ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M24-7: hằng số nhắc camera', () => {
  it('loại CAMERA có trong danh sách loại nhắc; đối chiếu chờ xem quá 3 ngày mới nhắc', () => {
    expect(REMINDER_KINDS).toContain('CAMERA');
    expect(RECON_WAIT_DAYS).toBe(3);
  });
});

describe.skipIf(!hasDatabase)('M24-7: nhắc hạn loại CAMERA (PostgreSQL)', () => {
  let t: TestApp;
  let service: ReminderCenterService;
  let projectA: string;
  let projectB: string;
  let admin: TestUser;
  let chiefA: TestUser;
  let chiefB: TestUser;
  let storekeeperA: TestUser;
  let outsider: TestUser;
  let analyzerId: string;
  let lostCameraId: string;
  let okCameraId: string;
  const NOW = new Date('2026-12-03T05:00:00.000Z');
  const board = async (u: TestUser, loai = 'CAMERA') => service.board((await loadUserContext(t.prisma, u.id))!, NOW, undefined, loai);

  beforeAll(async () => {
    t = await createTestApp();
    service = t.app.get(ReminderCenterService);
    projectA = await createProject(t.prisma, uniq('Dự án nhắc camera A'));
    projectB = await createProject(t.prisma, uniq('Dự án nhắc camera B'));
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chiefA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    chiefB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    storekeeperA = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    outsider = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId: projectA }]);
    const key = generateCameraKey();
    analyzerId = (await t.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy mất kết nối giả lập', keyHash: key.keyHash, keyPrefix: key.keyPrefix, status: 'MAT_KET_NOI', lastHeartbeatAt: new Date('2026-12-01T01:00:00.000Z') } })).id;
    const cam = (name: string, status: 'MAT_TIN_HIEU' | 'HOAT_DONG', project: string) =>
      t.prisma.camera.create({ data: { code: uniq('CAM'), name, analyzerId, channelNo: Math.floor(Math.random() * 1e6), purposes: ['CONG_RA_VAO'], status, lastSignalAt: new Date('2026-12-02T02:00:00.000Z'), periods: { create: [{ projectId: project, fromDate: new Date('2020-01-01') }] } } });
    lostCameraId = (await cam('Camera mất tín hiệu giả lập', 'MAT_TIN_HIEU', projectA)).id;
    okCameraId = (await cam('Camera bình thường giả lập', 'HOAT_DONG', projectA)).id;
    const recon = (project: string, day: string, status: 'CHO_XEM' | 'KHOP' | 'DA_GIAI_THICH', key2: string) =>
      t.prisma.cameraReconciliation.create({ data: { projectId: project, day: new Date(`${day}T00:00:00.000Z`), kind: 'XE_KHO', subjectKey: key2, subjectLabel: 'Xe vào công trường', cameraValue: 10, systemValue: 5, status } });
    await recon(projectA, '2026-11-28', 'CHO_XEM', 'a-cu'); // quá 3 ngày
    await recon(projectA, '2026-11-29', 'CHO_XEM', 'a-cu-2'); // quá 3 ngày
    await recon(projectA, '2026-12-02', 'CHO_XEM', 'a-moi'); // mới, chưa quá
    await recon(projectA, '2026-11-20', 'KHOP', 'a-khop'); // đã khớp, không nhắc
    await recon(projectA, '2026-11-21', 'DA_GIAI_THICH', 'a-gt'); // đã giải thích, không nhắc
    await recon(projectB, '2026-11-25', 'CHO_XEM', 'b-cu');
  });
  afterAll(async () => {
    await t?.close();
  });

  it('máy phân tích mất kết nối: chỉ người cấu hình camera thấy, không thuộc dự án nào', async () => {
    const mine = (await board(admin)).muc.filter((i) => i.id === analyzerId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ loai: 'CAMERA', duAnId: null, muc: { kind: 'QUA_HAN' } });
    expect(mine[0]!.moTa).toContain('mất kết nối');
    for (const u of [chiefA, chiefB, storekeeperA, outsider]) expect((await board(u)).muc.some((i) => i.id === analyzerId)).toBe(false);
  }, 20_000);

  it('camera mất tín hiệu: người cấu hình và người có CAMERA_XEM của dự án thấy; camera hoạt động và dự án khác thì không', async () => {
    for (const u of [admin, chiefA, storekeeperA]) {
      const items = (await board(u)).muc;
      expect(items.some((i) => i.id === lostCameraId && i.duAnId === projectA), 'người được nhắc').toBe(true);
      expect(items.some((i) => i.id === okCameraId)).toBe(false);
    }
    expect((await board(chiefB)).muc.some((i) => i.id === lostCameraId)).toBe(false);
  });

  it('đối chiếu chờ xem quá 3 ngày: một dòng nhắc cho mỗi dự án, đếm đúng, chỉ người xử lý đối chiếu của dự án đó thấy', async () => {
    const items = (await board(chiefA)).muc.filter((i) => i.id === projectA);
    expect(items).toHaveLength(1);
    expect(items[0]!.moTa).toContain('2 dòng đối chiếu camera chờ xem quá 3 ngày');
    expect(items[0]!.moTa).toContain('28/11/2026');
    expect(items[0]!.moTa).toContain('tham khảo');
    // dòng đối chiếu của dự án B không lọt sang người dự án A, và ngược lại
    expect((await board(chiefA)).muc.some((i) => i.id === projectB)).toBe(false);
    expect((await board(chiefB)).muc.filter((i) => i.id === projectB)).toHaveLength(1);
    expect((await board(storekeeperA)).muc.some((i) => i.id === projectA && i.moTa.includes('đối chiếu'))).toBe(true); // thủ kho cũng xử lý đối chiếu
    expect((await board(admin)).muc.some((i) => i.id === projectA && i.moTa.includes('đối chiếu'))).toBe(true); // quản trị có mọi quyền nên cũng được nhắc
  });

  it('tài khoản ngoài (nhà thầu phụ) không nhận nhắc camera nào', async () => {
    expect((await board(outsider)).muc).toHaveLength(0);
  });

  it('lọc theo loại CAMERA: mọi dòng trả về đều là loại CAMERA; loại khác không bị lẫn nhắc camera', async () => {
    const all = await board(chiefA, 'CAMERA');
    expect(all.muc.every((i) => i.loai === 'CAMERA')).toBe(true);
    expect((await board(chiefA, 'BAO_HIEM')).muc.some((i) => i.loai === 'CAMERA')).toBe(false);
  });

  it('sau khi người xử lý giải thích (không còn CHO_XEM) thì hết nhắc dòng đó', async () => {
    const before = (await board(chiefB)).muc.filter((i) => i.id === projectB);
    expect(before).toHaveLength(1);
    await t.prisma.cameraReconciliation.updateMany({ where: { projectId: projectB }, data: { status: 'DA_GIAI_THICH' } });
    expect((await board(chiefB)).muc.filter((i) => i.id === projectB)).toHaveLength(0);
  });
});

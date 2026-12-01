// M29-2 (docs/62 mục 7, bài 4 và bài 5): nhóm tự gom theo vai trò dự án và theo phòng, cuộc trò chuyện gắn đối tượng.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectGroupName, unitGroupName } from '../../app/server/src/chat/chat-groups.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M29-2: tên nhóm tự gom', () => {
  it('nhóm dự án dùng gạch ngang dài và không dài quá 120 ký tự', () => {
    expect(projectGroupName('DA-1')).toBe('DA-1 — Điều hành');
    expect(unitGroupName('P01', 'Phòng giả lập')).toBe('P01 — Phòng giả lập');
    expect(unitGroupName('M'.repeat(130), 'Phòng')).toHaveLength(120);
  });
});

describe.skipIf(!hasDatabase)('M29-2: nhóm tự gom và cuộc trò chuyện gắn đối tượng', () => {
  let ctx: TestApp;
  let admin: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  }, 60_000);

  afterAll(async () => {
    await ctx.close();
  });

  async function named(roles: { role: 'KY_THUAT_HIEN_TRUONG' | 'GIAM_DOC_DU_AN' | 'THU_KHO' | 'KE_TOAN' | 'PHONG_NHAN_SU' | 'QUAN_TRI'; projectId: string | null }[], fullName: string): Promise<TestUser> {
    const user = await createUser(ctx.prisma, roles);
    await ctx.prisma.user.update({ where: { id: user.id }, data: { fullName } });
    return user;
  }

  it('bài 4: gán vai trò thì vào nhóm dự án, gỡ thì ra, người được gom không tự rời, thủ kho không được gom', async () => {
    const projectId = await createProject(ctx.prisma, 'Dự án nhóm giả lập');
    const code = (await ctx.prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { code: true } })).code;
    await ctx.prisma.project.update({ where: { id: projectId }, data: { phaseCode: 'THI_CONG' } });
    const coldId = await createProject(ctx.prisma, 'Dự án chưa thi công giả lập');

    const director = await named([], 'Giám đốc giả lập');
    const engineer = await named([{ role: 'PHONG_NHAN_SU', projectId: null }], 'Kỹ sư giả lập');
    const keeper = await named([], 'Thủ kho giả lập');
    const both = await named([], 'Kỹ sư kho giả lập');
    const extra = await named([{ role: 'KE_TOAN', projectId: null }], 'Kế toán giả lập');
    const cold = await named([], 'Người dự án lạnh giả lập');

    const coldRole = await api(ctx.app, admin).post(`/nguoi-dung/${cold.id}/vai-tro`, { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: coldId }).expect(201);
    const coldList = await api(ctx.app, cold).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(coldList.body.cuoc.some((row: { loai: string; duAnId: string | null }) => row.loai === 'DU_AN' && row.duAnId === coldId)).toBe(false);

    const directorRole = await api(ctx.app, admin).post(`/nguoi-dung/${director.id}/vai-tro`, { vaiTro: 'GIAM_DOC_DU_AN', duAnId: projectId }).expect(201);
    const opened = await api(ctx.app, director).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    const summary = opened.body.cuoc.find((row: { loai: string; duAnId: string | null }) => row.loai === 'DU_AN' && row.duAnId === projectId);
    expect(summary).toMatchObject({ ten: projectGroupName(code), nhan: 'Dự án', daLuuTru: false });
    const groupId = summary.id as string;

    const engineerRole = await api(ctx.app, admin).post(`/nguoi-dung/${engineer.id}/vai-tro`, { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: projectId }).expect(201);
    await api(ctx.app, admin).post(`/nguoi-dung/${keeper.id}/vai-tro`, { vaiTro: 'THU_KHO', duAnId: projectId }).expect(201);
    const keeperList = await api(ctx.app, keeper).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(keeperList.body.cuoc.some((row: { id: string }) => row.id === groupId)).toBe(false);

    let detail = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(200);
    const member = (id: string) => detail.body.thanhVien.find((row: { id: string }) => row.id === id);
    expect(member(director.id)).toMatchObject({ vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_GOM', daRoi: false });
    expect(member(engineer.id)).toMatchObject({ hoTen: 'Kỹ sư giả lập', vaiTro: 'THANH_VIEN', nguon: 'TU_GOM', daRoi: false });
    expect(member(keeper.id)).toBeUndefined();
    const added = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`).expect(200);
    expect(added.body.tin.some((row: { noiDung: string | null }) => row.noiDung?.includes('Kỹ sư giả lập') && row.noiDung.includes('đã được thêm vào nhóm'))).toBe(true);

    await api(ctx.app, admin).post(`/nguoi-dung/${both.id}/vai-tro`, { vaiTro: 'THU_KHO', duAnId: projectId }).expect(201);
    let bothList = await api(ctx.app, both).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(bothList.body.cuoc.some((row: { id: string }) => row.id === groupId)).toBe(false);
    await api(ctx.app, admin).post(`/nguoi-dung/${both.id}/vai-tro`, { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: projectId }).expect(201);
    bothList = await api(ctx.app, both).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(bothList.body.cuoc.some((row: { id: string }) => row.id === groupId)).toBe(true);

    const stay = await api(ctx.app, engineer).delete(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien/${engineer.id}`).expect(400);
    expect(stay.body.message).toBe('Thành viên được gom không tự rời được.');
    await api(ctx.app, engineer).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/tat-tieng`, { den: new Date(Date.now() + 3_600_000).toISOString() }).expect(200);
    const blocked = await api(ctx.app, director).delete(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien/${engineer.id}`).expect(400);
    expect(blocked.body.message).toBe('Danh sách tự gom do hệ thống quản lý.');

    await api(ctx.app, director).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien`, { nguoiIds: [extra.id] }).expect(201);
    detail = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(200);
    expect(detail.body.thanhVien.find((row: { id: string }) => row.id === extra.id)).toMatchObject({ nguon: 'TU_THEM', daRoi: false });
    await api(ctx.app, extra).delete(`/lien-lac/cuoc-tro-chuyen/${groupId}/thanh-vien/${extra.id}`).expect(200);
    detail = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(200);
    expect(detail.body.thanhVien.find((row: { id: string }) => row.id === extra.id)).toMatchObject({ nguon: 'TU_THEM', daRoi: true });

    await api(ctx.app, admin).delete(`/nguoi-dung/${engineer.id}/vai-tro/${engineerRole.body.id}`).expect(200);
    detail = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(200);
    expect(detail.body.thanhVien.find((row: { id: string }) => row.id === engineer.id).daRoi).toBe(true);
    const gone = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`).expect(200);
    expect(gone.body.tin.some((row: { noiDung: string | null }) => row.noiDung?.includes('Kỹ sư giả lập') && row.noiDung.includes('đã được đưa ra khỏi nhóm'))).toBe(true);
    const hidden = await api(ctx.app, engineer).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(403);
    expect(hidden.body.message).toBe('Bạn không ở trong cuộc trò chuyện này.');

    await api(ctx.app, admin).patch(`/du-an/${projectId}`, { giaiDoan: 'DA_DONG' }).expect(200);
    detail = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(200);
    expect(detail.body.daLuuTru).toBe(true);
    const archivedNote = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`).expect(200);
    expect(archivedNote.body.tin.some((row: { noiDung: string | null }) => row.noiDung === 'Dự án đã kết thúc, nhóm được lưu trữ.')).toBe(true);
    const send = await api(ctx.app, director).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`, { clientMessageId: randomUUID(), noiDung: 'tin sau khi lưu trữ' }).expect(400);
    expect(send.body.message).toBe('Nhóm đã lưu trữ, không gửi thêm được.');

    await api(ctx.app, admin).patch(`/du-an/${projectId}`, { giaiDoan: 'THI_CONG' }).expect(200);
    detail = await api(ctx.app, director).get(`/lien-lac/cuoc-tro-chuyen/${groupId}`).expect(200);
    expect(detail.body.daLuuTru).toBe(false);
    expect(detail.body.thanhVien.find((row: { id: string }) => row.id === engineer.id).daRoi).toBe(true);
    await api(ctx.app, director).post(`/lien-lac/cuoc-tro-chuyen/${groupId}/tin`, { clientMessageId: randomUUID(), noiDung: 'nhóm mở lại' }).expect(201);

    expect(directorRole.body.id).toEqual(expect.any(String));
    expect(coldRole.body.id).toEqual(expect.any(String));
  }, 60_000);

  it('nhóm phòng theo đơn vị của hồ sơ nhân viên, đổi đơn vị thì chuyển nhóm', async () => {
    const day = new Date('2026-01-01T00:00:00.000Z');
    const unitA = await ctx.prisma.orgUnit.create({ data: { code: uniq('PB'), name: 'Phòng giả lập A', type: 'PHONG', validFrom: day } });
    const unitB = await ctx.prisma.orgUnit.create({ data: { code: uniq('PB'), name: 'Phòng giả lập B', type: 'PHONG', validFrom: day } });
    const staff = await named([{ role: 'PHONG_NHAN_SU', projectId: null }], 'Nhân viên phòng giả lập');
    const employee = await ctx.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên phòng giả lập', orgUnitId: unitA.id } });
    await ctx.prisma.orgUnit.update({ where: { id: unitA.id }, data: { headEmployeeId: employee.id } });
    await api(ctx.app, admin).put(`/nhan-vien/${employee.id}/tai-khoan`, { taiKhoanId: staff.id }).expect(200);

    const list = await api(ctx.app, staff).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    const group = list.body.cuoc.find((row: { loai: string; donViId: string | null }) => row.loai === 'DON_VI' && row.donViId === unitA.id);
    expect(group).toMatchObject({ ten: unitGroupName(unitA.code, unitA.name), nhan: 'Phòng' });
    const detail = await api(ctx.app, staff).get(`/lien-lac/cuoc-tro-chuyen/${group.id}`).expect(200);
    expect(detail.body.thanhVien.find((row: { id: string }) => row.id === staff.id)).toMatchObject({ vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_GOM', daRoi: false });
    const stay = await api(ctx.app, staff).delete(`/lien-lac/cuoc-tro-chuyen/${group.id}/thanh-vien/${staff.id}`).expect(400);
    expect(stay.body.message).toBe('Thành viên được gom không tự rời được.');

    await api(ctx.app, admin).put(`/nhan-vien/${employee.id}`, { ma: employee.code, hoTen: 'Nhân viên phòng giả lập', donViId: unitB.id }).expect(200);
    const moved = await api(ctx.app, staff).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    expect(moved.body.cuoc.some((row: { id: string }) => row.id === group.id)).toBe(false);
    const next = moved.body.cuoc.find((row: { loai: string; donViId: string | null }) => row.loai === 'DON_VI' && row.donViId === unitB.id);
    expect(next).toMatchObject({ ten: unitGroupName(unitB.code, unitB.name) });
    const nextDetail = await api(ctx.app, staff).get(`/lien-lac/cuoc-tro-chuyen/${next.id}`).expect(200);
    expect(nextDetail.body.thanhVien.find((row: { id: string }) => row.id === staff.id)).toMatchObject({ vaiTro: 'THANH_VIEN', nguon: 'TU_GOM', daRoi: false });
    const old = await ctx.prisma.chatMember.findFirstOrThrow({ where: { conversationId: group.id, userId: staff.id } });
    expect(old.leftAt).toBeTruthy();
  }, 60_000);

  it('bài 5: chỉ mời người xem được đối tượng, mất quyền thì bị đưa ra', async () => {
    const projectId = await createProject(ctx.prisma, 'Dự án đối tượng giả lập');
    const otherId = await createProject(ctx.prisma, 'Dự án khác giả lập');
    const opener = await named([{ role: 'KY_THUAT_HIEN_TRUONG', projectId }], 'Người mở giả lập');
    const peer = await named([
      { role: 'KY_THUAT_HIEN_TRUONG', projectId },
      { role: 'PHONG_NHAN_SU', projectId: null },
    ], 'Đồng nghiệp giả lập');
    const outsider = await named([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherId }], 'Người ngoài giả lập');
    const noCreate = await createUser(ctx.prisma, []);
    const number = uniq('TT');
    const issue = await ctx.prisma.siteIssue.create({
      data: {
        projectId,
        seq: 1,
        number,
        kind: 'CHAT_LUONG',
        severity: 'NHE',
        title: 'Rỗ bê tông giả lập',
        location: 'Trụ T1',
        responsibleName: 'Tổ giả lập',
        dueDate: new Date('2026-12-15T00:00:00.000Z'),
        createdById: opener.id,
      },
    });

    const denied = await api(ctx.app, opener).post('/lien-lac/doi-tuong', { loai: 'TON_TAI', ma: issue.id, thanhVienIds: [outsider.id] }).expect(400);
    expect(denied.body.message).toBe('Chỉ mời được người xem được đối tượng này.');
    expect(await ctx.prisma.chatConversation.count({ where: { kind: 'DOI_TUONG', objectId: issue.id } })).toBe(0);

    const opened = await api(ctx.app, opener).post('/lien-lac/doi-tuong', { loai: 'TON_TAI', ma: issue.id, thanhVienIds: [peer.id] }).expect(200);
    expect(opened.body.id).toEqual(expect.any(String));
    expect(opened.body.ten).toContain(number);
    expect(opened.body).toMatchObject({ nhan: 'Đối tượng', doiTuong: { loai: 'TON_TAI', ma: issue.id } });
    expect(opened.body.thanhVien.find((row: { id: string }) => row.id === peer.id)).toMatchObject({ nguon: 'TU_THEM', vaiTro: 'THANH_VIEN', daRoi: false });
    expect(opened.body.thanhVien.find((row: { id: string }) => row.id === opener.id)).toMatchObject({ vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_THEM' });
    const again = await api(ctx.app, opener).post('/lien-lac/doi-tuong', { loai: 'TON_TAI', ma: issue.id }).expect(200);
    expect(again.body.id).toBe(opened.body.id);
    expect(await ctx.prisma.chatConversation.count({ where: { kind: 'DOI_TUONG', objectType: 'TON_TAI', objectId: issue.id, archivedAt: null } })).toBe(1);

    const missing = await api(ctx.app, outsider).post('/lien-lac/doi-tuong', { loai: 'TON_TAI', ma: issue.id }).expect(404);
    expect(missing.body.message).toBe('Không tìm thấy đối tượng.');
    const forbidden = await api(ctx.app, noCreate).post('/lien-lac/doi-tuong', { loai: 'TON_TAI', ma: issue.id }).expect(403);
    expect(forbidden.body.message).toBe('Bạn không có quyền tạo nhóm.');
    const badType = await api(ctx.app, opener).post('/lien-lac/doi-tuong', { loai: 'KHONG_CO', ma: issue.id }).expect(400);
    expect(badType.body.message).toBe('Loại đối tượng không gắn được cuộc trò chuyện.');

    const assignment = await ctx.prisma.roleAssignment.findFirstOrThrow({ where: { userId: peer.id, projectId } });
    await api(ctx.app, admin).delete(`/nguoi-dung/${peer.id}/vai-tro/${assignment.id}`).expect(200);
    const after = await api(ctx.app, opener).get(`/lien-lac/cuoc-tro-chuyen/${opened.body.id}`).expect(200);
    expect(after.body.thanhVien.find((row: { id: string }) => row.id === peer.id).daRoi).toBe(true);
    const note = await api(ctx.app, opener).get(`/lien-lac/cuoc-tro-chuyen/${opened.body.id}/tin`).expect(200);
    expect(note.body.tin.some((row: { noiDung: string | null }) => row.noiDung?.includes('Đồng nghiệp giả lập') && row.noiDung.includes('không còn quyền xem đối tượng'))).toBe(true);
    const seen = await api(ctx.app, peer).get(`/lien-lac/cuoc-tro-chuyen/${opened.body.id}/tin`).expect(200);
    expect(seen.body.tin.some((row: { noiDung: string | null }) => row.noiDung?.includes('không còn quyền xem đối tượng'))).toBe(true);
  }, 60_000);
});

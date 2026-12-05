// M30-9 (docs/63 mục 3.4, 4.6, 7 số 11): biên bản họp và giao việc từ biên bản.
// Bản đã phát hành không sửa; phát hành sinh đúng một việc CUOC_HOP mỗi dòng có người và hạn; phiên bản 2 không sinh lại,
// dòng mới sinh việc, dòng bị bỏ không hủy việc; chỉ chủ trì hoặc người được chỉ định phát hành. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LINK_TYPES, linkPath } from '../../app/server/src/work/work-links.js';
import { droppedTaskIds, isUnassigned, linesToGenerate, mayDraft, mayPublish } from '../../app/server/src/work/meeting-minutes.js';
import { collectTasks } from '../../app/server/src/today/task-sources.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M30-9: quy tắc dòng kết luận (không cần cơ sở dữ liệu)', () => {
  it('chỉ dòng có người nội bộ, có hạn và chưa có việc mới sinh việc', () => {
    const lines = [
      { id: 'a', assigneeId: 'u1', dueOn: day('2026-12-10'), workTaskId: null },
      { id: 'b', assigneeId: null, dueOn: day('2026-12-10'), workTaskId: null },
      { id: 'c', assigneeId: 'u2', dueOn: null, workTaskId: null },
      { id: 'd', assigneeId: 'u3', dueOn: day('2026-12-11'), workTaskId: 't-cu' },
    ];
    expect(linesToGenerate(lines).map((line) => line.id)).toEqual(['a']);
    expect(lines.filter(isUnassigned).map((line) => line.id)).toEqual(['b', 'c']);
  });

  it('việc của dòng bị bỏ ở phiên bản mới được liệt kê, không trùng', () => {
    expect(droppedTaskIds(
      [{ workTaskId: 't1' }, { workTaskId: 't2' }, { workTaskId: null }, { workTaskId: 't2' }],
      [{ workTaskId: 't1' }, { workTaskId: null }],
    )).toEqual(['t2']);
  });

  it('phát hành: chủ trì hoặc người chỉ định; soạn: thêm thư ký', () => {
    const meeting = { chairId: 'chu-tri', secretaryId: 'thu-ky', minutesPublisherId: null as string | null };
    expect(mayPublish(meeting, 'chu-tri')).toBe(true);
    expect(mayPublish(meeting, 'thu-ky')).toBe(false);
    expect(mayDraft(meeting, 'thu-ky')).toBe(true);
    expect(mayDraft(meeting, 'nguoi-khac')).toBe(false);
    expect(mayPublish({ ...meeting, minutesPublisherId: 'pho' }, 'pho')).toBe(true);
  });

  it('loại liên kết CUOC_HOP mở về trang cuộc họp', () => {
    expect(LINK_TYPES).toContain('CUOC_HOP');
    const id = '11111111-1111-4111-8111-111111111111';
    expect(linkPath('CUOC_HOP', { id })).toBe(`cuoc-hop/${id}`);
  });
});

describe.skipIf(!hasDatabase)('M30-9: API biên bản họp (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chair: TestUser;
  let secretary: TestUser;
  let worker: TestUser;
  let worker2: TestUser;
  let outsider: TestUser;
  let deputy: TestUser;

  async function heldMeeting(over: Record<string, unknown> = {}) {
    const start = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const res = await api(t.app, chair).post('/cuoc-hop', {
      tieuDe: `Giao ban ${uniq('bb')}`,
      loai: 'HOP_DU_AN',
      chuTriId: chair.id,
      thuKyId: secretary.id,
      batDau: start.toISOString(),
      ketThuc: end.toISOString(),
      duAnId: projectId,
      nguoiDu: [{ nguoiDungId: worker.id }, { nguoiDungId: worker2.id }, { hoTen: 'Đại diện tư vấn giám sát', donVi: 'Tư vấn giả lập' }],
      ...over,
    }).expect(201);
    await api(t.app, secretary).post(`/cuoc-hop/${res.body.id}/da-hop`, {}).expect(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án biên bản họp giả lập');
    chair = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    secretary = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    worker = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    worker2 = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    deputy = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('phát hành sinh đúng một việc CUOC_HOP mỗi dòng có người và hạn; người giao là chủ trì; có liên kết về cuộc họp', async () => {
    const id = await heldMeeting();
    const saved = await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, {
      yKien: 'Ý kiến các bên.',
      ketLuan: 'Kết luận chung.',
      dong: [
        { noiDung: 'Hoàn thiện hồ sơ nghiệm thu móng', nguoiThucHienId: worker.id, han: '2026-12-20', uuTien: 'CAO' },
        { noiDung: 'Tư vấn giám sát gửi ý kiến', tenNguoiNgoai: 'Đại diện tư vấn giám sát', han: '2026-12-18' },
        { noiDung: 'Rà soát biện pháp thi công', nguoiThucHienId: worker2.id },
      ],
    }).expect(200);
    expect(saved.body.phienBan).toHaveLength(1);
    expect(saved.body.phienBan[0]).toMatchObject({ phienBan: 1, trangThai: 'NHAP' });
    expect(saved.body.phienBan[0].dong.map((line: { ghiChu: string | null }) => line.ghiChu)).toEqual([null, 'chưa giao', 'chưa giao']);

    // Thư ký không phát hành được; người ngoài cuộc họp không thấy biên bản dự án khác.
    await api(t.app, secretary).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(403);
    const preview = await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/xem-truoc`, {}).expect(201);
    expect(preview.body.dongSinhViec).toHaveLength(1);
    expect(preview.body.dongChuaGiao).toHaveLength(2);
    expect(preview.body.canhBaoQuaTai).toEqual([]);

    const published = await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(201);
    const v1 = published.body.phienBan[0];
    expect(v1).toMatchObject({ phienBan: 1, trangThai: 'DA_PHAT_HANH', nguoiPhatHanhId: chair.id, daCoBanThayThe: false });
    const taskId = v1.dong[0].viecId as string;
    expect(taskId).toEqual(expect.any(String));
    expect(v1.dong[1].viecId).toBeNull();
    expect(v1.dong[2].viecId).toBeNull();

    const tasks = await t.prisma.workTask.findMany({ where: { links: { some: { objectType: 'CUOC_HOP', objectId: id } } }, include: { links: true } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ id: taskId, source: 'CUOC_HOP', assignerId: chair.id, assigneeId: worker.id, projectId, priority: 'CAO', title: 'Hoàn thiện hồ sơ nghiệm thu móng' });
    expect(tasks[0].links[0]).toMatchObject({ objectType: 'CUOC_HOP', objectId: id });
    // Giám đốc dự án giao trong dự án của mình: tự nhận như giao thường.
    expect(tasks[0].status).toBe('DA_NHAN');

    // Phát hành lại khi không còn bản nháp: không có gì để phát hành, không sinh thêm.
    await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(409);
    expect(await t.prisma.workTask.count({ where: { links: { some: { objectType: 'CUOC_HOP', objectId: id } } } })).toBe(1);

    // Người thực hiện mở được liên kết về cuộc họp; người ngoài cuộc họp không thấy biên bản.
    const detail = await api(t.app, worker).get(`/cong-viec/${taskId}`).expect(200);
    expect(JSON.stringify(detail.body)).toContain(`cuoc-hop/${id}`);
    await api(t.app, outsider).get(`/cuoc-hop/${id}/bien-ban`).expect(404);
  });

  it('bản đã phát hành không sửa được (API và trigger)', async () => {
    const id = await heldMeeting();
    await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, { ketLuan: 'Bản đầu', dong: [{ noiDung: 'Việc A', nguoiThucHienId: worker.id, han: '2026-12-21' }] }).expect(200);
    const res = await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(201);
    const minutesId = res.body.phienBan[0].id as string;
    const actionId = res.body.phienBan[0].dong[0].id as string;
    await expect(t.prisma.meetingMinutes.update({ where: { id: minutesId }, data: { conclusions: 'Sửa lén' } })).rejects.toThrow();
    await expect(t.prisma.meetingMinutes.delete({ where: { id: minutesId } })).rejects.toThrow();
    await expect(t.prisma.meetingAction.update({ where: { id: actionId }, data: { content: 'Sửa lén' } })).rejects.toThrow();
    await expect(t.prisma.meetingAction.create({ data: { minutesId, sortOrder: 9, content: 'Chen dòng' } })).rejects.toThrow();
    // Sửa qua API = phiên bản mới; bản 1 giữ nguyên.
    const next = await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, { ketLuan: 'Bản sửa' }).expect(200);
    const versions = next.body.phienBan as { phienBan: number; trangThai: string; ketLuan: string }[];
    expect(versions.map((row) => [row.phienBan, row.trangThai, row.ketLuan])).toEqual([[2, 'NHAP', 'Bản sửa'], [1, 'DA_PHAT_HANH', 'Bản đầu']]);
  });

  it('phiên bản 2: không sinh lại việc dòng cũ, sinh việc dòng mới, dòng bị bỏ không hủy việc mà ghi chú cho chủ trì', async () => {
    const id = await heldMeeting();
    await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, {
      dong: [
        { noiDung: 'Dòng giữ', nguoiThucHienId: worker.id, han: '2026-12-22' },
        { noiDung: 'Dòng sẽ bỏ', nguoiThucHienId: worker2.id, han: '2026-12-23' },
      ],
    }).expect(200);
    const v1 = (await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(201)).body.phienBan[0];
    const [keep, drop] = v1.dong as { id: string; viecId: string }[];
    expect(keep.viecId).toBeTruthy();
    expect(drop.viecId).toBeTruthy();

    // Phiên bản 2: giữ dòng 1 (theo id của bản 1), bỏ dòng 2, thêm dòng mới.
    await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, {
      dong: [
        { id: keep.id, noiDung: 'Dòng giữ (sửa chữ)', nguoiThucHienId: worker.id, han: '2026-12-22' },
        { noiDung: 'Dòng mới', nguoiThucHienId: worker2.id, han: '2026-12-28' },
      ],
    }).expect(200);
    const preview = await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/xem-truoc`, {}).expect(201);
    expect(preview.body.dongSinhViec.map((line: { noiDung: string }) => line.noiDung)).toEqual(['Dòng mới']);
    expect(preview.body.viecKhongConTrongBienBan).toEqual([drop.viecId]);

    const out = await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(201);
    const [v2, old] = out.body.phienBan;
    expect(v2).toMatchObject({ phienBan: 2, trangThai: 'DA_PHAT_HANH' });
    expect(old).toMatchObject({ phienBan: 1, daCoBanThayThe: true });
    expect(v2.dong[0].viecId).toBe(keep.viecId);
    expect(v2.dong[1].viecId).toEqual(expect.any(String));
    expect(v2.dong[1].viecId).not.toBe(drop.viecId);

    const all = await t.prisma.workTask.findMany({ where: { links: { some: { objectType: 'CUOC_HOP', objectId: id } } } });
    expect(all).toHaveLength(3);
    const dropped = await t.prisma.workTask.findUniqueOrThrow({ where: { id: drop.viecId }, include: { events: true } });
    expect(dropped.status).not.toBe('HUY');
    expect(dropped.events.some((event) => event.kind === 'BINH_LUAN' && event.content?.includes('không còn trong biên bản'))).toBe(true);
    expect(out.body.viecKhongConTrongBienBan).toEqual([drop.viecId]);
    // Người không phải chủ trì không thấy danh sách này.
    expect((await api(t.app, worker).get(`/cuoc-hop/${id}/bien-ban`).expect(200)).body.viecKhongConTrongBienBan).toEqual([]);
  });

  it('chỉ chủ trì hoặc người được chỉ định phát hành; cuộc họp chưa họp thì không phát hành', async () => {
    const id = await heldMeeting({ nguoiDu: [{ nguoiDungId: worker.id }, { nguoiDungId: deputy.id }] });
    await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, { dong: [{ noiDung: 'Việc chỉ định', nguoiThucHienId: worker.id, han: '2026-12-24' }] }).expect(200);
    await api(t.app, deputy).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(403);
    await api(t.app, worker).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(403);
    await api(t.app, secretary).put(`/cuoc-hop/${id}/nguoi-phat-hanh`, { nguoiDungId: deputy.id }).expect(403);
    await api(t.app, chair).put(`/cuoc-hop/${id}/nguoi-phat-hanh`, { nguoiDungId: deputy.id }).expect(200);
    const res = await api(t.app, deputy).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(201);
    expect(res.body.phienBan[0]).toMatchObject({ trangThai: 'DA_PHAT_HANH', nguoiPhatHanhId: deputy.id });
    // Người giao vẫn là chủ trì dù người được chỉ định bấm phát hành.
    const task = await t.prisma.workTask.findUniqueOrThrow({ where: { id: res.body.phienBan[0].dong[0].viecId } });
    expect(task.assignerId).toBe(chair.id);

    const start = new Date(Date.now() + 5 * 60 * 60 * 1000);
    const planned = await api(t.app, chair).post('/cuoc-hop', {
      tieuDe: 'Chưa họp', loai: 'HOP_DU_AN', chuTriId: chair.id, thuKyId: secretary.id,
      batDau: start.toISOString(), ketThuc: new Date(start.getTime() + 3_600_000).toISOString(),
    }).expect(201);
    await api(t.app, secretary).put(`/cuoc-hop/${planned.body.id}/bien-ban`, { ketLuan: 'Nháp trước' }).expect(200);
    await api(t.app, chair).post(`/cuoc-hop/${planned.body.id}/bien-ban/phat-hanh`, {}).expect(409);
  });

  it('khối Việc từ buổi trước và nguồn việc Hôm nay (chờ trả lời, chờ soạn/phát hành)', async () => {
    const issueLink = { loai: 'KHAC', ma: uniq('doi-tuong'), nhan: 'Đối tượng giả lập chung' };
    const first = await heldMeeting({ lienKet: [issueLink] });
    await api(t.app, secretary).put(`/cuoc-hop/${first}/bien-ban`, { dong: [{ noiDung: 'Việc buổi trước', nguoiThucHienId: worker.id, han: '2026-12-26' }] }).expect(200);
    await api(t.app, chair).post(`/cuoc-hop/${first}/bien-ban/phat-hanh`, {}).expect(201);

    const start = new Date(Date.now() + 26 * 60 * 60 * 1000);
    const second = await api(t.app, chair).post('/cuoc-hop', {
      tieuDe: 'Buổi sau', loai: 'HOP_DU_AN', chuTriId: chair.id, thuKyId: secretary.id, duAnId: projectId,
      batDau: start.toISOString(), ketThuc: new Date(start.getTime() + 3_600_000).toISOString(),
      nguoiDu: [{ nguoiDungId: worker.id }], lienKet: [issueLink],
    }).expect(201);
    const prev = await api(t.app, worker).get(`/cuoc-hop/${second.body.id}/viec-buoi-truoc`).expect(200);
    expect(prev.body.buoiTruoc.id).toBe(first);
    expect(prev.body.viec.map((task: { tieuDe: string }) => task.tieuDe)).toEqual(['Việc buổi trước']);

    const today = new Date();
    const workerCtx = await loadUserContext(t.prisma, worker.id);
    const forWorker = await collectTasks({ prisma: t.prisma, scoped: t.prisma.forUser(workerCtx!), me: workerCtx!, today, approvals: async () => [] });
    expect(forWorker.tasks.some((task) => task.kind === 'CUOC_HOP_TRA_LOI' && task.entityId === second.body.id)).toBe(true);
    await api(t.app, worker).post(`/cuoc-hop/${second.body.id}/phan-hoi`, { phanHoi: 'THAM_DU' }).expect(201);
    const after = await collectTasks({ prisma: t.prisma, scoped: t.prisma.forUser(workerCtx!), me: workerCtx!, today, approvals: async () => [] });
    expect(after.tasks.some((task) => task.kind === 'CUOC_HOP_TRA_LOI' && task.entityId === second.body.id)).toBe(false);

    const held = await heldMeeting();
    const secCtx = (await loadUserContext(t.prisma, secretary.id))!;
    const chairCtx = (await loadUserContext(t.prisma, chair.id))!;
    const run = async (ctx: typeof secCtx) => (await collectTasks({ prisma: t.prisma, scoped: t.prisma.forUser(ctx), me: ctx, today, approvals: async () => [] })).tasks
      .filter((task) => task.kind === 'BIEN_BAN_HOP' && task.entityId === held);
    expect((await run(secCtx)).map((task) => task.title)).toEqual([expect.stringMatching(/^Soạn biên bản họp/)]);
    expect(await run(chairCtx)).toEqual([]);
    await api(t.app, secretary).put(`/cuoc-hop/${held}/bien-ban`, { ketLuan: 'Nháp' }).expect(200);
    expect(await run(secCtx)).toEqual([]);
    expect((await run(chairCtx)).map((task) => task.title)).toEqual([expect.stringMatching(/^Phát hành biên bản họp/)]);
    await api(t.app, chair).post(`/cuoc-hop/${held}/bien-ban/phat-hanh`, {}).expect(201);
    expect(await run(chairCtx)).toEqual([]);
  });

  it('cuộc họp hạn chế: việc sinh ra là việc riêng tư, người không dự không mở được liên kết', async () => {
    const id = await heldMeeting({ doRiengTu: 'HAN_CHE', nguoiDu: [{ nguoiDungId: worker.id }] });
    await api(t.app, secretary).put(`/cuoc-hop/${id}/bien-ban`, { dong: [{ noiDung: 'Việc kín', nguoiThucHienId: worker.id, han: '2026-12-27' }] }).expect(200);
    const res = await api(t.app, chair).post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, {}).expect(201);
    const task = await t.prisma.workTask.findUniqueOrThrow({ where: { id: res.body.phienBan[0].dong[0].viecId } });
    expect(task.private).toBe(true);
    await api(t.app, worker2).get(`/cuoc-hop/${id}/bien-ban`).expect(404);
  });
});

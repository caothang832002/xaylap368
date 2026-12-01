// M30-1 (docs/63 mục 7, kiểm thử 1 và 2): bước Kanban, nhãn, lọc bảng việc, 300 thẻ, bộ lọc đã lưu.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { addCalendarDays, endOfVnDay, vnDate, weekday } from '../../app/server/src/work/work-calendar.js';
import { BOARD_COLUMNS, boardSteps, capCards, checklistCounts, childProgress, compareBoardCards, orderBoardTasks, type BoardCardSort } from '../../app/server/src/work/work-board.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const sortKey = (row: BoardCardSort) => `${row.priority}:${row.number}`;

describe('M30-1: quyền nhãn, bước và thứ tự thẻ', () => {
  it('VIEC_NHAN_SUA ở chỉ huy trưởng, giám đốc dự án, ban giám đốc; không ở kỹ thuật và tài khoản ngoài', () => {
    expect(PERMISSIONS).toContain('VIEC_NHAN_SUA');
    for (const role of ['QUAN_TRI', 'CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('VIEC_NHAN_SUA');
    }
    for (const role of ['KY_THUAT_HIEN_TRUONG', 'PHONG_NHAN_SU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'] as const) {
      expect(ROLE_PERMISSIONS[role], role).not.toContain('VIEC_NHAN_SUA');
    }
  });

  it('việc con hủy không vào tổng; mục chưa đánh dấu không tính là xong', () => {
    expect(childProgress([{ status: 'HOAN_THANH' }, { status: 'DANG_LAM' }, { status: 'HUY' }])).toEqual({ xong: 1, tong: 2 });
    expect(checklistCounts([{ done: true }, { done: false }, { done: true }])).toEqual({ xong: 2, tong: 3 });
  });

  it('quá hạn đứng trước; cùng hạn thì KHAN trước THAP dù số việc nhỏ hơn', () => {
    const now = new Date('2026-06-15T08:00:00.000Z');
    const late: BoardCardSort = { effectiveDueAt: new Date('2026-06-01T00:00:00.000Z'), priority: 'THAP', number: 'Z', status: 'DANG_LAM', assigneeId: '1', assigneeName: 'An' };
    const khan: BoardCardSort = { effectiveDueAt: new Date('2026-06-20T00:00:00.000Z'), priority: 'KHAN', number: 'B', status: 'DANG_LAM', assigneeId: '1', assigneeName: 'An' };
    const thap: BoardCardSort = { effectiveDueAt: new Date('2026-06-20T00:00:00.000Z'), priority: 'THAP', number: 'A', status: 'DANG_LAM', assigneeId: '1', assigneeName: 'An' };
    expect([thap, khan, late].sort((a, b) => compareBoardCards(a, b, now)).map(sortKey)).toEqual(['THAP:Z', 'KHAN:B', 'THAP:A']);
  });

  it('200 chờ nhận và 150 đang làm thì cắt còn 300, ẩn 50 đang làm', () => {
    const now = new Date('2026-06-15T08:00:00.000Z');
    const due = new Date('2026-06-20T00:00:00.000Z');
    const rows: BoardCardSort[] = [
      ...Array.from({ length: 200 }, (_, index) => ({ effectiveDueAt: due, priority: 'BINH_THUONG', number: `A${String(index).padStart(3, '0')}`, status: 'CHO_NHAN', assigneeId: '1', assigneeName: 'An' })),
      ...Array.from({ length: 150 }, (_, index) => ({ effectiveDueAt: due, priority: 'BINH_THUONG', number: `B${String(index).padStart(3, '0')}`, status: 'DANG_LAM', assigneeId: '1', assigneeName: 'An' })),
    ];
    const capped = capCards(orderBoardTasks(rows, now, false));
    expect(capped.cat).toBe(true);
    expect(capped.shown).toHaveLength(300);
    expect(capped.shown.filter((row) => row.status === 'CHO_NHAN')).toHaveLength(200);
    expect(capped.hiddenByStatus.CHO_NHAN).toBe(0);
    expect(capped.hiddenByStatus.DANG_LAM).toBe(50);
  });

  it('người thực hiện không được duyệt; việc cha còn việc con thì báo xong chỉ có lý do', () => {
    const task = { status: 'CHO_DUYET_KET_QUA', assignerId: 'giao', assigneeId: 'lam', reviewerId: null, needsResultApproval: true, statusBeforePause: null, openChildCount: 0 };
    expect(boardSteps(task, 'lam').buoc).toEqual([]);
    expect(boardSteps(task, 'giao').buoc.map((step) => step.ma)).toEqual(['DUYET_KET_QUA', 'TRA_LAI', 'HUY']);
    const parent = { status: 'DA_NHAN', assignerId: 'giao', assigneeId: 'lam', reviewerId: null, needsResultApproval: true, statusBeforePause: null, openChildCount: 2 };
    const steps = boardSteps(parent, 'lam');
    expect(steps.buoc.map((step) => step.ma)).toEqual(['BAT_DAU']);
    expect(steps.chan).toEqual([{ den: 'CHO_DUYET_KET_QUA', ma: 'BAO_XONG', lyDo: 'Việc còn 2 việc con chưa xong' }]);
  });
});

describe.skipIf(!hasDatabase)('M30-1: Kanban — API (PostgreSQL)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t?.close();
  });

  const call = async (method: 'get' | 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' || method === 'delete' ? await api(t.app, user)[method](url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const del = (user: TestUser, url: string, status = 200) => call('delete', user, url, undefined, status);

  interface StepBody {
    buoc: { den: string; ma: string; batBuoc: string[] }[];
    chan: { den: string; ma: string; lyDo: string }[];
  }
  interface Detail {
    id: string;
    trangThai: string;
    suKien: { id: string; loai: string }[];
  }
  interface Card {
    id: string;
    so: string;
    uuTien: string;
    trangThai: string;
    nhan: { id: string; dangDung: boolean }[];
    buocChuyen: StepBody;
    nguoiThucHien: { id: string; hoTen: string };
  }
  interface Board {
    cat: boolean;
    thongBao: string | null;
    tong: number;
    gioiHan: number;
    anTheoCot: Record<string, number>;
    cot: { trangThai: string; the: Card[]; an: number }[];
    hang: { nguoiThucHien: { id: string; hoTen: string }; soViec: number; cot: { the: Card[]; an: number }[] }[] | null;
  }

  const codes = (body: StepBody) => body.buoc.map((step) => step.ma);
  const idsOf = (board: Board) => board.cot.flatMap((column) => column.the.map((card) => card.id));
  const expectIds = (board: Board, ids: string[]) => {
    expect(new Set(idsOf(board))).toEqual(new Set(ids));
    expect(board.tong).toBe(ids.length);
    expect(board.cat).toBe(false);
    expect(board.hang).toBeNull();
  };
  const future = (days = 20) => addCalendarDays(vnDate(new Date()), days);

  async function unit(name: string, parentId?: string) {
    const row = await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name, type: 'PHONG', parentId: parentId ?? null, validFrom: new Date('2026-01-01') } });
    return row.id;
  }
  async function employ(user: TestUser, orgUnitId: string, managerId?: string) {
    return t.prisma.employee.create({ data: { code: uniq('NV'), fullName: uniq('Tên'), orgUnitId, managerId: managerId ?? null, userId: user.id } });
  }
  async function projectUser(role: Role, projectId: string, fullName?: string) {
    const user = await createUser(t.prisma, [{ role, projectId }]);
    if (fullName) await t.prisma.user.update({ where: { id: user.id }, data: { fullName } });
    return user;
  }

  describe('M30-1: Kanban — bước chuyển (kiểm thử 1)', () => {
    let projectId: string;
    let assigner: TestUser;
    let assignee: TestUser;
    let collab: TestUser;
    let watcher: TestUser;
    let outsider: TestUser;
    let reviewer: TestUser;
    let manager: TestUser;

    beforeAll(async () => {
      projectId = await createProject(t.prisma, uniq('Dự án bước'));
      assigner = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Người giao');
      assignee = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Người làm');
      collab = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Phối hợp');
      watcher = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Theo dõi');
      outsider = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Người ngoài');
      reviewer = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Người duyệt');
      manager = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Quản lý');
      const orgId = await unit('Phòng bước');
      const boss = await employ(manager, orgId);
      await employ(assignee, orgId, boss.id);
    });

    const giao = (extra: Record<string, unknown> = {}) =>
      post(assigner, '/cong-viec', { tieuDe: 'Việc bước', han: future(), nguoiThucHienId: assignee.id, duAnId: projectId, phoiHop: [collab.id], theoDoi: [watcher.id], ...extra });

    it('mỗi trạng thái đúng bước theo vai trò; thẻ bảng khớp buoc-chuyen', async () => {
      const task = (await giao()) as Detail;
      const board = (await get(assignee, `/cong-viec/bang?duAnId=${projectId}`)) as Board;
      const card = board.cot.flatMap((column) => column.the).find((item) => item.id === task.id);
      const direct = (await get(assignee, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody;
      expect(card?.buocChuyen).toEqual(direct);

      const roles = [assigner, assignee, collab, outsider, watcher, manager];
      const read = async () => {
        const bodies = await Promise.all(roles.map((user) => get(user, `/cong-viec/${task.id}/buoc-chuyen`) as Promise<StepBody>));
        return bodies.map(codes);
      };

      expect(await read()).toEqual([
        ['TAM_DUNG', 'HUY'],
        ['NHAN', 'TU_CHOI'],
        [],
        [],
        [],
        [],
      ]);
      const choNhan = (await get(assignee, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody;
      expect(choNhan.buoc.find((step) => step.ma === 'TU_CHOI')?.batBuoc).toEqual(['lyDo']);

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'DA_NHAN', acceptedAt: new Date() } });
      expect(await read()).toEqual([
        ['TAM_DUNG', 'HUY'],
        ['BAT_DAU', 'BAO_XONG'],
        [],
        [],
        [],
        [],
      ]);
      const daNhan = (await get(assignee, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody;
      expect(daNhan.buoc.find((step) => step.ma === 'BAO_XONG')).toMatchObject({ den: 'CHO_DUYET_KET_QUA', batBuoc: ['ketQua'] });

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'DANG_LAM' } });
      expect((await read())[1]).toEqual(['BAO_XONG']);
      expect((await read())[0]).toEqual(['TAM_DUNG', 'HUY']);

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'CHO_DUYET_KET_QUA', reportedDoneAt: new Date() } });
      expect(await read()).toEqual([['DUYET_KET_QUA', 'TRA_LAI', 'HUY'], [], [], [], [], []]);
      const duyet = (await get(assigner, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody;
      expect(duyet.buoc.find((step) => step.ma === 'DUYET_KET_QUA')?.batBuoc).toEqual(['chatLuong']);
      expect((await post(assignee, `/cong-viec/${task.id}/duyet-ket-qua`, { chatLuong: 4 }, 403)).message).toContain('không tự duyệt');

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'HOAN_THANH', completedAt: new Date() } });
      expect(await read()).toEqual([[], [], [], [], [], []]);

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'HUY' } });
      expect(await read()).toEqual([[], [], [], [], [], []]);

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'TU_CHOI_NHAN' } });
      expect(await read()).toEqual([['HUY'], [], [], [], [], []]);

      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'TAM_DUNG', statusBeforePause: 'DANG_LAM', pausedAt: new Date() } });
      const paused = (await get(assigner, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody;
      expect(paused.buoc).toEqual([
        { den: 'DANG_LAM', ma: 'TIEP_TUC', batBuoc: [] },
        { den: 'HUY', ma: 'HUY', batBuoc: ['lyDo'] },
      ]);
      expect(codes((await get(assignee, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody)).toEqual([]);
    });

    it('người duyệt thứ ba mới có duyệt và trả lại; người giao chỉ hủy', async () => {
      const task = (await giao({ nguoiDuyetKetQuaId: reviewer.id })) as Detail;
      await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'CHO_DUYET_KET_QUA', reportedDoneAt: new Date() } });
      expect(codes((await get(assigner, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody)).toEqual(['HUY']);
      expect(codes((await get(reviewer, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody)).toEqual(['DUYET_KET_QUA', 'TRA_LAI']);
      expect(codes((await get(assignee, `/cong-viec/${task.id}/buoc-chuyen`)) as StepBody)).toEqual([]);
    });

    it('việc cha còn 2 việc con thì không có báo xong và có lý do; gọi báo xong bị từ chối', async () => {
      const parent = (await giao()) as Detail;
      await post(assignee, `/cong-viec/${parent.id}/nhan`);
      await post(assignee, '/cong-viec', { tieuDe: 'Việc con một', han: future(), nguoiThucHienId: assignee.id, viecChaId: parent.id });
      await post(assignee, '/cong-viec', { tieuDe: 'Việc con hai', han: future(), nguoiThucHienId: assignee.id, viecChaId: parent.id });
      const steps = (await get(assignee, `/cong-viec/${parent.id}/buoc-chuyen`)) as StepBody;
      expect(codes(steps)).toEqual(['BAT_DAU']);
      expect(steps.chan).toEqual([{ den: 'CHO_DUYET_KET_QUA', ma: 'BAO_XONG', lyDo: 'Việc còn 2 việc con chưa xong' }]);
      const before = (await get(assignee, `/cong-viec/${parent.id}`)) as Detail;
      expect((await post(assignee, `/cong-viec/${parent.id}/bao-xong`, { ketQua: 'Xong.' }, 409)).message).toContain('việc con');
      const after = (await get(assignee, `/cong-viec/${parent.id}`)) as Detail;
      expect(after.suKien).toHaveLength(before.suKien.length);
    });

    it('bước không hợp lệ bị từ chối; mỗi bước hợp lệ sinh đúng một sự kiện', async () => {
      const fresh = (await giao()) as Detail;
      expect((await post(assignee, `/cong-viec/${fresh.id}/bat-dau`, {}, 409)).message).toContain('đã nhận');
      expect((await post(collab, `/cong-viec/${fresh.id}/bat-dau`, {}, 403)).message).toContain('người thực hiện');
      expect((await post(outsider, `/cong-viec/${fresh.id}/nhan`, {}, 403)).message).toContain('người thực hiện');

      const secret = (await post(assigner, '/cong-viec', { tieuDe: 'Việc riêng', han: future(), nguoiThucHienId: assignee.id, duAnId: projectId, riengTu: true })) as Detail;
      await get(outsider, `/cong-viec/${secret.id}/buoc-chuyen`, 404);

      const run = async (url: string, user: TestUser, body: object | undefined, kind: string, status: string) => {
        const before = (await get(user, `/cong-viec/${fresh.id}`)) as Detail;
        const after = (await post(user, url, body)) as Detail;
        const ids = new Set(before.suKien.map((event) => event.id));
        const created = after.suKien.filter((event) => !ids.has(event.id));
        expect(created.map((event) => event.loai)).toEqual([kind]);
        expect(after.trangThai).toBe(status);
      };

      await run(`/cong-viec/${fresh.id}/nhan`, assignee, undefined, 'NHAN', 'DA_NHAN');
      await run(`/cong-viec/${fresh.id}/bat-dau`, assignee, undefined, 'BAT_DAU', 'DANG_LAM');
      await run(`/cong-viec/${fresh.id}/bao-xong`, assignee, { ketQua: 'Đã xong việc giả lập.' }, 'BAO_XONG', 'CHO_DUYET_KET_QUA');
      await run(`/cong-viec/${fresh.id}/duyet-ket-qua`, assigner, { chatLuong: 4 }, 'DUYET_KET_QUA', 'HOAN_THANH');

      const refused = (await giao()) as Detail;
      const beforeRefuse = (await get(assignee, `/cong-viec/${refused.id}`)) as Detail;
      const afterRefuse = (await post(assignee, `/cong-viec/${refused.id}/tu-choi`, { lyDo: 'Không đúng việc.' })) as Detail;
      expect(afterRefuse.suKien.filter((event) => !beforeRefuse.suKien.some((old) => old.id === event.id)).map((event) => event.loai)).toEqual(['TU_CHOI']);

      const returned = (await giao()) as Detail;
      await post(assignee, `/cong-viec/${returned.id}/nhan`);
      await post(assignee, `/cong-viec/${returned.id}/bat-dau`);
      await post(assignee, `/cong-viec/${returned.id}/bao-xong`, { ketQua: 'Làm xong.' });
      const beforeReturn = (await get(assigner, `/cong-viec/${returned.id}`)) as Detail;
      const afterReturn = (await post(assigner, `/cong-viec/${returned.id}/tra-lai`, { lyDo: 'Làm lại.' })) as Detail;
      expect(afterReturn.trangThai).toBe('DANG_LAM');
      expect(afterReturn.suKien.filter((event) => !beforeReturn.suKien.some((old) => old.id === event.id)).map((event) => event.loai)).toEqual(['TRA_LAI']);

      const beforePause = afterReturn;
      const paused = (await post(assigner, `/cong-viec/${returned.id}/tam-dung`, { lyDo: 'Chờ vật tư.' })) as Detail;
      expect(paused.trangThai).toBe('TAM_DUNG');
      expect(paused.suKien.filter((event) => !beforePause.suKien.some((old) => old.id === event.id)).map((event) => event.loai)).toEqual(['TAM_DUNG']);
      const resumed = (await post(assigner, `/cong-viec/${returned.id}/tiep-tuc`)) as Detail;
      expect(resumed.trangThai).toBe('DANG_LAM');
      expect(resumed.suKien.filter((event) => !paused.suKien.some((old) => old.id === event.id)).map((event) => event.loai)).toEqual(['TIEP_TUC']);
      const cancelled = (await post(assigner, `/cong-viec/${returned.id}/huy`, { lyDo: 'Không làm nữa.' })) as Detail;
      expect(cancelled.trangThai).toBe('HUY');
      expect(cancelled.suKien.filter((event) => !resumed.suKien.some((old) => old.id === event.id)).map((event) => event.loai)).toEqual(['HUY']);
    });
  });

  describe('M30-1: Kanban — lọc và quyền (kiểm thử 2)', () => {
    async function lane() {
      const projectId = await createProject(t.prisma, uniq('Dự án bảng'));
      const viewer = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Người xem');
      return { projectId, viewer };
    }
    const giao = (user: TestUser, projectId: string, extra: Record<string, unknown> = {}) =>
      post(user, '/cong-viec', { tieuDe: uniq('Việc'), han: future(), nguoiThucHienId: user.id, duAnId: projectId, ...extra });

    it('lọc dự án, người, nhãn bất kỳ và tất cả, hạn, ưu tiên', async () => {
      const { projectId, viewer } = await lane();
      const otherProject = await createProject(t.prisma, uniq('Dự án khác'));
      await t.prisma.roleAssignment.create({ data: { userId: viewer.id, role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProject } });
      const personA = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'An');
      const personB = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Bình');
      const onProject = (await giao(viewer, projectId, { nguoiThucHienId: personA.id })) as Detail;
      const elsewhere = (await giao(viewer, otherProject, { nguoiThucHienId: personA.id })) as Detail;
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}`)) as Board, [onProject.id]);
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${otherProject}`)) as Board, [elsewhere.id]);

      const forB = (await giao(viewer, projectId, { nguoiThucHienId: personB.id })) as Detail;
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nguoiThucHienId=${personA.id}`)) as Board, [onProject.id]);
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nguoiGiaoId=${viewer.id}`)) as Board, [onProject.id, forB.id]);

      const labelA = await post(viewer, '/cong-viec/nhan', { ten: uniq('Nhãn A'), mau: 'dp-mau-0', phamVi: 'CA_NHAN' });
      const labelB = await post(viewer, '/cong-viec/nhan', { ten: uniq('Nhãn B'), mau: 'dp-mau-1', phamVi: 'CA_NHAN' });
      const onlyA = (await giao(viewer, projectId)) as Detail;
      const onlyB = (await giao(viewer, projectId)) as Detail;
      const both = (await giao(viewer, projectId)) as Detail;
      const none = (await giao(viewer, projectId)) as Detail;
      await post(viewer, `/cong-viec/${onlyA.id}/gan-nhan`, { nhanId: labelA.id });
      await post(viewer, `/cong-viec/${onlyB.id}/gan-nhan`, { nhanId: labelB.id });
      await post(viewer, `/cong-viec/${both.id}/gan-nhan`, { nhanId: labelA.id });
      await post(viewer, `/cong-viec/${both.id}/gan-nhan`, { nhanId: labelB.id });
      const any = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nhanId=${labelA.id}&nhanId=${labelB.id}&kieuNhan=BAT_KY`)) as Board;
      expectIds(any, [onlyA.id, onlyB.id, both.id]);
      const all = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nhanId=${labelA.id},${labelB.id}&kieuNhan=TAT_CA`)) as Board;
      expectIds(all, [both.id]);
      expect(idsOf((await get(viewer, `/cong-viec/bang?duAnId=${projectId}`)) as Board)).toContain(none.id);

      const today = vnDate(new Date());
      const monday = addCalendarDays(today, -(weekday(today) - 1));
      const sunday = addCalendarDays(monday, 6);
      const otherDay = monday === today ? addCalendarDays(today, 1) : monday;
      const afterWeek = addCalendarDays(sunday, 1);
      const late = (await giao(viewer, projectId, { han: addCalendarDays(today, -10) })) as Detail;
      const dueToday = (await giao(viewer, projectId, { han: today })) as Detail;
      const dueWeek = (await giao(viewer, projectId, { han: otherDay })) as Detail;
      const dueLater = (await giao(viewer, projectId, { han: afterWeek })) as Detail;
      const overdueIds = [late.id];
      if (endOfVnDay(otherDay).getTime() < Date.now()) overdueIds.push(dueWeek.id);
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=QUA_HAN`)) as Board, overdueIds);
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=HOM_NAY`)) as Board, [dueToday.id]);
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=TUAN_NAY`)) as Board, [dueToday.id, dueWeek.id]);
      expectIds((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=KHOANG&tuNgay=${afterWeek}&denNgay=${afterWeek}`)) as Board, [dueLater.id]);
      await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=KHOANG`, 400);
      await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=KHOANG&tuNgay=${afterWeek}&denNgay=${today}`, 400);

      const low = (await giao(viewer, projectId, { uuTien: 'THAP', han: future(30) })) as Detail;
      const high = (await giao(viewer, projectId, { uuTien: 'KHAN', han: future(30) })) as Detail;
      const priority = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&uuTien=KHAN`)) as Board;
      expectIds(priority, [high.id]);
      const column = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&han=KHOANG&tuNgay=${future(30)}&denNgay=${future(30)}`)) as Board;
      const ordered = column.cot.find((item) => item.trangThai === 'DA_NHAN')?.the.map((card) => card.id) ?? [];
      expect(ordered).toEqual([high.id, low.id]);
      expect(column.cot.map((item) => item.trangThai)).toEqual([...BOARD_COLUMNS]);
      expect(column.hang).toBeNull();
    });

    it('có hoặc không gắn dự án; việc của tôi, của đơn vị, của dự án', async () => {
      const { projectId, viewer } = await lane();
      const withProject = (await giao(viewer, projectId)) as Detail;
      const without = (await post(viewer, '/cong-viec', { tieuDe: 'Không dự án', han: future(), nguoiThucHienId: viewer.id })) as Detail;
      expectIds((await get(viewer, '/cong-viec/bang?ganDuAn=CO')) as Board, [withProject.id]);
      expectIds((await get(viewer, '/cong-viec/bang?ganDuAn=KHONG')) as Board, [without.id]);
      expectIds((await get(viewer, '/cong-viec/bang?phamVi=DU_AN')) as Board, [withProject.id]);

      const other = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Người khác');
      const mine = (await giao(viewer, projectId, { nguoiThucHienId: other.id })) as Detail;
      const notMine = (await giao(other, projectId, { nguoiThucHienId: other.id })) as Detail;
      const mineBoard = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&phamVi=TOI`)) as Board;
      expect(idsOf(mineBoard)).toContain(mine.id);
      expect(idsOf(mineBoard)).toContain(withProject.id);
      expect(idsOf(mineBoard)).not.toContain(notMine.id);
      expect(idsOf(mineBoard)).not.toContain(without.id);

      const parentId = await unit('Phòng lọc');
      const childId = await unit('Tổ lọc', parentId);
      const foreignId = await unit('Phòng khác');
      await employ(viewer, parentId);
      const inParent = (await giao(viewer, projectId, { donViId: parentId, nguoiThucHienId: other.id })) as Detail;
      const inChild = (await giao(viewer, projectId, { donViId: childId, nguoiThucHienId: other.id })) as Detail;
      const inForeign = (await giao(viewer, projectId, { donViId: foreignId, nguoiThucHienId: other.id })) as Detail;
      const unitBoard = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&phamVi=DON_VI`)) as Board;
      expect(idsOf(unitBoard)).toEqual(expect.arrayContaining([inParent.id, inChild.id]));
      expect(idsOf(unitBoard)).not.toContain(inForeign.id);

      const bare = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      await giao(bare, projectId);
      const empty = (await get(bare, `/cong-viec/bang?duAnId=${projectId}&phamVi=DON_VI`)) as Board;
      expect(empty.tong).toBe(0);
      expect(empty.cot).toHaveLength(8);
    });

    it('việc riêng tư không hiện và không đếm', async () => {
      const { projectId, viewer } = await lane();
      const other = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      const open = (await giao(viewer, projectId)) as Detail;
      const secret = (await post(other, '/cong-viec', { tieuDe: 'Riêng tư', han: future(), nguoiThucHienId: other.id, duAnId: projectId, riengTu: true })) as Detail;
      const board = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}`)) as Board;
      expectIds(board, [open.id]);
      expect(JSON.stringify(board)).not.toContain(secret.id);
      expect(Object.values(board.anTheoCot).reduce((sum, count) => sum + count, 0)).toBe(0);
    });

    it('quá 300 thẻ thì cắt và đếm số ẩn theo cột', async () => {
      const { projectId, viewer } = await lane();
      const other = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      // seq phải > 0 (ràng buộc WorkTask). Lấy một dải cao để không đụng số việc các bài khác đang cấp.
      const base = 1_200_000_000 + Math.floor(Math.random() * 800_000_000);
      const due = endOfVnDay(future(30));
      const now = new Date();
      const secretIds = [randomUUID(), randomUUID()];
      await t.prisma.workTask.createMany({
        data: [
          ...Array.from({ length: 350 }, (_, index) => ({
            id: randomUUID(),
            seq: base + index,
            number: `CV-${randomUUID()}`,
            title: 'Thẻ giả lập',
            assignerId: viewer.id,
            assigneeId: viewer.id,
            projectId,
            originalDueAt: due,
            effectiveDueAt: due,
            needsResultApproval: false,
            status: index < 200 ? ('CHO_NHAN' as const) : ('DANG_LAM' as const),
            private: false,
            updatedAt: now,
          })),
          ...secretIds.map((id, index) => ({
            id,
            seq: base + 1000 + index,
            number: `CV-${randomUUID()}`,
            title: 'Thẻ riêng',
            assignerId: other.id,
            assigneeId: other.id,
            projectId,
            originalDueAt: due,
            effectiveDueAt: due,
            needsResultApproval: false,
            status: 'CHO_NHAN' as const,
            private: true,
            updatedAt: now,
          })),
        ],
      });
      const board = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}`)) as Board;
      const shown = board.cot.reduce((sum, column) => sum + column.the.length, 0);
      const hidden = Object.values(board.anTheoCot).reduce((sum, count) => sum + count, 0);
      expect(board.tong).toBe(350);
      expect(board.cat).toBe(true);
      expect(board.gioiHan).toBe(300);
      expect(board.thongBao).toContain('Thu hẹp bộ lọc');
      expect(shown).toBe(300);
      expect(hidden).toBe(50);
      expect(shown + hidden).toBe(board.tong);
      expect(board.anTheoCot.CHO_NHAN).toBe(0);
      expect(board.anTheoCot.DANG_LAM).toBe(50);
      for (const column of board.cot) expect(column.an).toBe(board.anTheoCot[column.trangThai]);
      expect(JSON.stringify(board)).not.toContain(secretIds[0]);
      expect(JSON.stringify(board)).not.toContain(secretIds[1]);
    });

    it('gom theo người, bộ lọc đã lưu, hoàn thành trong 14 ngày', async () => {
      const { projectId, viewer } = await lane();
      const an = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'An');
      const binh = await projectUser('KY_THUAT_HIEN_TRUONG', projectId, 'Bình');
      await giao(viewer, projectId, { nguoiThucHienId: binh.id });
      await giao(viewer, projectId, { nguoiThucHienId: an.id });
      await giao(viewer, projectId, { nguoiThucHienId: an.id });
      const grouped = (await get(viewer, `/cong-viec/bang?duAnId=${projectId}&gomNguoi=1`)) as Board;
      expect(grouped.hang?.map((row) => row.nguoiThucHien.hoTen)).toEqual(['An', 'Bình']);
      expect(grouped.hang?.[0].soViec).toBe(2);
      expect(grouped.hang?.[1].soViec).toBe(1);
      expect(grouped.cot.reduce((sum, column) => sum + column.the.length, 0)).toBe(3);

      const khan = (await giao(viewer, projectId, { uuTien: 'KHAN' })) as Detail;
      const thap = (await giao(viewer, projectId, { uuTien: 'THAP' })) as Detail;
      await put(viewer, '/cong-viec/bang/bo-loc', { ten: 'Việc gấp', uuTien: 'KHAN', gomNguoi: true });
      const saved = await t.prisma.userTablePreference.findUniqueOrThrow({ where: { userId_code: { userId: viewer.id, code: 'viec-kanban' } } });
      expect(JSON.stringify(saved.value)).not.toContain('gomNguoi');
      const applied = (await get(viewer, `/cong-viec/bang?tenBoLoc=${encodeURIComponent('Việc gấp')}&uuTien=THAP&duAnId=${projectId}`)) as Board;
      expect(idsOf(applied)).toContain(khan.id);
      expect(idsOf(applied)).not.toContain(thap.id);
      for (let index = 1; index <= 9; index += 1) await put(viewer, '/cong-viec/bang/bo-loc', { ten: `Bộ ${index}`, uuTien: 'THAP' });
      expect((await get(viewer, '/cong-viec/bang/bo-loc')).boLoc).toHaveLength(10);
      expect((await put(viewer, '/cong-viec/bang/bo-loc', { ten: 'Bộ thừa' }, 400)).message).toContain('10 bộ lọc');
      await put(viewer, '/cong-viec/bang/bo-loc', { ten: 'Việc gấp', uuTien: 'CAO' });
      expect((await get(viewer, '/cong-viec/bang/bo-loc')).boLoc).toHaveLength(10);
      expect((await del(viewer, `/cong-viec/bang/bo-loc?ten=${encodeURIComponent('Việc gấp')}`)).boLoc).toHaveLength(9);
      await get(viewer, `/cong-viec/bang?tenBoLoc=${encodeURIComponent('Không có')}`, 404);
      await t.prisma.userTablePreference.update({ where: { userId_code: { userId: viewer.id, code: 'viec-kanban' } }, data: { value: { boLoc: 'hong' } } });
      expect((await get(viewer, '/cong-viec/bang/bo-loc', 400)).message).toContain('không đọc được');

      const oldOne = (await giao(viewer, projectId)) as Detail;
      await post(viewer, `/cong-viec/${oldOne.id}/bat-dau`);
      await post(viewer, `/cong-viec/${oldOne.id}/bao-xong`);
      await t.prisma.workTask.update({ where: { id: oldOne.id }, data: { completedAt: endOfVnDay(addCalendarDays(vnDate(new Date()), -40)) } });
      const recent = (await giao(viewer, projectId)) as Detail;
      await post(viewer, `/cong-viec/${recent.id}/bat-dau`);
      await post(viewer, `/cong-viec/${recent.id}/bao-xong`);
      const open = (await giao(viewer, projectId)) as Detail;
      const narrow = idsOf((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nguoiThucHienId=${viewer.id}`)) as Board);
      expect(narrow).toContain(recent.id);
      expect(narrow).toContain(open.id);
      expect(narrow).not.toContain(oldOne.id);
      const wide = idsOf((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nguoiThucHienId=${viewer.id}&hoanThanhNgay=400`)) as Board);
      expect(wide).toContain(oldOne.id);
      const noneDone = idsOf((await get(viewer, `/cong-viec/bang?duAnId=${projectId}&nguoiThucHienId=${viewer.id}&hoanThanhNgay=0`)) as Board);
      expect(noneDone).not.toContain(oldOne.id);
      expect(noneDone).not.toContain(recent.id);
      expect(noneDone).toContain(open.id);
    });

    it('tài khoản ngoài bị chặn', async () => {
      const { projectId } = await lane();
      const row = await t.prisma.user.create({
        data: { username: uniq('ngoai'), fullName: 'Tài khoản ngoài', passwordHash: 'khong-dung', external: true, roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId }] } },
      });
      const external = { id: row.id, token: issueToken(row.id) };
      expect((await get(external, '/cong-viec/bang', 403)).message).toContain('Tài khoản ngoài');
      expect((await get(external, '/cong-viec/nhan', 403)).message).toContain('Tài khoản ngoài');
      expect((await get(external, `/cong-viec/${randomUUID()}/buoc-chuyen`, 403)).message).toContain('Tài khoản ngoài');
    });

    it('quyền tạo nhãn, gắn gỡ, ngừng dùng', async () => {
      const projectId = await createProject(t.prisma, uniq('Dự án nhãn'));
      const otherProject = await createProject(t.prisma, uniq('Dự án nhãn khác'));
      const engineer = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      const chief = await projectUser('CHI_HUY_TRUONG', projectId);
      const board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
      const parentId = await unit('Đơn vị nhãn');
      const childId = await unit('Đơn vị con', parentId);
      const foreignId = await unit('Đơn vị ngoài');
      const head = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      const headEmployee = await employ(head, parentId);
      await t.prisma.orgUnit.update({ where: { id: parentId }, data: { headEmployeeId: headEmployee.id } });
      const childStaff = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      await employ(childStaff, childId);
      const parentMember = await projectUser('KY_THUAT_HIEN_TRUONG', projectId);
      await employ(parentMember, parentId);

      expect((await post(engineer, '/cong-viec/nhan', { ten: uniq('Công ty'), mau: 'dp-mau-2', phamVi: 'CONG_TY' }, 403)).message).toContain('không có quyền');
      expect((await post(engineer, '/cong-viec/nhan', { ten: uniq('Dự án'), mau: 'dp-mau-2', phamVi: 'DU_AN', duAnId: projectId }, 403)).message).toContain('không có quyền');
      expect((await post(engineer, '/cong-viec/nhan', { ten: uniq('Đơn vị'), mau: 'dp-mau-2', phamVi: 'DON_VI', donViId: parentId }, 403)).message).toContain('không có quyền');
      expect((await post(engineer, '/cong-viec/nhan', { ten: '  ', mau: 'đỏ', phamVi: 'CA_NHAN' }, 400)).message).toBe('Dữ liệu không hợp lệ.');
      expect(JSON.stringify(await post(engineer, '/cong-viec/nhan', { ten: uniq('X'), mau: 'đỏ', phamVi: 'CA_NHAN' }, 400))).toContain('8 màu cố định');

      const personalName = uniq('Cá nhân');
      const personal = await post(engineer, '/cong-viec/nhan', { ten: personalName, mau: 'dp-mau-3', phamVi: 'CA_NHAN' });
      expect((await post(engineer, '/cong-viec/nhan', { ten: personalName, mau: 'dp-mau-4', phamVi: 'CA_NHAN' }, 409)).message).toContain('cùng tên');
      const company = await post(board, '/cong-viec/nhan', { ten: personalName, mau: 'dp-mau-4', phamVi: 'CONG_TY' });
      expect(company.phamVi).toBe('CONG_TY');
      const catalog = await get(board, '/cong-viec/nhan');
      expect(catalog.nhan.map((item: { id: string }) => item.id)).not.toContain(personal.id);
      expect(catalog.nhan.map((item: { id: string }) => item.id)).toContain(company.id);

      const onProject = await post(chief, '/cong-viec/nhan', { ten: uniq('Dự án này'), mau: 'dp-mau-5', phamVi: 'DU_AN', duAnId: projectId });
      await post(chief, '/cong-viec/nhan', { ten: uniq('Dự án kia'), mau: 'dp-mau-5', phamVi: 'DU_AN', duAnId: otherProject }, 403);
      await post(chief, '/cong-viec/nhan', { ten: uniq('Công ty'), mau: 'dp-mau-5', phamVi: 'CONG_TY' }, 403);

      const onUnit = await post(head, '/cong-viec/nhan', { ten: uniq('Đơn vị'), mau: 'dp-mau-6', phamVi: 'DON_VI', donViId: parentId });
      const onChild = await post(head, '/cong-viec/nhan', { ten: uniq('Tổ'), mau: 'dp-mau-6', phamVi: 'DON_VI', donViId: childId });
      await post(head, '/cong-viec/nhan', { ten: uniq('Ngoài'), mau: 'dp-mau-6', phamVi: 'DON_VI', donViId: foreignId }, 403);
      await post(head, '/cong-viec/nhan', { ten: uniq('Công ty'), mau: 'dp-mau-6', phamVi: 'CONG_TY' }, 403);
      await post(parentMember, '/cong-viec/nhan', { ten: uniq('Cấm'), mau: 'dp-mau-6', phamVi: 'DON_VI', donViId: parentId }, 403);

      const task = (await post(childStaff, '/cong-viec', { tieuDe: 'Việc gắn nhãn', han: future(), nguoiThucHienId: childStaff.id, duAnId: projectId })) as Detail;
      const before = (await get(childStaff, `/cong-viec/${task.id}`)) as Detail;
      const attached = await post(childStaff, `/cong-viec/${task.id}/gan-nhan`, { nhanId: onUnit.id });
      expect(attached.nhan.map((item: { id: string }) => item.id)).toContain(onUnit.id);
      const after = (await get(childStaff, `/cong-viec/${task.id}`)) as Detail;
      const created = after.suKien.filter((event) => !before.suKien.some((old) => old.id === event.id));
      expect(created.map((event) => event.loai)).toEqual(['SUA_THONG_TIN']);
      expect((await post(childStaff, `/cong-viec/${task.id}/gan-nhan`, { nhanId: onUnit.id }, 409)).message).toContain('đã gắn');
      await post(parentMember, `/cong-viec/${task.id}/gan-nhan`, { nhanId: onChild.id }, 403);
      await post(childStaff, `/cong-viec/${task.id}/gan-nhan`, { nhanId: personal.id }, 403);

      const stopped = await put(head, `/cong-viec/nhan/${onUnit.id}`, { dangDung: false });
      expect(stopped.dangDung).toBe(false);
      const still = (await get(childStaff, `/cong-viec/bang?duAnId=${projectId}`)) as Board;
      const labels = still.cot.flatMap((column) => column.the).find((card) => card.id === task.id)?.nhan ?? [];
      expect(labels.map((item) => ({ id: item.id, dangDung: item.dangDung }))).toEqual([{ id: onUnit.id, dangDung: false }]);
      expect((await post(childStaff, `/cong-viec/${task.id}/gan-nhan`, { nhanId: onUnit.id }, 409)).message).toContain('ngừng dùng');
      const removed = await del(childStaff, `/cong-viec/${task.id}/gan-nhan/${onUnit.id}`);
      expect(removed.nhan).toEqual([]);
      await del(childStaff, `/cong-viec/${task.id}/gan-nhan/${onUnit.id}`, 404);
      await post(engineer, `/cong-viec/${task.id}/gan-nhan`, { nhanId: onProject.id });
      expect(onProject.duAnId).toBe(projectId);
    });
  });
});

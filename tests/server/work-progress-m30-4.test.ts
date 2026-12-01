// M30-4 (docs/63 mục 6.1, 6.2): nguồn trên thẻ, giờ ước tính, danh sách cách tính.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { endOfVnDay, type WorkCalendar } from '../../app/server/src/work/work-calendar.js';
import { boardCardProgress, type BoardProgressInput } from '../../app/server/src/work/work-progress.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const WEEKDAY: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: [] };

function row(partial: Partial<BoardProgressInput> & Pick<BoardProgressInput, 'mode'>): BoardProgressInput {
  return {
    status: 'DANG_LAM',
    progressPercent: 0,
    plannedQtyScaled: null,
    doneQtyScaled: null,
    startDate: null,
    dueAt: endOfVnDay('2026-12-31'),
    reportedDoneAt: null,
    reportedPercentBp: null,
    reportedAt: null,
    assessedPercentBp: null,
    assessedAt: null,
    reportedExpectedOn: null,
    assessedExpectedOn: null,
    checks: [],
    ...partial,
  };
}

describe('M30-4 số trên thẻ', () => {
  it('chấm sau báo thì lấy chấm; báo mới hơn thì lấy báo; thời gian và khối lượng lấy số máy tính', () => {
    const early = new Date('2026-03-02T00:00:00.000Z');
    const late = new Date('2026-03-02T00:00:01.000Z');
    const reported = boardCardProgress(row({ mode: 'TU_NHAP', reportedPercentBp: 7000, reportedAt: early, reportedExpectedOn: '2027-01-15' }), WEEKDAY, '2026-03-03');
    expect(reported).toEqual({ bp: 7000, source: 'BAO', late: true });
    const assessed = boardCardProgress(row({
      mode: 'TU_NHAP', reportedPercentBp: 7000, reportedAt: early, assessedPercentBp: 5000, assessedAt: late, reportedExpectedOn: '2027-01-15',
    }), WEEKDAY, '2026-03-03');
    expect(assessed).toEqual({ bp: 5000, source: 'CHAM', late: true });
    const again = boardCardProgress(row({
      mode: 'TU_NHAP', reportedPercentBp: 8000, reportedAt: late, assessedPercentBp: 5000, assessedAt: early,
    }), WEEKDAY, '2026-03-03');
    expect(again).toEqual({ bp: 8000, source: 'BAO', late: false });

    const time = boardCardProgress(row({ mode: 'THOI_GIAN', startDate: '2026-03-02', dueAt: endOfVnDay('2026-03-06') }), WEEKDAY, '2026-03-03');
    expect(time).toEqual({ bp: 4000, source: 'MAY_TINH', late: false });
    const capped = boardCardProgress(row({ mode: 'THOI_GIAN', startDate: '2026-03-02', dueAt: endOfVnDay('2026-03-06') }), WEEKDAY, '2026-03-09');
    expect(capped.bp).toBe(9900);
    const qty = boardCardProgress(row({ mode: 'KHOI_LUONG', plannedQtyScaled: 30000n, doneQtyScaled: 10000n }), WEEKDAY, '2026-03-03');
    expect(qty).toEqual({ bp: 3333, source: 'MAY_TINH', late: false });
    const over = boardCardProgress(row({ mode: 'KHOI_LUONG', plannedQtyScaled: 30000n, doneQtyScaled: 40000n }), WEEKDAY, '2026-03-03');
    expect(over.bp).toBe(10000);
  });
});

describe.skipIf(!hasDatabase)('M30-4 giờ ước tính và thẻ trên API', () => {
  let t: TestApp;
  let projectId = '';
  let boss: TestUser;
  let worker: TestUser;
  let stranger: TestUser;

  interface Detail {
    id: string;
    gioUocTinhPhut: number | null;
    suKien: { loai: string; noiDung: string | null }[];
    tienDo: { cach: { ma: string; lyDo: string | null }[] };
  }
  interface Card {
    id: string;
    phanTramHieuLuc: number;
    nguonTienDo: string;
    duKienTre: boolean;
  }

  async function call(method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) {
    const http = api(t.app, user);
    const res = method === 'get' ? await http.get(url) : await http[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body as Record<string, unknown>;
  }
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const message = (body: { message?: string }) => body.message ?? '';
  const wait = () => new Promise((resolve) => setTimeout(resolve, 50));

  function taskBody(assigneeId: string, extra: Record<string, unknown> = {}) {
    return { tieuDe: uniq('Tiến độ màn'), han: '2026-12-31', nguoiThucHienId: assigneeId, duAnId: projectId, ...extra };
  }

  function findCard(body: { cot?: { the?: Card[] }[] }, id: string): Card | undefined {
    return body.cot?.flatMap((column) => column.the ?? []).find((card) => card.id === id);
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án tiến độ M30-4');
    const role = (name: 'KY_THUAT_HIEN_TRUONG' | 'DOI_TRUONG') => [{ role: name, projectId }] as const;
    boss = await createUser(t.prisma, [...role('KY_THUAT_HIEN_TRUONG')]);
    worker = await createUser(t.prisma, [...role('DOI_TRUONG')]);
    stranger = await createUser(t.prisma, [...role('DOI_TRUONG')]);
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('thẻ lấy nguồn báo rồi chấm; người làm sửa giờ; người lạ không sửa; cách chưa có việc con', async () => {
    const created = (await post(boss, '/cong-viec', taskBody(worker.id, { cheDoTienDo: 'TU_NHAP' }))) as unknown as Detail;
    expect(created.tienDo.cach.find((choice) => choice.ma === 'VIEC_CON_TY_TRONG')?.lyDo).toBe('Chưa có việc con.');
    expect(created.gioUocTinhPhut).toBeNull();
    await post(worker, `/cong-viec/${created.id}/nhan`);
    await post(worker, `/cong-viec/${created.id}/bao-tien-do`, { phanTramPhanVan: 7000, ngayDuKienXong: '2027-01-15' });
    const reported = findCard((await get(boss, `/cong-viec/bang?duAnId=${projectId}`)) as { cot?: { the?: Card[] }[] }, created.id);
    expect(reported).toMatchObject({ phanTramHieuLuc: 7000, nguonTienDo: 'BAO', duKienTre: true });

    await wait();
    await post(boss, `/cong-viec/${created.id}/cham-tien-do`, { phanTramPhanVan: 5000 });
    const assessed = findCard((await get(worker, `/cong-viec/bang?duAnId=${projectId}`)) as { cot?: { the?: Card[] }[] }, created.id);
    expect(assessed).toMatchObject({ phanTramHieuLuc: 5000, nguonTienDo: 'CHAM', duKienTre: true });

    const hours = (await put(worker, `/cong-viec/${created.id}`, { gioUocTinhPhut: 90 })) as unknown as Detail;
    expect(hours.gioUocTinhPhut).toBe(90);
    expect(hours.suKien.some((event) => event.loai === 'SUA_THONG_TIN' && event.noiDung === 'Sửa giờ ước tính.')).toBe(true);
    expect(message(await put(stranger, `/cong-viec/${created.id}`, { gioUocTinhPhut: 45 }, 403))).toBe('Chỉ người giao mới sửa thông tin việc.');
    expect(message(await put(worker, `/cong-viec/${created.id}`, { tieuDe: 'Đổi tên' }, 403))).toBe('Chỉ người giao mới sửa thông tin việc.');
  });
});

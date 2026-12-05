// M28-10 (docs/61 mục 6 số 2; PL-72 CHUA-DOI-CHIEU): phần máy chủ phục vụ màn hình Văn thư.
// - "Việc của tôi": văn bản đến còn mở đang chờ tôi cho ý kiến (chưa chuyển tiếp) hoặc xử lý chính, phối hợp (việc M20 chưa xong); "để biết"
//   không tính; người ngoài cuộc không thấy.
// - Bảng sổ: cột người xử lý chính, lọc văn bản đến quá hạn (`quaHan=true`).
// Văn bản, tên đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

interface EntryView {
  id: string;
  trangThai: string;
  hanXuLy?: string | null;
  nguoiXuLyChinh?: string | null;
}

interface MyItem {
  muc: EntryView;
  han: string | null;
  viecCuaToi: { vaiTro: string; nguoiChuyen: string | null; yKienChiDao: string | null; viec: { id: string; so: string; trangThai: string } | null }[];
}

describe.skipIf(!hasDatabase)('M28-10: việc của tôi, người xử lý chính, lọc quá hạn (PostgreSQL)', () => {
  let t: TestApp;
  let clerk: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let helper: TestUser;
  let outsider: TestUser;
  let book: string;

  const register = async (body: Record<string, unknown> = {}) => {
    const res = await api(t.app, clerk).post(`/van-thu/so/${book}/vao-so`, { trichYeu: 'Công văn giả lập M28-10', noiGui: 'Ban quản lý giả lập', ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as EntryView;
  };
  const route = (user: TestUser, entryId: string, body: Record<string, unknown>) => api(t.app, user).post(`/van-thu/muc/${entryId}/chuyen-xu-ly`, body);
  const mine = async (user: TestUser) => {
    const res = await api(t.app, user).get('/van-thu/viec-cua-toi');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as MyItem[];
  };

  beforeAll(async () => {
    t = await createTestApp();
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    helper = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const projectId = (await api(t.app, admin).post('/du-an', { ma: uniq('DAVT10'), ten: 'Dự án văn thư giả lập M28-10' })).body.id as string;
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await t.prisma.user.update({ where: { id: engineer.id }, data: { fullName: 'Kỹ sư giả lập M28-10' } });
    await t.prisma.user.update({ where: { id: director.id }, data: { fullName: 'Giám đốc giả lập M28-10' } });
    book = (await api(t.app, clerk).post('/van-thu/so', { ma: uniq('DEN10'), ten: 'Sổ đến kiểm thử M28-10', chieu: 'DEN', phamVi: 'CONG_TY', mauSo: '{so}' })).body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M28-10 Việc của tôi: chờ cho ý kiến đến khi chuyển tiếp; xử lý chính, phối hợp đến khi việc M20 xong; để biết và người ngoài không có', async () => {
    const entry = await register({ hanXuLy: '2099-12-31' });
    expect((await route(clerk, entry.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }], yKienChiDao: 'Kính trình giám đốc cho ý kiến' })).status).toBe(201);

    const forDirector = (await mine(director)).filter((item) => item.muc.id === entry.id);
    expect(forDirector).toHaveLength(1);
    expect(forDirector[0]!.viecCuaToi).toEqual([expect.objectContaining({ vaiTro: 'CHO_Y_KIEN', viec: null, yKienChiDao: 'Kính trình giám đốc cho ý kiến' })]);
    expect(forDirector[0]!.han).toBe('2099-12-31');
    expect((await mine(engineer)).some((item) => item.muc.id === entry.id)).toBe(false);

    const assigned = await route(director, entry.id, {
      yKienChiDao: 'Giao kỹ sư xử lý, kế toán phối hợp.',
      nguoiNhan: [{ nguoiId: engineer.id, vaiTro: 'XU_LY_CHINH' }, { nguoiId: helper.id, vaiTro: 'PHOI_HOP' }, { nguoiId: clerk.id, vaiTro: 'DE_BIET' }],
    });
    expect(assigned.status, JSON.stringify(assigned.body)).toBe(201);
    // Giám đốc đã chuyển tiếp → hết chờ ý kiến.
    expect((await mine(director)).some((item) => item.muc.id === entry.id)).toBe(false);
    const forEngineer = (await mine(engineer)).find((item) => item.muc.id === entry.id)!;
    expect(forEngineer.viecCuaToi).toEqual([expect.objectContaining({ vaiTro: 'XU_LY_CHINH', nguoiChuyen: 'Giám đốc giả lập M28-10', yKienChiDao: 'Giao kỹ sư xử lý, kế toán phối hợp.' })]);
    expect(forEngineer.viecCuaToi[0]!.viec).toMatchObject({ trangThai: 'CHO_NHAN' });
    expect((await mine(helper)).find((item) => item.muc.id === entry.id)!.viecCuaToi[0]!.vaiTro).toBe('PHOI_HOP');
    // Để biết không phải việc chờ xử lý; người ngoài cuộc không thấy.
    expect((await mine(clerk)).some((item) => item.muc.id === entry.id)).toBe(false);
    expect((await mine(outsider)).some((item) => item.muc.id === entry.id)).toBe(false);

    // Việc phối hợp xong → hết trong danh sách của người phối hợp; xử lý chính vẫn còn.
    const helperTaskId = (await t.prisma.correspondenceRouting.findFirstOrThrow({ where: { correspondenceId: entry.id, role: 'PHOI_HOP' } })).workTaskId!;
    await t.prisma.workTask.update({ where: { id: helperTaskId }, data: { status: 'HOAN_THANH' } });
    expect((await mine(helper)).some((item) => item.muc.id === entry.id)).toBe(false);
    expect((await mine(engineer)).some((item) => item.muc.id === entry.id)).toBe(true);

    // Lãnh đạo lưu tham khảo một văn bản khác chưa giao → không còn trong danh sách chờ ý kiến.
    const other = await register();
    await route(clerk, other.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] });
    expect((await mine(director)).some((item) => item.muc.id === other.id)).toBe(true);
    expect((await api(t.app, director).post(`/van-thu/muc/${other.id}/luu-tham-khao`, {})).status).toBe(201);
    expect((await mine(director)).some((item) => item.muc.id === other.id)).toBe(false);
  });

  it('M28-10 bảng sổ: cột người xử lý chính; quaHan=true chỉ trả văn bản đến còn mở đã quá hạn', async () => {
    const late = await register({ ngayDen: '2026-01-02', hanXuLy: '2026-01-05', trichYeu: 'Văn bản giả lập quá hạn' });
    const onTime = await register({ hanXuLy: '2099-01-05', trichYeu: 'Văn bản giả lập còn hạn' });
    const lateDone = await register({ ngayDen: '2026-01-02', hanXuLy: '2026-01-05', trichYeu: 'Văn bản giả lập quá hạn đã hủy' });
    expect((await api(t.app, clerk).post(`/van-thu/muc/${lateDone.id}/huy`, { lyDo: 'Vào sổ nhầm (giả lập)' })).status).toBe(201);
    expect((await route(clerk, onTime.id, { nguoiNhan: [{ nguoiId: director.id, vaiTro: 'CHO_Y_KIEN' }] })).status).toBe(201);
    expect((await route(director, onTime.id, { nguoiNhan: [{ nguoiId: engineer.id, vaiTro: 'XU_LY_CHINH' }] })).status).toBe(201);

    const overdue = await api(t.app, clerk).get(`/van-thu/muc?soId=${book}&quaHan=true`);
    expect(overdue.status, JSON.stringify(overdue.body)).toBe(200);
    const ids = (overdue.body.muc as EntryView[]).map((row) => row.id);
    expect(ids).toContain(late.id);
    expect(ids).not.toContain(onTime.id);
    expect(ids).not.toContain(lateDone.id);

    const all = (await api(t.app, clerk).get(`/van-thu/muc?soId=${book}`)).body.muc as EntryView[];
    expect(all.find((row) => row.id === onTime.id)!.nguoiXuLyChinh).toBe('Kỹ sư giả lập M28-10');
    expect(all.find((row) => row.id === late.id)!.nguoiXuLyChinh).toBeNull();
  });
});

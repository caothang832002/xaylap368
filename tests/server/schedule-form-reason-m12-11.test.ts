// M12-11 (docs/58 mục A.3, A.4.3; kiểm thử A.7 số 5 phần sửa bằng form): đổi ngày kế hoạch bằng form — cách sửa ngày trên điện thoại,
// nơi không có Gantt. Bản tiến độ ĐANG_DUNG phải có lý do (cùng cấu hình `tienDo.keoTha.buocLyDoKhiDangDung` với kéo thả, mặc định
// bật); bản nháp không bắt buộc; chỉ đổi tên thì không cần lý do. Mỗi lần đổi ngày ghi một dòng `ScheduleTaskChange` kiểu SUA_FORM có
// cảnh báo lúc lưu, và phản hồi trả kèm cảnh báo để form báo lại. Không dời việc khác. Không có quy tắc pháp lý mới.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const iso = (date: Date) => date.toISOString().slice(0, 10);

describe.skipIf(!hasDatabase)('M12-11: đổi ngày kế hoạch bằng form có lý do (PostgreSQL)', () => {
  let t: TestApp;
  let chief: TestUser;
  let director: TestUser;
  let scheduleId: string;
  const ids = { A: '', B: '' };
  type Warning = { loai: string; noiDung: string; doiTuongId: string | null };

  const send = async (method: 'post' | 'put', user: TestUser, url: string, body: object, status: number) => {
    const res = await api(t.app, user)[method](url).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const history = async () => (await api(t.app, chief).get(`/tien-do/${scheduleId}/lich-su-chinh`).expect(200)).body as { kieu: string; lyDo: string | null; canhBao: Warning[]; tenCongViec: string }[];

  beforeAll(async () => {
    t = await createTestApp();
    const projectId = await createProject(t.prisma, 'Dự án giả lập M12-11');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    scheduleId = (await send('post', chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giả lập M12-11', hopDongId: null }, 201)).id;
    ids.A = (await send('post', chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Đào móng (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-07' }, 201)).id;
    ids.B = (await send('post', chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Đổ bê tông móng (giả lập)', batDau: '2026-11-09', ketThuc: '2026-11-14' }, 201)).id;
    await send('post', chief, `/tien-do/${scheduleId}/phu-thuoc`, { viecTruocId: ids.A, viecSauId: ids.B }, 201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M12-11 bài A.7 số 5 (sửa bằng form): bản nháp không cần lý do; bản đang dùng thiếu lý do bị từ chối; có lý do thì ghi SUA_FORM kèm cảnh báo và trả cảnh báo; chỉ đổi tên không cần lý do; việc sau không tự dời', async () => {
    // Bản nháp: đổi ngày không cần lý do, vẫn ghi lịch sử.
    const draft = await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Đào móng (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-06' }, 200);
    expect(draft.canhBaoDoiNgay).toEqual([]);
    expect((await history())[0]).toMatchObject({ kieu: 'SUA_FORM', lyDo: null });

    await send('post', director, `/tien-do/${scheduleId}/dat-dang-dung`, {}, 201);
    const count = (await history()).length;
    // Bản đang dùng: thiếu lý do (hoặc chỉ khoảng trắng) → 400, không đổi gì.
    await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Đào móng (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-11' }, 400);
    await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Đào móng (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-11', lyDo: '   ' }, 400);
    expect(iso((await t.prisma.scheduleTask.findUniqueOrThrow({ where: { id: ids.A } })).plannedEnd)).toBe('2026-11-06');
    expect(await history()).toHaveLength(count);

    // Có lý do: lưu, phản hồi có cảnh báo phụ thuộc với việc sau (FS), lịch sử ghi đủ.
    const saved = await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Đào móng (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-11', lyDo: 'Gặp đá ngầm (giả lập)' }, 200);
    expect(saved.canhBaoDoiNgay).toEqual([expect.objectContaining({ loai: 'PHU_THUOC', doiTuongId: ids.B })]);
    const [change] = await history();
    expect(change).toMatchObject({ kieu: 'SUA_FORM', lyDo: 'Gặp đá ngầm (giả lập)', tenCongViec: 'Đào móng (giả lập)' });
    expect(change.canhBao.map((w) => w.loai)).toEqual(['PHU_THUOC']);
    // Việc sau không tự dời.
    expect(iso((await t.prisma.scheduleTask.findUniqueOrThrow({ where: { id: ids.B } })).plannedStart)).toBe('2026-11-09');

    // Chỉ đổi tên (ngày giữ nguyên): không cần lý do, không thêm dòng lịch sử.
    await send('put', chief, `/cong-viec-tien-do/${ids.A}`, { ten: 'Đào móng và dọn mặt bằng (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-11' }, 200);
    expect(await history()).toHaveLength(count + 1);
  });
});

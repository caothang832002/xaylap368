// M12-7d (docs/48 mục 4.6 dòng cuối, mục 10): so tiến độ – chi phí theo hạng mục, % tiến độ và % chi phí ở tổng quan lãnh đạo.
// Chỉ hiện, không kết luận; không công thức mới (lấy đúng số của M12-3 và M12-6). Phần quyền theo bài bắt buộc 12: chỉ huy trưởng thấy
// % tiến độ nhưng % chi phí là null. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { progressByWbs } from '../../app/server/src/cost/progress-cost.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('M12-7d: % tiến độ theo hạng mục (hàm thuần)', () => {
  it('cộng công việc vào hạng mục và mọi hạng mục cha, bình quân theo thời lượng; bỏ việc tóm tắt; hạng mục không có việc thì null', () => {
    const wbs = [{ id: 'c', parentId: null }, { id: 't1', parentId: 'c' }, { id: 'm1', parentId: 'c' }, { id: 'd', parentId: null }, { id: 'vong', parentId: 'vong' }];
    const task = (loai: string, hangMucId: string | null, thoiLuongNgay: number, thucTe: number, keHoach: number) => ({ loai, hangMucId, thoiLuongNgay, tyLeThucTePhanVan: thucTe, tyLeKeHoachPhanVan: keHoach });
    const rows = progressByWbs([task('CONG_VIEC', 't1', 10, 4000, 10_000), task('CONG_VIEC', 'm1', 30, 2000, 5000), task('TOM_TAT', 'c', 40, 10_000, 10_000), task('CONG_VIEC', null, 5, 10_000, 10_000), task('MOC', 'vong', 0, 0, 10_000)], wbs);
    const of = (id: string) => rows.find((r) => r.hangMucId === id)!;
    expect(of('t1')).toEqual({ hangMucId: 't1', soCongViec: 1, tyLeThucTePhanVan: 4000, tyLeKeHoachPhanVan: 10_000 });
    // (4000×10 + 2000×30) ÷ 40 = 2500; (10000×10 + 5000×30) ÷ 40 = 6250.
    expect(of('c')).toEqual({ hangMucId: 'c', soCongViec: 2, tyLeThucTePhanVan: 2500, tyLeKeHoachPhanVan: 6250 });
    expect(of('d')).toEqual({ hangMucId: 'd', soCongViec: 0, tyLeThucTePhanVan: null, tyLeKeHoachPhanVan: null });
    expect(of('vong').soCongViec).toBe(1); // cây hỏng (tự làm cha của mình) không làm treo
  });
});

describe.skipIf(!hasDatabase)('M12-7d: so tiến độ – chi phí, tổng quan lãnh đạo (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let director: TestUser;
  let board: TestUser;
  let accountant: TestUser;
  let chief: TestUser;
  let wbsC: string;
  let wbsT1: string;
  let wbsM1: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (so tiến độ – chi phí)');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    wbsC = (await t.prisma.wbsNode.create({ data: { projectId, code: 'C', name: 'Cầu (giả lập)', kind: 'KHAC' } })).id;
    wbsT1 = (await t.prisma.wbsNode.create({ data: { projectId, parentId: wbsC, code: 'T1', name: 'Trụ T1 (giả lập)', kind: 'TRU' } })).id;
    wbsM1 = (await t.prisma.wbsNode.create({ data: { projectId, parentId: wbsC, code: 'M1', name: 'Mố M1 (giả lập)', kind: 'MO' } })).id;

    // Tiến độ: hai công việc đã qua hết thời gian kế hoạch (100% kế hoạch), % thực tế nhập tay 40% và 20%.
    const schedule = (await api(t.app, director).post(`/du-an/${projectId}/tien-do`).send({ ten: 'Tiến độ giả lập' }).expect(201)).body as { id: string };
    for (const [hangMucId, bp] of [[wbsT1, 4000], [wbsM1, 2000]] as const) {
      const task = (await api(t.app, director).post(`/tien-do/${schedule.id}/cong-viec`).send({ ten: `Việc ${bp} (giả lập)`, batDau: '2026-10-05', ketThuc: '2026-10-24', hangMucId, cachTinh: 'NHAP_TAY' }).expect(201)).body as { id?: string; congViec?: { id: string; ten: string }[] };
      const taskId = task.id ?? task.congViec!.find((c) => c.ten === `Việc ${bp} (giả lập)`)!.id;
      await api(t.app, director).post(`/cong-viec-tien-do/${taskId}/phan-tram-tay`).send({ tyLePhanVan: bp, ngay: '2026-10-25' }).expect(201);
    }
    await api(t.app, director).post(`/tien-do/${schedule.id}/dat-dang-dung`).expect(201);

    // Chi phí: dự toán đã duyệt 100.000.000 cho T1 – VL; ghi tay 25.000.000.
    const codes = (await api(t.app, director).get('/khoan-muc-chi-phi').expect(200)).body as { id: string; ma: string }[];
    const vl = codes.find((c) => c.ma === 'VL')!.id;
    const budget = (await api(t.app, director).post(`/du-an/${projectId}/chi-phi/du-toan`).send({ ngayHieuLuc: '2026-10-01' }).expect(201)).body as { id: string };
    await api(t.app, director).put(`/du-toan-chi-phi/${budget.id}/dong`).send({ dong: [{ hangMucId: wbsT1, khoanMucId: vl, soTien: '100000000' }] }).expect(200);
    await api(t.app, director).post(`/du-toan-chi-phi/${budget.id}/trinh-duyet`).expect(201);
    await api(t.app, board).post(`/du-toan-chi-phi/${budget.id}/duyet`).expect(201);
    await api(t.app, accountant).post(`/du-an/${projectId}/chi-phi/so`).send({ ngay: '2026-10-20', khoanMucId: vl, hangMucId: wbsT1, soTien: '25000000', chungTu: 'PC giả lập 01', moTa: 'Vật liệu trụ T1 (giả lập)' }).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  type Compare = { banTienDo: { ten: string } | null; toanDuAn: Record<string, number | null>; hangMuc: { hangMucId: string; ma: string; cap: number; soCongViec: number; tienDoThucTePhanVan: number | null; tienDoKeHoachPhanVan: number | null; chiPhiThucHienPhanVan: number | null }[] };

  it('so tiến độ – chi phí theo hạng mục: % tiến độ (bản đang dùng) cạnh % thực hiện chi phí, xếp theo cây hạng mục', async () => {
    const r = (await api(t.app, director).get(`/du-an/${projectId}/chi-phi/so-tien-do?ngay=2026-10-31`).expect(200)).body as Compare;
    expect(r.banTienDo?.ten).toBe('Tiến độ giả lập');
    expect(r.hangMuc.map((h) => [h.ma, h.cap])).toEqual([['C', 1], ['M1', 2], ['T1', 2]]);
    const of = (id: string) => r.hangMuc.find((h) => h.hangMucId === id)!;
    expect(of(wbsT1)).toMatchObject({ soCongViec: 1, tienDoThucTePhanVan: 4000, tienDoKeHoachPhanVan: 10_000, chiPhiThucHienPhanVan: 2500 });
    expect(of(wbsM1)).toMatchObject({ soCongViec: 1, tienDoThucTePhanVan: 2000, chiPhiThucHienPhanVan: null }); // có việc, chưa có chi phí
    expect(of(wbsC)).toMatchObject({ soCongViec: 2, tienDoThucTePhanVan: 3000, chiPhiThucHienPhanVan: 2500 }); // hai việc cùng thời lượng
    expect(r.toanDuAn).toMatchObject({ tienDoThucTePhanVan: 3000, tienDoKeHoachPhanVan: 10_000, chiPhiThucHienPhanVan: 2500 });
  });

  it('M12 bài 12 (phần so sánh): chỉ huy trưởng thấy % tiến độ nhưng % chi phí là null', async () => {
    const r = (await api(t.app, chief).get(`/du-an/${projectId}/chi-phi/so-tien-do?ngay=2026-10-31`).expect(200)).body as Compare;
    expect(r.hangMuc.find((h) => h.hangMucId === wbsT1)).toMatchObject({ tienDoThucTePhanVan: 4000, chiPhiThucHienPhanVan: null });
    expect(r.toanDuAn).toMatchObject({ tienDoThucTePhanVan: 3000, chiPhiThucHienPhanVan: null });
  });

  it('tổng quan lãnh đạo: thêm % tiến độ thực tế – kế hoạch và % thực hiện chi phí từng dự án; chỉ huy trưởng không thấy % chi phí', async () => {
    type Row = { duAnId: string; tienDoThucTePhanVan: number | null; tienDoKeHoachPhanVan: number | null; tienDoChenhLechPhanVan: number | null; chiPhiThucHienPhanVan: number | null; chiPhiMuc: string | null };
    const rowOf = async (user: TestUser) => ((await api(t.app, user).get('/tong-quan?ngay=2026-10-31').expect(200)).body as { duAn: Row[] }).duAn.find((r) => r.duAnId === projectId)!;
    expect(await rowOf(board)).toMatchObject({ tienDoThucTePhanVan: 3000, tienDoKeHoachPhanVan: 10_000, tienDoChenhLechPhanVan: -7000, chiPhiThucHienPhanVan: 2500, chiPhiMuc: null });
    expect(await rowOf(chief)).toMatchObject({ tienDoThucTePhanVan: 3000, chiPhiThucHienPhanVan: null, chiPhiMuc: null });
    // Trước ngày hiệu lực của dự toán: chưa có dự toán áp dụng → % chi phí null (không phải 0).
    const early = ((await api(t.app, board).get('/tong-quan?ngay=2026-09-30').expect(200)).body as { duAn: Row[] }).duAn.find((r) => r.duAnId === projectId)!;
    expect(early.chiPhiThucHienPhanVan).toBeNull();
  });
});

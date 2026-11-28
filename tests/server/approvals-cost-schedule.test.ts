// M14-2d (docs/51 mục M14.4 "Nối các phân hệ"; kiểm thử bắt buộc M14 số 4 — phần dự toán nội bộ, baseline tiến độ M12): duyệt dự toán nội bộ
// và baseline tiến độ đi qua bộ luồng duyệt chung. Bảng mặc định giữ đúng "ai duyệt được" theo quyền hiện có (bài kiểm thử cũ
// tests/server/cost.test.ts, tests/server/schedule.test.ts vẫn đạt); phiên duyệt truy vết được; ủy quyền dùng được ở trang gốc; trả lại,
// hủy, xóa nháp đi kèm phiên duyệt; chứng từ đã trình trước khi nối bộ chung vẫn duyệt được. Dữ liệu đều là giả lập.
//
// Không lập bảng hạn mức HIEU_LUC cho DU_TOAN_NOI_BO, BASELINE_TIEN_DO ở đây: bảng hạn mức là cấu hình toàn hệ thống mà các tệp kiểm thử
// chạy song song dùng chung.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS } from '../../app/server/src/approvals/approval-doc-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('M14-2d: bảng mặc định của dự toán nội bộ, baseline theo quyền duyệt hiện có', () => {
  it('bài 4: dự toán nội bộ — giám đốc dự án, ban giám đốc (và quản trị); baseline — giám đốc dự án (và quản trị); một cấp', () => {
    expect(DEFAULT_TIERS.DU_TOAN_NOI_BO).toHaveLength(1);
    expect(DEFAULT_TIERS.DU_TOAN_NOI_BO[0]!.cap[0]!.vaiTro).toEqual(expect.arrayContaining(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'QUAN_TRI']));
    expect(DEFAULT_TIERS.DU_TOAN_NOI_BO[0]!.cap[0]!.vaiTro).not.toContain('KE_TOAN');
    expect(DEFAULT_TIERS.BASELINE_TIEN_DO[0]!.cap[0]!.vaiTro).toEqual(expect.arrayContaining(['GIAM_DOC_DU_AN', 'QUAN_TRI']));
    expect(DEFAULT_TIERS.BASELINE_TIEN_DO[0]!.cap[0]!.vaiTro).not.toContain('CHI_HUY_TRUONG');
  });
});

describe.skipIf(!hasDatabase)('M14-2d: dự toán nội bộ và baseline tiến độ qua bộ luồng duyệt chung (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let board: TestUser;
  let treasurer: TestUser;
  let scheduleId: string;
  let codeVl: string;

  type Trace = { lan: number; trangThai: string; capDangCho: number | null; bangHanMuc: { macDinh: boolean }; nguoiTrinh: { id: string }; cap: { buoc: { quyetDinh: string; nguoi: { id: string }; thayCho: { id: string } | null; yKien: string | null }[] }[] };
  const call = async (method: 'post' | 'put' | 'get' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body: object = {}, status = 201) => call('post', user, url, body, status);
  const trace = async (loai: string, id: string) => ((await call('get', board, `/luong-duyet?loai=${loai}&chungTuId=${id}`, undefined, 200)).lanTrinh as Trace[]).sort((a, b) => a.lan - b.lan); // API trả lần mới nhất trước
  let day = 1;
  const draftBudget = async () => {
    // Mỗi phiên bản ngày hiệu lực sau phiên bản trước để không vướng kiểm tra ngày khi duyệt.
    const created = await post(editor, `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: `2026-11-${String(day++).padStart(2, '0')}`, lyDo: 'Điều chỉnh (giả lập)' });
    await call('put', editor, `/du-toan-chi-phi/${created.id}/dong`, { dong: [{ khoanMucId: codeVl, soTien: '100000000' }] }, 200);
    return created.id as string;
  };
  const capture = async (user: TestUser) => (await post(user, `/tien-do/${scheduleId}/baseline`, { lyDo: 'Chụp lại (giả lập)' })).id as string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (luồng duyệt dự toán, baseline)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    treasurer = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    codeVl = ((await call('get', editor, '/khoan-muc-chi-phi', undefined, 200)) as { id: string; ma: string }[]).find((c) => c.ma === 'VL')!.id;
    scheduleId = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giả lập (luồng duyệt)' })).id;
    await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Đổ bê tông mố (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-10' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 4: dự toán nội bộ — trình mở phiên duyệt; trả lại là quyết định của cấp đang chờ; trình lại là lần trình mới; hủy thì hủy phiên đang dở', async () => {
    const budget = await draftBudget();
    await post(editor, `/du-toan-chi-phi/${budget}/trinh-duyet`);
    const [first] = await trace('DU_TOAN_NOI_BO', budget);
    expect(first).toMatchObject({ lan: 1, trangThai: 'DANG_DUYET', capDangCho: 1, bangHanMuc: { macDinh: true }, nguoiTrinh: { id: editor.id } });
    expect(await post(director, `/du-toan-chi-phi/${budget}/tra-lai`, { lyDo: 'Bổ sung chi phí máy (giả lập)' })).toMatchObject({ trangThai: 'NHAP' });
    expect((await trace('DU_TOAN_NOI_BO', budget))[0]!.cap[0]!.buoc[0]).toMatchObject({ quyetDinh: 'TRA_LAI', nguoi: { id: director.id }, yKien: 'Bổ sung chi phí máy (giả lập)' });
    await post(editor, `/du-toan-chi-phi/${budget}/trinh-duyet`);
    expect(await post(board, `/du-toan-chi-phi/${budget}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' }); // ban giám đốc có quyền duyệt dự toán
    expect((await trace('DU_TOAN_NOI_BO', budget)).map((r) => [r.lan, r.trangThai])).toEqual([[1, 'TRA_LAI'], [2, 'DA_DUYET']]);

    const dropped = await draftBudget();
    await post(editor, `/du-toan-chi-phi/${dropped}/trinh-duyet`);
    expect(await post(editor, `/du-toan-chi-phi/${dropped}/huy`, { lyDo: 'Lập nhầm (giả lập)' })).toMatchObject({ trangThai: 'HUY' });
    expect((await trace('DU_TOAN_NOI_BO', dropped))[0]!.trangThai).toBe('HUY');
  });

  it('bài 4: dự toán nội bộ — ủy quyền dùng được ở trang dự toán (ghi "duyệt thay cho"); phiên bản trình trước khi nối bộ chung vẫn duyệt được', async () => {
    const budget = await draftBudget();
    await post(editor, `/du-toan-chi-phi/${budget}/trinh-duyet`);
    await post(treasurer, `/du-toan-chi-phi/${budget}/duyet`, {}, 403); // kế toán trưởng không có quyền duyệt dự toán (quyền thao tác của phân hệ vẫn kiểm trước)
    // Người được ủy quyền phải có quyền thao tác của phân hệ: ủy quyền cho ban giám đốc khác (không phải người trình).
    const board2 = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    await post(director, '/uy-quyen', { nguoiDuocUyQuyenId: board2.id, loaiChungTu: ['DU_TOAN_NOI_BO'], duAnIds: [projectId], tuLuc: start, denLuc: end, lyDo: 'Đi công tác (giả lập)' });
    expect(await post(board2, `/du-toan-chi-phi/${budget}/duyet`, { thayCho: director.id })).toMatchObject({ trangThai: 'DA_DUYET' });
    expect((await trace('DU_TOAN_NOI_BO', budget))[0]!.cap[0]!.buoc[0]).toMatchObject({ nguoi: { id: board2.id }, thayCho: { id: director.id } });

    // Trình trước khi nối bộ chung: phiên bản đang chờ duyệt mà chưa có phiên duyệt.
    const legacy = await draftBudget();
    await t.prisma.costBudget.update({ where: { id: legacy }, data: { status: 'CHO_DUYET', submittedById: editor.id, submittedAt: new Date(Date.now() - 3_600_000) } });
    await post(editor, `/du-toan-chi-phi/${legacy}/duyet`, {}, 403); // phòng hợp đồng không có quyền duyệt
    expect(await post(director, `/du-toan-chi-phi/${legacy}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
    expect((await trace('DU_TOAN_NOI_BO', legacy))[0]).toMatchObject({ trangThai: 'DA_DUYET', nguoiTrinh: { id: editor.id } });
  });

  it('bài 4: baseline — người chụp là người trình (phiên dựng ở lần duyệt đầu); người chụp không tự duyệt; xóa nháp thì hủy phiên đang dở', async () => {
    const base = await capture(director);
    await post(director, `/baseline-tien-do/${base}/duyet`, {}, 403); // người chụp có quyền duyệt vẫn không tự duyệt (IAM-02)
    await post(chief, `/baseline-tien-do/${base}/duyet`, {}, 403); // chỉ huy trưởng không có quyền duyệt baseline
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'BASELINE_TIEN_DO', docId: base } })).toBe(0); // lỗi thì không để lại phiên
    const director2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    expect(await post(director2, `/baseline-tien-do/${base}/duyet`)).toMatchObject({ trangThai: 'DA_DUYET' });
    expect((await trace('BASELINE_TIEN_DO', base))[0]).toMatchObject({ trangThai: 'DA_DUYET', nguoiTrinh: { id: director.id }, cap: [{ buoc: [{ nguoi: { id: director2.id } }] }] });

    // Xóa baseline nháp có phiên đang dở (dựng sẵn như khi bảng hạn mức có nhiều cấp và mới xong cấp 1): phiên bị hủy.
    const draft = await capture(chief);
    const req = await t.prisma.approvalRequest.create({ data: { docType: 'BASELINE_TIEN_DO', docId: draft, round: 1, projectId, title: 'Baseline giả lập', values: {}, policyVersion: 0, tierSeq: 1, levels: [{ cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 }, { cap: 2, vaiTro: ['BAN_GIAM_DOC'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 }], currentLevel: 2, levelStartedAt: new Date(), creatorId: chief.id, submittedById: chief.id, submittedDate: new Date('2026-11-28T00:00:00.000Z') } });
    await call('delete', chief, `/baseline-tien-do/${draft}`, undefined, 200);
    expect((await t.prisma.approvalRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe('HUY');
  });
});

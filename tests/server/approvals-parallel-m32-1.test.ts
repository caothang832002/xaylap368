// M32-1 (docs/67 mục 3.1, 4.1; kiểm thử bắt buộc M32 số 1–6; IAM-02, IAM-03): duyệt song song — cấp có nhiều nhánh, mọi nhánh duyệt mới đi
// tiếp, một nhánh trả lại thì cả phiên trả về, việc kiểm bắt buộc, tách nhiệm vụ giữa các nhánh, nhắc theo nhánh, kiểm bảng và xem trước.
// Bài số 6 (tương thích): toàn bộ kiểm thử cũ về duyệt (M14, M4, M9-3, M9-4, M11, M12, M20) chạy cùng bộ kiểm thử, không sửa.
// Bảng hạn mức thật chỉ đặt cho loại "Lệnh sửa chữa máy" (chưa phân hệ nào dùng) để không ảnh hưởng các tệp kiểm thử chạy song song.
// Dữ liệu đều là giả lập.
import { HttpException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  branchDone,
  checklistProblem,
  excludedApprovers,
  levelDone,
  policyProblems,
  remainingApprovers,
  sodProblem,
  type BranchSpec,
  type LevelSpec,
  type StepLite,
} from '../../app/server/src/approvals/approval-calc.js';
import { decideApproval, submitApproval } from '../../app/server/src/approvals/approval-service.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const branch = (ma: string, vaiTro: BranchSpec['vaiTro'], extra: Partial<BranchSpec> = {}): BranchSpec => ({ ma, ten: `Nhánh ${ma}`, vaiTro, phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, viecKiem: [], ...extra });
const parallel = (cap: number, nhanh: BranchSpec[]): LevelSpec => ({ cap, vaiTro: [], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, nhanh });
const step = (level: number, userId: string, branchCode: string | null, decision: 'DUYET' | 'TRA_LAI' = 'DUYET', onBehalfOfId: string | null = null): StepLite => ({ level, decision, userId, onBehalfOfId, branchCode });

describe('M32-1: hàm thuần duyệt song song', () => {
  const roles = [
    { userId: 'lap', role: 'GIAM_DOC_DU_AN' as const, projectId: 'P' },
    { userId: 'a1', role: 'GIAM_DOC_DU_AN' as const, projectId: 'P' },
    { userId: 'b1', role: 'KE_TOAN_TRUONG' as const, projectId: 'P' },
    { userId: 'b2', role: 'KE_TOAN_TRUONG' as const, projectId: 'P' },
    { userId: 'ab', role: 'GIAM_DOC_DU_AN' as const, projectId: 'P' },
    { userId: 'ab', role: 'KE_TOAN_TRUONG' as const, projectId: 'P' },
  ];
  const level = parallel(2, [branch('A', ['GIAM_DOC_DU_AN']), branch('B', ['KE_TOAN_TRUONG'], { cach: 'TAT_CA' })]);
  const excluded = excludedApprovers({ creatorId: 'lap', submittedById: 'lap' });

  it('bài 1: cấp song song xong khi mọi nhánh xong, theo bất kỳ thứ tự nào; nhánh TAT_CA cần đủ người', () => {
    expect(levelDone(level, 'P', roles, [step(2, 'a1', 'A')], excluded)).toBe(false);
    expect(branchDone(level, level.nhanh![0]!, 'P', roles, [step(2, 'a1', 'A')], excluded)).toBe(true);
    // Nhánh B cách TAT_CA: b1, b2, ab (ab chưa duyệt nhánh nào) đều phải duyệt.
    expect(levelDone(level, 'P', roles, [step(2, 'a1', 'A'), step(2, 'b1', 'B'), step(2, 'b2', 'B')], excluded)).toBe(false);
    expect(levelDone(level, 'P', roles, [step(2, 'b1', 'B'), step(2, 'b2', 'B'), step(2, 'ab', 'B'), step(2, 'a1', 'A')], excluded)).toBe(true);
    // Người đã duyệt nhánh A không còn bị đòi ở nhánh B (một người không duyệt hai nhánh).
    expect(remainingApprovers(level, 'P', roles, [step(2, 'ab', 'A'), step(2, 'b1', 'B')], excluded).sort()).toEqual(['b2']);
    expect(levelDone(level, 'P', roles, [step(2, 'ab', 'A'), step(2, 'b1', 'B'), step(2, 'b2', 'B')], excluded)).toBe(true);
    // Bước của cấp thường cũ (không có branchCode) vẫn tính như trước.
    const normal: LevelSpec = { cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 };
    expect(levelDone(normal, 'P', roles, [{ level: 1, decision: 'DUYET', userId: 'a1', onBehalfOfId: null }], excluded)).toBe(true);
  });

  it('bài 3: việc kiểm — thiếu mục bắt buộc, "Không đạt" thì không duyệt được; không bắt buộc để trống được; trả lại không cần đủ', () => {
    const b = branch('PTC', ['KE_TOAN_TRUONG'], { viecKiem: [{ ma: 'CONG_NO', noiDung: 'Công nợ nhà cung cấp', batBuoc: true }, { ma: 'HOA_DON', noiDung: 'Hóa đơn', batBuoc: true }, { ma: 'GHI_CHU', noiDung: 'Ghi chú khác', batBuoc: false }] });
    expect(checklistProblem(b, [{ ma: 'CONG_NO', ketQua: 'DAT' }], 'DUYET')).toContain('Hóa đơn');
    expect(checklistProblem(b, [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_DAT' }], 'DUYET')).toContain('chỉ trả lại được');
    expect(checklistProblem(b, [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_DAT' }], 'TRA_LAI')).toBeNull();
    expect(checklistProblem(b, [], 'TRA_LAI')).toBeNull();
    expect(checklistProblem(b, [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_AP_DUNG' }], 'DUYET')).toContain('kèm ghi chú');
    expect(checklistProblem(b, [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_AP_DUNG', ghiChu: 'Chưa đến kỳ xuất hóa đơn' }], 'DUYET')).toBeNull();
    expect(checklistProblem(b, [{ ma: 'LA', ketQua: 'DAT' }], 'DUYET')).toContain('không thuộc nhánh');
  });

  it('bài 4: tách nhiệm vụ theo nhánh — người lập, người đã duyệt nhánh khác, người đã duyệt cấp khác; duyệt thay tính như người ủy quyền', () => {
    expect(sodProblem({ actor: 'lap', principal: 'lap', level, steps: [], excluded, branch: 'A' })).toContain('IAM-02');
    expect(sodProblem({ actor: 'ab', principal: 'ab', level, steps: [step(2, 'ab', 'A')], excluded, branch: 'B' })).toContain('hai nhánh');
    expect(sodProblem({ actor: 'b1', principal: 'b1', level, steps: [step(1, 'b1', null)], excluded, branch: 'B' })).toContain('hai cấp');
    // x duyệt nhánh A thay cho ab → ab không duyệt nhánh B được nữa; x cũng không.
    const viaDelegate = [step(2, 'x', 'A', 'DUYET', 'ab')];
    expect(sodProblem({ actor: 'ab', principal: 'ab', level, steps: viaDelegate, excluded, branch: 'B' })).toContain('hai nhánh');
    expect(sodProblem({ actor: 'x', principal: 'b1', level, steps: viaDelegate, excluded, branch: 'B' })).toContain('hai nhánh');
    expect(sodProblem({ actor: 'b1', principal: 'b1', level, steps: viaDelegate, excluded, branch: 'B' })).toBeNull();
  });

  it('bài kiểm bảng: cấp song song cần ≥ 2 nhánh, mỗi nhánh có vai trò, mã không trùng, việc kiểm ≤ 20 mục', () => {
    const tier = (cap: LevelSpec) => [{ bac: 1, dieuKien: [], cap: [cap] }];
    expect(policyProblems(tier(parallel(1, [branch('A', ['GIAM_DOC_DU_AN'])])))).toContain('Bậc 1, cấp 1: cấp song song cần ít nhất 2 nhánh.');
    expect(policyProblems(tier(parallel(1, [branch('A', ['GIAM_DOC_DU_AN']), branch('A', ['KE_TOAN_TRUONG'])])))).toContain('Bậc 1, cấp 1: mã nhánh "A" bị trùng.');
    expect(policyProblems(tier(parallel(1, [branch('A', ['GIAM_DOC_DU_AN']), branch('B', [])])))).toContain('Bậc 1, cấp 1, nhánh B: phải chọn ít nhất một vai trò.');
    const many = Array.from({ length: 21 }, (_, i) => ({ ma: `M${i}`, noiDung: `Mục ${i}`, batBuoc: false }));
    expect(policyProblems(tier(parallel(1, [branch('A', ['GIAM_DOC_DU_AN'], { viecKiem: many }), branch('B', ['KE_TOAN_TRUONG'])])))).toContain('Bậc 1, cấp 1, nhánh A: tối đa 20 mục việc kiểm.');
    expect(policyProblems(tier({ ...parallel(1, [branch('A', ['GIAM_DOC_DU_AN']), branch('B', ['KE_TOAN_TRUONG'])]), vaiTro: ['BAN_GIAM_DOC'] }))).toContain('Bậc 1, cấp 1: cấp song song thì vai trò đặt ở từng nhánh, không đặt ở cấp.');
    expect(policyProblems(tier(parallel(1, [branch('A', ['GIAM_DOC_DU_AN']), branch('B', ['KE_TOAN_TRUONG'])])))).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M32-1: duyệt song song qua bộ luồng duyệt chung (PostgreSQL)', () => {
  const DOC = 'LENH_SUA_CHUA_MAY' as const;
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let board: TestUser;
  let creator: TestUser; // người lập; có cả vai trò nhánh A
  let chief: TestUser; // cấp 1
  let chiefA: TestUser; // cấp 1 và nhánh A
  let dirA: TestUser;
  let dirA2: TestUser;
  let accB: TestUser;
  let both: TestUser; // vai trò cả nhánh A và nhánh B
  let delegate: TestUser; // người được accB ủy quyền
  let policyId: string | null = null;

  const ctx = (u: TestUser): UserContext => ({ userId: u.id, username: 'gia-lap', fullName: 'Người dùng giả lập', roles: [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }], grants: [] });
  const call = async (method: 'post' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const submit = async (docId = uniq('LSC')) => (await submitApproval(t.prisma, t.prisma, ctx(creator), { docType: DOC, docId, info: { projectId, contractId: null, amount: 12_000_000n, days: null, creatorId: creator.id, title: 'Lệnh sửa chữa máy giả lập' } })).phien;
  const decide = (u: TestUser, requestId: string, decision: 'DUYET' | 'TRA_LAI' = 'DUYET', extra: Record<string, unknown> = {}) => decideApproval(t.prisma, t.prisma, ctx(u), { requestId, decision, comment: decision === 'TRA_LAI' ? 'Thiếu hồ sơ (giả lập)' : null, ...extra });
  const fails = async (p: Promise<unknown>, status: number, text: string | RegExp) => {
    const err = await p.then(() => null, (e: unknown) => e);
    expect(err, 'phải báo lỗi').toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(status);
    expect((err as HttpException).message).toMatch(text);
  };
  const okChecklist = [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'DAT' }];
  const trace = async (u: TestUser, docId: string) => (await call('get', u, `/luong-duyet?loai=${DOC}&chungTuId=${docId}`, undefined, 200)).lanTrinh;
  const reminders = async (u: TestUser) => (await call('get', u, `/nhac-han?loai=CHO_DUYET&duAnId=${projectId}`, undefined, 200)).muc as { id: string; khoa: string; moTa: string }[];

  const BRANCHES = [
    { ma: 'A', ten: 'Giám đốc dự án', vaiTro: ['GIAM_DOC_DU_AN'] },
    {
      ma: 'B',
      ten: 'Phòng tài chính',
      vaiTro: ['KE_TOAN_TRUONG'],
      soGioNhac: 8,
      viecKiem: [
        { ma: 'CONG_NO', noiDung: 'Công nợ nhà cung cấp', batBuoc: true, lienKet: 'CONG_NO_NCC' },
        { ma: 'HOA_DON', noiDung: 'Hóa đơn', batBuoc: true, lienKet: 'MA_LA' },
        { ma: 'KHAC', noiDung: 'Ghi chú khác', batBuoc: false },
      ],
    },
  ];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (duyệt song song)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    creator = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    chiefA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    dirA = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    dirA2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accB = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    both = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }, { role: 'KE_TOAN_TRUONG', projectId }]);
    delegate = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
  });

  afterAll(async () => {
    if (policyId) await call('post', board, `/han-muc/${policyId}/het-hieu-luc`, { lyDo: 'Kết thúc bài kiểm thử' }, 201);
    await t?.close();
  });

  it('bài kiểm bảng và xem trước: lưu cấp song song, mã liên kết lạ bị bỏ, cấp song song sai thì 400; xem trước hiện nhánh, người duyệt được từng nhánh', async () => {
    const tierWith = (cap: object) => [{ dieuKien: [], cap: [{ vaiTro: ['CHI_HUY_TRUONG'] }, cap, { vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' }] }];
    const body = (cap: object) => ({ loai: DOC, hieuLucTu: new Date().toISOString().slice(0, 10), soQuyetDinh: 'QĐ giả lập M32-1', bac: tierWith(cap) });
    await call('post', admin, '/han-muc', body({ nhanh: [BRANCHES[0]] }), 400);
    await call('post', admin, '/han-muc', body({ vaiTro: ['BAN_GIAM_DOC'], nhanh: BRANCHES }), 400);
    await call('post', admin, '/han-muc', body({ nhanh: [BRANCHES[0], { ...BRANCHES[1], ma: 'A' }] }), 400);
    await call('post', admin, '/han-muc', body({ nhanh: [BRANCHES[0], { ...BRANCHES[1], ma: 'phong tc' }] }), 400);
    const draft = await call('post', admin, '/han-muc', body({ nhanh: BRANCHES }), 201);
    const level2 = draft.bac[0].cap[1];
    expect(level2.vaiTro).toEqual([]);
    expect(level2.nhanh.map((b: { ma: string }) => b.ma)).toEqual(['A', 'B']);
    expect(level2.nhanh[1].viecKiem).toEqual([
      { ma: 'CONG_NO', noiDung: 'Công nợ nhà cung cấp', batBuoc: true, lienKet: 'CONG_NO_NCC' },
      { ma: 'HOA_DON', noiDung: 'Hóa đơn', batBuoc: true },
      { ma: 'KHAC', noiDung: 'Ghi chú khác', batBuoc: false },
    ]);
    // Xem trước bảng nháp: nhánh và người duyệt được từng nhánh; nhánh không ai duyệt được thì cảnh báo.
    const preview = await call('post', admin, '/han-muc/xem-truoc', { loai: DOC, soTien: '12000000', duAnId: projectId, bangHanMucId: draft.id }, 201);
    const pv = preview.cap[1];
    expect(pv.nhanh[0].nguoiDuyetDuoc.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([dirA.id, dirA2.id, both.id, chiefA.id]));
    // Cơ sở dữ liệu kiểm thử dùng chung với các tệp khác: có thể có kế toán trưởng toàn công ty, nên chỉ kiểm
    // người của dự án này có mặt, và người không có vai trò nhánh B thì không có mặt.
    const branchB = pv.nhanh[1].nguoiDuyetDuoc.map((p: { id: string }) => p.id);
    expect(branchB).toEqual(expect.arrayContaining([accB.id, both.id]));
    for (const u of [dirA, dirA2, chief, chiefA, creator]) expect(branchB).not.toContain(u.id);
    expect(pv.nhanh[1].canhBao).toBeNull();
    // Vai trò tài khoản ngoài luôn gán theo một dự án (không có người giữ toàn công ty), dự án này không ai giữ.
    const lonely = await call('post', admin, '/han-muc', body({ nhanh: [BRANCHES[0], { ma: 'C', ten: 'Nhánh không ai giữ', vaiTro: ['TU_VAN_GIAM_SAT'] }] }), 201);
    const pv2 = await call('post', admin, '/han-muc/xem-truoc', { loai: DOC, soTien: '1', duAnId: projectId, bangHanMucId: lonely.id }, 201);
    expect(pv2.cap[1].nhanh[1].canhBao).toContain('Nhánh không ai giữ');
    // Bảng có hiệu lực (bảng đúng là bảng tạo sau cùng của cùng ngày nên tạo lại bảng đúng rồi mới trình).
    const good = await call('post', admin, '/han-muc', body({ nhanh: BRANCHES }), 201);
    await call('post', admin, `/han-muc/${good.id}/trinh`, {}, 201);
    policyId = (await call('post', board, `/han-muc/${good.id}/duyet`, {}, 201)).id;
  });

  it('bài 1: nhánh A duyệt thì vẫn chờ cấp 2, nhánh B duyệt thì sang cấp 3; thứ tự B rồi A cho cùng kết quả; truy vết hiện cột nhánh', async () => {
    const r = await submit();
    expect(r.policyId).toBe(policyId);
    await decide(chief, r.id);
    expect((await decide(dirA, r.id)).currentLevel).toBe(2);
    await fails(decide(dirA2, r.id), 403, /đã duyệt xong/);
    const after = await decide(accB, r.id, 'DUYET', { checklist: okChecklist });
    expect(after).toMatchObject({ status: 'DANG_DUYET', currentLevel: 3 });

    const r2 = await submit();
    await decide(chief, r2.id);
    await decide(accB, r2.id, 'DUYET', { checklist: okChecklist });
    expect((await t.prisma.approvalRequest.findUniqueOrThrow({ where: { id: r2.id } })).currentLevel).toBe(2);
    expect((await decide(dirA, r2.id)).currentLevel).toBe(3);
    expect((await decide(board, r2.id)).status).toBe('DA_DUYET');

    const [view] = await trace(dirA, r.docId);
    const cap2 = view.cap[1];
    expect(cap2.songSong).toBe(true);
    expect(cap2.nhanh.map((b: { ma: string; trangThai: string }) => [b.ma, b.trangThai])).toEqual([['A', 'DA_DUYET'], ['B', 'DA_DUYET']]);
    expect(cap2.nhanh[1].buoc[0]).toMatchObject({ quyetDinh: 'DUYET', nguoi: { id: accB.id }, nhanh: 'B', ketQuaKiem: [{ ma: 'CONG_NO', ketQua: 'DAT', ghiChu: null }, { ma: 'HOA_DON', ketQua: 'DAT', ghiChu: null }] });
    expect(view.cap[0].songSong).toBe(false);
    expect(view.cap[2].dangCho.nguoiDuyet.map((p: { id: string }) => p.id)).toContain(board.id);
  });

  it('bài 2: A duyệt, B trả lại → cả phiên trả lại, nhánh khác không quyết định được; trình lại là lần mới, làm lại từ cấp 1 và cấp 2 cần cả A, B', async () => {
    const docId = uniq('LSC');
    const r = await submit(docId);
    await decide(chief, r.id);
    await decide(dirA, r.id);
    await fails(decide(accB, r.id, 'TRA_LAI', { comment: '  ' }), 400, /ý kiến/);
    const back = await decide(accB, r.id, 'TRA_LAI');
    expect(back).toMatchObject({ status: 'TRA_LAI', currentLevel: null });
    await fails(decide(both, r.id, 'DUYET', { branch: 'B', checklist: okChecklist }), 409, /bị trả lại ở nhánh Phòng tài chính/);
    // Bước đã duyệt của nhánh A giữ trong lịch sử.
    const [first] = await trace(dirA, docId);
    expect(first.cap[1].nhanh.map((b: { trangThai: string }) => b.trangThai)).toEqual(['DA_DUYET', 'TRA_LAI']);

    const again = await submit(docId);
    expect(again).toMatchObject({ round: 2, currentLevel: 1 });
    await decide(chief, again.id);
    await decide(dirA, again.id);
    expect((await t.prisma.approvalRequest.findUniqueOrThrow({ where: { id: again.id } })).currentLevel).toBe(2);
    expect((await decide(accB, again.id, 'DUYET', { checklist: okChecklist })).currentLevel).toBe(3);
  });

  it('bài 3: việc kiểm qua bộ duyệt — thiếu mục bắt buộc 400; "Không đạt" chỉ trả lại được; kết quả lưu đúng; mục không bắt buộc để trống được', async () => {
    const r = await submit();
    await decide(chief, r.id);
    await fails(decide(accB, r.id), 400, /Chưa ghi kết quả việc kiểm bắt buộc/);
    await fails(decide(accB, r.id, 'DUYET', { checklist: [{ ma: 'CONG_NO', ketQua: 'DAT' }] }), 400, /Hóa đơn/);
    await fails(decide(accB, r.id, 'DUYET', { checklist: [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_DAT' }] }), 400, /chỉ trả lại được/);
    await fails(decide(dirA, r.id, 'DUYET', { branch: 'Z' }), 400, /không có nhánh/);
    // Mục không bắt buộc để trống, "Không áp dụng" kèm ghi chú: duyệt được.
    await decide(accB, r.id, 'DUYET', { checklist: [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_AP_DUNG', ghiChu: 'Chưa đến kỳ hóa đơn (giả lập)' }] });
    const saved = await t.prisma.approvalStep.findFirstOrThrow({ where: { requestId: r.id, branchCode: 'B' } });
    expect(saved.checklistResult).toEqual([{ ma: 'CONG_NO', ketQua: 'DAT', ghiChu: null }, { ma: 'HOA_DON', ketQua: 'KHONG_AP_DUNG', ghiChu: 'Chưa đến kỳ hóa đơn (giả lập)' }]);

    const r2 = await submit();
    await decide(chief, r2.id);
    const back = await decide(accB, r2.id, 'TRA_LAI', { checklist: [{ ma: 'CONG_NO', ketQua: 'DAT' }, { ma: 'HOA_DON', ketQua: 'KHONG_DAT' }] });
    expect(back.status).toBe('TRA_LAI');
    expect((await t.prisma.approvalStep.findFirstOrThrow({ where: { requestId: r2.id, branchCode: 'B' } })).checklistResult).toEqual([{ ma: 'CONG_NO', ketQua: 'DAT', ghiChu: null }, { ma: 'HOA_DON', ketQua: 'KHONG_DAT', ghiChu: null }]);
    // Cấp thường không nhận nhánh, việc kiểm.
    const r3 = await submit();
    await fails(decide(chief, r3.id, 'DUYET', { branch: 'A' }), 400, /không phải cấp song song/);
    await fails(decide(chief, r3.id, 'DUYET', { checklist: okChecklist }), 400, /không có việc kiểm/);
  });

  it('bài 4: tách nhiệm vụ nhánh — người lập có vai trò nhánh A, người thuộc hai nhánh, người đã duyệt cấp 1, duyệt thay theo ủy quyền', async () => {
    const r = await submit();
    await decide(chiefA, r.id);
    await fails(decide(creator, r.id), 403, /IAM-02/);
    await fails(decide(chiefA, r.id), 403, /hai cấp/);
    // Người thuộc cả A và B: phải chọn nhánh; duyệt A rồi không duyệt B được.
    await fails(decide(both, r.id), 400, /hãy chọn nhánh/);
    expect((await decide(both, r.id, 'DUYET', { branch: 'A' })).currentLevel).toBe(2);
    await fails(decide(both, r.id, 'DUYET', { branch: 'B', checklist: okChecklist }), 403, /hai nhánh/);

    // Ủy quyền: delegate duyệt nhánh B thay accB; ghi thay cho và mã nhánh.
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    await call('post', accB, '/uy-quyen', { nguoiDuocUyQuyenId: delegate.id, loaiChungTu: [DOC], duAnIds: [projectId], tuLuc: start, denLuc: end, lyDo: 'Đi công tác (giả lập)' }, 201);
    const inbox = await call('get', delegate, `/cho-toi-duyet?loai=${DOC}`, undefined, 200);
    expect(inbox.muc.find((m: { id: string }) => m.id === r.id)).toMatchObject({ cuaToi: false, thayCho: [{ id: accB.id }], songSong: true, conNhanh: 1, tongNhanh: 2, nhanh: [{ ma: 'B' }] });
    expect((await decide(delegate, r.id, 'DUYET', { checklist: okChecklist })).currentLevel).toBe(3);
    const stepB = await t.prisma.approvalStep.findFirstOrThrow({ where: { requestId: r.id, branchCode: 'B' } });
    expect(stepB).toMatchObject({ userId: delegate.id, onBehalfOfId: accB.id });
    // accB (người ủy quyền) đã được tính là duyệt nhánh B → không duyệt cấp 3 dù có thêm vai trò (tính như chính người ủy quyền).
    await t.prisma.roleAssignment.create({ data: { userId: accB.id, role: 'BAN_GIAM_DOC', projectId: null } });
    await fails(decide(accB, r.id), 403, /hai cấp/);
    await t.prisma.roleAssignment.deleteMany({ where: { userId: accB.id, role: 'BAN_GIAM_DOC' } });
  });

  it('bài 5: nhắc theo nhánh — quá giờ chỉ người của nhánh chưa xong nhận CHO_DUYET, khóa theo nhánh, không nhắc trùng, không tự duyệt', async () => {
    const r = await submit();
    await decide(chief, r.id);
    // Cấp song song bắt đầu chờ từ 10 giờ trước: nhánh B (8 giờ) quá hạn, nhánh A (24 giờ) chưa.
    await t.prisma.approvalRequest.update({ where: { id: r.id }, data: { levelStartedAt: new Date(Date.now() - 10 * 3_600_000) } });
    const mine = (await reminders(accB)).filter((m) => m.id === r.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ khoa: `CHO_DUYET:${r.id}:cap-2:nhanh-B:QUA_HAN` });
    expect(mine[0]!.moTa).toContain('cấp 2/3 — nhánh Phòng tài chính');
    expect((await reminders(dirA)).some((m) => m.id === r.id)).toBe(false);
    // Quá 24 giờ: nhánh A cũng nhắc; A duyệt xong thì thôi nhắc A, B vẫn nhắc cùng khóa.
    await t.prisma.approvalRequest.update({ where: { id: r.id }, data: { levelStartedAt: new Date(Date.now() - 30 * 3_600_000) } });
    expect((await reminders(dirA)).find((m) => m.id === r.id)!.khoa).toBe(`CHO_DUYET:${r.id}:cap-2:nhanh-A:QUA_HAN`);
    await decide(dirA, r.id);
    expect((await reminders(dirA2)).some((m) => m.id === r.id)).toBe(false);
    expect((await reminders(accB)).find((m) => m.id === r.id)!.khoa).toBe(mine[0]!.khoa);
    // Không nhắc trùng: mở hộp thông báo hai lần chỉ ghi một thông báo cho nhánh B.
    await call('get', accB, '/thong-bao', undefined, 200);
    await call('get', accB, '/thong-bao', undefined, 200);
    expect(await t.prisma.reminderNotification.count({ where: { userId: accB.id, kind: 'CHO_DUYET', entityId: r.id } })).toBe(1);
    // Không bao giờ tự duyệt, tự chuyển cấp khi quá hạn.
    expect(await t.prisma.approvalRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: 'DANG_DUYET', currentLevel: 2 });
    // Hộp Chờ tôi duyệt: dòng ghi nhánh và "còn x/y nhánh".
    const inbox = await call('get', accB, `/cho-toi-duyet?loai=${DOC}`, undefined, 200);
    expect(inbox.muc.find((m: { id: string }) => m.id === r.id).moTaCap).toBe('Cấp 2/3 — nhánh Phòng tài chính (song song, còn 1/2 nhánh)');
    expect((await call('get', dirA2, `/cho-toi-duyet?loai=${DOC}`, undefined, 200)).muc.some((m: { id: string }) => m.id === r.id)).toBe(false);
  });

  it('API chung (tờ trình KHAC) nhận nhánh, việc kiểm; cấp thường thì báo không phải cấp song song', async () => {
    const director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const r = await call('post', engineer, '/luong-duyet/trinh', { loai: 'KHAC', chungTuId: uniq('TT'), tieuDe: 'Tờ trình giả lập (M32-1)', duAnId: projectId, soTien: '1000' }, 201);
    await call('post', director, `/luong-duyet/phien/${r.id}/quyet-dinh`, { quyetDinh: 'DUYET', nhanh: 'khong hop le' }, 400);
    const res = await call('post', director, `/luong-duyet/phien/${r.id}/quyet-dinh`, { quyetDinh: 'DUYET', nhanh: 'A' }, 400);
    expect(res.message).toContain('không phải cấp song song');
  });
});

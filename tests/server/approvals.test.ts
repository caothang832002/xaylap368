// M14-1 (docs/51 mục M14.3–M14.5; kiểm thử bắt buộc M14 số 1, 2, 3, 5, 6, 7; IAM-02, QC-02): bộ luồng duyệt dùng chung — bảng hạn mức có
// phiên bản và duyệt bảng, chọn bậc đúng ngưỡng, tách nhiệm vụ, ủy quyền có thời hạn và trần, cấp TAT_CA / THEO_DU_AN, nhắc CHO_DUYET.
// Bài số 4 (chuyển các luồng đang có sang bộ chung, mọi kiểm thử cũ vẫn đạt) thuộc việc M14-2. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  conditionMatches,
  delegationProblem,
  excludedApprovers,
  levelDone,
  policyProblems,
  remainingApprovers,
  selectPolicy,
  selectTier,
  sodProblem,
  type DelegationLite,
  type DocValues,
  type LevelSpec,
  type TierSpec,
} from '../../app/server/src/approvals/approval-calc.js';
import { DEFAULT_TIERS } from '../../app/server/src/approvals/approval-doc-types.js';
import { submitApproval } from '../../app/server/src/approvals/approval-service.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const values = (extra: Partial<DocValues>): DocValues => ({ amount: null, contractValue: null, days: null, fundingSource: null, unitId: null, ...extra });
const lv = (cap: number, vaiTro: LevelSpec['vaiTro'], extra: Partial<LevelSpec> = {}): LevelSpec => ({ cap, vaiTro, phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, ...extra });

describe('M14-1: hàm thuần bộ luồng duyệt', () => {
  const tiers: TierSpec[] = [
    { bac: 1, dieuKien: [{ loai: 'SO_TIEN', den: '100000000' }], cap: [lv(1, ['GIAM_DOC_DU_AN'])] },
    { bac: 2, dieuKien: [], cap: [lv(1, ['GIAM_DOC_DU_AN']), lv(2, ['BAN_GIAM_DOC'], { phamVi: 'TOAN_CONG_TY' })] },
  ];

  it('bài 1: bằng đúng hạn mức bậc 1 vào bậc 1, hơn 1 đồng vào bậc 2; so theo giá trị tuyệt đối; bảng hiệu lực theo ngày', () => {
    expect(selectTier(tiers, values({ amount: 100_000_000n }))!.bac).toBe(1);
    expect(selectTier(tiers, values({ amount: 100_000_001n }))!.bac).toBe(2);
    expect(selectTier(tiers, values({ amount: -100_000_001n }))!.bac).toBe(2); // thay đổi giảm trừ cũng cần cấp trên
    expect(selectTier(tiers, values({ amount: null }))!.bac).toBe(2); // thiếu số tiền: điều kiện sai, rơi xuống bậc "còn lại"
    // Bảng có phiên bản mới hiệu lực từ D: chứng từ trình trước D dùng bảng cũ; cùng ngày thì phiên bản lớn hơn.
    const policies = [{ phienBan: 1, hieuLucTu: d('2026-01-01') }, { phienBan: 2, hieuLucTu: d('2026-12-01') }, { phienBan: 3, hieuLucTu: d('2026-12-01') }];
    expect(selectPolicy(policies, d('2026-11-30'))!.phienBan).toBe(1);
    expect(selectPolicy(policies, d('2026-12-01'))!.phienBan).toBe(3);
    expect(selectPolicy(policies, d('2025-12-31'))).toBeNull();
  });

  it('bài 1: tỷ lệ so giá hợp đồng là "vượt" (nhân số nguyên), số ngày "trên", nguồn vốn thuộc; bảng mặc định giữ ngưỡng M9-3 và M11', () => {
    const ratio = { loai: 'TY_LE_HOP_DONG', vuotPhanVan: 500 } as const;
    expect(conditionMatches(ratio, values({ amount: 50_000_000n, contractValue: 1_000_000_000n }))).toBe(false); // đúng 5% chưa vượt
    expect(conditionMatches(ratio, values({ amount: 50_000_001n, contractValue: 1_000_000_000n }))).toBe(true);
    expect(conditionMatches(ratio, values({ amount: 50_000_001n }))).toBe(false); // không gắn hợp đồng
    expect(conditionMatches({ loai: 'SO_NGAY', vuot: 30 }, values({ days: 30 }))).toBe(false);
    expect(conditionMatches({ loai: 'SO_NGAY', vuot: 30 }, values({ days: 31 }))).toBe(true);
    expect(conditionMatches({ loai: 'NGUON_VON', thuoc: ['DAU_TU_CONG'] }, values({ fundingSource: 'DAU_TU_CONG' }))).toBe(true);
    expect(conditionMatches({ loai: 'SO_TIEN', tu: '2000000001' }, values({ amount: 2_000_000_000n }))).toBe(false);
    const change = DEFAULT_TIERS.THAY_DOI_HOP_DONG;
    expect(selectTier(change, values({ amount: 2_000_000_000n, contractValue: 100_000_000_000n, days: 30 }))!.cap.map((c) => c.vaiTro[0])).toEqual(['GIAM_DOC_DU_AN']);
    expect(selectTier(change, values({ amount: 0n, contractValue: 100_000_000_000n, days: 31 }))!.cap.map((c) => c.vaiTro[0])).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(selectTier(DEFAULT_TIERS.DON_MUA, values({ amount: 500_000_000n }))!.cap[0]!.vaiTro).toEqual(['GIAM_DOC_DU_AN']);
    expect(selectTier(DEFAULT_TIERS.DON_MUA, values({ amount: 500_000_001n }))!.cap[0]!.vaiTro).toEqual(['BAN_GIAM_DOC']);
    expect(policyProblems([{ bac: 1, dieuKien: [{ loai: 'SO_TIEN', den: '1' }], cap: [lv(1, ['GIAM_DOC_DU_AN'])] }])).toEqual(['Bậc cuối phải là "mọi trường hợp còn lại" (không có điều kiện).']);
    expect(policyProblems([{ bac: 1, dieuKien: [], cap: [lv(1, [])] }])).toEqual(['Bậc 1, cấp 1: phải chọn ít nhất một vai trò.']);
  });

  it('bài 2, 6: tách nhiệm vụ; TAT_CA cần đủ người có vai trò ở dự án; THEO_DU_AN không nhận người ở dự án khác', () => {
    const roles = [
      { userId: 'lap', role: 'CHI_HUY_TRUONG' as const, projectId: 'P' },
      { userId: 'a', role: 'CHI_HUY_TRUONG' as const, projectId: 'P' },
      { userId: 'b', role: 'CHI_HUY_TRUONG' as const, projectId: 'P' },
      { userId: 'q', role: 'CHI_HUY_TRUONG' as const, projectId: 'Q' },
    ];
    const all = lv(1, ['CHI_HUY_TRUONG'], { cach: 'TAT_CA' });
    const excluded = excludedApprovers({ creatorId: 'lap', submittedById: 'lap' });
    expect(remainingApprovers(all, 'P', roles, [], excluded).sort()).toEqual(['a', 'b']); // người lập không bị đòi, người dự án Q không tính
    const one = [{ level: 1, decision: 'DUYET' as const, userId: 'a', onBehalfOfId: null }];
    expect(levelDone(all, 'P', roles, one, excluded)).toBe(false);
    expect(levelDone(all, 'P', roles, [...one, { level: 1, decision: 'DUYET', userId: 'b', onBehalfOfId: null }], excluded)).toBe(true);
    expect(sodProblem({ actor: 'lap', principal: 'lap', level: all, steps: [], excluded })).toContain('IAM-02');
    const l2 = lv(2, ['BAN_GIAM_DOC']);
    expect(sodProblem({ actor: 'a', principal: 'a', level: l2, steps: one, excluded })).toContain('hai cấp');
    // Người được ủy quyền là người lập: không duyệt thay được.
    expect(sodProblem({ actor: 'lap', principal: 'a', level: all, steps: [], excluded })).toContain('IAM-02');
  });

  it('bài 3: ủy quyền trong hạn dùng được; quá trần, hết hạn, thu hồi, chưa đến hạn, sai loại, sai dự án thì không', () => {
    const now = new Date('2026-11-28T08:00:00.000Z');
    const del: DelegationLite = { id: 'u', delegatorId: 'a', delegateId: 'b', docTypes: ['KHAC'], projectIds: ['P'], maxAmount: 50_000_000n, validFrom: new Date('2026-11-27T00:00:00Z'), validTo: new Date('2026-11-30T00:00:00Z'), status: 'HIEU_LUC' };
    const doc = { docType: 'KHAC', projectId: 'P', amount: 50_000_000n };
    expect(delegationProblem(del, doc, now)).toBeNull();
    expect(delegationProblem(del, { ...doc, amount: 50_000_001n }, now)).toContain('trần');
    expect(delegationProblem(del, doc, new Date('2026-11-30T00:00:00Z'))).toContain('hết hạn');
    expect(delegationProblem({ ...del, status: 'THU_HOI' }, doc, now)).toContain('thu hồi');
    expect(delegationProblem(del, doc, new Date('2026-11-26T00:00:00Z'))).toContain('chưa đến');
    expect(delegationProblem(del, { ...doc, docType: 'DON_MUA' }, now)).toContain('loại chứng từ');
    expect(delegationProblem(del, { ...doc, projectId: 'Q' }, now)).toContain('dự án');
    expect(delegationProblem({ ...del, docTypes: [], projectIds: [], maxAmount: null }, { docType: 'DON_MUA', projectId: 'Q', amount: 9n ** 20n }, now)).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M14-1: luồng duyệt chung qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let board: TestUser; // ban giám đốc
  let director: TestUser; // giám đốc dự án P
  let director2: TestUser;
  let both: TestUser; // giám đốc dự án P và ban giám đốc
  let engineer: TestUser;
  let chiefTreasurer: TestUser; // kế toán trưởng P (không có vai trò duyệt tờ trình KHAC) — người được ủy quyền
  let chief1: TestUser;
  let chief2: TestUser;
  let chiefQ: TestUser;
  const today = () => new Date().toISOString().slice(0, 10);
  const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const activatePolicy = async (bac: object[], hieuLucTu = today()) => {
    const p = await call('post', admin, '/han-muc', { loai: 'KHAC', hieuLucTu, soQuyetDinh: 'QĐ giả lập', bac }, 201);
    await call('post', admin, `/han-muc/${p.id}/trinh`, {}, 201);
    return call('post', board, `/han-muc/${p.id}/duyet`, {}, 201);
  };
  const submit = async (user: TestUser, soTien: number | null, extra: object = {}) => call('post', user, '/luong-duyet/trinh', { loai: 'KHAC', chungTuId: uniq('TT'), tieuDe: 'Tờ trình giả lập', duAnId: projectId, soTien: soTien === null ? null : String(soTien), ...extra }, 201);
  const decide = async (user: TestUser, id: string, status: number, body: object = { quyetDinh: 'DUYET' }) => call('post', user, `/luong-duyet/phien/${id}/quyet-dinh`, body, status);
  const reminders = async (user: TestUser) => (await call('get', user, `/nhac-han?loai=CHO_DUYET&duAnId=${projectId}`, undefined, 200)).muc as { id: string; khoa: string; moTa: string; loai: string }[];

  const SMALL_BIG = [
    { dieuKien: [{ loai: 'SO_TIEN', den: '100000000' }], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'] }] },
    { dieuKien: [], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'] }, { vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' }] },
  ];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (luồng duyệt)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (luồng duyệt)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    director2 = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    both = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }, { role: 'BAN_GIAM_DOC', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chiefTreasurer = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    chief1 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    chief2 = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    chiefQ = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('bài 1: đúng ngưỡng qua API; phiên bản mới hiệu lực từ ngày mai thì chứng từ trình hôm nay dùng bảng cũ; xem trước theo ngày', async () => {
    const a = await activatePolicy(SMALL_BIG);
    expect(a).toMatchObject({ trangThai: 'HIEU_LUC', dangApDung: true });
    const exact = await submit(engineer, 100_000_000);
    expect(exact).toMatchObject({ trangThai: 'DANG_DUYET', bangHanMuc: { id: a.id, phienBan: a.phienBan, macDinh: false, bac: 1 }, capDangCho: 1, soTien: '100000000' });
    expect(exact.cap).toHaveLength(1);
    const over = await submit(engineer, 100_000_001);
    expect(over.bangHanMuc.bac).toBe(2);
    expect(over.cap.map((c: { vaiTro: string[] }) => c.vaiTro)).toEqual([['GIAM_DOC_DU_AN'], ['BAN_GIAM_DOC']]);
    expect(over.cap[0].dangCho.nguoiDuyet.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([director.id, director2.id, both.id]));

    const b = await activatePolicy([{ dieuKien: [], cap: [{ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' }] }], plusDays(1));
    expect(b.dangApDung).toBe(false);
    expect((await submit(engineer, 5)).bangHanMuc).toMatchObject({ id: a.id, bac: 1 });
    expect((await call('post', director, '/han-muc/xem-truoc', { loai: 'KHAC', soTien: '5', duAnId: projectId }, 403))); // giám đốc dự án không xem bảng hạn mức
    expect((await call('post', board, '/han-muc/xem-truoc', { loai: 'KHAC', soTien: '5', duAnId: projectId, ngay: plusDays(1) }, 201)).bangHanMuc.id).toBe(b.id);
    const now = await call('post', board, '/han-muc/xem-truoc', { loai: 'KHAC', soTien: '100000001', duAnId: projectId }, 201);
    expect(now).toMatchObject({ bangHanMuc: { id: a.id }, bac: 2 });
    expect(now.cap[0].nguoiDuyetDuoc.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining([director.id, director2.id]));
    // Thôi dùng bảng ngày mai để các bài sau không phụ thuộc giờ chạy.
    expect((await call('post', board, `/han-muc/${b.id}/het-hieu-luc`, { lyDo: 'Bảng thử' }, 201)).trangThai).toBe('HET_HIEU_LUC');
    const list = await call('get', admin, '/han-muc?loai=KHAC', undefined, 200);
    expect(list.loai[0]).toMatchObject({ loai: 'KHAC', dangDungMacDinh: false, macDinh: { ghiChu: expect.stringContaining('chưa phải quy chế của 368') } });
  });

  it('bài 1: loại chứng từ chưa có bảng dùng bảng mặc định giữ hành vi hiện tại (đơn mua 500.000.000 đồng); đọc chứng từ qua hàm của loại', async () => {
    const supplier = await createPartner(t.prisma, 'Nhà cung cấp giả lập (luồng duyệt)', ['NHA_CUNG_CAP']);
    const order = async (total: bigint) => t.prisma.purchaseOrder.create({ data: { projectId, seq: Math.floor(Math.random() * 1e9), number: uniq('DM'), date: new Date(), supplierId: supplier.id, subtotal: total, vatAmount: 0n, total, createdById: engineer.id } });
    const ctx: UserContext = { userId: engineer.id, username: 'gia-lap', fullName: 'Người dùng giả lập', roles: [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }], grants: [] };
    const atLimit = await submitApproval(t.prisma, t.prisma, ctx, { docType: 'DON_MUA', docId: (await order(500_000_000n)).id });
    expect(atLimit.phien).toMatchObject({ policyId: null, policyVersion: 0, tierSeq: 1, amount: 500_000_000n, creatorId: engineer.id });
    const above = await submitApproval(t.prisma, t.prisma, ctx, { docType: 'DON_MUA', docId: (await order(500_000_001n)).id });
    expect(above.phien.tierSeq).toBe(2);
    expect((above.phien.levels as LevelSpec[])[0]!.vaiTro).toEqual(['BAN_GIAM_DOC']);
    // Đơn mua có trang riêng: không duyệt qua API chung.
    await decide(director, atLimit.phien.id, 409);
  });

  it('bài 2: người lập có vai trò duyệt vẫn không duyệt được; một người không duyệt hai cấp; trả lại phải có lý do', async () => {
    const own = await submit(director, 1_000);
    expect(own.nguoiLap.id).toBe(director.id);
    expect((await decide(director, own.id, 403)).message).toContain('IAM-02');
    expect((await decide(engineer, own.id, 403)).message).toContain('thuộc bậc duyệt của: GIAM_DOC_DU_AN');
    expect((await decide(director2, own.id, 201)).trangThai).toBe('DA_DUYET');

    const big = await submit(engineer, 200_000_000);
    expect((await decide(both, big.id, 201))).toMatchObject({ trangThai: 'DANG_DUYET', capDangCho: 2 });
    expect((await decide(both, big.id, 403)).message).toContain('hai cấp');
    await decide(board, big.id, 400, { quyetDinh: 'TRA_LAI' });
    const returned = await decide(board, big.id, 201, { quyetDinh: 'TRA_LAI', yKien: 'Thiếu căn cứ' });
    expect(returned).toMatchObject({ trangThai: 'TRA_LAI', capDangCho: null });
    expect(returned.cap[1].buoc[0]).toMatchObject({ quyetDinh: 'TRA_LAI', nguoi: { id: board.id }, yKien: 'Thiếu căn cứ' });
    await decide(director, big.id, 409);
    // Trình lại cùng chứng từ là lần trình mới, chọn lại bậc; truy vết đủ các lần.
    const again = await call('post', engineer, '/luong-duyet/trinh', { loai: 'KHAC', chungTuId: big.chungTuId, tieuDe: 'Tờ trình giả lập (sửa)', duAnId: projectId, soTien: '50000000' }, 201);
    expect(again).toMatchObject({ lan: 2, bangHanMuc: { bac: 1 } });
    await call('post', engineer, '/luong-duyet/trinh', { loai: 'KHAC', chungTuId: big.chungTuId, tieuDe: 'Trình trùng', duAnId: projectId }, 409);
    const trace = await call('get', engineer, `/luong-duyet?loai=KHAC&chungTuId=${big.chungTuId}`, undefined, 200);
    expect(trace.lanTrinh.map((l: { lan: number; trangThai: string }) => [l.lan, l.trangThai])).toEqual([[2, 'DANG_DUYET'], [1, 'TRA_LAI']]);
    // Người ngoài dự án không thấy phiên duyệt.
    await call('get', chiefQ, `/luong-duyet/phien/${again.id}`, undefined, 404);
  });

  it('bài 3: ủy quyền trong hạn ghi "duyệt thay cho"; quá trần, hết hạn, thu hồi không dùng được ở lần gọi tiếp; không ủy quyền tiếp; không duyệt chứng từ mình lập', async () => {
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    const del = await call('post', director, '/uy-quyen', { nguoiDuocUyQuyenId: chiefTreasurer.id, loaiChungTu: ['KHAC'], duAnIds: [projectId], tranSoTien: '50000000', tuLuc: start, denLuc: end, lyDo: 'Đi công tác (giả lập)' }, 201);
    expect(del).toMatchObject({ trangThai: 'HIEU_LUC', nguoiUyQuyen: { id: director.id }, ghiChu: expect.stringContaining('không thay giấy ủy quyền pháp lý') });
    await call('post', director, '/uy-quyen', { nguoiDuocUyQuyenId: director.id, tuLuc: start, denLuc: end, lyDo: 'x' }, 400);
    // Người được ủy quyền không ủy quyền tiếp.
    expect((await call('post', chiefTreasurer, '/uy-quyen', { nguoiDuocUyQuyenId: engineer.id, loaiChungTu: ['KHAC'], tuLuc: start, denLuc: end, lyDo: 'Ủy quyền tiếp' }, 403)).message).toContain('không ủy quyền tiếp');
    // Lập hộ phải có văn bản và quyền quản lý.
    await call('post', board, '/uy-quyen', { nguoiUyQuyenId: director2.id, nguoiDuocUyQuyenId: engineer.id, tuLuc: start, denLuc: end, lyDo: 'Lập hộ' }, 400);
    await call('post', director2, '/uy-quyen', { nguoiUyQuyenId: director.id, nguoiDuocUyQuyenId: engineer.id, tuLuc: start, denLuc: end, lyDo: 'Lập hộ', vanBan: 'VB-01' }, 403);

    const inCap = await submit(engineer, 50_000_000);
    const inbox = await call('get', chiefTreasurer, '/cho-toi-duyet?loai=KHAC', undefined, 200);
    expect(inbox.muc.find((m: { id: string }) => m.id === inCap.id)).toMatchObject({ cuaToi: false, thayCho: [{ id: director.id }], cap: 1, tongCap: 1 });
    const approved = await decide(chiefTreasurer, inCap.id, 201);
    expect(approved.trangThai).toBe('DA_DUYET');
    expect(approved.cap[0].buoc[0]).toMatchObject({ nguoi: { id: chiefTreasurer.id }, thayCho: { id: director.id }, uyQuyenId: del.id });

    const overCap = await submit(engineer, 50_000_001);
    expect((await decide(chiefTreasurer, overCap.id, 403)).message).toContain('trần');
    await t.prisma.approvalDelegation.update({ where: { id: del.id }, data: { validTo: new Date(Date.now() - 1000), validFrom: new Date(Date.now() - 3_600_000) } });
    const afterExpiry = await submit(engineer, 10);
    expect((await decide(chiefTreasurer, afterExpiry.id, 403)).message).toContain('hết hạn');
    expect((await call('get', director, '/uy-quyen', undefined, 200)).cuaToi.find((x: { id: string }) => x.id === del.id).trangThai).toBe('HET_HAN');

    const del2 = await call('post', director, '/uy-quyen', { nguoiDuocUyQuyenId: chiefTreasurer.id, loaiChungTu: ['KHAC'], tuLuc: start, denLuc: end, lyDo: 'Nghỉ phép (giả lập)' }, 201);
    expect((await call('post', director, `/uy-quyen/${del2.id}/thu-hoi`, {}, 201)).trangThai).toBe('THU_HOI');
    expect((await decide(chiefTreasurer, afterExpiry.id, 403)).message).toContain('thu hồi');

    // Người được ủy quyền không duyệt chứng từ do chính mình lập.
    await call('post', director, '/uy-quyen', { nguoiDuocUyQuyenId: chiefTreasurer.id, loaiChungTu: ['KHAC'], tuLuc: start, denLuc: end, lyDo: 'Vắng (giả lập)' }, 201);
    const ownDoc = await submit(chiefTreasurer, 10);
    expect((await decide(chiefTreasurer, ownDoc.id, 403)).message).toContain('IAM-02');
    expect((await decide(director, ownDoc.id, 201)).trangThai).toBe('DA_DUYET');
    expect((await decide(chiefTreasurer, afterExpiry.id, 201)).cap[0].buoc[0].thayCho.id).toBe(director.id);
  });

  it('bài 5: người lập bảng không tự duyệt; bảng đã hiệu lực không sửa; phiên đang dở giữ bảng đã chụp', async () => {
    const pending = await submit(engineer, 10);
    const draft = await call('post', admin, '/han-muc', { loai: 'KHAC', hieuLucTu: today(), bac: [{ dieuKien: [{ loai: 'SO_TIEN', den: '1' }], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'] }] }] }, 400);
    expect(draft.chiTiet).toContain('Bậc cuối phải là "mọi trường hợp còn lại" (không có điều kiện).');
    const c = await call('post', admin, '/han-muc', { loai: 'KHAC', hieuLucTu: today(), bac: [{ dieuKien: [], cap: [{ vaiTro: ['CHI_HUY_TRUONG'], cach: 'TAT_CA', soGioNhac: 24 }] }] }, 201);
    expect(c.trangThai).toBe('NHAP');
    await call('put', admin, `/han-muc/${c.id}`, { hieuLucTu: today(), bac: [{ dieuKien: [], cap: [{ vaiTro: ['CHI_HUY_TRUONG'], cach: 'TAT_CA', soGioNhac: 24 }] }] }, 200);
    await call('post', admin, `/han-muc/${c.id}/trinh`, {}, 201);
    expect((await call('post', admin, `/han-muc/${c.id}/duyet`, {}, 403)).message).toContain('IAM-02');
    await call('post', director, `/han-muc/${c.id}/duyet`, {}, 403);
    expect((await call('post', board, `/han-muc/${c.id}/duyet`, {}, 201)).dangApDung).toBe(true);
    expect((await call('put', admin, `/han-muc/${c.id}`, { hieuLucTu: today(), bac: [{ dieuKien: [], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'] }] }] }, 409)).message).toContain('phiên bản mới');
    // Phiên trình trước khi bảng mới hiệu lực vẫn theo bảng cũ (giám đốc dự án duyệt một cấp).
    const done = await decide(director2, pending.id, 201);
    expect(done).toMatchObject({ trangThai: 'DA_DUYET', bangHanMuc: { phienBan: pending.bangHanMuc.phienBan } });
    expect((await submit(engineer, 10)).bangHanMuc.id).toBe(c.id);
  });

  it('bài 6: cấp TAT_CA cần đủ mọi người có vai trò ở dự án; THEO_DU_AN không nhận người cùng vai trò ở dự án khác', async () => {
    const r = await submit(engineer, 10);
    expect(r.cap[0].dangCho.nguoiDuyet.map((p: { id: string }) => p.id).sort()).toEqual([chief1.id, chief2.id].sort());
    expect((await decide(chiefQ, r.id, 404))); // không thấy dự án P
    const half = await decide(chief1, r.id, 201);
    expect(half).toMatchObject({ trangThai: 'DANG_DUYET', capDangCho: 1 });
    expect(half.cap[0].dangCho.nguoiDuyet.map((p: { id: string }) => p.id)).toEqual([chief2.id]);
    expect((await decide(chief1, r.id, 403)).message).toContain('đã duyệt cấp này');
    expect((await decide(chief2, r.id, 201)).trangThai).toBe('DA_DUYET');
  });

  it('bài 7: bước chờ quá số giờ vào nhắc CHO_DUYET đúng người (kể cả người được ủy quyền), không nhắc trùng trong cùng mốc', async () => {
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    await call('post', chief1, '/uy-quyen', { nguoiDuocUyQuyenId: chiefTreasurer.id, loaiChungTu: ['KHAC'], duAnIds: [projectId], tuLuc: start, denLuc: end, lyDo: 'Đi họp (giả lập)' }, 201);
    const late = await submit(engineer, 10);
    const fresh = await submit(engineer, 10);
    await t.prisma.approvalRequest.update({ where: { id: late.id }, data: { levelStartedAt: new Date(Date.now() - 30 * 3_600_000) } });
    await t.prisma.approvalRequest.update({ where: { id: fresh.id }, data: { levelStartedAt: new Date(Date.now() - 2 * 3_600_000) } });
    const mine = await reminders(chief1);
    const item = mine.find((m) => m.id === late.id)!;
    expect(item).toMatchObject({ loai: 'CHO_DUYET', khoa: `CHO_DUYET:${late.id}:cap-1:QUA_HAN` });
    expect(item.moTa).toContain('chờ bạn duyệt cấp 1/1');
    expect(mine.some((m) => m.id === fresh.id)).toBe(false); // mới chờ 2 giờ, chưa quá 24 giờ
    expect((await reminders(chief2)).some((m) => m.id === late.id)).toBe(true);
    expect((await reminders(chiefTreasurer)).find((m) => m.id === late.id)!.moTa).toContain('thay người ủy quyền');
    expect((await reminders(engineer)).some((m) => m.id === late.id)).toBe(false);
    expect((await reminders(chiefQ)).some((m) => m.id === late.id)).toBe(false);
    // Không nhắc trùng trong cùng mốc: mở hộp thông báo hai lần chỉ ghi một thông báo.
    await call('get', chief2, '/thong-bao', undefined, 200);
    await call('get', chief2, '/thong-bao', undefined, 200);
    expect(await t.prisma.reminderNotification.count({ where: { userId: chief2.id, kind: 'CHO_DUYET', entityId: late.id } })).toBe(1);
    // Người đã duyệt cấp TAT_CA thì thôi nhắc; người còn lại vẫn được nhắc cùng khóa.
    await decide(chief1, late.id, 201);
    expect((await reminders(chief1)).some((m) => m.id === late.id)).toBe(false);
    expect((await reminders(chief2)).find((m) => m.id === late.id)!.khoa).toBe(item.khoa);
    // Rút lại tờ trình: chỉ người trình.
    await call('post', chief2, `/luong-duyet/phien/${fresh.id}/huy`, { lyDo: 'x' }, 403);
    expect((await call('post', engineer, `/luong-duyet/phien/${fresh.id}/huy`, { lyDo: 'Trình nhầm' }, 201)).trangThai).toBe('HUY');
  });
  it('M14-3b: danh sách người chọn được khi lập ủy quyền — chỉ tài khoản nội bộ đang hoạt động, chỉ mã và họ tên; người không lập được ủy quyền thì bị từ chối', async () => {
    const off = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    await t.prisma.user.update({ where: { id: off.id }, data: { active: false } });
    const outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    const list = (await call('get', director, '/uy-quyen/nguoi-dung', undefined, 200)) as { id: string; hoTen: string }[];
    const ids = list.map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining([director2.id, board.id, chiefTreasurer.id]));
    expect(ids).not.toContain(off.id);
    expect(ids).not.toContain(outsider.id);
    expect(Object.keys(list[0]!).sort()).toEqual(['hoTen', 'id']);
    await call('get', engineer, '/uy-quyen/nguoi-dung', undefined, 403);
    await call('get', admin, '/uy-quyen/nguoi-dung', undefined, 200);
  });
});

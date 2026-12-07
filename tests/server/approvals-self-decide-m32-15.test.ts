// M32-15 (docs/67 mục 11 điểm 3): bậc "đội tự quyết" (TU_QUYET) trong bảng hạn mức M14 — chỉ DOI_TRUONG của dự án dùng được, chỉ cho DON_MUA,
// DE_NGHI_CHI; ghi nhận ngay (phiên DA_DUYET, bước "Tự quyết theo hạn mức" ghi người lập), thông báo Phòng Tổng hợp và PGĐ khu vực; kiểm thử
// đúng ngưỡng (10.000.000 tự quyết, 10.000.001 lên bậc kế tiếp); người không phải đội trưởng không tự quyết được.
// Bảng hạn mức thật chỉ đặt cho loại DE_NGHI_CHI và GIỮ NGUYÊN các bậc của bảng mặc định phía sau bậc tự quyết: tạm ứng lương (M19-5, chạy
// song song) không thuộc dự án nên không bao giờ vào bậc tự quyết và đi đúng như bảng mặc định. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { policyProblems, selectTier, selfDecideEligible, type DocValues, type LevelSpec, type TierSpec } from '../../app/server/src/approvals/approval-calc.js';
import { defaultPolicyFor } from '../../app/server/src/approvals/approval-doc-types.js';
import { SELF_DECIDE_COMMENT, submitApproval } from '../../app/server/src/approvals/approval-service.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const M = 1_000_000n;
const level: LevelSpec = { cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 };
const values = (extra: Partial<DocValues>): DocValues => ({ amount: 1n, contractValue: null, days: null, fundingSource: null, unitId: null, ...extra });
const SELF: TierSpec = { bac: 1, kieu: 'TU_QUYET', dieuKien: [{ loai: 'SO_TIEN', den: '10000000' }], cap: [] };
const TIERS: TierSpec[] = [SELF, { bac: 2, dieuKien: [], cap: [level] }];

describe('M32-15: hàm thuần bậc "đội tự quyết"', () => {
  it('đúng ngưỡng tính cả mức: 10.000.000 tự quyết, 10.000.001 lên bậc kế tiếp; người không được tự quyết đi bậc kế tiếp', () => {
    expect(selectTier(TIERS, values({ amount: 10n * M, tuQuyet: true }))).toMatchObject({ bac: 1, kieu: 'TU_QUYET' });
    expect(selectTier(TIERS, values({ amount: 10n * M + 1n, tuQuyet: true }))!.bac).toBe(2);
    expect(selectTier(TIERS, values({ amount: 10n * M }))!.bac).toBe(2);
    expect(selectTier(TIERS, values({ amount: 1n, tuQuyet: false }))!.bac).toBe(2);
  });

  it('chỉ DOI_TRUONG gán ở đúng dự án, chỉ DON_MUA và DE_NGHI_CHI', () => {
    const roles = [{ userId: 'u1', role: 'DOI_TRUONG' as const, projectId: 'p1' }, { userId: 'u2', role: 'DOI_TRUONG' as const, projectId: null }, { userId: 'u3', role: 'CHI_HUY_TRUONG' as const, projectId: 'p1' }];
    expect(selfDecideEligible('DON_MUA', 'u1', 'p1', roles)).toBe(true);
    expect(selfDecideEligible('DE_NGHI_CHI', 'u1', 'p1', roles)).toBe(true);
    expect(selfDecideEligible('DON_MUA', 'u1', 'p2', roles)).toBe(false); // đội trưởng của dự án khác
    expect(selfDecideEligible('DON_MUA', 'u2', 'p1', roles)).toBe(false); // vai trò toàn công ty không tính
    expect(selfDecideEligible('DON_MUA', 'u3', 'p1', roles)).toBe(false);
    expect(selfDecideEligible('KY_THANH_TOAN', 'u1', 'p1', roles)).toBe(false);
    expect(selfDecideEligible('DON_MUA', 'u1', null, roles)).toBe(false); // chứng từ không thuộc dự án
    expect(selfDecideEligible('DON_MUA', null, 'p1', roles)).toBe(false);
  });

  it('kiểm bảng: bậc tự quyết không có cấp, phải có trần số tiền, không là bậc cuối, chỉ cho đơn mua và đề nghị chi', () => {
    expect(policyProblems(TIERS, 'DON_MUA')).toEqual([]);
    expect(policyProblems(TIERS, 'KY_THANH_TOAN')).toContain('Bậc 1: bậc "đội tự quyết" chỉ dùng cho đơn mua và đề nghị chi.');
    expect(policyProblems([{ ...SELF, cap: [level] }, TIERS[1]!], 'DON_MUA')).toContain('Bậc 1: bậc "đội tự quyết" không có cấp duyệt.');
    expect(policyProblems([{ ...SELF, dieuKien: [{ loai: 'SO_TIEN', tu: '1' }] }, TIERS[1]!], 'DON_MUA')).toContain('Bậc 1: bậc "đội tự quyết" phải có điều kiện số tiền có mức "đến".');
    expect(policyProblems([TIERS[1]!, { ...SELF, bac: 2, dieuKien: [] }], 'DON_MUA')).toContain('Bậc cuối không được là bậc "đội tự quyết" (người không phải đội trưởng cần có bậc để đi tiếp).');
  });
});

describe.skipIf(!hasDatabase)('M32-15: bậc "đội tự quyết" qua bảng hạn mức thật (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProject: string;
  let admin: TestUser;
  let board: TestUser;
  let lead: TestUser;
  let otherLead: TestUser;
  let engineer: TestUser;
  let pth: TestUser;
  let pgd: TestUser;
  let pgdOther: TestUser;
  let policyId: string | null = null;

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const submit = async (user: TestUser, amount: bigint) => {
    const me: UserContext = { userId: user.id, username: 'gia-lap', fullName: 'Người dùng giả lập', roles: [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }], grants: [] };
    const docId = uniq('DNC');
    const out = await submitApproval(t.prisma, t.prisma, me, { docType: 'DE_NGHI_CHI', docId, info: { projectId, contractId: null, amount, days: null, creatorId: user.id, title: `Đề nghị chi giả lập ${docId}` } });
    return { docId, out };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (đội tự quyết)');
    otherProject = await createProject(t.prisma, 'Dự án giả lập khác (đội tự quyết)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    lead = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    otherLead = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: otherProject }, { role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    pth = await createUser(t.prisma, [{ role: 'PHONG_TONG_HOP', projectId }]);
    pgd = await createUser(t.prisma, [{ role: 'PHO_GIAM_DOC_KHU_VUC', projectId }]);
    pgdOther = await createUser(t.prisma, [{ role: 'PHO_GIAM_DOC_KHU_VUC', projectId: otherProject }]);
    // Các bậc sau bậc tự quyết giữ nguyên bảng mặc định của DE_NGHI_CHI (để tạm ứng lương chạy song song không đổi cách duyệt).
    const defaults = (await defaultPolicyFor(t.prisma, 'DE_NGHI_CHI')).bac;
    const bac = [
      { kieu: 'TU_QUYET', dieuKien: [{ loai: 'SO_TIEN', den: '10000000' }], cap: [] },
      ...defaults.map((d) => ({ dieuKien: d.dieuKien, cap: d.cap.map(({ cap: _c, ...rest }) => rest) })),
    ];
    // Kiểm bảng qua API: bậc tự quyết cho loại khác bị từ chối; bậc tự quyết có cấp bị từ chối.
    await call('post', admin, '/han-muc', { loai: 'KY_THANH_TOAN', hieuLucTu: new Date().toISOString().slice(0, 10), bac }, 400);
    await call('post', admin, '/han-muc', { loai: 'DE_NGHI_CHI', hieuLucTu: new Date().toISOString().slice(0, 10), bac: [{ ...bac[0], cap: [{ vaiTro: ['DOI_TRUONG'] }] }, ...bac.slice(1)] }, 400);
    const p = await call('post', admin, '/han-muc', { loai: 'DE_NGHI_CHI', hieuLucTu: new Date().toISOString().slice(0, 10), ghiChu: 'Bảng giả lập M32-15', bac }, 201);
    expect(p.bac[0]).toMatchObject({ kieu: 'TU_QUYET', cap: [] });
    await call('post', admin, `/han-muc/${p.id}/trinh`, {}, 201);
    policyId = (await call('post', board, `/han-muc/${p.id}/duyet`, {}, 201)).id;
  });

  afterAll(async () => {
    if (policyId) await call('post', board, `/han-muc/${policyId}/het-hieu-luc`, { lyDo: 'Kết thúc bài kiểm thử' }, 201);
    await t?.close();
  });

  it('đội trưởng của dự án lập 10.000.000: ghi nhận ngay — phiên DA_DUYET, không có cấp, bước "Tự quyết theo hạn mức" ghi người lập; thông báo đúng PTH, PGĐ khu vực của dự án', async () => {
    const { docId, out } = await submit(lead, 10n * M);
    expect(out).toMatchObject({ tuQuyet: true, phien: { status: 'DA_DUYET', currentLevel: null, tierSeq: 1 } });
    const steps = await t.prisma.approvalStep.findMany({ where: { requestId: out.phien.id } });
    expect(steps).toEqual([expect.objectContaining({ level: 0, decision: 'DUYET', userId: lead.id, comment: SELF_DECIDE_COMMENT })]);
    const notes = await t.prisma.reminderNotification.findMany({ where: { key: `TU_QUYET:${out.phien.id}` } });
    // Người giữ vai trò ở dự án này hoặc toàn công ty (các tệp kiểm thử khác có thể tạo người PTH toàn công ty trên cùng CSDL).
    const ids = notes.map((n) => n.userId);
    expect(ids).toEqual(expect.arrayContaining([pth.id, pgd.id]));
    expect(ids).not.toContain(lead.id);
    const holders = await t.prisma.roleAssignment.findMany({ where: { userId: { in: ids }, role: { in: ['PHONG_TONG_HOP', 'PHO_GIAM_DOC_KHU_VUC'] }, OR: [{ projectId }, { projectId: null }] }, select: { userId: true } });
    expect(new Set(holders.map((h) => h.userId))).toEqual(new Set(ids));
    expect(notes.every((n) => n.kind === 'TU_QUYET' && n.projectId === projectId && n.message.includes('không cần thao tác'))).toBe(true);
    expect(notes.some((n) => n.userId === pgdOther.id)).toBe(false);
    // Truy vết phiên: ghi rõ tự quyết, người lập.
    const trace = (await call('get', board, `/luong-duyet?loai=DE_NGHI_CHI&chungTuId=${docId}`, undefined, 200)).lanTrinh;
    expect(trace[0]).toMatchObject({ trangThai: 'DA_DUYET', cap: [], tuQuyet: { nguoiLap: { id: lead.id }, ghiChu: SELF_DECIDE_COMMENT } });
    // Thông báo hiện trong hộp thông báo của PTH.
    const inbox = await call('get', pth, '/thong-bao', undefined, 200);
    expect(JSON.stringify(inbox)).toContain(out.phien.id);
  });

  it('10.000.001 lên bậc kế tiếp (chờ duyệt); người không phải đội trưởng của dự án lập 10.000.000 cũng đi bậc kế tiếp', async () => {
    const over = await submit(lead, 10n * M + 1n);
    expect(over.out.phien).toMatchObject({ status: 'DANG_DUYET', tierSeq: 2, currentLevel: 1 });
    expect(over.out).not.toHaveProperty('tuQuyet');
    for (const u of [engineer, otherLead]) {
      const r = await submit(u, 10n * M);
      expect(r.out.phien).toMatchObject({ status: 'DANG_DUYET', tierSeq: 2 });
      expect(await t.prisma.reminderNotification.count({ where: { key: `TU_QUYET:${r.out.phien.id}` } })).toBe(0);
    }
  });

  it('xem trước: ghi người lập là đội trưởng thì vào bậc tự quyết; không ghi thì bậc kế tiếp', async () => {
    const preview = (nguoiLapId: string | null) => call('post', admin, '/han-muc/xem-truoc', { loai: 'DE_NGHI_CHI', soTien: '10000000', duAnId: projectId, nguoiLapId }, 201);
    expect(await preview(lead.id)).toMatchObject({ bac: 1, kieu: 'TU_QUYET', cap: [] });
    expect(await preview(null)).toMatchObject({ bac: 2, kieu: 'THUONG' });
    expect((await preview(engineer.id)).bac).toBe(2);
  });
});

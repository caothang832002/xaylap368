// M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội — gom các khoản đội trưởng tự quyết (phiên duyệt DA_DUYET có values.tuQuyet của
// đơn mua, đề nghị chi) của MỘT đội trưởng ở một dự án trong kỳ; đi luồng duyệt thường (loại DE_NGHI_HOAN_UNG, không có bậc tự quyết); người
// duyệt thấy danh sách khoản kèm loại, mã chứng từ gốc. Phiên tự quyết được dựng trực tiếp như kết quả của M32-15 (không đặt bảng hạn mức thật
// để khỏi đụng các tệp kiểm thử chạy song song). Dữ liệu đều là giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { policyProblems, SELF_DECIDE_DOC_TYPES, type TierSpec } from '../../app/server/src/approvals/approval-calc.js';
import { DEFAULT_TIERS, DOC_TYPE_DEFS, isDocType } from '../../app/server/src/approvals/approval-doc-types.js';
import { nextReimbursementNumber, reimbursableItems, sumAmounts, whyNotReimbursable, type SelfDecidedCandidate } from '../../app/server/src/purchasing/team-reimbursement-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const M = 1_000_000n;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const cand = (extra: Partial<SelfDecidedCandidate>): SelfDecidedCandidate => ({ requestId: 'r1', docType: 'DON_MUA', docId: 'o1', creatorId: 'lead', status: 'DA_DUYET', tuQuyet: true, amount: 10n * M, submittedDate: d('2026-12-05'), sourceCancelled: false, takenBy: null, ...extra });

describe('M32-15b: hàm thuần đề nghị hoàn ứng', () => {
  it('chỉ gom khoản tự quyết đã ghi nhận của đúng đội trưởng, trong kỳ (tính cả hai đầu), chứng từ chưa hủy, chưa nằm trong đề nghị khác', () => {
    const from = d('2026-12-01');
    const to = d('2026-12-31');
    expect(whyNotReimbursable(cand({}), 'lead', from, to, null)).toBeNull();
    expect(whyNotReimbursable(cand({ submittedDate: from }), 'lead', from, to, null)).toBeNull();
    expect(whyNotReimbursable(cand({ submittedDate: to }), 'lead', from, to, null)).toBeNull();
    expect(whyNotReimbursable(cand({ submittedDate: d('2026-11-30') }), 'lead', from, to, null)).toBe('NGOAI_KY');
    expect(whyNotReimbursable(cand({ submittedDate: d('2027-01-01') }), 'lead', from, to, null)).toBe('NGOAI_KY');
    expect(whyNotReimbursable(cand({ creatorId: 'khac' }), 'lead', from, to, null)).toBe('KHAC_NGUOI_LAP');
    expect(whyNotReimbursable(cand({ tuQuyet: false }), 'lead', from, to, null)).toBe('KHONG_TU_QUYET');
    expect(whyNotReimbursable(cand({ status: 'DANG_DUYET' }), 'lead', from, to, null)).toBe('KHONG_TU_QUYET');
    expect(whyNotReimbursable(cand({ sourceCancelled: true }), 'lead', from, to, null)).toBe('DA_HUY');
    expect(whyNotReimbursable(cand({ takenBy: 'hu-khac' }), 'lead', from, to, null)).toBe('DA_GOM');
    expect(whyNotReimbursable(cand({ takenBy: 'hu-nay' }), 'lead', from, to, 'hu-nay')).toBeNull(); // gom lại chính đề nghị đó
    expect(whyNotReimbursable(cand({ amount: null }), 'lead', from, to, null)).toBe('KHONG_CO_TIEN');
    const items = reimbursableItems([cand({ requestId: 'b', submittedDate: d('2026-12-09') }), cand({ requestId: 'a', submittedDate: d('2026-12-02'), amount: 5n * M }), cand({ requestId: 'x', creatorId: 'khac' })], 'lead', from, to, null);
    expect(items.map((i) => i.requestId)).toEqual(['a', 'b']);
    expect(sumAmounts(items)).toBe(15n * M); // cộng đúng số nguyên đồng, không làm tròn
  });

  it('đánh số HU-0001, HU-0002… theo dự án; bỏ số không đúng dạng', () => {
    expect(nextReimbursementNumber([])).toBe('HU-0001');
    expect(nextReimbursementNumber(['HU-0001', 'HU-0007', 'ABC'])).toBe('HU-0008');
  });

  it('loại chứng từ DE_NGHI_HOAN_UNG: luồng duyệt thường, không dùng bậc tự quyết; đội trưởng có quyền HOAN_UNG_LAP; mẫu 368 có bảng khuôn đầy đủ', () => {
    expect(isDocType('DE_NGHI_HOAN_UNG')).toBe(true);
    expect(DOC_TYPE_DEFS.DE_NGHI_HOAN_UNG).toMatchObject({ ten: 'Đề nghị hoàn ứng của đội', soTien: 'SAU_THUE' });
    expect(SELF_DECIDE_DOC_TYPES).not.toContain('DE_NGHI_HOAN_UNG');
    expect(DEFAULT_TIERS.DE_NGHI_HOAN_UNG.every((t) => t.kieu !== 'TU_QUYET' && t.cap.length > 0)).toBe(true);
    expect(ROLE_PERMISSIONS.DOI_TRUONG).toContain('HOAN_UNG_LAP');
    // Quyết định: KHÔNG thêm DON_MUA_LAP vào quyền gốc của đội trưởng (mẫu không đổi quyền gốc) — cấp riêng ở từng dự án khi cần.
    expect(ROLE_PERMISSIONS.DOI_TRUONG).not.toContain('DON_MUA_LAP');
    const tpl = JSON.parse(readFileSync(join(__dirname, '../../app/server/config-templates/mau-368.json'), 'utf8')) as { ghiChu: string[]; hanMuc: { loai: string; bac: TierSpec[] }[] };
    const hu = tpl.hanMuc.find((h) => h.loai === 'DE_NGHI_HOAN_UNG')!;
    expect(hu.bac).toHaveLength(1);
    expect(hu.bac[0]!.kieu).toBeUndefined();
    const tiers = hu.bac.map((b, i) => ({ ...b, bac: i + 1, cap: b.cap.map((c, j) => ({ ...c, cap: j + 1 })) })) as TierSpec[];
    expect(policyProblems(tiers, 'DE_NGHI_HOAN_UNG')).toEqual([]);
    expect(tiers[0]!.cap.at(-1)!.vaiTro).toEqual(['PHO_GIAM_DOC_THUONG_TRUC', 'BAN_GIAM_DOC']);
    expect(tpl.ghiChu.join(' ')).toContain('cấp riêng DON_MUA_LAP');
    expect(tpl.ghiChu.join(' ')).not.toContain('chưa có trong phần mềm');
  });
});

describe.skipIf(!hasDatabase)('M32-15b: đề nghị hoàn ứng của đội qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let lead: TestUser;
  let lead2: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  const docs: Record<string, string> = {};

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  /** Dựng phiên như kết quả của M32-15 (selfDecide) hoặc một phiên thường. */
  const request = async (key: string, creator: TestUser, docType: string, amount: bigint, day: string, opts: { tuQuyet?: boolean; status?: 'DA_DUYET' | 'DANG_DUYET' } = {}) => {
    const docId = uniq(key);
    docs[key] = docId;
    const self = opts.tuQuyet ?? true;
    await t.prisma.approvalRequest.create({
      data: {
        docType, docId, round: 1, projectId, title: `Chứng từ giả lập ${key}`, amount, values: { nguoiLapId: creator.id, ...(self ? { tuQuyet: true } : {}) }, policyId: null, policyVersion: 0, tierSeq: 1,
        levels: [], status: opts.status ?? 'DA_DUYET', currentLevel: null, levelStartedAt: new Date(), creatorId: creator.id, submittedById: creator.id, submittedDate: d(day), finishedAt: new Date(),
      },
    });
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (hoàn ứng đội)');
    lead = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    lead2 = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    await request('DM1', lead, 'DON_MUA', 10n * M, '2026-11-03');
    await request('DNC1', lead, 'DE_NGHI_CHI', 5n * M, '2026-11-20');
    await request('NGOAI_KY', lead, 'DON_MUA', 3n * M, '2026-10-31');
    await request('THUONG', lead, 'DON_MUA', 12n * M, '2026-11-05', { tuQuyet: false });
    await request('DANG', lead, 'DON_MUA', 20n * M, '2026-11-06', { tuQuyet: false, status: 'DANG_DUYET' });
    await request('DOI2', lead2, 'DON_MUA', 7n * M, '2026-11-10');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('đội trưởng xem trước và lập: chỉ khoản tự quyết của mình trong kỳ; tổng cộng đúng; mỗi khoản chỉ vào một đề nghị', async () => {
    const preview = await call('get', lead, `/du-an/${projectId}/hoan-ung/khoan-tu-quyet?tuNgay=2026-11-01&denNgay=2026-11-30`, undefined, 200);
    expect(preview.khoan.map((k: { chungTuId: string }) => k.chungTuId)).toEqual([docs.DM1, docs.DNC1]);
    expect(preview.tongTien).toBe('15000000');
    const hu = await call('post', lead, `/du-an/${projectId}/hoan-ung`, { tuNgay: '2026-11-01', denNgay: '2026-11-30', ghiChu: 'Hoàn ứng tháng 11 (giả lập)' }, 201);
    expect(hu).toMatchObject({ so: 'HU-0001', trangThai: 'NHAP', tongTien: '15000000', laNguoiLap: true, suaDuoc: true });
    expect(hu.khoan).toEqual([
      expect.objectContaining({ loai: 'DON_MUA', tenLoai: 'Đơn mua', chungTuId: docs.DM1, soTien: '10000000', ngay: '2026-11-03' }),
      expect.objectContaining({ loai: 'DE_NGHI_CHI', tenLoai: 'Đề nghị chi', chungTuId: docs.DNC1, soTien: '5000000' }),
    ]);
    // Khoản đã gom thì không hiện ở xem trước nữa; đề nghị thứ hai cùng kỳ rỗng, không trình được.
    expect((await call('get', lead, `/du-an/${projectId}/hoan-ung/khoan-tu-quyet?tuNgay=2026-11-01&denNgay=2026-11-30`, undefined, 200)).khoan).toEqual([]);
    const empty = await call('post', lead, `/du-an/${projectId}/hoan-ung`, { tuNgay: '2026-11-01', denNgay: '2026-11-30' }, 201);
    expect(empty).toMatchObject({ so: 'HU-0002', tongTien: '0', khoan: [] });
    await call('post', lead, `/hoan-ung/${empty.id}/trinh`, {}, 409);
    await call('post', lead, `/hoan-ung/${empty.id}/huy`, { lyDo: 'Lập nhầm' }, 201);
    // Kỳ sai, người không có quyền lập, người khác sửa đề nghị của mình.
    await call('post', lead, `/du-an/${projectId}/hoan-ung`, { tuNgay: '2026-12-01', denNgay: '2026-11-01' }, 400);
    await call('post', engineer, `/du-an/${projectId}/hoan-ung`, { tuNgay: '2026-11-01', denNgay: '2026-11-30' }, 403);
    await call('post', lead2, `/hoan-ung/${hu.id}/trinh`, {}, 403);
    await call('get', engineer, `/hoan-ung/${hu.id}`, undefined, 403);
    // Danh sách: đội trưởng khác chỉ thấy đề nghị của mình; giám đốc dự án (DON_MUA_XEM) thấy cả dự án.
    expect(await call('get', lead2, `/du-an/${projectId}/hoan-ung`, undefined, 200)).toEqual([]);
    expect((await call('get', director, `/du-an/${projectId}/hoan-ung`, undefined, 200)).map((r: { so: string }) => r.so).sort()).toEqual(['HU-0001', 'HU-0002']);
  });

  it('trình đi luồng duyệt thường (DE_NGHI_HOAN_UNG); người duyệt thấy danh sách khoản; trả lại → gom lại → trình lại → duyệt', async () => {
    const list = await call('get', lead, `/du-an/${projectId}/hoan-ung`, undefined, 200);
    const id = list.find((r: { so: string }) => r.so === 'HU-0001').id;
    const sent = await call('post', lead, `/hoan-ung/${id}/trinh`, {}, 201);
    expect(sent.trangThai).toBe('CHO_DUYET');
    const phien = await t.prisma.approvalRequest.findFirst({ where: { docType: 'DE_NGHI_HOAN_UNG', docId: id } });
    expect(phien).toMatchObject({ status: 'DANG_DUYET', amount: 15n * M, projectId, creatorId: lead.id });
    expect((phien!.values as { tuQuyet?: boolean }).tuQuyet).toBeUndefined();
    // Người lập không tự duyệt.
    const self = await api(t.app, lead).post(`/hoan-ung/${id}/duyet`).send({});
    expect(self.status).toBeGreaterThanOrEqual(400);
    const seen = await call('get', director, `/hoan-ung/${id}`, undefined, 200);
    expect(seen.khoan.map((k: { loai: string; chungTuId: string }) => `${k.loai}:${k.chungTuId}`)).toEqual([`DON_MUA:${docs.DM1}`, `DE_NGHI_CHI:${docs.DNC1}`]);
    expect(seen.laNguoiLap).toBe(false);
    await call('post', director, `/hoan-ung/${id}/tra-lai`, {}, 400); // trả lại phải ghi lý do
    expect((await call('post', director, `/hoan-ung/${id}/tra-lai`, { lyDo: 'Thiếu chứng từ đơn mua' }, 201)).trangThai).toBe('TRA_LAI');
    // Gom lại theo kỳ mới (thêm khoản tháng 10) → về nháp.
    const again = await call('put', lead, `/hoan-ung/${id}`, { tuNgay: '2026-10-01', denNgay: '2026-11-30', ghiChu: null }, 200);
    expect(again).toMatchObject({ trangThai: 'NHAP', tongTien: '18000000' });
    expect(again.khoan).toHaveLength(3);
    await call('post', lead, `/hoan-ung/${id}/trinh`, {}, 201);
    const ok = await call('post', director, `/hoan-ung/${id}/duyet`, { yKien: 'Đồng ý hoàn ứng' }, 201);
    expect(ok).toMatchObject({ trangThai: 'DA_DUYET', nguoiQuyetDinh: { id: director.id }, yKien: 'Đồng ý hoàn ứng' });
    expect((await t.prisma.approvalRequest.findFirst({ where: { docType: 'DE_NGHI_HOAN_UNG', docId: id, status: 'DA_DUYET' } }))).toBeTruthy();
    // Đã duyệt thì không hủy, không sửa.
    await call('post', lead, `/hoan-ung/${id}/huy`, { lyDo: 'Thử' }, 409);
    await call('put', lead, `/hoan-ung/${id}`, { tuNgay: '2026-10-01', denNgay: '2026-11-30' }, 409);
  });

  it('hủy đề nghị đang chờ duyệt: phiên duyệt bị hủy, khoản được trả lại để gom vào đề nghị khác', async () => {
    const hu = await call('post', lead2, `/du-an/${projectId}/hoan-ung`, { tuNgay: '2026-11-01', denNgay: '2026-11-30' }, 201);
    expect(hu.khoan.map((k: { chungTuId: string }) => k.chungTuId)).toEqual([docs.DOI2]);
    await call('post', lead2, `/hoan-ung/${hu.id}/trinh`, {}, 201);
    expect((await call('post', lead2, `/hoan-ung/${hu.id}/huy`, { lyDo: 'Gộp sang kỳ sau' }, 201)).trangThai).toBe('HUY');
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'DE_NGHI_HOAN_UNG', docId: hu.id, status: 'DANG_DUYET' } })).toBe(0);
    const next = await call('post', lead2, `/du-an/${projectId}/hoan-ung`, { tuNgay: '2026-11-01', denNgay: '2026-11-30' }, 201);
    expect(next).toMatchObject({ tongTien: '7000000' });
    expect(next.khoan.map((k: { chungTuId: string }) => k.chungTuId)).toEqual([docs.DOI2]);
  });
});

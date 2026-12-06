// M31-8 (docs/64 mục 3.6, 4.6, 5; kiểm thử M31 số 8, 9, 10 — phần máy chủ): đánh giá nhà thầu phụ — cấu hình có hiệu lực, chỉ số NCR_DIEM,
// MOC_TRE_DIEM, AN_TOAN_DIEM, chia lại trọng số, điểm và xếp loại, chụp số khi trình, điều chỉnh có lý do, duyệt M14 DANH_GIA_THAU_PHU,
// sinh nháp đầu kỳ không trùng, điểm đối tác và gợi ý khi chọn thầu phụ (không chặn). Quy chế nội bộ, không phải quy định pháp luật.
// Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, DOC_TYPE_DEFS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import {
  DEFAULT_EVAL_CONFIG, evalConfigAt, evalConfigProblems, gradeOf, indicatorScore, lowestGrade, parseScore, partnerAverage, periodFromLabel, previousPeriod, redistributeWeights,
  totalScore,
} from '../../app/server/src/quality/subcontractor-evaluation-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe('M31-8: phép tính đánh giá thầu phụ không cần cơ sở dữ liệu', () => {
  it('bộ mặc định: tổng trọng số 10.000, ba tiêu chí tự động và một nhập tay, xếp loại A–D; là tham số cấu hình (kiểm hợp lệ)', () => {
    expect(DEFAULT_EVAL_CONFIG.tieuChi.reduce((s, t) => s + t.trongSoPhanVan, 0)).toBe(10_000);
    expect(DEFAULT_EVAL_CONFIG.tieuChi.map((t) => [t.ma, t.trongSoPhanVan, t.kieu, t.chiSo ?? null])).toEqual([
      ['CHAT_LUONG', 3500, 'TU_DONG', 'NCR_DIEM'], ['TIEN_DO', 3000, 'TU_DONG', 'MOC_TRE_DIEM'], ['AN_TOAN', 2000, 'TU_DONG', 'AN_TOAN_DIEM'], ['HO_SO', 1500, 'NHAP_TAY', null],
    ]);
    expect(evalConfigProblems(DEFAULT_EVAL_CONFIG)).toEqual([]);
    const bad = { ...DEFAULT_EVAL_CONFIG, tieuChi: DEFAULT_EVAL_CONFIG.tieuChi.map((t, i) => (i === 0 ? { ...t, trongSoPhanVan: 3000, quyDoi: { heSo: { KHONG_CO: 1 } } } : t)) };
    const problems = evalConfigProblems(bad);
    expect(problems[0]).toMatch(/Tổng trọng số phải bằng 10.000/);
    expect(problems.some((p) => /KHONG_CO/.test(p))).toBe(true);
  });

  it('TC M31 số 8 — quy đổi chỉ số → điểm theo hệ số cấu hình, chặn dưới 1 (điểm theo phần trăm, không số thực)', () => {
    const ncr = DEFAULT_EVAL_CONFIG.tieuChi[0]!.quyDoi!.heSo;
    expect(indicatorScore({ NHE: 1, TRUNG_BINH: 1, NGHIEM_TRONG: 1, QUA_HAN: 2, TRA_LAI: 1 }, ncr)).toBe(175);
    expect(indicatorScore({ NGHIEM_TRONG: 5 }, ncr)).toBe(100);
    expect(indicatorScore({}, ncr)).toBe(500);
    const moc = DEFAULT_EVAL_CONFIG.tieuChi[1]!.quyDoi!.heSo;
    expect(indicatorScore({ SO_MOC_TRE: 2, SO_NGAY_TRE: 36 }, moc)).toBe(220);
  });

  it('TC M31 số 9 — chia lại trọng số theo tỷ lệ khi thiếu số liệu, tổng vẫn 10.000, phần dư vào tiêu chí lớn nhất', () => {
    expect(redistributeWeights([{ weight: 3500, excluded: false }, { weight: 3000, excluded: false }, { weight: 2000, excluded: true }, { weight: 1500, excluded: false }])).toEqual([4375, 3750, 0, 1875]);
    expect(redistributeWeights([{ weight: 3500, excluded: false }, { weight: 3000, excluded: true }, { weight: 2000, excluded: true }, { weight: 1500, excluded: false }])).toEqual([7000, 0, 0, 3000]);
    const odd = redistributeWeights([{ weight: 3333, excluded: false }, { weight: 3333, excluded: false }, { weight: 3334, excluded: true }]);
    expect(odd.reduce((s, w) => s + w, 0)).toBe(10_000);
    expect(odd).toEqual([5000, 5000, 0]);
    const three = redistributeWeights([{ weight: 1000, excluded: false }, { weight: 2000, excluded: false }, { weight: 4000, excluded: false }, { weight: 3000, excluded: true }]);
    expect(three.reduce((s, w) => s + w, 0)).toBe(10_000);
    expect(three).toEqual([1429, 2857, 5714, 0]);
  });

  it('TC M31 số 9 — điểm tổng làm tròn 2 chữ số nửa lên; xếp loại theo bảng; điểm đối tác là trung bình làm tròn nửa lên', () => {
    expect(totalScore([{ score: 425, weight: 5000 }, { score: 300, weight: 5000 }])).toBe(363);
    expect(totalScore([{ score: 425, weight: 7000 }, { score: 500, weight: 3000 }])).toBe(448);
    expect(gradeOf(DEFAULT_EVAL_CONFIG.xepLoai, 450)).toBe('A');
    expect(gradeOf(DEFAULT_EVAL_CONFIG.xepLoai, 449)).toBe('B');
    expect(gradeOf(DEFAULT_EVAL_CONFIG.xepLoai, 249)).toBe('D');
    expect(lowestGrade(DEFAULT_EVAL_CONFIG.xepLoai)).toBe('D');
    expect(partnerAverage([257, 448])).toBe(353);
    expect(partnerAverage([])).toBeNull();
    expect(parseScore('4,25')).toBe(425);
    expect(parseScore(5)).toBe(500);
    expect(parseScore('0.5')).toBeNull();
    expect(parseScore('5.5')).toBeNull();
  });

  it('cấu hình có hiệu lực từ ngày: lấy phiên bản có ngày hiệu lực lớn nhất ≤ ngày cuối kỳ; chưa có phiên bản → mặc định (0)', () => {
    const v1 = { ...DEFAULT_EVAL_CONFIG, phienBan: 1, hieuLucTu: '2026-07-01', xepLoai: [{ ten: 'Tốt', tuDiem: 400 }, { ten: 'Kém', tuDiem: 0 }] };
    const v2 = { ...DEFAULT_EVAL_CONFIG, phienBan: 2, hieuLucTu: '2027-01-01', ky: 'THANG' as const };
    const value = { phienBan: [v2, v1, { phienBan: 'sai' }] };
    expect(evalConfigAt(value, '2026-06-30').phienBan).toBe(0);
    expect(evalConfigAt(value, '2026-12-31')).toMatchObject({ phienBan: 1, xepLoai: [{ ten: 'Tốt', tuDiem: 400 }, { ten: 'Kém', tuDiem: 0 }] });
    expect(evalConfigAt(value, '2027-03-01')).toMatchObject({ phienBan: 2, ky: 'THANG' });
    expect(evalConfigAt(undefined, '2026-12-31').phienBan).toBe(0);
  });

  it('kỳ đánh giá: nhãn quý/tháng/năm và kỳ vừa qua của tiến trình đầu kỳ', () => {
    expect(previousPeriod('QUY', '2027-01-05')).toMatchObject({ label: '2026-Q4' });
    expect(iso(previousPeriod('QUY', '2027-01-05').from)).toBe('2026-10-01');
    expect(iso(previousPeriod('QUY', '2027-01-05').to)).toBe('2026-12-31');
    expect(previousPeriod('THANG', '2026-03-10').label).toBe('2026-02');
    expect(iso(previousPeriod('THANG', '2026-03-10').to)).toBe('2026-02-28');
    expect(previousPeriod('NAM', '2027-01-01').label).toBe('2026');
    expect(periodFromLabel('QUY', '2026-Q3')?.label).toBe('2026-Q3');
    expect(periodFromLabel('QUY', '2026-Q5')).toBeNull();
  });

  it('M14 loại DANH_GIA_THAU_PHU: mặc định một bậc giám đốc dự án; quyền mới theo bảng docs/64 mục 5', () => {
    expect(DOC_TYPES).toContain('DANH_GIA_THAU_PHU');
    expect(DEFAULT_TIERS.DANH_GIA_THAU_PHU).toEqual([{ bac: 1, dieuKien: [], cap: [expect.objectContaining({ cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN' })] }]);
    expect(DOC_TYPE_DEFS.DANH_GIA_THAU_PHU).toMatchObject({ quyenXemTien: 'XEM_DON_GIA_GIAO_THAU' });
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toContain('THAU_PHU_DANH_GIA');
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toEqual(expect.arrayContaining(['THAU_PHU_DANH_GIA', 'THAU_PHU_DANH_GIA_XEM']));
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toEqual(expect.arrayContaining(['THAU_PHU_DANH_GIA_XEM', 'THAU_PHU_DANH_GIA_CAU_HINH']));
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).toContain('THAU_PHU_DANH_GIA_XEM');
    expect(ROLE_PERMISSIONS.PHONG_KE_HOACH).toContain('THAU_PHU_DANH_GIA_XEM');
    expect(ROLE_PERMISSIONS.THAU_PHU).not.toContain('THAU_PHU_DANH_GIA_XEM');
  });
});

type Line = { id: string; ma: string; trongSoGoc: number; trongSoDung: number; coSoLieu: boolean; soDem: Record<string, number> | null; diemMayTinh: string | null; diemDieuChinh: string | null; diemNhapTay: string | null; diemDung: string | null; biDieuChinh: boolean; lyDoDieuChinh: string | null };
type Evaluation = { id: string; trangThai: string; ky: string | null; tuNgay: string; denNgay: string; phienBanCauHinh: number; diemTong: string | null; xepLoai: string | null; laSoChup: boolean; tuDong: boolean; tieuChiBiBo: { ma: string }[]; coDieuChinh: boolean; dong: Line[]; nguoiLapId: string | null };

describe.skipIf(!hasDatabase)('M31-8: đánh giá thầu phụ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let quietProjectId: string;
  let admin: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let accountant: TestUser;
  let editor: TestUser;
  let subA: TestUser;
  let partnerA: string;
  let partnerB: string;
  let selfId: string;
  let contractC: string;
  let contractC2: string;
  let contractC3: string;
  let seq = 0;
  let q4Id: string;
  const ncrIds: Record<string, string> = {};

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const vn = (d: string) => new Date(`${d}T10:00:00+07:00`);
  const subcontract = async (project: string, partner: string, signed = '2026-06-01') =>
    (await t.prisma.contract.create({ data: { projectId: project, direction: 'GIAO_THAU', number: uniq('HĐGT'), signedDate: new Date(`${signed}T00:00:00Z`), partyAId: selfId, partyBId: partner, value: 2_000_000_000n } })).id;
  const ncr = async (key: string, o: { project?: string; partner: string; severity: 'NHE' | 'TRUNG_BINH' | 'NGHIEM_TRONG'; opened: string; due: string; closed?: string; status?: 'MO' | 'DONG' | 'HUY'; contractId?: string | null }) => {
    const project = o.project ?? projectId;
    seq += 1;
    const issue = await t.prisma.siteIssue.create({
      data: {
        projectId: project, seq, number: `TT-${String(seq).padStart(4, '0')}`, kind: 'CHAT_LUONG', severity: o.severity, title: `NCR giả lập ${key}`, location: 'Trụ T1', responsibleName: 'Thầu phụ giả lập',
        responsiblePartnerId: o.partner, dueDate: new Date(`${o.due}T00:00:00Z`), status: o.status ?? (o.closed ? 'DONG' : 'MO'), closedAt: o.closed ? vn(o.closed) : null, createdAt: vn(o.opened), createdById: chief.id,
      },
    });
    const n = await t.prisma.nonConformance.create({ data: { siteIssueId: issue.id, projectId: project, seq, number: `NCR-${String(seq).padStart(4, '0')}`, detectedBy: 'KIEM_TRA_NOI_BO', handlerUserId: chief.id, contractId: o.contractId ?? null } });
    ncrIds[key] = n.id;
    return n.id;
  };
  const milestone = (contractId: string, code: string, base: string, actual: string | null, project = projectId) =>
    t.prisma.contractMilestone.create({ data: { projectId: project, contractId, code, name: `Mốc ${code} (giả lập)`, kind: 'TRUNG_GIAN', baseDate: new Date(`${base}T00:00:00Z`), actualDate: actual ? new Date(`${actual}T00:00:00Z`) : null } });
  const line = (e: Evaluation, ma: string) => e.dong.find((l) => l.ma === ma)!;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (đánh giá thầu phụ M31-8)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M31-8)');
    quietProjectId = await createProject(t.prisma, 'Dự án giả lập chưa dùng phân hệ an toàn (M31-8)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }, { role: 'GIAM_DOC_DU_AN', projectId: quietProjectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }, { role: 'CHI_HUY_TRUONG', projectId: quietProjectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    selfId = (await createPartner(t.prisma, 'Công ty giả lập (M31-8)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    partnerA = (await createPartner(t.prisma, 'Thầu phụ giả lập A (M31-8)', ['THAU_PHU'])).id;
    partnerB = (await createPartner(t.prisma, 'Thầu phụ giả lập B (M31-8)', ['THAU_PHU'])).id;
    const ext = await t.prisma.user.create({ data: { username: uniq('ngoai'), fullName: 'Thầu phụ giả lập A', passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, partnerId: partnerA, roles: { create: [{ role: 'THAU_PHU' as Role, projectId }] } } });
    subA = { id: ext.id, token: issueToken(ext.id) };

    contractC = await subcontract(projectId, partnerA);
    contractC2 = await subcontract(projectId, partnerA);
    contractC3 = await subcontract(quietProjectId, partnerB);
    const otherC = await subcontract(otherProjectId, partnerA);

    // NCR — bảng tính tay kỳ 2026-Q4 của hợp đồng C (đối tác A, dự án chính):
    //   mở trong kỳ: n1 NHE, n2 TRUNG_BINH (quá hạn chưa đóng), n3 NGHIEM_TRONG (đóng trước hạn) → NHE 1, TB 1, NT 1
    //   quá hạn chưa đóng tại cuối kỳ: n2, n8 (mở từ quý trước) → QUA_HAN 2; kiểm tra lại KHONG_DAT của n1 trong kỳ → TRA_LAI 1
    //   không tính: n4 (hợp đồng khác), n5 (đối tác khác), n6 (dự án khác), n7 (đã hủy)
    await ncr('n1', { partner: partnerA, severity: 'NHE', opened: '2026-10-05', due: '2026-10-30', closed: '2026-10-20', contractId: contractC });
    await ncr('n2', { partner: partnerA, severity: 'TRUNG_BINH', opened: '2026-10-10', due: '2026-10-20' });
    await ncr('n3', { partner: partnerA, severity: 'NGHIEM_TRONG', opened: '2026-11-01', due: '2026-11-15', closed: '2026-11-10' });
    await ncr('n4', { partner: partnerA, severity: 'NHE', opened: '2026-11-20', due: '2026-11-25', contractId: contractC2 });
    await ncr('n5', { partner: partnerB, severity: 'NHE', opened: '2026-10-15', due: '2026-10-16' });
    await ncr('n6', { project: otherProjectId, partner: partnerA, severity: 'NGHIEM_TRONG', opened: '2026-10-15', due: '2026-10-16', contractId: otherC });
    await ncr('n7', { partner: partnerA, severity: 'NGHIEM_TRONG', opened: '2026-10-18', due: '2026-10-19', status: 'HUY' });
    await ncr('n8', { partner: partnerA, severity: 'NHE', opened: '2026-09-01', due: '2026-09-15' });
    await t.prisma.nonConformanceVerification.create({ data: { nonConformanceId: ncrIds.n1!, projectId, verifiedById: director.id, verifiedAt: vn('2026-10-08'), result: 'KHONG_DAT', note: 'Chưa đạt (giả lập)' } });

    // Mốc của C: M1 gốc 10/10 gia hạn đã chấp thuận +10 ngày → hiện hành 20/10, đạt 25/10 → trễ 5 ngày (theo ngày GỐC là 15 ngày);
    // M2 hiện hành 30/11 chưa đạt → trễ đến cuối kỳ 31 ngày; M3 đạt sớm; M4 ngoài kỳ. → SO_MOC_TRE 2, SO_NGAY_TRE 36.
    const m1 = await milestone(contractC, 'M1', '2026-10-10', '2026-10-25');
    await milestone(contractC, 'M2', '2026-11-30', null);
    await milestone(contractC, 'M3', '2026-12-15', '2026-12-10');
    await milestone(contractC, 'M4', '2027-02-01', null);
    const change = await t.prisma.contractChange.create({
      data: { projectId, contractId: contractC, seq: 1, number: 'GH-0001', kind: 'GIA_HAN', title: 'Gia hạn mốc M1 (giả lập)', origin: 'DIEU_KIEN_HIEN_TRUONG', eventDate: new Date('2026-09-20T00:00:00Z'), status: 'CHAP_THUAN', isSubcontract: true, proposedDays: 10, decisionDate: new Date('2026-10-05T00:00:00Z') },
    });
    await t.prisma.contractChangeTimeLine.create({ data: { projectId, changeId: change.id, milestoneId: m1.id, days: 10, approvedDays: 10 } });

    // An toàn của đối tác A trong kỳ: 1 tồn tại AN_TOAN, 1 sự cố TRUNG_BINH (sự cố NHE và sự cố của đối tác B không tính).
    seq += 1;
    await t.prisma.siteIssue.create({ data: { projectId, seq, number: `TT-${String(seq).padStart(4, '0')}`, kind: 'AN_TOAN', severity: 'NHE', title: 'Thiếu lan can (giả lập)', location: 'Sàn tầng 2', responsibleName: 'Thầu phụ A', responsiblePartnerId: partnerA, dueDate: new Date('2026-11-10T00:00:00Z'), createdAt: vn('2026-11-05') } });
    const event = (n: number, partner: string, severity: 'NHE' | 'TRUNG_BINH' | 'NGHIEM_TRONG', at: string) =>
      t.prisma.safetyEvent.create({ data: { projectId, seq: n, number: `SC-000${n}`, kind: 'SUYT_XAY_RA', severity, occurredAt: vn(at), description: `Sự cố giả lập ${n}`, partnerId: partner, reporterId: chief.id, syncKey: uniq('sc') } });
    await event(1, partnerA, 'TRUNG_BINH', '2026-11-12');
    await event(2, partnerA, 'NHE', '2026-11-13');
    await event(3, partnerB, 'NGHIEM_TRONG', '2026-11-14');

    // Dự án yên tĩnh (C3, đối tác B): một mốc đạt đúng hạn trong kỳ, không có gì về an toàn.
    await milestone(contractC3, 'M1', '2026-11-15', '2026-11-15', quietProjectId);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M31 số 9 — tiến trình đầu kỳ sinh nháp kỳ vừa qua cho mỗi hợp đồng giao thầu còn hiệu lực, chạy hai lần vẫn đúng một bản; nhắc người đánh giá', async () => {
    const first = await call('post', chief, '/thau-phu/danh-gia/sinh-nhap', { ngay: '2027-01-05', duAnId: projectId }, 201);
    expect(first).toMatchObject({ ky: '2026-Q4', tuNgay: '2026-10-01', denNgay: '2026-12-31', phienBanCauHinh: 0, daSinh: 2 });
    const again = await call('post', chief, '/thau-phu/danh-gia/sinh-nhap', { ngay: '2027-01-06', duAnId: projectId }, 201);
    expect(again.daSinh).toBe(0);
    expect(await t.prisma.subcontractorEvaluation.count({ where: { contractId: contractC, periodKey: '2026-Q4' } })).toBe(1);
    expect(await t.prisma.subcontractorEvaluation.count({ where: { projectId } })).toBe(2);
    const draft = await t.prisma.subcontractorEvaluation.findFirstOrThrow({ where: { contractId: contractC, periodKey: '2026-Q4' }, include: { lines: true } });
    expect(draft).toMatchObject({ status: 'NHAP', autoGenerated: true, createdById: null, partnerId: partnerA, configVersion: 0 });
    expect(draft.lines).toHaveLength(4);
    q4Id = draft.id;
    expect(await t.prisma.reminderNotification.count({ where: { userId: chief.id, kind: 'DANH_GIA_THAU_PHU', entityId: q4Id } })).toBe(1);
    // Chạy cho cả công ty cần quyền cấu hình; kế toán không có quyền.
    await call('post', chief, '/thau-phu/danh-gia/sinh-nhap', { ngay: '2027-01-05' }, 403);
    await call('post', accountant, '/thau-phu/danh-gia/sinh-nhap', { ngay: '2027-01-05', duAnId: projectId }, 403);
    // Lập tay trùng kỳ bị từ chối.
    await call('post', chief, `/hop-dong/${contractC}/danh-gia-thau-phu`, { loai: 'DINH_KY', ky: '2026-Q4' }, 409);
  });

  it('TC M31 số 8 — ba chỉ số khớp bảng tính tay (NCR theo mức, quá hạn, trả lại; mốc trễ theo ngày hiện hành sau gia hạn; an toàn); bấm số ra đúng danh sách bản ghi', async () => {
    const e = (await call('get', chief, `/danh-gia-thau-phu/${q4Id}`, undefined, 200)) as Evaluation;
    expect(e.laSoChup).toBe(false);
    expect(line(e, 'CHAT_LUONG')).toMatchObject({ coSoLieu: true, soDem: { NHE: 1, TRUNG_BINH: 1, NGHIEM_TRONG: 1, QUA_HAN: 2, TRA_LAI: 1 }, diemMayTinh: '1.75' });
    expect(line(e, 'TIEN_DO')).toMatchObject({ coSoLieu: true, soDem: { SO_MOC_TRE: 2, SO_NGAY_TRE: 36 }, diemMayTinh: '2.20' });
    expect(line(e, 'AN_TOAN')).toMatchObject({ coSoLieu: true, soDem: { TON_TAI_AN_TOAN: 1, SU_CO: 1 }, diemMayTinh: '3.50' });
    expect(e.dong.map((l) => l.trongSoDung)).toEqual([3500, 3000, 2000, 1500]);
    expect(e.diemTong).toBeNull(); // chưa chấm điểm nhập tay
    const rec = await call('get', chief, `/danh-gia-thau-phu/${q4Id}/dong/${line(e, 'CHAT_LUONG').id}/ban-ghi`, undefined, 200);
    const byGroup = (g: string) => (rec.banGhi as { id: string; nhom: string }[]).filter((r) => r.nhom === g).map((r) => r.id).sort();
    expect(byGroup('MO_TRONG_KY')).toEqual([ncrIds.n1, ncrIds.n2, ncrIds.n3].sort());
    expect(byGroup('QUA_HAN')).toEqual([ncrIds.n2, ncrIds.n8].sort());
    expect(byGroup('TRA_LAI')).toEqual([ncrIds.n1]);
    const moc = await call('get', chief, `/danh-gia-thau-phu/${q4Id}/dong/${line(e, 'TIEN_DO').id}/ban-ghi`, undefined, 200);
    expect((moc.banGhi as { so: string; nhom: string; soNgayTre: number }[]).map((m) => [m.so, m.nhom, m.soNgayTre])).toEqual([['M1', 'MOC_TRE', 5], ['M2', 'MOC_TRE', 31], ['M3', 'DUNG_HAN', 0]]);
  });

  it('TC M31 số 9 — điều chỉnh bắt buộc lý do và giữ điểm máy tính; điểm tổng, xếp loại; chụp số khi trình; người lập không tự duyệt; trả lại chụp lại', async () => {
    const e0 = (await call('get', chief, `/danh-gia-thau-phu/${q4Id}`, undefined, 200)) as Evaluation;
    const ids = Object.fromEntries(e0.dong.map((l) => [l.ma, l.id]));
    // Kế toán không lập được; tiêu chí tự động không nhập tay; điều chỉnh thiếu lý do bị từ chối.
    await call('put', accountant, `/danh-gia-thau-phu/${q4Id}`, { nhanXet: 'x' }, 403);
    await call('put', chief, `/danh-gia-thau-phu/${q4Id}`, { dong: [{ dongId: ids.CHAT_LUONG, diemNhapTay: 4 }] }, 400);
    expect((await call('put', chief, `/danh-gia-thau-phu/${q4Id}`, { dong: [{ dongId: ids.CHAT_LUONG, diemDieuChinh: '2.5' }] }, 400)).message).toMatch(/lý do/);
    await call('put', chief, `/danh-gia-thau-phu/${q4Id}`, { dong: [{ dongId: ids.HO_SO, diemNhapTay: '4.5' }] }, 400);
    // Trình khi chưa chấm nhập tay bị từ chối.
    expect((await call('post', chief, `/danh-gia-thau-phu/${q4Id}/trinh-duyet`, {}, 400)).message).toMatch(/Hồ sơ/);
    const adj = (await call('put', chief, `/danh-gia-thau-phu/${q4Id}`, {
      nhanXet: 'Nhiều NCR, chậm mốc (giả lập)', deXuat: 'KHONG_HOP_TAC',
      dong: [{ dongId: ids.HO_SO, diemNhapTay: 4 }, { dongId: ids.TIEN_DO, diemDieuChinh: '2.4', lyDoDieuChinh: 'Mốc M2 chậm do chủ đầu tư giao mặt bằng muộn (giả lập)' }],
    }, 200)) as Evaluation;
    expect(line(adj, 'TIEN_DO')).toMatchObject({ diemMayTinh: '2.20', diemDieuChinh: '2.40', biDieuChinh: true, diemDung: '2.40' });
    expect(adj.coDieuChinh).toBe(true);
    // 175×3500 + 240×3000 + 350×2000 + 400×1500 = 2.632.500 → 263,25 → 2,63 (C)
    expect(adj.diemTong).toBe('2.63');
    expect(adj.xepLoai).toBe('C');
    // Bỏ điều chỉnh: 2.572.500 → 257,25 → 2,57.
    const plain = (await call('put', chief, `/danh-gia-thau-phu/${q4Id}`, { dong: [{ dongId: ids.TIEN_DO, diemDieuChinh: null }] }, 200)) as Evaluation;
    expect(line(plain, 'TIEN_DO')).toMatchObject({ diemDieuChinh: null, biDieuChinh: false });
    expect(plain.diemTong).toBe('2.57');

    const submitted = (await call('post', chief, `/danh-gia-thau-phu/${q4Id}/trinh-duyet`, {}, 201)) as Evaluation;
    expect(submitted).toMatchObject({ trangThai: 'CHO_DUYET', laSoChup: true, diemTong: '2.57', xepLoai: 'C' });
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'DANH_GIA_THAU_PHU', docId: q4Id, status: 'DANG_DUYET' } })).toBe(1);
    await call('put', chief, `/danh-gia-thau-phu/${q4Id}`, { nhanXet: 'sửa' }, 409);

    // Đổi số gốc sau khi trình: thêm một NCR nghiêm trọng trong kỳ → bản đã trình không đổi, danh sách bản ghi lấy từ ảnh chụp.
    await ncr('n9', { partner: partnerA, severity: 'NGHIEM_TRONG', opened: '2026-12-01', due: '2026-12-31' });
    const still = (await call('get', director, `/danh-gia-thau-phu/${q4Id}`, undefined, 200)) as Evaluation;
    expect(line(still, 'CHAT_LUONG')).toMatchObject({ soDem: { NGHIEM_TRONG: 1 }, diemMayTinh: '1.75' });
    expect(still.diemTong).toBe('2.57');
    const snap = await call('get', director, `/danh-gia-thau-phu/${q4Id}/dong/${ids.CHAT_LUONG}/ban-ghi`, undefined, 200);
    expect(snap.laSoChup).toBe(true);
    expect((snap.banGhi as { id: string }[]).some((r) => r.id === ncrIds.n9)).toBe(false);

    // Người trình không tự duyệt; trả lại → TRA_LAI, trình lần sau chụp lại số mới.
    await call('post', chief, `/danh-gia-thau-phu/${q4Id}/duyet`, {}, 403);
    const returned = (await call('post', director, `/danh-gia-thau-phu/${q4Id}/tra-lai`, { lyDo: 'Xem lại NCR mới (giả lập)' }, 201)) as Evaluation;
    expect(returned).toMatchObject({ trangThai: 'TRA_LAI', laSoChup: false });
    expect(line(returned, 'CHAT_LUONG')).toMatchObject({ soDem: { NGHIEM_TRONG: 2 }, diemMayTinh: '1.00' });
    expect(line(returned, 'HO_SO').diemNhapTay).toBe('4.00');
    // Lấy lại số cũ cho phần sau: hủy NCR n9.
    await t.prisma.siteIssue.update({ where: { id: (await t.prisma.nonConformance.findUniqueOrThrow({ where: { id: ncrIds.n9! } })).siteIssueId }, data: { status: 'HUY' } });
    await call('post', chief, `/danh-gia-thau-phu/${q4Id}/trinh-duyet`, {}, 201);
    const approved = (await call('post', director, `/danh-gia-thau-phu/${q4Id}/duyet`, {}, 201)) as Evaluation;
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET', diemTong: '2.57', xepLoai: 'C' });
  });

  it('TC M31 số 9 — thiếu số liệu an toàn: trọng số chia lại theo tỷ lệ, tổng vẫn 10.000, ghi rõ tiêu chí bị bỏ', async () => {
    const e = (await call('post', chief, `/hop-dong/${contractC3}/danh-gia-thau-phu`, { loai: 'DINH_KY', ky: '2026-Q4' }, 201)) as Evaluation;
    expect(e.tieuChiBiBo.map((x) => x.ma)).toEqual(['AN_TOAN']);
    expect(line(e, 'AN_TOAN')).toMatchObject({ coSoLieu: false, trongSoGoc: 2000, trongSoDung: 0, diemDung: null });
    expect(e.dong.map((l) => l.trongSoDung)).toEqual([4375, 3750, 0, 1875]);
    expect(e.dong.reduce((s, l) => s + l.trongSoDung, 0)).toBe(10_000);
    const filled = (await call('put', chief, `/danh-gia-thau-phu/${e.id}`, { dong: [{ dongId: line(e, 'HO_SO').id, diemNhapTay: 3 }] }, 200)) as Evaluation;
    // 500×4375 + 500×3750 + 300×1875 = 4.625.000 → 462,5 → 4,63 (nửa lên) → A
    expect(filled).toMatchObject({ diemTong: '4.63', xepLoai: 'A' });
    const submitted = (await call('post', chief, `/danh-gia-thau-phu/${e.id}/trinh-duyet`, {}, 201)) as Evaluation;
    expect(submitted.dong.map((l) => l.trongSoDung)).toEqual([4375, 3750, 0, 1875]);
    expect(await t.prisma.subcontractorEvaluationLine.findFirstOrThrow({ where: { evaluationId: e.id, criterionCode: 'AN_TOAN' } })).toMatchObject({ noData: true, usedWeightBp: 0 });
  });

  it('TC M31 số 10 — điểm đối tác = trung bình N bản đã duyệt gần nhất; cảnh báo khi đề xuất không hợp tác; chưa có bản → "chưa đánh giá"; form hợp đồng giao thầu vẫn lưu được', async () => {
    // Kỳ 2026-Q3 của C: n8 NHE mở 01/09, quá hạn cuối kỳ → 425; không có mốc, không có số liệu an toàn → chia 7000/3000; nhập tay 5 → 447,5 → 4,48.
    const q3 = (await call('post', chief, `/hop-dong/${contractC}/danh-gia-thau-phu`, { loai: 'DINH_KY', ky: '2026-Q3' }, 201)) as Evaluation;
    expect(q3.tieuChiBiBo.map((x) => x.ma).sort()).toEqual(['AN_TOAN', 'TIEN_DO']);
    await call('put', chief, `/danh-gia-thau-phu/${q3.id}`, { dong: [{ dongId: line(q3, 'HO_SO').id, diemNhapTay: 5 }] }, 200);
    expect((await call('post', chief, `/danh-gia-thau-phu/${q3.id}/trinh-duyet`, {}, 201)).diemTong).toBe('4.48');
    await call('post', director, `/danh-gia-thau-phu/${q3.id}/duyet`, {}, 201);

    const score = await call('get', editor, `/doi-tac/${partnerA}/danh-gia-thau-phu`, undefined, 200);
    // (257 + 448) / 2 = 352,5 → 3,53 → B; bản gần nhất (Q4) đề xuất không hợp tác → cảnh báo vàng.
    expect(score).toMatchObject({ chuaDanhGia: false, diem: '3.53', xepLoai: 'B', soBan: 2, ngayGanNhat: '2026-12-31', deXuatGanNhat: 'KHONG_HOP_TAC', laLoaiThap: false, batBuocLyDoKhiChonLoaiThap: false });
    expect(score.canhBao).toMatch(/không hợp tác/);
    const [a, b] = await call('get', editor, `/thau-phu/goi-y?doiTacIds=${partnerA},${partnerB}`, undefined, 200);
    expect(a).toMatchObject({ doiTacId: partnerA, diem: '3.53' });
    expect(b).toMatchObject({ doiTacId: partnerB, chuaDanhGia: true, diem: null, xepLoai: null, canhBao: null });

    // Form hợp đồng giao thầu: chọn thầu phụ có cảnh báo vẫn lưu được (không chặn).
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M31-8)', ['CHU_DAU_TU']);
    const parent = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐNT'), ngayKy: '2026-05-01', benGiaoId: investor.id, benNhanId: selfId, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần giả lập', loaiGia: 'DON_GIA_CO_DINH' }] });
    await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', hopDongChaId: parent.id, so: uniq('HĐGT'), ngayKy: '2027-01-10', benGiaoId: selfId, benNhanId: partnerA, giaTri: '800000000', phan: [{ ma: 'P1', ten: 'Phần giả lập', loaiGia: 'DON_GIA_CO_DINH' }] });

    // Thầu phụ (tài khoản ngoài) không gọi được API đánh giá; kế toán không có quyền xem.
    await call('get', subA, `/danh-gia-thau-phu/${q4Id}`, undefined, 403);
    await call('get', subA, `/doi-tac/${partnerA}/danh-gia-thau-phu`, undefined, 403);
    await call('get', subA, `/thau-phu/goi-y?doiTacIds=${partnerA}`, undefined, 403);
    await call('get', accountant, `/danh-gia-thau-phu/${q4Id}`, undefined, 403);
    await call('get', accountant, `/thau-phu/goi-y?doiTacIds=${partnerA}`, undefined, 403);
  });

  it('cấu hình có hiệu lực: chỉ người có quyền cấu hình thêm phiên bản; kiểm tổng trọng số; bản đánh giá ghi phiên bản hiệu lực tại ngày cuối kỳ', async () => {
    const body = { ...DEFAULT_EVAL_CONFIG, hieuLucTu: '2030-01-01', xepLoai: [{ ten: 'Đạt', tuDiem: 300 }, { ten: 'Không đạt', tuDiem: 0 }] };
    await call('put', director, '/cau-hinh/danh-gia-thau-phu', body, 403);
    const wrong = await call('put', admin, '/cau-hinh/danh-gia-thau-phu', { ...body, tieuChi: body.tieuChi.slice(0, 3) }, 400);
    expect(JSON.stringify(wrong)).toMatch(/10.000/);
    expect(await call('put', admin, '/cau-hinh/danh-gia-thau-phu', body, 200)).toMatchObject({ phienBan: 1, hieuLucTu: '2030-01-01' });
    const cfg = await call('get', director, '/cau-hinh/danh-gia-thau-phu', undefined, 200);
    expect(cfg.hienHanh.phienBan).toBe(0);
    expect(cfg.phienBan).toHaveLength(1);
    const future = (await call('post', chief, `/hop-dong/${contractC}/danh-gia-thau-phu`, { loai: 'DINH_KY', ky: '2030-Q1' }, 201)) as Evaluation;
    expect(future.phienBanCauHinh).toBe(1);
    const old = (await call('get', chief, `/danh-gia-thau-phu/${q4Id}`, undefined, 200)) as Evaluation;
    expect(old.phienBanCauHinh).toBe(0);
  });

  it('kết thúc hợp đồng: tiến trình nhắc lập bản KET_THUC_HOP_DONG; bản này tính từ ngày hiệu lực đến ngày kết thúc, mỗi hợp đồng một bản', async () => {
    await t.prisma.contract.update({ where: { id: contractC2 }, data: { endedAt: new Date('2026-12-20T00:00:00Z') } });
    const run = await call('post', chief, '/thau-phu/danh-gia/sinh-nhap', { ngay: '2027-01-07', duAnId: projectId }, 201);
    expect(run.canLapKetThuc).toEqual([contractC2]);
    expect(await t.prisma.reminderNotification.count({ where: { userId: chief.id, key: `DANH_GIA_THAU_PHU_KET_THUC:${contractC2}` } })).toBe(1);
    const end = (await call('post', chief, `/hop-dong/${contractC2}/danh-gia-thau-phu`, { loai: 'KET_THUC_HOP_DONG' }, 201)) as Evaluation;
    expect(end).toMatchObject({ ky: null, tuNgay: '2026-06-01', denNgay: '2026-12-20' });
    // n4 (hợp đồng C2, NHE, chưa đóng, hạn 25/11) tính cho C2.
    expect(line(end, 'CHAT_LUONG').soDem).toMatchObject({ NHE: 2, QUA_HAN: 3 });
    await call('post', chief, `/hop-dong/${contractC2}/danh-gia-thau-phu`, { loai: 'KET_THUC_HOP_DONG' }, 409);
    expect((await call('post', chief, '/thau-phu/danh-gia/sinh-nhap', { ngay: '2027-01-08', duAnId: projectId }, 201)).canLapKetThuc).toEqual([]);
  });
});

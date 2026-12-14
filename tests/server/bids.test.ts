// M17-2 (docs/51 mục M17.3, M17.4, M17.5, M17.7, mục 8; BID-01, BID-03; PL-13, PL-42, PL-56 — đề xuất, CHUA-DOI-CHIEU): cơ hội dự thầu,
// cảnh báo khi trình quyết định tham gia (bài bắt buộc M17 số 2), chuyển gói trúng thành dự án đúng một lần (số 3 — phần dự án, gói thầu,
// hợp đồng nháp, liên danh; BOQ nháp và dự toán nháp từ giá dự thầu là việc M17-2b), hồ sơ nộp không sửa không xóa (số 6), bảo lãnh dự thầu
// không có dự án vào sổ bảo lãnh và trừ hạn mức ngân hàng, nhắc hạn nộp 7, 3, 1 ngày (số 8). Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GUARDED_RELATIONS } from '../../app/server/src/access/project-scope.js';
import { DEFAULT_TIERS } from '../../app/server/src/approvals/approval-doc-types.js';
import {
  bidConfigOf,
  closingDay,
  decisionWarnings,
  DEFAULT_BID_CONFIG,
  deadlineLevel,
  EMPTY_REQUIREMENTS,
  JvPlanInput,
  requiredSecurityUntil,
  splitJvValue,
  statusProblem,
  type WarningFacts,
} from '../../app/server/src/bidding/bid-calc.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TR = 1_000_000n;
const ymd = (x: Date) => x.toISOString().slice(0, 10);
const addDays = (x: Date, n: number) => new Date(x.getTime() + n * 86_400_000);

describe('M17-2: hàm thuần của cơ hội dự thầu', () => {
  const base: WarningFacts = {
    deadline: new Date('2026-12-15T02:00:00.000Z'), // 09:00 giờ Việt Nam ngày 15/12/2026
    requirements: { ...EMPTY_REQUIREMENTS, chungChi: ['NANG_LUC', 'HE_THONG'], hopDongTuongTu: { loaiCongTrinh: ['CAU'], soLuong: 2, theoGiaTri: 'PHAN_368' } },
    securityAmount: 500n * TR,
    securityValidityDays: 30,
    certificates: [{ type: 'NANG_LUC', expiryDate: d('2026-12-10') }],
    certificateTypeName: (c) => `Loại ${c}`,
    similarCount: 1,
    guarantees: [{ amount: 500n * TR, expiryDate: d('2027-01-10'), bankId: 'nh1', bankName: 'Ngân hàng giả lập 1' }],
    creditRemaining: [{ bankId: 'nh1', bankName: 'Ngân hàng giả lập 1', remaining: -100n * TR }],
  };

  it('M17 số 2: thiếu chứng chỉ, chứng chỉ hết hạn trước ngày đóng thầu, thiếu hợp đồng tương tự, bảo lãnh hết hạn trước hạn yêu cầu, vượt hạn mức → cảnh báo', () => {
    const w = decisionWarnings(base);
    expect(w.map((x) => x.ma)).toEqual(['CHUNG_CHI_HET_HAN', 'CHUNG_CHI_THIEU', 'HOP_DONG_TUONG_TU', 'BAO_LANH_HET_HAN', 'HAN_MUC_NGAN_HANG']);
    expect(w[0]!.noiDung).toContain('15/12/2026');
    expect(w[3]!.noiDung).toContain('14/01/2027'); // 15/12/2026 + 30 ngày
    // Đủ hết thì không cảnh báo.
    const ok = decisionWarnings({
      ...base,
      certificates: [{ type: 'NANG_LUC', expiryDate: d('2026-12-15') }, { type: 'HE_THONG', expiryDate: null }],
      similarCount: 2,
      guarantees: [{ amount: 500n * TR, expiryDate: d('2027-01-14'), bankId: 'nh1', bankName: 'NH' }],
      creditRemaining: [{ bankId: 'nh1', bankName: 'NH', remaining: 0n }],
    });
    expect(ok).toEqual([]);
    // Chưa có bảo lãnh: cảnh báo chưa có; không ngân hàng nào đủ hạn mức (chưa đặt hạn mức không tính là đủ).
    const none = decisionWarnings({ ...base, requirements: EMPTY_REQUIREMENTS, guarantees: [], creditRemaining: [{ bankId: 'a', bankName: 'A', remaining: 499n * TR }, { bankId: 'b', bankName: 'B', remaining: null }] });
    expect(none.map((x) => x.ma)).toEqual(['BAO_LANH_CHUA_CO', 'HAN_MUC_NGAN_HANG']);
    expect(decisionWarnings({ ...base, requirements: EMPTY_REQUIREMENTS, guarantees: [], creditRemaining: [{ bankId: 'a', bankName: 'A', remaining: 500n * TR }] }).map((x) => x.ma)).toEqual(['BAO_LANH_CHUA_CO']);
    // Bảo lãnh còn hạn nhưng thiếu tiền; không yêu cầu bảo đảm thì không xét bảo lãnh.
    expect(decisionWarnings({ ...base, requirements: EMPTY_REQUIREMENTS, guarantees: [{ amount: 400n * TR, expiryDate: d('2027-02-01'), bankId: 'nh1', bankName: 'NH' }], creditRemaining: [] }).map((x) => x.ma)).toEqual(['BAO_LANH_THIEU_TIEN']);
    expect(decisionWarnings({ ...base, requirements: EMPTY_REQUIREMENTS, securityAmount: null, guarantees: [] })).toEqual([]);
  });

  it('ngày đóng thầu theo giờ Việt Nam; bảo lãnh phải còn hạn tới ngày đóng thầu + số ngày hiệu lực', () => {
    expect(closingDay(new Date('2026-12-14T18:30:00.000Z'))).toEqual(d('2026-12-15')); // 01:30 ngày 15 giờ Việt Nam
    expect(requiredSecurityUntil(new Date('2026-12-15T02:00:00.000Z'), 30)).toEqual(d('2027-01-14'));
    expect(requiredSecurityUntil(new Date('2026-12-15T02:00:00.000Z'), null)).toEqual(d('2026-12-15'));
  });

  it('M17 số 8: nhắc hạn nộp đúng mốc 7, 3, 1 ngày; quá ngày đóng thầu là quá hạn', () => {
    const deadline = new Date('2026-12-15T02:00:00.000Z');
    const m = DEFAULT_BID_CONFIG.mocNhacHanNop;
    expect(m).toEqual([7, 3, 1]);
    expect(deadlineLevel(deadline, d('2026-12-07'), m)).toBeNull(); // còn 8 ngày
    expect(deadlineLevel(deadline, d('2026-12-08'), m)).toEqual({ kind: 'MOC', moc: 7, daysLeft: 7 });
    expect(deadlineLevel(deadline, d('2026-12-11'), m)).toEqual({ kind: 'MOC', moc: 7, daysLeft: 4 });
    expect(deadlineLevel(deadline, d('2026-12-12'), m)).toEqual({ kind: 'MOC', moc: 3, daysLeft: 3 });
    expect(deadlineLevel(deadline, d('2026-12-14'), m)).toEqual({ kind: 'MOC', moc: 1, daysLeft: 1 });
    expect(deadlineLevel(deadline, d('2026-12-15'), m)).toEqual({ kind: 'MOC', moc: 1, daysLeft: 0 });
    expect(deadlineLevel(deadline, d('2026-12-16'), m)).toEqual({ kind: 'QUA_HAN', daysLeft: -1 });
    expect(bidConfigOf({ mocNhacHanNop: [] })).toEqual(DEFAULT_BID_CONFIG);
  });

  it('liên danh dự kiến: tổng đúng 10.000 phần vạn, đúng một thành viên đứng đầu; chia giá trúng không lệch đồng nào, phần lẻ cho thành viên đứng đầu', () => {
    const a = '00000000-0000-4000-8000-00000000000a';
    const b = '00000000-0000-4000-8000-00000000000b';
    const c = '00000000-0000-4000-8000-00000000000c';
    expect(JvPlanInput.safeParse([]).success).toBe(true);
    expect(JvPlanInput.safeParse([{ doiTacId: a, tyLePhanVan: 6000, vaiTro: 'DUNG_DAU' }, { doiTacId: b, tyLePhanVan: 3000, vaiTro: 'THANH_VIEN' }]).success).toBe(false);
    expect(JvPlanInput.safeParse([{ doiTacId: a, tyLePhanVan: 6000, vaiTro: 'THANH_VIEN' }, { doiTacId: b, tyLePhanVan: 4000, vaiTro: 'THANH_VIEN' }]).success).toBe(false);
    const members = [{ doiTacId: a, tyLePhanVan: 3333, vaiTro: 'THANH_VIEN' as const }, { doiTacId: b, tyLePhanVan: 3334, vaiTro: 'DUNG_DAU' as const }, { doiTacId: c, tyLePhanVan: 3333, vaiTro: 'THANH_VIEN' as const }];
    expect(JvPlanInput.safeParse(members).success).toBe(true);
    const split = splitJvValue(100_000_000_001n, members);
    expect(split.reduce((s, m) => s + m.giaTri, 0n)).toBe(100_000_000_001n);
    expect(split[0]!.giaTri).toBe(33_330_000_000n);
    expect(split[1]!.giaTri).toBe(33_340_000_001n);
  });

  it('chuyển trạng thái; quyết định dự thầu mặc định ban giám đốc toàn công ty; quan hệ sang bảo lãnh bị chặn include', () => {
    expect(statusProblem('THEO_DOI', 'TRINH')).toBeNull();
    expect(statusProblem('THAM_GIA', 'TRINH')).toContain('đang theo dõi');
    expect(statusProblem('THEO_DOI', 'NOP')).toContain('quyết định tham gia');
    expect(statusProblem('DA_NOP', 'NOP')).toBeNull();
    expect(statusProblem('TRUNG', 'SUA')).toContain('không sửa');
    expect(statusProblem('TRUOT', 'CHUYEN_DU_AN')).toContain('trúng');
    expect(DEFAULT_TIERS.QUYET_DINH_DU_THAU).toEqual([{ bac: 1, dieuKien: [], cap: [expect.objectContaining({ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' })] }]);
    expect(GUARDED_RELATIONS.BidOpportunity).toContain('guarantees');
  });
});

describe.skipIf(!hasDatabase)('M17-2: cơ hội dự thầu qua API (PostgreSQL)', () => {
  let t: TestApp;
  let planning: TestUser; // phòng kế hoạch toàn công ty
  let board: TestUser; // ban giám đốc: duyệt quyết định tham gia, xem sổ bảo lãnh, hạn mức, chuyển dự án
  let contractsDept: TestUser; // phòng hợp đồng toàn công ty: xem, chuyển dự án; không lập cơ hội
  let chief: TestUser; // đội trưởng toàn công ty: không có quyền đấu thầu (không dùng chỉ huy trưởng toàn công ty — bài 6 của approvals.test.ts đếm mọi người giữ vai trò này)
  let inviterId: string;
  let bankId: string;
  let partnerB: string;
  let selfId: string;
  const now = new Date();
  const todayDay = d(ymd(now));
  const deadlineDay = addDays(todayDay, 20);
  const deadline = new Date(deadlineDay.getTime() + 2 * 3_600_000).toISOString(); // 09:00 giờ Việt Nam

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const opportunity = (extra: object = {}) => ({
    ma: uniq('CH'),
    tenGoiThau: 'Gói thầu xây lắp cầu giả lập',
    tenDuAn: 'Dự án cầu giả lập M17-2',
    benMoiThauId: inviterId,
    nguonVon: 'DAU_TU_CONG',
    giaGoiThau: (120_000n * TR).toString(),
    ngayPhatHanh: ymd(addDays(todayDay, -5)),
    hanNop: deadline,
    hieuLucHoSoNgay: 120,
    baoDamDuThau: (500n * TR).toString(),
    baoDamHieuLucNgay: 30,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    contractsDept = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: null }]);
    inviterId = (await t.prisma.partner.create({ data: { code: uniq('BMT'), name: 'Ban quản lý dự án giả lập M17-2', roles: ['CHU_DAU_TU'] } })).id;
    bankId = (await t.prisma.partner.create({ data: { code: uniq('NH'), name: 'Ngân hàng giả lập M17-2', roles: ['NGAN_HANG'] } })).id;
    partnerB = (await t.prisma.partner.create({ data: { code: uniq('LD'), name: 'Thành viên liên danh giả lập M17-2', roles: ['THANH_VIEN_LIEN_DANH'] } })).id;
    selfId = (await t.prisma.partner.create({ data: { code: uniq('368'), name: 'Pháp nhân 368 giả lập M17-2', roles: ['THANH_VIEN_LIEN_DANH'], isInternal: true } })).id;
    await t.prisma.bankCreditLine.create({ data: { bankId, limitAmount: 400n * TR } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('quyền: chỉ huy trưởng không xem được; phòng hợp đồng xem được nhưng không lập; mã trùng bị từ chối', async () => {
    await call('get', chief, '/dau-thau/co-hoi', undefined, 403);
    await call('post', contractsDept, '/dau-thau/co-hoi', opportunity(), 403);
    const body = opportunity();
    await call('post', planning, '/dau-thau/co-hoi', body, 201);
    await call('post', planning, '/dau-thau/co-hoi', body, 409);
    const list = await call('get', contractsDept, '/dau-thau/co-hoi?trangThai=THEO_DOI', undefined, 200);
    expect(list.some((o: { ma: string }) => o.ma === body.ma)).toBe(true);
  });

  it('M17 số 2 và số 8: bảo lãnh dự thầu không có dự án vào sổ, trừ hạn mức; trình khi thiếu chứng chỉ, bảo lãnh hết hạn trước hạn yêu cầu thì cảnh báo nhưng vẫn trình được; ban giám đốc duyệt → tham gia', async () => {
    const o = await call('post', planning, '/dau-thau/co-hoi', opportunity({ yeuCau: { chungChi: ['HE_THONG_QUAN_LY'], hopDongTuongTu: { loaiCongTrinh: ['CAU'], soLuong: 100, theoGiaTri: 'PHAN_368' } } }), 201);
    // Chứng chỉ yêu cầu hết hạn trước ngày đóng thầu.
    await call('post', planning, '/nang-luc/chung-chi', { loai: 'HE_THONG_QUAN_LY', linhVuc: 'Quản lý chất lượng', so: uniq('ISO'), ngayCap: ymd(addDays(todayDay, -300)), ngayHetHan: ymd(addDays(deadlineDay, -5)) }, 201);
    // Bảo lãnh 500 triệu, hết hạn trước (ngày đóng thầu + 30 ngày); ngân hàng hạn mức 400 triệu → vượt.
    const g = await call('post', planning, `/dau-thau/co-hoi/${o.id}/bao-lanh`, { nganHangId: bankId, soThu: uniq('BL-DT'), giaTri: (500n * TR).toString(), ngayPhatHanh: ymd(todayDay), ngayHetHan: ymd(addDays(deadlineDay, 25)) }, 201);
    expect(g.projectId).toBeNull();
    expect(g.bidOpportunityId).toBe(o.id);
    await call('post', chief, `/dau-thau/co-hoi/${o.id}/bao-lanh`, { nganHangId: bankId, soThu: uniq('BL'), giaTri: '1', ngayPhatHanh: ymd(todayDay), ngayHetHan: ymd(addDays(todayDay, 1)) }, 403);

    // Số 8: sổ bảo lãnh (người thấy toàn công ty) có bảo lãnh dự thầu chưa có dự án; hạn mức ngân hàng đã trừ.
    const book = await call('get', board, `/bao-lanh?nganHangId=${bankId}`, undefined, 200);
    expect(book.map((x: { id: string }) => x.id)).toContain(g.id);
    const lines = await call('get', board, '/ngan-hang/han-muc', undefined, 200);
    expect(lines.find((l: { nganHangId: string }) => l.nganHangId === bankId)).toMatchObject({ hanMuc: (400n * TR).toString(), daDung: (500n * TR).toString(), conLai: (-100n * TR).toString() });
    // Nhắc bảo lãnh của bảo lãnh dự thầu (người thấy toàn công ty) vẫn có.
    const remindG = await call('get', board, `/nhac-han?loai=BAO_LANH&ngay=${ymd(addDays(deadlineDay, 20))}`, undefined, 200);
    expect(remindG.muc.some((m: { id: string; duAnId: string | null }) => m.id === g.id && m.duAnId === null)).toBe(true);

    const check = await call('get', planning, `/dau-thau/co-hoi/${o.id}/doi-chieu-nang-luc`, undefined, 200);
    expect(check.loc.tieuChi.ngayDongThau).toBe(ymd(deadlineDay));
    // Kho năng lực là của toàn công ty và cơ sở dữ liệu kiểm thử dùng chung với các bài khác (ví dụ bộ công ty giả lập GL-8e có chứng
    // chỉ ISO còn hạn). Cảnh báo "chứng chỉ hết hạn" chỉ đúng khi công ty KHÔNG còn chứng chỉ cùng loại nào còn hạn đến ngày đóng thầu;
    // có thì không cảnh báo. Trường hợp hết hạn được kiểm chặt ở phần tính `decisionWarnings` phía trên.
    const stillValid = await t.prisma.companyCertificate.count({ where: { certType: 'HE_THONG_QUAN_LY', active: true, OR: [{ expiryDate: null }, { expiryDate: { gte: deadlineDay } }] } });
    const codes = check.canhBao.map((w: { ma: string }) => w.ma);
    expect(codes).toEqual(expect.arrayContaining(['HOP_DONG_TUONG_TU', 'BAO_LANH_HET_HAN', 'HAN_MUC_NGAN_HANG']));
    expect(codes.includes('CHUNG_CHI_HET_HAN')).toBe(stillValid === 0);

    const submitted = await call('post', planning, `/dau-thau/co-hoi/${o.id}/trinh-quyet-dinh`, { ghiChu: 'Đề nghị tham gia' }, 201);
    expect(submitted.trangThai).toBe('CHO_QUYET_DINH');
    expect(submitted.canhBao.map((w: { ma: string }) => w.ma)).toEqual(codes);
    expect(submitted.phienDuyet).toMatchObject({ status: 'DANG_DUYET', currentLevel: 1 });
    // Đang chờ quyết định: không sửa, không trình lại; phòng kế hoạch không duyệt được (không phải ban giám đốc).
    await call('put', planning, `/dau-thau/co-hoi/${o.id}`, { tenGoiThau: 'Đổi tên' }, 409);
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/trinh-quyet-dinh`, {}, 409);
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/quyet-dinh`, { quyetDinh: 'DUYET' }, 403);
    const inbox = await call('get', board, '/cho-toi-duyet', undefined, 200);
    expect(JSON.stringify(inbox)).toContain(o.id);
    const decided = await call('post', board, `/dau-thau/co-hoi/${o.id}/quyet-dinh`, { quyetDinh: 'DUYET', yKien: 'Đồng ý tham gia' }, 201);
    expect(decided.trangThai).toBe('THAM_GIA');
    expect(decided.phienDuyet.status).toBe('DA_DUYET');
  });

  it('trả lại quyết định thì về theo dõi, sửa được và trình lại; không tham gia thì hủy phiên duyệt đang dở', async () => {
    const o = await call('post', planning, '/dau-thau/co-hoi', opportunity({ baoDamDuThau: null }), 201);
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/trinh-quyet-dinh`, {}, 201);
    await call('post', board, `/dau-thau/co-hoi/${o.id}/quyet-dinh`, { quyetDinh: 'TRA_LAI' }, 400); // trả lại phải ghi ý kiến
    const back = await call('post', board, `/dau-thau/co-hoi/${o.id}/quyet-dinh`, { quyetDinh: 'TRA_LAI', yKien: 'Bổ sung phân tích rủi ro' }, 201);
    expect(back.trangThai).toBe('THEO_DOI');
    await call('put', planning, `/dau-thau/co-hoi/${o.id}`, { tenGoiThau: 'Gói thầu cầu giả lập (bổ sung)' }, 200);
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/trinh-quyet-dinh`, {}, 201);
    const declined = await call('post', planning, `/dau-thau/co-hoi/${o.id}/khong-tham-gia`, { lyDo: 'Không đủ nhân lực trong thời gian thi công' }, 201);
    expect(declined.trangThai).toBe('KHONG_THAM_GIA');
    const req = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'QUYET_DINH_DU_THAU', docId: o.id }, orderBy: { round: 'desc' } });
    expect(req.status).toBe('HUY');
    await call('put', planning, `/dau-thau/co-hoi/${o.id}`, { tenGoiThau: 'x' }, 409);
  });

  it('M17 số 8: nhắc hạn nộp (DAU_THAU) đúng mốc 7, 3, 1 ngày cho phòng kế hoạch; hạn làm rõ chưa trả lời cũng nhắc; người không có quyền không thấy', async () => {
    const o = await call('post', planning, '/dau-thau/co-hoi', opportunity({ baoDamDuThau: null }), 201);
    const clar = await call('post', planning, `/dau-thau/co-hoi/${o.id}/lam-ro`, { ngay: ymd(todayDay), chieu: '368_HOI', noiDung: 'Đề nghị làm rõ khối lượng cọc khoan nhồi', han: ymd(addDays(todayDay, 2)) }, 201);
    const mine = async (user: TestUser, day: Date) => (await call('get', user, `/nhac-han?loai=DAU_THAU&ngay=${ymd(day)}`, undefined, 200)).muc as { id: string; muc: { kind: string; moc?: number } }[];
    expect((await mine(planning, addDays(deadlineDay, -8))).find((m) => m.id === o.id)).toBeUndefined();
    for (const [before, moc] of [[7, 7], [3, 3], [1, 1]] as const) {
      expect((await mine(planning, addDays(deadlineDay, -before))).find((m) => m.id === o.id)?.muc).toMatchObject({ kind: 'MOC', moc });
    }
    expect((await mine(planning, addDays(deadlineDay, 1))).find((m) => m.id === o.id)?.muc.kind).toBe('QUA_HAN');
    expect((await mine(planning, todayDay)).find((m) => m.id === clar.id)?.muc).toMatchObject({ kind: 'MOC', moc: 3 });
    expect((await mine(chief, addDays(deadlineDay, -1))).find((m) => m.id === o.id)).toBeUndefined();
    // Trả lời làm rõ thì thôi nhắc làm rõ.
    await call('post', planning, `/dau-thau/lam-ro/${clar.id}/tra-loi`, { traLoi: 'Bên mời thầu đã trả lời bằng văn bản' }, 201);
    expect((await mine(planning, todayDay)).find((m) => m.id === clar.id)).toBeUndefined();
  });

  it('M17 số 6 và số 3: hồ sơ nộp không sửa, không xóa; chuyển gói trúng thành dự án gửi lại (kể cả cùng lúc) chỉ tạo một dự án; hồ sơ gốc không đổi', async () => {
    const o = await call('post', planning, '/dau-thau/co-hoi', opportunity({ baoDamDuThau: null, lienDanh: [{ doiTacId: selfId, tyLePhanVan: 7000, vaiTro: 'DUNG_DAU' }, { doiTacId: partnerB, tyLePhanVan: 3000, vaiTro: 'THANH_VIEN' }] }), 201);
    const upload = (user: TestUser) => api(t.app, user).upload(`/dau-thau/co-hoi/${o.id}/ho-so-nop`, Buffer.from('ban nop gia lap M17-2'), 'ho-so-du-thau.pdf', { nopLuc: new Date().toISOString(), giaDuThau: (118_000n * TR).toString(), giamGia: (1_000n * TR).toString(), phuongAn: 'Phương án A, phiên bản 2', bienNhan: 'Biên nhận điện tử giả lập' });
    expect((await upload(planning)).status).toBe(409); // chưa quyết định tham gia
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/trinh-quyet-dinh`, {}, 201);
    await call('post', board, `/dau-thau/co-hoi/${o.id}/quyet-dinh`, { quyetDinh: 'DUYET' }, 201);
    expect((await upload(chief)).status).toBe(403);
    const res = await upload(planning);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const sub = res.body;
    expect(sub).toMatchObject({ giaDuThau: (118_000n * TR).toString(), giaSauGiam: (117_000n * TR).toString(), phuongAn: 'Phương án A, phiên bản 2' });
    expect((await call('get', planning, `/dau-thau/co-hoi/${o.id}`, undefined, 200)).trangThai).toBe('DA_NOP');

    // Số 6: không có đường sửa, xóa qua API; cơ sở dữ liệu cũng chặn.
    expect((await api(t.app, planning).put(`/dau-thau/ho-so-nop/${sub.id}`).send({ giaDuThau: '1' })).status).toBe(404);
    expect((await api(t.app, planning).patch(`/dau-thau/ho-so-nop/${sub.id}`).send({ giaDuThau: '1' })).status).toBe(404);
    expect((await api(t.app, planning).delete(`/dau-thau/ho-so-nop/${sub.id}`)).status).toBe(404);
    await expect(t.prisma.bidSubmission.update({ where: { id: sub.id }, data: { bidPrice: 1n } })).rejects.toThrow();
    await expect(t.prisma.bidSubmission.delete({ where: { id: sub.id } })).rejects.toThrow();
    const file = await api(t.app, contractsDept).get(`/dau-thau/ho-so-nop/${sub.id}/tep`).buffer(true);
    expect(file.status).toBe(200);
    expect(Buffer.from(file.body).toString()).toBe('ban nop gia lap M17-2');

    // Kết quả: trượt cần nhóm lý do trong cấu hình; trúng cần giá trúng.
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/ket-qua`, { ketQua: 'TRUOT', ngayQuyetDinh: ymd(todayDay) }, 400);
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/ket-qua`, { ketQua: 'TRUNG', ngayQuyetDinh: ymd(todayDay) }, 400);
    await call('post', planning, `/dau-thau/co-hoi/${o.id}/chuyen-du-an`, {}, 403); // phòng kế hoạch không có DAU_THAU_CHUYEN_DU_AN
    await call('post', contractsDept, `/dau-thau/co-hoi/${o.id}/chuyen-du-an`, {}, 409); // chưa trúng
    const won = await call('post', planning, `/dau-thau/co-hoi/${o.id}/ket-qua`, { ketQua: 'TRUNG', ngayQuyetDinh: ymd(todayDay), giaTrung: (117_000n * TR + 1n).toString() }, 201);
    expect(won.trangThai).toBe('TRUNG');
    const before = await t.prisma.bidSubmission.findMany({ where: { opportunityId: o.id } });

    const code = uniq('DA-TRUNG');
    const [r1, r2] = await Promise.all([
      api(t.app, contractsDept).post(`/dau-thau/co-hoi/${o.id}/chuyen-du-an`).send({ maDuAn: code }),
      api(t.app, board).post(`/dau-thau/co-hoi/${o.id}/chuyen-du-an`).send({ maDuAn: code }),
    ]);
    expect([r1.status, r2.status], JSON.stringify([r1.body, r2.body])).toEqual([201, 201]);
    expect(r1.body.duAn.id).toBe(r2.body.duAn.id);
    expect([r1.body.daCoTruoc, r2.body.daCoTruoc].sort()).toEqual([false, true]);
    const again = await call('post', contractsDept, `/dau-thau/co-hoi/${o.id}/chuyen-du-an`, {}, 201);
    expect(again).toMatchObject({ daCoTruoc: true, duAn: { id: r1.body.duAn.id } });
    const projectId = r1.body.duAn.id as string;
    expect(await t.prisma.project.count({ where: { code } })).toBe(1);
    expect(await t.prisma.bidOpportunity.count({ where: { convertedProjectId: projectId } })).toBe(1);

    const project = await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    expect(project).toMatchObject({ name: 'Dự án cầu giả lập M17-2', investorId: inviterId, fundingSource: 'DAU_TU_CONG' });
    const pkg = await t.prisma.bidPackage.findFirstOrThrow({ where: { projectId } });
    expect(pkg).toMatchObject({ code: o.ma, hsmtIssuedDate: addDays(todayDay, -5), bidClosingDate: deadlineDay });
    const contract = await t.prisma.contract.findFirstOrThrow({ where: { projectId }, include: { versions: true, jvMembers: true } });
    expect(contract).toMatchObject({ direction: 'NHAN_THAU', bidPackageId: pkg.id, partyAId: inviterId, partyBId: selfId, value: 117_000n * TR + 1n });
    expect(contract.versions).toHaveLength(1);
    expect(contract.versions[0]).toMatchObject({ seq: 0, kind: 'GOC', status: 'NHAP', value: 117_000n * TR + 1n });
    const jv = [...contract.jvMembers].sort((a, b) => a.sortOrder - b.sortOrder);
    expect(jv.map((m) => [m.partnerId, m.role, m.value])).toEqual([[selfId, 'DUNG_DAU', 81_900n * TR + 1n], [partnerB, 'THANH_VIEN', 35_100n * TR]]);
    // Hồ sơ dự thầu gốc giữ nguyên, có liên kết sang dự án.
    expect(await t.prisma.bidSubmission.findMany({ where: { opportunityId: o.id } })).toEqual(before);
    const detail = await call('get', board, `/dau-thau/co-hoi/${o.id}`, undefined, 200);
    expect(detail).toMatchObject({ trangThai: 'TRUNG', duAnId: projectId, chuyenDuAn: { duAnId: projectId } });
    expect(detail.hoSoNop).toHaveLength(1);
    await call('put', planning, `/dau-thau/co-hoi/${o.id}`, { tenGoiThau: 'x' }, 409);
  });
});

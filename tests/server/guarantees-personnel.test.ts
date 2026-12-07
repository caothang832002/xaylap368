// CASH-03 (bảo lãnh, mục 4.8) và PL-09 / PL-43 (nhân sự chủ chốt, mục 4.9).
// Mục 8: bài 7 (CASH-03: nhắc đúng mốc; thu hồi bảo lãnh giảm hạn mức đã dùng; cảnh báo bảo lãnh tạm ứng thấp
//        hơn số dư), bài 9 (PL-09: hạng thấp hơn yêu cầu hoặc chứng chỉ hết hạn thì cảnh báo),
//        bài 20 (PL-09 / TC-PL-010: đúng hạng nhưng thiếu số năm kinh nghiệm thì cảnh báo).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { checkKeyPersonnel, type PersonnelFacts } from '../../app/server/src/personnel/pl09.js';
import { advanceGuaranteeShortfall, effectiveGuaranteeStatus, reminderLevel } from '../../app/server/src/reminders/reminders.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

const pl09Seed = INITIAL_RULES.find((r) => r.code === 'PL-09-DIEU-KIEN-HANG')!;
const pl09Rule: LegalRuleRow = {
  id: 'pl09',
  code: pl09Seed.code,
  version: 1,
  description: pl09Seed.description,
  basisDocument: pl09Seed.basisDocument,
  basisArticle: pl09Seed.basisArticle ?? null,
  basisClause: pl09Seed.basisClause ?? null,
  effectiveFrom: d(pl09Seed.effectiveFrom),
  effectiveTo: null,
  fundingSources: [],
  directions: [],
  workTypes: [],
  params: pl09Seed.params,
  action: 'CANH_BAO',
  legalStatus: 'GPT_DE_XUAT',
  supersededAt: null,
};

const goodCht: PersonnelFacts = {
  personName: 'Nguyễn Văn Giả',
  role: 'CHI_HUY_TRUONG',
  education: 'DAI_HOC',
  experienceMonths: 9 * 12,
  certGrade: 'I',
  certExpiry: d('2028-01-01'),
  assessedGrade: 'I',
  requiredGrade: 'I',
  bidPersonName: 'Nguyễn Văn Giả',
};
const TODAY = d('2026-11-26');
// Ngày tương đối với hôm nay cho phần qua API (hạn mức tính theo ngày hiện tại của máy chủ).
const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const PERFORM_EXPIRY = plusDays(12);
const REMIND_DAY = new Date(new Date(`${PERFORM_EXPIRY}T00:00:00.000Z`).getTime() - 10 * 86_400_000).toISOString().slice(0, 10);
const ADVANCE_EXPIRY = plusDays(220);

describe('CASH-03: nhắc hạn bảo lãnh (hàm thuần)', () => {
  it('CASH-03: nhắc đúng mốc 30, 15, 7 ngày; quá hạn; chưa đến mốc thì không nhắc', () => {
    expect(reminderLevel(d('2027-01-10'), TODAY)).toBeNull(); // còn 45 ngày
    expect(reminderLevel(d('2026-12-26'), TODAY)).toEqual({ kind: 'MOC', moc: 30, daysLeft: 30 });
    expect(reminderLevel(d('2026-12-06'), TODAY)).toEqual({ kind: 'MOC', moc: 15, daysLeft: 10 });
    expect(reminderLevel(d('2026-12-03'), TODAY)).toEqual({ kind: 'MOC', moc: 7, daysLeft: 7 });
    expect(reminderLevel(d('2026-11-20'), TODAY)).toEqual({ kind: 'QUA_HAN', daysLeft: -6 });
    expect(reminderLevel(d('2026-12-06'), TODAY, [60, 20])).toEqual({ kind: 'MOC', moc: 20, daysLeft: 10 });
  });
  it('bảo lãnh quá ngày hết hạn coi là hết hạn; cảnh báo bảo lãnh tạm ứng thấp hơn số dư', () => {
    expect(effectiveGuaranteeStatus({ status: 'HIEU_LUC', expiryDate: d('2026-11-25') }, TODAY)).toBe('HET_HAN');
    expect(advanceGuaranteeShortfall(10n, 9n)).toBeNull();
    expect(advanceGuaranteeShortfall(8n, 9n)).toMatch(/thấp hơn số dư tạm ứng/);
  });
});

describe('PL-09: điều kiện chỉ huy trưởng (hàm thuần)', () => {
  const warnings = (p: PersonnelFacts) => checkKeyPersonnel(pl09Rule, p, TODAY).filter((c) => c.outcome === 'CANH_BAO');

  it('đủ điều kiện thì không cảnh báo (chỉ đề xuất, chờ người có trách nhiệm kết luận)', () => {
    const checks = checkKeyPersonnel(pl09Rule, goodCht, TODAY);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ outcome: 'DAT', message: expect.stringMatching(/chờ người có trách nhiệm kết luận/) });
  });

  it('PL-09: chỉ huy trưởng hạng thấp hơn yêu cầu hoặc chứng chỉ hết hạn thì cảnh báo', () => {
    const lowGrade = warnings({ ...goodCht, certGrade: 'II' });
    expect(lowGrade.map((c) => c.message).join(' ')).toMatch(/Hạng chứng chỉ hành nghề \(II\) thấp hơn hạng yêu cầu I/);
    const expired = warnings({ ...goodCht, certExpiry: d('2026-10-01') });
    expect(expired.map((c) => c.message).join(' ')).toMatch(/đã hết hạn 56 ngày/);
    const expiring = warnings({ ...goodCht, certExpiry: d('2026-12-20') });
    expect(expiring.map((c) => c.message).join(' ')).toMatch(/sắp hết hạn \(còn 24 ngày\)/);
    // Mọi cảnh báo PL-09 đều chỉ là CANH_BAO vì quy tắc chưa được pháp chế xác nhận.
    expect(lowGrade.every((c) => c.outcome === 'CANH_BAO')).toBe(true);
  });

  it('PL-09 (TC-PL-010): chỉ huy trưởng có chứng chỉ đúng hạng nhưng thiếu số năm kinh nghiệm thì cảnh báo', () => {
    const result = warnings({ ...goodCht, experienceMonths: 5 * 12 });
    expect(result).toHaveLength(1);
    expect(result[0].message).toMatch(/Thiếu số năm kinh nghiệm hoặc trình độ cho hạng I: cần DAI_HOC và 7 năm; hiện có DAI_HOC, 5,0 năm/);
    // Hạng III cho phép cao đẳng 3 năm.
    expect(warnings({ ...goodCht, requiredGrade: 'III', certGrade: 'III', assessedGrade: 'III', education: 'CAO_DANG', experienceMonths: 36 })).toEqual([]);
  });

  it('PL-43: người được giao khác người trong hồ sơ dự thầu thì cảnh báo', () => {
    const result = warnings({ ...goodCht, bidPersonName: 'Trần Thị Mẫu' });
    expect(result.map((c) => c.ruleCode)).toEqual(['PL-43']);
  });
});

describe.skipIf(!hasDatabase)('CASH-03, PL-09: bảo lãnh và nhân sự qua API', () => {
  let t: TestApp;
  let projectId: string;
  let accountant: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let editor: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (bảo lãnh)');
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'DAU_TU_CONG' } });
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('CASH-03: nhắc đúng mốc; thu hồi bảo lãnh giảm hạn mức đã dùng; cảnh báo bảo lãnh tạm ứng thấp hơn số dư', async () => {
    const bank = await createPartner(t.prisma, 'Ngân hàng Giả lập Kappa', ['NGAN_HANG']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    await api(t.app, chief).put(`/ngan-hang/${bank.id}/han-muc`, { hanMuc: '50000000000' }).expect(200);

    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-BL-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '100000000000',
      phan: [{ ma: 'P1', ten: 'Toàn bộ', loaiGia: 'TRON_GOI' }],
    });
    await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });

    const add = (body: object) => api(t.app, accountant).post('/bao-lanh', { duAnId: projectId, nganHangId: bank.id, benNhanId: investor.id, ngayPhatHanh: '2026-08-01', ...body });
    const perform = await add({ hopDongId: contract.id, loai: 'THUC_HIEN_HD', soThu: 'BL-TH-01', giaTri: '10000000000', ngayHetHan: PERFORM_EXPIRY }).expect(201);
    const advanceG = await add({ hopDongId: contract.id, loai: 'TAM_UNG', soThu: 'BL-TU-01', giaTri: '15000000000', ngayHetHan: ADVANCE_EXPIRY }).expect(201);

    // Nhắc đúng mốc: ngày xem còn 10 ngày → mốc 15. Ngày hết hạn tính theo hôm nay để hạn mức "đã dùng" (xét theo hôm nay) không
    // đổi theo ngày chạy kiểm thử (trước đây ghi cứng 06/12/2026 nên từ 07/12/2026 bảo lãnh bị coi là hết hạn).
    const board = (await api(t.app, accountant).get(`/nhac-han?ngay=${REMIND_DAY}`).expect(200)).body;
    const item = board.muc.find((m: { id: string }) => m.id === perform.body.id);
    expect(item.muc).toEqual({ kind: 'MOC', moc: 15, daysLeft: 10 });
    expect(board.muc.find((m: { id: string }) => m.id === advanceG.body.id)).toBeUndefined(); // còn hơn 30 ngày

    // Hạn mức: đã dùng 25 tỷ; thu hồi bảo lãnh thực hiện hợp đồng thì giảm còn 15 tỷ.
    const line = async () => (await api(t.app, chief).get('/ngan-hang/han-muc').expect(200)).body.find((b: { nganHangId: string }) => b.nganHangId === bank.id);
    expect(await line()).toMatchObject({ hanMuc: '50000000000', daDung: '25000000000', conLai: '25000000000' });
    await api(t.app, accountant).post(`/bao-lanh/${perform.body.id}/thu-hoi`, { ngay: '2026-11-26', vanBan: 'Văn bản giải tỏa giả lập 12/CV' }).expect(201);
    expect(await line()).toMatchObject({ daDung: '15000000000', conLai: '35000000000' });
    // Người được giao một dự án không xem được hạn mức toàn công ty.
    await api(t.app, accountant).get('/ngan-hang/han-muc').expect(403);

    // Tạm ứng 20 tỷ đã cấp, bảo lãnh tạm ứng 15 tỷ < số dư 20 tỷ → cảnh báo.
    const adv = await api(t.app, accountant)
      .post(`/hop-dong/${contract.id}/tam-ung`, { giaTri: '20000000000', cachThuHoi: 'THEO_TY_LE', tyLeThuHoiPhanVan: 2500, baoLanhId: advanceG.body.id })
      .expect(201);
    expect(adv.body.kiemTraPhapLy.find((c: { ruleCode: string }) => c.ruleCode === 'PL-21-BAO-LANH-TAM-UNG').outcome).toBe('DAT');
    const disb = await api(t.app, accountant).post(`/tam-ung/${adv.body.id}/cap`, { ngay: '2026-08-10', soTien: '20000000000', chungTu: 'UNC giả lập' }).expect(201);
    await api(t.app, director).post(`/cap-tam-ung/${disb.body.id}/quyet-dinh`, { dongY: true }).expect(201);
    const g = (await api(t.app, accountant).get(`/bao-lanh/${advanceG.body.id}`).expect(200)).body;
    expect(g.canhBao[0]).toMatch(/15000000000 đồng\) thấp hơn số dư tạm ứng chưa thu hồi \(20000000000 đồng/);

    // Gia hạn và tăng giá trị bảo lãnh: hết cảnh báo, có lịch sử điều chỉnh.
    await api(t.app, accountant).post(`/bao-lanh/${advanceG.body.id}/dieu-chinh`, { ngay: '2026-11-26', giaTriMoi: '20000000000', vanBan: 'Tu chỉnh giả lập số 2' }).expect(201);
    const after = (await api(t.app, accountant).get(`/bao-lanh/${advanceG.body.id}`).expect(200)).body;
    expect(after.canhBao).toEqual([]);
    expect(after.lichSuDieuChinh).toHaveLength(1);
    expect(after.lichSuDieuChinh[0]).toMatchObject({ oldAmount: '15000000000', newAmount: '20000000000' });
  });

  it('CASH-03: cấu hình mốc nhắc; sổ bảo lãnh chỉ hiện dự án được giao', async () => {
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    await api(t.app, accountant).put('/cau-hinh/nhac-han', { mocNgay: [45] }).expect(403);
    const res = await api(t.app, admin).put('/cau-hinh/nhac-han', { mocNgay: [7, 30, 15, 60] }).expect(200);
    expect(res.body.mocNgay).toEqual([60, 30, 15, 7]);
    await api(t.app, admin).put('/cau-hinh/nhac-han', { mocNgay: [30, 15, 7] }).expect(200);

    const outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: await createProject(t.prisma) }]);
    const book = (await api(t.app, outsider).get('/bao-lanh').expect(200)).body;
    expect(book.some((g: { projectId: string }) => g.projectId === projectId)).toBe(false);
  });

  it('PL-09: lập nhân sự thì cảnh báo theo quy tắc (lưu mã, phiên bản); kết luận do người khác ghi', async () => {
    const res = await api(t.app, editor)
      .post(`/du-an/${projectId}/nhan-su`, {
        hoTen: 'Lê Văn Mẫu',
        vaiTro: 'CHI_HUY_TRUONG',
        trinhDo: 'DAI_HOC',
        soThangKinhNghiem: 60,
        hangChungChi: 'I',
        hanChungChi: '2028-06-30',
        hangYeuCau: 'I',
        nguoiTrongHoSoDuThau: 'Phạm Văn Hồ Sơ',
      })
      .expect(201);
    const codes = res.body.canhBao.filter((c: { outcome: string }) => c.outcome === 'CANH_BAO').map((c: { ruleCode: string }) => c.ruleCode);
    expect(codes).toEqual(['PL-43', 'PL-09-DIEU-KIEN-HANG']);
    const saved = await t.prisma.legalCheckResult.findMany({ where: { entityId: res.body.id } });
    expect(saved.map((s) => [s.ruleCode, s.ruleVersion])).toEqual([['PL-09-DIEU-KIEN-HANG', 1]]);

    await api(t.app, editor).post(`/nhan-su/${res.body.id}/danh-gia`, { ketLuan: 'DAT', chungCu: 'x' }).expect(403);
    const assessed = await api(t.app, director).post(`/nhan-su/${res.body.id}/danh-gia`, { ketLuan: 'KHONG_DAT', chungCu: 'Thiếu 2 năm kinh nghiệm so với hạng I' }).expect(201);
    expect(assessed.body).toMatchObject({ assessment: 'KHONG_DAT', assessorId: director.id });

    const board = (await api(t.app, director).get('/nhac-han?ngay=2028-06-20').expect(200)).body;
    expect(board.muc.find((m: { id: string }) => m.id === res.body.id).muc).toEqual({ kind: 'MOC', moc: 15, daysLeft: 10 });
  });
});

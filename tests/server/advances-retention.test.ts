// docs/40 mục 4.6 (tạm ứng, PL-21 đề xuất) và 4.7 (tiền giữ lại, PL-19 phần dữ liệu).
// Mục 8: bài 5 (tạm ứng: số dư không âm, thu hồi dự kiến đúng với 3 cách), bài 6 (giữ lại không vượt trần),
//        bài 18 (PL-21 / TC-PL-005), bài 19 (PL-21 / TC-PL-006).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { advanceBalance, projectRecovery, projectRetention, type AdvanceTerms } from '../../app/server/src/advances/advance-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const TY = 1_000_000_000n;
const base: Omit<AdvanceTerms, 'recoveryMethod'> = { recoveryRateBp: null, recoveryStartBp: null, recoveryEndBp: null, milestones: [], manualSchedule: [] };
const period = { cumulativeBefore: 0n, contractValue: 100n * TY, balance: 20n * TY, periodNo: 1, reachedMilestones: [] as string[] };

describe('Tạm ứng (mục 8, bài 5): số dư không âm; thu hồi dự kiến đúng với 3 cách thu hồi', () => {
  it('Tạm ứng: số dư = đã cấp − đã thu hồi, không được âm', () => {
    expect(advanceBalance([10n * TY, 10n * TY], [5n * TY])).toBe(15n * TY);
    expect(() => advanceBalance([10n * TY], [11n * TY])).toThrow(/âm/);
  });

  it('Tạm ứng: thu hồi theo tỷ lệ, chỉ từ mốc bắt đầu, thu hết ở mốc kết thúc, không vượt số dư', () => {
    const terms: AdvanceTerms = { ...base, recoveryMethod: 'THEO_TY_LE', recoveryRateBp: 2500, recoveryStartBp: 1000, recoveryEndBp: 8000 };
    // Lũy kế sau kỳ 8 tỷ < 10 tỷ (10%): chưa thu hồi.
    expect(projectRecovery(terms, { ...period, periodValue: 8n * TY }).amount).toBe(0n);
    // Lũy kế 12 tỷ: thu 25% × 4 tỷ… tính trên giá trị kỳ: 25% × 4.000.000.001 = 1.000.000.000,25 → 1.000.000.000
    expect(projectRecovery(terms, { ...period, cumulativeBefore: 8n * TY, periodValue: 4n * TY + 1n }).amount).toBe(1_000_000_000n);
    // Lũy kế đạt 80%: thu hồi hết số dư.
    expect(projectRecovery(terms, { ...period, cumulativeBefore: 75n * TY, periodValue: 6n * TY, balance: 7n * TY }).amount).toBe(7n * TY);
    // Không vượt số dư.
    expect(projectRecovery(terms, { ...period, cumulativeBefore: 20n * TY, periodValue: 40n * TY, balance: 3n * TY }).amount).toBe(3n * TY);
  });

  it('Tạm ứng: thu hồi theo mốc', () => {
    const terms: AdvanceTerms = { ...base, recoveryMethod: 'THEO_MOC', milestones: [{ ma: 'XONG-MO', soTien: 5n * TY }, { ma: 'XONG-DAM', soTien: 8n * TY }] };
    expect(projectRecovery(terms, { ...period, periodValue: 10n * TY, reachedMilestones: ['XONG-MO'] }).amount).toBe(5n * TY);
    expect(projectRecovery(terms, { ...period, periodValue: 10n * TY, reachedMilestones: [] }).amount).toBe(0n);
    expect(projectRecovery(terms, { ...period, periodValue: 10n * TY, balance: 6n * TY, reachedMilestones: ['XONG-MO', 'XONG-DAM'] }).amount).toBe(6n * TY);
  });

  it('Tạm ứng: thu hồi nhập tay theo kỳ', () => {
    const terms: AdvanceTerms = { ...base, recoveryMethod: 'NHAP_TAY', manualSchedule: [{ ky: 1, soTien: 3n * TY }, { ky: 2, soTien: 4n * TY }] };
    expect(projectRecovery(terms, { ...period, periodValue: 1n, periodNo: 2 }).amount).toBe(4n * TY);
    expect(projectRecovery(terms, { ...period, periodValue: 1n, periodNo: 3 }).amount).toBe(0n);
  });
});

describe('Tiền giữ lại (mục 8, bài 6): không vượt trần', () => {
  it('Tiền giữ lại: tỷ lệ × giá trị kỳ, không vượt trần còn lại', () => {
    const terms = { rateBp: 500, capAmount: null, capRateBp: 300 }; // giữ 5% mỗi kỳ, trần 3% giá hợp đồng
    // Trần = 3% × 100 tỷ = 3 tỷ. Đã giữ 2,9 tỷ; kỳ 10 tỷ → 5% = 500 triệu nhưng chỉ còn 100 triệu.
    expect(projectRetention(terms, 10n * TY, 2_900_000_000n, 100n * TY)).toEqual({ amount: 100_000_000n, tran: 3n * TY, conLai: 100_000_000n });
    // Đã đủ trần thì không giữ thêm.
    expect(projectRetention(terms, 10n * TY, 3n * TY, 100n * TY).amount).toBe(0n);
    // Có cả trần số tiền và trần tỷ lệ: lấy số nhỏ hơn.
    expect(projectRetention({ rateBp: 500, capAmount: 1n * TY, capRateBp: 300 }, 10n * TY, 0n, 100n * TY).amount).toBe(500_000_000n);
    expect(projectRetention({ rateBp: 500, capAmount: 1n * TY, capRateBp: 300 }, 30n * TY, 0n, 100n * TY).amount).toBe(1n * TY);
  });
});

describe.skipIf(!hasDatabase)('PL-21, PL-19: tạm ứng và tiền giữ lại qua API', () => {
  let t: TestApp;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let director: TestUser;

  /** Dự án + hợp đồng 100 tỷ đã hiệu lực, ký 01/08/2026 (sau mốc hiệu lực của quy tắc PL-21). */
  async function contractWithFunding(funding: 'DAU_TU_CONG' | 'TU_NHAN'): Promise<{ projectId: string; contract: ContractFixture; editor: TestUser }> {
    const projectId = await createProject(t.prisma, `Dự án giả lập vốn ${funding}`);
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: funding } });
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    await t.prisma.roleAssignment.createMany({
      data: [
        { userId: accountant.id, role: 'KE_TOAN', projectId },
        { userId: director.id, role: 'GIAM_DOC_DU_AN', projectId },
      ],
    });
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU',
      so: `HĐ-${funding}`,
      ngayKy: '2026-08-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: (100n * TY).toString(),
      phan: [{ ma: 'P1', ten: 'Toàn bộ', loaiGia: 'TRON_GOI' }],
    });
    await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    return { projectId, contract, editor };
  }

  const advance35 = { giaTri: (35n * TY).toString(), cachThuHoi: 'THEO_TY_LE', tyLeThuHoiPhanVan: 3500, ketThucThuHoiPhanVan: 8000 };

  beforeAll(async () => {
    t = await createTestApp();
    accountant = await createUser(t.prisma, []);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    director = await createUser(t.prisma, []);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('PL-21 (TC-PL-005): tạm ứng 35% với dự án vốn tư nhân không cảnh báo vượt ngưỡng; với vốn đầu tư công thì cảnh báo, không chặn khi quy tắc chưa được pháp chế xác nhận', async () => {
    const privateCase = await contractWithFunding('TU_NHAN');
    const p = await api(t.app, accountant).post(`/hop-dong/${privateCase.contract.id}/tam-ung`, { ...advance35, baoLanhId: null }).expect(201);
    expect(p.body.canhBao).toEqual([]);
    expect(p.body.kiemTraPhapLy.find((c: { ruleCode: string }) => c.ruleCode === 'PL-21-TAM-UNG-TOI-DA').outcome).toBe('KHONG_AP_DUNG');

    const publicCase = await contractWithFunding('DAU_TU_CONG');
    const g = await api(t.app, accountant).post(`/hop-dong/${publicCase.contract.id}/tam-ung`, advance35).expect(201); // không chặn
    const max = g.body.kiemTraPhapLy.find((c: { ruleCode: string }) => c.ruleCode === 'PL-21-TAM-UNG-TOI-DA');
    expect(max.outcome).toBe('CANH_BAO');
    expect(max.message).toMatch(/35,00% giá hợp đồng vượt mức thông thường.*trạng thái pháp lý: đề xuất, chưa đối chiếu văn bản gốc/);
    // Kết quả kiểm tra lưu kèm mã và phiên bản quy tắc.
    const saved = await t.prisma.legalCheckResult.findMany({ where: { entityId: g.body.id, ruleCode: 'PL-21-TAM-UNG-TOI-DA' } });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ outcome: 'CANH_BAO', ruleVersion: 1 });

    // Có quyết định cho phép vượt mức thì không còn cảnh báo vượt mức.
    const excused = await api(t.app, accountant)
      .patch(`/tam-ung/${g.body.id}`, { ...advance35, quyetDinhVuotMuc: 'QĐ giả lập số 99/QĐ-CĐT ngày 25/7/2026' })
      .expect(200);
    expect(excused.body.kiemTraPhapLy.find((c: { ruleCode: string }) => c.ruleCode === 'PL-21-TAM-UNG-TOI-DA').outcome).toBe('DAT');
  });

  it('PL-21 (TC-PL-006): tạm ứng trên 1 tỷ, vốn đầu tư công, chưa có bảo lãnh tạm ứng thì cảnh báo', async () => {
    const { contract } = await contractWithFunding('DAU_TU_CONG');
    const res = await api(t.app, accountant)
      .post(`/hop-dong/${contract.id}/tam-ung`, { giaTri: (15n * TY).toString(), cachThuHoi: 'NHAP_TAY', lichNhapTay: [{ ky: 1, soTien: (15n * TY).toString() }] })
      .expect(201);
    const g = res.body.kiemTraPhapLy.find((c: { ruleCode: string }) => c.ruleCode === 'PL-21-BAO-LANH-TAM-UNG');
    expect(g.outcome).toBe('CANH_BAO');
    expect(g.message).toMatch(/chưa có bảo lãnh tạm ứng/);
  });

  it('Tạm ứng: cấp phải được người khác duyệt; thu hồi vượt số dư bị từ chối; dự kiến thu hồi và cảnh báo mốc thu hồi hết', async () => {
    const { contract, projectId } = await contractWithFunding('DAU_TU_CONG');
    const created = await api(t.app, accountant).post(`/hop-dong/${contract.id}/tam-ung`, advance35).expect(201);
    const d = await api(t.app, accountant).post(`/tam-ung/${created.body.id}/cap`, { ngay: '2026-08-10', soTien: (20n * TY).toString(), chungTu: 'UNC giả lập 001' }).expect(201);
    await api(t.app, accountant).post(`/cap-tam-ung/${d.body.id}/quyet-dinh`, { dongY: true }).expect(403); // tự duyệt / không có quyền
    await t.prisma.roleAssignment.create({ data: { userId: chiefAccountant.id, role: 'KE_TOAN_TRUONG', projectId } });
    await api(t.app, chiefAccountant).post(`/cap-tam-ung/${d.body.id}/quyet-dinh`, { dongY: true }).expect(201);

    await api(t.app, accountant).post(`/tam-ung/${created.body.id}/thu-hoi`, { ngay: '2026-09-30', soTien: (5n * TY).toString() }).expect(201);
    const over = await api(t.app, accountant).post(`/tam-ung/${created.body.id}/thu-hoi`, { ngay: '2026-10-31', soTien: (16n * TY).toString() }).expect(400);
    expect(over.body.message).toMatch(/không được âm/);

    const list = (await api(t.app, accountant).get(`/hop-dong/${contract.id}/tam-ung`).expect(200)).body;
    expect(list[0]).toMatchObject({ daCap: '20000000000', daThuHoi: '5000000000', soDu: '15000000000' });

    const proj = (await api(t.app, accountant).get(`/tam-ung/${created.body.id}/du-kien-thu-hoi?giaTriKy=10000000000&luyKeTruocKy=10000000000`).expect(200)).body;
    expect(proj.thuHoiDuKien).toBe('3500000000'); // 35% × 10 tỷ
    expect(proj.soDuSauKy).toBe('11500000000');
    // Lũy kế (kể cả tạm ứng 20 tỷ) đạt 80% mà vẫn còn dư (TC-PL-007): thu hồi hết theo hợp đồng, nên không còn dư.
    const end = (await api(t.app, accountant).get(`/tam-ung/${created.body.id}/du-kien-thu-hoi?giaTriKy=15000000000&luyKeTruocKy=70000000000`).expect(200)).body;
    expect(end.thuHoiDuKien).toBe('15000000000');
    expect(end.kiemTraPhapLy[0].outcome).toBe('DAT');
  });

  it('Tiền giữ lại và PL-19: giữ lại dự kiến không vượt trần; chưa xác nhận điều kiện thì không được hoàn trả', async () => {
    const { contract, editor } = await contractWithFunding('TU_NHAN');
    await api(t.app, editor)
      .put(`/hop-dong/${contract.id}/giu-lai`, { tyLePhanVan: 500, tranTyLePhanVan: 300, loaiHoanTra: 'KHI_HET_BAO_HANH', dieuKienHoanTra: 'Có biên bản xác nhận hoàn thành bảo hành' })
      .expect(200);
    const proj = (await api(t.app, editor).get(`/hop-dong/${contract.id}/giu-lai/du-kien?giaTriKy=10000000000&daGiuLai=2900000000`).expect(200)).body;
    expect(proj).toEqual({ giuLaiDuKien: '100000000', tran: '3000000000', tranConLai: '100000000' });
    expect((await api(t.app, editor).get(`/hop-dong/${contract.id}/giu-lai`).expect(200)).body.duocHoanTra).toBe(false);
    await api(t.app, editor).post(`/hop-dong/${contract.id}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'x' }).expect(403);
    const ok = await api(t.app, director).post(`/hop-dong/${contract.id}/giu-lai/xac-nhan-hoan-tra`, { chungCu: 'Biên bản giả lập số 07/BB-BH' }).expect(201);
    expect(ok.body.duocHoanTra).toBe(true);
  });
});

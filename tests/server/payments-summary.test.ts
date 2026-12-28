// M4-2 (docs/43): tổng hợp kỳ thanh toán, trừ tạm ứng và giữ lại thật, trần thanh toán, luồng duyệt — chốt — hủy chốt.
// Mục 6: bài 2 (thu hồi tạm ứng theo tỷ lệ và giữ lại có trần ghi vào sổ khi chốt; hủy chốt hoàn lại đúng), bài 3 (vượt trần thì
// chặn; có phụ lục tăng giá hiệu lực thì qua), bài 5 (PL-13), bài 6 (PL-21, TC-PL-007), bài 7 (TC-PL-018).
// Bộ hồ sơ, xuất Excel (bài 8, 9): việc M4-3.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdvanceTerms } from '../../app/server/src/advances/advance-calc.js';
import { computeLines, defaultInputs, payableLimit, pendingVariationQuantity, type BoqForPayment } from '../../app/server/src/payments/payment-calc.js';
import { freeze, nextStatus, rollForward, thaw, type AdvanceState, type PeriodFacts } from '../../app/server/src/payments/payment-summary.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n; // một triệu đồng
const HALF_UP = { mode: 'HALF_UP', unit: 1n } as const;
const byRate = (rateBp: number, endBp: number | null = null): AdvanceTerms => ({ recoveryMethod: 'THEO_TY_LE', recoveryRateBp: rateBp, recoveryStartBp: null, recoveryEndBp: endBp, milestones: [], manualSchedule: [] });
const facts = (periodNo: number, executed: bigint, extra: Partial<PeriodFacts> = {}): PeriodFacts => ({
  id: `k${periodNo}`, periodNo, executed, variation: 0n, priceAdjustment: 0n, vatRateBp: null, manualRecovery: null, manualRetention: null, otherDeductions: 0n, reachedMilestones: [], ceiling: 1000n * TR, frozen: null, ...extra,
});

describe('M4-2: hàm thuần', () => {
  const advance: AdvanceState = { id: 'tu1', terms: byRate(2000, 8000), disbursed: 200n * TR, recoveredOutsidePeriods: 0n };
  const retention = { rateBp: 500, capAmount: null, capRateBp: 300 };

  it('M4 bài 2 (phần tính): thu hồi tạm ứng theo tỷ lệ, thu hồi hết ở mốc kết thúc; giữ lại có trần; kỳ sau nối số dư kỳ trước', () => {
    const result = rollForward([facts(2, 600n * TR), facts(1, 200n * TR)], [advance], retention, HALF_UP); // thứ tự đưa vào không quan trọng
    const [k1, k2] = [result.get('k1')!, result.get('k2')!];
    expect(k1).toMatchObject({ periodValue: 200n * TR, vat: 0n, gross: 200n * TR, advanceBalanceBefore: 200n * TR, recovery: 40n * TR, advanceBalanceAfter: 160n * TR, retainedBefore: 0n, retention: 10n * TR, retentionCap: 30n * TR, proposed: 150n * TR, errors: [] });
    // Lũy kế 800 triệu = 80% giá hợp đồng: thu hồi hết số dư 160 triệu. Giữ lại 5% × 600 = 30 nhưng trần còn 30 − 10 = 20.
    expect(k2).toMatchObject({ cumulativeValueBefore: 200n * TR, advanceBalanceBefore: 160n * TR, recoveryProjected: 160n * TR, recovery: 160n * TR, advanceBalanceAfter: 0n, retainedBefore: 10n * TR, retentionProjected: 20n * TR, retention: 20n * TR, proposed: 420n * TR, cumulativeGross: 800n * TR, cumulativeProposed: 570n * TR, overCeiling: false });
    expect(k2.recoveryShares).toEqual([{ advanceId: 'tu1', amount: 160n * TR }]);
  });

  it('M4-2: giá trị đề nghị = giá trị kỳ + thuế − thu hồi − giữ lại − khấu trừ khác; thuế, thu hồi, giữ lại tính trên tổng rồi làm tròn một lần', () => {
    const one = rollForward([facts(1, 123_456_789n, { variation: 1_000_001n, priceAdjustment: -456_790n, vatRateBp: 800, otherDeductions: 1_234_567n })], [{ ...advance, terms: byRate(1234) }], { rateBp: 333, capAmount: null, capRateBp: null }, HALF_UP).get('k1')!;
    // giá trị kỳ 124.000.000; thuế 8% = 9.920.000; thu hồi 12,34% = 15.301.600; giữ lại 3,33% = 4.129.200
    expect(one).toMatchObject({ periodValue: 124_000_000n, vat: 9_920_000n, gross: 133_920_000n, recovery: 15_301_600n, retention: 4_129_200n, retentionCap: null, proposed: 133_920_000n - 15_301_600n - 4_129_200n - 1_234_567n });
    // Làm tròn theo quy tắc của hợp đồng (đến nghìn đồng), mỗi số một lần trên tổng kỳ.
    const rounded = rollForward([facts(1, 123_456_789n, { vatRateBp: 1000 })], [{ ...advance, terms: byRate(1500) }], { rateBp: 500, capAmount: null, capRateBp: null }, { mode: 'HALF_UP', unit: 1000n }).get('k1')!;
    expect(rounded).toMatchObject({ vat: 12_346_000n, recovery: 18_519_000n, retention: 6_173_000n });
    // Số lớn vượt giới hạn số nguyên an toàn của số thực vẫn đúng đến từng đồng.
    const huge = rollForward([facts(1, 900_000_000_000_000_001n, { vatRateBp: 1000, ceiling: null })], [], null, HALF_UP).get('k1')!;
    expect(huge).toMatchObject({ vat: 90_000_000_000_000_000n, gross: 990_000_000_000_000_001n, proposed: 990_000_000_000_000_001n });
    expect(huge.errors).toEqual(['Hợp đồng chưa có phiên bản hiệu lực tại ngày cuối kỳ nên chưa xác định được trần thanh toán.']);
  });

  it('M4 bài 3 (phần tính): lũy kế giá trị thanh toán vượt trần của phiên bản hiệu lực thì báo lỗi; trần tăng thì hết lỗi', () => {
    const over = rollForward([facts(1, 400n * TR, { ceiling: 500n * TR }), facts(2, 150n * TR, { ceiling: 500n * TR })], [], null, HALF_UP);
    expect(over.get('k1')).toMatchObject({ overCeiling: false, errors: [] });
    expect(over.get('k2')).toMatchObject({ overCeiling: true, cumulativeGross: 550n * TR, errors: ['Lũy kế giá trị thanh toán 550.000.000 đồng vượt trần thanh toán 500.000.000 đồng của hợp đồng tại ngày cuối kỳ.'] });
    expect(rollForward([facts(1, 400n * TR, { ceiling: 500n * TR }), facts(2, 150n * TR, { ceiling: 560n * TR })], [], null, HALF_UP).get('k2')).toMatchObject({ overCeiling: false, errors: [] });
    // Thuế cũng tính vào lũy kế so với trần.
    expect(rollForward([facts(1, 480n * TR, { ceiling: 500n * TR, vatRateBp: 1000 })], [], null, HALF_UP).get('k1')).toMatchObject({ gross: 528n * TR, overCeiling: true });
  });

  it('M4-2: sửa tay thu hồi tạm ứng chia theo thứ tự tạm ứng, vượt số dư thì lỗi; sửa tay giữ lại vượt trần thì cảnh báo; nhiều tạm ứng', () => {
    const two: AdvanceState[] = [{ id: 'a', terms: byRate(1000), disbursed: 50n * TR, recoveredOutsidePeriods: 20n * TR }, { id: 'b', terms: byRate(1000), disbursed: 100n * TR, recoveredOutsidePeriods: 0n }];
    const auto = rollForward([facts(1, 200n * TR)], two, null, HALF_UP).get('k1')!;
    expect(auto).toMatchObject({ advanceBalanceBefore: 130n * TR, recovery: 40n * TR, recoveryShares: [{ advanceId: 'a', amount: 20n * TR }, { advanceId: 'b', amount: 20n * TR }], recoveryIsManual: false });
    const manual = rollForward([facts(1, 200n * TR, { manualRecovery: 70n * TR, manualRetention: 40n * TR })], two, retention, HALF_UP).get('k1')!;
    expect(manual).toMatchObject({ recoveryProjected: 40n * TR, recovery: 70n * TR, recoveryShares: [{ advanceId: 'a', amount: 30n * TR }, { advanceId: 'b', amount: 40n * TR }], recoveryIsManual: true, advanceBalanceAfter: 60n * TR, retention: 40n * TR, retentionIsManual: true, proposed: 90n * TR, errors: [] });
    expect(manual.warnings).toEqual(['Giữ lại sửa tay làm tổng giữ lại 40.000.000 đồng vượt trần giữ lại 30.000.000 đồng của hợp đồng.']);
    const tooMuch = rollForward([facts(1, 200n * TR, { manualRecovery: 131n * TR })], two, null, HALF_UP).get('k1')!;
    expect(tooMuch.errors).toEqual(['Thu hồi tạm ứng sửa tay 131.000.000 đồng vượt số dư tạm ứng chưa thu hồi 130.000.000 đồng.']);
    expect(rollForward([facts(1, 10n * TR, { otherDeductions: 11n * TR })], [], null, HALF_UP).get('k1')!.errors).toEqual(['Giá trị đề nghị âm (-1.000.000 đồng): các khoản trừ lớn hơn giá trị kỳ.']);
  });

  it('M4-2: kỳ đã trình duyệt dùng lại số đã chụp, không tính lại theo điều khoản mới; chụp rồi đọc lại không sai một đồng', () => {
    const first = rollForward([facts(1, 200n * TR, { vatRateBp: 1000 })], [advance], retention, HALF_UP).get('k1')!;
    const frozen = thaw(JSON.parse(JSON.stringify(freeze(first))));
    expect(frozen).toEqual({ vatRateBp: 1000, vat: 20n * TR, recovery: [{ advanceId: 'tu1', amount: 40n * TR }], retention: 10n * TR });
    // Sau khi chụp: đổi tỷ lệ thu hồi thành 50%, giữ lại 10%, bỏ thuế — kỳ 1 giữ số cũ, kỳ 2 tính theo điều khoản mới trên số dư còn lại.
    const later = rollForward([facts(1, 200n * TR, { frozen }), facts(2, 100n * TR)], [{ ...advance, terms: byRate(5000) }], { ...retention, rateBp: 1000 }, HALF_UP);
    expect(later.get('k1')).toMatchObject({ vat: 20n * TR, recovery: 40n * TR, retention: 10n * TR, proposed: 170n * TR });
    expect(later.get('k2')).toMatchObject({ advanceBalanceBefore: 160n * TR, recovery: 50n * TR, retainedBefore: 10n * TR, retention: 10n * TR });
    expect(thaw(null)).toBeNull();
    expect(thaw({ thue: 1 })).toBeNull();
  });

  it('M4-2: luồng trạng thái — chỉ đi theo đúng bước; kỳ đã chốt không hủy được, phải hủy chốt trước', () => {
    expect([nextStatus('NHAP', 'TRINH_DUYET'), nextStatus('CHO_DUYET', 'DUYET'), nextStatus('DA_DUYET', 'GUI'), nextStatus('DA_GUI', 'CHAP_NHAN'), nextStatus('DUOC_CHAP_NHAN', 'CHOT'), nextStatus('DA_CHOT', 'HUY_CHOT')]).toEqual(['CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT', 'DUOC_CHAP_NHAN']);
    expect([nextStatus('NHAP', 'DUYET'), nextStatus('NHAP', 'GUI'), nextStatus('CHO_DUYET', 'GUI'), nextStatus('DA_DUYET', 'CHOT'), nextStatus('DA_GUI', 'CHOT'), nextStatus('NHAP', 'HUY_CHOT'), nextStatus('DA_CHOT', 'HUY'), nextStatus('HUY', 'HUY'), nextStatus('DA_CHOT', 'TRA_LAI'), nextStatus('NHAP', 'TRA_LAI')]).toEqual(Array(10).fill(null));
    expect([nextStatus('CHO_DUYET', 'TRA_LAI'), nextStatus('DA_DUYET', 'TRA_LAI'), nextStatus('DA_GUI', 'TRA_LAI'), nextStatus('DA_GUI', 'HUY')]).toEqual(['NHAP', 'NHAP', 'NHAP', 'HUY']);
  });

  it('TC-PL-018, M4 bài 7 (phần tính): phần nghiệm thu vượt khối lượng hợp đồng là phát sinh chưa duyệt, không vào giá trị đề nghị', () => {
    const Q = 10_000n;
    const boq: BoqForPayment[] = [{ lineKey: 'b', priceType: 'DON_GIA_CO_DINH', description: 'Cốt thép', quantity: 100n * Q, unitPrice: 2_000_000n, lineValue: 200n * TR }];
    const accepted = new Map([['b', 120n * Q]]);
    expect(payableLimit(boq[0], accepted)).toBe(100n * Q);
    expect(pendingVariationQuantity(boq[0], accepted)).toBe(20n * Q);
    expect(defaultInputs(boq, new Map(), accepted)).toEqual([{ lineKey: 'b', quantity: 100n * Q }]);
    const over = computeLines(boq, new Map(), accepted, [{ lineKey: 'b', quantity: 100n * Q + 1n }], HALF_UP);
    expect(over.lines).toEqual([]);
    expect(over.errors).toEqual(['Dòng "Cốt thép": lũy kế thanh toán 100.0001 vượt khối lượng hợp đồng 100.0000; phần vượt là phát sinh chưa được duyệt nên chưa đưa vào giá trị đề nghị (cần phụ lục có hiệu lực).']);
    // Phụ lục có hiệu lực nâng khối lượng lên 120: phần phát sinh đã được duyệt, thanh toán được.
    const raised = [{ ...boq[0], quantity: 120n * Q }];
    expect(computeLines(raised, new Map(), accepted, [{ lineKey: 'b', quantity: 120n * Q }], HALF_UP)).toMatchObject({ errors: [], lines: [{ amount: 240n * TR }] });
  });
});

describe.skipIf(!hasDatabase)('M4-2: tổng hợp, duyệt, chốt kỳ thanh toán (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let both: TestUser;
  let director: TestUser;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let legal: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let investorId: string;
  let selfId: string;
  let counter = 0;

  interface Fixture { id: string; versionId: string; partId: string; lines: string[] }

  const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[]) => {
    const record = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-TH-${++counter}`, ngay, viTri: 'Trụ T3', ketLuan: 'DAT', tonTai: null, dong }).expect(201);
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.body.id}/trinh-ky`).expect(201);
    expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.body.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
  };
  /** Hợp đồng nhận thầu giả lập: một phần đơn giá cố định, các dòng [khối lượng, đơn giá]. */
  const makeContract = async (so: string, giaTri: string, dong: [string, string][], extra: Record<string, unknown> = {}): Promise<Fixture> => {
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so, ngayKy: '2026-08-01', benGiaoId: investorId, benNhanId: selfId, giaTri, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }], ...extra });
    const lines: string[] = [];
    for (const [i, [khoiLuong, donGia]] of dong.entries()) lines.push((await api(t.app, editor).post(`/phien-ban/${c.versions[0].id}/boq`, { phanId: c.parts[0].id, noiDung: `Công việc giả lập ${i + 1}`, donVi: 'm3', khoiLuong, donGia }).expect(201)).body.lineKey);
    await activateViaApi(t.app, editor, director, c.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    return { id: c.id, versionId: c.versions[0].id, partId: c.parts[0].id, lines };
  };
  const makeAdvance = async (hopDongId: string, body: Record<string, unknown>) => {
    const advance = (await api(t.app, accountant).post(`/hop-dong/${hopDongId}/tam-ung`, body).expect(201)).body;
    const cap = (await api(t.app, accountant).post(`/tam-ung/${advance.id}/cap`, { ngay: '2026-08-10', soTien: body.giaTri as string, chungTu: 'UNC giả lập' }).expect(201)).body;
    await api(t.app, chiefAccountant).post(`/cap-tam-ung/${cap.id}/quyet-dinh`, { dongY: true }).expect(201);
    return advance.id as string;
  };
  const newPeriod = async (user: TestUser, hopDongId: string, tuNgay: string, denNgay: string) => (await api(t.app, user).post(`/hop-dong/${hopDongId}/thanh-toan/ky`, { tuNgay, denNgay }).expect(201)).body;
  /** M11-4: một thay đổi loại điều chỉnh giá ĐÃ CHẤP THUẬN của hợp đồng chứa kỳ (dựng thẳng vào cơ sở dữ liệu) — căn cứ cho số điều chỉnh giá nhập tay. */
  const approvedPriceChange = async (periodId: string) => {
    const period = await t.prisma.paymentPeriod.findUniqueOrThrow({ where: { id: periodId } });
    const seq = (await t.prisma.contractChange.count({ where: { contractId: period.contractId } })) + 1;
    const change = await t.prisma.contractChange.create({
      data: { projectId: period.projectId, contractId: period.contractId, seq, number: `DCG-${String(seq).padStart(3, '0')}`, kind: 'DIEU_CHINH_GIA', title: 'Điều chỉnh giá giả lập', origin: 'BIEN_DONG_GIA', eventDate: new Date('2026-09-01'), status: 'CHAP_THUAN', isSubcontract: false, decisionResult: 'CHAP_THUAN' },
    });
    return change.id;
  };
  const view = async (id: string, user: TestUser = editor) => (await api(t.app, user).get(`/thanh-toan/ky/${id}`).expect(200)).body;
  const step = (user: TestUser, id: string, buoc: string, body?: object) => api(t.app, user).post(`/thanh-toan/ky/${id}/${buoc}`, body);
  const confirmRegime = async (hopDongId: string) => {
    await api(t.app, director).put(`/hop-dong/${hopDongId}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' }).expect(200);
    await api(t.app, legal).post(`/hop-dong/${hopDongId}/quy-dinh-ap-dung/xac-nhan`).expect(201);
  };
  const soDu = async (hopDongId: string) => (await api(t.app, accountant).get(`/hop-dong/${hopDongId}/tam-ung`).expect(200)).body[0].soDu as string;

  let k1: Fixture;
  let period1: string;
  let period2: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (tổng hợp thanh toán)');
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'DAU_TU_CONG' } });
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    both = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (tổng hợp)', ['CHU_DAU_TU'])).id;
    selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập, tổng hợp)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);
    // Hợp đồng 1 tỷ: tạm ứng 200 triệu thu hồi 20% mỗi kỳ, thu hồi hết khi lũy kế đạt 80%; giữ lại 5%, trần 3% giá hợp đồng.
    k1 = await makeContract('HĐ-TH-01', '1000000000', [['400', '2000000'], ['100', '2000000']]);
    await makeAdvance(k1.id, { giaTri: '200000000', cachThuHoi: 'THEO_TY_LE', tyLeThuHoiPhanVan: 2000, ketThucThuHoiPhanVan: 8000 });
    await api(t.app, accountant).put(`/hop-dong/${k1.id}/giu-lai`, { tyLePhanVan: 500, tranTyLePhanVan: 300, loaiHoanTra: 'KHI_HET_BAO_HANH', dieuKienHoanTra: 'Biên bản hoàn thành bảo hành (giả lập)' }).expect(200);
    await accept(k1.id, '2026-09-20', [{ dongBoqKey: k1.lines[0], khoiLuong: '100' }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M4-2: tổng hợp kỳ 1 — thu hồi tạm ứng và giữ lại dự kiến theo hợp đồng; khấu trừ khác theo danh mục cấu hình; sửa tay phải có lý do', async () => {
    const created = await newPeriod(editor, k1.id, '2026-09-01', '2026-09-30');
    period1 = created.id;
    expect(created.tongHop).toMatchObject({
      giaTriThucHien: '200000000', phatSinhDaDuyet: '0', dieuChinhGia: '0', giaTriKy: '200000000', congThueGtgt: false, thueGtgt: '0', giaTriSauThue: '200000000',
      tamUng: { soDuTruocKy: '200000000', thuHoiDuKien: '40000000', thuHoi: '40000000', suaTay: false, soDuSauKy: '160000000' },
      giuLai: { daGiuLaiTruocKy: '0', duKien: '10000000', giuLai: '10000000', suaTay: false, tran: '30000000' },
      khauTruKhac: [], tongKhauTruKhac: '0', giaTriDeNghi: '150000000', giaTriDuocChapNhan: null, tranThanhToan: '1000000000', vuotTran: false, loi: [],
    });
    // PL-21: chưa đến mốc thu hồi hết thì không cảnh báo.
    expect(created.tongHop.kiemTraPhapLy).toMatchObject([{ ruleCode: 'PL-21-THU-HOI-HET', outcome: 'DAT' }]);
    expect(created.tongHop.canhBao).toEqual([]);

    // Danh mục khấu trừ là cấu hình: có mặc định, loại ngoài danh mục bị từ chối.
    expect((await api(t.app, editor).get('/cau-hinh/thanh-toan/khau-tru').expect(200)).body.danhMuc.map((d: { ma: string }) => d.ma)).toEqual(expect.arrayContaining(['PHAT', 'VAT_TU_CAP_HO']));
    await api(t.app, editor).put('/cau-hinh/thanh-toan/khau-tru', { danhMuc: [{ ma: 'PHAT', ten: 'Phạt' }] }).expect(403);
    const put = (body: object, user = editor) => api(t.app, user).put(`/thanh-toan/ky/${period1}/tong-hop`, body);
    await put({ khauTruKhac: [{ loai: 'KHONG_CO', dienGiai: 'Loại lạ', soTien: '1' }] }).expect(400);
    await put({ khauTruKhac: [{ loai: 'PHAT', dienGiai: 'Phạt giả lập', soTien: '0' }] }).expect(400);
    await put({ thuHoiTamUng: { soTien: '50000000' } }).expect(400); // sửa tay không có lý do
    await put({ giuLai: { soTien: '1.5', lyDo: 'Số lẻ' } }).expect(400); // không nhận số thực
    await put({ congThueGtgt: true }).expect(400); // hợp đồng chưa khai thuế suất
    await put({ dieuChinhGia: { soTien: '-1000000' } }).expect(400); // điều chỉnh giá không có căn cứ
    // M11-4 (docs/47 mục 4.5): số điều chỉnh giá nhập tay khác 0 phải chọn thay đổi loại điều chỉnh giá đã chấp thuận làm căn cứ.
    await put({ dieuChinhGia: { soTien: '-1000000', canCu: 'Biên bản điều chỉnh giá giả lập' } }).expect(400);
    const priceChangeId = await approvedPriceChange(period1);
    await put({}, chief).expect(403);
    const edited = (await put({ thuHoiTamUng: { soTien: '50000000', lyDo: 'Theo thỏa thuận giả lập ngày 30/9' }, giuLai: { soTien: '8000000', lyDo: 'Chủ đầu tư giả lập đồng ý giảm' }, dieuChinhGia: { soTien: '-1000000', canCu: 'Biên bản điều chỉnh giá giả lập', thayDoiId: priceChangeId }, khauTruKhac: [{ loai: 'PHAT', dienGiai: 'Phạt chậm tiến độ giả lập', soTien: '3000000' }, { loai: 'VAT_TU_CAP_HO', dienGiai: 'Thép chủ đầu tư cấp (giả lập)', soTien: '2000000' }] }).expect(200)).body;
    // 200 − 1 = 199 triệu; − 50 thu hồi − 8 giữ lại − 5 khấu trừ = 136 triệu. Số dự kiến vẫn hiện để so: 20% × 199 = 39,8; 5% × 199 = 9,95.
    expect(edited.tongHop).toMatchObject({ giaTriKy: '199000000', tamUng: { thuHoiDuKien: '39800000', thuHoi: '50000000', suaTay: true, lyDoSuaTay: 'Theo thỏa thuận giả lập ngày 30/9', soDuSauKy: '150000000' }, giuLai: { duKien: '9950000', giuLai: '8000000', suaTay: true }, tongKhauTruKhac: '5000000', giaTriDeNghi: '136000000' });
    expect(edited.tongHop.khauTruKhac.map((d: Record<string, string>) => [d.loai, d.soTien])).toEqual([['PHAT', '3000000'], ['VAT_TU_CAP_HO', '2000000']]);
    // Bỏ sửa tay: quay về số dự kiến. Trường không gửi thì giữ nguyên.
    const reset = (await put({ thuHoiTamUng: null, giuLai: null, dieuChinhGia: { soTien: '0' }, khauTruKhac: [] }).expect(200)).body;
    expect(reset.tongHop).toMatchObject({ giaTriKy: '200000000', tamUng: { thuHoi: '40000000', suaTay: false, lyDoSuaTay: null }, giuLai: { giuLai: '10000000', suaTay: false }, khauTruKhac: [], giaTriDeNghi: '150000000' });
    expect((await view(period1)).tongHop.giaTriDeNghi).toBe('150000000');
    expect((await t.prisma.auditLog.findMany({ where: { entityType: 'PaymentPeriod', entityId: period1, action: 'SUA_TONG_HOP' } })).length).toBe(2);
  });

  it('PL-13, M4 bài 5: người lập không tự duyệt; hợp đồng chưa xác nhận quy định áp dụng thì không gửi được hồ sơ thanh toán; xác nhận xong thì gửi được', async () => {
    await step(chief, period1, 'trinh-duyet').expect(403);
    await step(director, period1, 'duyet', { dongY: true }).expect(409); // chưa trình
    expect((await step(editor, period1, 'trinh-duyet').expect(201)).body).toMatchObject({ status: 'CHO_DUYET', tongHop: { giaTriDeNghi: '150000000' } });
    // Đã trình: không sửa dòng, không sửa tổng hợp, không xóa.
    await api(t.app, editor).put(`/thanh-toan/ky/${period1}`, { dong: [] }).expect(409);
    await api(t.app, editor).put(`/thanh-toan/ky/${period1}/tong-hop`, { khauTruKhac: [] }).expect(409);
    await api(t.app, editor).delete(`/thanh-toan/ky/${period1}`).expect(409);
    await step(editor, period1, 'duyet', { dongY: true }).expect(403); // phòng hợp đồng không có quyền duyệt
    await step(editor, period1, 'gui').expect(409); // chưa duyệt
    // Trả lại phải có lý do; trả lại rồi trình lại.
    await step(director, period1, 'duyet', { dongY: false }).expect(400);
    expect((await step(director, period1, 'duyet', { dongY: false, lyDo: 'Bổ sung biên bản giả lập' }).expect(201)).body).toMatchObject({ status: 'NHAP', returnReason: 'Bổ sung biên bản giả lập' });
    await step(editor, period1, 'trinh-duyet').expect(201);
    expect((await step(director, period1, 'duyet', { dongY: true }).expect(201)).body.status).toBe('DA_DUYET');

    // PL-13: quy định áp dụng chưa được xác nhận → không gửi được, kỳ giữ nguyên trạng thái.
    const blocked = await step(editor, period1, 'gui').expect(409);
    expect(blocked.body.message).toBe('Chưa gửi được hồ sơ thanh toán: Chưa xác nhận quy định áp dụng cho hợp đồng (PL-13).');
    expect((await view(period1)).status).toBe('DA_DUYET');
    await confirmRegime(k1.id);
    await step(chief, period1, 'gui').expect(403);
    expect((await step(editor, period1, 'gui', { ngayGui: '2026-10-02' }).expect(201)).body).toMatchObject({ status: 'DA_GUI', sentDate: '2026-10-02T00:00:00.000Z' });
    expect((await t.prisma.auditLog.findMany({ where: { entityType: 'PaymentPeriod', entityId: period1 }, orderBy: { at: 'asc' } })).map((a) => a.action).slice(-5)).toEqual(['TRINH_DUYET', 'TRA_LAI', 'TRINH_DUYET', 'DUYET', 'GUI']);
  });

  it('M4 bài 2: chốt kỳ ghi thu hồi tạm ứng theo tỷ lệ và giữ lại có trần vào sổ; kỳ 2 nối số dư; hủy chốt hoàn lại đúng', async () => {
    // Kế toán ghi giá trị được chấp nhận rồi chốt; người khác không chốt được; phải đi đúng bước.
    await step(accountant, period1, 'chot').expect(409);
    await step(editor, period1, 'chap-nhan', { giaTriDuocChapNhan: '150000000' }).expect(403);
    await step(accountant, period1, 'chap-nhan', { giaTriDuocChapNhan: '-1' }).expect(400);
    expect((await step(accountant, period1, 'chap-nhan', { giaTriDuocChapNhan: '149500000' }).expect(201)).body).toMatchObject({ status: 'DUOC_CHAP_NHAN', tongHop: { giaTriDeNghi: '150000000', giaTriDuocChapNhan: '149500000' } });
    expect(await soDu(k1.id)).toBe('200000000'); // chưa chốt thì sổ chưa đổi
    await step(editor, period1, 'chot').expect(403);
    const closed = (await step(accountant, period1, 'chot').expect(201)).body;
    expect(closed.status).toBe('DA_CHOT');
    expect(closed.lockedAt).not.toBeNull();
    expect((await t.prisma.advanceRecovery.findMany({ where: { paymentPeriodId: period1 } })).map((r) => [r.amount, r.periodRef, r.date.toISOString().slice(0, 10)])).toEqual([[40_000_000n, 'Kỳ thanh toán 1', '2026-09-30']]);
    expect((await t.prisma.retentionEntry.findMany({ where: { contractId: k1.id } })).map((r) => r.amount)).toEqual([10_000_000n]);
    expect(await soDu(k1.id)).toBe('160000000');
    await step(accountant, period1, 'chot').expect(409);
    await step(director, period1, 'huy', { lyDo: 'Thử hủy kỳ đã chốt' }).expect(409);

    // GY-0045: phần chưa được chấp nhận chỉ để xem; ghi lý do được cả khi kỳ đã chốt, không đổi số tiền, trạng thái, sổ, công nợ.
    const debt = async () => (await api(t.app, accountant).get(`/hop-dong/${k1.id}/cong-no`).expect(200)).body;
    const debtBefore = await debt();
    expect(closed.tongHop).toMatchObject({ giaTriDeNghi: '150000000', giaTriDuocChapNhan: '149500000', chuaDuocChapNhan: '500000', lyDoKhongChapNhan: null });
    await step(editor, period1, 'ly-do-khong-chap-nhan', { lyDoKhongChapNhan: 'Không có quyền' }).expect(403);
    const noted = (await step(accountant, period1, 'ly-do-khong-chap-nhan', { lyDoKhongChapNhan: '  Chủ đầu tư giả lập cắt khối lượng chưa đủ hồ sơ  ' }).expect(201)).body;
    expect(noted).toMatchObject({ status: 'DA_CHOT', lockedAt: closed.lockedAt, tongHop: { ...closed.tongHop, lyDoKhongChapNhan: 'Chủ đầu tư giả lập cắt khối lượng chưa đủ hồ sơ' } });
    expect(noted.shortfallReason).toBeUndefined();
    await step(accountant, period1, 'ly-do-khong-chap-nhan', {}).expect(400); // thiếu ô thì không được xóa lý do đã ghi
    expect((await t.prisma.paymentPeriod.findUniqueOrThrow({ where: { id: period1 } })).shortfallReason).toBe('Chủ đầu tư giả lập cắt khối lượng chưa đủ hồ sơ');
    expect(await debt()).toEqual(debtBefore);
    expect(await soDu(k1.id)).toBe('160000000');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'PaymentPeriod', entityId: period1, action: 'GHI_LY_DO' } })).toBe(1);

    // Kỳ 2: nghiệm thu thêm 300 m3 → 600 triệu; lũy kế 800 triệu = 80% → thu hồi hết 160 triệu; giữ lại 5% = 30 nhưng trần còn 20.
    await accept(k1.id, '2026-10-15', [{ dongBoqKey: k1.lines[0], khoiLuong: '300' }]);
    const second = await newPeriod(editor, k1.id, '2026-10-01', '2026-10-31');
    period2 = second.id;
    expect(second.tongHop).toMatchObject({
      giaTriKy: '600000000', tamUng: { soDuTruocKy: '160000000', thuHoiDuKien: '160000000', thuHoi: '160000000', soDuSauKy: '0' }, giuLai: { daGiuLaiTruocKy: '10000000', duKien: '20000000', giuLai: '20000000', tran: '30000000' },
      giaTriDeNghi: '420000000', luyKe: { giaTriSauThueKyTruoc: '200000000', giaTriSauThueDenKyNay: '800000000', deNghiDenKyNay: '570000000' },
    });
    expect(second.tongHop.tamUng.lyDoDuKien).toEqual(['Lũy kế đạt mốc kết thúc thu hồi: thu hồi hết số dư.']);
    // Sửa tay vượt số dư: lưu được để người lập thấy lỗi, nhưng không trình duyệt được.
    const over = (await api(t.app, editor).put(`/thanh-toan/ky/${period2}/tong-hop`, { thuHoiTamUng: { soTien: '160000001', lyDo: 'Nhập thử' } }).expect(200)).body;
    expect(over.tongHop.loi).toEqual(['Thu hồi tạm ứng sửa tay 160.000.001 đồng vượt số dư tạm ứng chưa thu hồi 160.000.000 đồng.']);
    expect((await step(editor, period2, 'trinh-duyet').expect(400)).body.chiTiet).toEqual(over.tongHop.loi);
    await api(t.app, editor).put(`/thanh-toan/ky/${period2}/tong-hop`, { thuHoiTamUng: null }).expect(200);
    await step(editor, period2, 'trinh-duyet').expect(201);
    await step(director, period2, 'duyet', { dongY: true }).expect(201);
    await step(editor, period2, 'gui').expect(201);
    await step(accountant, period2, 'chap-nhan', { giaTriDuocChapNhan: '420000000' }).expect(201);
    await step(accountant, period2, 'chot').expect(201);
    expect(await soDu(k1.id)).toBe('0');
    expect((await t.prisma.retentionEntry.findMany({ where: { contractId: k1.id }, orderBy: { date: 'asc' } })).map((r) => r.amount)).toEqual([10_000_000n, 20_000_000n]);
    const list = (await api(t.app, director).get(`/hop-dong/${k1.id}/thanh-toan/ky`).expect(200)).body;
    expect(list.map((p: Record<string, unknown>) => [p.periodNo, p.status, p.giaTriKyNay, p.giaTriDeNghi])).toEqual([[1, 'DA_CHOT', '200000000', '150000000'], [2, 'DA_CHOT', '600000000', '420000000']]);
    expect(list.map((p: Record<string, unknown>) => [p.chuaDuocChapNhan, p.lyDoKhongChapNhan, p.shortfallReason])).toEqual([['500000', 'Chủ đầu tư giả lập cắt khối lượng chưa đủ hồ sơ', undefined], ['0', null, undefined]]);
    await step(accountant, period2, 'ly-do-khong-chap-nhan', { lyDoKhongChapNhan: 'Không có phần chênh' }).expect(409);

    // Hủy chốt: quyền riêng (kế toán trưởng), phải có lý do, phải hủy kỳ chốt sau cùng trước.
    await step(accountant, period2, 'huy-chot', { lyDo: 'Kế toán thường không có quyền' }).expect(403);
    await step(director, period2, 'huy-chot', { lyDo: 'Giám đốc dự án không có quyền' }).expect(403);
    await step(chiefAccountant, period2, 'huy-chot', {}).expect(400);
    expect((await step(chiefAccountant, period1, 'huy-chot', { lyDo: 'Thử hủy kỳ 1 khi kỳ 2 đã chốt' }).expect(409)).body.message).toContain('phải hủy chốt kỳ sau trước');
    const reopened = (await step(chiefAccountant, period2, 'huy-chot', { lyDo: 'Chủ đầu tư giả lập yêu cầu tính lại' }).expect(201)).body;
    expect(reopened).toMatchObject({ status: 'DUOC_CHAP_NHAN', lockedAt: null, unlockReason: 'Chủ đầu tư giả lập yêu cầu tính lại' });
    // Hoàn lại đúng: sổ tạm ứng và sổ giữ lại chỉ còn phần của kỳ 1.
    expect(await soDu(k1.id)).toBe('160000000');
    expect(await t.prisma.advanceRecovery.count({ where: { paymentPeriodId: period2 } })).toBe(0);
    expect((await t.prisma.retentionEntry.findMany({ where: { contractId: k1.id } })).map((r) => r.amount)).toEqual([10_000_000n]);
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { entityType: 'PaymentPeriod', entityId: period2, action: 'HUY_CHOT' } });
    expect(audit.after).toMatchObject({ lyDo: 'Chủ đầu tư giả lập yêu cầu tính lại' });
    expect(JSON.stringify(audit.before)).toContain('160000000'); // vết dòng sổ đã xóa
    // Số của kỳ vẫn là số đã chụp; chốt lại thì sổ ghi lại đúng như cũ.
    expect((await view(period2)).tongHop).toMatchObject({ tamUng: { thuHoi: '160000000' }, giuLai: { giuLai: '20000000' }, giaTriDeNghi: '420000000' });
    await step(accountant, period2, 'chot').expect(201);
    expect(await soDu(k1.id)).toBe('0');
    expect(await t.prisma.retentionEntry.count({ where: { contractId: k1.id } })).toBe(2);
  });

  it('M4 bài 3: lũy kế giá trị thanh toán vượt trần thì chặn; có phụ lục tăng giá hiệu lực thì qua; người lập không tự duyệt', async () => {
    const k3 = await makeContract('HĐ-TH-03', '500000000', [['250', '2000000']]);
    await accept(k3.id, '2026-09-20', [{ dongBoqKey: k3.lines[0], khoiLuong: '250' }]);
    const period = await newPeriod(both, k3.id, '2026-09-01', '2026-09-30');
    expect(period.tongHop).toMatchObject({ giaTriSauThue: '500000000', tranThanhToan: '500000000', vuotTran: false, loi: [] }); // đúng bằng trần thì chưa vượt
    // Thêm 50 triệu điều chỉnh giá theo thay đổi đã chấp thuận → 550 triệu > trần 500 triệu. (M11-4: phát sinh không còn nhập tay.)
    const over = (await api(t.app, both).put(`/thanh-toan/ky/${period.id}/tong-hop`, { dieuChinhGia: { soTien: '50000000', canCu: 'Quyết định điều chỉnh giá giả lập số 05', thayDoiId: await approvedPriceChange(period.id) } }).expect(200)).body;
    expect(over.tongHop).toMatchObject({ dieuChinhGia: '50000000', giaTriSauThue: '550000000', vuotTran: true, loi: ['Lũy kế giá trị thanh toán 550.000.000 đồng vượt trần thanh toán 500.000.000 đồng của hợp đồng tại ngày cuối kỳ.'] });
    const blocked = await step(both, period.id, 'trinh-duyet').expect(400);
    expect(blocked.body.message).toBe('Kỳ thanh toán vượt trần thanh toán của hợp đồng.');
    expect((await view(period.id, both)).status).toBe('NHAP');
    // Phụ lục tăng giá còn chờ ký: trần chưa đổi, vẫn chặn.
    const amendment = (await api(t.app, editor).post(`/hop-dong/${k3.id}/phu-luc`, { so: 'PL-TH-01', ngayKy: '2026-09-25', ngayHieuLuc: '2026-09-25', giaTri: '560000000' }).expect(201)).body;
    await api(t.app, editor).post(`/phien-ban/${amendment.id}/trinh-ky`).expect(201);
    await step(both, period.id, 'trinh-duyet').expect(400);
    // Phụ lục có hiệu lực trước ngày cuối kỳ: trần 560 triệu → qua.
    await api(t.app, director).post(`/phien-ban/${amendment.id}/hieu-luc`).expect(201);
    expect((await step(both, period.id, 'trinh-duyet').expect(201)).body).toMatchObject({ status: 'CHO_DUYET', tongHop: { tranThanhToan: '560000000', vuotTran: false, giaTriDeNghi: '550000000' } });
    // Người lập (kiêm vai trò giám đốc dự án) không tự duyệt kỳ của mình.
    expect((await step(both, period.id, 'duyet', { dongY: true }).expect(403)).body.message).toMatch(/không được tự duyệt/);
    await step(director, period.id, 'duyet', { dongY: true }).expect(201);
    // M14-2b: duyệt kỳ đi qua bộ luồng duyệt chung — truy vết người trình, người duyệt; số tiền so hạn mức là giá trị đề nghị.
    const trail = (await api(t.app, director).get(`/luong-duyet?loai=KY_THANH_TOAN&chungTuId=${period.id}`).expect(200)).body.lanTrinh;
    expect(trail[0]).toMatchObject({ trangThai: 'DA_DUYET', soTien: '550000000', nguoiTrinh: { id: both.id }, cap: [{ buoc: [{ quyetDinh: 'DUYET', nguoi: { id: director.id } }] }] });
    // Hủy kỳ (đã duyệt, chưa chốt): giữ bản ghi, không còn tính vào lũy kế.
    await step(editor, period.id, 'huy', { lyDo: 'Phòng hợp đồng không hủy được kỳ đã duyệt' }).expect(403);
    expect((await step(director, period.id, 'huy', { lyDo: 'Lập lại theo yêu cầu giả lập' }).expect(201)).body).toMatchObject({ status: 'HUY', cancelReason: 'Lập lại theo yêu cầu giả lập', tongHop: null });
    expect((await newPeriod(editor, k3.id, '2026-09-01', '2026-09-30')).tongHop).toMatchObject({ giaTriKy: '500000000', luyKe: { giaTriSauThueKyTruoc: '0' } });
  });

  it('PL-21 (TC-PL-007), M4 bài 6: đến mốc thu hồi hết theo bộ quy tắc mà còn dư tạm ứng thì cảnh báo, không chặn; vốn tư nhân không áp', async () => {
    // Tạm ứng 300 triệu, thu hồi 10% mỗi kỳ, hợp đồng không ghi mốc thu hồi hết. Kỳ 600 triệu: thu hồi 60, còn dư 240;
    // tổng thanh toán kể cả tạm ứng 900 triệu ≥ 80% giá hợp đồng (mốc trong bộ quy tắc, chưa đối chiếu) → cảnh báo.
    const k6 = await makeContract('HĐ-TH-06', '1000000000', [['500', '2000000']]);
    await makeAdvance(k6.id, { giaTri: '300000000', cachThuHoi: 'THEO_TY_LE', tyLeThuHoiPhanVan: 1000 });
    await accept(k6.id, '2026-09-20', [{ dongBoqKey: k6.lines[0], khoiLuong: '300' }]);
    const period = await newPeriod(editor, k6.id, '2026-09-01', '2026-09-30');
    expect(period.tongHop).toMatchObject({ tamUng: { thuHoi: '60000000', soDuSauKy: '240000000' }, loi: [] });
    expect(period.tongHop.kiemTraPhapLy).toMatchObject([{ ruleCode: 'PL-21-THU-HOI-HET', outcome: 'CANH_BAO', rule: { action: 'CANH_BAO' } }]);
    expect(period.tongHop.kiemTraPhapLy[0].rule.legalStatus).not.toBe('PHAP_CHE_XAC_NHAN'); // chưa được pháp chế xác nhận nên chỉ cảnh báo
    expect(period.tongHop.canhBao).toHaveLength(1);
    expect(period.tongHop.canhBao[0]).toContain('Lũy kế thanh toán đã đạt mốc thu hồi hết nhưng còn dư tạm ứng 240000000 đồng.');
    expect(period.tongHop.canhBao[0]).toContain('trạng thái pháp lý: ');
    // Chỉ cảnh báo: vẫn trình duyệt được; kết quả kiểm tra được lưu kèm mã và phiên bản quy tắc.
    await step(editor, period.id, 'trinh-duyet').expect(201);
    const stored = await t.prisma.legalCheckResult.findMany({ where: { entityType: 'PaymentPeriod', entityId: period.id } });
    expect(stored).toMatchObject([{ ruleCode: 'PL-21-THU-HOI-HET', outcome: 'CANH_BAO' }]);
    expect(stored[0].ruleVersion).toBeGreaterThanOrEqual(1);
    // Không quy tắc nào của bộ quy tắc được tự bật CHAN.
    expect(await t.prisma.legalRule.count({ where: { code: 'PL-21-THU-HOI-HET', action: 'CHAN' } })).toBe(0);
    // Hợp đồng vốn tư nhân: quy tắc không áp, không cảnh báo.
    await t.prisma.contract.update({ where: { id: k6.id }, data: { regimeFundingSource: 'TU_NHAN' } });
    expect((await view(period.id)).tongHop).toMatchObject({ kiemTraPhapLy: [], canhBao: [] });
  });

  it('TC-PL-018, M4 bài 7: phát sinh chưa duyệt không vào giá trị đề nghị; có phụ lục hiệu lực hoặc văn bản duyệt thì mới vào', async () => {
    // Dòng 2 hợp đồng 100, đã nghiệm thu 120: 20 vượt hợp đồng là phát sinh chờ duyệt.
    const k7 = await makeContract('HĐ-TH-07', '1000000000', [['400', '2000000'], ['100', '2000000']]);
    await accept(k7.id, '2026-09-20', [{ dongBoqKey: k7.lines[1], khoiLuong: '120' }]);
    const period = await newPeriod(editor, k7.id, '2026-09-01', '2026-09-30');
    const row = (body: { dong: { lineKey: string }[] }) => body.dong.find((r) => r.lineKey === k7.lines[1]) as unknown as Record<string, unknown>;
    expect(row(period)).toMatchObject({ luyKeNghiemThu: '120.0000', khoiLuongKyNay: '100.0000', toiDaKyNay: '100.0000', phatSinhChoDuyet: '20.0000', amount: '200000000' });
    expect(period.tongHop).toMatchObject({ giaTriThucHien: '200000000', phatSinhDaDuyet: '0', giaTriDeNghi: '200000000' }); // không phải 240 triệu
    const over = await api(t.app, editor).put(`/thanh-toan/ky/${period.id}`, { dong: [{ dongBoqKey: k7.lines[1], khoiLuong: '120' }] }).expect(400);
    expect(over.body.chiTiet[0]).toContain('phần vượt là phát sinh chưa được duyệt nên chưa đưa vào giá trị đề nghị');
    // M11-4 (docs/47 mục 4.5): phát sinh không còn nhập tay, kể cả khi có ghi văn bản — phải lấy từ thay đổi hợp đồng đã chấp thuận.
    const noBasis = await api(t.app, editor).put(`/thanh-toan/ky/${period.id}/tong-hop`, { phatSinhDaDuyet: { soTien: '40000000', canCu: 'Văn bản giả lập' } }).expect(400);
    expect(noBasis.body.message).toBe('Phát sinh không còn nhập tay: hãy đưa vào kỳ từ thay đổi hợp đồng loại phát sinh đã được chấp thuận (TC-PL-018).');
    expect((await view(period.id)).tongHop.giaTriDeNghi).toBe('200000000');
    // Phụ lục nâng khối lượng dòng 2 lên 120 còn nháp: chưa đổi gì. Có hiệu lực rồi: phần phát sinh đã duyệt, thanh toán được.
    const amendment = (await api(t.app, editor).post(`/hop-dong/${k7.id}/phu-luc`, { so: 'PL-TH-07', ngayKy: '2026-09-28', ngayHieuLuc: '2026-09-28', giaTri: '1040000000' }).expect(201)).body;
    const copied = await t.prisma.boqLine.findFirstOrThrow({ where: { versionId: amendment.id, lineKey: k7.lines[1] } });
    await api(t.app, editor).patch(`/boq/${copied.id}`, { khoiLuong: '120' }).expect(200);
    expect(row(await view(period.id))).toMatchObject({ toiDaKyNay: '100.0000', phatSinhChoDuyet: '20.0000' });
    await activateViaApi(t.app, editor, director, amendment.id);
    expect(row(await view(period.id))).toMatchObject({ khoiLuongHopDong: '120.0000', toiDaKyNay: '120.0000', phatSinhChoDuyet: '0.0000' });
    const saved = (await api(t.app, editor).put(`/thanh-toan/ky/${period.id}`, { dong: [{ dongBoqKey: k7.lines[1], khoiLuong: '120' }] }).expect(200)).body;
    expect(saved.tongHop).toMatchObject({ giaTriThucHien: '240000000', giaTriDeNghi: '240000000', tranThanhToan: '1040000000' });
  });

  it('M4-2: phải trình và chốt theo thứ tự kỳ; phạm vi dự án và che số tiền của hợp đồng giao thầu áp cho cả tổng hợp và các bước', async () => {
    const k8 = await makeContract('HĐ-TH-08', '1000000000', [['500', '2000000']]);
    await confirmRegime(k8.id);
    await accept(k8.id, '2026-09-20', [{ dongBoqKey: k8.lines[0], khoiLuong: '100' }]);
    const first = await newPeriod(editor, k8.id, '2026-09-01', '2026-09-30');
    await accept(k8.id, '2026-10-20', [{ dongBoqKey: k8.lines[0], khoiLuong: '50' }]);
    const second = await newPeriod(editor, k8.id, '2026-10-01', '2026-10-31');
    expect((await step(editor, second.id, 'trinh-duyet').expect(409)).body.message).toContain('Kỳ 1 còn ở trạng thái nháp');
    // Kỳ 1 không còn là kỳ mới nhất: không sửa tổng hợp, không hủy.
    await api(t.app, editor).put(`/thanh-toan/ky/${first.id}/tong-hop`, { khauTruKhac: [] }).expect(409);
    await step(editor, first.id, 'huy', { lyDo: 'Thử hủy kỳ giữa' }).expect(409);
    for (const id of [first.id, second.id]) {
      await step(editor, id, 'trinh-duyet').expect(201);
      await step(director, id, 'duyet', { dongY: true }).expect(201);
      await step(editor, id, 'gui').expect(201);
      await step(accountant, id, 'chap-nhan', { giaTriDuocChapNhan: '1' }).expect(201);
    }
    expect((await step(accountant, second.id, 'chot').expect(409)).body.message).toContain('Kỳ 1 chưa chốt');
    await step(accountant, first.id, 'chot').expect(201);
    await step(accountant, second.id, 'chot').expect(201);
    // Hợp đồng không có tạm ứng, giữ lại: chốt không ghi dòng sổ nào.
    expect(await t.prisma.retentionEntry.count({ where: { contractId: k8.id } })).toBe(0);

    // Người ngoài dự án: không thấy, không làm được bước nào.
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (tổng hợp thanh toán)');
    const outsider = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: otherProjectId }, { role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }, { role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    await api(t.app, outsider).put(`/thanh-toan/ky/${second.id}/tong-hop`, {}).expect(404);
    for (const buoc of ['trinh-duyet', 'duyet', 'tra-lai', 'gui', 'chap-nhan', 'chot', 'huy-chot', 'huy']) await step(outsider, second.id, buoc, { lyDo: 'x', dongY: true, giaTriDuocChapNhan: '1' }).expect(404);
    await api(t.app).post(`/thanh-toan/ky/${second.id}/chot`).expect(401);

    // Kỳ của hợp đồng giao thầu: chỉ huy trưởng không thấy tổng hợp (mọi số đều suy ra từ đơn giá giao thầu).
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (tổng hợp)', ['THAU_PHU']);
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: 'HĐTP-TH-08', ngayKy: '2026-08-15', benGiaoId: selfId, benNhanId: subPartner.id, giaTri: '210000000', hopDongChaId: k8.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    const subLine = (await api(t.app, editor).post(`/phien-ban/${sub.versions[0].id}/boq`, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '100', donGia: '2100000', dongChaLineKey: k8.lines[0] }).expect(201)).body.lineKey;
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    await accept(sub.id, '2026-09-20', [{ dongBoqKey: subLine, khoiLuong: '60' }]);
    const subPeriod = await newPeriod(editor, sub.id, '2026-09-01', '2026-09-30');
    expect(subPeriod.tongHop).toMatchObject({ giaTriThucHien: '126000000', giaTriDeNghi: '126000000' });
    const submitted = (await step(editor, subPeriod.id, 'trinh-duyet').expect(201)).body;
    expect(submitted.tongHop.giaTriDeNghi).toBe('126000000');
    const seenByChief = await view(subPeriod.id, chief);
    expect(seenByChief).toMatchObject({ status: 'CHO_DUYET', tongHop: null, daCheDonGia: true });
    const listByChief = (await api(t.app, chief).get(`/hop-dong/${sub.id}/thanh-toan/ky`).expect(200)).body;
    expect(listByChief[0]).toMatchObject({ giaTriDeNghi: null, chuaDuocChapNhan: null, lyDoKhongChapNhan: null, daCheDonGia: true });
    expect(JSON.stringify([seenByChief, listByChief])).not.toMatch(/126000000|2100000/);
  });
});

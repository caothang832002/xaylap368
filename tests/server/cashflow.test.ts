// M5-1 (docs/44): nghĩa vụ hóa đơn (PL-10), hóa đơn, thu chi, phân bổ.
// Mục 6: bài 1 (PL-10, TC-PL-008), bài 2 (TC-PL-003), phần hóa đơn và phân bổ của bài 3 và bài 5, phần hóa đơn – thu chi của bài 7.
// Công nợ, tuổi nợ, nhắc hạn, thu chi hộ liên danh (bài 4, 6 và phần còn lại của bài 3, 5, 7): việc M5-2.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  allocationProblems,
  effectiveInvoices,
  expectedVat,
  invoiceDueDate,
  ledgerTotals,
  obligationState,
  obligationStatus,
  PL10_DUE_RULE_CODE,
  unallocated,
  type InvoiceRow,
} from '../../app/server/src/cashflow/cashflow-calc.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { pickRule, type LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n; // một triệu đồng
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const invoice = (id: string, total: bigint, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id, kind: 'GOC', number: id.toUpperCase(), originalInvoiceId: null, replacedById: null, cancelledAt: null, amountBeforeTax: total, vatAmount: 0n, totalAmount: total, obligationId: null, paymentPeriodId: null, ...extra,
});

describe('M5-1: hàm thuần', () => {
  it('PL-10: hạn lập hóa đơn lấy từ tham số của quy tắc; tham số thiếu hoặc sai thì không có hạn, không đoán', () => {
    expect(invoiceDueDate(day('2026-09-20'), { soNgayToiDaSauNghiemThu: 0 })).toEqual(day('2026-09-20'));
    expect(invoiceDueDate(day('2026-12-25'), { soNgayToiDaSauNghiemThu: 10 })).toEqual(day('2027-01-04'));
    for (const bad of [null, {}, { soNgayToiDaSauNghiemThu: '3' }, { soNgayToiDaSauNghiemThu: -1 }, { soNgayToiDaSauNghiemThu: 1.5 }]) expect(invoiceDueDate(day('2026-09-20'), bad)).toBeNull();
    // Quy tắc ban đầu: chỉ là đề xuất chưa đối chiếu, có đúng tham số mà mã đọc.
    const seed = INITIAL_RULES.find((r) => r.code === PL10_DUE_RULE_CODE)!;
    expect(seed.params).toHaveProperty('soNgayToiDaSauNghiemThu');
    expect(seed.note).toMatch(/CHUA-DOI-CHIEU/);
  });

  it('TC-PL-003 (phần tính): quy tắc hạn lập chọn theo NGÀY PHÁT SINH nghĩa vụ, không theo ngày ký hay quy định của hợp đồng', () => {
    const rule = (version: number, from: string, days: number, to: string | null = null): LegalRuleRow => ({
      id: `r${version}`, code: PL10_DUE_RULE_CODE, version, description: '', basisDocument: 'Văn bản giả lập', basisArticle: null, basisClause: null, effectiveFrom: day(from), effectiveTo: to ? day(to) : null,
      fundingSources: [], directions: [], workTypes: [], params: { soNgayToiDaSauNghiemThu: days }, action: 'CANH_BAO', legalStatus: 'GPT_DE_XUAT', supersededAt: null,
    });
    const rules = [rule(1, '2026-01-01', 0, '2026-12-31'), rule(2, '2027-01-01', 5)];
    const ctx = (date: string) => ({ date: day(date), fundingSource: 'DAU_TU_CONG' as const, direction: 'NHAN_THAU' as const });
    expect(pickRule(rules, PL10_DUE_RULE_CODE, ctx('2026-10-05'))?.version).toBe(1);
    expect(pickRule(rules, PL10_DUE_RULE_CODE, ctx('2027-02-01'))?.version).toBe(2);
    expect(pickRule(rules, PL10_DUE_RULE_CODE, ctx('2025-12-31'))).toBeNull(); // trước hiệu lực: không có hạn, nghĩa vụ vẫn sinh
  });

  it('thuế hóa đơn tính trên tổng, làm tròn một lần theo quy tắc làm tròn của hợp đồng, bằng số nguyên đồng', () => {
    expect(expectedVat(181_818_182n, 1000, { mode: 'HALF_UP', unit: 1n })).toBe(18_181_818n);
    expect(expectedVat(-18_181_818n, 1000, { mode: 'HALF_UP', unit: 1n })).toBe(-1_818_182n); // điều chỉnh giảm: đối xứng
    expect(expectedVat(181_818_182n, 800, { mode: 'DOWN', unit: 1000n })).toBe(14_545_000n);
    expect(expectedVat(123n, null, { mode: 'HALF_UP', unit: 1n })).toBe(0n);
    expect(expectedVat(900_000_000_000_000_001n, 1000, { mode: 'HALF_UP', unit: 1n })).toBe(90_000_000_000_000_000n); // vượt giới hạn số thực vẫn đúng
  });

  it('M5 bài 5 (phần tính): hóa đơn điều chỉnh giảm làm giá trị còn hiệu lực giảm đúng; hóa đơn hủy, bị thay thế tính 0', () => {
    const rows = [
      invoice('a', 200n * TR, { amountBeforeTax: 181_818_182n, vatAmount: 18_181_818n }),
      invoice('a-giam', -20n * TR, { kind: 'DIEU_CHINH', originalInvoiceId: 'a', amountBeforeTax: -18_181_818n, vatAmount: -1_818_182n }),
      invoice('a-tang-da-huy', 5n * TR, { kind: 'DIEU_CHINH', originalInvoiceId: 'a', cancelledAt: new Date() }),
      invoice('b', 50n * TR, { replacedById: 'c' }),
      invoice('b-giam', -1n * TR, { kind: 'DIEU_CHINH', originalInvoiceId: 'b' }),
      invoice('c', 55n * TR, { kind: 'THAY_THE', originalInvoiceId: 'b' }),
      invoice('d', 7n * TR, { cancelledAt: new Date() }),
    ];
    const eff = effectiveInvoices(rows);
    expect(eff.get('a')).toEqual({ id: 'a', live: true, beforeTax: 163_636_364n, vat: 16_363_636n, total: 180n * TR, adjustmentIds: ['a-giam'] });
    expect(eff.get('b')).toMatchObject({ live: false, total: 0n, adjustmentIds: [] });
    expect(eff.get('c')).toMatchObject({ live: true, total: 55n * TR });
    expect(eff.get('d')).toMatchObject({ live: false, total: 0n });
    expect(eff.has('a-giam')).toBe(false);
  });

  it('PL-10 (TC-PL-008, phần tính): nghĩa vụ chờ lập quá hạn thì cảnh báo; có hóa đơn còn hiệu lực là đã lập; miễn và hết căn cứ không báo quá hạn', () => {
    const ob = { id: 'nv1', status: 'CHO_LAP' as const, dueDate: day('2026-09-20'), supersededAt: null };
    expect(obligationState(ob, [], day('2026-09-20'))).toMatchObject({ trangThai: 'CHO_LAP', quaHan: false, soNgayQuaHan: null, soHoaDon: 0 });
    expect(obligationState(ob, [], day('2026-09-27'))).toMatchObject({ trangThai: 'CHO_LAP', quaHan: true, soNgayQuaHan: 7 });
    expect(obligationState({ ...ob, dueDate: null }, [], day('2027-01-01'))).toMatchObject({ quaHan: false });
    const linked = [invoice('a', 110n * TR, { obligationId: 'nv1', amountBeforeTax: 100n * TR, vatAmount: 10n * TR }), invoice('x', 9n * TR, { obligationId: 'nv1', cancelledAt: new Date() })];
    expect(obligationState(ob, linked, day('2026-12-01'))).toEqual({ trangThai: 'DA_LAP', soHoaDon: 1, daLapTruocThue: 100n * TR, daLapThue: 10n * TR, daLapSauThue: 110n * TR, quaHan: false, soNgayQuaHan: null });
    expect(obligationState({ ...ob, status: 'MIEN' }, [], day('2026-12-01'))).toMatchObject({ trangThai: 'MIEN', quaHan: false });
    expect(obligationState({ ...ob, supersededAt: new Date() }, [], day('2026-12-01'))).toMatchObject({ trangThai: 'HET_CAN_CU', quaHan: false });
    expect([obligationStatus('CHO_LAP', 1), obligationStatus('DA_LAP', 0), obligationStatus('MIEN', 3)]).toEqual(['DA_LAP', 'CHO_LAP', 'MIEN']);
  });

  it('M5 bài 3 (phần phân bổ): thu một phần nhiều lần — không vượt lần thu, hóa đơn, kỳ; tiền vào hóa đơn gắn kỳ cũng tính cho kỳ; phần thừa là thu trước chưa phân bổ', () => {
    const invoices = [invoice('a', 200n * TR, { paymentPeriodId: 'k1' }), invoice('a-giam', -20n * TR, { kind: 'DIEU_CHINH', originalInvoiceId: 'a' }), invoice('huy', 5n * TR, { cancelledAt: new Date() })];
    const periods = new Map([['k1', { periodNo: 1, value: 200n * TR }], ['k2', { periodNo: 2, value: null }]]);
    const check = (entryAmount: bigint, proposed: Parameters<typeof allocationProblems>[0]['proposed'], others: Parameters<typeof allocationProblems>[0]['others'] = []) => allocationProblems({ entryAmount, proposed, others, invoices, periods });
    const toInvoice = (amount: bigint, id = 'a') => ({ invoiceId: id, paymentPeriodId: null, amount });
    const toPeriod = (amount: bigint, id = 'k1') => ({ invoiceId: null, paymentPeriodId: id, amount });

    expect(check(80n * TR, [toInvoice(80n * TR)])).toEqual([]);
    expect(check(120n * TR, [toInvoice(100n * TR)], [toInvoice(80n * TR)])).toEqual([]); // lần 2: vừa đủ 180 triệu còn hiệu lực
    expect(unallocated(120n * TR, [{ amount: 100n * TR }])).toBe(20n * TR); // thu trước chưa phân bổ
    expect(check(120n * TR, [toInvoice(120n * TR)], [toInvoice(80n * TR)])).toEqual(['Tổng phân bổ vào hóa đơn số A là 200.000.000 đồng, vượt giá trị còn hiệu lực 180.000.000 đồng của hóa đơn.']);
    expect(check(50n * TR, [toInvoice(60n * TR)])).toEqual(['Tổng phân bổ 60.000.000 đồng vượt số tiền của lần thu chi 50.000.000 đồng.']);
    // Kỳ 1 giá trị 200 triệu: 180 triệu qua hóa đơn gắn kỳ + 20 triệu thẳng vào kỳ là hết; thêm 1 đồng là vượt.
    expect(check(20n * TR, [toPeriod(20n * TR)], [toInvoice(180n * TR)])).toEqual([]);
    expect(check(30n * TR, [toPeriod(20n * TR + 1n)], [toInvoice(180n * TR)])).toEqual(['Tổng tiền tính cho kỳ 1 (kể cả qua hóa đơn gắn với kỳ) là 200.000.001 đồng, vượt giá trị của kỳ 200.000.000 đồng.']);
    expect(ledgerTotals(invoices, [toInvoice(180n * TR), toPeriod(20n * TR)]).periodPaid.get('k1')).toBe(200n * TR);
    // Đích sai.
    expect(check(10n, [{ invoiceId: 'a', paymentPeriodId: 'k1', amount: 1n }, { invoiceId: null, paymentPeriodId: null, amount: 1n }])).toHaveLength(2);
    expect(check(10n, [toInvoice(1n), toInvoice(2n)])).toEqual(['Dòng phân bổ 2: đích phân bổ bị lặp; hãy gộp vào một dòng.']);
    expect(check(10n, [toInvoice(0n)])).toEqual(['Dòng phân bổ 1: số tiền phân bổ phải lớn hơn 0.']);
    expect(check(10n, [toInvoice(1n, 'a-giam')])).toEqual(['Dòng phân bổ 1: không phân bổ vào hóa đơn điều chỉnh; hãy phân bổ vào hóa đơn gốc số A.']);
    expect(check(10n, [toInvoice(1n, 'huy'), toInvoice(1n, 'khong-co'), toPeriod(1n, 'k2'), toPeriod(1n, 'k9')])).toEqual([
      'Dòng phân bổ 1: hóa đơn số HUY đã hủy hoặc đã bị thay thế.',
      'Dòng phân bổ 2: không tìm thấy hóa đơn của hợp đồng này.',
      'Dòng phân bổ 3: kỳ 2 chưa trình duyệt hoặc đã hủy nên chưa có giá trị để phân bổ.',
      'Dòng phân bổ 4: không tìm thấy kỳ thanh toán của hợp đồng này.',
    ]);
  });
});

describe.skipIf(!hasDatabase)('M5-1: nghĩa vụ hóa đơn, hóa đơn, thu chi, phân bổ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let board: TestUser;
  let legal: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let investorId: string;
  let selfId: string;
  let counter = 0;

  interface Fixture { id: string; lines: string[] }
  interface Obligation { id: string; amount: string; arisenDate: string; dueDate: string | null; ruleCode: string | null; ruleVersion: number | null; status: string; trangThai: string; quaHan: boolean; soNgayQuaHan: number | null; soHoaDon: number; daLapSauThue: string; canhBao: string[]; recordId: string; acceptanceEventId: string; hoaDonIds: string[]; bienBan: { so: string; phienBan: number } | null }

  const makeContract = async (so: string, ngayKy: string, extra: Record<string, unknown> = {}): Promise<Fixture> => {
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so, ngayKy, benGiaoId: investorId, benNhanId: selfId, giaTri: '1000000000', thueGtgtPhanVan: 1000, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }], ...extra });
    const lines: string[] = [];
    for (const [i, khoiLuong] of ['400', '100'].entries()) lines.push((await api(t.app, editor).post(`/phien-ban/${c.versions[0].id}/boq`, { phanId: c.parts[0].id, noiDung: `Công việc giả lập ${i + 1}`, donVi: 'm3', khoiLuong, donGia: '2000000' }).expect(201)).body.lineKey);
    await activateViaApi(t.app, editor, director, c.versions[0].id, { ngayHieuLuc: ngayKy });
    return { id: c.id, lines };
  };
  const signRecord = async (id: string) => {
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${id}/trinh-ky`).expect(201);
    expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
  };
  /** Lập biên bản nghiệm thu công việc và ký đủ (dự án giả lập chỉ cần chỉ huy trưởng ký). */
  const accept = async (hopDongId: string, ngay: string, dongBoqKey: string, khoiLuong: string, ketLuan = 'DAT') => {
    const so = `BB-DT-${++counter}`;
    const record = (await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so, ngay, viTri: 'Trụ T4', ketLuan, tonTai: ketLuan === 'DAT' ? null : 'Tồn tại giả lập', dong: [{ dongBoqKey, khoiLuong }] }).expect(201)).body;
    await signRecord(record.id);
    return { id: record.id as string, so };
  };
  const obligationsOf = async (hopDongId: string, user = accountant) => (await api(t.app, user).get(`/hop-dong/${hopDongId}/nghia-vu-hoa-don`).expect(200)).body as Obligation[];
  const invoiceBody = (so: string, extra: Record<string, unknown> = {}) => ({ so, kyHieu: '1C26TGL', ngay: '2026-09-25', giaTriTruocThue: '181818182', thueSuatPhanVan: 1000, ...extra });
  const postInvoice = (hopDongId: string, body: object, user = accountant) => api(t.app, user).post(`/hop-dong/${hopDongId}/hoa-don`, body);
  const invoiceOf = async (id: string) => (await api(t.app, accountant).get(`/hoa-don/${id}`).expect(200)).body;
  const postCash = (hopDongId: string, body: object, user = accountant) => api(t.app, user).post(`/hop-dong/${hopDongId}/thu-chi`, body);
  const summaryOf = async (hopDongId: string, user = accountant) => (await api(t.app, user).get(`/hop-dong/${hopDongId}/dong-tien/tong-hop`).expect(200)).body;
  const pl10Rule = async () => t.prisma.legalRule.findFirstOrThrow({ where: { code: PL10_DUE_RULE_CODE, supersededAt: null } });
  const dueFor = async (arisen: string) => invoiceDueDate(day(arisen), (await pl10Rule()).params)!.toISOString();

  let k1: Fixture;
  let k2: Fixture;
  let ob1: Obligation;
  let period1: string;
  let invoice1: string;
  let receipt1: string;
  let receipt2: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (dòng tiền)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (dòng tiền)');
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'DAU_TU_CONG' } });
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);
    investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (dòng tiền)', ['CHU_DAU_TU'])).id;
    selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập, dòng tiền)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);
    k1 = await makeContract('HĐ-DT-01', '2026-08-01');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M5 bài 1, PL-10 (TC-PL-008): nghiệm thu ký xong sinh nghĩa vụ lập hóa đơn dù chưa thu đồng nào, chưa có kỳ thanh toán', async () => {
    expect(await t.prisma.invoiceObligation.count({ where: { contractId: k1.id } })).toBe(0);
    const record = await accept(k1.id, '2026-09-20', k1.lines[0], '100');
    // Sinh ngay trong giao dịch ký, không cần ai mở danh sách.
    const stored = await t.prisma.invoiceObligation.findMany({ where: { contractId: k1.id } });
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ recordId: record.id, amount: 200n * TR, status: 'CHO_LAP', ruleCode: PL10_DUE_RULE_CODE });
    expect(await t.prisma.cashEntry.count({ where: { contractId: k1.id } })).toBe(0);
    expect(await t.prisma.paymentPeriod.count({ where: { contractId: k1.id } })).toBe(0);

    const rule = await pl10Rule();
    expect(rule).toMatchObject({ action: 'CANH_BAO', legalStatus: 'GPT_DE_XUAT' }); // chưa đối chiếu: chỉ cảnh báo, không bao giờ tự bật CHAN
    [ob1] = await obligationsOf(k1.id);
    expect(ob1).toMatchObject({
      amount: '200000000', arisenDate: '2026-09-20T00:00:00.000Z', dueDate: await dueFor('2026-09-20'), ruleCode: PL10_DUE_RULE_CODE, ruleVersion: rule.version,
      status: 'CHO_LAP', trangThai: 'CHO_LAP', soHoaDon: 0, daLapSauThue: '0', bienBan: { so: record.so, phienBan: 1 },
    });
    // Hôm nay đã qua hạn lập: cảnh báo, không chặn gì.
    expect(ob1.quaHan).toBe(true);
    expect(ob1.soNgayQuaHan).toBeGreaterThan(0);
    expect(ob1.canhBao[0]).toMatch(/quá hạn lập hóa đơn .* chỉ cảnh báo/);
    expect(await summaryOf(k1.id)).toMatchObject({ chieu: 'THU', daNghiemThu: '200000000', nghiaVuHoaDon: { soChoLap: 1, giaTriChoLap: '200000000', soQuaHan: 1, soMien: 0 }, hoaDon: { soHoaDon: 0, tong: '0' }, thuChi: { soLan: 0, tong: '0', chuaPhanBo: '0' }, kyThanhToan: [] });

    // Biên bản không đạt không sinh nghĩa vụ. Biên bản ký trước khi có phân hệ (giả lập bằng cách xóa nghĩa vụ): mở danh sách thì sinh bù.
    await accept(k1.id, '2026-09-21', k1.lines[1], '10', 'KHONG_DAT');
    expect(await obligationsOf(k1.id)).toHaveLength(1);
    await t.prisma.invoiceObligation.deleteMany({ where: { contractId: k1.id } });
    const [again, ...rest] = await Promise.all([obligationsOf(k1.id), obligationsOf(k1.id, director)]).then((r) => r.flat());
    expect(rest.map((o) => o.id)).toEqual([again.id]); // hai người mở cùng lúc không sinh trùng
    expect(again).toMatchObject({ amount: '200000000', acceptanceEventId: ob1.acceptanceEventId, status: 'CHO_LAP' });
    ob1 = again;
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'InvoiceObligation', projectId } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['TU_SINH']));
  });

  it('M5 bài 2 (TC-PL-003): hợp đồng theo quy định cũ, hoặc chưa xác nhận quy định áp dụng, vẫn sinh nghĩa vụ theo quy tắc hiện hành tại ngày phát sinh', async () => {
    // k2 ký trước mốc chuyển tiếp, đã xác nhận áp quy định TRƯỚC mốc. Nghiệm thu tháng 10/2026.
    k2 = await makeContract('HĐ-DT-02', '2026-05-10');
    await api(t.app, director).put(`/hop-dong/${k2.id}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TRUOC_MOC_CHUYEN_TIEP', canCu: 'Hợp đồng ký trước mốc chuyển tiếp (giả lập)' }).expect(200);
    await api(t.app, legal).post(`/hop-dong/${k2.id}/quy-dinh-ap-dung/xac-nhan`).expect(201);
    expect((await t.prisma.contract.findUniqueOrThrow({ where: { id: k2.id } })).regimeChoice).toBe('QUY_DINH_TRUOC_MOC_CHUYEN_TIEP');
    await accept(k2.id, '2026-10-05', k2.lines[0], '50');
    const rule = await pl10Rule();
    const [old] = await obligationsOf(k2.id);
    expect(old).toMatchObject({ amount: '100000000', arisenDate: '2026-10-05T00:00:00.000Z', dueDate: await dueFor('2026-10-05'), ruleCode: PL10_DUE_RULE_CODE, ruleVersion: rule.version, status: 'CHO_LAP' });

    // k1 CHƯA xác nhận quy định áp dụng: bị chặn phát hành hồ sơ thanh toán (PL-13) nhưng nghĩa vụ hóa đơn vẫn có và lập hóa đơn không bị chặn.
    const gates = (await api(t.app, editor).get(`/hop-dong/${k1.id}/rang-buoc`).expect(200)).body;
    expect(gates).toMatchObject({ phatHanhHoSoThanhToan: { choPhep: false }, lapHoaDon: { choPhep: true } });
    expect((await obligationsOf(k1.id))[0]).toMatchObject({ id: ob1.id, status: 'CHO_LAP' });
  });

  it('M5 bài 7 (phần hóa đơn, thu chi): chỉ huy trưởng và người không có quyền dòng tiền bị từ chối; giám đốc dự án, ban giám đốc chỉ xem', async () => {
    for (const url of [`/hop-dong/${k1.id}/nghia-vu-hoa-don`, `/hop-dong/${k1.id}/hoa-don`, `/hop-dong/${k1.id}/thu-chi`, `/hop-dong/${k1.id}/dong-tien/tong-hop`]) {
      await api(t.app, chief).get(url).expect(403);
      await api(t.app, engineer).get(url).expect(403);
      await api(t.app, editor).get(url).expect(403);
      await api(t.app, outsider).get(url).expect(404); // dự án khác: không lộ có hay không
      await api(t.app).get(url).expect(401);
      for (const viewer of [director, board, accountant, chiefAccountant]) await api(t.app, viewer).get(url).expect(200);
    }
    for (const user of [chief, director, board, editor]) {
      await postInvoice(k1.id, invoiceBody('0000001'), user).expect(403);
      await postCash(k1.id, { ngay: '2026-10-01', soTien: '1000', chungTu: 'BC giả lập' }, user).expect(403);
    }
    await postInvoice(k1.id, invoiceBody('0000001'), outsider).expect(404);
    await api(t.app, accountant).post(`/nghia-vu-hoa-don/${ob1.id}/mien`, { lyDo: 'Thử' }).expect(403); // miễn là quyền riêng của kế toán trưởng
    await api(t.app, chief).post(`/nghia-vu-hoa-don/${ob1.id}/mien`, { lyDo: 'Thử' }).expect(403);
    expect(await t.prisma.invoice.count({ where: { contractId: k1.id } })).toBe(0);
  });

  it('hóa đơn: nhập tay bằng số nguyên đồng, gắn nghĩa vụ và kỳ; lập sau hạn chỉ cảnh báo và lưu mã, phiên bản quy tắc; trùng số bị từ chối', async () => {
    // Kỳ thanh toán 1 đã trình duyệt: giá trị đề nghị 200 triệu (hợp đồng giả lập không có tạm ứng, giữ lại).
    period1 = (await api(t.app, editor).post(`/hop-dong/${k1.id}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body.id;
    await postCash(k1.id, { ngay: '2026-10-01', soTien: '1000', chungTu: 'BC giả lập', phanBo: [{ kyThanhToanId: period1, soTien: '1000' }] }).expect(400); // kỳ còn nháp: chưa có giá trị
    await api(t.app, editor).post(`/thanh-toan/ky/${period1}/trinh-duyet`).expect(201);

    await postInvoice(k1.id, invoiceBody('0000001', { giaTriTruocThue: '181818182.5' })).expect(400); // không nhận số thực
    await postInvoice(k1.id, invoiceBody('0000001', { giaTriTruocThue: '0' })).expect(400);
    await postInvoice(k1.id, invoiceBody('0000001', { thue: '-5' })).expect(400);
    await postInvoice(k1.id, invoiceBody('0000001', { hoaDonGocId: ob1.id })).expect(400); // hóa đơn gốc không trỏ về hóa đơn khác
    await postInvoice(k1.id, invoiceBody('0000001', { nghiaVuId: (await obligationsOf(k2.id))[0].id })).expect(400); // nghĩa vụ của hợp đồng khác
    await postInvoice(k1.id, invoiceBody('0000001', { kyThanhToanId: ob1.id })).expect(400);

    const created = (await postInvoice(k1.id, invoiceBody('0000001', { nghiaVuId: ob1.id, kyThanhToanId: period1 })).expect(201)).body;
    invoice1 = created.id;
    expect(created).toMatchObject({
      direction: 'BAN_RA', kind: 'GOC', number: '0000001', series: '1C26TGL', partnerId: investorId, amountBeforeTax: '181818182', vatRateBp: 1000, vatAmount: '18181818', totalAmount: '200000000',
      obligationId: ob1.id, paymentPeriodId: period1, trangThai: 'HIEU_LUC', giaTriHieuLuc: { truocThue: '181818182', thue: '18181818', tong: '200000000' }, daPhanBo: '0', conLai: '200000000',
    });
    // Ngày hóa đơn 25/9 sau hạn lập tính từ ngày nghiệm thu 20/9: cảnh báo, vẫn lập được; kết quả lưu kèm mã và phiên bản quy tắc.
    const rule = await pl10Rule();
    expect(created.kiemTraPhapLy).toMatchObject([{ ruleCode: PL10_DUE_RULE_CODE, outcome: 'CANH_BAO' }]);
    expect(created.canhBao.join(' ')).toMatch(/sau hạn lập/);
    const checks = await t.prisma.legalCheckResult.findMany({ where: { entityType: 'Invoice', entityId: invoice1 } });
    expect(checks).toMatchObject([{ ruleCode: PL10_DUE_RULE_CODE, ruleVersion: rule.version, outcome: 'CANH_BAO' }]);

    await postInvoice(k1.id, invoiceBody('0000001')).expect(409); // trùng ký hiệu và số
    // Tiền thuế ghi trên hóa đơn khác số tính: giữ số trên hóa đơn, cảnh báo.
    const odd = (await postInvoice(k1.id, invoiceBody('0000002', { giaTriTruocThue: '1000000', thue: '100001', ngay: '2026-09-20' })).expect(201)).body;
    expect(odd).toMatchObject({ vatAmount: '100001', totalAmount: '1100001', obligationId: null });
    expect(odd.canhBao.join(' ')).toMatch(/khác số tính theo thuế suất/);
    expect((await api(t.app, accountant).post(`/hoa-don/${odd.id}/huy`, {}).expect(400)).body.message).toBe('Dữ liệu không hợp lệ.');
    expect((await api(t.app, accountant).post(`/hoa-don/${odd.id}/huy`, { lyDo: 'Nhập nhầm hóa đơn giả lập' }).expect(201)).body).toMatchObject({ trangThai: 'DA_HUY', cancelReason: 'Nhập nhầm hóa đơn giả lập' });
    await api(t.app, accountant).post(`/hoa-don/${odd.id}/huy`, { lyDo: 'Lần nữa' }).expect(409);

    // Nghĩa vụ chuyển sang đã lập, hết cảnh báo quá hạn.
    const [after] = await obligationsOf(k1.id);
    expect(after).toMatchObject({ id: ob1.id, status: 'DA_LAP', trangThai: 'DA_LAP', soHoaDon: 1, daLapSauThue: '200000000', quaHan: false, canhBao: [], hoaDonIds: [invoice1] });
    await api(t.app, chiefAccountant).post(`/nghia-vu-hoa-don/${ob1.id}/mien`, { lyDo: 'Đã có hóa đơn' }).expect(409);
    expect(await summaryOf(k1.id)).toMatchObject({ nghiaVuHoaDon: { soChoLap: 0, soQuaHan: 0 }, hoaDon: { soHoaDon: 1, truocThue: '181818182', thue: '18181818', tong: '200000000' }, kyThanhToan: [{ id: period1, periodNo: 1, giaTri: '200000000', daThuChi: '0', conLai: '200000000' }] });
  });

  it('M5 bài 5 (phần hóa đơn): hóa đơn điều chỉnh giảm làm số còn phải thu theo hóa đơn giảm đúng; điều chỉnh quá giá trị bị từ chối', async () => {
    await postInvoice(k1.id, invoiceBody('0000003', { loai: 'DIEU_CHINH', giaTriTruocThue: '-18181818' })).expect(400); // thiếu hóa đơn gốc
    await postInvoice(k1.id, invoiceBody('0000003', { loai: 'DIEU_CHINH', hoaDonGocId: invoice1, giaTriTruocThue: '0' })).expect(400);
    await postInvoice(k1.id, invoiceBody('0000003', { loai: 'DIEU_CHINH', hoaDonGocId: invoice1, giaTriTruocThue: '-190000000' })).expect(400); // giảm quá giá trị hóa đơn
    const adjust = (await postInvoice(k1.id, invoiceBody('0000003', { loai: 'DIEU_CHINH', hoaDonGocId: invoice1, giaTriTruocThue: '-18181818', ngay: '2026-10-02', ghiChu: 'Giảm khối lượng theo biên bản giả lập' })).expect(201)).body;
    expect(adjust).toMatchObject({ kind: 'DIEU_CHINH', originalInvoiceId: invoice1, amountBeforeTax: '-18181818', vatAmount: '-1818182', totalAmount: '-20000000', obligationId: ob1.id, paymentPeriodId: period1, kiemTraPhapLy: [] });
    expect(await invoiceOf(invoice1)).toMatchObject({ totalAmount: '200000000', giaTriHieuLuc: { truocThue: '163636364', thue: '16363636', tong: '180000000' }, conLai: '180000000', hoaDonDieuChinhIds: [adjust.id] });
    await postInvoice(k1.id, invoiceBody('0000004', { loai: 'DIEU_CHINH', hoaDonGocId: adjust.id, giaTriTruocThue: '-1' })).expect(400); // không điều chỉnh hóa đơn điều chỉnh
    await api(t.app, accountant).post(`/hoa-don/${invoice1}/huy`, { lyDo: 'Thử hủy' }).expect(409); // đang có hóa đơn điều chỉnh
    expect((await summaryOf(k1.id)).hoaDon).toEqual({ soHoaDon: 1, truocThue: '163636364', thue: '16363636', tong: '180000000' });
    expect((await obligationsOf(k1.id))[0]).toMatchObject({ status: 'DA_LAP', soHoaDon: 1, daLapSauThue: '180000000' });
  });

  it('M5 bài 3 (phần thu và phân bổ): thu một phần nhiều lần, không phân bổ vượt hóa đơn, kỳ, lần thu; phần thừa thành thu trước chưa phân bổ', async () => {
    await postCash(k1.id, { ngay: '2026-10-05', soTien: '80000000.5', chungTu: 'BC giả lập 01' }).expect(400);
    await postCash(k1.id, { ngay: '2026-10-05', soTien: '0', chungTu: 'BC giả lập 01' }).expect(400);
    await postCash(k1.id, { ngay: '2026-10-05', soTien: '80000000' }).expect(400); // thiếu chứng từ
    const first = (await postCash(k1.id, { ngay: '2026-10-05', soTien: '80000000', chungTu: 'BC giả lập 01', kyThanhToanId: period1, phanBo: [{ hoaDonId: invoice1, soTien: '80000000' }] }).expect(201)).body;
    receipt1 = first.id;
    expect(first).toMatchObject({ direction: 'THU', amount: '80000000', partnerId: investorId, documentRef: 'BC giả lập 01', trangThai: 'HIEU_LUC', daPhanBo: '80000000', chuaPhanBo: '0', hoaDonLienQuan: [{ id: invoice1, daPhanBo: '80000000', conLai: '100000000' }] });

    // Lần 2: 120 triệu. Phân bổ hết vào hóa đơn thì vượt 180 triệu còn hiệu lực → từ chối, không ghi gì.
    const over = await postCash(k1.id, { ngay: '2026-10-20', soTien: '120000000', chungTu: 'BC giả lập 02', phanBo: [{ hoaDonId: invoice1, soTien: '120000000' }] }).expect(400);
    expect(over.body.chiTiet).toEqual(['Tổng phân bổ vào hóa đơn số 0000001 là 200.000.000 đồng, vượt giá trị còn hiệu lực 180.000.000 đồng của hóa đơn.']);
    expect(await t.prisma.cashEntry.count({ where: { contractId: k1.id } })).toBe(1);
    const second = (await postCash(k1.id, { ngay: '2026-10-20', soTien: '120000000', chungTu: 'BC giả lập 02', phanBo: [{ hoaDonId: invoice1, soTien: '100000000' }] }).expect(201)).body;
    receipt2 = second.id;
    expect(second).toMatchObject({ daPhanBo: '100000000', chuaPhanBo: '20000000', hoaDonLienQuan: [{ id: invoice1, daPhanBo: '180000000', conLai: '0' }] });
    expect(await summaryOf(k1.id)).toMatchObject({ thuChi: { soLan: 2, tong: '200000000', daPhanBo: '180000000', chuaPhanBo: '20000000' }, kyThanhToan: [{ giaTri: '200000000', daThuChi: '180000000', conLai: '20000000' }] });

    // Hóa đơn đã phân bổ hết 180 triệu: không điều chỉnh giảm thêm, không hủy được khi còn phân bổ.
    await postInvoice(k1.id, invoiceBody('0000005', { loai: 'DIEU_CHINH', hoaDonGocId: invoice1, giaTriTruocThue: '-1000000' })).expect(409);

    // Phần 20 triệu còn lại đưa thẳng vào kỳ 1 (hóa đơn gắn kỳ 1 đã tính 180 triệu cho kỳ): vừa đủ 200 triệu; thêm 1 đồng là vượt.
    const put = (id: string, phanBo: object[], user = accountant) => api(t.app, user).put(`/thu-chi/${id}/phan-bo`, { phanBo });
    await put(receipt2, [{ hoaDonId: invoice1, soTien: '100000000' }, { kyThanhToanId: period1, soTien: '20000001' }]).expect(400);
    await put(receipt2, [{ hoaDonId: invoice1, soTien: '100000000' }, { kyThanhToanId: period1, soTien: '20000000' }], director).expect(403);
    const full = (await put(receipt2, [{ hoaDonId: invoice1, soTien: '100000000' }, { kyThanhToanId: period1, soTien: '20000000' }]).expect(200)).body;
    expect(full).toMatchObject({ daPhanBo: '120000000', chuaPhanBo: '0' });
    expect((await summaryOf(k1.id)).kyThanhToan).toMatchObject([{ daThuChi: '200000000', conLai: '0' }]);
    const extra = await postCash(k1.id, { ngay: '2026-10-25', soTien: '5000000', chungTu: 'BC giả lập 03', phanBo: [{ kyThanhToanId: period1, soTien: '1' }] }).expect(400);
    expect(extra.body.chiTiet[0]).toMatch(/vượt giá trị của kỳ/);
    // Không phân bổ được thì vẫn ghi nhận tiền về: thu trước chưa phân bổ.
    const advance = (await postCash(k1.id, { ngay: '2026-10-25', soTien: '5000000', chungTu: 'BC giả lập 03' }).expect(201)).body;
    expect(advance).toMatchObject({ daPhanBo: '0', chuaPhanBo: '5000000', allocations: [] });
    expect((await summaryOf(k1.id, board)).thuChi).toEqual({ soLan: 3, tong: '205000000', daPhanBo: '200000000', chuaPhanBo: '5000000' });

    // Hủy lần thu nhập sai: phải có lý do; phân bổ được gỡ, bản ghi và lịch sử còn.
    await api(t.app, accountant).post(`/thu-chi/${receipt1}/huy`, {}).expect(400);
    const cancelled = (await api(t.app, accountant).post(`/thu-chi/${receipt1}/huy`, { lyDo: 'Ghi nhầm hợp đồng (giả lập)' }).expect(201)).body;
    expect(cancelled).toMatchObject({ trangThai: 'DA_HUY', cancelReason: 'Ghi nhầm hợp đồng (giả lập)', daPhanBo: '0', chuaPhanBo: '0', allocations: [] });
    await api(t.app, accountant).post(`/thu-chi/${receipt1}/huy`, { lyDo: 'Lần nữa' }).expect(409);
    await put(receipt1, []).expect(409);
    expect(await invoiceOf(invoice1)).toMatchObject({ daPhanBo: '100000000', conLai: '80000000' });
    expect((await api(t.app, director).get(`/hop-dong/${k1.id}/thu-chi`).expect(200)).body.map((e: { trangThai: string }) => e.trangThai)).toEqual(['DA_HUY', 'HIEU_LUC', 'HIEU_LUC']);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'CashEntry', projectId }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['GHI', 'GHI', 'PHAN_BO', 'GHI', 'HUY']);
    expect(audit[4].before).toMatchObject({ phanBo: [{ invoiceId: invoice1, amount: '80000000' }] });
  });

  it('hóa đơn thay thế: hóa đơn cũ hết hiệu lực, phần đã phân bổ chuyển sang hóa đơn mới; hủy hóa đơn thay thế thì hóa đơn cũ có hiệu lực lại', async () => {
    // Hóa đơn 1 đang được phân bổ 100 triệu: hóa đơn thay thế nhỏ hơn số đã phân bổ thì từ chối.
    await postInvoice(k1.id, invoiceBody('0000006', { loai: 'THAY_THE', hoaDonGocId: invoice1, giaTriTruocThue: '50000000' })).expect(409);
    const replacement = (await postInvoice(k1.id, invoiceBody('0000006', { loai: 'THAY_THE', hoaDonGocId: invoice1, giaTriTruocThue: '163636364', thue: '16363636', ngay: '2026-10-28' })).expect(201)).body;
    expect(replacement).toMatchObject({ kind: 'THAY_THE', originalInvoiceId: invoice1, totalAmount: '180000000', obligationId: ob1.id, paymentPeriodId: period1, daPhanBo: '100000000', conLai: '80000000', kiemTraPhapLy: [] });
    expect(await invoiceOf(invoice1)).toMatchObject({ trangThai: 'BI_THAY_THE', replacedById: replacement.id, giaTriHieuLuc: { tong: '0' }, daPhanBo: '0' });
    await api(t.app, accountant).post(`/hoa-don/${invoice1}/huy`, { lyDo: 'Thử' }).expect(409);
    await postInvoice(k1.id, invoiceBody('0000007', { loai: 'DIEU_CHINH', hoaDonGocId: invoice1, giaTriTruocThue: '-1' })).expect(409); // hóa đơn đã bị thay thế
    expect((await obligationsOf(k1.id))[0]).toMatchObject({ status: 'DA_LAP', soHoaDon: 1, daLapSauThue: '180000000', hoaDonIds: expect.arrayContaining([invoice1, replacement.id]) });
    expect((await summaryOf(k1.id)).hoaDon).toMatchObject({ soHoaDon: 1, tong: '180000000' });
    expect((await summaryOf(k1.id)).kyThanhToan).toMatchObject([{ daThuChi: '120000000', conLai: '80000000' }]);

    // Hủy hóa đơn thay thế: phải gỡ phân bổ trước; sau đó hóa đơn cũ (cùng hóa đơn điều chỉnh của nó) có hiệu lực lại.
    await api(t.app, accountant).post(`/hoa-don/${replacement.id}/huy`, { lyDo: 'Lập nhầm hóa đơn thay thế (giả lập)' }).expect(409);
    await api(t.app, accountant).put(`/thu-chi/${receipt2}/phan-bo`, { phanBo: [{ kyThanhToanId: period1, soTien: '20000000' }] }).expect(200);
    await api(t.app, accountant).post(`/hoa-don/${replacement.id}/huy`, { lyDo: 'Lập nhầm hóa đơn thay thế (giả lập)' }).expect(201);
    expect(await invoiceOf(invoice1)).toMatchObject({ trangThai: 'HIEU_LUC', replacedById: null, giaTriHieuLuc: { tong: '180000000' }, daPhanBo: '0', conLai: '180000000' });
    expect((await obligationsOf(k1.id))[0]).toMatchObject({ status: 'DA_LAP', soHoaDon: 1 });
  });

  it('PL-10: miễn nghĩa vụ phải có lý do và chỉ kế toán trưởng; biên bản có phiên bản mới thì nghĩa vụ đi theo, không sinh trùng', async () => {
    const record = await accept(k1.id, '2026-10-12', k1.lines[1], '30'); // 60 triệu
    const find = async () => (await obligationsOf(k1.id)).find((o) => o.recordId === record.id || o.bienBan?.so === record.so)!;
    const fresh = await find();
    expect(fresh).toMatchObject({ amount: '60000000', status: 'CHO_LAP', quaHan: true });
    await api(t.app, chiefAccountant).post(`/nghia-vu-hoa-don/${fresh.id}/mien`, {}).expect(400);
    await api(t.app, chiefAccountant).post(`/nghia-vu-hoa-don/${fresh.id}/bo-mien`).expect(409);
    const exempt = (await api(t.app, chiefAccountant).post(`/nghia-vu-hoa-don/${fresh.id}/mien`, { lyDo: 'Chủ đầu tư yêu cầu gộp hóa đơn đợt sau (giả lập)' }).expect(201)).body;
    expect(exempt).toMatchObject({ status: 'MIEN', trangThai: 'MIEN', exemptReason: 'Chủ đầu tư yêu cầu gộp hóa đơn đợt sau (giả lập)', exemptById: chiefAccountant.id, quaHan: false, canhBao: [] });
    await postInvoice(k1.id, invoiceBody('0000008', { nghiaVuId: fresh.id, giaTriTruocThue: '54545455' })).expect(409); // đang miễn
    await api(t.app, accountant).post(`/nghia-vu-hoa-don/${fresh.id}/bo-mien`).expect(403);
    expect((await api(t.app, chiefAccountant).post(`/nghia-vu-hoa-don/${fresh.id}/bo-mien`).expect(201)).body).toMatchObject({ status: 'CHO_LAP', exemptReason: null, quaHan: true });
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'InvoiceObligation', entityId: fresh.id }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['TU_SINH', 'MIEN', 'BO_MIEN']);

    // Đo lại khối lượng: phiên bản 2 của biên bản (30 → 25 m3) ký xong thì CÙNG nghĩa vụ đó đổi giá trị 60 → 50 triệu, giữ ngày phát sinh.
    const before = (await obligationsOf(k1.id)).length;
    const v2 = (await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.id}/phien-ban-moi`, { lyDo: 'Đo lại khối lượng thực tế (giả lập)' }).expect(201)).body;
    await api(t.app, engineer).put(`/nghiem-thu/bien-ban/${v2.id}`, { loai: 'CONG_VIEC', so: record.so, ngay: '2026-10-12', viTri: 'Trụ T4', ketLuan: 'DAT', dong: [{ dongBoqKey: k1.lines[1], khoiLuong: '25' }] }).expect(200);
    await signRecord(v2.id);
    const all = await obligationsOf(k1.id);
    expect(all).toHaveLength(before);
    expect(all.find((o) => o.id === fresh.id)).toMatchObject({ amount: '50000000', recordId: v2.id, arisenDate: fresh.arisenDate, dueDate: fresh.dueDate, status: 'CHO_LAP', bienBan: { so: record.so, phienBan: 2 } });
    expect((await summaryOf(k1.id)).daNghiemThu).toBe('250000000');

    // Phiên bản 3 kết luận không đạt: không còn tính là đã nghiệm thu → nghĩa vụ hết căn cứ, không báo quá hạn, không gắn hóa đơn mới.
    const v3 = (await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${v2.id}/phien-ban-moi`, { lyDo: 'Kiểm tra lại không đạt (giả lập)' }).expect(201)).body;
    await api(t.app, engineer).put(`/nghiem-thu/bien-ban/${v3.id}`, { loai: 'CONG_VIEC', so: record.so, ngay: '2026-10-12', viTri: 'Trụ T4', ketLuan: 'KHONG_DAT', tonTai: 'Rỗ bề mặt (giả lập)', dong: [{ dongBoqKey: k1.lines[1], khoiLuong: '25' }] }).expect(200);
    await signRecord(v3.id);
    const gone = (await obligationsOf(k1.id)).find((o) => o.id === fresh.id)!;
    expect(gone).toMatchObject({ trangThai: 'HET_CAN_CU', quaHan: false, canhBao: [] });
    await postInvoice(k1.id, invoiceBody('0000009', { nghiaVuId: fresh.id, giaTriTruocThue: '45454545' })).expect(409);
    expect(await summaryOf(k1.id)).toMatchObject({ daNghiemThu: '200000000', nghiaVuHoaDon: { soChoLap: 0, soQuaHan: 0 } });
  });

  it('hợp đồng giao thầu: ghi hóa đơn mua vào và tiền chi cho thầu phụ; không sinh nghĩa vụ lập hóa đơn của 368', async () => {
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (dòng tiền)', ['THAU_PHU']);
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: 'HĐTP-DT-01', ngayKy: '2026-08-15', benGiaoId: selfId, benNhanId: subPartner.id, giaTri: '210000000', hopDongChaId: k1.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    expect(await obligationsOf(sub.id)).toEqual([]);
    const bought = (await postInvoice(sub.id, invoiceBody('0000123', { kyHieu: '1C26TTP', giaTriTruocThue: '100000000', thueSuatPhanVan: 800 })).expect(201)).body;
    expect(bought).toMatchObject({ direction: 'MUA_VAO', partnerId: subPartner.id, vatAmount: '8000000', totalAmount: '108000000', kiemTraPhapLy: [] });
    const paid = (await postCash(sub.id, { ngay: '2026-10-30', soTien: '108000000', chungTu: 'UNC giả lập 01', phanBo: [{ hoaDonId: bought.id, soTien: '108000000' }] }).expect(201)).body;
    expect(paid).toMatchObject({ direction: 'CHI', partnerId: subPartner.id, chuaPhanBo: '0' });
    await postCash(sub.id, { ngay: '2026-10-30', soTien: '1', chungTu: 'UNC giả lập 02', phanBo: [{ hoaDonId: invoice1, soTien: '1' }] }).expect(400); // hóa đơn của hợp đồng khác
    expect(await summaryOf(sub.id)).toMatchObject({ chieu: 'CHI', hoaDon: { soHoaDon: 1, tong: '108000000' }, thuChi: { tong: '108000000', chuaPhanBo: '0' } });
    await api(t.app, chief).get(`/hop-dong/${sub.id}/hoa-don`).expect(403);
  });
});

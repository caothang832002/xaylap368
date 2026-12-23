// M11-1 (docs/47 mục 3, 4.1–4.3, 4.9, 5): thay đổi hợp đồng — dữ liệu chung, dòng phát sinh, luồng trạng thái, duyệt nội bộ theo hạn
// mức cấu hình, ghi quyết định của bên giao thầu, quyền, quy tắc pháp lý chỉ cảnh báo.
// Mục 7: bài 2 (PL-25), bài 3 (hạn mức, IAM-02), bài 12 (phạm vi, kết quả kiểm tra pháp lý, không quy tắc nào CHAN) và phần chặn
// của bài 1 (TC-PL-018). Tạo phụ lục, thầu phụ (bài 4, 11): M11-2. Mốc, gia hạn theo mốc, hạn thông báo (bài 8–10): M11-3.
// Nối kỳ thanh toán, điều chỉnh giá (phần còn lại của bài 1, bài 5–7): M11-4.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_CHANGE_CONFIG, M11_RULE_CODES, changeConfigOf, changeNumber, checkChangeRules, isPayableChangeStatus, nextApprovalStep, requiredApprovalLevels, validateVariationLines, variationAmounts,
  type ChangeConfig, type VariationLineDraft,
} from '../../app/server/src/changes/changes-calc.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import type { LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n;
const HALF_UP = { mode: 'HALF_UP', unit: 1n } as const;
const M11_CODES = Object.values(M11_RULE_CODES);

describe('M11-1: hàm thuần', () => {
  const line = (over: Partial<VariationLineDraft>): VariationLineDraft => ({ boqLineKey: 'a', description: 'Bê tông thân trụ', unit: 'm3', partPriceType: 'DON_GIA_CO_DINH', quantity: Q, unitPrice: 2_500_000n, priceBasis: 'DON_GIA_HOP_DONG', ...over });
  const current = new Map([['a', { quantity: 800n * Q, unitPrice: 2_500_000n }]]);

  it('PL-25, M11 bài 2 (phần tính): thành tiền từng dòng làm tròn theo dòng rồi cộng, theo quy tắc làm tròn của hợp đồng', () => {
    // 3,3333 × 1.234.567 = 4.115.182,18… ; 0,0001 × 4.999 = 0,4999 → 0 ; −1,5 × 333.333 = −499.999,5 → −500.000 (nửa ra xa số 0)
    const lines = [{ quantity: 33_333n, unitPrice: 1_234_567n }, { quantity: 1n, unitPrice: 4_999n }, { quantity: -15_000n, unitPrice: 333_333n }];
    expect(variationAmounts(lines, HALF_UP)).toEqual({ amounts: [4_115_182n, 0n, -500_000n], total: 3_615_182n });
    // Làm tròn đến nghìn đồng theo từng dòng: 4.115.000 + 0 − 500.000, khác với làm tròn trên tổng.
    expect(variationAmounts(lines, { mode: 'HALF_UP', unit: 1000n }).amounts).toEqual([4_115_000n, 0n, -500_000n]);
    expect(variationAmounts(lines, { mode: 'DOWN', unit: 1n }).amounts).toEqual([4_115_182n, 0n, -499_999n]);
  });

  it('PL-25, M11 bài 2 (phần kiểm tra): khối lượng sau thay đổi âm thì chặn; công việc mới thiếu căn cứ đơn giá thì không trình được', () => {
    expect(validateVariationLines([line({ quantity: -800n * Q })], current, true)).toEqual([]); // giảm về đúng 0: được
    expect(validateVariationLines([line({ quantity: -8_000_001n })], current, true)).toEqual(['"Bê tông thân trụ": khối lượng sau thay đổi bị âm (hiện hành cộng tăng giảm nhỏ hơn 0).']);
    // Hai dòng cùng một dòng BOQ: xét tổng tăng giảm.
    expect(validateVariationLines([line({ quantity: -500n * Q }), line({ quantity: -301n * Q })], current, false)).toHaveLength(1);
    const fresh = line({ boqLineKey: null, description: 'Khoan cọc bổ sung', priceBasis: null });
    expect(validateVariationLines([fresh], current, false)).toEqual([]); // còn nháp: cho thiếu căn cứ
    expect(validateVariationLines([fresh], current, true)).toEqual(['Dòng 1 ("Khoan cọc bổ sung"): phải ghi căn cứ đơn giá trước khi trình duyệt.']);
    expect(validateVariationLines([{ ...fresh, priceBasis: 'DON_GIA_HOP_DONG' }], current, true)).toHaveLength(1);
    expect(validateVariationLines([{ ...fresh, unit: null, priceBasis: 'DON_GIA_MOI' }], current, true)).toEqual(['Dòng 1 ("Khoan cọc bổ sung"): công việc mới phải có đơn vị.']);
    expect(validateVariationLines([line({ unitPrice: 2_600_000n })], current, true)).toEqual(['Dòng 1 ("Bê tông thân trụ"): căn cứ là đơn giá hợp đồng thì đơn giá phải bằng đơn giá hợp đồng.']);
    expect(validateVariationLines([line({ boqLineKey: 'x' })], current, true)).toHaveLength(1);
  });

  it('M11 bài 3 (phần tính): dưới ngưỡng chỉ cần giám đốc dự án; vượt 5% hoặc vượt 2 tỷ hoặc gia hạn quá 30 ngày cần thêm ban giám đốc; đổi cấu hình thì ngưỡng đổi theo', () => {
    const levels = (config: ChangeConfig, proposedAmount: bigint, proposedDays: number, contractValue: bigint) => requiredApprovalLevels(config, { proposedAmount, proposedDays, contractValue }).map((s) => s.vaiTro);
    const big = 100_000_000_000n; // hợp đồng 100 tỷ: 5% = 5 tỷ, nên ngưỡng 2 tỷ chạm trước
    expect(levels(DEFAULT_CHANGE_CONFIG, 250_000_000n, 0, 5_000_000_000n)).toEqual(['GIAM_DOC_DU_AN']); // đúng bằng 5%: chưa vượt
    expect(levels(DEFAULT_CHANGE_CONFIG, 250_000_001n, 0, 5_000_000_000n)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(levels(DEFAULT_CHANGE_CONFIG, -250_000_001n, 0, 5_000_000_000n)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']); // giảm giá cũng xét theo trị tuyệt đối
    expect(levels(DEFAULT_CHANGE_CONFIG, 2_000_000_000n, 0, big)).toEqual(['GIAM_DOC_DU_AN']);
    expect(levels(DEFAULT_CHANGE_CONFIG, 2_000_000_001n, 0, big)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(levels(DEFAULT_CHANGE_CONFIG, 0n, 30, big)).toEqual(['GIAM_DOC_DU_AN']);
    expect(levels(DEFAULT_CHANGE_CONFIG, 0n, 31, big)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    const loose: ChangeConfig = { ...DEFAULT_CHANGE_CONFIG, capDuyet: [DEFAULT_CHANGE_CONFIG.capDuyet[0], { ...DEFAULT_CHANGE_CONFIG.capDuyet[1], vuotTyLeGiaHopDongPhanVan: 1000, vuotGiaTri: null, vuotSoNgayGiaHan: 45 }] };
    expect(levels(loose, 400_000_000n, 31, 5_000_000_000n)).toEqual(['GIAM_DOC_DU_AN']);
    expect(levels(loose, 500_000_001n, 0, 5_000_000_000n)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(levels(loose, 3_000_000_000n, 0, big)).toEqual(['GIAM_DOC_DU_AN']); // đã bỏ ngưỡng số tiền
    // Cấu hình lưu thiếu hoặc hỏng thì dùng mặc định; tiền tố số hiệu là cấu hình.
    expect(changeConfigOf(null)).toEqual(DEFAULT_CHANGE_CONFIG);
    expect(changeConfigOf({ capDuyet: [] })).toEqual(DEFAULT_CHANGE_CONFIG);
    expect(changeNumber(DEFAULT_CHANGE_CONFIG, 'PHAT_SINH', 7)).toBe('PS-007');
    expect(changeNumber({ ...DEFAULT_CHANGE_CONFIG, tienTo: { ...DEFAULT_CHANGE_CONFIG.tienTo, GIA_HAN: 'GHTD/' } }, 'GIA_HAN', 12)).toBe('GHTD/012');
    expect(nextApprovalStep([{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN' }, { cap: 2, vaiTro: 'BAN_GIAM_DOC' }], [1])).toEqual({ cap: 2, vaiTro: 'BAN_GIAM_DOC' });
    expect(nextApprovalStep([{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN' }], [1])).toBeNull();
  });

  it('TC-PL-018 (PL-25), M11 bài 1 (phần chặn): chỉ thay đổi đã chấp thuận mới được đưa vào kỳ thanh toán', () => {
    expect(['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'KHONG_CHAP_THUAN', 'HUY'].map(isPayableChangeStatus)).toEqual([false, false, false, false, false, false]);
    expect(['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'DA_VAO_PHU_LUC'].map(isPayableChangeStatus)).toEqual([true, true, true]);
  });

  it('M11 bài 12 (phần quy tắc): năm quy tắc của M11 đều chỉ cảnh báo, CHUA_DOI_CHIEU, tham số trống; vi phạm không bao giờ ra CHAN', () => {
    const seeds = INITIAL_RULES.filter((r) => M11_CODES.includes(r.code as (typeof M11_CODES)[number]));
    expect(seeds.map((r) => r.code).sort()).toEqual([...M11_CODES].sort());
    expect(seeds.every((r) => r.legalStatus === 'CHUA_DOI_CHIEU' && Object.keys(r.params).length === 0)).toBe(true);
    const rules: LegalRuleRow[] = seeds.map((r, i) => ({
      id: `r${i}`, code: r.code, version: 1, description: r.description, basisDocument: r.basisDocument, basisArticle: r.basisArticle ?? null, basisClause: null, effectiveFrom: new Date(`${r.effectiveFrom}T00:00:00.000Z`), effectiveTo: null,
      // Giả sử có người lỡ đặt CHAN khi chưa được pháp chế xác nhận: kết quả vẫn chỉ là cảnh báo.
      fundingSources: [], directions: [], workTypes: [], params: {}, action: 'CHAN', legalStatus: 'CHUA_DOI_CHIEU', supersededAt: null,
    }));
    const ctx = { date: new Date('2026-11-27T00:00:00.000Z'), fundingSource: null };
    const variation = checkChangeRules(rules, ctx, { kind: 'PHAT_SINH', sourceCount: 0, lines: [{ boqLineKey: null, partPriceType: 'TRON_GOI', priceBasis: 'DON_GIA_MOI' }, { boqLineKey: 'a', partPriceType: 'DON_GIA_CO_DINH', priceBasis: 'DON_GIA_HOP_DONG' }] });
    expect(variation.map((c) => [c.ruleCode, c.outcome])).toEqual([['PL-25-CAN-CU-DON-GIA', 'CANH_BAO'], ['PL-25-TRON-GOI', 'CANH_BAO']]);
    expect(variation[0].message).toContain('chưa đối chiếu văn bản gốc');
    expect(checkChangeRules(rules, ctx, { kind: 'PHAT_SINH', sourceCount: 0, lines: [{ boqLineKey: 'a', partPriceType: 'DON_GIA_CO_DINH', priceBasis: 'DON_GIA_HOP_DONG' }] }).map((c) => c.outcome)).toEqual(['DAT', 'DAT']);
    expect(checkChangeRules(rules, ctx, { kind: 'GIA_HAN', sourceCount: 0, lines: [] }).map((c) => [c.ruleCode, c.outcome])).toEqual([['PL-27-CAN-CU-GIA-HAN', 'CANH_BAO']]);
    expect(checkChangeRules(rules, ctx, { kind: 'GIA_HAN', sourceCount: 2, lines: [] }).map((c) => c.outcome)).toEqual(['DAT']);
  });

  it('M11 mục 5: quyền mặc định — chỉ huy trưởng chỉ lập nháp; người duyệt không có quyền lập; phòng hợp đồng không tự duyệt', () => {
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toContain('THAY_DOI_LAP_NHAP');
    for (const p of ['THAY_DOI_LAP', 'THAY_DOI_DUYET', 'THAY_DOI_GHI_KET_QUA', 'THAY_DOI_CAU_HINH'] as const) expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain(p);
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).toEqual(expect.arrayContaining(['THAY_DOI_LAP', 'THAY_DOI_GHI_KET_QUA']));
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).not.toContain('THAY_DOI_DUYET');
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toContain('THAY_DOI_DUYET');
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toContain('THAY_DOI_DUYET');
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'KY_THUAT_HIEN_TRUONG', 'THU_KHO'] as const) expect(ROLE_PERMISSIONS[role].filter((p) => p.startsWith('THAY_DOI'))).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M11-1: thay đổi hợp đồng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let editor: TestUser;
  let director: TestUser;
  let board: TestUser;
  let dual: TestUser;
  let both: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let contractId: string;
  let subContractId: string;
  let partUnit: string;
  let partLump: string;
  let lineA: string;
  let subLine: string;
  let rfiId: string;
  let milestoneId: string;

  const base = { tieuDe: 'Bổ sung bê tông thân trụ T2', nguonGoc: 'THAY_DOI_THIET_KE', ngaySuViec: '2026-10-05' };
  const create = async (user: TestUser, hopDongId: string, body: Record<string, unknown>) => {
    const res = await api(t.app, user).post(`/hop-dong/${hopDongId}/thay-doi`, { loai: 'PHAT_SINH', ...base, ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; so: string; trangThai: string; giaTriDeNghi: string | null; dong: Record<string, unknown>[]; capDuyet: { cap: number; vaiTro: string; daDuyet: boolean }[]; canhBao: string[] };
  };
  const post = async (user: TestUser, id: string, action: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(`/thay-doi/${id}/${action}`, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (thay đổi hợp đồng)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (thay đổi hợp đồng)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    dual = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }, { role: 'BAN_GIAM_DOC', projectId: null }]);
    both = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }, { role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }, { role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (thay đổi)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (thay đổi)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-TĐ-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }, { ma: 'P2', ten: 'Hạng mục chung', loaiGia: 'TRON_GOI', thuTu: 2 }],
    });
    contractId = main.id;
    partUnit = main.parts.find((p) => p.code === 'P1')!.id;
    partLump = main.parts.find((p) => p.code === 'P2')!.id;
    const add = async (versionId: string, body: Record<string, unknown>) => (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, body).expect(201)).body.lineKey as string;
    lineA = await add(main.versions[0].id, { phanId: partUnit, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' });
    await add(main.versions[0].id, { phanId: partLump, noiDung: 'Lán trại, đường công vụ', donVi: 'trọn gói', khoiLuong: '1', donGia: '1000000001' });
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU', so: 'HĐTP-TĐ-01', ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '420000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    subContractId = sub.id;
    subLine = await add(sub.versions[0].id, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '2100000', dongChaLineKey: lineA });
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    // M11-3: dòng gia hạn ghi theo mốc hợp đồng.
    milestoneId = (await api(t.app, editor).post(`/hop-dong/${contractId}/moc`, { ma: 'HT', ten: 'Hoàn thành hợp đồng', loai: 'HOAN_THANH', ngayGoc: '2027-06-30' }).expect(201)).body.id as string;
    rfiId = (await t.prisma.rfi.create({ data: { projectId, seq: 1, number: 'HD-0001', subject: 'Cao độ đáy bệ trụ T2 (giả lập)', assigneeName: 'Tư vấn thiết kế giả lập', dueDate: new Date('2026-10-20T00:00:00.000Z'), scheduleImpact: true } })).id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'thayDoi' } });
    await t?.close();
  });

  let mainChange: string;

  it('PL-25, M11 bài 2: lập phát sinh — thành tiền từng dòng rồi cộng; khối lượng sau thay đổi âm thì chặn; công việc mới thiếu căn cứ đơn giá thì không trình được', async () => {
    await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', ...base, dong: [{ dongBoqKey: lineA, khoiLuong: '-800.0001' }] }).expect(400);
    const negative = await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', ...base, dong: [{ dongBoqKey: lineA, khoiLuong: '-500' }, { dongBoqKey: lineA, khoiLuong: '-301' }] }).expect(400);
    expect(JSON.stringify(negative.body)).toContain('khối lượng sau thay đổi bị âm');
    await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', ...base, dong: [{ phanId: partUnit, noiDung: 'Khoan cọc bổ sung', donVi: 'm', khoiLuong: '3.3333' }] }).expect(400); // công việc mới: phần mềm không tự chọn đơn giá
    await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'DIEU_CHINH_GIA', ...base, dong: [{ phanId: partUnit, noiDung: 'Khoan cọc bổ sung', donVi: 'm', khoiLuong: '1', donGia: '1000' }] }).expect(400); // điều chỉnh giá không có dòng khối lượng (dòng điều chỉnh giá: M11-4, tests/server/contract-changes-payment.test.ts)

    const created = await create(editor, contractId, {
      canCu: [{ loai: 'RFI', banGhiId: rfiId }],
      dong: [{ dongBoqKey: lineA, khoiLuong: '20.5005' }, { phanId: partUnit, noiDung: 'Khoan cọc bổ sung', donVi: 'm', khoiLuong: '3.3333', donGia: '1234567' }],
    });
    mainChange = created.id;
    expect(created).toMatchObject({ so: 'PS-001', trangThai: 'NHAP', loai: 'PHAT_SINH', chieuHopDong: 'NHAN_THAU', giaTriDeNghi: '55366432', duocThanhToan: false }); // 51.251.250 + 4.115.182
    expect(created.dong[0]).toMatchObject({ noiDung: 'Bê tông thân trụ C30', donVi: 'm3', congViecMoi: false, khoiLuong: '20.5005', unitPrice: '2500000', canCuDonGia: 'DON_GIA_HOP_DONG', amount: '51251250' });
    expect(created.dong[1]).toMatchObject({ noiDung: 'Khoan cọc bổ sung', congViecMoi: true, dongBoqKey: null, unitPrice: '1234567', canCuDonGia: null, amount: '4115182' }); // 4.115.182,18…
    expect((created as unknown as { canCu: { nhan: string }[] }).canCu[0].nhan).toContain('HD-0001');
    // Chưa ghi căn cứ đơn giá của công việc mới: không trình được.
    const blocked = await post(editor, mainChange, 'trinh-duyet', undefined, 400);
    expect(JSON.stringify(blocked)).toContain('phải ghi căn cứ đơn giá trước khi trình duyệt');
    const fixed = await api(t.app, editor).put(`/thay-doi/${mainChange}`, { ...base, dong: [{ dongBoqKey: lineA, khoiLuong: '20.5005' }, { phanId: partUnit, noiDung: 'Khoan cọc bổ sung', donVi: 'm', khoiLuong: '3.3333', donGia: '1234567', canCuDonGia: 'DON_GIA_MOI', ghiChuCanCu: 'Báo giá giả lập' }] }).expect(200);
    expect(fixed.body.canCu).toHaveLength(1); // không gửi `canCu` thì giữ nguyên
    // Căn cứ không thuộc dự án: từ chối.
    const foreign = await t.prisma.rfi.create({ data: { projectId: otherProjectId, seq: 1, number: 'HD-0001', subject: 'Phiếu của dự án khác', assigneeName: 'Giả lập', dueDate: new Date('2026-10-20T00:00:00.000Z') } });
    await api(t.app, editor).put(`/thay-doi/${mainChange}`, { ...base, canCu: [{ loai: 'RFI', banGhiId: foreign.id }] }).expect(400);
  });

  it('M11 bài 3: dưới ngưỡng chỉ cần giám đốc dự án; người lập, người trình không tự duyệt; bước duyệt không sửa, không xóa được', async () => {
    const submitted = await post(editor, mainChange, 'trinh-duyet');
    expect(submitted).toMatchObject({ trangThai: 'CHO_DUYET', giaTriDeNghi: '55366432' });
    expect(submitted.capDuyet).toEqual([{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: false, nguoi: null, luc: null, yKien: null }]); // 55 triệu < 5% của 5 tỷ
    await api(t.app, editor).put(`/thay-doi/${mainChange}`, base).expect(409); // dòng chỉ sửa được khi còn nháp
    await post(editor, mainChange, 'duyet', {}, 403); // phòng hợp đồng không có quyền duyệt
    await post(chief, mainChange, 'duyet', {}, 403);
    await post(board, mainChange, 'duyet', {}, 403); // cấp 1 cần vai trò giám đốc dự án
    // Trả lại (bắt buộc lý do) → về nháp; trình lại là lần trình mới, bước cũ còn nguyên.
    await post(director, mainChange, 'tra-lai', {}, 400);
    expect(await post(director, mainChange, 'tra-lai', { lyDo: 'Bổ sung bản vẽ giả lập' })).toMatchObject({ trangThai: 'NHAP' });
    await post(editor, mainChange, 'trinh-duyet');
    const approved = await post(director, mainChange, 'duyet', { ghiChu: 'Đồng ý' });
    expect(approved).toMatchObject({ trangThai: 'DA_DUYET' });
    expect(approved.lichSuDuyet.map((a: { lanTrinh: number; quyetDinh: string }) => [a.lanTrinh, a.quyetDinh])).toEqual([[1, 'TRA_LAI'], [2, 'DUYET']]);
    // M14-2c: bước duyệt nay ghi ở bộ luồng duyệt chung (ApprovalStep) — vẫn chỉ thêm, không sửa, không xóa ở cơ sở dữ liệu.
    const step = await t.prisma.approvalStep.findFirstOrThrow({ where: { request: { docType: 'THAY_DOI_HOP_DONG', docId: mainChange }, decision: 'DUYET' } });
    await expect(t.prisma.approvalStep.update({ where: { id: step.id }, data: { comment: 'sửa lén' } })).rejects.toThrow();
    await expect(t.prisma.approvalStep.delete({ where: { id: step.id } })).rejects.toThrow();

    // Người vừa có quyền lập vừa có quyền duyệt: tự lập (hoặc tự trình) thì không tự duyệt (IAM-02).
    const own = await create(both, contractId, { dong: [{ dongBoqKey: lineA, khoiLuong: '1' }] });
    await post(both, own.id, 'trinh-duyet');
    expect((await post(both, own.id, 'duyet', {}, 403)).message).toContain('IAM-02');
    const byChief = await create(chief, contractId, { tieuDe: 'Đề xuất từ công trường', dong: [{ dongBoqKey: lineA, khoiLuong: '2' }] });
    await post(chief, byChief.id, 'trinh-duyet', undefined, 403); // chỉ huy trưởng chỉ lập nháp
    await api(t.app, chief).put(`/thay-doi/${own.id}`, base).expect(403); // không sửa nháp của người khác
    await post(both, byChief.id, 'trinh-duyet'); // phòng hợp đồng hoàn thiện và trình
    expect((await post(both, byChief.id, 'duyet', {}, 403)).message).toContain('IAM-02'); // người trình không tự duyệt
    expect(await post(director, byChief.id, 'duyet')).toMatchObject({ trangThai: 'DA_DUYET' });
  });

  it('M11 bài 3: vượt 5% giá hợp đồng cần thêm ban giám đốc; một người không duyệt hai cấp; gia hạn quá 30 ngày cần thêm ban giám đốc; đổi cấu hình thì ngưỡng đổi theo', async () => {
    const bigChange = await create(editor, contractId, { tieuDe: 'Phát sinh lớn', dong: [{ dongBoqKey: lineA, khoiLuong: '100.0001' }] }); // 250.000.250 > 5% của 5 tỷ
    const submitted = await post(editor, bigChange.id, 'trinh-duyet');
    expect(submitted.giaTriDeNghi).toBe('250000250');
    expect(submitted.capDuyet.map((c: { vaiTro: string }) => c.vaiTro)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    expect(await post(dual, bigChange.id, 'duyet')).toMatchObject({ trangThai: 'CHO_DUYET' }); // mới xong cấp 1
    expect((await post(dual, bigChange.id, 'duyet', {}, 403)).message).toContain('hai cấp'); // giữ cả hai vai trò cũng không duyệt hai cấp
    expect((await post(director, bigChange.id, 'duyet', {}, 403)).message).toContain('BAN_GIAM_DOC');
    const done = await post(board, bigChange.id, 'duyet');
    expect(done).toMatchObject({ trangThai: 'DA_DUYET' });
    expect(done.capDuyet.map((c: { daDuyet: boolean }) => c.daDuyet)).toEqual([true, true]);

    const extension = async (soNgayDeNghi: number, canCu: object[] = []) => {
      const res = await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: `Gia hạn ${soNgayDeNghi} ngày`, nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: '2026-10-05', giaHan: [{ mocId: milestoneId, soNgay: soNgayDeNghi }], canCu }).expect(201);
      return (await post(editor, res.body.id, 'trinh-duyet')) as { id: string; so: string; soNgayDeNghi: number; capDuyet: { vaiTro: string }[]; canhBao: string[]; kiemTraPhapLy: { maQuyTac: string; ketQua: string }[] };
    };
    const d30 = await extension(30, [{ loai: 'RFI', banGhiId: rfiId }]);
    expect(d30.so).toMatch(/^GH-\d{3}$/);
    expect(d30.capDuyet.map((c) => c.vaiTro)).toEqual(['GIAM_DOC_DU_AN']);
    expect(d30.kiemTraPhapLy).toEqual([expect.objectContaining({ maQuyTac: 'PL-27-CAN-CU-GIA-HAN', ketQua: 'DAT' })]);
    const d31 = await extension(31);
    expect(d31.capDuyet.map((c) => c.vaiTro)).toEqual(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']);
    // PL-27: gia hạn không có căn cứ → cảnh báo, không chặn.
    expect(d31.kiemTraPhapLy).toEqual([expect.objectContaining({ maQuyTac: 'PL-27-CAN-CU-GIA-HAN', ketQua: 'CANH_BAO' })]);
    expect(d31.canhBao.join(' ')).toContain('chưa đối chiếu văn bản gốc');
    await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', ...base, dong: [{ dongBoqKey: lineA, khoiLuong: '1' }] }).expect(400);

    // Đổi cấu hình (chỉ người có quyền cấu hình toàn công ty): ngưỡng đổi theo.
    const config = (await api(t.app, editor).get('/cau-hinh-thay-doi').expect(200)).body as ChangeConfig;
    expect(config).toEqual(DEFAULT_CHANGE_CONFIG);
    const loose = { ...config, capDuyet: [config.capDuyet[0], { ...config.capDuyet[1], vuotTyLeGiaHopDongPhanVan: 1000, vuotSoNgayGiaHan: 45 }] };
    await api(t.app, editor).put('/cau-hinh-thay-doi', loose).expect(403);
    await api(t.app, director).put('/cau-hinh-thay-doi', loose).expect(403); // giám đốc dự án không sửa cấu hình chung
    await api(t.app, admin).put('/cau-hinh-thay-doi', { ...loose, capDuyet: [] }).expect(400);
    await api(t.app, admin).put('/cau-hinh-thay-doi', loose).expect(200);
    expect((await extension(31)).capDuyet.map((c) => c.vaiTro)).toEqual(['GIAM_DOC_DU_AN']);
    const mid = await create(editor, contractId, { tieuDe: 'Phát sinh vừa', dong: [{ dongBoqKey: lineA, khoiLuong: '100.0001' }] });
    expect((await post(editor, mid.id, 'trinh-duyet')).capDuyet).toHaveLength(1); // 250 triệu < 10% của 5 tỷ
    // Thay đổi đã trình trước khi đổi cấu hình giữ các cấp đã chụp.
    expect((await api(t.app, editor).get(`/thay-doi/${d31.id}`).expect(200)).body.capDuyet).toHaveLength(2);
    await api(t.app, admin).put('/cau-hinh-thay-doi', DEFAULT_CHANGE_CONFIG).expect(200);
  });

  it('TC-PL-018 (PL-25), M11 bài 1 (phần chặn): phát sinh đã gửi chưa được chấp thuận không nằm trong danh sách được thanh toán; ghi quyết định rồi mới có', async () => {
    const payable = async () => ((await api(t.app, editor).get(`/hop-dong/${contractId}/thay-doi/duoc-thanh-toan`).expect(200)).body as { id: string; giaTriChapThuan: string }[]).filter((c) => c.id === mainChange);
    expect(await payable()).toEqual([]); // DA_DUYET
    await post(chief, mainChange, 'gui', undefined, 403);
    const sent = await post(editor, mainChange, 'gui');
    expect(sent).toMatchObject({ trangThai: 'DA_GUI', duocThanhToan: false });
    expect(await payable()).toEqual([]); // đã gửi, chưa có quyết định: không đưa vào kỳ được
    // Ghi quyết định: cần quyền riêng, số văn bản và ngày; chấp thuận một phần phải ghi số của TỪNG dòng.
    const decision = { ketQua: 'CHAP_THUAN_MOT_PHAN', ngay: '2026-11-20', soVanBan: 'QĐ-GL-01/2026' };
    await post(director, mainChange, 'ket-qua', decision, 403);
    await post(editor, mainChange, 'ket-qua', { ...decision, soVanBan: '' }, 400);
    await post(editor, mainChange, 'ket-qua', { ...decision, dong: [{ id: sent.dong[0].id, khoiLuong: '20', donGia: '2500000' }] }, 400);
    const decided = await post(editor, mainChange, 'ket-qua', { ...decision, dong: [{ id: sent.dong[0].id, khoiLuong: '20', donGia: '2500000' }, { id: sent.dong[1].id, khoiLuong: '3.3333', donGia: '1200001' }] });
    // 20 × 2.500.000 = 50.000.000 ; 3,3333 × 1.200.001 = 3.999.963,33… → 3.999.963
    expect(decided).toMatchObject({ trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriDeNghi: '55366432', giaTriChapThuan: '53999963', soVanBanQuyetDinh: 'QĐ-GL-01/2026', duocThanhToan: true });
    expect(decided.dong.map((d: { khoiLuongChapThuan: string; approvedAmount: string }) => [d.khoiLuongChapThuan, d.approvedAmount])).toEqual([['20.0000', '50000000'], ['3.3333', '3999963']]);
    expect(decided.canhBao).toContain('Chưa đính kèm tệp văn bản quyết định của bên giao thầu.'); // thiếu tệp: cảnh báo, không chặn
    expect(await payable()).toEqual([expect.objectContaining({ giaTriChapThuan: '53999963' })]);
    // Thay đổi đã chấp thuận không sửa, không hủy.
    await api(t.app, editor).put(`/thay-doi/${mainChange}`, base).expect(409);
    await post(editor, mainChange, 'huy', { lyDo: 'Thử hủy' }, 409);
    // Chấp thuận nguyên số đề nghị; không chấp thuận; hủy khi đã gửi (bắt buộc lý do).
    const flow = async (dong: object[]) => {
      const c = await create(editor, contractId, { dong });
      await post(editor, c.id, 'trinh-duyet');
      await post(director, c.id, 'duyet');
      return (await post(editor, c.id, 'gui')).id as string;
    };
    const full = await flow([{ dongBoqKey: lineA, khoiLuong: '-10' }]);
    expect(await post(editor, full, 'ket-qua', { ketQua: 'CHAP_THUAN', ngay: '2026-11-21', soVanBan: 'QĐ-GL-02/2026' })).toMatchObject({ trangThai: 'CHAP_THUAN', giaTriDeNghi: '-25000000', giaTriChapThuan: '-25000000' });
    const refused = await flow([{ dongBoqKey: lineA, khoiLuong: '5' }]);
    expect(await post(editor, refused, 'ket-qua', { ketQua: 'KHONG_CHAP_THUAN', ngay: '2026-11-21', soVanBan: 'CV-GL-03/2026' })).toMatchObject({ trangThai: 'KHONG_CHAP_THUAN', giaTriChapThuan: '0', duocThanhToan: false });
    const dropped = await flow([{ dongBoqKey: lineA, khoiLuong: '6' }]);
    await post(editor, dropped, 'huy', {}, 400);
    expect(await post(editor, dropped, 'huy', { lyDo: 'Chủ đầu tư rút yêu cầu (giả lập)' })).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Chủ đầu tư rút yêu cầu (giả lập)' });
    await post(editor, dropped, 'ket-qua', { ketQua: 'CHAP_THUAN', ngay: '2026-11-21', soVanBan: 'QĐ' }, 409);
    const ids = ((await api(t.app, editor).get(`/hop-dong/${contractId}/thay-doi/duoc-thanh-toan`).expect(200)).body as { id: string }[]).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining([mainChange, full]));
    expect(ids).not.toContain(refused);
    expect(ids).not.toContain(dropped);
  });

  it('M11 mục 4.1, 5: hợp đồng giao thầu không có bước gửi — duyệt đủ cấp là chấp thuận; chỉ huy trưởng không thấy và không ghi được đơn giá giao thầu', async () => {
    await api(t.app, chief).post(`/hop-dong/${subContractId}/thay-doi`, { loai: 'PHAT_SINH', ...base, dong: [{ dongBoqKey: subLine, khoiLuong: '10' }] }).expect(403);
    const change = await create(editor, subContractId, { tieuDe: 'Giao thêm bê tông cho thầu phụ', dong: [{ dongBoqKey: subLine, khoiLuong: '5' }, { dongBoqKey: subLine, khoiLuong: '2.5' }] }); // 15.750.000 < 5% của 420 triệu
    expect(change).toMatchObject({ chieuHopDong: 'GIAO_THAU', giaTriDeNghi: '15750000' });
    const seen = (await api(t.app, chief).get(`/thay-doi/${change.id}`).expect(200)).body;
    expect(seen).toMatchObject({ giaTriDeNghi: null, giaTriChapThuan: null, daCheDonGia: true });
    expect(seen.dong[0]).toMatchObject({ khoiLuong: '5.0000', unitPrice: null, amount: null, approvedUnitPrice: null, approvedAmount: null, daCheDonGia: true });
    const listed = ((await api(t.app, chief).get(`/du-an/${projectId}/thay-doi?hopDongId=${subContractId}`).expect(200)).body as { id: string; giaTriDeNghi: string | null }[]).find((c) => c.id === change.id);
    expect(listed).toMatchObject({ giaTriDeNghi: null, daCheDonGia: true });
    await post(editor, change.id, 'trinh-duyet');
    await post(editor, change.id, 'gui', undefined, 409);
    // Cấp cuối duyệt và ghi số được chấp thuận (một phần): chuyển thẳng CHAP_THUAN_MOT_PHAN, không qua DA_DUYET, DA_GUI.
    const decided = await post(director, change.id, 'duyet', { dong: [{ id: change.dong[0].id, khoiLuong: '5', donGia: '2100000' }, { id: change.dong[1].id, khoiLuong: '0', donGia: '2100000' }] });
    expect(decided).toMatchObject({ trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriChapThuan: '10500000', soVanBanQuyetDinh: null });
    expect(decided.canhBao).not.toContain('Chưa đính kèm tệp văn bản quyết định của bên giao thầu.');
    const whole = await create(editor, subContractId, { dong: [{ dongBoqKey: subLine, khoiLuong: '1' }] });
    await post(editor, whole.id, 'trinh-duyet');
    expect(await post(director, whole.id, 'duyet')).toMatchObject({ trangThai: 'CHAP_THUAN', giaTriChapThuan: '2100000' });
    // Hợp đồng nhận thầu: người duyệt không ghi số được chấp thuận.
    const main = await create(editor, contractId, { dong: [{ dongBoqKey: lineA, khoiLuong: '1' }] });
    await post(editor, main.id, 'trinh-duyet');
    await post(director, main.id, 'duyet', { dong: [{ id: main.dong[0].id, khoiLuong: '1', donGia: '2500000' }] }, 400);
  });

  it('M11 bài 12: người không thuộc dự án không thấy thay đổi; kết quả kiểm tra pháp lý lưu mã và phiên bản quy tắc; không quy tắc nào của M11 ở CHAN', async () => {
    await api(t.app, outsider).get(`/thay-doi/${mainChange}`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/thay-doi`).expect(404);
    await api(t.app, outsider).get(`/hop-dong/${contractId}/thay-doi/duoc-thanh-toan`).expect(404);
    await api(t.app, outsider).get(`/thay-doi/${mainChange}/lich-su`).expect(404);
    await api(t.app, outsider).post(`/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', ...base }).expect(404);
    await post(outsider, mainChange, 'duyet', {}, 404);
    expect((await api(t.app, outsider).get(`/du-an/${otherProjectId}/thay-doi`).expect(200)).body).toEqual([]);
    const mine = (await api(t.app, chief).get(`/du-an/${projectId}/thay-doi?loai=PHAT_SINH&trangThai=CHAP_THUAN_MOT_PHAN&hopDongId=${contractId}`).expect(200)).body as { id: string }[];
    expect(mine.map((c) => c.id)).toEqual([mainChange]);

    // Thay đổi chính có công việc mới (đơn giá mới): PL-25-CAN-CU-DON-GIA cảnh báo ở cả lúc trình (2 lần) và lúc gửi.
    const results = await t.prisma.legalCheckResult.findMany({ where: { entityType: 'ContractChange', entityId: mainChange }, orderBy: { checkedAt: 'asc' } });
    expect(results.filter((r) => r.ruleCode === 'PL-25-CAN-CU-DON-GIA').map((r) => [r.ruleVersion, r.outcome])).toEqual([[1, 'CANH_BAO'], [1, 'CANH_BAO'], [1, 'CANH_BAO']]);
    expect(results.filter((r) => r.ruleCode === 'PL-25-TRON-GOI').every((r) => r.outcome === 'DAT' && r.ruleVersion === 1 && r.projectId === projectId)).toBe(true);
    expect(results.every((r) => r.outcome !== 'CHAN')).toBe(true);
    // Phát sinh thuộc phần trọn gói: cho phép, kèm cảnh báo PL-25-TRON-GOI.
    const lump = await create(editor, contractId, { tieuDe: 'Bổ sung đường công vụ', dong: [{ phanId: partLump, noiDung: 'Đường công vụ bổ sung', donVi: 'm', khoiLuong: '120', donGia: '850000', canCuDonGia: 'DON_GIA_TUONG_TU' }] });
    const lumpSubmitted = await post(editor, lump.id, 'trinh-duyet');
    expect(lumpSubmitted.kiemTraPhapLy.map((c: { maQuyTac: string; phienBanQuyTac: number; ketQua: string }) => [c.maQuyTac, c.phienBanQuyTac, c.ketQua]).sort()).toEqual([['PL-25-CAN-CU-DON-GIA', 1, 'CANH_BAO'], ['PL-25-TRON-GOI', 1, 'CANH_BAO']]);
    expect(lumpSubmitted.canhBao.join(' ')).toContain('phần trọn gói');

    const rules = await t.prisma.legalRule.findMany({ where: { code: { in: M11_CODES } } });
    expect(rules.map((r) => r.code).sort()).toEqual([...M11_CODES].sort());
    expect(rules.every((r) => r.action === 'CANH_BAO' && r.legalStatus === 'CHUA_DOI_CHIEU')).toBe(true);
    // Lịch sử thao tác lấy từ nhật ký thay đổi.
    const history = (await api(t.app, chief).get(`/thay-doi/${mainChange}/lich-su`).expect(200)).body as { thaoTac: string }[];
    expect(history.map((h) => h.thaoTac)).toEqual(['LAP', 'SUA', 'TRINH_DUYET', 'TRA_LAI', 'TRINH_DUYET', 'DUYET', 'GUI', 'GHI_KET_QUA']);
    // Ghi đã thông báo với bên giao thầu.
    await post(chief, mainChange, 'da-thong-bao', { ngay: '2026-10-08' }, 403);
    expect(await post(editor, mainChange, 'da-thong-bao', { ngay: '2026-10-08', vanBan: `CV-${uniq('TB')}` })).toMatchObject({ ngayThongBao: '2026-10-08T00:00:00.000Z' });
  });
  it('M11-5b (docs/47 mục 6.5): lập từ điện thoại lúc mất mạng — gửi lại cùng khóa đồng bộ không lập thay đổi thứ hai; khóa của người khác hoặc hợp đồng khác bị từ chối', async () => {
    const khoaDongBo = uniq('khoa-dong-bo');
    const body = { loai: 'PHAT_SINH', ...base, tieuDe: 'Sạt taluy mố M1 (lập lúc mất mạng)', khoaDongBo };
    const first = await api(t.app, chief).post(`/hop-dong/${contractId}/thay-doi`, body).expect(201);
    expect(first.body).toMatchObject({ trangThai: 'NHAP', tieuDe: body.tieuDe });
    expect(first.body.daCo).toBeUndefined();
    // Lần gửi trước đã tới máy chủ nhưng máy khách không nhận được trả lời: gửi lại nhận đúng thay đổi đó.
    const again = await api(t.app, chief).post(`/hop-dong/${contractId}/thay-doi`, { ...body, tieuDe: 'Nội dung gửi lại không ghi đè' }).expect(201);
    expect(again.body).toMatchObject({ id: first.body.id, so: first.body.so, tieuDe: body.tieuDe, daCo: true });
    expect(await t.prisma.contractChange.count({ where: { syncKey: khoaDongBo } })).toBe(1);
    // Khóa đã dùng: người khác, hoặc chính người đó ở hợp đồng khác, không lấy được nội dung và không lập được bằng khóa này.
    await api(t.app, editor).post(`/hop-dong/${contractId}/thay-doi`, body).expect(409);
    await api(t.app, editor).post(`/hop-dong/${subContractId}/thay-doi`, body).expect(409);
    // Không gửi khóa thì như cũ: mỗi lần lập một thay đổi.
    const plain = await create(chief, contractId, { tieuDe: 'Không có khóa đồng bộ' });
    expect(plain.id).not.toBe(first.body.id);
    await api(t.app, chief).post(`/hop-dong/${contractId}/thay-doi`, { ...body, khoaDongBo: 'ngan' }).expect(400);
  });
});

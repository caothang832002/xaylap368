// M19-5 (docs/52 mục 3.5, 4.6; kiểm thử M19 số 10, 11, 12 — trừ phần chứng từ xuất; PL-59, PL-60 CHUA-DOI-CHIEU): bảng lương — thành phần
// lương, biểu thức nội bộ an toàn, kỳ lương lập từ bảng công đã chốt, tính theo công bằng module tiền, thành phần theo luật chỉ gợi ý,
// kiểm tra trước khi trình, duyệt M14 BANG_LUONG, chốt, hủy chốt, tạm ứng lương. Dữ liệu đều là giả lập (năm 2032 để không đụng bài khác).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import {
  componentProblem,
  computeLine,
  contractSegments,
  assignUnits,
  lineTotals,
  PL59_RULE_CODE,
  PL60_RULE_CODE,
  pl60Suggestion,
  preSubmitChecks,
  suggestDeductMonth,
  type ComponentDef,
  type ContractSegment,
  type LegalRuleInput,
} from '../../app/server/src/payroll/payroll-calc.js';
import { evaluateMoney, ExpressionError, parseExpression, rat } from '../../app/server/src/payroll/payroll-expression.js';
import { luongConfigFrom } from '../../app/server/src/payroll/payroll-config.js';
import { DEFAULT_NHAN_SU_CONFIG } from '../../app/server/src/personnel/hr-config.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const R = { mode: 'HALF_UP' as const, unit: 1n };

function comp(over: Partial<ComponentDef> & Pick<ComponentDef, 'code' | 'kind' | 'method' | 'seq'>): ComponentDef {
  return { id: over.code, name: over.code, contractItem: null, amount: null, hourKind: null, expression: null, legalRuleCode: null, legalPart: null, taxable: false, insurable: false, rounding: R, ...over };
}

function seg(over: Partial<ContractSegment>): ContractSegment {
  return { hopDongId: 'hd', so: 'HD-1', tu: '2032-03-01', den: '2032-03-31', luong: 0n, donViLuong: 'THANG', phuCap: [], luongDongBaoHiem: null, tinhBaoHiem: true, phuLucDaAp: [], cong: 0, ...over };
}

const WORK = { payBp: 270_000, standardBp: 270_000, overtime: { THUONG: 90, NGAY_NGHI: 0, NGAY_LE: 0 }, dependents: 0 };
const NO_RULES = new Map<string, LegalRuleInput | null>();
const CFG = { soGioMotCong: 8 };

describe('M19-5: biểu thức nội bộ an toàn (kiểm thử M19 số 10)', () => {
  const env = new Map([['LUONG', rat(10_000_000n)], ['PHU_CAP', rat(1_000_001n)], ['CONG', rat(255_000n, 10_000n)]]);

  it('chỉ chấp nhận + - * / ngoặc, MIN, MAX và tên được phép; tính bằng phân số, làm tròn một lần', () => {
    expect(evaluateMoney('LUONG * 8 / 100', env, R)).toBe(800_000n);
    expect(evaluateMoney('PHU_CAP / 2', env, R)).toBe(500_001n); // 500.000,5 → nửa lên
    expect(evaluateMoney('PHU_CAP / 2', env, { mode: 'DOWN', unit: 1n })).toBe(500_000n);
    expect(evaluateMoney('max(LUONG - 12000000, 0) + MIN(PHU_CAP, 1000000)', env, R)).toBe(1_000_000n);
    expect(evaluateMoney('-(LUONG / 3) * 3', env, R)).toBe(-10_000_000n); // phân số: không mất phần lẻ giữa chừng
    expect(evaluateMoney('LUONG * CONG / 26', env, R)).toBe(9_807_692n);
    expect(evaluateMoney('LUONG * 0,5', env, R)).toBe(5_000_000n);
  });

  it('biểu thức có lời gọi hàm lạ, mã chạy được, tên lạ, cú pháp sai bị từ chối', () => {
    const allowed = new Set(env.keys());
    for (const bad of ['EVAL(1)', 'process.exit(1)', 'Math.pow(LUONG, 2)', 'LUONG; 1', 'require("fs")', 'LUONG ** 2', 'X + 1', 'LUONG +', '(LUONG', 'MIN(LUONG)', 'LUONG[0]', '`1`', '']) {
      expect(() => parseExpression(bad, allowed), bad).toThrow(ExpressionError);
    }
    expect(() => evaluateMoney('LUONG / (CONG - CONG)', env, R)).toThrow(/chia cho 0/);
    expect(parseExpression('LUONG + PHU_CAP * 2', allowed).refs.sort()).toEqual(['LUONG', 'PHU_CAP']);
  });

  it('cấu hình thành phần: biểu thức chỉ tham chiếu thành phần tính trước; mã trùng biến dành sẵn bị từ chối', () => {
    const base = comp({ code: 'BHXH', kind: 'KHAU_TRU', method: 'CONG_THUC_NOI_BO', seq: 50, expression: 'LUONG * 8 / 100' });
    expect(componentProblem(base, ['LUONG'])).toBeNull();
    expect(componentProblem(base, [])).toMatch(/LUONG.*không phải mã thành phần tính trước/);
    expect(componentProblem({ ...base, expression: 'eval(LUONG)' }, ['LUONG'])).toMatch(/Hàm "EVAL" không được phép/);
    expect(componentProblem({ ...base, code: 'CONG' }, ['LUONG'])).toMatch(/trùng tên biến dành sẵn/);
    expect(componentProblem({ ...base, code: 'bhxh' }, ['LUONG'])).toMatch(/chữ in hoa/);
    expect(componentProblem(comp({ code: 'T', kind: 'THU_NHAP', method: 'THEO_QUY_TAC_PHAP_LY', seq: 1, legalRuleCode: 'PL-99' }), [])).toMatch(/Cần mã quy tắc/);
    expect(componentProblem(comp({ code: 'T', kind: 'THU_NHAP', method: 'THEO_QUY_TAC_PHAP_LY', seq: 1, legalRuleCode: PL60_RULE_CODE }), [])).toMatch(/khoản khấu trừ/);
  });
});

describe('M19-5: tính lương theo công (kiểm thử M19 số 10)', () => {
  it('THEO_CONG = số tiền × công ÷ công chuẩn, làm tròn một lần đến đồng theo chế độ của thành phần', () => {
    const c = comp({ code: 'LUONG', kind: 'THU_NHAP', method: 'THEO_CONG', seq: 1, contractItem: 'LUONG' });
    const segments = [seg({ luong: 9_000_000n, cong: 200_000 })];
    const half = computeLine([c], segments, { ...WORK, payBp: 200_000 }, new Map(), NO_RULES, CFG);
    expect(half[0]).toMatchObject({ amount: 6_666_667n, source: 'TINH' }); // 6.666.666,67 → nửa lên
    const down = computeLine([{ ...c, rounding: { mode: 'DOWN', unit: 1n } }], segments, { ...WORK, payBp: 200_000 }, new Map(), NO_RULES, CFG);
    expect(down[0]!.amount).toBe(6_666_666n);
    const thousand = computeLine([{ ...c, rounding: { mode: 'HALF_UP', unit: 1000n } }], segments, { ...WORK, payBp: 200_000 }, new Map(), NO_RULES, CFG);
    expect(thousand[0]!.amount).toBe(6_667_000n);
  });

  it('hợp đồng (phụ lục) đổi giữa tháng: chia theo công trước và sau ngày đổi, cộng rồi làm tròn MỘT lần', () => {
    const month = d('2032-03-01');
    const contract = {
      id: 'hd1', number: 'HD-1', contractType: 'KHONG_XAC_DINH_THOI_HAN', status: 'HIEU_LUC', insuranceSalary: null, effectiveFrom: d('2032-01-01'), effectiveTo: null, terminatedOn: null,
      salaryAmount: 10_000_000n, salaryUnit: 'THANG' as const, allowances: [{ thanhPhan: 'Ăn trưa', soTien: '600000' }], jobTitleId: null, workplaceText: null, workplaceProjectId: null,
      amendments: [{ id: 'pl1', number: 'PL-1', effectiveFrom: d('2032-03-16'), createdAt: d('2032-03-10'), status: 'HIEU_LUC' as const, changes: { luong: '12000000' } }],
    };
    const segments = contractSegments(month, [contract], DEFAULT_NHAN_SU_CONFIG.loaiHopDong);
    expect(segments.map((s) => [s.tu, s.den, s.luong])).toEqual([['2032-03-01', '2032-03-15', 10_000_000n], ['2032-03-16', '2032-03-31', 12_000_000n]]);
    // Đi làm mọi ngày trừ chủ nhật (7, 14, 21, 28): 13 công trước, 14 công sau; công chuẩn 27.
    const payable = new Map<string, number>();
    for (let i = 1; i <= 31; i += 1) if (![7, 14, 21, 28].includes(i)) payable.set(`2032-03-${String(i).padStart(2, '0')}`, 10_000);
    payable.set('2031-12-31', 10_000); // ngoài mọi đoạn hợp đồng của tháng
    const outside = assignUnits(segments, payable);
    expect(segments.map((s) => s.cong)).toEqual([130_000, 140_000]);
    expect(outside).toEqual({ outsideBp: 10_000, outsideDays: ['2031-12-31'] });
    const luong = comp({ code: 'LUONG', kind: 'THU_NHAP', method: 'THEO_CONG', seq: 1, contractItem: 'LUONG' });
    const anTrua = comp({ code: 'AN_TRUA', kind: 'THU_NHAP', method: 'CO_DINH_THEO_HD', seq: 2, contractItem: 'PHU_CAP:Ăn trưa' });
    const items = computeLine([luong, anTrua], segments, WORK, new Map(), NO_RULES, CFG);
    // (10.000.000 × 13 + 12.000.000 × 14) ÷ 27 = 11.037.037,04 → 11.037.037.
    expect(items[0]).toMatchObject({ amount: 11_037_037n });
    expect(items[0]!.note).toMatch(/chia theo công từng đoạn/);
    expect(items[1]).toMatchObject({ amount: 600_000n });
  });

  it('lương ngày, lương theo giờ làm thêm, biểu thức theo công; mục sửa tay giữ khi tính lại; tổng và thực lĩnh', () => {
    const daily = comp({ code: 'LUONG', kind: 'THU_NHAP', method: 'THEO_CONG', seq: 1, contractItem: 'LUONG' });
    const ot = comp({ code: 'LAM_THEM', kind: 'THU_NHAP', method: 'THEO_GIO', seq: 2, amount: 50_000n, hourKind: 'THUONG' });
    const bonus = comp({ code: 'THUONG', kind: 'THU_NHAP', method: 'NHAP_TAY', seq: 3 });
    const union = comp({ code: 'CONG_DOAN', kind: 'KHAU_TRU', method: 'CONG_THUC_NOI_BO', seq: 4, expression: 'LUONG * 1 / 100 + CONG * 0' });
    const company = comp({ code: 'CTY', kind: 'DONG_GOP_CONG_TY', method: 'CONG_THUC_NOI_BO', seq: 5, expression: 'LUONG * 2 / 100' });
    const segments = [seg({ luong: 400_000n, donViLuong: 'NGAY', cong: 255_000 })];
    const existing = new Map([['THUONG', { amount: 1_000_000n, source: 'NHAP_TAY' as const, edited: true }], ['LUONG', { amount: 1n, source: 'NHAP_TAY' as const, edited: false }]]);
    const items = computeLine([daily, ot, bonus, union, company], segments, { ...WORK, payBp: 255_000 }, existing, NO_RULES, CFG);
    expect(items.map((i) => [i.code, i.amount, i.source])).toEqual([
      ['LUONG', 10_200_000n, 'TINH'], // 400.000 × 25,5 công
      ['LAM_THEM', 75_000n, 'TINH'], // 50.000 × 90 phút ÷ 60
      ['THUONG', 1_000_000n, 'NHAP_TAY'],
      ['CONG_DOAN', 102_000n, 'TINH'],
      ['CTY', 204_000n, 'TINH'],
    ]);
    const kinds = new Map([['LUONG', 'THU_NHAP'], ['LAM_THEM', 'THU_NHAP'], ['THUONG', 'THU_NHAP'], ['CONG_DOAN', 'KHAU_TRU'], ['CTY', 'DONG_GOP_CONG_TY']] as const);
    expect(lineTotals(items, kinds, 2_000_000n)).toEqual({ grossIncome: 11_275_000n, totalDeduction: 2_102_000n, advanceDeduction: 2_000_000n, netPay: 9_173_000n, employerContribution: 204_000n });
  });

  it('kiểm tra trước khi trình: thực lĩnh âm, có công mà không có hợp đồng thì chặn; các mục khác chỉ cảnh báo', () => {
    const r = preSubmitChecks(
      [
        { employeeId: 'a', ma: 'NV1', hoTen: 'A', netPay: -1n, legalEmpty: [], noWork: false, outsideDays: [] },
        { employeeId: 'b', ma: 'NV2', hoTen: 'B', netPay: 10n, legalEmpty: ['BHXH'], noWork: true, outsideDays: ['2032-03-02'] },
      ],
      [{ employeeId: 'c', ma: 'NV3', hoTen: 'C', payBp: 50_000 }],
      [{ employeeId: 'b', ma: 'NV2', hoTen: 'B', amount: 5n }],
    );
    expect(r.chan.map((x) => x.loai).sort()).toEqual(['CONG_KHONG_HOP_DONG', 'THUC_LINH_AM']);
    expect(r.canhBao.map((x) => x.loai).sort()).toEqual(['CONG_NGOAI_HOP_DONG', 'KHONG_CO_CONG', 'TAM_UNG_CHUA_TRU', 'THEO_LUAT_TRONG']);
  });

  it('tạm ứng lương: gợi ý trừ vào tháng của ngày tạm ứng, tháng đó đã chốt thì sang tháng kế tiếp chưa chốt; cấu hình lương hỏng về mặc định', () => {
    expect(suggestDeductMonth(d('2032-03-20'), new Set())).toEqual(d('2032-03-01'));
    expect(suggestDeductMonth(d('2032-03-20'), new Set(['2032-03', '2032-04']))).toEqual(d('2032-05-01'));
    expect(luongConfigFrom({ congChuan: 'CO_DINH', congChuanCoDinhPhanVan: 0.5, soGioMotCong: 'x' })).toMatchObject({ congChuan: 'THEO_LICH', soGioMotCong: 8 });
    expect(luongConfigFrom({ congChuan: 'CO_DINH', congChuanCoDinhPhanVan: 260_000 })).toMatchObject({ congChuan: 'CO_DINH', congChuanCoDinhPhanVan: 260_000 });
  });
});

describe('M19-5: thành phần theo luật PL-59, PL-60 (kiểm thử M19 số 11)', () => {
  const bh = comp({ code: 'BHXH_NLD', kind: 'KHAU_TRU', method: 'THEO_QUY_TAC_PHAP_LY', seq: 5, legalRuleCode: PL59_RULE_CODE, legalPart: 'NGUOI_LAO_DONG' });
  const luong = comp({ code: 'LUONG', kind: 'THU_NHAP', method: 'THEO_CONG', seq: 1, contractItem: 'LUONG', insurable: true, taxable: true });
  const thue = comp({ code: 'THUE', kind: 'KHAU_TRU', method: 'THEO_QUY_TAC_PHAP_LY', seq: 9, legalRuleCode: PL60_RULE_CODE });
  const segments = [seg({ luong: 20_000_000n, cong: 270_000 })];
  const rule = (legalStatus: string, params: unknown): Map<string, LegalRuleInput | null> => new Map([[PL59_RULE_CODE, { code: PL59_RULE_CODE, version: 2, legalStatus, params }]]);

  it('quy tắc chưa PHAP_CHE_XAC_NHAN, tham số trống: không tự điền số tiền, nguồn NHAP_TAY, không có gợi ý', () => {
    const [, item] = computeLine([luong, bh], segments, WORK, new Map(), rule('CHUA_DOI_CHIEU', { tyLePhanVanTheoPhan: null, mucTranCanCuDong: null }), CFG);
    expect(item).toMatchObject({ amount: null, source: 'NHAP_TAY', suggestedAmount: null, ruleCode: PL59_RULE_CODE, ruleVersion: 2 });
    expect(item!.note).toMatch(/chưa có tham số/);
    const [, none] = computeLine([luong, bh], segments, WORK, new Map(), NO_RULES, CFG);
    expect(none).toMatchObject({ amount: null, source: 'NHAP_TAY', suggestedAmount: null });
  });

  it('có tham số (pháp chế nhập, trạng thái vẫn CHUA_DOI_CHIEU): hiện gợi ý, số tiền vẫn trống; mức trần áp vào căn cứ', () => {
    const [, item] = computeLine([luong, bh], segments, WORK, new Map(), rule('GPT_DE_XUAT', { tyLePhanVanTheoPhan: { NGUOI_LAO_DONG: 800 }, mucTranCanCuDong: '15000000' }), CFG);
    expect(item).toMatchObject({ amount: null, source: 'NHAP_TAY', suggestedAmount: 1_200_000n }); // 15.000.000 × 8%
    // Đã "lấy gợi ý" trước đó: giữ số và nguồn GOI_Y_CHUA_XAC_NHAN khi tính lại.
    const kept = computeLine([luong, bh], segments, WORK, new Map([['BHXH_NLD', { amount: 1_200_000n, source: 'GOI_Y_CHUA_XAC_NHAN' as const, edited: true }]]), rule('GPT_DE_XUAT', { tyLePhanVanTheoPhan: { NGUOI_LAO_DONG: 800 } }), CFG);
    expect(kept[1]).toMatchObject({ amount: 1_200_000n, source: 'GOI_Y_CHUA_XAC_NHAN', suggestedAmount: 1_600_000n });
    // Loại hợp đồng không thuộc diện (cờ của 368): gợi ý 0.
    const [, notInsured] = computeLine([luong, bh], [seg({ luong: 20_000_000n, cong: 270_000, tinhBaoHiem: false })], WORK, new Map(), rule('GPT_DE_XUAT', { tyLePhanVanTheoPhan: { NGUOI_LAO_DONG: 800 } }), CFG);
    expect(notInsured!.suggestedAmount).toBe(0n);
  });

  it('chỉ khi quy tắc PHAP_CHE_XAC_NHAN (dữ liệu kiểm thử) mới tính tự động, nguồn TINH', () => {
    const [, item] = computeLine([luong, bh], segments, WORK, new Map(), rule('PHAP_CHE_XAC_NHAN', { tyLePhanVanTheoPhan: { NGUOI_LAO_DONG: 800 } }), CFG);
    expect(item).toMatchObject({ amount: 1_600_000n, source: 'TINH', suggestedAmount: 1_600_000n });
  });

  it('PL-60: thuế lũy tiến từng phần trên thu nhập sau bảo hiểm và giảm trừ (tham số giả lập), làm tròn một lần; thiếu tham số thì không gợi ý', () => {
    const params = { giamTruBanThan: '10000000', giamTruMoiNguoiPhuThuoc: '4000000', bieuThue: [{ den: '5000000', tyLePhanVan: 500 }, { den: '10000000', tyLePhanVan: 1000 }, { den: null, tyLePhanVan: 2000 }] };
    // 30.000.000 − 1.600.000 − 10.000.000 − 1 × 4.000.000 = 14.400.000 → 5tr×5% + 5tr×10% + 4,4tr×20% = 1.630.000.
    expect(pl60Suggestion(params, 30_000_000n, 1_600_000n, 1, R)).toBe(1_630_000n);
    expect(pl60Suggestion(params, 9_000_000n, 0n, 0, R)).toBe(0n);
    expect(pl60Suggestion({ ...params, bieuThue: null }, 30_000_000n, 0n, 0, R)).toBeNull();
    const rules = new Map<string, LegalRuleInput | null>([[PL59_RULE_CODE, { code: PL59_RULE_CODE, version: 1, legalStatus: 'PHAP_CHE_XAC_NHAN', params: { tyLePhanVanTheoPhan: { NGUOI_LAO_DONG: 800 } } }], [PL60_RULE_CODE, { code: PL60_RULE_CODE, version: 1, legalStatus: 'CHUA_DOI_CHIEU', params }]]);
    const items = computeLine([luong, bh, thue], [seg({ luong: 30_000_000n, cong: 270_000 })], { ...WORK, dependents: 1 }, new Map(), rules, CFG);
    // Bảo hiểm đã xác nhận (tính 2.400.000) trừ trước khi tính thuế: 30tr − 2,4tr − 10tr − 4tr = 13,6tr → 1.470.000; thuế chưa xác nhận nên chỉ gợi ý.
    expect(items[1]).toMatchObject({ amount: 2_400_000n, source: 'TINH' });
    expect(items[2]).toMatchObject({ amount: null, source: 'NHAP_TAY', suggestedAmount: 1_470_000n });
  });

  it('quy tắc PL-59, PL-60 nạp sẵn: CHUA_DOI_CHIEU, tham số trống, không bao giờ CHAN; BANG_LUONG có trong bộ duyệt chung', () => {
    const codes = INITIAL_RULES.filter((r) => r.code.startsWith('PL-59') || r.code.startsWith('PL-60'));
    expect(codes.map((r) => r.code)).toEqual([PL59_RULE_CODE, PL60_RULE_CODE]);
    for (const r of codes) {
      expect(r.legalStatus).toBe('CHUA_DOI_CHIEU');
      expect(Object.values(r.params).every((v) => v === null)).toBe(true);
    }
    expect(DOC_TYPES).toContain('BANG_LUONG');
    expect(DEFAULT_TIERS.BANG_LUONG[0]!.cap.map((c) => c.vaiTro)).toEqual([['KE_TOAN_TRUONG'], ['BAN_GIAM_DOC']]);
  });
});

describe.skipIf(!hasDatabase)('M19-5: bảng lương (PostgreSQL)', () => {
  let t: TestApp;
  const MARK = uniq('m').replace(/-/g, '_').toUpperCase();
  let unitId = '';
  let maker: TestUser; // kế toán + kế toán trưởng: lập kỳ, có quyền chốt nhưng không chốt kỳ mình lập
  let makerSelf: TestUser; // kế toán, cũng là nhân viên E3
  let ktt: TestUser;
  let bgd: TestUser;
  let outsider: TestUser;
  const emp: Record<string, string> = {};
  let periodId = '';
  const code = (c: string) => `${c}_${MARK}`;
  const compIds: Record<string, string> = {};

  function workDays(from: number, to: number) {
    const out: { ngay: string; kyHieu: string; cong: number; nguon: string }[] = [];
    for (let i = from; i <= to; i += 1) if (![7, 14, 21, 28].includes(i)) out.push({ ngay: `2032-03-${String(i).padStart(2, '0')}`, kyHieu: 'DI_LAM', cong: 10_000, nguon: 'NHAP_TAY' });
    return out;
  }

  async function employee(name: string, userId: string | null = null) {
    return (await t.prisma.employee.create({ data: { code: uniq(`NV${MARK}`), fullName: `Nhân viên giả lập ${name}`, orgUnitId: unitId, status: 'CHINH_THUC', joinDate: d('2030-01-01'), userId } })).id;
  }

  async function contract(employeeId: string, salary: bigint, allowances: object[] = []) {
    return t.prisma.laborContract.create({ data: { employeeId, number: uniq('HD'), contractType: 'KHONG_XAC_DINH_THOI_HAN', effectiveFrom: d('2032-01-01'), salaryAmount: salary, allowances, status: 'HIEU_LUC' } });
  }

  async function component(body: object) {
    const res = await api(t.app, ktt).post('/thanh-phan-luong', body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  }

  const line = (detail: { dong: { nhanVienId: string }[] }, e: string) => detail.dong.find((l) => l.nhanVienId === e) as unknown as { id: string; thucLinh: string; tongThuNhap: string; khoan: { thanhPhanId: string; soTien: string | null; nguon: string; goiY: string | null }[]; hopDong: unknown[] };
  const item = (l: ReturnType<typeof line>, c: string) => l.khoan.find((k) => k.thanhPhanId === compIds[c])!;

  beforeAll(async () => {
    t = await createTestApp();
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-5', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    maker = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }, { role: 'KE_TOAN_TRUONG', projectId: null }]);
    makerSelf = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    ktt = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    bgd = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    // Vai trò theo dự án (không gán toàn công ty để không thành người duyệt của bài kiểm thử khác chạy song song).
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: await createProject(t.prisma, 'Dự án giả lập M19-5') }]);
    emp.E1 = await employee('E1');
    emp.E2 = await employee('E2');
    emp.E3 = await employee('E3', makerSelf.id);
    emp.E4 = await employee('E4');
    const c1 = await contract(emp.E1, 10_000_000n, [{ thanhPhan: 'Ăn trưa', soTien: '600000' }]);
    await t.prisma.laborContractAmendment.create({ data: { contractId: c1.id, number: 'PL-1', effectiveFrom: d('2032-03-16'), changes: { luong: '12000000' }, status: 'HIEU_LUC' } });
    await contract(emp.E2, 9_000_000n);
    await contract(emp.E3, 8_000_000n);
    // Bảng công tháng 3/2032 của đơn vị đã chốt (dữ liệu chụp giả lập): công chuẩn 27.
    const att = await t.prisma.attendancePeriod.create({ data: { month: d('2032-03-01'), scopeKey: `DV:${unitId}`, orgUnitId: unitId, status: 'DA_CHOT', round: 1, closedAt: new Date() } });
    const summary = (employeeId: string, days: ReturnType<typeof workDays>) => t.prisma.attendanceSummary.create({ data: { periodId: att.id, round: 1, employeeId, actualBp: days.length * 10_000, paidLeave: {}, unpaidBp: 0, overtimeRegularMin: 0, overtimeRestDayMin: 0, overtimeHolidayMin: 0, standardBp: 270_000, days } });
    await summary(emp.E1, workDays(1, 31));
    await summary(emp.E2, workDays(1, 23)); // 20 công
    await summary(emp.E3, workDays(1, 31));
    await summary(emp.E4, workDays(1, 5)); // có công, chưa có hợp đồng
    // PL-59: pháp chế nhập tham số (giả lập) nhưng chưa xác nhận — phiên bản mới chỉ áp từ 2032.
    const last = await t.prisma.legalRule.findFirstOrThrow({ where: { code: PL59_RULE_CODE }, orderBy: { version: 'desc' } });
    await t.prisma.legalRule.create({ data: { code: PL59_RULE_CODE, version: last.version + 1, description: last.description, basisDocument: last.basisDocument, effectiveFrom: d('2032-01-01'), fundingSources: [], params: { tyLePhanVanTheoPhan: { NGUOI_LAO_DONG: 800 }, mucTranCanCuDong: null }, action: 'CANH_BAO', legalStatus: 'CHUA_DOI_CHIEU', note: 'Kiểm thử M19-5 — tham số giả lập.' } });
    compIds.LUONG = await component({ ma: code('LUONG'), ten: 'Lương theo công', loai: 'THU_NHAP', cachTinh: 'THEO_CONG', khoanHopDong: 'LUONG', chiuThue: true, tinhBaoHiem: true, thuTu: 10 });
    compIds.AN = await component({ ma: code('AN'), ten: 'Phụ cấp ăn trưa', loai: 'THU_NHAP', cachTinh: 'CO_DINH_THEO_HD', khoanHopDong: 'PHU_CAP:Ăn trưa', thuTu: 20 });
    compIds.THUONG = await component({ ma: code('THUONG'), ten: 'Thưởng', loai: 'THU_NHAP', cachTinh: 'NHAP_TAY', thuTu: 30 });
    compIds.BH = await component({ ma: code('BH'), ten: 'Bảo hiểm người lao động', loai: 'KHAU_TRU', cachTinh: 'THEO_QUY_TAC_PHAP_LY', maQuyTac: PL59_RULE_CODE, phanQuyTac: 'NGUOI_LAO_DONG', thuTu: 40 });
    compIds.CTY = await component({ ma: code('CTY'), ten: 'Công ty đóng (nội bộ)', loai: 'DONG_GOP_CONG_TY', cachTinh: 'CONG_THUC_NOI_BO', bieuThuc: `${code('LUONG')} * 2 / 100`, thuTu: 50 });
  });

  afterAll(async () => {
    await t.prisma.payComponent.updateMany({ where: { code: { endsWith: MARK } }, data: { active: false } });
    await t?.app.close();
  });

  it('cấu hình thành phần: chỉ kế toán trưởng sửa; biểu thức có hàm lạ hoặc tham chiếu thành phần tính sau bị từ chối', async () => {
    expect((await api(t.app, makerSelf).post('/thanh-phan-luong', { ma: code('X'), ten: 'X', loai: 'THU_NHAP', cachTinh: 'NHAP_TAY', thuTu: 1 })).status).toBe(403);
    const evil = await api(t.app, ktt).post('/thanh-phan-luong', { ma: code('X'), ten: 'X', loai: 'KHAU_TRU', cachTinh: 'CONG_THUC_NOI_BO', bieuThuc: 'process.exit(1)', thuTu: 60 });
    expect(evil.status).toBe(400);
    const later = await api(t.app, ktt).post('/thanh-phan-luong', { ma: code('X'), ten: 'X', loai: 'KHAU_TRU', cachTinh: 'CONG_THUC_NOI_BO', bieuThuc: `${code('CTY')} + 1`, thuTu: 45 });
    expect(later.status).toBe(400);
    const tryIt = await api(t.app, ktt).post('/thanh-phan-luong/thu-bieu-thuc', { bieuThuc: `MAX(${code('LUONG')}, 0)`, thuTu: 15 });
    expect(tryIt.body).toMatchObject({ hopLe: true, loi: null });
    // Dời LUONG ra sau CTY (đang dùng LUONG trong biểu thức) bị chặn.
    const move = await api(t.app, ktt).put(`/thanh-phan-luong/${compIds.LUONG}`, { ma: code('LUONG'), ten: 'Lương theo công', loai: 'THU_NHAP', cachTinh: 'THEO_CONG', khoanHopDong: 'LUONG', thuTu: 60 });
    expect(move.status).toBe(400);
  });

  it('bảng công chưa chốt thì không lập được kỳ; người không có quyền lương không xem được', async () => {
    const otherUnit = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-5 (2)', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    await t.prisma.attendancePeriod.create({ data: { month: d('2032-03-01'), scopeKey: `DV:${otherUnit}`, orgUnitId: otherUnit, status: 'MO' } });
    const res = await api(t.app, maker).post('/bang-luong', { thang: '2032-03', donViId: otherUnit });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/chưa chốt/);
    expect((await api(t.app, outsider).get('/bang-luong')).status).toBe(403);
  });

  it('kiểm thử M19 số 10, 11: lập kỳ — tính theo công, chia hợp đồng đổi giữa tháng, theo luật chỉ gợi ý; có công không hợp đồng thì chặn trình', async () => {
    const res = await api(t.app, maker).post('/bang-luong', { thang: '2032-03', donViId: unitId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    periodId = res.body.id;
    expect(res.body).toMatchObject({ trangThai: 'NHAP', congChuan: 27 });
    expect(res.body.thongBaoPhapLy).toMatch(/chưa được pháp chế xác nhận/);
    expect(res.body.dong.map((l: { nhanVienId: string }) => l.nhanVienId).sort()).toEqual([emp.E1, emp.E2, emp.E3].sort());
    const e1 = line(res.body, emp.E1);
    expect(e1.hopDong).toHaveLength(2);
    expect(item(e1, 'LUONG')).toMatchObject({ soTien: '11037037', nguon: 'TINH' });
    expect(item(e1, 'AN')).toMatchObject({ soTien: '600000' });
    expect(item(e1, 'THUONG')).toMatchObject({ soTien: null, nguon: 'NHAP_TAY' });
    expect(item(e1, 'BH')).toMatchObject({ soTien: null, nguon: 'NHAP_TAY', goiY: '882963' }); // 11.037.037 × 8%
    expect(item(e1, 'CTY')).toMatchObject({ soTien: '220741' });
    expect(e1.thucLinh).toBe('11637037');
    expect(item(line(res.body, emp.E2), 'LUONG').soTien).toBe('6666667');

    const check = await api(t.app, maker).get(`/bang-luong/${periodId}/kiem-tra`);
    expect(check.body.chan).toEqual([expect.objectContaining({ loai: 'CONG_KHONG_HOP_DONG', nhanVienId: emp.E4 })]);
    expect(check.body.canhBao.some((c: { loai: string }) => c.loai === 'THEO_LUAT_TRONG')).toBe(true);
    const blocked = await api(t.app, maker).post(`/bang-luong/${periodId}/trinh`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.chan[0].loai).toBe('CONG_KHONG_HOP_DONG');
    await contract(emp.E4, 7_000_000n);
    const again = await api(t.app, maker).post(`/bang-luong/${periodId}/tinh-lai`);
    expect(again.body.dong).toHaveLength(4);
  });

  it('kiểm thử M19 số 11, 12: lấy gợi ý ghi nguồn GOI_Y_CHUA_XAC_NHAN; ghi đè khoản tính tự động phải có lý do; người được tính lương không sửa dòng của mình', async () => {
    const detail = (await api(t.app, maker).get(`/bang-luong/${periodId}`)).body;
    const e1 = line(detail, emp.E1);
    const url = (c: string) => `/bang-luong/${periodId}/dong/${e1.id}/khoan/${compIds[c]}`;
    const got = await api(t.app, maker).put(url('BH'), { layGoiY: true });
    expect(item(line(got.body, emp.E1), 'BH')).toMatchObject({ soTien: '882963', nguon: 'GOI_Y_CHUA_XAC_NHAN' });
    expect((await api(t.app, maker).put(url('LUONG'), { soTien: '1' })).status).toBe(400);
    const bonus = await api(t.app, maker).put(url('THUONG'), { soTien: '500000' });
    expect(line(bonus.body, emp.E1)).toMatchObject({ tongThuNhap: '12137037', thucLinh: '11254074' });
    const recalc = await api(t.app, maker).post(`/bang-luong/${periodId}/tinh-lai`);
    expect(item(line(recalc.body, emp.E1), 'BH')).toMatchObject({ soTien: '882963', nguon: 'GOI_Y_CHUA_XAC_NHAN' });
    expect(item(line(recalc.body, emp.E1), 'THUONG').soTien).toBe('500000');
    const own = line(detail, emp.E3);
    const self = await api(t.app, makerSelf).put(`/bang-luong/${periodId}/dong/${own.id}/khoan/${compIds.THUONG}`, { soTien: '9000000' });
    expect(self.status).toBe(403);
    expect(self.body.message).toMatch(/chính mình/);
  });

  it('tạm ứng lương: duyệt qua M14 DE_NGHI_CHI (người lập không duyệt); chưa trừ thì cảnh báo; trừ vượt thực lĩnh thì chặn trình', async () => {
    expect((await api(t.app, makerSelf).post('/tam-ung-luong', { nhanVienId: emp.E3, ngay: '2032-03-05', soTien: '1000000', lyDo: 'Tự lập' })).status).toBe(403);
    const adv = await api(t.app, maker).post('/tam-ung-luong', { nhanVienId: emp.E2, ngay: '2032-03-05', soTien: '20000000', lyDo: 'Tạm ứng giả lập' });
    expect(adv.status).toBe(201);
    expect(adv.body.truVaoThang).toBe('2032-03');
    expect((await api(t.app, maker).post(`/tam-ung-luong/${adv.body.id}/trinh`)).status).toBe(201);
    expect((await api(t.app, maker).post(`/tam-ung-luong/${adv.body.id}/duyet`)).status).toBe(403);
    const ok = await api(t.app, ktt).post(`/tam-ung-luong/${adv.body.id}/duyet`);
    expect(ok.body.trangThai).toBe('DA_DUYET');
    const pending = await api(t.app, maker).get(`/bang-luong/${periodId}/kiem-tra`);
    expect(pending.body.canhBao.some((c: { loai: string }) => c.loai === 'TAM_UNG_CHUA_TRU')).toBe(true);
    const recalc = await api(t.app, maker).post(`/bang-luong/${periodId}/tinh-lai`);
    expect(line(recalc.body, emp.E2).thucLinh).toBe('-13333333');
    const blocked = await api(t.app, maker).get(`/bang-luong/${periodId}/kiem-tra`);
    expect(blocked.body.chan.map((c: { loai: string }) => c.loai)).toEqual(['THUC_LINH_AM']);
    // Sửa số tạm ứng: hủy cái cũ, lập lại 1.000.000 đồng.
    expect((await api(t.app, maker).post(`/tam-ung-luong/${adv.body.id}/huy`, { lyDo: 'Nhập nhầm số' })).body.trangThai).toBe('HUY');
    const adv2 = await api(t.app, maker).post('/tam-ung-luong', { nhanVienId: emp.E2, ngay: '2032-03-06', soTien: '1000000', lyDo: 'Tạm ứng giả lập' });
    await api(t.app, maker).post(`/tam-ung-luong/${adv2.body.id}/trinh`);
    await api(t.app, ktt).post(`/tam-ung-luong/${adv2.body.id}/duyet`);
    const fixed = await api(t.app, maker).post(`/bang-luong/${periodId}/tinh-lai`);
    expect(line(fixed.body, emp.E2).thucLinh).toBe('5666667');
    expect((await api(t.app, maker).get(`/bang-luong/${periodId}/kiem-tra`)).body.chan).toEqual([]);
  });

  it('kiểm thử M19 số 12: trình, duyệt hai cấp (người lập không duyệt), người lập không chốt; chốt rồi không sửa; hủy chốt cần lý do, chỉ khi chưa chi và kỳ quản trị mở', async () => {
    const submitted = await api(t.app, maker).post(`/bang-luong/${periodId}/trinh`);
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(201);
    expect(submitted.body.trangThai).toBe('CHO_DUYET');
    expect((await api(t.app, maker).post(`/bang-luong/${periodId}/duyet`)).status).toBe(403);
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/duyet`)).body.trangThai).toBe('CHO_DUYET');
    expect((await api(t.app, bgd).post(`/bang-luong/${periodId}/duyet`)).body.trangThai).toBe('DA_DUYET');
    const selfClose = await api(t.app, maker).post(`/bang-luong/${periodId}/chot`);
    expect(selfClose.status).toBe(403);
    expect(selfClose.body.message).toMatch(/Người lập/);
    const closed = await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`);
    expect(closed.body).toMatchObject({ trangThai: 'DA_CHOT', lanChot: 1 });
    expect(await t.prisma.salaryAdvance.count({ where: { deductedPeriodId: periodId, status: 'DA_TRU' } })).toBe(1);
    const e1 = line(closed.body, emp.E1);
    expect((await api(t.app, maker).put(`/bang-luong/${periodId}/dong/${e1.id}/khoan/${compIds.THUONG}`, { soTien: '1' })).status).toBe(409);
    expect((await api(t.app, maker).post(`/bang-luong/${periodId}/tinh-lai`)).status).toBe(409);
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, {})).status).toBe(400);
    await t.prisma.payrollPeriod.update({ where: { id: periodId }, data: { status: 'DA_CHI' } });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Sai thưởng' })).status).toBe(409);
    await t.prisma.payrollPeriod.update({ where: { id: periodId }, data: { status: 'DA_CHOT' } });
    const lock = await t.prisma.managementPeriod.create({ data: { month: d('2032-03-01'), status: 'KHOA', lockedAt: new Date() } });
    const locked = await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Sai thưởng' });
    expect(locked.status).toBe(409);
    expect(locked.body.message).toMatch(/đã khóa/);
    await t.prisma.managementPeriod.delete({ where: { id: lock.id } });
    const reopened = await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Sai thưởng' });
    expect(reopened.body).toMatchObject({ trangThai: 'NHAP', lyDoHuyChot: 'Sai thưởng' });
    expect(await t.prisma.salaryAdvance.count({ where: { deductedPeriodId: periodId } })).toBe(0);
    // Không có quy tắc pháp lý nào của bảng lương ở CHAN.
    expect(await t.prisma.legalRule.count({ where: { code: { in: [PL59_RULE_CODE, PL60_RULE_CODE] }, action: 'CHAN' } })).toBe(0);
  });

  it('kỳ quản trị đã khóa thì không chốt được; chốt lại sau khi trình, duyệt lần hai', async () => {
    await api(t.app, maker).post(`/bang-luong/${periodId}/trinh`);
    await api(t.app, ktt).post(`/bang-luong/${periodId}/duyet`);
    await api(t.app, bgd).post(`/bang-luong/${periodId}/duyet`);
    const lock = await t.prisma.managementPeriod.create({ data: { month: d('2032-03-01'), status: 'KHOA', lockedAt: new Date() } });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`)).status).toBe(409);
    await t.prisma.managementPeriod.delete({ where: { id: lock.id } });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`)).body).toMatchObject({ trangThai: 'DA_CHOT', lanChot: 2 });
  });
});

// M19-5 (docs/52 mục 3.5, 4.6, 4.10, 5; PL-59, PL-60 — CHUA-DOI-CHIEU): bảng lương — thành phần lương, cấu hình `luong`, kỳ lương lập
// từ bảng công đã chốt, tính theo công (module tiền), thành phần theo luật chỉ gợi ý khi chưa PHAP_CHE_XAC_NHAN, kiểm tra trước khi
// trình, duyệt qua M14 loại BANG_LUONG, chốt, hủy chốt.
// Quyết định khi đặc tả để ngỏ (ghi lại theo docs/02):
// - Phạm vi kỳ: "CT" (toàn công ty) hoặc "DV:<id>" (nhân viên có orgUnitId là đơn vị đó, không gồm đơn vị con). Mỗi nhân viên lấy dòng công
//   của bảng công tháng ĐÃ CHỐT (đơn vị hoặc ban chỉ huy dự án) chốt muộn nhất có người đó. Kỳ DV cần bảng công của chính đơn vị đã chốt;
//   kỳ CT cần mọi bảng công của tháng đã chốt.
// - Công chuẩn: cấu hình `luong.congChuan` (THEO_LICH lấy công chuẩn của bảng công — ngày làm việc theo lịch; CO_DINH lấy số 368 nhập).
// - Thành phần lương sửa ở cấu hình (kế toán trưởng — quyền LUONG_CHOT); kỳ lương dùng thành phần đang dùng lúc lập, tính lại.
// - Sửa tay một mục: giữ khi tính lại. Ghi đè mục tính tự động phải có lý do. Người được tính lương không sửa dòng của mình (chặn).
// - Tách nhiệm vụ: người lập không duyệt (bộ duyệt M14 loại trừ người lập, người trình), không chốt (chặn ở đây).
// - Chốt: chuyển tạm ứng lương đã trừ sang DA_TRU; M19-6: lập phân bổ chi phí theo điều động và ghi sổ chi phí M12 nguồn BANG_LUONG
//   (payroll-cost.ts). Chứng từ xuất kế toán BANG_LUONG và báo cáo chênh lệch với chi phí nhân công nội bộ là việc M19-6b.
// - M19-6: phiếu lương (cả kỳ cho LUONG_XEM; của chính mình sau khi chốt), danh sách chuyển khoản (chỉ LUONG_CHOT, xuất nhạy cảm
//   HO_SO_NHAN_SU — bố cục riêng của phần mềm, không phải mẫu ngân hàng nào), ghi nhận đã chi (DA_CHOT → DA_CHI, không nối ngân hàng).
// - M20-6c (docs/53 mục 4.6): thành phần cách tính KPI nhận giá trị bằng "lấy gợi ý thưởng từ KPI" (payroll-kpi.ts); bảng thưởng KPI trống
//   thì không có nút (cờ coGoiYThuongKpi) và API từ chối. Sửa khoản KPI bắt buộc lý do; bỏ sửa trả về giá trị gợi ý đã lấy.
// - Hủy chốt: kế toán trưởng, có lý do, khi kỳ chưa chi (DA_CHI) và kỳ quản trị (M15-3) của tháng chưa khóa; kỳ về NHAP để sửa, trình lại.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen, lockedPeriodProblem, monthText, parseMonth } from '../accounting/management-period.js';
import { decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import type { PayComponent, Prisma } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import type { RoundingMode } from '../money/money.js';
import { FULL_BP, monthEnd, type SummaryDay } from '../personnel/attendance-calc.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  assignUnits,
  componentProblem,
  computeLine,
  contractSegments,
  HOUR_KINDS,
  LEGAL_BANNER,
  lineTotals,
  PAYROLL_LEGAL_RULES,
  payableDays,
  preSubmitChecks,
  type ComponentDef,
  type ComponentKind,
  type ContractSegment,
  type ExistingItem,
  type LegalRuleInput,
  type WorkInput,
} from './payroll-calc.js';
import { LUONG_SETTING_KEY, luongConfig, luongConfigFrom, type LuongConfig } from './payroll-config.js';
import { buildCostSplits, syncPayrollCost } from './payroll-cost.js';
import { kpiBonusAmount } from './payroll-kpi.js';
import { gradeOf, gradeTableAt, kpiCaNhanConfig } from '../kpi/kpi-personal.js';
import { gapRows, laborGapParts } from './payroll-labor-gap.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const zMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Tháng phải có dạng YYYY-MM.');

const ComponentInput = z.object({
  ma: z.string().trim().min(1).max(40),
  ten: z.string().trim().min(1, 'Cần tên thành phần.').max(200),
  loai: z.enum(['THU_NHAP', 'KHAU_TRU', 'DONG_GOP_CONG_TY']),
  cachTinh: z.enum(['CO_DINH_THEO_HD', 'THEO_CONG', 'THEO_GIO', 'NHAP_TAY', 'NHAP_TEP', 'CONG_THUC_NOI_BO', 'THEO_QUY_TAC_PHAP_LY', 'KPI']),
  khoanHopDong: zText(120),
  soTien: zMoney.nullable().optional(),
  loaiGio: z.enum(HOUR_KINDS as unknown as [string, ...string[]]).nullable().optional(),
  bieuThuc: zText(500),
  maQuyTac: zText(60),
  phanQuyTac: zText(60),
  chiuThue: z.boolean().optional(),
  tinhBaoHiem: z.boolean().optional(),
  thuTu: z.number().int().min(0).max(100_000),
  lamTron: z.enum(['HALF_UP', 'DOWN', 'UP']).optional(),
  donViLamTron: zMoney.optional(),
  dangDung: z.boolean().optional(),
  ghiChu: zText(1000),
});

const ConfigInput = z.object({
  congChuan: z.enum(['THEO_LICH', 'CO_DINH']).optional(),
  congChuanCoDinhPhanVan: z.number().int().min(10_000).max(310_000).nullable().optional(),
  ngayChotCong: z.number().int().min(1).max(31).optional(),
  soGioMotCong: z.number().int().min(1).max(24).optional(),
  thanhPhanMacDinh: z.array(z.string().max(40)).max(100).optional(),
  mauPhieuLuong: z.string().max(200).nullable().optional(),
  ghiChiPhi: z.enum(['CHI_GIAN_TIEP', 'KHONG_GHI']).optional(),
});

// M19-10 (docs/52 mục 6.5): xem trước thành phần lương trên một nhân viên mẫu (số nhập tay, không đọc dữ liệu người thật).
const PreviewInput = z.object({
  thanhPhan: ComponentInput.extend({ id: zUuid.nullable().optional() }),
  mau: z.object({
    luong: zMoney,
    phuCap: z.array(z.object({ thanhPhan: z.string().trim().min(1).max(120), soTien: zMoney })).max(20).optional(),
    congPhanVan: z.number().int().min(0).max(310_000),
    congChuanPhanVan: z.number().int().min(10_000).max(310_000),
    phutLamThem: z.object({ THUONG: z.number().int().min(0).max(100_000), NGAY_NGHI: z.number().int().min(0).max(100_000), NGAY_LE: z.number().int().min(0).max(100_000) }).optional(),
    nguoiPhuThuoc: z.number().int().min(0).max(20).optional(),
    thang: zMonth.optional(),
  }),
});

const CreateInput = z.object({ thang: zMonth, donViId: zUuid.nullable().optional(), ghiChu: zText(1000) });
const ItemInput = z.object({
  soTien: zMoney.nullable().optional(),
  layGoiY: z.boolean().optional(),
  boSua: z.boolean().optional(),
  lyDo: zText(500),
});
const KpiBonusInput = z.object({ thanhPhanId: zUuid.nullable().optional() });
const DecideInput = z.object({ yKien: zText(1000), thayCho: zUuid.nullable().optional() });
const PaidInput = z.object({ ngay: zDate, chungTu: z.string().trim().min(1, 'Cần số chứng từ chi.').max(120) });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });
const GapQuery = z.object({ tuThang: zMonth, denThang: zMonth.optional(), duAnId: zUuid.optional() }).strict();
const ListQuery = z.object({ thang: zMonth.optional(), trangThai: z.enum(['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_CHOT', 'DA_CHI']).optional() });

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const money = (v: bigint | null | undefined) => (v === null || v === undefined ? null : v.toString());

type ComponentRow = PayComponent;

export function componentDef(r: ComponentRow): ComponentDef {
  return {
    id: r.id, code: r.code, name: r.name, kind: r.kind, method: r.method, contractItem: r.contractItem, amount: r.amount, hourKind: r.hourKind, expression: r.expression,
    legalRuleCode: r.legalRuleCode, legalPart: r.legalPart, taxable: r.taxable, insurable: r.insurable, seq: r.seq, rounding: { mode: r.roundingMode as RoundingMode, unit: r.roundingUnit },
  };
}

/** Đoạn hợp đồng lưu trong PayrollLine.contracts (tiền là chuỗi số nguyên đồng). */
function segmentsJson(segments: readonly ContractSegment[]) {
  return segments.map((s) => ({ ...s, luong: s.luong.toString(), luongDongBaoHiem: money(s.luongDongBaoHiem), phuCap: s.phuCap.map((p) => ({ thanhPhan: p.thanhPhan, soTien: p.soTien.toString() })) }));
}

export function segmentsFromJson(value: unknown): ContractSegment[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw) => {
    const s = raw as Record<string, unknown>;
    return {
      hopDongId: String(s.hopDongId), so: String(s.so), tu: String(s.tu), den: String(s.den), luong: BigInt(String(s.luong ?? '0')), donViLuong: (s.donViLuong as ContractSegment['donViLuong']) ?? 'THANG',
      phuCap: Array.isArray(s.phuCap) ? (s.phuCap as { thanhPhan: string; soTien: string }[]).map((p) => ({ thanhPhan: p.thanhPhan, soTien: BigInt(p.soTien) })) : [],
      luongDongBaoHiem: s.luongDongBaoHiem === null || s.luongDongBaoHiem === undefined ? null : BigInt(String(s.luongDongBaoHiem)), tinhBaoHiem: Boolean(s.tinhBaoHiem),
      phuLucDaAp: Array.isArray(s.phuLucDaAp) ? (s.phuLucDaAp as string[]) : [], cong: Number(s.cong ?? 0),
    };
  });
}

interface WorkSnapshot {
  bangCongId: string | null;
  lan: number | null;
  congThucTe: number;
  nghiCoLuong: Record<string, number>;
  congKhongLuong: number;
  congTinhLuong: number;
  congNgoaiHopDong: number;
  ngayNgoaiHopDong: string[];
  phutLamThem: { THUONG: number; NGAY_NGHI: number; NGAY_LE: number };
  nguoiPhuThuoc: number;
  tamUng: { id: string; soTien: string }[];
}

@Controller()
export class PayrollController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình, thành phần lương

  @Get('cau-hinh/luong')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireViewer(me);
    return luongConfig(this.prisma);
  }

  @Put('cau-hinh/luong')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (me.external || !(can(me, 'NHAN_SU_CAU_HINH', null) || can(me, 'LUONG_CHOT', null))) throw new ForbiddenException('Chỉ người cấu hình nhân sự hoặc kế toán trưởng (toàn công ty) đổi được cấu hình lương.');
    const input = parseInput(ConfigInput, body);
    const before = await luongConfig(this.prisma);
    const value = luongConfigFrom({ ...before, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) });
    if (input.congChuan === 'CO_DINH' && value.congChuan !== 'CO_DINH') throw new BadRequestException('Công chuẩn cố định cần số công (phần vạn) từ 10.000 đến 310.000.');
    const stored = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
    await this.prisma.appSetting.upsert({ where: { key: LUONG_SETTING_KEY }, create: { key: LUONG_SETTING_KEY, value: stored }, update: { value: stored } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: LUONG_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    return value;
  }

  @Get('thanh-phan-luong')
  async components(@CurrentUser() me: UserContext) {
    this.requireViewer(me);
    const rows = await this.prisma.payComponent.findMany({ orderBy: [{ seq: 'asc' }, { code: 'asc' }] });
    return rows.map((r) => this.componentView(r));
  }

  @Post('thanh-phan-luong')
  async createComponent(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireComponentEditor(me);
    const input = parseInput(ComponentInput, body);
    const data = await this.componentData(input, null);
    if (await this.prisma.payComponent.findUnique({ where: { code: data.code } })) throw new ConflictException(`Mã thành phần ${data.code} đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payComponent.create({ data: { ...data, createdById: me.userId, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'PayComponent', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { ma: created.code, cachTinh: created.method } });
      return created;
    });
    return this.componentView(row);
  }

  @Put('thanh-phan-luong/:id')
  async updateComponent(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireComponentEditor(me);
    const current = await this.prisma.payComponent.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!current) throw new NotFoundException('Không tìm thấy thành phần lương.');
    const input = parseInput(ComponentInput, body);
    const data = await this.componentData(input, current.id);
    if (data.code !== current.code) throw new ConflictException('Không đổi được mã thành phần (biểu thức và dòng lương đã tham chiếu). Hãy ngừng dùng và lập thành phần mới.');
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payComponent.update({ where: { id: current.id }, data: { ...data, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'PayComponent', entityId: current.id, action: 'SUA', projectId: null, userId: me.userId, before: { cachTinh: current.method, thuTu: current.seq, dangDung: current.active }, after: { cachTinh: updated.method, thuTu: updated.seq, dangDung: updated.active } });
      return updated;
    });
    return this.componentView(row);
  }

  /** Thử biểu thức với các mã thành phần có thứ tự nhỏ hơn (xem trước ở màn hình cấu hình). */
  @Post('thanh-phan-luong/thu-bieu-thuc')
  async tryExpression(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireViewer(me);
    const input = parseInput(z.object({ bieuThuc: z.string().max(500), thuTu: z.number().int() }), body);
    const earlier = (await this.prisma.payComponent.findMany({ where: { seq: { lt: input.thuTu } }, select: { code: true } })).map((c) => c.code);
    const problem = componentProblem({ code: 'THU', name: 'Thử', kind: 'THU_NHAP', method: 'CONG_THUC_NOI_BO', contractItem: null, amount: null, hourKind: null, expression: input.bieuThuc, legalRuleCode: null, legalPart: null, taxable: false, insurable: false, seq: input.thuTu, rounding: { mode: 'HALF_UP', unit: 1n } }, earlier);
    return { hopLe: problem === null, loi: problem, maDuocDung: earlier };
  }

  /**
   * M19-10 (docs/52 mục 6.5 "Thành phần lương … xem trước trên một nhân viên mẫu"): tính thử bộ thành phần đang dùng cộng bản nháp đang
   * soạn (thay bản cũ nếu sửa) trên một nhân viên mẫu do người dùng nhập (lương, phụ cấp, công). Không lưu gì, không đọc dữ liệu người thật.
   * Thành phần theo luật chưa PHAP_CHE_XAC_NHAN chỉ có gợi ý, như khi tính kỳ lương thật (PL-59, PL-60 — CHUA-DOI-CHIEU).
   */
  @Post('thanh-phan-luong/xem-truoc')
  async preview(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireViewer(me);
    const input = parseInput(PreviewInput, body);
    const draft = await this.componentData(input.thanhPhan, input.thanhPhan.id ?? null);
    const others = await this.prisma.payComponent.findMany({ where: { active: true, ...(input.thanhPhan.id ? { id: { not: input.thanhPhan.id } } : {}) } });
    const draftId = input.thanhPhan.id ?? '00000000-0000-4000-8000-000000000000';
    const defs = [...others.map(componentDef), ...(draft.active ? [{ id: draftId, code: draft.code, name: draft.name, kind: draft.kind as ComponentKind, method: draft.method, contractItem: draft.contractItem, amount: draft.amount, hourKind: draft.hourKind, expression: draft.expression, legalRuleCode: draft.legalRuleCode, legalPart: draft.legalPart, taxable: draft.taxable, insurable: draft.insurable, seq: draft.seq, rounding: { mode: draft.roundingMode as RoundingMode, unit: draft.roundingUnit } } as ComponentDef] : [])];
    const clash = others.find((o) => o.code === draft.code);
    if (clash) throw new ConflictException(`Mã thành phần ${draft.code} đã có.`);
    const month = parseMonth(input.mau.thang ?? new Date().toISOString().slice(0, 7))!;
    const end = monthEnd(month);
    const segment: ContractSegment = {
      hopDongId: 'MAU', so: 'Nhân viên mẫu', tu: day(month)!, den: day(end)!, luong: input.mau.luong, donViLuong: 'THANG',
      phuCap: (input.mau.phuCap ?? []).map((p) => ({ thanhPhan: p.thanhPhan, soTien: p.soTien })), luongDongBaoHiem: null, tinhBaoHiem: true, phuLucDaAp: [], cong: input.mau.congPhanVan,
    };
    const work: WorkInput = { payBp: input.mau.congPhanVan, standardBp: input.mau.congChuanPhanVan, overtime: input.mau.phutLamThem ?? { THUONG: 0, NGAY_NGHI: 0, NGAY_LE: 0 }, dependents: input.mau.nguoiPhuThuoc ?? 0 };
    const [cfg, rules] = await Promise.all([luongConfig(this.prisma), this.legalRules(end)]);
    const items = computeLine(defs, [segment], work, new Map(), rules, cfg);
    const kinds = new Map<string, ComponentKind>(defs.map((d) => [d.id, d.kind]));
    const totals = lineTotals(items, kinds, 0n);
    const byId = new Map(defs.map((d) => [d.id, d]));
    return {
      khoan: items.map((i) => ({ ma: i.code, ten: byId.get(i.componentId)?.name ?? i.code, loai: kinds.get(i.componentId), laBanNhap: i.componentId === draftId, soTien: money(i.amount), nguon: i.source, goiY: money(i.suggestedAmount), ghiChu: i.note })),
      tongThuNhap: totals.grossIncome.toString(), tongKhauTru: totals.totalDeduction.toString(), thucLinh: totals.netPay.toString(), congTyDong: totals.employerContribution.toString(),
      thongBaoPhapLy: defs.some((d) => d.method === 'THEO_QUY_TAC_PHAP_LY' && rules.get(d.legalRuleCode ?? '')?.legalStatus !== 'PHAP_CHE_XAC_NHAN') ? LEGAL_BANNER : null,
    };
  }

  // ---------------------------------------------------------------- Kỳ lương

  @Get('bang-luong')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.requireViewer(me);
    const q = parseInput(ListQuery, query);
    const rows = await this.prisma.payrollPeriod.findMany({
      where: { ...(q.thang ? { month: parseMonth(q.thang)! } : {}), ...(q.trangThai ? { status: q.trangThai } : {}) },
      include: { lines: { select: { netPay: true, grossIncome: true, employerContribution: true } } },
      orderBy: [{ month: 'desc' }, { scopeKey: 'asc' }],
      take: 500,
    });
    const salary = this.seeSalary(me);
    return rows.map((r) => ({
      ...this.periodHead(r),
      soNguoi: r.lines.length,
      tongThuNhap: salary ? r.lines.reduce((s, l) => s + l.grossIncome, 0n).toString() : null,
      tongThucLinh: salary ? r.lines.reduce((s, l) => s + l.netPay, 0n).toString() : null,
      tongCongTyDong: salary ? r.lines.reduce((s, l) => s + l.employerContribution, 0n).toString() : null,
    }));
  }

  /** Lập kỳ lương từ bảng công đã chốt: mỗi nhân viên có hợp đồng hiệu lực trong tháng một dòng. */
  @Post('bang-luong')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireMaker(me);
    const input = parseInput(CreateInput, body);
    const month = parseMonth(input.thang)!;
    const scopeKey = input.donViId ? `DV:${input.donViId}` : 'CT';
    if (input.donViId && !(await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị.');
    if (await this.prisma.payrollPeriod.findUnique({ where: { month_scopeKey: { month, scopeKey } } })) throw new ConflictException(`Đã có kỳ lương tháng ${monthText(month)} cho phạm vi này.`);
    if (scopeKey === 'CT' && (await this.prisma.payrollPeriod.findFirst({ where: { month, scopeKey: { startsWith: 'DV:' } }, select: { id: true } }))) throw new ConflictException(`Tháng ${monthText(month)} đã có kỳ lương theo đơn vị — không lập thêm kỳ toàn công ty (một người hai dòng lương).`);
    if (scopeKey !== 'CT' && (await this.prisma.payrollPeriod.findFirst({ where: { month, scopeKey: 'CT' }, select: { id: true } }))) throw new ConflictException(`Tháng ${monthText(month)} đã có kỳ lương toàn công ty.`);
    const attendance = await this.closedAttendance(month, scopeKey);
    const cfg = await luongConfig(this.prisma);
    const period = await this.prisma.$transaction(async (tx) => {
      const created = await tx.payrollPeriod.create({ data: { month, scopeKey, orgUnitId: input.donViId ?? null, standardBp: this.periodStandard(cfg, attendance.standardBp), attendanceRefs: attendance.refs, createdById: me.userId, note: input.ghiChu } });
      await this.buildLines(tx, created.id);
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { thang: input.thang, phamVi: scopeKey } });
      return created;
    });
    return this.detail(me, period.id);
  }

  @Get('bang-luong/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireViewer(me);
    return this.detail(me, (await this.findPeriod(id)).id);
  }

  /** Tính lại từ bảng công, hợp đồng, thành phần, quy tắc hiện tại; mục đã sửa tay giữ nguyên. Chỉ khi kỳ NHAP. */
  @Post('bang-luong/:id/tinh-lai')
  async recalc(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireMaker(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'NHAP') throw new ConflictException('Chỉ tính lại được kỳ lương đang nháp.');
    const attendance = await this.closedAttendance(period.month, period.scopeKey);
    const cfg = await luongConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.payrollPeriod.update({ where: { id: period.id }, data: { standardBp: this.periodStandard(cfg, attendance.standardBp), attendanceRefs: attendance.refs } });
      await this.buildLines(tx, period.id);
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'TINH_LAI', projectId: null, userId: me.userId });
    });
    return this.detail(me, period.id);
  }

  @Delete('bang-luong/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireMaker(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'NHAP' || period.round > 0) throw new ConflictException('Chỉ xóa được kỳ lương nháp chưa chốt lần nào.');
    await this.prisma.$transaction(async (tx) => {
      await tx.payrollPeriod.delete({ where: { id: period.id } });
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'XOA', projectId: null, userId: me.userId, before: { thang: day(period.month), phamVi: period.scopeKey } });
    });
    return { daXoa: true };
  }

  /**
   * Sửa một mục của dòng lương: nhập số (soTien), lấy gợi ý (layGoiY — nguồn GOI_Y_CHUA_XAC_NHAN), hoặc bỏ sửa (boSua — về cách tính).
   * Ghi đè mục tính tự động phải có lý do. Người được tính lương không sửa dòng của chính mình.
   */
  @Put('bang-luong/:id/dong/:lineId/khoan/:componentId')
  async editItem(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Param('componentId') componentId: string, @Body() body: unknown) {
    this.requireMaker(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'NHAP') throw new ConflictException('Kỳ lương không ở trạng thái nháp — không sửa được dòng. Kỳ đã chốt thì lập dòng điều chỉnh ở kỳ sau.');
    const line = await this.prisma.payrollLine.findFirst({ where: { id: parseInput(zUuid, lineId), periodId: period.id }, include: { employee: { select: { userId: true } }, items: true } });
    if (!line) throw new NotFoundException('Không tìm thấy dòng lương.');
    if (line.employee.userId && line.employee.userId === me.userId) throw new ForbiddenException('Bạn không sửa được dòng lương của chính mình.');
    const item = line.items.find((i) => i.componentId === parseInput(zUuid, componentId));
    if (!item) throw new NotFoundException('Không tìm thấy khoản trong dòng lương.');
    const input = parseInput(ItemInput, body);
    let data: Prisma.PayrollLineItemUpdateInput;
    const component = await this.prisma.payComponent.findUniqueOrThrow({ where: { id: item.componentId } });
    if (component.method === 'KPI') {
      // M20-6c: bỏ sửa / lấy gợi ý → về giá trị gợi ý thưởng đã lấy từ KPI (nguồn theo bảng thưởng đã duyệt hay chưa); sửa số phải có lý do.
      if (input.boSua || input.layGoiY) {
        const approved = (await kpiCaNhanConfig(this.prisma)).thuongDaDuyet;
        data = item.suggestedAmount === null
          ? { amount: null, source: 'NHAP_TAY', editedById: null, editedAt: null, editReason: null }
          : { amount: item.suggestedAmount, source: approved ? 'TINH' : 'GOI_Y_CHUA_XAC_NHAN', editedById: null, editedAt: null, editReason: null };
      } else {
        if (input.soTien === undefined) throw new BadRequestException('Cần số tiền, hoặc bỏ sửa.');
        if (!input.lyDo) throw new BadRequestException('Sửa khoản thưởng theo KPI phải ghi lý do.');
        if (input.soTien !== null && input.soTien < 0n) throw new BadRequestException('Số tiền không được âm.');
        data = { amount: input.soTien, source: 'NHAP_TAY', editedById: me.userId, editedAt: new Date(), editReason: input.lyDo };
      }
    } else if (input.boSua) {
      data = { editedById: null, editedAt: null, editReason: null };
    } else if (input.layGoiY) {
      if (item.suggestedAmount === null) throw new ConflictException('Khoản này không có giá trị gợi ý (quy tắc chưa có tham số).');
      data = { amount: item.suggestedAmount, source: 'GOI_Y_CHUA_XAC_NHAN', editedById: me.userId, editedAt: new Date(), editReason: input.lyDo };
    } else {
      if (input.soTien === undefined) throw new BadRequestException('Cần số tiền, hoặc lấy gợi ý, hoặc bỏ sửa.');
      if (item.source === 'TINH' && !item.editedAt && !input.lyDo) throw new BadRequestException('Ghi đè khoản tính tự động phải ghi lý do.');
      if (input.soTien !== null && input.soTien < 0n) throw new BadRequestException('Số tiền không được âm.');
      data = { amount: input.soTien, source: component.method === 'NHAP_TEP' ? 'NHAP_TEP' : 'NHAP_TAY', editedById: me.userId, editedAt: new Date(), editReason: input.lyDo };
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.payrollLineItem.update({ where: { id: item.id }, data });
      await this.recomputeLine(tx, line.id);
      // Vết sửa không ghi số tiền.
      await writeAudit(tx, { entityType: 'PayrollLine', entityId: line.id, action: input.boSua ? 'BO_SUA' : input.layGoiY ? 'LAY_GOI_Y' : 'SUA', projectId: null, userId: me.userId, after: { khoan: item.componentId, lyDo: input.lyDo } });
    });
    return this.detail(me, period.id);
  }

  /**
   * M20-6c (docs/53 mục 4.6; kiểm thử M20 số 12 phần thưởng): "lấy gợi ý thưởng từ KPI" — ghi vào khoản thành phần cách tính KPI của từng
   * dòng theo bảng `kpiCaNhan.thuong` và bộ KPI cá nhân đã duyệt (quy tắc chọn bộ, tính tiền, nguồn: payroll-kpi.ts). Chỉ kỳ nháp, người lập lương.
   */
  @Post('bang-luong/:id/lay-thuong-kpi')
  async pullKpiBonus(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireMaker(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'NHAP') throw new ConflictException('Chỉ lấy gợi ý thưởng cho kỳ lương đang nháp.');
    const input = parseInput(KpiBonusInput, body ?? {});
    const config = await kpiCaNhanConfig(this.prisma);
    if (config.thuong.length === 0) throw new ConflictException('Bảng thưởng KPI cá nhân đang trống — không có gợi ý thưởng.');
    const lines = await this.prisma.payrollLine.findMany({ where: { periodId: period.id }, include: { employee: { select: { userId: true, code: true, fullName: true } }, items: true }, orderBy: { employee: { code: 'asc' } } });
    const used = new Set(lines.flatMap((l) => l.items.map((i) => i.componentId)));
    const kpiComponents = await this.prisma.payComponent.findMany({ where: { method: 'KPI', id: { in: [...used] } }, orderBy: [{ seq: 'asc' }, { code: 'asc' }] });
    const component = input.thanhPhanId ? kpiComponents.find((c) => c.id === input.thanhPhanId) : kpiComponents.length === 1 ? kpiComponents[0] : undefined;
    if (input.thanhPhanId && !component) throw new BadRequestException('Thành phần đã chọn không phải thành phần thưởng theo KPI của kỳ lương này.');
    if (!component) {
      if (kpiComponents.length === 0) throw new ConflictException('Kỳ lương chưa có thành phần lương cách tính KPI. Thêm thành phần ở cấu hình rồi tính lại kỳ.');
      throw new BadRequestException('Kỳ lương có nhiều thành phần thưởng theo KPI — chọn một thành phần.');
    }
    const end = monthEnd(period.month);
    const cards = lines.length
      ? await this.prisma.kpiScorecard.findMany({ where: { objectKind: 'CA_NHAN', status: 'DA_DUYET', employeeId: { in: lines.map((l) => l.employeeId) }, toDate: { lte: end } }, orderBy: [{ toDate: 'desc' }, { approvedAt: 'desc' }] })
      : [];
    const elsewhere = cards.length
      ? new Set((await this.prisma.payrollLineItem.findMany({ where: { kpiScorecardId: { in: cards.map((c) => c.id) }, line: { periodId: { not: period.id } } }, select: { kpiScorecardId: true } })).map((r) => r.kpiScorecardId))
      : new Set<string | null>();
    const source = config.thuongDaDuyet ? 'TINH' : 'GOI_Y_CHUA_XAC_NHAN';
    const rounding = { mode: component.roundingMode as RoundingMode, unit: component.roundingUnit };
    const taken: { nhanVienId: string; ma: string; hoTen: string; boKpiId: string; xepLoai: string }[] = [];
    const skipped: { nhanVienId: string; ma: string; hoTen: string; lyDo: string }[] = [];
    await this.prisma.$transaction(async (tx) => {
      for (const l of lines) {
        const who = { nhanVienId: l.employeeId, ma: l.employee.code, hoTen: l.employee.fullName };
        const item = l.items.find((i) => i.componentId === component.id);
        if (!item) continue;
        if (l.employee.userId && l.employee.userId === me.userId) { skipped.push({ ...who, lyDo: 'Dòng lương của chính bạn — người khác lấy gợi ý.' }); continue; }
        if (item.editedAt) { skipped.push({ ...who, lyDo: 'Khoản đã sửa tay — giữ nguyên (bỏ sửa để lấy lại gợi ý).' }); continue; }
        const card = cards.find((c) => c.employeeId === l.employeeId && !elsewhere.has(c.id));
        if (!card) { skipped.push({ ...who, lyDo: 'Chưa có bộ KPI cá nhân đã duyệt kết thúc trước cuối tháng lương (hoặc bộ đã lấy vào kỳ lương khác).' }); continue; }
        const grade = gradeOf(gradeTableAt(config, card.toDate.toISOString().slice(0, 10)), card.totalScore === null ? null : BigInt(card.totalScore.mul(10_000).toFixed(0)));
        const outcome = kpiBonusAmount(config.thuong, grade, segmentsFromJson(l.contracts).at(-1) ?? null, rounding);
        if ('problem' in outcome) { skipped.push({ ...who, lyDo: outcome.problem }); continue; }
        await tx.payrollLineItem.update({ where: { id: item.id }, data: { amount: outcome.amount, suggestedAmount: outcome.amount, source, kpiScorecardId: card.id, editedById: null, editedAt: null, editReason: null } });
        await this.recomputeLine(tx, l.id);
        taken.push({ ...who, boKpiId: card.id, xepLoai: grade! });
      }
      // Vết không ghi số tiền.
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'LAY_THUONG_KPI', projectId: null, userId: me.userId, after: { thanhPhan: component.code, nguon: source, soDong: taken.length, boQua: skipped.length } });
    });
    return { ...(await this.detail(me, period.id)), layThuongKpi: { thanhPhanId: component.id, nguon: source, daLay: taken, boQua: skipped } };
  }

  /** Kiểm tra trước khi trình: chặn (thực lĩnh âm, có công mà không có hợp đồng) và cảnh báo. */
  @Get('bang-luong/:id/kiem-tra')
  async check(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireViewer(me);
    return this.checks(await this.findPeriod(id));
  }

  @Post('bang-luong/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireMaker(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'NHAP') throw new ConflictException('Chỉ trình được kỳ lương đang nháp.');
    const result = await this.checks(period);
    if (result.chan.length) throw new ConflictException({ message: 'Kỳ lương còn lỗi chặn — chưa trình được.', ...result });
    const out = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.payrollPeriod.updateMany({ where: { id: period.id, status: 'NHAP' }, data: { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Kỳ lương vừa được người khác đổi trạng thái. Hãy tải lại.');
      const started = await startDocumentApproval(tx, this.prisma, me, 'BANG_LUONG', period.id, this.docInfo(period));
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'TRINH', projectId: null, userId: me.userId, after: { trangThai: 'CHO_DUYET' } });
      return started;
    });
    return { ...(await this.detail(me, period.id)), canhBaoDuyet: out.canhBao, canhBao: result.canhBao };
  }

  @Post('bang-luong/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'DUYET', parseInput(DecideInput, body ?? {}));
  }

  @Post('bang-luong/:id/tra-lai')
  async reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'TRA_LAI', parseInput(DecideInput, body ?? {}));
  }

  /** Chốt kỳ đã duyệt: kế toán trưởng (LUONG_CHOT), không phải người lập. Chốt rồi không sửa; tạm ứng lương đã trừ chuyển DA_TRU. */
  @Post('bang-luong/:id/chot')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCloser(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'DA_DUYET') throw new ConflictException('Chỉ chốt được kỳ lương đã duyệt.');
    if (period.createdById === me.userId) throw new ForbiddenException('Người lập kỳ lương không chốt kỳ của mình.');
    await assertPeriodsOpen(this.prisma, [period.month], 'chốt');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.payrollPeriod.updateMany({ where: { id: period.id, status: 'DA_DUYET' }, data: { status: 'DA_CHOT', round: period.round + 1, closedById: me.userId, closedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Kỳ lương vừa được người khác đổi trạng thái. Hãy tải lại.');
      const ids = await this.advanceIdsOf(tx, period.id);
      if (ids.length) await tx.salaryAdvance.updateMany({ where: { id: { in: ids }, status: 'DA_DUYET', deductedPeriodId: null }, data: { status: 'DA_TRU', deductedPeriodId: period.id } });
      // M19-6 (docs/52 mục 4.8): phân bổ chi phí theo điều động, ghi sổ chi phí M12 (cùng giao dịch).
      const splits = await buildCostSplits(tx, period.id);
      const entries = await syncPayrollCost(tx, period.id, me.userId);
      // M19-6b (docs/52 mục 4.6): chứng từ xuất kế toán BANG_LUONG (M15) — khóa nghiệp vụ = kỳ + lần thay đổi; thiếu ánh xạ thì LOI, không chặn chốt.
      const voucher = await syncAccountingDocument(tx as never, 'BANG_LUONG', period.id, me.userId);
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'CHOT', projectId: null, userId: me.userId, after: { trangThai: 'DA_CHOT', lan: period.round + 1, tamUngDaTru: ids.length, dongPhanBo: splits, butToanChiPhi: entries, chungTuKeToan: voucher.kind } });
    });
    return this.detail(me, period.id);
  }

  /** Hủy chốt có lý do: kế toán trưởng, khi chưa chi và kỳ quản trị của tháng chưa khóa. Kỳ về NHAP, tạm ứng đã trừ về DA_DUYET. */
  @Post('bang-luong/:id/huy-chot')
  async unclose(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCloser(me);
    const input = parseInput(ReasonInput, body);
    const period = await this.findPeriod(id);
    if (period.status === 'DA_CHI') throw new ConflictException('Kỳ lương đã chi — không hủy chốt được. Điều chỉnh ở kỳ sau (thành phần truy lĩnh/truy thu).');
    if (period.status !== 'DA_CHOT') throw new ConflictException('Kỳ lương chưa chốt.');
    const locked = await lockedPeriodProblem(this.prisma, [period.month], 'hủy chốt');
    if (locked) throw new ConflictException({ message: `Kỳ quản trị tháng ${monthText(period.month)} đã khóa: không hủy chốt kỳ lương của tháng này. Điều chỉnh ở kỳ sau.`, kyQuanTriKhoa: locked.months });
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.payrollPeriod.updateMany({ where: { id: period.id, status: 'DA_CHOT' }, data: { status: 'NHAP', unclosedById: me.userId, unclosedAt: new Date(), uncloseReason: input.lyDo, approvedAt: null } });
      if (changed.count !== 1) throw new ConflictException('Kỳ lương vừa được người khác đổi trạng thái. Hãy tải lại.');
      await tx.salaryAdvance.updateMany({ where: { deductedPeriodId: period.id, status: 'DA_TRU' }, data: { status: 'DA_DUYET', deductedPeriodId: null } });
      // M19-6: bỏ phân bổ và đảo phần đã ghi sổ chi phí (bút toán đảo ngày hôm nay, sổ chỉ thêm).
      await tx.payrollCostSplit.deleteMany({ where: { periodId: period.id } });
      const reversed = await syncPayrollCost(tx, period.id, me.userId);
      // M19-6b: chứng từ BANG_LUONG đã xuất → CAN_HUY (kế toán hủy bên mình); chưa xuất → DA_HUY. Chốt lại sinh bản mới.
      const voucher = await syncAccountingDocument(tx as never, 'BANG_LUONG', period.id, me.userId);
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'HUY_CHOT', projectId: null, userId: me.userId, before: { trangThai: 'DA_CHOT', lan: period.round }, after: { trangThai: 'NHAP', lyDo: input.lyDo, butToanDao: reversed, chungTuKeToan: voucher.kind } });
    });
    return this.detail(me, period.id);
  }

  // ---------------------------------------------------------------- M19-6: đã chi, phân bổ, phiếu lương, chuyển khoản

  /** Ghi nhận đã chi (ngày, chứng từ): kế toán trưởng, kỳ đã chốt → DA_CHI. Không nối thẳng ngân hàng; đã chi thì không hủy chốt được. */
  @Post('bang-luong/:id/da-chi')
  async markPaid(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCloser(me);
    const input = parseInput(PaidInput, body);
    const period = await this.findPeriod(id);
    if (period.status !== 'DA_CHOT') throw new ConflictException(period.status === 'DA_CHI' ? 'Kỳ lương đã ghi nhận chi.' : 'Chỉ ghi nhận chi cho kỳ lương đã chốt.');
    if (input.ngay < period.month) throw new BadRequestException('Ngày chi không được trước tháng của kỳ lương.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.payrollPeriod.updateMany({ where: { id: period.id, status: 'DA_CHOT' }, data: { status: 'DA_CHI', paidDate: input.ngay, paidRef: input.chungTu, paidById: me.userId, paidRecordedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Kỳ lương vừa được người khác đổi trạng thái. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'DA_CHI', projectId: null, userId: me.userId, before: { trangThai: 'DA_CHOT' }, after: { trangThai: 'DA_CHI', ngayChi: day(input.ngay), chungTu: input.chungTu } });
    });
    return this.detail(me, period.id);
  }

  /**
   * Phân bổ chi phí của kỳ đã chốt: gộp theo dự án, đơn vị (ai xem được kỳ lương cũng thấy); theo từng người chỉ khi có LUONG_XEM.
   * Phần của người có công từ thẻ M13 không ghi sổ (đánh dấu).
   */
  @Get('bang-luong/:id/phan-bo')
  async costSplits(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireViewer(me);
    const period = await this.findPeriod(id);
    const rows = await this.prisma.payrollCostSplit.findMany({ where: { periodId: period.id }, include: { line: { select: { employee: { select: { code: true, fullName: true } } } } }, orderBy: [{ employeeId: 'asc' }, { projectId: 'asc' }] });
    const projectIds = [...new Set(rows.map((r) => r.projectId).filter((x): x is string => Boolean(x)))];
    const unitIds = [...new Set(rows.map((r) => r.orgUnitId).filter((x): x is string => Boolean(x)))];
    const [projects, units] = await Promise.all([
      projectIds.length ? this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [],
      unitIds.length ? this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    const name = (r: { projectId: string | null; orgUnitId: string | null }) => {
      if (r.projectId) {
        const p = projects.find((x) => x.id === r.projectId);
        return p ? `${p.code} – ${p.name}` : r.projectId;
      }
      const u = units.find((x) => x.id === r.orgUnitId);
      return u ? `${u.code} – ${u.name}` : 'Chưa có đơn vị';
    };
    const groups = new Map<string, { duAnId: string | null; donViId: string | null; ten: string; soTien: bigint; ghiSo: bigint; soNguoi: Set<string> }>();
    for (const r of rows) {
      const key = r.projectId ? `DA:${r.projectId}` : `DV:${r.orgUnitId ?? ''}`;
      const g = groups.get(key) ?? { duAnId: r.projectId, donViId: r.orgUnitId, ten: name(r), soTien: 0n, ghiSo: 0n, soNguoi: new Set<string>() };
      g.soTien += r.amount;
      if (r.projectId && !r.timesheetWork) g.ghiSo += r.amount;
      g.soNguoi.add(r.employeeId);
      groups.set(key, g);
    }
    const salary = this.seeSalary(me);
    return {
      kyId: period.id, thang: period.month.toISOString().slice(0, 7), trangThai: period.status,
      theoNoi: [...groups.values()].map((g) => ({ duAnId: g.duAnId, donViId: g.donViId, ten: g.ten, soNguoi: g.soNguoi.size, soTien: g.soTien.toString(), ghiSoChiPhi: g.ghiSo.toString() })),
      theoNguoi: salary
        ? rows.map((r) => ({ nhanVienId: r.employeeId, ma: r.line.employee.code, hoTen: r.line.employee.fullName, duAnId: r.projectId, donViId: r.orgUnitId, ten: name(r), tyTrongPhanVan: r.shareBp, soTien: r.amount.toString(), coCongTheM13: r.timesheetWork }))
        : null,
    };
  }

  /**
   * M19-6b (docs/52 mục 4.8): chênh lệch lương thực trả với chi phí nhân công nội bộ M13 theo dự án, tháng — chỉ xem. Ai xem được bảng
   * lương thấy số gộp theo dự án; theo từng người chỉ khi có LUONG_XEM. Khoảng tối đa 24 tháng.
   */
  @Get('luong/chenh-lech-nhan-cong')
  async laborGap(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.requireViewer(me);
    const q = parseInput(GapQuery, query);
    const from = new Date(`${q.tuThang}-01T00:00:00.000Z`);
    const to = new Date(`${q.denThang ?? q.tuThang}-01T00:00:00.000Z`);
    if (to < from) throw new BadRequestException('Tháng kết thúc phải sau tháng bắt đầu.');
    if ((to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth() >= 24) throw new BadRequestException('Chỉ xem tối đa 24 tháng một lần.');
    const parts = await laborGapParts(this.prisma, from, to, q.duAnId ?? null);
    const projectIds = [...new Set(parts.map((x) => x.duAnId).filter((x): x is string => Boolean(x)))];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const projectName = (id: string | null) => {
      if (!id) return 'Phần về đơn vị';
      const pr = projects.find((x) => x.id === id);
      return pr ? `${pr.code} – ${pr.name}` : id;
    };
    const rows = gapRows(parts);
    const salary = this.seeSalary(me);
    const people = salary && parts.length ? await this.prisma.employee.findMany({ where: { id: { in: [...new Set(parts.map((x) => x.nhanVienId))] } }, select: { id: true, code: true, fullName: true } }) : [];
    const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n).toString();
    return {
      ghiChu: 'Chỉ để xem: chi phí nhân công trong sổ chi phí dự án đã ghi theo đơn giá nội bộ của thẻ chấm công; lương thực trả của những người này không ghi thêm vào sổ (tránh tính hai lần).',
      tuThang: q.tuThang,
      denThang: q.denThang ?? q.tuThang,
      dong: rows.map((r) => ({ thang: r.thang, duAnId: r.duAnId, ten: projectName(r.duAnId), soNguoi: r.soNguoi, luongThucTra: r.luongThucTra.toString(), chiPhiNoiBo: r.chiPhiNoiBo.toString(), chenhLech: r.chenhLech.toString() })),
      tong: { luongThucTra: sum(rows.map((r) => r.luongThucTra)), chiPhiNoiBo: sum(rows.map((r) => r.chiPhiNoiBo)), chenhLech: sum(rows.map((r) => r.chenhLech)) },
      theoNguoi: salary
        ? parts
            .sort((a, b) => (a.thang + (a.duAnId ?? '~') + a.nhanVienId < b.thang + (b.duAnId ?? '~') + b.nhanVienId ? -1 : 1))
            .map((x) => {
              const e = people.find((y) => y.id === x.nhanVienId);
              return { thang: x.thang, duAnId: x.duAnId, ten: projectName(x.duAnId), nhanVienId: x.nhanVienId, ma: e?.code ?? null, hoTen: e?.fullName ?? null, luongThucTra: x.luong.toString(), chiPhiNoiBo: x.noiBo.toString(), chenhLech: (x.luong - x.noiBo).toString() };
            })
        : null,
    };
  }

  /** Phiếu lương của cả kỳ (kỳ đã chốt): chỉ người có LUONG_XEM. Bố cục riêng của phần mềm; in bằng chức năng in của trình duyệt. */
  @Get('bang-luong/:id/phieu-luong')
  async payslips(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!this.seeSalary(me)) throw new ForbiddenException('Bạn không có quyền xem phiếu lương của người khác.');
    const period = await this.findPeriod(id);
    if (period.status !== 'DA_CHOT' && period.status !== 'DA_CHI') throw new ConflictException('Phiếu lương chỉ có khi kỳ lương đã chốt.');
    return { kyId: period.id, thang: period.month.toISOString().slice(0, 7), phieu: await this.slipsOf([period.id], null) };
  }

  /** Phiếu lương của chính mình (mọi kỳ đã chốt có dòng của mình) — nhân viên nối tài khoản, không cần quyền thêm (docs/52 mục 4.10). */
  @Get('phieu-luong-cua-toi')
  async myPayslips(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const employee = await this.prisma.employee.findFirst({ where: { userId: me.userId }, select: { id: true } });
    if (!employee) return { phieu: [] };
    const periods = await this.prisma.payrollPeriod.findMany({ where: { status: { in: ['DA_CHOT', 'DA_CHI'] }, lines: { some: { employeeId: employee.id } } }, select: { id: true }, orderBy: { month: 'desc' }, take: 60 });
    return { phieu: await this.slipsOf(periods.map((p) => p.id), employee.id) };
  }

  /**
   * Danh sách chuyển khoản (Excel, bố cục riêng của phần mềm — không phải mẫu ngân hàng nào): chỉ LUONG_CHOT, kỳ đã chốt. Xuất nhạy cảm
   * HO_SO_NHAN_SU (nhật ký truy cập ghi qua sensitive-routes.ts). Người thiếu số tài khoản vẫn có dòng, cột ghi chú báo thiếu.
   */
  @Get('bang-luong/:id/chuyen-khoan/xuat-excel')
  async bankTransferList(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    this.requireCloser(me);
    const period = await this.findPeriod(id);
    if (period.status !== 'DA_CHOT' && period.status !== 'DA_CHI') throw new ConflictException('Chỉ xuất danh sách chuyển khoản cho kỳ lương đã chốt.');
    const lines = await this.prisma.payrollLine.findMany({ where: { periodId: period.id }, include: { employee: { select: { id: true, code: true, fullName: true } } }, orderBy: { employee: { code: 'asc' } } });
    const privates = lines.length ? await this.prisma.employeePrivate.findMany({ where: { employeeId: { in: lines.map((l) => l.employeeId) } }, select: { employeeId: true, bankName: true, bankAccountNo: true } }) : [];
    const bank = new Map(privates.map((p) => [p.employeeId, p]));
    const thang = monthText(period.month);
    const rows = lines.filter((l) => l.netPay > 0n).map((l, i) => {
      const b = bank.get(l.employeeId);
      return {
        stt: i + 1, ma: l.employee.code, hoTen: l.employee.fullName, nganHang: b?.bankName ?? null, soTaiKhoan: b?.bankAccountNo ?? null, soTien: l.netPay.toString(),
        noiDung: `Lương tháng ${thang} ${l.employee.code}`, ghiChu: b?.bankAccountNo && b?.bankName ? null : 'Thiếu ngân hàng hoặc số tài khoản',
      };
    });
    const columns: ExportColumn[] = [
      { header: 'STT', key: 'stt', width: 6 },
      { header: 'Mã nhân viên', key: 'ma', width: 14 },
      { header: 'Họ tên', key: 'hoTen', width: 28 },
      { header: 'Ngân hàng', key: 'nganHang', width: 24 },
      { header: 'Số tài khoản', key: 'soTaiKhoan', width: 22 },
      { header: 'Số tiền (đồng)', key: 'soTien', width: 16 },
      { header: 'Nội dung', key: 'noiDung', width: 30 },
      { header: 'Ghi chú', key: 'ghiChu', width: 30 },
    ];
    const total = rows.reduce((s, r) => s + BigInt(r.soTien), 0n);
    // Số tiền ghi dạng chuỗi chữ số để Excel không đổi sang số thực.
    const buffer = await writeTableXlsx('Chuyen khoan', `Danh sách chuyển khoản lương tháng ${thang}`, columns, rows, [`Tổng: ${total.toString()} đồng, ${rows.length} người. Bố cục riêng của phần mềm, không phải mẫu của ngân hàng.`]);
    await writeAudit(this.prisma, { entityType: 'PayrollPeriod', entityId: period.id, action: 'XUAT_CHUYEN_KHOAN', projectId: null, userId: me.userId, after: { soNguoi: rows.length, tong: total.toString() } });
    return new StreamableFile(buffer, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', disposition: `attachment; filename="chuyen-khoan-luong-${period.month.toISOString().slice(0, 7)}.xlsx"` });
  }

  /**
   * M19-10 (docs/52 mục 6.5 thẻ Xuất): bảng tổng hợp kỳ lương ra Excel (bộ xuất Excel có sẵn, bố cục riêng của phần mềm): mỗi nhân viên một
   * hàng, cột công, từng thành phần, tổng thu nhập, khấu trừ, trừ tạm ứng, thực lĩnh, công ty đóng. Chỉ người có LUONG_XEM (số tiền không che
   * nửa vời trong tệp). Xuất nhạy cảm HO_SO_NHAN_SU (sensitive-routes.ts), có ghi vết.
   */
  @Get('bang-luong/:id/xuat-excel')
  async summaryExcel(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    if (!this.seeSalary(me)) throw new ForbiddenException('Bạn không có quyền xem lương của người khác — không xuất được bảng lương.');
    const period = await this.findPeriod(id);
    const lines = await this.prisma.payrollLine.findMany({ where: { periodId: period.id }, include: { employee: { select: { code: true, fullName: true } }, items: true }, orderBy: { employee: { code: 'asc' } } });
    const components = await this.prisma.payComponent.findMany({ where: { id: { in: [...new Set(lines.flatMap((l) => l.items.map((i) => i.componentId)))] } }, orderBy: [{ seq: 'asc' }, { code: 'asc' }] });
    const columns: ExportColumn[] = [
      { header: 'STT', key: 'stt', width: 6 },
      { header: 'Mã nhân viên', key: 'ma', width: 14 },
      { header: 'Họ tên', key: 'hoTen', width: 28 },
      { header: 'Công tính lương', key: 'cong', width: 12 },
      ...components.map((c) => ({ header: `${c.name} (đồng)`, key: `k_${c.id}`, width: 16 })),
      { header: 'Tổng thu nhập (đồng)', key: 'tongThuNhap', width: 16 },
      { header: 'Tổng khấu trừ (đồng)', key: 'tongKhauTru', width: 16 },
      { header: 'Trừ tạm ứng (đồng)', key: 'truTamUng', width: 16 },
      { header: 'Thực lĩnh (đồng)', key: 'thucLinh', width: 16 },
      { header: 'Công ty đóng (đồng)', key: 'congTyDong', width: 16 },
    ];
    // Công ghi dạng chữ "21,5" (phần vạn → chữ, không qua số thực); tiền là chuỗi chữ số nguyên đồng.
    const bpText = (bp: number) => {
      const whole = Math.trunc(bp / FULL_BP);
      const frac = String(bp % FULL_BP).padStart(4, '0').replace(/0+$/, '');
      return frac ? `${whole},${frac}` : String(whole);
    };
    const rows = lines.map((l, i) => ({
      stt: i + 1, ma: l.employee.code, hoTen: l.employee.fullName, cong: bpText(l.payBp),
      ...Object.fromEntries(components.map((c) => [`k_${c.id}`, money(l.items.find((x) => x.componentId === c.id)?.amount ?? null) ?? ''])),
      tongThuNhap: l.grossIncome.toString(), tongKhauTru: l.totalDeduction.toString(), truTamUng: l.advanceDeduction.toString(), thucLinh: l.netPay.toString(), congTyDong: l.employerContribution.toString(),
    }));
    const sum = (f: (l: (typeof lines)[number]) => bigint) => lines.reduce((s, l) => s + f(l), 0n).toString();
    const thang = monthText(period.month);
    const buffer = await writeTableXlsx('Bang luong', `Bảng lương tháng ${thang} (${period.scopeKey === 'CT' ? 'toàn công ty' : 'đơn vị'})`, columns, rows, [
      `Trạng thái kỳ: ${period.status}. ${lines.length} người. Tổng thực lĩnh ${sum((l) => l.netPay)} đồng, công ty đóng ${sum((l) => l.employerContribution)} đồng.`,
      'Bố cục riêng của phần mềm. Các khoản bảo hiểm, thuế theo quy tắc chưa được pháp chế xác nhận là số nhập tay hoặc gợi ý.',
    ]);
    await writeAudit(this.prisma, { entityType: 'PayrollPeriod', entityId: period.id, action: 'XUAT_BANG_LUONG', projectId: null, userId: me.userId, after: { soNguoi: lines.length } });
    return new StreamableFile(buffer, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', disposition: `attachment; filename="bang-luong-${period.month.toISOString().slice(0, 7)}.xlsx"` });
  }

  /** Phiếu lương của các kỳ (chỉ dòng của `employeeId` nếu có): công, từng thành phần, tạm ứng, thực lĩnh. */
  private async slipsOf(periodIds: readonly string[], employeeId: string | null) {
    if (!periodIds.length) return [];
    const lines = await this.prisma.payrollLine.findMany({
      where: { periodId: { in: [...periodIds] }, ...(employeeId ? { employeeId } : {}) },
      include: { period: { select: { id: true, month: true, status: true } }, employee: { select: { code: true, fullName: true } }, items: { include: { component: { select: { code: true, name: true, kind: true, seq: true } } } } },
      orderBy: [{ period: { month: 'desc' } }, { employee: { code: 'asc' } }],
    });
    return lines.map((l) => ({
      kyId: l.periodId, thang: l.period.month.toISOString().slice(0, 7), trangThaiKy: l.period.status, nhanVienId: l.employeeId, ma: l.employee.code, hoTen: l.employee.fullName,
      congTinhLuong: l.payBp / FULL_BP, congChuan: l.standardBp / FULL_BP,
      khoan: [...l.items]
        .sort((a, b) => a.component.seq - b.component.seq || a.component.code.localeCompare(b.component.code))
        .map((i) => ({ ma: i.component.code, ten: i.component.name, loai: i.component.kind, soTien: money(i.amount), nguon: i.source })),
      tongThuNhap: l.grossIncome.toString(), tongKhauTru: l.totalDeduction.toString(), truTamUng: l.advanceDeduction.toString(), thucLinh: l.netPay.toString(), congTyDong: l.employerContribution.toString(),
    }));
  }

  // ---------------------------------------------------------------- Phần dùng chung

  private async decide(me: UserContext, id: string, decision: 'DUYET' | 'TRA_LAI', input: z.infer<typeof DecideInput>) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const period = await this.findPeriod(id);
    if (period.status !== 'CHO_DUYET') throw new ConflictException('Kỳ lương không ở trạng thái chờ duyệt.');
    await this.prisma.$transaction(async (tx) => {
      const r = await decideDocumentApproval(tx, this.prisma, me, 'BANG_LUONG', period.id, { decision, comment: input.yKien, onBehalfOfId: input.thayCho ?? null, legacy: { info: this.docInfo(period), submittedById: period.submittedById, submittedAt: period.submittedAt } });
      if (r.status === 'DA_DUYET') await tx.payrollPeriod.update({ where: { id: period.id }, data: { status: 'DA_DUYET', approvedAt: new Date() } });
      if (r.status === 'TRA_LAI') await tx.payrollPeriod.update({ where: { id: period.id }, data: { status: 'NHAP' } });
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: decision, projectId: null, userId: me.userId, after: { phienDuyet: r.status, cap: r.currentLevel } });
    });
    return this.detail(me, period.id);
  }

  private docInfo(period: { id: string; month: Date; scopeKey: string; createdById: string | null }) {
    return { projectId: null, contractId: null, amount: null, days: null, creatorId: period.createdById, title: `Bảng lương tháng ${monthText(period.month)} (${period.scopeKey === 'CT' ? 'toàn công ty' : 'đơn vị'})` };
  }

  private periodStandard(cfg: LuongConfig, calendarBp: number): number {
    return cfg.congChuan === 'CO_DINH' && cfg.congChuanCoDinhPhanVan ? cfg.congChuanCoDinhPhanVan : calendarBp;
  }

  /** Bảng công tháng đã chốt dùng cho kỳ: DV cần bảng công của đơn vị đã chốt; CT cần mọi bảng công của tháng đã chốt. */
  private async closedAttendance(month: Date, scopeKey: string): Promise<{ refs: { id: string; lan: number }[]; standardBp: number }> {
    const periods = await this.prisma.attendancePeriod.findMany({ where: { month }, orderBy: { closedAt: 'asc' } });
    if (scopeKey !== 'CT') {
      const own = periods.find((p) => p.scopeKey === scopeKey);
      if (!own || own.status !== 'DA_CHOT') throw new ConflictException(`Bảng công tháng ${monthText(month)} của đơn vị chưa chốt — chốt bảng công trước khi lập kỳ lương.`);
    } else {
      if (!periods.some((p) => p.status === 'DA_CHOT')) throw new ConflictException(`Tháng ${monthText(month)} chưa có bảng công đã chốt.`);
      const open = periods.filter((p) => p.status !== 'DA_CHOT');
      if (open.length) throw new ConflictException(`Tháng ${monthText(month)} còn ${open.length} bảng công chưa chốt — chốt hết trước khi lập kỳ lương toàn công ty.`);
    }
    const closed = periods.filter((p) => p.status === 'DA_CHOT');
    const sample = closed.length ? await this.prisma.attendanceSummary.findFirst({ where: { periodId: closed[closed.length - 1]!.id, round: closed[closed.length - 1]!.round }, select: { standardBp: true } }) : null;
    return { refs: closed.map((p) => ({ id: p.id, lan: p.round })), standardBp: sample?.standardBp ?? 0 };
  }

  /** Dòng công đã chốt của từng nhân viên trong tháng: bảng công chốt muộn nhất có người đó. */
  private async summariesFor(db: Db, month: Date, employeeIds: readonly string[]) {
    const periods = (await db.attendancePeriod.findMany({ where: { month, status: 'DA_CHOT' }, orderBy: { closedAt: 'asc' } })) as { id: string; round: number }[];
    const out = new Map<string, { periodId: string; round: number; actualBp: number; paidLeave: Record<string, number>; unpaidBp: number; standardBp: number; overtimeRegularMin: number; overtimeRestDayMin: number; overtimeHolidayMin: number; days: SummaryDay[] }>();
    for (const p of periods) {
      const rows = await db.attendanceSummary.findMany({ where: { periodId: p.id, round: p.round, employeeId: { in: [...employeeIds] } } });
      for (const r of rows) out.set(r.employeeId, { ...r, periodId: p.id, round: p.round, paidLeave: (r.paidLeave ?? {}) as Record<string, number>, days: (r.days ?? []) as SummaryDay[] });
    }
    return out;
  }

  private async scopeEmployees(db: Db, scopeKey: string): Promise<{ id: string; code: string; fullName: string }[]> {
    const where = scopeKey === 'CT' ? {} : { orgUnitId: scopeKey.slice(3) };
    return db.employee.findMany({ where, select: { id: true, code: true, fullName: true }, orderBy: { code: 'asc' } });
  }

  private async legalRules(at: Date): Promise<Map<string, LegalRuleInput | null>> {
    const out = new Map<string, LegalRuleInput | null>();
    for (const code of PAYROLL_LEGAL_RULES) {
      const r = await this.rules.findRule(code, { date: at, fundingSource: null });
      out.set(code, r ? { code: r.code, version: r.version, legalStatus: r.legalStatus, params: r.params } : null);
    }
    return out;
  }

  /** Dựng (lại) mọi dòng lương của kỳ. Dòng của người không còn đủ điều kiện bị xóa; mục đã sửa tay giữ nguyên. */
  private async buildLines(tx: Db, periodId: string): Promise<void> {
    const period = await tx.payrollPeriod.findUniqueOrThrow({ where: { id: periodId } });
    const month: Date = period.month;
    const end = monthEnd(month);
    const [cfg, hr, components, rules] = await Promise.all([luongConfig(this.prisma), nhanSuConfig(this.prisma), this.prisma.payComponent.findMany({ where: { active: true } }), this.legalRules(end)]);
    const defs = components.map(componentDef);
    const employees = await this.scopeEmployees(tx, period.scopeKey);
    const ids = employees.map((e) => e.id);
    const summaries = await this.summariesFor(tx, month, ids);
    const contracts = ids.length ? await tx.laborContract.findMany({ where: { employeeId: { in: ids }, status: { not: 'NHAP' }, effectiveFrom: { lte: end } }, include: { amendments: true }, orderBy: { effectiveFrom: 'asc' } }) : [];
    const privates = ids.length ? await tx.employeePrivate.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, dependentsCount: true, dependentsFrom: true } }) : [];
    const advances = ids.length ? await tx.salaryAdvance.findMany({ where: { employeeId: { in: ids }, status: 'DA_DUYET', deductedPeriodId: null, deductMonth: { lte: month } }, orderBy: { date: 'asc' } }) : [];
    const existingLines = await tx.payrollLine.findMany({ where: { periodId }, include: { items: true } });
    const monthKey = month.toISOString().slice(0, 7);
    const keep = new Set<string>();
    for (const e of employees) {
      const mine = contracts.filter((c: { employeeId: string }) => c.employeeId === e.id);
      const segments = contractSegments(month, mine, hr.loaiHopDong);
      if (!segments.length) continue;
      const s = summaries.get(e.id);
      const payable = s ? payableDays(s.days, hr.kyHieuCong) : new Map<string, number>();
      const outside = assignUnits(segments, payable);
      const priv = privates.find((p: { employeeId: string }) => p.employeeId === e.id);
      const dependents = priv?.dependentsCount && (!priv.dependentsFrom || priv.dependentsFrom <= monthKey) ? priv.dependentsCount : 0;
      const myAdvances = advances.filter((a: { employeeId: string }) => a.employeeId === e.id);
      const standardBp = this.periodStandard(cfg, s?.standardBp ?? period.standardBp);
      const work: WorkSnapshot = {
        bangCongId: s?.periodId ?? null, lan: s?.round ?? null, congThucTe: s?.actualBp ?? 0, nghiCoLuong: s?.paidLeave ?? {}, congKhongLuong: s?.unpaidBp ?? 0,
        congTinhLuong: segments.reduce((sum, x) => sum + x.cong, 0), congNgoaiHopDong: outside.outsideBp, ngayNgoaiHopDong: outside.outsideDays,
        phutLamThem: { THUONG: s?.overtimeRegularMin ?? 0, NGAY_NGHI: s?.overtimeRestDayMin ?? 0, NGAY_LE: s?.overtimeHolidayMin ?? 0 },
        nguoiPhuThuoc: dependents, tamUng: myAdvances.map((a: { id: string; amount: bigint }) => ({ id: a.id, soTien: a.amount.toString() })),
      };
      const prev = existingLines.find((l: { employeeId: string }) => l.employeeId === e.id);
      const line = prev
        ? await tx.payrollLine.update({ where: { id: prev.id }, data: { contracts: segmentsJson(segments), work: work as unknown as Prisma.InputJsonValue, payBp: work.congTinhLuong, standardBp } })
        : await tx.payrollLine.create({ data: { periodId, employeeId: e.id, contracts: segmentsJson(segments), work: work as unknown as Prisma.InputJsonValue, payBp: work.congTinhLuong, standardBp } });
      keep.add(line.id);
      // Thành phần đã ngừng dùng: bỏ mục (trừ mục đã sửa tay — vẫn bỏ vì không còn trong bảng thành phần đang dùng).
      if (prev) await tx.payrollLineItem.deleteMany({ where: { lineId: prev.id, componentId: { notIn: defs.map((d) => d.id) } } });
      await this.saveLine(tx, line.id, defs, segments, work, standardBp, prev?.items ?? [], rules, cfg);
    }
    await tx.payrollLine.deleteMany({ where: { periodId, id: { notIn: [...keep] } } });
  }

  /** Tính lại một dòng từ ảnh chụp đã lưu (sau khi sửa tay một mục). */
  private async recomputeLine(tx: Db, lineId: string): Promise<void> {
    const line = await tx.payrollLine.findUniqueOrThrow({ where: { id: lineId }, include: { items: true, period: true } });
    const [cfg, components, rules] = await Promise.all([luongConfig(this.prisma), this.prisma.payComponent.findMany({ where: { id: { in: line.items.map((i: { componentId: string }) => i.componentId) } } }), this.legalRules(monthEnd(line.period.month))]);
    await this.saveLine(tx, line.id, components.map(componentDef), segmentsFromJson(line.contracts), line.work as WorkSnapshot, line.standardBp, line.items, rules, cfg);
  }

  private async saveLine(tx: Db, lineId: string, defs: ComponentDef[], segments: ContractSegment[], work: WorkSnapshot, standardBp: number, prevItems: { componentId: string; amount: bigint | null; source: string; editedAt: Date | null; suggestedAmount?: bigint | null }[], rules: Map<string, LegalRuleInput | null>, cfg: LuongConfig) {
    const existing = new Map<string, ExistingItem>(prevItems.map((i) => [i.componentId, { amount: i.amount, source: i.source as ExistingItem['source'], edited: i.editedAt !== null, suggestedAmount: i.suggestedAmount ?? null }]));
    const input: WorkInput = { payBp: work.congTinhLuong, standardBp, overtime: work.phutLamThem, dependents: work.nguoiPhuThuoc };
    const items = computeLine(defs, segments, input, existing, rules, cfg);
    for (const it of items) {
      const data = { amount: it.amount, source: it.source, suggestedAmount: it.suggestedAmount, ruleCode: it.ruleCode, ruleVersion: it.ruleVersion };
      await tx.payrollLineItem.upsert({ where: { lineId_componentId: { lineId, componentId: it.componentId } }, create: { lineId, componentId: it.componentId, ...data }, update: data });
    }
    const advance = work.tamUng.reduce((s, a) => s + BigInt(a.soTien), 0n);
    const totals = lineTotals(items, new Map<string, ComponentKind>(defs.map((d) => [d.id, d.kind])), advance);
    await tx.payrollLine.update({ where: { id: lineId }, data: totals });
  }

  private async checks(period: { id: string; month: Date; scopeKey: string }) {
    const lines = await this.prisma.payrollLine.findMany({ where: { periodId: period.id }, include: { employee: { select: { code: true, fullName: true } }, items: { include: { component: { select: { code: true, method: true } } } } } });
    const lineEmployees = new Set(lines.map((l) => l.employeeId));
    const employees = await this.scopeEmployees(this.prisma, period.scopeKey);
    const hr = await nhanSuConfig(this.prisma);
    const summaries = await this.summariesFor(this.prisma, period.month, employees.map((e) => e.id));
    const noContract = employees
      .filter((e) => !lineEmployees.has(e.id))
      .map((e) => ({ employeeId: e.id, ma: e.code, hoTen: e.fullName, payBp: [...payableDays(summaries.get(e.id)?.days ?? [], hr.kyHieuCong).values()].reduce((a, b) => a + b, 0) }))
      .filter((x) => x.payBp > 0);
    const included = new Set(lines.flatMap((l) => ((l.work as unknown as WorkSnapshot).tamUng ?? []).map((a) => a.id)));
    const pending = lines.length
      ? (await this.prisma.salaryAdvance.findMany({ where: { employeeId: { in: [...lineEmployees] }, status: 'DA_DUYET', deductedPeriodId: null, deductMonth: { lte: period.month } } })).filter((a) => !included.has(a.id))
      : [];
    const names = new Map(lines.map((l) => [l.employeeId, l.employee]));
    return preSubmitChecks(
      lines.map((l) => ({
        employeeId: l.employeeId, ma: l.employee.code, hoTen: l.employee.fullName, netPay: l.netPay,
        legalEmpty: l.items.filter((i) => i.component.method === 'THEO_QUY_TAC_PHAP_LY' && i.amount === null).map((i) => i.component.code),
        noWork: !(l.work as unknown as WorkSnapshot).bangCongId, outsideDays: (l.work as unknown as WorkSnapshot).ngayNgoaiHopDong ?? [],
      })),
      noContract,
      pending.map((a) => ({ employeeId: a.employeeId, ma: names.get(a.employeeId)?.code ?? '', hoTen: names.get(a.employeeId)?.fullName ?? '', amount: a.amount })),
    );
  }

  private async advanceIdsOf(tx: Db, periodId: string): Promise<string[]> {
    const lines = await tx.payrollLine.findMany({ where: { periodId }, select: { work: true } });
    return lines.flatMap((l: { work: unknown }) => ((l.work as WorkSnapshot).tamUng ?? []).map((a) => a.id));
  }

  private periodHead(r: { id: string; month: Date; scopeKey: string; orgUnitId: string | null; status: string; standardBp: number; round: number; createdById: string | null; submittedAt: Date | null; approvedAt: Date | null; closedAt: Date | null; unclosedAt: Date | null; uncloseReason: string | null; note: string | null; paidDate?: Date | null; paidRef?: string | null }) {
    return {
      id: r.id, thang: r.month.toISOString().slice(0, 7), phamVi: r.scopeKey, donViId: r.orgUnitId, trangThai: r.status, congChuan: r.standardBp / FULL_BP, lanChot: r.round,
      nguoiLapId: r.createdById, trinhLuc: r.submittedAt, duyetLuc: r.approvedAt, chotLuc: r.closedAt, huyChotLuc: r.unclosedAt, lyDoHuyChot: r.uncloseReason, ghiChu: r.note, ngayChi: day(r.paidDate), chungTuChi: r.paidRef ?? null,
    };
  }

  private async detail(me: UserContext, id: string) {
    const p = await this.prisma.payrollPeriod.findUniqueOrThrow({
      where: { id },
      include: { lines: { include: { employee: { select: { code: true, fullName: true, userId: true } }, items: true }, orderBy: { employee: { code: 'asc' } } } },
    });
    const components = await this.prisma.payComponent.findMany({ where: { id: { in: [...new Set(p.lines.flatMap((l) => l.items.map((i) => i.componentId)))] } }, orderBy: [{ seq: 'asc' }, { code: 'asc' }] });
    const rules = await this.legalRules(monthEnd(p.month));
    const legalNotConfirmed = components.some((c) => c.method === 'THEO_QUY_TAC_PHAP_LY' && rules.get(c.legalRuleCode ?? '')?.legalStatus !== 'PHAP_CHE_XAC_NHAN');
    const salary = this.seeSalary(me);
    const kpi = await kpiCaNhanConfig(this.prisma);
    return {
      ...this.periodHead(p),
      thongBaoPhapLy: legalNotConfirmed ? LEGAL_BANNER : null,
      // M20-6c: nút "lấy gợi ý thưởng từ KPI" — kỳ nháp, người lập lương, có thành phần KPI, bảng thưởng không trống.
      coGoiYThuongKpi: p.status === 'NHAP' && !me.external && can(me, 'LUONG_LAP', null) && kpi.thuong.length > 0 && components.some((c) => c.method === 'KPI'),
      bangThuongKpiDaDuyet: kpi.thuongDaDuyet,
      bangCong: p.attendanceRefs,
      thanhPhan: components.map((c) => ({ id: c.id, ma: c.code, ten: c.name, loai: c.kind, cachTinh: c.method, maQuyTac: c.legalRuleCode })),
      dong: p.lines.map((l) => {
        const own = salary || (l.employee.userId !== null && l.employee.userId === me.userId);
        const work = l.work as unknown as WorkSnapshot;
        return {
          id: l.id, nhanVienId: l.employeeId, ma: l.employee.code, hoTen: l.employee.fullName, laCuaToi: l.employee.userId !== null && l.employee.userId === me.userId,
          congTinhLuong: l.payBp / FULL_BP, congChuan: l.standardBp / FULL_BP, cong: work,
          hopDong: own ? l.contracts : segmentsFromJson(l.contracts).map((s) => ({ hopDongId: s.hopDongId, so: s.so, tu: s.tu, den: s.den, cong: s.cong, luong: null, phuCap: null, luongDongBaoHiem: null })),
          khoan: l.items.map((i) => ({ thanhPhanId: i.componentId, soTien: own ? money(i.amount) : null, nguon: i.source, goiY: own ? money(i.suggestedAmount) : null, boKpiId: i.kpiScorecardId, maQuyTac: i.ruleCode, phienBanQuyTac: i.ruleVersion, daSuaTay: i.editedAt !== null, lyDoSua: i.editReason })),
          tongThuNhap: own ? money(l.grossIncome) : null,
          tongKhauTru: own ? money(l.totalDeduction) : null,
          truTamUng: own ? money(l.advanceDeduction) : null,
          thucLinh: own ? money(l.netPay) : null,
          congTyDong: own ? money(l.employerContribution) : null,
        };
      }),
    };
  }

  private componentView(r: ComponentRow) {
    return {
      id: r.id, ma: r.code, ten: r.name, loai: r.kind, cachTinh: r.method, khoanHopDong: r.contractItem, soTien: money(r.amount), loaiGio: r.hourKind, bieuThuc: r.expression,
      maQuyTac: r.legalRuleCode, phanQuyTac: r.legalPart, chiuThue: r.taxable, tinhBaoHiem: r.insurable, thuTu: r.seq, lamTron: r.roundingMode, donViLamTron: r.roundingUnit.toString(), dangDung: r.active, ghiChu: r.note,
    };
  }

  private async componentData(input: z.infer<typeof ComponentInput>, selfId: string | null) {
    const data = {
      code: input.ma.toUpperCase(), name: input.ten, kind: input.loai, method: input.cachTinh, contractItem: input.khoanHopDong, amount: input.soTien ?? null, hourKind: input.loaiGio ?? null,
      expression: input.bieuThuc, legalRuleCode: input.maQuyTac, legalPart: input.phanQuyTac, taxable: input.chiuThue ?? false, insurable: input.tinhBaoHiem ?? false, seq: input.thuTu,
      roundingMode: input.lamTron ?? 'HALF_UP', roundingUnit: input.donViLamTron ?? 1n, active: input.dangDung ?? true, note: input.ghiChu,
    } as const;
    const earlier = (await this.prisma.payComponent.findMany({ where: { seq: { lt: input.thuTu }, ...(selfId ? { id: { not: selfId } } : {}) }, select: { code: true } })).map((c) => c.code);
    const problem = componentProblem({ ...data, rounding: { mode: data.roundingMode, unit: data.roundingUnit }, kind: data.kind as ComponentKind }, earlier);
    if (problem) throw new BadRequestException(problem);
    if (selfId) {
      // Thành phần có thứ tự lớn hơn mà biểu thức tham chiếu thành phần này thì không được dời thứ tự ra sau chúng.
      const later = await this.prisma.payComponent.findMany({ where: { method: 'CONG_THUC_NOI_BO', seq: { lte: input.thuTu }, id: { not: selfId } }, select: { code: true, expression: true, seq: true } });
      const bad = later.find((l) => l.expression && new RegExp(`\\b${data.code}\\b`, 'i').test(l.expression));
      if (bad) throw new BadRequestException(`Thành phần ${bad.code} (thứ tự ${bad.seq}) dùng ${data.code} trong biểu thức — thứ tự của ${data.code} phải nhỏ hơn.`);
    }
    return data;
  }

  private async findPeriod(id: string) {
    const row = await this.prisma.payrollPeriod.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy kỳ lương.');
    return row;
  }

  private seeSalary(me: UserContext): boolean {
    return !me.external && can(me, 'LUONG_XEM', null);
  }

  private requireViewer(me: UserContext): void {
    if (me.external || !(can(me, 'LUONG_XEM', null) || can(me, 'LUONG_LAP', null) || can(me, 'LUONG_CHOT', null))) throw new ForbiddenException('Bạn không có quyền xem bảng lương.');
  }

  private requireMaker(me: UserContext): void {
    if (me.external || !can(me, 'LUONG_LAP', null)) throw new ForbiddenException('Chỉ người lập lương (toàn công ty) làm được việc này.');
  }

  private requireCloser(me: UserContext): void {
    if (me.external || !can(me, 'LUONG_CHOT', null)) throw new ForbiddenException('Chỉ kế toán trưởng (quyền chốt lương, toàn công ty) làm được việc này.');
  }

  private requireComponentEditor(me: UserContext): void {
    if (me.external || !can(me, 'LUONG_CHOT', null)) throw new ForbiddenException('Chỉ kế toán trưởng (toàn công ty) sửa được thành phần lương.');
  }
}

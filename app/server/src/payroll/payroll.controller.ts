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
// - Chốt: chuyển tạm ứng lương đã trừ sang DA_TRU. Chứng từ xuất kế toán BANG_LUONG, ghi sổ chi phí M12, phân bổ chi phí theo điều động,
//   danh sách chuyển khoản, phiếu lương là việc M19-6.
// - Hủy chốt: kế toán trưởng, có lý do, khi kỳ chưa chi (DA_CHI) và kỳ quản trị (M15-3) của tháng chưa khóa; kỳ về NHAP để sửa, trình lại.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { assertPeriodsOpen, lockedPeriodProblem, monthText, parseMonth } from '../accounting/management-period.js';
import { decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zMoney, zUuid } from '../common/validation.js';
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const zMonth = z.string().regex(/^\d{4}-\d{2}$/, 'Tháng phải có dạng YYYY-MM.');

const ComponentInput = z.object({
  ma: z.string().trim().min(1).max(40),
  ten: z.string().trim().min(1, 'Cần tên thành phần.').max(200),
  loai: z.enum(['THU_NHAP', 'KHAU_TRU', 'DONG_GOP_CONG_TY']),
  cachTinh: z.enum(['CO_DINH_THEO_HD', 'THEO_CONG', 'THEO_GIO', 'NHAP_TAY', 'NHAP_TEP', 'CONG_THUC_NOI_BO', 'THEO_QUY_TAC_PHAP_LY']),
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
});

const CreateInput = z.object({ thang: zMonth, donViId: zUuid.nullable().optional(), ghiChu: zText(1000) });
const ItemInput = z.object({
  soTien: zMoney.nullable().optional(),
  layGoiY: z.boolean().optional(),
  boSua: z.boolean().optional(),
  lyDo: zText(500),
});
const DecideInput = z.object({ yKien: zText(1000), thayCho: zUuid.nullable().optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });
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
    if (input.boSua) {
      data = { editedById: null, editedAt: null, editReason: null };
    } else if (input.layGoiY) {
      if (item.suggestedAmount === null) throw new ConflictException('Khoản này không có giá trị gợi ý (quy tắc chưa có tham số).');
      data = { amount: item.suggestedAmount, source: 'GOI_Y_CHUA_XAC_NHAN', editedById: me.userId, editedAt: new Date(), editReason: input.lyDo };
    } else {
      if (input.soTien === undefined) throw new BadRequestException('Cần số tiền, hoặc lấy gợi ý, hoặc bỏ sửa.');
      if (item.source === 'TINH' && !item.editedAt && !input.lyDo) throw new BadRequestException('Ghi đè khoản tính tự động phải ghi lý do.');
      if (input.soTien !== null && input.soTien < 0n) throw new BadRequestException('Số tiền không được âm.');
      const component = await this.prisma.payComponent.findUniqueOrThrow({ where: { id: item.componentId } });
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
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'CHOT', projectId: null, userId: me.userId, after: { trangThai: 'DA_CHOT', lan: period.round + 1, tamUngDaTru: ids.length } });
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
      await writeAudit(tx, { entityType: 'PayrollPeriod', entityId: period.id, action: 'HUY_CHOT', projectId: null, userId: me.userId, before: { trangThai: 'DA_CHOT', lan: period.round }, after: { trangThai: 'NHAP', lyDo: input.lyDo } });
    });
    return this.detail(me, period.id);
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

  private async saveLine(tx: Db, lineId: string, defs: ComponentDef[], segments: ContractSegment[], work: WorkSnapshot, standardBp: number, prevItems: { componentId: string; amount: bigint | null; source: string; editedAt: Date | null }[], rules: Map<string, LegalRuleInput | null>, cfg: LuongConfig) {
    const existing = new Map<string, ExistingItem>(prevItems.map((i) => [i.componentId, { amount: i.amount, source: i.source as ExistingItem['source'], edited: i.editedAt !== null }]));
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

  private periodHead(r: { id: string; month: Date; scopeKey: string; orgUnitId: string | null; status: string; standardBp: number; round: number; createdById: string | null; submittedAt: Date | null; approvedAt: Date | null; closedAt: Date | null; unclosedAt: Date | null; uncloseReason: string | null; note: string | null }) {
    return {
      id: r.id, thang: r.month.toISOString().slice(0, 7), phamVi: r.scopeKey, donViId: r.orgUnitId, trangThai: r.status, congChuan: r.standardBp / FULL_BP, lanChot: r.round,
      nguoiLapId: r.createdById, trinhLuc: r.submittedAt, duyetLuc: r.approvedAt, chotLuc: r.closedAt, huyChotLuc: r.unclosedAt, lyDoHuyChot: r.uncloseReason, ghiChu: r.note,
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
    return {
      ...this.periodHead(p),
      thongBaoPhapLy: legalNotConfirmed ? LEGAL_BANNER : null,
      bangCong: p.attendanceRefs,
      thanhPhan: components.map((c) => ({ id: c.id, ma: c.code, ten: c.name, loai: c.kind, cachTinh: c.method, maQuyTac: c.legalRuleCode })),
      dong: p.lines.map((l) => {
        const own = salary || (l.employee.userId !== null && l.employee.userId === me.userId);
        const work = l.work as unknown as WorkSnapshot;
        return {
          id: l.id, nhanVienId: l.employeeId, ma: l.employee.code, hoTen: l.employee.fullName, laCuaToi: l.employee.userId !== null && l.employee.userId === me.userId,
          congTinhLuong: l.payBp / FULL_BP, congChuan: l.standardBp / FULL_BP, cong: work,
          hopDong: own ? l.contracts : segmentsFromJson(l.contracts).map((s) => ({ hopDongId: s.hopDongId, so: s.so, tu: s.tu, den: s.den, cong: s.cong, luong: null, phuCap: null, luongDongBaoHiem: null })),
          khoan: l.items.map((i) => ({ thanhPhanId: i.componentId, soTien: own ? money(i.amount) : null, nguon: i.source, goiY: own ? money(i.suggestedAmount) : null, maQuyTac: i.ruleCode, phienBanQuyTac: i.ruleVersion, daSuaTay: i.editedAt !== null, lyDoSua: i.editReason })),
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

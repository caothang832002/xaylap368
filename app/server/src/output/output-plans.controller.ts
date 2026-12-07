// M21-2 (docs/54 mục 3.2, 4.1, 5; kiểm thử M21 số 1, 2): kế hoạch sản lượng dự án và mục tiêu sản lượng công ty.
// - Kế hoạch theo hợp đồng nhận thầu × năm, có phiên bản (0 = ban đầu); dòng theo tháng × hạng mục (× dòng BOQ). Quý, năm là phép cộng.
// - Giá trị dòng có dòng BOQ do máy chủ tính = khối lượng × đơn giá của phiên bản hợp đồng hiệu lực ngày đầu tháng, làm tròn theo quy
//   tắc làm tròn của hợp đồng (output-plan-calc.ts). Dòng chỉ có hạng mục: người lập nhập giá trị.
// - Lập tay, nhập Excel (mẫu riêng của phần mềm), hoặc khởi tạo từ tiến độ M12 (hàm chia theo ngày làm việc dùng chung với M12-13).
// - Cảnh báo, không chặn: vượt khối lượng hợp đồng hiện hành (cộng đã thực hiện các năm trước theo nhật ký đã xác nhận và kế hoạch đã
//   duyệt của các năm sau), tháng ngoài thời hạn hợp đồng (ngày mốc hoàn thành hiện hành M11), hạng mục đang bị lệnh dừng (PL-08).
// - Duyệt qua bộ luồng duyệt chung M14 loại KE_HOACH_SAN_LUONG (bảng mặc định: vai trò có SAN_LUONG_KE_HOACH_DUYET — giám đốc dự án,
//   ban giám đốc). Người lập, người trình không tự duyệt (IAM-02). Phiên bản đã duyệt không sửa; điều chỉnh = phiên bản mới có lý do.
// - Che giá trị: ai xem được dự án thấy khối lượng; giá trị (đồng) chỉ trả cho người có SAN_LUONG_XEM, người khác nhận null.
// - Mục tiêu sản lượng công ty: ban giám đốc lập và duyệt (SAN_LUONG_KE_HOACH_DUYET toàn công ty), không bắt buộc bằng tổng kế hoạch
//   dự án; báo cáo công ty hiện cả hai và phần chênh. Kế hoạch công ty cộng PHẦN 368 (hàm chia liên danh có sẵn `ownShare`).
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { ownShare } from '../cashflow/debt-calc.js';
import { jvMembersOf } from '../cashflow/debt-queries.js';
import { milestoneRows } from '../changes/milestone-queries.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { MAX_COST_ROWS, MAX_COST_UPLOAD_BYTES, readUploadedWorkbook, resolveWbsCode, uploadedName, wbsLookup, XLSX_MIME, type UploadedExcel } from '../cost/cost-queries.js';
import { confirmedWorkLines, stoppedWbs } from '../diary/diary-queries.js';
import { projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity, roundingRuleOf, type Money } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { scaled } from '../purchasing/purchasing-queries.js';
import { contractBoqWithPrice, type BoqPriceInfo } from '../schedule/period-plan-queries.js';
import { projectCalendar, scheduleOr404 } from '../schedule/schedule-queries.js';
import {
  findPlanTable, firstDayOfMonth, lastDayOfMonth, monthsOutsideTerm, overContractQuantityWarnings, planLineAmount, quarterOf, rollUp, splitScheduleIntoMonths,
} from './output-plan-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(1000);
const zYear = z.number().int().min(2000, 'Năm không hợp lệ.').max(2100, 'Năm không hợp lệ.');
const zMonth = z.number().int().min(1, 'Tháng phải từ 1 đến 12.').max(12, 'Tháng phải từ 1 đến 12.');
const zQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const q = parseQuantity(typeof value === 'number' ? value.toFixed(4) : String(value));
  if (q === null || q < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số không âm (tối đa 4 chữ số lẻ).' });
    return z.NEVER;
  }
  return q;
});

const HeaderInput = z.object({
  /** Bỏ trống khi dự án chỉ có một hợp đồng nhận thầu. */
  hopDongId: zUuid.nullable().optional(),
  nam: zYear,
  ngayHieuLuc: zDate.optional(),
  lyDo: zText(1000),
  thayDoiCanCuId: zUuid.nullable().optional(),
  ghiChu: zText(1000),
  saoTuPhienBanDaDuyet: z.boolean().optional(),
});
const HeaderUpdateInput = z.object({ ngayHieuLuc: zDate.optional(), lyDo: zText(1000), thayDoiCanCuId: zUuid.nullable().optional(), ghiChu: zText(1000) });
const LineInput = z.object({
  thang: zMonth,
  /** Trống = chung toàn dự án; có dòng BOQ mà trống thì lấy hạng mục của dòng BOQ. */
  hangMucId: zUuid.nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  khoiLuong: zQuantity.nullable().optional(),
  /** Chỉ dùng khi không có dòng BOQ (có dòng BOQ thì máy chủ tự tính, giá trị gửi lên bị bỏ qua). */
  giaTri: zMoney.nullable().optional(),
  /** M32-11 (docs/67 mục 3.5, 6.11): kế hoạch nghiệm thu (doanh thu) của tháng, đồng sau thuế. Dòng không BOQ chỉ ghi ô này thì giá trị sản lượng = 0. */
  keHoachNghiemThu: zMoney.nullable().optional(),
  toDoiId: zUuid.nullable().optional(),
  ghiChu: zText(500),
});
const LinesInput = z.object({ dong: z.array(LineInput).max(MAX_COST_ROWS) });
const FromScheduleInput = z.object({ tienDoId: zUuid.optional(), cheDo: z.enum(['THAY', 'THEM']).optional() });
const ReasonInput = z.object({ lyDo: zReason });
const DecideInput = z.object({ thayCho: zUuid.nullable().optional() });
const ReturnInput = ReasonInput.extend({ thayCho: zUuid.nullable().optional() });
const TargetInput = z.object({ nam: zYear, thang: zMonth.nullable().optional(), giaTri: zMoney, ghiChu: zText(1000) });
const TargetUpdateInput = z.object({ giaTri: zMoney.optional(), ghiChu: zText(1000) });

const OPEN_STATUSES = ['NHAP', 'CHO_DUYET'] as const;
const LOCKED = 'Phiên bản kế hoạch sản lượng đã duyệt không sửa được; muốn điều chỉnh hãy lập phiên bản mới có lý do.';

type Plan = Awaited<ReturnType<typeof outputPlanOr404>>;
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type Contract = Awaited<ReturnType<typeof getContractOr404>>;

interface LineDraft {
  month: number;
  wbsNodeId: string | null;
  boqLineKey: string | null;
  quantity: bigint | null;
  /** Chỉ dùng khi không có dòng BOQ. */
  amount: Money | null;
  /** M32-11: kế hoạch nghiệm thu tháng (null = 0). */
  acceptance?: Money | null;
  crewId: string | null;
  note: string | null;
}

interface LineWrite {
  month: number;
  wbsNodeId: string | null;
  boqLineKey: string | null;
  quantity: string | null;
  amount: Money;
  plannedAcceptanceAmount: Money;
  crewId: string | null;
  note: string | null;
}

export async function outputPlanOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.outputPlan.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy kế hoạch sản lượng.');
  return row;
}

function assertDraft(plan: Plan): void {
  if (plan.status === 'DA_DUYET') throw new ConflictException(LOCKED);
  if (plan.status !== 'NHAP') throw new ConflictException(plan.status === 'CHO_DUYET' ? 'Kế hoạch sản lượng đang chờ duyệt nên không sửa được; người duyệt trả lại thì mới sửa.' : 'Phiên bản kế hoạch sản lượng đã hủy.');
}

/** M14: thông tin phiên bản kế hoạch đưa cho bộ luồng duyệt chung (không so số tiền). */
function planDocInfo(p: { projectId: string; contractId: string; createdById: string | null; year: number; version: number }): DocInfo {
  return { projectId: p.projectId, contractId: p.contractId, amount: null, days: null, creatorId: p.createdById, title: `Kế hoạch sản lượng năm ${p.year} phiên bản ${p.version}` };
}

function planLegacy(p: Plan) {
  return { info: planDocInfo(p), submittedById: p.submittedById, submittedAt: p.submittedAt };
}

/** Đơn giá dòng BOQ theo tháng: phiên bản hợp đồng hiệu lực ngày đầu tháng; dòng chưa có ở phiên bản đó thì lấy phiên bản mới nhất có dòng (cảnh báo). */
class BoqPriceBook {
  private readonly byMonth = new Map<number, Map<string, BoqPriceInfo>>();
  private latest: Map<string, BoqPriceInfo> | null = null;
  constructor(private readonly scoped: ScopedPrisma, private readonly contractId: string, private readonly year: number) {}

  async current(): Promise<Map<string, BoqPriceInfo>> {
    if (!this.latest) this.latest = await contractBoqWithPrice(this.scoped, this.contractId, today());
    return this.latest;
  }

  async priceAt(month: number, key: string): Promise<{ info: BoqPriceInfo; fallback: boolean } | null> {
    let map = this.byMonth.get(month);
    if (!map) {
      map = await contractBoqWithPrice(this.scoped, this.contractId, firstDayOfMonth(this.year, month));
      this.byMonth.set(month, map);
    }
    const hit = map.get(key);
    if (hit) return { info: hit, fallback: false };
    const any = await this.scoped.boqLine.findFirst({
      where: { lineKey: key, version: { contractId: this.contractId, status: { not: 'HUY' } } },
      orderBy: { version: { seq: 'desc' } },
      select: { code: true, description: true, unit: true, quantity: true, unitPrice: true, wbsNodeId: true },
    });
    if (!any) return null;
    return { info: { ma: any.code, noiDung: any.description, donVi: any.unit, quantity: scaled(any.quantity), unitPrice: any.unitPrice, wbsNodeId: any.wbsNodeId }, fallback: true };
  }
}

@Controller()
export class OutputPlansController {
  constructor(private readonly prisma: PrismaService) {}

  /** Tệp mẫu Excel để lập kế hoạch sản lượng rồi nhập vào phần mềm (bố cục riêng của phần mềm). */
  @Get('tep-mau-ke-hoach-san-luong')
  async template(): Promise<StreamableFile> {
    const buffer = await writeTableXlsx(
      'Kế hoạch',
      'Mẫu nhập kế hoạch sản lượng — mỗi dòng một tháng × hạng mục (× dòng BOQ). Có mã dòng BOQ thì ghi khối lượng, phần mềm tự tính giá trị theo đơn giá hợp đồng; không có dòng BOQ thì ghi giá trị (số nguyên đồng). Mã hạng mục để trống là chung toàn dự án.',
      [
        { header: 'Tháng', key: 'month', width: 8 },
        { header: 'Mã hạng mục', key: 'wbs', width: 16 },
        { header: 'Mã dòng BOQ', key: 'boq', width: 16 },
        { header: 'Khối lượng', key: 'quantity', width: 14 },
        { header: 'Giá trị', key: 'amount', width: 18 },
        { header: 'Mã tổ đội', key: 'crew', width: 14 },
        { header: 'Ghi chú', key: 'note', width: 40 },
      ],
      [],
    );
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: 'attachment; filename="mau-nhap-ke-hoach-san-luong.xlsx"' });
  }

  @Get('du-an/:projectId/san-luong/ke-hoach')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') yearText?: string, @Query('hopDongId') contractId?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const year = yearText ? parseInput(zYear, Number(yearText)) : undefined;
    const rows = await scoped.outputPlan.findMany({
      where: { projectId, ...(year ? { year } : {}), ...(contractId && zUuid.safeParse(contractId).success ? { contractId } : {}) },
      orderBy: [{ year: 'desc' }, { contractId: 'asc' }, { version: 'asc' }],
    });
    const totals = rows.length ? await scoped.outputPlanLine.groupBy({ by: ['planId'], where: { planId: { in: rows.map((r) => r.id) } }, _sum: { amount: true }, _count: { _all: true } }) : [];
    const totalOf = new Map(totals.map((t) => [t.planId, { amount: t._sum.amount ?? 0n, count: t._count._all }]));
    const names = await userNames(this.prisma, rows.flatMap((r) => [r.createdById, r.approvedById]));
    const visible = can(me, 'SAN_LUONG_XEM', projectId);
    return {
      duocXemGiaTri: visible,
      phienBan: rows.map((r) => ({ ...this.headerView(r, names), soDong: totalOf.get(r.id)?.count ?? 0, tongGiaTri: visible ? (totalOf.get(r.id)?.amount ?? 0n) : null })),
    };
  }

  /** Lập phiên bản kế hoạch mới (nháp). Đã có phiên bản được duyệt cùng hợp đồng, cùng năm thì là bản điều chỉnh: bắt buộc lý do, mặc định chép dòng của bản đã duyệt mới nhất. */
  @Post('du-an/:projectId/san-luong/ke-hoach')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', projectId);
    const input = parseInput(HeaderInput, body);
    const contract = await this.resolveContract(scoped, projectId, input.hopDongId ?? null);
    const existing = await scoped.outputPlan.findMany({ where: { projectId, contractId: contract.id, year: input.nam }, orderBy: { version: 'asc' } });
    if (existing.some((p) => (OPEN_STATUSES as readonly string[]).includes(p.status))) {
      throw new ConflictException(`Hợp đồng ${contract.number} đang có một phiên bản kế hoạch sản lượng năm ${input.nam} nháp hoặc chờ duyệt; hãy hoàn tất hoặc hủy phiên bản đó trước.`);
    }
    const approved = existing.filter((p) => p.status === 'DA_DUYET').at(-1) ?? null;
    await this.assertHeader(scoped, projectId, input, approved !== null);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.outputPlan.create({
        data: {
          projectId, contractId: contract.id, year: input.nam, version: (existing.at(-1)?.version ?? -1) + 1, effectiveDate: input.ngayHieuLuc ?? today(),
          reason: input.lyDo || null, basisChangeId: input.thayDoiCanCuId ?? null, note: input.ghiChu || null, createdById: me.userId,
        },
      });
      const copy = approved && input.saoTuPhienBanDaDuyet !== false;
      if (copy) {
        const lines = await tx.outputPlanLine.findMany({ where: { planId: approved.id }, orderBy: { sortOrder: 'asc' } });
        if (lines.length) await tx.outputPlanLine.createMany({ data: lines.map(({ id: _id, planId: _planId, ...l }) => ({ ...l, planId: row.id })) });
      }
      await writeAudit(tx, { entityType: 'OutputPlan', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: { ...row, saoTuPhienBan: copy ? approved.version : null } });
      return row;
    });
    return this.detailView(me, scoped, created);
  }

  @Get('ke-hoach-san-luong/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.detailView(me, scoped, await outputPlanOr404(scoped, id));
  }

  @Put('ke-hoach-san-luong/:id')
  async updateHeader(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', before.projectId);
    assertDraft(before);
    const input = parseInput(HeaderUpdateInput, body);
    const merged = {
      nam: before.year,
      ngayHieuLuc: input.ngayHieuLuc ?? before.effectiveDate,
      lyDo: input.lyDo === undefined ? before.reason : input.lyDo,
      thayDoiCanCuId: input.thayDoiCanCuId === undefined ? before.basisChangeId : input.thayDoiCanCuId,
      ghiChu: input.ghiChu === undefined ? before.note : input.ghiChu,
    };
    await this.assertHeader(scoped, before.projectId, merged, before.version > 0);
    const after = await scoped.$transaction(async (tx) => {
      const row = await tx.outputPlan.update({ where: { id }, data: { effectiveDate: merged.ngayHieuLuc, reason: merged.lyDo || null, basisChangeId: merged.thayDoiCanCuId ?? null, note: merged.ghiChu || null } });
      await writeAudit(tx, { entityType: 'OutputPlan', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    return this.detailView(me, scoped, after);
  }

  /** Ghi lại toàn bộ dòng kế hoạch (thay hết). Dòng có dòng BOQ: máy chủ tính giá trị; dòng chỉ có hạng mục: lấy giá trị người lập nhập. */
  @Put('ke-hoach-san-luong/:id/dong')
  async replaceLines(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', plan.projectId);
    assertDraft(plan);
    const input = parseInput(LinesInput, body);
    const drafts: LineDraft[] = input.dong.map((l) => ({
      month: l.thang, wbsNodeId: l.hangMucId ?? null, boqLineKey: l.dongBoqKey ?? null, quantity: l.khoiLuong ?? null, amount: l.giaTri ?? null, acceptance: l.keHoachNghiemThu ?? null, crewId: l.toDoiId ?? null, note: l.ghiChu || null,
    }));
    const { lines, problems } = await this.prepareLines(scoped, plan, drafts, (i) => `Dòng ${i + 1}`);
    if (problems.length) throw new BadRequestException({ message: 'Dòng kế hoạch chưa hợp lệ.', chiTiet: problems });
    await this.writeLines(scoped, me, plan, lines, 'THAY', 'Nhập tay');
    return this.detailView(me, scoped, plan);
  }

  /**
   * Khởi tạo từ tiến độ M12 (mục 4.1): mỗi dòng khối lượng của công việc chia cho các tháng theo số ngày làm việc (lịch làm việc của dự án,
   * hàm chia dùng chung với M12-13), phần lẻ dồn tháng cuối của công việc; hạng mục theo công việc. Chỉ giữ các tháng thuộc năm của kế hoạch.
   */
  @Post('ke-hoach-san-luong/:id/khoi-tao-tu-tien-do')
  async fromSchedule(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', plan.projectId);
    assertDraft(plan);
    const input = parseInput(FromScheduleInput, body ?? {});
    const schedule = input.tienDoId
      ? await scheduleOr404(scoped, input.tienDoId)
      : ((await scoped.schedule.findFirst({ where: { projectId: plan.projectId, contractId: plan.contractId, status: 'DANG_DUNG' } }))
        ?? (await scoped.schedule.findFirst({ where: { projectId: plan.projectId, contractId: null, status: 'DANG_DUNG' } })));
    if (!schedule) throw new NotFoundException('Không tìm thấy bản tiến độ đang dùng của hợp đồng này.');
    if (schedule.projectId !== plan.projectId) throw new BadRequestException('Bản tiến độ không thuộc dự án này.');
    if (schedule.contractId && schedule.contractId !== plan.contractId) throw new BadRequestException('Bản tiến độ đang gắn với hợp đồng khác.');

    const [{ calendar }, tasks, current] = await Promise.all([
      projectCalendar(this.prisma, scoped, plan.projectId),
      scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id, kind: { not: 'TOM_TAT' } }, include: { quantities: true }, orderBy: [{ plannedStart: 'asc' }, { sortOrder: 'asc' }] }),
      contractBoqWithPrice(scoped, plan.contractId, today()),
    ]);
    const slices = splitScheduleIntoMonths(
      calendar,
      tasks.flatMap((t) => t.quantities.map((q) => ({
        taskId: t.id, plannedStart: t.plannedStart, plannedEnd: t.plannedEnd, wbsNodeId: t.wbsNodeId ?? current.get(q.boqLineKey)?.wbsNodeId ?? null, boqLineKey: q.boqLineKey, quantity: scaled(q.plannedQuantity),
      }))),
      plan.year,
    );
    // Gộp theo tháng × hạng mục × dòng BOQ (nhiều công việc cùng làm một dòng trong tháng thì cộng).
    const grouped = new Map<string, LineDraft>();
    for (const s of slices) {
      const key = `${s.month}|${s.wbsNodeId ?? ''}|${s.boqLineKey}`;
      const g = grouped.get(key);
      if (g) g.quantity = (g.quantity ?? 0n) + s.quantity;
      else grouped.set(key, { month: s.month, wbsNodeId: s.wbsNodeId, boqLineKey: s.boqLineKey, quantity: s.quantity, amount: null, crewId: null, note: null });
    }
    const drafts = [...grouped.values()].sort((a, b) => a.month - b.month || (current.get(a.boqLineKey!)?.ma ?? '').localeCompare(current.get(b.boqLineKey!)?.ma ?? '', 'vi'));
    const { lines, problems } = await this.prepareLines(scoped, plan, drafts, (i) => `Dòng khởi tạo ${i + 1}`);
    if (problems.length) throw new BadRequestException({ message: 'Không khởi tạo được từ tiến độ.', chiTiet: problems });
    await this.writeLines(scoped, me, plan, lines, input.cheDo ?? 'THAY', `Tiến độ ${schedule.name}`);
    return this.detailView(me, scoped, plan);
  }

  /** Nhập Excel theo mẫu: `ghi=1` mới ghi (không thì chỉ đọc thử), `them=1` thêm vào các dòng đang có. Lỗi theo dòng bằng tiếng Việt. */
  @Post('ke-hoach-san-luong/:id/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedExcel | undefined, @Query('ghi') commit?: string, @Query('them') append?: string) {
    const scoped = this.prisma.forUser(me);
    const plan = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', plan.projectId);
    assertDraft(plan);
    const found = findPlanTable(await readUploadedWorkbook(file));
    if (!found) throw new BadRequestException('Không tìm thấy bảng kế hoạch: cần cột "Tháng" và cột "Khối lượng" hoặc "Giá trị" (và "Mã hạng mục", "Mã dòng BOQ", "Mã tổ đội", "Ghi chú" nếu có).');
    const problems: string[] = [];
    if (found.rows.length > MAX_COST_ROWS) problems.push(`Tệp có ${found.rows.length} dòng, vượt giới hạn ${MAX_COST_ROWS} dòng một lần nhập.`);
    if (!found.rows.length) problems.push('Bảng kế hoạch không có dòng dữ liệu nào.');
    const wbs = await wbsLookup(scoped, plan.projectId);
    const current = await contractBoqWithPrice(scoped, plan.contractId, today());
    const boqByCode = new Map<string, string[]>();
    for (const [key, info] of current) if (info.ma) boqByCode.set(info.ma.trim().toLowerCase(), [...(boqByCode.get(info.ma.trim().toLowerCase()) ?? []), key]);
    const crewCodes = [...new Set(found.rows.map((r) => r.crew).filter(Boolean))];
    const crews = crewCodes.length ? await this.prisma.crew.findMany({ where: { code: { in: crewCodes } }, select: { id: true, code: true } }) : [];
    const crewByCode = new Map(crews.map((c) => [c.code, c.id]));
    const drafts: LineDraft[] = [];
    const rowNumbers: number[] = [];
    for (const row of found.rows.slice(0, MAX_COST_ROWS)) {
      const at = `Dòng ${row.rowNumber}`;
      const before = problems.length;
      if (row.month === null) problems.push(`${at}: tháng "${row.monthText}" không hợp lệ (phải từ 1 đến 12).`);
      const node = resolveWbsCode(wbs, row.wbs);
      if ('error' in node) problems.push(`${at}: ${node.error}.`);
      let boqKey: string | null = null;
      if (row.boq) {
        const keys = boqByCode.get(row.boq.toLowerCase());
        if (!keys) problems.push(`${at}: không có dòng BOQ mã "${row.boq}" trong phiên bản hợp đồng hiện hành.`);
        else if (keys.length > 1) problems.push(`${at}: mã dòng BOQ "${row.boq}" trùng ${keys.length} dòng nên không biết lấy dòng nào.`);
        else boqKey = keys[0]!;
      }
      if (row.quantityText !== '' && row.quantity === null) problems.push(`${at}: khối lượng "${row.quantityText}" không hợp lệ.`);
      if (row.amountText !== '' && row.amount === null) problems.push(`${at}: giá trị "${row.amountText}" không hợp lệ (phải là số nguyên đồng).`);
      let crewId: string | null = null;
      if (row.crew) {
        crewId = crewByCode.get(row.crew) ?? null;
        if (!crewId) problems.push(`${at}: không có tổ đội mã "${row.crew}".`);
      }
      if (problems.length > before) continue;
      drafts.push({ month: row.month!, wbsNodeId: 'id' in node ? node.id : null, boqLineKey: boqKey, quantity: row.quantity, amount: row.amount, crewId, note: row.note.slice(0, 500) || null });
      rowNumbers.push(row.rowNumber);
    }
    const prepared = await this.prepareLines(scoped, plan, drafts, (i) => `Dòng ${rowNumbers[i]}`);
    problems.push(...prepared.problems);
    const write = commit === '1' && problems.length === 0;
    if (write) await this.writeLines(scoped, me, plan, prepared.lines, append === '1' ? 'THEM' : 'THAY', `Tệp ${uploadedName(file!)}`);
    const visible = can(me, 'SAN_LUONG_XEM', plan.projectId);
    return { trangTinh: found.sheetName, soDongDoc: found.rows.length, soDongHopLe: prepared.lines.length, tongGiaTri: visible ? prepared.lines.reduce((s, l) => s + l.amount, 0n) : null, loi: problems, daGhi: write };
  }

  // ---------------------------------------------------------------- Luồng duyệt (M14 loại KE_HOACH_SAN_LUONG)

  @Post('ke-hoach-san-luong/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', before.projectId);
    assertDraft(before);
    if (!(await scoped.outputPlanLine.count({ where: { planId: id } }))) throw new ConflictException('Kế hoạch sản lượng chưa có dòng nào nên chưa trình duyệt được.');
    if (before.version > 0 && !before.reason) throw new ConflictException('Phiên bản điều chỉnh phải ghi lý do trước khi trình duyệt.');
    return this.transition(me, scoped, before, 'TRINH_DUYET', { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date(), returnReason: null }, async (tx) => {
      await startDocumentApproval(tx, this.prisma, me, 'KE_HOACH_SAN_LUONG', before.id, planDocInfo(before));
    });
  }

  /** Duyệt: quyết định của cấp đang chờ ở bộ luồng duyệt chung; người lập, người trình không tự duyệt (IAM-02). Còn cấp sau thì vẫn chờ duyệt. */
  @Post('ke-hoach-san-luong/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException(before.status === 'DA_DUYET' ? 'Phiên bản kế hoạch này đã được duyệt.' : 'Phiên bản kế hoạch chưa được trình duyệt.');
    requireDifferentApprover(before.createdById, me.userId);
    const { thayCho } = parseInput(DecideInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'KE_HOACH_SAN_LUONG', before.id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: planLegacy(before) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'OutputPlan', entityId: before.id, action: 'DUYET_CAP', projectId: before.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.outputPlan.updateMany({ where: { id: before.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản kế hoạch vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'OutputPlan', entityId: before.id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return this.detailView(me, scoped, await outputPlanOr404(scoped, id));
  }

  @Post('ke-hoach-san-luong/:id/tra-lai')
  async returnToDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được phiên bản đang chờ duyệt.');
    const { lyDo, thayCho } = parseInput(ReturnInput, body);
    return this.transition(me, scoped, before, 'TRA_LAI', { status: 'NHAP', returnReason: lyDo }, async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'KE_HOACH_SAN_LUONG', before.id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy: planLegacy(before) });
    });
  }

  /** Hủy phiên bản nháp hoặc chờ duyệt (lập nhầm). Phiên bản đã duyệt không hủy: lập phiên bản điều chỉnh. */
  @Post('ke-hoach-san-luong/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await outputPlanOr404(scoped, id);
    requirePermission(me, 'SAN_LUONG_KE_HOACH_SUA', before.projectId);
    if (before.status === 'DA_DUYET') throw new ConflictException(LOCKED);
    if (before.status === 'HUY') throw new ConflictException('Phiên bản kế hoạch đã hủy rồi.');
    const { lyDo } = parseInput(ReasonInput, body);
    return this.transition(me, scoped, before, 'HUY', { status: 'HUY', cancelReason: lyDo }, (tx) => cancelDocumentApproval(tx, me, 'KE_HOACH_SAN_LUONG', before.id, lyDo));
  }

  // ---------------------------------------------------------------- Tổng hợp theo phiên bản được chọn

  /**
   * Kế hoạch theo tháng, quý, năm của một hợp đồng trong năm, LUÔN ghi rõ đang lấy phiên bản nào: mặc định bản đã duyệt có hiệu lực mới
   * nhất (ngày hiệu lực ≤ hôm nay); `phienBan` chọn một phiên bản đã duyệt khác (ví dụ 0 để so với kế hoạch gốc).
   */
  @Get('du-an/:projectId/san-luong/ke-hoach/tong-hop')
  async summary(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') yearText: string, @Query('hopDongId') contractId?: string, @Query('phienBan') versionText?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const year = parseInput(zYear, Number(yearText));
    const contract = await this.resolveContract(scoped, projectId, contractId ?? null);
    const approved = await scoped.outputPlan.findMany({ where: { projectId, contractId: contract.id, year, status: 'DA_DUYET' }, orderBy: { version: 'asc' } });
    let chosen: (typeof approved)[number] | null;
    if (versionText !== undefined && versionText !== '') {
      const v = Number(versionText);
      chosen = approved.find((p) => p.version === v) ?? null;
      if (!chosen) throw new NotFoundException(`Không có phiên bản ${versionText} đã duyệt của kế hoạch sản lượng năm ${year}.`);
    } else {
      const now = today();
      chosen = approved.filter((p) => p.effectiveDate <= now).at(-1) ?? approved.at(-1) ?? null;
    }
    const visible = can(me, 'SAN_LUONG_XEM', projectId);
    if (!chosen) return { nam: year, hopDongId: contract.id, dangSoVoi: null, duocXemGiaTri: visible, thang: [], quy: [], tongNam: null, ghiChu: 'Chưa có phiên bản kế hoạch sản lượng nào được duyệt.' };
    const lines = await scoped.outputPlanLine.findMany({ where: { planId: chosen.id } });
    const byMonth = new Map<number, Money>();
    for (const l of lines) byMonth.set(l.month, (byMonth.get(l.month) ?? 0n) + l.amount);
    const r = rollUp(byMonth);
    return {
      nam: year,
      hopDongId: contract.id,
      dangSoVoi: { id: chosen.id, phienBan: chosen.version, ngayHieuLuc: chosen.effectiveDate, nhan: `Phiên bản ${chosen.version}${chosen.version === 0 ? ' (kế hoạch gốc)' : ''} đã duyệt, hiệu lực từ ${chosen.effectiveDate.toISOString().slice(0, 10)}` },
      cacPhienBanDaDuyet: approved.map((p) => ({ id: p.id, phienBan: p.version, ngayHieuLuc: p.effectiveDate })),
      duocXemGiaTri: visible,
      thang: r.thang.map((t) => ({ thang: t.thang, giaTri: visible ? t.giaTri : null })),
      quy: r.quy.map((q) => ({ quy: q.quy, giaTri: visible ? q.giaTri : null })),
      tongNam: visible ? r.nam : null,
    };
  }

  // ---------------------------------------------------------------- Kế hoạch và mục tiêu công ty

  /**
   * Kế hoạch sản lượng công ty = Σ kế hoạch đã duyệt có hiệu lực của các dự án (phần 368 theo hàm chia liên danh có sẵn) theo tháng, cạnh
   * mục tiêu công ty đã duyệt và phần chênh. Chỉ cộng dự án người xem thấy và có SAN_LUONG_XEM.
   */
  @Get('san-luong/cong-ty')
  async company(@CurrentUser() me: UserContext, @Query('nam') yearText: string) {
    const scoped = this.prisma.forUser(me);
    const year = parseInput(zYear, Number(yearText));
    const now = today();
    const plans = await scoped.outputPlan.findMany({ where: { year, status: 'DA_DUYET' }, orderBy: { version: 'asc' } });
    // Mỗi (dự án, hợp đồng): bản đã duyệt đang có hiệu lực mới nhất; chưa bản nào tới ngày hiệu lực thì lấy bản đã duyệt mới nhất.
    const grouped = new Map<string, (typeof plans)[number][]>();
    for (const p of plans) {
      if (!can(me, 'SAN_LUONG_XEM', p.projectId)) continue;
      const key = `${p.projectId}|${p.contractId}`;
      grouped.set(key, [...(grouped.get(key) ?? []), p]);
    }
    const effective = new Map<string, (typeof plans)[number]>();
    for (const [key, list] of grouped) effective.set(key, list.filter((p) => p.effectiveDate <= now).at(-1) ?? list.at(-1)!);
    const planIds = [...effective.values()].map((p) => p.id);
    const lines = planIds.length ? await scoped.outputPlanLine.findMany({ where: { planId: { in: planIds } }, select: { planId: true, month: true, amount: true } }) : [];
    const projects = await scoped.project.findMany({ where: { id: { in: [...new Set([...effective.values()].map((p) => p.projectId))] } }, select: { id: true, name: true } });
    const projectName = new Map(projects.map((p) => [p.id, p.name]));
    const companyByMonth = new Map<number, Money>();
    const rows: { duAnId: string; tenDuAn: string; hopDongId: string; soHopDong: string; phienBan: number; tong368: Money; thang: { thang: number; giaTri368: Money }[] }[] = [];
    for (const p of effective.values()) {
      const contract = await getContractOr404(scoped, p.contractId);
      const members = await jvMembersOf(scoped, contract.id);
      const partyB = await this.prisma.partner.findUnique({ where: { id: contract.partyBId }, select: { isInternal: true } });
      const share = { direction: contract.direction, partyBIsInternal: partyB?.isInternal ?? false, members };
      const byMonth = new Map<number, Money>();
      for (const l of lines) if (l.planId === p.id) byMonth.set(l.month, (byMonth.get(l.month) ?? 0n) + l.amount);
      const months = [...byMonth.entries()].sort((a, b) => a[0] - b[0]).map(([m, amount]) => ({ thang: m, giaTri368: ownShare(amount, share, null) }));
      for (const m of months) companyByMonth.set(m.thang, (companyByMonth.get(m.thang) ?? 0n) + m.giaTri368);
      rows.push({ duAnId: p.projectId, tenDuAn: projectName.get(p.projectId) ?? '', hopDongId: contract.id, soHopDong: contract.number, phienBan: p.version, tong368: months.reduce((s, m) => s + m.giaTri368, 0n), thang: months });
    }
    const targets = await this.prisma.companyOutputTarget.findMany({ where: { year, status: 'DA_DUYET' } });
    const yearTarget = targets.find((t) => t.month === null) ?? null;
    const monthTarget = new Map(targets.filter((t) => t.month !== null).map((t) => [t.month!, t.amount]));
    const r = rollUp(companyByMonth);
    return {
      nam: year,
      ghiChu: 'Kế hoạch công ty là tổng phần của 368 trong kế hoạch đã duyệt có hiệu lực của các dự án bạn được xem; mục tiêu công ty do ban giám đốc đặt, không bắt buộc bằng tổng kế hoạch.',
      thang: r.thang.map((t) => {
        const target = monthTarget.get(t.thang) ?? null;
        return { thang: t.thang, keHoach368: t.giaTri, mucTieu: target, chenhLech: target === null ? null : t.giaTri - target };
      }),
      quy: r.quy.map((q) => ({ quy: q.quy, keHoach368: q.giaTri })),
      tongNam: { keHoach368: r.nam, mucTieu: yearTarget?.amount ?? null, chenhLech: yearTarget ? r.nam - yearTarget.amount : null },
      duAn: rows.sort((a, b) => a.tenDuAn.localeCompare(b.tenDuAn, 'vi')),
    };
  }

  @Get('san-luong/muc-tieu-cong-ty')
  async targets(@CurrentUser() me: UserContext, @Query('nam') yearText?: string) {
    if (!can(me, 'SAN_LUONG_XEM', null) && !can(me, 'SAN_LUONG_KE_HOACH_DUYET', null)) requirePermission(me, 'SAN_LUONG_XEM', null);
    const year = yearText ? parseInput(zYear, Number(yearText)) : undefined;
    const rows = await this.prisma.companyOutputTarget.findMany({ where: year ? { year } : {}, orderBy: [{ year: 'desc' }, { month: 'asc' }, { createdAt: 'asc' }] });
    const names = await userNames(this.prisma, rows.flatMap((r) => [r.createdById, r.approvedById]));
    return rows.map((r) => this.targetView(r, names));
  }

  @Post('san-luong/muc-tieu-cong-ty')
  async createTarget(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'SAN_LUONG_KE_HOACH_DUYET', null);
    const input = parseInput(TargetInput, body);
    if (input.giaTri < 0n) throw new BadRequestException('Giá trị mục tiêu không được âm.');
    const month = input.thang ?? null;
    if (await this.prisma.companyOutputTarget.count({ where: { year: input.nam, month, status: 'NHAP' } })) {
      throw new ConflictException(`Đã có mục tiêu ${month ? `tháng ${month}/` : 'năm '}${input.nam} đang nháp; hãy sửa hoặc hủy bản đó.`);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.companyOutputTarget.create({ data: { year: input.nam, month, amount: input.giaTri, note: input.ghiChu || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'CompanyOutputTarget', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return this.targetView(row, await userNames(this.prisma, [row.createdById]));
  }

  @Put('san-luong/muc-tieu-cong-ty/:id')
  async updateTarget(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'SAN_LUONG_KE_HOACH_DUYET', null);
    const before = await this.targetOr404(id);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được mục tiêu đang nháp; mục tiêu đã duyệt muốn đổi thì lập mục tiêu mới.');
    const input = parseInput(TargetUpdateInput, body);
    if (input.giaTri !== undefined && input.giaTri < 0n) throw new BadRequestException('Giá trị mục tiêu không được âm.');
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.companyOutputTarget.update({ where: { id }, data: { amount: input.giaTri ?? before.amount, note: input.ghiChu === undefined ? before.note : input.ghiChu || null } });
      await writeAudit(tx, { entityType: 'CompanyOutputTarget', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: updated });
      return updated;
    });
    return this.targetView(row, await userNames(this.prisma, [row.createdById, row.approvedById]));
  }

  /** Duyệt mục tiêu (ban giám đốc, người lập không tự duyệt). Mục tiêu đã duyệt trước đó cùng năm/tháng chuyển sang hủy (được thay thế). */
  @Post('san-luong/muc-tieu-cong-ty/:id/duyet')
  async approveTarget(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'SAN_LUONG_KE_HOACH_DUYET', null);
    const before = await this.targetOr404(id);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ duyệt được mục tiêu đang nháp.');
    requireDifferentApprover(before.createdById, me.userId);
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.companyOutputTarget.updateMany({ where: { year: before.year, month: before.month, status: 'DA_DUYET' }, data: { status: 'HUY', cancelReason: 'Được thay bằng mục tiêu mới đã duyệt.' } });
      const changed = await tx.companyOutputTarget.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Mục tiêu vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'CompanyOutputTarget', entityId: id, action: 'DUYET', projectId: null, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_DUYET' } });
      return tx.companyOutputTarget.findUniqueOrThrow({ where: { id } });
    });
    return this.targetView(row, await userNames(this.prisma, [row.createdById, row.approvedById]));
  }

  @Post('san-luong/muc-tieu-cong-ty/:id/huy')
  async cancelTarget(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'SAN_LUONG_KE_HOACH_DUYET', null);
    const before = await this.targetOr404(id);
    if (before.status === 'HUY') throw new ConflictException('Mục tiêu đã hủy rồi.');
    const { lyDo } = parseInput(ReasonInput, body);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.companyOutputTarget.update({ where: { id }, data: { status: 'HUY', cancelReason: lyDo } });
      await writeAudit(tx, { entityType: 'CompanyOutputTarget', entityId: id, action: 'HUY', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HUY', lyDo } });
      return updated;
    });
    return this.targetView(row, await userNames(this.prisma, [row.createdById, row.approvedById]));
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async targetOr404(id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.companyOutputTarget.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy mục tiêu sản lượng công ty.');
    return row;
  }

  private targetView(r: Awaited<ReturnType<OutputPlansController['targetOr404']>>, names: Map<string, string>) {
    return {
      id: r.id, nam: r.year, thang: r.month, giaTri: r.amount, trangThai: r.status, ghiChu: r.note,
      nguoiLapId: r.createdById, nguoiLap: r.createdById ? (names.get(r.createdById) ?? null) : null,
      nguoiDuyetId: r.approvedById, nguoiDuyet: r.approvedById ? (names.get(r.approvedById) ?? null) : null, duyetLuc: r.approvedAt, lyDoHuy: r.cancelReason,
    };
  }

  /** Hợp đồng nhận thầu của dự án: theo mã gửi lên; bỏ trống thì dự án phải có đúng một hợp đồng nhận thầu. */
  private async resolveContract(scoped: ScopedPrisma, projectId: string, contractId: string | null): Promise<Contract> {
    if (contractId) {
      const contract = await getContractOr404(scoped, contractId);
      if (contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
      if (contract.direction !== 'NHAN_THAU') throw new BadRequestException('Kế hoạch sản lượng lập theo hợp đồng nhận thầu (đơn giá nhận thầu).');
      return contract;
    }
    const contracts = await scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' } });
    if (contracts.length === 0) throw new BadRequestException('Dự án chưa có hợp đồng nhận thầu.');
    if (contracts.length > 1) throw new BadRequestException('Dự án có nhiều hợp đồng nhận thầu: hãy chọn hợp đồng.');
    return contracts[0]!;
  }

  private async assertHeader(scoped: ScopedPrisma, projectId: string, input: { lyDo?: string | null; thayDoiCanCuId?: string | null }, isAdjustment: boolean): Promise<void> {
    const problems: string[] = [];
    if (isAdjustment && !input.lyDo) problems.push('Đã có kế hoạch sản lượng được duyệt cho hợp đồng và năm này: phiên bản điều chỉnh phải ghi lý do.');
    if (input.thayDoiCanCuId) {
      const change = await scoped.contractChange.findFirst({ where: { id: input.thayDoiCanCuId, projectId }, select: { status: true } });
      if (!change) problems.push('Không tìm thấy thay đổi hợp đồng làm căn cứ trong dự án.');
      else if (change.status === 'NHAP' || change.status === 'HUY') problems.push('Thay đổi hợp đồng làm căn cứ phải đã trình (không nhận bản nháp hoặc đã hủy).');
    }
    if (problems.length) throw new BadRequestException({ message: 'Thông tin phiên bản kế hoạch chưa hợp lệ.', chiTiet: problems });
  }

  /** Kiểm và tính giá trị các dòng: dòng BOQ thuộc hợp đồng, có khối lượng; hạng mục thuộc dự án; tổ đội có thật; dòng không BOQ phải có giá trị. */
  private async prepareLines(scoped: ScopedPrisma, plan: Plan, drafts: readonly LineDraft[], label: (i: number) => string): Promise<{ lines: LineWrite[]; problems: string[] }> {
    const contract = await getContractOr404(scoped, plan.contractId);
    const rule = roundingRuleOf(contract);
    const prices = new BoqPriceBook(scoped, plan.contractId, plan.year);
    const wbs = await scoped.wbsNode.findMany({ where: { projectId: plan.projectId }, select: { id: true } });
    const wbsIds = new Set(wbs.map((w) => w.id));
    const crewIds = [...new Set(drafts.map((d) => d.crewId).filter((v): v is string => Boolean(v)))];
    const crews = new Set(crewIds.length ? (await this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true } })).map((c) => c.id) : []);
    const problems: string[] = [];
    const lines: LineWrite[] = [];
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i]!;
      const at = label(i);
      const before = problems.length;
      if (d.wbsNodeId && !wbsIds.has(d.wbsNodeId)) problems.push(`${at}: hạng mục không thuộc dự án.`);
      if (d.crewId && !crews.has(d.crewId)) problems.push(`${at}: không tìm thấy tổ đội.`);
      let amount: Money;
      let wbsNodeId = d.wbsNodeId;
      const acceptance = d.acceptance ?? 0n;
      if (acceptance < 0n) problems.push(`${at}: kế hoạch nghiệm thu không được âm.`);
      if (d.boqLineKey) {
        if (d.quantity === null) problems.push(`${at}: dòng có dòng BOQ phải ghi khối lượng.`);
        const price = await prices.priceAt(d.month, d.boqLineKey);
        if (!price) problems.push(`${at}: dòng BOQ không thuộc hợp đồng của kế hoạch.`);
        if (problems.length > before || !price) continue;
        amount = planLineAmount(d.quantity!, price.info.unitPrice, rule);
        wbsNodeId = wbsNodeId ?? price.info.wbsNodeId;
      } else {
        // M32-11: dòng chỉ ghi kế hoạch nghiệm thu (không ghi giá trị sản lượng) thì giá trị sản lượng = 0.
        if (d.amount === null && acceptance === 0n) problems.push(`${at}: dòng không có dòng BOQ phải ghi giá trị (số nguyên đồng).`);
        else if (d.amount !== null && d.amount < 0n) problems.push(`${at}: giá trị kế hoạch không được âm.`);
        if (problems.length > before) continue;
        amount = d.amount ?? 0n;
      }
      lines.push({ month: d.month, wbsNodeId, boqLineKey: d.boqLineKey, quantity: d.quantity === null ? null : formatQuantity(d.quantity), amount, plannedAcceptanceAmount: acceptance, crewId: d.crewId, note: d.note });
    }
    return { lines, problems };
  }

  private async writeLines(scoped: ScopedPrisma, me: UserContext, plan: Plan, lines: readonly LineWrite[], mode: 'THAY' | 'THEM', source: string): Promise<void> {
    await scoped.$transaction(async (tx) => {
      // Khóa phiên bản trong giao dịch để hai lần ghi song song không chen nhau; kiểm lại trạng thái nháp.
      await tx.$queryRaw`SELECT id FROM "OutputPlan" WHERE id = ${plan.id}::uuid FOR UPDATE`;
      const fresh = await tx.outputPlan.findUnique({ where: { id: plan.id }, select: { status: true } });
      if (fresh?.status !== 'NHAP') throw new ConflictException('Phiên bản kế hoạch không còn ở trạng thái nháp. Hãy tải lại.');
      let start = 0;
      if (mode === 'THAY') await tx.outputPlanLine.deleteMany({ where: { planId: plan.id } });
      else start = ((await tx.outputPlanLine.aggregate({ where: { planId: plan.id }, _max: { sortOrder: true } }))._max.sortOrder ?? -1) + 1;
      if (lines.length) {
        await tx.outputPlanLine.createMany({ data: lines.map((l, i) => ({ projectId: plan.projectId, planId: plan.id, month: l.month, wbsNodeId: l.wbsNodeId, boqLineKey: l.boqLineKey, quantity: l.quantity, amount: l.amount, plannedAcceptanceAmount: l.plannedAcceptanceAmount, crewId: l.crewId, note: l.note, sortOrder: start + i })) });
      }
      await tx.outputPlan.update({ where: { id: plan.id }, data: { updatedAt: new Date() } });
      await writeAudit(tx, { entityType: 'OutputPlan', entityId: plan.id, action: mode === 'THAY' ? 'GHI_DONG' : 'THEM_DONG', projectId: plan.projectId, userId: me.userId, after: { nguon: source, soDong: lines.length, tong: lines.reduce((s, l) => s + l.amount, 0n) } });
    });
  }

  private async transition(me: UserContext, scoped: ScopedPrisma, before: Plan, action: string, data: Record<string, unknown>, extra?: (tx: Tx) => Promise<void>) {
    const after = await scoped.$transaction(async (tx) => {
      const changed = await tx.outputPlan.updateMany({ where: { id: before.id, status: before.status }, data });
      if (changed.count !== 1) throw new ConflictException('Phiên bản kế hoạch vừa được người khác xử lý. Hãy tải lại.');
      if (extra) await extra(tx);
      await writeAudit(tx, { entityType: 'OutputPlan', entityId: before.id, action, projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: data });
      return tx.outputPlan.findUniqueOrThrow({ where: { id: before.id } });
    });
    return this.detailView(me, scoped, after);
  }

  private headerView(r: Plan, names: Map<string, string>) {
    return {
      id: r.id, projectId: r.projectId, hopDongId: r.contractId, nam: r.year, phienBan: r.version, trangThai: r.status, ngayHieuLuc: r.effectiveDate,
      lyDo: r.reason, thayDoiCanCuId: r.basisChangeId, ghiChu: r.note,
      nguoiLapId: r.createdById, nguoiLap: r.createdById ? (names.get(r.createdById) ?? null) : null,
      nguoiTrinhId: r.submittedById, trinhLuc: r.submittedAt,
      nguoiDuyetId: r.approvedById, nguoiDuyet: r.approvedById ? (names.get(r.approvedById) ?? null) : null, duyetLuc: r.approvedAt,
      lyDoTraLai: r.returnReason, lyDoHuy: r.cancelReason,
    };
  }

  /** Chi tiết phiên bản: dòng, cộng theo tháng – quý – năm và theo hạng mục, cảnh báo (không chặn). */
  private async detailView(me: UserContext, scoped: ScopedPrisma, plan: Plan) {
    const visible = can(me, 'SAN_LUONG_XEM', plan.projectId);
    const [lines, contract, current, wbsNodes, stopped, names] = await Promise.all([
      scoped.outputPlanLine.findMany({ where: { planId: plan.id }, orderBy: [{ month: 'asc' }, { sortOrder: 'asc' }] }),
      getContractOr404(scoped, plan.contractId),
      contractBoqWithPrice(scoped, plan.contractId, today()),
      scoped.wbsNode.findMany({ where: { projectId: plan.projectId }, select: { id: true, code: true, name: true } }),
      stoppedWbs(scoped, plan.projectId),
      userNames(this.prisma, [plan.createdById, plan.approvedById]),
    ]);
    const wbsOf = new Map(wbsNodes.map((n) => [n.id, n]));
    const crewIds = [...new Set(lines.map((l) => l.crewId).filter((v): v is string => Boolean(v)))];
    const crews = new Map((crewIds.length ? await this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, code: true, name: true } }) : []).map((c) => [c.id, c]));

    // Cảnh báo vượt khối lượng hợp đồng hiện hành (mục 4.1).
    const plannedThisYear = new Map<string, bigint>();
    for (const l of lines) if (l.boqLineKey && l.quantity) plannedThisYear.set(l.boqLineKey, (plannedThisYear.get(l.boqLineKey) ?? 0n) + scaled(l.quantity));
    const warnings: string[] = [];
    if (plannedThisYear.size) {
      const laterPlans = await scoped.outputPlan.findMany({ where: { contractId: plan.contractId, year: { gt: plan.year }, status: 'DA_DUYET' }, orderBy: { version: 'asc' } });
      const latestByYear = new Map<number, string>();
      for (const p of laterPlans) latestByYear.set(p.year, p.id);
      const otherLines = latestByYear.size ? await scoped.outputPlanLine.findMany({ where: { planId: { in: [...latestByYear.values()] }, boqLineKey: { in: [...plannedThisYear.keys()] } }, select: { boqLineKey: true, quantity: true } }) : [];
      const plannedOtherYears = new Map<string, bigint>();
      for (const l of otherLines) if (l.boqLineKey && l.quantity) plannedOtherYears.set(l.boqLineKey, (plannedOtherYears.get(l.boqLineKey) ?? 0n) + scaled(l.quantity));
      const done = await confirmedWorkLines(scoped, plan.contractId, lastDayOfMonth(plan.year - 1, 12));
      const doneBeforeYear = new Map<string, bigint>();
      for (const d of done) doneBeforeYear.set(d.lineKey, (doneBeforeYear.get(d.lineKey) ?? 0n) + d.quantity);
      const contractQuantity = new Map([...current.entries()].map(([k, v]) => [k, { quantity: v.quantity, label: `${v.ma ?? ''} ${v.noiDung}`.trim() }]));
      warnings.push(...overContractQuantityWarnings({ plannedThisYear, plannedOtherYears, doneBeforeYear, contractQuantity }));
    }
    // Tháng ngoài thời hạn hợp đồng: từ ngày hiệu lực (hoặc ngày ký) đến ngày mốc hoàn thành hiện hành (M11).
    const milestones = (await milestoneRows(scoped, { contractId: plan.contractId }, today())).filter((m) => m.loai === 'HOAN_THANH');
    const end = milestones.length ? milestones.map((m) => m.ngayHienHanh).sort((a, b) => b.getTime() - a.getTime())[0]! : null;
    const outside = monthsOutsideTerm(plan.year, new Set(lines.map((l) => l.month)), contract.effectiveDate ?? contract.signedDate, end);
    if (outside.length) warnings.push(`Tháng ${outside.join(', ')}/${plan.year} nằm ngoài thời hạn hợp đồng${end ? ` (hoàn thành hiện hành ${end.toISOString().slice(0, 10)})` : ''}.`);
    // Hạng mục đang bị lệnh dừng (PL-08).
    const stoppedNames = new Set<string>();
    for (const l of lines) {
      const wbsId = l.wbsNodeId ?? (l.boqLineKey ? (current.get(l.boqLineKey)?.wbsNodeId ?? null) : null);
      if (wbsId && stopped.byNode.has(wbsId)) stoppedNames.add(wbsOf.get(wbsId)?.name ?? wbsId);
    }
    for (const n of stoppedNames) warnings.push(`Hạng mục "${n}" đang có lệnh dừng thi công (PL-08).`);

    const byMonth = new Map<number, Money>();
    const byWbs = new Map<string, Money>();
    const acceptanceByMonth = new Map<number, Money>();
    for (const l of lines) {
      if (l.plannedAcceptanceAmount !== 0n) acceptanceByMonth.set(l.month, (acceptanceByMonth.get(l.month) ?? 0n) + l.plannedAcceptanceAmount);
      byMonth.set(l.month, (byMonth.get(l.month) ?? 0n) + l.amount);
      byWbs.set(l.wbsNodeId ?? '', (byWbs.get(l.wbsNodeId ?? '') ?? 0n) + l.amount);
    }
    const r = rollUp(byMonth);
    const acceptance = rollUp(acceptanceByMonth);
    const money = (v: Money) => (visible ? v : null);
    return {
      ...this.headerView(plan, names),
      soHopDong: contract.number,
      duocXemGiaTri: visible,
      dong: lines.map((l) => {
        const boq = l.boqLineKey ? current.get(l.boqLineKey) : undefined;
        const wbs = l.wbsNodeId ? wbsOf.get(l.wbsNodeId) : undefined;
        const crew = l.crewId ? crews.get(l.crewId) : undefined;
        return {
          id: l.id, thang: l.month, quy: quarterOf(l.month), hangMucId: l.wbsNodeId, maHangMuc: wbs?.code ?? null, tenHangMuc: wbs?.name ?? (l.wbsNodeId ? null : 'Chung toàn dự án'),
          dongBoqKey: l.boqLineKey, maDongBoq: boq?.ma ?? null, noiDungDongBoq: boq?.noiDung ?? null, donVi: boq?.donVi ?? null,
          khoiLuong: l.quantity === null ? null : l.quantity.toFixed(4), giaTri: money(l.amount), giaTriTuTinh: l.boqLineKey !== null, keHoachNghiemThu: money(l.plannedAcceptanceAmount),
          toDoiId: l.crewId, maToDoi: crew?.code ?? null, tenToDoi: crew?.name ?? null, ghiChu: l.note,
        };
      }),
      theoThang: r.thang.map((t) => ({ thang: t.thang, giaTri: money(t.giaTri) })),
      theoQuy: r.quy.map((q) => ({ quy: q.quy, giaTri: money(q.giaTri) })),
      tongNam: money(r.nam),
      // M32-11: kế hoạch nghiệm thu (doanh thu) theo tháng và cả năm — cùng phiên bản, cùng duyệt với kế hoạch sản lượng.
      theoThangNghiemThu: acceptance.thang.map((t) => ({ thang: t.thang, giaTri: money(t.giaTri) })),
      tongNamNghiemThu: money(acceptance.nam),
      theoHangMuc: [...byWbs.entries()].map(([id, amount]) => ({ hangMucId: id || null, maHangMuc: id ? (wbsOf.get(id)?.code ?? null) : null, tenHangMuc: id ? (wbsOf.get(id)?.name ?? null) : 'Chung toàn dự án', giaTri: money(amount) })).sort((a, b) => String(a.maHangMuc ?? '').localeCompare(String(b.maHangMuc ?? ''))),
      canhBao: warnings,
      ghiChuCachTinh: 'Giá trị dòng có dòng BOQ = khối lượng × đơn giá của phiên bản hợp đồng hiệu lực ngày đầu tháng, làm tròn theo quy tắc của hợp đồng. Khởi tạo từ tiến độ chia theo số ngày làm việc, phần lẻ vào tháng cuối của công việc — cách chia do phần mềm chọn, chỉ là điểm khởi đầu.',
    };
  }
}

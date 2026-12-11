// M12-5 (docs/48 mục 3.2, 4.7, 4.8, 5): dự toán chi phí nội bộ của dự án — có phiên bản và duyệt.
// - Quản trị nội bộ; không có quy tắc pháp lý nào ở đây (khoản mục không phải cấu trúc dự toán của nhà nước — PL-51 mới là đề xuất).
// - Lập, sửa, nhập Excel, khởi tạo từ BOQ, trình duyệt, hủy: CHI_PHI_DU_TOAN_SUA. Duyệt, trả lại: CHI_PHI_DU_TOAN_DUYET;
//   người lập không tự duyệt (IAM-02).
// - M14-2d (docs/51 mục M14.4): duyệt đi qua bộ luồng duyệt chung (loại DU_TOAN_NOI_BO): trình mở phiên duyệt trong cùng giao dịch, duyệt /
//   trả lại là quyết định của cấp đang chờ (người lập, người trình không tự duyệt; duyệt thay theo ủy quyền), phiên bản chỉ sang "đã duyệt"
//   khi xong mọi cấp; hủy thì hủy phiên đang dở. Bảng mặc định: mọi vai trò đang có CHI_PHI_DU_TOAN_DUYET (giám đốc dự án, ban giám đốc…).
// - Phiên bản đã duyệt không sửa, không hủy; điều chỉnh = phiên bản mới có lý do (chọn được thay đổi hợp đồng M11 làm căn cứ).
// - Che số tiền (mục 4.8): ai xem được dự án thì thấy danh sách phiên bản, nhưng số tiền chỉ trả cho người được xem
//   (costVisibility) — người khác nhận `null`.
// - Tiền là số nguyên đồng. Hai chỗ có làm tròn (khởi tạo từ BOQ, khối lượng × đơn giá nội bộ) ghi rõ ở cost-calc.ts.
import { BadRequestException, Body, ConflictException, Controller, Get, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import { projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { costBudgetPriceFlags } from '../ai/price-anomaly-docs.controller.js';
import { budgetAmountFromBoq, budgetAmountFromQuantity, effectiveBudgetAt, findBudgetTable, sumBudgetLines } from './cost-calc.js';
import {
  activeCodesByCode, costBudgetOr404, costCodes, costVisibility, MAX_COST_ROWS, MAX_COST_UPLOAD_BYTES, readUploadedWorkbook, resolveWbsCode, uploadedName, wbsLookup, XLSX_MIME, type UploadedExcel,
} from './cost-queries.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(1000);
const HeaderInput = z.object({ ngayHieuLuc: zDate, lyDo: zText(1000), thayDoiCanCuId: zUuid.nullable().optional(), ghiChu: zText(1000), saoTuPhienBanDaDuyet: z.boolean().optional() });
const zQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const q = parseQuantity(String(value));
  if (q === null || q < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số không âm (tối đa 4 chữ số lẻ).' });
    return z.NEVER;
  }
  return q;
});
const LineInput = z.object({
  /** Trống = chung toàn dự án. */
  hangMucId: zUuid.nullable().optional(),
  khoanMucId: zUuid,
  /** Bỏ trống được khi có đủ khối lượng và đơn giá nội bộ (khi đó số tiền = khối lượng × đơn giá nội bộ). */
  soTien: zMoney.optional(),
  ghiChu: zText(500),
  dongBoqKey: zUuid.nullable().optional(),
  khoiLuong: zQuantity.nullable().optional(),
  donGiaNoiBo: zMoney.nullable().optional(),
});
const LinesInput = z.object({ dong: z.array(LineInput).max(MAX_COST_ROWS) });
const FromBoqInput = z.object({ hopDongId: zUuid, tyLePhanVan: z.number().int().min(1).max(10_000), khoanMucId: zUuid, cheDo: z.enum(['THAY', 'THEM']).optional() });
const ReasonInput = z.object({ lyDo: zReason });
/** M14-2d: `thayCho` = duyệt thay người ủy quyền này (bỏ trống: bộ luồng duyệt chung tự chọn, ưu tiên quyền của chính mình). */
const DecideInput = z.object({ thayCho: zUuid.nullable().optional() });
const ReturnInput = ReasonInput.extend({ thayCho: zUuid.nullable().optional() });

type Budget = Awaited<ReturnType<typeof costBudgetOr404>>;
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type LineWrite = { wbsNodeId: string | null; costCodeId: string; amount: bigint; note: string | null; boqLineKey: string | null; quantity: bigint | null; internalUnitPrice: bigint | null };

const OPEN_STATUSES = ['NHAP', 'CHO_DUYET'] as const;
const LOCKED = 'Phiên bản dự toán đã duyệt không sửa được; muốn điều chỉnh hãy lập phiên bản mới có lý do.';

function assertDraft(budget: Budget): void {
  if (budget.status === 'DA_DUYET') throw new ConflictException(LOCKED);
  if (budget.status !== 'NHAP') throw new ConflictException(budget.status === 'CHO_DUYET' ? 'Phiên bản dự toán đang chờ duyệt nên không sửa được; người duyệt trả lại thì mới sửa.' : 'Phiên bản dự toán đã hủy.');
}

@Controller()
export class CostBudgetsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Tệp mẫu Excel để lập dự toán nội bộ rồi nhập vào phần mềm (bố cục riêng của phần mềm, không phải mẫu dự toán của nhà nước). */
  @Get('tep-mau-du-toan-chi-phi')
  async template(): Promise<StreamableFile> {
    const buffer = await writeTableXlsx('Dự toán', 'Mẫu nhập dự toán chi phí nội bộ — mỗi dòng một ô hạng mục × khoản mục; mã hạng mục để trống là chung toàn dự án; số tiền là số nguyên đồng', [
      { header: 'Mã hạng mục', key: 'wbs', width: 18 }, { header: 'Mã khoản mục', key: 'code', width: 16 }, { header: 'Số tiền', key: 'amount', width: 20 }, { header: 'Ghi chú', key: 'note', width: 40 },
    ], []);
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: 'attachment; filename="mau-nhap-du-toan-chi-phi.xlsx"' });
  }

  @Get('du-an/:projectId/chi-phi/du-toan')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') date?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = date ? parseInput(zDate, date) : today();
    const rows = await scoped.costBudget.findMany({ where: { projectId }, orderBy: { version: 'asc' } });
    const totals = await scoped.costBudgetLine.groupBy({ by: ['budgetId'], where: { projectId }, _sum: { amount: true }, _count: { _all: true } });
    const totalOf = new Map(totals.map((t) => [t.budgetId, { amount: t._sum.amount ?? 0n, count: t._count._all }]));
    const names = await userNames(this.prisma, rows.flatMap((r) => [r.createdById, r.approvedById]));
    const visible = costVisibility(me, projectId).budget;
    const effective = effectiveBudgetAt(rows, at);
    return {
      duocXemSoTien: visible, ngay: at, phienBanHieuLucId: effective?.id ?? null,
      phienBan: rows.map((r) => this.headerView(r, names, visible, totalOf.get(r.id) ?? { amount: 0n, count: 0 }, effective?.id === r.id)),
    };
  }

  /** Lập phiên bản dự toán mới (nháp). Dự án đã có phiên bản được duyệt thì đây là bản điều chỉnh: phải có lý do, mặc định chép dòng của bản đã duyệt mới nhất. */
  @Post('du-an/:projectId/chi-phi/du-toan')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', projectId);
    const input = parseInput(HeaderInput, body);
    const existing = await scoped.costBudget.findMany({ where: { projectId }, orderBy: { version: 'asc' } });
    if (existing.some((b) => (OPEN_STATUSES as readonly string[]).includes(b.status))) throw new ConflictException('Dự án đang có một phiên bản dự toán nháp hoặc chờ duyệt; hãy hoàn tất hoặc hủy phiên bản đó trước.');
    const approved = existing.filter((b) => b.status === 'DA_DUYET').at(-1) ?? null;
    await this.assertHeader(scoped, projectId, input, approved !== null);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.costBudget.create({
        data: { projectId, version: (existing.at(-1)?.version ?? -1) + 1, effectiveDate: input.ngayHieuLuc, reason: input.lyDo || null, basisChangeId: input.thayDoiCanCuId ?? null, note: input.ghiChu || null, createdById: me.userId },
      });
      if (approved && input.saoTuPhienBanDaDuyet !== false) {
        const lines = await tx.costBudgetLine.findMany({ where: { budgetId: approved.id }, orderBy: { sortOrder: 'asc' } });
        if (lines.length) await tx.costBudgetLine.createMany({ data: lines.map(({ id: _id, budgetId: _budgetId, ...l }) => ({ ...l, budgetId: row.id })) });
      }
      await writeAudit(tx, { entityType: 'CostBudget', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: { ...row, saoTuPhienBan: approved && input.saoTuPhienBanDaDuyet !== false ? approved.version : null } });
      return row;
    });
    return this.detailView(me, scoped, created);
  }

  @Get('du-toan-chi-phi/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.detailView(me, scoped, await costBudgetOr404(scoped, id));
  }

  @Put('du-toan-chi-phi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', before.projectId);
    assertDraft(before);
    const input = parseInput(HeaderInput, body);
    await this.assertHeader(scoped, before.projectId, input, await this.hasApproved(scoped, before.projectId));
    const after = await scoped.$transaction(async (tx) => {
      const row = await tx.costBudget.update({ where: { id }, data: { effectiveDate: input.ngayHieuLuc, reason: input.lyDo || null, basisChangeId: input.thayDoiCanCuId ?? null, note: input.ghiChu || null } });
      await writeAudit(tx, { entityType: 'CostBudget', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    return this.detailView(me, scoped, after);
  }

  /** Ghi lại toàn bộ dòng của phiên bản nháp. */
  @Put('du-toan-chi-phi/:id/dong')
  async putLines(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const budget = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', budget.projectId);
    assertDraft(budget);
    const { dong } = parseInput(LinesInput, body);
    const codes = new Map((await costCodes(this.prisma)).map((c) => [c.id, c]));
    const wbs = await wbsLookup(scoped, budget.projectId);
    const boqKeys = [...new Set(dong.map((d) => d.dongBoqKey).filter((k): k is string => Boolean(k)))];
    const knownBoq = new Set(boqKeys.length ? (await scoped.boqLine.findMany({ where: { projectId: budget.projectId, lineKey: { in: boqKeys } }, select: { lineKey: true } })).map((l) => l.lineKey) : []);
    const problems: string[] = [];
    const lines: LineWrite[] = dong.map((d, i) => {
      const at = `Dòng ${i + 1}`;
      const code = codes.get(d.khoanMucId);
      if (!code) problems.push(`${at}: không tìm thấy khoản mục chi phí.`);
      else if (!code.active) problems.push(`${at}: khoản mục "${code.code}" đã ngừng dùng.`);
      if (d.hangMucId && !wbs.byId.has(d.hangMucId)) problems.push(`${at}: không tìm thấy hạng mục trong dự án.`);
      if (d.dongBoqKey && !knownBoq.has(d.dongBoqKey)) problems.push(`${at}: dòng BOQ không thuộc hợp đồng nào của dự án.`);
      if (d.donGiaNoiBo !== null && d.donGiaNoiBo !== undefined && d.donGiaNoiBo < 0n) problems.push(`${at}: đơn giá nội bộ không được âm.`);
      const hasBoth = d.khoiLuong !== null && d.khoiLuong !== undefined && d.donGiaNoiBo !== null && d.donGiaNoiBo !== undefined;
      const computed = hasBoth ? budgetAmountFromQuantity(d.khoiLuong!, d.donGiaNoiBo!) : null;
      let amount = d.soTien ?? computed;
      if (amount === null) {
        problems.push(`${at}: phải ghi số tiền, hoặc ghi đủ khối lượng và đơn giá nội bộ.`);
        amount = 0n;
      } else if (amount < 0n) problems.push(`${at}: số tiền dự toán không được âm.`);
      else if (computed !== null && d.soTien !== undefined && d.soTien !== computed) problems.push(`${at}: số tiền ${d.soTien} không bằng khối lượng × đơn giá nội bộ (${computed}).`);
      return { wbsNodeId: d.hangMucId ?? null, costCodeId: d.khoanMucId, amount, note: d.ghiChu || null, boqLineKey: d.dongBoqKey ?? null, quantity: d.khoiLuong ?? null, internalUnitPrice: d.donGiaNoiBo ?? null };
    });
    if (problems.length) throw new BadRequestException({ message: 'Dòng dự toán chưa hợp lệ.', chiTiet: problems });
    await this.writeLines(scoped, me, budget, lines, 'THAY', 'Nhập tay');
    return this.detailView(me, scoped, budget);
  }

  /**
   * Khởi tạo dòng dự toán từ BOQ của hợp đồng nhận thầu (docs/48 mục 4.7): mỗi dòng BOQ có thành tiền thành một dòng dự toán
   * theo hạng mục của dòng, số tiền = thành tiền BOQ × tỷ lệ chi phí mục tiêu, khoản mục do người lập chọn. Chỉ là điểm khởi
   * đầu để người lập sửa. Chỉ nhận hợp đồng NHẬN THẦU: hợp đồng giao thầu là chi phí cam kết (M12-6), không phải nguồn dự toán.
   */
  @Post('du-toan-chi-phi/:id/khoi-tao-tu-boq')
  async fromBoq(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const budget = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', budget.projectId);
    assertDraft(budget);
    const input = parseInput(FromBoqInput, body);
    const contract = await getContractOr404(scoped, input.hopDongId);
    if (contract.projectId !== budget.projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    if (contract.direction !== 'NHAN_THAU') throw new ConflictException('Chỉ khởi tạo dự toán từ BOQ của hợp đồng nhận thầu.');
    const code = (await costCodes(this.prisma)).find((c) => c.id === input.khoanMucId);
    if (!code || !code.active) throw new BadRequestException('Không tìm thấy khoản mục chi phí đang dùng.');
    const hasLines = (await scoped.costBudgetLine.count({ where: { budgetId: id } })) > 0;
    if (hasLines && !input.cheDo) throw new ConflictException('Phiên bản đã có dòng dự toán: hãy chọn thay toàn bộ (cheDo = THAY) hay thêm vào (cheDo = THEM).');
    const version = (await effectiveVersionAt(scoped, contract.id, today())) ?? (await scoped.contractVersion.findFirst({ where: { contractId: contract.id, status: { not: 'HUY' } }, orderBy: { seq: 'desc' } }));
    const boq = version ? await scoped.boqLine.findMany({ where: { versionId: version.id }, orderBy: { sortOrder: 'asc' }, select: { lineKey: true, amount: true, quantity: true, wbsNodeId: true } }) : [];
    const note = `Khởi tạo từ BOQ hợp đồng ${contract.number} × ${input.tyLePhanVan / 100}%`;
    const lines: LineWrite[] = boq.filter((l) => l.amount > 0n).map((l) => ({
      wbsNodeId: l.wbsNodeId, costCodeId: code.id, amount: budgetAmountFromBoq(l.amount, input.tyLePhanVan), note, boqLineKey: l.lineKey, quantity: parseQuantity(l.quantity.toFixed(4)), internalUnitPrice: null,
    }));
    if (!lines.length) throw new ConflictException('BOQ hiện hành của hợp đồng chưa có dòng nào có thành tiền.');
    await this.writeLines(scoped, me, budget, lines, input.cheDo ?? 'THAY', note);
    return this.detailView(me, scoped, budget);
  }

  /** Nhập dòng dự toán từ tệp Excel theo mẫu. Mặc định chỉ đọc thử; `?ghi=1` để ghi khi không còn lỗi (mặc định thay toàn bộ dòng, `?them=1` để thêm vào). */
  @Post('du-toan-chi-phi/:id/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedExcel | undefined, @Query('ghi') commit?: string, @Query('them') append?: string) {
    const scoped = this.prisma.forUser(me);
    const budget = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', budget.projectId);
    assertDraft(budget);
    const found = findBudgetTable(await readUploadedWorkbook(file));
    if (!found) throw new BadRequestException('Không tìm thấy bảng dự toán: cần các cột "Mã khoản mục", "Số tiền" (và "Mã hạng mục", "Ghi chú" nếu có).');
    const codes = activeCodesByCode(await costCodes(this.prisma));
    const wbs = await wbsLookup(scoped, budget.projectId);
    const problems: string[] = [];
    const lines: LineWrite[] = [];
    if (found.rows.length > MAX_COST_ROWS) problems.push(`Tệp có ${found.rows.length} dòng, vượt giới hạn ${MAX_COST_ROWS} dòng một lần nhập.`);
    for (const row of found.rows.slice(0, MAX_COST_ROWS)) {
      const at = `Dòng ${row.rowNumber}`;
      const code = codes.get(row.code.toLowerCase());
      const node = resolveWbsCode(wbs, row.wbs);
      if (!code) problems.push(`${at}: không có khoản mục đang dùng mang mã "${row.code}".`);
      if ('error' in node) problems.push(`${at}: ${node.error}.`);
      if (row.amount === null) problems.push(`${at}: số tiền "${row.amountText}" không hợp lệ (phải là số nguyên đồng).`);
      else if (row.amount < 0n) problems.push(`${at}: số tiền dự toán không được âm.`);
      if (!code || 'error' in node || row.amount === null || row.amount < 0n) continue;
      lines.push({ wbsNodeId: node.id, costCodeId: code.id, amount: row.amount, note: row.note.slice(0, 500) || null, boqLineKey: null, quantity: null, internalUnitPrice: null });
    }
    if (!found.rows.length) problems.push('Bảng dự toán không có dòng dữ liệu nào.');
    const write = commit === '1' && problems.length === 0;
    if (write) await this.writeLines(scoped, me, budget, lines, append === '1' ? 'THEM' : 'THAY', `Tệp ${uploadedName(file!)}`);
    const visible = costVisibility(me, budget.projectId).budget;
    return { trangTinh: found.sheetName, soDongDoc: found.rows.length, soDongHopLe: lines.length, tongSoTien: visible ? sumBudgetLines(lines).total : null, loi: problems, daGhi: write };
  }

  // ---------------------------------------------------------------- Luồng duyệt

  @Post('du-toan-chi-phi/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', before.projectId);
    assertDraft(before);
    if (!(await scoped.costBudgetLine.count({ where: { budgetId: id } }))) throw new ConflictException('Phiên bản dự toán chưa có dòng nào nên chưa trình duyệt được.');
    // M14-2d: mở phiên duyệt ở bộ luồng duyệt chung trong cùng giao dịch.
    return this.transition(me, scoped, before, 'TRINH_DUYET', { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date(), returnReason: null }, async (tx) => {
      await startDocumentApproval(tx, this.prisma, me, 'DU_TOAN_NOI_BO', before.id, budgetDocInfo(before));
    });
  }

  /**
   * Duyệt: quyết định của cấp đang chờ ở bộ luồng duyệt chung (người lập, người trình không tự duyệt — IAM-02; `thayCho`: duyệt thay người ủy
   * quyền). Ngày hiệu lực không được trước ngày hiệu lực của phiên bản đã duyệt gần nhất. Còn cấp sau thì phiên bản vẫn chờ duyệt.
   */
  @Post('du-toan-chi-phi/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException(before.status === 'DA_DUYET' ? 'Phiên bản dự toán này đã được duyệt.' : 'Phiên bản dự toán chưa được trình duyệt.');
    const { thayCho } = parseInput(DecideInput, body ?? {});
    const latest = (await scoped.costBudget.findMany({ where: { projectId: before.projectId, status: 'DA_DUYET' }, orderBy: { version: 'asc' } })).at(-1);
    const after = await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'DU_TOAN_NOI_BO', before.id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: budgetLegacy(before) });
      // Kiểm ngày sau khi bộ chung đã kiểm người duyệt (giữ thứ tự lỗi cũ: người lập tự duyệt → 403 trước); lỗi thì cả giao dịch hoàn lại.
      if (latest && before.effectiveDate < latest.effectiveDate) throw new ConflictException(`Ngày hiệu lực không được trước ngày hiệu lực của phiên bản ${latest.version} đã duyệt (${latest.effectiveDate.toISOString().slice(0, 10)}). Hãy trả lại để người lập sửa ngày.`);
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'CostBudget', entityId: before.id, action: 'DUYET_CAP', projectId: before.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return before;
      }
      const changed = await tx.costBudget.updateMany({ where: { id: before.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Phiên bản dự toán vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'CostBudget', entityId: before.id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
      return before;
    });
    return this.detailView(me, scoped, after);
  }

  @Post('du-toan-chi-phi/:id/tra-lai')
  async returnToDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được phiên bản đang chờ duyệt.');
    const { lyDo, thayCho } = parseInput(ReturnInput, body);
    // M14-2d: trả lại là quyết định của cấp đang chờ (đúng người duyệt được mới trả lại được).
    return this.transition(me, scoped, before, 'TRA_LAI', { status: 'NHAP', returnReason: lyDo }, async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'DU_TOAN_NOI_BO', before.id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy: budgetLegacy(before) });
    });
  }

  /** Hủy phiên bản nháp hoặc chờ duyệt (lập nhầm). Phiên bản đã duyệt không hủy: lập phiên bản điều chỉnh. */
  @Post('du-toan-chi-phi/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await costBudgetOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_DU_TOAN_SUA', before.projectId);
    if (before.status === 'DA_DUYET') throw new ConflictException(LOCKED);
    if (before.status === 'HUY') throw new ConflictException('Phiên bản dự toán đã hủy rồi.');
    const { lyDo } = parseInput(ReasonInput, body);
    return this.transition(me, scoped, before, 'HUY', { status: 'HUY', cancelReason: lyDo }, (tx) => cancelDocumentApproval(tx, me, 'DU_TOAN_NOI_BO', before.id, lyDo)); // M14-2d: hủy phiên đang dở
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async hasApproved(scoped: ScopedPrisma, projectId: string): Promise<boolean> {
    return (await scoped.costBudget.count({ where: { projectId, status: 'DA_DUYET' } })) > 0;
  }

  private async assertHeader(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof HeaderInput>, isAdjustment: boolean): Promise<void> {
    const problems: string[] = [];
    if (isAdjustment && !input.lyDo) problems.push('Dự án đã có dự toán được duyệt: phiên bản điều chỉnh phải ghi lý do.');
    if (input.thayDoiCanCuId) {
      // Căn cứ là một thay đổi hợp đồng của M11 thuộc dự án, đã trình (không nhận bản nháp, bản đã hủy).
      const change = await scoped.contractChange.findFirst({ where: { id: input.thayDoiCanCuId, projectId }, select: { status: true } });
      if (!change) problems.push('Không tìm thấy thay đổi hợp đồng làm căn cứ trong dự án.');
      else if (change.status === 'NHAP' || change.status === 'HUY') problems.push('Thay đổi hợp đồng làm căn cứ đang là nháp hoặc đã hủy.');
    }
    if (problems.length) throw new BadRequestException({ message: 'Phiên bản dự toán chưa hợp lệ.', chiTiet: problems });
  }

  private async writeLines(scoped: ScopedPrisma, me: UserContext, budget: Budget, lines: LineWrite[], mode: 'THAY' | 'THEM', source: string): Promise<void> {
    await scoped.$transaction(async (tx) => {
      const old = await tx.costBudgetLine.findMany({ where: { budgetId: budget.id }, select: { amount: true } });
      if (mode === 'THAY') await tx.costBudgetLine.deleteMany({ where: { budgetId: budget.id } });
      const offset = mode === 'THAY' ? 0 : old.length;
      if (lines.length) {
        await tx.costBudgetLine.createMany({
          data: lines.map((l, i) => ({ projectId: budget.projectId, budgetId: budget.id, wbsNodeId: l.wbsNodeId, costCodeId: l.costCodeId, amount: l.amount, note: l.note, boqLineKey: l.boqLineKey, quantity: l.quantity === null ? null : formatQuantity(l.quantity), internalUnitPrice: l.internalUnitPrice, sortOrder: offset + i })),
        });
      }
      const oldTotal = old.reduce((s, l) => s + l.amount, 0n);
      const newTotal = lines.reduce((s, l) => s + l.amount, 0n) + (mode === 'THEM' ? oldTotal : 0n);
      await writeAudit(tx, {
        entityType: 'CostBudget', entityId: budget.id, action: 'GHI_DONG', projectId: budget.projectId, userId: me.userId,
        before: { soDong: old.length, tongSoTien: oldTotal }, after: { nguon: source, cheDo: mode, soDong: offset + lines.length, tongSoTien: newTotal },
      });
    });
  }

  private async transition(me: UserContext, scoped: ScopedPrisma, before: Budget, action: string, data: Record<string, unknown>, also?: (tx: Tx) => Promise<unknown>) {
    const after = await scoped.$transaction(async (tx) => {
      // Đổi trạng thái chỉ khi chưa bị người khác đổi trước (hai người bấm cùng lúc).
      const changed = await tx.costBudget.updateMany({ where: { id: before.id, status: before.status }, data });
      if (changed.count !== 1) throw new ConflictException('Phiên bản dự toán vừa được người khác xử lý. Hãy tải lại.');
      if (also) await also(tx);
      const row = await tx.costBudget.findUniqueOrThrow({ where: { id: before.id } });
      await writeAudit(tx, { entityType: 'CostBudget', entityId: before.id, action, projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: row.status, lyDo: row.status === 'HUY' ? row.cancelReason : row.returnReason } });
      return row;
    });
    return this.detailView(me, scoped, after);
  }

  private headerView(b: Budget, names: Map<string, string>, visible: boolean, total: { amount: bigint; count: number }, effective: boolean) {
    return {
      id: b.id, duAnId: b.projectId, phienBan: b.version, trangThai: b.status, ngayHieuLuc: b.effectiveDate, lyDo: b.reason, thayDoiCanCuId: b.basisChangeId, ghiChu: b.note,
      nguoiLapId: b.createdById, nguoiLap: b.createdById ? (names.get(b.createdById) ?? null) : null, trinhLuc: b.submittedAt,
      nguoiDuyetId: b.approvedById, nguoiDuyet: b.approvedById ? (names.get(b.approvedById) ?? null) : null, duyetLuc: b.approvedAt, lyDoTraLai: b.returnReason, lyDoHuy: b.cancelReason,
      soDong: total.count, tongSoTien: visible ? total.amount : null, dangHieuLuc: effective, lapLuc: b.createdAt,
    };
  }

  private async detailView(me: UserContext, scoped: ScopedPrisma, budget: Budget) {
    const row = await costBudgetOr404(scoped, budget.id);
    const visible = costVisibility(me, row.projectId).budget;
    const [lines, codes, wbs, names, basis, all] = await Promise.all([
      scoped.costBudgetLine.findMany({ where: { budgetId: row.id }, orderBy: { sortOrder: 'asc' } }),
      costCodes(this.prisma),
      wbsLookup(scoped, row.projectId),
      userNames(this.prisma, [row.createdById, row.approvedById]),
      row.basisChangeId ? scoped.contractChange.findFirst({ where: { id: row.basisChangeId }, select: { number: true, title: true } }) : null,
      scoped.costBudget.findMany({ where: { projectId: row.projectId }, select: { id: true, version: true, status: true, effectiveDate: true } }),
    ]);
    const boqKeys = [...new Set(lines.map((l) => l.boqLineKey).filter((k): k is string => k !== null))];
    const boq = new Map<string, string | null>();
    if (boqKeys.length) for (const l of await scoped.boqLine.findMany({ where: { projectId: row.projectId, lineKey: { in: boqKeys } }, select: { lineKey: true, code: true } })) boq.set(l.lineKey, l.code);
    const codeOf = new Map(codes.map((c) => [c.id, c]));
    // AI-4b (docs/75 mục AI-4): cờ đơn giá nội bộ so với đơn giá dòng BOQ đã gắn — chỉ cảnh báo, không chặn; người không xem được số tiền không có cờ.
    const priceFlags = await costBudgetPriceFlags(scoped, this.prisma, me, row, lines);
    const sums = sumBudgetLines(lines);
    const money = (v: bigint | null) => (visible ? v : null);
    return {
      ...this.headerView(row, names, visible, { amount: sums.total, count: lines.length }, effectiveBudgetAt(all, today())?.id === row.id),
      duocXemSoTien: visible, thayDoiCanCu: basis ? { so: basis.number, tieuDe: basis.title } : null,
      dong: lines.map((l) => ({
        id: l.id, hangMucId: l.wbsNodeId, maHangMuc: l.wbsNodeId ? (wbs.byId.get(l.wbsNodeId)?.code ?? null) : null, tenHangMuc: l.wbsNodeId ? (wbs.byId.get(l.wbsNodeId)?.name ?? null) : 'Chung toàn dự án',
        khoanMucId: l.costCodeId, maKhoanMuc: codeOf.get(l.costCodeId)?.code ?? null, tenKhoanMuc: codeOf.get(l.costCodeId)?.name ?? null,
        soTien: money(l.amount), ghiChu: l.note, maDinhMuc: l.normCode, dongBoqKey: l.boqLineKey, maDongBoq: l.boqLineKey ? (boq.get(l.boqLineKey) ?? null) : null,
        khoiLuong: l.quantity === null ? null : l.quantity.toFixed(4), donGiaNoiBo: money(l.internalUnitPrice),
        canhBaoGia: priceFlags.get(l.id) ?? null,
      })),
      theoKhoanMuc: [...sums.byCode.entries()].map(([codeId, amount]) => ({ khoanMucId: codeId, ma: codeOf.get(codeId)?.code ?? null, ten: codeOf.get(codeId)?.name ?? null, soTien: money(amount) })).sort((a, b) => String(a.ma).localeCompare(String(b.ma))),
      theoHangMuc: [...sums.byWbs.entries()].map(([wbsId, amount]) => ({ hangMucId: wbsId, ma: wbsId ? (wbs.byId.get(wbsId)?.code ?? null) : null, ten: wbsId ? (wbs.byId.get(wbsId)?.name ?? null) : 'Chung toàn dự án', soTien: money(amount) })).sort((a, b) => String(a.ma ?? '').localeCompare(String(b.ma ?? ''))),
    };
  }
}

/** M14-2d: thông tin phiên bản dự toán đưa cho bộ luồng duyệt chung (không so số tiền — DU_TOAN_NOI_BO khai "không có số tiền"). */
function budgetDocInfo(b: { projectId: string; createdById: string | null; version: number }): DocInfo {
  return { projectId: b.projectId, contractId: null, amount: null, days: null, creatorId: b.createdById, title: `Dự toán nội bộ phiên bản ${b.version}` };
}

/** Phiên bản đã trình trước khi nối bộ chung (chưa có phiên duyệt): dựng phiên với người trình, thời điểm trình gốc. */
function budgetLegacy(b: Budget) {
  return { info: budgetDocInfo(b), submittedById: b.submittedById, submittedAt: b.submittedAt };
}

// M11-1 (docs/47 mục 3, 4.1–4.3, 4.9, 5; PL-25, PL-27 — CHUA-DOI-CHIEU; TC-PL-018): thay đổi hợp đồng — hồ sơ thay đổi, căn cứ,
// dòng phát sinh, luồng trạng thái, duyệt nội bộ theo hạn mức cấu hình, ghi quyết định của bên giao thầu.
// - Luồng: NHAP → CHO_DUYET (trình) → DA_DUYET (đủ các cấp) → DA_GUI → CHAP_THUAN | CHAP_THUAN_MOT_PHAN | KHONG_CHAP_THUAN.
//   Hợp đồng GIAO THẦU (368 là bên giao): không có bước gửi; duyệt đủ cấp nội bộ là quyết định của 368.
//   DA_VAO_PHU_LUC do việc tạo phụ lục đặt (việc M11-2). HUY từ mọi trạng thái trước CHAP_THUAN, bắt buộc lý do.
// - Hạn mức duyệt, tiền tố số hiệu: cấu hình (AppSetting `thayDoi`), không viết cứng. Người lập, người trình không tự duyệt;
//   một người không duyệt hai cấp của cùng một thay đổi (IAM-02). Bước duyệt chỉ thêm, không sửa, không xóa.
// - M14-2c (docs/51 mục M14.4): duyệt nội bộ đi qua bộ luồng duyệt chung (loại THAY_DOI_HOP_DONG): trình mở phiên duyệt trong cùng giao dịch,
//   duyệt / trả lại là quyết định của cấp đang chờ, thay đổi chỉ đổi trạng thái khi phiên DA_DUYET (đủ mọi cấp) hoặc TRA_LAI; hủy thay đổi
//   thì hủy phiên đang dở. Bảng mặc định đọc cấu hình `capDuyet` ở trên (src/approvals/approval-doc-types.ts). Khung các cấp và lịch sử
//   duyệt đọc từ ApprovalRequest/ApprovalStep; bước cũ ở ContractChangeApproval đã chép sang bằng migration (bảng cũ giữ để tra, không ghi thêm).
// - Quy tắc pháp lý của M11 chỉ CẢNH BÁO (không bao giờ CHAN); kết quả lưu kèm mã và phiên bản quy tắc khi trình và khi gửi.
// - M11-2 (docs/47 mục 4.4, 4.8): tạo phụ lục nháp từ các thay đổi đã chấp thuận (chép BOQ, đổi khối lượng, thêm dòng mới); trạng
//   thái theo phụ lục (src/changes/changes-amendment.ts); đẩy thay đổi xuống hợp đồng thầu phụ; xuất Excel sổ thay đổi (đã che giá).
// - M11-3 (docs/47 mục 4.6, 4.7): dòng gia hạn theo mốc hợp đồng (số ngày đề nghị của thay đổi = tổng các dòng); hạn thông báo =
//   ngày xảy ra sự việc + số ngày theo hợp đồng (quá hạn chỉ cảnh báo, PL-30); sự kiện căn cứ gợi ý và đầu mối chưa xử lý.
//   Mốc hợp đồng: src/changes/milestones.controller.ts. Nhắc hạn: src/changes/changes-reminders.ts.
// - M11-4 (docs/47 mục 3, 4.5; PL-26): dòng điều chỉnh giá (cách đơn giá theo khoảng ngày, cách số tiền); khi đơn giá điều chỉnh được
//   chấp thuận sau khi kỳ thanh toán trong khoảng đã chụp số thì sinh "cần điều chỉnh" cho kỳ sau (src/payments/payment-changes.ts).
//   Nối sang kỳ thanh toán: src/payments/payment-changes.controller.ts.
// - M11-4b (docs/47 mục 4.4): đưa thay đổi điều chỉnh giá cách đơn giá vào phụ lục = các bên thống nhất ghi đơn giá điều chỉnh vào phụ
//   lục — dòng BOQ của phụ lục nháp nhận đơn giá điều chỉnh chấp thuận; kỳ dùng phiên bản đó không tính chênh lần nữa.
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, HIDDEN_FLAG, outputContextFor, toOutput } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import type { Prisma } from '../generated/prisma/client.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import type { LevelSpec } from '../approvals/approval-calc.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { writeTableXlsx } from '../boq/excel.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { amendmentBase, copyAsAmendment } from '../contracts/versions.controller.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import { historyOf, projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import type { RuleCheck } from '../legal/rules.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf, sumMoney } from '../money/money.js';
import { flagPriceAdjustmentPeriods } from '../payments/payment-changes.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  CHANGE_KINDS, CHANGE_SETTING_KEY, CHANGE_STATUSES, ChangeConfigInput, NOTICE_OPEN_STATUSES, PAYABLE_CHANGE_STATUSES, PRICE_LINE_MODES, M11_RULE_CODES, changeConfigOf, changeNumber, checkChangeRules, dateRangesOverlap,
  noticeDueDate, priceChangeEstimate, priceLinesAmount, stopOrderDays, validatePriceLines, validateVariationLines, variationAmounts, type ChangeConfig, type ChangeKind, type ChangeStatus, type CurrentBoqLine, type PriceLineDraft,
} from './changes-calc.js';

const ORIGINS = ['CDT_YEU_CAU', 'THAY_DOI_THIET_KE', 'DIEU_KIEN_HIEN_TRUONG', 'NHA_THAU_DE_XUAT', 'BIEN_DONG_GIA', 'BAT_KHA_KHANG', 'KHAC'] as const;
const SOURCE_KINDS = ['RFI', 'SU_VIEC_NHAT_KY', 'LENH_DUNG', 'BAN_VE', 'DE_TRINH', 'TON_TAI'] as const;
const PRICE_BASES = ['DON_GIA_HOP_DONG', 'DON_GIA_TUONG_TU', 'DON_GIA_MOI'] as const;
/** Loại mà người chỉ có quyền lập nháp (chỉ huy trưởng) được lập. */
const DRAFT_ONLY_KINDS: readonly ChangeKind[] = ['PHAT_SINH', 'GIA_HAN'];
const CANCELLABLE: readonly ChangeStatus[] = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI'];

const zSignedQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^-?\d+([.,]\d{1,4})?$/.test(v), 'Khối lượng phải là số, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);
const zText = (max: number, message = 'Không được để trống.') => z.string().trim().min(1, message).max(max);
const zOptionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const zDays = z.number().int().min(-3650).max(3650);

const LineInput = z.object({
  dongBoqKey: zUuid.nullable().optional(),
  phanId: zUuid.nullable().optional(),
  ma: zOptionalText(50),
  noiDung: zOptionalText(1000),
  donVi: zOptionalText(30),
  hangMucId: zUuid.nullable().optional(),
  muc: zOptionalText(200),
  khoiLuong: zSignedQuantity,
  donGia: zMoney.nullable().optional(),
  canCuDonGia: z.enum(PRICE_BASES).nullable().optional(),
  ghiChuCanCu: zOptionalText(1000),
});
/** M11-4: dòng điều chỉnh giá. Cách ĐƠN GIÁ: dòng BOQ, khoảng ngày, đơn giá điều chỉnh. Cách SỐ TIỀN: số tiền (có thể âm), diễn giải. */
const PriceLineInput = z.object({
  cach: z.enum(PRICE_LINE_MODES),
  dongBoqKey: zUuid.nullable().optional(),
  tuNgay: zDate.nullable().optional(),
  denNgay: zDate.nullable().optional(),
  donGia: zMoney.nullable().optional(),
  soTien: zMoney.nullable().optional(),
  phanId: zUuid.nullable().optional(),
  dienGiai: zOptionalText(1000),
});
const HeaderInput = z.object({
  tieuDe: zText(300, 'Phải ghi tiêu đề.'),
  moTa: zOptionalText(4000),
  nguonGoc: z.enum(ORIGINS),
  ngaySuViec: zDate,
  /** Chỉ với loại GIA_HAN: dòng gia hạn theo mốc hợp đồng (số ngày nguyên, âm khi rút ngắn). */
  giaHan: z.array(z.object({ mocId: zUuid, soNgay: zDays.refine((v) => v !== 0, 'Số ngày gia hạn phải khác 0.') })).max(50).optional(),
  canCu: z.array(z.object({ loai: z.enum(SOURCE_KINDS), banGhiId: zUuid })).max(100).optional(),
  dong: z.array(LineInput).max(500).optional(),
  /** Chỉ với loại DIEU_CHINH_GIA. */
  dieuChinhGia: z.array(PriceLineInput).max(500).optional(),
});
/** `khoaDongBo` (M11-5b): khóa do máy khách sinh khi lập lúc mất mạng — gửi lại cùng khóa thì trả thay đổi đã có, không lập bản thứ hai. */
const CreateInput = HeaderInput.extend({ loai: z.enum(CHANGE_KINDS), khoaDongBo: z.string().min(8).max(100).optional() });
const ReasonInput = z.object({ lyDo: zText(1000, 'Phải ghi lý do.') });
const ApprovedLines = z.array(z.object({ id: zUuid, khoiLuong: zSignedQuantity, donGia: zMoney })).max(500);
const ApprovedTimeLines = z.array(z.object({ mocId: zUuid, soNgay: zDays })).max(50);
/** Số được chấp thuận của dòng điều chỉnh giá: `donGia` (cách đơn giá; null = không chấp thuận dòng) hoặc `soTien` (cách số tiền; 0 = không chấp thuận). */
const ApprovedPriceLines = z.array(z.object({ id: zUuid, donGia: zMoney.nullable().optional(), soTien: zMoney.nullable().optional() })).max(500);
/** `thayCho` (M14-2c): duyệt thay người ủy quyền này (bỏ trống: bộ luồng duyệt chung tự chọn, ưu tiên quyền của chính mình). */
const ApproveInput = z.object({ ghiChu: zOptionalText(1000), dong: ApprovedLines.optional(), giaHan: ApprovedTimeLines.optional(), dieuChinhGia: ApprovedPriceLines.optional(), thayCho: zUuid.nullable().optional() });
const SendBackInput = ReasonInput.extend({ thayCho: zUuid.nullable().optional() });
const DecisionInput = z.object({
  ketQua: z.enum(['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN']),
  ngay: zDate,
  soVanBan: zText(200, 'Phải ghi số văn bản quyết định.'),
  ghiChu: zOptionalText(1000),
  dong: ApprovedLines.optional(),
  giaHan: ApprovedTimeLines.optional(),
  dieuChinhGia: ApprovedPriceLines.optional(),
});
const NotifiedInput = z.object({ ngay: zDate, vanBan: zOptionalText(300) });
const AmendmentInput = z.object({ thayDoiIds: z.array(zUuid).min(1, 'Phải chọn ít nhất một thay đổi.').max(50), so: zText(100, 'Phải ghi số phụ lục.'), ngayKy: zDate.nullable().optional(), ngayHieuLuc: zDate.nullable().optional(), ghiChu: zOptionalText(1000) });
const PushDownInput = z.object({ hopDongThauPhuId: zUuid, tieuDe: zOptionalText(300) });
const APPROVED: readonly ChangeStatus[] = ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN'];
const HIDDEN_TEXT = '(không có quyền xem)';

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type ContractRow = Awaited<ReturnType<typeof getContractOr404>>;
/** Dữ liệu một dòng phát sinh trước khi gắn vào thay đổi. */
type LineData = Omit<Prisma.ContractChangeLineCreateManyInput, 'changeId' | 'projectId'>;
type PriceLineData = Omit<Prisma.ContractChangePriceLineCreateManyInput, 'changeId' | 'projectId'>;
const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

async function changeOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success
    ? await scoped.contractChange.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } }, priceLines: { orderBy: { sortOrder: 'asc' } }, sources: true, timeLines: { include: { milestone: true }, orderBy: { milestone: { sortOrder: 'asc' } } } } })
    : null;
  if (!row) throw new NotFoundException('Không tìm thấy thay đổi hợp đồng.');
  return row;
}
type ChangeRow = Awaited<ReturnType<typeof changeOr404>>;

export async function changeConfig(prisma: PrismaService): Promise<ChangeConfig> {
  return changeConfigOf((await prisma.appSetting.findUnique({ where: { key: CHANGE_SETTING_KEY } }))?.value);
}

@Controller()
export class ChangesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình

  @Get('cau-hinh-thay-doi')
  async getConfig() {
    return changeConfig(this.prisma);
  }

  /** Cấu hình chung của 368 (tiền tố số hiệu, hạn mức duyệt…): cần quyền THAY_DOI_CAU_HINH toàn công ty. */
  @Put('cau-hinh-thay-doi')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'THAY_DOI_CAU_HINH', null);
    const before = await changeConfig(this.prisma);
    const value = parseInput(ChangeConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: CHANGE_SETTING_KEY }, create: { key: CHANGE_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: CHANGE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Xem

  @Get('du-an/:projectId/thay-doi')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('hopDongId') contractId?: string, @Query('loai') kind?: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const rows = await scoped.contractChange.findMany({
      where: {
        projectId,
        ...(contractId && zUuid.safeParse(contractId).success ? { contractId } : {}),
        ...((CHANGE_KINDS as readonly string[]).includes(kind ?? '') ? { kind: kind as ChangeKind } : {}),
        ...((CHANGE_STATUSES as readonly string[]).includes(status ?? '') ? { status: status as ChangeStatus } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { seq: 'desc' }],
      take: 2000,
    });
    const contracts = new Map((await scoped.contract.findMany({ where: { projectId, id: { in: [...new Set(rows.map((r) => r.contractId))] } }, select: { id: true, number: true, direction: true, projectId: true, noticeDays: true } })).map((c) => [c.id, c]));
    const out = outputContextFor(me);
    return rows.map((r) => {
      const contract = contracts.get(r.contractId);
      return headerView(r, contract ?? null, !!contract && canSeeContractPriceTotals(out, contract));
    });
  }

  /**
   * TC-PL-018 (PL-25, docs/47 mục 4.3): các thay đổi của hợp đồng ĐƯỢC PHÉP đưa vào kỳ thanh toán — chỉ thay đổi đã được chấp thuận.
   * Thay đổi còn nháp, chờ duyệt, đã gửi mà chưa có quyết định không bao giờ có ở đây. Việc M11-4 nối danh sách này vào kỳ.
   */
  @Get('hop-dong/:contractId/thay-doi/duoc-thanh-toan')
  async payable(@CurrentUser() me: UserContext, @Param('contractId') contractId: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    const rows = await scoped.contractChange.findMany({ where: { contractId, kind: { in: ['PHAT_SINH', 'DIEU_CHINH_GIA'] }, status: { in: [...PAYABLE_CHANGE_STATUSES] } }, orderBy: { seq: 'asc' } });
    const see = canSeeContractPriceTotals(outputContextFor(me), contract);
    return rows.map((r) => headerView(r, contract, see));
  }

  @Get('thay-doi/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  @Get('thay-doi/:id/lich-su')
  async history(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    return historyOf(scoped, this.prisma, 'ContractChange', row.id);
  }

  // ---------------------------------------------------------------- Lập, sửa nháp

  @Post('hop-dong/:contractId/thay-doi')
  async create(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    const input = parseInput(CreateInput, body);
    this.requireDraftRight(me, contract.projectId, input.loai, me.userId);
    // M11-5b (docs/47 mục 6.5): form điện thoại gửi lại sau khi mất mạng — cùng khóa đồng bộ thì trả thay đổi đã lập, không lập trùng.
    const resent = input.khoaDongBo ? await this.findBySyncKey(scoped, me, contract.id, input.khoaDongBo) : null;
    if (resent) return resent;
    const prepared = await this.prepare(scoped, me, contract, input.loai, input, null);
    try {
      const created = await this.insertChange(scoped, me, contract, input.loai, prepared.header, prepared.sources, prepared.lines ?? [], { timeLines: prepared.timeLines ?? [], priceLines: prepared.priceLines ?? [], ...(input.khoaDongBo ? { syncKey: input.khoaDongBo } : {}) });
      return this.view(scoped, me, await changeOr404(scoped, created.id));
    } catch (error) {
      // Hai lần gửi cùng khóa đến gần như đồng thời: lần sau vấp khóa duy nhất, trả bản của lần trước.
      const again = input.khoaDongBo ? await this.findBySyncKey(scoped, me, contract.id, input.khoaDongBo) : null;
      if (again) return again;
      throw error;
    }
  }

  /** Thay đổi đã lập với khóa đồng bộ này (kèm `daCo: true`). Khóa của người khác hoặc của hợp đồng khác: từ chối, không lộ nội dung. */
  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, contractId: string, syncKey: string) {
    const existing = await this.prisma.contractChange.findUnique({ where: { syncKey }, select: { id: true, createdById: true, contractId: true } });
    if (!existing) return null;
    if (existing.createdById !== me.userId || existing.contractId !== contractId) throw new ConflictException('Khóa đồng bộ đã được dùng cho một thay đổi khác.');
    return { ...(await this.view(scoped, me, await changeOr404(scoped, existing.id))), daCo: true };
  }

  /** Sửa khi còn nháp. Không gửi `dong` hoặc `canCu` thì giữ nguyên phần đó. */
  @Put('thay-doi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    this.requireDraftRight(me, row.projectId, row.kind, row.createdById);
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ sửa được thay đổi còn nháp.');
    const contract = await getContractOr404(scoped, row.contractId);
    const input = parseInput(HeaderInput, body);
    const prepared = await this.prepare(scoped, me, contract, row.kind, input, row);
    await scoped.$transaction(async (tx) => {
      if (input.canCu) {
        await tx.contractChangeSource.deleteMany({ where: { changeId: id } });
        await tx.contractChangeSource.createMany({ data: prepared.sources.map((s) => ({ ...s, changeId: id, projectId: row.projectId })) });
      }
      if (prepared.lines) {
        await tx.contractChangeLine.deleteMany({ where: { changeId: id } });
        await tx.contractChangeLine.createMany({ data: prepared.lines.map((l) => ({ ...l, changeId: id, projectId: row.projectId })) });
      }
      if (prepared.priceLines) {
        await tx.contractChangePriceLine.deleteMany({ where: { changeId: id } });
        await tx.contractChangePriceLine.createMany({ data: prepared.priceLines.map((l) => ({ ...l, changeId: id, projectId: row.projectId })) });
      }
      if (prepared.timeLines) {
        await tx.contractChangeTimeLine.deleteMany({ where: { changeId: id } });
        await tx.contractChangeTimeLine.createMany({ data: prepared.timeLines.map((l) => ({ ...l, changeId: id, projectId: row.projectId })) });
      }
      const changed = await tx.contractChange.updateMany({ where: { id, status: 'NHAP' }, data: prepared.header });
      if (changed.count !== 1) throw new ConflictException('Thay đổi vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, {
        entityType: 'ContractChange', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId,
        before: { tieuDe: row.title, giaTriDeNghi: row.proposedAmount, soNgayDeNghi: row.proposedDays, soDong: row.lines.length + row.priceLines.length, soCanCu: row.sources.length },
        after: { tieuDe: prepared.header.title, giaTriDeNghi: prepared.header.proposedAmount, soNgayDeNghi: prepared.header.proposedDays, soDong: (prepared.lines?.length ?? row.lines.length) + (prepared.priceLines?.length ?? row.priceLines.length), soCanCu: input.canCu ? prepared.sources.length : row.sources.length },
      });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Luồng trạng thái

  /**
   * Trình duyệt nội bộ: kiểm tra đầy đủ, chụp số đề nghị, mở phiên duyệt ở bộ luồng duyệt chung (chụp các cấp theo bảng hạn mức — mặc định
   * là cấu hình `capDuyet`), lưu kết quả kiểm tra pháp lý.
   */
  @Post('thay-doi/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_LAP', row.projectId);
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ trình duyệt được thay đổi còn nháp.');
    const contract = await getContractOr404(scoped, row.contractId);
    const snapshot = await this.snapshot(scoped, contract, row, true);
    const checks = await this.legalChecks(scoped, contract, row);
    await scoped.$transaction(async (tx) => {
      for (const line of snapshot.lineAmounts) await tx.contractChangeLine.update({ where: { id: line.id }, data: { amount: line.amount } });
      // M14-2c: số tiền so hạn mức là giá trị đề nghị (điều chỉnh giá: giá trị ước tính), số ngày là tổng ngày gia hạn đề nghị; tỷ lệ tính theo
      // giá hợp đồng hiệu lực hôm nay (như M11 mục 4.2).
      const { phien } = await startDocumentApproval(tx, this.prisma, me, 'THAY_DOI_HOP_DONG', row.id, changeDocInfo(row, snapshot.thresholdAmount, snapshot.proposedDays));
      const plan = (phien.levels as LevelSpec[]).map((l) => ({ cap: l.cap, vaiTro: l.vaiTro.join(', ') }));
      await this.transition(tx, me, row, 'TRINH_DUYET', {
        status: 'CHO_DUYET', proposedAmount: snapshot.proposedAmount, proposedDays: snapshot.proposedDays, approvalRound: phien.round, submittedById: me.userId, submittedAt: new Date(),
      }, { capDuyet: plan, phienDuyet: phien.id, ...(row.kind === 'DIEU_CHINH_GIA' ? { giaTriUocTinhXetHanMuc: snapshot.thresholdAmount } : {}) });
    });
    await this.rules.record(scoped, { projectId: row.projectId, entityType: 'ContractChange', entityId: row.id }, checks, me.userId);
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /**
   * Duyệt một cấp. Người duyệt phải giữ vai trò của cấp đó ở dự án (hoặc toàn công ty) hoặc duyệt thay người ủy quyền, không phải người lập
   * hay người trình, và chưa duyệt cấp khác của thay đổi này (IAM-02) — bộ luồng duyệt chung kiểm. Hợp đồng giao thầu: cấp cuối duyệt là
   * quyết định của 368 — gửi kèm `dong` (hoặc `soNgay`) khi chỉ chấp thuận một phần.
   */
  @Post('thay-doi/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_DUYET', row.projectId);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Thay đổi không ở trạng thái chờ duyệt.');
    const input = parseInput(ApproveInput, body ?? {});
    const contract = await getContractOr404(scoped, row.contractId);
    const own = contract.direction === 'GIAO_THAU';
    const partial = input.dong !== undefined || input.giaHan !== undefined || input.dieuChinhGia !== undefined;
    const level = await this.waitingLevel(row.id);
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'THAY_DOI_HOP_DONG', row.id, { decision: 'DUYET', comment: input.ghiChu || null, onBehalfOfId: input.thayCho ?? null, legacy: changeLegacy(row) });
      const last = result.status === 'DA_DUYET';
      if ((input.dong || input.giaHan || input.dieuChinhGia) && !(last && own)) throw new BadRequestException('Số được chấp thuận chỉ ghi ở cấp duyệt cuối của thay đổi trên hợp đồng giao thầu.');
      if (!last) return writeAudit(tx, { entityType: 'ContractChange', entityId: row.id, action: 'DUYET_CAP', projectId: row.projectId, userId: me.userId, after: { cap: level?.cap ?? null, vaiTro: level?.vaiTro ?? null, ghiChu: input.ghiChu || null, phienDuyet: result.requestId } });
      if (!own) return this.transition(tx, me, row, 'DUYET', { status: 'DA_DUYET' }, { cap: level?.cap ?? null, ghiChu: input.ghiChu || null, phienDuyet: result.requestId });
      const decision = await this.decisionData(scoped, contract, row, partial ? 'CHAP_THUAN_MOT_PHAN' : 'CHAP_THUAN', input);
      for (const line of decision.lines) await tx.contractChangeLine.update({ where: { id: line.id }, data: line.data });
      for (const line of decision.timeLines) await tx.contractChangeTimeLine.update({ where: { id: line.id }, data: { approvedDays: line.approvedDays } });
      const canDieuChinh = await this.applyPriceDecision(tx, contract, row, decision.priceLines);
      return this.transition(tx, me, row, 'DUYET', { ...decision.header, decisionDate: today(), decisionNote: input.ghiChu || null, decidedById: me.userId }, { cap: level?.cap ?? null, ghiChu: input.ghiChu || null, phienDuyet: result.requestId, ...(canDieuChinh.length ? { canDieuChinhKyThanhToan: canDieuChinh } : {}) });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /** Trả lại về nháp, bắt buộc lý do. Người trả lại phải duyệt được cấp đang chờ (bộ luồng duyệt chung kiểm). */
  @Post('thay-doi/:id/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_DUYET', row.projectId);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Thay đổi không ở trạng thái chờ duyệt.');
    const { lyDo, thayCho } = parseInput(SendBackInput, body);
    const level = await this.waitingLevel(row.id);
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'THAY_DOI_HOP_DONG', row.id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy: changeLegacy(row) });
      await this.transition(tx, me, row, 'TRA_LAI', { status: 'NHAP' }, { cap: level?.cap ?? null, ghiChu: lyDo, phienDuyet: result.requestId });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /** Gửi bên giao thầu (chỉ hợp đồng nhận thầu): chụp lại số đề nghị, lưu lại kết quả kiểm tra pháp lý. */
  @Post('thay-doi/:id/gui')
  async send(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_LAP', row.projectId);
    const contract = await getContractOr404(scoped, row.contractId);
    if (contract.direction === 'GIAO_THAU') throw new ConflictException('Hợp đồng giao thầu không có bước gửi: duyệt đủ cấp nội bộ là quyết định của 368.');
    if (row.status !== 'DA_DUYET') throw new ConflictException('Chỉ gửi được thay đổi đã duyệt đủ các cấp nội bộ.');
    const snapshot = await this.snapshot(scoped, contract, row, true);
    const checks = await this.legalChecks(scoped, contract, row);
    await scoped.$transaction((tx) => this.transition(tx, me, row, 'GUI', { status: 'DA_GUI', proposedAmount: snapshot.proposedAmount, proposedDays: snapshot.proposedDays, sentById: me.userId, sentAt: new Date() }));
    await this.rules.record(scoped, { projectId: row.projectId, entityType: 'ContractChange', entityId: row.id }, checks, me.userId);
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /**
   * Ghi quyết định của bên giao thầu (cần số văn bản và ngày). Chấp thuận: lấy nguyên số đề nghị. Chấp thuận một phần: bắt buộc
   * ghi số được chấp thuận của TỪNG dòng (gia hạn: số ngày). Thiếu tệp đính kèm chỉ cảnh báo, không chặn.
   */
  @Post('thay-doi/:id/ket-qua')
  async decide(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_GHI_KET_QUA', row.projectId);
    if (row.status !== 'DA_GUI') throw new ConflictException('Chỉ ghi quyết định cho thay đổi đã gửi bên giao thầu.');
    const input = parseInput(DecisionInput, body);
    if (input.ngay > today()) throw new BadRequestException('Ngày quyết định không được sau hôm nay.');
    const contract = await getContractOr404(scoped, row.contractId);
    const decision = await this.decisionData(scoped, contract, row, input.ketQua, input);
    await scoped.$transaction(async (tx) => {
      for (const line of decision.lines) await tx.contractChangeLine.update({ where: { id: line.id }, data: line.data });
      for (const line of decision.timeLines) await tx.contractChangeTimeLine.update({ where: { id: line.id }, data: { approvedDays: line.approvedDays } });
      const canDieuChinh = await this.applyPriceDecision(tx, contract, row, decision.priceLines);
      await this.transition(tx, me, row, 'GHI_KET_QUA', { ...decision.header, decisionDate: input.ngay, decisionDocument: input.soVanBan, decisionNote: input.ghiChu || null, decidedById: me.userId }, { soVanBan: input.soVanBan, ghiChu: input.ghiChu || null, ...(canDieuChinh.length ? { canDieuChinhKyThanhToan: canDieuChinh } : {}) });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /** Hủy, bắt buộc lý do. Thay đổi đã có quyết định thì không hủy: bên giao thầu đổi ý thì lập thay đổi mới (docs/47 mục 4.1). */
  @Post('thay-doi/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    if (row.status === 'NHAP') this.requireDraftRight(me, row.projectId, row.kind, row.createdById);
    else requirePermission(me, 'THAY_DOI_LAP', row.projectId);
    if (!CANCELLABLE.includes(row.status)) throw new ConflictException('Thay đổi đã có quyết định hoặc đã hủy thì không hủy được. Bên giao thầu đổi ý thì lập thay đổi mới.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await this.transition(tx, me, row, 'HUY', { status: 'HUY', cancelReason: lyDo, cancelledById: me.userId, cancelledAt: new Date() }, { ghiChu: lyDo });
      await cancelDocumentApproval(tx, me, 'THAY_DOI_HOP_DONG', row.id, lyDo); // M14-2c: hủy phiên duyệt đang dở (nếu có)
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /** Ghi đã thông báo cho bên giao thầu (ngày, văn bản) — PL-30; hạn thông báo và nhắc hạn: việc M11-3. */
  @Post('thay-doi/:id/da-thong-bao')
  async notified(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_LAP', row.projectId);
    if (row.status === 'HUY') throw new ConflictException('Thay đổi đã hủy.');
    const input = parseInput(NotifiedInput, body);
    if (input.ngay > today()) throw new BadRequestException('Ngày thông báo không được sau hôm nay.');
    await scoped.$transaction(async (tx) => {
      await tx.contractChange.update({ where: { id }, data: { notifiedDate: input.ngay, noticeDocument: input.vanBan || null } });
      await writeAudit(tx, { entityType: 'ContractChange', entityId: id, action: 'GHI_DA_THONG_BAO', projectId: row.projectId, userId: me.userId, before: { ngayThongBao: row.notifiedDate, vanBan: row.noticeDocument }, after: { ngayThongBao: input.ngay, vanBan: input.vanBan || null } });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  // ---------------------------------------------------------------- M11-2: phụ lục, thầu phụ, xuất Excel

  /**
   * Tạo phụ lục NHÁP từ một hoặc nhiều thay đổi đã chấp thuận của cùng hợp đồng (docs/47 mục 4.4): chép BOQ của phiên bản hiện hành,
   * đổi khối lượng dòng có sẵn theo số chấp thuận, thêm dòng mới (khóa dòng mới ghi vào `newLineKey`); giá trị phiên bản = giá trị cũ
   * + tổng chấp thuận. Phụ lục đi tiếp luồng trình ký, duyệt có sẵn; còn nháp thì trần thanh toán chưa đổi.
   * Dòng có sẵn nhưng đơn giá chấp thuận KHÁC đơn giá hợp đồng: thêm thành dòng mới (một dòng BOQ chỉ có một đơn giá).
   */
  @Post('hop-dong/:contractId/thay-doi/tao-phu-luc')
  async createAmendment(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const input = parseInput(AmendmentInput, body);
    const ids = [...new Set(input.thayDoiIds)];
    const changes = await scoped.contractChange.findMany({ where: { id: { in: ids }, contractId: contract.id }, include: { lines: { orderBy: { sortOrder: 'asc' } }, priceLines: { orderBy: { sortOrder: 'asc' } } }, orderBy: { seq: 'asc' } });
    if (changes.length !== ids.length) throw new BadRequestException('Có thay đổi không thuộc hợp đồng này.');
    // M11-4b (docs/47 mục 4.4): thay đổi điều chỉnh giá cách ĐƠN GIÁ vào phụ lục nghĩa là các bên thống nhất GHI đơn giá điều chỉnh vào phụ
    // lục: dòng BOQ của phụ lục nhận đơn giá điều chỉnh chấp thuận (áp cho mọi kỳ dùng phiên bản đó, không còn theo khoảng ngày). Một dòng
    // BOQ chỉ có một đơn giá nên các thay đổi được chọn không được mang hai đơn giá khác nhau cho cùng một dòng, và không gộp chung với
    // phát sinh khối lượng trên chính dòng đó (thành tiền chấp thuận của phát sinh tính theo đơn giá cũ).
    const newPrices = new Map<string, bigint>();
    const priceProblems: string[] = [];
    for (const change of changes) {
      for (const line of change.priceLines) {
        if (line.mode !== 'DON_GIA' || !line.boqLineKey || line.approvedUnitPrice === null) continue;
        const known = newPrices.get(line.boqLineKey);
        if (known !== undefined && known !== line.approvedUnitPrice) priceProblems.push(`Dòng "${line.description}" có hai đơn giá điều chỉnh khác nhau trong các thay đổi được chọn; một dòng BOQ của phụ lục chỉ có một đơn giá — hãy chọn một thay đổi, hoặc lập phụ lục và sửa dòng bằng tay.`);
        newPrices.set(line.boqLineKey, line.approvedUnitPrice);
      }
    }
    for (const change of changes) {
      for (const line of change.lines) if (line.boqLineKey && newPrices.has(line.boqLineKey)) priceProblems.push(`Thay đổi ${change.number} có phát sinh khối lượng trên dòng "${line.description}" cùng lúc dòng này đổi đơn giá; hãy tách thành hai phụ lục.`);
    }
    if (priceProblems.length) throw new BadRequestException({ message: 'Chưa tạo được phụ lục từ các thay đổi này.', chiTiet: [...new Set(priceProblems)] });
    const taken = changes.filter((c) => c.contractVersionId);
    if (taken.length) throw new ConflictException(`Thay đổi ${taken.map((c) => c.number).join(', ')} đã thuộc một phụ lục chưa hủy. Một thay đổi chỉ thuộc một phụ lục.`);
    const notApproved = changes.filter((c) => !APPROVED.includes(c.status));
    if (notApproved.length) throw new ConflictException(`Chỉ đưa vào phụ lục thay đổi đã được chấp thuận (chưa đạt: ${notApproved.map((c) => c.number).join(', ')}).`);
    const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
    const base = amendmentBase(versions);
    if (!base) throw new ConflictException('Hợp đồng chưa có phiên bản hiệu lực để lập phụ lục.');
    const rule = roundingRuleOf(contract);
    const total = sumMoney(changes.map((c) => c.approvedAmount ?? 0n));
    if (base.value + total < 0n) throw new BadRequestException('Giá trị phụ lục sau thay đổi bị âm.');

    return scoped.$transaction(async (tx) => {
      // Khóa dòng hợp đồng: hai người không cùng lúc đưa một thay đổi vào hai phụ lục.
      await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contract.id}::uuid FOR UPDATE`;
      const still = await tx.contractChange.count({ where: { id: { in: ids }, contractVersionId: null, status: { in: [...APPROVED] } } });
      if (still !== ids.length) throw new ConflictException('Có thay đổi vừa được người khác xử lý. Hãy tải lại.');
      const seq = Math.max(...versions.map((v) => v.seq)) + 1;
      const { version, lines: copied } = await copyAsAmendment(tx, { contract, base, seq, number: input.so, signedDate: input.ngayKy ?? null, effectiveDate: input.ngayHieuLuc ?? null, value: base.value + total, note: input.ghiChu || `Từ thay đổi ${changes.map((c) => c.number).join(', ')}`, userId: me.userId });
      const byKey = new Map(copied.map((l) => [l.lineKey, l]));
      const delta = new Map<string, bigint>();
      let sortOrder = Math.max(0, ...copied.map((l) => l.sortOrder));
      let added = 0;
      for (const change of changes) {
        for (const line of change.lines) {
          const quantity = line.approvedQuantity ? scaled(line.approvedQuantity) : 0n;
          if (quantity === 0n) continue; // dòng không được chấp thuận
          const unitPrice = line.approvedUnitPrice ?? line.unitPrice;
          const existing = line.boqLineKey ? byKey.get(line.boqLineKey) : undefined;
          if (line.boqLineKey && !existing) throw new ConflictException(`Thay đổi ${change.number}: dòng "${line.description}" không còn trong phiên bản hợp đồng hiện hành.`);
          if (existing && existing.unitPrice === unitPrice) {
            delta.set(existing.lineKey, (delta.get(existing.lineKey) ?? 0n) + quantity);
            continue;
          }
          if (quantity < 0n) throw new BadRequestException(`Thay đổi ${change.number}: dòng "${line.description}" giảm khối lượng với đơn giá khác đơn giá hợp đồng — không tự đưa vào phụ lục được, hãy lập phụ lục và sửa dòng bằng tay.`);
          const lineKey = randomUUID();
          await tx.boqLine.create({
            data: {
              projectId: contract.projectId, contractId: contract.id, versionId: version.id, partId: line.partId, lineKey, code: line.code, description: existing ? `${line.description} (phát sinh ${change.number})` : line.description, unit: line.unit,
              quantity: formatQuantity(quantity), unitPrice, amount: lineAmount(quantity, unitPrice, rule), wbsNodeId: line.wbsNodeId, isSubcontract: contract.direction === 'GIAO_THAU', parentLineKey: existing?.parentLineKey ?? null, sortOrder: ++sortOrder, section: line.section,
            },
          });
          await tx.contractChangeLine.update({ where: { id: line.id }, data: { newLineKey: lineKey } });
          added += 1;
        }
      }
      for (const [lineKey, change] of delta) {
        const line = byKey.get(lineKey)!;
        const quantity = scaled(line.quantity) + change;
        if (quantity < 0n) throw new BadRequestException(`Dòng "${line.description}": khối lượng sau các thay đổi bị âm.`);
        // Thành tiền dòng tính lại từ khối lượng mới × đơn giá, làm tròn theo dòng (docs/40 mục 4.2).
        await tx.boqLine.update({ where: { versionId_lineKey: { versionId: version.id, lineKey } }, data: { quantity: formatQuantity(quantity), amount: lineAmount(quantity, line.unitPrice, rule) } });
      }
      // M11-4b: áp đơn giá điều chỉnh chấp thuận vào dòng BOQ của phụ lục; thành tiền dòng tính lại = khối lượng × đơn giá mới, làm tròn theo
      // dòng (docs/40 mục 4.2); giá trị phụ lục cộng thêm đúng phần chênh thành tiền của các dòng đổi đơn giá.
      let priceDelta = 0n;
      for (const [lineKey, unitPrice] of newPrices) {
        const line = byKey.get(lineKey);
        if (!line) throw new ConflictException('Có dòng điều chỉnh đơn giá không còn trong phiên bản hợp đồng hiện hành.');
        const amount = lineAmount(scaled(line.quantity), unitPrice, rule);
        priceDelta += amount - line.amount;
        await tx.boqLine.update({ where: { versionId_lineKey: { versionId: version.id, lineKey } }, data: { unitPrice, amount } });
      }
      let value = version.value;
      if (priceDelta !== 0n) {
        value = version.value + priceDelta;
        if (value < 0n) throw new BadRequestException('Giá trị phụ lục sau thay đổi bị âm.');
        await tx.contractVersion.update({ where: { id: version.id }, data: { value } });
      }
      await tx.contractChange.updateMany({ where: { id: { in: ids } }, data: { contractVersionId: version.id } });
      const summary = { thayDoi: changes.map((c) => c.number), tongChapThuan: total, soDongDoiKhoiLuong: delta.size, soDongMoi: added, soDongDoiDonGia: newPrices.size, chenhDoDoiDonGia: priceDelta, chepTuPhienBan: base.seq };
      await writeAudit(tx, { entityType: 'ContractVersion', entityId: version.id, action: 'TAO_PHU_LUC', projectId: contract.projectId, userId: me.userId, after: { ...version, value, soDongBoqChep: copied.length, ...summary } });
      for (const change of changes) await writeAudit(tx, { entityType: 'ContractChange', entityId: change.id, action: 'GAN_PHU_LUC', projectId: contract.projectId, userId: me.userId, after: { phuLucId: version.id, ghiChu: `Đưa vào phụ lục nháp ${input.so}` } });
      const seePrices = canSeeContractPriceTotals(outputContextFor(me), contract);
      return { phienBan: { id: version.id, seq: version.seq, so: version.number, trangThai: version.status, giaTri: seePrices ? value : null }, ...summary, tongChapThuan: seePrices ? total : null, chenhDoDoiDonGia: seePrices ? priceDelta : null };
    });
  }

  /**
   * Đẩy thay đổi của hợp đồng nhận thầu xuống một hợp đồng giao thầu con (docs/47 mục 4.8): lập thay đổi NHÁP trên hợp đồng thầu phụ,
   * chép các dòng có dòng giao thầu tương ứng (`parentLineKey`), đơn giá lấy theo hợp đồng giao thầu, người lập sửa được; ghi thay đổi cha.
   */
  @Post('thay-doi/:id/tao-cho-thau-phu')
  async pushDown(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const parent = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_LAP', parent.projectId);
    requirePermission(me, 'XEM_DON_GIA_GIAO_THAU', parent.projectId);
    const input = parseInput(PushDownInput, body);
    const contract = await getContractOr404(scoped, parent.contractId);
    if (contract.direction !== 'NHAN_THAU' || parent.kind !== 'PHAT_SINH') throw new ConflictException('Chỉ đẩy xuống thầu phụ thay đổi loại phát sinh của hợp đồng nhận thầu.');
    if (parent.status === 'HUY' || parent.status === 'KHONG_CHAP_THUAN') throw new ConflictException('Thay đổi đã hủy hoặc không được chấp thuận thì không đẩy xuống thầu phụ.');
    const sub = await getContractOr404(scoped, input.hopDongThauPhuId);
    if (sub.direction !== 'GIAO_THAU' || sub.parentContractId !== contract.id) throw new BadRequestException('Hợp đồng được chọn không phải hợp đồng giao thầu của hợp đồng này.');
    const subBoq = [...(await this.currentBoq(scoped, sub)).values()].sort((a, b) => a.sortOrder - b.sortOrder);
    const rule = roundingRuleOf(sub);
    const lines = parent.lines.flatMap((line) => {
      const target = line.boqLineKey ? subBoq.find((l) => l.parentLineKey === line.boqLineKey) : undefined;
      const quantity = scaled(line.approvedQuantity ?? line.quantity);
      if (!target || quantity === 0n) return [];
      return [{ target, quantity }];
    });
    if (!lines.length) throw new BadRequestException('Thay đổi này không có dòng nào có dòng giao thầu tương ứng ở hợp đồng thầu phụ được chọn.');
    const problems = validateVariationLines(lines.map((l) => ({ boqLineKey: l.target.lineKey, description: l.target.description, unit: l.target.unit, partPriceType: '', quantity: l.quantity, unitPrice: l.target.unitPrice, priceBasis: 'DON_GIA_HOP_DONG' as const })), currentMap(new Map(subBoq.map((l) => [l.lineKey, l]))), false);
    if (problems.length) throw new BadRequestException({ message: 'Chưa đẩy xuống thầu phụ được.', chiTiet: problems });
    const data = lines.map((l, i) => ({
      contractId: sub.id, partId: l.target.partId, boqLineKey: l.target.lineKey, code: l.target.code, description: l.target.description, unit: l.target.unit, wbsNodeId: l.target.wbsNodeId, section: l.target.section,
      quantity: formatQuantity(l.quantity), unitPrice: l.target.unitPrice, priceBasis: 'DON_GIA_HOP_DONG' as const, priceBasisNote: null, amount: lineAmount(l.quantity, l.target.unitPrice, rule), isSubcontract: true, sortOrder: i,
    }));
    const header = { title: input.tieuDe || parent.title, description: `Theo thay đổi ${parent.number} của hợp đồng ${contract.number}.`, origin: parent.origin, eventDate: parent.eventDate, proposedAmount: sumMoney(data.map((l) => l.amount)), proposedDays: 0, noticeDueDate: noticeDueDate(parent.eventDate, sub.noticeDays) };
    const created = await this.insertChange(scoped, me, sub, 'PHAT_SINH', header, parent.sources.map((s) => ({ kind: s.kind, sourceId: s.sourceId })), data, { parentChangeId: parent.id });
    return this.view(scoped, me, await changeOr404(scoped, created.id));
  }

  /** Xuất sổ thay đổi của dự án ra Excel, mỗi dòng phát sinh một hàng. Che đơn giá giao thầu bằng cùng lớp che trường như API (docs/47 mục 5). */
  @Get('du-an/:projectId/thay-doi/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('hopDongId') contractId?: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const changes = await scoped.contractChange.findMany({ where: { projectId, ...(contractId && zUuid.safeParse(contractId).success ? { contractId } : {}) }, include: { lines: { orderBy: { sortOrder: 'asc' } } }, orderBy: [{ contractId: 'asc' }, { seq: 'asc' }], take: 2000 });
    const contracts = new Map((await scoped.contract.findMany({ where: { projectId }, select: { id: true, number: true, direction: true, projectId: true } })).map((c) => [c.id, c]));
    const out = outputContextFor(me);
    const rows = changes.flatMap((c) => {
      const contract = contracts.get(c.contractId);
      const see = !!contract && canSeeContractPriceTotals(out, contract);
      const head = {
        so: c.number, loai: c.kind, tieuDe: c.title, hopDong: contract?.number ?? '', trangThai: c.status, ngaySuViec: c.eventDate.toISOString().slice(0, 10), soNgayDeNghi: c.proposedDays || '', soNgayChapThuan: c.approvedDays ?? '',
        giaTriDeNghi: see ? c.proposedAmount.toString() : HIDDEN_TEXT, giaTriChapThuan: see ? (c.approvedAmount?.toString() ?? '') : HIDDEN_TEXT,
      };
      if (!c.lines.length) return [head];
      // Che trường theo quyền TRƯỚC khi ghi tệp: cùng hàm toOutput như API.
      const safe = toOutput(c.lines.map((l) => ({ projectId: l.projectId, contractId: l.contractId, isSubcontract: l.isSubcontract, description: l.description, unit: l.unit, quantity: l.quantity.toFixed(4), unitPrice: l.unitPrice, amount: l.amount, approvedQuantity: l.approvedQuantity?.toFixed(4) ?? '', approvedUnitPrice: l.approvedUnitPrice, approvedAmount: l.approvedAmount })), out) as Record<string, unknown>[];
      const money = (l: Record<string, unknown>, key: string) => l[key] ?? (l[HIDDEN_FLAG] ? HIDDEN_TEXT : '');
      return safe.map((l) => ({ ...head, noiDung: l.description, donVi: l.unit, khoiLuong: l.quantity, donGia: money(l, 'unitPrice'), thanhTien: money(l, 'amount'), khoiLuongChapThuan: l.approvedQuantity, donGiaChapThuan: money(l, 'approvedUnitPrice'), thanhTienChapThuan: money(l, 'approvedAmount') }));
    });
    const buffer = await writeTableXlsx('Thay doi hop dong', 'Sổ thay đổi hợp đồng', [
      { header: 'Số hiệu', key: 'so', width: 10 }, { header: 'Loại', key: 'loai', width: 14 }, { header: 'Tiêu đề', key: 'tieuDe', width: 36 }, { header: 'Hợp đồng', key: 'hopDong', width: 16 }, { header: 'Trạng thái', key: 'trangThai', width: 20 },
      { header: 'Ngày sự việc', key: 'ngaySuViec', width: 12 }, { header: 'Nội dung dòng', key: 'noiDung', width: 40 }, { header: 'Đơn vị', key: 'donVi', width: 8 }, { header: 'Khối lượng đề nghị', key: 'khoiLuong', width: 14 },
      { header: 'Đơn giá đề nghị', key: 'donGia', width: 16 }, { header: 'Thành tiền đề nghị', key: 'thanhTien', width: 18 }, { header: 'Khối lượng chấp thuận', key: 'khoiLuongChapThuan', width: 14 }, { header: 'Đơn giá chấp thuận', key: 'donGiaChapThuan', width: 16 },
      { header: 'Thành tiền chấp thuận', key: 'thanhTienChapThuan', width: 18 }, { header: 'Giá trị đề nghị của thay đổi', key: 'giaTriDeNghi', width: 20 }, { header: 'Giá trị chấp thuận của thay đổi', key: 'giaTriChapThuan', width: 20 },
      { header: 'Số ngày đề nghị', key: 'soNgayDeNghi', width: 10 }, { header: 'Số ngày chấp thuận', key: 'soNgayChapThuan', width: 10 },
    ], rows);
    return new StreamableFile(buffer, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', disposition: 'attachment; filename="so-thay-doi-hop-dong.xlsx"' });
  }

  // ---------------------------------------------------------------- M11-3: sự kiện căn cứ gợi ý, đầu mối chưa xử lý

  /**
   * Sự kiện căn cứ gợi ý khi lập gia hạn (docs/47 mục 4.7): lệnh dừng thi công của dự án kèm số ngày dừng, sự việc nhật ký loại dừng
   * thi công và thay đổi thiết kế, phiếu hỏi đáp có ảnh hưởng tiến độ, thay đổi phát sinh của cùng hợp đồng. Phần mềm chỉ liệt kê và
   * cộng số ngày dừng để THAM KHẢO; không tự đề xuất số ngày gia hạn.
   */
  @Get('hop-dong/:contractId/thay-doi/su-kien-can-cu')
  async basisEvents(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const projectId = contract.projectId;
    const stops = (await scoped.stopWorkOrder.findMany({ where: { projectId }, orderBy: { issuedAt: 'asc' } })).map((o) => ({
      loai: 'LENH_DUNG' as const, banGhiId: o.id, lyDo: o.reason, ngayDung: o.issuedAt, ngayChoThiCongLai: o.resumedAt, dangDung: o.status === 'DANG_DUNG', soNgayDung: stopOrderDays(o.issuedAt, o.status === 'DANG_DUNG' ? null : o.resumedAt, at),
    }));
    const incidents = await scoped.siteDiaryIncident.findMany({ where: { projectId, type: { in: ['DUNG_THI_CONG', 'THAY_DOI_THIET_KE'] } }, include: { diary: { select: { date: true } } }, orderBy: { diary: { date: 'asc' } }, take: 500 });
    const rfis = await scoped.rfi.findMany({ where: { projectId, scheduleImpact: true, status: { not: 'HUY' } }, orderBy: { seq: 'asc' } });
    const variations = await scoped.contractChange.findMany({ where: { contractId: contract.id, kind: 'PHAT_SINH', status: { not: 'HUY' } }, orderBy: { seq: 'asc' } });
    return {
      ngay: at,
      lenhDung: stops,
      // Chỉ để tham khảo: các lệnh dừng có thể chồng ngày lên nhau, người lập tự xem xét.
      tongNgayDungThamKhao: stops.reduce((sum, o) => sum + o.soNgayDung, 0),
      suViec: incidents.map((i) => ({ loai: 'SU_VIEC_NHAT_KY' as const, banGhiId: i.id, loaiSuViec: i.type, ngay: i.diary.date, noiDung: i.description })),
      hoiDap: rfis.map((r) => ({ loai: 'RFI' as const, banGhiId: r.id, so: r.number, tieuDe: r.subject, ghiChuAnhHuong: r.impactNote })),
      phatSinh: variations.map((c) => ({ thayDoiId: c.id, so: c.number, tieuDe: c.title, trangThai: c.status })),
    };
  }

  /** Đầu mối chưa xử lý của dự án (docs/47 mục 4.7, 6.1): phiếu hỏi đáp có ảnh hưởng chi phí hoặc tiến độ, lệnh dừng thi công, mà chưa gắn vào thay đổi nào (không tính thay đổi đã hủy). Không nhắc hạn. */
  @Get('du-an/:projectId/thay-doi/dau-moi')
  async openLeads(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const linked = await scoped.contractChangeSource.findMany({ where: { projectId, kind: { in: ['RFI', 'LENH_DUNG'] }, change: { status: { not: 'HUY' } } }, select: { kind: true, sourceId: true } });
    const used = new Set(linked.map((l) => `${l.kind}:${l.sourceId}`));
    const rfis = await scoped.rfi.findMany({ where: { projectId, status: { not: 'HUY' }, OR: [{ costImpact: true }, { scheduleImpact: true }] }, orderBy: { seq: 'asc' } });
    const stops = await scoped.stopWorkOrder.findMany({ where: { projectId }, orderBy: { issuedAt: 'asc' } });
    return {
      hoiDap: rfis.filter((r) => !used.has(`RFI:${r.id}`)).map((r) => ({ loai: 'RFI' as const, banGhiId: r.id, so: r.number, tieuDe: r.subject, anhHuongChiPhi: r.costImpact === true, anhHuongTienDo: r.scheduleImpact === true, ghiChuAnhHuong: r.impactNote })),
      lenhDung: stops.filter((o) => !used.has(`LENH_DUNG:${o.id}`)).map((o) => ({ loai: 'LENH_DUNG' as const, banGhiId: o.id, lyDo: o.reason, ngayDung: o.issuedAt, dangDung: o.status === 'DANG_DUNG', soNgayDung: stopOrderDays(o.issuedAt, o.status === 'DANG_DUNG' ? null : o.resumedAt, today()) })),
    };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  /** Quyền lập, sửa nháp: THAY_DOI_LAP; hoặc THAY_DOI_LAP_NHAP với nháp của chính mình, loại phát sinh hoặc gia hạn. */
  private requireDraftRight(me: UserContext, projectId: string, kind: ChangeKind, creatorId: string | null): void {
    if (can(me, 'THAY_DOI_LAP', projectId)) return;
    if (can(me, 'THAY_DOI_LAP_NHAP', projectId) && DRAFT_ONLY_KINDS.includes(kind) && creatorId === me.userId) return;
    requirePermission(me, 'THAY_DOI_LAP', projectId);
  }

  /** Ghi một thay đổi mới: khóa hợp đồng để cấp số thứ tự, số hiệu theo tiền tố cấu hình, kèm căn cứ, dòng và nhật ký. */
  private async insertChange(
    scoped: ScopedPrisma, me: UserContext, contract: ContractRow, kind: ChangeKind,
    header: { title: string; description: string | null; origin: (typeof ORIGINS)[number]; eventDate: Date; proposedAmount: bigint; proposedDays: number; noticeDueDate: Date | null },
    sources: { kind: (typeof SOURCE_KINDS)[number]; sourceId: string }[], lines: LineData[],
    extra: { parentChangeId?: string; syncKey?: string; timeLines?: { milestoneId: string; days: number }[]; priceLines?: PriceLineData[] },
  ) {
    const { timeLines = [], priceLines = [], ...links } = extra;
    const config = await changeConfig(this.prisma);
    return scoped.$transaction(async (tx) => {
      // Khóa dòng hợp đồng để hai người lập cùng lúc không trùng số thứ tự.
      await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contract.id}::uuid FOR UPDATE`;
      const seq = ((await tx.contractChange.aggregate({ where: { contractId: contract.id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.contractChange.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, seq, number: changeNumber(config, kind, seq), kind, isSubcontract: contract.direction === 'GIAO_THAU', createdById: me.userId, ...header, ...links,
          sources: { create: sources.map((s) => ({ ...s, projectId: contract.projectId })) },
        },
      });
      if (lines.length) await tx.contractChangeLine.createMany({ data: lines.map((l) => ({ ...l, changeId: row.id, projectId: contract.projectId })) });
      if (timeLines.length) await tx.contractChangeTimeLine.createMany({ data: timeLines.map((l) => ({ ...l, changeId: row.id, projectId: contract.projectId })) });
      if (priceLines.length) await tx.contractChangePriceLine.createMany({ data: priceLines.map((l) => ({ ...l, changeId: row.id, projectId: contract.projectId })) });
      await writeAudit(tx, { entityType: 'ContractChange', entityId: row.id, action: 'LAP', projectId: contract.projectId, userId: me.userId, after: { ...row, soDong: lines.length + priceLines.length, soCanCu: sources.length } });
      return row;
    });
  }

  /**
   * docs/47 mục 4.8: tổng khối lượng phát sinh cho thầu phụ trên một dòng (thay đổi này cộng các thay đổi thầu phụ ĐÃ chấp thuận khác
   * của cùng thay đổi cha) vượt khối lượng phát sinh của 368 trên dòng cha → cảnh báo. Khi vào phụ lục, SUB-01 có sẵn sẽ chặn nếu vượt
   * khối lượng dòng cha.
   */
  private async subcontractWarnings(scoped: ScopedPrisma, row: ChangeRow): Promise<string[]> {
    if (!row.parentChangeId) return [];
    const parent = await scoped.contractChange.findUnique({ where: { id: row.parentChangeId }, include: { lines: true } });
    if (!parent) return [];
    const siblings = await scoped.contractChange.findMany({ where: { parentChangeId: parent.id, id: { not: row.id }, status: { in: [...PAYABLE_CHANGE_STATUSES] } }, include: { lines: true } });
    const all = [row, ...siblings];
    const keys = [...new Set(all.flatMap((c) => c.lines.map((l) => l.boqLineKey)).filter((v): v is string => Boolean(v)))];
    const boq = keys.length ? await scoped.boqLine.findMany({ where: { contractId: { in: [...new Set(all.map((c) => c.contractId))] }, lineKey: { in: keys } }, select: { lineKey: true, parentLineKey: true }, distinct: ['lineKey'] }) : [];
    const parentKeyOf = new Map(boq.map((b) => [b.lineKey, b.parentLineKey]));
    const given = new Map<string, bigint>();
    for (const change of all) {
      for (const line of change.lines) {
        const parentKey = line.boqLineKey ? parentKeyOf.get(line.boqLineKey) : null;
        if (parentKey) given.set(parentKey, (given.get(parentKey) ?? 0n) + scaled(line.approvedQuantity ?? line.quantity));
      }
    }
    const warnings: string[] = [];
    for (const [parentKey, quantity] of given) {
      const parentLines = parent.lines.filter((l) => l.boqLineKey === parentKey);
      const allowed = parentLines.reduce((sum, l) => sum + scaled(l.approvedQuantity ?? l.quantity), 0n);
      if (quantity > allowed) warnings.push(`Dòng "${parentLines[0]?.description ?? 'không có trong thay đổi cha'}": tổng khối lượng phát sinh cho thầu phụ ${formatQuantity(quantity)} vượt khối lượng phát sinh ${formatQuantity(allowed)} của dòng cha theo thay đổi ${parent.number}.`);
    }
    return warnings;
  }

  /** M14-2c: cấp đang chờ của phiên duyệt đang mở (để ghi nhật ký); null khi chưa có phiên (thay đổi trình trước khi nối bộ chung). */
  private async waitingLevel(changeId: string): Promise<{ cap: number; vaiTro: string } | null> {
    const active = await this.prisma.approvalRequest.findFirst({ where: { docType: 'THAY_DOI_HOP_DONG', docId: changeId, status: 'DANG_DUYET' }, select: { levels: true, currentLevel: true } });
    const level = active ? (active.levels as unknown as LevelSpec[]).find((l) => l.cap === active.currentLevel) : undefined;
    return level ? { cap: level.cap, vaiTro: level.vaiTro.join(', ') } : null;
  }

  /** Đổi trạng thái chỉ khi chưa bị người khác đổi trước (hai người bấm cùng lúc), kèm nhật ký. */
  private async transition(tx: Tx, me: UserContext, row: ChangeRow, action: string, data: Record<string, unknown> & { status: ChangeStatus }, extra: Record<string, unknown> = {}): Promise<void> {
    const changed = await tx.contractChange.updateMany({ where: { id: row.id, status: row.status }, data });
    if (changed.count !== 1) throw new ConflictException('Thay đổi vừa được người khác xử lý. Hãy tải lại.');
    await writeAudit(tx, { entityType: 'ContractChange', entityId: row.id, action, projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: data.status, ...extra } });
  }

  /** Dòng BOQ của phiên bản hợp đồng hiện hành, theo khóa dòng. */
  private async currentBoq(scoped: ScopedPrisma, contract: ContractRow) {
    const version = await effectiveVersionAt(scoped, contract.id, today());
    if (!version) throw new ConflictException('Hợp đồng chưa có phiên bản hiệu lực nên chưa lập được dòng phát sinh.');
    const lines = await scoped.boqLine.findMany({ where: { versionId: version.id }, include: { part: { select: { priceType: true } } } });
    return new Map(lines.map((l) => [l.lineKey, l]));
  }

  /** Kiểm tra và dựng dữ liệu lưu cho phần đầu, căn cứ, dòng. `existing` = bản đang sửa (null khi lập mới). */
  private async prepare(scoped: ScopedPrisma, me: UserContext, contract: ContractRow, kind: ChangeKind, input: z.infer<typeof HeaderInput>, existing: ChangeRow | null) {
    const problems: string[] = [];
    if (input.ngaySuViec > today()) problems.push('Ngày xảy ra sự việc không được sau hôm nay.');
    if (kind !== 'PHAT_SINH' && input.dong?.length) problems.push('Chỉ thay đổi loại phát sinh mới có dòng khối lượng.');
    if (kind !== 'GIA_HAN' && input.giaHan?.length) problems.push('Dòng gia hạn chỉ ghi cho thay đổi loại gia hạn.');
    if (kind !== 'DIEU_CHINH_GIA' && input.dieuChinhGia?.length) problems.push('Dòng điều chỉnh giá chỉ ghi cho thay đổi loại điều chỉnh giá.');
    let timeLines: { milestoneId: string; days: number }[] | undefined;
    if (kind === 'GIA_HAN' && input.giaHan) {
      const milestones = new Set((await scoped.contractMilestone.findMany({ where: { contractId: contract.id }, select: { id: true } })).map((m) => m.id));
      if (input.giaHan.some((g) => !milestones.has(g.mocId))) problems.push('Có mốc không thuộc hợp đồng này.');
      if (new Set(input.giaHan.map((g) => g.mocId)).size !== input.giaHan.length) problems.push('Mỗi mốc chỉ ghi một dòng gia hạn trong một thay đổi.');
      timeLines = input.giaHan.map((g) => ({ milestoneId: g.mocId, days: g.soNgay }));
    }
    const sources = [...new Map((input.canCu ?? []).map((s) => [`${s.loai}:${s.banGhiId}`, { kind: s.loai, sourceId: s.banGhiId }])).values()];
    for (const s of sources) if (!(await sourceLabel(scoped, contract.projectId, s.kind, s.sourceId))) problems.push('Có căn cứ không tìm thấy trong dự án.');

    let lines: Awaited<ReturnType<ChangesController['prepareLines']>> | undefined;
    if (kind === 'PHAT_SINH' && input.dong) {
      // Dòng có đơn giá của hợp đồng giao thầu: người không được xem đơn giá giao thầu không ghi được (docs/47 mục 5).
      if (contract.direction === 'GIAO_THAU' && input.dong.length && !can(me, 'XEM_DON_GIA_GIAO_THAU', contract.projectId)) throw new ForbiddenException('Bạn không được xem đơn giá giao thầu nên không ghi được dòng phát sinh của hợp đồng giao thầu.');
      lines = input.dong.length ? await this.prepareLines(scoped, contract, input.dong, problems) : [];
    }
    let priceLines: PriceLineData[] | undefined;
    if (kind === 'DIEU_CHINH_GIA' && input.dieuChinhGia) {
      if (contract.direction === 'GIAO_THAU' && input.dieuChinhGia.length && !can(me, 'XEM_DON_GIA_GIAO_THAU', contract.projectId)) throw new ForbiddenException('Bạn không được xem đơn giá giao thầu nên không ghi được dòng điều chỉnh giá của hợp đồng giao thầu.');
      priceLines = input.dieuChinhGia.length ? await this.preparePriceLines(scoped, contract, input.dieuChinhGia, problems, existing?.id ?? null) : [];
    }
    if (problems.length) throw new BadRequestException({ message: 'Thay đổi chưa hợp lệ.', chiTiet: [...new Set(problems)] });
    const proposedAmount = lines ? sumMoney(lines.map((l) => l.amount)) : priceLines ? priceLinesAmount(priceLines.map((l) => ({ mode: l.mode, amount: (l.amount as bigint | null | undefined) ?? null }))) : (existing?.proposedAmount ?? 0n);
    return {
      header: {
        title: input.tieuDe, description: input.moTa || null, origin: input.nguonGoc, eventDate: input.ngaySuViec, proposedAmount,
        // Số ngày đề nghị của thay đổi = tổng số ngày của các dòng gia hạn (docs/47 mục 4.2).
        proposedDays: kind === 'GIA_HAN' ? (timeLines ? timeLines.reduce((sum, l) => sum + l.days, 0) : (existing?.proposedDays ?? 0)) : 0,
        // PL-30 (docs/47 mục 4.6): hạn thông báo theo số ngày của HỢP ĐỒNG; hợp đồng chưa khai thì không tính hạn.
        noticeDueDate: noticeDueDate(input.ngaySuViec, contract.noticeDays),
      },
      sources,
      lines,
      timeLines,
      priceLines,
    };
  }

  /**
   * M11-4 (docs/47 mục 3): dựng dòng điều chỉnh giá. Cách đơn giá chụp đơn giá hợp đồng lúc lập để đối chiếu; khoảng ngày của một dòng BOQ
   * không được giao với đơn giá điều chỉnh của thay đổi KHÁC còn hiệu lực (chưa hủy, chưa bị từ chối) — mỗi ngày cuối kỳ chỉ có một
   * đơn giá điều chỉnh, để số chênh của kỳ thanh toán không nhập nhằng.
   */
  private async preparePriceLines(scoped: ScopedPrisma, contract: ContractRow, input: z.infer<typeof PriceLineInput>[], problems: string[], selfId: string | null): Promise<PriceLineData[]> {
    const boq = await this.currentBoq(scoped, contract);
    const parts = new Set((await scoped.contractPart.findMany({ where: { contractId: contract.id }, select: { id: true } })).map((p) => p.id));
    const rows = input.map((d, i) => {
      const unit = d.cach === 'DON_GIA';
      const existing = unit && d.dongBoqKey ? boq.get(d.dongBoqKey) : undefined;
      if (!unit && d.phanId && !parts.has(d.phanId)) problems.push(`Dòng ${i + 1}: phần hợp đồng không thuộc hợp đồng này.`);
      const description = (existing ? existing.description : d.dienGiai) ?? '';
      const draft: PriceLineDraft = { mode: d.cach, boqLineKey: existing ? existing.lineKey : null, description, fromDate: unit ? (d.tuNgay ?? null) : null, toDate: unit ? (d.denNgay ?? null) : null, unitPrice: unit ? (d.donGia ?? null) : null, amount: unit ? null : (d.soTien ?? null) };
      const data: PriceLineData = {
        contractId: contract.id, mode: d.cach, partId: existing ? existing.partId : (!unit && d.phanId ? d.phanId : null), boqLineKey: draft.boqLineKey, description, fromDate: draft.fromDate, toDate: draft.toDate,
        baseUnitPrice: existing ? existing.unitPrice : null, unitPrice: draft.unitPrice, amount: draft.amount, isSubcontract: contract.direction === 'GIAO_THAU', sortOrder: i,
      };
      return { draft, data };
    });
    problems.push(...validatePriceLines(rows.map((r) => r.draft), currentMap(boq)));
    const keys = [...new Set(rows.map((r) => r.draft.boqLineKey).filter((v): v is string => Boolean(v)))];
    const others = keys.length
      ? await scoped.contractChangePriceLine.findMany({ where: { contractId: contract.id, mode: 'DON_GIA', boqLineKey: { in: keys }, ...(selfId ? { changeId: { not: selfId } } : {}), change: { status: { notIn: ['HUY', 'KHONG_CHAP_THUAN'] } } }, include: { change: { select: { number: true } } } })
      : [];
    for (const { draft } of rows) {
      if (draft.mode !== 'DON_GIA' || !draft.fromDate || !draft.toDate || draft.fromDate > draft.toDate) continue;
      const clash = others.find((o) => o.boqLineKey === draft.boqLineKey && o.fromDate && o.toDate && dateRangesOverlap({ fromDate: o.fromDate, toDate: o.toDate }, { fromDate: draft.fromDate!, toDate: draft.toDate! }));
      if (clash) problems.push(`Dòng "${draft.description}": đã có đơn giá điều chỉnh với khoảng ngày giao nhau ở thay đổi ${clash.change.number}; hãy chọn khoảng ngày khác.`);
    }
    return rows.map((r) => r.data);
  }

  /** M11-4: ghi số chấp thuận của dòng điều chỉnh giá và sinh "cần điều chỉnh" cho các kỳ thanh toán đã chụp số trong khoảng áp dụng (PL-26, kiểm thử 7). */
  private async applyPriceDecision(tx: Tx, contract: ContractRow, row: ChangeRow, priceLines: { id: string; data: { approvedUnitPrice: bigint | null; approvedAmount: bigint | null } }[]): Promise<string[]> {
    if (!priceLines.length) return [];
    for (const line of priceLines) await tx.contractChangePriceLine.update({ where: { id: line.id }, data: line.data });
    const approved = new Map(priceLines.map((l) => [l.id, l.data.approvedUnitPrice]));
    return flagPriceAdjustmentPeriods(tx, row, row.priceLines.filter((l) => l.mode === 'DON_GIA').map((l) => ({ id: l.id, boqLineKey: l.boqLineKey, description: l.description, fromDate: l.fromDate, toDate: l.toDate, approvedUnitPrice: approved.get(l.id) ?? null })), roundingRuleOf(contract));
  }

  private priceDrafts(row: ChangeRow): PriceLineDraft[] {
    return row.priceLines.map((l) => ({ mode: l.mode, boqLineKey: l.boqLineKey, description: l.description, fromDate: l.fromDate, toDate: l.toDate, unitPrice: l.unitPrice, amount: l.amount }));
  }

  private async prepareLines(scoped: ScopedPrisma, contract: ContractRow, input: z.infer<typeof LineInput>[], problems: string[]) {
    const boq = await this.currentBoq(scoped, contract);
    const parts = new Map((await scoped.contractPart.findMany({ where: { contractId: contract.id } })).map((p) => [p.id, p]));
    const wbsIds = [...new Set(input.map((d) => d.hangMucId).filter((v): v is string => Boolean(v)))];
    const wbs = new Set(wbsIds.length ? (await scoped.wbsNode.findMany({ where: { projectId: contract.projectId, id: { in: wbsIds } }, select: { id: true } })).map((n) => n.id) : []);
    const rule = roundingRuleOf(contract);
    const rows = input.map((d, i) => {
      const existing = d.dongBoqKey ? boq.get(d.dongBoqKey) : undefined;
      const part = existing ? parts.get(existing.partId) : d.phanId ? parts.get(d.phanId) : undefined;
      if (d.dongBoqKey && !existing) problems.push(`Dòng ${i + 1}: không tìm thấy dòng BOQ trong phiên bản hợp đồng hiện hành.`);
      if (!d.dongBoqKey && !part) problems.push(`Dòng ${i + 1}: công việc mới phải chọn phần hợp đồng.`);
      if (!d.dongBoqKey && !d.noiDung) problems.push(`Dòng ${i + 1}: công việc mới phải có nội dung.`);
      if (!d.dongBoqKey && (d.donGia === null || d.donGia === undefined)) problems.push(`Dòng ${i + 1}: công việc mới phải ghi đơn giá đề nghị (phần mềm không tự chọn đơn giá).`);
      if (d.hangMucId && !wbs.has(d.hangMucId)) problems.push(`Dòng ${i + 1}: không tìm thấy hạng mục trong dự án.`);
      // Dòng có sẵn không ghi đơn giá: lấy đơn giá hợp đồng, căn cứ "đơn giá hợp đồng". Ghi đơn giá khác thì người lập phải tự ghi căn cứ.
      const unitPrice = d.donGia ?? existing?.unitPrice ?? 0n;
      const priceBasis = d.canCuDonGia ?? (existing && unitPrice === existing.unitPrice ? ('DON_GIA_HOP_DONG' as const) : null);
      return {
        draft: { boqLineKey: existing ? existing.lineKey : null, description: (existing ? existing.description : d.noiDung) ?? '', unit: existing ? existing.unit : (d.donVi || null), partPriceType: part?.priceType ?? '', quantity: d.khoiLuong, unitPrice, priceBasis },
        data: {
          contractId: contract.id, partId: part?.id ?? '', boqLineKey: existing ? existing.lineKey : null, code: existing ? existing.code : (d.ma || null), description: (existing ? existing.description : d.noiDung) ?? '',
          unit: existing ? existing.unit : (d.donVi || null), wbsNodeId: existing ? existing.wbsNodeId : (d.hangMucId ?? null), section: existing ? existing.section : (d.muc || null),
          quantity: formatQuantity(d.khoiLuong), unitPrice, priceBasis, priceBasisNote: d.ghiChuCanCu || null, amount: lineAmount(d.khoiLuong, unitPrice, rule), isSubcontract: contract.direction === 'GIAO_THAU', sortOrder: i,
        },
      };
    });
    if (!problems.length) problems.push(...validateVariationLines(rows.map((r) => r.draft), currentMap(boq), false));
    return rows.map((r) => r.data);
  }

  /** Số đề nghị chụp lại từ dòng (docs/47 mục 4.1), kèm kiểm tra đầy đủ khi trình và khi gửi. */
  private async snapshot(scoped: ScopedPrisma, contract: ContractRow, row: ChangeRow, forSubmit: boolean) {
    if (row.kind === 'GIA_HAN') {
      if (!row.timeLines.length) throw new BadRequestException('Thay đổi loại gia hạn phải có ít nhất một dòng gia hạn theo mốc hợp đồng.');
      return { proposedAmount: 0n, thresholdAmount: 0n, proposedDays: row.timeLines.reduce((sum, l) => sum + l.days, 0), lineAmounts: [] as { id: string; amount: bigint }[] };
    }
    if (row.kind === 'DIEU_CHINH_GIA') {
      if (!row.priceLines.length) throw new BadRequestException('Thay đổi loại điều chỉnh giá phải có ít nhất một dòng điều chỉnh giá.');
      const current = currentMap(await this.currentBoq(scoped, contract));
      const drafts = this.priceDrafts(row);
      const problems = validatePriceLines(drafts, current);
      if (problems.length) throw new BadRequestException({ message: 'Thay đổi chưa đủ điều kiện.', chiTiet: problems });
      // Giá trị đề nghị = tổng các dòng cách số tiền; hạn mức duyệt xét theo giá trị ƯỚC TÍNH (changes-calc.ts, priceChangeEstimate).
      return { proposedAmount: priceLinesAmount(drafts), thresholdAmount: priceChangeEstimate(drafts, current, roundingRuleOf(contract)), proposedDays: 0, lineAmounts: [] as { id: string; amount: bigint }[] };
    }
    if (!row.lines.length) throw new BadRequestException('Thay đổi loại phát sinh phải có ít nhất một dòng.');
    const boq = await this.currentBoq(scoped, contract);
    const drafts = row.lines.map((l) => ({ boqLineKey: l.boqLineKey, description: l.description, unit: l.unit, partPriceType: '', quantity: scaled(l.quantity), unitPrice: l.unitPrice, priceBasis: l.priceBasis }));
    const problems = validateVariationLines(drafts, currentMap(boq), forSubmit);
    if (problems.length) throw new BadRequestException({ message: 'Thay đổi chưa đủ điều kiện.', chiTiet: problems });
    const { amounts, total } = variationAmounts(drafts, roundingRuleOf(contract));
    return { proposedAmount: total, thresholdAmount: total, proposedDays: 0, lineAmounts: row.lines.map((l, i) => ({ id: l.id, amount: amounts[i] })) };
  }

  /** Dữ liệu ghi quyết định: số được chấp thuận từng dòng và tổng (PL-25: làm tròn theo dòng rồi cộng). */
  private async decisionData(scoped: ScopedPrisma, contract: ContractRow, row: ChangeRow, result: 'CHAP_THUAN' | 'CHAP_THUAN_MOT_PHAN' | 'KHONG_CHAP_THUAN', input: { dong?: z.infer<typeof ApprovedLines>; giaHan?: z.infer<typeof ApprovedTimeLines>; dieuChinhGia?: z.infer<typeof ApprovedPriceLines> }) {
    const noTime: { id: string; approvedDays: number }[] = [];
    const noPrice: { id: string; data: { approvedUnitPrice: bigint | null; approvedAmount: bigint | null } }[] = [];
    if (result === 'KHONG_CHAP_THUAN') return { header: { status: result, decisionResult: result, approvedAmount: 0n, approvedDays: 0 }, lines: [], timeLines: noTime, priceLines: noPrice };
    if (row.kind === 'DIEU_CHINH_GIA') {
      // PL-26 (docs/47 mục 4.5): chấp thuận lấy nguyên số đề nghị; chấp thuận một phần phải ghi số của TỪNG dòng.
      const given = new Map((input.dieuChinhGia ?? []).map((d) => [d.id, d]));
      const problems: string[] = [];
      if (result === 'CHAP_THUAN_MOT_PHAN') {
        if ([...given.keys()].some((lineId) => !row.priceLines.some((l) => l.id === lineId))) problems.push('Có dòng không thuộc thay đổi này.');
        const missing = row.priceLines.filter((l) => !given.has(l.id) || (l.mode === 'DON_GIA' ? given.get(l.id)!.donGia === undefined : given.get(l.id)!.soTien == null));
        if (missing.length) problems.push(`Chấp thuận một phần: phải ghi số được chấp thuận của từng dòng điều chỉnh giá (còn thiếu ${missing.length} dòng).`);
        if (row.priceLines.some((l) => l.mode === 'DON_GIA' && (given.get(l.id)?.donGia ?? 0n) < 0n)) problems.push('Đơn giá điều chỉnh được chấp thuận không được âm.');
      }
      if (problems.length) throw new BadRequestException({ message: 'Số được chấp thuận chưa hợp lệ.', chiTiet: problems });
      const priceLines = row.priceLines.map((l) => {
        const g = given.get(l.id);
        if (l.mode === 'DON_GIA') return { id: l.id, data: { approvedUnitPrice: result === 'CHAP_THUAN' ? l.unitPrice : (g?.donGia ?? null), approvedAmount: null } };
        return { id: l.id, data: { approvedUnitPrice: null, approvedAmount: result === 'CHAP_THUAN' ? l.amount : (g?.soTien ?? 0n) } };
      });
      return { header: { status: result, decisionResult: result, approvedAmount: sumMoney(priceLines.map((l) => l.data.approvedAmount ?? 0n)), approvedDays: 0 }, lines: [], timeLines: noTime, priceLines };
    }
    if (row.kind === 'GIA_HAN') {
      const given = new Map((input.giaHan ?? []).map((g) => [g.mocId, g.soNgay]));
      if (result === 'CHAP_THUAN_MOT_PHAN') {
        if ([...given.keys()].some((mocId) => !row.timeLines.some((l) => l.milestoneId === mocId))) throw new BadRequestException('Có mốc không thuộc thay đổi này.');
        if (row.timeLines.some((l) => !given.has(l.milestoneId))) throw new BadRequestException('Chấp thuận một phần: phải ghi số ngày được chấp thuận của từng mốc.');
      }
      const timeLines = row.timeLines.map((l) => ({ id: l.id, approvedDays: result === 'CHAP_THUAN' ? l.days : given.get(l.milestoneId)! }));
      return { header: { status: result, decisionResult: result, approvedAmount: 0n, approvedDays: timeLines.reduce((sum, l) => sum + l.approvedDays, 0) }, lines: [], timeLines, priceLines: noPrice };
    }
    const rule = roundingRuleOf(contract);
    if (result === 'CHAP_THUAN') {
      const lines = row.lines.map((l) => ({ id: l.id, data: { approvedQuantity: l.quantity.toFixed(4), approvedUnitPrice: l.unitPrice, approvedAmount: l.amount } }));
      return { header: { status: result, decisionResult: result, approvedAmount: sumMoney(row.lines.map((l) => l.amount)), approvedDays: 0 }, lines, timeLines: noTime, priceLines: noPrice };
    }
    const given = new Map((input.dong ?? []).map((d) => [d.id, d]));
    const problems: string[] = [];
    if ([...given.keys()].some((lineId) => !row.lines.some((l) => l.id === lineId))) problems.push('Có dòng không thuộc thay đổi này.');
    const missing = row.lines.filter((l) => !given.has(l.id));
    if (missing.length) problems.push(`Chấp thuận một phần: phải ghi số được chấp thuận của từng dòng (còn thiếu ${missing.length} dòng).`);
    if (!problems.length) {
      const boq = await this.currentBoq(scoped, contract);
      const drafts = row.lines.map((l) => ({ boqLineKey: l.boqLineKey, description: l.description, unit: l.unit, partPriceType: '', quantity: given.get(l.id)!.khoiLuong, unitPrice: given.get(l.id)!.donGia, priceBasis: l.priceBasis === 'DON_GIA_HOP_DONG' ? null : l.priceBasis }));
      // Số chấp thuận có thể bằng 0 ở một dòng (không chấp thuận dòng đó); các kiểm tra khác như khi lập.
      problems.push(...validateVariationLines(drafts.filter((d) => d.quantity !== 0n), currentMap(boq), false));
    }
    if (problems.length) throw new BadRequestException({ message: 'Số được chấp thuận chưa hợp lệ.', chiTiet: problems });
    const lines = row.lines.map((l) => {
      const d = given.get(l.id)!;
      return { id: l.id, data: { approvedQuantity: formatQuantity(d.khoiLuong), approvedUnitPrice: d.donGia, approvedAmount: lineAmount(d.khoiLuong, d.donGia, rule) } };
    });
    return { header: { status: result, decisionResult: result, approvedAmount: sumMoney(lines.map((l) => l.data.approvedAmount)), approvedDays: 0 }, lines, timeLines: noTime, priceLines: noPrice };
  }

  /** PL-25, PL-27 (docs/47 mục 4.9): kiểm tra với bộ quy tắc pháp lý — chỉ cảnh báo. */
  private async legalChecks(scoped: ScopedPrisma, contract: ContractRow, row: ChangeRow): Promise<RuleCheck[]> {
    const project = await scoped.project.findUnique({ where: { id: contract.projectId } });
    const parts = new Map((await scoped.contractPart.findMany({ where: { contractId: contract.id } })).map((p) => [p.id, p.priceType]));
    const rules = await this.rules.currentRules(Object.values(M11_RULE_CODES));
    return checkChangeRules(
      rules,
      { date: today(), fundingSource: contract.regimeFundingSource ?? project?.fundingSource ?? null, direction: contract.direction, workType: project?.workType ?? null },
      {
        kind: row.kind, lines: row.lines.map((l) => ({ boqLineKey: l.boqLineKey, partPriceType: parts.get(l.partId) ?? '', priceBasis: l.priceBasis })),
        // PL-26: dòng số tiền không gắn phần nào thì coi là thuộc phần theo đơn giá điều chỉnh NẾU hợp đồng có phần như vậy.
        priceLines: row.priceLines.map((l) => ({ partPriceType: l.partId ? (parts.get(l.partId) ?? '') : [...parts.values()].includes('DON_GIA_DIEU_CHINH') ? 'DON_GIA_DIEU_CHINH' : '' })),
        sourceCount: row.sources.length, notice: { dueDate: row.noticeDueDate, notifiedDate: row.notifiedDate, today: today() },
      },
    );
  }

  private async view(scoped: ScopedPrisma, me: UserContext, row: ChangeRow) {
    const contract = await getContractOr404(scoped, row.contractId);
    const see = canSeeContractPriceTotals(outputContextFor(me), contract);
    // M14-2c: các cấp và lịch sử duyệt đọc từ bộ luồng duyệt chung (mỗi lần trình một phiên duyệt).
    const requests = await this.prisma.approvalRequest.findMany({ where: { docType: 'THAY_DOI_HOP_DONG', docId: row.id }, include: { steps: { orderBy: { decidedAt: 'asc' } } }, orderBy: { round: 'asc' } });
    const steps = requests.flatMap((r) => r.steps.map((st) => ({ ...st, round: r.round, levels: r.levels as unknown as LevelSpec[] })));
    const names = await userNames(this.prisma, [row.createdById, row.submittedById, row.sentById, row.decidedById, row.cancelledById, ...steps.flatMap((a) => [a.userId, a.onBehalfOfId])]);
    const parts = new Map((await scoped.contractPart.findMany({ where: { contractId: contract.id } })).map((p) => [p.id, p]));
    const currentRequest = row.approvalRound > 0 ? requests.find((r) => r.round === row.approvalRound) : undefined;
    const roleOf = (levels: LevelSpec[], cap: number) => levels.find((l) => l.cap === cap)?.vaiTro.join(', ') ?? '';
    const checks = await scoped.legalCheckResult.findMany({ where: { entityType: 'ContractChange', entityId: row.id }, orderBy: { checkedAt: 'desc' }, take: 50 });
    const latest = checks.filter((c) => c.checkedAt.getTime() === checks[0]?.checkedAt.getTime() || checks[0].checkedAt.getTime() - c.checkedAt.getTime() < 5000);
    const attachments = await scoped.attachment.count({ where: { entityType: 'ContractChange', entityId: row.id } });
    const warnings = latest.filter((c) => c.outcome !== 'DAT').map((c) => `${c.message} [${c.ruleCode}]`);
    if (['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN'].includes(row.status) && contract.direction === 'NHAN_THAU' && attachments === 0) warnings.push('Chưa đính kèm tệp văn bản quyết định của bên giao thầu.');
    warnings.push(...(await this.subcontractWarnings(scoped, row)));
    // PL-30 (docs/47 mục 4.6): hợp đồng chưa khai thời hạn thông báo thì không tính hạn, chỉ nhắc khai; quá hạn chỉ cảnh báo, không chặn.
    if (contract.noticeDays === null && NOTICE_OPEN_STATUSES.includes(row.status)) warnings.push('Hợp đồng chưa khai thời hạn thông báo với bên giao thầu nên chưa tính được hạn thông báo.');
    if (overdueNotice(row)) warnings.push('Quá hạn thông báo với bên giao thầu mà chưa ghi đã thông báo.');
    const children = await scoped.contractChange.findMany({ where: { parentChangeId: row.id }, select: { id: true, number: true, contractId: true, status: true }, orderBy: { createdAt: 'asc' } });
    // M11-4: kỳ thanh toán đã chụp số trước khi đơn giá điều chỉnh của thay đổi này được chấp thuận — cần điều chỉnh ở kỳ sau.
    const pending = row.kind === 'DIEU_CHINH_GIA' ? await scoped.pendingAdjustment.findMany({ where: { changeId: row.id }, orderBy: { createdAt: 'asc' } }) : [];
    const version = row.contractVersionId ? await scoped.contractVersion.findUnique({ where: { id: row.contractVersionId }, select: { id: true, seq: true, number: true, status: true } }) : null;
    return {
      ...headerView(row, contract, see),
      nguoiLap: name(names, row.createdById), nguoiTrinh: name(names, row.submittedById), nguoiGui: name(names, row.sentById), nguoiGhiQuyetDinh: name(names, row.decidedById),
      capDuyet: currentRequest ? approvalLevelsView(currentRequest, names) : [],
      lichSuDuyet: steps.map((a) => ({ lanTrinh: a.round, cap: a.level, vaiTro: roleOf(a.levels, a.level), quyetDinh: a.decision, nguoi: name(names, a.userId), luc: a.decidedAt, yKien: a.comment, ...(a.onBehalfOfId ? { thayCho: name(names, a.onBehalfOfId) } : {}) })),
      canCu: await Promise.all(row.sources.map(async (s) => ({ loai: s.kind, banGhiId: s.sourceId, nhan: (await sourceLabel(scoped, row.projectId, s.kind, s.sourceId)) ?? '(không còn thấy bản ghi nguồn)' }))),
      // Dòng mang `unitPrice`, `isSubcontract`, `projectId`, `contractId` để lớp che trường dùng chung tự che đơn giá giao thầu.
      dong: row.lines.map((l) => ({
        id: l.id, projectId: l.projectId, contractId: l.contractId, isSubcontract: l.isSubcontract, phanId: l.partId, maPhan: parts.get(l.partId)?.code ?? null, loaiGia: parts.get(l.partId)?.priceType ?? null,
        dongBoqKey: l.boqLineKey, congViecMoi: !l.boqLineKey, ma: l.code, noiDung: l.description, donVi: l.unit, hangMucId: l.wbsNodeId, muc: l.section,
        khoiLuong: l.quantity.toFixed(4), unitPrice: l.unitPrice, canCuDonGia: l.priceBasis, ghiChuCanCu: l.priceBasisNote, amount: l.amount,
        khoiLuongChapThuan: l.approvedQuantity?.toFixed(4) ?? null, approvedUnitPrice: l.approvedUnitPrice, approvedAmount: l.approvedAmount, dongMoiKey: l.newLineKey,
      })),
      // Đơn giá, số tiền điều chỉnh của hợp đồng giao thầu: che với người không được xem đơn giá giao thầu (docs/47 mục 5).
      dieuChinhGia: row.priceLines.map((l) => ({
        id: l.id, cach: l.mode, phanId: l.partId, maPhan: l.partId ? (parts.get(l.partId)?.code ?? null) : null, loaiGia: l.partId ? (parts.get(l.partId)?.priceType ?? null) : null, dongBoqKey: l.boqLineKey, dienGiai: l.description,
        tuNgay: l.fromDate, denNgay: l.toDate, kyThanhToanId: l.paymentPeriodId,
        donGiaHopDong: see ? l.baseUnitPrice : null, donGia: see ? l.unitPrice : null, donGiaChapThuan: see ? l.approvedUnitPrice : null, soTien: see ? l.amount : null, soTienChapThuan: see ? l.approvedAmount : null,
        ...(see ? {} : { [HIDDEN_FLAG]: true }),
      })),
      canDieuChinhKyThanhToan: pending.map((p) => ({ id: p.id, kyBiAnhHuongId: p.periodId, lyDo: p.reason, soTien: see ? p.amount : null, daDuaVaoKyId: p.includedPeriodId })),
      giaHan: row.timeLines.map((l) => ({ id: l.id, mocId: l.milestoneId, maMoc: l.milestone.code, tenMoc: l.milestone.name, soNgay: l.days, soNgayChapThuan: l.approvedDays })),
      phuLuc: version ? { id: version.id, seq: version.seq, so: version.number, trangThai: version.status } : null,
      thayDoiThauPhu: children.map((c) => ({ id: c.id, so: c.number, hopDongId: c.contractId, trangThai: c.status })),
      soTepDinhKem: attachments,
      kiemTraPhapLy: latest.map((c) => ({ maQuyTac: c.ruleCode, phienBanQuyTac: c.ruleVersion, ketQua: c.outcome, noiDung: c.message, luc: c.checkedAt })),
      canhBao: warnings,
    };
  }
}

const name = (names: Map<string, string>, id: string | null) => (id ? (names.get(id) ?? null) : null);

/** M14-2c: thông tin thay đổi đưa cho bộ luồng duyệt chung. */
function changeDocInfo(row: { projectId: string; contractId: string; proposedAmount: bigint; proposedDays: number; createdById: string | null; number: string }, thresholdAmount: bigint, days: number): DocInfo {
  return { projectId: row.projectId, contractId: row.contractId, amount: thresholdAmount, days, creatorId: row.createdById, title: `Thay đổi ${row.number}` };
}

/** Thay đổi đang chờ duyệt mà chưa có phiên duyệt (không còn sau migration chép bước cũ, giữ để an toàn): dựng phiên với người trình gốc. */
function changeLegacy(row: ChangeRow) {
  return { info: changeDocInfo(row, row.proposedAmount, row.proposedDays), submittedById: row.submittedById, submittedAt: row.submittedAt };
}

type RequestWithSteps = { status: string; currentLevel: number | null; levels: unknown; steps: { level: number; decision: string; userId: string; decidedAt: Date; comment: string | null }[] };

/** Khung các cấp của lần trình hiện tại: cấp, vai trò, đã duyệt chưa, ai duyệt, lúc nào, ý kiến. */
function approvalLevelsView(r: RequestWithSteps, names: Map<string, string>) {
  return (r.levels as LevelSpec[]).map((l) => {
    const done = r.steps.filter((st) => st.level === l.cap && st.decision === 'DUYET').at(-1);
    // Cấp TAT_CA (bảng hạn mức do 368 lập): xong khi phiên đã qua cấp đó, không phải khi có một người duyệt.
    const passed = r.status === 'DA_DUYET' || (r.currentLevel !== null && l.cap < r.currentLevel);
    const daDuyet = l.cach === 'TAT_CA' ? passed : !!done;
    return { cap: l.cap, vaiTro: l.vaiTro.join(', '), daDuyet, nguoi: done ? name(names, done.userId) : null, luc: done?.decidedAt ?? null, yKien: done?.comment ?? null };
  });
}

function currentMap(boq: Map<string, { quantity: { toFixed(digits: number): string }; unitPrice: bigint }>): Map<string, CurrentBoqLine> {
  return new Map([...boq].map(([key, l]) => [key, { quantity: scaled(l.quantity), unitPrice: l.unitPrice }]));
}

/** Phần đầu của một thay đổi. Giá trị của thay đổi trên hợp đồng giao thầu bị che với người không được xem đơn giá giao thầu. */
function headerView(r: Omit<ChangeRow, 'lines' | 'priceLines' | 'sources' | 'approvals' | 'timeLines'>, contract: { number: string; direction: string; noticeDays: number | null } | null, seePrices: boolean) {
  return {
    id: r.id, projectId: r.projectId, hopDongId: r.contractId, soHopDong: contract?.number ?? null, chieuHopDong: contract?.direction ?? null, so: r.number, soThuTu: r.seq, loai: r.kind, tieuDe: r.title, moTa: r.description,
    nguonGoc: r.origin, ngaySuViec: r.eventDate, hanThongBao: r.noticeDueDate, ngayThongBao: r.notifiedDate, vanBanThongBao: r.noticeDocument, trangThai: r.status,
    quaHanThongBao: overdueNotice(r), hopDongChuaKhaiHanThongBao: contract ? contract.noticeDays === null : null,
    giaTriDeNghi: seePrices ? r.proposedAmount : null, soNgayDeNghi: r.proposedDays, giaTriChapThuan: seePrices ? r.approvedAmount : null, soNgayChapThuan: r.approvedDays,
    ...(seePrices ? {} : { [HIDDEN_FLAG]: true }),
    ngayQuyetDinh: r.decisionDate, soVanBanQuyetDinh: r.decisionDocument, ghiChuQuyetDinh: r.decisionNote, phuLucId: r.contractVersionId, thayDoiChaId: r.parentChangeId,
    nguoiLapId: r.createdById, lapLuc: r.createdAt, trinhLuc: r.submittedAt, guiLuc: r.sentAt, lyDoHuy: r.cancelReason, huyLuc: r.cancelledAt,
    // TC-PL-018: chỉ thay đổi đã chấp thuận mới được đưa vào kỳ thanh toán.
    duocThanhToan: (PAYABLE_CHANGE_STATUSES as readonly string[]).includes(r.status) && r.kind !== 'GIA_HAN',
  };
}

/** PL-30: quá hạn thông báo — có hạn, chưa ghi đã thông báo, hôm nay đã qua hạn, và thay đổi còn đang xử lý. Chỉ là nhãn cảnh báo. */
function overdueNotice(r: { noticeDueDate: Date | null; notifiedDate: Date | null; status: ChangeStatus }): boolean {
  return !!r.noticeDueDate && !r.notifiedDate && today() > r.noticeDueDate && NOTICE_OPEN_STATUSES.includes(r.status);
}

/** Nhãn của bản ghi nguồn (tra qua lớp lọc phạm vi, đúng dự án); null khi không thấy. Không chép nội dung nguồn vào thay đổi. */
async function sourceLabel(scoped: ScopedPrisma, projectId: string, kind: (typeof SOURCE_KINDS)[number], id: string): Promise<string | null> {
  switch (kind) {
    case 'RFI': {
      const r = await scoped.rfi.findFirst({ where: { id, projectId }, select: { number: true, subject: true } });
      return r ? `Phiếu hỏi đáp ${r.number}: ${r.subject}` : null;
    }
    case 'SU_VIEC_NHAT_KY': {
      const r = await scoped.siteDiaryIncident.findFirst({ where: { id, projectId }, select: { description: true } });
      return r ? `Sự việc nhật ký: ${r.description}` : null;
    }
    case 'LENH_DUNG': {
      const r = await scoped.stopWorkOrder.findFirst({ where: { id, projectId }, select: { reason: true } });
      return r ? `Lệnh dừng thi công: ${r.reason}` : null;
    }
    case 'BAN_VE': {
      const r = await scoped.drawingRevision.findFirst({ where: { id, projectId }, select: { label: true, drawing: { select: { number: true, title: true } } } });
      return r ? `Bản vẽ ${r.drawing.number} (${r.label}): ${r.drawing.title}` : null;
    }
    case 'DE_TRINH': {
      const r = await scoped.submittal.findFirst({ where: { id, projectId }, select: { number: true, title: true } });
      return r ? `Đề trình ${r.number}: ${r.title}` : null;
    }
    case 'TON_TAI': {
      const r = await scoped.siteIssue.findFirst({ where: { id, projectId }, select: { number: true, title: true } });
      return r ? `Tồn tại ${r.number}: ${r.title}` : null;
    }
  }
}

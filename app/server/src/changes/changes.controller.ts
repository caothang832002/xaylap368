// M11-1 (docs/47 mục 3, 4.1–4.3, 4.9, 5; PL-25, PL-27 — CHUA-DOI-CHIEU; TC-PL-018): thay đổi hợp đồng — hồ sơ thay đổi, căn cứ,
// dòng phát sinh, luồng trạng thái, duyệt nội bộ theo hạn mức cấu hình, ghi quyết định của bên giao thầu.
// - Luồng: NHAP → CHO_DUYET (trình) → DA_DUYET (đủ các cấp) → DA_GUI → CHAP_THUAN | CHAP_THUAN_MOT_PHAN | KHONG_CHAP_THUAN.
//   Hợp đồng GIAO THẦU (368 là bên giao): không có bước gửi; duyệt đủ cấp nội bộ là quyết định của 368.
//   DA_VAO_PHU_LUC do việc tạo phụ lục đặt (việc M11-2). HUY từ mọi trạng thái trước CHAP_THUAN, bắt buộc lý do.
// - Hạn mức duyệt, tiền tố số hiệu: cấu hình (AppSetting `thayDoi`), không viết cứng. Người lập, người trình không tự duyệt;
//   một người không duyệt hai cấp của cùng một thay đổi (IAM-02). Bước duyệt chỉ thêm, không sửa, không xóa.
// - Quy tắc pháp lý của M11 chỉ CẢNH BÁO (không bao giờ CHAN); kết quả lưu kèm mã và phiên bản quy tắc khi trình và khi gửi.
// - Chưa làm ở việc này: dòng điều chỉnh giá và nối kỳ thanh toán (M11-4), mốc hợp đồng, dòng gia hạn theo mốc, hạn thông báo
//   (M11-3), tạo phụ lục và đẩy xuống thầu phụ (M11-2). Loại GIA_HAN tạm ghi số ngày đề nghị ở đầu hồ sơ.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, HIDDEN_FLAG, outputContextFor } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { toAuditJson, writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import { historyOf, projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import type { RuleCheck } from '../legal/rules.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf, sumMoney } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  CHANGE_KINDS, CHANGE_SETTING_KEY, CHANGE_STATUSES, ChangeConfigInput, PAYABLE_CHANGE_STATUSES, M11_RULE_CODES, changeConfigOf, changeNumber, checkChangeRules, nextApprovalStep,
  requiredApprovalLevels, validateVariationLines, variationAmounts, type ApprovalStep, type ChangeConfig, type ChangeKind, type ChangeStatus, type CurrentBoqLine,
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
const HeaderInput = z.object({
  tieuDe: zText(300, 'Phải ghi tiêu đề.'),
  moTa: zOptionalText(4000),
  nguonGoc: z.enum(ORIGINS),
  ngaySuViec: zDate,
  /** Chỉ với loại GIA_HAN, cho đến khi có dòng gia hạn theo mốc (việc M11-3). */
  soNgayDeNghi: zDays.nullable().optional(),
  canCu: z.array(z.object({ loai: z.enum(SOURCE_KINDS), banGhiId: zUuid })).max(100).optional(),
  dong: z.array(LineInput).max(500).optional(),
});
const CreateInput = HeaderInput.extend({ loai: z.enum(CHANGE_KINDS) });
const ReasonInput = z.object({ lyDo: zText(1000, 'Phải ghi lý do.') });
const ApprovedLines = z.array(z.object({ id: zUuid, khoiLuong: zSignedQuantity, donGia: zMoney })).max(500);
const ApproveInput = z.object({ ghiChu: zOptionalText(1000), dong: ApprovedLines.optional(), soNgay: zDays.optional() });
const DecisionInput = z.object({
  ketQua: z.enum(['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN']),
  ngay: zDate,
  soVanBan: zText(200, 'Phải ghi số văn bản quyết định.'),
  ghiChu: zOptionalText(1000),
  dong: ApprovedLines.optional(),
  soNgay: zDays.optional(),
});
const NotifiedInput = z.object({ ngay: zDate, vanBan: zOptionalText(300) });

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type ContractRow = Awaited<ReturnType<typeof getContractOr404>>;
const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;

async function changeOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success
    ? await scoped.contractChange.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } }, sources: true, approvals: { orderBy: { at: 'asc' } } } })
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
    const contracts = new Map((await scoped.contract.findMany({ where: { projectId, id: { in: [...new Set(rows.map((r) => r.contractId))] } }, select: { id: true, number: true, direction: true, projectId: true } })).map((c) => [c.id, c]));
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
    if (input.loai === 'DIEU_CHINH_GIA') throw new BadRequestException('Thay đổi loại điều chỉnh giá chưa lập được ở bản này (dòng điều chỉnh giá: việc M11-4).');
    const prepared = await this.prepare(scoped, me, contract, input.loai, input, null);
    const config = await changeConfig(this.prisma);
    const created = await scoped.$transaction(async (tx) => {
      // Khóa dòng hợp đồng để hai người lập cùng lúc không trùng số thứ tự.
      await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contract.id}::uuid FOR UPDATE`;
      const seq = ((await tx.contractChange.aggregate({ where: { contractId: contract.id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.contractChange.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, seq, number: changeNumber(config, input.loai, seq), kind: input.loai, isSubcontract: contract.direction === 'GIAO_THAU', createdById: me.userId,
          ...prepared.header,
          sources: { create: prepared.sources.map((s) => ({ ...s, projectId: contract.projectId })) },
          lines: { create: (prepared.lines ?? []).map((l) => ({ ...l, projectId: contract.projectId })) },
        },
      });
      await writeAudit(tx, { entityType: 'ContractChange', entityId: row.id, action: 'LAP', projectId: contract.projectId, userId: me.userId, after: { ...row, soDong: prepared.lines?.length ?? 0, soCanCu: prepared.sources.length } });
      return row;
    });
    return this.view(scoped, me, await changeOr404(scoped, created.id));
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
      const changed = await tx.contractChange.updateMany({ where: { id, status: 'NHAP' }, data: prepared.header });
      if (changed.count !== 1) throw new ConflictException('Thay đổi vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, {
        entityType: 'ContractChange', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId,
        before: { tieuDe: row.title, giaTriDeNghi: row.proposedAmount, soNgayDeNghi: row.proposedDays, soDong: row.lines.length, soCanCu: row.sources.length },
        after: { tieuDe: prepared.header.title, giaTriDeNghi: prepared.header.proposedAmount, soNgayDeNghi: prepared.header.proposedDays, soDong: prepared.lines?.length ?? row.lines.length, soCanCu: input.canCu ? prepared.sources.length : row.sources.length },
      });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Luồng trạng thái

  /** Trình duyệt nội bộ: kiểm tra đầy đủ, chụp số đề nghị, chụp các cấp duyệt cần theo hạn mức cấu hình, lưu kết quả kiểm tra pháp lý. */
  @Post('thay-doi/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_LAP', row.projectId);
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ trình duyệt được thay đổi còn nháp.');
    const contract = await getContractOr404(scoped, row.contractId);
    const snapshot = await this.snapshot(scoped, contract, row, true);
    const plan = requiredApprovalLevels(await changeConfig(this.prisma), { proposedAmount: snapshot.proposedAmount, proposedDays: snapshot.proposedDays, contractValue: await this.contractValue(scoped, contract) });
    const checks = await this.legalChecks(scoped, contract, row);
    await scoped.$transaction(async (tx) => {
      for (const line of snapshot.lineAmounts) await tx.contractChangeLine.update({ where: { id: line.id }, data: { amount: line.amount } });
      await this.transition(tx, me, row, 'TRINH_DUYET', {
        status: 'CHO_DUYET', proposedAmount: snapshot.proposedAmount, proposedDays: snapshot.proposedDays, approvalPlan: toAuditJson(plan), approvalRound: row.approvalRound + 1, submittedById: me.userId, submittedAt: new Date(),
      }, { capDuyet: plan });
    });
    await this.rules.record(scoped, { projectId: row.projectId, entityType: 'ContractChange', entityId: row.id }, checks, me.userId);
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /**
   * Duyệt một cấp. Người duyệt phải giữ vai trò của cấp đó ở dự án (hoặc toàn công ty), không phải người lập hay người trình,
   * và chưa duyệt cấp khác của thay đổi này (IAM-02). Hợp đồng giao thầu: cấp cuối duyệt là quyết định của 368 — gửi kèm
   * `dong` (hoặc `soNgay`) khi chỉ chấp thuận một phần.
   */
  @Post('thay-doi/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_DUYET', row.projectId);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Thay đổi không ở trạng thái chờ duyệt.');
    const input = parseInput(ApproveInput, body ?? {});
    const { step, approved } = this.currentStep(row, me);
    requireDifferentApprover(row.createdById, me.userId);
    requireDifferentApprover(row.submittedById, me.userId);
    if (approved.some((a) => a.userId === me.userId)) throw new ForbiddenException('Một người không được duyệt hai cấp của cùng một thay đổi (IAM-02).');
    const plan = planOf(row);
    const last = !nextApprovalStep(plan, [...approved.map((a) => a.level), step.cap]);
    const contract = await getContractOr404(scoped, row.contractId);
    const own = contract.direction === 'GIAO_THAU';
    if ((input.dong || input.soNgay !== undefined) && !(last && own)) throw new BadRequestException('Số được chấp thuận chỉ ghi ở cấp duyệt cuối của thay đổi trên hợp đồng giao thầu.');
    const partial = input.dong !== undefined || input.soNgay !== undefined;
    const decision = last && own ? await this.decisionData(scoped, contract, row, partial ? 'CHAP_THUAN_MOT_PHAN' : 'CHAP_THUAN', input) : null;
    await scoped.$transaction(async (tx) => {
      await tx.contractChangeApproval.create({ data: { projectId: row.projectId, changeId: row.id, round: row.approvalRound, level: step.cap, requiredRole: step.vaiTro, decision: 'DUYET', userId: me.userId, note: input.ghiChu || null } });
      if (!last) return writeAudit(tx, { entityType: 'ContractChange', entityId: row.id, action: 'DUYET_CAP', projectId: row.projectId, userId: me.userId, after: { cap: step.cap, vaiTro: step.vaiTro, ghiChu: input.ghiChu || null } });
      if (!decision) return this.transition(tx, me, row, 'DUYET', { status: 'DA_DUYET' }, { cap: step.cap, ghiChu: input.ghiChu || null });
      for (const line of decision.lines) await tx.contractChangeLine.update({ where: { id: line.id }, data: line.data });
      return this.transition(tx, me, row, 'DUYET', { ...decision.header, decisionDate: today(), decisionNote: input.ghiChu || null, decidedById: me.userId }, { cap: step.cap, ghiChu: input.ghiChu || null });
    });
    return this.view(scoped, me, await changeOr404(scoped, id));
  }

  /** Trả lại về nháp, bắt buộc lý do. Người trả lại phải giữ vai trò của cấp đang chờ. */
  @Post('thay-doi/:id/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await changeOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_DUYET', row.projectId);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Thay đổi không ở trạng thái chờ duyệt.');
    const { lyDo } = parseInput(ReasonInput, body);
    const { step } = this.currentStep(row, me);
    await scoped.$transaction(async (tx) => {
      await tx.contractChangeApproval.create({ data: { projectId: row.projectId, changeId: row.id, round: row.approvalRound, level: step.cap, requiredRole: step.vaiTro, decision: 'TRA_LAI', userId: me.userId, note: lyDo } });
      await this.transition(tx, me, row, 'TRA_LAI', { status: 'NHAP' }, { cap: step.cap, ghiChu: lyDo });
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
      await this.transition(tx, me, row, 'GHI_KET_QUA', { ...decision.header, decisionDate: input.ngay, decisionDocument: input.soVanBan, decisionNote: input.ghiChu || null, decidedById: me.userId }, { soVanBan: input.soVanBan, ghiChu: input.ghiChu || null });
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
    await scoped.$transaction((tx) => this.transition(tx, me, row, 'HUY', { status: 'HUY', cancelReason: lyDo, cancelledById: me.userId, cancelledAt: new Date() }, { ghiChu: lyDo }));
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

  // ---------------------------------------------------------------- Hàm dùng chung

  /** Quyền lập, sửa nháp: THAY_DOI_LAP; hoặc THAY_DOI_LAP_NHAP với nháp của chính mình, loại phát sinh hoặc gia hạn. */
  private requireDraftRight(me: UserContext, projectId: string, kind: ChangeKind, creatorId: string | null): void {
    if (can(me, 'THAY_DOI_LAP', projectId)) return;
    if (can(me, 'THAY_DOI_LAP_NHAP', projectId) && DRAFT_ONLY_KINDS.includes(kind) && creatorId === me.userId) return;
    requirePermission(me, 'THAY_DOI_LAP', projectId);
  }

  /** Cấp đang chờ của lần trình hiện tại và các bước đã duyệt; người gọi phải giữ vai trò của cấp đó. */
  private currentStep(row: ChangeRow, me: UserContext) {
    const approved = row.approvals.filter((a) => a.round === row.approvalRound && a.decision === 'DUYET');
    const step = nextApprovalStep(planOf(row), approved.map((a) => a.level));
    if (!step) throw new ConflictException('Thay đổi đã đủ các cấp duyệt.');
    if (!me.roles.some((s) => s.role === step.vaiTro && (s.projectId === null || s.projectId === row.projectId))) throw new ForbiddenException(`Cấp duyệt ${step.cap} cần vai trò ${step.vaiTro}.`);
    return { step, approved };
  }

  /** Đổi trạng thái chỉ khi chưa bị người khác đổi trước (hai người bấm cùng lúc), kèm nhật ký. */
  private async transition(tx: Tx, me: UserContext, row: ChangeRow, action: string, data: Record<string, unknown> & { status: ChangeStatus }, extra: Record<string, unknown> = {}): Promise<void> {
    const changed = await tx.contractChange.updateMany({ where: { id: row.id, status: row.status }, data });
    if (changed.count !== 1) throw new ConflictException('Thay đổi vừa được người khác xử lý. Hãy tải lại.');
    await writeAudit(tx, { entityType: 'ContractChange', entityId: row.id, action, projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: data.status, ...extra } });
  }

  /** Giá hợp đồng hiện hành (phiên bản hiệu lực tại hôm nay; chưa có thì giá ban đầu) — nền của ngưỡng tỷ lệ (docs/47 mục 4.2). */
  private async contractValue(scoped: ScopedPrisma, contract: ContractRow): Promise<bigint> {
    return (await effectiveVersionAt(scoped, contract.id, today()))?.value ?? contract.value;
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
    if (kind !== 'GIA_HAN' && input.soNgayDeNghi) problems.push('Số ngày đề nghị chỉ ghi cho thay đổi loại gia hạn.');
    const sources = [...new Map((input.canCu ?? []).map((s) => [`${s.loai}:${s.banGhiId}`, { kind: s.loai, sourceId: s.banGhiId }])).values()];
    for (const s of sources) if (!(await sourceLabel(scoped, contract.projectId, s.kind, s.sourceId))) problems.push('Có căn cứ không tìm thấy trong dự án.');

    let lines: Awaited<ReturnType<ChangesController['prepareLines']>> | undefined;
    if (kind === 'PHAT_SINH' && input.dong) {
      // Dòng có đơn giá của hợp đồng giao thầu: người không được xem đơn giá giao thầu không ghi được (docs/47 mục 5).
      if (contract.direction === 'GIAO_THAU' && input.dong.length && !can(me, 'XEM_DON_GIA_GIAO_THAU', contract.projectId)) throw new ForbiddenException('Bạn không được xem đơn giá giao thầu nên không ghi được dòng phát sinh của hợp đồng giao thầu.');
      lines = input.dong.length ? await this.prepareLines(scoped, contract, input.dong, problems) : [];
    }
    if (problems.length) throw new BadRequestException({ message: 'Thay đổi chưa hợp lệ.', chiTiet: [...new Set(problems)] });
    const proposedAmount = lines ? sumMoney(lines.map((l) => l.amount)) : (existing?.proposedAmount ?? 0n);
    return {
      header: {
        title: input.tieuDe, description: input.moTa || null, origin: input.nguonGoc, eventDate: input.ngaySuViec, proposedAmount,
        proposedDays: kind === 'GIA_HAN' ? (input.soNgayDeNghi === undefined ? (existing?.proposedDays ?? 0) : (input.soNgayDeNghi ?? 0)) : 0,
      },
      sources,
      lines,
    };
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
      if (row.proposedDays === 0) throw new BadRequestException('Thay đổi loại gia hạn phải ghi số ngày đề nghị (khác 0).');
      return { proposedAmount: 0n, proposedDays: row.proposedDays, lineAmounts: [] as { id: string; amount: bigint }[] };
    }
    if (!row.lines.length) throw new BadRequestException('Thay đổi loại phát sinh phải có ít nhất một dòng.');
    const boq = await this.currentBoq(scoped, contract);
    const drafts = row.lines.map((l) => ({ boqLineKey: l.boqLineKey, description: l.description, unit: l.unit, partPriceType: '', quantity: scaled(l.quantity), unitPrice: l.unitPrice, priceBasis: l.priceBasis }));
    const problems = validateVariationLines(drafts, currentMap(boq), forSubmit);
    if (problems.length) throw new BadRequestException({ message: 'Thay đổi chưa đủ điều kiện.', chiTiet: problems });
    const { amounts, total } = variationAmounts(drafts, roundingRuleOf(contract));
    return { proposedAmount: total, proposedDays: 0, lineAmounts: row.lines.map((l, i) => ({ id: l.id, amount: amounts[i] })) };
  }

  /** Dữ liệu ghi quyết định: số được chấp thuận từng dòng và tổng (PL-25: làm tròn theo dòng rồi cộng). */
  private async decisionData(scoped: ScopedPrisma, contract: ContractRow, row: ChangeRow, result: 'CHAP_THUAN' | 'CHAP_THUAN_MOT_PHAN' | 'KHONG_CHAP_THUAN', input: { dong?: z.infer<typeof ApprovedLines>; soNgay?: number }) {
    if (result === 'KHONG_CHAP_THUAN') return { header: { status: result, approvedAmount: 0n, approvedDays: 0 }, lines: [] };
    if (row.kind === 'GIA_HAN') {
      if (result === 'CHAP_THUAN_MOT_PHAN' && input.soNgay === undefined) throw new BadRequestException('Chấp thuận một phần: phải ghi số ngày được chấp thuận.');
      return { header: { status: result, approvedAmount: 0n, approvedDays: result === 'CHAP_THUAN' ? row.proposedDays : input.soNgay! }, lines: [] };
    }
    const rule = roundingRuleOf(contract);
    if (result === 'CHAP_THUAN') {
      const lines = row.lines.map((l) => ({ id: l.id, data: { approvedQuantity: l.quantity.toFixed(4), approvedUnitPrice: l.unitPrice, approvedAmount: l.amount } }));
      return { header: { status: result, approvedAmount: sumMoney(row.lines.map((l) => l.amount)), approvedDays: 0 }, lines };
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
    return { header: { status: result, approvedAmount: sumMoney(lines.map((l) => l.data.approvedAmount)), approvedDays: 0 }, lines };
  }

  /** PL-25, PL-27 (docs/47 mục 4.9): kiểm tra với bộ quy tắc pháp lý — chỉ cảnh báo. */
  private async legalChecks(scoped: ScopedPrisma, contract: ContractRow, row: ChangeRow): Promise<RuleCheck[]> {
    const project = await scoped.project.findUnique({ where: { id: contract.projectId } });
    const parts = new Map((await scoped.contractPart.findMany({ where: { contractId: contract.id } })).map((p) => [p.id, p.priceType]));
    const rules = await this.rules.currentRules(Object.values(M11_RULE_CODES));
    return checkChangeRules(
      rules,
      { date: today(), fundingSource: contract.regimeFundingSource ?? project?.fundingSource ?? null, direction: contract.direction, workType: project?.workType ?? null },
      { kind: row.kind, lines: row.lines.map((l) => ({ boqLineKey: l.boqLineKey, partPriceType: parts.get(l.partId) ?? '', priceBasis: l.priceBasis })), sourceCount: row.sources.length },
    );
  }

  private async view(scoped: ScopedPrisma, me: UserContext, row: ChangeRow) {
    const contract = await getContractOr404(scoped, row.contractId);
    const see = canSeeContractPriceTotals(outputContextFor(me), contract);
    const names = await userNames(this.prisma, [row.createdById, row.submittedById, row.sentById, row.decidedById, row.cancelledById, ...row.approvals.map((a) => a.userId)]);
    const parts = new Map((await scoped.contractPart.findMany({ where: { contractId: contract.id } })).map((p) => [p.id, p]));
    const plan = planOf(row);
    const current = row.approvals.filter((a) => a.round === row.approvalRound);
    const checks = await scoped.legalCheckResult.findMany({ where: { entityType: 'ContractChange', entityId: row.id }, orderBy: { checkedAt: 'desc' }, take: 50 });
    const latest = checks.filter((c) => c.checkedAt.getTime() === checks[0]?.checkedAt.getTime() || checks[0].checkedAt.getTime() - c.checkedAt.getTime() < 5000);
    const attachments = await scoped.attachment.count({ where: { entityType: 'ContractChange', entityId: row.id } });
    const warnings = latest.filter((c) => c.outcome !== 'DAT').map((c) => `${c.message} [${c.ruleCode}]`);
    if (['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN', 'KHONG_CHAP_THUAN'].includes(row.status) && contract.direction === 'NHAN_THAU' && attachments === 0) warnings.push('Chưa đính kèm tệp văn bản quyết định của bên giao thầu.');
    return {
      ...headerView(row, contract, see),
      nguoiLap: name(names, row.createdById), nguoiTrinh: name(names, row.submittedById), nguoiGui: name(names, row.sentById), nguoiGhiQuyetDinh: name(names, row.decidedById),
      capDuyet: plan.map((step) => {
        const done = current.find((a) => a.level === step.cap && a.decision === 'DUYET');
        return { cap: step.cap, vaiTro: step.vaiTro, daDuyet: !!done, nguoi: done ? name(names, done.userId) : null, luc: done?.at ?? null, yKien: done?.note ?? null };
      }),
      lichSuDuyet: row.approvals.map((a) => ({ lanTrinh: a.round, cap: a.level, vaiTro: a.requiredRole, quyetDinh: a.decision, nguoi: name(names, a.userId), luc: a.at, yKien: a.note })),
      canCu: await Promise.all(row.sources.map(async (s) => ({ loai: s.kind, banGhiId: s.sourceId, nhan: (await sourceLabel(scoped, row.projectId, s.kind, s.sourceId)) ?? '(không còn thấy bản ghi nguồn)' }))),
      // Dòng mang `unitPrice`, `isSubcontract`, `projectId`, `contractId` để lớp che trường dùng chung tự che đơn giá giao thầu.
      dong: row.lines.map((l) => ({
        id: l.id, projectId: l.projectId, contractId: l.contractId, isSubcontract: l.isSubcontract, phanId: l.partId, maPhan: parts.get(l.partId)?.code ?? null, loaiGia: parts.get(l.partId)?.priceType ?? null,
        dongBoqKey: l.boqLineKey, congViecMoi: !l.boqLineKey, ma: l.code, noiDung: l.description, donVi: l.unit, hangMucId: l.wbsNodeId, muc: l.section,
        khoiLuong: l.quantity.toFixed(4), unitPrice: l.unitPrice, canCuDonGia: l.priceBasis, ghiChuCanCu: l.priceBasisNote, amount: l.amount,
        khoiLuongChapThuan: l.approvedQuantity?.toFixed(4) ?? null, approvedUnitPrice: l.approvedUnitPrice, approvedAmount: l.approvedAmount, dongMoiKey: l.newLineKey,
      })),
      soTepDinhKem: attachments,
      kiemTraPhapLy: latest.map((c) => ({ maQuyTac: c.ruleCode, phienBanQuyTac: c.ruleVersion, ketQua: c.outcome, noiDung: c.message, luc: c.checkedAt })),
      canhBao: warnings,
    };
  }
}

const name = (names: Map<string, string>, id: string | null) => (id ? (names.get(id) ?? null) : null);

function planOf(row: { approvalPlan: unknown }): ApprovalStep[] {
  return Array.isArray(row.approvalPlan) ? (row.approvalPlan as ApprovalStep[]) : [];
}

function currentMap(boq: Map<string, { quantity: { toFixed(digits: number): string }; unitPrice: bigint }>): Map<string, CurrentBoqLine> {
  return new Map([...boq].map(([key, l]) => [key, { quantity: scaled(l.quantity), unitPrice: l.unitPrice }]));
}

/** Phần đầu của một thay đổi. Giá trị của thay đổi trên hợp đồng giao thầu bị che với người không được xem đơn giá giao thầu. */
function headerView(r: Omit<ChangeRow, 'lines' | 'sources' | 'approvals'>, contract: { number: string; direction: string } | null, seePrices: boolean) {
  return {
    id: r.id, projectId: r.projectId, hopDongId: r.contractId, soHopDong: contract?.number ?? null, chieuHopDong: contract?.direction ?? null, so: r.number, soThuTu: r.seq, loai: r.kind, tieuDe: r.title, moTa: r.description,
    nguonGoc: r.origin, ngaySuViec: r.eventDate, hanThongBao: r.noticeDueDate, ngayThongBao: r.notifiedDate, vanBanThongBao: r.noticeDocument, trangThai: r.status,
    giaTriDeNghi: seePrices ? r.proposedAmount : null, soNgayDeNghi: r.proposedDays, giaTriChapThuan: seePrices ? r.approvedAmount : null, soNgayChapThuan: r.approvedDays,
    ...(seePrices ? {} : { [HIDDEN_FLAG]: true }),
    ngayQuyetDinh: r.decisionDate, soVanBanQuyetDinh: r.decisionDocument, ghiChuQuyetDinh: r.decisionNote, phuLucId: r.contractVersionId, thayDoiChaId: r.parentChangeId,
    nguoiLapId: r.createdById, lapLuc: r.createdAt, trinhLuc: r.submittedAt, guiLuc: r.sentAt, lyDoHuy: r.cancelReason, huyLuc: r.cancelledAt,
    // TC-PL-018: chỉ thay đổi đã chấp thuận mới được đưa vào kỳ thanh toán.
    duocThanhToan: (PAYABLE_CHANGE_STATUSES as readonly string[]).includes(r.status) && r.kind !== 'GIA_HAN',
  };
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

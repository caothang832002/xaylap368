// M3-2 (docs/42 mục 2, 3, 4; PL-15, PL-16 chưa đối chiếu bản gốc): luồng ký biên bản nghiệm thu — trình ký, ký theo vai trò
// bắt buộc (cấu hình theo dự án), trả lại, hủy, nghiệm thu lại, phiên bản mới của biên bản đã ký, sự kiện "đã nghiệm thu" cho M5.
// Mọi truy vấn đi qua lớp lọc phạm vi dự án dùng chung. Biên bản KHÔNG chứa đơn giá; giá trị chỉ nằm ở sự kiện cho M5
// và được che theo quyền xem đơn giá giao thầu.
import { BEN_GIAM_SAT, ExternalAllowed } from '../access/external-access.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { toAuditJson, writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { syncInvoiceObligations } from '../cashflow/cashflow-queries.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { effectiveVersionAt } from '../contracts/versioning.js';
import type { Prisma } from '../generated/prisma/client.js';
import { formatQuantity, roundingRuleOf } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { countsAsAccepted } from './acceptance-calc.js';
import { projectAcceptanceSetting, RECORD_DETAIL, recordChecks, recordOr404, recordView, scaled, type RecordWithDetail } from './acceptance-queries.js';
import {
  acceptanceEventValue,
  ACCEPTANCE_TYPES,
  DEFAULT_SIGN_ROLES_LEGAL_STATUS,
  INTERNAL_SIGN_ROLES,
  SIGN_ROLE_LABELS,
  SIGN_ROLE_OF_SYSTEM_ROLE,
  SIGN_ROLES,
  SIGNATURE_LEGAL_NOTE,
  signedSnapshotOf,
  snapshotHash,
  statusAfterSignatures,
  submitProblems,
  type SignRole,
} from './acceptance-signing.js';

const zSignRole = z.enum(SIGN_ROLES as [SignRole, ...SignRole[]]);
const zRoleList = z.array(zSignRole).min(1, 'Mỗi loại nghiệm thu cần ít nhất một vai trò ký bắt buộc.').max(SIGN_ROLES.length);
const SettingInput = z.object({
  vaiTroKy: z.object({ CONG_VIEC: zRoleList, GIAI_DOAN: zRoleList, HOAN_THANH: zRoleList, NOI_BO: zRoleList }).partial().optional(),
  noiBoDatTruoc: z.boolean().optional(),
  canCu: z.string().trim().nullable().optional(),
});
const SignInput = z.object({
  vaiTro: zSignRole.optional(),
  hinhThuc: z.enum(['DUYET_NOI_BO', 'KY_DIEN_TU', 'BAN_GIAY_QUET']),
  nguoiKy: z.string().trim().min(1).optional(),
  tepDinhKemId: zUuid.optional(),
  yKien: z.string().trim().nullable().optional(),
});
const ReturnInput = z.object({ vaiTro: zSignRole.optional(), yKien: z.string().trim().min(1, 'Cần ghi lý do trả lại biên bản.') });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do.') });
const ReacceptInput = z.object({ so: z.string().trim().min(1), ngay: zDate });

const SYSTEM_SIGN_ROLES = new Set<SignRole>(INTERNAL_SIGN_ROLES);

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

@Controller()
export class AcceptanceSigningController {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ Cấu hình theo dự án (PL-15: thành phần ký là cấu hình)

  @Get('du-an/:projectId/nghiem-thu/cau-hinh')
  async getSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    return this.settingView(scoped, projectId);
  }

  @Put('du-an/:projectId/nghiem-thu/cau-hinh')
  async putSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NGHIEM_THU_CAU_HINH_SUA', projectId);
    const input = parseInput(SettingInput, body);
    const before = await projectAcceptanceSetting(scoped, projectId);
    const roles = { ...before.requiredSignRoles, ...Object.fromEntries(Object.entries(input.vaiTroKy ?? {}).map(([type, list]) => [type, [...new Set(list)]])) };
    const data = {
      requiredSignRoles: roles as Prisma.InputJsonValue,
      internalFirst: input.noiBoDatTruoc ?? before.internalFirst,
      basis: input.canCu === undefined ? before.basis : input.canCu || null,
      updatedById: me.userId,
    };
    await scoped.$transaction(async (tx) => {
      const after = await tx.acceptanceSetting.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
      await writeAudit(tx, { entityType: 'AcceptanceSetting', entityId: after.id, action: 'CAU_HINH', projectId, userId: me.userId, before: { vaiTroKy: before.requiredSignRoles, noiBoDatTruoc: before.internalFirst }, after: { vaiTroKy: roles, noiBoDatTruoc: data.internalFirst } });
    });
    return this.settingView(scoped, projectId);
  }

  // ------------------------------------------------------------ Trình ký, ký, trả lại, hủy

  /** Người lập trình ký biên bản nháp: NHAP → CHO_KY, mở lần trình ký mới (chữ ký của lần trước không tính). */
  @Post('nghiem-thu/bien-ban/:id/trinh-ky')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const record = await recordOr404(scoped, id);
    requirePermission(me, 'NGHIEM_THU_LAP', record.projectId);
    if (record.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được trình ký biên bản nghiệm thu của mình.');
    if (record.status !== 'NHAP') throw new ConflictException('Chỉ trình ký được biên bản đang ở trạng thái nháp.');
    const problems = submitProblems({ conclusion: record.conclusion, defects: record.defects, type: record.type, lineCount: record.lines.length });
    if (problems.length) throw new BadRequestException({ message: 'Biên bản chưa đủ nội dung để trình ký.', chiTiet: problems });
    await this.assertInternalFirst(scoped, record);
    const after = await scoped.$transaction(async (tx) => {
      const updated = await tx.acceptanceRecord.update({ where: { id }, data: { status: 'CHO_KY', submittedAt: new Date(), round: { increment: 1 } }, include: RECORD_DETAIL });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'TRINH_KY', projectId: record.projectId, userId: me.userId, before: { status: record.status }, after: { status: updated.status, round: updated.round } });
      return updated;
    });
    return recordView(scoped, after);
  }

  /**
   * Ký biên bản đang CHO_KY (PL-15, TC-PL-012): mỗi vai trò ký một lần cho một lần trình ký; đủ vai trò bắt buộc mới sang
   * DA_KY, thiếu thì giữ CHO_KY. PL-16: chỉ ghi nhận hình thức ký và tệp, không khẳng định giá trị pháp lý.
   * - Ký với vai trò của chính mình (chỉ huy trưởng): duyệt nội bộ không cần tệp; ký điện tử, bản giấy quét cần tệp đính kèm.
   * - Ghi nhận chữ ký của bên ngoài (tư vấn giám sát, chủ đầu tư) khi họ chưa có tài khoản (việc M8-2): cần quyền riêng,
   *   bắt buộc có họ tên người ký và tệp đính kèm của biên bản; không dùng hình thức duyệt nội bộ.
   * Người lập không ký biên bản của mình, kể cả ghi nhận thay vai trò khác (docs/42 mục 4).
   */
  // M8-4: tư vấn giám sát, chủ đầu tư ký bằng tài khoản của mình — chỉ với tư cách của chính mình, bắt buộc kèm tệp đã ký.
  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('nghiem-thu/bien-ban/:id/ky')
  async sign(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const record = await recordOr404(scoped, id);
    const input = parseInput(SignInput, body);
    const { role, onBehalf } = this.signingRole(me, record, input.vaiTro);
    if (record.status !== 'CHO_KY') throw new ConflictException('Biên bản không ở trạng thái chờ ký.');
    // M8-4 (PL-16, chưa đối chiếu): tài khoản ngoài không "duyệt nội bộ"; phần mềm chỉ ghi nhận hình thức họ khai và lưu tệp đã ký.
    if (me.external && input.hinhThuc === 'DUYET_NOI_BO') throw new BadRequestException('Tài khoản ngoài ký bằng hình thức ký điện tử hoặc bản giấy quét, kèm tệp đã ký của biên bản.');
    if (onBehalf) {
      if (input.hinhThuc === 'DUYET_NOI_BO') throw new BadRequestException('Chữ ký của bên ngoài không ghi nhận bằng hình thức duyệt nội bộ; hãy chọn ký điện tử hoặc bản giấy quét kèm tệp.');
      if (!input.nguoiKy) throw new BadRequestException('Cần ghi họ tên người ký của bên ngoài.');
    }
    if (input.hinhThuc !== 'DUYET_NOI_BO' && !input.tepDinhKemId) throw new BadRequestException('Ký điện tử hoặc bản giấy quét cần tệp đính kèm của biên bản (PL-16).');
    if (input.tepDinhKemId) {
      const file = await scoped.attachment.findUnique({ where: { id: input.tepDinhKemId }, select: { entityType: true, entityId: true } });
      if (!file || file.entityType !== 'AcceptanceRecord' || file.entityId !== record.id) throw new BadRequestException('Tệp đính kèm phải là tệp của chính biên bản này.');
    }
    const current = record.signatures.filter((s) => s.round === record.round);
    if (current.some((s) => s.role === role && s.decision === 'KY')) throw new ConflictException(`Lần trình ký này đã có chữ ký của ${SIGN_ROLE_LABELS[role]}.`);
    const setting = await projectAcceptanceSetting(scoped, record.projectId);
    const status = statusAfterSignatures(setting.requiredSignRoles[record.type], [...current, { role, decision: 'KY' }]);
    // Giá trị cho M5 tính trước giao dịch (chỉ đọc); ghi trong cùng giao dịch với chữ ký cuối.
    const event = status === 'DA_KY' ? await this.eventDraft(scoped, record) : null;
    const after = await scoped.$transaction(async (tx) => {
      await tx.acceptanceSignature.create({
        data: {
          projectId: record.projectId, recordId: id, round: record.round, role, decision: 'KY', form: input.hinhThuc,
          signerName: onBehalf ? input.nguoiKy! : me.fullName, userId: me.userId, onBehalf, attachmentId: input.tepDinhKemId ?? null, comment: input.yKien || null,
        },
      });
      let updated = await tx.acceptanceRecord.findUniqueOrThrow({ where: { id }, include: RECORD_DETAIL });
      if (status === 'DA_KY') {
        const snapshot = signedSnapshotOf(updated);
        updated = await tx.acceptanceRecord.update({
          where: { id },
          data: { status: 'DA_KY', signedAt: new Date(), signedSnapshot: toAuditJson(snapshot), signedHash: snapshotHash(snapshot) },
          include: RECORD_DETAIL,
        });
        // Phiên bản mới đã ký thay cho bản trước: sự kiện của bản trước không còn hiệu lực với M5.
        const replaced = record.previousVersionId ? await tx.acceptanceEvent.findUnique({ where: { recordId: record.previousVersionId } }) : null;
        if (replaced && !replaced.supersededAt) await tx.acceptanceEvent.update({ where: { id: replaced.id }, data: { supersededAt: new Date() } });
        if (event) await tx.acceptanceEvent.create({ data: { ...event, replacesEventId: replaced?.id ?? null } });
        // M5-1, PL-10 (TC-PL-008): biên bản ký xong là sinh (hoặc cập nhật) nghĩa vụ lập hóa đơn ngay, không chờ thu tiền.
        const owner = await tx.contract.findUniqueOrThrow({ where: { id: record.contractId }, select: { id: true, projectId: true, direction: true, regimeFundingSource: true } });
        await syncInvoiceObligations(tx as unknown as ScopedPrisma, owner, me.userId, { tolerateRace: false });
      }
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'KY', projectId: record.projectId, userId: me.userId, before: { status: record.status }, after: { status, vaiTro: role, hinhThuc: input.hinhThuc, ghiNhanThay: onBehalf, yKien: input.yKien || null } });
      return updated;
    });
    return recordView(scoped, after);
  }

  /** Trả lại biên bản đang chờ ký để người lập sửa: CHO_KY → NHAP, có lý do. Lần trình ký sau phải ký lại từ đầu. */
  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('nghiem-thu/bien-ban/:id/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const record = await recordOr404(scoped, id);
    const input = parseInput(ReturnInput, body);
    const { role, onBehalf } = this.signingRole(me, record, input.vaiTro);
    if (record.status !== 'CHO_KY') throw new ConflictException('Biên bản không ở trạng thái chờ ký.');
    const after = await scoped.$transaction(async (tx) => {
      await tx.acceptanceSignature.create({ data: { projectId: record.projectId, recordId: id, round: record.round, role, decision: 'TRA_LAI', form: null, signerName: me.fullName, userId: me.userId, onBehalf, comment: input.yKien } });
      const updated = await tx.acceptanceRecord.update({ where: { id }, data: { status: 'NHAP' }, include: RECORD_DETAIL });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'TRA_LAI', projectId: record.projectId, userId: me.userId, before: { status: record.status }, after: { status: 'NHAP', vaiTro: role, yKien: input.yKien } });
      return updated;
    });
    return recordView(scoped, after);
  }

  /** Người lập hủy biên bản chưa ký xong (nháp, chờ ký): giữ lại bản ghi và lý do. Biên bản đã ký không hủy, chỉ lập phiên bản mới. */
  @Post('nghiem-thu/bien-ban/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const record = await recordOr404(scoped, id);
    requirePermission(me, 'NGHIEM_THU_LAP', record.projectId);
    if (record.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được hủy biên bản nghiệm thu của mình.');
    if (record.status !== 'NHAP' && record.status !== 'CHO_KY') throw new ConflictException('Chỉ hủy được biên bản nháp hoặc đang chờ ký. Biên bản đã ký thì lập phiên bản mới.');
    const input = parseInput(ReasonInput, body);
    const after = await scoped.$transaction(async (tx) => {
      const updated = await tx.acceptanceRecord.update({ where: { id }, data: { status: 'HUY', cancelledAt: new Date(), cancelReason: input.lyDo }, include: RECORD_DETAIL });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'HUY', projectId: record.projectId, userId: me.userId, before: { status: record.status }, after: { status: 'HUY', lyDo: input.lyDo } });
      return updated;
    });
    return recordView(scoped, after);
  }

  // ------------------------------------------------------------ Phiên bản mới của biên bản đã ký (PL-16, TC-PL-014)

  /**
   * Sửa biên bản ĐÃ KÝ: không sửa đè. Tạo phiên bản mới (nháp) chép nội dung bản đã ký, trỏ về bản trước, có lý do;
   * phải trình ký và ký lại. Bản đã ký giữ nguyên cùng chứng cứ (bản chụp, mã băm, chữ ký, tệp) và vẫn là bản có hiệu lực
   * cho đến khi phiên bản mới được ký.
   */
  @Post('nghiem-thu/bien-ban/:id/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const old = await recordOr404(scoped, id);
    requirePermission(me, 'NGHIEM_THU_LAP', old.projectId);
    if (old.status !== 'DA_KY') throw new ConflictException('Chỉ lập phiên bản mới cho biên bản đã ký. Biên bản nháp thì sửa trực tiếp.');
    const input = parseInput(ReasonInput, body);
    const open = await scoped.acceptanceRecord.findFirst({ where: { previousVersionId: id, status: { not: 'HUY' } }, select: { id: true, status: true } });
    if (open) throw new ConflictException({ message: open.status === 'DA_KY' ? 'Biên bản này đã có phiên bản mới được ký; hãy sửa từ phiên bản mới nhất.' : 'Biên bản này đang có một phiên bản mới làm dở.', bienBanDaCoId: open.id });
    const latest = await scoped.acceptanceRecord.aggregate({ where: { contractId: old.contractId, number: old.number }, _max: { version: true } });
    const created = await scoped.$transaction(async (tx) => {
      const record = await tx.acceptanceRecord.create({
        data: {
          ...this.copyOf(old), conclusion: old.conclusion, defects: old.defects, defectsDueDate: old.defectsDueDate, date: old.date, number: old.number,
          internalRecordId: old.internalRecordId, reacceptsId: old.reacceptsId,
          version: (latest._max.version ?? old.version) + 1, previousVersionId: old.id, revisionReason: input.lyDo, authorId: me.userId,
        },
        include: RECORD_DETAIL,
      });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: record.id, action: 'PHIEN_BAN_MOI', projectId: old.projectId, userId: me.userId, after: { phienBanTruocId: old.id, version: record.version, lyDo: input.lyDo } });
      return record;
    });
    return recordView(scoped, created);
  }

  /** Các phiên bản của một biên bản (cùng hợp đồng, cùng số), kèm bản nào đang có hiệu lực. */
  @Get('nghiem-thu/bien-ban/:id/phien-ban')
  async versions(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const record = await recordOr404(scoped, id);
    const rows = await scoped.acceptanceRecord.findMany({
      where: { contractId: record.contractId, number: record.number },
      select: { id: true, version: true, status: true, conclusion: true, date: true, signedAt: true, signedHash: true, previousVersionId: true, revisionReason: true, authorId: true, createdAt: true },
      orderBy: { version: 'asc' },
    });
    const current = [...rows].reverse().find((r) => r.status === 'DA_KY') ?? null;
    return rows.map((r) => ({ ...r, dangHieuLuc: r.id === current?.id }));
  }

  // ------------------------------------------------------------ Nghiệm thu lại (docs/42 mục 2, mục 6 bài 2)

  /** Lập biên bản nghiệm thu lại cho biên bản đã ký KHÔNG ĐẠT: biên bản mới (nháp) trỏ về biên bản không đạt, chép sẵn đối tượng và khối lượng. */
  @Post('nghiem-thu/bien-ban/:id/nghiem-thu-lai')
  async reaccept(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const failed = await recordOr404(scoped, id);
    requirePermission(me, 'NGHIEM_THU_LAP', failed.projectId);
    if (failed.status !== 'DA_KY' || failed.conclusion !== 'KHONG_DAT') throw new ConflictException('Chỉ nghiệm thu lại cho biên bản đã ký có kết luận không đạt.');
    const input = parseInput(ReacceptInput, body);
    if (input.ngay > todayVietnam()) throw new BadRequestException('Không lập biên bản nghiệm thu cho ngày chưa đến.');
    if (input.ngay < failed.date) throw new BadRequestException('Ngày nghiệm thu lại không được trước ngày của biên bản không đạt.');
    const open = await scoped.acceptanceRecord.findFirst({ where: { reacceptsId: id, status: { not: 'HUY' } }, select: { id: true } });
    if (open) throw new ConflictException({ message: 'Biên bản không đạt này đã có biên bản nghiệm thu lại.', bienBanDaCoId: open.id });
    const sameNumber = await scoped.acceptanceRecord.findFirst({ where: { contractId: failed.contractId, number: input.so }, select: { id: true } });
    if (sameNumber) throw new ConflictException({ message: `Hợp đồng này đã có biên bản nghiệm thu số "${input.so}".`, bienBanDaCoId: sameNumber.id });
    const created = await scoped.$transaction(async (tx) => {
      const record = await tx.acceptanceRecord.create({ data: { ...this.copyOf(failed), number: input.so, date: input.ngay, reacceptsId: failed.id, internalRecordId: failed.internalRecordId, authorId: me.userId }, include: RECORD_DETAIL });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: record.id, action: 'NGHIEM_THU_LAI', projectId: failed.projectId, userId: me.userId, after: { bienBanKhongDatId: failed.id, so: input.so } });
      return record;
    });
    return recordView(scoped, created);
  }

  // ------------------------------------------------------------ Sự kiện "đã nghiệm thu" cho M5 (docs/42 mục 3, mục 6 bài 6)

  /**
   * Sự kiện đã nghiệm thu của hợp đồng (M5 dùng để xác định nghĩa vụ lập hóa đơn, PL-10). Giá trị và đơn giá của hợp đồng
   * giao thầu bị che với người không có quyền xem đơn giá giao thầu.
   */
  @Get('hop-dong/:id/nghiem-thu/su-kien')
  async events(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const canSeeTotals = canSeeContractPriceTotals(outputContextFor(me), contract);
    const rows = await scoped.acceptanceEvent.findMany({ where: { contractId: contract.id }, orderBy: [{ acceptedDate: 'asc' }, { createdAt: 'asc' }] });
    return rows.map((e) => ({ ...e, amount: canSeeTotals ? e.amount : null, conHieuLuc: !e.supersededAt, ...(canSeeTotals ? {} : { daCheDonGia: true }) }));
  }

  // ------------------------------------------------------------ Hàm dùng chung

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async settingView(scoped: ScopedPrisma, projectId: string) {
    const setting = await projectAcceptanceSetting(scoped, projectId);
    return {
      vaiTroKy: setting.requiredSignRoles,
      noiBoDatTruoc: setting.internalFirst,
      canCu: setting.basis,
      laMacDinh: setting.isDefault,
      // PL-15: thành phần ký mặc định chưa đối chiếu văn bản gốc; cấu hình đã sửa là quyết định của dự án.
      trangThaiDoiChieu: DEFAULT_SIGN_ROLES_LEGAL_STATUS,
      loaiNghiemThu: ACCEPTANCE_TYPES,
      vaiTroCoThe: SIGN_ROLES.map((ma) => ({ ma, ten: SIGN_ROLE_LABELS[ma], coTaiKhoan: SYSTEM_SIGN_ROLES.has(ma) })),
      ghiChuPhapLy: SIGNATURE_LEGAL_NOTE,
    };
  }

  /**
   * Người gọi ký (hoặc trả lại) với vai trò nào. Không gửi `vaiTro` hoặc gửi đúng vai trò của mình: ký cho chính mình, cần
   * quyền NGHIEM_THU_KY. Gửi vai trò của bên ngoài: ghi nhận thay, cần quyền NGHIEM_THU_GHI_NHAN_KY_NGOAI và chỉ áp cho
   * vai trò chưa có tài khoản trong phần mềm. Người lập không ký biên bản của mình dưới bất kỳ vai trò nào.
   */
  private signingRole(me: UserContext, record: RecordWithDetail, requested: SignRole | undefined): { role: SignRole; onBehalf: boolean } {
    const own = me.roles
      .filter((r) => r.projectId === null || r.projectId === record.projectId)
      .map((r) => SIGN_ROLE_OF_SYSTEM_ROLE[r.role])
      .find((r): r is SignRole => Boolean(r));
    const role = requested ?? own;
    const onBehalf = role !== own;
    if (!can(me, 'NGHIEM_THU_KY', record.projectId) && !can(me, 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', record.projectId)) requirePermission(me, 'NGHIEM_THU_KY', record.projectId);
    if (record.authorId === me.userId) throw new ForbiddenException('Người lập không được tự ký biên bản nghiệm thu của mình, kể cả ký thay vai trò khác (IAM-02).');
    if (!role) throw new ForbiddenException('Vai trò của bạn không thuộc thành phần ký biên bản nghiệm thu. Nếu ghi nhận chữ ký của bên ngoài, hãy chỉ rõ vai trò.');
    if (onBehalf) {
      requirePermission(me, 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', record.projectId);
      if (SYSTEM_SIGN_ROLES.has(role)) throw new ForbiddenException(`Không ký thay ${SIGN_ROLE_LABELS[role]}: vai trò này có tài khoản trong phần mềm và phải tự ký.`);
    } else {
      requirePermission(me, 'NGHIEM_THU_KY', record.projectId);
    }
    return { role, onBehalf };
  }

  /**
   * docs/42 mục 3: khi dự án bật "nội bộ đạt trước", biên bản chính thức chỉ được trình ký (mời tư vấn, chủ đầu tư) khi có
   * biên bản nghiệm thu nội bộ của cùng hợp đồng đã ký, kết luận ĐẠT, chưa bị phiên bản mới thay thế. Mặc định tắt.
   */
  private async assertInternalFirst(scoped: ScopedPrisma, record: RecordWithDetail): Promise<void> {
    if (record.type === 'NOI_BO') return;
    const setting = await projectAcceptanceSetting(scoped, record.projectId);
    if (!setting.internalFirst) return;
    const message = 'Dự án yêu cầu nghiệm thu nội bộ đạt trước khi mời nghiệm thu chính thức: ';
    if (!record.internalRecordId) throw new ConflictException(`${message}biên bản chưa chỉ ra biên bản nghiệm thu nội bộ làm căn cứ.`);
    const internal = await scoped.acceptanceRecord.findUnique({ where: { id: record.internalRecordId }, select: { id: true, contractId: true, type: true, status: true, conclusion: true, number: true } });
    if (!internal || internal.contractId !== record.contractId || internal.type !== 'NOI_BO') throw new ConflictException(`${message}biên bản làm căn cứ không phải biên bản nội bộ của hợp đồng này.`);
    const superseded = await scoped.acceptanceRecord.findFirst({ where: { previousVersionId: internal.id, status: 'DA_KY' }, select: { id: true } });
    if (internal.status !== 'DA_KY' || internal.conclusion !== 'DAT' || superseded) throw new ConflictException(`${message}biên bản nội bộ số "${internal.number}" chưa được ký với kết luận đạt.`);
  }

  /** Phần nội dung chép sang biên bản mới (phiên bản mới, nghiệm thu lại): đối tượng, căn cứ, dòng khối lượng. Không chép chữ ký. */
  private copyOf(source: RecordWithDetail) {
    return {
      projectId: source.projectId, contractId: source.contractId, requestId: source.requestId, type: source.type, wbsNodeId: source.wbsNodeId, location: source.location,
      basisDrawings: source.basisDrawings, basisStandards: source.basisStandards, basisTests: source.basisTests, basisMaterialCerts: source.basisMaterialCerts, diaryIds: source.diaryIds,
      lines: { create: source.lines.map((l) => ({ projectId: source.projectId, boqLineKey: l.boqLineKey, quantity: l.quantity, note: l.note, sortOrder: l.sortOrder })) },
    };
  }

  /**
   * Dữ liệu sự kiện "đã nghiệm thu" cho M5: chỉ biên bản chính thức đã ký và đạt (đạt có điều kiện mặc định có tính).
   * Giá trị = khối lượng × đơn giá theo phiên bản hợp đồng hiệu lực TẠI NGÀY NGHIỆM THU, làm tròn theo từng dòng bằng quy
   * tắc làm tròn ghi trong hợp đồng (docs/40 mục 4.2).
   */
  private async eventDraft(scoped: ScopedPrisma, record: RecordWithDetail) {
    if (!countsAsAccepted({ status: 'DA_KY', conclusion: record.conclusion, type: record.type })) return null;
    const contract = await scoped.contract.findUnique({ where: { id: record.contractId }, select: { roundingMode: true, roundingUnit: true } });
    if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng của biên bản.');
    const version = await effectiveVersionAt(scoped, record.contractId, record.date);
    const boq = version ? await scoped.boqLine.findMany({ where: { versionId: version.id }, select: { lineKey: true, quantity: true, unitPrice: true, isSubcontract: true } }) : [];
    const value = acceptanceEventValue(
      record.lines.map((l) => ({ lineKey: l.boqLineKey, quantity: scaled(l.quantity) })),
      boq.map((b) => ({ lineKey: b.lineKey, quantity: scaled(b.quantity), unitPrice: b.unitPrice })),
      roundingRuleOf(contract),
    );
    const { checks } = await recordChecks(scoped, record);
    const pending = new Map(checks.map((c) => [c.lineKey, c.pendingVariation]));
    const subcontract = new Map(boq.map((b) => [b.lineKey, b.isSubcontract]));
    return {
      projectId: record.projectId,
      contractId: record.contractId,
      recordId: record.id,
      acceptedDate: record.date,
      contractVersionId: version?.id ?? null,
      amount: value.amount,
      pendingVariation: value.hasMissingLine || checks.some((c) => c.pendingVariation),
      // Mỗi dòng mang projectId và isSubcontract để lớp che trường áp đúng quy tắc đơn giá giao thầu khi trả ra.
      lines: value.lines.map((l) => ({
        projectId: record.projectId,
        isSubcontract: subcontract.get(l.lineKey) ?? true,
        lineKey: l.lineKey,
        quantity: formatQuantity(l.quantity),
        unitPrice: l.unitPrice === null ? null : l.unitPrice.toString(),
        amount: l.amount.toString(),
        choPhatSinh: pending.get(l.lineKey) ?? l.missingFromVersion,
      })) as Prisma.InputJsonValue,
    };
  }
}

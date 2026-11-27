// M7-1 (docs/46 mục M7; PL-19, GPT-DE-XUAT): bảo hành công trình — thời hạn, yêu cầu sửa chữa, xác nhận hoàn thành bảo hành.
// - TC-PL-013: hết thời hạn bảo hành KHÔNG tự coi là hoàn thành. Chưa có xác nhận hoàn thành bảo hành thì phần mềm không mặc nhiên
//   cho xác nhận hoàn trả tiền giữ lại hay giải tỏa bảo lãnh bảo hành (xem deadlines-queries.ts, advances và guarantees).
// - Người lập đợt bảo hành không tự ghi nhận xác nhận hoàn thành (IAM-02). Còn yêu cầu sửa chữa đang mở thì chưa xác nhận được.
// - Cũng ở đây: ghi nhận tồn tại của biên bản nghiệm thu "đạt có điều kiện" đã sửa xong (để trung tâm nhắc hạn thôi nhắc).
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { historyOf, projectOr404, ReasonInput, userNames, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { warrantyExpiredUnconfirmed, warrantyReleaseState } from './deadlines-calc.js';
import { warrantyReleaseCheck } from './deadlines-queries.js';

const WarrantyInput = z.object({
  hopDongId: zUuid,
  phamVi: zText(500, 'Phải ghi phạm vi bảo hành (công trình, hạng mục).'),
  batDau: zDate,
  ketThuc: zDate,
  ghiChu: zOptionalText(2000),
});
const ClaimInput = z.object({ noiDung: zText(2000, 'Phải ghi nội dung cần sửa chữa.'), viTri: zOptionalText(300), ngayYeuCau: zDate, hanSua: zDate });
const ClaimFixedInput = z.object({ ngaySuaXong: zDate, ghiChu: zOptionalText(2000) });
const CompleteInput = z.object({ vanBan: zText(500, 'Cần văn bản xác nhận hoàn thành bảo hành.'), ngay: zDate });
const DefectsFixedInput = z.object({ ghiChu: zText(2000, 'Phải ghi kết quả sửa tồn tại.') });

async function warrantyOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.warranty.findUnique({ where: { id }, include: { claims: { orderBy: { seq: 'asc' } } } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy đợt bảo hành.');
  return row;
}
type WarrantyRow = Awaited<ReturnType<typeof warrantyOr404>>;

function view(w: WarrantyRow, at: Date) {
  return {
    id: w.id, projectId: w.projectId, hopDongId: w.contractId, phamVi: w.scope, batDau: w.startDate, ketThuc: w.endDate, trangThai: w.status, ghiChu: w.note,
    soNgayConLai: daysBetween(at, w.endDate),
    hetHanChuaXacNhan: warrantyExpiredUnconfirmed(w, at),
    vanBanXacNhan: w.completionDocument, ngayXacNhan: w.completionDate, xacNhanLuc: w.completedAt, lyDoHuy: w.cancelReason, nguoiLapId: w.createdById,
    soYeuCauDangMo: w.claims.filter((c) => c.status === 'MO').length,
    yeuCauSuaChua: w.claims.map((c) => ({
      id: c.id, so: c.seq, noiDung: c.description, viTri: c.location, ngayYeuCau: c.reportedDate, hanSua: c.dueDate, trangThai: c.status,
      quaHan: c.status === 'MO' && daysBetween(at, c.dueDate) < 0, ngaySuaXong: c.fixedDate, ghiChuSua: c.fixNote, lyDoHuy: c.cancelReason,
    })),
  };
}

@Controller()
export class WarrantyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  @Get('du-an/:projectId/bao-hanh')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.warranty.findMany({ where: { projectId }, include: { claims: { orderBy: { seq: 'asc' } } }, orderBy: [{ endDate: 'asc' }, { createdAt: 'asc' }], take: 1000 });
    return rows.map((w) => view(w, at));
  }

  @Get('bao-hanh/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const row = await warrantyOr404(scoped, id);
    const names = await userNames(this.prisma, [row.createdById, row.completedById]);
    return {
      ...view(row, ngay ? parseInput(zDate, ngay) : today()),
      nguoiLap: row.createdById ? (names.get(row.createdById) ?? null) : null,
      nguoiXacNhan: row.completedById ? (names.get(row.completedById) ?? null) : null,
      lichSu: await historyOf(scoped, this.prisma, 'Warranty', id),
    };
  }

  /**
   * PL-19 (TC-PL-013): hợp đồng đã đủ điều kiện bảo hành để hoàn trả tiền giữ lại, giải tỏa bảo lãnh bảo hành chưa.
   * `duDieuKien` chỉ đúng khi mọi đợt bảo hành đã có xác nhận hoàn thành; hết hạn mà chưa xác nhận thì vẫn là chưa.
   */
  @Get('hop-dong/:id/bao-hanh/dieu-kien-hoan-tra')
  async releaseCondition(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await getContractOr404(scoped, id);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const state = warrantyReleaseState(await scoped.warranty.findMany({ where: { contractId: id } }), at);
    const check = await warrantyReleaseCheck(scoped, this.rules, id, at);
    return { ngay: at, ...state, duDieuKien: state.daXacNhanHet, kiemTraPhapLy: check ? [check] : [] };
  }

  @Post('du-an/:projectId/bao-hanh')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'BAO_HANH_SUA', projectId);
    const input = parseInput(WarrantyInput, body);
    await this.assertInput(scoped, projectId, input);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.warranty.create({ data: { projectId, contractId: input.hopDongId, scope: input.phamVi, startDate: input.batDau, endDate: input.ketThuc, note: input.ghiChu || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Warranty', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return view(await warrantyOr404(scoped, created.id), today());
  }

  /** Sửa hoặc gia hạn bảo hành khi chưa có xác nhận hoàn thành; mọi lần sửa vào lịch sử. */
  @Put('bao-hanh/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await warrantyOr404(scoped, id);
    requirePermission(me, 'BAO_HANH_SUA', before.projectId);
    if (before.status !== 'DANG_BAO_HANH') throw new ConflictException('Đợt bảo hành đã có xác nhận hoàn thành hoặc đã hủy, không sửa được.');
    const input = parseInput(WarrantyInput, body);
    if (input.hopDongId !== before.contractId) throw new BadRequestException('Không đổi được hợp đồng của đợt bảo hành; hãy hủy và lập lại.');
    await this.assertInput(scoped, before.projectId, input);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.warranty.update({ where: { id }, data: { scope: input.phamVi, startDate: input.batDau, endDate: input.ketThuc, note: input.ghiChu || null } });
      await writeAudit(tx, { entityType: 'Warranty', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before: { ...before, claims: undefined }, after: saved });
    });
    return view(await warrantyOr404(scoped, id), today());
  }

  @Post('bao-hanh/:id/yeu-cau-sua-chua')
  async addClaim(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const warranty = await warrantyOr404(scoped, id);
    requirePermission(me, 'BAO_HANH_SUA', warranty.projectId);
    if (warranty.status !== 'DANG_BAO_HANH') throw new ConflictException('Đợt bảo hành đã có xác nhận hoàn thành hoặc đã hủy, không thêm yêu cầu sửa chữa được.');
    const input = parseInput(ClaimInput, body);
    if (input.hanSua < input.ngayYeuCau) throw new BadRequestException('Hạn sửa phải từ ngày yêu cầu trở đi.');
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Warranty" WHERE id = ${id}::uuid FOR UPDATE`;
      const seq = ((await tx.warrantyClaim.aggregate({ where: { warrantyId: id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.warrantyClaim.create({ data: { projectId: warranty.projectId, warrantyId: id, seq, description: input.noiDung, location: input.viTri || null, reportedDate: input.ngayYeuCau, dueDate: input.hanSua, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Warranty', entityId: id, action: 'YEU_CAU_SUA_CHUA', projectId: warranty.projectId, userId: me.userId, after: { ...row, ghiChu: `Yêu cầu số ${seq}: ${input.noiDung}` } });
    });
    return view(await warrantyOr404(scoped, id), today());
  }

  @Post('yeu-cau-sua-chua/:claimId/da-sua')
  async claimFixed(@CurrentUser() me: UserContext, @Param('claimId') claimId: string, @Body() body: unknown) {
    const input = parseInput(ClaimFixedInput, body);
    return this.closeClaim(me, claimId, 'DA_SUA', { status: 'DA_SUA', fixedDate: input.ngaySuaXong, fixNote: input.ghiChu || null, fixedById: me.userId }, input.ghiChu ?? null, input.ngaySuaXong);
  }

  @Post('yeu-cau-sua-chua/:claimId/huy')
  async claimCancel(@CurrentUser() me: UserContext, @Param('claimId') claimId: string, @Body() body: unknown) {
    const { lyDo } = parseInput(ReasonInput, body);
    return this.closeClaim(me, claimId, 'HUY_YEU_CAU', { status: 'HUY', cancelReason: lyDo }, lyDo, null);
  }

  /**
   * Ghi nhận xác nhận hoàn thành bảo hành theo văn bản (PL-19). Điều kiện: đã đến ngày hết thời hạn bảo hành, không còn yêu cầu
   * sửa chữa đang mở, người ghi nhận không phải người lập đợt bảo hành.
   */
  @Post('bao-hanh/:id/xac-nhan-hoan-thanh')
  async complete(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await warrantyOr404(scoped, id);
    requirePermission(me, 'BAO_HANH_XAC_NHAN', before.projectId);
    if (before.status !== 'DANG_BAO_HANH') throw new ConflictException('Đợt bảo hành đã có xác nhận hoàn thành hoặc đã hủy.');
    requireDifferentApprover(before.createdById, me.userId);
    const input = parseInput(CompleteInput, body);
    if (input.ngay < before.endDate) throw new BadRequestException('Ngày xác nhận hoàn thành bảo hành không được trước ngày hết thời hạn bảo hành. Nếu thời hạn đã đổi, hãy sửa thời hạn trước.');
    if (daysBetween(input.ngay, today()) < 0) throw new BadRequestException('Ngày xác nhận không được sau hôm nay.');
    const open = before.claims.filter((c) => c.status === 'MO').length;
    if (open > 0) throw new ConflictException(`Còn ${open} yêu cầu sửa chữa bảo hành chưa sửa xong; chưa ghi nhận hoàn thành bảo hành được.`);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.warranty.updateMany({ where: { id, status: 'DANG_BAO_HANH' }, data: { status: 'DA_XAC_NHAN_HOAN_THANH', completionDocument: input.vanBan, completionDate: input.ngay, completedById: me.userId, completedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Đợt bảo hành vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'Warranty', entityId: id, action: 'XAC_NHAN_HOAN_THANH', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_XAC_NHAN_HOAN_THANH', vanBan: input.vanBan, ngay: input.ngay, ghiChu: input.vanBan } });
    });
    return view(await warrantyOr404(scoped, id), today());
  }

  /** Hủy đợt bảo hành lập nhầm (phải ghi lý do); bản ghi vẫn giữ. Đợt đã xác nhận hoàn thành không hủy được. */
  @Post('bao-hanh/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await warrantyOr404(scoped, id);
    requirePermission(me, 'BAO_HANH_SUA', before.projectId);
    if (before.status !== 'DANG_BAO_HANH') throw new ConflictException('Chỉ hủy được đợt bảo hành chưa có xác nhận hoàn thành.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.warranty.update({ where: { id }, data: { status: 'HUY', cancelReason: lyDo } });
      await writeAudit(tx, { entityType: 'Warranty', entityId: id, action: 'HUY', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HUY', ghiChu: lyDo } });
    });
    return view(await warrantyOr404(scoped, id), today());
  }

  /** Ghi nhận tồn tại của biên bản nghiệm thu "đạt có điều kiện" đã sửa xong: trung tâm nhắc hạn thôi nhắc. Biên bản không bị sửa. */
  @Post('nghiem-thu/bien-ban/:id/ton-tai-da-sua')
  async defectsFixed(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const record = zUuid.safeParse(id).success ? await scoped.acceptanceRecord.findUnique({ where: { id } }) : null;
    if (!record) throw new NotFoundException('Không tìm thấy biên bản nghiệm thu.');
    requirePermission(me, 'NGHIEM_THU_KY', record.projectId);
    if (record.status !== 'DA_KY' || record.conclusion !== 'DAT_CO_DIEU_KIEN') throw new ConflictException('Chỉ ghi nhận được với biên bản đã ký có kết luận "đạt có điều kiện".');
    if (record.defectsFixedAt) throw new ConflictException('Tồn tại của biên bản này đã được ghi nhận sửa xong.');
    const { ghiChu } = parseInput(DefectsFixedInput, body);
    const saved = await scoped.$transaction(async (tx) => {
      const row = await tx.acceptanceRecord.update({ where: { id }, data: { defectsFixedAt: new Date(), defectsFixedById: me.userId, defectsFixNote: ghiChu } });
      await writeAudit(tx, { entityType: 'AcceptanceRecord', entityId: id, action: 'TON_TAI_DA_SUA', projectId: record.projectId, userId: me.userId, after: { ghiChu } });
      return row;
    });
    return { id: saved.id, tonTaiDaSuaLuc: saved.defectsFixedAt, ghiChuSuaTonTai: saved.defectsFixNote };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async assertInput(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof WarrantyInput>): Promise<void> {
    if (input.ketThuc < input.batDau) throw new BadRequestException('Ngày hết thời hạn bảo hành phải từ ngày bắt đầu trở đi.');
    if (!(await scoped.contract.findFirst({ where: { id: input.hopDongId, projectId }, select: { id: true } }))) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
  }

  private async closeClaim(me: UserContext, claimId: string, action: string, data: Record<string, unknown>, note: string | null, fixedDate: Date | null) {
    const scoped = this.prisma.forUser(me);
    const claim = zUuid.safeParse(claimId).success ? await scoped.warrantyClaim.findUnique({ where: { id: claimId } }) : null;
    if (!claim) throw new NotFoundException('Không tìm thấy yêu cầu sửa chữa bảo hành.');
    requirePermission(me, 'BAO_HANH_SUA', claim.projectId);
    if (claim.status !== 'MO') throw new ConflictException('Yêu cầu sửa chữa này đã đóng.');
    if (fixedDate && fixedDate < claim.reportedDate) throw new BadRequestException('Ngày sửa xong không được trước ngày yêu cầu.');
    await scoped.$transaction(async (tx) => {
      const changed = await tx.warrantyClaim.updateMany({ where: { id: claimId, status: 'MO' }, data });
      if (changed.count !== 1) throw new ConflictException('Yêu cầu sửa chữa vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'Warranty', entityId: claim.warrantyId, action, projectId: claim.projectId, userId: me.userId, before: { yeuCau: claim.seq, trangThai: claim.status }, after: { yeuCau: claim.seq, trangThai: data.status, ghiChu: note ? `Yêu cầu số ${claim.seq}: ${note}` : `Yêu cầu số ${claim.seq}` } });
    });
    return view(await warrantyOr404(scoped, claim.warrantyId), today());
  }
}

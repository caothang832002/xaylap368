// M11-3 (docs/47 mục 3, 4.6, 4.7, 5; PL-27, PL-30 — CHUA-DOI-CHIEU): mốc hợp đồng và mục cấu hình thay đổi của từng hợp đồng.
// - Ngày hiện hành của mốc tại ngày X = ngày gốc + tổng số ngày CHẤP THUẬN của các thay đổi gia hạn (CHAP_THUAN, CHAP_THUAN_MOT_PHAN,
//   DA_VAO_PHU_LUC) có ngày quyết định ≤ X — truy được tại bất kỳ ngày nào. Gia hạn đã chấp thuận có hiệu lực về ngày ngay, không cần
//   chờ phụ lục. Số ngày chậm chỉ để hiện, không tính phạt (PL-32 ngoài phạm vi).
// - Hợp đồng có thời hạn thực hiện mà chưa có mốc: tạo sẵn mốc hoàn thành = ngày hiệu lực (chưa có thì ngày ký) + số ngày; sửa được.
// - Ngày thực tế đạt mốc ghi tay (mặc định, docs/47 mục 9 điểm 7 chờ 368 xác nhận), có người ghi.
// - Số ngày phải thông báo (PL-30) là điều khoản của TỪNG hợp đồng: không lấy từ quy định khi chưa đối chiếu.
import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { noticeDueDate } from './changes-calc.js';
import { ensureDefaultMilestone, milestoneRows } from './milestone-queries.js';

const KINDS = ['KHOI_CONG', 'TRUNG_GIAN', 'HOAN_THANH'] as const;
const MilestoneInput = z.object({
  ma: z.string().trim().min(1, 'Phải ghi mã mốc.').max(30),
  ten: z.string().trim().min(1, 'Phải ghi tên mốc.').max(300),
  loai: z.enum(KINDS),
  ngayGoc: zDate,
  thuTu: z.number().int().min(0).max(10_000).optional(),
});
const ActualInput = z.object({ ngay: zDate.nullable() });
const ContractSettingInput = z.object({
  /** Không gửi thì giữ nguyên. */
  soNgayThongBao: z.number().int().min(1).max(3650).nullable().optional(),
  /** M11-4 (docs/47 mục 3, 4.5): cho thanh toán phát sinh đã chấp thuận trước khi có phụ lục; null = theo mặc định của cấu hình `thayDoi`. */
  thanhToanTruocPhuLuc: z.boolean().nullable().optional(),
});

@Controller()
export class MilestonesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Mốc của hợp đồng; `ngay` = xem ngày hiện hành và số ngày chậm tại một ngày (mặc định hôm nay). */
  @Get('hop-dong/:contractId/moc')
  async list(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    // Hợp đồng được khai thời hạn sau khi lập: tạo sẵn mốc hoàn thành ở lần xem đầu (việc của hệ thống, không cần quyền riêng).
    await ensureDefaultMilestone(scoped, contract, null);
    return { ngay: at, soNgayThongBao: contract.noticeDays, thanhToanTruocPhuLuc: contract.payBeforeAmendment, moc: await milestoneRows(scoped, { contractId: contract.id }, at) };
  }

  /** M11-6: một mốc theo mã (trung tâm nhắc hạn bấm từ dòng nhắc loại MOC_HOP_DONG sang đúng thẻ Mốc của hợp đồng). Dự án khác: không tìm thấy. */
  @Get('moc/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.milestoneOr404(scoped, id);
    return (await milestoneRows(scoped, { contractId: row.contractId }, today())).find((m) => m.id === id);
  }

  @Post('hop-dong/:contractId/moc')
  async create(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'THAY_DOI_LAP', contract.projectId);
    const input = parseInput(MilestoneInput, body);
    if (await scoped.contractMilestone.findFirst({ where: { contractId: contract.id, code: input.ma }, select: { id: true } })) throw new ConflictException(`Mã mốc "${input.ma}" đã có trong hợp đồng.`);
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.contractMilestone.create({ data: { projectId: contract.projectId, contractId: contract.id, code: input.ma, name: input.ten, kind: input.loai, baseDate: input.ngayGoc, sortOrder: input.thuTu ?? 0, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'ContractMilestone', entityId: row.id, action: 'LAP', projectId: contract.projectId, userId: me.userId, after: row });
      return row;
    });
    return (await milestoneRows(scoped, { contractId: contract.id }, today())).find((m) => m.id === created.id);
  }

  @Put('moc/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.milestoneOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_LAP', before.projectId);
    const input = parseInput(MilestoneInput, body);
    if (await scoped.contractMilestone.findFirst({ where: { contractId: before.contractId, code: input.ma, id: { not: id } }, select: { id: true } })) throw new ConflictException(`Mã mốc "${input.ma}" đã có trong hợp đồng.`);
    await scoped.$transaction(async (tx) => {
      const after = await tx.contractMilestone.update({ where: { id }, data: { code: input.ma, name: input.ten, kind: input.loai, baseDate: input.ngayGoc, sortOrder: input.thuTu ?? before.sortOrder } });
      await writeAudit(tx, { entityType: 'ContractMilestone', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
    });
    return (await milestoneRows(scoped, { contractId: before.contractId }, today())).find((m) => m.id === id);
  }

  /** Ghi (hoặc bỏ) ngày thực tế đạt mốc. */
  @Post('moc/:id/thuc-te')
  async recordActual(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.milestoneOr404(scoped, id);
    requirePermission(me, 'THAY_DOI_GHI_KET_QUA', before.projectId);
    const { ngay } = parseInput(ActualInput, body);
    if (ngay && ngay > today()) throw new ConflictException('Ngày thực tế đạt mốc không được sau hôm nay.');
    await scoped.$transaction(async (tx) => {
      await tx.contractMilestone.update({ where: { id }, data: { actualDate: ngay, actualRecordedById: ngay ? me.userId : null, actualRecordedAt: ngay ? new Date() : null } });
      await writeAudit(tx, { entityType: 'ContractMilestone', entityId: id, action: 'GHI_THUC_TE', projectId: before.projectId, userId: me.userId, before: { ngayThucTe: before.actualDate }, after: { ngayThucTe: ngay } });
    });
    return (await milestoneRows(scoped, { contractId: before.contractId }, today())).find((m) => m.id === id);
  }

  /**
   * Mục cấu hình thay đổi của TỪNG hợp đồng (docs/47 mục 3): số ngày phải thông báo kể từ ngày xảy ra sự việc. Đổi số ngày thì hạn
   * thông báo của các thay đổi của hợp đồng được tính lại. M11-4: cờ "thanh toán phát sinh đã chấp thuận trước phụ lục" theo hợp đồng
   * (null = theo mặc định của cấu hình `thayDoi`, mặc định tắt).
   */
  @Put('hop-dong/:contractId/cau-hinh-thay-doi')
  async putContractSetting(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'THAY_DOI_CAU_HINH', contract.projectId);
    const input = parseInput(ContractSettingInput, body);
    const soNgayThongBao = input.soNgayThongBao === undefined ? contract.noticeDays : input.soNgayThongBao;
    const thanhToanTruocPhuLuc = input.thanhToanTruocPhuLuc === undefined ? contract.payBeforeAmendment : input.thanhToanTruocPhuLuc;
    await scoped.$transaction(async (tx) => {
      await tx.contract.update({ where: { id: contract.id }, data: { noticeDays: soNgayThongBao, payBeforeAmendment: thanhToanTruocPhuLuc } });
      if (soNgayThongBao !== contract.noticeDays) {
        for (const change of await tx.contractChange.findMany({ where: { contractId: contract.id }, select: { id: true, eventDate: true } })) {
          await tx.contractChange.update({ where: { id: change.id }, data: { noticeDueDate: noticeDueDate(change.eventDate, soNgayThongBao) } });
        }
      }
      await writeAudit(tx, { entityType: 'Contract', entityId: contract.id, action: 'SUA_CAU_HINH_THAY_DOI', projectId: contract.projectId, userId: me.userId, before: { soNgayThongBao: contract.noticeDays, thanhToanTruocPhuLuc: contract.payBeforeAmendment }, after: { soNgayThongBao, thanhToanTruocPhuLuc } });
    });
    return { hopDongId: contract.id, soNgayThongBao, thanhToanTruocPhuLuc };
  }

  private async milestoneOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success ? await scoped.contractMilestone.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy mốc hợp đồng.');
    return row;
  }
}

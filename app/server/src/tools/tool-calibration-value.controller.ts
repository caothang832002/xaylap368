// M31-11 (docs/64 mục 3.7, 4.7; kiểm thử số 13, 14; PL-55 mở rộng — CHUA-DOI-CHIEU):
// - Hiệu chuẩn, kiểm định thiết bị đo (ToolCalibration CHỈ THÊM): hạn tiếp theo mặc định = ngày + chu kỳ của loại (sửa được).
// - Giá trị ghi nhận và bảng phân bổ tham khảo — CHỈ GHI NHẬN: không sinh CostEntry M12, không vào hàng chờ kế toán M15
//   ("chưa hạch toán — nối kế toán sau"). Người không có CONG_CU_XEM_GIA nhận null ở mọi trường giá trị.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { ToolItem, ToolLotBalance, ToolType } from '../generated/prisma/client.js';
import { parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatToolQuantity } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import { crewIdsLedBy, hasFullToolView, loadCalibrationInfo, toolCalibrationView, toolItemView } from './tool-queries.js';
import { addMonthsDate, amortizationSchedule, lotValue } from './tool-value-calc.js';

export const NOT_ACCOUNTED_NOTE = 'Chưa hạch toán — nối kế toán sau. Phân bổ tham khảo chia đều theo tháng, làm tròn xuống đến đồng, phần dư dồn vào tháng cuối; đây không phải cách hạch toán.';

const CalibrationInput = z.object({
  ngay: zDate,
  ketQua: z.enum(['DAT', 'KHONG_DAT']),
  hanTiepTheo: zDate.nullable().optional(),
  donViThucHienId: zUuid.nullable().optional(),
  donViThucHien: z.string().trim().max(300).nullable().optional(),
  soGiayChungNhan: z.string().trim().max(100).nullable().optional(),
  tepId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

@Controller()
export class ToolCalibrationValueController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Hiệu chuẩn

  @Get('cong-cu/cai/:id/hieu-chuan')
  async listCalibrations(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const item = await this.visibleItemOr404(me, id);
    const rows = await this.prisma.toolCalibration.findMany({ where: { toolItemId: item.id }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] });
    return rows.map(toolCalibrationView);
  }

  @Post('cong-cu/cai/:id/hieu-chuan')
  async addCalibration(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy công cụ.');
    const item = await this.prisma.toolItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Không tìm thấy công cụ.');
    if (!can(me, 'CONG_CU_DANH_MUC', item.projectId)) {
      throw new ForbiddenException('Ghi hiệu chuẩn cần quyền CONG_CU_DANH_MUC.');
    }
    const type = await this.prisma.toolType.findUniqueOrThrow({ where: { id: item.toolTypeId } });
    if (!type.requiresCalibration) throw new ConflictException(`Loại công cụ "${type.code}" không thuộc diện cần hiệu chuẩn, kiểm định.`);
    if (item.condition === 'THANH_LY') throw new ConflictException(`Công cụ "${item.code}" đã thanh lý.`);
    const input = parseInput(CalibrationInput, body);
    if (input.donViThucHienId) {
      const partner = await this.prisma.partner.findUnique({ where: { id: input.donViThucHienId }, select: { id: true } });
      if (!partner) throw new NotFoundException('Không tìm thấy đơn vị thực hiện.');
    }
    const nextDue = input.hanTiepTheo ?? (type.calibrationCycleMonths ? addMonthsDate(input.ngay, type.calibrationCycleMonths) : null);
    if (!nextDue) throw new BadRequestException('Loại công cụ chưa có chu kỳ hiệu chuẩn; hãy ghi hạn tiếp theo.');
    if (nextDue.getTime() < input.ngay.getTime()) throw new BadRequestException('Hạn tiếp theo không được trước ngày hiệu chuẩn.');
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.toolCalibration.create({
        data: {
          projectId: item.projectId,
          toolItemId: item.id,
          date: input.ngay,
          performerPartnerId: input.donViThucHienId ?? null,
          performerName: input.donViThucHien ?? null,
          certificateNumber: input.soGiayChungNhan ?? null,
          result: input.ketQua,
          nextDueDate: nextDue,
          attachmentId: input.tepId ?? null,
          note: input.ghiChu ?? null,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'ToolCalibration', entityId: row.id, action: 'TAO', projectId: item.projectId, userId: me.userId, after: row });
      return row;
    });
    const cfg = await toolConfig(this.prisma);
    const cal = await loadCalibrationInfo(this.prisma, [item], new Map([[type.id, type]]), cfg.soNgayNhacHieuChuan);
    return { ...toolCalibrationView(created), cai: toolItemView(item, type, { showPrice: can(me, 'CONG_CU_XEM_GIA', item.projectId), calibration: cal.get(item.id) }) };
  }

  // ---------------------------------------------------------------- Giá trị và phân bổ tham khảo (chỉ ghi nhận)

  @Get('cong-cu/gia-tri')
  async values(@CurrentUser() me: UserContext, @Query('projectId') projectId?: string, @Query('khoId') warehouseId?: string) {
    if (!canAnywhere(me, 'CONG_CU_XEM_GIA') && !canAnywhere(me, 'CONG_CU_XEM')) {
      throw new ForbiddenException('Bạn không có quyền xem công cụ dụng cụ.');
    }
    const scoped = this.prisma.forUser(me);
    const where = {
      ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
      ...(warehouseId && zUuid.safeParse(warehouseId).success ? { warehouseId } : {}),
    };
    const [items, lots] = await Promise.all([
      scoped.toolItem.findMany({ where: { ...where, condition: { not: 'THANH_LY' } }, orderBy: { code: 'asc' }, take: 5000 }),
      scoped.toolLotBalance.findMany({ where: { ...where, OR: [{ quantity: { gt: 0 } }, { damagedQuantity: { gt: 0 } }] }, orderBy: { locationKey: 'asc' }, take: 5000 }),
    ]);
    const visible = (p: string | null) => can(me, 'CONG_CU_XEM_GIA', p) || (can(me, 'CONG_CU_XEM', p) && hasFullToolView(me, p));
    const vItems = items.filter((i) => visible(i.projectId));
    const vLots = lots.filter((l) => visible(l.projectId));
    const types = new Map(
      (await this.prisma.toolType.findMany({ where: { id: { in: [...new Set([...vItems, ...vLots].map((r) => r.toolTypeId))] } } })).map((t) => [t.id, t]),
    );
    let tong = 0n;
    let anyHidden = false;
    const cai = vItems.map((i) => {
      const show = can(me, 'CONG_CU_XEM_GIA', i.projectId);
      if (show && i.recordedValue !== null) tong += i.recordedValue;
      if (!show) anyHidden = true;
      return this.valueRow(i, types.get(i.toolTypeId), show);
    });
    const lo = vLots.map((l) => {
      const show = can(me, 'CONG_CU_XEM_GIA', l.projectId);
      const t = types.get(l.toolTypeId);
      const qty = (parseQuantity(l.quantity.toFixed(4)) ?? 0n) + (parseQuantity(l.damagedQuantity.toFixed(4)) ?? 0n);
      const value = show && t ? lotValue(t.unitValue, qty) : null;
      if (value !== null) tong += value;
      if (!show) anyHidden = true;
      return this.lotRow(l, t, value);
    });
    return {
      ghiChu: NOT_ACCOUNTED_NOTE,
      hachToan: 'CHUA_HACH_TOAN',
      // Có dòng bị che thì không trả tổng (tránh tổng thiếu hoặc lộ giá trị).
      tongGiaTri: anyHidden ? null : tong,
      cai,
      lo,
    };
  }

  @Get('cong-cu/cai/:id/phan-bo')
  async amortization(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const item = await this.visibleItemOr404(me, id, true);
    const type = await this.prisma.toolType.findUniqueOrThrow({ where: { id: item.toolTypeId } });
    const show = can(me, 'CONG_CU_XEM_GIA', item.projectId);
    const value = item.recordedValue ?? type.unitValue;
    const months = type.amortizationMonths;
    const start = item.putInUseDate ?? item.createdAt;
    return {
      caiId: item.id,
      maCai: item.code,
      ghiChu: NOT_ACCOUNTED_NOTE,
      hachToan: 'CHUA_HACH_TOAN',
      soThangPhanBo: months,
      giaTri: show ? value : null,
      bang: show && value !== null && months ? amortizationSchedule(value, months, start) : null,
    };
  }

  // ---------------------------------------------------------------- Helpers

  private valueRow(i: ToolItem, t: ToolType | undefined, show: boolean) {
    return {
      caiId: i.id,
      maCai: i.code,
      loaiId: i.toolTypeId,
      ...(t ? { maLoai: t.code, tenLoai: t.name, nhom: t.group, soThangPhanBo: t.amortizationMonths } : {}),
      projectId: i.projectId,
      viTri: i.locationKind,
      tinhTrang: i.condition,
      giaTriGhiNhan: show ? i.recordedValue : null,
    };
  }

  private lotRow(l: ToolLotBalance, t: ToolType | undefined, value: bigint | null) {
    return {
      loaiId: l.toolTypeId,
      ...(t ? { maLoai: t.code, tenLoai: t.name, nhom: t.group, donVi: t.unit } : {}),
      khoaViTri: l.locationKey,
      projectId: l.projectId,
      soLuong: formatToolQuantity(l.quantity),
      soLuongHongChoXuLy: formatToolQuantity(l.damagedQuantity),
      giaTri: value,
    };
  }

  /** Cái người gọi được xem: người đang giữ, người xem đầy đủ ở dự án, tổ trưởng của tổ giữ đồ, hoặc (nếu cho phép) người có CONG_CU_XEM_GIA. */
  private async visibleItemOr404(me: UserContext, id: string, allowPriceViewer = false): Promise<ToolItem> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy công cụ.');
    const raw = await this.prisma.toolItem.findUnique({ where: { id } });
    if (!raw) throw new NotFoundException('Không tìm thấy công cụ.');
    if (raw.holderUserId === me.userId) return raw;
    if (allowPriceViewer && can(me, 'CONG_CU_XEM_GIA', raw.projectId)) return raw;
    const visible = await this.prisma.forUser(me).toolItem.findUnique({ where: { id } });
    if (!visible || !can(me, 'CONG_CU_XEM', visible.projectId)) throw new NotFoundException('Không tìm thấy công cụ.');
    if (!hasFullToolView(me, visible.projectId)) {
      const led = await crewIdsLedBy(this.prisma, me.userId);
      if (!visible.holderCrewId || !led.includes(visible.holderCrewId)) throw new NotFoundException('Không tìm thấy công cụ.');
    }
    return visible;
  }
}

// M8-6 (docs/46 mục M8, ghi chú M8-2 và M8-4): phần việc mở thêm cho tài khoản ngoài, bật theo TỪNG DỰ ÁN, mặc định TẮT.
// - Cấu hình: GET/PUT du-an/:projectId/tai-khoan-ngoai/pham-vi (người quản lý người dùng); mỗi lần đổi ghi vết và ghi nhật ký
//   truy cập (thay đổi quyền).
// - Cổng của thầu phụ (chỉ tài khoản thầu phụ, chỉ hợp đồng giao thầu của chính đối tác mình): kỳ thanh toán đã duyệt trở đi,
//   vật tư cấp hộ. Đây là bản xem RÚT GỌN, chỉ đọc số đã lưu của kỳ: không trả ghi chú nội bộ, lý do trả lại, người lập, người
//   duyệt, hồ sơ kỳ, đối chiếu với hợp đồng nhận thầu.
// - Đơn giá, thành tiền, số tổng: chỉ hiện khi dự án bật cờ "thầu phụ thấy đơn giá của chính hợp đồng mình" — che theo TỪNG HỢP
//   ĐỒNG (src/access/redaction.ts), không theo dự án. Tắt cờ: thầu phụ vẫn thấy khối lượng, không thấy tiền.
// Phạm vi mặc định do phiên tự động đặt, chờ 368 chốt (docs/46 mục "Ghi chú triển khai M8-6").
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Put } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { EXTERNAL_FEATURES, EXTERNAL_ROLE_LABELS, ExternalAllowed, externalFeatureOn, featureFlagsOf, hasExternalRole, SUB_VISIBLE_PAYMENT_STATUSES, type ExternalFeature } from '../access/external-access.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { suppliedVouchers } from '../payments/supplied-deductions.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';

const SettingInput = z.object({
  thauPhuXemKyThanhToan: z.boolean(),
  thauPhuXemVatTuCapHo: z.boolean(),
  thauPhuXemTonTai: z.boolean(),
  thauPhuXemDonGia: z.boolean(),
  tuVanGiamSatXemHopDong: z.boolean(),
});

const sumText = (values: (string | undefined)[]) => values.reduce((a, v) => a + BigInt(v ?? '0'), 0n);

@Controller()
export class ExternalPortalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ------------------------------------------------------------ Cấu hình theo dự án

  @Get('du-an/:projectId/tai-khoan-ngoai/pham-vi')
  async getSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    await this.projectOr404(projectId);
    return this.settingView(await this.prisma.externalAccessSetting.findUnique({ where: { projectId } }));
  }

  /** Bật, tắt từng phần việc mở thêm cho tài khoản ngoài của dự án. Có hiệu lực ngay ở lần gọi kế tiếp của tài khoản ngoài. */
  @Put('du-an/:projectId/tai-khoan-ngoai/pham-vi')
  async putSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    await this.projectOr404(projectId);
    const input = parseInput(SettingInput, body);
    const data = { ...Object.fromEntries(EXTERNAL_FEATURES.map((f) => [f.cot, input[f.ma]])), updatedById: me.userId };
    const { before, after } = await this.prisma.$transaction(async (tx) => {
      const before = await tx.externalAccessSetting.findUnique({ where: { projectId } });
      const after = before ? await tx.externalAccessSetting.update({ where: { projectId }, data }) : await tx.externalAccessSetting.create({ data: { ...data, projectId } });
      await writeAudit(tx, { entityType: 'ExternalAccessSetting', entityId: after.id, action: before ? 'SUA' : 'TAO', projectId, userId: me.userId, before: featureFlagsOf(before), after: featureFlagsOf(after) });
      return { before, after };
    });
    // Mở thêm hay đóng bớt phần việc của tài khoản ngoài là thay đổi quyền: vào nhật ký truy cập (M8-2).
    await this.accessLog.record({ kind: 'DOI_QUYEN', userId: me.userId, username: me.username, projectId, detail: { thaoTac: 'SUA_PHAM_VI_TAI_KHOAN_NGOAI', truoc: featureFlagsOf(before), sau: featureFlagsOf(after) } });
    return this.settingView(after);
  }

  private settingView(row: Parameters<typeof featureFlagsOf>[0]) {
    const flags = featureFlagsOf(row);
    return { ...flags, danhMuc: EXTERNAL_FEATURES.map((f) => ({ ma: f.ma, ten: f.ten, vaiTro: f.vaiTro, tenVaiTro: EXTERNAL_ROLE_LABELS[f.vaiTro], dangBat: flags[f.ma] })) };
  }

  private async projectOr404(projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }

  // ------------------------------------------------------------ Cổng của thầu phụ

  /** Hợp đồng phải là hợp đồng giao thầu của chính thầu phụ (lớp lọc dòng) và dự án phải bật đúng cờ. */
  private async ownContract(scoped: ScopedPrisma, me: UserContext, contractId: string, feature: ExternalFeature) {
    if (!me.external) throw new ForbiddenException('Đường dẫn này dành cho tài khoản thầu phụ. Người trong công ty xem ở màn hình hợp đồng.');
    const contract = await getContractOr404(scoped, contractId);
    if (!hasExternalRole(me, contract.projectId, 'THAU_PHU') || contract.direction !== 'GIAO_THAU') throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (!externalFeatureOn(me, contract.projectId, feature)) throw new ForbiddenException('Dự án chưa mở phần này cho tài khoản thầu phụ.');
    return contract;
  }

  /** Các kỳ thanh toán đã duyệt trở đi của hợp đồng mình. Giá trị chỉ hiện khi dự án bật cờ thấy đơn giá. */
  @ExternalAllowed('THAU_PHU')
  @Get('hop-dong/:id/thau-phu/thanh-toan')
  async periods(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.ownContract(scoped, me, id, 'thauPhuXemKyThanhToan');
    const canSee = canSeeContractPriceTotals(outputContextFor(me), contract);
    const rows = await scoped.paymentPeriod.findMany({ where: { contractId: contract.id }, orderBy: { periodNo: 'asc' }, include: { lines: { select: { amount: true } } } });
    return rows.map((p) => ({
      id: p.id, contractId: p.contractId, ky: p.periodNo, tuNgay: p.fromDate, denNgay: p.toDate, trangThai: p.status, soDong: p.lines.length,
      giaTriKyNay: canSee ? p.lines.reduce((a, l) => a + l.amount, 0n) : null,
      giaTriDeNghi: canSee ? p.proposedAmount : null,
      giaTriDuocChapNhan: canSee ? p.acceptedAmount : null,
      ...(canSee ? {} : { daCheDonGia: true }),
    }));
  }

  /** Một kỳ thanh toán của hợp đồng mình: dòng khối lượng, khấu trừ, số tổng đã chụp lúc trình duyệt. */
  @ExternalAllowed('THAU_PHU')
  @Get('thau-phu/thanh-toan/:id')
  async period(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!me.external) throw new ForbiddenException('Đường dẫn này dành cho tài khoản thầu phụ. Người trong công ty xem ở màn hình kỳ thanh toán.');
    const scoped = this.prisma.forUser(me);
    // Lớp lọc dòng: chỉ kỳ đã duyệt trở đi, của hợp đồng mình, ở dự án đã bật cờ. Không khớp thì coi như không có.
    const period = zUuid.safeParse(id).success
      ? await scoped.paymentPeriod.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } }, deductions: { orderBy: { sortOrder: 'asc' } } } })
      : null;
    if (!period) throw new NotFoundException('Không tìm thấy kỳ thanh toán.');
    const contract = await this.ownContract(scoped, me, period.contractId, 'thauPhuXemKyThanhToan');
    const canSee = canSeeContractPriceTotals(outputContextFor(me), contract);
    // Tên dòng lấy từ BOQ của phiên bản hợp đồng áp dụng cho kỳ. Hợp đồng đã kiểm là của chính thầu phụ; chỉ lấy mã, nội dung,
    // đơn vị (không lấy tiền) nên đọc thẳng, không phụ thuộc phiên bản đó còn là bản hiện hành hay không.
    const boq = period.contractVersionId
      ? await this.prisma.boqLine.findMany({ where: { contractId: contract.id, versionId: period.contractVersionId, lineKey: { in: period.lines.map((l) => l.boqLineKey) } }, select: { lineKey: true, code: true, description: true, unit: true } })
      : [];
    const boqOf = new Map(boq.map((b) => [b.lineKey, b]));
    const snapshot = (period.summarySnapshot ?? null) as { thue?: string; thuHoi?: { soTien?: string }[]; giuLai?: string; giaTriKy?: string; khauTruKhac?: string; deNghi?: string } | null;
    return {
      id: period.id, contractId: period.contractId, ky: period.periodNo, tuNgay: period.fromDate, denNgay: period.toDate, trangThai: period.status,
      dong: period.lines.map((l) => {
        const b = boqOf.get(l.boqLineKey);
        return {
          dongBoqKey: l.boqLineKey, maHieu: b?.code ?? null, noiDung: b?.description ?? null, donVi: b?.unit ?? null,
          cachTinh: l.basis, khoiLuongKyNay: l.basis === 'KHOI_LUONG' ? l.quantity : null, tyLeLuyKe: l.percentBp,
          // Ba trường dưới để lớp che đơn giá nhận ra dòng giao thầu và mở đúng hợp đồng của chính thầu phụ (src/access/redaction.ts).
          projectId: l.projectId, contractId: l.contractId, isSubcontract: l.isSubcontract,
          unitPrice: l.unitPrice, amount: l.amount,
        };
      }),
      khauTru: period.deductions.map((d) => ({ loai: d.category, dienGiai: d.description, tuPhieuKho: Boolean(d.stockVoucherId || d.deliveryTicketId), soTien: canSee ? d.amount : null })),
      tongHop: canSee && snapshot
        ? { giaTriKy: snapshot.giaTriKy ?? null, thue: snapshot.thue ?? null, thuHoiTamUng: sumText((snapshot.thuHoi ?? []).map((r) => r.soTien)), giuLai: snapshot.giuLai ?? null, khauTruKhac: snapshot.khauTruKhac ?? null, deNghi: snapshot.deNghi ?? null, duocChapNhan: period.acceptedAmount }
        : null,
      ...(canSee ? {} : { daCheDonGia: true }),
    };
  }

  /**
   * Vật tư 368 cấp hộ cho hợp đồng mình: từng phiếu xuất đã ghi sổ, vật tư, số lượng; kỳ thanh toán đã khấu trừ (nếu kỳ đó thầu
   * phụ thấy được). Giá trị cấp hộ (số bị khấu trừ) chỉ hiện khi dự án bật cờ thấy đơn giá. Không trả đơn giá kho, tên kho.
   */
  @ExternalAllowed('THAU_PHU')
  @Get('hop-dong/:id/thau-phu/cap-ho')
  async supplied(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.ownContract(scoped, me, id, 'thauPhuXemVatTuCapHo');
    const canSee = canSeeContractPriceTotals(outputContextFor(me), contract);
    // Sổ kho đóng với tài khoản ngoài ở lớp lọc dòng. Ở đây hợp đồng đã kiểm là của chính thầu phụ và cờ đang bật, nên đọc thẳng
    // đúng các phiếu cấp hộ của hợp đồng đó và chỉ trả phần thầu phụ được biết.
    const system = this.prisma as unknown as ScopedPrisma;
    const vouchers = await suppliedVouchers(system, contract.id);
    const voucherIds = vouchers.map((v) => v.id);
    const lines = voucherIds.length ? await this.prisma.stockVoucherLine.findMany({ where: { voucherId: { in: voucherIds } }, select: { voucherId: true, materialId: true, quantity: true }, orderBy: { sortOrder: 'asc' } }) : [];
    const materials = lines.length ? await this.prisma.material.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.materialId))] } }, select: { id: true, code: true, name: true, unit: true } }) : [];
    const materialOf = new Map(materials.map((m) => [m.id, m]));
    // Kỳ khấu trừ: qua lớp lọc dòng, nên chỉ thấy kỳ đã duyệt trở đi và chỉ khi dự án bật cờ xem kỳ thanh toán.
    const deductions = voucherIds.length ? await scoped.paymentDeduction.findMany({ where: { stockVoucherId: { in: voucherIds } }, include: { period: { select: { id: true, periodNo: true, status: true } } } }) : [];
    const deductionOf = new Map(deductions.map((d) => [d.stockVoucherId!, d]));
    const rows = vouchers.map((v) => {
      const d = deductionOf.get(v.id);
      return {
        soPhieu: v.number, ngay: v.date,
        vatTu: lines.filter((l) => l.voucherId === v.id).map((l) => ({ ma: materialOf.get(l.materialId)?.code ?? null, ten: materialOf.get(l.materialId)?.name ?? null, donVi: materialOf.get(l.materialId)?.unit ?? null, soLuong: l.quantity })),
        coHoanLai: v.returned > 0n,
        giaTriCapHo: canSee ? v.net : null,
        kyKhauTru: d ? { id: d.period.id, ky: d.period.periodNo, trangThai: d.period.status, soTien: canSee ? d.amount : null } : null,
      };
    });
    return {
      contractId: contract.id, phieu: rows,
      tong: canSee ? { giaTriCapHo: vouchers.reduce((a, v) => a + v.net, 0n), daKhauTru: deductions.reduce((a, d) => a + d.amount, 0n) } : null,
      trangThaiKyThayDuoc: [...SUB_VISIBLE_PAYMENT_STATUSES],
      ...(canSee ? {} : { daCheDonGia: true }),
    };
  }
}

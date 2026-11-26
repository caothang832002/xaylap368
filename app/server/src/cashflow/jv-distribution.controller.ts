// M5-2 (docs/44 mục 2, 3, 4; CON-04): thu hộ, chi hộ trong liên danh — tiền bên giao thầu trả về đầu mối được phân bổ cho các
// thành viên theo phần việc của kỳ; phần lẻ do làm tròn dồn vào thành viên đứng đầu nên tổng phân bổ LUÔN bằng số thu.
// - Kế toán lập phân bổ (máy tính sẵn, hoặc nhập tay từng thành viên với tổng đúng bằng số thu); kế toán trưởng duyệt hoặc từ
//   chối; người lập không tự duyệt (IAM-02). Mỗi lần thu chỉ có một phân bổ đang chờ duyệt hoặc đã duyệt.
// - Sau khi duyệt, ghi nhận từng lần đầu mối chuyển trả phần của thành viên khác (ngày, số chứng từ; không lưu số tài khoản).
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { cashflowContract } from './cashflow-queries.js';
import { distribute } from './debt-calc.js';
import { jvMembersOf, periodWeights } from './debt-queries.js';

const ProposeInput = z.object({
  kyThanhToanId: zUuid.nullable().optional(),
  /** Nhập tay phần của từng thành viên; bỏ trống thì máy chia theo phần việc của kỳ. */
  dong: z.array(z.object({ thanhVienId: zUuid, soTien: zMoney.refine((v) => v >= 0n, 'Số tiền không được âm.') })).min(1).max(50).optional(),
  ghiChu: z.string().trim().nullable().optional(),
});
const DecisionInput = z.object({ dongY: z.boolean(), lyDo: z.string().trim().nullable().optional() });
const TransferInput = z.object({ thanhVienId: zUuid, ngay: zDate, chungTu: z.string().trim().min(1, 'Phải ghi số chứng từ chuyển tiền.').max(200) });

const BASIS_LABELS: Record<string, string> = { THEO_PHAN_VIEC_KY: 'theo phần việc của kỳ', THEO_GIA_TRI_THANH_VIEN: 'theo giá trị phần việc của thành viên trong hợp đồng', NHAP_TAY: 'nhập tay' };

@Controller()
export class JvDistributionController {
  constructor(private readonly prisma: PrismaService) {}

  /** Các lần phân bổ thu hộ của hợp đồng và số tổng theo thành viên (được chia, đã chuyển, còn phải chuyển). */
  @Get('hop-dong/:id/lien-danh/phan-bo')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    return this.overview(scoped, contract.id);
  }

  /** Lập phân bổ cho một lần thu của hợp đồng liên danh. */
  @Post('thu-chi/:id/lien-danh/phan-bo')
  async propose(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const entry = zUuid.safeParse(id).success ? await scoped.cashEntry.findUnique({ where: { id }, include: { allocations: true } }) : null;
    if (!entry) throw new NotFoundException('Không tìm thấy lần thu chi.');
    const contract = await cashflowContract(scoped, me, entry.contractId, 'DONG_TIEN_SUA');
    const input = parseInput(ProposeInput, body ?? {});
    if (entry.cancelledAt) throw new ConflictException('Lần thu này đã hủy.');
    if (entry.direction !== 'THU') throw new BadRequestException('Chỉ phân bổ liên danh cho tiền thu của hợp đồng nhận thầu.');
    const members = await jvMembersOf(scoped, contract.id);
    if (!members.length) throw new BadRequestException('Hợp đồng này không có thành viên liên danh.');
    const active = await scoped.jvDistribution.findFirst({ where: { cashEntryId: id, status: { in: ['CHO_DUYET', 'DA_DUYET'] } }, select: { id: true, status: true } });
    if (active) throw new ConflictException({ message: `Lần thu này đã có phân bổ liên danh ${active.status === 'DA_DUYET' ? 'đã duyệt' : 'đang chờ duyệt'}.`, phanBoDaCoId: active.id });

    // Kỳ làm căn cứ: người lập chọn; không chọn thì lấy kỳ ghi trên lần thu, hoặc kỳ duy nhất mà lần thu được phân bổ tới.
    const allocatedPeriods = [...new Set(entry.allocations.map((a) => a.paymentPeriodId).filter((v): v is string => Boolean(v)))];
    const periodId = input.kyThanhToanId ?? entry.paymentPeriodId ?? (allocatedPeriods.length === 1 ? allocatedPeriods[0] : null);
    if (periodId && !(await scoped.paymentPeriod.findFirst({ where: { id: periodId, contractId: contract.id }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy kỳ thanh toán của hợp đồng này.');

    let basis: string;
    let shares: { memberId: string; amount: bigint }[];
    if (input.dong) {
      const known = new Set(members.map((m) => m.id));
      if (input.dong.some((d) => !known.has(d.thanhVienId))) throw new BadRequestException('Có thành viên không thuộc liên danh của hợp đồng này.');
      if (new Set(input.dong.map((d) => d.thanhVienId)).size !== input.dong.length) throw new BadRequestException('Mỗi thành viên chỉ ghi một dòng.');
      const total = input.dong.reduce((sum, d) => sum + d.soTien, 0n);
      if (total !== entry.amount) throw new BadRequestException(`Tổng phân bổ nhập tay (${total} đồng) phải đúng bằng số tiền của lần thu (${entry.amount} đồng).`);
      basis = 'NHAP_TAY';
      shares = members.map((m) => ({ memberId: m.id, amount: input.dong!.find((d) => d.thanhVienId === m.id)?.soTien ?? 0n }));
    } else {
      const weights = periodId ? (await periodWeights(scoped, contract.id, members, [periodId])).get(periodId) : undefined;
      basis = weights?.basis ?? 'THEO_GIA_TRI_THANH_VIEN';
      shares = distribute(entry.amount, members, weights?.weights ?? members.map((m) => m.value));
    }
    const created = await scoped.$transaction(async (tx) => {
      const distribution = await tx.jvDistribution.create({
        data: {
          projectId: contract.projectId, contractId: contract.id, cashEntryId: id, paymentPeriodId: periodId, amount: entry.amount, basis, note: input.ghiChu || null, createdById: me.userId,
          lines: { create: shares.map((s) => ({ projectId: contract.projectId, memberId: s.memberId, periodId, amount: s.amount })) },
        },
      });
      await writeAudit(tx, { entityType: 'JvDistribution', entityId: distribution.id, action: 'LAP', projectId: contract.projectId, userId: me.userId, after: { ...distribution, dong: shares } });
      return distribution;
    });
    return this.one(scoped, created.id);
  }

  /** Kế toán trưởng duyệt hoặc từ chối (từ chối phải ghi lý do). Người lập không tự duyệt. */
  @Post('phan-bo-lien-danh/:id/quyet-dinh')
  async decide(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.distributionOr404(scoped, id);
    await cashflowContract(scoped, me, before.contractId, 'DONG_TIEN_XEM');
    requirePermission(me, 'LIEN_DANH_PHAN_BO_DUYET', before.projectId);
    const input = parseInput(DecisionInput, body);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Phân bổ này không ở trạng thái chờ duyệt.');
    requireDifferentApprover(before.createdById, me.userId);
    if (!input.dongY && !input.lyDo) throw new BadRequestException('Từ chối phân bổ phải ghi lý do.');
    const entry = await scoped.cashEntry.findUnique({ where: { id: before.cashEntryId }, select: { cancelledAt: true, amount: true } });
    if (input.dongY && (!entry || entry.cancelledAt || entry.amount !== before.amount)) throw new ConflictException('Lần thu của phân bổ này đã hủy hoặc đã đổi số tiền; hãy từ chối và lập lại.');
    const status = input.dongY ? 'DA_DUYET' : 'TU_CHOI';
    await scoped.$transaction(async (tx) => {
      await tx.jvDistribution.update({ where: { id }, data: { status, decidedById: me.userId, decidedAt: new Date(), decisionNote: input.lyDo || null } });
      await writeAudit(tx, { entityType: 'JvDistribution', entityId: id, action: input.dongY ? 'DUYET' : 'TU_CHOI', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status, lyDo: input.lyDo ?? null } });
    });
    return this.one(scoped, id);
  }

  /** Ghi nhận đầu mối đã chuyển trả phần của một thành viên (chỉ với phân bổ đã duyệt). */
  @Post('phan-bo-lien-danh/:id/chuyen')
  async transfer(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const distribution = await this.distributionOr404(scoped, id);
    await cashflowContract(scoped, me, distribution.contractId, 'DONG_TIEN_SUA');
    const input = parseInput(TransferInput, body);
    if (distribution.status !== 'DA_DUYET') throw new ConflictException('Chỉ ghi chuyển tiền cho phân bổ đã được duyệt.');
    const line = distribution.lines.find((l) => l.memberId === input.thanhVienId);
    if (!line) throw new BadRequestException('Thành viên không có trong phân bổ này.');
    if (line.transferredAt) throw new ConflictException('Phần của thành viên này đã ghi chuyển.');
    const member = (await jvMembersOf(scoped, distribution.contractId)).find((m) => m.id === line.memberId);
    if (member?.isInternal) throw new BadRequestException('Phần của 368 không cần chuyển.');
    await scoped.$transaction(async (tx) => {
      await tx.jvPeriodAllocation.update({ where: { id: line.id }, data: { transferredAt: input.ngay, transferRef: input.chungTu, transferredById: me.userId } });
      await writeAudit(tx, { entityType: 'JvDistribution', entityId: id, action: 'CHUYEN_TIEN', projectId: distribution.projectId, userId: me.userId, after: { thanhVienId: line.memberId, soTien: line.amount, ngay: input.ngay, chungTu: input.chungTu } });
    });
    return this.one(scoped, id);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async distributionOr404(scoped: ScopedPrisma, id: string) {
    const distribution = zUuid.safeParse(id).success ? await scoped.jvDistribution.findUnique({ where: { id }, include: { lines: true } }) : null;
    if (!distribution) throw new NotFoundException('Không tìm thấy phân bổ liên danh.');
    return distribution;
  }

  private async one(scoped: ScopedPrisma, id: string) {
    const distribution = await this.distributionOr404(scoped, id);
    return (await this.overview(scoped, distribution.contractId)).phanBo.find((d) => d.id === id)!;
  }

  private async overview(scoped: ScopedPrisma, contractId: string) {
    const members = await jvMembersOf(scoped, contractId);
    const memberById = new Map(members.map((m) => [m.id, m]));
    const distributions = await scoped.jvDistribution.findMany({ where: { contractId }, include: { lines: true }, orderBy: { createdAt: 'asc' } });
    const order = new Map(members.map((m, i) => [m.id, i]));
    const phanBo = distributions.map((d) => {
      const lines = [...d.lines].sort((a, b) => (order.get(a.memberId) ?? 0) - (order.get(b.memberId) ?? 0));
      return {
        ...d,
        lines: undefined,
        cachChia: BASIS_LABELS[d.basis] ?? d.basis,
        dong: lines.map((l) => ({ id: l.id, thanhVienId: l.memberId, thanhVien: memberById.get(l.memberId)?.name ?? null, la368: memberById.get(l.memberId)?.isInternal ?? false, soTien: l.amount, daChuyenNgay: l.transferredAt, chungTuChuyen: l.transferRef })),
        tongPhanBo: lines.reduce((sum, l) => sum + l.amount, 0n),
      };
    });
    const approved = distributions.filter((d) => d.status === 'DA_DUYET').flatMap((d) => d.lines);
    const theoThanhVien = members.map((m) => {
      const mine = approved.filter((l) => l.memberId === m.id);
      const share = mine.reduce((sum, l) => sum + l.amount, 0n);
      const transferred = mine.filter((l) => l.transferredAt).reduce((sum, l) => sum + l.amount, 0n);
      return { thanhVienId: m.id, thanhVien: m.name, vaiTro: m.role, la368: m.isInternal, duocChia: share, daChuyen: m.isInternal ? 0n : transferred, conPhaiChuyen: m.isInternal ? 0n : share - transferred };
    });
    return {
      phanBo,
      theoThanhVien,
      tong: {
        daDuyet: approved.reduce((sum, l) => sum + l.amount, 0n),
        phan368: theoThanhVien.filter((t) => t.la368).reduce((sum, t) => sum + t.duocChia, 0n),
        conPhaiChuyenThanhVienKhac: theoThanhVien.reduce((sum, t) => sum + t.conPhaiChuyen, 0n),
        choDuyet: distributions.filter((d) => d.status === 'CHO_DUYET').reduce((sum, d) => sum + d.amount, 0n),
      },
    };
  }
}

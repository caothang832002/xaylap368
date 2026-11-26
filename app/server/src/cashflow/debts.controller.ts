// M5-2 (docs/44 mục 2, 3, 4): công nợ theo hợp đồng và kỳ, tuổi nợ theo hạn thanh toán, báo cáo công nợ phần của 368, cấu hình
// dòng tiền (số ngày thanh toán mặc định, mốc nhắc, mốc tuổi nợ) và hạn thanh toán.
// - Quyền (mục 4): chỉ người có quyền DONG_TIEN_XEM xem công nợ — chỉ huy trưởng KHÔNG có. Báo cáo nhiều hợp đồng chỉ lấy các dự
//   án người gọi có quyền đó; hợp đồng giao thầu còn cần quyền xem đơn giá giao thầu.
// - Báo cáo của 368 chỉ tính phần việc của 368 trong liên danh (không cộng phần của thành viên khác).
// - Số ngày thanh toán, mốc nhắc, mốc tuổi nợ là cấu hình của 368 (giá trị mặc định tạm), không phải ngưỡng pháp lý.
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { cashflowContract } from './cashflow-queries.js';
import { agingLabels, CASHFLOW_SETTING_KEY, cashflowConfigFrom, mergeAging } from './debt-calc.js';
import { cashflowConfig, contractDebt, type ContractDebt } from './debt-queries.js';

const zDays = z.number().int().min(0).max(3650);
const ConfigInput = z.object({
  hanThanhToanNgay: zDays.optional(),
  nhacTruocNgay: z.array(z.number().int().min(1).max(365)).min(1).max(10).optional(),
  tuoiNoMocNgay: z.array(z.number().int().min(1).max(3650)).min(1).max(10).optional(),
});
const TermInput = z.object({ soNgay: zDays.nullable() });
const DueInput = z.object({ hanThanhToan: zDate.nullable(), ghiChu: z.string().trim().nullable().optional() });

@Controller()
export class DebtsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cấu hình

  @Get('cau-hinh/dong-tien')
  async config() {
    const config = await cashflowConfig(this.prisma);
    return { ...config, nhomTuoiNo: agingLabels(config.tuoiNoMocNgay) };
  }

  @Put('cau-hinh/dong-tien')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình dòng tiền.');
    const input = parseInput(ConfigInput, body);
    const value = cashflowConfigFrom({ ...(await cashflowConfig(this.prisma)), ...input });
    const saved = await this.prisma.appSetting.upsert({ where: { key: CASHFLOW_SETTING_KEY }, create: { key: CASHFLOW_SETTING_KEY, value: value as object }, update: { value: value as object } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: CASHFLOW_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return { ...value, nhomTuoiNo: agingLabels(value.tuoiNoMocNgay) };
  }

  // ---------------------------------------------------------------- Hạn thanh toán

  /** Số ngày thanh toán riêng của hợp đồng (kể từ ngày gửi hồ sơ kỳ); null = dùng mặc định của cấu hình. */
  @Put('hop-dong/:id/dong-tien/so-ngay-thanh-toan')
  async setTerm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_SUA');
    const { soNgay } = parseInput(TermInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.contract.update({ where: { id }, data: { paymentTermDays: soNgay } });
      await writeAudit(tx, { entityType: 'Contract', entityId: id, action: 'SUA_SO_NGAY_THANH_TOAN', projectId: contract.projectId, userId: me.userId, before: { soNgay: contract.paymentTermDays }, after: { soNgay } });
    });
    return this.debt(scoped, { ...contract, paymentTermDays: soNgay }, today());
  }

  /** Hạn thanh toán ghi tay cho một kỳ (ví dụ theo văn bản của bên giao thầu); null = quay về hạn tính từ ngày gửi hồ sơ. */
  @Put('thanh-toan/ky/:id/han-thanh-toan')
  async setDue(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const period = zUuid.safeParse(id).success ? await scoped.paymentPeriod.findUnique({ where: { id } }) : null;
    if (!period) throw new NotFoundException('Không tìm thấy kỳ thanh toán.');
    const contract = await cashflowContract(scoped, me, period.contractId, 'DONG_TIEN_SUA');
    const input = parseInput(DueInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.paymentPeriod.update({ where: { id }, data: { paymentDueDate: input.hanThanhToan, paymentDueNote: input.hanThanhToan ? input.ghiChu || null : null } });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'SUA_HAN_THANH_TOAN', projectId: period.projectId, userId: me.userId, before: { hanThanhToan: period.paymentDueDate, ghiChu: period.paymentDueNote }, after: { hanThanhToan: input.hanThanhToan, ghiChu: input.ghiChu ?? null } });
    });
    return this.debt(scoped, contract, today());
  }

  // ---------------------------------------------------------------- Công nợ

  /** Công nợ của một hợp đồng: từng khoản (kỳ, hóa đơn chưa gắn kỳ), tuổi nợ, phần của 368. */
  @Get('hop-dong/:id/cong-no')
  async byContract(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await cashflowContract(scoped, me, id, 'DONG_TIEN_XEM');
    return this.debt(scoped, contract, ngay ? parseInput(zDate, ngay) : today());
  }

  /** Báo cáo công nợ của một dự án: phải thu, phải trả theo hợp đồng; số tổng của 368 chỉ tính phần việc của 368. */
  @Get('du-an/:projectId/cong-no')
  async byProject(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    if (!can(me, 'DONG_TIEN_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem công nợ của dự án này (cần quyền DONG_TIEN_XEM).');
    return this.report(scoped, me, { projectId }, ngay ? parseInput(zDate, ngay) : today());
  }

  /** Báo cáo công nợ mọi dự án người gọi có quyền xem dòng tiền. */
  @Get('cong-no')
  async company(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    const allowed = projectsWith(me, 'DONG_TIEN_XEM');
    if (allowed !== 'ALL' && allowed.size === 0) throw new ForbiddenException('Bạn không có quyền xem công nợ (cần quyền DONG_TIEN_XEM).');
    return this.report(this.prisma.forUser(me), me, allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } }, ngay ? parseInput(zDate, ngay) : today());
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async debt(scoped: ScopedPrisma, contract: Parameters<typeof contractDebt>[2], at: Date) {
    return contractDebt(scoped, this.prisma, contract, await cashflowConfig(this.prisma), at);
  }

  private async report(scoped: ScopedPrisma, me: UserContext, where: { projectId?: string | { in: string[] } }, at: Date) {
    const config = await cashflowConfig(this.prisma);
    const out = outputContextFor(me);
    const allowed = projectsWith(me, 'DONG_TIEN_XEM');
    const contracts = await scoped.contract.findMany({ where, orderBy: [{ projectId: 'asc' }, { signedDate: 'asc' }] });
    const debts: ContractDebt[] = [];
    let hidden = 0;
    for (const contract of contracts) {
      if (!inProjectSet(allowed, contract.projectId)) continue;
      if (!canSeeContractPriceTotals(out, contract)) {
        hidden += 1;
        continue;
      }
      debts.push(await contractDebt(scoped, this.prisma, contract, config, at));
    }
    const side = (kind: 'PHAI_THU' | 'PHAI_TRA') => {
      const rows = debts.filter((d) => d.loaiCongNo === kind);
      const total = (pick: (d: ContractDebt) => bigint) => rows.reduce((sum, d) => sum + pick(d), 0n);
      return {
        soHopDong: rows.length,
        conLaiCaHopDong: total((d) => d.tong.conLai),
        conLai368: total((d) => d.phan368.conLai),
        quaHan368: total((d) => d.phan368.quaHan),
        thuTruocChuaPhanBo368: total((d) => d.phan368.thuTruocChuaPhanBo),
        tuoiNo: mergeAging(rows.map((d) => d.tuoiNo), config.tuoiNoMocNgay),
      };
    };
    return {
      ngay: at,
      dong: debts.map((d) => ({
        hopDongId: d.hopDongId, soHopDong: d.soHopDong, duAnId: d.duAnId, loaiCongNo: d.loaiCongNo, doiTac: d.doiTac, laLienDanh: d.laLienDanh,
        conLaiCaHopDong: d.tong.conLai, quaHanCaHopDong: d.tong.quaHan, conLai368: d.phan368.conLai, quaHan368: d.phan368.quaHan, thuTruocChuaPhanBo368: d.phan368.thuTruocChuaPhanBo, canhBao: d.canhBao,
      })),
      phaiThu: side('PHAI_THU'),
      phaiTra: side('PHAI_TRA'),
      soHopDongBiChe: hidden,
      ghiChu: 'Số của 368 chỉ tính phần việc của 368 trong liên danh, không cộng phần của thành viên khác (docs/44 mục 3).',
    };
  }
}

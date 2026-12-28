// M4-2 (docs/43 mục 2, 3, 4; PL-13, PL-21 chưa đối chiếu bản gốc): tổng hợp kỳ thanh toán và luồng duyệt — chốt.
// - Tổng hợp: phát sinh đã duyệt, điều chỉnh giá (nhập tay, có căn cứ), thuế GTGT, thu hồi tạm ứng và giữ lại (số dự kiến của
//   M1, cho sửa tay có lý do), khấu trừ khác theo danh mục cấu hình, giá trị đề nghị.
// - Luồng: NHAP → CHO_DUYET → DA_DUYET → DA_GUI → DUOC_CHAP_NHAN → DA_CHOT; trả lại về NHAP; hủy chốt; hủy kỳ.
// - Trần thanh toán (docs/40 mục 4.3): vượt thì CHẶN — quy tắc hợp đồng, không phải ngưỡng pháp lý.
// - PL-13: hợp đồng chưa xác nhận quy định áp dụng thì không gửi được (contractGates của M1).
// - PL-21 (TC-PL-007): đến mốc thu hồi hết mà còn dư tạm ứng thì CẢNH BÁO, lưu kết quả kèm mã và phiên bản quy tắc. Chỉ chặn khi
//   quy tắc là CHAN đã được pháp chế xác nhận (không bao giờ tự bật).
// - Chốt: ghi thu hồi tạm ứng và giữ lại THẬT vào sổ của M1; hủy chốt (quyền riêng, có lý do) hoàn lại.
// - Người lập không tự duyệt (IAM-02).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { awaitsDecisionOf } from '../approvals/approval-service.js';
import { cancelDocumentApproval, decideDocumentApproval, parseBranchDecision, startDocumentApproval } from '../approvals/module-link.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { Prisma } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { contractGates } from '../legal/regime.js';
import { blocks } from '../legal/rules.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { PAYABLE_CHANGE_STATUSES } from '../changes/changes-calc.js';
import { syncCostDocument } from '../cost/cost-posting.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';
import { changeAmountsOf, freezeChangeAmounts, periodChangeProblems, releasePeriodChanges, reopenPeriodChanges } from './payment-changes.js';
import { DEDUCTION_SETTING_KEY, deductionCategories, fullRecoveryChecks, loadSummaries, loadSummariesWithChanges, summaryView } from './payment-summary-queries.js';
import { freeze, nextStatus, notAccepted, type PeriodAction, type PeriodSummary } from './payment-summary.js';
import { SUPPLIED_CATEGORY, suppliedVouchers, syncSuppliedDeductions } from './supplied-deductions.js';

const zNonNegative = zMoney.refine((v) => v >= 0n, 'Số tiền không được âm.');
const zReason = z.string().trim().min(1, 'Phải ghi lý do.');
const zManual = z.object({ soTien: zNonNegative, lyDo: zReason });

const SummaryInput = z.object({
  /** Phát sinh ĐÃ DUYỆT nằm ngoài BOQ của phiên bản áp dụng; phải ghi văn bản duyệt (TC-PL-018). */
  phatSinhDaDuyet: z.object({ soTien: zNonNegative, canCu: z.string().trim().nullable().optional() }).optional(),
  /** Điều chỉnh giá nhập tay (có thể âm); khác 0 phải ghi căn cứ VÀ chọn thay đổi loại điều chỉnh giá đã chấp thuận (M11-4, docs/47 mục 4.5). */
  dieuChinhGia: z.object({ soTien: zMoney, canCu: z.string().trim().nullable().optional(), thayDoiId: zUuid.nullable().optional() }).optional(),
  congThueGtgt: z.boolean().optional(),
  /** null = bỏ sửa tay, dùng lại số dự kiến. */
  thuHoiTamUng: zManual.nullable().optional(),
  giuLai: zManual.nullable().optional(),
  mocDat: z.array(z.string().trim().min(1)).max(50).optional(),
  khauTruKhac: z.array(z.object({ loai: z.string().trim().min(1), dienGiai: z.string().trim().min(1, 'Ghi diễn giải cho khoản khấu trừ.'), soTien: zMoney.refine((v) => v > 0n, 'Số tiền khấu trừ phải lớn hơn 0.') })).max(100).optional(),
});
const DecisionInput = z.object({ dongY: z.boolean(), lyDo: z.string().trim().nullable().optional() });
const SendInput = z.object({ ngayGui: zDate.optional() });
const zShortfallReason = z.string().trim().max(1000, 'Lý do tối đa 1.000 ký tự.').nullable().optional();
const AcceptInput = z.object({ giaTriDuocChapNhan: zNonNegative, lyDoKhongChapNhan: zShortfallReason });
/** Phải gửi rõ ô lý do: thiếu ô thì từ chối, không coi là xóa; null hoặc rỗng mới là xóa. */
const ShortfallInput = z.object({ lyDoKhongChapNhan: zShortfallReason }).refine((v) => v.lyDoKhongChapNhan !== undefined, { path: ['lyDoKhongChapNhan'], message: 'Thiếu ô lý do phần không được chấp nhận.' });
const ReasonInput = z.object({ lyDo: zReason });
const CategoriesInput = z.object({ danhMuc: z.array(z.object({ ma: z.string().trim().regex(/^[A-Z0-9_]{1,40}$/, 'Mã chỉ gồm chữ hoa, số, gạch dưới.'), ten: z.string().trim().min(1) })).min(1).max(50) });

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type Period = Awaited<ReturnType<ScopedPrisma['paymentPeriod']['findUniqueOrThrow']>>;
type Contract = Awaited<ReturnType<typeof getContractOr404>>;

@Controller()
export class PaymentWorkflowController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Danh mục khấu trừ (cấu hình)

  @Get('cau-hinh/thanh-toan/khau-tru')
  async categories() {
    return { danhMuc: await deductionCategories(this.prisma) };
  }

  @Put('cau-hinh/thanh-toan/khau-tru')
  async setCategories(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được danh mục khấu trừ.');
    const { danhMuc } = parseInput(CategoriesInput, body);
    if (new Set(danhMuc.map((d) => d.ma)).size !== danhMuc.length) throw new BadRequestException('Mã loại khấu trừ bị trùng.');
    const saved = await this.prisma.appSetting.upsert({ where: { key: DEDUCTION_SETTING_KEY }, create: { key: DEDUCTION_SETTING_KEY, value: danhMuc }, update: { value: danhMuc } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DEDUCTION_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return { danhMuc };
  }

  // ---------------------------------------------------------------- Tổng hợp kỳ

  /** Sửa các số nhập tay của tổng hợp khi kỳ còn nháp. Trường không gửi thì giữ nguyên. */
  @Put('thanh-toan/ky/:id/tong-hop')
  async setSummary(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Kỳ thanh toán không còn ở trạng thái nháp nên không sửa tổng hợp được.');
    await this.assertLatest(scoped, before, 'sửa');
    const contract = await getContractOr404(scoped, before.contractId);
    const input = parseInput(SummaryInput, body);
    const variation = input.phatSinhDaDuyet;
    // M11-4 (docs/47 mục 4.5; TC-PL-018): bỏ nhập tự do — phát sinh vào kỳ phải lấy từ thay đổi hợp đồng đã chấp thuận. Số cũ đã có thì giữ được.
    if (variation && variation.soTien > 0n && variation.soTien !== before.variationAmount) throw new BadRequestException('Phát sinh không còn nhập tay: hãy đưa vào kỳ từ thay đổi hợp đồng loại phát sinh đã được chấp thuận (TC-PL-018).');
    if (variation && variation.soTien > 0n && !variation.canCu) throw new BadRequestException('Phát sinh chỉ đưa vào giá trị đề nghị khi đã được duyệt: phải ghi văn bản duyệt phát sinh.');
    const adjustment = input.dieuChinhGia;
    if (adjustment && adjustment.soTien !== 0n && !adjustment.canCu) throw new BadRequestException('Điều chỉnh giá phải ghi căn cứ.');
    // M11-4: số điều chỉnh giá nhập tay khác 0 phải chọn thay đổi loại điều chỉnh giá đã chấp thuận làm căn cứ (số cũ không đổi thì giữ được).
    let adjustmentChangeId = before.priceAdjustmentChangeId;
    if (adjustment) {
      const unchanged = adjustment.soTien === before.priceAdjustmentAmount && adjustment.thayDoiId === undefined;
      if (adjustment.soTien === 0n) adjustmentChangeId = null;
      else if (!unchanged) {
        if (!adjustment.thayDoiId) throw new BadRequestException('Điều chỉnh giá nhập tay phải chọn thay đổi hợp đồng loại điều chỉnh giá đã được chấp thuận làm căn cứ.');
        const change = await scoped.contractChange.findFirst({ where: { id: adjustment.thayDoiId, contractId: contract.id, kind: 'DIEU_CHINH_GIA', status: { in: [...PAYABLE_CHANGE_STATUSES] } }, select: { id: true } });
        if (!change) throw new BadRequestException('Thay đổi làm căn cứ phải là thay đổi loại điều chỉnh giá của hợp đồng này và đã được chấp thuận.');
        adjustmentChangeId = change.id;
      }
    }
    if (input.congThueGtgt && contract.vatRateBp === null) throw new BadRequestException('Hợp đồng chưa khai thuế suất GTGT nên chưa cộng thuế vào kỳ được.');
    if (input.khauTruKhac) {
      const known = new Set((await deductionCategories(this.prisma)).map((c) => c.ma));
      const unknown = input.khauTruKhac.find((d) => !known.has(d.loai));
      if (unknown) throw new BadRequestException(`Loại khấu trừ "${unknown.loai}" không có trong danh mục cấu hình.`);
    }
    await scoped.$transaction(async (tx) => {
      if (input.khauTruKhac) {
        // M9-4: khoản khấu trừ vật tư cấp hộ do hệ thống sinh từ phiếu xuất kho (M16-2: hoặc vé giao trạm trộn) thì giữ nguyên, không thay bằng tay.
        await tx.paymentDeduction.deleteMany({ where: { periodId: id, stockVoucherId: null, deliveryTicketId: null } });
        await tx.paymentDeduction.createMany({ data: input.khauTruKhac.map((d, i) => ({ projectId: before.projectId, periodId: id, category: d.loai, description: d.dienGiai, amount: d.soTien, sortOrder: i })) });
      }
      const after = await tx.paymentPeriod.update({
        where: { id },
        data: {
          ...(variation ? { variationAmount: variation.soTien, variationBasis: variation.soTien > 0n ? variation.canCu : null } : {}),
          ...(adjustment ? { priceAdjustmentAmount: adjustment.soTien, priceAdjustmentBasis: adjustment.soTien !== 0n ? adjustment.canCu : null, priceAdjustmentChangeId: adjustmentChangeId } : {}),
          ...(input.congThueGtgt === undefined ? {} : { applyVat: input.congThueGtgt }),
          ...(input.thuHoiTamUng === undefined ? {} : { manualRecoveryAmount: input.thuHoiTamUng?.soTien ?? null, manualRecoveryReason: input.thuHoiTamUng?.lyDo ?? null }),
          ...(input.giuLai === undefined ? {} : { manualRetentionAmount: input.giuLai?.soTien ?? null, manualRetentionReason: input.giuLai?.lyDo ?? null }),
          ...(input.mocDat === undefined ? {} : { reachedMilestones: input.mocDat }),
        },
      });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'SUA_TONG_HOP', projectId: before.projectId, userId: me.userId, before: this.manualOf(before), after: { ...this.manualOf(after), khauTruKhac: input.khauTruKhac } });
    });
    return this.result(scoped, me, contract, id);
  }

  // ---------------------------------------------------------------- Vật tư cấp hộ thầu phụ (M9-4, docs/45 bài kiểm thử 6)

  /**
   * Vật tư cấp hộ của một hợp đồng giao thầu: từng phiếu xuất đã ghi sổ, giá trị xuất, đã hoàn, đã khấu trừ ở kỳ nào, còn chưa
   * khấu trừ. Có giá trị xuất kho nên cần quyền xem giá kho và quyền xem đơn giá giao thầu.
   */
  @Get('hop-dong/:id/cap-ho')
  async supplied(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    if (contract.direction !== 'GIAO_THAU') throw new BadRequestException('Vật tư cấp hộ chỉ có ở hợp đồng giao thầu.');
    requirePermission(me, 'KHO_XEM_GIA', contract.projectId);
    if (!canSeeContractPriceTotals(outputContextFor(me), contract)) throw new ForbiddenException('Cần quyền xem đơn giá giao thầu để xem vật tư cấp hộ của hợp đồng này.');
    const vouchers = await suppliedVouchers(scoped, contract.id);
    const deductions = vouchers.length ? await scoped.paymentDeduction.findMany({ where: { stockVoucherId: { in: vouchers.map((v) => v.id) }, period: { status: { not: 'HUY' } } }, include: { period: { select: { id: true, periodNo: true, status: true } } } }) : [];
    const byVoucher = new Map(deductions.map((d) => [d.stockVoucherId!, d]));
    const rows = vouchers.map((v) => {
      const d = byVoucher.get(v.id);
      return {
        phieuKhoId: v.id, soPhieu: v.number, ngay: v.date, khoId: v.warehouseId, giaTriXuat: v.issued, giaTriHoan: v.returned, giaTriCapHo: v.net,
        kyKhauTru: d ? { id: d.period.id, ky: d.period.periodNo, trangThai: d.period.status, soTien: d.amount } : null,
        chuaKhauTru: d ? 0n : v.net,
        // Thầu phụ hoàn vật tư sau khi kỳ khấu trừ đã trình duyệt: số đã khấu trừ lớn hơn giá trị cấp hộ thực — cần điều chỉnh tay ở kỳ sau.
        chenhLechCanDieuChinh: d ? d.amount - v.net : 0n,
      };
    });
    const sum = (pick: (r: (typeof rows)[number]) => bigint) => rows.reduce((a, r) => a + pick(r), 0n);
    return { contractId: contract.id, loaiKhauTru: SUPPLIED_CATEGORY, phieu: rows, tong: { giaTriCapHo: sum((r) => r.giaTriCapHo), daKhauTru: sum((r) => r.kyKhauTru?.soTien ?? 0n), chuaKhauTru: sum((r) => r.chuaKhauTru), chenhLechCanDieuChinh: sum((r) => r.chenhLechCanDieuChinh) } };
  }

  /** Lấy lại khoản khấu trừ vật tư cấp hộ của một kỳ còn nháp theo sổ kho hiện tại. */
  @Post('thanh-toan/ky/:id/cap-ho/lam-moi')
  async refreshSupplied(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Kỳ thanh toán không còn ở trạng thái nháp nên không lấy lại khấu trừ cấp hộ được.');
    const contract = await getContractOr404(scoped, before.contractId);
    if (contract.direction !== 'GIAO_THAU') throw new BadRequestException('Vật tư cấp hộ chỉ có ở kỳ thanh toán của hợp đồng giao thầu.');
    await scoped.$transaction((tx) => syncSuppliedDeductions(tx as unknown as ScopedPrisma, id, me.userId));
    return this.result(scoped, me, contract, id);
  }

  // ---------------------------------------------------------------- Luồng duyệt

  /** Trình duyệt: kiểm trần, số dư tạm ứng, giá trị đề nghị; chụp các số tính ra để kỳ sau không bị đổi theo điều khoản mới. */
  @Post('thanh-toan/ky/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', before.projectId);
    this.step(before, 'TRINH_DUYET');
    const contract = await getContractOr404(scoped, before.contractId);
    const earlier = await scoped.paymentPeriod.findFirst({ where: { contractId: contract.id, periodNo: { lt: before.periodNo }, status: 'NHAP' }, select: { periodNo: true } });
    if (earlier) throw new ConflictException(`Kỳ ${earlier.periodNo} còn ở trạng thái nháp; phải trình duyệt (hoặc hủy) kỳ trước rồi mới trình kỳ này.`);
    // M9-4: chốt lại khoản khấu trừ vật tư cấp hộ theo sổ kho ngay trước khi tính và chụp số của kỳ.
    if (contract.direction === 'GIAO_THAU') await scoped.$transaction((tx) => syncSuppliedDeductions(tx as unknown as ScopedPrisma, id, me.userId));
    // M11-4 (TC-PL-018): các khoản theo thay đổi hợp đồng phải còn hợp lệ tại lúc trình; số theo thay đổi được CHỤP cùng tổng hợp.
    const changeProblems = await periodChangeProblems(scoped, this.prisma, contract, before);
    if (changeProblems.length) throw new BadRequestException({ message: 'Khoản phát sinh, điều chỉnh giá theo thay đổi hợp đồng của kỳ chưa hợp lệ.', chiTiet: changeProblems });
    const loaded = await loadSummariesWithChanges(scoped, contract);
    const summary = loaded.summaries.get(id);
    if (!summary) throw new ConflictException('Không tính được tổng hợp của kỳ thanh toán.');
    if (summary.periodValue === 0n && summary.otherDeductions === 0n) throw new BadRequestException('Kỳ chưa có giá trị nào để trình duyệt.');
    this.assertNoErrors(summary);
    const checks = await this.legalChecks(scoped, contract, summary);
    const snapshot = { ...freeze(summary), thayDoi: freezeChangeAmounts(changeAmountsOf(loaded.changes, id)) };
    await scoped.$transaction(async (tx) => {
      await tx.paymentPeriod.update({ where: { id }, data: { status: 'CHO_DUYET', summarySnapshot: snapshot as object, proposedAmount: summary.proposed, submittedById: me.userId, submittedAt: new Date(), returnReason: null } });
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: before.projectId, entityType: 'PaymentPeriod', entityId: id }, checks, me.userId);
      // M14-2b: trình vào bộ luồng duyệt chung trong cùng giao dịch (số tiền so hạn mức: giá trị đề nghị của kỳ).
      await startDocumentApproval(tx, this.prisma, me, 'KY_THANH_TOAN', id, periodDocInfo({ ...before, proposedAmount: summary.proposed }));
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'TRINH_DUYET', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: 'CHO_DUYET', ...freeze(summary) } });
    });
    return this.result(scoped, me, contract, id);
  }

  /** Giám đốc dự án duyệt hoặc trả lại (về nháp, phải ghi lý do). Người lập, người trình không tự duyệt. */
  @Post('thanh-toan/ky/:id/duyet')
  async decide(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    await this.requireDecider(me, before);
    const input = parseInput(DecisionInput, body);
    const contract = await getContractOr404(scoped, before.contractId);
    if (!input.dongY) return this.sendBack(scoped, me, contract, before, input.lyDo ?? null, parseBranchDecision(body));
    this.step(before, 'DUYET');
    this.assertNoErrors(await this.summaryOrThrow(scoped, contract, id));
    // M14-2b: quyết định qua bộ luồng duyệt chung (người lập, người trình không tự duyệt; ủy quyền); kỳ chỉ sang DA_DUYET khi xong mọi cấp.
    await scoped.$transaction(async (tx: Tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'KY_THANH_TOAN', before.id, { decision: 'DUYET', ...parseBranchDecision(body), legacy: { info: periodDocInfo(before), submittedById: before.submittedById, submittedAt: before.submittedAt } });
      if (result.status !== 'DA_DUYET') return;
      await tx.paymentPeriod.update({ where: { id: before.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: before.id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: 'DA_DUYET', nguoiDuyetId: me.userId } });
    });
    return this.result(scoped, me, contract, id);
  }

  /** Trả lại về nháp khi đã duyệt chưa gửi, hoặc đã gửi mà bên giao thầu không chấp nhận. Bỏ số đã chụp để tính lại. */
  @Post('thanh-toan/ky/:id/tra-lai')
  async returnToDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    await this.requireDecider(me, before);
    const { lyDo } = parseInput(ReasonInput, body);
    return this.sendBack(scoped, me, await getContractOr404(scoped, before.contractId), before, lyDo, parseBranchDecision(body));
  }

  /** Gửi hồ sơ cho bên giao thầu. PL-13: hợp đồng chưa xác nhận quy định áp dụng thì không gửi được. */
  @Post('thanh-toan/ky/:id/gui')
  async send(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_LAP', before.projectId);
    this.step(before, 'GUI');
    const input = parseInput(SendInput, body ?? {});
    const contract = await getContractOr404(scoped, before.contractId);
    const gate = contractGates(contract).phatHanhHoSoThanhToan;
    if (!gate.choPhep) throw new ConflictException(`Chưa gửi được hồ sơ thanh toán: ${gate.lyDo}`);
    const summary = await this.summaryOrThrow(scoped, contract, id);
    this.assertNoErrors(summary);
    const checks = await this.legalChecks(scoped, contract, summary);
    await scoped.$transaction(async (tx) => {
      await tx.paymentPeriod.update({ where: { id }, data: { status: 'DA_GUI', sentById: me.userId, sentDate: input.ngayGui ?? today() } });
      await this.rules.record(tx as unknown as ScopedPrisma, { projectId: before.projectId, entityType: 'PaymentPeriod', entityId: id }, checks, me.userId);
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'GUI', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: 'DA_GUI', ngayGui: input.ngayGui ?? today() } });
    });
    return this.result(scoped, me, contract, id);
  }

  /** Kế toán ghi giá trị được bên giao thầu chấp nhận. */
  @Post('thanh-toan/ky/:id/chap-nhan')
  async accept(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_CHOT', before.projectId);
    this.step(before, 'CHAP_NHAN');
    const input = parseInput(AcceptInput, body);
    await this.transition(scoped, me, before, 'CHAP_NHAN', { status: 'DUOC_CHAP_NHAN', acceptedAmount: input.giaTriDuocChapNhan, shortfallReason: input.lyDoKhongChapNhan || null, acceptedById: me.userId, acceptedAt: new Date() }, { giaTriDuocChapNhan: input.giaTriDuocChapNhan, ...(input.lyDoKhongChapNhan ? { lyDoKhongChapNhan: input.lyDoKhongChapNhan } : {}) });
    return this.result(scoped, me, await getContractOr404(scoped, before.contractId), id);
  }

  /**
   * GY-0045: ghi hoặc sửa lý do phần không được chấp nhận của kỳ đã ghi giá trị được chấp nhận (kể cả kỳ đã chốt: chỉ là ghi chú, không đổi số tiền,
   * trạng thái, công nợ). Để trống là xóa lý do. Có nhật ký thay đổi.
   */
  @Post('thanh-toan/ky/:id/ly-do-khong-chap-nhan')
  async shortfall(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_CHOT', before.projectId);
    const { lyDoKhongChapNhan } = parseInput(ShortfallInput, body);
    const contract = await getContractOr404(scoped, before.contractId);
    const gap = notAccepted((await loadSummaries(scoped, contract)).get(id)?.proposed ?? null, before.acceptedAmount);
    if (before.status === 'HUY' || !gap) throw new ConflictException('Kỳ này không có phần chưa được chấp nhận nên không cần ghi lý do.');
    await scoped.$transaction(async (tx) => {
      await tx.paymentPeriod.update({ where: { id }, data: { shortfallReason: lyDoKhongChapNhan || null } });
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'GHI_LY_DO', projectId: before.projectId, userId: me.userId, before: { lyDoKhongChapNhan: before.shortfallReason }, after: { lyDoKhongChapNhan: lyDoKhongChapNhan || null } });
    });
    return this.result(scoped, me, contract, id);
  }

  /**
   * Chốt kỳ: ghi thu hồi tạm ứng và tiền giữ lại THẬT vào sổ của M1 (docs/40 mục 4.6, 4.7), khóa kỳ. Phải chốt theo thứ tự kỳ
   * để số dư tạm ứng và trần giữ lại nối đúng.
   */
  @Post('thanh-toan/ky/:id/chot')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_CHOT', before.projectId);
    this.step(before, 'CHOT');
    await assertPeriodsOpen(this.prisma, [before.toDate], 'chốt'); // M15-3: báo ngay trước khi tính tổng hợp; kiểm lại trong giao dịch
    const contract = await getContractOr404(scoped, before.contractId);
    const open = await scoped.paymentPeriod.findFirst({ where: { contractId: contract.id, periodNo: { lt: before.periodNo }, status: { notIn: ['DA_CHOT', 'HUY'] } }, select: { periodNo: true } });
    if (open) throw new ConflictException(`Kỳ ${open.periodNo} chưa chốt; phải chốt các kỳ trước theo thứ tự.`);
    const summary = await this.summaryOrThrow(scoped, contract, id);
    this.assertNoErrors(summary);
    const label = `Kỳ thanh toán ${before.periodNo}`;
    await scoped.$transaction(async (tx) => {
      // M15-3 (docs/51 mục M15.4, FIN-03): kỳ có ngày cuối kỳ trong tháng đã khóa kỳ quản trị thì không chốt.
      await assertPeriodsOpen(tx, [before.toDate], 'chốt');
      for (const share of summary.recoveryShares) {
        // Số dư không được âm (docs/40 mục 4.6): kiểm lại theo sổ thật ngay trong giao dịch.
        const advance = await tx.advance.findUniqueOrThrow({ where: { id: share.advanceId }, include: { disbursements: true, recoveries: true } });
        const balance = advance.disbursements.filter((d) => d.status === 'DA_DUYET').reduce((sum, d) => sum + d.amount, 0n) - advance.recoveries.reduce((sum, r) => sum + r.amount, 0n);
        if (share.amount > balance) throw new ConflictException(`Thu hồi tạm ứng của kỳ (${share.amount.toString()} đồng) vượt số dư tạm ứng chưa thu hồi trên sổ (${balance.toString()} đồng); trả lại kỳ để tính lại.`);
        await tx.advanceRecovery.create({ data: { projectId: before.projectId, advanceId: share.advanceId, date: before.toDate, amount: share.amount, periodRef: label, paymentPeriodId: id, note: 'Ghi tự động khi chốt kỳ thanh toán.', createdById: me.userId } });
      }
      if (summary.retention > 0n) await tx.retentionEntry.create({ data: { projectId: before.projectId, contractId: contract.id, paymentPeriodId: id, date: before.toDate, amount: summary.retention, createdById: me.userId } });
      await tx.paymentPeriod.update({ where: { id }, data: { status: 'DA_CHOT', lockedAt: new Date(), closedById: me.userId, unlockReason: null } });
      // M12-6 (docs/48 mục 4.5): kỳ của hợp đồng giao thầu chốt → ghi sổ chi phí dự án theo dòng kỳ, trong cùng giao dịch.
      if (contract.direction === 'GIAO_THAU') await syncCostDocument(tx as unknown as ScopedPrisma, 'KY_THAU_PHU', id, me.userId);
      // M15-1 (docs/51 mục M15.4): kỳ giao thầu đã chốt vào hộp thư đi kế toán trong cùng giao dịch.
      if (contract.direction === 'GIAO_THAU') await syncAccountingDocument(tx as unknown as ScopedPrisma, 'KY_THANH_TOAN', id, me.userId);
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'CHOT', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: 'DA_CHOT', thuHoiTamUng: summary.recovery, giuLai: summary.retention } });
    });
    return this.result(scoped, me, contract, id);
  }

  /** Hủy chốt (quyền riêng, phải ghi lý do): xóa các dòng sổ đã ghi khi chốt, mở khóa kỳ. Chỉ hủy chốt kỳ chốt sau cùng. */
  @Post('thanh-toan/ky/:id/huy-chot')
  async reopen(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, 'THANH_TOAN_HUY_CHOT', before.projectId);
    this.step(before, 'HUY_CHOT');
    const { lyDo } = parseInput(ReasonInput, body);
    await assertPeriodsOpen(this.prisma, [before.toDate], 'hủy chốt'); // M15-3
    const later = await scoped.paymentPeriod.findFirst({ where: { contractId: before.contractId, periodNo: { gt: before.periodNo }, status: 'DA_CHOT' }, select: { periodNo: true } });
    if (later) throw new ConflictException(`Kỳ ${later.periodNo} sau kỳ này đã chốt; phải hủy chốt kỳ sau trước.`);
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [before.toDate], 'hủy chốt'); // M15-3
      const recoveries = await tx.advanceRecovery.findMany({ where: { paymentPeriodId: id } });
      const retained = await tx.retentionEntry.findMany({ where: { paymentPeriodId: id } });
      await tx.advanceRecovery.deleteMany({ where: { paymentPeriodId: id } });
      await tx.retentionEntry.deleteMany({ where: { paymentPeriodId: id } });
      await tx.paymentPeriod.update({ where: { id }, data: { status: 'DUOC_CHAP_NHAN', lockedAt: null, closedById: null, unlockReason: lyDo } });
      // M12-6: hủy chốt kỳ giao thầu → bút toán đảo phần đã ghi vào sổ chi phí (sổ chỉ thêm).
      await syncCostDocument(tx as unknown as ScopedPrisma, 'KY_THAU_PHU', id, me.userId);
      // M15-1: hủy chốt kỳ đã xuất → bản cũ CAN_HUY; chốt lại sinh bản mới với số lần thay đổi + 1.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'KY_THANH_TOAN', id, me.userId);
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: id, action: 'HUY_CHOT', projectId: before.projectId, userId: me.userId, before: { status: before.status, thuHoiTamUng: recoveries, giuLai: retained }, after: { status: 'DUOC_CHAP_NHAN', lyDo } });
    });
    return this.result(scoped, me, await getContractOr404(scoped, before.contractId), id);
  }

  /** Hủy kỳ chưa chốt (giữ bản ghi, không xóa). Chỉ hủy kỳ mới nhất để không làm lệch lũy kế các kỳ sau. */
  @Post('thanh-toan/ky/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.periodOr404(scoped, id);
    requirePermission(me, before.status === 'NHAP' ? 'THANH_TOAN_LAP' : 'THANH_TOAN_DUYET', before.projectId);
    this.step(before, 'HUY');
    const { lyDo } = parseInput(ReasonInput, body);
    await this.assertLatest(scoped, before, 'hủy');
    // M11-4: trả lại các khoản điều chỉnh theo thay đổi đã đưa vào kỳ bị hủy để đưa vào kỳ khác.
    await this.transition(scoped, me, before, 'HUY', { status: 'HUY', cancelReason: lyDo }, { lyDo }, async (tx) => {
      await releasePeriodChanges(tx, before.id);
      await cancelDocumentApproval(tx, me, 'KY_THANH_TOAN', before.id, lyDo); // M14-2b: hủy phiên duyệt đang dở (nếu có)
    });
    return this.result(scoped, me, await getContractOr404(scoped, before.contractId), id);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async periodOr404(scoped: ScopedPrisma, id: string): Promise<Period> {
    const period = zUuid.safeParse(id).success ? await scoped.paymentPeriod.findUnique({ where: { id } }) : null;
    if (!period) throw new NotFoundException('Không tìm thấy kỳ thanh toán.');
    return period;
  }

  /** GY-0042b: có quyền duyệt kỳ, hoặc kỳ đang chờ duyệt và đúng lượt theo bảng hạn mức (mẫu 368: Ban điều hành khu vực, Phòng Tổng hợp, Phòng Tài chính). */
  private async requireDecider(me: UserContext, period: Period): Promise<void> {
    if (can(me, 'THANH_TOAN_DUYET', period.projectId)) return;
    if (period.status === 'CHO_DUYET' && (await awaitsDecisionOf(this.prisma, me, 'KY_THANH_TOAN', period.id))) return;
    requirePermission(me, 'THANH_TOAN_DUYET', period.projectId);
  }

  private step(period: Period, action: PeriodAction): void {
    if (!nextStatus(period.status, action)) throw new ConflictException(`Kỳ thanh toán đang ở trạng thái ${period.status} nên không thực hiện được bước này.`);
  }

  private async assertLatest(scoped: ScopedPrisma, period: Period, verb: string): Promise<void> {
    const later = await scoped.paymentPeriod.findFirst({ where: { contractId: period.contractId, periodNo: { gt: period.periodNo }, status: { not: 'HUY' } }, select: { periodNo: true } });
    if (later) throw new ConflictException(`Hợp đồng đã có kỳ ${later.periodNo} sau kỳ này; chỉ ${verb} được kỳ mới nhất để không làm lệch lũy kế.`);
  }

  private async summaryOrThrow(scoped: ScopedPrisma, contract: Contract, id: string): Promise<PeriodSummary> {
    const summary = (await loadSummaries(scoped, contract)).get(id);
    if (!summary) throw new ConflictException('Không tính được tổng hợp của kỳ thanh toán.');
    return summary;
  }

  /** Lỗi của tổng hợp (vượt trần thanh toán, thu hồi vượt số dư, giá trị đề nghị âm): chặn — quy tắc hợp đồng. */
  private assertNoErrors(summary: PeriodSummary): void {
    if (summary.errors.length) throw new BadRequestException({ message: summary.overCeiling ? 'Kỳ thanh toán vượt trần thanh toán của hợp đồng.' : 'Tổng hợp kỳ thanh toán chưa hợp lệ.', chiTiet: summary.errors });
  }

  /** PL-21: chỉ chặn khi quy tắc là CHAN đã được pháp chế xác nhận; còn lại là cảnh báo, vẫn cho đi tiếp. */
  private async legalChecks(scoped: ScopedPrisma, contract: Contract, summary: PeriodSummary) {
    const checks = await fullRecoveryChecks(scoped, this.rules, contract, summary);
    if (blocks(checks)) throw new BadRequestException({ message: 'Kỳ thanh toán vi phạm quy tắc đã được pháp chế xác nhận (CHAN).', kiemTraPhapLy: checks });
    return checks;
  }

  private async sendBack(scoped: ScopedPrisma, me: UserContext, contract: Contract, before: Period, reason: string | null, branchDecision: ReturnType<typeof parseBranchDecision> = { branch: null, checklist: null }) {
    this.step(before, 'TRA_LAI');
    if (!reason) throw new BadRequestException('Trả lại kỳ thanh toán phải ghi lý do.');
    // M14-2b: kỳ đang chờ duyệt thì trả lại là quyết định của cấp đang chờ trong bộ luồng duyệt chung (đúng người duyệt được mới trả lại được).
    const decide = before.status === 'CHO_DUYET'
      ? async (tx: Tx) => { await decideDocumentApproval(tx, this.prisma, me, 'KY_THANH_TOAN', before.id, { decision: 'TRA_LAI', comment: reason, ...branchDecision, legacy: { info: periodDocInfo(before), submittedById: before.submittedById, submittedAt: before.submittedAt } }); }
      : null;
    await this.transition(scoped, me, before, 'TRA_LAI', { status: 'NHAP', summarySnapshot: Prisma.DbNull, proposedAmount: null, acceptedAmount: null, shortfallReason: null, approvedById: null, approvedAt: null, sentById: null, sentDate: null, returnReason: reason }, { lyDo: reason }, async (tx) => {
      if (decide) await decide(tx);
      await reopenPeriodChanges(tx, before.id);
    });
    return this.result(scoped, me, contract, before.id);
  }

  private async transition(scoped: ScopedPrisma, me: UserContext, before: Period, action: PeriodAction, data: Prisma.PaymentPeriodUncheckedUpdateInput & { status: Period['status'] }, auditAfter: Record<string, unknown> = {}, also?: (tx: Tx) => Promise<void>) {
    await scoped.$transaction(async (tx: Tx) => {
      // M15-3 (docs/51 mục M15.4): ghi giá trị được chấp nhận, hủy kỳ có ngày cuối kỳ trong tháng đã khóa thì không làm.
      if (action === 'CHAP_NHAN' || action === 'HUY') await assertPeriodsOpen(tx, [before.toDate], action === 'HUY' ? 'hủy' : 'ghi giá trị chấp nhận cho');
      await tx.paymentPeriod.update({ where: { id: before.id }, data });
      if (also) await also(tx);
      await writeAudit(tx, { entityType: 'PaymentPeriod', entityId: before.id, action, projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: data.status, ...auditAfter } });
    });
  }

  private manualOf(p: Period) {
    return { phatSinhDaDuyet: p.variationAmount, canCuPhatSinh: p.variationBasis, dieuChinhGia: p.priceAdjustmentAmount, canCuDieuChinhGia: p.priceAdjustmentBasis, thayDoiCanCuDieuChinhGiaId: p.priceAdjustmentChangeId, congThueGtgt: p.applyVat, thuHoiTamUngTay: p.manualRecoveryAmount, lyDoThuHoi: p.manualRecoveryReason, giuLaiTay: p.manualRetentionAmount, lyDoGiuLai: p.manualRetentionReason, mocDat: p.reachedMilestones };
  }

  /** Kết quả các bước của luồng: thông tin kỳ và tổng hợp (bảng dòng xem ở GET thanh-toan/ky/:id). Số tiền che theo quyền. */
  private async result(scoped: ScopedPrisma, me: UserContext, contract: Contract, id: string) {
    const period = await this.periodOr404(scoped, id);
    const canSee = canSeeContractPriceTotals(outputContextFor(me), contract);
    return {
      id: period.id, contractId: period.contractId, periodNo: period.periodNo, fromDate: period.fromDate, toDate: period.toDate, status: period.status, lockedAt: period.lockedAt,
      sentDate: period.sentDate, returnReason: period.returnReason, unlockReason: period.unlockReason, cancelReason: period.cancelReason,
      tongHop: canSee ? await summaryView(scoped, this.rules, contract, id) : null,
      ...(canSee ? {} : { daCheDonGia: true }),
    };
  }
}

/** M14-2b: thông tin kỳ thanh toán đưa cho bộ luồng duyệt chung (số tiền so hạn mức: giá trị đề nghị của kỳ). */
function periodDocInfo(p: { projectId: string; contractId: string; proposedAmount: bigint | null; createdById: string | null; periodNo: number }): DocInfo {
  return { projectId: p.projectId, contractId: p.contractId, amount: p.proposedAmount, days: null, creatorId: p.createdById, title: `Kỳ thanh toán số ${p.periodNo}` };
}

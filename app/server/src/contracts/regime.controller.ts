// PL-13, docs/40 mục 4.1: khối xác định quy định áp dụng cho hợp đồng; ràng buộc phát hành hồ sơ thanh toán;
// yêu cầu lập hóa đơn (chỗ giữ cho M5) KHÔNG bị chặn bởi khối này.
import { BadRequestException, Body, ConflictException, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zMoney } from '../common/validation.js';
import { FundingSource, RegimeChoice } from '../generated/prisma/enums.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { contractGates, suggestRegime } from '../legal/regime.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { getContractOr404 } from './contracts.controller.js';
import { today } from './versioning.js';

const RULE_CODE = 'PL-13-MOC-CHUYEN-TIEP';

const ProposeInput = z.object({
  nguonVon: z.enum(Object.values(FundingSource) as [FundingSource, ...FundingSource[]]).nullable().optional(),
  quyDinhChon: z.enum(Object.values(RegimeChoice) as [RegimeChoice, ...RegimeChoice[]]),
  dieuKhoanChuyenTiep: z.string().nullable().optional(),
  vanBanThoaThuan: z.string().nullable().optional(),
  canCu: z.string().min(1, 'Phải ghi căn cứ (văn bản hoặc thỏa thuận).'),
});

const InvoiceRequestInput = z.object({
  noiDung: z.string().min(1),
  soTien: zMoney.refine((v) => v > 0n, 'Số tiền phải lớn hơn 0.'),
});

@Controller('hop-dong/:id')
export class RegimeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  /** Khối xác định quy định áp dụng: nguồn vốn, các mốc, gợi ý (kèm quy tắc đã dùng), trạng thái. */
  @Get('quy-dinh-ap-dung')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const [project, pkg] = await Promise.all([
      scoped.project.findUnique({ where: { id: contract.projectId } }),
      contract.bidPackageId ? scoped.bidPackage.findUnique({ where: { id: contract.bidPackageId } }) : null,
    ]);
    const fundingSource = contract.regimeFundingSource ?? project?.fundingSource ?? null;
    const inputs = {
      fundingSource,
      hsmtApprovedDate: pkg?.hsmtApprovedDate ?? null,
      hsmtIssuedDate: pkg?.hsmtIssuedDate ?? null,
      bidClosingDate: pkg?.bidClosingDate ?? null,
      signedDate: contract.signedDate,
    };
    const rule = await this.rules.findRule(RULE_CODE, { date: today(), fundingSource });
    const cutoffText = (rule?.params as { mocChuyenTiep?: string } | null)?.mocChuyenTiep;
    const suggestion = cutoffText ? suggestRegime(inputs, new Date(`${cutoffText}T00:00:00.000Z`)) : null;
    return {
      trangThai: contract.regimeStatus,
      nguonVon: fundingSource,
      nguonVonLayTu: contract.regimeFundingSource ? 'HOP_DONG' : 'DU_AN',
      cacMoc: inputs,
      goiY: suggestion,
      quyTacDaDung: rule ? { ma: rule.code, phienBan: rule.version, trangThaiPhapLy: rule.legalStatus } : null,
      quyDinhChon: contract.regimeChoice,
      dieuKhoanChuyenTiep: contract.regimeTransitionClause,
      vanBanThoaThuan: contract.regimeAgreementDocument,
      canCu: contract.regimeBasis,
      nguoiDeXuatId: contract.regimeProposedById,
      nguoiXacNhanId: contract.regimeConfirmedById,
      ngayXacNhan: contract.regimeConfirmedAt,
      phamVi: 'Chỉ quy định về hợp đồng xây dựng. Hóa đơn, thuế, an toàn theo quy định hiệu lực tại ngày phát sinh nghĩa vụ.',
    };
  }

  /** Đề xuất quy định áp dụng (trạng thái DANG_XEM_XET). */
  @Put('quy-dinh-ap-dung')
  async propose(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await getContractOr404(scoped, id);
    if (!can(me, 'QUY_DINH_AP_DUNG_XAC_NHAN', before.projectId)) requirePermission(me, 'HOP_DONG_SUA', before.projectId);
    if (before.regimeStatus === 'DA_XAC_NHAN') {
      throw new ConflictException('Quy định áp dụng đã được xác nhận; muốn đổi phải có quyết định mới (lập lại đề xuất qua quản trị).');
    }
    const input = parseInput(ProposeInput, body);
    const current = await this.get(me, id);
    return scoped.$transaction(async (tx) => {
      const after = await tx.contract.update({
        where: { id },
        data: {
          regimeStatus: 'DANG_XEM_XET',
          regimeFundingSource: input.nguonVon === undefined ? before.regimeFundingSource : input.nguonVon,
          regimeChoice: input.quyDinhChon,
          regimeRuleCode: current.quyTacDaDung?.ma ?? null,
          regimeRuleVersion: current.quyTacDaDung?.phienBan ?? null,
          regimeTransitionClause: input.dieuKhoanChuyenTiep ?? null,
          regimeAgreementDocument: input.vanBanThoaThuan ?? null,
          regimeBasis: input.canCu,
          regimeProposedById: me.userId,
          regimeProposedAt: new Date(),
        },
      });
      await writeAudit(tx, { entityType: 'Contract', entityId: id, action: 'DE_XUAT_QUY_DINH_AP_DUNG', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Người có quyền (giám đốc dự án hoặc pháp chế) xác nhận; người đề xuất không tự xác nhận. */
  @Post('quy-dinh-ap-dung/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await getContractOr404(scoped, id);
    requirePermission(me, 'QUY_DINH_AP_DUNG_XAC_NHAN', before.projectId);
    if (before.regimeStatus !== 'DANG_XEM_XET' || !before.regimeChoice || !before.regimeBasis) {
      throw new BadRequestException('Cần có đề xuất quy định áp dụng (kèm căn cứ) trước khi xác nhận.');
    }
    requireDifferentApprover(before.regimeProposedById, me.userId);
    return scoped.$transaction(async (tx) => {
      const after = await tx.contract.update({
        where: { id },
        data: { regimeStatus: 'DA_XAC_NHAN', regimeConfirmedById: me.userId, regimeConfirmedAt: new Date() },
      });
      await writeAudit(tx, { entityType: 'Contract', entityId: id, action: 'XAC_NHAN_QUY_DINH_AP_DUNG', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /** Ràng buộc nghiệp vụ hiện tại của hợp đồng (M4, M5 đọc để quyết định). */
  @Get('rang-buoc')
  async gates(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const contract = await getContractOr404(this.prisma.forUser(me), id);
    return contractGates(contract);
  }

  /** Yêu cầu lập hóa đơn (chỗ giữ cho M5): không phụ thuộc quy định áp dụng của hợp đồng (PL-13, TC-PL-003). */
  @Post('yeu-cau-hoa-don')
  async requestInvoice(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    if (!can(me, 'TAM_UNG_SUA', contract.projectId)) requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const input = parseInput(InvoiceRequestInput, body);
    return scoped.invoiceRequest.create({
      data: { projectId: contract.projectId, contractId: id, description: input.noiDung, amount: input.soTien, createdById: me.userId },
    });
  }
}

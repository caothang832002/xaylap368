// PL-50, mục 4.11: quản lý bộ quy tắc pháp lý. Sửa = tạo phiên bản mới, không sửa đè.
// - Quyền QUY_TAC_PHAP_LY_SUA ở cấp công ty (pháp chế, quản trị).
// - Trạng thái PHAP_CHE_XAC_NHAN chỉ người có vai trò PHAP_CHE đặt được; ghi người và thời điểm xác nhận.
// - Cách xử lý CHAN chỉ khi PHAP_CHE_XAC_NHAN (kiểm ở đây và bằng ràng buộc CHECK trong CSDL).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate } from '../common/validation.js';
import { ContractDirection, FundingSource, LegalStatus, RuleAction } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { pickRule, validateRuleAction, type LegalRuleRow } from './rules.js';

const RuleBody = z.object({
  moTa: z.string().min(1),
  canCuVanBan: z.string().min(1),
  canCuDieu: z.string().nullable().optional(),
  canCuKhoan: z.string().nullable().optional(),
  canCuDiem: z.string().nullable().optional(),
  canCuPhuLuc: z.string().nullable().optional(),
  duongDanNguon: z.string().nullable().optional(),
  hieuLucTu: zDate,
  hieuLucDen: zDate.nullable().optional(),
  nguonVon: z.array(z.enum(Object.values(FundingSource) as [FundingSource, ...FundingSource[]])).default([]),
  chieuHopDong: z.array(z.enum(Object.values(ContractDirection) as [ContractDirection, ...ContractDirection[]])).default([]),
  loaiCongTrinh: z.array(z.string()).default([]),
  thamSo: z.record(z.string(), z.unknown()),
  cachXuLy: z.enum(Object.values(RuleAction) as [RuleAction, ...RuleAction[]]),
  trangThaiPhapLy: z.enum(Object.values(LegalStatus) as [LegalStatus, ...LegalStatus[]]),
  ghiChu: z.string().nullable().optional(),
});

const CreateBody = RuleBody.extend({ ma: z.string().regex(/^[A-Z0-9-]+$/, 'Mã quy tắc chỉ gồm chữ in hoa, số và dấu gạch.') });

@Controller('quy-tac-phap-ly')
export class LegalRulesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách quy tắc hiện hành; có `ngay`, `nguonVon` thì chỉ lấy quy tắc áp dụng. */
  @Get()
  async list(@Query('ngay') ngay?: string, @Query('nguonVon') nguonVon?: string) {
    const rules = (await this.prisma.legalRule.findMany({
      where: { supersededAt: null },
      orderBy: { code: 'asc' },
    })) as LegalRuleRow[];
    if (!ngay) return rules;
    const date = parseInput(zDate, ngay);
    const funding = (Object.values(FundingSource) as string[]).includes(nguonVon ?? '') ? (nguonVon as FundingSource) : null;
    return [...new Set(rules.map((r) => r.code))]
      .map((code) => pickRule(rules, code, { date, fundingSource: funding }))
      .filter((r) => r !== null);
  }

  /** Mọi phiên bản của một quy tắc, để giải thích kết quả kiểm tra cũ. */
  @Get(':ma/lich-su')
  history(@Param('ma') code: string) {
    return this.prisma.legalRule.findMany({ where: { code }, orderBy: { version: 'desc' } });
  }

  @Post()
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'QUY_TAC_PHAP_LY_SUA', null);
    const input = parseInput(CreateBody, body);
    if (await this.prisma.legalRule.findFirst({ where: { code: input.ma } })) {
      throw new ConflictException(`Quy tắc ${input.ma} đã có; hãy tạo phiên bản mới.`);
    }
    return this.save(me, input.ma, 1, input, null);
  }

  /** Sửa quy tắc: tạo phiên bản mới (số phiên bản + 1), đánh dấu phiên bản cũ đã bị thay thế. */
  @Post(':ma/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('ma') code: string, @Body() body: unknown) {
    requirePermission(me, 'QUY_TAC_PHAP_LY_SUA', null);
    const input = parseInput(RuleBody, body);
    const current = await this.prisma.legalRule.findFirst({ where: { code, supersededAt: null }, orderBy: { version: 'desc' } });
    if (!current) throw new NotFoundException(`Không tìm thấy quy tắc ${code}.`);
    return this.save(me, code, current.version + 1, input, current.id);
  }

  private async save(me: UserContext, code: string, version: number, input: z.infer<typeof RuleBody>, previousId: string | null) {
    const problem = validateRuleAction(input.cachXuLy, input.trangThaiPhapLy);
    if (problem) throw new BadRequestException(problem);
    const confirming = input.trangThaiPhapLy === 'PHAP_CHE_XAC_NHAN';
    if (confirming && !me.roles.some((r) => r.role === 'PHAP_CHE')) {
      throw new ForbiddenException('Chỉ cán bộ pháp chế được xác nhận quy tắc pháp lý (PHAP_CHE_XAC_NHAN).');
    }
    if (input.hieuLucDen && input.hieuLucDen < input.hieuLucTu) {
      throw new BadRequestException('Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.');
    }
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      if (previousId) await tx.legalRule.update({ where: { id: previousId }, data: { supersededAt: now } });
      const rule = await tx.legalRule.create({
        data: {
          code,
          version,
          description: input.moTa,
          basisDocument: input.canCuVanBan,
          basisArticle: input.canCuDieu ?? null,
          basisClause: input.canCuKhoan ?? null,
          basisPoint: input.canCuDiem ?? null,
          basisAppendix: input.canCuPhuLuc ?? null,
          sourceUrl: input.duongDanNguon ?? null,
          effectiveFrom: input.hieuLucTu,
          effectiveTo: input.hieuLucDen ?? null,
          fundingSources: input.nguonVon,
          directions: input.chieuHopDong,
          workTypes: input.loaiCongTrinh,
          params: input.thamSo as object,
          action: input.cachXuLy,
          legalStatus: input.trangThaiPhapLy,
          note: input.ghiChu ?? null,
          confirmedById: confirming ? me.userId : null,
          confirmedAt: confirming ? now : null,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'LegalRule',
        entityId: rule.id,
        action: previousId ? 'PHIEN_BAN_MOI' : 'TAO',
        projectId: null,
        userId: me.userId,
        after: rule,
      });
      return rule;
    });
  }
}

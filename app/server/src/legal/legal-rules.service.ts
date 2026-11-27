// PL-50, mục 4.11: đọc bộ quy tắc từ CSDL, ghi kết quả kiểm tra (lưu mã và phiên bản quy tắc đã dùng),
// nạp dữ liệu ban đầu khi bảng còn trống.
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { toAuditJson } from '../common/audit.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { INITIAL_RULES } from './initial-rules.js';
import { pickRule, type LegalRuleRow, type RuleCheck, type RuleContext } from './rules.js';

function day(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

@Injectable()
export class LegalRulesService implements OnModuleInit {
  private readonly logger = new Logger('QuyTacPhapLy');
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    const added = await this.seedInitialRules();
    if (added > 0) this.logger.log(`Đã nạp ${added} quy tắc pháp lý ban đầu (chỉ cảnh báo, chưa đối chiếu).`);
  }

  /** Nạp quy tắc ban đầu cho mã chưa có. Không đụng tới quy tắc đã có (kể cả đã được sửa). */
  async seedInitialRules(): Promise<number> {
    let added = 0;
    for (const rule of INITIAL_RULES) {
      const exists = await this.prisma.legalRule.findFirst({ where: { code: rule.code }, select: { id: true } });
      if (exists) continue;
      try {
        await this.prisma.legalRule.create({
          data: {
            code: rule.code,
            version: 1,
            description: rule.description,
            basisDocument: rule.basisDocument,
            basisArticle: rule.basisArticle,
            basisClause: rule.basisClause,
            basisAppendix: rule.basisAppendix,
            effectiveFrom: day(rule.effectiveFrom),
            fundingSources: rule.fundingSources,
            params: rule.params as object,
            action: 'CANH_BAO',
            legalStatus: rule.legalStatus ?? 'GPT_DE_XUAT',
            note: rule.note,
          },
        });
        added += 1;
      } catch (error) {
        // Hai tiến trình cùng nạp (ví dụ các tệp kiểm thử chạy song song): bản kia đã nạp, bỏ qua.
        if (!(error instanceof Error && /Unique constraint/i.test(error.message))) throw error;
      }
    }
    return added;
  }

  async currentRules(codes?: string[]): Promise<LegalRuleRow[]> {
    return this.prisma.legalRule.findMany({
      where: { supersededAt: null, ...(codes ? { code: { in: codes } } : {}) },
    }) as Promise<LegalRuleRow[]>;
  }

  async findRule(code: string, ctx: RuleContext): Promise<LegalRuleRow | null> {
    return pickRule(await this.currentRules([code]), code, ctx);
  }

  /** Lưu kết quả kiểm tra (bỏ qua KHONG_AP_DUNG), trả lại danh sách để hiển thị. */
  async record(
    scoped: ScopedPrisma,
    target: { projectId: string; entityType: string; entityId: string },
    checks: RuleCheck[],
    userId: string | null,
  ): Promise<RuleCheck[]> {
    for (const check of checks) {
      if (!check.rule) continue;
      await scoped.legalCheckResult.create({
        data: {
          projectId: target.projectId,
          entityType: target.entityType,
          entityId: target.entityId,
          ruleId: check.rule.id,
          ruleCode: check.rule.code,
          ruleVersion: check.rule.version,
          outcome: check.outcome,
          message: check.message,
          details: toAuditJson(check.details),
          checkedById: userId,
        },
      });
    }
    return checks;
  }
}

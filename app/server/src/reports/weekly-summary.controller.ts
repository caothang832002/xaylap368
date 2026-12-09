// Bản nháp tóm tắt báo cáo tuần cho chủ đầu tư / giám sát (PL-71, CHUA-DOI-CHIEU).
// Số liệu lấy từ báo cáo tuần TUAN_DU_AN đang có. Không có khóa AI thì dùng câu mẫu. Không tự gửi.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { troLyAiConfig } from '../command/attention.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { findReport } from './catalog/index.js';
import type { WeeklyProjectBlocks } from './catalog/weekly-project-calc.js';
import { REPORT_SETTING_KEY, reportConfigOf } from './report-config.js';
import { draftWeeklyNarrative } from './weekly-summary.js';

const DraftInput = z.object({
  tuan: z.string().trim().min(4).max(20).optional(),
  baoCaoId: zUuid.optional(),
});
const EditInput = z.object({
  vanBan: z.string().trim().min(1, 'Phải có nội dung tóm tắt.').max(20_000),
});

const EDITABLE = new Set(['CHUA_LAP', 'NHAP', 'TRA_LAI']);

@Controller()
export class WeeklySummaryController {
  constructor(private readonly prisma: PrismaService) {}

  /** Dựng bản nháp. Gửi `baoCaoId` thì lưu vào kỳ báo cáo (chỉ người lập, kỳ còn sửa được). Không gửi đi. */
  @Post('du-an/:projectId/bao-cao-tuan/tom-tat')
  async draft(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const project = await scoped.project.findUnique({ where: { id: projectId }, select: { name: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'DU_AN_XEM', projectId);
    const input = parseInput(DraftInput, body ?? {});
    const report = findReport('TUAN_DU_AN');
    if (!report) throw new NotFoundException('Không tìm thấy báo cáo tuần của dự án.');
    const stored = await this.prisma.appSetting.findUnique({ where: { key: REPORT_SETTING_KEY } });
    const config = reportConfigOf(stored?.value);
    const output = await report.chay(
      { prisma: this.prisma, scoped, me, config },
      { projectId, ...(input.tuan ? { tuan: input.tuan } : {}) },
    );
    const blocks = output.khoi as WeeklyProjectBlocks | undefined;
    if (!blocks?.tuan) throw new BadRequestException('Báo cáo tuần không trả được số liệu để tóm tắt.');
    const mau = draftWeeklyNarrative(blocks, project.name);
    const polished = await polishIfConfigured(this.prisma, projectId, mau);
    let daLuu = false;
    if (input.baoCaoId) {
      const row = await this.prisma.periodicReport.findFirst({ where: { id: input.baoCaoId, projectId } });
      if (!row) throw new NotFoundException('Không tìm thấy kỳ báo cáo của dự án này.');
      if (row.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập báo cáo mới lưu bản nháp tóm tắt.');
      if (!EDITABLE.has(row.status)) throw new ConflictException('Kỳ báo cáo đã nộp nên không ghi đè bản nháp. Hãy sửa nội dung trước khi gửi, hoặc nhờ trả lại.');
      await this.prisma.periodicReport.update({
        where: { id: row.id },
        data: { summaryDraft: polished.vanBan, summarySource: polished.nguon, summaryEditedAt: null },
      });
      await writeAudit(this.prisma, { entityType: 'PeriodicReport', entityId: row.id, action: 'TOM_TAT', projectId, userId: me.userId, after: { nguon: polished.nguon, daGui: false } });
      daLuu = true;
    }
    return {
      vanBan: polished.vanBan,
      nguon: polished.nguon,
      daGui: false,
      daLuu,
      tuan: blocks.tuan,
      ghiChu: polished.nguon === 'MAU'
        ? 'Chưa có khóa AI hoặc dự án chưa cho gửi dữ liệu ra ngoài: bản nháp viết theo mẫu từ số liệu báo cáo tuần.'
        : 'Bản nháp đã được trợ lý viết lại từ đúng số liệu báo cáo tuần. Vẫn phải đọc lại trước khi gửi.',
    };
  }

  /** Người lập sửa câu chữ. Không gửi. */
  @Put('bao-cao-dinh-ky/:id/tom-tat')
  async edit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy báo cáo.');
    const row = await this.prisma.periodicReport.findUnique({ where: { id } });
    if (!row?.projectId) throw new NotFoundException('Không tìm thấy báo cáo tuần của dự án.');
    requirePermission(me, 'DU_AN_XEM', row.projectId);
    if (row.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập báo cáo mới sửa bản nháp tóm tắt.');
    if (!EDITABLE.has(row.status)) throw new ConflictException('Kỳ báo cáo đã nộp nên không sửa bản nháp tóm tắt tại đây.');
    const input = parseInput(EditInput, body);
    await this.prisma.periodicReport.update({
      where: { id },
      data: { summaryDraft: input.vanBan, summarySource: 'SUA_TAY', summaryEditedAt: new Date() },
    });
    await writeAudit(this.prisma, { entityType: 'PeriodicReport', entityId: id, action: 'SUA_TOM_TAT', projectId: row.projectId, userId: me.userId, after: { nguon: 'SUA_TAY', daGui: false } });
    return { vanBan: input.vanBan, nguon: 'SUA_TAY', daGui: false };
  }
}

/** Cùng cửa với trợ lý: thiếu khóa, công ty chưa cho nhà cung cấp ngoài, hoặc dự án chưa bật gửi ra ngoài thì giữ câu mẫu. */
export async function polishIfConfigured(prisma: PrismaService, projectId: string, draft: string): Promise<{ vanBan: string; nguon: 'MAU' | 'TRO_LY' }> {
  const key = process.env.AI_TOM_TAT_API_KEY?.trim();
  const url = process.env.AI_TOM_TAT_URL?.trim();
  if (!key || !url) return { vanBan: draft, nguon: 'MAU' };
  if (!(await troLyAiConfig(prisma)).choPhepNhaCungCapNgoai) return { vanBan: draft, nguon: 'MAU' };
  const setting = await prisma.projectAiSetting.findUnique({ where: { projectId } });
  if (!setting?.allowExternal) return { vanBan: draft, nguon: 'MAU' };
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: `Viết lại đoạn sau bằng tiếng Việt, dễ hiểu cho chủ đầu tư. Không thêm số liệu, tên người hay sự việc không có trong đoạn:\n${draft}` }],
      }),
    });
    if (!response.ok) return { vanBan: draft, nguon: 'MAU' };
    const json = await response.json() as { vanBan?: string; choices?: { message?: { content?: string } }[] };
    const text = (json.vanBan ?? json.choices?.[0]?.message?.content ?? '').trim();
    if (!text) return { vanBan: draft, nguon: 'MAU' };
    return { vanBan: text, nguon: 'TRO_LY' };
  } catch {
    return { vanBan: draft, nguon: 'MAU' };
  }
}

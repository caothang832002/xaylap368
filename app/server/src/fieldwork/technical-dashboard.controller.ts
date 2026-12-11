// VC-5 (docs/74): API chỉ đọc của bảng điều hành hồ sơ kỹ thuật — máy chủ tính toàn bộ số liệu, giao diện chỉ hiện.
// - Phạm vi dự án: mọi truy vấn đi qua `prisma.forUser(me)`, người chỉ có vai trò ở dự án nào thì chỉ thấy số của dự án đó.
// - Tài khoản ngoài: đóng theo mặc định (không gắn @ExternalAllowed).
// - Tham số lọc: `duAnId` (tùy chọn, kiểm tra tồn tại trong phạm vi), `soTuan` (4..26, mặc định 8), `ngay` (mặc định hôm nay).
import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { projectOr404 } from './fieldwork-queries.js';
import {
  buildTechnicalDashboard,
  DEFAULT_TREND_WEEKS,
  MAX_TREND_WEEKS,
  MIN_TREND_WEEKS,
  type TechnicalDashboardResult,
} from './technical-dashboard.js';

const WeeksParam = z.coerce
  .number({ message: `Số tuần phải là số nguyên từ ${MIN_TREND_WEEKS} đến ${MAX_TREND_WEEKS}.` })
  .int(`Số tuần phải là số nguyên từ ${MIN_TREND_WEEKS} đến ${MAX_TREND_WEEKS}.`)
  .min(MIN_TREND_WEEKS, `Số tuần tối thiểu là ${MIN_TREND_WEEKS}.`)
  .max(MAX_TREND_WEEKS, `Số tuần tối đa là ${MAX_TREND_WEEKS}.`);

@Controller()
export class TechnicalDashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('bang-dieu-hanh-ky-thuat')
  async board(
    @CurrentUser() me: UserContext,
    @Query('duAnId') duAnId?: string,
    @Query('soTuan') soTuan?: string,
    @Query('ngay') ngay?: string,
  ): Promise<TechnicalDashboardResult> {
    const scoped = this.prisma.forUser(me);
    const projectFilter = duAnId?.trim() || null;
    if (projectFilter) await projectOr404(scoped, projectFilter);
    const weekCount = soTuan !== undefined && soTuan.trim() !== '' ? parseInput(WeeksParam, soTuan) : DEFAULT_TREND_WEEKS;
    const at = ngay !== undefined && ngay.trim() !== '' ? parseInput(zDate, ngay) : today();

    const whereProject = projectFilter ? { projectId: projectFilter } : {};

    const [projects, issues, rfis, submittals] = await Promise.all([
      scoped.project.findMany({
        where: projectFilter ? { id: projectFilter } : {},
        select: { id: true, code: true, name: true },
      }),
      scoped.siteIssue.findMany({
        where: whereProject,
        select: {
          id: true,
          projectId: true,
          number: true,
          title: true,
          kind: true,
          severity: true,
          status: true,
          location: true,
          wbsNodeId: true,
          responsibleName: true,
          responsiblePartnerId: true,
          dueDate: true,
          createdAt: true,
          closedAt: true,
        },
      }),
      scoped.rfi.findMany({
        where: whereProject,
        select: {
          id: true,
          projectId: true,
          number: true,
          subject: true,
          status: true,
          location: true,
          wbsNodeId: true,
          assigneeName: true,
          dueDate: true,
          costImpact: true,
          scheduleImpact: true,
          createdAt: true,
          closedAt: true,
        },
      }),
      scoped.submittal.findMany({
        where: whereProject,
        select: {
          id: true,
          projectId: true,
          number: true,
          title: true,
          kind: true,
          status: true,
          recipientName: true,
          recipientPartnerId: true,
          wbsNodeId: true,
          createdAt: true,
          rounds: {
            orderBy: { round: 'desc' },
            take: 1,
            select: { dueDate: true, respondedAt: true },
          },
        },
      }),
    ]);

    const wbsIds = [
      ...new Set(
        [
          ...issues.map((i) => i.wbsNodeId),
          ...rfis.map((r) => r.wbsNodeId),
          ...submittals.map((s) => s.wbsNodeId),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];
    const partnerIds = [
      ...new Set(
        [
          ...issues.map((i) => i.responsiblePartnerId),
          ...submittals.map((s) => s.recipientPartnerId),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];

    const [wbsNodes, partners] = await Promise.all([
      wbsIds.length > 0
        ? scoped.wbsNode.findMany({
            where: { id: { in: wbsIds } },
            select: { id: true, projectId: true, code: true, name: true, chainageFromM: true, chainageToM: true },
          })
        : Promise.resolve([]),
      partnerIds.length > 0
        ? this.prisma.partner.findMany({
            where: { id: { in: partnerIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
    ]);

    return buildTechnicalDashboard({
      at,
      duAnId: projectFilter,
      weekCount,
      projects,
      wbsNodes,
      partnerNames: new Map(partners.map((p) => [p.id, p.name])),
      issues,
      rfis,
      submittals: submittals.map((s) => ({
        id: s.id,
        projectId: s.projectId,
        number: s.number,
        title: s.title,
        kind: s.kind,
        status: s.status,
        recipientName: s.recipientName,
        recipientPartnerId: s.recipientPartnerId,
        wbsNodeId: s.wbsNodeId,
        createdAt: s.createdAt,
        latestRoundDueDate: s.rounds[0]?.dueDate ?? null,
        latestRoundRespondedAt: s.rounds[0]?.respondedAt ?? null,
      })),
    });
  }
}

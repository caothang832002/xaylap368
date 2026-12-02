// M25-3 (docs/58 mục B.5, B.6; kiểm thử B.9 số 5):
// Bộ điều khiển bảng ghép nhận – giao (SubcontractLineMapping):
// - GET  /du-an/:projectId/ghep-giao-nhan?hopDongGiaoThauId=&hopDongNhanThauId= : danh sách bản ghép đã xác nhận.
// - POST /du-an/:projectId/ghep-giao-nhan/goi-y : gợi ý ghép theo dòng cha, mã hiệu, tên gần đúng (KHÔNG tự lưu).
// - PUT  /du-an/:projectId/ghep-giao-nhan : xác nhận lập mới hoặc sửa một dòng ghép (quyền GHEP_GIAO_NHAN_SUA).
// - DELETE /ghep-giao-nhan/:id : bỏ một dòng ghép (quyền GHEP_GIAO_NHAN_SUA).
// Không gắn @ExternalAllowed: tài khoản ngoài bị chặn từ cổng AuthGuard (403).

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { effectiveVersionAt, today } from '../contracts/versioning.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  decimalToScaled,
  DEFAULT_CONVERSION_FACTOR,
  formatConversionFactor,
  parseConversionFactor,
  suggestSubcontractMappings,
} from './subcontract-mapping-calc.js';

const zFactor = z
  .union([z.string(), z.number()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return DEFAULT_CONVERSION_FACTOR;
    const scaled = parseConversionFactor(value);
    if (scaled === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Hệ số quy đổi phải là số lớn hơn 0, tối đa 4 chữ số lẻ (ví dụ 1 hoặc 0.5).',
      });
      return z.NEVER;
    }
    return scaled;
  });

const SuggestBody = z.object({
  hopDongGiaoThauId: zUuid,
  hopDongNhanThauId: zUuid.nullable().optional(),
});

const UpsertMappingBody = z.object({
  hopDongGiaoThauId: zUuid,
  dongGiaoThauKey: zUuid,
  hopDongNhanThauId: zUuid,
  dongNhanThauKey: zUuid,
  heSoQuyDoi: zFactor,
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

function mappingView(row: {
  id: string;
  projectId: string;
  subcontractId: string;
  subcontractLineKey: string;
  mainContractId: string;
  mainLineKey: string;
  conversionFactor: { toFixed(digits: number): string };
  note: string | null;
  confirmedById: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    projectId: row.projectId,
    subcontractId: row.subcontractId,
    subcontractLineKey: row.subcontractLineKey,
    mainContractId: row.mainContractId,
    mainLineKey: row.mainLineKey,
    heSoQuyDoi: formatConversionFactor(decimalToScaled(row.conversionFactor)),
    ghiChu: row.note,
    xacNhanBoiId: row.confirmedById,
    taoLuc: row.createdAt,
    capNhatLuc: row.updatedAt,
  };
}

/** Phiên bản BOQ dùng để đối chiếu: ưu tiên phiên bản hiệu lực tại ngày, nếu chưa có thì lấy phiên bản mới nhất chưa hủy. */
export async function resolveBoqVersionForMapping(scoped: ScopedPrisma, contractId: string, at: Date = today()) {
  const effective = await effectiveVersionAt(scoped, contractId, at);
  if (effective) return effective;
  return scoped.contractVersion.findFirst({
    where: { contractId, status: { not: 'HUY' } },
    orderBy: { seq: 'desc' },
  });
}

@Controller()
export class SubcontractMappingsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách các dòng BOQ đã được xác nhận ghép nhận – giao của dự án (có thể lọc theo hợp đồng giao thầu / nhận thầu). */
  @Get('du-an/:projectId/ghep-giao-nhan')
  async list(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('hopDongGiaoThauId') subcontractId?: string,
    @Query('hopDongNhanThauId') mainContractId?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await this.requireProject(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);

    if (subcontractId && !zUuid.safeParse(subcontractId).success) {
      throw new BadRequestException('Mã hợp đồng giao thầu không hợp lệ.');
    }
    if (mainContractId && !zUuid.safeParse(mainContractId).success) {
      throw new BadRequestException('Mã hợp đồng nhận thầu không hợp lệ.');
    }

    const rows = await scoped.subcontractLineMapping.findMany({
      where: {
        projectId,
        ...(subcontractId ? { subcontractId } : {}),
        ...(mainContractId ? { mainContractId } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mappingView);
  }

  /**
   * Gợi ý ghép dòng BOQ giao thầu chưa ghép với dòng BOQ nhận thầu theo dòng cha, mã hiệu hoặc tên gần đúng.
   * CHỈ trả danh sách gợi ý — không tự ghi xuống cơ sở dữ liệu khi người dùng chưa xác nhận (B.9 số 5).
   */
  @Post('du-an/:projectId/ghep-giao-nhan/goi-y')
  async suggest(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.requireProject(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);

    const input = parseInput(SuggestBody, body ?? {});
    const subContract = await this.requireContract(scoped, projectId, input.hopDongGiaoThauId, 'GIAO_THAU');

    let mainContractId = input.hopDongNhanThauId ?? subContract.parentContractId ?? null;
    if (!mainContractId) {
      const mains = await scoped.contract.findMany({
        where: { projectId, direction: 'NHAN_THAU' },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (mains.length === 1) mainContractId = mains[0].id;
      else throw new BadRequestException('Cần chọn hợp đồng nhận thầu để gợi ý ghép.');
    }
    const mainContract = await this.requireContract(scoped, projectId, mainContractId, 'NHAN_THAU');

    const [subVersion, mainVersion, saved] = await Promise.all([
      resolveBoqVersionForMapping(scoped, subContract.id),
      resolveBoqVersionForMapping(scoped, mainContract.id),
      scoped.subcontractLineMapping.findMany({
        where: { projectId, subcontractId: subContract.id },
        select: { subcontractLineKey: true },
      }),
    ]);

    const [subLines, mainLines] = await Promise.all([
      subVersion
        ? scoped.boqLine.findMany({
            where: { versionId: subVersion.id },
            select: { lineKey: true, code: true, description: true, unit: true, parentLineKey: true },
            orderBy: { sortOrder: 'asc' },
          })
        : Promise.resolve([]),
      mainVersion
        ? scoped.boqLine.findMany({
            where: { versionId: mainVersion.id },
            select: { lineKey: true, code: true, description: true, unit: true },
            orderBy: { sortOrder: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const alreadyMapped = new Set(saved.map((s) => s.subcontractLineKey));
    const goiY = suggestSubcontractMappings(subLines, mainLines, alreadyMapped);

    return {
      hopDongGiaoThauId: subContract.id,
      hopDongNhanThauId: mainContract.id,
      daLuu: false,
      goiY,
    };
  }

  /** Xác nhận lưu mới hoặc cập nhật một dòng ghép nhận – giao (yêu cầu quyền GHEP_GIAO_NHAN_SUA). */
  @Put('du-an/:projectId/ghep-giao-nhan')
  async upsert(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.requireProject(scoped, projectId);
    requirePermission(me, 'GHEP_GIAO_NHAN_SUA', projectId);

    const input = parseInput(UpsertMappingBody, body ?? {});
    const [subContract, mainContract] = await Promise.all([
      this.requireContract(scoped, projectId, input.hopDongGiaoThauId, 'GIAO_THAU'),
      this.requireContract(scoped, projectId, input.hopDongNhanThauId, 'NHAN_THAU'),
    ]);

    const [subLine, mainLine] = await Promise.all([
      scoped.boqLine.findFirst({
        where: {
          contractId: subContract.id,
          lineKey: input.dongGiaoThauKey,
          version: { status: { not: 'HUY' } },
        },
        select: { lineKey: true },
      }),
      scoped.boqLine.findFirst({
        where: {
          contractId: mainContract.id,
          lineKey: input.dongNhanThauKey,
          version: { status: { not: 'HUY' } },
        },
        select: { lineKey: true },
      }),
    ]);

    if (!subLine) {
      throw new BadRequestException('Dòng BOQ giao thầu không tồn tại trong hợp đồng giao thầu đã chọn.');
    }
    if (!mainLine) {
      throw new BadRequestException('Dòng BOQ nhận thầu không tồn tại trong hợp đồng nhận thầu đã chọn.');
    }

    const factorText = formatQuantity(input.heSoQuyDoi);
    const saved = await scoped.$transaction(async (tx) => {
      const before = await tx.subcontractLineMapping.findUnique({
        where: {
          subcontractId_subcontractLineKey: {
            subcontractId: subContract.id,
            subcontractLineKey: input.dongGiaoThauKey,
          },
        },
      });
      const row = before
        ? await tx.subcontractLineMapping.update({
            where: { id: before.id },
            data: {
              mainContractId: mainContract.id,
              mainLineKey: input.dongNhanThauKey,
              conversionFactor: factorText,
              note: input.ghiChu === undefined ? before.note : input.ghiChu || null,
              confirmedById: me.userId,
            },
          })
        : await tx.subcontractLineMapping.create({
            data: {
              projectId,
              subcontractId: subContract.id,
              subcontractLineKey: input.dongGiaoThauKey,
              mainContractId: mainContract.id,
              mainLineKey: input.dongNhanThauKey,
              conversionFactor: factorText,
              note: input.ghiChu || null,
              confirmedById: me.userId,
            },
          });

      await writeAudit(tx, {
        entityType: 'SubcontractLineMapping',
        entityId: row.id,
        action: before ? 'SUA' : 'LAP',
        projectId,
        userId: me.userId,
        before: before ?? undefined,
        after: row,
      });
      return row;
    });

    return mappingView(saved);
  }

  /** Bỏ một dòng ghép đã xác nhận (yêu cầu quyền GHEP_GIAO_NHAN_SUA). */
  @Delete('ghep-giao-nhan/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const existing = zUuid.safeParse(id).success
      ? await scoped.subcontractLineMapping.findUnique({ where: { id } })
      : null;
    if (!existing) throw new NotFoundException('Không tìm thấy dòng ghép nhận – giao.');
    requirePermission(me, 'GHEP_GIAO_NHAN_SUA', existing.projectId);

    await scoped.$transaction(async (tx) => {
      await tx.subcontractLineMapping.delete({ where: { id: existing.id } });
      await writeAudit(tx, {
        entityType: 'SubcontractLineMapping',
        entityId: existing.id,
        action: 'XOA',
        projectId: existing.projectId,
        userId: me.userId,
        before: existing,
      });
    });

    return { daXoa: true, id: existing.id };
  }

  private async requireProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success
      ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } })
      : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }

  private async requireContract(
    scoped: ScopedPrisma,
    projectId: string,
    contractId: string,
    expectedDirection: 'NHAN_THAU' | 'GIAO_THAU',
  ) {
    const contract = await scoped.contract.findFirst({
      where: { id: contractId, projectId },
      select: { id: true, projectId: true, direction: true, parentContractId: true, number: true },
    });
    if (!contract) {
      throw new NotFoundException(
        expectedDirection === 'GIAO_THAU'
          ? 'Không tìm thấy hợp đồng giao thầu trong dự án.'
          : 'Không tìm thấy hợp đồng nhận thầu trong dự án.',
      );
    }
    if (contract.direction !== expectedDirection) {
      throw new BadRequestException(
        expectedDirection === 'GIAO_THAU'
          ? 'Hợp đồng được chọn không phải hợp đồng giao thầu.'
          : 'Hợp đồng được chọn không phải hợp đồng nhận thầu.',
      );
    }
    return contract;
  }
}

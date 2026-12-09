// ORG-03: cây hạng mục (WBS) với khóa ổn định. Đổi tên, đổi mã hiển thị không đổi khóa (id).
// Mã chỉ cần duy nhất trong cùng nút cha: hai cầu cùng có trụ T12 là hai cấu kiện riêng.
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { BEN_GIAM_SAT, ExternalAllowed } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { WbsKind } from '../generated/prisma/enums.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { formatChainage, parseChainage } from './chainage.js';

const zChainage = z
  .string()
  .transform((value, ctx) => {
    const metres = parseChainage(value);
    if (metres === null) {
      ctx.addIssue({ code: 'custom', message: 'Lý trình phải có dạng Km1+250.' });
      return z.NEVER;
    }
    return metres;
  })
  .nullable()
  .optional();

const CreateInput = z.object({
  nutChaId: zUuid.nullable().optional(),
  ma: z.string().min(1).max(50),
  ten: z.string().min(1),
  loai: z.enum(Object.values(WbsKind) as [WbsKind, ...WbsKind[]]),
  lyTrinhTu: zChainage,
  lyTrinhDen: zChainage,
  thuTu: z.number().int().optional(),
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
});

const UpdateInput = z.object({
  ma: z.string().min(1).max(50).optional(),
  ten: z.string().min(1).optional(),
  lyTrinhTu: zChainage,
  lyTrinhDen: zChainage,
  thuTu: z.number().int().optional(),
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
});

interface WbsRow {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  kind: WbsKind;
  chainageFromM: number | null;
  chainageToM: number | null;
  sortOrder: number;
  stateIdCode?: string | null;
}

export interface WbsTreeNode extends WbsRow {
  lyTrinh: string | null;
  children: WbsTreeNode[];
}

export function buildWbsTree(rows: WbsRow[]): WbsTreeNode[] {
  const nodes = new Map<string, WbsTreeNode>();
  for (const row of rows) {
    const range =
      row.chainageFromM === null
        ? null
        : row.chainageToM === null || row.chainageToM === row.chainageFromM
          ? formatChainage(row.chainageFromM)
          : `${formatChainage(row.chainageFromM)} – ${formatChainage(row.chainageToM)}`;
    nodes.set(row.id, { ...row, lyTrinh: range, children: [] });
  }
  const roots: WbsTreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: WbsTreeNode[]) => {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, 'vi', { numeric: true }));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

@Controller()
export class WbsController {
  constructor(private readonly prisma: PrismaService) {}

  // M8-8 (docs/46 mục M8): tư vấn giám sát, chủ đầu tư ĐỌC cây hạng mục của dự án được mời, để nhật ký, biên bản nghiệm thu,
  // đề trình hiện đúng tên hạng mục. Cây chỉ có mã, tên, loại, lý trình — không có khối lượng, đơn giá. Dự án khác: lớp lọc
  // phạm vi trả "không tìm thấy". Thầu phụ không được mở. Thêm, sửa hạng mục vẫn đóng với tài khoản ngoài.
  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('du-an/:projectId/hang-muc')
  async tree(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const rows = await scoped.wbsNode.findMany({ where: { projectId } });
    return buildWbsTree(rows);
  }

  @Post('du-an/:projectId/hang-muc')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'DU_AN_SUA', projectId);
    const input = parseInput(CreateInput, body);
    const parentId = input.nutChaId ?? null;
    if (parentId) {
      const parent = await scoped.wbsNode.findUnique({ where: { id: parentId } });
      if (!parent || parent.projectId !== projectId) throw new BadRequestException('Nút cha không thuộc dự án này.');
    }
    this.assertChainage(input.lyTrinhTu ?? null, input.lyTrinhDen ?? null);
    await this.assertCodeFree(scoped, projectId, parentId, input.ma, null);
    const node = await scoped.wbsNode.create({
      data: {
        projectId,
        parentId,
        code: input.ma,
        name: input.ten,
        kind: input.loai,
        chainageFromM: input.lyTrinhTu ?? null,
        chainageToM: input.lyTrinhDen ?? null,
        sortOrder: input.thuTu ?? 0,
        stateIdCode: input.maDinhDanhQuocGia || null,
      },
    });
    return node;
  }

  /** Sửa tên, mã hiển thị, lý trình. Khóa (id) không bao giờ đổi. */
  @Patch('hang-muc/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const node = zUuid.safeParse(id).success ? await scoped.wbsNode.findUnique({ where: { id } }) : null;
    if (!node) throw new NotFoundException('Không tìm thấy hạng mục.');
    requirePermission(me, 'DU_AN_SUA', node.projectId);
    const input = parseInput(UpdateInput, body);
    if (input.ma && input.ma !== node.code) {
      await this.assertCodeFree(scoped, node.projectId, node.parentId, input.ma, node.id);
    }
    const from = input.lyTrinhTu === undefined ? node.chainageFromM : input.lyTrinhTu;
    const to = input.lyTrinhDen === undefined ? node.chainageToM : input.lyTrinhDen;
    this.assertChainage(from, to);
    const updated = await scoped.wbsNode.update({
      where: { id },
      data: {
        code: input.ma, name: input.ten, chainageFromM: from, chainageToM: to, sortOrder: input.thuTu,
        ...(input.maDinhDanhQuocGia !== undefined ? { stateIdCode: input.maDinhDanhQuocGia || null } : {}),
      },
    });
    await writeAudit(scoped, {
      entityType: 'WbsNode',
      entityId: id,
      action: 'SUA',
      projectId: node.projectId,
      userId: me.userId,
      before: node,
      after: updated,
    });
    return updated;
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success
      ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } })
      : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private assertChainage(from: number | null, to: number | null) {
    if (from !== null && to !== null && to < from) {
      throw new BadRequestException('Lý trình cuối phải lớn hơn hoặc bằng lý trình đầu.');
    }
  }

  /** Mã duy nhất trong cùng nút cha (CSDL đã có ràng buộc; nút gốc có parentId trống nên kiểm thêm ở đây). */
  private async assertCodeFree(
    scoped: ScopedPrisma,
    projectId: string,
    parentId: string | null,
    code: string,
    exceptId: string | null,
  ) {
    const clash = await scoped.wbsNode.findFirst({
      where: { projectId, parentId, code, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`Mã "${code}" đã có trong cùng nút cha.`);
  }
}

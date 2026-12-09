// ORG-02: đối tác. Một đối tác nhiều vai trò. Trùng mã số thuế thì gợi ý hợp nhất.
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PartnerRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { partnerVisible, visiblePartnerIds } from './partner-visibility.js';

const zRoles = z.array(z.enum(Object.values(PartnerRole) as [PartnerRole, ...PartnerRole[]])).min(1);

/** Mã số thuế Việt Nam: 10 số, hoặc 10 số + "-" + 3 số (chi nhánh). */
const zTaxCode = z.string().regex(/^\d{10}(-\d{3})?$/, 'Mã số thuế phải gồm 10 số hoặc 10 số kèm -xxx.');

const CreateInput = z.object({
  ma: z.string().min(1).max(50),
  ten: z.string().min(1),
  maSoThue: zTaxCode.nullable().optional(),
  vaiTro: zRoles,
  laPhapNhan368: z.boolean().optional(),
  diaChi: z.string().optional(),
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
  /** Vẫn tạo mới dù trùng mã số thuế (ví dụ hai pháp nhân dùng chung mã cũ). */
  boQuaTrungMaSoThue: z.boolean().optional(),
});

const UpdateInput = z.object({
  ten: z.string().min(1).optional(),
  vaiTro: zRoles.optional(),
  diaChi: z.string().nullable().optional(),
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
});

const MergeInput = z.object({ hopNhatVaoId: zUuid });

@Controller('doi-tac')
export class PartnersController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách đối tác người dùng được thấy (mục 5). */
  @Get()
  async list(@CurrentUser() me: UserContext, @Query('vaiTro') role?: string) {
    const visible = await visiblePartnerIds(this.prisma, me);
    const roleFilter = role && (Object.values(PartnerRole) as string[]).includes(role) ? (role as PartnerRole) : null;
    return this.prisma.partner.findMany({
      where: {
        mergedIntoId: null,
        ...(visible === 'ALL' ? {} : { id: { in: [...visible] } }),
        ...(roleFilter ? { roles: { has: roleFilter } } : {}),
      },
      orderBy: { code: 'asc' },
    });
  }

  /** Tra cứu đúng một mã số thuế, cho người lập hợp đồng gắn đối tác mới vào dự án. */
  @Get('tra-cuu')
  async lookup(@CurrentUser() me: UserContext, @Query('maSoThue') taxCode?: string) {
    if (!canAnywhere(me, 'DANH_MUC_SUA') && !canAnywhere(me, 'HOP_DONG_SUA')) {
      throw new ForbiddenException('Bạn không có quyền tra cứu đối tác.');
    }
    const code = parseInput(zTaxCode, taxCode ?? '');
    return this.prisma.partner.findMany({
      where: { taxCode: code, mergedIntoId: null },
      select: { id: true, code: true, name: true, taxCode: true, roles: true },
    });
  }

  /** Nhóm đối tác trùng mã số thuế, gợi ý hợp nhất. */
  @Get('goi-y-hop-nhat')
  async mergeSuggestions(@CurrentUser() me: UserContext) {
    if (!can(me, 'DANH_MUC_SUA', null)) throw new ForbiddenException('Chỉ quản trị danh mục xem được gợi ý hợp nhất.');
    const groups = await this.prisma.partner.groupBy({
      by: ['taxCode'],
      where: { taxCode: { not: null }, mergedIntoId: null },
      _count: { _all: true },
      having: { taxCode: { _count: { gt: 1 } } },
    });
    const taxCodes = groups.map((g) => g.taxCode).filter((c): c is string => c !== null);
    const partners = await this.prisma.partner.findMany({
      where: { taxCode: { in: taxCodes }, mergedIntoId: null },
      orderBy: { createdAt: 'asc' },
    });
    return taxCodes.map((taxCode) => ({ maSoThue: taxCode, doiTac: partners.filter((p) => p.taxCode === taxCode) }));
  }

  @Get(':id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const partner = zUuid.safeParse(id).success ? await this.prisma.partner.findUnique({ where: { id } }) : null;
    if (!partner || !partnerVisible(await visiblePartnerIds(this.prisma, me), partner.id)) {
      throw new NotFoundException('Không tìm thấy đối tác.');
    }
    return partner;
  }

  @Post()
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(CreateInput, body);
    if (input.laPhapNhan368 && !can(me, 'DANH_MUC_SUA', null)) {
      throw new ForbiddenException('Chỉ quản trị danh mục được đánh dấu pháp nhân 368.');
    }
    if (input.maSoThue && !input.boQuaTrungMaSoThue) {
      const duplicates = await this.prisma.partner.findMany({
        where: { taxCode: input.maSoThue, mergedIntoId: null },
        select: { id: true, code: true, name: true, roles: true },
      });
      if (duplicates.length > 0) {
        throw new ConflictException({
          message: 'Đã có đối tác cùng mã số thuế. Nên thêm vai trò cho đối tác có sẵn thay vì tạo mới.',
          goiYHopNhat: duplicates,
        });
      }
    }
    return this.prisma.partner.create({
      data: {
        code: input.ma,
        name: input.ten,
        taxCode: input.maSoThue ?? null,
        roles: [...new Set(input.vaiTro)],
        isInternal: input.laPhapNhan368 ?? false,
        address: input.diaChi,
        stateIdCode: input.maDinhDanhQuocGia || null,
      },
    });
  }

  @Patch(':id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(UpdateInput, body);
    await this.get(me, id);
    return this.prisma.partner.update({
      where: { id },
      data: {
        name: input.ten, roles: input.vaiTro ? [...new Set(input.vaiTro)] : undefined, address: input.diaChi,
        ...(input.maDinhDanhQuocGia !== undefined ? { stateIdCode: input.maDinhDanhQuocGia || null } : {}),
      },
    });
  }

  /**
   * Hợp nhất đối tác `id` vào đối tác `hopNhatVaoId`: chuyển mọi tham chiếu, gộp vai trò,
   * giữ bản ghi cũ với mergedIntoId (không xóa, để truy vết).
   */
  @Post(':id/hop-nhat')
  async merge(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!can(me, 'DANH_MUC_SUA', null)) throw new ForbiddenException('Chỉ quản trị danh mục được hợp nhất đối tác.');
    const { hopNhatVaoId: targetId } = parseInput(MergeInput, body);
    if (targetId === id) throw new ConflictException('Không thể hợp nhất đối tác vào chính nó.');
    return this.prisma.$transaction(async (tx) => {
      const [source, target] = await Promise.all([
        tx.partner.findUnique({ where: { id } }),
        tx.partner.findUnique({ where: { id: targetId } }),
      ]);
      if (!source || !target || source.mergedIntoId || target.mergedIntoId) {
        throw new NotFoundException('Không tìm thấy đối tác cần hợp nhất.');
      }
      await mergePartnerReferences(tx, id, targetId);
      const merged = await tx.partner.update({
        where: { id: targetId },
        data: {
          roles: [...new Set([...target.roles, ...source.roles])],
          isInternal: target.isInternal || source.isInternal,
        },
      });
      await tx.partner.update({ where: { id }, data: { mergedIntoId: targetId } });
      await writeAudit(tx, {
        entityType: 'Partner',
        entityId: id,
        action: 'HOP_NHAT',
        projectId: null,
        userId: me.userId,
        before: source,
        after: { mergedIntoId: targetId },
      });
      return merged;
    });
  }

  private requireEditor(me: UserContext) {
    if (!canAnywhere(me, 'DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục đối tác.');
  }
}

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

/**
 * Mọi cột tham chiếu đối tác: [tên bảng trong Prisma client, cột]. Bảng mới có cột đối tác thì bổ sung ở đây;
 * bài kiểm thử tests/server/org-partners.test.ts soát danh sách này theo schema.prisma.
 */
export const PARTNER_REFERENCES: readonly (readonly [string, string])[] = [
  ['project', 'investorId'],
  ['project', 'pmuId'],
  ['project', 'supervisorId'],
  ['contract', 'partyAId'],
  ['contract', 'partyBId'],
  ['jvMember', 'partnerId'],
  ['guarantee', 'bankId'],
  ['guarantee', 'beneficiaryId'],
  ['bankCreditLine', 'bankId'],
  // M8-2: tài khoản ngoài đại diện đối tác — hợp nhất đối tác thì tài khoản đi theo đối tác đích.
  ['user', 'partnerId'],
];

type UpdateManyDelegate = { updateMany(args: { where: object; data: object }): Promise<unknown> };

/** Chuyển mọi cột tham chiếu đối tác sang đối tác đích. */
async function mergePartnerReferences(tx: Tx, fromId: string, toId: string): Promise<void> {
  for (const [model, field] of PARTNER_REFERENCES) {
    const delegate = (tx as unknown as Record<string, UpdateManyDelegate>)[model];
    await delegate.updateMany({ where: { [field]: fromId }, data: { [field]: toId } });
  }
}

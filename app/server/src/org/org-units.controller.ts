// ORG-01: đơn vị (pháp nhân, chi nhánh, phòng, ban chỉ huy), có ngày hiệu lực.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { OrgUnitType } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CreateInput = z.object({
  ma: z.string().min(1).max(50),
  ten: z.string().min(1),
  loai: z.enum(Object.values(OrgUnitType) as [OrgUnitType, ...OrgUnitType[]]),
  donViChaId: zUuid.nullable().optional(),
  hieuLucTu: zDate,
  hieuLucDen: zDate.nullable().optional(),
});

const UpdateInput = z.object({
  ten: z.string().min(1).optional(),
  hieuLucDen: zDate.nullable().optional(),
});

@Controller('don-vi')
export class OrgUnitsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách đơn vị; có `ngay` thì chỉ lấy đơn vị còn hiệu lực tại ngày đó. */
  @Get()
  list(@Query('ngay') ngay?: string) {
    const date = ngay ? parseInput(zDate, ngay) : null;
    return this.prisma.orgUnit.findMany({
      where: date
        ? { validFrom: { lte: date }, OR: [{ validTo: null }, { validTo: { gte: date } }] }
        : undefined,
      orderBy: { code: 'asc' },
    });
  }

  @Post()
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(CreateInput, body);
    if (input.hieuLucDen && input.hieuLucDen < input.hieuLucTu) {
      throw new BadRequestException('Ngày hết hiệu lực phải sau ngày bắt đầu hiệu lực.');
    }
    return this.prisma.orgUnit.create({
      data: {
        code: input.ma,
        name: input.ten,
        type: input.loai,
        parentId: input.donViChaId ?? null,
        validFrom: input.hieuLucTu,
        validTo: input.hieuLucDen ?? null,
      },
    });
  }

  @Patch(':id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(UpdateInput, body);
    const unit = zUuid.safeParse(id).success ? await this.prisma.orgUnit.findUnique({ where: { id } }) : null;
    if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
    return this.prisma.orgUnit.update({
      where: { id },
      data: { name: input.ten, validTo: input.hieuLucDen },
    });
  }

  private requireEditor(me: UserContext) {
    if (!canAnywhere(me, 'DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục đơn vị.');
  }
}

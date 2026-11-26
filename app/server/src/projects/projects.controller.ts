// Dự án (bản tối thiểu ở việc 2). Đọc qua lớp lọc phạm vi dùng chung (IAM-01, docs/40 mục 5).
import { Body, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CreateProjectInput = z.object({
  ma: z.string().min(1).max(50),
  ten: z.string().min(1),
});

@Controller('du-an')
export class ProjectsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list(@CurrentUser() me: UserContext) {
    return this.prisma.forUser(me).project.findMany({ orderBy: { code: 'asc' } });
  }

  @Get(':id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy dự án.');
    const project = await this.prisma.forUser(me).project.findUnique({ where: { id } });
    // Dự án ngoài phạm vi trả 404 như không tồn tại, để không lộ sự tồn tại của dự án.
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }

  @Post()
  create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    // Tạo dự án mới cần quyền DU_AN_SUA ở cấp công ty (chưa có dự án để gán vai trò).
    requirePermission(me, 'DU_AN_SUA', null);
    const input = parseInput(CreateProjectInput, body);
    return this.prisma.forUser(me).project.create({ data: { code: input.ma, name: input.ten } });
  }
}

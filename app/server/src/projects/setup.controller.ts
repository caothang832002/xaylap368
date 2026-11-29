// M26-3 (docs/58 mục C.2, C.4, C.5 số 2): cấu hình bước và danh mục, khối khởi tạo trên dự án, đánh dấu không áp dụng, người theo dõi.
// Ai xem được dự án thì xem được bước. Đánh dấu không áp dụng và sửa thông tin cần DU_AN_SUA của dự án.
// Sửa cấu hình dùng chung cần DU_AN_SUA toàn công ty. Tài khoản ngoài không mở các đường dẫn này.
import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { assertCatalogKeepsUsed, buildSetupView, loadCatalog, loadStepConfig, setupConfigView } from './setup-queries.js';
import { CatalogInput, moduleReady, SETUP_CATALOG_KEY, SETUP_STEPS_KEY, splitVisible, StepConfigInput } from './setup.js';

const ConfigInput = z.object({ buoc: StepConfigInput, danhMuc: CatalogInput });
const WaiverInput = z.object({
  ma: z.string().trim().min(1),
  lyDo: z.string().trim().min(1, 'Cần ghi lý do không áp dụng.').max(500, 'Lý do không quá 500 ký tự.'),
});
const FollowerInput = z.object({ nguoiDungIds: z.array(zUuid).max(100) });

@Controller()
export class ProjectSetupController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh-khoi-tao-du-an')
  async getConfig() {
    return setupConfigView(await loadStepConfig(this.prisma), await loadCatalog(this.prisma));
  }

  /** Cần DU_AN_SUA toàn công ty. Mã danh mục đã có dự án dùng thì không bỏ (đổi tên được). */
  @Put('cau-hinh-khoi-tao-du-an')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const value = parseInput(ConfigInput, body);
    await assertCatalogKeepsUsed(this.prisma, value.danhMuc);
    const before = setupConfigView(await loadStepConfig(this.prisma), await loadCatalog(this.prisma));
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: SETUP_STEPS_KEY }, create: { key: SETUP_STEPS_KEY, value: value.buoc as Prisma.InputJsonValue }, update: { value: value.buoc as Prisma.InputJsonValue } });
      await tx.appSetting.upsert({ where: { key: SETUP_CATALOG_KEY }, create: { key: SETUP_CATALOG_KEY, value: value.danhMuc as Prisma.InputJsonValue }, update: { value: value.danhMuc as Prisma.InputJsonValue } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: SETUP_STEPS_KEY, action: 'SUA', projectId: null, userId: me.userId, before: { buoc: before.buoc, danhMuc: before.danhMuc }, after: value });
    });
    return setupConfigView(value.buoc, value.danhMuc);
  }

  @Get('du-an/:id/khoi-tao')
  async getSetup(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy dự án.');
    const view = await buildSetupView(this.prisma, me, id);
    if (!view) throw new NotFoundException('Không tìm thấy dự án.');
    return view;
  }

  @Post('du-an/:id/khoi-tao/khong-ap-dung')
  async waive(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    await this.editableProject(me, id);
    const input = parseInput(WaiverInput, body);
    const visible = splitVisible((await loadStepConfig(this.prisma)).buoc).buoc;
    if (!visible.some((step) => step.ma === input.ma) || !moduleReady(input.ma)) {
      throw new BadRequestException('Bước này không có trong danh sách khởi tạo đang hiện.');
    }
    const scoped = this.prisma.forUser(me);
    return scoped.$transaction(async (tx) => {
      const existing = await tx.projectSetupWaiver.findUnique({ where: { projectId_stepCode: { projectId: id, stepCode: input.ma } } });
      const row = existing
        ? await tx.projectSetupWaiver.update({ where: { id: existing.id }, data: { reason: input.lyDo, userId: me.userId, createdAt: new Date() } })
        : await tx.projectSetupWaiver.create({ data: { projectId: id, stepCode: input.ma, reason: input.lyDo, userId: me.userId } });
      await writeAudit(tx, {
        entityType: 'ProjectSetupWaiver', entityId: row.id, action: existing ? 'SUA' : 'DANH_DAU', projectId: id, userId: me.userId,
        before: existing ? { ma: input.ma, lyDo: existing.reason } : undefined,
        after: { ma: input.ma, lyDo: input.lyDo },
      });
      return { ma: input.ma, lyDo: input.lyDo };
    });
  }

  @Delete('du-an/:id/khoi-tao/khong-ap-dung/:ma')
  async undoWaiver(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('ma') ma: string) {
    await this.editableProject(me, id);
    const scoped = this.prisma.forUser(me);
    const existing = await scoped.projectSetupWaiver.findUnique({ where: { projectId_stepCode: { projectId: id, stepCode: ma } } });
    if (!existing) throw new NotFoundException('Chưa đánh dấu không áp dụng bước này.');
    await scoped.$transaction(async (tx) => {
      await tx.projectSetupWaiver.delete({ where: { id: existing.id } });
      await writeAudit(tx, {
        entityType: 'ProjectSetupWaiver', entityId: existing.id, action: 'BO_DANH_DAU', projectId: id, userId: me.userId,
        before: { ma, lyDo: existing.reason },
      });
    });
    return { daBo: true, ma };
  }

  /** Thay cả danh sách người theo dõi. Không tạo vai trò, không cấp quyền xem. */
  @Put('du-an/:id/nguoi-theo-doi')
  async putFollowers(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    await this.editableProject(me, id);
    const ids = [...new Set(parseInput(FollowerInput, body).nguoiDungIds)];
    if (ids.length) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: ids }, external: false, active: true, personalDataErasedAt: null },
        select: { id: true },
      });
      if (users.length !== ids.length) {
        throw new BadRequestException('Chỉ theo dõi được người dùng nội bộ đang hoạt động. Tài khoản ngoài không nhận nhắc tóm tắt và không được thêm quyền xem.');
      }
    }
    const scoped = this.prisma.forUser(me);
    await scoped.$transaction(async (tx) => {
      const before = await tx.projectFollower.findMany({ where: { projectId: id }, select: { userId: true } });
      await tx.projectFollower.deleteMany({ where: { projectId: id } });
      if (ids.length) await tx.projectFollower.createMany({ data: ids.map((userId) => ({ projectId: id, userId })) });
      await writeAudit(tx, {
        entityType: 'ProjectFollower', entityId: id, action: 'SUA', projectId: id, userId: me.userId,
        before: { nguoiDungIds: before.map((row) => row.userId) },
        after: { nguoiDungIds: ids },
      });
    });
    const view = await buildSetupView(this.prisma, me, id);
    return { nguoiTheoDoi: view?.nguoiTheoDoi ?? [] };
  }

  private async editableProject(me: UserContext, id: string): Promise<void> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy dự án.');
    const project = await this.prisma.forUser(me).project.findUnique({ where: { id }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'DU_AN_SUA', id);
  }
}

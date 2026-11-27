// M7-1 (docs/46 mục M7; PL-11, GPT-DE-XUAT): thiết bị của công trường và kiểm định — thiết bị, loại kiểm định, hạn.
// - TC-PL-011: thiết bị thuộc diện kiểm định mà kiểm định hết hạn (hoặc chưa có, hoặc không đạt) hiện "Không đủ điều kiện sử dụng".
//   Phần mềm chỉ HIỂN THỊ và NHẮC, không chặn nghiệp vụ nào (quy tắc chưa được pháp chế xác nhận).
// - Mỗi lần kiểm định là một dòng mới, không sửa đè; lần mới nhất của từng loại kiểm định là lần đang tính.
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { historyOf, projectOr404, ReasonInput, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { equipmentEligibility, latestInspections } from './deadlines-calc.js';

const EquipmentInput = z.object({
  ma: zText(60, 'Phải ghi mã thiết bị.'),
  ten: zText(300, 'Phải ghi tên thiết bị.'),
  loai: zOptionalText(200),
  chuSoHuu: zOptionalText(300),
  canKiemDinh: z.boolean(),
  ghiChu: zOptionalText(2000),
});
const InspectionInput = z.object({
  loaiKiemDinh: zText(200, 'Phải ghi loại kiểm định.'),
  soGiayChungNhan: zText(100, 'Phải ghi số giấy chứng nhận hoặc biên bản kiểm định.'),
  toChucKiemDinh: zText(300, 'Phải ghi tổ chức kiểm định.'),
  ngayKiemDinh: zDate,
  hanKiemDinh: zDate,
  ketQua: z.enum(['DAT', 'KHONG_DAT']),
  ghiChu: zOptionalText(2000),
});

async function equipmentOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.equipment.findUnique({ where: { id }, include: { inspections: { orderBy: [{ inspectedDate: 'desc' }, { createdAt: 'desc' }] } } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy thiết bị.');
  return row;
}
type EquipmentRow = Awaited<ReturnType<typeof equipmentOr404>>;

function view(e: EquipmentRow, at: Date) {
  const current = new Set(latestInspections(e.inspections).map((i) => i.id));
  return {
    id: e.id, projectId: e.projectId, ma: e.code, ten: e.name, loai: e.kind, chuSoHuu: e.ownerName, canKiemDinh: e.requiresInspection, trangThai: e.status, ghiChu: e.note,
    ...equipmentEligibility(e, e.inspections, at),
    kiemDinh: e.inspections.map((i) => ({
      id: i.id, loaiKiemDinh: i.inspectionType, soGiayChungNhan: i.certificateNumber, toChucKiemDinh: i.inspectorName, ngayKiemDinh: i.inspectedDate, hanKiemDinh: i.expiryDate,
      ketQua: i.result, ghiChu: i.note, dangTinh: current.has(i.id), hetHan: daysBetween(at, i.expiryDate) < 0, soNgayConLai: daysBetween(at, i.expiryDate),
    })),
  };
}

@Controller()
export class EquipmentController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/thiet-bi')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.equipment.findMany({ where: { projectId }, include: { inspections: { orderBy: [{ inspectedDate: 'desc' }, { createdAt: 'desc' }] } }, orderBy: { code: 'asc' }, take: 1000 });
    return rows.map((e) => view(e, at));
  }

  @Get('thiet-bi/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const row = await equipmentOr404(scoped, id);
    return { ...view(row, ngay ? parseInput(zDate, ngay) : today()), lichSu: await historyOf(scoped, this.prisma, 'Equipment', id) };
  }

  @Post('du-an/:projectId/thiet-bi')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'THIET_BI_SUA', projectId);
    const input = parseInput(EquipmentInput, body);
    if (await scoped.equipment.findFirst({ where: { projectId, code: input.ma }, select: { id: true } })) throw new ConflictException('Mã thiết bị đã có trong dự án.');
    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.equipment.create({ data: { projectId, ...dataOf(input), createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Equipment', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return view(await equipmentOr404(scoped, created.id), today());
  }

  @Put('thiet-bi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await equipmentOr404(scoped, id);
    requirePermission(me, 'THIET_BI_SUA', before.projectId);
    const input = parseInput(EquipmentInput, body);
    if (input.ma !== before.code && (await scoped.equipment.findFirst({ where: { projectId: before.projectId, code: input.ma }, select: { id: true } }))) throw new ConflictException('Mã thiết bị đã có trong dự án.');
    await scoped.$transaction(async (tx) => {
      const saved = await tx.equipment.update({ where: { id }, data: dataOf(input) });
      await writeAudit(tx, { entityType: 'Equipment', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before: { ...before, inspections: undefined }, after: saved });
    });
    return view(await equipmentOr404(scoped, id), today());
  }

  /** Ghi một lần kiểm định (thêm dòng mới; không sửa đè lần cũ). */
  @Post('thiet-bi/:id/kiem-dinh')
  async inspect(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const equipment = await equipmentOr404(scoped, id);
    requirePermission(me, 'THIET_BI_SUA', equipment.projectId);
    const input = parseInput(InspectionInput, body);
    if (input.hanKiemDinh < input.ngayKiemDinh) throw new BadRequestException('Hạn kiểm định phải từ ngày kiểm định trở đi.');
    if (daysBetween(input.ngayKiemDinh, today()) < 0) throw new BadRequestException('Ngày kiểm định không được sau hôm nay.');
    await scoped.$transaction(async (tx) => {
      const row = await tx.equipmentInspection.create({
        data: {
          projectId: equipment.projectId, equipmentId: id, inspectionType: input.loaiKiemDinh, certificateNumber: input.soGiayChungNhan, inspectorName: input.toChucKiemDinh,
          inspectedDate: input.ngayKiemDinh, expiryDate: input.hanKiemDinh, result: input.ketQua, note: input.ghiChu || null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'Equipment', entityId: id, action: 'KIEM_DINH', projectId: equipment.projectId, userId: me.userId, after: { ...row, ghiChu: `${input.loaiKiemDinh}: ${input.ketQua === 'DAT' ? 'đạt' : 'không đạt'}` } });
    });
    return view(await equipmentOr404(scoped, id), today());
  }

  /** Ngừng dùng thiết bị ở công trường (rời công trường, hỏng): thôi nhắc hạn kiểm định. */
  @Post('thiet-bi/:id/ngung-dung')
  async retire(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.setStatus(me, id, 'NGUNG_DUNG', parseInput(ReasonInput, body).lyDo);
  }

  @Post('thiet-bi/:id/dung-lai')
  async reuse(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.setStatus(me, id, 'DANG_DUNG', parseInput(ReasonInput, body).lyDo);
  }

  private async setStatus(me: UserContext, id: string, status: 'DANG_DUNG' | 'NGUNG_DUNG', reason: string) {
    const scoped = this.prisma.forUser(me);
    const before = await equipmentOr404(scoped, id);
    requirePermission(me, 'THIET_BI_SUA', before.projectId);
    if (before.status === status) throw new ConflictException(status === 'NGUNG_DUNG' ? 'Thiết bị đã ngừng dùng.' : 'Thiết bị đang được dùng.');
    await scoped.$transaction(async (tx) => {
      await tx.equipment.update({ where: { id }, data: { status } });
      await writeAudit(tx, { entityType: 'Equipment', entityId: id, action: status, projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: status, ghiChu: reason } });
    });
    return view(await equipmentOr404(scoped, id), today());
  }
}

function dataOf(input: z.infer<typeof EquipmentInput>) {
  return { code: input.ma, name: input.ten, kind: input.loai || null, ownerName: input.chuSoHuu || null, requiresInspection: input.canKiemDinh, note: input.ghiChu || null };
}

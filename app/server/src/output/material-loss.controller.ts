// M21-7 (docs/54 mục 3.6, 4.8, 4.10, 5; kiểm thử M21 số 13): API hao hụt vật tư.
// - Hao hụt cho phép (cấu hình toàn công ty): xem — mọi người dùng nội bộ; thêm, xóa — SAN_LUONG_CAU_HINH toàn công ty. Không sửa dòng:
//   đổi tỷ lệ thì thêm dòng hiệu lực từ ngày mới (dòng cũ vẫn đúng cho các kỳ trước).
// - Kiểm kê hiện trường của dự án: xem — DU_AN_XEM (lớp lọc phạm vi); ghi — KHO_NHAP_XUAT (thủ kho) hoặc NANG_SUAT_SUA (chỉ huy trưởng).
// - Bảng hao hụt: lượng, tỷ lệ cho người xem được dự án; giá trị (đồng) chỉ cho CHI_PHI_XEM, người khác nhận null.
// - Không chặn thao tác nào (chặn xuất vượt định mức đã có ở M9). Không có quy tắc pháp lý ở CHAN.
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zRateBp, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildLossReport, lossRowView, warehouseRowView } from './material-loss.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const LABEL = 'Hao hụt vật tư — số quản trị tính khi xem, không thay bảng đối chiếu định mức của kho (M9). Không tính vật tư cấp hộ thầu phụ.';

const zQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const parsed = parseQuantity(String(value));
  if (parsed === null || parsed < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Số lượng phải là số không âm, tối đa 4 chữ số lẻ.' });
    return z.NEVER;
  }
  return parsed;
});

const AllowanceInput = z
  .object({
    vatTuId: zUuid.nullable().optional(),
    nhomVatTu: z.string().trim().min(1).max(200).nullable().optional(),
    tyLeChoPhepPhanVan: zRateBp,
    dinhMucDaGomHaoHut: z.boolean().default(true),
    hieuLucTu: zDate,
    ghiChu: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((v) => Boolean(v.vatTuId) !== Boolean(v.nhomVatTu), 'Chọn đúng một trong hai: một vật tư hoặc một nhóm vật tư.');

const SiteCountInput = z
  .object({
    ngay: zDate,
    hangMucId: zUuid.nullable().optional(),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
    dong: z.array(z.object({ vatTuId: zUuid, soLuong: zQuantity }).strict()).min(1).max(500),
  })
  .strict()
  .refine((v) => new Set(v.dong.map((d) => d.vatTuId)).size === v.dong.length, 'Mỗi vật tư chỉ ghi một dòng trong một lần kiểm kê.');

const LossQueryInput = z
  .object({ tuNgay: zDate.optional(), denNgay: zDate.optional(), hangMucId: zUuid.optional() })
  .strict();

/** Kỳ mặc định: từ đầu tháng hiện tại đến hôm nay. Tối đa 366 ngày một lần xem. */
export function lossPeriod(tuNgay?: Date, denNgay?: Date) {
  const to = denNgay ?? today();
  const from = tuNgay ?? new Date(`${iso(to).slice(0, 8)}01T00:00:00.000Z`);
  if (to.getTime() < from.getTime()) throw new BadRequestException('Đến ngày phải sau hoặc bằng từ ngày.');
  if (to.getTime() - from.getTime() > 366 * 86_400_000) throw new BadRequestException('Mỗi lần xem hao hụt tối đa 366 ngày.');
  return { from, to };
}

@Controller()
export class MaterialLossController {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ Hao hụt cho phép (cấu hình)

  @Get('hao-hut-cho-phep')
  async listAllowances(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được cấu hình hao hụt.');
    const rows = await this.prisma.materialLossAllowance.findMany({ orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    const ids = [...new Set(rows.map((r) => r.materialId).filter((v): v is string => Boolean(v)))];
    const names = new Map(ids.length ? (await this.prisma.material.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } })).map((m) => [m.id, m]) : []);
    return rows.map((r) => ({
      id: r.id, vatTuId: r.materialId, maVatTu: r.materialId ? (names.get(r.materialId)?.code ?? null) : null, vatTu: r.materialId ? (names.get(r.materialId)?.name ?? null) : null,
      nhomVatTu: r.materialGroup, tyLeChoPhepPhanVan: r.allowanceBp, dinhMucDaGomHaoHut: r.normIncludesLoss, hieuLucTu: iso(r.effectiveFrom), ghiChu: r.note,
    }));
  }

  @Post('hao-hut-cho-phep')
  async createAllowance(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'SAN_LUONG_CAU_HINH', null);
    const input = parseInput(AllowanceInput, body);
    if (input.vatTuId && !(await this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy vật tư.');
    if (input.nhomVatTu && !(await this.prisma.material.findFirst({ where: { group: input.nhomVatTu }, select: { id: true } }))) throw new BadRequestException('Chưa có vật tư nào thuộc nhóm này trong danh mục.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.materialLossAllowance.create({
        data: { materialId: input.vatTuId ?? null, materialGroup: input.vatTuId ? null : input.nhomVatTu!, allowanceBp: input.tyLeChoPhepPhanVan, normIncludesLoss: input.dinhMucDaGomHaoHut, effectiveFrom: input.hieuLucTu, note: input.ghiChu ?? null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'MaterialLossAllowance', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return { id: row.id };
  }

  @Delete('hao-hut-cho-phep/:id')
  async deleteAllowance(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'SAN_LUONG_CAU_HINH', null);
    const row = zUuid.safeParse(id).success ? await this.prisma.materialLossAllowance.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy dòng hao hụt cho phép.');
    await this.prisma.$transaction(async (tx) => {
      await tx.materialLossAllowance.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'MaterialLossAllowance', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before: row });
    });
    return { ok: true };
  }

  // ------------------------------------------------------------ Kiểm kê hiện trường

  @Get('du-an/:projectId/kiem-ke-hien-truong')
  async listSiteCounts(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const rows = await scoped.siteMaterialCount.findMany({ where: { projectId }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 2000 });
    const ids = [...new Set(rows.map((r) => r.materialId))];
    const names = new Map(ids.length ? (await this.prisma.material.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, unit: true } })).map((m) => [m.id, m]) : []);
    return rows.map((r) => ({ id: r.id, ngay: iso(r.date), hangMucId: r.wbsNodeId, vatTuId: r.materialId, vatTu: names.get(r.materialId)?.name ?? null, donVi: names.get(r.materialId)?.unit ?? null, soLuong: r.quantity.toFixed(4), ghiChu: r.note }));
  }

  @Post('du-an/:projectId/kiem-ke-hien-truong')
  async createSiteCount(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!can(me, 'KHO_NHAP_XUAT', projectId) && !can(me, 'NANG_SUAT_SUA', projectId)) throw new ForbiddenException('Bạn không có quyền ghi kiểm kê hiện trường (cần quyền KHO_NHAP_XUAT hoặc NANG_SUAT_SUA).');
    const input = parseInput(SiteCountInput, body);
    if (input.ngay.getTime() > today().getTime()) throw new BadRequestException('Không ghi kiểm kê hiện trường cho ngày trong tương lai.');
    if (input.hangMucId && !(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId }, select: { id: true } }))) throw new BadRequestException('Hạng mục không thuộc dự án này.');
    const ids = input.dong.map((d) => d.vatTuId);
    if ((await this.prisma.material.count({ where: { id: { in: ids } } })) !== ids.length) throw new BadRequestException('Có vật tư không có trong danh mục.');
    const created = await this.prisma.$transaction(async (tx) => {
      const out: string[] = [];
      for (const d of input.dong) {
        const row = await tx.siteMaterialCount.create({ data: { projectId, wbsNodeId: input.hangMucId ?? null, materialId: d.vatTuId, date: input.ngay, quantity: formatQuantity(d.soLuong), note: input.ghiChu ?? null, createdById: me.userId } });
        await writeAudit(tx, { entityType: 'SiteMaterialCount', entityId: row.id, action: 'TAO', projectId, userId: me.userId, after: row });
        out.push(row.id);
      }
      return out;
    });
    return { ids: created };
  }

  // ------------------------------------------------------------ Bảng hao hụt

  @Get('du-an/:projectId/hao-hut')
  async report(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() query: Record<string, string>) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const q = parseInput(LossQueryInput, query);
    const { from, to } = lossPeriod(q.tuNgay, q.denNgay);
    const money = can(me, 'CHI_PHI_XEM', projectId);
    const report = await buildLossReport(this.prisma, scoped, projectId, { from, to, wbsNodeId: q.hangMucId ?? null });
    return {
      tuNgay: iso(from), denNgay: iso(to), hangMucId: q.hangMucId ?? null, nhan: LABEL, duocXemGiaTri: money,
      nguongM9: { canhBaoPhanVan: report.setting.warnBp, canDuyetPhanVan: report.setting.approveBp },
      thiCong: report.rows.map((r) => lossRowView(r, report, money)),
      tongTheoVatTu: report.totals.map((r) => lossRowView(r, report, money)),
      kho: report.warehouse.map((r) => warehouseRowView(r, report, money)),
    };
  }
}

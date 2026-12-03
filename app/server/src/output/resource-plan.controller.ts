// M21-8 (docs/54 mục 3.7, 4.9, 4.10, 5; kiểm thử M21 số 14): API kế hoạch huy động nguồn lực.
// - Xem (nhu cầu, khả năng đáp ứng, kế hoạch vật tư tháng, bản nháp đề xuất vật tư): DU_AN_XEM qua lớp lọc phạm vi dự án; không có số tiền.
// - Bản nháp đề xuất vật tư: chỉ trả số điền sẵn cho form M9 (cần VAT_TU_DE_XUAT), KHÔNG tạo đề xuất — người lập bấm gửi ở form M9.
// - Ghi chú điều phối: SAN_LUONG_KE_HOACH_SUA hoặc DIEU_PHOI_SUA của dự án.
// - M21-8b (docs/54 mục 4.9 gạch cuối): `GET dieu-phoi/nhu-cau` — hàng "nhu cầu" theo tuần cho bảng điều phối M13 (theo loại máy, nhân công),
//   đọc đúng hàm buildResourcePlan của từng dự án người xem được thấy (lớp lọc phạm vi), nguồn hao phí định mức nội bộ. Không có số tiền.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { weekRangeContaining } from '../schedule/period-plan-calc.js';
import { buildResourcePlan, requisitionDraft, resourcePlanView } from './resource-plan.js';
import { boardDemand, RESOURCE_SOURCES, type BoardDemandCell, type ProjectWeekDemand } from './resource-plan-calc.js';
import { formatQuantity } from '../money/money.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const LABEL = 'Kế hoạch huy động — tính khi xem từ kế hoạch sản lượng đã duyệt × hao phí; khả năng đáp ứng theo điều động đã xác nhận (M13). Số gợi ý, không tự điều động hay tự đề xuất.';

const PlanQuery = z
  .object({ nguon: z.enum(RESOURCE_SOURCES).default('NOI_BO'), maBo: z.string().trim().min(1).max(100).optional(), ngay: zDate.optional() })
  .strict();
const DraftQuery = z.object({ thang: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng theo dạng YYYY-MM.'), nguon: z.enum(RESOURCE_SOURCES).default('NOI_BO'), maBo: z.string().trim().min(1).max(100).optional(), ngay: zDate.optional() }).strict();

const BoardQuery = z
  .object({ tuNgay: zDate.optional(), soTuan: z.coerce.number().int().min(1).max(8).default(4), duAnId: zUuid.optional() })
  .strict();
/** Giới hạn số dự án tính trong một lần xem (mỗi dự án một lần dựng kế hoạch huy động) — chỉ để giới hạn tải. */
const MAX_BOARD_PROJECTS = 60;
const BOARD_LABEL = 'Nhu cầu theo kế hoạch sản lượng đã duyệt × định mức nội bộ (M21); có thể = điều động đã xác nhận ở chính dự án đó. Thiếu tính riêng từng dự án rồi cộng.';

const NoteInput = z
  .object({
    loaiKy: z.enum(['THANG', 'TUAN']),
    tuNgay: zDate,
    doiTuong: z.enum(['NHAN_CONG', 'MAY', 'VAT_TU', 'CHUNG']),
    doiTuongChu: z.string().trim().min(1).max(200).nullable().optional(),
    vatTuId: zUuid.nullable().optional(),
    noiDung: z.string().trim().min(1, 'Phải ghi nội dung.').max(2000),
  })
  .strict()
  .refine((v) => (v.doiTuong === 'VAT_TU') === Boolean(v.vatTuId), 'Ghi chú về vật tư phải chọn vật tư; đối tượng khác không chọn vật tư.');
const ResolveInput = z
  .object({ loaiLienKet: z.enum(['DIEU_DONG', 'DE_XUAT_VAT_TU']).nullable().optional(), lienKetId: zUuid.nullable().optional() })
  .strict()
  .refine((v) => Boolean(v.loaiLienKet) === Boolean(v.lienKetId), 'Liên kết phải có cả loại và mã.');

function canWriteNotes(me: UserContext, projectId: string) {
  return can(me, 'SAN_LUONG_KE_HOACH_SUA', projectId) || can(me, 'DIEU_PHOI_SUA', projectId);
}

type NoteRow = { id: string; periodKind: string; periodStart: Date; subjectKind: string; subjectText: string | null; materialId: string | null; content: string; status: string; linkKind: string | null; linkId: string | null; createdById: string | null; createdAt: Date; resolvedAt: Date | null };
const noteView = (n: NoteRow) => ({
  id: n.id, loaiKy: n.periodKind, tuNgay: iso(n.periodStart), doiTuong: n.subjectKind, doiTuongChu: n.subjectText, vatTuId: n.materialId, noiDung: n.content,
  trangThai: n.status, loaiLienKet: n.linkKind, lienKetId: n.linkId, nguoiGhiId: n.createdById, ngayGhi: n.createdAt.toISOString(), ngayXuLy: n.resolvedAt ? n.resolvedAt.toISOString() : null,
});

@Controller()
export class ResourcePlanController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/huy-dong')
  async plan(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() query: Record<string, string>) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const q = parseInput(PlanQuery, query);
    const at = q.ngay ?? today();
    const plan = await buildResourcePlan(this.prisma, scoped, projectId, { today: at, source: q.nguon, referenceSetCode: q.maBo ?? null });
    const notes = await scoped.resourcePlanNote.findMany({ where: { projectId, periodStart: { gte: weekRangeContaining(plan.months[0]!.from).from } }, orderBy: [{ periodStart: 'asc' }, { createdAt: 'asc' }] });
    return { ngay: iso(at), nguon: q.nguon, nhan: LABEL, ...resourcePlanView(plan), ghiChuDieuPhoi: notes.map(noteView), duocGhiChu: canWriteNotes(me, projectId), duocLapDeXuat: can(me, 'VAT_TU_DE_XUAT', projectId) };
  }

  @Get('dieu-phoi/nhu-cau')
  async boardDemand(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    if (!canAnywhere(me, 'DU_AN_XEM')) throw new ForbiddenException('Bạn không có quyền xem nhu cầu nguồn lực.');
    const q = parseInput(BoardQuery, query);
    const start = weekRangeContaining(q.tuNgay ?? today()).from;
    const scoped = this.prisma.forUser(me);
    const weekStarts = Array.from({ length: q.soTuan }, (_, i) => iso(new Date(start.getTime() + i * 7 * 86_400_000)));
    const last = new Date(start.getTime() + (q.soTuan * 7 - 1) * 86_400_000);
    const years = [...new Set([start.getUTCFullYear(), last.getUTCFullYear()])];
    // Chỉ dự án có kế hoạch sản lượng đã duyệt trong các năm của tầm nhìn (dự án khác chắc chắn không có nhu cầu).
    const planned = await scoped.outputPlan.findMany({ where: { status: 'DA_DUYET', year: { in: years }, ...(q.duAnId ? { projectId: q.duAnId } : {}) }, select: { projectId: true }, distinct: ['projectId'] });
    const projects = await scoped.project.findMany({ where: { id: { in: planned.map((p) => p.projectId) } }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' }, take: MAX_BOARD_PROJECTS });
    const rows: ProjectWeekDemand[] = [];
    for (const p of projects) {
      const plan = await buildResourcePlan(this.prisma, scoped, p.id, { today: start, source: 'NOI_BO', weeks: q.soTuan });
      for (const r of plan.periodRows) {
        if (r.period.kind !== 'TUAN') continue;
        rows.push({ projectId: p.id, weekStart: iso(r.period.from), workdays: r.workdays, capacityWorkdays: r.cap.workdays, machineHours: r.machineHours, capacityMachineHours: r.cap.machineHours });
      }
    }
    const result = boardDemand(rows, weekStarts);
    const projectOf = new Map(projects.map((p) => [p.id, p]));
    const cell = (c: BoardDemandCell) => ({
      tuNgay: c.weekStart, nhuCau: formatQuantity(c.demand), coThe: formatQuantity(c.capacity), thieu: formatQuantity(c.shortage), coThieu: c.shortage > 0n,
      thieuTheoDuAn: c.shortByProject.map((s) => ({ duAnId: s.projectId, maDuAn: projectOf.get(s.projectId)?.code ?? null, thieu: formatQuantity(s.shortage) })),
    });
    return {
      tuNgay: iso(start), soTuan: q.soTuan, tuan: weekStarts, nhan: BOARD_LABEL,
      duAnDaTinh: projects.map((p) => ({ id: p.id, ma: p.code, ten: p.name })),
      vuotGioiHan: planned.length > MAX_BOARD_PROJECTS,
      may: [...result.machines].sort(([a], [b]) => a.localeCompare(b)).map(([loaiMay, cells]) => ({ loaiMay, donVi: 'GIO', tuan: cells.map(cell) })),
      nhanCong: { donVi: 'CONG', tuan: result.labor.map(cell) },
    };
  }

  @Get('du-an/:projectId/huy-dong/de-xuat-vat-tu')
  async draft(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() query: Record<string, string>) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'VAT_TU_DE_XUAT', projectId);
    const q = parseInput(DraftQuery, query);
    const plan = await buildResourcePlan(this.prisma, scoped, projectId, { today: q.ngay ?? today(), source: q.nguon, referenceSetCode: q.maBo ?? null });
    return requisitionDraft(plan, q.thang);
  }

  @Post('du-an/:projectId/huy-dong/ghi-chu')
  async createNote(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!canWriteNotes(me, projectId)) throw new ForbiddenException('Bạn không có quyền ghi chú điều phối (cần SAN_LUONG_KE_HOACH_SUA hoặc DIEU_PHOI_SUA).');
    const input = parseInput(NoteInput, body);
    if (input.loaiKy === 'THANG' && input.tuNgay.getUTCDate() !== 1) throw new BadRequestException('Kỳ tháng phải bắt đầu từ ngày 1.');
    if (input.loaiKy === 'TUAN' && input.tuNgay.getUTCDay() !== 1) throw new BadRequestException('Kỳ tuần phải bắt đầu từ thứ Hai.');
    if (input.vatTuId && !(await this.prisma.material.findUnique({ where: { id: input.vatTuId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy vật tư.');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.resourcePlanNote.create({
        data: { projectId, periodKind: input.loaiKy, periodStart: input.tuNgay, subjectKind: input.doiTuong, subjectText: input.doiTuongChu ?? null, materialId: input.vatTuId ?? null, content: input.noiDung, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'ResourcePlanNote', entityId: created.id, action: 'TAO', projectId, userId: me.userId, after: created });
      return created;
    });
    return noteView(row);
  }

  @Post('huy-dong/ghi-chu/:id/da-xu-ly')
  async resolveNote(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = zUuid.safeParse(id).success ? await scoped.resourcePlanNote.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy ghi chú điều phối.');
    if (!canWriteNotes(me, before.projectId)) throw new ForbiddenException('Bạn không có quyền xử lý ghi chú điều phối.');
    if (before.status === 'DA_XU_LY') throw new BadRequestException('Ghi chú này đã được đánh dấu xử lý.');
    const input = parseInput(ResolveInput, body ?? {});
    if (input.loaiLienKet === 'DIEU_DONG' && !(await scoped.resourceAssignment.findFirst({ where: { id: input.lienKetId!, projectId: before.projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy điều động này ở dự án.');
    if (input.loaiLienKet === 'DE_XUAT_VAT_TU' && !(await scoped.materialRequisition.findFirst({ where: { id: input.lienKetId!, projectId: before.projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đề xuất vật tư này ở dự án.');
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.resourcePlanNote.update({ where: { id }, data: { status: 'DA_XU_LY', linkKind: input.loaiLienKet ?? null, linkId: input.lienKetId ?? null, resolvedById: me.userId, resolvedAt: new Date() } });
      await writeAudit(tx, { entityType: 'ResourcePlanNote', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: updated });
      return updated;
    });
    return noteView(row);
  }
}

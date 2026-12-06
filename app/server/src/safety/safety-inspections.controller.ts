// M23-4 (docs/56 mục 3.4, 4.4, 4.8; kiểm thử M23 số 8): kiểm tra an toàn và vệ sinh môi trường — API.
// - Mẫu danh mục kiểm tra (cấu hình toàn công ty, AN_TOAN_CAU_HINH) có phiên bản: NHAP → HIEU_LUC → NGUNG. Sửa mẫu đang hiệu lực =
//   phiên bản mới; phiếu cũ giữ phiên bản đã dùng (phiếu trỏ đúng dòng phiên bản).
// - Kế hoạch kiểm tra của dự án: lượt đến hạn tính theo tần suất (safety-inspection-calc.ts), lượt quá hạn chưa có phiếu → nhắc AN_TOAN.
//   Không cần bảng lượt: tính khi đọc, tương đương tiến trình hằng ngày và không lệch khi đổi lịch.
// - Phiếu kiểm tra KT-0001: khóa đồng bộ do máy khách sinh (gửi lại cùng khóa không tạo trùng); ảnh là Attachment của phiếu
//   ("SafetyInspection"); đã gửi thì không sửa (ghi bổ sung bằng phiếu mới).
// - Gửi phiếu: mục không đạt thiếu ảnh (khi mục yêu cầu) bị từ chối theo dòng; tỷ lệ đạt chốt theo phần vạn; mỗi mục không đạt sinh
//   đúng MỘT tồn tại hiện trường (sourceType KIEM_TRA_AN_TOAN, sourceId = dòng kết quả; ràng buộc duy nhất ở cơ sở dữ liệu),
//   gửi lại không sinh trùng. Mục nghiêm trọng không đạt: trả cảnh báo và gợi ý lập lệnh dừng (không tự lập), nhắc AN_TOAN cho
//   người phụ trách an toàn và chỉ huy trưởng.
// - Chất thải, quan trắc: chỉ ghi nhận số liệu; quan trắc vượt ngưỡng nhập tay thì cảnh báo và gợi ý mở sự cố môi trường (M23-5).
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser). Danh mục chất thải, thông số là CHUA-DOI-CHIEU (cấu hình anToan).
// M31-2 (docs/64 mục 3.2, 10): bảng phiếu đổi tên thành FieldInspection dùng chung có `domain`. Đường dẫn an toàn chỉ thấy phiếu miền
// AN_TOAN, MOI_TRUONG (dãy số KT-); phiếu chất lượng (KTCL-) ở src/quality/quality-inspections.controller.ts. Mẫu nhóm CHAT_LUONG dùng chung
// các đường dẫn mẫu ở đây nhưng cần quyền CHAT_LUONG_MAU thay cho AN_TOAN_CAU_HINH, và không dùng được cho phiếu an toàn.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { lockEvidence } from '../attachments/field-evidence.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { numberOf as issueNumberOf } from '../fieldwork/fieldwork-calc.js';
import { seedPartyStatus } from '../fieldwork/party-status.js';
import type { ChecklistItem, ChecklistTemplate, FieldInspection, FieldInspectionResult } from '../generated/prisma/client.js';
import { Role } from '../generated/prisma/enums.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { safetyConfig, type SafetyConfig } from './safety-config.js';
import {
  CHECKLIST_GROUPS, exceedsThreshold, INSPECTION_FREQUENCIES, issueDueDate, issueKindOfGroup, numberOfInspection, overdueRounds, PASS_RATE_FORMULA,
  passRateBasisPoints, RESULT_VALUES, roundContaining, roundsBetween, submitProblems, templateAppliesTo,
} from './safety-inspection-calc.js';

export const INSPECTION_PHOTO = 'SafetyInspection';
export const SERIOUS_FAIL_NOTE = 'Có mục nghiêm trọng không đạt: báo ngay người phụ trách an toàn và chỉ huy trưởng; cân nhắc lập lệnh dừng (phần mềm không tự lập).';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zDecimal = z.string().trim().regex(/^-?\d{1,15}(\.\d{1,4})?$/, 'Số phải có dạng 123 hoặc 123,4567 (tối đa 4 chữ số lẻ, dùng dấu chấm).');
const zCodeRef = z.string().trim().min(1).max(40);

const ItemInput = z.object({
  nhomCon: zText(200),
  noiDung: z.string().trim().min(1, 'Nội dung mục kiểm tra không được để trống.').max(1000),
  mucDo: z.enum(['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG']),
  batBuocAnh: z.boolean().optional(),
  maPhapLy: zText(40),
}).strict();
const TEMPLATE_GROUPS = [...CHECKLIST_GROUPS, 'CHAT_LUONG'] as const;
/** Miền an toàn – môi trường (dãy số KT-) của phiếu kiểm tra dùng chung. */
const SAFETY_DOMAINS = ['AN_TOAN', 'MOI_TRUONG'] as const;
const domainOfGroup = (group: string) => (group === 'VE_SINH_MOI_TRUONG' ? 'MOI_TRUONG' as const : 'AN_TOAN' as const);
/** M31-2: quyền cấu hình mẫu theo nhóm — mẫu phiếu chất lượng do người có CHAT_LUONG_MAU lập (docs/64 mục 5). */
function requireTemplatePermission(me: UserContext, group: string) {
  if (group === 'CHAT_LUONG') {
    if (!canAnywhere(me, 'CHAT_LUONG_MAU')) throw new ForbiddenException('Bạn không có quyền cấu hình mẫu phiếu kiểm tra chất lượng (cần CHAT_LUONG_MAU).');
    return;
  }
  requirePermission(me, 'AN_TOAN_CAU_HINH', null);
}
const TemplateBody = {
  ten: z.string().trim().min(1, 'Phải có tên mẫu.').max(300),
  nhom: z.enum(TEMPLATE_GROUPS),
  tanSuat: z.enum(INSPECTION_FREQUENCIES),
  apDung: z.enum(['MOI_DU_AN', 'DANH_SACH_DU_AN', 'LOAI_MAY']).optional(),
  duAnIds: z.array(zUuid).max(500).optional(),
  loaiMay: zText(100),
  cacMuc: z.array(ItemInput).max(300),
};
const applyOk = (v: { apDung?: string; duAnIds?: string[]; loaiMay?: string | null }) =>
  (v.apDung !== 'DANH_SACH_DU_AN' || (v.duAnIds?.length ?? 0) > 0) && (v.apDung !== 'LOAI_MAY' || Boolean(v.loaiMay));
const APPLY_MSG = { message: 'Áp cho danh sách dự án thì phải chọn dự án; áp cho loại máy thì phải ghi loại máy.', path: ['apDung'] };
const TemplateCreate = z.object({
  ma: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Mã chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.'),
  ...TemplateBody,
}).strict().refine(applyOk, APPLY_MSG);
const TemplateUpdate = z.object(TemplateBody).strict().refine(applyOk, APPLY_MSG);

const ScheduleCreate = z.object({
  maMau: zCodeRef,
  tanSuat: z.enum(INSPECTION_FREQUENCIES).optional(),
  tuNgay: zDate,
  denNgay: zDate.nullable().optional(),
  nguoiDuocGiaoId: zUuid.nullable().optional(),
  vaiTroDuocGiao: z.enum(Object.values(Role) as [Role, ...Role[]]).nullable().optional(),
  ghiChu: zText(1000),
}).strict().refine((v) => !v.denNgay || v.tuNgay <= v.denNgay, { message: 'Từ ngày phải trước hoặc bằng đến ngày.', path: ['denNgay'] });
const SchedulePatch = z.object({
  trangThai: z.enum(['HOAT_DONG', 'TAM_DUNG', 'KET_THUC']).optional(),
  denNgay: zDate.nullable().optional(),
  nguoiDuocGiaoId: zUuid.nullable().optional(),
  vaiTroDuocGiao: z.enum(Object.values(Role) as [Role, ...Role[]]).nullable().optional(),
  ghiChu: zText(1000),
}).strict();

const ResultInput = z.object({
  mucId: zUuid,
  ketQua: z.enum(RESULT_VALUES).nullable().optional(),
  ghiChu: zText(2000),
  anhIds: z.array(zUuid).max(20).optional(),
  nguoiChiuTrachNhiem: zText(200),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
}).strict();
const Header = {
  ngayGio: z.coerce.date({ message: 'Ngày giờ kiểm tra không hợp lệ.' }).optional(),
  nguoiCungKiemTraIds: z.array(zUuid).max(20).optional(),
  nguoiCungKiemTraTen: zText(500),
  khuVuc: zText(300),
  hangMucId: zUuid.nullable().optional(),
  mayId: zUuid.nullable().optional(),
  thietBiId: zUuid.nullable().optional(),
  ghiChu: zText(2000),
  ketQua: z.array(ResultInput).max(300).optional(),
};
const InspectionCreate = z.object({
  khoaDongBo: z.string().min(8).max(100),
  mauId: zUuid.optional(),
  keHoachId: zUuid.optional(),
  ...Header,
}).strict().refine((v) => Boolean(v.mauId) !== Boolean(v.keHoachId), { message: 'Chọn đúng một trong: mẫu kiểm tra hoặc kế hoạch kiểm tra.', path: ['mauId'] });
const InspectionUpdate = z.object(Header).strict();

const WasteInput = z.object({
  ngay: zDate,
  loai: zCodeRef,
  khoiLuong: zDecimal,
  donVi: z.string().trim().min(1).max(30).optional(),
  noiDo: zText(300),
  donViThuGomId: zUuid.nullable().optional(),
  soChungTu: zText(100),
  ghiChu: zText(2000),
}).strict().refine((v) => !v.khoiLuong.startsWith('-'), { message: 'Khối lượng không được âm.', path: ['khoiLuong'] });
const MeasurementInput = z.object({
  ngay: zDate,
  viTri: z.string().trim().min(1, 'Phải ghi vị trí đo.').max(300),
  thongSo: zCodeRef,
  giaTri: zDecimal,
  donVi: z.string().trim().min(1).max(30).optional(),
  nguong: zDecimal.nullable().optional(),
  donViDoId: zUuid.nullable().optional(),
  ghiChu: zText(2000),
}).strict();

type TemplateRow = ChecklistTemplate & { items: ChecklistItem[] };
type InspectionRow = FieldInspection & { results: FieldInspectionResult[] };
const WITH_ITEMS = { items: { orderBy: { sortOrder: 'asc' } } } as const;
const WITH_RESULTS = { results: { orderBy: { sortOrder: 'asc' } } } as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function vnDay(at: Date = new Date()): Date {
  return new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

class AlreadySubmitted extends Error {}

@Controller()
export class SafetyInspectionsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Mẫu danh mục kiểm tra (cấu hình toàn công ty)

  @Get('an-toan/mau-kiem-tra')
  async templates(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    if (!canAnywhere(me, 'AN_TOAN_XEM') && !can(me, 'AN_TOAN_CAU_HINH', null) && !canAnywhere(me, 'CHAT_LUONG_XEM')) throw new ForbiddenException('Bạn không có quyền xem mẫu kiểm tra.');
    const rows = await this.prisma.checklistTemplate.findMany({ where: all === '1' ? {} : { status: 'HIEU_LUC' }, include: WITH_ITEMS, orderBy: [{ code: 'asc' }, { version: 'desc' }] });
    return rows.map((t) => this.templateOut(t));
  }

  @Get('an-toan/mau-kiem-tra/:id')
  async template(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!canAnywhere(me, 'AN_TOAN_XEM') && !can(me, 'AN_TOAN_CAU_HINH', null) && !canAnywhere(me, 'CHAT_LUONG_XEM')) throw new ForbiddenException('Bạn không có quyền xem mẫu kiểm tra.');
    const t = await this.templateOr404(id);
    const versions = await this.prisma.checklistTemplate.findMany({ where: { code: t.code }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, activatedAt: true } });
    return { ...this.templateOut(t), cacPhienBan: versions.map((v) => ({ id: v.id, phienBan: v.version, trangThai: v.status, hieuLucLuc: v.activatedAt })) };
  }

  @Post('an-toan/mau-kiem-tra')
  async createTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(TemplateCreate, body);
    requireTemplatePermission(me, input.nhom);
    try {
      const t = await this.prisma.$transaction(async (tx) => {
        if (await tx.checklistTemplate.findFirst({ where: { code: input.ma }, select: { id: true } })) throw new ConflictException(`Mã mẫu ${input.ma} đã có; sửa mẫu đang hiệu lực thì lập phiên bản mới.`);
        const r = await tx.checklistTemplate.create({ data: { code: input.ma, version: 1, createdById: me.userId, ...this.templateData(input) }, include: WITH_ITEMS });
        await writeAudit(tx, { entityType: 'ChecklistTemplate', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
        return r;
      });
      return this.templateOut(t);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã mẫu ${input.ma} đã có.`);
      throw error;
    }
  }

  /** Sửa: chỉ phiên bản NHAP. Thay toàn bộ mục. */
  @Put('an-toan/mau-kiem-tra/:id')
  async updateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.templateOr404(id);
    requireTemplatePermission(me, before.group);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được mẫu đang nháp. Mẫu đang hiệu lực muốn sửa thì lập phiên bản mới.');
    const input = parseInput(TemplateUpdate, body);
    if ((input.nhom === 'CHAT_LUONG') !== (before.group === 'CHAT_LUONG')) throw new BadRequestException('Không đổi được mẫu giữa nhóm chất lượng và nhóm an toàn – môi trường; lập mẫu mới.');
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.checklistItem.deleteMany({ where: { templateId: id } });
      const r = await tx.checklistTemplate.update({ where: { id }, data: this.templateData(input), include: WITH_ITEMS });
      await writeAudit(tx, { entityType: 'ChecklistTemplate', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.templateOut(after);
  }

  /** Cho hiệu lực: phiên bản hiệu lực cũ cùng mã chuyển NGUNG (phiếu cũ vẫn trỏ phiên bản cũ). */
  @Post('an-toan/mau-kiem-tra/:id/hieu-luc')
  async activateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const before = await this.templateOr404(id);
    requireTemplatePermission(me, before.group);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ cho hiệu lực mẫu đang nháp.');
    if (!before.items.length) throw new BadRequestException('Mẫu phải có ít nhất một mục kiểm tra.');
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.checklistTemplate.updateMany({ where: { code: before.code, status: 'HIEU_LUC', id: { not: id } }, data: { status: 'NGUNG' } });
      const r = await tx.checklistTemplate.update({ where: { id }, data: { status: 'HIEU_LUC', activatedAt: new Date() }, include: WITH_ITEMS });
      await writeAudit(tx, { entityType: 'ChecklistTemplate', entityId: id, action: 'HIEU_LUC', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HIEU_LUC' } });
      return r;
    });
    return this.templateOut(after);
  }

  @Post('an-toan/mau-kiem-tra/:id/ngung')
  async stopTemplate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const before = await this.templateOr404(id);
    requireTemplatePermission(me, before.group);
    if (before.status !== 'HIEU_LUC') throw new ConflictException('Chỉ ngừng được mẫu đang hiệu lực.');
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.checklistTemplate.update({ where: { id }, data: { status: 'NGUNG' }, include: WITH_ITEMS });
      await writeAudit(tx, { entityType: 'ChecklistTemplate', entityId: id, action: 'NGUNG', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'NGUNG' } });
      return r;
    });
    return this.templateOut(after);
  }

  /** Phiên bản mới (NHAP, chép các mục) từ phiên bản đã hiệu lực hoặc đã ngừng. Mỗi mã chỉ một bản nháp. */
  @Post('an-toan/mau-kiem-tra/:id/phien-ban-moi')
  async newTemplateVersion(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const t = await this.templateOr404(id);
    requireTemplatePermission(me, t.group);
    if (t.status === 'NHAP') throw new ConflictException('Mẫu này đang nháp, sửa trực tiếp.');
    try {
      const r = await this.prisma.$transaction(async (tx) => {
        const draft = await tx.checklistTemplate.findFirst({ where: { code: t.code, status: 'NHAP' }, select: { version: true } });
        if (draft) throw new ConflictException(`Mẫu ${t.code} đang có phiên bản ${draft.version} nháp.`);
        const max = (await tx.checklistTemplate.aggregate({ where: { code: t.code }, _max: { version: true } }))._max.version ?? t.version;
        const row = await tx.checklistTemplate.create({
          data: {
            code: t.code, version: max + 1, previousId: t.id, name: t.name, group: t.group, frequency: t.frequency, appliesTo: t.appliesTo, projectIds: t.projectIds,
            machineType: t.machineType, createdById: me.userId,
            items: { create: t.items.map((i) => ({ sortOrder: i.sortOrder, subgroup: i.subgroup, content: i.content, severity: i.severity, photoRequired: i.photoRequired, legalCode: i.legalCode })) },
          },
          include: WITH_ITEMS,
        });
        await writeAudit(tx, { entityType: 'ChecklistTemplate', entityId: row.id, action: 'PHIEN_BAN_MOI', projectId: null, userId: me.userId, before: { id: t.id, phienBan: t.version }, after: row });
        return row;
      });
      return this.templateOut(r);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('Phiên bản mới vừa được người khác lập, hãy tải lại.');
      throw error;
    }
  }

  // ---------------------------------------------------------------- Kế hoạch kiểm tra và lượt đến hạn

  @Get('du-an/:projectId/an-toan/ke-hoach-kiem-tra')
  async schedules(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const rows = await scoped.inspectionSchedule.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } });
    const done = await this.doneRounds(scoped, rows.map((r) => r.id));
    const today = vnDay();
    return rows.map((s) => this.scheduleOut(s, done.get(s.id) ?? new Set(), today));
  }

  @Post('du-an/:projectId/an-toan/ke-hoach-kiem-tra')
  async createSchedule(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', projectId);
    const input = parseInput(ScheduleCreate, body);
    const tpl = await this.activeTemplate(input.maMau, projectId);
    if (input.nguoiDuocGiaoId && !(await this.prisma.user.findUnique({ where: { id: input.nguoiDuocGiaoId }, select: { id: true } }))) throw new BadRequestException('Người được giao không tồn tại.');
    const frequency = input.tanSuat ?? tpl.frequency;
    const row = await scoped.$transaction(async (tx) => {
      const r = await tx.inspectionSchedule.create({
        data: {
          projectId, templateCode: tpl.code, frequency, startDate: input.tuNgay, endDate: input.denNgay ?? null, assigneeUserId: input.nguoiDuocGiaoId ?? null,
          assigneeRole: input.vaiTroDuocGiao ?? null, note: input.ghiChu ?? null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'InspectionSchedule', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
      return r;
    });
    return this.scheduleOut(row, new Set(), vnDay());
  }

  @Patch('an-toan/ke-hoach-kiem-tra/:id')
  async updateSchedule(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = zUuid.safeParse(id).success ? await scoped.inspectionSchedule.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy kế hoạch kiểm tra.');
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', before.projectId);
    if (before.status === 'KET_THUC') throw new ConflictException('Kế hoạch đã kết thúc, không sửa được.');
    const input = parseInput(SchedulePatch, body);
    if (input.denNgay && input.denNgay < before.startDate) throw new BadRequestException('Đến ngày phải sau hoặc bằng ngày bắt đầu.');
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.inspectionSchedule.update({
        where: { id },
        data: { status: input.trangThai, endDate: input.denNgay, assigneeUserId: input.nguoiDuocGiaoId, assigneeRole: input.vaiTroDuocGiao, note: input.ghiChu },
      });
      await writeAudit(tx, { entityType: 'InspectionSchedule', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
      return r;
    });
    const done = await this.doneRounds(scoped, [id]);
    return this.scheduleOut(after, done.get(id) ?? new Set(), vnDay());
  }

  /** Lượt kiểm tra trong khoảng ngày (mặc định 7 ngày trước đến 7 ngày sau hôm nay): đã kiểm, chưa đến hạn, quá hạn. */
  @Get('du-an/:projectId/an-toan/luot-kiem-tra')
  async rounds(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tuNgay') from?: string, @Query('denNgay') to?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const today = vnDay();
    const lo = from ? parseInput(zDate, from) : new Date(today.getTime() - 7 * 86_400_000);
    const hi = to ? parseInput(zDate, to) : new Date(today.getTime() + 7 * 86_400_000);
    if (lo > hi) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    const schedules = await scoped.inspectionSchedule.findMany({ where: { projectId, status: 'HOAT_DONG' } });
    const done = await this.doneRounds(scoped, schedules.map((s) => s.id));
    const out = [];
    for (const s of schedules) {
      for (const r of roundsBetween(s, lo, hi)) {
        const day = iso(r.ngay) as string;
        const state = done.get(s.id)?.has(day) ? 'DA_KIEM' : iso(r.han)! < iso(today)! ? 'QUA_HAN' : 'CHUA_KIEM';
        out.push({ keHoachId: s.id, maMau: s.templateCode, ngay: day, han: iso(r.han), trangThai: state, nguoiDuocGiaoId: s.assigneeUserId, vaiTroDuocGiao: s.assigneeRole });
      }
    }
    return out.sort((a, b) => a.ngay.localeCompare(b.ngay));
  }

  // ---------------------------------------------------------------- Phiếu kiểm tra

  @Get('du-an/:projectId/an-toan/kiem-tra')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('nhom') group?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const rows = await scoped.fieldInspection.findMany({
      where: {
        projectId,
        domain: { in: [...SAFETY_DOMAINS] },
        ...(status === 'NHAP' || status === 'DA_GUI' ? { status } : {}),
        ...(CHECKLIST_GROUPS.includes(group as (typeof CHECKLIST_GROUPS)[number]) ? { group: group as (typeof CHECKLIST_GROUPS)[number] } : {}),
      },
      include: WITH_RESULTS,
      orderBy: { seq: 'desc' },
      take: 1000,
    });
    return rows.map((r) => this.headerOut(r));
  }

  @Get('an-toan/kiem-tra/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const r = await this.inspectionOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', r.projectId);
    return this.view(r, me);
  }

  @Post('du-an/:projectId/an-toan/kiem-tra')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', projectId);
    const input = parseInput(InspectionCreate, body);
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;
    const inspectedAt = input.ngayGio ?? new Date();
    let tpl: TemplateRow;
    let scheduleId: string | null = null;
    let round: Date | null = null;
    if (input.keHoachId) {
      const s = await scoped.inspectionSchedule.findUnique({ where: { id: input.keHoachId } });
      if (!s || s.projectId !== projectId) throw new BadRequestException('Kế hoạch kiểm tra không thuộc dự án.');
      if (s.status !== 'HOAT_DONG') throw new BadRequestException('Kế hoạch kiểm tra không còn hoạt động.');
      tpl = await this.activeTemplate(s.templateCode, projectId);
      scheduleId = s.id;
      round = roundContaining(s, vnDay(inspectedAt))?.ngay ?? null;
    } else {
      tpl = await this.templateOr404(input.mauId as string);
      if (tpl.group === 'CHAT_LUONG') throw new BadRequestException('Mẫu nhóm chất lượng dùng cho phiếu kiểm tra chất lượng, không dùng cho phiếu an toàn.');
      if (tpl.status !== 'HIEU_LUC') throw new BadRequestException('Mẫu kiểm tra chưa hiệu lực hoặc đã ngừng.');
      if (!templateAppliesTo(tpl, projectId)) throw new BadRequestException('Mẫu kiểm tra không áp cho dự án này.');
    }
    const header = await this.headerData(scoped, projectId, input, tpl);
    try {
      const row = await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
        const seq = ((await tx.fieldInspection.aggregate({ where: { projectId, domain: { in: [...SAFETY_DOMAINS] } }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const r = await tx.fieldInspection.create({
          data: {
            projectId, seq, number: numberOfInspection(seq), domain: domainOfGroup(tpl.group), templateId: tpl.id, templateVersion: tpl.version, group: tpl.group, scheduleId, roundDate: round, inspectedAt,
            inspectorId: me.userId, syncKey: input.khoaDongBo, createdById: me.userId, ...header,
            results: { create: tpl.items.map((i) => ({ projectId, itemId: i.id, sortOrder: i.sortOrder })) },
          },
          include: WITH_RESULTS,
        });
        await writeAudit(tx, { entityType: 'SafetyInspection', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
        return r;
      });
      if (input.ketQua?.length) await this.saveResults(scoped, row, input.ketQua);
      return this.view(await this.inspectionOr404(scoped, row.id), me);
    } catch (error) {
      if (uniqueViolation(error)) {
        const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
        if (again) return again;
        throw new ConflictException('Số phiếu vừa được cấp cho người khác, hãy gửi lại.');
      }
      throw error;
    }
  }

  /** Sửa phiếu nháp (người lập): thông tin chung và kết quả từng mục (chỉ các mục gửi lên). */
  @Put('an-toan/kiem-tra/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.inspectionOr404(scoped, id);
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Phiếu đã gửi không sửa được; ghi bổ sung bằng phiếu mới.');
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập sửa được phiếu kiểm tra.');
    const input = parseInput(InspectionUpdate, body);
    const tpl = await this.templateOr404(before.templateId);
    const header = await this.headerData(scoped, before.projectId, input, tpl);
    await scoped.$transaction(async (tx) => {
      const r = await tx.fieldInspection.update({ where: { id }, data: { ...header, ...(input.ngayGio ? { inspectedAt: input.ngayGio } : {}) } });
      await writeAudit(tx, { entityType: 'SafetyInspection', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
    });
    if (input.ketQua?.length) await this.saveResults(scoped, before, input.ketQua);
    return this.view(await this.inspectionOr404(scoped, id), me);
  }

  /**
   * Gửi phiếu (docs/56 mục 4.4): kiểm theo dòng, chốt tỷ lệ đạt, sinh tồn tại cho mỗi mục không đạt.
   * Gửi lại phiếu đã gửi (mạng chập chờn) trả phiếu đã có, không sinh thêm tồn tại.
   */
  @Post('an-toan/kiem-tra/:id/gui')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.inspectionOr404(scoped, id);
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', before.projectId);
    if (before.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập gửi được phiếu kiểm tra.');
    if (before.status === 'DA_GUI') return { ...(await this.view(before, me)), daGui: true };
    const tpl = await this.templateOr404(before.templateId);
    const items = new Map(tpl.items.map((i) => [i.id, i]));
    const problems = submitProblems(before.results.map((r) => {
      const item = items.get(r.itemId);
      return { sortOrder: r.sortOrder, content: item?.content ?? '', photoRequired: item?.photoRequired ?? true, result: r.result, photoCount: r.photoIds.length, responsibleName: r.responsibleName };
    }));
    if (problems.length) throw new BadRequestException({ message: problems.join(' '), loi: problems });
    const config = await safetyConfig(this.prisma);
    const rate = passRateBasisPoints(before.results.map((r) => r.result));
    try {
      await scoped.$transaction(async (tx) => {
        const n = await tx.fieldInspection.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_GUI', submittedAt: new Date(), passRate: rate } });
        if (n.count === 0) throw new AlreadySubmitted();
        const failed = before.results.filter((r) => r.result === 'KHONG_DAT' && !r.siteIssueId);
        if (failed.length) await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${before.projectId}::uuid FOR UPDATE`;
        let seq = failed.length ? ((await tx.siteIssue.aggregate({ where: { projectId: before.projectId }, _max: { seq: true } }))._max.seq ?? 0) : 0;
        for (const r of failed) {
          const item = items.get(r.itemId) as ChecklistItem;
          seq += 1;
          const issue = await tx.siteIssue.create({ data: this.issueData(config, before, item, r, seq, me.userId) });
          await seedPartyStatus(tx, before.projectId, 'TON_TAI', issue.id);
          await tx.fieldInspectionResult.update({ where: { id: r.id }, data: { siteIssueId: issue.id } });
          await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId: before.projectId, userId: me.userId, after: issue });
        }
        await lockEvidence(tx, INSPECTION_PHOTO, id);
        await writeAudit(tx, { entityType: 'SafetyInspection', entityId: id, action: 'GUI', projectId: before.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_GUI', tyLeDatPhanVan: rate, soTonTai: failed.length } });
      });
    } catch (error) {
      if (!(error instanceof AlreadySubmitted) && !uniqueViolation(error)) throw error;
      // Gửi trùng đồng thời: bản kia đã gửi xong thì trả phiếu đã có; chưa gửi được thì báo gửi lại.
      const now = await this.inspectionOr404(scoped, id);
      if (now.status !== 'DA_GUI') throw new ConflictException('Phiếu đang được gửi từ nơi khác, hãy tải lại rồi gửi lại.');
      return { ...(await this.view(now, me)), daGui: true };
    }
    return this.view(await this.inspectionOr404(scoped, id), me);
  }

  // ---------------------------------------------------------------- Chất thải, quan trắc

  @Get('du-an/:projectId/an-toan/chat-thai')
  async wastes(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const config = await safetyConfig(this.prisma);
    const rows = await scoped.wasteRecord.findMany({ where: { projectId }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 2000 });
    return rows.map((w) => this.wasteOut(w, config));
  }

  @Post('du-an/:projectId/an-toan/chat-thai')
  async createWaste(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', projectId);
    const input = parseInput(WasteInput, body);
    const config = await safetyConfig(this.prisma);
    const type = config.loaiChatThai.find((t) => t.ma === input.loai);
    if (!type) throw new BadRequestException('Loại chất thải không có trong danh mục cấu hình an toàn.');
    if (input.donViThuGomId) await this.ensurePartner(input.donViThuGomId, 'Đơn vị thu gom');
    const row = await scoped.$transaction(async (tx) => {
      const r = await tx.wasteRecord.create({
        data: {
          projectId, date: input.ngay, wasteType: type.ma, quantity: input.khoiLuong, unit: input.donVi ?? type.donVi, destination: input.noiDo ?? null,
          partnerId: input.donViThuGomId ?? null, docNumber: input.soChungTu ?? null, note: input.ghiChu ?? null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'WasteRecord', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
      return r;
    });
    return this.wasteOut(row, config);
  }

  @Get('du-an/:projectId/an-toan/quan-trac')
  async measurements(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const config = await safetyConfig(this.prisma);
    const rows = await scoped.environmentalMeasurement.findMany({ where: { projectId }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 2000 });
    return rows.map((m) => this.measurementOut(m, config));
  }

  @Post('du-an/:projectId/an-toan/quan-trac')
  async createMeasurement(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'KIEM_TRA_AN_TOAN_LAP', projectId);
    const input = parseInput(MeasurementInput, body);
    const config = await safetyConfig(this.prisma);
    const param = config.thongSoQuanTrac.find((t) => t.ma === input.thongSo);
    if (!param) throw new BadRequestException('Thông số quan trắc không có trong danh mục cấu hình an toàn.');
    if (input.donViDoId) await this.ensurePartner(input.donViDoId, 'Đơn vị đo');
    const exceeded = exceedsThreshold(input.giaTri, input.nguong);
    const row = await scoped.$transaction(async (tx) => {
      const r = await tx.environmentalMeasurement.create({
        data: {
          projectId, date: input.ngay, location: input.viTri, parameter: param.ma, value: input.giaTri, unit: input.donVi ?? param.donVi, threshold: input.nguong ?? null,
          exceeded, partnerId: input.donViDoId ?? null, note: input.ghiChu ?? null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'EnvironmentalMeasurement', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
      return r;
    });
    return this.measurementOut(row, config);
  }

  // ---------------------------------------------------------------- Phần trong

  private templateData(input: z.infer<typeof TemplateUpdate>) {
    const appliesTo = input.apDung ?? 'MOI_DU_AN';
    return {
      name: input.ten, group: input.nhom, frequency: input.tanSuat, appliesTo,
      projectIds: appliesTo === 'DANH_SACH_DU_AN' ? [...new Set(input.duAnIds ?? [])] : [],
      machineType: appliesTo === 'LOAI_MAY' ? (input.loaiMay ?? null) : null,
      items: {
        create: input.cacMuc.map((m, i) => ({
          sortOrder: i, subgroup: m.nhomCon || null, content: m.noiDung, severity: m.mucDo, photoRequired: m.batBuocAnh ?? true, legalCode: m.maPhapLy || null,
        })),
      },
    };
  }

  private templateOut(t: TemplateRow) {
    return {
      id: t.id, ma: t.code, phienBan: t.version, phienBanTruocId: t.previousId, ten: t.name, nhom: t.group, tanSuat: t.frequency, apDung: t.appliesTo, duAnIds: t.projectIds,
      loaiMay: t.machineType, trangThai: t.status, hieuLucLuc: t.activatedAt,
      cacMuc: t.items.map((i) => ({ id: i.id, thuTu: i.sortOrder, nhomCon: i.subgroup, noiDung: i.content, mucDo: i.severity, batBuocAnh: i.photoRequired, maPhapLy: i.legalCode })),
    };
  }

  private async templateOr404(id: string): Promise<TemplateRow> {
    const t = zUuid.safeParse(id).success ? await this.prisma.checklistTemplate.findUnique({ where: { id }, include: WITH_ITEMS }) : null;
    if (!t) throw new NotFoundException('Không tìm thấy mẫu kiểm tra.');
    return t;
  }

  /** Phiên bản đang hiệu lực của mã mẫu, áp cho dự án. */
  private async activeTemplate(code: string, projectId: string): Promise<TemplateRow> {
    const t = await this.prisma.checklistTemplate.findFirst({ where: { code, status: 'HIEU_LUC', group: { not: 'CHAT_LUONG' } }, include: WITH_ITEMS, orderBy: { version: 'desc' } });
    if (!t) throw new BadRequestException(`Mẫu kiểm tra ${code} chưa có phiên bản hiệu lực.`);
    if (!templateAppliesTo(t, projectId)) throw new BadRequestException(`Mẫu kiểm tra ${code} không áp cho dự án này.`);
    return t;
  }

  /** Ngày lượt đã có phiếu đã gửi, theo kế hoạch. */
  private async doneRounds(scoped: ScopedPrisma, scheduleIds: string[]): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>();
    if (!scheduleIds.length) return out;
    const rows = await scoped.fieldInspection.findMany({ where: { scheduleId: { in: scheduleIds }, status: 'DA_GUI', roundDate: { not: null } }, select: { scheduleId: true, roundDate: true } });
    for (const r of rows) {
      const set = out.get(r.scheduleId as string) ?? new Set<string>();
      set.add(iso(r.roundDate) as string);
      out.set(r.scheduleId as string, set);
    }
    return out;
  }

  private scheduleOut(s: { id: string; projectId: string; templateCode: string; frequency: (typeof INSPECTION_FREQUENCIES)[number]; startDate: Date; endDate: Date | null; assigneeUserId: string | null; assigneeRole: Role | null; status: string; note: string | null }, done: ReadonlySet<string>, today: Date) {
    const overdue = s.status === 'HOAT_DONG' ? overdueRounds(s, done, today) : [];
    const next = s.status === 'HOAT_DONG' ? roundsBetween(s, today, new Date(today.getTime() + 62 * 86_400_000), 1)[0] : undefined;
    return {
      id: s.id, duAnId: s.projectId, maMau: s.templateCode, tanSuat: s.frequency, tuNgay: iso(s.startDate), denNgay: iso(s.endDate), nguoiDuocGiaoId: s.assigneeUserId,
      vaiTroDuocGiao: s.assigneeRole, trangThai: s.status, ghiChu: s.note,
      luotQuaHan: overdue.map((r) => ({ ngay: iso(r.ngay), han: iso(r.han) })),
      luotKeTiep: next ? { ngay: iso(next.ngay), han: iso(next.han) } : null,
    };
  }

  private async headerData(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof InspectionUpdate>, tpl: TemplateRow) {
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    if (input.mayId) {
      const m = await this.prisma.machine.findUnique({ where: { id: input.mayId }, select: { machineType: true } });
      if (!m) throw new BadRequestException('Máy không tồn tại.');
      if (tpl.appliesTo === 'LOAI_MAY' && tpl.machineType && m.machineType !== tpl.machineType) throw new BadRequestException(`Mẫu này dùng cho loại máy "${tpl.machineType}".`);
    }
    if (input.thietBiId) {
      const e = await scoped.equipment.findUnique({ where: { id: input.thietBiId }, select: { projectId: true } });
      if (!e || e.projectId !== projectId) throw new BadRequestException('Thiết bị không thuộc dự án.');
    }
    const co = [...new Set(input.nguoiCungKiemTraIds ?? [])];
    if (co.length && (await this.prisma.user.count({ where: { id: { in: co } } })) !== co.length) throw new BadRequestException('Có người cùng kiểm tra không tồn tại.');
    return {
      ...(input.nguoiCungKiemTraIds !== undefined ? { coInspectorUserIds: co } : {}),
      ...(input.nguoiCungKiemTraTen !== undefined ? { coInspectorNames: input.nguoiCungKiemTraTen || null } : {}),
      ...(input.khuVuc !== undefined ? { area: input.khuVuc || null } : {}),
      ...(input.hangMucId !== undefined ? { wbsNodeId: input.hangMucId } : {}),
      ...(input.mayId !== undefined ? { machineId: input.mayId } : {}),
      ...(input.thietBiId !== undefined ? { equipmentId: input.thietBiId } : {}),
      ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
    };
  }

  /** Ghi kết quả các mục gửi lên; ảnh phải là tệp đã tải lên chính phiếu này. */
  private async saveResults(scoped: ScopedPrisma, ins: InspectionRow, results: z.infer<typeof ResultInput>[]) {
    const byItem = new Map(ins.results.map((r) => [r.itemId, r]));
    const seen = new Set<string>();
    for (const r of results) {
      if (!byItem.has(r.mucId)) throw new BadRequestException('Có mục không thuộc mẫu của phiếu này.');
      if (seen.has(r.mucId)) throw new BadRequestException('Một mục bị ghi kết quả hai lần.');
      seen.add(r.mucId);
    }
    const photoIds = [...new Set(results.flatMap((r) => r.anhIds ?? []))];
    if (photoIds.length) {
      const files = await scoped.attachment.findMany({ where: { id: { in: photoIds } }, select: { id: true, entityType: true, entityId: true } });
      const ok = new Set(files.filter((f) => f.entityType === INSPECTION_PHOTO && f.entityId === ins.id).map((f) => f.id));
      if (photoIds.some((p) => !ok.has(p))) throw new BadRequestException('Ảnh không thuộc phiếu kiểm tra này (tải ảnh lên phiếu trước).');
    }
    const partnerIds = [...new Set(results.map((r) => r.doiTacChiuTrachNhiemId).filter((v): v is string => Boolean(v)))];
    if (partnerIds.length && (await this.prisma.partner.count({ where: { id: { in: partnerIds } } })) !== partnerIds.length) throw new BadRequestException('Đối tác chịu trách nhiệm không tồn tại.');
    await scoped.$transaction(async (tx) => {
      for (const r of results) {
        const row = byItem.get(r.mucId) as FieldInspectionResult;
        await tx.fieldInspectionResult.update({
          where: { id: row.id },
          data: {
            ...(r.ketQua !== undefined ? { result: r.ketQua } : {}),
            ...(r.ghiChu !== undefined ? { note: r.ghiChu || null } : {}),
            ...(r.anhIds !== undefined ? { photoIds: [...new Set(r.anhIds)] } : {}),
            ...(r.nguoiChiuTrachNhiem !== undefined ? { responsibleName: r.nguoiChiuTrachNhiem || null } : {}),
            ...(r.doiTacChiuTrachNhiemId !== undefined ? { responsiblePartnerId: r.doiTacChiuTrachNhiemId } : {}),
          },
        });
      }
    });
  }

  private issueData(config: SafetyConfig, ins: FieldInspection, item: ChecklistItem, r: FieldInspectionResult, seq: number, userId: string) {
    const title = item.content.length > 300 ? `${item.content.slice(0, 297)}...` : item.content;
    return {
      projectId: ins.projectId, seq, number: issueNumberOf('TT', seq), kind: issueKindOfGroup(ins.group), severity: item.severity, title,
      description: [`Sinh từ phiếu kiểm tra ${ins.number}, mục ${r.sortOrder + 1}.`, r.note].filter(Boolean).join(' '),
      location: ins.area ?? `Theo phiếu kiểm tra ${ins.number}`, wbsNodeId: ins.wbsNodeId, responsibleName: (r.responsibleName as string).trim(),
      responsiblePartnerId: r.responsiblePartnerId, dueDate: issueDueDate(config, item.severity, ins.inspectedAt), createdById: userId,
      sourceType: 'KIEM_TRA_AN_TOAN' as const, sourceId: r.id,
    };
  }

  private headerOut(r: InspectionRow) {
    const counts = { DAT: 0, KHONG_DAT: 0, KHONG_AP_DUNG: 0, CHUA_CHAM: 0 };
    for (const x of r.results) counts[x.result ?? 'CHUA_CHAM'] += 1;
    return {
      id: r.id, duAnId: r.projectId, so: r.number, mauId: r.templateId, phienBanMau: r.templateVersion, nhom: r.group, keHoachId: r.scheduleId, ngayLuot: iso(r.roundDate),
      ngayGio: r.inspectedAt, nguoiKiemTraId: r.inspectorId, nguoiCungKiemTraIds: r.coInspectorUserIds, nguoiCungKiemTraTen: r.coInspectorNames, khuVuc: r.area,
      hangMucId: r.wbsNodeId, mayId: r.machineId, thietBiId: r.equipmentId, ghiChu: r.note, trangThai: r.status, guiLuc: r.submittedAt, khoaDongBo: r.syncKey,
      tyLeDatPhanVan: r.status === 'DA_GUI' ? r.passRate : passRateBasisPoints(r.results.map((x) => x.result)), congThucTyLeDat: PASS_RATE_FORMULA, soMuc: counts,
    };
  }

  private async view(r: InspectionRow, me: UserContext) {
    const tpl = await this.templateOr404(r.templateId);
    const items = new Map(tpl.items.map((i) => [i.id, i]));
    const issueIds = r.results.map((x) => x.siteIssueId).filter((v): v is string => Boolean(v));
    const issues = issueIds.length ? await this.prisma.siteIssue.findMany({ where: { id: { in: issueIds } }, select: { id: true, number: true, status: true, dueDate: true } }) : [];
    const issueOf = new Map(issues.map((i) => [i.id, i]));
    const serious = r.results.filter((x) => x.result === 'KHONG_DAT' && items.get(x.itemId)?.severity === 'NGHIEM_TRONG');
    return {
      ...this.headerOut(r),
      tenMau: tpl.name, maMau: tpl.code,
      suaDuoc: r.status === 'NHAP' && r.createdById === me.userId,
      canhBao: serious.length ? [SERIOUS_FAIL_NOTE] : [],
      goiYLenhDung: serious.length > 0,
      ketQua: r.results.map((x) => {
        const item = items.get(x.itemId);
        const issue = x.siteIssueId ? issueOf.get(x.siteIssueId) : undefined;
        return {
          id: x.id, mucId: x.itemId, thuTu: x.sortOrder, nhomCon: item?.subgroup ?? null, noiDung: item?.content ?? '', mucDo: item?.severity ?? null, batBuocAnh: item?.photoRequired ?? true,
          maPhapLy: item?.legalCode ?? null, ketQua: x.result, ghiChu: x.note, anhIds: x.photoIds, nguoiChiuTrachNhiem: x.responsibleName, doiTacChiuTrachNhiemId: x.responsiblePartnerId,
          tonTai: issue ? { id: issue.id, so: issue.number, trangThai: issue.status, hanSua: iso(issue.dueDate) } : null,
        };
      }),
    };
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    // Tra không qua lớp lọc để phát hiện khóa trùng của người khác, nhưng chỉ trả nội dung khi đúng người lập, đúng dự án.
    const existing = await this.prisma.fieldInspection.findUnique({ where: { syncKey }, select: { id: true, createdById: true, projectId: true, domain: true } });
    if (!existing) return null;
    if (existing.createdById !== me.userId || existing.projectId !== projectId || existing.domain === 'CHAT_LUONG') throw new ConflictException('Khóa đồng bộ đã được dùng cho một phiếu kiểm tra khác.');
    return { ...(await this.view(await this.inspectionOr404(scoped, existing.id), me)), daCo: true };
  }

  private wasteOut(w: { id: string; projectId: string; date: Date; wasteType: string; quantity: { toString(): string }; unit: string; destination: string | null; partnerId: string | null; docNumber: string | null; note: string | null; createdById: string }, config: SafetyConfig) {
    return {
      id: w.id, duAnId: w.projectId, ngay: iso(w.date), loai: w.wasteType, tenLoai: config.loaiChatThai.find((t) => t.ma === w.wasteType)?.ten ?? w.wasteType, khoiLuong: w.quantity.toString(),
      donVi: w.unit, noiDo: w.destination, donViThuGomId: w.partnerId, soChungTu: w.docNumber, ghiChu: w.note, nguoiGhiId: w.createdById,
    };
  }

  private measurementOut(m: { id: string; projectId: string; date: Date; location: string; parameter: string; value: { toString(): string }; unit: string; threshold: { toString(): string } | null; exceeded: boolean; partnerId: string | null; note: string | null; createdById: string }, config: SafetyConfig) {
    return {
      id: m.id, duAnId: m.projectId, ngay: iso(m.date), viTri: m.location, thongSo: m.parameter, tenThongSo: config.thongSoQuanTrac.find((t) => t.ma === m.parameter)?.ten ?? m.parameter,
      giaTri: m.value.toString(), donVi: m.unit, nguong: m.threshold?.toString() ?? null, vuotNguong: m.exceeded, donViDoId: m.partnerId, ghiChu: m.note, nguoiGhiId: m.createdById,
      canhBao: m.exceeded ? ['Giá trị vượt ngưỡng đã nhập theo hồ sơ môi trường của dự án — cân nhắc mở sự cố môi trường.'] : [],
      goiYMoSuCo: m.exceeded,
    };
  }

  private async ensurePartner(id: string, label: string) {
    if (!(await this.prisma.partner.findUnique({ where: { id }, select: { id: true } }))) throw new BadRequestException(`${label} không tồn tại trong danh mục đối tác.`);
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async inspectionOr404(scoped: ScopedPrisma, id: string): Promise<InspectionRow> {
    const r = zUuid.safeParse(id).success ? await scoped.fieldInspection.findUnique({ where: { id }, include: WITH_RESULTS }) : null;
    if (!r || r.domain === 'CHAT_LUONG') throw new NotFoundException('Không tìm thấy phiếu kiểm tra.');
    return r;
  }
}

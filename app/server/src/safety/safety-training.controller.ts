// M23-6 (docs/56 mục 3.6, 4.6, 4.9; kiểm thử M23 số 7, 11): huấn luyện an toàn và thẻ — API (phần lõi).
// - Nhóm đối tượng huấn luyện (SafetyTrainingGroup): danh mục ĐỂ TRỐNG, pháp chế nhập (AN_TOAN_CAU_HINH). Trống → "chưa có quy định được nhập".
// - Yêu cầu huấn luyện (SafetyTrainingRequirement, HUAN_LUYEN_AT_SUA): áp cho nhóm / nghề / chức danh / loại việc nguy hiểm, loại chứng chỉ
//   phải có còn hạn, chu kỳ huấn luyện lại. Mã quy tắc đề xuất PL-67 (CHUA-DOI-CHIEU) — chỉ cảnh báo, không chặn chấm công hay vào cổng.
// - Hồ sơ an toàn người lao động (WorkerSafetyProfile): đúng một trong công nhân / nhân viên; KHÔNG có trường sức khỏe (PL-17).
// - Thẻ, chứng chỉ của công nhân: bảng chứng chỉ chung M19 (EmployeeCertificate.workerId) — công nhân thầu phụ không có hồ sơ nhân viên vẫn
//   có thẻ. Mã QR ngẫu nhiên (không họ tên, không số giấy tờ); thu hồi = đổi mã, mã cũ hết dùng.
// - Trang tra QR: chỉ người đã đăng nhập; chỉ hiện khi người quét có quyền xem dự án nơi người lao động đang được điều động hôm nay
//   (hoặc phòng an toàn cấp công ty). Người ngoài dự án quét: "không tìm thấy" (không lộ có hay không).
// - Đủ điều kiện theo ngày cho một loại việc (safety-training-calc.ts).
// M23-6b: khóa phổ biến nội quy theo dự án (safety-induction.ts — buổi họp có cờ sinh TrainingAttendance), gợi ý kế hoạch đào tạo năm cho
// người đến chu kỳ huấn luyện lại, bản quét thẻ (Attachment entityType EmployeeCertificate, chỉ đọc, ghi qua đây — đường dẫn /tep chung không
// trả loại này). Nhắc thẻ sắp hết hạn và huấn luyện lại ở safety-training-reminders.ts.
// M23-10b: bảng người đang ở dự án × trạng thái huấn luyện (safety-training-roster.ts), lọc "thiếu" / "sắp hết hạn"; đội trưởng chỉ thấy tổ
// mình là tổ trưởng. Dữ liệu in thẻ an toàn có QR (mã QR chỉ là chuỗi ngẫu nhiên, không chứa họ tên) cho người có HUAN_LUYEN_AT_SUA.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { uploadDir } from '../attachments/attachments.controller.js';
import { chatFileName, inspectChatFile } from '../chat/chat-files.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { inductedWorkerIds, SITE_INDUCTION_COURSE_KINDS } from './safety-briefing-calc.js';
import { NO_REGULATION_TEXT, PL67_CODE, safetyConfig } from './safety-config.js';
import { ensureInductionCourse } from './safety-induction.js';
import { deployedPeople, peopleWithCerts, retrainingSuggestions } from './safety-training-reminders.js';
import { matchesFilter, ROSTER_FILTERS, rosterRow, type RosterFilter } from './safety-training-roster.js';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import { certificateValidOn, eligibility, newQrToken, type TrainingPersonLite, type TrainingRequirementLite } from './safety-training-calc.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zCode = z.string().trim().min(1, 'Cần ghi mã.').max(50).regex(/^[A-Za-z0-9_.-]+$/, 'Mã chỉ gồm chữ không dấu, số, dấu gạch.');

const GroupCreate = z.object({ ma: zCode, ten: z.string().trim().min(1, 'Cần ghi tên nhóm.').max(300), ghiChu: zText(2000) }).strict();
const GroupUpdate = z.object({ ten: z.string().trim().min(1).max(300).optional(), ghiChu: zText(2000), conDung: z.boolean().optional() }).strict();
const RequirementFields = {
  ten: z.string().trim().min(1, 'Cần ghi tên yêu cầu.').max(300),
  nhomId: zUuid.nullable().optional(),
  nghe: z.string().trim().min(1).max(100).nullable().optional(),
  chucDanhId: zUuid.nullable().optional(),
  loaiViecId: zUuid.nullable().optional(),
  khoaId: zUuid.nullable().optional(),
  loaiChungChi: z.string().trim().min(1, 'Cần chọn loại chứng chỉ hoặc thẻ.').max(100),
  chuKyThang: z.number().int().min(1).max(240).nullable().optional(),
  ghiChu: zText(2000),
};
const RequirementCreate = z.object(RequirementFields).strict();
const RequirementUpdate = z.object({ ...RequirementFields, ten: RequirementFields.ten.optional(), loaiChungChi: RequirementFields.loaiChungChi.optional(), conDung: z.boolean().optional() }).strict();
const SubjectInput = z.object({ congNhanId: zUuid.optional(), nhanVienId: zUuid.optional() }).strict()
  .refine((v) => Boolean(v.congNhanId) !== Boolean(v.nhanVienId), { message: 'Chọn đúng một trong: công nhân, nhân viên.', path: ['congNhanId'] });
/** Hồ sơ an toàn: chỉ nhóm đối tượng và ghi chú — không nhận trường sức khỏe (PL-17). */
const ProfileInput = z.object({ congNhanId: zUuid.optional(), nhanVienId: zUuid.optional(), nhomId: zUuid.nullable().optional(), ghiChu: zText(2000) }).strict()
  .refine((v) => Boolean(v.congNhanId) !== Boolean(v.nhanVienId), { message: 'Chọn đúng một trong: công nhân, nhân viên.', path: ['congNhanId'] });
const WorkerCardInput = z.object({
  loaiChungChi: z.string().trim().min(1, 'Cần chọn loại chứng chỉ hoặc thẻ.').max(100),
  loaiMay: zText(100),
  so: zText(100),
  noiCap: zText(300),
  ngayCap: zDate.nullable().optional(),
  ngayHetHan: zDate.nullable().optional(),
  ghiChu: zText(2000),
}).strict().refine((v) => !v.ngayCap || !v.ngayHetHan || v.ngayCap <= v.ngayHetHan, { message: 'Ngày hết hạn phải sau ngày cấp.', path: ['ngayHetHan'] });

/** Bản quét thẻ: ảnh hoặc PDF, tối đa 10 MB. */
const CARD_SCAN_MAX_BYTES = 10 * 1024 * 1024;
const CARD_SCAN_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const CARD_SCAN_ENTITY = 'EmployeeCertificate';

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
function vnToday(at: Date = new Date()): Date {
  return new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

interface Person extends TrainingPersonLite {
  workerId: string | null;
  employeeId: string | null;
  fullName: string;
  crewId: string | null;
}

@Controller()
export class SafetyTrainingController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Nhóm đối tượng (danh mục để trống, pháp chế nhập)

  @Get('an-toan/nhom-huan-luyen')
  async groups(@CurrentUser() me: UserContext) {
    this.requireView(me);
    const rows = await this.prisma.safetyTrainingGroup.findMany({ orderBy: { code: 'asc' } });
    return { danhSach: rows.map((g) => ({ id: g.id, ma: g.code, ten: g.name, ghiChu: g.note, conDung: g.active })), ghiChuPhapLy: rows.length ? null : NO_REGULATION_TEXT, trangThaiPhapLy: 'CHUA-DOI-CHIEU' };
  }

  @Post('an-toan/nhom-huan-luyen')
  async createGroup(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(GroupCreate, body);
    if (await this.prisma.safetyTrainingGroup.findUnique({ where: { code: input.ma } })) throw new ConflictException('Mã nhóm đã có.');
    const g = await this.prisma.$transaction(async (tx) => {
      const g = await tx.safetyTrainingGroup.create({ data: { code: input.ma, name: input.ten, note: input.ghiChu || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'SafetyTrainingGroup', entityId: g.id, action: 'TAO', projectId: null, userId: me.userId, after: g });
      return g;
    });
    return { id: g.id, ma: g.code, ten: g.name, ghiChu: g.note, conDung: g.active };
  }

  @Put('an-toan/nhom-huan-luyen/:id')
  async updateGroup(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const before = zUuid.safeParse(id).success ? await this.prisma.safetyTrainingGroup.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy nhóm đối tượng.');
    const input = parseInput(GroupUpdate, body);
    const g = await this.prisma.$transaction(async (tx) => {
      const g = await tx.safetyTrainingGroup.update({
        where: { id },
        data: { ...(input.ten ? { name: input.ten } : {}), ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}), ...(input.conDung !== undefined ? { active: input.conDung } : {}) },
      });
      await writeAudit(tx, { entityType: 'SafetyTrainingGroup', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: g });
      return g;
    });
    return { id: g.id, ma: g.code, ten: g.name, ghiChu: g.note, conDung: g.active };
  }

  // ---------------------------------------------------------------- Yêu cầu huấn luyện

  @Get('an-toan/yeu-cau-huan-luyen')
  async requirements(@CurrentUser() me: UserContext) {
    this.requireView(me);
    const rows = await this.prisma.safetyTrainingRequirement.findMany({ orderBy: { createdAt: 'asc' } });
    return { danhSach: rows.map((r) => this.requirementOut(r)), ghiChuPhapLy: rows.some((r) => r.active) ? null : NO_REGULATION_TEXT, maQuyTac: PL67_CODE, trangThaiPhapLy: 'CHUA-DOI-CHIEU' };
  }

  @Post('an-toan/yeu-cau-huan-luyen')
  async createRequirement(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(RequirementCreate, body);
    const data = await this.requirementData(input);
    const r = await this.prisma.$transaction(async (tx) => {
      const r = await tx.safetyTrainingRequirement.create({ data: { ...data, name: input.ten, certType: input.loaiChungChi, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'SafetyTrainingRequirement', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
      return r;
    });
    return this.requirementOut(r);
  }

  @Put('an-toan/yeu-cau-huan-luyen/:id')
  async updateRequirement(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.safetyTrainingRequirement.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy yêu cầu huấn luyện.');
    const input = parseInput(RequirementUpdate, body);
    const data = await this.requirementData(input);
    const r = await this.prisma.$transaction(async (tx) => {
      const r = await tx.safetyTrainingRequirement.update({
        where: { id },
        data: { ...data, ...(input.ten ? { name: input.ten } : {}), ...(input.loaiChungChi ? { certType: input.loaiChungChi } : {}), ...(input.conDung !== undefined ? { active: input.conDung } : {}) },
      });
      await writeAudit(tx, { entityType: 'SafetyTrainingRequirement', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.requirementOut(r);
  }

  // ---------------------------------------------------------------- Hồ sơ an toàn người lao động, thẻ của công nhân

  @Get('an-toan/ho-so-nguoi-lao-dong')
  async profile(@CurrentUser() me: UserContext, @Query('congNhanId') congNhanId?: string, @Query('nhanVienId') nhanVienId?: string, @Query('ngay') ngay?: string) {
    this.requireView(me);
    const subject = parseInput(SubjectInput, { ...(congNhanId ? { congNhanId } : {}), ...(nhanVienId ? { nhanVienId } : {}) });
    const person = await this.personOf(subject);
    const day = ngay ? parseInput(zDate, ngay) : vnToday();
    const [certs, cfg] = await Promise.all([this.certsOf(person), nhanSuConfig(this.prisma)]);
    const label = (code: string) => cfg.loaiChungChi.find((t) => t.ma === code)?.ten ?? code;
    const result = await this.eligibilityOf(person, day, null, label);
    const scans = certs.length ? await this.prisma.attachment.findMany({ where: { entityType: CARD_SCAN_ENTITY, entityId: { in: certs.map((c) => c.id) } }, select: { entityId: true } }) : [];
    const scanned = new Set(scans.map((a) => a.entityId));
    return {
      congNhanId: person.workerId, nhanVienId: person.employeeId, hoTen: person.fullName, nhomId: person.groupId, nghe: person.trade,
      chungChi: certs.map((c) => ({
        id: c.id, loai: c.certType, tenLoai: label(c.certType), so: c.number, noiCap: c.issuer, ngayCap: iso(c.issueDate), ngayHetHan: iso(c.expiryDate),
        conHan: certificateValidOn(c, day), nguon: c.source, chuThe: c.workerId ? 'CONG_NHAN' : 'NHAN_VIEN', coMaQr: Boolean(c.qrToken), coAnhThe: scanned.has(c.id),
      })),
      duDieuKien: { ngay: iso(day), ...result, ghiChu: result.trangThai === 'CHUA_CO_YEU_CAU' ? 'Chưa có yêu cầu huấn luyện áp cho người này. ' + NO_REGULATION_TEXT : null },
    };
  }

  @Put('an-toan/ho-so-nguoi-lao-dong')
  async putProfile(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(ProfileInput, body);
    await this.personOf(input);
    if (input.nhomId && !(await this.prisma.safetyTrainingGroup.findUnique({ where: { id: input.nhomId }, select: { id: true } }))) throw new BadRequestException('Nhóm đối tượng không tồn tại.');
    const where = input.congNhanId ? { workerId: input.congNhanId } : { employeeId: input.nhanVienId! };
    const data = { ...(input.nhomId !== undefined ? { groupId: input.nhomId } : {}), ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}), updatedById: me.userId };
    const row = await this.prisma.$transaction(async (tx) => {
      const before = await tx.workerSafetyProfile.findUnique({ where });
      const row = before ? await tx.workerSafetyProfile.update({ where: { id: before.id }, data }) : await tx.workerSafetyProfile.create({ data: { ...where, ...data } });
      await writeAudit(tx, { entityType: 'WorkerSafetyProfile', entityId: row.id, action: before ? 'SUA' : 'TAO', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    return { id: row.id, congNhanId: row.workerId, nhanVienId: row.employeeId, nhomId: row.groupId, ghiChu: row.note };
  }

  /** Thẻ, chứng chỉ nhập tay của công nhân (kể cả công nhân thầu phụ không có hồ sơ nhân viên) — thẻ do đơn vị huấn luyện bên ngoài cấp. */
  @Post('an-toan/cong-nhan/:workerId/the')
  async createWorkerCard(@CurrentUser() me: UserContext, @Param('workerId') workerId: string, @Body() body: unknown) {
    this.requireEdit(me);
    const worker = zUuid.safeParse(workerId).success ? await this.prisma.worker.findUnique({ where: { id: workerId }, select: { id: true } }) : null;
    if (!worker) throw new NotFoundException('Không tìm thấy công nhân.');
    const input = parseInput(WorkerCardInput, body);
    const cfg = await nhanSuConfig(this.prisma);
    const type = cfg.loaiChungChi.find((t) => t.ma === input.loaiChungChi);
    if (!type) throw new BadRequestException('Loại chứng chỉ không có trong cấu hình nhân sự.');
    if (type.vanHanhMay && !input.loaiMay) throw new BadRequestException('Chứng chỉ vận hành máy cần ghi loại máy.');
    const c = await this.prisma.$transaction(async (tx) => {
      const c = await tx.employeeCertificate.create({
        data: {
          workerId, certType: input.loaiChungChi, machineType: type.vanHanhMay ? input.loaiMay || null : null, number: input.so || null, issuer: input.noiCap || null,
          issueDate: input.ngayCap ?? null, expiryDate: input.ngayHetHan ?? null, source: 'NHAP_TAY', note: input.ghiChu || null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'EmployeeCertificate', entityId: c.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...c, qrToken: undefined } });
      return c;
    });
    return { id: c.id, congNhanId: c.workerId, loai: c.certType, so: c.number, ngayCap: iso(c.issueDate), ngayHetHan: iso(c.expiryDate), nguon: c.source };
  }

  /** Cấp hoặc đổi mã QR của thẻ (thu hồi thẻ = đổi mã; mã cũ hết dùng ngay). Mã không chứa họ tên, số giấy tờ. */
  @Post('an-toan/chung-chi/:id/qr')
  async issueQr(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const c = zUuid.safeParse(id).success ? await this.prisma.employeeCertificate.findUnique({ where: { id }, select: { id: true, qrToken: true } }) : null;
    if (!c) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    const token = newQrToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.employeeCertificate.update({ where: { id }, data: { qrToken: token } });
      // Vết thao tác không chép mã (mã là chìa khóa tra thẻ).
      await writeAudit(tx, { entityType: 'EmployeeCertificate', entityId: id, action: c.qrToken ? 'DOI_MA_QR' : 'CAP_MA_QR', projectId: null, userId: me.userId, after: { daThuHoiMaCu: Boolean(c.qrToken) } });
    });
    return { chungChiId: id, maQr: token, duongDan: `an-toan/qr/${token}`, daThuHoiMaCu: Boolean(c.qrToken) };
  }

  /**
   * Trang gọn khi quét QR (người đã đăng nhập). Chỉ hiện khi người quét xem được dự án nơi người lao động đang được điều động hôm nay
   * (hoặc là phòng an toàn cấp công ty). Không đúng điều kiện, mã đã thu hồi hay không có: cùng một câu "không tìm thấy".
   */
  @Get('an-toan/qr/:token')
  async scan(@CurrentUser() me: UserContext, @Param('token') token: string) {
    const notFound = () => new NotFoundException('Không tìm thấy thẻ, hoặc bạn không có quyền xem người này.');
    if (me.external || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw notFound();
    const c = await this.prisma.employeeCertificate.findUnique({ where: { qrToken: token } });
    if (!c) throw notFound();
    const person = await this.personOf(c.workerId ? { congNhanId: c.workerId } : { nhanVienId: c.employeeId! });
    const today = vnToday();
    const projectIds = await this.deployedProjects(person, today);
    const visible = projectIds.filter((p) => can(me, 'AN_TOAN_XEM', p) || can(me, 'DU_AN_XEM', p));
    if (!visible.length && !can(me, 'HUAN_LUYEN_AT_SUA', null)) throw notFound();
    const [cfg, projects, crew, inducted] = await Promise.all([
      nhanSuConfig(this.prisma),
      visible.length ? this.prisma.project.findMany({ where: { id: { in: visible } }, select: { id: true, code: true, name: true } }) : [],
      person.crewId ? this.prisma.crew.findUnique({ where: { id: person.crewId }, select: { name: true } }) : null,
      Promise.all(visible.map(async (p) => [p, person.workerId ? (await inductedWorkerIds(this.prisma, p, [person.workerId])).has(person.workerId) : null] as const)),
    ]);
    const label = (code: string) => cfg.loaiChungChi.find((t) => t.ma === code)?.ten ?? code;
    const inductedOf = new Map(inducted);
    const workTypes = await this.prisma.hazardousWorkType.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
    const scan = await this.latestScan(c.id);
    const eligible: { ma: string; ten: string }[] = [];
    let anyRequirement = false;
    for (const w of workTypes) {
      const r = await this.eligibilityOf(person, today, w.id, label);
      if (r.trangThai !== 'CHUA_CO_YEU_CAU') anyRequirement = true;
      if (r.trangThai === 'DU') eligible.push({ ma: w.code, ten: w.name });
    }
    return {
      hoTen: person.fullName,
      to: crew?.name ?? null,
      anhThe: scan ? `an-toan/chung-chi/${c.id}/anh-the` : null,
      the: { loai: c.certType, tenLoai: label(c.certType), so: c.number, ngayHetHan: iso(c.expiryDate), conHan: certificateValidOn(c, today) },
      duAn: projects.map((p) => ({ duAnId: p.id, ma: p.code, ten: p.name, daPhoBienNoiQuy: inductedOf.get(p.id) ?? null })),
      loaiViecDuDieuKien: eligible,
      ghiChu: anyRequirement ? null : `Chưa có yêu cầu huấn luyện theo loại việc. ${NO_REGULATION_TEXT}`,
    };
  }

  /** M23-6b: đính kèm bản quét thẻ, chứng chỉ (thẻ do đơn vị huấn luyện bên ngoài cấp). Ảnh JPEG/PNG/WebP hoặc PDF. Gửi lại thì bản mới thay bản cũ khi xem. */
  @Post('an-toan/chung-chi/:id/anh-the')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: CARD_SCAN_MAX_BYTES } }))
  async uploadScan(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: { buffer?: Buffer; originalname?: string } | undefined) {
    this.requireEdit(me);
    const c = zUuid.safeParse(id).success ? await this.prisma.employeeCertificate.findUnique({ where: { id }, select: { id: true } }) : null;
    if (!c) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const fileName = chatFileName(file.originalname ?? 'the');
    const checked = inspectChatFile(fileName, file.buffer);
    if (!checked.ok) throw new BadRequestException(checked.message);
    if (!CARD_SCAN_TYPES.includes(checked.mimeType)) throw new BadRequestException('Bản quét thẻ phải là ảnh (JPEG, PNG, WebP) hoặc PDF.');
    const hash = createHash('sha256').update(file.buffer).digest('hex');
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const a = await this.prisma.$transaction(async (tx) => {
      const a = await tx.attachment.create({ data: { projectId: null, entityType: CARD_SCAN_ENTITY, entityId: id, fileName, mimeType: checked.mimeType, size: file.buffer!.length, sha256: hash, storageKey, uploadedById: me.userId } });
      await writeAudit(tx, { entityType: 'EmployeeCertificate', entityId: id, action: 'THEM_ANH_THE', projectId: null, userId: me.userId, after: { tepId: a.id, tenTep: fileName } });
      return a;
    });
    return { chungChiId: id, tepId: a.id, tenTep: a.fileName, loai: a.mimeType, duongDan: `an-toan/chung-chi/${id}/anh-the` };
  }

  /** Xem bản quét thẻ mới nhất: người xem huấn luyện an toàn. */
  @Get('an-toan/chung-chi/:id/anh-the')
  async downloadScan(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    this.requireView(me);
    const a = zUuid.safeParse(id).success ? await this.latestScan(id) : null;
    if (!a) throw new NotFoundException('Chứng chỉ chưa có bản quét thẻ.');
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), a.storageKey));
    } catch {
      throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    }
    if (createHash('sha256').update(content).digest('hex') !== a.sha256) throw new ConflictException('Tệp trên máy chủ không khớp mã băm đã lưu.');
    return new StreamableFile(content, { type: a.mimeType, disposition: `inline; filename*=UTF-8''${encodeURIComponent(a.fileName)}` });
  }

  // ---------------------------------------------------------------- Phổ biến nội quy theo dự án, gợi ý kế hoạch đào tạo năm (M23-6b)

  /** Khóa phổ biến nội quy công trường của dự án (null khi chưa tạo). */
  @Get('du-an/:projectId/an-toan/khoa-pho-bien-noi-quy')
  async inductionCourse(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    await this.visibleProject(me, projectId);
    if (!can(me, 'AN_TOAN_XEM', projectId) && !can(me, 'HUAN_LUYEN_AT_SUA', projectId)) throw new ForbiddenException('Bạn không có quyền xem huấn luyện an toàn của dự án (cần quyền AN_TOAN_XEM).');
    const course = await this.prisma.trainingCourse.findUnique({ where: { projectId } });
    if (!course) return { khoa: null, soBuoi: 0, soNguoiDaPhoBien: 0 };
    const [sessions, people] = await Promise.all([
      this.prisma.trainingSession.count({ where: { courseId: course.id } }),
      this.prisma.trainingAttendance.findMany({ where: { present: true, session: { courseId: course.id } }, distinct: ['workerId', 'employeeId'], select: { workerId: true, employeeId: true } }),
    ]);
    return { khoa: { id: course.id, ma: course.code, ten: course.name, loai: course.kind }, soBuoi: sessions, soNguoiDaPhoBien: people.length };
  }

  /** Tạo khóa phổ biến nội quy cho dự án (đã có thì trả khóa đã có). Người phụ trách huấn luyện hoặc người lập họp đầu ca của dự án. */
  @Post('du-an/:projectId/an-toan/khoa-pho-bien-noi-quy')
  async createInductionCourse(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    await this.visibleProject(me, projectId);
    if (me.external || (!can(me, 'HUAN_LUYEN_AT_SUA', projectId) && !can(me, 'HOP_AN_TOAN_LAP', projectId))) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền HUAN_LUYEN_AT_SUA hoặc HOP_AN_TOAN_LAP).');
    }
    const { course, created } = await this.prisma.$transaction(async (tx) => {
      const r = await ensureInductionCourse(tx, projectId, me.userId);
      if (r.created) await writeAudit(tx, { entityType: 'TrainingCourse', entityId: r.course.id, action: 'TAO', projectId, userId: me.userId, after: r.course });
      return r;
    });
    return { khoa: { id: course.id, ma: course.code, ten: course.name, loai: course.kind }, moiTao: created };
  }

  /**
   * Gợi ý kế hoạch đào tạo năm (M19) từ chu kỳ huấn luyện lại (docs/56 mục 4.6): theo yêu cầu, người sẽ đến chu kỳ trong năm, khóa, quý dự kiến.
   * Chỉ gợi ý — người lập kế hoạch tự thêm dòng. Chưa có yêu cầu có chu kỳ → danh sách trống, ghi "chưa có quy định được nhập".
   */
  @Get('dao-tao/ke-hoach/goi-y-huan-luyen-lai')
  async retrainingPlan(@CurrentUser() me: UserContext, @Query('nam') nam?: string) {
    if (me.external || (!canAnywhere(me, 'DAO_TAO_SUA') && !canAnywhere(me, 'HUAN_LUYEN_AT_SUA'))) throw new ForbiddenException('Bạn không có quyền lập kế hoạch đào tạo (cần quyền DAO_TAO_SUA).');
    const now = new Date();
    const year = nam === undefined ? Number(vnToday(now).toISOString().slice(0, 4)) : Number(nam);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BadRequestException('Năm không hợp lệ.');
    const lines = await retrainingSuggestions(this.prisma, year, now);
    const anyCycle = lines.length > 0 || (await this.prisma.safetyTrainingRequirement.count({ where: { active: true, retrainMonths: { not: null } } })) > 0;
    return { nam: year, dong: lines, ghiChu: anyCycle ? null : `Chưa có yêu cầu huấn luyện có chu kỳ. ${NO_REGULATION_TEXT}`, maQuyTac: PL67_CODE, trangThaiPhapLy: 'CHUA-DOI-CHIEU' };
  }

  /** Đủ điều kiện của một người cho một loại việc tại ngày (docs/56 mục 4.6). Chỉ cảnh báo, không chặn. */
  @Get('an-toan/du-dieu-kien')
  async eligibilityApi(@CurrentUser() me: UserContext, @Query('congNhanId') congNhanId?: string, @Query('nhanVienId') nhanVienId?: string, @Query('ngay') ngay?: string, @Query('loaiViecId') loaiViecId?: string) {
    this.requireView(me);
    const subject = parseInput(SubjectInput, { ...(congNhanId ? { congNhanId } : {}), ...(nhanVienId ? { nhanVienId } : {}) });
    const person = await this.personOf(subject);
    const day = ngay ? parseInput(zDate, ngay) : vnToday();
    const workTypeId = loaiViecId ? parseInput(zUuid, loaiViecId) : null;
    if (workTypeId && !(await this.prisma.hazardousWorkType.findUnique({ where: { id: workTypeId }, select: { id: true } }))) throw new BadRequestException('Loại việc nguy hiểm không tồn tại.');
    const cfg = await nhanSuConfig(this.prisma);
    const result = await this.eligibilityOf(person, day, workTypeId, (code) => cfg.loaiChungChi.find((t) => t.ma === code)?.ten ?? code);
    return {
      ngay: iso(day), loaiViecId: workTypeId, ...result, maQuyTac: PL67_CODE, chiCanhBao: true,
      ghiChu: result.trangThai === 'CHUA_CO_YEU_CAU' ? `Chưa có yêu cầu huấn luyện áp cho người này. ${NO_REGULATION_TEXT}` : null,
    };
  }

  // ---------------------------------------------------------------- Bảng huấn luyện – thẻ của dự án, in thẻ (M23-10b)

  /**
   * Người đang ở dự án tại ngày xem × trạng thái huấn luyện (docs/56 mục 6.1 thẻ Huấn luyện – Thẻ). `loc` = thieu | sap-het-han.
   * Tính một lần cho cả danh sách, không gọi từng người. Chỉ cảnh báo (PL-67, CHUA-DOI-CHIEU).
   */
  @Get('du-an/:projectId/an-toan/huan-luyen')
  async roster(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string, @Query('loc') loc?: string) {
    await this.visibleProject(me, projectId);
    if (me.external || (!can(me, 'AN_TOAN_XEM', projectId) && !can(me, 'HUAN_LUYEN_AT_SUA', projectId))) {
      throw new ForbiddenException('Bạn không có quyền xem huấn luyện an toàn của dự án (cần quyền AN_TOAN_XEM).');
    }
    if (loc !== undefined && loc !== '' && !(ROSTER_FILTERS as readonly string[]).includes(loc)) throw new BadRequestException('Bộ lọc chỉ nhận "thieu" hoặc "sap-het-han".');
    const filter = (loc || null) as RosterFilter | null;
    const day = ngay ? parseInput(zDate, ngay) : vnToday();
    const deployed = (await deployedPeople(this.prisma, [projectId], day)).get(projectId)!;
    const { people: all, certsOf } = await peopleWithCerts(this.prisma, [...deployed.workerIds], [...deployed.employeeIds]);
    const ledCrews = this.crewLeaderOnly(me, projectId)
      ? new Set((await this.prisma.crew.findMany({ where: { leaderUserId: me.userId }, select: { id: true } })).map((c) => c.id))
      : null;
    const people = ledCrews ? all.filter((p) => p.crewId !== null && ledCrews.has(p.crewId)) : all;
    const [requirements, qrTypes, workTypes, cfg, safety, inducted] = await Promise.all([
      this.prisma.safetyTrainingRequirement.findMany({ where: { active: true } }),
      this.prisma.employeeCertificate.findMany({ where: { qrToken: { not: null } }, distinct: ['certType'], select: { certType: true } }),
      this.prisma.hazardousWorkType.findMany({ where: { active: true }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
      nhanSuConfig(this.prisma),
      safetyConfig(this.prisma),
      this.inductedPeople(projectId, people.map((p) => p.workerId).filter((v): v is string => Boolean(v)), people.map((p) => p.employeeId).filter((v): v is string => Boolean(v))),
    ]);
    const crewIds = [...new Set(people.map((p) => p.crewId).filter((v): v is string => Boolean(v)))];
    const groupIds = [...new Set(people.map((p) => p.groupId).filter((v): v is string => Boolean(v)))];
    const [crews, groups] = await Promise.all([
      crewIds.length ? this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, code: true, name: true } }) : [],
      groupIds.length ? this.prisma.safetyTrainingGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    const label = (code: string) => cfg.loaiChungChi.find((t) => t.ma === code)?.ten ?? code;
    const safetyTypes = new Set([...requirements.map((r) => r.certType), ...qrTypes.map((c) => c.certType)]);
    const rows = people
      .map((person) => rosterRow({
        person, certs: certsOf(person), requirements, workTypeIds: workTypes.map((w) => w.id), safetyTypes,
        inducted: (person.workerId !== null && inducted.workers.has(person.workerId)) || (person.employeeId !== null && inducted.employees.has(person.employeeId)),
        day, warnDays: safety.soNgayBaoTruocTheHetHan, label,
      }))
      .sort((a, b) => a.hoTen.localeCompare(b.hoTen, 'vi'));
    const hasRequirement = requirements.length > 0;
    return {
      duAnId: projectId,
      ngay: iso(day),
      loc: filter,
      chiToMinh: ledCrews !== null,
      soNgayBaoTruoc: safety.soNgayBaoTruocTheHetHan,
      loaiViec: workTypes.map((w) => ({ id: w.id, ma: w.code, ten: w.name })),
      toDoi: crews.map((c) => ({ id: c.id, ma: c.code, ten: c.name })),
      nhom: groups.map((g) => ({ id: g.id, ma: g.code, ten: g.name })),
      tong: rows.length,
      soThieu: rows.filter((r) => matchesFilter(r, 'thieu')).length,
      soSapHetHan: rows.filter((r) => matchesFilter(r, 'sap-het-han')).length,
      coYeuCau: hasRequirement,
      ghiChu: hasRequirement ? null : `Chưa có yêu cầu huấn luyện nào. ${NO_REGULATION_TEXT}`,
      maQuyTac: PL67_CODE,
      chiCanhBao: true,
      nguoi: rows.filter((r) => matchesFilter(r, filter)),
    };
  }

  /**
   * Dữ liệu in thẻ an toàn (khổ thẻ, in bằng trình duyệt): họ tên, tổ, loại thẻ, số, hạn và mã QR. Mã QR chỉ là chuỗi ngẫu nhiên — họ tên in
   * bằng chữ trên thẻ, không nằm trong QR. Thẻ chưa có mã thì cấp mã trước (POST an-toan/chung-chi/:id/qr).
   */
  @Get('an-toan/chung-chi/:id/in-the')
  async printCard(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const c = zUuid.safeParse(id).success ? await this.prisma.employeeCertificate.findUnique({ where: { id } }) : null;
    if (!c) throw new NotFoundException('Không tìm thấy chứng chỉ.');
    if (!c.qrToken) throw new ConflictException('Thẻ chưa có mã QR. Bấm "Cấp mã QR" trước khi in.');
    const person = await this.personOf(c.workerId ? { congNhanId: c.workerId } : { nhanVienId: c.employeeId! });
    const [cfg, crew, scan] = await Promise.all([
      nhanSuConfig(this.prisma),
      person.crewId ? this.prisma.crew.findUnique({ where: { id: person.crewId }, select: { name: true } }) : null,
      this.latestScan(c.id),
    ]);
    await writeAudit(this.prisma, { entityType: 'EmployeeCertificate', entityId: c.id, action: 'IN_THE', projectId: null, userId: me.userId, after: { inThe: true } });
    return {
      chungChiId: c.id,
      hoTen: person.fullName,
      to: crew?.name ?? null,
      loai: c.certType,
      tenLoai: cfg.loaiChungChi.find((t) => t.ma === c.certType)?.ten ?? c.certType,
      so: c.number,
      ngayCap: iso(c.issueDate),
      ngayHetHan: iso(c.expiryDate),
      conHan: certificateValidOn(c, vnToday()),
      maQr: c.qrToken,
      anhThe: scan && scan.mimeType.startsWith('image/') ? `an-toan/chung-chi/${c.id}/anh-the` : null,
    };
  }

  // ---------------------------------------------------------------- Nội bộ

  /**
   * Quyền xem huấn luyện ở dự án này CHỈ đến từ vai trò đội trưởng (không có vai trò khác hay quyền cấp riêng nào cho AN_TOAN_XEM,
   * HUAN_LUYEN_AT_SUA) → chỉ thấy người của tổ mình là tổ trưởng (docs/56 mục 4.8).
   */
  private crewLeaderOnly(me: UserContext, projectId: string): boolean {
    const perms = ['AN_TOAN_XEM', 'HUAN_LUYEN_AT_SUA'] as const;
    const viaOther = me.roles.some((r) => (r.projectId === null || r.projectId === projectId) && r.role !== 'DOI_TRUONG' && perms.some((p) => ROLE_PERMISSIONS[r.role].includes(p)))
      || me.grants.some((g) => g.projectId === projectId && (perms as readonly string[]).includes(g.permission));
    return !viaOther;
  }

  /** Công nhân, nhân viên đã được phổ biến nội quy dự án: dự buổi họp đã ghi có cờ phổ biến, hoặc có mặt ở buổi của khóa phổ biến nội quy dự án. */
  private async inductedPeople(projectId: string, workerIds: string[], employeeIds: string[]) {
    const [workers, viaBriefing, viaTraining] = await Promise.all([
      inductedWorkerIds(this.prisma, projectId, workerIds),
      employeeIds.length
        ? this.prisma.safetyBriefingAttendee.findMany({ where: { projectId, employeeId: { in: employeeIds }, briefing: { inductionGiven: true, status: 'DA_GHI', supersededAt: null } }, select: { employeeId: true } })
        : [],
      employeeIds.length
        ? this.prisma.trainingAttendance.findMany({ where: { employeeId: { in: employeeIds }, present: true, session: { projectId, course: { kind: { in: [...SITE_INDUCTION_COURSE_KINDS] } } } }, select: { employeeId: true } })
        : [],
    ]);
    return { workers, employees: new Set([...viaBriefing, ...viaTraining].map((r) => r.employeeId!)) };
  }


  private latestScan(certificateId: string) {
    return this.prisma.attachment.findFirst({ where: { entityType: CARD_SCAN_ENTITY, entityId: certificateId }, orderBy: { createdAt: 'desc' } });
  }

  private async visibleProject(me: UserContext, projectId: string) {
    const p = zUuid.safeParse(projectId).success ? await this.prisma.forUser(me).project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private requireView(me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (!canAnywhere(me, 'AN_TOAN_XEM') && !canAnywhere(me, 'HUAN_LUYEN_AT_SUA')) throw new ForbiddenException('Bạn không có quyền xem huấn luyện an toàn (cần quyền AN_TOAN_XEM).');
  }

  private requireEdit(me: UserContext) {
    if (me.external || !canAnywhere(me, 'HUAN_LUYEN_AT_SUA')) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền HUAN_LUYEN_AT_SUA).');
  }

  private async requirementData(input: Partial<z.infer<typeof RequirementCreate>>) {
    if (input.loaiChungChi) {
      const cfg = await nhanSuConfig(this.prisma);
      if (!cfg.loaiChungChi.some((t) => t.ma === input.loaiChungChi)) throw new BadRequestException('Loại chứng chỉ không có trong cấu hình nhân sự.');
    }
    if (input.nhomId && !(await this.prisma.safetyTrainingGroup.findUnique({ where: { id: input.nhomId }, select: { id: true } }))) throw new BadRequestException('Nhóm đối tượng không tồn tại.');
    if (input.chucDanhId && !(await this.prisma.jobTitle.findUnique({ where: { id: input.chucDanhId }, select: { id: true } }))) throw new BadRequestException('Chức danh không tồn tại.');
    if (input.loaiViecId && !(await this.prisma.hazardousWorkType.findUnique({ where: { id: input.loaiViecId }, select: { id: true } }))) throw new BadRequestException('Loại việc nguy hiểm không tồn tại.');
    if (input.khoaId && !(await this.prisma.trainingCourse.findUnique({ where: { id: input.khoaId }, select: { id: true } }))) throw new BadRequestException('Khóa huấn luyện không tồn tại.');
    return {
      ...(input.nhomId !== undefined ? { groupId: input.nhomId } : {}),
      ...(input.nghe !== undefined ? { trade: input.nghe || null } : {}),
      ...(input.chucDanhId !== undefined ? { jobTitleId: input.chucDanhId } : {}),
      ...(input.loaiViecId !== undefined ? { workTypeId: input.loaiViecId } : {}),
      ...(input.khoaId !== undefined ? { courseId: input.khoaId } : {}),
      ...(input.chuKyThang !== undefined ? { retrainMonths: input.chuKyThang } : {}),
      ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
    };
  }

  private requirementOut(r: TrainingRequirementLite & { courseId: string | null; ruleCode: string; note: string | null }) {
    return {
      id: r.id, ten: r.name, nhomId: r.groupId, nghe: r.trade, chucDanhId: r.jobTitleId, loaiViecId: r.workTypeId, khoaId: r.courseId, loaiChungChi: r.certType,
      chuKyThang: r.retrainMonths, maQuyTac: r.ruleCode, conDung: r.active, ghiChu: r.note,
    };
  }

  private async personOf(subject: { congNhanId?: string; nhanVienId?: string }): Promise<Person> {
    if (subject.congNhanId) {
      const w = await this.prisma.worker.findUnique({ where: { id: subject.congNhanId }, select: { id: true, fullName: true, trade: true, crewId: true, employeeId: true, employee: { select: { jobTitleId: true } } } });
      if (!w) throw new NotFoundException('Không tìm thấy công nhân.');
      const profiles = await this.prisma.workerSafetyProfile.findMany({ where: { OR: [{ workerId: w.id }, ...(w.employeeId ? [{ employeeId: w.employeeId }] : [])] }, select: { workerId: true, groupId: true } });
      const profile = profiles.find((p) => p.workerId === w.id) ?? profiles[0];
      return { workerId: w.id, employeeId: w.employeeId, fullName: w.fullName, crewId: w.crewId, trade: w.trade, jobTitleId: w.employee?.jobTitleId ?? null, groupId: profile?.groupId ?? null };
    }
    const e = await this.prisma.employee.findUnique({ where: { id: subject.nhanVienId! }, select: { id: true, fullName: true, jobTitleId: true } });
    if (!e) throw new NotFoundException('Không tìm thấy nhân viên.');
    const w = await this.prisma.worker.findUnique({ where: { employeeId: e.id }, select: { id: true, trade: true, crewId: true } });
    const profiles = await this.prisma.workerSafetyProfile.findMany({ where: { OR: [{ employeeId: e.id }, ...(w ? [{ workerId: w.id }] : [])] }, select: { employeeId: true, groupId: true } });
    const profile = profiles.find((p) => p.employeeId === e.id) ?? profiles[0];
    return { workerId: w?.id ?? null, employeeId: e.id, fullName: e.fullName, crewId: w?.crewId ?? null, trade: w?.trade ?? null, jobTitleId: e.jobTitleId, groupId: profile?.groupId ?? null };
  }

  private certsOf(person: Person) {
    const or = [...(person.workerId ? [{ workerId: person.workerId }] : []), ...(person.employeeId ? [{ employeeId: person.employeeId }] : [])];
    return this.prisma.employeeCertificate.findMany({ where: { OR: or }, orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }] });
  }

  private async eligibilityOf(person: Person, day: Date, workTypeId: string | null, label: (code: string) => string) {
    const [reqs, certs] = await Promise.all([this.prisma.safetyTrainingRequirement.findMany({ where: { active: true } }), this.certsOf(person)]);
    return eligibility(reqs, person, certs, day, workTypeId, label);
  }

  /** Dự án nơi người này được điều động (XAC_NHAN, DANG_O) phủ ngày `day`: điều lẻ công nhân, tổ của công nhân, hoặc điều động nhân viên. */
  private async deployedProjects(person: Person, day: Date): Promise<string[]> {
    const or = [
      ...(person.workerId ? [{ kind: 'CONG_NHAN' as const, workerId: person.workerId }] : []),
      ...(person.crewId ? [{ kind: 'TO_DOI' as const, crewId: person.crewId }] : []),
      ...(person.employeeId ? [{ kind: 'NHAN_VIEN' as const, employeeId: person.employeeId }] : []),
    ];
    if (!or.length) return [];
    const rows = await this.prisma.resourceAssignment.findMany({
      where: { status: { in: ['XAC_NHAN', 'DANG_O'] }, projectId: { not: null }, fromDate: { lte: day }, AND: [{ OR: [{ toDate: null }, { toDate: { gte: day } }] }, { OR: or }] },
      select: { projectId: true },
    });
    return [...new Set(rows.map((r) => r.projectId!))];
  }
}

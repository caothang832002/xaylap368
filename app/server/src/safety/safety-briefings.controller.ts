// M23-2 (docs/56 mục 3.2, 4.1, 4.8, 4.9 PL-17; kiểm thử M23 số 1, 2): họp an toàn đầu ca — API.
// - Khóa đồng bộ do máy khách sinh: gửi lại cùng khóa trả buổi đã có, không tạo trùng (như nhật ký, thẻ chấm công).
// - Buổi đã ghi (DA_GHI) không sửa đè; đính chính tạo bản mới trỏ về bản cũ (lý do), khi bản mới được ghi thì bản cũ hết hiệu lực.
// - Người dự đúng một trong: công nhân, nhân viên, người dùng, khách (họ tên + đơn vị). KHÔNG có trường số giấy tờ (PL-17).
// - Ảnh chữ ký là Attachment của chính buổi họp, gửi kèm hoặc gửi sau (hàng đợi khi mất mạng) — chỉ dùng cho buổi họp.
// - Điền sẵn danh sách: công nhân CO_MAT của thẻ chấm công cùng ngày, ca, tổ; tổ chưa có thẻ thì người được điều động về dự án ngày đó.
// - Cảnh báo (không chặn): người có mặt ở thẻ đã duyệt mà chưa dự họp; người mới chưa phổ biến nội quy dự án.
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { SafetyBriefing, SafetyBriefingAttendee } from '../generated/prisma/client.js';
import { shiftConfig } from '../labor/labor.controller.js';
import { resolveShift, shiftCodeOf, shiftLabel, shiftWhere } from '../labor/shift-config.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { attendedWorkerIds, briefingCounts, inductedWorkerIds, subjectCount, vnDate } from './safety-briefing-calc.js';
import { ATTENDEE_CONFIRM_METHODS, safetyConfig } from './safety-config.js';
import { recordInductionFromBriefing } from './safety-induction.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ bắt đầu phải có dạng HH:MM.');
const uniqueIds = (label: string) =>
  z.array(zUuid).max(50).refine((a) => new Set(a).size === a.length, `${label} không được trùng nhau.`);

/** Người dự: đúng một chủ thể. `.strict()` để không nhận trường lạ (ví dụ số giấy tờ của khách — PL-17). */
const Attendee = z
  .object({
    congNhanId: zUuid.nullable().optional(),
    nhanVienId: zUuid.nullable().optional(),
    nguoiDungId: zUuid.nullable().optional(),
    khach: z.object({ hoTen: z.string().trim().min(1, 'Khách phải có họ tên.').max(200), donVi: zText(200) }).strict().nullable().optional(),
    cachXacNhan: z.enum(ATTENDEE_CONFIRM_METHODS).optional(),
    chuKyTepId: zUuid.nullable().optional(),
    veSom: z.boolean().optional(),
    ghiChu: zText(500),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (subjectCount({ workerId: a.congNhanId, employeeId: a.nhanVienId, userId: a.nguoiDungId, guestName: a.khach?.hoTen }) !== 1) {
      ctx.addIssue({ code: 'custom', message: 'Mỗi người dự phải là đúng một trong: công nhân, nhân viên, người dùng hoặc khách.' });
    }
  });

const Content = {
  hangMucId: zUuid.nullable().optional(),
  toDoiIds: uniqueIds('Tổ đội').optional(),
  nguoiChuTriId: zUuid.optional(),
  gioBatDau: zTime.nullable().optional(),
  thoiLuongPhut: z.number().int('Thời lượng phải là số phút nguyên.').min(0, 'Thời lượng không được âm.').max(600).optional(),
  chuDeIds: uniqueIds('Chủ đề').optional(),
  noiDungThem: zText(5000),
  thoiTiet: zText(200),
  ghiChu: zText(2000),
  coPhoBienNoiQuy: z.boolean().optional(),
  /** M23-3b (docs/56 mục 3.2): phân tích rủi ro, giấy phép liên quan (để nhắc biện pháp của việc hôm nay) — kiểm tồn tại trong dự án. */
  phanTichIds: uniqueIds('Phân tích rủi ro').optional(),
  giayPhepIds: uniqueIds('Giấy phép').optional(),
  nguoiDu: z.array(Attendee).max(500),
};
const zSyncKey = z.string().min(8).max(100);
const CreateInput = z.object({ khoaDongBo: zSyncKey, ngay: zDate, ca: z.string().trim().min(1, 'Cần chọn ca.').max(20), ghiLuon: z.boolean().optional(), ...Content }).strict();
const UpdateInput = z.object(Content).strict();
const CorrectionInput = z.object({ khoaDongBo: zSyncKey, lyDo: z.string().trim().min(1, 'Phải ghi lý do đính chính.').max(1000), ghiLuon: z.boolean().optional(), ...Content }).strict();
const SignatureInput = z.object({ nguoiDuId: zUuid, tepId: zUuid }).strict();
type ContentInput = z.infer<typeof UpdateInput>;

type BriefingRow = SafetyBriefing & { attendees: SafetyBriefingAttendee[] };
const WITH_ATTENDEES = { attendees: { orderBy: { sortOrder: 'asc' } } } as const;
const numberOf = (seq: number) => `HAT-${String(seq).padStart(4, '0')}`;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

@Controller()
export class SafetyBriefingsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Danh sách, chi tiết

  @Get('du-an/:projectId/an-toan/hop-dau-ca')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tuNgay') from?: string, @Query('denNgay') to?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const date = { ...(from ? { gte: parseInput(zDate, from) } : {}), ...(to ? { lte: parseInput(zDate, to) } : {}) };
    const rows = await scoped.safetyBriefing.findMany({
      where: { projectId, ...(from || to ? { date } : {}) },
      include: { _count: { select: { attendees: true } } },
      orderBy: [{ date: 'desc' }, { seq: 'desc' }],
      take: 500,
    });
    const shifts = await shiftConfig(this.prisma);
    const minMinutes = (await safetyConfig(this.prisma)).thoiLuongHopToiThieuPhut;
    return rows.map((b) => ({
      id: b.id, so: b.number, ngay: iso(b.date), maCa: shiftCodeOf(shifts, b), tenCa: shiftLabel(shifts, b), trangThai: b.status, conHieuLuc: b.supersededAt === null,
      tinhLaDaHop: briefingCounts(b, minMinutes), soNguoiDu: b._count.attendees, thoiLuongPhut: b.durationMinutes, toDoiIds: b.crewIds, nguoiChuTriId: b.leaderUserId,
      dinhChinhChoId: b.correctsBriefingId, coPhoBienNoiQuy: b.inductionGiven,
    }));
  }

  @Get('an-toan/hop-dau-ca/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const b = await this.briefingOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', b.projectId);
    return this.view(scoped, me, b);
  }

  // ---------------------------------------------------------------- Điền sẵn, người có mặt chưa họp

  /**
   * Danh sách điền sẵn (docs/56 mục 3.2; kiểm thử số 2): với mỗi tổ — có thẻ chấm công cùng ngày, ca (thẻ còn hiệu lực) thì lấy công nhân
   * CO_MAT của thẻ; chưa có thẻ thì lấy công nhân được điều động về dự án ngày đó (tổ được điều động → người của tổ; điều lẻ → người đó).
   */
  @Get('du-an/:projectId/an-toan/hop-dau-ca/dien-san')
  async prefill(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string, @Query('ca') ca?: string, @Query('toDoiIds') crewParam?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'HOP_AN_TOAN_LAP', projectId);
    const date = parseInput(zDate, ngay);
    const shifts = await shiftConfig(this.prisma);
    const shift = resolveShift(shifts, ca ?? '');
    const crewIds = parseInput(uniqueIds('Tổ đội').min(1, 'Cần chọn ít nhất một tổ.'), (crewParam ?? '').split(',').map((s) => s.trim()).filter(Boolean));
    const crews = await this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, code: true, name: true } });
    if (crews.length !== crewIds.length) throw new BadRequestException('Có tổ đội không tồn tại.');

    // Thẻ còn hiệu lực: chưa bị thay (supersededAt null) và là thẻ gốc hoặc bản đính chính đã duyệt.
    const sheets = await scoped.timesheet.findMany({
      where: { projectId, date, crewId: { in: crewIds }, supersededAt: null, AND: [shiftWhere(shifts, shift.shiftCode), { OR: [{ correctsTimesheetId: null }, { status: 'DA_DUYET' }] }] },
      include: { workers: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const sheetOf = new Map<string, (typeof sheets)[number]>();
    for (const s of sheets) if (!sheetOf.has(s.crewId)) sheetOf.set(s.crewId, s);

    const picked: { workerId: string; crewId: string; nguon: 'CHAM_CONG' | 'DIEU_DONG' }[] = [];
    const seen = new Set<string>();
    const add = (workerId: string, crewId: string, nguon: 'CHAM_CONG' | 'DIEU_DONG') => {
      if (seen.has(workerId)) return;
      seen.add(workerId);
      picked.push({ workerId, crewId, nguon });
    };
    const noSheet = crewIds.filter((c) => !sheetOf.has(c));
    for (const c of crewIds) for (const w of sheetOf.get(c)?.workers ?? []) if (w.attendance === 'CO_MAT') add(w.workerId, c, 'CHAM_CONG');
    if (noSheet.length) {
      // Điều động XAC_NHAN / DANG_O phủ ngày họp ở dự án này (M13-8).
      const covering = { projectId, status: { in: ['XAC_NHAN' as const, 'DANG_O' as const] }, fromDate: { lte: date }, OR: [{ toDate: null }, { toDate: { gte: date } }] };
      const [crewAs, members] = await Promise.all([
        scoped.resourceAssignment.findMany({ where: { ...covering, kind: 'TO_DOI', crewId: { in: noSheet } }, select: { crewId: true } }),
        this.prisma.worker.findMany({ where: { crewId: { in: noSheet }, active: true }, select: { id: true, crewId: true }, orderBy: { code: 'asc' } }),
      ]);
      const crewHere = new Set(crewAs.map((a) => a.crewId!));
      const singles = members.length
        ? await scoped.resourceAssignment.findMany({ where: { ...covering, kind: 'CONG_NHAN', workerId: { in: members.map((m) => m.id) } }, select: { workerId: true } })
        : [];
      const singleHere = new Set(singles.map((a) => a.workerId!));
      for (const m of members) if (crewHere.has(m.crewId!) || singleHere.has(m.id)) add(m.id, m.crewId!, 'DIEU_DONG');
    }
    const ids = picked.map((p) => p.workerId);
    const [workers, inducted] = await Promise.all([
      ids.length ? this.prisma.worker.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, fullName: true, trade: true } }) : [],
      inductedWorkerIds(this.prisma, projectId, ids),
    ]);
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    return {
      ngay: iso(date), maCa: shift.shiftCode,
      toDoi: crews.map((c) => ({ id: c.id, ma: c.code, ten: c.name, nguon: sheetOf.has(c.id) ? 'CHAM_CONG' : 'DIEU_DONG', theChamCongId: sheetOf.get(c.id)?.id ?? null })),
      nguoiDu: picked.map((p) => ({
        congNhanId: p.workerId, ma: workerOf.get(p.workerId)?.code ?? null, hoTen: workerOf.get(p.workerId)?.fullName ?? null, nghe: workerOf.get(p.workerId)?.trade ?? null,
        toDoiId: p.crewId, nguon: p.nguon, daPhoBienNoiQuy: inducted.has(p.workerId),
      })),
    };
  }

  /** Bảng an toàn: công nhân CO_MAT ở thẻ chấm công ĐÃ DUYỆT (còn hiệu lực) ngày X mà chưa dự họp (docs/56 mục 4.1 — chỉ cảnh báo). */
  @Get('du-an/:projectId/an-toan/hop-dau-ca/chua-hop')
  async notBriefed(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const date = parseInput(zDate, ngay);
    const config = await safetyConfig(this.prisma);
    if (!config.batHopDauCa || !config.canhBaoChuaHop) return { ngay: iso(date), batCanhBao: false, congNhan: [] };
    const rows = await scoped.timesheetWorker.findMany({
      where: { projectId, attendance: 'CO_MAT', timesheet: { date, status: 'DA_DUYET', supersededAt: null } },
      select: { workerId: true, timesheetId: true, timesheet: { select: { crewId: true } } },
    });
    const ids = [...new Set(rows.map((r) => r.workerId))];
    const attended = await attendedWorkerIds(this.prisma, projectId, date, ids, config.thoiLuongHopToiThieuPhut);
    const missing = ids.filter((id) => !attended.has(id));
    const workers = missing.length ? await this.prisma.worker.findMany({ where: { id: { in: missing } }, select: { id: true, code: true, fullName: true } }) : [];
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    return {
      ngay: iso(date), batCanhBao: true,
      congNhan: missing.map((id) => {
        const r = rows.find((x) => x.workerId === id)!;
        return { congNhanId: id, ma: workerOf.get(id)?.code ?? null, hoTen: workerOf.get(id)?.fullName ?? null, toDoiId: r.timesheet.crewId, theChamCongId: r.timesheetId };
      }),
    };
  }

  // ---------------------------------------------------------------- Lập, sửa nháp, ghi

  @Post('du-an/:projectId/an-toan/hop-dau-ca')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'HOP_AN_TOAN_LAP', projectId);
    const input = parseInput(CreateInput, body);
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;
    const config = await safetyConfig(this.prisma);
    if (!config.batHopDauCa) throw new ConflictException('Họp an toàn đầu ca đang tắt trong cấu hình an toàn.');
    if (input.ngay > todayVietnam()) throw new BadRequestException('Không lập buổi họp cho ngày chưa đến.');
    const shift = resolveShift(await shiftConfig(this.prisma), input.ca);
    const data = await this.contentData(scoped, me, projectId, input, config.cachXacNhanMacDinh);
    try {
      const created = await scoped.$transaction(async (tx) => {
        const seq = ((await tx.safetyBriefing.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const row = await tx.safetyBriefing.create({
          data: {
            projectId, seq, number: numberOf(seq), date: input.ngay, shift: shift.shift, shiftCode: shift.shiftCode, syncKey: input.khoaDongBo, createdById: me.userId,
            ...data.header, ...(input.ghiLuon ? { status: 'DA_GHI', recordedAt: new Date() } : {}), attendees: { create: data.attendees.map((a) => ({ ...a, projectId })) },
          },
          include: WITH_ATTENDEES,
        });
        await writeAudit(tx, { entityType: 'SafetyBriefing', entityId: row.id, action: input.ghiLuon ? 'TAO_VA_GHI' : 'TAO', projectId, userId: me.userId, after: row });
        return row;
      });
      await recordInductionFromBriefing(this.prisma, created);
      return { ...(await this.view(scoped, me, created)), daCo: false };
    } catch (error) {
      // Hai lần gửi cùng khóa chạy song song: lần sau vấp khóa duy nhất → trả buổi đã có.
      const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
      if (again) return again;
      throw error;
    }
  }

  /** Sửa nháp: chỉ người lập, khi còn NHAP. Thay toàn bộ nội dung; ngày, ca giữ nguyên. */
  @Put('an-toan/hop-dau-ca/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    const input = parseInput(UpdateInput, body);
    const config = await safetyConfig(this.prisma);
    const data = await this.contentData(scoped, me, before.projectId, input, config.cachXacNhanMacDinh, before.id);
    const after = await scoped.$transaction(async (tx) => {
      await tx.safetyBriefingAttendee.deleteMany({ where: { briefingId: id } });
      const row = await tx.safetyBriefing.update({
        where: { id },
        data: { ...data.header, attendees: { create: data.attendees.map((a) => ({ ...a, projectId: before.projectId })) } },
        include: WITH_ATTENDEES,
      });
      await writeAudit(tx, { entityType: 'SafetyBriefing', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    return this.view(scoped, me, after);
  }

  /** Ghi buổi họp: từ đây không sửa đè. Bản đính chính được ghi thì bản cũ hết hiệu lực (giữ nguyên, không xóa). */
  @Post('an-toan/hop-dau-ca/:id/ghi')
  async record(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    if (!before.attendees.length) throw new BadRequestException('Buổi họp chưa có người dự.');
    const after = await scoped.$transaction(async (tx) => {
      const now = new Date();
      if (before.correctsBriefingId) await tx.safetyBriefing.update({ where: { id: before.correctsBriefingId }, data: { supersededAt: now } });
      const row = await tx.safetyBriefing.update({ where: { id }, data: { status: 'DA_GHI', recordedAt: now }, include: WITH_ATTENDEES });
      await writeAudit(tx, { entityType: 'SafetyBriefing', entityId: id, action: 'GHI', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'DA_GHI' } });
      return row;
    });
    // M23-6b: buổi có cờ phổ biến nội quy → ghi buổi đào tạo của khóa phổ biến nội quy dự án cho người dự.
    await recordInductionFromBriefing(this.prisma, after);
    return this.view(scoped, me, after);
  }

  /** Đính chính buổi đã ghi: tạo bản mới (cùng ngày, ca) trỏ về bản cũ, có lý do; bản cũ giữ nguyên cho đến khi bản mới được ghi. */
  @Post('an-toan/hop-dau-ca/:id/dinh-chinh')
  async correct(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const old = await this.briefingOr404(scoped, id);
    requirePermission(me, 'HOP_AN_TOAN_LAP', old.projectId);
    const input = parseInput(CorrectionInput, body);
    const resent = await this.findBySyncKey(scoped, me, old.projectId, input.khoaDongBo);
    if (resent) return resent;
    if (old.status !== 'DA_GHI' || old.supersededAt) throw new ConflictException('Chỉ đính chính được buổi họp đã ghi và còn hiệu lực.');
    const open = await scoped.safetyBriefing.findFirst({ where: { correctsBriefingId: old.id, status: 'NHAP' }, select: { number: true } });
    if (open) throw new ConflictException(`Buổi họp này đang có bản đính chính ${open.number} chưa ghi.`);
    const config = await safetyConfig(this.prisma);
    const data = await this.contentData(scoped, me, old.projectId, input, config.cachXacNhanMacDinh);
    try {
      const created = await scoped.$transaction(async (tx) => {
        const seq = ((await tx.safetyBriefing.aggregate({ where: { projectId: old.projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const now = new Date();
        const row = await tx.safetyBriefing.create({
          data: {
            projectId: old.projectId, seq, number: numberOf(seq), date: old.date, shift: old.shift, shiftCode: old.shiftCode, syncKey: input.khoaDongBo, createdById: me.userId,
            correctsBriefingId: old.id, correctionReason: input.lyDo, ...data.header,
            ...(input.ghiLuon ? { status: 'DA_GHI', recordedAt: now } : {}),
            attendees: { create: data.attendees.map((a) => ({ ...a, projectId: old.projectId })) },
          },
          include: WITH_ATTENDEES,
        });
        if (input.ghiLuon) await tx.safetyBriefing.update({ where: { id: old.id }, data: { supersededAt: now } });
        await writeAudit(tx, { entityType: 'SafetyBriefing', entityId: row.id, action: 'DINH_CHINH', projectId: old.projectId, userId: me.userId, before: old, after: { ...row, lyDo: input.lyDo } });
        return row;
      });
      await recordInductionFromBriefing(this.prisma, created);
      return { ...(await this.view(scoped, me, created)), daCo: false };
    } catch (error) {
      const again = await this.findBySyncKey(scoped, me, old.projectId, input.khoaDongBo);
      if (again) return again;
      throw error;
    }
  }

  /**
   * Gắn ảnh chữ ký gửi sau (hàng đợi khi mất mạng — docs/56 mục 4.1): được cả khi buổi đã ghi, chỉ cho người dự xác nhận bằng ký trên máy
   * và chưa có chữ ký (không thay chữ ký đã gắn). Tệp phải thuộc chính buổi họp.
   */
  @Post('an-toan/hop-dau-ca/:id/chu-ky')
  async attachSignature(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const b = await this.briefingOr404(scoped, id);
    requirePermission(me, 'HOP_AN_TOAN_LAP', b.projectId);
    const input = parseInput(SignatureInput, body);
    const a = b.attendees.find((x) => x.id === input.nguoiDuId);
    if (!a) throw new NotFoundException('Không tìm thấy người dự trong buổi họp.');
    if (a.confirmMethod !== 'KY_TREN_MAY') throw new ConflictException('Người dự này không xác nhận bằng ký trên máy.');
    if (a.signatureAttachmentId === input.tepId) return this.view(scoped, me, b);
    if (a.signatureAttachmentId) throw new ConflictException('Người dự đã có chữ ký, không thay được.');
    await this.checkFile(scoped, b.id, input.tepId);
    const after = await scoped.$transaction(async (tx) => {
      await tx.safetyBriefingAttendee.update({ where: { id: a.id }, data: { signatureAttachmentId: input.tepId } });
      await writeAudit(tx, { entityType: 'SafetyBriefing', entityId: b.id, action: 'GAN_CHU_KY', projectId: b.projectId, userId: me.userId, after: { nguoiDuId: a.id, tepId: input.tepId } });
      return tx.safetyBriefing.findUniqueOrThrow({ where: { id: b.id }, include: WITH_ATTENDEES });
    });
    return this.view(scoped, me, after);
  }

  // ---------------------------------------------------------------- Phần trong

  private async contentData(scoped: ScopedPrisma, me: UserContext, projectId: string, input: ContentInput, defaultMethod: (typeof ATTENDEE_CONFIRM_METHODS)[number], briefingId?: string) {
    const crewIds = input.toDoiIds ?? [];
    const topicIds = input.chuDeIds ?? [];
    const leaderId = input.nguoiChuTriId ?? me.userId;
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    if (crewIds.length && (await this.prisma.crew.count({ where: { id: { in: crewIds } } })) !== crewIds.length) throw new BadRequestException('Có tổ đội không tồn tại.');
    if (topicIds.length && (await this.prisma.safetyTopic.count({ where: { id: { in: topicIds }, active: true } })) !== topicIds.length) {
      throw new BadRequestException('Có chủ đề họp không có trong thư viện (hoặc đã ngừng dùng).');
    }
    if (!(await this.prisma.user.findUnique({ where: { id: leaderId }, select: { id: true } }))) throw new BadRequestException('Người chủ trì không tồn tại.');
    const jhaIds = input.phanTichIds ?? [];
    const permitIds = input.giayPhepIds ?? [];
    if (jhaIds.length && (await scoped.jobHazardAnalysis.count({ where: { id: { in: jhaIds }, projectId } })) !== jhaIds.length) throw new BadRequestException('Có phân tích rủi ro không thuộc dự án.');
    if (permitIds.length && (await scoped.workPermit.count({ where: { id: { in: permitIds }, projectId } })) !== permitIds.length) throw new BadRequestException('Có giấy phép làm việc không thuộc dự án.');

    const rows = input.nguoiDu;
    const errors: string[] = [];
    const dup = (key: 'congNhanId' | 'nhanVienId' | 'nguoiDungId', label: string) => {
      const ids = rows.map((r) => r[key]).filter((v): v is string => Boolean(v));
      if (new Set(ids).size !== ids.length) errors.push(`${label} bị ghi trùng trong danh sách người dự.`);
      return [...new Set(ids)];
    };
    const workerIds = dup('congNhanId', 'Công nhân');
    const employeeIds = dup('nhanVienId', 'Nhân viên');
    const userIds = dup('nguoiDungId', 'Người dùng');
    const [workers, employees, users] = await Promise.all([
      workerIds.length ? this.prisma.worker.count({ where: { id: { in: workerIds } } }) : 0,
      employeeIds.length ? this.prisma.employee.count({ where: { id: { in: employeeIds } } }) : 0,
      userIds.length ? this.prisma.user.count({ where: { id: { in: userIds } } }) : 0,
    ]);
    if (workers !== workerIds.length) errors.push('Có công nhân không tồn tại.');
    if (employees !== employeeIds.length) errors.push('Có nhân viên không tồn tại.');
    if (users !== userIds.length) errors.push('Có người dùng không tồn tại.');
    rows.forEach((r, i) => {
      if (r.chuKyTepId && (r.cachXacNhan ?? defaultMethod) !== 'KY_TREN_MAY') errors.push(`Dòng ${i + 1}: chỉ người xác nhận bằng ký trên máy mới có ảnh chữ ký.`);
      if (r.chuKyTepId && !briefingId) errors.push(`Dòng ${i + 1}: ảnh chữ ký gửi sau khi buổi họp đã lập (tệp phải gắn vào buổi họp).`);
    });
    if (errors.length) throw new BadRequestException(errors.join(' '));
    for (const r of rows) if (r.chuKyTepId && briefingId) await this.checkFile(scoped, briefingId, r.chuKyTepId);

    return {
      header: {
        wbsNodeId: input.hangMucId ?? null, crewIds, leaderUserId: leaderId, startTime: input.gioBatDau ?? null, durationMinutes: input.thoiLuongPhut ?? 0, topicIds, jhaIds, permitIds,
        extraContent: input.noiDungThem || null, weather: input.thoiTiet || null, note: input.ghiChu || null, inductionGiven: input.coPhoBienNoiQuy ?? false,
      },
      attendees: rows.map((r, i) => ({
        workerId: r.congNhanId ?? null, employeeId: r.nhanVienId ?? null, userId: r.nguoiDungId ?? null, guestName: r.khach?.hoTen ?? null, guestOrg: r.khach?.donVi || null,
        confirmMethod: r.cachXacNhan ?? defaultMethod, signatureAttachmentId: r.chuKyTepId ?? null, leftEarly: r.veSom ?? false, note: r.ghiChu || null, sortOrder: i,
      })),
    };
  }

  private async checkFile(scoped: ScopedPrisma, briefingId: string, fileId: string) {
    const file = await scoped.attachment.findUnique({ where: { id: fileId }, select: { entityType: true, entityId: true } });
    if (!file || file.entityType !== 'SafetyBriefing' || file.entityId !== briefingId) throw new BadRequestException('Ảnh chữ ký không thuộc buổi họp này (tải ảnh lên buổi họp trước).');
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    // Tra không qua lớp lọc để phát hiện khóa trùng của người khác, nhưng chỉ trả nội dung khi đúng người lập, đúng dự án.
    const existing = await this.prisma.safetyBriefing.findUnique({ where: { syncKey }, select: { id: true, createdById: true, projectId: true } });
    if (!existing) return null;
    if (existing.createdById !== me.userId || existing.projectId !== projectId) throw new ConflictException('Khóa đồng bộ đã được dùng cho một buổi họp khác.');
    const b = await scoped.safetyBriefing.findUniqueOrThrow({ where: { id: existing.id }, include: WITH_ATTENDEES });
    return { ...(await this.view(scoped, me, b)), daCo: true };
  }

  private async view(scoped: ScopedPrisma, me: UserContext, b: BriefingRow) {
    const [shifts, config] = await Promise.all([shiftConfig(this.prisma), safetyConfig(this.prisma)]);
    const workerIds = b.attendees.map((a) => a.workerId).filter((v): v is string => Boolean(v));
    const employeeIds = b.attendees.map((a) => a.employeeId).filter((v): v is string => Boolean(v));
    const userIds = [...new Set([b.leaderUserId, ...b.attendees.map((a) => a.userId).filter((v): v is string => Boolean(v))])];
    const [workers, employees, users, topics, corrections, inducted] = await Promise.all([
      workerIds.length ? this.prisma.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, code: true, fullName: true } }) : [],
      employeeIds.length ? this.prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, code: true, fullName: true } }) : [],
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      b.topicIds.length ? this.prisma.safetyTopic.findMany({ where: { id: { in: b.topicIds } }, select: { id: true, code: true, title: true } }) : [],
      scoped.safetyBriefing.findMany({ where: { correctsBriefingId: b.id }, select: { id: true, number: true, status: true, correctionReason: true } }),
      inductedWorkerIds(this.prisma, b.projectId, workerIds),
    ]);
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    const employeeOf = new Map(employees.map((e) => [e.id, e]));
    const userOf = new Map(users.map((u) => [u.id, u.fullName]));
    const topicOf = new Map(topics.map((t) => [t.id, t]));
    // Người mới chưa phổ biến nội quy dự án (docs/56 mục 4.1): buổi này có cờ phổ biến nội quy thì sau khi ghi họ đã được phổ biến.
    const canhBao = b.inductionGiven
      ? []
      : workerIds.filter((id) => !inducted.has(id)).map((id) => `${workerOf.get(id)?.fullName ?? 'Công nhân'} chưa được phổ biến nội quy công trường của dự án (người mới — chỉ cảnh báo).`);
    if (config.thoiLuongHopToiThieuPhut > 0 && b.durationMinutes < config.thoiLuongHopToiThieuPhut) {
      canhBao.push(`Thời lượng ${b.durationMinutes} phút ngắn hơn mức tối thiểu ${config.thoiLuongHopToiThieuPhut} phút: buổi này không được tính là đã họp.`);
    }
    return {
      id: b.id, duAnId: b.projectId, so: b.number, ngay: iso(b.date), ngayHienThi: vnDate(b.date), ca: b.shift, maCa: shiftCodeOf(shifts, b), tenCa: shiftLabel(shifts, b),
      trangThai: b.status, ghiLuc: b.recordedAt, conHieuLuc: b.supersededAt === null, tinhLaDaHop: briefingCounts(b, config.thoiLuongHopToiThieuPhut),
      suaDuoc: b.status === 'NHAP' && b.createdById === me.userId,
      hangMucId: b.wbsNodeId, toDoiIds: b.crewIds, nguoiChuTriId: b.leaderUserId, nguoiChuTri: userOf.get(b.leaderUserId) ?? null,
      gioBatDau: b.startTime, thoiLuongPhut: b.durationMinutes,
      chuDe: b.topicIds.map((t) => ({ id: t, ma: topicOf.get(t)?.code ?? null, tieuDe: topicOf.get(t)?.title ?? null })),
      phanTichIds: b.jhaIds, giayPhepIds: b.permitIds, noiDungThem: b.extraContent, thoiTiet: b.weather, ghiChu: b.note, coPhoBienNoiQuy: b.inductionGiven, khoaDongBo: b.syncKey, nguoiLapId: b.createdById,
      dinhChinhChoId: b.correctsBriefingId, lyDoDinhChinh: b.correctionReason, dinhChinhBoi: corrections.map((c) => ({ id: c.id, so: c.number, trangThai: c.status, lyDo: c.correctionReason })),
      nguoiDu: b.attendees.map((a) => ({
        id: a.id,
        loai: a.workerId ? 'CONG_NHAN' : a.employeeId ? 'NHAN_VIEN' : a.userId ? 'NGUOI_DUNG' : 'KHACH',
        congNhanId: a.workerId, nhanVienId: a.employeeId, nguoiDungId: a.userId,
        hoTen: a.workerId ? (workerOf.get(a.workerId)?.fullName ?? null) : a.employeeId ? (employeeOf.get(a.employeeId)?.fullName ?? null) : a.userId ? (userOf.get(a.userId) ?? null) : a.guestName,
        ma: a.workerId ? (workerOf.get(a.workerId)?.code ?? null) : a.employeeId ? (employeeOf.get(a.employeeId)?.code ?? null) : null,
        donVi: a.guestOrg, cachXacNhan: a.confirmMethod, chuKyTepId: a.signatureAttachmentId, choChuKy: a.confirmMethod === 'KY_TREN_MAY' && !a.signatureAttachmentId,
        veSom: a.leftEarly, ghiChu: a.note,
      })),
      canhBao,
    };
  }

  private async ownDraft(scoped: ScopedPrisma, me: UserContext, id: string) {
    const b = await this.briefingOr404(scoped, id);
    requirePermission(me, 'HOP_AN_TOAN_LAP', b.projectId);
    if (b.status !== 'NHAP') throw new ConflictException('Buổi họp đã ghi không sửa được. Muốn sửa thì lập bản đính chính.');
    if (b.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập sửa, ghi được bản nháp của buổi họp.');
    return b;
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async briefingOr404(scoped: ScopedPrisma, id: string): Promise<BriefingRow> {
    const b = zUuid.safeParse(id).success ? await scoped.safetyBriefing.findUnique({ where: { id }, include: WITH_ATTENDEES }) : null;
    if (!b) throw new NotFoundException('Không tìm thấy buổi họp an toàn.');
    return b;
  }
}

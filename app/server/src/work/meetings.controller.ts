// M30-8 (docs/63 mục 3.4, 4.6, 5, 6.6): API cuộc họp.
// Meeting miễn lọc phạm vi (projectId tùy chọn). Mọi danh sách lọc ở đây.
// Biên bản, lịch iCalendar và màn hình không thuộc việc này.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, visibleProjects, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EXTERNAL_LINK_NOTE, externalJoin, inJoinWindow, JOIN_WINDOW_MESSAGE } from './meeting-call.js';
import { CUOC_HOP_SETTING_KEY, cuocHopConfig, cuocHopConfigFrom, type CuocHopConfig } from './meeting-config.js';
import { meetingConflictWarnings, projectAccessWarnings, type PersonWarning } from './meeting-conflicts.js';
import { notifyMeetingUsers } from './meeting-notify.js';
import {
  allocateMeetingSeq, applySeriesToOpenOccurrences, generateMeetingOccurrences, isoDay, meetingClock, meetingNumber, seriesSpecError, utcDay, type SeriesDateSpec,
} from './meeting-series.js';
import { LINK_TYPES, presentLink } from './work-links.js';
import { addCalendarDays, startOfVnDay, vnDate } from './work-calendar.js';

const MEETING_INCLUDE = { attendees: true, links: true } as const;
const STATUSES = ['DU_KIEN', 'DA_HOP', 'HUY'] as const;
const PRIVACY = ['THUONG', 'HAN_CHE'] as const;
const RESPONSES = ['THAM_DU', 'KHONG_THAM_DU', 'CHUA_CHAC'] as const;
const ATTENDANCE = ['CO_MAT', 'VANG', 'UY_QUYEN'] as const;

const zText = (max: number, empty: string) => z.string().trim().min(1, empty).max(max);
const zNote = (max: number) => z.string().trim().max(max).optional();
const zInstant = z.string().trim().refine((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !Number.isNaN(new Date(value).getTime()), 'Thời điểm phải là ngày giờ ISO.');
const AttendeeInput = z.object({
  nguoiDungId: zUuid.optional(),
  hoTen: z.string().trim().min(1).max(200).optional(),
  donVi: z.string().trim().min(1).max(200).optional(),
  batBuoc: z.boolean().optional(),
}).superRefine((value, ctx) => {
  const hasUser = value.nguoiDungId != null;
  const hasName = value.hoTen != null;
  if (hasUser === hasName) ctx.addIssue({ code: 'custom', message: 'Người dự phải là một người dùng nội bộ hoặc một người ngoài (họ tên).' });
  if (value.donVi && hasUser) ctx.addIssue({ code: 'custom', message: 'Người dùng nội bộ không ghi đơn vị ngoài.' });
});
const LinkInput = z.object({
  loai: z.enum(LINK_TYPES),
  ma: z.string().trim().min(1).max(200),
  nhan: zText(300, 'Phải ghi nhãn liên kết.'),
});
const SeriesInput = z.object({
  quyLuat: z.enum(['HANG_TUAN', 'HANG_THANG']),
  thu: z.number().int().min(1).max(7).optional(),
  ngayTrongThang: z.number().int().min(1).max(31).optional(),
  thuThu: z.number().int().min(1).max(5).optional(),
  tuNgay: zDate,
  denNgay: zDate,
});
const CreateInput = z.object({
  tieuDe: zText(300, 'Phải ghi tiêu đề cuộc họp.'),
  loai: z.string().trim().min(1).max(40),
  chuongTrinh: zNote(5000),
  chuTriId: zUuid,
  thuKyId: zUuid.optional(),
  batDau: zInstant,
  ketThuc: zInstant,
  diaDiem: z.string().trim().max(300).optional(),
  trucTuyen: z.boolean().optional(),
  duongDanNgoai: z.string().trim().max(2000).optional(),
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  doRiengTu: z.enum(PRIVACY).optional(),
  nguoiDu: z.array(AttendeeInput).max(100).optional(),
  lienKet: z.array(LinkInput).max(20).optional(),
  lap: SeriesInput.optional(),
});
const EditInput = CreateInput.omit({ lap: true, batDau: true, ketThuc: true, tieuDe: true, loai: true, chuTriId: true }).extend({
  tieuDe: zText(300, 'Phải ghi tiêu đề cuộc họp.').optional(),
  loai: z.string().trim().min(1).max(40).optional(),
  chuongTrinh: z.string().trim().max(5000).nullable().optional(),
  chuTriId: zUuid.optional(),
  thuKyId: zUuid.nullable().optional(),
  batDau: zInstant.optional(),
  ketThuc: zInstant.optional(),
  diaDiem: z.string().trim().max(300).nullable().optional(),
  duongDanNgoai: z.string().trim().max(2000).nullable().optional(),
  duAnId: zUuid.nullable().optional(),
  donViId: zUuid.nullable().optional(),
});
const SeriesUpdateInput = EditInput.extend({ lap: SeriesInput.optional() });
const WarnInput = z.object({
  batDau: zInstant,
  ketThuc: zInstant,
  duAnId: zUuid.optional(),
  boQuaId: zUuid.optional(),
  nguoiDu: z.array(AttendeeInput).max(100),
});
const RespondInput = z.object({
  phanHoi: z.enum(RESPONSES),
  lyDo: z.string().trim().max(2000).optional(),
});
const CancelInput = z.object({ lyDo: zText(2000, 'Phải ghi lý do hủy.') });
const HeldInput = z.object({
  nguoiDu: z.array(z.object({
    id: zUuid,
    coMat: z.enum(ATTENDANCE),
    tenNguoiDuThay: z.string().trim().min(1).max(200).optional(),
  })).max(200).optional(),
});
const RunInput = z.object({ luc: z.string().optional() });
const KindInput = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{1,40}$/, 'Mã loại họp không hợp lệ.'),
  ten: z.string().trim().min(1).max(200),
});
const ConfigInput = z.object({
  loai: z.array(KindInput).min(1).max(30),
  mocNhacPhut: z.array(z.number().int().min(1).max(1440)).max(20),
  mocNhacNgayCoNguoiNgoai: z.number().int().min(0).max(30),
  luuVaoKho: z.boolean(),
  cuaSoVaoHopPhut: z.number().int().min(0).max(240),
  ngayNhacChuaGhi: z.number().int().min(0).max(30),
});

type MeetingRow = Prisma.MeetingGetPayload<{ include: typeof MEETING_INCLUDE }>;
type AttendeeDraft = { userId: string | null; externalName: string | null; externalOrg: string | null; required: boolean };

function dayOrNull(value: string | undefined, label: string): string | undefined {
  if (value == null || value === '') return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime())) {
    throw new BadRequestException(`${label} phải có dạng YYYY-MM-DD.`);
  }
  return value;
}

function specOf(lap: z.infer<typeof SeriesInput>): SeriesDateSpec {
  return {
    rule: lap.quyLuat,
    weekday: lap.thu ?? null,
    monthDay: lap.ngayTrongThang ?? null,
    monthOrdinal: lap.thuThu ?? null,
    startsOn: isoDay(lap.tuNgay),
    endsOn: isoDay(lap.denNgay),
  };
}

function draftsOf(rows: z.infer<typeof AttendeeInput>[]): AttendeeDraft[] {
  const ids = rows.map((row) => row.nguoiDungId).filter((id): id is string => id != null);
  if (new Set(ids).size !== ids.length) throw new BadRequestException('Người dự bị trùng.');
  return rows.map((row) => ({
    userId: row.nguoiDungId ?? null,
    externalName: row.nguoiDungId ? null : row.hoTen ?? null,
    externalOrg: row.nguoiDungId ? null : row.donVi ?? null,
    required: row.batBuoc ?? true,
  }));
}

function recipientIds(actorId: string, chairId: string, secretaryId: string | null, userIds: readonly (string | null)[]): string[] {
  const ids = new Set<string>();
  for (const id of userIds) if (id) ids.add(id);
  ids.add(chairId);
  if (secretaryId) ids.add(secretaryId);
  ids.delete(actorId);
  return [...ids];
}

@Controller('cuoc-hop')
export class MeetingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh')
  async readConfig(@CurrentUser() me: UserContext) {
    this.requireRead(me);
    return cuocHopConfig(this.prisma);
  }

  @Put('cau-hinh')
  async writeConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'LICH_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình cuộc họp.');
    const input = parseInput(ConfigInput, body);
    if (new Set(input.loai.map((item) => item.ma)).size !== input.loai.length) throw new BadRequestException('Mã loại họp bị trùng.');
    const value = cuocHopConfigFrom(input);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: CUOC_HOP_SETTING_KEY }, create: { key: CUOC_HOP_SETTING_KEY, value: value as object }, update: { value: value as object } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: CUOC_HOP_SETTING_KEY, action: 'CAU_HINH', projectId: null, userId: me.userId, after: value });
    });
    return value;
  }

  @Post('canh-bao')
  async warn(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(WarnInput, body);
    const startsAt = new Date(input.batDau);
    const endsAt = new Date(input.ketThuc);
    const clock = meetingClock(startsAt, endsAt);
    if (typeof clock === 'string') throw new BadRequestException(clock);
    const people = draftsOf(input.nguoiDu);
    await this.assertDrafts(people);
    return this.warnings(startsAt, endsAt, people, input.duAnId ?? null, input.boQuaId);
  }

  @Post('sinh')
  async run(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(RunInput, body);
    const at = input.luc ? new Date(input.luc) : new Date();
    if (Number.isNaN(at.getTime())) throw new BadRequestException('Thời điểm chạy không hợp lệ.');
    return generateMeetingOccurrences(this.prisma, at);
  }

  @Put('mau/:id')
  async updateSeries(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCreate(me);
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy mẫu họp.');
    const input = parseInput(SeriesUpdateInput, body);
    const series = await this.prisma.meetingSeries.findUnique({ where: { id }, include: { attendees: true, links: true } });
    if (!series) throw new NotFoundException('Không tìm thấy mẫu họp.');
    if (series.chairId !== me.userId && series.secretaryId !== me.userId && series.createdById !== me.userId) {
      throw new ForbiddenException('Chỉ chủ trì, thư ký hoặc người tạo mẫu mới sửa được mẫu họp.');
    }
    const config = await cuocHopConfig(this.prisma);
    const kind = input.loai ?? series.kind;
    this.assertKind(config, kind);
    const chairId = input.chuTriId ?? series.chairId;
    const secretaryId = input.thuKyId === undefined ? series.secretaryId : input.thuKyId;
    await this.assertPerson(chairId, 'Chủ trì');
    if (secretaryId) await this.assertPerson(secretaryId, 'Thư ký');
    let startMinute = series.startMinute;
    let durationMinutes = series.durationMinutes;
    const clockChangedInput = input.batDau != null || input.ketThuc != null;
    if (clockChangedInput) {
      if (!input.batDau || !input.ketThuc) throw new BadRequestException('Sửa giờ phải gửi cả giờ bắt đầu và giờ kết thúc.');
      const clock = meetingClock(new Date(input.batDau), new Date(input.ketThuc));
      if (typeof clock === 'string') throw new BadRequestException(clock);
      startMinute = clock.startMinute;
      durationMinutes = clock.durationMinutes;
    }
    const spec: SeriesDateSpec = input.lap
      ? specOf(input.lap)
      : { rule: series.rule, weekday: series.weekday, monthDay: series.monthDay, monthOrdinal: series.monthOrdinal, startsOn: isoDay(series.startsOn), endsOn: isoDay(series.endsOn) };
    const specError = seriesSpecError(spec);
    if (specError) throw new BadRequestException(specError);
    const people = input.nguoiDu ? draftsOf(input.nguoiDu) : series.attendees.map((row) => ({ userId: row.userId, externalName: row.externalName, externalOrg: row.externalOrg, required: row.required }));
    await this.assertDrafts(people);
    const projectId = input.duAnId === undefined ? series.projectId : input.duAnId;
    const orgUnitId = input.donViId === undefined ? series.orgUnitId : input.donViId;
    await this.assertPlace(projectId, orgUnitId);
    const online = input.trucTuyen ?? series.online;
    const externalUrl = online ? (input.duongDanNgoai === undefined ? series.externalUrl : input.duongDanNgoai) : null;
    const links = input.lienKet ? input.lienKet.map((link) => ({ objectType: link.loai, objectId: link.ma, label: link.nhan })) : series.links.map((link) => ({ objectType: link.objectType, objectId: link.objectId, label: link.label }));
    const clockChanged = startMinute !== series.startMinute || durationMinutes !== series.durationMinutes;
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cuoc-hop-m30'))`;
      const row = await tx.meetingSeries.update({
        where: { id },
        data: {
          rule: spec.rule,
          weekday: spec.weekday,
          monthDay: spec.monthDay,
          monthOrdinal: spec.monthOrdinal,
          startsOn: utcDay(spec.startsOn),
          endsOn: utcDay(spec.endsOn),
          startMinute,
          durationMinutes,
          title: input.tieuDe ?? series.title,
          kind,
          agenda: input.chuongTrinh === undefined ? series.agenda : input.chuongTrinh,
          chairId,
          secretaryId,
          location: input.diaDiem === undefined ? series.location : input.diaDiem,
          online,
          externalUrl,
          projectId,
          orgUnitId,
          privacy: input.doRiengTu ?? series.privacy,
          attendees: { deleteMany: {}, create: people },
          links: { deleteMany: {}, create: links },
        },
      });
      await applySeriesToOpenOccurrences(tx, id, vnDate(new Date()));
      await writeAudit(tx, { entityType: 'MeetingSeries', entityId: id, action: 'SUA', projectId, userId: me.userId, after: { tieuDe: row.title } });
      return row;
    });
    await generateMeetingOccurrences(this.prisma, new Date());
    const internal = people.map((row) => row.userId);
    await notifyMeetingUsers(this.prisma, {
      userIds: recipientIds(me.userId, chairId, secretaryId, internal),
      projectId,
      key: `CUOC_HOP:moi-mau:${id}`,
      entityId: id,
      message: `Bạn được mời vào cuộc họp định kỳ "${updated.title}".`,
      dueDate: utcDay(spec.startsOn),
    });
    if (clockChanged) {
      await notifyMeetingUsers(this.prisma, {
        userIds: recipientIds(me.userId, chairId, secretaryId, internal),
        projectId,
        key: `CUOC_HOP:doi-gio-mau:${id}:${updated.updatedAt.toISOString()}`,
        entityId: id,
        message: `Cuộc họp định kỳ "${updated.title}" đổi giờ. Các buổi chưa sửa riêng từ hôm nay được cập nhật.`,
        dueDate: utcDay(vnDate(new Date())),
      });
    }
    const meetings = await this.prisma.meeting.findMany({ where: { seriesId: id }, include: MEETING_INCLUDE, orderBy: { startsAt: 'asc' } });
    return { mau: this.seriesView(updated, spec), cacBuoi: await Promise.all(meetings.map((row) => this.full(me, row))) };
  }

  @Get()
  async list(
    @CurrentUser() me: UserContext,
    @Query('tu') tuRaw?: string,
    @Query('den') denRaw?: string,
    @Query('duAnId') duAnId?: string,
    @Query('loai') loai?: string,
    @Query('toiChuTri') toiChuTri?: string,
    @Query('trangThai') trangThai?: string,
    @Query('mauId') mauId?: string,
  ) {
    this.requireRead(me);
    const tu = dayOrNull(tuRaw, 'Từ ngày');
    const den = dayOrNull(denRaw, 'Đến ngày');
    if (duAnId && !zUuid.safeParse(duAnId).success) throw new BadRequestException('Mã dự án không hợp lệ.');
    if (mauId && !zUuid.safeParse(mauId).success) throw new BadRequestException('Mã mẫu họp không hợp lệ.');
    if (trangThai && !STATUSES.includes(trangThai as (typeof STATUSES)[number])) throw new BadRequestException('Trạng thái cuộc họp không hợp lệ.');
    const unitId = await this.viewerUnit(me);
    const company = can(me, 'CUOC_HOP_XEM_TOAN_CONG_TY', null);
    const projects = visibleProjects(me);
    const or: Prisma.MeetingWhereInput[] = [
      { chairId: me.userId },
      { secretaryId: me.userId },
      { createdById: me.userId },
      { attendees: { some: { userId: me.userId } } },
    ];
    if (projects === 'ALL') {
      or.push({ privacy: 'THUONG', projectId: { not: null } });
      or.push({ privacy: 'HAN_CHE', projectId: { not: null } });
    } else if (projects.size > 0) {
      const ids = [...projects];
      or.push({ privacy: 'THUONG', projectId: { in: ids } });
      or.push({ privacy: 'HAN_CHE', projectId: { in: ids } });
    }
    if (unitId) or.push({ privacy: 'THUONG', orgUnitId: unitId });
    const filters: Prisma.MeetingWhereInput[] = [company ? {} : { OR: or }];
    if (tu) filters.push({ startsAt: { gte: startOfVnDay(tu) } });
    if (den) filters.push({ startsAt: { lt: startOfVnDay(addCalendarDays(den, 1)) } });
    if (duAnId) filters.push({ projectId: duAnId });
    if (loai) filters.push({ kind: loai });
    if (trangThai) filters.push({ status: trangThai as (typeof STATUSES)[number] });
    if (mauId) filters.push({ seriesId: mauId });
    if (toiChuTri === 'true' || toiChuTri === '1') filters.push({ chairId: me.userId });
    const rows = await this.prisma.meeting.findMany({ where: { AND: filters }, include: MEETING_INCLUDE, orderBy: { startsAt: 'asc' }, take: 500 });
    const out = [];
    for (const row of rows) {
      if (this.canSee(row, me, unitId)) out.push(await this.full(me, row, false));
      else if (row.privacy === 'HAN_CHE') out.push(this.busy(row));
    }
    return out;
  }

  @Post()
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(CreateInput, body);
    const config = await cuocHopConfig(this.prisma);
    this.assertKind(config, input.loai);
    await this.assertPerson(input.chuTriId, 'Chủ trì');
    if (input.thuKyId) await this.assertPerson(input.thuKyId, 'Thư ký');
    const startsAt = new Date(input.batDau);
    const endsAt = new Date(input.ketThuc);
    const clock = meetingClock(startsAt, endsAt);
    if (typeof clock === 'string') throw new BadRequestException(clock);
    const people = draftsOf(input.nguoiDu ?? []);
    await this.assertDrafts(people);
    await this.assertPlace(input.duAnId ?? null, input.donViId ?? null);
    const online = input.trucTuyen ?? false;
    const externalUrl = online ? input.duongDanNgoai ?? null : null;
    const privacy = input.doRiengTu ?? 'THUONG';
    const links = (input.lienKet ?? []).map((link) => ({ objectType: link.loai, objectId: link.ma, label: link.nhan }));
    const warnings = await this.warnings(startsAt, endsAt, people, input.duAnId ?? null);
    if (!input.lap) {
      const created = await this.prisma.$transaction(async (tx) => {
        const seq = await allocateMeetingSeq(tx);
        const row = await tx.meeting.create({
          data: {
            seq,
            number: meetingNumber(seq),
            title: input.tieuDe,
            kind: input.loai,
            agenda: input.chuongTrinh || null,
            chairId: input.chuTriId,
            secretaryId: input.thuKyId ?? null,
            startsAt,
            endsAt,
            location: input.diaDiem || null,
            online,
            externalUrl,
            projectId: input.duAnId ?? null,
            orgUnitId: input.donViId ?? null,
            privacy,
            status: 'DU_KIEN',
            createdById: me.userId,
            attendees: { create: people },
            links: { create: links },
          },
          include: MEETING_INCLUDE,
        });
        await writeAudit(tx, { entityType: 'Meeting', entityId: row.id, action: 'TAO', projectId: row.projectId, userId: me.userId, after: { so: row.number, tieuDe: row.title } });
        await notifyMeetingUsers(tx, {
          userIds: recipientIds(me.userId, row.chairId, row.secretaryId, people.map((item) => item.userId)),
          projectId: row.projectId,
          key: `CUOC_HOP:moi:${row.id}`,
          entityId: row.id,
          message: `Mời họp: ${row.title} (${row.number})`,
          dueDate: utcDay(vnDate(row.startsAt)),
        });
        return row;
      });
      return { ...(await this.full(me, created)), ...warnings };
    }
    const spec = specOf(input.lap);
    const specError = seriesSpecError(spec);
    if (specError) throw new BadRequestException(specError);
    const series = await this.prisma.$transaction(async (tx) => {
      const row = await tx.meetingSeries.create({
        data: {
          rule: spec.rule,
          weekday: spec.weekday,
          monthDay: spec.monthDay,
          monthOrdinal: spec.monthOrdinal,
          startsOn: utcDay(spec.startsOn),
          endsOn: utcDay(spec.endsOn),
          startMinute: clock.startMinute,
          durationMinutes: clock.durationMinutes,
          title: input.tieuDe,
          kind: input.loai,
          agenda: input.chuongTrinh || null,
          chairId: input.chuTriId,
          secretaryId: input.thuKyId ?? null,
          location: input.diaDiem || null,
          online,
          externalUrl,
          projectId: input.duAnId ?? null,
          orgUnitId: input.donViId ?? null,
          privacy,
          createdById: me.userId,
          attendees: { create: people },
          links: { create: links },
        },
      });
      await writeAudit(tx, { entityType: 'MeetingSeries', entityId: row.id, action: 'TAO', projectId: row.projectId, userId: me.userId, after: { tieuDe: row.title } });
      return row;
    });
    await generateMeetingOccurrences(this.prisma, new Date());
    await notifyMeetingUsers(this.prisma, {
      userIds: recipientIds(me.userId, series.chairId, series.secretaryId, people.map((item) => item.userId)),
      projectId: series.projectId,
      key: `CUOC_HOP:moi-mau:${series.id}`,
      entityId: series.id,
      message: `Bạn được mời vào cuộc họp định kỳ "${series.title}".`,
      dueDate: utcDay(spec.startsOn),
    });
    const meetings = await this.prisma.meeting.findMany({ where: { seriesId: series.id }, include: MEETING_INCLUDE, orderBy: { startsAt: 'asc' } });
    return { mau: this.seriesView(series, spec), cacBuoi: await Promise.all(meetings.map((row) => this.full(me, row))), ...warnings };
  }

  @Get(':id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireRead(me);
    const row = await this.load(id);
    if (!row) throw new NotFoundException('Không tìm thấy cuộc họp.');
    const unitId = await this.viewerUnit(me);
    if (!this.canSee(row, me, unitId)) {
      if (row.privacy === 'HAN_CHE') return this.busy(row);
      throw new NotFoundException('Không tìm thấy cuộc họp.');
    }
    return this.full(me, row);
  }

  @Put(':id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(EditInput, body);
    const row = await this.mustEdit(me, id);
    const config = await cuocHopConfig(this.prisma);
    const kind = input.loai ?? row.kind;
    this.assertKind(config, kind);
    const chairId = input.chuTriId ?? row.chairId;
    const secretaryId = input.thuKyId === undefined ? row.secretaryId : input.thuKyId;
    await this.assertPerson(chairId, 'Chủ trì');
    if (secretaryId) await this.assertPerson(secretaryId, 'Thư ký');
    if ((input.batDau == null) !== (input.ketThuc == null)) throw new BadRequestException('Sửa giờ phải gửi cả giờ bắt đầu và giờ kết thúc.');
    const startsAt = input.batDau ? new Date(input.batDau) : row.startsAt;
    const endsAt = input.ketThuc ? new Date(input.ketThuc) : row.endsAt;
    if (input.batDau && input.ketThuc) {
      const clock = meetingClock(startsAt, endsAt);
      if (typeof clock === 'string') throw new BadRequestException(clock);
    }
    const people = input.nguoiDu ? draftsOf(input.nguoiDu) : null;
    if (people) await this.assertDrafts(people);
    const projectId = input.duAnId === undefined ? row.projectId : input.duAnId;
    const orgUnitId = input.donViId === undefined ? row.orgUnitId : input.donViId;
    await this.assertPlace(projectId, orgUnitId);
    const online = input.trucTuyen ?? row.online;
    const externalUrl = online ? (input.duongDanNgoai === undefined ? row.externalUrl : input.duongDanNgoai) : null;
    const timeChanged = startsAt.getTime() !== row.startsAt.getTime() || endsAt.getTime() !== row.endsAt.getTime();
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.meeting.update({
        where: { id: row.id },
        data: {
          title: input.tieuDe ?? row.title,
          kind,
          agenda: input.chuongTrinh === undefined ? row.agenda : input.chuongTrinh,
          chairId,
          secretaryId,
          startsAt,
          endsAt,
          location: input.diaDiem === undefined ? row.location : input.diaDiem,
          online,
          externalUrl,
          projectId,
          orgUnitId,
          privacy: input.doRiengTu ?? row.privacy,
          detached: row.seriesId != null ? true : row.detached,
        },
        include: MEETING_INCLUDE,
      });
      if (people) {
        const { replaceMeetingAttendees } = await import('./meeting-series.js');
        await replaceMeetingAttendees(tx, row.id, people, row.attendees);
      }
      if (input.lienKet) {
        await tx.meetingLink.deleteMany({ where: { meetingId: row.id } });
        if (input.lienKet.length > 0) {
          await tx.meetingLink.createMany({ data: input.lienKet.map((link) => ({ meetingId: row.id, objectType: link.loai, objectId: link.ma, label: link.nhan })) });
        }
      }
      await writeAudit(tx, { entityType: 'Meeting', entityId: row.id, action: 'SUA', projectId, userId: me.userId, after: { tieuDe: saved.title, suaRieng: saved.detached } });
      if (timeChanged) {
        const current = people ?? row.attendees;
        await notifyMeetingUsers(tx, {
          userIds: recipientIds(me.userId, chairId, secretaryId, current.map((item) => item.userId)),
          projectId,
          key: `CUOC_HOP:doi-gio:${row.id}:${startsAt.toISOString()}`,
          entityId: row.id,
          message: `Cuộc họp "${saved.title}" đổi giờ.`,
          dueDate: utcDay(vnDate(startsAt)),
        });
      }
      return tx.meeting.findUniqueOrThrow({ where: { id: row.id }, include: MEETING_INCLUDE });
    });
    return this.full(me, updated);
  }

  @Post(':id/phan-hoi')
  async respond(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRead(me);
    const input = parseInput(RespondInput, body);
    const row = await this.load(id);
    if (!row) throw new NotFoundException('Không tìm thấy cuộc họp.');
    if (row.status === 'HUY') throw new ConflictException('Cuộc họp đã hủy.');
    const mine = row.attendees.find((item) => item.userId === me.userId);
    if (!mine) throw new ForbiddenException('Chỉ người dự mới trả lời được.');
    await this.prisma.meetingAttendee.update({
      where: { id: mine.id },
      data: { response: input.phanHoi, responseReason: input.lyDo ?? null, respondedAt: new Date() },
    });
    await writeAudit(this.prisma, { entityType: 'Meeting', entityId: row.id, action: 'PHAN_HOI', projectId: row.projectId, userId: me.userId, after: { phanHoi: input.phanHoi } });
    return this.full(me, (await this.load(id))!);
  }

  @Post(':id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(CancelInput, body);
    const row = await this.load(id);
    if (!row) throw new NotFoundException('Không tìm thấy cuộc họp.');
    if (row.chairId !== me.userId && row.secretaryId !== me.userId && row.createdById !== me.userId) {
      throw new ForbiddenException('Chỉ chủ trì, thư ký hoặc người tạo mới hủy được cuộc họp.');
    }
    if (row.status !== 'DU_KIEN') throw new ConflictException('Chỉ hủy được cuộc họp chưa ghi đã họp.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.meeting.update({ where: { id: row.id }, data: { status: 'HUY', cancelReason: input.lyDo }, include: MEETING_INCLUDE });
      await writeAudit(tx, { entityType: 'Meeting', entityId: row.id, action: 'HUY', projectId: row.projectId, userId: me.userId, after: { lyDo: input.lyDo } });
      await notifyMeetingUsers(tx, {
        userIds: recipientIds(me.userId, row.chairId, row.secretaryId, row.attendees.map((item) => item.userId)),
        projectId: row.projectId,
        key: `CUOC_HOP:huy:${row.id}`,
        entityId: row.id,
        message: `Cuộc họp "${row.title}" đã hủy. Lý do: ${input.lyDo}`,
        dueDate: utcDay(vnDate(row.startsAt)),
      });
      return saved;
    });
    return this.full(me, updated);
  }

  @Post(':id/da-hop')
  async markHeld(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireRead(me);
    const input = parseInput(HeldInput, body);
    const row = await this.mustEdit(me, id);
    for (const item of input.nguoiDu ?? []) {
      if (!row.attendees.some((attendee) => attendee.id === item.id)) throw new BadRequestException('Người dự không thuộc cuộc họp này.');
      if (item.coMat === 'UY_QUYEN' && !item.tenNguoiDuThay) throw new BadRequestException('Ủy quyền phải ghi tên người dự thay.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      for (const item of input.nguoiDu ?? []) {
        await tx.meetingAttendee.update({
          where: { id: item.id },
          data: { attendance: item.coMat, delegateName: item.coMat === 'UY_QUYEN' ? item.tenNguoiDuThay ?? null : null },
        });
      }
      const saved = await tx.meeting.update({ where: { id: row.id }, data: { status: 'DA_HOP', heldAt: new Date() }, include: MEETING_INCLUDE });
      await writeAudit(tx, { entityType: 'Meeting', entityId: row.id, action: 'DA_HOP', projectId: row.projectId, userId: me.userId });
      return saved;
    });
    return this.full(me, updated);
  }

  @Post(':id/vao-hop')
  async join(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireRead(me);
    const row = await this.load(id);
    if (!row) throw new NotFoundException('Không tìm thấy cuộc họp.');
    const unitId = await this.viewerUnit(me);
    if (!this.canSee(row, me, unitId)) throw new NotFoundException('Không tìm thấy cuộc họp.');
    if (row.status === 'HUY') throw new ConflictException('Cuộc họp đã hủy.');
    if (!this.mayJoin(row, me.userId)) throw new ForbiddenException('Bạn không vào được cuộc họp này.');
    if (!row.online) throw new BadRequestException('Cuộc họp không trực tuyến.');
    const config = await cuocHopConfig(this.prisma);
    if (!inJoinWindow(new Date(), row.startsAt, row.endsAt, config.cuaSoVaoHopPhut)) throw new BadRequestException(JOIN_WINDOW_MESSAGE);
    return externalJoin(row.externalUrl);
  }

  // ----------------------------------------------------------------

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireRead(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'CUOC_HOP_LAP') && !can(me, 'CUOC_HOP_XEM_TOAN_CONG_TY', null)) throw new ForbiddenException('Bạn không có quyền xem cuộc họp.');
  }

  private requireCreate(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'CUOC_HOP_LAP')) throw new ForbiddenException('Bạn không có quyền lập cuộc họp.');
  }

  private assertKind(config: CuocHopConfig, kind: string): void {
    if (!config.loai.some((item) => item.ma === kind)) throw new BadRequestException('Loại cuộc họp không có trong cấu hình.');
  }

  private async assertPerson(id: string, label: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { active: true, external: true } });
    if (!user || user.external || !user.active) throw new BadRequestException(`${label} phải là người dùng nội bộ đang dùng được.`);
  }

  private async assertDrafts(people: AttendeeDraft[]): Promise<void> {
    for (const person of people) {
      if (person.userId) await this.assertPerson(person.userId, 'Người dự');
    }
  }

  private async assertPlace(projectId: string | null, orgUnitId: string | null): Promise<void> {
    if (projectId && !(await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy dự án.');
    if (orgUnitId && !(await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đơn vị.');
  }

  private async warnings(startsAt: Date, endsAt: Date, people: AttendeeDraft[], projectId: string | null, ignoreMeetingId?: string): Promise<{ canhBao: PersonWarning[]; canhBaoDuAn: PersonWarning[] }> {
    const required = people.filter((person) => person.userId && person.required).map((person) => person.userId!);
    const internal = people.map((person) => person.userId).filter((id): id is string => id != null);
    const canhBao = await meetingConflictWarnings(this.prisma, { startsAt, endsAt, userIds: required, ignoreMeetingId });
    const canhBaoDuAn = projectId ? await projectAccessWarnings(this.prisma, projectId, internal) : [];
    return { canhBao, canhBaoDuAn };
  }

  private async viewerUnit(me: UserContext): Promise<string | null> {
    const employee = await this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { orgUnitId: true } });
    return employee?.orgUnitId ?? null;
  }

  private canSee(row: MeetingRow, me: UserContext, orgUnitId: string | null): boolean {
    if (me.external) return false;
    if (can(me, 'CUOC_HOP_XEM_TOAN_CONG_TY', null)) return true;
    if (row.chairId === me.userId || row.secretaryId === me.userId || row.createdById === me.userId) return true;
    if (row.attendees.some((item) => item.userId === me.userId)) return true;
    if (row.privacy === 'HAN_CHE') return false;
    if (row.projectId && can(me, 'DU_AN_XEM', row.projectId)) return true;
    return Boolean(row.orgUnitId && orgUnitId && row.orgUnitId === orgUnitId);
  }

  private mayJoin(row: MeetingRow, userId: string): boolean {
    if (row.chairId === userId || row.secretaryId === userId) return true;
    const mine = row.attendees.find((item) => item.userId === userId);
    return Boolean(mine && mine.response !== 'KHONG_THAM_DU');
  }

  private async load(id: string): Promise<MeetingRow | null> {
    if (!zUuid.safeParse(id).success) return null;
    return this.prisma.meeting.findUnique({ where: { id }, include: MEETING_INCLUDE });
  }

  private async mustEdit(me: UserContext, id: string): Promise<MeetingRow> {
    const row = await this.load(id);
    if (!row) throw new NotFoundException('Không tìm thấy cuộc họp.');
    if (row.chairId !== me.userId && row.secretaryId !== me.userId) throw new ForbiddenException('Chỉ chủ trì hoặc thư ký mới sửa được cuộc họp này.');
    if (row.status !== 'DU_KIEN') throw new ConflictException('Cuộc họp không còn ở trạng thái dự kiến.');
    return row;
  }

  private busy(row: MeetingRow) {
    return { id: row.id, tieuDe: 'Bận', batDau: row.startsAt, ketThuc: row.endsAt, biMat: true as const };
  }

  private seriesView(row: { id: string; title: string; kind: string; chairId: string; secretaryId: string | null; location: string | null; online: boolean; externalUrl: string | null; projectId: string | null; orgUnitId: string | null; privacy: string; createdById: string; startMinute: number; durationMinutes: number }, spec: SeriesDateSpec) {
    return {
      id: row.id,
      tieuDe: row.title,
      loai: row.kind,
      quyLuat: spec.rule,
      thu: spec.weekday,
      ngayTrongThang: spec.monthDay,
      thuThu: spec.monthOrdinal,
      tuNgay: spec.startsOn,
      denNgay: spec.endsOn,
      phutBatDau: row.startMinute,
      soPhut: row.durationMinutes,
      chuTriId: row.chairId,
      thuKyId: row.secretaryId,
      diaDiem: row.location,
      trucTuyen: row.online,
      duongDanNgoai: row.externalUrl,
      duAnId: row.projectId,
      donViId: row.orgUnitId,
      doRiengTu: row.privacy,
      nguoiTaoId: row.createdById,
    };
  }

  private async full(me: UserContext, row: MeetingRow, withLinks = true) {
    const config = await cuocHopConfig(this.prisma);
    const now = new Date();
    const trongKhung = inJoinWindow(now, row.startsAt, row.endsAt, config.cuaSoVaoHopPhut);
    const ids = row.attendees.map((item) => item.userId).filter((id): id is string => id != null);
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((user) => [user.id, user.fullName]));
    return {
      id: row.id,
      so: row.number,
      tieuDe: row.title,
      loai: row.kind,
      chuongTrinh: row.agenda,
      chuTriId: row.chairId,
      thuKyId: row.secretaryId,
      batDau: row.startsAt,
      ketThuc: row.endsAt,
      diaDiem: row.location,
      trucTuyen: row.online,
      duongDanNgoai: row.externalUrl,
      nhacDuongDanNgoai: row.online ? EXTERNAL_LINK_NOTE : null,
      duAnId: row.projectId,
      donViId: row.orgUnitId,
      doRiengTu: row.privacy,
      trangThai: row.status,
      lyDoHuy: row.cancelReason,
      mauId: row.seriesId,
      ngayBuoi: row.occurrenceOn ? isoDay(row.occurrenceOn) : null,
      suaRieng: row.detached,
      nguoiTaoId: row.createdById,
      biMat: false as const,
      nguoiDu: row.attendees.map((item) => ({
        id: item.id,
        nguoiDungId: item.userId,
        hoTen: item.userId ? users.get(item.userId) ?? null : item.externalName,
        donVi: item.externalOrg,
        batBuoc: item.required,
        phanHoi: item.response,
        lyDo: item.responseReason,
        lucPhanHoi: item.respondedAt,
        coMat: item.attendance,
        tenNguoiDuThay: item.delegateName,
      })),
      lienKet: withLinks ? await Promise.all(row.links.map((link) => presentLink(this.prisma, me, link))) : [],
      vaoHop: {
        hien: row.online && row.status !== 'HUY' && trongKhung && this.mayJoin(row, me.userId),
        trongKhung,
        goiM29: false as const,
        nhac: row.online ? EXTERNAL_LINK_NOTE : null,
      },
    };
  }
}

// M30-9 (docs/63 mục 3.4, 4.6, 7 số 11): API biên bản họp.
// - Thư ký (hoặc chủ trì, người được chỉ định) soạn và lưu nháp nhiều lần. Mỗi cuộc họp một bản nháp đang mở.
// - Phát hành: chỉ chủ trì hoặc người chủ trì chỉ định; cuộc họp phải "Đã họp". Phát hành thì khóa (trigger chặn sửa, xóa),
//   sinh một việc M20 nguồn CUOC_HOP cho mỗi dòng có người nội bộ và hạn (người giao = chủ trì, liên kết CUOC_HOP về cuộc họp).
// - Phiên bản mới chép dòng của bản trước kèm workTaskId — không sinh lại việc; dòng mới mới sinh; dòng bị bỏ không hủy việc,
//   chỉ ghi "không còn trong biên bản" vào việc cho chủ trì xử lý.
// - Cảnh báo quá tải (M30-5) hiện trước khi phát hành; chỉ phát hành khi gửi lại có xacNhanQuaTai.
// - Lưu bản in PDF vào kho M28 (cuocHop.luuVaoKho): máy chủ chưa có bộ sinh PDF — chưa làm, cột storedDocumentId để trống.
import './meeting-source.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { canSeeMeeting, usesMeetings, viewerUnitId } from './meeting-access.js';
import { DROPPED_NOTE, droppedTaskIds, isUnassigned, linesToGenerate, mayDraft, mayPublish, UNASSIGNED_NOTE } from './meeting-minutes.js';
import { notifyMeetingUsers } from './meeting-notify.js';
import { isoDay, utcDay } from './meeting-series.js';
import { accessFacts, canSeeTask, commandsProject } from './work-access.js';
import { endOfVnDay, vnDate } from './work-calendar.js';
import { giaoViecConfig, type GiaoViecConfig } from './work-config.js';
import { assignerContext } from './work-generate.js';
import { OVERLOAD_EVENT_NOTE, OVERLOAD_MESSAGE, taskAssignWarning } from './workload.controller.js';

type Tx = Prisma.TransactionClient;

const PRIORITIES = ['THAP', 'BINH_THUONG', 'CAO', 'KHAN'] as const;
const ENDED_TASK = new Set(['HOAN_THANH', 'HUY']);
const MEETING_INCLUDE = { attendees: true, links: true } as const;
const MINUTES_INCLUDE = { actions: { orderBy: { sortOrder: 'asc' } } } as const;

const LineInput = z.object({
  id: zUuid.optional(),
  noiDung: z.string().trim().min(1, 'Phải ghi nội dung dòng kết luận.').max(2000),
  nguoiThucHienId: zUuid.nullable().optional(),
  tenNguoiNgoai: z.string().trim().min(1).max(200).nullable().optional(),
  han: zDate.nullable().optional(),
  uuTien: z.enum(PRIORITIES).optional(),
  duAnId: zUuid.nullable().optional(),
}).superRefine((value, ctx) => {
  if (value.nguoiThucHienId && value.tenNguoiNgoai) ctx.addIssue({ code: 'custom', message: 'Dòng kết luận chỉ ghi một người: người dùng nội bộ hoặc tên người ngoài.' });
});
const DraftInput = z.object({
  chuongTrinh: z.string().trim().max(20_000).nullable().optional(),
  yKien: z.string().trim().max(50_000).nullable().optional(),
  ketLuan: z.string().trim().max(50_000).nullable().optional(),
  dong: z.array(LineInput).max(200).optional(),
});
const PublishInput = z.object({ xacNhanQuaTai: z.boolean().optional() });
const PublisherInput = z.object({ nguoiDungId: zUuid.nullable() });

type MeetingRow = Prisma.MeetingGetPayload<{ include: typeof MEETING_INCLUDE }>;
type MinutesRow = Prisma.MeetingMinutesGetPayload<{ include: typeof MINUTES_INCLUDE }>;

function taskNumber(seq: number): string {
  return `CV-${String(seq).padStart(5, '0')}`;
}

@Controller('cuoc-hop')
export class MeetingMinutesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':id/bien-ban')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const meeting = await this.visibleMeeting(me, id);
    return this.view(me, meeting);
  }

  @Put(':id/nguoi-phat-hanh')
  async setPublisher(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const meeting = await this.visibleMeeting(me, id);
    const input = parseInput(PublisherInput, body);
    if (meeting.chairId !== me.userId) throw new ForbiddenException('Chỉ chủ trì mới chỉ định người phát hành biên bản.');
    if (input.nguoiDungId) await this.assertPerson(input.nguoiDungId, 'Người phát hành');
    await this.prisma.$transaction(async (tx) => {
      await tx.meeting.update({ where: { id: meeting.id }, data: { minutesPublisherId: input.nguoiDungId } });
      await writeAudit(tx, { entityType: 'Meeting', entityId: meeting.id, action: 'CHI_DINH_PHAT_HANH', projectId: meeting.projectId, userId: me.userId, after: { nguoiPhatHanhId: input.nguoiDungId } });
    });
    return this.view(me, (await this.load(id))!);
  }

  @Put(':id/bien-ban')
  async saveDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const meeting = await this.visibleMeeting(me, id);
    const input = parseInput(DraftInput, body);
    if (!mayDraft(meeting, me.userId)) throw new ForbiddenException('Chỉ thư ký, chủ trì hoặc người được chỉ định mới soạn biên bản.');
    if (meeting.status === 'HUY') throw new ConflictException('Cuộc họp đã hủy, không soạn biên bản.');
    const lineIds = (input.dong ?? []).map((line) => line.id).filter((value): value is string => value != null);
    if (new Set(lineIds).size !== lineIds.length) throw new BadRequestException('Dòng kết luận bị trùng.');
    for (const line of input.dong ?? []) {
      if (line.nguoiThucHienId) await this.assertPerson(line.nguoiThucHienId, 'Người thực hiện');
      if (line.duAnId && !(await this.prisma.project.findUnique({ where: { id: line.duAnId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy dự án.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bien-ban-hop:${meeting.id}`}))`;
      const all = await tx.meetingMinutes.findMany({ where: { meetingId: meeting.id }, include: MINUTES_INCLUDE, orderBy: { version: 'desc' } });
      const published = all.find((row) => row.status === 'DA_PHAT_HANH') ?? null;
      let draft = all.find((row) => row.status === 'NHAP') ?? null;
      if (!draft) {
        // Phiên bản mới: chép nội dung và dòng của bản đã phát hành gần nhất, giữ workTaskId để không sinh trùng.
        draft = await tx.meetingMinutes.create({
          data: {
            meetingId: meeting.id,
            version: (all[0]?.version ?? 0) + 1,
            status: 'NHAP',
            agendaText: published?.agendaText ?? meeting.agenda ?? null,
            opinions: published?.opinions ?? null,
            conclusions: published?.conclusions ?? null,
            authorId: me.userId,
            actions: {
              create: (published?.actions ?? []).map((line) => ({
                sortOrder: line.sortOrder,
                content: line.content,
                assigneeId: line.assigneeId,
                externalAssigneeName: line.externalAssigneeName,
                dueOn: line.dueOn,
                priority: line.priority,
                projectId: line.projectId,
                workTaskId: line.workTaskId,
              })),
            },
          },
          include: MINUTES_INCLUDE,
        });
        await writeAudit(tx, { entityType: 'MeetingMinutes', entityId: draft.id, action: 'TAO', projectId: meeting.projectId, userId: me.userId, after: { phienBan: draft.version } });
      }
      await tx.meetingMinutes.update({
        where: { id: draft.id },
        data: {
          agendaText: input.chuongTrinh === undefined ? draft.agendaText : input.chuongTrinh || null,
          opinions: input.yKien === undefined ? draft.opinions : input.yKien || null,
          conclusions: input.ketLuan === undefined ? draft.conclusions : input.ketLuan || null,
          authorId: me.userId,
        },
      });
      if (input.dong) {
        // Dòng có id: dòng của bản nháp này hoặc của bản đã phát hành gần nhất — giữ việc đã sinh. Dòng không id: dòng mới.
        const known = new Map<string, { workTaskId: string | null }>();
        for (const line of published?.actions ?? []) known.set(line.id, line);
        for (const line of draft.actions) known.set(line.id, line);
        const rows = input.dong.map((line, index) => {
          if (line.id && !known.has(line.id)) throw new BadRequestException('Dòng kết luận không thuộc biên bản này.');
          return {
            minutesId: draft!.id,
            sortOrder: index,
            content: line.noiDung,
            assigneeId: line.nguoiThucHienId ?? null,
            externalAssigneeName: line.nguoiThucHienId ? null : line.tenNguoiNgoai ?? null,
            dueOn: line.han ?? null,
            priority: line.uuTien ?? 'BINH_THUONG',
            projectId: line.duAnId === undefined ? meeting.projectId : line.duAnId,
            workTaskId: line.id ? known.get(line.id)!.workTaskId : null,
          };
        });
        const taskIds = rows.map((row) => row.workTaskId).filter((value): value is string => value != null);
        if (new Set(taskIds).size !== taskIds.length) throw new BadRequestException('Một việc đã giao chỉ thuộc một dòng kết luận.');
        await tx.meetingAction.deleteMany({ where: { minutesId: draft.id } });
        if (rows.length > 0) await tx.meetingAction.createMany({ data: rows });
      }
      await writeAudit(tx, { entityType: 'MeetingMinutes', entityId: draft.id, action: 'LUU_NHAP', projectId: meeting.projectId, userId: me.userId, after: { phienBan: draft.version } });
    });
    return this.view(me, (await this.load(id))!);
  }

  /** Xem trước khi phát hành: dòng sẽ sinh việc, dòng chưa giao, việc không còn trong biên bản, cảnh báo quá tải. */
  @Post(':id/bien-ban/xem-truoc')
  async preview(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const meeting = await this.visibleMeeting(me, id);
    if (!mayPublish(meeting, me.userId)) throw new ForbiddenException('Chỉ chủ trì hoặc người được chủ trì chỉ định mới phát hành biên bản.');
    const { draft, published } = await this.versions(meeting.id);
    if (!draft) throw new ConflictException('Chưa có bản nháp biên bản để phát hành.');
    return this.publishPlan(meeting, draft, published);
  }

  @Post(':id/bien-ban/phat-hanh')
  async publish(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const meeting = await this.visibleMeeting(me, id);
    const input = parseInput(PublishInput, body ?? {});
    if (!mayPublish(meeting, me.userId)) throw new ForbiddenException('Chỉ chủ trì hoặc người được chủ trì chỉ định mới phát hành biên bản.');
    if (meeting.status !== 'DA_HOP') throw new ConflictException('Phải ghi "Đã họp" trước khi phát hành biên bản.');
    const { draft, published } = await this.versions(meeting.id);
    if (!draft) throw new ConflictException('Chưa có bản nháp biên bản để phát hành.');
    const plan = await this.publishPlan(meeting, draft, published);
    if (plan.canhBaoQuaTai.length > 0 && input.xacNhanQuaTai !== true) {
      throw new ConflictException({ message: OVERLOAD_MESSAGE, canhBao: plan.canhBaoQuaTai, canXacNhanQuaTai: true });
    }
    const overloaded = new Set(plan.canhBaoQuaTai.map((item) => item.dongId));
    const config = await giaoViecConfig(this.prisma);
    const chair = await this.prisma.$transaction((tx) => assignerContext(tx, meeting.chairId));
    if (!chair) throw new ConflictException('Chủ trì không còn là người dùng nội bộ đang dùng được — không sinh việc được.');
    const label = `Cuộc họp ${meeting.number}: ${meeting.title}`.slice(0, 300);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bien-ban-hop:${meeting.id}`}))`;
      const fresh = await tx.meetingMinutes.findUnique({ where: { id: draft.id }, include: MINUTES_INCLUDE });
      if (!fresh || fresh.status !== 'NHAP') throw new ConflictException('Bản nháp đã được phát hành hoặc thay đổi. Hãy tải lại.');
      const generate = linesToGenerate(fresh.actions);
      if (generate.length > 0) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cong-viec-m20'))`;
        let seq = (await tx.workTask.aggregate({ _max: { seq: true } }))._max.seq ?? 0;
        for (const line of generate) {
          const assigneeId = line.assigneeId!;
          const due = endOfVnDay(isoDay(line.dueOn!));
          const reception = await this.reception(tx, chair, assigneeId, line.projectId, config);
          const employee = await tx.employee.findUnique({ where: { userId: assigneeId }, select: { orgUnitId: true } });
          seq += 1;
          const task = await tx.workTask.create({
            data: {
              seq,
              number: taskNumber(seq),
              title: line.content.slice(0, 300),
              description: `Kết luận cuộc họp ${meeting.number} (biên bản phiên bản ${fresh.version}).`,
              assignerId: meeting.chairId,
              assigneeId,
              projectId: line.projectId,
              orgUnitId: employee?.orgUnitId ?? meeting.orgUnitId,
              priority: line.priority,
              originalDueAt: due,
              effectiveDueAt: due,
              dueDateOnly: true,
              needsResultApproval: reception.needsResultApproval,
              // Cuộc họp hạn chế: việc sinh ra cũng riêng tư, không lộ nội dung kết luận cho người ngoài cuộc họp.
              private: meeting.privacy === 'HAN_CHE',
              status: reception.status,
              acceptedAt: reception.acceptedAt,
              source: 'CUOC_HOP',
              links: { create: [{ objectType: 'CUOC_HOP', objectId: meeting.id, label }] },
            },
          });
          const quaTai = overloaded.has(line.id);
          await tx.workTaskEvent.create({
            data: {
              taskId: task.id,
              kind: 'GIAO',
              actorId: meeting.chairId,
              content: `${reception.note}${quaTai ? ` ${OVERLOAD_EVENT_NOTE}` : ''}`,
              after: { trangThai: reception.status, cuocHopId: meeting.id, ...(quaTai ? { quaTai: true } : {}) },
            },
          });
          await tx.meetingAction.update({ where: { id: line.id }, data: { workTaskId: task.id } });
        }
      }
      // Dòng có việc ở các bản trước mà bản này bỏ: không hủy việc, chỉ ghi chú cho chủ trì.
      if (published) {
        const dropped = droppedTaskIds(published.actions, fresh.actions);
        const open = await tx.workTask.findMany({ where: { id: { in: dropped } }, select: { id: true, status: true } });
        for (const task of open) {
          if (ENDED_TASK.has(task.status)) continue;
          await tx.workTaskEvent.create({
            data: { taskId: task.id, kind: 'BINH_LUAN', actorId: me.userId, content: `Dòng kết luận ${DROPPED_NOTE} phiên bản ${fresh.version} của cuộc họp ${meeting.number}. Chủ trì xem xét có hủy việc hay không.` },
          });
        }
        await tx.meetingMinutes.update({ where: { id: published.id }, data: { supersededAt: new Date() } });
      }
      await tx.meetingMinutes.update({ where: { id: fresh.id }, data: { status: 'DA_PHAT_HANH', publishedAt: new Date(), publishedById: me.userId } });
      await writeAudit(tx, { entityType: 'MeetingMinutes', entityId: fresh.id, action: 'PHAT_HANH', projectId: meeting.projectId, userId: me.userId, after: { phienBan: fresh.version, soViecSinh: generate.length } });
      const recipients = new Set<string>([meeting.chairId]);
      if (meeting.secretaryId) recipients.add(meeting.secretaryId);
      for (const row of meeting.attendees) if (row.userId) recipients.add(row.userId);
      recipients.delete(me.userId);
      await notifyMeetingUsers(tx, {
        userIds: [...recipients],
        projectId: meeting.projectId,
        key: `CUOC_HOP:bien-ban:${fresh.id}`,
        entityId: meeting.id,
        message: `Biên bản cuộc họp "${meeting.title}" (${meeting.number}) phiên bản ${fresh.version} đã phát hành.`,
        dueDate: utcDay(vnDate(new Date())),
      });
    }, { maxWait: 20_000, timeout: 60_000 });
    return this.view(me, (await this.load(id))!);
  }

  /** Khối "Việc từ buổi trước": buổi trước cùng mẫu lặp, hoặc gắn cùng đối tượng. Việc lọc theo quyền xem việc M20. */
  @Get(':id/viec-buoi-truoc')
  async previousTasks(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const meeting = await this.visibleMeeting(me, id);
    const previous = await this.previousMeeting(meeting);
    if (!previous || !canSeeMeeting(previous, me, await viewerUnitId(this.prisma, me))) return { buoiTruoc: null, viec: [] };
    const tasks = await this.prisma.workTask.findMany({
      where: { source: 'CUOC_HOP', links: { some: { objectType: 'CUOC_HOP', objectId: previous.id } } },
      include: { members: { select: { userId: true } } },
      orderBy: { seq: 'asc' },
    });
    const facts = await accessFacts(this.prisma, me);
    const visible = tasks.filter((task) => canSeeTask({ ...task, memberUserIds: task.members.map((member) => member.userId) }, me, facts));
    return {
      buoiTruoc: { id: previous.id, so: previous.number, tieuDe: previous.title, batDau: previous.startsAt },
      viec: visible.map((task) => ({
        id: task.id,
        so: task.number,
        tieuDe: task.title,
        trangThai: task.status,
        nguoiThucHienId: task.assigneeId,
        hanHieuLuc: task.effectiveDueAt,
        phanTram: task.progressPercent,
      })),
    };
  }

  // ----------------------------------------------------------------

  private async previousMeeting(meeting: MeetingRow): Promise<MeetingRow | null> {
    if (meeting.seriesId) {
      return this.prisma.meeting.findFirst({
        where: { seriesId: meeting.seriesId, startsAt: { lt: meeting.startsAt }, status: { not: 'HUY' } },
        include: MEETING_INCLUDE,
        orderBy: { startsAt: 'desc' },
      });
    }
    if (meeting.links.length === 0) return null;
    return this.prisma.meeting.findFirst({
      where: {
        id: { not: meeting.id },
        startsAt: { lt: meeting.startsAt },
        status: { not: 'HUY' },
        links: { some: { OR: meeting.links.map((link) => ({ objectType: link.objectType, objectId: link.objectId })) } },
      },
      include: MEETING_INCLUDE,
      orderBy: { startsAt: 'desc' },
    });
  }

  private async publishPlan(meeting: MeetingRow, draft: MinutesRow, published: MinutesRow | null) {
    const generate = linesToGenerate(draft.actions);
    const canhBaoQuaTai = [];
    for (const line of generate) {
      if (line.assigneeId === meeting.chairId) continue;
      const warning = await taskAssignWarning(this.prisma, line.assigneeId!, { estimatedMinutes: null, startDay: null, dueAt: endOfVnDay(isoDay(line.dueOn!)) });
      if (warning) canhBaoQuaTai.push({ dongId: line.id, nguoiThucHienId: line.assigneeId!, canhBao: warning });
    }
    return {
      phienBan: draft.version,
      dongSinhViec: generate.map((line) => ({ dongId: line.id, noiDung: line.content, nguoiThucHienId: line.assigneeId, han: isoDay(line.dueOn!) })),
      dongChuaGiao: draft.actions.filter(isUnassigned).map((line) => ({ dongId: line.id, noiDung: line.content, ghiChu: UNASSIGNED_NOTE })),
      viecKhongConTrongBienBan: published ? droppedTaskIds(published.actions, draft.actions) : [],
      canhBaoQuaTai,
    };
  }

  private async reception(tx: Tx, assigner: UserContext, assigneeId: string, projectId: string | null, config: GiaoViecConfig) {
    // Cùng quy tắc tự nhận khi giao thường (M20-1 mục 4.2): quản lý trực tiếp hoặc chỉ huy dự án giao thì việc được nhận ngay.
    if (assigner.userId === assigneeId) return { status: 'DA_NHAN' as const, acceptedAt: new Date(), needsResultApproval: false, note: 'Sinh từ biên bản họp. Chủ trì tự nhận.' };
    let auto = false;
    if (config.tuNhanKhiQuanLyGiao) {
      const employee = await tx.employee.findUnique({ where: { userId: assigneeId }, select: { manager: { select: { userId: true } } } });
      if (employee?.manager?.userId === assigner.userId) auto = true;
      if (projectId && commandsProject(assigner, projectId)) auto = true;
    }
    if (auto) return { status: 'DA_NHAN' as const, acceptedAt: new Date(), needsResultApproval: true, note: 'Sinh từ biên bản họp. Quản lý giao, việc được nhận ngay.' };
    return { status: 'CHO_NHAN' as const, acceptedAt: null, needsResultApproval: true, note: 'Sinh từ biên bản họp.' };
  }

  private async versions(meetingId: string): Promise<{ draft: MinutesRow | null; published: MinutesRow | null }> {
    const all = await this.prisma.meetingMinutes.findMany({ where: { meetingId }, include: MINUTES_INCLUDE, orderBy: { version: 'desc' } });
    return { draft: all.find((row) => row.status === 'NHAP') ?? null, published: all.find((row) => row.status === 'DA_PHAT_HANH') ?? null };
  }

  private async view(me: UserContext, meeting: MeetingRow) {
    const all = await this.prisma.meetingMinutes.findMany({ where: { meetingId: meeting.id }, include: MINUTES_INCLUDE, orderBy: { version: 'desc' } });
    const published = all.find((row) => row.status === 'DA_PHAT_HANH') ?? null;
    const latestKept = new Set((published?.actions ?? []).map((line) => line.workTaskId).filter((value): value is string => value != null));
    const everTasks = new Set<string>();
    for (const row of all) if (row.status === 'DA_PHAT_HANH') for (const line of row.actions) if (line.workTaskId) everTasks.add(line.workTaskId);
    const isChairSide = mayPublish(meeting, me.userId);
    return {
      cuocHopId: meeting.id,
      nguoiPhatHanhId: meeting.minutesPublisherId,
      coTheSoan: mayDraft(meeting, me.userId) && meeting.status !== 'HUY',
      coThePhatHanh: isChairSide && meeting.status === 'DA_HOP',
      // Chỉ chủ trì (và người được chỉ định) cần xử lý việc không còn trong biên bản.
      viecKhongConTrongBienBan: isChairSide ? [...everTasks].filter((taskId) => !latestKept.has(taskId)) : [],
      phienBan: all
        .filter((row) => row.status === 'DA_PHAT_HANH' || mayDraft(meeting, me.userId))
        .map((row) => ({
          id: row.id,
          phienBan: row.version,
          trangThai: row.status,
          chuongTrinh: row.agendaText,
          yKien: row.opinions,
          ketLuan: row.conclusions,
          nguoiSoanId: row.authorId,
          nguoiPhatHanhId: row.publishedById,
          lucPhatHanh: row.publishedAt,
          daCoBanThayThe: row.supersededAt != null,
          taiLieuKhoId: row.storedDocumentId,
          dong: row.actions.map((line) => ({
            id: line.id,
            thuTu: line.sortOrder,
            noiDung: line.content,
            nguoiThucHienId: line.assigneeId,
            tenNguoiNgoai: line.externalAssigneeName,
            han: line.dueOn ? isoDay(line.dueOn) : null,
            uuTien: line.priority,
            duAnId: line.projectId,
            viecId: line.workTaskId,
            ghiChu: isUnassigned(line) ? UNASSIGNED_NOTE : null,
          })),
        })),
    };
  }

  private async assertPerson(id: string, label: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { active: true, external: true } });
    if (!user || user.external || !user.active) throw new BadRequestException(`${label} phải là người dùng nội bộ đang dùng được.`);
  }

  private async load(id: string): Promise<MeetingRow | null> {
    if (!zUuid.safeParse(id).success) return null;
    return this.prisma.meeting.findUnique({ where: { id }, include: MEETING_INCLUDE });
  }

  /** Cuộc họp người này xem được nội dung. HAN_CHE mà không dự: 404 như không có. */
  private async visibleMeeting(me: UserContext, id: string): Promise<MeetingRow> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (!usesMeetings(me)) throw new ForbiddenException('Bạn không có quyền xem cuộc họp.');
    const row = await this.load(id);
    if (!row || !canSeeMeeting(row, me, await viewerUnitId(this.prisma, me))) throw new NotFoundException('Không tìm thấy cuộc họp.');
    return row;
  }
}

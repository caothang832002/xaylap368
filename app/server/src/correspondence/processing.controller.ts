// M28-4 (docs/61 mục 3.4, 4.5, 4.9; kiểm thử mục 7 số 11 — PL-72 CHUA-DOI-CHIEU): văn thư — chuyển xử lý và trình duyệt.
// - Chuyển xử lý văn bản đến (`CorrespondenceRouting`, CHỈ THÊM — không có API sửa, xóa; trigger chặn ở cơ sở dữ liệu):
//   văn thư chuyển lãnh đạo cho ý kiến (CHO_Y_KIEN) → lãnh đạo (VAN_THU_CHI_DAO, hoặc trưởng đơn vị nhận văn bản chuyển tới đơn vị) ghi ý kiến
//   chỉ đạo, giao xử lý chính (một người hoặc một đơn vị — trưởng đơn vị nhận), phối hợp, để biết → tạo việc M20 cho xử lý chính và phối hợp
//   (liên kết VAN_BAN_DEN, hạn = hạn xử lý, việc riêng tư khi văn bản không BINH_THUONG) → mục sổ DANG_XU_LY. Chuyển tiếp nhiều lần được.
// - Việc xử lý chính được duyệt xong → DA_XU_LY (src/correspondence/routing-sync.ts). Lưu tham khảo: lãnh đạo chọn khi văn bản chỉ để biết.
// - Người nhận việc xem được tệp văn bản dù không có quyền thư mục (src/correspondence/routing-access.ts).
// - Văn bản đi, nội bộ: NHAP → trình duyệt M14 loại VAN_BAN_DI (không có điều kiện tiền) → DA_DUYET; trả lại → NHAP; rút trình → NHAP.
//   Cấp số khi phát hành (correspondence.controller.ts).
// - M28-10 (docs/61 mục 6 số 2): "Việc của tôi" — văn bản đến còn mở đang chờ tôi cho ý kiến (chưa chuyển tiếp) hoặc xử lý chính, phối
//   hợp (việc M20 chưa xong).
// Luồng duyệt mặc định do phần mềm đặt, chờ 368 chốt. Không có quy tắc CHAN.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { CorrespondenceRoutingRole, CorrespondenceStatus } from '../generated/prisma/enums.js';
import type { Correspondence, CorrespondenceBook, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { endOfVnDay, vnDate } from '../work/work-calendar.js';
import { draftsInBook, entrySights, managesBook, type EntrySight } from './access.js';
import { viewEntry } from './correspondence.controller.js';

const ENTRY_MISSING = 'Không tìm thấy mục sổ.';
const OPEN_INCOMING: readonly CorrespondenceStatus[] = ['MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY'];
const TASK_ROLES: ReadonlySet<CorrespondenceRoutingRole> = new Set(['XU_LY_CHINH', 'PHOI_HOP']);
/** Việc M20 đã khép (không còn chờ người nhận xử lý). */
const TASK_CLOSED = new Set(['HOAN_THANH', 'HUY', 'TU_CHOI_NHAN']);

const RecipientInput = z.object({
  nguoiId: zUuid.optional(),
  donViId: zUuid.optional(),
  vaiTro: z.enum(['CHO_Y_KIEN', 'XU_LY_CHINH', 'PHOI_HOP', 'DE_BIET']),
});
const RouteInput = z.object({
  yKienChiDao: z.string().trim().min(1).max(4000).optional(),
  han: zDate.optional(),
  nguoiNhan: z.array(RecipientInput).min(1).max(50),
});
const NoteInput = z.object({ yKien: z.string().trim().min(1).max(2000).optional() });
const DecideInput = z.object({ thayCho: zUuid.optional(), yKien: z.string().trim().max(1000).optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });

type Tx = Prisma.TransactionClient;

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function taskNumber(seq: number): string {
  return `CV-${String(seq).padStart(5, '0')}`;
}

/** Số việc M20 kế tiếp — cùng khóa với src/work/work.controller.ts (không cấp trùng số khi hai nơi giao việc cùng lúc). */
async function nextTaskSeq(tx: Tx): Promise<number> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cong-viec-m20'))`;
  const max = await tx.workTask.aggregate({ _max: { seq: true } });
  return (max._max.seq ?? 0) + 1;
}

@Controller()
export class CorrespondenceProcessingController {
  constructor(private readonly prisma: PrismaService) {}

  private async load(me: UserContext, entryId: string, allowApprover = false): Promise<{ entry: Correspondence; book: CorrespondenceBook; sight: EntrySight | null }> {
    if (me.external || !zUuid.safeParse(entryId).success) throw new NotFoundException(ENTRY_MISSING);
    const entry = await this.prisma.correspondence.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException(ENTRY_MISSING);
    const sight = (await entrySights(this.prisma, me, [entry])).get(entry.id) ?? null;
    if (!sight && !(allowApprover && (await this.isPendingApprover(me, entry)))) throw new NotFoundException(ENTRY_MISSING);
    const book = await this.prisma.correspondenceBook.findUnique({ where: { id: entry.bookId } });
    if (!book) throw new NotFoundException(ENTRY_MISSING);
    return { entry, book, sight };
  }

  /** Người đang được chờ duyệt (hoặc đã duyệt một cấp) của phiên VAN_BAN_DI đang dở — bộ luồng duyệt chung vẫn tự kiểm khi quyết định. */
  private async isPendingApprover(me: UserContext, entry: Correspondence): Promise<boolean> {
    if (entry.status !== 'CHO_DUYET') return false;
    const req = await this.prisma.approvalRequest.findFirst({ where: { docType: 'VAN_BAN_DI', docId: entry.id, status: 'DANG_DUYET' }, include: { steps: true } });
    if (!req) return false;
    if (req.steps.some((step) => step.userId === me.userId)) return true;
    const levels = (req.levels ?? []) as { cap: number; vaiTro: string[]; nguoiCuThe?: string[] }[];
    return levels.some((level) => (level.nguoiCuThe ?? []).includes(me.userId) || me.roles.some((r) => level.vaiTro.includes(r.role) && (r.projectId === null || r.projectId === req.projectId)));
  }

  private async view(me: UserContext, entryId: string) {
    const { entry, book, sight } = await this.load(me, entryId, true);
    return viewEntry(entry, sight ?? { level: 'DAY_DU', download: false }, book);
  }

  /** Lãnh đạo cho ý kiến, giao xử lý: VAN_THU_CHI_DAO ở phạm vi của sổ, hoặc trưởng đơn vị đã nhận văn bản chuyển tới đơn vị mình. */
  private async directs(me: UserContext, entry: Correspondence): Promise<boolean> {
    if (can(me, 'VAN_THU_CHI_DAO', entry.scope === 'DU_AN' ? entry.projectId : null)) return true;
    return Boolean(await this.prisma.correspondenceRouting.findFirst({ where: { correspondenceId: entry.id, receiverId: me.userId, toOrgUnitId: { not: null } }, select: { id: true } }));
  }

  /** Người nhận thực tế: người dùng nội bộ đang dùng, hoặc trưởng đơn vị (đang làm việc, tài khoản dùng được). */
  private async receiverOf(item: z.infer<typeof RecipientInput>): Promise<{ receiverId: string; orgUnitId: string | null; name: string }> {
    if (Boolean(item.nguoiId) === Boolean(item.donViId)) throw new BadRequestException('Mỗi người nhận chọn đúng một người hoặc một đơn vị.');
    if (item.nguoiId) {
      const user = await this.prisma.user.findUnique({ where: { id: item.nguoiId }, select: { id: true, active: true, external: true, fullName: true } });
      if (!user || !user.active || user.external) throw new BadRequestException('Người nhận phải là người dùng nội bộ đang dùng được.');
      const employee = await this.prisma.employee.findFirst({ where: { userId: user.id, status: { not: 'DA_NGHI' } }, select: { orgUnitId: true } });
      return { receiverId: user.id, orgUnitId: employee?.orgUnitId ?? null, name: user.fullName };
    }
    const unit = await this.prisma.orgUnit.findUnique({
      where: { id: item.donViId! },
      select: { id: true, name: true, headEmployee: { select: { status: true, user: { select: { id: true, active: true, external: true } } } } },
    });
    if (!unit) throw new NotFoundException('Không tìm thấy đơn vị nhận.');
    const head = unit.headEmployee;
    if (!head || head.status === 'DA_NGHI' || !head.user || !head.user.active || head.user.external) {
      throw new BadRequestException(`Đơn vị "${unit.name}" chưa có trưởng đơn vị dùng được phần mềm — chọn người nhận cụ thể.`);
    }
    return { receiverId: head.user.id, orgUnitId: unit.id, name: unit.name };
  }

  // ---------------------------------------------------------------- việc của tôi (M28-10)

  /**
   * Văn bản đến còn mở đang chờ tôi: được chuyển "cho ý kiến" mà tôi chưa chuyển tiếp (chưa ghi ý kiến, giao xử lý), hoặc được giao xử lý
   * chính, phối hợp mà việc M20 chưa xong. "Để biết" không tính. Sắp theo hạn (không hạn xếp cuối).
   */
  @Get('van-thu/viec-cua-toi')
  async myItems(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng sổ văn thư.');
    const routed = await this.prisma.correspondenceRouting.findMany({
      where: { receiverId: me.userId, role: { not: 'DE_BIET' }, correspondence: { direction: 'DEN', status: { in: [...OPEN_INCOMING] } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 2000,
    });
    if (!routed.length) return [];
    const entryIds = [...new Set(routed.map((row) => row.correspondenceId))];
    const taskIds = routed.flatMap((row) => (row.workTaskId ? [row.workTaskId] : []));
    const [entries, mine, tasks] = await Promise.all([
      this.prisma.correspondence.findMany({ where: { id: { in: entryIds } } }),
      this.prisma.correspondenceRouting.findMany({ where: { correspondenceId: { in: entryIds }, fromUserId: me.userId }, select: { correspondenceId: true, createdAt: true } }),
      taskIds.length ? this.prisma.workTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, number: true, status: true } }) : [],
    ]);
    const taskOf = new Map(tasks.map((task) => [task.id, task]));
    const pending = routed.filter((row) => {
      if (row.role === 'CHO_Y_KIEN') return !mine.some((item) => item.correspondenceId === row.correspondenceId && item.createdAt >= row.createdAt);
      const task = row.workTaskId ? taskOf.get(row.workTaskId) : undefined;
      return Boolean(task && !TASK_CLOSED.has(task.status));
    });
    const sights = await entrySights(this.prisma, me, entries);
    const books = new Map((await this.prisma.correspondenceBook.findMany({ where: { id: { in: [...new Set(entries.map((row) => row.bookId))] } } })).map((book) => [book.id, book]));
    const senders = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(pending.map((row) => row.fromUserId))] } }, select: { id: true, fullName: true } })).map((user) => [user.id, user.fullName]));
    const out = [];
    for (const entry of entries) {
      const sight = sights.get(entry.id);
      const mineHere = pending.filter((row) => row.correspondenceId === entry.id);
      if (!sight || !mineHere.length) continue;
      const due = day(entry.dueDate);
      out.push({
        muc: viewEntry(entry, sight, books.get(entry.bookId)),
        viecCuaToi: mineHere.map((row) => {
          const task = row.workTaskId ? taskOf.get(row.workTaskId) : undefined;
          return {
            chuyenXuLyId: row.id,
            vaiTro: row.role,
            nguoiChuyen: senders.get(row.fromUserId) ?? null,
            yKienChiDao: sight.level === 'DAY_DU' ? row.instruction : null,
            han: day(row.dueDate) ?? due,
            viec: task ? { id: task.id, so: task.number, trangThai: task.status } : null,
            luc: row.createdAt,
          };
        }),
        han: due,
      });
    }
    out.sort((a, b) => (a.han ?? '9999-12-31').localeCompare(b.han ?? '9999-12-31'));
    return out;
  }

  // ---------------------------------------------------------------- chuyển xử lý văn bản đến

  @Get('van-thu/muc/:entryId/chuyen-xu-ly')
  async routings(@CurrentUser() me: UserContext, @Param('entryId') entryId: string) {
    const { entry, sight } = await this.load(me, entryId);
    if (sight?.level !== 'DAY_DU') return [];
    const rows = await this.prisma.correspondenceRouting.findMany({ where: { correspondenceId: entry.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Người nhận mở mục: ghi "đã xem lúc" (cột duy nhất được ghi sau khi thêm).
    const unseen = rows.filter((row) => row.receiverId === me.userId && !row.seenAt).map((row) => row.id);
    const now = new Date();
    if (unseen.length) await this.prisma.correspondenceRouting.updateMany({ where: { id: { in: unseen }, seenAt: null }, data: { seenAt: now } });
    const userIds = [...new Set(rows.flatMap((row) => [row.fromUserId, row.receiverId, ...(row.toUserId ? [row.toUserId] : [])]))];
    const unitIds = [...new Set(rows.flatMap((row) => (row.toOrgUnitId ? [row.toOrgUnitId] : [])))];
    const taskIds = rows.flatMap((row) => (row.workTaskId ? [row.workTaskId] : []));
    const [users, units, tasks] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, name: true } }),
      this.prisma.workTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, number: true, status: true } }),
    ]);
    const userName = new Map(users.map((user) => [user.id, user.fullName]));
    const unitName = new Map(units.map((unit) => [unit.id, unit.name]));
    const taskOf = new Map(tasks.map((task) => [task.id, task]));
    return rows.map((row) => ({
      id: row.id,
      vaiTro: row.role,
      nguoiChuyenId: row.fromUserId,
      nguoiChuyen: userName.get(row.fromUserId) ?? null,
      nguoiId: row.toUserId,
      donViId: row.toOrgUnitId,
      tenNhan: row.toOrgUnitId ? unitName.get(row.toOrgUnitId) ?? null : userName.get(row.toUserId ?? '') ?? null,
      nguoiNhanThucTeId: row.receiverId,
      nguoiNhanThucTe: userName.get(row.receiverId) ?? null,
      yKienChiDao: row.instruction,
      han: day(row.dueDate),
      viec: row.workTaskId ? { id: row.workTaskId, so: taskOf.get(row.workTaskId)?.number ?? null, trangThai: taskOf.get(row.workTaskId)?.status ?? null } : null,
      daXemLuc: unseen.includes(row.id) ? now : row.seenAt,
      luc: row.createdAt,
    }));
  }

  /**
   * Chuyển xử lý (một lần bấm, nhiều người nhận, cùng ý kiến chỉ đạo và hạn). Văn thư chỉ chuyển "cho ý kiến"; giao xử lý chính, phối hợp,
   * để biết cần quyền chỉ đạo. Mỗi lần một xử lý chính. Xử lý chính, phối hợp sinh việc M20 — hạn = hạn xử lý (ghi `han` thì đặt lại hạn
   * xử lý của mục).
   */
  @Post('van-thu/muc/:entryId/chuyen-xu-ly')
  async route(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(RouteInput, body);
    const { entry, book, sight } = await this.load(me, entryId);
    if (entry.direction !== 'DEN') throw new BadRequestException('Chỉ chuyển xử lý văn bản đến.');
    if (!OPEN_INCOMING.includes(entry.status)) throw new BadRequestException('Văn bản đã xử lý xong, lưu tham khảo hoặc đã hủy — không chuyển xử lý được.');
    if (sight?.level !== 'DAY_DU') throw new ForbiddenException('Văn bản mật: chỉ người xem được nội dung mới chuyển xử lý.');
    const clerk = managesBook(me, book);
    const director = await this.directs(me, entry);
    const onlyOpinion = input.nguoiNhan.every((item) => item.vaiTro === 'CHO_Y_KIEN');
    if (!director && !(clerk && onlyOpinion)) {
      throw new ForbiddenException(clerk ? 'Văn thư chỉ chuyển lãnh đạo cho ý kiến; giao xử lý cần quyền VAN_THU_CHI_DAO.' : 'Bạn không có quyền chuyển xử lý văn bản này.');
    }
    if (input.nguoiNhan.filter((item) => item.vaiTro === 'XU_LY_CHINH').length > 1) throw new BadRequestException('Mỗi lần chỉ giao một người (hoặc một đơn vị) xử lý chính.');
    const receivers: (z.infer<typeof RecipientInput> & { receiverId: string; orgUnitId: string | null; name: string })[] = [];
    const seen = new Set<string>();
    for (const item of input.nguoiNhan) {
      const receiver = await this.receiverOf(item);
      const key = `${item.nguoiId ?? item.donViId}`;
      if (seen.has(key)) throw new BadRequestException('Một người nhận chỉ ghi một lần trong một lần chuyển.');
      seen.add(key);
      receivers.push({ ...item, ...receiver });
    }
    const today = vnDate(new Date());
    const dueDay = input.han ? day(input.han)! : day(entry.dueDate);
    const makesTasks = receivers.some((item) => TASK_ROLES.has(item.vaiTro));
    if (makesTasks && !dueDay) throw new BadRequestException('Văn bản chưa có hạn xử lý — ghi hạn khi giao xử lý.');
    if (input.han && dueDay! < today) throw new BadRequestException('Hạn xử lý không được trước hôm nay.');
    const secret = entry.confidentiality !== 'BINH_THUONG';
    const label = `Văn bản đến ${entry.reference ?? ''}`.trim();
    const created = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ status: CorrespondenceStatus }[]>`SELECT "status" FROM "Correspondence" WHERE "id" = ${entry.id}::uuid FOR UPDATE`;
      if (!locked[0] || !OPEN_INCOMING.includes(locked[0].status)) throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      const ids: string[] = [];
      for (const item of receivers) {
        let workTaskId: string | null = null;
        if (TASK_ROLES.has(item.vaiTro)) {
          const self = item.receiverId === me.userId;
          const seq = await nextTaskSeq(tx);
          const main = item.vaiTro === 'XU_LY_CHINH';
          const task = await tx.workTask.create({
            data: {
              seq,
              number: taskNumber(seq),
              title: (secret ? `${main ? 'Xử lý' : 'Phối hợp xử lý'} ${label} (văn bản mật)` : `${main ? 'Xử lý' : 'Phối hợp xử lý'} ${label}: ${entry.summary}`).slice(0, 300),
              description: secret ? null : input.yKienChiDao ?? null,
              assignerId: me.userId,
              assigneeId: item.receiverId,
              projectId: entry.projectId,
              orgUnitId: item.orgUnitId,
              priority: entry.urgency === 'THUONG' ? 'BINH_THUONG' : 'KHAN',
              originalDueAt: endOfVnDay(dueDay!),
              effectiveDueAt: endOfVnDay(dueDay!),
              dueDateOnly: true,
              // Xử lý chính: người giao duyệt kết quả — duyệt xong thì mục sổ DA_XU_LY. Phối hợp, tự giao cho mình: không cần duyệt.
              needsResultApproval: main && !self,
              private: secret,
              status: self ? 'DA_NHAN' : 'CHO_NHAN',
              acceptedAt: self ? new Date() : null,
              source: 'DOI_TUONG',
              links: { create: [{ objectType: 'VAN_BAN_DEN', objectId: entry.id, label }] },
            },
          });
          await tx.workTaskEvent.create({
            data: { taskId: task.id, kind: 'GIAO', actorId: me.userId, content: `Giao từ chuyển xử lý ${label} (${main ? 'xử lý chính' : 'phối hợp'}).`, after: { trangThai: task.status } },
          });
          workTaskId = task.id;
        }
        const row = await tx.correspondenceRouting.create({
          data: {
            correspondenceId: entry.id, fromUserId: me.userId, toUserId: item.nguoiId ?? null, toOrgUnitId: item.donViId ?? null, receiverId: item.receiverId,
            role: item.vaiTro, instruction: input.yKienChiDao ?? null, dueDate: TASK_ROLES.has(item.vaiTro) && dueDay ? new Date(`${dueDay}T00:00:00.000Z`) : null, workTaskId,
          },
        });
        ids.push(row.id);
      }
      const data: Prisma.CorrespondenceUpdateInput = {};
      if (makesTasks) data.status = 'DANG_XU_LY';
      else if (locked[0].status === 'MOI_VAO_SO' && receivers.some((item) => item.vaiTro === 'CHO_Y_KIEN')) data.status = 'CHO_Y_KIEN';
      if (input.han) data.dueDate = new Date(`${dueDay}T00:00:00.000Z`);
      if (Object.keys(data).length) await tx.correspondence.update({ where: { id: entry.id }, data });
      await writeAudit(tx, {
        entityType: 'Correspondence', entityId: entry.id, action: 'CHUYEN_XU_LY', projectId: entry.projectId, userId: me.userId,
        before: { trangThai: locked[0].status },
        after: { trangThai: data.status ?? locked[0].status, chuyenXuLy: ids, nguoiNhan: receivers.map((item) => ({ vaiTro: item.vaiTro, nguoiId: item.receiverId, donViId: item.donViId ?? null })) },
      });
      return ids;
    });
    const all = await this.routings(me, entry.id);
    return { muc: await this.view(me, entry.id), chuyenXuLy: all.filter((row) => created.includes(row.id)) };
  }

  /** Lưu tham khảo: văn bản chỉ để biết (lãnh đạo chọn). Chỉ khi chưa giao xử lý. */
  @Post('van-thu/muc/:entryId/luu-tham-khao')
  async archive(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(NoteInput, body ?? {});
    const { entry, sight } = await this.load(me, entryId);
    if (entry.direction !== 'DEN') throw new BadRequestException('Chỉ văn bản đến mới lưu tham khảo.');
    if (sight?.level !== 'DAY_DU' || !(await this.directs(me, entry))) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền VAN_THU_CHI_DAO).');
    if (entry.status !== 'MOI_VAO_SO' && entry.status !== 'CHO_Y_KIEN') throw new BadRequestException('Chỉ lưu tham khảo văn bản chưa giao xử lý.');
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.correspondence.updateMany({ where: { id: entry.id, status: entry.status }, data: { status: 'LUU_THAM_KHAO', ...(input.yKien ? { resultNote: input.yKien } : {}) } });
      if (!r.count) throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'LUU_THAM_KHAO', projectId: entry.projectId, userId: me.userId, before: { trangThai: entry.status }, after: { trangThai: 'LUU_THAM_KHAO', yKien: input.yKien ?? null } });
    });
    return this.view(me, entry.id);
  }

  // ---------------------------------------------------------------- văn bản đi, nội bộ: trình duyệt M14 (VAN_BAN_DI)

  private async docInfo(entry: Correspondence): Promise<DocInfo> {
    const employee = await this.prisma.employee.findFirst({ where: { userId: entry.createdById, status: { not: 'DA_NGHI' } }, select: { id: true }, orderBy: { createdAt: 'asc' } });
    return {
      projectId: entry.projectId, contractId: entry.contractId, amount: null, days: null, creatorId: entry.createdById,
      title: entry.confidentiality === 'BINH_THUONG' ? `Văn bản đi: ${entry.summary}`.slice(0, 300) : 'Văn bản đi (văn bản mật)',
      employeeId: employee?.id ?? null,
    };
  }

  private legacy(entry: Correspondence, info: DocInfo) {
    return { info, submittedById: entry.createdById, submittedAt: entry.updatedAt };
  }

  private async approvalView(entryId: string) {
    const req = await this.prisma.approvalRequest.findFirst({ where: { docType: 'VAN_BAN_DI', docId: entryId }, orderBy: { round: 'desc' }, include: { steps: { orderBy: { decidedAt: 'asc' } } } });
    return req ? { id: req.id, lan: req.round, trangThai: req.status, capDangCho: req.currentLevel, buoc: req.steps.map((s) => ({ cap: s.level, quyetDinh: s.decision, nguoiId: s.userId, thayCho: s.onBehalfOfId, yKien: s.comment, luc: s.decidedAt })) } : null;
  }

  @Get('van-thu/muc/:entryId/duyet')
  async approvalState(@CurrentUser() me: UserContext, @Param('entryId') entryId: string) {
    const { entry } = await this.load(me, entryId, true);
    return { trangThai: entry.status, phienDuyet: await this.approvalView(entry.id) };
  }

  /** Trình duyệt: người lập (soạn được ở sổ này) hoặc văn thư giữ sổ; phải có dự thảo (tài liệu kho) gắn với mục. */
  @Post('van-thu/muc/:entryId/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('entryId') entryId: string) {
    const { entry, book, sight } = await this.load(me, entryId);
    if (entry.direction === 'DEN') throw new BadRequestException('Văn bản đến không trình duyệt.');
    if (entry.status !== 'NHAP') throw new BadRequestException('Chỉ trình văn bản đang ở trạng thái nháp.');
    const owner = entry.createdById === me.userId && draftsInBook(me, book);
    if (!owner && !managesBook(me, book)) throw new ForbiddenException('Bạn không có quyền trình văn bản này (người lập hoặc văn thư giữ sổ).');
    if (sight?.level !== 'DAY_DU') throw new ForbiddenException('Văn bản mật: chỉ người xem được nội dung mới trình.');
    if (!entry.documentId) throw new BadRequestException('Chưa có dự thảo — tải dự thảo vào kho hồ sơ và gắn với mục sổ trước khi trình.');
    const info = await this.docInfo(entry);
    const warnings = await this.prisma.$transaction(async (tx) => {
      const r = await tx.correspondence.updateMany({ where: { id: entry.id, status: 'NHAP' }, data: { status: 'CHO_DUYET' } });
      if (!r.count) throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      const submitted = await startDocumentApproval(tx, this.prisma, me, 'VAN_BAN_DI', entry.id, info);
      await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'TRINH_DUYET', projectId: entry.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'CHO_DUYET', phienDuyet: submitted.phien.id } });
      return submitted.canhBao as string[];
    });
    return { ...(await this.view(me, entry.id)), phienDuyet: await this.approvalView(entry.id), canhBao: warnings };
  }

  /** Duyệt cấp đang chờ (bộ luồng duyệt chung kiểm ai duyệt được, người lập không tự duyệt). Duyệt xong mọi cấp → DA_DUYET. */
  @Post('van-thu/muc/:entryId/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(DecideInput, body ?? {});
    const { entry } = await this.load(me, entryId, true);
    if (entry.status !== 'CHO_DUYET') throw new ConflictException('Văn bản không ở trạng thái chờ duyệt.');
    const info = await this.docInfo(entry);
    await this.prisma.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'VAN_BAN_DI', entry.id, { decision: 'DUYET', comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, legacy: this.legacy(entry, info) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'DUYET_CAP', projectId: entry.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const r = await tx.correspondence.updateMany({ where: { id: entry.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET' } });
      if (!r.count) throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'DUYET', projectId: entry.projectId, userId: me.userId, before: { trangThai: 'CHO_DUYET' }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return { ...(await this.view(me, entry.id)), phienDuyet: await this.approvalView(entry.id) };
  }

  /** Trả lại: mục về NHAP để người lập sửa rồi trình lại. */
  @Post('van-thu/muc/:entryId/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(ReasonInput.extend({ thayCho: zUuid.optional() }), body);
    const { entry } = await this.load(me, entryId, true);
    if (entry.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được văn bản đang chờ duyệt.');
    const info = await this.docInfo(entry);
    await this.prisma.$transaction(async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'VAN_BAN_DI', entry.id, { decision: 'TRA_LAI', comment: input.lyDo, onBehalfOfId: input.thayCho ?? null, legacy: this.legacy(entry, info) });
      const r = await tx.correspondence.updateMany({ where: { id: entry.id, status: 'CHO_DUYET' }, data: { status: 'NHAP' } });
      if (!r.count) throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'TRA_LAI', projectId: entry.projectId, userId: me.userId, before: { trangThai: 'CHO_DUYET' }, after: { trangThai: 'NHAP', lyDo: input.lyDo } });
    });
    return { ...(await this.view(me, entry.id)), phienDuyet: await this.approvalView(entry.id) };
  }

  /** Rút trình duyệt: người lập hoặc văn thư giữ sổ; phiên đang dở bị hủy, mục về NHAP. */
  @Post('van-thu/muc/:entryId/rut-trinh')
  async withdraw(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(ReasonInput, body);
    const { entry, book } = await this.load(me, entryId);
    if (entry.status !== 'CHO_DUYET') throw new BadRequestException('Chỉ rút được văn bản đang chờ duyệt.');
    if (entry.createdById !== me.userId && !managesBook(me, book)) throw new ForbiddenException('Bạn không có quyền rút trình văn bản này.');
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.correspondence.updateMany({ where: { id: entry.id, status: 'CHO_DUYET' }, data: { status: 'NHAP' } });
      if (!r.count) throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      await cancelDocumentApproval(tx, me, 'VAN_BAN_DI', entry.id, input.lyDo);
      await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'RUT_TRINH', projectId: entry.projectId, userId: me.userId, before: { trangThai: 'CHO_DUYET' }, after: { trangThai: 'NHAP', lyDo: input.lyDo } });
    });
    return this.view(me, entry.id);
  }
}

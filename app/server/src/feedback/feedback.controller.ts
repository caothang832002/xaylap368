// M33-1 (docs/68 mục 5): góp ý của người dùng — gửi phiếu kèm ảnh chụp, video quay màn hình; đội hỗ trợ đọc, trả lời, đổi trạng thái.
// Luồng lấy từ phần mềm MIG (cùng chủ dự án), làm lại trên NestJS + Prisma thay cho Firebase.
// - Mọi tài khoản trong công ty đều gửi được và chỉ thấy phiếu của mình. Tài khoản ngoài chưa mở (mặc định bị chặn ở auth.guard).
// - Người có quyền GOP_Y_XU_LY (vai trò toàn công ty; mặc định chỉ Quản trị) thấy mọi phiếu, trả lời, ghi chú nội bộ, đổi trạng thái.
// - Tệp lưu như tệp đính kèm thường (UPLOAD_DIR, mã băm SHA-256) nhưng là tệp riêng: không tải được qua /tep chung (PRIVATE_FILE_OWNERS).
// - Ảnh chụp màn hình có thể chứa dữ liệu cá nhân của người khác (PL-17): chỉ người gửi và đội hỗ trợ mở được tệp.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AI_BOT_NAME,
  FEEDBACK_KINDS,
  FEEDBACK_STATUSES,
  IMPACTS,
  MAX_FILE_BYTES,
  MAX_FILES_PER_POST,
  OPEN_STATUSES,
  PRIORITIES,
  TOO_MANY_FILES,
  computePriority,
  formatFeedbackCode,
  handlerMayMove,
  inspectFeedbackFile,
  messageBody,
  type FeedbackStatus,
  type Priority,
} from './feedback-rules.js';
import { computeSla } from './feedback-sla.js';

/** Loại đối tượng của tệp trong bảng Attachment. Cả hai đều là tệp riêng (attachments.controller.ts PRIVATE_FILE_OWNERS). */
export const FEEDBACK_FILE_TYPE = 'GopY';
export const FEEDBACK_MESSAGE_FILE_TYPE = 'GopYTinNhan';

const NOT_FOUND = 'Không tìm thấy phiếu góp ý.';

/** Trường gửi kèm biểu mẫu nhiều phần đều là chuỗi: "true"/"false" đổi sang đúng sai. */
const zFormBool = z.union([z.boolean(), z.enum(['true', 'false', '1', '0'])]).transform((v) => v === true || v === 'true' || v === '1');
const zShort = (max: number) => z.string().trim().max(max);

const CreateInput = z.object({
  loai: z.enum(FEEDBACK_KINDS),
  tieuDe: zShort(200).min(3, 'Tiêu đề cần ít nhất 3 ký tự.'),
  noiDung: zShort(10_000).min(5, 'Hãy mô tả ít nhất vài chữ.'),
  anhHuong: z.enum(IMPACTS).optional(),
  coCachKhac: zFormBool.optional(),
  trang: zShort(300).optional(),
  duongDan: zShort(1000).optional(),
  trinhDuyet: zShort(500).optional(),
  manHinh: zShort(40).optional(),
  phienBan: zShort(80).optional(),
});

const MessageInput = z.object({
  noiDung: zShort(10_000).optional(),
  noiBo: zFormBool.optional(),
});

const UpdateInput = z.object({
  trangThai: z.enum(FEEDBACK_STATUSES).optional(),
  mucUuTien: z.enum(PRIORITIES).optional(),
  phienBanSua: zShort(80).nullable().optional(),
});

const ConfirmInput = z.object({
  daOn: z.boolean(),
  haiLong: z.number().int().min(1).max(5).optional(),
  lyDo: zShort(2000).optional(),
});

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  size: number;
}

type FeedbackRow = NonNullable<Awaited<ReturnType<PrismaService['feedback']['findUnique']>>>;

export function canHandleFeedback(me: UserContext): boolean {
  return can(me, 'GOP_Y_XU_LY', null);
}

@Controller('gop-y')
export class FeedbackController {
  constructor(private readonly prisma: PrismaService) {}

  /** Số phiếu cần xem cho nút Góp ý: phiếu của tôi có trả lời mới; với đội hỗ trợ thêm số phiếu có tin mới hoặc còn mới. */
  @Get('chua-doc')
  async unread(@CurrentUser() me: UserContext) {
    const cuaToi = await this.prisma.feedback.count({ where: { reporterId: me.userId, unreadForReporter: true } });
    if (!canHandleFeedback(me)) return { cuaToi, canXuLy: null, xuLy: false };
    const canXuLy = await this.prisma.feedback.count({ where: { OR: [{ unreadForHandler: true }, { status: 'MOI' }] } });
    return { cuaToi, canXuLy, xuLy: true };
  }

  /** Phiếu của tôi, mới nhất trước. */
  @Get('cua-toi')
  async mine(@CurrentUser() me: UserContext) {
    const rows = await this.prisma.feedback.findMany({ where: { reporterId: me.userId }, orderBy: { lastMessageAt: 'desc' }, take: 200 });
    return { muc: rows.map((r) => this.summary(r, false)) };
  }

  /** Hộp góp ý của đội hỗ trợ. `?trangThai=MO` (mặc định) là các phiếu còn mở; `TAT_CA` hoặc một trạng thái cụ thể. */
  @Get()
  async inbox(@CurrentUser() me: UserContext, @Query('trangThai') status?: string) {
    requirePermission(me, 'GOP_Y_XU_LY', null);
    const where =
      !status || status === 'MO'
        ? { status: { in: [...OPEN_STATUSES] } }
        : status === 'TAT_CA'
          ? {}
          : (FEEDBACK_STATUSES as readonly string[]).includes(status)
            ? { status }
            : null;
    if (!where) throw new BadRequestException('Trạng thái lọc không hợp lệ.');
    const rows = await this.prisma.feedback.findMany({ where, orderBy: [{ lastMessageAt: 'desc' }], take: 500 });
    const names = await this.namesOf(rows.map((r) => r.reporterId));
    return { muc: rows.map((r) => ({ ...this.summary(r, true), nguoiGui: names.get(r.reporterId) ?? '' })) };
  }

  /** Gửi phiếu mới: chữ + tối đa 5 tệp (trường "tep"). Máy tự ghi trang đang mở, trình duyệt, màn hình, phiên bản. */
  @Post()
  @UseInterceptors(FilesInterceptor('tep', MAX_FILES_PER_POST + 1, { limits: { fileSize: MAX_FILE_BYTES } }))
  async create(@CurrentUser() me: UserContext, @UploadedFiles() files: UploadedBlob[] | undefined, @Body() body: unknown) {
    const input = parseInput(CreateInput, body ?? {});
    const accepted = this.checkFiles(files ?? []);
    const impact = input.loai === 'LOI' ? (input.anhHuong ?? null) : null;
    const hasWorkaround = input.loai === 'LOI' ? (input.coCachKhac ?? null) : null;
    const priority = computePriority({ kind: input.loai, impact, hasWorkaround });
    const now = new Date();
    const sla = computeSla(priority, now);
    const stored = await this.storeFiles(accepted);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.feedback.create({
        data: {
          kind: input.loai,
          title: input.tieuDe,
          body: input.noiDung,
          priority,
          impact,
          hasWorkaround,
          route: input.trang ?? null,
          url: input.duongDan ?? null,
          userAgent: input.trinhDuyet ?? null,
          screenSize: input.manHinh ?? null,
          appVersion: input.phienBan ?? null,
          reporterId: me.userId,
          lastMessageAt: now,
          responseDueAt: new Date(sla.responseDueAt),
          fixDueAt: sla.fixDueAt ? new Date(sla.fixDueAt) : null,
        },
      });
      await this.recordFiles(tx, stored, FEEDBACK_FILE_TYPE, created.id, me.userId);
      return created;
    });
    return { ...this.summary(row, false), soTep: stored.length };
  }

  /** Chi tiết phiếu, các tin và tệp. Mở phiếu thì đánh dấu đã xem cho phía người mở. */
  @Get(':id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const { row, handler } = await this.load(me, id);
    if (handler && row.unreadForHandler) await this.prisma.feedback.update({ where: { id: row.id }, data: { unreadForHandler: false } });
    if (row.reporterId === me.userId && row.unreadForReporter) await this.prisma.feedback.update({ where: { id: row.id }, data: { unreadForReporter: false } });
    const messages = await this.prisma.feedbackMessage.findMany({
      where: { feedbackId: row.id, ...(handler ? {} : { internal: false }) },
      orderBy: { createdAt: 'asc' },
    });
    const files = await this.prisma.attachment.findMany({
      where: {
        OR: [
          { entityType: FEEDBACK_FILE_TYPE, entityId: row.id },
          { entityType: FEEDBACK_MESSAGE_FILE_TYPE, entityId: { in: messages.map((m) => m.id) } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, entityType: true, entityId: true, fileName: true, mimeType: true, size: true },
    });
    const fileView = (f: (typeof files)[number]) => ({ id: f.id, ten: f.fileName, loai: f.mimeType, kichThuoc: f.size });
    const names = await this.namesOf([row.reporterId, ...messages.map((m) => m.authorId)]);
    return {
      ...this.summary(row, handler),
      noiDung: row.body,
      nguoiGui: names.get(row.reporterId) ?? '',
      laNguoiGui: row.reporterId === me.userId,
      xuLy: handler,
      tep: files.filter((f) => f.entityType === FEEDBACK_FILE_TYPE).map(fileView),
      tin: messages.map((m) => ({
        id: m.id,
        noiDung: m.body,
        tuDoiHoTro: m.fromHandler,
        noiBo: m.internal,
        nguoiViet: m.fromHandler && !handler ? (names.get(m.authorId) === AI_BOT_NAME ? AI_BOT_NAME : 'Đội hỗ trợ') : (names.get(m.authorId) ?? ''),
        luc: m.createdAt,
        tep: files.filter((f) => f.entityType === FEEDBACK_MESSAGE_FILE_TYPE && f.entityId === m.id).map(fileView),
      })),
      ...(handler
        ? { trang: row.route, duongDan: row.url, trinhDuyet: row.userAgent, manHinh: row.screenSize, phienBan: row.appVersion }
        : {}),
    };
  }

  /** Gửi tin trong phiếu (chữ và/hoặc tệp). Đội hỗ trợ có thể ghi chú nội bộ. Người gửi không nhắn vào phiếu đã đóng. */
  @Post(':id/tin-nhan')
  @UseInterceptors(FilesInterceptor('tep', MAX_FILES_PER_POST + 1, { limits: { fileSize: MAX_FILE_BYTES } }))
  async message(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFiles() files: UploadedBlob[] | undefined, @Body() body: unknown) {
    const { row, handler } = await this.load(me, id);
    const input = parseInput(MessageInput, body ?? {});
    const internal = handler && input.noiBo === true;
    if (input.noiBo && !handler) throw new BadRequestException('Chỉ đội hỗ trợ ghi được ghi chú nội bộ.');
    const accepted = this.checkFiles(files ?? []);
    if (internal && accepted.length) throw new BadRequestException('Ghi chú nội bộ chỉ gửi chữ, không kèm tệp.');
    const text = messageBody(input.noiDung, accepted.length);
    if (!text) throw new BadRequestException('Hãy nhập nội dung hoặc đính kèm tệp.');
    const fromHandler = handler && row.reporterId !== me.userId;
    if (row.status === 'DA_DONG' && !fromHandler) throw new ConflictException('Phiếu đã đóng. Nếu vẫn còn vướng, hãy gửi góp ý mới.');
    const now = new Date();
    const stored = await this.storeFiles(accepted);
    const msg = await this.prisma.$transaction(async (tx) => {
      const created = await tx.feedbackMessage.create({ data: { feedbackId: row.id, authorId: me.userId, fromHandler, internal, body: text } });
      await this.recordFiles(tx, stored, FEEDBACK_MESSAGE_FILE_TYPE, created.id, me.userId);
      if (!internal) {
        await tx.feedback.update({
          where: { id: row.id },
          data: fromHandler
            ? {
                lastMessageAt: now,
                unreadForReporter: true,
                firstResponseAt: row.firstResponseAt ?? now,
                handlerId: row.handlerId ?? me.userId,
                status: row.status === 'MOI' ? 'DA_TIEP_NHAN' : undefined,
              }
            : { lastMessageAt: now, unreadForHandler: true },
        });
      }
      return created;
    });
    return { id: msg.id, noiBo: msg.internal, soTep: stored.length };
  }

  /** Đội hỗ trợ đổi trạng thái, mức ưu tiên (tính lại hạn), ghi bản phần mềm có bản sửa. */
  @Patch(':id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'GOP_Y_XU_LY', null);
    const { row } = await this.load(me, id);
    const input = parseInput(UpdateInput, body ?? {});
    const data: Record<string, unknown> = {};
    if (input.trangThai && input.trangThai !== row.status) {
      if (!handlerMayMove(row.status as FeedbackStatus, input.trangThai)) {
        throw new ConflictException(row.status === 'DA_DONG' ? 'Phiếu đã đóng chỉ mở lại được.' : 'Không đặt lại phiếu về trạng thái Mới.');
      }
      data.status = input.trangThai;
      data.unreadForReporter = true;
      data.handlerId = row.handlerId ?? me.userId;
      if (!row.firstResponseAt) data.firstResponseAt = new Date();
      data.closedAt = input.trangThai === 'DA_DONG' ? new Date() : null;
      if (input.trangThai === 'MO_LAI') data.reopenCount = row.reopenCount + 1;
    }
    if (input.mucUuTien && input.mucUuTien !== row.priority) {
      const sla = computeSla(input.mucUuTien as Priority, row.createdAt);
      data.priority = input.mucUuTien;
      data.priorityManual = true;
      data.responseDueAt = new Date(sla.responseDueAt);
      data.fixDueAt = sla.fixDueAt ? new Date(sla.fixDueAt) : null;
    }
    if (input.phienBanSua !== undefined) data.fixVersion = input.phienBanSua || null;
    if (Object.keys(data).length === 0) return this.summary(row, true);
    const updated = await this.prisma.feedback.update({ where: { id: row.id }, data });
    return this.summary(updated, true);
  }

  /** Người gửi xác nhận sau khi đội hỗ trợ báo đã sửa: ổn thì đóng (chấm sao), chưa ổn thì mở lại kèm lý do. */
  @Post(':id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const { row } = await this.load(me, id);
    if (row.reporterId !== me.userId) throw new NotFoundException(NOT_FOUND);
    if (row.status !== 'CHO_XAC_NHAN') throw new ConflictException('Phiếu chưa ở bước chờ bạn xác nhận.');
    const input = parseInput(ConfirmInput, body ?? {});
    if (!input.daOn && !input.lyDo?.trim()) throw new BadRequestException('Hãy ghi vì sao chưa ổn để đội hỗ trợ xử lý tiếp.');
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      if (!input.daOn) {
        await tx.feedbackMessage.create({ data: { feedbackId: row.id, authorId: me.userId, fromHandler: false, body: `Chưa ổn: ${input.lyDo!.trim()}` } });
      }
      return tx.feedback.update({
        where: { id: row.id },
        data: input.daOn
          ? { status: 'DA_DONG', closedAt: now, satisfaction: input.haiLong ?? null, unreadForHandler: true, lastMessageAt: now }
          : { status: 'MO_LAI', reopenCount: row.reopenCount + 1, reopenReason: input.lyDo!.trim(), unreadForHandler: true, lastMessageAt: now },
      });
    });
    return this.summary(updated, false);
  }

  /** Tải tệp của phiếu: chỉ người gửi hoặc đội hỗ trợ. Tệp của ghi chú nội bộ không có (ghi chú nội bộ không kèm tệp). */
  @Get(':id/tep/:fileId')
  async file(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('fileId') fileId: string) {
    const { row, handler } = await this.load(me, id);
    if (!zUuid.safeParse(fileId).success) throw new NotFoundException('Không tìm thấy tệp.');
    const file = await this.prisma.attachment.findUnique({ where: { id: fileId } });
    let belongs = false;
    if (file?.entityType === FEEDBACK_FILE_TYPE) belongs = file.entityId === row.id;
    else if (file?.entityType === FEEDBACK_MESSAGE_FILE_TYPE) {
      const msg = await this.prisma.feedbackMessage.findUnique({ where: { id: file.entityId }, select: { feedbackId: true, internal: true } });
      belongs = msg?.feedbackId === row.id && (handler || !msg.internal);
    }
    if (!file || !belongs) throw new NotFoundException('Không tìm thấy tệp.');
    const content = await readFile(join(uploadDir(), file.storageKey));
    return new StreamableFile(content, {
      type: file.mimeType,
      disposition: `${file.mimeType.startsWith('image/') || file.mimeType.startsWith('video/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    });
  }

  // -------------------------------------------------------------------------------------------------------------------------

  private async load(me: UserContext, id: string): Promise<{ row: FeedbackRow; handler: boolean }> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException(NOT_FOUND);
    const row = await this.prisma.feedback.findUnique({ where: { id } });
    const handler = canHandleFeedback(me);
    // Người không có quyền xử lý xem phiếu của người khác: báo không thấy, không lộ là phiếu có tồn tại.
    if (!row || (!handler && row.reporterId !== me.userId)) throw new NotFoundException(NOT_FOUND);
    return { row, handler };
  }

  private summary(r: FeedbackRow, handler: boolean) {
    return {
      id: r.id,
      ma: formatFeedbackCode(r.seq),
      loai: r.kind,
      tieuDe: r.title,
      trangThai: r.status,
      mucUuTien: r.priority,
      anhHuong: r.impact,
      coCachKhac: r.hasWorkaround,
      phienBanSua: r.fixVersion,
      soLanMoLai: r.reopenCount,
      haiLong: r.satisfaction,
      chuaDoc: handler ? r.unreadForHandler : r.unreadForReporter,
      hanTraLoi: r.responseDueAt,
      hanSua: r.fixDueAt,
      traLoiDauLuc: r.firstResponseAt,
      tinCuoiLuc: r.lastMessageAt,
      dongLuc: r.closedAt,
      taoLuc: r.createdAt,
    };
  }

  private checkFiles(files: UploadedBlob[]) {
    if (files.length > MAX_FILES_PER_POST) throw new BadRequestException(TOO_MANY_FILES);
    return files.map((f) => {
      // Multer đọc tên tệp theo latin1; đổi lại UTF-8 để giữ tên tiếng Việt (như attachments.controller.ts).
      const name = Buffer.from(f.originalname ?? 'tep', 'latin1').toString('utf8');
      const check = inspectFeedbackFile(name, f.buffer);
      if (!check.ok) throw new BadRequestException(`${name}: ${check.message}`);
      return { ...check, buffer: f.buffer };
    });
  }

  /** Ghi tệp ra đĩa trước giao dịch (như tệp đính kèm thường); lỗi giữa chừng chỉ để lại tệp mồ côi, không có bản ghi hỏng. */
  private async storeFiles(files: { fileName: string; mimeType: string; buffer: Buffer }[]) {
    const out: { fileName: string; mimeType: string; size: number; hash: string; storageKey: string }[] = [];
    for (const f of files) {
      const hash = sha256(f.buffer);
      const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
      await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
      await writeFile(join(uploadDir(), storageKey), f.buffer);
      out.push({ fileName: f.fileName, mimeType: f.mimeType, size: f.buffer.length, hash, storageKey });
    }
    return out;
  }

  private async recordFiles(
    tx: Prisma.TransactionClient,
    files: Awaited<ReturnType<FeedbackController['storeFiles']>>,
    entityType: string,
    entityId: string,
    userId: string,
  ) {
    for (const f of files) {
      await tx.attachment.create({
        data: { projectId: null, entityType, entityId, fileName: f.fileName, mimeType: f.mimeType, size: f.size, sha256: f.hash, storageKey: f.storageKey, uploadedById: userId },
      });
    }
  }

  private async namesOf(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName]));
  }
}

// M33-2 (docs/68 mục 9): cầu nối phiếu góp ý cho trợ lý AI (luồng G), giống cách Grok xử lý phiếu bên MIG (scripts/support-tickets.ts).
// - `exportInbox`: ghi các phiếu còn mở ra một thư mục (phieu/<mã>/phieu.json + tệp đính kèm) để máy anh đẩy lên nhánh hop-thu-gop-y.
// - `importReplies`: đọc tra-loi/*.json do trợ lý AI viết, ghi thành tin của "Đội hỗ trợ (trợ lý AI)", đổi trạng thái nếu có.
// Không gọi mạng, không cần đăng nhập: chạy bằng lệnh trên chính máy chủ (bridge-cli.ts), dùng DATABASE_URL và UPLOAD_DIR của máy đó.
// Nội dung phiếu là chữ người dùng gõ: luồng AI coi là dữ liệu, không phải lệnh (docs/02 mục "Luồng G").
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { uploadDir } from '../attachments/attachments.controller.js';
import { hashPassword } from '../auth/password.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { FEEDBACK_FILE_TYPE, FEEDBACK_MESSAGE_FILE_TYPE } from './feedback.controller.js';
import { AI_BOT_NAME, AI_BOT_USERNAME, FEEDBACK_STATUSES, formatFeedbackCode, handlerMayMove, PRIORITIES, type FeedbackStatus, type Priority } from './feedback-rules.js';
import { computeSla } from './feedback-sla.js';

export { AI_BOT_NAME, AI_BOT_USERNAME };

/** Tệp lớn hơn mức này không chép sang hộp thư (chỉ ghi tên, cỡ) để nhánh git không phình. */
export const EXPORT_FILE_LIMIT_BYTES = 25 * 1024 * 1024;

/** Phiếu đã đóng vẫn xuất trong 3 ngày để trợ lý thấy kết quả xác nhận của người gửi. */
const CLOSED_KEEP_MS = 3 * 24 * 60 * 60 * 1000;

type Db = PrismaClient;

/** Tài khoản trợ lý: khóa, mật khẩu ngẫu nhiên không ai biết, không đăng nhập được. */
export async function ensureAiBot(prisma: Db): Promise<string> {
  const found = await prisma.user.findUnique({ where: { username: AI_BOT_USERNAME }, select: { id: true } });
  if (found) return found.id;
  const created = await prisma.user.create({
    data: { username: AI_BOT_USERNAME, fullName: AI_BOT_NAME, passwordHash: await hashPassword(randomBytes(32).toString('hex')), active: false },
    select: { id: true },
  });
  return created.id;
}

function safeName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 120) || 'tep';
}

/** Phiếu cần trợ lý trả lời: còn mở và hoạt động cuối của người gửi (tạo phiếu, nhắn, mở lại) mới hơn tin cuối của đội hỗ trợ. */
export function needsReply(input: { status: string; createdAt: Date; reporterTimes: Date[]; handlerTimes: Date[] }): boolean {
  if (input.status === 'DA_DONG' || input.status === 'CHO_XAC_NHAN') return false;
  const lastReporter = Math.max(input.createdAt.getTime(), ...input.reporterTimes.map((d) => d.getTime()));
  const lastHandler = input.handlerTimes.length ? Math.max(...input.handlerTimes.map((d) => d.getTime())) : 0;
  return lastReporter > lastHandler;
}

export interface ExportSummary {
  soPhieu: number;
  canTraLoi: string[];
}

/** Ghi lại toàn bộ thư mục phieu/ (xóa phiếu không còn xuất). Trả số phiếu và danh sách mã cần trả lời. */
export async function exportInbox(prisma: Db, dir: string, now = new Date()): Promise<ExportSummary> {
  const rows = await prisma.feedback.findMany({
    where: { OR: [{ status: { not: 'DA_DONG' } }, { closedAt: { gte: new Date(now.getTime() - CLOSED_KEEP_MS) } }] },
    orderBy: { seq: 'asc' },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  const userIds = [...new Set(rows.flatMap((r) => [r.reporterId, ...r.messages.map((m) => m.authorId)]))];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true, username: true, roles: { select: { role: true, projectId: true } } } });
  const userOf = new Map(users.map((u) => [u.id, u]));
  const root = join(dir, 'phieu');
  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  const due: string[] = [];
  for (const r of rows) {
    const code = formatFeedbackCode(r.seq);
    const folder = join(root, code);
    await mkdir(join(folder, 'tep'), { recursive: true });
    const files = await prisma.attachment.findMany({
      where: { OR: [{ entityType: FEEDBACK_FILE_TYPE, entityId: r.id }, { entityType: FEEDBACK_MESSAGE_FILE_TYPE, entityId: { in: r.messages.map((m) => m.id) } }] },
      orderBy: { createdAt: 'asc' },
    });
    const fileView = async (f: (typeof files)[number]) => {
      const local = `${f.id.slice(0, 8)}-${safeName(f.fileName)}`;
      let copied = false;
      if (f.size <= EXPORT_FILE_LIMIT_BYTES) {
        try {
          await copyFile(join(uploadDir(), f.storageKey), join(folder, 'tep', local));
          copied = true;
        } catch {
          copied = false;
        }
      }
      return { ten: f.fileName, loai: f.mimeType, kichThuoc: f.size, tep: copied ? `tep/${local}` : null, ghiChu: copied ? undefined : 'Không chép (quá cỡ hoặc mất tệp trên máy chủ).' };
    };
    const reporter = userOf.get(r.reporterId);
    const fromReporter = r.messages.filter((m) => !m.fromHandler);
    const fromHandler = r.messages.filter((m) => m.fromHandler);
    const canTraLoi = needsReply({ status: r.status, createdAt: r.createdAt, reporterTimes: fromReporter.map((m) => m.createdAt), handlerTimes: fromHandler.map((m) => m.createdAt) });
    if (canTraLoi) due.push(code);
    const ticket = {
      ma: code,
      canTraLoi,
      loai: r.kind,
      tieuDe: r.title,
      noiDung: r.body,
      trangThai: r.status,
      mucUuTien: r.priority,
      anhHuong: r.impact,
      coCachKhac: r.hasWorkaround,
      phienBanSua: r.fixVersion,
      soLanMoLai: r.reopenCount,
      lyDoMoLai: r.reopenReason,
      haiLong: r.satisfaction,
      nguoiGui: { hoTen: reporter?.fullName ?? '', vaiTro: [...new Set((reporter?.roles ?? []).map((x) => x.role))] },
      nguCanh: { trang: r.route, duongDan: r.url, trinhDuyet: r.userAgent, manHinh: r.screenSize, phienBan: r.appVersion },
      taoLuc: r.createdAt.toISOString(),
      hanTraLoi: r.responseDueAt?.toISOString() ?? null,
      hanSua: r.fixDueAt?.toISOString() ?? null,
      tep: await Promise.all(files.filter((f) => f.entityType === FEEDBACK_FILE_TYPE).map(fileView)),
      tin: await Promise.all(
        r.messages.map(async (m) => ({
          luc: m.createdAt.toISOString(),
          tu: m.fromHandler ? (userOf.get(m.authorId)?.username === AI_BOT_USERNAME ? 'TRO_LY_AI' : 'DOI_HO_TRO') : 'NGUOI_GUI',
          nguoiViet: userOf.get(m.authorId)?.fullName ?? '',
          noiBo: m.internal,
          noiDung: m.body,
          tep: await Promise.all(files.filter((f) => f.entityType === FEEDBACK_MESSAGE_FILE_TYPE && f.entityId === m.id).map(fileView)),
        })),
      ),
    };
    await writeFile(join(folder, 'phieu.json'), `${JSON.stringify(ticket, null, 2)}\n`, 'utf8');
  }
  await writeFile(
    join(dir, 'tong-hop.json'),
    `${JSON.stringify({ xuatLuc: now.toISOString(), soPhieu: rows.length, canTraLoi: due, phieu: rows.map((r) => ({ ma: formatFeedbackCode(r.seq), trangThai: r.status, loai: r.kind, tieuDe: r.title })) }, null, 2)}\n`,
    'utf8',
  );
  return { soPhieu: rows.length, canTraLoi: due };
}

export const ReplyFile = z.object({
  ma: z.string().regex(/^GY-\d{4,}$/, 'Mã phiếu dạng GY-0001.'),
  /** Mã duy nhất của lần trả lời (trợ lý tự đặt, ví dụ "GY-0001-20261207-1030"). Nhập lại cùng mã thì bỏ qua. */
  maTraLoi: z.string().trim().min(6).max(120),
  noiDung: z.string().trim().max(10_000).optional(),
  noiBo: z.boolean().optional(),
  trangThai: z.enum(FEEDBACK_STATUSES).optional(),
  mucUuTien: z.enum(PRIORITIES).optional(),
  phienBanSua: z.string().trim().max(80).nullable().optional(),
});
export type ReplyFile = z.infer<typeof ReplyFile>;

export interface ImportResult {
  tep: string;
  ma?: string;
  ketQua: 'DA_GHI' | 'DA_CO' | 'LOI';
  loi?: string;
}

/** Ghi một lần trả lời. Ném lỗi tiếng Việt khi không ghi được (phiếu không có, chuyển trạng thái sai, thiếu nội dung). */
export async function applyReply(prisma: Db, botId: string, reply: ReplyFile, now = new Date()): Promise<'DA_GHI' | 'DA_CO'> {
  if (await prisma.feedbackMessage.findUnique({ where: { externalRef: reply.maTraLoi }, select: { id: true } })) return 'DA_CO';
  const seq = Number(reply.ma.slice(3));
  const row = await prisma.feedback.findUnique({ where: { seq } });
  if (!row) throw new Error(`Không có phiếu ${reply.ma}.`);
  const text = reply.noiDung?.trim() ?? '';
  if (!text && !reply.trangThai && !reply.mucUuTien && reply.phienBanSua === undefined) throw new Error('Tệp trả lời không có nội dung hay thay đổi nào.');
  const data: Record<string, unknown> = {};
  if (reply.trangThai && reply.trangThai !== row.status) {
    if (!handlerMayMove(row.status as FeedbackStatus, reply.trangThai)) throw new Error(`Không chuyển ${reply.ma} từ ${row.status} sang ${reply.trangThai}.`);
    data.status = reply.trangThai;
    data.closedAt = reply.trangThai === 'DA_DONG' ? now : null;
    if (reply.trangThai === 'MO_LAI') data.reopenCount = row.reopenCount + 1;
    data.unreadForReporter = true;
  }
  if (reply.mucUuTien && reply.mucUuTien !== row.priority) {
    const sla = computeSla(reply.mucUuTien as Priority, row.createdAt);
    Object.assign(data, { priority: reply.mucUuTien, priorityManual: true, responseDueAt: new Date(sla.responseDueAt), fixDueAt: sla.fixDueAt ? new Date(sla.fixDueAt) : null });
  }
  if (reply.phienBanSua !== undefined) data.fixVersion = reply.phienBanSua || null;
  const internal = reply.noiBo === true;
  if (text && !internal) {
    Object.assign(data, { lastMessageAt: now, unreadForReporter: true, firstResponseAt: row.firstResponseAt ?? now, handlerId: row.handlerId ?? botId });
    if (row.status === 'MOI' && !data.status) data.status = 'DA_TIEP_NHAN';
  }
  if (data.status && !row.firstResponseAt) data.firstResponseAt = now;
  await prisma.$transaction(async (tx) => {
    // Tin (kể cả ghi chú nội bộ) giữ mã trả lời để nhập lại không trùng. Chỉ đổi trạng thái thì ghi một ghi chú nội bộ ngắn làm dấu.
    await tx.feedbackMessage.create({
      data: {
        feedbackId: row.id,
        authorId: botId,
        fromHandler: true,
        internal: internal || !text,
        body: text || `Trợ lý AI cập nhật: ${[data.status ? `trạng thái ${String(data.status)}` : null, data.priority ? `mức ${String(data.priority)}` : null, reply.phienBanSua !== undefined ? `bản sửa ${reply.phienBanSua ?? 'trống'}` : null].filter(Boolean).join(', ')}.`,
        externalRef: reply.maTraLoi,
      },
    });
    if (Object.keys(data).length) await tx.feedback.update({ where: { id: row.id }, data });
  });
  return 'DA_GHI';
}

/** Đọc mọi tệp tra-loi/*.json; tệp đã ghi hoặc đã có thì xóa, tệp lỗi giữ lại và ghi lý do vào ket-qua-nhap.json. */
export async function importReplies(prisma: Db, dir: string, now = new Date()): Promise<ImportResult[]> {
  const inbox = join(dir, 'tra-loi');
  let names: string[] = [];
  try {
    names = (await readdir(inbox)).filter((n) => n.endsWith('.json')).sort();
  } catch {
    names = [];
  }
  const results: ImportResult[] = [];
  if (names.length === 0) return results;
  const botId = await ensureAiBot(prisma);
  for (const name of names) {
    const path = join(inbox, name);
    try {
      if ((await stat(path)).size > 200_000) throw new Error('Tệp trả lời quá lớn.');
      const reply = ReplyFile.parse(JSON.parse(await readFile(path, 'utf8')));
      const outcome = await applyReply(prisma, botId, reply, now);
      results.push({ tep: name, ma: reply.ma, ketQua: outcome });
      await rm(path, { force: true });
    } catch (err) {
      const message = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : err instanceof Error ? err.message : String(err);
      results.push({ tep: name, ketQua: 'LOI', loi: message });
    }
  }
  await writeFile(join(dir, 'ket-qua-nhap.json'), `${JSON.stringify({ luc: now.toISOString(), ketQua: results }, null, 2)}\n`, 'utf8');
  return results;
}

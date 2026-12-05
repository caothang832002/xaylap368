// M29-11 (docs/62 mục 4.9; kiểm thử 7 số 14; PL-75 — CHUA-DOI-CHIEU): bật, dừng ghi âm – ghi hình cuộc gọi.
// - Chỉ khi cấu hình công ty cho phép (lienLac.choPhepGhi, mặc định tắt) VÀ người bật có LIEN_LAC_GHI_AM.
// - Không ghi lén: máy chủ ghi tin hệ thống "<Tên> đã bắt đầu ghi …" và sự kiện GHI_AM_BAT_DAU cho mọi người trong cuộc,
//   giao dịch xong rồi MỚI gửi lệnh ghi cho nhà cung cấp. Máy khách không có nút ghi cục bộ.
// - Người vào sau thấy cờ dangGhi trong phản hồi vào phòng (presentCall).
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { writeAudit } from '../common/audit.js';
import type { CallRecordingKind } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { documentVisibility, loadDocAccess } from '../doc-store/access.js';
import { currentConversation, getCall, loadSession, lockSession } from './call.service.js';
import { closeActiveRecording, finalizeRecordings, providerFor, recordingStartText } from './call-recording-store.js';
import { lienLacConfig } from './chat-config.js';
import { postSystem } from './chat-groups.js';
import { ghiSuKienCuocGoi, phatSuKienLienLac } from './chat-realtime.js';

export const RECORDING_DISABLED = 'Công ty chưa cho phép ghi âm, ghi hình cuộc gọi.';
export const NO_RECORDING_RIGHT = 'Bạn không có quyền ghi âm, ghi hình cuộc gọi.';
const NOT_LIVE = 'Chỉ ghi được khi cuộc gọi đang diễn ra.';
const NOT_IN_ROOM = 'Bạn phải đang ở trong cuộc gọi.';
const ALREADY = 'Cuộc gọi đang được ghi.';
const NOT_RECORDING = 'Cuộc gọi không đang được ghi.';
const PROVIDER_FAILED = 'Máy chủ gọi không nhận lệnh ghi. Đã báo mọi người là đã dừng ghi.';

function assertRecordingRight(me: UserContext): void {
  if (me.external || !canAnywhere(me, 'LIEN_LAC_GHI_AM')) throw new ForbiddenException(NO_RECORDING_RIGHT);
}

export async function startRecording(prisma: PrismaService, me: UserContext, sessionId: string, kind: CallRecordingKind) {
  const config = await lienLacConfig(prisma);
  if (!config.choPhepGhi) throw new ForbiddenException(RECORDING_DISABLED);
  assertRecordingRight(me);
  const now = new Date();
  const started = await prisma.$transaction(async (tx) => {
    await lockSession(tx, sessionId);
    const session = await loadSession(tx, sessionId);
    await currentConversation(tx, me, session.conversationId);
    if (session.status !== 'DANG_DIEN_RA') throw new BadRequestException(NOT_LIVE);
    if (!session.participants.some((row) => row.userId === me.userId && row.joinedAt && !row.leftAt)) throw new ForbiddenException(NOT_IN_ROOM);
    if (await tx.callRecording.count({ where: { sessionId, status: 'DANG_GHI' } })) throw new BadRequestException(ALREADY);
    const recording = await tx.callRecording.create({ data: { sessionId, kind, status: 'DANG_GHI', startedById: me.userId, startedAt: now } });
    const user = await tx.user.findUnique({ where: { id: me.userId }, select: { fullName: true } });
    // Báo mọi người TRƯỚC khi lệnh ghi tới nhà cung cấp (lệnh gửi sau khi giao dịch này xong).
    await postSystem(tx, session.conversationId, me.userId, recordingStartText(user?.fullName ?? 'Người dùng', kind), now);
    await ghiSuKienCuocGoi(tx, { kind: 'GHI_AM_BAT_DAU', conversationId: session.conversationId, userId: me.userId, phienId: sessionId, bat: true, at: now });
    await writeAudit(tx, { entityType: 'CallRecording', entityId: recording.id, action: 'BAT_GHI', projectId: null, userId: me.userId, after: { phienId: sessionId, loai: kind } });
    return { id: recording.id, room: session.providerRoom, provider: session.providerCode, conversationId: session.conversationId };
  });
  phatSuKienLienLac(prisma);
  try {
    const result = await providerFor(started.provider, config.diaChiMayChu).startRecording(started.room, kind);
    await prisma.callRecording.update({ where: { id: started.id }, data: { providerRecordingId: result.ma } });
  } catch {
    const at = new Date();
    await prisma.$transaction(async (tx) => {
      await lockSession(tx, sessionId);
      const closed = await tx.callRecording.updateMany({
        where: { id: started.id, status: 'DANG_GHI' },
        data: { status: 'LOI', stoppedAt: at, stoppedById: me.userId, errorNote: 'Máy chủ gọi không nhận lệnh ghi.' },
      });
      if (closed.count !== 1) return;
      await postSystem(tx, started.conversationId, me.userId, 'Không ghi được cuộc gọi — đã dừng ghi', at);
      await ghiSuKienCuocGoi(tx, { kind: 'GHI_AM_DUNG', conversationId: started.conversationId, userId: me.userId, phienId: sessionId, bat: false, at });
    });
    phatSuKienLienLac(prisma);
    throw new BadRequestException(PROVIDER_FAILED);
  }
  return getCall(prisma, me, sessionId);
}

/** Dừng ghi. Ai có quyền ghi và đang ở trong cuộc đều dừng được (cấu hình đã tắt sau đó vẫn dừng được). */
export async function stopRecording(prisma: PrismaService, me: UserContext, sessionId: string) {
  assertRecordingRight(me);
  await prisma.$transaction(async (tx) => {
    await lockSession(tx, sessionId);
    const session = await loadSession(tx, sessionId);
    await currentConversation(tx, me, session.conversationId);
    if (!session.participants.some((row) => row.userId === me.userId && row.joinedAt && !row.leftAt)) throw new ForbiddenException(NOT_IN_ROOM);
    const closed = await closeActiveRecording(tx, sessionId, new Date(), me.userId);
    if (!closed) throw new BadRequestException(NOT_RECORDING);
  });
  phatSuKienLienLac(prisma);
  await finalizeRecordings(prisma, sessionId);
  return getCall(prisma, me, sessionId);
}

/**
 * Các lần ghi của một cuộc gọi, cho thành viên cuộc trò chuyện. Tệp chỉ mở qua kho hồ sơ: `xemDuoc` theo quyền kho
 * (độ mật HAN_CHE — người có mặt được chỉ định, người khác theo quyền kho).
 */
export async function listRecordings(prisma: PrismaService, me: UserContext, sessionId: string) {
  const session = await loadSession(prisma, sessionId);
  await currentConversation(prisma, me, session.conversationId);
  const rows = await prisma.callRecording.findMany({ where: { sessionId }, orderBy: { startedAt: 'asc' } });
  const names = new Map(
    (await prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((row) => [row.startedById, row.stoppedById ?? row.startedById]))] } }, select: { id: true, fullName: true } }))
      .map((row) => [row.id, row.fullName]),
  );
  const access = me.external ? null : await loadDocAccess(prisma, me);
  const out = [];
  for (const row of rows) {
    const seen = row.documentId && access ? await documentVisibility(prisma, me, row.documentId, access) : { visible: false, download: false };
    out.push({
      id: row.id,
      loai: row.kind,
      trangThai: row.status,
      batLuc: row.startedAt,
      dungLuc: row.stoppedAt,
      nguoiBat: names.get(row.startedById) ?? null,
      nguoiDung: row.stoppedById ? (names.get(row.stoppedById) ?? null) : null,
      thoiLuongGiay: row.durationSeconds,
      soNguoiCoMat: row.presentUserIds.length,
      taiLieuId: seen.visible ? row.documentId : null,
      xemDuoc: seen.visible,
      taiDuoc: seen.download,
      loi: row.errorNote,
    });
  }
  return out;
}

// M29-11 (docs/62 mục 3.4, 4.9; PL-75 — CHUA-DOI-CHIEU): dừng ghi và lưu bản ghi vào kho hồ sơ M28.
// - Dừng ghi (bấm Dừng hoặc cuộc gọi kết thúc): tin hệ thống "đã dừng ghi", sự kiện GHI_AM_DUNG, chốt danh sách người có mặt.
// - Lưu tệp: tài liệu kho phạm vi dự án (cuộc trò chuyện có dự án) hoặc công ty, thư mục "Ghi âm, ghi hình cuộc họp"
//   (tự thêm khi chưa có), độ mật HAN_CHE, chỉ định người có mặt được xem và tải. Thời hạn lưu: nhóm thời hạn trống (giữ).
// Module này không nhập call.service.ts (call.service gọi vào đây khi kết thúc cuộc gọi).
import { writeAudit } from '../common/audit.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { CallProviderCode, CallRecordingKind } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { storeUpload } from '../dossiers/store-file.js';
import type { CallProvider, RecordingOutput } from './call-provider.js';
import { lienLacConfig } from './chat-config.js';
import { formatServerTimeVn } from './chat-evidence-snapshot.js';
import { postSystem } from './chat-groups.js';
import { ghiSuKienCuocGoi, phatSuKienLienLac } from './chat-realtime.js';
import { FakeCallProvider } from './fake-call-provider.js';
import { LiveKitCallProvider } from './livekit-call-provider.js';

/** Mã thư mục trong cây kho (không trùng mã số của cây mẫu). Tên thư mục sửa được ở màn hình kho. */
export const RECORDING_FOLDER_CODE = 'GHI_AM_CUOC_HOP';
export const RECORDING_FOLDER_NAME = 'Ghi âm, ghi hình cuộc họp';
export const RECORDING_GRANT_REASON = 'Có mặt trong cuộc gọi lúc ghi (M29-11)';
export const RECORDING_LABEL = 'GHI_AM_CUOC_GOI';

const KIND_TEXT: Record<CallRecordingKind, string> = { AM_THANH: 'ghi âm', HINH_VA_TIENG: 'ghi hình' };

export function recordingStartText(name: string, kind: CallRecordingKind): string {
  return `${name} đã bắt đầu ${KIND_TEXT[kind]} cuộc gọi`;
}

export function recordingStopText(name: string, kind: CallRecordingKind): string {
  return `${name} đã dừng ${KIND_TEXT[kind]} cuộc gọi`;
}

export function providerFor(code: CallProviderCode, host: string | null): CallProvider {
  if (code === 'GIA_LAP') return new FakeCallProvider();
  return new LiveKitCallProvider(host);
}

/** Người có mặt ít nhất một lúc trong khoảng ghi [from, to]. Một người vào ra nhiều lần chỉ tính một. */
export function presentDuring(
  visits: readonly { userId: string; joinedAt: Date | null; leftAt: Date | null }[],
  from: Date,
  to: Date,
): string[] {
  const out: string[] = [];
  for (const visit of visits) {
    if (!visit.joinedAt || visit.joinedAt.getTime() > to.getTime()) continue;
    if (visit.leftAt && visit.leftAt.getTime() < from.getTime()) continue;
    if (!out.includes(visit.userId)) out.push(visit.userId);
  }
  return out;
}

async function nameOf(db: Prisma.TransactionClient, userId: string): Promise<string> {
  const row = await db.user.findUnique({ where: { id: userId }, select: { fullName: true } });
  return row?.fullName ?? 'Người dùng';
}

/**
 * Dừng lần ghi đang chạy của cuộc gọi (trong giao dịch của người gọi). Trả về mã lần ghi, hoặc null khi không có lần ghi nào.
 * Tệp chưa lưu ở đây: nhà cung cấp nhận lệnh dừng sau khi giao dịch xong (finalizeRecordings).
 */
export async function closeActiveRecording(tx: Prisma.TransactionClient, sessionId: string, at: Date, actorId: string): Promise<string | null> {
  const recording = await tx.callRecording.findFirst({ where: { sessionId, status: 'DANG_GHI' } });
  if (!recording) return null;
  const session = await tx.callSession.findUnique({ where: { id: sessionId }, include: { participants: true } });
  if (!session) return null;
  const present = presentDuring(session.participants, recording.startedAt, at);
  const durationSeconds = Math.max(0, Math.round((at.getTime() - recording.startedAt.getTime()) / 1000));
  await tx.callRecording.update({
    where: { id: recording.id },
    data: { status: 'DANG_XU_LY', stoppedAt: at, stoppedById: actorId, presentUserIds: present, durationSeconds },
  });
  await postSystem(tx, session.conversationId, actorId, recordingStopText(await nameOf(tx, actorId), recording.kind), at);
  await ghiSuKienCuocGoi(tx, { kind: 'GHI_AM_DUNG', conversationId: session.conversationId, userId: actorId, phienId: sessionId, bat: false, at });
  await writeAudit(tx, {
    entityType: 'CallRecording', entityId: recording.id, action: 'DUNG_GHI', projectId: null, userId: actorId,
    after: { phienId: sessionId, soNguoiCoMat: present.length, thoiLuongGiay: durationSeconds },
  });
  return recording.id;
}

/** Thư mục ghi âm của dự án hoặc của công ty. Chưa có thì thêm (độ mật mặc định HAN_CHE). */
export async function ensureRecordingFolder(tx: Prisma.TransactionClient, projectId: string | null, userId: string | null): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`thu-muc-ghi-am:${projectId ?? 'cong-ty'}`}))`;
  const where: Prisma.ProjectFolderWhereInput = projectId
    ? { scope: 'DU_AN', projectId, templateCode: RECORDING_FOLDER_CODE }
    : { scope: 'CONG_TY', templateCode: RECORDING_FOLDER_CODE };
  const found = await tx.projectFolder.findFirst({ where, select: { id: true } });
  if (found) return found.id;
  const created = await tx.projectFolder.create({
    data: {
      scope: projectId ? 'DU_AN' : 'CONG_TY',
      projectId,
      orgUnitId: null,
      templateCode: RECORDING_FOLDER_CODE,
      name: RECORDING_FOLDER_NAME,
      parentId: null,
      sortOrder: 900,
      kind: 'THUONG',
      externalRoles: [],
      requiredPermission: null,
      externalUpload: false,
      defaultConfidentiality: 'HAN_CHE',
      createdById: userId,
    },
  });
  return created.id;
}

async function markFailed(prisma: PrismaService, recordingId: string, note: string): Promise<void> {
  await prisma.callRecording.updateMany({ where: { id: recordingId, status: 'DANG_XU_LY' }, data: { status: 'LOI', errorNote: note.slice(0, 300) } });
}

/** Lưu tệp ghi thành tài liệu kho, chỉ định người có mặt. Gọi một lần cho mỗi lần ghi. */
export async function saveRecordingFile(prisma: PrismaService, recordingId: string, output: RecordingOutput): Promise<string | null> {
  const recording = await prisma.callRecording.findUnique({ where: { id: recordingId }, include: { session: true } });
  if (!recording || recording.status !== 'DANG_XU_LY' || recording.documentId) return null;
  const conversation = await prisma.chatConversation.findUnique({ where: { id: recording.session.conversationId }, select: { projectId: true } });
  const projectId = conversation?.projectId ?? null;
  const stored = await storeUpload({ buffer: output.tep, originalname: output.tenTep, mimetype: output.loaiTep, size: output.tep.length });
  const internal = recording.presentUserIds.length
    ? await prisma.user.findMany({ where: { id: { in: recording.presentUserIds }, external: false }, select: { id: true } })
    : [];
  const label = recording.kind === 'HINH_VA_TIENG' ? 'Ghi hình' : 'Ghi âm';
  const documentId = await prisma.$transaction(async (tx) => {
    const fresh = await tx.callRecording.findUnique({ where: { id: recording.id }, select: { status: true, documentId: true } });
    if (!fresh || fresh.status !== 'DANG_XU_LY' || fresh.documentId) return null;
    const folderId = await ensureRecordingFolder(tx, projectId, recording.startedById);
    const document = await tx.projectDocument.create({
      data: {
        scope: projectId ? 'DU_AN' : 'CONG_TY',
        projectId,
        orgUnitId: null,
        folderId,
        name: `${label} cuộc gọi ${formatServerTimeVn(recording.startedAt)}`,
        description: `${label} cuộc gọi nội bộ, ${recording.presentUserIds.length} người có mặt lúc ghi. Mọi người được báo trước khi ghi (PL-75, CHUA-DOI-CHIEU).`,
        labels: [RECORDING_LABEL],
        confidentiality: 'HAN_CHE',
        createdById: recording.startedById,
        // Thời hạn lưu: nhóm trống = giữ (docs/62 mục 4.9; PL-76 CHUA-DOI-CHIEU).
        retentionGroup: null,
        textStatus: 'KHONG_AP_DUNG',
      },
    });
    const version = await tx.projectDocumentVersion.create({
      data: { projectId, documentId: document.id, versionNumber: 1, changeNote: 'Bản ghi do máy chủ gọi tạo', uploadedById: recording.startedById },
    });
    await tx.attachment.create({
      data: {
        projectId, entityType: 'ProjectDocumentVersion', entityId: version.id, fileName: stored.fileName,
        mimeType: stored.mimeType, size: stored.size, sha256: stored.hash, storageKey: stored.storageKey, uploadedById: recording.startedById,
      },
    });
    for (const person of internal) {
      await tx.documentAccessGrant.create({
        data: { documentId: document.id, userId: person.id, level: 'XEM_TAI', reason: RECORDING_GRANT_REASON, grantedById: null },
      });
    }
    await tx.callRecording.update({ where: { id: recording.id }, data: { status: 'DA_LUU', documentId: document.id, sha256: stored.hash } });
    await writeAudit(tx, {
      entityType: 'ProjectDocument', entityId: document.id, action: 'LUU_BAN_GHI_CUOC_GOI', projectId, userId: recording.startedById,
      after: { banGhiId: recording.id, sha256: stored.hash, doMat: 'HAN_CHE', soNguoiDuocChiDinh: internal.length },
    });
    return document.id;
  });
  return documentId;
}

/**
 * Gửi lệnh dừng cho nhà cung cấp và lưu tệp của các lần ghi đã dừng mà chưa lưu.
 * Nhà cung cấp trả tệp sau (Egress) thì lần ghi ở DANG_XU_LY. Lỗi nhà cung cấp → LOI, không chặn việc kết thúc cuộc gọi.
 */
export async function finalizeRecordings(prisma: PrismaService, sessionId: string): Promise<void> {
  const pending = await prisma.callRecording.findMany({
    where: { sessionId, status: 'DANG_XU_LY', documentId: null },
    include: { session: { select: { providerCode: true } } },
  });
  if (!pending.length) return;
  const config = await lienLacConfig(prisma);
  for (const recording of pending) {
    if (!recording.providerRecordingId) {
      await markFailed(prisma, recording.id, 'Nhà cung cấp chưa nhận lệnh ghi.');
      continue;
    }
    let output: RecordingOutput | null;
    try {
      output = await providerFor(recording.session.providerCode, config.diaChiMayChu).stopRecording(recording.providerRecordingId, recording.kind);
    } catch {
      await markFailed(prisma, recording.id, 'Nhà cung cấp gọi không nhận lệnh dừng ghi.');
      continue;
    }
    if (!output) continue;
    try {
      await saveRecordingFile(prisma, recording.id, output);
    } catch {
      await markFailed(prisma, recording.id, 'Không lưu được tệp ghi vào kho hồ sơ.');
    }
  }
  phatSuKienLienLac(prisma);
}

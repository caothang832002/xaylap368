// CAM-3 (docs/75): ghi trạng thái phụ "cần kiểm tra" khi nhận sự kiện che, lệch, mờ; xóa khi quản trị bấm Đã chỉnh.
// Vết: nhật ký tín hiệu camera (CameraSignalLog) toStatus CAN_KIEM_TRA (có nhắc) / DA_CHINH; người bấm Đã chỉnh ghi ở nhật ký thay đổi (writeAudit).
import type { CameraEventKind } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { isTamperKind, planNeedsCheck, TAMPER_KIND_LABELS } from './camera-tamper.js';

export const NEEDS_CHECK_STATUS = 'CAN_KIEM_TRA';
export const CHECKED_STATUS = 'DA_CHINH';

type Db = Pick<PrismaService, 'camera' | 'cameraSignalLog'>;

export async function applyTamperEvents(prisma: Db, events: Array<{ id: string; cameraId: string; kind: CameraEventKind; startedAt: Date }>): Promise<number> {
  const tamper = events.filter((e) => isTamperKind(e.kind));
  if (tamper.length === 0) return 0;
  const ids = [...new Set(tamper.map((e) => e.cameraId))];
  const cams = await prisma.camera.findMany({ where: { id: { in: ids } }, select: { id: true, needsCheckKind: true, needsCheckSince: true } });
  const cleared = await prisma.cameraSignalLog.findMany({ where: { subjectType: 'CAMERA', subjectId: { in: ids }, toStatus: CHECKED_STATUS }, orderBy: { at: 'desc' }, select: { subjectId: true, at: true } });
  const clearedAt = new Map<string, Date>();
  for (const l of cleared) if (!clearedAt.has(l.subjectId)) clearedAt.set(l.subjectId, l.at);
  const plan = planNeedsCheck(tamper, new Map(cams.map((c) => [c.id, { ...c, clearedAt: clearedAt.get(c.id) ?? null }])));
  for (const p of plan) {
    await prisma.camera.update({ where: { id: p.cameraId }, data: { needsCheckKind: p.kind, needsCheckSince: p.since, needsCheckEventId: p.eventId } });
    if (p.moi) {
      await prisma.cameraSignalLog.create({ data: { subjectType: 'CAMERA', subjectId: p.cameraId, fromStatus: 'BINH_THUONG', toStatus: NEEDS_CHECK_STATUS, reminder: true, note: TAMPER_KIND_LABELS[p.kind], at: p.since } });
    }
  }
  return plan.length;
}

// M24-7 (docs/57 mục 4.6, 6.4): nhắc hạn loại CAMERA cho trung tâm nhắc hạn.
//  - Máy phân tích mất kết nối (MAT_KET_NOI): người cấu hình camera (CAMERA_CAU_HINH toàn công ty), không thuộc dự án.
//  - Camera mất tín hiệu (MAT_TIN_HIEU) đang dùng ở dự án: người cấu hình camera và người có CAMERA_XEM của dự án đó.
//  - Đối chiếu chờ xem quá N ngày (mặc định 3, `camera.doiChieuChoXemNgay` chưa có trong cấu hình nên dùng hằng số ghi rõ): người có
//    CAMERA_DOI_CHIEU_XU_LY của dự án; một dòng nhắc cho mỗi dự án (không nhắc từng dòng đối chiếu).
//  - M24-5 (mục 4.5): tỷ lệ báo sai cao — camera × loại cảnh báo × mô hình có tỷ lệ báo sai vượt ngưỡng cấu hình `camera.baoSaiCao`
//    (mặc định > 50% với ≥ 20 lượt đã xử lý trong 30 ngày): người cấu hình camera xem lại vùng, ngưỡng hoặc tắt loại cảnh báo đó cho camera.
//    Phần mềm KHÔNG tự tắt.
//  - CAM-3 (docs/75): camera bị che, lệch góc, mờ hình đang cần kiểm tra — chỉ người cấu hình camera.
// Nhắc không chứa ảnh hay số đo cá nhân; số đối chiếu chỉ là số đếm tham khảo. Tài khoản ngoài không nhận nhắc camera.
import { can, type UserContext } from '../access/user-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { cameraConfig } from './camera-config.js';
import { isTamperKind, TAMPER_KIND_LABELS } from './camera-tamper.js';
import { falseAlarmGroups, isHighFalseAlarm, SAFETY_KIND_LABELS } from './camera-safety.js';

/** Đối chiếu ở trạng thái CHO_XEM quá số ngày này thì nhắc (docs/57 mục 6.4: "quá 3 ngày"). */
export const RECON_WAIT_DAYS = 3;
const DAY_MS = 86_400_000;
const dayText = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

type Level = { kind: 'QUA_HAN'; daysLeft: number };
export interface CameraReminderItem {
  loai: 'CAMERA';
  id: string;
  khoaId: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: Level;
}

export async function cameraReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<CameraReminderItem[]> {
  if (me.external) return [];
  const items: CameraReminderItem[] = [];
  const admin = can(me, 'CAMERA_CAU_HINH', null);

  // 1. Máy phân tích mất kết nối — chỉ người cấu hình camera.
  if (admin) {
    const analyzers = await prisma.cameraAnalyzer.findMany({ where: { status: 'MAT_KET_NOI' }, select: { id: true, code: true, name: true, lastHeartbeatAt: true } });
    for (const a of analyzers) {
      const since = a.lastHeartbeatAt ?? at;
      items.push({ loai: 'CAMERA', id: a.id, khoaId: `may:${a.id}`, duAnId: null, moTa: `Máy phân tích camera ${a.code} – ${a.name} mất kết nối (lần có nhịp cuối ${dayText(since)})`, hetHan: since, muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, since) } });
    }
  }

  // 2. Camera mất tín hiệu — kèm dự án đang dùng camera đó (thời kỳ đang mở tại `at`).
  const lost = await prisma.camera.findMany({
    where: { status: 'MAT_TIN_HIEU' },
    select: { id: true, code: true, name: true, lastSignalAt: true, periods: { where: { fromDate: { lte: at }, OR: [{ toDate: null }, { toDate: { gte: at } }] }, select: { projectId: true } } },
  });
  for (const c of lost) {
    const since = c.lastSignalAt ?? at;
    const projectId = c.periods[0]?.projectId ?? null;
    const sees = admin || (projectId !== null && can(me, 'CAMERA_XEM', projectId));
    if (!sees) continue;
    items.push({ loai: 'CAMERA', id: c.id, khoaId: `camera:${c.id}`, duAnId: projectId, moTa: `Camera ${c.code} – ${c.name} mất tín hiệu (lần có tín hiệu cuối ${c.lastSignalAt ? dayText(since) : 'chưa có'})`, hetHan: since, muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, since) } });
  }

  // 3. Đối chiếu chờ xem quá RECON_WAIT_DAYS ngày — theo từng dự án người này xử lý được (lớp lọc phạm vi dự án đã cắt phần còn lại).
  const cutoff = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - RECON_WAIT_DAYS * DAY_MS);
  const waiting = await prisma.forUser(me).cameraReconciliation.findMany({ where: { status: 'CHO_XEM', day: { lte: cutoff } }, select: { projectId: true, day: true } });
  const byProject = new Map<string, { count: number; oldest: Date }>();
  for (const r of waiting) {
    if (!can(me, 'CAMERA_DOI_CHIEU_XU_LY', r.projectId)) continue;
    const cur = byProject.get(r.projectId);
    byProject.set(r.projectId, { count: (cur?.count ?? 0) + 1, oldest: cur && cur.oldest < r.day ? cur.oldest : r.day });
  }
  for (const [projectId, v] of byProject) {
    const due = new Date(v.oldest.getTime() + RECON_WAIT_DAYS * DAY_MS);
    items.push({ loai: 'CAMERA', id: projectId, khoaId: `doi-chieu:${projectId}`, duAnId: projectId, moTa: `${v.count} dòng đối chiếu camera chờ xem quá ${RECON_WAIT_DAYS} ngày (cũ nhất ngày ${dayText(v.oldest)}); số camera chỉ để tham khảo`, hetHan: due, muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, due) } });
  }
  // 4. Tỷ lệ báo sai cao — chỉ người cấu hình camera (không thuộc dự án: camera là danh mục toàn công ty).
  if (admin) {
    const config = await cameraConfig(prisma);
    for (const g of await falseAlarmGroups(prisma, config.baoSaiCao.soNgay, at)) {
      if (!isHighFalseAlarm(g.soXacNhan, g.soBaoSai, config.baoSaiCao)) continue;
      const pct = Math.floor((g.tyLeBaoSaiBp ?? 0) / 100);
      const label = SAFETY_KIND_LABELS[g.loai as keyof typeof SAFETY_KIND_LABELS] ?? g.loai;
      items.push({
        loai: 'CAMERA', id: g.cameraId, khoaId: `bao-sai:${g.cameraId}:${g.loai}:${g.moHinh}`, duAnId: null,
        moTa: `Camera ${g.cameraCode}: cảnh báo "${label}" (mô hình ${g.moHinh}) bị báo sai ${pct}% trong ${g.soXacNhan + g.soBaoSai} lượt đã xử lý ${config.baoSaiCao.soNgay} ngày qua — xem lại vùng, ngưỡng hoặc tắt loại cảnh báo này cho camera (phần mềm không tự tắt)`,
        hetHan: at, muc: { kind: 'QUA_HAN', daysLeft: 0 },
      });
    }
  }
  // 5. CAM-3 (docs/75): camera bị che, lệch góc, mờ hình — chỉ người quản trị camera (không gửi người trực an toàn, người xem dự án).
  if (admin) {
    const needs = await prisma.camera.findMany({
      where: { needsCheckKind: { not: null } },
      select: { id: true, code: true, name: true, needsCheckKind: true, needsCheckSince: true, periods: { where: { fromDate: { lte: at }, OR: [{ toDate: null }, { toDate: { gte: at } }] }, select: { projectId: true } } },
    });
    for (const c of needs) {
      const since = c.needsCheckSince ?? at;
      const label = c.needsCheckKind && isTamperKind(c.needsCheckKind) ? TAMPER_KIND_LABELS[c.needsCheckKind] : 'Camera cần kiểm tra';
      items.push({
        loai: 'CAMERA', id: c.id, khoaId: `can-kiem-tra:${c.id}`, duAnId: c.periods[0]?.projectId ?? null,
        moTa: `${label}: ${c.code} – ${c.name} (từ ${dayText(since)}) — chỉnh lại camera rồi bấm Đã chỉnh ở Quản trị → Camera; số đếm của camera này tạm ghi chú cần kiểm tra`,
        hetHan: since, muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, since) },
      });
    }
  }
  return items;
}

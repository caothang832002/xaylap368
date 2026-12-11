// CAM-3 (docs/75 mục CAM-3): camera bị che, xoay lệch góc, mờ hình.
// - Máy phân tích (hoặc đầu ghi qua ISAPI) gửi sự kiện CAMERA_BI_CHE, CAMERA_LECH_GOC, CAMERA_MO_HINH; phần mềm chỉ ghi nhận, không tự phân tích ảnh.
// - Camera mang trạng thái phụ "cần kiểm tra" (cột needsCheck*) cho tới khi người quản trị camera (CAMERA_CAU_HINH) bấm "Đã chỉnh".
//   Trong thời gian đó số đếm, đối chiếu của camera hiện ghi chú "Camera cần kiểm tra" để người xem không tin nhầm số liệu.
// - Nhắc chỉ gửi người quản trị camera (trung tâm nhắc hạn, camera-reminders.ts), không gửi người trực an toàn.
// Trạng thái phụ không đổi trạng thái tín hiệu (HOAT_DONG / MAT_TIN_HIEU / TAM_TAT) và không đổi cách tổng hợp số đếm.
import type { Camera, CameraEventKind } from '../generated/prisma/client.js';

export const CAMERA_TAMPER_KINDS = ['CAMERA_BI_CHE', 'CAMERA_LECH_GOC', 'CAMERA_MO_HINH'] as const;
export type CameraTamperKind = (typeof CAMERA_TAMPER_KINDS)[number];

export const TAMPER_KIND_LABELS: Record<CameraTamperKind, string> = {
  CAMERA_BI_CHE: 'Camera bị che',
  CAMERA_LECH_GOC: 'Camera bị xoay lệch góc',
  CAMERA_MO_HINH: 'Hình camera bị mờ',
};

/** Chữ ghi chú cố định gắn cạnh số đếm, đối chiếu của camera đang cần kiểm tra. */
export const NEEDS_CHECK_NOTE = 'Camera cần kiểm tra — số đếm của camera này có thể sai cho tới khi quản trị bấm Đã chỉnh.';

export const isTamperKind = (kind: string): kind is CameraTamperKind => (CAMERA_TAMPER_KINDS as readonly string[]).includes(kind);

export interface NeedsCheckView {
  loai: CameraTamperKind;
  nhan: string;
  tuLuc: string;
  ghiChu: string;
}

/** Trạng thái phụ của camera cho API; null = bình thường. */
export function needsCheckView(c: Pick<Camera, 'needsCheckKind' | 'needsCheckSince'>): NeedsCheckView | null {
  if (!c.needsCheckKind || !c.needsCheckSince || !isTamperKind(c.needsCheckKind)) return null;
  return { loai: c.needsCheckKind, nhan: TAMPER_KIND_LABELS[c.needsCheckKind], tuLuc: c.needsCheckSince.toISOString(), ghiChu: NEEDS_CHECK_NOTE };
}

export interface TamperEventRow {
  id: string;
  cameraId: string;
  kind: CameraEventKind;
  startedAt: Date;
}

/**
 * Chọn cập nhật trạng thái phụ cho từng camera từ các sự kiện che, lệch, mờ mới nhận.
 * - Camera đang bình thường: đặt theo sự kiện sớm nhất của lô (thời điểm bắt đầu cần kiểm tra), loại theo sự kiện muộn nhất.
 * - Camera đang cần kiểm tra: giữ thời điểm bắt đầu cũ, chỉ đổi loại theo sự kiện muộn nhất (mới hơn loại đang ghi).
 * Sự kiện cũ hơn lần quản trị bấm Đã chỉnh (đến trễ) không mở lại trạng thái: lấy `clearedAt` để so.
 */
export function planNeedsCheck(
  events: TamperEventRow[],
  cameras: Map<string, Pick<Camera, 'id' | 'needsCheckKind' | 'needsCheckSince'> & { clearedAt: Date | null }>,
): Array<{ cameraId: string; kind: CameraTamperKind; since: Date; eventId: string; moi: boolean }> {
  const byCamera = new Map<string, TamperEventRow[]>();
  for (const e of events) {
    if (!isTamperKind(e.kind)) continue;
    const cam = cameras.get(e.cameraId);
    if (!cam) continue;
    if (cam.clearedAt && e.startedAt.getTime() <= cam.clearedAt.getTime()) continue;
    const list = byCamera.get(e.cameraId) ?? [];
    list.push(e);
    byCamera.set(e.cameraId, list);
  }
  const out: Array<{ cameraId: string; kind: CameraTamperKind; since: Date; eventId: string; moi: boolean }> = [];
  for (const [cameraId, list] of byCamera) {
    list.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    const first = list[0]!;
    const last = list[list.length - 1]!;
    const cam = cameras.get(cameraId)!;
    if (cam.needsCheckSince) {
      // Đang cần kiểm tra: chỉ đổi loại khi có sự kiện mới hơn lúc bắt đầu.
      if (last.startedAt.getTime() < cam.needsCheckSince.getTime() && cam.needsCheckKind) continue;
      out.push({ cameraId, kind: last.kind as CameraTamperKind, since: cam.needsCheckSince, eventId: last.id, moi: false });
    } else {
      out.push({ cameraId, kind: last.kind as CameraTamperKind, since: first.startedAt, eventId: last.id, moi: true });
    }
  }
  return out;
}

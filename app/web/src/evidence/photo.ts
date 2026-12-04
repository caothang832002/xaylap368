// M22-6b (docs/55 mục 3.3, 4.5, 6.4): ảnh hiện trường có dấu — phần chạy trên điện thoại/trình duyệt.
// - Ghi giờ điện thoại lúc chụp, tọa độ và độ chính xác (khi người dùng cho phép), mã thiết bị tự sinh lưu trong máy.
// - Tính mã băm SHA-256 NGAY TRÊN ĐIỆN THOẠI (crypto.subtle) trước khi lưu vào hàng đợi hoặc gửi; máy chủ tính lại và
//   từ chối nếu khác (M22-6).
// - Mất mạng: ảnh nằm trong hàng đợi, khi gửi giữ giờ chụp gốc và cờ "gửi sau khi mất mạng" để máy chủ xét "gửi muộn".
// Không cảnh báo nào ở đây chặn việc lưu (PL-16 chỉ CANH_BAO).
import { api } from '../api';
import { defaultStore, type KeyValueStore } from '../offline/store';

/** Nguồn ảnh do máy khách gửi (khớp CLIENT_CAPTURE_SOURCES ở máy chủ). */
export type CaptureSource = 'UNG_DUNG' | 'THU_VIEN' | 'TAI_LEN';

export const CAPTURE_SOURCE_LABEL: Record<string, string> = {
  UNG_DUNG: 'Chụp trong ứng dụng',
  THU_VIEN: 'Ảnh thư viện',
  TAI_LEN: 'Tải lên',
  AI_TRICH: 'Cắt từ phiếu đã đọc',
  CAMERA: 'Ảnh camera',
};

/** Thông tin ghi lúc chụp/chọn ảnh — lưu cùng ảnh trong hàng đợi, gửi kèm khi có mạng. */
export interface CaptureMeta {
  nguonAnh: CaptureSource;
  /** SHA-256 (chữ thường, 64 ký tự) do điện thoại tính; null khi trình duyệt không tính được. */
  maBamThietBi: string | null;
  /** Giờ điện thoại lúc chụp (ISO). Gửi muộn vẫn giữ giờ này. */
  thoiDiemChup: string;
  viDo: string | null;
  kinhDo: string | null;
  doChinhXacViTri: string | null;
  maThietBi: string;
  /** Chụp lúc điện thoại đang mất mạng. */
  chupKhiMatMang: boolean;
}

const DEVICE_KEY = 'xaylap368.ma-thiet-bi';

function randomId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Mã thiết bị: chuỗi ngẫu nhiên tự sinh lần đầu và lưu trong máy (không phải mã phần cứng).
 * Khớp quy tắc máy chủ: chữ, số, gạch ngang, 8–64 ký tự.
 */
export function deviceId(store: KeyValueStore = defaultStore()): string {
  try {
    const saved = store.getItem(DEVICE_KEY);
    if (saved && /^[A-Za-z0-9-]{8,64}$/.test(saved)) return saved;
  } catch {
    // Kho trong máy không dùng được: vẫn sinh mã cho lần này.
  }
  const id = `tb-${randomId()}`.replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
  try {
    store.setItem(DEVICE_KEY, id);
  } catch {
    // bỏ qua
  }
  return id;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Response(blob).arrayBuffer();
}

/** SHA-256 của tệp, tính trên máy (crypto.subtle). Trình duyệt không hỗ trợ (trang không an toàn) thì trả null. */
export async function sha256Hex(blob: Blob): Promise<string | null> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle) return null;
  try {
    return toHex(await subtle.digest('SHA-256', await blobBytes(blob)));
  } catch {
    return null;
  }
}

export interface Position {
  viDo: string;
  kinhDo: string;
  doChinhXacViTri: string | null;
}

/** Tọa độ hiện tại (khi người dùng cho phép); quá 5 giây hoặc bị từ chối thì null — không chặn việc chụp. */
export function currentPosition(): Promise<Position | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 5000);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        clearTimeout(timer);
        const accuracy = position.coords.accuracy;
        resolve({
          viDo: position.coords.latitude.toFixed(6),
          kinhDo: position.coords.longitude.toFixed(6),
          doChinhXacViTri: Number.isFinite(accuracy) && accuracy >= 0 ? String(Math.round(accuracy)) : null,
        });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60_000 },
    );
  });
}

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Ghi thông tin một ảnh vừa chụp/chọn. Ảnh "chụp trong ứng dụng" mà điện thoại không tính được mã băm thì ghi là
 * ảnh thư viện (máy chủ bắt buộc mã băm với ảnh chụp trong ứng dụng) — sẽ có cảnh báo, không chặn.
 */
export async function captureMeta(
  file: Blob & { lastModified?: number },
  source: CaptureSource,
  position: Position | null,
  options: { now?: Date; store?: KeyValueStore } = {},
): Promise<CaptureMeta> {
  const now = options.now ?? new Date();
  const hash = await sha256Hex(file);
  // Ảnh chụp bằng máy ảnh: giờ chụp là lúc nhận ảnh; ảnh chọn từ thư viện: giờ sửa tệp (gần nhất với giờ chụp).
  const taken = source === 'UNG_DUNG' || !file.lastModified ? now : new Date(file.lastModified);
  return {
    nguonAnh: source === 'UNG_DUNG' && !hash ? 'THU_VIEN' : source,
    maBamThietBi: hash,
    thoiDiemChup: taken.toISOString(),
    viDo: position?.viDo ?? null,
    kinhDo: position?.kinhDo ?? null,
    doChinhXacViTri: position?.doChinhXacViTri ?? null,
    maThietBi: deviceId(options.store),
    chupKhiMatMang: isOffline(),
  };
}

/**
 * Biểu mẫu gửi một ảnh lên POST /tep. `sentAt` là giờ điện thoại lúc gửi (để máy chủ đo lệch giờ).
 * `queued`: ảnh đã nằm trong hàng đợi vì mất mạng — gửi cờ guiSauMatMang, giữ giờ chụp gốc.
 */
export function evidenceForm(
  file: Blob,
  fileName: string,
  target: { doiTuong: string; doiTuongId: string },
  meta: CaptureMeta | null,
  options: { sentAt?: Date; queued?: boolean } = {},
): FormData {
  const form = new FormData();
  form.append('tep', file, fileName);
  form.append('doiTuong', target.doiTuong);
  form.append('doiTuongId', target.doiTuongId);
  if (!meta) return form;
  form.append('nguonAnh', meta.nguonAnh);
  if (meta.maBamThietBi) form.append('maBamThietBi', meta.maBamThietBi);
  form.append('thoiDiemChup', meta.thoiDiemChup);
  if (meta.viDo && meta.kinhDo) {
    form.append('viDo', meta.viDo);
    form.append('kinhDo', meta.kinhDo);
    if (meta.doChinhXacViTri) form.append('doChinhXacViTri', meta.doChinhXacViTri);
  }
  form.append('maThietBi', meta.maThietBi);
  form.append('gioThietBiGui', (options.sentAt ?? new Date()).toISOString());
  form.append('guiSauMatMang', options.queued || meta.chupKhiMatMang ? 'true' : 'false');
  return form;
}

/** Gửi ngay một ảnh (màn hình có mạng: nghiệm thu, phiếu kho, tồn tại, báo hỏng máy). */
export async function uploadEvidence(file: File, source: CaptureSource, target: { doiTuong: string; doiTuongId: string }): Promise<{ id: string }> {
  const isImage = (file.type || '').startsWith('image/');
  const meta = isImage ? await captureMeta(file, source, await currentPosition()) : null;
  return api.upload<{ id: string }>('/tep', evidenceForm(file, file.name || 'anh.jpg', target, meta));
}

// ------------------------------------------------------------------ Dữ liệu trả về của GET /tep

export interface PhotoWarning {
  ma: string;
  noiDung: string;
}

export interface EvidenceAttachment {
  id: string;
  fileName: string;
  mimeType?: string;
  size?: number;
  sha256: string;
  createdAt?: string;
  capturedAt?: string | null;
  receivedAt?: string | null;
  clockSkewSeconds?: number | null;
  queuedOffline?: boolean;
  latitude?: string | null;
  longitude?: string | null;
  locationAccuracyM?: number | null;
  captureSource?: string | null;
  evidenceLocked?: boolean;
  unusedAt?: string | null;
  unusedReason?: string | null;
  coBanInDau?: boolean;
  canhBao?: PhotoWarning[];
  ghiChuDauThoiGian?: string;
  nguoiChup?: string | null;
  khoangCachCongTruongM?: number | null;
  coTheXoa?: boolean;
}

export function isImage(row: Pick<EvidenceAttachment, 'mimeType' | 'fileName'>): boolean {
  if (row.mimeType) return row.mimeType.startsWith('image/');
  return /\.(jpe?g|png|webp|heic)$/i.test(row.fileName);
}

// M31-6 (docs/64 mục 3.2, 4.2, 6.1; kiểm thử M31 số 15): hàng đợi phiếu kiểm tra chất lượng trên điện thoại khi mất mạng.
// Dùng lại cách làm và kho lưu của hàng đợi nhật ký (M2-3, offline/store.ts) như hàng đợi an toàn M23-8: nội dung trong localStorage,
// ảnh trong IndexedDB, tự gửi khi có mạng (startAutoSync của nhật ký).
// - Mỗi phiếu có khóa đồng bộ do máy sinh; máy chủ trả lại phiếu đã có khi gửi lại cùng khóa → không tạo trùng (M31-2).
// - Gửi theo từng bước, đánh dấu bước đã xong; mất mạng giữa chừng thì lần sau gửi tiếp từ bước dang dở:
//   lập phiếu (kèm kết quả từng mục) → tải ảnh mục không đạt lên phiếu → gắn ảnh vào mục → gửi phiếu với kết quả chung.
// - Gửi lại phiếu đã gửi: máy chủ trả phiếu đã có, không mở thêm NCR (kể cả khi cấu hình tự mở NCR bật).
// Phiếu gắn với người lập: dùng chung điện thoại thì không gửi nhầm phiếu của người khác.
import { api, ApiError } from '../api';
import { evidenceForm, type CaptureMeta } from '../evidence/photo';
import { browserPhotoStore, defaultStore, type KeyValueStore, type PhotoStore } from '../offline/store';
import type { ItemResult, Outcome } from './field-model';

export interface QualityItemResult {
  mucId: string;
  ketQua: ItemResult | null;
  ghiChu: string | null;
}

export interface QualityInspectionPayload {
  mauId: string;
  tenMau: string;
  mucKeHoachId: string | null;
  hangMucId: string | null;
  viTri: string | null;
  lyTrinh: string | null;
  /** Chuỗi thập phân dấu chấm. */
  khoiLuongKiemTra: string | null;
  donViKhoiLuong: string | null;
  thietBiDoIds: string[];
  moiTvgs: boolean;
  ghiChu: string | null;
  ngayGio: string;
  ketQuaChung: Outcome;
  ketQua: QualityItemResult[];
}

/** Ảnh mục không đạt trong hàng đợi. */
export interface QualityQueuedPhoto {
  khoa: string;
  ten: string;
  mucId: string;
  meta: CaptureMeta | null;
  /** Mã tệp trên máy chủ sau khi tải lên (để không tải lại). */
  tepId: string | null;
  /** Đã gắn vào kết quả mục. */
  daGan: boolean;
}

/** CHO_GUI: chờ gửi · LOI: máy chủ từ chối, cần xem lý do rồi gửi lại hoặc bỏ. */
export type QualityItemStatus = 'CHO_GUI' | 'LOI';

export interface QualityQueueItem {
  khoaDongBo: string;
  nguoiLapId: string;
  duAnId: string;
  trangThai: QualityItemStatus;
  /** Mã phiếu trên máy chủ (sau bước lập). */
  maMayChu: string | null;
  /** Số phiếu KTCL-0001. */
  so: string | null;
  anh: QualityQueuedPhoto[];
  daGui: boolean;
  loi: string | null;
  capNhatLuc: string;
  noiDung: QualityInspectionPayload;
}

export type QualityOutcome =
  | { khoaDongBo: string; ketQua: 'DA_GUI'; so: string | null; maMayChu: string | null; ketQuaChung: Outcome }
  | { khoaDongBo: string; ketQua: 'CHO_MANG' }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.chat-luong-nhap';
const PHOTO_PREFIX = 'chat-luong:';
export const QUALITY_INSPECTION_ENTITY = 'QualityInspection';

/** Thân yêu cầu lập phiếu: thông tin chung và kết quả các mục đã chấm (ảnh gắn ở bước sau). */
export function inspectionCreateBody(key: string, p: QualityInspectionPayload): Record<string, unknown> {
  return {
    khoaDongBo: key,
    mauId: p.mauId,
    ...(p.mucKeHoachId ? { mucKeHoachId: p.mucKeHoachId } : {}),
    ngayGio: p.ngayGio,
    viTri: p.viTri,
    ...(p.hangMucId ? { hangMucId: p.hangMucId } : {}),
    lyTrinh: p.lyTrinh,
    khoiLuongKiemTra: p.khoiLuongKiemTra,
    donViKhoiLuong: p.donViKhoiLuong,
    thietBiDoIds: p.thietBiDoIds,
    moiTvgs: p.moiTvgs,
    ghiChu: p.ghiChu,
    ketQua: p.ketQua.filter((r) => r.ketQua).map((r) => ({ mucId: r.mucId, ketQua: r.ketQua, ghiChu: r.ghiChu })),
  };
}

export class QualityQueue {
  private listeners = new Set<() => void>();
  private running: Promise<QualityOutcome[]> | null = null;

  constructor(
    private readonly store: KeyValueStore = defaultStore(),
    readonly photos: PhotoStore = browserPhotoStore(),
  ) {}

  private readAll(): QualityQueueItem[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as QualityQueueItem[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(items: QualityQueueItem[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(items));
    this.listeners.forEach((l) => l());
  }

  list(ownerId: string, projectId?: string): QualityQueueItem[] {
    return this.readAll()
      .filter((i) => i.nguoiLapId === ownerId && (!projectId || i.duAnId === projectId))
      .sort((a, b) => a.capNhatLuc.localeCompare(b.capNhatLuc));
  }

  get(key: string): QualityQueueItem | null {
    return this.readAll().find((i) => i.khoaDongBo === key) ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Lưu ảnh vào máy rồi trả mô tả để gắn vào phiếu. */
  async keepPhoto(blob: Blob, ten: string, mucId: string, meta: CaptureMeta | null = null): Promise<QualityQueuedPhoto> {
    const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    const khoa = `${PHOTO_PREFIX}anh-${random}`;
    await this.photos.put(khoa, blob);
    return { khoa, ten, mucId, meta, tepId: null, daGan: false };
  }

  /** Đưa một phiếu vào hàng đợi (trạng thái chờ gửi). */
  add(item: QualityQueueItem): void {
    const next = { ...item, trangThai: 'CHO_GUI' as const, loi: null, capNhatLuc: new Date().toISOString() };
    this.writeAll([...this.readAll().filter((i) => i.khoaDongBo !== item.khoaDongBo), next]);
  }

  private patch(key: string, change: Partial<QualityQueueItem>): QualityQueueItem | null {
    const all = this.readAll();
    const current = all.find((i) => i.khoaDongBo === key);
    if (!current) return null;
    const next = { ...current, ...change };
    this.writeAll(all.map((i) => (i.khoaDongBo === key ? next : i)));
    return next;
  }

  /** Gửi lại phiếu bị lỗi (sau khi người lập xem lý do). */
  retry(key: string): void {
    this.patch(key, { trangThai: 'CHO_GUI', loi: null });
  }

  async remove(key: string): Promise<void> {
    const item = this.get(key);
    this.writeAll(this.readAll().filter((i) => i.khoaDongBo !== key));
    for (const photo of item?.anh ?? []) await this.photos.remove(photo.khoa).catch(() => undefined);
  }

  /** Gửi các phiếu chờ của một người lập, cũ trước. Mất mạng thì dừng, giữ nguyên hàng đợi. Hai lần gọi chồng nhau dùng chung một lượt. */
  sync(ownerId: string): Promise<QualityOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<QualityOutcome[]> {
    const outcomes: QualityOutcome[] = [];
    let offline = false;
    for (const item of this.list(ownerId).filter((i) => i.trangThai === 'CHO_GUI')) {
      if (offline) {
        outcomes.push({ khoaDongBo: item.khoaDongBo, ketQua: 'CHO_MANG' });
        continue;
      }
      const outcome = await this.syncOne(item);
      if (outcome.ketQua === 'CHO_MANG') offline = true;
      outcomes.push(outcome);
    }
    return outcomes;
  }

  private async syncOne(initial: QualityQueueItem): Promise<QualityOutcome> {
    const key = initial.khoaDongBo;
    let item = initial;
    try {
      if (!item.maMayChu) {
        const created = await api.post<{ id: string; so: string }>(`/du-an/${item.duAnId}/chat-luong/kiem-tra`, inspectionCreateBody(key, item.noiDung));
        item = this.patch(key, { maMayChu: created.id, so: created.so }) ?? item;
      }
      const serverId = item.maMayChu as string;
      for (const photo of item.anh.filter((p) => !p.tepId)) {
        const blob = await this.photos.get(photo.khoa);
        // Ảnh mất khỏi máy (người dùng xóa dữ liệu trình duyệt): bỏ ảnh đó; máy chủ vẫn chặn gửi nếu mục bắt buộc ảnh.
        const uploaded = blob ? await api.upload<{ id: string }>('/tep', evidenceForm(blob, photo.ten, { doiTuong: QUALITY_INSPECTION_ENTITY, doiTuongId: serverId }, photo.meta, { queued: true })) : null;
        const current = this.get(key) ?? item;
        const anh = uploaded ? current.anh.map((p) => (p.khoa === photo.khoa ? { ...p, tepId: uploaded.id } : p)) : current.anh.filter((p) => p.khoa !== photo.khoa);
        item = this.patch(key, { anh }) ?? current;
      }
      const pending = item.anh.filter((p) => p.tepId && !p.daGan);
      if (pending.length && !item.daGui) {
        const byItem = new Map<string, string[]>();
        for (const p of item.anh.filter((x) => x.tepId)) byItem.set(p.mucId, [...(byItem.get(p.mucId) ?? []), p.tepId as string]);
        await api.put(`/chat-luong/kiem-tra/${serverId}`, { ketQua: [...byItem].map(([mucId, anhIds]) => ({ mucId, anhIds })) });
        const linked = new Set(pending.map((p) => p.khoa));
        item = this.patch(key, { anh: item.anh.map((p) => (linked.has(p.khoa) ? { ...p, daGan: true } : p)) }) ?? item;
      }
      if (!item.daGui) {
        await api.post(`/chat-luong/kiem-tra/${serverId}/gui`, { ketQuaChung: item.noiDung.ketQuaChung });
        item = this.patch(key, { daGui: true }) ?? item;
      }
      await this.remove(key);
      return { khoaDongBo: key, ketQua: 'DA_GUI', so: item.so, maMayChu: item.maMayChu, ketQuaChung: item.noiDung.ketQuaChung };
    } catch (error) {
      // Không kết nối được, hoặc hết phiên đăng nhập: giữ nguyên, lần sau gửi tiếp từ bước dang dở.
      if (!(error instanceof ApiError) || error.status === 401) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      this.patch(key, { trangThai: 'LOI', loi: error.message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: error.message };
    }
  }
}

/** Hàng đợi dùng chung của ứng dụng. */
export const qualityQueue = new QualityQueue();

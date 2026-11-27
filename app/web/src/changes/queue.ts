// M11-5b (docs/47 mục 6.5): form lập thay đổi hợp đồng trên điện thoại lưu được khi mất mạng.
// Dùng lại hạ tầng hàng đợi của nhật ký (diary/queue.ts): nội dung giữ trong localStorage, ảnh trong IndexedDB, tự gửi khi có mạng.
// - Mỗi nháp có khóa đồng bộ do máy sinh: gửi lại bao nhiêu lần máy chủ cũng chỉ lập MỘT thay đổi (cột syncKey của ContractChange).
// - Thân yêu cầu được dựng và kiểm ngay lúc bấm lưu; hàng đợi chỉ gửi đúng thân đó. Giao diện không tính tiền, không chọn đơn giá
//   (PL-25, CHUA-DOI-CHIEU): dòng chỉ có dòng BOQ và khối lượng, máy chủ lấy đơn giá hợp đồng.
// - Nháp gắn với người lập: dùng chung điện thoại thì không gửi nhầm nháp của người khác.
// - Máy chủ từ chối (thiếu quyền, dữ liệu sai): nháp chuyển sang LOI kèm lý do, không tự gửi lại; người lập xóa hoặc lập lại.
import { api, ApiError } from '../api';
import { browserPhotoStore, defaultStore, type KeyValueStore, type PhotoStore } from '../diary/queue';
import type { ChangeKind } from './model';

export interface QueuedPhoto {
  khoa: string;
  ten: string;
  daGui: boolean;
  /** Máy chủ từ chối ảnh này (quá lớn, sai loại): không gửi lại, báo tên để đính kèm lại ở thẻ Tệp. */
  loi: boolean;
}

export interface ChangeDraft {
  khoaDongBo: string;
  nguoiLapId: string;
  duAnId: string;
  hopDongId: string;
  soHopDong: string;
  loai: ChangeKind;
  tieuDe: string;
  /** Thân yêu cầu POST /hop-dong/:id/thay-doi đã kiểm (không gồm khóa đồng bộ). */
  than: Record<string, unknown>;
  trangThai: 'CHO_GUI' | 'LOI';
  /** Thay đổi đã lập trên máy chủ ở lần gửi trước (còn ảnh chưa gửi xong). */
  thayDoiId: string | null;
  so: string | null;
  loi: string | null;
  anh: QueuedPhoto[];
  capNhatLuc: string;
}

export type ChangeSyncOutcome =
  | { khoaDongBo: string; ketQua: 'DA_GUI'; thayDoiId: string; so: string; soAnh: number; anhLoi: string[] }
  | { khoaDongBo: string; ketQua: 'CHO_MANG' }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.thay-doi-nhap';

export class ChangeQueue {
  private listeners = new Set<() => void>();
  private running: Promise<ChangeSyncOutcome[]> | null = null;

  constructor(
    private readonly store: KeyValueStore = defaultStore(),
    readonly photos: PhotoStore = browserPhotoStore(),
  ) {}

  private readAll(): ChangeDraft[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as ChangeDraft[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(drafts: ChangeDraft[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(drafts));
    this.listeners.forEach((l) => l());
  }

  /** Nháp trong máy của một người lập (lọc theo dự án nếu có), mới nhất lên trước. */
  list(ownerId: string, projectId?: string): ChangeDraft[] {
    return this.readAll()
      .filter((d) => d.nguoiLapId === ownerId && (!projectId || d.duAnId === projectId))
      .sort((a, b) => b.capNhatLuc.localeCompare(a.capNhatLuc));
  }

  get(syncKey: string): ChangeDraft | null {
    return this.readAll().find((d) => d.khoaDongBo === syncKey) ?? null;
  }

  /** Đưa một nháp vào hàng đợi; ảnh được chép vào kho ảnh trong máy trước khi ghi nội dung. */
  async add(draft: Omit<ChangeDraft, 'trangThai' | 'thayDoiId' | 'so' | 'loi' | 'anh' | 'capNhatLuc'>, photos: readonly File[]): Promise<ChangeDraft> {
    const anh: QueuedPhoto[] = [];
    for (const [i, photo] of photos.entries()) {
      const khoa = `${draft.khoaDongBo}/${i}`;
      await this.photos.put(khoa, photo);
      anh.push({ khoa, ten: photo.name, daGui: false, loi: false });
    }
    const next: ChangeDraft = { ...draft, trangThai: 'CHO_GUI', thayDoiId: null, so: null, loi: null, anh, capNhatLuc: new Date().toISOString() };
    this.writeAll([...this.readAll().filter((d) => d.khoaDongBo !== draft.khoaDongBo), next]);
    return next;
  }

  private patch(syncKey: string, change: Partial<ChangeDraft>): ChangeDraft | null {
    const all = this.readAll();
    const current = all.find((d) => d.khoaDongBo === syncKey);
    if (!current) return null;
    const next = { ...current, ...change };
    this.writeAll(all.map((d) => (d.khoaDongBo === syncKey ? next : d)));
    return next;
  }

  async remove(syncKey: string): Promise<void> {
    const draft = this.get(syncKey);
    this.writeAll(this.readAll().filter((d) => d.khoaDongBo !== syncKey));
    for (const photo of draft?.anh ?? []) await this.photos.remove(photo.khoa).catch(() => undefined);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Nháp bị máy chủ từ chối: người lập bấm gửi lại (ví dụ sau khi được cấp quyền). */
  retry(syncKey: string): void {
    this.patch(syncKey, { trangThai: 'CHO_GUI', loi: null });
  }

  /** Gửi các nháp đang chờ của một người lập. Mất mạng thì dừng, giữ nguyên hàng đợi. Hai lần gọi chồng nhau dùng chung một lượt gửi. */
  sync(ownerId: string): Promise<ChangeSyncOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<ChangeSyncOutcome[]> {
    const outcomes: ChangeSyncOutcome[] = [];
    let offline = false;
    for (const draft of this.list(ownerId).filter((d) => d.trangThai === 'CHO_GUI').reverse()) {
      if (offline) {
        outcomes.push({ khoaDongBo: draft.khoaDongBo, ketQua: 'CHO_MANG' });
        continue;
      }
      const outcome = await this.syncOne(draft);
      if (outcome.ketQua === 'CHO_MANG') offline = true;
      outcomes.push(outcome);
    }
    return outcomes;
  }

  private async syncOne(initial: ChangeDraft): Promise<ChangeSyncOutcome> {
    const key = initial.khoaDongBo;
    let draft = initial;
    try {
      if (!draft.thayDoiId) {
        const created = await api.post<{ id: string; so: string }>(`/hop-dong/${draft.hopDongId}/thay-doi`, { ...draft.than, khoaDongBo: key });
        draft = this.patch(key, { thayDoiId: created.id, so: created.so }) ?? { ...draft, thayDoiId: created.id, so: created.so };
      }
      const id = draft.thayDoiId!;
      for (const photo of draft.anh.filter((p) => !p.daGui && !p.loi)) {
        const blob = await this.photos.get(photo.khoa);
        let rejected = blob === null;
        if (blob) {
          const form = new FormData();
          form.append('tep', blob, photo.ten);
          form.append('doiTuong', 'ContractChange');
          form.append('doiTuongId', id);
          try {
            await api.upload('/tep', form);
          } catch (error) {
            // Máy chủ từ chối riêng ảnh này: nháp đã lập rồi, không lập lại; báo tên ảnh. Mất mạng, hết phiên thì dừng để gửi tiếp sau.
            if (!(error instanceof ApiError) || error.status === 401) throw error;
            rejected = true;
          }
        }
        const anh = (this.get(key)?.anh ?? draft.anh).map((p) => (p.khoa === photo.khoa ? { ...p, daGui: !rejected, loi: rejected } : p));
        draft = this.patch(key, { anh }) ?? { ...draft, anh };
      }
      await this.remove(key);
      return { khoaDongBo: key, ketQua: 'DA_GUI', thayDoiId: id, so: draft.so ?? '', soAnh: draft.anh.length, anhLoi: draft.anh.filter((p) => p.loi).map((p) => p.ten) };
    } catch (error) {
      // Không kết nối được, hoặc hết phiên đăng nhập: giữ nguyên trong hàng đợi, lần sau gửi tiếp từ bước dang dở.
      if (!(error instanceof ApiError) || error.status === 401) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      this.patch(key, { trangThai: 'LOI', loi: error.message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: error.message };
    }
  }
}

/** Hàng đợi dùng chung của ứng dụng. */
export const changeQueue = new ChangeQueue();

/** Tự gửi khi có mạng: gửi ngay một lượt, rồi gửi lại mỗi lần trình duyệt báo có mạng trở lại. Trả về hàm dừng. */
export function startChangeAutoSync(queue: ChangeQueue, ownerId: string, onResult?: (outcomes: ChangeSyncOutcome[]) => void): () => void {
  const run = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void queue.sync(ownerId).then((outcomes) => {
      if (outcomes.length) onResult?.(outcomes);
    });
  };
  window.addEventListener('online', run);
  run();
  return () => window.removeEventListener('online', run);
}

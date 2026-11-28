// M2-3 (docs/41 mục 3, "Ghi offline"): hàng đợi nháp nhật ký lưu trong máy.
// - Nháp và ảnh lưu trong máy (nội dung: localStorage; ảnh: IndexedDB), tự gửi khi có mạng.
// - Mỗi nháp có khóa đồng bộ do máy sinh: gửi lại bao nhiêu lần máy chủ cũng chỉ có một nhật ký.
// - Xung đột (máy chủ đã có nhật ký khác cho cùng ngày, ca, người lập): GIỮ CẢ HAI BẢN, đánh dấu để người lập chọn.
// - Mất mạng giữa chừng: giữ nguyên trong hàng đợi, lần sau gửi tiếp từ bước dang dở.
// Nháp gắn với người lập (nguoiLapId): dùng chung điện thoại thì không gửi nhầm nháp của người khác.
import { api, ApiError } from '../api';
import { toPayload, type DiaryContent, type Shift } from './model';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PhotoStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  remove(key: string): Promise<void>;
}

export interface DraftPhoto {
  khoa: string;
  ten: string;
  thoiDiemChup: string | null;
  viDo: string | null;
  kinhDo: string | null;
  daGui: boolean;
}

/**
 * TRONG_MAY: đang soạn, chưa bấm lưu (không tự gửi) · CHO_GUI: đã bấm lưu, chờ gửi · XUNG_DOT: máy chủ đã có bản khác,
 * chờ người lập chọn · LOI: máy chủ từ chối (ví dụ thiếu trường bắt buộc), cần sửa rồi lưu lại.
 */
export type DraftStatus = 'TRONG_MAY' | 'CHO_GUI' | 'XUNG_DOT' | 'LOI';

export interface DiaryDraft {
  khoaDongBo: string;
  nguoiLapId: string;
  duAnId: string;
  ngay: string;
  ca: Shift;
  noiDung: DiaryContent;
  trangThai: DraftStatus;
  /** Sau khi ghi nội dung thì gửi xác nhận luôn. */
  guiXacNhan: boolean;
  /** Nhật ký tương ứng trên máy chủ (đã tạo ở lần gửi trước, hoặc đang sửa nháp có sẵn). */
  nhatKyId: string | null;
  /** Nội dung hiện tại đã ghi lên máy chủ chưa (sửa nháp thì đặt lại false). */
  daGhiNoiDung: boolean;
  /** Xung đột: nhật ký đã có trên máy chủ cho cùng ngày, ca. */
  nhatKyTrungId: string | null;
  loi: string | null;
  anh: DraftPhoto[];
  capNhatLuc: string;
}

export type SyncOutcome =
  | { khoaDongBo: string; ketQua: 'DA_GUI'; nhatKyId: string }
  | { khoaDongBo: string; ketQua: 'CHO_MANG' }
  | { khoaDongBo: string; ketQua: 'XUNG_DOT'; nhatKyTrungId: string }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.nhat-ky-nhap';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

/** Dùng localStorage khi có; trình duyệt chặn thì giữ tạm trong bộ nhớ của phiên. */
export function defaultStore(): KeyValueStore {
  const fallback = memoryStore();
  return {
    getItem: (k) => {
      try {
        return localStorage.getItem(k);
      } catch {
        return fallback.getItem(k);
      }
    },
    setItem: (k, v) => {
      try {
        localStorage.setItem(k, v);
      } catch {
        fallback.setItem(k, v);
      }
    },
    removeItem: (k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        fallback.removeItem(k);
      }
    },
  };
}

export function memoryPhotoStore(): PhotoStore {
  const map = new Map<string, Blob>();
  return {
    put: async (k, b) => void map.set(k, b),
    get: async (k) => map.get(k) ?? null,
    remove: async (k) => void map.delete(k),
  };
}

/** Ảnh lưu trong IndexedDB của trình duyệt (chứa được tệp lớn); không có IndexedDB thì giữ trong bộ nhớ của phiên. */
export function browserPhotoStore(): PhotoStore {
  if (typeof indexedDB === 'undefined') return memoryPhotoStore();
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('xaylap368-nhat-ky', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('anh');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Không mở được kho ảnh trong máy.'));
    });
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = work(db.transaction('anh', mode).objectStore('anh'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Không đọc ghi được kho ảnh trong máy.'));
      });
    } finally {
      db.close();
    }
  };
  return {
    put: async (k, b) => void (await run('readwrite', (s) => s.put(b, k))),
    get: async (k) => ((await run<Blob | undefined>('readonly', (s) => s.get(k) as IDBRequest<Blob | undefined>)) ?? null),
    remove: async (k) => void (await run('readwrite', (s) => s.delete(k))),
  };
}

export class DiaryQueue {
  private listeners = new Set<() => void>();
  private running: Promise<SyncOutcome[]> | null = null;

  constructor(
    private readonly store: KeyValueStore = defaultStore(),
    readonly photos: PhotoStore = browserPhotoStore(),
  ) {}

  private readAll(): DiaryDraft[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as DiaryDraft[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(drafts: DiaryDraft[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(drafts));
    this.listeners.forEach((l) => l());
  }

  /** Nháp trong máy của một người lập, mới sửa nhất lên trước. */
  list(ownerId: string): DiaryDraft[] {
    return this.readAll()
      .filter((d) => d.nguoiLapId === ownerId)
      .sort((a, b) => b.capNhatLuc.localeCompare(a.capNhatLuc));
  }

  get(syncKey: string): DiaryDraft | null {
    return this.readAll().find((d) => d.khoaDongBo === syncKey) ?? null;
  }

  save(draft: DiaryDraft): void {
    const next = { ...draft, capNhatLuc: new Date().toISOString() };
    this.writeAll([...this.readAll().filter((d) => d.khoaDongBo !== draft.khoaDongBo), next]);
  }

  private patch(syncKey: string, change: Partial<DiaryDraft>): DiaryDraft | null {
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

  /** Xung đột, người lập chọn GIỮ BẢN TRONG MÁY: lần gửi tới ghi nội dung trong máy vào nhật ký đã có trên máy chủ. */
  keepLocal(syncKey: string): void {
    const draft = this.get(syncKey);
    if (!draft?.nhatKyTrungId) return;
    this.patch(syncKey, { nhatKyId: draft.nhatKyTrungId, nhatKyTrungId: null, daGhiNoiDung: false, trangThai: 'CHO_GUI', loi: null });
  }

  /** Xung đột, người lập chọn GIỮ BẢN TRÊN MÁY CHỦ: bỏ bản trong máy. */
  keepServer(syncKey: string): Promise<void> {
    return this.remove(syncKey);
  }

  /**
   * Gửi các nháp đang chờ của một người lập. Mất mạng thì dừng, giữ nguyên hàng đợi (kết quả CHO_MANG).
   * Hai lần gọi chồng nhau dùng chung một lượt gửi.
   */
  sync(ownerId: string): Promise<SyncOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<SyncOutcome[]> {
    const outcomes: SyncOutcome[] = [];
    const waiting = this.list(ownerId)
      .filter((d) => d.trangThai === 'CHO_GUI')
      .reverse();
    let offline = false;
    for (const draft of waiting) {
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

  private async syncOne(initial: DiaryDraft): Promise<SyncOutcome> {
    const key = initial.khoaDongBo;
    let draft = initial;
    let payload: Record<string, unknown>;
    try {
      payload = toPayload(draft.noiDung);
    } catch (error) {
      // Ô sai dạng trong nháp: báo để người lập sửa, không gửi.
      const message = error instanceof Error ? error.message : 'Nháp có ô sai dạng.';
      this.patch(key, { trangThai: 'LOI', loi: message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: message };
    }
    try {
      if (!draft.daGhiNoiDung) {
        if (draft.nhatKyId) {
          await api.put(`/nhat-ky/${draft.nhatKyId}`, payload);
        } else {
          const created = await api.post<{ id: string; daCo?: boolean; status: string }>(`/du-an/${draft.duAnId}/nhat-ky`, { khoaDongBo: key, ngay: draft.ngay, ca: draft.ca, ...payload });
          draft = this.patch(key, { nhatKyId: created.id }) ?? draft;
          // Lần gửi trước đã tới máy chủ (mất mạng trước khi nhận trả lời): ghi lại nội dung mới nhất nếu còn sửa được.
          if (created.daCo && (created.status === 'NHAP' || created.status === 'TU_CHOI')) await api.put(`/nhat-ky/${created.id}`, payload);
        }
        draft = this.patch(key, { daGhiNoiDung: true }) ?? draft;
      }
      const diaryId = draft.nhatKyId!;

      for (const photo of draft.anh.filter((p) => !p.daGui)) {
        const blob = await this.photos.get(photo.khoa);
        if (blob) {
          const form = new FormData();
          form.append('tep', blob, photo.ten);
          form.append('doiTuong', 'SiteDiary');
          form.append('doiTuongId', diaryId);
          if (photo.thoiDiemChup) form.append('thoiDiemChup', photo.thoiDiemChup);
          if (photo.viDo && photo.kinhDo) {
            form.append('viDo', photo.viDo);
            form.append('kinhDo', photo.kinhDo);
          }
          await api.upload('/tep', form);
        }
        const sent = (this.get(key)?.anh ?? draft.anh).map((p) => (p.khoa === photo.khoa ? { ...p, daGui: true } : p));
        draft = this.patch(key, { anh: sent }) ?? draft;
      }

      if (draft.guiXacNhan) {
        try {
          await api.post(`/nhat-ky/${diaryId}/gui-xac-nhan`);
        } catch (error) {
          // 409 ở bước này: nhật ký đã ở trạng thái chờ hoặc đã xác nhận, tức lần gửi trước đã tới nơi.
          if (!(error instanceof ApiError && error.status === 409)) throw error;
        }
      }
      await this.remove(key);
      return { khoaDongBo: key, ketQua: 'DA_GUI', nhatKyId: diaryId };
    } catch (error) {
      if (!(error instanceof ApiError)) {
        // Không kết nối được (hoặc máy chủ trả lời không đọc được): giữ nguyên trong hàng đợi, lần sau gửi tiếp.
        return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      }
      // Hết phiên đăng nhập: giữ nguyên, đăng nhập lại rồi gửi tiếp.
      if (error.status === 401) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      const existingId = error.body && typeof error.body === 'object' ? (error.body as { nhatKyDaCoId?: unknown }).nhatKyDaCoId : undefined;
      if (error.status === 409 && typeof existingId === 'string') {
        this.patch(key, { trangThai: 'XUNG_DOT', nhatKyTrungId: existingId, loi: null });
        return { khoaDongBo: key, ketQua: 'XUNG_DOT', nhatKyTrungId: existingId };
      }
      this.patch(key, { trangThai: 'LOI', loi: error.message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: error.message };
    }
  }
}

/** Hàng đợi dùng chung của ứng dụng. */
export const diaryQueue = new DiaryQueue();

/**
 * Tự gửi khi có mạng: gửi ngay một lượt, rồi gửi lại mỗi lần trình duyệt báo có mạng trở lại.
 * Trả về hàm dừng.
 */
// M13-3: dùng chung cho hàng đợi thẻ chấm công (chỉ cần có hàm sync theo người lập).
export function startAutoSync<O = SyncOutcome>(queue: { sync(ownerId: string): Promise<O[]> }, ownerId: string, onResult?: (outcomes: O[]) => void): () => void {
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

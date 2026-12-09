// docs/71: hàng đợi lập chứng từ khi mất mạng — chấm vào/ra, biên bản nghiệm thu, đề xuất vật tư.
// Cùng kiểu với nhật ký: khóa đồng bộ do máy sinh, gửi lại không tạo trùng, xung đột thì giữ để người lập chọn.
import { ApiError, api } from '../api';
import { defaultStore, type KeyValueStore } from './store';

export type FieldKind = 'CHAM_CONG' | 'NGHIEM_THU' | 'DE_XUAT_VAT_TU';
export type FieldStatus = 'CHO_GUI' | 'XUNG_DOT' | 'LOI';

export interface FieldItem {
  khoaDongBo: string;
  loai: FieldKind;
  nguoiLapId: string;
  duAnId: string;
  duongDan: string;
  tieuDe: string;
  noiDung: Record<string, unknown>;
  trangThai: FieldStatus;
  banTrungId: string | null;
  loi: string | null;
  /** Gửi lại và chấp nhận bản trùng (chấm công, đề xuất). */
  chapNhanTrung: boolean;
  /** Ghi đè biên bản nháp cùng số trên máy chủ. */
  ghiDeNhap: boolean;
  capNhatLuc: string;
}

export type FieldOutcome =
  | { khoaDongBo: string; ketQua: 'DA_GUI'; id: string | null }
  | { khoaDongBo: string; ketQua: 'CHO_MANG' }
  | { khoaDongBo: string; ketQua: 'XUNG_DOT'; banTrungId: string }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.hang-doi-hien-truong';
const OWNER_KEY = 'xaylap368.nguoi-dang-nhap';

export function newSyncKey(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return `nt-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function rememberOwner(id: string): void {
  try {
    localStorage.setItem(OWNER_KEY, id);
  } catch {
    // Trình duyệt chặn lưu: hàng đợi của phiên vẫn dùng mã người lập truyền thẳng.
  }
}

export function rememberedOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

/** Mất mạng, hoặc fetch không tới máy chủ. Lỗi HTTP (4xx, 5xx) không phải mất mạng. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (error instanceof ApiError) return false;
  return error instanceof TypeError;
}

type Poster = (path: string, body: unknown) => Promise<{ id?: string }>;

export class FieldQueue {
  private listeners = new Set<() => void>();
  private running: Promise<FieldOutcome[]> | null = null;

  constructor(
    private readonly store: KeyValueStore = defaultStore(),
    private readonly post: Poster = (path, body) => api.post(path, body),
  ) {}

  private readAll(): FieldItem[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as FieldItem[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(items: FieldItem[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(items));
    this.listeners.forEach((listener) => listener());
  }

  list(ownerId: string): FieldItem[] {
    return this.readAll()
      .filter((item) => item.nguoiLapId === ownerId)
      .sort((a, b) => b.capNhatLuc.localeCompare(a.capNhatLuc));
  }

  get(syncKey: string): FieldItem | null {
    return this.readAll().find((item) => item.khoaDongBo === syncKey) ?? null;
  }

  counts(ownerId: string): { choGui: number; xungDot: number; loi: number } {
    const mine = this.list(ownerId);
    return {
      choGui: mine.filter((item) => item.trangThai === 'CHO_GUI').length,
      xungDot: mine.filter((item) => item.trangThai === 'XUNG_DOT').length,
      loi: mine.filter((item) => item.trangThai === 'LOI').length,
    };
  }

  /** Lưu hoặc thay bản chờ gửi cùng khóa (bấm lưu lần nữa khi vẫn mất mạng thì lấy nội dung mới). */
  enqueue(item: Omit<FieldItem, 'trangThai' | 'banTrungId' | 'loi' | 'capNhatLuc' | 'chapNhanTrung' | 'ghiDeNhap'> & Partial<Pick<FieldItem, 'chapNhanTrung' | 'ghiDeNhap'>>): void {
    const next: FieldItem = {
      chapNhanTrung: false,
      ghiDeNhap: false,
      ...item,
      trangThai: 'CHO_GUI',
      banTrungId: null,
      loi: null,
      capNhatLuc: new Date().toISOString(),
    };
    this.writeAll([...this.readAll().filter((row) => row.khoaDongBo !== item.khoaDongBo), next]);
    askBackgroundSync();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  remove(syncKey: string): void {
    this.writeAll(this.readAll().filter((item) => item.khoaDongBo !== syncKey));
  }

  /** Xung đột: bỏ bản trong máy, giữ bản trên máy chủ. */
  keepServer(syncKey: string): void {
    this.remove(syncKey);
  }

  /** Xung đột: gửi lại. Chấm công và đề xuất giữ cả hai; nghiệm thu ghi đè bản nháp. */
  keepLocal(syncKey: string): void {
    const item = this.get(syncKey);
    if (!item) return;
    const acceptance = item.loai === 'NGHIEM_THU';
    this.patch(syncKey, {
      trangThai: 'CHO_GUI',
      loi: null,
      chapNhanTrung: !acceptance,
      ghiDeNhap: acceptance,
    });
  }

  /** Nghiệm thu trùng số: đổi số biên bản rồi gửi lại. */
  changeNumber(syncKey: string, so: string): void {
    const item = this.get(syncKey);
    if (!item || item.loai !== 'NGHIEM_THU') return;
    const trimmed = so.trim();
    if (!trimmed) return;
    this.patch(syncKey, { noiDung: { ...item.noiDung, so: trimmed }, trangThai: 'CHO_GUI', loi: null, ghiDeNhap: false, chapNhanTrung: false });
  }

  sync(ownerId: string): Promise<FieldOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<FieldOutcome[]> {
    const outcomes: FieldOutcome[] = [];
    const waiting = this.list(ownerId)
      .filter((item) => item.trangThai === 'CHO_GUI')
      .reverse();
    let offline = false;
    for (const item of waiting) {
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

  private async syncOne(item: FieldItem): Promise<FieldOutcome> {
    const body = {
      ...item.noiDung,
      khoaDongBo: item.khoaDongBo,
      ...(item.chapNhanTrung ? { chapNhanTrung: true } : {}),
      ...(item.ghiDeNhap ? { ghiDeNhap: true } : {}),
    };
    try {
      const created = await this.post(item.duongDan, body);
      this.remove(item.khoaDongBo);
      return { khoaDongBo: item.khoaDongBo, ketQua: 'DA_GUI', id: created.id ?? null };
    } catch (error) {
      if (isNetworkError(error)) return { khoaDongBo: item.khoaDongBo, ketQua: 'CHO_MANG' };
      if (error instanceof ApiError && error.status === 409) {
        const payload = error.body as { ma?: string; banTrungId?: string } | null;
        if (payload?.ma === 'XUNG_DOT' && payload.banTrungId) {
          this.patch(item.khoaDongBo, { trangThai: 'XUNG_DOT', banTrungId: payload.banTrungId, loi: error.message });
          return { khoaDongBo: item.khoaDongBo, ketQua: 'XUNG_DOT', banTrungId: payload.banTrungId };
        }
      }
      const message = error instanceof Error ? error.message : 'Máy chủ từ chối bản ghi.';
      this.patch(item.khoaDongBo, { trangThai: 'LOI', loi: message });
      return { khoaDongBo: item.khoaDongBo, ketQua: 'LOI', thongBao: message };
    }
  }

  private patch(syncKey: string, change: Partial<FieldItem>): void {
    const all = this.readAll();
    const current = all.find((item) => item.khoaDongBo === syncKey);
    if (!current) return;
    const next = { ...current, ...change, capNhatLuc: new Date().toISOString() };
    this.writeAll(all.map((item) => (item.khoaDongBo === syncKey ? next : item)));
  }
}

/** Nhờ service worker gọi lại trang khi có mạng. Không gọi /api từ service worker. */
function askBackgroundSync(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready
    .then((registration) => {
      const sync = (registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync;
      return sync?.register('hang-doi-hien-truong');
    })
    .catch(() => undefined);
}

export const fieldQueue = new FieldQueue();

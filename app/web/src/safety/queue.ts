// M23-8 (docs/56 mục 4.1, 6.2; kiểm thử M23 số 3): hàng đợi an toàn trên điện thoại khi mất mạng.
// Dùng lại cách làm và kho lưu của hàng đợi nhật ký (M2-3, offline/store.ts): nội dung trong localStorage, ảnh trong IndexedDB,
// tự gửi khi có mạng (startAutoSync của nhật ký). Ba loại bản ghi: buổi họp đầu ca, báo sự cố, phiếu kiểm tra.
// - Mỗi bản ghi có khóa đồng bộ do máy sinh; máy chủ trả lại bản đã có khi gửi lại cùng khóa → không tạo trùng.
// - Gửi theo từng bước, đánh dấu bước đã xong; mất mạng giữa chừng thì lần sau gửi tiếp từ bước dang dở.
// - Ảnh chữ ký (họp đầu ca), ảnh sự cố, ảnh mục không đạt (phiếu kiểm tra) tải lên sau khi bản ghi đã có trên máy chủ,
//   rồi mới gắn (chữ ký → người dự; ảnh mục → kết quả mục) và gửi phiếu.
// Bản ghi gắn với người lập: dùng chung điện thoại thì không gửi nhầm bản ghi của người khác.
import { api, ApiError } from '../api';
import { browserPhotoStore, defaultStore, type KeyValueStore, type PhotoStore } from '../offline/store';
import { evidenceForm, type CaptureMeta } from '../evidence/photo';
import { inMemoryBlob, LocalFileUnreadableError } from '../offline/upload-body';

/** Người dự gửi lên máy chủ (đúng một chủ thể; khách không có số giấy tờ — PL-17). */
export interface QueuedAttendee {
  congNhanId?: string | null;
  nguoiDungId?: string | null;
  khach?: { hoTen: string; donVi?: string | null } | null;
  cachXacNhan: 'DANH_DAU' | 'KY_TREN_MAY' | 'ANH_DANH_SACH';
  /** Chỉ để hiện trong máy. Không gửi. */
  hoTen: string;
}

export interface BriefingPayload {
  ngay: string;
  ca: string;
  toDoiIds: string[];
  chuDeIds: string[];
  noiDungThem: string | null;
  coPhoBienNoiQuy: boolean;
  nguoiDu: QueuedAttendee[];
}

export interface EventPayload {
  loai: string;
  moTa: string;
  anTen: boolean;
  thoiDiemXayRa: string;
}

export interface InspectionItemResult {
  mucId: string;
  ketQua: 'DAT' | 'KHONG_DAT' | 'KHONG_AP_DUNG' | null;
  nguoiChiuTrachNhiem: string | null;
  ghiChu: string | null;
}

export interface InspectionPayload {
  mauId: string;
  tenMau: string;
  khuVuc: string | null;
  ngayGio: string;
  ketQua: InspectionItemResult[];
}

/**
 * Ảnh trong hàng đợi. `vaiTro`:
 * - CHU_KY: ảnh chữ ký của người dự thứ `nguoiDuThuTu` (thứ tự trong danh sách gửi lên, máy chủ giữ đúng thứ tự);
 * - ANH_BUOI: ảnh buổi họp hoặc ảnh danh sách ký giấy; ANH_SU_CO: ảnh sự cố; ANH_MUC: ảnh mục `mucId` của phiếu.
 */
export interface QueuedPhoto {
  khoa: string;
  ten: string;
  vaiTro: 'CHU_KY' | 'ANH_BUOI' | 'ANH_SU_CO' | 'ANH_MUC';
  nguoiDuThuTu?: number;
  mucId?: string;
  meta: CaptureMeta | null;
  /** Mã tệp trên máy chủ sau khi tải lên (để không tải lại). */
  tepId: string | null;
  /** Đã gắn vào người dự / kết quả mục. */
  daGan: boolean;
}

export type SafetyKind = 'HOP_DAU_CA' | 'SU_CO' | 'KIEM_TRA';
/** CHO_GUI: chờ gửi · LOI: máy chủ từ chối, cần sửa hoặc bỏ. */
export type SafetyItemStatus = 'CHO_GUI' | 'LOI';

interface Base {
  khoaDongBo: string;
  nguoiLapId: string;
  duAnId: string;
  trangThai: SafetyItemStatus;
  /** Mã bản ghi trên máy chủ (sau bước tạo). */
  maMayChu: string | null;
  /** Số của bản ghi trên máy chủ (HAT-0001, SC-0001, KT-0001). */
  so: string | null;
  anh: QueuedPhoto[];
  loi: string | null;
  capNhatLuc: string;
}
export type SafetyItem =
  | (Base & { loai: 'HOP_DAU_CA'; noiDung: BriefingPayload; /** Mã người dự trên máy chủ theo thứ tự gửi. */ nguoiDuIds: string[] })
  | (Base & { loai: 'SU_CO'; noiDung: EventPayload })
  | (Base & { loai: 'KIEM_TRA'; noiDung: InspectionPayload; daGui: boolean });

export type SafetyOutcome =
  | { khoaDongBo: string; ketQua: 'DA_GUI'; so: string | null }
  | { khoaDongBo: string; ketQua: 'CHO_MANG' }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

export const SAFETY_KIND_LABEL: Record<SafetyKind, string> = { HOP_DAU_CA: 'Họp đầu ca', SU_CO: 'Báo sự cố', KIEM_TRA: 'Phiếu kiểm tra' };

const STORAGE_KEY = 'xaylap368.an-toan-nhap';
const PHOTO_PREFIX = 'an-toan:';

const ENTITY: Record<SafetyKind, string> = { HOP_DAU_CA: 'SafetyBriefing', SU_CO: 'SafetyEvent', KIEM_TRA: 'SafetyInspection' };

/** Khóa đồng bộ do máy sinh (≥ 8 ký tự theo máy chủ). */
export function newSyncKey(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${random}`;
}

/** Thân yêu cầu lập buổi họp: bỏ trường chỉ để hiện; buổi đã có người dự thì ghi luôn. */
export function briefingBody(key: string, p: BriefingPayload): Record<string, unknown> {
  return {
    khoaDongBo: key,
    ngay: p.ngay,
    ca: p.ca,
    toDoiIds: p.toDoiIds,
    chuDeIds: p.chuDeIds,
    noiDungThem: p.noiDungThem,
    coPhoBienNoiQuy: p.coPhoBienNoiQuy,
    ghiLuon: p.nguoiDu.length > 0,
    nguoiDu: p.nguoiDu.map((a) => ({
      ...(a.congNhanId ? { congNhanId: a.congNhanId } : {}),
      ...(a.nguoiDungId ? { nguoiDungId: a.nguoiDungId } : {}),
      ...(a.khach ? { khach: { hoTen: a.khach.hoTen, donVi: a.khach.donVi ?? null } } : {}),
      cachXacNhan: a.cachXacNhan,
    })),
  };
}

export class SafetyQueue {
  private listeners = new Set<() => void>();
  private running: Promise<SafetyOutcome[]> | null = null;

  constructor(
    private readonly store: KeyValueStore = defaultStore(),
    readonly photos: PhotoStore = browserPhotoStore(),
  ) {}

  private readAll(): SafetyItem[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as SafetyItem[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(items: SafetyItem[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(items));
    this.listeners.forEach((l) => l());
  }

  list(ownerId: string, projectId?: string): SafetyItem[] {
    return this.readAll()
      .filter((i) => i.nguoiLapId === ownerId && (!projectId || i.duAnId === projectId))
      .sort((a, b) => a.capNhatLuc.localeCompare(b.capNhatLuc));
  }

  get(key: string): SafetyItem | null {
    return this.readAll().find((i) => i.khoaDongBo === key) ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Lưu ảnh vào máy rồi trả mô tả để gắn vào bản ghi. */
  async keepPhoto(blob: Blob, ten: string, vaiTro: QueuedPhoto['vaiTro'], extra: Partial<Pick<QueuedPhoto, 'nguoiDuThuTu' | 'mucId' | 'meta'>> = {}): Promise<QueuedPhoto> {
    const khoa = `${PHOTO_PREFIX}${newSyncKey('anh')}`;
    // GD-24c: lưu bản trong bộ nhớ (Blob thường), không lưu File của máy ảnh — Safari/iOS gửi File nằm trên đĩa với thân rỗng.
    await this.photos.put(khoa, await inMemoryBlob(blob));
    return { khoa, ten, vaiTro, nguoiDuThuTu: extra.nguoiDuThuTu, mucId: extra.mucId, meta: extra.meta ?? null, tepId: null, daGan: false };
  }

  /** Đưa một bản ghi vào hàng đợi (trạng thái chờ gửi). */
  add(item: SafetyItem): void {
    const next = { ...item, trangThai: 'CHO_GUI' as const, loi: null, capNhatLuc: new Date().toISOString() };
    this.writeAll([...this.readAll().filter((i) => i.khoaDongBo !== item.khoaDongBo), next]);
  }

  private patch(key: string, change: Partial<SafetyItem>): SafetyItem | null {
    const all = this.readAll();
    const current = all.find((i) => i.khoaDongBo === key);
    if (!current) return null;
    const next = { ...current, ...change } as SafetyItem;
    this.writeAll(all.map((i) => (i.khoaDongBo === key ? next : i)));
    return next;
  }

  /** Gửi lại bản ghi bị lỗi (sau khi người lập xem lý do). */
  retry(key: string): void {
    this.patch(key, { trangThai: 'CHO_GUI', loi: null });
  }

  async remove(key: string): Promise<void> {
    const item = this.get(key);
    this.writeAll(this.readAll().filter((i) => i.khoaDongBo !== key));
    for (const photo of item?.anh ?? []) await this.photos.remove(photo.khoa).catch(() => undefined);
  }

  /** Gửi các bản ghi chờ của một người lập, cũ trước. Mất mạng thì dừng, giữ nguyên hàng đợi. Hai lần gọi chồng nhau dùng chung một lượt. */
  sync(ownerId: string): Promise<SafetyOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<SafetyOutcome[]> {
    const outcomes: SafetyOutcome[] = [];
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

  private async uploadPhotos(key: string, kind: SafetyKind, serverId: string): Promise<SafetyItem> {
    let item = this.get(key) as SafetyItem;
    for (const photo of item.anh.filter((p) => !p.tepId)) {
      const stored = await this.photos.get(photo.khoa);
      // GD-24c: đọc ảnh ra byte trước khi gửi (ảnh IndexedDB trả về trên iPhone là tệp nằm trên đĩa, gửi thẳng thì thân rỗng →
      // máy chủ báo "Unexpected end of form"). Đọc không được thì báo lỗi ở máy (LocalFileUnreadableError), không gửi yêu cầu cụt.
      const blob = stored ? await inMemoryBlob(stored) : null;
      // Ảnh mất khỏi máy (người dùng xóa dữ liệu trình duyệt): bỏ ảnh đó, vẫn gửi phần còn lại.
      const uploaded = blob ? await api.upload<{ id: string }>('/tep', evidenceForm(blob, photo.ten, { doiTuong: ENTITY[kind], doiTuongId: serverId }, photo.meta, { queued: true })) : null;
      const current = this.get(key) as SafetyItem;
      const anh = uploaded
        ? current.anh.map((p) => (p.khoa === photo.khoa ? { ...p, tepId: uploaded.id } : p))
        : current.anh.filter((p) => p.khoa !== photo.khoa);
      item = this.patch(key, { anh }) ?? current;
    }
    return item;
  }

  private markLinked(key: string, keys: string[]): SafetyItem | null {
    const current = this.get(key);
    if (!current) return null;
    return this.patch(key, { anh: current.anh.map((p) => (keys.includes(p.khoa) ? { ...p, daGan: true } : p)) });
  }

  private async syncOne(initial: SafetyItem): Promise<SafetyOutcome> {
    const key = initial.khoaDongBo;
    let item = initial;
    try {
      if (item.loai === 'HOP_DAU_CA') {
        if (!item.maMayChu) {
          const created = await api.post<{ id: string; so: string; nguoiDu: { id: string }[] }>(`/du-an/${item.duAnId}/an-toan/hop-dau-ca`, briefingBody(key, item.noiDung));
          item = this.patch(key, { maMayChu: created.id, so: created.so, nguoiDuIds: created.nguoiDu.map((a) => a.id) } as Partial<SafetyItem>) ?? item;
        }
        item = await this.uploadPhotos(key, 'HOP_DAU_CA', item.maMayChu!);
        if (item.loai !== 'HOP_DAU_CA') throw new Error('Sai loại bản ghi.');
        const attendeeIds = item.nguoiDuIds;
        const briefingId = item.maMayChu;
        for (const photo of item.anh.filter((p) => p.vaiTro === 'CHU_KY' && p.tepId && !p.daGan)) {
          const attendeeId = attendeeIds[photo.nguoiDuThuTu ?? -1];
          if (attendeeId) {
            try {
              await api.post(`/an-toan/hop-dau-ca/${briefingId}/chu-ky`, { nguoiDuId: attendeeId, tepId: photo.tepId });
            } catch (error) {
              // 409: người dự đã có chữ ký (lần gửi trước đã tới máy chủ) — coi như đã gắn.
              if (!(error instanceof ApiError && error.status === 409)) throw error;
            }
          }
          item = this.markLinked(key, [photo.khoa]) ?? item;
        }
      } else if (item.loai === 'SU_CO') {
        if (!item.maMayChu) {
          const p = item.noiDung;
          const created = await api.post<{ id: string; so: string }>(`/du-an/${item.duAnId}/an-toan/su-co`, { khoaDongBo: key, loai: p.loai, moTa: p.moTa, thoiDiemXayRa: p.thoiDiemXayRa, ...(p.anTen ? { anTen: true } : {}) });
          item = this.patch(key, { maMayChu: created.id, so: created.so }) ?? item;
        }
        item = await this.uploadPhotos(key, 'SU_CO', item.maMayChu!);
      } else {
        if (!item.maMayChu) {
          const p = item.noiDung;
          const created = await api.post<{ id: string; so: string }>(`/du-an/${item.duAnId}/an-toan/kiem-tra`, {
            khoaDongBo: key, mauId: p.mauId, ngayGio: p.ngayGio, khuVuc: p.khuVuc,
            ketQua: p.ketQua.filter((r) => r.ketQua).map((r) => ({ mucId: r.mucId, ketQua: r.ketQua, nguoiChiuTrachNhiem: r.nguoiChiuTrachNhiem, ghiChu: r.ghiChu })),
          });
          item = this.patch(key, { maMayChu: created.id, so: created.so }) ?? item;
        }
        item = await this.uploadPhotos(key, 'KIEM_TRA', item.maMayChu!);
        if (item.loai !== 'KIEM_TRA') throw new Error('Sai loại bản ghi.');
        const pending = item.anh.filter((p) => p.vaiTro === 'ANH_MUC' && p.tepId && !p.daGan);
        if (pending.length && !item.daGui) {
          const byItem = new Map<string, string[]>();
          for (const p of item.anh.filter((x) => x.vaiTro === 'ANH_MUC' && x.tepId && x.mucId)) byItem.set(p.mucId!, [...(byItem.get(p.mucId!) ?? []), p.tepId!]);
          await api.put(`/an-toan/kiem-tra/${item.maMayChu}`, { ketQua: [...byItem].map(([mucId, anhIds]) => ({ mucId, anhIds })) });
          item = this.markLinked(key, pending.map((p) => p.khoa)) ?? item;
        }
        if (item.loai === 'KIEM_TRA' && !item.daGui) {
          // Gửi lại phiếu đã gửi: máy chủ trả phiếu đã có, không sinh thêm tồn tại.
          await api.post(`/an-toan/kiem-tra/${item.maMayChu}/gui`);
          item = this.patch(key, { daGui: true } as Partial<SafetyItem>) ?? item;
        }
      }
      const so = this.get(key)?.so ?? item.so;
      await this.remove(key);
      return { khoaDongBo: key, ketQua: 'DA_GUI', so };
    } catch (error) {
      // GD-24c: ảnh trong máy không đọc được — gửi lại cũng không khỏi, giữ lại có lý do để người lập bỏ và chụp lại.
      if (error instanceof LocalFileUnreadableError) {
        this.patch(key, { trangThai: 'LOI', loi: error.message });
        return { khoaDongBo: key, ketQua: 'LOI', thongBao: error.message };
      }
      // Không kết nối được, hoặc hết phiên đăng nhập: giữ nguyên, lần sau gửi tiếp từ bước dang dở.
      if (!(error instanceof ApiError) || error.status === 401) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      this.patch(key, { trangThai: 'LOI', loi: error.message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: error.message };
    }
  }
}

/** Hàng đợi dùng chung của ứng dụng. */
export const safetyQueue = new SafetyQueue();

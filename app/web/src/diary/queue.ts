// M2-3 (docs/41 mục 3, "Ghi offline"): hàng đợi nháp nhật ký lưu trong máy.
// - Nháp và ảnh lưu trong máy (nội dung: localStorage; ảnh: IndexedDB), tự gửi khi có mạng.
// - Mỗi nháp có khóa đồng bộ do máy sinh: gửi lại bao nhiêu lần máy chủ cũng chỉ có một nhật ký.
// - Xung đột (máy chủ đã có nhật ký khác cho cùng ngày, ca, người lập): GIỮ CẢ HAI BẢN, đánh dấu để người lập chọn.
// - Mất mạng giữa chừng: giữ nguyên trong hàng đợi, lần sau gửi tiếp từ bước dang dở.
// Nháp gắn với người lập (nguoiLapId): dùng chung điện thoại thì không gửi nhầm nháp của người khác.
// M29-7: kho localStorage và IndexedDB nằm ở offline/store.ts để tin nhắn dùng chung. Hành vi hàng đợi này không đổi.
import { api, ApiError, getToken } from '../api';
import { browserPhotoStore, defaultStore, memoryPhotoStore, type KeyValueStore, type PhotoStore } from '../offline/store';
import { evidenceForm, type CaptureMeta, type CaptureSource } from '../evidence/photo';
import { newSyncKey, toPayload, type DiaryContent, type Shift } from './model';

export type { KeyValueStore, PhotoStore };
export { browserPhotoStore, defaultStore, memoryPhotoStore };

export interface DraftPhoto {
  khoa: string;
  ten: string;
  /** Giờ điện thoại lúc chụp — gửi muộn vẫn giữ giờ gốc này (M22-6b). */
  thoiDiemChup: string | null;
  viDo: string | null;
  kinhDo: string | null;
  daGui: boolean;
  // M22-6b (docs/55 mục 4.5): ghi lúc chụp, trước khi lưu vào hàng đợi. Nháp cũ không có các trường này thì gửi như tải lên.
  nguonAnh?: CaptureSource;
  maBamThietBi?: string | null;
  doChinhXacViTri?: string | null;
  maThietBi?: string;
  /** Chụp lúc mất mạng, hoặc đã thử gửi mà chưa có mạng: gửi kèm cờ "gửi sau khi mất mạng". */
  choMang?: boolean;
}

/** Biểu mẫu gửi ảnh trong hàng đợi: ảnh có thông tin chụp thì gửi đủ mã băm, nguồn, giờ gốc, cờ gửi sau. */
export function draftPhotoForm(blob: Blob, photo: DraftPhoto, diaryId: string, sentAt: Date = new Date()): FormData {
  const target = { doiTuong: 'SiteDiary', doiTuongId: diaryId };
  if (!photo.nguonAnh || !photo.maThietBi) {
    const form = evidenceForm(blob, photo.ten, target, null);
    if (photo.thoiDiemChup) form.append('thoiDiemChup', photo.thoiDiemChup);
    if (photo.viDo && photo.kinhDo) {
      form.append('viDo', photo.viDo);
      form.append('kinhDo', photo.kinhDo);
    }
    return form;
  }
  const meta: CaptureMeta = {
    nguonAnh: photo.nguonAnh,
    maBamThietBi: photo.maBamThietBi ?? null,
    thoiDiemChup: photo.thoiDiemChup ?? sentAt.toISOString(),
    viDo: photo.viDo,
    kinhDo: photo.kinhDo,
    doChinhXacViTri: photo.doChinhXacViTri ?? null,
    maThietBi: photo.maThietBi,
    chupKhiMatMang: Boolean(photo.choMang),
  };
  return evidenceForm(blob, photo.ten, target, meta, { sentAt, queued: photo.choMang });
}

/**
 * TRONG_MAY: đang soạn, chưa bấm lưu (không tự gửi) · CHO_GUI: đã bấm lưu, chờ gửi · XUNG_DOT: máy chủ đã có bản khác,
 * chờ người lập chọn · LOI: máy chủ từ chối (ví dụ thiếu trường bắt buộc), cần sửa rồi lưu lại.
 * GD-24b: KHONG_CON_TREN_MAY_CHU — nháp gắn với một nhật ký mà máy chủ không còn (ví dụ đã bấm "Xóa nháp" ở trang chi tiết).
 * Không tự gửi nữa; người lập chọn "Tạo lại từ nháp" (gửi thành nhật ký mới) hoặc "Bỏ nháp".
 */
export type DraftStatus = 'TRONG_MAY' | 'CHO_GUI' | 'XUNG_DOT' | 'LOI' | 'KHONG_CON_TREN_MAY_CHU';

/** GD-24b: lời báo khi máy chủ không còn nhật ký mà nháp đang gắn. */
export const MISSING_ON_SERVER_TEXT =
  'Nhật ký này không còn trên máy chủ (có thể đã bị xóa ở trang chi tiết). Nội dung trong máy vẫn giữ nguyên: bấm "Tạo lại từ nháp" để gửi thành nhật ký mới, hoặc "Bỏ nháp" nếu không cần nữa.';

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
  | { khoaDongBo: string; ketQua: 'KHONG_CON_TREN_MAY_CHU' }
  | { khoaDongBo: string; ketQua: 'KHAC_NGUOI' }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.nhat-ky-nhap';

/** GD-24b: lời báo khi mã đăng nhập đang dùng không phải của người lập nháp. */
export const OTHER_ACCOUNT_TEXT =
  'Trình duyệt đang đăng nhập bằng tài khoản khác với người lập nháp, nên nháp được giữ trong máy và chưa gửi. Hãy đăng xuất, đăng nhập lại đúng tài khoản người lập rồi gửi.';

/**
 * GD-24b: người dùng của mã đăng nhập hiện tại (trường `sub` trong phần đầu mã do máy chủ cấp). Không đọc được thì null
 * (không chặn). Chỉ để máy khách không gửi nháp của người này bằng mã của người khác; máy chủ vẫn kiểm quyền như cũ.
 */
export function tokenUserId(token: string | null = getToken()): string | null {
  if (!token) return null;
  try {
    const part = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(decodeURIComponent(escape(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))))) as { sub?: unknown };
    return typeof json.sub === 'string' ? json.sub : null;
  } catch {
    return null;
  }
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
   * GD-24b: máy chủ không còn nhật ký của nháp — gửi lại nội dung trong máy thành nhật ký MỚI (cùng khóa đồng bộ, khóa cũ đã
   * được giải phóng khi nhật ký bị xóa). Ảnh đã gửi vào nhật ký cũ được gửi lại vào nhật ký mới (ảnh vẫn còn trong máy).
   */
  recreate(syncKey: string): string | null {
    const draft = this.get(syncKey);
    if (!draft) return null;
    // Khóa đồng bộ mới: khóa cũ có thể còn gắn với nhật ký mà người lập không thấy (ví dụ tạo nhầm bằng mã người khác).
    const fresh = newSyncKey();
    this.writeAll([
      ...this.readAll().filter((d) => d.khoaDongBo !== syncKey),
      { ...draft, khoaDongBo: fresh, nhatKyId: null, daGhiNoiDung: false, nhatKyTrungId: null, trangThai: 'CHO_GUI', loi: null, anh: draft.anh.map((p) => ({ ...p, daGui: false })), capNhatLuc: new Date().toISOString() },
    ]);
    return fresh;
  }

  /**
   * GD-24b: nháp "máy chủ chưa nhận" (LOI) đang gắn mã nhật ký — hỏi lại máy chủ; không còn thì chuyển sang trạng thái
   * KHONG_CON_TREN_MAY_CHU để người lập thấy nút tạo lại, bỏ nháp. Dùng cho nháp đã kẹt từ bản cũ ("Không tìm thấy nhật ký.").
   */
  async recheckBound(ownerId: string): Promise<void> {
    if (tokenUserId() && tokenUserId() !== ownerId) return;
    for (const draft of this.list(ownerId).filter((d) => d.trangThai === 'LOI' && d.nhatKyId)) {
      if ((await this.isMissingOnServer(draft.nhatKyId!)) === true) this.patch(draft.khoaDongBo, { trangThai: 'KHONG_CON_TREN_MAY_CHU', loi: MISSING_ON_SERVER_TEXT });
    }
  }

  /** GD-24b: nhật ký trên máy chủ vừa bị người lập xóa — bỏ các nháp trong máy đang gắn với nó, để không kẹt lại nháp mồ côi. */
  async forgetServerDiary(diaryId: string): Promise<void> {
    for (const draft of this.readAll().filter((d) => d.nhatKyId === diaryId || d.nhatKyTrungId === diaryId)) await this.remove(draft.khoaDongBo);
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
    // GD-24b (Zalo 17/12): thẻ khác đăng nhập người khác thì mã dùng chung có thể đã đổi — không gửi nháp của người lập bằng mã
    // người khác (máy chủ sẽ báo "Không tìm thấy nhật ký." hoặc ghi nhầm người). Giữ nguyên trong hàng đợi, báo rõ.
    const tokenUser = tokenUserId();
    if (tokenUser && tokenUser !== ownerId) return waiting.map((d) => ({ khoaDongBo: d.khoaDongBo, ketQua: 'KHAC_NGUOI' as const }));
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
      // GD-24b: chưa có mã nhật ký trên máy chủ thì luôn tạo (hoặc lấy lại theo khóa đồng bộ), dù nháp có cờ "đã ghi nội dung".
      if (!draft.daGhiNoiDung || !draft.nhatKyId) {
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
        if (blob) await api.upload('/tep', draftPhotoForm(blob, photo, diaryId));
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
        // M22-6b: ảnh chưa gửi được đánh dấu chờ mạng để máy chủ xét "gửi muộn" theo giờ chụp gốc.
        const current = this.get(key);
        if (current?.anh.some((p) => !p.daGui && !p.choMang)) this.patch(key, { anh: current.anh.map((p) => (p.daGui ? p : { ...p, choMang: true })) });
        return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      }
      // Hết phiên đăng nhập: giữ nguyên, đăng nhập lại rồi gửi tiếp.
      if (error.status === 401) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      // GD-24b: 404 khi ghi vào nhật ký đã có mã: hỏi lại máy chủ. Không còn thật thì đánh dấu riêng để người lập chọn tạo lại
      // hoặc bỏ, không báo "Không tìm thấy nhật ký." rồi kẹt mãi.
      const boundId = this.get(key)?.nhatKyId ?? draft.nhatKyId;
      if (error.status === 404 && boundId) {
        const gone = await this.isMissingOnServer(boundId);
        if (gone === null) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
        if (gone) {
          this.patch(key, { trangThai: 'KHONG_CON_TREN_MAY_CHU', loi: MISSING_ON_SERVER_TEXT });
          return { khoaDongBo: key, ketQua: 'KHONG_CON_TREN_MAY_CHU' };
        }
      }
      const existingId = error.body && typeof error.body === 'object' ? (error.body as { nhatKyDaCoId?: unknown }).nhatKyDaCoId : undefined;
      if (error.status === 409 && typeof existingId === 'string') {
        this.patch(key, { trangThai: 'XUNG_DOT', nhatKyTrungId: existingId, loi: null });
        return { khoaDongBo: key, ketQua: 'XUNG_DOT', nhatKyTrungId: existingId };
      }
      this.patch(key, { trangThai: 'LOI', loi: error.message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: error.message };
    }
  }

  /** true: máy chủ không còn nhật ký này · false: vẫn còn · null: không hỏi được (mất mạng, hết phiên). */
  private async isMissingOnServer(diaryId: string): Promise<boolean | null> {
    try {
      await api.get(`/nhat-ky/${diaryId}`);
      return false;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 401) return null;
      return error.status === 404;
    }
  }
}

/** GD-24b: nháp cần người lập xem lại (máy chủ chưa nhận, trùng, mất trên máy chủ) — không tự gửi nhưng không được coi là "không có gì". */
export function needsAttention(draft: DiaryDraft): boolean {
  return draft.trangThai === 'LOI' || draft.trangThai === 'XUNG_DOT' || draft.trangThai === 'KHONG_CON_TREN_MAY_CHU';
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

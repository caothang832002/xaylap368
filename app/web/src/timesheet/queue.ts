// M13-3 (docs/49 mục 4.1, 6.1; kiểm thử 4): hàng đợi nháp thẻ chấm công lưu trong máy — dùng lại cách làm và kho lưu của hàng đợi
// nhật ký (M2-3): nội dung lưu localStorage (hỏng thì giữ trong bộ nhớ của phiên), tự gửi khi có mạng (startAutoSync của nhật ký).
// - Mỗi nháp có khóa đồng bộ do máy sinh: gửi lại bao nhiêu lần máy chủ cũng chỉ có một thẻ (M13-2 trả lại thẻ đã có).
// - Xung đột (tổ đã có thẻ cho ngày, ca đó): GIỮ CẢ HAI BẢN, đánh dấu để người lập chọn.
// - Mất mạng giữa chừng: giữ nguyên trong hàng đợi, lần sau gửi tiếp từ bước dang dở.
// - Đính chính thẻ đã duyệt cũng đi qua hàng đợi này (máy chủ tạo thẻ mới chờ duyệt, cùng cơ chế khóa đồng bộ).
// Nháp gắn với người lập: dùng chung điện thoại thì không gửi nhầm nháp của người khác.
import { api, ApiError } from '../api';
import { defaultStore, type KeyValueStore } from '../diary/queue';
import type { Shift } from '../diary/model';
import { toTimesheetPayload, type TimesheetContent } from './model';

/** TRONG_MAY: đang soạn · CHO_GUI: đã bấm lưu, chờ gửi · XUNG_DOT: tổ đã có thẻ khác · LOI: máy chủ từ chối, cần sửa rồi lưu lại. */
export type TimesheetDraftStatus = 'TRONG_MAY' | 'CHO_GUI' | 'XUNG_DOT' | 'LOI';

export interface TimesheetDraft {
  khoaDongBo: string;
  nguoiLapId: string;
  duAnId: string;
  ngay: string;
  ca: Shift;
  toDoiId: string;
  tenToDoi: string | null;
  noiDung: TimesheetContent;
  trangThai: TimesheetDraftStatus;
  /** Ghi nội dung xong thì gửi duyệt luôn. */
  guiDuyet: boolean;
  /** Thẻ tương ứng trên máy chủ (đã tạo ở lần gửi trước, hoặc đang sửa nháp có sẵn). */
  theId: string | null;
  daGhiNoiDung: boolean;
  /** Đính chính: mã thẻ đã duyệt bị đính chính và lý do. */
  dinhChinhChoId: string | null;
  lyDoDinhChinh: string;
  /** Xung đột: thẻ đã có trên máy chủ cho cùng tổ, ngày, ca. */
  theTrungId: string | null;
  loi: string | null;
  capNhatLuc: string;
}

export type TimesheetSyncOutcome =
  | { khoaDongBo: string; ketQua: 'DA_GUI'; theId: string }
  | { khoaDongBo: string; ketQua: 'CHO_MANG' }
  | { khoaDongBo: string; ketQua: 'XUNG_DOT'; theTrungId: string }
  | { khoaDongBo: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.cham-cong-nhap';

export class TimesheetQueue {
  private listeners = new Set<() => void>();
  private running: Promise<TimesheetSyncOutcome[]> | null = null;

  constructor(private readonly store: KeyValueStore = defaultStore()) {}

  private readAll(): TimesheetDraft[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as TimesheetDraft[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(drafts: TimesheetDraft[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(drafts));
    this.listeners.forEach((l) => l());
  }

  list(ownerId: string, projectId?: string): TimesheetDraft[] {
    return this.readAll()
      .filter((d) => d.nguoiLapId === ownerId && (!projectId || d.duAnId === projectId))
      .sort((a, b) => b.capNhatLuc.localeCompare(a.capNhatLuc));
  }

  get(syncKey: string): TimesheetDraft | null {
    return this.readAll().find((d) => d.khoaDongBo === syncKey) ?? null;
  }

  save(draft: TimesheetDraft): void {
    const next = { ...draft, capNhatLuc: new Date().toISOString() };
    this.writeAll([...this.readAll().filter((d) => d.khoaDongBo !== draft.khoaDongBo), next]);
  }

  private patch(syncKey: string, change: Partial<TimesheetDraft>): TimesheetDraft | null {
    const all = this.readAll();
    const current = all.find((d) => d.khoaDongBo === syncKey);
    if (!current) return null;
    const next = { ...current, ...change };
    this.writeAll(all.map((d) => (d.khoaDongBo === syncKey ? next : d)));
    return next;
  }

  remove(syncKey: string): void {
    this.writeAll(this.readAll().filter((d) => d.khoaDongBo !== syncKey));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Xung đột, giữ BẢN TRONG MÁY: lần gửi tới ghi nội dung trong máy vào thẻ đã có (máy chủ chỉ nhận khi thẻ đó còn là nháp của mình). */
  keepLocal(syncKey: string): void {
    const draft = this.get(syncKey);
    if (!draft?.theTrungId) return;
    this.patch(syncKey, { theId: draft.theTrungId, theTrungId: null, daGhiNoiDung: false, trangThai: 'CHO_GUI', loi: null });
  }

  /** Xung đột, giữ BẢN TRÊN MÁY CHỦ: bỏ bản trong máy. */
  keepServer(syncKey: string): void {
    this.remove(syncKey);
  }

  /** Gửi các nháp đang chờ của một người lập. Mất mạng thì dừng, giữ nguyên hàng đợi. Hai lần gọi chồng nhau dùng chung một lượt. */
  sync(ownerId: string): Promise<TimesheetSyncOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<TimesheetSyncOutcome[]> {
    const outcomes: TimesheetSyncOutcome[] = [];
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

  private async syncOne(initial: TimesheetDraft): Promise<TimesheetSyncOutcome> {
    const key = initial.khoaDongBo;
    let draft = initial;
    let payload: Record<string, unknown>;
    try {
      payload = toTimesheetPayload(draft.noiDung);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Nháp có ô sai dạng.';
      this.patch(key, { trangThai: 'LOI', loi: message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: message };
    }
    try {
      if (draft.dinhChinhChoId && !draft.theId) {
        // Đính chính: máy chủ tạo thẻ mới ở trạng thái chờ duyệt; gửi lại cùng khóa thì trả thẻ đã tạo.
        const created = await api.post<{ id: string }>(`/cham-cong/${draft.dinhChinhChoId}/dinh-chinh`, { khoaDongBo: key, lyDo: draft.lyDoDinhChinh, ...payload });
        this.remove(key);
        return { khoaDongBo: key, ketQua: 'DA_GUI', theId: created.id };
      }
      if (!draft.daGhiNoiDung) {
        if (draft.theId) {
          await api.put(`/cham-cong/${draft.theId}`, payload);
        } else {
          const created = await api.post<{ id: string; daCo?: boolean; trangThai: string }>(`/du-an/${draft.duAnId}/cham-cong`, { khoaDongBo: key, ngay: draft.ngay, ca: draft.ca, toDoiId: draft.toDoiId, ...payload });
          draft = this.patch(key, { theId: created.id }) ?? draft;
          // Lần gửi trước đã tới máy chủ (mất mạng trước khi nhận trả lời): ghi lại nội dung mới nhất nếu còn sửa được.
          if (created.daCo && (created.trangThai === 'NHAP' || created.trangThai === 'TU_CHOI')) await api.put(`/cham-cong/${created.id}`, payload);
        }
        draft = this.patch(key, { daGhiNoiDung: true }) ?? draft;
      }
      const sheetId = draft.theId!;
      if (draft.guiDuyet) {
        try {
          await api.post(`/cham-cong/${sheetId}/gui-duyet`);
        } catch (error) {
          // 409 ở bước này: thẻ đã chờ duyệt hoặc đã duyệt, tức lần gửi trước đã tới nơi.
          if (!(error instanceof ApiError && error.status === 409)) throw error;
        }
      }
      this.remove(key);
      return { khoaDongBo: key, ketQua: 'DA_GUI', theId: sheetId };
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 401) return { khoaDongBo: key, ketQua: 'CHO_MANG' };
      const existingId = error.body && typeof error.body === 'object' ? (error.body as { theDaCoId?: unknown }).theDaCoId : undefined;
      if (error.status === 409 && typeof existingId === 'string') {
        this.patch(key, { trangThai: 'XUNG_DOT', theTrungId: existingId, loi: null });
        return { khoaDongBo: key, ketQua: 'XUNG_DOT', theTrungId: existingId };
      }
      const message = error.message; // đã gồm chi tiết lỗi theo dòng của máy chủ
      this.patch(key, { trangThai: 'LOI', loi: message });
      return { khoaDongBo: key, ketQua: 'LOI', thongBao: message };
    }
  }
}

/** Hàng đợi dùng chung của ứng dụng. */
export const timesheetQueue = new TimesheetQueue();

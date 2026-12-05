// M30-10 (docs/63 mục 6.6, kiểm thử số 15 phần cuộc họp): nháp biên bản lưu trong máy khi mất mạng.
// Dùng lại hạ tầng hàng đợi nhật ký (defaultStore, KeyValueStore, startAutoSync). Mỗi người, mỗi cuộc họp giữ một nháp.
// Mất mạng hoặc hết phiên (401): giữ trong hàng đợi. Máy chủ từ chối (400/403/409): đánh dấu LOI. Phát hành không xếp hàng.
import { api, ApiError } from '../api';
import { defaultStore, startAutoSync, type KeyValueStore } from '../diary/queue';
import type { MinutesApiBody } from './meeting';

export const OFFLINE_MINUTES_NOTE = 'Đang mất mạng — đã lưu nháp biên bản trong máy. Sẽ tự gửi khi có mạng.';

export type MinutesDraftStatus = 'CHO_GUI' | 'LOI';

export interface MinutesLocalDraft {
  cuocHopId: string;
  nguoiLapId: string;
  than: MinutesApiBody;
  trangThai: MinutesDraftStatus;
  loi: string | null;
  capNhatLuc: string;
}

export type MinutesSyncOutcome =
  | { cuocHopId: string; ketQua: 'DA_GUI' }
  | { cuocHopId: string; ketQua: 'CHO_MANG' }
  | { cuocHopId: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.bien-ban-hop-nhap';

export class MeetingMinutesQueue {
  private listeners = new Set<() => void>();
  private running: Promise<MinutesSyncOutcome[]> | null = null;

  constructor(private readonly store: KeyValueStore = defaultStore()) {}

  private readAll(): MinutesLocalDraft[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as MinutesLocalDraft[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(drafts: MinutesLocalDraft[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(drafts));
    this.listeners.forEach((listener) => listener());
  }

  list(ownerId: string): MinutesLocalDraft[] {
    return this.readAll()
      .filter((draft) => draft.nguoiLapId === ownerId)
      .sort((a, b) => b.capNhatLuc.localeCompare(a.capNhatLuc));
  }

  get(ownerId: string, meetingId: string): MinutesLocalDraft | null {
    return this.readAll().find((draft) => draft.nguoiLapId === ownerId && draft.cuocHopId === meetingId) ?? null;
  }

  save(draft: Omit<MinutesLocalDraft, 'trangThai' | 'loi' | 'capNhatLuc'>): MinutesLocalDraft {
    const next: MinutesLocalDraft = { ...draft, trangThai: 'CHO_GUI', loi: null, capNhatLuc: new Date().toISOString() };
    const rest = this.readAll().filter((row) => !(row.nguoiLapId === draft.nguoiLapId && row.cuocHopId === draft.cuocHopId));
    this.writeAll([...rest, next]);
    return next;
  }

  private patch(ownerId: string, meetingId: string, change: Partial<MinutesLocalDraft>): MinutesLocalDraft | null {
    const all = this.readAll();
    const current = all.find((draft) => draft.nguoiLapId === ownerId && draft.cuocHopId === meetingId);
    if (!current) return null;
    const next = { ...current, ...change };
    this.writeAll(all.map((draft) => (draft.nguoiLapId === ownerId && draft.cuocHopId === meetingId ? next : draft)));
    return next;
  }

  remove(ownerId: string, meetingId: string): void {
    this.writeAll(this.readAll().filter((draft) => !(draft.nguoiLapId === ownerId && draft.cuocHopId === meetingId)));
  }

  retry(ownerId: string, meetingId: string): void {
    this.patch(ownerId, meetingId, { trangThai: 'CHO_GUI', loi: null });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  sync(ownerId: string): Promise<MinutesSyncOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<MinutesSyncOutcome[]> {
    const outcomes: MinutesSyncOutcome[] = [];
    const waiting = this.list(ownerId).filter((draft) => draft.trangThai === 'CHO_GUI').reverse();
    let offline = false;
    for (const draft of waiting) {
      if (offline) {
        outcomes.push({ cuocHopId: draft.cuocHopId, ketQua: 'CHO_MANG' });
        continue;
      }
      const outcome = await this.syncOne(draft);
      if (outcome.ketQua === 'CHO_MANG') offline = true;
      outcomes.push(outcome);
    }
    return outcomes;
  }

  private async syncOne(draft: MinutesLocalDraft): Promise<MinutesSyncOutcome> {
    try {
      await api.put(`/cuoc-hop/${draft.cuocHopId}/bien-ban`, draft.than);
      this.remove(draft.nguoiLapId, draft.cuocHopId);
      return { cuocHopId: draft.cuocHopId, ketQua: 'DA_GUI' };
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 401) return { cuocHopId: draft.cuocHopId, ketQua: 'CHO_MANG' };
      this.patch(draft.nguoiLapId, draft.cuocHopId, { trangThai: 'LOI', loi: error.message });
      return { cuocHopId: draft.cuocHopId, ketQua: 'LOI', thongBao: error.message };
    }
  }
}

export const meetingMinutesQueue = new MeetingMinutesQueue();

export function startMeetingAutoSync(
  queue: MeetingMinutesQueue,
  ownerId: string,
  onResult?: (outcomes: MinutesSyncOutcome[]) => void,
): () => void {
  return startAutoSync(queue, ownerId, onResult);
}

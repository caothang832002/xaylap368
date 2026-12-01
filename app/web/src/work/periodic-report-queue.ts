// M20-5 (docs/53 mục 4.7, 6.2; kiểm thử 15 phần báo cáo): hàng đợi nháp báo cáo định kỳ lưu trong máy khi mất mạng.
// Dùng lại hạ tầng hàng đợi của nhật ký (defaultStore, KeyValueStore, startAutoSync trong diary/queue.ts):
// - Mỗi người lập, mỗi kỳ báo cáo giữ đúng một nháp trong máy (localStorage), tự gửi khi có mạng.
// - Nếu người lập bấm "Nộp báo cáo" lúc mất mạng thì đánh dấu `nopKhiCoMang = true`, khi có mạng sẽ gọi /nop; còn lại gọi PUT lưu nháp.
// - Mất mạng hoặc hết phiên (401): giữ nguyên trong hàng đợi; máy chủ từ chối (400/403/409): đánh dấu LOI kèm lý do để người lập sửa.
import { api, ApiError } from '../api';
import { defaultStore, startAutoSync, type KeyValueStore } from '../diary/queue';
import type { PlanItemPayload } from './periodic-report-model';

export type PeriodicReportDraftStatus = 'CHO_GUI' | 'LOI';

export interface PeriodicReportLocalDraft {
  baoCaoId: string;
  nguoiLapId: string;
  tenMau: string;
  maKy: string;
  noiDungVietTay: Record<string, string>;
  keHoachKySau: PlanItemPayload[];
  nopKhiCoMang: boolean;
  trangThai: PeriodicReportDraftStatus;
  loi: string | null;
  capNhatLuc: string;
}

export type PeriodicReportSyncOutcome =
  | { baoCaoId: string; ketQua: 'DA_GUI'; daNop: boolean }
  | { baoCaoId: string; ketQua: 'CHO_MANG' }
  | { baoCaoId: string; ketQua: 'LOI'; thongBao: string };

const STORAGE_KEY = 'xaylap368.bao-cao-dinh-ky-nhap';

export class PeriodicReportQueue {
  private listeners = new Set<() => void>();
  private running: Promise<PeriodicReportSyncOutcome[]> | null = null;

  constructor(private readonly store: KeyValueStore = defaultStore()) {}

  private readAll(): PeriodicReportLocalDraft[] {
    try {
      const raw = this.store.getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as PeriodicReportLocalDraft[]) : [];
    } catch {
      return [];
    }
  }

  private writeAll(drafts: PeriodicReportLocalDraft[]): void {
    this.store.setItem(STORAGE_KEY, JSON.stringify(drafts));
    this.listeners.forEach((l) => l());
  }

  list(ownerId: string): PeriodicReportLocalDraft[] {
    return this.readAll()
      .filter((d) => d.nguoiLapId === ownerId)
      .sort((a, b) => b.capNhatLuc.localeCompare(a.capNhatLuc));
  }

  get(ownerId: string, reportId: string): PeriodicReportLocalDraft | null {
    return this.readAll().find((d) => d.nguoiLapId === ownerId && d.baoCaoId === reportId) ?? null;
  }

  save(draft: Omit<PeriodicReportLocalDraft, 'trangThai' | 'loi' | 'capNhatLuc'>): PeriodicReportLocalDraft {
    const next: PeriodicReportLocalDraft = {
      ...draft,
      trangThai: 'CHO_GUI',
      loi: null,
      capNhatLuc: new Date().toISOString(),
    };
    const rest = this.readAll().filter((d) => !(d.nguoiLapId === draft.nguoiLapId && d.baoCaoId === draft.baoCaoId));
    this.writeAll([...rest, next]);
    return next;
  }

  private patch(ownerId: string, reportId: string, change: Partial<PeriodicReportLocalDraft>): PeriodicReportLocalDraft | null {
    const all = this.readAll();
    const current = all.find((d) => d.nguoiLapId === ownerId && d.baoCaoId === reportId);
    if (!current) return null;
    const next = { ...current, ...change };
    this.writeAll(all.map((d) => (d.nguoiLapId === ownerId && d.baoCaoId === reportId ? next : d)));
    return next;
  }

  remove(ownerId: string, reportId: string): void {
    this.writeAll(this.readAll().filter((d) => !(d.nguoiLapId === ownerId && d.baoCaoId === reportId)));
  }

  retry(ownerId: string, reportId: string): void {
    this.patch(ownerId, reportId, { trangThai: 'CHO_GUI', loi: null });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  sync(ownerId: string): Promise<PeriodicReportSyncOutcome[]> {
    if (!this.running) {
      this.running = this.syncAll(ownerId).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async syncAll(ownerId: string): Promise<PeriodicReportSyncOutcome[]> {
    const outcomes: PeriodicReportSyncOutcome[] = [];
    const waiting = this.list(ownerId)
      .filter((d) => d.trangThai === 'CHO_GUI')
      .reverse();
    let offline = false;
    for (const draft of waiting) {
      if (offline) {
        outcomes.push({ baoCaoId: draft.baoCaoId, ketQua: 'CHO_MANG' });
        continue;
      }
      const outcome = await this.syncOne(draft);
      if (outcome.ketQua === 'CHO_MANG') offline = true;
      outcomes.push(outcome);
    }
    return outcomes;
  }

  private async syncOne(draft: PeriodicReportLocalDraft): Promise<PeriodicReportSyncOutcome> {
    const payload = {
      noiDungVietTay: draft.noiDungVietTay,
      keHoachKySau: draft.keHoachKySau,
    };
    try {
      if (draft.nopKhiCoMang) {
        await api.post(`/bao-cao-dinh-ky/${draft.baoCaoId}/nop`, payload);
      } else {
        await api.put(`/bao-cao-dinh-ky/${draft.baoCaoId}`, payload);
      }
      this.remove(draft.nguoiLapId, draft.baoCaoId);
      return { baoCaoId: draft.baoCaoId, ketQua: 'DA_GUI', daNop: draft.nopKhiCoMang };
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 401) {
        return { baoCaoId: draft.baoCaoId, ketQua: 'CHO_MANG' };
      }
      this.patch(draft.nguoiLapId, draft.baoCaoId, { trangThai: 'LOI', loi: error.message });
      return { baoCaoId: draft.baoCaoId, ketQua: 'LOI', thongBao: error.message };
    }
  }
}

export const periodicReportQueue = new PeriodicReportQueue();

export function startPeriodicReportAutoSync(
  queue: PeriodicReportQueue,
  ownerId: string,
  onResult?: (outcomes: PeriodicReportSyncOutcome[]) => void,
): () => void {
  return startAutoSync(queue, ownerId, onResult);
}

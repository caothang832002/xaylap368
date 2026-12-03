// M29-7 (docs/62 mục 4.5, kiểm thử 7 số 2): hàng đợi tin khi sóng yếu.
// Cùng cách nhật ký: khóa tin do máy sinh (clientMessageId), ảnh/tệp trong IndexedDB, gắn với người đang đăng nhập.
// Gửi lại giãn dần 5 giây, 15, 60, 300. Máy chủ từ chối thì dừng tin đó (không gửi được) nhưng các tin sau vẫn gửi.
import { api, ApiError } from '../api';
import { chatFileStore, chatTextStore, memoryPhotoStore, memoryTextStore, type PhotoStore, type TextStore } from '../offline/store';

/** Giãn dần sau mỗi lần không kết nối được (docs/62 mục 4.5). */
export const CHAT_RETRY_MS = [5_000, 15_000, 60_000, 300_000] as const;

export const RECENT_MESSAGE_LIMIT = 50;
export const RECENT_CONVERSATION_LIMIT = 30;

const QUEUE_KEY = 'hang-doi';
const RECENT_KEY = 'gan-day';
const LIST_KEY = 'danh-sach';

export type ChatQueueStatus = 'CHO_GUI' | 'KHONG_GUI_DUOC';
export type ChatQueueKind = 'VAN_BAN' | 'TEP' | 'VI_TRI';

export interface ChatQueued {
  clientMessageId: string;
  ownerId: string;
  conversationId: string;
  kind: ChatQueueKind;
  noiDung: string | null;
  traLoiId: string | null;
  nhac: string[];
  nhacTatCa: boolean;
  viDo: string | null;
  kinhDo: string | null;
  doChinhXac: number | null;
  nhan: string | null;
  tepKhoa: string | null;
  tenTep: string | null;
  loaiTep: string | null;
  banSao: string;
  soanLuc: string;
  trangThai: ChatQueueStatus;
  loi: string | null;
  soLanThu: number;
  thuLaiLuc: string | null;
  thuTu: number;
}

export type ChatSyncOutcome =
  | { clientMessageId: string; ketQua: 'DA_GUI' }
  | { clientMessageId: string; ketQua: 'CHO_MANG' }
  | { clientMessageId: string; ketQua: 'KHONG_GUI_DUOC'; thongBao: string };

export type ChatSender = (item: ChatQueued, file: Blob | null) => Promise<void>;

export interface RecentThread {
  conversationId: string;
  luuLuc: string;
  tin: unknown[];
}

export function retryDelayMs(attempts: number): number {
  const index = Math.min(CHAT_RETRY_MS.length, Math.max(1, Math.trunc(attempts))) - 1;
  return CHAT_RETRY_MS[index] ?? CHAT_RETRY_MS[CHAT_RETRY_MS.length - 1]!;
}

function isHold(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!(error instanceof ApiError)) return true;
  return error.status === 401;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isQueued(value: unknown): value is ChatQueued {
  const row = asRecord(value);
  return row != null && typeof row.clientMessageId === 'string' && typeof row.ownerId === 'string' && typeof row.thuTu === 'number';
}

export async function defaultChatSender(item: ChatQueued, file: Blob | null): Promise<void> {
  if (item.kind === 'TEP') {
    if (!file) throw new ApiError(400, 'Thiếu tệp trong máy.', null);
    const form = new FormData();
    form.set('tep', file, item.tenTep ?? 'tep');
    form.set('clientMessageId', item.clientMessageId);
    form.set('soanLuc', item.soanLuc);
    form.set('guiKhiMatMang', 'true');
    if (item.noiDung) form.set('noiDung', item.noiDung);
    await api.upload(`/lien-lac/cuoc-tro-chuyen/${item.conversationId}/tep`, form);
    return;
  }
  const body: Record<string, unknown> = {
    clientMessageId: item.clientMessageId,
    soanLuc: item.soanLuc,
    guiKhiMatMang: true,
  };
  if (item.kind === 'VI_TRI') {
    body.loai = 'VI_TRI';
    body.viDo = item.viDo;
    body.kinhDo = item.kinhDo;
    if (item.nhan) body.nhan = item.nhan;
    if (item.doChinhXac != null) body.doChinhXac = item.doChinhXac;
    if (item.noiDung) body.noiDung = item.noiDung;
  } else {
    body.noiDung = item.noiDung;
    if (item.nhac.length) body.nhac = item.nhac;
    if (item.nhacTatCa) body.nhacTatCa = true;
    if (item.traLoiId) body.traLoiId = item.traLoiId;
  }
  await api.post(`/lien-lac/cuoc-tro-chuyen/${item.conversationId}/tin`, body);
}

export class ChatQueue {
  private listeners = new Set<() => void>();
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly text: TextStore = chatTextStore(),
    readonly files: PhotoStore = chatFileStore(),
    private readonly send: ChatSender = defaultChatSender,
  ) {}

  private async readAll(): Promise<ChatQueued[]> {
    try {
      const raw = await this.text.get(QUEUE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isQueued) : [];
    } catch {
      return [];
    }
  }

  private async writeAll(rows: ChatQueued[]): Promise<void> {
    await this.text.set(QUEUE_KEY, JSON.stringify(rows));
    this.listeners.forEach((listener) => listener());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Tin trong máy của một người, theo thứ tự soạn. */
  async list(ownerId: string): Promise<ChatQueued[]> {
    const rows = await this.readAll();
    return rows.filter((row) => row.ownerId === ownerId).sort((a, b) => a.thuTu - b.thuTu);
  }

  async enqueue(input: Omit<ChatQueued, 'trangThai' | 'loi' | 'soLanThu' | 'thuLaiLuc' | 'thuTu'> & { blob?: Blob | null }): Promise<ChatQueued> {
    const all = await this.readAll();
    const thuTu = all.reduce((max, row) => Math.max(max, row.thuTu), 0) + 1;
    if (input.blob && input.tepKhoa) await this.files.put(input.tepKhoa, input.blob);
    const row: ChatQueued = {
      clientMessageId: input.clientMessageId,
      ownerId: input.ownerId,
      conversationId: input.conversationId,
      kind: input.kind,
      noiDung: input.noiDung,
      traLoiId: input.traLoiId,
      nhac: input.nhac,
      nhacTatCa: input.nhacTatCa,
      viDo: input.viDo,
      kinhDo: input.kinhDo,
      doChinhXac: input.doChinhXac,
      nhan: input.nhan,
      tepKhoa: input.tepKhoa,
      tenTep: input.tenTep,
      loaiTep: input.loaiTep,
      banSao: input.banSao,
      soanLuc: input.soanLuc,
      trangThai: 'CHO_GUI',
      loi: null,
      soLanThu: 0,
      thuLaiLuc: null,
      thuTu,
    };
    await this.writeAll([...all.filter((item) => item.clientMessageId !== row.clientMessageId), row]);
    return row;
  }

  private async patch(clientMessageId: string, change: Partial<ChatQueued>): Promise<void> {
    const all = await this.readAll();
    await this.writeAll(all.map((row) => (row.clientMessageId === clientMessageId ? { ...row, ...change } : row)));
  }

  async remove(clientMessageId: string): Promise<void> {
    const all = await this.readAll();
    const row = all.find((item) => item.clientMessageId === clientMessageId);
    await this.writeAll(all.filter((item) => item.clientMessageId !== clientMessageId));
    if (row?.tepKhoa) await this.files.remove(row.tepKhoa).catch(() => undefined);
  }

  /**
   * Gửi các tin CHO_GUI của đúng người đang đăng nhập, theo thứ tự soạn.
   * Mất mạng thì dừng phần còn lại. Máy chủ từ chối một tin thì tin đó thành KHONG_GUI_DUOC, các tin sau vẫn gửi.
   */
  sync(ownerId: string, now = new Date()): Promise<ChatSyncOutcome[]> {
    const job = this.tail.then(() => this.syncAll(ownerId, now));
    this.tail = job.then(() => undefined, () => undefined);
    return job;
  }

  /** Xóa hàng đợi và bản nhớ trong máy. Bài kiểm thử gọi trước mỗi ca. */
  async clear(): Promise<void> {
    await this.writeAll([]);
    await this.text.set(RECENT_KEY, JSON.stringify({ threads: [] }));
    await this.text.set(LIST_KEY, JSON.stringify([]));
  }

  private async syncAll(ownerId: string, now: Date): Promise<ChatSyncOutcome[]> {
    const outcomes: ChatSyncOutcome[] = [];
    const waiting = (await this.list(ownerId)).filter((row) => row.trangThai === 'CHO_GUI');
    let blocked = false;
    for (const item of waiting) {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const retryAt = item.thuLaiLuc ? new Date(item.thuLaiLuc).getTime() : 0;
      const waitingRetry = Number.isFinite(retryAt) && retryAt > now.getTime();
      if (blocked || waitingRetry || offline) {
        blocked = true;
        outcomes.push({ clientMessageId: item.clientMessageId, ketQua: 'CHO_MANG' });
        continue;
      }
      const outcome = await this.syncOne(item, now);
      if (outcome.ketQua === 'CHO_MANG') blocked = true;
      outcomes.push(outcome);
    }
    return outcomes;
  }

  private async syncOne(item: ChatQueued, now: Date): Promise<ChatSyncOutcome> {
    try {
      const file = item.tepKhoa ? await this.files.get(item.tepKhoa) : null;
      await this.send(item, file);
      await this.remove(item.clientMessageId);
      return { clientMessageId: item.clientMessageId, ketQua: 'DA_GUI' };
    } catch (error) {
      if (isHold(error)) {
        const soLanThu = item.soLanThu + 1;
        await this.patch(item.clientMessageId, { soLanThu, thuLaiLuc: new Date(now.getTime() + retryDelayMs(soLanThu)).toISOString(), trangThai: 'CHO_GUI', loi: null });
        return { clientMessageId: item.clientMessageId, ketQua: 'CHO_MANG' };
      }
      const message = error instanceof Error ? error.message : 'Máy chủ từ chối.';
      await this.patch(item.clientMessageId, { trangThai: 'KHONG_GUI_DUOC', loi: message });
      return { clientMessageId: item.clientMessageId, ketQua: 'KHONG_GUI_DUOC', thongBao: message };
    }
  }

  async remember(ownerId: string, conversationId: string, messages: unknown[], detail?: unknown): Promise<void> {
    const current = await this.readRecent();
    const others = current.filter((row) => row.ownerId !== ownerId);
    const mine = current.filter((row) => row.ownerId === ownerId && row.conversationId !== conversationId);
    const mineNext = [...mine, {
      ownerId,
      conversationId,
      luuLuc: new Date().toISOString(),
      tin: messages.slice(-RECENT_MESSAGE_LIMIT),
      chiTiet: detail,
    }].slice(-RECENT_CONVERSATION_LIMIT);
    await this.text.set(RECENT_KEY, JSON.stringify({ threads: [...others, ...mineNext] }));
  }

  async recall(ownerId: string, conversationId: string): Promise<unknown[]> {
    const row = (await this.readRecent()).find((item) => item.ownerId === ownerId && item.conversationId === conversationId);
    return row ? row.tin.slice(-RECENT_MESSAGE_LIMIT) : [];
  }

  async recallDetail(ownerId: string, conversationId: string): Promise<unknown | null> {
    const row = (await this.readRecent()).find((item) => item.ownerId === ownerId && item.conversationId === conversationId);
    return row?.chiTiet ?? null;
  }

  private async readRecent(): Promise<RecentStored[]> {
    try {
      const raw = await this.text.get(RECENT_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      const threads = asRecord(parsed)?.threads;
      if (!Array.isArray(threads)) return [];
      return threads.filter((row): row is RecentStored => {
        const item = asRecord(row);
        return item != null && typeof item.ownerId === 'string' && typeof item.conversationId === 'string' && Array.isArray(item.tin);
      });
    } catch {
      return [];
    }
  }

  async rememberList(ownerId: string, rows: unknown[]): Promise<void> {
    const all = await this.readLists();
    const next = [...all.filter((row) => row.ownerId !== ownerId), { ownerId, cuoc: rows }];
    await this.text.set(LIST_KEY, JSON.stringify(next));
  }

  async recallList(ownerId: string): Promise<unknown[]> {
    const row = (await this.readLists()).find((item) => item.ownerId === ownerId);
    return row?.cuoc ?? [];
  }

  private async readLists(): Promise<{ ownerId: string; cuoc: unknown[] }[]> {
    try {
      const raw = await this.text.get(LIST_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((row): row is { ownerId: string; cuoc: unknown[] } => {
        const item = asRecord(row);
        return item != null && typeof item.ownerId === 'string' && Array.isArray(item.cuoc);
      });
    } catch {
      return [];
    }
  }
}

interface RecentStored {
  ownerId: string;
  conversationId: string;
  luuLuc?: string;
  tin: unknown[];
  chiTiet?: unknown;
}

interface RecentFile {
  threads: RecentStored[];
}

/** Hàng đợi dùng chung của ứng dụng. Bài kiểm thử truyền kho bộ nhớ riêng. */
export const chatQueue = new ChatQueue();

export function emptyQueue(send: ChatSender = defaultChatSender): ChatQueue {
  return new ChatQueue(memoryTextStore(), memoryPhotoStore(), send);
}

/**
 * Tự gửi khi có mạng, rồi hẹn lần sau theo giờ giãn dần của tin đang chờ.
 * Trả về hàm dừng.
 */
export function startChatAutoSync(queue: ChatQueue, ownerId: string, onDone?: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const arm = async () => {
    if (stopped) return;
    if (timer != null) clearTimeout(timer);
    timer = null;
    const rows = await queue.list(ownerId);
    const now = Date.now();
    const next = rows
      .filter((row) => row.trangThai === 'CHO_GUI' && row.thuLaiLuc)
      .map((row) => new Date(row.thuLaiLuc as string).getTime())
      .filter((time) => Number.isFinite(time) && time > now)
      .sort((a, b) => a - b)[0];
    if (next == null || stopped) return;
    timer = setTimeout(() => void run(), Math.max(0, next - Date.now()));
  };
  const run = async () => {
    if (stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await arm();
      return;
    }
    await queue.sync(ownerId);
    onDone?.();
    await arm();
  };
  const onOnline = () => void run();
  const onQueued = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void run();
  };
  const stopListen = queue.subscribe(onQueued);
  window.addEventListener('online', onOnline);
  void run();
  return () => {
    stopped = true;
    stopListen();
    window.removeEventListener('online', onOnline);
    if (timer != null) clearTimeout(timer);
  };
}

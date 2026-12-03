// M29-4 (docs/62 mục 4.4, 4.8): nhật ký sự kiện và bộ đẩy trong tiến trình.
// Sự kiện ghi trong cùng giao dịch với tin hoặc thành viên (con trỏ bigint tăng đơn điệu).
// Đẩy chạy sau khi giao dịch đã commit. Máy khách nhớ con trỏ: mất kênh thì hỏi
// GET /lien-lac/cap-nhat, rồi gửi THEO_DOI với con trỏ đó — không bỏ sót tin.
// Đường hầm Cloudflare: tài liệu nhà cung cấp nói là có WebSocket, chưa thử trên máy thật.
// Khi kênh đứt, máy khách hỏi lại mỗi HOI_LAI_GIAY giây.
import { BadRequestException } from '@nestjs/common';
import { WebSocket } from 'ws';
import type { UserContext } from '../access/user-context.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { ChatRealtimeKind } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/** Máy khách hỏi lại đường dẫn cập nhật sau từng này giây khi WebSocket đứt. */
export const HOI_LAI_GIAY = 15;

const PAGE_CAP = 50;
const CURSOR_TEXT = /^\d{1,18}$/;

export function parseChatCursor(raw: string | undefined | null): bigint {
  if (raw == null || raw === '') return 0n;
  if (!CURSOR_TEXT.test(raw)) throw new BadRequestException('Con trỏ không hợp lệ.');
  return BigInt(raw);
}

export interface SuKienKenh {
  conTro: string;
  loai: string;
  cuocTroChuyenId: string;
  luc: Date;
  tin?: unknown;
  daXem?: { nguoiId: string; hoTen: string; docDen: number };
  thanhVien?: { nguoiId: string; hoTen: string; vaiTro: string; nguon: string; daRoi: boolean };
  cuocGoi?: { phienId: string; trangThai: string };
  ghiAm?: { phienId: string; bat: boolean };
}

export interface TrangCapNhat {
  conTro: string;
  hoiLaiGiay: number;
  thayDoi: SuKienKenh[];
  conTrang: boolean;
}

export type BoDocSuKien = (prisma: PrismaService, me: UserContext, after: bigint) => Promise<TrangCapNhat>;

let reader: BoDocSuKien | null = null;

/** chat.service gắn hàm đọc sau khi nạp mô-đun, để tệp này không nhập ngược chat.service. */
export function ganBoDocSuKien(fn: BoDocSuKien): void {
  reader = fn;
}

export async function ghiSuKienLienLac(
  tx: Prisma.TransactionClient,
  input: {
    kind: ChatRealtimeKind;
    conversationId: string;
    userId: string | null;
    payload: Prisma.InputJsonValue;
    at: Date;
  },
): Promise<void> {
  // Khóa theo giao dịch trước khi lấy con trỏ: giao dịch sau chỉ lấy được con trỏ khi giao dịch trước
  // đã ghi xong, nên con trỏ tăng đúng thứ tự commit. Không có khóa này, hai giao dịch song song có thể
  // commit lệch thứ tự và máy khách đã đi qua con trỏ lớn hơn sẽ sót sự kiện con trỏ nhỏ (docs/62 mục 4.4).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lien-lac-con-tro-m29'))`;
  await tx.chatRealtimeEvent.create({
    data: {
      kind: input.kind,
      conversationId: input.conversationId,
      userId: input.userId,
      payload: input.payload,
      createdAt: input.at,
    },
  });
}

export async function ghiThanhVien(
  tx: Prisma.TransactionClient,
  conversationId: string,
  userId: string,
  vaiTro: string,
  nguon: string,
  daRoi: boolean,
  at: Date,
): Promise<void> {
  await ghiSuKienLienLac(tx, {
    kind: 'THANH_VIEN',
    conversationId,
    userId,
    payload: { nguoiId: userId, vaiTro, nguon, daRoi },
    at,
  });
}

/** Việc M29-9 và M29-11 gọi hàm này trong giao dịch của cuộc gọi hoặc ghi âm. */
export async function ghiSuKienCuocGoi(
  tx: Prisma.TransactionClient,
  input: {
    kind: 'CUOC_GOI_DEN' | 'CUOC_GOI_KET_THUC' | 'GHI_AM_BAT_DAU' | 'GHI_AM_DUNG';
    conversationId: string;
    userId: string | null;
    phienId: string;
    trangThai?: string;
    bat?: boolean;
    at: Date;
  },
): Promise<void> {
  const recording = input.kind === 'GHI_AM_BAT_DAU' || input.kind === 'GHI_AM_DUNG';
  const payload: Prisma.InputJsonValue = recording
    ? { phienId: input.phienId, bat: input.bat === true }
    : { phienId: input.phienId, trangThai: input.trangThai ?? '' };
  await ghiSuKienLienLac(tx, {
    kind: input.kind,
    conversationId: input.conversationId,
    userId: input.userId,
    payload,
    at: input.at,
  });
}

interface Kenh {
  ws: WebSocket;
  user: UserContext;
  cursor: bigint;
  live: boolean;
  generation: number;
  chain: Promise<void>;
}

const kenhTheoSocket = new Map<WebSocket, Kenh>();

export function guiKenh(ws: WebSocket, body: unknown): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  let text: string;
  try {
    text = JSON.stringify(body, (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value));
  } catch {
    return;
  }
  ws.send(text);
}

export function moKenh(ws: WebSocket & { user?: UserContext }, user: UserContext): void {
  ws.user = user;
  kenhTheoSocket.set(ws, { ws, user, cursor: 0n, live: false, generation: 0, chain: Promise.resolve() });
}

/** Cuộc người dùng đang mở trên kênh này. M29-5 không đẩy khi còn dòng này, kể cả tin nhắc tên. */
const dangMoTheoSocket = new Map<WebSocket, { userId: string; conversationId: string }>();

export function ghiDangMo(ws: WebSocket, userId: string, conversationId: string): void {
  if (!kenhTheoSocket.has(ws)) return;
  dangMoTheoSocket.set(ws, { userId, conversationId });
}

export function xoaDangMo(ws: WebSocket): void {
  dangMoTheoSocket.delete(ws);
}

export function nguoiDangMoCuoc(userId: string, conversationId: string): boolean {
  for (const row of dangMoTheoSocket.values()) {
    if (row.userId === userId && row.conversationId === conversationId) return true;
  }
  return false;
}

export function dongKenh(ws: WebSocket): void {
  kenhTheoSocket.delete(ws);
  dangMoTheoSocket.delete(ws);
}

function enqueue(row: Kenh, job: () => Promise<void>): void {
  row.chain = row.chain.then(job, job).then(() => undefined, () => undefined);
}

async function batKip(row: Kenh, prisma: PrismaService, generation: number): Promise<void> {
  if (!reader || !row.live || row.generation !== generation) return;
  let cursor = row.cursor;
  for (let page = 0; page < PAGE_CAP; page += 1) {
    if (row.generation !== generation || !kenhTheoSocket.has(row.ws)) return;
    const loaded = await reader(prisma, row.user, cursor);
    if (row.generation !== generation || !kenhTheoSocket.has(row.ws)) return;
    for (const change of loaded.thayDoi) guiKenh(row.ws, change);
    let next: bigint;
    try {
      next = BigInt(loaded.conTro);
    } catch {
      return;
    }
    if (next < cursor || (next === cursor && loaded.conTrang)) return;
    cursor = next;
    if (row.generation !== generation) return;
    row.cursor = next;
    if (!loaded.conTrang) return;
  }
}

/** Bắt đầu nhận. `sau` là con trỏ đã thấy; máy chủ gửi phần sau đó rồi mới đẩy tin mới. */
export function theoDoiKenh(ws: WebSocket, sau: bigint, prisma: PrismaService): void {
  const row = kenhTheoSocket.get(ws);
  if (!row) return;
  row.cursor = sau;
  row.live = true;
  row.generation += 1;
  const generation = row.generation;
  enqueue(row, () => batKip(row, prisma, generation));
}

/** Gọi sau khi giao dịch ghi sự kiện đã commit. Ổ đang theo dõi mới được bắt kịp. */
export function phatSuKienLienLac(prisma: PrismaService): void {
  for (const row of kenhTheoSocket.values()) {
    if (!row.live) continue;
    const generation = row.generation;
    enqueue(row, () => batKip(row, prisma, generation));
  }
}

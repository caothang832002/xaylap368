// M29-4 (docs/62 mục 4.4, 4.8): kênh WebSocket /api/lien-lac/kenh.
// Xác thực bằng cùng mã đăng nhập: tiêu đề Authorization Bearer, hoặc ?ma= khi trình duyệt không đặt được tiêu đề.
// Không ghi nhật ký mã trên query. Tài khoản ngoài chỉ vào khi dự án bật nhắn tin (M29-9); tắt thì đóng 4403.
// Đường hầm Cloudflare: tài liệu nhà cung cấp nói là có WebSocket, chưa thử trên máy thật.
// Khi kênh đứt, máy khách hỏi GET /lien-lac/cap-nhat mỗi 15 giây, rồi THEO_DOI từ con trỏ vừa nhận.
import { Injectable } from '@nestjs/common';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { WebSocketGateway } from '@nestjs/websockets';
import type { IncomingMessage } from 'node:http';
import { WebSocket, type RawData } from 'ws';
import { externalChatEnabled } from '../access/external-access.js';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { loadUserContext } from '../auth/auth.guard.js';
import { verifyToken } from '../auth/token.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NOT_IN_CONVERSATION, mayReadConversation } from './chat.service.js';
import { HOI_LAI_GIAY, dongKenh, ghiDangMo, guiKenh, moKenh, parseChatCursor, theoDoiKenh, xoaDangMo } from './chat-realtime.js';

const FRAME_MAX = 8 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUA_DANG_NHAP = 'Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.';
const TAI_KHOAN_NGOAI = 'Tài khoản ngoài không được dùng chức năng này.';
const KHONG_CO_QUYEN = 'Bạn không có quyền nhắn tin.';

type AuthedSocket = WebSocket & { user?: UserContext };

function tokenFromUpgrade(request: IncomingMessage): string | null {
  const header = request.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value === 'string' && value.startsWith('Bearer ')) {
    const token = value.slice(7).trim();
    return token || null;
  }
  try {
    const ma = new URL(request.url ?? '', 'http://127.0.0.1').searchParams.get('ma');
    return ma && ma.length > 0 ? ma : null;
  } catch {
    return null;
  }
}

function frameText(data: RawData): string | null {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (Array.isArray(data) && data.every((part) => Buffer.isBuffer(part))) return Buffer.concat(data).toString('utf8');
  return null;
}

function readCursor(value: unknown): bigint {
  if (value == null || value === '') return 0n;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('cursor');
    return parseChatCursor(String(value));
  }
  if (typeof value === 'string') return parseChatCursor(value);
  throw new Error('cursor');
}

function loi(ws: WebSocket, ma: number, thongBao: string): void {
  guiKenh(ws, { loai: 'LOI', ma, thongBao });
}

@Injectable()
@WebSocketGateway({ path: '/api/lien-lac/kenh' })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(private readonly prisma: PrismaService) {}

  handleConnection(client: WebSocket, request: IncomingMessage): void {
    void this.authenticate(client, request);
  }

  handleDisconnect(client: WebSocket): void {
    dongKenh(client);
  }

  private async authenticate(client: WebSocket, request: IncomingMessage): Promise<void> {
    try {
      const payload = verifyToken(tokenFromUpgrade(request) ?? '');
      if (!payload) {
        client.close(4401, CHUA_DANG_NHAP);
        return;
      }
      const user = await loadUserContext(this.prisma, payload.sub);
      if (client.readyState !== WebSocket.OPEN) return;
      if (!user) {
        client.close(4401, CHUA_DANG_NHAP);
        return;
      }
      if (user.external) {
        if (!externalChatEnabled(user)) {
          client.close(4403, TAI_KHOAN_NGOAI);
          return;
        }
      } else if (!canAnywhere(user, 'LIEN_LAC_DUNG')) {
        client.close(4403, KHONG_CO_QUYEN);
        return;
      }
      if (client.readyState !== WebSocket.OPEN) return;
      moKenh(client, user);
      client.on('message', (data, isBinary) => {
        void this.onFrame(client, data, isBinary);
      });
      guiKenh(client, { loai: 'SAN_SANG', hoiLaiGiay: HOI_LAI_GIAY });
    } catch {
      if (client.readyState === WebSocket.OPEN) client.close(4401, CHUA_DANG_NHAP);
    }
  }

  private async onFrame(client: WebSocket, data: RawData, isBinary: boolean): Promise<void> {
    if (client.readyState !== WebSocket.OPEN) return;
    if (isBinary) {
      loi(client, 400, 'Khung tin không hợp lệ.');
      return;
    }
    const text = frameText(data);
    if (text == null || Buffer.byteLength(text) > FRAME_MAX) {
      loi(client, 400, text == null ? 'Khung tin không hợp lệ.' : 'Khung tin quá lớn.');
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      loi(client, 400, 'Khung tin không hợp lệ.');
      return;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      loi(client, 400, 'Khung tin không hợp lệ.');
      return;
    }
    const kind = (body as { loai?: unknown }).loai;
    if (kind === 'THEO_DOI') {
      try {
        theoDoiKenh(client, readCursor((body as { sau?: unknown }).sau), this.prisma);
      } catch {
        loi(client, 400, 'Con trỏ không hợp lệ.');
      }
      return;
    }
    if (kind === 'MO_CUOC') {
      const id = (body as { cuocTroChuyenId?: unknown }).cuocTroChuyenId;
      if (typeof id !== 'string' || !UUID.test(id)) {
        loi(client, 400, 'Mã cuộc trò chuyện không hợp lệ.');
        return;
      }
      const user = (client as AuthedSocket).user;
      if (!user) {
        loi(client, 400, 'Khung tin không hợp lệ.');
        return;
      }
      try {
        const allowed = await mayReadConversation(this.prisma, user, id);
        if (!allowed) {
          loi(client, 403, NOT_IN_CONVERSATION);
          return;
        }
      } catch {
        loi(client, 400, 'Khung tin không hợp lệ.');
        return;
      }
      ghiDangMo(client, user.userId, id);
      guiKenh(client, { loai: 'MO_CUOC', cuocTroChuyenId: id });
      return;
    }
    if (kind === 'DONG_CUOC') {
      xoaDangMo(client);
      guiKenh(client, { loai: 'DONG_CUOC' });
      return;
    }
    loi(client, 400, 'Loại khung tin không hợp lệ.');
  }
}

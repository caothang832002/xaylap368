// M29-6 dùng kênh M29-4 (docs/62 mục 4.4): WebSocket /api/lien-lac/kenh, dự phòng hỏi mỗi 15 giây.
// Bộ kiểm thử không mở socket thật (không có máy chủ kênh, dễ treo tiến trình).

import type { ChatMessage } from './model';

/** Khớp HOI_LAI_GIAY của máy chủ. */
export const LIVE_POLL_MS = 15_000;

export interface LiveSeen {
  nguoiId: string;
  hoTen: string;
  docDen: number;
}

export interface LiveFrame {
  loai: string;
  conTro?: string;
  cuocTroChuyenId?: string;
  hoiLaiGiay?: number;
  tin?: ChatMessage;
  daXem?: LiveSeen;
}

export function liveSocketAvailable(): boolean {
  if (typeof WebSocket !== 'function') return false;
  // Bộ kiểm thử đặt VITEST. Không mở socket thật: jsdom không có máy chủ kênh, tiến trình dễ treo.
  const env = (globalThis as { process?: { env?: { VITEST?: string } } }).process?.env?.VITEST;
  if (env) return false;
  return true;
}

export function parseLiveFrame(raw: string): LiveFrame | null {
  try {
    const body = JSON.parse(raw) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const loai = (body as { loai?: unknown }).loai;
    if (typeof loai !== 'string' || !loai) return null;
    return body as LiveFrame;
  } catch {
    return null;
  }
}

export function chatSocketUrl(token: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/lien-lac/kenh?ma=${encodeURIComponent(token)}`;
}

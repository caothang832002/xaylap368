// GY-0020b (phiếu góp ý mở lại 22/12): người thử để tab mở nhiều ngày nên vẫn chạy giao diện cũ sau khi demo lên bản mới — máy chủ đã trả
// biên bản nghiệm thu mà màn hình cũ không biết hiện. Địa chỉ dùng dấu # nên bấm sang trang khác không tải lại mã.
// Cách làm: lúc đóng gói ghi /phien-ban.json (tên tệp mã, kiểu dáng chính, có mã băm — vite.config.ts). Trang đang mở so tên đó với tệp mình
// đang chạy; khác nhau là có bản mới. Có bản mới thì hiện một dòng kèm nút "Tải lại", và tự tải lại ở lần chuyển trang kế tiếp (lúc đó
// nội dung trang cũ đằng nào cũng đã rời), trừ khi đang mất mạng, đang gửi dữ liệu, đang mở hộp thoại hoặc cuộc gọi.
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchHealth, pendingWrites } from '../api';

export const VERSION_PATH = '/phien-ban.json';
const CHECK_EVERY_MS = 5 * 60_000;
const MIN_GAP_MS = 60_000;
const RELOADED_KEY = 'xaylap368.da-tai-lai-ban';

/** Tệp mã, kiểu dáng chính trang này đang chạy (bản chạy thử dev không có → không kiểm). */
export function runningAssets(doc: Document = document): string[] {
  const out: string[] = [];
  doc.querySelectorAll<HTMLElement>('script[src], link[rel="stylesheet"][href]').forEach((el) => {
    const path = (el.getAttribute('src') ?? el.getAttribute('href') ?? '').replace(/^https?:\/\/[^/]+/, '');
    if (path.startsWith('/assets/')) out.push(path);
  });
  return out;
}

/** Tên bản mới nếu bản trên máy chủ khác bản đang chạy; null khi giống nhau hoặc không đọc được. */
export function newerVersion(body: unknown, running: readonly string[]): string | null {
  const files = (body as { tep?: unknown } | null)?.tep;
  if (!Array.isArray(files) || files.length === 0 || running.length === 0) return null;
  const names = files.filter((f): f is string => typeof f === 'string');
  return names.some((name) => !running.includes(name)) ? names.join('|') : null;
}

function alreadyReloadedFor(version: string): boolean {
  try {
    return sessionStorage.getItem(RELOADED_KEY) === version;
  } catch {
    return true; // Không nhớ được thì không tự tải lại, tránh tải lại mãi; nút "Tải lại" vẫn dùng được.
  }
}

/** Được tự tải lại lúc này không. */
export function mayAutoReload(version: string): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (pendingWrites() > 0) return false;
  if (document.querySelector('[role="dialog"], dialog[open]')) return false;
  return !alreadyReloadedFor(version);
}

export function useNewVersion(routeKey: string, reload: () => void = () => window.location.reload()): { version: string | null; reloadNow: () => void } {
  const [version, setVersion] = useState<string | null>(null);
  const lastCheck = useRef(0);
  const lastRoute = useRef(routeKey);

  const check = useCallback(async () => {
    const running = runningAssets();
    if (running.length === 0 || document.visibilityState === 'hidden' || Date.now() - lastCheck.current < MIN_GAP_MS) return;
    lastCheck.current = Date.now();
    try {
      const res = await fetch(VERSION_PATH, { cache: 'no-store' });
      if (res.ok) setVersion(newerVersion(await res.json(), running));
    } catch {
      // Mất mạng hoặc máy chủ đang đổi bản: lần sau kiểm lại.
    }
  }, []);

  useEffect(() => {
    void check();
    const run = () => void check();
    const timer = window.setInterval(run, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [check]);

  const reloadNow = useCallback(() => {
    try {
      if (version) sessionStorage.setItem(RELOADED_KEY, version);
    } catch {
      // Không nhớ được thì thôi, người dùng đã chủ động bấm.
    }
    reload();
  }, [version, reload]);

  useEffect(() => {
    if (lastRoute.current === routeKey) return;
    lastRoute.current = routeKey;
    if (!version) {
      void check();
      return;
    }
    if (!mayAutoReload(version)) return;
    // Máy chủ khởi động chậm hơn trang vài chục giây lúc đổi bản: chờ trả lời được rồi mới tải lại.
    let cancelled = false;
    fetchHealth().then(() => {
      if (!cancelled && mayAutoReload(version)) reloadNow();
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [routeKey, version, check, reloadNow]);

  return { version, reloadNow };
}

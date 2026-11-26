// Giả lập máy chủ cho bài kiểm thử giao diện: ghép đường dẫn API với dữ liệu trả về.
import { vi } from 'vitest';

export type Handler = (init: RequestInit | undefined, url: string) => { status?: number; body: unknown } | undefined;

export function mockServer(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body });
    const key = Object.keys(routes).find((k) => {
      const [m, path] = k.includes(' ') ? k.split(' ') : ['GET', k];
      return m === method && (url === path || url.startsWith(`${path}?`) || (path.endsWith('*') && url.startsWith(path.slice(0, -1))));
    });
    const route = key ? routes[key] : undefined;
    const result = typeof route === 'function' ? (route as Handler)(init, url) : route === undefined ? undefined : { body: route };
    const status = result?.status ?? (result ? 200 : 404);
    const text = JSON.stringify(result?.body ?? { message: 'Không tìm thấy dữ liệu.' });
    return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

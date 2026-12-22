// GY-0020b (phiếu góp ý GY-0020 mở lại 22/12): tab mở lâu ngày chạy giao diện cũ sau khi demo lên bản mới. Trang phải tự biết có bản mới,
// hiện dòng báo, tự tải lại khi chuyển trang; không tải lại khi mất mạng, đang gửi dữ liệu, đang mở hộp thoại; không tải lại lặp mãi.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../app/web/src/api';
import { newerVersion, runningAssets, useNewVersion, VERSION_PATH } from '../../app/web/src/ux/new-version';

const OLD = ['/assets/index-cu.js', '/assets/index-cu.css'];
const NEW = ['/assets/index-moi.js', '/assets/index-cu.css'];
let served: string[] = OLD;
let releaseWrite: (() => void) | null = null;

beforeEach(() => {
  served = OLD;
  sessionStorage.clear();
  document.head.innerHTML = `<script type="module" src="${OLD[0]}"></script><link rel="stylesheet" href="${OLD[1]}"><link rel="modulepreload" href="/assets/khac.js">`;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === VERSION_PATH) return new Response(JSON.stringify({ tep: served }), { status: 200 });
    if (init?.method === 'POST') await new Promise<void>((resolve) => { releaseWrite = resolve; });
    return new Response('{"trangThai":"tot"}', { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = (reload = vi.fn()) => ({ reload, ...renderHook(({ page }) => useNewVersion(page, reload), { initialProps: { page: 'hom-nay' } }) });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

describe('GY-0020b: nhận bản mới', () => {
  it('so tên tệp: giống thì thôi, khác mã hoặc kiểu dáng thì có bản mới; nội dung lạ thì bỏ qua', () => {
    expect(runningAssets()).toEqual(OLD);
    expect(newerVersion({ tep: OLD }, OLD)).toBeNull();
    expect(newerVersion({ tep: NEW }, OLD)).toBe(NEW.join('|'));
    expect(newerVersion('<html>', OLD)).toBeNull();
    expect(newerVersion({ tep: NEW }, [])).toBeNull();
  });

  it('cùng bản: không báo, chuyển trang không tải lại', async () => {
    const h = open();
    await settle();
    h.rerender({ page: 'tim-ho-so' });
    await settle();
    expect(h.result.current.version).toBeNull();
    expect(h.reload).not.toHaveBeenCalled();
  });

  it('có bản mới: báo ngay, đứng yên không tải lại; chuyển trang thì tải lại đúng một lần cho bản đó', async () => {
    served = NEW;
    const h = open();
    await waitFor(() => expect(h.result.current.version).not.toBeNull());
    expect(h.reload).not.toHaveBeenCalled();
    h.rerender({ page: 'tim-ho-so' });
    await waitFor(() => expect(h.reload).toHaveBeenCalledTimes(1));
    h.rerender({ page: 'du-an' });
    await settle();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  it('đang mở hộp thoại, đang gửi dữ liệu hoặc mất mạng thì không tự tải lại', async () => {
    served = NEW;
    const h = open();
    await waitFor(() => expect(h.result.current.version).not.toBeNull());
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="hop"></div>');
    h.rerender({ page: 'a' });
    await settle();
    document.getElementById('hop')!.remove();
    const sending = api.post('/thu', {});
    await waitFor(() => expect(releaseWrite).not.toBeNull());
    h.rerender({ page: 'b' });
    await settle();
    releaseWrite!();
    await sending;
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    h.rerender({ page: 'c' });
    await settle();
    expect(h.reload).not.toHaveBeenCalled();
    online.mockRestore();
    h.rerender({ page: 'd' });
    await waitFor(() => expect(h.reload).toHaveBeenCalledTimes(1));
  });

  it('service worker không giữ /phien-ban.json', () => {
    expect(readFileSync('app/web/public/sw.js', 'utf8')).toContain("url.pathname === '/phien-ban.json') return;");
  });
});

// Việc GD-25d (góp ý GY-0010 mở lại, 18/12/2026): trên điện thoại, mất mạng rồi vuốt tải lại trang (hoặc đóng app mở lại) thì cả trang
// báo "Chưa kiểm tra được quyền của bạn" vì "tôi là ai" (/api/toi) chỉ lấy từ mạng; ô dự án trên thanh trên hiện "Chưa có dự án".
// Nay: mỗi lần tải /api/toi thành công thì lưu một bản trong máy gắn với đúng tài khoản của mã đăng nhập; mất mạng thì dùng bản đó
// (kèm dải báo "Đang dùng thông tin lưu lúc … vì mất mạng") để mở trang lập nhật ký, chọn lại đúng dự án đang làm.
// Lỗi máy chủ thật (503 khi có mạng) vẫn chặn như KT-VT-10. Khác tài khoản không dùng bản lưu của người khác. Đăng xuất xóa bản lưu.
// Quyền ở bản lưu chỉ để hiển thị và lưu nháp trong máy; mọi thứ gửi lên máy chủ vẫn được máy chủ kiểm quyền. Dữ liệu giả lập.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { cachedGet, primeCache } from '../../app/web/src/diary/cache';
import { clearSavedMe, loadSavedMe, saveMe } from '../../app/web/src/offline/me-cache';
import { mockServer } from './helpers';

const healthy = async () => ({ trangThai: 'ok' as const, coSoDuLieu: 'ok' as const, thoiDiem: '' });
const tokenOf = (sub: string) => `${btoa(JSON.stringify({ sub, exp: 9999999999 })).replace(/=+$/, '')}.chu-ky-gia`;
const KY_THUAT = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const DU_AN = [
  { id: 'p0', code: 'GLC-KHAC', name: 'Dự án khác giả lập' },
  { id: 'p1', code: 'GLC-NA-01', name: 'Cầu giả lập' },
];

let online = true;
let toiDown = false;
function server() {
  const routes: Record<string, unknown> = {
    '/api/toi': () => (toiDown ? { status: 503, body: { message: 'Máy chủ đang bận.' } } : { body: KY_THUAT }),
    '/api/du-an': DU_AN,
    '/api/nhac-han': { muc: [] },
  };
  const wrapped: Record<string, unknown> = {};
  for (const [key, route] of Object.entries(routes)) {
    wrapped[key] = (init: RequestInit | undefined, url: string) => {
      if (!online) throw new TypeError('Failed to fetch');
      return typeof route === 'function' ? (route as (i: unknown, u: string) => unknown)(init, url) : { body: route };
    };
  }
  // Đường dẫn khác: mất mạng thì lỗi mạng, có mạng thì 404 (mockServer mặc định).
  wrapped['/api/*'] = () => {
    if (!online) throw new TypeError('Failed to fetch');
    return { status: 404, body: { message: 'Không tìm thấy dữ liệu.' } };
  };
  return mockServer(wrapped);
}

/** Lúc còn mạng: mở app một lần (đăng nhập sẵn), để app lưu "tôi là ai" và danh sách dự án. */
async function openOnceOnline() {
  online = true;
  server();
  window.location.hash = '#/du-an/p1/nhat-ky';
  const view = render(<App loadHealth={healthy} />);
  await waitFor(() => expect(loadSavedMe()).not.toBeNull());
  await waitFor(() => expect(screen.getByRole('option', { name: /GLC-NA-01/ })).toBeInTheDocument());
  view.unmount();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setToken(tokenOf('u1'));
  online = true;
  toiDown = false;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  window.location.hash = '';
});

describe('GD-25d: "tôi là ai" lưu trong máy cho lúc mất mạng', () => {
  it('mất mạng rồi tải lại trang lập nhật ký: mở form, có dải báo dùng thông tin lưu, ô dự án chọn lại đúng dự án đang làm', async () => {
    await openOnceOnline();
    // Tải lại trang khi đang chế độ máy bay.
    online = false;
    server();
    window.location.hash = '#/du-an/p1/nhat-ky/lap';
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText(/Đang dùng thông tin tài khoản lưu lúc .+ vì mất mạng/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Lưu nháp' })).toBeInTheDocument();
    expect(screen.queryByText('Chưa kiểm tra được quyền của bạn')).not.toBeInTheDocument();
    const select = screen.getByLabelText('Dự án đang làm') as HTMLSelectElement;
    expect(select.value).toBe('p1');
    expect(screen.queryByRole('option', { name: 'Chưa có dự án' })).not.toBeInTheDocument();
  });

  it('có mạng trở lại thì tự hỏi lại máy chủ và bỏ dải báo, form không bị đóng', async () => {
    await openOnceOnline();
    online = false;
    server();
    window.location.hash = '#/du-an/p1/nhat-ky/lap';
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText(/vì mất mạng/)).toBeInTheDocument();
    online = true;
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(screen.queryByText(/vì mất mạng/)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Lưu nháp' })).toBeInTheDocument();
  });

  it('lỗi máy chủ thật (503 khi có mạng) vẫn chặn trang lập như KT-VT-10, dù trong máy có bản lưu', async () => {
    await openOnceOnline();
    toiDown = true;
    server();
    window.location.hash = '#/du-an/p1/nhat-ky/lap';
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText('Chưa kiểm tra được quyền của bạn')).toBeInTheDocument();
    expect(screen.queryByText(/vì mất mạng/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).not.toBeInTheDocument();
  });

  it('mất mạng nhưng chưa từng có bản lưu: vẫn chặn và cho thử lại như trước', async () => {
    online = false;
    server();
    window.location.hash = '#/du-an/p1/nhat-ky/lap';
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText('Chưa kiểm tra được quyền của bạn')).toBeInTheDocument();
  });

  it('thẻ đang đăng nhập tài khoản khác: không dùng bản lưu của người trước', async () => {
    await openOnceOnline();
    setToken(tokenOf('u2'));
    expect(loadSavedMe()).toBeNull();
    online = false;
    server();
    window.location.hash = '#/du-an/p1/nhat-ky/lap';
    render(<App loadHealth={healthy} />);
    expect(await screen.findByText('Chưa kiểm tra được quyền của bạn')).toBeInTheDocument();
    expect(screen.queryByText(/vì mất mạng/)).not.toBeInTheDocument();
    // Kho danh mục cũ (không gắn tài khoản) cũng không trả "tôi là ai" của người khác cho form.
    primeCache('/toi', KY_THUAT);
    await expect(cachedGet('/toi')).rejects.toThrow();
  });

  it('bản lưu ghi sai người (mã người dùng khác với mã đăng nhập) thì bỏ qua', () => {
    saveMe({ ...KY_THUAT, id: 'u9' });
    expect(loadSavedMe()).toBeNull();
    saveMe(KY_THUAT);
    expect(loadSavedMe()?.me).toMatchObject({ id: 'u1' });
    clearSavedMe();
    expect(loadSavedMe()).toBeNull();
  });

  it('đăng xuất xóa bản lưu của tài khoản đó', async () => {
    online = true;
    server();
    window.location.hash = '#/du-an/p1/nhat-ky';
    render(<App loadHealth={healthy} />);
    await waitFor(() => expect(loadSavedMe()).not.toBeNull());
    fireEvent.click(screen.getAllByRole('button', { name: /Đăng xuất/ })[0]);
    await waitFor(() => expect(screen.queryByLabelText('Dự án đang làm')).not.toBeInTheDocument());
    setToken(tokenOf('u1'));
    expect(loadSavedMe()).toBeNull();
    expect(Object.keys(localStorage).filter((k) => k.startsWith('xaylap368.toi-ngoai-tuyen'))).toEqual([]);
  });
});

describe('GD-25d: vỏ ứng dụng mở được khi mất mạng và cài được lên màn hình chính', () => {
  const fileOf = (path: string) => resolve(process.cwd(), 'app/web', path);
  const read = (path: string) => readFileSync(fileOf(path), 'utf8');

  it('service worker: trang vẫn ưu tiên mạng; giữ kèm tệp mã, kiểu dáng, phông của trang; tìm bản giữ bỏ qua Vary', () => {
    const sw = read('public/sw.js');
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toMatch(/fetch\(request\)\s*\.then/); // mạng trước cho trang: bản mới lên demo là nhận ngay
    expect(sw).toContain('keepShell');
    expect(sw).toContain('assetsOf(html)');
    expect(sw).toContain('.woff2');
    expect(sw).toContain('caches.match(request, { ignoreVary: true })');
    expect(sw).toContain("caches.match('/', { ignoreSearch: true })");
    expect(sw).toContain("startsWith('/api/')"); // vẫn không giữ dữ liệu nghiệp vụ
  });

  it('manifest: chạy dạng ứng dụng, mở từ "/", có biểu tượng PNG 192 và 512; iPhone có apple-touch-icon PNG', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { start_url: string; scope: string; display: string; icons: { src: string; sizes: string; type: string }[] };
    expect(manifest).toMatchObject({ start_url: '/', scope: '/', display: 'standalone' });
    expect(manifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }), expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', type: 'image/png' })]));
    expect(readFileSync(fileOf('public/icon-512.png')).subarray(1, 4).toString()).toBe('PNG');
    expect(read('index.html')).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
  });
});

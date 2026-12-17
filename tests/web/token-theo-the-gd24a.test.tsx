// Việc GD-24a (Zalo nhóm Xây lắp 368, 17/12 — mục 2, 3): hai thẻ trình duyệt cùng mở phần mềm, thẻ A đăng nhập chỉ huy trưởng
// (cht.na01), thẻ B sau đó đăng nhập kỹ thuật hiện trường (kt.na01). Mã thông báo cũ để chung trong localStorage nên thẻ A vẫn ghi
// "Tạ Văn Phúc — Chỉ huy trưởng" nhưng mọi yêu cầu đi bằng mã của kt.na01: máy chủ từ chối xác nhận nhật ký (cần NHAT_KY_XAC_NHAN)
// và che giá trị sản lượng (SAN_LUONG_XEM). Ngược lại hàng đợi nháp của kt.na01 gửi bằng mã của cht.na01 thì máy chủ báo
// "Không tìm thấy nhật ký" (nháp chỉ người lập thấy). Mỗi thẻ phải gửi đúng mã của người đang hiện trên thẻ đó.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, getToken, setToken, setUnauthorizedHandler } from '../../app/web/src/api';

const KEY = 'xaylap368.token';

/** Thẻ khác ghi localStorage: trình duyệt đổi kho chung rồi báo sự kiện `storage` cho các thẻ còn lại. */
function otherTabWrites(value: string | null) {
  const oldValue = localStorage.getItem(KEY);
  if (value === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, value);
  window.dispatchEvent(new StorageEvent('storage', { key: KEY, oldValue, newValue: value, storageArea: localStorage }));
}

function authHeaderOfLastCall(fetchMock: ReturnType<typeof vi.fn>): string | undefined {
  const init = fetchMock.mock.calls.at(-1)?.[1] as RequestInit | undefined;
  return (init?.headers as Record<string, string> | undefined)?.Authorization;
}

describe('GD-24a: mã thông báo theo từng thẻ trình duyệt', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    setToken(null);
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    setUnauthorizedHandler(null);
    vi.unstubAllGlobals();
  });

  it('thẻ khác đăng nhập tài khoản khác thì thẻ này vẫn gửi mã của người đang hiện trên thẻ', async () => {
    setToken('ma-cht-na01');
    otherTabWrites('ma-kt-na01');

    await api.post('/nhat-ky/nk-1/xac-nhan', {});
    expect(authHeaderOfLastCall(fetchMock)).toBe('Bearer ma-cht-na01');
    await api.get('/du-an/da-1/san-luong/ke-hoach?nam=2026');
    expect(authHeaderOfLastCall(fetchMock)).toBe('Bearer ma-cht-na01');
    expect(getToken()).toBe('ma-cht-na01');
  });

  it('tải lại thẻ vẫn giữ tài khoản của thẻ, thẻ mới mở dùng lần đăng nhập gần nhất', async () => {
    setToken('ma-cht-na01');
    otherTabWrites('ma-kt-na01');
    // Tải lại thẻ: bộ nhớ của trang mất, sessionStorage (riêng từng thẻ) còn.
    vi.resetModules();
    const reloaded = await import('../../app/web/src/api');
    expect(reloaded.getToken()).toBe('ma-cht-na01');
    // Thẻ mới mở: sessionStorage trống, lấy mã trong localStorage (lần đăng nhập gần nhất của máy).
    sessionStorage.clear();
    vi.resetModules();
    const freshTab = await import('../../app/web/src/api');
    expect(freshTab.getToken()).toBe('ma-kt-na01');
  });

  it('thẻ này đăng xuất không xóa mã của tài khoản khác vừa đăng nhập ở thẻ khác', () => {
    setToken('ma-cht-na01');
    otherTabWrites('ma-kt-na01');
    setToken(null);
    expect(getToken()).toBeNull();
    expect(localStorage.getItem(KEY)).toBe('ma-kt-na01');
  });

  it('thẻ khác đăng xuất CÙNG tài khoản thì thẻ này cũng về màn hình đăng nhập', () => {
    const loggedOut = vi.fn();
    setUnauthorizedHandler(loggedOut);
    setToken('ma-cht-na01');
    otherTabWrites(null);
    expect(loggedOut).toHaveBeenCalledTimes(1);
    expect(getToken()).toBeNull();
  });

  it('thẻ khác đăng xuất tài khoản KHÁC thì thẻ này giữ phiên', () => {
    const loggedOut = vi.fn();
    setUnauthorizedHandler(loggedOut);
    setToken('ma-cht-na01');
    otherTabWrites('ma-kt-na01');
    otherTabWrites(null);
    expect(loggedOut).not.toHaveBeenCalled();
    expect(getToken()).toBe('ma-cht-na01');
  });

  it('đăng nhập, đăng xuất trong một thẻ vẫn ghi localStorage như trước (thẻ mở sau dùng được)', () => {
    setToken('ma-cht-na01');
    expect(localStorage.getItem(KEY)).toBe('ma-cht-na01');
    setToken(null);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

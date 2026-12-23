// Rà soát 23/12: lệnh đọc trùng đang chạy dùng chung một lần gọi máy chủ; không giữ kết quả lại; có lệnh ghi thì lần đọc sau gọi mới.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, setToken } from '../../app/web/src/api';

let calls: string[];
let release: (() => void)[];
beforeEach(() => {
  calls = [];
  release = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    calls.push(`${init?.method} ${url}`);
    const n = calls.length;
    return new Promise<Response>((done) => release.push(() => done(new Response(JSON.stringify({ n }), { status: 200 }))));
  }));
});
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});
const open = () => release.splice(0).forEach((f) => f());

it('hai nơi hỏi cùng địa chỉ trong một lúc: máy chủ chỉ nhận một lần; hỏi lại sau khi xong thì gọi mới', async () => {
  const both = Promise.all([api.get('/nhac-han'), api.get('/nhac-han'), api.get('/toi')]);
  expect(calls).toEqual(['GET /api/nhac-han', 'GET /api/toi']);
  open();
  expect(await both).toEqual([{ n: 1 }, { n: 1 }, { n: 2 }]);
  const again = api.get('/nhac-han');
  open();
  expect(await again).toEqual({ n: 3 });
});

it('đang đọc mà có lệnh ghi: lần đọc sau lệnh ghi không dùng lại lần đọc cũ', async () => {
  const before = api.get('/viec');
  const write = api.post('/viec', {});
  const after = api.get('/viec');
  expect(calls).toEqual(['GET /api/viec', 'POST /api/viec', 'GET /api/viec']);
  open();
  expect(await before).toEqual({ n: 1 });
  await write;
  expect(await after).toEqual({ n: 3 });
});

it('đổi tài khoản thì không dùng chung lần đọc của người trước', () => {
  setToken('a');
  void api.get('/toi');
  setToken('b');
  void api.get('/toi');
  expect(calls).toHaveLength(2);
  open();
});

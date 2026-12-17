// GD-24c (Zalo nhóm Xây lắp 368, Phi Vt 17/12 — mục 8d): báo sự cố có ảnh trên iPhone → "Trong máy (1) · Báo sự cố SC-0005 · Không gửi được ·
// Multipart: Unexpected end of form" (nút Gửi lại / Bỏ).
// Nguyên nhân (WebKit bug 319985, Safari/iOS 26.5.x): tệp "nằm trên đĩa" — File từ máy ảnh, File lưu vào IndexedDB rồi đọc lại — gửi bằng
// fetch + FormData khi trang có service worker thì thân yêu cầu RỖNG; đọc tệp ra byte (arrayBuffer) rồi dựng Blob mới thì gửi đủ.
// jsdom không có lỗi đó, nên giả lập đúng hành vi: tệp đọc lại từ kho ảnh báo kích thước thật, arrayBuffer() trả đủ byte, nhưng phần
// trình duyệt tự đưa vào biểu mẫu thì rỗng. Máy chủ giả trả đúng câu busboy khi nhận ảnh rỗng.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setToken, UPLOAD_INCOMPLETE_TEXT } from '../../app/web/src/api';
import { detachFormFiles, LOCAL_FILE_UNREADABLE_MESSAGE, readBlobBytes } from '../../app/web/src/offline/upload-body';
import type { KeyValueStore, PhotoStore } from '../../app/web/src/offline/store';
import { SafetyFieldPage } from '../../app/web/src/pages/SafetyFieldPage';
import { SafetyQueue } from '../../app/web/src/safety/queue';
import { mockServer } from './helpers';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const BYTES = new Uint8Array(Array.from({ length: 2048 }, (_, i) => i % 251));

/** Tệp nằm trên đĩa kiểu Safari/iOS 26.5: kích thước thật, đọc arrayBuffer() đủ byte, nhưng đưa thẳng vào FormData thì rỗng. */
function diskBacked(bytes: Uint8Array | null, name = 'su-co.jpg'): File {
  const file = new File([], name, { type: 'image/jpeg' });
  Object.defineProperty(file, 'size', { value: bytes?.length ?? 4096 });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => {
      if (!bytes) throw new DOMException('The requested file could not be read', 'NotReadableError');
      return bytes.slice().buffer;
    },
  });
  return file;
}

/** Kho ảnh giống IndexedDB trên iPhone: lưu gì thì đọc lại cũng là tệp nằm trên đĩa. */
function diskPhotoStore(bytes: Uint8Array | null): PhotoStore & { kept: Blob[] } {
  const keys = new Set<string>();
  const kept: Blob[] = [];
  return {
    kept,
    put: async (k, b) => {
      keys.add(k);
      kept.push(b);
    },
    get: async (k) => (keys.has(k) ? diskBacked(bytes) : null),
    remove: async (k) => void keys.delete(k),
  };
}

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'AN_TOAN_XEM', 'SU_CO_BAO'] }], quyenCapRieng: [] };

/** Máy chủ giả: ảnh rỗng → câu busboy như máy chủ thật (bản cũ, chưa đổi lời); ảnh đủ → nhận. Ghi lại số byte nhận được. */
function server(received: number[], oldServerText = 'Multipart: Unexpected end of form') {
  return mockServer({
    '/api/toi': ME,
    '/api/an-toan/cau-hinh': { batHopDauCa: true, choPhepAnTenNguoiBao: true },
    'POST /api/du-an/p1/an-toan/su-co': { id: 'e1', so: 'SC-0005' },
    'POST /api/tep': (init: RequestInit | undefined) => {
      const tep = (init?.body as FormData).get('tep') as File;
      received.push(tep.size);
      return tep.size === 0 ? { status: 400, body: { statusCode: 400, message: oldServerText } } : { body: { id: `tep-${received.length}` } };
    },
  });
}

async function addEvent(queue: SafetyQueue) {
  const anh = [await queue.keepPhoto(diskBacked(BYTES), 'su-co.jpg', 'ANH_SU_CO')];
  queue.add({ loai: 'SU_CO', khoaDongBo: 'su-co-gd24c-0001', nguoiLapId: 'u1', duAnId: 'p1', trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, loi: null, capNhatLuc: '', noiDung: { loai: 'SUYT_XAY_RA', moTa: 'Rơi cờ lê từ giàn (giả lập)', anTen: false, thoiDiemXayRa: '2026-12-17T02:00:00.000Z' } });
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('GD-24c: ảnh báo sự cố gửi từ hàng đợi trong máy', () => {
  it('ảnh đọc lại từ kho trong máy (tệp nằm trên đĩa) được gửi đủ byte — không còn "Unexpected end of form"', async () => {
    const received: number[] = [];
    server(received);
    const photos = diskPhotoStore(BYTES);
    const queue = new SafetyQueue(memoryStore(), photos);
    await addEvent(queue);
    // Lưu vào kho là bản trong bộ nhớ (Blob thường), không lưu File của máy ảnh.
    expect(photos.kept[0]).not.toBeInstanceOf(File);
    expect(photos.kept[0].size).toBe(BYTES.length);
    const out = await queue.sync('u1');
    expect(out).toEqual([{ khoaDongBo: 'su-co-gd24c-0001', ketQua: 'DA_GUI', so: 'SC-0005' }]);
    expect(received).toEqual([BYTES.length]);
    expect(queue.list('u1')).toEqual([]);
  });

  it('ảnh trong máy không còn đọc được: báo lỗi tiếng Việt ngay ở máy, không gửi yêu cầu cụt lên máy chủ', async () => {
    const received: number[] = [];
    const s = server(received);
    const queue = new SafetyQueue(memoryStore(), diskPhotoStore(null));
    const anh = [{ khoa: 'an-toan:anh-1', ten: 'su-co.jpg', vaiTro: 'ANH_SU_CO' as const, meta: null, tepId: null, daGan: false }];
    await queue.photos.put('an-toan:anh-1', new Blob(['x']));
    queue.add({ loai: 'SU_CO', khoaDongBo: 'su-co-gd24c-0002', nguoiLapId: 'u1', duAnId: 'p1', trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, loi: null, capNhatLuc: '', noiDung: { loai: 'SUYT_XAY_RA', moTa: 'x', anTen: false, thoiDiemXayRa: '2026-12-17T02:00:00.000Z' } });
    const out = await queue.sync('u1');
    expect(out).toEqual([{ khoaDongBo: 'su-co-gd24c-0002', ketQua: 'LOI', thongBao: LOCAL_FILE_UNREADABLE_MESSAGE }]);
    expect(received).toEqual([]);
    expect(s.calls.filter((c) => c.url === '/api/tep')).toEqual([]);
  });

  it('máy chủ bản cũ trả "Multipart: Unexpected end of form": màn hình hiện lời tiếng Việt; bấm "Gửi lại" gửi được', async () => {
    const received: number[] = [];
    let broken = true;
    mockServer({
      '/api/toi': ME,
      '/api/an-toan/cau-hinh': { batHopDauCa: true, choPhepAnTenNguoiBao: true },
      'POST /api/du-an/p1/an-toan/su-co': { id: 'e1', so: 'SC-0005' },
      'POST /api/tep': (init: RequestInit | undefined) => {
        received.push(((init?.body as FormData).get('tep') as File).size);
        return broken ? { status: 400, body: { statusCode: 400, message: 'Multipart: Unexpected end of form' } } : { body: { id: 'tep-1' } };
      },
    });
    const queue = new SafetyQueue(memoryStore(), diskPhotoStore(BYTES));
    await addEvent(queue);
    expect((await queue.sync('u1')).map((o) => o.ketQua)).toEqual(['LOI']);
    render(<SafetyFieldPage projectId="p1" tab="su-co" queue={queue} />);
    expect(await screen.findByText(UPLOAD_INCOMPLETE_TEXT)).toBeTruthy();
    expect(screen.queryByText(/Multipart|Unexpected end/)).toBeNull();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));
    await waitFor(() => expect(queue.list('u1')).toEqual([]));
    expect(received.at(-1)).toBe(BYTES.length);
  });
});

describe('GD-24c: mọi lần tải tệp qua api.upload gửi bản sao trong bộ nhớ', () => {
  it('giữ thứ tự trường, tên tệp, kiểu và đủ byte', async () => {
    const form = new FormData();
    form.append('tep', new File([BYTES], 'anh-hien-truong.jpg', { type: 'image/jpeg' }));
    form.append('doiTuong', 'SafetyEvent');
    const copy = await detachFormFiles(form);
    expect([...copy.keys()]).toEqual(['tep', 'doiTuong']);
    const tep = copy.get('tep') as File;
    expect(tep).not.toBe(form.get('tep'));
    expect(tep.name).toBe('anh-hien-truong.jpg');
    expect(tep.type).toBe('image/jpeg');
    expect(new Uint8Array(await readBlobBytes(tep))).toEqual(BYTES);
    expect(copy.get('doiTuong')).toBe('SafetyEvent');
  });

  it('tệp không đọc được: api.upload báo lỗi tiếng Việt (ApiError) mà không gọi máy chủ', async () => {
    const s = mockServer({ 'POST /api/tep': { id: 'x' } });
    const form = new FormData();
    const bad = new Blob(['abc']);
    Object.defineProperty(bad, 'arrayBuffer', { value: async () => { throw new DOMException('gone', 'NotReadableError'); } });
    // FormData của jsdom bọc lại Blob nên gọi thẳng lớp đọc qua một biểu mẫu giả có đúng tệp đó.
    const fake = { entries: () => [['tep', Object.assign(bad, { name: 'a.jpg' })]][Symbol.iterator]() } as unknown as FormData;
    await expect(detachFormFiles(fake)).rejects.toThrow(LOCAL_FILE_UNREADABLE_MESSAGE);
    vi.spyOn(FormData.prototype, 'entries').mockImplementation(function () { return [['tep', Object.assign(bad, { name: 'a.jpg' })]][Symbol.iterator]() as never; });
    const error = await api.upload('/tep', form).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe(LOCAL_FILE_UNREADABLE_MESSAGE);
    expect(s.calls).toEqual([]);
  });
});

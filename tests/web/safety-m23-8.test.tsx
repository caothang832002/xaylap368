// M23-8 (docs/56 mục 4.1, 6.2): an toàn trên điện thoại. Bài bắt buộc M23 số 3 (giao diện): "Lưu khi mất mạng: buổi họp, báo sự cố,
// phiếu kiểm tra lưu trong máy, có mạng tự gửi, ảnh chữ ký gửi kèm" — jsdom với hàng đợi và máy chủ giả lập.
// Kèm: gửi lại từ bước dang dở (không tạo trùng), máy chủ từ chối thì giữ lại có lý do, báo sự cố ba bước, ký bằng ngón tay,
// đóng giấy phép, tra thẻ QR, đường dẫn. Dữ liệu trong tệp này đều là giả lập.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { memoryPhotoStore, type KeyValueStore } from '../../app/web/src/offline/store';
import { CardScan, PermitList, SafetyFieldPage } from '../../app/web/src/pages/SafetyFieldPage';
import { parseRoute } from '../../app/web/src/router';
import { inspectionGaps, qrToken, remainingText } from '../../app/web/src/safety/model';
import { briefingBody, SafetyQueue, type SafetyItem } from '../../app/web/src/safety/queue';
import { mockServer } from './helpers';

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const newQueue = () => new SafetyQueue(memoryStore(), memoryPhotoStore());

let online = true;
function setOnline(value: boolean) {
  online = value;
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')));
}
/** Máy chủ giả: đang "mất mạng" thì mọi lệnh gọi hỏng như trình duyệt thật (TypeError). */
function server(routes: Record<string, unknown>) {
  const wrapped: Record<string, unknown> = {};
  for (const [key, route] of Object.entries(routes)) {
    wrapped[key] = (init: RequestInit | undefined, url: string) => {
      if (!online) throw new TypeError('Failed to fetch');
      return typeof route === 'function' ? route(init, url) : { body: route };
    };
  }
  return mockServer(wrapped);
}
const writes = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`);
const bodyOf = (s: ReturnType<typeof mockServer>, call: string) => {
  const found = s.calls.find((c) => `${c.method} ${c.url}` === call);
  return found ? JSON.parse(String(found.body)) : null;
};

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'AN_TOAN_XEM', 'HOP_AN_TOAN_LAP', 'SU_CO_BAO', 'KIEM_TRA_AN_TOAN_LAP'] }], quyenCapRieng: [] };
const TEMPLATE = {
  id: 't1', ma: 'KT-GIAN', ten: 'Kiểm tra giàn giáo giả lập', trangThai: 'HIEU_LUC',
  cacMuc: [
    { id: 'm1', thuTu: 1, nhomCon: null, noiDung: 'Lan can đủ', mucDo: 'NGHIEM_TRONG', batBuocAnh: true },
    { id: 'm2', thuTu: 2, nhomCon: null, noiDung: 'Biển báo', mucDo: 'NHE', batBuocAnh: false },
  ],
};

let seq = 0;
const tepId = () => `00000000-0000-4000-8000-00000000000${++seq}`;
function routes(extra: Record<string, unknown> = {}) {
  return {
    '/api/toi': ME,
    '/api/an-toan/cau-hinh': { batHopDauCa: true, choPhepAnTenNguoiBao: true },
    '/api/to-doi': [{ id: 'c1', ma: 'TO-01', ten: 'Tổ giàn giáo giả lập', dangDung: true }],
    '/api/an-toan/chu-de': [{ id: 'cd1', ma: 'CD-01', tieuDe: 'Làm việc trên cao', noiDung: 'Đeo dây an toàn.', dangDung: true }],
    '/api/cau-hinh-ca-lam-viec': { danhSach: [{ ma: 'CA_1', ten: 'Ca 1', gioBatDau: '06:00', gioKetThuc: '14:00', laCaDem: false, heSoLamDemPhanVan: null, tuongThich: 'CA_NGAY', dangDung: true }] },
    '/api/du-an/p1/an-toan/hop-dau-ca/dien-san': { toDoi: [], nguoiDu: [{ congNhanId: 'w1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả' }, { congNhanId: 'w2', ma: 'CN-02', hoTen: 'Trần Thị Giả' }] },
    '/api/an-toan/mau-kiem-tra': [TEMPLATE],
    '/api/an-toan/mau-kiem-tra/t1': TEMPLATE,
    'POST /api/du-an/p1/an-toan/hop-dau-ca': { id: 'b1', so: 'HAT-0001', nguoiDu: [{ id: 'a1' }, { id: 'a2' }] },
    'POST /api/an-toan/hop-dau-ca/b1/chu-ky': { id: 'b1' },
    'POST /api/du-an/p1/an-toan/su-co': { id: 'e1', so: 'SC-0001' },
    'POST /api/du-an/p1/an-toan/kiem-tra': { id: 'k1', so: 'KT-0001' },
    'PUT /api/an-toan/kiem-tra/k1': { id: 'k1' },
    'POST /api/an-toan/kiem-tra/k1/gui': { id: 'k1', trangThai: 'DA_GUI' },
    ...extra,
  };
}
// Mỗi lần tải tệp trả một mã mới (để kiểm ảnh nào gắn vào đâu).
function withUploads(r: Record<string, unknown>) {
  return { ...r, 'POST /api/tep': () => ({ body: { id: tepId() } }) };
}

const png = () => new Blob(['chu-ky'], { type: 'image/png' });
async function briefing(queue: SafetyQueue, signed = true): Promise<SafetyItem> {
  const anh = signed ? [await queue.keepPhoto(png(), 'chu-ky-1.png', 'CHU_KY', { nguoiDuThuTu: 0 })] : [];
  const item: SafetyItem = {
    loai: 'HOP_DAU_CA', khoaDongBo: 'hop-khoa-0001', nguoiLapId: 'u1', duAnId: 'p1', trangThai: 'CHO_GUI', maMayChu: null, so: null, nguoiDuIds: [], anh, loi: null, capNhatLuc: '',
    noiDung: {
      ngay: '2026-12-04', ca: 'CA_1', toDoiIds: ['c1'], chuDeIds: ['cd1'], noiDungThem: null, coPhoBienNoiQuy: false,
      nguoiDu: [
        { congNhanId: 'w1', hoTen: 'Nguyễn Văn Giả', cachXacNhan: 'KY_TREN_MAY' },
        { khach: { hoTen: 'Khách giả lập', donVi: 'Đơn vị giả lập' }, hoTen: 'Khách giả lập', cachXacNhan: 'DANH_DAU' },
      ],
    },
  };
  queue.add(item);
  return item;
}
async function event(queue: SafetyQueue) {
  const anh = [await queue.keepPhoto(new Blob(['anh'], { type: 'image/jpeg' }), 'su-co.jpg', 'ANH_SU_CO')];
  queue.add({ loai: 'SU_CO', khoaDongBo: 'su-co-khoa-0001', nguoiLapId: 'u1', duAnId: 'p1', trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, loi: null, capNhatLuc: '', noiDung: { loai: 'SUYT_XAY_RA', moTa: 'Rơi cờ lê từ giàn', anTen: false, thoiDiemXayRa: '2026-12-04T01:00:00.000Z' } });
}
async function inspection(queue: SafetyQueue) {
  const anh = [await queue.keepPhoto(new Blob(['anh'], { type: 'image/jpeg' }), 'muc-1.jpg', 'ANH_MUC', { mucId: 'm1' })];
  queue.add({
    loai: 'KIEM_TRA', khoaDongBo: 'kiem-tra-khoa-0001', nguoiLapId: 'u1', duAnId: 'p1', trangThai: 'CHO_GUI', maMayChu: null, so: null, anh, loi: null, capNhatLuc: '', daGui: false,
    noiDung: { mauId: 't1', tenMau: TEMPLATE.ten, khuVuc: 'Trụ T1', ngayGio: '2026-12-04T01:00:00.000Z', ketQua: [{ mucId: 'm1', ketQua: 'KHONG_DAT', nguoiChiuTrachNhiem: 'Tổ giàn giáo', ghiChu: null }, { mucId: 'm2', ketQua: 'DAT', nguoiChiuTrachNhiem: null, ghiChu: null }] },
  });
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  online = true;
  seq = 0;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M23-8: hàm thuần và đường dẫn', () => {
  it('đường dẫn du-an/<id>/an-toan-hien-truong/<thẻ>, thẻ lạ về họp đầu ca', () => {
    expect(parseRoute('#/du-an/p1/an-toan-hien-truong/su-co')).toEqual({ page: 'an-toan-hien-truong', id: 'p1', tab: 'su-co' });
    expect(parseRoute('#/du-an/p1/an-toan-hien-truong/xyz')).toEqual({ page: 'an-toan-hien-truong', id: 'p1', tab: 'hop-dau-ca' });
  });

  it('mã QR: lấy mã ở đoạn cuối đường dẫn, mã sai dạng thì không tra', () => {
    expect(qrToken('https://368.example/#/an-toan/qr/AbcdEFgh12345678_-xy')).toBe('AbcdEFgh12345678_-xy');
    expect(qrToken('AbcdEFgh12345678')).toBe('AbcdEFgh12345678');
    expect(qrToken('ngắn')).toBeNull();
    expect(qrToken('   ')).toBeNull();
  });

  it('giờ còn lại của giấy phép', () => {
    const now = new Date('2026-12-04T01:00:00Z');
    expect(remainingText('2026-12-04T03:15:00Z', now)).toBe('còn 2 giờ 15 phút');
    expect(remainingText('2026-12-04T01:20:00Z', now)).toBe('còn 20 phút');
    expect(remainingText('2026-12-04T00:59:00Z', now)).toBe('đã quá giờ');
  });

  it('phiếu kiểm tra: mục chưa chọn, mục không đạt bắt buộc ảnh mà chưa có ảnh', () => {
    expect(inspectionGaps(TEMPLATE.cacMuc, { m1: 'KHONG_DAT' }, {})).toEqual(['Mục 1: không đạt phải có ảnh.', 'Mục 2: chưa chọn kết quả.']);
    expect(inspectionGaps(TEMPLATE.cacMuc, { m1: 'KHONG_DAT', m2: 'KHONG_AP_DUNG' }, { m1: 1 })).toEqual([]);
  });

  it('PL-17: thân yêu cầu buổi họp không có số giấy tờ của khách, không gửi tên hiển thị của công nhân', () => {
    const body = briefingBody('hop-khoa-0001', {
      ngay: '2026-12-04', ca: 'CA_1', toDoiIds: [], chuDeIds: [], noiDungThem: null, coPhoBienNoiQuy: false,
      nguoiDu: [{ congNhanId: 'w1', hoTen: 'Nguyễn Văn Giả', cachXacNhan: 'DANH_DAU' }, { khach: { hoTen: 'Khách', donVi: null }, hoTen: 'Khách', cachXacNhan: 'DANH_DAU' }],
    });
    expect(body.ghiLuon).toBe(true);
    expect(body.nguoiDu).toEqual([{ congNhanId: 'w1', cachXacNhan: 'DANH_DAU' }, { khach: { hoTen: 'Khách', donVi: null }, cachXacNhan: 'DANH_DAU' }]);
  });
});

describe('M23 số 3: lưu khi mất mạng, có mạng tự gửi, ảnh chữ ký gửi kèm', () => {
  it('mất mạng: ba bản ghi nằm trong máy, không gửi gì; có mạng: gửi đúng thứ tự, mỗi bản một lần, chữ ký gắn đúng người dự', async () => {
    const queue = newQueue();
    online = false;
    const s = server(withUploads(routes()));
    await briefing(queue);
    await event(queue);
    await inspection(queue);
    const waiting = await queue.sync('u1');
    expect(waiting.map((o) => o.ketQua)).toEqual(['CHO_MANG', 'CHO_MANG', 'CHO_MANG']);
    // Lần thử đầu hỏng vì mất mạng thì dừng luôn, không thử các bản sau.
    expect(writes(s)).toEqual(['POST /api/du-an/p1/an-toan/hop-dau-ca']);
    expect(queue.list('u1')).toHaveLength(3);
    expect(queue.get('hop-khoa-0001')!.maMayChu).toBeNull();
    s.calls.splice(0);

    online = true;
    const sent = await queue.sync('u1');
    expect(sent.map((o) => o.ketQua)).toEqual(['DA_GUI', 'DA_GUI', 'DA_GUI']);
    expect(sent.map((o) => (o.ketQua === 'DA_GUI' ? o.so : null))).toEqual(['HAT-0001', 'SC-0001', 'KT-0001']);
    expect(writes(s)).toEqual([
      'POST /api/du-an/p1/an-toan/hop-dau-ca', 'POST /api/tep', 'POST /api/an-toan/hop-dau-ca/b1/chu-ky',
      'POST /api/du-an/p1/an-toan/su-co', 'POST /api/tep',
      'POST /api/du-an/p1/an-toan/kiem-tra', 'POST /api/tep', 'PUT /api/an-toan/kiem-tra/k1', 'POST /api/an-toan/kiem-tra/k1/gui',
    ]);
    const created = bodyOf(s, 'POST /api/du-an/p1/an-toan/hop-dau-ca');
    expect(created.khoaDongBo).toBe('hop-khoa-0001');
    expect(created.ghiLuon).toBe(true);
    expect(created.nguoiDu[0]).toEqual({ congNhanId: 'w1', cachXacNhan: 'KY_TREN_MAY' });
    // Ảnh chữ ký tải lên buổi họp rồi gắn vào người dự đầu tiên (mã máy chủ a1).
    const upload = s.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect(upload.get('doiTuong')).toBe('SafetyBriefing');
    expect(upload.get('doiTuongId')).toBe('b1');
    expect(bodyOf(s, 'POST /api/an-toan/hop-dau-ca/b1/chu-ky')).toEqual({ nguoiDuId: 'a1', tepId: '00000000-0000-4000-8000-000000000001' });
    // Ảnh mục không đạt gắn vào đúng mục rồi mới gửi phiếu.
    expect(bodyOf(s, 'PUT /api/an-toan/kiem-tra/k1')).toEqual({ ketQua: [{ mucId: 'm1', anhIds: ['00000000-0000-4000-8000-000000000003'] }] });
    expect(bodyOf(s, 'POST /api/du-an/p1/an-toan/kiem-tra').ketQua).toEqual([
      { mucId: 'm1', ketQua: 'KHONG_DAT', nguoiChiuTrachNhiem: 'Tổ giàn giáo', ghiChu: null },
      { mucId: 'm2', ketQua: 'DAT', nguoiChiuTrachNhiem: null, ghiChu: null },
    ]);
    expect(queue.list('u1')).toEqual([]);
    // Gửi lần nữa không còn gì để gửi.
    expect(await queue.sync('u1')).toEqual([]);
  });

  it('mất mạng giữa chừng (buổi họp đã tạo, ảnh chữ ký chưa gửi): lần sau gửi tiếp, không tạo buổi họp thứ hai', async () => {
    const queue = newQueue();
    let uploads = 0;
    const s = server({
      ...routes(),
      'POST /api/tep': () => {
        uploads += 1;
        if (uploads === 1) throw new TypeError('Failed to fetch');
        return { body: { id: 'f-chu-ky' } };
      },
    });
    await briefing(queue);
    expect((await queue.sync('u1'))[0].ketQua).toBe('CHO_MANG');
    const kept = queue.get('hop-khoa-0001')!;
    expect(kept.maMayChu).toBe('b1');
    expect(kept.so).toBe('HAT-0001');
    expect((await queue.sync('u1'))[0].ketQua).toBe('DA_GUI');
    expect(writes(s).filter((w) => w === 'POST /api/du-an/p1/an-toan/hop-dau-ca')).toHaveLength(1);
    expect(bodyOf(s, 'POST /api/an-toan/hop-dau-ca/b1/chu-ky')).toEqual({ nguoiDuId: 'a1', tepId: 'f-chu-ky' });
  });

  it('chữ ký đã gắn ở lần trước (máy chủ trả 409) thì coi như xong; người khác dùng chung máy không gửi bản của người lập', async () => {
    const queue = newQueue();
    const s = server({ ...withUploads(routes()), 'POST /api/an-toan/hop-dau-ca/b1/chu-ky': () => ({ status: 409, body: { message: 'Người dự đã có chữ ký, không thay được.' } }) });
    await briefing(queue);
    expect(await queue.sync('u2')).toEqual([]);
    expect(writes(s)).toEqual([]);
    expect((await queue.sync('u1'))[0].ketQua).toBe('DA_GUI');
  });

  it('máy chủ từ chối: giữ trong máy với lý do, các bản sau vẫn gửi; sửa xong gửi lại được', async () => {
    const queue = newQueue();
    let reject = true;
    server({
      ...withUploads(routes()),
      'POST /api/du-an/p1/an-toan/su-co': () => (reject ? { status: 400, body: { message: 'Cấu hình an toàn không cho phép báo ẩn tên.' } } : { body: { id: 'e1', so: 'SC-0001' } }),
    });
    await event(queue);
    await inspection(queue);
    const out = await queue.sync('u1');
    expect(out.map((o) => o.ketQua)).toEqual(['LOI', 'DA_GUI']);
    const bad = queue.list('u1');
    expect(bad).toHaveLength(1);
    expect(bad[0].trangThai).toBe('LOI');
    expect(bad[0].loi).toBe('Cấu hình an toàn không cho phép báo ẩn tên.');
    reject = false;
    queue.retry('su-co-khoa-0001');
    expect((await queue.sync('u1')).map((o) => o.ketQua)).toEqual(['DA_GUI']);
    expect(queue.list('u1')).toEqual([]);
  });
});

describe('M23-8: màn hình điện thoại', () => {
  it('báo sự cố ba bước khi mất mạng: lưu trong máy, hiện "Chờ gửi"; có sóng thì tự gửi', async () => {
    const queue = newQueue();
    const s = server(routes());
    render(<SafetyFieldPage projectId="p1" tab="su-co" queue={queue} />);
    await screen.findByText('Bước 1/3');
    // Cấu hình an toàn (cho phép ẩn tên) phải về máy trước khi ngắt mạng: form hiện ra trước khi lệnh tải cấu hình chạy xong, nên ngắt
    // ngay lúc thấy "Bước 1/3" thì máy chậm sẽ không có ô "Ẩn tên người báo" (bài hỏng thất thường trên GitHub 15/12).
    await waitFor(() => expect(localStorage.getItem('xaylap368.danh-muc./an-toan/cau-hinh')).not.toBeNull());
    setOnline(false);
    fireEvent.click(screen.getByRole('button', { name: 'Suýt xảy ra' }));
    expect(screen.getByText('Bước 2/3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua ảnh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect(await screen.findByText('Ghi một dòng mô tả sự việc.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Một dòng mô tả'), { target: { value: 'Rơi cờ lê từ giàn' } });
    fireEvent.click(await screen.findByLabelText('Ẩn tên người báo'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect(await screen.findByText(/đã lưu trong máy, sẽ tự gửi khi có sóng/)).toBeTruthy();
    expect(screen.getByText('Chờ gửi')).toBeTruthy();
    expect(screen.getByText(/Đang mất mạng/)).toBeTruthy();
    expect(writes(s)).toEqual([]);

    setOnline(true);
    await waitFor(() => expect(writes(s)).toEqual(['POST /api/du-an/p1/an-toan/su-co']));
    expect(bodyOf(s, 'POST /api/du-an/p1/an-toan/su-co')).toMatchObject({ loai: 'SUYT_XAY_RA', moTa: 'Rơi cờ lê từ giàn', anTen: true });
    await waitFor(() => expect(screen.queryByText('Chờ gửi')).toBeNull());
  });

  it('họp đầu ca: lấy danh sách của tổ, bấm một chạm có mặt, ký bằng ngón tay; buổi họp gửi kèm ảnh chữ ký', async () => {
    const queue = newQueue();
    const ctx = { beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn(), lineWidth: 0, lineCap: '' };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback) => cb(png()));
    const s = server(withUploads(routes()));
    render(<SafetyFieldPage projectId="p1" tab="hop-dau-ca" queue={queue} />);
    fireEvent.click(await screen.findByLabelText('TO-01 – Tổ giàn giáo giả lập'));
    fireEvent.click(await screen.findByLabelText('Làm việc trên cao'));
    fireEvent.click(screen.getByRole('button', { name: 'Lấy danh sách người dự' }));
    const worker = await screen.findByRole('button', { name: 'CN-01 – Nguyễn Văn Giả' });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu buổi họp' }));
    expect(await screen.findByText(/Chưa có ai có mặt/)).toBeTruthy();
    fireEvent.click(worker);
    expect(screen.getByRole('button', { name: '✓ CN-01 – Nguyễn Văn Giả' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Ký' }));
    const pad = screen.getByLabelText('Khung ký');
    fireEvent.pointerDown(pad, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(pad, { clientX: 60, clientY: 40 });
    fireEvent.pointerUp(pad);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu chữ ký' }));
    expect(await screen.findByRole('button', { name: 'Đã ký' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu buổi họp' }));
    await waitFor(() => expect(writes(s)).toEqual(['POST /api/du-an/p1/an-toan/hop-dau-ca', 'POST /api/tep', 'POST /api/an-toan/hop-dau-ca/b1/chu-ky']));
    const body = bodyOf(s, 'POST /api/du-an/p1/an-toan/hop-dau-ca');
    expect(body).toMatchObject({ ngay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), ca: 'CA_1', toDoiIds: ['c1'], chuDeIds: ['cd1'], ghiLuon: true });
    // Chỉ người có mặt được gửi; người ký xác nhận bằng ký trên máy.
    expect(body.nguoiDu).toEqual([{ congNhanId: 'w1', cachXacNhan: 'KY_TREN_MAY' }]);
    expect(bodyOf(s, 'POST /api/an-toan/hop-dau-ca/b1/chu-ky')).toEqual({ nguoiDuId: 'a1', tepId: '00000000-0000-4000-8000-000000000001' });
  });

  it('phiếu kiểm tra từng mục: không đạt bắt buộc ảnh thì chưa lưu được; đủ thì đưa vào hàng đợi và gửi', async () => {
    const queue = newQueue();
    const s = server(withUploads(routes()));
    render(<SafetyFieldPage projectId="p1" tab="kiem-tra" queue={queue} />);
    fireEvent.change(await screen.findByLabelText('Mẫu kiểm tra'), { target: { value: 't1' } });
    expect(await screen.findByText('Mục 1/2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Không đạt' }));
    fireEvent.change(screen.getByLabelText('Người chịu trách nhiệm'), { target: { value: 'Tổ giàn giáo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mục sau' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đạt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi phiếu' }));
    expect(await screen.findByText('Mục 1: không đạt phải có ảnh.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mục trước' }));
    const file = new File(['anh'], 'lan-can.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Chụp ảnh'), { target: { files: [file] } });
    expect(await screen.findByText('1 ảnh (bắt buộc)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi phiếu' }));
    await waitFor(() => expect(writes(s)).toEqual(['POST /api/du-an/p1/an-toan/kiem-tra', 'POST /api/tep', 'PUT /api/an-toan/kiem-tra/k1', 'POST /api/an-toan/kiem-tra/k1/gui']));
    expect(bodyOf(s, 'POST /api/du-an/p1/an-toan/kiem-tra')).toMatchObject({ mauId: 't1', ketQua: [{ mucId: 'm1', ketQua: 'KHONG_DAT', nguoiChiuTrachNhiem: 'Tổ giàn giáo' }, { mucId: 'm2', ketQua: 'DAT' }] });
  });

  it('giấy phép: chỉ hiện giấy phép đang mở, giờ còn lại; đóng phải xác nhận hiện trường an toàn', async () => {
    const until = new Date(Date.now() + 90 * 60_000 + 30_000).toISOString();
    const s = server({
      '/api/du-an/p1/an-toan/giay-phep': [
        { id: 'g1', so: 'GP-0001', viTri: 'Trụ T1', trangThai: 'DA_CAP', hieuLucDen: until, giamSatId: 'u1', dongDuoc: true, toDoiId: 'c1' },
        { id: 'g2', so: 'GP-0002', viTri: null, trangThai: 'DONG', hieuLucDen: until, giamSatId: 'u1', dongDuoc: false, toDoiId: 'c1' },
      ],
      'POST /api/an-toan/giay-phep/g1/dong': { id: 'g1', trangThai: 'DONG' },
    });
    render(<PermitList projectId="p1" online />);
    expect(await screen.findByText('GP-0001')).toBeTruthy();
    expect(screen.queryByText('GP-0002')).toBeNull();
    expect(screen.getByText('còn 1 giờ 30 phút')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng giấy phép' }));
    const confirm = screen.getAllByRole('button', { name: 'Đóng giấy phép' }).at(-1)!;
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Hiện trường đã an toàn, đã thu dọn'));
    fireEvent.click(confirm);
    await waitFor(() => expect(writes(s)).toEqual(['POST /api/an-toan/giay-phep/g1/dong']));
    expect(bodyOf(s, 'POST /api/an-toan/giay-phep/g1/dong')).toEqual({ hienTruongAnToan: true, ghiChu: null });
  });

  it('quét thẻ: gõ mã (máy không có BarcodeDetector) → trang trạng thái gọn; mã sai dạng không gọi máy chủ', async () => {
    const s = server({
      '/api/an-toan/qr/AbcdEFgh12345678': {
        hoTen: 'Nguyễn Văn Giả', to: 'Tổ giàn giáo giả lập', anhThe: null, the: { loai: 'THE_AT', tenLoai: 'Thẻ an toàn', so: 'AT-01', ngayHetHan: '2027-06-30', conHan: true },
        duAn: [{ duAnId: 'p1', ma: 'DA-GL', ten: 'Dự án giả lập', daPhoBienNoiQuy: true }], loaiViecDuDieuKien: [{ ma: 'TREN_CAO', ten: 'Làm việc trên cao' }], ghiChu: null,
      },
    });
    render(<CardScan online />);
    fireEvent.click(screen.getByRole('button', { name: 'Quét QR bằng máy ảnh' }));
    expect(await screen.findByText(/không đọc được mã QR bằng máy ảnh/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Hoặc gõ mã thẻ'), { target: { value: 'sai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tra thẻ' }));
    expect(await screen.findByText('Mã trên thẻ không đúng dạng.')).toBeTruthy();
    expect(s.calls).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Hoặc gõ mã thẻ'), { target: { value: 'AbcdEFgh12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tra thẻ' }));
    expect(await screen.findByText('Nguyễn Văn Giả')).toBeTruthy();
    expect(screen.getByText('Thẻ còn hạn')).toBeTruthy();
    expect(screen.getByText('DA-GL: đã phổ biến nội quy')).toBeTruthy();
    expect(screen.getByText('Đủ điều kiện: Làm việc trên cao')).toBeTruthy();
  });
});

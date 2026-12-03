// M29-7 (docs/62 mục 4.5, mục 6 số 2 và số 7, kiểm thử 7 số 2): hàng đợi mất mạng, nén ảnh, thanh dưới, thông báo cá nhân.
// Dữ liệu trong tệp này đều là giả lập.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setToken } from '../../app/web/src/api';
import { fittedSize, keepsOriginal } from '../../app/web/src/chat/image';
import { queuedClockLabel } from '../../app/web/src/chat/model';
import { isQuietHour, vapidKeyBytes } from '../../app/web/src/chat/push';
import { chatQueue, emptyQueue, retryDelayMs, type ChatQueue, type ChatQueued } from '../../app/web/src/chat/queue';
import { mobileBarItems, visibleMenu } from '../../app/web/src/layout/menu';
import { AccountPage } from '../../app/web/src/pages/ExternalPortalPage';
import { ChatPage } from '../../app/web/src/pages/ChatPage';
import { mockServer, type Handler } from './helpers';

let online = true;

function textItem(ownerId: string, text: string, conversationId = 'c1'): Omit<ChatQueued, 'trangThai' | 'loi' | 'soLanThu' | 'thuLaiLuc' | 'thuTu'> {
  return {
    clientMessageId: crypto.randomUUID(),
    ownerId,
    conversationId,
    kind: 'VAN_BAN',
    noiDung: text,
    traLoiId: null,
    nhac: [],
    nhacTatCa: false,
    viDo: null,
    kinhDo: null,
    doChinhXac: null,
    nhan: null,
    tepKhoa: null,
    tenTep: null,
    loaiTep: null,
    banSao: text,
    soanLuc: '2026-12-03T08:00:00.000Z',
  };
}

const ME = { id: 'u1', tenDangNhap: 'an.gl', hoTen: 'Nguyễn An', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: ['LIEN_LAC_DUNG'] }] };
const ME2 = { id: 'u2', tenDangNhap: 'binh.gl', hoTen: 'Lê Thị Bình', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: ['LIEN_LAC_DUNG'] }] };

const DETAIL = {
  id: 'c1', loai: 'MOT_MOT', ten: 'Lê Thị Bình', nhan: null, duAnId: null, donViId: null, doiTuong: null, daLuuTru: false, soThuTuCuoi: 1, tinCuoiLuc: null,
  thanhVien: [
    { id: 'u1', hoTen: 'Nguyễn An', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
    { id: 'u2', hoTen: 'Lê Thị Bình', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
  ],
  cuaToi: { vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daGhim: false, tatTiengDen: null, docDen: 0, daRoi: false },
};

function tinEcho(payload: Record<string, unknown>) {
  return {
    id: payload.clientMessageId,
    seq: 9,
    loai: payload.loai === 'VI_TRI' ? 'VI_TRI' : 'VAN_BAN',
    nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' },
    noiDung: typeof payload.noiDung === 'string' ? payload.noiDung : null,
    daThuHoi: false,
    nhan: null,
    traLoi: null,
    nhac: [],
    nhacTatCa: false,
    viTri: null,
    tep: [],
    taoLuc: new Date().toISOString(),
    soanLuc: payload.soanLuc ?? null,
    guiKhiMatMang: true,
    thuHoiLuc: null,
  };
}

function routes(me: typeof ME, messages: unknown[] = []): Record<string, Handler | unknown> {
  return {
    'GET /api/toi': me,
    'GET /api/lien-lac/cuoc-tro-chuyen': { cuoc: [] },
    'GET /api/lien-lac/cau-hinh': { batGoi: false, nhaCungCapGoi: 'TAT', nguongNhacTatCa: 20, kichThuocTepToiDaMb: 25, nenAnh: { canhDai: 1600, chatLuong: 80 } },
    'GET /api/lien-lac/thong-bao-xu-ly': { noiDung: '', daDoc: true },
    'GET /api/lien-lac/cai-dat-thong-bao': { muc: 'TAT_CA', tu: null, den: null, apDung: 'MAC_DINH' },
    'GET /api/lien-lac/cuoc-tro-chuyen/c1': DETAIL,
    'GET /api/lien-lac/cuoc-tro-chuyen/c1/tin': { tin: messages, conTrang: false, truocSeq: null },
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/da-doc': { docDen: 1 },
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/tin': (init: RequestInit | undefined) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.noiDung === 'Hai') return { status: 400, body: { message: 'Bạn đã rời nhóm.' } };
      return { body: tinEcho(body) };
    },
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/tep': {
      id: 'm-anh', seq: 10, loai: 'TEP', nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' }, noiDung: null, daThuHoi: false, nhan: null, traLoi: null, nhac: [], nhacTatCa: false, viTri: null,
      tep: [{ id: 'f1', tenTep: 'anh-cong-truong.jpg', loaiTep: 'image/jpeg', kichThuoc: 3, sha256: 'abc', coThuNho: false, duongDan: '/lien-lac/x', thuNho: null }],
      taoLuc: new Date().toISOString(), soanLuc: null, guiKhiMatMang: true, thuHoiLuc: null,
    },
  };
}

function open(me: typeof ME = ME, extra: Record<string, Handler | unknown> = {}, messages: unknown[] = []) {
  window.location.hash = '#/tin-nhan/c1';
  const server = mockServer({ ...routes(me, messages), ...extra });
  const view = render(<ChatPage />);
  return { ...server, ...view };
}

function outbound(calls: { method: string; url: string; body: unknown }[]) {
  return calls.filter((call) => call.method === 'POST' && (call.url.endsWith('/tin') || call.url.endsWith('/tep')));
}

async function typeAndSend(text: string) {
  fireEvent.change(screen.getByLabelText('Soạn tin'), { target: { value: text, selectionStart: text.length } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
  expect(await screen.findByText(text)).toBeInTheDocument();
}

beforeEach(() => {
  setToken('tok');
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  window.location.hash = '';
});

afterEach(async () => {
  cleanup();
  await chatQueue.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  window.location.hash = '';
});

describe('M29-7: hàm thuần', () => {
  it('giãn dần 5, 15, 60 rồi 300 giây', () => {
    expect(retryDelayMs(1)).toBe(5_000);
    expect(retryDelayMs(2)).toBe(15_000);
    expect(retryDelayMs(3)).toBe(60_000);
    expect(retryDelayMs(4)).toBe(300_000);
    expect(retryDelayMs(9)).toBe(300_000);
  });

  it('nén ảnh thư viện theo cạnh dài, máy ảnh và tệp giữ gốc', () => {
    expect(fittedSize(4000, 2000, 1600)).toEqual({ width: 1600, height: 800 });
    expect(fittedSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(keepsOriginal('may-anh', false)).toBe(true);
    expect(keepsOriginal('tep', false)).toBe(true);
    expect(keepsOriginal('thu-vien', false)).toBe(false);
    expect(keepsOriginal('thu-vien', true)).toBe(true);
  });

  it('nhãn giờ soạn khi lệch hơn 5 phút, và giờ yên lặng đúng dạng HH:MM', () => {
    expect(queuedClockLabel(null, '2026-12-03T08:10:00.000Z')).toBeNull();
    expect(queuedClockLabel('2026-12-03T08:00:00.000Z', '2026-12-03T08:04:00.000Z')).toBeNull();
    expect(queuedClockLabel('2026-12-03T08:00:00.000Z', '2026-12-03T08:06:00.000Z')).toMatch(/^soạn lúc \d{2}:\d{2}, gửi lúc \d{2}:\d{2}$/);
    expect(isQuietHour('22:00')).toBe(true);
    expect(isQuietHour('24:00')).toBe(false);
    expect(isQuietHour('7:00')).toBe(false);
    expect(vapidKeyBytes('QQ')).toEqual(new Uint8Array([65]));
  });

  it('nhớ 50 tin và 30 cuộc, không xóa bản của người khác', async () => {
    const queue = emptyQueue();
    const many = Array.from({ length: 60 }, (_, index) => ({ id: String(index) }));
    await queue.remember('u1', 'c1', many);
    const kept = await queue.recall('u1', 'c1');
    expect(kept).toHaveLength(50);
    expect(kept[0]).toEqual({ id: '10' });
    expect(kept[49]).toEqual({ id: '59' });
    await queue.remember('u1', 'rieng', [{ id: 'an' }]);
    for (let index = 1; index <= 31; index += 1) await queue.remember('u2', `c${index}`, [index]);
    expect(await queue.recall('u1', 'rieng')).toEqual([{ id: 'an' }]);
    expect(await queue.recall('u2', 'c1')).toEqual([]);
    expect(await queue.recall('u2', 'c31')).toEqual([31]);
  });

  it('thanh dưới giữ người không có tin nhắn như cũ, và bỏ Nhắc hạn khi vừa có Kho vừa có Tin nhắn', () => {
    const bar = (quyen: string[]) => mobileBarItems(visibleMenu({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen }] }).flatMap((group) => group.items)).map((item) => item.mobileLabel ?? item.label);
    expect(bar(['DU_AN_XEM', 'NHAT_KY_LAP'])).toEqual(['Hôm nay', 'Nhật ký', 'Nghiệm thu', 'Nhắc hạn']);
    expect(bar(['KHO_XEM', 'KHO_NHAP_XUAT'])).toEqual(['Hôm nay', 'Nhật ký', 'Nghiệm thu', 'Kho', 'Nhắc hạn']);
    expect(bar(['KHO_XEM', 'KHO_NHAP_XUAT', 'LIEN_LAC_DUNG'])).toEqual(['Hôm nay', 'Nhật ký', 'Nghiệm thu', 'Kho', 'Tin nhắn']);
  });
});

describe('M29-7: hàng đợi', () => {
  async function fill(queue: ChatQueue, ownerId: string) {
    await queue.enqueue(textItem(ownerId, 'Một'));
    await queue.enqueue(textItem(ownerId, 'Hai'));
    await queue.enqueue(textItem(ownerId, 'Ba'));
    const imageId = crypto.randomUUID();
    await queue.enqueue({ ...textItem(ownerId, 'ảnh'), clientMessageId: imageId, kind: 'TEP', noiDung: null, tepKhoa: imageId, tenTep: 'anh-cong-truong.jpg', loaiTep: 'image/jpeg', banSao: 'anh-cong-truong.jpg', blob: new Blob(['anh'], { type: 'image/jpeg' }) });
  }

  it('gửi đúng thứ tự, mỗi tin một lần; một tin bị từ chối thì tin sau vẫn gửi và tin đó không gửi được', async () => {
    const sent: string[] = [];
    const queue = emptyQueue(async (item, file) => {
      if (item.noiDung === 'Hai') throw new ApiError(400, 'Bạn đã rời nhóm.', null);
      if (item.kind === 'TEP' && !file) throw new ApiError(400, 'Thiếu tệp trong máy.', null);
      sent.push(item.kind === 'TEP' ? item.tenTep ?? '' : item.noiDung ?? '');
    });
    await fill(queue, 'u1');
    const outcome = await queue.sync('u1');
    expect(sent).toEqual(['Một', 'Ba', 'anh-cong-truong.jpg']);
    expect(outcome.map((row) => row.ketQua)).toEqual(['DA_GUI', 'KHONG_GUI_DUOC', 'DA_GUI', 'DA_GUI']);
    const left = await queue.list('u1');
    expect(left.map((row) => row.noiDung)).toEqual(['Hai']);
    expect(left[0]?.trangThai).toBe('KHONG_GUI_DUOC');
    expect(await queue.sync('u2')).toEqual([]);
    expect(sent).toEqual(['Một', 'Ba', 'anh-cong-truong.jpg']);
  });

  it('mất mạng thì chưa gửi tin sau, và lần thử tiếp theo đợi 5 giây', async () => {
    const sent: string[] = [];
    const queue = emptyQueue(async (item) => {
      sent.push(item.noiDung ?? '');
      throw new Error('không nối được');
    });
    await queue.enqueue(textItem('u1', 'Một'));
    await queue.enqueue(textItem('u1', 'Hai'));
    online = false;
    const held = await queue.sync('u1', new Date('2026-12-03T08:00:00.000Z'));
    expect(sent).toEqual([]);
    expect(held.map((row) => row.ketQua)).toEqual(['CHO_MANG', 'CHO_MANG']);
    online = true;
    const now = new Date('2026-12-03T08:01:00.000Z');
    const again = await queue.sync('u1', now);
    expect(again.map((row) => row.ketQua)).toEqual(['CHO_MANG', 'CHO_MANG']);
    expect(sent).toEqual(['Một']);
    const rows = await queue.list('u1');
    expect(rows[0]?.soLanThu).toBe(1);
    expect(rows[0]?.trangThai).toBe('CHO_GUI');
    expect(new Date(rows[0]?.thuLaiLuc ?? '').getTime() - now.getTime()).toBe(5_000);
    expect(rows[1]?.soLanThu).toBe(0);
  });
});

describe('M29-7: kiểm thử 7 số 2', () => {
  it('soạn 3 tin và 1 ảnh khi mất mạng thì chờ gửi, có sóng thì gửi đúng thứ tự, tin bị từ chối vẫn để tin sau đi', async () => {
    online = false;
    const { calls } = open();
    expect(await screen.findByText(/Đang mất mạng — tin sẽ tự gửi khi có sóng/)).toBeInTheDocument();
    await screen.findByLabelText('Soạn tin');
    await typeAndSend('Một');
    await typeAndSend('Hai');
    await typeAndSend('Ba');
    const file = new File([new Uint8Array([1, 2, 3])], 'anh-cong-truong.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Chọn ảnh'), { target: { files: [file] } });
    expect(await screen.findByText('anh-cong-truong.jpg', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getAllByRole('article', { name: 'Tin chờ gửi' })).toHaveLength(4);
    expect(outbound(calls)).toHaveLength(0);

    online = true;
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(outbound(calls)).toHaveLength(4));
    const sent = outbound(calls);
    const labels = sent.map((call) => (call.body instanceof FormData ? 'anh' : (JSON.parse(String(call.body)) as { noiDung?: string }).noiDung));
    expect(labels).toEqual(['Một', 'Hai', 'Ba', 'anh']);
    const ids = sent.map((call) => (call.body instanceof FormData ? String(call.body.get('clientMessageId')) : (JSON.parse(String(call.body)) as { clientMessageId?: string }).clientMessageId));
    expect(new Set(ids).size).toBe(4);
    expect((JSON.parse(String(sent[0]?.body)) as { guiKhiMatMang?: boolean }).guiKhiMatMang).toBe(true);
    expect((sent[3]?.body as FormData).get('guiKhiMatMang')).toBe('true');
    const failed = await screen.findByRole('article', { name: 'Tin không gửi được' });
    expect(within(failed).getByText('Hai')).toBeInTheDocument();
    expect(within(failed).getByText('không gửi được')).toBeInTheDocument();
    expect(within(failed).getByRole('button', { name: 'Xóa' })).toBeInTheDocument();
    expect(within(failed).getByRole('button', { name: 'Sao chép' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Tin chờ gửi' })).toBeNull();
  });

  it('đổi người đăng nhập thì không gửi tin của người trước', async () => {
    online = false;
    const first = open();
    await screen.findByLabelText('Soạn tin');
    await typeAndSend('Của An');
    expect(outbound(first.calls)).toHaveLength(0);
    cleanup();

    online = true;
    const second = open(ME2);
    await screen.findByLabelText('Soạn tin');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(outbound(second.calls)).toHaveLength(0);
    cleanup();

    const third = open();
    await waitFor(() => expect(outbound(third.calls).some((call) => String(call.body).includes('Của An'))).toBe(true));
    expect(outbound(third.calls)).toHaveLength(1);
  });
});

describe('M29-7: điện thoại và thông báo', () => {
  it('màn hẹp: menu ngữ cảnh và nhấn giữ mở thao tác với tin, nút trên bàn phím không hiện sẵn', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: String(query).includes('900px'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const message = {
      id: 'm1', seq: 1, loai: 'VAN_BAN', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, noiDung: 'Xin chào nhóm', daThuHoi: false, nhan: null, traLoi: null, nhac: [], nhacTatCa: false, viTri: null, tep: [], taoLuc: new Date().toISOString(), soanLuc: null, guiKhiMatMang: false, thuHoiLuc: null,
    };
    open(ME, {}, [message]);
    const article = await screen.findByRole('article', { name: 'Tin 1' });
    expect(within(article).queryByRole('button', { name: 'Trả lời' })).toBeNull();
    fireEvent.contextMenu(article);
    const dialog = await screen.findByRole('dialog', { name: 'Thao tác với tin' });
    expect(within(dialog).getByRole('button', { name: 'Trả lời' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog', { name: 'Thao tác với tin' })).toBeNull();

    fireEvent.pointerDown(article);
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(screen.getByRole('dialog', { name: 'Thao tác với tin' })).toBeInTheDocument();
  });

  it('trang tài khoản có Thông báo: giờ yên lặng, thu hồi máy, câu iPhone, và không bật đẩy khi máy chủ tắt', async () => {
    const { calls } = mockServer({
      'GET /api/lien-lac/cai-dat-thong-bao': { muc: 'TAT_CA', tu: null, den: null, apDung: 'MAC_DINH' },
      'PUT /api/lien-lac/cai-dat-thong-bao': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
      'GET /api/lien-lac/dang-ky-day': [{ id: 'd1', nhan: 'Máy văn phòng', taoLuc: '2026-12-01T00:00:00.000Z', dungLanCuoi: null }],
      'DELETE /api/lien-lac/dang-ky-day/d1': { daThuHoi: true },
      'GET /api/lien-lac/khoa-day': { bat: false, khoaCongKhai: null },
    });
    render(<AccountPage me={ME} />);
    expect(await screen.findByRole('heading', { name: 'Thông báo' })).toBeInTheDocument();
    expect(screen.getByText('Trên iPhone, thông báo đẩy chỉ chạy khi ứng dụng đã được thêm vào Màn hình chính.')).toBeInTheDocument();
    expect(screen.getByText('Máy văn phòng')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Giờ yên lặng từ'), { target: { value: '22:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thông báo' }));
    expect(await screen.findByText('Giờ yên lặng cần cả giờ bắt đầu và giờ kết thúc.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
    fireEvent.change(screen.getByLabelText('Giờ yên lặng đến'), { target: { value: '06:00' } });
    fireEvent.change(screen.getByLabelText('Mức thông báo mặc định'), { target: { value: 'CHI_NHAC_TEN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thông báo' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find((call) => call.method === 'PUT')?.body))).toEqual({ muc: 'CHI_NHAC_TEN', tu: '22:00', den: '06:00' });
    fireEvent.click(screen.getByRole('button', { name: 'Thu hồi' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE' && call.url.endsWith('/dang-ky-day/d1'))).toBe(true));
    expect(await screen.findByText('Chưa đăng ký máy nào nhận thông báo.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bật thông báo trên máy này' }));
    expect(await screen.findByText('Máy chủ chưa bật thông báo đẩy.')).toBeInTheDocument();
  });
});

// Việc M2-3 (docs/41 mục 5, 6): màn hình nhật ký thi công trên web và điện thoại, lưu nháp offline, nói để nhập.
// Bài bắt buộc số 9 của docs/41: "Web: lưu nháp khi mất mạng rồi tự gửi khi có mạng (jsdom với hàng đợi giả lập)".
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { emptyContent, parseQuantityInput, quantityToInput, toPayload } from '../../app/web/src/diary/model';
import { DiaryQueue, memoryPhotoStore, startAutoSync, type DiaryDraft, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryDetailPage } from '../../app/web/src/pages/DiaryDetailPage';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { CumulativeView, DiaryCalendar, DiaryProjectPage, monthWeeks, StopOrders } from '../../app/web/src/pages/DiaryProjectPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const CHT = { id: 'u2', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'LENH_DUNG_SUA'] }], quyenCapRieng: [] };

const LISTS = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [{ id: 'w2', code: 'T1.1', name: 'Bệ trụ T1', children: [] }] }],
  '/api/doi-tac': [{ id: 'dt1', code: 'TP-GL', name: 'Thầu phụ giả lập' }],
  '/api/hop-dong/c1/boq': { dong: [{ lineKey: 'k1', code: 'AF.11213', description: 'Bê tông bệ trụ', unit: 'm3' }] },
  '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: ['thoiTiet', 'congViec'], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [{ ma: 'thoiTiet', ten: 'Thời tiết (ít nhất một buổi)' }, { ma: 'congViec', ten: 'Ít nhất một dòng công việc' }] },
};

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

function newQueue() {
  return new DiaryQueue(memoryStore(), memoryPhotoStore());
}

function draft(change: Partial<DiaryDraft> = {}): DiaryDraft {
  return {
    khoaDongBo: 'khoa-nhap-0001',
    nguoiLapId: 'u1',
    duAnId: 'p1',
    ngay: '2026-11-20',
    ca: 'CA_NGAY',
    noiDung: { ...emptyContent(), thoiTiet: { sang: 'Nắng', chieu: '', dem: '' }, congViec: [{ hangMucId: 'w2', dongBoqKey: '', viTri: '', lyTrinhTu: '', lyTrinhDen: '', moTa: 'Đổ bê tông bệ trụ', khoiLuong: '12,5', donVi: 'm3' }] },
    trangThai: 'CHO_GUI',
    guiXacNhan: false,
    nhatKyId: null,
    daGhiNoiDung: false,
    nhatKyTrungId: null,
    loi: null,
    anh: [],
    capNhatLuc: '2026-11-20T10:00:00.000Z',
    ...change,
  };
}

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
const bodyOf = (call: { body?: unknown }) => JSON.parse(String(call.body));

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Nhật ký: đổi dữ liệu form và đường dẫn màn hình', () => {
  it('khối lượng chỉ thao tác chuỗi; số dễ nhầm thì không nhận', () => {
    expect(parseQuantityInput('12,5', 'Khối lượng')).toBe('12.5');
    expect(parseQuantityInput('1.250,75', 'Khối lượng')).toBe('1250.75');
    expect(parseQuantityInput(' 1250 ', 'Khối lượng')).toBe('1250');
    expect(parseQuantityInput('', 'Khối lượng')).toBeNull();
    expect(() => parseQuantityInput('1.250', 'Khối lượng')).toThrow(/dễ nhầm/);
    expect(() => parseQuantityInput('-3', 'Khối lượng')).toThrow(/không âm/);
    expect(() => parseQuantityInput('abc', 'Khối lượng')).toThrow(/phải là số/);
    expect(quantityToInput('1250.5000')).toBe('1250,5');
    expect(quantityToInput('8.0000')).toBe('8');
  });

  it('nội dung form → dữ liệu gửi máy chủ: ô trống thành null, thiếu mô tả thì báo lỗi tiếng Việt', () => {
    const payload = toPayload(draft().noiDung) as { congViec: Record<string, unknown>[]; thoiTiet: Record<string, unknown>; hopDongId: unknown };
    expect(payload.hopDongId).toBeNull();
    expect(payload.thoiTiet).toEqual({ sang: 'Nắng', chieu: null, dem: null });
    expect(payload.congViec[0]).toEqual({ hangMucId: 'w2', dongBoqKey: null, viTri: null, lyTrinhTu: null, lyTrinhDen: null, moTa: 'Đổ bê tông bệ trụ', khoiLuong: '12.5', donVi: 'm3' });
    expect(() => toPayload({ ...emptyContent(), nhanLuc: [{ ten: 'Thợ sắt', soLuong: '', donVi: 'người', donViThiCongId: '' }] })).toThrow('Cần nhập số lượng nhân lực (dòng 1).');
    expect(() => toPayload({ ...emptyContent(), congViec: [{ ...draft().noiDung.congViec[0], moTa: ' ' }] })).toThrow('Cần nhập mô tả công việc (dòng 1).');
  });

  it('đường dẫn màn hình nhật ký', () => {
    expect(parseRoute('#/du-an/p1/nhat-ky')).toEqual({ page: 'nhat-ky-du-an', id: 'p1', tab: 'cua-toi' });
    expect(parseRoute('#/du-an/p1/nhat-ky/lich')).toEqual({ page: 'nhat-ky-du-an', id: 'p1', tab: 'lich' });
    expect(parseRoute('#/du-an/p1/nhat-ky/lap')).toEqual({ page: 'lap-nhat-ky', id: 'p1', key: null });
    expect(parseRoute('#/du-an/p1/nhat-ky/lap/k9')).toEqual({ page: 'lap-nhat-ky', id: 'p1', key: 'k9' });
    expect(parseRoute('#/nhat-ky/d1')).toEqual({ page: 'nhat-ky', id: 'd1' });
    expect(parseRoute('#/nhat-ky/d1/dinh-chinh')).toEqual({ page: 'dinh-chinh-nhat-ky', id: 'd1' });
    expect(parseRoute('#/du-an/p1')).toEqual({ page: 'chi-tiet-du-an', id: 'p1' });
  });
});

describe('Nhật ký offline (docs/41 mục 6, bài 9)', () => {
  it('lưu nháp khi mất mạng rồi tự gửi khi có mạng, kèm ảnh và gửi xác nhận; hàng đợi trống sau khi gửi', async () => {
    const queue = newQueue();
    const s = server({
      '/api/toi': ME,
      ...LISTS,
      'POST /api/du-an/p1/nhat-ky': (init: RequestInit) => ({ body: { id: 'd1', status: 'NHAP', daCo: false, syncKey: bodyOf(init).khoaDongBo } }),
      'POST /api/tep': { id: 'f1' },
      'POST /api/nhat-ky/d1/gui-xac-nhan': { id: 'd1', status: 'CHO_XAC_NHAN' },
    });
    // Mở form lúc còn mạng (danh mục được giữ một bản trong máy), rồi mất mạng.
    render(<DiaryEditPage projectId="p1" syncKey="khoa-offline-01" queue={queue} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    setOnline(false);
    expect(await screen.findByText(/Đang mất mạng\. Nháp và ảnh lưu trong máy/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Sáng'), { target: { value: 'Nắng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm công việc' }));
    const row = screen.getByRole('group', { name: 'Công việc 1' });
    fireEvent.change(within(row).getByLabelText('Hạng mục'), { target: { value: 'w2' } });
    fireEvent.change(within(row).getByLabelText('Mô tả công việc'), { target: { value: 'Đổ bê tông bệ trụ T1' } });
    fireEvent.change(within(row).getByLabelText('Khối lượng'), { target: { value: '12,5' } });
    fireEvent.change(within(row).getByLabelText('Đơn vị'), { target: { value: 'm3' } });
    fireEvent.change(screen.getByLabelText('Chụp hoặc chọn ảnh'), { target: { files: [new File(['anh'], 'be-tru.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText(/be-tru\.jpg/)).toBeInTheDocument();

    // Mỗi thay đổi đã nằm trong máy trước khi bấm lưu.
    expect(queue.get('khoa-offline-01')).toMatchObject({ trangThai: 'TRONG_MAY', nguoiLapId: 'u1' });

    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi xác nhận' }));
    expect(await screen.findByText(/Đã lưu trong máy\. Chưa gửi được lên máy chủ; phần mềm sẽ tự gửi và gửi xác nhận khi có mạng\./)).toBeInTheDocument();
    expect(queue.get('khoa-offline-01')).toMatchObject({ trangThai: 'CHO_GUI', guiXacNhan: true, nhatKyId: null });
    expect(s.calls.filter((c) => c.method === 'POST' && c.url === '/api/du-an/p1/nhat-ky')).toHaveLength(1); // lần thử lúc mất mạng, không tới máy chủ

    // Có mạng trở lại: tự gửi, không cần người dùng bấm gì.
    const results: unknown[] = [];
    const stop = startAutoSync(queue, 'u1', (o) => results.push(...o));
    expect(results).toEqual([]);
    setOnline(true);
    await waitFor(() => expect(results).toEqual([{ khoaDongBo: 'khoa-offline-01', ketQua: 'DA_GUI', nhatKyId: 'd1' }]));
    stop();

    const created = s.calls.filter((c) => c.method === 'POST' && c.url === '/api/du-an/p1/nhat-ky').at(-1)!;
    expect(bodyOf(created)).toMatchObject({ khoaDongBo: 'khoa-offline-01', ca: 'CA_NGAY', thoiTiet: { sang: 'Nắng' }, congViec: [{ hangMucId: 'w2', moTa: 'Đổ bê tông bệ trụ T1', khoiLuong: '12.5', donVi: 'm3' }] });
    const upload = s.calls.find((c) => c.url === '/api/tep')!.body as FormData;
    expect(upload.get('doiTuong')).toBe('SiteDiary');
    expect(upload.get('doiTuongId')).toBe('d1');
    expect((upload.get('tep') as File).name).toBe('be-tru.jpg');
    expect(upload.get('thoiDiemChup')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(s.calls.map((c) => `${c.method} ${c.url}`).filter((c) => c.startsWith('POST')).slice(-3)).toEqual(['POST /api/du-an/p1/nhat-ky', 'POST /api/tep', 'POST /api/nhat-ky/d1/gui-xac-nhan']);
    expect(queue.list('u1')).toEqual([]);
  });

  it('mất mạng ngay sau khi máy chủ đã nhận: gửi lại cùng khóa đồng bộ, không tạo nhật ký thứ hai', async () => {
    const queue = newQueue();
    queue.save(draft());
    const onServer = new Map<string, string>();
    let dropReply = true;
    const s = server({
      'POST /api/du-an/p1/nhat-ky': (init: RequestInit) => {
        const key = bodyOf(init).khoaDongBo as string;
        const existed = onServer.has(key);
        if (!existed) onServer.set(key, `d${onServer.size + 1}`);
        if (dropReply) {
          dropReply = false;
          throw new TypeError('Failed to fetch'); // máy chủ đã ghi nhưng trả lời không về tới máy
        }
        return { body: { id: onServer.get(key), status: 'NHAP', daCo: existed } };
      },
      'PUT /api/nhat-ky/d1': { id: 'd1', status: 'NHAP' },
    });
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-nhap-0001', ketQua: 'CHO_MANG' }]);
    expect(queue.get('khoa-nhap-0001')).toMatchObject({ trangThai: 'CHO_GUI', nhatKyId: null });
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-nhap-0001', ketQua: 'DA_GUI', nhatKyId: 'd1' }]);
    expect(onServer.size).toBe(1);
    // Bản đã có trên máy chủ còn là nháp: ghi lại nội dung mới nhất trong máy.
    expect(s.calls.filter((c) => c.method === 'PUT' && c.url === '/api/nhat-ky/d1')).toHaveLength(1);
    expect(queue.list('u1')).toEqual([]);
  });

  it('nháp của người khác trên cùng điện thoại không bị gửi dưới tên người đang đăng nhập; nháp chưa bấm lưu không tự gửi', async () => {
    const queue = newQueue();
    queue.save(draft({ khoaDongBo: 'khoa-nguoi-khac', nguoiLapId: 'u9' }));
    queue.save(draft({ khoaDongBo: 'khoa-dang-soan', trangThai: 'TRONG_MAY' }));
    const s = server({ 'POST /api/du-an/p1/nhat-ky': { id: 'dx', status: 'NHAP' } });
    expect(await queue.sync('u1')).toEqual([]);
    expect(s.calls).toEqual([]);
    expect(queue.get('khoa-nguoi-khac')).not.toBeNull();
  });

  it('xung đột với nhật ký đã có trên máy chủ: giữ cả hai bản, người lập chọn giữ bản trong máy thì ghi vào bản đã có', async () => {
    const queue = newQueue();
    queue.save(draft());
    const s = server({
      '/api/toi': ME,
      ...LISTS,
      '/api/du-an/p1/nhat-ky': [],
      'POST /api/du-an/p1/nhat-ky': () => ({ status: 409, body: { message: 'Bạn đã có nhật ký cho ngày và ca này. Hãy mở nhật ký đã có để sửa.', nhatKyDaCoId: 'd-cu' } }),
      'PUT /api/nhat-ky/d-cu': { id: 'd-cu', status: 'NHAP' },
    });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={queue} />);
    const card = (await screen.findByText(/Phần mềm giữ cả hai bản, bạn chọn bản cần giữ/)).closest('li')!;
    expect(queue.get('khoa-nhap-0001')).toMatchObject({ trangThai: 'XUNG_DOT', nhatKyTrungId: 'd-cu' });
    expect(within(card).getByRole('link', { name: 'xem bản trên máy chủ' })).toHaveAttribute('href', '#/nhat-ky/d-cu');
    expect(within(card).getByRole('link', { name: 'xem bản trong máy' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap/khoa-nhap-0001');
    expect(s.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);

    fireEvent.click(within(card).getByRole('button', { name: 'Giữ bản trong máy' }));
    await waitFor(() => expect(queue.list('u1')).toEqual([]));
    const put = s.calls.find((c) => c.method === 'PUT' && c.url === '/api/nhat-ky/d-cu')!;
    expect(bodyOf(put).congViec[0].moTa).toBe('Đổ bê tông bệ trụ');
    expect(await screen.findByText('Không có nháp nào chờ gửi.')).toBeInTheDocument();
  });

  it('xung đột: chọn giữ bản trên máy chủ thì bỏ bản trong máy, không ghi gì lên máy chủ', async () => {
    const queue = newQueue();
    queue.save(draft({ trangThai: 'XUNG_DOT', nhatKyTrungId: 'd-cu' }));
    const s = server({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky': [] });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Giữ bản trên máy chủ' }));
    await waitFor(() => expect(queue.list('u1')).toEqual([]));
    expect(s.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('PL-01: máy chủ báo thiếu trường bắt buộc khi gửi xác nhận thì nháp ở lại máy kèm lời báo, nội dung đã ghi không gửi lại', async () => {
    const queue = newQueue();
    queue.save(draft({ guiXacNhan: true }));
    const s = server({
      'POST /api/du-an/p1/nhat-ky': { id: 'd1', status: 'NHAP', daCo: false },
      'POST /api/nhat-ky/d1/gui-xac-nhan': () => ({ status: 400, body: { message: 'Nhật ký còn thiếu trường bắt buộc theo mẫu của dự án (PL-01), chưa gửi xác nhận được.', chiTiet: ['Thiếu: Nhân lực trong ngày.'] } }),
    });
    const [outcome] = await queue.sync('u1');
    expect(outcome).toMatchObject({ ketQua: 'LOI', thongBao: expect.stringContaining('Thiếu: Nhân lực trong ngày.') });
    expect(queue.get('khoa-nhap-0001')).toMatchObject({ trangThai: 'LOI', nhatKyId: 'd1', daGhiNoiDung: true });
    expect(s.calls.filter((c) => c.url === '/api/du-an/p1/nhat-ky')).toHaveLength(1);
  });
});

describe('Lập nhật ký: chọn công việc từ BOQ, nói để nhập', () => {
  it('chọn dòng BOQ thì điền sẵn mô tả và đơn vị; có mạng thì lưu xong mở nhật ký trên máy chủ', async () => {
    const queue = newQueue();
    const s = server({ '/api/toi': ME, ...LISTS, 'POST /api/du-an/p1/nhat-ky': { id: 'd7', status: 'NHAP', daCo: false } });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-boq-0001" queue={queue} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    fireEvent.change(screen.getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm công việc' }));
    const row = screen.getByRole('group', { name: 'Công việc 1' });
    await within(row).findByRole('option', { name: 'AF.11213 — Bê tông bệ trụ (m3)' });
    fireEvent.change(within(row).getByLabelText('Dòng khối lượng (BOQ)'), { target: { value: 'k1' } });
    expect(within(row).getByLabelText('Mô tả công việc')).toHaveValue('Bê tông bệ trụ');
    expect(within(row).getByLabelText('Đơn vị')).toHaveValue('m3');
    expect(screen.getByText(/Mục bắt buộc theo mẫu của dự án \(PL-01\)/)).toHaveTextContent('chưa đối chiếu với văn bản gốc');

    fireEvent.change(within(row).getByLabelText('Khối lượng'), { target: { value: '1.250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('dễ nhầm');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.change(within(row).getByLabelText('Khối lượng'), { target: { value: '1250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(window.location.hash).toBe('#/nhat-ky/d7'));
    const sent = bodyOf(s.calls.find((c) => c.method === 'POST')!);
    expect(sent).toMatchObject({ khoaDongBo: 'khoa-boq-0001', hopDongId: 'c1', congViec: [{ dongBoqKey: 'k1', khoiLuong: '1250' }] });
    expect(queue.list('u1')).toEqual([]);
  });

  it('nói để nhập: văn bản nhận dạng chỉ điền vào ô của nháp, không tự gửi lên máy chủ', async () => {
    const instances: { onresult: ((e: unknown) => void) | null; onend: (() => void) | null; lang: string; started: boolean }[] = [];
    class FakeRecognition {
      lang = '';
      continuous = false;
      interimResults = true;
      onresult: ((e: unknown) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      started = false;
      constructor() {
        instances.push(this);
      }
      start() {
        this.started = true;
      }
      stop() {
        this.onend?.();
      }
    }
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
    const queue = newQueue();
    const s = server({ '/api/toi': ME, ...LISTS });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-noi-00001" queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nói để nhập' }));
    expect(instances[0]).toMatchObject({ lang: 'vi-VN', started: true });
    expect(screen.getByRole('button', { name: 'Đang nghe… bấm để dừng' })).toHaveAttribute('aria-pressed', 'true');
    act(() => instances[0].onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'sáng đổ bê tông bệ trụ T1 ' }], { isFinal: true })] }));
    act(() => instances[0].onresult?.({ resultIndex: 1, results: [[], Object.assign([{ transcript: 'chiều nghỉ do mưa' }], { isFinal: true })] }));
    expect(screen.getByLabelText('Ghi chú chung')).toHaveValue('sáng đổ bê tông bệ trụ T1 chiều nghỉ do mưa');
    fireEvent.click(screen.getByRole('button', { name: 'Đang nghe… bấm để dừng' }));
    expect(screen.getByRole('button', { name: 'Nói để nhập' })).toBeInTheDocument();
    // Chỉ nằm trong nháp của máy, chưa gửi đi đâu.
    expect(queue.get('khoa-noi-00001')).toMatchObject({ trangThai: 'TRONG_MAY', noiDung: { ghiChu: 'sáng đổ bê tông bệ trụ T1 chiều nghỉ do mưa' } });
    expect(s.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('trình duyệt không có nhận dạng giọng nói thì không hiện nút nói', async () => {
    server({ '/api/toi': ME, ...LISTS });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-khong-noi" queue={newQueue()} />);
    await screen.findByLabelText('Ghi chú chung');
    expect(screen.queryByRole('button', { name: 'Nói để nhập' })).not.toBeInTheDocument();
  });
});

const DIARY = {
  id: 'd1', projectId: 'p1', contractId: 'c1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', authorId: 'u1', status: 'CHO_XAC_NHAN',
  weatherMorning: 'Nắng', weatherAfternoon: null, weatherNight: null, generalNote: 'Thi công bình thường', syncKey: 'khoa-da-gui-01', round: 1,
  submittedAt: '2026-11-20T10:30:00.000Z', confirmedAt: null, correctsDiaryId: null, correctionReason: null,
  workLines: [{ id: 'l1', wbsNodeId: 'w2', boqLineKey: 'k1', location: 'Bệ trụ', chainageFromM: 1250, chainageToM: null, description: 'Đổ bê tông bệ trụ', quantity: '12.5000', unit: 'm3' }],
  resources: [{ id: 'r1', kind: 'NHAN_LUC', name: 'Thợ bê tông', quantity: '8.0000', unit: 'người', partnerId: null }],
  materials: [],
  incidents: [{ id: 'e1', type: 'AN_TOAN', severity: 'NANG', description: 'Sập giàn giáo', peopleInvolved: null, wbsNodeId: 'w2' }],
  confirmations: [],
  nguoiLap: 'Kỹ thuật giả lập', thieuTruongBatBuoc: [], conThieuXacNhan: ['CHI_HUY_TRUONG'], dinhChinhBoi: [],
  canhBao: ['Dòng BOQ "Bê tông bệ trụ": lũy kế 812.5000 vượt khối lượng hợp đồng 800.0000 (có thể là phát sinh, cần xem xét).'],
};
const DETAIL_ROUTES = { ...LISTS, '/api/hop-dong/c1': { id: 'c1', number: 'HĐ-GL-01' }, '/api/tep': [] };

describe('Chi tiết nhật ký và xác nhận', () => {
  it('chỉ huy trưởng thấy nội dung, cảnh báo lũy kế, sự việc sinh lệnh dừng (PL-08) và xác nhận được; không có cột đơn giá', async () => {
    const s = server({ '/api/toi': CHT, ...DETAIL_ROUTES, '/api/nhat-ky/d1': DIARY, 'POST /api/nhat-ky/d1/xac-nhan': { ...DIARY, status: 'DA_XAC_NHAN' }, 'POST /api/nhat-ky/d1/tu-choi': { ...DIARY, status: 'TU_CHOI' } });
    render(<DiaryDetailPage id="d1" queue={newQueue()} />);
    const table = await screen.findByRole('table', { name: 'Công việc trong ngày' });
    expect(await within(table).findByText('AF.11213')).toBeInTheDocument();
    expect(within(table).getByText('Bệ trụ T1 · Bệ trụ · Km1+250')).toBeInTheDocument();
    expect(within(table).getByText('12,5')).toBeInTheDocument();
    expect(within(table).queryByText(/Đơn giá|Thành tiền/)).not.toBeInTheDocument();
    expect(screen.getByText(/lũy kế 812.5000 vượt khối lượng hợp đồng/)).toBeInTheDocument();
    expect(screen.getByText(/Sự việc này sinh lệnh dừng thi công \(PL-08\)/)).toBeInTheDocument();
    expect(screen.getByText('Còn chờ xác nhận của: chỉ huy trưởng.')).toBeInTheDocument();

    const box = await screen.findByRole('group', { name: 'Xác nhận nhật ký' });
    // Từ chối phải có ý kiến.
    fireEvent.click(within(box).getByRole('button', { name: 'Từ chối' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Từ chối thì cần ghi ý kiến');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.change(within(box).getByLabelText('Ý kiến (bắt buộc khi từ chối)'), { target: { value: 'Đã kiểm tra hiện trường' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/nhat-ky/d1/xac-nhan')).toBe(true));
    expect(bodyOf(s.calls.find((c) => c.url === '/api/nhat-ky/d1/xac-nhan')!)).toEqual({ yKien: 'Đã kiểm tra hiện trường' });
  });

  it('người lập không có nút tự xác nhận (IAM-02)', async () => {
    server({ '/api/toi': { ...ME, vaiTro: [{ ...ME.vaiTro[0], quyen: ['DU_AN_XEM', 'NHAT_KY_LAP', 'NHAT_KY_XAC_NHAN'] }] }, ...DETAIL_ROUTES, '/api/nhat-ky/d1': DIARY });
    render(<DiaryDetailPage id="d1" queue={newQueue()} />);
    expect(await screen.findByText('Bạn là người lập nên không tự xác nhận nhật ký này.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Xác nhận nhật ký' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xác nhận' })).not.toBeInTheDocument();
  });

  it('PL-01: nháp thiếu trường bắt buộc thì hiện các mục thiếu; bấm gửi xác nhận, máy chủ từ chối kèm danh sách', async () => {
    const nhap = { ...DIARY, status: 'NHAP', round: 0, submittedAt: null, conThieuXacNhan: [], thieuTruongBatBuoc: ['Thiếu: Thiết bị trong ngày.'] };
    server({
      '/api/toi': ME,
      ...DETAIL_ROUTES,
      '/api/nhat-ky/d1': nhap,
      'POST /api/nhat-ky/d1/gui-xac-nhan': () => ({ status: 400, body: { message: 'Nhật ký còn thiếu trường bắt buộc theo mẫu của dự án (PL-01), chưa gửi xác nhận được.', chiTiet: ['Thiếu: Thiết bị trong ngày.'] } }),
    });
    render(<DiaryDetailPage id="d1" queue={newQueue()} />);
    expect(await screen.findByRole('note', { name: 'Mục bắt buộc còn thiếu' })).toHaveTextContent('Thiếu: Thiết bị trong ngày.');
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi xác nhận' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('chưa gửi xác nhận được. Thiếu: Thiết bị trong ngày.');
  });

  it('sửa nháp trên máy chủ: chép về máy thành nháp cùng khóa đồng bộ, gắn với nhật ký đã có', async () => {
    const queue = newQueue();
    server({ '/api/toi': ME, ...DETAIL_ROUTES, '/api/nhat-ky/d1': { ...DIARY, status: 'TU_CHOI', conThieuXacNhan: [] } });
    render(<DiaryDetailPage id="d1" queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa nhật ký' }));
    expect(window.location.hash).toBe('#/du-an/p1/nhat-ky/lap/khoa-da-gui-01');
    expect(queue.get('khoa-da-gui-01')).toMatchObject({ nhatKyId: 'd1', trangThai: 'TRONG_MAY', ngay: '2026-11-20', noiDung: { hopDongId: 'c1', congViec: [{ dongBoqKey: 'k1', khoiLuong: '12,5', lyTrinhTu: 'Km1+250' }], nhanLuc: [{ ten: 'Thợ bê tông', soLuong: '8' }] } });
  });

  it('nhật ký đã xác nhận: người lập có nút đính chính; bản đã có bản đính chính thì báo và giữ nguyên', async () => {
    server({ '/api/toi': ME, ...DETAIL_ROUTES, '/api/nhat-ky/d1': { ...DIARY, status: 'DA_XAC_NHAN', conThieuXacNhan: [] } });
    const first = render(<DiaryDetailPage id="d1" queue={newQueue()} />);
    expect(await screen.findByRole('link', { name: 'Đính chính' })).toHaveAttribute('href', '#/nhat-ky/d1/dinh-chinh');
    expect(screen.queryByRole('button', { name: 'Sửa nhật ký' })).not.toBeInTheDocument();
    first.unmount();
    server({ '/api/toi': ME, ...DETAIL_ROUTES, '/api/nhat-ky/d1': { ...DIARY, status: 'DA_XAC_NHAN', conThieuXacNhan: [], dinhChinhBoi: [{ id: 'd2', status: 'CHO_XAC_NHAN', correctionReason: 'Ghi nhầm khối lượng' }] } });
    render(<DiaryDetailPage id="d1" queue={newQueue()} />);
    expect(await screen.findByText(/Bản này được giữ nguyên để đối chiếu/)).toHaveTextContent('Ghi nhầm khối lượng');
    expect(screen.queryByRole('link', { name: 'Đính chính' })).not.toBeInTheDocument();
  });
});

describe('Lịch nhật ký, lũy kế khối lượng, lệnh dừng', () => {
  it('tuần của tháng bắt đầu từ thứ Hai', () => {
    const weeks = monthWeeks('2026-11'); // 01/11/2026 là Chủ nhật
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it('lịch theo dự án: mỗi ngày hiện nhật ký và trạng thái, có đường dẫn tới chi tiết', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T03:00:00.000Z'));
    try {
      const s = server({
        '/api/du-an/p1/nhat-ky': [
          { id: 'd1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', status: 'DA_XAC_NHAN', authorId: 'u1', nguoiLap: 'Kỹ thuật giả lập', correctsDiaryId: null, soDong: { congViec: 1, nhanLucThietBi: 2, vatTu: 0 } },
          { id: 'd2', date: '2026-11-20T00:00:00.000Z', shift: 'CA_DEM', status: 'CHO_XAC_NHAN', authorId: 'u3', nguoiLap: 'Kỹ thuật ca đêm', correctsDiaryId: null, soDong: { congViec: 1, nhanLucThietBi: 0, vatTu: 0 } },
        ],
      });
      render(<DiaryCalendar projectId="p1" />);
      const link = await screen.findByRole('link', { name: 'Kỹ thuật ca đêm (ca đêm)' });
      expect(link).toHaveAttribute('href', '#/nhat-ky/d2');
      const cell = link.closest('td')!;
      expect(cell).toHaveAttribute('data-ngay', '2026-11-20');
      expect(within(cell).getByText('Đã xác nhận')).toBeInTheDocument();
      expect(within(cell).getByText('Chờ xác nhận')).toBeInTheDocument();
      expect(s.calls[0].url).toBe('/api/du-an/p1/nhat-ky?tuNgay=2026-11-01&denNgay=2026-11-30');
      expect(screen.getByText('Tháng 11/2026')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Tháng sau' })).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lũy kế theo dòng BOQ: dòng vượt khối lượng hợp đồng được tô và cảnh báo, không có đơn giá', async () => {
    server({
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
      '/api/hop-dong/c1/nhat-ky/luy-ke': {
        denNgay: '2026-11-26', phienBan: { seq: 0, number: 'HĐ-GL-01' },
        dong: [
          { lineKey: 'k1', maHieu: 'AF.11213', noiDung: 'Bê tông bệ trụ', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKe: '812.5000', conLai: '-12.5000', vuot: true },
          { lineKey: 'k2', maHieu: 'AF.61120', noiDung: 'Cốt thép bệ trụ', donVi: 'tấn', khoiLuongHopDong: '95.0000', luyKe: '40.2500', conLai: '54.7500', vuot: false },
        ],
        canhBao: ['Dòng BOQ "Bê tông bệ trụ": lũy kế 812.5000 vượt khối lượng hợp đồng 800.0000.'],
      },
    });
    render(<CumulativeView projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Lũy kế khối lượng' });
    const over = within(table).getByText('Bê tông bệ trụ').closest('tr')!;
    expect(over).toHaveClass('ui-dong-loi');
    expect(within(over).getByText('812,5')).toBeInTheDocument();
    expect(within(over).getByText('-12,5')).toBeInTheDocument();
    expect(within(table).getByText('Cốt thép bệ trụ').closest('tr')).not.toHaveClass('ui-dong-loi');
    expect(screen.getByText(/lũy kế 812.5000 vượt khối lượng hợp đồng 800.0000\./)).toBeInTheDocument();
    expect(within(table).queryByText(/Đơn giá|Thành tiền/)).not.toBeInTheDocument();
  });

  it('PL-08: hạng mục có lệnh dừng hiện trạng thái dừng; chưa ghi điều kiện thì chưa có nút cho thi công lại', async () => {
    const order = { id: 'o1', wbsNodeId: 'w1', diaryId: 'd1', reason: 'Sự việc an toàn mức nặng ngày 2026-11-20: Sập giàn giáo', resumeConditions: null, status: 'DANG_DUNG', issuedAt: '2026-11-20T10:30:00.000Z', resumeEvidence: null, resumedAt: null };
    let current = order;
    const s = server({
      '/api/toi': CHT,
      '/api/du-an/p1/hang-muc/trang-thai-thi-cong': { dungToanDuAn: false, hangMuc: [{ id: 'w1', ma: 'T1', ten: 'Trụ T1', trangThai: 'DUNG_THI_CONG', lenhDungId: 'o1' }, { id: 'w2', ma: 'T1.1', ten: 'Bệ trụ T1', trangThai: 'DUNG_THI_CONG', lenhDungId: 'o1' }, { id: 'w3', ma: 'T2', ten: 'Trụ T2', trangThai: 'DANG_THI_CONG', lenhDungId: null }] },
      '/api/du-an/p1/hang-muc': LISTS['/api/du-an/p1/hang-muc'],
      '/api/du-an/p1/lenh-dung': () => ({ body: [current] }),
      'PATCH /api/lenh-dung/o1': (init: RequestInit) => {
        current = { ...order, resumeConditions: bodyOf(init).dieuKienThiCongLai };
        return { body: current };
      },
      'POST /api/lenh-dung/o1/cho-thi-cong-lai': { ...order, status: 'DA_CHO_THI_CONG_LAI' },
    });
    render(<StopOrders projectId="p1" />);
    const stopped = await screen.findByRole('list', { name: 'Hạng mục đang dừng' });
    expect(stopped).toHaveTextContent('T1 Trụ T1');
    expect(stopped).toHaveTextContent('T1.1 Bệ trụ T1'); // hạng mục con dừng theo
    expect(stopped).not.toHaveTextContent('Trụ T2');
    const card = (await screen.findByText(/Sập giàn giáo/)).closest('li')!;
    expect(card).toHaveTextContent('chưa ghi — chưa thể cho thi công lại');
    expect(within(card).queryByRole('button', { name: 'Cho thi công lại' })).not.toBeInTheDocument();

    fireEvent.change(within(card).getByLabelText('Điều kiện cho thi công lại'), { target: { value: 'Dựng lại giàn giáo, nghiệm thu an toàn' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Ghi điều kiện' }));
    const resume = await screen.findByRole('button', { name: 'Cho thi công lại' });
    fireEvent.change(screen.getByLabelText('Chứng cứ các điều kiện đã đáp ứng'), { target: { value: 'Biên bản kiểm tra giả lập số 01' } });
    fireEvent.click(resume);
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/lenh-dung/o1/cho-thi-cong-lai')).toBe(true));
    expect(bodyOf(s.calls.find((c) => c.url === '/api/lenh-dung/o1/cho-thi-cong-lai')!)).toEqual({ chungCu: 'Biên bản kiểm tra giả lập số 01' });
  });
});

// Việc M2-4 (docs/41 mục 3 "AI", mục 6 bài 7).
describe('AI đề xuất trong nhật ký (PL-18)', () => {
  const PROPOSAL = {
    deXuatId: 'ai-1', nhan: 'AI đề xuất', nhaCungCap: { ma: 'quy-tac-noi-bo', ten: 'Tách câu theo quy tắc (chạy trong máy chủ, không gọi dịch vụ ngoài)', goiRaNgoai: false }, ghiChu: null,
    congViec: [
      { moTa: 'Sáng đổ bê tông bệ trụ 12,5 khối', khoiLuong: '12.5', donVi: 'm3', dongBoqKey: null, hangMucId: 'w2', cauGoc: 'sáng đổ bê tông bệ trụ 12,5 khối' },
      { moTa: 'Chiều lắp cốt thép', khoiLuong: null, donVi: null, dongBoqKey: null, hangMucId: null, cauGoc: 'chiều lắp cốt thép' },
    ],
    suViec: [{ loai: 'AN_TOAN', mucDo: 'NHE', moTa: 'Một công nhân bị ngã xây xát nhẹ', hangMucId: null, cauGoc: 'một công nhân bị ngã xây xát nhẹ' }],
    khongTach: ['trời nổi gió to'],
  };

  it('AI chỉ điền vào nháp kèm nhãn "AI đề xuất"; còn dòng chưa duyệt thì không gửi xác nhận; chấp nhận, sửa, bỏ xong mới gửi được', async () => {
    const queue = newQueue();
    const s = server({
      '/api/toi': ME,
      ...LISTS,
      'POST /api/du-an/p1/nhat-ky/ai/de-xuat': PROPOSAL,
      'POST /api/du-an/p1/nhat-ky': { id: 'd9', status: 'NHAP', daCo: false },
      'POST /api/nhat-ky/d9/gui-xac-nhan': { id: 'd9', status: 'CHO_XAC_NHAN' },
    });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-ai-000001" queue={queue} />);
    const aiButton = await screen.findByRole('button', { name: 'AI đề xuất tách thành công việc, sự việc' });
    // Chưa có ghi chú thì không gọi AI.
    fireEvent.click(aiButton);
    expect(await screen.findByRole('alert')).toHaveTextContent('Hãy nói hoặc gõ ghi chú trước');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Sáng'), { target: { value: 'Nắng' } });
    fireEvent.change(screen.getByLabelText('Ghi chú chung'), { target: { value: 'sáng đổ bê tông bệ trụ 12,5 khối chiều lắp cốt thép' } });
    fireEvent.click(aiButton);
    const note = await screen.findByRole('status', { name: 'Kết quả AI đề xuất' });
    expect(note).toHaveTextContent('AI đề xuất 2 công việc, 1 sự việc');
    expect(note).toHaveTextContent('Câu chưa tách được, bạn tự xử lý: trời nổi gió to.');
    expect(bodyOf(s.calls.find((c) => c.url.endsWith('/ai/de-xuat'))!)).toMatchObject({ vanBan: 'sáng đổ bê tông bệ trụ 12,5 khối chiều lắp cốt thép', hopDongId: null });

    const row1 = screen.getByRole('group', { name: 'Công việc 1' });
    const row2 = screen.getByRole('group', { name: 'Công việc 2' });
    const incident = screen.getByRole('group', { name: 'Sự việc 1' });
    expect(within(row1).getByLabelText('Mô tả công việc')).toHaveValue('Sáng đổ bê tông bệ trụ 12,5 khối');
    expect(within(row1).getByLabelText('Khối lượng')).toHaveValue('12,5');
    expect(within(row1).getByLabelText('Hạng mục')).toHaveValue('w2');
    for (const row of [row1, row2, incident]) expect(within(row).getByText('AI đề xuất')).toBeInTheDocument();
    // Nằm trong nháp của máy với dấu DE_XUAT; chưa có gì được ghi vào nhật ký trên máy chủ.
    expect(queue.get('khoa-ai-000001')!.noiDung.congViec.map((l) => l.ai)).toEqual([{ deXuatId: 'ai-1', trangThai: 'DE_XUAT' }, { deXuatId: 'ai-1', trangThai: 'DE_XUAT' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi xác nhận' }));
    expect(await screen.findByText(/Còn 3 dòng có nhãn "AI đề xuất" chưa được bạn chấp nhận, sửa hoặc bỏ/)).toBeInTheDocument();
    expect(s.calls.filter((c) => c.url === '/api/du-an/p1/nhat-ky')).toHaveLength(0);

    // Chấp nhận dòng 1, sửa dòng 2, bỏ sự việc.
    fireEvent.click(within(row1).getByRole('button', { name: 'Chấp nhận dòng này' }));
    expect(within(row1).getByText('AI đề xuất · bạn đã chấp nhận')).toBeInTheDocument();
    fireEvent.change(within(row2).getByLabelText('Mô tả công việc'), { target: { value: 'Lắp dựng cốt thép thân trụ' } });
    expect(within(row2).getByText('AI đề xuất · bạn đã sửa')).toBeInTheDocument();
    expect(within(row2).queryByRole('button', { name: 'Chấp nhận dòng này' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ sự việc 1' }));

    fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi xác nhận' }));
    await waitFor(() => expect(window.location.hash).toBe('#/nhat-ky/d9'));
    const sent = bodyOf(s.calls.find((c) => c.method === 'POST' && c.url === '/api/du-an/p1/nhat-ky')!);
    expect(sent.congViec).toMatchObject([
      { moTa: 'Sáng đổ bê tông bệ trụ 12,5 khối', khoiLuong: '12.5', ai: { deXuatId: 'ai-1', trangThai: 'DA_CHAP_NHAN' } },
      { moTa: 'Lắp dựng cốt thép thân trụ', ai: { deXuatId: 'ai-1', trangThai: 'DA_SUA' } },
    ]);
    expect(sent.suViec).toEqual([]);
    expect(s.calls.some((c) => c.url === '/api/nhat-ky/d9/gui-xac-nhan')).toBe(true);
  });

  it('chi tiết nhật ký ghi rõ dòng nào do AI đề xuất và người lập đã duyệt chưa', async () => {
    const withAi = {
      ...DIARY, status: 'NHAP', round: 0, conThieuXacNhan: [], aiChoDuyet: 1,
      workLines: [{ ...DIARY.workLines[0], aiProposalId: 'ai-1', aiStatus: 'DA_SUA' }, { ...DIARY.workLines[0], id: 'l2', description: 'Lắp cốt thép', aiProposalId: 'ai-1', aiStatus: 'DE_XUAT' }],
      incidents: [],
    };
    const queue = newQueue();
    server({ '/api/toi': ME, ...DETAIL_ROUTES, '/api/nhat-ky/d1': withAi });
    render(<DiaryDetailPage id="d1" queue={queue} />);
    expect(await screen.findByRole('note', { name: 'AI đề xuất chờ duyệt' })).toHaveTextContent('Còn 1 dòng có nhãn "AI đề xuất"');
    expect(screen.getByText('AI đề xuất · người lập đã sửa')).toBeInTheDocument();
    expect(screen.getByText('AI đề xuất · chưa duyệt')).toBeInTheDocument();
    // Chép về máy để sửa thì giữ nguyên dấu AI của từng dòng.
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa nhật ký' }));
    expect(queue.get('khoa-da-gui-01')!.noiDung.congViec.map((l) => l.ai?.trangThai)).toEqual(['DA_SUA', 'DE_XUAT']);
  });
});

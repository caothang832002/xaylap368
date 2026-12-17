// Việc GD-24b (Zalo nhóm Xây lắp 368, Phi Vt 17/12 — mục 1 và 8a): nháp nhật ký kẹt "Không tìm thấy nhật ký." và form lập
// nhật ký bị chặn cả trang khi mất sóng.
// Mục 1 tái hiện trên bản chạy thật (CSDL giả lập): lưu và gửi xác nhận → máy chủ báo thiếu trường (PL-01) → nháp ở lại máy gắn
// mã nhật ký nháp trên máy chủ → bấm "Xóa nháp" ở trang chi tiết nhật ký → nháp trong máy vẫn trỏ vào mã đã xóa, mọi lần sửa,
// lưu lại đều PUT vào mã đó → 404 "Không tìm thấy nhật ký." mãi; thẻ nháp không có nút xóa (vì đã có mã), trạng thái đồng bộ
// vẫn báo "Không có nháp nào chờ gửi.".
// Mục 8a: form đọc "tôi là ai" qua bản lưu danh mục; điện thoại chưa từng mở form lúc có mạng thì chưa có bản lưu → cả trang
// chỉ hiện "Đang mất mạng và chưa có bản lưu trong máy cho dữ liệu này.".
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { emptyContent } from '../../app/web/src/diary/model';
import { prefetchDiaryForms } from '../../app/web/src/diary/prefetch';
import { DiaryQueue, memoryPhotoStore, type DiaryDraft, type KeyValueStore } from '../../app/web/src/diary/queue';
import { rememberOwner } from '../../app/web/src/offline/field-queue';
import { DiaryDetailPage } from '../../app/web/src/pages/DiaryDetailPage';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { mockServer } from './helpers';

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const LISTS = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [] }],
  '/api/doi-tac': [],
  '/api/hop-dong/c1/boq': { dong: [{ lineKey: 'k1', code: 'AF.11213', description: 'Bê tông bệ trụ', unit: 'm3' }] },
  '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
  '/api/cau-hinh-ca-lam-viec': { danhSach: [] },
};

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const newQueue = () => new DiaryQueue(memoryStore(), memoryPhotoStore());

function draft(change: Partial<DiaryDraft> = {}): DiaryDraft {
  return {
    khoaDongBo: 'khoa-gd24b-01',
    nguoiLapId: 'u1',
    duAnId: 'p1',
    ngay: '2026-12-17',
    ca: 'CA_NGAY',
    noiDung: { ...emptyContent(), thoiTiet: { sang: 'Nắng', chieu: '', dem: '' }, congViec: [{ hangMucId: 'w1', dongBoqKey: '', viTri: '', lyTrinhTu: '', lyTrinhDen: '', moTa: 'Đổ bê tông bệ trụ', khoiLuong: '12', donVi: 'm3' }] },
    trangThai: 'CHO_GUI',
    guiXacNhan: true,
    nhatKyId: null,
    daGhiNoiDung: false,
    nhatKyTrungId: null,
    loi: null,
    anh: [],
    capNhatLuc: '2026-12-17T09:00:00.000Z',
    ...change,
  };
}

let online = true;
function setOnline(value: boolean) {
  online = value;
  act(() => void window.dispatchEvent(new Event(value ? 'online' : 'offline')));
}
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
const NOT_FOUND = () => ({ status: 404, body: { message: 'Không tìm thấy nhật ký.' } });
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

describe('GD-24b mục 1: nháp gắn với nhật ký máy chủ không còn', () => {
  it('máy chủ trả 404 cho mã nhật ký của nháp: đánh dấu "không còn trên máy chủ" kèm lời báo dễ hiểu, không báo lỗi chung', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd-da-xoa' }));
    const s = server({ 'PUT /api/nhat-ky/d-da-xoa': NOT_FOUND, '/api/nhat-ky/d-da-xoa': NOT_FOUND });
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-gd24b-01', ketQua: 'KHONG_CON_TREN_MAY_CHU' }]);
    expect(queue.get('khoa-gd24b-01')).toMatchObject({ trangThai: 'KHONG_CON_TREN_MAY_CHU', nhatKyId: 'd-da-xoa', loi: expect.stringContaining('không còn trên máy chủ') });
    // Không tự gửi lại vào mã cũ ở lượt sau.
    const before = s.calls.length;
    expect(await queue.sync('u1')).toEqual([]);
    expect(s.calls.length).toBe(before);
  });

  it('trình duyệt đang đăng nhập người khác (thẻ khác đăng nhập tài khoản khác): không gửi nháp bằng mã người đó, giữ nháp và báo rõ', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd1' }));
    const s = server({ 'PUT /api/nhat-ky/d1': { id: 'd1' }, 'POST /api/nhat-ky/d1/gui-xac-nhan': { id: 'd1' } });
    const tokenOf = (sub: string) => `${btoa(JSON.stringify({ sub, exp: 9999999999 })).replace(/=+$/, '')}.chu-ky-gia`;
    setToken(tokenOf('u2'));
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-gd24b-01', ketQua: 'KHAC_NGUOI' }]);
    expect(s.calls).toEqual([]);
    expect(queue.get('khoa-gd24b-01')).toMatchObject({ trangThai: 'CHO_GUI', nhatKyId: 'd1' });
    // Đăng nhập lại đúng người lập thì gửi được.
    setToken(tokenOf('u1'));
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-gd24b-01', ketQua: 'DA_GUI', nhatKyId: 'd1' }]);
  });

  it('404 nhưng nhật ký vẫn còn (lỗi khác): giữ báo lỗi như cũ, không coi là mất', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd1', daGhiNoiDung: true }));
    server({ 'POST /api/nhat-ky/d1/gui-xac-nhan': () => ({ status: 404, body: { message: 'Không tìm thấy dữ liệu.' } }), '/api/nhat-ky/d1': { id: 'd1', status: 'NHAP' } });
    const [outcome] = await queue.sync('u1');
    expect(outcome).toMatchObject({ ketQua: 'LOI' });
    expect(queue.get('khoa-gd24b-01')).toMatchObject({ trangThai: 'LOI', nhatKyId: 'd1' });
  });

  it('"Tạo lại từ nháp": gửi lại nội dung trong máy thành nhật ký mới (khóa đồng bộ mới), ảnh gửi lại vào nhật ký mới, rồi gửi xác nhận', async () => {
    const queue = newQueue();
    await queue.photos.put('khoa-gd24b-01/a1', new Blob(['anh']));
    queue.save(draft({ nhatKyId: 'd-da-xoa', daGhiNoiDung: true, trangThai: 'KHONG_CON_TREN_MAY_CHU', loi: 'x', anh: [{ khoa: 'khoa-gd24b-01/a1', ten: 'a.jpg', thoiDiemChup: null, viDo: null, kinhDo: null, daGui: true }] }));
    const s = server({
      'POST /api/du-an/p1/nhat-ky': { id: 'd-moi', status: 'NHAP', daCo: false },
      'POST /api/tep': { id: 'f1' },
      'POST /api/nhat-ky/d-moi/gui-xac-nhan': { id: 'd-moi', status: 'CHO_XAC_NHAN' },
    });
    const fresh = queue.recreate('khoa-gd24b-01')!;
    expect(fresh).not.toBe('khoa-gd24b-01');
    expect(queue.get('khoa-gd24b-01')).toBeNull();
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: fresh, ketQua: 'DA_GUI', nhatKyId: 'd-moi' }]);
    expect(bodyOf(s.calls.find((c) => c.url === '/api/du-an/p1/nhat-ky')!)).toMatchObject({ khoaDongBo: fresh, ngay: '2026-12-17', congViec: [{ moTa: 'Đổ bê tông bệ trụ' }] });
    expect((s.calls.find((c) => c.url === '/api/tep')!.body as FormData).get('doiTuongId')).toBe('d-moi');
    expect(s.calls.some((c) => c.url.includes('d-da-xoa'))).toBe(false);
    expect(queue.list('u1')).toEqual([]);
  });

  it('nháp có cờ "đã ghi nội dung" nhưng chưa có mã nhật ký: tạo nhật ký, không gọi /nhat-ky/null', async () => {
    const queue = newQueue();
    queue.save(draft({ daGhiNoiDung: true, guiXacNhan: true }));
    const s = server({ 'POST /api/du-an/p1/nhat-ky': { id: 'd3', status: 'NHAP', daCo: false }, 'POST /api/nhat-ky/d3/gui-xac-nhan': { id: 'd3' } });
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-gd24b-01', ketQua: 'DA_GUI', nhatKyId: 'd3' }]);
    expect(s.calls.some((c) => c.url.includes('/nhat-ky/null') || c.url.includes('/nhat-ky/undefined'))).toBe(false);
  });

  it('trang Nhật ký: trạng thái đồng bộ không báo "không có gì" khi có nháp lỗi; nháp mất trên máy chủ có nút tạo lại và bỏ', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd-da-xoa', daGhiNoiDung: true, trangThai: 'KHONG_CON_TREN_MAY_CHU', loi: 'Nhật ký này không còn trên máy chủ (có thể đã bị xóa ở trang chi tiết).' }));
    const s = server({
      '/api/toi': ME,
      ...LISTS,
      '/api/du-an/p1/nhat-ky': [],
      'POST /api/du-an/p1/nhat-ky': { id: 'd-moi', status: 'NHAP', daCo: false },
      'POST /api/nhat-ky/d-moi/gui-xac-nhan': { id: 'd-moi', status: 'CHO_XAC_NHAN' },
    });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={queue} />);
    const status = await screen.findByRole('status', { name: 'Trạng thái đồng bộ' });
    await waitFor(() => expect(status).toHaveTextContent('1 nháp máy chủ chưa nhận, cần bạn xem lại bên dưới.'));
    expect(status).not.toHaveTextContent('Không có nháp nào chờ gửi.');
    const card = screen.getByText(/không còn trên máy chủ/).closest('li')!;
    expect(within(card).getByText('Máy chủ không còn nhật ký này')).toBeInTheDocument();
    // Tên ca theo danh mục (Ca 1), không hiện mã cũ "Ca ngày" lệch với danh sách nhật ký trên máy chủ.
    expect(within(card).getByText(/17\/12\/2026 · Ca 1/)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Bỏ nháp' })).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Tạo lại từ nháp' }));
    await waitFor(() => expect(queue.list('u1')).toEqual([]));
    expect(s.calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/du-an/p1/nhat-ky', '/api/nhat-ky/d-moi/gui-xac-nhan']);
    expect(await screen.findByText('Không có nháp nào chờ gửi.')).toBeInTheDocument();
  });

  it('nháp đã kẹt từ bản cũ ("Không tìm thấy nhật ký.", trạng thái LOI): mở trang Nhật ký thì hỏi lại máy chủ và hiện lối ra', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd-da-xoa', daGhiNoiDung: true, trangThai: 'LOI', loi: 'Không tìm thấy nhật ký.' }));
    server({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky': [], '/api/nhat-ky/d-da-xoa': NOT_FOUND });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={queue} />);
    expect(await screen.findByRole('button', { name: 'Tạo lại từ nháp' })).toBeInTheDocument();
    expect(queue.get('khoa-gd24b-01')).toMatchObject({ trangThai: 'KHONG_CON_TREN_MAY_CHU' });
    expect(screen.queryByText('Không tìm thấy nhật ký.')).not.toBeInTheDocument();
  });

  it('trang Nhật ký: nháp máy chủ từ chối (thiếu trường PL-01) được đếm ở trạng thái đồng bộ, có đường tới nhật ký trên máy chủ và nút bỏ bản trong máy', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd1', daGhiNoiDung: true, trangThai: 'LOI', loi: 'Nhật ký còn thiếu trường bắt buộc theo mẫu của dự án (PL-01).' }));
    server({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky': [], '/api/nhat-ky/d1': { id: 'd1', status: 'NHAP' } });
    render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={queue} />);
    const status = await screen.findByRole('status', { name: 'Trạng thái đồng bộ' });
    await waitFor(() => expect(status).toHaveTextContent('1 nháp máy chủ chưa nhận'));
    const card = screen.getByText(/thiếu trường bắt buộc/).closest('li')!;
    expect(within(card).getByRole('link', { name: 'Xem nhật ký trên máy chủ' })).toHaveAttribute('href', '#/nhat-ky/d1');
    fireEvent.click(within(card).getByRole('button', { name: 'Bỏ bản trong máy' }));
    await waitFor(() => expect(queue.list('u1')).toEqual([]));
  });

  it('xóa nháp nhật ký ở trang chi tiết thì bỏ luôn nháp trong máy đang gắn với nó (không còn nháp mồ côi)', async () => {
    const queue = newQueue();
    queue.save(draft({ khoaDongBo: 'khoa-da-gui-01', nhatKyId: 'd1', daGhiNoiDung: true, trangThai: 'LOI', loi: 'Thiếu trường.' }));
    queue.save(draft({ khoaDongBo: 'khoa-khac', nhatKyId: 'd2', trangThai: 'LOI' }));
    const DIARY = {
      id: 'd1', projectId: 'p1', contractId: null, date: '2026-12-17T00:00:00.000Z', shift: 'CA_NGAY', shiftCode: 'CA_1', tenCa: 'Ca 1', authorId: 'u1', nguoiLap: 'Kỹ thuật giả lập',
      status: 'NHAP', round: 0, syncKey: 'khoa-da-gui-01', weatherMorning: 'Nắng', weatherAfternoon: null, weatherNight: null, generalNote: null, submittedAt: null,
      workLines: [], resources: [], materials: [], incidents: [], confirmations: [], canhBao: [], thieuTruongBatBuoc: [], conThieuXacNhan: [], dinhChinhBoi: [], aiChoDuyet: 0, correctsDiaryId: null,
    };
    const s = server({ '/api/toi': ME, '/api/nhat-ky/d1': DIARY, '/api/du-an/p1': LISTS['/api/du-an/p1'], '/api/du-an/p1/hang-muc': [], 'DELETE /api/nhat-ky/d1': { daXoa: true }, '/api/tep*': [] });
    render(<DiaryDetailPage id="d1" queue={queue} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa nháp' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/nhat-ky'));
    expect(s.calls.some((c) => c.method === 'DELETE' && c.url === '/api/nhat-ky/d1')).toBe(true);
    expect(queue.get('khoa-da-gui-01')).toBeNull();
    expect(queue.get('khoa-khac')).not.toBeNull();
  });

  it('form lập nhật ký: mở nháp mất trên máy chủ thì báo rõ, "Tạo lại từ nháp" gửi thành nhật ký mới và mở nhật ký đó', async () => {
    const queue = newQueue();
    queue.save(draft({ nhatKyId: 'd-da-xoa', daGhiNoiDung: true, trangThai: 'KHONG_CON_TREN_MAY_CHU', loi: 'x', guiXacNhan: false }));
    const s = server({ '/api/toi': ME, ...LISTS, 'POST /api/du-an/p1/nhat-ky': { id: 'd-moi', status: 'NHAP', daCo: false } });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-gd24b-01" queue={queue} />);
    expect(await screen.findByText('Máy chủ không còn nhật ký này')).toBeInTheDocument();
    // Lưu thường không gửi vào mã cũ.
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText(/Hãy bấm "Tạo lại từ nháp" hoặc "Bỏ nháp"/)).toBeInTheDocument();
    expect(s.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo lại từ nháp' }));
    await waitFor(() => expect(window.location.hash).toBe('#/nhat-ky/d-moi'));
    expect(s.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/du-an/p1/nhat-ky']);
  });

  it('form lập nhật ký: ngày, ca đã có nhật ký trên máy chủ thì báo rõ kèm đường mở nhật ký đó', async () => {
    const queue = newQueue();
    server({ '/api/toi': ME, ...LISTS, 'POST /api/du-an/p1/nhat-ky': () => ({ status: 409, body: { message: 'Bạn đã có nhật ký cho ngày và ca này.', nhatKyDaCoId: 'd-cu' } }) });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-trung-01" queue={queue} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm công việc' }));
    fireEvent.change(screen.getByLabelText('Mô tả công việc'), { target: { value: 'Đào hố móng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByRole('link', { name: 'Mở nhật ký đã có trên máy chủ' })).toHaveAttribute('href', '#/nhat-ky/d-cu');
  });
});

describe('GD-24b mục 5 (kịch bản 8a): lập nhật ký khi mất sóng', () => {
  it('mất sóng, chưa từng mở form lúc có mạng: vẫn hiện form tối thiểu, lưu được nháp chờ gửi; có sóng lại thì gửi', async () => {
    const queue = newQueue();
    rememberOwner('u1'); // khung ứng dụng ghi nhớ người đăng nhập lúc còn mạng
    online = false;
    const s = server({ '/api/toi': ME, ...LISTS, 'POST /api/du-an/p1/nhat-ky': { id: 'd9', status: 'NHAP', daCo: false }, 'POST /api/tep': { id: 'f9' } });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-mat-song-01" queue={queue} />);
    expect(await screen.findByText(/Đang mất mạng\. Nháp và ảnh lưu trong máy/)).toBeInTheDocument();
    expect(screen.queryByText('Đang mất mạng và chưa có bản lưu trong máy cho dữ liệu này.')).not.toBeInTheDocument();
    expect(await screen.findByText(/Chưa tải được danh mục hợp đồng, hạng mục, mẫu nhật ký/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm công việc' }));
    fireEvent.change(screen.getByLabelText('Mô tả công việc'), { target: { value: 'Cốt thép bệ trụ T4' } });
    fireEvent.change(screen.getByLabelText('Khối lượng'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Chụp ảnh'), { target: { files: [new File(['anh'], 'cot-thep.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText(/cot-thep\.jpg/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText(/Đã lưu trong máy\. Chưa gửi được lên máy chủ; phần mềm sẽ tự gửi khi có mạng\./)).toBeInTheDocument();
    expect(queue.get('khoa-mat-song-01')).toMatchObject({ trangThai: 'CHO_GUI', nguoiLapId: 'u1', ngay: expect.any(String), noiDung: { congViec: [{ moTa: 'Cốt thép bệ trụ T4', khoiLuong: '3' }] } });
    setOnline(true);
    expect(await queue.sync('u1')).toEqual([{ khoaDongBo: 'khoa-mat-song-01', ketQua: 'DA_GUI', nhatKyId: 'd9' }]);
    const upload = s.calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!.body as FormData;
    expect(upload.get('doiTuongId')).toBe('d9');
  });

  it('lưu sẵn lúc có mạng cho dự án được lập nhật ký: mất sóng sau đó vẫn chọn được hợp đồng, dòng BOQ, hạng mục', async () => {
    const s = server({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky': [] });
    await prefetchDiaryForms(ME, ['p1', 'p-khong-quyen']);
    expect(s.calls.some((c) => c.url.startsWith('/api/du-an/p-khong-quyen'))).toBe(false);
    expect(s.calls.some((c) => c.url.startsWith('/api/hop-dong/c1/boq?ngay='))).toBe(true);
    // Gọi lại ngay thì không tải lại (mốc 6 giờ).
    const count = s.calls.length;
    await prefetchDiaryForms(ME, ['p1']);
    expect(s.calls.length).toBe(count);

    online = false;
    const queue = newQueue();
    render(<DiaryEditPage projectId="p1" syncKey="khoa-luu-san-01" queue={queue} />);
    expect(await screen.findByRole('option', { name: 'HĐ-GL-01' })).toBeInTheDocument();
    expect(screen.queryByText(/Chưa tải được danh mục/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm công việc' }));
    expect(await screen.findByRole('option', { name: 'AF.11213 — Bê tông bệ trụ (m3)' })).toBeInTheDocument();
  });
});

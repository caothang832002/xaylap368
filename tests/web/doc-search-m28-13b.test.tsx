// M28-13b (docs/61 mục 4.8, 6; PL-17, PL-18 — CHUA-DOI-CHIEU): màn hình tìm theo nghĩa — nhãn "khớp nội dung ảnh", "trang … (theo nghĩa)",
// "nghe thấy ở phút …", "cảnh ở giây …", nút phát từ đúng giây, trang mở tài liệu nhảy tới giây đó; Quản trị → Kho hồ sơ → Tìm theo nghĩa
// (cấu hình, chỉ nhận địa chỉ trên chính máy chủ, trạng thái chỉ mục, nút Chạy ngay). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { isLocalModelAddress, semanticConfigProblems, type TimTheoNghiaConfig } from '../../app/web/src/admin/docstore-admin';
import { previewKindOf } from '../../app/web/src/docstore/model';
import { clockText, MATCH_LABELS, openLabel, openPath, playSecond, semanticText, type ParsedFilters, type SearchHit, type SearchResponse } from '../../app/web/src/docstore/search-model';
import { DocStoreAdminTab } from '../../app/web/src/pages/DocStoreAdmin';
import { MediaPlayer } from '../../app/web/src/pages/DocStoreDetail';
import { DocSearchPage } from '../../app/web/src/pages/DocSearchPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const FILTERS: ParsedFilters = { loai: null, duAn: null, hangMuc: null, donVi: null, chieu: null, tuNgay: null, denNgay: null, noiGui: null, tuKhoa: ['công nhân', 'đổ bê tông', 'ban đêm'] };
const BASE: Omit<SearchHit, 'taiLieuId' | 'ten' | 'tep' | 'trang' | 'khop' | 'khopNghia' | 'trichDoan'> = {
  phamVi: 'DU_AN', duAn: { id: 'p1', ma: 'GL-01', ten: 'Cầu giả lập' }, thuMuc: { id: 'tm-1', ten: 'Ảnh hiện trường' }, loai: null, doMat: 'BINH_THUONG',
  trangThai: 'HIEN_HANH', soVanBan: null, ngayVanBan: null, trichYeu: null,
};
const PHOTO: SearchHit = { ...BASE, taiLieuId: 'tl-anh', ten: 'Ảnh hiện trường số 1', tep: { id: 't1', tenTep: 'anh-01.png', phienBanId: 'pb1' }, trang: 1, khop: 'NGHIA', khopNghia: { loai: 'ANH', trang: 1, giayBatDau: null, giayKetThuc: null, diem: 8100 }, trichDoan: null };
const SCAN: SearchHit = { ...BASE, taiLieuId: 'tl-scan', ten: 'Bản vẽ scan', tep: { id: 't2', tenTep: 'ban-ve.pdf', phienBanId: 'pb2' }, trang: 3, khop: 'NGHIA', khopNghia: { loai: 'TRANG', trang: 3, giayBatDau: null, giayKetThuc: null, diem: 7000 }, trichDoan: null };
const AUDIO: SearchHit = { ...BASE, taiLieuId: 'tl-ghi-am', ten: 'Ghi âm họp giao ban', tep: { id: 't3', tenTep: 'hop.m4a', phienBanId: 'pb3' }, trang: null, khop: 'NGHIA', khopNghia: { loai: 'AM_THANH', trang: null, giayBatDau: 120, giayKetThuc: 180, diem: 6500 }, trichDoan: null };
const VIDEO: SearchHit = { ...BASE, taiLieuId: 'tl-video', ten: 'Video công trường', tep: { id: 't4', tenTep: 'flycam.mp4', phienBanId: 'pb4' }, trang: null, khop: 'NGHIA', khopNghia: { loai: 'VIDEO', trang: null, giayBatDau: 15, giayKetThuc: 20, diem: 6000 }, trichDoan: null };
const TEXT_HIT: SearchHit = { ...BASE, taiLieuId: 'tl-chu', ten: 'Biên bản đổ bê tông ban đêm', tep: { id: 't5', tenTep: 'bb.pdf', phienBanId: 'pb5' }, trang: 2, khop: 'NOI_DUNG', khopNghia: null, trichDoan: { chu: 'đổ bê tông ban đêm', toSang: [[0, 2]] } };

function response(patch: Partial<SearchResponse> = {}): SearchResponse {
  return {
    nhatKyId: '22222222-2222-4222-8222-222222222222', nhaCungCap: 'MAU_CAU', boLoc: FILTERS, boLocDaHieu: ['Từ khóa: công nhân, đổ bê tông, ban đêm'],
    tong: 5, trang: 1, soDong: 20, ketQua: [TEXT_HIT, PHOTO, SCAN, AUDIO, VIDEO], thongBao: null, nhaCungCapNghia: 'MAY_CHU_TAI_CHO', ...patch,
  };
}

const CONFIG: TimTheoNghiaConfig = {
  bat: false, diaChi: '', moHinh: 'google/embeddinggemma-2', loaiTep: ['pdf', 'png', 'mp3', 'mp4'], dungLuongToiDaMb: 500,
  gioChay: { tu: '19:00', den: '06:00' }, soDoanToiDaMoiTep: 2000, diemToiThieu: 3500, soKetQuaNghiaToiDa: 200, anhNhatKy: true,
};

describe('M28-13b tìm theo nghĩa — hàm thuần', () => {
  it('nhãn chỗ khớp nghĩa, giờ phát, chữ nút và đường dẫn mở đúng giây', () => {
    expect(MATCH_LABELS.NGHIA).toBe('Khớp theo nghĩa');
    expect(semanticText(PHOTO.khopNghia)).toBe('khớp nội dung ảnh');
    expect(semanticText(SCAN.khopNghia)).toBe('trang 3 (theo nghĩa)');
    expect(semanticText(AUDIO.khopNghia)).toBe('nghe thấy ở phút 2:00');
    expect(semanticText(VIDEO.khopNghia)).toBe('cảnh ở giây 15');
    expect(semanticText(null)).toBeNull();
    expect(clockText(125)).toBe('2:05');
    expect(clockText(3725)).toBe('1:02:05');
    expect(playSecond(AUDIO)).toBe(120);
    expect(playSecond(SCAN)).toBeNull();
    expect(openLabel(AUDIO)).toBe('Nghe từ 2:00');
    expect(openLabel(VIDEO)).toBe('Xem từ giây 15');
    expect(openLabel(SCAN)).toBe('Mở đúng trang 3');
    expect(openPath(AUDIO)).toBe('tim-ho-so/mo/tl-ghi-am/giay/120');
    expect(openPath(SCAN)).toBe('tim-ho-so/mo/tl-scan/trang/3');
    expect(openPath({ taiLieuId: 'x', trang: null })).toBe('tim-ho-so/mo/x');
    expect(parseRoute('#/tim-ho-so/mo/tl-ghi-am/giay/120')).toEqual({ page: 'mo-ho-so', id: 'tl-ghi-am', trang: null, giay: 120 });
    expect(parseRoute('#/tim-ho-so/mo/tl-ghi-am/giay/abc')).toEqual({ page: 'mo-ho-so', id: 'tl-ghi-am', trang: null, giay: null });
    expect(parseRoute('#/tim-ho-so/mo/tl-scan/trang/3')).toEqual({ page: 'mo-ho-so', id: 'tl-scan', trang: 3 });
  });

  it('xem trực tuyến cả ghi âm và video', () => {
    expect(previewKindOf('audio/mp4', 'hop.m4a')).toBe('am-thanh');
    expect(previewKindOf(null, 'ghi-am.MP3')).toBe('am-thanh');
    expect(previewKindOf('video/mp4', 'flycam.mp4')).toBe('video');
    expect(previewKindOf(null, 'ban-ve.pdf')).toBe('pdf');
    expect(previewKindOf(null, 'bang.xlsx')).toBeNull();
  });

  it('PL-17: cấu hình chỉ nhận tiến trình mô hình trên chính máy chủ; bật phải có địa chỉ; các số trong giới hạn', () => {
    expect(isLocalModelAddress('http://127.0.0.1:8765')).toBe(true);
    expect(isLocalModelAddress('http://[::1]:8765')).toBe(true);
    expect(isLocalModelAddress('https://embed.example.com')).toBe(false);
    expect(semanticConfigProblems(CONFIG)).toEqual([]);
    expect(semanticConfigProblems({ ...CONFIG, bat: true })).toEqual(['Muốn bật tìm theo nghĩa phải ghi địa chỉ tiến trình mô hình đã cài trên máy chủ.']);
    expect(semanticConfigProblems({ ...CONFIG, diaChi: 'https://embed.example.com' })[0]).toMatch(/trên chính máy chủ/);
    expect(semanticConfigProblems({ ...CONFIG, loaiTep: [], diemToiThieu: 20_000 })).toEqual(['Chọn ít nhất một loại tệp.', 'Điểm tối thiểu từ 0 đến 10.000.']);
  });
});

describe('M28-13b tìm theo nghĩa — màn hình', () => {
  it('kết quả khớp nghĩa có nhãn ảnh, trang, phút, giây; nút phát đúng chỗ; khớp chữ giữ nguyên như M28-12', async () => {
    mockServer({ 'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [] }, 'POST /api/kho-ho-so/tim-bang-loi': response() });
    render(<DocSearchPage q="ảnh công nhân đổ bê tông ban đêm" />);
    const results = await screen.findByRole('list', { name: 'Kết quả tìm' });
    expect(screen.getByText(/Có tìm theo nghĩa/)).toBeInTheDocument();
    const items = within(results).getAllByRole('listitem');
    expect(within(items[0]!).getByText('đổ').tagName).toBe('MARK');
    expect(within(items[0]!).queryByText(/theo nghĩa/)).toBeNull();
    expect(within(items[1]!).getByText('khớp nội dung ảnh')).toBeInTheDocument();
    expect(within(items[1]!).getByText(/Khớp theo nghĩa/)).toBeInTheDocument();
    expect(within(items[2]!).getByText('trang 3 (theo nghĩa)')).toBeInTheDocument();
    expect(within(items[2]!).getByRole('link', { name: 'Mở đúng trang 3' })).toHaveAttribute('href', '#/tim-ho-so/mo/tl-scan/trang/3');
    expect(within(items[3]!).getByText('nghe thấy ở phút 2:00')).toBeInTheDocument();
    expect(within(items[3]!).getByRole('link', { name: 'Nghe từ 2:00' })).toHaveAttribute('href', '#/tim-ho-so/mo/tl-ghi-am/giay/120');
    expect(within(items[4]!).getByText('cảnh ở giây 15')).toBeInTheDocument();
    expect(within(items[4]!).getByRole('link', { name: 'Xem từ giây 15' })).toHaveAttribute('href', '#/tim-ho-so/mo/tl-video/giay/15');
  });

  it('tìm theo nghĩa chưa bật: không có dòng báo tìm theo nghĩa, không có nhãn', async () => {
    mockServer({ 'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [] }, 'POST /api/kho-ho-so/tim-bang-loi': response({ nhaCungCapNghia: null, tong: 1, ketQua: [TEXT_HIT] }) });
    render(<DocSearchPage q="đổ bê tông ban đêm" />);
    await screen.findByRole('list', { name: 'Kết quả tìm' });
    expect(screen.queryByText(/Có tìm theo nghĩa/)).toBeNull();
    expect(screen.queryByText(/theo nghĩa/)).toBeNull();
  });

  it('khung phát ghi âm, video nhảy tới đúng giây khi tệp sẵn sàng', () => {
    const { container, rerender } = render(<MediaPlayer kind="am-thanh" url="blob:gia-lap" fileName="hop.m4a" startSecond={120} />);
    const audio = container.querySelector('audio')!;
    expect(audio).toHaveAttribute('src', 'blob:gia-lap#t=120');
    expect(screen.getByRole('status')).toHaveTextContent('Phát từ giây 120');
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(120);
    rerender(<MediaPlayer kind="video" url="blob:gia-lap" fileName="flycam.mp4" startSecond={null} />);
    expect(container.querySelector('video')).toHaveAttribute('src', 'blob:gia-lap');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('Quản trị → Kho hồ sơ → Tìm theo nghĩa: trạng thái chỉ mục, Chạy ngay, địa chỉ ngoài máy chủ thì báo và không gửi, lưu đúng phần cấu hình', async () => {
    const NODES = [{ ma: '01', ten: 'Pháp lý doanh nghiệp', maCha: null, thuTu: 1, tuGom: null, loaiMacDinh: null, doMatMacDinh: null, quyenXem: null }];
    const TRICH = { bat: true, soTrangOcrToiDa: 200, kyTuToiThieuMoiTrang: 20, soTrangLon: 50, gioChayLon: { tu: '19:00', den: '06:00' }, mau: { so: ['^So (.+)$'], ngay: ['(?<d>\\d+)/(?<m>\\d+)/(?<y>\\d+)'], trichYeu: ['^V/v (.+)$'], noiBanHanh: ['^(.+)$'], nguoiKy: ['^(.+)$'] } };
    const base = { cayMauCongTy: NODES, cayMauDonVi: NODES, loaiHoSo: [], thoiHanLuu: [], trichChu: TRICH, tuDienTim: [], timTheoNghia: CONFIG };
    const VAN_THU = { doKhan: [{ ma: 'THUONG', ten: 'Thường', hanNgayLamViec: 7 }], doKhanMacDinh: 'THUONG', cachNhanGui: [], soCongTy: [], soDuAn: [], noiBanHanh: 'Công ty giả lập' };
    const server = mockServer({
      'GET /api/cau-hinh/kho-ho-so': { ...base, macDinh: base },
      'GET /api/cau-hinh/van-thu': { giaTri: VAN_THU, macDinh: VAN_THU },
      'GET /api/kho-ho-so/quan-tri/tai-lieu-mat': [],
      'GET /api/kho-ho-so/tim-theo-nghia/trang-thai': {
        bat: false, daCaiTienTrinh: false, dangChay: false, trongKhungGio: false, moHinh: 'google/embeddinggemma-2',
        viec: { cho: 4, dangChay: 0, xong: 10, loi: 1 }, soDoan: 37, loiGanNhat: [{ tepId: 't9', tenTep: 'hong.mp4', loi: 'Tiến trình mô hình trả lỗi 500.', luc: null }],
        thongBao: 'Tìm theo nghĩa chưa chạy: chưa bật, chưa cài tiến trình mô hình trên máy chủ, hoặc chức năng AI đang tắt. Tìm toàn văn vẫn chạy bình thường.',
      },
      'POST /api/kho-ho-so/tim-theo-nghia/chay': { xepViec: 0, daChay: 0, thongBao: 'Tìm theo nghĩa chưa chạy: chưa bật hoặc chưa cài tiến trình mô hình trên máy chủ.' },
      'PUT /api/cau-hinh/kho-ho-so/tim-theo-nghia': { khoa: 'khoHoSo.timTheoNghia' },
    });
    render(<DocStoreAdminTab />);
    expect(await screen.findByText('Tìm theo nghĩa', { selector: 'summary' })).toBeInTheDocument();
    expect(await screen.findByText(/Chờ: 4 · Đang chạy: 0 · Xong: 10 · Lỗi: 1 · Số đoạn đã lập: 37/)).toBeInTheDocument();
    expect(screen.getByText('hong.mp4')).toBeInTheDocument();
    expect(screen.getByText('Chưa chạy')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chạy ngay' }));
    expect(await screen.findByText(/chưa bật hoặc chưa cài tiến trình mô hình/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Bật tìm theo nghĩa'));
    fireEvent.change(screen.getByLabelText(/Địa chỉ tiến trình mô hình trên máy chủ/), { target: { value: 'https://embed.example.com' } });
    expect(await screen.findByText(/phải ở trên chính máy chủ/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình tìm theo nghĩa' }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.calls.some((call) => call.method === 'PUT' && call.url.endsWith('/tim-theo-nghia'))).toBe(false);

    fireEvent.change(screen.getByLabelText(/Địa chỉ tiến trình mô hình trên máy chủ/), { target: { value: 'http://127.0.0.1:8765' } });
    fireEvent.change(screen.getByLabelText(/Loại tệp lập chỉ mục/), { target: { value: 'pdf, .PNG, mp3, pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình tìm theo nghĩa' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT' && call.url.endsWith('/tim-theo-nghia'))).toBe(true));
    const put = server.calls.find((call) => call.method === 'PUT' && call.url.endsWith('/tim-theo-nghia'))!;
    expect(JSON.parse(String(put.body))).toEqual({ ...CONFIG, bat: true, diaChi: 'http://127.0.0.1:8765', loaiTep: ['pdf', 'png', 'mp3'] });
  });
});

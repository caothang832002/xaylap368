// M28-10 (docs/61 mục 6 số 2; PL-72 CHUA-DOI-CHIEU): màn hình Văn thư — sổ đến/đi/nội bộ, Việc của tôi, vào sổ từ bản quét có bản nháp
// điền sẵn (ô vàng/đỏ), ghép ảnh chụp nhiều trang thành PDF, chi tiết mục sổ có nút theo vai trò. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  EMPTY_INCOMING,
  entryQuery,
  fieldTone,
  fillFromDraft,
  imagesToPdf,
  isOverdue,
  jpegSize,
  reviewOf,
  type BookView,
  type EntryView,
  type InfoDraft,
} from '../../app/web/src/correspondence/model';
import { fileToSend } from '../../app/web/src/correspondence/StoreUpload';
import { MENU } from '../../app/web/src/layout/menu';
import { BookList, CorrespondenceEntryPage, CorrespondenceRegisterPage, MyItems } from '../../app/web/src/pages/CorrespondencePage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

/** JPEG tối thiểu: SOI, đoạn SOF0 (cao 20, rộng 30, 3 thành phần), EOI — đủ để đọc kích thước. */
function fakeJpeg(width = 30, height = 20): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);
}

const BOOK_IN: BookView = {
  id: 'so-den', ma: 'SO-DEN', nam: 2026, ten: 'Sổ văn bản đến giả lập', chieu: 'DEN', phamVi: 'CONG_TY', duAnId: null, donViId: null,
  mauSo: '{so}', soHienTai: 4, loaiVanBan: [], dangDung: true, giuSo: true, soanDuoc: true,
};

function entry(patch: Partial<EntryView>): EntryView {
  return {
    id: 'muc-1', soId: 'so-den', tenSo: 'Sổ văn bản đến giả lập', namSo: 2026, chieu: 'DEN', phamVi: 'CONG_TY', duAnId: null, so: 5, kyHieu: '5',
    ngayDen: '2026-11-02', ngayPhatHanh: null, trangThai: 'DANG_XU_LY', doMat: 'BINH_THUONG', mucXem: 'DAY_DU', hanChe: false,
    trichYeu: 'Công văn giả lập về tiến độ', noiGui: 'Ban quản lý giả lập', doKhan: 'THUONG', hanXuLy: '2026-11-10', soKyHieuGoc: '12/BQL-GL',
    nguoiXuLyChinh: 'Kỹ sư giả lập', duocTaiTep: true, taiLieuId: null, ...patch,
  };
}

const CONFIG = { giaTri: { doKhan: [{ ma: 'THUONG', ten: 'Thường', hanNgayLamViec: 7 }, { ma: 'KHAN', ten: 'Khẩn', hanNgayLamViec: 3 }], doKhanMacDinh: 'THUONG', cachNhanGui: [{ ma: 'GIAY', ten: 'Giấy' }] } };

const DRAFT: InfoDraft = {
  truong: {
    soVanBan: { giaTri: '12', doTinCay: 9800, cauGoc: 'Số: 12/BQL-GL' },
    kyHieu: { giaTri: 'BQL-GL', doTinCay: 9800, cauGoc: 'Số: 12/BQL-GL' },
    ngayVanBan: { giaTri: '2026-11-01', doTinCay: 9500, cauGoc: 'ngày 01 tháng 11 năm 2026' },
    noiBanHanh: { giaTri: 'Ban quản lý giả lập', doTinCay: 7800, cauGoc: 'BAN QUẢN LÝ GIẢ LẬP' },
    trichYeu: { giaTri: 'V/v báo cáo tiến độ', doTinCay: 5000, cauGoc: 'V/v báo cáo tiến độ' },
  },
  loaiDoan: null,
};

describe('M28-10: hàm thuần của màn hình Văn thư', () => {
  it('đường dẫn: van-thu[/thẻ], vào sổ, soạn (trả lời), mục sổ', () => {
    expect(parseRoute('#/van-thu')).toEqual({ page: 'van-thu', tab: 'den' });
    expect(parseRoute('#/van-thu/viec-cua-toi')).toEqual({ page: 'van-thu', tab: 'viec-cua-toi' });
    expect(parseRoute('#/van-thu/vao-so')).toEqual({ page: 'vao-so-van-thu' });
    expect(parseRoute('#/van-thu/soan')).toEqual({ page: 'soan-van-thu', replyTo: null });
    expect(parseRoute('#/van-thu/soan/tra-loi/m1')).toEqual({ page: 'soan-van-thu', replyTo: 'm1' });
    expect(parseRoute('#/van-thu/muc/m1')).toEqual({ page: 'muc-van-thu', id: 'm1' });
    const office = MENU.find((group) => group.title === 'Văn phòng')!;
    expect(office.items.find((item) => item.id === 'van-thu')).toMatchObject({ label: 'Văn thư', anyPermission: ['VAN_THU_SO', 'VAN_THU_SOAN', 'VAN_THU_CHI_DAO'] });
  });

  it('truy vấn bảng sổ và quá hạn: quaHan chỉ gửi với sổ đến; quá hạn = văn bản đến còn mở có hạn trước hôm nay', () => {
    const filters = { soId: 's1', nam: '2026', trangThai: '', duAnId: '', quaHan: true, q: ' tiến độ ' };
    expect(entryQuery('DEN', filters, 2)).toBe('chieu=DEN&soId=s1&nam=2026&quaHan=true&q=ti%E1%BA%BFn+%C4%91%E1%BB%99&trang=2');
    expect(entryQuery('DI', filters, 1)).not.toContain('quaHan');
    expect(isOverdue({ chieu: 'DEN', trangThai: 'DANG_XU_LY', hanXuLy: '2026-11-10' }, '2026-11-11')).toBe(true);
    expect(isOverdue({ chieu: 'DEN', trangThai: 'DANG_XU_LY', hanXuLy: '2026-11-11' }, '2026-11-11')).toBe(false);
    expect(isOverdue({ chieu: 'DEN', trangThai: 'DA_XU_LY', hanXuLy: '2026-11-01' }, '2026-11-11')).toBe(false);
    expect(isOverdue({ chieu: 'DI', trangThai: 'NHAP', hanXuLy: '2026-11-01' }, '2026-11-11')).toBe(false);
  });

  it('bản nháp điền sẵn: ghép số/ký hiệu, không đè chữ đã gõ; ô vàng khi giữ giá trị bản nháp, đỏ khi tin cậy thấp hoặc bắt buộc trống', () => {
    const typed = { ...EMPTY_INCOMING, nguoiKy: 'Người ký gõ tay' };
    const { form, from } = fillFromDraft(typed, DRAFT);
    expect(form).toMatchObject({ soKyHieuGoc: '12/BQL-GL', ngayVanBan: '2026-11-01', noiGui: 'Ban quản lý giả lập', trichYeu: 'V/v báo cáo tiến độ', nguoiKy: 'Người ký gõ tay' });
    expect(from.nguoiKy).toBeUndefined();
    expect(fieldTone('soKyHieuGoc', form, from)).toBe('vang');
    expect(fieldTone('trichYeu', form, from)).toBe('do'); // độ tin cậy 50% < 70%
    expect(fieldTone('nguoiKy', form, from)).toBeNull();
    expect(fieldTone('trichYeu', { ...form, trichYeu: 'Báo cáo tiến độ (đã sửa)' }, from)).toBeNull();
    expect(fieldTone('noiGui', { ...form, noiGui: '' }, from)).toBe('do');
    // Ghi nhận người kiểm: giữ nguyên → chấp nhận; sửa → gửi giá trị mới.
    const review = reviewOf(DRAFT, { ...form, trichYeu: 'Báo cáo tiến độ tháng 11 (giả lập)' });
    expect(review.soVanBan).toEqual({ giaTri: '12', chapNhan: true });
    expect(review.ngayVanBan).toEqual({ giaTri: '2026-11-01', chapNhan: true });
    expect(review.trichYeu).toEqual({ giaTri: 'Báo cáo tiến độ tháng 11 (giả lập)', chapNhan: false });
    expect(review.nguoiKy).toBeUndefined();
  });

  it('chụp nhiều trang: đọc kích thước JPEG, ghép thành một PDF đủ trang, bảng xref trỏ đúng đối tượng', () => {
    expect(jpegSize(fakeJpeg(30, 20))).toEqual({ width: 30, height: 20, components: 3 });
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    const pdf = imagesToPdf([{ bytes: fakeJpeg(), width: 30, height: 20 }, { bytes: fakeJpeg(20, 30), width: 20, height: 30 }]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text.match(/\/Filter \/DCTDecode/g)).toHaveLength(2);
    expect(text).toContain('/MediaBox [0 0 842 561]');
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const offsets = text.slice(xrefAt).split('\n').filter((line) => / 00000 n $/.test(line)).map((line) => Number(line.slice(0, 10)));
    expect(offsets).toHaveLength(8);
    offsets.forEach((offset, index) => expect(text.startsWith(`${index + 1} 0 obj`, offset)).toBe(true));
    expect(() => imagesToPdf([])).toThrow('Chưa có trang nào.');
  });

  it('chụp nhiều trang qua ô "Chụp trang": hai ảnh ghép thành một tệp PDF trước khi tải lên; chọn tệp sẵn thì gửi nguyên tệp', async () => {
    const pages = [new File([fakeJpeg()], 'trang-1.jpg', { type: 'image/jpeg' }), new File([fakeJpeg(20, 30)], 'trang-2.jpg', { type: 'image/jpeg' })];
    const pdf = await fileToSend(null, pages, 'Văn bản đến');
    expect(pdf.name).toBe('Văn bản đến.pdf');
    expect(pdf.type).toBe('application/pdf');
    expect(new TextDecoder('latin1').decode(new Uint8Array(await pdf.arrayBuffer()))).toContain('/Count 2');
    const picked = new File(['%PDF-1.4'], 'san.pdf', { type: 'application/pdf' });
    expect(await fileToSend(picked, pages, 'x')).toBe(picked);
    await expect(fileToSend(null, [], 'x')).rejects.toThrow('Chưa chọn tệp hoặc chụp trang nào.');
  });
});

describe('M28-10: màn hình Văn thư', () => {
  it('sổ đến: cột người xử lý chính, hạn quá thì đỏ kèm "(quá hạn)"; lọc quá hạn gửi quaHan=true', async () => {
    const { calls } = mockServer({
      '/api/van-thu/muc': { tong: 2, trang: 1, coTrang: 50, muc: [entry({}), entry({ id: 'muc-2', so: 6, hanXuLy: '2099-01-01', nguoiXuLyChinh: null, trichYeu: 'Công văn còn hạn' })] },
      '/api/cau-hinh/van-thu': CONFIG,
      '/api/du-an': [],
    });
    render(<BookList direction="DEN" books={[BOOK_IN]} />);
    expect(await screen.findByText('Kỹ sư giả lập')).toBeTruthy();
    const late = screen.getByText(/\(quá hạn\)/);
    expect(late.className).toBe('vt-qua-han');
    expect(document.querySelectorAll('.vt-qua-han')).toHaveLength(1);
    fireEvent.click(screen.getByLabelText('Chỉ văn bản quá hạn'));
    await waitFor(() => expect(calls.some((call) => call.url.includes('/api/van-thu/muc?') && call.url.includes('quaHan=true'))).toBe(true));
  });

  it('Việc của tôi: vai trò, người chuyển, ý kiến chỉ đạo, việc M20; trống thì báo không có văn bản chờ', async () => {
    mockServer({
      '/api/van-thu/viec-cua-toi': [{ muc: entry({}), han: '2099-01-01', viecCuaToi: [{ chuyenXuLyId: 'r1', vaiTro: 'XU_LY_CHINH', nguoiChuyen: 'Giám đốc giả lập', yKienChiDao: 'Xử lý trong tuần', han: '2099-01-01', viec: { id: 'v1', so: 'CV-00012', trangThai: 'CHO_NHAN' } }] }],
    });
    render(<MyItems />);
    expect(await screen.findByText('Xử lý chính')).toBeTruthy();
    expect(screen.getByText(/Giám đốc giả lập/).textContent).toContain('“Xử lý trong tuần”');
    expect(screen.getByRole('link', { name: 'CV-00012' }).getAttribute('href')).toBe('#/cong-viec/v1');
  });

  it('vào sổ từ bản quét: tải lên → bản nháp điền sẵn ô vàng/đỏ → Vào sổ gửi taiLieuId, rồi ghi nhận người kiểm', async () => {
    const posted: unknown[] = [];
    let reviewed: unknown = null;
    const { calls } = mockServer({
      '/api/van-thu/so': [BOOK_IN, { ...BOOK_IN, id: 'so-di', chieu: 'DI', ten: 'Sổ đi' }],
      '/api/cau-hinh/van-thu': CONFIG,
      '/api/kho-ho-so/thu-muc': [{ id: 'tm-den', ten: 'Văn bản đến', chiDoc: true }, { id: 'tm-1', ten: 'Pháp lý doanh nghiệp', chiDoc: false }],
      'POST /api/kho-ho-so/tai-lieu': () => ({ status: 201, body: { id: 'tl-1' } }),
      '/api/kho-ho-so/tai-lieu/tl-1/chu': { trangThaiChu: 'XONG', nhanDangChu: { sanSang: true }, banNhap: { id: 'de-xuat-1', deXuat: DRAFT, nguoiKiem: null } },
      'POST /api/van-thu/so/so-den/vao-so': (init: RequestInit | undefined) => {
        posted.push(JSON.parse(String(init?.body)));
        return { status: 201, body: entry({ id: 'moi', so: 5, kyHieu: '5', hanXuLy: '2026-11-11' }) };
      },
      'PUT /api/kho-ho-so/tai-lieu/tl-1/chu/ban-nhap/de-xuat-1/kiem': (init: RequestInit | undefined) => {
        reviewed = JSON.parse(String(init?.body));
        return { body: { ok: true } };
      },
    });
    render(<CorrespondenceRegisterPage pollMs={1} />);
    const folder = (await screen.findByLabelText(/Lưu vào thư mục/)) as HTMLSelectElement;
    // Thư mục tự gom (chỉ đọc) không có trong danh sách chọn. Chờ danh sách về rồi mới tải lên:
    // bấm khi danh sách còn trống thì chosen rỗng và báo "Chọn thư mục lưu trong kho hồ sơ."
    await waitFor(() => expect(within(folder).getByRole('option', { name: 'Pháp lý doanh nghiệp' })).toBeTruthy());
    expect(within(folder).queryByText('Văn bản đến')).toBeNull();
    fireEvent.change(screen.getByLabelText('Chọn tệp'), { target: { files: [new File(['%PDF-1.4 gia lap'], 'cong-van.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Tải lên và đọc bản quét' }));
    await waitFor(() => expect((screen.getByLabelText(/Trích yếu/) as HTMLTextAreaElement).value).toBe('V/v báo cáo tiến độ'));
    const upload = calls.find((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/tai-lieu')!;
    const form = upload.body as FormData;
    expect(form.get('thuMucId')).toBe('tm-1');
    expect(form.get('chieu')).toBe('DEN');
    expect((screen.getByLabelText(/Số, ký hiệu gốc/) as HTMLInputElement).value).toBe('12/BQL-GL');
    expect(screen.getByLabelText(/Số, ký hiệu gốc/).closest('.vt-o-vang')).toBeTruthy();
    expect(screen.getByLabelText(/Trích yếu/).closest('.vt-o-do')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Trích yếu/), { target: { value: 'Báo cáo tiến độ tháng 11 (giả lập)' } });
    expect(screen.getByLabelText(/Trích yếu/).closest('.vt-o-do')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Vào sổ' }));
    expect(await screen.findByText('Đã vào sổ')).toBeTruthy();
    expect(posted[0]).toMatchObject({ taiLieuId: 'tl-1', trichYeu: 'Báo cáo tiến độ tháng 11 (giả lập)', noiGui: 'Ban quản lý giả lập', soKyHieuGoc: '12/BQL-GL', ngayVanBan: '2026-11-01' });
    await waitFor(() => expect(reviewed).toMatchObject({ truong: { trichYeu: { chapNhan: false, giaTri: 'Báo cáo tiến độ tháng 11 (giả lập)' }, kyHieu: { chapNhan: true } } }));
  });

  it('vào sổ: thiếu nơi gửi thì báo lỗi, không gọi máy chủ; không giữ sổ đến nào thì báo thiếu quyền', async () => {
    const { calls } = mockServer({ '/api/van-thu/so': [BOOK_IN], '/api/cau-hinh/van-thu': CONFIG, '/api/kho-ho-so/thu-muc': [] });
    const { unmount } = render(<CorrespondenceRegisterPage />);
    fireEvent.change(await screen.findByLabelText(/Trích yếu/), { target: { value: 'Chỉ có trích yếu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vào sổ' }));
    expect(await screen.findByText('Phải ghi trích yếu và nơi gửi.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    unmount();
    mockServer({ '/api/van-thu/so': [{ ...BOOK_IN, giuSo: false }], '/api/cau-hinh/van-thu': CONFIG });
    render(<CorrespondenceRegisterPage />);
    expect(await screen.findByText(/chưa giữ sổ văn bản đến nào/)).toBeTruthy();
  });

  it('chi tiết: văn thư thấy Chuyển cho ý kiến, dòng thời gian có ý kiến chỉ đạo và việc M20; mục mật chỉ hiện số, không có nút', async () => {
    mockServer({
      '/api/van-thu/muc/muc-1': { ...entry({ trangThai: 'CHO_Y_KIEN' }), giuSo: true, traLoiCho: null, duocTraLoiBoi: [{ id: 'di-1', chieu: 'DI', so: 9, kyHieu: '9/2026/CV-GL', trangThai: 'DA_PHAT_HANH', trichYeu: 'Trả lời tiến độ' }] },
      '/api/van-thu/muc/muc-1/chuyen-xu-ly': [{ id: 'r1', vaiTro: 'XU_LY_CHINH', nguoiChuyen: 'Giám đốc giả lập', tenNhan: 'Kỹ sư giả lập', nguoiNhanThucTe: 'Kỹ sư giả lập', donViId: null, yKienChiDao: 'Làm ngay', han: '2026-11-10', viec: { id: 'v1', so: 'CV-00012', trangThai: 'DANG_LAM' }, daXemLuc: null, luc: '2026-11-03T02:00:00Z' }],
      '/api/van-thu/muc/muc-1/duyet': { trangThai: 'CHO_Y_KIEN', phienDuyet: null },
      '/api/van-thu/so': [BOOK_IN],
      '/api/cau-hinh/van-thu': CONFIG,
    });
    const { unmount } = render(<CorrespondenceEntryPage id="muc-1" />);
    expect(await screen.findByRole('button', { name: 'Chuyển cho ý kiến' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Giao xử lý' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lưu tham khảo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Soạn văn bản trả lời' }).getAttribute('href')).toBe('#/van-thu/soan/tra-loi/muc-1');
    expect(await screen.findByText('“Làm ngay”')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CV-00012' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /9\/2026\/CV-GL/ })).toBeTruthy();
    unmount();

    mockServer({
      '/api/van-thu/muc/muc-2': { ...entry({ id: 'muc-2', doMat: 'MAT', mucXem: 'HAN_CHE', hanChe: true, trichYeu: 'Văn bản mật' }), traLoiCho: null, duocTraLoiBoi: [] },
      '/api/van-thu/muc/muc-2/chuyen-xu-ly': [],
      '/api/van-thu/muc/muc-2/duyet': { trangThai: 'DANG_XU_LY', phienDuyet: null },
      '/api/van-thu/so': [BOOK_IN],
      '/api/cau-hinh/van-thu': CONFIG,
    });
    render(<CorrespondenceEntryPage id="muc-2" />);
    expect(await screen.findByText(/chỉ thấy số và ngày/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Thao tác' })).toBeNull();
  });

  it('văn bản đi đã duyệt: văn thư giữ sổ thấy Phát hành; phát hành gửi nơi nhận và cách gửi', async () => {
    let issued: unknown = null;
    const outgoing = { ...entry({ id: 'di-2', chieu: 'DI', so: null, kyHieu: null, trangThai: 'DA_DUYET', noiNhan: [{ loai: 'KHAC', id: null, ten: 'Chủ đầu tư giả lập' }], cachNhanGui: 'GIAY', soId: 'so-di' }), giuSo: true, traLoiCho: null, duocTraLoiBoi: [] };
    mockServer({
      '/api/van-thu/muc/di-2': outgoing,
      '/api/van-thu/muc/di-2/chuyen-xu-ly': [],
      '/api/van-thu/muc/di-2/duyet': { trangThai: 'DA_DUYET', phienDuyet: { id: 'p1', lan: 1, trangThai: 'DA_DUYET', capDangCho: null, buoc: [] } },
      '/api/van-thu/so': [{ ...BOOK_IN, id: 'so-di', chieu: 'DI' }],
      '/api/cau-hinh/van-thu': CONFIG,
      '/api/kho-ho-so/thu-muc': [],
      '/api/don-vi': [],
      'POST /api/van-thu/muc/di-2/phat-hanh': (init: RequestInit | undefined) => {
        issued = JSON.parse(String(init?.body));
        return { status: 201, body: outgoing };
      },
    });
    render(<CorrespondenceEntryPage id="di-2" />);
    expect(await screen.findByText(/Văn bản đi Chưa có số/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Chuyển cho ý kiến' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Phát hành' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cấp số và phát hành' }));
    await waitFor(() => expect(issued).toEqual({ noiNhan: [{ loai: 'KHAC', id: null, ten: 'Chủ đầu tư giả lập' }], cachGui: 'GIAY' }));
  });
});

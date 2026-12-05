// M30-7 (docs/63 mục 6.3, 6.4; kiểm thử bắt buộc số 7 phần giao diện, số 15 phần khối lượng việc và chuyển giao):
// lưới người × ngày, biểu đồ cột SVG, việc riêng tư, hộp thoại cảnh báo quá tải khi giao/chuyển người, chuyển giao 3 bước, danh sách và
// chi tiết lô, trả lại lô tạm thời. Máy chủ giả lập (dữ liệu giả).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setToken } from '../../app/web/src/api';
import { WorkAssignPage } from '../../app/web/src/pages/WorkAssignPage';
import { WorkDetailPage } from '../../app/web/src/pages/WorkDetailPage';
import { WorkloadPage } from '../../app/web/src/pages/WorkloadPage';
import { WorkTransferPage } from '../../app/web/src/pages/WorkTransferPage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import {
  barPercent, dayTone, levelHintText, minutesFromHours, minutesText, overloadFromError, overloadLines, transferBody, transferPreset, workloadQuery,
  type DayLoad, type OverloadWarning, type TransferDraft, type WorkloadList, type WorkloadPerson,
} from '../../app/web/src/work/workload';
import { mockServer } from './helpers';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const THIRD = '55555555-5555-4555-8555-555555555555';
const TASK = '33333333-3333-4333-8333-333333333333';
const TASK2 = '66666666-6666-4666-8666-666666666666';
const BATCH = '77777777-7777-4777-8777-777777777777';
const BATCH2 = '88888888-8888-4888-8888-888888888888';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const day = (ngay: string, phut: number, over: Partial<DayLoad> = {}): DayLoad => ({ ngay, phut, sucChua: 480, taiPhanVan: Math.round((phut / 480) * 10_000), nghiCoViec: false, muc: 'BINH_THUONG', ...over });

function days(): DayLoad[] {
  return [
    day('2026-12-07', 240),
    day('2026-12-08', 420, { muc: 'GAN_NGUONG' }),
    day('2026-12-09', 600, { muc: 'QUA_TAI' }),
    day('2026-12-10', 0),
    day('2026-12-11', 0, { sucChua: 0, taiPhanVan: null }),
    day('2026-12-12', 60, { sucChua: 0, taiPhanVan: null, nghiCoViec: true }),
  ];
}

const warning: OverloadWarning = { nguoiId: OTHER, hoTen: 'Nguyễn An', mucTai: 'QUA_TAI', ngayQuaTai: [{ ngay: '2026-12-09', taiPhanVan: 12_500 }], soViecMo: 9, nguongTaiPhanVan: 10_000, nguongSoViecMo: 8 };

describe('M30-7 — mô hình khối lượng việc', () => {
  it('màu ô: trống, bình thường, gần ngưỡng, quá tải, nghỉ, nghỉ nhưng có việc; chiều cao cột theo tải, tối đa 100%', () => {
    expect(days().map(dayTone)).toEqual(['binh-thuong', 'gan-nguong', 'qua-tai', 'trong', 'nghi', 'nghi-co-viec']);
    expect(days().map(barPercent)).toEqual([50, 88, 100, 0, 0, 100]);
    expect(barPercent(day('2026-12-07', 2))).toBe(4); // cột rất thấp vẫn thấy được
  });

  it('đổi phút và giờ: chữ đến phút, giờ ước tính nhập "1,5" = 90 phút, sai thì báo', () => {
    expect(minutesText(200)).toBe('3 giờ 20 phút');
    expect(minutesText(45)).toBe('45 phút');
    expect(minutesText(120)).toBe('2 giờ');
    expect(minutesText(null)).toBe('—');
    expect(minutesFromHours('1,5')).toBe(90);
    expect(minutesFromHours('2')).toBe(120);
    expect(minutesFromHours('0,25')).toBe(15);
    expect(minutesFromHours('')).toBeNull();
    expect(minutesFromHours('0')).toBeUndefined();
    expect(minutesFromHours('hai')).toBeUndefined();
  });

  it('truy vấn lưới theo chế độ: tôi và cấp dưới không gửi người; đơn vị, dự án gửi mã; khoảng 2/4 tuần', () => {
    expect(workloadQuery({ cheDo: 'CUA_TOI', donViId: 'x', duAnId: '', soTuan: 2, tuNgay: '' })).toBe('/cong-viec/khoi-luong?soTuan=2');
    expect(workloadQuery({ cheDo: 'DON_VI', donViId: 'dv', duAnId: '', soTuan: 4, tuNgay: '2026-12-07' })).toBe('/cong-viec/khoi-luong?donViId=dv&soTuan=4&tuNgay=2026-12-07');
    expect(workloadQuery({ cheDo: 'DU_AN', donViId: '', duAnId: 'da', soTuan: 2, tuNgay: '' })).toBe('/cong-viec/khoi-luong?duAnId=da&soTuan=2');
  });

  it('kiểm thử số 7 (giao diện): chỉ lỗi 409 có canXacNhanQuaTai mới mở hộp thoại quá tải; dòng cảnh báo chỉ có ngày và mức, không có việc của người nhận', () => {
    expect(overloadFromError(new ApiError(409, 'quá tải', { message: 'x', canhBao: warning, canXacNhanQuaTai: true }))).toEqual([warning]);
    expect(overloadFromError(new ApiError(409, 'quá tải', { message: 'x', canhBao: [warning], canXacNhanQuaTai: true }))).toEqual([warning]);
    expect(overloadFromError(new ApiError(409, 'xung đột', { message: 'Lô này đã được trả lại.' }))).toBeNull();
    expect(overloadFromError(new ApiError(400, 'sai', { canhBao: warning, canXacNhanQuaTai: true }))).toBeNull();
    expect(overloadFromError(new Error('mạng'))).toBeNull();
    expect(overloadLines(warning)).toEqual(['Ngày vượt ngưỡng 100%: 09/12 (125%).', 'Số việc mở sau khi giao: 9 (ngưỡng 8).']);
  });

  it('mức tải cho người giao: ngưỡng trống thì không nói gì (mặc định không cảnh báo)', () => {
    expect(levelHintText({ coNguong: false, mucTai: 'BINH_THUONG', ngayQuaTai: [] })).toBeNull();
    expect(levelHintText(null)).toBeNull();
    expect(levelHintText({ coNguong: true, mucTai: 'GAN_NGUONG', ngayQuaTai: [] })?.tone).toBe('cho');
    expect(levelHintText({ coNguong: true, mucTai: 'QUA_TAI', ngayQuaTai: [] })?.tone).toBe('loi');
  });

  it('thân lô chuyển giao: chia dòng thực hiện, phối hợp, mẫu định kỳ; người riêng từng dòng hoặc một người cho tất cả; thiếu thì báo', () => {
    const draft: TransferDraft = {
      nguonId: OTHER, lyDo: 'NGHI_PHEP', ghiChu: ' đi phép ', tamThoi: true, ngayTraLai: '2026-12-20', donNghiId: '',
      chon: { [`THUC_HIEN:${TASK}`]: THIRD, [`PHOI_HOP:${TASK2}`]: '', 'MAU_DINH_KY:m1': '' }, nguoiMoiChoTatCa: ME,
    };
    const built = transferBody(draft, true);
    expect(built).toEqual({
      body: {
        nguonId: OTHER, lyDo: 'NGHI_PHEP', ghiChu: 'đi phép', tamThoi: true, ngayTraLai: '2026-12-20', nguoiMoiChoTatCa: ME,
        viec: [{ id: TASK, nguoiMoiId: THIRD }], thanhVien: [{ id: TASK2, vaiTro: 'PHOI_HOP' }], mauDinhKy: [{ id: 'm1' }], xacNhanQuaTai: true,
      },
    });
    expect(transferBody({ ...draft, nguoiMoiChoTatCa: '' })).toEqual({ error: 'Chưa chọn người mới cho mọi việc (chọn từng việc hoặc một người cho tất cả).' });
    expect(transferBody({ ...draft, chon: {} })).toEqual({ error: 'Chưa chọn việc nào để chuyển.' });
    expect(transferBody({ ...draft, ngayTraLai: '' })).toEqual({ error: 'Lô tạm thời phải có ngày dự kiến trả lại.' });
    expect(transferBody({ ...draft, nguoiMoiChoTatCa: OTHER })).toEqual({ error: 'Người mới phải khác người nguồn.' });
  });

  it('đường dẫn: màn hình mới và lời nhắc chuyển giao (M30-6) mở đúng chỗ', () => {
    expect(parseRoute('#/cong-viec/khoi-luong')).toEqual({ page: 'khoi-luong-viec' });
    expect(parseRoute('#/cong-viec/chuyen-giao')).toEqual({ page: 'chuyen-giao-viec', id: null, lap: false });
    expect(parseRoute(`#/cong-viec/chuyen-giao/lap?nguon=${OTHER}`)).toEqual({ page: 'chuyen-giao-viec', id: null, lap: true });
    expect(parseRoute(`#/cong-viec/chuyen-giao/${BATCH}`)).toEqual({ page: 'chuyen-giao-viec', id: BATCH, lap: false });
    expect(parseRoute(`#/cong-viec/${TASK}`)).toEqual({ page: 'chi-tiet-viec', id: TASK });
    expect(transferPreset(`#/cong-viec/chuyen-giao/lap?nguon=${OTHER}`)).toEqual({ nguonId: OTHER, donNghiId: null });
    expect(transferPreset('#/cong-viec/chuyen-giao/lap?nguon=khong-hop-le')).toEqual({ nguonId: null, donNghiId: null });
    expect(sourcePath('CONG_VIEC', BATCH, null, `CONG_VIEC:cg:${BATCH}:tra-lai:MOC-0`)).toBe(`cong-viec/chuyen-giao/${BATCH}`);
    expect(sourcePath('CONG_VIEC', OTHER, null, 'CONG_VIEC:cg:nghi:l1:MOC-0')).toBe(`cong-viec/chuyen-giao/lap?nguon=${OTHER}`);
    expect(sourcePath('CONG_VIEC', OTHER, null, `CONG_VIEC:cg:da-nghi:${OTHER}:2026-12-05:MOC-0`)).toBe(`cong-viec/chuyen-giao/lap?nguon=${OTHER}`);
    expect(sourcePath('CONG_VIEC', TASK, null, `CONG_VIEC:${TASK}:MOC-1`)).toBe(`cong-viec/${TASK}`);
  });
});

function list(over: Partial<WorkloadList> = {}): WorkloadList {
  return {
    tuNgay: '2026-12-07', denNgay: '2026-12-12', coNguong: false, nguongTaiPhanVan: null, nguongSoViecMo: null, phutLamMoiNgay: 480,
    ghiChu: ['Chỉ để điều phối việc, không dùng đánh giá nhân sự.', 'Chưa đặt ngưỡng quá tải — chỉ hiện số giờ.'],
    nguoi: [
      { nguoiId: ME, hoTen: 'Tôi giả lập', ngay: days(), soViecMo: 3, soViecTamDung: 0, soViecChoDuyet: 0, soViecChuaCoGio: 1, mucTai: 'BINH_THUONG' },
      { nguoiId: OTHER, hoTen: 'Nguyễn An', ngay: days(), soViecMo: 5, soViecTamDung: 1, soViecChoDuyet: 0, soViecChuaCoGio: 0, mucTai: 'QUA_TAI' },
    ],
    ...over,
  };
}

function person(): WorkloadPerson {
  return {
    ...list(), ...list().nguoi[1]!, nguoiId: OTHER, hoTen: 'Nguyễn An',
    viec: [
      { id: TASK, so: 'CV-00001', tieuDe: 'Đổ bê tông móng', duAnId: null, riengTu: false, trangThai: 'DANG_LAM', han: '2026-12-09', gioUocTinhPhut: 600, phanTramHieuLucPhanVan: 0, phutConLai: 600, phutTrongKhoang: 600, chuaCoGio: false },
      { id: null, so: null, tieuDe: 'Việc riêng tư', duAnId: null, riengTu: true, trangThai: 'DA_NHAN', han: '2026-12-08', gioUocTinhPhut: null, phanTramHieuLucPhanVan: null, phutConLai: 240, phutTrongKhoang: 240, chuaCoGio: false },
    ],
  };
}

describe('M30-7 — màn hình Khối lượng việc', () => {
  it('lưới người × ngày: dải "không dùng đánh giá nhân sự", "chưa đặt ngưỡng", ô màu theo tải, cột số việc; bấm người mở biểu đồ SVG và việc góp tải (việc riêng tư ẩn tên)', async () => {
    const server = mockServer({
      '/api/don-vi': [],
      '/api/du-an': [],
      '/api/cong-viec/khoi-luong/nguoi/*': person(),
      '/api/cong-viec/khoi-luong': list(),
    });
    setToken('t');
    render(<WorkloadPage />);
    expect(await screen.findByRole('table', { name: 'Khối lượng việc theo người và ngày' })).toBeInTheDocument();
    expect(screen.getByText('Chỉ để điều phối việc, không dùng đánh giá nhân sự.')).toBeInTheDocument();
    expect(screen.getByText('Chưa đặt ngưỡng quá tải — chỉ hiện số giờ.')).toBeInTheDocument();
    // Ngưỡng trống: không hiện nhãn "Quá tải" dù máy chủ có mức.
    expect(screen.queryByText('Quá tải', { selector: '.ui-nhan' })).toBeNull();
    const tones = [...document.querySelectorAll('.kl-luoi .kl-o')].slice(0, 6).map((el) => el.getAttribute('data-tone'));
    expect(tones).toEqual(['binh-thuong', 'gan-nguong', 'qua-tai', 'trong', 'nghi', 'nghi-co-viec']);
    expect(document.querySelector('.kl-luoi .kl-o')?.getAttribute('title')).toBe('Tôi giả lập, T2 07/12: 4 giờ / 8 giờ (50%) — Bình thường');
    expect(screen.getByText('1 chưa có giờ')).toBeInTheDocument();
    expect(server.calls[server.calls.length - 1]?.url).toBe('/api/cong-viec/khoi-luong?soTuan=2');

    fireEvent.click(screen.getByRole('button', { name: 'Nguyễn An' }));
    expect(await screen.findByRole('img', { name: 'Biểu đồ tải theo ngày của Nguyễn An' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Việc góp tải của Nguyễn An' });
    expect(within(table).getByText('Việc riêng tư')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'CV-00001' })).toHaveAttribute('href', `#/cong-viec/${TASK}`);
    expect(screen.getByRole('link', { name: 'Chuyển giao việc' })).toHaveAttribute('href', `#/cong-viec/chuyen-giao/lap?nguon=${OTHER}`);
    expect(server.calls.some((c) => c.url === `/api/cong-viec/khoi-luong/nguoi/${OTHER}?soTuan=2`)).toBe(true);
  });

  it('có ngưỡng: nhãn mức tải hiện; đổi sang 4 tuần thì gọi lại; chọn theo đơn vị chưa chọn đơn vị thì chưa gọi', async () => {
    const server = mockServer({ '/api/don-vi': [{ id: 'dv1', name: 'Phòng kỹ thuật' }], '/api/du-an': [], '/api/cong-viec/khoi-luong': list({ coNguong: true, nguongTaiPhanVan: 10_000, ghiChu: ['Chỉ để điều phối việc, không dùng đánh giá nhân sự.'] }) });
    setToken('t');
    render(<WorkloadPage />);
    expect(await screen.findByText('Quá tải', { selector: '.ui-nhan' })).toBeInTheDocument();
    expect(screen.queryByText('Chưa đặt ngưỡng quá tải — chỉ hiện số giờ.')).toBeNull();
    fireEvent.change(screen.getByLabelText('Khoảng'), { target: { value: '4' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/cong-viec/khoi-luong?soTuan=4')).toBe(true));
    const before = server.calls.length;
    fireEvent.change(screen.getByLabelText('Xem'), { target: { value: 'DON_VI' } });
    expect(await screen.findByText('Chọn một đơn vị để xem.')).toBeInTheDocument();
    expect(server.calls.slice(before).some((c) => c.url.startsWith('/api/cong-viec/khoi-luong'))).toBe(false);
    fireEvent.change(screen.getByLabelText('Đơn vị'), { target: { value: 'dv1' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/cong-viec/khoi-luong?donViId=dv1&soTuan=4')).toBe(true));
  });

  it('kiểm thử số 15: điện thoại (dưới 900px) — mỗi người một thẻ có dải 14 ô, không có lưới rộng; lưới máy tính cuộn ngang trong khung riêng', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer({ '/api/don-vi': [], '/api/du-an': [], '/api/cong-viec/khoi-luong': list() });
    setToken('t');
    render(<WorkloadPage />);
    expect(await screen.findByLabelText('Tải 14 ngày của Nguyễn An')).toBeInTheDocument();
    expect(document.querySelector('.kl-luoi')).toBeNull();
    const css = readFileSync(join(__dirname, '../../app/web/src/work/workload.css'), 'utf8');
    expect(css).toMatch(/\.kl-khung\s*\{[^}]*overflow-x:\s*auto/);
    expect(css).toMatch(/\.kl-dai\s*\{[^}]*repeat\(14, 1fr\)/);
    // Chỉ dùng biến màu của theme.css, không mã màu rời.
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i);
  });
});

const viewer = () => ({ id: ME, hoTen: 'Tôi giả lập', vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: null, quyen: ['GIAO_VIEC'] }] });

describe('M30-7 — cảnh báo quá tải khi giao việc', () => {
  it('kiểm thử số 7: giao cho người quá tải → hộp thoại (chỉ ngày và mức tải) → "Vẫn giao" gửi lại với xacNhanQuaTai; có giờ ước tính và mức tải người nhận', async () => {
    window.location.hash = '#/cong-viec/giao';
    let posts = 0;
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/du-an': [],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: 'Đội 1', capDuoi: true, cungDuAn: false }],
      '/api/cong-viec/khoi-luong/muc-tai': { coNguong: true, mucTai: 'QUA_TAI', ngayQuaTai: [{ ngay: '2026-12-09', taiPhanVan: 12_500 }] },
      'POST /api/cong-viec': () => {
        posts += 1;
        return posts === 1
          ? { status: 409, body: { message: 'Người nhận đang quá tải trong khoảng ngày của việc này.', canhBao: { ...warning, nguoiId: undefined, hoTen: undefined }, canXacNhanQuaTai: true } }
          : { body: { id: TASK, suKien: [] } };
      },
    });
    setToken('t');
    render(<WorkAssignPage />);
    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Lập hồ sơ nghiệm thu' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Làm' }));
    fireEvent.change(screen.getByLabelText('Hạn'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Giờ ước tính'), { target: { value: '1,5' } });
    expect(await screen.findByText('Mức tải của người nhận: quá tải nếu giao thêm việc này.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url === `/api/cong-viec/khoi-luong/muc-tai?nguoiId=${OTHER}&han=2026-12-10&gioUocTinhPhut=90`)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Giao việc' }));
    const dialog = await screen.findByRole('dialog', { name: 'Người nhận đang quá tải' });
    expect(within(dialog).getByText('Ngày vượt ngưỡng 100%: 09/12 (125%).')).toBeInTheDocument();
    const first = JSON.parse(String(server.calls.find((c) => c.method === 'POST')?.body)) as Record<string, unknown>;
    expect(first.gioUocTinhPhut).toBe(90);
    expect(first.xacNhanQuaTai).toBeUndefined();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Vẫn giao' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/cong-viec/${TASK}`));
    const posted = server.calls.filter((c) => c.method === 'POST' && c.url === '/api/cong-viec');
    expect(posted).toHaveLength(2);
    expect((JSON.parse(String(posted[1]?.body)) as { xacNhanQuaTai?: boolean }).xacNhanQuaTai).toBe(true);
  });

  it('ngưỡng trống (mặc định): không có dòng mức tải; "Chọn lại" đóng hộp thoại và không gửi lại', async () => {
    window.location.hash = '#/cong-viec/giao';
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/du-an': [],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: null, capDuoi: true, cungDuAn: false }],
      '/api/cong-viec/khoi-luong/muc-tai': { coNguong: false, mucTai: 'BINH_THUONG', ngayQuaTai: [] },
      'POST /api/cong-viec': () => ({ status: 409, body: { message: 'quá tải', canhBao: warning, canXacNhanQuaTai: true } }),
    });
    setToken('t');
    render(<WorkAssignPage />);
    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Việc' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Làm' }));
    fireEvent.change(screen.getByLabelText('Hạn'), { target: { value: '2026-12-10' } });
    await waitFor(() => expect(server.calls.some((c) => c.url.startsWith('/api/cong-viec/khoi-luong/muc-tai'))).toBe(true));
    expect(screen.queryByText(/Mức tải của người nhận/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Giao việc' }));
    const dialog = await screen.findByRole('dialog', { name: 'Người nhận đang quá tải' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chọn lại' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('chuyển người ở chi tiết việc: quá tải → hộp thoại → xác nhận gửi lại với xacNhanQuaTai', async () => {
    let posts = 0;
    const server = mockServer({
      '/api/toi': { ...viewer(), id: ME },
      [`/api/cong-viec/${TASK}`]: detailBody(),
      '/api/tep*': [],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [{ id: THIRD, hoTen: 'Lê Bình', donViId: null, tenDonVi: null, capDuoi: true, cungDuAn: false }],
      [`POST /api/cong-viec/${TASK}/chuyen-nguoi`]: () => {
        posts += 1;
        return posts === 1 ? { status: 409, body: { message: 'quá tải', canhBao: warning, canXacNhanQuaTai: true } } : { body: detailBody() };
      },
    });
    setToken('t');
    render(<WorkDetailPage id={TASK} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chuyển người' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Chọn' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ghi' }));
    const dialog = await screen.findByRole('dialog', { name: 'Người nhận đang quá tải' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Vẫn giao' }));
    await waitFor(() => expect(posts).toBe(2));
    const last = server.calls.filter((c) => c.method === 'POST').pop();
    expect(JSON.parse(String(last?.body))).toEqual({ nguoiThucHienId: THIRD, xacNhanQuaTai: true });
  });
});

function detailBody() {
  return {
    id: TASK, so: 'CV-00001', tieuDe: 'Đổ bê tông móng', moTa: null, trangThai: 'DA_NHAN', uuTien: 'BINH_THUONG',
    nguoiGiao: { id: ME, hoTen: 'Tôi giả lập' }, nguoiThucHien: { id: OTHER, hoTen: 'Nguyễn An' }, duAnId: null, donViId: null, viecChaId: null,
    hanGoc: '2026-12-31', hanHieuLuc: '2026-12-31', hanChiNgay: true, canDuyetKetQua: false, riengTu: false, phanTram: 0, cheDoTienDo: 'NHAP_TAY',
    tuHoanThanh: false, soLanGiaHan: 0, soLanTraLai: 0, nguon: 'GIAO_TRUC_TIEP', nguoiDuyetKetQuaId: null, ketQua: null, danhMuc: [], viecCon: [], lienKet: [], suKien: [], danhGia: null, giaHanCho: null,
  };
}

function source() {
  return {
    nguoi: { id: OTHER, hoTen: 'Nguyễn An', dangDung: true, daNghiViec: false },
    viec: [
      { id: TASK, so: 'CV-00001', tieuDe: 'Đổ bê tông móng', duAnId: null, riengTu: false, trangThai: 'DA_NHAN', han: '2026-12-09', chuyenDuoc: true, lyDoKhongChuyen: null },
      { id: TASK2, so: null, tieuDe: 'Việc riêng tư', duAnId: null, riengTu: true, trangThai: 'DA_NHAN', han: '2026-12-10', chuyenDuoc: false, lyDoKhongChuyen: 'Việc riêng tư — người làm lô không có quyền xem việc này.' },
    ],
    thanhVien: [],
    mauDinhKy: [],
    donNghi: [],
    ghiChu: [],
  };
}

const batchHeader = (over: Record<string, unknown> = {}) => ({
  id: BATCH, so: 'CG-00001', nguonId: OTHER, nguon: 'Nguyễn An', lyDo: 'NGHI_PHEP', lyDoTen: 'Nghỉ phép', ghiChu: null, tamThoi: true, ngayTraLai: '2026-12-20',
  nguoiLamId: ME, nguoiLam: 'Tôi giả lập', luc: '2026-12-05T03:00:00.000Z', donNghiId: null, nhanVienDaNghiId: null, traLaiLoId: null, daTraLaiBoiLo: null, ...over,
});

describe('M30-7 — Chuyển giao việc', () => {
  it('kiểm thử số 15: mở từ lời nhắc (điền sẵn người nguồn) → bước 2 việc riêng tư không chọn được kèm lý do → chọn tất cả, một người cho tất cả → xem trước (bỏ qua, quá tải) → xác nhận có xacNhanQuaTai', async () => {
    window.location.hash = `#/cong-viec/chuyen-giao/lap?nguon=${OTHER}`;
    const preview = {
      nguonId: OTHER, nguon: 'Nguyễn An', lyDo: 'NGHI_PHEP', tamThoi: false, ngayTraLai: null, traLaiLoId: null,
      dong: [
        { loai: 'THUC_HIEN', id: TASK, so: 'CV-00001', tieuDe: 'Đổ bê tông móng', duAnId: null, nguoiCuId: OTHER, nguoiCu: 'Nguyễn An', nguoiMoiId: THIRD, nguoiMoi: 'Lê Bình', ketQua: 'DA_CHUYEN', lyDoBoQua: null },
      ],
      canhBao: [{ ...warning, nguoiId: THIRD, hoTen: 'Lê Bình' }],
      canXacNhanQuaTai: true,
    };
    const server = mockServer({
      [`/api/cong-viec/chuyen-giao/nguon/${OTHER}`]: source(),
      '/api/cong-viec/nguoi': [{ id: THIRD, hoTen: 'Lê Bình', donViId: null, tenDonVi: null, capDuoi: true, cungDuAn: false }, { id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: null, capDuoi: true, cungDuAn: false }],
      '/api/du-an': [],
      'POST /api/cong-viec/chuyen-giao/xem-truoc': preview,
      'POST /api/cong-viec/chuyen-giao': { ...batchHeader({ tamThoi: false, ngayTraLai: null }), dong: [] },
    });
    setToken('t');
    render(<WorkTransferPage id={null} lap />);
    expect(await screen.findByText('Bước 2 — Việc mở của Nguyễn An')).toBeInTheDocument();
    expect(await screen.findByText('Không chuyển được: Việc riêng tư — người làm lô không có quyền xem việc này.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Chọn Việc riêng tư')).toBeNull();
    // Người nguồn không có trong danh sách người mới.
    const forAll = screen.getByLabelText('Một người cho tất cả');
    expect(within(forAll).queryByRole('option', { name: /Nguyễn An/ })).toBeNull();
    fireEvent.click(screen.getByLabelText('Chọn tất cả (1)'));
    fireEvent.change(forAll, { target: { value: THIRD } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    expect(await screen.findByText('Bước 3 — Xem trước')).toBeInTheDocument();
    expect(screen.getByText('1 dòng sẽ chuyển, 0 dòng bị bỏ qua.')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo quá tải')).toBeInTheDocument();
    const previewBody = JSON.parse(String(server.calls.find((c) => c.url === '/api/cong-viec/chuyen-giao/xem-truoc')?.body));
    expect(previewBody).toEqual({ nguonId: OTHER, lyDo: 'NGHI_PHEP', nguoiMoiChoTatCa: THIRD, viec: [{ id: TASK }] });

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận chuyển giao' }));
    const dialog = await screen.findByRole('dialog', { name: 'Người nhận đang quá tải' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Vẫn chuyển giao' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/cong-viec/chuyen-giao/${BATCH}`));
    const created = server.calls.find((c) => c.method === 'POST' && c.url === '/api/cong-viec/chuyen-giao');
    expect((JSON.parse(String(created?.body)) as { xacNhanQuaTai?: boolean }).xacNhanQuaTai).toBe(true);
  });

  it('bước 1: lô tạm thời phải có ngày trả lại mới sang bước 2', async () => {
    window.location.hash = '#/cong-viec/chuyen-giao/lap';
    mockServer({
      '/api/don-vi': [],
      '/api/du-an': [],
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: null, capDuoi: true, cungDuAn: false }],
      [`/api/cong-viec/chuyen-giao/nguon/${OTHER}`]: source(),
    });
    setToken('t');
    render(<WorkTransferPage id={null} lap />);
    expect(screen.getByText('Bước 1 — Người nguồn và lý do')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tiếp' })).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: 'Chọn' }));
    expect(screen.getByRole('button', { name: 'Tiếp' })).toBeEnabled();
    fireEvent.click(screen.getByLabelText('Tạm thời (sẽ trả lại người cũ)'));
    expect(screen.getByRole('button', { name: 'Tiếp' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Ngày dự kiến trả lại'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp' }));
    expect(await screen.findByText('Bước 2 — Việc mở của Nguyễn An')).toBeInTheDocument();
  });

  it('danh sách lô và chi tiết lô tạm thời: dòng bỏ qua có lý do; "Trả lại" xem trước rồi lập lô trả lại', async () => {
    const server = mockServer({
      '/api/cong-viec/chuyen-giao': [{ ...batchHeader(), soDaChuyen: 1, soBoQua: 1 }],
      [`/api/cong-viec/chuyen-giao/${BATCH}`]: {
        ...batchHeader(),
        dong: [
          { id: 'd1', loai: 'THUC_HIEN', viecId: TASK, mauDinhKyId: null, so: 'CV-00001', tieuDe: 'Đổ bê tông móng', nguoiCu: 'Nguyễn An', nguoiMoi: 'Lê Bình', ketQua: 'DA_CHUYEN', lyDoBoQua: null, trangThaiSau: 'CHO_NHAN' },
          { id: 'd2', loai: 'THUC_HIEN', viecId: null, mauDinhKyId: null, so: null, tieuDe: 'Việc riêng tư', nguoiCu: 'Nguyễn An', nguoiMoi: 'Lê Bình', ketQua: 'BO_QUA', lyDoBoQua: 'Việc riêng tư — người làm lô không có quyền xem việc này.', trangThaiSau: null },
        ],
      },
      [`POST /api/cong-viec/chuyen-giao/${BATCH}/tra-lai/xem-truoc`]: {
        nguonId: OTHER, nguon: 'Nguyễn An', lyDo: 'NGHI_PHEP', tamThoi: false, ngayTraLai: null, traLaiLoId: BATCH,
        dong: [{ loai: 'THUC_HIEN', id: TASK, so: 'CV-00001', tieuDe: 'Đổ bê tông móng', duAnId: null, nguoiCuId: THIRD, nguoiCu: 'Lê Bình', nguoiMoiId: OTHER, nguoiMoi: 'Nguyễn An', ketQua: 'DA_CHUYEN', lyDoBoQua: null }],
        canhBao: [], canXacNhanQuaTai: false,
      },
      [`POST /api/cong-viec/chuyen-giao/${BATCH}/tra-lai`]: { ...batchHeader({ id: BATCH2, so: 'CG-00002', tamThoi: false, traLaiLoId: BATCH }), dong: [] },
    });
    setToken('t');
    render(<WorkTransferPage id={null} lap={false} />);
    expect(await screen.findByRole('link', { name: 'CG-00001' })).toHaveAttribute('href', `#/cong-viec/chuyen-giao/${BATCH}`);
    expect(screen.getByText('Tạm thời, trả lại 20/12')).toBeInTheDocument();
    expect(screen.getByText('1 / 1')).toBeInTheDocument();
    cleanup();

    render(<WorkTransferPage id={BATCH} lap={false} />);
    expect(await screen.findByText('Việc riêng tư — người làm lô không có quyền xem việc này.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CV-00001 — Đổ bê tông móng' })).toHaveAttribute('href', `#/cong-viec/${TASK}`);
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    expect(await screen.findByText('Trả lại việc cho người cũ')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả lại' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/cong-viec/chuyen-giao/${BATCH2}`));
    expect(server.calls.find((c) => c.url === `/api/cong-viec/chuyen-giao/${BATCH}/tra-lai`)?.body).toBe('{}');
  });

  it('lô đã trả lại hoặc là lô trả lại thì không có nút "Trả lại"', async () => {
    mockServer({ [`/api/cong-viec/chuyen-giao/${BATCH}`]: { ...batchHeader({ daTraLaiBoiLo: { id: BATCH2, number: 'CG-00002' } }), dong: [] } });
    setToken('t');
    render(<WorkTransferPage id={BATCH} lap={false} />);
    expect(await screen.findByRole('link', { name: 'CG-00002' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Trả lại' })).toBeNull();
  });
});

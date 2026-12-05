// M23-10b (docs/56 mục 3.6, 4.6, 6.1): thẻ Huấn luyện – Thẻ của trang An toàn. Bài bắt buộc M23 số 11 (phần giao diện): QR in trên thẻ chỉ
// chứa mã ngẫu nhiên của thẻ (không họ tên); bảng người × trạng thái lấy một lần cho cả dự án, lọc "thiếu" / "sắp hết hạn"; tham số trống
// ghi "chưa có quy định được nhập" (số 7). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { QrCode, qrMatrix } from '../../app/web/src/components/ui';
import { PrintCardDialog, SafetyCard, TrainingTab, type Roster } from '../../app/web/src/pages/SafetyTraining';
import { parseRoute } from '../../app/web/src/router';
import { cardValidText, daysLeftText, SAFETY_TABS } from '../../app/web/src/safety/desk-model';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const TOKEN = 'Gl4pQr-ma-ngau-nhien_0001';
const NAME = 'Nguyễn Văn Giả Lập';

const ROSTER: Roster = {
  duAnId: 'p1', ngay: '2026-12-04', loc: null, chiToMinh: false, soNgayBaoTruoc: 30,
  loaiViec: [{ id: 'lv1', ma: 'TREN_CAO', ten: 'Làm việc trên cao' }],
  toDoi: [{ id: 't1', ma: 'TO-1', ten: 'Tổ cốp pha giả lập' }],
  nhom: [{ id: 'g1', ma: 'NHOM-A', ten: 'Nhóm thử A (giả lập)' }],
  tong: 2, soThieu: 1, soSapHetHan: 1, coYeuCau: true, ghiChu: null,
  nguoi: [
    {
      khoa: 'cn:w1', congNhanId: 'w1', nhanVienId: null, hoTen: NAME, loai: 'CONG_NHAN', toDoiId: 't1', nhomId: 'g1', daPhoBienNoiQuy: true,
      the: [{ id: 'c1', loai: 'AN_TOAN', tenLoai: 'Chứng chỉ an toàn', so: 'GL-01', ngayHetHan: '2026-12-20', conHan: true, coMaQr: false }],
      theConHanDen: '2026-12-20', theKhongThoiHan: false, sapHetHan: [{ loai: 'AN_TOAN', tenLoai: 'Chứng chỉ an toàn', hetHan: '2026-12-20', conNgay: 16 }],
      duDieuKienChung: 'DU', loaiViec: { lv1: 'THIEU' }, thieu: [],
    },
    {
      khoa: 'nv:e1', congNhanId: null, nhanVienId: 'e1', hoTen: 'Trần Thị Thử', loai: 'NHAN_VIEN', toDoiId: null, nhomId: null, daPhoBienNoiQuy: false,
      the: [], theConHanDen: null, theKhongThoiHan: false, sapHetHan: [], duDieuKienChung: 'CHUA_CO_YEU_CAU', loaiViec: { lv1: 'CHUA_CO_YEU_CAU' },
      thieu: ['Chưa được phổ biến nội quy dự án.'],
    },
  ],
};
const PRINT = { chungChiId: 'c1', hoTen: NAME, to: 'Tổ cốp pha giả lập', tenLoai: 'Chứng chỉ an toàn', so: 'GL-01', ngayCap: '2026-01-10', ngayHetHan: '2026-12-20', conHan: true, maQr: TOKEN, anhThe: null };

describe('M23-10b: hàm thuần, đường dẫn, mã QR', () => {
  it('thẻ huan-luyen của trang An toàn; chữ hạn thẻ và số ngày còn lại', () => {
    expect(SAFETY_TABS).toContain('huan-luyen');
    expect(parseRoute('#/du-an/p1/an-toan/huan-luyen')).toEqual({ page: 'an-toan', id: 'p1', tab: 'huan-luyen' });
    expect(cardValidText({ theConHanDen: '2026-12-20', theKhongThoiHan: false }, (s) => s.split('-').reverse().join('/'))).toBe('20/12/2026');
    expect(cardValidText({ theConHanDen: null, theKhongThoiHan: true }, String)).toBe('Không thời hạn');
    expect(cardValidText({ theConHanDen: null, theKhongThoiHan: false }, String)).toBe('Chưa có thẻ còn hạn');
    expect([daysLeftText(16), daysLeftText(0), daysLeftText(-3)]).toEqual(['còn 16 ngày', 'hết hạn hôm nay', 'đã quá 3 ngày']);
  });

  it('mã QR: ma trận vuông đúng cỡ phiên bản, có ba ô định vị góc, cùng chuỗi cho cùng ma trận, khác chuỗi thì khác', () => {
    const m = qrMatrix(TOKEN);
    expect((m.length - 17) % 4).toBe(0); // cỡ = 17 + 4 × phiên bản
    expect(m.every((row) => row.length === m.length)).toBe(true);
    const finder = (r: number, c: number) => [0, 6].every((i) => m[r + i]![c]! && m[r]![c + i]!) && !m[r + 1]![c + 1]! && m[r + 3]![c + 3]!;
    expect(finder(0, 0) && finder(0, m.length - 7) && finder(m.length - 7, 0)).toBe(true);
    expect(qrMatrix(TOKEN)).toEqual(m);
    expect(qrMatrix(`${TOKEN}x`)).not.toEqual(m);
  });

  it('TC M23 số 11 (giao diện) — QR trên thẻ in chỉ chứa mã thẻ, không chứa họ tên; họ tên in bằng chữ', () => {
    const { container } = render(<SafetyCard data={PRINT} />);
    const cardPath = container.querySelector('.ui-the-an-toan .ui-qr-o')!.getAttribute('d');
    const { container: alone } = render(<QrCode value={TOKEN} label="đối chứng" />);
    expect(cardPath).toBe(alone.querySelector('.ui-qr-o')!.getAttribute('d'));
    const { container: withName } = render(<QrCode value={`${TOKEN} ${NAME}`} label="có tên" />);
    expect(cardPath).not.toBe(withName.querySelector('.ui-qr-o')!.getAttribute('d'));
    const card = screen.getByTestId('the-an-toan');
    expect(within(card).getByText(NAME)).toBeTruthy();
    expect(within(card).getByRole('img').getAttribute('aria-label')).not.toContain(NAME);
    expect(within(card).getByText('Hạn đến: 20/12/2026')).toBeTruthy();
  });
});

describe('M23-10b: thẻ Huấn luyện – Thẻ', () => {
  it('bảng người × trạng thái: một lần gọi cho cả dự án; nhãn phổ biến nội quy, hạn thẻ, đủ điều kiện, lý do thiếu; người không có quyền sửa không thấy nút in', async () => {
    const s = mockServer({ '/api/du-an/p1/an-toan/huan-luyen': ROSTER });
    render(<TrainingTab projectId="p1" canEdit={false} today="2026-12-04" />);
    expect(await screen.findByText(NAME)).toBeTruthy();
    expect(s.calls.filter((c) => c.url.startsWith('/api/du-an/p1/an-toan/huan-luyen'))).toHaveLength(1);
    expect(s.calls[0]!.url).toBe('/api/du-an/p1/an-toan/huan-luyen?ngay=2026-12-04');
    expect(s.calls.some((c) => c.url.includes('/du-dieu-kien') || c.url.includes('/ho-so-nguoi-lao-dong'))).toBe(false); // không gọi từng người
    const table = screen.getByRole('table');
    const rowA = within(table).getByText(NAME).closest('tr')!;
    expect(within(rowA).getByText('Đã phổ biến')).toBeTruthy();
    expect(within(rowA).getByText('20/12/2026')).toBeTruthy();
    expect(within(rowA).getByText('Chứng chỉ an toàn: còn 16 ngày')).toBeTruthy();
    expect(within(rowA).getByText('Đủ')).toBeTruthy();
    expect(within(rowA).getByText('Chưa đủ')).toBeTruthy(); // cột Làm việc trên cao
    expect(within(rowA).getByText('Tổ cốp pha giả lập')).toBeTruthy();
    expect(within(rowA).getByText('Nhóm thử A (giả lập)')).toBeTruthy();
    const rowB = within(table).getByText('Trần Thị Thử').closest('tr')!;
    expect(within(rowB).getByText('Chưa')).toBeTruthy();
    expect(within(rowB).getByText('Chưa được phổ biến nội quy dự án.')).toBeTruthy();
    expect(within(rowB).getByText('Chưa có thẻ còn hạn')).toBeTruthy();
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toContain('Làm việc trên cao');
    expect(screen.queryByRole('button', { name: /^In / })).toBeNull();
    expect(screen.getByText(/không chặn chấm công hay vào cổng/)).toBeTruthy();
  });

  it('lọc "thiếu" / "sắp hết hạn" gửi bộ lọc lên máy chủ; đổi ngày xem gọi lại theo ngày', async () => {
    const s = mockServer({ '/api/du-an/p1/an-toan/huan-luyen': (_init: RequestInit | undefined, url: string) => ({ body: { ...ROSTER, loc: new URL(url, 'http://x').searchParams.get('loc'), nguoi: url.includes('loc=thieu') ? [ROSTER.nguoi[1]] : ROSTER.nguoi } }) });
    render(<TrainingTab projectId="p1" canEdit today="2026-12-04" />);
    await screen.findByText(NAME);
    fireEvent.change(screen.getByLabelText('Lọc'), { target: { value: 'thieu' } });
    await waitFor(() => expect(screen.queryByText(NAME)).toBeNull());
    expect(s.calls.at(-1)!.url).toBe('/api/du-an/p1/an-toan/huan-luyen?ngay=2026-12-04&loc=thieu');
    fireEvent.change(screen.getByLabelText('Lọc'), { target: { value: 'sap-het-han' } });
    await waitFor(() => expect(s.calls.at(-1)!.url).toBe('/api/du-an/p1/an-toan/huan-luyen?ngay=2026-12-04&loc=sap-het-han'));
    fireEvent.change(screen.getByLabelText(/Ngày xem/), { target: { value: '2026-12-25' } });
    await waitFor(() => expect(s.calls.at(-1)!.url).toBe('/api/du-an/p1/an-toan/huan-luyen?ngay=2026-12-25&loc=sap-het-han'));
  });

  it('TC M23 số 7 (giao diện) — chưa có yêu cầu: ghi "chưa có quy định được nhập"; đội trưởng thấy ghi chú tổ mình', async () => {
    mockServer({ '/api/du-an/p1/an-toan/huan-luyen': { ...ROSTER, coYeuCau: false, chiToMinh: true, ghiChu: 'Chưa có yêu cầu huấn luyện nào. Chưa có quy định được nhập (pháp chế nhập tham số của quy tắc).', nguoi: [] } });
    render(<TrainingTab projectId="p1" canEdit={false} today="2026-12-04" />);
    expect(await screen.findByText(/Chưa có quy định được nhập/)).toBeTruthy();
    expect(screen.getByText('Bạn đang xem người của tổ mình phụ trách.')).toBeTruthy();
    expect(screen.getByText('Chưa có ai được điều động về dự án vào ngày này.')).toBeTruthy();
  });

  it('in thẻ: thẻ chưa có mã QR thì cấp mã trước, rồi xem thẻ và in bằng trình duyệt (chỉ in tấm thẻ)', async () => {
    let issued = false;
    const s = mockServer({
      '/api/du-an/p1/an-toan/huan-luyen': ROSTER,
      '/api/an-toan/chung-chi/c1/in-the': () => (issued ? { body: PRINT } : { status: 409, body: { message: 'Thẻ chưa có mã QR. Bấm "Cấp mã QR" trước khi in.' } }),
      'POST /api/an-toan/chung-chi/c1/qr': () => {
        issued = true;
        return { status: 201, body: { chungChiId: 'c1', maQr: TOKEN, daThuHoiMaCu: false } };
      },
    });
    render(<TrainingTab projectId="p1" canEdit today="2026-12-04" />);
    fireEvent.click(await screen.findByRole('button', { name: 'In Chứng chỉ an toàn' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cấp mã QR' }));
    expect(await screen.findByTestId('the-an-toan')).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/an-toan/chung-chi/c1/qr')).toBe(true);
    let classDuringPrint = false;
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      classDuringPrint = document.body.classList.contains('ui-dang-in-the');
    });
    fireEvent.click(screen.getByRole('button', { name: 'In thẻ' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(classDuringPrint).toBe(true);
    expect(document.body.classList.contains('ui-dang-in-the')).toBe(false);
  });

  it('thẻ đã hết hạn: hộp in báo "Thẻ đã hết hạn"; lỗi máy chủ hiện lý do', async () => {
    mockServer({ '/api/an-toan/chung-chi/c1/in-the': { ...PRINT, conHan: false } });
    const card = ROSTER.nguoi[0]!.the[0]!;
    const { unmount } = render(<PrintCardDialog card={card} hoTen={NAME} onClose={() => {}} />);
    expect(await screen.findByText('Thẻ đã hết hạn.')).toBeTruthy();
    unmount();
    mockServer({ '/api/an-toan/chung-chi/c1/in-the': () => ({ status: 403, body: { message: 'Bạn không có quyền thực hiện thao tác này (cần quyền HUAN_LUYEN_AT_SUA).' } }) });
    render(<PrintCardDialog card={card} hoTen={NAME} onClose={() => {}} />);
    expect(await screen.findByText(/cần quyền HUAN_LUYEN_AT_SUA/)).toBeTruthy();
  });
});

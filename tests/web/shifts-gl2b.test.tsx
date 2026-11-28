// GL-2b (docs/59 mục 2–3): màn hình dùng danh mục ca làm việc và nguồn vốn chi tiết từ cấu hình của máy chủ.
// Ô chọn ca của thẻ chấm công lấy tên ca từ cấu hình; giá trị cũ CA_NGAY hiện là ca ứng với nó; thẻ hiện tên ca do máy chủ trả;
// trang Quản trị sửa được hai danh mục (hệ số làm đêm để trống = chưa nhập, CHUA-DOI-CHIEU); form dự án chọn nguồn vốn chi tiết.
// Dữ liệu trong tệp này đều là giả lập.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { KeyValueStore } from '../../app/web/src/diary/queue';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { factorText, FundingDetailTab, parseFactor, ShiftConfigTab } from '../../app/web/src/pages/AdminCatalogs';
import { ProjectCreateForm } from '../../app/web/src/pages/CreateForms';
import { SheetList, TimesheetEditPage } from '../../app/web/src/pages/TimesheetPage';
import { DEFAULT_SHIFTS, shiftCode, shiftName, shiftOptions } from '../../app/web/src/shifts';
import { sheetShiftName } from '../../app/web/src/timesheet/model';
import { TimesheetQueue } from '../../app/web/src/timesheet/queue';
import { mockServer } from './helpers';

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const SHIFTS = {
  danhSach: [
    { ...DEFAULT_SHIFTS[0] },
    { ...DEFAULT_SHIFTS[1], ten: 'Ca chiều' },
    { ...DEFAULT_SHIFTS[2] },
    { ma: 'CA_4', ten: 'Ca cũ đã ngừng', gioBatDau: '08:00', gioKetThuc: '17:00', laCaDem: false, heSoLamDemPhanVan: null, tuongThich: null, dangDung: false },
  ],
  ghiChuPhapLy: 'Hệ số làm đêm, giờ ca: CHUA-DOI-CHIEU với quy định lao động.',
};

describe('GL-2b: hàm thuần của danh mục ca và hệ số', () => {
  it('GL-2b: giá trị cũ hiểu theo ca tương ứng; ô chọn chỉ có ca đang dùng (thêm ca hiện tại nếu đã ngừng); tên ca kèm giờ', () => {
    const list = SHIFTS.danhSach;
    expect([shiftCode(list, 'CA_NGAY'), shiftCode(list, 'CA_DEM'), shiftCode(list, 'CA_2')]).toEqual(['CA_1', 'CA_3', 'CA_2']);
    expect(shiftName(list, 'CA_NGAY')).toBe('Ca 1');
    expect(shiftName(list, 'CA_2', true)).toBe('Ca chiều (14:00–22:00)');
    expect(shiftName(list, 'CA_X')).toBe('CA_X');
    expect(shiftOptions(list).map(([c]) => c)).toEqual(['CA_1', 'CA_2', 'CA_3']);
    expect(shiftOptions(list, 'CA_4').map(([c]) => c)).toEqual(['CA_1', 'CA_2', 'CA_3', 'CA_4']);
    expect(sheetShiftName({ ca: 'CA_NGAY', tenCa: 'Ca chiều' })).toBe('Ca chiều');
    expect(sheetShiftName({ ca: 'CA_DEM' })).toBe('Ca đêm');
  });

  it('GL-2b: hệ số làm đêm ghi phần vạn bằng số nguyên; để trống là chưa nhập; sai dạng báo lỗi', () => {
    expect([parseFactor('1,3'), parseFactor('1.35'), parseFactor('2'), parseFactor('  '), parseFactor('một')]).toEqual([13_000, 13_500, 20_000, null, 'loi']);
    expect([factorText(13_000), factorText(20_000), factorText(null)]).toEqual(['1,3', '2', '']);
  });

  it('GL-2b: hai thẻ Quản trị mới theo quyền toàn công ty', () => {
    const me = (quyen: string[]) => ({ vaiTro: [{ vaiTro: 'X', duAnId: null, quyen }], quyenCapRieng: [] });
    expect(visibleAdminTabs(me(['MAY_CAU_HINH']))).toEqual(['ca-lam-viec']);
    expect(visibleAdminTabs(me(['DU_AN_SUA']))).toEqual(['nguon-von']);
  });
});

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

describe('GL-2b: thẻ chấm công dùng danh mục ca', () => {
  const ENGINEER = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'CHAM_CONG_LAP'] }], quyenCapRieng: [] };

  it('GL-2b: ô chọn ca lấy tên từ cấu hình (không có ca đã ngừng); thẻ mới mặc định ca 1; chọn ca chiều thì nháp lưu mã CA_2', async () => {
    mockServer({
      '/api/toi': ENGINEER,
      '/api/cau-hinh-ca-lam-viec': SHIFTS,
      '/api/to-doi': [{ id: 'c1', ma: 'TO-01', ten: 'Tổ sắt giả lập', loai: 'CUA_368', toTruongId: null, dangDung: true }],
      '/api/cong-nhan': [],
      '/api/cau-hinh-cham-cong': { phutMotCong: 480 },
      '/api/du-an/p1/hang-muc': [],
      '/api/du-an/p1/hop-dong': [],
    });
    const queue = new TimesheetQueue(memoryStore());
    render(<TimesheetEditPage projectId="p1" syncKey="khoa-ca-01" queue={queue} />);
    expect(await screen.findByRole('option', { name: 'Ca chiều (14:00–22:00)' })).toBeInTheDocument();
    const select = screen.getByLabelText('Ca') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['CA_1', 'CA_2', 'CA_3']);
    expect(select.value).toBe('CA_1');
    await act(async () => void fireEvent.change(select, { target: { value: 'CA_2' } }));
    await waitFor(() => expect(queue.get('khoa-ca-01')).toMatchObject({ ca: 'CA_2' }));
  });

  it('GL-2b: danh sách thẻ hiện tên ca do máy chủ trả (ca 2 không còn hiện là "Ca ngày")', async () => {
    mockServer({
      '/api/du-an/p1/cham-cong': [
        { id: 's1', ngay: '2026-11-20', ca: 'CA_NGAY', maCa: 'CA_2', tenCa: 'Ca chiều', toDoiId: 'c1', tenToDoi: 'Tổ sắt giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u1', nguoiLap: 'Kỹ thuật giả lập', soCongNhan: 1, tongPhutThuong: 480, tongPhutLamThem: 0, laDinhChinh: false, conHieuLuc: true },
      ],
      '/api/to-doi': [],
    });
    render(<SheetList projectId="p1" canApprove={false} meId="u1" />);
    expect(await screen.findByText('Ca chiều')).toBeInTheDocument();
    expect(screen.queryByText('Ca ngày')).not.toBeInTheDocument();
  });
});

describe('GL-2b: trang Quản trị — danh mục ca, nguồn vốn chi tiết', () => {
  it('GL-2b: sửa hệ số làm đêm của ca 3 rồi lưu: gửi phần vạn; ghi chú CHUA-DOI-CHIEU hiện sẵn; hệ số sai dạng báo lỗi, không gửi', async () => {
    const server = mockServer({ '/api/cau-hinh-ca-lam-viec': SHIFTS, 'PUT /api/cau-hinh-ca-lam-viec': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }) });
    render(<ShiftConfigTab />);
    expect(await screen.findByText(/Hệ số làm đêm, giờ ca: CHUA-DOI-CHIEU/)).toBeInTheDocument();
    const factors = screen.getAllByLabelText('Hệ số làm đêm');
    fireEvent.change(factors[2], { target: { value: 'ba' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục ca' }));
    expect(await screen.findByText(/hệ số làm đêm ghi dạng 1,3/)).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(screen.getAllByLabelText('Hệ số làm đêm')[2], { target: { value: '1,3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục ca' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body));
    expect(body.danhSach.map((s: { ma: string; heSoLamDemPhanVan: number | null }) => [s.ma, s.heSoLamDemPhanVan])).toEqual([['CA_1', null], ['CA_2', null], ['CA_3', 13_000], ['CA_4', null]]);
    expect(body.danhSach[0]).not.toHaveProperty('heSo');
  });

  it('GL-2b: thêm nguồn vốn chi tiết mới và lưu; lỗi máy chủ (mục đã dùng) hiện đúng lời máy chủ', async () => {
    const list = { danhSach: [{ ma: 'ODA', ten: 'Vốn vay ODA', nhom: 'DAU_TU_CONG', dangDung: true }], ghiChuPhapLy: 'Danh mục nguồn vốn chi tiết: CHUA-DOI-CHIEU.' };
    let attempt = 0;
    const server = mockServer({
      '/api/cau-hinh-nguon-von-chi-tiet': list,
      'PUT /api/cau-hinh-nguon-von-chi-tiet': () => (++attempt === 1 ? { status: 400, body: { message: 'Không đổi được nhóm của nguồn vốn chi tiết "ODA" vì đã có dự án dùng.' } } : { body: list }),
    });
    render(<FundingDetailTab />);
    await screen.findByDisplayValue('Vốn vay ODA');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nguồn vốn' }));
    fireEvent.change(screen.getAllByLabelText('Mã')[1], { target: { value: 'vay_ngan_hang' } });
    fireEvent.change(screen.getAllByLabelText('Tên nguồn vốn')[1], { target: { value: 'Vốn vay ngân hàng thương mại' } });
    fireEvent.change(screen.getAllByLabelText('Nhóm nguồn vốn')[1], { target: { value: 'TU_NHAN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục nguồn vốn' }));
    expect(await screen.findByText(/vì đã có dự án dùng/)).toBeInTheDocument();
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body));
    expect(body.danhSach[1]).toEqual({ ma: 'VAY_NGAN_HANG', ten: 'Vốn vay ngân hàng thương mại', nhom: 'TU_NHAN', dangDung: true });
  });

  it('GL-2b: form lập dự án — chọn nguồn vốn chi tiết thì nhóm tự theo danh mục, gửi kèm mã chi tiết', async () => {
    const server = mockServer({
      '/api/toi': { vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_SUA'] }], quyenCapRieng: [] },
      '/api/doi-tac': [],
      '/api/cau-hinh-nguon-von-chi-tiet': { danhSach: [{ ma: 'ODA', ten: 'Vốn vay ODA', nhom: 'DAU_TU_CONG', dangDung: true }, { ma: 'PPP_BOT', ten: 'BOT', nhom: 'PPP', dangDung: true }, { ma: 'CU', ten: 'Đã ngừng', nhom: 'PPP', dangDung: false }] },
      'POST /api/du-an': { id: 'p-moi' },
    });
    render(<ProjectCreateForm />);
    const detail = (await screen.findByLabelText('Nguồn vốn chi tiết')) as HTMLSelectElement;
    expect([...detail.options].map((o) => o.value)).toEqual(['', 'ODA', 'PPP_BOT']);
    fireEvent.change(detail, { target: { value: 'ODA' } });
    expect(screen.getByLabelText('Nguồn vốn')).toHaveValue('DAU_TU_CONG');
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'DA-GL-ODA' } });
    fireEvent.change(screen.getByLabelText('Tên dự án'), { target: { value: 'Dự án vốn ODA giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập dự án' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'POST')!.body))).toMatchObject({ nguonVon: 'DAU_TU_CONG', nguonVonChiTiet: 'ODA' });
  });
});

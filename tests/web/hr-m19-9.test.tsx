// M19-9 (docs/52 mục 6.3, 6.4, 6.7; kiểm thử M19 số 8, 17): chấm công văn phòng (lưới tháng, ô chỉ đọc từ thẻ M13 và đơn nghỉ, trước khi
// chốt), đơn nghỉ (chờ tôi duyệt, số phép còn lại, vượt phép chỉ cảnh báo), trang Của tôi. Tràn ngang 390px đo bằng trình duyệt thật
// (scripts/chup-anh-giao-dien.cjs); bài này kiểm cấu trúc: điện thoại dùng danh sách theo ngày, trang Của tôi không có bảng nhiều cột.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { bpLabel, cellClass, cellText, leaveProblems, parseBp, sumCells, totalsBySymbol, waitingForMe, type GridCell, type LeaveRow, type SheetPreview } from '../../app/web/src/hr/attendance';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { compareDays, LeavePage } from '../../app/web/src/pages/LeavePage';
import { MyHrPage } from '../../app/web/src/pages/MyHrPage';
import { OfficeAttendancePage, scopeQuery } from '../../app/web/src/pages/OfficeAttendancePage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const UNIT = '33333333-3333-4333-8333-333333333333';
const EMP_A = '11111111-1111-4111-8111-111111111111';
const EMP_B = '22222222-2222-4222-8222-222222222222';
const SYMBOLS = [
  { ma: 'DI_LAM', ten: 'Đi làm', congPhanVan: 10000, tinhLuong: true, truPhepNam: false, loai: 'DI_LAM' },
  { ma: 'PHEP_NAM', ten: 'Nghỉ phép năm', congPhanVan: 10000, tinhLuong: true, truPhepNam: true, loai: 'NGHI_CO_LUONG' },
  { ma: 'NGHI_OM', ten: 'Nghỉ ốm', congPhanVan: 10000, tinhLuong: false, truPhepNam: false, loai: 'NGHI_KHONG_LUONG' },
  { ma: 'NGHI_LE', ten: 'Nghỉ lễ', congPhanVan: 10000, tinhLuong: true, truPhepNam: false, loai: 'LE' },
];

function viewer(quyen: string[]) {
  return { id: 'u1', hoTen: 'Người xem giả lập', vaiTro: [{ vaiTro: 'PHONG_NHAN_SU', duAnId: null, quyen }] };
}

const cell = (ngay: string, over: Partial<GridCell> = {}): GridCell => ({ ngay, kyHieu: null, cong: '0', nguon: 'TRONG', loaiNgay: 'THUONG', chiDoc: false, ...over });

function preview(over: Partial<SheetPreview> = {}): SheetPreview {
  return {
    thang: '2036-05', phamVi: 'Đơn vị Phòng giả lập', trangThai: 'MO', bangCongId: null, congChuan: '25',
    dong: [{
      nhanVienId: EMP_A, ma: 'NV-A', hoTen: 'Nhân viên A giả lập', congThucTe: '2', nghiCoLuong: { PHEP_NAM: '1' }, congKhongLuong: '0', phutLamThemThuong: 30, phutLamThemNgayNghi: 0, phutLamThemNgayLe: 0,
      ngay: [
        cell('2036-05-01', { loaiNgay: 'LE' }),
        cell('2036-05-02', { kyHieu: 'DI_LAM', cong: '1', nguon: 'NHAP_TAY' }),
        cell('2036-05-03', { cong: '1', nguon: 'THE_CHAM_CONG', chiDoc: true }),
        cell('2036-05-04', { kyHieu: 'PHEP_NAM', cong: '1', nguon: 'DON_NGHI', chiDoc: true }),
        cell('2036-05-05'),
      ],
    }],
    thieu: { ngayChuaCham: [{ nhanVienId: EMP_A, hoTen: 'Nhân viên A giả lập', ngay: ['2036-05-05'] }], donNghiChoDuyet: [], theChuaDuyet: [] },
    pl52: [],
    ...over,
  };
}

function leave(over: Partial<LeaveRow>): LeaveRow {
  return { id: 'l1', nhanVienId: EMP_B, kyHieu: 'PHEP_NAM', tuNgay: '2036-05-07', denNgay: '2036-05-08', nuaNgayDau: false, nuaNgayCuoi: false, lyDo: null, trangThai: 'CHO_DUYET', soNgay: '2', vuotPhep: false, yKien: null, nhanVien: { ma: 'NV-B', hoTen: 'Nhân viên B giả lập' }, phepConLai: '1,5', ...over };
}

afterEach(() => {
  setToken(null);
  window.location.hash = '';
  vi.unstubAllGlobals();
});

describe('M19-9 đường dẫn, menu, hàm thuần', () => {
  it('đường dẫn chấm công văn phòng, đơn nghỉ, của tôi', () => {
    expect(parseRoute('#/nhan-su/cham-cong')).toEqual({ page: 'cham-cong-vp', tab: 'luoi' });
    expect(parseRoute('#/nhan-su/cham-cong/ngay-le')).toEqual({ page: 'cham-cong-vp', tab: 'ngay-le' });
    expect(parseRoute('#/nhan-su/don-nghi')).toEqual({ page: 'don-nghi', tab: 'cho-duyet' });
    expect(parseRoute('#/nhan-su/don-nghi/cua-toi')).toEqual({ page: 'don-nghi', tab: 'cua-toi' });
    expect(parseRoute('#/cua-toi')).toEqual({ page: 'cua-toi' });
  });

  it('"Của tôi" hiện với mọi tài khoản nội bộ; chấm công văn phòng, đơn nghỉ theo quyền; tài khoản ngoài không thấy', () => {
    const ids = (quyen: string[]) => visibleMenu(viewer(quyen)).flatMap((g) => g.items.map((i) => i.id));
    expect(ids([])).toContain('cua-toi');
    expect(ids([])).not.toContain('cham-cong-vp');
    expect(ids(['CHAM_CONG_VP_LAP'])).toEqual(expect.arrayContaining(['cham-cong-vp', 'don-nghi']));
    expect(ids(['NGHI_PHEP_DUYET'])).toContain('don-nghi');
    expect(visibleMenu({ ...viewer(['CHAM_CONG_VP_LAP']), taiKhoanNgoai: true }).flatMap((g) => g.items.map((i) => i.id))).not.toContain('cua-toi');
  });

  it('công dạng chữ "1", "0,5" đổi qua phần vạn không qua số thực; tổng theo ký hiệu; ô thẻ công trường và đơn nghỉ khác màu', () => {
    expect([parseBp('1'), parseBp('0,5'), parseBp('12,25'), parseBp('2.5'), parseBp('x'), parseBp('')]).toEqual([10000, 5000, 122500, 25000, null, null]);
    expect([bpLabel(15000), bpLabel(0), bpLabel(122500)]).toEqual(['1,5', '0', '12,25']);
    const cells = preview().dong[0]!.ngay;
    expect(sumCells([{ cong: '1' }, { cong: '0,5' }, { cong: '0,25' }])).toBe('1,75');
    expect(totalsBySymbol(cells)).toEqual({ DI_LAM: '1', THE: '1', PHEP_NAM: '1' });
    expect(cells.map(cellText)).toEqual(['', 'DI_LAM', 'T', 'PHEP_NAM', '']);
    expect(cellClass(cells[2]!)).toContain('ui-o-cong-the');
    expect(cellClass(cells[3]!)).toContain('ui-o-cong-nghi');
    expect(cellClass(cells[0]!)).toContain('ui-o-cong-nghi-tuan');
    expect(scopeQuery(`DV:${UNIT}`, '2036-05')).toBe(`thang=2036-05&donViId=${UNIT}`);
    expect(scopeQuery('DA:p1', '2036-05')).toBe('thang=2036-05&duAnId=p1');
    expect(scopeQuery('', '2036-05')).toBeNull();
  });

  it('đơn chờ tôi duyệt bỏ đơn của chính tôi; kiểm đơn nghỉ; so số ngày dạng chữ', () => {
    const rows = [leave({ id: 'a' }), leave({ id: 'b', nhanVienId: EMP_A }), leave({ id: 'c', trangThai: 'DA_DUYET' })];
    expect(waitingForMe(rows, EMP_A).map((r) => r.id)).toEqual(['a']);
    expect(leaveProblems({ kyHieu: '', tuNgay: '2036-05-08', denNgay: '2036-05-07' })).toEqual(['Chọn loại nghỉ.', 'Đến ngày phải sau hoặc bằng từ ngày.']);
    expect(compareDays('2', '1,5')).toBeGreaterThan(0);
    expect(compareDays('1,5', '1,5')).toBe(0);
  });
});

describe('M19-9 màn hình', () => {
  it('lưới tháng (kiểm thử M19 số 8): ô từ thẻ công trường, đơn nghỉ không sửa được; ô văn phòng mở hộp thoại; khối trước khi chốt; nút chốt', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['CHAM_CONG_VP_LAP', 'CHAM_CONG_VP_DUYET', 'NHAN_SU_HO_SO_XEM']),
      '/api/don-vi': [{ id: UNIT, code: 'PGL', name: 'Phòng giả lập' }],
      '/api/du-an': [],
      '/api/cham-cong-vp/ky-hieu': SYMBOLS,
      '/api/bang-cong/kiem-tra': preview(),
    });
    render(<OfficeAttendancePage tab="luoi" />);
    const select = await screen.findByLabelText('Phạm vi');
    await waitFor(() => expect(within(select).getByText('Đơn vị: Phòng giả lập')).toBeTruthy());
    fireEvent.change(select, { target: { value: `DV:${UNIT}` } });
    expect(await screen.findByText('Nhân viên A giả lập')).toBeTruthy();
    expect(calls.some((c) => c.url.startsWith(`/api/bang-cong/kiem-tra?thang=`) && c.url.includes(`donViId=${UNIT}`))).toBe(true);
    const sheetCell = screen.getByLabelText(/ngày 03\/05\/2036: T \(Thẻ công trường, chỉ xem\)/);
    const leaveCell = screen.getByLabelText(/ngày 04\/05\/2036: PHEP_NAM \(Đơn nghỉ, chỉ xem\)/);
    expect((sheetCell as HTMLButtonElement).disabled).toBe(true);
    expect((leaveCell as HTMLButtonElement).disabled).toBe(true);
    const officeCell = screen.getByLabelText(/ngày 02\/05\/2036: DI_LAM$/);
    expect((officeCell as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(officeCell);
    expect(await screen.findByText('Nhân viên A giả lập — 02/05/2036')).toBeTruthy();
    expect(screen.getByText('Xóa ô này')).toBeTruthy();
    // Khối trước khi chốt, nút điền cả tháng, chốt.
    expect(screen.getByText('Ngày làm việc chưa chấm')).toBeTruthy();
    expect(screen.getByText('Điền cả tháng theo lịch')).toBeTruthy();
    expect(screen.getByText('Chốt bảng công')).toBeTruthy();
    // Cột tổng theo loại.
    expect(screen.getByText('DI_LAM: 1 · Thẻ: 1 · PHEP_NAM: 1')).toBeTruthy();
  });

  it('bảng công đã chốt: không điền, không sửa ô; người chốt thấy nút mở lại', async () => {
    mockServer({
      '/api/toi': viewer(['CHAM_CONG_VP_LAP', 'CHAM_CONG_VP_DUYET']),
      '/api/don-vi': [{ id: UNIT, code: 'PGL', name: 'Phòng giả lập' }],
      '/api/du-an': [],
      '/api/cham-cong-vp/ky-hieu': SYMBOLS,
      '/api/bang-cong/kiem-tra': preview({ trangThai: 'DA_CHOT', bangCongId: 'bc1' }),
    });
    render(<OfficeAttendancePage tab="luoi" />);
    const select = await screen.findByLabelText('Phạm vi');
    await waitFor(() => expect(within(select).getByText('Đơn vị: Phòng giả lập')).toBeTruthy());
    fireEvent.change(select, { target: { value: `DV:${UNIT}` } });
    expect(await screen.findByText('Mở lại')).toBeTruthy();
    expect(screen.queryByText('Điền cả tháng theo lịch')).toBeNull();
    expect((screen.getByLabelText(/ngày 02\/05\/2036: DI_LAM$/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('điện thoại: danh sách theo ngày thay cho lưới (không tràn ngang)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('900px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer({
      '/api/toi': viewer(['CHAM_CONG_VP_LAP']),
      '/api/don-vi': [{ id: UNIT, code: 'PGL', name: 'Phòng giả lập' }],
      '/api/du-an': [],
      '/api/cham-cong-vp/ky-hieu': SYMBOLS,
      '/api/bang-cong/kiem-tra': preview(),
    });
    render(<OfficeAttendancePage tab="luoi" />);
    const select = await screen.findByLabelText('Phạm vi');
    await waitFor(() => expect(within(select).getByText('Đơn vị: Phòng giả lập')).toBeTruthy());
    fireEvent.change(select, { target: { value: `DV:${UNIT}` } });
    expect(await screen.findByText('Chấm theo ngày')).toBeTruthy();
    expect(screen.queryByText('Lưới chấm công tháng')).toBeNull();
    expect(screen.getByLabelText('Ký hiệu của Nhân viên A giả lập')).toBeTruthy();
  });

  it('đơn nghỉ chờ tôi duyệt: hiện số phép còn lại; vượt phép chỉ cảnh báo, vẫn duyệt được', async () => {
    const { calls } = mockServer({
      '/api/toi': viewer(['NGHI_PHEP_DUYET']),
      '/api/nhan-vien/cua-toi': { id: EMP_A, hoTen: 'Tôi giả lập' },
      '/api/don-nghi': [leave({}), leave({ id: 'mine', nhanVienId: EMP_A, nhanVien: { ma: 'NV-A', hoTen: 'Tôi giả lập' } })],
      '/api/cham-cong-vp/ky-hieu': SYMBOLS,
      'POST /api/don-nghi/l1/duyet': { ...leave({ trangThai: 'DA_DUYET' }), canhBao: ['Vượt phép giả lập.'] },
    });
    render(<LeavePage tab="cho-duyet" />);
    expect(await screen.findByText('Nhân viên B giả lập')).toBeTruthy();
    expect(screen.queryByText('Tôi giả lập')).toBeNull();
    fireEvent.click(screen.getByText('Duyệt'));
    expect(await screen.findByText('Đơn này vượt số phép còn lại — vẫn duyệt được, đơn sẽ ghi "vượt phép".')).toBeTruthy();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Duyệt'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/don-nghi/l1/duyet')).toBe(true));
    expect(await screen.findByText(/Đã duyệt đơn của Nhân viên B giả lập/)).toBeTruthy();
  });

  it('trang Của tôi: công tháng, phép còn lại, phiếu lương, chứng chỉ sắp hết; gửi đơn nghỉ = lập rồi gửi', async () => {
    const { calls } = mockServer({
      '/api/nhan-vien/cua-toi': { id: EMP_A, ma: 'NV-A', hoTen: 'Tôi giả lập', donVi: { id: UNIT, ma: 'PGL', ten: 'Phòng giả lập' }, chucDanh: null, trangThai: 'CHINH_THUC' },
      '/api/cham-cong-vp': { congChuan: '25', ngay: [{ cong: '1' }, { cong: '0,5' }] },
      [`/api/nhan-vien/${EMP_A}/phep-nam`]: { nam: 2036, daNhap: true, canCu: 'x', duocHuong: '12', chuyenSang: '0', daDung: '1', conLai: '11', conLaiPhanVan: 110000 },
      '/api/don-nghi': [],
      '/api/cham-cong-vp/ky-hieu': SYMBOLS,
      '/api/phieu-luong-cua-toi': { phieu: [{ kyId: 'k1', thang: '2036-04', congTinhLuong: 24, congChuan: 25, khoan: [{ ma: 'LCB', ten: 'Lương cơ bản giả lập', loai: 'THU_NHAP', soTien: '15000000' }], tongThuNhap: '15000000', tongKhauTru: '0', truTamUng: '0', thucLinh: '15000000' }] },
      [`/api/nhan-vien/${EMP_A}/hop-dong-lao-dong`]: [],
      [`/api/nhan-vien/${EMP_A}/chung-chi`]: [{ id: 'c1', tenLoai: 'An toàn giả lập', so: 'CC-1', ngayHetHan: '2036-06-01', trangThai: 'SAP_HET_HAN', nhanTrangThai: 'Sắp hết hạn' }],
      [`/api/nhan-vien/${EMP_A}/dao-tao`]: [],
      'POST /api/don-nghi': leave({ id: 'new', nhanVienId: EMP_A, trangThai: 'NHAP' }),
      'POST /api/don-nghi/new/gui': { ...leave({ id: 'new', nhanVienId: EMP_A }), soNgay: '1' },
    });
    render(<MyHrPage />);
    expect(await screen.findByText('1,5')).toBeTruthy();
    expect(await screen.findByText('11')).toBeTruthy();
    expect(await screen.findByText('Tháng 04/2036 — thực lĩnh 15.000.000 đồng')).toBeTruthy();
    expect(await screen.findByText(/An toàn giả lập số CC-1/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Loại nghỉ'), { target: { value: 'PHEP_NAM' } });
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2036-05-07' } });
    fireEvent.click(screen.getByText('Gửi đơn nghỉ', { selector: 'button' }));
    expect(await screen.findByText(/Đã gửi đơn nghỉ 1 ngày, chờ duyệt/)).toBeTruthy();
    const created = calls.find((c) => c.method === 'POST' && c.url === '/api/don-nghi');
    expect(JSON.parse(String(created?.body))).toMatchObject({ nhanVienId: EMP_A, kyHieu: 'PHEP_NAM', tuNgay: '2036-05-07', denNgay: '2036-05-07' });
    // Loại nghỉ chỉ gồm ký hiệu nghỉ (không có đi làm, nghỉ lễ).
    const options = within(screen.getByLabelText('Loại nghỉ')).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Chọn loại nghỉ', 'Nghỉ phép năm (trừ phép năm)', 'Nghỉ ốm']);
  });

  it('trang Của tôi: tài khoản chưa nối hồ sơ thì báo chưa nối', async () => {
    mockServer({ '/api/nhan-vien/cua-toi': () => ({ status: 404, body: { message: 'Tài khoản của bạn chưa nối với hồ sơ nhân viên nào.' } }) });
    render(<MyHrPage />);
    expect(await screen.findByText(/chưa nối với hồ sơ nhân viên nào. Phòng nhân sự nối tài khoản/)).toBeTruthy();
  });
});

describe('M19-9 mã nguồn theo bộ thành phần (docs/60)', () => {
  it('màn hình chấm công, đơn nghỉ, của tôi không viết <table>, <button> trần, không viết màu; trang Của tôi không dùng bảng nhiều cột', () => {
    for (const file of ['OfficeAttendancePage.tsx', 'LeavePage.tsx', 'MyHrPage.tsx']) {
      const src = readFileSync(join(__dirname, '../../app/web/src/pages', file), 'utf8');
      expect(src, file).not.toMatch(/<table|<button/);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{6}\b|style=\{\{/);
    }
    expect(readFileSync(join(__dirname, '../../app/web/src/pages/MyHrPage.tsx'), 'utf8')).not.toMatch(/<DataTable|<Table/);
  });
});

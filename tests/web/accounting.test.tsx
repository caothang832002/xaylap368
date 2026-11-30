// M15-4 (docs/51 mục M15.6): màn hình "Kết nối kế toán" (hộp thư đi, lỗi, ánh xạ, giao tiếp, kỳ quản trị, đối chiếu) và nhãn trạng thái kế
// toán ở trang chứng từ gốc. Giao diện không tự quyết quyền, không tự tính tiền: máy chủ đã có kiểm thử M15-1, M15-2, M15-3, M15-4. Dữ liệu
// đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AccountingStatusBadge } from '../../app/web/src/accounting/AccountingStatus';
import { accountPayload, filterMappings, importSummary, monthEnded, monthLabel, outboxQuery, sourcePath, sourceStatusLabel, type MappingRow, type OutboxList } from '../../app/web/src/accounting/model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { AccountingPage } from '../../app/web/src/pages/AccountingPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const CHIEF_ACCOUNTANT = { id: 'u-ktt', vaiTro: [role('KE_TOAN_TRUONG', ['KE_TOAN_KET_NOI', 'KE_TOAN_ANH_XA', 'KY_QUAN_TRI_KHOA', 'KY_QUAN_TRI_MO', 'DOI_CHIEU_KE_TOAN'])], quyenCapRieng: [] };
const ENGINEER = { id: 'u-kt', vaiTro: [role('KY_THUAT_HIEN_TRUONG', ['DU_AN_XEM'], 'p1')], quyenCapRieng: [] };
const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }];

const row = (change: Partial<OutboxList['muc'][number]>): OutboxList['muc'][number] => ({
  id: 'o1', duAnId: 'p1', loai: 'HOA_DON_RA', tenLoai: 'Hóa đơn bán ra', chungTuGocId: 'inv1', lanThayDoi: 1, khoaNghiepVu: 'HOA_DON_RA:inv1:1', ngay: '2026-10-10', so: '1C26TGL-0001',
  noiDung: {}, loi: null, trangThai: 'CHO_XUAT', maHachToan: null, soLanXuat: 0, xuatLanCuoi: null, ...change,
});
const OUTBOX: OutboxList = {
  ghiChu: 'Phần mềm không hạch toán.',
  dem: { CHO_XUAT: 3, LOI: 2, DA_XUAT: 1, DA_HACH_TOAN: 4, CAN_HUY: 1, DA_HUY: 0 },
  cacLoai: [{ loai: 'HOA_DON_RA', ten: 'Hóa đơn bán ra' }, { loai: 'THU', ten: 'Phiếu thu' }],
  muc: [row({}), row({ id: 'o2', so: 'PT-02', loai: 'THU', tenLoai: 'Phiếu thu', chungTuGocId: 'c1', trangThai: 'CAN_HUY', khoaNghiepVu: 'THU:c1:1' }), row({ id: 'o3', so: 'PN-03', loai: 'NHAP_KHO', tenLoai: 'Phiếu nhập kho', chungTuGocId: 'v1', trangThai: 'DA_HACH_TOAN', maHachToan: 'PN-KT-9' })],
};
const EXCHANGE = { id: 'x1', chieu: 'XUAT', boKetNoi: 'TEP_EXCEL', tenTep: 'chung-tu-2026-11-29.xlsx', kichThuoc: 100, soChungTu: 4, soLoi: 0, ketQua: 'THANH_CONG', tomTat: {}, phatLaiCua: null, luc: '2026-11-29T02:00:00.000Z' };
const sent = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));

beforeEach(() => {
  setToken('tok');
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M15-4: hàm thuần, đường dẫn, menu', () => {
  it('nhãn ở trang chứng từ gốc: chưa xuất, đã xuất, đã hạch toán + mã; không có bản ghi thì không hiện', () => {
    const s = (trangThai: string, maHachToan: string | null = null) => ({ loai: 'THU', trangThai, maHachToan, lanThayDoi: 1, soLoi: 0 }) as never;
    expect(sourceStatusLabel(null)).toBeNull();
    expect(sourceStatusLabel(s('CHO_XUAT'))!.text).toBe('Kế toán: chưa xuất');
    expect(sourceStatusLabel(s('LOI'))!.text).toBe('Kế toán: chưa xuất (thiếu ánh xạ)');
    expect(sourceStatusLabel(s('DA_XUAT'))!.text).toBe('Kế toán: đã xuất');
    expect(sourceStatusLabel(s('DA_HACH_TOAN', 'PT-0042'))).toMatchObject({ text: 'Kế toán: đã hạch toán · PT-0042', tone: 'dat' });
    expect(sourceStatusLabel(s('CAN_HUY'))!.text).toBe('Kế toán: cần hủy bên kế toán');
  });

  it('đường dẫn chứng từ gốc, tháng đã qua, lọc ánh xạ, chuỗi truy vấn', () => {
    expect(sourcePath('KY_THAU_PHU', 'k1', 'p1')).toBe('thanh-toan/k1');
    expect(sourcePath('XUAT_KHO', 'v1', 'p1')).toBe('phieu-kho/v1');
    expect(sourcePath('HOA_DON_VAO', 'h1', 'p1')).toBe('du-an/p1/kho/hoa-don/h1');
    expect(sourcePath('THU', 'c1', 'p1')).toBe('du-an/p1/dong-tien/thu-chi');
    expect(sourcePath('CHI_PHI_GHI_TAY', 'e1', 'p1')).toBe('du-an/p1/chi-phi/so');
    expect(sourcePath('KHAC', 'x', 'p1')).toBeNull();
    expect(monthLabel('2026-03')).toBe('tháng 3/2026');
    expect([monthEnded('2026-10', '2026-11-29'), monthEnded('2026-11', '2026-11-29'), monthEnded('2026-12', '2026-11-29')]).toEqual([true, false, false]);
    const rows: MappingRow[] = [
      { id: 'm1', loai: 'DOI_TUONG', maNoiBo: 'u1', tenNoiBo: 'DT-01 – Chủ đầu tư giả lập', maKeToan: 'KH001', tenKeToan: null, hieuLucTu: '2026-01-01' },
      { id: 'm2', loai: 'VAT_TU', maNoiBo: 'u2', tenNoiBo: 'XM – Xi măng', maKeToan: 'VT-XM', tenKeToan: 'Xi măng PCB40', hieuLucTu: '2026-01-01' },
    ];
    expect(filterMappings(rows, '', 'xi MĂNG').map((r) => r.id)).toEqual(['m2']);
    expect(filterMappings(rows, 'DOI_TUONG', '').map((r) => r.id)).toEqual(['m1']);
    expect(filterMappings(rows, '', 'kh001').map((r) => r.id)).toEqual(['m1']);
    expect(outboxQuery({ trangThai: 'LOI', loai: '', duAnId: 'p1', thang: '' })).toBe('?trangThai=LOI&duAnId=p1');
    expect(outboxQuery({ trangThai: '', loai: '', duAnId: '', thang: '' })).toBe('');
  });

  it('#/ke-toan/<thẻ>; mục menu "Kết nối kế toán" chỉ hiện với người có quyền kế toán', () => {
    expect(parseRoute('#/ke-toan')).toEqual({ page: 'ke-toan', tab: 'hop-thu-di' });
    expect(parseRoute('#/ke-toan/doi-chieu')).toEqual({ page: 'ke-toan', tab: 'doi-chieu' });
    expect(parseRoute('#/ke-toan/khong-co')).toEqual({ page: 'ke-toan', tab: 'hop-thu-di' });
    expect(MENU.flatMap((g) => g.items).find((i) => i.id === 'ke-toan')!.pages).toEqual(['ke-toan']);
    const ids = (me: object) => visibleMenu(me as never).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(CHIEF_ACCOUNTANT)).toContain('ke-toan');
    expect(ids(ENGINEER)).not.toContain('ke-toan');
    expect(ids({ vaiTro: [role('BAN_GIAM_DOC', ['KY_QUAN_TRI_MO'])], quyenCapRieng: [] })).toContain('ke-toan');
  });
});

describe('M15-4: màn hình Kết nối kế toán', () => {
  it('hộp thư đi: ô số theo trạng thái, liên kết chứng từ gốc; Xuất tệp gửi lệnh xuất rồi tải đúng tệp vừa xuất; Đã hủy bên kế toán', async () => {
    const { calls } = mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/du-an': PROJECTS,
      '/api/ke-toan/hop-thu-di': OUTBOX,
      '/api/ke-toan/chenh-ma': { ghiChu: 'Không ghi đè.', muc: [] },
      'POST /api/ke-toan/xuat': () => ({ status: 201, body: EXCHANGE }),
      '/api/ke-toan/giao-tiep/x1/tep': { ok: true },
      'POST /api/ke-toan/hop-thu-di/o2/da-huy': () => ({ status: 201, body: { id: 'o2', trangThai: 'DA_HUY' } }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AccountingPage tab="hop-thu-di" />);
    const table = await screen.findByRole('table', { name: 'Hộp thư đi' });
    expect(screen.getByRole('link', { name: 'Xem nhóm lỗi' })).toHaveAttribute('href', '#/ke-toan/loi');
    expect(screen.getAllByText('Đã xuất, chưa hạch toán').length).toBeGreaterThan(0);
    expect(within(table).getByText('PN-KT-9')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Mở chứng từ gốc PN-03' })).toHaveAttribute('href', '#/phieu-kho/v1');
    fireEvent.click(screen.getByRole('button', { name: /Xuất tệp/ }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/ke-toan/giao-tiep/x1/tep')).toBe(true));
    expect(sent(calls, 'POST', '/api/ke-toan/xuat')).toEqual([{}]);
    expect(await screen.findByText('Đã xuất 4 chứng từ (chung-tu-2026-11-29.xlsx).')).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: 'Đã hủy bên kế toán' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/ke-toan/hop-thu-di/o2/da-huy')).toBe(true));
  });

  it('thẻ Lỗi: nhóm theo nguyên nhân; "Sửa ánh xạ" mở sẵn đúng mã nội bộ, lưu rồi tự kiểm lại', async () => {
    const { calls } = mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/ke-toan/hop-thu-di/loi': { tong: 2, nhom: [{ loi: 'Đối tác "Chủ đầu tư giả lập" chưa có mã đối tượng bên kế toán.', anhXa: { loai: 'DOI_TUONG', maNoiBo: 'pa1', ten: 'Chủ đầu tư giả lập' }, chungTu: [{ id: 'o1', loai: 'HOA_DON_RA', tenLoai: 'Hóa đơn bán ra', so: '0001', ngay: '2026-10-10' }, { id: 'o4', loai: 'THU', tenLoai: 'Phiếu thu', so: 'PT-04', ngay: '2026-10-12' }] }] },
      'POST /api/ke-toan/anh-xa': () => ({ status: 201, body: { id: 'm9' } }),
      'POST /api/ke-toan/hop-thu-di/kiem-lai': () => ({ status: 201, body: { hetLoi: 2, conLoi: 0 } }),
    });
    render(<AccountingPage tab="loi" />);
    expect(await screen.findByText('2 chứng từ đang lỗi, 1 nguyên nhân')).toBeInTheDocument();
    expect(screen.getByText('Phiếu thu PT-04 · 12/10/2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa ánh xạ' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Chủ đầu tư giả lập')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu ánh xạ' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Phải ghi mã bên kế toán.');
    fireEvent.change(within(dialog).getByLabelText(/Mã bên kế toán/), { target: { value: ' KH001 ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu ánh xạ' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/ke-toan/hop-thu-di/kiem-lai')).toEqual([{}]));
    expect(sent(calls, 'POST', '/api/ke-toan/anh-xa')).toEqual([{ loai: 'DOI_TUONG', maNoiBo: 'pa1', maKeToan: 'KH001', tenKeToan: null, hieuLucTu: '2000-01-01' }]);
    expect(await screen.findByText('Đã thêm ánh xạ và kiểm lại các chứng từ lỗi.')).toBeInTheDocument();
  });

  it('thẻ Ánh xạ: ô tìm lọc bảng; người chỉ xem không có nút thêm, sửa', async () => {
    mockServer({
      '/api/toi': { vaiTro: [role('KE_TOAN', ['KE_TOAN_KET_NOI'], 'p1')], quyenCapRieng: [] },
      '/api/ke-toan/anh-xa': {
        ghiChu: 'Phần mềm không hạch toán.',
        cacLoai: [{ loai: 'DOI_TUONG', ten: 'Đối tượng (đối tác)' }],
        muc: [
          { id: 'm1', loai: 'DOI_TUONG', maNoiBo: 'u1', tenNoiBo: 'DT-01 – Chủ đầu tư giả lập', maKeToan: 'KH001', tenKeToan: null, hieuLucTu: '2026-01-01' },
          { id: 'm2', loai: 'VAT_TU', maNoiBo: 'u2', tenNoiBo: 'XM – Xi măng', maKeToan: 'VT-XM', tenKeToan: null, hieuLucTu: '2026-01-01' },
        ],
      },
    });
    render(<AccountingPage tab="anh-xa" />);
    const table = await screen.findByRole('table', { name: 'Ánh xạ' });
    expect(within(table).getByText('KH001')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tìm'), { target: { value: 'xi măng' } });
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Ánh xạ' })).queryByText('KH001')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Thêm ánh xạ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
  });

  it('thẻ Giao tiếp: lần có lỗi mới có nút Phát lại; tải lại tệp', async () => {
    const { calls } = mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/ke-toan/giao-tiep': { boKetNoi: 'TEP_EXCEL', muc: [EXCHANGE, { ...EXCHANGE, id: 'x2', chieu: 'NHAP', tenTep: 'ket-qua.xlsx', ketQua: 'CO_LOI', soLoi: 1 }] },
      'POST /api/ke-toan/giao-tiep/x2/phat-lai': () => ({ status: 201, body: { ...EXCHANGE, id: 'x3' } }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AccountingPage tab="giao-tiep" />);
    expect(await screen.findByText(/Bộ kết nối đang dùng: TEP_EXCEL/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Phát lại' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Tải tệp' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Phát lại' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/ke-toan/giao-tiep/x2/phat-lai')).toBe(true));
  });

  it('thẻ Kỳ quản trị: lịch 12 tháng; chỉ tháng đã qua có nút Khóa; mở lại phải ghi lý do', async () => {
    const year = new Date().getFullYear();
    // Màn hình lấy "hôm nay" bằng toISOString (UTC). Sáng 1 tháng theo giờ Việt Nam, tháng lịch máy vẫn là tháng trước ở UTC.
    const today = new Date().toISOString().slice(0, 10);
    const months = Array.from({ length: 12 }, (_, i) => ({ thang: `${year}-${String(i + 1).padStart(2, '0')}`, trangThai: i === 0 ? 'KHOA' : 'MO', khoaLuc: null, moLaiLuc: null, lyDoMoLai: null }));
    const { calls } = mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/ke-toan/ky-quan-tri': { nam: year, thang: months },
      [`POST /api/ke-toan/ky-quan-tri/${year}-01/mo-lai`]: () => ({ status: 201, body: months[0] }),
    });
    render(<AccountingPage tab="ky-quan-tri" />);
    const grid = await screen.findByRole('list', { name: `Lịch kỳ quản trị năm ${year}` });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(12);
    // Tháng 1 đã khóa. Tháng đã qua so với hôm nay (UTC, cùng quy tắc monthEnded) có nút Khóa; tháng hiện tại và sau đó không có.
    expect(within(grid).queryAllByRole('button', { name: /Khóa/ })).toHaveLength(months.filter((p, i) => i > 0 && p.thang < today.slice(0, 7)).length);
    fireEvent.click(within(grid).getByRole('button', { name: /Mở lại/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mở lại' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Phải ghi lý do mở lại kỳ.');
    fireEvent.change(within(dialog).getByLabelText(/Lý do mở lại/), { target: { value: 'Bổ sung hóa đơn nhận muộn (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mở lại' }));
    await waitFor(() => expect(sent(calls, 'POST', `/api/ke-toan/ky-quan-tri/${year}-01/mo-lai`)).toEqual([{ lyDo: 'Bổ sung hóa đơn nhận muộn (giả lập)' }]));
  });

  it('thẻ Đối chiếu: chọn lần nhập thì hiện đúng dòng chênh và chứng từ gây chênh (số do máy chủ tính)', async () => {
    mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/du-an': PROJECTS,
      '/api/ke-toan/so-du': [{ id: 'b1', ngay: '2026-10-31', loai: 'CONG_NO_PHAI_THU', tenTep: 'so-du-thang-10.xlsx', soDong: 3, luc: '2026-11-01T00:00:00.000Z' }],
      '/api/ke-toan/so-du/b1/doi-chieu': {
        id: 'b1', ngay: '2026-10-31', loai: 'CONG_NO_PHAI_THU', tenTep: 'so-du-thang-10.xlsx',
        tong: { soDuKeToan: '1500000000', soDuPhanMem: '1700000000', soDong: 3, soDongChenh: 2 },
        chenh: [
          { maDoiTuong: 'KH001', maCongTrinh: null, doiTac: [{ id: 'pa1', ma: 'DT-01', ten: 'Chủ đầu tư giả lập' }], duAnId: 'p1', soDuKeToan: '1000000000', soDuPhanMem: '1200000000', chenh: '-200000000', ghiChu: null, chungTu: { chuaXuat: [{ id: 'o1', khoa: 'HOA_DON_RA:inv1:1', loai: 'HOA_DON_RA', ngay: '2026-10-20', so: '0007', soTien: '200000000', trangThai: 'CHO_XUAT', maHachToan: null }], daXuatChuaHachToan: [], chenhMa: [] } },
          { maDoiTuong: 'KH009', maCongTrinh: null, doiTac: [], duAnId: null, soDuKeToan: '500000000', soDuPhanMem: '0', chenh: '500000000', ghiChu: 'Mã đối tượng chưa ánh xạ với đối tác nào trong phần mềm.' },
        ],
        khop: [{ maDoiTuong: 'KH002', maCongTrinh: null, doiTac: [], duAnId: null, soDuKeToan: '0', soDuPhanMem: '0', chenh: '0', ghiChu: null }],
        ghiChu: 'Phần mềm không tự điều chỉnh số nào.',
      },
    });
    render(<AccountingPage tab="doi-chieu" />);
    expect(await screen.findByText('Nhập tệp số dư từ kế toán')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Xem' }));
    const table = await screen.findByRole('table', { name: 'Dòng chênh theo đối tượng' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('DT-01 – Chủ đầu tư giả lập')).toBeInTheDocument();
    expect(within(table).getByText('Chờ xuất · 0007 · 20/10/2026 · 200.000.000 đ')).toBeInTheDocument();
    expect(within(table).getByText('Mã đối tượng chưa ánh xạ với đối tác nào trong phần mềm.')).toBeInTheDocument();
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(screen.getByText('1 đối tượng khớp.')).toBeInTheDocument();
  });
});

describe('M15-4b: nhập ánh xạ từ Excel, tài khoản mặc định', () => {
  const ACCOUNTS = { ghiChu: 'Phần mềm không đặt sẵn tài khoản nào.', muc: [{ loai: 'THU', tenLoai: 'Phiếu thu', no: '1121', co: '131', thue: null }, { loai: 'CHI', tenLoai: 'Phiếu chi', no: null, co: null, thue: null }] };
  const MAPPINGS = { ghiChu: 'Phần mềm không hạch toán.', cacLoai: [{ loai: 'DOI_TUONG', ten: 'Đối tượng (đối tác)' }], muc: [] };

  it('hàm thuần: câu tóm tắt lần nhập; chỉ gửi loại chứng từ có đổi, ô trống thành null', () => {
    expect(importSummary({ TAO: 3, SUA: 1, GIU: 2 })).toBe('thêm 3, sửa 1, giữ nguyên 2');
    const edited = [{ ...ACCOUNTS.muc[0]!, co: ' 131 ' }, { ...ACCOUNTS.muc[1]!, no: '1111 ', co: '' }];
    expect(accountPayload(ACCOUNTS.muc, edited)).toEqual({ CHI: { no: '1111', co: null, thue: null } });
  });

  it('nhập từ Excel: xem trước từng dòng (thêm, sửa có mã cũ → mới) rồi mới có nút ghi; ghi xong báo tóm tắt', async () => {
    const result = (xemTruoc: boolean) => ({
      xemTruoc,
      tong: { TAO: 1, SUA: 1, GIU: 0 },
      dong: [
        { dong: 2, loai: 'DOI_TUONG', tenLoai: 'Đối tượng (đối tác)', maNoiBo: 'DT-01', tenNoiBo: 'DT-01 – Chủ đầu tư giả lập', maKeToan: 'KH001', tenKeToan: null, hieuLucTu: '2000-01-01', viec: 'TAO', maCu: null },
        { dong: 3, loai: 'VAT_TU', tenLoai: 'Vật tư', maNoiBo: 'XM', tenNoiBo: 'XM – Xi măng', maKeToan: 'VT-XM2', tenKeToan: null, hieuLucTu: '2026-01-01', viec: 'SUA', maCu: 'VT-XM' },
      ],
    });
    const { calls } = mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/ke-toan/anh-xa': MAPPINGS,
      '/api/ke-toan/tai-khoan-mac-dinh': ACCOUNTS,
      'POST /api/ke-toan/anh-xa/nhap': (init: RequestInit | undefined) => ({ status: 201, body: result((init?.body as FormData).get('xemTruoc') === '1') }),
    });
    render(<AccountingPage tab="anh-xa" />);
    fireEvent.click(await screen.findByRole('button', { name: /Nhập từ Excel/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Chọn tệp ánh xạ');
    expect(within(dialog).queryByRole('button', { name: 'Ghi ánh xạ' })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Tệp ánh xạ'), { target: { files: [new File(['x'], 'anh-xa.xlsx')] } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xem trước' }));
    expect(await within(dialog).findByText('Xem trước: thêm 1, sửa 1, giữ nguyên 0.')).toBeInTheDocument();
    expect(within(dialog).getByText('VT-XM → VT-XM2')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi ánh xạ' }));
    expect(await screen.findByText(/Đã nhập ánh xạ: thêm 1, sửa 1, giữ nguyên 0\./)).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === 'POST' && c.url === '/api/ke-toan/anh-xa/nhap').map((c) => (c.body as FormData).get('xemTruoc'));
    expect(posts).toEqual(['1', null]);
  });

  it('tài khoản mặc định: sửa ô rồi lưu chỉ gửi loại có đổi; người chỉ xem thấy bảng, không có ô nhập', async () => {
    const { calls } = mockServer({
      '/api/toi': CHIEF_ACCOUNTANT,
      '/api/ke-toan/anh-xa': MAPPINGS,
      '/api/ke-toan/tai-khoan-mac-dinh': ACCOUNTS,
      'PUT /api/ke-toan/tai-khoan-mac-dinh': () => ({ body: ACCOUNTS }),
    });
    render(<AccountingPage tab="anh-xa" />);
    fireEvent.change(await screen.findByLabelText('Tài khoản nợ — Phiếu chi'), { target: { value: '1111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tài khoản' }));
    await waitFor(() => expect(sent(calls, 'PUT', '/api/ke-toan/tai-khoan-mac-dinh')).toEqual([{ CHI: { no: '1111', co: null, thue: null } }]));
    expect(await screen.findByText('Đã lưu tài khoản mặc định.')).toBeInTheDocument();
  });
});

describe('M15-4: nhãn trạng thái kế toán ở trang chứng từ gốc', () => {
  it('hiện "đã hạch toán" kèm mã; chứng từ chưa có bản ghi xuất thì không hiện gì', async () => {
    const { calls } = mockServer({
      '/api/ke-toan/trang-thai': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('v1') ? { v1: { loai: 'NHAP_KHO', trangThai: 'DA_HACH_TOAN', maHachToan: 'PN-KT-9', lanThayDoi: 1, soLoi: 0 } } : {} }),
    });
    const { container, rerender } = render(<AccountingStatusBadge source="PHIEU_KHO" id="v1" />);
    expect(await screen.findByText('Kế toán: đã hạch toán · PN-KT-9')).toBeInTheDocument();
    expect(calls[0]!.url).toBe('/api/ke-toan/trang-thai?nguon=PHIEU_KHO&ids=v1');
    rerender(<AccountingStatusBadge source="PHIEU_KHO" id="v2" />);
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});

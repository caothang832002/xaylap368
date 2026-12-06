// M31-7 (docs/64 mục 6.1–6.3; kiểm thử M31 số 2 và 15): màn hình NCR — danh sách bảng/thẻ, chi tiết, nâng từ tồn tại,
// cảnh báo khi lập biên bản (không ngăn lưu), báo đã sửa ở cổng thầu phụ. Dữ liệu đều là giả lập. PL-77 chỉ CANH_BAO.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { Issue } from '../../app/web/src/fieldwork/model';
import { IssuesTab } from '../../app/web/src/pages/FieldworkPage';
import { AcceptanceCreatePage } from '../../app/web/src/pages/AcceptanceEditPage';
import { ExternalProjectPage } from '../../app/web/src/pages/ExternalPortalPage';
import { QualityPage } from '../../app/web/src/pages/QualityPage';
import {
  analysisBody, canUpgrade, filterNcrs, LEGAL_NOTE, linkItems, showReportFixed, upgradeBody, verifyBody, warningQuery,
  type NcrListFilter,
} from '../../app/web/src/quality/ncr-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const ME = {
  id: 'u1', hoTen: 'Cán bộ chất lượng giả lập', taiKhoanNgoai: false,
  vaiTro: [{ vaiTro: 'CAN_BO_CHAT_LUONG', duAnId: 'p1', quyen: ['CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'CHAT_LUONG_KET_LUAN', 'CHAT_LUONG_KE_HOACH', 'TON_TAI_DONG'] }],
  quyenCapRieng: [],
};
const ENGINEER = {
  id: 'u-kt', hoTen: 'Kỹ thuật giả lập', taiKhoanNgoai: false,
  vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['TON_TAI_MO', 'TON_TAI_SUA'] }],
  quyenCapRieng: [],
};

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'n1', so: 'NCR-0001', tonTaiId: 't1', soTonTai: 'TT-0003', duAnId: 'p1', tieuDe: 'Rỗ mặt bê tông (giả lập)', viTri: 'Trụ T3',
    mucDo: 'NGHIEM_TRONG', trangThai: 'MO', hanSua: '2026-12-20', quaHan: true, soNgayQuaHan: 2, nguonPhatHien: 'KIEM_TRA_NOI_BO',
    donViChiuTrachNhiem: 'Tổ bê tông giả lập', nguoiXuLyId: 'u1', huongXuLy: null, soLanTraLai: 0, soLanKiemTraLai: 0, ...over,
  };
}

function detail(over: Record<string, unknown> = {}) {
  return {
    ...row(), moTa: 'Rỗ tổ ong khoảng 0,4 m2 (giả lập)', khoiLuongAnhHuong: null, donViKhoiLuong: null, lyTrinh: null, nguoiXuLy: 'Cán bộ chất lượng giả lập', nguoiMo: 'Chỉ huy giả lập',
    phanTich: { nhomNguyenNhan: [], moTaNguyenNhan: null, huongXuLy: null, bienPhapKhacPhuc: null, bienPhapPhongNgua: null, ghiChuLoaiBo: null, nguoiGhi: null, ghiLuc: null, conThieu: ['nhóm nguyên nhân', 'mô tả nguyên nhân', 'hướng xử lý', 'biện pháp khắc phục'] },
    chapThuanNhuongBo: null, kiemTraLai: [], lienKet: { phieuKiemTraId: 'k1', thiNghiemId: null, bienBanNghiemThuId: null, nhatKyId: null, hopDongId: null },
    baoDaSuaDuoc: false, nguoiXemKhongTuDong: false, ghiChuPhapLy: 'Xử lý sản phẩm không phù hợp theo PL-77 (chưa đối chiếu văn bản gốc) — phần mềm chỉ ghi nhận và cảnh báo.', lichSu: [],
    ...over,
  };
}

const wide = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
const phone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
  wide();
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M31-7: hàm thuần', () => {
  const filter: NcrListFilter = { mucDo: '', donVi: '', quaHan: false };
  const rows = [row(), row({ id: 'n2', so: 'NCR-0002', mucDo: 'NHE', quaHan: false, donViChiuTrachNhiem: 'Thầu phụ A giả lập' })];

  it('lọc mức độ, đơn vị, quá hạn; nâng NCR; báo đã sửa; đường dẫn cảnh báo và liên kết', () => {
    expect(filterNcrs(rows, { ...filter, mucDo: 'NGHIEM_TRONG' }).map((item) => item.so)).toEqual(['NCR-0001']);
    expect(filterNcrs(rows, { ...filter, donVi: 'thầu phụ' }).map((item) => item.so)).toEqual(['NCR-0002']);
    expect(filterNcrs(rows, { ...filter, quaHan: true }).map((item) => item.so)).toEqual(['NCR-0001']);
    expect(canUpgrade({ loai: 'CHAT_LUONG', trangThai: 'MO', ncr: null }, false, true)).toBe(false);
    expect(canUpgrade({ loai: 'CHAT_LUONG', trangThai: 'MO', ncr: null }, true, true)).toBe(true);
    expect(canUpgrade({ loai: 'AN_TOAN', trangThai: 'MO', ncr: null }, true, true)).toBe(false);
    expect(canUpgrade({ loai: 'CHAT_LUONG', trangThai: 'MO', ncr: { id: 'n1', so: 'NCR-0001' } }, true, true)).toBe(false);
    expect(showReportFixed({ trangThai: 'MO', baoDaSuaDuoc: false })).toBe(false);
    expect(showReportFixed({ trangThai: 'MO', baoDaSuaDuoc: true })).toBe(true);
    expect(showReportFixed({ trangThai: 'DA_SUA', baoDaSuaDuoc: true })).toBe(false);
    expect(upgradeBody({ nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: 'u1', khoiLuongAnhHuong: '1,5', donViKhoiLuong: 'm2', lyTrinh: 'Km0+120', hopDongId: '' })).toEqual({
      nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: 'u1', khoiLuongAnhHuong: '1.5', donViKhoiLuong: 'm2', lyTrinh: 'Km0+120',
    });
    expect(() => upgradeBody({ nguonPhatHien: 'KHAC', nguoiXuLyId: 'u1', khoiLuongAnhHuong: '2', donViKhoiLuong: '', lyTrinh: '', hopDongId: '' })).toThrow(/đơn vị/);
    expect(() => analysisBody({ nhomNguyenNhan: [], moTaNguyenNhan: '', huongXuLy: 'LOAI_BO', bienPhapKhacPhuc: '', bienPhapPhongNgua: '', ghiChuLoaiBo: '' }, true)).toThrow(/sửa chữa hoặc làm lại/);
    expect(analysisBody({ nhomNguyenNhan: ['Tay nghề'], moTaNguyenNhan: ' Đầm chưa kỹ ', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: ' Trát vá ', bienPhapPhongNgua: '', ghiChuLoaiBo: '' }, true)).toMatchObject({
      nhomNguyenNhan: ['Tay nghề'], moTaNguyenNhan: 'Đầm chưa kỹ', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: 'Trát vá',
    });
    expect(() => verifyBody({ ketQua: 'KHONG_DAT', ghiChu: ' ' })).toThrow(/lý do/);
    expect(verifyBody({ ketQua: 'DAT', ghiChu: '' })).toEqual({ ketQua: 'DAT', ghiChu: null });
    expect(warningQuery('p1', '', [], '')).toBeNull();
    expect(warningQuery('p1', 'w1', ['k1'], 'Trụ T3')).toContain('hangMucId=w1');
    expect(warningQuery('p1', 'w1', ['k1'], 'Trụ T3')).toContain('dongBoqKeys=k1');
    expect(linkItems('p1', 't1', 'TT-0003', { phieuKiemTraId: 'k1', thiNghiemId: null, bienBanNghiemThuId: null, nhatKyId: null, hopDongId: null })).toEqual([
      { nhan: 'Phiếu kiểm tra nguồn', duongDan: 'du-an/p1/chat-luong/kiem-tra/k1' },
      { nhan: 'Tồn tại TT-0003', duongDan: 'du-an/p1/hien-truong/ton-tai/t1' },
    ]);
    expect(parseRoute('#/du-an/p1/chat-luong/ncr')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'ncr', itemId: null });
    expect(parseRoute('#/du-an/p1/chat-luong/ncr/n1')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'ncr', itemId: 'n1' });
    expect(LEGAL_NOTE).not.toMatch(/CHAN/);
  });
});

describe('M31-7: danh sách NCR', () => {
  const list = [row(), row({ id: 'n2', so: 'NCR-0002', mucDo: 'NHE', quaHan: false, soNgayQuaHan: 0, trangThai: 'DA_SUA', donViChiuTrachNhiem: 'Thầu phụ A giả lập', tieuDe: 'Sai cao độ (giả lập)' })];

  it('bảng lọc được; máy tính bật thẻ theo cột; điện thoại giữ bảng và không tràn thành thẻ', async () => {
    mockServer({ '/api/toi': ME, '/api/du-an/p1/chat-luong/ncr': list, '/api/tep': [] });
    const view = render(<QualityPage projectId="p1" tab="ncr" />);
    const table = await screen.findByRole('table', { name: 'Danh sách NCR' });
    expect(table.parentElement).toHaveClass('ui-bang-khung');
    expect(within(table).getByRole('link', { name: 'NCR-0001' })).toHaveAttribute('href', '#/du-an/p1/chat-luong/ncr/n1');
    fireEvent.change(screen.getByLabelText('Mức độ'), { target: { value: 'NGHIEM_TRONG' } });
    expect(screen.getByRole('link', { name: 'NCR-0001' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'NCR-0002' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Mức độ'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Đơn vị chịu trách nhiệm'), { target: { value: 'thầu phụ' } });
    expect(screen.getByRole('link', { name: 'NCR-0002' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'NCR-0001' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Đơn vị chịu trách nhiệm'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dạng thẻ theo cột' }));
    expect(screen.getByLabelText('NCR theo trạng thái')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Chưa sửa: 1 NCR' })).toHaveTextContent('NCR-0001');
    expect(screen.getByRole('region', { name: 'Đã sửa, chờ kiểm tra: 1 NCR' })).toHaveTextContent('NCR-0002');
    expect(screen.queryByRole('table', { name: 'Danh sách NCR' })).toBeNull();
    expect(screen.getByText(LEGAL_NOTE)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/CHAN/);
    view.unmount();

    phone();
    mockServer({ '/api/toi': ME, '/api/du-an/p1/chat-luong/ncr': list, '/api/tep': [] });
    render(<QualityPage projectId="p1" tab="ncr" />);
    expect(await screen.findByRole('table', { name: 'Danh sách NCR' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dạng thẻ theo cột' })).toBeNull();
    expect(screen.queryByLabelText('NCR theo trạng thái')).toBeNull();
  });
});

describe('M31-7: chi tiết NCR', () => {
  const routes = { '/api/toi': ME, '/api/tep': [], '/api/chat-luong/cau-hinh': { nhomNguyenNhan: ['Vật liệu', 'Tay nghề', 'Biện pháp thi công', 'Thiết bị', 'Hồ sơ thiết kế', 'Khác'] }, '/api/chat-luong/ncr/n1/giao-viec': { viecDaGiao: [] } };

  it('thiếu phân tích thì không có nút báo đã sửa; đủ thì gửi báo đã sửa của tồn tại', async () => {
    const server = mockServer({ ...routes, '/api/chat-luong/ncr/n1': detail(), 'POST /api/ton-tai/t1/da-sua': detail({ baoDaSuaDuoc: false, trangThai: 'DA_SUA' }) });
    const view = render(<QualityPage projectId="p1" tab="ncr" itemId="n1" />);
    expect(await screen.findByRole('heading', { name: /NCR-0001 — tồn tại TT-0003/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Phiếu kiểm tra nguồn' })).toHaveAttribute('href', '#/du-an/p1/chat-luong/kiem-tra/k1');
    expect(screen.getByText(/Còn thiếu: nhóm nguyên nhân/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Báo đã sửa' })).toBeNull();
    view.unmount();

    const ready = detail({
      baoDaSuaDuoc: true,
      phanTich: { nhomNguyenNhan: ['Tay nghề'], moTaNguyenNhan: 'Đầm chưa kỹ', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: 'Trát vá', bienPhapPhongNgua: null, ghiChuLoaiBo: null, nguoiGhi: 'Cán bộ chất lượng giả lập', ghiLuc: '2026-12-02T02:00:00.000Z', conThieu: [] },
    });
    const fixed = mockServer({ ...routes, '/api/chat-luong/ncr/n1': ready, 'POST /api/ton-tai/t1/da-sua': { ...ready, trangThai: 'DA_SUA', baoDaSuaDuoc: false } });
    render(<QualityPage projectId="p1" tab="ncr" itemId="n1" />);
    expect(await screen.findByRole('button', { name: 'Báo đã sửa' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ghi chú đã sửa'), { target: { value: 'Đã trát vá' } });
    fireEvent.click(screen.getByRole('button', { name: 'Báo đã sửa' }));
    await waitFor(() => expect(fixed.calls.some((call) => call.url === '/api/ton-tai/t1/da-sua')).toBe(true));
    expect(jsonOf(fixed.calls.find((call) => call.url === '/api/ton-tai/t1/da-sua')!.body)).toEqual({ ghiChu: 'Đã trát vá' });
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('ghi kiểm tra lại: không đạt thì bắt buộc lý do; người không tự đóng không thấy kết quả đạt', async () => {
    const server = mockServer({
      ...routes,
      '/api/chat-luong/ncr/n1': detail({ trangThai: 'DA_SUA', baoDaSuaDuoc: false, nguoiXemKhongTuDong: false, phanTich: { nhomNguyenNhan: ['Tay nghề'], moTaNguyenNhan: 'Đầm', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: 'Trát', bienPhapPhongNgua: null, ghiChuLoaiBo: null, nguoiGhi: null, ghiLuc: null, conThieu: [] } }),
      'POST /api/chat-luong/ncr/n1/kiem-tra-lai': detail({ trangThai: 'MO' }),
    });
    const view = render(<QualityPage projectId="p1" tab="ncr" itemId="n1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ghi kiểm tra lại' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ghi kiểm tra lại' });
    fireEvent.change(within(dialog).getByLabelText('Kết quả'), { target: { value: 'KHONG_DAT' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi kiểm tra lại' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('lý do');
    expect(server.calls.some((call) => call.url.includes('/kiem-tra-lai'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Ghi chú'), { target: { value: 'Còn rỗ mép' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi kiểm tra lại' }));
    await waitFor(() => expect(server.calls.some((call) => call.url === '/api/chat-luong/ncr/n1/kiem-tra-lai')).toBe(true));
    expect(jsonOf(server.calls.find((call) => call.url.endsWith('/kiem-tra-lai'))!.body)).toEqual({ ketQua: 'KHONG_DAT', ghiChu: 'Còn rỗ mép' });
    view.unmount();

    mockServer({ ...routes, '/api/chat-luong/ncr/n1': detail({ trangThai: 'DA_SUA', nguoiXemKhongTuDong: true }) });
    render(<QualityPage projectId="p1" tab="ncr" itemId="n1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ghi kiểm tra lại' }));
    const blocked = await screen.findByRole('dialog', { name: 'Ghi kiểm tra lại' });
    expect(within(blocked).queryByRole('option', { name: /Đạt/ })).toBeNull();
    expect(within(blocked).getByRole('option', { name: /Không đạt/ })).toBeInTheDocument();
  });
});

describe('M31-7: nâng thành NCR từ tồn tại', () => {
  const issue = {
    id: 't1', projectId: 'p1', so: 'TT-0001', loai: 'CHAT_LUONG', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ bề mặt (giả lập)', viTri: 'Trụ T2', hangMucId: null,
    nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: '2026-12-20T00:00:00.000Z', trangThai: 'MO', soLanTraLai: 0, nguoiMoId: 'u-cht', moLuc: '2026-12-01T00:00:00.000Z',
    quaHan: false, soNgayQuaHan: 0, moTa: null, nguoiMo: 'Chỉ huy giả lập', ghiChuSua: null, nguoiSua: null, suaLuc: null, lyDoTraLai: null, ghiChuDong: null, nguoiDong: null,
    dongLuc: null, lyDoHuy: null, soAnh: 0, soAnhSauSua: 0, nguoiMoKhongTuDong: false, lichSu: [], ncr: null,
  } satisfies Issue;

  it('người không có quyền lập không thấy nút; người có quyền gửi nâng và giữ số tồn tại', async () => {
    const hidden = mockServer({ '/api/toi': ENGINEER, '/api/du-an/p1/ton-tai': [], '/api/ton-tai/t1': issue, '/api/tep': [], '/api/du-an/p1/hang-muc': [] });
    const first = render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByText(/Tồn tại TT-0001/)).toBeInTheDocument();
    await waitFor(() => expect(hidden.calls.some((call) => call.url === '/api/toi')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Nâng thành NCR' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Báo đã sửa' })).toBeInTheDocument();
    first.unmount();

    const server = mockServer({
      '/api/toi': { ...ME, vaiTro: [{ vaiTro: 'CAN_BO_CHAT_LUONG', duAnId: 'p1', quyen: ['CHAT_LUONG_LAP', 'TON_TAI_XEM'] }] },
      '/api/du-an/p1/ton-tai': [], '/api/ton-tai/t1': issue, '/api/tep': [], '/api/du-an/p1/hang-muc': [],
      'POST /api/ton-tai/t1/nang-ncr': { id: 'n1', so: 'NCR-0001' },
    });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nâng thành NCR' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nâng thành NCR' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Nâng thành NCR' }));
    await waitFor(() => expect(server.calls.some((call) => call.url === '/api/ton-tai/t1/nang-ncr')).toBe(true));
    expect(jsonOf(server.calls.find((call) => call.url.endsWith('/nang-ncr'))!.body)).toMatchObject({ nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: 'u1' });
  });

  it('tồn tại đã là NCR thì mở màn hình NCR, không còn nút đóng hay báo đã sửa ở trang tồn tại', async () => {
    mockServer({
      '/api/toi': ENGINEER, '/api/du-an/p1/ton-tai': [{ ...issue, ncr: { id: 'n1', so: 'NCR-0001' } }], '/api/ton-tai/t1': { ...issue, ncr: { id: 'n1', so: 'NCR-0001' } },
      '/api/tep': [], '/api/du-an/p1/hang-muc': [],
    });
    render(<IssuesTab projectId="p1" itemId="t1" />);
    expect(await screen.findByRole('link', { name: 'màn hình NCR' })).toHaveAttribute('href', '#/du-an/p1/chat-luong/ncr/n1');
    expect(screen.queryByRole('button', { name: 'Báo đã sửa' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Đóng tồn tại/ })).toBeNull();
  });
});

describe('M31-7: cảnh báo khi lập biên bản', () => {
  it('khối vàng liệt kê từng mục có đường dẫn, không phải cảnh báo chặn, nút lưu vẫn bấm được', async () => {
    const warnings = {
      canhBao: [
        { ma: 'PL-77', muc: 'CANH_BAO', loai: 'NCR_CHUA_DONG', noiDung: 'NCR-0001 (tồn tại TT-0003) chưa đóng: Rỗ mặt', nghiemTrong: true, duongDan: 'du-an/p1/chat-luong/ncr/n1' },
        { ma: 'PL-77', muc: 'CANH_BAO', loai: 'MUC_KIEM_TRA_THIEU', noiDung: 'Mục kế hoạch "Cốt thép" còn thiếu 2 lần.', nghiemTrong: false, duongDan: 'du-an/p1/chat-luong/ho-so/w1' },
      ],
      chiCanhBao: true,
    };
    const { calls } = mockServer({
      '/api/du-an/p1/nghiem-thu/yeu-cau': [{ id: 'q1', contractId: 'c1', type: 'CONG_VIEC', wbsNodeId: 'w1', location: 'Thân trụ', trangThai: 'CHO_NGHIEM_THU' }],
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T2', name: 'Trụ T2', children: [] }],
      '/api/hop-dong/c1/boq': { dong: [] },
      '/api/du-an/p1/nghiem-thu/bien-ban': [],
      '/api/du-an/p1/chat-luong/canh-bao-nghiem-thu': warnings,
    });
    render(<AcceptanceCreatePage projectId="p1" requestId="q1" />);
    const form = await screen.findByRole('form', { name: 'Biên bản nghiệm thu' });
    const note = await within(form).findByRole('note');
    expect(note).toHaveTextContent('Hạng mục còn thiếu mục kiểm tra / còn NCR chưa đóng / điểm dừng chưa chấp thuận');
    expect(within(note).getByRole('link', { name: /NCR-0001/ })).toHaveAttribute('href', '#/du-an/p1/chat-luong/ncr/n1');
    expect(within(note).getByRole('link', { name: /NCR-0001/ })).toHaveClass('ui-chu-loi');
    expect(within(note).getByRole('link', { name: /Cốt thép/ })).toHaveAttribute('href', '#/du-an/p1/chat-luong/ho-so/w1');
    expect(within(form).queryByRole('alert')).toBeNull();
    expect(within(form).getByRole('button', { name: 'Lưu nháp' })).toBeEnabled();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(note.textContent).not.toMatch(/CHAN/);
  });
});

describe('M31-7: cổng thầu phụ', () => {
  const sub = { id: 'u-tp', hoTen: 'Thầu phụ giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: [] }], quyenCapRieng: [] };

  it('tồn tại thường giữ nút Báo đã sửa TT-; NCR gửi phân tích rồi báo đã sửa', async () => {
    const issues = [
      { id: 't1', so: 'TT-0001', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ thường (giả lập)', viTri: 'Trụ T2', hanSua: '2026-12-05T00:00:00.000Z', trangThai: 'MO' },
      { id: 't9', so: 'TT-0009', mucDo: 'NGHIEM_TRONG', tieuDe: 'NCR của thầu phụ (giả lập)', viTri: 'Bệ T3', hanSua: '2026-12-08T00:00:00.000Z', trangThai: 'MO', ncr: { id: 'n9', so: 'NCR-0009' } },
    ];
    const { calls } = mockServer({
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu giả lập' }],
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/ton-tai': issues,
      '/api/du-an/p1/ho-so/thu-muc': () => ({ status: 403, body: { message: 'Chưa mở hồ sơ.' } }),
      '/api/tep': [],
      '/api/chat-luong/cau-hinh': () => ({ status: 403, body: { message: 'Không xem cấu hình.' } }),
      'PUT /api/thau-phu/ncr/n9/phan-tich': { id: 'n9' },
      'POST /api/thau-phu/ton-tai/t9/bao-da-sua': { ...issues[1], trangThai: 'DA_SUA' },
    });
    render(<ExternalProjectPage projectId="p1" me={sub} />);
    const table = await screen.findByRole('table', { name: 'Tồn tại giao cho đơn vị tôi' });
    expect(within(table).getByRole('button', { name: 'Báo đã sửa TT-0001' })).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: 'Báo đã sửa NCR NCR-0009' }));
    const dialog = await screen.findByRole('dialog', { name: 'Báo đã sửa NCR NCR-0009' });
    expect(within(dialog).queryByRole('option', { name: 'Chấp nhận nhượng bộ' })).toBeNull();
    expect(within(dialog).queryByRole('option', { name: 'Loại bỏ' })).toBeNull();
    fireEvent.click(within(dialog).getByLabelText('Tay nghề'));
    fireEvent.change(within(dialog).getByLabelText('Mô tả nguyên nhân'), { target: { value: 'Đầm thiếu' } });
    fireEvent.change(within(dialog).getByLabelText('Biện pháp khắc phục'), { target: { value: 'Đầm lại và trát' } });
    fireEvent.change(within(dialog).getByLabelText('Ghi chú (không bắt buộc)'), { target: { value: 'Đã sửa tại bệ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gửi báo đã sửa NCR' }));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/thau-phu/ton-tai/t9/bao-da-sua')).toBe(true));
    const putAt = calls.findIndex((call) => call.url === '/api/thau-phu/ncr/n9/phan-tich');
    const postAt = calls.findIndex((call) => call.url === '/api/thau-phu/ton-tai/t9/bao-da-sua');
    expect(putAt).toBeGreaterThanOrEqual(0);
    expect(postAt).toBeGreaterThan(putAt);
    expect(jsonOf(calls[putAt]!.body)).toMatchObject({ nhomNguyenNhan: ['Tay nghề'], huongXuLy: 'SUA_CHUA', moTaNguyenNhan: 'Đầm thiếu', bienPhapKhacPhuc: 'Đầm lại và trát' });
    expect(jsonOf(calls[postAt]!.body)).toEqual({ ghiChu: 'Đã sửa tại bệ' });
    expect(calls.some((call) => call.url === '/api/ton-tai/t1/da-sua' || call.url === '/api/ton-tai/t9/da-sua')).toBe(false);
  });
});

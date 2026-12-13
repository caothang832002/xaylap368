// VC-1f (docs/74; PL-85 CHUA-DOI-CHIEU): màn hình vòng đời thông tin cho hồ sơ thiết kế trong kho hồ sơ M28 — nhãn bốn trạng thái,
// dấu "Được dùng thi công" theo trường `vongDoi` máy chủ trả, Chia sẻ để xem xét (ghi chú), Rút về / Trả lại Đang soạn (lý do),
// khóa sửa và thêm phiên bản khi đang chia sẻ; Quản trị → Bản vẽ: ô chọn loại hồ sơ thiết kế (loaiHoSoThietKe) từ danh mục kho.
// Giao diện không tự suy trạng thái: mọi cờ do máy chủ giả lập trả. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { storeLifecycleActions, type StoreConfig, type StoreDocument, type StoreLifecycle } from '../../app/web/src/docstore/model';
import { DocStoreDetail } from '../../app/web/src/pages/DocStoreDetail';
import { designTypeOptions, DrawingCdeAdminTab } from '../../app/web/src/pages/DrawingCdeAdmin';
import { mockServer } from './helpers';

const who = (id: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'X', duAnId: null, quyen: ['KHO_HO_SO_XEM', ...quyen] }], quyenCapRieng: [] });
const AUTHOR = who('u-tk', ['KHO_HO_SO_SUA']);
const ISSUER = who('u-bh', ['KHO_HO_SO_SUA', 'KHO_HO_SO_BAN_HANH']);

const CONFIG: StoreConfig = {
  loaiHoSo: [
    { ma: 'BAN_VE', ten: 'Bản vẽ', doMatMacDinh: 'BINH_THUONG', canOcr: false, truongBatBuoc: [], khoaKhiBanHanh: true },
    { ma: 'QUYET_DINH', ten: 'Quyết định', doMatMacDinh: 'BINH_THUONG', canOcr: false, truongBatBuoc: [], khoaKhiBanHanh: true },
  ],
  phapLy: { nhacBiMatNhaNuoc: '', nhacKySo: '' },
};
const PDF = { id: 't1', tenTep: 'ban-ve-gia-lap.pdf', sha256: 'abc', kichThuoc: 2048, loaiTep: 'application/zip' };
const life = (trangThai: StoreLifecycle['trangThai'], extra: Partial<StoreLifecycle> = {}): StoreLifecycle => ({
  trangThai, nhan: { DANG_SOAN: 'Đang soạn', CHIA_SE: 'Chia sẻ', PHAT_HANH: 'Phát hành', LUU_TRU: 'Lưu trữ' }[trangThai], duocDungThiCong: false, chiaSeLuc: null, ghiChuChiaSe: null, nguoiChiaSeId: null, ...extra,
});
const doc = (extra: Partial<StoreDocument> = {}): StoreDocument => ({
  id: 'd1', ten: 'Bản vẽ kết cấu giả lập', phamVi: 'CONG_TY', donViId: null, thuMucId: 'f1', loai: 'BAN_VE', doMat: 'BINH_THUONG', moTa: null, trichYeu: null, nguoiKy: null, soVanBan: null, ngayVanBan: null,
  noiBanHanh: null, chieu: null, nhan: [], trangThai: 'HIEN_HANH', banHanhLuc: null, nhomThoiHan: null, hanLuu: null, giuHoSo: false, trangThaiHuy: 'KHONG', trangThaiChu: 'XONG',
  coBanGiay: false, noiGiuBanGiay: null, thayTheBoi: null, duocTai: true, nguoiTaoId: 'u-tk',
  phienBan: [{ id: 'v1', so: 1, ghiChu: null, tep: PDF, nguoi: 'Người dùng giả lập', luc: '2026-12-01T02:00:00.000Z' }],
  vongDoi: life('DANG_SOAN'), ...extra,
});
const SHARED = life('CHIA_SE', { chiaSeLuc: '2026-12-10T02:00:00.000Z', ghiChuChiaSe: 'Nhờ tư vấn xem (giả lập)', nguoiChiaSeId: 'u-tk' });

// Máy chủ giả trả đủ mọi đường dẫn trang chi tiết gọi, như máy chủ thật: thiếu một đường (trước đây là tệp xem trước của
// phiên bản và danh sách phiếu chuyển giao VC-3b) thì máy chủ giả trả 404, trang hiện thêm thông báo lỗi "Không tìm thấy
// dữ liệu." lúc sớm lúc muộn tùy tốc độ máy, làm bài lúc đạt lúc trượt.
function server(document: StoreDocument, me: unknown, extra: Record<string, unknown> = {}) {
  return mockServer({
    '/api/toi': me,
    '/api/kho-ho-so/tai-lieu/d1': document,
    '/api/kho-ho-so/tai-lieu/d1/lich-su': [],
    '/api/kho-ho-so/tai-lieu/d1/phien-ban/v1/tep': { tep: 'ban-ve-gia-lap' },
    '/api/kho-ho-so/chia-se': [],
    '/api/kho-ho-so/chi-dinh': [],
    '/api/kho-ho-so/phieu-chuyen-giao': [],
    ...extra,
  });
}

/** Chờ bản xem trước của phiên bản tải xong (hết khung chờ), để mọi lời gọi khi mở trang đã trả về trước khi kiểm thông báo. */
async function waitPreviewSettled(s: ReturnType<typeof mockServer>) {
  await waitFor(() => expect(s.calls.some((c) => c.url.includes('/phien-ban/v1/tep?xem=1'))).toBe(true));
  await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
}
const posts = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method === 'POST');
const show = () => render(<DocStoreDetail documentId="d1" backPath="kho-ho-so/cong-ty/thu-muc/f1" config={CONFIG} />);

beforeEach(() => {
  setToken('gia-lap');
  // jsdom không có URL.createObjectURL: giả lập để bản xem trước tệp dựng được như trên trình duyệt.
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

describe('VC-1f: hàm thuần', () => {
  it('thao tác hiện theo trạng thái máy chủ và quyền: chia sẻ cần tệp; người tạo/người chia sẻ rút về; người khác có quyền ban hành trả lại', () => {
    const me = (id: string, canEdit: boolean, canIssue: boolean) => ({ id, canEdit, canIssue });
    expect(storeLifecycleActions(doc(), me('u-tk', true, false))).toEqual({ chiaSe: true, rutVe: false, traLai: false });
    expect(storeLifecycleActions(doc({ phienBan: [] }), me('u-tk', true, false)).chiaSe).toBe(false);
    expect(storeLifecycleActions(doc(), me('u-tk', false, false)).chiaSe).toBe(false);
    expect(storeLifecycleActions(doc({ vongDoi: SHARED }), me('u-tk', true, true))).toEqual({ chiaSe: false, rutVe: true, traLai: false });
    expect(storeLifecycleActions(doc({ vongDoi: SHARED, nguoiTaoId: 'u-khac' }), me('u-tk', true, false)).rutVe).toBe(true);
    expect(storeLifecycleActions(doc({ vongDoi: SHARED }), me('u-bh', true, true))).toEqual({ chiaSe: false, rutVe: false, traLai: true });
    expect(storeLifecycleActions(doc({ vongDoi: SHARED }), me('u-xem', false, false))).toEqual({ chiaSe: false, rutVe: false, traLai: false });
    // Không phải hồ sơ thiết kế, đã ban hành, đã thay thế: không có thao tác vòng đời.
    expect(storeLifecycleActions(doc({ vongDoi: null }), me('u-tk', true, true))).toEqual({ chiaSe: false, rutVe: false, traLai: false });
    expect(storeLifecycleActions(doc({ banHanhLuc: '2026-12-05T00:00:00.000Z', vongDoi: life('PHAT_HANH', { duocDungThiCong: true }) }), me('u-tk', true, true)).chiaSe).toBe(false);
    expect(storeLifecycleActions(doc({ trangThai: 'THAY_THE', vongDoi: life('LUU_TRU') }), me('u-tk', true, true)).chiaSe).toBe(false);
  });

  it('lựa chọn loại hồ sơ: theo danh mục kho, giữ mã đang chọn đã bị bỏ khỏi danh mục', () => {
    expect(designTypeOptions(CONFIG.loaiHoSo, ['BAN_VE'])).toEqual([{ ma: 'BAN_VE', ten: 'Bản vẽ' }, { ma: 'QUYET_DINH', ten: 'Quyết định' }]);
    expect(designTypeOptions(null, ['TM_TK'])).toEqual([{ ma: 'TM_TK', ten: 'TM_TK (không còn trong danh mục loại hồ sơ)' }]);
  });
});

describe('VC-1f: chi tiết tài liệu kho', () => {
  it('Đang soạn: nhãn vòng đời, chia sẻ kèm ghi chú gửi đúng API', async () => {
    const s = server(doc(), AUTHOR, { 'POST /api/kho-ho-so/tai-lieu/d1/chia-se': () => ({ status: 201, body: doc({ vongDoi: SHARED }) }) });
    show();
    expect(await screen.findByText('Vòng đời: Đang soạn')).toBeInTheDocument();
    expect(screen.queryByText('Được dùng thi công')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sửa thông tin' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ghi chú khi chia sẻ để xem xét'), { target: { value: 'Nhờ tư vấn xem (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ để xem xét' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0].url).toBe('/api/kho-ho-so/tai-lieu/d1/chia-se');
    expect(JSON.parse(String(posts(s)[0].body))).toEqual({ ghiChu: 'Nhờ tư vấn xem (giả lập)' });
  });

  it('đang Chia sẻ: báo khóa sửa, ẩn Sửa thông tin và Phiên bản mới; người chia sẻ rút về phải ghi lý do', async () => {
    const s = server(doc({ vongDoi: SHARED }), AUTHOR, { 'POST /api/kho-ho-so/tai-lieu/d1/tra-ve-dang-soan': () => ({ status: 201, body: doc() }) });
    show();
    expect(await screen.findByText('Vòng đời: Chia sẻ')).toBeInTheDocument();
    expect(screen.getByText('Đang chia sẻ để xem xét')).toBeInTheDocument();
    expect(screen.getByText(/Nhờ tư vấn xem \(giả lập\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sửa thông tin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Phiên bản mới' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chia sẻ để xem xét' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trả lại Đang soạn' })).toBeNull();
    await waitPreviewSettled(s);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Rút về Đang soạn' }));
    // Đúng một thông báo: yêu cầu ghi lý do. Không có thông báo lỗi tải dữ liệu nào khác trên trang.
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần ghi lý do rút về Đang soạn.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText('Không tìm thấy dữ liệu.')).toBeNull();
    expect(posts(s)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Lý do rút về Đang soạn'), { target: { value: 'Sửa lại kích thước (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rút về Đang soạn' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0].url).toBe('/api/kho-ho-so/tai-lieu/d1/tra-ve-dang-soan');
    expect(JSON.parse(String(posts(s)[0].body))).toEqual({ lyDo: 'Sửa lại kích thước (giả lập)' });
  });

  it('người có quyền ban hành (không phải người chia sẻ): trả lại Đang soạn có lý do', async () => {
    const s = server(doc({ vongDoi: SHARED }), ISSUER, { 'POST /api/kho-ho-so/tai-lieu/d1/tra-ve-dang-soan': () => ({ status: 201, body: doc() }) });
    show();
    expect(await screen.findByText('Vòng đời: Chia sẻ')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Rút về Đang soạn' })).toBeNull());
    fireEvent.change(await screen.findByLabelText('Lý do trả lại'), { target: { value: 'Thiếu mặt cắt (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại Đang soạn' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0].url).toBe('/api/kho-ho-so/tai-lieu/d1/tra-ve-dang-soan');
    expect(JSON.parse(String(posts(s)[0].body))).toEqual({ lyDo: 'Thiếu mặt cắt (giả lập)' });
  });

  it('Phát hành: dấu "Được dùng thi công"; tài liệu không phải hồ sơ thiết kế không có nhãn vòng đời', async () => {
    server(doc({ banHanhLuc: '2026-12-05T00:00:00.000Z', vongDoi: life('PHAT_HANH', { duocDungThiCong: true }) }), AUTHOR);
    const view = show();
    expect(await screen.findByText('Vòng đời: Phát hành')).toBeInTheDocument();
    expect(screen.getByText('Được dùng thi công')).toBeInTheDocument();
    view.unmount();
    server(doc({ loai: 'QUYET_DINH', vongDoi: null }), AUTHOR);
    show();
    expect(await screen.findByText('Bản vẽ kết cấu giả lập')).toBeInTheDocument();
    expect(screen.queryByText(/Vòng đời:/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chia sẻ để xem xét' })).toBeNull();
  });
});

describe('VC-1f: Quản trị → Bản vẽ, loại hồ sơ thiết kế', () => {
  it('đọc mã đang chọn, chọn thêm từ danh mục kho, lưu gửi cả hai trường', async () => {
    let value: Record<string, unknown> = { batBuocChiaSeTruocPhatHanh: false, loaiHoSoThietKe: ['BAN_VE'] };
    const s = mockServer({
      '/api/cau-hinh/vong-doi-thong-tin': () => ({ body: value }),
      '/api/cau-hinh/kho-ho-so': CONFIG,
      'PUT /api/cau-hinh/vong-doi-thong-tin': (init?: RequestInit) => { value = JSON.parse(String(init?.body)); return { body: value }; },
    });
    render(<DrawingCdeAdminTab />);
    const banVe = await screen.findByRole('checkbox', { name: 'Bản vẽ' });
    expect(banVe).toBeChecked();
    const quyetDinh = await screen.findByRole('checkbox', { name: 'Quyết định' });
    expect(quyetDinh).not.toBeChecked();
    fireEvent.click(quyetDinh);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình vòng đời' }));
    expect(await screen.findByText('Đã lưu cấu hình vòng đời thông tin.')).toBeInTheDocument();
    const put = s.calls.find((c) => c.method === 'PUT')!;
    expect(JSON.parse(String(put.body))).toEqual({ batBuocChiaSeTruocPhatHanh: false, loaiHoSoThietKe: ['BAN_VE', 'QUYET_DINH'] });
  });
});

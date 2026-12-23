// VC-3b (docs/74; API VC-3): màn hình phiếu chuyển giao tài liệu — hàm thuần, đường dẫn, menu; phía nội bộ (danh sách lọc, lập phiếu
// chọn tài liệu + tài khoản ngoài + mục đích + hạn, chi tiết danh mục có phiên bản, mã băm, số lần mở, hủy có lý do; thẻ trong chi tiết
// tài liệu lọc taiLieuId) và phía tài khoản ngoài (phiếu đến, mở tệp qua chia sẻ, Xác nhận đã nhận). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  addPicked, incomingFilePath, itemShareState, shortHash, transmittalBody, transmittalFormProblem, transmittalListQuery, transmittalStoreKey,
  type PickedDocument, type TransmittalDetail, type TransmittalHeader, noRecipientHint } from '../../app/web/src/docstore/transmittal-model';
import { externalPageAllowed } from '../../app/web/src/external/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { DocumentTransmittals, IncomingTransmittalPage, TransmittalPage } from '../../app/web/src/pages/TransmittalPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const HASH = 'a'.repeat(12) + 'b'.repeat(52);

const header: TransmittalHeader = {
  id: 't1', so: 'PCG-2026-0001', phamVi: 'DU_AN', duAnId: 'p1', mucDich: 'DE_DUYET', mucDichNhan: 'Để duyệt', nguoiNhanId: 'u9', nguoiNhan: 'Tư vấn giám sát giả lập',
  ghiChu: 'Gửi bộ bản vẽ trụ T3', choTai: true, hetHan: '2026-12-17T16:59:59.000Z', trangThai: 'DA_GUI', trangThaiNhan: 'Đã gửi, chờ xác nhận', nguoiLapId: 'u1',
  nguoiLap: 'Kỹ sư giả lập', luc: '2026-12-10T02:00:00.000Z', daNhanLuc: null, ghiChuNhan: null, huyLuc: null, lyDoHuy: null, soTaiLieu: 2,
};

const detail: TransmittalDetail = {
  ...header,
  nguoiHuyId: null,
  nguoiHuy: null,
  danhMuc: [
    { stt: 1, taiLieuId: 'd1', ten: 'Bản vẽ trụ T3', soVanBan: 'BV-T3-01', phienBanId: 'v1', phienBan: 2, tenTep: 'tru-t3.pdf', sha256: HASH, chiaSeId: 's1', conHieuLuc: true, soLanMo: 3, moLanCuoi: '2026-12-10T03:05:00.000Z', thuHoiLuc: null },
    { stt: 2, taiLieuId: 'd2', ten: 'Thuyết minh biện pháp', soVanBan: null, phienBanId: 'v2', phienBan: 1, tenTep: 'tm.pdf', sha256: null, chiaSeId: 's2', conHieuLuc: false, soLanMo: 0, moLanCuoi: null, thuHoiLuc: '2026-12-10T04:00:00.000Z' },
  ],
};

const doc = (id: string, kho = 'DU_AN:p1', doMat = 'BINH_THUONG'): PickedDocument => ({ id, ten: `Tài liệu ${id}`, soVanBan: null, doMat, kho });

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  window.location.hash = '';
});

describe('VC-3b: hàm thuần, đường dẫn, menu', () => {
  it('VC-3b: chọn tài liệu bỏ trùng, không nhận tài liệu mật, không lẫn kho; khóa kho theo dự án hoặc phạm vi', () => {
    expect(transmittalStoreKey({ phamVi: 'DU_AN', duAnId: 'p1' })).toBe('DU_AN:p1');
    expect(transmittalStoreKey({ phamVi: 'CONG_TY', duAnId: null })).toBe('CONG_TY');
    const one = addPicked([], doc('d1'));
    expect(Array.isArray(one) && one.map((d) => d.id)).toEqual(['d1']);
    expect(addPicked(one as PickedDocument[], doc('d1'))).toBe('Tài liệu này đã có trong phiếu.');
    expect(addPicked([], doc('d2', 'DU_AN:p1', 'MAT'))).toBe('Tài liệu mật không chuyển giao ra ngoài được.');
    expect(addPicked(one as PickedDocument[], doc('d3', 'DU_AN:p2'))).toMatch(/cùng một dự án/);
  });

  it('VC-3b: kiểm sơ bộ và thân yêu cầu lập phiếu — hạn là cuối ngày giờ Việt Nam, ghi chú trống thì bỏ', () => {
    const form = { nguoiNhanId: '', mucDich: 'DE_THI_CONG' as const, choTai: false, hetHanNgay: '2026-12-17', ghiChu: '  ' };
    expect(transmittalFormProblem([], form)).toBe('Phiếu phải có ít nhất một tài liệu.');
    expect(transmittalFormProblem([doc('d1')], form)).toBe('Cần chọn tài khoản ngoài nhận phiếu.');
    expect(transmittalFormProblem([doc('d1')], { ...form, nguoiNhanId: 'u9', hetHanNgay: '' })).toBe('Phải ghi hạn xem tài liệu.');
    expect(transmittalFormProblem([doc('d1')], { ...form, nguoiNhanId: 'u9' })).toBeNull();
    expect(transmittalBody([doc('d1'), doc('d2')], { ...form, nguoiNhanId: 'u9' })).toEqual({
      nguoiNhanId: 'u9', mucDich: 'DE_THI_CONG', taiLieuIds: ['d1', 'd2'], choTai: false, hetHan: '2026-12-17T23:59:59+07:00',
    });
    expect(transmittalBody([doc('d1')], { ...form, nguoiNhanId: 'u9', ghiChu: ' Gấp ' }).ghiChu).toBe('Gấp');
  });

  it('VC-3b: trạng thái chia sẻ có chữ, mã băm rút gọn, đường dẫn lọc và đường dẫn tệp qua chia sẻ', () => {
    expect(itemShareState({ conHieuLuc: true, thuHoiLuc: null })).toEqual({ text: 'Còn hiệu lực', tone: 'dat' });
    expect(itemShareState({ conHieuLuc: false, thuHoiLuc: '2026-12-10' }).text).toBe('Đã thu hồi');
    expect(itemShareState({ conHieuLuc: false, thuHoiLuc: null }).text).toBe('Hết hạn');
    expect(shortHash(HASH)).toBe('aaaaaaaaaaaa');
    expect(shortHash(null)).toBe('—');
    expect(transmittalListQuery({ duAnId: '', trangThai: '' })).toBe('/kho-ho-so/phieu-chuyen-giao');
    expect(transmittalListQuery({ duAnId: 'p1', trangThai: 'DA_GUI', taiLieuId: 'd1' })).toBe('/kho-ho-so/phieu-chuyen-giao?duAnId=p1&trangThai=DA_GUI&taiLieuId=d1');
    expect(incomingFilePath({ chiaSeId: 's1', phienBanId: 'v1' }, true)).toBe('/kho-ho-so/duoc-chia-se/s1/phien-ban/v1/tep?xem=1');
    expect(incomingFilePath({ chiaSeId: 's1', phienBanId: 'v1' }, false)).toBe('/kho-ho-so/duoc-chia-se/s1/phien-ban/v1/tep');
  });

  it('VC-3b: đường dẫn; menu kho hồ sơ gồm trang phiếu; mục Phiếu chuyển giao đến cho ba bên thi công, không cho nhà cung cấp, không cho người trong công ty', () => {
    expect(parseRoute('#/kho-ho-so/phieu-chuyen-giao')).toEqual({ page: 'phieu-chuyen-giao', id: null });
    expect(parseRoute('#/kho-ho-so/phieu-chuyen-giao/t1')).toEqual({ page: 'phieu-chuyen-giao', id: 't1' });
    expect(parseRoute('#/phieu-chuyen-giao-den')).toEqual({ page: 'phieu-chuyen-giao-den', id: null });
    expect(parseRoute('#/phieu-chuyen-giao-den/t1')).toEqual({ page: 'phieu-chuyen-giao-den', id: 't1' });
    expect(parseRoute('#/kho-ho-so/den-han')).toMatchObject({ page: 'kho-ho-so', pham: 'den-han' });

    const items = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items);
    const inside = items({ vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', 'KHO_HO_SO_CHIA_SE'] }] });
    expect(inside.find((i) => i.id === 'kho-ho-so-cong-ty')?.pages).toContain('phieu-chuyen-giao');
    expect(inside.map((i) => i.id)).not.toContain('phieu-chuyen-giao-den');
    for (const vaiTro of ['CHU_DAU_TU', 'TU_VAN_GIAM_SAT', 'THAU_PHU']) {
      const me = { taiKhoanNgoai: true, vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
      expect(items(me).map((i) => i.id)).toContain('phieu-chuyen-giao-den');
      expect(externalPageAllowed('phieu-chuyen-giao-den', me)).toBe(true);
      expect(externalPageAllowed('phieu-chuyen-giao', me)).toBe(false);
    }
    const supplier = { taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'NHA_CUNG_CAP', duAnId: null, quyen: [] }] };
    expect(items(supplier).map((i) => i.id)).not.toContain('phieu-chuyen-giao-den');
    expect(externalPageAllowed('phieu-chuyen-giao-den', supplier)).toBe(false);
  });
});

describe('VC-3b: phía nội bộ', () => {
  it('VC-3b: danh sách phiếu có số, mục đích, người nhận, trạng thái bằng chữ; lọc dự án, trạng thái gọi lại máy chủ', async () => {
    const server = mockServer({
      '/api/toi': { vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', 'KHO_HO_SO_CHIA_SE'] }] },
      '/api/kho-ho-so/pham-vi': { congTy: true, donVi: [], duAn: [{ id: 'p1', ma: 'DA01', ten: 'Cầu giả lập' }] },
      '/api/cau-hinh/kho-ho-so': { chung: { chiaSeToiDaNgay: 30 } },
      '/api/kho-ho-so/phieu-chuyen-giao': [header, { ...header, id: 't2', so: 'PCG-2026-0002', trangThai: 'HUY', trangThaiNhan: 'Đã hủy' }],
    });
    render(<TransmittalPage id={null} />);
    const table = await screen.findByRole('table', { name: 'Phiếu chuyển giao' });
    const [, first, second] = within(table).getAllByRole('row');
    expect(within(first!).getByRole('link', { name: 'PCG-2026-0001' })).toHaveAttribute('href', '#/kho-ho-so/phieu-chuyen-giao/t1');
    expect(first).toHaveTextContent('Để duyệt');
    expect(first).toHaveTextContent('Tư vấn giám sát giả lập');
    expect(first).toHaveTextContent('Đã gửi, chờ xác nhận');
    expect(second).toHaveTextContent('Đã hủy');
    expect(await screen.findByRole('button', { name: 'Lập phiếu chuyển giao' })).toBeInTheDocument();

    await screen.findByRole('option', { name: 'DA01 — Cầu giả lập' });
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'DA_NHAN' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/kho-ho-so/phieu-chuyen-giao?duAnId=p1&trangThai=DA_NHAN')).toBe(true));
  });

  it('VC-3b: lập phiếu — tìm tài liệu, thêm, tài liệu mật không thêm được, chọn tài khoản ngoài của đúng dự án, gửi đúng thân yêu cầu rồi mở phiếu', async () => {
    const server = mockServer({
      '/api/toi': { vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', 'KHO_HO_SO_CHIA_SE'] }] },
      '/api/kho-ho-so/pham-vi': { congTy: true, donVi: [], duAn: [] },
      '/api/cau-hinh/kho-ho-so': { chung: { chiaSeToiDaNgay: 30 } },
      '/api/kho-ho-so/phieu-chuyen-giao': [],
      '/api/kho-ho-so/tim': {
        nhatKyId: 'l1', nhaCungCap: null, boLoc: {}, boLocDaHieu: [], tong: 2, trang: 1, soDong: 20, thongBao: null,
        ketQua: [
          { taiLieuId: 'd1', ten: 'Bản vẽ trụ T3', phamVi: 'DU_AN', duAn: { id: 'p1', ma: 'DA01', ten: 'Cầu giả lập' }, thuMuc: { id: 'f1', ten: 'Bản vẽ' }, loai: null, doMat: 'BINH_THUONG', trangThai: 'HIEN_HANH', soVanBan: 'BV-T3-01', ngayVanBan: null, trichYeu: null, tep: null, trang: null, khop: 'TEN_TRICH_YEU', trichDoan: null },
          { taiLieuId: 'd9', ten: 'Hồ sơ mật', phamVi: 'DU_AN', duAn: { id: 'p1', ma: 'DA01', ten: 'Cầu giả lập' }, thuMuc: { id: 'f1', ten: 'Bản vẽ' }, loai: null, doMat: 'MAT', trangThai: 'HIEN_HANH', soVanBan: null, ngayVanBan: null, trichYeu: null, tep: null, trang: null, khop: 'TEN_TRICH_YEU', trichDoan: null },
        ],
      },
      '/api/kho-ho-so/nguoi-nhan-chia-se': [{ id: 'u9', hoTen: 'Tư vấn giám sát giả lập', vaiTro: ['TU_VAN_GIAM_SAT'] }],
      'POST /api/kho-ho-so/phieu-chuyen-giao': { ...detail, id: 't7' },
    });
    render(<TransmittalPage id={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu chuyển giao' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập phiếu chuyển giao' });
    fireEvent.change(within(dialog).getByLabelText(/Tìm tài liệu để thêm/), { target: { value: 'trụ T3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tìm' }));
    const results = await within(dialog).findByRole('table', { name: 'Kết quả tìm tài liệu' });
    expect(server.calls.some((c) => c.url === `/api/kho-ho-so/tim?q=${encodeURIComponent('trụ T3')}&soDong=20`)).toBe(true);
    expect(within(results).getByText('Mật, không gửi được')).toBeInTheDocument();
    fireEvent.click(within(results).getByRole('button', { name: 'Thêm vào phiếu' }));
    const picked = within(dialog).getByRole('table', { name: 'Tài liệu trong phiếu' });
    expect(picked).toHaveTextContent('Bản vẽ trụ T3');

    // Chưa chọn người nhận: báo lỗi, không gửi.
    fireEvent.click(within(dialog).getByRole('button', { name: /Lập phiếu và gửi/ }));
    expect(await within(dialog).findByText('Cần chọn tài khoản ngoài nhận phiếu.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

    await within(dialog).findByRole('option', { name: /Tư vấn giám sát giả lập/ });
    expect(server.calls.some((c) => c.url.startsWith('/api/kho-ho-so/nguoi-nhan-chia-se?taiLieuId=d1'))).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Tài khoản ngoài nhận phiếu/), { target: { value: 'u9' } });
    fireEvent.change(within(dialog).getByLabelText('Mục đích'), { target: { value: 'DE_THI_CONG' } });
    expect(within(dialog).getByText(/hồ sơ thiết kế phải đã Phát hành/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Hạn xem tài liệu/), { target: { value: '2026-12-20' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Cho tải tệp/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Lập phiếu và gửi/ }));
    await waitFor(() => expect(window.location.hash).toBe('#/kho-ho-so/phieu-chuyen-giao/t7'));
    const post = server.calls.find((c) => c.method === 'POST');
    expect(JSON.parse(String(post!.body))).toEqual({ nguoiNhanId: 'u9', mucDich: 'DE_THI_CONG', taiLieuIds: ['d1'], choTai: true, hetHan: '2026-12-20T23:59:59+07:00' });
  });

  it('GY-0032: tài liệu của dự án chưa có tài khoản ngoài thì nói rõ tài liệu thuộc dự án nào, không chỉ báo "Không có ai phù hợp."', () => {
    const doc = { id: 'd1', ten: 'Biên bản', soVanBan: null, doMat: 'NOI_BO', kho: 'DU_AN:p3', tenKho: 'GLC-NA-03' };
    expect(noRecipientHint(doc)).toMatch(/^Tài liệu đã chọn thuộc dự án GLC-NA-03: chỉ gửi được cho tài khoản ngoài của dự án đó\./);
    expect(noRecipientHint({ ...doc, kho: 'CONG_TY', tenKho: undefined })).toBe('Chưa có tài khoản ngoài nào nhận được tài liệu này.');
  });

  it('VC-3b: chi tiết phiếu — danh mục có phiên bản, mã băm, số lần mở, chia sẻ bằng chữ; hủy bắt buộc lý do rồi gửi lý do', async () => {
    const server = mockServer({
      '/api/toi': { vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', 'KHO_HO_SO_CHIA_SE'] }] },
      '/api/kho-ho-so/pham-vi': { congTy: true, donVi: [], duAn: [] },
      '/api/cau-hinh/kho-ho-so': { chung: {} },
      '/api/kho-ho-so/phieu-chuyen-giao/t1': detail,
      'POST /api/kho-ho-so/phieu-chuyen-giao/t1/huy': { ...detail, trangThai: 'HUY' },
    });
    render(<TransmittalPage id="t1" />);
    const items = await screen.findByRole('table', { name: 'Danh mục tài liệu chuyển giao' });
    const [, first, second] = within(items).getAllByRole('row');
    expect(within(first!).getByRole('link', { name: 'Bản vẽ trụ T3' })).toHaveAttribute('href', '#/tim-ho-so/mo/d1');
    expect(first).toHaveTextContent('tru-t3.pdf');
    expect(within(first!).getByTitle(HASH)).toHaveTextContent('aaaaaaaaaaaa');
    expect(first).toHaveTextContent('10/12/2026 10:05');
    expect(first).toHaveTextContent('Còn hiệu lực');
    expect(second).toHaveTextContent('Đã thu hồi');
    expect(screen.getByText('Kỹ sư giả lập')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lập phiếu chuyển giao' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Hủy phiếu và thu hồi chia sẻ' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(screen.getByLabelText('Lý do hủy phiếu'), { target: { value: 'Gửi nhầm bên nhận' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy phiếu và thu hồi chia sẻ' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/kho-ho-so/phieu-chuyen-giao/t1/huy')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'POST')!.body))).toEqual({ lyDo: 'Gửi nhầm bên nhận' });
  });

  it('VC-3b: phiếu bên nhận đã xác nhận thì không có nút hủy, hiện lúc xác nhận', async () => {
    mockServer({
      '/api/toi': { vaiTro: [] },
      '/api/kho-ho-so/pham-vi': { congTy: true, donVi: [], duAn: [] },
      '/api/cau-hinh/kho-ho-so': { chung: {} },
      '/api/kho-ho-so/phieu-chuyen-giao/t1': { ...detail, trangThai: 'DA_NHAN', daNhanLuc: '2026-12-10T05:00:00.000Z', ghiChuNhan: 'Đã nhận đủ' },
    });
    render(<TransmittalPage id="t1" />);
    expect(await screen.findByText('10/12/2026 12:00 — Đã nhận đủ')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy phiếu và thu hồi chia sẻ' })).toBeNull();
    expect(screen.getByText(/không hủy phiếu được/)).toBeInTheDocument();
  });

  it('VC-3b: thẻ trong chi tiết tài liệu lọc theo taiLieuId; nút lập phiếu mở hộp có sẵn tài liệu', async () => {
    const server = mockServer({
      '/api/kho-ho-so/phieu-chuyen-giao': [header],
      '/api/kho-ho-so/nguoi-nhan-chia-se': [],
    });
    render(<DocumentTransmittals document={doc('d1')} canCreate maxDays={10} />);
    const table = await screen.findByRole('table', { name: 'Phiếu đã giao tài liệu này' });
    expect(table).toHaveTextContent('PCG-2026-0001');
    expect(server.calls.some((c) => c.url === '/api/kho-ho-so/phieu-chuyen-giao?taiLieuId=d1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu chuyển giao' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập phiếu chuyển giao' });
    expect(within(dialog).getByRole('table', { name: 'Tài liệu trong phiếu' })).toHaveTextContent('Tài liệu d1');
    expect(within(dialog).getByText(/Tối đa 10 ngày/)).toBeInTheDocument();
  });

  it('VC-3b: không có quyền lập thì không có nút; chưa có phiếu thì báo trống', async () => {
    mockServer({ '/api/kho-ho-so/phieu-chuyen-giao': [] });
    render(<DocumentTransmittals document={doc('d1')} canCreate={false} maxDays={null} />);
    expect(await screen.findByText('Tài liệu này chưa được giao qua phiếu chuyển giao nào.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lập phiếu chuyển giao' })).toBeNull();
  });
});

describe('VC-3b: tài khoản ngoài', () => {
  it('VC-3b: danh sách phiếu đến dẫn tới trang phiếu đến', async () => {
    mockServer({ '/api/kho-ho-so/phieu-chuyen-giao-den': [header] });
    render(<IncomingTransmittalPage id={null} />);
    const table = await screen.findByRole('table', { name: 'Phiếu chuyển giao đến' });
    expect(within(table).getByRole('link', { name: 'PCG-2026-0001' })).toHaveAttribute('href', '#/phieu-chuyen-giao-den/t1');
  });

  it('VC-3b: mở phiếu — tài liệu còn hạn có nút Xem (và Tải khi cho tải), hết hạn có chữ báo; Xác nhận đã nhận gửi ghi chú', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const incoming: TransmittalDetail = { ...detail, danhMuc: detail.danhMuc.map(({ soLanMo: _a, moLanCuoi: _b, thuHoiLuc: _c, ...rest }) => rest) };
    const server = mockServer({
      '/api/kho-ho-so/phieu-chuyen-giao-den/t1': incoming,
      'POST /api/kho-ho-so/phieu-chuyen-giao-den/t1/xac-nhan': { ...incoming, trangThai: 'DA_NHAN', daNhanLuc: '2026-12-10T05:00:00.000Z' },
    });
    render(<IncomingTransmittalPage id="t1" />);
    const items = await screen.findByRole('table', { name: 'Danh mục tài liệu nhận' });
    const [, first, second] = within(items).getAllByRole('row');
    expect(within(first!).getByRole('button', { name: 'Xem' })).toBeInTheDocument();
    expect(within(first!).getByRole('button', { name: 'Tải' })).toBeInTheDocument();
    expect(second).toHaveTextContent('Hết hạn hoặc đã thu hồi');
    expect(screen.queryByText('Số lần mở')).toBeNull();

    fireEvent.change(screen.getByLabelText(/Ghi chú khi xác nhận/), { target: { value: 'Đã nhận đủ 2 tài liệu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đã nhận' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    const post = server.calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/kho-ho-so/phieu-chuyen-giao-den/t1/xac-nhan');
    expect(JSON.parse(String(post.body))).toEqual({ ghiChu: 'Đã nhận đủ 2 tài liệu' });
  });

  it('VC-3b: phiếu chỉ cho xem thì không có nút Tải; bấm Xem tải tệp qua đường chia sẻ với ?xem=1', async () => {
    const opened = vi.fn();
    vi.stubGlobal('open', opened);
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    const server = mockServer({
      '/api/kho-ho-so/phieu-chuyen-giao-den/t1': { ...detail, choTai: false },
      '/api/kho-ho-so/duoc-chia-se/s1/phien-ban/v1/tep': { ok: true },
    });
    render(<IncomingTransmittalPage id="t1" />);
    const items = await screen.findByRole('table', { name: 'Danh mục tài liệu nhận' });
    const first = within(items).getAllByRole('row')[1]!;
    expect(within(first).queryByRole('button', { name: 'Tải' })).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: 'Xem' }));
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/kho-ho-so/duoc-chia-se/s1/phien-ban/v1/tep?xem=1')).toBe(true));
    await waitFor(() => expect(opened).toHaveBeenCalledWith('blob:tep', '_blank', 'noopener'));
  });
});

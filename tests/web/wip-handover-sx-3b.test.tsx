// SX-3b (docs/73 mục SX-3): màn hình biên bản bàn giao dở dang — danh sách, lập (chọn dòng BOQ của hợp đồng giao thầu bên giao,
// khối lượng giao không gửi tay), xem chi tiết có cảnh báo vượt do máy chủ trả, nút theo `thaoTac`, xác nhận một bên, cấu hình mẫu.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_MENU_PERMISSIONS, ADMIN_TABS, visibleAdminTabs } from '../../app/web/src/admin/model';
import { setToken } from '../../app/web/src/api';
import { WipHandoverAdminTab, WipHandoverPanel } from '../../app/web/src/pages/WipHandoverPage';
import { parseRoute } from '../../app/web/src/router';
import { draftPayload, draftProblems, emptyDraft, normalizeQuantity, partyOptions } from '../../app/web/src/subcontracts/wip-handover-model';
import { mockServer } from './helpers';

const me = (quyen: string[], duAnId: string | null = 'p1') => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });

const detail = {
  id: 'b1',
  so: 'BGDD-0001',
  tieuDe: 'Biên bản bàn giao khối lượng dở dang',
  cauCuoi: 'Hai bên đã cùng kiểm tra hiện trường.',
  trangThaiMau: 'CHUA-DOI-CHIEU',
  duAnId: 'p1',
  ngayBanGiao: '2026-12-09',
  trangThai: 'CHO_XAC_NHAN',
  benGiao: { loai: 'HOP_DONG_GIAO_THAU', id: 'c1', ten: 'HĐGT-01 — Thầu phụ giả lập A' },
  benNhan: { loai: 'TO_DOI', id: 't1', ten: 'TD01 — Tổ đội giả lập' },
  viTri: 'Trụ T3',
  lyDo: 'Đổi thầu phụ',
  ghiChu: null,
  dong: [
    { id: 'l1', dongBoqLineKey: 'k1', noiDung: 'Bê tông trụ', donVi: 'm3', khoiLuongGiao: '100.0000', khoiLuongDaLam: '120.0000', khoiLuongConLai: '-20.0000', vuot: true, ghiChu: null },
    { id: 'l2', dongBoqLineKey: null, noiDung: 'Dọn mặt bằng', donVi: 'công', khoiLuongGiao: null, khoiLuongDaLam: '3.0000', khoiLuongConLai: null, vuot: false, ghiChu: null },
  ],
  vatTuThietBi: [{ id: 'v1', loai: 'THIET_BI', ten: 'Máy đầm dùi', donVi: 'cái', soLuong: '2.0000', tinhTrang: 'Còn tốt', ghiChu: null }],
  soAnh: 1,
  soAnhToiThieuKhiTrinh: 1,
  canhBao: ['Dòng "Bê tông trụ": đã làm 120 vượt khối lượng giao 100.'],
  xacNhanBenGiao: null,
  xacNhanBenNhan: null,
  lyDoTraLai: null,
  lyDoHuy: null,
  nguoiLapId: 'u2',
  khoa: false,
  thaoTac: { sua: false, trinh: false, xacNhanBenGiao: true, xacNhanBenNhan: true, traLai: true, huy: true },
};

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-3b: mô hình dữ liệu màn hình', () => {
  it('khối lượng chỉ đổi dấu thập phân, không đổi sang số thực; bên giao, bên nhận phải khác nhau', () => {
    expect(normalizeQuantity('12,5')).toBe('12.5');
    expect(normalizeQuantity('1.234,5678')).toBe('1234.5678');
    const d = { ...emptyDraft('2026-12-10', 'TO_DOI:t1'), benNhan: 'TO_DOI:t1' };
    d.dong[0]!.khoiLuongDaLam = '1,12345';
    const problems = draftProblems(d);
    expect(problems).toContain('Bên giao và bên nhận phải khác nhau.');
    expect(problems.some((p) => p.includes('tối đa 4 chữ số lẻ'))).toBe(true);
  });

  it('bên giao là hợp đồng giao thầu và dòng theo BOQ: không gửi khối lượng giao; tổ đội thì gửi số nhập tay', () => {
    const fromContract = { ...emptyDraft('2026-12-10', 'HOP_DONG_GIAO_THAU:c1'), benNhan: 'TO_DOI:t1' };
    fromContract.dong = [{ dongBoqLineKey: 'k1', noiDung: '', donVi: '', khoiLuongGiao: '99', khoiLuongDaLam: '10', ghiChu: '' }];
    const body = draftPayload(fromContract);
    expect(body.benGiao).toEqual({ loai: 'HOP_DONG_GIAO_THAU', hopDongId: 'c1' });
    expect(body.dong[0]).toMatchObject({ dongBoqLineKey: 'k1', khoiLuongGiao: null, khoiLuongDaLam: '10', noiDung: null });
    const fromCrew = { ...emptyDraft('2026-12-10', 'TO_DOI:t1'), benNhan: 'HOP_DONG_GIAO_THAU:c1' };
    fromCrew.dong = [{ dongBoqLineKey: '', noiDung: 'Xây tường', donVi: 'm2', khoiLuongGiao: '50,5', khoiLuongDaLam: '20', ghiChu: '' }];
    expect(draftPayload(fromCrew).dong[0]).toMatchObject({ dongBoqLineKey: null, khoiLuongGiao: '50.5', khoiLuongDaLam: '20' });
  });

  it('ô chọn bên: tổ đội đang dùng và hợp đồng giao thầu của dự án (không có hợp đồng nhận thầu)', () => {
    const opts = partyOptions(
      [
        { id: 't1', ma: 'TD01', ten: 'Tổ giả lập', dangDung: true },
        { id: 't2', ma: 'TD02', ten: 'Tổ đã nghỉ', dangDung: false },
      ],
      [
        { id: 'c1', number: 'HĐGT-01', direction: 'GIAO_THAU', partyB: { name: 'Thầu phụ giả lập A' } },
        { id: 'c0', number: 'HĐ-CHINH', direction: 'NHAN_THAU' },
      ],
    );
    expect(opts.map((o) => o.value)).toEqual(['TO_DOI:t1', 'HOP_DONG_GIAO_THAU:c1']);
  });

  it('đường dẫn trang dự án và thẻ Quản trị theo quyền cấu hình', () => {
    expect(parseRoute('#/du-an/p1/ban-giao-do-dang')).toEqual({ page: 'ban-giao-do-dang-du-an', id: 'p1' });
    expect(ADMIN_TABS).toContain('ban-giao-do-dang');
    expect(ADMIN_MENU_PERMISSIONS).toContain('BAN_GIAO_DO_DANG_CAU_HINH');
    expect(visibleAdminTabs(me(['BAN_GIAO_DO_DANG_CAU_HINH'], null))).toContain('ban-giao-do-dang');
    expect(visibleAdminTabs(me(['BAN_GIAO_DO_DANG_LAP']))).not.toContain('ban-giao-do-dang');
  });
});

describe('SX-3b: màn hình biên bản bàn giao dở dang', () => {
  it('lập biên bản từ thẻ hợp đồng giao thầu: bên giao điền sẵn, chọn dòng BOQ, không gửi khối lượng giao tay', async () => {
    const server = mockServer({
      '/api/toi': me(['BAN_GIAO_DO_DANG_LAP']),
      '/api/du-an/p1/ban-giao-do-dang': [],
      '/api/to-doi': [{ id: 't1', ma: 'TD01', ten: 'Tổ đội giả lập', dangDung: true }],
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐGT-01', direction: 'GIAO_THAU', partyB: { name: 'Thầu phụ giả lập A' } }],
      '/api/hop-dong/c1/boq': { dong: [{ lineKey: 'k1', code: 'B.01', description: 'Bê tông trụ', unit: 'm3', quantity: '100.0000' }] },
      'POST /api/du-an/p1/ban-giao-do-dang': () => ({ status: 201, body: { ...detail, trangThai: 'NHAP' } }),
      '/api/ban-giao-do-dang/b1': { ...detail, trangThai: 'NHAP' },
      '/api/tep': [],
    });
    render(<WipHandoverPanel projectId="p1" contractId="c1" />);
    expect(await screen.findByText('Chưa có biên bản bàn giao dở dang nào.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url === '/api/du-an/p1/ban-giao-do-dang?hopDongId=c1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lập biên bản' }));
    const from = screen.getByLabelText(/^Bên giao/) as HTMLSelectElement;
    await waitFor(() => expect(within(from).getByRole('option', { name: /HĐGT-01/ })).toBeInTheDocument());
    expect(from.value).toBe('HOP_DONG_GIAO_THAU:c1');
    await waitFor(() => expect(screen.getByRole('option', { name: /Bê tông trụ/ })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/^Bên nhận/), { target: { value: 'TO_DOI:t1' } });
    fireEvent.change(screen.getByLabelText(/^Dòng BOQ — dòng 1/), { target: { value: 'k1' } });
    expect(screen.queryByLabelText(/^Khối lượng giao — dòng 1/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Khối lượng đã làm — dòng 1/), { target: { value: '120,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vật tư, thiết bị' }));
    fireEvent.change(screen.getByLabelText(/^Tên — mục 1/), { target: { value: 'Máy đầm dùi' } });
    fireEvent.change(screen.getByLabelText(/^Số lượng — mục 1/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu biên bản' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    const posted = JSON.parse(String(server.calls.find((c) => c.method === 'POST')?.body));
    expect(posted).toMatchObject({
      benGiao: { loai: 'HOP_DONG_GIAO_THAU', hopDongId: 'c1' },
      benNhan: { loai: 'TO_DOI', toDoiId: 't1' },
      dong: [{ dongBoqLineKey: 'k1', khoiLuongGiao: null, khoiLuongDaLam: '120.5' }],
      vatTuThietBi: [{ loai: 'VAT_TU', ten: 'Máy đầm dùi', soLuong: '2' }],
    });
    expect(await screen.findByText(/Biên bản bàn giao khối lượng dở dang — số BGDD-0001/)).toBeInTheDocument();
  });

  it('chi tiết: cảnh báo vượt và "còn lại" do máy chủ trả, nút theo thaoTac, ghi nhận xác nhận bên giao', async () => {
    let confirmed = false;
    const server = mockServer({
      '/api/toi': me(['BAN_GIAO_DO_DANG_XAC_NHAN']),
      '/api/du-an/p1/ban-giao-do-dang': [{ id: 'b1', so: 'BGDD-0001', ngayBanGiao: '2026-12-09', trangThai: 'CHO_XAC_NHAN', benGiao: detail.benGiao, benNhan: detail.benNhan, soDong: 2, soVatTuThietBi: 1, coVuot: true }],
      '/api/ban-giao-do-dang/b1': () => ({
        body: confirmed ? { ...detail, xacNhanBenGiao: { nguoiGhiNhanId: 'u1', luc: '2026-12-10T02:00:00.000Z', nguoiDaiDien: 'Nguyễn Văn Giả' }, thaoTac: { ...detail.thaoTac, xacNhanBenGiao: false, xacNhanBenNhan: false } } : detail,
      }),
      'POST /api/ban-giao-do-dang/b1/xac-nhan': () => {
        confirmed = true;
        return { body: detail };
      },
      '/api/tep': [],
    });
    render(<WipHandoverPanel projectId="p1" />);
    expect(await screen.findByText('Có dòng vượt khối lượng giao')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lập biên bản' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mở biên bản BGDD-0001' }));
    expect(await screen.findByText(/đã làm 120 vượt khối lượng giao 100/)).toBeInTheDocument();
    const lines = screen.getByRole('table', { name: 'Khối lượng bàn giao' });
    expect(within(lines).getByText('Vượt khối lượng giao')).toBeInTheDocument();
    expect(screen.getByText('Hai bên đã cùng kiểm tra hiện trường.')).toBeInTheDocument();
    expect(screen.getByText(/CHUA-DOI-CHIEU/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sửa biên bản' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trình' })).toBeNull();
    expect(screen.getByRole('button', { name: 'In biên bản' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận bên giao' }));
    const dialog = screen.getByRole('dialog', { name: 'Xác nhận bên giao' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi nhận xác nhận' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Phải ghi tên người đại diện của bên.');
    fireEvent.change(within(dialog).getByLabelText(/^Tên người đại diện của bên/), { target: { value: 'Nguyễn Văn Giả' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi nhận xác nhận' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/ban-giao-do-dang/b1/xac-nhan')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'POST')?.body))).toEqual({ ben: 'GIAO', nguoiDaiDien: 'Nguyễn Văn Giả' });
    expect(await screen.findByText(/Nguyễn Văn Giả — đã xác nhận/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xác nhận bên giao' })).toBeNull();
  });

  it('Quản trị: sửa tiêu đề, số ảnh tối thiểu, câu cuối của mẫu biên bản', async () => {
    const server = mockServer({
      '/api/cau-hinh/ban-giao-do-dang': {
        tieuDe: 'Biên bản bàn giao khối lượng dở dang',
        soAnhToiThieuKhiTrinh: 1,
        cauCuoi: 'Câu cuối mặc định.',
        macDinh: { tieuDe: 'Biên bản bàn giao khối lượng dở dang', soAnhToiThieuKhiTrinh: 1, cauCuoi: 'Câu cuối mặc định.' },
        trangThaiMau: 'CHUA-DOI-CHIEU',
      },
      'PUT /api/cau-hinh/ban-giao-do-dang': { tieuDe: 'Biên bản bàn giao dở dang 368' },
    });
    render(<WipHandoverAdminTab />);
    const title = await screen.findByLabelText(/^Tiêu đề biên bản/);
    fireEvent.change(title, { target: { value: 'Biên bản bàn giao dở dang 368' } });
    fireEvent.change(screen.getByLabelText(/^Số ảnh tối thiểu khi trình/), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('từ 0 đến 50');
    fireEvent.change(screen.getByLabelText(/^Số ảnh tối thiểu khi trình/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PUT')?.body))).toEqual({ tieuDe: 'Biên bản bàn giao dở dang 368', soAnhToiThieuKhiTrinh: 2, cauCuoi: 'Câu cuối mặc định.' });
  });
});

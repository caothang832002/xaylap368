// M9-8 (docs/45 mục 5, 15; STK-03, STK-04): form lập đề xuất vật tư và form xuất kho trên màn hình cho chọn hạng mục và dòng BOQ,
// gửi `dongBoqKey` để máy chủ đối chiếu định mức như với dữ liệu nạp qua API. Giao diện không tự tính và không tự kết luận vượt
// định mức: dòng nhắc chỉ đọc lại số của bảng đối chiếu máy chủ trả về. Ô chọn dòng BOQ không có đơn giá (bài kiểm thử 8).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { RequisitionsTab, StockVoucherPage, VouchersTab } from '../../app/web/src/pages/StockPage';
import {
  boqLineLabel, defaultBoqContract, EMPTY_ISSUE_FORM, EMPTY_REQUISITION_FORM, normHint, toIssuePayload, toRequisitionPayload, toVoucherEditPayload, uniqueBoqLines, voucherToEditForm,
  type NormComparison, type Requisition, type Voucher,
} from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']);
const CHIEF = role('CHI_HUY_TRUONG', ['KHO_XEM', 'VAT_TU_DE_XUAT']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const optionsOf = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent);

const WAREHOUSE = { id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH' as const, diaDiem: null, dangDung: true };
const STOCK_ROWS = [
  { khoId: 'k1', vatTuId: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null, soLuong: '36.5000', giaTri: null, giaBinhQuan: null },
  { khoId: 'k1', vatTuId: 'thep', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', nhom: null, soLuong: '500.0000', giaTri: null, giaBinhQuan: null },
];
const MATERIALS = [{ id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }, { id: 'thep', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg', nhom: null }];
const WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [{ id: 'w2', code: 'T1.1', name: 'Thân trụ T1', children: [] }] }];
const CONTRACTS = [{ id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU' }, { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }];
// Máy chủ trả cả đơn giá của dòng BOQ; ô chọn không được hiện ra.
const BOQ_MAIN = { phienBan: { id: 'v1' }, tong: '987654321', dong: [
  { lineKey: 'boq1', code: 'BT.01', description: 'Bê tông thân trụ M300 giả lập', unit: 'm3', wbsNodeId: 'w2', unitPrice: '2345678', amount: '987654321' },
  { lineKey: 'boq2', code: null, description: 'Cốt thép thân trụ giả lập', unit: 'tấn', wbsNodeId: null, unitPrice: '19999999', amount: '1' },
  { lineKey: 'boq1', code: 'BT.01', description: 'Bê tông thân trụ M300 giả lập', unit: 'm3', wbsNodeId: 'w2', unitPrice: '2345678', amount: '987654321' },
] };
const BOQ_SUB = { phienBan: { id: 'v9' }, tong: null, dong: [{ lineKey: 'boq9', code: 'TP.01', description: 'Gia công cốt thép giả lập', unit: 'tấn', wbsNodeId: null }] };
const pair = { maDong: 'BT.01', noiDung: 'Bê tông thân trụ M300 giả lập', donViDong: 'm3', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', tyLePhanVan: 8750, mucVuot: 0 };
const NORMS: NormComparison = {
  ngay: '2026-10-12T00:00:00.000Z', cauHinh: { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_XAC_NHAN', laMacDinh: true },
  dong: [
    { ...pair, dongBoqKey: 'boq1', vatTuId: 'xm', coDinhMuc: true, dinhMuc: '0.350000', nhuCau: '80.0000', duocPhep: '48.0000', daXuat: '42.0000', conDuocDung: '6.0000', daDeXuat: '60.0000', conDuocDeXuat: '20.0000' },
    { ...pair, dongBoqKey: 'boq2', vatTuId: 'xm', coDinhMuc: false, dinhMuc: null, nhuCau: '0.0000', duocPhep: '0.0000', daXuat: '1.0000', conDuocDung: '0.0000', tyLePhanVan: null, daDeXuat: '0.0000', conDuocDeXuat: null },
  ],
  theoVatTu: [],
};
const header = { projectId: 'p1', khoId: 'k1', khoNhanId: null, nhaCungCapId: null, donMuaId: null, soChungTu: null, doiTuongXuat: null, hangMucId: null, toDoi: null, hopDongThauPhuId: null, lyDo: null, ghiChu: null, nguoiLapId: 'u1', ghiSoLuc: null, nguoiDuyetVuotDinhMucId: null };
const line = { soLuongChungTu: null, chenhLechChungTu: null, coDonGia: true, soLo: null, mucVuotDinhMuc: null, donGia: null, giaTri: null };
const ISSUE_DRAFT: Voucher = {
  ...header, id: 'px1', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0003', trangThai: 'NHAP', ngay: '2026-10-12T00:00:00.000Z', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông giả lập', daCheGia: true, tongGiaTri: null,
  dong: [
    { ...line, id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '12.5000' },
    { ...line, id: 'd2', vatTuId: 'thep', maVatTu: 'THEP-D16', tenVatTu: 'Thép D16 giả lập', donVi: 'kg', soLuong: '200.0000', dongBoqKey: 'boq-cu' },
  ],
};
const REQUISITION_DRAFT: Requisition = {
  id: 'dx3', so: 'DX-0003', trangThai: 'NHAP', ngay: '2026-10-01T00:00:00.000Z', ghiChu: null, giaiTrinh: null, nguoiLapId: 'u1', ghiChuQuyetDinh: null, vuotNhuCau: false,
  dong: [{ id: 'l1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 giả lập', donVi: 'tấn', soLuong: '30.0000', soLuongDuyet: null, ngayCan: null, ghiChu: null, hangMucId: null, dongBoqKey: null, daDatMua: '0.0000', daNhan: '0.0000', conDuocMua: null, donMua: [], dinhMuc: null }],
};
const BOQ_ROUTES = {
  '/api/du-an/p1/hop-dong': CONTRACTS, '/api/du-an/p1/hang-muc': WBS, '/api/hop-dong/c1/boq': BOQ_MAIN, '/api/hop-dong/c2/boq': BOQ_SUB, '/api/hop-dong/c1/dinh-muc/doi-chieu': NORMS,
  '/api/hop-dong/c2/dinh-muc/doi-chieu': { ...NORMS, dong: [] },
};

beforeEach(() => {
  setToken('token-thu');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M9-8: hàm thuần', () => {
  it('phiếu xuất và đề xuất gửi dongBoqKey của dòng có chọn dòng BOQ; dòng không chọn thì không gửi (không đối chiếu)', () => {
    const issue = { ...EMPTY_ISSUE_FORM, ngay: '2026-10-12', doiTuong: 'TO_DOI' as const, toDoi: 'Tổ 1', dong: [{ vatTuId: 'xm', soLuong: '2,5', dongBoqKey: 'boq1' }, { vatTuId: 'thep', soLuong: '10', dongBoqKey: '' }, { vatTuId: 'xm', soLuong: '1' }] };
    expect(toIssuePayload(issue).dong).toEqual([{ vatTuId: 'xm', soLuong: '2.5', dongBoqKey: 'boq1' }, { vatTuId: 'thep', soLuong: '10' }, { vatTuId: 'xm', soLuong: '1' }]);
    expect(EMPTY_ISSUE_FORM.dong).toEqual([{ vatTuId: '', soLuong: '', dongBoqKey: '' }]);
    const req = { ...EMPTY_REQUISITION_FORM, ngay: '2026-10-01', dong: [{ vatTuId: 'xm', soLuong: '30', ngayCan: '', hangMucId: 'w2', dongBoqKey: 'boq1' }, { vatTuId: 'thep', soLuong: '5', ngayCan: '', hangMucId: null, dongBoqKey: null }] };
    expect(toRequisitionPayload(req).dong).toEqual([{ vatTuId: 'xm', soLuong: '30', ngayCan: null, hangMucId: 'w2', dongBoqKey: 'boq1' }, { vatTuId: 'thep', soLuong: '5', ngayCan: null }]);
  });

  it('sửa phiếu xuất nháp: gắn thêm, đổi, bỏ dòng BOQ của từng dòng; form không đụng tới thì giữ nguyên; phiếu loại khác không gửi dòng BOQ', () => {
    const form = voucherToEditForm(ISSUE_DRAFT);
    expect(form.dong).toEqual({ d1: { soLuong: '12,5', soLo: '', dongBoqKey: '' }, d2: { soLuong: '200', soLo: '', dongBoqKey: 'boq-cu' } });
    expect(toVoucherEditPayload(ISSUE_DRAFT, form).dong.map((d) => d.dongBoqKey)).toEqual([undefined, 'boq-cu']);
    const changed = toVoucherEditPayload(ISSUE_DRAFT, { ...form, dong: { d1: { ...form.dong.d1, dongBoqKey: 'boq1' }, d2: { ...form.dong.d2, dongBoqKey: '' } } });
    expect(changed.dong).toEqual([{ id: 'd1', vatTuId: 'xm', soLuong: '12.5', soLo: null, dongBoqKey: 'boq1' }, { id: 'd2', vatTuId: 'thep', soLuong: '200', soLo: null }]);
    // Form kiểu cũ (không có trường dongBoqKey): giữ dòng BOQ đang gắn.
    expect(toVoucherEditPayload(ISSUE_DRAFT, { ...form, dong: { d1: { soLuong: '1', soLo: '' }, d2: { soLuong: '2', soLo: '' } } }).dong.map((d) => d.dongBoqKey)).toEqual([undefined, 'boq-cu']);
    const receipt: Voucher = { ...ISSUE_DRAFT, loai: 'PHIEU_NHAP', doiTuongXuat: null, toDoi: null, dong: [ISSUE_DRAFT.dong[0]] };
    expect(voucherToEditForm(receipt).dong).toEqual({ d1: { soLuong: '12,5', soLo: '' } });
  });

  it('ô chọn dòng BOQ: nhãn không có giá, khóa trùng chỉ hiện một lần, mặc định hợp đồng nhận thầu; dòng nhắc chỉ đọc lại số máy chủ', () => {
    expect(uniqueBoqLines(BOQ_MAIN.dong).map(boqLineLabel)).toEqual(['BT.01 — Bê tông thân trụ M300 giả lập (m3)', 'Cốt thép thân trụ giả lập (tấn)']);
    expect(defaultBoqContract(CONTRACTS)?.id).toBe('c1');
    expect(defaultBoqContract([CONTRACTS[0]])?.id).toBe('c2');
    expect(defaultBoqContract([])).toBeNull();
    expect(normHint(NORMS, '', 'xm', 'XUAT')).toMatch(/bỏ trống thì không đối chiếu/);
    expect(normHint(NORMS, 'boq1', '', 'XUAT')).toMatch(/Chọn vật tư/);
    expect(normHint(null, 'boq1', 'xm', 'XUAT')).toBe('Máy chủ sẽ đối chiếu định mức khi lưu.');
    expect(normHint(NORMS, 'boq1', 'xm', 'XUAT')).toBe('Theo định mức: được phép dùng 48 tấn, đã xuất 42, còn được dùng 6.');
    expect(normHint(NORMS, 'boq1', 'xm', 'DE_XUAT')).toBe('Theo định mức: nhu cầu 80 tấn, đã đề xuất 60, còn được đề xuất 20.');
    expect(normHint(NORMS, 'boq2', 'xm', 'XUAT')).toMatch(/chưa có định mức/); // có lượng đã xuất nhưng chưa có định mức
    expect(normHint(NORMS, 'boq1', 'thep', 'DE_XUAT')).toMatch(/chưa có định mức/);
  });
});

describe('M9-8: màn hình', () => {
  it('xuất kho: thủ kho chọn dòng BOQ cho từng dòng vật tư, phiếu gửi dongBoqKey; thấy số định mức máy chủ trả, không thấy giá (bài kiểm thử 4, 8)', async () => {
    const server = mockServer({ ...BOQ_ROUTES, '/api/toi': KEEPER, '/api/kho?projectId=p1': [WAREHOUSE], '/api/kho/k1/phieu': [], '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: STOCK_ROWS }, 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'px9' } }) });
    const { container } = render(<VouchersTab projectId="p1" warehouseId="k1" />);
    fireEvent.click(await screen.findByText('Xuất kho'));
    fireEvent.change(screen.getByLabelText('Ngày xuất kho'), { target: { value: '2026-10-12' } });
    fireEvent.change(screen.getByLabelText('Xuất cho'), { target: { value: 'TO_DOI' } });
    fireEvent.change(screen.getByLabelText('Tổ đội'), { target: { value: 'Tổ bê tông giả lập' } });
    const boq = screen.getByLabelText('Dùng cho dòng BOQ 1');
    // Mặc định lấy BOQ của hợp đồng nhận thầu, theo phiên bản có hiệu lực tại ngày xuất.
    await waitFor(() => expect(optionsOf(boq)).toEqual(['Không gắn dòng BOQ', 'BT.01 — Bê tông thân trụ M300 giả lập (m3)', 'Cốt thép thân trụ giả lập (tấn)']));
    expect(server.calls.some((c) => c.url === '/api/hop-dong/c1/boq?ngay=2026-10-12')).toBe(true);
    expect(screen.getByText(/bỏ trống thì không đối chiếu/)).toBeInTheDocument();
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Vật tư 1'))).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Vật tư 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '12,5' } });
    fireEvent.change(boq, { target: { value: 'boq1' } });
    expect(await screen.findByText('Theo định mức: được phép dùng 48 tấn, đã xuất 42, còn được dùng 6.')).toBeInTheDocument();
    // Dòng thứ hai không gắn dòng BOQ.
    fireEvent.click(screen.getByRole('button', { name: 'Thêm dòng vật tư' }));
    fireEvent.change(screen.getByLabelText('Vật tư 2'), { target: { value: 'thep' } });
    fireEvent.change(screen.getByLabelText('Số lượng 2'), { target: { value: '100' } });
    expect((screen.getByLabelText('Dùng cho dòng BOQ 2') as HTMLSelectElement).value).toBe('');
    expect(container.textContent).not.toMatch(/2345678|2\.345\.678|987654321|987\.654\.321/); // không lộ đơn giá, thành tiền của BOQ
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/px9'));
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body)).toEqual({
      loai: 'PHIEU_XUAT', ngay: '2026-10-12', doiTuongXuat: 'TO_DOI', hangMucId: null, toDoi: 'Tổ bê tông giả lập', hopDongThauPhuId: null, lyDo: null,
      dong: [{ vatTuId: 'xm', soLuong: '12.5', dongBoqKey: 'boq1' }, { vatTuId: 'thep', soLuong: '100' }],
    });
  });

  it('xuất kho: dự án nhiều hợp đồng thì đổi được hợp đồng lấy dòng BOQ; không tải được BOQ vẫn lập được phiếu không gắn dòng', async () => {
    const routes = { '/api/toi': KEEPER, '/api/kho?projectId=p1': [WAREHOUSE], '/api/kho/k1/phieu': [], '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: STOCK_ROWS } };
    mockServer({ ...BOQ_ROUTES, ...routes });
    const { unmount } = render(<VouchersTab projectId="p1" warehouseId="k1" />);
    fireEvent.click(await screen.findByText('Xuất kho'));
    const contract = await screen.findByLabelText('Hợp đồng lấy dòng BOQ');
    expect((contract as HTMLSelectElement).value).toBe('c1');
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Dùng cho dòng BOQ 1'))).toHaveLength(3));
    fireEvent.change(contract, { target: { value: 'c2' } });
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Dùng cho dòng BOQ 1'))).toEqual(['Không gắn dòng BOQ', 'TP.01 — Gia công cốt thép giả lập (tấn)']));
    unmount();

    // Một hợp đồng, máy chủ lỗi khi trả BOQ và bảng đối chiếu: báo rõ ở ô chọn, không chặn lập phiếu.
    const server = mockServer({ ...routes, '/api/du-an/p1/hop-dong': [CONTRACTS[1]], '/api/hop-dong/c1/boq': () => ({ status: 500, body: { message: 'Máy chủ bận (giả lập).' } }), 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'px8' } }) });
    render(<VouchersTab projectId="p1" warehouseId="k1" />);
    fireEvent.click(await screen.findByText('Xuất kho'));
    expect(await screen.findByText('Chưa tải được dòng BOQ: Máy chủ bận (giả lập).')).toBeInTheDocument();
    expect(screen.queryByLabelText('Hợp đồng lấy dòng BOQ')).toBeNull(); // chỉ một hợp đồng: không cần chọn
    fireEvent.change(screen.getByLabelText('Ngày xuất kho'), { target: { value: '2026-10-12' } });
    fireEvent.change(screen.getByLabelText('Xuất cho'), { target: { value: 'TO_DOI' } });
    fireEvent.change(screen.getByLabelText('Tổ đội'), { target: { value: 'Tổ 1' } });
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Vật tư 1'))).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Vật tư 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/px8'));
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body).dong).toEqual([{ vatTuId: 'xm', soLuong: '1' }]);
  });

  it('đề xuất vật tư: chỉ huy trưởng chọn hạng mục và dòng BOQ cho từng dòng; chọn dòng BOQ thì điền sẵn hạng mục của dòng đó; gửi hangMucId, dongBoqKey (bài kiểm thử 7)', async () => {
    const server = mockServer({ ...BOQ_ROUTES, '/api/toi': CHIEF, '/api/du-an/p1/de-xuat-vat-tu': [], '/api/vat-tu': MATERIALS, 'POST /api/du-an/p1/de-xuat-vat-tu': () => ({ status: 201, body: { id: 'dx2' } }) });
    const { container } = render(<RequisitionsTab projectId="p1" requisitionId={null} />);
    fireEvent.click(await screen.findByText('Lập đề xuất vật tư'));
    fireEvent.change(screen.getByLabelText('Ngày đề xuất'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Vật tư 1'))).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Vật tư 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '30' } });
    const wbs = screen.getByLabelText('Hạng mục 1') as HTMLSelectElement;
    await waitFor(() => expect(optionsOf(wbs)).toEqual(['Không ghi hạng mục', 'T1 Trụ T1', '— T1.1 Thân trụ T1']));
    const boq = screen.getByLabelText('Dùng cho dòng BOQ 1');
    await waitFor(() => expect(optionsOf(boq)).toHaveLength(3));
    expect(server.calls.some((c) => c.url === '/api/hop-dong/c1/boq?ngay=2026-10-01')).toBe(true);
    fireEvent.change(boq, { target: { value: 'boq1' } });
    expect(wbs.value).toBe('w2'); // hạng mục của dòng BOQ
    expect(await screen.findByText('Theo định mức: nhu cầu 80 tấn, đã đề xuất 60, còn được đề xuất 20.')).toBeInTheDocument();
    // Người dùng đã tự chọn hạng mục thì đổi dòng BOQ không ghi đè.
    fireEvent.change(wbs, { target: { value: 'w1' } });
    fireEvent.change(boq, { target: { value: 'boq2' } });
    expect(wbs.value).toBe('w1');
    expect(screen.getByText(/Cặp dòng BOQ – vật tư này chưa có định mức/)).toBeInTheDocument();
    fireEvent.change(boq, { target: { value: 'boq1' } });
    // Dòng thứ hai để trống hạng mục và dòng BOQ.
    fireEvent.click(screen.getByRole('button', { name: 'Thêm dòng vật tư' }));
    fireEvent.change(screen.getByLabelText('Vật tư 2'), { target: { value: 'thep' } });
    fireEvent.change(screen.getByLabelText('Số lượng 2'), { target: { value: '500' } });
    expect(container.textContent).not.toMatch(/2345678|2\.345\.678|987654321/);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đề xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/de-xuat/dx2'));
    const sent = jsonOf(server.calls.find((c) => c.method === 'POST')!.body) as { khoaDongBo?: string };
    expect(sent.khoaDongBo).toMatch(/^nt-[0-9a-f]{18}$/);
    delete sent.khoaDongBo;
    expect(sent).toEqual({
      ngay: '2026-10-01', ghiChu: null, giaiTrinh: null,
      dong: [{ vatTuId: 'xm', soLuong: '30', ngayCan: null, hangMucId: 'w1', dongBoqKey: 'boq1' }, { vatTuId: 'thep', soLuong: '500', ngayCan: null }],
    });
  });

  it('đề xuất nháp lập trước đây chưa gắn dòng BOQ: người lập gắn bổ sung ở form sửa rồi lưu lại', async () => {
    const server = mockServer({ ...BOQ_ROUTES, '/api/toi': CHIEF, '/api/du-an/p1/de-xuat-vat-tu': [], '/api/vat-tu': MATERIALS, '/api/de-xuat-vat-tu/dx3': REQUISITION_DRAFT, 'PUT /api/de-xuat-vat-tu/dx3': REQUISITION_DRAFT });
    render(<RequisitionsTab projectId="p1" requisitionId="dx3" />);
    fireEvent.click(await screen.findByText('Sửa đề xuất nháp'));
    const boq = screen.getByLabelText('Sửa dùng cho dòng BOQ 1');
    await waitFor(() => expect(optionsOf(boq)).toHaveLength(3));
    fireEvent.change(boq, { target: { value: 'boq1' } });
    expect((screen.getByLabelText('Sửa hạng mục 1') as HTMLSelectElement).value).toBe('w2');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu đề xuất đã sửa' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(server.calls.find((c) => c.method === 'PUT')!.body).dong).toEqual([{ vatTuId: 'xm', soLuong: '30', ngayCan: null, hangMucId: 'w2', dongBoqKey: 'boq1' }]);
  });

  it('phiếu xuất nháp: thủ kho gắn dòng BOQ cho dòng chưa gắn; dòng đang gắn dòng BOQ ngoài danh sách vẫn giữ nguyên', async () => {
    const server = mockServer({ ...BOQ_ROUTES, '/api/toi': KEEPER, '/api/phieu-kho/px1': ISSUE_DRAFT, '/api/tep': [], 'PUT /api/phieu-kho/px1': ISSUE_DRAFT });
    render(<StockVoucherPage id="px1" />);
    fireEvent.click(await screen.findByText('Sửa phiếu nháp'));
    const first = screen.getByLabelText('Sửa dòng BOQ Xi măng PCB40 giả lập');
    await waitFor(() => expect(optionsOf(first)).toHaveLength(3));
    const second = screen.getByLabelText('Sửa dòng BOQ Thép D16 giả lập') as HTMLSelectElement;
    expect(second.value).toBe('boq-cu');
    expect(optionsOf(second)).toContain('(dòng BOQ đang gắn, không có trong danh sách này)');
    fireEvent.change(first, { target: { value: 'boq1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phiếu đã sửa' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(server.calls.find((c) => c.method === 'PUT')!.body).dong).toEqual([
      { id: 'd1', vatTuId: 'xm', soLuong: '12.5', soLo: null, dongBoqKey: 'boq1' },
      { id: 'd2', vatTuId: 'thep', soLuong: '200', soLo: null, dongBoqKey: 'boq-cu' },
    ]);
  });
});

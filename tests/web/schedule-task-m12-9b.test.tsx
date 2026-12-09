// M12-9b (docs/58 mục A.4.1 "Lập nhanh từ công việc"; A.6 số 2): form của phân hệ gốc đọc phần điền sẵn mà nút "Lập nhanh" ở trang
// chi tiết công việc ghi vào bộ nhớ phiên — lập nhật ký (M2), đề xuất vật tư (M9-3), phiếu xuất – hoàn (M9), giao việc (M20, liên kết
// CONG_VIEC_TIEN_DO), thẻ chấm công (M13) tự chọn sẵn hạng mục, dòng BOQ, công việc; người dùng vẫn sửa được. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { RequisitionsTab, VouchersTab } from '../../app/web/src/pages/StockPage';
import { TimesheetEditPage } from '../../app/web/src/pages/TimesheetPage';
import { WorkAssignPage } from '../../app/web/src/pages/WorkAssignPage';
import {
  allocationDefaultsFromTask, clearTaskPrefill, issueDefaultsFromTask, peekTaskPrefill, prefillLinks, quickActionPath, requisitionLinesFromTask, saveTaskPrefill,
  TASK_PREFILL_KEY, workLinkFromTask, type TaskPrefill,
} from '../../app/web/src/schedule/cost-center-model';
import { TimesheetQueue } from '../../app/web/src/timesheet/queue';
import { mockServer } from './helpers';

const PREFILL: TaskPrefill = { duAnId: 'p1', hangMucId: 'w2', dongBoqKey: null, dongBoqKeys: ['boq1', 'boq2'], congViecTienDoId: 't2', hopDongId: 'c1', tenCongViec: '1.1 Thân trụ T1 (giả lập)' };
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const optionsOf = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent);
function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M12-9b: phần điền sẵn (hàm thuần)', () => {
  it('đọc không xóa, xóa riêng; khác form, khác dự án, dữ liệu hỏng thì không dùng; giao việc mang dự án trên đường dẫn', () => {
    expect(quickActionPath('GIAO_VIEC', 'p1')).toBe('cong-viec/giao?duAnId=p1');
    saveTaskPrefill('NHAT_KY', PREFILL);
    expect(peekTaskPrefill('NHAT_KY', 'p1')).toEqual(PREFILL);
    expect(peekTaskPrefill('NHAT_KY', 'p1')).toEqual(PREFILL); // Strict Mode dựng hai lần vẫn thấy
    expect(peekTaskPrefill('THE_CHAM_CONG', 'p1')).toBeNull();
    expect(peekTaskPrefill('NHAT_KY', 'p9')).toBeNull();
    clearTaskPrefill();
    expect(sessionStorage.getItem(TASK_PREFILL_KEY)).toBeNull();
    sessionStorage.setItem(TASK_PREFILL_KEY, '{hỏng');
    expect(peekTaskPrefill('NHAT_KY', 'p1')).toBeNull();
    sessionStorage.setItem(TASK_PREFILL_KEY, JSON.stringify({ ma: 'NHAT_KY', duAnId: 'p1' }));
    expect(peekTaskPrefill('NHAT_KY', 'p1')).toBeNull(); // thiếu công việc
  });

  it('mỗi dòng BOQ một dòng; chưa gắn dòng BOQ thì một dòng chỉ có hạng mục; không điền số lượng, giờ, tiền', () => {
    expect(prefillLinks(PREFILL)).toEqual([{ hangMucId: 'w2', dongBoqKey: 'boq1' }, { hangMucId: 'w2', dongBoqKey: 'boq2' }]);
    const bare = { ...PREFILL, dongBoqKeys: [], hangMucId: null };
    expect(prefillLinks(bare)).toEqual([{ hangMucId: '', dongBoqKey: '' }]);
    expect(requisitionLinesFromTask(PREFILL)).toEqual([
      { vatTuId: '', soLuong: '', ngayCan: '', hangMucId: 'w2', dongBoqKey: 'boq1' },
      { vatTuId: '', soLuong: '', ngayCan: '', hangMucId: 'w2', dongBoqKey: 'boq2' },
    ]);
    expect(issueDefaultsFromTask(PREFILL)).toEqual({ doiTuong: 'HANG_MUC', hangMucId: 'w2', dong: [{ vatTuId: '', soLuong: '', dongBoqKey: 'boq1' }, { vatTuId: '', soLuong: '', dongBoqKey: 'boq2' }] });
    expect(issueDefaultsFromTask(bare).doiTuong).toBe(''); // không có hạng mục thì không đoán đối tượng xuất
    expect(allocationDefaultsFromTask(PREFILL)).toEqual({ hangMucId: 'w2', dongBoqKey: '', congViecTienDoId: 't2' }); // nhiều dòng BOQ: không đoán
    expect(allocationDefaultsFromTask({ ...PREFILL, dongBoqKeys: ['boq1'] })).toEqual({ hangMucId: 'w2', dongBoqKey: 'boq1', congViecTienDoId: 't2' });
    expect(workLinkFromTask(PREFILL)).toEqual({ loai: 'CONG_VIEC_TIEN_DO', ma: 't2', nhan: '1.1 Thân trụ T1 (giả lập)' });
    expect(workLinkFromTask({ ...PREFILL, tenCongViec: undefined }).nhan).toBe('Công việc tiến độ');
  });
});

describe('M12-9b: form của phân hệ gốc', () => {
  it('lập nhật ký (M2): chọn sẵn hợp đồng, mỗi dòng BOQ một dòng công việc có hạng mục; sửa được; phần điền sẵn chỉ dùng một lần', async () => {
    const DIARY_ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
    mockServer({
      '/api/toi': DIARY_ME,
      '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [{ id: 'w2', code: 'T1.1', name: 'Thân trụ T1', children: [] }] }],
      '/api/doi-tac': [],
      '/api/hop-dong/c1/boq': { dong: [{ lineKey: 'boq1', code: 'BT.01', description: 'Bê tông thân trụ', unit: 'm3' }, { lineKey: 'boq2', code: null, description: 'Cốt thép thân trụ', unit: 'tấn' }] },
      '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
    });
    saveTaskPrefill('NHAT_KY', PREFILL);
    const queue = new DiaryQueue(memoryStore(), memoryPhotoStore());
    const { unmount } = render(<DiaryEditPage projectId="p1" syncKey={null} queue={queue} />);
    expect(await screen.findByText(/1\.1 Thân trụ T1 \(giả lập\)/)).toBeInTheDocument();
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    expect(screen.getByLabelText('Hợp đồng')).toHaveValue('c1');
    const row1 = screen.getByRole('group', { name: 'Công việc 1' });
    const row2 = screen.getByRole('group', { name: 'Công việc 2' });
    await within(row1).findByRole('option', { name: 'BT.01 — Bê tông thân trụ (m3)' });
    expect(within(row1).getByLabelText('Dòng khối lượng (BOQ)')).toHaveValue('boq1');
    expect(within(row2).getByLabelText('Dòng khối lượng (BOQ)')).toHaveValue('boq2');
    await waitFor(() => expect(within(row1).getByLabelText('Hạng mục')).toHaveValue('w2'));
    // Người lập vẫn đổi được.
    fireEvent.change(within(row1).getByLabelText('Hạng mục'), { target: { value: 'w1' } });
    expect(within(row1).getByLabelText('Hạng mục')).toHaveValue('w1');
    await waitFor(() => expect(sessionStorage.getItem(TASK_PREFILL_KEY)).toBeNull());
    unmount();
    // Mở lại form lập mới: không còn điền sẵn.
    render(<DiaryEditPage projectId="p1" syncKey={null} queue={queue} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    expect(screen.queryByText(/Điền sẵn từ công việc tiến độ/)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Công việc 1' })).toBeNull();
  });

  const STOCK_WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [{ id: 'w2', code: 'T1.1', name: 'Thân trụ T1', children: [] }] }];
  const STOCK_ROUTES = {
    '/api/du-an/p1/hop-dong': [{ id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU' }, { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }],
    '/api/du-an/p1/hang-muc': STOCK_WBS,
    '/api/hop-dong/c1/boq': { dong: [{ lineKey: 'boq1', code: 'BT.01', description: 'Bê tông thân trụ giả lập', unit: 'm3', wbsNodeId: 'w2' }, { lineKey: 'boq2', code: null, description: 'Cốt thép thân trụ giả lập', unit: 'tấn', wbsNodeId: null }] },
    '/api/hop-dong/c2/boq': { dong: [{ lineKey: 'boq9', code: 'TP.01', description: 'Gia công cốt thép giả lập', unit: 'tấn', wbsNodeId: null }] },
    '/api/hop-dong/c1/dinh-muc/doi-chieu': { ngay: '2026-10-12', cauHinh: { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_XAC_NHAN', laMacDinh: true }, dong: [], theoVatTu: [] },
    '/api/hop-dong/c2/dinh-muc/doi-chieu': { ngay: '2026-10-12', cauHinh: { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_XAC_NHAN', laMacDinh: true }, dong: [], theoVatTu: [] },
    '/api/vat-tu': [{ id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null }],
  };
  const stockRole = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });

  it('đề xuất vật tư (M9-3): form mở sẵn, mỗi dòng BOQ một dòng có hạng mục; dòng chưa chọn vật tư không gửi đi', async () => {
    const server = mockServer({ ...STOCK_ROUTES, '/api/toi': stockRole('CHI_HUY_TRUONG', ['KHO_XEM', 'VAT_TU_DE_XUAT']), '/api/du-an/p1/de-xuat-vat-tu': [], 'POST /api/du-an/p1/de-xuat-vat-tu': () => ({ status: 201, body: { id: 'dx5' } }) });
    saveTaskPrefill('DE_XUAT_VAT_TU', PREFILL);
    render(<RequisitionsTab projectId="p1" requisitionId={null} />);
    expect(await screen.findByText(/Điền sẵn từ công việc tiến độ/)).toBeInTheDocument();
    const boq1 = screen.getByLabelText('Dùng cho dòng BOQ 1');
    await waitFor(() => expect(optionsOf(boq1)).toContain('BT.01 — Bê tông thân trụ giả lập (m3)'));
    expect(boq1).toHaveValue('boq1');
    expect(screen.getByLabelText('Dùng cho dòng BOQ 2')).toHaveValue('boq2');
    await waitFor(() => expect(screen.getByLabelText('Hạng mục 1')).toHaveValue('w2'));
    expect(screen.getByLabelText('Hợp đồng lấy dòng BOQ')).toHaveValue('c1');
    fireEvent.change(screen.getByLabelText('Ngày đề xuất'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Vật tư 1'))).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Vật tư 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp đề xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/kho/de-xuat/dx5'));
    const sent = jsonOf(server.calls.find((c) => c.method === 'POST')!.body) as { khoaDongBo?: string };
    expect(sent.khoaDongBo).toMatch(/^nt-[0-9a-f]{18}$/);
    delete sent.khoaDongBo;
    expect(sent).toEqual({
      ngay: '2026-10-01', ghiChu: null, giaiTrinh: null, dong: [{ vatTuId: 'xm', soLuong: '30', ngayCan: null, hangMucId: 'w2', dongBoqKey: 'boq1' }],
    });
  });

  it('phiếu xuất (M9): xuất cho hạng mục của công việc, chọn sẵn hợp đồng của dòng BOQ (kể cả hợp đồng không phải mặc định)', async () => {
    const server = mockServer({ ...STOCK_ROUTES, '/api/toi': stockRole('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']), '/api/kho?projectId=p1': [{ id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', diaDiem: null, dangDung: true }], '/api/kho/k1/phieu': [], '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: [{ khoId: 'k1', vatTuId: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 giả lập', donVi: 'tấn', nhom: null, soLuong: '36.5000', giaTri: null, giaBinhQuan: null }] }, 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'px7' } }) });
    saveTaskPrefill('PHIEU_XUAT', { ...PREFILL, dongBoqKeys: ['boq9'], hopDongId: 'c2' });
    render(<VouchersTab projectId="p1" warehouseId={null} />);
    expect(await screen.findByText(/Điền sẵn từ công việc tiến độ/)).toBeInTheDocument();
    expect(screen.getByLabelText('Xuất cho')).toHaveValue('HANG_MUC');
    await waitFor(() => expect(screen.getByLabelText('Hạng mục')).toHaveValue('w2'));
    await waitFor(() => expect(screen.getByLabelText('Hợp đồng lấy dòng BOQ')).toHaveValue('c2'));
    const boq = screen.getByLabelText('Dùng cho dòng BOQ 1');
    await waitFor(() => expect(optionsOf(boq)).toContain('TP.01 — Gia công cốt thép giả lập (tấn)'));
    expect(boq).toHaveValue('boq9');
    fireEvent.change(screen.getByLabelText('Ngày xuất kho'), { target: { value: '2026-10-12' } });
    await waitFor(() => expect(optionsOf(screen.getByLabelText('Vật tư 1'))).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('Vật tư 1'), { target: { value: 'xm' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu xuất' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/px7'));
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({ loai: 'PHIEU_XUAT', doiTuongXuat: 'HANG_MUC', hangMucId: 'w2', dong: [{ vatTuId: 'xm', soLuong: '2', dongBoqKey: 'boq9' }] });
  });

  it('phiếu hoàn (M9): lập theo phiếu xuất đã ghi sổ — danh sách lọc sẵn phiếu xuất, có hướng dẫn; form xuất không bị điền', async () => {
    const header = { id: 'px1', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0001', trangThai: 'DA_GHI_SO', ngay: '2026-10-12T00:00:00.000Z', doiTuongXuat: 'HANG_MUC', toDoi: null, soChungTu: null, lyDo: null, soDong: 1 };
    const receipt = { ...header, id: 'pn1', loai: 'PHIEU_NHAP', soPhieu: 'PN-KCT-01-0001', doiTuongXuat: null };
    mockServer({ ...STOCK_ROUTES, '/api/toi': stockRole('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']), '/api/kho?projectId=p1': [{ id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', diaDiem: null, dangDung: true }], '/api/kho/k1/phieu': [header, receipt], '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: [] }, '/api/kho/k1/so-kho': { dong: [] } });
    saveTaskPrefill('PHIEU_HOAN', PREFILL);
    render(<VouchersTab projectId="p1" warehouseId="k1" />);
    expect(await screen.findByText(/danh sách dưới đây đã lọc sẵn phiếu xuất/)).toBeInTheDocument();
    expect(await screen.findByText('PX-KCT-01-0001')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Lọc phiếu kho' })).getByLabelText('Loại phiếu')).toHaveValue('PHIEU_XUAT');
    expect(screen.queryByText('PN-KCT-01-0001')).toBeNull();
    fireEvent.click(screen.getByText('Xuất kho'));
    expect(screen.getByLabelText('Xuất cho')).toHaveValue('');
  });

  it('giao việc (M20): gắn liên kết CONG_VIEC_TIEN_DO, tiêu đề lấy tên công việc; người giao vẫn sửa tiêu đề', async () => {
    const PROJECT = '44444444-4444-4444-8444-444444444444';
    const TASK = '55555555-5555-4555-8555-555555555555';
    const OTHER = '22222222-2222-4222-8222-222222222222';
    window.location.hash = `#/${quickActionPath('GIAO_VIEC', PROJECT)}`;
    const server = mockServer({
      '/api/toi': { id: '11111111-1111-4111-8111-111111111111', hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: PROJECT, quyen: ['GIAO_VIEC'] }], quyenCapRieng: [] },
      '/api/du-an': [{ id: PROJECT, code: 'DA-1', name: 'Cầu giả lập' }],
      '/api/don-vi': [],
      '/api/cong-viec/nguoi': [{ id: OTHER, hoTen: 'Nguyễn An', donViId: null, tenDonVi: 'Đội 1', capDuoi: true, cungDuAn: true }],
      'POST /api/cong-viec': { id: TASK, suKien: [] },
    });
    saveTaskPrefill('GIAO_VIEC', { ...PREFILL, duAnId: PROJECT, congViecTienDoId: TASK });
    render(<WorkAssignPage />);
    expect(await screen.findByText(/Việc giao sẽ gắn với công việc tiến độ này/)).toBeInTheDocument();
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('1.1 Thân trụ T1 (giả lập)');
    expect(screen.getByLabelText('Dự án')).toHaveValue(PROJECT);
    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Kiểm tra cốp pha thân trụ T1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Làm' }));
    fireEvent.change(screen.getByLabelText('Hạn'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Giao việc' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-viec')).toBe(true));
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body)).toMatchObject({
      tieuDe: 'Kiểm tra cốp pha thân trụ T1', duAnId: PROJECT, nguon: 'DOI_TUONG', lienKet: [{ loai: 'CONG_VIEC_TIEN_DO', ma: TASK, nhan: '1.1 Thân trụ T1 (giả lập)' }],
    });
  });

  it('thẻ chấm công (M13): chọn tổ thì có sẵn dòng phân bổ cả tổ cho công việc (hạng mục, dòng BOQ, công việc); bỏ gắn được; gửi congViecTienDoId', async () => {
    const ENGINEER = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'CHAM_CONG_LAP'] }], quyenCapRieng: [] };
    mockServer({
      '/api/toi': ENGINEER,
      '/api/to-doi': [{ id: 'c1', ma: 'TO-01', ten: 'Tổ sắt giả lập', loai: 'CUA_368', toTruongId: null, dangDung: true }],
      '/api/cong-nhan': [{ id: 'cn1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả' }],
      '/api/cau-hinh-cham-cong': { phutMotCong: 480 },
      '/api/may': [],
      '/api/du-an/p1/hang-muc': [{ id: 'h1', code: 'T1', name: 'Trụ T1', children: [] }],
      '/api/du-an/p1/hop-dong': [{ id: 'k0', number: 'HĐ-KHAC', direction: 'NHAN_THAU' }, { id: 'k1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }],
      '/api/hop-dong/k1/boq': { dong: [{ lineKey: 'b1', code: 'AF.61', description: 'Cốt thép trụ', unit: 'tấn' }] },
      '/api/hop-dong/k0/boq': { dong: [] },
    });
    saveTaskPrefill('THE_CHAM_CONG', { ...PREFILL, hangMucId: 'h1', dongBoqKeys: ['b1'], hopDongId: 'k1' });
    const queue = new TimesheetQueue(memoryStore());
    render(<TimesheetEditPage projectId="p1" syncKey={null} queue={queue} />);
    expect(await screen.findByText(/Dòng phân bổ, máy, khối lượng thêm mới được chọn sẵn/)).toBeInTheDocument();
    await screen.findByRole('option', { name: 'TO-01 – Tổ sắt giả lập' });
    fireEvent.change(screen.getByLabelText('Tổ đội'), { target: { value: 'c1' } });
    const row = await screen.findByRole('group', { name: 'Phân bổ 1' });
    await waitFor(() => expect(within(row).getByLabelText('Dòng BOQ')).toHaveValue('b1'));
    expect(within(row).getByLabelText('Hạng mục')).toHaveValue('h1');
    expect(within(row).getByText(/Gắn công việc tiến độ: 1\.1 Thân trụ T1/)).toBeInTheDocument();
    const saved = () => Object.values(queue.list('u1'))[0]!;
    await waitFor(() => expect(saved().noiDung.phanBo[0]).toMatchObject({ hangMucId: 'h1', dongBoqKey: 'b1', congViecTienDoId: 't2', congNhanIds: ['cn1'], phutThuong: 480 }));
    // Khối lượng thêm mới cũng chọn sẵn hạng mục, dòng BOQ.
    fireEvent.click(screen.getByRole('button', { name: 'Thêm khối lượng' }));
    const qty = screen.getByRole('group', { name: 'Khối lượng 1' });
    expect(within(qty).getByLabelText('Hạng mục')).toHaveValue('h1');
    expect(within(qty).getByLabelText('Dòng BOQ')).toHaveValue('b1');
    // Bỏ gắn công việc: người lập vẫn quyết định.
    fireEvent.click(within(row).getByRole('button', { name: 'Bỏ gắn công việc dòng 1' }));
    expect(within(row).queryByText(/Gắn công việc tiến độ/)).toBeNull();
    await waitFor(() => expect(saved().noiDung.phanBo[0]!.congViecTienDoId).toBe(''));
  });
});

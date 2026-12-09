// Việc M3-3 (docs/42 mục 5): màn hình nghiệm thu — danh sách yêu cầu và biên bản, lập biên bản (kéo khối lượng từ nhật ký),
// màn ký (PL-15: thiếu vai trò bắt buộc thì chưa "đã ký"; PL-16: ghi nhận hình thức ký kèm tệp), bảng lũy kế bốn cột,
// in biên bản theo mẫu cấu hình. Quyền và trạng thái do máy chủ quyết định; ở đây máy chủ là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { DEFAULT_PRINT_TEMPLATE, emptyForm, pullFromDiary, toRecordPayload, type AcceptanceRecord, type SuggestionRow } from '../../app/web/src/acceptance/model';
import { AcceptanceDetailPage } from '../../app/web/src/pages/AcceptanceDetailPage';
import { AcceptanceCreatePage, AcceptanceEditPage } from '../../app/web/src/pages/AcceptanceEditPage';
import { AcceptanceProjectPage } from '../../app/web/src/pages/AcceptanceProjectPage';
import { ProjectDetailPage } from '../../app/web/src/pages/ProjectsPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] });
const ENGINEER = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [role('KY_THUAT_HIEN_TRUONG', ['NGHIEM_THU_LAP'])], quyenCapRieng: [] };
const CHIEF = { id: 'u2', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [role('CHI_HUY_TRUONG', ['NGHIEM_THU_KY', 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', 'NGHIEM_THU_CAU_HINH_SUA'])], quyenCapRieng: [] };
const VIEWER = { id: 'u3', hoTen: 'Kế toán giả lập', vaiTro: [role('KE_TOAN', [])], quyenCapRieng: [] };

const SETTING = {
  vaiTroKy: { NOI_BO: ['CHI_HUY_TRUONG'], CONG_VIEC: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], GIAI_DOAN: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], HOAN_THANH: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] },
  noiBoDatTruoc: false, canCu: null, laMacDinh: true, trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  vaiTroCoThe: [{ ma: 'CHI_HUY_TRUONG', ten: 'chỉ huy trưởng', coTaiKhoan: true }, { ma: 'TU_VAN_GIAM_SAT', ten: 'tư vấn giám sát', coTaiKhoan: false }, { ma: 'CHU_DAU_TU', ten: 'chủ đầu tư', coTaiKhoan: false }],
  ghiChuPhapLy: 'Phần mềm chỉ ghi nhận hình thức ký; không tự khẳng định giá trị pháp lý của chữ ký (PL-16, chưa đối chiếu).',
};

const SUGGESTIONS: { denNgay: string; phienBan: { number: string }; dong: SuggestionRow[] } = {
  denNgay: '2026-10-31', phienBan: { number: 'HĐ-GL-01' },
  dong: [
    { lineKey: 'k1', maHieu: 'AF.11213', noiDung: 'Bê tông thân trụ', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNhatKy: '150.0000', luyKeNghiemThu: '120.0000', dangNghiemThu: '0.0000', goiY: '30.0000' },
    { lineKey: 'k2', maHieu: 'AF.11214', noiDung: 'Bê tông bệ trụ', donVi: 'm3', khoiLuongHopDong: '300.0000', luyKeNhatKy: '20.5000', luyKeNghiemThu: '25.0000', dangNghiemThu: '0.0000', goiY: '0.0000' },
  ],
};

const LISTS = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/hop-dong/c1': { id: 'c1', number: 'HĐ-GL-01' },
  '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T2', name: 'Trụ T2', children: [] }],
  '/api/hop-dong/c1/boq': { dong: [{ lineKey: 'k1', code: 'AF.11213', description: 'Bê tông thân trụ', unit: 'm3' }, { lineKey: 'k2', code: 'AF.11214', description: 'Bê tông bệ trụ', unit: 'm3' }] },
  '/api/hop-dong/c1/nghiem-thu/goi-y': SUGGESTIONS,
  '/api/du-an/p1/nghiem-thu/cau-hinh': SETTING,
  '/api/tep': [],
};

function record(change: Partial<AcceptanceRecord> = {}): AcceptanceRecord {
  return {
    id: 'r1', projectId: 'p1', contractId: 'c1', requestId: null, type: 'CONG_VIEC', number: 'BB-GL-01', date: '2026-10-10T00:00:00.000Z', wbsNodeId: 'w1', location: 'Thân trụ',
    basisDrawings: 'BV-T2-01 (giả lập)', basisStandards: null, basisTests: 'Phiếu nén mẫu giả lập', basisMaterialCerts: null, diaryIds: [], internalRecordId: null,
    conclusion: 'DAT', defects: null, defectsDueDate: null, status: 'NHAP', authorId: 'u1', nguoiLap: 'Kỹ thuật giả lập', round: 0, submittedAt: null, signedAt: null, cancelReason: null,
    version: 1, previousVersionId: null, revisionReason: null, reacceptsId: null, signedHash: null,
    lines: [{ id: 'l1', boqLineKey: 'k1', quantity: '30', note: null, maHieu: 'AF.11213', noiDung: 'Bê tông thân trụ', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '150.0000', vuotNhatKy: false, choPhatSinh: false }],
    signatures: [], tinhVaoLuyKe: false, canhBao: [], vaiTroKyBatBuoc: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], conThieuChuKy: [], phienBanMoi: [], biThayTheBoiId: null, nghiemThuLai: [], banDaKyNguyenVen: null,
    ghiChuPhapLy: SETTING.ghiChuPhapLy,
    ...change,
  };
}
const chiefSignature = { id: 's1', round: 1, role: 'CHI_HUY_TRUONG', decision: 'KY' as const, form: 'DUYET_NOI_BO', signerName: 'Chỉ huy trưởng giả lập', onBehalf: false, attachmentId: null, comment: null, at: '2026-10-10T03:00:00.000Z' };
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

beforeEach(() => {
  setToken('ma-thong-bao-gia-lap');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M3-3: định tuyến và hàm thuần của màn hình nghiệm thu', () => {
  it('đường dẫn: nghiệm thu theo dự án, lập biên bản (từ yêu cầu), chi tiết, sửa', () => {
    expect(parseRoute('#/du-an/p1/nghiem-thu')).toEqual({ page: 'nghiem-thu-du-an', id: 'p1', tab: 'bien-ban' });
    expect(parseRoute('#/du-an/p1/nghiem-thu/luy-ke')).toEqual({ page: 'nghiem-thu-du-an', id: 'p1', tab: 'luy-ke' });
    expect(parseRoute('#/du-an/p1/nghiem-thu/lap')).toEqual({ page: 'lap-nghiem-thu', id: 'p1', requestId: null });
    expect(parseRoute('#/du-an/p1/nghiem-thu/lap/q1')).toEqual({ page: 'lap-nghiem-thu', id: 'p1', requestId: 'q1' });
    expect(parseRoute('#/nghiem-thu/r1')).toEqual({ page: 'nghiem-thu', id: 'r1' });
    expect(parseRoute('#/nghiem-thu/r1/sua')).toEqual({ page: 'sua-nghiem-thu', id: 'r1' });
    expect(parseRoute('#/du-an/p1/nhat-ky')).toMatchObject({ page: 'nhat-ky-du-an' }); // đường dẫn cũ không đổi
  });

  it('kéo khối lượng từ nhật ký: chỉ thêm dòng còn khối lượng chưa nghiệm thu, không ghi đè dòng đã nhập tay', () => {
    expect(pullFromDiary([], SUGGESTIONS.dong)).toEqual({ dong: [{ dongBoqKey: 'k1', khoiLuong: '30', ghiChu: '' }], them: 1 });
    const typed = [{ dongBoqKey: 'k1', khoiLuong: '12,5', ghiChu: 'đợt 1' }, { dongBoqKey: '', khoiLuong: '', ghiChu: '' }];
    expect(pullFromDiary(typed, SUGGESTIONS.dong)).toEqual({ dong: [typed[0]], them: 0 });
  });

  it('dữ liệu gửi máy chủ: khối lượng là chuỗi thập phân, không có đơn giá; báo lỗi tiếng Việt khi thiếu hoặc sai', () => {
    const form = { ...emptyForm('2026-10-10'), hopDongId: 'c1', so: ' BB-01 ', ketLuan: 'DAT', viTri: 'Trụ T2', dong: [{ dongBoqKey: 'k1', khoiLuong: '1.250,5', ghiChu: '' }, { dongBoqKey: '', khoiLuong: '', ghiChu: '' }] };
    const payload = toRecordPayload(form, true);
    expect(payload).toMatchObject({ hopDongId: 'c1', so: 'BB-01', ngay: '2026-10-10', loai: 'CONG_VIEC', ketLuan: 'DAT', dong: [{ dongBoqKey: 'k1', khoiLuong: '1250.5', ghiChu: null }] });
    expect(JSON.stringify(payload)).not.toMatch(/donGia|unitPrice|amount/);
    expect(toRecordPayload(form, false)).not.toHaveProperty('hopDongId');
    expect(() => toRecordPayload({ ...form, so: '' }, true)).toThrow('Hãy nhập số biên bản.');
    expect(() => toRecordPayload({ ...form, dong: [{ dongBoqKey: 'k1', khoiLuong: '0', ghiChu: '' }] }, true)).toThrow('khối lượng nghiệm thu phải lớn hơn 0');
    expect(() => toRecordPayload({ ...form, dong: [{ dongBoqKey: '', khoiLuong: '5', ghiChu: '' }] }, true)).toThrow('hãy chọn dòng BOQ');
    expect(() => toRecordPayload({ ...form, dong: [{ dongBoqKey: 'k1', khoiLuong: '5', ghiChu: '' }, { dongBoqKey: 'k1', khoiLuong: '6', ghiChu: '' }] }, true)).toThrow('Mỗi dòng BOQ chỉ ghi một lần');
    expect(() => toRecordPayload({ ...form, ketLuan: 'KHONG_DAT' }, true)).toThrow('cần ghi tồn tại cần sửa');
    // Biên bản nội bộ không lấy biên bản nội bộ khác làm căn cứ.
    expect((toRecordPayload({ ...form, loai: 'NOI_BO', bienBanNoiBoId: 'r9' }, true).canCu as { bienBanNoiBoId: unknown }).bienBanNoiBoId).toBeNull();
  });
});

describe('M3-3: danh sách theo dự án', () => {
  it('trang dự án có lối vào Nghiệm thu', async () => {
    mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', bidPackages: [] }, '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/nhan-su': [], '/api/du-an/p1/bao-cao': { tongGiaTri368: '0' } });
    render(<ProjectDetailPage id="p1" />);
    expect(await screen.findByRole('link', { name: 'Nghiệm thu' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu');
  });

  it('danh sách biên bản: số, loại, kết luận, trạng thái, đánh dấu phiên bản và nghiệm thu lại; lọc theo trạng thái; người không có quyền lập không thấy nút lập', async () => {
    const rows = [
      { id: 'r1', number: 'BB-GL-01', version: 2, type: 'CONG_VIEC', date: '2026-10-10T00:00:00.000Z', location: 'Thân trụ', status: 'DA_KY', conclusion: 'DAT', contractId: 'c1', reacceptsId: null, soDong: 1 },
      { id: 'r2', number: 'BB-GL-02', version: 1, type: 'NOI_BO', date: '2026-10-12T00:00:00.000Z', location: null, status: 'CHO_KY', conclusion: 'KHONG_DAT', contractId: 'c1', reacceptsId: 'r0', soDong: 2 },
    ];
    const { calls } = mockServer({ ...LISTS, '/api/toi': VIEWER, '/api/du-an/p1/nghiem-thu/bien-ban': rows });
    render(<AcceptanceProjectPage projectId="p1" tab="bien-ban" />);
    const table = await screen.findByRole('table', { name: 'Biên bản nghiệm thu' });
    const first = within(table).getByText('BB-GL-01').closest('tr')!;
    expect(within(first).getByRole('link', { name: 'BB-GL-01' })).toHaveAttribute('href', '#/nghiem-thu/r1');
    expect(first).toHaveTextContent('phiên bản 2');
    expect(first).toHaveTextContent('Nghiệm thu công việc');
    expect(first).toHaveTextContent('HĐ-GL-01');
    expect(first).toHaveTextContent('Đã ký');
    const second = within(table).getByText('BB-GL-02').closest('tr')!;
    expect(second).toHaveTextContent('nghiệm thu lại');
    expect(second).toHaveTextContent('Không đạt');
    expect(second).toHaveTextContent('Chờ ký');
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Lập biên bản nghiệm thu' })).not.toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'CHO_KY' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an/p1/nghiem-thu/bien-ban?trangThai=CHO_KY')).toBe(true));
  });

  it('yêu cầu nghiệm thu: lập yêu cầu phải có hạng mục hoặc vị trí; yêu cầu chờ nghiệm thu có nút lập biên bản; yêu cầu đã hủy hiện lý do', async () => {
    const requests = [
      { id: 'q1', contractId: 'c1', type: 'GIAI_DOAN', wbsNodeId: 'w1', location: 'Thân trụ', requestedDate: '2026-10-08T00:00:00.000Z', appointmentDate: '2026-10-10T00:00:00.000Z', requestedById: 'u1', note: null, cancelReason: null, trangThai: 'CHO_NGHIEM_THU', records: [] },
      { id: 'q2', contractId: 'c1', type: 'CONG_VIEC', wbsNodeId: null, location: 'Mố M1', requestedDate: '2026-10-05T00:00:00.000Z', appointmentDate: null, requestedById: 'u9', note: null, cancelReason: 'Chưa đủ điều kiện', trangThai: 'HUY', records: [] },
      { id: 'q3', contractId: 'c1', type: 'CONG_VIEC', wbsNodeId: null, location: 'Trụ T1', requestedDate: '2026-10-01T00:00:00.000Z', appointmentDate: null, requestedById: 'u1', note: null, cancelReason: null, trangThai: 'DA_LAP_BIEN_BAN', records: [{ id: 'r1', number: 'BB-GL-01', status: 'DA_KY' }] },
    ];
    const { calls } = mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/du-an/p1/nghiem-thu/yeu-cau': requests, 'POST /api/du-an/p1/nghiem-thu/yeu-cau': { id: 'q4' } });
    render(<AcceptanceProjectPage projectId="p1" tab="yeu-cau" />);
    const table = await screen.findByRole('table', { name: 'Yêu cầu nghiệm thu' });
    const waiting = within(table).getByText(/Trụ T2 · Thân trụ/).closest('tr')!;
    expect(waiting).toHaveTextContent('Nghiệm thu giai đoạn');
    expect(await within(waiting).findByRole('link', { name: 'Lập biên bản' })).toHaveAttribute('href', '#/du-an/p1/nghiem-thu/lap/q1');
    expect(within(waiting).getByRole('button', { name: 'Hủy yêu cầu' })).toBeInTheDocument();
    const cancelled = within(table).getByText('Mố M1').closest('tr')!;
    expect(cancelled).toHaveTextContent('Lý do hủy: Chưa đủ điều kiện');
    expect(within(cancelled).queryByRole('link', { name: 'Lập biên bản' })).not.toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Biên bản BB-GL-01' })).toHaveAttribute('href', '#/nghiem-thu/r1');

    fireEvent.click(screen.getByRole('button', { name: 'Lập yêu cầu nghiệm thu' }));
    const form = screen.getByRole('form', { name: 'Lập yêu cầu nghiệm thu' });
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu yêu cầu' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Cần chỉ rõ đối tượng nghiệm thu');
    fireEvent.change(within(form).getByLabelText('Vị trí'), { target: { value: 'Trụ T3' } });
    fireEvent.change(within(form).getByLabelText('Ngày đề nghị'), { target: { value: '2026-10-20' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu yêu cầu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'POST')!.body)).toEqual({ hopDongId: 'c1', loai: 'CONG_VIEC', hangMucId: null, viTri: 'Trụ T3', ngayDeNghi: '2026-10-20', ngayHen: null, ghiChu: null });
  });

  it('bảng lũy kế bốn cột hợp đồng – nhật ký – nghiệm thu – thanh toán theo dòng BOQ, không có đơn giá; nghiệm thu vượt nhật ký thì đánh dấu', async () => {
    mockServer({ ...LISTS, '/api/toi': VIEWER });
    render(<AcceptanceProjectPage projectId="p1" tab="luy-ke" />);
    const table = await screen.findByRole('table', { name: 'Lũy kế hợp đồng, nhật ký, nghiệm thu, thanh toán' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mã hiệu', 'Nội dung', 'Đơn vị', 'Hợp đồng', 'Nhật ký đã xác nhận', 'Đã nghiệm thu', 'Đang nghiệm thu', 'Đã làm chưa nghiệm thu', 'Thanh toán']);
    const a = within(table).getByText('Bê tông thân trụ').closest('tr')!;
    expect(within(a).getAllByRole('cell').map((c) => c.textContent)).toEqual(['AF.11213', 'Bê tông thân trụ', 'm3', '800', '150', '120', '0', '30', 'chưa có']);
    const b = within(table).getByText(/Bê tông bệ trụ/).closest('tr')!;
    expect(b).toHaveTextContent('Nghiệm thu vượt nhật ký'); // 25 đã nghiệm thu > 20,5 nhật ký
    expect(b).toHaveClass('ui-dong-loi');
    expect(a).not.toHaveClass('ui-dong-loi');
    expect(screen.getByText(/Thanh toán: chưa có số liệu/)).toBeInTheDocument();
    expect(table.textContent).not.toMatch(/đơn giá|thành tiền/i);
  });

  it('PL-15: cấu hình thành phần ký ghi rõ mặc định chưa đối chiếu; người có quyền sửa và lưu; người khác chỉ xem', async () => {
    const { calls } = mockServer({ ...LISTS, '/api/toi': CHIEF, 'PUT /api/du-an/p1/nghiem-thu/cau-hinh': SETTING });
    const view = render(<AcceptanceProjectPage projectId="p1" tab="cau-hinh" />);
    expect(await screen.findByText(/chưa đối chiếu văn bản gốc/)).toBeInTheDocument();
    expect(screen.getByText(/CHUA-DOI-CHIEU, PL-15/)).toBeInTheDocument();
    expect(screen.getAllByText('chưa có tài khoản — ghi nhận theo tệp')).toHaveLength(2);
    expect(screen.getByLabelText('Nghiệm thu công việc: Tư vấn giám sát')).toBeChecked();
    expect(screen.getByLabelText('Nghiệm thu công việc: Chủ đầu tư')).not.toBeChecked();
    // Bỏ hết vai trò của một loại thì không lưu được.
    fireEvent.click(screen.getByLabelText('Nghiệm thu nội bộ: Chỉ huy trưởng'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nghiệm thu nội bộ: cần ít nhất một vai trò ký bắt buộc.');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.click(screen.getByLabelText('Nghiệm thu nội bộ: Chỉ huy trưởng'));
    fireEvent.click(screen.getByLabelText('Nghiệm thu công việc: Chủ đầu tư'));
    fireEvent.click(screen.getByLabelText(/Nghiệm thu nội bộ phải đạt trước/));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ vaiTroKy: { ...SETTING.vaiTroKy, CONG_VIEC: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] }, noiBoDatTruoc: true, canCu: null });
    view.unmount();

    mockServer({ ...LISTS, '/api/toi': ENGINEER });
    render(<AcceptanceProjectPage projectId="p1" tab="cau-hinh" />);
    expect(await screen.findByText('Bạn chỉ xem được cấu hình này.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nghiệm thu công việc: Tư vấn giám sát')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Lưu cấu hình' })).not.toBeInTheDocument();
  });
});

describe('M3-3: lập và sửa biên bản', () => {
  it('lập biên bản từ yêu cầu: điền sẵn loại, hạng mục, vị trí; kéo khối lượng từ nhật ký; lưu rồi mở trang chi tiết', async () => {
    const requests = [{ id: 'q1', contractId: 'c1', type: 'GIAI_DOAN', wbsNodeId: 'w1', location: 'Thân trụ', trangThai: 'CHO_NGHIEM_THU' }];
    const { calls } = mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/du-an/p1/nghiem-thu/yeu-cau': requests, '/api/du-an/p1/nghiem-thu/bien-ban': [], 'POST /api/du-an/p1/nghiem-thu/bien-ban': { id: 'r-moi' } });
    render(<AcceptanceCreatePage projectId="p1" requestId="q1" />);
    const form = await screen.findByRole('form', { name: 'Biên bản nghiệm thu' });
    expect(within(form).getByLabelText('Loại nghiệm thu')).toHaveValue('GIAI_DOAN');
    expect(within(form).getByLabelText('Vị trí')).toHaveValue('Thân trụ');
    await waitFor(() => expect(within(form).getByLabelText('Hạng mục')).toHaveValue('w1'));
    expect(within(form).getByText('Chưa có dòng khối lượng.')).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText('Ngày nghiệm thu'), { target: { value: '2026-10-10' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Kéo khối lượng từ nhật ký' }));
    expect(await within(form).findByRole('status')).toHaveTextContent('Đã thêm 1 dòng từ nhật ký đã xác nhận chưa nghiệm thu');
    expect(calls.some((c) => c.url === '/api/hop-dong/c1/nghiem-thu/goi-y?denNgay=2026-10-10')).toBe(true);
    await waitFor(() => expect(within(form).getByLabelText('Dòng BOQ 1')).toHaveValue('k1'));
    expect(within(form).getByLabelText('Khối lượng 1')).toHaveValue('30');
    // Kéo lần nữa không thêm trùng.
    fireEvent.click(within(form).getByRole('button', { name: 'Kéo khối lượng từ nhật ký' }));
    await waitFor(() => expect(within(form).getByRole('status')).toHaveTextContent('Không còn khối lượng nào'));
    expect(within(form).queryByLabelText('Dòng BOQ 2')).not.toBeInTheDocument();

    // Thiếu số biên bản: báo lỗi, không gọi máy chủ.
    fireEvent.change(within(form).getByLabelText('Khối lượng 1'), { target: { value: '28,5' } });
    fireEvent.change(within(form).getByLabelText('Kết luận'), { target: { value: 'DAT' } });
    fireEvent.submit(form);
    expect(await within(form).findByRole('alert')).toHaveTextContent('Hãy nhập số biên bản.');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(within(form).getByLabelText('Số biên bản'), { target: { value: 'BB-GL-09' } });
    fireEvent.submit(form);
    await waitFor(() => expect(window.location.hash).toBe('#/nghiem-thu/r-moi'));
    expect(jsonOf(calls.find((c) => c.method === 'POST')!.body)).toMatchObject({
      hopDongId: 'c1', yeuCauId: 'q1', loai: 'GIAI_DOAN', so: 'BB-GL-09', ngay: '2026-10-10', hangMucId: 'w1', viTri: 'Thân trụ', ketLuan: 'DAT', dong: [{ dongBoqKey: 'k1', khoiLuong: '28.5', ghiChu: null }],
    });
  });

  it('sửa biên bản nháp: nạp lại nội dung, gửi PUT; phiên bản mới của biên bản đã ký giữ nguyên số; biên bản đã ký thì không cho sửa đè', async () => {
    const draft = record({ version: 2, previousVersionId: 'r0', revisionReason: 'Đo lại', lines: [{ ...record().lines[0], quantity: '12.5000' }] });
    const { calls } = mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/nghiem-thu/bien-ban/r1': draft, '/api/du-an/p1/nghiem-thu/bien-ban': [], 'PUT /api/nghiem-thu/bien-ban/r1': { id: 'r1' } });
    const view = render(<AcceptanceEditPage id="r1" />);
    const form = await screen.findByRole('form', { name: 'Biên bản nghiệm thu' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sửa biên bản nghiệm thu BB-GL-01 (phiên bản 2)');
    expect(within(form).getByLabelText('Số biên bản')).toBeDisabled();
    expect(within(form).getByLabelText('Hợp đồng')).toBeDisabled();
    expect(within(form).getByLabelText('Khối lượng 1')).toHaveValue('12,5');
    expect(within(form).getByLabelText('Bản vẽ')).toHaveValue('BV-T2-01 (giả lập)');
    fireEvent.change(within(form).getByLabelText('Khối lượng 1'), { target: { value: '11' } });
    fireEvent.submit(form);
    await waitFor(() => expect(window.location.hash).toBe('#/nghiem-thu/r1'));
    const sent = jsonOf(calls.find((c) => c.method === 'PUT')!.body);
    expect(sent).toMatchObject({ so: 'BB-GL-01', dong: [{ dongBoqKey: 'k1', khoiLuong: '11' }] });
    expect(sent).not.toHaveProperty('hopDongId');
    view.unmount();

    mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/nghiem-thu/bien-ban/r1': record({ status: 'DA_KY' }) });
    render(<AcceptanceEditPage id="r1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('không sửa đè được');
    expect(screen.queryByRole('form', { name: 'Biên bản nghiệm thu' })).not.toBeInTheDocument();
  });
});

describe('M3-3: chi tiết biên bản và màn ký', () => {
  it('người lập với biên bản nháp: sửa, trình ký, xóa nháp; hiện cảnh báo lũy kế của máy chủ; biên bản không có đơn giá', async () => {
    const warning = 'Dòng BOQ "Bê tông thân trụ": lũy kế nghiệm thu 151.0000 vượt lũy kế nhật ký đã xác nhận 150.0000.';
    let current = record({ canhBao: [warning], lines: [{ ...record().lines[0], vuotNhatKy: true }] });
    const { calls } = mockServer({
      ...LISTS, '/api/toi': ENGINEER,
      '/api/nghiem-thu/bien-ban/r1': () => ({ body: current }),
      'POST /api/nghiem-thu/bien-ban/r1/trinh-ky': () => {
        current = { ...current, status: 'CHO_KY', round: 1, conThieuChuKy: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] };
        return { status: 201, body: current };
      },
    });
    const { container } = render(<AcceptanceDetailPage id="r1" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Biên bản nghiệm thu BB-GL-01 Nháp');
    expect(screen.getByText(warning)).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Khối lượng nghiệm thu' })).getByText('Vượt nhật ký')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Sửa biên bản' })).toHaveAttribute('href', '#/nghiem-thu/r1/sua');
    expect(screen.getByRole('button', { name: 'Xóa nháp' })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/đơn giá|thành tiền/i);

    fireEvent.click(screen.getByRole('button', { name: 'Trình ký' }));
    expect(await screen.findByText('Còn thiếu chữ ký của: chỉ huy trưởng, tư vấn giám sát. Đủ các vai trò này biên bản mới thành "đã ký".')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/nghiem-thu/bien-ban/r1/trinh-ky')).toBe(true);
    // Người lập không ký biên bản của mình: không có khung ký, không còn nút sửa.
    expect(screen.getByText(/Bạn là người lập nên không ký biên bản này/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ký biên bản' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sửa biên bản' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hủy biên bản' })).toBeInTheDocument();
  });

  it('PL-15 (TC-PL-012) trên màn ký: chỉ huy trưởng duyệt nội bộ xong vẫn "chờ ký" vì còn thiếu tư vấn giám sát; ghi nhận chữ ký bên ngoài phải có họ tên và tệp (PL-16)', async () => {
    let current = record({ status: 'CHO_KY', round: 1, conThieuChuKy: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] });
    const { calls } = mockServer({
      ...LISTS, '/api/toi': CHIEF,
      '/api/nghiem-thu/bien-ban/r1': () => ({ body: current }),
      'POST /api/tep': { id: 'tep-1' },
      'POST /api/nghiem-thu/bien-ban/r1/ky': (init: RequestInit | undefined) => {
        const sent = jsonOf(init?.body);
        if (sent.vaiTro === 'TU_VAN_GIAM_SAT') {
          current = { ...current, status: 'DA_KY', conThieuChuKy: [], tinhVaoLuyKe: true, banDaKyNguyenVen: true, signedHash: 'a'.repeat(64),
            signatures: [...current.signatures, { id: 's2', round: 1, role: 'TU_VAN_GIAM_SAT', decision: 'KY', form: 'BAN_GIAY_QUET', signerName: 'Giám sát giả lập', onBehalf: true, attachmentId: 'tep-1', comment: null, at: '2026-10-10T04:00:00.000Z' }] };
        } else {
          current = { ...current, conThieuChuKy: ['TU_VAN_GIAM_SAT'], signatures: [chiefSignature] };
        }
        return { status: 201, body: current };
      },
    });
    render(<AcceptanceDetailPage id="r1" />);
    const panel = await screen.findByRole('group', { name: 'Ký biên bản' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chờ ký');
    expect(within(panel).getByText(/không phải chữ ký điện tử có giá trị pháp lý/)).toBeInTheDocument();

    fireEvent.change(within(panel).getByLabelText('Ý kiến (bắt buộc khi trả lại)'), { target: { value: 'Đồng ý nghiệm thu' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Duyệt nội bộ và ký' }));
    // Mới có 1/2 vai trò bắt buộc → vẫn chờ ký.
    expect(await screen.findByText('Còn thiếu chữ ký của: tư vấn giám sát. Đủ các vai trò này biên bản mới thành "đã ký".')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chờ ký');
    expect(jsonOf(calls.find((c) => c.url.endsWith('/ky'))!.body)).toEqual({ hinhThuc: 'DUYET_NOI_BO', yKien: 'Đồng ý nghiệm thu' });
    const roles = screen.getByRole('list', { name: 'Thành phần ký' });
    expect(within(roles).getByText(/Chỉ huy trưởng giả lập — Duyệt nội bộ lúc 10\/10\/2026 10:00/)).toBeInTheDocument();
    expect(within(roles).getByText('chưa ký')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Duyệt nội bộ và ký' })).not.toBeInTheDocument());

    // Ghi nhận chữ ký tư vấn giám sát: thiếu họ tên, thiếu tệp thì không gửi.
    const outside = screen.getByRole('group', { name: 'Ghi nhận chữ ký của tư vấn giám sát' });
    const signOutside = within(outside).getByRole('button', { name: 'Ghi nhận chữ ký của tư vấn giám sát' });
    fireEvent.click(signOutside);
    expect(await within(outside).findByRole('alert')).toHaveTextContent('Cần ghi họ tên người ký.');
    fireEvent.change(within(outside).getByLabelText('Họ tên người ký (tư vấn giám sát)'), { target: { value: 'Giám sát giả lập' } });
    fireEvent.click(signOutside);
    expect(await within(outside).findByRole('alert')).toHaveTextContent('Cần đính kèm tệp biên bản đã ký');
    expect(calls.filter((c) => c.url.endsWith('/ky'))).toHaveLength(1);
    expect(within(outside).getByLabelText('Hình thức ký (tư vấn giám sát)')).toHaveValue('BAN_GIAY_QUET');
    expect(within(outside).queryByRole('option', { name: 'Duyệt nội bộ' })).not.toBeInTheDocument();

    fireEvent.change(within(outside).getByLabelText('Tệp biên bản đã ký (tư vấn giám sát)'), { target: { files: [new File(['ban-quet-gia-lap'], 'bien-ban-da-ky.pdf')] } });
    fireEvent.click(signOutside);
    // Đủ vai trò bắt buộc → đã ký.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Đã ký'));
    const upload = calls.find((c) => c.method === 'POST' && c.url === '/api/tep')!;
    expect((upload.body as FormData).get('doiTuong')).toBe('AcceptanceRecord');
    expect((upload.body as FormData).get('doiTuongId')).toBe('r1');
    expect(jsonOf(calls.filter((c) => c.url.endsWith('/ky'))[1].body)).toEqual({ vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Giám sát giả lập', tepDinhKemId: 'tep-1', yKien: null });
    expect(screen.getByRole('status')).toHaveTextContent('được tính vào lũy kế nghiệm thu');
    expect(screen.getByRole('status')).toHaveTextContent('Bản đã ký còn nguyên vẹn (mã băm aaaaaaaaaaaa…)');
    expect(within(screen.getByRole('list', { name: 'Thành phần ký' })).getByText(/Giám sát giả lập — Bản giấy quét/)).toHaveTextContent('ghi nhận theo tệp đính kèm');
    expect(screen.queryByRole('group', { name: 'Ký biên bản' })).not.toBeInTheDocument();
  });

  it('trả lại phải có ý kiến; người chỉ xem không có khung ký', async () => {
    const waiting = record({ status: 'CHO_KY', round: 1, conThieuChuKy: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] });
    const { calls } = mockServer({ ...LISTS, '/api/toi': CHIEF, '/api/nghiem-thu/bien-ban/r1': waiting, 'POST /api/nghiem-thu/bien-ban/r1/tra-lai': { ...waiting, status: 'NHAP' } });
    const view = render(<AcceptanceDetailPage id="r1" />);
    const panel = await screen.findByRole('group', { name: 'Ký biên bản' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Trả lại' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Trả lại thì cần ghi ý kiến để người lập sửa.');
    expect(calls.some((c) => c.url.endsWith('/tra-lai'))).toBe(false);
    fireEvent.change(within(panel).getByLabelText('Ý kiến (bắt buộc khi trả lại)'), { target: { value: 'Khối lượng chưa khớp bản vẽ' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/tra-lai'))).toBe(true));
    expect(jsonOf(calls.find((c) => c.url.endsWith('/tra-lai'))!.body)).toEqual({ yKien: 'Khối lượng chưa khớp bản vẽ' });
    view.unmount();

    mockServer({ ...LISTS, '/api/toi': VIEWER, '/api/nghiem-thu/bien-ban/r1': waiting });
    render(<AcceptanceDetailPage id="r1" />);
    expect(await screen.findByText(/Còn thiếu chữ ký của/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Ký biên bản' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Trình ký' })).not.toBeInTheDocument();
  });

  it('PL-16 (TC-PL-014) trên màn hình: biên bản đã ký không có nút sửa, chỉ lập phiên bản mới có lý do; bản bị thay thế ghi rõ và giữ làm chứng cứ', async () => {
    const signed = record({ status: 'DA_KY', round: 1, signatures: [chiefSignature], tinhVaoLuyKe: true, banDaKyNguyenVen: true, signedHash: 'b'.repeat(64) });
    const { calls } = mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/nghiem-thu/bien-ban/r1': signed, 'POST /api/nghiem-thu/bien-ban/r1/phien-ban-moi': { id: 'r2' } });
    const view = render(<AcceptanceDetailPage id="r1" />);
    const box = await screen.findByRole('group', { name: 'Lập phiên bản mới' });
    expect(screen.queryByRole('link', { name: 'Sửa biên bản' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Nghiệm thu lại' })).not.toBeInTheDocument(); // biên bản đạt
    fireEvent.click(within(box).getByRole('button', { name: 'Lập phiên bản mới' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Cần ghi lý do sửa.');
    fireEvent.change(within(box).getByLabelText('Lý do sửa'), { target: { value: 'Đo lại khối lượng thực tế' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Lập phiên bản mới' }));
    await waitFor(() => expect(window.location.hash).toBe('#/nghiem-thu/r2/sua'));
    expect(jsonOf(calls.find((c) => c.url.endsWith('/phien-ban-moi'))!.body)).toEqual({ lyDo: 'Đo lại khối lượng thực tế' });
    view.unmount();

    mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/nghiem-thu/bien-ban/r1': { ...signed, tinhVaoLuyKe: false, biThayTheBoiId: 'r2', phienBanMoi: [{ id: 'r2', version: 2, status: 'DA_KY' }] } });
    render(<AcceptanceDetailPage id="r1" />);
    expect(await screen.findByText(/giữ nguyên làm chứng cứ và không còn tính vào lũy kế/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'phiên bản mới đã ký' })).toHaveAttribute('href', '#/nghiem-thu/r2');
    expect(screen.getByRole('status')).toHaveTextContent('KHÔNG tính vào lũy kế nghiệm thu');
    expect(screen.queryByRole('group', { name: 'Lập phiên bản mới' })).not.toBeInTheDocument();
  });

  it('M3 bài 2 trên màn hình: biên bản đã ký không đạt có nút nghiệm thu lại; biên bản nghiệm thu lại chỉ về biên bản không đạt', async () => {
    const failed = record({ status: 'DA_KY', round: 1, conclusion: 'KHONG_DAT', defects: 'Bê tông rỗ', defectsDueDate: '2026-10-20T00:00:00.000Z', signatures: [chiefSignature], banDaKyNguyenVen: true, signedHash: 'c'.repeat(64) });
    const { calls } = mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/nghiem-thu/bien-ban/r1': failed, 'POST /api/nghiem-thu/bien-ban/r1/nghiem-thu-lai': { id: 'r3' } });
    const view = render(<AcceptanceDetailPage id="r1" />);
    const box = await screen.findByRole('group', { name: 'Nghiệm thu lại' });
    expect(screen.getByText(/Bê tông rỗ — hạn 20\/10\/2026/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('KHÔNG tính vào lũy kế nghiệm thu');
    fireEvent.click(within(box).getByRole('button', { name: 'Lập biên bản nghiệm thu lại' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Cần nhập số biên bản nghiệm thu lại.');
    fireEvent.change(within(box).getByLabelText('Số biên bản nghiệm thu lại'), { target: { value: 'BB-GL-01-L2' } });
    fireEvent.change(within(box).getByLabelText('Ngày nghiệm thu lại'), { target: { value: '2026-10-21' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Lập biên bản nghiệm thu lại' }));
    await waitFor(() => expect(window.location.hash).toBe('#/nghiem-thu/r3/sua'));
    expect(jsonOf(calls.find((c) => c.url.endsWith('/nghiem-thu-lai'))!.body)).toEqual({ so: 'BB-GL-01-L2', ngay: '2026-10-21' });
    view.unmount();

    mockServer({ ...LISTS, '/api/toi': ENGINEER, '/api/nghiem-thu/bien-ban/r3': record({ id: 'r3', number: 'BB-GL-01-L2', reacceptsId: 'r1', conclusion: null }), '/api/nghiem-thu/bien-ban/r1': { ...failed, nghiemThuLai: [{ id: 'r3', number: 'BB-GL-01-L2', status: 'NHAP', conclusion: null }] } });
    const again = render(<AcceptanceDetailPage id="r3" />);
    expect(await screen.findByRole('link', { name: 'biên bản không đạt' })).toHaveAttribute('href', '#/nghiem-thu/r1');
    again.unmount();
    render(<AcceptanceDetailPage id="r1" />);
    expect(await screen.findByRole('link', { name: 'BB-GL-01-L2' })).toHaveAttribute('href', '#/nghiem-thu/r3');
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Nghiệm thu lại' })).not.toBeInTheDocument());
  });

  it('in biên bản theo mẫu cấu hình: tiêu đề theo loại, thứ tự và các phần theo cấu hình, ô ký theo thành phần ký của dự án, ghi rõ chưa đối chiếu mẫu nhà nước', async () => {
    const signed = record({ status: 'DA_KY', round: 1, signatures: [chiefSignature], banDaKyNguyenVen: true, signedHash: 'd'.repeat(64) });
    mockServer({ ...LISTS, '/api/toi': VIEWER, '/api/nghiem-thu/bien-ban/r1': signed });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const first = render(<AcceptanceDetailPage id="r1" />);
    expect(await screen.findByText('BIÊN BẢN NGHIỆM THU CÔNG VIỆC XÂY DỰNG')).toBeInTheDocument();
    expect(screen.getByText(/chưa đối chiếu với mẫu nhà nước \(CHUA-DOI-CHIEU\)/)).toHaveClass('ui-chi-in');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings[0]).toBe('Chữ ký số (PL-16)');
    expect(headings.slice(1, 5)).toEqual(['Căn cứ nghiệm thu', 'Khối lượng nghiệm thu đợt này', 'Kết luận', 'Thành phần ký']);
    expect(screen.getByRole('heading', { level: 2, name: 'Chữ ký số (PL-16)' }).closest('.ui-khong-in')).not.toBeNull();
    expect(within(screen.getByRole('list', { name: 'Thành phần ký' })).getAllByRole('listitem').map((li) => li.textContent!.split(':')[0])).toEqual(['Chỉ huy trưởng', 'Tư vấn giám sát']);
    expect(within(screen.getByRole('table', { name: 'Khối lượng nghiệm thu' })).getByRole('columnheader', { name: 'Lũy kế nghiệm thu' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'In biên bản' }));
    expect(print).toHaveBeenCalledTimes(1);
    // Thanh thao tác, tệp, lịch sử ký không in.
    expect(screen.getByRole('button', { name: 'In biên bản' }).closest('.ui-khong-in')).not.toBeNull();
    first.unmount();

    // Đổi cấu hình mẫu: tiêu đề khác, bỏ phần căn cứ, đưa chữ ký lên trước kết luận, bỏ cột lũy kế, bỏ quốc hiệu.
    const custom = { ...DEFAULT_PRINT_TEMPLATE, quocHieu: false, tieuDe: { ...DEFAULT_PRINT_TEMPLATE.tieuDe, CONG_VIEC: 'BIÊN BẢN NGHIỆM THU (MẪU RIÊNG GIẢ LẬP)' }, cacPhan: ['THONG_TIN', 'KHOI_LUONG', 'CHU_KY', 'KET_LUAN'] as const, cotLuyKe: false };
    render(<AcceptanceDetailPage id="r1" template={{ ...custom, cacPhan: [...custom.cacPhan] }} />);
    expect(await screen.findByText('BIÊN BẢN NGHIỆM THU (MẪU RIÊNG GIẢ LẬP)')).toBeInTheDocument();
    expect(screen.queryByText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Căn cứ nghiệm thu' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).slice(1, 4)).toEqual(['Khối lượng nghiệm thu đợt này', 'Thành phần ký', 'Kết luận']);
    expect(within(screen.getByRole('table', { name: 'Khối lượng nghiệm thu' })).queryByRole('columnheader', { name: 'Lũy kế nghiệm thu' })).not.toBeInTheDocument();
  });
});

// M7-3 (docs/46 mục M7): màn hình bảo hiểm, thiết bị – kiểm định, bảo hành. Phần giao diện của các bài bắt buộc của M7:
// TC-PL-011 thiết bị hết hạn kiểm định hiện "Không đủ điều kiện sử dụng"; TC-PL-013 hết hạn bảo hành chưa có xác nhận thì chưa
// hoàn trả tiền giữ lại, chưa giải tỏa bảo lãnh bảo hành (phải ghi lý do, hoặc không làm được khi quy tắc đã là CHAN).
// Giao diện không tự tính, không tự quyết; nút chỉ ẩn bớt theo quyền. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  daysText, EMPTY_CLAIM_FORM, EMPTY_EQUIPMENT_FORM, EMPTY_INSPECTION_FORM, EMPTY_POLICY_FORM, EMPTY_WARRANTY_FORM, isDeadlineTab, policyToForm, releaseMode, toClaimFixedPayload, toClaimPayload, toCompletePayload, toEquipmentPayload,
  toInspectionPayload, toPolicyPayload, toRetentionReleasePayload, toRevokePayload, toWarrantyPayload, warrantyBadge,
  type Coverage, type EquipmentRow, type Policy, type ReleaseCondition, type Warranty,
} from '../../app/web/src/deadlines/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { DeadlinesProjectPage, EquipmentTab, InsuranceTab, WarrantyTab } from '../../app/web/src/pages/DeadlinesPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EDITOR = role('u-hd', 'PHONG_HOP_DONG', ['BAO_HIEM_SUA', 'BAO_HANH_SUA']);
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['THIET_BI_SUA', 'BAO_HANH_SUA']);
const DIRECTOR = role('u-gd', 'GIAM_DOC_DU_AN', ['BAO_HANH_XAC_NHAN', 'PHU_LUC_DUYET']);
const ACCOUNTANT = role('u-ktoan', 'KE_TOAN', ['BAO_LANH_SUA', 'BAO_HIEM_SUA']);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const CONTRACTS = [{ id: 'c1', number: 'HĐ-GL-01' }];
const KINDS = [
  { ma: 'CONG_TRINH', ten: 'Bảo hiểm công trình trong thời gian xây dựng', benCoNghiaVuMacDinh: 'CHU_DAU_TU', batBuoc: true },
  { ma: 'BEN_THU_BA', ten: 'Bảo hiểm trách nhiệm dân sự đối với bên thứ ba', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true },
];
const BASE = { '/api/tep': [], '/api/du-an/p1/hop-dong': CONTRACTS, '/api/cau-hinh/nhac-han-tong-hop': { loaiBaoHiem: KINDS, nhacSuaChuaTruocNgay: 3 } };

const policy = (extra: Partial<Policy> = {}): Policy => ({
  id: 'bh1', projectId: 'p1', hopDongId: 'c1', loai: 'CONG_TRINH', tenLoai: 'Bảo hiểm công trình trong thời gian xây dựng', benCoNghiaVu: 'CHU_DAU_TU', tenBenMua: 'Ban quản lý dự án giả lập', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega',
  soHopDong: 'BH-GL-001', soTienBaoHiem: '100000000000', hieuLucTu: '2026-01-01T00:00:00.000Z', hieuLucDen: '2026-12-31T00:00:00.000Z', trangThai: 'HIEU_LUC', trangThaiThucTe: 'HIEU_LUC', soNgayConLai: 34, lyDoDong: null, ghiChu: null, ...extra,
});
const COVERAGE: Coverage = {
  trangThaiPhapLy: 'CHUA_DOI_CHIEU', ghiChu: 'Danh mục loại bảo hiểm và bên có nghĩa vụ mua là cấu hình tạm, chưa đối chiếu văn bản gốc (PL-12). Thiếu chỉ cảnh báo, không chặn.',
  theoLoai: [{ ...KINDS[0], soHopDongHieuLuc: 1, thieu: false }, { ...KINDS[1], soHopDongHieuLuc: 0, thieu: true }],
  canhBao: ['Chưa có hợp đồng "Bảo hiểm trách nhiệm dân sự đối với bên thứ ba" còn hiệu lực (theo danh mục, bên có nghĩa vụ mua: NHA_THAU).'],
};
const equipment = (extra: Partial<EquipmentRow> = {}): EquipmentRow => ({
  id: 'tb1', projectId: 'p1', ma: 'CT-01', ten: 'Cần trục bánh xích 50 tấn (giả lập)', loai: 'Thiết bị nâng', chuSoHuu: 'Xây lắp 368 (giả lập)', canKiemDinh: true, trangThai: 'DANG_DUNG', ghiChu: null,
  tinhTrang: 'KHONG_DU_DIEU_KIEN', duDieuKienSuDung: false, nhan: 'Không đủ điều kiện sử dụng', lyDo: ['Kiểm định Kiểm định an toàn thiết bị nâng hết hạn từ ngày 23/11/2026.'],
  kiemDinh: [{ id: 'kd1', loaiKiemDinh: 'Kiểm định an toàn thiết bị nâng', soGiayChungNhan: 'KD-GL-0001', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2025-11-24T00:00:00.000Z', hanKiemDinh: '2026-11-23T00:00:00.000Z', ketQua: 'DAT', ghiChu: null, dangTinh: true, hetHan: true, soNgayConLai: -4 }],
  ...extra,
});
const warranty = (extra: Partial<Warranty> = {}): Warranty => ({
  id: 'w1', projectId: 'p1', hopDongId: 'c1', phamVi: 'Cầu giả lập Km12', batDau: '2025-11-01T00:00:00.000Z', ketThuc: '2026-11-15T00:00:00.000Z', trangThai: 'DANG_BAO_HANH', ghiChu: null, soNgayConLai: -12, hetHanChuaXacNhan: true,
  vanBanXacNhan: null, ngayXacNhan: null, lyDoHuy: null, nguoiLapId: 'u-hd', soYeuCauDangMo: 1, nguoiLap: 'Người lập giả lập', nguoiXacNhan: null, lichSu: [{ thaoTac: 'LAP', luc: '2025-11-01T02:00:00.000Z', nguoi: 'Người lập giả lập', ghiChu: null }],
  yeuCauSuaChua: [{ id: 'yc1', so: 1, noiDung: 'Nứt lớp phủ mặt cầu (giả lập)', viTri: 'Nhịp 2', ngayYeuCau: '2026-11-01T00:00:00.000Z', hanSua: '2026-11-20T00:00:00.000Z', trangThai: 'MO', quaHan: true, ngaySuaXong: null, ghiChuSua: null, lyDoHuy: null }],
  ...extra,
});
const cond = (extra: Partial<ReleaseCondition> = {}): ReleaseCondition => ({
  coBaoHanh: true, daXacNhanHet: false, duDieuKien: false, soChuaXacNhan: 1, soHetHanChuaXacNhan: 1, thongDiep: 'Đã hết thời hạn bảo hành nhưng chưa có xác nhận hoàn thành bảo hành (Cầu giả lập Km12). Hết hạn không tự coi là hoàn thành bảo hành.',
  kiemTraPhapLy: [{ ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', outcome: 'CANH_BAO', message: 'x', rule: { legalStatus: 'GPT_DE_XUAT' } }], ...extra,
});
const RETENTION = { duocHoanTra: false, releaseEvidence: null, releaseConditionText: 'Có biên bản xác nhận hoàn thành bảo hành' };
const GUARANTEE = { id: 'bl1', contractId: 'c1', type: 'BAO_HANH', letterNumber: 'BL-BH-GL-01', amount: '5000000000', expiryDate: '2027-01-31T00:00:00.000Z', trangThaiThucTe: 'HIEU_LUC', bank: { name: 'Ngân hàng giả lập' } };

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M7-3: hàm thuần, đường dẫn, menu', () => {
  it('đường dẫn du-an/<mã>/bao-hiem-bao-hanh/<thẻ>/<mục>; mục menu hiện với mọi người xem được dự án', () => {
    expect(parseRoute('#/du-an/p1/bao-hiem-bao-hanh')).toEqual({ page: 'bao-hiem-bao-hanh-du-an', id: 'p1', tab: 'bao-hiem', itemId: null });
    expect(parseRoute('#/du-an/p1/bao-hiem-bao-hanh/bao-hanh/w1')).toEqual({ page: 'bao-hiem-bao-hanh-du-an', id: 'p1', tab: 'bao-hanh', itemId: 'w1' });
    expect(parseRoute('#/du-an/p1/bao-hiem-bao-hanh/khong-co')).toMatchObject({ tab: 'bao-hiem' });
    expect(isDeadlineTab('thiet-bi')).toBe(true);
    expect(projectOfRoute(parseRoute('#/du-an/p1/bao-hiem-bao-hanh/thiet-bi'))).toBe('p1');
    const menuItem = MENU.flatMap((g) => g.items).find((i) => i.id === 'bao-hiem-bao-hanh')!;
    expect(menuItem.path('p1')).toBe('du-an/p1/bao-hiem-bao-hanh');
    expect(visibleMenu(KEEPER).flatMap((g) => g.items).some((i) => i.id === 'bao-hiem-bao-hanh')).toBe(true);
  });

  it('kiểm tra điền đủ trước khi gửi: bảo hiểm, thiết bị, kiểm định, bảo hành, yêu cầu sửa chữa, xác nhận hoàn thành', () => {
    expect(() => toPolicyPayload(EMPTY_POLICY_FORM)).toThrow(/ngày bắt đầu hiệu lực/);
    const form = { ...policyToForm(policy()), soTienBaoHiem: '100.000.000.000' };
    expect(toPolicyPayload(form)).toEqual({ loai: 'CONG_TRINH', hopDongId: 'c1', benCoNghiaVu: 'CHU_DAU_TU', tenBenMua: 'Ban quản lý dự án giả lập', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega', soHopDong: 'BH-GL-001', soTienBaoHiem: '100000000000', hieuLucTu: '2026-01-01', hieuLucDen: '2026-12-31', ghiChu: null });
    expect(() => toPolicyPayload({ ...form, hieuLucDen: '2025-12-31' })).toThrow(/từ ngày bắt đầu hiệu lực trở đi/);
    expect(() => toPolicyPayload({ ...form, soTienBaoHiem: '1,5 tỷ' })).toThrow(/số nguyên đồng/);
    expect(() => toPolicyPayload({ ...form, benCoNghiaVu: '' })).toThrow(/bên có nghĩa vụ mua/);
    expect(() => toEquipmentPayload(EMPTY_EQUIPMENT_FORM)).toThrow(/mã thiết bị/);
    expect(toEquipmentPayload({ ...EMPTY_EQUIPMENT_FORM, ma: ' CT-01 ', ten: 'Cần trục' })).toEqual({ ma: 'CT-01', ten: 'Cần trục', loai: null, chuSoHuu: null, canKiemDinh: true, ghiChu: null });
    expect(() => toInspectionPayload(EMPTY_INSPECTION_FORM)).toThrow(/ngày kiểm định/);
    expect(() => toInspectionPayload({ ...EMPTY_INSPECTION_FORM, loaiKiemDinh: 'x', soGiayChungNhan: 'y', toChucKiemDinh: 'z', ngayKiemDinh: '2026-11-20', hanKiemDinh: '2026-11-19' })).toThrow(/Hạn kiểm định/);
    expect(() => toWarrantyPayload({ ...EMPTY_WARRANTY_FORM, batDau: '2026-01-01', ketThuc: '2027-01-01' })).toThrow(/chọn hợp đồng/);
    expect(() => toClaimPayload({ ...EMPTY_CLAIM_FORM, noiDung: 'x', ngayYeuCau: '2026-11-10', hanSua: '2026-11-09' })).toThrow(/Hạn sửa/);
    expect(() => toClaimFixedPayload({ ngaySuaXong: '', ghiChu: '' })).toThrow(/ngày sửa xong/);
    expect(() => toCompletePayload({ vanBan: ' ', ngay: '2026-11-27' })).toThrow(/văn bản xác nhận/);
    expect(daysText(-4)).toBe('quá 4 ngày');
    expect(daysText(0)).toBe('hết hạn hôm nay');
    expect(daysText(9)).toBe('còn 9 ngày');
  });

  it('TC-PL-013: hết hạn chưa xác nhận thì nhãn nói rõ; chưa đủ điều kiện thì phải ghi lý do, quy tắc CHAN thì không làm được', () => {
    expect(warrantyBadge({ trangThai: 'DANG_BAO_HANH', hetHanChuaXacNhan: true })).toEqual({ tone: 'loi', text: 'Hết hạn, chưa có xác nhận hoàn thành' });
    expect(warrantyBadge({ trangThai: 'DANG_BAO_HANH', hetHanChuaXacNhan: false }).tone).toBe('tin');
    expect(warrantyBadge({ trangThai: 'DA_XAC_NHAN_HOAN_THANH', hetHanChuaXacNhan: false }).tone).toBe('dat');
    expect(releaseMode(cond())).toBe('CAN_LY_DO');
    expect(releaseMode(cond({ kiemTraPhapLy: [{ ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', outcome: 'CHAN', message: 'x', rule: { legalStatus: 'PHAP_CHE_XAC_NHAN' } }] }))).toBe('CHAN');
    expect(releaseMode(cond({ duDieuKien: true, daXacNhanHet: true }))).toBe('DUOC');
    expect(releaseMode(cond({ coBaoHanh: false, kiemTraPhapLy: [] }))).toBe('DUOC');
    expect(() => toRetentionReleasePayload({ chungCu: 'BB-01', lyDo: ' ' }, 'CAN_LY_DO')).toThrow(/cần ghi rõ lý do/);
    expect(toRetentionReleasePayload({ chungCu: 'BB-01', lyDo: 'Chủ đầu tư đồng ý' }, 'CAN_LY_DO')).toEqual({ chungCu: 'BB-01', lyDoChuaXacNhanBaoHanh: 'Chủ đầu tư đồng ý' });
    expect(toRetentionReleasePayload({ chungCu: 'BB-01', lyDo: 'thừa' }, 'DUOC')).toEqual({ chungCu: 'BB-01' });
    expect(() => toRevokePayload({ ngay: '2026-11-27', vanBan: 'CV-01', lyDo: '' }, 'CAN_LY_DO')).toThrow(/cần ghi rõ lý do/);
    expect(toRevokePayload({ ngay: '2026-11-27', vanBan: 'CV-01', lyDo: '' }, 'DUOC')).toEqual({ ngay: '2026-11-27', vanBan: 'CV-01' });
  });
});

describe('M7-3: bảo hiểm (PL-12)', () => {
  it('bảng theo loại ghi bên có nghĩa vụ mua, loại bắt buộc còn thiếu được cảnh báo; danh sách tô đỏ hợp đồng hết hạn; ghi rõ CHUA-DOI-CHIEU', async () => {
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, '/api/du-an/p1/bao-hiem/tong-hop': COVERAGE, '/api/du-an/p1/bao-hiem': [policy(), policy({ id: 'bh2', soHopDong: 'BH-GL-002', trangThaiThucTe: 'HET_HAN', soNgayConLai: -5 })] });
    render(<DeadlinesProjectPage projectId="p1" tab="bao-hiem" itemId={null} />);
    const byKind = await screen.findByRole('table', { name: 'Bảo hiểm theo loại và bên có nghĩa vụ mua' });
    const missing = within(byKind).getByText('Bảo hiểm trách nhiệm dân sự đối với bên thứ ba').closest('tr')!;
    expect(missing).toHaveClass('ui-dong-loi');
    expect(missing).toHaveTextContent('Nhà thầu');
    expect(missing).toHaveTextContent('Còn thiếu');
    expect(within(byKind).getByText('Bảo hiểm công trình trong thời gian xây dựng').closest('tr')).toHaveTextContent('Chủ đầu tư');
    expect(screen.getByText('Loại bảo hiểm bắt buộc còn thiếu')).toBeInTheDocument();
    expect(screen.getByText(/Danh mục loại bảo hiểm: chưa đối chiếu văn bản gốc/)).toBeInTheDocument();
    expect(screen.getByText(/Thiếu chỉ cảnh báo, không chặn/)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Hợp đồng bảo hiểm của dự án' });
    const ok = within(table).getByText('BH-GL-001').closest('tr')!;
    expect(ok).toHaveTextContent('Chủ đầu tư — Ban quản lý dự án giả lập');
    expect(ok).toHaveTextContent('còn 34 ngày');
    expect(within(ok).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/bao-hiem-bao-hanh/bao-hiem/bh1');
    const expired = within(table).getByText('BH-GL-002').closest('tr')!;
    expect(expired).toHaveClass('ui-dong-loi');
    expect(expired).toHaveTextContent('Hết hạn');
    expect(expired).toHaveTextContent('quá 5 ngày');
    // Người chỉ xem không có form lập; ba thẻ có đường dẫn riêng.
    expect(screen.queryByText('Lập hợp đồng bảo hiểm')).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Các phần theo dõi hạn' })).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/du-an/p1/bao-hiem-bao-hanh/bao-hiem', '#/du-an/p1/bao-hiem-bao-hanh/thiet-bi', '#/du-an/p1/bao-hiem-bao-hanh/bao-hanh']);
  });

  it('lập hợp đồng bảo hiểm: chọn loại thì điền sẵn bên có nghĩa vụ mua theo danh mục; thiếu thì báo, đủ thì gửi đúng dữ liệu', async () => {
    const server = mockServer({ ...BASE, '/api/toi': EDITOR, '/api/du-an/p1/bao-hiem/tong-hop': COVERAGE, '/api/du-an/p1/bao-hiem': [], 'POST /api/du-an/p1/bao-hiem': () => ({ status: 201, body: policy({ id: 'bh9' }) }) });
    render(<InsuranceTab projectId="p1" itemId={null} />);
    await screen.findByText('Chưa có hợp đồng bảo hiểm nào.');
    await waitFor(() => expect(within(screen.getByLabelText('Loại bảo hiểm')).getAllByRole('option')).toHaveLength(3));
    type('Loại bảo hiểm', 'BEN_THU_BA');
    expect(screen.getByLabelText('Bên có nghĩa vụ mua')).toHaveValue('NHA_THAU');
    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng bảo hiểm' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần chọn ngày bắt đầu hiệu lực.');
    expect(sent(server, 'POST')).toHaveLength(0);
    type('Tên bên mua', 'Xây lắp 368 (giả lập)');
    type('Doanh nghiệp bảo hiểm', 'Bảo hiểm Giả lập Omega');
    type('Số hợp đồng bảo hiểm', 'BH-GL-009');
    type('Hiệu lực từ', '2026-01-01');
    type('Hiệu lực đến', '2026-12-31');
    fireEvent.click(screen.getByRole('button', { name: 'Lập hợp đồng bảo hiểm' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ loai: 'BEN_THU_BA', hopDongId: null, benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Xây lắp 368 (giả lập)', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega', soHopDong: 'BH-GL-009', soTienBaoHiem: null, hieuLucTu: '2026-01-01', hieuLucDen: '2026-12-31', ghiChu: null });
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/bao-hiem-bao-hanh/bao-hiem/bh9'));
  });

  it('trang một hợp đồng bảo hiểm hết hạn: báo rõ, gia hạn bằng sửa ngày, kết thúc theo dõi phải ghi lý do', async () => {
    const expired = policy({ trangThaiThucTe: 'HET_HAN', soNgayConLai: -5, lichSu: [{ thaoTac: 'LAP', luc: '2026-01-02T02:00:00.000Z', nguoi: 'Người lập giả lập', ghiChu: null }] });
    const server = mockServer({ ...BASE, '/api/toi': ACCOUNTANT, '/api/du-an/p1/bao-hiem/tong-hop': COVERAGE, '/api/du-an/p1/bao-hiem': [expired], '/api/bao-hiem/bh1': expired, 'PUT /api/bao-hiem/bh1': () => ({ body: policy() }), 'POST /api/bao-hiem/bh1/ket-thuc': () => ({ status: 201, body: policy({ trangThai: 'DA_KET_THUC' }) }) });
    render(<InsuranceTab projectId="p1" itemId="bh1" />);
    expect(await screen.findByText('Hợp đồng bảo hiểm đã hết hạn')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Bảo hiểm BH-GL-001/ })).toBeInTheDocument();
    expect(screen.getByText('100.000.000.000 đồng')).toBeInTheDocument();
    type('Hiệu lực đến (sửa)', '2027-12-31');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toMatchObject({ hieuLucDen: '2027-12-31', soHopDong: 'BH-GL-001', loai: 'CONG_TRINH' });
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc theo dõi' }));
    expect(await screen.findByText(/Cần ghi lý do kết thúc theo dõi/)).toBeInTheDocument();
    type('Lý do kết thúc theo dõi', 'Công trình đã bàn giao (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc theo dõi' }));
    await waitFor(() => expect(sent(server, 'POST').map((c) => c.url)).toEqual(['/api/bao-hiem/bh1/ket-thuc']));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ lyDo: 'Công trình đã bàn giao (giả lập)' });
  });
});

describe('M7-3: thiết bị, kiểm định (PL-11)', () => {
  it('TC-PL-011: thiết bị hết hạn kiểm định hiện "Không đủ điều kiện sử dụng" theo kết quả máy chủ, dòng tô đỏ, kèm lý do; ghi rõ phần mềm chỉ nhắc', async () => {
    const ok = equipment({ id: 'tb2', ma: 'MB-02', ten: 'Máy bơm bê tông (giả lập)', tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true, nhan: 'Còn hạn kiểm định', lyDo: [] });
    const retired = equipment({ id: 'tb3', ma: 'CT-00', ten: 'Cần trục cũ (giả lập)', trangThai: 'NGUNG_DUNG' });
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/thiet-bi': [equipment(), ok, retired] });
    render(<EquipmentTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Thiết bị của công trường' });
    const bad = within(table).getByText('CT-01').closest('tr')!;
    expect(bad).toHaveClass('ui-dong-loi');
    expect(within(bad).getByText('Không đủ điều kiện sử dụng')).toHaveClass('ui-nhan-loi');
    expect(bad).toHaveTextContent('hết hạn từ ngày 23/11/2026');
    const good = within(table).getByText('MB-02').closest('tr')!;
    expect(good).not.toHaveClass('ui-dong-loi');
    expect(good).toHaveTextContent('Còn hạn kiểm định');
    const old = within(table).getByText('CT-00').closest('tr')!;
    expect(old).not.toHaveClass('ui-dong-loi');
    expect(old).toHaveTextContent('Đã ngừng dùng');
    const kpi = screen.getByText('Không đủ điều kiện sử dụng', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(kpi).toHaveClass('ui-so-lieu-loi');
    expect(kpi).toHaveTextContent('Không đủ điều kiện sử dụng1');
    expect(screen.getByText('Phần mềm chỉ hiển thị và nhắc')).toBeInTheDocument();
    expect(screen.queryByText('Lập thiết bị')).toBeNull();
  });

  it('trang một thiết bị: cảnh báo kèm lý do, bảng các lần kiểm định; ghi lần kiểm định mới gửi đúng dữ liệu', async () => {
    const detail = equipment({ lichSu: [{ thaoTac: 'KIEM_DINH', luc: '2025-11-24T02:00:00.000Z', nguoi: 'Người lập giả lập', ghiChu: 'Kiểm định an toàn thiết bị nâng: đạt' }] });
    const server = mockServer({ ...BASE, '/api/toi': CHIEF, '/api/du-an/p1/thiet-bi': [equipment()], '/api/thiet-bi/tb1': detail, 'POST /api/thiet-bi/tb1/kiem-dinh': () => ({ status: 201, body: detail }) });
    render(<EquipmentTab projectId="p1" itemId="tb1" />);
    const inspections = await screen.findByRole('table', { name: 'Các lần kiểm định' });
    expect(within(inspections).getByText('KD-GL-0001').closest('tr')).toHaveClass('ui-dong-loi');
    expect(within(inspections).getByText('KD-GL-0001').closest('tr')).toHaveTextContent('Hết hạn, quá 4 ngày');
    expect(screen.getByText(/Phần mềm chỉ cảnh báo; người phụ trách an toàn quyết định/)).toBeInTheDocument();
    expect(screen.getByText(/Ghi kiểm định — Người lập giả lập: Kiểm định an toàn thiết bị nâng: đạt/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi kiểm định' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần chọn ngày kiểm định.');
    type('Loại kiểm định', 'Kiểm định an toàn thiết bị nâng');
    type('Số giấy chứng nhận', 'KD-GL-0002');
    type('Tổ chức kiểm định', 'Trung tâm kiểm định giả lập');
    type('Ngày kiểm định', '2026-11-26');
    type('Hạn kiểm định', '2027-11-25');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi kiểm định' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ loaiKiemDinh: 'Kiểm định an toàn thiết bị nâng', soGiayChungNhan: 'KD-GL-0002', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2026-11-26', hanKiemDinh: '2027-11-25', ketQua: 'DAT', ghiChu: null });
  });
});

describe('M7-3: bảo hành (PL-19)', () => {
  const routes = (me: unknown, w: Warranty, c: ReleaseCondition, extra: Record<string, unknown> = {}) => ({
    ...BASE, '/api/toi': me, '/api/du-an/p1/bao-hanh': [w], '/api/bao-hanh/w1': w, '/api/hop-dong/c1/bao-hanh/dieu-kien-hoan-tra': c, '/api/hop-dong/c1/giu-lai': RETENTION, '/api/bao-lanh': [GUARANTEE], ...extra,
  });

  it('danh sách: đợt hết hạn chưa xác nhận tô đỏ và nói rõ; ghi chú hết hạn không tự coi là hoàn thành', async () => {
    mockServer({ ...BASE, '/api/toi': KEEPER, '/api/du-an/p1/bao-hanh': [warranty(), warranty({ id: 'w2', phamVi: 'Đường dẫn giả lập', hetHanChuaXacNhan: false, soNgayConLai: 200, soYeuCauDangMo: 0, yeuCauSuaChua: [] })] });
    render(<WarrantyTab projectId="p1" itemId={null} />);
    const table = await screen.findByRole('table', { name: 'Các đợt bảo hành của dự án' });
    const expired = within(table).getByText('Cầu giả lập Km12').closest('tr')!;
    expect(expired).toHaveClass('ui-dong-loi');
    expect(expired).toHaveTextContent('Hết hạn, chưa có xác nhận hoàn thành');
    await waitFor(() => expect(expired).toHaveTextContent('HĐ-GL-01'));
    expect(within(table).getByText('Đường dẫn giả lập').closest('tr')).toHaveTextContent('Đang bảo hành');
    expect(screen.getByText('Hết thời hạn bảo hành không tự coi là hoàn thành bảo hành')).toBeInTheDocument();
    const kpi = screen.getByText('Hết hạn, chưa có xác nhận hoàn thành', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(kpi).toHaveTextContent('Hết hạn, chưa có xác nhận hoàn thành1');
    expect(screen.queryByText('Lập đợt bảo hành')).toBeNull();
  });

  it('TC-PL-013: hết hạn chưa xác nhận — báo chưa đủ điều kiện; xác nhận hoàn trả tiền giữ lại phải ghi lý do mới gửi được', async () => {
    const server = mockServer(routes(DIRECTOR, warranty(), cond(), { 'POST /api/hop-dong/c1/giu-lai/xac-nhan-hoan-tra': () => ({ status: 201, body: { duocHoanTra: true } }) }));
    render(<WarrantyTab projectId="p1" itemId="w1" />);
    expect(await screen.findByText('Đã hết thời hạn bảo hành nhưng chưa có xác nhận hoàn thành bảo hành')).toBeInTheDocument();
    expect(await screen.findByText('Chưa đủ điều kiện về bảo hành')).toBeInTheDocument();
    expect(screen.getByText(/Quy tắc PL-19-XAC-NHAN-BAO-HANH \(đề xuất, chưa đối chiếu văn bản gốc\): phải ghi rõ lý do/)).toBeInTheDocument();
    expect(await screen.findByText(/Tiền giữ lại: chưa xác nhận hoàn trả/)).toBeInTheDocument();
    type('Chứng cứ hoàn trả tiền giữ lại', 'CV chủ đầu tư số 12 (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hoàn trả tiền giữ lại' }));
    expect(await screen.findByText(/cần ghi rõ lý do vẫn xác nhận hoàn trả/)).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
    type('Lý do hoàn trả khi chưa có xác nhận hoàn thành bảo hành', 'Chủ đầu tư đồng ý hoàn trả trước (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hoàn trả tiền giữ lại' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ chungCu: 'CV chủ đầu tư số 12 (giả lập)', lyDoChuaXacNhanBaoHanh: 'Chủ đầu tư đồng ý hoàn trả trước (giả lập)' });
    // Giám đốc dự án không có quyền bảo lãnh: thấy bảo lãnh chưa giải tỏa nhưng không có nút giải tỏa.
    expect(screen.getByText(/Bảo lãnh bảo hành số BL-BH-GL-01.*chưa giải tỏa/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Giải tỏa bảo lãnh bảo hành' })).toBeNull();
  });

  it('TC-PL-013: giải tỏa bảo lãnh bảo hành khi chưa đủ điều kiện phải ghi lý do; quy tắc đã CHAN thì không có form nào', async () => {
    const server = mockServer(routes(ACCOUNTANT, warranty(), cond(), { 'POST /api/bao-lanh/bl1/thu-hoi': () => ({ status: 201, body: {} }) }));
    const { unmount } = render(<WarrantyTab projectId="p1" itemId="w1" />);
    await screen.findByText(/Bảo lãnh bảo hành số BL-BH-GL-01/);
    type('Ngày giải tỏa (BL-BH-GL-01)', '2026-11-27');
    type('Văn bản giải tỏa (BL-BH-GL-01)', 'CV-GT-01 (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Giải tỏa bảo lãnh bảo hành' }));
    expect(await screen.findByText(/cần ghi rõ lý do vẫn giải tỏa bảo lãnh bảo hành/)).toBeInTheDocument();
    type('Lý do giải tỏa khi chưa có xác nhận hoàn thành bảo hành (BL-BH-GL-01)', 'Theo văn bản của chủ đầu tư (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Giải tỏa bảo lãnh bảo hành' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ ngay: '2026-11-27', vanBan: 'CV-GT-01 (giả lập)', lyDoChuaXacNhanBaoHanh: 'Theo văn bản của chủ đầu tư (giả lập)' });
    expect(screen.queryByRole('button', { name: 'Xác nhận hoàn trả tiền giữ lại' })).toBeNull(); // kế toán không có quyền xác nhận hoàn trả
    unmount();
    // Pháp chế đã xác nhận và đặt CHAN: không còn form hoàn trả, giải tỏa.
    const blocked = cond({ kiemTraPhapLy: [{ ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', outcome: 'CHAN', message: 'x', rule: { legalStatus: 'PHAP_CHE_XAC_NHAN' } }] });
    mockServer(routes(role('u-all', 'QUAN_TRI', ['BAO_LANH_SUA', 'PHU_LUC_DUYET', 'BAO_HANH_SUA', 'BAO_HANH_XAC_NHAN'], null), warranty(), blocked));
    render(<WarrantyTab projectId="p1" itemId="w1" />);
    expect(await screen.findByText(/không cho hoàn trả, giải tỏa/)).toBeInTheDocument();
    await screen.findByText(/Bảo lãnh bảo hành số BL-BH-GL-01/);
    expect(screen.queryByRole('button', { name: 'Giải tỏa bảo lãnh bảo hành' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xác nhận hoàn trả tiền giữ lại' })).toBeNull();
  });

  it('đã có xác nhận hoàn thành: đủ điều kiện, hoàn trả và giải tỏa không cần lý do', async () => {
    const done = warranty({ trangThai: 'DA_XAC_NHAN_HOAN_THANH', hetHanChuaXacNhan: false, vanBanXacNhan: 'BB-BH-01 (giả lập)', ngayXacNhan: '2026-11-20T00:00:00.000Z', nguoiXacNhan: 'Giám đốc dự án giả lập', soYeuCauDangMo: 0, yeuCauSuaChua: [] });
    const ok = cond({ duDieuKien: true, daXacNhanHet: true, soChuaXacNhan: 0, soHetHanChuaXacNhan: 0, thongDiep: 'Mọi đợt bảo hành của hợp đồng đã có xác nhận hoàn thành bảo hành.', kiemTraPhapLy: [{ ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', outcome: 'DAT', message: 'x', rule: { legalStatus: 'GPT_DE_XUAT' } }] });
    const server = mockServer(routes(role('u-all', 'QUAN_TRI', ['BAO_LANH_SUA', 'PHU_LUC_DUYET'], null), done, ok, { 'POST /api/hop-dong/c1/giu-lai/xac-nhan-hoan-tra': () => ({ status: 201, body: { duocHoanTra: true } }) }));
    render(<WarrantyTab projectId="p1" itemId="w1" />);
    expect(await screen.findByText('Đã đủ điều kiện về bảo hành')).toBeInTheDocument();
    expect(screen.getByText(/Văn bản: BB-BH-01 \(giả lập\)/)).toBeInTheDocument();
    await screen.findByLabelText('Chứng cứ hoàn trả tiền giữ lại');
    expect(screen.queryByLabelText('Lý do hoàn trả khi chưa có xác nhận hoàn thành bảo hành')).toBeNull();
    expect(screen.queryByLabelText(/Lý do giải tỏa khi chưa có xác nhận/)).toBeNull();
    type('Chứng cứ hoàn trả tiền giữ lại', 'BB-BH-01 (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hoàn trả tiền giữ lại' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ chungCu: 'BB-BH-01 (giả lập)' });
  });

  it('yêu cầu sửa chữa quá hạn tô đỏ; ghi đã sửa xong; người lập không tự ghi nhận xác nhận hoàn thành, người khác ghi nhận được', async () => {
    const server = mockServer(routes(CHIEF, warranty(), cond(), { 'POST /api/yeu-cau-sua-chua/yc1/da-sua': () => ({ status: 201, body: warranty() }) }));
    const { unmount } = render(<WarrantyTab projectId="p1" itemId="w1" />);
    const claims = await screen.findByRole('table', { name: 'Yêu cầu sửa chữa bảo hành' });
    const claim = within(claims).getByText(/Nứt lớp phủ mặt cầu/).closest('tr')!;
    expect(claim).toHaveClass('ui-dong-loi');
    expect(claim).toHaveTextContent('quá hạn sửa');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi đã sửa xong' }));
    expect(await screen.findByText('Cần chọn ngày sửa xong.')).toBeInTheDocument();
    type('Ngày sửa xong (yêu cầu 1)', '2026-11-26');
    type('Kết quả sửa chữa (yêu cầu 1)', 'Đã thảm lại (giả lập)');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi đã sửa xong' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ ngaySuaXong: '2026-11-26', ghiChu: 'Đã thảm lại (giả lập)' });
    expect(screen.queryByText('Ghi nhận xác nhận hoàn thành bảo hành')).toBeNull(); // chỉ huy trưởng không có quyền xác nhận
    unmount();
    // Người lập (u-hd) có quyền xác nhận vẫn không tự ghi nhận.
    mockServer(routes(role('u-hd', 'QUAN_TRI', ['BAO_HANH_SUA', 'BAO_HANH_XAC_NHAN'], null), warranty(), cond()));
    const second = render(<WarrantyTab projectId="p1" itemId="w1" />);
    expect(await screen.findByText('Người lập không tự ghi nhận xác nhận hoàn thành')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghi nhận xác nhận hoàn thành' })).toBeNull();
    second.unmount();
    const s3 = mockServer(routes(DIRECTOR, warranty({ soYeuCauDangMo: 0, yeuCauSuaChua: [] }), cond(), { 'POST /api/bao-hanh/w1/xac-nhan-hoan-thanh': () => ({ status: 201, body: warranty() }) }));
    render(<WarrantyTab projectId="p1" itemId="w1" />);
    await screen.findByRole('button', { name: 'Ghi nhận xác nhận hoàn thành' });
    type('Văn bản xác nhận hoàn thành bảo hành', 'BB-BH-01 (giả lập)');
    type('Ngày xác nhận', '2026-11-27');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận xác nhận hoàn thành' }));
    await waitFor(() => expect(sent(s3, 'POST').map((c) => c.url)).toEqual(['/api/bao-hanh/w1/xac-nhan-hoan-thanh']));
    expect(jsonOf(sent(s3, 'POST')[0].body)).toEqual({ vanBan: 'BB-BH-01 (giả lập)', ngay: '2026-11-27' });
  });
});

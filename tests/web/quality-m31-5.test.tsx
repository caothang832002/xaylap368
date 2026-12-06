// M31-5 (docs/64 mục 6.1, 6.7; kiểm thử M31 số 15 phần hồ sơ hạng mục; PL-05, PL-77 — CANH_BAO, CHUA-DOI-CHIEU): màn hình Chất lượng —
// hồ sơ hạng mục (cây có số đếm và cờ, trang hạng mục, tải gói), kế hoạch kiểm tra (bảng theo hạng mục, áp mẫu có xem trước, chấp thuận
// điểm dừng), Quản trị → Chất lượng (mẫu kế hoạch, loại thí nghiệm, cấu hình). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { QualityConfigTab, qualityConfigBody } from '../../app/web/src/pages/QualityConfigTab';
import { QualityPage } from '../../app/web/src/pages/QualityPage';
import {
  applyPreview, bundlePath, countText, flagTexts, flagTotal, flattenTree, frequencyText, groupByNode, holdPending, lineBody, lineProblems, blankLine, parseAges,
  progressPercent, quantityText, recordHref, type DossierGroup,
} from '../../app/web/src/quality/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const ME = (quyen: string[], duAnId: string | null = 'p1') => ({ id: 'u1', hoTen: 'Người giả lập', vaiTro: [{ vaiTro: 'CAN_BO_CHAT_LUONG', duAnId, quyen }], quyenCapRieng: [] });
const ZERO = (): Record<DossierGroup, number> => ({ KE_HOACH: 0, DIEM_DUNG: 0, PHIEU_KIEM_TRA: 0, THI_NGHIEM: 0, NCR: 0, BIEN_BAN_NGHIEM_THU: 0, HO_SO_VAT_LIEU: 0, BAN_VE_HOAN_CONG: 0, NHAT_KY: 0 });
const NOFLAG = { conThieuTheoKeHoach: 0, diemDungChuaChapThuan: 0, ncrMo: 0, thiNghiemChoKetQua: 0 };

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M31-5: hàm thuần', () => {
  it('cây hạng mục: cha trước con, nút mất cha thành gốc, vòng không lặp vô hạn', () => {
    const rows = [
      { id: 'b', chaId: 'a' }, { id: 'a', chaId: null }, { id: 'c', chaId: 'b' }, { id: 'x', chaId: 'khong-co' },
      { id: 'v1', chaId: 'v2' }, { id: 'v2', chaId: 'v1' },
    ];
    expect(flattenTree(rows).map((l) => `${l.node.id}:${l.depth}`)).toEqual(['a:0', 'b:1', 'c:2', 'x:0']);
  });

  it('cờ hạng mục: chỉ nhãn khác 0, tổng cờ', () => {
    expect(flagTexts(NOFLAG)).toEqual([]);
    const co = { conThieuTheoKeHoach: 3, diemDungChuaChapThuan: 1, ncrMo: 2, thiNghiemChoKetQua: 0 };
    expect(flagTexts(co)).toEqual(['Còn thiếu 3 lần theo kế hoạch', '1 điểm dừng chưa chấp thuận', '2 NCR mở']);
    expect(flagTotal(co)).toBe(6);
  });

  it('đường dẫn tải gói (bỏ trùng) và đường dẫn về bản ghi gốc', () => {
    expect(bundlePath('p1', ['n1', 'n2', 'n1'])).toBe('/du-an/p1/chat-luong/ho-so/goi?hangMucIds=n1,n2');
    expect(recordHref('nghiem-thu/r1')).toBe('#/nghiem-thu/r1');
    expect(recordHref('#/du-an/p1/chat-luong/ncr/n1')).toBe('#/du-an/p1/chat-luong/ncr/n1');
  });

  it('tần suất, khối lượng kiểu Việt Nam không qua số thực, thanh tiến trình, chữ đếm', () => {
    expect(frequencyText({ tanSuat: 'THEO_KHOI_LUONG', khoiLuongMoiLan: '1500.25', donVi: 'm3', soLanCoDinh: null })).toBe('Mỗi 1.500,25 m3 một lần');
    expect(frequencyText({ tanSuat: 'THEO_SO_LAN', khoiLuongMoiLan: null, donVi: null, soLanCoDinh: 3 })).toBe('3 lần');
    expect(frequencyText({ tanSuat: 'KHI_CAN', khoiLuongMoiLan: null, donVi: null, soLanCoDinh: null })).toBe('Khi cần');
    expect(quantityText('1234567.0001')).toBe('1.234.567,0001');
    expect(quantityText(null)).toBe('—');
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(5, 3)).toBe(100);
    expect(progressPercent(0, 0)).toBe(100);
    expect(progressPercent(2, null)).toBeNull();
    expect(countText({ soLanYeuCau: 4, daLam: 1, conThieu: 3, tanSuat: 'THEO_KHOI_LUONG' })).toBe('Yêu cầu 4 · đã làm 1 · còn thiếu 3');
    expect(countText({ soLanYeuCau: 2, daLam: 2, conThieu: 0, tanSuat: 'MOI_LAN' })).toBe('Yêu cầu 2 · đã làm 2 · còn thiếu 0 (tham khảo)');
    expect(countText({ soLanYeuCau: null, daLam: 1, conThieu: null, tanSuat: 'KHI_CAN' })).toBe('Khi cần — đã làm 1');
  });

  it('xem trước áp mẫu = dòng mẫu × hạng mục theo thứ tự hạng mục rồi dòng', () => {
    const rows = applyPreview([{ noiDung: 'Kiểm tra cốt thép', loaiDiem: 'DIEM_DUNG' }, { noiDung: 'Lấy mẫu bê tông', loaiDiem: 'NOI_BO' }], [{ id: 'n1', ma: 'T1', ten: 'Trụ T1' }, { id: 'n2', ma: 'T2', ten: 'Trụ T2' }]);
    expect(rows.map((r) => `${r.hangMucId}|${r.noiDung}`)).toEqual(['n1|Kiểm tra cốt thép', 'n1|Lấy mẫu bê tông', 'n2|Kiểm tra cốt thép', 'n2|Lấy mẫu bê tông']);
  });

  it('điểm dừng chờ chấp thuận; gom mục theo hạng mục, mục chưa gắn để cuối', () => {
    expect(holdPending({ loaiDiem: 'NOI_BO', diemDung: null })).toBe(false);
    expect(holdPending({ loaiDiem: 'DIEM_DUNG', diemDung: [] })).toBe(true);
    expect(holdPending({ loaiDiem: 'DIEM_DUNG', diemDung: [{ viTri: 'T3', ketQua: 'CHAP_THUAN', thoiDiem: '2026-12-01', tenNguoiTvgs: 'A', ghiNhanHo: true }] })).toBe(false);
    expect(holdPending({ loaiDiem: 'DIEM_DUNG', diemDung: [{ viTri: 'T3', ketQua: 'KHONG_CHAP_THUAN', thoiDiem: '2026-12-01', tenNguoiTvgs: 'A', ghiNhanHo: true }] })).toBe(true);
    const groups = groupByNode([{ id: 1, hangMucId: null }, { id: 2, hangMucId: 'n1' }, { id: 3, hangMucId: 'n1' }], (id) => `HM ${id}`);
    expect(groups.map((g) => [g.ten, g.muc.length])).toEqual([['HM n1', 2], ['Chưa gắn hạng mục', 1]]);
  });

  it('tuổi thí nghiệm; kiểm dòng mẫu; thân dòng mẫu bỏ trường không dùng theo tần suất', () => {
    expect(parseAges('28, 7')).toEqual([7, 28]);
    expect(parseAges('')).toEqual([]);
    expect(parseAges('7, 7')).toBe('Các tuổi thí nghiệm không được trùng nhau.');
    expect(parseAges('7, abc')).toMatch(/không hợp lệ/);
    const line = { ...blankLine(), noiDung: ' Kiểm tra độ chặt ', tanSuat: 'THEO_KHOI_LUONG', khoiLuongMoiLan: '0', soLanCoDinh: 5 };
    expect(lineProblems([line])).toEqual(['Dòng 1: tần suất theo khối lượng cần khối lượng mỗi lần lớn hơn 0 (dùng dấu chấm cho phần lẻ).']);
    expect(lineProblems([{ ...blankLine(), loai: 'THI_NGHIEM_VAT_LIEU' }])).toEqual(['Dòng 1: chưa ghi nội dung kiểm tra.', 'Dòng 1: mục thí nghiệm nên chọn loại thí nghiệm.']);
    const body = lineBody({ ...line, khoiLuongMoiLan: '500' });
    expect(body).toMatchObject({ noiDung: 'Kiểm tra độ chặt', khoiLuongMoiLan: '500', soLanCoDinh: null, thamChieuTieuChuan: null });
  });
});

describe('M31-5: đường dẫn, menu, quyền', () => {
  it('du-an/<id>/chat-luong/<thẻ>[/<mã>]; thẻ lạ về Hồ sơ hạng mục', () => {
    expect(parseRoute('#/du-an/p1/chat-luong')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'ho-so', itemId: null });
    expect(parseRoute('#/du-an/p1/chat-luong/ho-so/n1')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'ho-so', itemId: 'n1' });
    expect(parseRoute('#/du-an/p1/chat-luong/ke-hoach')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'ke-hoach', itemId: null });
    expect(parseRoute('#/du-an/p1/chat-luong/xyz/abc')).toEqual({ page: 'chat-luong', id: 'p1', tab: 'ho-so', itemId: null });
  });

  it('mục menu "Chất lượng" chỉ hiện với CHAT_LUONG_XEM; tài khoản ngoài không thấy', () => {
    const ids = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(ME(['DU_AN_XEM', 'CHAT_LUONG_XEM']))).toContain('chat-luong');
    expect(ids(ME(['DU_AN_XEM']))).not.toContain('chat-luong');
    expect(ids({ ...ME(['CHAT_LUONG_XEM']), taiKhoanNgoai: true })).not.toContain('chat-luong');
  });

  it('thẻ Quản trị → Chất lượng hiện với CHAT_LUONG_MAU ở bất kỳ dự án nào (máy chủ nhận như vậy), các thẻ khác vẫn đòi quyền toàn công ty', () => {
    expect(visibleAdminTabs(ME(['CHAT_LUONG_MAU'], 'p1'))).toEqual(['chat-luong']);
    expect(visibleAdminTabs(ME(['CHAT_LUONG_MAU'], null))).toContain('chat-luong');
    expect(visibleAdminTabs(ME(['CHAT_LUONG_XEM'], null))).not.toContain('chat-luong');
    expect(visibleAdminTabs(ME(['AN_TOAN_CAU_HINH'], 'p1'))).not.toContain('an-toan');
  });
});

// ------------------------------------------------------------ Hồ sơ hạng mục

const TREE = {
  duAnId: 'p1',
  hangMuc: [
    { id: 'n2', chaId: 'n1', ma: 'T3', ten: 'Trụ T3 giả lập', dem: { ...ZERO(), KE_HOACH: 2, PHIEU_KIEM_TRA: 3, NCR: 1 }, co: { ...NOFLAG, ncrMo: 1, conThieuTheoKeHoach: 2 } },
    { id: 'n1', chaId: null, ma: 'CAU', ten: 'Cầu giả lập', dem: { ...ZERO(), KE_HOACH: 2, PHIEU_KIEM_TRA: 3, NCR: 1 }, co: { ...NOFLAG, ncrMo: 1, conThieuTheoKeHoach: 2 } },
    { id: 'n3', chaId: null, ma: 'NEN', ten: 'Nền đắp giả lập', dem: ZERO(), co: NOFLAG },
  ],
  chuaGanHangMuc: { dem: { ...ZERO(), THI_NGHIEM: 2 }, co: NOFLAG },
  tong: { dem: { ...ZERO(), KE_HOACH: 2, PHIEU_KIEM_TRA: 3, NCR: 1, THI_NGHIEM: 2 }, co: { ...NOFLAG, ncrMo: 1, conThieuTheoKeHoach: 2 } },
  ghiChu: 'Hồ sơ gom từ phân hệ gốc lúc xem (không lưu bảng gom).',
};

describe('M31-5: thẻ Hồ sơ hạng mục', () => {
  it('cây có số đếm, cờ, liên kết tới trang hạng mục; bản ghi chưa gắn hạng mục được ghi chú; bảng nằm trong khung cuộn (không tràn trang)', async () => {
    mockServer({ '/api/toi': ME(['CHAT_LUONG_XEM']), '/api/du-an/p1/chat-luong/ho-so': TREE });
    render(<QualityPage projectId="p1" tab="ho-so" />);
    const table = await screen.findByRole('table', { name: 'Cây hạng mục và hồ sơ chất lượng' });
    expect(table.closest('.ui-bang-khung')).not.toBeNull();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('link')[0].textContent)).toEqual(['CAU — Cầu giả lập', 'T3 — Trụ T3 giả lập', 'NEN — Nền đắp giả lập']);
    expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/chat-luong/ho-so/n2');
    expect(screen.getByText(/Có 2 bản ghi chất lượng chưa gắn hạng mục/)).toBeInTheDocument();
    expect(screen.getByText('Hồ sơ gom từ phân hệ gốc lúc xem (không lưu bảng gom).')).toBeInTheDocument();
  });

  it('chọn hạng mục rồi tải gói: gọi đúng API gói với các hạng mục đã chọn; lỗi máy chủ hiện nguyên văn', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
    let fail = false;
    const { calls } = mockServer({
      '/api/toi': ME(['CHAT_LUONG_XEM']),
      '/api/du-an/p1/chat-luong/ho-so/goi': () => (fail ? { status: 413, body: { message: 'Gói hồ sơ chất lượng quá lớn.' } } : { body: {} }),
      '/api/du-an/p1/chat-luong/ho-so': TREE,
    });
    render(<QualityPage projectId="p1" tab="ho-so" />);
    const button = await screen.findByRole('button', { name: 'Tải gói hồ sơ (0 hạng mục)' });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Chọn CAU để tải gói'));
    fireEvent.click(screen.getByLabelText('Chọn NEN để tải gói'));
    fireEvent.click(screen.getByRole('button', { name: 'Tải gói hồ sơ (2 hạng mục)' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an/p1/chat-luong/ho-so/goi?hangMucIds=n1,n3')).toBe(true));
    fail = true;
    fireEvent.click(screen.getByRole('button', { name: 'Tải gói hồ sơ (2 hạng mục)' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('TC M31 số 15 (hồ sơ hạng mục, điện thoại 390px): danh sách hạng mục dạng thẻ gọn, không có bảng', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer({ '/api/toi': ME(['CHAT_LUONG_XEM']), '/api/du-an/p1/chat-luong/ho-so': TREE });
    render(<QualityPage projectId="p1" tab="ho-so" />);
    const card = await screen.findByRole('article', { name: 'T3 Trụ T3 giả lập' });
    expect(within(card).getByText('1 NCR mở')).toBeInTheDocument();
    expect(card.closest('.ui-ds-the')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('trang một hạng mục: các nhóm bản ghi, dòng bấm về bản ghi gốc, mục kế hoạch có yêu cầu / đã làm / còn thiếu, nút tải gói của hạng mục', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
    const { calls } = mockServer({
      '/api/toi': ME(['CHAT_LUONG_XEM']),
      '/api/du-an/p1/chat-luong/ho-so/goi': {},
      '/api/du-an/p1/chat-luong/ho-so/n2': {
        duAnId: 'p1', hangMuc: { id: 'n2', ma: 'T3', ten: 'Trụ T3 giả lập' }, dem: ZERO(), co: { ...NOFLAG, ncrMo: 1 }, ghiChu: 'Ghi chú giả lập.',
        nhom: [
          { ma: 'KE_HOACH', ten: 'Mục kế hoạch kiểm tra – thử nghiệm', soDong: 1, dong: [{ nhom: 'KE_HOACH', id: 'i1', so: null, ten: 'Kiểm tra cốt thép', ngay: null, trangThai: 'HIEU_LUC', hangMucId: 'n2', lienKet: 'du-an/p1/chat-luong/ke-hoach', soLanYeuCau: 3, daLam: 1, conThieu: 2 }] },
          { ma: 'NCR', ten: 'Lỗi không phù hợp (NCR)', soDong: 1, dong: [{ nhom: 'NCR', id: 'c1', so: 'NCR-0001', ten: 'Rỗ mặt bê tông', ngay: '2026-12-01', trangThai: 'MO', hangMucId: 'n2', lienKet: 'du-an/p1/chat-luong/ncr/c1' }] },
          { ma: 'THI_NGHIEM', ten: 'Thí nghiệm', soDong: 0, dong: [] },
        ],
      },
    });
    render(<QualityPage projectId="p1" tab="ho-so" itemId="n2" />);
    expect(await screen.findByText('Hồ sơ chất lượng: T3 — Trụ T3 giả lập')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rỗ mặt bê tông' })).toHaveAttribute('href', '#/du-an/p1/chat-luong/ncr/c1');
    expect(screen.getByText('3 / 1 / 2')).toBeInTheDocument();
    expect(screen.getByText('Chưa có bản ghi.')).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Vị trí' })).getByRole('link', { name: 'Hồ sơ hạng mục' })).toHaveAttribute('href', '#/du-an/p1/chat-luong/ho-so');
    fireEvent.click(screen.getByRole('button', { name: 'Tải gói hồ sơ' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an/p1/chat-luong/ho-so/goi?hangMucIds=n2')).toBe(true));
  });
});

// ------------------------------------------------------------ Kế hoạch kiểm tra

const ITEM = (over: Record<string, unknown> = {}) => ({
  id: 'i1', keHoachId: 'k1', thuTu: 1, noiDung: 'Kiểm tra cốt thép trước khi đổ bê tông', loai: 'KIEM_TRA_HIEN_TRUONG', thamChieuTieuChuan: 'Chỉ dẫn kỹ thuật giả lập', trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  tanSuat: 'THEO_KHOI_LUONG', khoiLuongMoiLan: '100', donVi: 'm3', soLanCoDinh: null, loaiDiem: 'DIEM_DUNG', benThucHien: 'NHA_THAU', loaiThiNghiemId: null, canNghiemThu: false,
  hangMucId: 'n2', dongBoqKey: null, khoiLuongThietKe: null, nguoiPhuTrachId: null, ghiChu: null, mau: { ma: 'BT-BE-TRU', phienBan: 1, dongMauId: 'l1' },
  khoiLuongDaThiCong: '250', nguonKhoiLuong: 'NHAT_KY', soDotThiCong: 2, soLanYeuCau: 3, soLanTheoThietKe: null, daLam: 1, conThieu: 2,
  diemDung: [{ viTri: 'Trụ T3 — đợt 1', ketQua: 'KHONG_CHAP_THUAN', thoiDiem: '2026-12-02T03:00:00.000Z', tenNguoiTvgs: 'TVGS giả lập', ghiNhanHo: true }],
  ...over,
});
const PLAN = (trangThai = 'NHAP', cacMuc = [ITEM(), ITEM({ id: 'i2', noiDung: 'Lấy mẫu bê tông', loai: 'THI_NGHIEM_VAT_LIEU', loaiDiem: 'NOI_BO', hangMucId: null, diemDung: null, tanSuat: 'KHI_CAN', soLanYeuCau: null, conThieu: null, daLam: 0, khoiLuongDaThiCong: null, mau: null })]) => ({
  id: 'k1', duAnId: 'p1', ten: 'Kế hoạch giả lập', trangThai, nguoiLapId: 'u9', nguoiDuyetId: null, lyDoTraLai: null, cacMuc, tongConThieu: 2, ghiChu: 'x',
});
const TEMPLATES = [
  { id: 't1', ma: 'BT-BE-TRU', phienBan: 1, ten: 'Bê tông bệ trụ (mẫu ví dụ)', loaiCongViec: 'bê tông bệ trụ', trangThai: 'HIEU_LUC', cacDong: [
    { id: 'l1', noiDung: 'Kiểm tra cốt thép', loai: 'KIEM_TRA_HIEN_TRUONG', thamChieuTieuChuan: null, tanSuat: 'MOI_LAN', khoiLuongMoiLan: null, donVi: null, soLanCoDinh: null, loaiDiem: 'DIEM_DUNG', benThucHien: 'NHA_THAU', loaiThiNghiemId: null, canNghiemThu: false },
    { id: 'l2', noiDung: 'Lấy mẫu bê tông', loai: 'THI_NGHIEM_VAT_LIEU', thamChieuTieuChuan: null, tanSuat: 'MOI_LAN', khoiLuongMoiLan: null, donVi: null, soLanCoDinh: null, loaiDiem: 'NOI_BO', benThucHien: 'PHONG_THI_NGHIEM', loaiThiNghiemId: null, canNghiemThu: false },
  ] },
  { id: 't0', ma: 'CU', phienBan: 1, ten: 'Mẫu đã ngừng', loaiCongViec: null, trangThai: 'NGUNG', cacDong: [] },
];
const planRoutes = (quyen: string[], plan = PLAN(), extra: Record<string, unknown> = {}) => ({
  '/api/toi': ME(quyen),
  '/api/du-an/p1/chat-luong/ke-hoach': [{ id: 'k1', ten: 'Kế hoạch giả lập', trangThai: plan.trangThai, soMuc: plan.cacMuc.length }],
  '/api/du-an/p1/chat-luong/ho-so': TREE,
  '/api/chat-luong/mau-ke-hoach': TEMPLATES,
  '/api/chat-luong/loai-thi-nghiem': [],
  '/api/chat-luong/ke-hoach/k1': plan,
  '/api/luong-duyet': { lanTrinh: [] },
  ...extra,
});

describe('M31-5: thẻ Kế hoạch kiểm tra', () => {
  it('mục gom theo hạng mục, tham chiếu "Chưa đối chiếu", yêu cầu / đã làm / còn thiếu có thanh tiến trình, ghi chú PL-77; người chỉ xem không có nút sửa', async () => {
    mockServer(planRoutes(['CHAT_LUONG_XEM']));
    render(<QualityPage projectId="p1" tab="ke-hoach" />);
    const t3 = await screen.findByRole('table', { name: 'Mục kế hoạch của T3 — Trụ T3 giả lập' });
    expect(within(t3).getByText('Kiểm tra cốt thép trước khi đổ bê tông')).toBeInTheDocument();
    expect(within(t3).getAllByText('Chưa đối chiếu').length).toBeGreaterThan(0);
    expect(within(t3).getByText('Yêu cầu 3 · đã làm 1 · còn thiếu 2')).toBeInTheDocument();
    expect(within(t3).getByRole('img', { name: 'Đã làm 33% số lần yêu cầu' })).toHaveClass('ui-tien-trinh');
    expect(within(t3).getByText('Mỗi 100 m3 một lần')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Mục kế hoạch của Chưa gắn hạng mục' })).toBeInTheDocument();
    expect(screen.getByText(/không phải kết luận hồ sơ chất lượng đủ hay không \(PL-77/)).toBeInTheDocument();
    for (const name of ['Áp mẫu cho hạng mục', 'Thêm mục', 'Trình duyệt', 'Sửa', 'Ghi nhận', 'Lập kế hoạch']) expect(screen.queryByRole('button', { name })).toBeNull();
    // Bảng chấp thuận điểm dừng: vị trí đang không chấp thuận.
    const holds = screen.getByRole('table', { name: 'Chấp thuận điểm dừng theo vị trí, đợt' });
    expect(within(holds).getByText('Trụ T3 — đợt 1')).toBeInTheDocument();
    expect(within(holds).getByText('Không chấp thuận')).toBeInTheDocument();
    expect(within(holds).getByText('TVGS giả lập (ghi nhận hộ)')).toBeInTheDocument();
  });

  it('áp mẫu cho hạng mục: chỉ mẫu đang hiệu lực, xem trước đúng số mục, gửi đúng mẫu và hạng mục', async () => {
    const { calls } = mockServer(planRoutes(['CHAT_LUONG_XEM', 'CHAT_LUONG_KE_HOACH'], PLAN(), { 'POST /api/chat-luong/ke-hoach/k1/ap-mau': PLAN() }));
    render(<QualityPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Áp mẫu cho hạng mục' }));
    const dialog = await screen.findByRole('dialog');
    const select = within(dialog).getByLabelText('Mẫu kế hoạch');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['BT-BE-TRU — Bê tông bệ trụ (mẫu ví dụ) (phiên bản 1, 2 dòng)']);
    fireEvent.click(within(dialog).getByLabelText('T3 — Trụ T3 giả lập'));
    fireEvent.click(within(dialog).getByLabelText('NEN — Nền đắp giả lập'));
    expect(within(dialog).getByText('Xem trước: sẽ sinh 4 mục')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Áp mẫu (4 mục)' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chat-luong/ke-hoach/k1/ap-mau')).toBe(true));
    const sent = JSON.parse(String(calls.find((c) => c.url === '/api/chat-luong/ke-hoach/k1/ap-mau')!.body));
    // Thứ tự theo cây: T3 (con của CAU) trước NEN.
    expect(sent).toEqual({ mauId: 't1', hangMucIds: ['n2', 'n3'] });
  });

  it('ghi nhận hộ chấp thuận điểm dừng: gửi vị trí, kết quả, tên người tư vấn giám sát, tệp bằng chứng của mục; lỗi máy chủ hiện nguyên văn', async () => {
    const { calls } = mockServer(planRoutes(['CHAT_LUONG_XEM', 'CHAT_LUONG_KE_HOACH'], PLAN('HIEU_LUC'), {
      '/api/tep': [{ id: 'f1', fileName: 'bien-ban-tvgs-gia-lap.pdf', sha256: 'x' }],
      'POST /api/chat-luong/ke-hoach-muc/i1/diem-dung': (init: RequestInit | undefined) => {
        const b = JSON.parse(String(init?.body));
        return b.tepId ? { body: { id: 'h1' } } : { status: 400, body: { message: 'Ghi nhận hộ phải có tệp bằng chứng.' } };
      },
    }));
    render(<QualityPage projectId="p1" tab="ke-hoach" />);
    const holds = await screen.findByRole('table', { name: 'Chấp thuận điểm dừng theo vị trí, đợt' });
    fireEvent.click(within(holds).getByRole('button', { name: 'Ghi nhận' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Vị trí \/ đợt/), { target: { value: 'Trụ T3 — đợt 1' } });
    fireEvent.change(within(dialog).getByLabelText(/Tên người của tư vấn giám sát/), { target: { value: 'TVGS giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi nhận' }));
    expect(await within(dialog).findByText('Ghi nhận hộ phải có tệp bằng chứng.')).toBeInTheDocument();
    await within(dialog).findByRole('option', { name: 'bien-ban-tvgs-gia-lap.pdf' });
    fireEvent.change(within(dialog).getByLabelText('Tệp bằng chứng của lần ghi này'), { target: { value: 'f1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi nhận' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const posts = calls.filter((c) => c.method === 'POST' && c.url === '/api/chat-luong/ke-hoach-muc/i1/diem-dung');
    expect(JSON.parse(String(posts.at(-1)!.body))).toEqual({ viTri: 'Trụ T3 — đợt 1', ketQua: 'CHAP_THUAN', lyDo: null, tenNguoiTvgs: 'TVGS giả lập', tepId: 'f1' });
  });

  it('kế hoạch chờ duyệt: không sửa được, có nút Duyệt, Trả lại (bắt lý do), Rút trình; nút Trình duyệt chỉ ở nháp', async () => {
    const { calls } = mockServer(planRoutes(['CHAT_LUONG_XEM', 'CHAT_LUONG_KE_HOACH'], PLAN('CHO_DUYET'), { 'POST /api/chat-luong/ke-hoach/k1/tra-lai': PLAN('NHAP') }));
    render(<QualityPage projectId="p1" tab="ke-hoach" />);
    await screen.findByRole('button', { name: 'Duyệt' });
    expect(screen.queryByRole('button', { name: 'Áp mẫu cho hạng mục' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trình duyệt' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rút trình' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Lý do/), { target: { value: 'Thiếu mục thí nghiệm' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trả lại kế hoạch' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chat-luong/ke-hoach/k1/tra-lai')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/chat-luong/ke-hoach/k1/tra-lai')!.body))).toEqual({ lyDo: 'Thiếu mục thí nghiệm' });
  });

  it('dự án chưa có kế hoạch: ô trống; người có quyền lập được kế hoạch', async () => {
    const { calls } = mockServer({
      '/api/toi': ME(['CHAT_LUONG_XEM', 'CHAT_LUONG_KE_HOACH']),
      '/api/du-an/p1/chat-luong/ke-hoach': [],
      'POST /api/du-an/p1/chat-luong/ke-hoach': { id: 'k9' },
      '/api/du-an/p1/chat-luong/ho-so': TREE,
      '/api/chat-luong/mau-ke-hoach': [],
      '/api/chat-luong/loai-thi-nghiem': [],
    });
    render(<QualityPage projectId="p1" tab="ke-hoach" />);
    expect(await screen.findByText('Dự án chưa có kế hoạch kiểm tra – thử nghiệm')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập kế hoạch' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/du-an/p1/chat-luong/ke-hoach')).toBe(true));
  });
});

// ------------------------------------------------------------ Quản trị → Chất lượng

describe('M31-5: Quản trị → Chất lượng', () => {
  it('mẫu kế hoạch: nút theo trạng thái (nháp: Sửa, Cho hiệu lực; hiệu lực: Ngừng, Phiên bản mới); phiên bản mới mở trình soạn của bản nháp', async () => {
    const draft = { ...TEMPLATES[0], id: 't2', phienBan: 2, trangThai: 'NHAP' };
    const { calls } = mockServer({
      '/api/chat-luong/mau-ke-hoach': [...TEMPLATES, { ...TEMPLATES[0], id: 't3', ma: 'NHAP-1', trangThai: 'NHAP' }],
      '/api/chat-luong/loai-thi-nghiem': [],
      'POST /api/chat-luong/mau-ke-hoach/t1/phien-ban-moi': draft,
      'PUT /api/chat-luong/mau-ke-hoach/t2': draft,
    });
    render(<QualityConfigTab />);
    const table = await screen.findByRole('table', { name: 'Mẫu kế hoạch' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]).queryByRole('button', { name: 'Sửa' })).toBeNull();
    expect(within(rows[0]).getByRole('button', { name: 'Ngừng' })).toBeInTheDocument();
    expect(within(rows[2]).getByRole('button', { name: 'Cho hiệu lực' })).toBeInTheDocument();
    expect(screen.getByText(/phần mềm không nạp sẵn số hiệu tiêu chuẩn/)).toBeInTheDocument();
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Phiên bản mới' }));
    expect(await screen.findByText('Sửa mẫu BT-BE-TRU — phiên bản 2 (nháp)')).toBeInTheDocument();
    expect(screen.getAllByText('Chưa đối chiếu').length).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/chat-luong/mau-ke-hoach/t2')).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body));
    expect(body.cacDong.map((l: { noiDung: string }) => l.noiDung)).toEqual(['Kiểm tra cốt thép', 'Lấy mẫu bê tông']);
    expect(Object.keys(body)).toEqual(['ten', 'loaiCongViec', 'cacDong']);
  });

  it('loại thí nghiệm: tuổi sai báo ngay, không gửi; tuổi đúng gửi dạng mảng số', async () => {
    const { calls } = mockServer({ '/api/chat-luong/loai-thi-nghiem': [], 'POST /api/chat-luong/loai-thi-nghiem': { id: 'tt1' } });
    render(<QualityConfigTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Loại thí nghiệm' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm loại' }));
    fireEvent.change(screen.getByLabelText(/^Mã/), { target: { value: 'NEN-BT' } });
    fireEvent.change(screen.getByLabelText(/^Tên/), { target: { value: 'Nén mẫu bê tông' } });
    fireEvent.change(screen.getByLabelText(/Các tuổi thí nghiệm/), { target: { value: '7, x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(screen.getByLabelText(/Các tuổi thí nghiệm/), { target: { value: '28, 7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ ma: 'NEN-BT', ten: 'Nén mẫu bê tông', donViKetQua: null, cacTuoi: [7, 28], soMauMotTo: null });
  });

  it('cấu hình: nhóm nguyên nhân mỗi dòng một nhóm, gửi không kèm macDinh', async () => {
    const config = { duyetLaiKhiSua: false, tuMoNcrKhiKhongDat: false, nhomNguyenNhan: ['Vật liệu', 'Khác'], hanSuaNgayMacDinh: 7, nhomHoSoHoanThanh: ['DIEM_DUNG', 'NCR'], macDinh: { x: 1 } };
    expect(Object.keys(qualityConfigBody(config as never))).not.toContain('macDinh');
    const { calls } = mockServer({ '/api/chat-luong/cau-hinh': config, 'PUT /api/chat-luong/cau-hinh': config });
    render(<QualityConfigTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Nhóm nguyên nhân, cấu hình' }));
    fireEvent.change(await screen.findByLabelText(/Nhóm nguyên nhân NCR/), { target: { value: 'Vật liệu\n\n Tay nghề \nKhác' } });
    fireEvent.click(screen.getByLabelText('Phiếu kiểm tra không đạt tự mở NCR'));
    fireEvent.click(screen.getByLabelText('Thí nghiệm'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toEqual({
      duyetLaiKhiSua: false, tuMoNcrKhiKhongDat: true, nhomNguyenNhan: ['Vật liệu', 'Tay nghề', 'Khác'], hanSuaNgayMacDinh: 7, nhomHoSoHoanThanh: ['DIEM_DUNG', 'NCR', 'THI_NGHIEM'],
    });
  });
});

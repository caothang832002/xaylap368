// M8-8 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-7): tài khoản ngoài của BÊN GIÁM SÁT (tư vấn giám sát, chủ đầu tư) dùng các trang
// Nhật ký, Nghiệm thu, Đề trình – hỏi đáp – tồn tại. Mỗi bài đều soát: trang CHỈ gọi các đường dẫn máy chủ đã mở cho tài khoản
// ngoài (danh sách OPEN bên dưới chép theo bài chốt ở tests/server/external-accounts.test.ts) và không hiện nút lập – sửa.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcceptanceRecord } from '../../app/web/src/acceptance/model';
import { App } from '../../app/web/src/App';
import { setToken } from '../../app/web/src/api';
import { externalPageAllowed, externalSignProblem, isSupervisor, loadProjectHeader, myPendingRole } from '../../app/web/src/external/model';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { AcceptanceDetailPage } from '../../app/web/src/pages/AcceptanceDetailPage';
import { AcceptanceProjectPage } from '../../app/web/src/pages/AcceptanceProjectPage';
import { DiaryDetailPage } from '../../app/web/src/pages/DiaryDetailPage';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { ExternalContractPage } from '../../app/web/src/pages/ExternalPortalPage';
import { FieldworkProjectPage } from '../../app/web/src/pages/FieldworkPage';
import { mockServer } from './helpers';

// Đường dẫn máy chủ mở cho bên giám sát (kể cả đường dẫn cần cờ theo dự án). Gọi ra ngoài danh sách này là lỗi của giao diện.
const OPEN: [string, RegExp][] = [
  ['GET', /^\/api\/toi$/],
  ['GET', /^\/api\/du-an$/],
  ['GET', /^\/api\/du-an\/[^/]+\/hang-muc$/],
  ['GET', /^\/api\/du-an\/[^/]+\/hop-dong$/],
  ['GET', /^\/api\/hop-dong\/[^/]+$/],
  ['GET', /^\/api\/hop-dong\/[^/]+\/boq(\?.*)?$/],
  ['GET', /^\/api\/tep(\?.*)?$/],
  ['GET', /^\/api\/tep\/[^/]+$/],
  ['POST', /^\/api\/tep$/],
  ['GET', /^\/api\/du-an\/[^/]+\/nhat-ky(\?.*)?$/],
  ['GET', /^\/api\/nhat-ky\/[^/]+$/],
  ['POST', /^\/api\/nhat-ky\/[^/]+\/(xac-nhan|tu-choi)$/],
  ['GET', /^\/api\/du-an\/[^/]+\/nghiem-thu\/bien-ban(\?.*)?$/],
  ['GET', /^\/api\/nghiem-thu\/bien-ban\/[^/]+$/],
  ['POST', /^\/api\/nghiem-thu\/bien-ban\/[^/]+\/(ky|tra-lai)$/],
  ['GET', /^\/api\/du-an\/[^/]+\/(de-trinh|hoi-dap|ton-tai)$/],
  ['GET', /^\/api\/(de-trinh|hoi-dap|ton-tai)\/[^/]+$/],
  ['POST', /^\/api\/(de-trinh|hoi-dap)\/[^/]+\/tra-loi$/],
  // M27-4: đề trình và tồn tại đọc trạng thái theo bên. Hỏi đáp cùng đường dẫn nhưng màn hình chưa gọi.
  ['GET', /^\/api\/du-an\/[^/]+\/trang-thai-ben(\?.*)?$/],
  ['GET', /^\/api\/(de-trinh|hoi-dap|ton-tai)\/[^/]+\/trang-thai-ben$/],
  ['POST', /^\/api\/(de-trinh|hoi-dap|ton-tai)\/[^/]+\/trang-thai-ben$/],
  // M12-12: tiến độ chỉ đọc khi dự án bật cờ chia sẻ.
  ['GET', /^\/api\/du-an\/[^/]+\/tien-do\/chia-se$/],
];
const closedCalls = (calls: { method: string; url: string }[]) => calls.filter((c) => !OPEN.some(([m, re]) => m === c.method && re.test(c.url))).map((c) => `${c.method} ${c.url}`);

const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, { id: 'p9', code: 'DA-GL-09', name: 'Dự án giả lập khác' }];
const QUYEN = ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'DE_TRINH_TRA_LOI', 'NGHIEM_THU_KY'];
const external = (vaiTro: string, quyen: string[] = QUYEN) => ({ id: 'u-ngoai', tenDangNhap: 'ngoai.gl', hoTen: 'Người ngoài giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro, duAnId: 'p1', quyen }], quyenCapRieng: [] });
const TVGS = external('TU_VAN_GIAM_SAT');
const CDT = external('CHU_DAU_TU');
const SUB = external('THAU_PHU', ['DU_AN_XEM']);
const WBS = [{ id: 'w1', code: 'T2', name: 'Trụ T2', children: [] }];
const closed = (message: string) => () => ({ status: 403, body: { message } });
const KHONG_MO = 'Tài khoản ngoài không được dùng chức năng này.';
// Máy chủ giả: đường dẫn chưa mở cho tư vấn giám sát đều trả 403 như máy chủ thật (hợp đồng: dự án chưa bật cờ).
const BASE = {
  '/api/toi': TVGS,
  '/api/du-an': PROJECTS,
  '/api/du-an/p1/hang-muc': WBS,
  '/api/du-an/p1/hop-dong': closed('Dự án chưa mở phần hợp đồng cho tư vấn giám sát.'),
  '/api/hop-dong/*': closed('Dự án chưa mở phần hợp đồng cho tư vấn giám sát.'),
  '/api/tep': [],
  '/api/du-an/p1': closed(KHONG_MO),
  '/api/du-an/p1/lenh-dung': closed(KHONG_MO),
  '/api/du-an/p1/nghiem-thu/cau-hinh': closed(KHONG_MO),
  '/api/du-an/p1/nghiem-thu/yeu-cau': closed(KHONG_MO),
};

const DIARY = {
  id: 'd1', projectId: 'p1', contractId: 'c1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', authorId: 'u-kt', status: 'CHO_XAC_NHAN',
  weatherMorning: 'Nắng', weatherAfternoon: null, weatherNight: null, generalNote: 'Thi công bình thường (giả lập)', syncKey: 'khoa-gl-01', round: 1,
  submittedAt: '2026-11-20T10:30:00.000Z', confirmedAt: null, correctsDiaryId: null, correctionReason: null,
  workLines: [{ id: 'l1', wbsNodeId: 'w1', boqLineKey: 'k1', location: 'Thân trụ', chainageFromM: null, chainageToM: null, description: 'Đổ bê tông thân trụ (giả lập)', quantity: '12.5000', unit: 'm3' }],
  resources: [], materials: [],
  incidents: [{ id: 'e1', type: 'AN_TOAN', severity: 'NANG', description: 'Sự việc giả lập', peopleInvolved: null, wbsNodeId: 'w1' }],
  confirmations: [{ id: 'x1', round: 1, role: 'CHI_HUY_TRUONG', decision: 'XAC_NHAN', at: '2026-11-20T11:00:00.000Z', comment: null }],
  nguoiLap: 'Kỹ thuật giả lập', thieuTruongBatBuoc: ['Thời tiết'], aiChoDuyet: 1, conThieuXacNhan: ['TU_VAN_GIAM_SAT'], dinhChinhBoi: [], canhBao: [],
};

function record(change: Partial<AcceptanceRecord> = {}): AcceptanceRecord {
  return {
    id: 'r1', projectId: 'p1', contractId: 'c1', requestId: null, type: 'CONG_VIEC', number: 'BB-GL-01', date: '2026-10-10T00:00:00.000Z', wbsNodeId: 'w1', location: 'Thân trụ',
    basisDrawings: 'BV-T2-01 (giả lập)', basisStandards: null, basisTests: null, basisMaterialCerts: null, diaryIds: [], internalRecordId: null,
    conclusion: 'DAT', defects: null, defectsDueDate: null, status: 'CHO_KY', authorId: 'u-kt', nguoiLap: 'Kỹ thuật giả lập', round: 1, submittedAt: '2026-10-10T03:00:00.000Z', signedAt: null, cancelReason: null,
    version: 1, previousVersionId: null, revisionReason: null, reacceptsId: null, signedHash: null,
    lines: [], signatures: [], tinhVaoLuyKe: false, canhBao: [], vaiTroKyBatBuoc: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], conThieuChuKy: ['TU_VAN_GIAM_SAT'],
    phienBanMoi: [], biThayTheBoiId: null, nghiemThuLai: [],
    ...change,
  } as AcceptanceRecord;
}

const due = { quaHan: false, soNgayQuaHan: 0 };
const SUBMITTAL = {
  id: 'dt1', projectId: 'p1', so: 'DT-0001', loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thi công thân trụ T2 (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', hangMucId: 'w1', trangThai: 'CHO_TRA_LOI', soVong: 1, nguoiLapId: 'u-kt',
  lapLuc: '2026-11-20T02:00:00.000Z', hanTraLoi: '2026-11-25T00:00:00.000Z', ...due, nguoiLap: 'Kỹ thuật giả lập', lyDoHuy: null, duocTrinhLai: false,
  vong: [{ id: 'v1', vong: 1, noiDung: 'Vòng 1: biện pháp đổ bê tông', hanTraLoi: '2026-11-25T00:00:00.000Z', nguoiTrinhId: 'u-kt', nguoiTrinh: 'Kỹ thuật giả lập', trinhLuc: '2026-11-20T03:00:00.000Z', ketQua: null, yKien: null, nguoiTraLoi: null, nguoiGhiNhan: null, traLoiLuc: null }],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};
const RFI = {
  id: 'h1', projectId: 'p1', so: 'HOI-0001', tieuDe: 'Chiều dài neo thép chờ (giả lập)', banVe: 'KC-T2-03 (giả lập)', viTri: 'Trụ T2', hangMucId: null, nguoiTraLoi: 'Tư vấn giám sát giả lập', hanTraLoi: '2026-11-28T00:00:00.000Z', trangThai: 'CHO_TRA_LOI',
  anhHuongChiPhi: null, anhHuongTienDo: null, ghiChuAnhHuong: null, nguoiHoiId: 'u-kt', lapLuc: '2026-11-25T02:00:00.000Z', ...due, nguoiHoi: 'Kỹ thuật giả lập', nguoiDong: null, dongLuc: null, lyDoHuy: null,
  luot: [{ id: 'l1', loai: 'HOI', noiDung: 'Bản vẽ không ghi chiều dài neo thép chờ D25.', nguoiTraLoi: null, nguoiGhi: 'Kỹ thuật giả lập', luc: '2026-11-25T02:00:00.000Z' }],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-11-25T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};
const ISSUE_ROW = { id: 't1', projectId: 'p1', so: 'TT-0001', loai: 'CHAT_LUONG', mucDo: 'NGHIEM_TRONG', tieuDe: 'Rỗ bề mặt thân trụ T2 (giả lập)', viTri: 'Trụ T2', hangMucId: 'w1', nguoiChiuTrachNhiem: 'Tổ bê tông giả lập', hanSua: '2026-12-05T00:00:00.000Z', trangThai: 'MO', soLanTraLai: 0, nguoiMoId: 'u-cht', moLuc: '2026-11-20T02:00:00.000Z', ...due };
const header = (s: object) => ({ ...s, vong: undefined, luot: undefined, lichSu: undefined });

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
  window.location.hash = '';
  try {
    localStorage.clear();
  } catch {
    // bỏ qua
  }
});

describe('M8-8: hàm thuần cho bên giám sát', () => {
  it('bên giám sát theo đúng dự án; trang mở cho tài khoản ngoài đóng theo mặc định; vai trò còn chờ; kiểm trước khi ký', async () => {
    expect(isSupervisor(TVGS, 'p1')).toBe(true);
    expect(isSupervisor(CDT, 'p1')).toBe(true);
    expect(isSupervisor(TVGS, 'p9')).toBe(false); // vai trò ở dự án khác không tính
    expect(isSupervisor(SUB, 'p1')).toBe(false);
    expect(isSupervisor(null)).toBe(false);

    for (const page of ['du-an', 'chi-tiet-du-an', 'hop-dong', 'tai-khoan']) for (const me of [TVGS, CDT, SUB]) expect(externalPageAllowed(page, me), page).toBe(true);
    for (const page of ['nhat-ky-du-an', 'nhat-ky', 'nghiem-thu-du-an', 'nghiem-thu', 'hien-truong-du-an']) {
      expect(externalPageAllowed(page, TVGS), page).toBe(true);
      expect(externalPageAllowed(page, CDT), page).toBe(true);
      expect(externalPageAllowed(page, SUB), page).toBe(false);
    }
    // Trang lập, sửa, tiền, kho, quản trị và trang chưa từng khai báo: đóng với mọi tài khoản ngoài.
    for (const page of ['lap-nhat-ky', 'dinh-chinh-nhat-ky', 'lap-nghiem-thu', 'sua-nghiem-thu', 'nhap-boq', 'thanh-toan-du-an', 'ky-thanh-toan', 'dong-tien-du-an', 'kho-du-an', 'phieu-kho', 'ho-so-du-an', 'bao-lanh', 'bao-hiem-bao-hanh-du-an', 'nhac-han', 'quan-tri', 'tong-quan', 'trang-them-sau-nay']) {
      for (const me of [TVGS, CDT, SUB]) expect(externalPageAllowed(page, me), page).toBe(false);
    }
    // M8-11 (docs/58 mục G.3): hồ sơ dự án mở cho bên giám sát và thầu phụ (máy chủ còn xét cờ và thư mục theo vai trò).
    for (const me of [TVGS, CDT, SUB]) expect(externalPageAllowed('kho-ho-so-du-an', me)).toBe(true);

    expect(myPendingRole(TVGS, 'p1', ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'])).toBe('TU_VAN_GIAM_SAT');
    expect(myPendingRole(TVGS, 'p1', ['CHU_DAU_TU'])).toBeNull(); // không ký, xác nhận thay bên khác
    expect(myPendingRole(TVGS, 'p9', ['TU_VAN_GIAM_SAT'])).toBeNull();
    expect(myPendingRole(TVGS, 'p1', undefined)).toBeNull();

    expect(externalSignProblem({ hinhThuc: 'KY_DIEN_TU', coTep: true })).toBeNull();
    expect(externalSignProblem({ hinhThuc: 'BAN_GIAY_QUET', coTep: false })).toMatch(/đính kèm tệp biên bản đã ký/);
    expect(externalSignProblem({ hinhThuc: 'DUYET_NOI_BO', coTep: true })).toMatch(/hình thức ký/);

    // Tên dự án: tài khoản ngoài lấy từ danh sách dự án được mời; người trong công ty lấy chi tiết dự án.
    const paths: string[] = [];
    const get = async <T,>(path: string): Promise<T> => {
      paths.push(path);
      return (path === '/du-an' ? PROJECTS : { code: 'DA-GL-01', name: 'Cầu vượt sông giả lập', investor: {} }) as T;
    };
    expect(await loadProjectHeader('p1', true, get)).toEqual({ code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' });
    await expect(loadProjectHeader('khong-duoc-moi', true, get)).rejects.toThrow('Không tìm thấy dự án.');
    await loadProjectHeader('p1', false, get);
    expect(paths).toEqual(['/du-an', '/du-an', '/du-an/p1']);
  });
});

describe('M8-8: nhật ký thi công với tài khoản ngoài', () => {
  it('danh sách: chỉ còn thẻ "Nhật ký theo ngày", có tên dự án, không có nút lập; không gọi nháp, lũy kế, lệnh dừng, chi tiết dự án', async () => {
    const { calls } = mockServer({ ...BASE, '/api/du-an/p1/nhat-ky': [{ id: 'd1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', status: 'CHO_XAC_NHAN', authorId: 'u-kt', nguoiLap: 'Kỹ thuật giả lập', correctsDiaryId: null, soDong: { congViec: 1, nhanLucThietBi: 0, vatTu: 0 } }] });
    // Gõ thẳng địa chỉ thẻ "Của tôi" hay "Lệnh dừng" cũng chỉ ra lịch nhật ký.
    render(<DiaryProjectPage projectId="p1" tab="lenh-dung" external />);
    expect(await screen.findByRole('heading', { name: 'Nhật ký thi công — Cầu vượt sông giả lập' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của nhật ký' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Nhật ký theo ngày']);
    expect(await screen.findByRole('table', { name: 'Lịch nhật ký' })).toBeInTheDocument();
    expect(screen.getByText(/Chỉ hiện nhật ký nhà thầu đã gửi xác nhận/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Lập nhật ký/ })).toBeNull();
    expect(screen.queryByText('Trạng thái đồng bộ')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(closedCalls(calls)).toEqual([]);
    expect(calls.some((c) => c.url.includes('cuaToi') || c.url.includes('lenh-dung') || c.url === '/api/du-an/p1')).toBe(false);
  });

  it('chi tiết: tư vấn giám sát xem được dù dự án chưa mở hợp đồng (số hợp đồng để trống, không báo lỗi), xác nhận đúng tư cách của mình; không có nút của người lập', async () => {
    const s = mockServer({ ...BASE, '/api/nhat-ky/d1': DIARY, 'POST /api/nhat-ky/d1/xac-nhan': { ...DIARY, status: 'DA_XAC_NHAN' }, 'POST /api/nhat-ky/d1/tu-choi': { ...DIARY, status: 'TU_CHOI' } });
    render(<DiaryDetailPage id="d1" external />);
    expect(await screen.findByText('DA-GL-01 — Cầu vượt sông giả lập')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Công việc trong ngày' });
    // Tên hạng mục lấy từ cây hạng mục (đường dẫn mở thêm cho bên giám sát ở M8-8).
    expect(await within(table).findByText('Trụ T2 · Thân trụ')).toBeInTheDocument();
    const box = await screen.findByRole('group', { name: 'Xác nhận nhật ký' });
    expect(box).toHaveTextContent('Bạn xác nhận với tư cách tư vấn giám sát.');
    expect(screen.queryByRole('alert')).toBeNull();
    // Không có thứ gì của người lập, không có lối sang lệnh dừng, không hiện ghi chú soạn thảo nội bộ.
    for (const name of ['Sửa nhật ký', 'Gửi xác nhận', 'Xóa nháp', 'Đính chính']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Đính chính' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Xem lệnh dừng' })).toBeNull();
    expect(screen.queryByRole('note', { name: 'Mục bắt buộc còn thiếu' })).toBeNull();
    expect(screen.queryByRole('note', { name: 'AI đề xuất chờ duyệt' })).toBeNull();

    fireEvent.click(within(box).getByRole('button', { name: 'Từ chối' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Từ chối thì cần ghi ý kiến');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.change(within(box).getByLabelText('Ý kiến (bắt buộc khi từ chối)'), { target: { value: 'Đã kiểm tra hiện trường (giả lập)' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/nhat-ky/d1/xac-nhan')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body))).toEqual({ yKien: 'Đã kiểm tra hiện trường (giả lập)' });
    expect(closedCalls(s.calls)).toEqual([]);
    expect(s.calls.some((c) => c.url === '/api/du-an/p1')).toBe(false);
  });

  it('chi tiết: lần gửi không còn chờ ý kiến của vai trò mình thì không có ô xác nhận (không xác nhận thay bên khác)', async () => {
    mockServer({ ...BASE, '/api/toi': CDT, '/api/hop-dong/*': { id: 'c1', number: 'HĐ-GL-01', dong: [] }, '/api/nhat-ky/d1': DIARY });
    render(<DiaryDetailPage id="d1" external />);
    expect(await screen.findByText(/Lần gửi này không còn chờ ý kiến của bạn/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Xác nhận nhật ký' })).toBeNull();
    // Chủ đầu tư xem được hợp đồng nhận thầu nên thấy số hợp đồng.
    expect(await screen.findByText('HĐ-GL-01')).toBeInTheDocument();
  });
});

describe('M8-8: nghiệm thu với tài khoản ngoài', () => {
  it('danh sách: chỉ còn thẻ "Biên bản", không có nút lập, bộ lọc không có "nháp"; không gọi yêu cầu, lũy kế, cấu hình ký', async () => {
    const { calls } = mockServer({ ...BASE, '/api/du-an/p1/nghiem-thu/bien-ban': [{ id: 'r1', number: 'BB-GL-01', version: 1, type: 'CONG_VIEC', date: '2026-10-10T00:00:00.000Z', location: 'Thân trụ', status: 'CHO_KY', conclusion: 'DAT', contractId: 'c1', reacceptsId: null, soDong: 2 }] });
    render(<AcceptanceProjectPage projectId="p1" tab="cau-hinh" external />);
    expect(await screen.findByRole('heading', { name: 'Nghiệm thu — Cầu vượt sông giả lập' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của nghiệm thu' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Biên bản']);
    const table = await screen.findByRole('table', { name: 'Biên bản nghiệm thu' });
    expect(within(table).getByRole('link', { name: 'BB-GL-01' })).toHaveAttribute('href', '#/nghiem-thu/r1');
    // Dự án chưa mở hợp đồng cho tư vấn giám sát: cột hợp đồng để trống, không báo lỗi.
    await waitFor(() => expect(within(table).getByText('BB-GL-01').closest('tr')).toHaveTextContent('—'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('link', { name: /Lập biên bản/ })).toBeNull();
    expect(within(screen.getByLabelText('Trạng thái')).queryByRole('option', { name: 'Nháp' })).toBeNull();
    expect(closedCalls(calls)).toEqual([]);
  });

  it('PL-15, PL-16: tư vấn giám sát ký bằng tài khoản của mình — bắt buộc kèm tệp đã ký, không có "duyệt nội bộ", không chọn vai trò khác; không gọi cấu hình ký', async () => {
    const s = mockServer({ ...BASE, '/api/nghiem-thu/bien-ban/r1': record(), 'POST /api/tep': { id: 'tep-1' }, 'POST /api/nghiem-thu/bien-ban/r1/ky': record({ status: 'DA_KY', conThieuChuKy: [] }) });
    render(<AcceptanceDetailPage id="r1" external />);
    const box = await screen.findByRole('group', { name: 'Ký biên bản' });
    expect(box).toHaveTextContent('Bạn ký với tư cách tư vấn giám sát');
    expect(box).toHaveTextContent(/không khẳng định giá trị pháp lý của chữ ký/);
    expect(within(box).queryByRole('button', { name: /Duyệt nội bộ/ })).toBeNull();
    expect(within(box).queryByRole('button', { name: /Ghi nhận chữ ký/ })).toBeNull();
    expect(within(within(box).getByLabelText('Hình thức ký')).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)).toEqual(['BAN_GIAY_QUET', 'KY_DIEN_TU']);
    for (const name of ['Sửa biên bản', 'Trình ký', 'Hủy biên bản', 'Lập phiên bản mới']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sửa biên bản' })).toBeNull();

    // Chưa kèm tệp: không gửi gì lên máy chủ.
    fireEvent.click(within(box).getByRole('button', { name: 'Ký biên bản' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Cần đính kèm tệp biên bản đã ký');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.change(within(box).getByLabelText('Hình thức ký'), { target: { value: 'KY_DIEN_TU' } });
    fireEvent.change(within(box).getByLabelText('Tệp biên bản đã ký'), { target: { files: [new File(['bản ký giả lập'], 'bb-gl-01-da-ky.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(within(box).getByRole('button', { name: 'Ký biên bản' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/nghiem-thu/bien-ban/r1/ky')).toBe(true));
    const posts = s.calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.url)).toEqual(['/api/tep', '/api/nghiem-thu/bien-ban/r1/ky']);
    expect((posts[0].body as FormData).get('doiTuong')).toBe('AcceptanceRecord');
    expect((posts[0].body as FormData).get('doiTuongId')).toBe('r1');
    // Không gửi `vaiTro`: máy chủ lấy đúng tư cách của tài khoản, không ký thay bên khác.
    expect(JSON.parse(String(posts[1].body))).toEqual({ hinhThuc: 'KY_DIEN_TU', tepDinhKemId: 'tep-1', yKien: null });
    expect(closedCalls(s.calls)).toEqual([]);
    expect(s.calls.some((c) => c.url.includes('cau-hinh') || c.url === '/api/du-an/p1')).toBe(false);
  });

  it('trả lại phải có ý kiến; biên bản không còn chờ chữ ký của vai trò mình thì không có ô ký', async () => {
    const s = mockServer({ ...BASE, '/api/nghiem-thu/bien-ban/r1': record(), '/api/nghiem-thu/bien-ban/r2': record({ id: 'r2', conThieuChuKy: ['CHU_DAU_TU'] }), 'POST /api/nghiem-thu/bien-ban/r1/tra-lai': record({ status: 'NHAP' }) });
    const first = render(<AcceptanceDetailPage id="r1" external />);
    const box = await screen.findByRole('group', { name: 'Ký biên bản' });
    fireEvent.click(within(box).getByRole('button', { name: 'Trả lại' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Trả lại thì cần ghi ý kiến');
    fireEvent.change(within(box).getByLabelText('Ý kiến (bắt buộc khi trả lại)'), { target: { value: 'Thiếu phiếu thí nghiệm (giả lập)' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/nghiem-thu/bien-ban/r1/tra-lai')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body))).toEqual({ yKien: 'Thiếu phiếu thí nghiệm (giả lập)' });
    first.unmount();

    render(<AcceptanceDetailPage id="r2" external />);
    expect(await screen.findByText(/Lần trình ký này không còn chờ chữ ký của bạn/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ký biên bản' })).toBeNull();
    expect(closedCalls(s.calls)).toEqual([]);
  });
});

describe('M8-8: đề trình, hỏi đáp, tồn tại với tài khoản ngoài', () => {
  it('đề trình: xem, tự trả lời (không có ô "tên người trả lời"), đính kèm được văn bản trả lời; không có form lập, nút hủy, trình lại', async () => {
    const s = mockServer({ ...BASE, '/api/du-an/p1/de-trinh': [header(SUBMITTAL)], '/api/de-trinh/dt1': SUBMITTAL, 'POST /api/de-trinh/dt1/tra-loi': { ...SUBMITTAL, trangThai: 'CHAP_THUAN' } });
    render(<FieldworkProjectPage projectId="p1" tab="de-trinh" itemId="dt1" external />);
    expect(await screen.findByRole('heading', { name: 'Đề trình, hỏi đáp, tồn tại — Cầu vượt sông giả lập' })).toBeInTheDocument();
    expect(await screen.findByText('Trả lời vòng 1')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tên người trả lời của bên nhận')).toBeNull();
    expect(screen.queryByText(/Ghi nhận trả lời/)).toBeNull();
    expect(screen.getByLabelText('Chọn tệp cho vòng 1')).toBeInTheDocument();
    for (const name of ['Trình', 'Trình lại', 'Hủy đề trình', 'Lưu đề trình đã sửa', 'Lập đề trình']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByLabelText('Tiêu đề đề trình')).toBeNull();

    fireEvent.change(screen.getByLabelText('Kết quả trả lời'), { target: { value: 'CHAP_THUAN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi trả lời' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/de-trinh/dt1/tra-loi')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body))).toEqual({ ketQua: 'CHAP_THUAN', yKien: null, nguoiTraLoi: null });
    expect(closedCalls(s.calls)).toEqual([]);
    expect(s.calls.some((c) => c.url === '/api/du-an/p1')).toBe(false);
  });

  it('hỏi đáp: tự trả lời câu hỏi; không có form hỏi, hỏi lại, đóng, hủy', async () => {
    const s = mockServer({ ...BASE, '/api/du-an/p1/hoi-dap': [header(RFI)], '/api/hoi-dap/h1': RFI, 'POST /api/hoi-dap/h1/tra-loi': { ...RFI, trangThai: 'DA_TRA_LOI' } });
    render(<FieldworkProjectPage projectId="p1" tab="hoi-dap" itemId="h1" external />);
    expect(await screen.findByText('Trả lời câu hỏi')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tên người trả lời')).toBeNull();
    for (const name of ['Hỏi lại', 'Đóng câu hỏi', 'Hủy câu hỏi', 'Gửi câu hỏi']) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.change(screen.getByLabelText('Nội dung trả lời'), { target: { value: 'Neo 40d theo ghi chú chung (giả lập).' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi câu trả lời' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/hoi-dap/h1/tra-loi')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body))).toMatchObject({ noiDung: 'Neo 40d theo ghi chú chung (giả lập).', nguoiTraLoi: null });
    expect(closedCalls(s.calls)).toEqual([]);
  });

  it('tồn tại: chỉ xem, không có form mở tồn tại', async () => {
    const { calls } = mockServer({ ...BASE, '/api/du-an/p1/ton-tai': [ISSUE_ROW] });
    render(<FieldworkProjectPage projectId="p1" tab="ton-tai" itemId={null} external />);
    expect(await screen.findByRole('link', { name: 'TT-0001' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mở tồn tại|Lưu tồn tại/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(closedCalls(calls)).toEqual([]);
  });
});

describe('M8-8: ứng dụng với tài khoản ngoài', () => {
  it('bên giám sát mở địa chỉ nhật ký của dự án: ứng dụng chờ biết loại tài khoản rồi mở bản cho tài khoản ngoài, không gọi đường dẫn nội bộ', async () => {
    const { calls } = mockServer({ ...BASE, '/api/du-an/p1/nhat-ky': [] });
    window.location.hash = '#/du-an/p1/nhat-ky';
    render(<App loadHealth={async () => ({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' })} />);
    expect(await screen.findByRole('heading', { name: 'Nhật ký thi công — Cầu vượt sông giả lập' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Lịch nhật ký' })).toBeInTheDocument();
    expect(closedCalls(calls)).toEqual([]);
  });

  it('gõ thẳng địa chỉ trang chưa mở (lập nhật ký, kho; thầu phụ vào nhật ký): hiện lời báo, không vẽ trang, không gọi máy chủ cho trang đó', async () => {
    for (const [me, hash] of [[TVGS, '#/du-an/p1/nhat-ky/lap'], [TVGS, '#/du-an/p1/kho'], [SUB, '#/du-an/p1/nhat-ky']] as const) {
      const { calls } = mockServer({ ...BASE, '/api/toi': me });
      window.location.hash = hash;
      const view = render(<App loadHealth={async () => ({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' })} />);
      expect(await screen.findByText('Phần này không mở cho tài khoản của bạn')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Về danh sách dự án' })).toHaveAttribute('href', '#/du-an');
      await waitFor(() => expect(screen.queryByRole('heading', { name: /Nhật ký thi công|Lập nhật ký|Vật tư kho/ })).toBeNull());
      expect(calls.filter((c) => /nhat-ky|kho|lenh-dung/.test(c.url))).toEqual([]);
      view.unmount();
      vi.unstubAllGlobals();
    }
  });

  it('điện thoại: ngăn menu có lối sang trang tài khoản (tên người dùng ở thanh trên bị ẩn cho gọn)', async () => {
    mockServer({ ...BASE });
    render(
      <AppShell me={TVGS} route={{ page: 'tai-khoan' }} onLogout={() => undefined}>
        <p>nội dung</p>
      </AppShell>,
    );
    const link = screen.getByRole('link', { name: 'Tài khoản của tôi' });
    expect(link).toHaveAttribute('href', '#/tai-khoan');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link.className).toContain('bo-cuc-chi-dien-thoai');
  });

  it('trang hợp đồng rút gọn: chủ đầu tư, thầu phụ tải được tệp hợp đồng; tư vấn giám sát không có khối tệp và không gọi đường dẫn tệp', async () => {
    const CONTRACT = { id: 'c1', number: 'HĐ-GL-01', title: null, direction: 'NHAN_THAU', signedDate: '2026-08-01T00:00:00.000Z', projectId: 'p1', partyA: { name: 'Ban quản lý dự án giả lập' }, partyB: { name: 'Xây lắp 368 (giả lập)' } };
    const routes = { '/api/hop-dong/c1/boq': { phienBan: null, dong: [], tong: null }, '/api/hop-dong/c1': CONTRACT, '/api/tep/t1': { ok: true }, '/api/tep': [{ id: 't1', fileName: 'hop-dong-gia-lap.pdf', createdAt: '2026-08-02T00:00:00.000Z' }] };
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:gia-lap', revokeObjectURL: () => undefined }));
    for (const me of [CDT, SUB]) {
      const { calls } = mockServer(routes);
      const view = render(<ExternalContractPage id="c1" tab="thong-tin" me={me} />);
      const list = await screen.findByRole('list', { name: 'Tệp của hợp đồng' });
      fireEvent.click(within(list).getByRole('button', { name: 'hop-dong-gia-lap.pdf' }));
      await waitFor(() => expect(calls.some((c) => c.url === '/api/tep/t1')).toBe(true));
      expect(calls.some((c) => c.url === '/api/tep?doiTuong=Contract&doiTuongId=c1')).toBe(true);
      expect(calls.every((c) => c.method === 'GET')).toBe(true); // chỉ tải về, không đính kèm
      view.unmount();
    }
    const { calls } = mockServer(routes);
    render(<ExternalContractPage id="c1" tab="thong-tin" me={TVGS} />);
    expect(await screen.findByRole('heading', { name: /Hợp đồng HĐ-GL-01/ })).toBeInTheDocument();
    expect(await screen.findByText('Hợp đồng chưa có bảng khối lượng đang hiệu lực.')).toBeInTheDocument();
    expect(screen.queryByText('Tệp của hợp đồng')).toBeNull();
    expect(calls.some((c) => c.url.startsWith('/api/tep'))).toBe(false);
  });
});

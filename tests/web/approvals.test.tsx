// M14-3 (docs/51 mục M14.6): màn hình "Chờ tôi duyệt", số đếm trên menu, khung "Luồng duyệt" dùng chung đặt vào trang chứng từ.
// Giao diện không tự quyết ai được duyệt: danh sách, cấp, người được chờ, số tiền (đã che) đều do máy chủ trả. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ApprovalFlow } from '../../app/web/src/approvals/ApprovalFlow';
import { documentPath, roleNames, waitingText, waitText, type FlowLevel, type FlowRound, type InboxItem } from '../../app/web/src/approvals/model';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { ApprovalInboxPage } from '../../app/web/src/pages/ApprovalInboxPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const DIRECTOR = { id: 'u1', hoTen: 'Giám đốc dự án giả lập', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'THAY_DOI_DUYET'] }], quyenCapRieng: [] };
const EXTERNAL = { id: 'u9', hoTen: 'Tư vấn giám sát giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] };
const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }];

const item = (change: Partial<InboxItem>): InboxItem => ({
  id: 'r1', loai: 'THAY_DOI_HOP_DONG', tenLoai: 'Thay đổi hợp đồng', chungTuId: 'c1', tieuDe: 'Thay đổi PS-001', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', soTien: '300000000',
  nguoiTrinh: { id: 'u2', hoTen: 'Phòng hợp đồng giả lập' }, trinhLuc: '2026-11-27T02:00:00.000Z', choTu: '2026-11-27T02:00:00.000Z', soGioCho: 30, cap: 2, tongCap: 2, cuaToi: true, thayCho: [], ...change,
});
const level = (change: Partial<FlowLevel>): FlowLevel => ({ cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, buoc: [], dangCho: null, ...change });
const round = (change: Partial<FlowRound>): FlowRound => ({
  id: 'r1', loai: 'THAY_DOI_HOP_DONG', tenLoai: 'Thay đổi hợp đồng', lan: 1, trangThai: 'DANG_DUYET', capDangCho: 2, bangHanMuc: { id: null, phienBan: 0, macDinh: true, bac: 1 }, nguoiTrinh: { id: 'u2', hoTen: 'Phòng hợp đồng giả lập' },
  trinhLuc: '2026-11-27T02:00:00.000Z', ketThucLuc: null, lyDoHuy: null, cap: [], ...change,
});

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M14-3: hàm thuần, đường dẫn, mục menu', () => {
  it('đường dẫn trang chứng từ gốc theo loại; loại chưa có trang riêng thì không có đường dẫn', () => {
    expect(documentPath('THAY_DOI_HOP_DONG', 'c1', 'p1')).toBe('thay-doi/c1');
    expect(documentPath('KY_THANH_TOAN', 'k1', 'p1')).toBe('thanh-toan/k1');
    expect(documentPath('DON_MUA', 'o1', 'p1')).toBe('du-an/p1/kho/don-mua/o1');
    expect(documentPath('DE_XUAT_VAT_TU', 'd1', 'p1')).toBe('du-an/p1/kho/de-xuat/d1');
    expect(documentPath('HOA_DON_NCC_TRA', 'h1', 'p1')).toBe('du-an/p1/kho/hoa-don/h1');
    expect(documentPath('DU_TOAN_NOI_BO', 'b1', 'p1')).toBe('du-an/p1/chi-phi/du-toan');
    expect(documentPath('BASELINE_TIEN_DO', 'x1', 'p1')).toBe('du-an/p1/tien-do');
    expect([documentPath('KHAC', 'TT-01', 'p1'), documentPath('DON_MUA', 'o1', null)]).toEqual([null, null]);
    for (const path of ['thay-doi/c1', 'thanh-toan/k1', 'du-an/p1/kho/don-mua/o1', 'du-an/p1/chi-phi/du-toan', 'du-an/p1/tien-do']) expect(parseRoute(`#/${path}`).page).not.toBe('du-an');
  });

  it('thời gian chờ, vai trò, câu "đang chờ ai" (gồm người duyệt thay)', () => {
    expect([waitText(0), waitText(5), waitText(24), waitText(51)]).toEqual(['chưa đến 1 giờ', '5 giờ', '1 ngày', '2 ngày 3 giờ']);
    expect(roleNames(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'VAI_TRO_LA'])).toBe('Giám đốc dự án, Ban giám đốc, VAI_TRO_LA');
    const waiting = level({ dangCho: { nguoiDuyet: [{ id: 'u1', hoTen: 'Ban giám đốc giả lập' }], nguoiDuocUyQuyen: [{ id: 'u3', hoTen: 'Phó giám đốc giả lập', thayCho: { id: 'u1', hoTen: 'Ban giám đốc giả lập' } }] } });
    expect(waitingText(waiting)).toBe('Đang chờ: Ban giám đốc giả lập, Phó giám đốc giả lập (thay Ban giám đốc giả lập)');
    expect(waitingText(level({ dangCho: { nguoiDuyet: [], nguoiDuocUyQuyen: [] } }))).toContain('cần gán vai trò hoặc ủy quyền');
  });

  it('đường dẫn #/cho-toi-duyet; mục menu ở nhóm Chung, có số đếm; tài khoản nội bộ thấy, tài khoản ngoài không', () => {
    expect(parseRoute('#/cho-toi-duyet')).toEqual({ page: 'cho-toi-duyet' });
    const entry = MENU.find((g) => g.title === 'Chung')!.items.find((i) => i.id === 'cho-toi-duyet')!;
    expect([entry.countKey, entry.needsProject ?? false]).toEqual(['cho-toi-duyet', false]);
    const has = (me: object) => visibleMenu(me as never).some((g) => g.items.some((i) => i.id === 'cho-toi-duyet'));
    expect([has(DIRECTOR), has(EXTERNAL)]).toEqual([true, false]);
  });
});

describe('M14-3: màn hình Chờ tôi duyệt và khung Luồng duyệt', () => {
  it('danh sách: loại, chứng từ, dự án, số tiền (máy chủ che thì "—"), chờ bao lâu, cấp mấy/mấy, duyệt thay; "Mở" sang trang gốc; lọc gửi lên máy chủ', async () => {
    const { calls } = mockServer({
      '/api/cho-toi-duyet': (_init: unknown, url: string) => ({
        body: {
          tong: 2,
          cacLoai: [{ loai: 'THAY_DOI_HOP_DONG', ten: 'Thay đổi hợp đồng' }, { loai: 'KHAC', ten: 'Tờ trình khác' }],
          muc: url.includes('loai=KHAC') ? [] : [item({}), item({ id: 'r2', loai: 'KHAC', tenLoai: 'Tờ trình khác', chungTuId: 'TT-01', tieuDe: 'Tờ trình mua máy phát (giả lập)', soTien: null, soGioCho: 3, cap: 1, tongCap: 1, cuaToi: false, thayCho: [{ id: 'u5', hoTen: 'Giám đốc khác giả lập' }] })],
        },
      }),
      '/api/du-an': PROJECTS,
    });
    render(<ApprovalInboxPage />);
    const table = await screen.findByRole('table', { name: 'Chứng từ đang chờ tôi duyệt' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Thay đổi PS-001');
    expect(rows[0]).toHaveTextContent('DA-GL-01');
    expect(rows[0]).toHaveTextContent('300.000.000');
    expect(rows[0]).toHaveTextContent('1 ngày 6 giờ');
    expect(rows[0]).toHaveTextContent('2/2');
    expect(within(rows[0]).getByRole('link', { name: /Mở để duyệt/ })).toHaveAttribute('href', '#/thay-doi/c1');
    expect(rows[1]).toHaveTextContent('—');
    expect(rows[1]).toHaveTextContent('Thay Giám đốc khác giả lập');
    expect(rows[1]).toHaveTextContent('Chưa có trang riêng');
    expect(screen.getByText('Đang chờ tôi').closest('.ui-so-lieu')).toHaveTextContent('2');

    const kind = screen.getByLabelText('Loại chứng từ');
    (kind as HTMLSelectElement).value = 'KHAC';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => expect(calls.some((c) => c.url.includes('/api/cho-toi-duyet?loai=KHAC'))).toBe(true));
    expect(await screen.findByText('Không có chứng từ nào chờ bạn duyệt.')).toBeInTheDocument();
  });

  it('khung Luồng duyệt: lần trình mới nhất — các cấp, ai đã duyệt, duyệt thay cho ai, đang chờ ai; lần trước gập lại; chưa trình thì không hiện', async () => {
    mockServer({
      '/api/luong-duyet': {
        lanTrinh: [
          round({ lan: 1, id: 'r0', trangThai: 'TRA_LAI', capDangCho: null, cap: [level({ buoc: [{ quyetDinh: 'TRA_LAI', nguoi: { id: 'u1', hoTen: 'Giám đốc dự án giả lập' }, thayCho: null, yKien: 'Bổ sung bản vẽ', luc: '2026-11-26T02:00:00.000Z' }] })] }),
          round({
            lan: 2,
            cap: [
              level({ buoc: [{ quyetDinh: 'DUYET', nguoi: { id: 'u3', hoTen: 'Phó giám đốc giả lập' }, thayCho: { id: 'u1', hoTen: 'Giám đốc dự án giả lập' }, yKien: null, luc: '2026-11-27T03:00:00.000Z' }] }),
              level({ cap: 2, vaiTro: ['BAN_GIAM_DOC'], dangCho: { nguoiDuyet: [{ id: 'u4', hoTen: 'Ban giám đốc giả lập' }], nguoiDuocUyQuyen: [] } }),
            ],
          }),
        ],
      },
    });
    render(<ApprovalFlow loai="THAY_DOI_HOP_DONG" chungTuId="c1" />);
    const levels = await screen.findByRole('list', { name: 'Các cấp duyệt lần trình 2' });
    const items = within(levels).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Cấp 1/2: Giám đốc dự án');
    expect(items[0]).toHaveTextContent('Đã duyệt');
    expect(items[0]).toHaveTextContent('duyệt thay cho Giám đốc dự án giả lập');
    expect(items[1]).toHaveTextContent('Cấp 2/2: Ban giám đốc');
    expect(items[1]).toHaveTextContent('Đang chờ: Ban giám đốc giả lập');
    expect(screen.getAllByText(/bảng hạn mức mặc định/).length).toBeGreaterThan(0);
    expect(screen.getByText('Các lần trình trước (1)')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Các cấp duyệt lần trình 1' })).toHaveTextContent('Bổ sung bản vẽ');

    vi.unstubAllGlobals();
    mockServer({ '/api/luong-duyet': { lanTrinh: [] } });
    const { container } = render(<ApprovalFlow loai="DU_TOAN_NOI_BO" chungTuId="b1" />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('khung bố cục: mục "Chờ tôi duyệt" hiện số chứng từ đang chờ; không có gì chờ thì không hiện số', async () => {
    mockServer({ '/api/du-an': PROJECTS, '/api/nhac-han': { muc: [] }, '/api/cho-toi-duyet': { tong: 3, cacLoai: [], muc: [] } });
    const { unmount } = render(<AppShell me={DIRECTOR as never} route={{ page: 'cho-toi-duyet' }} onLogout={() => undefined}><p>Nội dung</p></AppShell>);
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' }));
    const link = screen.getByRole('link', { name: /Chờ tôi duyệt/ });
    await waitFor(() => expect(within(link).getByLabelText('3 mục')).toHaveTextContent('3'));
    expect(link).toHaveAttribute('aria-current', 'page');
    unmount();
    vi.unstubAllGlobals();
    mockServer({ '/api/du-an': PROJECTS, '/api/nhac-han': { muc: [] }, '/api/cho-toi-duyet': { tong: 0, cacLoai: [], muc: [] } });
    render(<AppShell me={DIRECTOR as never} route={{ page: 'du-an' }} onLogout={() => undefined}><p>Nội dung</p></AppShell>);
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /Chờ tôi duyệt/ })).toBeInTheDocument());
    expect(within(screen.getByRole('link', { name: /Chờ tôi duyệt/ })).queryByLabelText(/mục$/)).toBeNull();
  });
});

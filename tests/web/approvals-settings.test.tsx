// M14-3b (docs/51 mục M14.6 màn hình 1 phần điện thoại, 2, 3, 4): cấu hình hạn mức duyệt, ủy quyền duyệt, khung Luồng duyệt ở đơn mua,
// đề xuất vật tư, hóa đơn nhà cung cấp, baseline; ô "Chờ tôi duyệt" trên trang chủ điện thoại. Giao diện không tự quyết quyền: bảng hợp lệ,
// ai duyệt bảng, ai được ủy quyền đều do máy chủ kiểm (đã có kiểm thử máy chủ M14-1). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ApprovalInboxTile } from '../../app/web/src/approvals/ApprovalInboxTile';
import { canSeePolicies } from '../../app/web/src/approvals/ApprovalTabs';
import {
  conditionText,
  delegationPayload,
  draftFromTiers,
  levelText,
  policyPayload,
  scopeText,
  tierConditionText,
  type Delegation,
  type DelegationDraft,
  type PolicyList,
  type PolicyVersion,
  type Tier,
} from '../../app/web/src/approvals/settings-model';
import { MENU } from '../../app/web/src/layout/menu';
import { ApprovalDelegationsPage } from '../../app/web/src/pages/ApprovalDelegationsPage';
import { ApprovalPoliciesPage } from '../../app/web/src/pages/ApprovalPoliciesPage';
import { OrdersTab } from '../../app/web/src/pages/StockPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [role('QUAN_TRI', ['HAN_MUC_CAU_HINH', 'UY_QUYEN_QUAN_LY', 'UY_QUYEN_LAP'])], quyenCapRieng: [] };
const BOARD = { id: 'u-board', hoTen: 'Ban giám đốc giả lập', vaiTro: [role('BAN_GIAM_DOC', ['HAN_MUC_DUYET', 'UY_QUYEN_LAP', 'UY_QUYEN_QUAN_LY'])], quyenCapRieng: [] };
const DIRECTOR = { id: 'u-dir', hoTen: 'Giám đốc dự án giả lập', vaiTro: [role('GIAM_DOC_DU_AN', ['UY_QUYEN_LAP', 'DU_AN_XEM', 'DON_MUA_XEM'], 'p1')], quyenCapRieng: [] };
const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }];

const lvl = (cap: number, vaiTro: string[], extra: object = {}) => ({ cap, vaiTro, phamVi: 'THEO_DU_AN' as const, cach: 'MOT_NGUOI' as const, soGioNhac: 24, ...extra });
const DEFAULT_ORDER_TIERS: Tier[] = [
  { bac: 1, dieuKien: [{ loai: 'SO_TIEN', den: '500000000' }], cap: [lvl(1, ['GIAM_DOC_DU_AN'])] },
  { bac: 2, dieuKien: [], cap: [lvl(1, ['BAN_GIAM_DOC'], { phamVi: 'TOAN_CONG_TY' })] },
];
const version = (change: Partial<PolicyVersion>): PolicyVersion => ({
  id: 'pol1', loai: 'DON_MUA', tenLoai: 'Đơn mua', phienBan: 1, hieuLucTu: '2026-12-01', trangThai: 'CHO_DUYET', dangApDung: false, soQuyetDinh: 'QĐ 01/2026 giả lập', canCu: null, ghiChu: null,
  nguoiLapId: 'u-admin', trinhLuc: '2026-11-28T02:00:00.000Z', nguoiDuyetId: null, duyetLuc: null, bac: DEFAULT_ORDER_TIERS, ...change,
});
const policyList = (versions: PolicyVersion[]): PolicyList => ({
  ghiChu: 'Mặc định do phần mềm đặt để giữ cách duyệt hiện có, chưa phải quy chế của 368.',
  loai: [
    { loai: 'DE_XUAT_VAT_TU', tenLoai: 'Đề xuất vật tư', soTien: 'KHONG', dangDungMacDinh: true, macDinh: { ghiChu: 'Mặc định do phần mềm đặt để giữ cách duyệt hiện có, chưa phải quy chế của 368.', bac: [{ bac: 1, dieuKien: [], cap: [lvl(1, ['GIAM_DOC_DU_AN', 'QUAN_TRI'])] }] }, phienBan: [] },
    { loai: 'DON_MUA', tenLoai: 'Đơn mua', soTien: 'SAU_THUE', dangDungMacDinh: !versions.some((v) => v.dangApDung), macDinh: { ghiChu: 'Mặc định do phần mềm đặt để giữ cách duyệt hiện có, chưa phải quy chế của 368.', bac: DEFAULT_ORDER_TIERS }, phienBan: versions },
  ],
});
const delegation = (change: Partial<Delegation>): Delegation => ({
  id: 'd1', nguoiUyQuyen: { id: 'u-dir', hoTen: 'Giám đốc dự án giả lập' }, nguoiDuocUyQuyen: { id: 'u-pho', hoTen: 'Phó giám đốc giả lập' }, loaiChungTu: ['DON_MUA'], tenLoai: ['Đơn mua'], duAnIds: ['p1'], tranSoTien: '200000000',
  tuLuc: '2026-11-28T01:00:00.000Z', denLuc: '2026-12-05T01:00:00.000Z', lyDo: 'Đi công tác (giả lập)', vanBan: null, trangThai: 'HIEU_LUC', nguoiLapId: 'u-dir', lapLuc: '2026-11-28T00:00:00.000Z', thuHoiLuc: null, ...change,
});
const sent = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M14-3b: hàm thuần cấu hình hạn mức và ủy quyền, đường dẫn', () => {
  it('câu đọc của điều kiện, bậc, cấp; bảng → bản nháp (bậc cuối luôn "mọi trường hợp còn lại"); bản nháp → nội dung gửi', () => {
    expect(conditionText({ loai: 'SO_TIEN', den: '500000000' })).toBe('số tiền đến 500.000.000 đồng');
    expect(conditionText({ loai: 'SO_TIEN', tu: '500000001' })).toBe('số tiền từ 500.000.001 đồng trở lên');
    expect(conditionText({ loai: 'TY_LE_HOP_DONG', vuotPhanVan: 500 })).toBe('vượt 5% giá hợp đồng');
    expect(conditionText({ loai: 'SO_NGAY', vuot: 30 })).toBe('gia hạn trên 30 ngày');
    expect(conditionText({ loai: 'NGUON_VON', thuoc: ['DAU_TU_CONG'] })).toBe('nguồn vốn Đầu tư công');
    expect(tierConditionText({ dieuKien: [{ loai: 'TY_LE_HOP_DONG', vuotPhanVan: 500 }, { loai: 'SO_NGAY', vuot: 30 }] })).toBe('Khi vượt 5% giá hợp đồng hoặc gia hạn trên 30 ngày');
    expect(tierConditionText({ dieuKien: [] })).toBe('Mọi trường hợp còn lại');
    expect(levelText(lvl(2, ['BAN_GIAM_DOC'], { phamVi: 'TOAN_CONG_TY', cach: 'TAT_CA', soGioNhac: 48 }))).toBe('Cấp 2: Ban giám đốc (người có vai trò toàn công ty, cần tất cả, nhắc sau 48 giờ)');

    const draft = draftFromTiers(DEFAULT_ORDER_TIERS, '2026-12-01');
    expect(draft.bac).toHaveLength(2);
    expect(draft.bac[0]!.dieuKien[0]).toMatchObject({ loai: 'SO_TIEN', den: '500.000.000', tu: '' });
    expect(draftFromTiers([{ bac: 1, dieuKien: [{ loai: 'SO_TIEN', den: '1' }], cap: [lvl(1, ['GIAM_DOC_DU_AN'])] }], '2026-12-01').bac.at(-1)!.dieuKien).toEqual([]);
    const ratio = draftFromTiers([{ bac: 1, dieuKien: [{ loai: 'TY_LE_HOP_DONG', vuotPhanVan: 333 }], cap: [lvl(1, ['GIAM_DOC_DU_AN'])] }, { bac: 2, dieuKien: [], cap: [lvl(1, ['BAN_GIAM_DOC'])] }], '2026-12-01');
    expect(ratio.bac[0]!.dieuKien[0]!.phanTram).toBe('3,33');

    // Gửi lên: tiền là chuỗi số nguyên đồng (bỏ dấu chấm), tỷ lệ theo phần vạn, bậc cuối không điều kiện.
    expect(policyPayload(ratio).bac[0]!.dieuKien).toEqual([{ loai: 'TY_LE_HOP_DONG', vuotPhanVan: 333 }]);
    expect(policyPayload(draft)).toEqual({
      hieuLucTu: '2026-12-01', soQuyetDinh: null, canCu: null, ghiChu: null,
      bac: [
        { dieuKien: [{ loai: 'SO_TIEN', tu: null, den: '500000000' }], cap: [{ vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 }] },
        { dieuKien: [], cap: [{ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24 }] },
      ],
    });
    // Lỗi nhập báo bằng tiếng Việt trước khi gửi (máy chủ vẫn kiểm lại).
    const bad = (change: (d: typeof draft) => void) => {
      const d = structuredClone(draft);
      change(d);
      return () => policyPayload(d);
    };
    expect(bad((d) => (d.bac[0]!.dieuKien = []))).toThrow('Bậc 1 chưa có điều kiện');
    expect(bad((d) => Object.assign(d.bac[0]!.dieuKien[0]!, { tu: '600.000.000' }))).toThrow('"từ" lớn hơn "đến"');
    expect(bad((d) => Object.assign(d.bac[0]!.dieuKien[0]!, { den: '' }))).toThrow('phải có "từ" hoặc "đến"');
    expect(bad((d) => (d.bac[1]!.cap[0]!.vaiTro = []))).toThrow('Bậc 2, cấp 1: phải chọn ít nhất một vai trò');
    expect(bad((d) => (d.bac[1]!.cap[0]!.soGioNhac = '0'))).toThrow('số giờ chờ trước khi nhắc');
    expect(bad((d) => (d.hieuLucTu = ''))).toThrow('ngày hiệu lực');
  });

  it('ủy quyền: nội dung gửi (lập cho mình, lập hộ phải có văn bản), thời hạn, trần; câu phạm vi', () => {
    const base: DelegationDraft = { nguoiUyQuyenId: 'u-dir', nguoiDuocUyQuyenId: 'u-pho', loaiChungTu: ['DON_MUA'], duAnIds: [], tranSoTien: '200.000.000', tuLuc: '2026-12-01T08:00', denLuc: '2026-12-05T17:00', lyDo: ' Đi công tác ', vanBan: '' };
    const own = delegationPayload(base, 'u-dir');
    expect(own).toMatchObject({ nguoiDuocUyQuyenId: 'u-pho', loaiChungTu: ['DON_MUA'], duAnIds: [], tranSoTien: '200000000', lyDo: 'Đi công tác', vanBan: null });
    expect(own).not.toHaveProperty('nguoiUyQuyenId');
    expect(new Date(own.tuLuc).getTime()).toBe(new Date('2026-12-01T08:00').getTime());
    expect(delegationPayload({ ...base, tranSoTien: '' }, 'u-dir').tranSoTien).toBeNull();
    expect(() => delegationPayload({ ...base, nguoiDuocUyQuyenId: 'u-dir' }, 'u-dir')).toThrow('Không tự ủy quyền cho chính mình');
    expect(() => delegationPayload({ ...base, denLuc: '2026-11-30T08:00' }, 'u-dir')).toThrow('kết thúc phải sau');
    expect(() => delegationPayload({ ...base, lyDo: ' ' }, 'u-dir')).toThrow('lý do');
    expect(() => delegationPayload({ ...base, nguoiUyQuyenId: 'u-other' }, 'u-admin')).toThrow('phải ghi văn bản');
    expect(delegationPayload({ ...base, nguoiUyQuyenId: 'u-other', vanBan: 'Giấy ủy quyền số 12 (giả lập)' }, 'u-admin')).toMatchObject({ nguoiUyQuyenId: 'u-other', vanBan: 'Giấy ủy quyền số 12 (giả lập)' });
    expect(scopeText(delegation({}), () => 'DA-GL-01')).toBe('Đơn mua; dự án DA-GL-01; trần 200.000.000 đồng mỗi chứng từ');
    expect(scopeText(delegation({ tenLoai: [], duAnIds: [], tranSoTien: null }), () => '')).toBe('mọi loại chứng từ; mọi dự án; không đặt trần');
  });

  it('đường dẫn #/uy-quyen, #/han-muc thuộc mục "Chờ tôi duyệt"; thẻ Hạn mức duyệt chỉ cho người cấu hình hoặc duyệt bảng', () => {
    expect([parseRoute('#/uy-quyen'), parseRoute('#/han-muc')]).toEqual([{ page: 'uy-quyen' }, { page: 'han-muc' }]);
    const entry = MENU.flatMap((g) => g.items).find((i) => i.id === 'cho-toi-duyet')!;
    expect(entry.pages).toEqual(['cho-toi-duyet', 'uy-quyen', 'han-muc']);
    expect([canSeePolicies(ADMIN), canSeePolicies(BOARD), canSeePolicies(DIRECTOR), canSeePolicies(null)]).toEqual([true, true, false, true]);
  });
});

describe('M14-3b: màn hình Hạn mức duyệt', () => {
  it('bảng mặc định ghi rõ "chưa phải quy chế của 368"; lập phiên bản mới chép từ bảng đang áp dụng, thêm bậc, lưu nháp gửi đúng nội dung', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/han-muc': policyList([]),
      '/api/du-an': PROJECTS,
      'POST /api/han-muc': () => ({ status: 201, body: version({ trangThai: 'NHAP' }) }),
    });
    render(<ApprovalPoliciesPage />);
    expect(await screen.findByText('Đang dùng bảng mặc định')).toBeInTheDocument();
    expect(screen.getAllByText(/chưa phải quy chế của 368/).length).toBeGreaterThan(0);
    // Mặc định chọn loại đầu tiên; đổi sang Đơn mua.
    fireEvent.change(screen.getByLabelText('Loại chứng từ'), { target: { value: 'DON_MUA' } });
    const current = await screen.findByRole('table', { name: 'Bậc và cấp đang áp dụng — Đơn mua' });
    expect(within(current).getByText('Khi số tiền đến 500.000.000 đồng')).toBeInTheDocument();
    expect(within(current).getByText(/Cấp 1: Ban giám đốc \(người có vai trò toàn công ty/)).toBeInTheDocument();
    expect(screen.getByText('Chưa có phiên bản nào')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lập phiên bản mới' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập phiên bản bảng hạn mức — Đơn mua' });
    expect(within(dialog).getByLabelText('Bậc 1, điều kiện 1: đến (đồng)')).toHaveValue('500.000.000');
    // Thêm một bậc có điều kiện (chèn trước bậc "mọi trường hợp còn lại"): đến 2.000.000.000 thì cần thêm cấp 2.
    fireEvent.change(within(dialog).getByLabelText('Hiệu lực từ ngày'), { target: { value: '2026-12-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm bậc có điều kiện' }));
    fireEvent.change(within(dialog).getByLabelText('Bậc 2, điều kiện 1: từ (đồng)'), { target: { value: '500.000.001' } });
    fireEvent.change(within(dialog).getByLabelText('Bậc 2, điều kiện 1: đến (đồng)'), { target: { value: '2.000.000.000' } });
    const tier2 = within(dialog).getByRole('group', { name: 'Bậc 2' });
    fireEvent.click(within(tier2).getByRole('button', { name: 'Thêm cấp — bậc 2' }));
    const level2 = within(tier2).getByRole('group', { name: 'Bậc 2, cấp 2: vai trò được duyệt' });
    fireEvent.click(within(level2).getByRole('checkbox', { name: 'Giám đốc dự án' })); // bỏ vai trò mặc định
    fireEvent.click(within(level2).getByRole('checkbox', { name: 'Ban giám đốc' }));
    fireEvent.change(within(tier2).getByLabelText('Bậc 2, cấp 2: phạm vi vai trò'), { target: { value: 'TOAN_CONG_TY' } });
    expect(within(dialog).getByRole('group', { name: 'Bậc 3' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/han-muc')).toHaveLength(1));
    const body = sent(calls, 'POST', '/api/han-muc')[0];
    expect(body.loai).toBe('DON_MUA');
    expect(body.hieuLucTu).toBe('2026-12-01');
    expect(body.bac).toHaveLength(3);
    expect(body.bac[1]).toEqual({
      dieuKien: [{ loai: 'SO_TIEN', tu: '500000001', den: '2000000000' }],
      cap: [
        { vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 },
        { vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY', cach: 'MOT_NGUOI', soGioNhac: 24 },
      ],
    });
    expect(body.bac[2].dieuKien).toEqual([]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lỗi nhập hiện ngay trong hộp soạn, không gửi; bảng nháp sửa được và trình duyệt bảng', async () => {
    const draft = version({ id: 'pol2', phienBan: 2, trangThai: 'NHAP' });
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/han-muc': policyList([draft]),
      '/api/du-an': PROJECTS,
      'PUT /api/han-muc/pol2': draft,
      'POST /api/han-muc/pol2/trinh': () => ({ status: 201, body: { ...draft, trangThai: 'CHO_DUYET' } }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ApprovalPoliciesPage />);
    fireEvent.change(await screen.findByLabelText('Loại chứng từ'), { target: { value: 'DON_MUA' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa phiên bản 2' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa bảng hạn mức nháp — Đơn mua' });
    fireEvent.change(within(dialog).getByLabelText('Bậc 1, điều kiện 1: từ (đồng)'), { target: { value: '900.000.000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bậc 1: số tiền "từ" lớn hơn "đến".');
    expect(sent(calls, 'PUT', '/api/han-muc/pol2')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Bậc 1, điều kiện 1: từ (đồng)'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp' }));
    await waitFor(() => expect(sent(calls, 'PUT', '/api/han-muc/pol2')).toHaveLength(1));
    expect(sent(calls, 'PUT', '/api/han-muc/pol2')[0]).not.toHaveProperty('loai');
    fireEvent.click(screen.getByRole('button', { name: 'Trình duyệt bảng' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/han-muc/pol2/trinh')).toHaveLength(1));
  });

  it('duyệt bảng: người lập bảng không thấy nút tự duyệt; ban giám đốc duyệt, trả lại có lý do, thôi dùng bảng hiệu lực; xem bậc của một phiên bản', async () => {
    const waiting = version({});
    const active = version({ id: 'pol0', phienBan: 1, hieuLucTu: '2026-01-01', trangThai: 'HIEU_LUC', dangApDung: true, bac: [{ bac: 1, dieuKien: [], cap: [lvl(1, ['KE_TOAN_TRUONG'])] }] });
    const routes = {
      '/api/han-muc': policyList([{ ...waiting, phienBan: 2 }, active]),
      '/api/du-an': PROJECTS,
      'POST /api/han-muc/pol1/duyet': () => ({ status: 201, body: { ...waiting, trangThai: 'HIEU_LUC' } }),
      'POST /api/han-muc/pol1/tra-lai': () => ({ status: 201, body: { ...waiting, trangThai: 'NHAP' } }),
      'POST /api/han-muc/pol0/het-hieu-luc': () => ({ status: 201, body: { ...active, trangThai: 'HET_HIEU_LUC' } }),
    };
    // Người lập bảng (có cả quyền duyệt bảng) không tự duyệt.
    const creator = { ...BOARD, id: 'u-admin' };
    mockServer({ ...routes, '/api/toi': creator });
    const { unmount } = render(<ApprovalPoliciesPage />);
    fireEvent.change(await screen.findByLabelText('Loại chứng từ'), { target: { value: 'DON_MUA' } });
    expect(await screen.findByText('Bạn lập bảng này nên không tự duyệt')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt bảng' })).not.toBeInTheDocument();
    unmount();

    const { calls } = mockServer({ ...routes, '/api/toi': BOARD });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Chưa đúng quy chế (giả lập)');
    render(<ApprovalPoliciesPage />);
    fireEvent.change(await screen.findByLabelText('Loại chứng từ'), { target: { value: 'DON_MUA' } });
    // Bảng đang áp dụng là phiên bản 1 (không còn ghi "bảng mặc định"); không có nút lập phiên bản với người chỉ duyệt bảng.
    expect(await screen.findByText(/Phiên bản 1, hiệu lực từ 01\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText('Đang dùng bảng mặc định')).not.toBeInTheDocument();
    // Nút hiện tạm tới khi biết người đăng nhập (máy chủ vẫn kiểm quyền), nên phải chờ nút ẩn đi (M14-3c).
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lập phiên bản mới' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Xem bậc, cấp của phiên bản 2' }));
    expect(within(screen.getByRole('table', { name: 'Bậc và cấp của phiên bản 2' })).getByText('Khi số tiền đến 500.000.000 đồng')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt bảng' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/han-muc/pol1/duyet')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/han-muc/pol1/tra-lai')).toEqual([{ lyDo: 'Chưa đúng quy chế (giả lập)' }]));
    fireEvent.click(screen.getByRole('button', { name: 'Thôi dùng' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/han-muc/pol0/het-hieu-luc')).toHaveLength(1));
    expect(prompt).toHaveBeenCalledTimes(2);
  });

  it('xem trước: chứng từ X đồng, dự án Y — gửi lên máy chủ, hiện bậc, các cấp và người duyệt được (cấp chưa có ai thì báo)', async () => {
    const { calls } = mockServer({
      '/api/toi': ADMIN,
      '/api/han-muc': policyList([]),
      '/api/du-an': PROJECTS,
      'POST /api/han-muc/xem-truoc': () => ({
        status: 201,
        body: { ngay: '2026-11-28', bangHanMuc: { id: null, phienBan: 0, macDinh: true, ghiChu: 'x' }, bac: 2, dieuKien: [], giaHopDong: null, cap: [{ ...lvl(1, ['BAN_GIAM_DOC'], { phamVi: 'TOAN_CONG_TY' }), nguoiDuyetDuoc: [{ id: 'u-board', hoTen: 'Ban giám đốc giả lập' }] }, { ...lvl(2, ['KE_TOAN_TRUONG']), nguoiDuyetDuoc: [] }] },
      }),
    });
    render(<ApprovalPoliciesPage />);
    fireEvent.change(await screen.findByLabelText('Loại chứng từ'), { target: { value: 'DON_MUA' } });
    fireEvent.change(await screen.findByLabelText('Số tiền chứng từ (đồng)'), { target: { value: '500.000.001' } });
    fireEvent.change(screen.getByLabelText('Dự án', { selector: 'select' }), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText('Ngày trình'), { target: { value: '2026-11-28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    const result = await screen.findByRole('region', { name: 'Kết quả xem trước' });
    expect(sent(calls, 'POST', '/api/han-muc/xem-truoc')[0]).toEqual({ loai: 'DON_MUA', soTien: '500000001', duAnId: 'p1', soNgay: null, ngay: '2026-11-28' });
    expect(result).toHaveTextContent('Theo bảng mặc định (do phần mềm đặt, chưa phải quy chế của 368), ngày 28/11/2026: vào bậc 2 — mọi trường hợp còn lại.');
    expect(within(result).getByText('Người duyệt được: Ban giám đốc giả lập')).toBeInTheDocument();
    expect(within(result).getByText('Chưa có ai giữ vai trò Kế toán trưởng ở dự án này.')).toBeInTheDocument();
  });
});

describe('M14-3b: màn hình Ủy quyền duyệt', () => {
  it('ủy quyền của tôi, tôi đang nhận; ghi rõ không thay giấy ủy quyền pháp lý; lập ủy quyền gửi đúng nội dung; thu hồi', async () => {
    const { calls } = mockServer({
      '/api/toi': DIRECTOR,
      '/api/du-an': PROJECTS,
      '/api/uy-quyen': { ghiChu: 'Ủy quyền duyệt nội bộ trong phần mềm, không thay giấy ủy quyền pháp lý (ủy quyền ký, đại diện doanh nghiệp).', cuaToi: [delegation({})], toiNhan: [delegation({ id: 'd2', nguoiUyQuyen: { id: 'u-board', hoTen: 'Ban giám đốc giả lập' }, nguoiDuocUyQuyen: { id: 'u-dir', hoTen: 'Giám đốc dự án giả lập' }, tenLoai: [], loaiChungTu: [], duAnIds: [], tranSoTien: null })] },
      '/api/uy-quyen/nguoi-dung': [{ id: 'u-dir', hoTen: 'Giám đốc dự án giả lập' }, { id: 'u-pho', hoTen: 'Phó giám đốc giả lập' }],
      'POST /api/uy-quyen': () => ({ status: 201, body: delegation({ id: 'd3' }) }),
      'POST /api/uy-quyen/d1/thu-hoi': () => ({ status: 201, body: delegation({ trangThai: 'THU_HOI' }) }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ApprovalDelegationsPage />);
    expect(await screen.findByText(/không thay giấy ủy quyền pháp lý/)).toBeInTheDocument();
    const mine = await screen.findByRole('table', { name: 'Ủy quyền của tôi' });
    expect(within(mine).getByText('Đơn mua; dự án DA-GL-01; trần 200.000.000 đồng mỗi chứng từ')).toBeInTheDocument();
    const received = screen.getByRole('table', { name: 'Ủy quyền tôi đang nhận' });
    expect(within(received).getByText('Ban giám đốc giả lập')).toBeInTheDocument();
    expect(within(received).queryByRole('button', { name: 'Thu hồi' })).not.toBeInTheDocument(); // không thu hồi ủy quyền người khác giao cho mình
    expect(screen.queryByRole('table', { name: 'Tất cả ủy quyền' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/uy-quyen?tatCa=1')).toBe(false);

    fireEvent.click(within(mine).getByRole('button', { name: 'Thu hồi' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/uy-quyen/d1/thu-hoi')).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: 'Lập ủy quyền' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập ủy quyền duyệt' });
    expect(within(dialog).queryByLabelText('Người ủy quyền')).not.toBeInTheDocument(); // không có quyền lập hộ
    const people = within(dialog).getByLabelText('Người được ủy quyền');
    await waitFor(() => expect(within(people).getAllByRole('option').map((o) => o.textContent)).toEqual(['— Chọn người —', 'Phó giám đốc giả lập'])); // không tự ủy quyền cho mình
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập ủy quyền' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Phải chọn người được ủy quyền.');
    fireEvent.change(people, { target: { value: 'u-pho' } });
    fireEvent.change(within(dialog).getByLabelText('Từ (ngày giờ)'), { target: { value: '2026-12-01T08:00' } });
    fireEvent.change(within(dialog).getByLabelText('Đến (ngày giờ)'), { target: { value: '2026-12-05T17:00' } });
    fireEvent.change(within(dialog).getByLabelText('Trần số tiền mỗi chứng từ (đồng)'), { target: { value: '300.000.000' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Đơn mua' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'DA-GL-01 – Dự án giả lập' }));
    fireEvent.change(within(dialog).getByLabelText('Lý do'), { target: { value: 'Nghỉ phép (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập ủy quyền' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/uy-quyen')).toHaveLength(1));
    const body = sent(calls, 'POST', '/api/uy-quyen')[0];
    expect(body).toMatchObject({ nguoiDuocUyQuyenId: 'u-pho', loaiChungTu: ['DON_MUA'], duAnIds: ['p1'], tranSoTien: '300000000', lyDo: 'Nghỉ phép (giả lập)', vanBan: null });
    expect(body).not.toHaveProperty('nguoiUyQuyenId');
    expect(body.tuLuc).toBe(new Date('2026-12-01T08:00').toISOString());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('quản trị: xem tất cả ủy quyền (gọi ?tatCa=1), lập hộ người khác phải ghi văn bản', async () => {
    const { calls } = mockServer({
      '/api/toi': BOARD,
      '/api/du-an': PROJECTS,
      // Như máy chủ thật (delegations.controller.ts): chỉ kèm `tatCa` khi được hỏi. Trang gọi lần đầu không có tham số (chưa biết người đăng
      // nhập), nên trả `tatCa` ở mọi lần gọi làm bảng hiện trước khi trang hỏi ?tatCa=1 và bài lúc đạt lúc hỏng trên máy chậm (M14-3c).
      '/api/uy-quyen': (_init: unknown, url: string) => ({ body: { ghiChu: 'x', cuaToi: [], toiNhan: [], ...(url.includes('tatCa=1') ? { tatCa: [delegation({})] } : {}) } }),
      '/api/uy-quyen/nguoi-dung': [{ id: 'u-board', hoTen: 'Ban giám đốc giả lập' }, { id: 'u-dir', hoTen: 'Giám đốc dự án giả lập' }, { id: 'u-pho', hoTen: 'Phó giám đốc giả lập' }],
      'POST /api/uy-quyen': () => ({ status: 201, body: delegation({ id: 'd4' }) }),
    });
    render(<ApprovalDelegationsPage />);
    const all = await screen.findByRole('table', { name: 'Tất cả ủy quyền' });
    expect(within(all).getByText('Phó giám đốc giả lập')).toBeInTheDocument();
    expect(within(all).getByRole('button', { name: 'Thu hồi' })).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/uy-quyen?tatCa=1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Lập ủy quyền' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập ủy quyền duyệt' });
    const from = within(dialog).getByLabelText('Người ủy quyền');
    await waitFor(() => expect(within(from).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(from, { target: { value: 'u-dir' } });
    fireEvent.change(within(dialog).getByLabelText('Người được ủy quyền'), { target: { value: 'u-pho' } });
    fireEvent.change(within(dialog).getByLabelText('Lý do'), { target: { value: 'Giám đốc dự án nằm viện (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập ủy quyền' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('phải ghi văn bản ủy quyền');
    fireEvent.change(within(dialog).getByLabelText('Văn bản ủy quyền (bắt buộc khi lập hộ)'), { target: { value: 'Giấy ủy quyền 05/2026 (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập ủy quyền' }));
    await waitFor(() => expect(sent(calls, 'POST', '/api/uy-quyen')).toHaveLength(1));
    expect(sent(calls, 'POST', '/api/uy-quyen')[0]).toMatchObject({ nguoiUyQuyenId: 'u-dir', nguoiDuocUyQuyenId: 'u-pho', vanBan: 'Giấy ủy quyền 05/2026 (giả lập)', loaiChungTu: [], duAnIds: [] });
  });
});

describe('M14-3b: khung Luồng duyệt ở đơn mua và ô trên trang chủ điện thoại', () => {
  it('trang đơn mua hiện khung Luồng duyệt dùng chung (gọi đúng loại DON_MUA và mã đơn)', async () => {
    const ORDER = {
      id: 'dm1', so: 'DM-0001', trangThai: 'CHO_DUYET', ngay: '2026-10-02T00:00:00.000Z', nhaCungCapId: 'ncc1', nhaCungCap: 'Nhà cung cấp giả lập', thueSuatPhanVan: 1000, tongTruocThue: '100000000', tienThue: '10000000', tong: '110000000',
      dieuKhoanThanhToan: null, ngayGiaoDuKien: null, nguoiLapId: 'u9', ghiChuQuyetDinh: null, lyDoDong: null, bacDuyet: { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] }, dong: [], phieuNhap: [],
    };
    const round = {
      id: 'r1', loai: 'DON_MUA', tenLoai: 'Đơn mua', lan: 1, trangThai: 'DANG_DUYET', capDangCho: 1, bangHanMuc: { id: null, phienBan: 0, macDinh: true, bac: 1 }, nguoiTrinh: { id: 'u9', hoTen: 'Phòng vật tư giả lập' }, trinhLuc: '2026-10-02T02:00:00.000Z', ketThucLuc: null, lyDoHuy: null,
      cap: [{ cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24, buoc: [], dangCho: { nguoiDuyet: [{ id: 'u-dir', hoTen: 'Giám đốc dự án giả lập' }], nguoiDuocUyQuyen: [] } }],
    };
    const { calls } = mockServer({ '/api/toi': DIRECTOR, '/api/du-an/p1/don-mua': [], '/api/don-mua/dm1': ORDER, '/api/luong-duyet': { lanTrinh: [round] } });
    render(<OrdersTab projectId="p1" orderId="dm1" />);
    expect(await screen.findByText('Đang chờ: Giám đốc dự án giả lập')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Luồng duyệt' })).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/luong-duyet?loai=DON_MUA&chungTuId=dm1')).toBe(true);
  });

  it('ô "Chờ tôi duyệt" trên trang chủ điện thoại: số đếm, bấm mở danh sách; máy chủ từ chối thì không hiện', async () => {
    mockServer({ '/api/cho-toi-duyet': { tong: 3, cacLoai: [], muc: [] } });
    const { unmount, container } = render(<ApprovalInboxTile />);
    const link = await screen.findByRole('link', { name: 'Chờ tôi duyệt: 3 chứng từ' });
    expect(link).toHaveAttribute('href', '#/cho-toi-duyet');
    expect(link).toHaveClass('bo-cuc-chi-dien-thoai');
    unmount();
    container.remove();
    mockServer({ '/api/cho-toi-duyet': () => ({ status: 403, body: { message: 'Không có quyền.' } }) });
    const second = render(<ApprovalInboxTile />);
    await waitFor(() => expect(second.container).toBeEmptyDOMElement());
  });
});

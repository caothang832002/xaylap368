// M32-4 (docs/67 mục 6.4, 6.5, 6.6): Quản trị → Tổ chức (cây khu vực – đội, gắn dự án, dự án chưa gắn khu vực, vai trò theo khu vực có xem
// trước), thẻ Khu vực – Đội ở dự án, bộ lọc Khu vực, Đội ở Chờ tôi duyệt, Dự án. Giao diện không tự quyết quyền: bài kiểm lời gọi gửi máy chủ.
// Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ADMIN_TABS, visibleAdminTabs } from '../../app/web/src/admin/model';
import {
  parentOptions, previewText, regionChangeNeedsReason, regionRoleOptions, regionRolesOf, regionText, teamsOf, unitFilterParams, unitTreeRows, withRegion, withTeam, type OrgUnit,
} from '../../app/web/src/org/model';
import { ProjectRegionCard } from '../../app/web/src/org/RegionFilter';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { ApprovalInboxPage } from '../../app/web/src/pages/ApprovalInboxPage';
import { ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const unit = (id: string, code: string, name: string, type: OrgUnit['type'], parentId: string | null): OrgUnit => ({ id, code, name, type, parentId });
const UNITS: OrgUnit[] = [
  unit('root', 'CT', 'Công ty giả lập', 'PHAP_NHAN', null),
  unit('kv-n', 'KV-N', 'BĐH miền Nam giả lập', 'KHU_VUC', 'root'),
  unit('kv-b', 'KV-B', 'BĐH miền Bắc giả lập', 'KHU_VUC', 'root'),
  unit('d06', 'D06', 'Đội 06 giả lập', 'DOI_THI_CONG', 'kv-b'),
  unit('d01', 'D01', 'Đội 01 giả lập', 'DOI_THI_CONG', 'kv-n'),
  unit('phong', 'PTH', 'Phòng tổng hợp giả lập', 'PHONG', 'root'),
];
const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'NGUOI_DUNG_QUAN_LY', 'DANH_MUC_SUA'] }] };
const VIEWER = { id: 'u-kt', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
const USERS = [
  { id: 'u-pgd', username: 'pgd.bac', fullName: 'PGĐ khu vực giả lập', active: true, external: false, partnerId: null, expiresAt: null, roles: [{ id: 'ra1', role: 'PHO_GIAM_DOC_KHU_VUC', projectId: null, orgUnitId: 'kv-b' }], grants: [] },
  { id: 'u-bdh', username: 'bdh.bac', fullName: 'Cán bộ BĐH giả lập', active: true, external: false, partnerId: null, expiresAt: null, roles: [{ id: 'ra2', role: 'BAN_DIEU_HANH_KV', projectId: null, orgUnitId: 'kv-n' }], grants: [] },
  { id: 'u-tv', username: 'tvgs.gl', fullName: 'Tư vấn giám sát giả lập', active: true, external: true, partnerId: null, expiresAt: null, roles: [], grants: [] },
];

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-4: hàm thuần khu vực, đội', () => {
  it('cây đơn vị: cha trước con, anh em theo mã, độ sâu đúng; đơn vị mồ côi đứng ở gốc', () => {
    const rows = unitTreeRows(UNITS);
    expect(rows.map((r) => `${r.depth}:${r.unit.code}`)).toEqual(['0:CT', '1:KV-B', '2:D06', '1:KV-N', '2:D01', '1:PTH']);
    const orphan = unitTreeRows([unit('x', 'X', 'Mồ côi', 'DOI_THI_CONG', 'khong-co')]);
    expect(orphan).toEqual([{ unit: expect.objectContaining({ id: 'x' }), depth: 0 }]);
  });

  it('đơn vị cha theo loại giống máy chủ: đội chỉ thuộc khu vực, khu vực chỉ thuộc pháp nhân/chi nhánh', () => {
    expect(parentOptions(UNITS, 'DOI_THI_CONG').map((u) => u.id)).toEqual(['kv-n', 'kv-b']);
    expect(parentOptions(UNITS, 'KHU_VUC').map((u) => u.id)).toEqual(['root']);
    expect(parentOptions(UNITS, 'PHONG')).toHaveLength(UNITS.length);
  });

  it('bộ lọc: đội lọc theo khu vực; đổi khu vực bỏ đội không thuộc; chọn đội tự điền khu vực; ô trống không gửi', () => {
    expect(teamsOf(UNITS, 'kv-b').map((u) => u.code)).toEqual(['D06']);
    expect(teamsOf(UNITS, '').map((u) => u.code)).toEqual(['D01', 'D06']);
    expect(withRegion({ khuVucId: 'kv-b', doiId: 'd06' }, 'kv-n', UNITS)).toEqual({ khuVucId: 'kv-n', doiId: '' });
    expect(withRegion({ khuVucId: 'kv-b', doiId: 'd06' }, 'kv-b', UNITS)).toEqual({ khuVucId: 'kv-b', doiId: 'd06' });
    expect(withTeam({ khuVucId: '', doiId: '' }, 'd01', UNITS)).toEqual({ khuVucId: 'kv-n', doiId: 'd01' });
    expect(unitFilterParams({ khuVucId: 'kv-b', doiId: '' })).toEqual([['khuVucId', 'kv-b']]);
    expect(unitFilterParams({ khuVucId: '', doiId: '' })).toEqual([]);
  });

  it('đổi khu vực của dự án đã có giá trị thì cần lý do; gắn lần đầu hoặc không đổi thì không', () => {
    expect(regionChangeNeedsReason({ khuVucId: null, doiId: null }, { khuVucId: 'kv-b', doiId: '' })).toBe(false);
    expect(regionChangeNeedsReason({ khuVucId: 'kv-b', doiId: null }, { khuVucId: 'kv-b', doiId: '' })).toBe(false);
    expect(regionChangeNeedsReason({ khuVucId: 'kv-b', doiId: null }, { khuVucId: 'kv-b', doiId: 'd06' })).toBe(true);
    expect(regionChangeNeedsReason({ khuVucId: 'kv-b', doiId: 'd06' }, { khuVucId: '', doiId: '' })).toBe(true);
    expect(regionText(UNITS, 'kv-b', 'd06')).toBe('BĐH miền Bắc giả lập · Đội 06 giả lập');
    expect(regionText(UNITS, null, null)).toBe('Chưa gắn khu vực');
  });

  it('vai trò theo khu vực: chỉ gán đúng đơn vị; ô chọn bỏ vai trò ngoài, vai trò gợi ý lên đầu; câu xem trước', () => {
    expect(regionRolesOf(USERS, 'kv-b')).toEqual([{ assignmentId: 'ra1', userId: 'u-pgd', username: 'pgd.bac', fullName: 'PGĐ khu vực giả lập', role: 'PHO_GIAM_DOC_KHU_VUC' }]);
    const options = regionRoleOptions(['QUAN_TRI', 'DOI_TRUONG', 'THAU_PHU', 'BAN_DIEU_HANH_KV', 'PHO_GIAM_DOC_KHU_VUC'], ['THAU_PHU']);
    expect(options).toEqual(['PHO_GIAM_DOC_KHU_VUC', 'BAN_DIEU_HANH_KV', 'DOI_TRUONG', 'QUAN_TRI']);
    expect(previewText(3, 'BĐH miền Bắc')).toContain('sẽ thấy 3 dự án của BĐH miền Bắc');
    expect(previewText(0, 'BĐH miền Bắc')).toContain('chưa thấy dự án nào');
  });

  it('thẻ Tổ chức: có trong danh sách thẻ, chỉ hiện với người có DANH_MUC_SUA toàn công ty; địa chỉ quan-tri/to-chuc', () => {
    expect(ADMIN_TABS).toContain('to-chuc');
    expect(visibleAdminTabs(ADMIN)).toContain('to-chuc');
    expect(visibleAdminTabs(VIEWER)).not.toContain('to-chuc');
    expect(parseRoute('#/quan-tri/to-chuc')).toEqual({ page: 'quan-tri', tab: 'to-chuc' });
  });
});

describe('M32-4: Quản trị → Tổ chức', () => {
  const routes = (extra: Record<string, unknown> = {}) => ({
    '/api/toi': ADMIN,
    '/api/don-vi': UNITS,
    '/api/nguoi-dung': USERS,
    '/api/du-an-chua-gan-khu-vuc': [{ id: 'p9', ma: 'DA-GL-09', ten: 'Dự án chưa gắn giả lập', khuVucId: null, doiId: null }],
    '/api/don-vi/kv-b/du-an': { donVi: { id: 'kv-b' }, soDuAn: 2, duAn: [{ id: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', khuVucId: 'kv-b', doiId: 'd06' }, { id: 'p2', ma: 'DA-GL-02', ten: 'Đường giả lập', khuVucId: 'kv-b', doiId: null }] },
    ...extra,
  });

  it('cây đơn vị có biểu tượng theo loại; chọn khu vực → dự án của khu vực, gắn dự án chưa có khu vực gửi đúng khu vực', async () => {
    const { calls } = mockServer(routes({ 'PUT /api/du-an/p9/khu-vuc': { regionUnitId: 'kv-b', teamUnitId: null, daDoi: true } }));
    render(<AdminPage tab="to-chuc" />);
    const tree = await screen.findByRole('list', { name: 'Cây đơn vị' });
    const items = within(tree).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('CT – Công ty giả lập'),
      expect.stringContaining('KV-B – BĐH miền Bắc giả lập'),
      expect.stringContaining('D06 – Đội 06 giả lập'),
      expect.stringContaining('KV-N'),
      expect.stringContaining('D01'),
      expect.stringContaining('PTH'),
    ]);
    expect(items[2]).toHaveTextContent('Đội thi công');
    expect(items[2].querySelector('svg')).not.toBeNull();
    // Khối dự án chưa gắn khu vực luôn hiện.
    expect(within(screen.getByRole('list', { name: 'Dự án chưa gắn khu vực' })).getByText('DA-GL-09')).toBeInTheDocument();

    fireEvent.click(within(tree).getByRole('button', { name: 'Khu vực BĐH miền Bắc giả lập' }));
    const table = await screen.findByRole('table', { name: 'Dự án của BĐH miền Bắc giả lập' });
    expect(within(table).getByText('DA-GL-01').closest('tr')).toHaveTextContent('Đội 06 giả lập');
    fireEvent.change(screen.getByLabelText('Gắn dự án chưa có khu vực'), { target: { value: 'p9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gắn vào BĐH miền Bắc giả lập' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/du-an/p9/khu-vuc')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toEqual({ khuVucId: 'kv-b', doiId: null });
  });

  it('gắn từ khối "Dự án chưa gắn khu vực": chọn khu vực rồi đội (đội lọc theo khu vực)', async () => {
    const { calls } = mockServer(routes({ 'PUT /api/du-an/p9/khu-vuc': { daDoi: true } }));
    render(<AdminPage tab="to-chuc" />);
    await screen.findByRole('list', { name: 'Dự án chưa gắn khu vực' });
    fireEvent.change(screen.getByLabelText('Khu vực cho DA-GL-09'), { target: { value: 'kv-n' } });
    const team = screen.getByLabelText('Đội cho DA-GL-09') as HTMLSelectElement;
    expect([...team.options].map((o) => o.textContent)).toEqual(['Chưa chọn đội', 'Đội 01 giả lập']);
    fireEvent.change(team, { target: { value: 'd01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gắn' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toEqual({ khuVucId: 'kv-n', doiId: 'd01' });
  });

  it('vai trò theo khu vực: danh sách đúng đơn vị, xem trước số dự án, gán gửi donViId, không có tài khoản ngoài trong ô chọn người', async () => {
    const { calls } = mockServer(routes({ 'POST /api/nguoi-dung/u-bdh/vai-tro': { id: 'ra-moi' } }));
    render(<AdminPage tab="to-chuc" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Khu vực BĐH miền Bắc giả lập' }));
    const roles = await screen.findByRole('table', { name: 'Vai trò gán theo BĐH miền Bắc giả lập' });
    expect(within(roles).getAllByRole('row')).toHaveLength(2);
    expect(within(roles).getByText('PGĐ khu vực giả lập (pgd.bac)').closest('tr')).toHaveTextContent('Phó giám đốc khu vực');
    const person = screen.getByLabelText('Người') as HTMLSelectElement;
    expect([...person.options].map((o) => o.value)).not.toContain('u-tv');
    const role = screen.getByLabelText('Vai trò') as HTMLSelectElement;
    expect(role.options[1].value).toBe('PHO_GIAM_DOC_KHU_VUC');
    expect([...role.options].map((o) => o.value)).not.toContain('THAU_PHU');
    fireEvent.change(person, { target: { value: 'u-bdh' } });
    fireEvent.change(role, { target: { value: 'BAN_DIEU_HANH_KV' } });
    expect(await screen.findByText(/Người này sẽ thấy 2 dự án của BĐH miền Bắc giả lập/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gán vai trò theo BĐH miền Bắc giả lập' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ vaiTro: 'BAN_DIEU_HANH_KV', duAnId: null, donViId: 'kv-b' });
  });

  it('chọn phòng (không phải khu vực, đội) thì không có phần gắn dự án, gán vai trò; lỗi máy chủ hiện nguyên văn khi thêm đơn vị', async () => {
    mockServer(routes({ 'POST /api/don-vi': { status: 400, body: { message: 'Đội thi công phải thuộc một khu vực.' } } }));
    render(<AdminPage tab="to-chuc" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Phòng Phòng tổng hợp giả lập' }));
    expect(screen.getByText(/Chỉ khu vực và đội thi công mới gắn dự án/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Vai trò theo khu vực' })).toBeNull();
    fireEvent.click(screen.getByText('Thêm đơn vị'));
    fireEvent.change(screen.getByLabelText(/Loại/), { target: { value: 'DOI_THI_CONG' } });
    const parent = screen.getByLabelText(/Đơn vị cha/) as HTMLSelectElement;
    expect([...parent.options].map((o) => o.value)).toEqual(['', 'kv-n', 'kv-b']);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn vị mới' }));
    expect(await screen.findByText('Đội thi công phải thuộc một khu vực.')).toBeInTheDocument();
  });
});

describe('M32-4: thẻ Khu vực – Đội ở dự án', () => {
  it('đổi khu vực đã có thì hiện ô lý do và gửi lyDo; người không có DANH_MUC_SUA chỉ xem', async () => {
    const { calls } = mockServer({ '/api/don-vi': UNITS, 'PUT /api/du-an/p1/khu-vuc': { daDoi: true } });
    const onChange = vi.fn();
    const { unmount } = render(<ProjectRegionCard projectId="p1" me={ADMIN} current={{ khuVucId: 'kv-b', doiId: null }} onChange={onChange} />);
    const region = (await screen.findByLabelText('Khu vực')) as HTMLSelectElement;
    expect(region.value).toBe('kv-b');
    expect(screen.queryByLabelText(/Lý do đổi khu vực/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Đội'), { target: { value: 'd06' } });
    fireEvent.change(screen.getByLabelText(/Lý do đổi khu vực/), { target: { value: 'Giao đội 06 phụ trách' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khu vực, đội' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toEqual({ khuVucId: 'kv-b', doiId: 'd06', lyDo: 'Giao đội 06 phụ trách' });
    unmount();

    render(<ProjectRegionCard projectId="p1" me={VIEWER} current={{ khuVucId: 'kv-b', doiId: 'd06' }} onChange={onChange} />);
    expect(await screen.findByText('BĐH miền Bắc giả lập · Đội 06 giả lập')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu khu vực, đội' })).toBeNull();
  });

  it('công ty chưa có khu vực nào thì không hiện thẻ', async () => {
    const { calls } = mockServer({ '/api/don-vi': [UNITS[0]] });
    const { container } = render(<ProjectRegionCard projectId="p1" me={ADMIN} current={{ khuVucId: null, doiId: null }} onChange={() => undefined} />);
    await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/don-vi'))).toBe(true));
    await new Promise((r) => setTimeout(r, 0));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('M32-4: bộ lọc Khu vực, Đội', () => {
  it('Chờ tôi duyệt: chọn khu vực, đội gửi khuVucId, doiId lên máy chủ', async () => {
    const { calls } = mockServer({ '/api/toi': ADMIN, '/api/du-an': [], '/api/don-vi': UNITS, '/api/cho-toi-duyet': { tong: 0, muc: [], cacLoai: [] } });
    render(<ApprovalInboxPage />);
    const region = await screen.findByLabelText('Khu vực');
    fireEvent.change(region, { target: { value: 'kv-b' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/cho-toi-duyet?khuVucId=kv-b')).toBe(true));
    fireEvent.change(screen.getByLabelText('Đội'), { target: { value: 'd06' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/cho-toi-duyet?khuVucId=kv-b&doiId=d06')).toBe(true));
  });

  it('Dự án: bộ lọc gửi khuVucId; không có khu vực thì không có bộ lọc', async () => {
    const { calls } = mockServer({ '/api/toi': VIEWER, '/api/du-an': [], '/api/don-vi': UNITS, '/api/cho-toi-duyet': { tong: 0, muc: [], cacLoai: [] } });
    const { unmount } = render(<ProjectsPage />);
    fireEvent.change(await screen.findByLabelText('Khu vực'), { target: { value: 'kv-n' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/du-an?khuVucId=kv-n')).toBe(true));
    unmount();

    mockServer({ '/api/toi': VIEWER, '/api/du-an': [], '/api/don-vi': [UNITS[0]], '/api/cho-toi-duyet': { tong: 0, muc: [], cacLoai: [] } });
    render(<ProjectsPage />);
    await screen.findByText('Bạn chưa được giao dự án nào.');
    expect(screen.queryByLabelText('Khu vực')).toBeNull();
  });
});

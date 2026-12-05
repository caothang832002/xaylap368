// M27-2 (docs/58 mục F.6 số 1, 3): màn hình Hồ sơ dự án và Quản trị → Hồ sơ mẫu.
// Dữ liệu trong tệp này đều là giả lập. Giao diện không tự tính quyền; nút chỉ ẩn theo /toi.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { setToken } from '../../app/web/src/api';
import {
  addTemplate, fileSizeText, folderPath, moveTemplate, orderedFolders, previewKind, templateProblem,
  type DossierDocument, type DossierFolder, type TemplateNode,
} from '../../app/web/src/dossier/project-dossier';
import { MENU, projectOfRoute } from '../../app/web/src/layout/menu';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { ProjectDossierPage } from '../../app/web/src/pages/ProjectDossierPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const me = (quyen: string[]) => ({ vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const FULL = me(['HO_SO_DU_AN_SUA', 'HO_SO_DU_AN_QUAN_LY']);
const PROJECT = { code: 'DA-GL', name: 'Cầu giả lập' };

const folder = (extra: Partial<DossierFolder> & Pick<DossierFolder, 'id' | 'ten'>): DossierFolder => ({
  maMau: null, chaId: null, thuTu: 0, loai: 'THUONG', tuGom: null, vaiTroNgoai: [], quyenXem: null, ngoaiDuocTaiLen: false, chiDoc: false, ...extra,
});
const TREE: DossierFolder[] = [
  folder({ id: 'f1', ten: 'Hợp đồng', thuTu: 0 }),
  folder({ id: 'f2', ten: 'Bản vẽ', thuTu: 1, loai: 'TU_GOM', tuGom: 'BAN_VE', chiDoc: true }),
  folder({ id: 'f1a', ten: 'Phụ lục', chaId: 'f1', thuTu: 0 }),
];
const PDF = { id: 't1', tenTep: 'phu-luc.pdf', sha256: 'abc', kichThuoc: 1200, loaiTep: 'application/pdf' };
const DOC: DossierDocument = {
  id: 'd1', ten: 'Phụ lục hợp đồng giả lập', moTa: 'Mô tả giả lập', soVanBan: 'PL-01', ngayVanBan: '2026-09-01', noiBanHanh: 'Ban giả lập', chieu: 'DEN', nhan: ['hợp đồng'],
  trangThai: 'HIEN_HANH', lyDoHuy: null, thuMucId: 'f1',
  phienBan: [{ id: 'v1', so: 1, ghiChu: 'Bản đầu', tep: PDF, nguoiTaiId: 'u1', nguoi: 'Người dùng giả lập', luc: '2026-09-01T02:00:00.000Z' }],
};
const IMAGE_DOC: DossierDocument = {
  ...DOC,
  phienBan: [{ ...DOC.phienBan[0]!, tep: { id: 't2', tenTep: 'anh-gia-lap.jpg', sha256: 'def', kichThuoc: 800, loaiTep: 'image/jpeg' } }],
};

const node = (ma: string, ten: string, thuTu: number, extra: Partial<TemplateNode> = {}): TemplateNode => ({
  ma, ten, maCha: null, thuTu, tuGom: null, vaiTroNgoai: [], quyenXem: null, ...extra,
});
const TEMPLATE = [
  node('01', 'Hợp đồng', 0),
  node('02', 'Tiến độ', 1, { tuGom: 'TIEN_DO' }),
  node('04', 'Chi phí', 2, { quyenXem: 'CHI_PHI_XEM' }),
];
const DEFAULT_TEMPLATE = [node('00', 'Mặc định', 0)];

function media(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow && query === '(max-width: 900px)',
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

function server(extra: Record<string, unknown> = {}, who: unknown = FULL) {
  return mockServer({
    '/api/toi': who,
    '/api/du-an/p1': PROJECT,
    '/api/du-an/p1/ho-so/thu-muc': TREE,
    '/api/du-an/p1/ho-so/thu-muc/f1': { thuMuc: TREE[0], taiLieu: [DOC], tuGom: [] },
    '/api/du-an/p1/ho-so/thu-muc/f2': {
      thuMuc: TREE[1],
      taiLieu: [],
      tuGom: [{ nguon: 'Hợp đồng', ten: 'Hợp đồng giả lập', lienKet: 'hop-dong/hd1', thuMucId: 'f2', tep: [{ id: 'tc1', tenTep: 'hop-dong.pdf', sha256: 'a', kichThuoc: 2048 }] }],
    },
    '/api/du-an/p1/ho-so/tim': { taiLieu: [{ ...DOC, id: 'd-tim', ten: 'Kết quả tìm giả lập' }], tuGom: [] },
    '/api/du-an/p1/ho-so/tai-lieu/d1': DOC,
    '/api/tep/t1': { ok: true },
    '/api/tep/t2': { ok: true },
    '/api/tep/tc1': { ok: true },
    'POST /api/du-an/p1/ho-so/tai-lieu': { id: 'd-moi' },
    'POST /api/du-an/p1/ho-so/thu-muc': { id: 'f-moi' },
    'POST /api/du-an/p1/ho-so/bo-sung-tu-mau': { them: 0 },
    '/api/du-an/p1/ho-so/thu-muc/f1/goi': { ok: true },
    '/api/du-an/p1/ho-so/thu-muc/f2/goi': { ok: true },
    ...extra,
  });
}

beforeEach(() => {
  setToken('gia-lap');
  media(false);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
});

afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('hàm thuần hồ sơ dự án', () => {
  const nodes = [
    node('01', 'Hợp đồng', 0, { vaiTroNgoai: ['CHU_DAU_TU'], quyenXem: 'CHI_PHI_XEM' }),
    node('02', 'Tiến độ', 5),
    node('02a', 'Con', 0, { maCha: '02' }),
  ];

  it('đổi thứ tự anh em rồi đánh lại thuTu; đầu và cuối giữ nguyên', () => {
    const up = moveTemplate(nodes, '02', 'len');
    expect(up.find((item) => item.ma === '02')!.thuTu).toBe(0);
    expect(up.find((item) => item.ma === '01')!.thuTu).toBe(1);
    expect(up.find((item) => item.ma === '01')!.quyenXem).toBe('CHI_PHI_XEM');
    expect(up.find((item) => item.ma === '02a')!.thuTu).toBe(0);
    up.find((item) => item.ma === '01')!.vaiTroNgoai.push('X');
    expect(nodes[0]!.vaiTroNgoai).toEqual(['CHU_DAU_TU']);
    expect(moveTemplate(nodes, '01', 'len').map((item) => item.thuTu)).toEqual([0, 5, 0]);
    expect(moveTemplate(up, '02', 'len').map((item) => `${item.ma}:${item.thuTu}`)).toEqual(up.map((item) => `${item.ma}:${item.thuTu}`));
  });

  it('thêm thư mục mẫu báo lỗi tiếng Việt và không nhận mã lặp', () => {
    expect(addTemplate(nodes, { ma: ' ', ten: 'X', maCha: null, tuGom: null, vaiTroNgoai: [] }).error).toMatch(/Mã thư mục/);
    expect(addTemplate(nodes, { ma: '01', ten: 'X', maCha: null, tuGom: null, vaiTroNgoai: [] }).error).toMatch(/đã có/);
    expect(addTemplate(nodes, { ma: '03', ten: '  ', maCha: null, tuGom: null, vaiTroNgoai: [] }).error).toMatch(/Cần tên/);
    const added = addTemplate(nodes, { ma: '03', ten: 'Biên bản', maCha: '01', tuGom: 'HOP_DONG', vaiTroNgoai: ['TU_VAN_GIAM_SAT'] });
    expect(added.error).toBeNull();
    expect(added.nodes.find((item) => item.ma === '03')).toMatchObject({ maCha: '01', thuTu: 0, tuGom: 'HOP_DONG', quyenXem: null, vaiTroNgoai: ['TU_VAN_GIAM_SAT'] });
    expect(templateProblem([])).toBeNull();
    expect(templateProblem([{ ...nodes[0]!, maCha: '01' }])).toMatch(/vòng/);
  });

  it('xếp cây, đường dẫn và loại xem trước', () => {
    const orphan = folder({ id: 'mo-coi', ten: 'Mồ côi', chaId: 'khong-co', thuTu: 0 });
    const ordered = orderedFolders([...TREE, orphan]);
    expect(ordered.map((item) => `${item.ten}:${item.cap}`)).toEqual(['Hợp đồng:0', 'Phụ lục:1', 'Mồ côi:0', 'Bản vẽ:0']);
    expect(folderPath('p1')).toBe('du-an/p1/kho-ho-so');
    expect(folderPath('p1', 'f1')).toBe('du-an/p1/kho-ho-so/thu-muc/f1');
    expect(folderPath('p1', 'f1', 'd1')).toBe('du-an/p1/kho-ho-so/thu-muc/f1/tai-lieu/d1');
    expect(previewKind('application/pdf', 'a.bin')).toBe('pdf');
    expect(previewKind(null, 'a.PDF')).toBe('pdf');
    expect(previewKind('image/png', 'a.bin')).toBe('anh');
    expect(previewKind(null, 'a.docx')).toBeNull();
    expect(fileSizeText(1536 * 1024)).toBe('1,5 MB');
  });
});

describe('đường dẫn và menu', () => {
  it('kho hồ sơ không đè hồ sơ hoàn thành; thẻ mẫu nằm trong Quản trị', () => {
    expect(parseRoute('#/du-an/p1/ho-so')).toEqual({ page: 'ho-so-du-an', id: 'p1', tab: 'hoan-thanh', itemId: null });
    expect(parseRoute('#/du-an/p1/kho-ho-so')).toEqual({ page: 'kho-ho-so-du-an', id: 'p1', folderId: null, documentId: null });
    expect(parseRoute('#/du-an/p1/kho-ho-so/thu-muc/f1')).toEqual({ page: 'kho-ho-so-du-an', id: 'p1', folderId: 'f1', documentId: null });
    expect(parseRoute('#/du-an/p1/kho-ho-so/thu-muc/f1/tai-lieu/d1')).toEqual({ page: 'kho-ho-so-du-an', id: 'p1', folderId: 'f1', documentId: 'd1' });
    expect(parseRoute('#/du-an/p1/kho-ho-so/tai-lieu/d1')).toEqual({ page: 'kho-ho-so-du-an', id: 'p1', folderId: null, documentId: 'd1' });
    expect(parseRoute('#/quan-tri/ho-so-mau')).toEqual({ page: 'quan-tri', tab: 'ho-so-mau' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/kho-ho-so'))).toBe('p1');
    const item = MENU.flatMap((group) => group.items).find((entry) => entry.id === 'kho-ho-so');
    expect(item).toMatchObject({ label: 'Hồ sơ dự án', needsProject: true, pages: ['kho-ho-so-du-an'] });
    expect(item?.externalRoles).toBeUndefined();
    expect(item?.anyPermission).toBeUndefined();
    expect(item?.mobile).toBeUndefined();
    expect(item?.path('p1')).toBe('du-an/p1/kho-ho-so');
    expect(item?.path(null)).toBe('du-an');
    const labels = MENU.flatMap((group) => group.items.map((entry) => entry.label));
    expect(labels.indexOf('Hồ sơ dự án')).toBe(labels.indexOf('Hồ sơ hoàn thành') - 1);
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['HO_SO_MAU_SUA'] }], quyenCapRieng: [] })).toEqual(['ho-so-mau']);
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] })).not.toContain('ho-so-mau');
  });
});

describe('màn hình Hồ sơ dự án', () => {
  it('hiện cây, danh sách, tìm kiếm, tải lên, thư mục mới và tải gói', async () => {
    const s = server();
    render(<ProjectDossierPage projectId="p1" folderId="f1" documentId={null} />);
    expect(await screen.findByRole('heading', { name: 'Hồ sơ dự án — Cầu giả lập' })).toBeTruthy();
    const tree = screen.getByRole('navigation', { name: 'Cây thư mục' });
    expect(within(tree).getByRole('link', { name: /Thư mục tự gom\.\s*Bản vẽ/ })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Tài liệu trong thư mục' });
    expect(within(table).getByRole('columnheader', { name: 'Số văn bản' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Người' })).toBeTruthy();
    expect(within(table).getByRole('link', { name: 'Phụ lục hợp đồng giả lập' })).toBeTruthy();
    expect(within(table).getByText('PL-01')).toBeTruthy();
    expect(within(table).getByText('Người dùng giả lập')).toBeTruthy();
    expect(within(table).getByText('01/09/2026')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Tìm tài liệu'), { target: { value: 'phụ lục' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    expect(await screen.findByText('Kết quả tìm giả lập')).toBeTruthy();
    expect(s.calls.some((call) => call.url.includes(`/ho-so/tim?q=${encodeURIComponent('phụ lục')}`))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ tìm' }));
    expect(await screen.findByRole('link', { name: 'Phụ lục hợp đồng giả lập' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Tải lên' }));
    const upload = await screen.findByRole('dialog', { name: 'Tải tài liệu lên' });
    fireEvent.change(within(upload).getByLabelText(/^Tệp/), { target: { files: [new File(['giả lập'], 'phu-luc.pdf', { type: 'application/pdf' })] } });
    fireEvent.change(within(upload).getByLabelText('Tên tài liệu'), { target: { value: 'Biên bản giả lập' } });
    fireEvent.change(within(upload).getByLabelText('Số văn bản'), { target: { value: 'BB-01' } });
    fireEvent.click(within(upload).getByRole('button', { name: 'Tải lên' }));
    await waitFor(() => expect(s.calls.some((call) => call.method === 'POST' && call.url.endsWith('/ho-so/tai-lieu'))).toBe(true));
    const body = s.calls.find((call) => call.method === 'POST' && call.url.endsWith('/ho-so/tai-lieu'))!.body as FormData;
    expect(body.get('thuMucId')).toBe('f1');
    expect(body.get('ten')).toBe('Biên bản giả lập');
    expect(body.get('soVanBan')).toBe('BB-01');
    expect(body.get('tep')).toBeInstanceOf(File);
    expect(body.get('moTa')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thư mục mới' }));
    const created = await screen.findByRole('dialog', { name: 'Thư mục mới' });
    fireEvent.change(within(created).getByLabelText('Tên thư mục'), { target: { value: 'Thư mục giả lập' } });
    fireEvent.click(within(created).getByRole('button', { name: 'Tạo thư mục' }));
    await waitFor(() => expect(s.calls.some((call) => call.method === 'POST' && call.url.endsWith('/ho-so/thu-muc'))).toBe(true));
    expect(jsonOf(s.calls.find((call) => call.method === 'POST' && call.url.endsWith('/ho-so/thu-muc'))!.body)).toEqual({ ten: 'Thư mục giả lập', chaId: 'f1' });

    fireEvent.click(screen.getByRole('button', { name: 'Tải gói' }));
    await waitFor(() => expect(s.calls.some((call) => call.url.endsWith('/thu-muc/f1/goi'))).toBe(true));
  });

  it('M28-2c (docs/61 mục 4.2): tệp trùng báo chỗ đã có; vẫn lưu thành tài liệu mới phải ghi lý do', async () => {
    let attempts = 0;
    const s = server({
      'POST /api/du-an/p1/ho-so/tai-lieu': () => {
        attempts += 1;
        return attempts === 1
          ? { status: 409, body: { statusCode: 409, message: 'Tệp này đã có ở: Hợp đồng / Phụ lục hợp đồng giả lập', trung: [{ taiLieuId: 'd1' }] } }
          : { status: 201, body: { id: 'd-moi' } };
      },
    });
    render(<ProjectDossierPage projectId="p1" folderId="f1" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải lên' }));
    const upload = await screen.findByRole('dialog', { name: 'Tải tài liệu lên' });
    fireEvent.change(within(upload).getByLabelText(/^Tệp/), { target: { files: [new File(['giả lập'], 'phu-luc.pdf', { type: 'application/pdf' })] } });
    fireEvent.change(within(upload).getByLabelText('Tên tài liệu'), { target: { value: 'Bản sao giả lập' } });
    fireEvent.click(within(upload).getByRole('button', { name: 'Tải lên' }));
    expect(await within(upload).findByRole('alert')).toBeTruthy();
    expect(within(upload).getAllByText(/Tệp này đã có ở: Hợp đồng \/ Phụ lục hợp đồng giả lập/).length).toBeGreaterThan(0);
    const keep = within(upload).getByRole('button', { name: 'Vẫn lưu thành tài liệu mới' });
    fireEvent.click(keep);
    expect(await within(upload).findByText('Ghi lý do vẫn lưu tệp trùng thành tài liệu mới.')).toBeTruthy();
    expect(attempts).toBe(1);
    fireEvent.change(within(upload).getByLabelText(/Lý do vẫn lưu thành tài liệu mới/), { target: { value: 'Lưu bản tra cứu (giả lập)' } });
    fireEvent.click(keep);
    await waitFor(() => expect(attempts).toBe(2));
    const body = s.calls.filter((call) => call.method === 'POST' && call.url.endsWith('/ho-so/tai-lieu')).at(-1)!.body as FormData;
    expect(body.get('xuLyTrung')).toBe('TAI_LIEU_MOI');
    expect(body.get('lyDoTrung')).toBe('Lưu bản tra cứu (giả lập)');
  });

  it('M28-2d (docs/61 mục 4.4): ô Hợp đồng ở form tải lên gửi hopDongId; tài khoản ngoài không có ô này', async () => {
    const s = server({ '/api/du-an/p1/hop-dong': [{ id: 'hd1', number: 'HĐ-GL-01', title: 'Thi công cầu giả lập' }] });
    const { unmount } = render(<ProjectDossierPage projectId="p1" folderId="f1" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải lên' }));
    const upload = await screen.findByRole('dialog', { name: 'Tải tài liệu lên' });
    const select = await within(upload).findByLabelText(/^Hợp đồng/);
    fireEvent.change(select, { target: { value: 'hd1' } });
    fireEvent.change(within(upload).getByLabelText(/^Tệp/), { target: { files: [new File(['giả lập'], 'hop-dong.pdf', { type: 'application/pdf' })] } });
    fireEvent.change(within(upload).getByLabelText('Tên tài liệu'), { target: { value: 'Hợp đồng giả lập' } });
    fireEvent.click(within(upload).getByRole('button', { name: 'Tải lên' }));
    await waitFor(() => expect(s.calls.some((call) => call.method === 'POST' && call.url.endsWith('/ho-so/tai-lieu'))).toBe(true));
    const body = s.calls.filter((call) => call.method === 'POST' && call.url.endsWith('/ho-so/tai-lieu')).at(-1)!.body as FormData;
    expect(body.get('hopDongId')).toBe('hd1');
    unmount();

    const outside = server({ '/api/du-an/p1/hop-dong': [{ id: 'hd1', number: 'HĐ-GL-01', title: null }] });
    render(<ProjectDossierPage projectId="p1" folderId="f1" documentId={null} external />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải lên' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tải tài liệu lên' });
    expect(within(dialog).queryByLabelText(/^Hợp đồng/)).toBeNull();
    expect(outside.calls.some((call) => call.url.endsWith('/hop-dong'))).toBe(false);
  });

  it('bổ sung từ mẫu gửi đúng đường dẫn sau khi xác nhận', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const s = server();
    render(<ProjectDossierPage projectId="p1" folderId="f1" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bổ sung từ mẫu' }));
    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(s.calls.some((call) => call.method === 'POST' && call.url.endsWith('/bo-sung-tu-mau'))).toBe(true));
  });

  it('ẩn nút sửa khi không có quyền', async () => {
    server({}, me([]));
    render(<ProjectDossierPage projectId="p1" folderId="f1" documentId={null} />);
    expect(await screen.findByRole('table', { name: 'Tài liệu trong thư mục' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải lên' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Thư mục mới' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bổ sung từ mẫu' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tải gói' })).toBeTruthy();
  });

  it('thư mục tự gom chỉ xem, vẫn tải gói và mở bản ghi', async () => {
    server();
    render(<ProjectDossierPage projectId="p1" folderId="f2" documentId={null} />);
    expect(await screen.findByText('Hợp đồng giả lập')).toBeTruthy();
    expect(screen.getByText(/Thư mục tự gom chỉ để xem, không tải tệp vào đây/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mở bản ghi' })).toHaveAttribute('href', '#/hop-dong/hd1');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải lên' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Thư mục mới' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tải gói' })).toBeTruthy();
  });

  it('điện thoại dùng đường dẫn và danh sách, không vẽ cây', async () => {
    media(true);
    server();
    render(<ProjectDossierPage projectId="p1" folderId={null} documentId={null} />);
    expect(await screen.findByRole('navigation', { name: 'Vị trí' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Tự gom: Bản vẽ/ })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Cây thư mục' })).toBeNull();
  });

  it('xem trước PDF và ảnh của phiên bản mới nhất', async () => {
    server();
    const pdf = render(<ProjectDossierPage projectId="p1" folderId="f1" documentId="d1" />);
    expect(await screen.findByTitle('Xem trước phu-luc.pdf')).toHaveAttribute('src', 'blob:gia-lap');
    expect(screen.getByRole('heading', { name: 'Phụ lục hợp đồng giả lập' })).toBeTruthy();
    pdf.unmount();

    server({ '/api/du-an/p1/ho-so/tai-lieu/d1': IMAGE_DOC });
    render(<ProjectDossierPage projectId="p1" folderId="f1" documentId="d1" />);
    expect(await screen.findByRole('img', { name: 'Xem trước anh-gia-lap.jpg' })).toHaveAttribute('src', 'blob:gia-lap');
  });
});

describe('Quản trị → Hồ sơ mẫu', () => {
  const admin = { vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['HO_SO_MAU_SUA'] }], quyenCapRieng: [] };

  it('sửa tên, thứ tự, tự gom, vai trò rồi lưu, giữ quyền xem', async () => {
    const s = mockServer({
      '/api/toi': admin,
      '/api/cau-hinh/ho-so-du-an/cay-mau': { nut: TEMPLATE, macDinh: DEFAULT_TEMPLATE },
      'PUT /api/cau-hinh/ho-so-du-an/cay-mau': { nut: TEMPLATE },
    });
    render(<AdminPage tab="ho-so-mau" />);
    expect(await screen.findByRole('heading', { name: '04 — Chi phí' })).toBeTruthy();
    expect(screen.getByText(/Chỉ người có quyền CHI_PHI_XEM mới xem/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tên 01'), { target: { value: 'Hợp đồng đã sửa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đưa 02 lên' }));
    fireEvent.change(screen.getByLabelText('Tự gom 02'), { target: { value: 'HOP_DONG' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tư vấn giám sát (01)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thư mục' }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm thư mục mẫu' });
    expect((within(dialog).getByLabelText('Mã') as HTMLInputElement).value).toBe('M04');
    fireEvent.change(within(dialog).getByLabelText('Tên thư mục mẫu'), { target: { value: 'Biên bản giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm vào cây' }));
    expect(await screen.findByRole('heading', { name: 'M04 — Biên bản giả lập' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cây mẫu' }));
    await waitFor(() => expect(s.calls.some((call) => call.method === 'PUT')).toBe(true));
    const saved = jsonOf(s.calls.find((call) => call.method === 'PUT')!.body).nut as TemplateNode[];
    expect(saved.find((item) => item.ma === '04')!.quyenXem).toBe('CHI_PHI_XEM');
    expect(saved.find((item) => item.ma === '02')).toMatchObject({ thuTu: 0, tuGom: 'HOP_DONG' });
    expect(saved.find((item) => item.ma === '01')).toMatchObject({ ten: 'Hợp đồng đã sửa', thuTu: 1, vaiTroNgoai: ['TU_VAN_GIAM_SAT'] });
    expect(saved.find((item) => item.ma === 'M04')).toMatchObject({ ten: 'Biên bản giả lập', thuTu: 3, maCha: null, quyenXem: null });
  });

  it('đặt lại mẫu mặc định chỉ đổi bản nháp, chưa gửi', async () => {
    const s = mockServer({
      '/api/toi': admin,
      '/api/cau-hinh/ho-so-du-an/cay-mau': { nut: TEMPLATE, macDinh: DEFAULT_TEMPLATE },
    });
    render(<AdminPage tab="ho-so-mau" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đặt lại mẫu mặc định' }));
    expect(await screen.findByRole('heading', { name: '00 — Mặc định' })).toBeTruthy();
    expect(s.calls.some((call) => call.method === 'PUT')).toBe(false);
  });
});

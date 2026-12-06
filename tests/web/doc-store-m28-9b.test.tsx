// M28-9b (docs/61 mục 3.1, 3.3, 3.9, 4.9, 5; mục 6 số 1): kho hồ sơ — hộp Chỉ định người xem, Chia sẻ ra ngoài ngay trên chi tiết tài liệu,
// hộp Quyền thư mục (quyenXem, vai trò tải lên, chuyển chỗ). Dữ liệu giả lập. Giao diện chỉ ẩn nút; máy chủ vẫn kiểm quyền và phạm vi.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { canShareOut, endOfDayVn, moveTargets, vnDatePlus, type StoreConfig, type StoreDocument, type StoreFolder } from '../../app/web/src/docstore/model';
import { DocStorePage } from '../../app/web/src/pages/DocStorePage';
import { mockServer } from './helpers';

const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const me = (quyen: string[]) => ({ vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', ...quyen] }], quyenCapRieng: [] });
const MANAGER = me(['KHO_HO_SO_SUA', 'KHO_HO_SO_QUAN_LY', 'KHO_HO_SO_CHIA_SE']);
const SHARER = me(['KHO_HO_SO_SUA', 'KHO_HO_SO_CHIA_SE']);
const READER = me([]);

const CONFIG: StoreConfig = {
  loaiHoSo: [{ ma: 'QUYET_DINH', ten: 'Quyết định', doMatMacDinh: 'BINH_THUONG', canOcr: false, truongBatBuoc: [], khoaKhiBanHanh: false }],
  chung: { chiaSeToiDaNgay: 30 },
  phapLy: { nhacBiMatNhaNuoc: 'Nhắc giả lập.', nhacKySo: 'Nhắc ký số giả lập.' },
};
const folder = (extra: Partial<StoreFolder> & Pick<StoreFolder, 'id' | 'ten'>): StoreFolder => ({
  phamVi: 'CONG_TY', donViId: null, maMau: null, chaId: null, thuTu: 0, loai: 'THUONG', tuGom: null, quyenXem: null, loaiMacDinh: null, doMatMacDinh: null, vaiTroTaiLen: [], chiDoc: false, ...extra,
});
const TREE: StoreFolder[] = [
  folder({ id: 'f1', ten: 'Quyết định', maMau: '02', thuTu: 0 }),
  folder({ id: 'f2', ten: 'Văn bản đến', maMau: '03', thuTu: 1, loai: 'TU_GOM', tuGom: 'VAN_BAN_DEN', chiDoc: true }),
  folder({ id: 'f1a', ten: 'Quyết định nhân sự', chaId: 'f1', thuTu: 0 }),
  folder({ id: 'f1b', ten: 'Quyết định khen thưởng', chaId: 'f1a', thuTu: 0 }),
  folder({ id: 'f3', ten: 'Tài liệu làm việc', thuTu: 2 }),
];
const doc = (extra: Partial<StoreDocument> & Pick<StoreDocument, 'id' | 'ten'>): StoreDocument => ({
  phamVi: 'CONG_TY', donViId: null, thuMucId: 'f1', loai: 'QUYET_DINH', doMat: 'BINH_THUONG', moTa: null, trichYeu: null, nguoiKy: null, soVanBan: null, ngayVanBan: null,
  noiBanHanh: null, chieu: null, nhan: [], trangThai: 'HIEN_HANH', banHanhLuc: null, nhomThoiHan: null, hanLuu: null, giuHoSo: false, trangThaiHuy: 'KHONG', trangThaiChu: 'XONG',
  coBanGiay: false, noiGiuBanGiay: null, thayTheBoi: null, duocTai: true, phienBan: [],
  ...extra,
});
const NORMAL = doc({ id: 'd1', ten: 'Quyết định giả lập' });
const PEOPLE = [{ id: 'u-ke-toan', hoTen: 'Kế toán giả lập', vaiTro: ['KE_TOAN'] }, { id: 'u-phap-che', hoTen: 'Pháp chế giả lập', vaiTro: ['PHAP_CHE'] }];
const OUTSIDERS = [{ id: 'u-tvgs', hoTen: 'Tư vấn giám sát giả lập', vaiTro: ['TU_VAN_GIAM_SAT'] }];
const RIGHTS = { thuMucId: 'f1a', quyenXem: null, vaiTroTaiLen: ['VAN_THU'], luaChonQuyen: ['KHO_HO_SO_XEM_HAN_CHE', 'NHAN_SU_HO_SO_XEM'], luaChonVaiTro: ['VAN_THU', 'KE_TOAN', 'BAN_GIAM_DOC'] };

function server(extra: Record<string, unknown> = {}, who: unknown = MANAGER) {
  return mockServer({
    '/api/toi': who,
    '/api/kho-ho-so/pham-vi': { congTy: true, donVi: [], duAn: [] },
    '/api/cau-hinh/kho-ho-so': CONFIG,
    '/api/kho-ho-so/thu-muc': TREE,
    '/api/kho-ho-so/thu-muc/f1': { thuMuc: TREE[0], taiLieu: [NORMAL], tuGom: [] },
    '/api/kho-ho-so/thu-muc/f1a': { thuMuc: TREE[2], taiLieu: [], tuGom: [] },
    '/api/kho-ho-so/thu-muc/f1a/quyen': RIGHTS,
    '/api/kho-ho-so/tai-lieu/d1': NORMAL,
    '/api/kho-ho-so/tai-lieu/d1/lich-su': [],
    '/api/kho-ho-so/chi-dinh': [],
    '/api/kho-ho-so/chia-se': [],
    '/api/kho-ho-so/nguoi-chon': PEOPLE,
    '/api/kho-ho-so/nguoi-nhan-chia-se': OUTSIDERS,
    'POST /api/kho-ho-so/chi-dinh': { id: 'g1' },
    'POST /api/kho-ho-so/chia-se': { id: 's1' },
    'PATCH /api/kho-ho-so/thu-muc/f1a': TREE[2],
    'PATCH /api/kho-ho-so/thu-muc/f1': TREE[0],
    ...extra,
  });
}

const CONG_TY = { pham: 'cong-ty' as const, donViId: null };

beforeEach(() => {
  setToken('gia-lap');
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false, media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
  }));
});

afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M28-9b: hàm thuần', () => {
  it('hạn chọn theo ngày tính đến cuối ngày giờ Việt Nam; ngày gợi ý cộng theo giờ Việt Nam', () => {
    expect(endOfDayVn('2026-12-14')).toBe('2026-12-14T23:59:59+07:00');
    expect(new Date(endOfDayVn('2026-12-14')).toISOString()).toBe('2026-12-14T16:59:59.000Z');
    // 18:00 UTC ngày 06/12 là 01:00 ngày 07/12 giờ Việt Nam.
    expect(vnDatePlus(0, new Date('2026-12-06T18:00:00.000Z'))).toBe('2026-12-07');
    expect(vnDatePlus(7, new Date('2026-12-06T01:00:00.000Z'))).toBe('2026-12-13');
  });

  it('docs/61 mục 4.1: chuyển thư mục — bỏ chính nó, con cháu của nó và thư mục tự gom', () => {
    expect(moveTargets(TREE, 'f1a').map((item) => item.id)).toEqual(['f1', 'f3']);
    expect(moveTargets(TREE, 'f3').map((item) => item.id)).toEqual(['f1', 'f1a', 'f1b']);
    expect(moveTargets(TREE, 'f1').map((item) => item.id)).toEqual(['f3']);
  });

  it('docs/61 mục 4.9: MAT không chia sẻ ra ngoài; HAN_CHE cần quản lý kho; thường cần quyền chia sẻ', () => {
    expect(canShareOut('MAT', true, true)).toBe(false);
    expect(canShareOut('HAN_CHE', true, false)).toBe(false);
    expect(canShareOut('HAN_CHE', false, true)).toBe(true);
    expect(canShareOut('BINH_THUONG', true, false)).toBe(true);
    expect(canShareOut('BINH_THUONG', false, false)).toBe(false);
  });
});

describe('M28-9b: chỉ định người xem và chia sẻ ra ngoài trên chi tiết tài liệu', () => {
  it('docs/61 mục 3.3, 5: quản lý kho chọn người trong phạm vi (lấy từ /kho-ho-so/nguoi-chon, không dùng /nguoi-dung), bắt buộc lý do', async () => {
    const { calls } = server();
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chỉ định người xem' }));
    const dialog = await screen.findByRole('dialog');
    const select = await within(dialog).findByLabelText(/Người được chỉ định/);
    await within(dialog).findByRole('option', { name: 'Kế toán giả lập (Kế toán)' });
    expect(calls.some((call) => call.url.startsWith('/api/kho-ho-so/nguoi-chon?taiLieuId=d1'))).toBe(true);
    expect(calls.some((call) => call.url.startsWith('/api/nguoi-dung'))).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉ định' }));
    expect(await within(dialog).findByText('Cần chọn người được chỉ định.')).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'u-phap-che' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉ định' }));
    expect(await within(dialog).findByText('Phải ghi lý do chỉ định.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/chi-dinh')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Quyền/), { target: { value: 'XEM_TAI' } });
    fireEvent.change(within(dialog).getByLabelText(/Hết hạn/), { target: { value: '2027-01-31' } });
    fireEvent.change(within(dialog).getByLabelText(/Lý do/), { target: { value: 'Rà soát pháp lý giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉ định' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/chi-dinh')).toBe(true));
    expect(jsonOf(calls.find((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/chi-dinh')!.body)).toEqual({
      taiLieuId: 'd1', nguoiDungId: 'u-phap-che', quyen: 'XEM_TAI', lyDo: 'Rà soát pháp lý giả lập', hetHan: '2027-01-31T23:59:59+07:00',
    });
  });

  it('ô tìm theo họ tên gửi q lên máy chủ (máy chủ lọc, giao diện không tự lọc)', async () => {
    const { calls } = server();
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chỉ định người xem' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Tìm theo họ tên/), { target: { value: 'Pháp' } });
    await waitFor(() => expect(calls.some((call) => call.url === `/api/kho-ho-so/nguoi-chon?taiLieuId=d1&q=${encodeURIComponent('Pháp')}`)).toBe(true));
  });

  it('docs/61 mục 3.9: chia sẻ ra ngoài chọn tài khoản ngoài từ /kho-ho-so/nguoi-nhan-chia-se, hạn mặc định 7 ngày, bắt buộc lý do', async () => {
    const { calls } = server({}, SHARER);
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chia sẻ ra ngoài' }));
    // Người chỉ có quyền chia sẻ không thấy khối chỉ định người xem.
    expect(screen.queryByRole('button', { name: 'Chỉ định người xem' })).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'Tư vấn giám sát giả lập (Tư vấn giám sát)' });
    expect((within(dialog).getByLabelText(/Hết hạn/) as HTMLInputElement).value).toBe(vnDatePlus(7));
    expect(within(dialog).getByText('Tối đa 30 ngày kể từ hôm nay.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Tài khoản ngoài/), { target: { value: 'u-tvgs' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chia sẻ' }));
    expect(await within(dialog).findByText('Phải ghi lý do chia sẻ.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText(/Cho tải tệp/));
    fireEvent.change(within(dialog).getByLabelText(/Lý do/), { target: { value: 'Gửi tư vấn giám sát đối chiếu (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chia sẻ' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/chia-se')).toBe(true));
    expect(jsonOf(calls.find((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/chia-se')!.body)).toEqual({
      taiLieuId: 'd1', nguoiDungId: 'u-tvgs', choTai: true, hetHan: endOfDayVn(vnDatePlus(7)), lyDo: 'Gửi tư vấn giám sát đối chiếu (giả lập)',
    });
  });

  it('docs/61 mục 4.9: tài liệu MAT không có nút chia sẻ, có dòng nhắc; HAN_CHE chỉ quản lý kho thấy nút chia sẻ', async () => {
    server({ '/api/kho-ho-so/tai-lieu/d1': doc({ id: 'd1', ten: 'Nghị quyết mật giả lập', doMat: 'MAT' }) });
    const { unmount } = render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    expect(await screen.findByText('Tài liệu mật không chia sẻ ra ngoài được.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chia sẻ ra ngoài' })).not.toBeInTheDocument();
    unmount();
    server({ '/api/kho-ho-so/tai-lieu/d1': doc({ id: 'd1', ten: 'Báo cáo hạn chế giả lập', doMat: 'HAN_CHE' }) }, SHARER);
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    expect(await screen.findByText('Báo cáo hạn chế giả lập')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Chia sẻ ra ngoài' })).not.toBeInTheDocument());
  });

  it('chỉ được xem (không tải) thì hộp chia sẻ không có ô cho tải', async () => {
    server({ '/api/kho-ho-so/tai-lieu/d1': doc({ id: 'd1', ten: 'Quyết định chỉ xem giả lập', duocTai: false }) });
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chia sẻ ra ngoài' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/Cho tải tệp/)).not.toBeInTheDocument();
  });

  it('người chỉ xem kho không thấy nút chỉ định, chia sẻ', async () => {
    server({}, READER);
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    expect(await screen.findByText('Chia sẻ cho tài khoản ngoài')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Chia sẻ ra ngoài' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Chỉ định người xem' })).not.toBeInTheDocument();
  });
});

describe('M28-9b: hộp Quyền thư mục', () => {
  it('docs/61 mục 3.1, 5: đổi quyền xem thêm, vai trò được tải lên, chuyển chỗ — gửi PATCH đúng trường', async () => {
    const { calls } = server();
    render(<DocStorePage {...CONG_TY} folderId="f1a" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quyền thư mục' }));
    const dialog = await screen.findByRole('dialog');
    const view = await within(dialog).findByLabelText(/Quyền xem thêm/);
    // Lựa chọn lấy từ máy chủ; vai trò hiện tên tiếng Việt, vai trò đã chọn được đánh dấu sẵn.
    expect(within(dialog).getByRole('option', { name: 'NHAN_SU_HO_SO_XEM' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Văn thư')).toBeChecked();
    expect(within(dialog).getByLabelText('Kế toán')).not.toBeChecked();
    // Thư mục cha chọn được không có chính nó, con của nó, thư mục tự gom.
    const parent = within(dialog).getByLabelText(/Nằm trong/);
    const options = within(parent).getAllByRole('option').map((option) => option.textContent?.trim());
    expect(options).toEqual(['— Gốc của kho —', 'Quyết định', 'Tài liệu làm việc']);
    fireEvent.change(view, { target: { value: 'NHAN_SU_HO_SO_XEM' } });
    fireEvent.click(within(dialog).getByLabelText('Văn thư'));
    fireEvent.click(within(dialog).getByLabelText('Kế toán'));
    fireEvent.change(parent, { target: { value: 'f3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
    expect(calls.find((call) => call.method === 'PATCH')!.url).toBe('/api/kho-ho-so/thu-muc/f1a');
    expect(jsonOf(calls.find((call) => call.method === 'PATCH')!.body)).toEqual({ ten: 'Quyết định nhân sự', chaId: 'f3', quyenXem: 'NHAN_SU_HO_SO_XEM', vaiTroTaiLen: ['KE_TOAN'] });
  });

  it('docs/61 mục 4.1: thư mục gốc theo mẫu không có ô chuyển chỗ và không gửi chaId', async () => {
    const { calls } = server({ '/api/kho-ho-so/thu-muc/f1/quyen': { ...RIGHTS, thuMucId: 'f1', vaiTroTaiLen: [] } });
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quyền thư mục' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Thư mục gốc theo mẫu của kho không chuyển chỗ được.')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Nằm trong/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
    expect(jsonOf(calls.find((call) => call.method === 'PATCH')!.body)).toEqual({ ten: 'Quyết định', quyenXem: null, vaiTroTaiLen: [] });
  });

  it('người không quản lý kho không thấy nút Quyền thư mục', async () => {
    server({}, SHARER);
    render(<DocStorePage {...CONG_TY} folderId="f1a" documentId={null} />);
    expect(await screen.findByRole('button', { name: 'Thư mục mới' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quyền thư mục' })).not.toBeInTheDocument();
  });
});

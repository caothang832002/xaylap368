// M29-6 (docs/62 mục 6 số 1): màn Tin nhắn trên máy tính. Dữ liệu đều là giả lập.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  allowMentionAll,
  chatWhen,
  dayLabel,
  filterByName,
  groupMessages,
  insertMention,
  mentionQuery,
  mentionSuggestions,
  mentionsIn,
  parseCoordinate,
  previewText,
  unreadTotal,
  type ChatDetail,
  type ChatListItem,
  type ChatMessage,
} from '../../app/web/src/chat/model';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { ChatPage } from '../../app/web/src/pages/ChatPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer, type Handler } from './helpers';

function localIso(daysAgo: number, hour: number, minute: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

const TODAY = localIso(0, 10, 5);
const YESTERDAY = localIso(1, 16, 40);
const PERMISSIONS = ['LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI'];
const ME = { id: 'u1', tenDangNhap: 'an.gl', hoTen: 'Nguyễn An', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: PERMISSIONS }] };
const ME_NO_CALL = { ...ME, vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: null, quyen: ['LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO'] }] };

function tin(partial: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'seq' | 'loai' | 'taoLuc'>): ChatMessage {
  return {
    nguoiGui: null, noiDung: null, daThuHoi: false, nhan: null, traLoi: null, nhac: [], nhacTatCa: false, viTri: null, tep: [], soanLuc: null, guiKhiMatMang: false, thuHoiLuc: null, ...partial,
  };
}

const MESSAGES: ChatMessage[] = [
  tin({ id: 'm0', seq: 1, loai: 'HE_THONG', noiDung: 'Nguyễn An đã tạo nhóm.', taoLuc: YESTERDAY }),
  tin({ id: 'm1', seq: 2, loai: 'VAN_BAN', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, noiDung: 'Xem biên bản này.', taoLuc: localIso(0, 10, 6), traLoi: { id: 'm0', trichDan: 'Nguyễn An đã tạo nhóm.', an: false } }),
  tin({ id: 'm2', seq: 3, loai: 'VAN_BAN', nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' }, noiDung: 'Tôi đã xem.', taoLuc: localIso(0, 10, 7) }),
  tin({
    id: 'm3', seq: 4, loai: 'ANH', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, taoLuc: localIso(0, 10, 8),
    tep: [{ id: 'f1', tenTep: 'bien-ban.jpg', loaiTep: 'image/jpeg', kichThuoc: 120000, sha256: 'abc', coThuNho: true, duongDan: '/lien-lac/cuoc-tro-chuyen/c1/tep/f1', thuNho: '/lien-lac/cuoc-tro-chuyen/c1/tep/f1/thu-nho' }],
  }),
  tin({
    id: 'm4', seq: 5, loai: 'TEP', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, taoLuc: localIso(0, 10, 9),
    tep: [{ id: 'f2', tenTep: 'khoi-luong.pdf', loaiTep: 'application/pdf', kichThuoc: 2_621_440, sha256: 'def', coThuNho: false, duongDan: '/lien-lac/cuoc-tro-chuyen/c1/tep/f2', thuNho: null }],
  }),
  tin({
    id: 'm5', seq: 6, loai: 'VI_TRI', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, taoLuc: localIso(0, 10, 10),
    viTri: { viDo: '21.028500', kinhDo: '105.854200', doChinhXac: 12, nhan: 'Cổng công trường', lienKet: 'geo:21.028500,105.854200' },
  }),
];

const DETAIL_C1: ChatDetail = {
  id: 'c1', loai: 'MOT_MOT', ten: 'Lê Thị Bình', nhan: null, duAnId: null, donViId: null, doiTuong: null, daLuuTru: false, soThuTuCuoi: 6, tinCuoiLuc: TODAY,
  thanhVien: [
    { id: 'u1', hoTen: 'Nguyễn An', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
    { id: 'u2', hoTen: 'Lê Thị Bình', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
  ],
  cuaToi: { vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daGhim: false, tatTiengDen: null, docDen: 0, daRoi: false },
};

const DETAIL_C4: ChatDetail = {
  id: 'c4', loai: 'NHOM', ten: 'Tổ thi công', nhan: null, duAnId: 'p1', donViId: null, doiTuong: { loai: 'NHAT_KY', ma: 'nk1' }, daLuuTru: false, soThuTuCuoi: 1, tinCuoiLuc: TODAY,
  thanhVien: [
    { id: 'u1', hoTen: 'Nguyễn An', vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
    { id: 'u2', hoTen: 'Lê Thị Bình', vaiTro: 'THANH_VIEN', nguon: 'TU_GOM', daRoi: false, roiLuc: null },
  ],
  cuaToi: { vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_THEM', daGhim: false, tatTiengDen: null, docDen: 0, daRoi: false },
};

const LIST: ChatListItem[] = [
  { id: 'c1', loai: 'MOT_MOT', ten: 'Lê Thị Bình', nhan: null, duAnId: null, donViId: null, doiTuong: null, daLuuTru: false, tinCuoiLuc: TODAY, soChuaDoc: 2, daGhim: false, tatTiengDen: null, daRoi: false, xemTruoc: { noiDung: 'Gửi biên bản', daThuHoi: false, nhan: null, loai: 'VAN_BAN' } },
  { id: 'c2', loai: 'DU_AN', ten: 'DA-GL-01', nhan: 'Dự án', duAnId: 'p1', donViId: null, doiTuong: null, daLuuTru: false, tinCuoiLuc: YESTERDAY, soChuaDoc: 0, daGhim: false, tatTiengDen: null, daRoi: false, xemTruoc: { noiDung: null, daThuHoi: true, nhan: 'Tin nhắn đã được thu hồi', loai: 'VAN_BAN' } },
  { id: 'c3', loai: 'DON_VI', ten: 'Phòng Kế hoạch', nhan: 'Phòng', duAnId: null, donViId: 'dv1', doiTuong: null, daLuuTru: false, tinCuoiLuc: TODAY, soChuaDoc: 1, daGhim: false, tatTiengDen: '2099-01-01T00:00:00.000Z', daRoi: false, xemTruoc: { noiDung: 'Họp chiều', daThuHoi: false, nhan: null, loai: 'VAN_BAN' } },
];

const DIRECTORY = [
  { id: 'u2', hoTen: 'Lê Thị Bình', tenDangNhap: 'binh.gl' },
  { id: 'u3', hoTen: 'Trần Văn C', tenDangNhap: 'tran.gl' },
];

function echo(payload: Record<string, unknown>): ChatMessage {
  const place = payload.loai === 'VI_TRI';
  return tin({
    id: 'm-moi', seq: 7, loai: place ? 'VI_TRI' : 'VAN_BAN', nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' }, taoLuc: new Date().toISOString(),
    noiDung: typeof payload.noiDung === 'string' ? payload.noiDung : null,
    viTri: place ? { viDo: String(payload.viDo), kinhDo: String(payload.kinhDo), doChinhXac: null, nhan: typeof payload.nhan === 'string' ? payload.nhan : null, lienKet: `geo:${payload.viDo},${payload.kinhDo}` } : null,
  });
}

function detailOf(id: string): ChatDetail {
  if (id === 'c4') return DETAIL_C4;
  if (id === 'c1') return DETAIL_C1;
  return { ...DETAIL_C1, id, ten: 'Cuộc mới', loai: 'MOT_MOT', thanhVien: DETAIL_C1.thanhVien, soThuTuCuoi: 0 };
}

function routes(): Record<string, Handler | unknown> {
  return {
    'GET /api/toi': ME,
    'GET /api/lien-lac/cuoc-tro-chuyen': { cuoc: LIST },
    'GET /api/lien-lac/cau-hinh': { batGoi: false, nhaCungCapGoi: 'TAT', nguongNhacTatCa: 20, kichThuocTepToiDaMb: 25 },
    'GET /api/lien-lac/thong-bao-xu-ly': { noiDung: 'Nội dung xử lý dữ liệu giả lập', daDoc: true, docLuc: null },
    'GET /api/lien-lac/danh-ba': (_init: RequestInit | undefined, url: string) => {
      const q = decodeURIComponent(url.split('q=')[1] ?? '').toLowerCase();
      const nguoi = q ? DIRECTORY.filter((person) => person.hoTen.toLowerCase().includes(q) || person.tenDangNhap.includes(q)) : DIRECTORY;
      return { body: { nguoi } };
    },
    'GET /api/lien-lac/cai-dat-thong-bao': { muc: 'TAT_CA', tu: null, den: null, cuocTroChuyenId: 'c1', apDung: 'MAC_DINH' },
    'PUT /api/lien-lac/cai-dat-thong-bao': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
    'GET /api/lien-lac/cuoc-tro-chuyen/c1': DETAIL_C1,
    'GET /api/lien-lac/cuoc-tro-chuyen/c4': DETAIL_C4,
    'GET /api/lien-lac/cuoc-tro-chuyen/c8': detailOf('c8'),
    'GET /api/lien-lac/cuoc-tro-chuyen/c9': detailOf('c9'),
    'GET /api/lien-lac/cuoc-tro-chuyen/c1/tin': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('truocSeq=') ? { tin: [], conTrang: false, truocSeq: null } : { tin: MESSAGES, conTrang: false, truocSeq: null } }),
    'GET /api/lien-lac/cuoc-tro-chuyen/c4/tin': { tin: [tin({ id: 'g1', seq: 1, loai: 'VAN_BAN', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, noiDung: 'Nhóm đã lập.', taoLuc: TODAY })], conTrang: false, truocSeq: null },
    'GET /api/lien-lac/cuoc-tro-chuyen/c8/tin': { tin: [], conTrang: false, truocSeq: null },
    'GET /api/lien-lac/cuoc-tro-chuyen/c9/tin': { tin: [], conTrang: false, truocSeq: null },
    'GET /api/lien-lac/cuoc-tro-chuyen/c1/tin/*': (_init: RequestInit | undefined, url: string) => ({
      body: url.includes('/m0/') ? { soNguoi: 0, danhSach: [] } : { soNguoi: 1, danhSach: [{ id: 'u2', hoTen: 'Lê Thị Bình', docDen: 6 }] },
    }),
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/da-doc': { docDen: 6 },
    'POST /api/lien-lac/cuoc-tro-chuyen/c4/da-doc': { docDen: 1 },
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/tin': (init: RequestInit | undefined) => ({ body: echo(JSON.parse(String(init?.body)) as Record<string, unknown>) }),
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/tin/*': (_init: RequestInit | undefined, url: string) => (url.endsWith('/thu-hoi') ? { body: tin({ id: 'm2', seq: 3, loai: 'VAN_BAN', nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' }, daThuHoi: true, nhan: 'Tin nhắn đã được thu hồi', taoLuc: TODAY }) } : { status: 404, body: { message: 'Không tìm thấy.' } }),
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/tep': { id: 'm-tep', seq: 8, loai: 'TEP', nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' }, noiDung: null, daThuHoi: false, nhan: null, traLoi: null, nhac: [], nhacTatCa: false, viTri: null, tep: [{ id: 'f9', tenTep: 'bien-ban.pdf', loaiTep: 'application/pdf', kichThuoc: 8, sha256: 'abc', coThuNho: false, duongDan: '/lien-lac/x', thuNho: null }], taoLuc: TODAY, soanLuc: null, guiKhiMatMang: false, thuHoiLuc: null },
    'GET /api/lien-lac/cuoc-tro-chuyen/c4/tep': { tep: [{ id: 'f4', tenTep: 'ban-ve.pdf', loaiTep: 'application/pdf', kichThuoc: 100, sha256: 'abc', coThuNho: false, duongDan: '/lien-lac/x', thuNho: null }] },
    'POST /api/lien-lac/cuoc-tro-chuyen/c4/thanh-vien': (init: RequestInit | undefined) => ({ body: { ...DETAIL_C4, thanhVien: [...DETAIL_C4.thanhVien, { id: 'u3', hoTen: 'Trần Văn C', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null }] }, echoed: init?.body }),
    'DELETE /api/lien-lac/cuoc-tro-chuyen/c4/thanh-vien/u2': { ...DETAIL_C4, thanhVien: [DETAIL_C4.thanhVien[0]] },
    'POST /api/lien-lac/cuoc-tro-chuyen/c4/ghim': (init: RequestInit | undefined) => {
      const payload = JSON.parse(String(init?.body)) as { ghim?: boolean };
      return { body: { ...DETAIL_C4, cuaToi: { ...DETAIL_C4.cuaToi, daGhim: payload.ghim === true } } };
    },
    'POST /api/lien-lac/cuoc-tro-chuyen/c4/tat-tieng': (init: RequestInit | undefined) => {
      const payload = JSON.parse(String(init?.body)) as { den?: string | null };
      return { body: { ...DETAIL_C4, cuaToi: { ...DETAIL_C4.cuaToi, tatTiengDen: payload.den ?? null } } };
    },
    'POST /api/lien-lac/mot-mot': { ...DETAIL_C1, id: 'c9', ten: 'Trần Văn C' },
    'POST /api/lien-lac/nhom': { ...DETAIL_C4, id: 'c8', ten: 'Tổ giả lập' },
    'POST /api/lien-lac/thong-bao-xu-ly/da-doc': { noiDung: 'Nội dung xử lý dữ liệu giả lập', daDoc: true },
  };
}

function open(hash = '#/tin-nhan/c1', extra: Record<string, Handler | unknown> = {}) {
  window.location.hash = hash;
  const server = mockServer({ ...routes(), ...extra });
  render(<ChatPage />);
  return server;
}

function bodyOf(calls: { method: string; url: string; body: unknown }[], method: string, url: string) {
  const call = calls.find((item) => item.method === method && item.url === url);
  return call ? (JSON.parse(String(call.body)) as Record<string, unknown>) : null;
}

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
  window.location.hash = '';
});

describe('M29-6: hàm thuần', () => {
  it('cộng tin chưa đọc, xem trước, lọc tên không dấu, nhóm ngày, nhắc tên và tọa độ', () => {
    expect(unreadTotal([{ soChuaDoc: 2 }, { soChuaDoc: 3 }, { soChuaDoc: -4 }, { soChuaDoc: Number.NaN }])).toBe(5);
    expect(previewText(null)).toBe('Chưa có tin');
    expect(previewText({ noiDung: null, daThuHoi: true, nhan: 'Tin nhắn đã được thu hồi', loai: 'VAN_BAN' })).toBe('Tin nhắn đã được thu hồi');
    expect(previewText({ noiDung: null, daThuHoi: false, nhan: null, loai: 'ANH' })).toBe('Ảnh');
    expect(filterByName([{ ten: 'Đường dẫn' }, { ten: 'Kho' }], 'duong').map((row) => row.ten)).toEqual(['Đường dẫn']);
    const groups = groupMessages([{ taoLuc: YESTERDAY }, { taoLuc: TODAY }]);
    expect(groups.map((group) => group.label)).toEqual(['Hôm qua', 'Hôm nay']);
    expect(dayLabel(TODAY)).toBe('Hôm nay');
    expect(dayLabel(YESTERDAY)).toBe('Hôm qua');
    const names = ['Lê Thị Bình'];
    expect(mentionQuery('@Lê', 3, names)).toBe('Lê');
    expect(mentionQuery('Xin @Lê Thị Bình ', 'Xin @Lê Thị Bình '.length, names)).toBeNull();
    const choices = mentionSuggestions([{ id: 'u2', hoTen: 'Lê Thị Bình' }, { id: 'u1', hoTen: 'Nguyễn An', daRoi: true }], 'le', 'u1', false);
    expect(choices.map((choice) => choice.label)).toEqual(['Lê Thị Bình']);
    expect(insertMention('@Lê', 3, 'Lê Thị Bình')).toEqual({ text: '@Lê Thị Bình ', cursor: 13 });
    expect(mentionsIn('@Lê Thị Bình @tất cả', [{ id: 'u2', hoTen: 'Lê Thị Bình' }], 'u1', true)).toEqual({ ids: ['u2'], all: true });
    expect(allowMentionAll('QUAN_TRI_NHOM', 21, 20)).toBe(true);
    expect(allowMentionAll('QUAN_TRI_NHOM', 20, 20)).toBe(false);
    expect(allowMentionAll('THANH_VIEN', 21, 20)).toBe(false);
    expect(parseCoordinate('21,0285', 90)).toBe('21.0285');
    expect(parseCoordinate('91', 90)).toBeNull();
    expect(parseCoordinate('-181', 180)).toBeNull();
  });
});

describe('M29-6: menu và đường dẫn', () => {
  it('mục Tin nhắn đứng đầu nhóm Văn phòng, sau Thi công, có số chưa đọc, cần quyền dùng, có trên thanh dưới điện thoại', () => {
    const titles = MENU.map((group) => group.title);
    expect(titles[titles.indexOf('Văn phòng') - 1]).toBe('Thi công');
    const group = MENU.find((item) => item.title === 'Văn phòng');
    expect(group?.items[0]).toMatchObject({ id: 'tin-nhan', label: 'Tin nhắn', countKey: 'tin-nhan', anyPermission: ['LIEN_LAC_DUNG'], pages: ['tin-nhan'], mobile: true, mobileLabel: 'Tin nhắn' });
    expect(group?.items[0]?.mobile).toBe(true);
    expect(group?.items[0]?.externalRoles).toBeUndefined();
    expect(group?.items[0]?.path(null)).toBe('tin-nhan');
    expect(visibleMenu(ME).flatMap((item) => item.items.map((entry) => entry.label))).toContain('Tin nhắn');
    expect(visibleMenu(null).flatMap((item) => item.items.map((entry) => entry.label))).not.toContain('Tin nhắn');
    expect(parseRoute('#/tin-nhan')).toEqual({ page: 'tin-nhan', id: null });
    expect(parseRoute('#/tin-nhan/c1')).toEqual({ page: 'tin-nhan', id: 'c1' });
  });

  it('khung bố cục hiện tổng tin chưa đọc', async () => {
    mockServer({
      '/api/du-an': [],
      '/api/nhac-han': { muc: [] },
      '/api/viec-cua-toi': { so: 0 },
      '/api/cho-toi-duyet': { tong: 0 },
      '/api/lien-lac/cuoc-tro-chuyen': { cuoc: [{ soChuaDoc: 2 }, { soChuaDoc: 3 }] },
    });
    render(<AppShell me={ME} route={{ page: 'du-an' }} onLogout={() => undefined}>{null}</AppShell>);
    expect(await screen.findByLabelText('5 tin chưa đọc')).toHaveTextContent('5');
    // GY-0025b: menu gọn vẫn hiện mục Tin nhắn khi có tin chưa đọc.
    expect(screen.getByText('Việc của bạn')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' })); // GY-0025b: vai trò nào cũng mở menu gọn trước
    expect(screen.getByText('Văn phòng')).toBeInTheDocument();
  });
});

describe('M29-6: màn hình', () => {
  it('danh sách, khung tin, đã xem và đánh dấu đã đọc', async () => {
    const { calls } = open();
    const link = await screen.findByRole('link', { name: /Lê Thị Bình/ });
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(within(link).getByText('L')).toBeInTheDocument();
    expect(within(link).getByText('Gửi biên bản')).toBeInTheDocument();
    expect(within(link).getByText(chatWhen(TODAY))).toBeInTheDocument();
    expect(within(link).getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Đã tắt tiếng')).toBeInTheDocument();
    expect(screen.getByText('Dự án')).toBeInTheDocument();
    expect(screen.getByText('Phòng')).toBeInTheDocument();
    expect(screen.getByText('Tin nhắn đã được thu hồi')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tìm theo tên'), { target: { value: 'ke hoach' } });
    expect(screen.getByRole('link', { name: /Phòng Kế hoạch/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Lê Thị Bình/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Tìm theo tên'), { target: { value: '' } });
    expect(await screen.findByRole('article', { name: 'Tin 3' })).toHaveClass('ui-tin-bong-toi');
    expect(screen.getByRole('article', { name: 'Tin 2' })).not.toHaveClass('ui-tin-bong-toi');
    expect(screen.getByRole('article', { name: 'Tin 1' })).toHaveClass('ui-tin-he-thong');
    expect(screen.getByText('Hôm nay')).toBeInTheDocument();
    expect(screen.getByText('Hôm qua')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Tin 2' })).getByText('Nguyễn An đã tạo nhóm.')).toBeInTheDocument();
    expect(screen.getByText('bien-ban.jpg')).toBeInTheDocument();
    expect(screen.getByText('khoi-luong.pdf')).toBeInTheDocument();
    expect(screen.getByText('2,5 MB')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở trên bản đồ của máy' })).toHaveAttribute('href', 'geo:21.028500,105.854200');
    expect(screen.getByText('Cổng công trường')).toBeInTheDocument();
    expect(await screen.findByText('Đã xem')).toBeInTheDocument();
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c1/da-doc')).toEqual({ seq: 6 }));
    expect(await screen.findByText('không tải được ảnh')).toBeInTheDocument();
  });

  it('gửi tin, nhắc tên, trả lời, chép, thu hồi, ai đã xem và gắn căn cứ không gọi máy chủ', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { calls } = open();
    const box = await screen.findByLabelText('Soạn tin');
    fireEvent.change(box, { target: { value: 'Xin chào', selectionStart: 8 } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c1/tin')?.noiDung).toBe('Xin chào'));
    const sent = bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c1/tin');
    expect(sent?.clientMessageId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(sent?.guiKhiMatMang).toBeUndefined();
    expect(typeof sent?.soanLuc).toBe('string');

    fireEvent.change(screen.getByLabelText('Soạn tin'), { target: { value: '@Lê', selectionStart: 3 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Lê Thị Bình' }));
    expect(screen.getByLabelText('Soạn tin')).toHaveValue('@Lê Thị Bình ');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'POST' && call.url.endsWith('/tin')).length).toBeGreaterThanOrEqual(2));
    const mentioned = JSON.parse(String(calls.filter((call) => call.method === 'POST' && call.url.endsWith('/tin')).at(-1)?.body)) as { nhac?: string[] };
    expect(mentioned.nhac).toEqual(['u2']);

    fireEvent.click(within(screen.getByRole('article', { name: 'Tin 2' })).getByRole('button', { name: 'Trả lời' }));
    expect(screen.getByText('Đang trả lời')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Soạn tin'), { target: { value: 'Đã nhận', selectionStart: 7 } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => {
      const reply = calls.filter((call) => call.method === 'POST' && call.url.endsWith('/tin')).map((call) => JSON.parse(String(call.body)) as { traLoiId?: string });
      expect(reply.some((item) => item.traLoiId === 'm1')).toBe(true);
    });

    fireEvent.click(within(screen.getByRole('article', { name: 'Tin 2' })).getByRole('button', { name: 'Sao chép' }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(within(screen.getByRole('article', { name: 'Tin 2' })).getByText(/Đã chép/)).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('article', { name: 'Tin 3' })).getByRole('button', { name: 'Thu hồi' }));
    const recall = await screen.findByRole('dialog', { name: 'Thu hồi tin' });
    fireEvent.click(within(recall).getByRole('button', { name: 'Thu hồi' }));
    expect(await within(screen.getByRole('article', { name: 'Tin 3' })).findByText('Tin nhắn đã được thu hồi')).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('article', { name: 'Tin 2' })).getByRole('button', { name: 'Xem ai đã xem' }));
    expect(await within(await screen.findByRole('dialog', { name: 'Ai đã xem' })).findByText('Lê Thị Bình')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Ai đã xem' })).getByRole('button', { name: 'Đóng' }));

    fireEvent.click(within(screen.getByRole('article', { name: 'Tin 1' })).getByRole('button', { name: 'Xem ai đã xem' }));
    expect(await within(await screen.findByRole('dialog', { name: 'Ai đã xem' })).findByText('Chưa có ai xem tin này.')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Ai đã xem' })).getByRole('button', { name: 'Đóng' }));

    const before = calls.filter((call) => call.method === 'POST').length;
    fireEvent.click(within(screen.getByRole('article', { name: 'Tin 2' })).getByRole('button', { name: 'Gắn làm căn cứ' }));
    expect(await screen.findByRole('dialog', { name: 'Gắn làm căn cứ' })).toHaveTextContent('Chọn loại đối tượng');
    expect(calls.filter((call) => call.method === 'POST').length).toBe(before);
    expect(calls.some((call) => call.url.includes('/can-cu'))).toBe(false);
  });

  it('hiện chờ gửi khi máy chủ chưa trả lời', async () => {
    const { fetchMock } = open();
    await screen.findByLabelText('Soạn tin');
    const original = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if ((init?.method ?? 'GET') === 'POST' && url.endsWith('/tin')) return new Promise<Response>(() => undefined);
      if (!original) throw new Error('missing');
      return original(input, init);
    });
    fireEvent.change(screen.getByLabelText('Soạn tin'), { target: { value: 'Đang gửi', selectionStart: 8 } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect(await screen.findByText('chờ gửi')).toBeInTheDocument();
  });

  it('cột thông tin: thành viên, tệp, đối tượng, mức thông báo, tắt tiếng, ghim, mời và đưa ra', async () => {
    const { calls } = open('#/tin-nhan/c4');
    fireEvent.click(await screen.findByRole('button', { name: 'Thông tin' }));
    expect(await screen.findByRole('heading', { name: 'Thông tin' })).toBeInTheDocument();
    const members = screen.getByRole('list', { name: 'Thành viên' });
    expect(within(members).getByText('Nguyễn An')).toBeInTheDocument();
    expect(within(members).getByText(/Tự gom/)).toBeInTheDocument();
    expect(await screen.findByText('ban-ve.pdf')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở Nhật ký' })).toHaveAttribute('href', '#/nhat-ky/nk1');
    fireEvent.change(screen.getByLabelText('Mức thông báo'), { target: { value: 'CHI_NHAC_TEN' } });
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/lien-lac/cai-dat-thong-bao')).toMatchObject({ muc: 'CHI_NHAC_TEN', cuocTroChuyenId: 'c4' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tắt tiếng 8 giờ' }));
    await waitFor(() => expect(typeof bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c4/tat-tieng')?.den).toBe('string'));
    fireEvent.click(screen.getByRole('button', { name: 'Ghim' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c4/ghim')).toEqual({ ghim: true }));
    fireEvent.change(screen.getByLabelText('Thêm người'), { target: { value: 'tran' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Mời Trần Văn C' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c4/thanh-vien')).toEqual({ nguoiIds: ['u3'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Đưa Lê Thị Bình ra' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Đưa ra khỏi nhóm' })).getByRole('button', { name: 'Đưa ra' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE' && call.url.endsWith('/thanh-vien/u2'))).toBe(true));
  });

  it('tạo tin nhắn mới và nhóm mới', async () => {
    const { calls } = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Tin nhắn mới' }));
    fireEvent.change(screen.getByLabelText('Tìm người'), { target: { value: 'tran' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Nhắn Trần Văn C' }));
    await waitFor(() => expect(window.location.hash).toBe('#/tin-nhan/c9'));
    expect(bodyOf(calls, 'POST', '/api/lien-lac/mot-mot')).toEqual({ nguoiId: 'u3' });

    fireEvent.click(screen.getByRole('button', { name: 'Nhóm mới' }));
    fireEvent.change(screen.getByLabelText('Tên nhóm'), { target: { value: 'Tổ giả lập' } });
    fireEvent.change(screen.getByLabelText('Tìm thành viên'), { target: { value: 'tran' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Chọn Trần Văn C' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm' }));
    await waitFor(() => expect(window.location.hash).toBe('#/tin-nhan/c8'));
    expect(bodyOf(calls, 'POST', '/api/lien-lac/nhom')).toEqual({ ten: 'Tổ giả lập', thanhVienIds: ['u3'] });
  });

  it('nút gọi nói chưa cấu hình, hoặc không có quyền', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Gọi thoại' }));
    expect(await screen.findByRole('dialog', { name: 'Gọi thoại' })).toHaveTextContent('Chưa cấu hình máy chủ gọi.');
    cleanup();
    open('#/tin-nhan/c1', { 'GET /api/toi': ME_NO_CALL });
    fireEvent.click(await screen.findByRole('button', { name: 'Gọi video' }));
    expect(await screen.findByRole('dialog', { name: 'Gọi video' })).toHaveTextContent('Bạn không có quyền gọi.');
  });

  it('gửi vị trí nhập tay và gửi tệp', async () => {
    const { calls } = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Vị trí' }));
    fireEvent.change(screen.getByLabelText('Vĩ độ'), { target: { value: '21,0285' } });
    fireEvent.change(screen.getByLabelText('Kinh độ'), { target: { value: '105.8542' } });
    fireEvent.change(screen.getByLabelText('Nhãn vị trí'), { target: { value: 'Cổng' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi vị trí' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/lien-lac/cuoc-tro-chuyen/c1/tin')).toMatchObject({ loai: 'VI_TRI', viDo: '21.0285', kinhDo: '105.8542', nhan: 'Cổng' }));
    const file = new File(['xin chao'], 'bien-ban.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Chọn tệp'), { target: { files: [file] } });
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/tep'))).toBe(true));
    const sent = calls.find((call) => call.method === 'POST' && call.url.endsWith('/tep'));
    expect(sent?.body).toBeInstanceOf(FormData);
    expect((sent?.body as FormData).get('tep')).toBeInstanceOf(File);
  });

  it('thông báo xử lý dữ liệu chưa đọc thì bấm Đã đọc', async () => {
    const { calls } = open('#/tin-nhan/c1', { 'GET /api/lien-lac/thong-bao-xu-ly': { noiDung: 'Nội dung xử lý dữ liệu giả lập', daDoc: false } });
    expect(await screen.findByText('Nội dung xử lý dữ liệu giả lập')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đã đọc' }));
    await waitFor(() => expect(screen.queryByText('Nội dung xử lý dữ liệu giả lập')).toBeNull());
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/thong-bao-xu-ly/da-doc'))).toBe(true);
  });
});

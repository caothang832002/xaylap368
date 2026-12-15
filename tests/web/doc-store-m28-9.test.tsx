// M28-9 (docs/61 mục 6 số 1, 6; mục 7 số 1, 6, 8, 9 phần giao diện): màn hình Kho hồ sơ công ty, đơn vị.
// PL-16, PL-73, PL-74 (CHUA-DOI-CHIEU); TC-PL-015 (bản nháp đọc từ bản quét không tự ghi vào tài liệu).
// Dữ liệu trong tệp này đều là giả lập. Giao diện không tự tính quyền xem; nút chỉ ẩn theo /toi, máy chủ vẫn từ chối.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  confidenceTone, defaultScope, EMPTY_FILTER, filterDocuments, orderedStoreFolders, scopeTarget, scopeValue, storePath, textStatusLabel,
  type StoreConfig, type StoreDocument, type StoreFolder, type StoreScopes,
} from '../../app/web/src/docstore/model';
import { MENU, mobileBarItems, visibleMenu } from '../../app/web/src/layout/menu';
import { DocStorePage } from '../../app/web/src/pages/DocStorePage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const me = (quyen: string[]) => ({ vaiTro: [{ vaiTro: 'VAN_THU', duAnId: null, quyen: ['KHO_HO_SO_XEM', ...quyen] }], quyenCapRieng: [] });
const FULL = me(['KHO_HO_SO_SUA', 'KHO_HO_SO_BAN_HANH', 'KHO_HO_SO_QUAN_LY']);
const READER = me([]);

const SCOPES: StoreScopes = {
  congTy: true,
  donVi: [{ id: 'u1', ma: 'PKT', ten: 'Phòng kỹ thuật giả lập' }],
  duAn: [{ id: 'p1', ma: 'DA-GL', ten: 'Cầu giả lập' }],
};

const CONFIG: StoreConfig = {
  loaiHoSo: [
    { ma: 'QUYET_DINH', ten: 'Quyết định', doMatMacDinh: 'BINH_THUONG', canOcr: true, truongBatBuoc: ['soVanBan'], khoaKhiBanHanh: true },
    { ma: 'BIEN_BAN', ten: 'Biên bản', doMatMacDinh: 'BINH_THUONG', canOcr: true, truongBatBuoc: [], khoaKhiBanHanh: false },
  ],
  phapLy: { nhacBiMatNhaNuoc: 'Không tải tài liệu thuộc bí mật nhà nước lên phần mềm. Độ mật ở đây là phân loại nội bộ của công ty.', nhacKySo: 'Ban hành trong phần mềm khác với văn bản đã ký số có giá trị pháp lý — phần mềm chưa kiểm chữ ký số.' },
};

const folder = (extra: Partial<StoreFolder> & Pick<StoreFolder, 'id' | 'ten'>): StoreFolder => ({
  phamVi: 'CONG_TY', donViId: null, maMau: null, chaId: null, thuTu: 0, loai: 'THUONG', tuGom: null, quyenXem: null, loaiMacDinh: null, doMatMacDinh: null, vaiTroTaiLen: [], chiDoc: false, ...extra,
});
const TREE: StoreFolder[] = [
  folder({ id: 'f1', ten: 'Quyết định', thuTu: 0, loaiMacDinh: 'QUYET_DINH' }),
  folder({ id: 'f2', ten: 'Văn bản đến', thuTu: 1, loai: 'TU_GOM', tuGom: 'VAN_BAN_DEN', chiDoc: true }),
  folder({ id: 'f1a', ten: 'Quyết định nhân sự', chaId: 'f1', thuTu: 0 }),
];
const PDF = { id: 't1', tenTep: 'quyet-dinh.pdf', sha256: 'abc', kichThuoc: 2048, loaiTep: 'application/pdf' };
const doc = (extra: Partial<StoreDocument> & Pick<StoreDocument, 'id' | 'ten'>): StoreDocument => ({
  phamVi: 'CONG_TY', donViId: null, thuMucId: 'f1', loai: 'QUYET_DINH', doMat: 'BINH_THUONG', moTa: null, trichYeu: 'Trích yếu giả lập', nguoiKy: null, soVanBan: null, ngayVanBan: null,
  noiBanHanh: null, chieu: null, nhan: [], trangThai: 'HIEN_HANH', banHanhLuc: null, nhomThoiHan: null, hanLuu: null, giuHoSo: false, trangThaiHuy: 'KHONG', trangThaiChu: 'XONG',
  coBanGiay: false, noiGiuBanGiay: null, thayTheBoi: null, duocTai: true,
  phienBan: [{ id: 'v1', so: 1, ghiChu: null, tep: PDF, nguoi: 'Người dùng giả lập', luc: '2026-09-01T02:00:00.000Z' }],
  ...extra,
});
const D1 = doc({ id: 'd1', ten: 'Quyết định giả lập', doMat: 'HAN_CHE', nhan: ['nhân sự'] });
const D2 = doc({ id: 'd2', ten: 'Biên bản giả lập', loai: 'BIEN_BAN', banHanhLuc: '2026-09-02T03:00:00.000Z', trangThaiChu: 'CHUA', soVanBan: 'BB-01', ngayVanBan: '2026-09-02' });

const DRAFT = {
  trangThaiChu: 'XONG',
  nhanDangChu: { sanSang: true },
  banNhap: {
    id: 'bn1',
    deXuat: {
      truong: {
        soVanBan: { giaTri: '12/QĐ-GL', doTinCay: 9500, cauGoc: 'Số: 12/QĐ-GL' },
        trichYeu: { giaTri: 'V/v giả lập', doTinCay: 5000, cauGoc: 'V/v giả lập' },
      },
    },
    nguoiKiem: null,
    kiemLuc: null,
    goiRaNgoai: false,
  },
};

function media(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow && query === '(max-width: 900px)', media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
  }));
}

function server(extra: Record<string, unknown> = {}, who: unknown = FULL) {
  return mockServer({
    '/api/toi': who,
    '/api/kho-ho-so/pham-vi': SCOPES,
    '/api/cau-hinh/kho-ho-so': CONFIG,
    '/api/kho-ho-so/thu-muc': TREE,
    '/api/kho-ho-so/thu-muc/f1': { thuMuc: TREE[0], taiLieu: [D1, D2], tuGom: [] },
    '/api/kho-ho-so/thu-muc/f2': { thuMuc: TREE[1], taiLieu: [], tuGom: [{ nguon: 'Văn thư', ten: 'Công văn đến giả lập', lienKet: 'van-thu/1', tep: [] }] },
    '/api/kho-ho-so/thu-muc/f1/goi': { ok: true },
    '/api/kho-ho-so/tai-lieu/d1': D1,
    '/api/kho-ho-so/tai-lieu/d1/chu': DRAFT,
    '/api/kho-ho-so/tai-lieu/d1/lich-su': [{ hanhDong: 'TAI_LEN', luc: '2026-09-01T02:00:00.000Z', nguoi: 'Người dùng giả lập', truoc: null, sau: null }],
    '/api/kho-ho-so/tai-lieu/d1/phien-ban/v1/tep': { ok: true },
    '/api/kho-ho-so/chi-dinh': [],
    '/api/kho-ho-so/chia-se': [],
    'POST /api/kho-ho-so/tai-lieu': { ...D1, id: 'd-moi', canhBao: null },
    'POST /api/kho-ho-so/thu-muc': { id: 'f-moi' },
    ...extra,
  });
}

const CONG_TY = { pham: 'cong-ty' as const, donViId: null };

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

describe('hàm thuần kho hồ sơ công ty (docs/61 mục 6)', () => {
  it('đường dẫn trang kho và phân tích địa chỉ khớp nhau', () => {
    expect(storePath('cong-ty', null)).toBe('kho-ho-so/cong-ty');
    expect(storePath('don-vi', 'u1', 'f1', 'd1')).toBe('kho-ho-so/don-vi/u1/thu-muc/f1/tai-lieu/d1');
    expect(parseRoute('#/kho-ho-so')).toEqual({ page: 'kho-ho-so', pham: null, donViId: null, folderId: null, documentId: null });
    expect(parseRoute('#/kho-ho-so/cong-ty/thu-muc/f1/tai-lieu/d1')).toEqual({ page: 'kho-ho-so', pham: 'cong-ty', donViId: null, folderId: 'f1', documentId: 'd1' });
    expect(parseRoute('#/kho-ho-so/don-vi/u1/thu-muc/f2')).toEqual({ page: 'kho-ho-so', pham: 'don-vi', donViId: 'u1', folderId: 'f2', documentId: null });
    expect(parseRoute('#/kho-ho-so/den-han')).toMatchObject({ page: 'kho-ho-so', pham: 'den-han' });
    // Nhánh dự án vẫn là màn hình Hồ sơ dự án (M27).
    expect(parseRoute('#/du-an/p1/kho-ho-so')).toMatchObject({ page: 'kho-ho-so-du-an', id: 'p1' });
  });

  it('chọn phạm vi: dự án chuyển sang nhánh dự án, mặc định ưu tiên công ty', () => {
    expect(scopeTarget('cong-ty')).toBe('kho-ho-so/cong-ty');
    expect(scopeTarget('don-vi:u1')).toBe('kho-ho-so/don-vi/u1');
    expect(scopeTarget('du-an:p1')).toBe('du-an/p1/kho-ho-so');
    expect(scopeValue('don-vi', 'u1')).toBe('don-vi:u1');
    expect(defaultScope(SCOPES)).toEqual({ pham: 'cong-ty', donViId: null });
    expect(defaultScope({ ...SCOPES, congTy: false })).toEqual({ pham: 'don-vi', donViId: 'u1' });
    expect(defaultScope({ congTy: false, donVi: [], duAn: [] })).toBeNull();
  });

  it('lọc theo loại, độ mật, trạng thái ban hành, nhãn; nhãn nhận dạng chữ; độ tin cậy', () => {
    expect(filterDocuments([D1, D2], { ...EMPTY_FILTER, doMat: 'HAN_CHE' }).map((row) => row.id)).toEqual(['d1']);
    expect(filterDocuments([D1, D2], { ...EMPTY_FILTER, trangThai: 'DA_BAN_HANH' }).map((row) => row.id)).toEqual(['d2']);
    expect(filterDocuments([D1, D2], { ...EMPTY_FILTER, trangThai: 'CHUA_BAN_HANH' }).map((row) => row.id)).toEqual(['d1']);
    expect(filterDocuments([D1, D2], { ...EMPTY_FILTER, loai: 'BIEN_BAN' }).map((row) => row.id)).toEqual(['d2']);
    expect(filterDocuments([D1, D2], { ...EMPTY_FILTER, nhan: 'NHÂN' }).map((row) => row.id)).toEqual(['d1']);
    expect(textStatusLabel('CHUA')).toBe('Chưa nhận dạng chữ');
    expect(textStatusLabel('DANG_XU_LY')).toBe('Đang nhận dạng');
    expect(textStatusLabel('XONG')).toBe('Đã nhận dạng');
    expect(textStatusLabel('KHONG_AP_DUNG')).toBeNull();
    expect([confidenceTone(9000), confidenceTone(7000), confidenceTone(3000)]).toEqual(['dat', 'cho', 'loi']);
  });

  it('cây thư mục xếp theo cha rồi thứ tự', () => {
    expect(orderedStoreFolders(TREE).map((item) => `${item.cap}:${item.ten}`)).toEqual(['0:Quyết định', '1:Quyết định nhân sự', '0:Văn bản đến']);
  });

  it('menu Văn phòng có mục Kho hồ sơ cho người có KHO_HO_SO_XEM, không chiếm thanh dưới điện thoại', () => {
    const item = MENU.flatMap((group) => group.items).find((entry) => entry.id === 'kho-ho-so-cong-ty');
    expect(item?.path(null)).toBe('kho-ho-so');
    expect(item?.mobile).toBeFalsy();
    expect(mobileBarItems(MENU.flatMap((group) => group.items)).some((entry) => entry.id === 'kho-ho-so-cong-ty')).toBe(false);
    const names = (who: unknown) => visibleMenu(who as Parameters<typeof visibleMenu>[0]).flatMap((group) => group.items.map((entry) => entry.id));
    expect(names(FULL)).toContain('kho-ho-so-cong-ty');
    expect(names({ vaiTro: [{ vaiTro: 'THU_KHO', duAnId: null, quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] })).not.toContain('kho-ho-so-cong-ty');
    expect(names({ vaiTro: [], quyenCapRieng: [], taiKhoanNgoai: true })).not.toContain('kho-ho-so-cong-ty');
  });
});

describe('màn hình Kho hồ sơ (docs/61 mục 6 số 1)', () => {
  it('chọn phạm vi có Công ty, Đơn vị, Dự án; chọn Dự án chuyển sang nhánh dự án', async () => {
    server();
    render(<DocStorePage {...CONG_TY} folderId={null} documentId={null} />);
    const select = await screen.findByLabelText('Phạm vi');
    expect(within(select).getByRole('option', { name: 'Công ty' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: /Đơn vị: Phòng kỹ thuật giả lập/ })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: /Dự án: DA-GL/ })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'du-an:p1' } });
    expect(window.location.hash).toBe('#/du-an/p1/kho-ho-so');
  });

  it('cây thư mục bên trái, bảng tài liệu có độ mật và trạng thái ban hành, lọc theo độ mật', async () => {
    server();
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId={null} />);
    expect(await screen.findByRole('link', { name: 'Quyết định giả lập' })).toBeInTheDocument();
    const tree = screen.getByRole('navigation', { name: 'Cây thư mục' });
    expect(within(tree).getByRole('link', { name: /Quyết định nhân sự/ })).toBeInTheDocument();
    expect(within(tree).getByRole('link', { name: /Văn bản đến/ })).toBeInTheDocument();
    const table = within(screen.getByRole('table'));
    expect(table.getByText('Hạn chế')).toBeInTheDocument();
    expect(table.getByText('Chưa ban hành')).toBeInTheDocument();
    expect(table.getByText('Đã ban hành')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Độ mật'), { target: { value: 'HAN_CHE' } });
    expect(screen.getByRole('link', { name: 'Quyết định giả lập' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Biên bản giả lập' })).not.toBeInTheDocument();
  });

  it('điện thoại: không vẽ cây, có danh sách thư mục phía trên', async () => {
    media(true);
    server();
    render(<DocStorePage {...CONG_TY} folderId={null} documentId={null} />);
    expect(await screen.findByRole('link', { name: /Quyết định/ })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Cây thư mục' })).not.toBeInTheDocument();
    expect(screen.getByText(/Chọn thư mục ở danh sách phía trên/)).toBeInTheDocument();
  });

  it('thư mục tự gom chỉ để xem: không có nút Tải lên, có nút Tải gói', async () => {
    server();
    render(<DocStorePage {...CONG_TY} folderId="f2" documentId={null} />);
    expect(await screen.findByText(/Thư mục tự gom chỉ để xem/)).toBeInTheDocument();
    expect(screen.getByText('Công văn đến giả lập')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument();
  });

  it('người chỉ xem: ẩn Tải lên, Thư mục mới; người sửa thấy đủ (máy chủ vẫn quyết định quyền)', async () => {
    server({}, READER);
    const { unmount } = render(<DocStorePage {...CONG_TY} folderId="f1" documentId={null} />);
    await screen.findByRole('link', { name: 'Quyết định giả lập' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải lên' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Thư mục mới' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Đến hạn lưu trữ' })).not.toBeInTheDocument();
    unmount();
    server();
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId={null} />);
    expect(await screen.findByRole('button', { name: 'Tải lên' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thư mục mới' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đến hạn lưu trữ' })).toBeInTheDocument();
  });

  it('thư mục mới gửi đúng phạm vi và thư mục cha (PL-74: nhắc bí mật nhà nước ở hộp tải lên)', async () => {
    const { calls } = server();
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thư mục mới' }));
    fireEvent.change(screen.getByLabelText(/Tên thư mục/), { target: { value: 'Quyết định mới giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo thư mục' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/thu-muc')).toBe(true));
    const sent = jsonOf(calls.find((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/thu-muc')!.body);
    expect(sent).toMatchObject({ phamVi: 'CONG_TY', ten: 'Quyết định mới giả lập', chaId: 'f1' });
  });

  it('tải nhiều tệp: tệp trùng báo chỗ đã có, phải ghi lý do mới lưu thành tài liệu mới; có nhắc bí mật nhà nước (PL-74)', async () => {
    let attempts = 0;
    const { calls } = server({
      'POST /api/kho-ho-so/tai-lieu': (init: RequestInit | undefined) => {
        const form = init?.body as FormData;
        const name = (form.get('tep') as File).name;
        if (name === 'trung.pdf' && form.get('xuLyTrung') !== 'TAI_LIEU_MOI') {
          return { status: 409, body: { message: 'Tệp này đã có ở: Quyết định / Quyết định giả lập', trung: [{ taiLieuId: 'd1', thuMuc: 'Quyết định', ten: 'Quyết định giả lập' }] } };
        }
        attempts += 1;
        return { body: { ...D1, id: `d-moi-${attempts}`, canhBao: name === 'moi.pdf' ? { trungThongTin: [{}], thongBao: 'Có tài liệu cùng loại, số, ngày, nơi ban hành trong phạm vi này.' } : null } };
      },
    });
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải lên' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Không tải tài liệu thuộc bí mật nhà nước/)).toBeInTheDocument();
    const files = [new File(['a'], 'moi.pdf', { type: 'application/pdf' }), new File(['b'], 'trung.pdf', { type: 'application/pdf' })];
    fireEvent.change(within(dialog).getByLabelText('Chọn nhiều tệp'), { target: { files } });
    expect(within(dialog).getAllByLabelText('Tên tài liệu')).toHaveLength(2);
    expect(within(dialog).getAllByLabelText('Loại hồ sơ')[0]).toHaveValue('QUYET_DINH');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tải lên' }));
    expect(await within(dialog).findByText(/Tệp này đã có ở/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Có tài liệu cùng loại, số, ngày, nơi ban hành/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Mở tài liệu đã có' })).toHaveAttribute('href', '#/kho-ho-so/cong-ty/thu-muc/f1/tai-lieu/d1');
    const again = within(dialog).getByRole('button', { name: 'Vẫn lưu thành tài liệu mới' });
    expect(again).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Lý do vẫn lưu/), { target: { value: 'Bản có phụ lục' } });
    expect(again).toBeEnabled();
    fireEvent.click(again);
    await waitFor(() => expect(within(dialog).getAllByText('Đã tải')).toHaveLength(2));
    const posts = calls.filter((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/tai-lieu');
    expect(posts).toHaveLength(3);
    const last = posts[2]!.body as FormData;
    expect(last.get('xuLyTrung')).toBe('TAI_LIEU_MOI');
    expect(last.get('lyDoTrung')).toBe('Bản có phụ lục');
    expect(last.get('thuMucId')).toBe('f1');
  });
});

describe('chi tiết tài liệu (docs/61 mục 6 số 1)', () => {
  it('bản nháp đọc từ bản quét không tự ghi vào tài liệu; chỉ trường chấp nhận mới được áp (TC-PL-015)', async () => {
    const { calls } = server({
      'PUT /api/kho-ho-so/tai-lieu/d1/chu/ban-nhap/bn1/kiem': { deXuatId: 'bn1' },
      'PATCH /api/kho-ho-so/tai-lieu/d1': D1,
    });
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    expect(await screen.findByText('Thông tin đọc được từ bản quét')).toBeInTheDocument();
    expect(await screen.findByText('Tin cậy 95%')).toBeInTheDocument();
    expect(screen.getByText('Tin cậy 50%')).toBeInTheDocument();
    expect(screen.getByText('Đã nhận dạng')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'PATCH' || call.method === 'PUT')).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Số$/), { target: { value: '12A/QĐ-GL' } });
    const accept = screen.getAllByRole('checkbox', { name: /Chấp nhận/ });
    fireEvent.click(accept[0]!);
    fireEvent.click(screen.getByRole('button', { name: /Lưu kết quả kiểm và áp trường đã chấp nhận/ }));
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
    const review = jsonOf(calls.find((call) => call.method === 'PUT')!.body) as { truong: Record<string, { giaTri: string; chapNhan: boolean }> };
    expect(review.truong.soVanBan).toEqual({ giaTri: '12A/QĐ-GL', chapNhan: true });
    expect(review.truong.trichYeu).toEqual({ giaTri: 'V/v giả lập', chapNhan: false });
    expect(jsonOf(calls.find((call) => call.method === 'PATCH')!.body)).toEqual({ soVanBan: '12A/QĐ-GL' });
  });

  it('GD-22e: sửa ô bản nháp ngay lúc ô vừa hiện thì chữ vừa gõ không bị giá trị đọc được đè mất', async () => {
    server();
    let first: string | null = null;
    const observer = new MutationObserver(() => {
      const input = screen.queryByLabelText(/^Số$/) as HTMLInputElement | null;
      if (!input || first !== null) return;
      first = input.value;
      fireEvent.change(input, { target: { value: '12A/QĐ-GL' } });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    expect(await screen.findByText('Tin cậy 95%')).toBeInTheDocument();
    observer.disconnect();
    await new Promise((done) => setTimeout(done, 50));
    expect(first).toBe('12/QĐ-GL');
    expect(screen.getByLabelText(/^Số$/)).toHaveValue('12A/QĐ-GL');
    expect(screen.getByLabelText(/Trích yếu|Về việc/)).toHaveValue('V/v giả lập');
  });

  it('xem trực tuyến có thanh trang; thông tin, phiên bản, lịch sử; nhắc chưa kiểm chữ ký số (PL-16)', async () => {
    const { calls } = server();
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    expect(await screen.findByText('Xem trực tuyến — phiên bản 1')).toBeInTheDocument();
    expect(await screen.findByTitle('Xem trước quyet-dinh.pdf')).toHaveAttribute('src', 'blob:gia-lap#page=1');
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    expect(screen.getByTitle('Xem trước quyet-dinh.pdf')).toHaveAttribute('src', 'blob:gia-lap#page=2');
    expect(calls.some((call) => call.url.includes('/phien-ban/v1/tep?xem=1'))).toBe(true);
    expect(screen.getByText(/phần mềm chưa kiểm chữ ký số/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ban hành' })).toBeInTheDocument();
    expect(screen.getByText('Chưa xác định')).toBeInTheDocument(); // thời hạn lưu chưa có nhóm: không bịa số năm (PL-73)
    expect(screen.getAllByText('Các phiên bản').length).toBeGreaterThan(0);
    expect(screen.getByText('Lịch sử')).toBeInTheDocument();
  });

  it('tài liệu đã ban hành: không còn nút Ban hành, Phiên bản mới; sửa phải có lý do (PL-16)', async () => {
    const issued = doc({ id: 'd1', ten: 'Quyết định giả lập', banHanhLuc: '2026-09-02T03:00:00.000Z', nhomThoiHan: 'VINH_VIEN', hanLuu: null });
    const { calls } = server({ '/api/kho-ho-so/tai-lieu/d1': issued, 'POST /api/kho-ho-so/tai-lieu/d1/sua-sau-ban-hanh': issued });
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa sau ban hành' }));
    expect(screen.queryByRole('button', { name: 'Ban hành' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Phiên bản mới' })).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    expect(await within(dialog).findByText('Phải ghi lý do sửa sau ban hành.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/sua-sau-ban-hanh'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Lý do sửa/), { target: { value: 'Sửa lỗi chính tả' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/sua-sau-ban-hanh'))).toBe(true));
    expect(jsonOf(calls.find((call) => call.url.endsWith('/sua-sau-ban-hanh'))!.body)).toMatchObject({ lyDo: 'Sửa lỗi chính tả' });
  });

  it('người chỉ xem không thấy Ban hành, Sửa, Giữ hồ sơ', async () => {
    server({}, READER);
    render(<DocStorePage {...CONG_TY} folderId="f1" documentId="d1" />);
    await screen.findByText('Xem trực tuyến — phiên bản 1');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ban hành' })).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Sửa thông tin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Giữ hồ sơ' })).not.toBeInTheDocument();
  });
});

describe('Đến hạn lưu trữ (docs/61 mục 6 số 6; PL-73)', () => {
  const DUE = doc({ id: 'dh1', ten: 'Hồ sơ đến hạn giả lập', nhomThoiHan: 'NHOM_TEST', hanLuu: '2026-08-01', trangThaiHuy: 'DEN_HAN' });
  const REQUEST = { id: 'r1', so: 'DN-01', trangThai: 'DA_DUYET', lyDo: 'Hết hạn', coBienBan: false, taiLieu: [{ id: 'dh1', ten: 'Hồ sơ đến hạn giả lập' }] };

  it('chọn nhiều → Đề nghị hủy cần lý do; không có thao tác xóa trực tiếp', async () => {
    const { calls } = server({ '/api/kho-ho-so/den-han': [DUE], '/api/kho-ho-so/de-nghi-huy': [], 'POST /api/kho-ho-so/de-nghi-huy': REQUEST });
    render(<DocStorePage pham="den-han" donViId={null} folderId={null} documentId={null} />);
    expect(await screen.findByText('Hồ sơ đến hạn giả lập')).toBeInTheDocument();
    expect(screen.getByText(/Phần mềm không tự xóa gì/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đề nghị hủy' }));
    expect(await screen.findByText('Chọn ít nhất một tài liệu.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn Hồ sơ đến hạn giả lập' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đề nghị hủy' }));
    expect(await screen.findByText('Phải ghi lý do đề nghị hủy.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do đề nghị hủy'), { target: { value: 'Hết thời hạn lưu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đề nghị hủy' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/de-nghi-huy')).toBe(true));
    expect(jsonOf(calls.find((call) => call.method === 'POST' && call.url === '/api/kho-ho-so/de-nghi-huy')!.body)).toEqual({ taiLieuIds: ['dh1'], lyDo: 'Hết thời hạn lưu' });
  });

  it('hủy tệp chỉ có ở đề nghị đã duyệt và bắt buộc kèm biên bản', async () => {
    const { calls } = server({ '/api/kho-ho-so/den-han': [], '/api/kho-ho-so/de-nghi-huy': [REQUEST, { ...REQUEST, id: 'r2', so: 'DN-02', trangThai: 'CHO_DUYET' }] });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<DocStorePage pham="den-han" donViId={null} folderId={null} documentId={null} />);
    expect(await screen.findByText('DN-01')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Hủy tệp' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Hủy tệp' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy tệp' }));
    expect(await within(dialog).findByText('Phải kèm tệp biên bản hủy.')).toBeInTheDocument();
    expect(calls.some((call) => call.url.endsWith('/huy-tep'))).toBe(false);
  });
});

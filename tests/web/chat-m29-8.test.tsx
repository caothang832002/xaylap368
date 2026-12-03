// M29-8 (docs/62 mục 6 số 3, mục 7 số 10): hộp thoại gắn căn cứ và form lập mới điền sẵn.
// Dữ liệu đều là giả lập. Không gửi yêu cầu khi mới mở hộp thoại.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { clearEvidencePrefill, EVIDENCE_PREFILL_KEY, saveEvidencePrefill } from '../../app/web/src/chat/evidence-prefill';
import type { ChatDetail, ChatListItem, ChatMessage } from '../../app/web/src/chat/model';
import { ChatPage } from '../../app/web/src/pages/ChatPage';
import { WorkAssignPage } from '../../app/web/src/pages/WorkAssignPage';
import { mockServer, type Handler } from './helpers';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const ISSUE = '22222222-2222-4222-8222-222222222222';
const PERMISSIONS = ['LIEN_LAC_DUNG', 'GIAO_VIEC'];
const ME = { id: 'u1', tenDangNhap: 'an.gl', hoTen: 'Nguyễn An', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: PROJECT, quyen: PERMISSIONS }] };

function tin(partial: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'seq' | 'loai' | 'taoLuc'>): ChatMessage {
  return {
    nguoiGui: null, noiDung: null, daThuHoi: false, nhan: null, traLoi: null, nhac: [], nhacTatCa: false,
    viTri: null, tep: [], soanLuc: null, guiKhiMatMang: false, thuHoiLuc: null, ...partial,
  };
}

const MESSAGES: ChatMessage[] = [
  tin({ id: 'm2', seq: 2, loai: 'VAN_BAN', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, noiDung: 'Tin liền một', taoLuc: '2026-12-04T03:00:00.000Z' }),
  tin({ id: 'm3', seq: 3, loai: 'VAN_BAN', nguoiGui: { id: 'u2', hoTen: 'Lê Thị Bình' }, noiDung: 'Tin liền hai', taoLuc: '2026-12-04T03:01:00.000Z' }),
];

const DETAIL: ChatDetail = {
  id: 'c1', loai: 'NHOM', ten: 'Nhóm căn cứ giả lập', nhan: null, duAnId: PROJECT, donViId: null, doiTuong: null,
  daLuuTru: false, soThuTuCuoi: 3, tinCuoiLuc: '2026-12-04T03:01:00.000Z',
  thanhVien: [
    { id: 'u1', hoTen: 'Nguyễn An', vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
    { id: 'u2', hoTen: 'Lê Thị Bình', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
  ],
  cuaToi: { vaiTro: 'QUAN_TRI_NHOM', nguon: 'TU_THEM', daGhim: false, tatTiengDen: null, docDen: 0, daRoi: false },
};

const LIST: ChatListItem[] = [
  { id: 'c1', loai: 'NHOM', ten: 'Nhóm căn cứ giả lập', nhan: null, duAnId: PROJECT, donViId: null, doiTuong: null, daLuuTru: false, tinCuoiLuc: '2026-12-04T03:01:00.000Z', soChuaDoc: 0, daGhim: false, tatTiengDen: null, daRoi: false, xemTruoc: { noiDung: 'Tin liền hai', daThuHoi: false, nhan: null, loai: 'VAN_BAN' } },
];

function routes(extra: Record<string, Handler | unknown> = {}): Record<string, Handler | unknown> {
  return {
    'GET /api/toi': ME,
    'GET /api/lien-lac/cuoc-tro-chuyen': { cuoc: LIST },
    'GET /api/lien-lac/cau-hinh': { batGoi: false, nhaCungCapGoi: 'TAT', nguongNhacTatCa: 20, kichThuocTepToiDaMb: 25 },
    'GET /api/lien-lac/thong-bao-xu-ly': { noiDung: 'Nội dung xử lý dữ liệu giả lập', daDoc: true, docLuc: null },
    'GET /api/lien-lac/cai-dat-thong-bao': { muc: 'TAT_CA', tu: null, den: null, cuocTroChuyenId: 'c1', apDung: 'MAC_DINH' },
    'GET /api/lien-lac/cuoc-tro-chuyen/c1': DETAIL,
    'GET /api/lien-lac/cuoc-tro-chuyen/c1/tin': { tin: MESSAGES, conTrang: false, truocSeq: null },
    'GET /api/lien-lac/cuoc-tro-chuyen/c1/cap-nhat': { tin: [] },
    'GET /api/lien-lac/cap-nhat': { conTro: '0', conTrang: false },
    'POST /api/lien-lac/cuoc-tro-chuyen/c1/da-doc': { docDen: 3 },
    ...extra,
  };
}

function openChat(extra: Record<string, Handler | unknown> = {}) {
  window.location.hash = '#/tin-nhan/c1';
  return mockServer(routes(extra));
}

beforeEach(() => {
  setToken('tok');
  clearEvidencePrefill();
});

afterEach(() => {
  clearEvidencePrefill();
  setToken(null);
  window.location.hash = '';
});

describe('M29-8: hộp thoại gắn căn cứ', () => {
  it('không gọi máy chủ khi mới mở, rồi gắn các tin liên tiếp vào đối tượng đã chọn', async () => {
    const server = openChat({
      'GET /api/lien-lac/cuoc-tro-chuyen/c1/can-cu/doi-tuong': { doiTuong: [{ id: ISSUE, so: 'TT-GL', ten: 'Rỗ bê tông giả lập' }] },
      'GET /api/lien-lac/cuoc-tro-chuyen/c1/can-cu/xem-truoc': (_init: RequestInit | undefined, url: string) => ({
        body: {
          ghiGio: 'Giờ do máy chủ phần mềm ghi',
          giaTriChungCu: 'CHUA-DOI-CHIEU',
          tin: decodeURIComponent(url).includes('m3')
            ? [{ id: 'm2', gioMayChu: '2026-12-04T03:00:00.000Z', nguoiGui: 'Lê Thị Bình', maBam: 'aaa' }, { id: 'm3', gioMayChu: '2026-12-04T03:01:00.000Z', nguoiGui: 'Lê Thị Bình', maBam: 'bbb' }]
            : [{ id: 'm2', gioMayChu: '2026-12-04T03:00:00.000Z', nguoiGui: 'Lê Thị Bình', maBam: 'aaa' }],
        },
      }),
      'POST /api/lien-lac/cuoc-tro-chuyen/c1/can-cu': {
        canCu: [{ id: 'link-1', tinId: 'm2', loai: 'TON_TAI', doiTuongId: ISSUE, maBam: 'aaa' }],
        tin: tin({ id: 'm9', seq: 9, loai: 'HE_THONG', nguoiGui: { id: 'u1', hoTen: 'Nguyễn An' }, noiDung: 'Đã gắn 2 tin làm căn cứ cho tồn tại TT-GL Rỗ bê tông giả lập.', taoLuc: '2026-12-04T03:02:00.000Z' }),
      },
    });
    render(<ChatPage />);
    fireEvent.click(within(await screen.findByRole('article', { name: 'Tin 2' })).getByRole('button', { name: 'Gắn làm căn cứ' }));
    const dialog = await screen.findByRole('dialog', { name: 'Gắn làm căn cứ' });
    expect(dialog).toHaveTextContent('Chọn loại đối tượng');
    expect(server.calls.some((call) => call.url.includes('/can-cu'))).toBe(false);

    fireEvent.change(within(dialog).getByLabelText('Loại đối tượng'), { target: { value: 'TON_TAI' } });
    expect(await within(dialog).findByRole('button', { name: 'TT-GL — Rỗ bê tông giả lập' })).toBeInTheDocument();
    expect(await within(dialog).findByText(/Mã băm: aaa/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm tin sau' }));
    await waitFor(() => {
      const preview = server.calls.filter((call) => call.url.includes('/can-cu/xem-truoc')).at(-1);
      expect(decodeURIComponent(preview?.url ?? '')).toContain('tinIds=m2,m3');
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'TT-GL — Rỗ bê tông giả lập' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gắn' }));

    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url.endsWith('/can-cu'))).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST' && call.url.endsWith('/can-cu'));
    expect(JSON.parse(String(posted?.body))).toEqual({ tinIds: ['m2', 'm3'], loai: 'TON_TAI', doiTuongId: ISSUE });
    expect(await screen.findByText('Đã gắn 2 tin làm căn cứ cho tồn tại TT-GL Rỗ bê tông giả lập.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Gắn làm căn cứ' })).not.toBeInTheDocument();
  });

  it('lập mới lưu nội dung điền sẵn và mở form, không tạo hồ sơ', async () => {
    const server = openChat({
      'GET /api/lien-lac/cuoc-tro-chuyen/c1/can-cu/doi-tuong': { doiTuong: [] },
      'GET /api/lien-lac/cuoc-tro-chuyen/c1/can-cu/xem-truoc': {
        ghiGio: 'Giờ do máy chủ phần mềm ghi', giaTriChungCu: 'CHUA-DOI-CHIEU',
        tin: [{ id: 'm2', gioMayChu: '2026-12-04T03:00:00.000Z', nguoiGui: 'Lê Thị Bình', maBam: 'aaa' }],
      },
      'GET /api/lien-lac/cuoc-tro-chuyen/c1/can-cu/lap-moi': {
        loai: 'CONG_VIEC', duAnId: PROJECT, tieuDe: 'Tin liền một', noiDung: 'Tin liền một',
        tep: [{ tenTep: 'ro-be-tong.png', maBam: 'abc123' }],
        ghiGio: 'Giờ do máy chủ phần mềm ghi', giaTriChungCu: 'CHUA-DOI-CHIEU',
        duongDan: `cong-viec/giao?duAnId=${PROJECT}`,
      },
    });
    render(<ChatPage />);
    fireEvent.click(within(await screen.findByRole('article', { name: 'Tin 2' })).getByRole('button', { name: 'Gắn làm căn cứ' }));
    const dialog = await screen.findByRole('dialog', { name: 'Gắn làm căn cứ' });
    fireEvent.change(within(dialog).getByLabelText('Loại đối tượng'), { target: { value: 'CONG_VIEC' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Lập mới…' }));
    await waitFor(() => expect(window.location.hash).toBe(`#/cong-viec/giao?duAnId=${PROJECT}`));
    expect(server.calls.filter((call) => call.method === 'POST').every((call) => call.url.endsWith('/da-doc'))).toBe(true);
    const raw = sessionStorage.getItem(EVIDENCE_PREFILL_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(String(raw)).tieuDe).toBe('Tin liền một');
  });
});

describe('M29-8: form giao việc điền sẵn', () => {
  function renderAssign() {
    window.location.hash = '#/cong-viec/giao';
    mockServer({
      'GET /api/toi': ME,
      'GET /api/du-an': [{ id: PROJECT, code: 'DA-GL', name: 'Dự án căn cứ giả lập' }],
      'GET /api/don-vi': [],
      'GET /api/cong-viec/nguoi': [],
    });
    render(<WorkAssignPage />);
  }

  it('không lấy nội dung của loại khác', () => {
    saveEvidencePrefill({
      loai: 'NHAT_KY', duAnId: PROJECT, tieuDe: 'Không được đổ sang việc', noiDung: 'Nội dung nhật ký',
      tep: [], ghiGio: 'Giờ do máy chủ phần mềm ghi', giaTriChungCu: 'CHUA-DOI-CHIEU',
    });
    renderAssign();
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('');
    expect(screen.queryByText(/CHUA-DOI-CHIEU/)).not.toBeInTheDocument();
    expect(sessionStorage.getItem(EVIDENCE_PREFILL_KEY)).toContain('Không được đổ sang việc');
  });

  it('điền tiêu đề, mô tả, tệp và không tự giao việc', async () => {
    saveEvidencePrefill({
      loai: 'CONG_VIEC', duAnId: PROJECT, tieuDe: 'Tin liền một', noiDung: 'Tin liền một\nTệp: ro-be-tong.png (mã băm abc123)',
      tep: [{ tenTep: 'ro-be-tong.png', maBam: 'abc123' }],
      ghiGio: 'Giờ do máy chủ phần mềm ghi', giaTriChungCu: 'CHUA-DOI-CHIEU',
    });
    renderAssign();
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Tin liền một');
    expect(screen.getByLabelText('Mô tả')).toHaveValue('Tin liền một\nTệp: ro-be-tong.png (mã băm abc123)');
    expect(screen.getByText(/CHUA-DOI-CHIEU/)).toHaveTextContent('ro-be-tong.png (abc123)');
    expect(screen.getByText(/Phần mềm không tự tạo hồ sơ/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Dự án')).toHaveValue(PROJECT));
  });
});

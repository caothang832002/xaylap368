// M29-10 (docs/62 mục 6 số 4, 5, 6): màn gọi, thanh đang có cuộc gọi, Trao đổi, Họp nhanh, Quản trị → Liên lạc.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { CallHost } from '../../app/web/src/chat/CallHost';
import { CallStage } from '../../app/web/src/chat/CallStage';
import { CALL_EVENT, callsConfigured, isIncomingRing, needsJoinBar, pickCall, retentionLabel, type CallView } from '../../app/web/src/chat/call-model';
import { ObjectChatActions } from '../../app/web/src/chat/ObjectChatActions';
import { ChatPage } from '../../app/web/src/pages/ChatPage';
import { LienLacAdmin } from '../../app/web/src/pages/LienLacAdmin';
import { parseRoute } from '../../app/web/src/router';
import { mockServer, type Handler } from './helpers';

const WARNING = 'Cuộc gọi đang đi qua máy chủ của nhà cung cấp bên ngoài';
const ME = {
  id: 'u1', tenDangNhap: 'an.gl', hoTen: 'Nguyễn An', taiKhoanNgoai: false,
  vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'LIEN_LAC_GHI_AM'] }],
  quyenCapRieng: [],
};
const DETAIL = {
  id: 'c1', loai: 'MOT_MOT', ten: 'Lê Thị Bình', nhan: null, duAnId: null, donViId: null, doiTuong: null, daLuuTru: false, soThuTuCuoi: 0, tinCuoiLuc: null,
  thanhVien: [
    { id: 'u1', hoTen: 'Nguyễn An', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
    { id: 'u2', hoTen: 'Lê Thị Bình', vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daRoi: false, roiLuc: null },
  ],
  cuaToi: { vaiTro: 'THANH_VIEN', nguon: 'TU_THEM', daGhim: false, tatTiengDen: null, docDen: 0, daRoi: false },
};
const CONFIG = {
  batNhanTin: true, batGoi: false, thoiHanThuHoiGio: 24,
  thoiHanLuu: { motMot: null, nhom: null, duAn: null, donVi: null, doiTuong: null },
  nenAnh: { canhDai: 1600, chatLuong: 80 }, anNoiDungDay: true, nhaCungCapGoi: 'TAT', diaChiMayChu: null, choPhepGhi: false, vanBanDongY: null,
  nhomTuGom: { batNhomDuAn: true, batNhomPhong: false, vaiTroGom: ['KY_THUAT_HIEN_TRUONG'] },
  thongBaoXuLy: 'Nội dung pháp lý của thông báo này CHUA-DOI-CHIEU.',
};

function roomCall(over: Partial<CallView> = {}): CallView {
  return {
    id: 'g1', cuocTroChuyenId: 'c1', trangThai: 'DANG_DIEN_RA', loai: 'VIDEO', nhaCungCap: 'GIA_LAP', cheDoGiaLap: true,
    canhBao: null, chiaSeManHinh: false, nguoiGoiId: 'u1', tenNguoiGoi: 'Nguyễn An', tenCuoc: 'Lê Thị Bình',
    nguoi: [
      { id: 'u1', hoTen: 'Nguyễn An', vaoLuc: '2026-12-04T01:00:00.000Z', roiLuc: null, tuChoiLuc: null },
      { id: 'u2', hoTen: 'Lê Thị Bình', vaoLuc: '2026-12-04T01:00:05.000Z', roiLuc: null, tuChoiLuc: null },
    ],
    ...over,
  };
}

function chatRoutes(extra: Record<string, Handler | unknown> = {}) {
  return {
    'GET /api/toi': ME,
    'GET /api/lien-lac/cuoc-tro-chuyen': { cuoc: [] },
    'GET /api/lien-lac/cau-hinh': { batGoi: true, nhaCungCapGoi: 'GIA_LAP', choPhepGhi: true, nguongNhacTatCa: 20 },
    'GET /api/lien-lac/thong-bao-xu-ly': { noiDung: 'Nội dung', daDoc: true },
    'GET /api/lien-lac/cuoc-tro-chuyen/c1': DETAIL,
    'GET /api/lien-lac/cuoc-tro-chuyen/c1/tin': { tin: [], conTrang: false, truocSeq: null },
    'GET /api/lien-lac/cuoc-goi-cua-toi': [],
    ...extra,
  };
}

beforeEach(() => setToken('tok'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setToken(null);
  window.location.hash = '';
});

describe('M29-10: hàm thuần của màn gọi', () => {
  it('chuông, thanh tham gia, nhãn thời hạn trống và cấu hình tắt', () => {
    const incoming = roomCall({
      trangThai: 'DANG_GOI_CHUONG', nguoiGoiId: 'u2',
      nguoi: [
        { id: 'u2', hoTen: 'Lê Thị Bình', vaoLuc: '2026-12-04T01:00:00.000Z', roiLuc: null, tuChoiLuc: null },
        { id: 'u1', hoTen: 'Nguyễn An', vaoLuc: null, roiLuc: null, tuChoiLuc: null },
      ],
    });
    expect(isIncomingRing(incoming, 'u1')).toBe(true);
    expect(needsJoinBar(incoming, 'u1')).toBe(false);
    expect(needsJoinBar(roomCall(), 'u9')).toBe(true);
    expect(needsJoinBar(roomCall({ nguoi: [{ id: 'u1', hoTen: 'Nguyễn An', vaoLuc: null, tuChoiLuc: '2026-12-04T01:02:00.000Z', roiLuc: null }] }), 'u1')).toBe(false);
    expect(pickCall([incoming], 'u1', null)?.mode).toBe('ring');
    expect(pickCall([roomCall()], 'u1', null)?.mode).toBe('room');
    expect(retentionLabel(null)).toBe('CHUA-DOI-CHIEU');
    expect(retentionLabel(30)).toBe('30 ngày');
    expect(callsConfigured(null)).toBe(false);
    expect(callsConfigured({ batGoi: true, nhaCungCapGoi: 'TAT' })).toBe(false);
    expect(callsConfigured({ batGoi: true, nhaCungCapGoi: 'GIA_LAP' })).toBe(true);
    expect(parseRoute('#/quan-tri/lien-lac')).toEqual({ page: 'quan-tri', tab: 'lien-lac' });
    const admin = { vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['LIEN_LAC_CAU_HINH'] }], quyenCapRieng: [] };
    expect(visibleAdminTabs(admin)).toEqual(['lien-lac']);
  });
});

describe('M29-10: chuông và trong cuộc gọi', () => {
  it('chuông hiện tên, Nghe, Từ chối, giả lập và cảnh báo nhà cung cấp ngoài', () => {
    const onAnswer = vi.fn();
    const onDecline = vi.fn();
    render(
      <CallStage
        mode="ring"
        call={roomCall({ trangThai: 'DANG_GOI_CHUONG', cheDoGiaLap: true, canhBao: WARNING, tenNguoiGoi: 'Lê Thị Bình' })}
        meId="u1"
        narrow={false}
        coQuyenGhi={false}
        onAnswer={onAnswer}
        onDecline={onDecline}
        onLeave={vi.fn()}
        onToggleShare={vi.fn()}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Cuộc gọi đến' })).toHaveTextContent('Lê Thị Bình');
    expect(screen.getByText('Chế độ giả lập')).toBeTruthy();
    expect(screen.getByText(WARNING)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nghe' }));
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    expect(onAnswer).toHaveBeenCalledOnce();
    expect(onDecline).toHaveBeenCalledOnce();
  });

  it('trên máy tính: lưới, tắt tiếng, camera, chia sẻ màn hình, rời, ghi khi có quyền', () => {
    const onLeave = vi.fn();
    const onShare = vi.fn();
    const { rerender } = render(
      <CallStage mode="room" call={roomCall()} meId="u1" narrow={false} coQuyenGhi onAnswer={vi.fn()} onDecline={vi.fn()} onLeave={onLeave} onToggleShare={onShare} />,
    );
    expect(screen.getByRole('listitem', { name: 'Nguyễn An, đang nói' }).querySelector('.ui-goi-vong')).not.toBeNull();
    expect(screen.getAllByText('Hình giả lập').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Đổi camera' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tắt tiếng' }));
    expect(screen.getByRole('button', { name: 'Bật tiếng' })).toBeTruthy();
    expect(screen.getByRole('listitem', { name: 'Nguyễn An' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tắt camera' }));
    expect(screen.getByText('Camera tắt')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Chia sẻ màn hình' }));
    expect(onShare).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ghi âm, ghi hình chưa mở ở máy chủ.');
    fireEvent.click(screen.getByRole('button', { name: 'Rời' }));
    expect(onLeave).toHaveBeenCalledOnce();
    rerender(
      <CallStage mode="room" call={roomCall({ dangGhi: true, chiaSeManHinh: true })} meId="u1" narrow={false} coQuyenGhi={false} onAnswer={vi.fn()} onDecline={vi.fn()} onLeave={vi.fn()} onToggleShare={vi.fn()} />,
    );
    expect(screen.getByText('Cuộc gọi đang được ghi')).toBeTruthy();
    expect(screen.getByText('Đang chia sẻ màn hình')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ghi' })).toBeNull();
  });

  it('trên điện thoại: đổi camera, không có nút chia sẻ màn hình', () => {
    render(<CallStage mode="room" call={roomCall()} meId="u1" narrow coQuyenGhi={false} onAnswer={vi.fn()} onDecline={vi.fn()} onLeave={vi.fn()} onToggleShare={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Chia sẻ màn hình' })).toBeNull();
    expect(screen.getByText('Camera trước')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đổi camera' }));
    expect(screen.getByText('Camera sau')).toBeTruthy();
  });

  it('lớp gọi của ứng dụng nghe và từ chối qua máy chủ; người gọi rời thì kết thúc', async () => {
    const ringing = roomCall({
      trangThai: 'DANG_GOI_CHUONG', loai: 'THOAI', nguoiGoiId: 'u2', tenNguoiGoi: 'Lê Thị Bình', cheDoGiaLap: true,
      nguoi: [
        { id: 'u2', hoTen: 'Lê Thị Bình', vaoLuc: '2026-12-04T01:00:00.000Z', roiLuc: null, tuChoiLuc: null },
        { id: 'u1', hoTen: 'Nguyễn An', vaoLuc: null, roiLuc: null, tuChoiLuc: null },
      ],
    });
    const declined = mockServer({
      'GET /api/toi': ME,
      'GET /api/lien-lac/cau-hinh': { choPhepGhi: true, batGoi: true, nhaCungCapGoi: 'GIA_LAP' },
      'GET /api/lien-lac/cuoc-goi-cua-toi': [ringing],
      'POST /api/lien-lac/cuoc-goi/g1/tu-choi': { ...ringing, trangThai: 'TU_CHOI' },
    });
    render(<CallHost />);
    fireEvent.click(await screen.findByRole('button', { name: 'Từ chối' }));
    await waitFor(() => expect(declined.calls.some((call) => call.method === 'POST' && call.url === '/api/lien-lac/cuoc-goi/g1/tu-choi')).toBe(true));
    cleanup();

    const caller = roomCall({ loai: 'THOAI', trangThai: 'DANG_GOI_CHUONG' });
    const ending = mockServer({
      'GET /api/toi': ME,
      'GET /api/lien-lac/cau-hinh': { choPhepGhi: false },
      'GET /api/lien-lac/cuoc-goi-cua-toi': [caller],
      'POST /api/lien-lac/cuoc-goi/g1/ket-thuc': { ...caller, trangThai: 'DA_KET_THUC' },
    });
    render(<CallHost />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rời' }));
    await waitFor(() => expect(ending.calls.some((call) => call.method === 'POST' && call.url === '/api/lien-lac/cuoc-goi/g1/ket-thuc')).toBe(true));
    expect(ending.calls.some((call) => call.url.endsWith('/roi'))).toBe(false);
  });
});

describe('M29-10: thanh cuộc gọi, Trao đổi và Họp nhanh', () => {
  it('thanh Đang có cuộc gọi trên cuộc trò chuyện và gọi khi đã cấu hình', async () => {
    window.location.hash = '#/tin-nhan/c1';
    const ongoing = roomCall({ loai: 'THOAI', nguoiGoiId: 'u2', nguoi: [{ id: 'u2', hoTen: 'Lê Thị Bình', vaoLuc: '2026-12-04T01:00:00.000Z', roiLuc: null, tuChoiLuc: null }] });
    const heard: CallView[] = [];
    const onCall = (event: Event) => heard.push((event as CustomEvent<CallView>).detail);
    window.addEventListener(CALL_EVENT, onCall);
    const server = mockServer(chatRoutes({
      'GET /api/lien-lac/cuoc-goi-cua-toi': [ongoing],
      'POST /api/lien-lac/cuoc-goi/g1/vao': { ...ongoing, trangThai: 'DANG_DIEN_RA' },
      'POST /api/lien-lac/cuoc-tro-chuyen/c1/goi': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as { loai: string };
        return { body: roomCall({ id: 'g2', loai: body.loai, trangThai: 'DANG_GOI_CHUONG' }) };
      },
    }));
    render(<ChatPage />);
    expect(await screen.findByText('Đang có cuộc gọi — Tham gia')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tham gia' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/lien-lac/cuoc-goi/g1/vao')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Gọi thoại' }));
    await waitFor(() => expect(heard.some((row) => row.id === 'g2' && row.loai === 'THOAI')).toBe(true));
    expect(screen.queryByText('Màn hình gọi là bước sau. Chưa kết nối máy chủ gọi.')).toBeNull();
    window.removeEventListener(CALL_EVENT, onCall);
  });

  it('Trao đổi mở cuộc trò chuyện; Họp nhanh gửi người được chọn; không có quyền thì ẩn', async () => {
    const server = mockServer({
      'GET /api/toi': ME,
      'GET /api/lien-lac/danh-ba': { nguoi: [{ id: 'u2', hoTen: 'Lê Thị Bình' }] },
      'POST /api/lien-lac/doi-tuong': { id: 'c9', loai: 'DOI_TUONG', ten: 'Tồn tại', thanhVien: [], cuaToi: {} },
      'POST /api/lien-lac/hop-nhanh': (init: RequestInit | undefined) => ({ body: roomCall({ id: 'g3', cuocTroChuyenId: 'c9', ...(JSON.parse(String(init?.body)) as object) }) }),
    });
    render(<ObjectChatActions loai="TON_TAI" ma="11111111-1111-4111-8111-111111111111" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Trao đổi' }));
    await waitFor(() => expect(window.location.hash).toBe('#/tin-nhan/c9'));
    const opened = server.calls.find((call) => call.method === 'POST' && call.url === '/api/lien-lac/doi-tuong');
    expect(JSON.parse(String(opened?.body))).toMatchObject({ loai: 'TON_TAI', ma: '11111111-1111-4111-8111-111111111111' });

    fireEvent.click(screen.getByRole('button', { name: 'Họp nhanh' }));
    expect(await screen.findByRole('dialog', { name: 'Họp nhanh' })).toHaveTextContent('người liên quan');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Lê Thị Bình' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu họp' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === '/api/lien-lac/hop-nhanh')).toBe(true));
    const quick = server.calls.find((call) => call.method === 'POST' && call.url === '/api/lien-lac/hop-nhanh');
    expect(JSON.parse(String(quick?.body))).toMatchObject({ loai: 'TON_TAI', loaiGoi: 'THOAI', thanhVienIds: ['u2'] });
    cleanup();

    const hidden = mockServer({ 'GET /api/toi': { ...ME, vaiTro: [{ vaiTro: 'THU_KHO', duAnId: 'p1', quyen: ['KHO_XEM'] }] } });
    render(<ObjectChatActions loai="TON_TAI" ma="11111111-1111-4111-8111-111111111111" />);
    await waitFor(() => expect(hidden.calls.some((call) => call.url === '/api/toi')).toBe(true));
    expect(screen.queryByRole('button', { name: 'Trao đổi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Họp nhanh' })).toBeNull();
  });
});

describe('M29-10: Quản trị → Liên lạc', () => {
  it('thời hạn trống ghi CHUA-DOI-CHIEU, kiểm tra kết nối, văn bản đồng ý và lưu cấu hình', async () => {
    const server = mockServer({
      'GET /api/lien-lac/cau-hinh': CONFIG,
      'GET /api/lien-lac/so-lieu': { soCuocTroChuyen: 4, soTin: 9, dungLuongTep: 2048, soCuocGoi: 2 },
      'POST /api/lien-lac/cau-hinh/kiem-tra-ket-noi': { ketNoi: false, thongDiep: 'Chế độ giả lập — không nối ra ngoài.' },
      'PUT /api/lien-lac/cau-hinh': (init: RequestInit | undefined) => ({ body: { ...CONFIG, ...JSON.parse(String(init?.body)) } }),
    });
    render(<LienLacAdmin />);
    expect((await screen.findAllByText('CHUA-DOI-CHIEU')).length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText('Chưa cấu hình máy chủ gọi — xem docs/62 mục 8')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('2 KB')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Chủ đầu tư' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Chế độ giả lập — không nối ra ngoài.');

    fireEvent.change(screen.getByLabelText('Nhà cung cấp gọi'), { target: { value: 'LIVEKIT_CLOUD' } });
    expect(screen.getByLabelText('Số văn bản đồng ý')).toBeTruthy();
    expect(screen.getByLabelText('Ngày văn bản đồng ý')).toBeTruthy();
    expect(screen.getByLabelText('Người ký văn bản đồng ý')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('văn bản đồng ý');

    fireEvent.change(screen.getByLabelText('Nhà cung cấp gọi'), { target: { value: 'GIA_LAP' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bật gọi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT' && call.url === '/api/lien-lac/cau-hinh')).toBe(true));
    const saved = JSON.parse(String(server.calls.find((call) => call.method === 'PUT')?.body)) as {
      batGoi: boolean; nhaCungCapGoi: string; thoiHanLuu: { motMot: number | null }; nhomTuGom: { vaiTroGom: string[] };
    };
    expect(saved.batGoi).toBe(true);
    expect(saved.nhaCungCapGoi).toBe('GIA_LAP');
    expect(saved.thoiHanLuu.motMot).toBeNull();
    expect(saved.nhomTuGom.vaiTroGom).toContain('KY_THUAT_HIEN_TRUONG');
    expect(saved).not.toHaveProperty('vanBanDongY');
  });
});

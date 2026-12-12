// CC-QR-1 (docs/76): quét mã QR dán ở cổng mở trang chấm vào / ra; người đã đồng ý thì chụp ảnh khuôn mặt trước khi chấm;
// chỉ huy lập cổng và in tờ mã. Máy chủ là giả lập, mọi tên đều giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { GateCodesCard, gateUrl } from '../../app/web/src/pages/GateCodesCard';
import { QrLabelPage } from '../../app/web/src/pages/QrLabelPage';
import { mockServer } from './helpers';

const WORKER = { id: 'u1', hoTen: 'Đội trưởng giả lập', vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: 'p1', quyen: ['CHAM_CONG_LAP'] }], quyenCapRieng: [] };
const SCAN = { loai: 'CONG_CHAM_CONG', congId: 'g1', tenCong: 'Cổng chính', maCong: 'MaCongGiaLap123456789012', dangDung: true, duAnId: 'p1', maDuAn: 'GL-01', tenDuAn: 'Cầu giả lập', anhKhuonMat: { bat: false, daDongY: false } };
const FACE_OFF = { bat: false, soNgayLuu: null, noiDungThongBao: 'Thông báo giả lập', phienBan: 'pb1', daDongY: false, dongYLuc: null };
const FACE_ON = { bat: true, soNgayLuu: 30, noiDungThongBao: 'Thông báo giả lập: ảnh tự xóa sau 30 ngày.', phienBan: 'pb2', daDongY: false, dongYLuc: null };

beforeEach(() => {
  setToken('tok');
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 21, longitude: 105, accuracy: 12 } } as GeolocationPosition) },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('chấm công qua mã QR cổng (docs/76)', () => {
  it('đường dẫn in trên tờ mã là địa chỉ đầy đủ để camera thường mở được', () => {
    expect(gateUrl('nhan-qr/abc', 'https://368.example.test')).toBe('https://368.example.test/#/nhan-qr/abc');
  });

  it('quét mã cổng: hiện tên cổng, dự án; bấm Chấm vào gửi kèm mã cổng và tọa độ', async () => {
    const server = mockServer({
      '/api/nhan-qr/tok-cong': SCAN,
      '/api/toi': WORKER,
      '/api/cham-cong-anh-khuon-mat': FACE_OFF,
      'POST /api/du-an/p1/cham-cong-vi-tri': { id: 'c1' },
    });
    render(<QrLabelPage token="tok-cong" />);
    expect(await screen.findByText('Chấm công tại Cổng chính')).toBeInTheDocument();
    expect(screen.getByText('GL-01 — Cầu giả lập')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Chấm vào' }));
    expect(await screen.findByText(/Đã chấm vào lúc .* qua mã cổng\./)).toBeInTheDocument();
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/du-an/p1/cham-cong-vi-tri');
    expect(JSON.parse(String(post?.body))).toMatchObject({ loai: 'VAO', viDo: 21, kinhDo: 105, maCong: SCAN.maCong });
    expect(screen.queryByText('Ảnh khuôn mặt khi chấm công')).not.toBeInTheDocument();
  });

  it('cổng đã ngừng dùng thì không có nút chấm', async () => {
    mockServer({ '/api/nhan-qr/tok-cu': { ...SCAN, dangDung: false }, '/api/toi': WORKER, '/api/cham-cong-anh-khuon-mat': FACE_OFF });
    render(<QrLabelPage token="tok-cu" />);
    expect(await screen.findByText(/Cổng này đã ngừng dùng mã/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chấm vào' })).not.toBeInTheDocument();
  });

  it('ảnh khuôn mặt bật: chưa đồng ý thì vẫn chấm thường và có thẻ xin đồng ý; đã đồng ý thì chụp ảnh rồi mới chấm và gửi ảnh', async () => {
    let consented = false;
    const server = mockServer({
      '/api/nhan-qr/tok-cong': { ...SCAN, anhKhuonMat: { bat: true, daDongY: false } },
      '/api/toi': WORKER,
      '/api/cham-cong-anh-khuon-mat': () => ({ body: { ...FACE_ON, daDongY: consented, dongYLuc: consented ? '2026-12-13T01:00:00.000Z' : null } }),
      'POST /api/cham-cong-anh-khuon-mat/dong-y': (init: RequestInit | undefined) => {
        consented = JSON.parse(String(init?.body)).phienBan === 'pb2';
        return { status: 201, body: { daDongY: consented } };
      },
      'POST /api/du-an/p1/cham-cong-vi-tri': { id: 'c9' },
      'POST /api/cham-cong-vi-tri/c9/anh-mat': { id: 'c9', coAnhMat: true },
    });
    render(<QrLabelPage token="tok-cong" />);
    expect(await screen.findByText('Thông báo giả lập: ảnh tự xóa sau 30 ngày.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chấm vào' })).toBeInTheDocument(); // chưa đồng ý: chấm thường, không chụp
    fireEvent.click(screen.getByRole('button', { name: 'Tôi đồng ý chụp ảnh khi chấm công' }));
    const input = await screen.findByLabelText('Chụp ảnh khuôn mặt để chấm vào');
    expect(input).toHaveAttribute('capture', 'user');
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])], 'mat.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [photo] } });
    expect(await screen.findByText(/Đã gửi ảnh khuôn mặt\./, {}, { timeout: 3000 })).toBeInTheDocument();
    const order = server.calls.filter((c) => c.method === 'POST').map((c) => c.url);
    expect(order).toEqual(['/api/cham-cong-anh-khuon-mat/dong-y', '/api/du-an/p1/cham-cong-vi-tri', '/api/cham-cong-vi-tri/c9/anh-mat']);
    expect(server.calls.at(-1)?.body).toBeInstanceOf(FormData);
    expect(screen.getByRole('button', { name: 'Rút đồng ý' })).toBeInTheDocument();
  });

  it('chỉ huy lập cổng và mở tờ mã để in', async () => {
    let gates = [] as unknown[];
    const server = mockServer({
      '/api/du-an/p1/cong-cham-cong': () => ({ body: gates }),
      'POST /api/du-an/p1/cong-cham-cong': (init: RequestInit | undefined) => {
        const { ten } = JSON.parse(String(init?.body));
        gates = [{ id: 'g1', ten, dangDung: true, lapLuc: '2026-12-13T01:00:00.000Z', maQr: 'MaGiaLap', duongDan: 'nhan-qr/MaGiaLap' }];
        return { status: 201, body: gates[0] };
      },
    });
    render(<GateCodesCard projectId="p1" projectName="GL-01 — Cầu giả lập" />);
    expect(await screen.findByText('Chưa có cổng chấm công.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tên cổng mới'), { target: { value: 'Cổng chính' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập cổng' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'In mã' }));
    expect(screen.getByRole('img', { name: 'Mã QR cổng Cổng chính' })).toBeInTheDocument();
    expect(screen.getByText('Quét mã để chấm công')).toBeInTheDocument();
  });
});

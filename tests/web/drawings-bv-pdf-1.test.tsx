// BV-PDF-1 (anh Thắng chọn "phương án 1" ngày 14/12/2026): nhắc hoặc chặn khi phiên bản bản vẽ chưa có PDF lúc phát hành,
// và ô cấu hình ở Quản trị → Bản vẽ. Giao diện không tự tính: cờ do máy chủ giả lập trả. Dữ liệu đều giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { RevisionFiles } from '../../app/web/src/pages/DrawingCatalog';
import { DrawingReleaseViewAdmin } from '../../app/web/src/pages/DrawingReleaseViewAdmin';
import { mockServer } from './helpers';

const flags = (phatHanhThieuBanXem: { chan: boolean; canhBao: string } | null) => ({
  phienBanId: 'r1', kyHieu: 'A', trangThaiSuDung: 'NHAP', nhanTrangThai: 'Nháp', daBiThayThe: false, thayBoi: null, canhBaoThayThe: '',
  tep: [{ id: 'f1', tenTep: 'KC-01-A.dwg', loaiTep: 'application/acad', kichThuoc: 10, maBam: 'x', xemTrucTuyen: false, lapLuc: '2026-12-14T00:00:00.000Z' }],
  canhBao: [], phatHanhThieuBanXem,
});

beforeEach(() => setToken('token-gia-lap-bv-pdf-1'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('BV-PDF-1: báo thiếu PDF ở danh sách tệp phiên bản', () => {
  it('chế độ nhắc: hiện "Nên kèm PDF trước khi phát hành"', async () => {
    mockServer({ '/api/ban-ve/phien-ban/r1/tep': flags({ chan: false, canhBao: 'Phiên bản này chưa có tệp PDF (giả lập).' }) });
    render(<RevisionFiles revisionId="r1" label="A" approved={false} canAck={false} onAck={() => undefined} />);
    expect(await screen.findByText('Nên kèm PDF trước khi phát hành.')).toBeInTheDocument();
    expect(screen.getByText('Phiên bản này chưa có tệp PDF (giả lập).')).toBeInTheDocument();
  });

  it('chế độ bắt buộc: hiện "Chưa phát hành được: thiếu PDF."; bản đã duyệt thì không hiện', async () => {
    mockServer({ '/api/ban-ve/phien-ban/r1/tep': flags({ chan: true, canhBao: 'Phải có PDF (giả lập).' }) });
    const { unmount } = render(<RevisionFiles revisionId="r1" label="A" approved={false} canAck={false} onAck={() => undefined} />);
    expect(await screen.findByText('Chưa phát hành được: thiếu PDF.')).toBeInTheDocument();
    unmount();
    render(<RevisionFiles revisionId="r1" label="A" approved canAck={false} onAck={() => undefined} />);
    await screen.findAllByText(/KC-01-A\.dwg/);
    expect(screen.queryByText('Chưa phát hành được: thiếu PDF.')).not.toBeInTheDocument();
  });

  it('máy chủ không báo (đã có PDF hoặc tắt nhắc) thì không hiện', async () => {
    mockServer({ '/api/ban-ve/phien-ban/r1/tep': flags(null) });
    render(<RevisionFiles revisionId="r1" label="A" approved={false} canAck={false} onAck={() => undefined} />);
    await screen.findAllByText(/KC-01-A\.dwg/);
    expect(screen.queryByText(/kèm PDF trước khi phát hành|thiếu PDF/)).not.toBeInTheDocument();
  });
});

describe('BV-PDF-1: Quản trị → Bản vẽ, cấu hình kèm PDF', () => {
  it('đọc mức hiện tại, đổi sang bắt buộc rồi lưu gửi đúng API', async () => {
    const server = mockServer({
      '/api/cau-hinh/ban-ve-phat-hanh': { kemBanXemKhiPhatHanh: 'NHAC' },
      'PUT /api/cau-hinh/ban-ve-phat-hanh': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
    });
    render(<DrawingReleaseViewAdmin />);
    const select = (await screen.findByLabelText('Khi phiên bản chưa có PDF (hoặc ảnh)')) as HTMLSelectElement;
    expect(select.value).toBe('NHAC');
    fireEvent.change(select, { target: { value: 'BAT_BUOC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình kèm PDF' }));
    expect(await screen.findByText('Đã lưu cấu hình kèm PDF khi phát hành.')).toBeInTheDocument();
    await waitFor(() => expect(server.calls.find((c) => c.method === 'PUT')?.body).toBe(JSON.stringify({ kemBanXemKhiPhatHanh: 'BAT_BUOC' })));
  });
});

// TN-15 (docs/71): đặt ảnh 360 bằng cách chọn bản vẽ và phiên bản, không phải dán mã (chủ dự án góp ý 10/12/2026).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { Photo360Page } from '../../app/web/src/pages/Photo360Page';
import { usableRevisions, type RevisionOption } from '../../app/web/src/photos/RevisionPicker';
import { mockServer } from './helpers';

vi.mock('../../app/web/src/photos/Photo360View', () => ({ Photo360View: () => <div>Bộ xem</div> }));

const me = { id: 'u1', hoTen: 'Kỹ sư giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'BAN_VE_SUA'] }], quyenCapRieng: [] };

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('TN-15: chọn bản vẽ và phiên bản để đặt ảnh 360', () => {
  it('bỏ bản đã hủy, mới nhất lên trước, chọn sẵn bản đang dùng; chưa có bản đang dùng thì chọn bản mới nhất', () => {
    const r = (id: string, thuTu: number, trangThai: RevisionOption['trangThai'], laBanHienHanh = false): RevisionOption => ({ id, thuTu, kyHieu: id, loai: 'THIET_KE', trangThai, laBanHienHanh });
    expect(usableRevisions([r('a', 1, 'DA_DUYET', true), r('b', 2, 'NHAP'), r('c', 3, 'HUY')])).toEqual({ options: [r('b', 2, 'NHAP'), r('a', 1, 'DA_DUYET', true)], preferred: 'a' });
    expect(usableRevisions([r('a', 1, 'NHAP'), r('b', 2, 'NHAP')]).preferred).toBe('b');
    expect(usableRevisions([r('a', 1, 'HUY')])).toEqual({ options: [], preferred: '' });
  });

  it('chọn bản vẽ là gửi ảnh vào đúng phiên bản, không có ô dán mã', async () => {
    const server = mockServer({
      '/api/toi': me,
      '/api/du-an/p1/anh-360': { anh: [], diem: [] },
      '/api/du-an/p1/anh-360/ghim': { tong: 0, dangMo: 0, daSua: 0, daDong: 0, quaHan: 0, ghim: [] },
      '/api/du-an/p1/anh-360/nguoi-giao': [],
      '/api/du-an/p1/hang-muc': [],
      '/api/du-an/p1/ban-ve': [{ id: 'bv1', soHieu: 'GL-CAU-01/MB-01', ten: 'Mặt bằng bố trí chung', banHienHanh: null }],
      '/api/ban-ve/bv1': { phienBan: [{ id: 'rev-a', thuTu: 1, kyHieu: 'A', loai: 'THIET_KE', trangThai: 'NHAP' }] },
      '/api/du-an/p1/diem-chup-360': { diem: [] },
      'POST /api/ban-ve/phien-ban/rev-a/anh-360': { status: 201, body: { id: 'x' } },
    });
    render(<Photo360Page projectId="p1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Đặt ảnh 360' }));
    expect(screen.queryByLabelText('Mã phiên bản bản vẽ')).toBeNull();
    fireEvent.change(await screen.findByLabelText('Bản vẽ'), { target: { value: 'bv1' } });
    await waitFor(() => expect((screen.getByLabelText('Phiên bản') as HTMLSelectElement).value).toBe('rev-a'));
    expect(screen.getByRole('option', { name: 'Phiên bản A (thiết kế, chưa duyệt)' })).toBeInTheDocument();
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'anh.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Ảnh 360'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ảnh' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/ban-ve/phien-ban/rev-a/anh-360')).toBe(true));
  });

  it('dự án chưa có bản vẽ thì nói rõ phải thêm bản vẽ trước', async () => {
    mockServer({ '/api/toi': me, '/api/du-an/p1/anh-360': { anh: [], diem: [] }, '/api/du-an/p1/anh-360/ghim': { tong: 0, dangMo: 0, daSua: 0, daDong: 0, quaHan: 0, ghim: [] }, '/api/du-an/p1/anh-360/nguoi-giao': [], '/api/du-an/p1/hang-muc': [], '/api/du-an/p1/ban-ve': [], '/api/du-an/p1/diem-chup-360': { diem: [] } });
    render(<Photo360Page projectId="p1" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Đặt ảnh 360' }));
    expect(await screen.findByText(/Dự án chưa có bản vẽ nào/)).toBeInTheDocument();
  });
});

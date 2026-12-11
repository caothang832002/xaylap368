// QV-1, QV-2, QV-3: ba lỗi nhỏ phát hiện khi quay video hướng dẫn chương 4 (11/12/2026). Dữ liệu giả lập.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { Me } from '../../app/web/src/components/common';
import { VoicePackCard } from '../../app/web/src/diary/VoicePackCard';
import { MENU, mobileBarItems, visibleMenu } from '../../app/web/src/layout/menu';
import { HourStepper } from '../../app/web/src/pages/TimesheetPage';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('QV-1: soạn giấy từ lời nói khi chưa chọn hợp đồng', () => {
  it('ô hợp đồng trống thì gửi hopDongId null (không gửi chuỗi rỗng) và nhắc chọn hợp đồng nếu cần phiếu yêu cầu', async () => {
    const pack = { dieuKienThiCong: null, thoiTiet: { sang: null, chieu: null, dem: null }, nhanLuc: [], thietBi: [], congViec: [], suCo: [], kienNghi: [], khongCoSuCo: false, phieuYeuCauNghiemThu: null, khoiLuongTienDo: [], thieu: [], ghiChuPhapLy: 'Bản máy soạn, cần xem lại.' };
    const { calls } = mockServer({ 'POST /api/du-an/p1/nhat-ky/goi-giay': { deXuatId: 'd1', goi: pack, nhanDang: { loi: null } } });
    render(<VoicePackCard projectId="p1" hopDongId="" />);
    expect(screen.getByText(/Chưa chọn hợp đồng ở bước 1/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lời nói trong ngày'), { target: { value: 'Hôm nay tổ sắt buộc thép trụ T2.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Soạn giấy' }));
    await screen.findByText('Bản máy soạn, cần xem lại.');
    const sent = JSON.parse(String(calls.find((c) => c.method === 'POST')!.body));
    expect(sent.hopDongId).toBeNull();
  });

  it('có hợp đồng thì gửi đúng mã, không hiện nhắc; trang không có ô hợp đồng thì cũng không nhắc', () => {
    mockServer({});
    const { unmount } = render(<VoicePackCard projectId="p1" hopDongId="11111111-1111-4111-8111-111111111111" />);
    expect(screen.queryByText(/Chưa chọn hợp đồng ở bước 1/)).toBeNull();
    unmount();
    render(<VoicePackCard projectId="p1" />);
    expect(screen.queryByText(/Chưa chọn hợp đồng ở bước 1/)).toBeNull();
  });
});

describe('QV-2: thanh dưới trên điện thoại', () => {
  const me = (quyen: string[]): Me => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen }], quyenCapRieng: [] }) as unknown as Me;

  it('kỹ sư chỉ có quyền kiểm nhận: menu bên vẫn có Vật tư kho, thanh dưới không tự thêm Kho', () => {
    const kt = me(['DU_AN_XEM', 'NHAT_KY_LAP', 'NGHIEM_THU_LAP', 'KIEM_NHAN_LAP', 'CHAM_CONG_LAP']);
    const items = visibleMenu(kt).flatMap((g) => g.items);
    expect(items.some((i) => i.id === 'vat-tu-kho')).toBe(true);
    expect(mobileBarItems(items, { me: kt }).map((i) => i.id)).not.toContain('vat-tu-kho');
    // Tự ghim thì vẫn lên thanh dưới.
    expect(mobileBarItems(items, { me: kt, pins: ['vat-tu-kho'] }).map((i) => i.id)).toContain('vat-tu-kho');
  });

  it('người có quyền xem kho vẫn có Kho trên thanh dưới; danh sách theo vai trò (đội trưởng) giữ nguyên', () => {
    const tk = me(['DU_AN_XEM', 'KHO_XEM']);
    const items = visibleMenu(tk).flatMap((g) => g.items);
    expect(mobileBarItems(items, { me: tk }).map((i) => i.id)).toContain('vat-tu-kho');
    const all = MENU.flatMap((g) => g.items);
    expect(mobileBarItems(all, { me: me(['DU_AN_XEM']), preferIds: ['hom-nay', 'cham-cong', 'nhat-ky', 'san-luong', 'vat-tu-kho'] }).map((i) => i.id)).toContain('vat-tu-kho');
  });
});

describe('QV-3: nút tăng giảm giờ chấm công', () => {
  function Holder() {
    const [minutes, setMinutes] = useState(0);
    return <HourStepper label="Giờ thường mỗi người" value={minutes} onChange={(v) => setMinutes(v)} />;
  }

  it('bấm nhanh ba lần liên tiếp (trước khi vẽ lại) tăng đúng 1,5 giờ; giảm không xuống dưới 0', async () => {
    render(<Holder />);
    const plus = screen.getByRole('button', { name: 'Tăng giờ thường mỗi người 0,5 giờ' });
    act(() => {
      plus.click();
      plus.click();
      plus.click();
    });
    await waitFor(() => expect(screen.getByLabelText('Giờ thường mỗi người: 1,5 giờ')).toBeInTheDocument());
    const minus = screen.getByRole('button', { name: 'Giảm giờ thường mỗi người 0,5 giờ' });
    act(() => {
      for (let k = 0; k < 5; k += 1) minus.click();
    });
    await waitFor(() => expect(screen.getByLabelText('Giờ thường mỗi người: 0 giờ')).toBeInTheDocument());
  });
});

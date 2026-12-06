// M32-2c (docs/67 mục 6.2; docs/51 ghi chú 9.25 điểm 6): hộp duyệt theo nhánh hiện khối số liệu đọc sẵn của mục việc kiểm có `lienKet`
// (máy chủ trả, đã che tiền theo quyền) thay cho dòng "Đối chiếu với …". Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { BranchDecisionGate, checklistLineText } from '../../app/web/src/approvals/BranchDecision';
import type { InboxItem } from '../../app/web/src/approvals/model';
import { mockServer } from './helpers';

const item = (): InboxItem => ({
  id: 'r1', loai: 'DON_MUA', tenLoai: 'Đơn mua', chungTuId: 'o1', tieuDe: 'Đơn mua DM-0001 (giả lập)', duAnId: 'p1', soTien: '25000000',
  nguoiTrinh: { id: 'u2', hoTen: 'Phòng vật tư giả lập' }, trinhLuc: '2026-12-06T02:00:00.000Z', choTu: '2026-12-06T02:00:00.000Z', soGioCho: 3, cap: 2, tongCap: 3, cuaToi: true, thayCho: [],
  songSong: true, conNhanh: 2, tongNhanh: 2, moTaCap: 'Cấp 2/3 — nhánh Phòng tài chính (song song, còn 2/2 nhánh)',
  nhanh: [{ ma: 'PTC', ten: 'Phòng tài chính', cuaToi: true, viecKiem: [
    { ma: 'CONG_NO', noiDung: 'Công nợ nhà cung cấp', batBuoc: true, lienKet: 'CONG_NO_NCC' },
    { ma: 'TU', noiDung: 'Dư tạm ứng', batBuoc: false, lienKet: 'TAM_UNG_HOP_DONG' },
    { ma: 'KHAC', noiDung: 'Ghi chú khác', batBuoc: false },
  ] }],
});

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-2c: hàm thuần', () => {
  it('dòng số liệu: tiền có dấu chấm và "đồng", tiền bị che ghi không có quyền xem, chữ giữ nguyên', () => {
    expect(checklistLineText({ nhan: 'Còn phải trả', tien: '900000000000001' })).toBe('900.000.000.000.001 đồng');
    expect(checklistLineText({ nhan: 'Còn phải trả', tien: null })).toBe('(không có quyền xem)');
    expect(checklistLineText({ nhan: 'Nhà cung cấp', chu: 'Công ty giả lập' })).toBe('Công ty giả lập');
  });
});

describe('M32-2c: hộp duyệt theo nhánh', () => {
  it('mục có liên kết gọi API số liệu theo phiên, nhánh, việc kiểm; hiện số, tô dòng cảnh báo, ghi chú bị che; mục không liên kết không gọi', async () => {
    const server = mockServer({
      '/api/cho-toi-duyet': { tong: 1, cacLoai: [], muc: [item()] },
      '/api/luong-duyet/phien/r1/so-lieu': (_init: RequestInit | undefined, url: string) =>
        url.includes('viecKiem=CONG_NO')
          ? { body: { lienKet: 'CONG_NO_NCC', tieuDe: 'Công nợ nhà cung cấp', apDung: true, ghiChu: 'Công nợ của nhà cung cấp này trong dự án.', biChe: false, dong: [{ nhan: 'Nhà cung cấp', chu: 'Nhà cung cấp giả lập' }, { nhan: 'Còn phải trả', tien: '11000000' }, { nhan: 'Còn phải trả đã quá hạn', tien: '2000000', canhBao: true }] } }
          : { body: { lienKet: 'TAM_UNG_HOP_DONG', tieuDe: 'Dư tạm ứng của hợp đồng', apDung: true, ghiChu: null, biChe: true, dong: [{ nhan: 'Dư tạm ứng chưa thu hồi', tien: null }] } },
    });
    render(
      <BranchDecisionGate loai="DON_MUA" chungTuId="o1" send={async () => undefined} onDone={() => undefined}>
        <button>Duyệt (cũ)</button>
      </BranchDecisionGate>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt / trả lại theo nhánh' }));
    const dialog = await screen.findByRole('dialog');
    const debt = await within(dialog).findByLabelText('Số liệu đọc sẵn: Công nợ nhà cung cấp');
    expect(debt.textContent).toContain('Nhà cung cấp giả lập');
    expect(debt.textContent).toContain('11.000.000 đồng');
    expect(within(debt).getByText('2.000.000 đồng').closest('div')?.className).toBe('ui-so-lieu-canh-bao');
    const adv = await within(dialog).findByLabelText('Số liệu đọc sẵn: Dư tạm ứng của hợp đồng');
    expect(adv.textContent).toContain('(không có quyền xem)');
    expect(adv.textContent).toContain('bị che');
    expect(dialog.textContent).not.toContain('Đối chiếu với công nợ nhà cung cấp');
    const urls = server.calls.map((c) => c.url).filter((u) => u.includes('/so-lieu'));
    expect(urls).toEqual(expect.arrayContaining(['/api/luong-duyet/phien/r1/so-lieu?nhanh=PTC&viecKiem=CONG_NO', '/api/luong-duyet/phien/r1/so-lieu?nhanh=PTC&viecKiem=TU']));
    expect(urls.some((u) => u.includes('viecKiem=KHAC'))).toBe(false);
  });

  it('số liệu không áp dụng hiện ghi chú; API lỗi thì quay về dòng "Đối chiếu với … ở trang chứng từ"', async () => {
    mockServer({
      '/api/cho-toi-duyet': { tong: 1, cacLoai: [], muc: [item()] },
      '/api/luong-duyet/phien/r1/so-lieu': (_init: RequestInit | undefined, url: string) =>
        url.includes('viecKiem=CONG_NO')
          ? { status: 403, body: { message: 'Chỉ người thuộc nhánh đang chờ duyệt mới xem được số liệu đọc sẵn.' } }
          : { body: { lienKet: 'TAM_UNG_HOP_DONG', tieuDe: 'Dư tạm ứng của hợp đồng', apDung: false, ghiChu: 'Chứng từ này không gắn hợp đồng nên không có dư tạm ứng.', biChe: false, dong: [] } },
    });
    render(
      <BranchDecisionGate loai="DON_MUA" chungTuId="o1" send={async () => undefined} onDone={() => undefined}>
        <button>Duyệt (cũ)</button>
      </BranchDecisionGate>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt / trả lại theo nhánh' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.textContent).toContain('Đối chiếu với công nợ nhà cung cấp ở trang chứng từ'));
    expect(dialog.textContent).toContain('Chỉ người thuộc nhánh đang chờ duyệt');
    const adv = await within(dialog).findByLabelText('Số liệu đọc sẵn: Dư tạm ứng của hợp đồng');
    expect(adv.textContent).toContain('không gắn hợp đồng');
  });
});

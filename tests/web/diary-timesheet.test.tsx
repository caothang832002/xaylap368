// M13-9 (docs/49 mục 4.8; kiểm thử 13 phần giao diện): nút "Lấy từ chấm công" ở màn hình lập nhật ký và lời báo lệch số người với thẻ
// chấm công đã duyệt ở màn hình chi tiết (chỉ hiện, không chặn xác nhận). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { applyTimesheetSuggestion, emptyContent, emptyResource } from '../../app/web/src/diary/model';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryDetailPage } from '../../app/web/src/pages/DiaryDetailPage';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { mockServer } from './helpers';

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const CHT = { id: 'u2', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN'] }], quyenCapRieng: [] };
const LISTS = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/du-an/p1/hang-muc': [],
  '/api/doi-tac': [{ id: 'dt1', code: 'TP-GL', name: 'Thầu phụ giả lập' }],
  '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
};
const SUGGESTION = {
  soThe: 2,
  nhanLuc: [{ toDoiId: 't1', ten: 'Tổ Cốt thép giả lập', soLuong: '3', donVi: 'người', donViThiCongId: null }, { toDoiId: 't2', ten: 'Tổ Cọc giả lập', soLuong: '5', donVi: 'người', donViThiCongId: 'dt1' }],
  thietBi: [{ mayId: 'm1', ten: 'Máy đào giả lập (MAY-01)', soLuong: '4.5', donVi: 'giờ' }],
};

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M13-9: lấy nhân lực, thiết bị từ chấm công', () => {
  it('hàm thuần: dòng cùng tên cập nhật số lượng, dòng trống bỏ đi, dòng người lập tự ghi giữ nguyên, tên mới thêm cuối', () => {
    const content = {
      ...emptyContent(),
      nhanLuc: [{ ten: 'Tổ Cốt thép giả lập', soLuong: '2', donVi: '', donViThiCongId: '' }, emptyResource(), { ten: 'Bảo vệ', soLuong: '1', donVi: 'người', donViThiCongId: '' }],
    };
    const next = applyTimesheetSuggestion(content, SUGGESTION);
    expect(next.nhanLuc).toEqual([
      { ten: 'Tổ Cốt thép giả lập', soLuong: '3', donVi: 'người', donViThiCongId: '' },
      { ten: 'Bảo vệ', soLuong: '1', donVi: 'người', donViThiCongId: '' },
      { ten: 'Tổ Cọc giả lập', soLuong: '5', donVi: 'người', donViThiCongId: 'dt1' },
    ]);
    expect(next.thietBi).toEqual([{ ten: 'Máy đào giả lập (MAY-01)', soLuong: '4.5', donVi: 'giờ', donViThiCongId: '' }]);
    expect(content.nhanLuc[0].soLuong).toBe('2'); // không sửa nội dung cũ
  });

  it('bấm "Lấy từ chấm công" gọi đúng ngày, ca của nháp và điền vào form; chưa có thẻ đã duyệt thì báo, không đổi form', async () => {
    let empty = false;
    const s = mockServer({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky/tu-cham-cong': () => ({ body: empty ? { soThe: 0, nhanLuc: [], thietBi: [] } : SUGGESTION }) });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-cham-cong-01" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-11-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lấy từ chấm công' }));
    expect(await screen.findByText(/Đã điền từ 2 thẻ chấm công đã duyệt: 2 dòng nhân lực, 1 dòng thiết bị/)).toBeInTheDocument();
    expect(s.calls.some((c) => c.url === '/api/du-an/p1/nhat-ky/tu-cham-cong?ngay=2026-11-10&ca=CA_NGAY')).toBe(true);
    const first = screen.getByRole('group', { name: 'Nhân lực 1' });
    expect(within(first).getByLabelText('Loại nhân lực')).toHaveValue('Tổ Cốt thép giả lập');
    expect(within(first).getByLabelText('Số lượng')).toHaveValue('3');
    expect(within(screen.getByRole('group', { name: 'Nhân lực 2' })).getByLabelText('Đơn vị thi công')).toHaveValue('dt1');
    expect(within(screen.getByRole('group', { name: 'Thiết bị 1' })).getByLabelText('Số lượng')).toHaveValue('4.5');
    // Người lập sửa tiếp được.
    fireEvent.change(within(first).getByLabelText('Số lượng'), { target: { value: '4' } });
    expect(within(first).getByLabelText('Số lượng')).toHaveValue('4');

    empty = true;
    fireEvent.click(screen.getByRole('button', { name: 'Lấy từ chấm công' }));
    expect(await screen.findByText('Chưa có thẻ chấm công đã duyệt cho ngày và ca này.')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Nhân lực 1' })).getByLabelText('Số lượng')).toHaveValue('4'));
  });

  it('chi tiết nhật ký hiện lệch số người với thẻ chấm công đã duyệt; vẫn có nút xác nhận', async () => {
    const diary = {
      id: 'd1', projectId: 'p1', contractId: null, date: '2026-11-10T00:00:00.000Z', shift: 'CA_NGAY', authorId: 'u1', status: 'CHO_XAC_NHAN',
      weatherMorning: 'Nắng', weatherAfternoon: null, weatherNight: null, generalNote: null, syncKey: 'khoa-01', round: 1, submittedAt: '2026-11-10T10:00:00.000Z', confirmedAt: null, correctsDiaryId: null, correctionReason: null,
      workLines: [], resources: [{ id: 'r1', kind: 'NHAN_LUC', name: 'Tổ Cốt thép giả lập', quantity: '5.0000', unit: 'người', partnerId: null }], materials: [], incidents: [], confirmations: [],
      nguoiLap: 'Kỹ thuật giả lập', thieuTruongBatBuoc: [], conThieuXacNhan: ['CHI_HUY_TRUONG'], dinhChinhBoi: [], canhBao: [],
      chamCong: { soThe: 2, soNguoiNhatKy: 5, soNguoiChamCong: 4, lech: 1, thongBao: 'Nhật ký ghi 5 người, thẻ chấm công đã duyệt có 4 người có mặt (nhiều hơn 1). Chỉ để đối chiếu, không chặn xác nhận.' },
    };
    mockServer({ '/api/toi': CHT, ...LISTS, '/api/tep': [], '/api/nhat-ky/d1': diary });
    render(<DiaryDetailPage id="d1" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    expect(await screen.findByText(/thẻ chấm công đã duyệt có 4 người có mặt/)).toBeInTheDocument();
    expect(screen.getByText('Lệch với chấm công')).toBeInTheDocument();
    const box = await screen.findByRole('group', { name: 'Xác nhận nhật ký' });
    expect(within(box).getByRole('button', { name: 'Xác nhận' })).toBeEnabled();
  });
});

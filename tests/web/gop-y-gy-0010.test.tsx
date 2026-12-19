// Phiếu góp ý GY-0010 (mở lại 19/12): lập nhật ký lần 2, lần 3 cùng ngày, cùng ca thì không thấy hiện lên, phần mềm không báo trước.
// Quy tắc giữ nguyên (docs/41 mục 3: mỗi dự án, ngày, ca, người lập một nhật ký); form báo ngay và chỉ chỗ ghi thêm.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { emptyContent, todayVietnam } from '../../app/web/src/diary/model';
import { DiaryQueue, memoryPhotoStore, type DiaryDraft, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { mockServer } from './helpers';

const today = todayVietnam();
const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const row = (change: object = {}) => ({ id: 'd1', date: `${today}T00:00:00.000Z`, shift: 'CA_NGAY', shiftCode: 'CA_1', status: 'NHAP', authorId: 'u1', syncKey: 'khoa-lan-1', ...change });
const server = (rows: unknown) =>
  mockServer({
    '/api/toi': ME,
    '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
    '/api/du-an/p1/nhat-ky': rows,
    '/api/du-an/p1/hop-dong': [],
    '/api/du-an/p1/hang-muc': [],
    '/api/doi-tac': [],
    '/api/cau-hinh-ca-lam-viec': { danhSach: [] },
  });

function newQueue() {
  const map = new Map<string, string>();
  const store: KeyValueStore = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  return new DiaryQueue(store, memoryPhotoStore());
}
const draft = (change: Partial<DiaryDraft> = {}): DiaryDraft => ({
  khoaDongBo: 'khoa-lan-1', nguoiLapId: 'u1', duAnId: 'p1', ngay: today, ca: 'CA_1', noiDung: emptyContent(), trangThai: 'CHO_GUI', guiXacNhan: false,
  nhatKyId: null, daGhiNoiDung: false, nhatKyTrungId: null, loi: null, anh: [], capNhatLuc: new Date().toISOString(), ...change,
});
/** Chờ form mở và các danh mục tải xong. */
async function open(queue: DiaryQueue, syncKey: string | null = null) {
  render(<DiaryEditPage projectId="p1" syncKey={syncKey} queue={queue} />);
  await screen.findByLabelText('Hợp đồng');
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GY-0010: lập nhật ký lần 2 cùng ngày, cùng ca', () => {
  it('báo ngay đã có nhật ký, dẫn tới nhật ký đó; đổi sang ca khác thì hết báo', async () => {
    server([row()]);
    await open(newQueue());
    expect(await screen.findByText(/Bạn đã có nhật ký ngày .*Ca 1/)).toBeInTheDocument();
    expect(screen.getByText(/bấm "Sửa nhật ký"/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở nhật ký đó' })).toHaveAttribute('href', '#/nhat-ky/d1');
    fireEvent.change(screen.getByLabelText('Ca'), { target: { value: 'CA_2' } });
    await waitFor(() => expect(screen.queryByText(/Bạn đã có nhật ký/)).not.toBeInTheDocument());
  });

  it.each([
    ['DA_XAC_NHAN', /bấm "Đính chính"/],
    ['CHO_XAC_NHAN', /đang chờ xác nhận nên chưa sửa được/],
  ])('nhật ký đã có ở trạng thái %s: chỉ đúng cách ghi thêm', async (status, text) => {
    server([row({ status })]);
    await open(newQueue());
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('mất mạng: nháp lần 1 còn chờ gửi trong máy thì báo và dẫn tới nháp đó', async () => {
    const queue = newQueue();
    queue.save(draft());
    server(() => {
      throw new TypeError('Failed to fetch');
    });
    await open(queue);
    expect(screen.getByText(/Trong máy đã có một nháp nhật ký/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở nháp đó' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap/khoa-lan-1');
  });

  it('không báo nhầm: ngày khác, người khác, hoặc đang sửa chính nhật ký đó', async () => {
    const queue = newQueue();
    queue.save(draft({ khoaDongBo: 'khoa-sua', nhatKyId: 'd1', trangThai: 'TRONG_MAY' }));
    server([row({ date: '2020-01-01T00:00:00.000Z', id: 'd0' }), row({ id: 'd9', authorId: 'u2' }), row({ syncKey: 'khoa-sua' })]);
    await open(queue, 'khoa-sua');
    expect(screen.queryByText(/đã có (một nháp )?nhật ký/)).not.toBeInTheDocument();
  });

  it('không có nhật ký nào trùng của chính mình thì không báo', async () => {
    server([row({ date: '2020-01-01T00:00:00.000Z' }), row({ id: 'd9', authorId: 'u2' })]);
    await open(newQueue());
    expect(screen.queryByText(/đã có (một nháp )?nhật ký/)).not.toBeInTheDocument();
  });
});

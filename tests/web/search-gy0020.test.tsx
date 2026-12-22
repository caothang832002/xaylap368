// GY-0020 (phiếu góp ý): gõ "bien ban nghiem thu" ở ô tìm trên cùng không được hiểu là lệnh lập; có dòng dẫn sang Tìm hồ sơ kèm từ khóa.
// Trang Tìm hồ sơ hiện biên bản lập ở mục Nghiệm thu. Dữ liệu giả lập.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { MenuItem } from '../../app/web/src/layout/menu';
import type { AcceptanceHit, SearchResponse } from '../../app/web/src/docstore/search-model';
import { DocSearchPage } from '../../app/web/src/pages/DocSearchPage';
import { GlobalSearch } from '../../app/web/src/ux/GlobalSearch';
import { commandHit, deniedCommand, docSearchHit } from '../../app/web/src/ux/search';
import { mockServer } from './helpers';

const giamDoc = { hoTen: 'Giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['DU_AN_XEM'] }] };
const ITEMS = [{ id: 'tim-ho-so', label: 'Tìm hồ sơ', path: () => 'tim-ho-so', pages: ['tim-ho-so'] }] as unknown as MenuItem[];
const EMPTY = { '/api/nhan-vien': [], '/api/vat-tu': [], '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/nghiem-thu/bien-ban': [] };

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  window.location.hash = '';
});

function submit(text: string) {
  const box = screen.getByLabelText('Tìm dự án');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box.closest('form')!);
}

describe('GY-0020: ô tìm trên cùng', () => {
  it('chỉ câu có "lập", "tạo" mới là lệnh lập biên bản nghiệm thu', () => {
    for (const q of ['bien ban nghiem thu', 'biên bản nghiệm thu cọc T3']) {
      expect(commandHit(q, 'p1')).toBeNull();
      expect(deniedCommand(q, 'p1', giamDoc)).toBeNull();
    }
    for (const q of ['lập biên bản nghiệm thu', 'tao bien ban nghiem thu', 'lap nghiem thu']) expect(commandHit(q, 'p1')?.path).toBe('du-an/p1/nghiem-thu/lap');
    expect(deniedCommand('lập biên bản nghiệm thu', 'p1', giamDoc)).toBe('Lập biên bản nghiệm thu');
  });

  it('gõ "bien ban nghiem thu": không báo thiếu quyền, có dòng dẫn sang Tìm hồ sơ kèm từ khóa', async () => {
    mockServer(EMPTY);
    const go = vi.fn();
    render(<GlobalSearch projects={[]} projectId="p1" items={ITEMS} go={go} me={giamDoc} />);
    submit('bien ban nghiem thu');
    const link = await screen.findByRole('link', { name: /Tìm trong hồ sơ: bien ban nghiem thu/ });
    expect(link).toHaveAttribute('href', '#/tim-ho-so/hoi/bien%20ban%20nghiem%20thu');
    expect(go).not.toHaveBeenCalled();
    expect(screen.queryByText(/Bạn không có quyền/)).toBeNull();
  });

  it('GY-0031: bấm vào một dòng kết quả thì dòng báo "Không tìm thấy dự án." cũng mất, không nằm lại trên trang mới', async () => {
    mockServer(EMPTY);
    render(<GlobalSearch projects={[]} projectId="p1" items={ITEMS} go={vi.fn()} me={giamDoc} />);
    submit('dat anh 360');
    expect(await screen.findByText('Không tìm thấy dự án.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /Tìm trong hồ sơ: dat anh 360/ }));
    expect(screen.getByLabelText('Tìm dự án')).toHaveValue('');
    // Chờ cả các lượt tìm còn đang chạy trả về: dòng báo không hiện lại.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText('Không tìm thấy dự án.')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Kết quả tìm' })).toBeNull();
  });

  it('người không có mục Tìm hồ sơ trong menu thì không có dòng này', () => {
    expect(docSearchHit('bien ban nghiem thu', [])).toBeNull();
    expect(docSearchHit(' ', ITEMS)).toBeNull();
  });
});

describe('GY-0020: trang Tìm hồ sơ', () => {
  const record: AcceptanceHit = {
    id: 'bb-1', so: 'BB-GL-01', phienBan: 2, ngay: '2026-10-31', loai: 'CONG_VIEC', trangThai: 'CHO_KY', ketLuan: 'DAT',
    duAn: { id: 'p1', ma: 'GL-01', ten: 'Cầu giả lập' }, hangMuc: 'Trụ T3', viTri: null,
  };
  const response = (patch: Partial<SearchResponse>): SearchResponse => ({
    nhatKyId: '33333333-3333-4333-8333-333333333333', nhaCungCap: 'MAU_CAU',
    boLoc: { loai: { ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu' }, duAn: null, hangMuc: null, donVi: null, chieu: null, tuNgay: null, denNgay: null, noiGui: null, tuKhoa: [] },
    boLocDaHieu: ['Loại: biên bản nghiệm thu'], tong: 0, trang: 1, soDong: 20, ketQua: [], thongBao: null, ...patch,
  });
  const ROUTES = { 'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [] } };

  it('hiện biên bản ở mục Nghiệm thu: số, dự án, hạng mục, ngày, trạng thái, nút mở; còn nhiều hơn thì ghi rõ', async () => {
    mockServer({ ...ROUTES, 'POST /api/kho-ho-so/tim-bang-loi': response({ bienBanNghiemThu: { tong: 25, muc: [record] } }) });
    render(<DocSearchPage q="bien ban nghiem thu" />);
    const list = await screen.findByRole('list', { name: 'Biên bản ở mục Nghiệm thu' });
    expect(within(list).getByRole('heading', { name: 'Biên bản số BB-GL-01 (phiên bản 2)' })).toBeInTheDocument();
    expect(within(list).getByText('GL-01 — Cầu giả lập · Nghiệm thu công việc · Trụ T3 · Ngày 31/10/2026')).toBeInTheDocument();
    expect(within(list).getByText('Chờ ký')).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: 'Mở biên bản' })).toHaveAttribute('href', '#/nghiem-thu/bb-1');
    expect(screen.getByText(/Đang hiện 1 biên bản mới nhất/)).toBeInTheDocument();
    expect(screen.getByText('Kết quả (kho hồ sơ: 0, mục Nghiệm thu: 25)')).toBeInTheDocument();
  });

  it('tài liệu chưa gắn loại ghi rõ "Chưa gắn loại"; không có biên bản thì không hiện khối', async () => {
    const hit = {
      taiLieuId: 'tl-1', ten: 'Biên bản nghiệm thu ván khuôn', phamVi: 'DU_AN', duAn: null, thuMuc: { id: 't1', ten: 'Hồ sơ giả lập' }, loai: null, doMat: 'BINH_THUONG',
      trangThai: 'NHAP', soVanBan: null, ngayVanBan: null, trichYeu: null, tep: null, trang: null, khop: 'BO_LOC' as const, trichDoan: null,
    };
    mockServer({ ...ROUTES, 'POST /api/kho-ho-so/tim-bang-loi': response({ tong: 1, ketQua: [hit], bienBanNghiemThu: { tong: 0, muc: [] } }) });
    render(<DocSearchPage q="bien ban nghiem thu" />);
    expect(await screen.findByText(/Chưa gắn loại/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Biên bản ở mục Nghiệm thu' })).toBeNull();
  });
});

// M30-4 (docs/63 mục 6.2): khối Tiến độ, hộp thoại báo/chấm, thanh nguồn trên thẻ.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { WorkBoardPage } from '../../app/web/src/pages/WorkBoardPage';
import { WorkDetailPage } from '../../app/web/src/pages/WorkDetailPage';
import { KANBAN_COLUMN_ORDER, type KanbanBoard, type KanbanCard } from '../../app/web/src/work/kanban';
import { type TaskProgress, type WorkDetail } from '../../app/web/src/work/model';
import {
  assessBody,
  canReassess,
  canUpdateProgress,
  hourTextFromMinutes,
  minutesFromHourText,
  modeChoicesForDraft,
  percentBpFromText,
  percentTextFromBp,
  previewQuantityBp,
  progressHistory,
  reportBody,
  CHILD_REASON,
} from '../../app/web/src/work/progress';
import { WorkProgress } from '../../app/web/src/work/WorkProgress';
import { mockServer } from './helpers';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TASK = '33333333-3333-4333-8333-333333333333';
const REPORT = '66666666-6666-4666-8666-666666666666';

function viewer(id = ME) {
  return { id, hoTen: 'Tôi giả lập', vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: null, quyen: ['GIAO_VIEC'] }] };
}

function progress(over: Partial<TaskProgress> = {}): TaskProgress {
  return {
    cachTinh: 'TU_NHAP',
    phanTramMayTinh: 0,
    phanTramHieuLuc: 7000,
    nguon: 'BAO',
    duKienTre: false,
    ngayDuKienXong: null,
    cach: [
      { ma: 'TU_NHAP', lyDo: null },
      { ma: 'KHOI_LUONG', lyDo: 'Cách tính theo khối lượng cần khối lượng phải làm lớn hơn 0.' },
      { ma: 'DANH_MUC_KIEM', lyDo: 'Chưa có danh mục kiểm.' },
      { ma: 'VIEC_CON_TY_TRONG', lyDo: CHILD_REASON },
      { ma: 'THOI_GIAN', lyDo: 'Cách tính theo thời gian cần ngày bắt đầu.' },
      { ma: 'NHAP_TAY', lyDo: null },
      { ma: 'THEO_VIEC_CON', lyDo: null },
      { ma: 'THEO_DANH_MUC', lyDo: null },
    ],
    bao: { id: REPORT, phanTramPhanVan: 7000, luc: '2026-03-02T01:00:00.000Z', ngayDuKienXong: null, ghiChu: 'Đã đổ', khoiLuongDaLam: null },
    cham: null,
    lichSuBao: [],
    lichSuCham: [],
    ...over,
  };
}

function detail(over: Partial<WorkDetail> = {}): WorkDetail {
  return {
    id: TASK,
    so: 'CV-00001',
    tieuDe: 'Đổ bê tông móng',
    moTa: null,
    trangThai: 'DANG_LAM',
    uuTien: 'BINH_THUONG',
    nguoiGiao: { id: OTHER, hoTen: 'Người giao' },
    nguoiThucHien: { id: ME, hoTen: 'Tôi giả lập' },
    duAnId: null,
    donViId: null,
    viecChaId: null,
    hanGoc: '2026-12-31',
    hanHieuLuc: '2026-12-31',
    hanChiNgay: true,
    canDuyetKetQua: false,
    riengTu: false,
    phanTram: 70,
    cheDoTienDo: 'TU_NHAP',
    khoiLuongPhaiLam: null,
    donViKhoiLuong: null,
    tyTrongViecCha: 1,
    ngayBatDau: null,
    gioUocTinhPhut: null,
    tienDo: progress(),
    tuHoanThanh: false,
    soLanGiaHan: 0,
    soLanTraLai: 0,
    nguon: 'TAY',
    nguoiDuyetKetQuaId: null,
    ketQua: null,
    danhMuc: [],
    viecCon: [],
    lienKet: [],
    suKien: [],
    danhGia: null,
    giaHanCho: null,
    ...over,
  };
}

function openDetail(task: WorkDetail, who = viewer(), routes: Record<string, unknown> = {}) {
  const server = mockServer({
    '/api/toi': who,
    [`/api/cong-viec/${TASK}`]: task,
    [`PUT /api/cong-viec/${TASK}`]: task,
    [`POST /api/cong-viec/${TASK}/bao-tien-do`]: task,
    [`POST /api/cong-viec/${TASK}/cham-tien-do`]: task,
    ...routes,
  });
  setToken('t');
  const view = render(<WorkDetailPage id={TASK} />);
  return { server, ...view };
}

afterEach(() => {
  setToken(null);
  window.location.hash = '';
});

describe('M30-4 quy tắc tiến độ trên máy khách', () => {
  it('đổi phần trăm, giờ và khối lượng bằng số nguyên', () => {
    expect(percentBpFromText('70')).toEqual({ bp: 7000 });
    expect(percentBpFromText('70,5')).toEqual({ bp: 7050 });
    expect(percentBpFromText('3,33')).toEqual({ bp: 333 });
    expect(percentBpFromText('100')).toEqual({ bp: 10000 });
    expect(percentBpFromText('')).toEqual({ error: 'Phải nhập phần trăm.' });
    expect('error' in percentBpFromText('100,01')).toBe(true);
    expect(percentTextFromBp(7050)).toBe('70,5');
    expect(percentTextFromBp(3333)).toBe('33,33');
    expect(percentTextFromBp(7000)).toBe('70');
    expect(minutesFromHourText('1,5')).toEqual({ minutes: 90 });
    expect(minutesFromHourText('1.25')).toEqual({ minutes: 75 });
    expect(minutesFromHourText('1:30')).toEqual({ minutes: 90 });
    expect(minutesFromHourText('')).toEqual({ minutes: null });
    expect(minutesFromHourText('0')).toEqual({ error: 'Giờ ước tính phải lớn hơn 0.' });
    expect(hourTextFromMinutes(90)).toBe('1:30');
    expect(hourTextFromMinutes(480)).toBe('8');
    expect(previewQuantityBp('1', '3')).toBe(3333);
    expect(previewQuantityBp('4', '3')).toBe(10000);
    expect(reportBody({ mode: 'KHOI_LUONG', percentText: '70', qtyText: '1,5', expected: '', note: '' })).toEqual({ body: { khoiLuongDaLam: '1.5' } });
    const typed = reportBody({ mode: 'TU_NHAP', percentText: '70,5', qtyText: '', expected: '2027-01-15', note: 'Đã đổ' });
    expect(typed).toEqual({ body: { phanTramPhanVan: 7050, ngayDuKienXong: '2027-01-15', ghiChu: 'Đã đổ' } });
    expect(assessBody({ percentText: '50', expected: '', note: '', baoCaoId: REPORT })).toEqual({ body: { phanTramPhanVan: 5000, baoCaoId: REPORT } });
    const rows = progressHistory(
      [
        { id: 'b', luc: '2026-03-03T01:00:00.000Z', phanTramPhanVan: 8000, khoiLuongDaLam: null, ngayDuKienXong: null, ghiChu: null },
        { id: 'a', luc: '2026-03-02T01:00:00.000Z', phanTramPhanVan: 7000, khoiLuongDaLam: '1', ngayDuKienXong: null, ghiChu: 'Đã đổ' },
      ],
      [{ id: 'c', luc: '2026-03-02T02:00:00.000Z', phanTramPhanVan: 5000, ngayDuKienXong: null, nhanXet: 'Chưa đủ' }],
    );
    expect(rows.map((row) => row.id)).toEqual(['a', 'c', 'b']);
    expect(canUpdateProgress({ coQuyenGiao: true, meId: ME, assigneeId: ME, status: 'CHO_NHAN', mode: 'TU_NHAP' })).toBe(false);
    expect(canUpdateProgress({ coQuyenGiao: true, meId: ME, assigneeId: ME, status: 'DANG_LAM', mode: 'NHAP_TAY' })).toBe(false);
    expect(canUpdateProgress({ coQuyenGiao: true, meId: ME, assigneeId: ME, status: 'DANG_LAM', mode: 'TU_NHAP' })).toBe(true);
    expect(canReassess({ coQuyenGiao: true, meId: ME, assignerId: ME, assigneeId: ME, reviewerId: null, status: 'DANG_LAM' })).toBe(false);
    expect(canReassess({ coQuyenGiao: true, meId: OTHER, assignerId: OTHER, assigneeId: ME, reviewerId: null, status: 'HOAN_THANH' })).toBe(true);
    expect(canReassess({ coQuyenGiao: true, meId: ME, assignerId: OTHER, assigneeId: ME, reviewerId: null, status: 'DANG_LAM' })).toBe(false);
    const choices = modeChoicesForDraft({
      server: [{ ma: 'THOI_GIAN', lyDo: 'Khoảng từ ngày bắt đầu đến hạn không có ngày làm việc.' }],
      savedStart: '2026-03-07',
      draftStart: '',
      draftQty: '',
      savedQty: null,
      countableChecks: 0,
      validChildren: 0,
    });
    expect(choices.find((choice) => choice.ma === 'THOI_GIAN')?.lyDo).toContain('không có ngày làm việc');
    const moved = modeChoicesForDraft({
      server: [{ ma: 'THOI_GIAN', lyDo: 'Khoảng từ ngày bắt đầu đến hạn không có ngày làm việc.' }],
      savedStart: '2026-03-07',
      draftStart: '2026-03-02',
      draftQty: '3',
      savedQty: null,
      countableChecks: 0,
      validChildren: 0,
    });
    expect(moved.find((choice) => choice.ma === 'THOI_GIAN')?.lyDo).toBeNull();
    expect(moved.find((choice) => choice.ma === 'KHOI_LUONG')?.lyDo).toBeNull();
    expect(moved.find((choice) => choice.ma === 'VIEC_CON_TY_TRONG')?.lyDo).toBe(CHILD_REASON);
  });
});

describe('M30-4 khối Tiến độ', () => {
  it('người làm báo phần trăm, không còn nút Cập nhật của cách cũ', async () => {
    const task = detail();
    const { server } = openDetail(task);
    expect(await screen.findByRole('button', { name: 'Cập nhật tiến độ' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cập nhật' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Báo xong' })).toBeInTheDocument();
    expect(screen.getByText('Người làm báo 70% (ngày 02/03/2026)')).toBeInTheDocument();
    expect(screen.getByText('Người giao chưa chấm')).toBeInTheDocument();
    expect(screen.getByText('Hiệu lực 70% · nguồn báo')).toBeInTheDocument();
    expect(screen.getByText('Chưa có lần báo hay chấm.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật tiến độ' }));
    expect(await screen.findByRole('heading', { name: 'Cập nhật tiến độ' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Phần trăm'), { target: { value: '70,5' } });
    fireEvent.change(screen.getByLabelText('Ngày dự kiến xong'), { target: { value: '2027-01-15' } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: 'Đã đổ một phần' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/bao-tien-do`)).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/bao-tien-do`);
    expect(JSON.parse(String(posted?.body))).toEqual({ phanTramPhanVan: 7050, ngayDuKienXong: '2027-01-15', ghiChu: 'Đã đổ một phần' });
  });

  it('khối lượng hiện trước tỷ lệ và không gửi phần trăm', async () => {
    const task = detail({
      cheDoTienDo: 'KHOI_LUONG',
      khoiLuongPhaiLam: '3',
      donViKhoiLuong: 'm3',
      tienDo: progress({ cachTinh: 'KHOI_LUONG', phanTramMayTinh: 3333, phanTramHieuLuc: 3333, bao: { id: REPORT, phanTramPhanVan: 3333, luc: '2026-03-02T01:00:00.000Z', ngayDuKienXong: null, ghiChu: null, khoiLuongDaLam: '1' } }),
    });
    const { server } = openDetail(task);
    fireEvent.click(await screen.findByRole('button', { name: 'Cập nhật tiến độ' }));
    const qty = await screen.findByLabelText('Khối lượng đã làm');
    expect(qty).toHaveValue('1');
    expect(screen.getByText(/Tương đương 33,33%/)).toBeInTheDocument();
    fireEvent.change(qty, { target: { value: '4' } });
    expect(screen.getByText(/Tương đương 100%/)).toBeInTheDocument();
    fireEvent.change(qty, { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi' }));
    await waitFor(() => expect(server.calls.some((call) => call.url.endsWith('/bao-tien-do'))).toBe(true));
    const posted = server.calls.find((call) => call.url.endsWith('/bao-tien-do'));
    expect(JSON.parse(String(posted?.body))).toEqual({ khoiLuongDaLam: '1' });
  });

  it('người giao chấm lại, việc tự giao và việc chờ nhận không có nút sai', async () => {
    const reported = detail();
    const assigner = openDetail(reported, viewer(OTHER));
    fireEvent.click(await screen.findByRole('button', { name: 'Chấm lại' }));
    expect(screen.queryByRole('button', { name: 'Cập nhật tiến độ' })).toBeNull();
    expect(await screen.findByText('Lần chấm không ghi đè báo cáo của người làm.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Phần trăm'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Nhận xét'), { target: { value: 'Chưa đủ.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi' }));
    await waitFor(() => expect(assigner.server.calls.some((call) => call.url.endsWith('/cham-tien-do'))).toBe(true));
    const posted = assigner.server.calls.find((call) => call.url.endsWith('/cham-tien-do'));
    expect(JSON.parse(String(posted?.body))).toEqual({ phanTramPhanVan: 5000, baoCaoId: REPORT, nhanXet: 'Chưa đủ.' });
    assigner.unmount();

    const self = openDetail(detail({ nguoiGiao: { id: ME, hoTen: 'Tôi giả lập' }, nguoiThucHien: { id: ME, hoTen: 'Tôi giả lập' } }));
    expect(await screen.findByRole('button', { name: 'Cập nhật tiến độ' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chấm lại' })).toBeNull();
    self.unmount();

    openDetail(detail({ trangThai: 'CHO_NHAN', tienDo: progress({ bao: null, phanTramHieuLuc: 0, nguon: 'MAY_TINH' }) }));
    expect(await screen.findByRole('button', { name: 'Nhận' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cập nhật tiến độ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cập nhật' })).toBeNull();
  });

  it('nạp lại cùng dữ liệu không xóa chữ đang gõ; giá trị đã lưu đổi thì ô nhập theo giá trị mới', () => {
    mockServer({});
    const task = detail();
    const block = (data: WorkDetail) => <WorkProgress data={data} meId={ME} canAssign onSaved={() => undefined} />;
    const view = render(block(task));
    fireEvent.change(screen.getByLabelText('Giờ ước tính'), { target: { value: '1,5' } });
    view.rerender(block(structuredClone(task)));
    expect(screen.getByLabelText('Giờ ước tính')).toHaveValue('1,5');
    view.rerender(block({ ...structuredClone(task), gioUocTinhPhut: 120 }));
    expect(screen.getByLabelText('Giờ ước tính')).toHaveValue('2');
  });

  it('lưu giờ ước tính, cách tính và lịch sử chỉ đọc', async () => {
    const task = detail({
      tienDo: progress({
        lichSuBao: [
          { id: 'b', phanTramPhanVan: 8000, luc: '2026-03-03T01:00:00.000Z', ngayDuKienXong: null, ghiChu: 'Lần sau', khoiLuongDaLam: null, cachTinh: 'TU_NHAP' },
          { id: 'a', phanTramPhanVan: 7000, luc: '2026-03-02T01:00:00.000Z', ngayDuKienXong: '2027-01-15', ghiChu: 'Đã đổ', khoiLuongDaLam: null, cachTinh: 'TU_NHAP' },
        ],
        lichSuCham: [{ id: 'c', baoCaoId: 'a', phanTramPhanVan: 5000, luc: '2026-03-02T02:00:00.000Z', ngayDuKienXong: null, nhanXet: 'Chưa đủ' }],
      }),
    });
    const worker = openDetail(task);
    expect(await screen.findByRole('table', { name: 'Lịch sử báo và chấm' })).toBeInTheDocument();
    const body = screen.getAllByRole('row').slice(1).map((row) => row.textContent ?? '');
    expect(body[0]).toContain('Báo');
    expect(body[0]).toContain('Đã đổ');
    expect(body[1]).toContain('Chấm');
    expect(body[2]).toContain('Lần sau');
    expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xóa' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Giờ ước tính'), { target: { value: '1,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu giờ ước tính' }));
    await waitFor(() => expect(worker.server.calls.some((call) => call.method === 'PUT')).toBe(true));
    const hours = worker.server.calls.find((call) => call.method === 'PUT');
    expect(JSON.parse(String(hours?.body))).toEqual({ gioUocTinhPhut: 90 });
    expect(screen.queryByLabelText('Cách tính')).toBeNull();
    worker.unmount();

    const boss = openDetail(task, viewer(OTHER));
    expect(await screen.findByRole('option', { name: 'Theo tỷ trọng việc con' })).toBeDisabled();
    expect(screen.getByText(/Theo tỷ trọng việc con: Chưa có việc con\./)).toBeInTheDocument();
    // Khi máy chạy nặng, khối có thể nạp xong sau lần gõ đầu và đặt lại ô nhập: gõ lại trong waitFor cho đến khi lựa chọn được bật.
    await waitFor(() => {
      fireEvent.change(screen.getByLabelText('Khối lượng phải làm'), { target: { value: '3' } });
      fireEvent.change(screen.getByLabelText('Đơn vị khối lượng'), { target: { value: 'm3' } });
      expect(screen.getByRole('option', { name: 'Theo khối lượng' })).toBeEnabled();
    });
    await waitFor(() => {
      fireEvent.change(screen.getByLabelText('Ngày bắt đầu'), { target: { value: '2026-03-02' } });
      expect(screen.getByRole('option', { name: 'Theo thời gian' })).toBeEnabled();
    });
    fireEvent.change(screen.getByLabelText('Cách tính'), { target: { value: 'KHOI_LUONG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cách tính' }));
    await waitFor(() => expect(boss.server.calls.some((call) => call.method === 'PUT')).toBe(true));
    const saved = boss.server.calls.find((call) => call.method === 'PUT');
    expect(JSON.parse(String(saved?.body))).toEqual({
      cheDoTienDo: 'KHOI_LUONG',
      khoiLuongPhaiLam: '3',
      donViKhoiLuong: 'm3',
      ngayBatDau: '2026-03-02',
    });
  });

  it('điện thoại với cách mới gọi báo tiến độ, mã nguồn không có bảng trần hay nút trần', async () => {
    const item: KanbanCard = {
      id: TASK,
      so: 'CV-1',
      tieuDe: 'Đổ bê tông',
      trangThai: 'DANG_LAM',
      uuTien: 'BINH_THUONG',
      nguoiThucHien: { id: ME, hoTen: 'Tôi giả lập' },
      nguoiGiao: { id: OTHER, hoTen: 'Người giao' },
      hanHieuLuc: '2026-06-20',
      quaHan: false,
      duAnId: null,
      donViId: null,
      nhan: [],
      buocChuyen: { buoc: [], chan: [] },
      phanTram: 40,
      phanTramHieuLuc: 4000,
      nguonTienDo: 'MAY_TINH',
    };
    const cot = KANBAN_COLUMN_ORDER.map((trangThai) => ({ trangThai, the: trangThai === 'DANG_LAM' ? [item] : [], an: 0 }));
    const board: KanbanBoard = { cat: false, thongBao: null, tong: 1, gioiHan: 300, anTheoCot: {}, cot, hang: null };
    const server = mockServer({
      '/api/toi': viewer(),
      '/api/cong-viec/bang': board,
      [`/api/cong-viec/${TASK}`]: { danhMuc: [], cheDoTienDo: 'TU_NHAP', phanTram: 40, suKien: [], tienDo: { phanTramMayTinh: 0, phanTramHieuLuc: 0, bao: null } },
      [`POST /api/cong-viec/${TASK}/bao-tien-do`]: { suKien: [] },
    });
    setToken('t');
    render(<WorkBoardPage narrow />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cập nhật' }));
    expect(await screen.findByRole('heading', { name: 'Cập nhật tiến độ' })).toBeInTheDocument();
    // Chờ hộp thoại điền sẵn phần trăm từ chi tiết công việc xong rồi mới gõ (tránh bị ghi đè khi máy chạy kiểm thử chậm).
    await waitFor(() => expect((screen.getByLabelText('Phần trăm') as HTMLInputElement).value).not.toBe(''));
    fireEvent.change(screen.getByLabelText('Phần trăm'), { target: { value: '70' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'POST' && call.url === `/api/cong-viec/${TASK}/bao-tien-do`)).toBe(true));
    const posted = server.calls.find((call) => call.method === 'POST' && call.url.endsWith('/bao-tien-do'));
    expect(JSON.parse(String(posted?.body))).toEqual({ phanTramPhanVan: 7000 });
    expect(server.calls.some((call) => call.url.endsWith('/cap-nhat'))).toBe(false);

    for (const file of ['app/web/src/work/WorkProgress.tsx', 'app/web/src/pages/WorkDetailPage.tsx', 'app/web/src/pages/WorkKanban.tsx']) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(source, file).not.toMatch(/<table[\s>]/);
      expect(source, file).not.toMatch(/<button[\s>]/);
    }
    const css = readFileSync(join(process.cwd(), 'app/web/src/components/ui/ui.css'), 'utf8');
    expect(css).toContain('.ui-tien-do-doi');
    expect(css).toContain('minmax(0, 1fr)');
    expect(css).toContain('@media (max-width: 900px)');
  });
});

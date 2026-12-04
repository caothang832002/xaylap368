// M12-9 (docs/58 mục A.6 số 2; dữ liệu của M12-8 mục A.4.1, kiểm thử A.7 số 1, 2 phần giao diện): trang chi tiết công việc có thẻ
// (Thông tin, Khối lượng, Dự trù, Thống kê theo ngày, Chi phí, Nhật ký), dải nút "Lập nhanh" điền sẵn dự án – hạng mục – dòng BOQ,
// điện thoại 390px. Giao diện không tự tính số; nguồn chưa có hiện "chưa có", không hiện 0. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ScheduleTaskView } from '../../app/web/src/pages/ScheduleTask';
import { parseRoute } from '../../app/web/src/router';
import {
  dailyChartSeries, dayOverrun, isTaskTab, quickActionPath, saveTaskPrefill, takeTaskPrefill, TASK_PREFILL_KEY, visibleTaskTabs,
  type CostCenter, type CostCenterDay,
} from '../../app/web/src/schedule/cost-center-model';
import type { Evaluation } from '../../app/web/src/output/model';
import type { Progress, ProgressTask, ScheduleDetail } from '../../app/web/src/schedule/model';
import { mockServer } from './helpers';

const evaluation = (extra: Partial<Evaluation> = {}): Evaluation => ({
  nguonDinhMuc: 'DONG_BOQ', danhGia: true,
  nhanCong: { thucTe: null, dinhMuc: null, lechPhanVan: null, muc: null },
  may: [], vatTu: [], donGia: { thucTe: null, duToan: null, lechPhanVan: null, lechTien: null, muc: null }, ...extra,
});
const day = (extra: Partial<CostCenterDay>): CostCenterDay => ({
  ngay: '2026-11-20', dongBoqKey: 'k1', khoiLuong: null, gioCong: null, cong: null, gioMay: null, vatTu: null, tienNhanCong: null, tienMay: null, tienVatTu: null, co: [], soDinhMuc: evaluation(), mucHaoPhi: null, ...extra,
});
const PREFILL = { duAnId: 'p1', hangMucId: 'w1', dongBoqKey: null, dongBoqKeys: ['k1', 'k2'], congViecTienDoId: 't2' };
const ALL_ACTIONS = [
  { ma: 'NHAT_KY', nhan: 'Lập nhật ký', phanHe: 'M2' }, { ma: 'DE_XUAT_VAT_TU', nhan: 'Đề xuất vật tư', phanHe: 'M9-3' }, { ma: 'PHIEU_XUAT', nhan: 'Phiếu xuất kho', phanHe: 'M9' },
  { ma: 'PHIEU_HOAN', nhan: 'Phiếu hoàn kho', phanHe: 'M9' }, { ma: 'GIAO_VIEC', nhan: 'Giao việc', phanHe: 'M20' }, { ma: 'THE_CHAM_CONG', nhan: 'Thẻ chấm công', phanHe: 'M13' },
] as const;
const center = (extra: Partial<CostCenter> = {}): CostCenter => ({
  congViec: { id: 't2', taskKey: 'tk2', ma: '1.1', ten: 'Cọc khoan nhồi trụ T1 (giả lập)', loai: 'CONG_VIEC', batDau: '2026-11-02', ketThuc: '2026-11-28', hangMucId: 'w1' },
  ngayXem: '2026-11-28', duocXemChiPhi: true, chuaGanDongBoq: false, ghiChu: null,
  duTru: {
    tongThanhTien: '800000000',
    dong: [
      {
        dongBoq: { lineKey: 'k1', ma: 'BOQ-01', noiDung: 'Bê tông cọc D1200 (giả lập)', donVi: 'm3', hopDongId: 'c1', soHopDong: 'HĐ-GL-01' }, khoiLuongKeHoach: '400.0000', donGia: '2000000', thanhTien: '800000000',
        vatTu: [{ vatTuId: 'v1', ten: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '100.0000' }], ghiChuVatTu: null, cong: '70.0000', gioMay: [{ loaiMay: 'Cẩu bánh xích', gio: '80.0000' }], nguonDinhMucCongMay: 'DONG_BOQ', ghiChuCongMay: null,
      },
      {
        dongBoq: { lineKey: 'k2', ma: 'BOQ-02', noiDung: 'Cốt thép cọc (giả lập)', donVi: 'tấn', hopDongId: 'c1', soHopDong: 'HĐ-GL-01' }, khoiLuongKeHoach: '12.5000', donGia: null, thanhTien: null,
        vatTu: null, ghiChuVatTu: 'Chưa có định mức vật tư.', cong: null, gioMay: null, nguonDinhMucCongMay: null, ghiChuCongMay: 'Chưa có định mức công – máy.',
      },
    ],
  },
  thongKeNgay: {
    tuNgay: '2026-11-02', denNgay: '2026-11-28', catBot: false, ghiChu: null, chuaCo: 'Vật tư xuất chỉ ghi hạng mục (không ghi dòng BOQ) chưa vào thống kê theo ngày.',
    ngay: [
      day({ ngay: '2026-11-20', khoiLuong: '10.0000', gioCong: '19.0000', cong: '2.3750', gioMay: [{ loaiMay: 'Cẩu bánh xích', gio: '2.0000' }], vatTu: [{ vatTuId: 'v1', ten: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '2.5000' }], tienNhanCong: '1140000', soDinhMuc: evaluation({ nhanCong: { thucTe: '1.900000', dinhMuc: '1.400000', lechPhanVan: 3571, muc: 'DO' } }), mucHaoPhi: 'DO' }),
      day({ ngay: '2026-11-21', khoiLuong: '8.0000', co: ['THIEU_GIO'] }),
    ],
  },
  chiPhi: {
    theoDongBoq: { ghiChu: null, tong: '6090000', soButToan: 2, theoKhoanMuc: [{ khoanMucId: 'cc1', ma: 'NC', ten: 'Nhân công', soTien: '1140000' }], butToan: [{ id: 'e1', ngay: '2026-11-20', nguon: 'THE_CHAM_CONG', nguonId: 'ts1', khoanMuc: 'NC', dongBoqKey: 'k1', soTien: '1140000', dienGiai: 'Công tổ cọc (giả lập)' }] },
    theoHangMuc: { ghiChu: 'Theo hạng mục, có thể gồm việc khác.', tong: '2000000', soButToan: 1, theoKhoanMuc: [], butToan: [] },
  },
  nhatKy: { tong: 1, dong: [{ id: 'nk1', ngay: '2026-11-20', ca: 'SANG', trangThai: 'DA_XAC_NHAN', dinhChinh: false }] },
  lapNhanh: ALL_ACTIONS.map((a) => ({ ...a, dienSan: PREFILL })),
  ...extra,
});
/** Cách người không có CHI_PHI_XEM, không xem được đơn giá nhận từ máy chủ (M12-8 che sẵn). */
const restricted = (): CostCenter => {
  const c = center();
  return {
    ...c, duocXemChiPhi: false, chiPhi: null,
    duTru: { tongThanhTien: null, dong: c.duTru!.dong.map((l) => ({ ...l, donGia: null, thanhTien: null })) },
    lapNhanh: c.lapNhanh.filter((a) => a.ma === 'NHAT_KY' || a.ma === 'THE_CHAM_CONG'),
  };
};

const TASK: ProgressTask = {
  id: 't2', taskKey: 'tk2', ma: '1.1', ten: 'Cọc khoan nhồi trụ T1 (giả lập)', chaId: null, cap: 1, loai: 'CONG_VIEC', gang: false, hangMucId: 'w1', batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-11-28T00:00:00.000Z', thoiLuongNgay: 23,
  baselineBatDau: null, baselineKetThuc: null, coTrongBaseline: null, lechKetThucNgay: null, cachTinh: 'THEO_KHOI_LUONG', tyLeThucTePhanVan: 4500, tyLeKeHoachPhanVan: 10_000, chenhLechPhanVan: -5500,
  mucCham: 'DO', quaHan: false, duKienKetThuc: null, batDauThucTe: '2026-11-03T00:00:00.000Z', ketThucThucTe: null, ngayThucTeTuNhatKy: true, mocHopDong: null,
  khoiLuong: [{ dongBoqKey: 'k1', maDong: 'BOQ-01', noiDung: 'Bê tông cọc D1200 (giả lập)', donVi: 'm3', keHoach: '400.0000', daXacNhan: '180.0000', khongPhanDinh: '0.0000', tyLePhanVan: 4500 }], canhBao: [],
} as ProgressTask;
const PROGRESS = { id: 's1', duAnId: 'p1', ngay: '2026-11-28T00:00:00.000Z', congViec: [TASK] } as unknown as Progress;
const DETAIL = { id: 's1', duAnId: 'p1', hopDongId: 'c1', ten: 'Tiến độ giả lập', congViec: [], phuThuoc: [], baseline: [] } as unknown as ScheduleDetail;
const COST_URL = '/api/cong-viec-tien-do/t2/trung-tam-chi-phi';
const view = (tab?: Parameters<typeof ScheduleTaskView>[0]['tab']) => render(<ScheduleTaskView projectId="p1" detail={DETAIL} progress={PROGRESS} taskId="t2" tab={tab} canEdit={false} onChanged={() => undefined} />);
const phone = (narrow: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: narrow, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M12-9: đường dẫn, thẻ, nút lập nhanh (hàm thuần)', () => {
  it('đường dẫn có thẻ ở cuối; thẻ sai hoặc không có công việc thì bỏ qua', () => {
    expect(parseRoute('#/du-an/p1/tien-do/s1/viec/t2/thong-ke')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: 't2', taskTab: 'thong-ke' });
    expect(parseRoute('#/du-an/p1/tien-do/viec/t2/chi-phi')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: null, taskId: 't2', taskTab: 'chi-phi' });
    expect(parseRoute('#/du-an/p1/tien-do/s1/viec/t2/la')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: 't2' });
    expect(parseRoute('#/du-an/p1/tien-do/s1/viec/t2')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: 't2' });
    expect(isTaskTab('du-tru')).toBe(true);
    expect(isTaskTab('thu-chi')).toBe(false);
  });

  it('thẻ Chi phí chỉ hiện khi máy chủ báo có CHI_PHI_XEM; chưa tải xong thì ẩn', () => {
    expect(visibleTaskTabs(true).map(([c]) => c)).toEqual(['thong-tin', 'khoi-luong', 'du-tru', 'thong-ke', 'chi-phi', 'nhat-ky']);
    expect(visibleTaskTabs(false).map(([c]) => c)).not.toContain('chi-phi');
    expect(visibleTaskTabs(null).map(([c]) => c)).not.toContain('chi-phi');
  });

  it('nút lập nhanh mở form đã có của phân hệ gốc cùng dự án; phần điền sẵn chỉ dùng cho đúng form, đúng dự án, đọc một lần', () => {
    expect(quickActionPath('NHAT_KY', 'p1')).toBe('du-an/p1/nhat-ky/lap');
    expect(quickActionPath('DE_XUAT_VAT_TU', 'p1')).toBe('du-an/p1/kho/de-xuat');
    expect(quickActionPath('PHIEU_XUAT', 'p1')).toBe('du-an/p1/kho/phieu');
    expect(quickActionPath('PHIEU_HOAN', 'p1')).toBe('du-an/p1/kho/phieu');
    expect(quickActionPath('GIAO_VIEC', 'p1')).toBe('cong-viec/giao?duAnId=p1'); // M12-9b: kèm dự án
    expect(quickActionPath('THE_CHAM_CONG', 'p1')).toBe('du-an/p1/cham-cong/lap');
    for (const code of ['NHAT_KY', 'DE_XUAT_VAT_TU', 'PHIEU_XUAT', 'GIAO_VIEC', 'THE_CHAM_CONG'] as const) expect(parseRoute(`#/${quickActionPath(code, 'p1')}`).page).not.toBe('du-an');

    expect(saveTaskPrefill('NHAT_KY', PREFILL)).toBe(true);
    expect(takeTaskPrefill('THE_CHAM_CONG', 'p1')).toBeNull();
    expect(takeTaskPrefill('NHAT_KY', 'p9')).toBeNull();
    expect(takeTaskPrefill('NHAT_KY', 'p1')).toEqual(PREFILL);
    expect(takeTaskPrefill('NHAT_KY', 'p1')).toBeNull();
    // Trình duyệt chặn bộ nhớ phiên: không lỗi, form vẫn mở.
    const broken = { setItem: () => { throw new Error('chặn'); }, getItem: () => { throw new Error('chặn'); }, removeItem: () => undefined };
    expect(saveTaskPrefill('NHAT_KY', PREFILL, broken)).toBe(false);
    expect(takeTaskPrefill('NHAT_KY', 'p1', broken)).toBeNull();
  });

  it('% vượt lấy số lệch lớn nhất máy chủ trả; đường SVG chỉ vẽ ngày có khối lượng (không vẽ "chưa có" thành 0)', () => {
    const d = day({ soDinhMuc: evaluation({ nhanCong: { thucTe: '1', dinhMuc: '1', lechPhanVan: 500, muc: 'XANH' }, may: [{ loaiMay: 'Cẩu', thucTe: '1', dinhMuc: '1', donViDinhMuc: 'GIO_MAY', lechPhanVan: 2500, muc: 'VANG', ghiChu: null }] }), mucHaoPhi: 'VANG' });
    expect(dayOverrun(d)).toEqual({ lechPhanVan: 2500, muc: 'VANG' });
    expect(dayOverrun(day({}))).toEqual({ lechPhanVan: null, muc: null });
    expect(dailyChartSeries([day({ ngay: '2026-11-21', khoiLuong: '8.0000' }), day({ ngay: '2026-11-20', khoiLuong: '10.0000' }), day({ ngay: '2026-11-20', dongBoqKey: 'k2', khoiLuong: '2.5000' }), day({ ngay: '2026-11-22' })])).toEqual({
      categories: ['2026-11-20', '2026-11-21'], quantity: [12.5, 8],
    });
  });
});

describe('M12-9: trang chi tiết công việc có thẻ', () => {
  it('đủ quyền: dải nút lập nhanh (không có thu chi), sáu thẻ; bấm nút ghi phần điền sẵn dự án – hạng mục – dòng BOQ', async () => {
    mockServer({ [COST_URL]: center() });
    view();
    const group = await screen.findByRole('group', { name: 'Lập nhanh từ công việc' });
    const links = within(group).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Lập nhật ký', 'Đề xuất vật tư', 'Phiếu xuất kho', 'Phiếu hoàn kho', 'Giao việc', 'Thẻ chấm công']);
    expect(links[0]).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
    expect(screen.queryByText(/thu chi/i)).toBeNull();
    const tabs = screen.getByRole('navigation', { name: 'Thẻ của công việc' });
    expect(within(tabs).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Thông tin', '#/du-an/p1/tien-do/s1/viec/t2/thong-tin'], ['Khối lượng', '#/du-an/p1/tien-do/s1/viec/t2/khoi-luong'], ['Dự trù', '#/du-an/p1/tien-do/s1/viec/t2/du-tru'],
      ['Thống kê theo ngày', '#/du-an/p1/tien-do/s1/viec/t2/thong-ke'], ['Chi phí', '#/du-an/p1/tien-do/s1/viec/t2/chi-phi'], ['Nhật ký', '#/du-an/p1/tien-do/s1/viec/t2/nhat-ky'],
    ]);
    expect(within(tabs).getByRole('link', { name: 'Thông tin' })).toHaveAttribute('aria-current', 'page');
    // Thẻ Thông tin giữ nội dung như M12-4.
    expect(screen.getByText('Kế hoạch').nextElementSibling).toHaveTextContent('02/11/2026 – 28/11/2026 (23 ngày làm việc)');
    fireEvent.click(within(group).getByRole('link', { name: 'Thẻ chấm công' }));
    expect(JSON.parse(sessionStorage.getItem(TASK_PREFILL_KEY)!)).toEqual({ ma: 'THE_CHAM_CONG', ...PREFILL });
  });

  it('A.7 số 1, 2 — thẻ Dự trù: thành tiền, tổng theo số máy chủ; dòng chưa có định mức ghi "chưa có", không hiện 0', async () => {
    mockServer({ [COST_URL]: center() });
    view('du-tru');
    const table = await screen.findByRole('table', { name: 'Dự trù của công việc' });
    const rows = within(table).getAllByRole('row');
    expect(rows[0]).toHaveTextContent('Đơn giá');
    expect(rows[1]).toHaveTextContent('BOQ-01');
    expect(rows[1]).toHaveTextContent('400');
    expect(rows[1]).toHaveTextContent('800.000.000 đ');
    expect(rows[1]).toHaveTextContent('Xi măng PCB40 (giả lập) 100 tấn');
    expect(rows[1]).toHaveTextContent('Cẩu bánh xích: 80 giờ');
    expect(rows[2]).toHaveTextContent('Chưa có định mức vật tư.');
    expect(rows[2]).toHaveTextContent('Chưa có định mức công – máy.');
    expect(rows[2]).toHaveTextContent('chưa có');
    expect(screen.getAllByText('Tổng thành tiền dự trù')[0].closest('.ui-so-lieu')).toHaveTextContent('800.000.000 đ');
  });

  it('A.7 số 2 — người không xem được đơn giá, không có CHI_PHI_XEM: không có cột tiền, không có thẻ Chi phí, chỉ nút đúng quyền', async () => {
    mockServer({ [COST_URL]: restricted() });
    view('du-tru');
    const table = await screen.findByRole('table', { name: 'Dự trù của công việc' });
    expect(within(table).getAllByRole('row')[0]).not.toHaveTextContent('Đơn giá');
    expect(within(table).getAllByRole('row')[0]).not.toHaveTextContent('Thành tiền');
    expect(screen.queryByText('Tổng thành tiền dự trù')).toBeNull();
    expect(document.body.textContent).not.toContain('800.000.000');
    expect(within(screen.getByRole('navigation', { name: 'Thẻ của công việc' })).queryByRole('link', { name: 'Chi phí' })).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Lập nhanh từ công việc' })).getAllByRole('link').map((a) => a.textContent)).toEqual(['Lập nhật ký', 'Thẻ chấm công']);
  });

  it('thẻ Chi phí mở thẳng bằng đường dẫn mà không có quyền: báo không có quyền, không có số tiền', async () => {
    mockServer({ [COST_URL]: restricted() });
    view('chi-phi');
    expect(await screen.findByText('Bạn không có quyền xem chi phí.')).toBeInTheDocument();
    expect(screen.queryByText('Tổng chi phí')).toBeNull();
  });

  it('A.7 số 1 — thẻ Thống kê theo ngày (máy tính): từng số đúng như máy chủ trả, ngày thiếu nguồn ghi "chưa có", % vượt tô màu, đường SVG', async () => {
    phone(false);
    mockServer({ [COST_URL]: center() });
    view('thong-ke');
    const table = await screen.findByRole('table', { name: 'Thống kê theo ngày' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    // Mới nhất trước.
    expect(rows[1]).toHaveTextContent('21/11/2026');
    expect(rows[1]).toHaveTextContent('BOQ-01');
    expect(within(rows[1]).getAllByText('chưa có').length).toBeGreaterThanOrEqual(4);
    expect(rows[1]).toHaveTextContent('Thiếu giờ công, giờ máy');
    expect(rows[2]).toHaveTextContent('20/11/2026');
    expect(rows[2]).toHaveTextContent('2,375');
    expect(rows[2]).toHaveTextContent('19');
    expect(rows[2]).toHaveTextContent('Cẩu bánh xích: 2 giờ');
    expect(rows[2]).toHaveTextContent('Xi măng PCB40 (giả lập) 2,5 tấn');
    expect(rows[2].querySelector('.ui-nhan-loi, [class*="loi"]')).not.toBeNull();
    expect(rows[2]).toHaveTextContent('+35,71%');
    expect(screen.getByText(/Vật tư xuất chỉ ghi hạng mục/)).toBeInTheDocument();
    expect(document.querySelector('svg')).not.toBeNull();
  });

  it('điện thoại 390px: bảng ngày thành thẻ gọn, không có bảng rộng; nút lập nhanh là lưới', async () => {
    phone(true);
    mockServer({ [COST_URL]: center() });
    view('thong-ke');
    const list = await screen.findByRole('list', { name: 'Thống kê theo ngày' });
    expect(screen.queryByRole('table', { name: 'Thống kê theo ngày' })).toBeNull();
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveClass('ui-the-gon');
    expect(cards[1]).toHaveTextContent('Khối lượng: 10 · Công: 2,375');
    expect(screen.getByRole('group', { name: 'Lập nhanh từ công việc' })).toHaveClass('ui-luoi-lam-nhanh');
  });

  it('thẻ Chi phí (CHI_PHI_XEM) và thẻ Nhật ký: số máy chủ trả, ghi rõ "theo hạng mục"; nhật ký bấm sang M2', async () => {
    mockServer({ [COST_URL]: center() });
    const first = view('chi-phi');
    expect(await screen.findByRole('table', { name: 'Chi phí theo dòng BOQ của công việc' })).toBeInTheDocument();
    expect(screen.getAllByText('Tổng chi phí')[0].closest('.ui-so-lieu')).toHaveTextContent('6.090.000 đ');
    expect(screen.getByText('Theo hạng mục, có thể gồm việc khác.')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Chi phí theo dòng BOQ của công việc' })).toHaveTextContent('Công tổ cọc (giả lập)');
    first.unmount();

    mockServer({ [COST_URL]: center() });
    view('nhat-ky');
    const table = await screen.findByRole('table', { name: 'Nhật ký liên quan' });
    expect(within(table).getByRole('link', { name: '20/11/2026' })).toHaveAttribute('href', '#/nhat-ky/nk1');
    expect(table).toHaveTextContent('Đã xác nhận');
  });

  it('công việc chưa gắn dòng BOQ: các thẻ ghi "chưa gắn dòng BOQ — gắn ở thẻ Khối lượng"', async () => {
    const note = 'Công việc chưa gắn dòng BOQ — gắn ở thẻ Khối lượng.';
    mockServer({ [COST_URL]: center({ chuaGanDongBoq: true, ghiChu: note, duTru: null, thongKeNgay: null, chiPhi: { theoDongBoq: null, theoHangMuc: null }, nhatKy: { tong: 0, dong: [] } }) });
    const first = view('du-tru');
    expect(await screen.findByText(note)).toBeInTheDocument();
    first.unmount();
    mockServer({ [COST_URL]: center({ chuaGanDongBoq: true, ghiChu: note, duTru: null, thongKeNgay: null }) });
    view('thong-ke');
    await waitFor(() => expect(screen.getByText(note)).toBeInTheDocument());
  });

  it('màn hình mới chỉ dùng bộ thành phần chung và biến thiết kế: không màu, cỡ chữ, khoảng cách viết thẳng', () => {
    for (const file of ['app/web/src/pages/ScheduleTaskCost.tsx', 'app/web/src/schedule/cost-center-model.ts']) {
      const code = readFileSync(join(process.cwd(), file), 'utf8');
      expect(code, file).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(|style=\{\{|font-size|px'/);
    }
  });
});

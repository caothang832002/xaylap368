// Issue #52 — 5 ca mở rộng do GPT kiểm thử độc lập (X01, X11, X14, X16 ở giao diện; X09 ở máy chủ:
// tests/server/tong-quan-ngay-xem-issue52.test.ts). Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { trendSeries } from '../../app/web/src/command/model';
import { buildMonthlyTrendChart, buildProjectStatusDonut, outputPlanByMonth } from '../../app/web/src/overview/dashboard-v2';
import { overviewFilterQuery, overviewHref, readOverviewFilters } from '../../app/web/src/overview/filter-url';
import type { Overview, OverviewProject } from '../../app/web/src/overview/model';
import { hiddenCostNote } from '../../app/web/src/pages/CommandCenterPage';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const NUM = {
  giaTriHopDong368: '40000000000', tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: '0', phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0,
  giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0, baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0,
};
const HIDDEN_MONEY = { daNghiemThu368: null, daXuatHoaDon368: null, daThu368: null, conPhaiThu368: null, phaiThuQuaHan368: null, conPhaiTra: null, phaiTraQuaHan: null, vuotDinhMucCanhBao: null, vuotDinhMucCanDuyet: null };
const project = (id: string, ma: string): OverviewProject => ({
  duAnId: id, ma, ten: `Dự án giả lập ${ma}`, coLienDanh: false, soHopDongGiaoThauBiChe: 0, ...NUM, ...HIDDEN_MONEY,
  tienDoThucTePhanVan: null, tienDoKeHoachPhanVan: null, tienDoChenhLechPhanVan: null, tienDoSoViecCham: null,
} as unknown as OverviewProject);
const ALL_HIDDEN = { daNghiemThu368: 2, daXuatHoaDon368: 2, daThu368: 2, conPhaiThu368: 2, phaiThuQuaHan368: 2, conPhaiTra: 2, phaiTraQuaHan: 2, vuotDinhMucCanhBao: 2, vuotDinhMucCanDuyet: 2 };
// Máy chủ thật trả tổng '0' cho số bị che ở mọi dự án, kèm soDuAnKhongCong — giao diện không được hiện 0 đ.
const OVERVIEW_NO_MONEY: Overview = {
  ngay: '2026-12-13T00:00:00.000Z', mocNhacBaoLanhNgay: [30], nhatKyChoXacNhanNgay: 3, duAn: [project('p1', 'GL-01'), project('p2', 'GL-02')],
  tong: { ...NUM, giaTriHopDong368: '80000000000', daNghiemThu368: '0', daXuatHoaDon368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', conPhaiTra: '0', phaiTraQuaHan: '0', vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0, soDuAnKhongCong: ALL_HIDDEN },
  ghiChu: [],
} as unknown as Overview;

// Phần bổ sung và danh mục giai đoạn: người xem không có quyền (403) — trang vẫn hiện bảng tổng quan.
const DENY = () => ({ status: 403, body: { message: 'Không có quyền (giả lập).' } });
const NO_EXTRA = { '/api/tong-quan/bo-sung': DENY, '/api/cau-hinh-khoi-tao-du-an': DENY, '/api/tong-quan/san-luong': DENY };

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('X01: không có quyền xem tiền thì bảng mở rộng ghi "không được xem", không hiện 0 đ', () => {
  it('các ô tiền của "Toàn bộ chỉ số và bảng số liệu theo từng dự án" hiện "không được xem"', async () => {
    mockServer({ '/api/tong-quan': OVERVIEW_NO_MONEY, ...NO_EXTRA });
    render(<OverviewPage tab="tien" />);
    const summary = await screen.findByText('Toàn bộ chỉ số và bảng số liệu theo từng dự án');
    fireEvent.click(summary);
    const block = summary.closest('details') as HTMLElement;
    await waitFor(() => expect(within(block).getAllByText('Đã thu', { selector: '.ui-so-lieu-nhan' }).length).toBeGreaterThan(0));
    for (const label of ['Đã nghiệm thu', 'Đã xuất hóa đơn', 'Đã thu', 'Phải thu đã quá hạn', 'Phải trả thầu phụ đã quá hạn', 'Xuất vật tư vượt định mức']) {
      const card = within(block).getByText(label, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
      expect(card.textContent, label).toContain('không được xem');
      expect(card.textContent, label).not.toMatch(/(^|\D)0 đ/);
    }
    // Số không bị che vẫn hiện bình thường.
    const contract = within(block).getByText('Giá trị hợp đồng phần 368', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(contract.textContent).toContain('80.000.000.000 đ');
    // Bảng từng dự án: ô bị che cũng ghi "không được xem".
    const table = within(block).getByRole('table', { name: /Tiền theo từng dự án|Số liệu tiền/ });
    expect(within(table).getAllByText('không được xem').length).toBeGreaterThan(0);
  });
});

describe('X11: tuần có chi phí bị che để trống trên biểu đồ, không quy thành 0', () => {
  const trend = (...chup: object[]) => trendSeries({ ngay: '2026-12-13', soTuan: 8, chup } as never);
  const cost = (ngayChup: string, extra: object) => ({ ngayChup, loai: 'CHI_PHI', biChe: false, muc: null, ...extra });
  it('tuần mọi ô chi phí bị che: trống (null); tuần có ô thấy mà không nguy cơ: 0', () => {
    const s = trend(cost('2026-11-30', { biChe: true }), cost('2026-12-07', { biChe: false }));
    expect(s.chiPhiNguyCo.at(-2)).toBeNull();
    expect(s.chiPhiNguyCo.at(-1)).toBe(0);
    expect(s.chiPhiBiChe.at(-2)).toBe(1);
  });
  it('tuần chỉ có bản chụp tiến độ: đường chi phí trống ở tuần đó', () => {
    const s = trend({ ngayChup: '2026-11-30', loai: 'TIEN_DO', biChe: false, muc: 'DO' }, cost('2026-12-07', { muc: 'VANG' }));
    expect(s.chiPhiNguyCo.at(-2)).toBeNull();
    expect(s.chiPhiNguyCo.at(-1)).toBe(1);
  });
  it('có ô bị che thì Điều hành ghi rõ, không để chỗ trống bị hiểu là 0', () => {
    expect(hiddenCostNote(trend(cost('2026-12-07', { biChe: true })))).toMatch(/không được xem chi phí/);
    expect(hiddenCostNote(trend(cost('2026-11-30', { biChe: true }), cost('2026-12-07', { muc: 'DO' })))).toMatch(/1 tuần có ô chi phí bạn không được xem/);
    expect(hiddenCostNote(trend(cost('2026-12-07', { muc: 'DO' })))).toBeNull();
  });
});

describe('X14: kế hoạch sản lượng theo đúng bộ lọc vùng, đội', () => {
  const plan = {
    nam: 2026,
    thang: [{ thang: 12, keHoach368: '900', mucTieu: null, chenhLech: null }],
    duAn: [
      { duAnId: 'p1', thang: [{ thang: 12, giaTri368: '600' }] },
      { duAnId: 'p2', thang: [{ thang: 12, giaTri368: '300' }] },
    ],
  };
  it('cộng kế hoạch của đúng các dự án đang xem', () => {
    expect(outputPlanByMonth(plan, new Set(['p2']))).toEqual({ byMonth: new Map([[12, '300']]), phamVi: 'theo-du-an-dang-xem' });
    expect(outputPlanByMonth(plan, new Set(['p1', 'p2'])).byMonth.get(12)).toBe('900');
    expect(outputPlanByMonth(plan, new Set()).byMonth.size).toBe(0);
  });
  it('báo cáo kế hoạch không có dòng từng dự án thì dùng tổng công ty và ghi rõ phạm vi toàn công ty', () => {
    const { duAn: _drop, ...old } = plan;
    expect(outputPlanByMonth(old, new Set(['p2']))).toEqual({ byMonth: new Map([[12, '900']]), phamVi: 'toan-cong-ty' });
    const supplement = { thang: '2026-12', oSo: { sanLuongThucHienThang: '0', sanLuongNghiemThuThang: '0' }, dongTien: { thucTe: [{ thang: '2026-12', thu: '1', chi: '1', thuan: '0' }] } };
    const chart = buildMonthlyTrendChart(supplement as never, old, null, new Set(['p2']))!;
    expect(chart.planScope).toBe('toan-cong-ty');
    expect(chart.series[0]!.label).toContain('toàn công ty');
  });
  it('biểu đồ tháng dùng kế hoạch đã lọc', () => {
    const supplement = { thang: '2026-12', oSo: { sanLuongThucHienThang: '0', sanLuongNghiemThuThang: '0' }, dongTien: { thucTe: [{ thang: '2026-12', thu: '1', chi: '1', thuan: '0' }] } };
    const chart = buildMonthlyTrendChart(supplement as never, plan, null, new Set(['p2']))!;
    expect(chart.planScope).toBe('theo-du-an-dang-xem');
    expect((chart.series[0]!.points[0] as { value: string }).value).toBe('300');
  });
});

describe('X16: bấm đèn đỏ giữ nguyên bộ lọc vùng, đội, giai đoạn', () => {
  const f = { phase: 'THI_CONG', unit: { khuVucId: 'kv-bac', doiId: 'doi-2' } };
  it('bộ lọc ghi lên địa chỉ và đọc lại đúng; giá trị lạ bị bỏ qua', () => {
    expect(overviewFilterQuery(f)).toBe('?giaiDoan=THI_CONG&khuVucId=kv-bac&doiId=doi-2');
    expect(overviewHref('thi-cong', f)).toBe('#/tong-quan/thi-cong?giaiDoan=THI_CONG&khuVucId=kv-bac&doiId=doi-2');
    expect(readOverviewFilters('#/tong-quan/thi-cong?giaiDoan=THI_CONG&khuVucId=kv-bac&doiId=doi-2')).toEqual(f);
    expect(readOverviewFilters('#/tong-quan?khuVucId=<script>')).toEqual({ phase: '', unit: { khuVucId: '', doiId: '' } });
  });
  it('bộ định tuyến hiểu địa chỉ Tổng quan có bộ lọc', () => {
    expect(parseRoute('#/tong-quan/thi-cong?khuVucId=kv-bac')).toEqual({ page: 'tong-quan', tab: 'thi-cong' });
    expect(parseRoute('#/tong-quan?khuVucId=kv-bac')).toEqual({ page: 'tong-quan', tab: 'tien' });
    expect(parseRoute('#/tong-quan/vat-tu')).toEqual({ page: 'tong-quan', tab: 'vat-tu' });
  });
  it('đèn đỏ "Chậm hoặc vượt" trên vành khuyên dẫn sang thẻ Thi công kèm bộ lọc', () => {
    const p = { ...project('p1', 'GL-01'), den: { tong: { mau: 'DO', lyDo: [] } } } as unknown as OverviewProject;
    const donut = buildProjectStatusDonut([p], null, [], overviewHref('thi-cong', f));
    const red = donut.segments.find((s) => s.label === 'Chậm hoặc vượt')!;
    expect(red.href).toBe('#/tong-quan/thi-cong?giaiDoan=THI_CONG&khuVucId=kv-bac&doiId=doi-2');
  });
  it('mở Tổng quan từ địa chỉ có bộ lọc: gửi đúng bộ lọc lên máy chủ, đổi thẻ vẫn giữ trên địa chỉ', async () => {
    window.location.hash = '#/tong-quan?giaiDoan=THI_CONG&khuVucId=kv-bac&doiId=doi-2';
    const s = mockServer({ '/api/tong-quan': OVERVIEW_NO_MONEY, ...NO_EXTRA });
    const view = render(<OverviewPage tab="tien" />);
    await waitFor(() => expect(s.calls.some((c) => c.url.startsWith('/api/tong-quan?'))).toBe(true));
    const call = s.calls.find((c) => c.url.startsWith('/api/tong-quan?'))!.url;
    expect(call).toContain('giaiDoan=THI_CONG');
    expect(call).toContain('khuVucId=kv-bac');
    expect(call).toContain('doiId=doi-2');
    // Đổi sang thẻ Thi công (như bấm đèn đỏ): địa chỉ vẫn mang bộ lọc.
    window.history.replaceState(null, '', '#/tong-quan/thi-cong');
    view.rerender(<OverviewPage tab="thi-cong" />);
    await waitFor(() => expect(window.location.hash).toBe('#/tong-quan/thi-cong?giaiDoan=THI_CONG&khuVucId=kv-bac&doiId=doi-2'));
  });
});

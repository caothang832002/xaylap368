// Issue #52 (GD-17 · Điều hành và Tổng quan): 42 ca của kịch bản qa-368.mjs chuyển sang Vitest với import trực tiếp.
// Mục 03 (ngày xem) kiểm ở máy chủ: tests/server/tong-quan-ngay-xem-issue52.test.ts.
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setToken } from '../../app/web/src/api';
import { ExecutiveSummary, lagText, laggingProjects, moneyTiles, pendingTile, safetyNote, safetyScope, scheduleAlerts } from '../../app/web/src/command/ExecutiveSummary';
import { trendSeries } from '../../app/web/src/command/model';
import { formatMoney, formatRateBp } from '../../app/web/src/format';
import { completedMonthCashSpark, completedMonthCashTrend, overheadNote } from '../../app/web/src/overview/OverviewHeadline';
import { buildDueTaskItems, buildInvestorDebtBars, buildMonthlyTrendChart } from '../../app/web/src/overview/dashboard-v2';
import { hiddenNote, partialNote, sameScope, totalScope, visibleTotal, type Overview, type OverviewProject } from '../../app/web/src/overview/model';
import { loadProjectHealth, resetProjectHealthCache } from '../../app/web/src/projects/health-model';

const M = 1_000_000;
type Tong = Overview['tong'];
/** Dòng tổng như máy chủ trả: số đã cộng các dự án được xem, kèm số dự án không cộng được theo từng chỉ tiêu. */
const tong = (values: Partial<Record<string, string | number>>, hidden: Record<string, number> = {}): Tong =>
  ({ giaTriHopDong368: '0', daNghiemThu368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', ...values, soDuAnKhongCong: hidden }) as unknown as Tong;
const projects = (n: number) => Array.from({ length: n }, (_, i) => ({ duAnId: `P${i}`, ma: `P${i}` })) as unknown as OverviewProject[];
const MONEY = ['giaTriHopDong368', 'daNghiemThu368', 'daThu368', 'conPhaiThu368', 'phaiThuQuaHan368'];
const allHidden = (n: number) => Object.fromEntries(MONEY.map((k) => [k, n]));

afterEach(() => {
  vi.restoreAllMocks();
  resetProjectHealthCache();
  setToken(null);
});

describe('Issue #52 mục 01: phạm vi được xem tiền và an toàn', () => {
  const visible = { tong: tong({ daThu368: String(300 * M) }), duAn: projects(2) };
  const zero = { tong: tong({}), duAn: projects(2) };
  const none = { tong: tong({}, allHidden(2)), duAn: projects(2) };
  const partial = { tong: tong({ daThu368: String(100 * M), phaiThuQuaHan368: '0' }, { daThu368: 1, conPhaiThu368: 1, phaiThuQuaHan368: 1 }), duAn: projects(2) };

  it('01a, 01b: đủ quyền hiện số thật, kể cả 0', () => {
    expect(moneyTiles(visible).collected).toMatchObject({ text: '300 triệu' });
    expect(moneyTiles(visible).collected.note).toBeUndefined();
    expect(moneyTiles(zero).collected.text).toBe('0 đ');
  });

  it('01d: thiếu quyền ở mọi dự án thì "không được xem", không hiện 0', () => {
    expect(totalScope(none.tong, 'daThu368', 2)).toEqual({ kind: 'AN_HET' });
    expect(visibleTotal(none.tong, 'daThu368', 2)).toBeNull();
    expect(moneyTiles(none).collected.text).toBe('không được xem');
    expect(moneyTiles(none).overdue.text).toBe('không được xem');
  });

  it('01e: thiếu quyền một phần thì hiện số đã cộng kèm "Đã cộng 1/2 dự án"', () => {
    const t = moneyTiles(partial).collected;
    expect(t.text).toBe('100 triệu');
    expect(t.note).toBe('Đã cộng 1/2 dự án');
    expect(partialNote(partial.tong, 'giaTriHopDong368', 2)).toBeNull();
  });

  it('01f, 01g: ghi chú ô "Phải thu đã quá hạn" phân biệt ẩn hết, thiếu một phần và 0 thật', () => {
    expect(overheadNote(none.tong, 2)).toBe('không được xem');
    expect(overheadNote(zero.tong, 2)).toBe('không có khoản quá hạn');
    expect(overheadNote(partial.tong, 2)).toBe('Đã cộng 1/2 dự án · không có khoản quá hạn ở các dự án đã cộng');
    const half = tong({ phaiThuQuaHan368: String(20 * M), conPhaiThu368: String(80 * M) });
    expect(overheadNote(half, 2)).toBe('25% số còn phải thu');
  });

  it('chỉ hiện tỷ lệ khi tử và mẫu cùng phạm vi', () => {
    const t = tong({ phaiThuQuaHan368: String(20 * M), conPhaiThu368: String(80 * M) }, { conPhaiThu368: 1 });
    expect(sameScope(t, 'phaiThuQuaHan368', 'conPhaiThu368')).toBe(false);
    expect(overheadNote(t, 2)).toBe('theo hạn từng kỳ thanh toán');
  });

  it('01h: ghi chú của bảng chi tiết giữ nguyên', () => {
    expect(hiddenNote(partial.tong, 'daThu368')).toBe('chưa gồm 1 dự án bạn không được xem số này');
  });

  const marker = (ma: string, v: number, mau: string, safe: string | null) =>
    ({ duAnId: ma, ma, tienDoChenhLechPhanVan: v, den: { tong: { mau, lyDo: [] }, tienDo: { mau, lyDo: [] }, tien: null, chatLuong: null, anToan: safe ? { mau: safe, lyDo: [] } : null } }) as unknown as OverviewProject;
  const list = [marker('A', -800, 'VANG', 'XANH'), marker('B', -1000, 'DO', 'DO'), marker('C', -1600, 'DO', 'VANG'), marker('D', -100, 'XANH', null)];

  it('01i, 01j, 01k: ô An toàn có phạm vi', () => {
    expect(safetyScope([list[3]!])).toBeNull();
    expect(safetyScope(list.slice(0, 3))).toEqual({ canhBao: 2, xemDuoc: 3, tong: 3 });
    expect(safetyNote(safetyScope(list.slice(0, 3)))).toBeUndefined();
    const half = safetyScope([list[0]!, list[3]!]);
    expect(half).toEqual({ canhBao: 0, xemDuoc: 1, tong: 2 });
    expect(`${half!.canhBao} ${safetyNote(half)}`).toBe('0 trong 1/2 dự án có dữ liệu');
  });

  it('08e: đèn đỏ trước vàng, không lấy xanh', () => {
    expect(scheduleAlerts(list).map((x) => x.ma)).toEqual(['C', 'B', 'A']);
  });
});

describe('Issue #52 mục 02: công nợ và nhắc hạn theo đúng tập dự án đang lọc', () => {
  const debt = { dong: ['A', 'B'].map((k, i) => ({ loaiCongNo: 'PHAI_THU', duAnId: k, doiTac: k, conLai368: String((i ? 900 : 100) * M), quaHan368: '0' })) };
  const board = { muc: [{ id: 'B1', loai: 'BAO_LANH', duAnId: 'B', moTa: 'Việc B', muc: { kind: 'QUA_HAN' }, hetHan: '2026-12-01' }, { id: 'C1', loai: 'BAO_LANH', duAnId: null, moTa: 'Việc chung', muc: { kind: 'SAP_DEN' }, hetHan: '2026-12-20' }] };
  // Cùng phép lấy tập dự án như OverviewDashboardV2: luôn là các dự án của bảng tổng quan đã lọc.
  const ids = (duAn: { duAnId: string }[]) => new Set(duAn.map((p) => p.duAnId));
  const A = [{ duAnId: 'A', ma: 'A' }] as unknown as OverviewProject[];

  it('02a, 02d: chỉ vùng A thì chỉ công nợ A (có hay không chọn giai đoạn)', () => {
    expect(buildInvestorDebtBars(debt as never, ids(A)).map((x) => [x.label, x.value])).toEqual([['A', String(100 * M)]]);
  });
  it('02b: vùng không có dự án nào thì không hiện công nợ (tập rỗng không thành "tất cả")', () => {
    expect(buildInvestorDebtBars(debt as never, ids([]))).toEqual([]);
  });
  it('02c, 02e: nhắc hạn của B bị loại khi chọn vùng A; việc chung giữ lại và có nhãn riêng', () => {
    const items = buildDueTaskItems(board as never, A, ids(A), new Set());
    expect(items.map((x) => x.title)).not.toContain('Việc B');
    expect(items).toHaveLength(1);
    expect(items[0]!.meta).toContain('Việc chung');
  });
});

describe('Issue #52 mục 09: ô Chờ tôi duyệt cùng số với hộp duyệt', () => {
  it('lấy `tong` của GET /cho-toi-duyet; phân biệt đang tải, lỗi, không có quyền và 0', () => {
    expect(pendingTile({ loading: true, data: null })).toEqual({ value: '…' });
    expect(pendingTile({ loading: false, error: 'Lỗi máy chủ (500)', data: null })).toEqual({ value: '—', note: 'chưa tải được, mở trang để xem' });
    expect(pendingTile({ loading: false, data: { khongCoQuyen: true } })).toEqual({ value: 'không được xem' });
    expect(pendingTile({ loading: false, data: { tong: 0 } })).toEqual({ value: 0 });
    expect(pendingTile({ loading: false, data: { tong: 1 } })).toEqual({ value: 1 });
  });

  it('09b: 1 chứng từ chờ duyệt và 3 việc khác ở Hôm nay — ô hiện 1, không gọi /hom-nay', async () => {
    const overview = { ngay: '2026-12-13', duAn: projects(1), tong: tong({}), ghiChu: [] };
    const get = vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
      if (path === '/tong-quan') return overview as never;
      if (path === '/cho-toi-duyet') return { tong: 1, cacLoai: [], muc: [] } as never;
      if (path === '/hom-nay') return { kpi: { choToiXuLy: 4 } } as never;
      throw new Error(`không mong đợi ${path}`);
    });
    render(<ExecutiveSummary />);
    const tile = await screen.findByText('Chờ tôi duyệt');
    await waitFor(() => expect(tile.parentElement!.querySelector('strong')!.textContent).toBe('1'));
    expect(tile.closest('a')!.getAttribute('href')).toBe('#/cho-toi-duyet');
    expect(get.mock.calls.map((c) => c[0])).not.toContain('/hom-nay');
  });
});

describe('Issue #52 mục 04: đèn dự án theo phiên đăng nhập', () => {
  it('04a–04d: cùng phiên dùng lại; đổi phiên (đăng nhập người khác, đăng xuất) thì lấy lại ngay', async () => {
    let color = 'DO';
    const get = vi.spyOn(api, 'get').mockImplementation(async () => ({ duAn: [{ duAnId: 'X', den: { tong: { mau: color } } }] }) as never);
    const mau = async (at: number) => (await loadProjectHealth(at)).duAn[0]!.den.tong.mau;
    setToken('phien-a');
    expect(await mau(0)).toBe('DO');
    expect(await mau(1)).toBe('DO');
    expect(get).toHaveBeenCalledTimes(1);
    color = 'XANH';
    setToken('phien-b');
    expect(await mau(10_000)).toBe('XANH');
    color = 'DO';
    setToken(null);
    expect(await mau(11_000)).toBe('DO');
    expect(get).toHaveBeenCalledTimes(3);
  });
});

describe('Issue #52 mục 05: kỳ so sánh tiền thu và tháng thiếu kế hoạch', () => {
  const cash = [100, 120, 30].map((v, i) => ({ thang: `2026-${i + 10}`, thu: String(v * M), chi: '0', thuan: String(v * M), luyKe: '0' }));
  it('05a, 05c: đầu trang so hai tháng trọn, bỏ tháng 12 dở', () => {
    expect(completedMonthCashTrend(cash, '2026-12-13')!.text).toBe('Tháng 11/26: +20% so tháng 10/26');
    expect(completedMonthCashSpark(cash, '2026-12-13')).toEqual([100, 120]);
  });
  it('05b: bảng mở rộng dùng cùng hàm, cùng kỳ với đầu trang', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const page = readFileSync(resolve(__dirname, '../../app/web/src/pages/OverviewPage.tsx'), 'utf8');
    expect(page).toContain('const cashInTrend = completedMonthCashTrend(supplement?.dongTien?.thucTe, o.ngay);');
  });
  it('05d: tháng ngoài năm của nguồn kế hoạch là trống (null), không vẽ 0; tháng trong năm không có dòng là 0', () => {
    const supplement = { thang: '2026-01', oSo: { sanLuongThucHienThang: '0', sanLuongNghiemThuThang: '0' }, dongTien: { thucTe: ['2025-12', '2026-01', '2026-02'].map((thang) => ({ thang, thu: '0', chi: '0', thuan: '0' })) } };
    const graph = buildMonthlyTrendChart(supplement as never, { nam: 2026, thang: [{ thang: 1, keHoach368: '250000000' }] } as never, null)!;
    expect(graph.series[0]!.points.map((p) => (p as { value: unknown }).value)).toEqual([null, '250000000', '0']);
  });
});

describe('Issue #52 mục 06: biểu đồ dự báo 8 tuần', () => {
  const snap = { ngayChup: '2026-12-07', loai: 'CHI_PHI', biChe: true, muc: null };
  const trend = (...chup: object[]) => trendSeries({ ngay: '2026-12-13', soTuan: 8, chup } as never);
  it('06a: mọi ô chi phí bị che thì không bật đường chi phí', () => {
    expect(trend(snap).coChiPhi).toBe(false);
  });
  it('06b: một ô thấy, một ô bị che: đếm ô thấy', () => {
    const s = trend(snap, { ...snap, biChe: false, muc: 'DO' });
    expect(s.coChiPhi).toBe(true);
    expect(s.chiPhiNguyCo.at(-1)).toBe(1);
  });
  it('06c: tuần chưa có bản chụp là trống; tuần đã chụp mà không có cảnh báo là 0', () => {
    const s = trend({ ...snap, loai: 'TIEN_DO', biChe: false, muc: 'DO' });
    expect(s.tienDoDo.at(-2)).toBeNull();
    expect(s.tienDoDo.at(-1)).toBe(1);
    expect(s.tienDoVang.at(-1)).toBe(0);
  });
});

describe('Issue #52 mục 07, 08: định dạng tỷ lệ, lệch tiến độ, số tiền lớn', () => {
  it('07a–07e: formatRateBp tách dấu một lần', () => {
    expect([-2149, -5, -1400, 5, null].map((v) => formatRateBp(v))).toEqual(['-21,49%', '-0,05%', '-14%', '0,05%', '—']);
    expect(formatRateBp(0)).toBe('0%');
  });
  it('08a–08c: lệch âm, sắp xếp, số nguyên lớn', () => {
    expect(lagText(-2149)).toBe('−21,49 điểm %');
    expect(laggingProjects([-300, null, -2149, 0, 250, undefined].map((tienDoChenhLechPhanVan) => ({ tienDoChenhLechPhanVan })) as never).map((p) => p.tienDoChenhLechPhanVan)).toEqual([-2149, -300]);
    expect(formatMoney('9007199254740993')).toBe('9.007.199.254.740.993');
  });
});

// GD-7 (docs/60 mục 15; docs/46 TQ-1; docs/58 mục D): hàm thuần chuyển đổi dữ liệu từ các API đọc đã có sang
// dữ liệu hiển thị cho Giao diện 2.0 của Tổng quan lãnh đạo:
// - Hàng thẻ chỉ số (xu hướng theo nghĩa từ chuỗi tháng thực tế)
// - Phễu cơ hội dự thầu → nộp → trúng → ký (GET /dau-thau/co-hoi)
// - Đường giá trị thực hiện / kế hoạch và tiền thu theo tháng (GET /tong-quan/bo-sung, GET /san-luong/cong-ty)
// - Vành khuyên dự án theo trạng thái / giai đoạn (GET /tong-quan, GET /du-an, GET /cau-hinh-khoi-tao-du-an)
// - Cột ngang công nợ phải thu theo chủ đầu tư (GET /cong-no)
// - Bảng dự án cập nhật gần đây (GET /tong-quan, GET /du-an, GET /tong-quan/bo-sung)
// - Việc sắp đến hạn (GET /nhac-han)
//
// Nguyên tắc: mọi số tiền dùng số nguyên đồng (BigInt), KHÔNG tự tính lại công thức nghiệp vụ của máy chủ;
// chỉ gộp/lọc trình bày từ bản ghi máy chủ trả và tôn trọng che trường theo quyền.
import type { BidSummary } from '../bidding/model';
import type {
  AreaLineSeries,
  ChartColor,
  DonutSegment,
  DueTaskItem,
  FunnelStage,
  HorizontalBarItem,
  KpiTrend,
  Tone,
} from '../components/ui';
import { formatCompactMoney, formatFullMoney, HEALTH_SYMBOL, toBigIntValue, type HealthCount } from '../components/ui';
import { receivablesHref } from './filter-url';
import { kindLabel, sourcePath as reminderSourcePath, type Board as ReminderBoard } from '../reminders/model';
import { href } from '../router';
import { needsAttention, type OverviewProject, type ProvinceRanking } from './model';
import { diaryStatusLabel, diaryStatusTone, monthLabel, type CashMonthView, type DiaryProjectRow, type OverviewSupplement } from './supplement-view';

export interface ProjectListItem {
  id: string;
  code: string;
  name: string;
  phaseCode?: string | null;
  createdAt?: string | null;
  investor?: { id?: string; name: string } | null;
}

export interface PhaseCatalogItem {
  ma: string;
  ten: string;
}

export interface CompanyDebtRow {
  hopDongId: string;
  soHopDong: string;
  duAnId: string;
  loaiCongNo: 'PHAI_THU' | 'PHAI_TRA';
  doiTac: string | null;
  laLienDanh: boolean;
  conLai368: string;
  quaHan368: string;
}

export interface CompanyDebtReport {
  ngay: string;
  dong: CompanyDebtRow[];
  soHopDongBiChe?: number;
}

export interface CompanyOutputPlanReport {
  nam: number;
  thang: { thang: number; keHoach368: string; mucTieu: string | null; chenhLech: string | null }[];
  /** Kế hoạch từng dự án (phần 368, theo tháng) — để cộng lại đúng tập dự án đang lọc (Issue #52 X14). */
  duAn?: { duAnId: string; thang: { thang: number; giaTri368: string }[] }[];
}

/**
 * Issue #52 X14: kế hoạch sản lượng theo đúng tập dự án đang xem (bộ lọc vùng, đội, giai đoạn). Cộng từ dòng từng dự án của
 * báo cáo kế hoạch; báo cáo không có dòng từng dự án (máy chủ cũ) thì dùng tổng công ty và ghi rõ phạm vi.
 */
export function outputPlanByMonth(outputPlan: CompanyOutputPlanReport, projectIds: ReadonlySet<string> | null): { byMonth: Map<number, string>; phamVi: 'theo-du-an-dang-xem' | 'toan-cong-ty' } {
  const byMonth = new Map<number, string>();
  if (projectIds && Array.isArray(outputPlan.duAn)) {
    const sum = new Map<number, bigint>();
    for (const row of outputPlan.duAn) {
      if (!projectIds.has(row.duAnId)) continue;
      for (const m of row.thang) sum.set(m.thang, (sum.get(m.thang) ?? 0n) + toBigIntValue(m.giaTri368));
    }
    for (const [m, v] of sum) byMonth.set(m, v.toString());
    return { byMonth, phamVi: 'theo-du-an-dang-xem' };
  }
  for (const row of outputPlan.thang) byMonth.set(row.thang, row.keHoach368);
  return { byMonth, phamVi: 'toan-cong-ty' };
}

export interface RecentProjectRow {
  duAnId: string;
  ma: string;
  ten: string;
  chuDauTu: string | null;
  giaiDoanMa: string | null;
  giaiDoanTen: string;
  giaiDoanTone: Tone;
  canChuY: boolean;
  giaTriHopDong368: string;
  tienDoThucTePhanVan: number | null;
  nhatKyNgay: string | null;
  nhatKyTrangThai: string | null;
  nhatKyNhan: string | null;
  nhatKyTone: Tone;
}

export interface MonthlyChartModel {
  categories: string[];
  series: AreaLineSeries[];
  hasOutputPlan: boolean;
  /** Issue #52 X14: phạm vi của đường kế hoạch sản lượng (null khi chưa tải báo cáo kế hoạch). */
  planScope: 'theo-du-an-dang-xem' | 'toan-cong-ty' | null;
  currentMonthOutput: string | null;
  currentMonthAccepted: string | null;
  currentMonthLabel: string | null;
}

/**
 * Tính dòng xu hướng so sánh tháng gần nhất với tháng trước đó trên chuỗi dòng tiền thực tế (số nguyên đồng).
 * Màu sắc theo NGHĨA qua `polarity` (thu tiền tăng = xanh, chi/quá hạn tăng = đỏ).
 */
export function buildMonthlyCashTrend(
  actual: readonly CashMonthView[] | undefined | null,
  field: 'thu' | 'chi',
): KpiTrend | undefined {
  if (!actual || actual.length < 2) return undefined;
  const current = actual[actual.length - 1]!;
  const previous = actual[actual.length - 2]!;
  const curVal = toBigIntValue(current[field]);
  const prevVal = toBigIntValue(previous[field]);
  const diff = curVal - prevVal;
  const polarity = field === 'thu' ? 'higherIsBetter' : 'lowerIsBetter';
  if (diff === 0n) {
    return { direction: 'flat', text: `Bằng tháng ${monthLabel(previous.thang)}`, polarity };
  }
  const direction = diff > 0n ? 'up' : 'down';
  const absDiff = diff < 0n ? -diff : diff;
  const sign = diff > 0n ? '+' : '−';
  if (prevVal > 0n) {
    const pctTenths = (absDiff * 1000n + prevVal / 2n) / prevVal;
    const whole = pctTenths / 10n;
    const dec = pctTenths % 10n;
    const pctText = dec === 0n ? `${whole}%` : `${whole},${dec}%`;
    return { direction, text: `${sign}${pctText} so tháng ${monthLabel(previous.thang)}`, polarity };
  }
  return {
    direction,
    text: `${sign}${formatCompactMoney(absDiff)} so tháng ${monthLabel(previous.thang)}`,
    polarity,
  };
}

const SUBMITTED_BID_STATUSES = new Set(['DA_NOP', 'TRUNG', 'TRUOT']);

function sumBidAmounts(rows: readonly BidSummary[]): string | undefined {
  let hasAny = false;
  let total = 0n;
  for (const row of rows) {
    const raw = row.giaTrung ?? row.giaGoiThau;
    if (raw !== null && raw !== undefined) {
      hasAny = true;
      total += toBigIntValue(raw);
    }
  }
  return hasAny ? total.toString() : undefined;
}

/**
 * Phễu cơ hội dự thầu → đã nộp → trúng thầu → đã chuyển dự án (ký hợp đồng).
 * Mỗi tầng là tập con tích lũy của tầng trước (bỏ gói đã hủy) để tỷ lệ chuyển đổi phản ánh đúng tiến trình dự thầu.
 */
export function buildBidFunnelStages(bids: readonly BidSummary[]): FunnelStage[] {
  const active = bids.filter((b) => b.trangThai !== 'HUY');
  if (active.length === 0) return [];
  const submitted = active.filter((b) => SUBMITTED_BID_STATUSES.has(b.trangThai));
  const won = active.filter((b) => b.trangThai === 'TRUNG');
  const converted = won.filter((b) => Boolean(b.duAnId));
  const convertedHref = converted.length === 1 && converted[0]?.duAnId ? href(`du-an/${converted[0].duAnId}`) : href('dau-thau');

  return [
    {
      key: 'co-hoi',
      label: 'Cơ hội dự thầu',
      value: active.length,
      amount: sumBidAmounts(active),
      color: 0,
      href: href('dau-thau'),
    },
    {
      key: 'da-nop',
      label: 'Đã nộp hồ sơ',
      value: submitted.length,
      amount: sumBidAmounts(submitted),
      color: 3,
      href: href('dau-thau'),
    },
    {
      key: 'trung',
      label: 'Trúng thầu',
      value: won.length,
      amount: sumBidAmounts(won),
      color: 'cho',
      href: href('dau-thau'),
    },
    {
      key: 'da-ky',
      label: 'Chuyển dự án / ký',
      value: converted.length,
      amount: sumBidAmounts(converted),
      color: 'dat',
      href: convertedHref,
    },
  ];
}

/**
 * Biểu đồ đường–vùng theo tháng từ dòng tiền thực tế 12 tháng (tong-quan/bo-sung) và kế hoạch sản lượng (san-luong/cong-ty).
 * Khi không có quyền xem dòng tiền (`supplement.dongTien === null`), trả null để màn hình hiện "không được xem".
 */
export function buildMonthlyTrendChart(
  supplement: OverviewSupplement | null,
  outputPlan: CompanyOutputPlanReport | null,
  singleProjectId: string | null,
  projectIds: ReadonlySet<string> | null = null,
): MonthlyChartModel | null {
  if (!supplement || supplement.dongTien === null) return null;
  const actual = supplement.dongTien.thucTe;
  const categories = actual.map((m) => monthLabel(m.thang));
  const cashHref = singleProjectId ? href(`du-an/${singleProjectId}/dong-tien/thu-chi`) : href('tong-quan');
  const outputHref = singleProjectId ? href(`du-an/${singleProjectId}/san-luong`) : href('tong-quan');

  const planByMonth = new Map<string, string>();
  let planScope: MonthlyChartModel['planScope'] = null;
  if (outputPlan && Array.isArray(outputPlan.thang)) {
    const plan = outputPlanByMonth(outputPlan, projectIds);
    planScope = plan.phamVi;
    for (const [month, value] of plan.byMonth) planByMonth.set(`${outputPlan.nam}-${String(month).padStart(2, '0')}`, value);
  }

  // Issue #52 mục 05d: tháng ngoài năm của nguồn kế hoạch (chưa tải) là null — đường ngắt, không vẽ 0; tháng trong năm đã tải mà
  // không có dòng mới là kế hoạch 0.
  const planYear = outputPlan && Array.isArray(outputPlan.thang) ? String(outputPlan.nam) : null;
  const planPoints: (string | null)[] = actual.map((m) => planByMonth.get(m.thang) ?? (planYear !== null && m.thang.startsWith(`${planYear}-`) ? '0' : null));
  const hasOutputPlan = planPoints.some((v) => v !== null && toBigIntValue(v) > 0n);

  const series: AreaLineSeries[] = [
    ...(hasOutputPlan
      ? [
          {
            key: 'ke-hoach-san-luong',
            label: planScope === 'toan-cong-ty' ? 'Kế hoạch sản lượng 368 (toàn công ty)' : 'Kế hoạch sản lượng 368',
            color: 'chinh' as ChartColor,
            area: true,
            href: outputHref,
            points: actual.map((m, idx) => ({
              value: planPoints[idx]!,
              href: outputHref,
              note: m.thang === supplement.thang ? `Thực hiện tháng này: ${formatCompactMoney(supplement.oSo.sanLuongThucHienThang)}` : undefined,
            })),
          },
        ]
      : []),
    {
      key: 'tien-thu',
      label: 'Tiền đã thu',
      color: 'dat',
      area: true,
      href: cashHref,
      points: actual.map((m) => ({
        value: m.thu,
        href: cashHref,
        note: `Thuần: ${formatFullMoney(m.thuan)}`,
      })),
    },
    {
      key: 'tien-chi',
      label: 'Tiền đã chi',
      color: hasOutputPlan ? 'cho' : 'chinh',
      area: !hasOutputPlan,
      dashed: hasOutputPlan,
      href: cashHref,
      points: actual.map((m) => ({
        value: m.chi,
        href: cashHref,
      })),
    },
  ];

  return {
    categories,
    series,
    hasOutputPlan,
    planScope,
    currentMonthOutput: supplement.oSo.sanLuongThucHienThang,
    currentMonthAccepted: supplement.oSo.sanLuongNghiemThuThang,
    currentMonthLabel: monthLabel(supplement.thang),
  };
}

function phaseChartColor(code: string | null | undefined, index: number): ChartColor {
  if (code === 'THI_CONG') return 'dat';
  if (code === 'CHUAN_BI') return 'chinh';
  if (code === 'BAO_HANH') return 'cho';
  if (code === 'DA_DONG' || !code) return 'nhap';
  return (index % 8) as ChartColor;
}

export function phaseTone(code: string | null | undefined): Tone {
  if (code === 'THI_CONG') return 'dat';
  if (code === 'CHUAN_BI') return 'tin';
  if (code === 'BAO_HANH') return 'cho';
  return 'nhap';
}

/**
 * Biểu đồ vành khuyên dự án theo trạng thái / giai đoạn:
 * - Nếu dự án đã phân loại giai đoạn (`phaseCode` từ GET /du-an), nhóm theo giai đoạn cấu hình (GET /cau-hinh-khoi-tao-du-an).
 * - Nếu chưa có phân loại giai đoạn, nhóm theo tình trạng vận hành từ tổng quan (Cần chú ý / Chậm tiến độ / Bình thường).
 */
export function buildProjectStatusDonut(
  overviewProjects: readonly OverviewProject[],
  projectList: readonly ProjectListItem[] | null,
  phases: readonly PhaseCatalogItem[],
  /** Issue #52 X16: đường dẫn thẻ Thi công kèm bộ lọc đang chọn (mặc định không lọc). */
  thiCongHref: string = href('tong-quan/thi-cong'),
): { segments: DonutSegment[]; mode: 'giai-doan' | 'tinh-trang' } {
  if (overviewProjects.length === 0) return { segments: [], mode: 'giai-doan' };

  const phaseById = new Map<string, string | null>();
  for (const p of projectList ?? []) phaseById.set(p.id, p.phaseCode ?? null);
  const labelByCode = new Map<string, string>(phases.map((item) => [item.ma, item.ten]));

  const hasAnyPhase = overviewProjects.some((p) => Boolean(phaseById.get(p.duAnId)));
  if (hasAnyPhase) {
    const counts = new Map<string, number>();
    for (const p of overviewProjects) {
      const code = phaseById.get(p.duAnId) ?? 'CHUA_PHAN_LOAI';
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    const orderedCodes = [
      ...phases.map((item) => item.ma).filter((ma) => counts.has(ma)),
      ...[...counts.keys()].filter((code) => code !== 'CHUA_PHAN_LOAI' && !labelByCode.has(code)),
      ...(counts.has('CHUA_PHAN_LOAI') ? ['CHUA_PHAN_LOAI'] : []),
    ];
    const segments: DonutSegment[] = orderedCodes.map((code, idx) => ({
      key: code,
      label: code === 'CHUA_PHAN_LOAI' ? 'Chưa phân loại' : (labelByCode.get(code) ?? code),
      value: counts.get(code) ?? 0,
      color: phaseChartColor(code === 'CHUA_PHAN_LOAI' ? null : code, idx),
      href: href('du-an'),
    }));
    return { segments, mode: 'giai-doan' };
  }

  // GD-19 (docs/60 mục 15.13): có đèn sức khỏe máy chủ tính (GD-15) thì vành khuyên dùng đúng đèn tổng — cùng số với hàng
  // "Sức khỏe dự án" ngay trên trang, không tự phân loại lại (trước đây ra số khác và hai màu đỏ gần nhau).
  if (overviewProjects.some((p) => p.den)) {
    const count = (mau: string) => overviewProjects.filter((p) => (p.den?.tong.mau ?? 'CHUA_RO') === mau).length;
    const parts: [string, string, number, ChartColor][] = [
      ['DO', 'Chậm hoặc vượt', count('DO'), 'loi'],
      ['VANG', 'Cần chú ý', count('VANG'), 'cho'],
      ['XANH', 'Ổn', count('XANH'), 'dat'],
      ['CHUA_RO', 'Chưa đủ số liệu', count('CHUA_RO'), 'nhap'],
    ];
    return {
      segments: parts.filter(([, , value]) => value > 0).map(([key, label, value, color]) => ({ key: `den-${key.toLowerCase()}`, label, value, color, href: thiCongHref })),
      mode: 'tinh-trang',
    };
  }

  let attention = 0;
  let behind = 0;
  let normal = 0;
  for (const p of overviewProjects) {
    if (needsAttention(p)) attention += 1;
    else if (p.tienDoChenhLechPhanVan != null && p.tienDoChenhLechPhanVan < 0) behind += 1;
    else normal += 1;
  }
  const segments: DonutSegment[] = [
    ...(normal > 0 ? [{ key: 'binh-thuong', label: 'Đang ổn định', value: normal, color: 'dat' as ChartColor, href: href('du-an') }] : []),
    ...(behind > 0 ? [{ key: 'cham-tien-do', label: 'Chậm tiến độ', value: behind, color: 'cho' as ChartColor, href: thiCongHref }] : []),
    ...(attention > 0 ? [{ key: 'can-chu-y', label: 'Cần chú ý', value: attention, color: 'loi' as ChartColor, href: thiCongHref }] : []),
  ];
  return { segments, mode: 'tinh-trang' };
}

/**
 * Biểu đồ cột ngang công nợ phải thu (phần 368) theo chủ đầu tư từ GET /cong-no.
 * Tôn trọng lọc giai đoạn (`allowedProjectIds`) và dùng số nguyên đồng BigInt.
 */
export function buildInvestorDebtBars(
  debt: CompanyDebtReport | null,
  allowedProjectIds: ReadonlySet<string> | null,
  limit = 8,
  /** GY-0004: chủ đầu tư có nhiều dự án thì mở bảng còn phải thu theo dự án (kèm bộ lọc đang chọn), không mở danh sách dự án. */
  manyProjectsHref = receivablesHref(),
): HorizontalBarItem[] {
  if (!debt || !Array.isArray(debt.dong)) return [];
  const grouped = new Map<string, { label: string; remaining: bigint; overdue: bigint; contracts: number; projectIds: Set<string> }>();

  for (const row of debt.dong) {
    if (row.loaiCongNo !== 'PHAI_THU') continue;
    if (allowedProjectIds && !allowedProjectIds.has(row.duAnId)) continue;
    const remaining = toBigIntValue(row.conLai368);
    if (remaining <= 0n) continue;
    const overdue = toBigIntValue(row.quaHan368);
    const label = row.doiTac?.trim() || 'Chưa ghi chủ đầu tư';
    const current = grouped.get(label) ?? { label, remaining: 0n, overdue: 0n, contracts: 0, projectIds: new Set<string>() };
    current.remaining += remaining;
    if (overdue > 0n) current.overdue += overdue;
    current.contracts += 1;
    current.projectIds.add(row.duAnId);
    grouped.set(label, current);
  }

  return [...grouped.values()]
    .sort((a, b) => (a.remaining === b.remaining ? a.label.localeCompare(b.label, 'vi') : a.remaining > b.remaining ? -1 : 1))
    .slice(0, limit)
    .map((entry) => {
      const projects = [...entry.projectIds];
      const itemHref = projects.length === 1 ? href(`du-an/${projects[0]}/dong-tien/cong-no`) : manyProjectsHref;
      const sublabel =
        entry.overdue > 0n
          ? `Quá hạn ${formatCompactMoney(entry.overdue)} · ${entry.contracts} HĐ`
          : `Trong hạn · ${entry.contracts} HĐ`;
      return {
        key: entry.label,
        label: entry.label,
        value: entry.remaining.toString(),
        sublabel,
        color: entry.overdue > 0n ? 'loi' : 'chinh',
        href: itemHref,
      };
    });
}

function latestDiaryCell(row: DiaryProjectRow | undefined): { ngay: string; trangThai: string } | null {
  if (!row || !Array.isArray(row.o)) return null;
  for (let i = row.o.length - 1; i >= 0; i -= 1) {
    const cell = row.o[i]!;
    if (cell.trangThai !== 'KHONG_CO' && cell.trangThai !== 'NGAY_NGHI') {
      return { ngay: cell.ngay, trangThai: cell.trangThai };
    }
  }
  return null;
}

/**
 * Bảng dự án cập nhật gần đây: sắp xếp ưu tiên dự án có nhật ký mới nhất trong kỳ, sau đó theo ngày tạo dự án và mã.
 */
export function buildRecentProjects(
  overviewProjects: readonly OverviewProject[],
  projectList: readonly ProjectListItem[] | null,
  diaryRows: readonly DiaryProjectRow[] | undefined,
  phases: readonly PhaseCatalogItem[],
  limit = 6,
): RecentProjectRow[] {
  const metaById = new Map<string, ProjectListItem>((projectList ?? []).map((p) => [p.id, p]));
  const diaryById = new Map<string, DiaryProjectRow>((diaryRows ?? []).map((r) => [r.duAnId, r]));
  const phaseNameByCode = new Map<string, string>(phases.map((p) => [p.ma, p.ten]));

  const rows = overviewProjects.map((p) => {
    const meta = metaById.get(p.duAnId);
    const diary = latestDiaryCell(diaryById.get(p.duAnId));
    const phaseCode = meta?.phaseCode ?? null;
    const attention = needsAttention(p);
    const giaiDoanTen = phaseCode
      ? (phaseNameByCode.get(phaseCode) ?? phaseCode)
      : attention
        ? 'Cần chú ý'
        : 'Đang theo dõi';
    const giaiDoanTone: Tone = phaseCode ? phaseTone(phaseCode) : attention ? 'cho' : 'tin';
    return {
      duAnId: p.duAnId,
      ma: p.ma,
      ten: p.ten,
      chuDauTu: meta?.investor?.name ?? null,
      giaiDoanMa: phaseCode,
      giaiDoanTen,
      giaiDoanTone,
      canChuY: attention,
      giaTriHopDong368: p.giaTriHopDong368,
      tienDoThucTePhanVan: p.tienDoThucTePhanVan ?? null,
      nhatKyNgay: diary?.ngay ?? null,
      nhatKyTrangThai: diary?.trangThai ?? null,
      nhatKyNhan: diary ? diaryStatusLabel(diary.trangThai) : null,
      nhatKyTone: diary ? diaryStatusTone(diary.trangThai) : ('nhap' as Tone),
      createdAt: meta?.createdAt ?? null,
    };
  });

  rows.sort((a, b) => {
    if (a.nhatKyNgay !== b.nhatKyNgay) {
      if (!a.nhatKyNgay) return 1;
      if (!b.nhatKyNgay) return -1;
      return b.nhatKyNgay.localeCompare(a.nhatKyNgay);
    }
    if (a.createdAt !== b.createdAt) {
      if (!a.createdAt) return 1;
      if (!b.createdAt) return -1;
      return b.createdAt.localeCompare(a.createdAt);
    }
    return a.ma.localeCompare(b.ma, 'vi');
  });

  return rows.slice(0, limit).map(({ createdAt: _createdAt, ...row }) => row);
}

/**
 * Danh sách việc sắp đến hạn cho `DueTaskList` từ GET /nhac-han.
 * Sắp theo hạn sớm nhất / quá hạn trước; mỗi mục trỏ về đúng bản ghi gốc qua `reminders/model.ts`.
 */
export function buildDueTaskItems(
  board: ReminderBoard | null,
  overviewProjects: readonly OverviewProject[],
  allowedProjectIds: ReadonlySet<string> | null,
  completedIds: ReadonlySet<string>,
  limit = 8,
): DueTaskItem[] {
  if (!board || !Array.isArray(board.muc)) return [];
  const projectCodeById = new Map<string, string>(overviewProjects.map((p) => [p.duAnId, p.ma]));

  const filtered = board.muc.filter((item) => {
    if (!allowedProjectIds) return true;
    if (!item.duAnId) return true;
    return allowedProjectIds.has(item.duAnId);
  });

  const sorted = [...filtered].sort((a, b) => {
    const aOver = a.muc.kind === 'QUA_HAN' ? 0 : 1;
    const bOver = b.muc.kind === 'QUA_HAN' ? 0 : 1;
    if (aOver !== bOver) return aOver - bOver;
    return a.hetHan.localeCompare(b.hetHan);
  });

  return sorted.slice(0, limit).map((item) => {
    const id = `${item.loai}:${item.id}:${item.khoa ?? item.hetHan}`;
    const rawPath = reminderSourcePath(item.loai, item.id, item.duAnId, item.khoa);
    const code = item.duAnId ? projectCodeById.get(item.duAnId) : null;
    // Việc chung không gắn dự án (nhắc hạn cấp công ty) có nhãn riêng để không lẫn với việc của dự án đang lọc.
    const meta = [kindLabel(item.loai), item.duAnId ? code : 'Việc chung'].filter(Boolean).join(' · ');
    return {
      id,
      title: item.moTa,
      dueDate: item.hetHan,
      completed: completedIds.has(id),
      href: rawPath ? href(rawPath) : href('nhac-han'),
      meta,
    };
  });
}

/**
 * GD-14 (docs/60 mục 15.8): thanh ngang "Dự án theo tỉnh" — đúng thứ tự và số máy chủ đã cộng (không tính lại); nhóm "Chưa rõ tỉnh"
 * tô màu trung tính. Một dự án thì bấm mở dự án đó, nhiều dự án thì mở danh sách dự án.
 */
/** GD-15: số dự án đèn đỏ, vàng của một tỉnh (ký hiệu màu kèm chữ); không có dự án đỏ, vàng thì không ghi. */
export function provinceHealthText(counts: HealthCount | null | undefined): string {
  if (!counts) return '';
  const parts = [counts.DO > 0 ? `${HEALTH_SYMBOL.DO} ${counts.DO} chậm hoặc vượt` : '', counts.VANG > 0 ? `${HEALTH_SYMBOL.VANG} ${counts.VANG} cần chú ý` : ''].filter(Boolean);
  return parts.length ? ` · ${parts.join(', ')}` : '';
}

export function buildProvinceBars(ranking: ProvinceRanking | null | undefined, limit = 10): HorizontalBarItem[] {
  if (!ranking || !Array.isArray(ranking.dong)) return [];
  return ranking.dong.slice(0, limit).map((row) => {
    const share = row.tyTrongPhanVan === null ? '' : ` · ${(row.tyTrongPhanVan / 100).toFixed(1).replace('.', ',')}%`;
    return {
      key: row.tinh ?? '__chua-ro__',
      label: row.tinh ?? 'Chưa rõ tỉnh',
      value: row.giaTriHopDong368,
      sublabel: `${row.soDuAn} dự án${share}${provinceHealthText(row.demDen)}`,
      color: row.tinh === null ? 'nhap' : 'chinh',
      href: row.duAnIds.length === 1 ? href(`du-an/${row.duAnIds[0]}`) : href('du-an'),
    };
  });
}

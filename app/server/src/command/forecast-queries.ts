// M22-2 (docs/55 mục 4.2, 4.8; kiểm thử M22 số 3, 4): nạp số liệu và dựng dự báo tiến độ, chi phí của một dự án tại một ngày.
// - Tiến độ: chỉ các bản tiến độ ĐANG DÙNG; ngày kế hoạch đang so, mốc hợp đồng, "dự kiến kết thúc" của M12 lấy đúng từ hàm tình hình
//   M12-3 (scheduleProgress); khối lượng nhật ký đã xác nhận chia về công việc bằng đúng hàm của M2/M12 (confirmedWorkLines,
//   allocateDiaryLines) — không có quy tắc tính thứ hai. Ngày hiện hành của mốc hợp đồng lấy bằng hàm M11 (qua scheduleProgress
//   và milestoneRows).
// - Chi phí: số dự toán, thực tế, cam kết, dự báo cuối của M12 lấy nguyên từ loadCostReport (đã che phần thầu phụ theo
//   XEM_DON_GIA_GIAO_THAU); khối lượng 30 ngày lấy từ bảng giá thành ngày M21 (DailyUnitCost), tiền trực tiếp 30 ngày lấy từ sổ chi
//   phí M12 nguồn CHAM_CONG, CA_MAY, KHO_XUAT có dòng BOQ (cùng số với giá thành ngày). Khối lượng còn lại của dòng BOQ = khối lượng
//   phiên bản hợp đồng hiện hành − nhật ký đã xác nhận đến ngày xem.
// - Không ghi gì vào cơ sở dữ liệu (chụp hằng tuần ở forecast-snapshot.ts).
import { milestoneRows } from '../changes/milestone-queries.js';
import { loadCostReport } from '../cost/cost-report-queries.js';
import { confirmedWorkLines } from '../diary/diary-queries.js';
import { formatQuantity, parseQuantity, roundMoney, type Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { allocateDiaryLines } from '../schedule/schedule-progress.js';
import { scheduleProgress } from '../schedule/schedule-progress-queries.js';
import { currentBoq, projectCalendar } from '../schedule/schedule-queries.js';
import type { TroLyAiConfig } from './attention.js';
import {
  chooseCostForecast, combineForecasts, costForecastLevel, forecastLeaf, judgeSchedule, lateWorkdays, remainingAtUnitCost,
  type DatedQuantity, type ForecastLevel, type LeafForecast, type ScheduleForecastStatus, type UnitCostLine,
} from './forecast.js';

const DAY_MS = 86_400_000;
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const scaledOf = (v: { toString(): string }) => parseQuantity(v.toString()) ?? 0n;
const money = (v: Money | null) => (v === null ? null : v.toString());
/** Số ngày lấy đơn giá trực tiếp thực tế (docs/55 mục 4.2: "lũy kế 30 ngày gần nhất", tính cả ngày xem). */
export const UNIT_COST_WINDOW_DAYS = 30;
const SELF_SOURCES = ['CHAM_CONG', 'CA_MAY', 'KHO_XUAT'] as const;

export type ForecastThresholds = TroLyAiConfig['nguongDuBao'];

export interface ScheduleForecastRow {
  loai: 'CONG_VIEC' | 'MOC_HOP_DONG';
  /** Khóa ổn định để chụp hằng tuần: mã công việc hoặc mã mốc hợp đồng. */
  doiTuongId: string;
  banTienDoId: string | null;
  banTienDo: string | null;
  ma: string | null;
  ten: string;
  loaiViec: string | null;
  chaId: string | null;
  cap: number;
  keHoachBatDau: string | null;
  keHoachKetThuc: string | null;
  /** Dự kiến kết thúc tuyến tính của M12 (theo % thực tế) — hiện cạnh để so cách tính. */
  duKienM12: string | null;
  trangThai: ScheduleForecastStatus;
  ngayDuBao: string | null;
  treNgayLamViec: number;
  mocHopDong: { id: string; ma: string | null; ten: string; ngayHienHanh: string; daDat: boolean } | null;
  treMocHopDong: boolean;
  muc: ForecastLevel;
  dauVao: {
    keHoach: string | null;
    daXacNhan: string | null;
    conLai: string | null;
    khoiLuongGanDay: string | null;
    soNgayHoatDong: number | null;
    nangSuatNgay: string | null;
    tuNgay: string | null;
    soNgayCanThem: number | null;
    soViecKhongDuBao: number | null;
  };
  ghiChu: string | null;
}

const STATUS_NOTE: Record<ScheduleForecastStatus, string | null> = {
  DU_BAO: null,
  XONG: 'Đã đủ khối lượng kế hoạch.',
  KHONG_DU_BAO: 'Không dự báo được — chưa có năng suất gần đây.',
  KHONG_THEO_KHOI_LUONG: 'Không dự báo theo năng suất: công việc không lấy % theo khối lượng nhật ký hoặc chưa gắn khối lượng kế hoạch.',
};

/** Dự báo tiến độ của mọi bản tiến độ đang dùng của một dự án. */
export async function scheduleForecast(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, at: Date, t: ForecastThresholds): Promise<ScheduleForecastRow[]> {
  const schedules = await scoped.schedule.findMany({ where: { projectId, status: 'DANG_DUNG' }, orderBy: { createdAt: 'asc' } });
  if (!schedules.length) return [];
  const { calendar } = await projectCalendar(prisma, scoped, projectId);
  const out: ScheduleForecastRow[] = [];
  const byMilestone = new Map<string, { forecasts: { trangThai: ScheduleForecastStatus; ngayDuBao: Date | null }[]; starts: Date[] }>();
  for (const schedule of schedules) {
    const progress = await scheduleProgress(prisma, scoped, schedule, at);
    const tasks = await scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, include: { quantities: true } });
    const diaryLines = schedule.contractId ? await confirmedWorkLines(scoped, schedule.contractId, at) : [];
    const wbsNodes = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true } });
    const allocation = allocateDiaryLines(tasks.flatMap((x) => x.quantities.map((q) => ({ taskId: x.id, lineKey: q.boqLineKey, wbsNodeId: x.wbsNodeId }))), diaryLines, new Map(wbsNodes.map((n) => [n.id, n.parentId])));
    const raw = new Map(tasks.map((x) => [x.id, x]));
    const children = new Map<string, string[]>();
    for (const x of tasks) if (x.parentId && raw.has(x.parentId)) children.set(x.parentId, [...(children.get(x.parentId) ?? []), x.id]);

    const leaf = new Map<string, LeafForecast & { planned: bigint; done: bigint }>();
    for (const row of progress.congViec) {
      const task = raw.get(row.id);
      if (!task || row.loai === 'TOM_TAT') continue;
      const entries: DatedQuantity[] = [...(allocation.byTask.get(row.id)?.values() ?? [])].flat();
      const planned = row.cachTinh === 'THEO_KHOI_LUONG' && row.loai === 'CONG_VIEC' ? task.quantities.reduce((s, q) => s + scaledOf(q.plannedQuantity), 0n) : 0n;
      const done = entries.reduce((s, e) => s + e.quantity, 0n);
      leaf.set(row.id, { ...forecastLeaf(calendar, { start: row.baselineBatDau ?? row.batDau, end: row.baselineKetThuc ?? row.ketThuc, planned, done, entries }, at, t.soNgayNangSuat), planned, done });
    }
    // Việc tóm tắt: ngày muộn nhất của các việc con (đệ quy).
    const combined = new Map<string, ReturnType<typeof combineForecasts>>();
    const combine = (id: string, seen = new Set<string>()): ReturnType<typeof combineForecasts> => {
      const cached = combined.get(id);
      if (cached) return cached;
      const l = leaf.get(id);
      if (l) {
        const c = { trangThai: l.trangThai, ngayDuBao: l.ngayDuBao, soViecKhongDuBao: l.trangThai === 'KHONG_DU_BAO' ? 1 : 0 };
        combined.set(id, c);
        return c;
      }
      seen.add(id);
      const parts = (children.get(id) ?? []).filter((k) => !seen.has(k)).map((k) => combine(k, seen));
      const merged = combineForecasts(parts);
      const c = { ...merged, soViecKhongDuBao: parts.reduce((s, p) => s + p.soViecKhongDuBao, 0) };
      combined.set(id, c);
      return c;
    };

    for (const row of progress.congViec) {
      const c = combine(row.id);
      const l = leaf.get(row.id);
      const start = row.baselineBatDau ?? row.batDau;
      const end = row.baselineKetThuc ?? row.ketThuc;
      const m = row.mocHopDong && !row.mocHopDong.daDat ? row.mocHopDong : null;
      const j = judgeSchedule(calendar, c, { start, end }, m ? m.ngayHienHanh : null, at, t.treDoNgayLamViec);
      if (row.mocHopDong) {
        const bucket = byMilestone.get(row.mocHopDong.id) ?? { forecasts: [], starts: [] };
        bucket.forecasts.push({ trangThai: c.trangThai, ngayDuBao: c.ngayDuBao });
        bucket.starts.push(start);
        byMilestone.set(row.mocHopDong.id, bucket);
      }
      const productivity = l && l.nangSuat.soNgayHoatDong > 0 ? roundMoney(l.nangSuat.khoiLuong, BigInt(l.nangSuat.soNgayHoatDong)) : null;
      out.push({
        loai: 'CONG_VIEC', doiTuongId: row.id, banTienDoId: schedule.id, banTienDo: schedule.name, ma: row.ma, ten: row.ten, loaiViec: row.loai, chaId: row.chaId, cap: row.cap,
        keHoachBatDau: iso(start), keHoachKetThuc: iso(end), duKienM12: iso(row.duKienKetThuc), trangThai: c.trangThai, ngayDuBao: iso(c.ngayDuBao),
        treNgayLamViec: j.treNgayLamViec, mocHopDong: row.mocHopDong ? { id: row.mocHopDong.id, ma: row.mocHopDong.ma, ten: row.mocHopDong.ten, ngayHienHanh: iso(row.mocHopDong.ngayHienHanh)!, daDat: row.mocHopDong.daDat } : null,
        treMocHopDong: j.treMocHopDong, muc: j.muc,
        dauVao: {
          keHoach: l && l.planned > 0n ? formatQuantity(l.planned) : null,
          daXacNhan: l && l.planned > 0n ? formatQuantity(l.done) : null,
          conLai: l && l.planned > 0n ? formatQuantity(l.conLai) : null,
          khoiLuongGanDay: l && l.planned > 0n ? formatQuantity(l.nangSuat.khoiLuong) : null,
          soNgayHoatDong: l && l.planned > 0n ? l.nangSuat.soNgayHoatDong : null,
          nangSuatNgay: productivity === null ? null : formatQuantity(productivity),
          tuNgay: l && l.planned > 0n ? iso(l.nangSuat.tuNgay) : null,
          soNgayCanThem: l ? l.soNgayCanThem : null,
          soViecKhongDuBao: l ? null : c.soViecKhongDuBao,
        },
        ghiChu: !l && c.soViecKhongDuBao && c.trangThai === 'DU_BAO' ? `Có ${c.soViecKhongDuBao} việc con chưa dự báo được (chưa có năng suất gần đây).` : STATUS_NOTE[c.trangThai],
      });
    }
  }
  // Mốc hợp đồng M11: ngày muộn nhất của các việc gắn mốc; so với ngày HIỆN HÀNH của mốc (sau gia hạn được chấp thuận).
  if (byMilestone.size) {
    const milestones = await milestoneRows(scoped, { projectId: { in: [projectId] } }, at);
    for (const m of milestones) {
      const bucket = byMilestone.get(m.id);
      if (!bucket) continue;
      const c = combineForecasts(bucket.forecasts);
      const start = new Date(Math.min(...bucket.starts.map((d) => d.getTime())));
      const j = m.daDat ? { treNgayLamViec: 0, treMocHopDong: false, muc: null } : judgeSchedule(calendar, c, { start, end: m.ngayHienHanh }, m.ngayHienHanh, at, t.treDoNgayLamViec);
      out.push({
        loai: 'MOC_HOP_DONG', doiTuongId: m.id, banTienDoId: null, banTienDo: null, ma: m.ma, ten: m.ten, loaiViec: null, chaId: null, cap: 1,
        keHoachBatDau: null, keHoachKetThuc: iso(m.ngayHienHanh), duKienM12: null, trangThai: m.daDat ? 'XONG' : c.trangThai, ngayDuBao: m.daDat ? null : iso(c.ngayDuBao),
        treNgayLamViec: !m.daDat && c.ngayDuBao ? lateWorkdays(calendar, m.ngayHienHanh, c.ngayDuBao) : 0,
        mocHopDong: { id: m.id, ma: m.ma, ten: m.ten, ngayHienHanh: iso(m.ngayHienHanh)!, daDat: m.daDat }, treMocHopDong: j.treMocHopDong, muc: j.muc,
        dauVao: { keHoach: null, daXacNhan: null, conLai: null, khoiLuongGanDay: null, soNgayHoatDong: null, nangSuatNgay: null, tuNgay: null, soNgayCanThem: null, soViecKhongDuBao: c.soViecKhongDuBao },
        ghiChu: m.daDat ? 'Mốc đã đạt.' : c.soViecKhongDuBao && c.trangThai === 'DU_BAO' ? `Có ${c.soViecKhongDuBao} việc gắn mốc chưa dự báo được.` : STATUS_NOTE[c.trangThai],
      });
    }
  }
  return out;
}

export interface CostForecastRow {
  hangMucId: string | null;
  hangMuc: string;
  khoanMucId: string;
  khoanMuc: string;
  duToan: string | null;
  thucTe: string | null;
  camKet: string | null;
  duBaoM12: string | null;
  duBaoDonGia: string | null;
  duBaoChon: string | null;
  nguonChon: 'M12' | 'DON_GIA' | null;
  vuotPhanVan: number | null;
  muc: ForecastLevel;
  /** Ô có phần thầu phụ mà người xem không được xem đơn giá giao thầu: không có số dự báo, không có mức. */
  biChe: boolean;
  dauVao: { dong: { dongBoqKey: string; ma: string | null; noiDung: string | null; conLai: string; khoiLuong30Ngay: string; tien30Ngay: string; donGiaThucTe: string | null }[]; soDongThieuSoLieu: number; tuNgay: string; denNgay: string };
}

/**
 * Dự báo chi phí theo ô của một dự án. Người gọi đã kiểm CHI_PHI_XEM; `showSubcontract` = XEM_DON_GIA_GIAO_THAU.
 */
export async function costForecast(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, at: Date, showSubcontract: boolean, t: ForecastThresholds): Promise<{ coDuToan: boolean; o: CostForecastRow[] }> {
  const { budget, report } = await loadCostReport(prisma, scoped, projectId, at, showSubcontract);
  const from = new Date(at.getTime() - (UNIT_COST_WINDOW_DAYS - 1) * DAY_MS);
  const [daily, entries, wbs] = await Promise.all([
    scoped.dailyUnitCost.findMany({ where: { projectId, date: { gte: from, lte: at } }, select: { boqLineKey: true, contractId: true, quantity: true } }),
    scoped.costEntry.findMany({ where: { projectId, entryDate: { gte: from, lte: at }, source: { in: [...SELF_SOURCES] }, boqLineKey: { not: null } }, select: { wbsNodeId: true, costCodeId: true, boqLineKey: true, amount: true } }),
    scoped.wbsNode.findMany({ where: { projectId }, select: { id: true } }),
  ]);
  const wbsIds = new Set(wbs.map((w) => w.id));
  const qty30 = new Map<string, bigint>();
  const contractOf = new Map<string, string>();
  for (const d of daily) {
    qty30.set(d.boqLineKey, (qty30.get(d.boqLineKey) ?? 0n) + scaledOf(d.quantity));
    if (d.contractId) contractOf.set(d.boqLineKey, d.contractId);
  }
  // Tiền 30 ngày theo ô × dòng BOQ.
  const cellLines = new Map<string, Map<string, Money>>();
  for (const e of entries) {
    const w = e.wbsNodeId && wbsIds.has(e.wbsNodeId) ? e.wbsNodeId : null;
    const key = `${w ?? ''}|${e.costCodeId}`;
    const perLine = cellLines.get(key) ?? new Map<string, Money>();
    perLine.set(e.boqLineKey!, (perLine.get(e.boqLineKey!) ?? 0n) + e.amount);
    cellLines.set(key, perLine);
  }
  // Khối lượng còn lại của các dòng BOQ có số liệu 30 ngày: phiên bản hợp đồng hiện hành − nhật ký đã xác nhận đến ngày xem.
  const remaining = new Map<string, bigint>();
  const boqInfo = new Map<string, { ma: string | null; noiDung: string | null }>();
  for (const contractId of new Set(contractOf.values())) {
    const [boq, done] = await Promise.all([currentBoq(scoped, contractId), confirmedWorkLines(scoped, contractId, at)]);
    const doneBy = new Map<string, bigint>();
    for (const l of done) doneBy.set(l.lineKey, (doneBy.get(l.lineKey) ?? 0n) + l.quantity);
    for (const [key, info] of boq) {
      const left = info.quantity - (doneBy.get(key) ?? 0n);
      remaining.set(key, left > 0n ? left : 0n);
      boqInfo.set(key, { ma: info.ma, noiDung: info.noiDung });
    }
  }
  const wbsName = new Map(report.hangMuc.map((h) => [h.id, h.ma ? `${h.ma} ${h.ten}` : h.ten]));
  const codeName = new Map(report.khoanMuc.map((k) => [k.id, `${k.ma} ${k.ten}`]));
  const rows: CostForecastRow[] = report.o.map((c) => {
    const perLine = cellLines.get(`${c.hangMucId ?? ''}|${c.khoanMucId}`) ?? new Map<string, Money>();
    const lines: UnitCostLine[] = [...perLine].map(([boqLineKey, amount30]) => ({ boqLineKey, amount30, quantity30: qty30.get(boqLineKey) ?? 0n, remaining: remaining.get(boqLineKey) ?? 0n }));
    const part = remainingAtUnitCost(lines);
    const masked = c.duBaoCuoi === null;
    const unit = masked || part.amount === null || c.thucTe === null ? null : c.thucTe + part.amount;
    const chosen = chooseCostForecast(c.duBaoCuoi, unit, masked);
    const level = c.ngoaiDuToan ? { vuotPhanVan: null, muc: null } : costForecastLevel(c.duToan, chosen, t.vuotDoPhanVan);
    return {
      hangMucId: c.hangMucId, hangMuc: wbsName.get(c.hangMucId) ?? 'Chung toàn dự án', khoanMucId: c.khoanMucId, khoanMuc: codeName.get(c.khoanMucId) ?? 'Khoản mục',
      duToan: money(c.duToan), thucTe: money(c.thucTe), camKet: money(c.camKet), duBaoM12: money(c.duBaoCuoi), duBaoDonGia: money(unit), duBaoChon: money(chosen),
      nguonChon: chosen === null ? null : unit !== null && c.duBaoCuoi !== null && unit > c.duBaoCuoi ? 'DON_GIA' : 'M12',
      vuotPhanVan: level.vuotPhanVan, muc: level.muc, biChe: masked,
      dauVao: {
        dong: masked ? [] : lines.map((l) => ({
          dongBoqKey: l.boqLineKey, ma: boqInfo.get(l.boqLineKey)?.ma ?? null, noiDung: boqInfo.get(l.boqLineKey)?.noiDung ?? null, conLai: formatQuantity(l.remaining), khoiLuong30Ngay: formatQuantity(l.quantity30), tien30Ngay: l.amount30.toString(),
          donGiaThucTe: l.quantity30 > 0n ? roundMoney(l.amount30 * 10_000n, l.quantity30).toString() : null,
        })),
        soDongThieuSoLieu: masked ? 0 : part.soDongThieu, tuNgay: iso(from)!, denNgay: iso(at)!,
      },
    };
  });
  return { coDuToan: budget !== null, o: rows };
}

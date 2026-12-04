// M23-7 (docs/56 mục 4.7, 4.8): truy vấn chỉ số an toàn của một dự án — dùng chung cho API chỉ số, xuất Excel theo kỳ và sáu chỉ tiêu tự
// động AT_* của M18 (src/kpi/kpi-library.ts).
// - Mọi bảng dự án đọc qua client đã lọc phạm vi của người xem (`scoped`).
// - PL-17: số ngày nghỉ nằm ở bảng nhạy cảm SafetyEventSensitive. Hàm ở đây CHỈ đọc mã sự cố có ngày nghỉ > 0 (không đọc thương tích,
//   nơi điều trị, số ngày) và chỉ trả số đếm, ngày xảy ra — không trả số ngày nghỉ của ai. Vì không đọc chi tiết nên không ghi nhật ký truy
//   cập (nhật ký truy cập dành cho người mở chi tiết nhạy cảm ở src/safety/safety-events.controller.ts).
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { linkPath } from '../work/work-links.js';
import { roundsBetween } from './safety-inspection-calc.js';
import {
  combineManhours,
  dayOf,
  daysWithoutLostTime,
  firstDayOfMonth,
  frequencyRateHundredths,
  isoDay,
  monthOf,
  monthStartsIn,
  overdueAt,
  vnEndOfDay,
  vnIsoDay,
  vnStartOfDay,
  type ManhourResult,
} from './safety-metrics-calc.js';

/** Bản ghi gốc của một chỉ số (cùng dạng KpiRecord của M18 để bấm số ra danh sách). */
export interface MetricRecord {
  loai: string;
  id: string;
  nhan: string;
  ngay: string | null;
  giaTri: string | null;
  dat?: boolean;
  duongDan: string | null;
}

const vnDate = (iso: string) => iso.split('-').reverse().join('/');
const SAFETY_ISSUE_KINDS = ['AN_TOAN', 'MOI_TRUONG'] as const;

/** Thẻ chấm công đã duyệt còn hiệu lực (bản bị đính chính đã hết hiệu lực thì không tính). */
async function approvedTimesheets(scoped: ScopedPrisma, projectId: string, from: Date, to: Date) {
  return scoped.timesheet.findMany({
    where: { projectId, status: 'DA_DUYET', supersededAt: null, date: { gte: from, lte: to } },
    select: { id: true, date: true, crewId: true, workers: { select: { regularMinutes: true, overtimeMinutes: true } } },
    orderBy: [{ date: 'asc' }, { crewId: 'asc' }],
  });
}

export interface ManhourMetric extends ManhourResult {
  gio: number;
  records: MetricRecord[];
}

/** Tổng giờ công của kỳ: thẻ đã duyệt, tháng chưa có thẻ thì giờ nhập tay. */
export async function manhoursOf(scoped: ScopedPrisma, projectId: string, from: Date, to: Date): Promise<ManhourMetric> {
  const sheets = await approvedTimesheets(scoped, projectId, from, to);
  const byMonth = new Map<string, number>();
  for (const s of sheets) {
    const minutes = s.workers.reduce((a, w) => a + w.regularMinutes + w.overtimeMinutes, 0);
    const key = monthOf(s.date);
    byMonth.set(key, (byMonth.get(key) ?? 0) + minutes);
  }
  const months = monthStartsIn(from, to);
  const manualRows = months.length
    ? await scoped.safetyManhourEntry.findMany({ where: { projectId, month: { in: months.map(firstDayOfMonth) } }, orderBy: { month: 'asc' } })
    : [];
  const manual = new Map(manualRows.map((r) => [monthOf(r.month), r.hours]));
  const combined = combineManhours({ timesheetMinutesByMonth: byMonth, manualHoursByMonth: manual });
  const records: MetricRecord[] = [];
  for (const [month, minutes] of [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    records.push({ loai: 'GIO_CONG_THE', id: `${projectId}:${month}`, nhan: `Tháng ${month.slice(5)}/${month.slice(0, 4)}: ${Math.floor((minutes + 30) / 60)} giờ công từ thẻ chấm công đã duyệt`, ngay: null, giaTri: String(minutes), duongDan: `du-an/${projectId}/cham-cong/bang-cong` });
  }
  for (const month of combined.thangNhapTay) {
    records.push({ loai: 'GIO_CONG_NHAP_TAY', id: `${projectId}:${month}`, nhan: `Tháng ${month.slice(5)}/${month.slice(0, 4)}: ${manual.get(month)} giờ công nhập tay (chưa có thẻ chấm công đã duyệt)`, ngay: null, giaTri: String((manual.get(month) ?? 0) * 60), duongDan: `du-an/${projectId}/an-toan` });
  }
  return { ...combined, gio: Math.floor((combined.phut + 30) / 60), records };
}

/** Ngày bắt đầu dự án: mốc khởi công (thực tế, không có thì theo hợp đồng) sớm nhất của hợp đồng nhận thầu; không có thì ngày hiệu lực, ngày ký. */
export async function projectStartDay(scoped: ScopedPrisma, projectId: string): Promise<string | null> {
  const contracts = await scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' }, select: { id: true, signedDate: true, effectiveDate: true } });
  if (!contracts.length) return null;
  const milestones = await scoped.contractMilestone.findMany({ where: { contractId: { in: contracts.map((c) => c.id) }, kind: 'KHOI_CONG' }, select: { baseDate: true, actualDate: true } });
  const days = milestones.length
    ? milestones.map((m) => isoDay(m.actualDate ?? m.baseDate))
    : contracts.map((c) => isoDay(c.effectiveDate ?? c.signedDate));
  return days.sort()[0] ?? null;
}

/** Tai nạn lao động (không hủy) có ít nhất một người có số ngày nghỉ > 0, xảy ra trong [from, to] theo ngày Việt Nam (from null = từ đầu). */
export async function lostTimeAccidents(scoped: ScopedPrisma, projectId: string, from: Date | null, to: Date) {
  const events = await scoped.safetyEvent.findMany({
    where: { projectId, kind: 'TAI_NAN_LAO_DONG', status: { not: 'HUY' }, occurredAt: { ...(from ? { gte: vnStartOfDay(from) } : {}), lt: vnEndOfDay(to) } },
    select: { id: true, number: true, occurredAt: true },
    orderBy: { occurredAt: 'asc' },
  });
  if (!events.length) return [];
  // Chỉ đọc mã sự cố, không đọc chi tiết (PL-17).
  const withDaysOff = new Set(
    (await scoped.safetyEventSensitive.findMany({ where: { eventId: { in: events.map((e) => e.id) }, daysOff: { gt: 0 } }, select: { eventId: true } })).map((r) => r.eventId),
  );
  return events.filter((e) => withDaysOff.has(e.id)).map((e) => ({ id: e.id, number: e.number, day: vnIsoDay(e.occurredAt) }));
}

export async function daysWithoutAccidentOf(scoped: ScopedPrisma, projectId: string, asOf: Date) {
  const accidents = await lostTimeAccidents(scoped, projectId, null, asOf);
  const start = accidents.length ? null : await projectStartDay(scoped, projectId);
  const result = daysWithoutLostTime(accidents.map((a) => a.day), start, isoDay(asOf));
  const last = accidents[accidents.length - 1];
  const records: MetricRecord[] = last
    ? [{ loai: 'SU_CO_AN_TOAN', id: last.id, nhan: `Tai nạn lao động mất ngày công gần nhất: ${last.number} ngày ${vnDate(last.day)}`, ngay: last.day, giaTri: null, duongDan: linkPath('SU_CO_AN_TOAN', { id: last.id, projectId }) }]
    : [];
  return { ...result, records };
}

export async function frequencyOf(scoped: ScopedPrisma, projectId: string, from: Date, to: Date, factor: number, manhours?: ManhourMetric) {
  const hours = manhours ?? (await manhoursOf(scoped, projectId, from, to));
  const accidents = await lostTimeAccidents(scoped, projectId, from, to);
  const value = frequencyRateHundredths(accidents.length, factor, hours.phut);
  const records: MetricRecord[] = accidents.map((a) => ({ loai: 'SU_CO_AN_TOAN', id: a.id, nhan: `Tai nạn lao động mất ngày công ${a.number}`, ngay: a.day, giaTri: null, duongDan: linkPath('SU_CO_AN_TOAN', { id: a.id, projectId }) }));
  return { value, soTaiNan: accidents.length, phut: hours.phut, records };
}

/** Tỷ lệ họp: ngày – tổ có thẻ chấm công đã duyệt; được tính là có họp khi có buổi họp đầu ca đã ghi (còn hiệu lực) cùng ngày có tổ đó. */
export async function briefingRateOf(scoped: ScopedPrisma, crewNames: (ids: string[]) => Promise<Map<string, string>>, projectId: string, from: Date, to: Date) {
  const sheets = await approvedTimesheets(scoped, projectId, from, to);
  const pairs = new Map<string, { day: string; crewId: string }>();
  for (const s of sheets) pairs.set(`${isoDay(s.date)}|${s.crewId}`, { day: isoDay(s.date), crewId: s.crewId });
  const briefings = await scoped.safetyBriefing.findMany({ where: { projectId, status: 'DA_GHI', supersededAt: null, date: { gte: from, lte: to } }, select: { date: true, crewIds: true } });
  const held = new Set<string>();
  for (const b of briefings) for (const c of b.crewIds) held.add(`${isoDay(b.date)}|${c}`);
  const names = await crewNames([...new Set([...pairs.values()].map((p) => p.crewId))]);
  let hit = 0;
  const records: MetricRecord[] = [];
  for (const [key, p] of [...pairs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const ok = held.has(key);
    if (ok) hit += 1;
    records.push({ loai: 'HOP_DAU_CA', id: key, nhan: `${names.get(p.crewId) ?? 'Tổ đội'} ngày ${vnDate(p.day)}: ${ok ? 'có họp đầu ca' : 'chưa có buổi họp đầu ca đã ghi'}`, ngay: p.day, giaTri: null, dat: ok, duongDan: `du-an/${projectId}/an-toan` });
  }
  return { hit, total: pairs.size, records };
}

/** Kiểm tra đúng hạn: lượt của kế hoạch (không tạm dừng) có hạn trong kỳ và đã qua hạn tại `today`. */
export async function inspectionOnTimeOf(scoped: ScopedPrisma, projectId: string, from: Date, to: Date, today: Date) {
  const schedules = await scoped.inspectionSchedule.findMany({ where: { projectId, status: { not: 'TAM_DUNG' }, startDate: { lte: to } }, orderBy: { createdAt: 'asc' } });
  const lo = isoDay(from);
  const hi = isoDay(to);
  const todayIso = isoDay(today);
  const due: { scheduleId: string; templateCode: string; ngay: string; han: string }[] = [];
  for (const s of schedules) {
    // Lượt bắt đầu tối đa 31 ngày trước kỳ vẫn có thể có hạn trong kỳ (lượt tháng).
    for (const r of roundsBetween(s, new Date(from.getTime() - 31 * 86_400_000), to, 800)) {
      const han = isoDay(r.han);
      if (han < lo || han > hi || han >= todayIso) continue;
      due.push({ scheduleId: s.id, templateCode: s.templateCode, ngay: isoDay(r.ngay), han });
    }
  }
  const submitted = due.length
    ? await scoped.safetyInspection.findMany({ where: { scheduleId: { in: [...new Set(due.map((d) => d.scheduleId))] }, status: 'DA_GUI', roundDate: { not: null } }, select: { id: true, number: true, scheduleId: true, roundDate: true, submittedAt: true } })
    : [];
  const firstOf = new Map<string, { id: string; number: string; day: string }>();
  for (const i of submitted) {
    if (!i.submittedAt) continue;
    const key = `${i.scheduleId}|${isoDay(i.roundDate as Date)}`;
    const day = vnIsoDay(i.submittedAt);
    const prev = firstOf.get(key);
    if (!prev || day < prev.day) firstOf.set(key, { id: i.id, number: i.number, day });
  }
  let hit = 0;
  const records: MetricRecord[] = due.map((d) => {
    const done = firstOf.get(`${d.scheduleId}|${d.ngay}`);
    const ok = done !== undefined && done.day <= d.han;
    if (ok) hit += 1;
    const tail = done ? `phiếu ${done.number} gửi ngày ${vnDate(done.day)}` : 'chưa có phiếu';
    return { loai: 'LUOT_KIEM_TRA', id: `${d.scheduleId}:${d.ngay}`, nhan: `Lượt kiểm tra mẫu ${d.templateCode} ngày ${vnDate(d.ngay)} (hạn ${vnDate(d.han)}): ${tail}`, ngay: d.han, giaTri: null, dat: ok, duongDan: `du-an/${projectId}/an-toan` };
  });
  return { hit, total: due.length, records };
}

/** Tồn tại an toàn, môi trường quá hạn tại hết ngày `asOf`. */
export async function overdueSafetyIssuesOf(scoped: ScopedPrisma, projectId: string, asOf: Date) {
  const issues = await scoped.siteIssue.findMany({
    where: { projectId, kind: { in: [...SAFETY_ISSUE_KINDS] }, status: { not: 'HUY' }, dueDate: { lt: asOf } },
    select: { id: true, number: true, title: true, severity: true, status: true, dueDate: true, createdAt: true, fixedAt: true, closedAt: true },
    orderBy: { dueDate: 'asc' },
  });
  const day = isoDay(asOf);
  const overdue = issues.filter((i) => overdueAt(i, day));
  const records: MetricRecord[] = overdue.map((i) => ({ loai: 'TON_TAI', id: i.id, nhan: `Tồn tại ${i.number} (${i.severity === 'NGHIEM_TRONG' ? 'nghiêm trọng' : i.severity === 'TRUNG_BINH' ? 'trung bình' : 'nhẹ'}): ${i.title.slice(0, 120)}`, ngay: isoDay(i.dueDate), giaTri: null, duongDan: linkPath('TON_TAI', { id: i.id, projectId }) }));
  return { tong: overdue.length, nghiemTrong: overdue.filter((i) => i.severity === 'NGHIEM_TRONG').length, records };
}

/** Sự cố (không hủy) xảy ra trong kỳ theo loại; số suýt xảy ra được báo. Quan sát nguồn ngoài chưa xác nhận không là sự cố nên không tính. */
export async function eventCountsOf(scoped: ScopedPrisma, projectId: string, from: Date, to: Date) {
  const events = await scoped.safetyEvent.findMany({
    where: { projectId, status: { not: 'HUY' }, occurredAt: { gte: vnStartOfDay(from), lt: vnEndOfDay(to) } },
    select: { id: true, kind: true, occurredAt: true },
  });
  const theoLoai: Record<string, number> = {};
  const theoThang: Record<string, Record<string, number>> = {};
  for (const e of events) {
    theoLoai[e.kind] = (theoLoai[e.kind] ?? 0) + 1;
    const month = vnIsoDay(e.occurredAt).slice(0, 7);
    const row = (theoThang[month] ??= {});
    row[e.kind] = (row[e.kind] ?? 0) + 1;
  }
  return { tong: events.length, suytXayRa: theoLoai.SUYT_XAY_RA ?? 0, theoLoai, theoThang };
}

/** Ngày dùng để tính chỉ số "tại một ngày" của kỳ: cuối kỳ, nhưng không quá hôm nay. */
export function asOfDay(to: Date, today: Date): Date {
  return to > today ? dayOf(isoDay(today)) : to;
}

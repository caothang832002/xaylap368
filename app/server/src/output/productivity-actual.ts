// M21-6 (docs/54 mục 4.6, 4.7): nạp "dòng – ngày" cho năng suất thực tế và bộ số liệu tham khảo từ nguồn gốc:
// - khối lượng: dòng nhật ký ĐÃ XÁC NHẬN (bỏ bản đã bị đính chính bằng bản đã xác nhận khác — như M2, M21-3, M21-5);
// - giờ công theo tổ, khối lượng tổ tự ghi (TimesheetQuantity), giờ máy theo máy: thẻ chấm công ĐÃ DUYỆT còn hiệu lực. Mọi tổ (của 368,
//   khoán, thầu phụ có chấm công) đều tính năng suất; bộ số liệu ghi rõ khi có tổ thầu phụ. Không đọc dòng công nhân từng người;
//   giờ công lấy từ dòng phân bổ (gộp theo tổ).
// - đơn vị chuẩn: hệ số gắn loại công việc của M21-1 (lineInfos của M21-5).
import { laborConfigOf, LABOR_SETTING_KEY } from '../labor/labor-calc.js';
import { parseQuantity } from '../money/money.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { workdaysOf } from './daily-unit-cost-calc.js';
import { lineInfos } from './daily-unit-cost.js';
import type { CrewKindValue, DayCost, LineDayFact } from './productivity-actual-calc.js';
import { convertQuantity } from './productivity-calc.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
const scaled = (q: { toFixed(digits: number): string }) => parseQuantity(q.toFixed(4)) ?? 0n;

/** Dòng – ngày của dự án trong [from, to] (from trống = từ đầu). Dùng client hệ thống; người gọi đã kiểm phạm vi dự án. */
export async function loadLineDayFacts(prisma: PrismaService, projectId: string, fromIso: string | null, toIso: string): Promise<LineDayFact[]> {
  const range = { ...(fromIso ? { gte: day(fromIso) } : {}), lte: day(toIso) };
  const labor = laborConfigOf((await prisma.appSetting.findUnique({ where: { key: LABOR_SETTING_KEY } }))?.value);
  const facts = new Map<string, LineDayFact>();
  const fact = (date: string, key: string) => {
    const k = `${date}|${key}`;
    let f = facts.get(k);
    if (!f) facts.set(k, (f = { date, boqLineKey: key, workTypeId: null, wbsNodeId: null, conversionFactor: null, quantity: 0n, standardQuantity: 0n, crews: new Map(), machines: new Map() }));
    return f;
  };

  const superseded = await prisma.siteDiary.findMany({ where: { projectId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } }, select: { correctsDiaryId: true } });
  const diaryLines = await prisma.siteDiaryWorkLine.findMany({
    where: { projectId, boqLineKey: { not: null }, quantity: { not: null }, diary: { projectId, status: 'DA_XAC_NHAN', date: range, id: { notIn: superseded.map((d) => d.correctsDiaryId!) } } },
    select: { boqLineKey: true, quantity: true, diary: { select: { date: true } } },
  });
  for (const l of diaryLines) fact(iso(l.diary.date), l.boqLineKey!).quantity += scaled(l.quantity!);

  const sheets = await prisma.timesheet.findMany({
    where: { projectId, status: 'DA_DUYET', supersededAt: null, date: range },
    select: {
      date: true, crewId: true, minutesPerWorkday: true,
      laborLines: { where: { boqLineKey: { not: null } }, select: { boqLineKey: true, regularMinutes: true, overtimeMinutes: true } },
      quantities: { where: { boqLineKey: { not: null } }, select: { boqLineKey: true, quantity: true } },
      machineLines: { where: { boqLineKey: { not: null } }, select: { boqLineKey: true, machineId: true, runMinutes: true, idleMinutes: true, machine: { select: { machineType: true } } } },
    },
  });
  const crewIds = [...new Set(sheets.map((s) => s.crewId))];
  const kinds = new Map(crewIds.length ? (await prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, kind: true } })).map((c) => [c.id, c.kind as CrewKindValue]) : []);
  for (const s of sheets) {
    const date = iso(s.date);
    const crewOf = (key: string) => {
      const f = fact(date, key);
      let c = f.crews.get(s.crewId);
      if (!c) f.crews.set(s.crewId, (c = { kind: kinds.get(s.crewId) ?? 'CUA_368', laborMinutes: 0, workdays: 0n, reportedQuantity: null }));
      return c;
    };
    for (const l of s.laborLines) {
      const minutes = l.regularMinutes + l.overtimeMinutes;
      if (minutes <= 0) continue;
      const c = crewOf(l.boqLineKey!);
      c.laborMinutes += minutes;
      c.workdays += workdaysOf(minutes, s.minutesPerWorkday ?? labor.phutMotCong);
    }
    for (const q of s.quantities) {
      const c = crewOf(q.boqLineKey!);
      c.reportedQuantity = (c.reportedQuantity ?? 0n) + scaled(q.quantity);
    }
    for (const m of s.machineLines) {
      const f = fact(date, m.boqLineKey!);
      const cur = f.machines.get(m.machineId) ?? { machineType: m.machine.machineType, runMinutes: 0, idleMinutes: 0 };
      cur.runMinutes += m.runMinutes;
      cur.idleMinutes += m.idleMinutes;
      f.machines.set(m.machineId, cur);
    }
  }

  const infos = await lineInfos(prisma, projectId, [...new Set([...facts.values()].map((f) => f.boqLineKey))]);
  for (const f of facts.values()) {
    const info = infos.get(f.boqLineKey);
    f.workTypeId = info?.workTypeId ?? null;
    f.wbsNodeId = info?.wbsNodeId ?? null;
    f.conversionFactor = info?.conversionFactor ?? null;
    f.standardQuantity = info?.conversionFactor ? convertQuantity(f.quantity, info.conversionFactor) : f.quantity;
  }
  return [...facts.values()].sort((a, b) => (a.date === b.date ? a.boqLineKey.localeCompare(b.boqLineKey) : a.date < b.date ? -1 : 1));
}

/** Vật tư và tiền trực tiếp của từng dòng – ngày từ bảng giá thành ngày (M21-5). */
export async function dailyCostsOf(prisma: PrismaService, projectId: string, keys: readonly string[]): Promise<Map<string, DayCost>> {
  const rows = keys.length ? await prisma.dailyUnitCost.findMany({ where: { projectId, boqLineKey: { in: [...keys] } } }) : [];
  return new Map(rows.map((r) => [
    `${iso(r.date)}|${r.boqLineKey}`,
    { amount: r.laborAmount + r.machineAmount + r.materialAmount, materials: new Map((r.materials as { vatTuId: string; soLuong: string }[]).map((m) => [m.vatTuId, parseQuantity(m.soLuong) ?? 0n])) },
  ]));
}

/** Hạng mục và mọi hạng mục con của nó. */
export async function wbsSubtree(prisma: PrismaService, projectId: string, rootId: string): Promise<Set<string>> {
  const nodes = await prisma.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true } });
  const out = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) if (n.parentId && out.has(n.parentId) && !out.has(n.id)) {
      out.add(n.id);
      grew = true;
    }
  }
  return out;
}

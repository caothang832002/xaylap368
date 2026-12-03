// M13-9 (docs/49 mục 4.4, 4.9; kiểm thử 7): sổ chi phí M12 tự gom từ THẺ CHẤM CÔNG ĐÃ DUYỆT — không công thức mới ngoài phép nhân
// của đặc tả:
// - CHAM_CONG (khoản mục mặc định NC): tổ có cách ghi THEO_CONG, mỗi dòng phân bổ giờ công → một bút toán:
//     tiền = (phút thường + phút làm thêm × hệ số làm thêm) ÷ số phút một công × đơn giá công hiệu lực tại ngày thẻ
//   (đơn giá riêng của công nhân, không thì nghề × bậc, không thì nghề — `laborRateAt`). Tổ thầu phụ, tổ khoán (KHONG_GHI) không ghi:
//   chi phí của họ đi qua hợp đồng giao thầu M4 hoặc hợp đồng khoán.
// - CA_MAY (khoản mục mặc định MTC): mỗi dòng giờ máy của MÁY CỦA 368 → một bút toán:
//     đơn giá theo GIỜ: tiền = (phút chạy + phút chờ × tỷ lệ giờ chờ) ÷ 60 × đơn giá giờ máy hiệu lực tại ngày thẻ
//       (tỷ lệ giờ chờ là cấu hình mayThiCong, mặc định 0 — giờ chờ không tính);
//     đơn giá theo CA: máy có giờ chạy trên thẻ tính MỘT ca cho thẻ đó (cùng cách đếm ca của đối chiếu thuê máy M13-6); nếu máy chạy
//       cho nhiều dòng công việc thì chia ca theo tỷ lệ phút chạy của dòng: tiền = đơn giá ca × phút chạy của dòng ÷ tổng phút chạy
//       của máy trên thẻ (phiên tự động quyết — ghi ở docs/49 mục 21).
//   Máy thuê không ghi ở đây (tiền thuê vào sổ qua hóa đơn nhà cung cấp, M13-6). Nhiên liệu từ kho vào sổ qua phiếu xuất (KHO_XUAT).
// - LÀM TRÒN: một lần ở mỗi bút toán, nửa lên đến 1 đồng — `roundMoney` với DEFAULT_ROUNDING của module tiền. Đây là số quản trị
//   nội bộ (đơn giá nội bộ của 368), không phải số của hợp đồng nên không theo quy tắc làm tròn của hợp đồng.
// - Thẻ chụp số phút một công, hệ số làm thêm, tỷ lệ giờ chờ lúc duyệt; thẻ duyệt trước M13-9 (chưa chụp) dùng cấu hình hiện hành.
// - Công nhân, máy thiếu đơn giá: không ghi bút toán, vào danh sách "thiếu đơn giá"; bổ sung đơn giá rồi ghi bù (đồng bộ lại thẻ).
// - Đính chính: thẻ cũ hết hiệu lực nên không còn sinh bút toán → phần đã ghi bị đảo; thẻ mới ghi theo nội dung mới (cost-posting.ts).
import { laborConfigOf, LABOR_SETTING_KEY, laborRateAt } from '../labor/labor-calc.js';
import { machineConfigOf, MACHINE_SETTING_KEY, machineRateAt } from '../machines/machine-calc.js';
import { DEFAULT_ROUNDING, roundMoney, RATE_SCALE, type Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import type { CostConfig } from './cost-calc.js';

type Db = ScopedPrisma | PrismaService;

export interface TimesheetExpectedEntry {
  source: 'CHAM_CONG' | 'CA_MAY';
  sourceId: string;
  entryDate: Date;
  wbsNodeId: string | null;
  costCode: string;
  amount: bigint;
  reference: string;
  description: string;
  /** M21-5: dòng BOQ của dòng phân bổ / dòng giờ máy. */
  boqLineKey: string | null;
}

/** Một dòng có giờ mà chưa có đơn giá hiệu lực tại ngày thẻ (không ghi bút toán). */
export interface MissingRate {
  loai: 'CONG_NHAN' | 'MAY';
  timesheetId: string;
  ngay: Date;
  doiTuongId: string;
  ma: string;
  ten: string;
  /** Nghề, bậc của công nhân (để kế toán biết bổ sung dòng đơn giá nào); loại máy của máy. */
  nhom: string;
  phut: number;
}

/** Tiền nhân công của một dòng phân bổ (docs/49 mục 4.9). Phút là số nguyên; hệ số phần vạn; làm tròn nửa lên một lần đến đồng. */
export function laborEntryAmount(regularMinutes: number, overtimeMinutes: number, overtimeFactorBp: number, minutesPerWorkday: number, rate: Money): Money {
  const weighted = BigInt(regularMinutes) * RATE_SCALE + BigInt(overtimeMinutes) * BigInt(overtimeFactorBp);
  return roundMoney(weighted * rate, BigInt(minutesPerWorkday) * RATE_SCALE, DEFAULT_ROUNDING);
}

/** Tiền ca máy theo GIỜ của một dòng giờ máy: (phút chạy + phút chờ × tỷ lệ) ÷ 60 × đơn giá giờ; làm tròn nửa lên một lần. */
export function machineHourAmount(runMinutes: number, idleMinutes: number, idleRatioBp: number, ratePerHour: Money): Money {
  const weighted = BigInt(runMinutes) * RATE_SCALE + BigInt(idleMinutes) * BigInt(idleRatioBp);
  return roundMoney(weighted * ratePerHour, 60n * RATE_SCALE, DEFAULT_ROUNDING);
}

/** Tiền ca máy theo CA của một dòng: một ca của máy trên thẻ chia theo phút chạy của dòng; làm tròn nửa lên một lần. */
export function machineShiftAmount(lineRunMinutes: number, machineRunMinutesOnSheet: number, ratePerShift: Money): Money {
  if (machineRunMinutesOnSheet <= 0 || lineRunMinutes <= 0) return 0n;
  return roundMoney(BigInt(lineRunMinutes) * ratePerShift, BigInt(machineRunMinutesOnSheet), DEFAULT_ROUNDING);
}

const ddmmyyyy = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

async function settings(db: Db) {
  const p = db as PrismaService;
  const rows = await p.appSetting.findMany({ where: { key: { in: [LABOR_SETTING_KEY, MACHINE_SETTING_KEY] } } });
  return { labor: laborConfigOf(rows.find((r) => r.key === LABOR_SETTING_KEY)?.value), machine: machineConfigOf(rows.find((r) => r.key === MACHINE_SETTING_KEY)?.value) };
}

/**
 * Bút toán lẽ ra phải có của một thẻ chấm công theo trạng thái hiện tại (rỗng nếu thẻ chưa duyệt hoặc đã bị đính chính thay), kèm
 * các dòng thiếu đơn giá. `source` chọn phần nhân công hay ca máy.
 */
export async function timesheetEntries(db: Db, config: CostConfig, timesheetId: string, source: 'CHAM_CONG' | 'CA_MAY'): Promise<{ projectId: string | null; entries: TimesheetExpectedEntry[]; missing: MissingRate[] }> {
  const p = db as PrismaService;
  const sheet = await p.timesheet.findUnique({ where: { id: timesheetId }, include: { laborLines: { orderBy: { sortOrder: 'asc' } }, machineLines: { orderBy: { sortOrder: 'asc' } } } });
  if (!sheet) return { projectId: null, entries: [], missing: [] };
  if (sheet.status !== 'DA_DUYET' || sheet.supersededAt) return { projectId: sheet.projectId, entries: [], missing: [] };
  const crew = await p.crew.findUnique({ where: { id: sheet.crewId }, select: { code: true, name: true, costMode: true } });
  const { labor, machine } = await settings(db);
  const reference = `Chấm công ${ddmmyyyy(sheet.date)} ${sheet.shift === 'CA_DEM' ? 'ca đêm' : 'ca ngày'} tổ ${crew?.code ?? ''}`.trim();
  const entries: TimesheetExpectedEntry[] = [];
  const missing: MissingRate[] = [];

  if (source === 'CHAM_CONG') {
    // Tổ thầu phụ, tổ khoán (KHONG_GHI): không ghi — tránh tính hai lần với hợp đồng giao thầu, hợp đồng khoán.
    if (crew?.costMode !== 'THEO_CONG') return { projectId: sheet.projectId, entries, missing };
    const lines = sheet.laborLines.filter((l) => l.regularMinutes + l.overtimeMinutes > 0);
    const workerIds = [...new Set(lines.map((l) => l.workerId))];
    const workers = workerIds.length ? await p.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, code: true, fullName: true, trade: true, grade: true } }) : [];
    const trades = [...new Set(workers.map((w) => w.trade))];
    const rates = workers.length
      ? await p.laborRate.findMany({ where: { OR: [{ workerId: { in: workerIds } }, { workerId: null, trade: { in: trades } }], effectiveFrom: { lte: sheet.date } }, orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }] })
      : [];
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    const minutesPerWorkday = sheet.minutesPerWorkday ?? labor.phutMotCong;
    const factor = sheet.overtimeFactorBp ?? labor.heSoLamThemPhanVan;
    for (const l of lines) {
      const w = workerOf.get(l.workerId);
      if (!w) continue;
      const found = laborRateAt(rates, w, sheet.date);
      if (!found) {
        missing.push({ loai: 'CONG_NHAN', timesheetId: sheet.id, ngay: sheet.date, doiTuongId: w.id, ma: w.code, ten: w.fullName, nhom: `${w.trade}${w.grade !== null ? ` bậc ${w.grade}` : ''}`, phut: l.regularMinutes + l.overtimeMinutes });
        continue;
      }
      const amount = laborEntryAmount(l.regularMinutes, l.overtimeMinutes, factor, minutesPerWorkday, found.rate.amount);
      if (amount === 0n) continue;
      entries.push({
        source, sourceId: `${sheet.id}/${l.id}`, entryDate: sheet.date, wbsNodeId: l.wbsNodeId, costCode: config.khoanMucTheoNguon.CHAM_CONG, amount, reference, boqLineKey: l.boqLineKey,
        description: `Nhân công ${w.code} ${w.fullName}${l.description ? ` — ${l.description}` : ''}`.slice(0, 500),
      });
    }
    return { projectId: sheet.projectId, entries, missing };
  }

  // CA_MAY: chỉ máy của 368; máy thuê ghi qua hóa đơn nhà cung cấp.
  const machineIds = [...new Set(sheet.machineLines.map((l) => l.machineId))];
  const machines = machineIds.length ? await p.machine.findMany({ where: { id: { in: machineIds } }, select: { id: true, code: true, name: true, machineType: true, ownership: true } }) : [];
  const own = new Map(machines.filter((m) => m.ownership === 'CUA_368').map((m) => [m.id, m]));
  const rates = own.size ? await p.machineRate.findMany({ where: { machineId: { in: [...own.keys()] }, effectiveFrom: { lte: sheet.date } } }) : [];
  const idleRatio = sheet.idleCostRatioBp ?? machine.tyLeGioChoPhanVan;
  const runOnSheet = new Map<string, number>();
  for (const l of sheet.machineLines) runOnSheet.set(l.machineId, (runOnSheet.get(l.machineId) ?? 0) + l.runMinutes);
  const reported = new Set<string>();
  for (const l of sheet.machineLines) {
    const m = own.get(l.machineId);
    if (!m) continue;
    const counted = l.runMinutes + (idleRatio > 0 ? l.idleMinutes : 0);
    if (counted <= 0) continue;
    const rate = machineRateAt(rates.filter((r) => r.machineId === m.id), sheet.date);
    if (!rate) {
      if (!reported.has(m.id)) missing.push({ loai: 'MAY', timesheetId: sheet.id, ngay: sheet.date, doiTuongId: m.id, ma: m.code, ten: m.name, nhom: m.machineType, phut: runOnSheet.get(m.id) ?? 0 });
      reported.add(m.id);
      continue;
    }
    const amount = rate.unit === 'CA' ? machineShiftAmount(l.runMinutes, runOnSheet.get(m.id) ?? 0, rate.amount) : machineHourAmount(l.runMinutes, l.idleMinutes, idleRatio, rate.amount);
    if (amount === 0n) continue;
    entries.push({
      source, sourceId: `${sheet.id}/${l.id}`, entryDate: sheet.date, wbsNodeId: l.wbsNodeId, costCode: config.khoanMucTheoNguon.CA_MAY, amount, reference, boqLineKey: l.boqLineKey,
      description: `Ca máy ${m.code} ${m.name}${l.description ? ` — ${l.description}` : ''}`.slice(0, 500),
    });
  }
  return { projectId: sheet.projectId, entries, missing };
}

// M19-6b (docs/52 mục 4.8): báo cáo "chênh lệch lương thực trả với chi phí nhân công nội bộ M13" theo dự án, tháng — CHỈ ĐỂ XEM, không
// ghi sổ, không sinh chứng từ.
// Quyết định khi đặc tả để ngỏ (ghi lại theo docs/02):
// - Lương thực trả của một (tháng, dự án) = tổng các phần PayrollCostSplit có `timesheetWork` (người có công từ thẻ chấm công M13 trong
//   tháng) của kỳ lương tháng đó đã chốt (DA_CHOT, DA_CHI), thuộc dự án đó. Phần về đơn vị của chính những người này gộp một dòng
//   "phần về đơn vị" (duAnId null) để tổng hai phía khớp đối chiếu được.
// - Chi phí nhân công nội bộ = số ĐÃ GHI SỔ chi phí M12 nguồn CHAM_CONG (đơn giá nội bộ M13) của các dòng giờ công trên thẻ chấm công có
//   ngày trong tháng, của công nhân nối với những nhân viên đó (Worker.employeeId) — cộng cả bút toán đảo (thẻ bị đính chính) nên ra số
//   ròng; dòng thiếu đơn giá chưa ghi sổ thì không tính (xem danh sách thiếu đơn giá của M13-9).
// - Chênh lệch = lương thực trả − chi phí nội bộ (dương: lương thực trả cao hơn đơn giá nội bộ). Tiền là số nguyên đồng, chỉ cộng trừ.
import type { PrismaService } from '../prisma/prisma.service.js';

export interface GapPart {
  thang: string;
  duAnId: string | null;
  nhanVienId: string;
  luong: bigint;
  noiBo: bigint;
}

export interface GapRow {
  thang: string;
  duAnId: string | null;
  soNguoi: number;
  luongThucTra: bigint;
  chiPhiNoiBo: bigint;
  chenhLech: bigint;
}

/** Gộp phần theo (tháng, dự án); xếp theo tháng rồi dự án (dòng "phần về đơn vị" cuối mỗi tháng). Hàm thuần. */
export function gapRows(parts: readonly GapPart[]): GapRow[] {
  const groups = new Map<string, { thang: string; duAnId: string | null; people: Set<string>; luong: bigint; noiBo: bigint }>();
  for (const p of parts) {
    const key = `${p.thang}|${p.duAnId ?? '~'}`;
    const g = groups.get(key) ?? { thang: p.thang, duAnId: p.duAnId, people: new Set<string>(), luong: 0n, noiBo: 0n };
    g.luong += p.luong;
    g.noiBo += p.noiBo;
    g.people.add(p.nhanVienId);
    groups.set(key, g);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, g]) => ({ thang: g.thang, duAnId: g.duAnId, soNguoi: g.people.size, luongThucTra: g.luong, chiPhiNoiBo: g.noiBo, chenhLech: g.luong - g.noiBo }));
}

const monthKey = (d: Date) => d.toISOString().slice(0, 7);

/** Các phần (tháng, dự án, nhân viên) của khoảng tháng [from, to] (ngày đầu tháng UTC). `projectId` lọc một dự án. */
export async function laborGapParts(p: PrismaService, from: Date, to: Date, projectId: string | null): Promise<GapPart[]> {
  const splits = await p.payrollCostSplit.findMany({
    where: { timesheetWork: true, period: { status: { in: ['DA_CHOT', 'DA_CHI'] }, month: { gte: from, lte: to } } },
    select: { employeeId: true, projectId: true, amount: true, period: { select: { month: true } } },
  });
  const parts = new Map<string, GapPart>();
  const part = (thang: string, duAnId: string | null, nhanVienId: string) => {
    const key = `${thang}|${duAnId ?? ''}|${nhanVienId}`;
    const cur = parts.get(key) ?? { thang, duAnId, nhanVienId, luong: 0n, noiBo: 0n };
    parts.set(key, cur);
    return cur;
  };
  const peopleOfMonth = new Map<string, Set<string>>();
  for (const s of splits) {
    const thang = monthKey(s.period.month);
    part(thang, s.projectId, s.employeeId).luong += s.amount;
    const set = peopleOfMonth.get(thang) ?? new Set<string>();
    set.add(s.employeeId);
    peopleOfMonth.set(thang, set);
  }
  const allPeople = [...new Set(splits.map((s) => s.employeeId))];
  if (allPeople.length) {
    const workers = await p.worker.findMany({ where: { employeeId: { in: allPeople } }, select: { id: true, employeeId: true } });
    const owner = new Map(workers.map((w) => [w.id, w.employeeId!]));
    const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0));
    const lines = workers.length
      ? await p.timesheetLaborLine.findMany({
          where: { workerId: { in: workers.map((w) => w.id) }, timesheet: { date: { gte: from, lte: end } } },
          select: { id: true, timesheetId: true, workerId: true, projectId: true, timesheet: { select: { date: true } } },
        })
      : [];
    const lineOf = new Map(lines.map((l) => [`${l.timesheetId}/${l.id}`, l]));
    const entries = lineOf.size
      ? await p.costEntry.findMany({ where: { source: 'CHAM_CONG', sourceId: { in: [...lineOf.keys()] } }, select: { sourceId: true, amount: true } })
      : [];
    for (const e of entries) {
      const l = lineOf.get(e.sourceId ?? '');
      if (!l) continue;
      const thang = monthKey(l.timesheet.date);
      const employeeId = owner.get(l.workerId);
      // Chỉ người có lương của tháng đó với dấu công thẻ M13 (cùng tập với phía lương).
      if (!employeeId || !peopleOfMonth.get(thang)?.has(employeeId)) continue;
      part(thang, l.projectId, employeeId).noiBo += e.amount;
    }
  }
  return [...parts.values()].filter((x) => projectId === null || x.duAnId === projectId);
}

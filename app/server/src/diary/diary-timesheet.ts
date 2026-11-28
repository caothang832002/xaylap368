// M13-9 (docs/49 mục 4.8; kiểm thử 13): nối nhật ký thi công (M2) với thẻ chấm công đã duyệt (M13).
// - "Lấy từ chấm công": gợi ý phần nhân lực (số người có mặt theo tổ, đơn vị thi công = đối tác của tổ) và thiết bị (máy, số giờ chạy)
//   từ các thẻ ĐÃ DUYỆT còn hiệu lực cùng dự án, ngày, ca. Chỉ là gợi ý: người lập sửa được, không bắt buộc; không đổi luật của nhật ký.
// - Thứ tự dòng: theo tên tổ, tên máy (cố định, không phụ thuộc thứ tự lập thẻ).
// - Lệch số người: tổng số lượng các dòng nhân lực của nhật ký so với số công nhân có mặt trên thẻ đã duyệt — chỉ hiện, không chặn.
// Không có đơn giá, số tiền.
import { formatQuantity, roundMoney } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { shiftCodeOf, shiftWhere, type ShiftConfig } from '../labor/shift-config.js';

type Db = ScopedPrisma | PrismaService;
type Shift = 'CA_NGAY' | 'CA_DEM';

export interface TimesheetSuggestion {
  soThe: number;
  nhanLuc: { toDoiId: string; ten: string; soLuong: string; donVi: string; donViThiCongId: string | null }[];
  thietBi: { mayId: string; ten: string; soLuong: string; donVi: string }[];
}

/** Phút → giờ dạng chuỗi tối đa 4 chữ số lẻ, bỏ số 0 thừa (làm tròn nửa lên ở chữ số lẻ thứ tư: 50 phút = "0.8333", 270 phút = "4.5"). */
export function minutesToHoursText(minutes: number): string {
  return formatQuantity(roundMoney(BigInt(minutes) * 10_000n, 60n)).replace(/\.?0+$/, '');
}

// GL-2: "cùng ca" so theo mã ca của danh mục cấu hình (ca 1 và ca 2 là hai ca khác nhau dù cùng là ca ngày).
async function approvedSheets(db: Db, projectId: string, date: Date, shiftCode: string, config: ShiftConfig) {
  return (db as PrismaService).timesheet.findMany({
    where: { projectId, date, ...shiftWhere(config, shiftCode), status: 'DA_DUYET', supersededAt: null },
    include: { workers: true, machineLines: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { createdAt: 'asc' },
  });
}

/** Gợi ý nhân lực, thiết bị cho nhật ký ngày `date`, ca có mã `shiftCode` từ thẻ chấm công đã duyệt. */
export async function suggestFromTimesheets(db: Db, projectId: string, date: Date, shiftCode: string, config: ShiftConfig): Promise<TimesheetSuggestion> {
  const p = db as PrismaService;
  const sheets = await approvedSheets(db, projectId, date, shiftCode, config);
  const crews = sheets.length ? await p.crew.findMany({ where: { id: { in: [...new Set(sheets.map((s) => s.crewId))] } }, select: { id: true, code: true, name: true, partnerId: true } }) : [];
  const crewOf = new Map(crews.map((c) => [c.id, c]));
  const byCrew = new Map<string, Set<string>>();
  for (const s of sheets) {
    const set = byCrew.get(s.crewId) ?? new Set<string>();
    for (const w of s.workers) if (w.attendance === 'CO_MAT') set.add(w.workerId);
    byCrew.set(s.crewId, set);
  }
  const nhanLuc = [...byCrew]
    .filter(([, set]) => set.size > 0)
    .map(([crewId, set]) => {
      const c = crewOf.get(crewId);
      return { toDoiId: crewId, ten: c ? (/^tổ(\s|$)/i.test(c.name) ? c.name : `Tổ ${c.name}`) : 'Tổ đội', soLuong: String(set.size), donVi: 'người', donViThiCongId: c?.partnerId ?? null };
    })
    .sort((a, b) => a.ten.localeCompare(b.ten, 'vi'));
  const minutes = new Map<string, number>();
  for (const s of sheets) for (const l of s.machineLines) minutes.set(l.machineId, (minutes.get(l.machineId) ?? 0) + l.runMinutes);
  const machines = minutes.size ? await p.machine.findMany({ where: { id: { in: [...minutes.keys()] } }, select: { id: true, code: true, name: true } }) : [];
  const machineOf = new Map(machines.map((m) => [m.id, m]));
  const thietBi = [...minutes]
    .filter(([, m]) => m > 0)
    .map(([mayId, m]) => {
      const machine = machineOf.get(mayId);
      return { mayId, ten: machine ? `${machine.name} (${machine.code})` : 'Máy', soLuong: minutesToHoursText(m), donVi: 'giờ' };
    })
    .sort((a, b) => a.ten.localeCompare(b.ten, 'vi'));
  return { soThe: sheets.length, nhanLuc, thietBi };
}

/**
 * Lệch số người giữa nhật ký và thẻ chấm công đã duyệt cùng dự án, ngày, ca (chỉ hiện). Chưa có thẻ đã duyệt thì null.
 * Số người của nhật ký = tổng số lượng các dòng nhân lực (người lập ghi theo người).
 */
export async function headcountGap(db: Db, diary: { projectId: string; date: Date; shift: Shift; shiftCode?: string | null; resources: { kind: string; quantity: { toString(): string } }[] }, config: ShiftConfig) {
  const sheets = await approvedSheets(db, diary.projectId, diary.date, shiftCodeOf(config, diary), config);
  if (!sheets.length) return null;
  const present = new Set<string>();
  for (const s of sheets) for (const w of s.workers) if (w.attendance === 'CO_MAT') present.add(w.workerId);
  const inDiary = diary.resources.filter((r) => r.kind === 'NHAN_LUC').reduce((sum, r) => sum + Number(r.quantity.toString()), 0);
  const gap = inDiary - present.size;
  return {
    soThe: sheets.length, soNguoiNhatKy: inDiary, soNguoiChamCong: present.size, lech: gap,
    thongBao: gap === 0 ? null : `Nhật ký ghi ${inDiary} người, thẻ chấm công đã duyệt có ${present.size} người có mặt (${gap > 0 ? 'nhiều hơn' : 'ít hơn'} ${Math.abs(gap)}). Chỉ để đối chiếu, không chặn xác nhận.`,
  };
}

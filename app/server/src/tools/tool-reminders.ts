// M31-11 (docs/64 mục 4.7; kiểm thử số 13; PL-55 mở rộng — CHUA-DOI-CHIEU):
// - HIEU_CHUAN_CONG_CU: cái thuộc loại cần hiệu chuẩn, trước hạn tiếp theo `congCu.soNgayNhacHieuChuan` ngày (mặc định 15) và quá hạn.
//   Khóa chống trùng = cái + hạn tiếp theo + mốc, nên mỗi mốc chỉ một dòng; ghi lần hiệu chuẩn mới thì khóa đổi theo hạn mới.
//   Cái chưa từng hiệu chuẩn không nhắc (chỉ hiện nhãn "chưa có hiệu chuẩn").
// - THU_HOI_CONG_CU: người giữ đã nghỉ việc (nhân viên M19 DA_NGHI, công nhân M13 ngừng hoạt động) hoặc tổ đội ngừng hoạt động mà còn giữ đồ
//   → nhắc mỗi ngày một lần (khóa theo ngày) đến khi thu hồi hoặc điều chuyển.
// Người nhận: người có CONG_CU_CAP_PHAT hoặc CONG_CU_DANH_MUC ở dự án của đồ (thủ kho, chỉ huy trưởng, phòng thiết bị). Tài khoản ngoài không nhận.
// - THU_HOI_CONG_CU (M31-11c, docs/64 mục 4.7 "Nhắc thu hồi"; kiểm thử số 13 phần nhắc): công nhân, nhân viên được điều động
//   (M13-8, M19-3) sang dự án khác hoặc về đơn vị mà còn giữ đồ của dự án cũ; tổ đội rời dự án (điều động về dự án đã kết thúc,
//   không còn điều động nào phủ hôm nay ở dự án đó) mà còn giữ đồ. Cùng khóa chống trùng theo ngày với nhắc nghỉ việc:
//   một món đồ chỉ một dòng mỗi ngày dù vừa nghỉ việc vừa đã đi dự án khác.
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { dayNo, HOLDING_STATUSES, type AssignmentStatus } from '../machines/dispatch-calc.js';
import { formatToolQuantity } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import { calibrationReminderLevel, latestCalibration, vnToday } from './tool-value-calc.js';

export interface ToolReminderItem {
  loai: 'HIEU_CHUAN_CONG_CU' | 'THU_HOI_CONG_CU';
  id: string;
  khoaId: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
}

/** Một điều động của người/tổ giữ đồ (M13-8, M19-3) — đủ để biết hôm nay họ ở đâu. */
export interface HolderAssignment {
  projectId: string | null;
  orgUnitId: string | null;
  status: AssignmentStatus;
  fromDate: Date;
  toDate: Date | null;
}

export type HolderMove = { kind: 'SANG_NOI_KHAC'; projectId: string | null; orgUnitId: string | null } | { kind: 'ROI_DU_AN' };

/**
 * M31-11c (docs/64 mục 4.7): người/tổ giữ đồ của dự án `toolProjectId` đã rời dự án đó chưa, tại ngày `today`.
 * - Còn điều động XAC_NHAN/DANG_O phủ hôm nay ở chính dự án đó → chưa rời (null), kể cả khi kiêm nhiệm nơi khác.
 * - Có điều động XAC_NHAN/DANG_O phủ hôm nay ở dự án khác hoặc về đơn vị → SANG_NOI_KHAC (nơi bắt đầu muộn nhất).
 * - Chỉ khi `crewLeft` (tổ đội): không còn điều động nào phủ hôm nay mà đã từng có điều động ở dự án đó và nó đã hết
 *   (KET_THUC, hoặc XAC_NHAN/DANG_O có ngày đến trước hôm nay) → ROI_DU_AN.
 * Công nhân, nhân viên không có điều động nào thì không suy ra gì (đồ cấp tại chỗ, không qua điều động).
 */
export function holderMoveAway(assignments: readonly HolderAssignment[], toolProjectId: string, today: Date, crewLeft: boolean): HolderMove | null {
  const n = dayNo(today);
  const covering = assignments
    .filter((a) => HOLDING_STATUSES.includes(a.status) && dayNo(a.fromDate) <= n && (a.toDate === null || dayNo(a.toDate) >= n))
    .sort((a, b) => b.fromDate.getTime() - a.fromDate.getTime());
  if (covering.some((a) => a.projectId === toolProjectId)) return null;
  if (covering.length) return { kind: 'SANG_NOI_KHAC', projectId: covering[0].projectId, orgUnitId: covering[0].orgUnitId };
  if (!crewLeft) return null;
  const endedHere = assignments.some(
    (a) => a.projectId === toolProjectId && dayNo(a.fromDate) <= n && (a.status === 'KET_THUC' || (HOLDING_STATUSES.includes(a.status) && a.toDate !== null && dayNo(a.toDate) < n)),
  );
  return endedHere ? { kind: 'ROI_DU_AN' } : null;
}

/** Số lượng trong câu nhắc: bỏ số 0 thừa sau dấu thập phân (6.0000 → 6, 1.5000 → 1.5). */
export function reminderQuantity(value: { toFixed(d: number): string }): string {
  return formatToolQuantity(value).replace(/\.?0+$/, '');
}

function isToolKeeper(me: UserContext, projectId: string | null): boolean {
  return can(me, 'CONG_CU_CAP_PHAT', projectId) || can(me, 'CONG_CU_DANH_MUC', projectId);
}

export async function toolReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<ToolReminderItem[]> {
  if (me.external) return [];
  const today = vnToday(at);
  const scoped = prisma.forUser(me);
  const cfg = await toolConfig(prisma);
  const out: ToolReminderItem[] = [];

  // --- Hiệu chuẩn
  const calTypes = await prisma.toolType.findMany({ where: { requiresCalibration: true }, select: { id: true, name: true } });
  if (calTypes.length) {
    const typeName = new Map(calTypes.map((t) => [t.id, t.name]));
    const items = (
      await scoped.toolItem.findMany({
        where: { toolTypeId: { in: calTypes.map((t) => t.id) }, condition: { notIn: ['THANH_LY', 'MAT'] } },
        select: { id: true, code: true, toolTypeId: true, projectId: true },
        take: 5000,
      })
    ).filter((i) => isToolKeeper(me, i.projectId));
    if (items.length) {
      const cals = await prisma.toolCalibration.findMany({
        where: { toolItemId: { in: items.map((i) => i.id) } },
        select: { toolItemId: true, date: true, result: true, nextDueDate: true, createdAt: true },
      });
      const byItem = new Map<string, typeof cals>();
      for (const c of cals) byItem.set(c.toolItemId, [...(byItem.get(c.toolItemId) ?? []), c]);
      for (const i of items) {
        const last = latestCalibration(byItem.get(i.id) ?? []);
        if (!last) continue;
        const muc = calibrationReminderLevel(today, last.nextDueDate, cfg.soNgayNhacHieuChuan);
        if (!muc) continue;
        const what = `Thiết bị ${i.code} (${typeName.get(i.toolTypeId) ?? 'công cụ'})`;
        out.push({
          loai: 'HIEU_CHUAN_CONG_CU',
          id: i.id,
          khoaId: `${i.id}:${last.nextDueDate.toISOString().slice(0, 10)}`,
          duAnId: i.projectId,
          hetHan: last.nextDueDate,
          muc,
          moTa: muc.kind === 'QUA_HAN' ? `${what}: quá hạn hiệu chuẩn, kiểm định — chưa đủ điều kiện đo` : `${what}: sắp đến hạn hiệu chuẩn, kiểm định`,
        });
      }
    }
  }

  // --- Thu hồi khi người giữ nghỉ việc / tổ đội ngừng hoạt động
  const [leftEmployees, inactiveWorkers, inactiveCrews] = await Promise.all([
    prisma.employee.findMany({ where: { status: 'DA_NGHI', userId: { not: null } }, select: { userId: true, fullName: true } }),
    prisma.worker.findMany({ where: { active: false }, select: { id: true, fullName: true } }),
    prisma.crew.findMany({ where: { active: false }, select: { id: true, name: true } }),
  ]);
  const leftUsers = new Map(leftEmployees.map((e) => [e.userId!, e.fullName]));
  const workers = new Map(inactiveWorkers.map((w) => [w.id, w.fullName]));
  const crews = new Map(inactiveCrews.map((c) => [c.id, c.name]));
  if (leftUsers.size || workers.size || crews.size) {
    const holderFilter = [
      ...(leftUsers.size ? [{ holderUserId: { in: [...leftUsers.keys()] } }] : []),
      ...(workers.size ? [{ holderWorkerId: { in: [...workers.keys()] } }] : []),
      ...(crews.size ? [{ holderCrewId: { in: [...crews.keys()] } }] : []),
    ];
    const [items, lots] = await Promise.all([
      scoped.toolItem.findMany({ where: { OR: holderFilter, condition: { notIn: ['THANH_LY', 'MAT'] } }, select: { id: true, code: true, projectId: true, holderUserId: true, holderWorkerId: true, holderCrewId: true }, take: 5000 }),
      scoped.toolLotBalance.findMany({ where: { OR: holderFilter, quantity: { gt: 0 } }, select: { id: true, toolTypeId: true, quantity: true, projectId: true, holderUserId: true, holderWorkerId: true, holderCrewId: true }, take: 5000 }),
    ]);
    const holderLabel = (r: { holderUserId: string | null; holderWorkerId: string | null; holderCrewId: string | null }) =>
      r.holderUserId ? `nhân viên ${leftUsers.get(r.holderUserId) ?? ''} đã nghỉ việc`
      : r.holderWorkerId ? `công nhân ${workers.get(r.holderWorkerId) ?? ''} đã ngừng làm`
      : `tổ đội ${crews.get(r.holderCrewId ?? '') ?? ''} đã ngừng hoạt động`;
    const day = today.toISOString().slice(0, 10);
    for (const i of items) {
      if (!isToolKeeper(me, i.projectId)) continue;
      out.push({
        loai: 'THU_HOI_CONG_CU', id: i.id, khoaId: `${i.id}:${day}`, duAnId: i.projectId, hetHan: today, muc: { kind: 'QUA_HAN', daysLeft: 0 },
        moTa: `Thu hồi công cụ ${i.code}: ${holderLabel(i)} còn giữ`,
      });
    }
    if (lots.length) {
      const typeNames = new Map((await prisma.toolType.findMany({ where: { id: { in: [...new Set(lots.map((l) => l.toolTypeId))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
      for (const l of lots) {
        if (!isToolKeeper(me, l.projectId)) continue;
        out.push({
          loai: 'THU_HOI_CONG_CU', id: l.id, khoaId: `${l.id}:${day}`, duAnId: l.projectId, hetHan: today, muc: { kind: 'QUA_HAN', daysLeft: 0 },
          moTa: `Thu hồi ${reminderQuantity(l.quantity)} ${typeNames.get(l.toolTypeId) ?? 'công cụ'}: ${holderLabel(l)} còn giữ`,
        });
      }
    }
  }
  await pushMovedHolderReminders(prisma, me, today, out);
  return out;
}

type HolderRow = { id: string; projectId: string | null; holderUserId: string | null; holderWorkerId: string | null; holderCrewId: string | null };

/** M31-11c: nhắc thu hồi khi người/tổ giữ đồ đã được điều động đi nơi khác, hoặc tổ đội rời dự án. */
async function pushMovedHolderReminders(prisma: PrismaService, me: UserContext, today: Date, out: ToolReminderItem[]): Promise<void> {
  const scoped = prisma.forUser(me);
  const already = new Set(out.filter((r) => r.loai === 'THU_HOI_CONG_CU').map((r) => r.id));
  const holderWhere = { projectId: { not: null }, OR: [{ holderUserId: { not: null } }, { holderWorkerId: { not: null } }, { holderCrewId: { not: null } }] };
  const [itemsAll, lotsAll] = await Promise.all([
    scoped.toolItem.findMany({ where: { ...holderWhere, condition: { notIn: ['THANH_LY', 'MAT'] } }, select: { id: true, code: true, projectId: true, holderUserId: true, holderWorkerId: true, holderCrewId: true }, take: 5000 }),
    scoped.toolLotBalance.findMany({ where: { ...holderWhere, quantity: { gt: 0 } }, select: { id: true, toolTypeId: true, quantity: true, projectId: true, holderUserId: true, holderWorkerId: true, holderCrewId: true }, take: 5000 }),
  ]);
  const keep = <T extends HolderRow>(r: T) => !already.has(r.id) && isToolKeeper(me, r.projectId);
  const items = itemsAll.filter(keep);
  const lots = lotsAll.filter(keep);
  if (!items.length && !lots.length) return;
  const rows: HolderRow[] = [...items, ...lots];

  // Nhân viên giữ đồ theo tài khoản; điều động NHAN_VIEN ghi theo hồ sơ nhân viên.
  const userIds = [...new Set(rows.map((r) => r.holderUserId).filter((x): x is string => !!x))];
  const employees = userIds.length ? await prisma.employee.findMany({ where: { userId: { in: userIds } }, select: { id: true, userId: true, fullName: true } }) : [];
  const empByUser = new Map(employees.map((e) => [e.userId!, e]));
  const workerIds = [...new Set(rows.map((r) => r.holderWorkerId).filter((x): x is string => !!x))];
  const crewIds = [...new Set(rows.map((r) => r.holderCrewId).filter((x): x is string => !!x))];
  const or = [
    ...(employees.length ? [{ employeeId: { in: employees.map((e) => e.id) } }] : []),
    ...(workerIds.length ? [{ workerId: { in: workerIds } }] : []),
    ...(crewIds.length ? [{ crewId: { in: crewIds } }] : []),
  ];
  if (!or.length) return;
  // Không qua lớp lọc: điều động sang dự án khác nằm ngoài phạm vi của thủ kho dự án cũ, nhưng chỉ dùng để biết "đã đi", tên nơi đến chỉ là tên.
  const assigns = await prisma.resourceAssignment.findMany({
    where: { OR: or, status: { in: ['XAC_NHAN', 'DANG_O', 'KET_THUC'] }, fromDate: { lte: today } },
    select: { projectId: true, orgUnitId: true, status: true, fromDate: true, toDate: true, employeeId: true, workerId: true, crewId: true },
  });
  const byKey = new Map<string, HolderAssignment[]>();
  const add = (k: string, a: HolderAssignment) => byKey.set(k, [...(byKey.get(k) ?? []), a]);
  for (const a of assigns) {
    const h: HolderAssignment = { projectId: a.projectId, orgUnitId: a.orgUnitId, status: a.status as AssignmentStatus, fromDate: a.fromDate, toDate: a.toDate };
    if (a.employeeId) add(`E:${a.employeeId}`, h);
    if (a.workerId) add(`W:${a.workerId}`, h);
    if (a.crewId) add(`C:${a.crewId}`, h);
  }
  const moveOf = (r: HolderRow): HolderMove | null => {
    const key = r.holderUserId ? (empByUser.get(r.holderUserId) ? `E:${empByUser.get(r.holderUserId)!.id}` : null) : r.holderWorkerId ? `W:${r.holderWorkerId}` : `C:${r.holderCrewId}`;
    if (!key || !r.projectId) return null;
    return holderMoveAway(byKey.get(key) ?? [], r.projectId, today, !!r.holderCrewId && !r.holderUserId && !r.holderWorkerId);
  };
  const moves = new Map<string, HolderMove>();
  for (const r of rows) {
    const m = moveOf(r);
    if (m) moves.set(r.id, m);
  }
  if (!moves.size) return;

  const moved = rows.filter((r) => moves.has(r.id));
  const projIds = [...new Set([...moves.values()].flatMap((m) => (m.kind === 'SANG_NOI_KHAC' && m.projectId ? [m.projectId] : [])))];
  const orgIds = [...new Set([...moves.values()].flatMap((m) => (m.kind === 'SANG_NOI_KHAC' && m.orgUnitId ? [m.orgUnitId] : [])))];
  const wIds = [...new Set(moved.map((r) => r.holderWorkerId).filter((x): x is string => !!x))];
  const cIds = [...new Set(moved.map((r) => r.holderCrewId).filter((x): x is string => !!x))];
  const lotTypeIds = [...new Set(lots.filter((l) => moves.has(l.id)).map((l) => l.toolTypeId))];
  const [projs, orgs, ws, cs, types] = await Promise.all([
    projIds.length ? prisma.project.findMany({ where: { id: { in: projIds } }, select: { id: true, name: true } }) : [],
    orgIds.length ? prisma.orgUnit.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : [],
    wIds.length ? prisma.worker.findMany({ where: { id: { in: wIds } }, select: { id: true, fullName: true } }) : [],
    cIds.length ? prisma.crew.findMany({ where: { id: { in: cIds } }, select: { id: true, name: true } }) : [],
    lotTypeIds.length ? prisma.toolType.findMany({ where: { id: { in: lotTypeIds } }, select: { id: true, name: true } }) : [],
  ]);
  const projName = new Map(projs.map((p) => [p.id, p.name]));
  const orgName = new Map(orgs.map((o) => [o.id, o.name]));
  const wName = new Map(ws.map((w) => [w.id, w.fullName]));
  const cName = new Map(cs.map((c) => [c.id, c.name]));
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const label = (r: HolderRow, m: HolderMove) => {
    const who = r.holderUserId ? `nhân viên ${empByUser.get(r.holderUserId)?.fullName ?? ''}` : r.holderWorkerId ? `công nhân ${wName.get(r.holderWorkerId) ?? ''}` : `tổ đội ${cName.get(r.holderCrewId ?? '') ?? ''}`;
    if (m.kind === 'ROI_DU_AN') return `${who} đã rời dự án`;
    const where = m.projectId ? `dự án ${projName.get(m.projectId) ?? 'khác'}` : `đơn vị ${orgName.get(m.orgUnitId ?? '') ?? ''}`;
    return `${who} đã được điều động sang ${where}`;
  };
  const day = today.toISOString().slice(0, 10);
  for (const i of items) {
    const m = moves.get(i.id);
    if (!m) continue;
    out.push({
      loai: 'THU_HOI_CONG_CU', id: i.id, khoaId: `${i.id}:${day}`, duAnId: i.projectId, hetHan: today, muc: { kind: 'QUA_HAN', daysLeft: 0 },
      moTa: `Thu hồi công cụ ${i.code}: ${label(i, m)}, còn giữ đồ của dự án`,
    });
  }
  for (const l of lots) {
    const m = moves.get(l.id);
    if (!m) continue;
    out.push({
      loai: 'THU_HOI_CONG_CU', id: l.id, khoaId: `${l.id}:${day}`, duAnId: l.projectId, hetHan: today, muc: { kind: 'QUA_HAN', daysLeft: 0 },
      moTa: `Thu hồi ${reminderQuantity(l.quantity)} ${typeName.get(l.toolTypeId) ?? 'công cụ'}: ${label(l, m)}, còn giữ đồ của dự án`,
    });
  }
}

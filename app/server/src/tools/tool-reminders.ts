// M31-11 (docs/64 mục 4.7; kiểm thử số 13; PL-55 mở rộng — CHUA-DOI-CHIEU):
// - HIEU_CHUAN_CONG_CU: cái thuộc loại cần hiệu chuẩn, trước hạn tiếp theo `congCu.soNgayNhacHieuChuan` ngày (mặc định 15) và quá hạn.
//   Khóa chống trùng = cái + hạn tiếp theo + mốc, nên mỗi mốc chỉ một dòng; ghi lần hiệu chuẩn mới thì khóa đổi theo hạn mới.
//   Cái chưa từng hiệu chuẩn không nhắc (chỉ hiện nhãn "chưa có hiệu chuẩn").
// - THU_HOI_CONG_CU: người giữ đã nghỉ việc (nhân viên M19 DA_NGHI, công nhân M13 ngừng hoạt động) hoặc tổ đội ngừng hoạt động mà còn giữ đồ
//   → nhắc mỗi ngày một lần (khóa theo ngày) đến khi thu hồi hoặc điều chuyển.
// Người nhận: người có CONG_CU_CAP_PHAT hoặc CONG_CU_DANH_MUC ở dự án của đồ (thủ kho, chỉ huy trưởng, phòng thiết bị). Tài khoản ngoài không nhận.
// (Nhắc khi điều động công nhân, nhân viên sang dự án khác: việc M31-11b.)
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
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
          moTa: `Thu hồi ${formatToolQuantity(l.quantity)} ${typeNames.get(l.toolTypeId) ?? 'công cụ'}: ${holderLabel(l)} còn giữ`,
        });
      }
    }
  }
  return out;
}

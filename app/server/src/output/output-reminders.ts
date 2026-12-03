// M21-3 (docs/54 mục 3.8, 4.2; mục 6 số 6): nhắc SAN_LUONG — đến ngày cấu hình trong tháng (mặc định 20) mà % hoàn thành kế hoạch
// tháng theo NHẬT KÝ (phần 368) dưới ngưỡng cấu hình (mặc định 50%) → nhắc giám đốc dự án, chỉ huy trưởng của dự án. Một lần mỗi tháng
// mỗi dự án: khóa nhắc theo dự án × tháng (lớp gửi nhắc M7-2 không gửi lại khóa đã gửi). Nội dung chỉ có %, không có số tiền.
// Tháng chưa có kế hoạch đã duyệt (kế hoạch tháng bằng 0) thì không nhắc.
import { can, type UserContext } from '../access/user-context.js';
import { today } from '../contracts/versioning.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ReminderLevel } from '../reminders/reminders.js';
import { belowMonthlyThreshold, completionBp, lastIsoOfMonth } from './output-actual-calc.js';
import { buildOutputReport } from './output-actual.controller.js';
import { outputConfig } from './output-config.js';
import { deviationMessage, type Evaluation } from './daily-unit-cost-calc.js';
import { lineInfos } from './daily-unit-cost.js';
import { buildLossReport } from './material-loss.js';
import { formatQuantity } from '../money/money.js';

/** Vai trò nhận nhắc sản lượng tháng (docs/54 mục 4.2). */
export const OUTPUT_REMINDER_ROLES = ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG'] as const;

export interface OutputReminder {
  loai: 'SAN_LUONG';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: ReminderLevel;
}

const percentText = (bp: number | null) => (bp === null ? '0%' : `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`);

export async function outputReminders(prisma: PrismaService, me: UserContext, at: Date = today()): Promise<OutputReminder[]> {
  if (me.external) return [];
  const config = await outputConfig(prisma);
  const atIso = at.toISOString().slice(0, 10);
  const year = Number(atIso.slice(0, 4));
  const month = Number(atIso.slice(5, 7));
  if (Number(atIso.slice(8, 10)) < config.ngayNhacSanLuongThang) return [];
  const roles = me.roles.filter((r) => (OUTPUT_REMINDER_ROLES as readonly string[]).includes(r.role));
  if (!roles.length) return [];
  const scoped = prisma.forUser(me);
  // Dự án có kế hoạch sản lượng đã duyệt của năm nay mà người này là giám đốc dự án / chỉ huy trưởng.
  const planned = await scoped.outputPlan.findMany({ where: { year, status: 'DA_DUYET' }, select: { projectId: true }, distinct: ['projectId'] });
  const projectIds = planned.map((p) => p.projectId).filter((id) => roles.some((r) => r.projectId === null || r.projectId === id));
  const items: OutputReminder[] = [];
  const due = new Date(`${lastIsoOfMonth(year, month)}T00:00:00.000Z`);
  for (const projectId of projectIds) {
    const report = await buildOutputReport(prisma, scoped, projectId, { year, measure: 'NHAT_KY' });
    const row = report.thang.find((t) => t.thang === month)!;
    if (!belowMonthlyThreshold(row.nhatKy, row.keHoach, config.nguongSanLuongThangPhanVan)) continue;
    const mm = `${String(month).padStart(2, '0')}/${year}`;
    items.push({
      loai: 'SAN_LUONG', id: projectId, khoaId: `${projectId}:${year}-${String(month).padStart(2, '0')}`, duAnId: projectId,
      moTa: `Sản lượng tháng ${mm} theo nhật ký đã xác nhận mới đạt ${percentText(completionBp(row.nhatKy, row.keHoach))} kế hoạch tháng (ngưỡng nhắc ${percentText(config.nguongSanLuongThangPhanVan)})`,
      hetHan: due,
      muc: { kind: 'MOC', moc: 0, daysLeft: Math.round((due.getTime() - new Date(`${atIso}T00:00:00.000Z`).getTime()) / 86_400_000) },
    });
  }
  return items;
}

// ---------------------------------------------------------------- M21-5: báo lệch giá thành ngày

/**
 * M21-5 (docs/54 mục 4.4; kiểm thử M21 số 10): báo lệch giá thành ngày cho chỉ huy trưởng, giám đốc dự án của dự án — đọc từ bảng tính
 * sẵn `DailyUnitCost` của hôm nay và hôm qua (lần tính theo giờ cấu hình và theo sự kiện đã ghi bảng). Một dòng một ngày một nhắc
 * (khóa dự án × ngày × dòng BOQ). Báo khi hao phí lệch ĐỎ, hoặc VÀNG liên tiếp đủ `soNgayLechLienTiepBao` ngày có hoạt động của dòng đó.
 * Người không có CHI_PHI_XEM: nội dung CHỈ có hao phí, và lệch đơn giá (tiền) không làm phát sinh nhắc. Người có CHI_PHI_XEM thấy thêm
 * đơn giá, dự toán và tiền lệch, và được nhắc cả khi chỉ đơn giá lệch.
 */
export async function dailyCostReminders(prisma: PrismaService, me: UserContext, at: Date = today()): Promise<OutputReminder[]> {
  if (me.external) return [];
  const roles = me.roles.filter((r) => (OUTPUT_REMINDER_ROLES as readonly string[]).includes(r.role));
  if (!roles.length) return [];
  const config = await outputConfig(prisma);
  const scoped = prisma.forUser(me);
  const from = new Date(at.getTime() - 86_400_000);
  const flagged = await scoped.dailyUnitCost.findMany({
    where: { date: { gte: from, lte: at }, OR: [{ consumptionLevel: { in: ['VANG', 'DO'] } }, { costLevel: { in: ['VANG', 'DO'] } }] },
    orderBy: [{ date: 'asc' }, { boqLineKey: 'asc' }],
  });
  const items: OutputReminder[] = [];
  const need = config.soNgayLechLienTiepBao;
  for (const row of flagged) {
    if (!roles.some((r) => r.projectId === null || r.projectId === row.projectId)) continue;
    const money = can(me, 'CHI_PHI_XEM', row.projectId);
    // N dòng gần nhất của dòng công việc này đến ngày đó (kể cả ngày đó) — đều vàng trở lên thì đủ "liên tiếp".
    const recent = need > 1 ? await scoped.dailyUnitCost.findMany({ where: { projectId: row.projectId, boqLineKey: row.boqLineKey, date: { lte: row.date } }, orderBy: { date: 'desc' }, take: need, select: { consumptionLevel: true, costLevel: true } }) : [row];
    const streak = (pick: (r: { consumptionLevel: string | null; costLevel: string | null }) => string | null) => recent.length >= need && recent.every((r) => pick(r) === 'VANG' || pick(r) === 'DO');
    const consumption = row.consumptionLevel === 'DO' || (row.consumptionLevel === 'VANG' && streak((r) => r.consumptionLevel));
    const cost = money && (row.costLevel === 'DO' || (row.costLevel === 'VANG' && streak((r) => r.costLevel)));
    if (!consumption && !cost) continue;
    const info = (await lineInfos(prisma, row.projectId, [row.boqLineKey])).get(row.boqLineKey);
    const label = info ? `${info.code ? `${info.code} ` : ''}${info.description}` : 'Dòng công việc';
    const dateIso = row.date.toISOString().slice(0, 10);
    items.push({
      loai: 'SAN_LUONG', id: row.id, khoaId: `${row.projectId}:${dateIso}:${row.boqLineKey}`, duAnId: row.projectId,
      moTa: `Giá thành ngày ${dateIso.split('-').reverse().join('/')} — ${deviationMessage({ label, unit: info?.unit ?? 'đv', standardUnit: info?.standardUnit ?? info?.unit ?? 'đv', evaluation: row.evaluation as unknown as Evaluation, money, thresholds: config })}`,
      hetHan: row.date,
      muc: { kind: 'MOC', moc: 0, daysLeft: Math.round((row.date.getTime() - at.getTime()) / 86_400_000) },
    });
  }
  return items;
}

// ---------------------------------------------------------------- M21-7: hao hụt vượt cho phép

/** Vai trò nhận nhắc hao hụt thi công và hao hụt kho (docs/54 mục 4.8). */
export const LOSS_REMINDER_ROLES = ['CHI_HUY_TRUONG', 'PHONG_VAT_TU'] as const;
export const WAREHOUSE_LOSS_REMINDER_ROLES = ['PHONG_VAT_TU', 'KE_TOAN', 'KE_TOAN_TRUONG'] as const;

/** Lượng vật tư dạng đọc của người Việt (dấu phẩy thập phân, bỏ số 0 thừa) — chỉ để hiển thị, không tính toán. */
const viQty = (v: bigint) => { const t = formatQuantity(v); return (t.includes('.') ? t.replace(/\.?0+$/, '') : t).replace('.', ','); };
const bpText = (bp: number | null) => (bp === null ? '—' : `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`);

/**
 * M21-7 (docs/54 mục 4.8; kiểm thử M21 số 13): nhắc SAN_LUONG khi
 * - tỷ lệ hao hụt thi công của một vật tư trong THÁNG (tổng các hạng mục) vượt hao hụt cho phép (chưa cấu hình: vượt ngưỡng mức 2 của M9)
 *   → chỉ huy trưởng, phòng vật tư của dự án;
 * - chênh lệch kiểm kê ÂM của một vật tư ở một kho của dự án trong tháng vượt hao hụt cho phép → phòng vật tư, kế toán.
 * Xét tháng trước và tháng hiện tại (đến hôm nay). Khóa nhắc theo dự án × tháng × vật tư (× kho), lớp gửi M7-2 không gửi lại.
 * Nội dung chỉ có lượng và tỷ lệ, không có tiền. Không chặn gì.
 */
export async function lossReminders(prisma: PrismaService, me: UserContext, at: Date = today()): Promise<OutputReminder[]> {
  if (me.external) return [];
  const site = me.roles.filter((r) => (LOSS_REMINDER_ROLES as readonly string[]).includes(r.role));
  const store = me.roles.filter((r) => (WAREHOUSE_LOSS_REMINDER_ROLES as readonly string[]).includes(r.role));
  if (!site.length && !store.length) return [];
  const scoped = prisma.forUser(me);
  const covers = (roles: typeof site, projectId: string) => roles.some((r) => r.projectId === null || r.projectId === projectId);
  // Chỉ xét dự án có định mức vật tư (hao hụt thi công) hoặc có kho công trình (hao hụt kho).
  const normed = (await scoped.materialNorm.findMany({ select: { projectId: true }, distinct: ['projectId'] })).map((p) => p.projectId);
  const stores = (await scoped.warehouse.findMany({ where: { projectId: { not: null } }, select: { projectId: true }, distinct: ['projectId'] })).map((p) => p.projectId!);
  const projectIds = [...new Set([...normed.filter((id) => covers(site, id)), ...stores.filter((id) => covers(store, id))])];
  if (!projectIds.length) return [];
  const atIso = at.toISOString().slice(0, 10);
  const y = Number(atIso.slice(0, 4));
  const m = Number(atIso.slice(5, 7));
  const months = [m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 }, { y, m }];
  const items: OutputReminder[] = [];
  for (const projectId of projectIds) {
    for (const mo of months) {
      const mm = `${String(mo.m).padStart(2, '0')}/${mo.y}`;
      const monthKey = `${mo.y}-${String(mo.m).padStart(2, '0')}`;
      const from = new Date(`${monthKey}-01T00:00:00.000Z`);
      const last = new Date(`${lastIsoOfMonth(mo.y, mo.m)}T00:00:00.000Z`);
      const to = last.getTime() < at.getTime() ? last : at;
      const report = await buildLossReport(prisma, scoped, projectId, { from, to });
      const due = last;
      const level = { kind: 'MOC' as const, moc: 0, daysLeft: Math.round((due.getTime() - at.getTime()) / 86_400_000) };
      if (covers(site, projectId)) {
        for (const r of report.totals) {
          if (r.level !== 'DO') continue;
          const mat = report.materials.get(r.materialId);
          items.push({
            loai: 'SAN_LUONG', id: `${projectId}:${monthKey}:${r.materialId}`, khoaId: `${projectId}:${monthKey}:HAO_HUT:${r.materialId}`, duAnId: projectId, hetHan: due, muc: level,
            moTa: `Hao hụt thi công tháng ${mm} — ${mat?.name ?? 'vật tư'}: hao hụt ${viQty(r.loss!)} ${mat?.unit ?? ''} trên được phép ${viQty(r.allowed!)} (${bpText(r.rateBp)}), vượt cho phép ${bpText(r.allowance ? r.allowance.allowanceBp : report.setting.approveBp - 10_000)}${r.site.counted ? '' : ' — chưa trừ tồn hiện trường'}`,
          });
        }
      }
      if (covers(store, projectId)) {
        for (const w of report.warehouse) {
          if (!w.over) continue;
          const mat = report.materials.get(w.materialId);
          items.push({
            loai: 'SAN_LUONG', id: `${projectId}:${monthKey}:${w.warehouseId}:${w.materialId}`, khoaId: `${projectId}:${monthKey}:HAO_HUT_KHO:${w.warehouseId}:${w.materialId}`, duAnId: projectId, hetHan: due, muc: level,
            moTa: `Hao hụt kho tháng ${mm} — ${report.warehouseNames.get(w.warehouseId) ?? 'kho'}, ${mat?.name ?? 'vật tư'}: kiểm kê thiếu ${viQty(-w.difference)} ${mat?.unit ?? ''} trên tồn sổ ${viQty(w.bookQuantity)} (${bpText(w.rateBp === null ? null : -w.rateBp)})`,
          });
        }
      }
    }
  }
  return items;
}

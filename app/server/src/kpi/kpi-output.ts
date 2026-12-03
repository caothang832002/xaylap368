// M21-11b (docs/54 mục 10 — điểm sửa docs/51 M18; kiểm thử M21 số 15): bốn chỉ tiêu tự động mới của thư viện M18, đọc số của M21.
// Không công thức mới: mỗi chỉ tiêu gọi đúng hàm đang dùng ở màn hình Sản lượng, Hiệu quả, Hao hụt để bấm số nào cũng ra cùng số.
// - SAN_LUONG_KY: sản lượng theo nhật ký đã xác nhận, phần 368 (hàm chia liên danh áp trên từng ô hợp đồng × tháng như báo cáo kế hoạch –
//   thực hiện M21-3), ngày nhật ký trong kỳ. Che theo SAN_LUONG_XEM (người không có quyền: giá trị và số từng bản ghi là null).
// - HOAN_THANH_KE_HOACH_SAN_LUONG: % hoàn thành kế hoạch (phần vạn) của các THÁNG kỳ phủ (tháng của ngày đầu đến tháng của ngày cuối),
//   lấy đúng cột kế hoạch và thước đo cấu hình của báo cáo kế hoạch – thực hiện (`buildOutputReport`). Kỳ không trọn tháng thì vẫn tính
//   trọn các tháng đó (kế hoạch chỉ lập theo tháng) — ghi trong ghi chú. Số tiền từng tháng che theo SAN_LUONG_XEM, % không che (như M21-3).
// - TY_SUAT_LAI_GOP: lãi gộp ÷ doanh thu (phần vạn, làm tròn một lần) của các tháng kỳ phủ, tháng đã chốt đọc bản chốt, tháng chưa chốt
//   tính trực tiếp (như màn hình Hiệu quả M21-4). Che theo HIEU_QUA_XEM; dự án có chi phí thầu phụ mà người xem không có
//   XEM_DON_GIA_GIAO_THAU thì cũng che (như báo cáo Hiệu quả).
// - HAO_HUT_VUOT: số vật tư có tỷ lệ hao hụt thi công trong kỳ vượt hao hụt cho phép (mức DO của bảng hao hụt M21-7, cùng điều kiện với
//   nhắc SAN_LUONG hao hụt). Chỉ lượng và tỷ lệ, không tiền.
import { can } from '../access/user-context.js';
import { formatQuantity, type Money } from '../money/money.js';
import { buildOutputReport } from '../output/output-actual.controller.js';
import { completionBp, groupedByMeasure, lastIsoOfMonth } from '../output/output-actual-calc.js';
import { contractShare, loadContractFacts } from '../output/output-actual-queries.js';
import { outputConfig } from '../output/output-config.js';
import { buildLossReport } from '../output/material-loss.js';
import { costOf, emptyMonth, profitOf } from '../output/profit-calc.js';
import { closedMonths, liveMonths, mainContractsOfProject } from '../output/profit-queries.js';
import type { KpiContext, KpiRecord, KpiResult } from './kpi-library.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const mk = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;
const viMonth = (key: string) => `${key.slice(5, 7)}/${key.slice(0, 4)}`;
const bpText = (bp: number | null) => (bp === null ? '—' : `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`);

/** Các tháng (YYYY-MM) mà kỳ [from, to] phủ, theo thứ tự. */
export function monthsCovered(from: Date, to: Date): string[] {
  const out: string[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth() + 1;
  const endKey = iso(to).slice(0, 7);
  for (let guard = 0; guard < 1200; guard += 1) {
    const key = mk(y, m);
    if (key > endKey) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** SAN_LUONG_KY — sản lượng theo nhật ký đã xác nhận trong kỳ, phần 368. */
export async function sanLuongKy(ctx: KpiContext): Promise<KpiResult> {
  const fromIso = iso(ctx.from);
  const toIso = iso(ctx.to);
  const records: KpiRecord[] = [];
  let total = 0n;
  for (const contract of await mainContractsOfProject(ctx.scoped, ctx.projectId)) {
    const { share } = await contractShare(ctx.prisma, ctx.scoped, contract);
    const loaded = await loadContractFacts(ctx.scoped, contract, ctx.from, ctx.to);
    const diary = loaded.facts.filter((f) => f.measure === 'NHAT_KY');
    // Phần 368 theo ô tháng (cùng cách báo cáo kế hoạch – thực hiện), để tổng khớp số trên màn hình Sản lượng.
    for (const amount of groupedByMeasure(diary, fromIso, toIso, (f) => f.date.slice(0, 7), share).values()) total += amount.NHAT_KY;
    // Bản ghi gốc: từng nhật ký, giá trị phần 368 của chính nhật ký đó (có thể lệch tổng vài đồng do làm tròn chia liên danh theo ô tháng).
    const bySource = new Map<string, Money>();
    for (const f of diary) bySource.set(f.sourceId, (bySource.get(f.sourceId) ?? 0n) + f.amount);
    for (const [id, amount] of bySource) {
      const label = loaded.labels.get(id);
      records.push({ loai: 'NHAT_KY', id, nhan: `${label?.nhan ?? 'Nhật ký'} — hợp đồng ${contract.number}`, ngay: label?.ngay ?? null, giaTri: share(amount).toString(), duongDan: `du-an/${ctx.projectId}/san-luong` });
    }
  }
  records.sort((a, b) => (a.ngay ?? '').localeCompare(b.ngay ?? ''));
  if (!can(ctx.me, 'SAN_LUONG_XEM', ctx.projectId)) return { value: null, records: records.map((r) => ({ ...r, giaTri: null })), masked: true };
  return { value: total, records, masked: false, note: 'Chỉ nhật ký đã xác nhận, đơn giá phiên bản hợp đồng hiệu lực tại ngày nhật ký, phần của 368.' };
}

/** HOAN_THANH_KE_HOACH_SAN_LUONG — % hoàn thành kế hoạch sản lượng của các tháng kỳ phủ. */
export async function hoanThanhKeHoachSanLuong(ctx: KpiContext): Promise<KpiResult> {
  const months = monthsCovered(ctx.from, ctx.to);
  const visible = can(ctx.me, 'SAN_LUONG_XEM', ctx.projectId);
  let plan = 0n;
  let actual = 0n;
  let measureLabel = '';
  const records: KpiRecord[] = [];
  for (const year of [...new Set(months.map((k) => Number(k.slice(0, 4))))]) {
    const report = await buildOutputReport(ctx.prisma, ctx.scoped, ctx.projectId, { year });
    measureLabel = report.nhanThuocDo;
    const pick = (r: (typeof report.thang)[number]) => (report.thuocDoTinhPhanTram === 'NHAT_KY' ? r.nhatKy : report.thuocDoTinhPhanTram === 'NGHIEM_THU' ? r.nghiemThu : r.thanhToan);
    for (const row of report.thang) {
      const key = mk(year, row.thang);
      if (!months.includes(key)) continue;
      plan += row.keHoach;
      actual += pick(row);
      records.push({
        loai: 'SAN_LUONG_THANG', id: `${ctx.projectId}:${key}`,
        nhan: `Tháng ${viMonth(key)}: hoàn thành ${bpText(row.tyLeHoanThanhPhanVan)}${visible ? ` (thực hiện ${pick(row).toString()} / kế hoạch ${row.keHoach.toString()} đồng)` : ''}`,
        ngay: lastIsoOfMonth(year, row.thang), giaTri: row.tyLeHoanThanhPhanVan === null ? null : String(row.tyLeHoanThanhPhanVan), duongDan: `du-an/${ctx.projectId}/san-luong`,
      });
    }
  }
  if (plan <= 0n) return { value: null, records, masked: false, note: 'Các tháng của kỳ chưa có kế hoạch sản lượng đã duyệt.' };
  return { value: BigInt(completionBp(actual, plan)!), records, masked: false, note: `Thực hiện ${measureLabel} chia kế hoạch đã duyệt hiệu lực, tính trọn các tháng của kỳ (kế hoạch lập theo tháng), phần của 368.` };
}

/** TY_SUAT_LAI_GOP — tỷ suất lãi gộp của các tháng kỳ phủ (bản chốt nếu đã chốt). */
export async function tySuatLaiGop(ctx: KpiContext): Promise<KpiResult> {
  if (!can(ctx.me, 'HIEU_QUA_XEM', ctx.projectId)) return { value: null, records: [], masked: true };
  if (!can(ctx.me, 'XEM_DON_GIA_GIAO_THAU', ctx.projectId) && (await ctx.scoped.costEntry.count({ where: { projectId: ctx.projectId, source: 'THAU_PHU' } })) > 0) {
    return { value: null, records: [], masked: true, note: 'Dự án có chi phí thầu phụ: cần quyền xem đơn giá giao thầu.' };
  }
  const months = monthsCovered(ctx.from, ctx.to);
  const config = await outputConfig(ctx.prisma);
  const [live, closed] = await Promise.all([liveMonths(ctx.prisma, ctx.scoped, ctx.projectId, lastIsoOfMonth(Number(months.at(-1)!.slice(0, 4)), Number(months.at(-1)!.slice(5, 7))), config.coSoDoanhThu), closedMonths(ctx.scoped, ctx.projectId)]);
  let revenue = 0n;
  let cost = 0n;
  let vatNotSplit = false;
  const records: KpiRecord[] = [];
  for (const key of months) {
    const fig = closed.get(key)?.figures ?? live.get(key) ?? emptyMonth(key);
    const c = costOf(fig);
    revenue += fig.revenue;
    cost += c;
    if (fig.vatNotSplit) vatNotSplit = true;
    const p = profitOf(fig.revenue, c);
    records.push({ loai: 'HIEU_QUA_THANG', id: `${ctx.projectId}:${key}`, nhan: `Tháng ${viMonth(key)}${closed.has(key) ? ' (đã chốt)' : ' (chưa chốt)'}: lãi gộp ${p.laiGop.toString()} đồng, tỷ suất ${bpText(p.tySuatLaiGopPhanVan)}`, ngay: lastIsoOfMonth(Number(key.slice(0, 4)), Number(key.slice(5, 7))), giaTri: p.laiGop.toString(), duongDan: `du-an/${ctx.projectId}/hieu-qua` });
  }
  const { tySuatLaiGopPhanVan } = profitOf(revenue, cost);
  const note = `Số quản trị, không phải số kế toán. Doanh thu phần 368 theo cơ sở cấu hình${vatNotSplit ? '; có hợp đồng chưa tách thuế GTGT' : ''}.`;
  if (tySuatLaiGopPhanVan === null) return { value: null, records, masked: false, note: `${note} Kỳ chưa có doanh thu.` };
  return { value: BigInt(tySuatLaiGopPhanVan), records, masked: false, note };
}

/** HAO_HUT_VUOT — số vật tư vượt hao hụt cho phép trong kỳ. */
export async function haoHutVuot(ctx: KpiContext): Promise<KpiResult> {
  const report = await buildLossReport(ctx.prisma, ctx.scoped, ctx.projectId, { from: ctx.from, to: ctx.to });
  const over = report.totals.filter((r) => r.level === 'DO');
  const qty = (v: bigint | null) => {
    if (v === null) return '—';
    const t = formatQuantity(v);
    return (t.includes('.') ? t.replace(/\.?0+$/, '') : t).replace('.', ',');
  };
  const records: KpiRecord[] = over.map((r) => {
    const m = report.materials.get(r.materialId);
    return { loai: 'VAT_TU_HAO_HUT', id: r.materialId, nhan: `${m?.name ?? 'Vật tư'}: hao hụt ${qty(r.loss)} ${m?.unit ?? ''} trên được phép ${qty(r.allowed)} (${bpText(r.rateBp)})${r.site.counted ? '' : ' — chưa trừ tồn hiện trường'}`, ngay: iso(ctx.to), giaTri: null, duongDan: `du-an/${ctx.projectId}/san-luong/hao-hut` };
  });
  return { value: BigInt(over.length), records, masked: false, note: 'Vượt hao hụt cho phép (chưa cấu hình thì theo ngưỡng mức 2 của định mức kho), tổng các hạng mục của dự án trong kỳ.' };
}

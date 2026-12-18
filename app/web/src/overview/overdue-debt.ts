// GY-0004: hàm thuần của bảng công nợ phải thu quá hạn (pages/OverdueDebtPage.tsx) — chỉ lọc, xếp, cộng hiển thị từ dòng máy chủ trả ở
// GET /cong-no; tiền là số nguyên đồng (BigInt).
import { toBigIntValue } from '../components/ui';
import type { CompanyDebtReport } from './dashboard-v2';
import type { OverviewProject } from './model';

export interface OverdueRow {
  hopDongId: string;
  soHopDong: string;
  duAnId: string;
  maDuAn: string;
  tenDuAn: string;
  doiTac: string | null;
  conLai368: string;
  quaHan368: string;
}

/** Hợp đồng nhận thầu có phần quá hạn của 368 > 0, thuộc các dự án đang xem; xếp theo mã dự án, trong dự án thì quá hạn nhiều lên trước. */
export function overdueRows(debt: Pick<CompanyDebtReport, 'dong'>, projects: readonly Pick<OverviewProject, 'duAnId' | 'ma' | 'ten'>[]): OverdueRow[] {
  const byId = new Map(projects.map((p) => [p.duAnId, p]));
  return (debt.dong ?? [])
    .flatMap((d) => {
      const project = byId.get(d.duAnId);
      if (!project || d.loaiCongNo !== 'PHAI_THU' || toBigIntValue(d.quaHan368) <= 0n) return [];
      return [{ hopDongId: d.hopDongId, soHopDong: d.soHopDong, duAnId: d.duAnId, maDuAn: project.ma, tenDuAn: project.ten, doiTac: d.doiTac?.trim() || null, conLai368: d.conLai368, quaHan368: d.quaHan368 }];
    })
    .sort((a, b) => {
      const byProject = a.maDuAn.localeCompare(b.maDuAn, 'vi');
      const diff = toBigIntValue(b.quaHan368) - toBigIntValue(a.quaHan368);
      return byProject || (diff > 0n ? 1 : diff < 0n ? -1 : a.soHopDong.localeCompare(b.soHopDong, 'vi'));
    });
}

export function overdueTotal(rows: readonly Pick<OverdueRow, 'quaHan368'>[]): string {
  return rows.reduce((sum, r) => sum + toBigIntValue(r.quaHan368), 0n).toString();
}

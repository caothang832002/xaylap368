// GY-0004 (phiếu góp ý 18/12/2026; docs/50 mục 7): bảng công nợ phải thu quá hạn toàn công ty, theo dự án và hợp đồng — nơi ô "Phải thu đã quá
// hạn" ở Tổng quan mở ra. Số của từng hợp đồng là số máy chủ trả ở GET /cong-no (không tính lại); tên dự án và bộ lọc giai đoạn, khu vực,
// đội lấy theo GET /tong-quan để bảng gồm đúng các dự án của ô số vừa bấm.
import { Banknote, TriangleAlert } from 'lucide-react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Breadcrumb, DataTable, Kpi, KpiRow, Notice, PageHeader, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { unitFilterParams } from '../org/model';
import type { CompanyDebtReport } from '../overview/dashboard-v2';
import { overviewHref, readOverviewFilters } from '../overview/filter-url';
import { partialNote, visibleTotal, type Overview } from '../overview/model';
import { overdueRows, overdueTotal, type OverdueRow } from '../overview/overdue-debt';
import { href } from '../router';

export function OverdueDebtPage() {
  const filters = readOverviewFilters(window.location.hash);
  const query = new URLSearchParams([...(filters.phase ? [['giaiDoan', filters.phase]] : []), ...unitFilterParams(filters.unit)]).toString();
  const overview = useLoad(() => api.get<Overview>(`/tong-quan${query ? `?${query}` : ''}`), [query]);
  const debt = useLoad(() => api.get<CompanyDebtReport>('/cong-no'), []);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Tổng quan', href: overviewHref('tien', filters) }, { label: 'Phải thu đã quá hạn' }]} />
      <PageHeader title="Công nợ phải thu đã quá hạn" />
      {query && <p className="ui-chu-phu">Đang theo bộ lọc giai đoạn, khu vực, đội đã chọn ở Tổng quan.</p>}
      <Status state={overview}>{(o) => <Status state={debt}>{(d) => <OverdueView overview={o} debt={d} />}</Status>}</Status>
    </section>
  );
}

function OverdueView({ overview, debt }: { overview: Overview; debt: CompanyDebtReport }) {
  const rows = overdueRows(debt, overview.duAn);
  const total = overdueTotal(rows);
  const shown = visibleTotal(overview.tong, 'phaiThuQuaHan368', overview.duAn.length);
  const part = partialNote(overview.tong, 'phaiThuQuaHan368', overview.duAn.length);
  const columns: Column<OverdueRow>[] = [
    { key: 'du-an', header: 'Dự án', wide: true, render: (r) => <a href={href(`du-an/${r.duAnId}`)}>{r.maDuAn} — {r.tenDuAn}</a> },
    { key: 'hop-dong', header: 'Hợp đồng', render: (r) => <a href={href(`du-an/${r.duAnId}/dong-tien/cong-no/${r.hopDongId}`)}>{r.soHopDong}</a> },
    { key: 'doi-tac', header: 'Chủ đầu tư, bên giao thầu', render: (r) => r.doiTac ?? '—' },
    { key: 'con-lai', header: 'Còn phải thu — phần của 368 (đồng)', numeric: true, render: (r) => formatMoney(r.conLai368) },
    { key: 'qua-han', header: 'Đã quá hạn — phần của 368 (đồng)', numeric: true, render: (r) => <strong>{formatMoney(r.quaHan368)}</strong> },
  ];
  return (
    <>
      <KpiRow>
        <Kpi label="Phải thu đã quá hạn" value={`${formatMoney(total)} đ`} tone={total === '0' ? 'dat' : 'loi'} note={`phần của 368, tính đến ${formatDate(debt.ngay)}`} icon={<TriangleAlert />} />
        <Kpi label="Hợp đồng có khoản quá hạn" value={rows.length} tone={rows.length ? 'cho' : 'dat'} icon={<Banknote />} />
      </KpiRow>
      {part && <Notice tone="tin" passive>{part}: các dự án còn lại bạn không được xem công nợ.</Notice>}
      {shown !== null && shown !== total && (
        <Notice tone="tin" passive>
          Ô số ở Tổng quan là {formatMoney(shown)} đ: dự án đã nhập số đầu kỳ thì Tổng quan chỉ tính quá hạn cho các khoản sau ngày chốt đầu kỳ, còn bảng này liệt kê mọi khoản quá hạn của hợp đồng.
        </Notice>
      )}
      <DataTable
        caption="Công nợ phải thu đã quá hạn theo dự án, hợp đồng"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.hopDongId}
        empty={{ title: 'Không có khoản phải thu nào quá hạn.', hint: 'Hạn tính theo hạn thanh toán của từng kỳ. Công nợ chưa đến hạn xem ở Dòng tiền của từng dự án.' }}
      />
      <p className="ui-chu-phu ui-chu-nho">Bấm số hợp đồng để xem từng kỳ, hạn thanh toán và tuổi nợ.</p>
    </>
  );
}

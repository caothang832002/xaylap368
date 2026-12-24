// M14-3 (docs/51 mục M14.6 màn hình 1): CHỜ TÔI DUYỆT — mọi chứng từ đang chờ đúng tôi (hoặc người tôi được ủy quyền duyệt thay), lọc theo
// loại và dự án (máy chủ lọc). Mỗi dòng: loại, chứng từ, dự án, số tiền (máy chủ che như phân hệ gốc), người trình, chờ bao lâu, cấp mấy/mấy;
// bấm "Mở" sang trang chứng từ gốc để duyệt (phân hệ gốc giữ nút duyệt). Dùng bộ thành phần chung (docs/60).
import { Hourglass, Inbox as InboxIcon, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { Card, DataTable, Kpi, KpiRow, PageHeader, SelectInput, StatusBadge, PagedDataTable, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { ApprovalTabs } from '../approvals/ApprovalTabs';
import { documentPath, inboxLevelText, waitText, type Inbox, type InboxItem } from '../approvals/model';
import { href } from '../router';
import { EMPTY_UNIT_FILTER, unitFilterParams, type UnitFilter } from '../org/model';
import { RegionFilter } from '../org/RegionFilter';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

/** Quá số giờ này (một ngày làm việc) thì tô màu chờ — mốc nhắc thật theo từng cấp do máy chủ tính ở trung tâm nhắc hạn. */
const LONG_WAIT_HOURS = 24;

export function ApprovalInboxPage() {
  const [filters, setFilters] = useState({ loai: '', duAnId: '' });
  // M32-4 (docs/67 mục 6.4): bộ lọc Khu vực, Đội.
  const [unitFilter, setUnitFilter] = useState<UnitFilter>(EMPTY_UNIT_FILTER);
  const query = new URLSearchParams([...Object.entries(filters).filter(([, v]) => v), ...unitFilterParams(unitFilter)]).toString();
  const inbox = useLoad(() => api.get<Inbox>(`/cho-toi-duyet${query ? `?${query}` : ''}`), [query]);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const projectList = Array.isArray(projects.data) ? projects.data : [];
  const kinds = inbox.data?.cacLoai ?? [];

  const columns: Column<InboxItem>[] = [
    { key: 'loai', header: 'Loại', render: (m) => m.tenLoai },
    { key: 'chungTu', header: 'Chứng từ', wide: true, render: (m) => m.tieuDe ?? m.chungTuId },
    { key: 'duAn', header: 'Dự án', render: (m) => <span className="ui-giu-dong">{m.maDuAn ?? projectList.find((p) => p.id === m.duAnId)?.code ?? ''}</span> },
    { key: 'soTien', header: 'Số tiền', numeric: true, render: (m) => (m.soTien === null ? '—' : formatMoney(m.soTien)) },
    { key: 'nguoiTrinh', header: 'Người trình', render: (m) => `${m.nguoiTrinh.hoTen ?? 'người dùng'} · ${formatDate(m.trinhLuc)}` },
    { key: 'cho', header: 'Chờ', render: (m) => (m.soGioCho >= LONG_WAIT_HOURS ? <StatusBadge tone="cho">{waitText(m.soGioCho)}</StatusBadge> : waitText(m.soGioCho)) },
    // M32-2 (docs/67 mục 6.4): cấp song song ghi nhánh đang chờ tôi và "còn x/y nhánh".
    { key: 'cap', header: 'Cấp', render: (m) => inboxLevelText(m) },
    { key: 'tuCach', header: 'Tư cách', render: (m) => [m.cuaToi ? 'Của tôi' : '', ...m.thayCho.map((p) => `Thay ${p.hoTen ?? 'người ủy quyền'}`)].filter(Boolean).join('; ') },
    {
      key: 'mo',
      header: 'Mở',
      render: (m) => {
        const path = documentPath(m.loai, m.chungTuId, m.duAnId);
        return path ? (
          <a href={href(path)} aria-label={`Mở để duyệt: ${m.tieuDe ?? m.tenLoai}`}>
            Mở
          </a>
        ) : (
          <span className="ui-chu-phu">Chưa có trang riêng</span>
        );
      },
    },
  ];

  return (
    <section>
      <PageHeader title="Chờ tôi duyệt" />
      <ApprovalTabs active="cho-toi-duyet" />
      <Card>
        <div className="ui-luoi-o">
          <SelectInput label="Loại chứng từ" value={filters.loai} onChange={(e) => setFilters({ ...filters, loai: e.target.value })}>
            <option value="">Tất cả các loại</option>
            {kinds.map((k) => (
              <option key={k.loai} value={k.loai}>
                {k.ten}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Dự án" value={filters.duAnId} onChange={(e) => setFilters({ ...filters, duAnId: e.target.value })}>
            <option value="">Tất cả dự án</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} – {p.name}
              </option>
            ))}
          </SelectInput>
          <RegionFilter value={unitFilter} onChange={setUnitFilter} />
        </div>
      </Card>
      <Status state={inbox}>
        {(b) => {
          const mine = b.muc.filter((m) => m.cuaToi).length;
          const longWait = b.muc.filter((m) => m.soGioCho >= LONG_WAIT_HOURS).length;
          return (
            <>
              <KpiRow>
                <Kpi label="Đang chờ tôi" value={b.tong} tone={b.tong ? 'cho' : 'dat'} icon={<InboxIcon />} />
                <Kpi label="Của chính tôi" value={mine} note={b.tong - mine ? `${b.tong - mine} duyệt thay` : undefined} tone="tin" icon={<UserCheck />} />
                <Kpi label="Chờ quá 1 ngày" value={longWait} tone={longWait ? 'cho' : 'dat'} icon={<Hourglass />} />
              </KpiRow>
              <PagedDataTable
                caption="Chứng từ đang chờ tôi duyệt"
                columns={columns}
                rows={b.muc}
                rowKey={(m) => m.id}
                rowTone={(m) => (m.soGioCho >= LONG_WAIT_HOURS ? 'cho' : undefined)}
                empty={{ title: 'Không có chứng từ nào chờ bạn duyệt.', hint: 'Đơn mua, kỳ thanh toán, thay đổi hợp đồng, dự toán… trình tới cấp của bạn (hoặc người bạn được ủy quyền duyệt thay) sẽ hiện ở đây. Nhật ký thi công chờ xác nhận nằm ở “Việc của tôi” và mục Nhật ký của dự án.' }}
              />
              <p className="ui-chu-phu">Bấm "Mở" để sang trang chứng từ và duyệt, trả lại ở đó. Ủy quyền duyệt là ủy quyền nội bộ trong phần mềm, không thay giấy ủy quyền pháp lý.</p>
            </>
          );
        }}
      </Status>
    </section>
  );
}

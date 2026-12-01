// M19-8 (docs/52 mục 6.1, 6.2): danh sách nhân viên (ô số liệu, hàng lọc, bảng) và danh sách hợp đồng lao động toàn công ty (lọc sắp hết
// hạn 30/60/90 ngày, hết thử việc). Nhóm menu "Nhân sự", không cần chọn dự án. Máy chủ lọc theo quyền: người không xem toàn công ty chỉ
// nhận dòng của chính mình.
import { useMemo, useState } from 'react';
import { api } from '../api';
import { Status, useLoad } from '../components/common';
import { ButtonLink, Card, DataTable, Kpi, KpiRow, Notice, PageHeader, PagedDataTable, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import {
  CONTRACT_STATUS_LABELS,
  contractEndingSoon,
  contractTone,
  employeeKpis,
  hrRights,
  KIND_LABELS,
  STATUS_LABELS,
  statusTone,
  todayVn,
  type ContractStatus,
  type ContractSummary,
  type EmployeeKind,
  type EmployeeListItem,
  type EmployeeStatus,
  type JobTitle,
  type NhanSuConfig,
} from '../hr/model';
import type { Me } from '../components/common';
import { href } from '../router';

interface OrgUnit { id: string; code: string; name: string }
interface ProjectRow { id: string; code: string; name: string }

export function hrTabs(active: string, rights: ReturnType<typeof hrRights>) {
  return (
    <Tabs
      label="Nhân sự"
      active={active}
      items={[
        { id: 'nhan-vien', label: 'Nhân viên', href: href('nhan-su') },
        ...(rights.xemHopDong ? [{ id: 'hop-dong', label: 'Hợp đồng lao động', href: href('nhan-su/hop-dong') }] : []),
        ...(rights.chamCong ? [{ id: 'cham-cong', label: 'Chấm công văn phòng', href: href('nhan-su/cham-cong') }] : []),
        { id: 'don-nghi', label: 'Đơn nghỉ', href: href('nhan-su/don-nghi') },
        ...(rights.luong ? [{ id: 'bang-luong', label: 'Bảng lương', href: href('nhan-su/luong') }] : []),
        ...(rights.nangLuc ? [{ id: 'nang-luc', label: 'Năng lực và đào tạo', href: href('nhan-su/nang-luc') }] : []),
        ...(rights.cauHinh ? [{ id: 'cau-hinh', label: 'Cấu hình nhân sự', href: href('nhan-su/cau-hinh') }] : []),
      ]}
    />
  );
}

export function EmployeesPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = hrRights(me.data);
  const [q, setQ] = useState('');
  const [unit, setUnit] = useState('');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [project, setProject] = useState('');
  const query = new URLSearchParams(Object.entries({ donViId: unit, chucDanhId: title, loai: kind, trangThai: status, duAnId: project }).filter(([, v]) => v));
  const list = useLoad(() => api.get<EmployeeListItem[]>(`/nhan-vien${query.toString() ? `?${query.toString()}` : ''}`), [query.toString()]);
  const config = useLoad(() => api.get<NhanSuConfig>('/cau-hinh/nhan-su'), []);
  const units = useLoad(() => api.get<OrgUnit[]>('/don-vi'), []);
  const titles = useLoad(() => api.get<JobTitle[]>('/chuc-danh'), []);
  const projects = useLoad(() => api.get<ProjectRow[]>('/du-an').catch(() => [] as ProjectRow[]), []);
  const today = todayVn();
  const warnDays = config.data?.baoTruocHetHanNgay ?? 30;
  const needle = q.trim().toLowerCase();
  const rows = useMemo(() => (list.data ?? []).filter((e) => !needle || e.hoTen.toLowerCase().includes(needle) || e.ma.toLowerCase().includes(needle)), [list.data, needle]);

  const columns: Column<EmployeeListItem>[] = [
    { key: 'ma', header: 'Mã', render: (e) => <a href={href(`nhan-su/${e.id}`)}>{e.ma}</a> },
    { key: 'ten', header: 'Họ tên', wide: true, render: (e) => <a href={href(`nhan-su/${e.id}`)}>{e.hoTen}</a> },
    { key: 'chuc-danh', header: 'Chức danh', render: (e) => e.chucDanh?.ten ?? '—' },
    { key: 'don-vi', header: 'Đơn vị', render: (e) => e.donVi.ten },
    { key: 'du-an', header: 'Đang ở dự án', render: (e) => (e.dangODuAn.length ? e.dangODuAn.map((p) => p.ma).join(', ') : '—') },
    {
      key: 'hop-dong', header: 'Hợp đồng đến', render: (e) => !e.coHopDongHieuLuc
        ? <StatusBadge tone="loi">Chưa có</StatusBadge>
        : e.hopDongDen
          ? <span className={contractEndingSoon(e, today, warnDays) ? 'ui-canh-bao' : undefined}>{formatDate(e.hopDongDen)}</span>
          : 'Không thời hạn',
    },
    { key: 'chung-chi', header: 'Chứng chỉ', render: (e) => (e.chungChiHetHan ? <StatusBadge tone="loi">{e.chungChiHetHan} hết hạn</StatusBadge> : e.chungChiSapHet ? <StatusBadge tone="cho">{e.chungChiSapHet} sắp hết</StatusBadge> : '—') },
    { key: 'trang-thai', header: 'Trạng thái', render: (e) => <StatusBadge tone={statusTone(e.trangThai)}>{STATUS_LABELS[e.trangThai]}</StatusBadge> },
  ];

  return (
    <section>
      <PageHeader title="Nhân viên" actions={rights.suaHoSo ? <ButtonLink href={href('nhan-su/lap')}>Lập hồ sơ nhân viên</ButtonLink> : undefined} />
      {hrTabs('nhan-vien', rights)}
      {me.data && !rights.xemTatCa && <Notice passive>Bạn chỉ xem được hồ sơ của chính mình.</Notice>}
      <Status state={list}>
        {(data) => {
          const k = employeeKpis(data, today, warnDays);
          return (
            <>
              <KpiRow>
                <Kpi label="Đang làm" value={k.dangLam} />
                <Kpi label="Thử việc" value={k.thuViec} tone={k.thuViec ? 'cho' : undefined} />
                <Kpi label={`Hợp đồng hết trong ${warnDays} ngày`} value={k.hopDongSapHet} tone={k.hopDongSapHet ? 'cho' : undefined} />
                <Kpi label="Có chứng chỉ sắp hết, đã hết" value={k.chungChiSapHet} tone={k.chungChiSapHet ? 'cho' : undefined} />
                <Kpi label="Chưa có hợp đồng" value={k.chuaCoHopDong} tone={k.chuaCoHopDong ? 'loi' : undefined} />
              </KpiRow>
              <div className="ui-thanh ui-thanh-khung">
                <TextInput label="Tìm theo mã, họ tên" value={q} onChange={(e) => setQ(e.target.value)} />
                <SelectInput label="Đơn vị" value={unit} onChange={(e) => setUnit(e.target.value)}>
                  <option value="">Tất cả</option>
                  {(units.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </SelectInput>
                <SelectInput label="Chức danh" value={title} onChange={(e) => setTitle(e.target.value)}>
                  <option value="">Tất cả</option>
                  {(titles.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
                </SelectInput>
                <SelectInput label="Loại" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">Tất cả</option>
                  {(Object.keys(KIND_LABELS) as EmployeeKind[]).map((v) => <option key={v} value={v}>{KIND_LABELS[v]}</option>)}
                </SelectInput>
                <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Tất cả</option>
                  {(Object.keys(STATUS_LABELS) as EmployeeStatus[]).map((v) => <option key={v} value={v}>{STATUS_LABELS[v]}</option>)}
                </SelectInput>
                <SelectInput label="Đang ở dự án" value={project} onChange={(e) => setProject(e.target.value)}>
                  <option value="">Tất cả</option>
                  {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
                </SelectInput>
              </div>
              <PagedDataTable
                caption="Danh sách nhân viên"
                columns={columns}
                rows={rows}
                rowKey={(e) => e.id}
                resetKey={`${query.toString()}|${needle}`}
                empty={{ title: 'Chưa có nhân viên nào khớp bộ lọc', hint: rights.suaHoSo ? 'Bấm "Lập hồ sơ nhân viên" để thêm người mới.' : undefined }}
              />
            </>
          );
        }}
      </Status>
    </section>
  );
}

const CONTRACT_FILTERS = [
  { id: '', label: 'Tất cả' },
  { id: 'het-30', label: 'Hết hạn trong 30 ngày' },
  { id: 'het-60', label: 'Hết hạn trong 60 ngày' },
  { id: 'het-90', label: 'Hết hạn trong 90 ngày' },
  { id: 'thu-viec', label: 'Sắp hết thử việc' },
] as const;

/** Tham số lọc gửi máy chủ của danh sách hợp đồng lao động. */
export function contractListQuery(filter: string, status: string, probationDays: number): string {
  const q = new URLSearchParams();
  if (filter.startsWith('het-')) q.set('sapHetTrongNgay', filter.slice(4));
  if (filter === 'thu-viec') q.set('hetThuViecTrongNgay', String(Math.max(1, probationDays)));
  if (status) q.set('trangThai', status);
  return q.toString();
}

export function LaborContractsPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = hrRights(me.data);
  const config = useLoad(() => api.get<NhanSuConfig>('/cau-hinh/nhan-su'), []);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');
  const query = contractListQuery(filter, status, config.data?.baoTruocHetThuViecNgay ?? 15);
  const list = useLoad(() => api.get<ContractSummary[]>(`/hop-dong-lao-dong${query ? `?${query}` : ''}`), [query]);
  const columns: Column<ContractSummary>[] = [
    { key: 'so', header: 'Số', render: (c) => <a href={href(`nhan-su/${c.nhanVien.id}/hop-dong`)}>{c.so}</a> },
    { key: 'nv', header: 'Nhân viên', wide: true, render: (c) => <a href={href(`nhan-su/${c.nhanVien.id}`)}>{c.nhanVien.ma} — {c.nhanVien.hoTen}</a> },
    { key: 'loai', header: 'Loại', render: (c) => c.tenLoai },
    { key: 'tu', header: 'Hiệu lực từ', render: (c) => formatDate(c.hieuLucTu) },
    { key: 'den', header: 'Đến', render: (c) => (c.denNgayThucTe ? formatDate(c.denNgayThucTe) : 'Không thời hạn') },
    { key: 'thu-viec', header: 'Thử việc đến', render: (c) => (c.thuViec ? formatDate(c.thuViecDen) : '—') },
    { key: 'tt', header: 'Trạng thái', render: (c) => <StatusBadge tone={contractTone(c.trangThai)}>{CONTRACT_STATUS_LABELS[c.trangThai]}</StatusBadge> },
  ];
  return (
    <section>
      <PageHeader title="Hợp đồng lao động" />
      {hrTabs('hop-dong', rights)}
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Lọc" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {CONTRACT_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </SelectInput>
        <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tất cả</option>
          {(Object.keys(CONTRACT_STATUS_LABELS) as ContractStatus[]).map((s) => <option key={s} value={s}>{CONTRACT_STATUS_LABELS[s]}</option>)}
        </SelectInput>
      </div>
      <Status state={list}>
        {(rows) => (
          <Card>
            <DataTable caption="Hợp đồng lao động" columns={columns} rows={rows} rowKey={(c) => c.id} empty={{ title: 'Không có hợp đồng nào khớp bộ lọc', hint: 'Lập hợp đồng ở thẻ "Hợp đồng lao động" của từng nhân viên.' }} />
          </Card>
        )}
      </Status>
    </section>
  );
}

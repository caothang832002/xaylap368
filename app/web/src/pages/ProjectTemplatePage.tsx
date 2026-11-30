// M26-5 (docs/58 mục C.5 số 3): danh sách dự án mẫu, chi tiết (cây, Gantt theo ngày làm việc, khối lượng, hồ sơ),
// lưu dự án thành mẫu, và tạo dự án từ mẫu theo ba bước. Không hiện đơn giá hay tiền.
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import {
  Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, FormActions, FormSection, Kpi, KpiRow,
  Notice, PageHeader, SelectInput, Skeleton, StatusBadge, Table, Tabs, TextArea, TextInput, type Column,
} from '../components/ui';
import { formatChainage } from '../diary/model';
import { formatDate, formatQuantity } from '../format';
import {
  barGeometry, catalogLabel, DAY_PX, DEP_KIND_LABEL, levelStyle, orderTree, PART_LABELS, ratioText, relativeGanttWidth,
  SAFETY_SECTION_NOTE, SIDE_LABEL, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE, TASK_KIND_LABEL, TEMPLATE_DISCLAIMER, TEMPLATE_PARTS,
  TEMPLATE_TAB_LABELS, WBS_KIND_LABEL, type TaskTemplateNode, type TemplateContent, type TemplateDetail, type TemplateListRow,
  type TemplateNode, type TemplatePart, type TemplateTab, type WbsTemplateNode,
} from '../projects/template-model';
import { GANTT_HEAD, GANTT_ROW } from '../schedule/model';
import { useNarrow } from '../schedule/useNarrow';
import { href } from '../router';

interface CatalogItem { ma: string; ten: string }
interface PreviewView {
  soHangMuc: number;
  soCongViec: number;
  soThuMuc: number;
  ngayKhoiCong: string;
  ngayBatDau: string | null;
  ngayKetThuc: string | null;
}
interface CreatedProject { duAnId: string; ma: string; ten: string }
interface SavedTemplate { id: string; ma: string; ten: string; ghiChu: string | null }

const BAR_TOP = 9;
const BAR_HEIGHT = 14;

function diamond(cx: number, cy: number, r: number): string {
  return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
}

function useFields(): CatalogItem[] {
  const state = useLoad(async () => {
    try {
      const config = await api.get<{ danhMuc?: { linhVuc?: CatalogItem[] } }>('/cau-hinh-khoi-tao-du-an');
      return config.danhMuc?.linhVuc ?? [];
    } catch {
      return [];
    }
  }, []);
  return state.data ?? [];
}

function Disclaimer() {
  return <Notice tone="tin" passive>{TEMPLATE_DISCLAIMER}</Notice>;
}

function nameOf(nodes: readonly { ma: string; ten: string }[], code: string | null): string {
  if (!code) return '—';
  return nodes.find((node) => node.ma === code)?.ten ?? code;
}

function RelativeGantt({ tasks }: { tasks: (TaskTemplateNode & { cap: number })[] }) {
  const narrow = useNarrow();
  if (tasks.length === 0) return <EmptyState title="Mẫu chưa có công việc." hint="Phần tiến độ để trống thì tạo dự án không có bản tiến độ." />;
  const columns: Column<TaskTemplateNode & { cap: number }>[] = [
    { key: 'ten', header: 'Công việc', wide: true, render: (task) => <span className={task.loai === 'TOM_TAT' ? 'ui-gantt-tom-tat' : undefined} style={levelStyle(task.cap)}>{task.ten}</span> },
    { key: 'loai', header: 'Loại', render: (task) => TASK_KIND_LABEL[task.loai] ?? task.loai },
    { key: 'bat-dau', header: 'Bắt đầu', render: (task) => `Ngày ${task.lechBatDauNgayLamViec}` },
    { key: 'dai', header: 'Thời lượng', numeric: true, render: (task) => (task.loai === 'MOC' ? 'Mốc' : `${task.thoiLuongNgayLamViec} ngày`) },
    { key: 'gang', header: 'Đường găng', render: (task) => (task.gang ? 'Có' : '—') },
  ];
  if (narrow) {
    return (
      <>
        <p className="ui-chu-phu">Ngày làm việc kể từ khởi công. Màn hình hẹp không vẽ biểu đồ.</p>
        <DataTable caption="Công việc theo ngày làm việc" columns={columns} rows={tasks} rowKey={(task) => task.ma} />
      </>
    );
  }
  const width = relativeGanttWidth(tasks);
  const height = GANTT_HEAD + tasks.length * GANTT_ROW;
  const end = tasks.reduce((max, task) => Math.max(max, task.loai === 'MOC' ? task.lechBatDauNgayLamViec : task.lechBatDauNgayLamViec + Math.max(task.thoiLuongNgayLamViec, 1) - 1), 0);
  const ticks: number[] = [];
  for (let day = 0; day <= end; day += 5) ticks.push(day);
  return (
    <>
      <p className="ui-chu-phu">Ngày làm việc kể từ khởi công</p>
      <div className="ui-gantt">
        <Table className="ui-gantt-bang">
          <caption className="ui-an">Công việc theo ngày làm việc</caption>
          <thead>
            <tr>
              <th scope="col">Công việc</th>
              <th scope="col">Bắt đầu</th>
              <th scope="col">Thời lượng</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr key={task.ma}>
                <td><span className={task.loai === 'TOM_TAT' ? 'ui-gantt-ten ui-gantt-tom-tat' : 'ui-gantt-ten'} style={levelStyle(task.cap)}>{task.ten}</span></td>
                <td>Ngày {task.lechBatDauNgayLamViec}</td>
                <td>{task.loai === 'MOC' ? 'Mốc' : `${task.thoiLuongNgayLamViec} ngày`}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        <div className="ui-gantt-khung">
          <svg className="ui-gantt-ve" role="img" aria-label="Ngày làm việc kể từ khởi công" width={width} height={height}>
            <rect className="ui-gantt-dau" x={0} y={0} width={width} height={GANTT_HEAD} />
            <text className="ui-gantt-chu" x={8} y={16}>Ngày làm việc kể từ khởi công</text>
            {ticks.map((day) => (
              <g key={day}>
                <line className="ui-gantt-vach" x1={day * DAY_PX} x2={day * DAY_PX} y1={GANTT_HEAD} y2={height} />
                <text className="ui-gantt-chu" x={day * DAY_PX + 2} y={36}>Ngày {day}</text>
              </g>
            ))}
            {tasks.map((task, index) => {
              const bar = barGeometry(task);
              const top = GANTT_HEAD + index * GANTT_ROW;
              if (task.loai === 'MOC') {
                return <polygon key={task.ma} className="ui-gantt-moc" points={diamond(bar.x, top + BAR_TOP + BAR_HEIGHT / 2, 8)}><title>{task.ten}</title></polygon>;
              }
              const summary = task.loai === 'TOM_TAT';
              return (
                <g key={task.ma} className={task.gang ? 'ui-gantt-gang' : undefined}>
                  <title>{task.ten}</title>
                  <rect className={summary ? 'ui-gantt-tom-tat-thanh' : 'ui-gantt-ke-hoach'} x={bar.x} y={top + BAR_TOP + (summary ? 4 : 0)} width={Math.max(bar.width, 2)} height={summary ? 6 : BAR_HEIGHT} rx={3} />
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </>
  );
}

function TreeTable({ nodes, columns, caption, empty }: { nodes: (TemplateNode & { cap: number })[]; columns: Column<TemplateNode & { cap: number }>[]; caption: string; empty: string }) {
  if (nodes.length === 0) return <EmptyState title={empty} />;
  return <DataTable caption={caption} columns={columns} rows={nodes} rowKey={(node) => node.ma} />;
}

function ContentTabs({ id, tab, content }: { id: string; tab: TemplateTab; content: TemplateContent }) {
  const wbs = orderTree(content.cayHangMuc);
  const tasks = orderTree(content.tienDo.congViec);
  const folders = orderTree(content.cayThuMuc);
  const dossier = orderTree(content.hoSoHoanThanh);
  const wbsColumns: Column<WbsTemplateNode & { cap: number }>[] = [
    { key: 'ma', header: 'Mã', render: (node) => <span style={levelStyle(node.cap)}>{node.maNut}</span> },
    { key: 'ten', header: 'Tên', wide: true, render: (node) => node.ten },
    { key: 'loai', header: 'Loại', render: (node) => WBS_KIND_LABEL[node.loai] ?? node.loai },
    { key: 'lt', header: 'Lý trình', render: (node) => (node.lyTrinhTuM === null && node.lyTrinhDenM === null ? '—' : `${formatChainage(node.lyTrinhTuM)} – ${formatChainage(node.lyTrinhDenM)}`) },
  ];
  const folderColumns: Column<TemplateNode & { cap: number }>[] = [
    { key: 'ten', header: 'Thư mục', wide: true, render: (node) => <span style={levelStyle(node.cap)}>{node.ten}</span> },
    { key: 'ma', header: 'Mã', render: (node) => node.ma },
  ];
  const dossierColumns: Column<(typeof dossier)[number]>[] = [
    { key: 'ten', header: 'Mục', wide: true, render: (node) => <span style={levelStyle(node.cap)}>{node.ten}</span> },
    { key: 'nhom', header: 'Nhóm', render: (node) => (node.laNhom ? 'Nhóm' : 'Mục') },
    { key: 'ben', header: 'Bên', render: (node) => SIDE_LABEL[node.ben] ?? node.ben },
    { key: 'bb', header: 'Bắt buộc', render: (node) => (node.batBuoc ? 'Có' : 'Không') },
  ];
  const boqColumns: Column<TemplateContent['boqMau'][number]>[] = [
    { key: 'ma', header: 'Mã', render: (line) => line.ma },
    { key: 'ten', header: 'Tên', wide: true, render: (line) => line.ten },
    { key: 'dv', header: 'Đơn vị', render: (line) => line.donVi ?? '—' },
    { key: 'hm', header: 'Hạng mục', render: (line) => nameOf(content.cayHangMuc, line.maHangMuc) },
  ];
  const normColumns: Column<TemplateContent['dinhMuc'][number]>[] = [
    { key: 'cv', header: 'Công việc mẫu', render: (row) => row.maCongViecMau },
    { key: 'vt', header: 'Vật tư', wide: true, render: (row) => `${row.tenVatTu} (${row.maVatTu})` },
    { key: 'dv', header: 'Đơn vị', render: (row) => row.donVi },
    { key: 'hp', header: 'Hao phí', numeric: true, render: (row) => formatQuantity(row.haoPhi) },
  ];
  const ratioColumns: Column<TemplateContent['tyLeDuToan'][number]>[] = [
    { key: 'km', header: 'Khoản mục', render: (row) => row.tenKhoanMuc },
    { key: 'tl', header: 'Tỷ lệ', numeric: true, render: (row) => ratioText(row.tyLePhanVan) },
  ];
  const depColumns: Column<TemplateContent['tienDo']['phuThuoc'][number]>[] = [
    { key: 'truoc', header: 'Việc trước', render: (row) => nameOf(content.tienDo.congViec, row.viecTruoc) },
    { key: 'sau', header: 'Việc sau', render: (row) => nameOf(content.tienDo.congViec, row.viecSau) },
    { key: 'kieu', header: 'Kiểu', render: (row) => DEP_KIND_LABEL[row.kieu] ?? row.kieu },
    { key: 'tre', header: 'Độ trễ (ngày làm việc)', numeric: true, render: (row) => String(row.doTreNgayLamViec) },
  ];
  const ratioSum = content.tyLeDuToan.reduce((sum, row) => sum + row.tyLePhanVan, 0);
  return (
    <>
      <Tabs label="Nội dung mẫu" active={tab} items={(Object.keys(TEMPLATE_TAB_LABELS) as TemplateTab[]).map((key) => ({ id: key, label: TEMPLATE_TAB_LABELS[key], href: href(key === 'cay' ? `du-an-mau/${id}` : `du-an-mau/${id}/${key}`) }))} />
      {tab === 'cay' && (
        <>
          <Card title="Cây hạng mục">
            <TreeTable nodes={wbs} columns={wbsColumns as Column<TemplateNode & { cap: number }>[]} caption="Cây hạng mục của mẫu" empty="Mẫu chưa có hạng mục." />
          </Card>
          <Card title="Tiến độ theo ngày làm việc">
            <RelativeGantt tasks={tasks} />
            {content.tienDo.phuThuoc.length > 0 && <DataTable caption="Phụ thuộc" columns={depColumns} rows={content.tienDo.phuThuoc} rowKey={(row) => `${row.viecTruoc}-${row.viecSau}-${row.kieu}`} />}
          </Card>
        </>
      )}
      {tab === 'boq' && (
        <>
          <Notice tone="tin" passive>Bảng khối lượng mẫu chỉ để tham chiếu: không tạo hợp đồng, không có đơn giá.</Notice>
          <Card title="Khối lượng mẫu">
            {content.boqMau.length === 0 ? <EmptyState title="Mẫu chưa có dòng khối lượng." /> : <DataTable caption="Khối lượng mẫu" columns={boqColumns} rows={content.boqMau} rowKey={(line) => line.ma} />}
          </Card>
          <Card title="Định mức minh họa">
            <p className="ui-chu-phu">Hao phí là số minh họa, không phải định mức nhà nước và không phải tiền.</p>
            {content.dinhMuc.length === 0 ? <EmptyState title="Mẫu chưa có định mức." /> : <DataTable caption="Định mức minh họa" columns={normColumns} rows={content.dinhMuc} rowKey={(row) => `${row.maCongViecMau}-${row.maVatTu}`} />}
          </Card>
          <Card title="Tỷ lệ dự toán">
            {content.tyLeDuToan.length === 0 ? <EmptyState title="Mẫu chưa có tỷ lệ." /> : (
              <>
                <DataTable caption="Tỷ lệ dự toán" columns={ratioColumns} rows={content.tyLeDuToan} rowKey={(row) => row.maKhoanMuc} />
                <p className="ui-chu-phu">Tổng {ratioText(ratioSum)}.</p>
              </>
            )}
          </Card>
        </>
      )}
      {tab === 'ho-so' && (
        <>
          <Card title="Cây thư mục">
            <TreeTable nodes={folders} columns={folderColumns} caption="Cây thư mục của mẫu" empty="Mẫu chưa có thư mục." />
          </Card>
          <Card title="Hồ sơ hoàn thành">
            <TreeTable nodes={dossier} columns={dossierColumns as Column<TemplateNode & { cap: number }>[]} caption="Hồ sơ hoàn thành của mẫu" empty="Mẫu chưa có mục hồ sơ." />
          </Card>
          <Card title="Bước không áp dụng">
            {content.buocKhongApDung.length === 0 ? <p className="ui-chu-phu">Không có bước không áp dụng.</p> : (
              <ul>{content.buocKhongApDung.map((row) => <li key={row.maBuoc}><strong>{row.maBuoc}</strong> — {row.lyDo}</li>)}</ul>
            )}
          </Card>
          <Card title="Kiểm tra an toàn">
            {content.kiemTraAnToan.length === 0 ? <p className="ui-chu-phu">{SAFETY_SECTION_NOTE}</p> : (
              <ul>{content.kiemTraAnToan.map((row) => <li key={row.ma}><strong>{row.ma}</strong> — {row.ten}</li>)}</ul>
            )}
          </Card>
        </>
      )}
    </>
  );
}

export function ProjectTemplateListPage() {
  const list = useLoad(() => api.get<TemplateListRow[]>('/du-an-mau'), []);
  const fields = useFields();
  const [query, setQuery] = useState('');
  const columns: Column<TemplateListRow>[] = [
    { key: 'ma', header: 'Mã', render: (row) => <a href={href(`du-an-mau/${row.id}`)}>{row.ma}</a> },
    { key: 'ten', header: 'Tên', wide: true, render: (row) => <>{row.ten}{!row.hopLe && <span className="ui-chu-phu"> Nội dung không đọc được</span>}</> },
    { key: 'lv', header: 'Lĩnh vực', render: (row) => catalogLabel(row.linhVuc, fields) },
    { key: 'tt', header: 'Trạng thái', render: (row) => <StatusBadge tone={STATUS_TONE[row.trangThai]}>{STATUS_LABEL[row.trangThai]}</StatusBadge> },
    { key: 'nguon', header: 'Nguồn', render: (row) => SOURCE_LABEL[row.nguon] ?? row.nguon },
    { key: 'hm', header: 'Hạng mục', numeric: true, render: (row) => String(row.soHangMuc) },
    { key: 'cv', header: 'Công việc', numeric: true, render: (row) => String(row.soCongViec) },
    { key: 'tm', header: 'Thư mục', numeric: true, render: (row) => String(row.soThuMuc) },
  ];
  const needle = query.trim().toLowerCase();
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: 'Dự án mẫu' }]} />
      <PageHeader title="Dự án mẫu" />
      <Disclaimer />
      <TextInput label="Tìm mẫu" value={query} onChange={(event) => setQuery(event.target.value)} />
      <Status state={list}>
        {(rows) => {
          const shown = rows.filter((row) => !needle || `${row.ma} ${row.ten} ${row.linhVuc ?? ''}`.toLowerCase().includes(needle));
          if (rows.length === 0) return <EmptyState title="Chưa có dự án mẫu." hint="Lưu một dự án thành mẫu, hoặc nạp mẫu giả lập cầu và đường." />;
          if (shown.length === 0) return <EmptyState title="Không có mẫu khớp từ khóa." />;
          return <DataTable caption="Danh sách dự án mẫu" columns={columns} rows={shown} rowKey={(row) => row.id} />;
        }}
      </Status>
    </section>
  );
}

export function ProjectTemplateDetailPage({ id, tab }: { id: string; tab: TemplateTab }) {
  const detail = useLoad(() => api.get<TemplateDetail>(`/du-an-mau/${id}`), [id]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const fields = useFields();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const canManage = Boolean(me.data && canDo(me.data, 'DU_AN_MAU_SUA', 'BAT_KY'));
  const canCreate = Boolean(me.data && canDo(me.data, 'DU_AN_SUA', null));
  return (
    <section>
      <Status state={detail}>
        {(row) => {
          const actions: ReactNode[] = [];
          if (canCreate && row.trangThai !== 'LUU_TRU') actions.push(<ButtonLink key="tao" href={href(`du-an-mau/${id}/tao`)}>Tạo dự án từ mẫu</ButtonLink>);
          if (canManage && (row.trangThai === 'NHAP' || row.trangThai === 'LUU_TRU')) {
            actions.push(<ActionButton key="dung" variant="phu" action={() => api.post(`/du-an-mau/${id}/bat-dau-dung`)} onDone={() => detail.reload()}>Bắt đầu dùng</ActionButton>);
          }
          if (canManage && row.trangThai !== 'LUU_TRU') actions.push(<Button key="luu" variant="nguy-hiem" onClick={() => setArchiveOpen(true)}>Lưu trữ</Button>);
          return (
            <>
              <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: 'Dự án mẫu', href: href('du-an-mau') }, { label: row.ma }]} />
              <PageHeader title={row.ten} status={<StatusBadge tone={STATUS_TONE[row.trangThai]}>{STATUS_LABEL[row.trangThai]}</StatusBadge>} actions={actions} />
              <Disclaimer />
              {row.moTa && <Notice tone="tin" passive>{row.moTa}</Notice>}
              <KpiRow>
                <Kpi label="Hạng mục" value={row.noiDung.cayHangMuc.length} />
                <Kpi label="Công việc" value={row.noiDung.tienDo.congViec.length} tone="tin" />
                <Kpi label="Thư mục" value={row.noiDung.cayThuMuc.length} tone="nhap" />
                <Kpi label="Phiên bản" value={row.phienBan} note={SOURCE_LABEL[row.nguon]} />
              </KpiRow>
              <Card title="Thông tin mẫu">
                <dl className="ui-thong-tin">
                  <dt>Mã</dt><dd>{row.ma}</dd>
                  <dt>Lĩnh vực</dt><dd>{catalogLabel(row.linhVuc, fields)}</dd>
                  <dt>Nguồn</dt><dd>{SOURCE_LABEL[row.nguon]}{row.maDuAnGoc ? ` (${row.maDuAnGoc})` : ''}</dd>
                  <dt>Trạng thái</dt><dd>{STATUS_LABEL[row.trangThai]}</dd>
                </dl>
              </Card>
              <ContentTabs id={id} tab={tab} content={row.noiDung} />
              <Dialog open={archiveOpen} title="Lưu trữ mẫu" onClose={() => setArchiveOpen(false)} footer={<ActionButton variant="nguy-hiem" action={() => api.post(`/du-an-mau/${id}/luu-tru`)} onDone={() => { setArchiveOpen(false); detail.reload(); }}>Lưu trữ</ActionButton>}>
                Mẫu đã lưu trữ không sửa được và không tạo được dự án.
              </Dialog>
            </>
          );
        }}
      </Status>
    </section>
  );
}

export function CreateFromTemplatePage({ id }: { id: string }) {
  const template = useLoad(() => api.get<TemplateDetail>(`/du-an-mau/${id}`), [id]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const [partners, setPartners] = useState<{ id: string; name: string }[]>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [investor, setInvestor] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [preview, setPreview] = useState<PreviewView | null>(null);
  const [created, setCreated] = useState<CreatedProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    api.get<{ id: string; name: string; roles?: string[] }[]>('/doi-tac')
      .then((rows) => { if (!cancelled) setPartners(rows.filter((row) => row.roles?.includes('CHU_DAU_TU')).map((row) => ({ id: row.id, name: row.name }))); })
      .catch(() => { if (!cancelled) setPartners([]); });
    return () => { cancelled = true; };
  }, []);
  if (me.error) return <Notice tone="loi">{me.error}</Notice>;
  if (template.error) return <Notice tone="loi">{template.error}</Notice>;
  if (!me.data || !template.data) return <Skeleton />;
  const row = template.data;
  const canCreate = canDo(me.data, 'DU_AN_SUA', null);
  async function runPreview() {
    if (!code.trim() || !name.trim() || !date) {
      setError('Cần nhập mã, tên và ngày khởi công.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const view = await api.post<PreviewView>(`/du-an-mau/${id}/xem-truoc`, { ngayKhoiCong: date });
      setPreview(view);
      setStep(2);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  async function runCreate() {
    setError(null);
    setBusy(true);
    try {
      const body: { ma: string; ten: string; ngayKhoiCong: string; chuDauTuId?: string } = { ma: code.trim(), ten: name.trim(), ngayKhoiCong: date };
      if (investor) body.chuDauTuId = investor;
      setCreated(await api.post<CreatedProject>(`/du-an-mau/${id}/tao-du-an`, body));
      setStep(3);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án mẫu', href: href('du-an-mau') }, { label: row.ma, href: href(`du-an-mau/${id}`) }, { label: 'Tạo dự án' }]} />
      <PageHeader title={`Tạo dự án từ mẫu ${row.ten}`} />
      <Disclaimer />
      {row.trangThai === 'LUU_TRU' && <Notice tone="cho">Mẫu đã lưu trữ nên không tạo được dự án.</Notice>}
      {row.trangThai !== 'LUU_TRU' && !canCreate && <Notice tone="tin" passive>Bạn không có quyền tạo dự án.</Notice>}
      {row.trangThai !== 'LUU_TRU' && canCreate && (
        <>
          {error && <Notice tone="loi">{error}</Notice>}
          {step === 1 && (
            <form onSubmit={(event) => { event.preventDefault(); void runPreview(); }}>
              <FormSection title="Bước 1/3: Thông tin">
                <TextInput label="Mã dự án" required value={code} onChange={(event) => setCode(event.target.value)} maxLength={50} />
                <TextInput label="Tên dự án" required value={name} onChange={(event) => setName(event.target.value)} maxLength={500} />
                <DateInput label="Ngày khởi công" required value={date} onChange={(event) => setDate(event.target.value)} />
                <SelectInput label="Chủ đầu tư" value={investor} onChange={(event) => setInvestor(event.target.value)}>
                  <option value="">Chưa chọn</option>
                  {partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
                </SelectInput>
              </FormSection>
              <FormActions><Button type="submit" disabled={busy}>Xem trước</Button></FormActions>
            </form>
          )}
          {step === 2 && preview && (
            <Card title="Bước 2/3: Xem trước">
              <p>Sẽ tạo {preview.soHangMuc} hạng mục, {preview.soCongViec} công việc, {preview.soThuMuc} thư mục.</p>
              <p>Khởi công {formatDate(preview.ngayKhoiCong)}. Bắt đầu {formatDate(preview.ngayBatDau)}. Kết thúc {formatDate(preview.ngayKetThuc)}.</p>
              <p className="ui-chu-phu">Chưa tạo dự án. Bước này chỉ xem số lượng và ngày.</p>
              <FormActions>
                <Button variant="phu" onClick={() => setStep(1)}>Quay lại</Button>
                <Button disabled={busy} onClick={() => void runCreate()}>Tạo dự án</Button>
              </FormActions>
            </Card>
          )}
          {step === 3 && created && (
            <Card title="Bước 3/3: Đã tạo">
              <p>Đã tạo dự án {created.ma} — {created.ten}. Tiến độ còn nháp. Không tạo hợp đồng.</p>
              <ButtonLink href={href(`du-an/${created.duAnId}`)}>Mở dự án {created.ma}</ButtonLink>
            </Card>
          )}
        </>
      )}
    </section>
  );
}

/** Hộp thoại chỉ được gắn khi đang mở, để lúc đó mới tải danh mục lĩnh vực. */
export function SaveProjectAsTemplate({ projectId, projectCode, projectName, onClose }: { projectId: string; projectCode: string; projectName: string; onClose: () => void }) {
  const [code, setCode] = useState(`MAU-${projectCode}`.slice(0, 50));
  const [name, setName] = useState(`Mẫu từ ${projectName}`.slice(0, 200));
  const [note, setNote] = useState('');
  const [field, setField] = useState('');
  const [parts, setParts] = useState<TemplatePart[]>([...TEMPLATE_PARTS]);
  const [fields, setFields] = useState<CatalogItem[]>([]);
  const [saved, setSaved] = useState<SavedTemplate | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.get<{ danhMuc?: { linhVuc?: CatalogItem[] } }>('/cau-hinh-khoi-tao-du-an')
      .then((config) => { if (!cancelled) setFields(config.danhMuc?.linhVuc ?? []); })
      .catch(() => { if (!cancelled) setFields([]); });
    return () => { cancelled = true; };
  }, []);
  function toggle(part: TemplatePart, on: boolean) {
    setParts((current) => (on ? (current.includes(part) ? current : [...current, part]) : current.filter((item) => item !== part)));
  }
  return (
    <Dialog open title="Lưu dự án này thành mẫu" onClose={onClose} footer={saved ? <Button variant="chu" onClick={onClose}>Đóng</Button> : (
      <ActionButton action={async () => {
        const ma = code.trim();
        const ten = name.trim();
        if (!ma || !ten) throw new Error('Cần nhập mã và tên mẫu.');
        const phan = TEMPLATE_PARTS.filter((part) => parts.includes(part));
        if (phan.length === 0) throw new Error('Chọn ít nhất một phần để lưu vào mẫu.');
        const body: { ma: string; ten: string; moTa: string | null; phan: TemplatePart[]; linhVuc?: string } = { ma, ten, moTa: note.trim() ? note.trim() : null, phan };
        if (field) body.linhVuc = field;
        return api.post<SavedTemplate>(`/du-an/${projectId}/luu-thanh-mau`, body);
      }} onDone={(result) => setSaved(result as SavedTemplate)}>Lưu thành mẫu</ActionButton>
    )}>
      {saved ? (
        <>
          <p>Đã lưu mẫu {saved.ma}.</p>
          {saved.ghiChu && <Notice tone="tin">{saved.ghiChu}</Notice>}
          <ButtonLink href={href(`du-an-mau/${saved.id}`)}>Mở mẫu {saved.ma}</ButtonLink>
        </>
      ) : (
        <>
          <Disclaimer />
          <TextInput label="Mã mẫu" required value={code} onChange={(event) => setCode(event.target.value)} maxLength={50} />
          <TextInput label="Tên mẫu" required value={name} onChange={(event) => setName(event.target.value)} maxLength={200} />
          <TextArea label="Mô tả" value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} />
          <SelectInput label="Lĩnh vực" value={field} onChange={(event) => setField(event.target.value)}>
            <option value="">Theo lĩnh vực của dự án</option>
            {fields.map((item) => <option key={item.ma} value={item.ma}>{item.ten}</option>)}
          </SelectInput>
          <FormSection title="Phần đưa vào mẫu">
            {TEMPLATE_PARTS.map((part) => <CheckInput key={part} checked={parts.includes(part)} onChange={(event) => toggle(part, event.target.checked)}>{PART_LABELS[part]}</CheckInput>)}
          </FormSection>
          {parts.includes('KIEM_TRA_AN_TOAN') && <p className="ui-chu-phu">{SAFETY_SECTION_NOTE}</p>}
        </>
      )}
    </Dialog>
  );
}

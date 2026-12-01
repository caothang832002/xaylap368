// M20-5 (docs/53 mục 4.7, 6.2): hiển thị các phần số liệu tự động của báo cáo định kỳ (dùng chung cho màn hình lập/xem và xem trước mẫu).
// Giao diện không tự tính số liệu; mọi con số, trạng thái che (`daChe`) đều nhận trực tiếp từ máy chủ.
import { Card, Collapsible, DataTable, EmptyState, Kpi, KpiRow, Notice, StatusBadge, type Column } from '../components/ui';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import { href } from '../router';
import { TASK_STATUS_LABELS, statusTone } from './model';
import {
  formatAutoKpiValue,
  formatDateTimeVn,
  type AutoSectionData,
  type AutoTaskItem,
  type KpiSectionData,
  type KpiSectionItem,
  type ProjectDataSectionData,
  type ProjectMetricItem,
  type WorkSectionData,
} from './periodic-report-model';

const TASK_COLUMNS: Column<AutoTaskItem>[] = [
  {
    key: 'so',
    header: 'Việc',
    wide: true,
    render: (t) => (
      <a href={href(t.duongDan)}>
        <strong>{t.so}</strong> — {t.tieuDe}
      </a>
    ),
  },
  { key: 'nguoi', header: 'Người thực hiện', render: (t) => t.nguoiThucHien || '—' },
  { key: 'han', header: 'Hạn hiệu lực', render: (t) => formatDate(t.hanHieuLuc) },
  {
    key: 'trangThai',
    header: 'Trạng thái',
    render: (t) => <StatusBadge tone={statusTone(t.trangThai)}>{TASK_STATUS_LABELS[t.trangThai] ?? t.trangThai}</StatusBadge>,
  },
  { key: 'phanTram', header: '%', numeric: true, render: (t) => `${t.phanTram}%` },
];

function TaskGroup({ title, items }: { title: string; items: AutoTaskItem[] }) {
  if (items.length === 0) return null;
  return (
    <div className="ui-dong-lap">
      <h3>{title} ({items.length})</h3>
      <DataTable caption={title} columns={TASK_COLUMNS} rows={items} rowKey={(t) => t.id} />
    </div>
  );
}

function WorkSectionView({ data }: { data: WorkSectionData }) {
  const { tongHop } = data;
  const empty =
    data.hoanThanh.length === 0 &&
    data.dangLam.length === 0 &&
    data.quaHan.length === 0 &&
    data.tuKeHoachKyTruoc.length === 0;
  return (
    <>
      <KpiRow>
        <Kpi label="Hoàn thành" value={tongHop.hoanThanh} tone="dat" />
        <Kpi label="Đang làm" value={tongHop.dangLam} tone="tin" />
        <Kpi label="Quá hạn" value={tongHop.quaHan} tone={tongHop.quaHan > 0 ? 'loi' : 'dat'} />
        <Kpi label="Từ kế hoạch kỳ trước" value={tongHop.tuKeHoachKyTruoc} tone="cho" />
      </KpiRow>
      {tongHop.riengTu > 0 && (
        <p className="ui-chu-phu ui-chu-nho">
          Trong kỳ có {tongHop.riengTu} việc riêng tư (chi tiết chỉ hiện với người liên quan hoặc người có quyền xem toàn công ty).
        </p>
      )}
      {empty ? (
        <EmptyState title="Không có việc nào trong kỳ này." />
      ) : (
        <>
          <TaskGroup title="Việc quá hạn" items={data.quaHan} />
          <TaskGroup title="Việc hoàn thành trong kỳ" items={data.hoanThanh} />
          <TaskGroup title="Việc đang làm" items={data.dangLam} />
          <TaskGroup title="Việc sinh từ kế hoạch kỳ trước" items={data.tuKeHoachKyTruoc} />
        </>
      )}
    </>
  );
}

const KPI_COLUMNS: Column<KpiSectionItem>[] = [
  {
    key: 'ten',
    header: 'Chỉ tiêu',
    wide: true,
    render: (item) => (
      <>
        <strong>{item.ten}</strong> <span className="ui-chu-phu ui-chu-nho">({item.ma})</span>
      </>
    ),
  },
  {
    key: 'giaTri',
    header: 'Giá trị',
    numeric: true,
    render: (item) =>
      item.daChe ? <StatusBadge tone="nhap">Không có quyền xem</StatusBadge> : formatAutoKpiValue(item),
  },
  { key: 'soBanGhi', header: 'Số bản ghi', numeric: true, render: (item) => item.soBanGhi },
  { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (item) => item.ghiChu ?? '—' },
];

function KpiSectionView({ data }: { data: KpiSectionData }) {
  return (
    <DataTable
      caption="Chỉ tiêu trong kỳ"
      columns={KPI_COLUMNS}
      rows={data.chiTieu}
      rowKey={(item) => item.ma}
      empty={{ title: 'Chưa chọn chỉ tiêu nào cho phần này.' }}
    />
  );
}

function ProjectMetricCard({ item }: { item: ProjectMetricItem }) {
  if (item.ma === 'NHAT_KY_XAC_NHAN') {
    const qtyRows = item.khoiLuong ?? [];
    const cols: Column<(typeof qtyRows)[number]>[] = [
      { key: 'moTa', header: 'Công việc', wide: true, render: (r) => r.moTa },
      { key: 'donVi', header: 'ĐVT', render: (r) => r.donVi ?? '—' },
      { key: 'tong', header: 'Tổng khối lượng', numeric: true, render: (r) => formatQuantity(r.tongKhoiLuong) },
    ];
    return (
      <div className="ui-dong-lap">
        <h3>{item.ten}</h3>
        {item.ghiChu && <p className="ui-chu-phu ui-chu-nho">{item.ghiChu}</p>}
        <DataTable
          caption={item.ten}
          columns={cols}
          rows={qtyRows}
          rowKey={(r, i) => `${r.moTa}-${i}`}
          empty={{ title: 'Chưa có dòng khối lượng nhật ký đã xác nhận trong kỳ.' }}
        />
      </div>
    );
  }

  if (item.ma === 'TIEN_DO') {
    return (
      <div className="ui-dong-lap">
        <h3>{item.ten}</h3>
        {!item.coTienDo ? (
          <p className="ui-chu-phu">{item.ghiChu ?? 'Dự án chưa có bản tiến độ đang dùng.'}</p>
        ) : (
          <KpiRow>
            <Kpi label="Thực tế" value={formatRateBp(item.tyLeThucTePhanVan)} tone="tin" />
            <Kpi label="Kế hoạch" value={formatRateBp(item.tyLeKeHoachPhanVan)} />
            <Kpi
              label="Chênh lệch"
              value={formatRateBp(item.chenhLechPhanVan)}
              tone={(item.chenhLechPhanVan ?? 0) < 0 ? 'loi' : 'dat'}
            />
            <Kpi label="Công việc chậm" value={item.soViecCham ?? 0} tone={(item.soViecCham ?? 0) > 0 ? 'cho' : 'dat'} />
          </KpiRow>
        )}
      </div>
    );
  }

  const details = item.chiTiet ?? [];
  const detailCols: Column<(typeof details)[number]>[] = [
    {
      key: 'nhan',
      header: 'Chứng từ / Mục',
      wide: true,
      render: (r) => (r.duongDan ? <a href={href(r.duongDan)}>{r.nhan}</a> : r.nhan),
    },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    {
      key: 'giaTri',
      header: 'Giá trị (đ)',
      numeric: true,
      render: (r) => (item.daChe ? 'Không có quyền xem' : r.giaTri !== null ? formatMoney(r.giaTri) : '—'),
    },
  ];

  return (
    <div className="ui-dong-lap">
      <h3>{item.ten}</h3>
      <dl className="ui-thong-tin">
        {item.soLuong !== undefined && (
          <>
            <dt>Số lượng</dt>
            <dd>{item.soLuong}</dd>
          </>
        )}
        {item.soQuaHan !== undefined && (
          <>
            <dt>Quá hạn</dt>
            <dd>{item.soQuaHan}</dd>
          </>
        )}
        {(item.giaTri !== undefined || item.daChe) && (
          <>
            <dt>Giá trị</dt>
            <dd>
              {item.daChe ? (
                <StatusBadge tone="nhap">Không có quyền xem</StatusBadge>
              ) : (
                `${formatMoney(item.giaTri)} đ`
              )}
            </dd>
          </>
        )}
      </dl>
      {details.length > 0 && (
        <Collapsible title={`Xem chi tiết (${details.length} mục)`}>
          <DataTable caption={`Chi tiết ${item.ten}`} columns={detailCols} rows={details} rowKey={(r) => r.id} />
        </Collapsible>
      )}
    </div>
  );
}

function ProjectDataSectionView({ data }: { data: ProjectDataSectionData }) {
  if (data.muc.length === 0) {
    return <Notice passive tone="tin">{data.ghiChu ?? 'Không có số liệu dự án cho phần này.'}</Notice>;
  }
  return (
    <>
      {data.ghiChu && <p className="ui-chu-phu">{data.ghiChu}</p>}
      {data.muc.map((item) => (
        <ProjectMetricCard key={item.ma} item={item} />
      ))}
    </>
  );
}

export function AutoSectionCard({
  title,
  data,
  calculatedAt,
  snapshot,
}: {
  title: string;
  data: AutoSectionData | null;
  calculatedAt: string | null;
  snapshot: boolean;
}) {
  return (
    <Card
      title={title}
      actions={
        calculatedAt ? (
          <span className="ui-chu-phu ui-chu-nho">
            {snapshot ? `Đã chụp lúc ${formatDateTimeVn(calculatedAt)}` : `Tính lúc ${formatDateTimeVn(calculatedAt)}`}
          </span>
        ) : undefined
      }
    >
      {!data && <p className="ui-chu-phu">Chưa có số liệu tự động cho phần này.</p>}
      {data?.loai === 'VIEC_TRONG_KY' && <WorkSectionView data={data} />}
      {data?.loai === 'CHI_TIEU' && <KpiSectionView data={data} />}
      {data?.loai === 'SO_LIEU_DU_AN' && <ProjectDataSectionView data={data} />}
    </Card>
  );
}

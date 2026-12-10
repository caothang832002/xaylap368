// SX-13 (docs/73): ai sửa, duyệt, ký gì lúc nào trên một hồ sơ. Chỉ xem — nhật ký hệ thống không sửa, không xóa, không đổi ngày.
import { useState } from 'react';
import { api } from '../api';
import { formatTrailTime, filterTrail, GROUP_LABELS, GROUP_TONES, TRAIL_FILTERS, type TrailFilter, type TrailRow, type TrailView } from '../audit/trail';
import { Status, useLoad } from '../components/common';
import { Button, DataTable, Kpi, KpiRow, Notice, PageHeader, StatusBadge, type Column } from '../components/ui';

const COLUMNS: Column<TrailRow>[] = [
  { key: 'luc', header: 'Lúc', render: (row) => formatTrailTime(row.luc) },
  { key: 'nguoi', header: 'Người', render: (row) => row.nguoi },
  { key: 'nhom', header: 'Nhóm', render: (row) => <StatusBadge tone={GROUP_TONES[row.nhom]}>{GROUP_LABELS[row.nhom]}</StatusBadge> },
  { key: 'viec', header: 'Việc', wide: true, render: (row) => row.nhan },
  { key: 'chi-tiet', header: 'Chi tiết', wide: true, render: (row) => row.moTa ?? '—' },
];

export function DossierTrailPage({ loai, id }: { loai: string; id: string }) {
  const state = useLoad(() => api.get<TrailView>(`/dau-vet-ho-so/${loai}/${id}`), [loai, id]);
  return (
    <section>
      <Status state={state}>{(data) => <TrailBody data={data} />}</Status>
    </section>
  );
}

function TrailBody({ data }: { data: TrailView }) {
  const [filter, setFilter] = useState<TrailFilter>('TAT_CA');
  const rows = filterTrail(data.dong, filter);
  const count = (group: TrailRow['nhom']) => data.dong.filter((row) => row.nhom === group).length;
  return (
    <>
      <PageHeader title={data.tieuDe}>
        <p className="ui-chu-phu">{data.loaiNhan}</p>
      </PageHeader>
      <Notice passive>
        Nhật ký này lấy từ nhật ký hệ thống. Chỉ xem: không sửa, không xóa, không đổi ngày.
      </Notice>
      {data.conNua && (
        <Notice passive tone="cho">
          Chỉ hiện 500 dấu vết đầu, theo thời điểm ghi nhận. Phần sau không xếp lên trước.
        </Notice>
      )}
      <KpiRow>
        <Kpi label="Sửa" value={count('SUA')} tone="nhap" />
        <Kpi label="Duyệt" value={count('DUYET')} tone="cho" />
        <Kpi label="Ký" value={count('KY')} tone="dat" />
        <Kpi label="Khác" value={count('KHAC')} tone="tin" />
      </KpiRow>
      <div className="ui-thanh" role="group" aria-label="Lọc dấu vết">
        {TRAIL_FILTERS.map((item) => (
          <Button key={item.id} variant={filter === item.id ? 'chinh' : 'phu'} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
            {item.label}
          </Button>
        ))}
      </div>
      <DataTable
        caption="Dấu vết hồ sơ"
        columns={COLUMNS}
        rows={rows}
        rowKey={(row) => row.id}
        empty={{ title: data.dong.length === 0 ? 'Chưa có dấu vết.' : 'Không có dấu vết trong nhóm này.' }}
      />
    </>
  );
}

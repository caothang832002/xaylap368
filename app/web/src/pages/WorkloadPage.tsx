// M30-7 (docs/63 mục 6.3): Công việc → Khối lượng việc. Lưới người × ngày vẽ bằng HTML/CSS (mỗi ô một cột đứng cao theo tải; màu
// bình thường, gần ngưỡng — trên 80% ngưỡng, quá tải, nghỉ), cột cuối số việc mở, số việc chưa có giờ. Bấm một người → biểu đồ cột
// SVG theo ngày và danh sách việc góp tải (việc riêng tư hiện "Việc riêng tư" — máy chủ đã che), nút "Chuyển giao việc".
// Ai xem được ai do máy chủ quyết định (M30-5; xem người khác ghi nhật ký HO_SO_NHAN_SU). Điện thoại: mỗi người một thẻ, dải 14 ô.
import { useState, type CSSProperties } from 'react';
import { api } from '../api';
import { useLoad } from '../components/common';
import { Breadcrumb, ButtonLink, Card, DataTable, DateInput, EmptyState, Notice, PageHeader, SelectInput, Skeleton, StatusBadge } from '../components/ui';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { TASK_STATUS_LABELS } from '../work/model';
import { WorkloadChart } from '../work/WorkloadChart';
import {
  barPercent, dayLabel, dayTitle, dayTone, LOAD_LEVEL_LABELS, minutesText, workloadQuery,
  type DayLoad, type LoadLevel, type WorkloadFilter, type WorkloadList, type WorkloadPerson,
} from '../work/workload';

interface Option {
  id: string;
  name: string;
  code?: string;
}

const LEVEL_TONE: Record<LoadLevel, 'dat' | 'cho' | 'loi'> = { BINH_THUONG: 'dat', GAN_NGUONG: 'cho', QUA_TAI: 'loi' };

const LEGEND: { label: string; color: string }[] = [
  { label: 'Bình thường', color: 'var(--ok)' },
  { label: 'Gần ngưỡng (trên 80% ngưỡng)', color: 'var(--warn)' },
  { label: 'Quá tải', color: 'var(--bad)' },
  { label: 'Nghỉ', color: 'var(--nen)' },
  { label: 'Nghỉ nhưng có việc', color: 'var(--chu-phu)' },
];

export function WorkloadPage() {
  const narrow = useNarrow();
  const [filter, setFilter] = useState<WorkloadFilter>({ cheDo: 'CUA_TOI', donViId: '', duAnId: '', soTuan: 2, tuNgay: '' });
  const [selected, setSelected] = useState<string | null>(null);
  const units = useLoad(() => api.get<Option[]>('/don-vi').catch(() => [] as Option[]), []);
  const projects = useLoad(() => api.get<Option[]>('/du-an').catch(() => [] as Option[]), []);
  const waiting = (filter.cheDo === 'DON_VI' && !filter.donViId) || (filter.cheDo === 'DU_AN' && !filter.duAnId);
  const list = useLoad(() => (waiting ? Promise.resolve(null) : api.get<WorkloadList>(workloadQuery(filter))), [filter.cheDo, filter.donViId, filter.duAnId, filter.soTuan, filter.tuNgay]);
  const set = (patch: Partial<WorkloadFilter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setSelected(null);
  };
  const data = list.data;

  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Khối lượng việc' }]} />
      <PageHeader title="Khối lượng việc" actions={<ButtonLink variant="phu" href={href('cong-viec/chuyen-giao')}>Các lô chuyển giao</ButtonLink>} />
      <Notice tone="tin" passive>Chỉ để điều phối việc, không dùng đánh giá nhân sự.</Notice>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Xem" value={filter.cheDo} onChange={(e) => set({ cheDo: e.target.value as WorkloadFilter['cheDo'] })}>
          <option value="CUA_TOI">Tôi và cấp dưới</option>
          <option value="DON_VI">Theo đơn vị</option>
          <option value="DU_AN">Theo dự án</option>
        </SelectInput>
        {filter.cheDo === 'DON_VI' && (
          <SelectInput label="Đơn vị" value={filter.donViId} onChange={(e) => set({ donViId: e.target.value })}>
            <option value="">Chọn đơn vị</option>
            {(units.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectInput>
        )}
        {filter.cheDo === 'DU_AN' && (
          <SelectInput label="Dự án" value={filter.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
            <option value="">Chọn dự án</option>
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code ? `${p.code} — ` : ''}{p.name}</option>)}
          </SelectInput>
        )}
        <SelectInput label="Khoảng" value={String(filter.soTuan)} onChange={(e) => set({ soTuan: e.target.value === '4' ? 4 : 2 })}>
          <option value="2">2 tuần</option>
          <option value="4">4 tuần</option>
        </SelectInput>
        <DateInput label="Từ ngày" value={filter.tuNgay} onChange={(e) => set({ tuNgay: e.target.value })} hint="Trống = hôm nay" />
      </div>
      {waiting && <EmptyState title={filter.cheDo === 'DON_VI' ? 'Chọn một đơn vị để xem.' : 'Chọn một dự án để xem.'} />}
      {!waiting && list.loading && !data && <Skeleton />}
      {!waiting && list.error && <Notice tone="loi">{list.error}</Notice>}
      {data && (
        <>
          {data.ghiChu.filter((n) => !n.startsWith('Chỉ để điều phối')).map((note) => <Notice key={note} tone="cho" passive>{note}</Notice>)}
          <p className="ui-chu-phu">Từ {dayLabel(data.tuNgay).ngay} đến {dayLabel(data.denNgay).ngay} · {data.nguoi.length} người</p>
          <div className="kl-chu-giai" aria-label="Chú giải màu">
            {LEGEND.map((item) => <span key={item.label} style={{ '--kl-mau': item.color } as CSSProperties}>{item.label}</span>)}
          </div>
          {data.nguoi.length === 0 ? (
            <EmptyState title="Không có người nào bạn được xem khối lượng việc trong phạm vi này." />
          ) : narrow ? (
            <ul className="ui-ds-the">
              {data.nguoi.map((p) => (
                <li key={p.nguoiId} className="ui-the">
                  <div className="ui-thanh">
                    <button type="button" className="ui-nut ui-nut-chu" aria-pressed={selected === p.nguoiId} onClick={() => setSelected(selected === p.nguoiId ? null : p.nguoiId)}>{p.hoTen}</button>
                    {data.coNguong && <StatusBadge tone={LEVEL_TONE[p.mucTai]}>{LOAD_LEVEL_LABELS[p.mucTai]}</StatusBadge>}
                  </div>
                  <p className="ui-chu-phu">{p.soViecMo} việc mở{p.soViecChuaCoGio ? ` · ${p.soViecChuaCoGio} việc chưa có giờ ước tính` : ''}</p>
                  <div className="kl-dai" aria-label={`Tải 14 ngày của ${p.hoTen}`}>
                    {p.ngay.slice(0, 14).map((d) => <DayCell key={d.ngay} day={d} name={p.hoTen} />)}
                  </div>
                  {selected === p.nguoiId && <PersonPanel userId={p.nguoiId} filter={filter} />}
                </li>
              ))}
            </ul>
          ) : (
            <>
              <WorkloadGrid data={data} selected={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />
              {selected && <PersonPanel userId={selected} filter={filter} />}
            </>
          )}
        </>
      )}
    </section>
  );
}

function DayCell({ day, name }: { day: DayLoad; name: string }) {
  const tone = dayTone(day);
  return (
    <div className={`kl-o kl-o-${tone}`} title={dayTitle(day, name)} data-tone={tone}>
      <span className="kl-cot" style={{ height: `${barPercent(day)}%` }} aria-hidden="true" />
    </div>
  );
}

function WorkloadGrid({ data, selected, onSelect }: { data: WorkloadList; selected: string | null; onSelect: (id: string) => void }) {
  const days = data.nguoi[0]?.ngay ?? [];
  return (
    <div className="kl-khung">
      <div className="kl-luoi" role="table" aria-label="Khối lượng việc theo người và ngày" style={{ '--kl-so-ngay': days.length } as CSSProperties}>
        <div role="row" style={{ display: 'contents' }}>
          <div role="columnheader" className="kl-dau kl-dau-ten">Người</div>
          {days.map((d) => {
            const l = dayLabel(d.ngay);
            return <div role="columnheader" key={d.ngay} className="kl-dau">{l.thu}<br />{l.ngay.slice(0, 2)}</div>;
          })}
          <div role="columnheader" className="kl-dau">Việc mở</div>
        </div>
        {data.nguoi.map((p) => (
          <div role="row" key={p.nguoiId} style={{ display: 'contents' }}>
            <div role="rowheader" className="kl-ten">
              <button type="button" aria-pressed={selected === p.nguoiId} onClick={() => onSelect(p.nguoiId)}>{p.hoTen}</button>
            </div>
            {p.ngay.map((d) => <div role="cell" key={d.ngay} style={{ display: 'contents' }}><DayCell day={d} name={p.hoTen} /></div>)}
            <div role="cell" className="kl-so">
              {p.soViecMo}
              {p.soViecChuaCoGio > 0 && <div className="ui-chu-phu" title="Việc chưa có giờ ước tính">{p.soViecChuaCoGio} chưa có giờ</div>}
              {data.coNguong && p.mucTai !== 'BINH_THUONG' && <div><StatusBadge tone={LEVEL_TONE[p.mucTai]}>{LOAD_LEVEL_LABELS[p.mucTai]}</StatusBadge></div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PersonPanel({ userId, filter }: { userId: string; filter: WorkloadFilter }) {
  const query = new URLSearchParams({ soTuan: String(filter.soTuan), ...(filter.tuNgay ? { tuNgay: filter.tuNgay } : {}) }).toString();
  const state = useLoad(() => api.get<WorkloadPerson>(`/cong-viec/khoi-luong/nguoi/${userId}?${query}`), [userId, query]);
  if (state.loading && !state.data) return <Skeleton />;
  if (state.error) return <Notice tone="loi">{state.error}</Notice>;
  const p = state.data;
  if (!p) return null;
  const tongPhut = p.ngay.reduce((sum, d) => sum + d.phut, 0);
  return (
    <Card title={`Tải theo ngày — ${p.hoTen}`} actions={<ButtonLink variant="phu" href={href(`cong-viec/chuyen-giao/lap?nguon=${p.nguoiId}`)}>Chuyển giao việc</ButtonLink>}>
      <p className="ui-chu-phu">
        Tổng {minutesText(tongPhut)} trong khoảng · {p.soViecMo} việc mở · {p.soViecTamDung} tạm dừng · {p.soViecChoDuyet} chờ duyệt kết quả
        {p.soViecChuaCoGio > 0 && ` · ${p.soViecChuaCoGio} việc chưa có giờ ước tính`}
      </p>
      <WorkloadChart days={p.ngay} minutesPerDay={p.phutLamMoiNgay} thresholdBp={p.nguongTaiPhanVan} name={p.hoTen} />
      <DataTable
        caption={`Việc góp tải của ${p.hoTen}`}
        rows={p.viec}
        rowKey={(row, i) => row.id ?? `rieng-${i}`}
        empty={{ title: 'Không có việc mở.' }}
        columns={[
          { key: 'so', header: 'Số', render: (row) => (row.id ? <a href={href(`cong-viec/${row.id}`)}>{row.so}</a> : '—') },
          { key: 'tieuDe', header: 'Việc', wide: true, render: (row) => row.tieuDe },
          { key: 'trangThai', header: 'Trạng thái', render: (row) => TASK_STATUS_LABELS[row.trangThai] ?? row.trangThai },
          { key: 'han', header: 'Hạn', render: (row) => dayLabel(row.han).ngay },
          { key: 'conLai', header: 'Giờ còn lại', numeric: true, render: (row) => (row.chuaCoGio && row.phutConLai === null ? 'Chưa có giờ' : minutesText(row.phutConLai)) },
          { key: 'trongKhoang', header: 'Trong khoảng xem', numeric: true, render: (row) => minutesText(row.phutTrongKhoang) },
        ]}
      />
    </Card>
  );
}

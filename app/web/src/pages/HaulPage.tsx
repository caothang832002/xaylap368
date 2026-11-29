// M16-4 (docs/51 mục M16.6): màn hình Chuyến xe — ghi chuyến trên điện thoại (chọn xe, điểm nhận – đổ, phiếu cân hoặc thùng xe), bảng
// chuyến theo xe và ngày (xác nhận, hủy), bảng kê tháng xe thuê có cột hóa đơn và chênh, đối chiếu nhiên liệu theo km, cấu hình địa điểm
// và tuyến. Khối lượng, cự ly, bảng kê, tiền (che) đều do máy chủ (M16-3) tính; giao diện chỉ hiển thị và gửi.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, FormActions, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import { todayVietnam } from '../diary/model';
import { formatMoney } from '../format';
import type { MachineRow } from '../machines/model';
import { RENTAL_UNIT_LABELS } from '../machines/model';
import {
  HAUL_RENTAL_UNITS, HAUL_TAB_LABELS, HAUL_TABS, LOCATION_KIND_LABELS, newRequestKey, qty, qtyInput, TRIP_STATUS, tripFormProblem, tripPayload, unitLabel,
  type FuelCheck, type HaulLocation, type HaulLocationKind, type HaulRoute, type HaulTab, type Statement, type Trip, type TripForm,
} from '../mixing/model';
import { href } from '../router';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}
interface RentalRow {
  id: string;
  mayId: string;
  maMay: string;
  tenMay: string;
  donViTinh: string;
  ngayNhan: string;
}

const useMe = () => useLoad(() => api.get<Me>('/toi'), []);
const monthOf = (day: string) => day.slice(0, 7);

export function HaulPage({ tab }: { tab: HaulTab }) {
  const me = useMe();
  const locations = useLoad(() => api.get<HaulLocation[]>('/dia-diem-van-chuyen'), []);
  const machines = useLoad(() => api.get<MachineRow[]>('/may').catch(() => [] as MachineRow[]), []);
  const locationName = (id: string) => {
    const l = (locations.data ?? []).find((x) => x.id === id);
    return l ? `${l.ma} – ${l.ten}` : '—';
  };
  const machineName = (id: string) => {
    const m = (machines.data ?? []).find((x) => x.id === id);
    return m ? `${m.ma}${m.bienSo ? ` (${m.bienSo})` : ''}` : 'Xe';
  };
  const can = (p: string) => (me.data ? canDo(me.data, p, 'BAT_KY') : false);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Thi công' }, { label: 'Chuyến xe' }]} />
      <PageHeader title="Chuyến xe" />
      <Tabs label="Chuyến xe" active={tab} items={HAUL_TABS.map((id) => ({ id, label: HAUL_TAB_LABELS[id], href: href(`chuyen-xe/${id}`) }))} />
      {tab === 'chuyen' && (
        <TripsTab locations={locations.data ?? []} machines={machines.data ?? []} locationName={locationName} machineName={machineName} canRecord={can('CHUYEN_XE_GHI')} canConfirm={can('CHUYEN_XE_XAC_NHAN')} />
      )}
      {tab === 'bang-ke' && <StatementTab />}
      {tab === 'dia-diem' && <LocationsTab locations={locations.data ?? []} locationName={locationName} canEdit={can('CHUYEN_XE_XAC_NHAN')} onChanged={locations.reload} />}
      {tab === 'nhien-lieu' && <FuelTab machines={machines.data ?? []} />}
    </section>
  );
}

// ---------------------------------------------------------------- Chuyến

const EMPTY_TRIP = (day: string): TripForm => ({ xeMayId: '', ngay: day, diemNhanId: '', diemDoId: '', tenTaiXe: '', cachTinh: 'THUNG_XE', phieuCanId: '', heSoDay: '', ghiChu: '' });

function TripsTab({ locations, machines, locationName, machineName, canRecord, canConfirm }: {
  locations: HaulLocation[]; machines: MachineRow[]; locationName: (id: string) => string; machineName: (id: string) => string; canRecord: boolean; canConfirm: boolean;
}) {
  const [day, setDay] = useState(todayVietnam());
  const [vehicle, setVehicle] = useState('');
  const [creating, setCreating] = useState(false);
  const trips = useLoad(() => api.get<Trip[]>(`/chuyen-xe?tuNgay=${day}&denNgay=${day}${vehicle ? `&xeMayId=${vehicle}` : ''}`), [day, vehicle]);
  const columns: Column<Trip>[] = [
    { key: 'xe', header: 'Xe', render: (t) => machineName(t.xeMayId) },
    { key: 'tuyen', header: 'Nhận → đổ', render: (t) => `${locationName(t.diemNhanId)} → ${locationName(t.diemDoId)}` },
    { key: 'cl', header: 'Cự ly (km)', numeric: true, render: (t) => qty(t.cuLyKm) },
    { key: 'cach', header: 'Cách tính', render: (t) => (t.cachTinh === 'PHIEU_CAN' ? `Phiếu cân ${t.soPhieuCan ?? ''}` : `Thùng xe × ${qty(t.heSoDay)}`) },
    { key: 'kl', header: 'Khối lượng', numeric: true, render: (t) => `${qty(t.khoiLuong)} ${unitLabel(t.donVi)}` },
    { key: 'tt', header: 'Trạng thái', render: (t) => <StatusBadge tone={TRIP_STATUS[t.trangThai][1]}>{TRIP_STATUS[t.trangThai][0]}</StatusBadge> },
    {
      key: 'hd', header: '', render: (t) =>
        t.trangThai === 'NHAP' && canConfirm ? (
          <ActionButton small action={() => api.post(`/chuyen-xe/${t.id}/xac-nhan`, {})} onDone={trips.reload}>
            Xác nhận
          </ActionButton>
        ) : null,
    },
  ];
  return (
    <>
      <div className="ui-thanh">
        <DateInput label="Ngày" value={day} onChange={(e) => setDay(e.target.value)} />
        <SelectInput label="Xe" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
          <option value="">Mọi xe</option>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.ma} – {m.ten}
            </option>
          ))}
        </SelectInput>
        {canRecord && <Button onClick={() => setCreating(true)}>Ghi chuyến</Button>}
      </div>
      <Status state={trips}>{(rows) => <DataTable caption="Chuyến xe theo xe, ngày" columns={columns} rows={rows} rowKey={(t) => t.id} empty={{ title: 'Chưa có chuyến nào' }} />}</Status>
      {creating && <TripDialog day={day} locations={locations} machines={machines} onClose={() => setCreating(false)} onDone={() => { setCreating(false); trips.reload(); }} />}
    </>
  );
}

interface WeighOption {
  id: string;
  so: string;
  khoiLuongHang: string;
}

function TripDialog({ day, locations, machines, onClose, onDone }: { day: string; locations: HaulLocation[]; machines: MachineRow[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<TripForm>(EMPTY_TRIP(day));
  const [key] = useState(newRequestKey);
  const [weigh, setWeigh] = useState({ so: '', canMayId: '', canVao: '', canRa: '' });
  const [warnings, setWarnings] = useState<string[]>([]);
  const set = (patch: Partial<TripForm>) => setF((x) => ({ ...x, ...patch }));
  const problem = tripFormProblem(f);
  const active = locations.filter((l) => l.dangDung);
  const scales = machines.filter((m) => m.loaiMay.toLowerCase().includes('cân'));
  return (
    <Dialog open title="Ghi chuyến xe" onClose={onClose}>
      <SelectInput label="Xe" value={f.xeMayId} onChange={(e) => set({ xeMayId: e.target.value })}>
        <option value="">— Chọn xe —</option>
        {machines.filter((m) => m.trangThai !== 'NGUNG_DUNG').map((m) => (
          <option key={m.id} value={m.id}>
            {m.ma} – {m.ten}
          </option>
        ))}
      </SelectInput>
      <DateInput label="Ngày" value={f.ngay} onChange={(e) => set({ ngay: e.target.value })} />
      <SelectInput label="Điểm nhận" value={f.diemNhanId} onChange={(e) => set({ diemNhanId: e.target.value })}>
        <option value="">— Chọn —</option>
        {active.map((l) => (
          <option key={l.id} value={l.id}>
            {LOCATION_KIND_LABELS[l.loai]}: {l.ma} – {l.ten}
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Điểm đổ" value={f.diemDoId} onChange={(e) => set({ diemDoId: e.target.value })}>
        <option value="">— Chọn —</option>
        {active.map((l) => (
          <option key={l.id} value={l.id}>
            {LOCATION_KIND_LABELS[l.loai]}: {l.ma} – {l.ten}
          </option>
        ))}
      </SelectInput>
      <TextInput label="Tài xế" value={f.tenTaiXe} onChange={(e) => set({ tenTaiXe: e.target.value })} />
      <SelectInput label="Cách tính khối lượng" value={f.cachTinh} onChange={(e) => set({ cachTinh: e.target.value as TripForm['cachTinh'] })}>
        <option value="THUNG_XE">Thùng xe × hệ số đầy (m3)</option>
        <option value="PHIEU_CAN">Phiếu cân (tấn)</option>
      </SelectInput>
      {f.cachTinh === 'THUNG_XE' ? (
        <TextInput label="Hệ số đầy (ví dụ 0,9)" inputMode="decimal" value={f.heSoDay} onChange={(e) => set({ heSoDay: e.target.value })} hint="Dung tích thùng lấy từ hồ sơ xe." />
      ) : f.phieuCanId ? (
        <Notice tone="tin" passive>
          Đã gắn phiếu cân {weigh.so}. Khối lượng lấy từ phiếu (không gõ lại).
        </Notice>
      ) : (
        <fieldset className="ui-nhom-o">
          <legend>Phiếu cân</legend>
          <TextInput label="Số phiếu cân" value={weigh.so} onChange={(e) => setWeigh({ ...weigh, so: e.target.value })} />
          <SelectInput label="Cân" value={weigh.canMayId} onChange={(e) => setWeigh({ ...weigh, canMayId: e.target.value })}>
            <option value="">— Chọn cân —</option>
            {(scales.length ? scales : machines).map((m) => (
              <option key={m.id} value={m.id}>
                {m.ma} – {m.ten}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Cân vào – tổng (tấn)" inputMode="decimal" value={weigh.canVao} onChange={(e) => setWeigh({ ...weigh, canVao: e.target.value })} />
          <TextInput label="Cân ra – bì (tấn)" inputMode="decimal" value={weigh.canRa} onChange={(e) => setWeigh({ ...weigh, canRa: e.target.value })} />
          <ActionButton
            variant="phu"
            action={() => api.post<WeighOption & { canhBao: { noiDung: string }[] }>('/phieu-can', { so: weigh.so.trim(), canMayId: weigh.canMayId, xeMayId: f.xeMayId || null, canVao: qtyInput(weigh.canVao) ?? '', canRa: qtyInput(weigh.canRa) ?? '' })}
            onDone={(r) => {
              const w = r as WeighOption & { canhBao: { noiDung: string }[] };
              set({ phieuCanId: w.id });
              setWarnings(w.canhBao.map((c) => c.noiDung));
            }}
          >
            Lưu phiếu cân
          </ActionButton>
        </fieldset>
      )}
      {warnings.map((w) => (
        <Notice key={w} tone="cho" passive>
          {w}
        </Notice>
      ))}
      {problem && <Notice tone="cho" passive>{problem}</Notice>}
      <FormActions>
        {!problem && (
          <ActionButton action={() => api.post('/chuyen-xe', tripPayload(f, key))} onDone={onDone}>
            Lưu chuyến
          </ActionButton>
        )}
      </FormActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Bảng kê tháng xe thuê

function StatementTab() {
  const rentals = useLoad(() => api.get<RentalRow[]>('/thue-may'), []);
  const haulRentals = (rentals.data ?? []).filter((r) => HAUL_RENTAL_UNITS.includes(r.donViTinh));
  const [rentalId, setRentalId] = useState('');
  const [month, setMonth] = useState(monthOf(todayVietnam()));
  const chosen = rentalId || haulRentals[0]?.id || '';
  const statement = useLoad(() => (chosen ? api.get<Statement>(`/thue-may/${chosen}/bang-ke?thang=${month}`) : Promise.resolve(null)), [chosen, month]);
  return (
    <>
      <div className="ui-thanh">
        <SelectInput label="Hợp đồng thuê xe" value={chosen} onChange={(e) => setRentalId(e.target.value)}>
          {haulRentals.length === 0 && <option value="">Chưa có xe thuê theo chuyến</option>}
          {haulRentals.map((r) => (
            <option key={r.id} value={r.id}>
              {r.maMay} – {r.tenMay} ({RENTAL_UNIT_LABELS[r.donViTinh] ?? r.donViTinh})
            </option>
          ))}
        </SelectInput>
        <TextInput label="Tháng" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      <Status state={statement}>
        {(s) =>
          !s ? (
            <EmptyState title="Chọn hợp đồng thuê xe tính theo chuyến, m3, tấn hoặc tấn × km" />
          ) : (
            <>
              <Card title={`Bảng kê tháng ${s.thang.split('-').reverse().join('/')}`}>
                <p>
                  {s.soChuyen} chuyến đã xác nhận · Số lượng tính tiền {qty(s.soLuongTinhTien)} {RENTAL_UNIT_LABELS[s.donViTinh] ?? s.donViTinh}
                  {s.duocXemTien ? ` · Giá trị ${s.giaTri ? `${formatMoney(s.giaTri)} đồng` : 'chưa tính được (chưa có đơn giá)'}` : ''}
                </p>
                <ul className="ui-chu-phu">
                  {s.dienGiai.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </Card>
              <DataTable
                caption="Hóa đơn của hợp đồng trong tháng"
                columns={[
                  { key: 'so', header: 'Hóa đơn', render: (h) => `${h.kyHieu} ${h.so}` },
                  { key: 'ky', header: 'Kỳ thuê', render: (h) => `${h.kyThueTu} → ${h.kyThueDen}` },
                  { key: 'hd', header: 'Trước thuế', numeric: true, render: (h) => (h.truocThue ? formatMoney(h.truocThue) : '—') },
                  { key: 'bk', header: 'Theo bảng kê', numeric: true, render: (h) => (h.giaTriBangKe ? formatMoney(h.giaTriBangKe) : '—') },
                  { key: 'ch', header: 'Chênh', numeric: true, render: (h) => (h.chenh ? formatMoney(h.chenh) : '—') },
                  { key: 'gt', header: 'Giải trình khi duyệt', wide: true, render: (h) => h.giaiTrinh ?? '—' },
                ]}
                rows={s.hoaDon}
                rowKey={(h) => h.hoaDonId}
                rowTone={(h) => (h.chenh && h.chenh !== '0' ? 'cho' : undefined)}
                empty={{ title: 'Chưa có hóa đơn nào gắn hợp đồng trong tháng' }}
              />
              {!s.duocXemTien && <p className="ui-chu-phu">Số tiền chỉ người có quyền xem đơn giá nội bộ thấy.</p>}
            </>
          )
        }
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Địa điểm – tuyến

function LocationsTab({ locations, locationName, canEdit, onChanged }: { locations: HaulLocation[]; locationName: (id: string) => string; canEdit: boolean; onChanged: () => void }) {
  const routes = useLoad(() => api.get<HaulRoute[]>('/tuyen-van-chuyen'), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const [loc, setLoc] = useState({ ma: '', ten: '', loai: 'MO' as HaulLocationKind, duAnId: '', lyTrinh: '' });
  const [route, setRoute] = useState({ diemDiId: '', diemDenId: '', cuLyKm: '', hieuLucTu: todayVietnam(), coChieuVe: true });
  const [adding, setAdding] = useState<'loc' | 'route' | null>(null);
  return (
    <>
      {canEdit && (
        <div className="ui-thanh">
          <Button variant="phu" onClick={() => setAdding('loc')}>Thêm địa điểm</Button>
          <Button variant="phu" onClick={() => setAdding('route')}>Thêm tuyến hoặc cự ly mới</Button>
        </div>
      )}
      <DataTable
        caption="Địa điểm"
        columns={[
          { key: 'ma', header: 'Mã', render: (l) => l.ma },
          { key: 'ten', header: 'Tên', render: (l) => l.ten },
          { key: 'loai', header: 'Loại', render: (l) => LOCATION_KIND_LABELS[l.loai] },
          { key: 'lt', header: 'Lý trình', render: (l) => l.lyTrinh ?? '—' },
          { key: 'tt', header: 'Trạng thái', render: (l) => (l.dangDung ? 'Đang dùng' : 'Ngừng dùng') },
        ]}
        rows={locations}
        rowKey={(l) => l.id}
        empty={{ title: 'Chưa có địa điểm' }}
      />
      <Status state={routes}>
        {(rows) => (
          <DataTable
            caption="Tuyến và cự ly (dòng mới có hiệu lực từ ngày; chuyến cũ giữ cự ly lúc đó)"
            columns={[
              { key: 'di', header: 'Điểm đi', render: (r) => r.diemDi ?? locationName(r.diemDiId) },
              { key: 'den', header: 'Điểm đến', render: (r) => r.diemDen ?? locationName(r.diemDenId) },
              { key: 'cl', header: 'Cự ly (km)', numeric: true, render: (r) => qty(r.cuLyKm) },
              { key: 'hl', header: 'Hiệu lực từ', render: (r) => r.hieuLucTu },
              { key: 'cv', header: 'Tính chiều về', render: (r) => (r.coChieuVe ? 'Có' : 'Không') },
            ]}
            rows={rows}
            rowKey={(r) => r.id}
            empty={{ title: 'Chưa có tuyến' }}
          />
        )}
      </Status>
      {adding === 'loc' && (
        <Dialog open title="Thêm địa điểm" onClose={() => setAdding(null)}>
          <TextInput label="Mã" value={loc.ma} onChange={(e) => setLoc({ ...loc, ma: e.target.value })} />
          <TextInput label="Tên" value={loc.ten} onChange={(e) => setLoc({ ...loc, ten: e.target.value })} />
          <SelectInput label="Loại" value={loc.loai} onChange={(e) => setLoc({ ...loc, loai: e.target.value as HaulLocationKind })}>
            {Object.entries(LOCATION_KIND_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectInput>
          {loc.loai === 'CONG_TRUONG' && (
            <>
              <SelectInput label="Dự án" value={loc.duAnId} onChange={(e) => setLoc({ ...loc, duAnId: e.target.value })}>
                <option value="">— Chọn dự án —</option>
                {(projects.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} – {p.name}
                  </option>
                ))}
              </SelectInput>
              <TextInput label="Lý trình" value={loc.lyTrinh} onChange={(e) => setLoc({ ...loc, lyTrinh: e.target.value })} />
            </>
          )}
          <FormActions>
            <ActionButton
              action={() => api.post('/dia-diem-van-chuyen', { ma: loc.ma.trim(), ten: loc.ten.trim(), loai: loc.loai, ...(loc.loai === 'CONG_TRUONG' ? { duAnId: loc.duAnId || null, lyTrinh: loc.lyTrinh.trim() || null } : {}) })}
              onDone={() => { setAdding(null); onChanged(); }}
            >
              Lưu địa điểm
            </ActionButton>
          </FormActions>
        </Dialog>
      )}
      {adding === 'route' && (
        <Dialog open title="Thêm tuyến hoặc cự ly mới" onClose={() => setAdding(null)}>
          <SelectInput label="Điểm đi" value={route.diemDiId} onChange={(e) => setRoute({ ...route, diemDiId: e.target.value })}>
            <option value="">— Chọn —</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.ma} – {l.ten}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Điểm đến" value={route.diemDenId} onChange={(e) => setRoute({ ...route, diemDenId: e.target.value })}>
            <option value="">— Chọn —</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.ma} – {l.ten}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Cự ly một chiều (km)" inputMode="decimal" value={route.cuLyKm} onChange={(e) => setRoute({ ...route, cuLyKm: e.target.value })} />
          <DateInput label="Hiệu lực từ" value={route.hieuLucTu} onChange={(e) => setRoute({ ...route, hieuLucTu: e.target.value })} />
          <CheckInput checked={route.coChieuVe} onChange={(e) => setRoute({ ...route, coChieuVe: e.target.checked })}>
            Tính cả chiều về khi đối chiếu nhiên liệu
          </CheckInput>
          <FormActions>
            <ActionButton
              action={() => api.post('/tuyen-van-chuyen', { diemDiId: route.diemDiId, diemDenId: route.diemDenId, cuLyKm: qtyInput(route.cuLyKm) ?? '', hieuLucTu: route.hieuLucTu, coChieuVe: route.coChieuVe })}
              onDone={() => { setAdding(null); routes.reload(); }}
            >
              Lưu tuyến
            </ActionButton>
          </FormActions>
        </Dialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Nhiên liệu

function FuelTab({ machines }: { machines: MachineRow[] }) {
  const [vehicle, setVehicle] = useState('');
  const today = todayVietnam();
  const [from, setFrom] = useState(`${monthOf(today)}-01`);
  const [to, setTo] = useState(today);
  const check = useLoad(() => (vehicle ? api.get<FuelCheck>(`/chuyen-xe-doi-chieu-nhien-lieu?xeMayId=${vehicle}&tuNgay=${from}&denNgay=${to}`) : Promise.resolve(null)), [vehicle, from, to]);
  return (
    <>
      <div className="ui-thanh">
        <SelectInput label="Xe" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
          <option value="">— Chọn xe —</option>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.ma} – {m.ten}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Status state={check}>
        {(c) =>
          !c ? (
            <EmptyState title="Chọn xe để đối chiếu nhiên liệu theo chuyến" />
          ) : (
            <Card title="Đối chiếu nhiên liệu theo km" tone={c.batThuong ? 'loi' : undefined}>
              <p>
                {c.soChuyen} chuyến đã xác nhận{c.soChuyenThieuCuLy ? ` (${c.soChuyenThieuCuLy} chuyến chưa có cự ly)` : ''} · {qty(c.tongKm)} km · {qty(c.tongLit)} lít
                {c.thucTe ? ` · thực tế ${qty(c.thucTe)} ${c.donVi}` : ''}
                {c.dinhMuc ? ` · định mức ${qty(c.dinhMuc)} ${c.donVi}` : ''}
              </p>
              <Notice tone={c.batThuong ? 'loi' : 'tin'} passive>
                {c.ghiChu}
              </Notice>
              <p className="ui-chu-phu">Cách tính: {c.cachTinh} Ngưỡng lệch: ±{c.nguongPhanTram}% (cấu hình máy thi công).</p>
            </Card>
          )
        }
      </Status>
    </>
  );
}

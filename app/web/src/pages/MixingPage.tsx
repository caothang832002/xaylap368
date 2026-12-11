// M16-4 (docs/51 mục M16.6): màn hình Trạm trộn — chọn trạm, thẻ Hôm nay (KPI, vé theo xe), Mẻ trộn (danh sách theo ngày, thành phần đặt –
// thực cân – sai số tô màu, ghi cách xử lý, nhập tệp xuất của máy trạm), Vé giao (lập vé trên điện thoại cho trạm, danh sách, in vé bằng
// chức năng in của trình duyệt theo mẫu của phần mềm), Cấp phối (phiên bản, thành phần, căn cứ duyệt), Đối chiếu (trạm – công trường).
// Và trang "Nhận vé giao" của dự án cho điện thoại công trường: vé đang đến, xác nhận khối lượng nhận, loại và lý do.
// Giao diện chỉ hiển thị và gửi; sai số, vé duy nhất, đơn giá (che), chi phí đều do máy chủ (M16-1, M16-1b, M16-2) quyết định.
// TT-UI-1: nút "Lập trạm", "Sửa trạm" (mã, tên, loại sản phẩm, địa điểm, kho nguyên liệu, cân, trưởng trạm, ngừng dùng) cho người có
// TRAM_TRON_GHI toàn công ty; danh mục chọn lấy từ GET /tram-tron/lua-chon.
import { Printer, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import { todayVietnam } from '../diary/model';
import { formatMoney } from '../format';
import type { MachineRow } from '../machines/model';
import {
  BATCH_STATUS, componentTone, DESIGN_STATUS, deviationText, MIXING_TAB_LABELS, MIXING_TABS, newRequestKey, plantFormOf, plantFormProblem, plantPayload, qty, qtyInput, receiveProblem, REJECT_REASONS, TICKET_STATUS, ticketsByVehicle, todayKpis, unitLabel,
  type Batch, type Design, type MixingTab, type Plant, type PlantOptions, type Recon, type ReconRow, type Ticket,
} from '../mixing/model';
import { href } from '../router';
import type { Material } from '../stock/model';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

const useMe = () => useLoad(() => api.get<Me>('/toi'), []);
const PLANT_KEY = 'tram-tron.tram';
const savedPlant = () => {
  try {
    return localStorage.getItem(PLANT_KEY) ?? '';
  } catch {
    return '';
  }
};

export function MixingPage({ tab }: { tab: MixingTab }) {
  const me = useMe();
  const plants = useLoad(() => api.get<Plant[]>('/tram-tron'), []);
  const [chosen, setChosen] = useState(savedPlant());
  const list = plants.data ?? [];
  const plantId = list.some((p) => p.id === chosen) ? chosen : (list[0]?.id ?? '');
  const choose = (id: string) => {
    setChosen(id);
    try {
      localStorage.setItem(PLANT_KEY, id);
    } catch {
      /* trình duyệt chặn lưu thì thôi */
    }
  };
  const canRecord = me.data ? canDo(me.data, 'TRAM_TRON_GHI', 'BAT_KY') : false;
  // Lập, sửa trạm: máy chủ đòi TRAM_TRON_GHI ở vai trò toàn công ty.
  const canManage = me.data ? canDo(me.data, 'TRAM_TRON_GHI', null) : false;
  const [editing, setEditing] = useState<Plant | 'moi' | null>(null);
  const current = list.find((p) => p.id === plantId) ?? null;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Thi công' }, { label: 'Trạm trộn' }]} />
      <PageHeader
        title="Trạm trộn"
        actions={
          canManage && current ? (
            <>
              <Button variant="phu" onClick={() => setEditing(current)}>
                Sửa trạm
              </Button>
              <Button variant="phu" onClick={() => setEditing('moi')}>
                Lập trạm
              </Button>
            </>
          ) : undefined
        }
      >
        {list.length > 1 && (
          <SelectInput label="Trạm" value={plantId} onChange={(e) => choose(e.target.value)}>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.ma} – {p.ten}
                {p.dangDung ? '' : ' (ngừng dùng)'}
                {p.soMeCanXuLy ? ` (${p.soMeCanXuLy} mẻ cần xử lý)` : ''}
              </option>
            ))}
          </SelectInput>
        )}
      </PageHeader>
      <Tabs label="Trạm trộn" active={tab} items={MIXING_TABS.map((id) => ({ id, label: MIXING_TAB_LABELS[id], href: href(`tram-tron/${id}`) }))} />
      <Status state={plants}>
        {() =>
          !plantId ? (
            <EmptyState
              title="Chưa có trạm trộn"
              hint="Trưởng trạm lập trạm (mã, kho nguyên liệu, cân) trước khi ghi mẻ và vé."
              action={canManage ? <Button onClick={() => setEditing('moi')}>Lập trạm</Button> : undefined}
            />
          ) : (
            <>
              {tab === 'hom-nay' && <TodayTab plantId={plantId} />}
              {tab === 'me-tron' && <BatchesTab plantId={plantId} canRecord={canRecord} />}
              {tab === 've-giao' && <TicketsTab plantId={plantId} canRecord={canRecord} />}
              {tab === 'cap-phoi' && <DesignsTab plantId={plantId} />}
              {tab === 'doi-chieu' && <ReconTab plantId={plantId} />}
            </>
          )
        }
      </Status>
      {editing && (
        <PlantDialog
          plant={editing === 'moi' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={(saved) => {
            setEditing(null);
            if (saved?.id) choose(saved.id);
            plants.reload();
          }}
        />
      )}
    </section>
  );
}

/** TT-UI-1: hộp thoại lập, sửa trạm. Mã trạm chỉ nhập khi lập (máy chủ không cho đổi mã); sửa thì có thêm ô "Đang dùng". */
function PlantDialog({ plant, onClose, onDone }: { plant: Plant | null; onClose: () => void; onDone: (saved: Plant | null) => void }) {
  const isNew = plant === null;
  const options = useLoad(() => api.get<PlantOptions>('/tram-tron/lua-chon'), []);
  const [f, setF] = useState(() => plantFormOf(plant));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const problem = plantFormProblem(f, isNew);
  return (
    <Dialog open title={isNew ? 'Lập trạm trộn' : `Sửa trạm ${plant.ma}`} onClose={onClose}>
      <Status state={options}>
        {(o) => (
          <>
            {isNew ? <TextInput label="Mã trạm" required value={f.ma} onChange={(e) => set({ ma: e.target.value })} /> : <p>Mã trạm: {plant.ma} (không đổi được)</p>}
            <TextInput label="Tên trạm" required value={f.ten} onChange={(e) => set({ ten: e.target.value })} />
            <SelectInput label="Loại sản phẩm" required value={f.loaiSanPham} onChange={(e) => set({ loaiSanPham: e.target.value })}>
              <option value="">— Chọn loại —</option>
              {o.loaiSanPham.map((k) => (
                <option key={k.ma} value={k.ma}>
                  {k.ten}
                </option>
              ))}
            </SelectInput>
            <TextInput label="Địa điểm" value={f.diaDiem} onChange={(e) => set({ diaDiem: e.target.value })} />
            <SelectInput label="Kho nguyên liệu" required hint="Chỉ chọn được kho công ty, để nguyên liệu của trạm không ghi vào chi phí dự án." value={f.khoId} onChange={(e) => set({ khoId: e.target.value })}>
              <option value="">— Chọn kho công ty —</option>
              {o.kho.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.ma} – {w.ten}
                </option>
              ))}
            </SelectInput>
            {o.kho.length === 0 && (
              <Notice tone="cho" passive>
                Chưa có kho công ty đang dùng. Lập kho công ty ở mục Vật tư kho trước.
              </Notice>
            )}
            <SelectInput label="Cân" value={f.canMayId} onChange={(e) => set({ canMayId: e.target.value })}>
              <option value="">— Không gắn cân —</option>
              {o.may.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.ma} – {m.ten}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Trưởng trạm" value={f.truongTramId} onChange={(e) => set({ truongTramId: e.target.value })}>
              <option value="">— Chưa chọn —</option>
              {o.nguoi.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.hoTen}
                </option>
              ))}
            </SelectInput>
            {!isNew && <CheckInput checked={f.dangDung} onChange={(e) => set({ dangDung: e.target.checked })}>Đang dùng</CheckInput>}
            {problem && (
              <Notice tone="cho" passive>
                {problem}
              </Notice>
            )}
            <FormActions>
              {!problem && (
                <ActionButton
                  action={() => (isNew ? api.post<Plant>('/tram-tron', plantPayload(f, true)) : api.patch<Plant>(`/tram-tron/${plant.id}`, plantPayload(f, false)))}
                  onDone={(r) => onDone((r as Plant | null) ?? null)}
                >
                  {isNew ? 'Lập trạm' : 'Lưu'}
                </ActionButton>
              )}
            </FormActions>
          </>
        )}
      </Status>
    </Dialog>
  );
}

function useNames() {
  const materials = useLoad(() => api.get<Material[]>('/vat-tu').catch(() => [] as Material[]), []);
  const machines = useLoad(() => api.get<MachineRow[]>('/may').catch(() => [] as MachineRow[]), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  return {
    material: (id: string) => {
      const m = (materials.data ?? []).find((x) => x.id === id);
      return m ? `${m.ma} – ${m.ten}` : 'Vật tư';
    },
    machine: (id: string) => {
      const m = (machines.data ?? []).find((x) => x.id === id);
      return m ? `${m.ma}${m.bienSo ? ` (${m.bienSo})` : ''}` : 'Xe';
    },
    project: (id: string) => (projects.data ?? []).find((p) => p.id === id)?.code ?? 'Dự án',
    machines: machines.data ?? [],
    projects: projects.data ?? [],
  };
}

// ---------------------------------------------------------------- Hôm nay

function TodayTab({ plantId }: { plantId: string }) {
  const day = todayVietnam();
  const batches = useLoad(() => api.get<Batch[]>(`/tram-tron/${plantId}/me-tron?ngay=${day}`), [plantId, day]);
  const tickets = useLoad(() => api.get<Ticket[]>(`/tram-tron/${plantId}/ve-giao?ngay=${day}`), [plantId, day]);
  const names = useNames();
  const k = todayKpis(batches.data ?? [], tickets.data ?? []);
  const groups = ticketsByVehicle((tickets.data ?? []).filter((t) => t.trangThai !== 'HUY'), names.machine);
  return (
    <>
      <KpiRow>
        <Kpi label="Số mẻ" value={k.soMe} />
        <Kpi label="Khối lượng sản xuất" value={qty(k.sanXuat)} />
        <Kpi label="Đã xuất (vé)" value={qty(k.daXuat)} />
        <Kpi label="Đã nhận ở công trường" value={qty(k.daNhan)} />
        <Kpi label="Mẻ cần xử lý" value={k.canXuLy} tone={k.canXuLy ? 'loi' : undefined} />
      </KpiRow>
      <Card title="Vé hôm nay theo xe">
        {groups.length === 0 ? (
          <EmptyState title="Hôm nay chưa có vé giao" />
        ) : (
          <ul className="ui-danh-sach-gon">
            {groups.map((g) => (
              <li key={g.xe}>
                <strong>
                  <Truck size={16} aria-hidden="true" /> {g.xe}
                </strong>{' '}
                — {g.ve.length} vé:{' '}
                {g.ve.map((t) => (
                  <span key={t.id}>
                    {t.so} ({qty(t.khoiLuongXuat)} {unitLabel(t.donVi)}, {names.project(t.duAnId)}, <StatusBadge tone={TICKET_STATUS[t.trangThai][1]}>{TICKET_STATUS[t.trangThai][0]}</StatusBadge>){' '}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Mẻ trộn

function BatchesTab({ plantId, canRecord }: { plantId: string; canRecord: boolean }) {
  const [day, setDay] = useState(todayVietnam());
  const [open, setOpen] = useState<Batch | null>(null);
  const [importing, setImporting] = useState(false);
  const batches = useLoad(() => api.get<Batch[]>(`/tram-tron/${plantId}/me-tron?ngay=${day}`), [plantId, day]);
  const names = useNames();
  const columns: Column<Batch>[] = [
    { key: 'so', header: 'Số mẻ', render: (b) => <Button variant="chu" onClick={() => setOpen(b)}>{b.so}</Button> },
    { key: 'gio', header: 'Giờ trộn', render: (b) => new Date(b.thoiDiemTron).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) },
    { key: 'cp', header: 'Cấp phối', render: (b) => `${b.capPhoi.ma} (phiên bản ${b.capPhoi.phienBan})` },
    { key: 'kl', header: 'Khối lượng', numeric: true, render: (b) => `${qty(b.khoiLuong)} ${unitLabel(b.capPhoi.donVi)}` },
    { key: 'nguon', header: 'Nguồn', render: (b) => (b.nguon === 'TEP_TRAM' ? 'Tệp trạm' : 'Nhập tay') },
    { key: 'tt', header: 'Trạng thái', render: (b) => <StatusBadge tone={BATCH_STATUS[b.trangThai][1]}>{BATCH_STATUS[b.trangThai][0]}</StatusBadge> },
  ];
  return (
    <>
      <div className="ui-thanh">
        <DateInput label="Ngày trộn" value={day} onChange={(e) => setDay(e.target.value)} />
        {canRecord && (
          <Button variant="phu" onClick={() => setImporting(true)}>
            Nhập tệp máy trạm
          </Button>
        )}
      </div>
      <Status state={batches}>
        {(rows) => <DataTable caption="Danh sách mẻ trộn" columns={columns} rows={rows} rowKey={(b) => b.id} rowTone={(b) => (b.trangThai === 'CAN_XU_LY' ? 'loi' : undefined)} empty={{ title: 'Ngày này chưa có mẻ trộn' }} />}
      </Status>
      {open && <BatchDialog batch={open} material={names.material} canRecord={canRecord} onClose={() => setOpen(null)} onDone={() => { setOpen(null); batches.reload(); }} />}
      {importing && <ImportDialog plantId={plantId} onClose={() => setImporting(false)} onDone={() => { setImporting(false); batches.reload(); }} />}
    </>
  );
}

function BatchDialog({ batch, material, canRecord, onClose, onDone }: { batch: Batch; material: (id: string) => string; canRecord: boolean; onClose: () => void; onDone: () => void }) {
  const [how, setHow] = useState('');
  return (
    <Dialog open title={`Mẻ trộn số ${batch.so}`} onClose={onClose}>
      <p>
        Cấp phối {batch.capPhoi.ma} – {batch.capPhoi.tenSanPham} (phiên bản {batch.capPhoi.phienBan}), {qty(batch.khoiLuong)} {unitLabel(batch.capPhoi.donVi)}.
      </p>
      <DataTable
        caption="Thành phần đặt – thực cân – sai số"
        columns={[
          { key: 'vt', header: 'Vật tư', render: (c) => material(c.vatTuId) },
          { key: 'dat', header: 'Đặt', numeric: true, render: (c) => qty(c.dat) },
          { key: 'can', header: 'Thực cân', numeric: true, render: (c) => qty(c.thucCan) },
          { key: 'lech', header: 'Lệch', numeric: true, render: (c) => <StatusBadge tone={componentTone(c)}>{deviationText(c.lech)}</StatusBadge> },
          { key: 'cho', header: 'Cho phép', numeric: true, render: (c) => (c.saiSoChoPhep === null ? 'Không đánh giá' : `±${deviationText(c.saiSoChoPhep).replace('+', '')}`) },
          { key: 'lo', header: 'Số lô', render: (c) => c.soLo ?? '—' },
        ]}
        rows={batch.thanhPhan}
        rowKey={(c) => c.vatTuId}
      />
      {batch.xuLy && <Notice tone="tin">Cách xử lý đã ghi: {batch.xuLy.cachXuLy}</Notice>}
      {batch.trangThai === 'CAN_XU_LY' && canRecord && (
        <>
          <TextInput label="Cách xử lý" value={how} onChange={(e) => setHow(e.target.value)} />
          <FormActions>
            <ActionButton action={() => api.post(`/me-tron/${batch.id}/xu-ly`, { cachXuLy: how.trim() })} onDone={onDone}>
              Ghi cách xử lý
            </ActionButton>
          </FormActions>
        </>
      )}
    </Dialog>
  );
}

interface ImportPreview {
  tep: string;
  loi: { dongTep?: number; noiDung?: string }[] | string[];
  tongHop: { soDong: number; soMeMoi: number; soMeTrung: number; soMeCanXuLy: number; soDongLoi: number };
}

function ImportDialog({ plantId, onClose, onDone }: { plantId: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = (save: boolean) => {
    const f = new FormData();
    if (file) f.append('tep', file);
    if (save) f.append('luuBanGhep', 'true');
    return f;
  };
  const read = async () => {
    setError(null);
    try {
      setPreview(await api.upload<ImportPreview>(`/tram-tron/${plantId}/me-tron/doc-thu`, form(false)));
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title="Nhập tệp máy trạm" onClose={onClose}>
      <p>Chọn tệp Excel xuất từ máy tính điều khiển trạm. Phần mềm đọc thử, hiện số mẻ mới, mẻ trùng, dòng lỗi; chưa ghi gì cho tới khi bấm "Nhập".</p>
      <label className="ui-o">
        <span className="ui-o-nhan">Tệp</span>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
      </label>
      <FormActions>
        <Button variant="phu" disabled={!file} onClick={read}>
          Đọc thử
        </Button>
      </FormActions>
      {error && <Notice tone="loi">{error}</Notice>}
      {preview && (
        <>
          <Notice tone={preview.tongHop.soDongLoi ? 'loi' : 'tin'}>
            {preview.tongHop.soDong} dòng: {preview.tongHop.soMeMoi} mẻ mới ({preview.tongHop.soMeCanXuLy} mẻ vượt sai số), {preview.tongHop.soMeTrung} mẻ trùng (bỏ qua), {preview.tongHop.soDongLoi} dòng lỗi.
            {preview.tongHop.soDongLoi > 0 && ' Còn dòng lỗi thì chưa nhập được: sửa tệp rồi đọc lại.'}
          </Notice>
          {preview.tongHop.soDongLoi === 0 && preview.tongHop.soMeMoi > 0 && (
            <FormActions>
              <ActionButton action={() => api.upload(`/tram-tron/${plantId}/me-tron/nhap-tep`, form(true))} onDone={onDone}>
                Nhập {preview.tongHop.soMeMoi} mẻ
              </ActionButton>
            </FormActions>
          )}
        </>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Vé giao

function TicketsTab({ plantId, canRecord }: { plantId: string; canRecord: boolean }) {
  const [day, setDay] = useState(todayVietnam());
  const [creating, setCreating] = useState(false);
  const [printing, setPrinting] = useState<Ticket | null>(null);
  const tickets = useLoad(() => api.get<Ticket[]>(`/tram-tron/${plantId}/ve-giao?ngay=${day}`), [plantId, day]);
  const names = useNames();
  const seesPrice = (tickets.data ?? []).some((t) => t.donGia !== null);
  const columns: Column<Ticket>[] = [
    { key: 'so', header: 'Số vé', render: (t) => t.so },
    { key: 'gio', header: 'Giờ đi', render: (t) => new Date(t.gioDi).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) },
    { key: 'xe', header: 'Xe', render: (t) => (t.xeMayId ? names.machine(t.xeMayId) : (t.bienSoXe ?? '—')) },
    { key: 'da', header: 'Dự án', render: (t) => names.project(t.duAnId) },
    { key: 'cp', header: 'Cấp phối', render: (t) => t.maCapPhoi },
    { key: 'xuat', header: 'Xuất', numeric: true, render: (t) => `${qty(t.khoiLuongXuat)} ${unitLabel(t.donVi)}` },
    { key: 'nhan', header: 'Nhận', numeric: true, render: (t) => qty(t.khoiLuongNhan) },
    ...(seesPrice ? [{ key: 'tien', header: 'Thành tiền', numeric: true, render: (t: Ticket) => (t.thanhTien ? formatMoney(t.thanhTien) : '—') }] : []),
    { key: 'tt', header: 'Trạng thái', render: (t) => <StatusBadge tone={TICKET_STATUS[t.trangThai][1]}>{TICKET_STATUS[t.trangThai][0]}</StatusBadge> },
    { key: 'in', header: '', render: (t) => <Button variant="chu" small icon={<Printer size={16} />} onClick={() => setPrinting(t)}>In vé</Button> },
  ];
  return (
    <>
      <div className="ui-thanh">
        <DateInput label="Ngày xuất" value={day} onChange={(e) => setDay(e.target.value)} />
        {canRecord && <Button onClick={() => setCreating(true)}>Lập vé giao</Button>}
      </div>
      <Status state={tickets}>{(rows) => <DataTable caption="Danh sách vé giao" columns={columns} rows={rows} rowKey={(t) => t.id} rowTone={(t) => (t.trangThai === 'NHAN_THIEU' ? 'loi' : undefined)} empty={{ title: 'Ngày này chưa có vé giao' }} />}</Status>
      {creating && <TicketForm plantId={plantId} day={day} names={names} onClose={() => setCreating(false)} onDone={() => { setCreating(false); tickets.reload(); }} />}
      {printing && <TicketPrint ticket={printing} names={names} onClose={() => setPrinting(null)} />}
    </>
  );
}

/** Lập vé trên điện thoại cho trạm: chọn mẻ của ngày (cùng cấp phối), xe, dự án nhận. Gửi lại cùng mã yêu cầu không sinh vé thứ hai. */
function TicketForm({ plantId, day, names, onClose, onDone }: { plantId: string; day: string; names: ReturnType<typeof useNames>; onClose: () => void; onDone: () => void }) {
  const batches = useLoad(() => api.get<Batch[]>(`/tram-tron/${plantId}/me-tron?ngay=${day}`), [plantId, day]);
  const [key] = useState(newRequestKey);
  const [f, setF] = useState({ meId: '', khoiLuong: '', xeMayId: '', bienSoXe: '', tenTaiXe: '', duAnId: '', viTri: '', maMau: '' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const trucks = names.machines.filter((m) => m.trangThai !== 'NGUNG_DUNG');
  return (
    <Dialog open title="Lập vé giao" onClose={onClose}>
      <SelectInput label="Mẻ trộn" value={f.meId} onChange={(e) => set({ meId: e.target.value })}>
        <option value="">— Chọn mẻ —</option>
        {(batches.data ?? []).map((b) => (
          <option key={b.id} value={b.id}>
            Mẻ {b.so} – {b.capPhoi.ma} – {qty(b.khoiLuong)} {unitLabel(b.capPhoi.donVi)}
          </option>
        ))}
      </SelectInput>
      <TextInput label="Khối lượng lấy từ mẻ" inputMode="decimal" value={f.khoiLuong} onChange={(e) => set({ khoiLuong: e.target.value })} />
      <SelectInput label="Xe" value={f.xeMayId} onChange={(e) => set({ xeMayId: e.target.value })}>
        <option value="">Xe ngoài (ghi biển số)</option>
        {trucks.map((m) => (
          <option key={m.id} value={m.id}>
            {m.ma} – {m.ten}
          </option>
        ))}
      </SelectInput>
      {!f.xeMayId && <TextInput label="Biển số xe ngoài" value={f.bienSoXe} onChange={(e) => set({ bienSoXe: e.target.value })} />}
      <TextInput label="Tài xế" value={f.tenTaiXe} onChange={(e) => set({ tenTaiXe: e.target.value })} />
      <SelectInput label="Dự án nhận" value={f.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
        <option value="">— Chọn dự án —</option>
        {names.projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} – {p.name}
          </option>
        ))}
      </SelectInput>
      <TextInput label="Cấu kiện, vị trí đổ" value={f.viTri} onChange={(e) => set({ viTri: e.target.value })} />
      <TextInput label="Mã mẫu thí nghiệm (nếu có)" value={f.maMau} onChange={(e) => set({ maMau: e.target.value })} />
      <FormActions>
        <ActionButton
          action={() =>
            api.post(`/tram-tron/${plantId}/ve-giao`, {
              maYeuCau: key, me: [{ meId: f.meId, khoiLuong: qtyInput(f.khoiLuong) ?? '' }], xeMayId: f.xeMayId || null, bienSoXe: f.xeMayId ? null : f.bienSoXe.trim() || null,
              tenTaiXe: f.tenTaiXe.trim() || null, gioDi: new Date().toISOString(), duAnId: f.duAnId, viTri: f.viTri.trim() || null, maMauThiNghiem: f.maMau.trim() || null,
            })
          }
          onDone={onDone}
        >
          Lập vé
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

/** Mẫu in vé của phần mềm (không chép mẫu của hãng nào); in bằng chức năng in của trình duyệt. */
function TicketPrint({ ticket: t, names, onClose }: { ticket: Ticket; names: ReturnType<typeof useNames>; onClose: () => void }) {
  return (
    <Dialog open title={`Vé giao số ${t.so}`} onClose={onClose}>
      <div>
        <dl className="ui-thong-tin">
          <dt>Trạm</dt>
          <dd>{t.maTram}</dd>
          <dt>Số vé</dt>
          <dd>{t.so}</dd>
          <dt>Giờ đi</dt>
          <dd>{new Date(t.gioDi).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</dd>
          <dt>Sản phẩm (cấp phối)</dt>
          <dd>{t.maCapPhoi}</dd>
          <dt>Khối lượng xuất</dt>
          <dd>
            {qty(t.khoiLuongXuat)} {unitLabel(t.donVi)}
          </dd>
          <dt>Mẻ</dt>
          <dd>{t.me.map((m) => `${m.soMe} (${qty(m.khoiLuong)})`).join(', ')}</dd>
          <dt>Xe – tài xế</dt>
          <dd>
            {t.xeMayId ? names.machine(t.xeMayId) : (t.bienSoXe ?? '—')} – {t.tenTaiXe ?? '—'}
          </dd>
          <dt>Dự án nhận</dt>
          <dd>{names.project(t.duAnId)}</dd>
          <dt>Vị trí đổ</dt>
          <dd>{t.viTri ?? '—'}</dd>
          <dt>Mã mẫu thí nghiệm</dt>
          <dd>{t.maMauThiNghiem ?? '—'}</dd>
        </dl>
        <p>Người nhận ở công trường ký: ............................ Khối lượng nhận: ............ Loại: ............</p>
      </div>
      <FormActions>
        <Button icon={<Printer size={16} />} onClick={() => window.print()}>
          In
        </Button>
      </FormActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Cấp phối

function DesignsTab({ plantId }: { plantId: string }) {
  const designs = useLoad(() => api.get<Design[]>(`/tram-tron/${plantId}/cap-phoi`), [plantId]);
  const names = useNames();
  return (
    <Status state={designs}>
      {(rows) =>
        rows.length === 0 ? (
          <EmptyState title="Trạm chưa có cấp phối" />
        ) : (
          <>
            {rows.map((d) => (
              <Card key={d.id} title={`${d.ma} – ${d.tenSanPham} · phiên bản ${d.phienBan}`} actions={<StatusBadge tone={DESIGN_STATUS[d.trangThai][1]}>{DESIGN_STATUS[d.trangThai][0]}</StatusBadge>}>
                <p>
                  Hiệu lực {d.hieuLucTu ?? '—'} → {d.hieuLucDen ?? 'nay'} · Đơn vị {unitLabel(d.donVi)}
                  {d.canCuDuyet ? ` · Căn cứ duyệt: ${d.canCuDuyet.soVanBan}${d.canCuDuyet.ngayVanBan ? ` ngày ${d.canCuDuyet.ngayVanBan}` : ''}${d.canCuDuyet.benDuyet ? ` (${d.canCuDuyet.benDuyet})` : ''}` : ' · Chưa ghi căn cứ duyệt'}
                </p>
                <DataTable
                  caption={`Thành phần cấp phối ${d.ma} phiên bản ${d.phienBan}`}
                  columns={[
                    { key: 'vt', header: 'Vật tư', render: (c) => names.material(c.vatTuId) },
                    { key: 'kl', header: `Cho 1 ${unitLabel(d.donVi)}`, numeric: true, render: (c) => qty(c.khoiLuong) },
                    { key: 'ss', header: 'Sai số cho phép', numeric: true, render: (c) => (c.saiSoChoPhep === null ? 'Không đánh giá' : `±${deviationText(c.saiSoChoPhep).replace('+', '')}`) },
                  ]}
                  rows={d.thanhPhan}
                  rowKey={(c) => c.vatTuId}
                />
              </Card>
            ))}
          </>
        )
      }
    </Status>
  );
}

// ---------------------------------------------------------------- Đối chiếu

function ReconTab({ plantId }: { plantId: string }) {
  const [from, setFrom] = useState(todayVietnam());
  const [to, setTo] = useState(todayVietnam());
  const recon = useLoad(() => api.get<Recon>(`/doi-chieu-tram-tron?tuNgay=${from}&denNgay=${to}&tramId=${plantId}`), [plantId, from, to]);
  type ReconLine = { r: ReconRow; p: ReconRow['duAn'][number] | null; first: boolean };
  const flat = useMemo<ReconLine[]>(
    () => (recon.data?.dong ?? []).flatMap((r): ReconLine[] => (r.duAn.length ? r.duAn.map((p, i) => ({ r, p, first: i === 0 })) : [{ r, p: null, first: true }])),
    [recon.data],
  );
  return (
    <>
      <div className="ui-thanh">
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Status state={recon}>
        {(data) => (
          <>
            <DataTable
              caption="Đối chiếu trạm – công trường"
              columns={[
                { key: 'ngay', header: 'Ngày', render: (x) => (x.first ? x.r.ngay : '') },
                { key: 'cp', header: 'Cấp phối', render: (x) => (x.first ? x.r.maCapPhoi : '') },
                { key: 'sx', header: 'Sản xuất', numeric: true, render: (x) => (x.first ? qty(x.r.sanXuat) : '') },
                { key: 'xuat', header: 'Xuất (vé)', numeric: true, render: (x) => (x.first ? qty(x.r.xuat) : '') },
                { key: 'da', header: 'Dự án', render: (x) => x.p?.maDuAn ?? '—' },
                { key: 'nhan', header: 'Nhận', numeric: true, render: (x) => (x.p ? qty(x.p.nhan) : '—') },
                { key: 'loai', header: 'Loại', numeric: true, render: (x) => (x.p ? qty(x.p.loai) : '—') },
                { key: 'cxn', header: 'Chưa xác nhận', numeric: true, render: (x) => (x.p ? qty(x.p.chuaXacNhan) : '—') },
                { key: 'chenh', header: 'Chênh', numeric: true, render: (x) => (x.p ? qty(x.p.chenh) : '—') },
              ]}
              rows={flat}
              rowKey={(x, i) => `${x.r.ngay}-${x.r.maCapPhoi}-${i}`}
              rowTone={(x) => (x.p && x.p.soVeNhanThieu > 0 ? 'loi' : undefined)}
              empty={{ title: 'Không có mẻ hay vé trong khoảng này' }}
            />
            <p className="ui-chu-phu">{data.ghiChu}</p>
            {data.veNhanThieu.length > 0 && (
              <Card title="Vé nhận thiếu" tone="loi">
                <ul>
                  {data.veNhanThieu.map((v) => (
                    <li key={v.id}>
                      Vé {v.so} ngày {v.ngay}: xuất {qty(v.xuat)}, nhận {qty(v.nhan)}, loại {qty(v.loai)}, thiếu {qty(v.thieu)}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Điện thoại công trường: nhận vé giao

/** Vé đang đến dự án (DA_XUAT): bấm xác nhận nhận, nhập khối lượng nhận, loại và lý do. Ảnh chụp: chưa có (ghi ở hàng đợi). */
export function SiteTicketsPage({ projectId }: { projectId: string }) {
  const tickets = useLoad(() => api.get<Ticket[]>(`/du-an/${projectId}/ve-giao?trangThai=DA_XUAT`), [projectId]);
  const [open, setOpen] = useState<Ticket | null>(null);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href(`du-an/${projectId}`) }, { label: 'Nhận vé giao' }]} />
      <PageHeader title="Vé đang đến dự án" />
      <Status state={tickets}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="Không có vé nào đang đến" hint="Vé trạm trộn lập cho dự án này sẽ hiện ở đây để xác nhận nhận." />
          ) : (
            <ul className="ui-ds-the">
              {rows.map((t) => (
                <li key={t.id}>
                  <Card title={`Vé ${t.so} · ${t.maTram}`}>
                    <p>
                      {t.maCapPhoi}: {qty(t.khoiLuongXuat)} {unitLabel(t.donVi)} · đi lúc {new Date(t.gioDi).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}
                      {t.viTri ? ` · ${t.viTri}` : ''}
                    </p>
                    {t.canhBao.map((w) => (
                      <Notice key={w} tone="cho" passive>
                        {w}
                      </Notice>
                    ))}
                    <Button onClick={() => setOpen(t)}>Xác nhận nhận</Button>
                  </Card>
                </li>
              ))}
            </ul>
          )
        }
      </Status>
      {open && <ReceiveDialog ticket={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); tickets.reload(); }} />}
    </section>
  );
}

function ReceiveDialog({ ticket, onClose, onDone }: { ticket: Ticket; onClose: () => void; onDone: () => void }) {
  const [received, setReceived] = useState(qty(ticket.khoiLuongXuat));
  const [rejected, setRejected] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const problem = receiveProblem(ticket.khoiLuongXuat, received, rejected, reason);
  return (
    <Dialog open title={`Nhận vé ${ticket.so}`} onClose={onClose}>
      <p>
        Xuất {qty(ticket.khoiLuongXuat)} {unitLabel(ticket.donVi)}. Nhận ít hơn xuất trừ loại thì vé ghi "nhận thiếu" và hiện ở đối chiếu trạm – công trường.
      </p>
      <TextInput label="Khối lượng nhận" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
      <TextInput label="Khối lượng loại" inputMode="decimal" value={rejected} onChange={(e) => setRejected(e.target.value)} />
      <SelectInput label="Lý do loại" value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">— Không loại —</option>
        {REJECT_REASONS.map((r) => (
          <option key={r.code} value={r.code}>
            {r.label}
          </option>
        ))}
      </SelectInput>
      {reason && <TextInput label="Ghi chú loại" value={note} onChange={(e) => setNote(e.target.value)} />}
      {problem && <Notice tone="cho" passive>{problem}</Notice>}
      <FormActions>
        {!problem && (
          <ActionButton
            action={() => api.post(`/ve-giao/${ticket.id}/nhan`, { khoiLuongNhan: qtyInput(received), khoiLuongLoai: qtyInput(rejected), lyDoLoai: reason || null, ghiChuLoai: note.trim() || null })}
            onDone={onDone}
          >
            Xác nhận
          </ActionButton>
        )}
      </FormActions>
    </Dialog>
  );
}

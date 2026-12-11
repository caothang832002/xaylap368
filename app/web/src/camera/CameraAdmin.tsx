// M24-8 (docs/57 mục 3.1, 4.5, 4.7, 4.9, 6.2; PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU): thẻ Quản trị → Camera (quyền CAMERA_CAU_HINH).
// - Máy phân tích: danh sách, nhịp, tạo, đổi khóa (bí mật hiện MỘT lần, có nút chép, đóng hộp thoại là không xem lại được), tạm tắt, thu hồi.
// - Camera: danh sách toàn công ty, lọc theo dự án và máy phân tích, thêm, sửa, thời kỳ thuộc dự án (máy chủ chặn thời kỳ chồng nhau).
// - Vùng: ảnh mẫu (ảnh tiến độ gần nhất) với lớp SVG vẽ đa giác bằng bấm điểm, vạch cổng có mũi tên chiều vào; sửa = phiên bản mới.
// - Lịch chụp; Ngưỡng và thời hạn lưu (cấu hình `camera`); Pháp lý dự án (PL-44, PL-70: thiếu thì cảnh báo VÀNG, không chặn bật camera);
//   Độ chính xác (camera × loại × mô hình; số báo sai chờ M24-5).
// Không có ô nào cho địa chỉ luồng, IP, tài khoản hay mật khẩu đầu ghi. Không nhận diện khuôn mặt. Máy chủ kiểm quyền và dữ liệu.
import { useMemo, useRef, useState, type MouseEvent } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, FormActions, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatRateBp } from '../format';
import { Files } from '../pages/FieldworkPage';
import {
  addPoint, ANALYZER_STATUS_LABELS, ANALYZER_STATUS_TONE, CAMERA_ADMIN_SECTIONS, fieldText, gateArrow, getPath, heartbeatText, normalizePoint, parseClockList,
  parseField, parseWindows, SAFETY_KIND_LABELS, setPath, svgPoints, THRESHOLD_FIELDS, VEHICLE_LABELS, VEHICLE_TYPES, WEEKDAY_LABELS, ZONE_KIND_CLASS,
  ZONE_KIND_LABELS, ZONE_KINDS, ZONE_STATUS_LABELS, zoneErrors,
  type AccuracyReport, type AdminCamera, type AnalyzerSecret, type AnalyzerView, type CameraAdminSection, type Point, type ProjectLegal, type ScheduleView,
  type ZoneKind, type ZoneView,
} from './admin-model';
import { AuthImage } from './AuthImage';
import { CAMERA_PURPOSE_LABELS, CAMERA_STATUS_LABELS, CAMERA_STATUS_TONE, FIRE_DISCLAIMER, FIRE_SEVERITY_LABELS, purposeText } from './model';
import { NeedsCheckBadge } from './PeopleChart';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

// ---------------------------------------------------------------- Máy phân tích

function SecretDialog({ secret, onClose }: { secret: AnalyzerSecret; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open title={`Bí mật của máy phân tích ${secret.ma}`} onClose={onClose}>
      <Notice tone="cho" title="Chỉ hiện một lần">
        Đóng hộp thoại này sẽ không xem lại được. Hãy chép bí mật vào cấu hình của gói máy phân tích tại trụ sở ngay bây giờ. {secret.luuY}
      </Notice>
      <TextInput label="Bí mật" readOnly value={secret.biMat} onFocus={(e) => e.target.select()} />
      <FormActions>
        <Button
          onClick={() => {
            void navigator.clipboard?.writeText(secret.biMat).then(() => setCopied(true), () => setCopied(false));
          }}
        >
          Chép bí mật
        </Button>
        <Button variant="phu" onClick={onClose}>Tôi đã lưu, đóng</Button>
        {copied && <span role="status">Đã chép.</span>}
      </FormActions>
    </Dialog>
  );
}

function AnalyzerDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (s: AnalyzerSecret) => void }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [place, setPlace] = useState('Trụ sở');
  const [note, setNote] = useState('');
  return (
    <Dialog open title="Thêm máy phân tích" onClose={onClose}>
      <TextInput label="Mã" required value={code} maxLength={40} onChange={(e) => setCode(e.target.value)} hint="Chữ không dấu, chữ số, gạch ngang. Ví dụ MAY-TRU-SO-01." />
      <TextInput label="Tên" required value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      <TextInput label="Nơi đặt" value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} />
      <TextArea label="Ghi chú" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      <p className="ui-chu-phu">Không nhập địa chỉ IP, tài khoản hay mật khẩu đầu ghi: phần mềm không lưu các thông tin đó.</p>
      <FormActions>
        {code.trim() && name.trim() ? (
          <ActionButton
            action={() => api.post<AnalyzerSecret>('/camera/may-phan-tich', { ma: code.trim(), ten: name.trim(), ...(place.trim() ? { noiDat: place.trim() } : {}), ...(note.trim() ? { ghiChu: note.trim() } : {}) })}
            onDone={(r) => onCreated(r as AnalyzerSecret)}
          >
            Tạo và lấy bí mật
          </ActionButton>
        ) : (
          <Button disabled>Tạo và lấy bí mật</Button>
        )}
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function AnalyzersSection() {
  const list = useLoad(() => api.get<AnalyzerView[]>('/camera/may-phan-tich'), []);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<AnalyzerSecret | null>(null);
  const showSecret = (s: AnalyzerSecret) => {
    setAdding(false);
    setSecret(s);
    list.reload();
  };
  const columns: Column<AnalyzerView>[] = [
    { key: 'ma', header: 'Mã', render: (r) => r.ma },
    { key: 'ten', header: 'Tên', wide: true, render: (r) => r.ten },
    { key: 'noiDat', header: 'Nơi đặt', render: (r) => r.noiDat },
    { key: 'trangThai', header: 'Trạng thái', render: (r) => <StatusBadge tone={ANALYZER_STATUS_TONE[r.trangThai] ?? 'nhap'}>{ANALYZER_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
    { key: 'nhip', header: 'Nhịp gần nhất', render: (r) => heartbeatText(r.nhipGanNhat) },
    { key: 'khoa', header: 'Khóa', render: (r) => `${r.khoaBatDau}…` },
    { key: 'goi', header: 'Phiên bản gói', render: (r) => r.phienBanGoi ?? '—' },
    {
      key: 'hanhDong',
      header: '',
      render: (r) =>
        r.trangThai === 'THU_HOI' ? (
          <span className="ui-chu-phu">Đã thu hồi</span>
        ) : (
          <>
            <ActionButton small variant="phu" confirm={`Đổi khóa của ${r.ma}? Khóa cũ thôi dùng được ngay; phải cập nhật gói máy phân tích.`} action={() => api.post<AnalyzerSecret>(`/camera/may-phan-tich/${r.id}/doi-khoa`)} onDone={(s) => showSecret(s as AnalyzerSecret)}>
              Đổi khóa
            </ActionButton>
            {r.trangThai === 'TAM_TAT' ? (
              <ActionButton small variant="phu" action={() => api.post(`/camera/may-phan-tich/${r.id}/trang-thai`, { trangThai: 'HOAT_DONG' })} onDone={list.reload}>Bật lại</ActionButton>
            ) : (
              <ActionButton small variant="phu" action={() => api.post(`/camera/may-phan-tich/${r.id}/trang-thai`, { trangThai: 'TAM_TAT' })} onDone={list.reload}>Tạm tắt</ActionButton>
            )}
            <ActionButton small variant="chu" confirm={`Thu hồi ${r.ma}? Không mở lại được; camera phải chuyển sang máy khác.`} action={() => api.post(`/camera/may-phan-tich/${r.id}/trang-thai`, { trangThai: 'THU_HOI' })} onDone={list.reload}>
              Thu hồi
            </ActionButton>
          </>
        ),
    },
  ];
  return (
    <Card title="Máy phân tích" actions={<Button small onClick={() => setAdding(true)}>Thêm máy phân tích</Button>}>
      <p className="ui-chu-phu">Máy phân tích đặt tại trụ sở, tự đọc camera và gửi sự kiện đã ký. Khóa chỉ lưu dạng băm; bí mật chỉ hiện một lần khi tạo hoặc đổi khóa.</p>
      <Status state={list}>{(rows) => <DataTable caption="Máy phân tích" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có máy phân tích nào.' }} />}</Status>
      {adding && <AnalyzerDialog onClose={() => setAdding(false)} onCreated={showSecret} />}
      {secret && <SecretDialog secret={secret} onClose={() => setSecret(null)} />}
    </Card>
  );
}

// ---------------------------------------------------------------- Camera và thời kỳ

interface CameraDraft {
  ma: string;
  ten: string;
  mayPhanTichId: string;
  soKenh: string;
  viTri: string;
  mucDich: string[];
  phuToanBoKhuLamViec: boolean;
  trangThai: string;
}

function CameraDialog({ camera, analyzers, onClose, onDone }: { camera: AdminCamera | null; analyzers: AnalyzerView[]; onClose: () => void; onDone: () => void }) {
  const [d, setD] = useState<CameraDraft>(() => ({
    ma: camera?.ma ?? '',
    ten: camera?.ten ?? '',
    mayPhanTichId: camera?.mayPhanTichId ?? '',
    soKenh: String(camera?.soKenh ?? 1),
    viTri: camera?.viTri ?? '',
    mucDich: camera?.mucDich ?? [],
    phuToanBoKhuLamViec: camera?.phuToanBoKhuLamViec ?? false,
    trangThai: camera?.trangThai === 'TAM_TAT' ? 'TAM_TAT' : 'HOAT_DONG',
  }));
  const set = (patch: Partial<CameraDraft>) => setD((x) => ({ ...x, ...patch }));
  const channel = /^\d+$/.test(d.soKenh.trim()) ? Number(d.soKenh) : null;
  const valid = d.ma.trim() && d.ten.trim() && d.mayPhanTichId && channel !== null && d.mucDich.length > 0;
  const usable = analyzers.filter((a) => a.trangThai !== 'THU_HOI' || a.id === camera?.mayPhanTichId);
  const send = () =>
    camera
      ? api.patch(`/camera/camera/${camera.id}`, { ten: d.ten.trim(), mayPhanTichId: d.mayPhanTichId, soKenh: channel, viTri: d.viTri.trim() || null, mucDich: d.mucDich, phuToanBoKhuLamViec: d.phuToanBoKhuLamViec, trangThai: d.trangThai })
      : api.post('/camera/camera', { ma: d.ma.trim(), ten: d.ten.trim(), mayPhanTichId: d.mayPhanTichId, soKenh: channel, ...(d.viTri.trim() ? { viTri: d.viTri.trim() } : {}), mucDich: d.mucDich, phuToanBoKhuLamViec: d.phuToanBoKhuLamViec });
  return (
    <Dialog open title={camera ? `Sửa camera ${camera.ma}` : 'Thêm camera'} onClose={onClose}>
      <TextInput label="Mã camera" required disabled={Boolean(camera)} value={d.ma} maxLength={40} onChange={(e) => set({ ma: e.target.value })} />
      <TextInput label="Tên camera" required value={d.ten} maxLength={200} onChange={(e) => set({ ten: e.target.value })} />
      <SelectInput label="Máy phân tích" required value={d.mayPhanTichId} onChange={(e) => set({ mayPhanTichId: e.target.value })}>
        <option value="">— Chọn máy —</option>
        {usable.map((a) => <option key={a.id} value={a.id}>{a.ma} — {a.ten}</option>)}
      </SelectInput>
      <TextInput label="Số kênh trên đầu ghi" inputMode="numeric" value={d.soKenh} onChange={(e) => set({ soKenh: e.target.value })} hint="Chỉ số kênh; không nhập địa chỉ luồng." />
      <TextInput label="Vị trí, hướng nhìn" value={d.viTri} maxLength={500} onChange={(e) => set({ viTri: e.target.value })} />
      <fieldset className="ui-nhom-o">
        <legend>Mục đích</legend>
        {Object.entries(CAMERA_PURPOSE_LABELS).map(([code, label]) => (
          <CheckInput key={code} checked={d.mucDich.includes(code)} onChange={(e) => set({ mucDich: e.target.checked ? [...d.mucDich, code] : d.mucDich.filter((x) => x !== code) })}>{label}</CheckInput>
        ))}
      </fieldset>
      <CheckInput checked={d.phuToanBoKhuLamViec} onChange={(e) => set({ phuToanBoKhuLamViec: e.target.checked })}>Camera phủ toàn bộ khu làm việc (mới cảnh báo lệch người – chấm công)</CheckInput>
      {camera && (
        <SelectInput label="Trạng thái" value={d.trangThai} onChange={(e) => set({ trangThai: e.target.value })}>
          <option value="HOAT_DONG">Đang hoạt động</option>
          <option value="TAM_TAT">Tạm tắt</option>
        </SelectInput>
      )}
      {!valid && <p className="ui-chu-phu">Cần mã, tên, máy phân tích, số kênh và ít nhất một mục đích.</p>}
      <FormActions>
        {valid ? <ActionButton action={send} onDone={() => { onDone(); onClose(); }}>Lưu camera</ActionButton> : <Button disabled>Lưu camera</Button>}
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function PeriodDialog({ camera, projects, onClose, onDone }: { camera: AdminCamera; projects: ProjectOption[]; onClose: () => void; onDone: () => void }) {
  const [project, setProject] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [closeAt, setCloseAt] = useState('');
  const open = camera.thoiKy.find((p) => !p.denNgay) ?? null;
  const name = (id: string) => projects.find((p) => p.id === id)?.code ?? id.slice(0, 8);
  return (
    <Dialog open title={`Thời kỳ dự án của ${camera.ma}`} onClose={onClose}>
      <ul className="ui-ds-gon">
        {camera.thoiKy.length === 0 && <li className="ui-chu-phu">Chưa gán dự án nào.</li>}
        {camera.thoiKy.map((p) => (
          <li key={p.id}>{name(p.duAnId)}: {p.tuNgay} – {p.denNgay ?? 'đang dùng'}</li>
        ))}
      </ul>
      {open && (
        <FormSection title="Đóng thời kỳ đang dùng (camera chuyển công trường)">
          <DateInput label="Ngày kết thúc" value={closeAt} onChange={(e) => setCloseAt(e.target.value)} />
          {closeAt ? (
            <ActionButton variant="phu" action={() => api.post(`/camera/thoi-ky/${open.id}/dong`, { denNgay: closeAt })} onDone={() => { onDone(); onClose(); }}>Đóng thời kỳ</ActionButton>
          ) : (
            <Button variant="phu" disabled>Đóng thời kỳ</Button>
          )}
        </FormSection>
      )}
      <FormSection title="Mở thời kỳ mới">
        <SelectInput label="Dự án" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">— Chọn dự án —</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
        </SelectInput>
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày (để trống = đang dùng)" value={to} onChange={(e) => setTo(e.target.value)} />
      </FormSection>
      <p className="ui-chu-phu">Hai thời kỳ của cùng camera không được chồng nhau; sự kiện được gán dự án theo thời điểm xảy ra.</p>
      <FormActions>
        {project && from ? (
          <ActionButton action={() => api.post(`/camera/camera/${camera.id}/thoi-ky`, { duAnId: project, tuNgay: from, ...(to ? { denNgay: to } : {}) })} onDone={() => { onDone(); onClose(); }}>Mở thời kỳ</ActionButton>
        ) : (
          <Button disabled>Mở thời kỳ</Button>
        )}
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function CamerasSection({ projects }: { projects: ProjectOption[] }) {
  const [project, setProject] = useState('');
  const [analyzer, setAnalyzer] = useState('');
  const query = new URLSearchParams({ ...(project ? { duAnId: project } : {}), ...(analyzer ? { mayPhanTichId: analyzer } : {}) }).toString();
  const data = useLoad(() => Promise.all([api.get<AdminCamera[]>(`/camera/camera${query ? `?${query}` : ''}`), api.get<AnalyzerView[]>('/camera/may-phan-tich')]), [query]);
  const [editing, setEditing] = useState<AdminCamera | 'moi' | null>(null);
  const [periodOf, setPeriodOf] = useState<AdminCamera | null>(null);
  const projectCode = (id: string | null) => (id ? projects.find((p) => p.id === id)?.code ?? '—' : 'Chưa gán');
  return (
    <Card title="Camera" actions={<Button small onClick={() => setEditing('moi')}>Thêm camera</Button>}>
      <div className="ui-luoi-o">
        <SelectInput label="Lọc theo dự án" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">Mọi dự án</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
        </SelectInput>
        <Status state={data}>
          {([, analyzers]) => (
            <SelectInput label="Lọc theo máy phân tích" value={analyzer} onChange={(e) => setAnalyzer(e.target.value)}>
              <option value="">Mọi máy</option>
              {analyzers.map((a) => <option key={a.id} value={a.id}>{a.ma}</option>)}
            </SelectInput>
          )}
        </Status>
      </div>
      <Status state={data}>
        {([cameras, analyzers]) => {
          const analyzerCode = (id: string) => analyzers.find((a) => a.id === id)?.ma ?? '—';
          const columns: Column<AdminCamera>[] = [
            { key: 'ma', header: 'Mã', render: (r) => r.ma },
            { key: 'ten', header: 'Tên', wide: true, render: (r) => r.ten },
            { key: 'may', header: 'Máy phân tích', render: (r) => `${analyzerCode(r.mayPhanTichId)} · kênh ${r.soKenh}` },
            { key: 'mucDich', header: 'Mục đích', render: (r) => purposeText(r.mucDich) },
            {
              key: 'trangThai', header: 'Trạng thái',
              render: (r) => (
                <>
                  <StatusBadge tone={CAMERA_STATUS_TONE[r.trangThai] ?? 'nhap'}>{CAMERA_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>
                  <NeedsCheckBadge value={r.canKiemTra} />
                </>
              ),
            },
            { key: 'duAn', header: 'Dự án hiện tại', render: (r) => projectCode(r.duAnHienTaiId) },
            {
              key: 'hanhDong',
              header: '',
              render: (r) => (
                <>
                  <Button small variant="phu" onClick={() => setEditing(r)}>Sửa</Button>{' '}
                  <Button small variant="phu" onClick={() => setPeriodOf(r)}>Thời kỳ dự án</Button>
                  {r.canKiemTra && (
                    <>
                      {' '}
                      {/* CAM-3: sau khi lau, chỉnh lại camera. */}
                      <ActionButton small variant="chinh" confirm={`Xác nhận đã chỉnh lại camera ${r.ma}? Số đếm của camera này hết ghi chú cần kiểm tra.`} action={() => api.post(`/camera/camera/${r.id}/da-chinh`, {})} onDone={data.reload}>
                        Đã chỉnh
                      </ActionButton>
                    </>
                  )}
                </>
              ),
            },
          ];
          return (
            <>
              <DataTable caption="Camera" columns={columns} rows={cameras} rowKey={(r) => r.id} empty={{ title: 'Chưa có camera nào.' }} />
              {editing && <CameraDialog camera={editing === 'moi' ? null : editing} analyzers={analyzers} onClose={() => setEditing(null)} onDone={data.reload} />}
              {periodOf && <PeriodDialog camera={periodOf} projects={projects} onClose={() => setPeriodOf(null)} onDone={data.reload} />}
            </>
          );
        }}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Vùng

interface ZoneDraft {
  id: string | null;
  ten: string;
  loai: ZoneKind;
  diem: Point[];
  chieuVao: 'TRAI' | 'PHAI' | '';
  loaiXe: string[];
  loaiMay: string;
  khungGio: string;
}
const emptyDraft = (): ZoneDraft => ({ id: null, ten: '', loai: 'VUNG_CAM', diem: [], chieuVao: '', loaiXe: ['XE_TAI_BEN', 'XE_BON_BE_TONG'], loaiMay: '', khungGio: '' });

function ZoneShape({ zone, className }: { zone: { loai: ZoneKind; diem: Point[]; chieuVao?: 'TRAI' | 'PHAI' | '' }; className?: string }) {
  if (zone.loai === 'VACH_CONG') {
    const [a, b] = zone.diem;
    if (!a) return null;
    if (!b) return <circle cx={a.x * 1000} cy={a.y * 1000} r={8} className={className} />;
    const arrow = zone.chieuVao ? gateArrow(a, b, zone.chieuVao) : null;
    return (
      <g className={className}>
        <line x1={a.x * 1000} y1={a.y * 1000} x2={b.x * 1000} y2={b.y * 1000} />
        {arrow && <line x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2} markerEnd="url(#camz-mui-ten)" className="camz-mui-ten" />}
      </g>
    );
  }
  if (zone.diem.length < 3) return <polyline points={svgPoints(zone.diem)} className={className} />;
  return <polygon points={svgPoints(zone.diem)} className={className} />;
}

function ZoneEditor({ camera, onSaved }: { camera: AdminCamera; onSaved: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const zones = useLoad(() => api.get<ZoneView[]>(`/camera/camera/${camera.id}/vung${showAll ? '?tatCa=1' : ''}`), [camera.id, showAll]);
  const [draft, setDraft] = useState<ZoneDraft>(emptyDraft);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const set = (patch: Partial<ZoneDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const windows = parseWindows(draft.khungGio);
  const errors = [...zoneErrors(draft.loai, draft.ten, draft.diem, draft.chieuVao), ...(windows.error ? [windows.error] : [])];
  const click = (e: MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const p = normalizePoint(e.clientX, e.clientY, rect);
    if (p) set({ diem: addPoint(draft.diem, p, draft.loai) });
  };
  const payload = () => ({
    ten: draft.ten.trim(),
    loai: draft.loai,
    hinhHoc: { diem: draft.diem, ...(draft.loai === 'VACH_CONG' && draft.chieuVao ? { chieuVao: draft.chieuVao } : {}) },
    ...(draft.loai === 'VACH_CONG' ? { loaiXe: draft.loaiXe } : {}),
    ...(draft.loai === 'VUNG_MAY' && draft.loaiMay.trim() ? { loaiMay: draft.loaiMay.trim() } : {}),
    ...(windows.value.length ? { khungGio: windows.value } : {}),
  });
  const edit = (z: ZoneView) =>
    setDraft({ id: z.id, ten: z.ten, loai: z.loai, diem: z.hinhHoc.diem, chieuVao: z.hinhHoc.chieuVao ?? '', loaiXe: z.loaiXe.length ? z.loaiXe : ['XE_TAI_BEN', 'XE_BON_BE_TONG'], loaiMay: z.loaiMay ?? '', khungGio: z.khungGio.join(', ') });
  const current = zones.data?.filter((z) => z.trangThai === 'HIEN_HANH' && z.id !== draft.id) ?? [];
  const columns: Column<ZoneView>[] = [
    { key: 'ten', header: 'Tên vùng', wide: true, render: (z) => z.ten },
    { key: 'loai', header: 'Loại', render: (z) => ZONE_KIND_LABELS[z.loai] ?? z.loai },
    { key: 'phienBan', header: 'Phiên bản', render: (z) => z.phienBan },
    { key: 'trangThai', header: 'Trạng thái', render: (z) => ZONE_STATUS_LABELS[z.trangThai] ?? z.trangThai },
    { key: 'chiTiet', header: 'Chi tiết', render: (z) => [z.loaiXe.length ? `Đếm: ${z.loaiXe.map((v) => VEHICLE_LABELS[v] ?? v).join(', ')}` : '', z.khungGio.length ? `Giờ: ${z.khungGio.join(', ')}` : '', z.loaiMay ? `Máy: ${z.loaiMay}` : ''].filter(Boolean).join(' · ') || '—' },
    {
      key: 'hanhDong',
      header: '',
      render: (z) =>
        z.trangThai === 'HIEN_HANH' ? (
          <>
            <Button small variant="phu" onClick={() => edit(z)}>Sửa (tạo phiên bản mới)</Button>{' '}
            <ActionButton small variant="chu" confirm={`Ngừng vùng "${z.ten}"?`} action={() => api.post(`/camera/vung/${z.id}/ngung`)} onDone={zones.reload}>Ngừng</ActionButton>
          </>
        ) : null,
    },
  ];
  return (
    <>
      <div className="camz-khung">
        {camera.anhMauId ? <AuthImage attachmentId={camera.anhMauId} alt={`Ảnh mẫu của camera ${camera.ma}`} className="camz-anh" /> : <div className="camz-anh camz-trong">Chưa có ảnh mẫu — vẫn vẽ được trên khung trống.</div>}
        <svg ref={svgRef} className="camz-lop" viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="Khung vẽ vùng: bấm để thêm điểm" onClick={click}>
          <defs>
            <marker id="camz-mui-ten" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
          </defs>
          {current.map((z) => <ZoneShape key={z.id} zone={{ loai: z.loai, diem: z.hinhHoc.diem, chieuVao: z.hinhHoc.chieuVao }} className={`camz-vung ${ZONE_KIND_CLASS[z.loai]}`} />)}
          <ZoneShape zone={draft} className={`camz-dang-ve ${ZONE_KIND_CLASS[draft.loai]}`} />
          {draft.diem.map((p, i) => <circle key={i} cx={p.x * 1000} cy={p.y * 1000} r={7} className="camz-diem" />)}
        </svg>
      </div>
      <FormActions>
        <ActionButton variant="phu" action={() => api.post(`/camera/camera/${camera.id}/anh-mau-moi-nhat`)} onDone={onSaved}>Lấy ảnh tiến độ gần nhất làm ảnh mẫu</ActionButton>
      </FormActions>
      <FormSection title={draft.id ? 'Sửa vùng (lưu thành phiên bản mới)' : 'Vẽ vùng mới'}>
        <TextInput label="Tên vùng" value={draft.ten} maxLength={200} onChange={(e) => set({ ten: e.target.value })} />
        <SelectInput label="Loại vùng" value={draft.loai} onChange={(e) => set({ loai: e.target.value as ZoneKind, diem: [] })}>
          {ZONE_KINDS.map((k) => <option key={k} value={k}>{ZONE_KIND_LABELS[k]}</option>)}
        </SelectInput>
        {draft.loai === 'VACH_CONG' && (
          <>
            <SelectInput label="Phía vào (nhìn từ điểm 1 sang điểm 2)" value={draft.chieuVao} onChange={(e) => set({ chieuVao: e.target.value as ZoneDraft['chieuVao'] })}>
              <option value="">— Chọn —</option>
              <option value="TRAI">Bên trái</option>
              <option value="PHAI">Bên phải</option>
            </SelectInput>
            <fieldset className="ui-nhom-o">
              <legend>Loại xe được đếm</legend>
              {VEHICLE_TYPES.map((v) => (
                <CheckInput key={v} checked={draft.loaiXe.includes(v)} onChange={(e) => set({ loaiXe: e.target.checked ? [...draft.loaiXe, v] : draft.loaiXe.filter((x) => x !== v) })}>{VEHICLE_LABELS[v]}</CheckInput>
              ))}
            </fieldset>
          </>
        )}
        {draft.loai === 'VUNG_MAY' && <TextInput label="Loại máy đứng ở vùng này" value={draft.loaiMay} maxLength={100} onChange={(e) => set({ loaiMay: e.target.value })} />}
        <TextInput label="Khung giờ áp dụng" value={draft.khungGio} onChange={(e) => set({ khungGio: e.target.value })} hint="Ví dụ 06:00-18:00; để trống = cả ngày." />
      </FormSection>
      <p className="ui-chu-phu" role="status">
        {draft.loai === 'VACH_CONG' ? 'Bấm 2 điểm để vẽ vạch cổng; mũi tên chỉ phía vào.' : 'Bấm lần lượt các đỉnh của vùng (ít nhất 3 điểm).'} Đã có {draft.diem.length} điểm.
      </p>
      {errors.length > 0 && draft.diem.length > 0 && <Notice tone="cho" passive>{errors.join(' ')}</Notice>}
      <FormActions>
        {errors.length ? (
          <Button disabled>Lưu vùng</Button>
        ) : (
          <ActionButton
            action={() => (draft.id ? api.put(`/camera/vung/${draft.id}`, payload()) : api.post(`/camera/camera/${camera.id}/vung`, payload()))}
            onDone={() => { setDraft(emptyDraft()); zones.reload(); }}
          >
            Lưu vùng
          </ActionButton>
        )}
        <Button variant="phu" disabled={!draft.diem.length} onClick={() => set({ diem: draft.diem.slice(0, -1) })}>Bỏ điểm cuối</Button>
        <Button variant="phu" onClick={() => setDraft(emptyDraft())}>Vẽ lại từ đầu</Button>
      </FormActions>
      <CheckInput checked={showAll} onChange={(e) => setShowAll(e.target.checked)}>Xem cả phiên bản cũ và vùng đã ngừng</CheckInput>
      <Status state={zones}>{(rows) => <DataTable caption={`Vùng của camera ${camera.ma}`} columns={columns} rows={rows} rowKey={(z) => z.id} empty={{ title: 'Camera chưa có vùng nào.' }} />}</Status>
    </>
  );
}

function CameraPicker({ cameras, value, onChange }: { cameras: AdminCamera[]; value: string; onChange: (id: string) => void }) {
  return (
    <SelectInput label="Camera" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Chọn camera —</option>
      {cameras.map((c) => <option key={c.id} value={c.id}>{c.ma} — {c.ten}</option>)}
    </SelectInput>
  );
}

function ZonesSection() {
  const cameras = useLoad(() => api.get<AdminCamera[]>('/camera/camera'), []);
  const [id, setId] = useState('');
  return (
    <Card title="Vùng trên ảnh mẫu">
      <Status state={cameras}>
        {(rows) => {
          const camera = rows.find((c) => c.id === id) ?? null;
          return (
            <>
              <CameraPicker cameras={rows} value={id} onChange={setId} />
              {camera ? <ZoneEditor key={camera.id} camera={camera} onSaved={cameras.reload} /> : <p className="ui-chu-phu">Chọn một camera để xem và vẽ vùng.</p>}
            </>
          );
        }}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Lịch chụp

function ScheduleForm({ cameraId }: { cameraId: string }) {
  const schedule = useLoad(() => api.get<ScheduleView>(`/camera/camera/${cameraId}/lich-chup`), [cameraId]);
  return <Status state={schedule}>{(s) => <ScheduleEditor key={JSON.stringify(s)} initial={s} onSaved={schedule.reload} />}</Status>;
}

function ScheduleEditor({ initial, onSaved }: { initial: ScheduleView; onSaved: () => void }) {
  const [times, setTimes] = useState(initial.gio.join(', '));
  const [days, setDays] = useState<number[]>(initial.thu);
  const [diary, setDiary] = useState(initial.goiYNhatKy);
  const parsed = parseClockList(times);
  return (
    <>
      {initial.macDinh && <p className="ui-chu-phu">Camera đang dùng lịch mặc định.</p>}
      <TextInput label="Giờ chụp" value={times} onChange={(e) => setTimes(e.target.value)} hint="Cách nhau bằng dấu phẩy, ví dụ 07:00, 11:00, 16:00 (giờ Việt Nam)." error={parsed.error} />
      <fieldset className="ui-nhom-o">
        <legend>Ngày áp dụng (không chọn = mọi ngày)</legend>
        {WEEKDAY_LABELS.map(([n, label]) => (
          <CheckInput key={n} checked={days.includes(n)} onChange={(e) => setDays(e.target.checked ? [...days, n].sort() : days.filter((x) => x !== n))}>{label}</CheckInput>
        ))}
      </fieldset>
      <CheckInput checked={diary} onChange={(e) => setDiary(e.target.checked)}>Gợi ý ảnh theo lịch vào nhật ký thi công (không tự gắn)</CheckInput>
      <FormActions>
        {parsed.error ? <Button disabled>Lưu lịch chụp</Button> : <ActionButton action={() => api.put(`/camera/camera/${initial.cameraId}/lich-chup`, { gio: parsed.value, thu: days, goiYNhatKy: diary })} onDone={onSaved}>Lưu lịch chụp</ActionButton>}
      </FormActions>
    </>
  );
}

function SchedulesSection() {
  const cameras = useLoad(() => api.get<AdminCamera[]>('/camera/camera'), []);
  const [id, setId] = useState('');
  return (
    <Card title="Lịch chụp ảnh tiến độ">
      <Status state={cameras}>
        {(rows) => (
          <>
            <CameraPicker cameras={rows} value={id} onChange={setId} />
            {id ? <ScheduleForm key={id} cameraId={id} /> : <p className="ui-chu-phu">Chọn một camera để sửa lịch chụp.</p>}
          </>
        )}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Ngưỡng và thời hạn lưu

type CameraConfig = Record<string, unknown> & {
  loaiXeDuaVaoDoiChieu: string[];
  lyDoGiaiThichDoiChieu: string[];
  khungGioDemNguoi: string[];
  guiNgayNguoiNgoaiGio: boolean;
  khoiLua?: { bat: boolean; mucThongBaoNgay: string };
};

function ThresholdsSection() {
  const config = useLoad(() => api.get<CameraConfig & { macDinh: CameraConfig }>('/camera/cau-hinh'), []);
  return (
    <Card title="Ngưỡng và thời hạn lưu">
      <Status state={config}>
        {(c) => {
          const { macDinh, ...rest } = c;
          return <ThresholdForm key={JSON.stringify(rest)} initial={rest as CameraConfig} defaults={macDinh} onSaved={config.reload} />;
        }}
      </Status>
    </Card>
  );
}

function ThresholdForm({ initial, defaults, onSaved }: { initial: CameraConfig; defaults: CameraConfig; onSaved: () => void }) {
  const textsOf = (c: CameraConfig) => Object.fromEntries(THRESHOLD_FIELDS.map((f) => [f.path, fieldText(f.kind, getPath(c, f.path))]));
  const [texts, setTexts] = useState<Record<string, string>>(() => textsOf(initial));
  const [vehicles, setVehicles] = useState<string[]>(initial.loaiXeDuaVaoDoiChieu);
  const [counts, setCounts] = useState(initial.khungGioDemNguoi.join(', '));
  const [reasons, setReasons] = useState(initial.lyDoGiaiThichDoiChieu.join('\n'));
  const [notify, setNotify] = useState(initial.guiNgayNguoiNgoaiGio);
  const [fireEnabled, setFireEnabled] = useState(Boolean(initial.khoiLua?.bat));
  const [fireMinSeverity, setFireMinSeverity] = useState(initial.khoiLua?.mucThongBaoNgay ?? 'TRUNG_BINH');
  const [saved, setSaved] = useState(false);
  const { value, errors } = useMemo(() => {
    const errs: string[] = [];
    let next: CameraConfig = initial;
    for (const f of THRESHOLD_FIELDS) {
      const r = parseField(f.kind, texts[f.path] ?? '', f.label);
      if (r.error) errs.push(r.error);
      else next = setPath(next, f.path, r.value);
    }
    const clocks = parseClockList(counts);
    if (clocks.error) errs.push(`Khung giờ đếm người: ${clocks.error}`);
    const reasonList = [...new Set(reasons.split('\n').map((s) => s.trim()).filter(Boolean))];
    if (!reasonList.length) errs.push('Cần ít nhất một lý do giải thích đối chiếu.');
    if (!vehicles.length) errs.push('Chọn ít nhất một loại xe đưa vào đối chiếu.');
    next = {
      ...next,
      khungGioDemNguoi: clocks.value,
      lyDoGiaiThichDoiChieu: reasonList,
      loaiXeDuaVaoDoiChieu: vehicles,
      guiNgayNguoiNgoaiGio: notify,
      khoiLua: { bat: fireEnabled, mucThongBaoNgay: fireMinSeverity },
    };
    return { value: next, errors: errs };
  }, [initial, texts, counts, reasons, vehicles, notify, fireEnabled, fireMinSeverity]);
  const groups = [...new Set(THRESHOLD_FIELDS.map((f) => f.nhom))];
  const reset = () => {
    setTexts(textsOf(defaults));
    setVehicles(defaults.loaiXeDuaVaoDoiChieu);
    setCounts(defaults.khungGioDemNguoi.join(', '));
    setReasons(defaults.lyDoGiaiThichDoiChieu.join('\n'));
    setNotify(defaults.guiNgayNguoiNgoaiGio);
    setFireEnabled(Boolean(defaults.khoiLua?.bat));
    setFireMinSeverity(defaults.khoiLua?.mucThongBaoNgay ?? 'TRUNG_BINH');
    setSaved(false);
  };
  return (
    <>
      {groups.map((g) => (
        <FormSection key={g} title={g}>
          {THRESHOLD_FIELDS.filter((f) => f.nhom === g).map((f) => (
            <TextInput key={f.path} label={f.label} value={texts[f.path] ?? ''} inputMode={f.kind === 'gio' ? undefined : 'decimal'} onChange={(e) => { setSaved(false); setTexts((t) => ({ ...t, [f.path]: e.target.value })); }} />
          ))}
        </FormSection>
      ))}
      <FormSection title="Đếm người và đối chiếu">
        <TextInput label="Khung giờ đếm người" value={counts} onChange={(e) => { setSaved(false); setCounts(e.target.value); }} hint="Mỗi khung lấy số lớn nhất quanh mốc giờ." />
        <TextArea label="Lý do giải thích đối chiếu (mỗi dòng một lý do)" rows={5} value={reasons} onChange={(e) => { setSaved(false); setReasons(e.target.value); }} />
        <fieldset className="ui-nhom-o">
          <legend>Loại xe đưa vào đối chiếu xe – kho</legend>
          {VEHICLE_TYPES.map((v) => (
            <CheckInput key={v} checked={vehicles.includes(v)} onChange={(e) => { setSaved(false); setVehicles(e.target.checked ? [...vehicles, v] : vehicles.filter((x) => x !== v)); }}>{VEHICLE_LABELS[v]}</CheckInput>
          ))}
        </fieldset>
        <CheckInput checked={notify} onChange={(e) => { setSaved(false); setNotify(e.target.checked); }}>Thông báo ngay khi có người ngoài giờ (tới chỉ huy trưởng và người phụ trách an toàn)</CheckInput>
      </FormSection>
      <FormSection title="Cảnh báo khói, lửa">
        <Notice tone="cho" passive>{FIRE_DISCLAIMER}</Notice>
        <CheckInput checked={fireEnabled} onChange={(e) => { setSaved(false); setFireEnabled(e.target.checked); }}>Bật cảnh báo khói, lửa (mặc định tắt)</CheckInput>
        <SelectInput label="Mức thấp nhất gửi thông báo ngay (khói, lửa)" value={fireMinSeverity} onChange={(e) => { setSaved(false); setFireMinSeverity(e.target.value); }}>
          {Object.entries(FIRE_SEVERITY_LABELS).map(([code, label]) => (
            <option key={code} value={code}>{label}</option>
          ))}
        </SelectInput>
      </FormSection>
      {errors.length > 0 && <Notice tone="loi" title="Chưa lưu được">{errors.slice(0, 5).join(' ')}</Notice>}
      <FormActions>
        {errors.length ? <Button disabled>Lưu ngưỡng</Button> : <ActionButton action={() => api.put('/camera/cau-hinh', value)} onDone={() => { setSaved(true); onSaved(); }}>Lưu ngưỡng</ActionButton>}
        <Button variant="phu" onClick={reset}>Đặt lại mặc định</Button>
        {saved && <span role="status">Đã lưu ngưỡng.</span>}
      </FormActions>
    </>
  );
}

// ---------------------------------------------------------------- Pháp lý dự án

function LegalCard({ row, onSaved }: { row: ProjectLegal; onSaved: () => void }) {
  const [dpia, setDpia] = useState(row.ngayDanhGiaTacDong ?? '');
  const [notice, setNotice] = useState(row.ngayThongBao ?? '');
  const [rule, setRule] = useState(row.quyChe ?? '');
  const [sign, setSign] = useState(row.daCoBienBao);
  const [note, setNote] = useState(row.ghiChu ?? '');
  return (
    <Card title={`${row.duAn.ma} — ${row.duAn.ten}`}>
      <p className="ui-chu-phu">{row.soCameraDangDung} camera đang dùng.</p>
      {row.canhBao.length > 0 ? (
        <Notice tone="cho" title="Còn thiếu hồ sơ (chỉ cảnh báo, không chặn bật camera)">
          <ul className="ui-ds-gon">{row.canhBao.map((w, i) => <li key={i}>{w.ma}: {w.noiDung}</li>)}</ul>
        </Notice>
      ) : (
        <StatusBadge tone="dat">Đã đủ hồ sơ</StatusBadge>
      )}
      <FormSection title="PL-44 — Đánh giá tác động xử lý dữ liệu cá nhân">
        <DateInput label="Ngày lập hồ sơ đánh giá tác động" value={dpia} onChange={(e) => setDpia(e.target.value)} />
      </FormSection>
      <FormSection title="PL-70 — Giám sát bằng camera tại nơi làm việc">
        <DateInput label="Ngày thông báo cho người lao động" value={notice} onChange={(e) => setNotice(e.target.value)} />
        <TextInput label="Nội quy, quy chế về giám sát (số, tên)" value={rule} maxLength={300} onChange={(e) => setRule(e.target.value)} />
        <CheckInput checked={sign} onChange={(e) => setSign(e.target.checked)}>Đã đặt biển báo khu vực có camera</CheckInput>
      </FormSection>
      <TextArea label="Ghi chú" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      <FormActions>
        <ActionButton
          action={() => api.put(`/camera/phap-ly/${row.duAn.id}`, { ngayDanhGiaTacDong: dpia || null, ngayThongBao: notice || null, quyChe: rule.trim() || null, daCoBienBao: sign, ghiChu: note.trim() || null })}
          onDone={onSaved}
        >
          Lưu hồ sơ pháp lý
        </ActionButton>
      </FormActions>
      {row.hoSoId ? (
        <div className="ui-luoi-o">
          <Files title="Tệp hồ sơ đánh giá tác động" entityType="CameraLegalDpia" entityId={row.hoSoId} canAdd addLabel="Thêm tệp hồ sơ" onChange={onSaved} />
          <Files title="Tệp nội quy, quy chế giám sát" entityType="CameraLegalRegulation" entityId={row.hoSoId} canAdd addLabel="Thêm tệp quy chế" onChange={onSaved} />
        </div>
      ) : (
        <p className="ui-chu-phu">Lưu hồ sơ một lần rồi mới đính kèm được tệp.</p>
      )}
    </Card>
  );
}

function LegalSection() {
  const list = useLoad(() => api.get<ProjectLegal[]>('/camera/phap-ly'), []);
  return (
    <>
      <Notice tone="tin" passive>
        Hình ảnh người lao động trên camera là dữ liệu cá nhân (PL-17). Hồ sơ đánh giá tác động là việc của pháp chế 368; phần mềm chỉ có chỗ ghi ngày và gắn tệp. Căn cứ pháp lý chưa đối chiếu văn bản gốc.
      </Notice>
      <Status state={list}>
        {(rows) => (rows.length === 0 ? <p className="ui-chu-phu">Chưa có dự án nào gắn camera.</p> : <>{rows.map((r) => <LegalCard key={`${r.duAn.id}-${r.hoSoId ?? 'moi'}`} row={r} onSaved={list.reload} />)}</>)}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Độ chính xác

function AccuracySection() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const query = new URLSearchParams({ ...(from ? { tuNgay: from } : {}), ...(to ? { denNgay: to } : {}) }).toString();
  const report = useLoad(() => api.get<AccuracyReport>(`/camera/do-chinh-xac${query ? `?${query}` : ''}`), [query]);
  const columns: Column<AccuracyReport['dong'][number]>[] = [
    { key: 'camera', header: 'Camera', render: (r) => (r.cameraMa ? `${r.cameraMa} — ${r.cameraTen ?? ''}` : r.cameraId.slice(0, 8)) },
    { key: 'loai', header: 'Loại cảnh báo', render: (r) => SAFETY_KIND_LABELS[r.loai] ?? r.loai },
    { key: 'moHinh', header: 'Mô hình', render: (r) => r.moHinh },
    { key: 'soCanhBao', header: 'Số cảnh báo', render: (r) => r.soCanhBao },
    { key: 'soLanPhatHien', header: 'Số lần phát hiện', render: (r) => r.soLanPhatHien },
    { key: 'doTinCay', header: 'Độ tin cậy trung bình', render: (r) => formatRateBp(r.doTinCayTrungBinhBp) },
    { key: 'soBaoSai', header: 'Số báo sai', numeric: true, render: (r) => (r.soBaoSai === null ? '—' : r.soBaoSai) },
    { key: 'baoSai', header: 'Tỷ lệ báo sai', render: (r) => (r.tyLeBaoSaiBp === null ? 'Chưa có' : formatRateBp(r.tyLeBaoSaiBp)) },
  ];
  return (
    <Card title="Độ chính xác cảnh báo an toàn">
      <div className="ui-luoi-o">
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Status state={report}>
        {(r) => (
          <>
            {r.ghiChu.map((g, i) => <p key={i} className="ui-chu-phu">{g}</p>)}
            <DataTable caption="Độ chính xác theo camera, loại và mô hình" columns={columns} rows={r.dong} rowKey={(x) => `${x.cameraId}|${x.loai}|${x.moHinh}`} empty={{ title: 'Chưa có cảnh báo an toàn nào trong khoảng này.' }} />
          </>
        )}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Thẻ

export function CameraAdminTab({ initialSection = 'may-phan-tich' }: { initialSection?: CameraAdminSection }) {
  const [section, setSection] = useState<CameraAdminSection>(initialSection);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  return (
    <>
      <nav className="ui-thanh cam-qt-muc" aria-label="Các phần của Quản trị camera">
        {CAMERA_ADMIN_SECTIONS.map(([code, label]) => (
          <Button key={code} small variant={code === section ? 'chinh' : 'phu'} aria-pressed={code === section} onClick={() => setSection(code)}>{label}</Button>
        ))}
      </nav>
      {section === 'may-phan-tich' && <AnalyzersSection />}
      {section === 'camera' && <CamerasSection projects={projects.data ?? []} />}
      {section === 'vung' && <ZonesSection />}
      {section === 'lich-chup' && <SchedulesSection />}
      {section === 'nguong' && <ThresholdsSection />}
      {section === 'phap-ly' && <LegalSection />}
      {section === 'do-chinh-xac' && <AccuracySection />}
    </>
  );
}

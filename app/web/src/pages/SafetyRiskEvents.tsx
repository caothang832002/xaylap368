// M23-10 (docs/56 mục 6.1, 4.2–4.5, 4.8; kiểm thử M23 số 10 phần giao diện): thẻ Rủi ro – Giấy phép và Sự cố của trang An toàn.
// - Rủi ro – Giấy phép: bảng phân tích rủi ro (mức còn lại bằng nhãn màu), lập phân tích có lưới bước và ô ma trận màu; bảng giấy phép
//   (đang hiệu lực trên cùng, giờ còn lại); chi tiết giấy phép có khối "Cảnh báo khi cấp" và nút theo trạng thái. Mọi cảnh báo khi cấp
//   (PL-67, PL-54, PL-11, PL-08, PL-68) CHỈ cảnh báo: người cấp bấm "Đã xem cảnh báo, vẫn cấp" kèm lý do; máy chủ ghi LegalCheckResult.
// - Sự cố: danh sách theo trạng thái; chi tiết có dòng thời gian, người liên quan, khối "thông tin hạn chế" theo quyền (PL-17 — chi tiết
//   thương tích chỉ đọc qua /nhay-cam khi bấm, mỗi lần đọc máy chủ ghi nhật ký truy cập), điều tra, hành động khắc phục, nghĩa vụ báo cáo
//   (theo tham số PL-69; trống thì ghi "chưa có quy định được nhập"), nút lập lệnh dừng thi công.
// - Giao diện không tự quyết quyền: nút dựa trên cờ máy chủ trả (suaDuoc, capDuoc, dongDuoc, xuLyDuoc) và quyền của người dùng; máy chủ kiểm lại.
import { useState } from 'react';
import { api, ApiError } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormActions, Notice, PagedDataTable, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { remainingText, vnToday } from '../safety/model';
import {
  cellOf, emptyJhaStep, EVENT_PERSON_ROLE_LABELS, EVENT_STATUS_LABELS, FACTOR_LABELS, JHA_STATUS_LABELS, jhaStepsBody, localToIso, PERMIT_STATUS_TEXT, RISK_LEVEL_LABELS, RISK_TONE,
  sortPermits, type JhaStepDraft,
} from '../safety/desk-model';

interface WorkType { id: string; ma: string; ten: string; canPhanTichRuiRo: boolean; canGiayPhep: boolean; dangDung: boolean }
interface Hazard { id: string; ma: string; ten: string; dangDung: boolean }
interface Matrix { maTranRuiRo: { nhanKhaNang: string[]; nhanHauQua: string[]; nguong: { THAP: number; TRUNG_BINH: number; CAO: number } } }
interface Crew { id: string; ma: string; ten: string }
type Level = { diem: number; muc: string; nhan: string } | null;

const when = (v: string | null | undefined) => (v ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—');
const optional = <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

function RiskBadge({ level }: { level: Level | string | null }) {
  if (!level) return <span className="ui-chu-phu">—</span>;
  const muc = typeof level === 'string' ? level : level.muc;
  return <StatusBadge tone={RISK_TONE[muc] ?? 'nhap'}>{typeof level === 'string' ? RISK_LEVEL_LABELS[muc] ?? muc : `${level.diem} · ${level.nhan}`}</StatusBadge>;
}

/** Hỏi lý do rồi gọi máy chủ (trả lại, từ chối, tạm dừng, mở lại…). */
function ReasonDialog({ title, label = 'Lý do', onSubmit, onClose }: { title: string; label?: string; onSubmit: (lyDo: string) => Promise<unknown>; onClose: () => void }) {
  const [lyDo, setLyDo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setError(null);
    try {
      await onSubmit(lyDo.trim());
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title={title} onClose={onClose} footer={<FormActions><Button onClick={go} disabled={!lyDo.trim()}>Xác nhận</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <TextArea label={label} required value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
    </Dialog>
  );
}

// ------------------------------------------------------------ Rủi ro – Giấy phép

interface JhaStepOut { id: string; buoc: string; moiNguyKhac: string | null; bienPhap: string[]; nguoiChiuTrachNhiem: string | null; truoc: Level; sau: Level }
interface Jha {
  id: string; so: string; phienBan: number | { id: string }[]; loaiViecId: string; moTa: string; tuNgay: string; denNgay: string; trangThai: string; mucConLai: string | null;
  canDuyetCapCao: boolean; lyDoTraLai: string | null; suaDuoc: boolean; nguoiLapId: string; cacBuoc: JhaStepOut[];
}
interface Permit {
  id: string; so: string; loaiViecId: string; phanTichId: string | null; viTri: string; tuGio: string; denGio: string; hieuLucDen: string | null; trangThai: string; toDoiId: string | null;
  congNhanIds: string[]; canhBaoKhiCap: { luc: string; canhBao: { ma: string; noiDung: string; mau: string }[] } | null; lyDoVanCap: string | null; lyDoTuChoi: string | null;
  lyDoTamDung: string | null; giaHan: { id: string; denGio: string; lyDo: string }[]; suaDuoc: boolean; capDuoc: boolean; dongDuoc: boolean;
  kiemTraPhapLy?: { maQuyTac: string; phienBan: number | null; ketQua: string; noiDung: string }[];
}

export function RiskPermitTab({ projectId, can }: { projectId: string; can: (permission: string) => boolean }) {
  const base = `/du-an/${projectId}/an-toan`;
  const data = useLoad(async () => {
    const [jha, permits, types, config, crews] = await Promise.all([
      api.get<Jha[]>(`${base}/phan-tich-rui-ro`),
      api.get<Permit[]>(`${base}/giay-phep`),
      api.get<WorkType[]>('/an-toan/loai-viec-nguy-hiem?tatCa=1'),
      api.get<Matrix>('/an-toan/cau-hinh'),
      optional(api.get<Crew[]>('/to-doi?tatCa=1')),
    ]);
    return { jha, permits, types, config, crews: crews ?? [] };
  }, [projectId]);
  const [jhaId, setJhaId] = useState<string | null>(null);
  const [permitId, setPermitId] = useState<string | null>(null);
  const [newJha, setNewJha] = useState(false);
  const [newPermit, setNewPermit] = useState(false);
  return (
    <Status state={data}>
      {(d) => {
        const typeName = (id: string) => d.types.find((t) => t.id === id)?.ten ?? '—';
        const jhaColumns: Column<Jha>[] = [
          { key: 'so', header: 'Số', render: (j) => <Button variant="chu" small onClick={() => setJhaId(j.id)}>{j.so}</Button> },
          { key: 'loai', header: 'Loại việc', render: (j) => typeName(j.loaiViecId) },
          { key: 'mota', header: 'Công việc', wide: true, render: (j) => j.moTa },
          { key: 'ngay', header: 'Áp dụng', render: (j) => `${formatDate(j.tuNgay)} – ${formatDate(j.denNgay)}` },
          { key: 'muc', header: 'Rủi ro còn lại', render: (j) => <RiskBadge level={j.mucConLai} /> },
          { key: 'tt', header: 'Trạng thái', render: (j) => <StatusBadge status={j.trangThai}>{JHA_STATUS_LABELS[j.trangThai] ?? j.trangThai}</StatusBadge> },
        ];
        const permitColumns: Column<Permit>[] = [
          { key: 'so', header: 'Số', render: (p) => <Button variant="chu" small onClick={() => setPermitId(p.id)}>{p.so}</Button> },
          { key: 'loai', header: 'Loại việc', render: (p) => typeName(p.loaiViecId) },
          { key: 'vt', header: 'Vị trí', wide: true, render: (p) => p.viTri },
          { key: 'den', header: 'Hiệu lực đến', render: (p) => when(p.hieuLucDen) },
          { key: 'con', header: 'Giờ còn lại', render: (p) => (['DA_CAP', 'TAM_DUNG', 'HET_HAN'].includes(p.trangThai) ? remainingText(p.hieuLucDen) : '') },
          { key: 'tt', header: 'Trạng thái', render: (p) => <StatusBadge status={p.trangThai}>{PERMIT_STATUS_TEXT[p.trangThai] ?? p.trangThai}</StatusBadge> },
        ];
        return (
          <>
            <Card title="Giấy phép làm việc" actions={can('PHAN_TICH_RUI_RO_LAP') ? <Button small onClick={() => setNewPermit(true)}>Đề nghị giấy phép</Button> : undefined}>
              <PagedDataTable
                caption="Giấy phép làm việc"
                rowKey={(p) => p.id}
                rows={sortPermits(d.permits)}
                empty={{ title: 'Chưa có giấy phép làm việc.' }}
                rowTone={(p) => (p.trangThai === 'HET_HAN' ? 'loi' : p.trangThai === 'TAM_DUNG' ? 'cho' : undefined)}
                columns={permitColumns}
              />
            </Card>
            <Card title="Phân tích rủi ro công việc" actions={can('PHAN_TICH_RUI_RO_LAP') ? <Button small onClick={() => setNewJha(true)}>Lập phân tích</Button> : undefined}>
              <p className="ui-chu-phu">Ma trận rủi ro là công cụ nội bộ, không phải quy định.</p>
              <PagedDataTable caption="Phân tích rủi ro" rowKey={(j) => j.id} rows={d.jha} empty={{ title: 'Chưa có phân tích rủi ro.' }} columns={jhaColumns} />
            </Card>
            {jhaId && <JhaDetail id={jhaId} config={d.config} can={can} typeName={typeName} onClose={() => setJhaId(null)} onChanged={data.reload} />}
            {permitId && <PermitDetail id={permitId} typeName={typeName} crews={d.crews} onClose={() => setPermitId(null)} onChanged={data.reload} canIssue={can('GIAY_PHEP_CAP')} />}
            {newJha && <JhaEditor projectId={projectId} types={d.types} config={d.config} crews={d.crews} onClose={() => setNewJha(false)} onDone={() => { setNewJha(false); data.reload(); }} />}
            {newPermit && <PermitEditor projectId={projectId} types={d.types} jha={d.jha} crews={d.crews} onClose={() => setNewPermit(false)} onDone={() => { setNewPermit(false); data.reload(); }} />}
          </>
        );
      }}
    </Status>
  );
}

function JhaDetail({ id, config, can, typeName, onClose, onChanged }: { id: string; config: Matrix; can: (p: string) => boolean; typeName: (id: string) => string; onClose: () => void; onChanged: () => void }) {
  const detail = useLoad(() => api.get<Jha>(`/an-toan/phan-tich-rui-ro/${id}`), [id]);
  const [returning, setReturning] = useState(false);
  const refresh = () => { detail.reload(); onChanged(); };
  return (
    <Dialog open title={detail.data ? `Phân tích rủi ro ${detail.data.so}` : 'Phân tích rủi ro'} onClose={onClose}>
      <Status state={detail}>
        {(j) => (
          <>
            <p>{typeName(j.loaiViecId)} · {formatDate(j.tuNgay)} – {formatDate(j.denNgay)} · <StatusBadge status={j.trangThai}>{JHA_STATUS_LABELS[j.trangThai] ?? j.trangThai}</StatusBadge></p>
            <p>{j.moTa}</p>
            {j.lyDoTraLai && <Notice tone="cho" passive>Lý do trả lại: {j.lyDoTraLai}</Notice>}
            {j.canDuyetCapCao && <Notice tone="tin" passive>Rủi ro còn lại từ mức cần duyệt cấp cao — người duyệt phải có vai trò cấp cao hơn (luồng duyệt nội bộ).</Notice>}
            <DataTable
              caption="Các bước công việc"
              rowKey={(s) => s.id}
              rows={j.cacBuoc}
              columns={[
                { key: 'buoc', header: 'Bước', wide: true, render: (s) => s.buoc },
                { key: 'mn', header: 'Mối nguy', render: (s) => s.moiNguyKhac ?? '' },
                { key: 'truoc', header: 'Trước biện pháp', render: (s) => <RiskBadge level={s.truoc} /> },
                { key: 'bp', header: 'Biện pháp', wide: true, render: (s) => s.bienPhap.join('; ') },
                { key: 'sau', header: 'Sau biện pháp', render: (s) => <RiskBadge level={s.sau} /> },
              ]}
            />
            <p className="ui-chu-phu">Ma trận {config.maTranRuiRo.nhanKhaNang.length} × {config.maTranRuiRo.nhanHauQua.length}, ngưỡng theo cấu hình an toàn.</p>
            <FormActions>
              {j.suaDuoc && <ActionButton small action={() => api.post(`/an-toan/phan-tich-rui-ro/${j.id}/gui-duyet`)} onDone={refresh}>Gửi duyệt</ActionButton>}
              {j.trangThai === 'CHO_DUYET' && can('PHAN_TICH_RUI_RO_DUYET') && (
                <>
                  <ActionButton small action={() => api.post(`/an-toan/phan-tich-rui-ro/${j.id}/duyet`)} onDone={refresh}>Duyệt</ActionButton>
                  <Button small variant="phu" onClick={() => setReturning(true)}>Trả lại</Button>
                </>
              )}
              {j.trangThai === 'DA_DUYET' && can('PHAN_TICH_RUI_RO_LAP') && <ActionButton small variant="phu" action={() => api.post(`/an-toan/phan-tich-rui-ro/${j.id}/phien-ban-moi`)} onDone={refresh}>Sửa (phiên bản mới)</ActionButton>}
            </FormActions>
            {returning && <ReasonDialog title="Trả lại phân tích rủi ro" onSubmit={(lyDo) => api.post(`/an-toan/phan-tich-rui-ro/${j.id}/tra-lai`, { lyDo })} onClose={() => { setReturning(false); refresh(); }} />}
          </>
        )}
      </Status>
    </Dialog>
  );
}

/** Ô chọn bậc khả năng / hậu quả theo nhãn của ma trận cấu hình. */
function LevelSelect({ label, labels, value, onChange, allowEmpty }: { label: string; labels: string[]; value: number | null; onChange: (v: number | null) => void; allowEmpty?: boolean }) {
  return (
    <SelectInput label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number.parseInt(e.target.value, 10) : null)}>
      {allowEmpty && <option value="">—</option>}
      {labels.map((l, i) => <option key={i} value={i + 1}>{i + 1}. {l}</option>)}
    </SelectInput>
  );
}

export function JhaEditor({ projectId, types, config, crews, onClose, onDone }: { projectId: string; types: WorkType[]; config: Matrix; crews: Crew[]; onClose: () => void; onDone: () => void }) {
  const hazards = useLoad(() => optional(api.get<Hazard[]>('/an-toan/moi-nguy')), []);
  const today = vnToday();
  const [h, setH] = useState({ loaiViecId: '', moTa: '', tuNgay: today, denNgay: today, toDoiId: '' });
  const [steps, setSteps] = useState<JhaStepDraft[]>([emptyJhaStep()]);
  const [errors, setErrors] = useState<string[]>([]);
  const m = config.maTranRuiRo;
  const setStep = (i: number, patch: Partial<JhaStepDraft>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const save = async () => {
    setErrors([]);
    try {
      await api.post(`/du-an/${projectId}/an-toan/phan-tich-rui-ro`, { loaiViecId: h.loaiViecId, moTa: h.moTa, tuNgay: h.tuNgay, denNgay: h.denNgay, toDoiId: h.toDoiId || null, cacBuoc: jhaStepsBody(steps) });
      onDone();
    } catch (e) {
      // Máy chủ báo lỗi theo dòng (docs/56 mục 4.2) trong `loi`.
      const lines = e instanceof ApiError && e.body && typeof e.body === 'object' && Array.isArray((e.body as { loi?: unknown }).loi) ? ((e.body as { loi: string[] }).loi) : [errorText(e)];
      setErrors(lines);
    }
  };
  return (
    <Dialog open title="Lập phân tích rủi ro công việc" onClose={onClose} footer={<FormActions><Button onClick={save} disabled={!h.loaiViecId || !h.moTa.trim()}>Lưu nháp</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {errors.length > 0 && <Notice tone="loi"><ul className="ui-danh-sach-gon">{errors.map((x, i) => <li key={i}>{x}</li>)}</ul></Notice>}
      <div className="ui-luoi-o">
        <SelectInput label="Loại việc nguy hiểm" required value={h.loaiViecId} onChange={(e) => setH({ ...h, loaiViecId: e.target.value })}>
          <option value="">— Chọn —</option>
          {types.filter((t) => t.dangDung).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </SelectInput>
        <TextInput label="Từ ngày" type="date" value={h.tuNgay} onChange={(e) => setH({ ...h, tuNgay: e.target.value })} />
        <TextInput label="Đến ngày" type="date" value={h.denNgay} onChange={(e) => setH({ ...h, denNgay: e.target.value })} />
        <SelectInput label="Tổ đội thực hiện" value={h.toDoiId} onChange={(e) => setH({ ...h, toDoiId: e.target.value })}>
          <option value="">—</option>
          {crews.map((c) => <option key={c.id} value={c.id}>{c.ten}</option>)}
        </SelectInput>
        <TextArea label="Mô tả công việc" required value={h.moTa} onChange={(e) => setH({ ...h, moTa: e.target.value })} />
      </div>
      <h3>Lưới bước công việc</h3>
      {steps.map((s, i) => {
        const before = cellOf(s.khaNangTruoc, s.hauQuaTruoc, m.nguong);
        const after = cellOf(s.khaNangSau, s.hauQuaSau, m.nguong);
        return (
          <Card key={i} title={`Bước ${i + 1}`} actions={<Button small variant="chu" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Bỏ bước</Button>}>
            <div className="ui-luoi-o">
              <TextInput label="Bước công việc" value={s.buoc} onChange={(e) => setStep(i, { buoc: e.target.value })} />
              <SelectInput label="Mối nguy (thư viện)" value={s.moiNguyIds[0] ?? ''} onChange={(e) => setStep(i, { moiNguyIds: e.target.value ? [e.target.value] : [] })}>
                <option value="">—</option>
                {(hazards.data ?? []).filter((x) => x.dangDung).map((x) => <option key={x.id} value={x.id}>{x.ten}</option>)}
              </SelectInput>
              <TextInput label="Mối nguy khác" value={s.moiNguyKhac} onChange={(e) => setStep(i, { moiNguyKhac: e.target.value })} />
              <LevelSelect label="Khả năng (trước)" labels={m.nhanKhaNang} value={s.khaNangTruoc} onChange={(v) => setStep(i, { khaNangTruoc: v ?? 1 })} />
              <LevelSelect label="Hậu quả (trước)" labels={m.nhanHauQua} value={s.hauQuaTruoc} onChange={(v) => setStep(i, { hauQuaTruoc: v ?? 1 })} />
              <div aria-label={`Ô ma trận trước biện pháp bước ${i + 1}`}><RiskBadge level={before ? { ...before, nhan: RISK_LEVEL_LABELS[before.muc] } : null} /></div>
              <TextArea label="Biện pháp kiểm soát (mỗi dòng một biện pháp)" value={s.bienPhap} onChange={(e) => setStep(i, { bienPhap: e.target.value })} />
              <LevelSelect label="Khả năng (sau)" labels={m.nhanKhaNang} value={s.khaNangSau} allowEmpty onChange={(v) => setStep(i, { khaNangSau: v })} />
              <LevelSelect label="Hậu quả (sau)" labels={m.nhanHauQua} value={s.hauQuaSau} allowEmpty onChange={(v) => setStep(i, { hauQuaSau: v })} />
              <div aria-label={`Ô ma trận sau biện pháp bước ${i + 1}`}><RiskBadge level={after ? { ...after, nhan: RISK_LEVEL_LABELS[after.muc] } : null} /></div>
              <TextInput label="Người chịu trách nhiệm" value={s.nguoiChiuTrachNhiem} onChange={(e) => setStep(i, { nguoiChiuTrachNhiem: e.target.value })} />
            </div>
          </Card>
        );
      })}
      <Button small variant="phu" onClick={() => setSteps([...steps, emptyJhaStep()])}>Thêm bước</Button>
    </Dialog>
  );
}

function PermitEditor({ projectId, types, jha, crews, onClose, onDone }: { projectId: string; types: WorkType[]; jha: Jha[]; crews: Crew[]; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ loaiViecId: '', phanTichId: '', viTri: '', tuGio: '', denGio: '', toDoiId: '', ghiChu: '' });
  const [error, setError] = useState<string | null>(null);
  const save = async (submit: boolean) => {
    setError(null);
    try {
      const p = await api.post<{ id: string }>(`/du-an/${projectId}/an-toan/giay-phep`, {
        loaiViecId: v.loaiViecId, phanTichId: v.phanTichId || null, viTri: v.viTri, tuGio: localToIso(v.tuGio), denGio: localToIso(v.denGio), toDoiId: v.toDoiId || null, ghiChu: v.ghiChu.trim() || null,
      });
      if (submit) await api.post(`/an-toan/giay-phep/${p.id}/gui`);
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const approved = jha.filter((j) => j.trangThai === 'DA_DUYET' && (!v.loaiViecId || j.loaiViecId === v.loaiViecId));
  const ready = v.loaiViecId && v.viTri.trim() && v.tuGio && v.denGio;
  return (
    <Dialog open title="Đề nghị giấy phép làm việc" onClose={onClose} footer={<FormActions><Button onClick={() => save(true)} disabled={!ready}>Lưu và gửi cấp</Button><Button variant="phu" onClick={() => save(false)} disabled={!ready}>Lưu nháp</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <div className="ui-luoi-o">
        <SelectInput label="Loại việc nguy hiểm" required value={v.loaiViecId} onChange={(e) => setV({ ...v, loaiViecId: e.target.value, phanTichId: '' })}>
          <option value="">— Chọn —</option>
          {types.filter((t) => t.dangDung && t.canGiayPhep).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </SelectInput>
        <SelectInput label="Phân tích rủi ro đã duyệt" value={v.phanTichId} onChange={(e) => setV({ ...v, phanTichId: e.target.value })} hint="Loại việc cần phân tích thì phải chọn bản đã duyệt mới gửi cấp được (máy chủ kiểm).">
          <option value="">—</option>
          {approved.map((j) => <option key={j.id} value={j.id}>{j.so} — {j.moTa.slice(0, 60)}</option>)}
        </SelectInput>
        <TextInput label="Vị trí làm việc" required value={v.viTri} onChange={(e) => setV({ ...v, viTri: e.target.value })} />
        <TextInput label="Từ giờ" type="datetime-local" required value={v.tuGio} onChange={(e) => setV({ ...v, tuGio: e.target.value })} />
        <TextInput label="Đến giờ" type="datetime-local" required value={v.denGio} onChange={(e) => setV({ ...v, denGio: e.target.value })} hint="Không quá thời hạn tối đa của loại việc (máy chủ kiểm)." />
        <SelectInput label="Tổ đội" value={v.toDoiId} onChange={(e) => setV({ ...v, toDoiId: e.target.value })}>
          <option value="">—</option>
          {crews.map((c) => <option key={c.id} value={c.id}>{c.ten}</option>)}
        </SelectInput>
        <TextArea label="Ghi chú" value={v.ghiChu} onChange={(e) => setV({ ...v, ghiChu: e.target.value })} />
      </div>
    </Dialog>
  );
}

interface IssuePreview { canhBao: { ma: string; noiDung: string; mau: string }[]; coCanhBao: boolean }

export function PermitDetail({ id, typeName, crews, canIssue, onClose, onChanged }: { id: string; typeName: (id: string) => string; crews: Crew[]; canIssue: boolean; onClose: () => void; onChanged: () => void }) {
  const detail = useLoad(async () => {
    const p = await api.get<Permit>(`/an-toan/giay-phep/${id}`);
    // Khối "Cảnh báo khi cấp": giấy phép chờ cấp thì xem trước (chưa ghi gì); đã cấp thì đọc bản chụp lúc cấp.
    const preview = p.trangThai === 'CHO_CAP' ? await optional(api.get<IssuePreview>(`/an-toan/giay-phep/${id}/kiem-tra-cap`)) : null;
    return { p, preview };
  }, [id]);
  const [ack, setAck] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<'tu-choi' | 'tam-dung' | 'mo-lai' | null>(null);
  const [closing, setClosing] = useState(false);
  const refresh = () => { detail.reload(); onChanged(); };
  const issue = async (warnings: number) => {
    setError(null);
    try {
      await api.post(`/an-toan/giay-phep/${id}/cap`, warnings ? { daXemCanhBao: ack, lyDo: reason.trim() || null } : {});
      refresh();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title={detail.data ? `Giấy phép ${detail.data.p.so}` : 'Giấy phép làm việc'} onClose={onClose}>
      <Status state={detail}>
        {({ p, preview }) => {
          const warnings = p.trangThai === 'CHO_CAP' ? (preview?.canhBao ?? []) : (p.canhBaoKhiCap?.canhBao ?? []);
          return (
            <>
              <p>{typeName(p.loaiViecId)} · {p.viTri} · <StatusBadge status={p.trangThai}>{PERMIT_STATUS_TEXT[p.trangThai] ?? p.trangThai}</StatusBadge></p>
              <p>Hiệu lực {when(p.tuGio)} – {when(p.hieuLucDen)} {['DA_CAP', 'TAM_DUNG', 'HET_HAN'].includes(p.trangThai) ? `(${remainingText(p.hieuLucDen)})` : ''}{p.toDoiId ? ` · tổ ${crews.find((c) => c.id === p.toDoiId)?.ten ?? ''}` : ''}</p>
              {p.giaHan.map((g) => <p key={g.id} className="ui-chu-phu">Gia hạn đến {when(g.denGio)}: {g.lyDo} (giờ gốc giữ nguyên)</p>)}
              {p.lyDoTamDung && p.trangThai === 'TAM_DUNG' && <Notice tone="cho" passive>Tạm dừng: {p.lyDoTamDung}</Notice>}
              {p.lyDoTuChoi && <Notice tone="loi" passive>Từ chối: {p.lyDoTuChoi}</Notice>}
              <Card title="Cảnh báo khi cấp (chỉ cảnh báo, người cấp quyết)">
                {p.trangThai !== 'CHO_CAP' && !p.canhBaoKhiCap ? <p className="ui-chu-phu">Chưa cấp.</p>
                  : warnings.length === 0 ? <p className="ui-chu-phu">Không có cảnh báo.</p>
                    : (
                      <ul className="ui-danh-sach-gon">
                        {warnings.map((w, i) => <li key={i}><StatusBadge tone={w.mau === 'DO' ? 'loi' : 'cho'}>{w.ma}</StatusBadge> {w.noiDung}</li>)}
                      </ul>
                    )}
                {p.canhBaoKhiCap && <p className="ui-chu-phu">Bản chụp lúc cấp {when(p.canhBaoKhiCap.luc)}{p.lyDoVanCap ? ` — lý do vẫn cấp: ${p.lyDoVanCap}` : ''}.</p>}
                {(p.kiemTraPhapLy ?? []).length > 0 && (
                  <p className="ui-chu-phu">Đã ghi kết quả kiểm tra pháp lý: {(p.kiemTraPhapLy ?? []).map((k) => `${k.maQuyTac}${k.phienBan ? ` (phiên bản ${k.phienBan})` : ''}`).join(', ')}.</p>
                )}
              </Card>
              {error && <Notice tone="loi">{error}</Notice>}
              {p.capDuoc && canIssue && (
                <div className="ui-luoi-o">
                  {warnings.length > 0 && (
                    <>
                      <CheckInput checked={ack} onChange={(e) => setAck(e.target.checked)}>Đã xem cảnh báo, vẫn cấp</CheckInput>
                      <TextArea label="Lý do vẫn cấp" value={reason} onChange={(e) => setReason(e.target.value)} />
                    </>
                  )}
                </div>
              )}
              <FormActions>
                {p.capDuoc && canIssue && <Button onClick={() => issue(warnings.length)} disabled={warnings.length > 0 && (!ack || !reason.trim())}>Cấp giấy phép</Button>}
                {p.capDuoc && canIssue && <Button variant="phu" onClick={() => setAsk('tu-choi')}>Từ chối</Button>}
                {p.trangThai === 'DA_CAP' && canIssue && <Button variant="phu" onClick={() => setAsk('tam-dung')}>Tạm dừng</Button>}
                {p.trangThai === 'TAM_DUNG' && canIssue && <Button variant="phu" onClick={() => setAsk('mo-lai')}>Mở lại</Button>}
                {p.dongDuoc && <Button variant="phu" onClick={() => setClosing(true)}>Đóng giấy phép</Button>}
                {p.suaDuoc && <ActionButton small action={() => api.post(`/an-toan/giay-phep/${p.id}/gui`)} onDone={refresh}>Gửi cấp</ActionButton>}
              </FormActions>
              {ask && (
                <ReasonDialog
                  title={ask === 'tu-choi' ? 'Từ chối giấy phép' : ask === 'tam-dung' ? 'Tạm dừng giấy phép' : 'Mở lại giấy phép'}
                  onSubmit={(lyDo) => api.post(`/an-toan/giay-phep/${p.id}/${ask}`, { lyDo })}
                  onClose={() => { setAsk(null); refresh(); }}
                />
              )}
              {closing && <ClosePermitDialog id={p.id} onClose={() => { setClosing(false); refresh(); }} />}
            </>
          );
        }}
      </Status>
    </Dialog>
  );
}

function ClosePermitDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [safe, setSafe] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setError(null);
    try {
      await api.post(`/an-toan/giay-phep/${id}/dong`, { hienTruongAnToan: safe, ghiChu: note.trim() || null });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title="Đóng giấy phép" onClose={onClose} footer={<FormActions><Button onClick={go} disabled={!safe}>Đóng giấy phép</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <CheckInput checked={safe} onChange={(e) => setSafe(e.target.checked)}>Hiện trường đã an toàn, đã thu dọn</CheckInput>
      <TextArea label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
    </Dialog>
  );
}

// ------------------------------------------------------------ Sự cố

interface EventRow {
  id: string; so: string; loai: string; tenLoai: string; mucDo: string; tenMucDo: string; phanLoaiTheoQuyDinh: string | null; thoiDiemXayRa: string; thoiDiemBao: string; viTri: string | null;
  moTa: string; nguoiBaoId: string | null; anTen: boolean; trangThai: string; tiepNhanLuc: string | null; dongLuc: string | null; daBaoNgay: boolean; coNguoiBiThuong: boolean; hangMucId: string | null;
}
interface EventDetail extends EventRow {
  nguoiLienQuan: { id: string; congNhanId: string | null; nhanVienId: string | null; nguoiDungId: string | null; hoTenNguoiNgoai: string | null; donViNguoiNgoai: string | null; vaiTro: string; loiKhai: string | null }[];
  thongTinHanChe: { noiDung: string; xemDuoc: boolean } | null;
  dieuTra: { nguyenNhanTrucTiep: string | null; nguyenNhanGoc: string[]; yeuToGopPhan: string[]; ketLuan: string | null; trangThai: string; lyDoTraLai: string | null; mauBienBan: string } | null;
  nghiaVuBaoCao: { id: string; ten: string; coQuanNhan: string | null; han: string | null; daLamLuc: string | null }[];
  ghiChuPhapLy: string | null;
  hanhDongKhacPhuc: { id: string; tonTaiId: string; so: string | null; tieuDe: string | null; trangThai: string | null; hanSua: string | null }[];
  soViecGiaoViecMo: number;
  lenhDung: { id: string; trangThai: string; lapLuc: string }[];
  dieuKienDong: string[];
  xuLyDuoc: boolean;
}
interface Sensitive { nguoiLienQuanId: string; thuongTich: string | null; noiDieuTri: string | null; soNgayNghi: number | null; ghiChu: string | null }

export function EventsTab({ projectId, can }: { projectId: string; can: (permission: string) => boolean }) {
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useLoad(() => api.get<EventRow[]>(`/du-an/${projectId}/an-toan/su-co${status ? `?trangThai=${status}` : ''}`), [projectId, status]);
  return (
    <>
      <div className="ui-thanh">
        <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(EVENT_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
      </div>
      <Status state={list}>
        {(rows) => (
          <PagedDataTable
            caption="Sự cố, tai nạn, suýt xảy ra"
            rowKey={(r) => r.id}
            rows={rows}
            empty={{ title: 'Không có sự cố nào.' }}
            rowTone={(r) => (r.trangThai === 'MOI' ? 'cho' : undefined)}
            columns={[
              { key: 'so', header: 'Số', render: (r) => <Button variant="chu" small onClick={() => setOpenId(r.id)}>{r.so}</Button> },
              { key: 'loai', header: 'Loại', render: (r) => r.tenLoai },
              { key: 'md', header: 'Mức độ', render: (r) => r.tenMucDo },
              { key: 'xr', header: 'Xảy ra', render: (r) => when(r.thoiDiemXayRa) },
              { key: 'mt', header: 'Mô tả', wide: true, render: (r) => r.moTa },
              { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge status={r.trangThai}>{EVENT_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
            ]}
          />
        )}
      </Status>
      {openId && <EventDetailDialog projectId={projectId} id={openId} can={can} onClose={() => setOpenId(null)} onChanged={list.reload} />}
    </>
  );
}

export function EventDetailDialog({ projectId, id, can, onClose, onChanged }: { projectId: string; id: string; can: (p: string) => boolean; onClose: () => void; onChanged: () => void }) {
  const detail = useLoad(() => api.get<EventDetail>(`/an-toan/su-co/${id}`), [id]);
  const [sensitive, setSensitive] = useState<Sensitive[] | null>(null);
  const [sensitiveError, setSensitiveError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [closing, setClosing] = useState(false);
  const refresh = () => { detail.reload(); onChanged(); };
  const readSensitive = async () => {
    setSensitiveError(null);
    try {
      // PL-17: chỉ đọc khi người có quyền bấm xem; máy chủ ghi nhật ký truy cập mỗi lần đọc.
      setSensitive(await api.get<Sensitive[]>(`/an-toan/su-co/${id}/nhay-cam`));
    } catch (e) {
      setSensitiveError(errorText(e));
    }
  };
  return (
    <Dialog open title={detail.data ? `Sự cố ${detail.data.so}` : 'Sự cố'} onClose={onClose}>
      <Status state={detail}>
        {(r) => (
          <>
            <p>
              {r.tenLoai} · mức {r.tenMucDo.toLowerCase()} · <StatusBadge status={r.trangThai}>{EVENT_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>
              {r.daBaoNgay && <> <StatusBadge tone="loi">Đã báo ngay lãnh đạo</StatusBadge></>}
            </p>
            <p>Phân loại theo quy định: {r.phanLoaiTheoQuyDinh ?? 'chưa phân loại'}{r.ghiChuPhapLy ? ` — ${r.ghiChuPhapLy}` : ''}</p>
            <p>{r.moTa}{r.viTri ? ` · ${r.viTri}` : ''}</p>
            {r.anTen && <p className="ui-chu-phu">{r.nguoiBaoId ? 'Người báo chọn ẩn tên với người xem thường.' : 'Người báo: ẩn tên (chỉ người xử lý sự cố thấy).'}</p>}
            <h3>Dòng thời gian</h3>
            <ul className="ui-danh-sach-gon">
              <li>Xảy ra: {when(r.thoiDiemXayRa)}</li>
              <li>Báo: {when(r.thoiDiemBao)}</li>
              {r.tiepNhanLuc && <li>Tiếp nhận: {when(r.tiepNhanLuc)}</li>}
              {r.dongLuc && <li>Đóng: {when(r.dongLuc)}</li>}
            </ul>
            <h3>Người liên quan</h3>
            {r.nguoiLienQuan.length === 0 ? <p className="ui-chu-phu">Chưa ghi người liên quan.</p> : (
              <ul className="ui-danh-sach-gon">
                {r.nguoiLienQuan.map((p) => <li key={p.id}>{EVENT_PERSON_ROLE_LABELS[p.vaiTro] ?? p.vaiTro}: {p.hoTenNguoiNgoai ?? (p.congNhanId ? 'công nhân' : p.nhanVienId ? 'nhân viên' : 'người dùng')}{p.donViNguoiNgoai ? ` (${p.donViNguoiNgoai})` : ''}</li>)}
              </ul>
            )}
            {r.thongTinHanChe && (
              <Card title="Thông tin hạn chế" tone="cho">
                <p>{r.thongTinHanChe.noiDung}</p>
                {r.thongTinHanChe.xemDuoc && !sensitive && <Button small variant="phu" onClick={readSensitive}>Xem chi tiết (có ghi nhật ký truy cập)</Button>}
                {sensitiveError && <Notice tone="loi">{sensitiveError}</Notice>}
                {sensitive && (
                  <ul className="ui-danh-sach-gon">
                    {sensitive.map((x) => <li key={x.nguoiLienQuanId}>{x.thuongTich ?? '—'}{x.noiDieuTri ? ` · điều trị: ${x.noiDieuTri}` : ''}{x.soNgayNghi !== null ? ` · nghỉ ${x.soNgayNghi} ngày` : ''}</li>)}
                  </ul>
                )}
              </Card>
            )}
            <h3>Điều tra</h3>
            {!r.dieuTra ? <p className="ui-chu-phu">Chưa có điều tra.</p> : (
              <>
                <p>Trạng thái: <StatusBadge status={r.dieuTra.trangThai} /></p>
                {r.dieuTra.nguyenNhanTrucTiep && <p>Nguyên nhân trực tiếp: {r.dieuTra.nguyenNhanTrucTiep}</p>}
                {r.dieuTra.nguyenNhanGoc.length > 0 && <ol>{r.dieuTra.nguyenNhanGoc.map((x, i) => <li key={i}>Vì sao: {x}</li>)}</ol>}
                {r.dieuTra.yeuToGopPhan.length > 0 && <p>Yếu tố góp phần: {r.dieuTra.yeuToGopPhan.map((f) => FACTOR_LABELS[f] ?? f).join(', ')}</p>}
                {r.dieuTra.ketLuan && <p>Kết luận: {r.dieuTra.ketLuan}</p>}
                <p className="ui-chu-phu">{r.dieuTra.mauBienBan}</p>
              </>
            )}
            <h3>Hành động khắc phục</h3>
            {r.hanhDongKhacPhuc.length === 0 && r.soViecGiaoViecMo === 0 ? <p className="ui-chu-phu">Chưa có hành động khắc phục.</p> : (
              <ul className="ui-danh-sach-gon">
                {r.hanhDongKhacPhuc.map((a) => <li key={a.id}><a href={href(`du-an/${projectId}/hien-truong/ton-tai/${a.tonTaiId}`)}>{a.so ?? 'Tồn tại'}</a> {a.tieuDe} — <StatusBadge status={a.trangThai} /> hạn {formatDate(a.hanSua)}</li>)}
                {r.soViecGiaoViecMo > 0 && <li>{r.soViecGiaoViecMo} việc giao (M20) chưa xong</li>}
              </ul>
            )}
            <h3>Nghĩa vụ báo cáo</h3>
            {r.nghiaVuBaoCao.length === 0 ? <p className="ui-chu-phu">{r.ghiChuPhapLy ?? 'Không có nghĩa vụ báo cáo theo phân loại đã chọn.'}</p> : (
              <ul className="ui-danh-sach-gon">
                {r.nghiaVuBaoCao.map((o) => (
                  <li key={o.id}>
                    {o.ten}{o.coQuanNhan ? ` — ${o.coQuanNhan}` : ''}{o.han ? `, hạn ${when(o.han)}` : ''} {o.daLamLuc ? <StatusBadge tone="dat">Đã làm</StatusBadge> : r.xuLyDuoc ? <ActionButton small variant="phu" action={() => api.post(`/an-toan/su-co/nghia-vu/${o.id}/da-lam`, {})} onDone={refresh}>Ghi đã làm</ActionButton> : <StatusBadge tone="cho">Chưa làm</StatusBadge>}
                  </li>
                ))}
              </ul>
            )}
            <p className="ui-chu-phu">Phần mềm chỉ nhắc, không gửi thay cho cơ quan nhận.</p>
            {r.lenhDung.length > 0 && <p>Lệnh dừng thi công đã lập: {r.lenhDung.map((s) => `${formatDate(s.lapLuc)} (${s.trangThai})`).join(', ')}</p>}
            {r.dieuKienDong.length > 0 && r.xuLyDuoc && <Notice tone="cho" passive>Chưa đủ điều kiện đóng: {r.dieuKienDong.join(' ')}</Notice>}
            <FormActions>
              {r.xuLyDuoc && r.trangThai === 'MOI' && <Button small onClick={() => setReceiving(true)}>Tiếp nhận</Button>}
              {r.xuLyDuoc && r.trangThai === 'DA_TIEP_NHAN' && <Button small variant="phu" onClick={() => setClosing(true)}>Đóng sự cố</Button>}
              {can('LENH_DUNG_SUA') && r.trangThai !== 'HUY' && <Button small variant="nguy-hiem" onClick={() => setStopping(true)}>Lập lệnh dừng thi công</Button>}
            </FormActions>
            {receiving && <ReceiveDialog id={r.id} onClose={() => { setReceiving(false); refresh(); }} />}
            {stopping && <ReasonDialog title="Lập lệnh dừng thi công từ sự cố" label="Lý do dừng (điền sẵn hạng mục của sự cố)" onSubmit={(lyDo) => api.post(`/an-toan/su-co/${r.id}/lenh-dung`, { hangMucId: r.hangMucId, lyDo })} onClose={() => { setStopping(false); refresh(); }} />}
            {closing && (
              r.dieuKienDong.length
                ? <ReasonDialog title="Đóng sự cố khi còn việc chưa xong" label="Lý do đóng khi còn việc" onSubmit={(lyDo) => api.post(`/an-toan/su-co/${r.id}/dong`, { lyDoDongKhiConViec: lyDo })} onClose={() => { setClosing(false); refresh(); }} />
                : <ReasonDialog title="Đóng sự cố" label="Ghi chú đóng" onSubmit={(ghiChu) => api.post(`/an-toan/su-co/${r.id}/dong`, { ghiChu })} onClose={() => { setClosing(false); refresh(); }} />
            )}
          </>
        )}
      </Status>
    </Dialog>
  );
}

function ReceiveDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [investigate, setInvestigate] = useState(true);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setError(null);
    try {
      await api.post(`/an-toan/su-co/${id}/tiep-nhan`, { canDieuTra: investigate, ghiChu: note.trim() || null });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog open title="Tiếp nhận sự cố" onClose={onClose} footer={<FormActions><Button onClick={go}>Tiếp nhận</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}>
      {error && <Notice tone="loi">{error}</Notice>}
      <p className="ui-chu-phu">Phân loại theo quy định do pháp chế nhập ở tham số quy tắc PL-69 (chưa đối chiếu); phần mềm không tự phân loại.</p>
      <CheckInput checked={investigate} onChange={(e) => setInvestigate(e.target.checked)}>Cần điều tra</CheckInput>
      <TextArea label="Ghi chú tiếp nhận" value={note} onChange={(e) => setNote(e.target.value)} />
    </Dialog>
  );
}

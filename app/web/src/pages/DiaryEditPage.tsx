// M2-3 (docs/41 mục 5): lập nhật ký thi công trên điện thoại hoặc web — chọn công việc từ BOQ, nói để nhập, chụp ảnh,
// lưu nháp trong máy khi mất mạng và tự gửi khi có mạng. Cũng dùng để lập bản đính chính nhật ký đã xác nhận.
// PL-01: trường bắt buộc theo mẫu của dự án do máy chủ kiểm khi gửi xác nhận; form chỉ nhắc trước cho đỡ gửi hụt.
// Nhật ký không có đơn giá; dòng BOQ ở đây chỉ lấy mã, nội dung, đơn vị.
import { CaptureButtons, resolveSource, SourceTag, vnDateTime } from '../evidence/EvidencePhotos';
import { captureMeta, currentPosition, type CaptureSource } from '../evidence/photo';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, FormActions, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput as UiTextInput } from '../components/ui';
import { EvidenceBanner, readEvidencePrefill } from '../chat/evidence-prefill';
import { prefillLinks } from '../schedule/cost-center-model';
import { TaskPrefillNotice, useTaskPrefill } from '../schedule/task-prefill';
import { cachedGet, loadMe } from '../diary/cache';
import {
  contentFromDiary,
  emptyContent,
  emptyIncident,
  emptyMaterial,
  emptyResource,
  applyTimesheetSuggestion,
  applyDeliverySuggestion,
  type DeliverySuggestion,
  type TimesheetSuggestion,
  emptyWorkLine,
  flattenWbs,
  INCIDENT_TYPES,
  newSyncKey,
  pendingAiCount,
  quantityToInput,
  SEVERITIES,
  todayVietnam,
  touchAi,
  toPayload,
  type AiMark,
  type DiaryContent,
  type DiaryDetail,
  type IncidentDraft,
  type ResourceDraft,
  type Shift,
  type WbsNode,
  type WorkLineDraft,
} from '../diary/model';
import { CameraTodayPhotos } from '../camera/TodayPhotos';
import { diaryQueue, MISSING_ON_SERVER_TEXT, OTHER_ACCOUNT_TEXT, type DiaryDraft, type DiaryQueue, type DraftPhoto } from '../diary/queue';
import { SameDayNotice } from '../diary/SameDayNotice';
import { VoicePackCard } from '../diary/VoicePackCard';
import { appendSpoken, VoiceButton } from '../diary/voice';
import { formatDate, label } from '../format';
import { shiftCode, shiftName, shiftOptions, useShifts } from '../shifts';
import { href } from '../router';
import { goTo } from './CreateForms';

export interface MeInfo {
  id: string;
  hoTen: string;
}

interface ContractOption {
  id: string;
  number: string;
  title?: string | null;
}

interface BoqOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
}

interface TemplateView {
  truongBatBuoc: string[];
  trangThaiDoiChieu: string;
  cacTruong: { ma: string; ten: string }[];
}

interface WeatherSuggestion {
  layDuoc: boolean;
  sang: string | null;
  chieu: string | null;
  dem: string | null;
  loi: string | null;
}

/** Điền sẵn thời tiết theo tọa độ công trường. Ô vẫn sửa được. Mất mạng hoặc API lỗi thì không ghi đè. */
function WeatherFill({ projectId, ngay, onFill }: { projectId: string; ngay: string; onFill: (value: { sang: string; chieu: string; dem: string }) => void }) {
  const online = useOnline();
  return (
    <div>
      <p className="ui-chu-phu ui-chu-nho">Thời tiết là mục bắt buộc (PL-01). Bấm để điền sẵn từ tọa độ công trường; bạn vẫn sửa được trước khi lưu.</p>
      <ActionButton
        variant="phu"
        action={async () => {
          if (!online) throw new Error('Đang mất mạng. Hãy nhập thời tiết bằng tay.');
          const weather = await api.get<WeatherSuggestion>(`/du-an/${projectId}/thoi-tiet?ngay=${ngay}`);
          if (!weather.layDuoc || (!weather.sang && !weather.chieu && !weather.dem)) {
            throw new Error(weather.loi ?? 'Không lấy được thời tiết. Hãy nhập bằng tay.');
          }
          onFill({ sang: weather.sang ?? '', chieu: weather.chieu ?? '', dem: weather.dem ?? '' });
        }}
      >
        Lấy thời tiết theo tọa độ công trường
      </ActionButton>
    </div>
  );
}

/** Trình duyệt đang có mạng hay không (theo sự kiện online, offline của trình duyệt). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

// GD-3 (docs/60 mục 3): biểu mẫu chia nhóm có tiêu đề (thẻ), nhãn trên ô, nút lưu cố định cuối màn hình trên điện thoại.
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={title} aria-label={title}>
      {children}
    </Card>
  );
}

function TextInput({ label: text, value, onChange, type = 'text', max }: { label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'date'; max?: string }) {
  return <UiTextInput label={text} type={type} value={value} max={max} onChange={(e) => onChange(e.target.value)} />;
}

function Select({ label: text, value, onChange, options, empty }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; empty?: string }) {
  return (
    <SelectInput label={text} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </SelectInput>
  );
}

/** Danh sách dòng lặp (công việc, nhân lực…): thêm, sửa, bỏ dòng. */
function Rows<T>({ name, items, onChange, make, render }: { name: string; items: T[]; onChange: (items: T[]) => void; make: () => T; render: (item: T, set: (change: Partial<T>) => void, index: number) => ReactNode }) {
  return (
    <div className="ui-dong-lap">
      {items.map((item, i) => (
        <fieldset key={i} className="ui-nhom-o ui-nhom-o-dong">
          <legend>
            {name} {i + 1}
          </legend>
          <div className="ui-luoi-o">
            {render(item, (change) => onChange(items.map((x, j) => (j === i ? { ...x, ...change } : x))), i)}
            <Button variant="phu" onClick={() => onChange(items.filter((_, j) => j !== i))}>
              Bỏ {name.toLowerCase()} {i + 1}
            </Button>
          </div>
        </fieldset>
      ))}
      <Button variant="phu" onClick={() => onChange([...items, make()])}>
        Thêm {name.toLowerCase()}
      </Button>
    </div>
  );
}

/** Kết quả POST /du-an/:id/nhat-ky/ai/de-xuat. */
interface AiProposal {
  deXuatId: string;
  nhaCungCap: { ten: string; goiRaNgoai: boolean };
  ghiChu: string | null;
  congViec: { moTa: string; khoiLuong: string | null; donVi: string | null; dongBoqKey: string | null; hangMucId: string | null }[];
  suViec: { loai: string; mucDo: string; moTa: string; hangMucId: string | null }[];
  khongTach: string[];
}

/** Nhãn và nút duyệt của một dòng do AI đề xuất (PL-18): còn nhãn "AI đề xuất" cho tới khi người lập chấp nhận hoặc sửa. */
function AiReview({ ai, onAccept }: { ai: AiMark | null | undefined; onAccept: () => void }) {
  if (!ai) return null;
  if (ai.trangThai !== 'DE_XUAT') return <StatusBadge tone="nhap">{ai.trangThai === 'DA_SUA' ? 'AI đề xuất · bạn đã sửa' : 'AI đề xuất · bạn đã chấp nhận'}</StatusBadge>;
  return (
    <span className="ui-hanh-dong">
      <StatusBadge tone="cho">AI đề xuất</StatusBadge>{' '}
      <Button variant="phu" small onClick={onAccept}>
        Chấp nhận dòng này
      </Button>
    </span>
  );
}

export interface EditorValue {
  ngay: string;
  ca: Shift;
  noiDung: DiaryContent;
}

/**
 * M13-9 (docs/49 mục 4.8): nút "Lấy từ chấm công" — điền nhân lực (số người có mặt theo tổ) và thiết bị (giờ máy chạy) từ thẻ chấm
 * công đã duyệt cùng ngày, ca. Chỉ gợi ý; cần mạng.
 */
function FromTimesheets({ projectId, ngay, ca, onApply }: { projectId: string; ngay: string; ca: string; onApply: (s: TimesheetSuggestion) => void }) {
  const [note, setNote] = useState<{ tone: 'dat' | 'cho' | 'loi'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    setNote(null);
    try {
      const s = await api.get<TimesheetSuggestion>(`/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=${ngay}&ca=${ca}`);
      if (s.soThe === 0) setNote({ tone: 'cho', text: 'Chưa có thẻ chấm công đã duyệt cho ngày và ca này.' });
      else {
        onApply(s);
        setNote({ tone: 'dat', text: `Đã điền từ ${s.soThe} thẻ chấm công đã duyệt: ${s.nhanLuc.length} dòng nhân lực, ${s.thietBi.length} dòng thiết bị. Kiểm tra và sửa nếu cần.` });
      }
    } catch (error) {
      setNote({ tone: 'loi', text: `Chưa lấy được từ chấm công: ${errorText(error)}` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="ui-chu-phu ui-chu-nho">Điền nhân lực và thiết bị từ thẻ chấm công đã duyệt cùng ngày, ca. Dòng cùng tên được cập nhật số lượng; dòng bạn tự ghi khác vẫn giữ.</p>
      <Button variant="phu" small onClick={() => void load()} disabled={busy}>
        {busy ? 'Đang lấy…' : 'Lấy từ chấm công'}
      </Button>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
    </>
  );
}

/** M16-2 (docs/51 mục M16.4): "Lấy từ vé giao" — điền vật tư đưa vào sử dụng từ vé giao trạm trộn đã nhận cùng ngày. */
function FromDeliveryTickets({ projectId, ngay, onApply }: { projectId: string; ngay: string; onApply: (s: DeliverySuggestion) => void }) {
  const [note, setNote] = useState<{ tone: 'dat' | 'cho' | 'loi'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    setNote(null);
    try {
      const s = await api.get<DeliverySuggestion>(`/du-an/${projectId}/nhat-ky/lay-tu-ve-giao?ngay=${ngay}`);
      if (s.soVe === 0) setNote({ tone: 'cho', text: 'Chưa có vé giao trạm trộn nào được xác nhận nhận trong ngày này.' });
      else {
        onApply(s);
        setNote({ tone: 'dat', text: `Đã điền từ ${s.soVe} vé giao đã nhận: ${s.vatTu.length} dòng vật tư. Kiểm tra và sửa nếu cần.` });
      }
    } catch (error) {
      setNote({ tone: 'loi', text: `Chưa lấy được từ vé giao: ${errorText(error)}` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="phu" small onClick={() => void load()} disabled={busy}>
        {busy ? 'Đang lấy…' : 'Lấy từ vé giao'}
      </Button>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
    </>
  );
}

/** Form nội dung nhật ký. `lockDay`: bản đính chính giữ nguyên ngày và ca của bản gốc. Ba bước vẫn giữ mọi ô trong trang để không mất dữ liệu. */
export function DiaryEditor({ projectId, value, onChange, lockDay = false, extra }: { projectId: string; value: EditorValue; onChange: (value: EditorValue) => void; lockDay?: boolean; extra?: ReactNode }) {
  const content = value.noiDung;
  const shifts = useShifts();
  const set = (change: Partial<DiaryContent>) => onChange({ ...value, noiDung: { ...content, ...change } });
  const contracts = useLoad(() => cachedGet<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const wbs = useLoad(() => cachedGet<WbsNode[]>(`/du-an/${projectId}/hang-muc`), [projectId]);
  const partners = useLoad(() => cachedGet<{ id: string; code: string; name: string }[]>('/doi-tac'), []);
  const boq = useLoad(
    () => (content.hopDongId ? cachedGet<{ dong: BoqOption[] }>(`/hop-dong/${content.hopDongId}/boq?ngay=${value.ngay}`) : Promise.resolve({ dong: [] as BoqOption[] })),
    [content.hopDongId, value.ngay],
  );
  const template = useLoad(() => cachedGet<TemplateView>(`/du-an/${projectId}/nhat-ky/mau`), [projectId]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const timesheetKey = useRef<string | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => {
    if (step !== 2) return;
    if (content.nhanLuc.length > 0 || content.thietBi.length > 0) return;
    const ngay = value.ngay;
    const ca = value.ca;
    const key = `${projectId}|${ngay}|${ca}`;
    if (timesheetKey.current === key) return;
    timesheetKey.current = key;
    let cancelled = false;
    let settled = false;
    api
      .get<TimesheetSuggestion>(`/du-an/${projectId}/nhat-ky/tu-cham-cong?ngay=${ngay}&ca=${ca}`)
      .then((suggestion) => {
        settled = true;
        if (cancelled || suggestion.soThe === 0) return;
        const current = latest.current.value;
        if (current.ngay !== ngay || current.ca !== ca) return;
        if (current.noiDung.nhanLuc.length > 0 || current.noiDung.thietBi.length > 0) return;
        latest.current.onChange({ ...current, noiDung: applyTimesheetSuggestion(current.noiDung, suggestion) });
      })
      .catch(() => {
        // Yêu cầu đã hủy không được xóa dấu của lần lấy mới hơn.
        if (!cancelled && timesheetKey.current === key) timesheetKey.current = null;
      });
    return () => {
      cancelled = true;
      // Rời bước trước khi có kết quả thì lần sau vào lại vẫn lấy, không coi là đã điền.
      if (!settled && timesheetKey.current === key) timesheetKey.current = null;
    };
  }, [step, projectId, value.ngay, value.ca, content.nhanLuc.length, content.thietBi.length]);

  const copyYesterday = async () => {
    const [year, month, day] = value.ngay.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() - 1);
    const previous = date.toISOString().slice(0, 10);
    const rows = await api.get<{ id: string; shift?: string; shiftCode?: string | null }[]>(`/du-an/${projectId}/nhat-ky?tuNgay=${previous}&denNgay=${previous}`);
    if (!Array.isArray(rows) || rows.length === 0) {
      setCopyNote('Hôm qua chưa có nhật ký để chép.');
      return;
    }
    const sameShift = rows.find((row) => (row.shiftCode ?? row.shift) === value.ca) ?? rows[0];
    const detail = await api.get<DiaryDetail>(`/nhat-ky/${sameShift.id}`);
    onChange({ ...value, noiDung: contentFromDiary(detail) });
    setCopyNote('Đã chép nội dung hôm qua, gồm thời tiết. Hãy đọc lại trước khi lưu.');
  };

  const wbsOptions = useMemo(() => flattenWbs(wbs.data ?? []).map((n): [string, string] => [n.id, n.label]), [wbs.data]);
  const boqLines = useMemo(() => {
    // Một khóa dòng chỉ hiện một lần (phòng khi máy chủ trả trùng).
    const seen = new Map<string, BoqOption>();
    for (const l of boq.data?.dong ?? []) if (!seen.has(l.lineKey)) seen.set(l.lineKey, l);
    return [...seen.values()];
  }, [boq.data]);
  const boqOptions = boqLines.map((l): [string, string] => [l.lineKey, `${l.code ? `${l.code} — ` : ''}${l.description}${l.unit ? ` (${l.unit})` : ''}`]);
  const partnerOptions = (partners.data ?? []).map((p): [string, string] => [p.id, `${p.code} — ${p.name}`]);

  const resourceRow = (kind: string) => (r: ResourceDraft, setRow: (c: Partial<ResourceDraft>) => void) => (
    <>
      <TextInput label={`Loại ${kind}`} value={r.ten} onChange={(ten) => setRow({ ten })} />
      <TextInput label="Số lượng" value={r.soLuong} onChange={(soLuong) => setRow({ soLuong })} />
      <TextInput label="Đơn vị" value={r.donVi} onChange={(donVi) => setRow({ donVi })} />
      <Select label="Đơn vị thi công" value={r.donViThiCongId} onChange={(donViThiCongId) => setRow({ donViThiCongId })} options={partnerOptions} empty="Xây lắp 368" />
    </>
  );

  const hide = (current: 1 | 2 | 3) => (step === current ? undefined : 'ux-buoc-an');
  // GD-24b (kịch bản 8a): mất sóng mà danh mục chưa có bản trong máy thì vẫn lập được phần tối thiểu, chỉ báo phần nào để trống.
  const missingLists = [contracts.error ? 'hợp đồng' : '', wbs.error ? 'hạng mục' : '', template.error ? 'mẫu nhật ký' : ''].filter(Boolean);
  return (
    <>
      {missingLists.length > 0 && (
        <Notice tone="cho">
          Chưa tải được danh mục {missingLists.join(', ')} (mất mạng và chưa có bản lưu trong máy). Bạn vẫn ghi được ngày, ca, mô tả công việc, khối lượng, đơn vị và ảnh; phần còn lại chọn sau khi có mạng.
        </Notice>
      )}
      <div className="ux-buoc" role="group" aria-label="Các bước lập nhật ký">
        {([[1, 'Hôm nay làm gì'], [2, 'Người và máy'], [3, 'Ảnh và kiến nghị']] as const).map(([number, name]) => (
          <Button key={number} variant={step === number ? 'chinh' : 'phu'} aria-pressed={step === number} onClick={() => setStep(number)}>
            {number}. {name}
          </Button>
        ))}
      </div>
      <div className={hide(1)}>
      <Section title="Thông tin chung">
        <div className="ui-luoi-o">
          {lockDay ? (
            <p>
              Ngày {formatDate(value.ngay)} · {shiftName(shifts, value.ca, true)}
            </p>
          ) : (
            <>
              <TextInput label="Ngày" type="date" value={value.ngay} max={todayVietnam()} onChange={(ngay) => onChange({ ...value, ngay })} />
              <Select label="Ca" value={shiftCode(shifts, value.ca)} onChange={(ca) => onChange({ ...value, ca: ca as Shift })} options={shiftOptions(shifts, value.ca)} />
            </>
          )}
          <Select
            label="Hợp đồng"
            value={content.hopDongId}
            onChange={(hopDongId) => set({ hopDongId, congViec: content.congViec.map((l) => ({ ...l, dongBoqKey: '' })) })}
            options={(contracts.data ?? []).map((c) => [c.id, c.number])}
            empty="— Chưa gắn hợp đồng —"
          />
        </div>
        {template.data && template.data.truongBatBuoc.length > 0 && (
          <p className="ui-chu-phu ui-chu-nho">
            Mục bắt buộc theo mẫu của dự án (PL-01):{' '}
            {template.data.truongBatBuoc.map((ma) => template.data!.cacTruong.find((t) => t.ma === ma)?.ten ?? ma).join('; ')}.
            {template.data.trangThaiDoiChieu === 'CHUA-DOI-CHIEU' && ' Bộ mục mặc định chưa đối chiếu với văn bản gốc.'}
          </p>
        )}
      </Section>

      <Section title="Thời tiết">
        <div className="ui-luoi-o">
          <TextInput label="Sáng" value={content.thoiTiet.sang} onChange={(sang) => set({ thoiTiet: { ...content.thoiTiet, sang } })} />
          <TextInput label="Chiều" value={content.thoiTiet.chieu} onChange={(chieu) => set({ thoiTiet: { ...content.thoiTiet, chieu } })} />
          <TextInput label="Đêm" value={content.thoiTiet.dem} onChange={(dem) => set({ thoiTiet: { ...content.thoiTiet, dem } })} />
        </div>
        <WeatherFill
          projectId={projectId}
          ngay={value.ngay}
          onFill={(thoiTiet) => set({ thoiTiet })}
        />
      </Section>

      <Section title="Công việc trong ngày">
        {content.hopDongId && boqOptions.length === 0 && !boq.loading && <p className="ui-chu-phu ui-chu-nho">Hợp đồng chưa có bảng khối lượng hiệu lực tại ngày này, hoặc đang mất mạng và chưa có bản lưu trong máy.</p>}
        <Rows
          name="Công việc"
          items={content.congViec}
          onChange={(congViec) => set({ congViec })}
          make={emptyWorkLine}
          render={(l, setRow) => (
            <>
              <AiReview ai={l.ai} onAccept={() => setRow({ ai: { ...l.ai!, trangThai: 'DA_CHAP_NHAN' } })} />
              {content.hopDongId && (
                <Select
                  label="Dòng khối lượng (BOQ)"
                  value={l.dongBoqKey}
                  onChange={(dongBoqKey) => {
                    const line = boqLines.find((b) => b.lineKey === dongBoqKey);
                    // Chọn dòng BOQ thì điền sẵn mô tả và đơn vị (chỉ khi ô còn trống), người lập vẫn sửa được.
                    setRow({ dongBoqKey, moTa: l.moTa.trim() || !line ? l.moTa : line.description, donVi: l.donVi.trim() || !line ? l.donVi : (line.unit ?? ''), ...touchAi(l) });
                  }}
                  options={boqOptions}
                  empty="— Không gắn dòng BOQ —"
                />
              )}
              <Select label="Hạng mục" value={l.hangMucId} onChange={(hangMucId) => setRow({ hangMucId, ...touchAi(l) })} options={wbsOptions} empty="— Chưa chọn —" />
              <details className="ux-it-dung">
                <summary>Thêm vị trí, lý trình</summary>
                <TextInput label="Vị trí, cấu kiện" value={l.viTri} onChange={(viTri) => setRow({ viTri, ...touchAi(l) })} />
                <TextInput label="Lý trình từ (Km1+250)" value={l.lyTrinhTu} onChange={(lyTrinhTu) => setRow({ lyTrinhTu, ...touchAi(l) })} />
                <TextInput label="Lý trình đến" value={l.lyTrinhDen} onChange={(lyTrinhDen) => setRow({ lyTrinhDen, ...touchAi(l) })} />
              </details>
              <TextArea label="Mô tả công việc" rows={2} value={l.moTa} onChange={(e) => setRow({ moTa: e.target.value, ...touchAi(l) })} />
              <VoiceButton label="Nói mô tả" onText={(text) => setRow({ moTa: appendSpoken(l.moTa, text), ...touchAi(l) })} />
              <TextInput label="Khối lượng" value={l.khoiLuong} onChange={(khoiLuong) => setRow({ khoiLuong, ...touchAi(l) })} />
              <TextInput label="Đơn vị" value={l.donVi} onChange={(donVi) => setRow({ donVi, ...touchAi(l) })} />
            </>
          )}
        />
      </Section>
      <p className="ui-hanh-dong">
        <Button variant="phu" onClick={() => void copyYesterday().catch((error) => setCopyNote(errorText(error)))}>Chép từ hôm qua</Button>
      </p>
      {copyNote && <Notice tone="cho">{copyNote}</Notice>}
      </div>

      <div className={hide(2)}>
      <Section title="Lấy từ chấm công">
        <FromTimesheets projectId={projectId} ngay={value.ngay} ca={value.ca} onApply={(s) => onChange({ ...value, noiDung: applyTimesheetSuggestion(content, s) })} />
      </Section>

      <Section title="Nhân lực">
        <Rows name="Nhân lực" items={content.nhanLuc} onChange={(nhanLuc) => set({ nhanLuc })} make={emptyResource} render={resourceRow('nhân lực')} />
      </Section>

      <Section title="Thiết bị">
        <Rows name="Thiết bị" items={content.thietBi} onChange={(thietBi) => set({ thietBi })} make={emptyResource} render={resourceRow('thiết bị')} />
      </Section>

      <Section title="Vật tư đưa vào sử dụng">
        <p className="ui-chu-phu ui-chu-nho">Có thể điền từ vé giao trạm trộn đã nhận cùng ngày; dòng cùng tên được cập nhật, dòng bạn tự ghi khác vẫn giữ.</p>
        <FromDeliveryTickets projectId={projectId} ngay={value.ngay} onApply={(s) => onChange({ ...value, noiDung: applyDeliverySuggestion(content, s) })} />
        <Rows
          name="Vật tư"
          items={content.vatTu}
          onChange={(vatTu) => set({ vatTu })}
          make={emptyMaterial}
          render={(m, setRow) => (
            <>
              <TextInput label="Tên vật tư" value={m.ten} onChange={(ten) => setRow({ ten })} />
              <TextInput label="Số lượng" value={m.soLuong} onChange={(soLuong) => setRow({ soLuong })} />
              <TextInput label="Đơn vị" value={m.donVi} onChange={(donVi) => setRow({ donVi })} />
              <TextInput label="Lô" value={m.lo} onChange={(lo) => setRow({ lo })} />
            </>
          )}
        />
      </Section>
      </div>

      <div className={hide(3)}>
      <Section title="Sự việc">
        <p className="ui-chu-phu ui-chu-nho">Sự việc an toàn mức nặng sẽ sinh lệnh dừng thi công cho hạng mục đó khi gửi nhật ký (PL-08).</p>
        <Rows
          name="Sự việc"
          items={content.suViec}
          onChange={(suViec) => set({ suViec })}
          make={emptyIncident}
          render={(e, setRow) => (
            <>
              <AiReview ai={e.ai} onAccept={() => setRow({ ai: { ...e.ai!, trangThai: 'DA_CHAP_NHAN' } })} />
              <Select label="Loại sự việc" value={e.loai} onChange={(loai) => setRow({ loai, ...touchAi(e) })} options={INCIDENT_TYPES.map((c) => [c, label(c)])} />
              <Select label="Mức độ" value={e.mucDo} onChange={(mucDo) => setRow({ mucDo, ...touchAi(e) })} options={SEVERITIES.map((c) => [c, label(c)])} />
              <Select label="Hạng mục liên quan" value={e.hangMucId} onChange={(hangMucId) => setRow({ hangMucId, ...touchAi(e) })} options={wbsOptions} empty="— Toàn dự án —" />
              <TextArea label="Mô tả sự việc" rows={2} value={e.moTa} onChange={(ev) => setRow({ moTa: ev.target.value, ...touchAi(e) })} />
              <VoiceButton label="Nói mô tả sự việc" onText={(text) => setRow({ moTa: appendSpoken(e.moTa, text), ...touchAi(e) })} />
              <TextInput label="Người liên quan" value={e.nguoiLienQuan} onChange={(nguoiLienQuan) => setRow({ nguoiLienQuan, ...touchAi(e) })} />
            </>
          )}
        />
      </Section>

      <Section title="Nói một lần, ra đủ giấy">
        <details>
          <summary>Mở phần soạn nhật ký và phiếu yêu cầu từ lời nói</summary>
          <VoicePackCard projectId={projectId} hopDongId={content.hopDongId} />
        </details>
      </Section>

      <Section title="Ghi chú chung, diễn biến trong ngày">
        <TextArea label="Ghi chú chung" rows={4} value={content.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        <p className="ui-chu-phu ui-chu-nho">Lời nói chỉ được chép vào ô ghi chú của nháp; bạn đọc lại và sửa trước khi lưu. Nút micro nằm cạnh ô.</p>
        <ActionButton
          variant="phu"
          action={async () => {
            if (!content.ghiChu.trim()) throw new Error('Hãy nói hoặc gõ ghi chú trước, rồi mới nhờ AI tách.');
            return api.post<AiProposal>(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: content.ghiChu.trim(), hopDongId: content.hopDongId || null, ngay: value.ngay });
          }}
          onDone={(result) => {
            const p = result as AiProposal;
            const mark: AiMark = { deXuatId: p.deXuatId, trangThai: 'DE_XUAT' };
            const work: WorkLineDraft[] = p.congViec.map((l) => ({ ...emptyWorkLine(), moTa: l.moTa, khoiLuong: quantityToInput(l.khoiLuong), donVi: l.donVi ?? '', dongBoqKey: content.hopDongId ? (l.dongBoqKey ?? '') : '', hangMucId: l.hangMucId ?? '', ai: mark }));
            const incidents: IncidentDraft[] = p.suViec.map((e) => ({ ...emptyIncident(), loai: e.loai, mucDo: e.mucDo, moTa: e.moTa, hangMucId: e.hangMucId ?? '', ai: mark }));
            set({ congViec: [...content.congViec, ...work], suViec: [...content.suViec, ...incidents] });
            setAiNote(
              [
                `AI đề xuất ${work.length} công việc, ${incidents.length} sự việc (${p.nhaCungCap.ten}).`,
                p.khongTach.length ? `Câu chưa tách được, bạn tự xử lý: ${p.khongTach.join('; ')}.` : '',
                p.ghiChu ?? '',
                'Hãy xem từng dòng có nhãn "AI đề xuất": chấp nhận, sửa hoặc bỏ. Còn dòng chưa duyệt thì chưa gửi xác nhận được.',
              ]
                .filter(Boolean)
                .join(' '),
            );
          }}
        >
          AI đề xuất tách thành công việc, sự việc
        </ActionButton>
        {aiNote && (
          <div role="status" aria-label="Kết quả AI đề xuất" className="ui-thong-bao ui-thong-bao-cho">
            {aiNote}
          </div>
        )}
        <p className="ui-chu-phu ui-chu-nho">AI chỉ đề xuất, bạn là người quyết định (PL-18). Cần có mạng. Dữ liệu không gửi ra dịch vụ ngoài khi dự án chưa bật cho phép (PL-17).</p>
      </Section>
      {extra}
      </div>
    </>
  );
}

/** Tọa độ nơi chụp nếu thiết bị cho phép (chờ tối đa 5 giây), dạng chuỗi 6 chữ số lẻ. */
function newDraft(projectId: string, syncKey: string, ownerId: string): DiaryDraft {
  return {
    khoaDongBo: syncKey,
    nguoiLapId: ownerId,
    duAnId: projectId,
    ngay: todayVietnam(),
    ca: 'CA_NGAY',
    noiDung: emptyContent(),
    trangThai: 'TRONG_MAY',
    guiXacNhan: false,
    nhatKyId: null,
    daGhiNoiDung: false,
    nhatKyTrungId: null,
    loi: null,
    anh: [],
    capNhatLuc: new Date().toISOString(),
  };
}

/** Lập hoặc sửa một nháp nhật ký. Chưa có khóa nháp trên đường dẫn thì sinh khóa mới. */
export function DiaryEditPage({ projectId, syncKey, queue = diaryQueue }: { projectId: string; syncKey: string | null; queue?: DiaryQueue }) {
  const me = useLoad(() => loadMe<MeInfo>(), []);
  const key = useMemo(() => syncKey ?? newSyncKey(), [syncKey]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Nhật ký thi công', href: href(`du-an/${projectId}/nhat-ky`) }, { label: 'Lập nhật ký' }]} />
      <PageHeader title="Lập nhật ký thi công" />
      <Status state={me}>{(user) => <DraftForm key={key} projectId={projectId} syncKey={key} owner={user} queue={queue} />}</Status>
    </section>
  );
}

/** GD-24b: mã nhật ký trên máy chủ mà lượt gửi nền đã ghi vào bản trong máy (bản trên màn hình có thể chưa có). */
function storedServerId(queue: DiaryQueue, syncKey: string, ownerId: string): Partial<DiaryDraft> {
  const stored = queue.get(syncKey);
  return stored && stored.nguoiLapId === ownerId && stored.nhatKyId ? { nhatKyId: stored.nhatKyId, daGhiNoiDung: stored.daGhiNoiDung } : {};
}

/** GD-24b: nháp gắn với nhật ký máy chủ không còn — báo rõ và cho hai lối ra, thay cho "Không tìm thấy nhật ký." kẹt mãi. */
function MissingOnServer({ onRecreate, onDiscard }: { onRecreate: (submit: boolean) => Promise<void>; onDiscard: () => Promise<void> }) {
  return (
    <Notice tone="loi" title="Máy chủ không còn nhật ký này">
      {MISSING_ON_SERVER_TEXT}
      <span className="ui-thanh">
        <ActionButton action={() => onRecreate(false)}>Tạo lại từ nháp</ActionButton>
        <ActionButton variant="phu" action={() => onRecreate(true)}>
          Tạo lại và gửi xác nhận
        </ActionButton>
        <ActionButton variant="phu" confirm="Bỏ nháp này khỏi máy? Nội dung chưa gửi sẽ mất." action={onDiscard}>
          Bỏ nháp
        </ActionButton>
      </span>
    </Notice>
  );
}

function DraftForm({ projectId, syncKey, owner, queue }: { projectId: string; syncKey: string; owner: MeInfo; queue: DiaryQueue }) {
  // M12-9b: mở từ nút "Lập nhanh" của công việc tiến độ — chỉ điền cho nháp mới, không đè nháp đã lưu trong máy.
  const [hasSaved] = useState(() => {
    const saved = queue.get(syncKey);
    return Boolean(saved && saved.nguoiLapId === owner.id);
  });
  const taskPrefill = useTaskPrefill('NHAT_KY', projectId, !hasSaved);
  const [evidencePrefill] = useState(() => {
    const saved = queue.get(syncKey);
    if (saved && saved.nguoiLapId === owner.id) return null;
    return readEvidencePrefill('NHAT_KY', projectId);
  });
  const [draft, setDraft] = useState<DiaryDraft>(() => {
    const saved = queue.get(syncKey);
    let base = saved && saved.nguoiLapId === owner.id ? saved : newDraft(projectId, syncKey, owner.id);
    if (taskPrefill && !hasSaved) {
      // Hợp đồng của dòng BOQ (máy chủ gửi kèm) để ô dòng BOQ hiện đúng; không có hợp đồng thì chỉ chọn sẵn hạng mục.
      const contractId = taskPrefill.hopDongId ?? '';
      const congViec = prefillLinks(taskPrefill).map((l) => ({ ...emptyWorkLine(), hangMucId: l.hangMucId, dongBoqKey: contractId ? l.dongBoqKey : '' }));
      base = { ...base, noiDung: { ...base.noiDung, hopDongId: contractId, congViec } };
    }
    if (!evidencePrefill) return base;
    return { ...base, daGhiNoiDung: true, noiDung: { ...base.noiDung, ghiChu: evidencePrefill.noiDung } };
  });
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string; link?: { href: string; text: string } } | null>(() => (draft.trangThai === 'LOI' && draft.loi ? { tone: 'error', text: draft.loi } : null));
  const [busy, setBusy] = useState(false);
  const online = useOnline();

  /** Mọi thay đổi đều lưu ngay vào máy; nháp đang sửa không tự gửi cho tới khi bấm lưu. */
  const update = (change: Partial<DiaryDraft>) => {
    // GD-24b: lượt gửi chạy nền (tự gửi khi có mạng) có thể vừa ghi mã nhật ký trên máy chủ vào bản trong máy; giữ lại mã đó,
    // không để bản trên màn hình (cũ hơn) ghi đè làm mất liên kết.
    const stored = queue.get(syncKey);
    const serverId = stored && stored.nguoiLapId === owner.id && stored.nhatKyId ? { nhatKyId: stored.nhatKyId } : {};
    const keepMissing = (stored?.trangThai ?? draft.trangThai) === 'KHONG_CON_TREN_MAY_CHU';
    const next: DiaryDraft = { ...draft, ...serverId, ...change, trangThai: keepMissing ? 'KHONG_CON_TREN_MAY_CHU' : 'TRONG_MAY', guiXacNhan: false, daGhiNoiDung: false, loi: keepMissing ? (stored?.loi ?? draft.loi) : null };
    setDraft(next);
    queue.save(next);
  };

  const save = async (submit: boolean) => {
    setMessage(null);
    try {
      toPayload(draft.noiDung);
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e) });
      return;
    }
    // PL-18: dòng AI đề xuất chưa duyệt thì không gửi xác nhận (máy chủ cũng kiểm); lưu nháp thì vẫn được.
    const pending = pendingAiCount(draft.noiDung);
    if (submit && pending > 0) {
      setMessage({ tone: 'error', text: `Còn ${pending} dòng có nhãn "AI đề xuất" chưa được bạn chấp nhận, sửa hoặc bỏ nên chưa gửi xác nhận được.` });
      return;
    }
    setBusy(true);
    // GD-24b: nháp mà máy chủ không còn nhật ký thì không gửi lại vào mã cũ; người lập chọn tạo lại hoặc bỏ ở thông báo bên dưới.
    if (draft.trangThai === 'KHONG_CON_TREN_MAY_CHU') {
      setMessage({ tone: 'error', text: 'Nhật ký gắn với nháp này không còn trên máy chủ. Hãy bấm "Tạo lại từ nháp" hoặc "Bỏ nháp" ở thông báo phía trên.' });
      return;
    }
    const next: DiaryDraft = { ...draft, ...storedServerId(queue, syncKey, owner.id), trangThai: 'CHO_GUI', guiXacNhan: submit, loi: null };
    setDraft(next);
    queue.save(next);
    try {
      const outcome = (await queue.sync(owner.id)).find((o) => o.khoaDongBo === syncKey);
      const after = queue.get(syncKey);
      if (after) setDraft(after);
      if (!outcome || outcome.ketQua === 'CHO_MANG') {
        setMessage({ tone: 'ok', text: `Đã lưu trong máy. Chưa gửi được lên máy chủ; phần mềm sẽ tự gửi${submit ? ' và gửi xác nhận' : ''} khi có mạng.` });
      } else if (outcome.ketQua === 'DA_GUI') {
        goTo(`nhat-ky/${outcome.nhatKyId}`);
      } else if (outcome.ketQua === 'XUNG_DOT') {
        setMessage({ tone: 'error', text: 'Trên máy chủ đã có nhật ký của bạn cho ngày và ca này. Phần mềm giữ cả hai bản; hãy vào danh sách nhật ký để chọn bản cần giữ.', link: { href: href(`nhat-ky/${outcome.nhatKyTrungId}`), text: 'Mở nhật ký đã có trên máy chủ' } });
      } else if (outcome.ketQua === 'KHONG_CON_TREN_MAY_CHU') {
        setMessage(null);
      } else if (outcome.ketQua === 'KHAC_NGUOI') {
        setMessage({ tone: 'error', text: OTHER_ACCOUNT_TEXT });
      } else {
        setMessage({ tone: 'error', text: outcome.thongBao });
      }
    } finally {
      setBusy(false);
    }
  };

  // M22-6b: ghi giờ chụp, tọa độ, độ chính xác, mã thiết bị và tính mã băm trên điện thoại TRƯỚC khi lưu vào hàng đợi.
  const addPhotos = async (files: File[], source: CaptureSource | 'CHON') => {
    if (!files.length) return;
    const position = await currentPosition();
    const added: DraftPhoto[] = [];
    for (const file of files) {
      const khoa = `${syncKey}/${newSyncKey()}`;
      const meta = await captureMeta(file, resolveSource(file, source), position);
      await queue.photos.put(khoa, file);
      added.push({
        khoa, ten: file.name || 'anh.jpg', thoiDiemChup: meta.thoiDiemChup, viDo: meta.viDo, kinhDo: meta.kinhDo, daGui: false,
        nguonAnh: meta.nguonAnh, maBamThietBi: meta.maBamThietBi, doChinhXacViTri: meta.doChinhXacViTri, maThietBi: meta.maThietBi, choMang: meta.chupKhiMatMang,
      });
    }
    update({ anh: [...draft.anh, ...added] });
  };

  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <p role="status" className={online ? 'ui-chu-phu ui-chu-nho' : 'ui-thong-bao ui-thong-bao-cho'}>
        {online ? 'Đang có mạng. Nháp vẫn được lưu trong máy sau mỗi thay đổi.' : 'Đang mất mạng. Nháp và ảnh lưu trong máy, sẽ tự gửi khi có mạng.'}
      </p>
      {draft.trangThai === 'KHONG_CON_TREN_MAY_CHU' && (
        <MissingOnServer
          onRecreate={async (submit) => {
            // Nháp được chuyển sang khóa đồng bộ mới rồi gửi thành nhật ký mới.
            const fresh = queue.recreate(syncKey);
            const recreated = fresh ? queue.get(fresh) : null;
            if (!fresh || !recreated) return;
            queue.save({ ...recreated, guiXacNhan: submit });
            const outcome = (await queue.sync(owner.id)).find((o) => o.khoaDongBo === fresh);
            if (outcome?.ketQua === 'DA_GUI') goTo(`nhat-ky/${outcome.nhatKyId}`);
            else goTo(`du-an/${projectId}/nhat-ky/lap/${fresh}`);
          }}
          onDiscard={async () => {
            await queue.remove(syncKey);
            goTo(`du-an/${projectId}/nhat-ky`);
          }}
        />
      )}
      {/* GY-0010: ngày, ca này đã có nhật ký thì báo ngay, không để nhập xong mới biết trùng. */}
      {!message?.link && <SameDayNotice draft={draft} queue={queue} />}
      <EvidenceBanner prefill={evidencePrefill} />
      <TaskPrefillNotice prefill={taskPrefill} />
      <DiaryEditor
        projectId={projectId}
        value={{ ngay: draft.ngay, ca: draft.ca, noiDung: draft.noiDung }}
        onChange={(v) => update({ ngay: v.ngay, ca: v.ca, noiDung: v.noiDung })}
        lockDay={draft.nhatKyId !== null}
        extra={
          <>
            <Section title="Ảnh hiện trường">
              <CaptureButtons onPicked={(files, source) => void addPhotos(files, source)} />
              {draft.anh.length > 0 && (
                <ul className="ui-ds-gon" aria-label="Ảnh trong nháp">
                  {draft.anh.map((p) => (
                    <li key={p.khoa}>
                      {p.ten} {p.nguonAnh && <SourceTag source={p.nguonAnh} />} {p.thoiDiemChup ? `· chụp ${vnDateTime(p.thoiDiemChup)}` : ''} {p.viDo ? '· có tọa độ' : '· không có vị trí'}
                      {p.maBamThietBi ? ` · mã băm ${p.maBamThietBi.slice(0, 8)}` : ''}{' '}
                      {p.daGui ? '· đã gửi' : p.choMang ? '· chờ có mạng để gửi (giữ giờ chụp gốc)' : '· lưu trong máy'}{' '}
                      {!p.daGui && (
                        <Button
                          variant="chu" small
                          onClick={() => {
                            void queue.photos.remove(p.khoa);
                            update({ anh: draft.anh.filter((x) => x.khoa !== p.khoa) });
                          }}
                        >
                          Bỏ ảnh
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            {/* M24-6: ảnh camera theo lịch của ngày đang lập — gợi ý, người lập tự chọn; không có quyền hoặc không có ảnh thì không hiện. */}
            <CameraTodayPhotos projectId={projectId} day={draft.ngay} diaryId={draft.nhatKyId} />
          </>
        }
      />

      {message && (
        <Notice tone={message.tone === 'error' ? 'loi' : 'dat'}>
          {message.text}
          {message.link && (
            <>
              {' '}
              <a href={message.link.href}>{message.link.text}</a>
            </>
          )}
        </Notice>
      )}
      <FormActions>
        <Button variant="phu" disabled={busy} onClick={() => void save(false)}>
          {busy ? 'Đang xử lý…' : 'Lưu nháp'}
        </Button>
        <Button disabled={busy} onClick={() => void save(true)}>
          Lưu và gửi xác nhận
        </Button>
        <ButtonLink variant="chu" href={href(`du-an/${projectId}/nhat-ky`)}>
          Về danh sách
        </ButtonLink>
      </FormActions>
    </form>
  );
}

/** Đính chính nhật ký đã xác nhận: không sửa đè, tạo bản mới có lý do, phải xác nhận lại (docs/41 mục 2). Cần có mạng. */
export function DiaryCorrectionPage({ id }: { id: string }) {
  const original = useLoad(() => api.get<DiaryDetail>(`/nhat-ky/${id}`), [id]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Nhật ký', href: href(`nhat-ky/${id}`) }, { label: 'Đính chính' }]} />
      <PageHeader title="Đính chính nhật ký đã xác nhận" />
      <Status state={original}>{(d) => <CorrectionForm original={d} />}</Status>
    </section>
  );
}

function CorrectionForm({ original }: { original: DiaryDetail }) {
  const [value, setValue] = useState<EditorValue>(() => ({ ngay: original.date.slice(0, 10), ca: original.shiftCode ?? original.shift, noiDung: contentFromDiary(original) }));
  const [reason, setReason] = useState('');
  // Một khóa cho cả lần lập bản đính chính này: bấm gửi lại không tạo hai bản.
  const [syncKey] = useState(newSyncKey);
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <Notice passive>Bản đã xác nhận được giữ nguyên. Bản đính chính là bản mới, phải được xác nhận lại; khi được xác nhận thì khối lượng lũy kế tính theo bản mới.</Notice>
      <Card title="Đính chính">
        <TextArea label="Lý do đính chính" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Card>
      <DiaryEditor projectId={original.projectId} value={value} onChange={setValue} lockDay />
      <FormActions>
        <ActionButton
          action={async () => {
            if (!reason.trim()) throw new Error('Cần ghi lý do đính chính.');
            if (pendingAiCount(value.noiDung) > 0) throw new Error('Còn dòng có nhãn "AI đề xuất" chưa được bạn chấp nhận, sửa hoặc bỏ.');
            return api.post<{ id: string }>(`/nhat-ky/${original.id}/dinh-chinh`, { khoaDongBo: syncKey, lyDo: reason.trim(), ...toPayload(value.noiDung) });
          }}
          onDone={(created) => goTo(`nhat-ky/${(created as { id: string }).id}`)}
        >
          Gửi bản đính chính
        </ActionButton>
        <ButtonLink variant="chu" href={href(`nhat-ky/${original.id}`)}>
          Hủy
        </ButtonLink>
      </FormActions>
    </form>
  );
}

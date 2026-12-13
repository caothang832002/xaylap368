// M20-3 (docs/53 mục 6.1): giao việc — trang riêng để dùng được trên điện thoại rộng 390px.
// Việc không gắn dự án thì không đính kèm tệp (tệp bắt buộc thuộc một dự án).
// M30-13 (docs/63 mục 4.9, 6.8): giao bằng lời nói — nói (micro của trình duyệt) hoặc gõ một câu, máy chủ soạn bản nháp điền sẵn
// các ô; ô do AI điền có viền nét đứt và nhãn "AI điền"; chỗ mơ hồ hiện dưới ô kèm danh sách chọn. Chỉ khi người giao bấm "Giao việc"
// mới tạo việc (kèm aiDeXuatId). Rời trang mà không giao → bản nháp ghi "bỏ qua". Trợ lý mở trang này bằng `?deXuat=<mã>`.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, CheckInput, DateInput, FormActions, FormSection, Notice, PageHeader, SelectInput, TextArea, TextInput } from '../components/ui';
import { href } from '../router';
import { EvidenceBanner, readEvidencePrefill } from '../chat/evidence-prefill';
import { TASK_PRIORITY_LABELS, assignPreset, type WorkDetail, type WorkPerson } from '../work/model';
import { PersonSearch } from '../work/PersonSearch';
import { workLinkFromTask } from '../schedule/cost-center-model';
import { TaskPrefillNotice, useTaskPrefill } from '../schedule/task-prefill';
import { OverloadDialog } from '../work/OverloadDialog';
import { levelHintText, minutesFromHours, overloadFromError, type LevelHint, type OverloadWarning } from '../work/workload';
import { appendSpoken, VoiceButton } from '../diary/voice';
import { AI_FILLED_LABEL, applyDraft, asWorkPerson, draftIdFromHash, type DraftFieldName, type DraftResponse, type TaskDraft, type VoiceConfig } from '../work/voice-task';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

export function WorkAssignPage() {
  const parsed = assignPreset(window.location.hash);
  // M12-9b: "Giao việc" từ nút Lập nhanh của công việc tiến độ — gắn liên kết CONG_VIEC_TIEN_DO (không đè liên kết có sẵn trên đường dẫn).
  const taskPrefill = useTaskPrefill('GIAO_VIEC', parsed.duAnId, !parsed.lienKet);
  const preset = taskPrefill && !parsed.lienKet ? { ...parsed, lienKet: workLinkFromTask(taskPrefill) } : parsed;
  const [evidencePrefill] = useState(() => readEvidencePrefill('CONG_VIEC', preset.duAnId));
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const [title, setTitle] = useState(preset.tieuDe ?? (preset.lienKet ? preset.lienKet.nhan : (evidencePrefill?.tieuDe ?? '')));
  const [description, setDescription] = useState(evidencePrefill?.noiDung ?? '');
  const [assignee, setAssignee] = useState<WorkPerson | null>(null);
  const [helpers, setHelpers] = useState<WorkPerson[]>([]);
  const [watchers, setWatchers] = useState<WorkPerson[]>([]);
  const [due, setDue] = useState(preset.han ?? '');
  const [priority, setPriority] = useState('BINH_THUONG');
  const [projectId, setProjectId] = useState(preset.duAnId ?? evidencePrefill?.duAnId ?? '');
  const [lines, setLines] = useState<string[]>(['']);
  const [files, setFiles] = useState<File[]>([]);
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const me = useLoad(() => api.get<{ id: string }>('/toi'), []);
  // M30-7 (docs/63 mục 4.4, 6.3): giờ ước tính, mức tải của người nhận (chỉ mức, không có danh sách việc), hộp thoại cảnh báo quá tải.
  const [hours, setHours] = useState('');
  const [overload, setOverload] = useState<OverloadWarning[] | null>(null);
  const [levelHint, setLevelHint] = useState<LevelHint | null>(null);
  const estimate = minutesFromHours(hours);
  // M30-13: giao bằng lời nói.
  const voiceConfig = useLoad(() => api.get<VoiceConfig>('/cau-hinh/giao-viec-giong-noi').catch(() => null), []);
  const [spoken, setSpoken] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [aiFields, setAiFields] = useState<DraftFieldName[]>([]);
  const [unclear, setUnclear] = useState<TaskDraft['moHo']>([]);
  const pendingDraft = useRef<string | null>(null);
  const dismiss = (id: string | null) => {
    if (id) void api.post(`/cong-viec/soan-tu-loi-noi/${id}/bo-qua`, {}).catch(() => undefined);
  };
  // GY-0002: người giao tự sửa ô thì bỏ cả nhãn "AI điền" lẫn ghi chú mơ hồ của ô đó (ví dụ "Chưa rõ hạn." khi câu nói không có ngày) —
  // trước đây ghi chú vẫn nằm dưới ô Hạn sau khi đã chọn ngày bằng tay, trông như chưa chọn được.
  const touch = (name: DraftFieldName) => {
    setAiFields((rows) => rows.filter((row) => row !== name));
    setUnclear((rows) => rows.filter((row) => row.truong !== name));
  };
  const applyResponse = (res: DraftResponse) => {
    if (pendingDraft.current && pendingDraft.current !== res.deXuatId) dismiss(pendingDraft.current);
    pendingDraft.current = res.deXuatId;
    setDraftId(res.deXuatId);
    const applied = applyDraft(res.banNhap);
    if (applied.title !== null) setTitle(applied.title);
    if (applied.assignee) setAssignee(applied.assignee);
    if (applied.due !== null) setDue(applied.due);
    if (applied.priority !== null) setPriority(applied.priority);
    if (applied.projectId !== null) setProjectId(applied.projectId);
    if (applied.helpers) setHelpers(applied.helpers.filter((p) => p.id !== applied.assignee?.id));
    if (applied.lines) setLines(applied.lines);
    setAiFields(applied.aiFields);
    setUnclear(res.banNhap.moHo);
  };
  useEffect(() => {
    const fromAssistant = draftIdFromHash(window.location.hash);
    if (fromAssistant) {
      api.get<DraftResponse & { daXemLai: boolean }>(`/cong-viec/soan-tu-loi-noi/${fromAssistant}`)
        .then((res) => {
          if (res.daXemLai) setError('Bản nháp giao việc này đã được dùng hoặc đã bỏ qua.');
          else {
            setSpoken(res.cauNoi);
            applyResponse(res);
          }
        })
        .catch((e) => setError(errorText(e)));
    }
    return () => dismiss(pendingDraft.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const fillFromSpeech = async () => {
    if (spoken.trim().length < 2) {
      setError('Nói hoặc gõ câu giao việc trước.');
      return;
    }
    setError(null);
    setDrafting(true);
    try {
      applyResponse(await api.post<DraftResponse>('/cong-viec/soan-tu-loi-noi', { cauNoi: spoken.trim(), duAnId: projectId || undefined }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setDrafting(false);
    }
  };
  const isAi = (name: DraftFieldName) => aiFields.includes(name);
  const unclearOf = (name: DraftFieldName) => unclear.filter((row) => row.truong === name);
  useEffect(() => {
    setLevelHint(null);
    if (!assignee || !due || me.data?.id === assignee.id || estimate === undefined) return;
    let cancelled = false;
    const params = new URLSearchParams({ nguoiId: assignee.id, han: due, ...(estimate ? { gioUocTinhPhut: String(estimate) } : {}) });
    api.get<LevelHint>(`/cong-viec/khoi-luong/muc-tai?${params.toString()}`).then((hint) => !cancelled && setLevelHint(hint)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [assignee, due, estimate, me.data?.id]);
  const hintText = levelHintText(levelHint);

  const exclude = [assignee?.id, ...helpers.map((p) => p.id), ...watchers.map((p) => p.id)].filter((id): id is string => Boolean(id));
  const pick = (person: WorkPerson, role: 'lam' | 'phoi' | 'theo') => {
    if (role === 'lam') {
      touch('nguoiThucHien');
      setUnclear((rows) => rows.filter((row) => row.truong !== 'nguoiThucHien'));
      setAssignee(person);
      setHelpers((rows) => rows.filter((row) => row.id !== person.id));
      setWatchers((rows) => rows.filter((row) => row.id !== person.id));
      return;
    }
    if (assignee?.id === person.id) return;
    if (role === 'phoi') {
      touch('phoiHop');
      setWatchers((rows) => rows.filter((row) => row.id !== person.id));
      setHelpers((rows) => (rows.some((row) => row.id === person.id) ? rows : [...rows, person]));
    } else {
      setHelpers((rows) => rows.filter((row) => row.id !== person.id));
      setWatchers((rows) => (rows.some((row) => row.id === person.id) ? rows : [...rows, person]));
    }
  };

  const submit = async (xacNhanQuaTai = false) => {
    setError(null);
    if (estimate === undefined) {
      setError('Giờ ước tính phải là số giờ lớn hơn 0 (ví dụ 2 hoặc 1,5).');
      return;
    }
    if (!title.trim()) {
      setError('Phải ghi tiêu đề.');
      return;
    }
    if (!assignee) {
      setError('Phải chọn người thực hiện.');
      return;
    }
    if (!due) {
      setError('Phải chọn hạn.');
      return;
    }
    if (!projectId && files.length > 0) {
      setError('Việc không gắn dự án thì chưa đính kèm tệp được.');
      return;
    }
    setBusy(true);
    try {
      const self = me.data?.id === assignee.id;
      const created = await api.post<WorkDetail>('/cong-viec', {
        tieuDe: title.trim(),
        moTa: description.trim() || undefined,
        nguoiThucHienId: assignee.id,
        duAnId: projectId || undefined,
        viecChaId: preset.viecChaId ?? undefined,
        uuTien: priority,
        han: due,
        riengTu: priv,
        phoiHop: helpers.map((p) => p.id),
        theoDoi: watchers.map((p) => p.id),
        danhMuc: lines.map((line) => line.trim()).filter(Boolean).map((noiDung) => ({ noiDung })),
        lienKet: preset.lienKet ? [preset.lienKet] : undefined,
        nguon: preset.lienKet ? 'DOI_TUONG' : undefined,
        canDuyetKetQua: self ? false : undefined,
        gioUocTinhPhut: estimate ?? undefined,
        xacNhanQuaTai: xacNhanQuaTai || undefined,
        aiDeXuatId: draftId ?? undefined,
      });
      pendingDraft.current = null;
      setOverload(null);
      setCreatedId(created.id);
      // M22-1 (docs/55 mục 4.1): việc giao từ trung tâm điều hành — ghi "đã giao việc" kèm mã việc. Việc đã tạo; lỗi ghi trạng thái không chặn.
      if (preset.dieuHanh) {
        await api.put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: preset.dieuHanh, trangThai: 'DA_GIAO_VIEC', viecId: created.id }).catch(() => undefined);
      }
      const event = [...created.suKien].reverse().find((row) => row.loai === 'GIAO');
      if (projectId && event && files.length > 0) {
        try {
          for (const file of files) {
            const form = new FormData();
            form.set('tep', file);
            form.set('doiTuong', 'WorkTaskEvent');
            form.set('doiTuongId', event.id);
            await api.upload('/tep', form);
          }
        } catch (e) {
          setError(`${errorText(e)} Việc đã được giao.`);
          return;
        }
      }
      window.location.hash = href(`cong-viec/${created.id}`);
    } catch (e) {
      const warnings = overloadFromError(e);
      if (warnings) setOverload(warnings);
      else {
        setOverload(null);
        setError(errorText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Giao việc' }]} />
      <PageHeader title="Giao việc" />
      <EvidenceBanner prefill={evidencePrefill} />
      {taskPrefill ? <TaskPrefillNotice prefill={taskPrefill} what="Việc giao sẽ gắn với công việc tiến độ này; tiêu đề, người làm, hạn bạn vẫn sửa được." /> : preset.lienKet && <Notice passive title="Gắn với đối tượng">{preset.lienKet.nhan}</Notice>}
      {preset.viecChaId && (
        <Notice passive>
          Đây là việc con. <a href={href(`cong-viec/${preset.viecChaId}`)}>Mở việc cha</a>
        </Notice>
      )}
      {error && <Notice tone="loi">{error}{createdId && <> <a href={href(`cong-viec/${createdId}`)}>Mở việc đã giao</a></>}</Notice>}
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {voiceConfig.data?.khaDung && (
          <FormSection title="Giao bằng lời nói">
            <div className="ui-dong-lap">
              <TextArea
                label="Câu giao việc"
                value={spoken}
                onChange={(e) => setSpoken(e.target.value)}
                hint='Ví dụ: "Giao anh Nam lập báo cáo tuần trước thứ sáu, gấp". Phần mềm chỉ điền sẵn các ô, anh/chị kiểm tra rồi bấm "Giao việc".'
              />
              <div className="ui-thanh">
                {voiceConfig.data.batNutMicro && <VoiceButton label="Nói" onText={(text) => setSpoken((current) => appendSpoken(current, text))} />}
                <Button type="button" variant="phu" disabled={drafting} onClick={() => void fillFromSpeech()}>{drafting ? 'Đang điền…' : 'Điền sẵn từ câu nói'}</Button>
              </div>
              {voiceConfig.data.batNutMicro && <p className="ui-chu-phu">{voiceConfig.data.ghiChuNhanDang}</p>}
            </div>
          </FormSection>
        )}
        <FormSection title="Nội dung">
          <AiMark on={isAi('tieuDe')} unclear={unclearOf('tieuDe')}>
            <TextInput label="Tiêu đề" value={title} onChange={(e) => { touch('tieuDe'); setTitle(e.target.value); }} required />
          </AiMark>
          <TextArea label="Mô tả" value={description} onChange={(e) => setDescription(e.target.value)} />
          <AiMark on={isAi('han')} unclear={unclearOf('han')}>
            <DateInput label="Hạn" value={due} onChange={(e) => { touch('han'); setDue(e.target.value); }} required />
          </AiMark>
          <TextInput label="Giờ ước tính" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} hint="Số giờ làm (ví dụ 4 hoặc 1,5); để trống nếu chưa ước tính." error={estimate === undefined ? 'Phải là số giờ lớn hơn 0.' : undefined} />
          <AiMark on={isAi('uuTien')}>
            <SelectInput label="Mức ưu tiên" value={priority} onChange={(e) => { touch('uuTien'); setPriority(e.target.value); }}>
              {Object.entries(TASK_PRIORITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
            </SelectInput>
          </AiMark>
          <AiMark on={isAi('duAn')} unclear={unclearOf('duAn')}>
          <SelectInput label="Dự án" value={projectId} onChange={(e) => { touch('duAn'); setProjectId(e.target.value); }}>
            <option value="">Không gắn dự án</option>
            {preset.duAnId && !(projects.data ?? []).some((p) => p.id === preset.duAnId) && <option value={preset.duAnId}>Dự án đã gắn</option>}
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </SelectInput>
          </AiMark>
          <CheckInput checked={priv} onChange={(e) => setPriv(e.target.checked)}>Việc riêng tư</CheckInput>
        </FormSection>
        <FormSection title="Người">
          <div className="ui-dong-lap">
            <AiMark on={isAi('nguoiThucHien')} unclear={unclearOf('nguoiThucHien')} onChoose={(person) => pick(asWorkPerson(person), 'lam')}>
              <p>Người thực hiện: <strong>{assignee?.hoTen ?? 'Chưa chọn'}</strong></p>
            </AiMark>
            {hintText && <Notice tone={hintText.tone} passive>{hintText.text}</Notice>}
            <AiMark on={isAi('phoiHop')} unclear={unclearOf('phoiHop')} onChoose={(person) => pick(asWorkPerson(person), 'phoi')}>
              <Chosen title="Phối hợp" rows={helpers} onRemove={(id) => { touch('phoiHop'); setHelpers((rows) => rows.filter((row) => row.id !== id)); }} />
            </AiMark>
            <Chosen title="Theo dõi" rows={watchers} onRemove={(id) => setWatchers((rows) => rows.filter((row) => row.id !== id))} />
            <PersonSearch
              duAnId={projectId || null}
              exclude={exclude}
              actions={[
                { label: 'Làm', onPick: (person) => pick(person, 'lam') },
                { label: 'Phối hợp', onPick: (person) => pick(person, 'phoi') },
                { label: 'Theo dõi', onPick: (person) => pick(person, 'theo') },
              ]}
            />
          </div>
        </FormSection>
        <FormSection title="Danh mục kiểm và tệp">
          <div className="ui-dong-lap">
            {isAi('danhMuc') && <p className="gv-ai-nhan">{AI_FILLED_LABEL}</p>}
            {lines.map((line, index) => (
              <div className="ui-thanh" key={index}>
                <TextInput label={`Mục kiểm ${index + 1}`} value={line} onChange={(e) => { touch('danhMuc'); setLines(lines.map((row, i) => (i === index ? e.target.value : row))); }} />
                {lines.length > 1 && <Button type="button" variant="chu" onClick={() => setLines(lines.filter((_, i) => i !== index))}>Bỏ</Button>}
              </div>
            ))}
            <Button type="button" variant="phu" onClick={() => setLines([...lines, ''])}>Thêm mục kiểm</Button>
            {projectId ? (
              <label className="ui-o">
                <span className="ui-o-nhan">Tệp đính kèm</span>
                <input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
              </label>
            ) : (
              <p className="ui-chu-phu">Việc không gắn dự án thì chưa đính kèm tệp được.</p>
            )}
          </div>
        </FormSection>
        <FormActions>
          <Button type="submit" disabled={busy}>{busy ? 'Đang giao…' : 'Giao việc'}</Button>
          <ButtonLink variant="phu" href={href('cong-viec')}>Quay lại</ButtonLink>
        </FormActions>
      </form>
      <OverloadDialog warnings={overload} busy={busy} onConfirm={() => void submit(true)} onClose={() => setOverload(null)} />
    </section>
  );
}

/** Ô do AI điền: viền nét đứt và nhãn "AI điền — kiểm tra lại"; chỗ mơ hồ hiện ngay dưới ô (kèm danh sách chọn người nếu có). */
function AiMark({ on, unclear = [], onChoose, children }: { on: boolean; unclear?: TaskDraft['moHo']; onChoose?: (person: { id: string; hoTen: string }) => void; children: ReactNode }) {
  return (
    <div className={on ? 'gv-ai-dien' : undefined}>
      {children}
      {on && <p className="gv-ai-nhan">{AI_FILLED_LABEL}</p>}
      {unclear.map((row, index) => (
        <Notice key={index} tone="cho" passive>
          {row.ghiChu}
          {row.luaChon && onChoose && (
            <span className="ui-thanh">
              {row.luaChon.map((person) => (
                <Button key={person.id} type="button" small variant="phu" onClick={() => onChoose(person)}>
                  Chọn {person.hoTen}{person.tenDonVi ? ` (${person.tenDonVi})` : ''}
                </Button>
              ))}
            </span>
          )}
        </Notice>
      ))}
    </div>
  );
}

function Chosen({ title, rows, onRemove }: { title: string; rows: WorkPerson[]; onRemove: (id: string) => void }) {
  if (rows.length === 0) return <p className="ui-chu-phu">{title}: chưa chọn.</p>;
  return (
    <div>
      <p>{title}</p>
      <ul className="ui-ds-the">
        {rows.map((row) => (
          <li key={row.id} className="ui-the ui-the-gon">
            <div className="ui-thanh">
              <span>{row.hoTen}</span>
              <Button type="button" variant="chu" onClick={() => onRemove(row.id)}>Bỏ</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

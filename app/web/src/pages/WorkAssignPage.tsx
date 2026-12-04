// M20-3 (docs/53 mục 6.1): giao việc — trang riêng để dùng được trên điện thoại rộng 390px.
// Việc không gắn dự án thì không đính kèm tệp (tệp bắt buộc thuộc một dự án).
import { useState } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, CheckInput, DateInput, FormActions, FormSection, Notice, PageHeader, SelectInput, TextArea, TextInput } from '../components/ui';
import { href } from '../router';
import { EvidenceBanner, readEvidencePrefill } from '../chat/evidence-prefill';
import { TASK_PRIORITY_LABELS, assignPreset, type WorkDetail, type WorkPerson } from '../work/model';
import { PersonSearch } from '../work/PersonSearch';
import { workLinkFromTask } from '../schedule/cost-center-model';
import { TaskPrefillNotice, useTaskPrefill } from '../schedule/task-prefill';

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

  const exclude = [assignee?.id, ...helpers.map((p) => p.id), ...watchers.map((p) => p.id)].filter((id): id is string => Boolean(id));
  const pick = (person: WorkPerson, role: 'lam' | 'phoi' | 'theo') => {
    if (role === 'lam') {
      setAssignee(person);
      setHelpers((rows) => rows.filter((row) => row.id !== person.id));
      setWatchers((rows) => rows.filter((row) => row.id !== person.id));
      return;
    }
    if (assignee?.id === person.id) return;
    if (role === 'phoi') {
      setWatchers((rows) => rows.filter((row) => row.id !== person.id));
      setHelpers((rows) => (rows.some((row) => row.id === person.id) ? rows : [...rows, person]));
    } else {
      setHelpers((rows) => rows.filter((row) => row.id !== person.id));
      setWatchers((rows) => (rows.some((row) => row.id === person.id) ? rows : [...rows, person]));
    }
  };

  const submit = async () => {
    setError(null);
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
      });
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
      setError(errorText(e));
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
        <FormSection title="Nội dung">
          <TextInput label="Tiêu đề" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <TextArea label="Mô tả" value={description} onChange={(e) => setDescription(e.target.value)} />
          <DateInput label="Hạn" value={due} onChange={(e) => setDue(e.target.value)} required />
          <SelectInput label="Mức ưu tiên" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {Object.entries(TASK_PRIORITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
          </SelectInput>
          <SelectInput label="Dự án" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Không gắn dự án</option>
            {preset.duAnId && !(projects.data ?? []).some((p) => p.id === preset.duAnId) && <option value={preset.duAnId}>Dự án đã gắn</option>}
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </SelectInput>
          <CheckInput checked={priv} onChange={(e) => setPriv(e.target.checked)}>Việc riêng tư</CheckInput>
        </FormSection>
        <FormSection title="Người">
          <div className="ui-dong-lap">
            <p>Người thực hiện: <strong>{assignee?.hoTen ?? 'Chưa chọn'}</strong></p>
            <Chosen title="Phối hợp" rows={helpers} onRemove={(id) => setHelpers((rows) => rows.filter((row) => row.id !== id))} />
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
            {lines.map((line, index) => (
              <div className="ui-thanh" key={index}>
                <TextInput label={`Mục kiểm ${index + 1}`} value={line} onChange={(e) => setLines(lines.map((row, i) => (i === index ? e.target.value : row)))} />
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
    </section>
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

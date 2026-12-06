// M30-10 (docs/63 mục 6.6): lập và sửa cuộc họp — người dự, lặp, cảnh báo trùng ngay dưới ô người dự.
// Cảnh báo không chặn lưu. Máy chủ vẫn là nơi quyết định quyền và lịch trùng.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, CheckInput, DateInput, FormActions, FormSection, Notice, PageHeader, SelectInput, TextArea, TextInput } from '../components/ui';
import { href } from '../router';
import { LINK_TYPE_LABELS, type WorkPerson } from '../work/model';
import { PersonSearch } from '../work/PersonSearch';
import {
  PRIVACY_LABELS,
  SERIES_RULE_LABELS,
  WEEKDAY_LABELS,
  createdMeetingId,
  emptyMeetingForm,
  formFromMeeting,
  hashParam,
  isBusy,
  meetingBody,
  warnBody,
  type MeetingFormState,
  type MeetingView,
  type PersonWarning,
} from '../work/meeting';
// M30-12 (docs/63 mục 6.5): bấm ô giờ trống trên Lịch → điền sẵn giờ bắt đầu và kết thúc.
import { hashDateTime } from '../work/calendar';

interface KindOption {
  ma: string;
  ten: string;
}

interface Named {
  id: string;
  name: string;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

interface WarnView {
  canhBao: PersonWarning[];
  canhBaoDuAn: PersonWarning[];
}

function draftKey(): string {
  return `nd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function MeetingFormPage({ id }: { id: string | null }) {
  const meeting = useLoad(() => (id ? api.get<MeetingView>(`/cuoc-hop/${id}`) : Promise.resolve(null)), [id]);
  const me = useLoad(() => api.get<{ id: string; hoTen?: string }>('/toi'), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const units = useLoad(() => api.get<Named[]>('/don-vi').catch(() => [] as Named[]), []);
  const config = useLoad(() => api.get<{ loai: KindOption[] }>('/cuoc-hop/cau-hinh').catch(() => ({ loai: [] as KindOption[] })), []);
  const [form, setForm] = useState<MeetingFormState | null>(() => (id ? null : { ...emptyMeetingForm({ duAnId: hashParam(window.location.hash, 'duAnId') ?? '' }), batDau: hashDateTime(window.location.hash, 'batDau'), ketThuc: hashDateTime(window.location.hash, 'ketThuc') }));
  const [warnings, setWarnings] = useState<WarnView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [externalName, setExternalName] = useState('');
  const [externalOrg, setExternalOrg] = useState('');
  const [externalRequired, setExternalRequired] = useState(true);

  useEffect(() => {
    if (!id || !meeting.data || isBusy(meeting.data)) return;
    setForm((current) => current ?? formFromMeeting(meeting.data as MeetingView));
  }, [id, meeting.data]);

  useEffect(() => {
    if (id || !me.data) return;
    setForm((current) => {
      if (!current || current.chuTriId) return current;
      return { ...current, chuTriId: me.data!.id, chuTriTen: me.data!.hoTen ?? '' };
    });
  }, [id, me.data]);

  useEffect(() => {
    if (!form) return;
    const prepared = warnBody(form, id);
    if ('error' in prepared) {
      setWarnings(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .post<WarnView>('/cuoc-hop/canh-bao', prepared.body)
        .then((data) => {
          if (!cancelled) setWarnings(data);
        })
        .catch(() => {
          if (!cancelled) setWarnings(null);
        });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [form, id]);

  if (id && meeting.loading && !form) return <p className="ui-chu-phu">Đang tải cuộc họp…</p>;
  if (id && meeting.error) return <Notice tone="loi">{meeting.error}</Notice>;
  if (id && meeting.data && (isBusy(meeting.data) || meeting.data.trangThai !== 'DU_KIEN')) {
    return <Notice tone="cho">Cuộc họp này không còn sửa được.</Notice>;
  }
  if (!form) return null;
  const locked = Boolean(id && me.data && me.data.id !== meeting.data?.chuTriId && me.data.id !== meeting.data?.thuKyId);
  const kinds = config.data?.loai ?? [];
  const patch = (change: Partial<MeetingFormState>) => setForm((current) => (current ? { ...current, ...change } : current));
  const taken = form.nguoiDu.filter((row) => !row.ngoai).map((row) => row.nguoiDungId);

  function addPerson(person: WorkPerson, required: boolean) {
    setForm((current) => {
      if (!current || current.nguoiDu.some((row) => row.nguoiDungId === person.id)) return current;
      return {
        ...current,
        nguoiDu: [...current.nguoiDu, { key: draftKey(), nguoiDungId: person.id, hoTen: person.hoTen, donVi: '', batBuoc: required, ngoai: false }],
      };
    });
  }

  async function save() {
    if (!form) return;
    const prepared = meetingBody(form, id ? 'sua' : 'tao');
    if ('error' in prepared) {
      setError(prepared.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (id) {
        await api.put(`/cuoc-hop/${id}`, prepared.body);
        window.location.hash = href(`cuoc-hop/${id}`);
      } else {
        const created = await api.post<unknown>('/cuoc-hop', prepared.body);
        const next = createdMeetingId(created);
        window.location.hash = href(next ? `cuoc-hop/${next}` : 'cuoc-hop');
      }
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  const warningRows = [...(warnings?.canhBao ?? []), ...(warnings?.canhBaoDuAn ?? [])];

  return (
    <section>
      <Breadcrumb items={[{ label: 'Cuộc họp', href: href('cuoc-hop') }, { label: id ? 'Sửa cuộc họp' : 'Lập cuộc họp' }]} />
      <PageHeader title={id ? 'Sửa cuộc họp' : 'Lập cuộc họp'}>Giờ trên biểu mẫu là giờ Việt Nam. Cảnh báo trùng lịch không chặn lưu.</PageHeader>
      {id && meeting.data?.mauId && (
        <Notice tone="tin" passive>
          {meeting.data.suaRieng ? 'Buổi này đã được sửa riêng khỏi chuỗi.' : 'Buổi này thuộc chuỗi họp. Sửa buổi này không đổi các buổi khác.'}
        </Notice>
      )}
      {locked && <Notice tone="cho">Chỉ chủ trì hoặc thư ký mới sửa được cuộc họp này.</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      <FormSection title="Nội dung">
        <TextInput label="Tiêu đề" required value={form.tieuDe} onChange={(event) => patch({ tieuDe: event.target.value })} />
        <SelectInput label="Loại cuộc họp" required value={form.loai} onChange={(event) => patch({ loai: event.target.value })}>
          <option value="">Chọn loại</option>
          {kinds.map((item) => (
            <option key={item.ma} value={item.ma}>
              {item.ten}
            </option>
          ))}
          {form.loai && !kinds.some((item) => item.ma === form.loai) && <option value={form.loai}>{form.loai}</option>}
        </SelectInput>
        <TextInput label="Bắt đầu" required type="datetime-local" hint="Giờ Việt Nam" value={form.batDau} onChange={(event) => patch({ batDau: event.target.value })} />
        <TextInput label="Kết thúc" required type="datetime-local" hint="Giờ Việt Nam" value={form.ketThuc} onChange={(event) => patch({ ketThuc: event.target.value })} />
        <TextInput label="Địa điểm" value={form.diaDiem} onChange={(event) => patch({ diaDiem: event.target.value })} />
        <CheckInput checked={form.trucTuyen} onChange={(event) => patch({ trucTuyen: event.target.checked, duongDanNgoai: event.target.checked ? form.duongDanNgoai : '' })}>
          Họp trực tuyến
        </CheckInput>
        {form.trucTuyen && (
          <TextInput label="Đường dẫn họp" hint="Liên kết ngoài, phần mềm không kiểm soát" value={form.duongDanNgoai} onChange={(event) => patch({ duongDanNgoai: event.target.value })} />
        )}
        <SelectInput label="Dự án" value={form.duAnId} onChange={(event) => patch({ duAnId: event.target.value })}>
          <option value="">Không gắn dự án</option>
          {(projects.data ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.code} — {project.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Đơn vị" value={form.donViId} onChange={(event) => patch({ donViId: event.target.value })}>
          <option value="">Không gắn đơn vị</option>
          {(units.data ?? []).map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Độ riêng tư" value={form.doRiengTu} onChange={(event) => patch({ doRiengTu: event.target.value === 'HAN_CHE' ? 'HAN_CHE' : 'THUONG' })}>
          {Object.entries(PRIVACY_LABELS).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </SelectInput>
      </FormSection>
      <FormSection title="Chủ trì và thư ký">
        <p className="ui-chu-phu">Chủ trì: {form.chuTriTen || '—'}. Thư ký: {form.thuKyTen || '—'}.</p>
        <PersonSearch
          duAnId={form.duAnId || null}
          actions={[
            { label: 'Chọn chủ trì', onPick: (person) => patch({ chuTriId: person.id, chuTriTen: person.hoTen }) },
            { label: 'Chọn thư ký', onPick: (person) => patch({ thuKyId: person.id, thuKyTen: person.hoTen }) },
          ]}
        />
        {form.thuKyId && (
          <Button variant="phu" onClick={() => patch({ thuKyId: '', thuKyTen: '' })}>
            Bỏ thư ký
          </Button>
        )}
      </FormSection>
      <FormSection title="Người dự">
        <PersonSearch duAnId={form.duAnId || null} exclude={taken} actions={[{ label: 'Thêm vào người dự', onPick: (person) => addPerson(person, true) }]} />
        <TextInput label="Họ tên người ngoài" value={externalName} onChange={(event) => setExternalName(event.target.value)} />
        <TextInput label="Đơn vị người ngoài" value={externalOrg} onChange={(event) => setExternalOrg(event.target.value)} />
        <CheckInput checked={externalRequired} onChange={(event) => setExternalRequired(event.target.checked)}>
          Người ngoài bắt buộc dự
        </CheckInput>
        <Button
          variant="phu"
          onClick={() => {
            const hoTen = externalName.trim();
            if (!hoTen) {
              setError('Người ngoài phải có họ tên.');
              return;
            }
            setForm((current) =>
              current
                ? { ...current, nguoiDu: [...current.nguoiDu, { key: draftKey(), nguoiDungId: '', hoTen, donVi: externalOrg.trim(), batBuoc: externalRequired, ngoai: true }] }
                : current,
            );
            setExternalName('');
            setExternalOrg('');
            setError(null);
          }}
        >
          Thêm người ngoài
        </Button>
        <ul className="ui-ds-the" aria-label="Người dự đã chọn">
          {form.nguoiDu.map((row) => (
            <li key={row.key} className="ui-the ui-the-gon">
              <span className="ui-the-gon-dau">
                <strong>{row.hoTen || '—'}</strong>
                <span className="ui-chu-phu">{row.ngoai ? `Người ngoài${row.donVi ? ` · ${row.donVi}` : ''}` : 'Trong công ty'}</span>
              </span>
              <CheckInput
                checked={row.batBuoc}
                onChange={(event) =>
                  setForm((current) =>
                    current ? { ...current, nguoiDu: current.nguoiDu.map((item) => (item.key === row.key ? { ...item, batBuoc: event.target.checked } : item)) } : current,
                  )
                }
              >
                Bắt buộc
              </CheckInput>
              <Button variant="nguy-hiem" onClick={() => setForm((current) => (current ? { ...current, nguoiDu: current.nguoiDu.filter((item) => item.key !== row.key) } : current))}>
                Bỏ
              </Button>
            </li>
          ))}
        </ul>
        {form.nguoiDu.length === 0 && <p className="ui-chu-phu">Chưa chọn người dự.</p>}
        {warningRows.length > 0 && (
          <ul className="ui-canh-bao" aria-label="Cảnh báo trùng lịch">
            {warningRows.map((row) => (
              <li key={`${row.nguoiDungId}:${row.noiDung}`}>
                {row.hoTen}: {row.noiDung}
              </li>
            ))}
          </ul>
        )}
        <p className="ui-chu-phu">Cảnh báo trùng lịch hoặc nghỉ hiện ngay tại đây và không chặn lưu.</p>
      </FormSection>
      <FormSection title="Chương trình và đối tượng gắn">
        <TextArea label="Chương trình" rows={4} value={form.chuongTrinh} onChange={(event) => patch({ chuongTrinh: event.target.value })} />
        <LinkEditor form={form} onChange={(lienKet) => patch({ lienKet })} />
      </FormSection>
      {!id && (
        <FormSection title="Lặp lại">
          <CheckInput checked={form.lapLai} onChange={(event) => patch({ lapLai: event.target.checked })}>
            Lặp lại cuộc họp này
          </CheckInput>
          {form.lapLai && (
            <>
              <SelectInput label="Quy luật" value={form.quyLuat} onChange={(event) => patch({ quyLuat: event.target.value === 'HANG_THANG' ? 'HANG_THANG' : 'HANG_TUAN' })}>
                {Object.entries(SERIES_RULE_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </SelectInput>
              {form.quyLuat === 'HANG_TUAN' ? (
                <SelectInput label="Thứ" value={form.thu} onChange={(event) => patch({ thu: event.target.value })}>
                  {Object.entries(WEEKDAY_LABELS).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </SelectInput>
              ) : (
                <>
                  <SelectInput label="Cách tính trong tháng" value={form.cachThang} onChange={(event) => patch({ cachThang: event.target.value === 'THU' ? 'THU' : 'NGAY' })}>
                    <option value="NGAY">Ngày cố định</option>
                    <option value="THU">Thứ N của tháng</option>
                  </SelectInput>
                  {form.cachThang === 'NGAY' ? (
                    <TextInput label="Ngày trong tháng" type="number" min={1} max={31} value={form.ngayTrongThang} onChange={(event) => patch({ ngayTrongThang: event.target.value })} />
                  ) : (
                    <>
                      <SelectInput label="Thứ" value={form.thu} onChange={(event) => patch({ thu: event.target.value })}>
                        {Object.entries(WEEKDAY_LABELS).map(([code, label]) => (
                          <option key={code} value={code}>
                            {label}
                          </option>
                        ))}
                      </SelectInput>
                      <SelectInput label="Tuần thứ" value={form.thuThu} onChange={(event) => patch({ thuThu: event.target.value })}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={String(n)}>
                            Tuần thứ {n}
                          </option>
                        ))}
                      </SelectInput>
                    </>
                  )}
                </>
              )}
              <DateInput label="Từ ngày" required value={form.tuNgay} onChange={(event) => patch({ tuNgay: event.target.value })} />
              <DateInput label="Đến ngày" required hint="Tối đa 12 tháng" value={form.denNgay} onChange={(event) => patch({ denNgay: event.target.value })} />
            </>
          )}
        </FormSection>
      )}
      <FormActions>
        <Button type="button" disabled={busy || locked} onClick={() => void save()}>
          {busy ? 'Đang lưu…' : id ? 'Lưu cuộc họp' : 'Lập cuộc họp'}
        </Button>
        <ButtonLink href={href(id ? `cuoc-hop/${id}` : 'cuoc-hop')} variant="phu">
          Quay lại
        </ButtonLink>
      </FormActions>
    </section>
  );
}

function LinkEditor({ form, onChange }: { form: MeetingFormState; onChange: (rows: MeetingFormState['lienKet']) => void }) {
  const [loai, setLoai] = useState('KHAC');
  const [ma, setMa] = useState('');
  const [nhan, setNhan] = useState('');
  return (
    <div className="ui-dong-lap">
      <div className="ui-luoi-o">
        <SelectInput label="Loại đối tượng" value={loai} onChange={(event) => setLoai(event.target.value)}>
          {Object.entries(LINK_TYPE_LABELS).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Mã đối tượng" value={ma} onChange={(event) => setMa(event.target.value)} />
        <TextInput label="Nhãn liên kết" value={nhan} onChange={(event) => setNhan(event.target.value)} />
      </div>
      <Button
        variant="phu"
        onClick={() => {
          if (!loai || !ma.trim() || !nhan.trim()) return;
          onChange([...form.lienKet, { key: draftKey(), loai, ma: ma.trim(), nhan: nhan.trim() }]);
          setMa('');
          setNhan('');
        }}
      >
        Thêm đối tượng
      </Button>
      <ul className="ui-ds-the" aria-label="Đối tượng gắn">
        {form.lienKet.map((row) => (
          <li key={row.key} className="ui-the ui-the-gon">
            <span>
              {LINK_TYPE_LABELS[row.loai] ?? row.loai}: {row.nhan}
            </span>
            <Button variant="phu" onClick={() => onChange(form.lienKet.filter((item) => item.key !== row.key))}>
              Bỏ
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

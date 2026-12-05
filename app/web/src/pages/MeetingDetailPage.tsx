// M30-10 (docs/63 mục 6.6): chi tiết cuộc họp — phản hồi, ghi có mặt, biên bản, phát hành có xem trước việc.
// Nháp biên bản mất mạng thì lưu trong hàng đợi máy và tự gửi khi có mạng. Phát hành chỉ khi đang có mạng.
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Collapsible, Dialog, FormActions, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { TASK_STATUS_LABELS, type WorkPerson } from '../work/model';
import {
  ATTENDANCE_LABELS,
  MEETING_STATUS_LABELS,
  PRIORITY_LABELS,
  RESPONSE_LABELS,
  formatMeetingWhen,
  isBusy,
  minutesBody,
  minutesFromBody,
  minutesFromVersion,
  newLine,
  seedMinutes,
  type MeetingRow,
  type MeetingView,
  type MinutesFormState,
  type MinutesLineInput,
  type MinutesView,
  type PreviousTasks,
  type PublishPreview,
} from '../work/meeting';
import { OFFLINE_MINUTES_NOTE, meetingMinutesQueue, startMeetingAutoSync, type MeetingMinutesQueue } from '../work/meeting-queue';
import { overloadLines, type OverloadWarning } from '../work/workload';
import { JoinButton, meetingStatusTone, placeOf } from './MeetingBlocks';

interface KindOption {
  ma: string;
  ten: string;
}

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

const RESPONSES = ['THAM_DU', 'KHONG_THAM_DU', 'CHUA_CHAC'] as const;

export function MeetingDetailPage({ id, queue = meetingMinutesQueue }: { id: string; queue?: MeetingMinutesQueue }) {
  const meeting = useLoad(() => api.get<MeetingRow>(`/cuoc-hop/${id}`), [id]);
  return (
    <section>
      <Status state={meeting}>
        {(row) =>
          isBusy(row) ? (
            <Notice tone="cho">Bạn không xem được nội dung cuộc họp này.</Notice>
          ) : (
            <MeetingBody id={id} row={row} queue={queue} onReload={meeting.reload} />
          )
        }
      </Status>
    </section>
  );
}

function MeetingBody({ id, row, queue, onReload }: { id: string; row: MeetingView; queue: MeetingMinutesQueue; onReload: () => void }) {
  const me = useLoad(() => api.get<{ id: string; hoTen?: string }>('/toi'), []);
  const minutes = useLoad(() => api.get<MinutesView>(`/cuoc-hop/${id}/bien-ban`), [id]);
  const previous = useLoad(() => api.get<PreviousTasks>(`/cuoc-hop/${id}/viec-buoi-truoc`).catch(() => null), [id]);
  const people = useLoad(() => api.get<WorkPerson[]>('/cong-viec/nguoi').catch(() => [] as WorkPerson[]), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an').catch(() => [] as ProjectOption[]), []);
  const config = useLoad(() => api.get<{ loai: KindOption[] }>('/cuoc-hop/cau-hinh').catch(() => ({ loai: [] as KindOption[] })), []);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [held, setHeld] = useState<{ id: string; coMat: string; tenNguoiDuThay: string }[] | null>(null);
  const [preview, setPreview] = useState<PublishPreview | null>(null);
  const [minutesForm, setMinutesForm] = useState<MinutesFormState | null>(null);
  const [publisherId, setPublisherId] = useState('');
  const [busy, setBusy] = useState(false);
  const seeded = useRef('');
  const reloadMinutes = useRef(minutes.reload);
  reloadMinutes.current = minutes.reload;

  useEffect(() => {
    if (!me.data?.id) return;
    return startMeetingAutoSync(queue, me.data.id, (outcomes) => {
      if (outcomes.some((item) => item.ketQua === 'DA_GUI' && item.cuocHopId === id)) {
        setNotice('Đã tự động gửi nháp biên bản lưu trong máy lên máy chủ.');
        reloadMinutes.current();
      }
      const failed = outcomes.find((item) => item.ketQua === 'LOI' && item.cuocHopId === id);
      if (failed && failed.ketQua === 'LOI') setError(failed.thongBao);
    });
  }, [me.data?.id, queue, id]);

  useEffect(() => {
    if (!minutes.data || !me.data) return;
    const local = queue.get(me.data.id, id);
    const server = seedMinutes(minutes.data);
    const key = local ? `may:${local.capNhatLuc}` : `sv:${server?.id ?? 'trong'}`;
    if (seeded.current === key) return;
    seeded.current = key;
    setMinutesForm(local ? minutesFromBody(local.than) : minutesFromVersion(server));
  }, [minutes.data, me.data, id, queue]);

  const names = new Map((people.data ?? []).map((person) => [person.id, person.hoTen]));
  for (const attendee of row.nguoiDu) {
    if (attendee.nguoiDungId && attendee.hoTen) names.set(attendee.nguoiDungId, attendee.hoTen);
  }
  const nameOf = (userId: string | null | undefined) => (userId ? names.get(userId) ?? '—' : '—');
  const mine = row.nguoiDu.find((attendee) => attendee.nguoiDungId === me.data?.id);
  const chair = Boolean(me.data && me.data.id === row.chuTriId);
  const secretary = Boolean(me.data && row.thuKyId && me.data.id === row.thuKyId);
  const creator = Boolean(me.data && me.data.id === row.nguoiTaoId);
  const kind = config.data?.loai.find((item) => item.ma === row.loai)?.ten ?? row.loai;
  const local = me.data ? queue.get(me.data.id, id) : null;

  async function respond(phanHoi: (typeof RESPONSES)[number]) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cuoc-hop/${id}/phan-hoi`, { phanHoi, ...(reason.trim() ? { lyDo: reason.trim() } : {}) });
      setNotice('Đã ghi phản hồi.');
      onReload();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function cancelMeeting() {
    if (!cancelReason.trim()) {
      setError('Phải ghi lý do hủy.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cuoc-hop/${id}/huy`, { lyDo: cancelReason.trim() });
      setCancelOpen(false);
      setNotice('Đã hủy cuộc họp.');
      onReload();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function markHeld() {
    if (!held) return;
    if (held.some((item) => item.coMat === 'UY_QUYEN' && !item.tenNguoiDuThay.trim())) {
      setError('Ủy quyền phải ghi tên người dự thay.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cuoc-hop/${id}/da-hop`, {
        nguoiDu: held.map((item) => ({
          id: item.id,
          coMat: item.coMat,
          ...(item.coMat === 'UY_QUYEN' ? { tenNguoiDuThay: item.tenNguoiDuThay.trim() } : {}),
        })),
      });
      setHeld(null);
      setNotice('Đã ghi cuộc họp và có mặt.');
      onReload();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function storeDraft(allowOnline: boolean): Promise<boolean> {
    if (!minutesForm || !me.data) return false;
    const prepared = minutesBody(minutesForm);
    if ('error' in prepared) {
      setError(prepared.error);
      return false;
    }
    if (!allowOnline || navigator.onLine === false) {
      queue.save({ cuocHopId: id, nguoiLapId: me.data.id, than: prepared.body });
      setNotice(OFFLINE_MINUTES_NOTE);
      return false;
    }
    try {
      await api.put(`/cuoc-hop/${id}/bien-ban`, prepared.body);
      queue.remove(me.data.id, id);
      return true;
    } catch (caught) {
      if (!(caught instanceof ApiError) || caught.status === 401) {
        queue.save({ cuocHopId: id, nguoiLapId: me.data.id, than: prepared.body });
        setNotice(OFFLINE_MINUTES_NOTE);
        return false;
      }
      setError(errorText(caught));
      return false;
    }
  }

  async function saveDraft() {
    setBusy(true);
    setError(null);
    const ok = await storeDraft(true);
    if (ok) {
      setNotice('Đã lưu nháp biên bản.');
      minutes.reload();
    }
    setBusy(false);
  }

  async function openPreview() {
    if (navigator.onLine === false) {
      if (minutesForm && me.data) {
        const prepared = minutesBody(minutesForm);
        if ('error' in prepared) {
          setError(prepared.error);
          return;
        }
        queue.save({ cuocHopId: id, nguoiLapId: me.data.id, than: prepared.body });
      }
      setNotice('Phát hành biên bản cần có mạng. Nháp đã lưu trong máy.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ok = await storeDraft(true);
      if (!ok) return;
      setPreview(await api.post<PublishPreview>(`/cuoc-hop/${id}/bien-ban/xem-truoc`));
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmPublish() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cuoc-hop/${id}/bien-ban/phat-hanh`, preview.canhBaoQuaTai.length > 0 ? { xacNhanQuaTai: true } : {});
      setPreview(null);
      setNotice('Đã phát hành biên bản.');
      onReload();
      minutes.reload();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function assignPublisher() {
    if (!publisherId) return;
    setBusy(true);
    setError(null);
    try {
      await api.put(`/cuoc-hop/${id}/nguoi-phat-hanh`, { nguoiDungId: publisherId });
      setNotice('Đã chỉ định người phát hành biên bản.');
      onReload();
      minutes.reload();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const published = (minutes.data?.phienBan ?? []).filter((version) => version.trangThai === 'DA_PHAT_HANH');

  return (
    <>
      <Breadcrumb items={[{ label: 'Cuộc họp', href: href('cuoc-hop') }, { label: row.so }]} />
      <PageHeader
        title={row.tieuDe}
        status={<StatusBadge tone={meetingStatusTone(row.trangThai)}>{MEETING_STATUS_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge>}
        actions={
          <>
            {row.vaoHop.hien && <JoinButton meetingId={row.id} />}
            {row.trangThai === 'DU_KIEN' && (chair || secretary) && <ButtonLink href={href(`cuoc-hop/${row.id}/sua`)} variant="phu">Sửa</ButtonLink>}
          </>
        }
      >
        {row.so} · {kind} · {formatMeetingWhen(row.batDau, row.ketThuc)} · {placeOf(row)}
      </PageHeader>
      {notice && <Notice tone="tin">{notice}</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      {row.lyDoHuy && <Notice tone="cho" passive>Lý do hủy: {row.lyDoHuy}</Notice>}
      {row.nhacDuongDanNgoai && <p className="ui-chu-phu">{row.nhacDuongDanNgoai}</p>}
      <Card title="Thành phần">
        <dl className="ui-thong-tin">
          <dt>Chủ trì</dt>
          <dd>{nameOf(row.chuTriId)}</dd>
          <dt>Thư ký</dt>
          <dd>{nameOf(row.thuKyId)}</dd>
          <dt>Người phát hành biên bản</dt>
          <dd>{nameOf(minutes.data?.nguoiPhatHanhId)}</dd>
        </dl>
        {mine && row.trangThai !== 'HUY' && (
          <div className="ui-dong-lap">
            <p className="ui-chu-phu">Phản hồi của tôi: {RESPONSE_LABELS[mine.phanHoi] ?? mine.phanHoi}</p>
            <TextInput label="Lý do phản hồi" value={reason} onChange={(event) => setReason(event.target.value)} />
            <div className="ui-thanh" role="group" aria-label="Phản hồi của tôi">
              {RESPONSES.map((code) => (
                <Button key={code} variant={code === 'THAM_DU' ? 'chinh' : 'phu'} disabled={busy} onClick={() => void respond(code)}>
                  {RESPONSE_LABELS[code]}
                </Button>
              ))}
            </div>
          </div>
        )}
        <ul className="ui-ds-the" aria-label="Người dự">
          {row.nguoiDu.map((attendee) => (
            <li key={attendee.id} className="ui-the ui-the-gon">
              <span className="ui-the-gon-dau">
                <strong>{attendee.hoTen || '—'}</strong>
                <StatusBadge tone={meetingStatusTone(attendee.phanHoi)}>{RESPONSE_LABELS[attendee.phanHoi] ?? attendee.phanHoi}</StatusBadge>
              </span>
              <span className="ui-chu-phu">
                {attendee.nguoiDungId ? 'Trong công ty' : `Người ngoài${attendee.donVi ? ` · ${attendee.donVi}` : ''}`}
                {attendee.batBuoc ? ' · Bắt buộc' : ' · Không bắt buộc'}
                {attendee.coMat ? ` · ${ATTENDANCE_LABELS[attendee.coMat] ?? attendee.coMat}` : ''}
                {attendee.tenNguoiDuThay ? ` · Dự thay: ${attendee.tenNguoiDuThay}` : ''}
                {attendee.lyDo ? ` · ${attendee.lyDo}` : ''}
              </span>
            </li>
          ))}
        </ul>
        {row.lienKet.length > 0 && (
          <ul className="ui-ds-the" aria-label="Đối tượng gắn">
            {row.lienKet.map((link) => (
              <li key={`${link.loai}:${link.nhan}`} className="ui-the ui-the-gon">
                {link.moDuoc && link.duongDan ? <a href={href(link.duongDan)}>{link.nhan}</a> : <span>{link.nhan}</span>}
              </li>
            ))}
          </ul>
        )}
        {row.chuongTrinh && (
          <>
            <h3>Chương trình</h3>
            <p>{row.chuongTrinh}</p>
          </>
        )}
        <div className="ui-thanh">
          {row.trangThai === 'DU_KIEN' && (chair || secretary) && (
            <Button
              variant="phu"
              onClick={() => setHeld(row.nguoiDu.map((attendee) => ({ id: attendee.id, coMat: attendee.coMat ?? 'CO_MAT', tenNguoiDuThay: attendee.tenNguoiDuThay ?? '' })))}
            >
              Ghi đã họp
            </Button>
          )}
          {row.trangThai === 'DU_KIEN' && (chair || secretary || creator) && (
            <Button variant="nguy-hiem" onClick={() => setCancelOpen(true)}>
              Hủy cuộc họp
            </Button>
          )}
        </div>
      </Card>
      {previous.data?.buoiTruoc && (
        <Card title="Việc từ buổi trước">
          <p className="ui-chu-phu">
            {previous.data.buoiTruoc.so} — {previous.data.buoiTruoc.tieuDe} · {formatMeetingWhen(previous.data.buoiTruoc.batDau, previous.data.buoiTruoc.batDau)}
          </p>
          {previous.data.viec.length === 0 ? (
            <p className="ui-chu-phu">Buổi trước không có việc bạn xem được.</p>
          ) : (
            <ul className="ui-ds-the" aria-label="Việc từ buổi trước">
              {previous.data.viec.map((task) => (
                <li key={task.id}>
                  <a className="ui-the ui-the-gon" href={href(`cong-viec/${task.id}`)}>
                    <strong>
                      {task.so} — {task.tieuDe}
                    </strong>
                    <span className="ui-chu-phu">
                      {TASK_STATUS_LABELS[task.trangThai] ?? task.trangThai} · {nameOf(task.nguoiThucHienId)}
                      {task.hanHieuLuc ? ` · Hạn ${formatDate(task.hanHieuLuc)}` : ''}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <Card title="Biên bản">
        {minutes.loading && !minutes.data && <p className="ui-chu-phu">Đang tải biên bản…</p>}
        {minutes.error && <Notice tone="loi">{minutes.error}</Notice>}
        {local?.trangThai === 'CHO_GUI' && <Notice tone="cho">Có nháp biên bản trong máy chưa gửi.</Notice>}
        {local?.trangThai === 'LOI' && (
          <Notice tone="loi">
            {local.loi}{' '}
            <Button
              variant="phu"
              small
              onClick={() => {
                if (!me.data) return;
                queue.retry(me.data.id, id);
                void queue.sync(me.data.id);
              }}
            >
              Thử gửi lại
            </Button>
          </Notice>
        )}
        {minutes.data?.coTheSoan && minutesForm && (
          <MinutesEditor
            form={minutesForm}
            people={people.data ?? []}
            projects={projects.data ?? []}
            busy={busy}
            canPublish={Boolean(minutes.data.coThePhatHanh)}
            onChange={setMinutesForm}
            onSave={() => void saveDraft()}
            onPublish={() => void openPreview()}
          />
        )}
        {minutes.data && !minutes.data.coTheSoan && <MinutesRead version={seedMinutes(minutes.data)} nameOf={nameOf} />}
        {chair && (
          <div className="ui-luoi-o">
            <SelectInput label="Người phát hành biên bản" value={publisherId} onChange={(event) => setPublisherId(event.target.value)}>
              <option value="">Chọn người</option>
              {(people.data ?? []).map((person) => (
                <option key={person.id} value={person.id}>
                  {person.hoTen}
                </option>
              ))}
            </SelectInput>
            <Button variant="phu" disabled={busy || !publisherId} onClick={() => void assignPublisher()}>
              Chỉ định phát hành
            </Button>
          </div>
        )}
        {(minutes.data?.viecKhongConTrongBienBan.length ?? 0) > 0 && (
          <div>
            <h3>Việc không còn trong biên bản</h3>
            <ul className="ui-ds-the">
              {minutes.data?.viecKhongConTrongBienBan.map((taskId) => (
                <li key={taskId}>
                  <a href={href(`cong-viec/${taskId}`)}>Việc đã giao</a>
                  <span className="ui-chu-phu"> không còn trong biên bản</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {published.length > 0 && (
          <Collapsible title="Phiên bản đã phát hành">
            {published.map((version) => (
              <div key={version.id} className="ui-dong-lap">
                <p>
                  Phiên bản {version.phienBan}{' '}
                  <StatusBadge tone={meetingStatusTone(version.trangThai)}>{version.trangThai === 'DA_PHAT_HANH' ? 'Đã phát hành' : 'Nháp'}</StatusBadge>
                  {version.lucPhatHanh ? ` · ${formatDate(version.lucPhatHanh)}` : ''}
                  {version.daCoBanThayThe ? ' · Đã có bản thay thế' : ''}
                </p>
                <MinutesRead version={version} nameOf={nameOf} />
              </div>
            ))}
          </Collapsible>
        )}
      </Card>
      <Dialog
        open={cancelOpen}
        title="Hủy cuộc họp"
        onClose={() => setCancelOpen(false)}
        footer={
          <Button variant="nguy-hiem" disabled={busy} onClick={() => void cancelMeeting()}>
            Xác nhận hủy
          </Button>
        }
      >
        <TextArea label="Lý do hủy" required value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
      </Dialog>
      <Dialog
        open={held !== null}
        title="Ghi đã họp"
        onClose={() => setHeld(null)}
        footer={
          <Button disabled={busy} onClick={() => void markHeld()}>
            Xác nhận đã họp
          </Button>
        }
      >
        <div className="ui-dong-lap">
          {(held ?? []).map((item) => {
            const attendee = row.nguoiDu.find((person) => person.id === item.id);
            return (
              <div key={item.id} className="ui-luoi-o">
                <p>{attendee?.hoTen || '—'}</p>
                <SelectInput
                  label="Có mặt"
                  value={item.coMat}
                  onChange={(event) => setHeld((current) => current?.map((rowItem) => (rowItem.id === item.id ? { ...rowItem, coMat: event.target.value } : rowItem)) ?? null)}
                >
                  {Object.entries(ATTENDANCE_LABELS).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </SelectInput>
                {item.coMat === 'UY_QUYEN' && (
                  <TextInput
                    label="Tên người dự thay"
                    value={item.tenNguoiDuThay}
                    onChange={(event) => setHeld((current) => current?.map((rowItem) => (rowItem.id === item.id ? { ...rowItem, tenNguoiDuThay: event.target.value } : rowItem)) ?? null)}
                  />
                )}
              </div>
            );
          })}
        </div>
      </Dialog>
      <Dialog
        open={preview !== null}
        title="Xem trước việc sẽ giao"
        onClose={() => setPreview(null)}
        footer={
          <Button disabled={busy} onClick={() => void confirmPublish()}>
            Xác nhận phát hành
          </Button>
        }
      >
        {preview && <PreviewBody preview={preview} nameOf={nameOf} />}
      </Dialog>
    </>
  );
}

function MinutesEditor({
  form,
  people,
  projects,
  busy,
  canPublish,
  onChange,
  onSave,
  onPublish,
}: {
  form: MinutesFormState;
  people: WorkPerson[];
  projects: ProjectOption[];
  busy: boolean;
  canPublish: boolean;
  onChange: (next: MinutesFormState) => void;
  onSave: () => void;
  onPublish: () => void;
}) {
  const patchLine = (key: string, change: Partial<MinutesLineInput>) => onChange({ ...form, dong: form.dong.map((line) => (line.key === key ? { ...line, ...change } : line)) });
  return (
    <div className="ui-dong-lap">
      <TextArea label="Chương trình" value={form.chuongTrinh} onChange={(event) => onChange({ ...form, chuongTrinh: event.target.value })} />
      <TextArea label="Ý kiến" value={form.yKien} onChange={(event) => onChange({ ...form, yKien: event.target.value })} />
      <TextArea label="Kết luận" value={form.ketLuan} onChange={(event) => onChange({ ...form, ketLuan: event.target.value })} />
      <div className="ui-dong-lap" aria-label="Dòng kết luận">
        {form.dong.map((line, index) => (
          <div key={line.key} className="ui-the">
            <p className="ui-chu-phu">Dòng {index + 1}</p>
            <div className="ui-luoi-o">
              <TextArea label="Nội dung" value={line.noiDung} onChange={(event) => patchLine(line.key, { noiDung: event.target.value })} />
              <SelectInput
                label="Người thực hiện"
                value={line.nguoiThucHienId}
                onChange={(event) => {
                  const person = people.find((item) => item.id === event.target.value);
                  patchLine(line.key, { nguoiThucHienId: event.target.value, tenNguoi: person?.hoTen ?? '', tenNguoiNgoai: event.target.value ? '' : line.tenNguoiNgoai });
                }}
              >
                <option value="">Chưa chọn</option>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.hoTen}
                  </option>
                ))}
                {line.nguoiThucHienId && !people.some((person) => person.id === line.nguoiThucHienId) && <option value={line.nguoiThucHienId}>{line.tenNguoi || '—'}</option>}
              </SelectInput>
              <TextInput label="Tên người ngoài" value={line.tenNguoiNgoai} onChange={(event) => patchLine(line.key, { tenNguoiNgoai: event.target.value, nguoiThucHienId: event.target.value.trim() ? '' : line.nguoiThucHienId })} />
              <TextInput label="Hạn" type="date" value={line.han} onChange={(event) => patchLine(line.key, { han: event.target.value })} />
              <SelectInput label="Ưu tiên" value={line.uuTien} onChange={(event) => patchLine(line.key, { uuTien: event.target.value })}>
                {Object.entries(PRIORITY_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </SelectInput>
              <SelectInput label="Dự án của việc" value={line.duAnId} onChange={(event) => patchLine(line.key, { duAnId: event.target.value })}>
                <option value="">Theo cuộc họp</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.code} — {project.name}
                  </option>
                ))}
              </SelectInput>
            </div>
            <Button variant="phu" onClick={() => onChange({ ...form, dong: form.dong.filter((item) => item.key !== line.key) })}>
              Bỏ dòng
            </Button>
          </div>
        ))}
      </div>
      <Button variant="phu" onClick={() => onChange({ ...form, dong: [...form.dong, newLine()] })}>
        Thêm dòng kết luận
      </Button>
      <FormActions>
        <Button disabled={busy} onClick={onSave}>
          Lưu nháp
        </Button>
        {canPublish && (
          <Button variant="phu" disabled={busy} onClick={onPublish}>
            Phát hành
          </Button>
        )}
      </FormActions>
    </div>
  );
}

function MinutesRead({ version, nameOf }: { version: ReturnType<typeof seedMinutes>; nameOf: (id: string | null | undefined) => string }) {
  if (!version) return <p className="ui-chu-phu">Chưa có biên bản.</p>;
  return (
    <div className="ui-dong-lap">
      {version.chuongTrinh && (
        <p>
          <strong>Chương trình. </strong>
          {version.chuongTrinh}
        </p>
      )}
      {version.yKien && (
        <p>
          <strong>Ý kiến. </strong>
          {version.yKien}
        </p>
      )}
      {version.ketLuan && (
        <p>
          <strong>Kết luận. </strong>
          {version.ketLuan}
        </p>
      )}
      {version.dong.map((line) => (
        <div key={line.id} className="ui-the ui-the-gon">
          <strong>{line.noiDung}</strong>
          <span className="ui-chu-phu">
            {line.nguoiThucHienId ? nameOf(line.nguoiThucHienId) : line.tenNguoiNgoai || 'chưa giao'}
            {line.han ? ` · Hạn ${formatDate(line.han)}` : ''} · {PRIORITY_LABELS[line.uuTien] ?? line.uuTien}
            {line.ghiChu ? ` · ${line.ghiChu}` : ''}
            {line.viecId ? ' · Đã có việc' : ''}
          </span>
        </div>
      ))}
    </div>
  );
}

function PreviewBody({ preview, nameOf }: { preview: PublishPreview; nameOf: (id: string | null | undefined) => string }) {
  return (
    <div className="ui-dong-lap">
      <p>Phiên bản {preview.phienBan}. Các việc dưới đây sẽ được giao khi phát hành.</p>
      {preview.dongSinhViec.length === 0 ? (
        <p className="ui-chu-phu">Không có dòng nào đủ người và hạn để sinh việc.</p>
      ) : (
        <ul className="ui-ds-the" aria-label="Việc sẽ giao">
          {preview.dongSinhViec.map((line) => (
            <li key={line.dongId} className="ui-the ui-the-gon">
              <strong>{line.noiDung}</strong>
              <span className="ui-chu-phu">
                {nameOf(line.nguoiThucHienId)} · Hạn {formatDate(line.han)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {preview.dongChuaGiao.length > 0 && (
        <>
          <h3>Dòng chưa giao</h3>
          <ul>
            {preview.dongChuaGiao.map((line) => (
              <li key={line.dongId}>
                {line.noiDung} — {line.ghiChu}
              </li>
            ))}
          </ul>
        </>
      )}
      {preview.viecKhongConTrongBienBan.length > 0 && <p>Có {preview.viecKhongConTrongBienBan.length} việc không còn trong biên bản. Chủ trì xem xét có hủy việc hay không.</p>}
      {preview.canhBaoQuaTai.length > 0 && (
        <ul className="ui-canh-bao" aria-label="Cảnh báo quá tải">
          {preview.canhBaoQuaTai.map((item) => (
            <li key={item.dongId}>
              {nameOf(item.nguoiThucHienId)}: {overloadLines(item.canhBao as OverloadWarning).join(' ') || 'Quá tải.'}
            </li>
          ))}
        </ul>
      )}
      {preview.canhBaoQuaTai.length > 0 && <p className="ui-chu-phu">Bấm xác nhận là đồng ý giao dù người nhận quá tải.</p>}
    </div>
  );
}

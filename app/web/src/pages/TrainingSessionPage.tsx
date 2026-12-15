// M19-11 (docs/52 mục 3.7, 4.9, 6.6): một buổi đào tạo — thông tin buổi, người học (thêm từ gợi ý của dòng kế hoạch, chọn nhân viên hoặc
// công nhân M13), điểm danh, ghi và xác nhận kết quả.
// Điểm danh trên điện thoại: danh sách thẻ, mỗi người một nút "Có mặt / Vắng" bấm một chạm như thẻ chấm công (vùng bấm 44px, không bảng
// nhiều cột). Người đã xác nhận ĐẠT thì khóa (đã sinh chứng chỉ, đánh giá năng lực — máy chủ cũng chặn sửa).
// Máy chủ quyết định quyền (training.controller.ts): người xác nhận không tự xác nhận kết quả của mình, buổi chưa diễn ra chưa ghi kết quả.
import { useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, Dialog, EmptyState, FormActions, Notice, PageHeader, SelectInput, StatusBadge, TextInput } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import type { EmployeeListItem } from '../hr/model';
import {
  attendancePayload, canEditSession, isLocked, presentCount, RESULT_LABELS, resultPayload, SUGGEST_REASON_LABELS, vnClock,
  type LearnerSuggestion, type ResultMark, type SessionDetail, type TrainingResult,
} from '../hr/training';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';

interface WorkerRow { id: string; ma: string; hoTen: string }

export function TrainingSessionPage({ id }: { id: string }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const session = useLoad(() => api.get<SessionDetail>(`/dao-tao/buoi/${id}`), [id]);
  return (
    <section>
      <p><a href={href('nhan-su/nang-luc/buoi')}>← Danh sách buổi đào tạo</a></p>
      <Status state={session}>
        {(s) => <SessionView session={s} canEdit={canEditSession(me.data, s)} reload={session.reload} />}
      </Status>
    </section>
  );
}

function SessionView({ session: s, canEdit, reload }: { session: SessionDetail; canEdit: boolean; reload: () => void }) {
  const narrow = useNarrow();
  const started = new Date(s.tu).getTime() <= Date.now();
  const [present, setPresent] = useState<Record<string, boolean>>({});
  const [marks, setMarks] = useState<Record<string, ResultMark>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);
  // Tải lại buổi thì bỏ phần chưa lưu (dữ liệu mới từ máy chủ).
  // GD-22f: dọn ngay lúc vẽ khi có dữ liệu mới, không dùng useEffect — hiệu ứng chạy sau khi ô đã hiện nên xóa mất kết quả vừa chọn.
  const [loaded, setLoaded] = useState(s);
  if (loaded !== s) {
    setLoaded(s);
    setPresent({});
    setMarks({});
  }

  const isPresent = (lid: string, fallback: boolean) => present[lid] ?? fallback;
  const changes = attendancePayload(s.nguoiHoc, present);
  const shown = s.nguoiHoc.map((l) => ({ ...l, coMat: isPresent(l.id, l.coMat) }));
  const results = resultPayload(shown, marks);

  const run = async (action: () => Promise<string | void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const msg = await action();
      if (msg) setInfo(msg);
      reload();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveAttendance = () => run(async () => {
    await api.post(`/dao-tao/buoi/${s.id}/ket-qua`, { ketQua: changes });
    return `Đã lưu điểm danh (${changes.length} người).`;
  });

  const confirmResults = () => run(async () => {
    const res = await api.post<{ soDong: number; soChungChiSinhRa: number; soDanhGiaSinhRa: number; hanChungChi: string | null; ghiChu: string[] }>(`/dao-tao/buoi/${s.id}/ket-qua`, { ketQua: results.rows });
    setConfirming(false);
    return [
      `Đã xác nhận kết quả ${res.soDong} người: sinh ${res.soChungChiSinhRa} chứng chỉ${res.hanChungChi ? ` (hạn ${formatDate(res.hanChungChi)})` : ''}, ${res.soDanhGiaSinhRa} đánh giá năng lực.`,
      ...res.ghiChu,
    ].join(' ');
  });

  const removeLearner = (lid: string) => run(async () => {
    await api.delete(`/dao-tao/nguoi-hoc/${lid}`);
    return 'Đã bỏ người học khỏi buổi.';
  });

  const mark = (lid: string): ResultMark => marks[lid] ?? { ketQua: s.nguoiHoc.find((l) => l.id === lid)!.ketQua, diem: s.nguoiHoc.find((l) => l.id === lid)!.diem?.toString() ?? '' };

  return (
    <>
      <PageHeader title={`${s.khoa.ma} — ${s.khoa.ten}`} status={<StatusBadge tone={started ? 'dat' : 'cho'}>{started ? 'Đã diễn ra' : 'Sắp diễn ra'}</StatusBadge>} />
      <Card title="Thông tin buổi">
        <p>{formatDate(s.ngay)} · {vnClock(s.tu)}–{vnClock(s.den)} · {s.diaDiem ?? 'Chưa ghi địa điểm'}</p>
        <p>{s.giangVien ? `Giảng viên: ${s.giangVien} · ` : ''}Chi phí thực tế: {formatMoney(s.chiPhiThucTe)} đồng{s.keHoachId ? ' · Theo kế hoạch năm' : ' · Ngoài kế hoạch'}</p>
        {s.ghiChu && <p>{s.ghiChu}</p>}
      </Card>

      {error && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}

      <Card
        title={`Người học (${presentCount(shown)}/${s.nguoiHoc.length} có mặt)`}
        actions={canEdit ? <Button variant="phu" small onClick={() => setAdding(true)}>Thêm người học</Button> : undefined}
      >
        {!started && canEdit && <Notice passive>Buổi chưa diễn ra: điểm danh, ghi kết quả được sau giờ bắt đầu.</Notice>}
        {s.nguoiHoc.length === 0 ? (
          <EmptyState title="Buổi chưa có người học." hint={canEdit ? 'Bấm "Thêm người học" — có gợi ý theo đối tượng của dòng kế hoạch.' : undefined} />
        ) : (
          <ul className="ui-ds-the ui-cham-cong-ds" aria-label="Điểm danh người học">
            {s.nguoiHoc.map((l) => {
              const locked = isLocked(l);
              const on = isPresent(l.id, l.coMat);
              const m = mark(l.id);
              return (
                <li key={l.id} className="ui-the" role="group" aria-label={l.hoTen ?? l.ma ?? 'Người học'}>
                  <div className="ui-cham-cong-dau">
                    <span>
                      <strong>{l.hoTen ?? l.ma}</strong>
                      <br />
                      <small>{l.ma}{l.congNhanId ? ' · công nhân' : ''}</small>
                    </span>
                    <Button
                      variant={on ? 'chinh' : 'phu'}
                      small
                      aria-pressed={on}
                      disabled={!canEdit || !started || locked || busy}
                      onClick={() => setPresent({ ...present, [l.id]: !on })}
                    >
                      {on ? 'Có mặt' : 'Vắng'}
                    </Button>
                  </div>
                  <div className="ui-cham-cong-gio">
                    {locked || !canEdit || !started ? (
                      <span>
                        <StatusBadge tone={l.ketQua === 'DAT' ? 'dat' : l.ketQua === 'KHONG_DAT' ? 'loi' : 'nhap'}>{RESULT_LABELS[l.ketQua]}</StatusBadge>
                        {l.diem !== null && <> · {l.diem} điểm</>}
                        {l.chungChiId && <> · đã sinh chứng chỉ</>}
                        {l.xacNhanLuc && l.ketQua !== 'CHUA_CO' && <> · đã xác nhận</>}
                      </span>
                    ) : (
                      <>
                        <SelectInput label="Kết quả" value={m.ketQua} onChange={(e) => setMarks({ ...marks, [l.id]: { ...m, ketQua: e.target.value as TrainingResult } })}>
                          {(Object.keys(RESULT_LABELS) as TrainingResult[]).map((k) => <option key={k} value={k} disabled={k === 'DAT' && !on}>{RESULT_LABELS[k]}</option>)}
                        </SelectInput>
                        <TextInput label="Điểm" inputMode="numeric" value={m.diem} onChange={(e) => setMarks({ ...marks, [l.id]: { ...m, diem: e.target.value } })} />
                        {!l.xacNhanLuc && <Button variant="chu" small disabled={busy} onClick={() => void removeLearner(l.id)}>Bỏ khỏi buổi</Button>}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && started && s.nguoiHoc.length > 0 && (
          <FormActions>
            <Button variant="phu" disabled={busy || changes.length === 0} onClick={() => void saveAttendance()}>Lưu điểm danh{changes.length ? ` (${changes.length})` : ''}</Button>
            <Button disabled={busy || results.rows.length === 0} onClick={() => { setError(null); setConfirming(true); }}>Xác nhận kết quả{results.rows.length ? ` (${results.rows.length})` : ''}</Button>
          </FormActions>
        )}
        {narrow && <p><small>Trên điện thoại: bấm vào nút từng người để đổi Có mặt / Vắng, rồi bấm "Lưu điểm danh".</small></p>}
      </Card>

      <Dialog
        open={confirming}
        title="Xác nhận kết quả đào tạo"
        onClose={() => setConfirming(false)}
        footer={
          <FormActions>
            <Button variant="phu" onClick={() => setConfirming(false)}>Hủy</Button>
            <Button disabled={busy || results.problems.length > 0} onClick={() => void confirmResults()}>Xác nhận</Button>
          </FormActions>
        }
      >
        {results.problems.length > 0 && <Notice tone="loi" title="Chưa xác nhận được">{results.problems.map((p) => <div key={p}>{p}</div>)}</Notice>}
        <p>Ghi kết quả của {results.rows.length} người. Người <strong>đạt</strong> có hồ sơ nhân viên được cập nhật năng lực theo khóa và nhận chứng chỉ nếu khóa có cấp; sau khi xác nhận đạt thì không sửa được.</p>
        <ul>
          {results.rows.map((r) => {
            const l = s.nguoiHoc.find((x) => x.id === r.nguoiHocId)!;
            return <li key={r.nguoiHocId}>{l.hoTen ?? l.ma}: {RESULT_LABELS[r.ketQua]}{r.diem !== null ? `, ${r.diem} điểm` : ''}{r.coMat ? '' : ' (vắng)'}</li>;
          })}
        </ul>
      </Dialog>

      {adding && <AddLearners session={s} onClose={() => setAdding(false)} onDone={(msg) => { setAdding(false); setInfo(msg); reload(); }} />}
    </>
  );
}

function AddLearners({ session: s, onClose, onDone }: { session: SessionDetail; onClose: () => void; onDone: (msg: string) => void }) {
  const suggest = useLoad(() => api.get<LearnerSuggestion>(`/dao-tao/buoi/${s.id}/goi-y-nguoi-hoc`), [s.id]);
  const [q, setQ] = useState('');
  const query = q.trim();
  const employees = useLoad(() => (query.length >= 2 ? api.get<EmployeeListItem[]>(`/nhan-vien?q=${encodeURIComponent(query)}`).catch(() => [] as EmployeeListItem[]) : Promise.resolve([] as EmployeeListItem[])), [query]);
  const workers = useLoad(() => (query.length >= 2 ? api.get<WorkerRow[]>(`/cong-nhan?tim=${encodeURIComponent(query)}`).catch(() => [] as WorkerRow[]) : Promise.resolve([] as WorkerRow[])), [query]);
  const [picked, setPicked] = useState<{ nv: Set<string>; cn: Set<string> }>({ nv: new Set(), cn: new Set() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const have = new Set(s.nguoiHoc.map((l) => l.nhanVienId ?? `cn:${l.congNhanId}`));
  const toggle = (kind: 'nv' | 'cn', id: string) => {
    const next = new Set(picked[kind]);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked({ ...picked, [kind]: next });
  };
  const count = picked.nv.size + picked.cn.size;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ daThem: number; daCo: number }>(`/dao-tao/buoi/${s.id}/nguoi-hoc`, { nhanVienIds: [...picked.nv], congNhanIds: [...picked.cn] });
      onDone(`Đã thêm ${res.daThem} người học${res.daCo ? `, ${res.daCo} người đã có trong buổi` : ''}.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Thêm người học"
      onClose={onClose}
      footer={
        <FormActions>
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button disabled={busy || count === 0} onClick={() => void submit()}>Thêm {count || ''} người</Button>
        </FormActions>
      }
    >
      {error && <Notice tone="loi">{error}</Notice>}
      <Status state={suggest}>
        {(g) => (
          <fieldset className="ui-nhom-o">
            <legend>Gợi ý theo dòng kế hoạch</legend>
            {g.ghiChu && <Notice passive>{g.ghiChu}</Notice>}
            {g.nguoiHoc.filter((p) => !p.daCoTrongBuoi).map((p) => (
              <CheckInput key={p.nhanVienId} checked={picked.nv.has(p.nhanVienId)} onChange={() => toggle('nv', p.nhanVienId)}>
                {p.ma} — {p.hoTen} <small>(theo {p.theo.map((t) => SUGGEST_REASON_LABELS[t] ?? t).join(', ')})</small>
              </CheckInput>
            ))}
            {g.nguoiHoc.length > 0 && g.nguoiHoc.every((p) => p.daCoTrongBuoi) && <p>Mọi người trong gợi ý đã có trong buổi.</p>}
          </fieldset>
        )}
      </Status>
      <TextInput label="Tìm nhân viên hoặc công nhân" hint="Gõ ít nhất 2 ký tự của mã hoặc họ tên. Công nhân thầu phụ không có hồ sơ nhân viên vẫn ghi được." value={q} onChange={(e) => setQ(e.target.value)} />
      {(employees.data ?? []).filter((e) => !have.has(e.id)).map((e) => (
        <CheckInput key={e.id} checked={picked.nv.has(e.id)} onChange={() => toggle('nv', e.id)}>{e.ma} — {e.hoTen} <small>(nhân viên)</small></CheckInput>
      ))}
      {(workers.data ?? []).filter((w) => !have.has(`cn:${w.id}`)).map((w) => (
        <CheckInput key={w.id} checked={picked.cn.has(w.id)} onChange={() => toggle('cn', w.id)}>{w.ma} — {w.hoTen} <small>(công nhân)</small></CheckInput>
      ))}
    </Dialog>
  );
}

// M21-10b (docs/54 mục 6.3; dữ liệu mục 3.1, 3.5; quy tắc mục 4.5, 4.7; quyền mục 5): màn hình "Năng suất – danh mục" toàn công ty, mục
// menu riêng trong nhóm Thi công (không cần chọn dự án), cho người có NANG_SUAT_SUA hoặc NANG_SUAT_DUYET. Bốn thẻ:
// - Loại công việc: cây dùng chung toàn công ty (thêm, sửa, ngừng dùng, xóa mục lập nhầm) — sửa cần NANG_SUAT_SUA toàn công ty.
// - Gắn dòng BOQ: chọn dự án, hợp đồng; bảng dòng BOQ có ô chọn loại công việc và hệ số quy đổi, gợi ý từ dự án khác (chỉ điền ô, người dùng
//   bấm Lưu mới ghi) — NANG_SUAT_SUA trên dự án của hợp đồng.
// - Định mức hao phí nội bộ theo loại công việc: phiên bản, lập tay / từ bộ tham khảo đã duyệt, nhập Excel (đọc thử rồi ghi), trình – duyệt –
//   trả lại – hủy; người lập, người trình không tự duyệt (IAM-02). Bản đã duyệt không sửa, đổi = bản mới có hiệu lực từ ngày mới.
// - Thư viện bộ số liệu tham khảo: lọc loại công việc, trạng thái; chi tiết bộ (số liệu, ngày có số liệu, ngày bị loại có lý do, điều kiện
//   thi công); sửa bộ nháp, trình, duyệt, trả lại, ngừng dùng. Đơn giá trực tiếp là null với người không có CHI_PHI_XEM (máy chủ che).
// - M21-10c (docs/54 mục 3.1, 4.5; docs/60 mục 18): định mức ghi đè theo dòng BOQ của hợp đồng (phạm vi DONG_BOQ) trong thẻ Gắn dòng BOQ —
//   lập, sửa nháp, trình – duyệt – trả lại – hủy, nhập Excel theo mã dòng BOQ (đọc thử rồi ghi); dùng API hop-dong/:id/dinh-muc-hao-phi đã có.
//   Định mức riêng dòng BOQ được dùng trước định mức theo loại công việc. Người lập, người trình không tự duyệt (IAM-02).
// Giao diện theo docs/60, chỉ dùng bộ thành phần components/ui. Đây là định mức quản trị nội bộ của 368, không phải định mức nhà nước (PL-51).
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, Status, useLoad, type Loaded, type Me } from '../components/common';
import {
  Breadcrumb, Button, Card, CheckInput, Collapsible, DataTable, DateInput, Dialog, FormActions, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column,
} from '../components/ui';
import { formatDate, formatMoney, formatQuantity } from '../format';
import {
  applySuggestions, assignableWorkTypes, boqNormPayload, boqSavePayload, CATALOG_TABS, daysWithDataOf, excludedDaysPayload, hasApprovedBoqNorm, hasApprovedNorm, hasOpenBoqNorm, initialBoqEdits, isOwnSubmission, laborRateOf,
  MACHINE_UNIT_LABELS, NORM_SOURCE_LABELS, NORM_STATUS_LABELS, NORM_STATUS_TONES, normDraftFrom, normPayload, parentOptions, rateToInput, REFERENCE_KIND_LABELS,
  WORK_TYPE_STATUS_LABELS, workTypeIndentLabel,
  type BoqEdit, type BoqLinkList, type CatalogTab, type NormDraft, type NormImportResult, type NormView, type ReferenceSetDetail, type ReferenceSetFull, type WorkTypeRow,
} from '../output/catalog-model';
import { REFERENCE_STATUS_LABELS, REFERENCE_STATUS_TONES } from '../output/model';
import { href } from '../router';

type MeWithId = Me & { id?: string };
const todayIso = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const wtName = (types: readonly WorkTypeRow[], id: string | null) => {
  const t = types.find((x) => x.id === id);
  return t ? `${t.ma} ${t.ten}` : '—';
};

function useWorkTypes() {
  return useLoad(() => api.get<WorkTypeRow[]>('/loai-cong-viec'), []);
}

function ReasonDialog({ title, label, onSubmit, onClose }: { title: string; label: string; onSubmit: (lyDo: string) => Promise<unknown>; onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog open title={title} onClose={onClose}>
      <TextInput label={label} required value={text} onChange={(e) => setText(e.target.value)} />
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        <ActionButton action={() => (text.trim() ? onSubmit(text.trim()) : Promise.reject(new Error('Phải ghi lý do.')))} onDone={onClose}>Xác nhận</ActionButton>
      </FormActions>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Loại công việc

function WorkTypeDialog({ rows, editing, onSaved, onClose }: { rows: WorkTypeRow[]; editing: WorkTypeRow | null; onSaved: () => void; onClose: () => void }) {
  const [form, setForm] = useState({
    ma: editing?.ma ?? '',
    ten: editing?.ten ?? '',
    chaId: editing?.chaId ?? '',
    laNhom: editing?.laNhom ?? false,
    donViChuan: editing?.donViChuan ?? '',
    ghiChu: editing?.ghiChu ?? '',
  });
  const parents = parentOptions(rows, editing?.id ?? null);
  const body = { ten: form.ten, chaId: form.chaId || null, laNhom: form.laNhom, donViChuan: form.donViChuan.trim() || null, ghiChu: form.ghiChu.trim() || null };
  return (
    <Dialog open title={editing ? `Sửa loại công việc ${editing.ma}` : 'Thêm loại công việc'} onClose={onClose}>
      {!editing && <TextInput label="Mã" required value={form.ma} onChange={(e) => setForm({ ...form, ma: e.target.value })} hint="Chữ không dấu, số, dấu chấm, gạch; không đổi được sau khi lập." />}
      <TextInput label="Tên" required value={form.ten} onChange={(e) => setForm({ ...form, ten: e.target.value })} />
      <SelectInput label="Thuộc nhóm / mục cha" value={form.chaId} onChange={(e) => setForm({ ...form, chaId: e.target.value })}>
        <option value="">— gốc —</option>
        {parents.map((p) => <option key={p.id} value={p.id}>{workTypeIndentLabel(p)}</option>)}
      </SelectInput>
      <CheckInput checked={form.laNhom} onChange={(e) => setForm({ ...form, laNhom: e.target.checked })}>Là nhóm phân loại (không gắn dòng BOQ, không lập định mức)</CheckInput>
      {!form.laNhom && <TextInput label="Đơn vị chuẩn" required value={form.donViChuan} onChange={(e) => setForm({ ...form, donViChuan: e.target.value })} hint="m³, m², tấn, m, cái…" />}
      <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => setForm({ ...form, ghiChu: e.target.value })} />
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        <ActionButton
          action={() => (editing ? api.put(`/loai-cong-viec/${editing.id}`, body) : api.post('/loai-cong-viec', { ...body, ma: form.ma }))}
          onDone={() => { onSaved(); onClose(); }}
        >
          Lưu
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

function WorkTypesTab({ me }: { me: MeWithId | null }) {
  const state = useWorkTypes();
  const canEdit = me === null || canDo(me, 'NANG_SUAT_SUA', null);
  const [dialog, setDialog] = useState<{ editing: WorkTypeRow | null } | null>(null);
  return (
    <Status state={state}>
      {(rows) => {
        const minLevel = rows.reduce((m, r) => Math.min(m, r.cap), Number.POSITIVE_INFINITY);
        const cols: Column<WorkTypeRow>[] = [
          { key: 'ten', header: 'Loại công việc', wide: true, render: (r) => (r.laNhom ? <strong>{workTypeIndentLabel(r, minLevel)}</strong> : workTypeIndentLabel(r, minLevel)) },
          { key: 'dv', header: 'Đơn vị chuẩn', render: (r) => (r.laNhom ? 'Nhóm' : (r.donViChuan ?? '—')) },
          { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={r.trangThai === 'DANG_DUNG' ? 'dat' : 'loi'}>{WORK_TYPE_STATUS_LABELS[r.trangThai]}</StatusBadge> },
          { key: 'gc', header: 'Ghi chú', render: (r) => r.ghiChu ?? '' },
          ...(canEdit
            ? [{
                key: 'hd', header: 'Thao tác', render: (r: WorkTypeRow) => (
                  <span className="ui-hang-o">
                    <Button small variant="phu" onClick={() => setDialog({ editing: r })}>Sửa</Button>
                    <ActionButton small variant="phu" action={() => api.put(`/loai-cong-viec/${r.id}`, { trangThai: r.trangThai === 'DANG_DUNG' ? 'NGUNG_DUNG' : 'DANG_DUNG' })} onDone={state.reload}>
                      {r.trangThai === 'DANG_DUNG' ? 'Ngừng dùng' : 'Dùng lại'}
                    </ActionButton>
                    <ActionButton small variant="phu" confirm={`Xóa loại công việc ${r.ma} lập nhầm?`} action={() => api.delete(`/loai-cong-viec/${r.id}`)} onDone={state.reload}>Xóa</ActionButton>
                  </span>
                ),
              } satisfies Column<WorkTypeRow>]
            : []),
        ];
        return (
          <>
            <p className="ui-chu-phu">Danh mục dùng chung toàn công ty. Phần mềm chỉ nạp sẵn các nhóm làm ví dụ; loại công việc cụ thể do phòng kỹ thuật, phòng kế hoạch nhập. Đây là danh mục quản trị nội bộ, không phải danh mục định mức nhà nước.</p>
            {canEdit && <FormActions><Button onClick={() => setDialog({ editing: null })}>Thêm loại công việc</Button></FormActions>}
            <DataTable caption="Danh mục loại công việc" columns={cols} rows={rows} rowKey={(r) => r.id} rowTone={(r) => (r.trangThai === 'NGUNG_DUNG' ? 'loi' : undefined)} empty={{ title: 'Chưa có loại công việc nào.' }} />
            {dialog && <WorkTypeDialog rows={rows} editing={dialog.editing} onSaved={state.reload} onClose={() => setDialog(null)} />}
          </>
        );
      }}
    </Status>
  );
}

// ---------------------------------------------------------------- Gắn dòng BOQ

function BoqLinkEditor({ contractId, projectId, me, types }: { contractId: string; projectId: string; me: MeWithId | null; types: WorkTypeRow[] }) {
  const state = useLoad(() => api.get<BoqLinkList>(`/hop-dong/${contractId}/boq-loai-cong-viec`), [contractId]);
  const norms = useLoad(() => api.get<{ phienBan: NormView[] }>(`/hop-dong/${contractId}/dinh-muc-hao-phi`), [contractId]);
  const [edits, setEdits] = useState<Record<string, BoqEdit> | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = me === null || canDo(me, 'NANG_SUAT_SUA', projectId);
  const options = assignableWorkTypes(types);
  return (
    <Status state={state}>
      {(list) => {
        const current = edits ?? initialBoqEdits(list.dong);
        const set = (key: string, patch: Partial<BoqEdit>) => { setEdits({ ...current, [key]: { ...(current[key] ?? { loaiCongViecId: '', heSo: '1' }), ...patch } }); setNotice(null); };
        type R = BoqLinkList['dong'][number];
        const cols: Column<R>[] = [
          { key: 'ma', header: 'Mã dòng', render: (r) => r.maDong ?? '—' },
          { key: 'nd', header: 'Nội dung', wide: true, render: (r) => r.noiDung },
          { key: 'dv', header: 'Đơn vị dòng', render: (r) => r.donViDong ?? '—' },
          {
            key: 'lcv', header: 'Loại công việc', render: (r) => canEdit ? (
              <select aria-label={`Loại công việc của dòng ${r.maDong ?? r.noiDung}`} value={current[r.dongBoqKey]?.loaiCongViecId ?? ''} onChange={(e) => set(r.dongBoqKey, { loaiCongViecId: e.target.value })}>
                <option value="">— chưa gắn —</option>
                {options.map((t) => <option key={t.id} value={t.id}>{`${t.ma} ${t.ten} (${t.donViChuan ?? ''})`}</option>)}
              </select>
            ) : (r.daGan ? `${r.daGan.maLoaiCongViec} ${r.daGan.tenLoaiCongViec}` : '—'),
          },
          {
            key: 'hs', header: 'Hệ số quy đổi', render: (r) => canEdit ? (
              <input className="ui-o-luoi" aria-label={`Hệ số quy đổi của dòng ${r.maDong ?? r.noiDung}`} inputMode="decimal" value={current[r.dongBoqKey]?.heSo ?? ''} onChange={(e) => set(r.dongBoqKey, { heSo: e.target.value })} disabled={!current[r.dongBoqKey]?.loaiCongViecId} />
            ) : (r.daGan ? formatQuantity(r.daGan.heSoQuyDoi) : '—'),
          },
          {
            key: 'gy', header: 'Gợi ý', render: (r) => r.goiY ? (
              <span>
                {`${r.goiY.maLoaiCongViec} ${r.goiY.tenLoaiCongViec} — ${r.goiY.lyDo} (đã dùng ${r.goiY.soLanDaDung} lần)`}
                {r.goiY.khacDonViChuan && <strong> · khác đơn vị chuẩn, xem lại hệ số</strong>}
                {canEdit && !current[r.dongBoqKey]?.loaiCongViecId && (
                  <> <Button small variant="phu" onClick={() => set(r.dongBoqKey, { loaiCongViecId: r.goiY!.loaiCongViecId, heSo: rateToInput(r.goiY!.heSoQuyDoiGoiY) })}>Dùng gợi ý</Button></>
                )}
              </span>
            ) : '',
          },
        ];
        const suggestable = list.dong.filter((r) => !r.daGan && r.goiY).length;
        const save = async () => {
          const { payload, errors: errs } = boqSavePayload(list.dong, current);
          setErrors(errs);
          if (errs.length) throw new Error('Còn ô hệ số chưa đúng; xem các dòng báo lỗi.');
          if (!payload) { setNotice('Không có thay đổi nào để lưu.'); return null; }
          const r = await api.put<BoqLinkList>(`/hop-dong/${contractId}/boq-loai-cong-viec`, payload);
          setNotice(`Đã lưu ${payload.dong.length} dòng.`);
          return r;
        };
        return (
          <>
            {canEdit && (
              <FormActions>
                {suggestable > 0 && (
                  <Button variant="phu" onClick={() => { const r = applySuggestions(list.dong, current); setEdits(r.edits); setNotice(`Đã điền gợi ý vào ${r.filled} dòng chưa gắn — kiểm tra rồi bấm Lưu.`); }}>
                    Điền tất cả gợi ý ({suggestable})
                  </Button>
                )}
                <ActionButton action={save} onDone={(r) => { if (r) { setEdits(null); state.reload(); } }}>Lưu gắn loại công việc</ActionButton>
              </FormActions>
            )}
            {notice && <Notice tone="dat">{notice}</Notice>}
            {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
            <p className="ui-chu-phu">Một dòng BOQ một loại công việc. Hệ số quy đổi: số đơn vị chuẩn của loại công việc trên một đơn vị của dòng BOQ (mặc định 1). Gợi ý lấy theo mã, tên trùng với dòng đã gắn ở hợp đồng khác — chỉ là gợi ý, người gắn xác nhận.</p>
            <DataTable caption="Dòng BOQ và loại công việc" columns={cols} rows={list.dong} rowKey={(r) => r.dongBoqKey} empty={{ title: 'Hợp đồng chưa có dòng BOQ.' }} />
            <Collapsible title="Định mức ghi đè theo dòng BOQ của hợp đồng">
              <BoqNormsSection contractId={contractId} versionId={list.phienBanId} lines={list.dong} me={me} canEdit={canEdit} state={norms} types={types} />
            </Collapsible>
          </>
        );
      }}
    </Status>
  );
}

function BoqTab({ me }: { me: MeWithId | null }) {
  const projects = useLoad(() => api.get<{ id: string; code: string; name: string }[]>('/du-an'), []);
  const types = useWorkTypes();
  const [projectId, setProjectId] = useState('');
  const [contractId, setContractId] = useState('');
  const contracts = useLoad(() => (projectId ? api.get<{ id: string; number: string; title: string | null; direction: string }[]>(`/du-an/${projectId}/hop-dong`) : Promise.resolve([])), [projectId]);
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Dự án" value={projectId} onChange={(e) => { setProjectId(e.target.value); setContractId(''); }}>
          <option value="">— chọn —</option>
          {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{`${p.code} ${p.name}`}</option>)}
        </SelectInput>
        <SelectInput label="Hợp đồng" value={contractId} onChange={(e) => setContractId(e.target.value)} disabled={!projectId}>
          <option value="">— chọn —</option>
          {(contracts.data ?? []).map((c) => <option key={c.id} value={c.id}>{`${c.number}${c.title ? ` — ${c.title}` : ''}`}</option>)}
        </SelectInput>
      </div>
      {!contractId ? <p className="ui-chu-phu">Chọn dự án và hợp đồng để gắn dòng BOQ với loại công việc.</p> : <BoqLinkEditor key={contractId} contractId={contractId} projectId={projectId} me={me} types={types.data ?? []} />}
    </>
  );
}

// ---------------------------------------------------------------- Định mức hao phí nội bộ

function NormTable({ caption, rows, onOpen, boqLabel }: { caption: string; rows: NormView[]; onOpen?: (n: NormView) => void; boqLabel?: (key: string | null) => string }) {
  const cols: Column<NormView>[] = [
    boqLabel
      ? { key: 'dong', header: 'Dòng BOQ', render: (n) => boqLabel(n.dongBoqKey) }
      : { key: 'lcv', header: 'Loại công việc', wide: true, render: (n) => `${n.maLoaiCongViec ?? ''} ${n.tenLoaiCongViec ?? ''}`.trim() },
    { key: 'pb', header: 'Phiên bản', numeric: true, render: (n) => n.phienBan },
    { key: 'tt', header: 'Trạng thái', render: (n) => <>{<StatusBadge tone={NORM_STATUS_TONES[n.trangThai]}>{NORM_STATUS_LABELS[n.trangThai]}</StatusBadge>}{n.dangHieuLuc && <> <StatusBadge tone="tin">Đang hiệu lực</StatusBadge></>}</> },
    { key: 'tn', header: 'Từ ngày', render: (n) => formatDate(n.tuNgay) },
    { key: 'gc', header: 'Giờ công/đv', numeric: true, render: (n) => `${formatQuantity(n.haoPhiNhanCong)}${n.donViChuan ? ` /${n.donViChuan}` : ''}` },
    { key: 'may', header: 'Máy/đv', render: (n) => n.may.map((m) => `${m.loaiMay}: ${formatQuantity(m.haoPhi)} ${MACHINE_UNIT_LABELS[m.donVi]}`).join('; ') || '—' },
    { key: 'ng', header: 'Nguồn', render: (n) => (n.nguon === 'BO_THAM_KHAO' ? `Bộ ${n.maBoThamKhao ?? ''}` : (n.ghiChuNguon ?? NORM_SOURCE_LABELS[n.nguon])) },
    ...(onOpen ? [{ key: 'xem', header: 'Mở', render: (n: NormView) => <Button small variant="phu" onClick={() => onOpen(n)}>Xem</Button> } satisfies Column<NormView>] : []),
  ];
  return <DataTable caption={caption} columns={cols} rows={rows} rowKey={(n) => n.id} empty={{ title: 'Chưa có phiên bản định mức nào.' }} />;
}

/** Đích của form định mức: theo loại công việc toàn công ty, hoặc ghi đè theo dòng BOQ của một hợp đồng (M21-10c). */
type NormTarget = { kind: 'LOAI_CONG_VIEC' } | { kind: 'DONG_BOQ'; contractId: string; lines: BoqLinkList['dong'] };
type BoqLine = BoqLinkList['dong'][number];
const boqLineLabel = (l: BoqLine) => `${l.maDong ?? '(không mã)'} — ${l.noiDung}${l.donViDong ? ` (${l.donViDong})` : ''}`;

function NormForm({ types, sets, list, editing, onSaved, onClose, target = { kind: 'LOAI_CONG_VIEC' } }: { types: WorkTypeRow[]; sets: ReferenceSetFull[]; list: NormView[]; editing: NormView | null; onSaved: (n: NormView) => void; onClose: () => void; target?: NormTarget }) {
  const machineConfig = useLoad(() => api.get<{ danhMucLoaiMay: string[] }>('/cau-hinh-may-thi-cong').catch(() => ({ danhMucLoaiMay: [] as string[] })), []);
  const [d, setD] = useState<NormDraft>(
    editing ? normDraftFrom(editing) : { loaiCongViecId: '', tuNgay: todayIso(), haoPhiNhanCong: '', may: [], nguon: 'NHAP_TAY', maBoThamKhao: '', lyDo: '', ghiChu: '' },
  );
  const [boqLineKey, setBoqLineKey] = useState(editing?.dongBoqKey ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const isBoq = target.kind === 'DONG_BOQ';
  const line = isBoq ? (target.lines.find((l) => l.dongBoqKey === boqLineKey) ?? null) : null;
  const others = list.filter((n) => n.id !== editing?.id);
  const workTypeId = isBoq ? (editing?.loaiCongViecId ?? line?.daGan?.loaiCongViecId ?? '') : (editing?.loaiCongViecId ?? d.loaiCongViecId);
  const needsReason = isBoq ? (boqLineKey ? hasApprovedBoqNorm(others, boqLineKey) : false) : (workTypeId ? hasApprovedNorm(others, workTypeId) : false);
  const approvedSets = sets.filter((s) => s.trangThai === 'DA_DUYET' && s.loaiCongViecId === workTypeId);
  const machineTypes = machineConfig.data?.danhMucLoaiMay ?? [];
  const setMachine = (i: number, patch: Partial<NormDraft['may'][number]>) => setD({ ...d, may: d.may.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const useSet = (code: string) => {
    const s = approvedSets.find((x) => x.ma === code);
    if (!s) return setD({ ...d, maBoThamKhao: code });
    const labor = s.giaTri.find((v) => v.loai === 'GIO_CONG_TREN_DV')?.haoPhi ?? null;
    const machines = s.giaTri.filter((v) => v.loai === 'GIO_MAY_TREN_DV' && v.loaiMay && v.haoPhi).map((v) => ({ loaiMay: v.loaiMay!, donVi: 'GIO_MAY' as const, haoPhi: rateToInput(v.haoPhi) }));
    setD({ ...d, maBoThamKhao: code, haoPhiNhanCong: labor ? rateToInput(labor) : d.haoPhiNhanCong, may: machines.length ? machines : d.may });
  };
  const submit = () => {
    const { body, errors: errs } = isBoq ? boqNormPayload(d, boqLineKey, { creating: !editing, needsReason }) : normPayload(d, { creating: !editing, needsReason });
    setErrors(errs);
    if (!body) return Promise.reject(new Error('Định mức chưa hợp lệ; xem các dòng báo lỗi.'));
    if (editing) return api.put<NormView>(`/dinh-muc-hao-phi/${editing.id}`, body);
    return target.kind === 'DONG_BOQ' ? api.post<NormView>(`/hop-dong/${target.contractId}/dinh-muc-hao-phi`, body) : api.post<NormView>('/dinh-muc-hao-phi', body);
  };
  const editingLabel = editing && isBoq ? (target.lines.find((l) => l.dongBoqKey === editing.dongBoqKey)?.maDong ?? 'dòng BOQ') : (editing?.maLoaiCongViec ?? '');
  const title = editing
    ? `Sửa nháp định mức ${editingLabel} — phiên bản ${editing.phienBan}`
    : isBoq ? 'Lập định mức ghi đè cho dòng BOQ' : 'Lập phiên bản định mức hao phí';
  return (
    <Dialog open title={title} onClose={onClose}>
      {isBoq && !editing && (
        <SelectInput label="Dòng BOQ" required value={boqLineKey} onChange={(e) => { setBoqLineKey(e.target.value); setD({ ...d, maBoThamKhao: '' }); }}>
          <option value="">— chọn —</option>
          {target.lines.map((l) => <option key={l.dongBoqKey} value={l.dongBoqKey} disabled={hasOpenBoqNorm(list, l.dongBoqKey)}>{`${boqLineLabel(l)}${hasOpenBoqNorm(list, l.dongBoqKey) ? ' — đang có bản nháp/chờ duyệt' : ''}`}</option>)}
        </SelectInput>
      )}
      {isBoq && line && (
        line.daGan
          ? <p className="ui-chu-phu">{`Loại công việc đã gắn: ${line.daGan.maLoaiCongViec} ${line.daGan.tenLoaiCongViec} — hao phí ghi trên một ${line.daGan.donViChuan ?? 'đơn vị chuẩn'} (hệ số quy đổi ${formatQuantity(line.daGan.heSoQuyDoi)}).`}</p>
          : <Notice tone="cho">Dòng BOQ này chưa gắn loại công việc: vẫn lập được định mức ghi đè, nhưng nên gắn loại công việc trước để quy đổi về đơn vị chuẩn và lấy được bộ số liệu tham khảo.</Notice>
      )}
      {!isBoq && !editing && (
        <SelectInput label="Loại công việc" required value={d.loaiCongViecId} onChange={(e) => setD({ ...d, loaiCongViecId: e.target.value, maBoThamKhao: '' })}>
          <option value="">— chọn —</option>
          {assignableWorkTypes(types).map((t) => <option key={t.id} value={t.id}>{`${t.ma} ${t.ten} (${t.donViChuan ?? ''})`}</option>)}
        </SelectInput>
      )}
      <DateInput label="Hiệu lực từ ngày" value={d.tuNgay} onChange={(e) => setD({ ...d, tuNgay: e.target.value })} />
      <SelectInput label="Nguồn số liệu" value={d.nguon} onChange={(e) => setD({ ...d, nguon: e.target.value as NormDraft['nguon'] })}>
        <option value="NHAP_TAY">Nhập tay</option>
        <option value="BO_THAM_KHAO">Lấy từ bộ số liệu tham khảo đã duyệt</option>
      </SelectInput>
      {d.nguon === 'BO_THAM_KHAO' && (
        <SelectInput label="Bộ số liệu tham khảo" value={d.maBoThamKhao} onChange={(e) => useSet(e.target.value)} hint={approvedSets.length ? 'Chọn bộ sẽ điền sẵn giờ công/đv và giờ máy/đv của bộ; vẫn sửa được.' : (isBoq && !workTypeId ? 'Dòng BOQ chưa gắn loại công việc nên chưa có bộ để chọn.' : 'Loại công việc này chưa có bộ đã duyệt.')}>
          <option value="">— chọn —</option>
          {approvedSets.map((s) => <option key={s.id} value={s.ma}>{`${s.ma} (${formatDate(s.tuNgay)} – ${formatDate(s.denNgay)}, ${daysWithDataOf(s)} ngày)`}</option>)}
        </SelectInput>
      )}
      <TextInput label="Giờ công/đv (đơn vị chuẩn)" required inputMode="decimal" value={d.haoPhiNhanCong} onChange={(e) => setD({ ...d, haoPhiNhanCong: e.target.value })} />
      <fieldset className="ui-nhom-o">
        <legend>Hao phí máy theo loại máy</legend>
        {d.may.map((m, i) => (
          <div className="ui-luoi-o" key={i}>
            <SelectInput label={`Loại máy dòng ${i + 1}`} value={m.loaiMay} onChange={(e) => setMachine(i, { loaiMay: e.target.value })}>
              <option value="">— chọn —</option>
              {[...new Set([...machineTypes, ...(m.loaiMay ? [m.loaiMay] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
            </SelectInput>
            <SelectInput label={`Đơn vị dòng ${i + 1}`} value={m.donVi} onChange={(e) => setMachine(i, { donVi: e.target.value as 'GIO_MAY' | 'CA' })}>
              <option value="GIO_MAY">Giờ máy/đv</option>
              <option value="CA">Ca/đv</option>
            </SelectInput>
            <TextInput label={`Hao phí máy dòng ${i + 1}`} inputMode="decimal" value={m.haoPhi} onChange={(e) => setMachine(i, { haoPhi: e.target.value })} />
            <Button small variant="phu" onClick={() => setD({ ...d, may: d.may.filter((_, j) => j !== i) })}>Bỏ dòng {i + 1}</Button>
          </div>
        ))}
        <Button small variant="phu" onClick={() => setD({ ...d, may: [...d.may, { loaiMay: '', donVi: 'GIO_MAY', haoPhi: '' }] })}>Thêm dòng máy</Button>
      </fieldset>
      <TextInput label={needsReason ? 'Lý do điều chỉnh' : 'Lý do điều chỉnh (khi đã có bản duyệt)'} required={needsReason} value={d.lyDo} onChange={(e) => setD({ ...d, lyDo: e.target.value })} />
      <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => setD({ ...d, ghiChu: e.target.value })} />
      {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        <ActionButton action={submit} onDone={(r) => { onSaved(r as NormView); onClose(); }}>Lưu nháp</ActionButton>
      </FormActions>
    </Dialog>
  );
}

/** Đích nhập Excel: theo loại công việc toàn công ty (mặc định) hoặc ghi đè theo mã dòng BOQ của một hợp đồng (M21-10c). */
type ImportTarget = { kind: 'LOAI_CONG_VIEC' } | { kind: 'DONG_BOQ'; contractId: string; versionId: string | null };

function NormImportDialog({ onDone, onClose, target = { kind: 'LOAI_CONG_VIEC' } }: { onDone: () => void; onClose: () => void; target?: ImportTarget }) {
  const isBoq = target.kind === 'DONG_BOQ';
  const [file, setFile] = useState<File | null>(null);
  const [opts, setOpts] = useState({ ngayHieuLuc: todayIso(), lyDo: '' });
  const [result, setResult] = useState<NormImportResult | null>(null);
  const run = async (write: boolean) => {
    const form = new FormData();
    form.append('tep', file!);
    const q = new URLSearchParams({
      ngayHieuLuc: opts.ngayHieuLuc,
      ...(opts.lyDo.trim() ? { lyDo: opts.lyDo.trim() } : {}),
      ...(target.kind === 'DONG_BOQ' && target.versionId ? { phienBanId: target.versionId } : {}),
      ...(write ? { ghi: '1' } : {}),
    });
    const base = target.kind === 'DONG_BOQ' ? `/hop-dong/${target.contractId}/dinh-muc-hao-phi/nhap-excel` : '/dinh-muc-hao-phi/nhap-excel';
    const r = await api.upload<NormImportResult>(`${base}?${q.toString()}`, form);
    setResult(r);
    if (r.daGhi) onDone();
    return r;
  };
  return (
    <Dialog open title={isBoq ? 'Nhập định mức ghi đè theo dòng BOQ từ Excel' : 'Nhập định mức hao phí từ Excel'} onClose={onClose}>
      {isBoq ? (
        <p className="ui-chu-phu">
          Dùng <a href="#" onClick={(e) => { e.preventDefault(); void downloadFile('/tep-mau-dinh-muc-hao-phi?phamVi=DONG_BOQ', 'mau-dinh-muc-hao-phi-boq.xlsx'); }}>tệp mẫu</a>: mỗi dòng một mã dòng BOQ của hợp đồng này (nhiều loại máy thì nhiều dòng cùng mã). Mỗi dòng BOQ thành một phiên bản nháp, chưa có hiệu lực cho tới khi được duyệt.
        </p>
      ) : (
        <p className="ui-chu-phu">
          Dùng <a href="#" onClick={(e) => { e.preventDefault(); void downloadFile('/tep-mau-dinh-muc-hao-phi', 'mau-dinh-muc-hao-phi-loai-cong-viec.xlsx'); }}>tệp mẫu</a>: mỗi dòng một mã loại công việc (nhiều loại máy thì nhiều dòng cùng mã). Mỗi loại công việc thành một phiên bản nháp, chưa có hiệu lực cho tới khi được duyệt.
        </p>
      )}
      <TextInput label="Tệp Excel định mức" type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
      <DateInput label="Ngày hiệu lực khi tệp không ghi" value={opts.ngayHieuLuc} onChange={(e) => { setOpts({ ...opts, ngayHieuLuc: e.target.value }); setResult(null); }} />
      <TextInput label={isBoq ? 'Lý do điều chỉnh (bắt buộc với dòng đã có bản duyệt)' : 'Lý do điều chỉnh (bắt buộc với loại đã có bản duyệt)'} value={opts.lyDo} onChange={(e) => { setOpts({ ...opts, lyDo: e.target.value }); setResult(null); }} />
      {result && (
        <Notice tone={result.loi.length ? 'loi' : 'dat'}>
          {result.daGhi ? `Đã tạo ${result.daTaoIds.length} phiên bản nháp. ` : 'Đọc thử: '}
          {result.soDinhMuc} {isBoq ? 'dòng BOQ' : 'loại công việc'} hợp lệ từ {result.soDongDoc} dòng ở trang "{result.trangTinh}".
          {result.loi.length > 0 && <span> {result.loi.slice(0, 10).join(' ')}{result.loi.length > 10 ? ` (còn ${result.loi.length - 10} lỗi)` : ''}</span>}
        </Notice>
      )}
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        {file && <ActionButton variant="phu" action={() => run(false)}>Đọc thử</ActionButton>}
        {file && result && !result.daGhi && result.loi.length === 0 && result.soDinhMuc > 0 && <ActionButton action={() => run(true)}>Ghi các phiên bản nháp</ActionButton>}
      </FormActions>
    </Dialog>
  );
}

function NormDetail({ norm, me, onChanged, onEdit, heading }: { norm: NormView; me: MeWithId | null; onChanged: (n: NormView) => void; onEdit: () => void; heading?: string }) {
  const [dialog, setDialog] = useState<'tra-lai' | 'huy' | null>(null);
  const canEdit = me === null || canDo(me, 'NANG_SUAT_SUA', norm.duAnId);
  const canApprove = me === null || canDo(me, 'NANG_SUAT_DUYET', norm.duAnId);
  const own = isOwnSubmission(norm, me?.id ?? null);
  return (
    <Card>
      <h3>{`${heading ?? `${norm.maLoaiCongViec ?? ''} ${norm.tenLoaiCongViec ?? ''}`} — phiên bản ${norm.phienBan}`}</h3>
      <p>
        <StatusBadge tone={NORM_STATUS_TONES[norm.trangThai]}>{NORM_STATUS_LABELS[norm.trangThai]}</StatusBadge>
        {` Hiệu lực từ ${formatDate(norm.tuNgay)} · giờ công/đv ${formatQuantity(norm.haoPhiNhanCong)}`}
        {norm.may.length > 0 && ` · máy: ${norm.may.map((m) => `${m.loaiMay} ${formatQuantity(m.haoPhi)} ${MACHINE_UNIT_LABELS[m.donVi]}/đv`).join('; ')}`}
      </p>
      <p className="ui-chu-phu">
        {`Nguồn: ${norm.nguon === 'BO_THAM_KHAO' ? `bộ số liệu ${norm.maBoThamKhao ?? ''}` : (norm.ghiChuNguon ?? 'nhập tay')}`}
        {norm.lyDo ? ` · lý do: ${norm.lyDo}` : ''}
        {norm.tenNguoiLap ? ` · người lập: ${norm.tenNguoiLap}` : ''}
        {norm.tenNguoiTrinh ? ` · người trình: ${norm.tenNguoiTrinh}` : ''}
        {norm.tenNguoiDuyet ? ` · người duyệt: ${norm.tenNguoiDuyet} (${formatDate(norm.duyetLuc)})` : ''}
      </p>
      {norm.lyDoTraLai && norm.trangThai === 'NHAP' && <Notice tone="cho">Bị trả lại: {norm.lyDoTraLai}</Notice>}
      {norm.lyDoHuy && <Notice tone="loi">Đã hủy: {norm.lyDoHuy}</Notice>}
      {norm.trangThai === 'DA_DUYET' && <p className="ui-chu-phu">Bản đã duyệt không sửa; muốn thay đổi hãy lập phiên bản mới có hiệu lực từ ngày mới.</p>}
      <FormActions>
        {norm.trangThai === 'NHAP' && canEdit && (
          <>
            <Button variant="phu" onClick={onEdit}>Sửa nháp</Button>
            <ActionButton action={() => api.post<NormView>(`/dinh-muc-hao-phi/${norm.id}/trinh-duyet`)} onDone={(r) => onChanged(r as NormView)}>Trình duyệt</ActionButton>
          </>
        )}
        {norm.trangThai === 'CHO_DUYET' && canApprove && !own && (
          <>
            <ActionButton action={() => api.post<NormView>(`/dinh-muc-hao-phi/${norm.id}/duyet`)} onDone={(r) => onChanged(r as NormView)}>Duyệt</ActionButton>
            <Button variant="phu" onClick={() => setDialog('tra-lai')}>Trả lại</Button>
          </>
        )}
        {norm.trangThai === 'CHO_DUYET' && canApprove && own && <span className="ui-chu-phu">Người lập, người trình không tự duyệt.</span>}
        {(norm.trangThai === 'NHAP' || norm.trangThai === 'CHO_DUYET') && canEdit && <Button variant="phu" onClick={() => setDialog('huy')}>Hủy phiên bản</Button>}
      </FormActions>
      {dialog === 'tra-lai' && <ReasonDialog title="Trả lại định mức" label="Lý do trả lại" onSubmit={(lyDo) => api.post<NormView>(`/dinh-muc-hao-phi/${norm.id}/tra-lai`, { lyDo }).then(onChanged)} onClose={() => setDialog(null)} />}
      {dialog === 'huy' && <ReasonDialog title="Hủy phiên bản định mức" label="Lý do hủy" onSubmit={(lyDo) => api.post<NormView>(`/dinh-muc-hao-phi/${norm.id}/huy`, { lyDo }).then(onChanged)} onClose={() => setDialog(null)} />}
    </Card>
  );
}

/**
 * M21-10c: định mức ghi đè theo dòng BOQ của hợp đồng (docs/54 mục 3.1, 4.5) — bảng phiên bản, chi tiết với trình – duyệt – trả lại – hủy,
 * lập tay hoặc từ bộ tham khảo đã duyệt của loại công việc đã gắn, nhập Excel theo mã dòng BOQ. Quyền theo dự án của hợp đồng.
 */
function BoqNormsSection({ contractId, versionId, lines, me, canEdit, state, types }: {
  contractId: string; versionId: string | null; lines: BoqLine[]; me: MeWithId | null; canEdit: boolean; state: Loaded<{ phienBan: NormView[] }>; types: WorkTypeRow[];
}) {
  const sets = useLoad(() => api.get<ReferenceSetFull[]>('/bo-tham-khao?trangThai=DA_DUYET').catch(() => [] as ReferenceSetFull[]), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: NormView | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const labelOf = (key: string | null) => lines.find((l) => l.dongBoqKey === key)?.maDong ?? '—';
  return (
    <>
      <p className="ui-chu-phu">Định mức riêng cho một dòng BOQ của hợp đồng này, được dùng trước định mức theo loại công việc. Bản đã duyệt không sửa; thay đổi là phiên bản mới có hiệu lực từ ngày mới. Người lập không tự duyệt.</p>
      {canEdit && (
        <FormActions>
          <Button onClick={() => setForm({ editing: null })}>Lập định mức ghi đè</Button>
          <Button variant="phu" onClick={() => setImporting(true)}>Nhập Excel theo mã dòng BOQ</Button>
        </FormActions>
      )}
      <Status state={state}>
        {(n) => {
          const open = n.phienBan.find((x) => x.id === openId) ?? null;
          const openLine = open ? lines.find((l) => l.dongBoqKey === open.dongBoqKey) : undefined;
          return (
            <>
              <NormTable caption="Định mức ghi đè theo dòng BOQ" rows={n.phienBan} boqLabel={labelOf} onOpen={(x) => setOpenId(x.id)} />
              {open && <NormDetail norm={open} me={me} heading={`Dòng ${openLine ? boqLineLabel(openLine) : labelOf(open.dongBoqKey)}`} onChanged={() => state.reload()} onEdit={() => setForm({ editing: open })} />}
              {form && (
                <NormForm
                  types={types} sets={sets.data ?? []} list={n.phienBan} editing={form.editing} target={{ kind: 'DONG_BOQ', contractId, lines }}
                  onSaved={(x) => { setOpenId(x.id); state.reload(); }} onClose={() => setForm(null)}
                />
              )}
            </>
          );
        }}
      </Status>
      {importing && <NormImportDialog target={{ kind: 'DONG_BOQ', contractId, versionId }} onDone={state.reload} onClose={() => setImporting(false)} />}
    </>
  );
}

function NormsTab({ me }: { me: MeWithId | null }) {
  const types = useWorkTypes();
  const [filter, setFilter] = useState({ loaiCongViecId: '', trangThai: '' });
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  const state = useLoad(() => api.get<{ ngay: string; phienBan: NormView[] }>(`/dinh-muc-hao-phi${qs ? `?${qs}` : ''}`), [qs]);
  const sets = useLoad(() => api.get<ReferenceSetFull[]>('/bo-tham-khao?trangThai=DA_DUYET').catch(() => [] as ReferenceSetFull[]), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: NormView | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const canEdit = me === null || canDo(me, 'NANG_SUAT_SUA', null);
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Loại công việc" value={filter.loaiCongViecId} onChange={(e) => setFilter({ ...filter, loaiCongViecId: e.target.value })}>
          <option value="">Tất cả</option>
          {assignableWorkTypes(types.data ?? []).map((t) => <option key={t.id} value={t.id}>{`${t.ma} ${t.ten}`}</option>)}
        </SelectInput>
        <SelectInput label="Trạng thái" value={filter.trangThai} onChange={(e) => setFilter({ ...filter, trangThai: e.target.value })}>
          <option value="">Tất cả</option>
          {Object.entries(NORM_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
      </div>
      {canEdit && (
        <FormActions>
          <Button onClick={() => setForm({ editing: null })}>Lập phiên bản định mức</Button>
          <Button variant="phu" onClick={() => setImporting(true)}>Nhập Excel</Button>
        </FormActions>
      )}
      <p className="ui-chu-phu">Định mức quản trị nội bộ của 368 theo loại công việc, dùng chung mọi dự án (dòng BOQ có định mức riêng thì định mức riêng được dùng trước). Người lập không tự duyệt.</p>
      <Status state={state}>
        {(r) => {
          const open = r.phienBan.find((n) => n.id === openId) ?? null;
          return (
            <>
              <NormTable caption="Phiên bản định mức hao phí theo loại công việc" rows={r.phienBan} onOpen={(n) => setOpenId(n.id)} />
              {open && <NormDetail norm={open} me={me} onChanged={() => state.reload()} onEdit={() => setForm({ editing: open })} />}
              {form && <NormForm types={types.data ?? []} sets={sets.data ?? []} list={r.phienBan} editing={form.editing} onSaved={(n) => { setOpenId(n.id); state.reload(); }} onClose={() => setForm(null)} />}
            </>
          );
        }}
      </Status>
      {importing && <NormImportDialog onDone={state.reload} onClose={() => setImporting(false)} />}
    </>
  );
}

// ---------------------------------------------------------------- Thư viện bộ số liệu tham khảo

function ReferenceDetail({ id, me, types, onChanged }: { id: string; me: MeWithId | null; types: WorkTypeRow[]; onChanged: () => void }) {
  const state = useLoad(() => api.get<ReferenceSetDetail>(`/bo-tham-khao/${id}`), [id]);
  const [marks, setMarks] = useState<Record<string, string> | null>(null);
  const [conditions, setConditions] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dialog, setDialog] = useState<'tra-lai' | 'ngung' | null>(null);
  const done = () => { setMarks(null); setConditions(null); state.reload(); onChanged(); };
  return (
    <Status state={state}>
      {(s) => {
        const canEdit = (me === null || canDo(me, 'NANG_SUAT_SUA', s.duAnNguonId)) && s.trangThai === 'NHAP';
        const canApprove = me === null || canDo(me, 'NANG_SUAT_DUYET', s.duAnNguonId);
        const own = isOwnSubmission(s, me?.id ?? null);
        const currentMarks = marks ?? Object.fromEntries(s.ngayBiLoai.map((d) => [d.ngay, d.lyDo]));
        const toggle = (ngay: string, on: boolean) => {
          const next = { ...currentMarks };
          if (on) next[ngay] = next[ngay] ?? '';
          else delete next[ngay];
          setMarks(next);
        };
        type V = ReferenceSetDetail['giaTri'][number];
        const valueCols: Column<V>[] = [
          { key: 'l', header: 'Chỉ số', render: (v) => `${REFERENCE_KIND_LABELS[v.loai] ?? v.loai}${v.loaiMay ? ` — ${v.loaiMay}` : ''}` },
          { key: 'hp', header: 'Hao phí/đv', numeric: true, render: (v) => (v.loai === 'DON_GIA_TRUC_TIEP' ? '' : formatQuantity(v.haoPhi)) },
          { key: 'dg', header: 'Đơn giá (đồng/đv)', numeric: true, render: (v) => (v.loai !== 'DON_GIA_TRUC_TIEP' ? '' : v.donGia === null ? 'không được xem' : formatMoney(v.donGia)) },
          { key: 'kl', header: 'Khối lượng căn cứ', numeric: true, render: (v) => formatQuantity(v.khoiLuongCanCu) },
          { key: 'nd', header: 'Ngày có số liệu', numeric: true, render: (v) => v.soNgayCoSoLieu },
          { key: 'bl', header: 'Ngày bị loại', numeric: true, render: (v) => v.soNgayBiLoai },
        ];
        type D = ReferenceSetDetail['ngay'][number];
        const dayCols: Column<D>[] = [
          { key: 'n', header: 'Ngày', render: (d) => formatDate(d.ngay) },
          { key: 'kl', header: 'Khối lượng chuẩn', numeric: true, render: (d) => formatQuantity(d.khoiLuongChuan) },
          { key: 'gc', header: 'Giờ công', numeric: true, render: (d) => formatQuantity(d.gioCong) },
          { key: 'gdv', header: 'Giờ công/đv', numeric: true, render: (d) => formatQuantity(d.gioCongTrenDv) },
          {
            key: 'loai', header: 'Loại ngày bất thường', wide: true, render: (d) => canEdit ? (
              <span className="ui-hang-o">
                <CheckInput checked={d.ngay in currentMarks} onChange={(e) => toggle(d.ngay, e.target.checked)}>Loại ngày {formatDate(d.ngay)}</CheckInput>
                {d.ngay in currentMarks && <input aria-label={`Lý do loại ngày ${formatDate(d.ngay)}`} placeholder="Lý do (bắt buộc)" value={currentMarks[d.ngay] ?? ''} onChange={(e) => setMarks({ ...currentMarks, [d.ngay]: e.target.value })} />}
              </span>
            ) : d.biLoai ? `Bị loại: ${d.lyDo ?? ''}` : '',
          },
        ];
        const save = () => {
          const { loaiNgay, errors: errs } = excludedDaysPayload(currentMarks);
          setErrors(errs);
          if (!loaiNgay) return Promise.reject(new Error('Còn ngày bị loại chưa ghi lý do.'));
          return api.put(`/bo-tham-khao/${s.id}`, { loaiNgay, dieuKien: (conditions ?? s.dieuKien ?? '').trim() || null });
        };
        return (
          <Card>
            <h3>{`Bộ ${s.ma} — ${wtName(types, s.loaiCongViecId)}`}</h3>
            <p>
              <StatusBadge tone={REFERENCE_STATUS_TONES[s.trangThai]}>{REFERENCE_STATUS_LABELS[s.trangThai]}</StatusBadge>
              {` Số liệu từ ${formatDate(s.tuNgay)} đến ${formatDate(s.denNgay)} · tháng giá ${s.thangGia.slice(5, 7)}/${s.thangGia.slice(0, 4)}`}
              {s.nhanToThauPhu && <strong>{` · ${s.nhanToThauPhu}`}</strong>}
            </p>
            {s.lyDoTraLai && s.trangThai === 'NHAP' && <Notice tone="cho">Bị trả lại: {s.lyDoTraLai}</Notice>}
            {s.lyDoNgung && <Notice tone="loi">Ngừng dùng: {s.lyDoNgung}</Notice>}
            <DataTable caption={`Số liệu của bộ ${s.ma}`} columns={valueCols} rows={s.giaTri} rowKey={(v, i) => `${v.loai}|${v.loaiMay ?? ''}|${v.vatTuId ?? ''}|${i}`} empty={{ title: 'Bộ chưa có số liệu.' }} />
            {canEdit ? (
              <TextArea label="Điều kiện thi công (địa chất, mùa, biện pháp, cự ly…)" value={conditions ?? s.dieuKien ?? ''} onChange={(e) => setConditions(e.target.value)} />
            ) : (
              <p>Điều kiện thi công: {s.dieuKien ?? '—'}</p>
            )}
            <Collapsible title={`Ngày có số liệu (${s.ngay.length})`} defaultOpen={canEdit}>
              <DataTable caption={`Ngày số liệu của bộ ${s.ma}`} columns={dayCols} rows={s.ngay} rowKey={(d) => d.ngay} rowTone={(d) => (d.biLoai ? 'cho' : undefined)} empty={{ title: 'Không có ngày nào.' }} />
            </Collapsible>
            {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
            <FormActions>
              {canEdit && (
                <>
                  <ActionButton variant="phu" action={save} onDone={done}>Lưu và tính lại</ActionButton>
                  <ActionButton action={() => api.post(`/bo-tham-khao/${s.id}/trinh`)} onDone={done}>Trình duyệt</ActionButton>
                </>
              )}
              {s.trangThai === 'CHO_DUYET' && canApprove && !own && (
                <>
                  <ActionButton action={() => api.post(`/bo-tham-khao/${s.id}/duyet`)} onDone={done}>Duyệt</ActionButton>
                  <Button variant="phu" onClick={() => setDialog('tra-lai')}>Trả lại</Button>
                </>
              )}
              {s.trangThai === 'CHO_DUYET' && canApprove && own && <span className="ui-chu-phu">Người lập, người trình không tự duyệt.</span>}
              {s.trangThai === 'DA_DUYET' && canApprove && <Button variant="phu" onClick={() => setDialog('ngung')}>Ngừng dùng</Button>}
            </FormActions>
            {s.trangThai === 'DA_DUYET' && <p className="ui-chu-phu">Bộ đã duyệt không sửa; sai thì ngừng dùng và lập bộ mới.</p>}
            {dialog === 'tra-lai' && <ReasonDialog title="Trả lại bộ số liệu" label="Lý do trả lại" onSubmit={(lyDo) => api.post(`/bo-tham-khao/${s.id}/tra-lai`, { lyDo }).then(done)} onClose={() => setDialog(null)} />}
            {dialog === 'ngung' && <ReasonDialog title="Ngừng dùng bộ số liệu" label="Lý do ngừng dùng" onSubmit={(lyDo) => api.post(`/bo-tham-khao/${s.id}/ngung-dung`, { lyDo }).then(done)} onClose={() => setDialog(null)} />}
          </Card>
        );
      }}
    </Status>
  );
}

function ReferenceLibraryTab({ me, openId }: { me: MeWithId | null; openId: string | null }) {
  const types = useWorkTypes();
  const [filter, setFilter] = useState({ loaiCongViecId: '', trangThai: '' });
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]).toString();
  const state = useLoad(() => api.get<ReferenceSetFull[]>(`/bo-tham-khao${qs ? `?${qs}` : ''}`), [qs]);
  const [selected, setSelected] = useState<string | null>(openId);
  const typeRows = types.data ?? [];
  const cols: Column<ReferenceSetFull>[] = [
    { key: 'ma', header: 'Mã bộ', render: (s) => s.ma },
    { key: 'lcv', header: 'Loại công việc', wide: true, render: (s) => wtName(typeRows, s.loaiCongViecId) },
    { key: 'tt', header: 'Trạng thái', render: (s) => <StatusBadge tone={REFERENCE_STATUS_TONES[s.trangThai]}>{REFERENCE_STATUS_LABELS[s.trangThai]}</StatusBadge> },
    { key: 'ky', header: 'Khoảng số liệu', render: (s) => `${formatDate(s.tuNgay)} – ${formatDate(s.denNgay)}` },
    { key: 'gc', header: 'Giờ công/đv', numeric: true, render: (s) => formatQuantity(laborRateOf(s)) },
    { key: 'nd', header: 'Ngày có số liệu', numeric: true, render: (s) => daysWithDataOf(s) },
    { key: 'dk', header: 'Điều kiện', render: (s) => [s.dieuKien, s.nhanToThauPhu].filter(Boolean).join(' ') || '—' },
    { key: 'xem', header: 'Mở', render: (s) => <Button small variant="phu" onClick={() => setSelected(s.id)}>Xem</Button> },
  ];
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Loại công việc" value={filter.loaiCongViecId} onChange={(e) => setFilter({ ...filter, loaiCongViecId: e.target.value })}>
          <option value="">Tất cả</option>
          {assignableWorkTypes(typeRows).map((t) => <option key={t.id} value={t.id}>{`${t.ma} ${t.ten}`}</option>)}
        </SelectInput>
        <SelectInput label="Trạng thái" value={filter.trangThai} onChange={(e) => setFilter({ ...filter, trangThai: e.target.value })}>
          <option value="">Tất cả</option>
          {Object.entries(REFERENCE_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
      </div>
      <p className="ui-chu-phu">Bộ số liệu đề xuất khi kết thúc hạng mục (thẻ Năng suất của màn hình Sản lượng dự án). Chỉ bộ đã duyệt được dùng cho đấu thầu và lấy làm định mức; bộ nháp, chờ duyệt chỉ hiện với người xem được dự án nguồn.</p>
      <Status state={state}>
        {(list) => <DataTable caption="Thư viện bộ số liệu tham khảo" columns={cols} rows={list} rowKey={(s) => s.id} empty={{ title: 'Chưa có bộ số liệu tham khảo nào.' }} />}
      </Status>
      {selected && <ReferenceDetail key={selected} id={selected} me={me} types={typeRows} onChanged={state.reload} />}
    </>
  );
}

// ---------------------------------------------------------------- Trang

export function ProductivityCatalogPage({ tab, id }: { tab: CatalogTab; id: string | null }) {
  const me = useLoad(() => api.get<MeWithId>('/toi').catch(() => null), []);
  return (
    <>
      <Breadcrumb items={[{ label: 'Năng suất – danh mục' }]} />
      <PageHeader title="Năng suất – danh mục" />
      <Tabs label="Năng suất – danh mục" active={tab} items={CATALOG_TABS.map(([t, label]) => ({ id: t, label, href: href(`nang-suat/${t}`) }))} />
      <Card>
        {tab === 'loai-cong-viec' && <WorkTypesTab me={me.data} />}
        {tab === 'gan-boq' && <BoqTab me={me.data} />}
        {tab === 'dinh-muc' && <NormsTab me={me.data} />}
        {tab === 'bo-tham-khao' && <ReferenceLibraryTab me={me.data} openId={id} />}
      </Card>
    </>
  );
}

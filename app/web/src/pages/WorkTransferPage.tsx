// M30-7 (docs/63 mục 4.5, 6.4): Chuyển giao việc hàng loạt (máy chủ M30-6).
// Bước 1: người nguồn, lý do, tạm thời + ngày trả lại (mở từ lời nhắc thì điền sẵn người nguồn). Bước 2: bảng việc mở (chọn tất cả, lọc
// dự án), người mới từng dòng hoặc "một người cho tất cả". Bước 3: xem trước (cảnh báo quá tải, việc sẽ bị bỏ qua và lý do) → xác nhận.
// Danh sách các lô, chi tiết lô, nút "Trả lại" với lô tạm thời. Ai được chuyển giao của ai, việc riêng tư, BO_QUA do máy chủ quyết định.
import { useMemo, useState } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import {
  Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, EmptyState, FormActions, FormSection, Notice, PageHeader, SelectInput, Skeleton, StatusBadge, TextArea,
} from '../components/ui';
import { href } from '../router';
import { TASK_STATUS_LABELS, type WorkPerson } from '../work/model';
import { OverloadDialog } from '../work/OverloadDialog';
import { PersonSearch } from '../work/PersonSearch';
import {
  dayLabel, overloadFromError, overloadLines, pickKey, TRANSFER_KIND_LABELS, TRANSFER_REASON_LABELS, transferBody, transferPreset,
  type OverloadWarning, type TransferBatchDetail, type TransferBatchRow, type TransferDraft, type TransferKind, type TransferPreview, type TransferReason, type TransferSource,
} from '../work/workload';

export function WorkTransferPage({ id, lap }: { id: string | null; lap: boolean }) {
  if (lap) return <TransferWizard />;
  if (id) return <TransferBatchView id={id} />;
  return <TransferBatchList />;
}

const crumbs = (last: string) => [{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Chuyển giao việc', href: href('cong-viec/chuyen-giao') }, { label: last }];

function TransferBatchList() {
  const state = useLoad(() => api.get<TransferBatchRow[]>('/cong-viec/chuyen-giao'), []);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Chuyển giao việc' }]} />
      <PageHeader title="Chuyển giao việc" actions={<ButtonLink href={href('cong-viec/chuyen-giao/lap')}>Lập lô chuyển giao</ButtonLink>} />
      <p className="ui-chu-phu">Chuyển nhiều việc của một người (nghỉ phép, nghỉ việc, điều động) sang người khác trong một lần. Lô đã làm không sửa, không xóa; muốn trả lại thì lập lô trả lại.</p>
      {state.loading && !state.data && <Skeleton />}
      {state.error && <Notice tone="loi">{state.error}</Notice>}
      {state.data && (
        <DataTable
          caption="Các lô chuyển giao"
          rows={state.data}
          rowKey={(row) => row.id}
          empty={{ title: 'Chưa có lô chuyển giao nào.' }}
          columns={[
            { key: 'so', header: 'Số lô', render: (row) => <a href={href(`cong-viec/chuyen-giao/${row.id}`)}>{row.so}</a> },
            { key: 'nguon', header: 'Người nguồn', wide: true, render: (row) => row.nguon ?? '—' },
            { key: 'lyDo', header: 'Lý do', render: (row) => row.lyDoTen },
            { key: 'loai', header: 'Loại', render: (row) => batchKindText(row) },
            { key: 'so-viec', header: 'Đã chuyển / bỏ qua', numeric: true, render: (row) => `${row.soDaChuyen} / ${row.soBoQua}` },
            { key: 'luc', header: 'Lúc', render: (row) => new Date(row.luc).toLocaleString('vi-VN') },
          ]}
        />
      )}
    </section>
  );
}

function batchKindText(row: { tamThoi: boolean; ngayTraLai: string | null; traLaiLoId: string | null; daTraLaiBoiLo: { number: string } | null }): string {
  if (row.traLaiLoId) return 'Lô trả lại';
  if (row.tamThoi) return row.daTraLaiBoiLo ? `Tạm thời — đã trả lại (${row.daTraLaiBoiLo.number})` : `Tạm thời, trả lại ${row.ngayTraLai ? dayLabel(row.ngayTraLai).ngay : ''}`;
  return 'Chuyển hẳn';
}

// ---------------------------------------------------------------- Lập lô

function TransferWizard() {
  const preset = useMemo(() => transferPreset(window.location.hash), []);
  const [step, setStep] = useState<1 | 2 | 3>(preset.nguonId ? 2 : 1);
  const [draft, setDraft] = useState<TransferDraft>({
    nguonId: preset.nguonId ?? '', lyDo: 'NGHI_PHEP', ghiChu: '', tamThoi: false, ngayTraLai: '', donNghiId: preset.donNghiId ?? '', chon: {}, nguoiMoiChoTatCa: '',
  });
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [options, setOptions] = useState({ phoiHop: false, theoDoi: false, mauDinhKy: false });
  const [projectFilter, setProjectFilter] = useState('');
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [overload, setOverload] = useState<OverloadWarning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<TransferDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const sourceQuery = new URLSearchParams({ ...(options.phoiHop ? { phoiHop: '1' } : {}), ...(options.theoDoi ? { theoDoi: '1' } : {}), ...(options.mauDinhKy ? { mauDinhKy: '1' } : {}) }).toString();
  const source = useLoad(
    () => (draft.nguonId ? api.get<TransferSource>(`/cong-viec/chuyen-giao/nguon/${draft.nguonId}${sourceQuery ? `?${sourceQuery}` : ''}`) : Promise.resolve(null)),
    [draft.nguonId, sourceQuery],
  );
  const people = useLoad(() => api.get<WorkPerson[]>('/cong-viec/nguoi').catch(() => [] as WorkPerson[]), []);
  const targets = (people.data ?? []).filter((p) => p.id !== draft.nguonId);
  const projects = useLoad(() => api.get<{ id: string; code: string; name: string }[]>('/du-an').catch(() => []), []);
  const projectName = (pid: string | null) => {
    if (!pid) return 'Không gắn dự án';
    const p = (projects.data ?? []).find((x) => x.id === pid);
    return p ? `${p.code} — ${p.name}` : 'Dự án khác';
  };

  interface Row { key: string; kind: TransferKind; so: string | null; tieuDe: string; duAnId: string | null; trangThai: string | null; han: string | null; chuyenDuoc: boolean; lyDo: string | null }
  const rows: Row[] = source.data
    ? [
        ...source.data.viec.map((v) => ({ key: pickKey('THUC_HIEN', v.id), kind: 'THUC_HIEN' as const, so: v.so, tieuDe: v.tieuDe, duAnId: v.duAnId, trangThai: v.trangThai, han: v.han, chuyenDuoc: v.chuyenDuoc, lyDo: v.lyDoKhongChuyen })),
        ...source.data.thanhVien.map((v) => ({ key: pickKey(v.vaiTro, v.id), kind: v.vaiTro, so: v.so, tieuDe: v.tieuDe, duAnId: null, trangThai: v.trangThai, han: null, chuyenDuoc: v.chuyenDuoc, lyDo: v.lyDoKhongChuyen })),
        ...source.data.mauDinhKy.map((m) => ({ key: pickKey('MAU_DINH_KY', m.id), kind: 'MAU_DINH_KY' as const, so: null, tieuDe: m.tieuDe, duAnId: m.duAnId, trangThai: null, han: null, chuyenDuoc: true, lyDo: null })),
      ]
    : [];
  const shown = rows.filter((r) => !projectFilter || (projectFilter === 'none' ? r.duAnId === null : r.duAnId === projectFilter));
  const selectable = shown.filter((r) => r.chuyenDuoc);
  const allChecked = selectable.length > 0 && selectable.every((r) => r.key in draft.chon);
  const projectIds = [...new Set(rows.map((r) => r.duAnId))];

  const toggle = (key: string, on: boolean) => setDraft((d) => {
    const chon = { ...d.chon };
    if (on) chon[key] = chon[key] ?? '';
    else delete chon[key];
    return { ...d, chon };
  });
  const toggleAll = (on: boolean) => setDraft((d) => {
    const chon = { ...d.chon };
    for (const r of selectable) {
      if (on) chon[r.key] = chon[r.key] ?? '';
      else delete chon[r.key];
    }
    return { ...d, chon };
  });

  const goPreview = async () => {
    setError(null);
    const built = transferBody(draft);
    if ('error' in built) {
      setError(built.error);
      return;
    }
    setBusy(true);
    try {
      setPreview(await api.post<TransferPreview>('/cong-viec/chuyen-giao/xem-truoc', built.body));
      setStep(3);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const commit = async (confirmed: boolean) => {
    setError(null);
    const built = transferBody(draft, confirmed);
    if ('error' in built) {
      setError(built.error);
      return;
    }
    setBusy(true);
    try {
      const saved = await api.post<TransferBatchDetail>('/cong-viec/chuyen-giao', built.body);
      setOverload(null);
      window.location.hash = href(`cong-viec/chuyen-giao/${saved.id}`);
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
      <Breadcrumb items={crumbs('Lập lô')} />
      <PageHeader title="Lập lô chuyển giao" />
      <ol className="ui-thanh" aria-label="Các bước">
        {(['Người nguồn và lý do', 'Chọn việc và người mới', 'Xem trước và xác nhận'] as const).map((label, i) => (
          <li key={label} aria-current={step === i + 1 ? 'step' : undefined}>
            <StatusBadge tone={step === i + 1 ? 'tin' : step > i + 1 ? 'dat' : 'nhap'}>{`${i + 1}. ${label}`}</StatusBadge>
          </li>
        ))}
      </ol>
      {error && <Notice tone="loi">{error}</Notice>}

      {step === 1 && (
        <FormSection title="Bước 1 — Người nguồn và lý do">
          <div className="ui-dong-lap">
            <p>Người nguồn: <strong>{sourceName ?? source.data?.nguoi.hoTen ?? (draft.nguonId ? 'Đã chọn' : 'Chưa chọn')}</strong></p>
            <PersonSearch
              exclude={draft.nguonId ? [draft.nguonId] : []}
              actions={[{ label: 'Chọn', onPick: (p) => { set({ nguonId: p.id, chon: {}, donNghiId: '' }); setSourceName(p.hoTen); } }]}
            />
            <SelectInput label="Lý do" value={draft.lyDo} onChange={(e) => set({ lyDo: e.target.value as TransferReason })}>
              {Object.entries(TRANSFER_REASON_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
            </SelectInput>
            <CheckInput checked={draft.tamThoi} onChange={(e) => set({ tamThoi: e.target.checked, ngayTraLai: e.target.checked ? draft.ngayTraLai : '' })}>Tạm thời (sẽ trả lại người cũ)</CheckInput>
            {draft.tamThoi && <DateInput label="Ngày dự kiến trả lại" value={draft.ngayTraLai} onChange={(e) => set({ ngayTraLai: e.target.value })} hint="Đến ngày này phần mềm nhắc bạn trả việc; không tự chuyển lại." required />}
            {(source.data?.donNghi.length ?? 0) > 0 && (
              <SelectInput label="Đơn nghỉ liên quan" value={draft.donNghiId} onChange={(e) => set({ donNghiId: e.target.value })}>
                <option value="">Không gắn</option>
                {source.data!.donNghi.map((l) => <option key={l.id} value={l.id}>{`${dayLabel(l.tuNgay).ngay} – ${dayLabel(l.denNgay).ngay}`}</option>)}
              </SelectInput>
            )}
            {source.data?.nguoi.daNghiViec && <Notice tone="cho" passive>Người này đã nghỉ việc.</Notice>}
            <TextArea label="Ghi chú" value={draft.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
          </div>
          <FormActions>
            <Button disabled={!draft.nguonId || (draft.tamThoi && !draft.ngayTraLai)} onClick={() => setStep(2)}>Tiếp</Button>
            <ButtonLink variant="phu" href={href('cong-viec/chuyen-giao')}>Hủy</ButtonLink>
          </FormActions>
        </FormSection>
      )}

      {step === 2 && (
        <FormSection title={`Bước 2 — Việc mở của ${source.data?.nguoi.hoTen ?? 'người nguồn'}`}>
          {source.loading && !source.data && <Skeleton />}
          {source.error && <Notice tone="loi">{source.error}</Notice>}
          {source.data && (
            <div className="ui-dong-lap">
              <div className="ui-thanh ui-thanh-khung">
                <CheckInput checked={options.phoiHop} onChange={(e) => setOptions({ ...options, phoiHop: e.target.checked })}>Thêm việc phối hợp</CheckInput>
                <CheckInput checked={options.theoDoi} onChange={(e) => setOptions({ ...options, theoDoi: e.target.checked })}>Thêm việc theo dõi</CheckInput>
                <CheckInput checked={options.mauDinhKy} onChange={(e) => setOptions({ ...options, mauDinhKy: e.target.checked })}>Thêm mẫu việc định kỳ</CheckInput>
                <SelectInput label="Lọc dự án" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
                  <option value="">Mọi dự án</option>
                  {projectIds.map((pid) => <option key={pid ?? 'none'} value={pid ?? 'none'}>{projectName(pid)}</option>)}
                </SelectInput>
                <SelectInput label="Một người cho tất cả" value={draft.nguoiMoiChoTatCa} onChange={(e) => set({ nguoiMoiChoTatCa: e.target.value })}>
                  <option value="">Chọn từng dòng</option>
                  {targets.map((p) => <option key={p.id} value={p.id}>{p.hoTen}{p.tenDonVi ? ` — ${p.tenDonVi}` : ''}</option>)}
                </SelectInput>
              </div>
              {source.data.ghiChu.map((n) => <p key={n} className="ui-chu-phu">{n}</p>)}
              {rows.length === 0 ? (
                <EmptyState title="Người này không có việc mở nào." />
              ) : (
                <DataTable
                  caption="Việc mở của người nguồn"
                  rows={shown}
                  rowKey={(r) => r.key}
                  columns={[
                    {
                      key: 'chon',
                      header: 'Chọn',
                      render: (r) => (r.chuyenDuoc ? <CheckInput aria-label={`Chọn ${r.tieuDe}`} checked={r.key in draft.chon} onChange={(e) => toggle(r.key, e.target.checked)} /> : '—'),
                    },
                    { key: 'viec', header: 'Việc', wide: true, render: (r) => <>{r.so && <span className="ui-chu-phu">{r.so} </span>}{r.tieuDe}{!r.chuyenDuoc && r.lyDo && <div className="ui-chu-phu">Không chuyển được: {r.lyDo}</div>}</> },
                    { key: 'vaiTro', header: 'Vai trò', render: (r) => TRANSFER_KIND_LABELS[r.kind] },
                    { key: 'trangThai', header: 'Trạng thái', render: (r) => (r.trangThai ? TASK_STATUS_LABELS[r.trangThai] ?? r.trangThai : '—') },
                    { key: 'han', header: 'Hạn', render: (r) => (r.han ? dayLabel(r.han).ngay : '—') },
                    {
                      key: 'moi',
                      header: 'Người mới',
                      render: (r) => (r.key in draft.chon ? (
                        <SelectInput aria-label={`Người mới cho ${r.tieuDe}`} label="" value={draft.chon[r.key]} onChange={(e) => setDraft((d) => ({ ...d, chon: { ...d.chon, [r.key]: e.target.value } }))}>
                          <option value="">{draft.nguoiMoiChoTatCa ? 'Theo "một người cho tất cả"' : 'Chọn người'}</option>
                          {targets.map((p) => <option key={p.id} value={p.id}>{p.hoTen}</option>)}
                        </SelectInput>
                      ) : '—'),
                    },
                  ]}
                />
              )}
              {selectable.length > 0 && <CheckInput checked={allChecked} onChange={(e) => toggleAll(e.target.checked)}>Chọn tất cả ({selectable.length})</CheckInput>}
              <p className="ui-chu-phu">Đã chọn {Object.keys(draft.chon).length} dòng.</p>
            </div>
          )}
          <FormActions>
            <Button disabled={busy || Object.keys(draft.chon).length === 0} onClick={() => void goPreview()}>{busy ? 'Đang xem trước…' : 'Xem trước'}</Button>
            <Button variant="phu" onClick={() => setStep(1)}>Quay lại</Button>
          </FormActions>
        </FormSection>
      )}

      {step === 3 && preview && (
        <FormSection title="Bước 3 — Xem trước">
          <p>
            Người nguồn: <strong>{preview.nguon}</strong> · Lý do: {TRANSFER_REASON_LABELS[preview.lyDo]}
            {preview.tamThoi && preview.ngayTraLai && ` · Tạm thời, trả lại ${dayLabel(preview.ngayTraLai).ngay}`}
          </p>
          <PreviewBody preview={preview} />
          <FormActions>
            <Button disabled={busy || preview.dong.every((l) => l.ketQua === 'BO_QUA')} onClick={() => (preview.canXacNhanQuaTai ? setOverload(preview.canhBao) : void commit(false))}>
              {busy ? 'Đang chuyển…' : 'Xác nhận chuyển giao'}
            </Button>
            <Button variant="phu" onClick={() => setStep(2)}>Quay lại</Button>
          </FormActions>
        </FormSection>
      )}
      <OverloadDialog warnings={overload} busy={busy} confirmLabel="Vẫn chuyển giao" onConfirm={() => void commit(true)} onClose={() => setOverload(null)} />
    </section>
  );
}

function PreviewBody({ preview }: { preview: TransferPreview }) {
  const moved = preview.dong.filter((l) => l.ketQua === 'DA_CHUYEN').length;
  const skipped = preview.dong.length - moved;
  return (
    <>
      <p className="ui-chu-phu">{moved} dòng sẽ chuyển, {skipped} dòng bị bỏ qua.</p>
      {preview.canhBao.length > 0 && (
        <Notice tone="cho" title="Cảnh báo quá tải">
          {preview.canhBao.map((w) => <p key={w.nguoiId ?? ''}><strong>{w.hoTen}</strong>: {overloadLines(w).join(' ')}</p>)}
        </Notice>
      )}
      <DataTable
        caption="Dòng dự kiến"
        rows={preview.dong}
        rowKey={(l, i) => `${l.loai}-${l.id ?? i}-${i}`}
        rowTone={(l) => (l.ketQua === 'BO_QUA' ? 'cho' : undefined)}
        columns={[
          { key: 'viec', header: 'Việc', wide: true, render: (l) => <>{l.so && <span className="ui-chu-phu">{l.so} </span>}{l.tieuDe}</> },
          { key: 'loai', header: 'Vai trò', render: (l) => TRANSFER_KIND_LABELS[l.loai] },
          { key: 'moi', header: 'Người mới', render: (l) => l.nguoiMoi ?? '—' },
          { key: 'kq', header: 'Kết quả', render: (l) => (l.ketQua === 'DA_CHUYEN' ? <StatusBadge tone="dat">Sẽ chuyển</StatusBadge> : <><StatusBadge tone="cho">Bỏ qua</StatusBadge> <span className="ui-chu-phu">{l.lyDoBoQua}</span></>) },
        ]}
      />
    </>
  );
}

// ---------------------------------------------------------------- Chi tiết lô và trả lại

function TransferBatchView({ id }: { id: string }) {
  const state = useLoad(() => api.get<TransferBatchDetail>(`/cong-viec/chuyen-giao/${id}`), [id]);
  const [revert, setRevert] = useState<TransferPreview | null>(null);
  const [overload, setOverload] = useState<OverloadWarning[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const b = state.data;

  const openRevert = async () => {
    setError(null);
    setBusy(true);
    try {
      setRevert(await api.post<TransferPreview>(`/cong-viec/chuyen-giao/${id}/tra-lai/xem-truoc`, {}));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const doRevert = async (confirmed: boolean) => {
    setError(null);
    setBusy(true);
    try {
      const saved = await api.post<TransferBatchDetail>(`/cong-viec/chuyen-giao/${id}/tra-lai`, confirmed ? { xacNhanQuaTai: true } : {});
      setOverload(null);
      window.location.hash = href(`cong-viec/chuyen-giao/${saved.id}`);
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

  if (state.loading && !b) return <Skeleton />;
  if (state.error) return <Notice tone="loi">{state.error}</Notice>;
  if (!b) return null;
  const canRevert = !b.traLaiLoId && !b.daTraLaiBoiLo && b.dong.some((l) => l.ketQua === 'DA_CHUYEN');
  return (
    <section>
      <Breadcrumb items={crumbs(b.so)} />
      <PageHeader
        title={`Lô chuyển giao ${b.so}`}
        status={<StatusBadge tone={b.tamThoi ? 'cho' : 'tin'}>{batchKindText(b)}</StatusBadge>}
        actions={canRevert ? <Button variant={b.tamThoi ? 'chinh' : 'phu'} disabled={busy} onClick={() => void openRevert()}>Trả lại</Button> : undefined}
      />
      {error && <Notice tone="loi">{error}</Notice>}
      <Card>
        <p>Người nguồn: <strong>{b.nguon}</strong> · Lý do: {b.lyDoTen} · Người làm lô: {b.nguoiLam} · {new Date(b.luc).toLocaleString('vi-VN')}</p>
        {b.ghiChu && <p>Ghi chú: {b.ghiChu}</p>}
        {b.traLaiLoId && <p><a href={href(`cong-viec/chuyen-giao/${b.traLaiLoId}`)}>Mở lô gốc</a></p>}
        {b.daTraLaiBoiLo && <p>Đã trả lại bằng lô <a href={href(`cong-viec/chuyen-giao/${b.daTraLaiBoiLo.id}`)}>{b.daTraLaiBoiLo.number}</a>.</p>}
      </Card>
      <DataTable
        caption="Các dòng của lô"
        rows={b.dong}
        rowKey={(l) => l.id}
        rowTone={(l) => (l.ketQua === 'BO_QUA' ? 'cho' : undefined)}
        columns={[
          { key: 'viec', header: 'Việc', wide: true, render: (l) => (l.viecId ? <a href={href(`cong-viec/${l.viecId}`)}>{l.so ? `${l.so} — ` : ''}{l.tieuDe}</a> : l.mauDinhKyId ? <a href={href(`cong-viec/dinh-ky/${l.mauDinhKyId}`)}>{l.tieuDe}</a> : l.tieuDe) },
          { key: 'loai', header: 'Vai trò', render: (l) => TRANSFER_KIND_LABELS[l.loai] },
          { key: 'cu', header: 'Người cũ', render: (l) => l.nguoiCu ?? '—' },
          { key: 'moi', header: 'Người mới', render: (l) => l.nguoiMoi ?? '—' },
          { key: 'kq', header: 'Kết quả', render: (l) => (l.ketQua === 'DA_CHUYEN' ? <StatusBadge tone="dat">Đã chuyển{l.trangThaiSau ? ` (${TASK_STATUS_LABELS[l.trangThaiSau] ?? l.trangThaiSau})` : ''}</StatusBadge> : <><StatusBadge tone="cho">Bỏ qua</StatusBadge> <span className="ui-chu-phu">{l.lyDoBoQua}</span></>) },
        ]}
      />
      {revert && (
        <Card title="Trả lại việc cho người cũ">
          <PreviewBody preview={revert} />
          <FormActions>
            <Button disabled={busy || revert.dong.every((l) => l.ketQua === 'BO_QUA')} onClick={() => (revert.canXacNhanQuaTai ? setOverload(revert.canhBao) : void doRevert(false))}>
              {busy ? 'Đang trả lại…' : 'Xác nhận trả lại'}
            </Button>
            <Button variant="phu" onClick={() => setRevert(null)}>Đóng</Button>
          </FormActions>
        </Card>
      )}
      <OverloadDialog warnings={overload} busy={busy} confirmLabel="Vẫn trả lại" onConfirm={() => void doRevert(true)} onClose={() => setOverload(null)} />
    </section>
  );
}

// M32-16d (docs/66 mục 7; docs/67 mục 4.5): màn hình "Nhập số liệu đầu kỳ từ tệp Excel" (so-dau-ky/nhap-excel), mở từ danh sách dự án.
// - Kế toán, kế toán trưởng (SO_DAU_KY_NHAP) chọn tệp theo mẫu báo cáo 368 "Danh sách dự án" và ngày chốt, bấm "Đọc thử": máy chủ trả bảng
//   từng dòng Sẽ ghi / Bỏ qua / Lỗi. Nút ghi chỉ bật khi không còn lỗi; mỗi dòng thành bản nháp chờ kế toán trưởng duyệt ở trang
//   "Số liệu đầu kỳ" của dự án. Đổi tệp hoặc ngày chốt thì phải đọc thử lại.
// - Cấu hình vị trí cột (cấu hình riêng của 368, không viết cứng): ai nhập được thì xem; kế toán trưởng toàn công ty (SO_DAU_KY_DUYET) sửa.
//   Mặc định theo docs/66 mục 7 — CHUA-DOI-CHIEU cho tới khi đối chiếu tệp mẫu thật của 368.
// - Nút chỉ ẩn bớt theo quyền; máy chủ vẫn quyết. Dùng bộ thành phần components/ui.
import { FileSearch, Save, Upload } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad, type Me } from '../components/common';
import {
  Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Field, FormActions, FormSection, Notice, PageHeader, StatusBadge, TextInput, type Column,
} from '../components/ui';
import { formatMoney } from '../format';
import {
  canCommitImport, configDraftOf, configPayload, IMPORT_COLUMN_KEYS, IMPORT_COLUMN_LABELS, IMPORT_ROW_LABELS, IMPORT_ROW_TONES, importCounts, previewRows,
  type ImportConfig, type ImportConfigDraft, type ImportResult, type PreviewRow,
} from '../projects/opening-import-model';
import type { OpeningKey } from '../projects/opening-model';
import { href } from '../router';

const money = (row: PreviewRow, key: OpeningKey) => (row.soLieu[key] === undefined ? '—' : formatMoney(row.soLieu[key]));

function ImportCard() {
  const [file, setFile] = useState<File | null>(null);
  const [cutoff, setCutoff] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  const send = async (commit: boolean) => {
    setError(null);
    if (!file) { setError('Chọn tệp Excel cần nhập.'); return; }
    if (!cutoff) { setError('Chọn ngày chốt số liệu.'); return; }
    const form = new FormData();
    form.append('tep', file);
    form.append('ngayChot', cutoff);
    setBusy(true);
    try {
      setResult(await api.upload<ImportResult>(`/so-dau-ky/nhap-excel${commit ? '?ghi=1' : ''}`, form));
    } catch (e) {
      setError(errorText(e));
      if (!commit) setResult(null);
    } finally {
      setBusy(false);
    }
  };
  const reset = () => { setFile(null); setCutoff(''); setResult(null); setError(null); setRound((n) => n + 1); };

  const columns: Column<PreviewRow>[] = [
    { key: 'dong', header: 'Dòng', numeric: true, render: (r) => r.dong },
    { key: 'ma', header: 'Mã công trình', render: (r) => (r.duAnId ? <a href={href(`du-an/${r.duAnId}/so-dau-ky`)}>{r.ma}</a> : r.ma) },
    { key: 'ten', header: 'Dự án', wide: true, render: (r) => r.tenDuAn ?? '—' },
    { key: 'kq', header: 'Kết quả', render: (r) => <StatusBadge tone={IMPORT_ROW_TONES[r.trangThai]}>{IMPORT_ROW_LABELS[r.trangThai]}</StatusBadge> },
    { key: 'sl', header: 'Sản lượng hết năm trước', numeric: true, render: (r) => money(r, 'slDenHetNamTruoc') },
    { key: 'sln', header: 'Sản lượng năm nay', numeric: true, render: (r) => money(r, 'slLuyKeNam') },
    { key: 'dt', header: 'Doanh thu hết năm trước', numeric: true, render: (r) => money(r, 'dtDenHetNamTruoc') },
    { key: 'dtn', header: 'Doanh thu năm nay', numeric: true, render: (r) => money(r, 'dtLuyKeNam') },
    { key: 'no', header: 'Nợ phiếu giá', numeric: true, render: (r) => money(r, 'noPhieuGia') },
    { key: 'lyDo', header: 'Ghi chú', wide: true, render: (r) => r.lyDo.join(' ') || '—' },
  ];
  const counts = result ? importCounts(result) : null;
  const canCommit = canCommitImport(result);

  return (
    <Card title="Nhập tệp">
      <FormSection title="Tệp và ngày chốt">
        <Field label="Tệp Excel (mẫu báo cáo Danh sách dự án)" hint="Chỉ nhận dòng có mã công trình khớp mã dự án; dòng tiêu đề, dòng tổng nhóm tự bỏ qua.">
          <input key={round} type="file" accept=".xlsx,.xls" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
        </Field>
        <DateInput label="Ngày chốt số liệu" required value={cutoff} onChange={(e) => { setCutoff(e.target.value); setResult(null); }}
          hint="Áp cho mọi dự án trong tệp. Các số trong tệp là lũy kế đến hết ngày này." />
      </FormSection>
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button icon={<FileSearch />} onClick={() => send(false)} disabled={busy}>{busy && !result ? 'Đang đọc…' : 'Đọc thử'}</Button>
        {result && !result.daGhi && (
          <Button icon={<Upload />} onClick={() => send(true)} disabled={busy || !canCommit}>
            {busy ? 'Đang ghi…' : `Ghi ${result.soDongGhi} dòng thành bản nháp`}
          </Button>
        )}
        {result?.daGhi && <Button variant="phu" onClick={reset}>Nhập tệp khác</Button>}
      </FormActions>
      {result && counts && (
        <>
          {result.daGhi ? (
            <Notice tone="dat">
              {`Đã ghi ${result.soDongGhi} dự án thành bản nháp. Kế toán trưởng mở trang "Số liệu đầu kỳ" của từng dự án (bấm mã công trình) để kiểm và duyệt; chưa duyệt thì báo cáo chưa cộng số này.`}
            </Notice>
          ) : (
            <p>{`Trang tính "${result.trangTinh}": ${counts.GHI} dòng sẽ ghi, ${counts.BO_QUA} dòng bỏ qua, ${counts.LOI} dòng lỗi.`}</p>
          )}
          {result.loi.map((m) => <Notice key={m} tone="loi">{m}</Notice>)}
          {result.doiChieuMau === 'CHUA-DOI-CHIEU' && (
            <Notice tone="cho">Vị trí cột đang theo mặc định, chưa đối chiếu với tệp mẫu thật của 368: kiểm số từng dòng trước khi ghi.</Notice>
          )}
          <DataTable caption="Kết quả đọc thử" columns={columns} rows={previewRows(result)} rowKey={(r) => r.key} empty={{ title: 'Không có dòng dự án nào trong tệp.' }} />
        </>
      )}
    </Card>
  );
}

function ConfigCard({ config, editable, onSaved }: { config: ImportConfig & { macDinh: ImportConfig }; editable: boolean; onSaved: () => void }) {
  const [draft, setDraft] = useState<ImportConfigDraft>(() => configDraftOf(config));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<ImportConfigDraft>) => { setDraft((d) => ({ ...d, ...patch })); setDone(false); };
  const save = async () => {
    setError(null);
    let body: ImportConfig;
    try {
      body = configPayload(draft);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setBusy(true);
    try {
      await api.put('/cau-hinh/so-dau-ky-excel', body);
      setDone(true);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Vị trí cột trong tệp mẫu">
      <p>
        {config.doiChieu === 'DA-DOI-CHIEU'
          ? <StatusBadge tone="dat">Đã đối chiếu tệp mẫu của 368</StatusBadge>
          : <StatusBadge tone="cho">Chưa đối chiếu tệp mẫu của 368</StatusBadge>}
        {editable ? ' Kế toán trưởng sửa chữ cột (A, B, …) cho khớp tệp thật; để trống nếu mẫu không có cột đó.' : ' Chỉ kế toán trưởng sửa được.'}
      </p>
      <FormSection title="Trang tính">
        <TextInput label="Tên trang tính" value={draft.trangTinh} disabled={!editable} placeholder="Để trống: trang đầu tiên có mã công trình khớp"
          onChange={(e) => set({ trangTinh: e.target.value })} />
        <TextInput label="Dòng bắt đầu đọc" inputMode="numeric" value={draft.dongBatDau} disabled={!editable} onChange={(e) => set({ dongBatDau: e.target.value })} />
      </FormSection>
      <FormSection title="Chữ cột">
        {IMPORT_COLUMN_KEYS.map((k) => (
          <TextInput key={k} label={IMPORT_COLUMN_LABELS[k]} value={draft.cot[k]} disabled={!editable} maxLength={3} required={k === 'maCongTrinh'}
            hint={`Mặc định: ${config.macDinh.cot[k] ?? 'không có'}`} onChange={(e) => set({ cot: { ...draft.cot, [k]: e.target.value } })} />
        ))}
      </FormSection>
      {editable && (
        <CheckInput checked={draft.daDoiChieu} onChange={(e) => set({ daDoiChieu: e.target.checked })}>
          Đã đối chiếu vị trí cột với tệp mẫu thật của 368
        </CheckInput>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
      {done && <Notice tone="dat">Đã lưu cấu hình cột.</Notice>}
      {editable && (
        <FormActions>
          <Button icon={<Save />} onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu cấu hình cột'}</Button>
          <Button variant="phu" onClick={() => set(configDraftOf(config.macDinh))}>Về mặc định</Button>
        </FormActions>
      )}
    </Card>
  );
}

/** Cấu hình cột chỉ tải khi có quyền xem (máy chủ trả 403 cho người khác). */
function ConfigSection({ editable }: { editable: boolean }) {
  const config = useLoad(() => api.get<ImportConfig & { macDinh: ImportConfig }>('/cau-hinh/so-dau-ky-excel'), []);
  return (
    <Status state={config}>
      {(c) => <ConfigCard key={JSON.stringify(c)} config={c} editable={editable} onSaved={config.reload} />}
    </Status>
  );
}

export function OpeningImportPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canImport = Boolean(me.data && canDo(me.data, 'SO_DAU_KY_NHAP', 'BAT_KY'));
  const canConfigure = Boolean(me.data && canDo(me.data, 'SO_DAU_KY_DUYET', null));
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: 'Nhập số liệu đầu kỳ từ Excel' }]} />
      <PageHeader title="Nhập số liệu đầu kỳ từ tệp Excel" />
      <Notice tone="tin" passive>
        Nhập một lần số lũy kế đến ngày chốt của nhiều công trình từ bảng "Danh sách dự án" của 368. Bấm "Đọc thử" để xem từng dòng trước; chỉ khi không còn
        dòng lỗi mới ghi được. Mỗi dòng thành bản nháp chờ kế toán trưởng duyệt; dự án đã duyệt số đầu kỳ thì bỏ qua. Số liệu chỉ để chuyển sang phần mềm, không
        thay chứng từ.
      </Notice>
      {me.data && !canImport && <Notice tone="cho">Bạn không có quyền nhập số liệu đầu kỳ.</Notice>}
      {canImport && <ImportCard />}
      {(canImport || canConfigure) && (
        <ConfigSection editable={canConfigure} />
      )}
    </section>
  );
}

// M31-12c (docs/64 mục 3.7, 4.7, 5, 6 số 7; PL-79 — đề xuất, CHUA-DOI-CHIEU): Quản trị → Công cụ dụng cụ — cấu hình `congCu` (nhóm, tiền tố số phiếu,
// cho phép cấp cho công nhân không có tài khoản, số ngày nhắc hiệu chuẩn, chu kỳ kiểm kê), danh mục loại công cụ (lập, sửa, ngừng dùng) và nhập đầu kỳ
// từ Excel (xem trước rồi mới ghi). Luồng duyệt, tiền tố, nhóm đều là cấu hình, không viết cứng. Quyền CONG_CU_DANH_MUC do máy chủ kiểm lại mỗi lệnh.
// Giá trị tham khảo của loại không nhập ở đây (đó là việc của thẻ Giá trị, cần CONG_CU_XEM_GIA); đây không có phép tính tiền.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, Field, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  CONFIG_PREFIX_FIELDS, configProblems, groupsFromText, TRACKING_LABELS, typeBody, typeProblems,
  type OpeningPreview, type ToolConfigView, type ToolTypeDraft, type ToolTypeRow,
} from './model';

export function ToolsAdminTab() {
  return (
    <>
      <ConfigCard />
      <TypesCard />
      <OpeningCard />
    </>
  );
}

// ------------------------------------------------------------ Cấu hình congCu

function ConfigCard() {
  const state = useLoad(() => api.get<ToolConfigView & { macDinh: ToolConfigView }>('/cau-hinh-cong-cu'), []);
  return (
    <Card title="Cấu hình công cụ dụng cụ">
      <Status state={state}>{(c) => <ConfigForm key={JSON.stringify(c)} initial={c} defaults={c.macDinh} onSaved={state.reload} />}</Status>
    </Card>
  );
}

function ConfigForm({ initial, defaults, onSaved }: { initial: ToolConfigView; defaults: ToolConfigView; onSaved: () => void }) {
  const { macDinh: _ignored, ...clean } = initial as ToolConfigView & { macDinh?: ToolConfigView };
  void _ignored;
  const [c, setC] = useState<ToolConfigView>(clean);
  const [groups, setGroups] = useState(clean.nhom.join('\n'));
  const [cycle, setCycle] = useState(clean.chuKyKiemKeThang === null ? '' : String(clean.chuKyKiemKeThang));
  const [remind, setRemind] = useState(String(clean.soNgayNhacHieuChuan));
  const [saved, setSaved] = useState(false);
  const draft: ToolConfigView = {
    ...c,
    nhom: groupsFromText(groups),
    soNgayNhacHieuChuan: remind.trim() === '' ? NaN : Number(remind),
    chuKyKiemKeThang: cycle.trim() === '' ? null : Number(cycle),
  };
  const problems = configProblems(draft);
  const reset = () => {
    setC(defaults);
    setGroups(defaults.nhom.join('\n'));
    setCycle(defaults.chuKyKiemKeThang === null ? '' : String(defaults.chuKyKiemKeThang));
    setRemind(String(defaults.soNgayNhacHieuChuan));
    setSaved(false);
  };
  return (
    <>
      <p className="ui-chu-phu">Tiền tố và nhóm áp cho số phiếu, mã cái và danh sách nhóm từ lần lập sau; số đã cấp giữ nguyên.</p>
      <TextArea label="Nhóm công cụ (mỗi dòng một nhóm)" value={groups} onChange={(e) => { setGroups(e.target.value); setSaved(false); }} />
      {CONFIG_PREFIX_FIELDS.map(([key, label]) => (
        <TextInput key={key} label={label} value={String(c[key] ?? '')} onChange={(e) => { setC({ ...c, [key]: e.target.value.toUpperCase() }); setSaved(false); }} />
      ))}
      <CheckInput checked={c.choPhepCapChoCongNhanKhongTaiKhoan} onChange={(e) => { setC({ ...c, choPhepCapChoCongNhanKhongTaiKhoan: e.target.checked }); setSaved(false); }}>
        Cho phép cấp công cụ cho công nhân không có tài khoản (đội trưởng xác nhận hộ kèm ảnh)
      </CheckInput>
      <TextInput label="Số ngày nhắc hiệu chuẩn trước hạn" value={remind} onChange={(e) => { setRemind(e.target.value); setSaved(false); }} />
      <TextInput label="Chu kỳ kiểm kê gợi ý (tháng, để trống nếu không nhắc)" value={cycle} onChange={(e) => { setCycle(e.target.value); setSaved(false); }} />
      {problems.length > 0 && <ul className="ui-chu-loi" aria-label="Cấu hình còn sai">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="ui-thanh">
        {problems.length === 0 && (
          <ActionButton action={() => api.put('/cau-hinh-cong-cu', draft)} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình</ActionButton>
        )}
        <Button variant="phu" onClick={reset}>Đưa về mặc định</Button>
      </div>
      {saved && <Notice tone="dat" passive>Đã lưu cấu hình công cụ dụng cụ.</Notice>}
    </>
  );
}

// ------------------------------------------------------------ Loại công cụ

const EMPTY_TYPE: ToolTypeDraft = { ma: '', ten: '', nhom: '', donVi: 'cái', theoDoi: 'THEO_CAI', canHieuChuan: false, chuKyHieuChuanThang: '', ghiChu: '' };

function TypesCard() {
  const types = useLoad(() => api.get<ToolTypeRow[]>('/cong-cu/loai?tatCa=1'), []);
  const config = useLoad(() => api.get<ToolConfigView>('/cau-hinh-cong-cu').catch(() => null), []);
  const [editing, setEditing] = useState<{ id: string | null; draft: ToolTypeDraft } | null>(null);
  const groups = config.data?.nhom ?? [];
  const columns: Column<ToolTypeRow>[] = [
    { key: 'ma', header: 'Mã loại', render: (r) => <strong>{r.ma}</strong> },
    { key: 'ten', header: 'Tên', wide: true, render: (r) => r.ten },
    { key: 'nhom', header: 'Nhóm', render: (r) => r.nhom },
    { key: 'theo-doi', header: 'Theo dõi', render: (r) => TRACKING_LABELS[r.theoDoi] ?? r.theoDoi },
    { key: 'hieu-chuan', header: 'Hiệu chuẩn', render: (r) => (r.canHieuChuan ? `Cần${r.chuKyHieuChuanThang ? ` (${r.chuKyHieuChuanThang} tháng)` : ''}` : 'Không') },
    { key: 'dung', header: 'Đang dùng', render: (r) => <StatusBadge tone={r.dangDung ? 'dat' : 'nhap'}>{r.dangDung ? 'Đang dùng' : 'Ngừng dùng'}</StatusBadge> },
    {
      key: 'thao-tac', header: 'Thao tác',
      render: (r) => (
        <>
          <Button small variant="phu" aria-label={`Sửa loại ${r.ma}`} onClick={() => setEditing({ id: r.id, draft: { ma: r.ma, ten: r.ten, nhom: r.nhom, donVi: r.donVi, theoDoi: r.theoDoi, canHieuChuan: r.canHieuChuan, chuKyHieuChuanThang: r.chuKyHieuChuanThang ? String(r.chuKyHieuChuanThang) : '', ghiChu: '' } })}>Sửa</Button>
          <ActionButton small variant="phu" action={() => api.patch(`/cong-cu/loai/${r.id}`, { dangDung: !r.dangDung })} onDone={types.reload}>{r.dangDung ? 'Ngừng dùng' : 'Dùng lại'}</ActionButton>
        </>
      ),
    },
  ];
  return (
    <Card title="Loại công cụ" actions={<Button onClick={() => setEditing({ id: null, draft: { ...EMPTY_TYPE, nhom: groups[0] ?? '' } })}>Thêm loại công cụ</Button>}>
      <Status state={types}>{(rows) => <DataTable caption="Danh mục loại công cụ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có loại công cụ nào.' }} />}</Status>
      {editing && <TypeDialog id={editing.id} initial={editing.draft} groups={groups} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); types.reload(); }} />}
    </Card>
  );
}

function TypeDialog({ id, initial, groups, onClose, onSaved }: { id: string | null; initial: ToolTypeDraft; groups: string[]; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isNew = id === null;
  const problems = typeProblems(d, isNew);
  const options = groups.includes(d.nhom) || !d.nhom ? groups : [...groups, d.nhom];
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (isNew) await api.post('/cong-cu/loai', typeBody(d, true));
      else await api.patch(`/cong-cu/loai/${id}`, typeBody(d, false));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title={isNew ? 'Thêm loại công cụ' : `Sửa loại ${d.ma}`} onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button disabled={busy || problems.length > 0} onClick={() => void save()}>Lưu loại công cụ</Button></>}>
      <TextInput label="Mã loại" value={d.ma} disabled={!isNew} onChange={(e) => setD({ ...d, ma: e.target.value })} />
      <TextInput label="Tên loại" value={d.ten} onChange={(e) => setD({ ...d, ten: e.target.value })} />
      <SelectInput label="Nhóm" value={d.nhom} onChange={(e) => setD({ ...d, nhom: e.target.value })}>
        <option value="">Chọn nhóm</option>
        {options.map((g) => <option key={g} value={g}>{g}</option>)}
      </SelectInput>
      <TextInput label="Đơn vị" value={d.donVi} onChange={(e) => setD({ ...d, donVi: e.target.value })} />
      <SelectInput label="Cách theo dõi" value={d.theoDoi} disabled={!isNew} onChange={(e) => setD({ ...d, theoDoi: e.target.value as ToolTypeDraft['theoDoi'] })}>
        {Object.entries(TRACKING_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </SelectInput>
      <CheckInput checked={d.canHieuChuan} onChange={(e) => setD({ ...d, canHieuChuan: e.target.checked })}>Loại này cần hiệu chuẩn định kỳ</CheckInput>
      {d.canHieuChuan && <TextInput label="Chu kỳ hiệu chuẩn (tháng)" value={d.chuKyHieuChuanThang} onChange={(e) => setD({ ...d, chuKyHieuChuanThang: e.target.value })} />}
      <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => setD({ ...d, ghiChu: e.target.value })} />
      {!isNew && <p className="ui-chu-phu">Mã và cách theo dõi không đổi sau khi lập. Đổi đơn vị chỉ được khi loại chưa có biến động.</p>}
      {problems.length > 0 && <ul className="ui-chu-loi" aria-label="Còn thiếu">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

// ------------------------------------------------------------ Nhập đầu kỳ từ Excel

function OpeningCard() {
  const projects = useLoad(() => api.get<{ id: string; code: string; name: string }[]>('/du-an').catch(() => []), []);
  const warehouses = useLoad(() => api.get<{ id: string; ma: string; ten: string }[]>('/kho').catch(() => []), []);
  const [target, setTarget] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<OpeningPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPreview(null); }, [file, target]);

  const send = async (commit: boolean) => {
    if (!file) return setError('Chưa chọn tệp Excel.');
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('tep', file);
      const [kind, id] = target.split(':');
      if (id) form.append(kind === 'KHO' ? 'khoId' : 'projectId', id);
      setPreview(await api.upload<OpeningPreview>(`/cong-cu/nhap-dau-ky/excel${commit ? '?ghi=1' : ''}`, form));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const canCommit = !!preview && !preview.daGhi && preview.loi.length === 0 && preview.soDongHopLe > 0;
  return (
    <Card title="Nhập đầu kỳ từ Excel">
      <p className="ui-chu-phu">Bảng cần cột "Mã loại" (hoặc "Mã công cụ"). Tệp chưa ghi gì cho đến khi bấm "Ghi nhập đầu kỳ"; còn lỗi thì không ghi được dòng nào.</p>
      <SelectInput label="Nơi nhận mặc định (nếu tệp không ghi cột nơi)" value={target} onChange={(e) => setTarget(e.target.value)}>
        <option value="">Theo cột trong tệp</option>
        {(warehouses.data ?? []).length > 0 && <optgroup label="Kho">{(warehouses.data ?? []).map((w) => <option key={w.id} value={`KHO:${w.id}`}>{w.ma} — {w.ten}</option>)}</optgroup>}
        {(projects.data ?? []).length > 0 && <optgroup label="Dự án">{(projects.data ?? []).map((p) => <option key={p.id} value={`DU_AN:${p.id}`}>{p.code} — {p.name}</option>)}</optgroup>}
      </SelectInput>
      <Field label="Tệp Excel nhập đầu kỳ">
        <input type="file" aria-label="Chọn tệp Excel nhập đầu kỳ" accept=".xlsx,.xls,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <div className="ui-thanh">
        <Button variant="phu" disabled={busy || !file} onClick={() => void send(false)}>Xem trước</Button>
        <Button disabled={busy || !canCommit} onClick={() => void send(true)}>Ghi nhập đầu kỳ</Button>
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      {preview && (
        <>
          {preview.daGhi ? (
            <Notice tone="dat" passive>{`Đã ghi: ${preview.soCaiTao} cái và ${preview.soDongLo} dòng lô.`}</Notice>
          ) : (
            <p aria-label="Tóm tắt xem trước">{`Trang tính "${preview.trangTinh}": đọc ${preview.soDongDoc} dòng, hợp lệ ${preview.soDongHopLe} dòng.`}</p>
          )}
          {preview.loi.length > 0 && <ul className="ui-chu-loi" aria-label="Lỗi trong tệp">{preview.loi.map((m) => <li key={m}>{m}</li>)}</ul>}
          <DataTable
            caption="Xem trước nhập đầu kỳ"
            rows={preview.xemTruoc}
            rowKey={(r) => String(r.dong)}
            empty={{ title: 'Không có dòng hợp lệ để xem trước.' }}
            columns={[
              { key: 'dong', header: 'Dòng', render: (r) => r.dong },
              { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai} ${r.tenLoai}`.trim() },
              { key: 'ma', header: 'Mã cái', render: (r) => r.maCai ?? '—' },
              { key: 'so-luong', header: 'Số lượng', numeric: true, render: (r) => r.soLuong },
              { key: 'tinh-trang', header: 'Tình trạng', render: (r) => r.tinhTrang },
            ]}
          />
        </>
      )}
    </Card>
  );
}

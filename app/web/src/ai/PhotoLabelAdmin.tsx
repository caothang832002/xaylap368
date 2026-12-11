// AI-3b (docs/75 mục AI-3): thẻ "Gợi ý loại lỗi từ ảnh" ở Quản trị → AI.
// - Thống kê: số lần gợi ý, bỏ qua, chưa quyết, tỷ lệ được chọn theo nhãn (GET /ai/goi-y-loai-loi/thong-ke, quyền AI_CAU_HINH_SUA).
// - Danh mục nhãn lỗi của 368 (cấu hình, không viết cứng): mã, tên, nhóm, mô tả chữ; số nhãn tối đa (1–3); ngưỡng tin cậy; địa chỉ bộ
//   phân loại tại chỗ (chỉ localhost — ảnh không rời máy chủ). Sửa: AI_CAU_HINH_SUA toàn công ty; máy chủ ghi vết mỗi lần đổi.
// Danh mục mặc định chỉ là ví dụ, chờ 368 chốt. GD-2: dùng bộ thành phần chung.
import { useState } from 'react';
import { api, ApiError } from '../api';
import { Status, useLoad } from '../components/common';
import { Button, Card, DataTable, DateInput, FormActions, Kpi, KpiRow, Notice, SelectInput, TextInput, type Column } from '../components/ui';
import { confidenceText, type PhotoLabelGroup } from './PhotoLabelSuggest';

export const PHOTO_LABEL_GROUP_LABELS: Record<PhotoLabelGroup, string> = { AN_TOAN: 'An toàn', VE_SINH: 'Vệ sinh', CHAT_LUONG: 'Chất lượng' };

export interface PhotoLabelRow {
  ma: string;
  ten: string;
  nhom: PhotoLabelGroup;
  moTa: string;
}
export interface PhotoLabelConfigData {
  soNhanToiDa: number;
  doTinCayToiThieuBp: number;
  nhan: PhotoLabelRow[];
  taiCho: { diaChi: string; moHinh: string };
}
interface StatRow {
  ma: string;
  ten: string;
  nhom: string | null;
  soLanGoiY: number;
  soLanDuocChon: number;
  tyLeChonBp: number;
}
interface Stats {
  tongLanGoiY: number;
  boQua: number;
  chuaQuyet: number;
  nhan: StatRow[];
}

/** Kiểm nhanh trước khi gửi (máy chủ kiểm lại): mã in hoa không dấu, không trùng; tên, mô tả không trống. Trả câu lỗi hoặc null. */
export function checkLabels(rows: PhotoLabelRow[]): string | null {
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const n = i + 1;
    if (!/^[A-Z0-9_]{2,40}$/.test(r.ma.trim())) return `Dòng ${n}: mã nhãn chỉ gồm chữ in hoa không dấu, số, dấu gạch dưới (2–40 ký tự).`;
    if (seen.has(r.ma.trim())) return `Dòng ${n}: mã ${r.ma.trim()} bị trùng.`;
    seen.add(r.ma.trim());
    if (!r.ten.trim()) return `Dòng ${n}: chưa có tên nhãn.`;
    if (!r.moTa.trim()) return `Dòng ${n}: chưa có mô tả (bộ phân loại so ảnh với mô tả này).`;
  }
  return null;
}

function StatsCard() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const qs = new URLSearchParams({ ...(from ? { tu: from } : {}), ...(to ? { den: to } : {}) }).toString();
  const stats = useLoad(() => api.get<Stats>(`/ai/goi-y-loai-loi/thong-ke${qs ? `?${qs}` : ''}`), [qs]);
  const columns: Column<StatRow>[] = [
    { key: 'ten', header: 'Nhãn', wide: true, render: (r) => `${r.ten} (${r.ma})` },
    { key: 'nhom', header: 'Nhóm', render: (r) => (r.nhom ? (PHOTO_LABEL_GROUP_LABELS[r.nhom as PhotoLabelGroup] ?? r.nhom) : '—') },
    { key: 'goiY', header: 'Số lần gợi ý', numeric: true, render: (r) => r.soLanGoiY },
    { key: 'chon', header: 'Được chọn', numeric: true, render: (r) => r.soLanDuocChon },
    { key: 'tyLe', header: 'Tỷ lệ chọn', numeric: true, render: (r) => confidenceText(r.tyLeChonBp) },
  ];
  return (
    <Card title="Thống kê gợi ý loại lỗi">
      <div className="ui-luoi-o">
        <DateInput label="Từ ngày" value={from} onChange={(e) => setFrom(e.target.value)} />
        <DateInput label="Đến ngày" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Status state={stats}>
        {(s) => (
          <>
            <KpiRow>
              <Kpi label="Lần gợi ý" value={String(s.tongLanGoiY)} />
              <Kpi label="Bỏ qua" value={String(s.boQua)} />
              <Kpi label="Chưa chọn" value={String(s.chuaQuyet)} />
            </KpiRow>
            <DataTable caption="Tỷ lệ được chọn theo nhãn" columns={columns} rows={s.nhan} rowKey={(r) => r.ma} empty={{ title: 'Chưa có lần gợi ý nào trong khoảng này.' }} />
            <p className="ui-chu-phu ui-chu-nho">Tỷ lệ chọn thấp nghĩa là máy hay gợi ý sai nhãn đó: xem lại mô tả của nhãn.</p>
          </>
        )}
      </Status>
    </Card>
  );
}

function ConfigCard({ initial, canEdit, onSaved }: { initial: PhotoLabelConfigData; canEdit: boolean; onSaved: () => void }) {
  const [form, setForm] = useState<PhotoLabelConfigData>(() => structuredClone(initial));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const setRow = (i: number, change: Partial<PhotoLabelRow>) => {
    setSaved(false);
    setForm((f) => ({ ...f, nhan: f.nhan.map((r, k) => (k === i ? { ...r, ...change } : r)) }));
  };
  const save = async () => {
    const problem = checkLabels(form.nhan);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await api.put('/ai/goi-y-loai-loi/cau-hinh', {
        soNhanToiDa: form.soNhanToiDa,
        doTinCayToiThieuBp: form.doTinCayToiThieuBp,
        nhan: form.nhan.map((r) => ({ ma: r.ma.trim(), ten: r.ten.trim(), nhom: r.nhom, moTa: r.moTa.trim() })),
        taiCho: { diaChi: form.taiCho.diaChi.trim(), moHinh: form.taiCho.moHinh.trim() },
      });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không lưu được, thử lại sau.');
    } finally {
      setBusy(false);
    }
  };
  const ro = !canEdit;
  return (
    <Card title="Danh mục nhãn lỗi cho gợi ý từ ảnh">
      <Notice tone="cho" passive>
        Danh mục mặc định chỉ là ví dụ, chờ 368 chốt. Máy chỉ gợi ý trong danh mục này; người dùng chọn hoặc bỏ qua, máy không tự điền.
      </Notice>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Số nhãn gợi ý tối đa" value={String(form.soNhanToiDa)} disabled={ro} onChange={(e) => setForm((f) => ({ ...f, soNhanToiDa: Number(e.target.value) }))}>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
          </SelectInput>
          <TextInput
            label="Ngưỡng tin cậy tối thiểu (%)"
            inputMode="numeric"
            value={String(Math.round(form.doTinCayToiThieuBp / 100))}
            disabled={ro}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value.replace(/\D/g, '') || '0', 10);
              setForm((f) => ({ ...f, doTinCayToiThieuBp: Math.min(100, n) * 100 }));
            }}
          />
          <TextInput
            label="Địa chỉ bộ phân loại tại chỗ"
            value={form.taiCho.diaChi}
            disabled={ro}
            placeholder="http://127.0.0.1:…"
            hint="Để trống nếu chưa cài. Chỉ nhận địa chỉ trên chính máy chủ (ảnh không rời máy chủ)."
            onChange={(e) => setForm((f) => ({ ...f, taiCho: { ...f.taiCho, diaChi: e.target.value } }))}
          />
          <TextInput label="Tên mô hình (ghi chú)" value={form.taiCho.moHinh} disabled={ro} onChange={(e) => setForm((f) => ({ ...f, taiCho: { ...f.taiCho, moHinh: e.target.value } }))} />
        </div>
        {form.nhan.map((r, i) => (
          <fieldset key={i} className="ui-luoi-o" aria-label={`Nhãn ${i + 1}`}>
            <TextInput label={`Mã nhãn ${i + 1}`} value={r.ma} disabled={ro} onChange={(e) => setRow(i, { ma: e.target.value.toUpperCase() })} />
            <TextInput label={`Tên nhãn ${i + 1}`} value={r.ten} disabled={ro} onChange={(e) => setRow(i, { ten: e.target.value })} />
            <SelectInput label={`Nhóm nhãn ${i + 1}`} value={r.nhom} disabled={ro} onChange={(e) => setRow(i, { nhom: e.target.value as PhotoLabelGroup })}>
              {Object.entries(PHOTO_LABEL_GROUP_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </SelectInput>
            <TextInput label={`Mô tả nhãn ${i + 1}`} value={r.moTa} disabled={ro} onChange={(e) => setRow(i, { moTa: e.target.value })} />
            {canEdit && (
              <Button variant="phu" small onClick={() => setForm((f) => ({ ...f, nhan: f.nhan.filter((_, k) => k !== i) }))}>
                Bỏ nhãn {i + 1}
              </Button>
            )}
          </fieldset>
        ))}
        {error && <Notice tone="loi">{error}</Notice>}
        {saved && <Notice tone="dat">Đã lưu. Mỗi lần đổi đều có ghi vết.</Notice>}
        {canEdit ? (
          <FormActions>
            <Button variant="phu" onClick={() => setForm((f) => ({ ...f, nhan: [...f.nhan, { ma: '', ten: '', nhom: 'AN_TOAN', moTa: '' }] }))}>Thêm nhãn</Button>
            <Button disabled={busy} onClick={() => void save()}>Lưu danh mục</Button>
          </FormActions>
        ) : (
          <p className="ui-chu-phu">Chỉ người có quyền cấu hình AI toàn công ty sửa được danh mục.</p>
        )}
      </form>
    </Card>
  );
}

/** Thẻ quản trị gợi ý loại lỗi. `canEdit`: có AI_CAU_HINH_SUA toàn công ty. */
export function PhotoLabelAdmin({ canEdit }: { canEdit: boolean }) {
  const config = useLoad(() => api.get<PhotoLabelConfigData>('/ai/goi-y-loai-loi/cau-hinh'), []);
  return (
    <>
      <h2>Gợi ý loại lỗi từ ảnh</h2>
      <StatsCard />
      <Status state={config}>{(c) => <ConfigCard initial={{ ...c, taiCho: c.taiCho ?? { diaChi: '', moHinh: '' } }} canEdit={canEdit} onSaved={config.reload} />}</Status>
    </>
  );
}

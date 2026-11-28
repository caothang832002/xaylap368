// M12-7c (docs/48 mục 3.2, 5, 6.5): thẻ "Chi phí, lịch" của trang Quản trị (quyền CHI_PHI_CAU_HINH toàn công ty) — ba phần:
// - Khoản mục chi phí: cây dùng chung toàn công ty; thêm, đổi tên, chuyển cha, ngừng dùng / dùng lại, xóa khoản mục lập nhầm. Mã không
//   đổi sau khi lập. Khoản mục nội bộ của 368, không phải cấu trúc dự toán của nhà nước (PL-51 vẫn là đề xuất CHUA-DOI-CHIEU).
// - Cấu hình chi phí: khoản mục mặc định của từng nguồn tự gom, ánh xạ nhóm vật tư → khoản mục, ngưỡng sắp vượt / vượt.
// - Lịch làm việc: ngày làm việc trong tuần, ngày nghỉ chung, ngưỡng cảnh báo chậm tiến độ (vàng, đỏ — điểm %).
// Mọi kiểm tra do máy chủ quyết; giao diện chỉ kiểm nhanh. Giao diện theo docs/60, bộ thành phần components/ui.
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormActions, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  AUTO_SOURCE_LABELS, holidaysText, parseHolidays, toCostConfigForm, toCostConfigPayload, WEEKDAYS,
  type AutoSource, type CostCodeAdminRow, type CostConfig, type CostConfigForm, type ScheduleConfig,
} from '../cost/config';

export function CostConfigTab() {
  const [version, setVersion] = useState(0);
  const codes = useLoad(() => api.get<CostCodeAdminRow[]>('/khoan-muc-chi-phi'), [version]);
  const reload = () => setVersion((v) => v + 1);
  return (
    <>
      <Card title="Khoản mục chi phí">
        <Status state={codes}>{(list) => <CostCodes codes={list} onChanged={reload} />}</Status>
      </Card>
      <Card title="Cấu hình chi phí">
        <Status state={codes}>{(list) => <CostSettings key={version} codes={list.filter((c) => c.dangDung)} />}</Status>
      </Card>
      <Card title="Lịch làm việc và cảnh báo chậm tiến độ">
        <ScheduleSettings />
      </Card>
    </>
  );
}

function CostCodes({ codes, onChanged }: { codes: CostCodeAdminRow[]; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CostCodeAdminRow | null>(null);
  const columns: Column<CostCodeAdminRow>[] = [
    { key: 'ma', header: 'Mã', render: (c) => `${'· '.repeat(c.cap - 1)}${c.ma}` },
    { key: 'ten', header: 'Tên', wide: true, render: (c) => c.ten },
    { key: 'trangThai', header: 'Trạng thái', render: (c) => (c.dangDung ? <StatusBadge tone="dat">Đang dùng</StatusBadge> : <StatusBadge tone="nhap">Ngừng dùng</StatusBadge>) },
    {
      key: 'nut', header: '', render: (c) => (
        <>
          <Button small variant="phu" onClick={() => setEditing(c)}>Sửa</Button>
          <ActionButton small variant="phu" action={() => api.put(`/khoan-muc-chi-phi/${c.id}`, { dangDung: !c.dangDung })} onDone={onChanged}>
            {c.dangDung ? 'Ngừng dùng' : 'Dùng lại'}
          </ActionButton>
          <ActionButton small variant="chu" confirm={`Xóa khoản mục ${c.ma}? Chỉ xóa được khoản mục chưa dùng ở dự toán, sổ chi phí hay cấu hình.`} action={() => api.delete(`/khoan-muc-chi-phi/${c.id}`)} onDone={onChanged}>
            Xóa
          </ActionButton>
        </>
      ),
    },
  ];
  return (
    <>
      <p className="ui-chu-phu">Khoản mục quản trị nội bộ, dùng chung cho mọi dự án. Mã không đổi sau khi lập; khoản mục đã dùng thì chỉ ngừng dùng, không xóa.</p>
      <DataTable caption="Khoản mục chi phí" columns={columns} rows={codes} rowKey={(c) => c.id} empty={{ title: 'Chưa có khoản mục nào.' }} />
      <FormActions>
        <Button onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden="true" /> Thêm khoản mục
        </Button>
      </FormActions>
      {(adding || editing) && <CodeDialog codes={codes} row={editing} onClose={() => { setAdding(false); setEditing(null); }} onDone={() => { setAdding(false); setEditing(null); onChanged(); }} />}
    </>
  );
}

function CodeDialog({ codes, row, onClose, onDone }: { codes: CostCodeAdminRow[]; row: CostCodeAdminRow | null; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ ma: row?.ma ?? '', ten: row?.ten ?? '', chaId: row?.chaId ?? '' });
  return (
    <Dialog open title={row ? `Sửa khoản mục ${row.ma}` : 'Thêm khoản mục chi phí'} onClose={onClose}>
      <div className="ui-luoi-o">
        <TextInput label="Mã khoản mục" required disabled={row !== null} value={form.ma} onChange={(e) => setForm({ ...form, ma: e.target.value })} hint={row ? 'Mã không đổi sau khi lập.' : 'Chữ không dấu, số, dấu chấm, gạch.'} />
        <TextInput label="Tên khoản mục" required value={form.ten} onChange={(e) => setForm({ ...form, ten: e.target.value })} />
        <SelectInput label="Thuộc khoản mục" value={form.chaId} onChange={(e) => setForm({ ...form, chaId: e.target.value })}>
          <option value="">(Khoản mục gốc)</option>
          {codes.filter((c) => c.id !== row?.id).map((c) => <option key={c.id} value={c.id}>{`${'· '.repeat(c.cap - 1)}${c.ma} ${c.ten}`}</option>)}
        </SelectInput>
      </div>
      <FormActions>
        <Button variant="phu" onClick={onClose}>
          Thôi
        </Button>
        <ActionButton
          action={() => (row ? api.put(`/khoan-muc-chi-phi/${row.id}`, { ten: form.ten.trim(), chaId: form.chaId || null }) : api.post('/khoan-muc-chi-phi', { ma: form.ma.trim(), ten: form.ten.trim(), chaId: form.chaId || null }))}
          onDone={onDone}
        >
          Lưu
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

function CostSettings({ codes }: { codes: CostCodeAdminRow[] }) {
  const config = useLoad(() => api.get<CostConfig>('/cau-hinh-chi-phi'), []);
  return <Status state={config}>{(c) => <CostSettingsForm codes={codes} initial={toCostConfigForm(c)} />}</Status>;
}

function CostSettingsForm({ codes, initial }: { codes: CostCodeAdminRow[]; initial: CostConfigForm }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const codeOptions = (
    <>
      <option value="">Chọn khoản mục</option>
      {codes.map((c) => <option key={c.id} value={c.ma}>{`${c.ma} ${c.ten}`}</option>)}
    </>
  );
  const setGroup = (i: number, patch: Partial<CostConfigForm['nhom'][number]>) => setForm({ ...form, nhom: form.nhom.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  return (
    <>
      <p className="ui-chu-phu">Khoản mục ghi vào sổ chi phí khi máy tự gom từ các phân hệ. Đổi cấu hình chỉ áp cho bút toán ghi mới, bút toán đã ghi giữ khoản mục cũ.</p>
      <div className="ui-luoi-o">
        {(Object.entries(AUTO_SOURCE_LABELS) as [AutoSource, string][]).map(([s, label]) => (
          <SelectInput key={s} label={`Nguồn ${label}`} value={form.nguon[s]} onChange={(e) => setForm({ ...form, nguon: { ...form.nguon, [s]: e.target.value } })}>
            {codeOptions}
          </SelectInput>
        ))}
        <SelectInput label="Phiếu xuất kho cho máy thi công (nhiên liệu, phụ tùng)" value={form.xuatChoMay} onChange={(e) => setForm({ ...form, xuatChoMay: e.target.value })}>
          {codeOptions}
        </SelectInput>
      </div>
      <FormSection title="Theo nhóm vật tư (kho xuất, hàng giao thẳng)">
      <p className="ui-chu-phu">Nhóm vật tư ghi đúng như ở danh mục vật tư. Nhóm không có ở đây thì dùng khoản mục mặc định của nguồn.</p>
      {form.nhom.map((r, i) => (
        <div className="ui-luoi-o" key={i}>
          <TextInput label={`Nhóm vật tư dòng ${i + 1}`} value={r.nhom} onChange={(e) => setGroup(i, { nhom: e.target.value })} />
          <SelectInput label={`Khoản mục dòng ${i + 1}`} value={r.ma} onChange={(e) => setGroup(i, { ma: e.target.value })}>
            {codeOptions}
          </SelectInput>
          <Button small variant="chu" aria-label={`Bỏ nhóm dòng ${i + 1}`} onClick={() => setForm({ ...form, nhom: form.nhom.filter((_, k) => k !== i) })}>
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button small variant="phu" onClick={() => setForm({ ...form, nhom: [...form.nhom, { nhom: '', ma: '' }] })}>
        <Plus size={14} aria-hidden="true" /> Thêm nhóm vật tư
      </Button>
      </FormSection>
      <div className="ui-luoi-o">
        <TextInput label="Ngưỡng sắp vượt (%)" inputMode="decimal" value={form.sapVuot} onChange={(e) => setForm({ ...form, sapVuot: e.target.value })} hint="% thực hiện so với dự toán từ mức này thì tô vàng." />
        <TextInput label="Ngưỡng vượt (%)" inputMode="decimal" value={form.vuot} onChange={(e) => setForm({ ...form, vuot: e.target.value })} hint="Từ mức này, hoặc dự báo cuối lớn hơn dự toán, thì tô đỏ." />
      </div>
      {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
      {saved && <Notice tone="dat">Đã lưu cấu hình chi phí.</Notice>}
      <FormActions>
        <ActionButton
          action={async () => {
            setSaved(false);
            const { payload, errors: invalid } = toCostConfigPayload(form);
            setErrors(invalid);
            if (!payload) throw new Error('Cấu hình chưa hợp lệ.');
            return api.put('/cau-hinh-chi-phi', payload);
          }}
          onDone={() => setSaved(true)}
        >
          Lưu cấu hình chi phí
        </ActionButton>
      </FormActions>
    </>
  );
}

function ScheduleSettings() {
  const config = useLoad(() => api.get<ScheduleConfig>('/cau-hinh-tien-do'), []);
  return <Status state={config}>{(c) => <ScheduleSettingsForm initial={c} />}</Status>;
}

function ScheduleSettingsForm({ initial }: { initial: ScheduleConfig }) {
  const [days, setDays] = useState<number[]>(initial.ngayLamViec);
  const [holidays, setHolidays] = useState(holidaysText(initial.ngayNghi));
  const [yellow, setYellow] = useState(String(initial.nguongChamVangDiem));
  const [red, setRed] = useState(String(initial.nguongChamDoDiem));
  const [saved, setSaved] = useState(false);
  const toggle = (d: number, on: boolean) => setDays((list) => (on ? [...new Set([...list, d])].sort((a, b) => a - b) : list.filter((x) => x !== d)));
  return (
    <>
      <p className="ui-chu-phu">Lịch chung cho mọi dự án dùng khi tính % kế hoạch theo ngày làm việc. Dự án có ngày nghỉ riêng thì đặt ở trang Tiến độ của dự án.</p>
      <FormSection title="Ngày làm việc trong tuần">
        {WEEKDAYS.map(([d, label]) => (
          <CheckInput key={d} checked={days.includes(d)} onChange={(e) => toggle(d, e.target.checked)}>
            {label}
          </CheckInput>
        ))}
      </FormSection>
      <TextArea label="Ngày nghỉ chung" rows={5} value={holidays} onChange={(e) => setHolidays(e.target.value)} hint="Mỗi dòng một ngày, dạng 02/09/2026." />
      <div className="ui-luoi-o">
        <TextInput label="Chậm từ (điểm %) — vàng" inputMode="numeric" value={yellow} onChange={(e) => setYellow(e.target.value)} />
        <TextInput label="Chậm từ (điểm %) — đỏ" inputMode="numeric" value={red} onChange={(e) => setRed(e.target.value)} />
      </div>
      {saved && <Notice tone="dat">Đã lưu lịch làm việc.</Notice>}
      <FormActions>
        <ActionButton
          action={async () => {
            setSaved(false);
            const parsed = parseHolidays(holidays);
            if (parsed.errors.length) throw new Error(parsed.errors.join(' '));
            if (!days.length) throw new Error('Phải có ít nhất một ngày làm việc trong tuần.');
            const y = Number(yellow);
            const r = Number(red);
            if (!Number.isInteger(y) || !Number.isInteger(r) || y < 1 || r < 1 || y > 100 || r > 100) throw new Error('Ngưỡng chậm là số nguyên điểm % từ 1 đến 100.');
            if (r < y) throw new Error('Ngưỡng đỏ không được nhỏ hơn ngưỡng vàng.');
            const result = await api.put<ScheduleConfig>('/cau-hinh-tien-do', { ngayLamViec: days, ngayNghi: parsed.days, nguongChamVangDiem: y, nguongChamDoDiem: r });
            setHolidays(holidaysText(result?.ngayNghi ?? parsed.days));
            return result;
          }}
          onDone={() => setSaved(true)}
        >
          Lưu lịch làm việc
        </ActionButton>
      </FormActions>
    </>
  );
}

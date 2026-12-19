// M20-7b (docs/53 mục 6.5, 3.3; PL-63 CHUA-DOI-CHIEU): thẻ "Cấu hình KPI cá nhân" trong Chỉ tiêu — cấu hình `kpiCaNhan` (kỳ, có bước tự
// đánh giá, hạn từng bước, tính việc tự giao, bảng xếp loại theo ngày hiệu lực, tỷ lệ phân bổ khuyến nghị, bảng thưởng, quy chế đánh giá và
// quy chế thưởng của 368) và bảng thưởng trình – duyệt – trả lại qua API `chi-tieu/ca-nhan/bang-thuong` (M14 loại BANG_THUONG_KPI).
// Mọi giá trị là cấu hình của 368, không phải quy định pháp luật; bảng trống là chỉ có điểm, không gợi ý thưởng. Giao diện chỉ báo lỗi sớm;
// máy chủ kiểm lại, quyết định quyền sửa (KPI_CA_NHAN_CAU_HINH) và quyền duyệt bảng thưởng.
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, FormActions, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import {
  BONUS_STATUS_LABEL,
  bpToCoefficient,
  coefficientToBp,
  formatPointText,
  parsePointInput,
  percentToBp,
  personalConfigBody,
  personalConfigProblems,
  type BonusRow,
  type BonusTables,
  type PersonalConfig,
  type RegulationRef,
} from '../kpi/model';
import { RegulationBanner } from './KpiPersonal';

interface DraftGrade { hieuLucTu: string; muc: { ten: string; tu: string; den: string }[] }
interface Draft {
  ky: PersonalConfig['ky'];
  coTuDanhGia: boolean;
  han: { tuDanhGia: string; quanLy: string; duyet: string };
  tinhViecTuGiao: boolean;
  xepLoai: DraftGrade[];
  phanBo: { xepLoai: string; tyLe: string }[];
  thuong: { xepLoai: string; heSo: string; soTien: string }[];
  quyChe: { danhGia: { so: string; ngayBanHanh: string }; thuong: { so: string; ngayBanHanh: string } };
}

const pct = (bp: number) => {
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${Math.trunc(bp / 100)},${frac}` : String(Math.trunc(bp / 100));
};

function toDraft(c: PersonalConfig): Draft {
  const reg = (r: RegulationRef | null) => ({ so: r?.so ?? '', ngayBanHanh: r?.ngayBanHanh ?? '' });
  return {
    ky: c.ky,
    coTuDanhGia: c.coTuDanhGia,
    han: { tuDanhGia: String(c.hanBuoc.tuDanhGia), quanLy: String(c.hanBuoc.quanLy), duyet: String(c.hanBuoc.duyet) },
    tinhViecTuGiao: c.tinhViecTuGiao,
    xepLoai: c.xepLoai.map((t) => ({ hieuLucTu: t.hieuLucTu, muc: t.muc.map((m) => ({ ten: m.ten, tu: formatPointText(m.tu), den: formatPointText(m.den) })) })),
    phanBo: c.phanBo.map((p) => ({ xepLoai: p.xepLoai, tyLe: pct(p.toiDaPhanVan) })),
    thuong: c.thuong.map((b) => ({ xepLoai: b.xepLoai, heSo: bpToCoefficient(b.heSoPhanVan), soTien: b.soTien ?? '' })),
    quyChe: { danhGia: reg(c.quyChe.danhGia), thuong: reg(c.quyChe.thuong) },
  };
}

/** Nháp → cấu hình gửi máy chủ kèm lỗi nhập (số sai dạng); ô sai dạng giữ nguyên chữ để quy tắc chung báo lỗi. */
export function draftToConfig(d: Draft, base: PersonalConfig): { config: PersonalConfig; problems: string[] } {
  const problems: string[] = [];
  const day = (text: string, label: string, max: number) => {
    const n = /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : NaN;
    if (!(n >= 0 && n <= max)) problems.push(`${label}: số ngày từ 0 đến ${max}.`);
    return Number.isNaN(n) ? 0 : n;
  };
  const hanBuoc = { tuDanhGia: day(d.han.tuDanhGia, 'Hạn tự đánh giá', 90), quanLy: day(d.han.quanLy, 'Hạn quản lý đánh giá', 90), duyet: day(d.han.duyet, 'Hạn duyệt', 120) };
  const phanBo = d.phanBo.map((p) => {
    const bp = percentToBp(p.tyLe);
    if (bp === null) problems.push(`Tỷ lệ phân bổ của ${p.xepLoai || 'một dòng'}: phần trăm từ 0 đến 100, tối đa 2 chữ số lẻ.`);
    return { xepLoai: p.xepLoai, toiDaPhanVan: bp ?? 0 };
  });
  const thuong: BonusRow[] = d.thuong.map((b) => {
    const heSo = b.heSo.trim() ? coefficientToBp(b.heSo) : null;
    if (b.heSo.trim() && heSo === null) problems.push(`Hệ số thưởng của ${b.xepLoai || 'một dòng'}: số không âm, tối đa 4 chữ số lẻ (ví dụ 1,5).`);
    const money = b.soTien.replace(/[.\s]/g, '');
    if (money && !/^\d{1,15}$/.test(money)) problems.push(`Số tiền thưởng của ${b.xepLoai || 'một dòng'}: số nguyên đồng.`);
    return { xepLoai: b.xepLoai, heSoPhanVan: heSo, soTien: money && /^\d{1,15}$/.test(money) ? money : null };
  });
  const xepLoai = d.xepLoai.map((t) => ({ hieuLucTu: t.hieuLucTu, muc: t.muc.map((m) => ({ ten: m.ten, tu: parsePointInput(m.tu) ?? m.tu, den: parsePointInput(m.den) ?? m.den })) }));
  const reg = (r: { so: string; ngayBanHanh: string }, label: string): RegulationRef | null => {
    if (!r.so.trim() && !r.ngayBanHanh) return null;
    if (!r.so.trim() || !r.ngayBanHanh) problems.push(`${label}: ghi đủ số và ngày ban hành, hoặc để trống cả hai.`);
    return { so: r.so, ngayBanHanh: r.ngayBanHanh, tepId: null };
  };
  const config: PersonalConfig = {
    ...base,
    ky: d.ky,
    coTuDanhGia: d.coTuDanhGia,
    hanBuoc,
    tinhViecTuGiao: d.tinhViecTuGiao,
    xepLoai,
    phanBo,
    thuong,
    quyChe: { danhGia: reg(d.quyChe.danhGia, 'Quy chế đánh giá'), thuong: reg(d.quyChe.thuong, 'Quy chế thưởng') },
  };
  return { config, problems: [...problems, ...personalConfigProblems(config)] };
}

export function KpiPersonalConfigTab() {
  const state = useLoad(() => api.get<PersonalConfig>('/chi-tieu/ca-nhan/cau-hinh'), []);
  const bonus = useLoad(() => api.get<BonusTables>('/chi-tieu/ca-nhan/bang-thuong').catch(() => null), []);
  // M20-7d: câu "Đã lưu" giữ ở đây, vì lưu xong form được dựng lại theo cấu hình mới.
  const [done, setDone] = useState<string | null>(null);
  return (
    <Status state={state}>
      {(c) => (
        <>
          {/* M20-7d: chỉ dựng lại form khi các ô nhập ở máy chủ thật sự đổi; tải lại mà không đổi thì giữ chữ đang gõ dở. */}
          <ConfigForm
            key={JSON.stringify(toDraft(c))}
            config={c}
            done={done}
            setDone={setDone}
            onSaved={() => {
              state.reload();
              bonus.reload();
            }}
          />
          {bonus.data && <BonusCard tables={bonus.data} canEdit={c.coTheSua === true} onChanged={() => { state.reload(); bonus.reload(); }} />}
        </>
      )}
    </Status>
  );
}

function ConfigForm({ config, done, setDone, onSaved }: { config: PersonalConfig; done: string | null; setDone: (text: string | null) => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(config));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const editable = config.coTheSua === true;

  const save = async () => {
    setDone(null);
    const { config: next, problems } = draftToConfig(d, config);
    if (problems.length) return setErrors(problems);
    setBusy(true);
    setErrors([]);
    try {
      await api.put('/chi-tieu/ca-nhan/cau-hinh', personalConfigBody(next));
      const bonusChanged = JSON.stringify(next.thuong) !== JSON.stringify(config.thuong);
      setDone(bonusChanged && next.thuong.length ? 'Đã lưu cấu hình. Bảng thưởng đã đổi nên về "chưa duyệt" — trình ban giám đốc duyệt ở khối Bảng thưởng.' : 'Đã lưu cấu hình KPI cá nhân.');
      onSaved();
    } catch (e) {
      const detail = e instanceof ApiError ? (e.body as { chiTiet?: string[] } | null)?.chiTiet : undefined;
      setErrors(detail?.length ? detail : [errorText(e)]);
    } finally {
      setBusy(false);
    }
  };

  const setGrade = (i: number, g: DraftGrade) => setD({ ...d, xepLoai: d.xepLoai.map((x, j) => (j === i ? g : x)) });

  return (
    <>
      <RegulationBanner notice={config.quyCheThongBao} />
      {!editable && <Notice passive>Bạn chỉ xem được cấu hình. Phòng nhân sự (quyền cấu hình KPI cá nhân) sửa ở đây.</Notice>}
      <Card title="Kỳ và các bước đánh giá">
        <SelectInput label="Kỳ đánh giá mặc định" value={d.ky} disabled={!editable} onChange={(e) => setD({ ...d, ky: e.target.value as Draft['ky'] })}>
          <option value="THANG">Tháng</option>
          <option value="QUY">Quý</option>
          <option value="NAM">Năm</option>
        </SelectInput>
        <CheckInput checked={d.coTuDanhGia} disabled={!editable} onChange={(e) => setD({ ...d, coTuDanhGia: e.target.checked })}>Có bước nhân viên tự đánh giá</CheckInput>
        <CheckInput checked={d.tinhViecTuGiao} disabled={!editable} onChange={(e) => setD({ ...d, tinhViecTuGiao: e.target.checked })}>Tính việc tự giao cho mình vào chỉ tiêu việc</CheckInput>
        <FormSection title="Hạn từng bước (số ngày sau ngày cuối kỳ)">
          <TextInput label="Hạn tự đánh giá (ngày)" inputMode="numeric" value={d.han.tuDanhGia} disabled={!editable} onChange={(e) => setD({ ...d, han: { ...d.han, tuDanhGia: e.target.value } })} />
          <TextInput label="Hạn quản lý đánh giá (ngày)" inputMode="numeric" value={d.han.quanLy} disabled={!editable} onChange={(e) => setD({ ...d, han: { ...d.han, quanLy: e.target.value } })} />
          <TextInput label="Hạn duyệt (ngày)" inputMode="numeric" value={d.han.duyet} disabled={!editable} onChange={(e) => setD({ ...d, han: { ...d.han, duyet: e.target.value } })} />
        </FormSection>
      </Card>

      <Card
        title="Bảng xếp loại theo hiệu lực"
        actions={editable ? <Button small variant="phu" icon={<Plus size={16} aria-hidden />} onClick={() => setD({ ...d, xepLoai: [...d.xepLoai, { hieuLucTu: '', muc: [{ ten: '', tu: '', den: '' }] }] })}>Thêm bảng xếp loại</Button> : undefined}
      >
        <p className="ui-chu-phu">Bộ chỉ tiêu dùng bảng có ngày hiệu lực gần nhất không sau ngày cuối kỳ. Chưa có bảng nào thì chỉ có điểm, không xếp loại.</p>
        {d.xepLoai.length === 0 && <p className="ui-chu-phu">Chưa có bảng xếp loại.</p>}
        {d.xepLoai.map((t, i) => (
          <FormSection key={i} title={`Bảng ${i + 1}${t.hieuLucTu ? ` — hiệu lực từ ${formatDate(t.hieuLucTu)}` : ''}`}>
            <DateInput label="Hiệu lực từ" value={t.hieuLucTu} disabled={!editable} onChange={(e) => setGrade(i, { ...t, hieuLucTu: e.target.value })} />
            {t.muc.map((m, k) => (
              <div key={k} className="ui-hang-o">
                <TextInput label="Tên mức" value={m.ten} disabled={!editable} onChange={(e) => setGrade(i, { ...t, muc: t.muc.map((x, j) => (j === k ? { ...m, ten: e.target.value } : x)) })} />
                <TextInput label="Điểm từ" inputMode="decimal" value={m.tu} disabled={!editable} onChange={(e) => setGrade(i, { ...t, muc: t.muc.map((x, j) => (j === k ? { ...m, tu: e.target.value } : x)) })} />
                <TextInput label="Điểm đến" inputMode="decimal" value={m.den} disabled={!editable} onChange={(e) => setGrade(i, { ...t, muc: t.muc.map((x, j) => (j === k ? { ...m, den: e.target.value } : x)) })} />
                {editable && <Button small variant="phu" icon={<Trash2 size={16} aria-hidden />} onClick={() => setGrade(i, { ...t, muc: t.muc.filter((_, j) => j !== k) })}>Bỏ mức</Button>}
              </div>
            ))}
            {editable && (
              <p>
                <Button small variant="phu" onClick={() => setGrade(i, { ...t, muc: [...t.muc, { ten: '', tu: '', den: '' }] })}>Thêm mức</Button>{' '}
                <Button small variant="phu" onClick={() => setD({ ...d, xepLoai: d.xepLoai.filter((_, j) => j !== i) })}>Bỏ bảng này</Button>
              </p>
            )}
          </FormSection>
        ))}
      </Card>

      <Card
        title="Tỷ lệ phân bổ khuyến nghị"
        actions={editable ? <Button small variant="phu" icon={<Plus size={16} aria-hidden />} onClick={() => setD({ ...d, phanBo: [...d.phanBo, { xepLoai: '', tyLe: '' }] })}>Thêm dòng</Button> : undefined}
      >
        <p className="ui-chu-phu">Tối đa bao nhiêu phần trăm số người trong một đơn vị ở một mức. Vượt chỉ cảnh báo, không chặn. Trống là không kiểm.</p>
        {d.phanBo.map((p, i) => (
          <div key={i} className="ui-hang-o">
            <TextInput label="Xếp loại" value={p.xepLoai} disabled={!editable} onChange={(e) => setD({ ...d, phanBo: d.phanBo.map((x, j) => (j === i ? { ...p, xepLoai: e.target.value } : x)) })} />
            <TextInput label="Tối đa (%)" inputMode="decimal" value={p.tyLe} disabled={!editable} onChange={(e) => setD({ ...d, phanBo: d.phanBo.map((x, j) => (j === i ? { ...p, tyLe: e.target.value } : x)) })} />
            {editable && <Button small variant="phu" icon={<Trash2 size={16} aria-hidden />} onClick={() => setD({ ...d, phanBo: d.phanBo.filter((_, j) => j !== i) })}>Bỏ dòng</Button>}
          </div>
        ))}
      </Card>

      <Card
        title="Bảng thưởng theo xếp loại"
        actions={editable ? <Button small variant="phu" icon={<Plus size={16} aria-hidden />} onClick={() => setD({ ...d, thuong: [...d.thuong, { xepLoai: '', heSo: '', soTien: '' }] })}>Thêm dòng</Button> : undefined}
      >
        <p className="ui-chu-phu">Quy chế thưởng của 368, không phải quy định pháp luật. Mỗi xếp loại ghi hệ số (nhân với lương tham chiếu) hoặc số tiền. Bảng trống thì không có gợi ý thưởng sang bảng lương. Sửa bảng thì bảng về "chưa duyệt" và phải trình lại.</p>
        <p>Trạng thái: <StatusBadge tone={config.thuongDaDuyet ? 'dat' : 'cho'}>{config.thuongDaDuyet ? 'Đã duyệt' : 'Chưa duyệt'}</StatusBadge></p>
        {d.thuong.map((b, i) => (
          <div key={i} className="ui-hang-o">
            <TextInput label="Xếp loại thưởng" value={b.xepLoai} disabled={!editable} onChange={(e) => setD({ ...d, thuong: d.thuong.map((x, j) => (j === i ? { ...b, xepLoai: e.target.value } : x)) })} />
            <TextInput label="Hệ số" inputMode="decimal" value={b.heSo} disabled={!editable} onChange={(e) => setD({ ...d, thuong: d.thuong.map((x, j) => (j === i ? { ...b, heSo: e.target.value } : x)) })} />
            <TextInput label="Số tiền (đồng)" inputMode="numeric" value={b.soTien} disabled={!editable} onChange={(e) => setD({ ...d, thuong: d.thuong.map((x, j) => (j === i ? { ...b, soTien: e.target.value } : x)) })} />
            {editable && <Button small variant="phu" icon={<Trash2 size={16} aria-hidden />} onClick={() => setD({ ...d, thuong: d.thuong.filter((_, j) => j !== i) })}>Bỏ dòng</Button>}
          </div>
        ))}
      </Card>

      <Card title="Quy chế của 368 (PL-63)">
        <p className="ui-chu-phu">Ghi số và ngày ban hành quy chế đánh giá, quy chế thưởng đang áp dụng. Chưa ghi thì màn hình KPI cá nhân hiện dải "chỉ để tham khảo".</p>
        <FormSection title="Quy chế đánh giá">
          <TextInput label="Số quy chế đánh giá" value={d.quyChe.danhGia.so} disabled={!editable} onChange={(e) => setD({ ...d, quyChe: { ...d.quyChe, danhGia: { ...d.quyChe.danhGia, so: e.target.value } } })} />
          <DateInput label="Ngày ban hành quy chế đánh giá" value={d.quyChe.danhGia.ngayBanHanh} disabled={!editable} onChange={(e) => setD({ ...d, quyChe: { ...d.quyChe, danhGia: { ...d.quyChe.danhGia, ngayBanHanh: e.target.value } } })} />
        </FormSection>
        <FormSection title="Quy chế thưởng">
          <TextInput label="Số quy chế thưởng" value={d.quyChe.thuong.so} disabled={!editable} onChange={(e) => setD({ ...d, quyChe: { ...d.quyChe, thuong: { ...d.quyChe.thuong, so: e.target.value } } })} />
          <DateInput label="Ngày ban hành quy chế thưởng" value={d.quyChe.thuong.ngayBanHanh} disabled={!editable} onChange={(e) => setD({ ...d, quyChe: { ...d.quyChe, thuong: { ...d.quyChe.thuong, ngayBanHanh: e.target.value } } })} />
        </FormSection>
      </Card>

      {errors.length > 0 && (
        <Notice tone="loi">
          <ul className="ui-ds-gon">{errors.map((p) => <li key={p}>{p}</li>)}</ul>
        </Notice>
      )}
      {done && <Notice tone="dat">{done}</Notice>}
      {editable && (
        <FormActions>
          <Button variant="phu" onClick={() => { setD(toDraft(config)); setErrors([]); setDone(null); }}>Bỏ thay đổi</Button>
          <Button disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu cấu hình'}</Button>
        </FormActions>
      )}
    </>
  );
}

const bonusText = (rows: BonusRow[]) =>
  rows.length ? rows.map((b) => `${b.xepLoai}: ${b.heSoPhanVan !== null ? `hệ số ${bpToCoefficient(b.heSoPhanVan)}` : ''}${b.heSoPhanVan !== null && b.soTien !== null ? ', ' : ''}${b.soTien !== null ? `${formatMoney(b.soTien)} đồng` : ''}`).join('; ') : 'trống';

/** Bảng thưởng: trình duyệt (phòng nhân sự), duyệt hoặc trả lại (ban giám đốc — máy chủ kiểm đúng người duyệt), lịch sử các lần trình. */
function BonusCard({ tables, canEdit, onChanged }: { tables: BonusTables; canEdit: boolean; onChanged: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const pending = tables.lanTrinh.find((r) => r.trangThai === 'CHO_DUYET') ?? null;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setNote('');
      setReturning(null);
      setReason('');
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const columns: Column<BonusTables['lanTrinh'][number]>[] = [
    { key: 'luc', header: 'Trình lúc', render: (r) => formatDate(r.trinhLuc.slice(0, 10)) },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={r.trangThai === 'DA_DUYET' ? 'dat' : r.trangThai === 'CHO_DUYET' ? 'cho' : r.trangThai === 'TRA_LAI' ? 'loi' : undefined}>{BONUS_STATUS_LABEL[r.trangThai] ?? r.trangThai}</StatusBadge> },
    { key: 'bang', header: 'Bảng thưởng', wide: true, render: (r) => <>{bonusText(r.bang)}{r.laBangHienTai && <div className="ui-chu-phu">Đúng bảng đang cấu hình</div>}</> },
    { key: 'gc', header: 'Ghi chú, lý do', render: (r) => r.lyDoTraLai ?? r.ghiChu ?? '—' },
  ];
  return (
    <Card title="Bảng thưởng — trình và duyệt">
      <p>
        Bảng đang cấu hình: {bonusText(tables.bangHienTai)} · <StatusBadge tone={tables.daDuyet ? 'dat' : 'cho'}>{tables.daDuyet ? 'Đã duyệt' : 'Chưa duyệt'}</StatusBadge>
      </p>
      {error && <Notice tone="loi">{error}</Notice>}
      {canEdit && !tables.daDuyet && !pending && tables.bangHienTai.length > 0 && (
        <form onSubmit={(e) => { e.preventDefault(); void run(() => api.post('/chi-tieu/ca-nhan/bang-thuong/trinh', { ghiChu: note.trim() || null })); }}>
          <TextArea label="Ghi chú khi trình" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" disabled={busy}>Trình duyệt bảng thưởng</Button>
        </form>
      )}
      {pending && (
        <Notice tone="cho">
          Bảng thưởng đang chờ ban giám đốc duyệt.{' '}
          <Button small disabled={busy} onClick={() => void run(() => api.post(`/chi-tieu/ca-nhan/bang-thuong/${pending.id}/duyet`, {}))}>Duyệt bảng thưởng</Button>{' '}
          <Button small variant="phu" disabled={busy} onClick={() => setReturning(pending.id)}>Trả lại bảng thưởng</Button>
        </Notice>
      )}
      <DataTable caption="Các lần trình bảng thưởng" columns={columns} rows={tables.lanTrinh} rowKey={(r) => r.id} empty={{ title: 'Chưa trình bảng thưởng lần nào.' }} />
      {returning && (
        <Dialog
          open
          title="Trả lại bảng thưởng"
          onClose={() => setReturning(null)}
          footer={
            <>
              <Button variant="phu" onClick={() => setReturning(null)}>Hủy</Button>
              <Button disabled={busy || !reason.trim()} onClick={() => void run(() => api.post(`/chi-tieu/ca-nhan/bang-thuong/${returning}/tra-lai`, { lyDo: reason.trim() }))}>Trả lại</Button>
            </>
          }
        >
          <TextArea label="Lý do trả lại" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Dialog>
      )}
    </Card>
  );
}

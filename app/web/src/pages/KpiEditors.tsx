// M18-2b (docs/51 mục M18.3–M18.6): phần sửa của màn hình Chỉ tiêu — sửa dòng bộ chỉ tiêu (chỉ tiêu, mục tiêu, trọng số, bảng bậc) khi
// nháp hoặc đang theo dõi; lập, sửa, thôi dùng mẫu bộ chỉ tiêu; thêm chỉ tiêu nhập tay vào thư viện; ô "Chỉ tiêu kỳ này" ở tổng quan lãnh
// đạo. Phần mềm không có bảng bậc hay mẫu mặc định: người lập nhập theo quy chế của 368. Giao diện chỉ kiểm dạng số, máy chủ kiểm lại
// mọi điều kiện (chỉ tiêu áp được, lặp, bậc, tổng trọng số 100% khi đang theo dõi) và quyền.
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  draftWeightTotal,
  emptyLineDraft,
  formatPointText,
  formatWeight,
  PERIOD_LABEL,
  readDrafts,
  selectableKpis,
  STATUS_LABEL,
  toDrafts,
  UNIT_LABEL,
  type KpiCardDetail,
  type KpiCurrentRow,
  type KpiLibraryItem,
  type KpiLineDraft,
  type KpiTemplate,
  type KpiUnit,
} from '../kpi/model';
import { href } from '../router';

type ObjectKind = 'DU_AN' | 'DON_VI' | 'CA_NHAN';

const unitLookup = (library: readonly KpiLibraryItem[]) => (code: string): KpiUnit | null => library.find((k) => k.ma === code)?.donVi ?? null;

// ---------------------------------------------------------------- Bộ sửa dòng dùng chung (bộ chỉ tiêu và mẫu)

export function LinesEditor({ drafts, onChange, library, objectKind }: { drafts: KpiLineDraft[]; onChange: (next: KpiLineDraft[]) => void; library: KpiLibraryItem[]; objectKind: ObjectKind }) {
  const options = selectableKpis(library, objectKind);
  const set = (i: number, change: Partial<KpiLineDraft>) => onChange(drafts.map((d, k) => (k === i ? { ...d, ...change } : d)));
  const setBand = (i: number, b: number, change: Partial<KpiLineDraft['bac'][number]>) => set(i, { bac: drafts[i]!.bac.map((x, k) => (k === b ? { ...x, ...change } : x)) });
  const total = draftWeightTotal(drafts);
  return (
    <div className="ui-dong-lap" role="group" aria-label="Các dòng chỉ tiêu">
      {drafts.map((d, i) => {
        const item = library.find((k) => k.ma === d.maChiTieu);
        const unitText = item ? (item.donVi === 'PHAN_VAN' ? '%' : UNIT_LABEL[item.donVi].toLowerCase()) : 'theo đơn vị chỉ tiêu';
        const n = i + 1;
        return (
          <FormSection key={i} title={`Dòng ${n}`}>
            <SelectInput label={`Chỉ tiêu dòng ${n}`} required value={d.maChiTieu} onChange={(e) => set(i, { maChiTieu: e.target.value })}>
              <option value="">— Chọn chỉ tiêu —</option>
              {item && !options.includes(item) && <option value={item.ma}>{item.ten} (không còn chọn được)</option>}
              {options.map((k) => (
                <option key={k.ma} value={k.ma}>
                  {k.ten} ({k.nguon === 'TU_DONG' ? 'tự động' : 'nhập tay'})
                </option>
              ))}
            </SelectInput>
            <TextInput label={`Mục tiêu dòng ${n}`} value={d.mucTieu} onChange={(e) => set(i, { mucTieu: e.target.value })} hint={`Không bắt buộc; ${unitText}.`} inputMode="decimal" />
            <TextInput label={`Trọng số dòng ${n} (%)`} required value={d.trongSo} onChange={(e) => set(i, { trongSo: e.target.value })} inputMode="decimal" />
            {item && <p className="ui-chu-phu">{item.chieuTot === 'CAO_TOT' ? 'Cao là tốt: giá trị đạt ngưỡng trở lên thì được điểm của bậc.' : 'Thấp là tốt: giá trị bằng hoặc dưới ngưỡng thì được điểm của bậc.'}</p>}
            {d.bac.map((b, k) => (
              <div key={k} className="ui-thanh">
                <TextInput label={`Ngưỡng bậc ${k + 1} dòng ${n}`} value={b.nguong} onChange={(e) => setBand(i, k, { nguong: e.target.value })} hint={unitText} inputMode="decimal" />
                <TextInput label={`Điểm bậc ${k + 1} dòng ${n}`} value={b.diem} onChange={(e) => setBand(i, k, { diem: e.target.value })} inputMode="decimal" />
                <Button small variant="chu" icon={<Trash2 />} onClick={() => set(i, { bac: d.bac.filter((_, x) => x !== k) })} aria-label={`Bỏ bậc ${k + 1} dòng ${n}`}>
                  Bỏ bậc
                </Button>
              </div>
            ))}
            <div className="ui-thanh">
              <Button small variant="phu" icon={<Plus />} onClick={() => set(i, { bac: [...d.bac, { nguong: '', diem: '' }] })} aria-label={`Thêm bậc dòng ${n}`}>
                Thêm bậc
              </Button>
              <Button small variant="chu" icon={<Trash2 />} onClick={() => onChange(drafts.filter((_, x) => x !== i))} aria-label={`Bỏ dòng ${n}`}>
                Bỏ dòng
              </Button>
            </div>
          </FormSection>
        );
      })}
      <div className="ui-thanh">
        <Button small variant="phu" icon={<Plus />} onClick={() => onChange([...drafts, emptyLineDraft()])}>
          Thêm dòng
        </Button>
        <span className={total === 10_000 ? 'ui-chu-phu' : 'ui-chu-loi'}>Tổng trọng số: {formatWeight(total)}{total === 10_000 ? '' : ' (phải đủ 100% mới theo dõi được)'}</span>
      </div>
    </div>
  );
}

function DialogFooter({ error, busy, onClose, onSave, label }: { error: string | null; busy: boolean; onClose: () => void; onSave: () => void; label: string }) {
  return (
    <>
      {error && (
        <span className="ui-chu-loi" role="alert">
          {error}
        </span>
      )}
      <Button variant="phu" onClick={onClose}>
        Thôi
      </Button>
      <Button onClick={onSave} disabled={busy}>
        {busy ? 'Đang ghi…' : label}
      </Button>
    </>
  );
}

// ---------------------------------------------------------------- Sửa dòng bộ chỉ tiêu

export function EditLinesDialog({ card, onClose, onDone }: { card: KpiCardDetail; onClose: () => void; onDone: () => void }) {
  const library = useLoad(() => api.get<{ chiTieu: KpiLibraryItem[] }>('/chi-tieu/thu-vien'), []);
  return (
    <Status state={library}>
      {(lib) => <EditLinesForm card={card} library={lib.chiTieu} onClose={onClose} onDone={onDone} />}
    </Status>
  );
}

function EditLinesForm({ card, library, onClose, onDone }: { card: KpiCardDetail; library: KpiLibraryItem[]; onClose: () => void; onDone: () => void }) {
  const unitOf = unitLookup(library);
  const [drafts, setDrafts] = useState<KpiLineDraft[]>(() => toDrafts(card.dong, unitOf));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError(null);
    const { dong, loi } = readDrafts(drafts, unitOf);
    if (loi.length) return setError(loi.join(' '));
    if (card.trangThai === 'DANG_THEO_DOI' && draftWeightTotal(drafts) !== 10_000) return setError('Bộ đang theo dõi: tổng trọng số phải đúng 100%.');
    setBusy(true);
    try {
      await api.put(`/chi-tieu/bo/${card.id}/dong`, { dong });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title="Sửa dòng bộ chỉ tiêu" onClose={onClose} footer={<DialogFooter error={error} busy={busy} onClose={onClose} onSave={save} label="Ghi các dòng" />}>
      <p className="ui-chu-phu">
        {card.trangThai === 'DANG_THEO_DOI' ? 'Bộ đang theo dõi: ghi lại sẽ thay toàn bộ dòng; giá trị nhập tay của dòng cũ không giữ lại.' : 'Bộ nháp: tổng trọng số chưa cần đủ 100%, nhưng phải đủ mới bắt đầu theo dõi được.'} Mục tiêu và ngưỡng của chỉ tiêu tỷ lệ nhập theo %.
      </p>
      <LinesEditor drafts={drafts} onChange={setDrafts} library={library} objectKind={card.doiTuong} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- Mẫu bộ chỉ tiêu

export function TemplateDialog({ template, library, onClose, onDone }: { template: KpiTemplate | null; library: KpiLibraryItem[]; onClose: () => void; onDone: () => void }) {
  const unitOf = unitLookup(library);
  const [ten, setTen] = useState(template?.ten ?? '');
  const [doiTuong, setDoiTuong] = useState<ObjectKind>(template?.doiTuong ?? 'DU_AN');
  const [dangDung, setDangDung] = useState(template?.dangDung ?? true);
  const [drafts, setDrafts] = useState<KpiLineDraft[]>(() => (template ? toDrafts(template.dong, unitOf) : [emptyLineDraft()]));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError(null);
    if (!ten.trim()) return setError('Phải đặt tên mẫu.');
    const { dong, loi } = readDrafts(drafts, unitOf);
    if (loi.length) return setError(loi.join(' '));
    setBusy(true);
    try {
      const body = { ten: ten.trim(), doiTuong, dangDung, dong };
      if (template) await api.put(`/chi-tieu/mau/${template.id}`, body);
      else await api.post('/chi-tieu/mau', body);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title={template ? `Sửa mẫu — ${template.ten}` : 'Lập mẫu bộ chỉ tiêu'} onClose={onClose} footer={<DialogFooter error={error} busy={busy} onClose={onClose} onSave={save} label="Ghi mẫu" />}>
      <div className="ui-luoi-o">
        <TextInput label="Tên mẫu" required value={ten} onChange={(e) => setTen(e.target.value)} />
        <SelectInput label="Đối tượng" value={doiTuong} onChange={(e) => setDoiTuong(e.target.value as ObjectKind)}>
          <option value="DU_AN">Dự án (ban chỉ huy)</option>
          <option value="DON_VI">Đơn vị (phòng ban)</option>
        </SelectInput>
        <CheckInput checked={dangDung} onChange={(e) => setDangDung(e.target.checked)}>
          Đang dùng (bỏ chọn là thôi dùng: không lập bộ mới từ mẫu này, bộ đã lập không đổi)
        </CheckInput>
      </div>
      <LinesEditor drafts={drafts} onChange={setDrafts} library={library} objectKind={doiTuong} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- Thêm chỉ tiêu nhập tay

export function DefinitionDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [ma, setMa] = useState('');
  const [ten, setTen] = useState('');
  const [donVi, setDonVi] = useState<KpiUnit>('PHAN_VAN');
  const [chieuTot, setChieuTot] = useState<'CAO_TOT' | 'THAP_TOT'>('CAO_TOT');
  const [duAn, setDuAn] = useState(true);
  const [donViApDung, setDonViApDung] = useState(true);
  const [moTa, setMoTa] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError(null);
    const code = ma.trim().toUpperCase();
    if (!/^[A-Z0-9_]{2,60}$/.test(code)) return setError('Mã chỉ tiêu viết hoa không dấu, dùng chữ số và gạch dưới (2–60 ký tự).');
    if (!ten.trim()) return setError('Phải ghi tên chỉ tiêu.');
    const apDung = [...(duAn ? ['DU_AN'] : []), ...(donViApDung ? ['DON_VI'] : [])];
    if (!apDung.length) return setError('Phải chọn ít nhất một đối tượng áp dụng.');
    setBusy(true);
    try {
      await api.post('/chi-tieu/dinh-nghia', { ma: code, ten: ten.trim(), donVi, chieuTot, apDung, moTa: moTa.trim() || null });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title="Thêm chỉ tiêu nhập tay" onClose={onClose} footer={<DialogFooter error={error} busy={busy} onClose={onClose} onSave={save} label="Thêm chỉ tiêu" />}>
      <p className="ui-chu-phu">Chỉ tiêu nhập tay không có hàm tính: người có quyền lập bộ nhập giá trị kèm minh chứng, người nhập không duyệt bộ đó.</p>
      <div className="ui-luoi-o">
        <TextInput label="Mã chỉ tiêu" required value={ma} onChange={(e) => setMa(e.target.value)} hint="Ví dụ HO_SO_HOAN_CONG_DUNG_HAN" />
        <TextInput label="Tên chỉ tiêu" required value={ten} onChange={(e) => setTen(e.target.value)} />
        <SelectInput label="Đơn vị" value={donVi} onChange={(e) => setDonVi(e.target.value as KpiUnit)}>
          {(Object.keys(UNIT_LABEL) as KpiUnit[]).map((u) => (
            <option key={u} value={u}>
              {UNIT_LABEL[u]}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Chiều tốt" value={chieuTot} onChange={(e) => setChieuTot(e.target.value as 'CAO_TOT' | 'THAP_TOT')}>
          <option value="CAO_TOT">Cao là tốt</option>
          <option value="THAP_TOT">Thấp là tốt</option>
        </SelectInput>
        <CheckInput checked={duAn} onChange={(e) => setDuAn(e.target.checked)}>
          Áp cho dự án
        </CheckInput>
        <CheckInput checked={donViApDung} onChange={(e) => setDonViApDung(e.target.checked)}>
          Áp cho đơn vị
        </CheckInput>
        <TextArea label="Mô tả cách đo" value={moTa} onChange={(e) => setMoTa(e.target.value)} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Ô "Chỉ tiêu kỳ này" ở tổng quan lãnh đạo

/** Bảng tổng điểm chỉ tiêu kỳ này theo dự án. Không có quyền chỉ tiêu hoặc chưa có bộ nào thì không hiện gì (tổng quan không báo lỗi). */
export function KpiCurrentPanel() {
  const state = useLoad(() => api.get<{ ngay: string; duAn: KpiCurrentRow[] }>('/chi-tieu/ky-nay').catch(() => null), []);
  const data = state.data;
  if (!data || !Array.isArray(data.duAn) || data.duAn.length === 0) return null;
  const columns: Column<KpiCurrentRow>[] = [
    { key: 'du-an', header: 'Dự án', wide: true, render: (r) => r.tenDuAn ?? 'Dự án' },
    { key: 'ky', header: 'Kỳ', render: (r) => `${PERIOD_LABEL[r.loaiKy]} ${r.tuNgay} – ${r.denNgay}` },
    { key: 'diem', header: 'Tổng điểm', numeric: true, render: (r) => <a href={href(`chi-tieu/bo/${r.boId}`)}>{formatPointText(r.tongDiem)}</a> },
    { key: 'so', header: 'Số chỉ tiêu', numeric: true, render: (r) => r.soChiTieu },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <StatusBadge tone={STATUS_LABEL[r.trangThai].tone}>{STATUS_LABEL[r.trangThai].text}</StatusBadge> },
  ];
  return (
    <Card title="Chỉ tiêu kỳ này">
      <DataTable caption="Chỉ tiêu kỳ này theo dự án" columns={columns} rows={data.duAn} rowKey={(r) => r.boId} />
      <Notice passive>Bộ chỉ tiêu có kỳ chứa ngày {data.ngay}, ưu tiên kỳ tháng, rồi quý, rồi năm. Bộ đang theo dõi là điểm tạm tính lúc mở; bộ đã chốt là điểm đã chụp. Bấm điểm để mở chi tiết bộ.</Notice>
    </Card>
  );
}

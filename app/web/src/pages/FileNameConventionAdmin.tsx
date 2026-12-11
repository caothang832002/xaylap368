// VC-2 (docs/74): Quản trị → Bản vẽ — quy ước đặt tên tệp. Mặc định tắt. Bỏ hết các phần thì tắt.
// Không thêm thẻ quản trị mới. Giao diện chỉ gửi; máy chủ kiểm lại.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, FormActions, Notice, SelectInput, TextInput } from '../components/ui';
import {
  FILE_NAME_PARTS,
  FILE_NAME_PART_LABELS,
  type FileNameCheck,
  type FileNameCode,
  type FileNameConvention,
  type FileNamePart,
  type FileNameSeparator,
} from '../../../server/src/completion/file-naming';

const CODE_RE = /^[A-Z0-9]{1,12}$/;

function move(order: FileNamePart[], part: FileNamePart, dir: -1 | 1): FileNamePart[] {
  const index = order.indexOf(part);
  const next = index + dir;
  if (index < 0 || next < 0 || next >= order.length) return order;
  const copy = [...order];
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item!);
  return copy;
}

function CatalogEditor({
  title,
  rows,
  onChange,
}: {
  title: string;
  rows: FileNameCode[];
  onChange: (rows: FileNameCode[]) => void;
}) {
  const [ma, setMa] = useState('');
  const [ten, setTen] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const code = ma.trim().toUpperCase();
    const name = ten.trim();
    if (!CODE_RE.test(code) || name.length < 1 || name.length > 80) {
      setError('Mã chỉ gồm chữ in hoa và số, tối đa 12 ký tự. Tên từ 1 đến 80 ký tự.');
      return;
    }
    if (rows.some((row) => row.ma === code)) {
      setError(`Mã "${code}" đã có.`);
      return;
    }
    if (rows.length >= 40) {
      setError('Tối đa 40 mã.');
      return;
    }
    setError(null);
    onChange([...rows, { ma: code, ten: name }]);
    setMa('');
    setTen('');
  };
  return (
    <div className="ui-dong-lap">
      <p className="ui-chu-phu">{title}</p>
      {rows.length === 0 ? (
        <p className="ui-chu-phu">Chưa có mã. Khi danh mục trống, phần này chỉ kiểm dạng mã.</p>
      ) : (
        <ul className="ui-ds-gon">
          {rows.map((row) => (
            <li key={row.ma}>
              {row.ma} — {row.ten}{' '}
              <Button variant="chu" small onClick={() => onChange(rows.filter((item) => item.ma !== row.ma))}>Bỏ</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="ui-luoi-o">
        <TextInput label={`Mã ${title.toLowerCase()}`} value={ma} onChange={(event) => setMa(event.target.value)} />
        <TextInput label={`Tên ${title.toLowerCase()}`} value={ten} onChange={(event) => setTen(event.target.value)} />
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      <Button variant="phu" onClick={add}>Thêm mã</Button>
    </div>
  );
}

function Editor({ initial }: { initial: FileNameConvention }) {
  const [draft, setDraft] = useState<FileNameConvention>(initial);
  const [saved, setSaved] = useState(false);
  const [trialName, setTrialName] = useState('');
  const [trial, setTrial] = useState<FileNameCheck | null>(null);
  const set = (next: FileNameConvention) => {
    setSaved(false);
    setDraft(next);
  };
  const toggle = (part: FileNamePart, on: boolean) => {
    set({ ...draft, thuTu: on ? [...draft.thuTu, part] : draft.thuTu.filter((item) => item !== part) });
  };
  const sample = draft.thuTu.length
    ? draft.thuTu.map((part) => FILE_NAME_PART_LABELS[part]).join(draft.dauNgan)
    : '';
  return (
    <Card title="Quy ước đặt tên tệp">
      <Notice passive>
        Mặc định chưa đặt quy ước. Bỏ hết các phần thì quy ước tắt. Khi bật, tải tệp vẫn được; phần mềm chỉ báo và gợi ý tên.
      </Notice>
      <div className="ui-luoi-o">
        <SelectInput label="Dấu ngăn" value={draft.dauNgan} onChange={(event) => set({ ...draft, dauNgan: event.target.value as FileNameSeparator })}>
          <option value="-">Gạch ngang (-)</option>
          <option value="_">Gạch dưới (_)</option>
          <option value=".">Chấm (.)</option>
        </SelectInput>
      </div>
      <p className="ui-chu-phu">{sample ? `Mẫu: ${sample}` : 'Quy ước đang tắt.'}</p>
      <div className="ui-dong-lap">
        {FILE_NAME_PARTS.map((part) => {
          const on = draft.thuTu.includes(part);
          const index = draft.thuTu.indexOf(part);
          return (
            <div key={part} className="ui-thanh">
              <CheckInput checked={on} onChange={(event) => toggle(part, event.target.checked)}>{FILE_NAME_PART_LABELS[part]}</CheckInput>
              {on && (
                <>
                  <Button variant="chu" small disabled={index === 0} onClick={() => set({ ...draft, thuTu: move(draft.thuTu, part, -1) })}>Lên</Button>
                  <Button variant="chu" small disabled={index === draft.thuTu.length - 1} onClick={() => set({ ...draft, thuTu: move(draft.thuTu, part, 1) })}>Xuống</Button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <CatalogEditor title="Loại" rows={draft.loai} onChange={(loai) => set({ ...draft, loai })} />
      <CatalogEditor title="Bộ môn" rows={draft.boMon} onChange={(boMon) => set({ ...draft, boMon })} />
      <FormActions>
        <ActionButton action={() => api.put('/cau-hinh/quy-uoc-dat-ten-tep', draft)} onDone={() => setSaved(true)}>Lưu quy ước</ActionButton>
      </FormActions>
      {saved && <Notice passive tone="dat">Đã lưu quy ước đặt tên.</Notice>}
      <div className="ui-luoi-o">
        <TextInput label="Thử tên tệp" value={trialName} onChange={(event) => setTrialName(event.target.value)} hint="Dùng quy ước đã lưu trên máy chủ, không phải bản đang sửa chưa lưu." />
        <ActionButton
          variant="phu"
          action={async () => {
            if (!trialName.trim()) throw new Error('Nhập một tên tệp để thử.');
            return api.post<FileNameCheck>('/cau-hinh/quy-uoc-dat-ten-tep/kiem-tra', { tenTep: trialName.trim() });
          }}
          onDone={(result) => setTrial(result as FileNameCheck)}
        >
          Thử một tên tệp
        </ActionButton>
      </div>
      {trial && (
        <Notice passive tone={trial.khop ? 'dat' : 'cho'}>
          {trial.bat ? (trial.khop ? 'Tên này khớp quy ước.' : `${trial.canhBao ?? ''} ${trial.tenGoiY ? `Tên gợi ý: ${trial.tenGoiY}.` : ''}`) : 'Quy ước đang tắt, mọi tên đều được.'}
        </Notice>
      )}
    </Card>
  );
}

export function FileNameConventionAdmin() {
  const loaded = useLoad(() => api.get<FileNameConvention>('/cau-hinh/quy-uoc-dat-ten-tep'), []);
  return (
    <Status state={loaded}>
      {(data) => <Editor key={JSON.stringify(data)} initial={data} />}
    </Status>
  );
}

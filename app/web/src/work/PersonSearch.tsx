// M20-3 (docs/53 mục 6.1): ô tìm người khi giao việc. Cấp dưới và người cùng dự án được máy chủ xếp trước.
import { useState } from 'react';
import { api } from '../api';
import { useLoad } from '../components/common';
import { Button, Notice, SelectInput, Skeleton, TextInput } from '../components/ui';
import type { WorkPerson } from './model';

/** GD-19: chỉ hiện chừng này người đầu (đã xếp cấp dưới, cùng dự án lên trước); cần thì bấm "Xem thêm" hoặc tìm theo tên. */
export const PERSON_FIRST = 8;

export interface PersonAction {
  label: string;
  onPick: (person: WorkPerson) => void;
}

export function PersonSearch({
  duAnId,
  exclude = [],
  actions,
}: {
  duAnId?: string | null;
  exclude?: string[];
  actions: PersonAction[];
}) {
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [unit, setUnit] = useState('');
  const [shown, setShown] = useState(PERSON_FIRST);
  const units = useLoad(() => api.get<{ id: string; name: string }[]>('/don-vi').catch(() => [] as { id: string; name: string }[]), []);
  const people = useLoad(() => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (unit) params.set('donViId', unit);
    if (duAnId) params.set('duAnId', duAnId);
    const query = params.toString();
    return api.get<WorkPerson[]>(`/cong-viec/nguoi${query ? `?${query}` : ''}`);
  }, [q, unit, duAnId]);
  const rows = (people.data ?? []).filter((person) => !exclude.includes(person.id));
  return (
    <div className="ui-dong-lap">
      <div className="ui-thanh">
        <TextInput label="Tìm theo tên" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <SelectInput label="Đơn vị" value={unit} onChange={(e) => { setUnit(e.target.value); setShown(PERSON_FIRST); }}>
          <option value="">Mọi đơn vị</option>
          {(units.data ?? []).map((row) => (
            <option key={row.id} value={row.id}>{row.name}</option>
          ))}
        </SelectInput>
        <Button variant="phu" onClick={() => { setQ(draft.trim()); setShown(PERSON_FIRST); }}>Tìm</Button>
      </div>
      <p className="ui-chu-phu">Cấp dưới và người đang ở cùng dự án được xếp trước.</p>
      {people.loading && !people.data && <Skeleton quiet />}
      {people.error && <Notice tone="loi">{people.error}</Notice>}
      {people.data && rows.length === 0 && <p className="ui-chu-phu">Không thấy người phù hợp.</p>}
      <ul className="ui-ds-the">
        {rows.slice(0, shown).map((person) => (
          <li key={person.id} className="ui-the ui-the-gon">
            <div className="ui-the-gon-dau">
              <strong>{person.hoTen}</strong>
              <span className="ui-chu-phu">{[person.tenDonVi, person.capDuoi ? 'Cấp dưới' : '', person.cungDuAn ? 'Cùng dự án' : ''].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="ui-thanh">
              {actions.map((action) => (
                <Button key={action.label} variant="phu" onClick={() => action.onPick(person)}>{action.label}</Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {rows.length > shown && (
        <Button variant="chu" onClick={() => setShown((n) => n + PERSON_FIRST * 2)}>
          Xem thêm người (còn {rows.length - shown})
        </Button>
      )}
    </div>
  );
}

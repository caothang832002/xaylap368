// M29-10 (docs/62 mục 6 số 5): Trao đổi mở cuộc trò chuyện của đối tượng. Họp nhanh mời người liên quan rồi gọi.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { canDo, errorText, useLoad, type Me } from '../components/common';
import { Button, CheckInput, Dialog, Notice, TextInput } from '../components/ui';
import { href } from '../router';
import { CALL_EVENT, type CallView } from './call-model';

interface DirectoryPerson {
  id: string;
  hoTen: string;
}

export function ObjectChatActions({ loai, ma }: { loai: string; ma: string }) {
  const me = useLoad(() => api.get<Me & { id?: string }>('/toi'), []);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<DirectoryPerson[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => {
      api.get<{ nguoi?: DirectoryPerson[] }>(`/lien-lac/danh-ba?q=${encodeURIComponent(query)}`)
        .then((body) => setPeople(Array.isArray(body?.nguoi) ? body.nguoi : []))
        .catch(() => setPeople([]));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [open, query]);

  if (!me.data || me.data.taiKhoanNgoai) return null;
  const canChat = canDo(me.data, 'LIEN_LAC_NHOM_TAO', 'BAT_KY');
  const canCall = canDo(me.data, 'LIEN_LAC_GOI', 'BAT_KY');
  if (!canChat && !canCall) return null;

  const traoDoi = async () => {
    setBusy(true);
    setError(null);
    try {
      const row = await api.post<{ id: string }>('/lien-lac/doi-tuong', { loai, ma });
      window.location.hash = href(`tin-nhan/${row.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const session = await api.post<CallView>('/lien-lac/hop-nhanh', { loai, ma, loaiGoi: 'THOAI', thanhVienIds: chosen });
      window.dispatchEvent(new CustomEvent(CALL_EVENT, { detail: session }));
      if (session.cuocTroChuyenId) window.location.hash = href(`tin-nhan/${session.cuocTroChuyenId}`);
      setOpen(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => {
    setChosen((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  return (
    <span className="ui-thanh">
      {canChat ? <Button variant="phu" onClick={() => void traoDoi()} disabled={busy}>Trao đổi</Button> : null}
      {canCall ? <Button variant="phu" onClick={() => { setError(null); setOpen(true); }}>Họp nhanh</Button> : null}
      {error && !open ? <Notice tone="loi">{error}</Notice> : null}
      <Dialog
        open={open}
        title="Họp nhanh"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="phu" onClick={() => setOpen(false)}>Bỏ</Button>
            <Button onClick={() => void start()} disabled={busy}>Bắt đầu họp</Button>
          </>
        }
      >
        <p>Họp nhanh mời người liên quan của đối tượng. Có thể thêm người xem được đối tượng.</p>
        {error ? <Notice tone="loi">{error}</Notice> : null}
        <TextInput label="Tìm người" value={query} onChange={(event) => setQuery(event.target.value)} />
        <ul aria-label="Danh bạ">
          {people.map((person) => (
            <li key={person.id}>
              <CheckInput checked={chosen.includes(person.id)} onChange={() => toggle(person.id)}>{person.hoTen}</CheckInput>
            </li>
          ))}
        </ul>
      </Dialog>
    </span>
  );
}

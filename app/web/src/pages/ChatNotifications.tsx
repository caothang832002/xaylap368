// M29-7 (docs/62 mục 6 số 7): Trang cá nhân → Thông báo. Mức mặc định, giờ yên lặng, máy đã đăng ký đẩy.
// Khóa riêng ở biến môi trường của máy chủ. Máy này chỉ nhận khóa công khai. Nội dung tin không do máy khách đưa vào thông báo.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { NOTIFY_LEVELS } from '../chat/model';
import { isQuietHour, subscribeThisDevice } from '../chat/push';
import { errorText } from '../components/common';
import { Button, Card, Notice, SelectInput, TextInput } from '../components/ui';

type Level = (typeof NOTIFY_LEVELS)[number]['id'];

interface DeviceRow {
  id: string;
  nhan: string | null;
  taoLuc: string;
  dungLanCuoi: string | null;
}

function isLevel(value: unknown): value is Level {
  return value === 'TAT_CA' || value === 'CHI_NHAC_TEN' || value === 'TAT';
}

export function ChatNotifications() {
  const [level, setLevel] = useState<Level>('TAT_CA');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [pushOn, setPushOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDevices = () => {
    api.get<DeviceRow[]>('/lien-lac/dang-ky-day')
      .then((rows) => setDevices(Array.isArray(rows) ? rows : []))
      .catch((e: unknown) => setError(errorText(e)));
  };

  useEffect(() => {
    api.get<{ muc?: unknown; tu?: string | null; den?: string | null }>('/lien-lac/cai-dat-thong-bao')
      .then((body) => {
        if (isLevel(body?.muc)) setLevel(body.muc);
        setFrom(typeof body?.tu === 'string' ? body.tu : '');
        setTo(typeof body?.den === 'string' ? body.den : '');
      })
      .catch((e: unknown) => setError(errorText(e)));
    loadDevices();
    api.get<{ bat?: boolean; khoaCongKhai?: string | null }>('/lien-lac/khoa-day')
      .then((body) => setPushOn(body?.bat === true && typeof body.khoaCongKhai === 'string' && body.khoaCongKhai.length > 0))
      .catch(() => setPushOn(false));
  }, []);

  const save = async () => {
    const tu = from.trim();
    const den = to.trim();
    if ((tu && !den) || (!tu && den)) {
      setError('Giờ yên lặng cần cả giờ bắt đầu và giờ kết thúc.');
      setNote(null);
      return;
    }
    if ((tu && !isQuietHour(tu)) || (den && !isQuietHour(den))) {
      setError('Giờ yên lặng phải theo dạng HH:MM.');
      setNote(null);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.put('/lien-lac/cai-dat-thong-bao', { muc: level, tu: tu || null, den: den || null });
      setNote('Đã lưu mức thông báo.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setError(null);
    try {
      await api.delete(`/lien-lac/dang-ky-day/${id}`);
      setDevices((current) => current.filter((row) => row.id !== id));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const register = async () => {
    setError(null);
    setNote(null);
    if (!pushOn || typeof window === 'undefined' || !('PushManager' in window) || !('serviceWorker' in navigator)) {
      setNote(pushOn ? 'Trình duyệt này chưa nhận được thông báo đẩy.' : 'Máy chủ chưa bật thông báo đẩy.');
      return;
    }
    setBusy(true);
    try {
      const key = await api.get<{ khoaCongKhai?: string | null }>('/lien-lac/khoa-day');
      if (!key.khoaCongKhai) {
        setNote('Máy chủ chưa bật thông báo đẩy.');
        return;
      }
      const subscription = await subscribeThisDevice(key.khoaCongKhai);
      if (!subscription) {
        setNote('Trình duyệt này chưa nhận được thông báo đẩy.');
        return;
      }
      await api.post('/lien-lac/dang-ky-day', { ...subscription, nhan: 'Máy này' });
      setNote('Đã bật thông báo trên máy này.');
      loadDevices();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Thông báo">
      {error ? <Notice tone="loi">{error}</Notice> : null}
      {note ? <Notice tone="tin">{note}</Notice> : null}
      <SelectInput label="Mức thông báo mặc định" value={level} onChange={(event) => setLevel(event.target.value as Level)}>
        {NOTIFY_LEVELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </SelectInput>
      <TextInput label="Giờ yên lặng từ" value={from} placeholder="22:00" onChange={(event) => setFrom(event.target.value)} />
      <TextInput label="Giờ yên lặng đến" value={to} placeholder="06:00" onChange={(event) => setTo(event.target.value)} />
      <Button onClick={() => void save()} disabled={busy}>Lưu thông báo</Button>
      <h3>Máy nhận thông báo</h3>
      {devices.length === 0 ? <p>Chưa đăng ký máy nào nhận thông báo.</p> : (
        <ul aria-label="Máy nhận thông báo">
          {devices.map((row) => (
            <li key={row.id}>
              <span>{row.nhan || 'Máy không tên'}</span>
              <Button variant="nguy-hiem" small onClick={() => void revoke(row.id)}>Thu hồi</Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="phu" onClick={() => void register()} disabled={busy}>Bật thông báo trên máy này</Button>
      <p>Trên iPhone, thông báo đẩy chỉ chạy khi ứng dụng đã được thêm vào Màn hình chính.</p>
    </Card>
  );
}

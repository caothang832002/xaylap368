// docs/71: trạng thái đồng bộ luôn hiện trên thanh trên — chờ gửi, xung đột, lỗi, mất mạng.
import { useEffect, useState } from 'react';
import { Button, Notice, TextInput } from '../components/ui';
import { fieldQueue, type FieldItem, type FieldQueue } from './field-queue';

const KIND_LABEL: Record<FieldItem['loai'], string> = {
  CHAM_CONG: 'Chấm vào / ra',
  NGHIEM_THU: 'Nghiệm thu',
  DE_XUAT_VAT_TU: 'Đề xuất vật tư',
};

function useOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  useEffect(() => {
    const mark = () => setOnline(navigator.onLine);
    window.addEventListener('online', mark);
    window.addEventListener('offline', mark);
    return () => {
      window.removeEventListener('online', mark);
      window.removeEventListener('offline', mark);
    };
  }, []);
  return online;
}

export function SyncStatus({ ownerId, queue = fieldQueue }: { ownerId: string | null; queue?: FieldQueue }) {
  const online = useOnline();
  const [items, setItems] = useState<FieldItem[]>(() => (ownerId ? queue.list(ownerId) : []));
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    setItems(ownerId ? queue.list(ownerId) : []);
  }, [ownerId, queue]);
  useEffect(() => queue.subscribe(() => setItems(ownerId ? queue.list(ownerId) : [])), [ownerId, queue]);
  useEffect(() => {
    if (!ownerId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { loai?: string } | null;
      if (data?.loai === 'DONG_BO') void queue.sync(ownerId);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [ownerId, queue]);
  const waiting = items.filter((item) => item.trangThai === 'CHO_GUI').length;
  const clashes = items.filter((item) => item.trangThai === 'XUNG_DOT').length;
  const failed = items.filter((item) => item.trangThai === 'LOI').length;
  useEffect(() => {
    if (!ownerId || !online || waiting === 0) return;
    let cancelled = false;
    setSending(true);
    queue.sync(ownerId).finally(() => {
      if (!cancelled) setSending(false);
    });
    return () => {
      cancelled = true;
    };
  }, [ownerId, online, queue, waiting]);
  const label = !online ? 'Mất mạng' : clashes ? `Xung đột ${clashes}` : failed ? `Lỗi gửi ${failed}` : sending ? 'Đang gửi' : waiting ? `Chờ gửi ${waiting}` : 'Đã đồng bộ';
  const tone = !online || clashes || failed ? 'cho' : 'dat';
  return (
    <div className={`bo-cuc-dong-bo${tone === 'cho' ? ' bo-cuc-dong-bo-cho' : ''}`}>
      <button type="button" className="bo-cuc-dong-bo-nut" aria-expanded={open} aria-label="Trạng thái đồng bộ" onClick={() => setOpen((value) => !value)}>
        {label}
      </button>
      {open && (
        <div className="bo-cuc-dong-bo-hop" role="region" aria-label="Hàng đợi ngoại tuyến">
          <p className="ui-chu-phu">{online ? 'Có mạng. Bản chờ gửi sẽ tự lên máy chủ.' : 'Mất mạng. Bản đã lưu trong máy, tự gửi khi có mạng.'}</p>
          {items.length === 0 && <p>Không có bản nào đang chờ.</p>}
          {items.map((item) => (
            <FieldRow key={item.khoaDongBo} item={item} queue={queue} />
          ))}
          {ownerId && waiting > 0 && online && (
            <Button variant="phu" small onClick={() => void queue.sync(ownerId)}>
              Gửi ngay
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function FieldRow({ item, queue }: { item: FieldItem; queue: FieldQueue }) {
  const [so, setSo] = useState(typeof item.noiDung.so === 'string' ? item.noiDung.so : '');
  return (
    <div className="bo-cuc-dong-bo-dong">
      <strong>
        {KIND_LABEL[item.loai]} — {item.tieuDe}
      </strong>
      <p className="ui-chu-phu">{item.trangThai === 'CHO_GUI' ? 'Chờ gửi' : item.trangThai === 'XUNG_DOT' ? 'Xung đột với bản trên máy chủ' : 'Máy chủ từ chối'}</p>
      {item.loi && <Notice tone={item.trangThai === 'XUNG_DOT' ? 'cho' : 'loi'}>{item.loi}</Notice>}
      {item.trangThai === 'XUNG_DOT' && (
        <div className="ui-thanh">
          <Button small variant="phu" onClick={() => queue.keepServer(item.khoaDongBo)}>
            Bỏ bản trong máy
          </Button>
          <Button small onClick={() => queue.keepLocal(item.khoaDongBo)}>
            {item.loai === 'NGHIEM_THU' ? 'Ghi đè bản nháp trên máy chủ' : 'Giữ cả hai'}
          </Button>
        </div>
      )}
      {item.loai === 'NGHIEM_THU' && item.trangThai === 'XUNG_DOT' && (
        <div className="ui-thanh">
          <TextInput label="Số biên bản mới" value={so} onChange={(event) => setSo(event.target.value)} />
          <Button small variant="phu" onClick={() => queue.changeNumber(item.khoaDongBo, so)}>
            Đổi số rồi gửi
          </Button>
        </div>
      )}
      {item.trangThai === 'LOI' && (
        <Button small variant="phu" onClick={() => queue.remove(item.khoaDongBo)}>
          Xóa khỏi máy
        </Button>
      )}
    </div>
  );
}

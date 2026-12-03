// M29-7: theo dõi hàng đợi tin của người đang đăng nhập và tự gửi khi có sóng.
import { useEffect, useState } from 'react';
import { chatQueue, startChatAutoSync, type ChatQueued } from './queue';

export function useChatOutbox(ownerId: string | null): { items: ChatQueued[]; offline: boolean } {
  const [items, setItems] = useState<ChatQueued[]>([]);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);

  useEffect(() => {
    const mark = () => setOffline(navigator.onLine === false);
    window.addEventListener('online', mark);
    window.addEventListener('offline', mark);
    return () => {
      window.removeEventListener('online', mark);
      window.removeEventListener('offline', mark);
    };
  }, []);

  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    const refresh = () => {
      void chatQueue.list(ownerId).then((rows) => {
        if (!cancelled) setItems(rows);
      });
    };
    const stopListen = chatQueue.subscribe(refresh);
    const stopSync = startChatAutoSync(chatQueue, ownerId, refresh);
    refresh();
    return () => {
      cancelled = true;
      stopListen();
      stopSync();
    };
  }, [ownerId]);

  return { items, offline };
}

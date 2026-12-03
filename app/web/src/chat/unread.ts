// M29-6: khung bố cục hỏi lại số tin chưa đọc khi màn hình Tin nhắn đánh dấu đã đọc hoặc gửi tin.

type Listener = () => void;

const listeners = new Set<Listener>();

export function onUnreadChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyUnreadChange(): void {
  for (const listener of listeners) listener();
}

// M33-1: nút Góp ý hỏi lại số phiếu có tin mới khi màn Góp ý vừa đọc, vừa gửi tin hoặc đổi trạng thái (như chat/unread.ts).

type Listener = () => void;

const listeners = new Set<Listener>();

export function onFeedbackChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyFeedbackChange(): void {
  for (const listener of listeners) listener();
}

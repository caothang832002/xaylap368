// M29-10 (docs/62 mục 6 số 4): chuông và phòng gọi trên mọi trang đã đăng nhập.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { canDo, type Me } from '../components/common';
import { useNarrow } from '../schedule/useNarrow';
import { CallStage } from './CallStage';
import { CALL_EVENT, pickCall, type CallView } from './call-model';
import { LIVE_POLL_MS } from './live';

export function CallHost() {
  const narrow = useNarrow();
  const [calls, setCalls] = useState<CallView[]>([]);
  const [focused, setFocused] = useState<string | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [canCall, setCanCall] = useState(false);
  const [mayRecord, setMayRecord] = useState(false);
  const [allowRecord, setAllowRecord] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const rows = await api.get<CallView[]>('/lien-lac/cuoc-goi-cua-toi');
      if (Array.isArray(rows)) setCalls(rows);
    } catch {
      // Bài kiểm thử chưa có đường này, hoặc máy chủ gọi đang tắt: không hiện lời báo.
    }
  }, []);

  useEffect(() => {
    let stop = false;
    api.get<Me & { id?: string }>('/toi').then((me) => {
      if (stop || !me?.id) return;
      setMeId(me.id);
      // Tài khoản ngoài không được gọi đường liên lạc nội bộ (M8-8). Chờ /toi rồi mới hỏi.
      const allowed = me.taiKhoanNgoai !== true && canDo(me, 'LIEN_LAC_DUNG', 'BAT_KY') && canDo(me, 'LIEN_LAC_GOI', 'BAT_KY');
      setCanCall(allowed);
      setMayRecord(allowed && canDo(me, 'LIEN_LAC_GHI_AM', 'BAT_KY'));
    }).catch(() => undefined);
    return () => {
      stop = true;
    };
  }, []);

  useEffect(() => {
    if (!canCall) return;
    let stop = false;
    api.get<{ choPhepGhi?: boolean }>('/lien-lac/cau-hinh').then((config) => {
      if (!stop) setAllowRecord(config?.choPhepGhi === true);
    }).catch(() => undefined);
    const onCall = (event: Event) => {
      const detail = (event as CustomEvent<CallView>).detail;
      if (!detail?.id || !Array.isArray(detail.nguoi)) return;
      setCalls((current) => [detail, ...current.filter((row) => row.id !== detail.id)]);
      setFocused(detail.id);
    };
    window.addEventListener(CALL_EVENT, onCall);
    void refresh();
    const timer = window.setInterval(() => void refresh(), LIVE_POLL_MS);
    return () => {
      stop = true;
      window.removeEventListener(CALL_EVENT, onCall);
      window.clearInterval(timer);
    };
  }, [canCall, refresh]);

  const picked = meId ? pickCall(calls, meId, focused) : null;

  const send = async (path: string, body?: unknown) => {
    if (!picked) return;
    setBusy(true);
    try {
      const next = await api.post<CallView>(path, body);
      if (next?.id) {
        setCalls((current) => [next, ...current.filter((row) => row.id !== next.id)]);
        setFocused(next.id);
      }
    } catch {
      // Giữ lớp phủ. Lời từ chối nằm ở lần bấm sau nếu người dùng thử lại từ cuộc trò chuyện.
    } finally {
      setBusy(false);
    }
  };

  if (!picked || !meId) return null;
  const { mode, call } = picked;
  return (
    <CallStage
      key={call.id + mode}
      mode={mode}
      call={call}
      meId={meId}
      narrow={narrow}
      coQuyenGhi={mayRecord && allowRecord}
      busy={busy}
      onAnswer={() => void send(`/lien-lac/cuoc-goi/${call.id}/nghe`)}
      onDecline={() => void send(`/lien-lac/cuoc-goi/${call.id}/tu-choi`)}
      onLeave={() => void send(`/lien-lac/cuoc-goi/${call.id}/${call.nguoiGoiId === meId ? 'ket-thuc' : 'roi'}`)}
      onToggleShare={() => void send(`/lien-lac/cuoc-goi/${call.id}/chia-se-man-hinh`, { bat: call.chiaSeManHinh !== true })}
    />
  );
}

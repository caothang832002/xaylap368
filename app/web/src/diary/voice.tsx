// M2-3 (docs/41 mục 3, "Giọng nói"): nói thay cho gõ, dùng nhận dạng giọng nói CÓ SẴN của trình duyệt khi có.
// Văn bản nhận được chỉ điền vào ô của nháp đang soạn; không tự lưu, không tự gửi. Trình duyệt không hỗ trợ thì ẩn nút.
// GD-24c: không có dịch vụ nhận dạng riêng, không gửi âm thanh lên máy chủ 368 — chỉ dùng Web Speech API của trình duyệt.
// Lưu ý cho người dùng: tùy trình duyệt, việc nhận dạng có thể do dịch vụ của hãng trình duyệt xử lý (không phải máy chủ 368).
import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';

interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => RecognitionLike;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * GD-24c (Zalo nhóm Xây lắp 368, Phi Vt 17/12 — mục 8b): lời báo tiếng Việt theo từng mã lỗi của Web Speech API.
 * Trước đây mọi mã không có trong bảng (đặc biệt 'aborted' khi bấm nút "Nói" thứ hai hoặc Safari tự cắt phiên) hiện câu cụt
 * "Không nhận dạng được giọng nói." và nút tắt luôn mỗi lần trình duyệt tự kết thúc phiên.
 */
export const VOICE_MESSAGES = {
  notAllowed:
    'Chưa cho phép dùng micro. Mở quyền micro cho trang này (iPhone: Cài đặt → Safari → Micro; Android: biểu tượng ổ khóa cạnh địa chỉ → Quyền → Micro) rồi bấm lại, hoặc gõ tay vào ô.',
  serviceNotAllowed:
    'Máy chưa bật dịch vụ nhận dạng giọng nói. Trên iPhone: bật Cài đặt → Chung → Bàn phím → Đọc chính tả, và mở trang bằng Safari (không mở trong Zalo). Hoặc gõ tay vào ô.',
  audioCapture: 'Không dùng được micro (có thể đang có cuộc gọi hoặc ứng dụng khác giữ micro). Tắt ứng dụng đó rồi bấm lại, hoặc gõ tay vào ô.',
  network: 'Mất mạng nên không nhận dạng được giọng nói. Kiểm tra sóng rồi bấm lại, hoặc gõ tay vào ô.',
  language: 'Máy này chưa nhận dạng được tiếng Việt. Thêm Tiếng Việt vào bàn phím/đọc chính tả của máy, hoặc gõ tay vào ô.',
  noSpeech: 'Không nghe thấy tiếng nói. Hãy nói to, gần micro hơn rồi bấm lại.',
  interrupted: 'Phiên nghe bị ngắt giữa chừng. Bấm lại để nói tiếp, hoặc chạm vào ô cần điền rồi dùng nút micro trên bàn phím điện thoại.',
  generic: 'Không nhận dạng được giọng nói. Bấm lại để thử, hoặc gõ tay vào ô.',
  startFailed: 'Không bật được micro. Bấm lại để thử, hoặc gõ tay vào ô.',
  unsupported: 'Trình duyệt này chưa hỗ trợ nhận dạng giọng nói. Hãy gõ tay vào ô (hoặc dùng nút micro trên bàn phím điện thoại).',
} as const;

/** Lỗi không tự khỏi: dừng nghe và báo ngay. */
const FATAL: Record<string, string> = {
  'not-allowed': VOICE_MESSAGES.notAllowed,
  'service-not-allowed': VOICE_MESSAGES.serviceNotAllowed,
  'audio-capture': VOICE_MESSAGES.audioCapture,
  network: VOICE_MESSAGES.network,
  'language-not-supported': VOICE_MESSAGES.language,
};

/**
 * Trình duyệt tự kết thúc phiên (Safari/iOS dừng sau một câu hoặc vài giây im lặng dù continuous = true; 'no-speech'; 'aborted' không do
 * người dùng) thì tự nghe tiếp. Giới hạn số lần liên tiếp không nhận được câu nào và tổng thời gian, để không giữ micro mãi.
 */
const MAX_AUTO_RESTARTS = 3;
const MAX_LISTEN_MS = 3 * 60_000;

/**
 * GY-0008b (iPhone: vừa "Đang nghe…" đã báo phiên bị ngắt): mở lại ngay trong onend khi máy chưa nhả xong micro thì phiên mới bị hủy
 * ('aborted') liên tiếp, hết lượt trong chưa đầy một giây. Chờ một nhịp, lần sau dài hơn lần trước.
 */
export const RESTART_DELAYS_MS = [300, 800, 1500] as const;

/**
 * Safari và mọi trình duyệt trên iPhone, iPad (cùng lõi WebKit). Chỉ ở đây mới nhận kết quả tạm: Chrome trên Android trả kết quả tạm
 * như câu đã xong nên sẽ lặp chữ.
 */
export function isAppleWebKit(userAgent: string): boolean {
  return /iPhone|iPad|iPod|Macintosh/.test(userAgent) && !/Chrome\/|Chromium|Edg\/|Firefox\//.test(userAgent);
}

/** Chỉ một phiên nghe trong cả ứng dụng: bấm nút "Nói" khác thì phiên cũ dừng êm (không báo lỗi 'aborted'). */
let activeSession: { stopQuietly(): void } | null = null;

/** Nút "Nói để nhập": mỗi câu nhận dạng xong gọi onText(câu). */
export function VoiceButton({ onText, label = 'Nói để nhập', quietUnsupported = false }: { onText: (text: string) => void; label?: string; quietUnsupported?: boolean }) {
  const Ctor = recognitionCtor();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<RecognitionLike | null>(null);
  const handler = useRef(onText);
  handler.current = onText;
  // Trạng thái của một lượt nghe (từ lúc bấm đến lúc dừng), có thể gồm nhiều phiên của trình duyệt.
  const wanted = useRef(false);
  const restarts = useRef(0);
  const gotText = useRef(false);
  const startedAt = useRef(0);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Đã rời màn hình: chữ về muộn không được ghi vào nháp nữa. */
  const disposed = useRef(false);
  const session = useRef<{ stopQuietly(): void }>({ stopQuietly: () => undefined });

  const cancelRestart = () => {
    if (restartTimer.current) clearTimeout(restartTimer.current);
    restartTimer.current = null;
  };

  const stopQuietly = () => {
    wanted.current = false;
    cancelRestart();
    if (activeSession === session.current) activeSession = null;
    recognition.current?.stop();
    setListening(false);
  };
  session.current.stopQuietly = stopQuietly;

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      wanted.current = false;
      if (restartTimer.current) clearTimeout(restartTimer.current);
      if (activeSession === session.current) activeSession = null;
      recognition.current?.stop();
    };
  }, []);

  if (!Ctor) {
    if (quietUnsupported) return null;
    return (
      <Button variant="phu" className="ui-nut-micro" disabled title={VOICE_MESSAGES.unsupported}>
        Micro chưa dùng được
      </Button>
    );
  }

  const finish = (message: string | null) => {
    wanted.current = false;
    cancelRestart();
    if (activeSession === session.current) activeSession = null;
    setListening(false);
    setError(message);
  };

  const emit = (text: string) => {
    if (disposed.current) return;
    restarts.current = 0;
    gotText.current = true;
    handler.current(text);
  };

  const startSession = (byUser: boolean, continuous = true) => {
    const apple = isAppleWebKit(navigator.userAgent);
    const r = new Ctor();
    r.lang = 'vi-VN';
    r.continuous = continuous;
    r.interimResults = apple;
    // Câu đang nói dở theo từng vị trí: phiên bị ngắt trước khi chốt câu thì giữ lại, không để mất chữ.
    const partial = new Map<number, string>();
    // Safari/iOS có lúc trả resultIndex 0 với cả danh sách kết quả cộng dồn: chỉ lấy mỗi vị trí một lần.
    const emitted = new Set<number>();
    let lastError: string | null = null;
    r.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result || emitted.has(i)) continue;
        const text = result[0]?.transcript.trim();
        if (!result.isFinal) {
          if (text) partial.set(i, text);
          else partial.delete(i);
          continue;
        }
        if (!text) continue;
        partial.delete(i);
        emitted.add(i);
        emit(text);
      }
    };
    r.onerror = (event) => {
      lastError = event.error ?? 'unknown';
    };
    r.onend = () => {
      const unfinished = [...partial.entries()].sort(([a], [b]) => a - b).map(([, text]) => text).join(' ');
      partial.clear();
      if (unfinished) emit(unfinished);
      // Phiên cũ kết thúc muộn khi đã có phiên mới (bấm dừng rồi bấm nói lại ngay): không được mở thêm phiên, kẻo hủy phiên đang nghe.
      if (recognition.current !== r) return;
      recognition.current = null;
      if (!wanted.current) {
        // Người dùng tự dừng, hoặc nút khác giành micro: không báo lỗi.
        setListening(false);
        return;
      }
      const code = lastError;
      if (code && FATAL[code]) {
        // Phiên tự nghe lại (không do bấm) bị chặn quyền: Safari đòi thao tác của người dùng — không báo sai là chưa cho phép micro.
        const permission = code === 'not-allowed' || code === 'service-not-allowed';
        if (permission && !byUser) finish(gotText.current ? null : VOICE_MESSAGES.interrupted);
        else finish(FATAL[code]);
        return;
      }
      if (restarts.current < MAX_AUTO_RESTARTS && Date.now() - startedAt.current < MAX_LISTEN_MS) {
        const delay = RESTART_DELAYS_MS[restarts.current];
        restarts.current += 1;
        if (!apple && code !== 'aborted') {
          startSession(false);
          return;
        }
        // Nghe liên tục bị Safari hủy thì lần sau nghe từng câu một.
        const nextContinuous = continuous && code !== 'aborted';
        cancelRestart();
        restartTimer.current = setTimeout(() => {
          restartTimer.current = null;
          if (wanted.current) startSession(false, nextContinuous);
        }, delay);
        return;
      }
      if (gotText.current) {
        finish(null);
        return;
      }
      finish(code === 'no-speech' || !code ? VOICE_MESSAGES.noSpeech : code === 'aborted' ? VOICE_MESSAGES.interrupted : VOICE_MESSAGES.generic);
    };
    recognition.current = r;
    try {
      r.start();
    } catch {
      recognition.current = null;
      finish(byUser ? VOICE_MESSAGES.startFailed : gotText.current ? null : VOICE_MESSAGES.interrupted);
    }
  };

  const toggle = () => {
    if (listening) {
      stopQuietly();
      return;
    }
    if (activeSession && activeSession !== session.current) activeSession.stopQuietly();
    activeSession = session.current;
    setError(null);
    wanted.current = true;
    restarts.current = 0;
    gotText.current = false;
    startedAt.current = Date.now();
    setListening(true);
    startSession(true);
  };

  return (
    <span className="ui-hanh-dong">
      <Button variant={listening ? 'chinh' : 'phu'} className="ui-nut-micro" aria-pressed={listening} onClick={toggle}>
        {listening ? 'Đang nghe… bấm để dừng' : label}
      </Button>
      {error && (
        <span className="ui-chu-loi" role="alert">
          {' '}
          {error}
        </span>
      )}
    </span>
  );
}

/** Nối câu vừa nói vào cuối văn bản đang có. */
export function appendSpoken(current: string, spoken: string): string {
  const base = current.trimEnd();
  return base ? `${base} ${spoken}` : spoken;
}

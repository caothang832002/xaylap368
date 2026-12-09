// M2-3 (docs/41 mục 3, "Giọng nói"): nói thay cho gõ, dùng nhận dạng giọng nói CÓ SẴN của trình duyệt khi có.
// Văn bản nhận được chỉ điền vào ô của nháp đang soạn; không tự lưu, không tự gửi. Trình duyệt không hỗ trợ thì ẩn nút.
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

const ERRORS: Record<string, string> = {
  'not-allowed': 'Trình duyệt chưa được phép dùng micro.',
  'service-not-allowed': 'Trình duyệt chưa được phép dùng micro.',
  'no-speech': 'Không nghe thấy tiếng nói.',
  network: 'Nhận dạng giọng nói cần có mạng trên trình duyệt này.',
  'audio-capture': 'Không tìm thấy micro.',
};

/** Nút "Nói để nhập": mỗi câu nhận dạng xong gọi onText(câu). */
export function VoiceButton({ onText, label = 'Nói để nhập', quietUnsupported = false }: { onText: (text: string) => void; label?: string; quietUnsupported?: boolean }) {
  const Ctor = recognitionCtor();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<RecognitionLike | null>(null);
  const handler = useRef(onText);
  handler.current = onText;

  useEffect(() => () => recognition.current?.stop(), []);

  if (!Ctor) {
    if (quietUnsupported) return null;
    return (
      <Button variant="phu" className="ui-nut-micro" disabled title="Trình duyệt này chưa nghe được giọng nói. Hãy gõ vào ô.">
        Micro chưa dùng được
      </Button>
    );
  }

  const toggle = () => {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    setError(null);
    const r = new Ctor();
    r.lang = 'vi-VN';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result.isFinal ? result[0]?.transcript.trim() : '';
        if (text) handler.current(text);
      }
    };
    r.onerror = (event) => setError(ERRORS[event.error ?? ''] ?? 'Không nhận dạng được giọng nói.');
    r.onend = () => {
      setListening(false);
      recognition.current = null;
    };
    recognition.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      setError('Không bật được nhận dạng giọng nói.');
    }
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

// GD-24c (Zalo nhóm Xây lắp 368, Phi Vt 17/12 — mục 8b): "Nói mô tả" trong nhật ký và nút "Nói" ở thanh tìm trên điện thoại hiện
// "Không nhận dạng được giọng nói.", lúc được lúc không. Nhận dạng dùng Web Speech API có sẵn của trình duyệt (webkitSpeechRecognition),
// không gửi âm thanh lên máy chủ 368. Câu chung chung hiện ra với mọi mã lỗi không có trong bảng — gồm 'aborted' (khi người dùng bấm nút
// "Nói" thứ hai, phiên của nút thứ nhất bị trình duyệt hủy; khi Safari tự cắt phiên) — và mỗi lần trình duyệt tự kết thúc phiên (Safari/iOS
// dừng sau một câu hoặc vài giây im lặng dù continuous = true) thì nút tắt luôn.
// Bài này kiểm: lời báo tiếng Việt cụ thể cho từng mã lỗi; tự dừng hoặc nút khác giành micro thì không báo lỗi; trình duyệt tự kết thúc
// phiên thì tự nghe tiếp (có giới hạn); câu nhận được không lặp khi Safari trả lại cả danh sách kết quả.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESTART_DELAYS_MS, VOICE_MESSAGES, VoiceButton } from '../../app/web/src/diary/voice';

type ResultList = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
interface Fake {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ResultList }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  started: boolean;
  stopped: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}
let instances: Fake[] = [];
let throwOnStart = false;

class FakeRecognition implements Fake {
  lang = '';
  continuous = false;
  interimResults = true;
  onresult: Fake['onresult'] = null;
  onerror: Fake['onerror'] = null;
  onend: Fake['onend'] = null;
  started = false;
  stopped = false;
  constructor() {
    instances.push(this);
  }
  start() {
    if (throwOnStart) throw new Error('InvalidStateError');
    this.started = true;
  }
  stop() {
    this.stopped = true;
    this.onend?.();
  }
  abort() {
    this.stopped = true;
    this.onerror?.({ error: 'aborted' });
    this.onend?.();
  }
}

const final = (text: string) => Object.assign([{ transcript: text }], { isFinal: true });
const last = () => instances[instances.length - 1];
/** Trình duyệt báo lỗi rồi kết thúc phiên (đúng thứ tự của Chrome và Safari). */
const fail = (r: Fake, error: string) => act(() => {
  r.onerror?.({ error });
  r.onend?.();
});
const endBySelf = (r: Fake) => act(() => r.onend?.());

beforeEach(() => {
  instances = [];
  throwOnStart = false;
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(label = 'Nói mô tả') {
  const texts: string[] = [];
  render(<VoiceButton label={label} onText={(t) => texts.push(t)} />);
  fireEvent.click(screen.getByRole('button', { name: label }));
  return texts;
}

describe('GD-24c: nút nói — lời báo cụ thể từng loại lỗi', () => {
  it.each([
    ['not-allowed', VOICE_MESSAGES.notAllowed, /micro/],
    ['service-not-allowed', VOICE_MESSAGES.serviceNotAllowed, /Đọc chính tả/],
    ['audio-capture', VOICE_MESSAGES.audioCapture, /micro/],
    ['network', VOICE_MESSAGES.network, /mạng/],
    ['language-not-supported', VOICE_MESSAGES.language, /tiếng Việt/],
  ])('mã %s: dừng nghe, hiện lời tiếng Việt có hướng dẫn, nhắc gõ tay', (code, message, hint) => {
    setup();
    fail(instances[0], code);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(message).toMatch(hint);
    expect(message).toMatch(/gõ tay/);
    expect(screen.getByRole('button', { name: 'Nói mô tả' })).toHaveAttribute('aria-pressed', 'false');
    expect(instances).toHaveLength(1);
  });

  it('không nghe thấy tiếng (no-speech): tự nghe lại vài lần, vẫn im lặng thì báo "nói gần micro hơn"', () => {
    setup();
    for (let i = 0; i < 3; i += 1) {
      fail(last(), 'no-speech');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(last().started).toBe(true);
    }
    fail(last(), 'no-speech');
    expect(screen.getByRole('alert')).toHaveTextContent(VOICE_MESSAGES.noSpeech);
    expect(VOICE_MESSAGES.noSpeech).toMatch(/gần micro/);
    expect(instances).toHaveLength(4);
  });

  it('mã lạ: lời chung có hướng dẫn bấm lại hoặc gõ tay (không còn câu cụt "Không nhận dạng được giọng nói.")', () => {
    setup();
    for (let i = 0; i < 4; i += 1) fail(last(), 'bad-grammar');
    expect(screen.getByRole('alert')).toHaveTextContent(VOICE_MESSAGES.generic);
    expect(VOICE_MESSAGES.generic).not.toBe('Không nhận dạng được giọng nói.');
  });

  it('không bật được micro (start() ném lỗi): báo tiếng Việt, nút về trạng thái chờ', () => {
    throwOnStart = true;
    setup();
    expect(screen.getByRole('alert')).toHaveTextContent(VOICE_MESSAGES.startFailed);
    expect(screen.getByRole('button', { name: 'Nói mô tả' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('trình duyệt không hỗ trợ: nút tắt, ghi rõ hãy gõ tay', () => {
    vi.unstubAllGlobals();
    render(<VoiceButton label="Nói mô tả" onText={() => undefined} />);
    const button = screen.getByRole('button', { name: 'Micro chưa dùng được' });
    expect(button).toBeDisabled();
    expect(button.getAttribute('title')).toBe(VOICE_MESSAGES.unsupported);
    expect(VOICE_MESSAGES.unsupported).toMatch(/gõ tay/);
  });
});

describe('GD-24c: nút nói — không báo lỗi khi người dùng tự dừng, tự nghe tiếp khi trình duyệt dừng sớm', () => {
  it('người dùng bấm dừng (trình duyệt báo aborted): không hiện lỗi, không nghe lại', () => {
    setup();
    act(() => void instances[0].onerror?.({ error: 'aborted' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đang nghe… bấm để dừng' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(instances).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Nói mô tả' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('bấm nút "Nói" thứ hai: phiên của nút thứ nhất dừng êm, không hiện lỗi ở nút nào', () => {
    render(
      <>
        <VoiceButton label="Nói" onText={() => undefined} />
        <VoiceButton label="Nói mô tả" onText={() => undefined} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nói' }));
    const first = instances[0];
    fireEvent.click(screen.getByRole('button', { name: 'Nói mô tả' }));
    expect(first.stopped).toBe(true);
    expect(instances).toHaveLength(2);
    expect(instances[1].started).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Nói' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Đang nghe… bấm để dừng' })).toBeInTheDocument();
  });

  it('Safari tự kết thúc phiên sau một câu: tự nghe tiếp, câu sau vẫn vào ô; Safari trả lại cả danh sách thì không lặp câu', () => {
    const texts = setup();
    act(() => instances[0].onresult?.({ resultIndex: 0, results: [final('đắp nền đường')] }));
    // Safari/iOS: resultIndex 0 và danh sách cộng dồn — câu cũ không được thêm lần hai.
    act(() => instances[0].onresult?.({ resultIndex: 0, results: [final('đắp nền đường'), final('ba trăm mét khối')] }));
    endBySelf(instances[0]);
    expect(instances).toHaveLength(2);
    expect(instances[1]).toMatchObject({ started: true, lang: 'vi-VN' });
    act(() => instances[1].onresult?.({ resultIndex: 0, results: [final('lu lèn đạt')] }));
    expect(texts).toEqual(['đắp nền đường', 'ba trăm mét khối', 'lu lèn đạt']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Đang nghe… bấm để dừng' })).toBeInTheDocument();
  });

  it('đã nhận được câu rồi im lặng: hết lượt nghe lại thì dừng êm, không báo lỗi', () => {
    const texts = setup();
    act(() => instances[0].onresult?.({ resultIndex: 0, results: [final('đổ bê tông')] }));
    for (let i = 0; i < 4; i += 1) fail(last(), 'no-speech');
    expect(texts).toEqual(['đổ bê tông']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Nói mô tả' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('phiên tự nghe lại (không do bấm) bị trình duyệt chặn quyền: báo "bấm lại để nói tiếp", không báo sai là chưa cho phép micro', () => {
    setup();
    endBySelf(instances[0]);
    fail(instances[1], 'not-allowed');
    expect(screen.getByRole('alert')).toHaveTextContent(VOICE_MESSAGES.interrupted);
  });

  it('Safari cắt phiên (aborted không do người dùng): tự nghe lại, quá số lần thì báo phiên bị ngắt', () => {
    vi.useFakeTimers();
    setup();
    for (const delay of RESTART_DELAYS_MS) {
      fail(last(), 'aborted');
      act(() => void vi.advanceTimersByTime(delay));
    }
    expect(instances).toHaveLength(4);
    expect(screen.queryByRole('alert')).toBeNull();
    fail(last(), 'aborted');
    expect(screen.getByRole('alert')).toHaveTextContent(VOICE_MESSAGES.interrupted);
  });

  it('bấm lại sau lỗi: xóa lời báo cũ, nghe phiên mới', () => {
    setup();
    fail(instances[0], 'network');
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nói mô tả' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(last().started).toBe(true);
  });
});

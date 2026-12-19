// GY-0008b (phiếu góp ý GY-0008 mở lại 19/12, video iPhone): Nhật ký, bấm "Nói mô tả" thì vừa hiện "Đang nghe…" đã báo đỏ "Phiên nghe bị
// ngắt giữa chừng". Bài này dựng lại cách Safari cư xử: hủy phiên mở lại quá sớm, báo kết thúc phiên cũ muộn, kết thúc khi câu chưa chốt.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAppleWebKit, RESTART_DELAYS_MS, VOICE_MESSAGES, VoiceButton } from '../../app/web/src/diary/voice';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean };
let instances: FakeRecognition[] = [];

/** Safari: stop() không gọi onend ngay mà báo muộn. */
class FakeRecognition {
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((e: { resultIndex: number; results: Result[] }) => void) | null = null;
  onerror: ((e: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  stopped = false;
  constructor() {
    instances.push(this);
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

const result = (text: string, isFinal: boolean): Result => Object.assign([{ transcript: text }], { isFinal });
const last = () => instances[instances.length - 1];
const hear = (r: FakeRecognition, ...results: Result[]) => act(() => r.onresult?.({ resultIndex: 0, results }));
const end = (r: FakeRecognition, error?: string) =>
  act(() => {
    if (error) r.onerror?.({ error });
    r.onend?.();
  });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const LISTENING = 'Đang nghe… bấm để dừng';

beforeEach(() => {
  instances = [];
  vi.useFakeTimers();
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const texts: string[] = [];
  const view = render(<VoiceButton label="Nói mô tả" onText={(t) => texts.push(t)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Nói mô tả' }));
  return { texts, ...view };
}

describe('GY-0008b: nút nói trên iPhone', () => {
  it('Safari hủy phiên: chờ một nhịp mới mở lại, lần sau nghe từng câu; không báo đỏ ngay', () => {
    const { texts } = setup();
    expect(last().continuous).toBe(true);
    end(instances[0], 'aborted');
    expect(instances).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: LISTENING })).toBeInTheDocument();
    wait(RESTART_DELAYS_MS[0] - 1);
    expect(instances).toHaveLength(1);
    wait(1);
    expect(instances).toHaveLength(2);
    expect(last()).toMatchObject({ started: true, continuous: false });
    hear(last(), result('đổ bê tông bệ trụ', true));
    expect(texts).toEqual(['đổ bê tông bệ trụ']);
  });

  it('hủy liên tiếp hết lượt: báo phiên bị ngắt kèm cách dùng micro trên bàn phím', () => {
    setup();
    for (const delay of RESTART_DELAYS_MS) {
      end(last(), 'aborted');
      wait(delay);
    }
    end(last(), 'aborted');
    expect(screen.getByRole('alert')).toHaveTextContent(VOICE_MESSAGES.interrupted);
    expect(VOICE_MESSAGES.interrupted).toMatch(/micro trên bàn phím/);
    wait(10_000);
    expect(instances).toHaveLength(4);
  });

  it('phiên kết thúc khi câu chưa chốt: giữ chữ đang nói dở, không thêm hai lần', () => {
    const { texts } = setup();
    hear(instances[0], result('đắp nền', false));
    hear(instances[0], result('đắp nền đường K95', false));
    expect(texts).toEqual([]);
    end(instances[0]);
    expect(texts).toEqual(['đắp nền đường K95']);
    wait(RESTART_DELAYS_MS[0]);
    hear(last(), result('lu lèn', false));
    hear(last(), result('lu lèn đạt', true));
    end(last());
    expect(texts).toEqual(['đắp nền đường K95', 'lu lèn đạt']);
  });

  it('đã nhận được chữ rồi Safari chặn lần tự mở lại: dừng êm, không báo đỏ', () => {
    setup();
    hear(instances[0], result('đổ bê tông', true));
    end(instances[0]);
    wait(RESTART_DELAYS_MS[0]);
    end(last(), 'not-allowed');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Nói mô tả' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('bấm dừng rồi bấm nói lại ngay: phiên cũ kết thúc muộn không mở thêm phiên, không hủy phiên đang nghe', () => {
    const { texts } = setup();
    fireEvent.click(screen.getByRole('button', { name: LISTENING }));
    fireEvent.click(screen.getByRole('button', { name: 'Nói mô tả' }));
    expect(instances).toHaveLength(2);
    end(instances[0], 'aborted');
    wait(10_000);
    expect(instances).toHaveLength(2);
    expect(screen.getByRole('button', { name: LISTENING })).toBeInTheDocument();
    hear(instances[1], result('lắp cốp pha', true));
    expect(texts).toEqual(['lắp cốp pha']);
  });

  it('bấm dừng trong lúc chờ mở lại: không tự nghe tiếp', () => {
    setup();
    end(instances[0]);
    fireEvent.click(screen.getByRole('button', { name: LISTENING }));
    wait(10_000);
    expect(instances).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('bấm dừng khi câu chưa chốt: chữ vẫn vào ô; rời màn hình thì chữ về muộn không ghi vào nháp', () => {
    const first = setup();
    hear(instances[0], result('trải cấp phối', false));
    fireEvent.click(screen.getByRole('button', { name: LISTENING }));
    end(instances[0]);
    expect(first.texts).toEqual(['trải cấp phối']);
    first.unmount();

    const second = setup();
    hear(last(), result('câu dở', false));
    second.unmount();
    expect(last().stopped).toBe(true);
    end(last());
    expect(second.texts).toEqual([]);
  });

  it('chỉ nhận kết quả tạm trên lõi WebKit của Apple; Android giữ cách cũ để không lặp chữ', () => {
    expect([IPHONE, IPHONE_CHROME, ANDROID, MAC_CHROME].map(isAppleWebKit)).toEqual([true, true, false, false]);
    setup();
    expect(last().interimResults).toBe(true);
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ANDROID);
    fireEvent.click(screen.getByRole('button', { name: LISTENING }));
    fireEvent.click(screen.getByRole('button', { name: 'Nói mô tả' }));
    expect(last().interimResults).toBe(false);
  });
});

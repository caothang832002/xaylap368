// docs/72, PL-17 — nhận dạng giọng nói tiếng Việt gửi ra dịch vụ ngoài CHỈ khi đã cấu hình đủ địa chỉ và khóa.
// Không có khóa thì không gọi đi đâu: người dùng dán chữ hoặc dùng micro của trình duyệt. Không ghi khóa vào nhật ký lỗi.

export const SPEECH_URL_ENV = 'NHAN_DANG_GIONG_NOI_URL';
export const SPEECH_KEY_ENV = 'NHAN_DANG_GIONG_NOI_KHOA';

export const SPEECH_MISSING =
  'Chưa cấu hình dịch vụ nhận dạng giọng nói. Hãy nói bằng micro của trình duyệt hoặc dán chữ vào ô, rồi bấm soạn giấy.';
export const SPEECH_FAILED =
  'Không gọi được dịch vụ nhận dạng giọng nói. Hãy nói bằng micro của trình duyệt hoặc dán chữ vào ô.';

export interface SpeechConfig {
  url: string;
  key: string;
}

export function speechConfig(env: NodeJS.ProcessEnv = process.env): SpeechConfig | null {
  const url = env[SPEECH_URL_ENV]?.trim() ?? '';
  const key = env[SPEECH_KEY_ENV]?.trim() ?? '';
  if (!url || !key) return null;
  return { url, key };
}

export interface SpeechHttp {
  fetch(url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
}

export interface SpeechResult {
  vanBan: string | null;
  loi: string | null;
  daGoiDichVu: boolean;
}

function textOf(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as { text?: unknown; vanBan?: unknown };
  const value = typeof record.vanBan === 'string' ? record.vanBan : typeof record.text === 'string' ? record.text : '';
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Gửi đoạn âm thanh (base64) tới dịch vụ đã cấu hình. Không cấu hình thì trả lời tiếng Việt, không ném lỗi.
 * Dịch vụ phải trả JSON `{ "text": "..." }` hoặc `{ "vanBan": "..." }`.
 */
export async function transcribeVietnamese(
  audioBase64: string,
  mime: string,
  env: NodeJS.ProcessEnv = process.env,
  http: SpeechHttp = { fetch: (url, init) => fetch(url, init) },
): Promise<SpeechResult> {
  const config = speechConfig(env);
  if (!config) return { vanBan: null, loi: SPEECH_MISSING, daGoiDichVu: false };
  try {
    const response = await http.fetch(config.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mime, lang: 'vi' }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return { vanBan: null, loi: SPEECH_FAILED, daGoiDichVu: true };
    const vanBan = textOf(await response.json());
    if (!vanBan) return { vanBan: null, loi: 'Dịch vụ nhận dạng không trả về chữ. Hãy dán chữ hoặc nói lại bằng micro của trình duyệt.', daGoiDichVu: true };
    return { vanBan, loi: null, daGoiDichVu: true };
  } catch {
    return { vanBan: null, loi: SPEECH_FAILED, daGoiDichVu: true };
  }
}

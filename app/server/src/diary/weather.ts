// PL-01 (docs/41): thời tiết là trường bắt buộc của nhật ký, đang nhập tay.
// docs/70: điền sẵn từ tọa độ công trường qua Open-Meteo (không cần khóa). Người lập vẫn sửa được.
// Mất mạng hoặc API lỗi thì trả lời kèm câu tiếng Việt, không chặn lưu nhật ký.

export const OPEN_METEO_HOST = 'https://api.open-meteo.com';

/** Mã thời tiết WMO (Open-Meteo) → câu tiếng Việt ngắn. Mã lạ giữ số để người lập sửa. */
export function weatherLabel(code: number): string {
  if (code === 0) return 'Trời quang';
  if (code === 1) return 'Chủ yếu quang';
  if (code === 2) return 'Có mây';
  if (code === 3) return 'Nhiều mây';
  if (code === 45 || code === 48) return 'Sương mù';
  if (code === 51 || code === 53 || code === 55) return 'Mưa phùn';
  if (code === 56 || code === 57) return 'Mưa phùn đóng băng';
  if (code === 61 || code === 63 || code === 65) return 'Mưa';
  if (code === 66 || code === 67) return 'Mưa đóng băng';
  if (code === 71 || code === 73 || code === 75 || code === 77) return 'Tuyết';
  if (code === 80 || code === 81 || code === 82) return 'Mưa rào';
  if (code === 85 || code === 86) return 'Mưa tuyết';
  if (code === 95) return 'Dông';
  if (code === 96 || code === 99) return 'Dông có mưa đá';
  return `Thời tiết mã ${code}`;
}

/** Mức "nặng" để một buổi có cả nắng và mưa thì hiện mưa. */
function severity(code: number): number {
  if (code >= 95) return 90;
  if (code >= 80) return 70;
  if (code >= 71) return 60;
  if (code >= 61) return 55;
  if (code >= 51) return 40;
  if (code >= 45) return 30;
  if (code === 3) return 20;
  if (code === 2) return 10;
  return 0;
}

export interface WeatherSlotInput {
  hour: number;
  code: number;
  temperatureC: number;
}

export interface WeatherDayText {
  sang: string | null;
  chieu: string | null;
  dem: string | null;
}

function slotOf(hour: number): 'sang' | 'chieu' | 'dem' {
  if (hour >= 5 && hour < 11) return 'sang';
  if (hour >= 11 && hour < 17) return 'chieu';
  return 'dem';
}

function describe(rows: WeatherSlotInput[]): string | null {
  if (!rows.length) return null;
  const worst = rows.reduce((best, row) => (severity(row.code) > severity(best.code) ? row : best), rows[0]!);
  const temps = rows.map((row) => row.temperatureC).filter((value) => Number.isFinite(value));
  const label = weatherLabel(worst.code);
  if (!temps.length) return label;
  const min = Math.round(Math.min(...temps));
  const max = Math.round(Math.max(...temps));
  return min === max ? `${label}, ${min}°C` : `${label}, ${min}–${max}°C`;
}

/** Gom giờ trong ngày thành sáng (5–11), chiều (11–17), đêm (còn lại). */
export function summarizeWeatherDay(rows: readonly WeatherSlotInput[]): WeatherDayText {
  const groups: Record<'sang' | 'chieu' | 'dem', WeatherSlotInput[]> = { sang: [], chieu: [], dem: [] };
  for (const row of rows) groups[slotOf(row.hour)].push(row);
  return { sang: describe(groups.sang), chieu: describe(groups.chieu), dem: describe(groups.dem) };
}

export function openMeteoUrl(latitude: number, longitude: number, date: string): string {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: 'weather_code,temperature_2m',
    timezone: 'Asia/Bangkok',
    start_date: date,
    end_date: date,
  });
  return `${OPEN_METEO_HOST}/v1/forecast?${params.toString()}`;
}

export interface OpenMeteoHourly {
  time?: unknown;
  weather_code?: unknown;
  temperature_2m?: unknown;
}

/** `Number(null)` ra 0 — không được hiểu thành trời quang 0°C. Bỏ giờ thiếu số. */
function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Đọc phần hourly của Open-Meteo. Giờ lấy từ chuỗi thời gian địa phương (`2026-12-09T06:00`). */
export function slotsFromOpenMeteo(hourly: OpenMeteoHourly | null | undefined, date: string): WeatherSlotInput[] {
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const codes = Array.isArray(hourly?.weather_code) ? hourly.weather_code : [];
  const temps = Array.isArray(hourly?.temperature_2m) ? hourly.temperature_2m : [];
  const rows: WeatherSlotInput[] = [];
  for (let i = 0; i < times.length; i += 1) {
    const stamp = String(times[i] ?? '');
    if (!stamp.startsWith(date)) continue;
    const hour = Number(stamp.slice(11, 13));
    const code = finiteOrNull(codes[i]);
    const temperatureC = finiteOrNull(temps[i]);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || code === null || temperatureC === null) continue;
    rows.push({ hour, code, temperatureC });
  }
  return rows;
}

export interface WeatherFetchResult {
  layDuoc: boolean;
  sang: string | null;
  chieu: string | null;
  dem: string | null;
  nguon: 'OPEN_METEO' | null;
  loi: string | null;
}

export interface WeatherHttp {
  fetch(url: string, init?: { signal?: AbortSignal }): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
}

/** Có thể thay trong bài kiểm thử. Bản chạy thật dùng fetch của Node. */
export const weatherClient: WeatherHttp = { fetch: (url, init) => fetch(url, init) };

const FAILURE = 'Không lấy được thời tiết từ Open-Meteo. Hãy nhập thời tiết bằng tay.';

export async function loadWeather(latitude: number, longitude: number, date: string, http: WeatherHttp = weatherClient): Promise<WeatherFetchResult> {
  const empty = (loi: string): WeatherFetchResult => ({ layDuoc: false, sang: null, chieu: null, dem: null, nguon: null, loi });
  try {
    const response = await http.fetch(openMeteoUrl(latitude, longitude, date), { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return empty(`${FAILURE} (HTTP ${response.status}).`);
    const body = (await response.json()) as { hourly?: OpenMeteoHourly };
    const text = summarizeWeatherDay(slotsFromOpenMeteo(body.hourly, date));
    if (!text.sang && !text.chieu && !text.dem) return empty('Nguồn thời tiết không có số liệu cho ngày này. Hãy nhập bằng tay.');
    return { layDuoc: true, ...text, nguon: 'OPEN_METEO', loi: null };
  } catch {
    return empty(FAILURE);
  }
}

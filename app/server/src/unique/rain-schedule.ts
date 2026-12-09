// docs/72 — lịch những việc sợ mưa so với dự báo Open-Meteo (đã có ở phần thời tiết nhật ký).
// Từ khóa "sợ mưa" là cấu hình gợi ý của 368, không phải phân loại trong tiêu chuẩn. Người có quyền tiến độ gật hoặc bỏ.
// Mất mạng thì báo không lấy được dự báo, không đổi ngày tiến độ.

export const RAIN_LEGAL_NOTE =
  'Gợi ý dời ngày chỉ để xem. Máy không tự sửa tiến độ. Việc nào sợ mưa do người dùng đánh dấu, hoặc khớp từ khóa gợi ý (bê tông, thảm nhựa, sơn kẻ, đắp đất) — danh sách từ khóa là cấu hình, không phải tiêu chuẩn.';

export interface RainKeyword {
  ma: string;
  tu: readonly string[];
}

/** Từ khóa gợi ý. Người dùng đánh dấu tay thì từ khóa không còn quyết. */
export const RAIN_KEYWORDS: readonly RainKeyword[] = [
  { ma: 'BE_TONG', tu: ['bê tông', 'đổ bt'] },
  { ma: 'THAM_NHUA', tu: ['thảm nhựa', 'bê tông nhựa'] },
  { ma: 'SON_KE', tu: ['sơn kẻ'] },
  { ma: 'DAP_DAT', tu: ['đắp đất', 'đắp nền'] },
];

export function suggestRainCode(name: string): string | null {
  const lower = name.toLowerCase();
  return RAIN_KEYWORDS.find((row) => row.tu.some((word) => lower.includes(word)))?.ma ?? null;
}

/** Mưa, mưa rào, dông — cùng ngưỡng "mưa" trở lên của mã WMO mà phần thời tiết nhật ký đang dùng (từ 61). */
export function isHeavyRainCode(code: number): boolean {
  return code >= 61;
}

export interface ForecastDay {
  ngay: string;
  muaNang: boolean;
}

export interface RainTask {
  id: string;
  ten: string;
  batDau: string;
  ketThuc: string;
  /** null = theo từ khóa; true/false = người dùng đã đánh dấu. */
  soMua: boolean | null;
}

export interface RainWarning {
  viecId: string;
  ten: string;
  ngayMua: string[];
  goiYNgay: string | null;
  goiY: string;
}

export function taskFearsRain(task: Pick<RainTask, 'ten' | 'soMua'>): boolean {
  if (task.soMua === true) return true;
  if (task.soMua === false) return false;
  return suggestRainCode(task.ten) !== null;
}

function overlaps(task: RainTask, day: string): boolean {
  return task.batDau <= day && day <= task.ketThuc;
}

/** Việc sợ mưa mà ngày kế hoạch đụng ngày dự báo mưa. Không đổi dữ liệu tiến độ. */
export function rainWarnings(tasks: readonly RainTask[], days: readonly ForecastDay[]): RainWarning[] {
  const rainy = days.filter((day) => day.muaNang).map((day) => day.ngay);
  const dry = days.filter((day) => !day.muaNang).map((day) => day.ngay);
  const warnings: RainWarning[] = [];
  for (const task of tasks) {
    if (!taskFearsRain(task)) continue;
    const hit = rainy.filter((day) => overlaps(task, day));
    if (!hit.length) continue;
    const first = hit[0]!;
    const suggest = dry.find((day) => day > first) ?? null;
    warnings.push({
      viecId: task.id,
      ten: task.ten,
      ngayMua: hit,
      goiYNgay: suggest,
      goiY: suggest
        ? `Ngày ${hit.join(', ')} dự báo mưa. Có thể xem ngày ${suggest} (còn trong cửa sổ dự báo, không mưa theo nguồn này). Máy không tự dời.`
        : `Ngày ${hit.join(', ')} dự báo mưa và không thấy ngày khô nào sau đó trong cửa sổ dự báo. Máy không tự dời.`,
    });
  }
  return warnings;
}

export interface OpenMeteoHourly {
  time?: unknown;
  weather_code?: unknown;
}

/** Gom giờ dự báo thành từng ngày. Một giờ mưa là cả ngày coi là mưa nặng để cảnh báo sớm. */
export function forecastDaysFromHourly(hourly: OpenMeteoHourly | null | undefined, from: string, to: string): ForecastDay[] {
  const times = Array.isArray(hourly?.time) ? hourly.time : [];
  const codes = Array.isArray(hourly?.weather_code) ? hourly.weather_code : [];
  const byDay = new Map<string, boolean>();
  for (let i = 0; i < times.length; i += 1) {
    const stamp = String(times[i] ?? '');
    const day = stamp.slice(0, 10);
    if (day < from || day > to) continue;
    const code = typeof codes[i] === 'number' ? codes[i] : Number(codes[i]);
    if (!Number.isFinite(code)) continue;
    byDay.set(day, (byDay.get(day) ?? false) || isHeavyRainCode(code));
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ngay, muaNang]) => ({ ngay, muaNang }));
}

export function forecastUrl(latitude: number, longitude: number, from: string, to: string): string {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: 'weather_code',
    timezone: 'Asia/Bangkok',
    start_date: from,
    end_date: to,
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

// M24-2 (docs/57 mục 7 số 15, mục 8): BỘ GIẢ LẬP phát sự kiện camera. Đọc kịch bản trong data/gia-lap/ và dựng các yêu cầu ĐÃ KÝ
// đúng như máy phân tích thật, để mọi kiểm thử và chạy thử không cần camera thật. Chỉ dữ liệu giả.
// Dùng từ kiểm thử (gửi qua supertest) hoặc từ dòng lệnh (camera-simulator-cli.ts, gửi qua HTTP).
import type { FireSeverity } from './camera-config.js';
import { signWithSecret } from './camera-signing.js';
import { HEADER_ANALYZER, HEADER_EVENT_KEY, HEADER_SIGNATURE, HEADER_TIMESTAMP } from './camera-signing.js';

export interface ScenarioEvent {
  khoa: string;
  maCamera: string;
  loai: string;
  truocPhut: number;
  keoDaiGiay?: number;
  soLieu: Record<string, unknown>;
  doTinCayBp?: number;
  anh?: boolean;
}
export interface Scenario {
  tienTo: string;
  maMayPhanTich: string;
  suKien: ScenarioEvent[];
  nhip?: { phienBanGoi?: string; tai: { cpuPct: number; gpuPct?: number; diaPct: number }; suKienDangCho?: number };
}
export interface SignedRequest {
  method: 'GET' | 'POST';
  path: string;
  headers: Record<string, string>;
  body: Buffer;
}

/** Ảnh PNG 1×1 hợp lệ (dữ liệu giả) dùng làm ảnh minh chứng. */
export const FAKE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

export function eventKeyOf(scenario: Scenario, event: ScenarioEvent): string {
  return `${scenario.tienTo}-${event.khoa}`;
}

/** CAM-1 (docs/75): dựng một sự kiện giả lập cảnh báo khói, lửa (KHOI_LUA) cho máy giả lập. */
export function buildFireSmokeEvent(input: {
  khoa: string;
  maCamera: string;
  mucDo: FireSeverity;
  soGiayDuyTri: number;
  truocPhut?: number;
  doTinCayBp?: number;
  anh?: boolean;
}): ScenarioEvent {
  return {
    khoa: input.khoa,
    maCamera: input.maCamera,
    loai: 'KHOI_LUA',
    truocPhut: input.truocPhut ?? 5,
    keoDaiGiay: Math.max(0, Math.trunc(input.soGiayDuyTri)),
    soLieu: { mucDo: input.mucDo, soGiayDuyTri: Math.max(0, Math.trunc(input.soGiayDuyTri)) },
    doTinCayBp: input.doTinCayBp ?? 8500,
    anh: input.anh ?? true,
  };
}

export function signedRequest(secret: string, analyzerCode: string, method: 'GET' | 'POST', path: string, body: Buffer | string, contentType: string | null, now: Date, extra: Record<string, string> = {}): SignedRequest {
  const buffer = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  const timestamp = String(now.getTime());
  return {
    method,
    path,
    body: buffer,
    headers: {
      [HEADER_ANALYZER]: analyzerCode,
      [HEADER_TIMESTAMP]: timestamp,
      [HEADER_SIGNATURE]: signWithSecret(secret, method, path, timestamp, buffer),
      ...(contentType ? { 'content-type': contentType } : {}),
      ...extra,
    },
  };
}

/** Dựng lô sự kiện của kịch bản tại thời điểm `now`. */
export function buildEventBatch(scenario: Scenario, now: Date): { guiLuc: string; suKien: Record<string, unknown>[] } {
  return {
    guiLuc: now.toISOString(),
    suKien: scenario.suKien.map((e) => {
      const start = new Date(now.getTime() - e.truocPhut * 60_000);
      return {
        eventKey: eventKeyOf(scenario, e),
        maCamera: e.maCamera,
        loai: e.loai,
        batDau: start.toISOString(),
        ketThuc: new Date(start.getTime() + (e.keoDaiGiay ?? 0) * 1000).toISOString(),
        soLieu: e.soLieu,
        ...(e.doTinCayBp !== undefined ? { doTinCayBp: e.doTinCayBp } : {}),
        moHinh: { ten: 'gia-lap', phienBan: '0.1' },
        nguon: 'GIA_LAP',
      };
    }),
  };
}

/** Toàn bộ chuỗi yêu cầu của kịch bản theo thứ tự: nhịp, lô sự kiện, ảnh minh chứng. Mỗi yêu cầu ký với dấu thời gian riêng (tăng dần 1 ms). */
export function buildScenarioRequests(scenario: Scenario, secret: string, now: Date, base = '/api/camera-ingest'): SignedRequest[] {
  let tick = 0;
  const at = () => new Date(now.getTime() + tick++);
  const out: SignedRequest[] = [];
  if (scenario.nhip) {
    const cameras = [...new Set(scenario.suKien.map((e) => e.maCamera))].map((maCamera) => ({ maCamera, coTinHieu: true, fps: 5 }));
    const body = JSON.stringify({ guiLuc: now.toISOString(), phienBanGoi: scenario.nhip.phienBanGoi, cameras, tai: scenario.nhip.tai, suKienDangCho: scenario.nhip.suKienDangCho ?? 0 });
    out.push(signedRequest(secret, scenario.maMayPhanTich, 'POST', `${base}/heartbeat`, body, 'application/json', at()));
  }
  out.push(signedRequest(secret, scenario.maMayPhanTich, 'POST', `${base}/events`, JSON.stringify(buildEventBatch(scenario, now)), 'application/json', at()));
  for (const e of scenario.suKien.filter((x) => x.anh)) {
    out.push(signedRequest(secret, scenario.maMayPhanTich, 'POST', `${base}/snapshots`, FAKE_PNG, 'image/png', at(), { [HEADER_EVENT_KEY]: eventKeyOf(scenario, e) }));
  }
  return out;
}

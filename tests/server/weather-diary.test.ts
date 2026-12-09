// PL-01, docs/70: điền thời tiết nhật ký từ Open-Meteo. HTTP giả lập, không gọi mạng.
import { describe, expect, it } from 'vitest';
import { loadWeather, slotsFromOpenMeteo, summarizeWeatherDay, weatherLabel, type WeatherHttp } from '../../app/server/src/diary/weather.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp } from './helpers/app.js';
import { afterAll, beforeAll } from 'vitest';

describe('thời tiết nhật ký: hàm thuần', () => {
  it('mã WMO ra câu tiếng Việt; buổi có cả nắng và mưa thì lấy mưa', () => {
    expect(weatherLabel(0)).toBe('Trời quang');
    expect(weatherLabel(61)).toBe('Mưa');
    expect(weatherLabel(95)).toBe('Dông');
    const text = summarizeWeatherDay([
      { hour: 6, code: 0, temperatureC: 24.2 },
      { hour: 9, code: 61, temperatureC: 27.6 },
      { hour: 14, code: 2, temperatureC: 31 },
      { hour: 20, code: 3, temperatureC: 26.4 },
    ]);
    expect(text.sang).toBe('Mưa, 24–28°C');
    expect(text.chieu).toBe('Có mây, 31°C');
    expect(text.dem).toBe('Nhiều mây, 26°C');
  });

  it('đọc giờ địa phương của Open-Meteo; HTTP lỗi hoặc mất mạng thì không ném, trả câu để nhập tay', async () => {
    const slots = slotsFromOpenMeteo({
      time: ['2026-12-09T08:00', '2026-12-10T08:00'],
      weather_code: [1, 65],
      temperature_2m: [25, 20],
    }, '2026-12-09');
    expect(slots).toEqual([{ hour: 8, code: 1, temperatureC: 25 }]);
    expect(slotsFromOpenMeteo({ time: ['2026-12-09T08:00', '2026-12-09T09:00'], weather_code: [null, 2], temperature_2m: [null, 28] }, '2026-12-09')).toEqual([{ hour: 9, code: 2, temperatureC: 28 }]);
    const ok: WeatherHttp = { fetch: async () => ({ ok: true, status: 200, json: async () => ({ hourly: { time: ['2026-12-09T08:00'], weather_code: [0], temperature_2m: [26] } }) }) };
    expect(await loadWeather(21.02, 105.85, '2026-12-09', ok)).toMatchObject({ layDuoc: true, sang: 'Trời quang, 26°C', nguon: 'OPEN_METEO', loi: null });
    const down: WeatherHttp = { fetch: async () => { throw new Error('mất mạng giả lập'); } };
    const failed = await loadWeather(21.02, 105.85, '2026-12-09', down);
    expect(failed.layDuoc).toBe(false);
    expect(failed.loi).toMatch(/nhập/);
    const http: WeatherHttp = { fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }) };
    expect((await loadWeather(21, 105, '2026-12-09', http)).loi).toMatch(/503/);
  });
});

describe.skipIf(!hasDatabase)('thời tiết nhật ký: API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường thời tiết giả lập');
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: await createProject(t.prisma, 'Dự án khác') }]);
    (t as TestApp & { engineer: typeof engineer; outsider: typeof outsider }).engineer = engineer;
    (t as TestApp & { outsider: typeof outsider }).outsider = outsider;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('chưa có tọa độ thì báo nhập tay, không lỗi 500; người ngoài dự án không thấy', async () => {
    const engineer = (t as TestApp & { engineer: { id: string; token: string } }).engineer;
    const outsider = (t as TestApp & { outsider: { id: string; token: string } }).outsider;
    const body = (await api(t.app, engineer).get(`/du-an/${projectId}/thoi-tiet?ngay=2026-12-09`).expect(200)).body;
    expect(body).toMatchObject({ layDuoc: false, sang: null });
    expect(body.loi).toMatch(/tọa độ công trường/);
    await api(t.app, outsider).get(`/du-an/${projectId}/thoi-tiet?ngay=2026-12-09`).expect(404);
    await api(t.app, engineer).get(`/du-an/${projectId}/thoi-tiet?ngay=không-phải-ngày`).expect(400);
  });
});

// M24-8b (docs/57 mục 6.2, 7 số 11 và 15; data/gia-lap/m24-camera-tuan.json): dữ liệu giả lập camera — máy phân tích, camera, vùng, lịch chụp,
// hồ sơ pháp lý dở dang (PL-44, PL-70: chỉ cảnh báo vàng) và kịch bản sự kiện một tuần gửi qua cổng nhận có ký như máy thật.
// Cấu hình camera là chung toàn công ty nên bài nạp qua API KHÔNG tạm nâng "nhận trễ" (chỉ gửi 3 ngày gần nhất, trong 72 giờ); phần nâng rồi
// trả lại cấu hình được kiểm bằng máy chủ giả trong bộ nhớ.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { CAMERA_EVENT_KINDS, parseEvent } from '../../app/server/src/camera/camera-event-schema.js';
import { addDays, expandCameraWeek, fetchSender, lateHoursNeeded, loadCameraWeek, vnDate, type CameraSeedResult } from '../../app/server/src/seed/fake-camera-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createProject, createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const spec: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m24-camera-tuan.json', import.meta.url), 'utf8'));
const codeOf = (k: string) => spec.camera.find((c: Json) => c.khoa === k)?.ma ?? `?${k}`;
const fakeZone = (k: string) => (spec.vung.some((z: Json) => z.khoa === k) ? { zoneKey: '00000000-0000-4000-8000-000000000001', phienBan: 1 } : null);
// 23:00 giờ Việt Nam: mọi sự kiện của hôm nay đã kết thúc.
const lateEvening = new Date('2026-12-04T16:00:00Z');

describe('M24-8b: bộ dữ liệu camera một tuần (không cần cơ sở dữ liệu)', () => {
  it('số 15: bảy ngày, đủ mọi loại sự kiện (CAM-3 thêm che, lệch, mờ); mọi sự kiện qua lược đồ chặt; eventKey không trùng; trải lại ra đúng như cũ', () => {
    const days = expandCameraWeek(spec, codeOf, fakeZone, lateEvening);
    expect(days.map((d) => d.ngay)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    const all = days.flatMap((d) => d.suKien);
    expect(new Set(all.map((e) => e.loai))).toEqual(new Set(CAMERA_EVENT_KINDS));
    for (const e of all) expect(parseEvent(e), String(e.eventKey)).toMatchObject({ ok: true });
    expect(new Set(all.map((e) => e.eventKey)).size).toBe(all.length);
    expect(expandCameraWeek(spec, codeOf, fakeZone, lateEvening)).toEqual(days);
    // Ảnh tiến độ theo lịch chụp mỗi ngày, cùng ảnh minh chứng cảnh báo.
    for (const d of days) expect(d.anh.filter((k) => k.includes('-anh-')).length).toBe(7);
  });

  it('biến động theo ngày: ngày -2 mất tín hiệu camera máy (bỏ đoạn máy chạy buổi sáng) và có người ngoài giờ; ngày -1 cảnh báo dưới độ tin cậy, sự kiện trong vùng bỏ qua', () => {
    const days = expandCameraWeek(spec, codeOf, fakeZone, lateEvening);
    const day = (lech: number) => days.find((d) => d.lech === lech)!;
    const keys = (lech: number) => day(lech).suKien.map((e) => String(e.eventKey).replace(`${spec.tienTo}-${day(lech).ngay}-`, ''));
    expect(keys(-2)).toEqual(expect.arrayContaining(['mat-tin-hieu-0800', 'co-tin-hieu-1130', 'ngoai-gio-1940']));
    expect(keys(-2)).not.toContain('may-sang-chay');
    expect(keys(-3)).toContain('may-sang-chay');
    expect(day(-1).suKien.find((e) => String(e.eventKey).endsWith('khong-mu-thap-1515'))?.doTinCayBp).toBeLessThan(6000);
    expect(keys(0)).toEqual(keys(-6)); // hôm nay và ngày đầu đều chỉ là mẫu ngày
    // Giờ Việt Nam: 07:00 ngày 04/12 là 00:00 UTC.
    expect(day(0).suKien.find((e) => String(e.eventKey).endsWith('anh-07-toan-canh'))?.batDau).toBe('2026-12-04T00:00:00.000Z');
  });

  it('sự kiện chưa kết thúc lúc nạp không gửi; tuLech chỉ lấy những ngày gần nhất; vùng chưa khai thì báo lỗi', () => {
    const morning = new Date('2026-12-04T02:00:00Z'); // 09:00 giờ Việt Nam
    const today = expandCameraWeek(spec, codeOf, fakeZone, morning).at(-1)!;
    expect(today.ngay).toBe('2026-12-04');
    for (const e of today.suKien) expect(Date.parse(String(e.ketThuc))).toBeLessThanOrEqual(morning.getTime());
    expect(today.suKien.some((e) => String(e.eventKey).endsWith('may-sang-chay'))).toBe(false); // 07:30–11:30 chưa xong
    expect(today.suKien.some((e) => String(e.eventKey).endsWith('xe-0810-ra'))).toBe(true);
    expect(expandCameraWeek(spec, codeOf, fakeZone, morning, { tuLech: -2 }).map((d) => d.lech)).toEqual([-2, -1, 0]);
    expect(() => expandCameraWeek(spec, codeOf, () => null, morning)).toThrow(/vùng/);
  });

  it('số 11: không có trường danh tính; camera không có địa chỉ luồng, IP, mật khẩu; mọi tên đều ghi "giả lập"', () => {
    const text = JSON.stringify(spec);
    for (const banned of ['rtsp', 'http://', 'matKhau', 'password', 'bienSo', 'danhTinh', 'khuonMat', 'hoTen']) expect(text).not.toContain(banned);
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    for (const c of spec.camera) expect(c.ten).toContain('giả lập');
    expect(spec.mayPhanTich.ten).toContain('giả lập');
    const cams = new Set(spec.camera.map((c: Json) => c.khoa));
    for (const z of spec.vung) {
      expect(cams.has(z.camera)).toBe(true);
      expect(z.diem.length).toBe(z.loai === 'VACH_CONG' ? 2 : Math.max(3, z.diem.length));
      for (const [x, y] of z.diem) expect(x >= 0 && x <= 1 && y >= 0 && y <= 1).toBe(true);
    }
    for (const s of spec.lichChup) expect(cams.has(s.camera)).toBe(true);
  });

  it('cửa sổ nhận trễ cần cho cả tuần tính từ 00:00 ngày cũ nhất (giờ Việt Nam)', () => {
    expect(vnDate(new Date('2026-12-03T18:00:00Z'))).toBe('2026-12-04');
    expect(addDays('2026-12-01', -3)).toBe('2026-11-28');
    // 23:00 ngày 04/12 → 00:00 ngày 28/11 là 6 ngày 23 giờ = 167 giờ, thêm 1 giờ dư.
    expect(lateHoursNeeded(7, lateEvening)).toBe(168);
    expect(lateHoursNeeded(7, lateEvening)).toBeGreaterThan(72);
  });

  it('lệnh nạp thật tạm nâng "nhận trễ" rồi trả lại đúng cấu hình cũ, kể cả khi cổng nhận lỗi giữa chừng', async () => {
    const puts: Json[] = [];
    let config: Json = { nhanTreGio: 72, cuaSoGopPhut: 10 };
    let n = 0;
    const api: ApiClient = {
      login: async () => 't',
      call: async (method, path, body) => {
        if (method === 'GET' && path === '/camera/may-phan-tich') return [];
        if (method === 'GET' && path === '/camera/cau-hinh') return { ...config, macDinh: { nhanTreGio: 72 } };
        if (method === 'PUT' && path === '/camera/cau-hinh') {
          puts.push(body);
          config = body;
          return body;
        }
        if (path === '/camera/may-phan-tich') return { id: 'm1', biMat: 'bi-mat-gia' };
        if (path.endsWith('/vung')) return { id: `v${++n}`, vungKhoa: '00000000-0000-4000-8000-000000000002', phienBan: 1 };
        if (path === '/camera/camera') return { id: `c${++n}` };
        if (path.startsWith('/camera/phap-ly/')) return { hoSoId: 'pl1' };
        return {};
      },
    };
    const send = async () => ({ status: 500, body: { loi: 'giả lỗi' } });
    await expect(loadCameraWeek(api, { now: lateEvening, duAnId: 'd1', adminToken: 't', suffix: '', send, tamNangNhanTre: true, nghiMs: 0 }, spec)).rejects.toThrow(/nhịp/);
    expect(puts).toEqual([{ nhanTreGio: 168, cuaSoGopPhut: 10 }, { nhanTreGio: 72, cuaSoGopPhut: 10 }]);
    expect(config).toEqual({ nhanTreGio: 72, cuaSoGopPhut: 10 });
  });
});

describe.skipIf(!hasDatabase)('M24-8b: nạp bộ camera giả lập qua API và cổng nhận có ký', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let projectId: string;
  let result: CameraSeedResult;
  let origin: string;
  const password = 'mat-khau-gia-lap-m24';
  const suffix = `-${uniq('T').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-8)}`;
  const run = () => loadCameraWeek(client, { now: new Date(), duAnId: projectId, adminToken, suffix, send: fetchSender(origin), tamNangNhanTre: false, tuLech: -2, nghiMs: 0 }, { ...spec, tienTo: `${spec.tienTo}${suffix}` });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
    client = httpApiClient(`${origin}/api`);
    const adminName = uniq('nap-m24');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    projectId = await createProject(t.prisma, 'Dự án giả lập M24-8b');
    result = await run();
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('máy phân tích, bốn camera thuộc dự án cả tuần, năm vùng, lịch chụp; bí mật không nằm trong kết quả nạp', async () => {
    expect(result.boQua).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/biMat|bi-mat/);
    const cameras = await t.prisma.camera.findMany({ where: { id: { in: Object.values(result.cameraIds) } }, include: { periods: true } });
    expect(cameras).toHaveLength(4);
    for (const c of cameras) {
      expect(c.analyzerId).toBe(result.mayPhanTichId);
      expect(c.periods).toEqual([expect.objectContaining({ projectId, toDate: null })]);
      expect(c.periods[0]!.fromDate.toISOString().slice(0, 10) <= addDays(vnDate(new Date()), -6)).toBe(true);
    }
    const zones = await t.prisma.cameraZone.findMany({ where: { cameraId: { in: Object.values(result.cameraIds) } } });
    expect(zones.map((z) => z.kind).sort()).toEqual(['VACH_CONG', 'VUNG_BO_QUA', 'VUNG_CAM', 'VUNG_LAM_VIEC', 'VUNG_MAY']);
    expect(await t.prisma.cameraSnapshotSchedule.count({ where: { cameraId: { in: Object.values(result.cameraIds) } } })).toBe(4);
  });

  it('số 15: sự kiện các ngày gần nhất được nhận qua cổng có ký, không lỗi, đúng dự án; ảnh minh chứng nguồn CAMERA; đối chiếu đã chạy', async () => {
    expect(result.loi).toEqual([]);
    expect(result.ngay).toHaveLength(3);
    const events = await t.prisma.cameraEvent.findMany({ where: { analyzerId: result.mayPhanTichId! } });
    expect(events.length).toBe(result.suKienNhanMoi);
    expect(events.length).toBeGreaterThan(40);
    for (const e of events) expect(e.projectId).toBe(projectId);
    const photos = await t.prisma.attachment.count({ where: { entityType: 'CameraEvent', entityId: { in: events.map((e) => e.id) }, captureSource: 'CAMERA' } });
    expect(photos).toBe(result.anhNhan);
    expect(result.anhNhan).toBeGreaterThan(0);
    expect(await t.prisma.cameraReconciliation.count({ where: { projectId } })).toBeGreaterThan(0);
    expect(await t.prisma.cameraHourlyCount.count({ where: { projectId } })).toBeGreaterThan(0);
  });

  it('số 5: cảnh báo dưới độ tin cậy và sự kiện trong vùng bỏ qua bị BO_QUA; người ngoài giờ ngày -2 vào hàng cảnh báo', async () => {
    const byKey = async (lech: number, khoa: string) =>
      t.prisma.cameraEvent.findFirstOrThrow({ where: { eventKey: `${spec.tienTo}${suffix}-${addDays(vnDate(new Date()), lech)}-${khoa}` } });
    expect(await byKey(-1, 'khong-mu-thap-1515')).toMatchObject({ status: 'BO_QUA', skipReason: 'DUOI_DO_TIN_CAY' });
    expect(await byKey(-1, 'nguoi-duong-dan-0900')).toMatchObject({ status: 'BO_QUA', skipReason: 'TRONG_VUNG_BO_QUA' });
    expect((await byKey(-2, 'ngoai-gio-1940')).status).not.toBe('BO_QUA');
  });

  it('PL-44, PL-70: hồ sơ pháp lý dở dang — có ngày thông báo, còn cảnh báo vàng thiếu đánh giá tác động và biển báo; ảnh mẫu lấy từ ảnh tiến độ', async () => {
    const res = await fetch(`${origin}/api/camera/phap-ly`, { headers: { authorization: `Bearer ${adminToken}` } });
    const rows = (await res.json()) as Json[];
    const row = rows.find((r) => r.duAn.id === projectId);
    expect(row.hoSoId).toBe(result.phapLyId);
    expect(row.ngayThongBao).toBe(addDays(new Date().toISOString().slice(0, 10), -10));
    expect(row.canhBao.map((c: Json) => c.ma)).toEqual(expect.arrayContaining(['PL-44', 'PL-70']));
    for (const c of row.canhBao) expect(c.muc).toBe('CANH_BAO');
    const cams = await t.prisma.camera.findMany({ where: { id: { in: Object.values(result.cameraIds) } } });
    const withSample = cams.filter((c) => c.sampleImageId);
    expect(withSample.length).toBe(Object.keys(result.anhMauIds).length);
    expect(withSample.length).toBeGreaterThan(0);
  });

  it('nạp lại: máy phân tích đã có thì bỏ qua, không tạo trùng', async () => {
    const again = await run();
    expect(again.boQua).toBe(true);
    expect(await t.prisma.camera.count({ where: { analyzerId: result.mayPhanTichId! } })).toBe(4);
  });
});

// GD-22d (docs/57 mục 6.2; data/gia-lap/gd22d-camera-du-an.json): camera giả lập cho dự án GLC của bộ công ty — mục Camera của dự án
// có camera, sự kiện, ảnh minh chứng JPEG; hồ sơ pháp lý camera đủ, không còn cảnh báo PL-44, PL-70 (CHUA-DOI-CHIEU); chạy lại không
// nhân đôi. Mọi dữ liệu là giả lập.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { cameraProjects, cameraSuffix, projectCameraData, projectCameraSpec } from '../../app/server/src/seed/fake-company-camera.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { cameraPhotoKind } from '../../app/server/src/seed/fake-site-photos.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODE = 'GLC-NA-01';

describe('GD-22d: bộ camera dự án trong tệp', () => {
  it('bốn dự án GLC-NA-01..04 đều có trong bộ công ty; phần camera nối sau GL-8e, liền một khối', () => {
    expect(cameraProjects(full).map((p: Json) => p.ma)).toEqual(['GLC-NA-01', 'GLC-NA-02', 'GLC-NA-03', 'GLC-NA-04']);
    const units = companyUnits(full);
    const cams = units.filter((u) => u.startsWith('camera:'));
    expect(cams).toEqual(['camera:GLC-NA-01', 'camera:GLC-NA-02', 'camera:GLC-NA-03', 'camera:GLC-NA-04']);
    // GD-22: bốn đợt GD-22a–d nối sau GL-8e; các phần của một đợt liền một khối trong nhóm GL-8 (đợt khác có thể đứng sau).
    { const i = units.indexOf(cams[0]!); expect(units.slice(i, i + cams.length)).toEqual(cams); expect(i).toBeGreaterThan(units.lastIndexOf(units.find((u) => u.startsWith('tai-chinh:'))!)); }
    expect(lateUnits(units)).toEqual(expect.arrayContaining(cams));
  });

  it('mã máy, camera hợp lệ (chữ không dấu, số, gạch, ≤ 40 ký tự) kể cả có hậu tố kiểm thử; tên có "(giả lập)"; ảnh đúng loại camera', () => {
    const spec = projectCameraSpec('GLC-NA-04', 3, '.gl8d-ab12cd');
    expect(cameraSuffix('.gl8d-ab12cd')).toBe('GL8D-AB12CD');
    for (const ma of [spec.mayPhanTich.ma, ...spec.camera.map((c: Json) => c.ma)]) expect(ma).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
    expect(new Set(spec.camera.map((c: Json) => c.ma)).size).toBe(3);
    for (const x of [spec.mayPhanTich, ...spec.camera, ...spec.vung]) expect(x.ten).toContain('(giả lập)');
    // Số người tăng theo thứ tự dự án; số xe tải +1 ở dự án thứ chẵn (chỉ số lẻ).
    const base = projectCameraSpec('GLC-NA-01', 0, '');
    const people = (s: Json) => s.tuan.mauNgay.find((e: Json) => e.khoa === 'nguoi-1000').soLieu.soNguoi;
    expect(people(spec) - people(base)).toBe(6);
    // Khóa ảnh tiến độ theo camera → đúng loại ảnh JPEG giả lập.
    const keyOf = (khoa: string) => `${base.tienTo}-2026-12-15-${khoa}`;
    expect(cameraPhotoKind(keyOf('anh-07-cong'))).toBe('cong');
    expect(cameraPhotoKind(keyOf('anh-07-may'))).toBe('may');
    expect(cameraPhotoKind(keyOf('anh-11-toan-canh'))).toBe('toan-canh');
    // Không khuôn mặt, danh tính, biển số, địa chỉ luồng hay mật khẩu trong tệp.
    expect(JSON.stringify(projectCameraData())).not.toMatch(/rtsp:|bienSo|matKhau|password|\d{2}[A-Z]-\d{3}/i);
  });
});

/** Tệp thu gọn: một dự án có camera. */
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === CODE) };

describe.skipIf(!hasDatabase)('GD-22d: nạp camera dự án qua API và cổng nhận có ký (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gd22d')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 900_000 });
  const units = companyUnits(data);
  const needed = (u: string) => u.startsWith('khung:') || u === `du-an:${CODE}` || u === `camera:${CODE}`;
  const projectOf = () => t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } });
  const camerasOf = async () => {
    const project = await projectOf();
    return t.prisma.camera.findMany({ where: { periods: { some: { projectId: project.id } } }, orderBy: { code: 'asc' } });
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gd22d');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Chỉ khung, dự án và phần camera (các phần khác không cần cho camera).
    store.value = { daNap: units.filter((u) => !needed(u)), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(r.dangDo).toEqual([]);
    expect(r.daNapLanNay).toContain(`camera:${CODE}`);
    expect(r.xong).toBe(true);
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('ba camera (toàn cảnh, cổng, máy) thuộc dự án, một máy phân tích riêng của dự án; bốn vùng; lịch chụp', async () => {
    const cameras = await camerasOf();
    const s = cameraSuffix(suffix);
    expect(cameras.map((c) => c.code)).toEqual([`CAM-${CODE}-CG${s}`, `CAM-${CODE}-MY${s}`, `CAM-${CODE}-TC${s}`]);
    expect(new Set(cameras.map((c) => c.analyzerId)).size).toBe(1);
    const analyzer = await t.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: cameras[0]!.analyzerId! } });
    expect(analyzer.code).toBe(`MAY-${CODE}${s}`);
    expect(await t.prisma.cameraZone.count({ where: { cameraId: { in: cameras.map((c) => c.id) } } })).toBe(4);
    expect(await t.prisma.cameraSnapshotSchedule.count({ where: { cameraId: { in: cameras.map((c) => c.id) } } })).toBe(3);
  });

  it('GET /camera/tong-quan của dự án có camera và số liệu; sự kiện gửi qua cổng nhận, ảnh minh chứng là JPEG', async () => {
    const project = await projectOf();
    const view = await client.call('GET', `/camera/tong-quan?duAnId=${project.id}`, null, adminToken);
    expect(JSON.stringify(view)).toContain(`CAM-${CODE}-TC`);
    const cameras = await camerasOf();
    const events = await t.prisma.cameraEvent.findMany({ where: { cameraId: { in: cameras.map((c) => c.id) } }, select: { id: true, kind: true, source: true } });
    expect(events.length).toBeGreaterThan(10);
    expect(new Set(events.map((e) => e.source))).toEqual(new Set(['GIA_LAP']));
    expect(events.some((e) => e.kind === 'ANH_TIEN_DO')).toBe(true);
    expect(events.some((e) => e.kind === 'XE_QUA_VACH')).toBe(true);
    const photos = await t.prisma.attachment.findMany({ where: { entityType: 'CameraEvent', entityId: { in: events.map((e) => e.id) } }, select: { mimeType: true, size: true } });
    expect(photos.length).toBeGreaterThan(0);
    for (const p of photos) {
      expect(p.mimeType).toBe('image/jpeg');
      expect(p.size).toBeGreaterThan(10_000);
    }
  });

  it('PL-44, PL-70: hồ sơ pháp lý camera của dự án đủ (có tệp đánh giá tác động) — không còn cảnh báo', async () => {
    const project = await projectOf();
    const rows = (await client.call('GET', '/camera/phap-ly', null, adminToken)) as Json[];
    const row = rows.find((r) => r.duAn.id === project.id);
    expect(row).toBeDefined();
    expect(row.soTepDanhGia).toBe(1);
    expect(row.daCoBienBao).toBe(true);
    expect(row.quyChe).toContain('(giả lập)');
    expect(row.canhBao).toEqual([]);
  });

  it('chạy lại không nhân đôi: máy phân tích đã có thì phần camera là dở dang', async () => {
    const cameras = await camerasOf();
    const count = () => Promise.all([t.prisma.camera.count({ where: { id: { in: cameras.map((c) => c.id) } } }), t.prisma.cameraEvent.count({ where: { cameraId: { in: cameras.map((c) => c.id) } } })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => u !== `camera:${CODE}`);
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.dangDo).toEqual([`camera:${CODE}`]);
    expect(await count()).toEqual(before);
    expect(await camerasOf()).toHaveLength(3);
  }, 300_000);
});

// GL-8b (docs/59): ảnh và bản vẽ của bộ công ty giả lập — bản vẽ có phiên bản, theo dõi, xác nhận đã xem, đánh dấu, ghim; ảnh 360 theo điểm
// chụp và ngày, ghim lỗi; đợt bay flycam, ảnh flycam và toàn tuyến theo lý trình; hồ sơ dự án có phiên bản; tem vị trí; album và chia sẻ.
// Mọi ảnh, bản vẽ, văn bản đều do máy tự dựng và ghi "giả lập".
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { chainageMeters, chainageText, DRONE_BATCHES, drawingPdf, droneImage, PANO_DAYS, panoImage, splitChainage } from '../../app/server/src/seed/fake-company-media.js';
import { lateUnits, companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const CODE = 'GLC-NA-01';
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === CODE) };
const pngSize = (buf: Buffer) => ({ sig: buf.subarray(1, 4).toString('latin1'), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

describe('GL-8b: ảnh và bản vẽ giả lập — phần tính thuần', () => {
  it('mỗi dự án có phần tiền có một phần anh:<mã>, nối sau cùng', () => {
    const units = companyUnits(full);
    const media = units.filter((u) => u.startsWith('anh:'));
    expect(media).toEqual(moneyProjects(full).map((p: Json) => `anh:${p.ma}`));
    // Nằm liền một khối trong nhóm GL-8 (nối sau tài khoản kiêm nhiệm); các đợt GL-8 khác có thể đứng sau.
    const late = lateUnits(units);
    expect(late.slice(late.indexOf(media[0]!), late.indexOf(media[0]!) + media.length)).toEqual(media);
  });

  it('lý trình: đọc, ghi, chia đoạn liền nhau', () => {
    expect(chainageText(13400)).toBe('Km13+400');
    expect(chainageText(1005)).toBe('Km1+005');
    expect(chainageMeters('Km13+400')).toBe(13400);
    expect(chainageMeters('km 2 + 50')).toBe(2050);
    expect(chainageMeters('abc')).toBeNull();
    const parts = splitChainage(13400, 14922, 5);
    expect(parts).toHaveLength(5);
    expect(parts[0]![0]).toBe(13400);
    expect(parts[4]![1]).toBe(14922);
    for (let i = 1; i < parts.length; i++) expect(parts[i]![0]).toBe(parts[i - 1]![1]);
  });

  it('ảnh tự vẽ là PNG đúng kích thước; ảnh 360 rộng gấp đôi cao; bản vẽ là PDF', async () => {
    const base = { code: CODE, from: 13400, to: 14922, viewFrom: 13400, viewTo: 13704, progress: 0.3, bridge: [13360, 13560] as [number, number], piers: [13440, 13480], title: 'ẢNH FLYCAM GIẢ LẬP', date: '2026-12-10', seed: 5 };
    expect(pngSize(droneImage(base, 1200, 800))).toEqual({ sig: 'PNG', w: 1200, h: 800 });
    expect(pngSize(panoImage({ code: CODE, spot: 'P1', date: '2026-12-10', progress: 0.5, bridge: true, seed: 3 }))).toEqual({ sig: 'PNG', w: 1600, h: 800 });
    // Ảnh khác nhau theo tiến độ (đợt bay sau có nhiều phần đã thi công hơn).
    expect(droneImage({ ...base, progress: 0.1 }, 600, 400).equals(droneImage({ ...base, progress: 0.9 }, 600, 400))).toBe(false);
    const pdf = Buffer.from(await drawingPdf({ code: CODE, projectName: 'Dự án giả lập', number: 'X-01', title: 'Mặt bằng', revision: 'A', kind: 'THIET_KE', date: '2026-10-01', from: 13400, to: 14922, piers: [] }));
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(DRONE_BATCHES.map((b) => b.heSo)).toEqual([0.15, 0.7, 1]);
    expect([...PANO_DAYS].sort((a, b) => b - a)).toEqual([...PANO_DAYS]);
  });
});

describe.skipIf(!hasDatabase)('GL-8b: nạp ảnh và bản vẽ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl8b')}`;
  const store = memoryProgressStore();
  let projectId = '';

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-anh');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Chuỗi mua hàng GL-8a không liên quan: đánh dấu đã nạp để bài chạy nhanh hơn.
    store.value = { daNap: companyUnits(data).filter((u) => u.startsWith('mua-hang:')), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 900_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    projectId = (await t.prisma.project.findUniqueOrThrow({ where: { code: `${CODE}${suffix}` } })).id;
  }, 900_000);

  afterAll(async () => {
    await t?.close();
  });

  it('bản vẽ: mặt bằng tổng thể có bản thiết kế bị thay thế bởi bản điều chỉnh đã duyệt; có bản nháp, bản đang chia sẻ; bản đã duyệt đều có tệp PDF', async () => {
    const drawings = await t.prisma.drawing.findMany({ where: { projectId }, include: { revisions: true } });
    expect(drawings.length).toBeGreaterThanOrEqual(3);
    const plan = drawings.find((d) => d.number.endsWith('-MB-01'))!;
    expect(plan.revisions.map((r) => [r.label, r.kind, r.status]).sort()).toEqual([['A', 'THIET_KE', 'DA_DUYET'], ['B', 'DIEU_CHINH', 'DA_DUYET']]);
    const revisions = drawings.flatMap((d) => d.revisions);
    expect(revisions.some((r) => r.status === 'NHAP' && !r.sharedAt)).toBe(true);
    expect(revisions.some((r) => r.status === 'NHAP' && r.sharedAt)).toBe(true);
    for (const r of revisions.filter((x) => x.status === 'DA_DUYET')) {
      expect(r.approvalRef).toMatch(/giả lập/);
      // GL-8b2: bản đã duyệt nào cũng qua Chia sẻ trước, nên nạp được cả khi công ty bật cấu hình bắt buộc chia sẻ trước khi phát hành (VC-1).
      expect(r.sharedAt, r.label).not.toBeNull();
      expect(r.sharedAt!.getTime()).toBeLessThanOrEqual(r.recordedAt!.getTime());
      const files = await t.prisma.attachment.findMany({ where: { entityType: 'DrawingRevision', entityId: r.id } });
      expect(files.map((f) => f.mimeType)).toContain('application/pdf');
    }
    // Theo dõi, xác nhận đã xem: chỉ huy trưởng đã xem bản B của mặt bằng.
    expect(await t.prisma.drawingWatcher.count({ where: { projectId } })).toBeGreaterThanOrEqual(2);
    const planB = plan.revisions.find((r) => r.label === 'B')!;
    const acks = await t.prisma.drawingRevisionAck.findMany({ where: { revisionId: planB.id } });
    expect(acks.some((a) => a.ackedAt)).toBe(true);
    expect(await t.prisma.drawingMarkup.count({ where: { projectId } })).toBeGreaterThanOrEqual(3);
    expect(await t.prisma.drawingPin.count({ where: { projectId, kind: 'TON_TAI' } })).toBeGreaterThanOrEqual(1);
  });

  it('ảnh 360: bốn điểm chụp trên mặt bằng bản B, mỗi điểm ba ngày, ảnh 2:1; ghim lỗi mở phiếu khắc phục từ ảnh 360', async () => {
    const points = await t.prisma.capturePoint360.findMany({ where: { projectId } });
    expect(points).toHaveLength(4);
    const plan = await t.prisma.drawing.findFirstOrThrow({ where: { projectId, number: { endsWith: '-MB-01' } }, include: { revisions: true } });
    expect(new Set(points.map((p) => p.revisionId))).toEqual(new Set([plan.revisions.find((r) => r.label === 'B')!.id]));
    const photos = await t.prisma.sitePhoto360.findMany({ where: { projectId } });
    expect(photos.filter((p) => p.capturePointId)).toHaveLength(4 * PANO_DAYS.length);
    expect(photos.every((p) => p.width === 2 * (p.height ?? 0) && p.ratioNote === null)).toBe(true);
    const pins = await t.prisma.sitePhoto360Pin.findMany({ where: { projectId } });
    expect(pins.length).toBeGreaterThanOrEqual(2);
    expect(await t.prisma.siteIssue.count({ where: { projectId, sourceType: 'ANH_360' } })).toBeGreaterThanOrEqual(2);
  });

  it('flycam: ba đợt bay, mỗi đợt 5 ảnh flycam và 1 ảnh toàn tuyến, lý trình trong phạm vi tuyến; tải lại được tệp PNG', async () => {
    const p = data.duAn[0];
    const from = chainageMeters(p.lyTrinh.tu)!, to = chainageMeters(p.lyTrinh.den)!;
    const batches = await t.prisma.droneSurveyBatch.findMany({ where: { projectId } });
    expect(batches).toHaveLength(DRONE_BATCHES.length);
    const photos = await t.prisma.dronePhoto.findMany({ where: { projectId } });
    expect(photos.filter((x) => x.kind === 'FLYCAM')).toHaveLength(DRONE_BATCHES.length * 5);
    expect(photos.filter((x) => x.kind === 'TOAN_TUYEN')).toHaveLength(DRONE_BATCHES.length);
    expect(photos.every((x) => x.chainageFromM! >= from && (x.chainageToM ?? x.chainageFromM!) <= to)).toBe(true);
    const engineer = data.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(CODE));
    const token = await client.login(`${engineer.tenDangNhap}${suffix}`, password);
    const res = await fetch(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api/anh-tuyen/anh/${photos[0]!.id}/tep`, { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).subarray(1, 4).toString('latin1')).toBe('PNG');
  });

  it('hồ sơ dự án, tem vị trí, album: tài liệu có phiên bản 2; tem gắn bản vẽ, ảnh 360, hồ sơ, lỗi; album chia sẻ cho tư vấn giám sát', async () => {
    const docs = await t.prisma.projectDocument.findMany({ where: { projectId }, include: { versions: true } });
    expect(docs.length).toBeGreaterThanOrEqual(5);
    expect(docs.some((d) => d.versions.length === 2)).toBe(true);
    const links = await t.prisma.locationTagLink.findMany({ where: { projectId } });
    expect(await t.prisma.locationTag.count({ where: { projectId } })).toBeGreaterThanOrEqual(2);
    for (const kind of ['BAN_VE', 'ANH_360', 'HO_SO', 'LOI']) expect(links.map((l) => l.kind)).toContain(kind);
    const albums = await t.prisma.photoAlbum.findMany({ where: { projectId } });
    expect(albums).toHaveLength(2);
    expect(await t.prisma.photoAlbumItem.count({ where: { projectId } })).toBeGreaterThan(0);
    const shares = await t.prisma.photoAlbumShare.findMany({ where: { projectId } });
    expect(shares).toHaveLength(1);
    expect(shares[0]!.canDownload).toBe(false);
  });

  it('chạy lại không nhân đôi: dự án đã có bản vẽ thì phần ảnh coi là dở dang, không lập lại', async () => {
    const before = await t.prisma.drawing.count({ where: { projectId } });
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('anh:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.dangDo).toEqual([`anh:${CODE}`]);
    expect(await t.prisma.drawing.count({ where: { projectId } })).toBe(before);
  }, 600_000);
});

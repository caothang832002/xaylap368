// M22-6 (docs/55 mục 3.3, 4.5; kiểm thử M22 số 9, 10; PL-16, PL-17 — CHUA-DOI-CHIEU): ảnh hiện trường có dấu.
// Dữ liệu trong tệp này đều là giả lập (tọa độ, tên dự án, người dùng).
import { readFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import {
  anhHienTruongConfigOf,
  asciiStamp,
  clockSkewSeconds,
  DEFAULT_ANH_HIEN_TRUONG_CONFIG,
  distanceMeters,
  PL16_PHOTO_RULE,
  photoTrustWarnings,
  recordPhotoTrustChecks,
  stampBox,
  stampImage,
  stampLines,
  type PhotoTrustInput,
} from '../../app/server/src/attachments/field-evidence.js';
import { encodeSolidJpeg, encodeSolidPng } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const require = createRequire(import.meta.url);
const jpeg = require('jpeg-js') as { decode(buf: Buffer, o: { useTArray: boolean; formatAsRGBA: boolean }): { width: number; height: number; data: Uint8Array } };

const cfg = DEFAULT_ANH_HIEN_TRUONG_CONFIG;
const base: PhotoTrustInput = {
  entityType: 'SiteDiary',
  mimeType: 'image/jpeg',
  captureSource: 'UNG_DUNG',
  capturedAt: new Date('2026-12-01T02:00:00.000Z'),
  receivedAt: new Date('2026-12-01T02:00:05.000Z'),
  clockSkewSeconds: 3,
  queuedOffline: false,
  latitude: '21.028500',
  longitude: '105.854200',
};
const site = { siteLatitude: '21.028500', siteLongitude: '105.854200', siteRadiusM: 2000 };
const codes = (input: Partial<PhotoTrustInput>, s: typeof site | null = site) => photoTrustWarnings({ ...base, ...input }, s, cfg).map((w) => w.ma);

describe('M22-6: hàm thuần của ảnh có dấu', () => {
  it('M22 số 10: ảnh thư viện ở nhật ký → cảnh báo; ảnh chụp trong ứng dụng thì không; loại chứng từ không cần ảnh trong ứng dụng thì không', () => {
    expect(codes({})).toEqual([]);
    expect(codes({ captureSource: 'THU_VIEN' })).toEqual(['KHONG_CHUP_TRONG_UNG_DUNG']);
    expect(codes({ captureSource: 'TAI_LEN' })).toEqual(['KHONG_CHUP_TRONG_UNG_DUNG']);
    expect(codes({ captureSource: 'THU_VIEN', entityType: 'Contract' })).toEqual([]);
    expect(codes({ captureSource: 'THU_VIEN', mimeType: 'application/pdf' })).toEqual([]);
    expect(codes({ captureSource: 'CAMERA' }, null)).toEqual([]);
  });

  it('M22 số 10: lệch giờ trên ngưỡng → cảnh báo; gửi muộn sau 24 giờ khi chụp mất mạng → cảnh báo', () => {
    expect(clockSkewSeconds(new Date('2026-12-01T02:10:00.000Z'), new Date('2026-12-01T02:00:00.000Z'))).toBe(600);
    expect(clockSkewSeconds(null, new Date())).toBeNull();
    expect(codes({ clockSkewSeconds: 300 })).toEqual([]);
    expect(codes({ clockSkewSeconds: -301 })).toEqual(['LECH_GIO']);
    const late = { queuedOffline: true, receivedAt: new Date('2026-12-02T03:00:00.000Z') };
    expect(codes(late)).toEqual(['GUI_MUON']);
    expect(codes({ ...late, queuedOffline: false })).toEqual([]);
    expect(codes({ queuedOffline: true, receivedAt: new Date('2026-12-01T20:00:00.000Z') })).toEqual([]);
  });

  it('M22 số 10: ngoài bán kính công trường → cảnh báo có khoảng cách; dự án chưa có tọa độ → không kiểm vị trí', () => {
    expect(distanceMeters(21.0285, 105.8542, 21.0385, 105.8542)).toBe(1112);
    const far = photoTrustWarnings({ ...base, latitude: '21.058500' }, site, cfg);
    expect(far.map((w) => w.ma)).toEqual(['NGOAI_CONG_TRUONG']);
    expect(far[0].noiDung).toMatch(/cách 3\.336 m/);
    expect(codes({ latitude: '21.038500' })).toEqual([]);
    expect(codes({ latitude: null, longitude: null })).toEqual(['KHONG_VI_TRI']);
    expect(codes({ latitude: null, longitude: null }, { siteLatitude: null as never, siteLongitude: null as never, siteRadiusM: 2000 })).toEqual([]);
    expect(codes({ latitude: '21.058500' }, null)).toEqual([]);
  });

  it('M22 số 9: nội dung dấu có đủ các phần của mẫu cấu hình, theo thứ tự cấu hình; mẫu thiếu phần thì không in phần đó', () => {
    const src = {
      projectName: 'Cầu giả lập Km5', capturedAt: new Date('2026-12-01T02:03:04.000Z'), receivedAt: new Date('2026-12-01T02:03:09.000Z'),
      latitude: '21.0285', longitude: '105.8542', capturedByName: 'Nguyễn Văn Giả', sha256: 'abcdef0123456789'.repeat(4),
    };
    const lines = stampLines(src, cfg.mauDau);
    expect(lines).toEqual([
      'Dự án: Cầu giả lập Km5',
      'Chụp: 01/12/2026 09:03:04',
      'Tọa độ: 21.028500, 105.854200',
      'Người chụp: Nguyễn Văn Giả',
      'Mã băm: abcdef01',
    ]);
    expect(stampLines(src, ['MA_BAM', 'TEN_DU_AN'])).toEqual(['Mã băm: abcdef01', 'Dự án: Cầu giả lập Km5']);
    expect(stampLines({ ...src, capturedAt: null, latitude: null }, ['GIO_CHUP', 'TOA_DO'])).toEqual(['Nhận: 01/12/2026 09:03:09 (không có giờ chụp)', 'Tọa độ: không có']);
    expect(asciiStamp('Người chụp: Đỗ Thị Giả')).toBe('NGUOI CHUP: DO THI GIA');
  });

  it('M22 số 9: bản in dấu là JPEG mới, góc dưới trái có nền tối và chữ trắng, phần còn lại giữ nguyên; định dạng không đọc được thì không in', () => {
    const original = encodeSolidJpeg(720, 480, [200, 200, 40]);
    const text = 'Dự án: Giả lập\nMã băm: 12345678';
    const stamped = stampImage(original, text);
    expect(stamped).not.toBeNull();
    const img = jpeg.decode(stamped!, { useTArray: true, formatAsRGBA: true });
    expect([img.width, img.height]).toEqual([720, 480]);
    const box = stampBox(720, 480, asciiStamp(text).split('\n'));
    const px = (x: number, y: number) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)];
    // Góc trên phải không đổi màu đáng kể.
    expect(Math.abs(px(700, 10)[0] - 200)).toBeLessThan(12);
    // Trong vùng dấu: có điểm tối (nền) và điểm trắng (chữ).
    let dark = 0;
    let white = 0;
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) {
        const [r, g, b] = px(x, y);
        if (r < 90 && g < 90) dark += 1;
        if (r > 230 && g > 230 && b > 230) white += 1;
      }
    }
    expect(dark).toBeGreaterThan(0);
    expect(white).toBeGreaterThan(0);
    expect(stampImage(encodeSolidPng(64, 64), 'MA BAM')).not.toBeNull();
    expect(stampImage(Buffer.from('GIF89a gia lap'), 'x')).toBeNull();
  });

  it('cấu hình anhHienTruong: thiếu trường lấy mặc định, sai kiểu thì về mặc định', () => {
    expect(anhHienTruongConfigOf(undefined)).toEqual(DEFAULT_ANH_HIEN_TRUONG_CONFIG);
    expect(anhHienTruongConfigOf({ nguongLechGioGiay: 60 }).nguongLechGioGiay).toBe(60);
    expect(anhHienTruongConfigOf({ nguongLechGioGiay: 'nhieu' })).toEqual(DEFAULT_ANH_HIEN_TRUONG_CONFIG);
    expect(DEFAULT_ANH_HIEN_TRUONG_CONFIG.loaiCanChupTrongUngDung).toEqual(expect.arrayContaining(['SiteDiary', 'AcceptanceRecord', 'StockVoucher', 'SiteIssue', 'WorkOrder']));
  });

  it('M22 số 9: không có API sửa hay thay tệp (không có PUT/PATCH trên đường dẫn tep)', () => {
    const source = readFileSync(new URL('../../app/server/src/attachments/attachments.controller.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/@(Put|Patch)\('tep/);
  });
});

describe.skipIf(!hasDatabase)('M22-6: ảnh có dấu qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let admin: TestUser;
  let draftId: string;
  let confirmedId: string;
  const keys: string[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Cầu giả lập ảnh có dấu');
    chief = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const mk = (status: 'NHAP' | 'DA_XAC_NHAN', day: string) => t.prisma.siteDiary.create({
      data: { projectId, date: new Date(`${day}T00:00:00.000Z`), shift: 'CA_NGAY', authorId: chief.id, status, syncKey: uniq('nk') },
    });
    draftId = (await mk('NHAP', '2026-12-01')).id;
    confirmedId = (await mk('DA_XAC_NHAN', '2026-11-30')).id;
  });

  afterAll(async () => {
    for (const key of keys) await rm(join(uploadDir(), key), { force: true });
    await t?.close();
  });

  const upload = async (entityId: string, bytes: Buffer, fields: Record<string, string>, expected = 201) => {
    const res = await api(t.app, chief).upload('/tep', bytes, 'anh-gia-lap.jpg', { doiTuong: 'SiteDiary', doiTuongId: entityId, ...fields }).expect(expected);
    if (res.body?.storageKey) keys.push(res.body.storageKey);
    if (res.body?.stampedStorageKey) keys.push(res.body.stampedStorageKey);
    return res.body;
  };
  type Listed = { id: string; canhBao: { ma: string; noiDung: string }[]; evidenceLocked: boolean; ghiChuDauThoiGian?: string };
  const listOf = async (entityId: string) => (await api(t.app, chief).get(`/tep?doiTuong=SiteDiary&doiTuongId=${entityId}`).expect(200)).body as Listed[];

  it('M22 số 9: mã băm điện thoại gửi khác mã băm máy chủ → từ chối; ảnh trong ứng dụng thiếu mã băm → từ chối', async () => {
    const bytes = encodeSolidJpeg(40, 30);
    const wrong = await upload(draftId, bytes, { nguonAnh: 'UNG_DUNG', maBamThietBi: '0'.repeat(64) }, 400);
    expect(wrong.message).toMatch(/Mã băm điện thoại gửi khác mã băm máy chủ/);
    const missing = await upload(draftId, bytes, { nguonAnh: 'UNG_DUNG' }, 400);
    expect(missing.message).toMatch(/phải kèm mã băm/);
    await upload(draftId, bytes, { nguonAnh: 'CAMERA' }, 400);
  });

  it('M22 số 9: ảnh trong ứng dụng ghi giờ nhận, lệch giờ, mã thiết bị; bản in dấu có đủ các phần và bản xem khác tệp gốc', async () => {
    const bytes = encodeSolidJpeg(360, 240, [30, 140, 60]);
    const sentAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const row = await upload(draftId, bytes, {
      nguonAnh: 'UNG_DUNG', maBamThietBi: sha256(bytes), gioThietBiGui: sentAt, thoiDiemChup: new Date().toISOString(),
      viDo: '21.028500', kinhDo: '105.854200', doChinhXacViTri: '12.4', maThietBi: 'thiet-bi-gia-lap-01',
    });
    expect(row.captureSource).toBe('UNG_DUNG');
    expect(row.clockSkewSeconds).toBeGreaterThan(590);
    expect(row.locationAccuracyM).toBe(12);
    expect(row.deviceId).toBe('thiet-bi-gia-lap-01');
    expect(row.capturedById).toBe(chief.id);
    expect(row.stampText).toContain('Dự án: Cầu giả lập ảnh có dấu');
    expect(row.stampText).toContain('Chụp: ');
    expect(row.stampText).toContain('Tọa độ: 21.028500, 105.854200');
    expect(row.stampText).toContain('Người chụp: Người dùng giả lập');
    expect(row.stampText).toContain(`Mã băm: ${sha256(bytes).slice(0, 8)}`);
    expect(row.stampedStorageKey).toBeTruthy();
    const view = await api(t.app, chief).get(`/tep/${row.id}/ban-xem`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(view.headers['content-type']).toMatch(/image\/jpeg/);
    expect(sha256(view.body as Buffer)).not.toBe(sha256(bytes));
    // Tệp gốc vẫn nguyên mã băm.
    const check = await api(t.app, chief).get(`/tep/${row.id}/kiem-tra`).expect(200);
    expect(check.body.toanVen).toBe(true);
    const listed = (await listOf(draftId)).find((r) => r.id === row.id)!;
    expect(listed.canhBao.map((w) => w.ma)).toEqual(['LECH_GIO']);
    expect(listed.ghiChuDauThoiGian).toMatch(/không phải dấu thời gian của tổ chức cung cấp dịch vụ chứng thực/);
  });

  it('M22 số 10: ảnh thư viện ở nhật ký, ngoài bán kính, không có vị trí → cảnh báo nhưng vẫn lưu; dự án chưa có tọa độ thì không kiểm vị trí', async () => {
    const lib = await upload(draftId, encodeSolidJpeg(20, 20, [1, 2, 3]), { nguonAnh: 'THU_VIEN' });
    expect((await listOf(draftId)).find((r) => r.id === lib.id)!.canhBao.map((w) => w.ma)).toEqual(['KHONG_CHUP_TRONG_UNG_DUNG']);
    await api(t.app, admin).patch(`/du-an/${projectId}`, { viDoCongTruong: '21.028500', kinhDoCongTruong: '105.854200', banKinhCongTruongM: 500 }).expect(200);
    const farBytes = encodeSolidJpeg(20, 20, [4, 5, 6]);
    const far = await upload(draftId, farBytes, { nguonAnh: 'UNG_DUNG', maBamThietBi: sha256(farBytes), viDo: '21.038500', kinhDo: '105.854200' });
    const rows = await listOf(draftId);
    const farRow = rows.find((r) => r.id === far.id)!;
    expect(farRow.canhBao.map((w) => w.ma)).toEqual(['NGOAI_CONG_TRUONG']);
    expect(farRow.canhBao[0].noiDung).toMatch(/cách 1\.112 m/);
    expect(rows.find((r) => r.id === lib.id)!.canhBao.map((w) => w.ma)).toEqual(['KHONG_CHUP_TRONG_UNG_DUNG', 'KHONG_VI_TRI']);
    await api(t.app, admin).patch(`/du-an/${projectId}`, { viDoCongTruong: null, kinhDoCongTruong: null }).expect(200);
    expect((await listOf(draftId)).find((r) => r.id === far.id)!.canhBao).toEqual([]);
  });

  it('PL-16: cảnh báo độ tin cậy ghi vào kết quả kiểm tra pháp lý mức CANH_BAO khi chứng từ được trình', async () => {
    const diary = await t.prisma.siteDiary.create({ data: { projectId, date: new Date('2026-12-02T00:00:00.000Z'), shift: 'CA_NGAY', authorId: chief.id, status: 'NHAP', syncKey: uniq('nk') } });
    const lib = await upload(diary.id, encodeSolidJpeg(20, 20, [7, 8, 9]), { nguonAnh: 'THU_VIEN' });
    // Quy tắc PL-16 được nạp lúc khởi động ứng dụng (CANH_BAO, CHUA_DOI_CHIEU).
    const rule = await t.prisma.legalRule.findFirst({ where: { code: PL16_PHOTO_RULE, supersededAt: null } });
    expect(rule?.action).toBe('CANH_BAO');
    expect(rule?.legalStatus).toBe('CHUA_DOI_CHIEU');
    const flagged = await t.prisma.forUser({ userId: chief.id, username: 'x', fullName: 'x', roles: [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }], grants: [], external: false })
      .$transaction((tx) => recordPhotoTrustChecks(tx, { projectId, entityType: 'SiteDiary', entityId: diary.id }, chief.id));
    expect(flagged).toEqual([{ anhId: lib.id, canhBao: [expect.objectContaining({ ma: 'KHONG_CHUP_TRONG_UNG_DUNG' })] }]);
    const results = await t.prisma.legalCheckResult.findMany({ where: { entityType: 'SiteDiary', entityId: diary.id, ruleCode: PL16_PHOTO_RULE } });
    expect(results).toHaveLength(1);
    expect(results[0].outcome).toBe('CANH_BAO');
    expect(results[0].message).toMatch(/Ảnh không chụp trong ứng dụng/);
  });

  it('M22 số 9: ảnh của nhật ký nháp xóa được; ảnh của nhật ký đã xác nhận bị khóa chứng cứ, không xóa được, chỉ đánh dấu không dùng có lý do', async () => {
    const bytes = encodeSolidJpeg(16, 16, [9, 9, 9]);
    const draftPhoto = await upload(draftId, bytes, { nguonAnh: 'UNG_DUNG', maBamThietBi: sha256(bytes) });
    const locked = await upload(confirmedId, encodeSolidJpeg(16, 16, [8, 8, 8]), {});
    expect((await api(t.app, chief).delete(`/tep/${draftPhoto.id}`).expect(200)).body).toEqual({ daXoa: true });
    expect(await t.prisma.attachment.findUnique({ where: { id: draftPhoto.id } })).toBeNull();
    expect((await listOf(confirmedId)).find((r) => r.id === locked.id)!.evidenceLocked).toBe(true);
    const refused = await api(t.app, chief).delete(`/tep/${locked.id}`).expect(409);
    expect(refused.body.message).toMatch(/không xóa được/);
    await api(t.app, chief).post(`/tep/${locked.id}/khong-dung`, { lyDo: '' }).expect(400);
    const marked = await api(t.app, chief).post(`/tep/${locked.id}/khong-dung`, { lyDo: 'Chụp nhầm hạng mục' }).expect(201);
    expect(marked.body.unusedReason).toBe('Chụp nhầm hạng mục');
    expect(await t.prisma.attachment.findUnique({ where: { id: locked.id } })).not.toBeNull();
    await api(t.app, chief).post(`/tep/${locked.id}/khong-dung`, { lyDo: 'Lần hai' }).expect(409);
    // Chứng từ đang chờ xác nhận: không xóa được (chỉ khi nháp).
    const pending = await t.prisma.siteDiary.create({ data: { projectId, date: new Date('2026-12-03T00:00:00.000Z'), shift: 'CA_NGAY', authorId: chief.id, status: 'CHO_XAC_NHAN', syncKey: uniq('nk') } });
    const pendingPhoto = await upload(pending.id, encodeSolidJpeg(16, 16, [7, 7, 7]), {});
    expect((await api(t.app, chief).delete(`/tep/${pendingPhoto.id}`).expect(409)).body.message).toMatch(/còn nháp/);
  });

  it('M22 số 9: tải về kiểm lại mã băm — tệp bị đổi trong kho thì báo lỗi toàn vẹn và ghi nhật ký truy cập', async () => {
    const bytes = encodeSolidJpeg(16, 16, [5, 5, 5]);
    const row = await upload(draftId, bytes, {});
    const path = join(uploadDir(), row.storageKey);
    const original = await readFile(path);
    await writeFile(path, Buffer.concat([original, Buffer.from('doi')]));
    const res = await api(t.app, chief).get(`/tep/${row.id}`).expect(400);
    expect(res.body.message).toMatch(/mã băm không khớp/);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: chief.id, category: 'ANH_HIEN_TRUONG' } });
    expect(logs.some((log) => (log.detail as { loai?: string; anhId?: string }).loai === 'LOI_TOAN_VEN' && (log.detail as { anhId?: string }).anhId === row.id)).toBe(true);
    await api(t.app, chief).get(`/tep/${row.id}/ban-xem`).expect(400);
  });

  it('cấu hình anhHienTruong: ai trong công ty cũng xem được; sửa cần AI_QUAN_TRI', async () => {
    const got = await api(t.app, chief).get('/cau-hinh/anh-hien-truong').expect(200);
    expect(got.body.macDinh).toEqual(DEFAULT_ANH_HIEN_TRUONG_CONFIG);
    await api(t.app, chief).put('/cau-hinh/anh-hien-truong', DEFAULT_ANH_HIEN_TRUONG_CONFIG).expect(403);
    await api(t.app, admin).put('/cau-hinh/anh-hien-truong', { ...DEFAULT_ANH_HIEN_TRUONG_CONFIG, mauDau: [] }).expect(400);
    await api(t.app, admin).put('/cau-hinh/anh-hien-truong', DEFAULT_ANH_HIEN_TRUONG_CONFIG).expect(200);
  });
});

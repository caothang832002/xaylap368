// AI-3 (docs/75): gợi ý loại lỗi từ ảnh hiện trường. Bộ giả lập phân loại ảnh; dữ liệu giả lập; không lưu ảnh.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { photoLabelStats } from '../../app/server/src/ai/photo-label.controller.js';
import {
  DEFAULT_PHOTO_LABEL_CONFIG,
  pickSuggestions,
  registerPhotoLabelProvider,
  resolvePhotoLabelProvider,
  SIMULATED_PHOTO_LABEL_PROVIDER,
  type PhotoLabelProvider,
} from '../../app/server/src/ai/photo-label.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

function png(width: number, height: number, seed = 0): Buffer {
  const buf = Buffer.alloc(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf.writeUInt32BE(seed, 28);
  return buf;
}

describe('AI-3: quy tắc gợi ý (không cần cơ sở dữ liệu)', () => {
  let unregister: (() => void)[] = [];
  afterEach(() => {
    unregister.forEach((f) => f());
    unregister = [];
  });

  it('không có nhà cung cấp → null (nút ẩn); bản tại chỗ dùng mọi lúc; bản ngoài chỉ khi dự án cho phép gửi ra ngoài (PL-17)', () => {
    expect(resolvePhotoLabelProvider(false)).toBeNull();
    expect(resolvePhotoLabelProvider(true)).toBeNull();
    const external: PhotoLabelProvider = { code: 'ngoai-thu', name: 'Ngoài', external: true, classifyPhoto: async () => [] };
    unregister.push(registerPhotoLabelProvider(external));
    expect(resolvePhotoLabelProvider(false)).toBeNull();
    expect(resolvePhotoLabelProvider(true)?.code).toBe('ngoai-thu');
    unregister.push(registerPhotoLabelProvider(SIMULATED_PHOTO_LABEL_PROVIDER));
    expect(resolvePhotoLabelProvider(true)?.code).toBe('gia-lap-anh'); // tại chỗ trước
    expect(resolvePhotoLabelProvider(false)?.code).toBe('gia-lap-anh');
  });

  it('tối đa 3 nhãn trong danh mục, đúng nhóm, trên ngưỡng, không trùng, sắp theo độ tin cậy', () => {
    const scores = [
      { ma: 'CL_NUT_BE_TONG', doTinCayBp: 5000 },
      { ma: 'NHAN_LA', doTinCayBp: 9900 },
      { ma: 'AT_KHONG_MU', doTinCayBp: 9100 },
      { ma: 'AT_KHONG_MU', doTinCayBp: 8000 },
      { ma: 'VS_RAC_THAI', doTinCayBp: 2999 },
      { ma: 'AT_THIEU_LAN_CAN', doTinCayBp: 7000 },
      { ma: 'AT_DIEN_TAM', doTinCayBp: 6000 },
    ];
    expect(pickSuggestions(scores, DEFAULT_PHOTO_LABEL_CONFIG).map((l) => [l.ma, l.doTinCayBp])).toEqual([
      ['AT_KHONG_MU', 9100],
      ['AT_THIEU_LAN_CAN', 7000],
      ['AT_DIEN_TAM', 6000],
    ]);
    expect(pickSuggestions(scores, DEFAULT_PHOTO_LABEL_CONFIG, 'CHAT_LUONG').map((l) => l.ma)).toEqual(['CL_NUT_BE_TONG']);
    expect(pickSuggestions(scores, { ...DEFAULT_PHOTO_LABEL_CONFIG, soNhanToiDa: 1 }).map((l) => l.ma)).toEqual(['AT_KHONG_MU']);
  });

  it('thống kê tỷ lệ được chọn theo nhãn; đếm bỏ qua và chưa quyết', () => {
    const at = new Date();
    const s = photoLabelStats(
      [
        { labels: [{ ma: 'A', nhom: 'AN_TOAN', doTinCayBp: 9000 }, { ma: 'B', nhom: 'AN_TOAN', doTinCayBp: 5000 }], chosenCode: 'A', decidedAt: at },
        { labels: [{ ma: 'A', nhom: 'AN_TOAN', doTinCayBp: 8000 }], chosenCode: null, decidedAt: at },
        { labels: [{ ma: 'A', nhom: 'AN_TOAN', doTinCayBp: 8000 }, { ma: 'B', nhom: 'AN_TOAN', doTinCayBp: 4000 }], chosenCode: 'B', decidedAt: at },
        { labels: [{ ma: 'B', nhom: 'AN_TOAN', doTinCayBp: 4000 }], chosenCode: null, decidedAt: null },
      ],
      { nhan: [{ ma: 'A', ten: 'Nhãn A', nhom: 'AN_TOAN' }] },
    );
    expect(s).toMatchObject({ tongLanGoiY: 4, boQua: 1, chuaQuyet: 1 });
    expect(s.nhan).toEqual([
      { ma: 'A', ten: 'Nhãn A', nhom: 'AN_TOAN', soLanGoiY: 3, soLanDuocChon: 1, tyLeChonBp: 3333 },
      { ma: 'B', ten: 'B (đã xóa khỏi danh mục)', nhom: null, soLanGoiY: 3, soLanDuocChon: 1, tyLeChonBp: 3333 },
    ]);
  });
});

describe.skipIf(!hasDatabase)('AI-3: gợi ý loại lỗi qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let safety: TestUser;
  let viewer: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let photoId: string;
  let unregister: (() => void) | null = null;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường gợi ý loại lỗi giả lập');
    otherProjectId = await createProject(t.prisma, 'Công trường khác giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    safety = await createUser(t.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    viewer = await createUser(t.prisma, [{ role: 'VAN_THU', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const drawingId = (await t.prisma.drawing.create({ data: { projectId, number: uniq('BV-AI3'), title: 'Mặt bằng giả lập', createdById: engineer.id } })).id;
    const revisionId = (await t.prisma.drawingRevision.create({ data: { projectId, drawingId, seq: 1, label: 'A', kind: 'THIET_KE', createdById: engineer.id } })).id;
    photoId = (await api(t.app, engineer).upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000, 7), 'moc.png', { diem: 'Sàn T2', xPhanVan: '2500', yPhanVan: '4000', ngay: '2026-12-08' }).expect(201)).body.id as string;
  });
  afterAll(async () => {
    unregister?.();
    await t?.close();
  });

  it('chưa có nhà cung cấp: nút ẩn, gọi gợi ý báo chưa có', async () => {
    const st = (await api(t.app, engineer).get(`/du-an/${projectId}/ai/goi-y-loai-loi`).expect(200)).body;
    expect(st).toMatchObject({ coSan: false, nhaCungCap: null });
    await api(t.app, engineer).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'ANH_360', anhId: photoId }).expect(503);
  });

  it('có bộ tại chỗ: gợi ý từ ảnh 360 tối đa 3 nhãn, đúng nhóm; ghi vết không lưu ảnh; chọn một lần; người khác không chọn hộ', async () => {
    unregister = registerPhotoLabelProvider(SIMULATED_PHOTO_LABEL_PROVIDER);
    expect((await api(t.app, engineer).get(`/du-an/${projectId}/ai/goi-y-loai-loi`).expect(200)).body).toMatchObject({ coSan: true, nhaCungCap: { ma: 'gia-lap-anh', goiRaNgoai: false } });
    const res = (await api(t.app, engineer).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'ANH_360', anhId: photoId, xPhanVan: 2500, yPhanVan: 4000, nhom: 'CHAT_LUONG' }).expect(201)).body;
    expect(res.nhan.length).toBeGreaterThan(0);
    expect(res.nhan.length).toBeLessThanOrEqual(3);
    expect(res.nhan.every((l: { nhom: string }) => l.nhom === 'CHAT_LUONG')).toBe(true);
    expect(res.nhan[0].doTinCayBp).toBeGreaterThanOrEqual(res.nhan[res.nhan.length - 1].doTinCayBp);
    const row = await t.prisma.photoLabelSuggestion.findUniqueOrThrow({ where: { id: res.goiYId } });
    expect(row).toMatchObject({ projectId, source: 'ANH_360', photoId, providerCode: 'gia-lap-anh', createdById: engineer.id, chosenCode: null });
    expect(JSON.stringify(row)).not.toContain('iVBOR'); // không lưu ảnh

    await api(t.app, safety).post(`/ai/goi-y-loai-loi/${res.goiYId}/chon`, { ma: res.nhan[0].ma }).expect(403);
    await api(t.app, engineer).post(`/ai/goi-y-loai-loi/${res.goiYId}/chon`, { ma: 'AT_KHONG_MU_LA' }).expect(400);
    const ok = (await api(t.app, engineer).post(`/ai/goi-y-loai-loi/${res.goiYId}/chon`, { ma: res.nhan[0].ma }).expect(201)).body;
    expect(ok.daChon).toBe(res.nhan[0].ma);
    await api(t.app, engineer).post(`/ai/goi-y-loai-loi/${res.goiYId}/chon`, { ma: null }).expect(400);
  });

  it('ảnh tải lên (base64) gợi ý được và bỏ qua được; ảnh không phải JPEG/PNG bị từ chối', async () => {
    const res = (await api(t.app, safety).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'TAI_LEN', anh: `data:image/png;base64,${png(640, 480, 3).toString('base64')}` }).expect(201)).body;
    expect(res.nhan.length).toBe(3);
    await api(t.app, safety).post(`/ai/goi-y-loai-loi/${res.goiYId}/chon`, { ma: null }).expect(201);
    await api(t.app, safety).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'TAI_LEN', anh: Buffer.from('khong phai anh, chi la chu thuong').toString('base64') }).expect(400);
  });

  it('phạm vi và quyền: người dự án khác không gợi ý trên ảnh dự án này; người không có quyền lập không bấm được', async () => {
    await api(t.app, outsider).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'ANH_360', anhId: photoId }).expect(404);
    await api(t.app, outsider).post(`/du-an/${otherProjectId}/ai/goi-y-loai-loi`, { nguon: 'ANH_360', anhId: photoId }).expect(404);
    expect((await api(t.app, viewer).get(`/du-an/${projectId}/ai/goi-y-loai-loi`).expect(200)).body.coSan).toBe(false);
    await api(t.app, viewer).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'ANH_360', anhId: photoId }).expect(403);
  });

  it('thống kê cho người cấu hình AI; danh mục nhãn sửa được, có vết; người thường không sửa', async () => {
    await api(t.app, engineer).get('/ai/goi-y-loai-loi/thong-ke').expect(403);
    const s = (await api(t.app, admin).get('/ai/goi-y-loai-loi/thong-ke').expect(200)).body;
    expect(s.tongLanGoiY).toBeGreaterThanOrEqual(2);
    expect(s.boQua).toBeGreaterThanOrEqual(1);
    expect(s.nhan.some((n: { soLanDuocChon: number }) => n.soLanDuocChon >= 1)).toBe(true);

    const cfg = (await api(t.app, engineer).get('/ai/goi-y-loai-loi/cau-hinh').expect(200)).body;
    expect(cfg.nhan.length).toBe(DEFAULT_PHOTO_LABEL_CONFIG.nhan.length);
    const next = { soNhanToiDa: 2, doTinCayToiThieuBp: 5000, nhan: [{ ma: 'AT_KHONG_DAY', ten: 'Không đeo dây an toàn', nhom: 'AN_TOAN', moTa: 'Làm việc trên cao không đeo dây an toàn.' }] };
    await api(t.app, engineer).put('/ai/goi-y-loai-loi/cau-hinh', next).expect(403);
    await api(t.app, admin).put('/ai/goi-y-loai-loi/cau-hinh', { ...next, nhan: [...next.nhan, next.nhan[0]] }).expect(400);
    await api(t.app, admin).put('/ai/goi-y-loai-loi/cau-hinh', next).expect(200);
    const res = (await api(t.app, engineer).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'ANH_360', anhId: photoId }).expect(201)).body;
    expect(res.nhan.map((l: { ma: string }) => l.ma)).toEqual(['AT_KHONG_DAY']);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AppSetting', entityId: 'goiYLoaiLoi' } })).toBeGreaterThanOrEqual(1);
    await t.prisma.appSetting.delete({ where: { key: 'goiYLoaiLoi' } });
  });
});

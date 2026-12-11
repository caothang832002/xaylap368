// AI-3b (docs/75 mục AI-3): bộ phân loại tại chỗ thật — gọi tiến trình mô hình trên chính máy chủ (chỉ localhost, ảnh không rời máy
// chủ); địa chỉ là cấu hình trong danh mục nhãn. Tiến trình mô hình giả lập bằng máy chủ HTTP nhỏ trên 127.0.0.1. Dữ liệu giả lập.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createLocalPhotoLabelProvider,
  DEFAULT_PHOTO_LABEL_CONFIG,
  PhotoLabelConfigInput,
  resolvePhotoLabelProvider,
} from '../../app/server/src/ai/photo-label.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

function png(seed = 0): Buffer {
  const buf = Buffer.alloc(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(640, 16);
  buf.writeUInt32BE(480, 20);
  buf.writeUInt32BE(seed, 28);
  return buf;
}

/** Tiến trình mô hình giả: nhãn có chữ "mũ" trong mô tả được điểm cao; trả thêm mã lạ và dòng hỏng để kiểm lọc. */
interface Received { url: string; body: { anh: string; kieu: string; diem: unknown; nhan: { ma: string; moTa: string }[] } }
let server: Server;
let baseUrl = '';
const received: Received[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString('utf8')));
    req.on('end', () => {
      if (req.url !== '/phan-loai-anh') {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(raw) as Received['body'];
      received.push({ url: req.url, body });
      const nhan = body.nhan.map((l, i) => ({ ma: l.ma, doTinCayBp: l.moTa.includes('mũ') ? 9300 : 1000 + i }));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ nhan: [...nhan, { ma: 'NHAN_LA', doTinCayBp: 9999 }, { ma: 5 }, null] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('AI-3b: bộ phân loại tại chỗ (không cần cơ sở dữ liệu)', () => {
  it('PL-17: chỉ nhận địa chỉ trên chính máy chủ; địa chỉ ngoài → không tạo bộ, cấu hình bị từ chối', () => {
    expect(createLocalPhotoLabelProvider('http://may-ngoai.example:8080', 'x')).toBeNull();
    expect(createLocalPhotoLabelProvider('http://user:pw@127.0.0.1:9000', 'x')).toBeNull();
    expect(createLocalPhotoLabelProvider('http://127.0.0.1:9000', 'mo-hinh-thu')).toMatchObject({ code: 'may-chu-tai-cho', external: false });
    const base = { soNhanToiDa: 3, doTinCayToiThieuBp: 3000, nhan: DEFAULT_PHOTO_LABEL_CONFIG.nhan };
    expect(PhotoLabelConfigInput.safeParse({ ...base, taiCho: { diaChi: 'https://dich-vu-ngoai.example/api', moHinh: '' } }).success).toBe(false);
    expect(PhotoLabelConfigInput.parse({ ...base, taiCho: { diaChi: 'http://localhost:7801', moHinh: 'ten' } }).taiCho.diaChi).toBe('http://localhost:7801');
    expect(PhotoLabelConfigInput.parse(base).taiCho).toEqual({ diaChi: '', moHinh: '' }); // cấu hình cũ chưa có trường này vẫn đọc được
  });

  it('cấu hình có địa chỉ tại chỗ: dùng bộ tại chỗ cả khi dự án tắt gửi ra ngoài; để trống thì như cũ (không có → null)', () => {
    expect(resolvePhotoLabelProvider(false, { taiCho: { diaChi: '', moHinh: '' } })).toBeNull();
    expect(resolvePhotoLabelProvider(false, { taiCho: { diaChi: baseUrl, moHinh: 'mo-hinh-thu' } })?.name).toBe('Bộ phân loại ảnh tại chỗ (mo-hinh-thu)');
  });

  it('gửi ảnh base64, kiểu, điểm ghim và mô tả nhãn; đọc điểm phần vạn, bỏ dòng hỏng', async () => {
    const provider = createLocalPhotoLabelProvider(baseUrl, '')!;
    const labels = DEFAULT_PHOTO_LABEL_CONFIG.nhan.slice(0, 3);
    const scores = await provider.classifyPhoto({ anh: png(1), kieu: 'image/png', diem: { xPhanVan: 100, yPhanVan: 200 } }, labels);
    const last = received.at(-1)!;
    expect(Buffer.from(last.body.anh, 'base64').equals(png(1))).toBe(true);
    expect(last.body).toMatchObject({ kieu: 'image/png', diem: { xPhanVan: 100, yPhanVan: 200 } });
    expect(last.body.nhan).toEqual(labels.map((l) => ({ ma: l.ma, moTa: l.moTa })));
    expect(scores).toContainEqual({ ma: 'AT_KHONG_MU', doTinCayBp: 9300 });
    expect(scores).toContainEqual({ ma: 'NHAN_LA', doTinCayBp: 9999 }); // mã lạ bị lọc ở pickSuggestions
    expect(scores).toHaveLength(4);
  });

  it('tiến trình mô hình lỗi thì báo lỗi (máy chủ trả 503, người dùng chọn bằng tay)', async () => {
    const provider = createLocalPhotoLabelProvider(`${baseUrl}/sai-duong`, '')!;
    await expect(provider.classifyPhoto({ anh: png(2), kieu: 'image/png' }, DEFAULT_PHOTO_LABEL_CONFIG.nhan)).rejects.toThrow();
  });
});

describe.skipIf(!hasDatabase)('AI-3b: cấu hình bộ tại chỗ qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường bộ phân loại tại chỗ giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });
  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'goiYLoaiLoi' } });
    await t?.close();
  });

  it('quản trị đặt địa chỉ tại chỗ: nút hiện, gợi ý từ ảnh tải lên đi qua tiến trình mô hình; địa chỉ ngoài bị từ chối; xóa địa chỉ thì nút ẩn', async () => {
    expect((await api(t.app, engineer).get(`/du-an/${projectId}/ai/goi-y-loai-loi`).expect(200)).body.coSan).toBe(false);
    const base = { soNhanToiDa: 3, doTinCayToiThieuBp: 3000, nhan: DEFAULT_PHOTO_LABEL_CONFIG.nhan };
    await api(t.app, admin).put('/ai/goi-y-loai-loi/cau-hinh', { ...base, taiCho: { diaChi: 'http://10.0.0.5:7801', moHinh: '' } }).expect(400);
    await api(t.app, engineer).put('/ai/goi-y-loai-loi/cau-hinh', { ...base, taiCho: { diaChi: baseUrl, moHinh: 'mo-hinh-thu' } }).expect(403);
    await api(t.app, admin).put('/ai/goi-y-loai-loi/cau-hinh', { ...base, taiCho: { diaChi: baseUrl, moHinh: 'mo-hinh-thu' } }).expect(200);
    expect((await api(t.app, engineer).get('/ai/goi-y-loai-loi/cau-hinh').expect(200)).body.taiCho).toEqual({ diaChi: baseUrl, moHinh: 'mo-hinh-thu' });

    const st = (await api(t.app, engineer).get(`/du-an/${projectId}/ai/goi-y-loai-loi`).expect(200)).body;
    expect(st).toMatchObject({ coSan: true, nhaCungCap: { ma: 'may-chu-tai-cho', goiRaNgoai: false } });
    const before = received.length;
    const res = (await api(t.app, engineer).post(`/du-an/${projectId}/ai/goi-y-loai-loi`, { nguon: 'TAI_LEN', anh: png(9).toString('base64'), nhom: 'AN_TOAN' }).expect(201)).body;
    expect(received.length).toBe(before + 1);
    expect(received.at(-1)!.body.nhan.every((l) => l.ma.startsWith('AT_'))).toBe(true); // chỉ gửi nhãn của nhóm đã chọn
    expect(res.nhan.map((l: { ma: string }) => l.ma)).toEqual(['AT_KHONG_MU']); // nhãn lạ và nhãn dưới ngưỡng bị bỏ
    const row = await t.prisma.photoLabelSuggestion.findUniqueOrThrow({ where: { id: res.goiYId } });
    expect(row).toMatchObject({ source: 'TAI_LEN', providerCode: 'may-chu-tai-cho', photoId: null });

    await api(t.app, admin).put('/ai/goi-y-loai-loi/cau-hinh', { ...base, taiCho: { diaChi: '', moHinh: '' } }).expect(200);
    expect((await api(t.app, engineer).get(`/du-an/${projectId}/ai/goi-y-loai-loi`).expect(200)).body.coSan).toBe(false);
  });
});

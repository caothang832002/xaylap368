// M28-13c (docs/61 mục 4.8, mục 9 điểm 14; PL-17, PL-18 CHUA-DOI-CHIEU): tìm theo nghĩa chạy THẬT trên máy chủ (máy Windows của chủ dự án
// theo quyết định 20/12/2026). Các lỗi làm chỉ mục trên demo rỗng và phần sửa:
// - tiến trình mô hình đang nạp (20–270 giây sau mỗi lần khởi động) thì việc trước đây đốt hết 3 lần thử thành LỖI vĩnh viễn → nay chờ;
// - lập bù một lần: việc LỖI cũ đưa về chờ, chạy lại không làm lại; đổi mô hình thì lập lại;
// - ngưỡng điểm riêng cho ảnh/cảnh video (chữ – ảnh điểm thấp hơn chữ – chữ) — lọc quyền vẫn như M28-13, M28-13d;
// - bộ nạp giả lập gắn ảnh công trường vào nhật ký (trước đây nhật ký giả lập không có ảnh nào);
// - tự kiểm: báo cáo chỉ đọc không có tên tệp; cấu hình máy chạy thử.
// Nhà cung cấp véc-tơ là bộ giả lập GIA_LAP; dữ liệu đều giả lập.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { acceptedTimTheoNghia, DEFAULT_TIM_THEO_NGHIA, minScoreOf, TimTheoNghiaInput } from '../../app/server/src/doc-store/semantic/config.js';
import { DEMO_ADDRESS, DEMO_IMAGE_MIN_SCORE, demoConfigChanges, semanticHealthReport } from '../../app/server/src/doc-store/semantic/health-check.js';
import {
  enqueueMissingEmbeddings,
  overrideEmbeddingProvider,
  requeueFailedOnce,
  runEmbeddingQueue,
  WAIT_PROVIDER_MS,
} from '../../app/server/src/doc-store/semantic/indexer.js';
import {
  cosine,
  createFakeEmbeddingProvider,
  createLocalEmbeddingProvider,
  fakeVector,
  ProviderUnavailableError,
  type EmbeddingProvider,
} from '../../app/server/src/doc-store/semantic/provider.js';
import { addFakeDiaryPhotos, DIARY_PHOTO_PREFIX } from '../../app/server/src/seed/fake-diary-photos.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const health = { traLoi: true, moHinh: 'clip-ViT-B-32-multilingual-v1+clip-ViT-B-32', thietBi: 'cuda', gpu: 'GPU giả lập', daNap: true };

describe('M28-13c: hàm thuần', () => {
  it('docs/61 mục 4.8: ngưỡng ảnh riêng — trống thì dùng ngưỡng chung; cấu hình cũ không có trường vẫn đọc được', () => {
    expect(minScoreOf(DEFAULT_TIM_THEO_NGHIA, 'ANH')).toBe(DEFAULT_TIM_THEO_NGHIA.diemToiThieu);
    expect(minScoreOf({ diemToiThieu: 3500, diemToiThieuAnh: 2300 }, 'ANH')).toBe(2300);
    expect(minScoreOf({ diemToiThieu: 3500, diemToiThieuAnh: 2300 }, 'VIDEO')).toBe(2300);
    expect(minScoreOf({ diemToiThieu: 3500, diemToiThieuAnh: 2300 }, 'TRANG')).toBe(3500);
    expect(minScoreOf({ diemToiThieu: 3500, diemToiThieuAnh: 2300 }, 'AM_THANH')).toBe(3500);
    expect(TimTheoNghiaInput.parse(DEFAULT_TIM_THEO_NGHIA).diemToiThieuAnh).toBeUndefined();
    expect(acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, diemToiThieuAnh: 2300 })).toMatchObject({ diemToiThieuAnh: 2300 });
    expect(() => acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, diemToiThieuAnh: 20_000 })).toThrow();
  });

  it('M28-13c: tiến trình mô hình không chạy (không kết nối được) → ProviderUnavailableError, không phải lỗi của tệp', async () => {
    const provider = createLocalEmbeddingProvider('http://127.0.0.1:9', 'm');
    await expect(provider.embedQuery('thử')).rejects.toBeInstanceOf(ProviderUnavailableError);
    await expect(provider.embedFile({ fileName: 'a.jpg', mimeType: 'image/jpeg', content: Buffer.from('x'), textPages: [], maxSegments: 1 }))
      .rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it('M28-13c: cấu hình máy chạy thử — bật đúng địa chỉ trên chính máy, tên mô hình theo tiến trình, cả ngày, ngưỡng ảnh; lần hai không đổi gì', () => {
    expect(demoConfigChanges(DEFAULT_TIM_THEO_NGHIA, { ...health, traLoi: false }).changes).toEqual([]);
    const first = demoConfigChanges(DEFAULT_TIM_THEO_NGHIA, health);
    expect(first.next).toMatchObject({ bat: true, diaChi: DEMO_ADDRESS, moHinh: health.moHinh, gioChay: { tu: '00:00', den: '00:00' }, diemToiThieuAnh: DEMO_IMAGE_MIN_SCORE, anhNhatKy: true });
    expect(first.next.diemToiThieu).toBe(DEFAULT_TIM_THEO_NGHIA.diemToiThieu);
    expect(() => acceptedTimTheoNghia(first.next)).not.toThrow();
    expect(demoConfigChanges(first.next, health).changes).toEqual([]);
    // Người quản trị đã đặt ngưỡng ảnh, địa chỉ khác cổng: giữ nguyên.
    const custom = { ...first.next, diaChi: 'http://localhost:9000', diemToiThieuAnh: 2600 };
    expect(demoConfigChanges(custom, health).changes).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M28-13c: hàng đợi, lập bù, ngưỡng ảnh, ảnh nhật ký giả lập, tự kiểm (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let siteA: TestUser;
  let siteB: TestUser;
  let engineerA: TestUser;
  let projectA: string;
  let projectB: string;
  const fake = createFakeEmbeddingProvider();
  let restore: () => void = () => undefined;
  const files: Record<string, string> = {};
  const diaries: Record<string, string> = {};
  // Ba từ riêng của lượt chạy (bộ giả lập băm mỗi từ vào 64 ô): chọn từ không trùng ô với nhau.
  const words: string[] = [];
  while (words.length < 6) {
    const w = `x${randomUUID().replace(/-/g, '').slice(0, 8)}`;
    if (words.every((other) => cosine(fakeVector(w), fakeVector(other)) === 0)) words.push(w);
  }
  const desc = words.slice(0, 3).join(' ');
  /** Câu chung đúng 1/3 số từ với mô tả ảnh: điểm ≈ 0,33 — dưới ngưỡng chung 0,35, trên ngưỡng ảnh 0,25. */
  const partial = [words[0], words[3], words[4]].join(' ');

  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const diary = async (projectId: string, author: TestUser, status: 'NHAP' | 'DA_XAC_NHAN', date: string) =>
    (await t.prisma.siteDiary.create({ data: { projectId, date: day(date), shift: 'CA_NGAY', authorId: author.id, status, syncKey: uniq('nk-m28-13c') } })).id;
  const attach = async (projectId: string, diaryId: string, fileName: string, lines: string[]) => {
    const content = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from(`\n${lines.join('\n')}\n${randomUUID()}\n`)]);
    const key = `m28-13c-${randomUUID()}`;
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(join(uploadDir(), key), content);
    return (await t.prisma.attachment.create({
      data: { projectId, entityType: 'SiteDiary', entityId: diaryId, fileName, mimeType: 'image/png', size: content.length, sha256: sha256(content), storageKey: key },
    })).id;
  };
  const setConfig = (value: Record<string, unknown>) =>
    api(t.app, admin).put('/cau-hinh/kho-ho-so/tim-theo-nghia', { ...DEFAULT_TIM_THEO_NGHIA, bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '00:00', den: '00:00' }, ...value });
  const mine = () => Object.values(files);
  const jobOf = (attachmentId: string) => t.prisma.embeddingJob.findFirstOrThrow({ where: { attachmentId }, orderBy: { createdAt: 'desc' } });
  /** Nhà cung cấp hỏng theo kiểu chọn trước, còn lại như bộ giả lập. */
  const failing = (kind: 'unavailable' | 'broken'): EmbeddingProvider => ({
    ...fake,
    embedQuery: (text) => fake.embedQuery(text),
    async embedFile() {
      throw kind === 'unavailable' ? new ProviderUnavailableError() : new Error('Ảnh hỏng (giả lập).');
    },
  });
  const findPhotos = async (user: TestUser, q: string) => {
    const res = await api(t.app, user).get(`/kho-ho-so/tim?q=${encodeURIComponent(q)}&soDong=50`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return ((res.body as { anhNhatKy?: { tepId: string }[] }).anhNhatKy ?? []).map((hit) => hit.tepId).sort();
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    projectA = await createProject(t.prisma, `Cầu Khe Nước ${uniq('a')}`);
    projectB = await createProject(t.prisma, `Đường Đồi Thông ${uniq('b')}`);
    siteA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    siteB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    engineerA = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    diaries.a1 = await diary(projectA, engineerA, 'DA_XAC_NHAN', '2026-12-10');
    diaries.a2 = await diary(projectA, engineerA, 'DA_XAC_NHAN', '2026-12-11');
    diaries.aDraft = await diary(projectA, engineerA, 'NHAP', '2026-12-12');
    diaries.b1 = await diary(projectB, siteB, 'DA_XAC_NHAN', '2026-12-11');
    files.loading = await attach(projectA, diaries.a1, 'dang-nap.jpg', [`ANH: ${desc}`]);
    files.broken = await attach(projectA, diaries.a2, 'hong-truoc.jpg', [`ANH: ${desc}`]);
    files.photoB = await attach(projectB, diaries.b1, 'du-an-b.jpg', [`ANH: ${desc}`]);
  });

  afterAll(async () => {
    restore();
    await setConfig({ bat: false, diaChi: '' }).catch(() => undefined);
    await t?.close();
  });

  it('M28-13c: tiến trình đang nạp mô hình — việc nằm chờ, không tính lần thử, dừng lượt; trả lời lại thì lập xong', async () => {
    expect((await setConfig({})).status).toBe(200);
    restore = overrideEmbeddingProvider(failing('unavailable'));
    await enqueueMissingEmbeddings(t.prisma, 1000, [files.loading!]);
    let now = new Date();
    for (let i = 0; i < 5; i++) {
      const summary = await runEmbeddingQueue(t.prisma, now, 10, [files.loading!]);
      expect(summary).toMatchObject({ processed: 0, failed: 0, tienTrinhChuaTraLoi: true });
      const job = await jobOf(files.loading!);
      expect(job).toMatchObject({ status: 'CHO', attempts: 0 });
      expect(job.runAfter!.getTime()).toBe(now.getTime() + WAIT_PROVIDER_MS);
      // Chưa tới giờ chờ: không gọi lại tiến trình.
      expect(await runEmbeddingQueue(t.prisma, new Date(now.getTime() + 1000), 10, [files.loading!])).toMatchObject({ processed: 0, tienTrinhChuaTraLoi: false });
      now = new Date(now.getTime() + WAIT_PROVIDER_MS);
    }
    restore();
    restore = overrideEmbeddingProvider(fake);
    expect(await runEmbeddingQueue(t.prisma, now, 10, [files.loading!])).toMatchObject({ done: 1, failed: 0 });
    expect(await jobOf(files.loading!)).toMatchObject({ status: 'XONG', attempts: 1, segmentCount: 1 });
  });

  it('M28-13c: lập bù một lần — việc LỖI cũ về chờ (số lần thử 0) rồi lập xong; chạy lại không làm lại', async () => {
    restore();
    restore = overrideEmbeddingProvider(failing('broken'));
    await enqueueMissingEmbeddings(t.prisma, 1000, [files.broken!]);
    let now = new Date();
    for (let i = 0; i < 3; i++) {
      await runEmbeddingQueue(t.prisma, now, 10, [files.broken!]);
      now = new Date(now.getTime() + 10 * 60_000);
    }
    expect(await jobOf(files.broken!)).toMatchObject({ status: 'LOI', attempts: 3 });
    // Đã có việc (dù lỗi) nên xếp việc thường không xếp lại.
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [files.broken!])).toBe(0);
    const key = `kiemThu.m28-13c.${randomUUID()}`;
    expect(await requeueFailedOnce(t.prisma, { key, version: 'v1', onlyAttachmentIds: [files.broken!] })).toBe(1);
    expect(await jobOf(files.broken!)).toMatchObject({ status: 'CHO', attempts: 0, runAfter: null });
    expect(await requeueFailedOnce(t.prisma, { key, version: 'v1', onlyAttachmentIds: [files.broken!] })).toBeNull();
    expect((await t.prisma.appSetting.findUniqueOrThrow({ where: { key } })).value).toMatchObject({ phienBan: 'v1', viecDuaVeCho: 1 });
    restore();
    restore = overrideEmbeddingProvider(fake);
    expect(await runEmbeddingQueue(t.prisma, now, 10, [files.broken!])).toMatchObject({ done: 1 });
    expect(await t.prisma.fileEmbedding.count({ where: { attachmentId: files.broken! } })).toBe(1);
    await t.prisma.appSetting.delete({ where: { key } });
  });

  it('M28-13c: đổi mô hình — tệp đã lập bằng mô hình cũ được xếp lại một lần, véc-tơ cũ bị thay', async () => {
    await enqueueMissingEmbeddings(t.prisma, 1000, [files.photoB!]);
    await runEmbeddingQueue(t.prisma, new Date(), 10, [files.photoB!]);
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [files.photoB!])).toBe(0);
    const other = createFakeEmbeddingProvider();
    restore();
    restore = overrideEmbeddingProvider({ ...other, model: 'gia-lap-64-ban-2', embedQuery: other.embedQuery, embedFile: other.embedFile });
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [files.photoB!])).toBe(1);
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [files.photoB!])).toBe(0);
    await runEmbeddingQueue(t.prisma, new Date(), 10, [files.photoB!]);
    const rows = await t.prisma.fileEmbedding.findMany({ where: { attachmentId: files.photoB! }, select: { model: true } });
    expect(rows.map((row) => row.model)).toEqual(['gia-lap-64-ban-2']);
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [files.photoB!])).toBe(0);
    restore();
    restore = overrideEmbeddingProvider(fake);
    // Trả về mô hình của bộ giả lập cho các bài sau (bỏ việc cũ để xếp lại từ đầu).
    await t.prisma.embeddingJob.deleteMany({ where: { attachmentId: files.photoB! } });
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [files.photoB!])).toBe(1);
    await runEmbeddingQueue(t.prisma, new Date(), 10, [files.photoB!]);
  });

  it('docs/61 mục 4.8: ngưỡng ảnh riêng — câu khớp một phần ra ảnh khi có diemToiThieuAnh; lọc quyền theo M2 không đổi', async () => {
    expect(cosine(fakeVector(partial), fakeVector(desc))).toBeCloseTo(1 / 3, 6);
    expect(await findPhotos(siteA, partial)).toEqual([]); // ngưỡng chung 0,35
    expect((await setConfig({ diemToiThieuAnh: 2500 })).status).toBe(200);
    try {
      expect(await findPhotos(siteA, partial)).toEqual([files.loading, files.broken].sort());
      expect(await findPhotos(siteB, partial)).toEqual([files.photoB]);
      expect(await findPhotos(siteA, [words[3], words[4], words[5]].join(' '))).toEqual([]);
    } finally {
      await setConfig({});
    }
  });

  it('M28-13c: tự kiểm chỉ đọc — đếm đoạn, việc, ảnh nhật ký, tìm thử theo loại; không có tên tệp', async () => {
    const report = await semanticHealthReport(t.prisma, { provider: fake, health, queries: [desc, 'câu không liên quan gì'] });
    expect(report.doanTheoLoai.ANH).toBeGreaterThanOrEqual(3);
    expect(report.tepDaLapChiMuc.anhNhatKy).toBeGreaterThanOrEqual(3);
    expect(report.anhNhatKy.daLap).toBeGreaterThanOrEqual(3);
    expect(report.tienTrinh).toEqual(health);
    expect(report.timThu![0]!.theoLoai.ANH!.soTepKhop).toBeGreaterThanOrEqual(3);
    expect(report.timThu![0]!.theoLoai.ANH!.diemCaoNhat).toBe(10_000);
    const text = JSON.stringify(report);
    for (const name of ['dang-nap.jpg', 'hong-truoc.jpg', 'du-an-b.jpg', 'Cầu Khe Nước']) expect(text).not.toContain(name);
    const off = await semanticHealthReport(t.prisma, { provider: null, health: null });
    expect(off.timThu).toBeNull();
    expect(off.ghiChu.join(' ')).toMatch(/Không tìm thử/);
  });

  it('M28-13c: bộ nạp giả lập gắn ảnh công trường vào nhật ký đã xác nhận mới nhất; chạy lại không thêm; ảnh vào hàng đợi lập chỉ mục', async () => {
    const r = await addFakeDiaryPhotos(t.prisma, { projectIds: [projectA], soNhatKy: 1, soAnhMoiNhatKy: 2 });
    expect(r).toEqual({ duAn: 1, nhatKy: 1, anh: 2 });
    const rows = await t.prisma.attachment.findMany({ where: { projectId: projectA, fileName: { startsWith: DIARY_PHOTO_PREFIX } } });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.entityType === 'SiteDiary' && row.entityId === diaries.a2 && row.mimeType === 'image/jpeg' && row.evidenceLocked)).toBe(true);
    expect(rows.every((row) => row.uploadedById === engineerA.id)).toBe(true);
    expect(await addFakeDiaryPhotos(t.prisma, { projectIds: [projectA], soNhatKy: 1, soAnhMoiNhatKy: 2 })).toEqual({ duAn: 0, nhatKy: 0, anh: 0 });
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, rows.map((row) => row.id))).toBe(2);
  });
});

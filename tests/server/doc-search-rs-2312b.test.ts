// RS-2312b (docs/61 mục 4.8, M28-13c; PL-17, PL-18 CHUA-DOI-CHIEU): tìm theo nghĩa — mô hình chữ đang chạy trên máy demo cho mọi tài liệu
// điểm 0,91–0,98 nên ngưỡng cố định 0,35 cho khớp đủ 73/73 tài liệu. Việc này:
// - tệp tự kiểm ghi phân bố điểm theo loại đoạn (thấp nhất, giữa, phân vị 90, cao nhất; số tệp trên ngưỡng, số tệp khớp thật);
// - cấu hình `khoangCachToiDa` (trống = không cắt, như cũ): chỉ giữ tài liệu có điểm cách điểm cao nhất của cùng nhóm (chữ / hình) không quá
//   mức này, trong tập ĐÃ LỌC QUYỀN. Không đặt sẵn giá trị: chọn theo phân bố thật đọc từ tệp tự kiểm.
// Nhà cung cấp véc-tơ là bộ giả lập GIA_LAP; dữ liệu đều giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptedTimTheoNghia, DEFAULT_TIM_THEO_NGHIA, maxGapOf, scoreGroupOf, TimTheoNghiaInput } from '../../app/server/src/doc-store/semantic/config.js';
import { demoConfigChanges, scoreDistribution, semanticHealthReport } from '../../app/server/src/doc-store/semantic/health-check.js';
import { enqueueMissingEmbeddings, overrideEmbeddingProvider, runEmbeddingQueue } from '../../app/server/src/doc-store/semantic/indexer.js';
import { cosine, createFakeEmbeddingProvider, fakeVector } from '../../app/server/src/doc-store/semantic/provider.js';
import { semanticConfigProblems, type TimTheoNghiaConfig } from '../../app/web/src/admin/docstore-admin.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('RS-2312b: hàm thuần', () => {
  it('RS-2312b: khoảng cách tối đa — trống thì không cắt (2 trên thang cosin), có giá trị thì đổi về thang cosin; ngoài 0–10.000 bị từ chối', () => {
    expect(DEFAULT_TIM_THEO_NGHIA.khoangCachToiDa).toBeUndefined();
    expect(maxGapOf(DEFAULT_TIM_THEO_NGHIA)).toBe(2);
    expect(maxGapOf({ khoangCachToiDa: 500 })).toBeCloseTo(0.05, 10);
    expect(maxGapOf({ khoangCachToiDa: 0 })).toBe(0);
    expect(TimTheoNghiaInput.parse(DEFAULT_TIM_THEO_NGHIA).khoangCachToiDa).toBeUndefined();
    expect(acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, khoangCachToiDa: 400 })).toMatchObject({ khoangCachToiDa: 400 });
    expect(() => acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, khoangCachToiDa: 10_001 })).toThrow();
    expect(() => acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, khoangCachToiDa: 1.5 })).toThrow();
    expect(scoreGroupOf('TRANG')).toBe('CHU');
    expect(scoreGroupOf('AM_THANH')).toBe('CHU');
    expect(scoreGroupOf('ANH')).toBe('HINH');
    expect(scoreGroupOf('VIDEO')).toBe('HINH');
  });

  it('RS-2312b: cấu hình máy chạy thử không tự đặt khoảng cách (không đoán ngưỡng); giữ giá trị người quản trị đã đặt', () => {
    const health = { traLoi: true, moHinh: 'm', thietBi: 'cpu', gpu: null, daNap: true };
    expect(demoConfigChanges(DEFAULT_TIM_THEO_NGHIA, health).next.khoangCachToiDa).toBeUndefined();
    expect(demoConfigChanges({ ...DEFAULT_TIM_THEO_NGHIA, khoangCachToiDa: 300 }, health).next.khoangCachToiDa).toBe(300);
  });

  it('RS-2312b: phân bố điểm — thấp nhất, giữa, phân vị 90, cao nhất theo thang 0–10.000; không có điểm thì trống', () => {
    expect(scoreDistribution([])).toEqual({ diemThapNhat: null, diemGiua: null, phanVi90: null, diemCaoNhat: null });
    const scores = [0.91, 0.92, 0.93, 0.94, 0.95, 0.96, 0.97, 0.98, 0.99, 0.5];
    expect(scoreDistribution(scores)).toEqual({ diemThapNhat: 5000, diemGiua: 9400, phanVi90: 9800, diemCaoNhat: 9900 });
    expect(scoreDistribution([0.7])).toEqual({ diemThapNhat: 7000, diemGiua: 7000, phanVi90: 7000, diemCaoNhat: 7000 });
  });

  it('RS-2312b: màn hình Quản trị — ô ngưỡng ảnh, khoảng cách để trống được; ngoài giới hạn thì báo tiếng Việt', () => {
    const base: TimTheoNghiaConfig = { ...DEFAULT_TIM_THEO_NGHIA };
    expect(semanticConfigProblems(base)).toEqual([]);
    expect(semanticConfigProblems({ ...base, diemToiThieuAnh: 2300, khoangCachToiDa: 400 })).toEqual([]);
    expect(semanticConfigProblems({ ...base, khoangCachToiDa: 20_000 })).toEqual(['Khoảng cách tới điểm cao nhất từ 0 đến 10.000, hoặc để trống.']);
    expect(semanticConfigProblems({ ...base, diemToiThieuAnh: -1 })).toEqual(['Điểm tối thiểu cho ảnh từ 0 đến 10.000, hoặc để trống.']);
  });
});

interface Hit { taiLieuId: string; khop: string; khopNghia: { loai: string; diem: number } | null }
interface SearchBody { ketQua: Hit[]; nhaCungCapNghia: string | null }

describe.skipIf(!hasDatabase)('RS-2312b: cắt theo khoảng cách tới điểm cao nhất (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let siteA: TestUser;
  let siteB: TestUser;
  let projectA: string;
  let projectB: string;
  let folderA: string;
  let folderB: string;
  const fake = createFakeEmbeddingProvider();
  let restore: () => void = () => undefined;
  const ids: Record<string, string> = {};
  // Bảy từ riêng của lượt chạy, đôi một không trùng ô của bộ giả lập (64 ô).
  const w: string[] = [];
  while (w.length < 7) {
    const candidate = `x${randomUUID().replace(/-/g, '').slice(0, 8)}`;
    if (w.every((other) => cosine(fakeVector(candidate), fakeVector(other)) === 0)) w.push(candidate);
  }
  const query = [w[0], w[1], w[2]].join(' ');

  const pdf = (lines: string[]) => Buffer.from(`%PDF-1.4\n${lines.join('\n')}\n${randomUUID()}\n%%EOF`);
  const png = (lines: string[]) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`\n${lines.join('\n')}\n${randomUUID()}\n`)]);
  const put = async (projectId: string, folderId: string, fileName: string, content: Buffer, ten: string) => {
    const res = await api(t.app, admin).upload(`/du-an/${projectId}/ho-so/tai-lieu`, content, fileName, { thuMucId: folderId, ten });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  };
  const setConfig = (value: Record<string, unknown>) =>
    api(t.app, admin).put('/cau-hinh/kho-ho-so/tim-theo-nghia', { ...DEFAULT_TIM_THEO_NGHIA, bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '00:00', den: '00:00' }, ...value });
  const semanticIds = async (user: TestUser, q: string) => {
    const res = await api(t.app, user).get(`/kho-ho-so/tim?q=${encodeURIComponent(q)}&soDong=50`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const body = res.body as SearchBody;
    expect(body.nhaCungCapNghia).toBe('GIA_LAP');
    return body.ketQua.filter((hit) => hit.khopNghia).map((hit) => hit.taiLieuId).sort();
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    projectA = await createProject(t.prisma, `Cầu Suối Đá ${uniq('a')}`);
    projectB = await createProject(t.prisma, `Kè Bờ Tây ${uniq('b')}`);
    siteA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    siteB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    folderA = (await t.prisma.projectFolder.create({ data: { projectId: projectA, scope: 'DU_AN', name: 'Hồ sơ giả lập RS-2312b' } })).id;
    folderB = (await t.prisma.projectFolder.create({ data: { projectId: projectB, scope: 'DU_AN', name: 'Hồ sơ giả lập RS-2312b' } })).id;
    // Điểm với câu tìm (3 từ): đủ 3 từ = 1; thêm 1 từ lạ = 3/√12 ≈ 0,866; 2 từ chung trong 5 = 2/√15 ≈ 0,516.
    ids.exact = await put(projectA, folderA, 'bien-ban-1.pdf', pdf([`TRANG 1: ${w[0]} ${w[1]} ${w[2]}`]), 'Biên bản một');
    ids.near = await put(projectA, folderA, 'bien-ban-2.pdf', pdf([`TRANG 1: ${w[0]} ${w[1]} ${w[2]} ${w[3]}`]), 'Biên bản hai');
    ids.far = await put(projectA, folderA, 'bien-ban-3.pdf', pdf([`TRANG 1: ${w[0]} ${w[1]} ${w[4]} ${w[5]} ${w[6]}`]), 'Biên bản ba');
    // Ảnh: nhóm hình so với điểm cao nhất của chính nhóm hình (1/√12 ≈ 0,289), không bị điểm chữ 1,0 đè.
    // Khớp đủ câu tìm phụ (w4 w5 w6) — chỉ người dự án A xem được.
    ids.partialA = await put(projectA, folderA, 'bien-ban-4.pdf', pdf([`TRANG 1: ${w[4]} ${w[5]} ${w[6]}`]), 'Biên bản bốn');
    ids.photo = await put(projectA, folderA, 'anh-1.png', png([`ANH: ${w[0]} ${w[3]} ${w[4]} ${w[5]}`]), 'Ảnh một');
    // Dự án B: tài liệu khớp hoàn toàn nhưng người dự án A không được xem — không được làm điểm cao nhất của người A.
    ids.otherExact = await put(projectB, folderB, 'bien-ban-b.pdf', pdf([`TRANG 1: ${w[0]} ${w[1]} ${w[2]}`]), 'Biên bản dự án B');
    ids.otherNear = await put(projectB, folderB, 'bien-ban-b2.pdf', pdf([`TRANG 1: ${w[0]} ${w[1]} ${w[4]} ${w[5]} ${w[6]}`]), 'Biên bản dự án B hai');
    restore = overrideEmbeddingProvider(fake);
    expect((await setConfig({ diemToiThieuAnh: 2500 })).status).toBe(200);
    const versions = await t.prisma.projectDocumentVersion.findMany({ where: { document: { folderId: { in: [folderA, folderB] } } }, select: { id: true } });
    const files = (await t.prisma.attachment.findMany({ where: { entityType: 'ProjectDocumentVersion', entityId: { in: versions.map((row) => row.id) } }, select: { id: true } })).map((row) => row.id);
    await enqueueMissingEmbeddings(t.prisma, 1000, files);
    const summary = await runEmbeddingQueue(t.prisma, new Date(), 100, files);
    expect(summary.failed).toBe(0);
    expect(summary.done).toBe(7);
  });

  afterAll(async () => {
    restore();
    await setConfig({ bat: false, diaChi: '' }).catch(() => undefined);
    await t?.close();
  });

  it('RS-2312b: khoảng cách trống — như cũ, mọi tài liệu trên ngưỡng đều khớp nghĩa', async () => {
    expect(await semanticIds(siteA, query)).toEqual([ids.exact, ids.near, ids.far, ids.photo].sort());
  });

  it('RS-2312b: có khoảng cách — bỏ tài liệu cách điểm cao nhất của nhóm chữ quá mức; nhóm hình so riêng nên ảnh vẫn ra', async () => {
    expect((await setConfig({ diemToiThieuAnh: 2500, khoangCachToiDa: 2000 })).status).toBe(200);
    try {
      expect(await semanticIds(siteA, query)).toEqual([ids.exact, ids.near, ids.photo].sort());
      expect((await setConfig({ diemToiThieuAnh: 2500, khoangCachToiDa: 0 })).status).toBe(200);
      expect(await semanticIds(siteA, query)).toEqual([ids.exact, ids.photo].sort());
    } finally {
      await setConfig({ diemToiThieuAnh: 2500 });
    }
  });

  it('RS-2312b: điểm cao nhất tính trong tập đã lọc quyền — tài liệu dự án khác không làm người dự án B mất kết quả', async () => {
    expect((await setConfig({ diemToiThieuAnh: 2500, khoangCachToiDa: 2000 })).status).toBe(200);
    try {
      // Người B chỉ thấy otherExact (1,0) và otherNear (0,516): cắt otherNear; không thấy gì của dự án A.
      expect(await semanticIds(siteB, query)).toEqual([ids.otherExact]);
      // Câu phụ: otherNear ≈ 0,775; tài liệu dự án A khớp đủ (1,0) mà tính vào điểm cao nhất thì otherNear bị cắt (1,0 − 0,2 > 0,775).
      // Người B không xem được tài liệu A nên điểm cao nhất của người B là chính otherNear.
      const partial = [w[4], w[5], w[6]].join(' ');
      expect(await semanticIds(siteB, partial)).toEqual([ids.otherNear]);
    } finally {
      await setConfig({ diemToiThieuAnh: 2500 });
    }
  });

  it('RS-2312b: tệp tự kiểm ghi phân bố điểm theo loại, số tệp trên ngưỡng và số tệp khớp thật; không có tên tệp', async () => {
    expect((await setConfig({ diemToiThieuAnh: 2500, khoangCachToiDa: 2000 })).status).toBe(200);
    try {
      const report = await semanticHealthReport(t.prisma, { provider: fake, health: null, queries: [query] });
      expect(report.cauHinh.khoangCachToiDa).toBe(2000);
      const text = report.timThu![0]!.theoLoai.TRANG!;
      expect(text.diemCaoNhat).toBe(10_000);
      expect(text.soTep).toBeGreaterThanOrEqual(5);
      expect(text.soTepTrenNguong).toBeGreaterThanOrEqual(5); // 2 khớp đủ + 1 gần + 2 xa (cả hai dự án), tự kiểm không lọc quyền
      expect(text.soTepKhop).toBeGreaterThanOrEqual(3);
      expect(text.soTepKhop).toBeLessThan(text.soTepTrenNguong);
      for (const key of ['diemThapNhat', 'diemGiua', 'phanVi90'] as const) {
        expect(text[key]).not.toBeNull();
        expect(text[key]!).toBeLessThanOrEqual(text.diemCaoNhat!);
      }
      expect(text.diemThapNhat!).toBeLessThanOrEqual(text.diemGiua!);
      expect(text.diemGiua!).toBeLessThanOrEqual(text.phanVi90!);
      const photo = report.timThu![0]!.theoLoai.ANH!;
      expect(photo.soTepKhop).toBeGreaterThanOrEqual(1);
      const json = JSON.stringify(report);
      for (const name of ['bien-ban-1.pdf', 'anh-1.png', 'Cầu Suối Đá', 'Biên bản một']) expect(json).not.toContain(name);
    } finally {
      await setConfig({ diemToiThieuAnh: 2500 });
    }
  });
});

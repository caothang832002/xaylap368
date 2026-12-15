// M28-13 (docs/61 mục 4.8; PL-17, PL-18 CHUA-DOI-CHIEU): tìm hồ sơ theo nghĩa — câu mô tả ra ảnh, trang bản scan, đoạn ghi âm (đúng phút),
// cảnh video (đúng giây). LỌC QUYỀN TRƯỚC khi xếp hạng (người không có quyền không thấy cả tên lẫn trích đoạn), bỏ hồ sơ đã hủy tệp,
// làm lại khi có phiên bản mới, giới hạn loại tệp – dung lượng – khung giờ, chỉ dùng tiến trình trên chính máy chủ, xếp hạng lai với
// tìm toàn văn M28-7, nhật ký tìm ghi nhà cung cấp véc-tơ. Nhà cung cấp véc-tơ trong kiểm thử là bộ giả lập GIA_LAP; dữ liệu đều giả lập.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { acceptedTimTheoNghia, DEFAULT_TIM_THEO_NGHIA, isLocalAddress, mediaKindOf } from '../../app/server/src/doc-store/semantic/config.js';
import { enqueueMissingEmbeddings, inIndexWindow, overrideEmbeddingProvider, runEmbeddingQueue } from '../../app/server/src/doc-store/semantic/indexer.js';
import { cosine, createFakeEmbeddingProvider, createLocalEmbeddingProvider, fakeVector, normalizeVector } from '../../app/server/src/doc-store/semantic/provider.js';
import { fuseRankings, semanticQueryText } from '../../app/server/src/doc-store/search/search.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M28-13: tìm theo nghĩa — hàm thuần', () => {
  it('docs/61 mục 4.8 (PL-17): chỉ nhận tiến trình mô hình trên chính máy chủ; bật thì phải có địa chỉ; mặc định tắt', () => {
    expect(DEFAULT_TIM_THEO_NGHIA.bat).toBe(false);
    expect(isLocalAddress('http://127.0.0.1:8765')).toBe(true);
    expect(isLocalAddress('http://localhost:8765/')).toBe(true);
    expect(isLocalAddress('http://[::1]:8765')).toBe(true);
    expect(isLocalAddress('https://api.example.com/embed')).toBe(false);
    expect(isLocalAddress('http://10.0.0.5:8765')).toBe(false);
    expect(isLocalAddress('http://user:pw@127.0.0.1:8765')).toBe(false);
    expect(isLocalAddress('ftp://127.0.0.1')).toBe(false);
    expect(() => acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, bat: true, diaChi: 'https://api.example.com' })).toThrow(/trên chính máy chủ/);
    expect(() => acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, bat: true, diaChi: '' })).toThrow(/địa chỉ/);
    expect(acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, bat: true, diaChi: 'http://127.0.0.1:8765' })).toMatchObject({ bat: true });
    expect(() => createLocalEmbeddingProvider('https://api.example.com', 'm')).toThrow();
    expect(createLocalEmbeddingProvider('http://127.0.0.1:8765', 'm').external).toBe(false);
  });

  it('docs/61 mục 4.8: loại đoạn theo đuôi tệp; khung giờ chạy (tu = den là cả ngày, giờ Việt Nam)', () => {
    expect(mediaKindOf('ban-ve.PDF')).toBe('TRANG');
    expect(mediaKindOf('anh.jpg')).toBe('ANH');
    expect(mediaKindOf('ghi-am.m4a')).toBe('AM_THANH');
    expect(mediaKindOf('quay.mp4')).toBe('VIDEO');
    expect(mediaKindOf('bang.xlsx')).toBeNull();
    const noonVn = new Date('2026-12-06T05:00:00.000Z');
    expect(inIndexWindow(noonVn, { tu: '19:00', den: '06:00' })).toBe(false);
    expect(inIndexWindow(new Date('2026-12-06T13:00:00.000Z'), { tu: '19:00', den: '06:00' })).toBe(true);
    expect(inIndexWindow(noonVn, { tu: '00:00', den: '00:00' })).toBe(true);
  });

  it('docs/61 mục 4.8: véc-tơ chuẩn hóa; xếp hạng lai RRF, khớp số văn bản vẫn đứng đầu; câu nhúng chỉ gồm từ khóa và hạng mục', () => {
    expect(normalizeVector([0, 0])).toBeNull();
    expect(normalizeVector([3, 4])).toEqual([0.6, 0.8]);
    expect(cosine(fakeVector('đổ bê tông dầm ban đêm'), fakeVector('do be tong dam ban dem'))).toBeCloseTo(1, 6);
    expect(cosine(fakeVector('đổ bê tông dầm'), fakeVector('hợp đồng thuê máy'))).toBeLessThan(0.5);
    const order = fuseRankings([{ id: 'a', tier: 1 }, { id: 'b', tier: 1 }, { id: 'n', tier: 3 }], [{ id: 'b' }, { id: 's' }]);
    expect(order[0]).toBe('n');
    expect(order[1]).toBe('b'); // có ở cả hai danh sách
    expect(order).toEqual(expect.arrayContaining(['a', 's']));
    expect(semanticQueryText({ tuKhoa: ['công nhân', 'đổ bê tông'], hangMuc: { ten: 'Trụ T3', ids: [] } })).toBe('công nhân đổ bê tông Trụ T3');
    expect(semanticQueryText({ tuKhoa: [], hangMuc: null })).toBe('');
  });

  it('PL-18: chức năng KHO_HO_SO_TIM_THEO_NGHIA có trong sổ đăng ký AI, ghi rõ chạy trên máy chủ và lọc quyền', () => {
    const fn = AI_FUNCTIONS.find((item) => item.ma === 'KHO_HO_SO_TIM_THEO_NGHIA');
    expect(fn?.mucDich).toMatch(/không gửi tệp ra ngoài/);
    expect(fn?.duLieuDauVao).toMatch(/lọc quyền/);
    expect(fn?.luuVet).toMatch(/DocumentSearchLog/);
  });
});

interface Hit {
  taiLieuId: string;
  trang: number | null;
  khop: string;
  khopNghia: { loai: string; trang: number | null; giayBatDau: number | null; giayKetThuc: number | null; diem: number } | null;
  trichDoan: unknown;
}
interface SearchBody { tong: number; ketQua: Hit[]; nhatKyId: string; nhaCungCapNghia: string | null }

describe.skipIf(!hasDatabase)('M28-13: tìm theo nghĩa trên PostgreSQL', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let clerk: TestUser;
  let siteA: TestUser;
  let siteB: TestUser;
  let projectA: string;
  let projectB: string;
  let folderA: string;
  let folderB: string;
  let companyFolder: string;
  const fake = createFakeEmbeddingProvider();
  let restore: () => void = () => undefined;
  const ids: Record<string, string> = {};
  // Từ riêng của lượt chạy để không lẫn dữ liệu bài khác. Bộ giả lập băm mỗi từ vào 64 ô: từ ngẫu nhiên trùng ô với từ trong các mô tả
  // (khoảng 1/64 lượt) làm hai mô tả khác nghĩa vượt ngưỡng điểm, nên lấy từ rơi vào ô chưa mô tả nào dùng (GD-22f).
  const described = fakeVector('công nhân đổ bê tông dầm ban đêm giàn giáo bao che mố cầu mặt cắt cống hộp cốt thép chủ bàn về chậm tiến độ cọc khoan nhồi cần cẩu nâng dầm super');
  const pickWord = (): string => {
    for (;;) {
      const candidate = `x${randomUUID().replace(/-/g, '').slice(0, 8)}`;
      if (cosine(fakeVector(candidate), described) === 0) return candidate;
    }
  };
  const word = pickWord();

  const png = (lines: string[]) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`\n${lines.join('\n')}\n${randomUUID()}\n`)]);
  const pdf = (lines: string[]) => Buffer.from(`%PDF-1.4\n${lines.join('\n')}\n${randomUUID()}\n%%EOF`);
  const putProject = async (projectId: string, folderId: string, fileName: string, content: Buffer, fields: Record<string, string>) => {
    const res = await api(t.app, admin).upload(`/du-an/${projectId}/ho-so/tai-lieu`, content, fileName, { thuMucId: folderId, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.id as string;
  };
  const latestFile = async (documentId: string) => {
    const version = await t.prisma.projectDocumentVersion.findFirstOrThrow({ where: { documentId }, orderBy: { versionNumber: 'desc' } });
    return t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id } });
  };
  /** Giả lập tệp ghi âm / video (kho mặc định không nhận đuôi này qua đường tải lên): thay tệp của phiên bản bằng tệp mới. */
  const replaceFile = async (documentId: string, fileName: string, mimeType: string, lines: string[]) => {
    const file = await latestFile(documentId);
    const content = Buffer.from(`${lines.join('\n')}\n${randomUUID()}\n`);
    const key = `m28-13-${randomUUID()}`;
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(join(uploadDir(), key), content);
    await t.prisma.attachment.update({ where: { id: file.id }, data: { fileName, mimeType, storageKey: key, sha256: sha256(content), size: content.length } });
    return file.id;
  };
  const setConfig = (value: Record<string, unknown>) => api(t.app, admin).put('/cau-hinh/kho-ho-so/tim-theo-nghia', { ...DEFAULT_TIM_THEO_NGHIA, ...value });
  const find = async (user: TestUser, q: string) => {
    const res = await api(t.app, user).get(`/kho-ho-so/tim?q=${encodeURIComponent(q)}&soDong=50`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as SearchBody;
  };
  /** Chỉ tệp của các thư mục trong bài này (cơ sở dữ liệu dùng chung với bài khác). */
  const allFiles = async () => {
    const versions = await t.prisma.projectDocumentVersion.findMany({ where: { document: { folderId: { in: [folderA, folderB, companyFolder] } } }, select: { id: true } });
    const rows = await t.prisma.attachment.findMany({ where: { entityType: 'ProjectDocumentVersion', entityId: { in: versions.map((row) => row.id) } }, select: { id: true } });
    return rows.map((row) => row.id);
  };
  const indexAll = async (now = new Date()) => {
    const mine = await allFiles();
    await enqueueMissingEmbeddings(t.prisma, 1000, mine);
    return runEmbeddingQueue(t.prisma, now, 100, mine);
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    projectA = await createProject(t.prisma, `Cầu Sông Mây ${uniq('a')}`);
    projectB = await createProject(t.prisma, `Đường Bến Lở ${uniq('b')}`);
    siteA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    siteB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    folderA = (await t.prisma.projectFolder.create({ data: { projectId: projectA, scope: 'DU_AN', name: 'Ảnh hiện trường giả lập' } })).id;
    folderB = (await t.prisma.projectFolder.create({ data: { projectId: projectB, scope: 'DU_AN', name: 'Ảnh hiện trường giả lập' } })).id;
    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Tìm theo nghĩa giả lập ${uniq('m28-13')}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    companyFolder = folder.body.id as string;

    ids.photoA = await putProject(projectA, folderA, 'anh-hien-truong-01.png', png([`ANH: công nhân đổ bê tông dầm ban đêm ${word}`]), { ten: 'Ảnh hiện trường số 1' });
    ids.scanA = await putProject(projectA, folderA, 'ban-ve-scan.pdf', pdf(['TRANG 1: trang bìa', `TRANG 3: mặt cắt cống hộp cốt thép chủ ${word}`]), { ten: 'Bản vẽ scan cống' });
    ids.audioA = await putProject(projectA, folderA, 'ghi-am-hop.pdf', pdf(['tạm']), { ten: 'Ghi âm họp giao ban' });
    ids.videoA = await putProject(projectA, folderA, 'video-flycam.pdf', pdf(['tạm']), { ten: 'Video công trường' });
    ids.photoB = await putProject(projectB, folderB, 'anh-du-an-b.png', png([`ANH: công nhân đổ bê tông dầm ban đêm ${word}`]), { ten: 'Ảnh dự án B' });
    const secret = await api(t.app, director).upload('/kho-ho-so/tai-lieu', png([`ANH: công nhân đổ bê tông dầm ban đêm ${word} hội đồng`]), 'anh-mat.png', { thuMucId: companyFolder, ten: 'Ảnh mật', doMat: 'MAT' });
    expect(secret.status, JSON.stringify(secret.body)).toBe(201);
    ids.secret = secret.body.id as string;
    await replaceFile(ids.audioA, 'ghi-am-hop.m4a', 'audio/mp4', [
      'AM_THANH 0-60000: chào hỏi mở đầu cuộc họp',
      `AM_THANH 120000-180000: bàn về chậm tiến độ cọc khoan nhồi ${word}`,
    ]);
    await replaceFile(ids.videoA, 'flycam.mp4', 'video/mp4', [
      'VIDEO 0-5000: toàn cảnh công trường',
      `VIDEO 15000-20000: cần cẩu nâng dầm super T ${word}`,
    ]);
    restore = overrideEmbeddingProvider(fake);
  });

  afterAll(async () => {
    restore();
    await setConfig({ bat: false, diaChi: '' }).catch(() => undefined);
    await t?.close();
  });

  it('docs/61 mục 4.8: chưa bật — không lập chỉ mục, tìm chỉ toàn văn (không ra ảnh theo mô tả), nhật ký không có nhà cung cấp véc-tơ', async () => {
    await setConfig({ bat: false, diaChi: '' });
    const summary = await indexAll();
    expect(summary.processed).toBe(0);
    const body = await find(siteA, `đổ bê tông ban đêm ${word}`);
    expect(body.nhaCungCapNghia).toBeNull();
    expect(body.ketQua.map((hit) => hit.taiLieuId)).not.toContain(ids.photoA);
    const log = await t.prisma.documentSearchLog.findUniqueOrThrow({ where: { id: body.nhatKyId } });
    expect(log.semanticProvider).toBeNull();
  });

  it('docs/61 mục 4.8 (PL-17): cấu hình từ chối địa chỉ ngoài máy chủ; chỉ quản trị kho xem trạng thái', async () => {
    const bad = await setConfig({ bat: true, diaChi: 'https://embed.example.com' });
    expect(bad.status).toBe(400);
    expect((await api(t.app, siteA).get('/kho-ho-so/tim-theo-nghia/trang-thai')).status).toBe(403);
    const ok = await setConfig({ bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '19:00', den: '06:00' } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    // Ngoài khung giờ (12:00 giờ VN): không chạy việc nào.
    const outside = await indexAll(new Date('2026-12-06T05:00:00.000Z'));
    expect(outside.processed).toBe(0);
    const status = await api(t.app, admin).get('/kho-ho-so/tim-theo-nghia/trang-thai');
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ bat: true, daCaiTienTrinh: true, dangChay: true });
  });

  it('docs/61 mục 4.8: lập chỉ mục trong khung giờ; câu mô tả ra đúng ảnh, đúng trang bản scan, đúng phút ghi âm, đúng giây video', async () => {
    const summary = await indexAll(new Date('2026-12-06T13:00:00.000Z')); // 20:00 giờ VN
    expect(summary.failed).toBe(0);
    expect(summary.done).toBeGreaterThanOrEqual(6);
    const photo = await latestFile(ids.photoA);
    expect(await t.prisma.embeddingJob.findFirst({ where: { attachmentId: photo.id } })).toMatchObject({ status: 'XONG', providerCode: 'GIA_LAP', segmentCount: 1 });

    const p = await find(siteA, `công nhân đổ bê tông ban đêm ${word}`);
    expect(p.nhaCungCapNghia).toBe('GIA_LAP');
    const hit = p.ketQua.find((row) => row.taiLieuId === ids.photoA);
    expect(hit).toMatchObject({ khop: 'NGHIA', trang: 1, trichDoan: null, khopNghia: { loai: 'ANH', trang: 1 } });
    expect(hit!.khopNghia!.diem).toBeGreaterThan(5000);

    const s = await find(siteA, `mặt cắt cống hộp cốt thép ${word}`);
    expect(s.ketQua.find((row) => row.taiLieuId === ids.scanA)).toMatchObject({ trang: 3, khopNghia: { loai: 'TRANG', trang: 3 } });

    const a = await find(siteA, `chậm tiến độ cọc khoan nhồi ${word}`);
    expect(a.ketQua.find((row) => row.taiLieuId === ids.audioA)).toMatchObject({ khopNghia: { loai: 'AM_THANH', giayBatDau: 120, giayKetThuc: 180 } });

    const v = await find(siteA, `cần cẩu nâng dầm ${word}`);
    expect(v.ketQua.find((row) => row.taiLieuId === ids.videoA)).toMatchObject({ khopNghia: { loai: 'VIDEO', giayBatDau: 15, giayKetThuc: 20 } });

    // Bộ nhúng chỉ nhận từ khóa của câu tìm (không nhận mã người dùng, không nhận danh sách tài liệu).
    expect(fake.calls.filter((call) => call.kind === 'cau').at(-1)).toEqual({ kind: 'cau', value: `cần cẩu nâng dầm ${word}` });
    const log = await t.prisma.documentSearchLog.findUniqueOrThrow({ where: { id: v.nhatKyId } });
    expect(log.semanticProvider).toBe('GIA_LAP');
  });

  it('docs/61 mục 7 số 3 (lọc quyền trước): ảnh dự án B và ảnh MAT giống hệt mô tả nhưng chỉ huy trưởng A không thấy cả tên lẫn số lượng', async () => {
    const q = `công nhân đổ bê tông dầm ban đêm ${word}`;
    const a = await find(siteA, q);
    const seenA = a.ketQua.map((row) => row.taiLieuId);
    expect(seenA).toContain(ids.photoA);
    expect(seenA).not.toContain(ids.photoB);
    expect(seenA).not.toContain(ids.secret);
    expect(a.tong).toBe(a.ketQua.length);
    expect(JSON.stringify(a)).not.toMatch(/Ảnh mật|Ảnh dự án B/);
    const b = await find(siteB, q);
    expect(b.ketQua.map((row) => row.taiLieuId)).toContain(ids.photoB);
    expect(b.ketQua.map((row) => row.taiLieuId)).not.toContain(ids.photoA);
    // Ban giám đốc xem được MAT: thấy.
    const d = await find(director, q);
    expect(d.ketQua.map((row) => row.taiLieuId)).toEqual(expect.arrayContaining([ids.photoA, ids.photoB, ids.secret]));
    // Quản trị hệ thống không tự xem MAT.
    expect((await find(admin, q)).ketQua.map((row) => row.taiLieuId)).not.toContain(ids.secret);
  });

  it('docs/61 mục 4.8: xếp hạng lai — tài liệu khớp cả chữ lẫn nghĩa đứng trên tài liệu chỉ khớp nghĩa', async () => {
    const both = await putProject(projectA, folderA, 'anh-hien-truong-02.png', png([`ANH: công nhân đổ bê tông dầm ban đêm ${word}`]), { ten: `Ảnh đổ bê tông ban đêm ${word}` });
    await indexAll(new Date('2026-12-06T13:00:00.000Z'));
    const body = await find(siteA, `đổ bê tông ban đêm ${word}`);
    const order = body.ketQua.map((row) => row.taiLieuId);
    expect(order.indexOf(both)).toBeLessThan(order.indexOf(ids.photoA));
    expect(body.ketQua.find((row) => row.taiLieuId === both)).toMatchObject({ khop: 'TEN_TRICH_YEU', khopNghia: { loai: 'ANH' } });
  });

  it('docs/61 mục 4.8: phiên bản mới được lập lại, chỉ mục phiên bản cũ bị bỏ; tài liệu đã hủy tệp không ra', async () => {
    const before = await latestFile(ids.photoA);
    const res = await api(t.app, admin).upload(`/kho-ho-so/tai-lieu/${ids.photoA}/phien-ban`, png([`ANH: giàn giáo bao che mố cầu ${word}`]), 'anh-hien-truong-01b.png', { ghiChu: 'Ảnh thay' });
    expect([200, 201], JSON.stringify(res.body)).toContain(res.status);
    await indexAll(new Date('2026-12-06T13:00:00.000Z'));
    expect(await t.prisma.fileEmbedding.count({ where: { attachmentId: before.id } })).toBe(0);
    expect((await find(siteA, `công nhân đổ bê tông dầm ban đêm ${word}`)).ketQua.map((row) => row.taiLieuId)).not.toContain(ids.photoA);
    expect((await find(siteA, `giàn giáo bao che mố cầu ${word}`)).ketQua.find((row) => row.taiLieuId === ids.photoA)).toMatchObject({ khop: 'NGHIA' });

    await t.prisma.projectDocument.update({ where: { id: ids.videoA }, data: { disposalStatus: 'DA_HUY_TEP' } });
    expect((await find(siteA, `cần cẩu nâng dầm ${word}`)).ketQua.map((row) => row.taiLieuId)).not.toContain(ids.videoA);
  });

  it('docs/61 mục 4.8: giới hạn loại tệp và dung lượng; PDF đang trích chữ thì chờ; tiến trình mô hình lỗi thì vẫn tìm toàn văn', async () => {
    await setConfig({ bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '00:00', den: '00:00' }, loaiTep: ['png'], dungLuongToiDaMb: 1 });
    const pdfDoc = await putProject(projectA, folderA, 'khong-lap.pdf', pdf([`TRANG 1: nội dung ${word}`]), { ten: 'Không lập chỉ mục' });
    const bigDoc = await putProject(projectA, folderA, 'anh-lon.png', png([`ANH: ảnh lớn ${word}`]), { ten: 'Ảnh lớn' });
    const big = await latestFile(bigDoc);
    await t.prisma.attachment.update({ where: { id: big.id }, data: { size: 2 * 1024 * 1024 } });
    const pdfFile = await latestFile(pdfDoc);
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [pdfFile.id, big.id])).toBe(0);

    // PDF có việc trích chữ đang chờ → việc lập chỉ mục chờ, không tính lần thử.
    await setConfig({ bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '00:00', den: '00:00' } });
    await t.prisma.textExtractionJob.create({ data: { attachmentId: pdfFile.id, method: 'LOP_CHU_PDF' } });
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, [pdfFile.id])).toBe(1);
    const waiting = await runEmbeddingQueue(t.prisma, new Date(), 5, [pdfFile.id]);
    expect(waiting.waiting).toBe(1);
    expect(await t.prisma.embeddingJob.findFirst({ where: { attachmentId: pdfFile.id } })).toMatchObject({ status: 'CHO', attempts: 0 });

    // Tiến trình mô hình lỗi khi nhúng câu tìm: không lỗi cho người tìm, chỉ tìm toàn văn.
    const broken = createFakeEmbeddingProvider();
    broken.embedQuery = async () => {
      throw new Error('tiến trình tắt');
    };
    const restoreBroken = overrideEmbeddingProvider(broken);
    try {
      const body = await find(siteA, `Ảnh hiện trường ${word}`);
      expect(body.nhaCungCapNghia).toBeNull();
    } finally {
      restoreBroken();
      restore = overrideEmbeddingProvider(fake);
    }
  });
});

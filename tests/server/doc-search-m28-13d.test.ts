// M28-13d (docs/61 mục 4.8; PL-17, PL-18 CHUA-DOI-CHIEU): tìm theo nghĩa mở rộng cho ẢNH HIỆN TRƯỜNG NHẬT KÝ THI CÔNG M2.
// Ảnh nhật ký được lập chỉ mục (chỉ ảnh, bỏ ảnh "không dùng", tắt được bằng cấu hình anhNhatKy); kết quả `anhNhatKy` LỌC QUYỀN THEO PHÂN HỆ
// GỐC trong câu truy vấn: dự án trong phạm vi người tìm, nhật ký nháp chỉ người lập thấy; theo bộ lọc dự án và thời gian; chỉ ở trang 1.
// Nhà cung cấp véc-tơ trong kiểm thử là bộ giả lập GIA_LAP; dữ liệu đều giả lập.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { acceptedTimTheoNghia, DEFAULT_TIM_THEO_NGHIA, TimTheoNghiaInput } from '../../app/server/src/doc-store/semantic/config.js';
import { enqueueMissingEmbeddings, overrideEmbeddingProvider, runEmbeddingQueue } from '../../app/server/src/doc-store/semantic/indexer.js';
import { createFakeEmbeddingProvider } from '../../app/server/src/doc-store/semantic/provider.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M28-13d: cấu hình ảnh nhật ký', () => {
  it('docs/61 mục 4.8: anhNhatKy mặc định bật; cấu hình cũ chưa có trường vẫn đọc được (coi như bật); tắt được', () => {
    expect(DEFAULT_TIM_THEO_NGHIA.anhNhatKy).toBe(true);
    const { anhNhatKy: _omit, ...old } = DEFAULT_TIM_THEO_NGHIA;
    expect(TimTheoNghiaInput.parse(old).anhNhatKy).toBe(true);
    expect(acceptedTimTheoNghia({ ...DEFAULT_TIM_THEO_NGHIA, anhNhatKy: false })).toMatchObject({ anhNhatKy: false });
  });
});

interface PhotoHit { nhatKyId: string; duAnId: string; tenDuAn: string; ngay: string; tepId: string; tenTep: string; diem: number }
interface SearchBody { tong: number; anhNhatKy?: PhotoHit[]; nhaCungCapNghia: string | null; thongBao: string | null }

describe.skipIf(!hasDatabase)('M28-13d: ảnh hiện trường nhật ký trong tìm theo nghĩa (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let siteA: TestUser;
  let engineerA: TestUser;
  let siteB: TestUser;
  let projectA: string;
  let projectB: string;
  const fake = createFakeEmbeddingProvider();
  let restore: () => void = () => undefined;
  const files: Record<string, string> = {};
  const word = `x${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const desc = `thép chờ cột trụ bị gỉ sét ${word}`;

  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const diary = async (projectId: string, author: TestUser, status: 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN', date: string) =>
    (await t.prisma.siteDiary.create({ data: { projectId, date: day(date), shift: 'CA_NGAY', authorId: author.id, status, syncKey: uniq('nk-m28-13d') } })).id;
  const attach = async (projectId: string, diaryId: string, fileName: string, mimeType: string, lines: string[], unused = false) => {
    const content = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from(`\n${lines.join('\n')}\n${randomUUID()}\n`)]);
    const key = `m28-13d-${randomUUID()}`;
    await mkdir(uploadDir(), { recursive: true });
    await writeFile(join(uploadDir(), key), content);
    const row = await t.prisma.attachment.create({
      data: {
        projectId, entityType: 'SiteDiary', entityId: diaryId, fileName, mimeType, size: content.length, sha256: sha256(content), storageKey: key,
        ...(unused ? { unusedAt: new Date(), unusedReason: 'Ảnh mờ (giả lập)' } : {}),
      },
    });
    return row.id;
  };
  const setConfig = (value: Record<string, unknown>) => api(t.app, admin).put('/cau-hinh/kho-ho-so/tim-theo-nghia', { ...DEFAULT_TIM_THEO_NGHIA, ...value });
  const find = async (user: TestUser, query = '') => {
    const res = await api(t.app, user).get(`/kho-ho-so/tim?q=${encodeURIComponent(desc)}&soDong=50${query}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as SearchBody;
  };
  const photoIds = (body: SearchBody) => (body.anhNhatKy ?? []).map((hit) => hit.tepId).sort();
  // Ban giám đốc thấy mọi dự án, mà các tệp kiểm thử chạy song song dùng chung CSDL và có lượt lập chỉ mục chung: ảnh nhật ký của tệp kiểm
  // thử khác có thể lọt vào kết quả đúng quyền. Với người xem toàn công ty chỉ đối chiếu ảnh của hai dự án do tệp này tạo; các vai trò theo
  // dự án vẫn đối chiếu nguyên kết quả.
  const ownPhotoIds = (body: SearchBody) => (body.anhNhatKy ?? []).filter((hit) => hit.duAnId === projectA || hit.duAnId === projectB).map((hit) => hit.tepId).sort();
  const mine = () => Object.values(files);
  const indexMine = async () => {
    await enqueueMissingEmbeddings(t.prisma, 1000, mine());
    return runEmbeddingQueue(t.prisma, new Date(), 100, mine());
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    projectA = await createProject(t.prisma, `Cầu Suối Đá ${uniq('a')}`);
    projectB = await createProject(t.prisma, `Đường Gò Mít ${uniq('b')}`);
    siteA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    engineerA = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    siteB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    const confirmedA = await diary(projectA, engineerA, 'DA_XAC_NHAN', '2026-11-20');
    const draftA = await diary(projectA, engineerA, 'NHAP', '2026-12-02');
    const pendingB = await diary(projectB, siteB, 'CHO_XAC_NHAN', '2026-11-25');
    files.confirmedA = await attach(projectA, confirmedA, 'tru-t5.jpg', 'image/jpeg', [`ANH: ${desc}`]);
    files.draftA = await attach(projectA, draftA, 'tru-t6.png', 'image/png', [`ANH: ${desc}`]);
    files.pendingB = await attach(projectB, pendingB, 'mo-m2.jpg', 'image/jpeg', [`ANH: ${desc}`]);
    files.unusedA = await attach(projectA, confirmedA, 'anh-mo.jpg', 'image/jpeg', [`ANH: ${desc}`], true);
    files.pdfA = await attach(projectA, confirmedA, 'phieu.pdf', 'application/pdf', [`TRANG 1: ${desc}`]);
    restore = overrideEmbeddingProvider(fake);
  });

  afterAll(async () => {
    restore();
    await setConfig({ bat: false, diaChi: '' }).catch(() => undefined);
    await t?.close();
  });

  it('docs/61 mục 4.8: tắt anhNhatKy — không xếp việc cho ảnh nhật ký, kết quả không có mục anhNhatKy', async () => {
    const off = await setConfig({ bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '00:00', den: '00:00' }, anhNhatKy: false });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(await enqueueMissingEmbeddings(t.prisma, 1000, mine())).toBe(0);
    const body = await find(siteA);
    expect(body.anhNhatKy).toBeUndefined();
  });

  it('docs/61 mục 4.8: bật — chỉ lập chỉ mục ẢNH nhật ký đang dùng (bỏ ảnh "không dùng", bỏ PDF đính kèm nhật ký)', async () => {
    const on = await setConfig({ bat: true, diaChi: 'http://127.0.0.1:9', gioChay: { tu: '00:00', den: '00:00' }, anhNhatKy: true });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    const summary = await indexMine();
    expect(summary.failed).toBe(0);
    const jobs = await t.prisma.embeddingJob.findMany({ where: { attachmentId: { in: mine() } }, select: { attachmentId: true, status: true } });
    expect(jobs.map((job) => job.attachmentId).sort()).toEqual([files.confirmedA, files.draftA, files.pendingB].sort());
    expect(jobs.every((job) => job.status === 'XONG')).toBe(true);
  });

  it('docs/61 mục 4.8 (lọc quyền theo M2): chỉ ảnh nhật ký trong dự án được xem; nhật ký nháp chỉ người lập thấy', async () => {
    const a = await find(siteA);
    expect(photoIds(a)).toEqual([files.confirmedA]);
    expect(a.nhaCungCapNghia).toBe('GIA_LAP');
    expect(a.thongBao).toBeNull();
    expect(a.anhNhatKy![0]).toMatchObject({ duAnId: projectA, ngay: '2026-11-20', tenTep: 'tru-t5.jpg' });
    expect(a.anhNhatKy![0]!.diem).toBeGreaterThanOrEqual(DEFAULT_TIM_THEO_NGHIA.diemToiThieu);
    expect(photoIds(await find(engineerA))).toEqual([files.confirmedA, files.draftA].sort());
    expect(photoIds(await find(siteB))).toEqual([files.pendingB]);
    expect(ownPhotoIds(await find(director))).toEqual([files.confirmedA, files.pendingB].sort());
  });

  it('docs/61 mục 4.8: theo bộ lọc dự án và thời gian; dự án ngoài phạm vi trả rỗng; trang 2 không lặp lại ảnh', async () => {
    expect(photoIds(await find(director, `&duAnId=${projectB}`))).toEqual([files.pendingB]);
    expect(ownPhotoIds(await find(director, '&tuNgay=2026-11-21&denNgay=2026-11-30'))).toEqual([files.pendingB]);
    expect(photoIds(await find(engineerA, '&tuNgay=2026-12-01'))).toEqual([files.draftA]);
    const outside = await api(t.app, siteA).get(`/kho-ho-so/tim?q=${encodeURIComponent(desc)}&duAnId=${projectB}`);
    expect(outside.status === 200 ? (outside.body as SearchBody).anhNhatKy ?? [] : []).toEqual([]);
    const page2 = await find(director, '&trang=2');
    expect(page2.anhNhatKy).toBeUndefined();
  });

  it('docs/61 mục 4.8: ảnh bị đánh dấu "không dùng" sau khi lập chỉ mục thì không còn ra; câu không liên quan không ra ảnh', async () => {
    await t.prisma.attachment.update({ where: { id: files.pendingB }, data: { unusedAt: new Date(), unusedReason: 'Chụp nhầm (giả lập)' } });
    expect(ownPhotoIds(await find(director))).toEqual([files.confirmedA]);
    const res = await api(t.app, director).get(`/kho-ho-so/tim?q=${encodeURIComponent(`hợp đồng thuê máy xúc ${randomUUID().slice(0, 6)}`)}`);
    expect(res.status).toBe(200);
    expect(((res.body as SearchBody).anhNhatKy ?? []).map((hit) => hit.tepId)).not.toContain(files.confirmedA);
  });
});

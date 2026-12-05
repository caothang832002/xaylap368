// M28-7 (docs/61 mục 3.8, 4.8, 4.9; mục 7 số 3, 4, 5 — PL-17, PL-18 CHUA-DOI-CHIEU): tìm hồ sơ — tìm toàn văn có/không dấu, xếp hạng,
// trích đoạn, LỌC QUYỀN TRONG CÂU TRUY VẤN (trước khi xếp hạng và cắt trang), bộ phân tích câu hỏi MAU_CAU, nhật ký tìm.
// Dữ liệu đều là giả lập (văn bản mẫu tự soạn).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { foldVietnamese } from '../../app/server/src/doc-store/text-extract/extractors.js';
import { overrideSearchParser } from '../../app/server/src/doc-store/search/search.controller.js';
import { buildTsQuery, snippetOf } from '../../app/server/src/doc-store/search/search.js';
import { defaultSearchDictionary } from '../../app/server/src/doc-store/search/dictionary.js';
import { defaultDocTypes } from '../../app/server/src/doc-store/config.js';
import {
  filterLabels,
  foldText,
  mauCauParser,
  type QueryParserInput,
  type SearchCatalog,
} from '../../app/server/src/doc-store/search/query-parser.js';
import { PERSONAL_DATA_INVENTORY, USER_REFERENCES_DELETED } from '../../app/server/src/privacy/personal-data.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const NOW = new Date('2026-12-06T03:00:00.000Z'); // 10:00 06/12/2026 giờ Việt Nam

function catalog(extra: Partial<SearchCatalog> = {}): SearchCatalog {
  return {
    loaiHoSo: defaultDocTypes().map((type) => ({ ma: type.ma, ten: type.ten, tuKhoa: type.tuKhoa })),
    duAn: [{ id: 'p1', ma: 'CAU-01', ten: 'Cầu Sông Mây giả lập' }],
    hangMuc: [
      { id: 'w1', duAnId: 'p1', ten: 'Trụ T3' },
      { id: 'w2', duAnId: 'p1', ten: 'Mố M1' },
    ],
    donVi: [{ id: 'u1', ten: 'Phòng Kỹ thuật' }],
    noiGui: [{ id: 'n1', ten: 'Công ty Tư vấn Giả Lập' }],
    tuDien: defaultSearchDictionary(),
    ...extra,
  };
}

const parse = (cauHoi: string, now = NOW, danhMuc = catalog()) => mauCauParser.parse({ cauHoi, danhMuc, now }) as ReturnType<typeof mauCauParser.parse> & object;

describe('M28-7: bộ phân tích câu hỏi MAU_CAU (hàm thuần)', () => {
  it('docs/61 mục 7 số 5: "biên bản nghiệm thu cọc trụ T3 tháng 9" → loại, hạng mục, 01/09–30/09 năm gần nhất đã qua, từ khóa "cọc"; gõ không dấu như nhau', () => {
    const filters = parse('biên bản nghiệm thu cọc trụ T3 tháng 9');
    expect(filters).toMatchObject({
      loai: { ma: 'BIEN_BAN_NGHIEM_THU' },
      hangMuc: { ten: 'Trụ T3', ids: ['w1'] },
      tuNgay: '2026-09-01',
      denNgay: '2026-09-30',
      tuKhoa: ['cọc'],
      duAn: null,
    });
    expect(filterLabels(filters)).toEqual(['Loại: biên bản nghiệm thu', 'Hạng mục: Trụ T3', 'Thời gian: 01/09–30/09/2026', 'Từ khóa: cọc']);
    const plain = parse('bien ban nghiem thu coc tru t3 thang 9');
    expect({ ...plain, tuKhoa: plain.tuKhoa.map(foldText) }).toEqual({ ...filters, tuKhoa: ['coc'] });
    // Tháng chưa tới trong năm nay → năm trước (lần gần nhất đã qua).
    expect(parse('biên bản nghiệm thu tháng 9', new Date('2026-03-10T03:00:00.000Z'))).toMatchObject({ tuNgay: '2025-09-01', denNgay: '2025-09-30' });
    // Giờ Việt Nam: 17:30 UTC ngày 31/08 đã là 01/09 ở Việt Nam → tháng 9 năm nay.
    expect(parse('báo cáo tháng 9', new Date('2026-08-31T17:30:00.000Z'))).toMatchObject({ tuNgay: '2026-09-01' });
    expect(parse('báo cáo tháng 9', new Date('2026-08-31T16:30:00.000Z'))).toMatchObject({ tuNgay: '2025-09-01' });
  });

  it('docs/61 mục 4.8: quý, năm ngoái, tuần trước, tháng có năm, khoảng ngày; dự án, đơn vị, nơi gửi, chiều đến; từ điển viết tắt', () => {
    expect(parse('báo cáo quý 3')).toMatchObject({ loai: { ma: 'BAO_CAO' }, tuNgay: '2026-07-01', denNgay: '2026-09-30' });
    expect(parse('báo cáo quý IV', new Date('2026-05-01T03:00:00.000Z'))).toMatchObject({ tuNgay: '2025-10-01', denNgay: '2025-12-31' });
    expect(parse('hợp đồng năm ngoái')).toMatchObject({ loai: { ma: 'HOP_DONG' }, tuNgay: '2025-01-01', denNgay: '2025-12-31' });
    // 06/12/2026 là Chủ nhật → tuần trước: thứ Hai 23/11 – Chủ nhật 29/11.
    expect(parse('biên bản họp tuần trước')).toMatchObject({ loai: { ma: 'BIEN_BAN_HOP' }, tuNgay: '2026-11-23', denNgay: '2026-11-29' });
    expect(parse('quyết định tháng 2/2025')).toMatchObject({ tuNgay: '2025-02-01', denNgay: '2025-02-28' });
    expect(parse('tờ trình 05/10/2026 - 20/10/2026')).toMatchObject({ loai: { ma: 'TO_TRINH' }, tuNgay: '2026-10-05', denNgay: '2026-10-20' });
    const full = parse('công văn đến của Công ty Tư vấn Giả Lập dự án Cầu Sông Mây giả lập gửi Phòng Kỹ thuật về mố M1');
    expect(full).toMatchObject({
      loai: { ma: 'CONG_VAN_DEN' }, chieu: 'DEN', duAn: { id: 'p1' }, donVi: { id: 'u1' }, noiGui: { id: 'n1' }, hangMuc: { ten: 'Mố M1' },
    });
    expect(full.tuKhoa).toEqual([]);
    // Mã dự án cũng nhận được; từ viết tắt BBNT trong từ điển → loại biên bản nghiệm thu.
    expect(parse('BBNT CAU-01 dầm')).toMatchObject({ loai: { ma: 'BIEN_BAN_NGHIEM_THU' }, duAn: { id: 'p1' }, tuKhoa: ['dầm'] });
    // Không nhận ra gì → toàn bộ là từ khóa (bỏ từ hỏi, xưng hô).
    expect(parse('tìm giúp tôi hồ sơ khoan nhồi')).toMatchObject({ loai: null, tuNgay: null, tuKhoa: ['khoan', 'nhồi'] });
  });

  it('docs/61 mục 4.8: biểu thức tìm (từ khóa cùng có, hạng mục là cụm liền nhau) và trích đoạn giữ chữ gốc có dấu, tô đúng chỗ', () => {
    expect(buildTsQuery({ tuKhoa: ['cọc', 'hợp đồng'], hangMuc: { ten: 'Trụ T3', ids: [] } })).toEqual({
      all: 'coc & (hop <-> dong) & (tru <-> t3)', any: 'coc | hop | dong | tru | t3', tokens: ['coc', 'hop', 'dong', 'tru', 't3'],
    });
    const text = 'Hôm nay tại công trường, hai bên tiến hành nghiệm thu CỌC khoan nhồi trụ T3.';
    const snippet = snippetOf(text, ['coc', 't3'])!;
    expect(snippet.chu).toBe(text);
    expect(snippet.toSang.map(([a, b]) => snippet.chu.slice(a, b))).toEqual(['CỌC', 'T3']);
    const long = `${'Đoạn mở đầu dài giả lập. '.repeat(20)}Kết luận: cọc đạt.${' Phần sau dài giả lập.'.repeat(20)}`;
    const cut = snippetOf(long, ['coc'])!;
    expect(cut.chu.startsWith('…')).toBe(true);
    expect(cut.chu.endsWith('…')).toBe(true);
    expect(cut.toSang.map(([a, b]) => cut.chu.slice(a, b))).toEqual(['cọc']);
  });

  it('PL-18, PL-17: chức năng KHO_HO_SO_TIM_BANG_LOI có trong sổ đăng ký AI; nhật ký tìm có trong bảng kê và xóa được theo người', () => {
    const fn = AI_FUNCTIONS.find((item) => item.ma === 'KHO_HO_SO_TIM_BANG_LOI');
    expect(fn?.luuVet).toMatch(/DocumentSearchLog/);
    expect(fn?.duLieuDauVao).toMatch(/phạm vi người hỏi/);
    expect(USER_REFERENCES_DELETED).toContain('DocumentSearchLog.userId');
    expect(PERSONAL_DATA_INVENTORY.find((entry) => entry.ma === 'KHO_HO_SO_NHAT_KY_TIM')).toMatchObject({ khiXoa: 'XOA' });
  });
});

interface Hit { taiLieuId: string; trang: number | null; khop: string; tep: { tenTep: string } | null; trichDoan: { chu: string; toSang: [number, number][] } | null }
interface SearchBody { tong: number; ketQua: Hit[]; boLocDaHieu: string[]; nhatKyId: string; thongBao: string | null; nhaCungCap: string | null }

describe.skipIf(!hasDatabase)('M28-7: tìm hồ sơ trên PostgreSQL — lọc quyền trong câu truy vấn, tìm bằng lời, nhật ký', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser; // BAN_GIAM_DOC toàn công ty: xem HAN_CHE, MAT theo mặc định
  let clerk: TestUser; // VAN_THU
  let siteA: TestUser; // chỉ huy trưởng dự án A
  let siteB: TestUser; // chỉ huy trưởng dự án B
  let outsider: TestUser; // tài khoản ngoài của dự án A
  let projectA: string;
  let projectB: string;
  let projectAName: string;
  let projectBName: string;
  let companyFolder: string;
  const ids: Record<string, string> = {};

  const pdf = (label: string) => Buffer.from(`%PDF-1.4\n${label}-${randomUUID()}\n%%EOF`);
  const addPages = async (documentId: string, pages: string[]) => {
    const version = await t.prisma.projectDocumentVersion.findFirstOrThrow({ where: { documentId }, orderBy: { versionNumber: 'desc' } });
    const file = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id } });
    await t.prisma.fileTextPage.createMany({
      data: pages.map((text, index) => ({ attachmentId: file.id, pageNumber: index + 1, text, textFolded: foldVietnamese(text) })),
    });
  };
  const putCompany = async (user: TestUser, fileName: string, fields: Record<string, string>, pages: string[] = []) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', pdf(fileName), fileName, { thuMucId: companyFolder, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    if (pages.length) await addPages(res.body.id as string, pages);
    return res.body.id as string;
  };
  const putProject = async (projectId: string, folderId: string, fileName: string, fields: Record<string, string>, pages: string[] = []) => {
    const res = await api(t.app, admin).upload(`/du-an/${projectId}/ho-so/tai-lieu`, pdf(fileName), fileName, { thuMucId: folderId, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    if (pages.length) await addPages(res.body.id as string, pages);
    return res.body.id as string;
  };
  const find = (user: TestUser, query: string) => api(t.app, user).get(`/kho-ho-so/tim?${query}`);
  const ask = (user: TestUser, body: Record<string, unknown>) => api(t.app, user).post('/kho-ho-so/tim-bang-loi', body);
  const allPages = async (user: TestUser, keyword: string, size: number) => {
    const seen: string[] = [];
    let total = -1;
    for (let page = 1; page <= 10; page++) {
      const res = await find(user, `q=${keyword}&soDong=${size}&trang=${page}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const body = res.body as SearchBody;
      total = body.tong;
      seen.push(...body.ketQua.map((hit) => hit.taiLieuId));
      if (body.ketQua.length < size) break;
    }
    return { total, seen };
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    projectAName = `Cầu Sông Mây ${uniq('a')}`;
    projectBName = `Đường Bến Lở ${uniq('b')}`;
    projectA = await createProject(t.prisma, projectAName);
    projectB = await createProject(t.prisma, projectBName);
    siteA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    siteB = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    await t.prisma.wbsNode.create({ data: { projectId: projectA, code: 'T3', name: 'Trụ T3', kind: 'TRU' } });
    await t.prisma.wbsNode.create({ data: { projectId: projectB, code: 'K9', name: `Cống hộp ${uniq('k')}`, kind: 'HANG_MUC' } });

    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Tìm hồ sơ giả lập ${uniq('m28-7')}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    companyFolder = folder.body.id as string;
    const folderA = await t.prisma.projectFolder.create({ data: { projectId: projectA, scope: 'DU_AN', name: 'Hồ sơ nghiệm thu giả lập' } });
    const folderB = await t.prisma.projectFolder.create({ data: { projectId: projectB, scope: 'DU_AN', name: 'Hồ sơ nghiệm thu giả lập' } });

    // Dự án A: biên bản nghiệm thu cọc trụ T3 tháng 9 — chỗ khớp ở trang 3.
    ids.d1 = await putProject(projectA, folderA.id, 'bbnt-coc-t3.pdf', { ten: 'Biên bản nghiệm thu số 12', loai: 'BIEN_BAN_NGHIEM_THU', ngayVanBan: '2026-09-15' }, [
      'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM — BIÊN BẢN NGHIỆM THU CÔNG VIỆC XÂY DỰNG (giả lập)',
      'Thành phần trực tiếp nghiệm thu: đại diện nhà thầu, tư vấn giám sát (giả lập).',
      'Đối tượng nghiệm thu: cọc khoan nhồi D1500 trụ T3, cọc số 5 và số 6. Kết luận: đạt yêu cầu.',
    ]);
    // Cùng loại, cùng hạng mục nhưng tháng 8 → loại theo thời gian.
    ids.d2 = await putProject(projectA, folderA.id, 'bbnt-coc-t3-thang8.pdf', { ten: 'Biên bản nghiệm thu số 7', loai: 'BIEN_BAN_NGHIEM_THU', ngayVanBan: '2026-08-10' }, [
      'Nghiệm thu cốt thép cọc trụ T3 (giả lập).',
    ]);
    // Cùng loại, tháng 9 nhưng trụ T4 → loại theo hạng mục.
    ids.d3 = await putProject(projectA, folderA.id, 'bbnt-coc-t4.pdf', { ten: 'Biên bản nghiệm thu số 13', loai: 'BIEN_BAN_NGHIEM_THU', ngayVanBan: '2026-09-20' }, [
      'Nghiệm thu cọc khoan nhồi trụ T4 (giả lập). T3 làm sau.',
    ]);
    // Dự án B: cũng khớp câu hỏi, nhưng người của dự án A không được xem.
    ids.d4 = await putProject(projectB, folderB.id, 'bbnt-coc-du-an-b.pdf', { ten: 'Biên bản nghiệm thu số 3', loai: 'BIEN_BAN_NGHIEM_THU', ngayVanBan: '2026-09-12' }, [
      'Nghiệm thu cọc khoan nhồi trụ T3 của dự án B (giả lập).',
    ]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 7 số 3: cùng từ khóa, mỗi người nhận đúng tập mình được xem; số lượng, phân trang, trích đoạn không chứa tài liệu không được xem; MAT khớp tốt nhất không lọt trang đầu', async () => {
    const keyword = `kt${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    // Tài liệu MAT khớp tốt nhất (từ khóa ở số văn bản, tên, trích yếu, nhiều lần trong trang).
    ids.secret = await putCompany(director, 'nghi-quyet-mat.pdf', {
      ten: `Nghị quyết ${keyword}`, soVanBan: keyword, trichYeu: `${keyword} ${keyword}`, doMat: 'MAT',
    }, [`${keyword} `.repeat(30)]);
    ids.limited = await putCompany(director, 'bao-cao-han-che.pdf', { ten: `Báo cáo tài chính ${keyword}`, doMat: 'HAN_CHE' });
    const normal: string[] = [];
    for (let i = 0; i < 12; i++) normal.push(await putCompany(clerk, `thong-bao-${i}.pdf`, { ten: `Thông báo giả lập số ${i}` }, [`Trang 1 không có gì.`, `Nội dung nhắc tới ${keyword} một lần (giả lập ${i}).`]));

    // Chỉ huy trưởng dự án A: không có quyền xem HAN_CHE, MAT → đúng 12 tài liệu thường qua mọi trang.
    const a = await allPages(siteA, keyword, 5);
    expect(a.total).toBe(12);
    expect(a.seen.sort()).toEqual([...normal].sort());
    const first = (await find(siteA, `q=${keyword}&soDong=5`)).body as SearchBody;
    expect(first.ketQua.map((hit) => hit.taiLieuId)).not.toContain(ids.secret);
    // Trích đoạn lấy từ đúng trang của tài liệu được xem, không có chữ của tài liệu mật.
    for (const hit of first.ketQua) {
      expect(hit.trang).toBe(2);
      expect(hit.khop).toBe('NOI_DUNG');
      expect(hit.trichDoan?.chu).toMatch(/Nội dung nhắc tới/);
      expect(hit.trichDoan!.toSang.map(([s, e]) => hit.trichDoan!.chu.slice(s, e))).toEqual([keyword]);
    }
    // Tìm bằng lời với cùng từ khóa: cùng tập.
    const spoken = await ask(siteA, { cauHoi: `tìm hồ sơ ${keyword}`, soDong: 50 });
    expect(spoken.status, JSON.stringify(spoken.body)).toBe(201);
    expect((spoken.body as SearchBody).tong).toBe(12);
    expect((spoken.body as SearchBody).ketQua.map((hit) => hit.taiLieuId).sort()).toEqual([...normal].sort());

    // Ban giám đốc: thấy cả MAT và HAN_CHE; MAT khớp số văn bản nên đứng đầu.
    const d = (await find(director, `q=${keyword}&soDong=5`)).body as SearchBody;
    expect(d.tong).toBe(14);
    expect(d.ketQua[0]).toMatchObject({ taiLieuId: ids.secret, khop: 'SO_VAN_BAN' });
    expect((await allPages(director, keyword, 5)).seen.sort()).toEqual([...normal, ids.secret, ids.limited].sort());
    // Quản trị hệ thống không tự xem được nội dung MAT (docs/61 mục 4.9).
    const admins = await allPages(admin, keyword, 50);
    expect(admins.seen).not.toContain(ids.secret);
    // Văn thư không có KHO_HO_SO_XEM_HAN_CHE: không thấy HAN_CHE, MAT.
    expect((await allPages(clerk, keyword, 50)).total).toBe(12);
    // Người tạo luôn thấy tài liệu mình tạo; chỉ định đúng tài liệu MAT cho chỉ huy trưởng A thì thấy.
    await t.prisma.documentAccessGrant.create({ data: { documentId: ids.secret, userId: siteA.id, level: 'XEM', grantedById: director.id, reason: 'Giả lập' } });
    const granted = await allPages(siteA, keyword, 50);
    expect(granted.total).toBe(13);
    expect(granted.seen).toContain(ids.secret);
    await t.prisma.documentAccessGrant.updateMany({ where: { documentId: ids.secret, userId: siteA.id }, data: { revokedAt: new Date() } });
    expect((await allPages(siteA, keyword, 50)).total).toBe(12);
  });

  it('docs/61 mục 7 số 3: phạm vi dự án — người của dự án B không thấy tài liệu dự án A (và ngược lại); không ra kết quả thì báo trong phạm vi được xem', async () => {
    const a = (await find(siteA, 'q=khoan nhồi&soDong=50')).body as SearchBody;
    expect(a.ketQua.map((hit) => hit.taiLieuId)).toEqual(expect.arrayContaining([ids.d1, ids.d3]));
    expect(a.ketQua.map((hit) => hit.taiLieuId)).not.toContain(ids.d4);
    const b = (await find(siteB, 'q=khoan nhồi&soDong=50')).body as SearchBody;
    expect(b.ketQua.map((hit) => hit.taiLieuId)).toContain(ids.d4);
    expect(b.ketQua.map((hit) => hit.taiLieuId)).not.toContain(ids.d1);
    // Lọc dự án không được xem → 400, không lộ tên.
    const other = await find(siteA, `q=coc&duAnId=${projectB}`);
    expect(other.status).toBe(400);
    expect(JSON.stringify(other.body)).not.toContain(projectBName);
    const none = (await find(siteA, `q=${uniq('khongco').replace('-', '')}`)).body as SearchBody;
    expect(none).toMatchObject({ tong: 0, ketQua: [] });
    expect(none.thongBao).toMatch(/Không tìm thấy hồ sơ phù hợp trong phạm vi anh\/chị được xem/);
    // Tài khoản ngoài không dùng được tìm hồ sơ.
    expect((await find(outsider, 'q=coc')).status).toBe(403);
    expect((await ask(outsider, { cauHoi: 'biên bản nghiệm thu' })).status).toBe(403);
  });

  it('docs/61 mục 4.8: xếp hạng khớp số văn bản → tên, trích yếu → chữ trong trang; tên tệp tìm được; gõ không dấu như có dấu', async () => {
    const word = `xh${randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const inPage = await putCompany(clerk, 'trang.pdf', { ten: 'Văn bản giả lập A' }, [`${word} `.repeat(20)]);
    const inTitle = await putCompany(clerk, 'ten.pdf', { ten: `Văn bản ${word}` });
    const inNumber = await putCompany(clerk, 'so.pdf', { ten: 'Văn bản giả lập C', soVanBan: `${word}/CV-368` });
    const inFileName = await putCompany(clerk, `${word}-ban-scan.pdf`, { ten: 'Văn bản giả lập D' });
    const res = (await find(clerk, `q=${word}`)).body as SearchBody;
    // Số văn bản trước, rồi tên – trích yếu; sau đó chữ trong trang và các phần mô tả khác (tên tệp…) xếp theo độ khớp.
    expect(res.ketQua.map((hit) => hit.taiLieuId).slice(0, 2)).toEqual([inNumber, inTitle]);
    expect(res.ketQua.map((hit) => hit.taiLieuId).slice(2).sort()).toEqual([inPage, inFileName].sort());
    const byId = new Map(res.ketQua.map((hit) => [hit.taiLieuId, hit]));
    expect([inNumber, inTitle, inPage, inFileName].map((id) => byId.get(id)!.khop)).toEqual(['SO_VAN_BAN', 'TEN_TRICH_YEU', 'NOI_DUNG', 'MO_TA']);
    expect(byId.get(inFileName)!.tep?.tenTep).toBe(`${word}-ban-scan.pdf`);
    expect(byId.get(inPage)!.trang).toBe(1);

    const vn = `Biên bản khảo sát địa chất ${word}`;
    const doc = await putCompany(clerk, 'dia-chat.pdf', { ten: `Hồ sơ địa chất giả lập ${word}` }, ['Trang bìa', vn]);
    for (const q of ['khảo sát địa chất', 'khao sat dia chat', 'KHẢO SÁT ĐỊA CHẤT']) {
      const hit = ((await find(clerk, `q=${encodeURIComponent(`${q} ${word}`)}`)).body as SearchBody).ketQua;
      expect(hit.map((h) => h.taiLieuId), q).toEqual([doc]);
      expect(hit[0]!.trang, q).toBe(2);
    }
  });

  it('docs/61 mục 7 số 5: tìm bằng lời "biên bản nghiệm thu cọc trụ T3 tháng 9" ra đúng tệp, đúng trang; không dấu cùng kết quả; nhật ký tìm, đánh giá', async () => {
    const res = await ask(siteA, { cauHoi: 'biên bản nghiệm thu cọc trụ T3 tháng 9' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = res.body as SearchBody;
    expect(body.nhaCungCap).toBe('MAU_CAU');
    // Năm gần nhất đã qua tính theo ngày chạy kiểm thử (giờ Việt Nam).
    const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
    const year = vnNow.getUTCMonth() + 1 >= 9 ? vnNow.getUTCFullYear() : vnNow.getUTCFullYear() - 1;
    expect(body.boLocDaHieu).toEqual(['Loại: biên bản nghiệm thu', 'Hạng mục: Trụ T3', `Thời gian: 01/09–30/09/${year}`, 'Từ khóa: cọc']);
    if (year === 2026) {
      expect(body.ketQua.map((hit) => [hit.taiLieuId, hit.tep?.tenTep, hit.trang])).toEqual([[ids.d1, 'bbnt-coc-t3.pdf', 3]]);
      expect(body.ketQua[0]!.trichDoan!.toSang.map(([s, e]) => body.ketQua[0]!.trichDoan!.chu.slice(s, e))).toEqual(expect.arrayContaining(['cọc', 'trụ', 'T3']));
    }
    const plain = (await ask(siteA, { cauHoi: 'bien ban nghiem thu coc tru t3 thang 9' })).body as SearchBody;
    expect(plain.ketQua.map((hit) => [hit.taiLieuId, hit.trang])).toEqual(body.ketQua.map((hit) => [hit.taiLieuId, hit.trang]));

    // Người tìm sửa thẻ bộ lọc bằng tay (bỏ thời gian) → ra cả biên bản tháng 8.
    const edited = (await ask(siteA, { cauHoi: 'biên bản nghiệm thu cọc trụ T3 tháng 9', boLoc: { loai: 'BIEN_BAN_NGHIEM_THU', hangMuc: 'Trụ T3', tuKhoa: ['cọc'] } })).body as SearchBody & { nhaCungCap: string };
    expect(edited.nhaCungCap).toBe('NGUOI_TIM_SUA');
    expect(edited.ketQua.map((hit) => hit.taiLieuId).sort()).toEqual([ids.d1, ids.d2].sort());

    // Nhật ký tìm: câu hỏi, bộ lọc, nhà cung cấp, số kết quả, mã tài liệu và trang đã trả.
    const log = await t.prisma.documentSearchLog.findUniqueOrThrow({ where: { id: body.nhatKyId } });
    expect(log).toMatchObject({ userId: siteA.id, query: 'biên bản nghiệm thu cọc trụ T3 tháng 9', provider: 'MAU_CAU', resultCount: body.tong, feedback: null });
    expect(log.results).toEqual(body.ketQua.map((hit) => ({ taiLieuId: hit.taiLieuId, trang: hit.trang })));
    expect(log.filters).toMatchObject({ loai: { ma: 'BIEN_BAN_NGHIEM_THU' }, hangMuc: { ten: 'Trụ T3' } });
    // Đánh giá: chỉ người tìm; người khác 404.
    expect((await api(t.app, siteB).post(`/kho-ho-so/tim/${body.nhatKyId}/danh-gia`, { dung: false })).status).toBe(404);
    const fb = await api(t.app, siteA).post(`/kho-ho-so/tim/${body.nhatKyId}/danh-gia`, { dung: true });
    expect(fb.status, JSON.stringify(fb.body)).toBe(201);
    expect((await t.prisma.documentSearchLog.findUniqueOrThrow({ where: { id: body.nhatKyId } })).feedback).toBe(true);
    // Tìm thường cũng ghi nhật ký (không có nhà cung cấp phân tích).
    const plainSearch = (await find(siteA, 'q=khoan nhồi')).body as SearchBody;
    expect(await t.prisma.documentSearchLog.findUniqueOrThrow({ where: { id: plainSearch.nhatKyId } })).toMatchObject({ provider: null, query: 'khoan nhồi' });
  });

  it('docs/61 mục 7 số 4: AI không quyết quyền — bộ phân tích chỉ nhận câu hỏi và danh mục tên trong phạm vi người hỏi; nhật ký không chứa tên dự án không được xem', async () => {
    const seen: QueryParserInput[] = [];
    const restore = overrideSearchParser({
      code: 'KIEM_THU',
      parse: (input) => {
        seen.push(input);
        // Bộ phân tích "cố tình" trả dự án B (không thuộc danh mục) → máy chủ bỏ, kết quả vẫn chỉ trong phạm vi người hỏi.
        return { ...mauCauParser.parse(input) as ReturnType<typeof mauCauParser.parse> & object, duAn: { id: projectB, ten: 'bịa' } };
      },
    });
    try {
      const res = await ask(siteA, { cauHoi: 'biên bản nghiệm thu khoan nhồi' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((res.body as SearchBody).ketQua.map((hit) => hit.taiLieuId)).not.toContain(ids.d4);
      expect((res.body as { boLoc: { duAn: unknown } }).boLoc.duAn).toBeNull();
    } finally {
      restore();
    }
    expect(seen).toHaveLength(1);
    const input = seen[0]!;
    // Chỉ ba thứ: câu hỏi, danh mục, thời điểm — không có mã người dùng, không có hàm đọc tài liệu.
    expect(Object.keys(input).sort()).toEqual(['cauHoi', 'danhMuc', 'now']);
    expect(Object.keys(input.danhMuc).sort()).toEqual(['donVi', 'duAn', 'hangMuc', 'loaiHoSo', 'noiGui', 'tuDien']);
    const names = input.danhMuc.duAn.map((project) => project.ten);
    expect(names).toContain(projectAName);
    expect(names).not.toContain(projectBName);
    expect(input.danhMuc.hangMuc.every((node) => node.duAnId === projectA)).toBe(true);
    expect(JSON.stringify(input.danhMuc)).not.toMatch(/Biên bản nghiệm thu số|khoan nhồi D1500/);
    const log = await t.prisma.documentSearchLog.findFirstOrThrow({ where: { userId: siteA.id, provider: 'KIEM_THU' } });
    expect(JSON.stringify(log.parserInput)).toContain(projectAName);
    expect(JSON.stringify(log.parserInput)).not.toContain(projectBName);
  });

  it('docs/61 mục 3.8: từ điển tìm là cấu hình — chỉ KHO_HO_SO_CAU_HINH sửa; từ viết tắt trong tìm thường đổi ra cụm đầy đủ', async () => {
    const config = await api(t.app, clerk).get('/cau-hinh/kho-ho-so');
    expect(config.status).toBe(200);
    expect(config.body.tuDienTim).toEqual(expect.arrayContaining([{ vietTat: 'BBNT', dayDu: 'biên bản nghiệm thu' }]));
    expect((await api(t.app, clerk).put('/cau-hinh/kho-ho-so/tu-dien-tim', { muc: [] })).status).toBe(403);
    expect((await api(t.app, admin).put('/cau-hinh/kho-ho-so/tu-dien-tim', { muc: [{ vietTat: 'A', dayDu: 'ab' }, { vietTat: 'a', dayDu: 'cd' }] })).status).toBe(400);
    const res = (await find(siteA, 'q=BBNT khoan&soDong=50')).body as SearchBody;
    expect(res.ketQua.map((hit) => hit.taiLieuId)).toEqual(expect.arrayContaining([ids.d1, ids.d3]));
  });
});

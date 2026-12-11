// AI-1 (docs/75; PL-18 — CHUA-DOI-CHIEU): kho Văn bản kỹ thuật và hỏi đáp tiêu chuẩn theo văn bản gốc.
// Mọi văn bản, số hiệu, nội dung dưới đây là GIẢ LẬP (không chép tiêu chuẩn thật); kho mã không chứa văn bản kỹ thuật nào.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import {
  citationLabel, detectSplitStyle, minimumMatches, NO_DOCUMENT_ANSWER, questionTerms, scoreClause, splitClauses, verbatimExcerpt,
} from '../../app/server/src/doc-store/standards/clauses.js';
import { foldVietnamese } from '../../app/server/src/doc-store/text-extract/extractors.js';
import { PERSONAL_DATA_INVENTORY, USER_DOCUMENT_REFERENCES, USER_REFERENCES_DELETED } from '../../app/server/src/privacy/personal-data.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const LEGAL_PAGES = [
  { pageNumber: 1, text: 'QUY CHUẨN GIẢ LẬP QC-GL 01:2026\nLời nói đầu giả lập.\nĐiều 1. Phạm vi điều chỉnh\nQuy chuẩn giả lập áp dụng cho công trình mẫu.\nĐiều 2. Yêu cầu về lan can tạm\n1. Lan can tạm cao tối thiểu 1,1 m tính từ mặt sàn.' },
  { pageNumber: 2, text: 'tiếp nội dung khoản 1 sang trang hai.\n2. Thanh giữa đặt ở khoảng nửa chiều cao lan can.\nĐiều 3. Hiệu lực thi hành\nQuy chuẩn giả lập có hiệu lực từ ngày ký.' },
];

const SECTION_PAGES = [
  { pageNumber: 1, text: 'TIÊU CHUẨN GIẢ LẬP TC-GL 02:2026\n1 Phạm vi áp dụng\nTiêu chuẩn giả lập dùng cho bài kiểm thử.\n2 000 m đường giả lập không phải tiêu đề.\n5 Yêu cầu kỹ thuật' },
  { pageNumber: 3, text: '5.2 Bê tông giả lập\n5.2.1 Độ sụt của hỗn hợp bê tông giả lập\nĐộ sụt hỗn hợp bê tông giả lập lấy trong khoảng 10 cm đến 12 cm khi đổ bằng bơm.\nKiểm tra độ sụt tại hiện trường mỗi xe.' },
];

describe('AI-1: tách điều khoản, từ khóa, độ khớp, trích nguyên văn (hàm thuần)', () => {
  it('văn bản có "Điều N": tách theo điều, khoản; khoản kéo sang trang sau thành đoạn mới cùng số, đúng trang', () => {
    expect(detectSplitStyle(LEGAL_PAGES)).toBe('DIEU_KHOAN');
    const pieces = splitClauses(LEGAL_PAGES);
    expect(pieces.map((p) => [p.article, p.clause, p.pageNumber])).toEqual([
      [null, null, 1], ['1', null, 1], ['2', null, 1], ['2', '1', 1], ['2', '1', 2], ['2', '2', 2], ['3', null, 2],
    ]);
    expect(pieces[2]!.heading).toBe('Yêu cầu về lan can tạm');
    expect(pieces[3]!.text).toBe('1. Lan can tạm cao tối thiểu 1,1 m tính từ mặt sàn.');
    // Ghép lại các đoạn ra đúng chữ gốc (không thêm, không bớt chữ).
    expect(pieces.filter((p) => p.pageNumber === 1).map((p) => p.text).join('\n')).toBe(LEGAL_PAGES[0]!.text);
  });

  it('tiêu chuẩn đánh số mục: "5.2.1 Độ sụt …" là mục; số liệu như "2 000 m" không phải tiêu đề', () => {
    expect(detectSplitStyle(SECTION_PAGES)).toBe('MUC_SO');
    const pieces = splitClauses(SECTION_PAGES);
    expect(pieces.map((p) => [p.article, p.pageNumber])).toEqual([[null, 1], ['1', 1], ['5', 1], ['5.2', 3], ['5.2.1', 3]]);
    expect(pieces[1]!.text).toContain('2 000 m đường giả lập');
    expect(pieces[4]!.heading).toBe('Độ sụt của hỗn hợp bê tông giả lập');
  });

  it('từ khóa bỏ dấu, bỏ từ không mang nghĩa, giữ số; ngưỡng số từ phải khớp', () => {
    expect(questionTerms('Độ sụt của bê tông bơm là bao nhiêu?')).toEqual(['do', 'sut', 'be', 'tong', 'bom']);
    expect(questionTerms('Lan can tạm cao 1,1 m theo quy định nào?')).toEqual(['lan', 'can', 'tam', 'cao', '1,1']);
    expect(questionTerms('là gì?')).toEqual([]);
    expect([1, 2, 3, 4, 5].map(minimumMatches)).toEqual([1, 2, 2, 3, 3]);
  });

  it('độ khớp theo từ nguyên vẹn (không khớp nửa từ), cụm liền nhau được cộng thêm', () => {
    const terms = questionTerms('độ sụt bê tông bơm');
    const text = foldVietnamese(SECTION_PAGES[1]!.text);
    const hit = scoreClause(terms, text);
    expect(hit.matched).toEqual(['do', 'sut', 'be', 'tong', 'bom']);
    expect(scoreClause(terms, foldVietnamese('Bê tông giả lập')).score).toBeLessThan(hit.score);
    // "bom" không khớp trong "bombay"; "tong" không khớp trong "tongue".
    expect(scoreClause(['bom', 'tong'], 'bombay tongue').matched).toEqual([]);
  });

  it('trích nguyên văn: đoạn ngắn giữ nguyên; đoạn dài lấy dòng khớp nhiều nhất và dòng kề, chữ là chữ gốc', () => {
    expect(verbatimExcerpt('Dòng ngắn.', ['dong'])).toBe('Dòng ngắn.');
    const long = [...Array.from({ length: 30 }, (_, i) => `Dòng đệm giả lập số ${i} cho đủ độ dài đoạn văn.`), 'Độ sụt hỗn hợp bê tông bơm giả lập 10 cm.', 'Dòng sau.'].join('\n');
    const excerpt = verbatimExcerpt(long, questionTerms('độ sụt bê tông bơm'), 200);
    expect(excerpt).toContain('Độ sụt hỗn hợp bê tông bơm giả lập 10 cm.\nDòng sau.');
    expect(excerpt.startsWith('… Dòng đệm giả lập số 29')).toBe(true);
    for (const line of excerpt.replace(/^… /, '').replace(/ …$/, '').split('\n')) expect(long.split('\n')).toContain(line);
  });

  it('nhãn vị trí: Điều, khoản, trang hoặc mục, trang', () => {
    expect(citationLabel('DIEU_KHOAN', '2', '1', 1)).toBe('Điều 2 khoản 1, trang 1');
    expect(citationLabel('DIEU_KHOAN', '3', null, 2)).toBe('Điều 3, trang 2');
    expect(citationLabel('MUC_SO', '5.2.1', null, 3)).toBe('mục 5.2.1, trang 3');
    expect(citationLabel('MUC_SO', null, null, 1)).toBe('trang 1');
  });

  it('PL-18: chức năng có trong sổ đăng ký AI; vết hỏi có trong bảng kê, xóa được theo người; người khai báo là vết giữ lại', () => {
    const fn = AI_FUNCTIONS.find((item) => item.ma === 'VAN_BAN_KY_THUAT_HOI_DAP');
    expect(fn?.luuVet).toMatch(/TechnicalStandardQuery/);
    expect(fn?.mucDich).toMatch(/không gọi mô hình ngôn ngữ/);
    expect(USER_REFERENCES_DELETED).toContain('TechnicalStandardQuery.userId');
    expect(USER_DOCUMENT_REFERENCES).toEqual(expect.arrayContaining(['TechnicalStandard.createdById', 'TechnicalStandard.updatedById']));
    expect(PERSONAL_DATA_INVENTORY.find((entry) => entry.ma === 'VAN_BAN_KY_THUAT_HOI_DAP')).toMatchObject({ khiXoa: 'XOA' });
  });
});

interface Excerpt { vanBanId: string; soHieu: string; dieu: string | null; khoan: string | null; trang: number; viTri: string; trichDan: string; hieuLuc: string }
interface Answer { cheDo: string; traLoi: string; doan: Excerpt[] }

describe.skipIf(!hasDatabase)('AI-1: kho Văn bản kỹ thuật, hỏi đáp tiêu chuẩn (PostgreSQL)', () => {
  let t: TestApp;
  let clerk: TestUser; // văn thư: KHO_HO_SO_SUA — khai báo văn bản
  let director: TestUser; // ban giám đốc: xem HAN_CHE
  let engineer: TestUser; // kỹ thuật hiện trường: xem kho công ty, không xem HAN_CHE
  let foreman: TestUser; // đội trưởng: xem kho, không có KHO_HO_SO_SUA
  let outsider: TestUser; // tài khoản ngoài
  let folderId: string;
  const tag = uniq('ai1');

  const pdf = (label: string) => Buffer.from(`%PDF-1.4\n${label}-${randomUUID()}\n%%EOF`);
  const addPages = async (documentId: string, pages: { pageNumber: number; text: string }[]) => {
    const version = await t.prisma.projectDocumentVersion.findFirstOrThrow({ where: { documentId }, orderBy: { versionNumber: 'desc' } });
    const file = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id } });
    await t.prisma.fileTextPage.createMany({ data: pages.map((p) => ({ attachmentId: file.id, pageNumber: p.pageNumber, text: p.text, textFolded: foldVietnamese(p.text) })) });
  };
  const put = async (fileName: string, pages: { pageNumber: number; text: string }[] = [], doMat = 'BINH_THUONG') => {
    const res = await api(t.app, director).upload('/kho-ho-so/tai-lieu', pdf(fileName), fileName, { thuMucId: folderId, ten: fileName, doMat });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    if (pages.length) await addPages(res.body.id as string, pages);
    return res.body.id as string;
  };
  const register = (user: TestUser, body: Record<string, unknown>) => api(t.app, user).post('/van-ban-ky-thuat', { loai: 'QCVN', ...body });
  const ask = async (user: TestUser, cauHoi: string, extra: Record<string, unknown> = {}) => {
    const res = await api(t.app, user).post('/van-ban-ky-thuat/hoi-dap', { cauHoi, ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as Answer;
  };

  beforeAll(async () => {
    t = await createTestApp();
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: null }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Văn bản kỹ thuật giả lập ${tag}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    folderId = folder.body.id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('khai báo văn bản: tách điều khoản ngay khi tệp đã có chữ; mục lục có điều, khoản, trang; trùng thì từ chối; người không có quyền sửa kho không khai báo được', async () => {
    const docId = await put(`qc-gl-01-${tag}.pdf`, LEGAL_PAGES);
    const denied = await register(foreman, { taiLieuId: docId, soHieu: `QC-GL 01:2026 ${tag}`, ten: 'Quy chuẩn giả lập lan can tạm' });
    expect(denied.status).toBe(403);
    const badValidity = await register(clerk, { taiLieuId: docId, soHieu: `QC-GL 01:2026 ${tag}`, ten: 'Quy chuẩn giả lập', hieuLuc: 'BI_THAY_THE' });
    expect(badValidity.status).toBe(400);
    expect(JSON.stringify(badValidity.body)).toMatch(/văn bản thay thế/);

    const created = await register(clerk, { taiLieuId: docId, soHieu: `QC-GL 01:2026 ${tag}`, ten: 'Quy chuẩn giả lập lan can tạm', nam: 2026 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ hieuLuc: 'CON_HIEU_LUC', hieuLucNhan: 'Còn hiệu lực', cachTach: 'DIEU_KHOAN', soDoan: 7, thongBao: null, loaiNhan: 'Quy chuẩn kỹ thuật quốc gia' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'TechnicalStandard', entityId: created.body.id, action: 'KHAI_BAO_VAN_BAN_KY_THUAT' } })).toBe(1);

    const detail = await api(t.app, engineer).get(`/van-ban-ky-thuat/${created.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.mucLuc.map((row: { viTri: string }) => row.viTri)).toEqual([
      'trang 1', 'Điều 1, trang 1', 'Điều 2, trang 1', 'Điều 2 khoản 1, trang 1', 'Điều 2 khoản 2, trang 2', 'Điều 3, trang 2',
    ]);
    const again = await register(clerk, { taiLieuId: docId, soHieu: 'khác', ten: 'khác' });
    expect(again.status).toBe(409);
  });

  it('hỏi đáp: chỉ trích nguyên văn, kèm số hiệu, điều, khoản, trang; không có thì nói chưa có văn bản; ghi vết câu hỏi và đoạn đã trích', async () => {
    const answer = await ask(engineer, 'Lan can tạm cao tối thiểu bao nhiêu mét?');
    expect(answer.cheDo).toBe('TRICH_NGUYEN_VAN');
    const top = answer.doan[0]!;
    expect(top).toMatchObject({ soHieu: `QC-GL 01:2026 ${tag}`, dieu: '2', khoan: '1', trang: 1, viTri: 'Điều 2 khoản 1, trang 1', hieuLuc: 'CON_HIEU_LUC' });
    expect(LEGAL_PAGES[0]!.text).toContain(top.trichDan);

    const none = await ask(engineer, 'Cường độ thép neo giả lập chịu kéo của dầm cầu treo dây văng');
    expect(none).toMatchObject({ traLoi: NO_DOCUMENT_ANSWER, doan: [] });

    const logs = await t.prisma.technicalStandardQuery.findMany({ where: { userId: engineer.id }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => [l.resultCount > 0, l.provider, l.includeExpired])).toEqual([[true, 'TRICH_NGUYEN_VAN', false], [false, 'TRICH_NGUYEN_VAN', false]]);
    expect(logs[0]!.cited).toEqual(expect.arrayContaining([expect.objectContaining({ soHieu: `QC-GL 01:2026 ${tag}`, dieu: '2', khoan: '1', trang: 1 })]));
  });

  it('hiệu lực: văn bản bị thay thế không được trích, trừ khi người hỏi chọn gồm văn bản hết hiệu lực (có cảnh báo)', async () => {
    const docId = await put(`tc-gl-02-${tag}.pdf`, SECTION_PAGES);
    const created = await register(clerk, { taiLieuId: docId, soHieu: `TC-GL 02:2026 ${tag}`, ten: 'Tiêu chuẩn giả lập bê tông', loai: 'TCVN' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ cachTach: 'MUC_SO', soDoan: 5 });
    const question = 'Độ sụt bê tông bơm giả lập';
    expect((await ask(engineer, question)).doan[0]).toMatchObject({ soHieu: `TC-GL 02:2026 ${tag}`, dieu: '5.2.1', trang: 3, viTri: 'mục 5.2.1, trang 3' });

    const replaced = await api(t.app, clerk).patch(`/van-ban-ky-thuat/${created.body.id}`, { hieuLuc: 'BI_THAY_THE', thayBoi: 'TC-GL 02:2027' });
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(200);
    expect(replaced.body).toMatchObject({ hieuLuc: 'BI_THAY_THE', thayBoi: 'TC-GL 02:2027' });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'TechnicalStandard', entityId: created.body.id, action: 'SUA_VAN_BAN_KY_THUAT' } })).toBe(1);

    expect(await ask(engineer, question)).toMatchObject({ traLoi: NO_DOCUMENT_ANSWER, doan: [] });
    const withExpired = await ask(engineer, question, { gomHetHieuLuc: true });
    expect(withExpired.doan[0]).toMatchObject({ soHieu: `TC-GL 02:2026 ${tag}`, hieuLuc: 'BI_THAY_THE' });
    expect(withExpired.traLoi).toMatch(/BỊ THAY THẾ/);
    const list = await api(t.app, engineer).get('/van-ban-ky-thuat?hieuLuc=BI_THAY_THE');
    expect((list.body as { id: string }[]).map((row) => row.id)).toContain(created.body.id);
  });

  it('quyền xem theo kho hồ sơ: văn bản HAN_CHE chỉ người xem được mới được trích; tài khoản ngoài không dùng được', async () => {
    const docId = await put(`qc-gl-03-${tag}.pdf`, [{ pageNumber: 1, text: `Điều 1. Giàn giáo giả lập ${tag}\n1. Giàn giáo giả lập neo vào công trình mỗi 4 m chiều cao.` }], 'HAN_CHE');
    const created = await register(director, { taiLieuId: docId, soHieu: `QC-GL 03:2026 ${tag}`, ten: 'Quy chuẩn giả lập giàn giáo' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const question = 'Giàn giáo giả lập neo';
    expect((await ask(director, question)).doan[0]).toMatchObject({ soHieu: `QC-GL 03:2026 ${tag}`, dieu: '1', khoan: '1' });
    expect(await ask(engineer, question)).toMatchObject({ traLoi: NO_DOCUMENT_ANSWER, doan: [] });
    expect((await api(t.app, engineer).get(`/van-ban-ky-thuat/${created.body.id}`)).status).toBe(404);
    expect(((await api(t.app, engineer).get('/van-ban-ky-thuat')).body as { id: string }[]).map((r) => r.id)).not.toContain(created.body.id);
    expect((await api(t.app, outsider).post('/van-ban-ky-thuat/hoi-dap', { cauHoi: question })).status).toBe(403);
    expect((await api(t.app, outsider).get('/van-ban-ky-thuat')).status).toBe(403);
  });

  it('tệp chưa trích chữ: khai báo được nhưng chưa tách, báo lý do; trích chữ xong bấm tách lại thì có điều khoản', async () => {
    const docId = await put(`qc-gl-04-${tag}.pdf`);
    const created = await register(clerk, { taiLieuId: docId, soHieu: `QC-GL 04:2026 ${tag}`, ten: 'Quy chuẩn giả lập chưa có chữ' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ soDoan: 0, phienBanDaTachId: null });
    expect(created.body.thongBao).toMatch(/chưa trích chữ xong/);
    await addPages(docId, [{ pageNumber: 2, text: `Điều 5. Mái che giả lập ${tag}\nMái che giả lập lợp tôn dày giả lập.` }]);
    const split = await api(t.app, clerk).post(`/van-ban-ky-thuat/${created.body.id}/tach`, {});
    expect(split.status, JSON.stringify(split.body)).toBe(200);
    expect(split.body).toMatchObject({ soDoan: 1, thongBao: null });
    expect(split.body.phienBanDaTachId).toBeTruthy();
    expect((await ask(engineer, 'Mái che giả lập lợp tôn')).doan[0]).toMatchObject({ dieu: '5', trang: 2 });
  });
});

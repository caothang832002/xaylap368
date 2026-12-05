// M28-6 (docs/61 mục 7 số 13, 16; TC-PL-015, TC-PL-016; PL-17, PL-18 — CHUA-DOI-CHIEU): trích chữ và nhận dạng chữ cho kho hồ sơ — máy chủ.
// Số 13: PDF có lớp chữ không gọi OCR; ảnh quét gọi OCR; dịch vụ OCR trống thì không lỗi; trích số – ngày – trích yếu ra bản nháp có độ tin cậy,
// KHÔNG tự ghi vào trường chính thức khi chưa kiểm; `external` luôn false. Số 16: ba chức năng AI mới có trong sổ đăng ký.
// Dữ liệu đều là giả lập (data/gia-lap/m28-van-ban-kho-mau.json, tệp dựng ngay trong bài).
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { SimulatedDocumentReader, type DocumentFile, type DocumentReader } from '../../app/server/src/ai/document-reader.js';
import { defaultDocTypes } from '../../app/server/src/doc-store/config.js';
import {
  acceptedTrichChu,
  DEFAULT_TRICH_CHU_CONFIG,
  inBigJobWindow,
  nextBigJobStart,
} from '../../app/server/src/doc-store/text-extract/config.js';
import { extractByOcr, extractDocxText, extractExcelText, extractPdfTextLayer, foldVietnamese, methodForFile } from '../../app/server/src/doc-store/text-extract/extractors.js';
import { extractDocumentInfo } from '../../app/server/src/doc-store/text-extract/info-extract.js';
import { enqueueExtraction, extractFile, OCR_NOT_CONFIGURED, overrideStoreOcr, runExtractionQueue } from '../../app/server/src/doc-store/text-extract/service.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const SAMPLE = JSON.parse(readFileSync(new URL('../../data/gia-lap/m28-van-ban-kho-mau.json', import.meta.url), 'utf8')) as { quyetDinh: string[] };

const esc = (text: string) => text.replace(/[\\()]/g, (c) => `\\${c}`);

/** PDF tối thiểu một trang (chữ ASCII, phông Helvetica). Không có dòng chữ → trang trắng như bản quét. */
function pdfOf(lines: string[], marker = uniq('pdf')): Buffer {
  const stream = lines.length ? `BT /F1 12 Tf 50 750 Td 16 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET` : '';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = `%PDF-1.4\n%${marker}\n`;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

async function docxOf(lines: string[]): Promise<Buffer> {
  const para = (l: string) => `<w:p><w:r><w:t xml:space="preserve">${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map(para).join('')}</w:body></w:document>`);
  return Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }));
}

const png = (marker: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(marker)]);

function fakeReader(calls: DocumentFile[], blocks: { text: string; confidence: number }[], external = false): DocumentReader {
  return {
    code: 'doc-gia-lap-kho',
    name: 'Bộ đọc giả lập của bài kiểm thử kho',
    external,
    async readImage(file) {
      calls.push(file);
      return { text: blocks.map((b) => b.text).join('\n'), blocks: blocks.map((b) => ({ page: 1, text: b.text, confidence: b.confidence, box: null })) };
    },
  };
}

describe('M28-6: trích chữ — hàm thuần', () => {
  it('chữ thường, bỏ dấu tiếng Việt (đ → d) cho cột tìm không dấu; cách trích theo đuôi tệp', () => {
    expect(foldVietnamese('Biên bản nghiệm thu CỌC KHOAN NHỒI — Đường Đỗ')).toBe('bien ban nghiem thu coc khoan nhoi — duong do');
    expect(methodForFile('A.PDF')).toBe('LOP_CHU_PDF');
    expect(methodForFile('hop-dong.docx')).toBe('WORD');
    expect(methodForFile('bang.xlsx')).toBe('EXCEL');
    expect(methodForFile('anh.JPG')).toBe('OCR');
    for (const name of ['cu.doc', 'cu.xls', 'ban-ve.dwg', 'goi.zip', 'goi.rar', 'ghi-chu.txt']) expect(methodForFile(name)).toBeNull();
  });

  it('PDF có lớp chữ: lấy được chữ từng trang; PDF trắng (bản quét) cho trang rỗng', async () => {
    const withText = await extractPdfTextLayer(pdfOf(['BIEN BAN NGHIEM THU COC T3', 'So: 12/BB-NT']));
    expect(withText).toHaveLength(1);
    expect(withText[0]!.text).toContain('BIEN BAN NGHIEM THU COC T3');
    expect(withText[0]!.text).toContain('12/BB-NT');
    const blank = await extractPdfTextLayer(pdfOf([]));
    expect(blank[0]!.text).toBe('');
  });

  it('Word .docx: đọc chữ, giữ dấu tiếng Việt và ký tự đặc biệt; Excel: mỗi trang tính là một trang', async () => {
    const docx = await extractDocxText(await docxOf(['Biên bản nghiệm thu cọc & trụ T3', 'Số: 01/BB-NT']));
    expect(docx).toHaveLength(1);
    expect(docx[0]!.text).toBe('Biên bản nghiệm thu cọc & trụ T3\nSố: 01/BB-NT');
    await expect(extractDocxText(Buffer.from('PK\u0003\u0004 hong'))).rejects.toThrow();
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Khối lượng').addRow(['Hạng mục', 'Trụ T3', 120]);
    wb.addWorksheet('Ghi chú').addRow(['Cọc khoan nhồi']);
    const xlsx = await extractExcelText(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(xlsx.map((p) => p.text)).toEqual(['Hạng mục | Trụ T3 | 120', 'Cọc khoan nhồi']);
  });

  it('OCR: bộ giả lập đọc tệp text/plain; chỉ giữ trang trong giới hạn; độ tin cậy trung bình theo trang', async () => {
    const out = await extractByOcr(SimulatedDocumentReader, { fileName: 'quet.txt', mimeType: 'text/plain', content: Buffer.from('[60%] Dòng mờ\nDòng rõ') }, 200);
    expect(out.pages).toHaveLength(1);
    expect(out.pages[0]!.text).toBe('Dòng mờ\nDòng rõ');
    expect(out.pages[0]!.confidence).toBe(7750); // (6000 + 9500) / 2
    const two = await extractByOcr(
      { ...SimulatedDocumentReader, async readImage() { return { text: '', blocks: [1, 2, 3].map((page) => ({ page, text: `trang ${page}`, confidence: 9000, box: null })) }; } },
      { fileName: 'a.pdf', mimeType: 'application/pdf', content: Buffer.alloc(1) },
      2,
    );
    expect(two.pages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(two.skippedPages).toBe(1);
  });

  it('docs/61 mục 4.7: PDF có lớp chữ không gọi OCR; PDF quét và ảnh gọi OCR; OCR trống → bỏ qua OCR, không lỗi', async () => {
    const config = DEFAULT_TRICH_CHU_CONFIG;
    const now = new Date('2026-12-05T10:00:00Z');
    const calls: DocumentFile[] = [];
    const reader = fakeReader(calls, [{ text: 'Chữ quét', confidence: 9100 }]);
    const layer = await extractFile({ fileName: 'a.pdf', content: pdfOf(['VAN BAN CO LOP CHU GIA LAP SO MOT HAI BA']) }, { config, reader, now });
    expect(layer).toMatchObject({ method: 'LOP_CHU_PDF', usedOcr: false });
    expect(calls).toHaveLength(0);
    const scan = await extractFile({ fileName: 'b.pdf', content: pdfOf([]) }, { config, reader, now });
    expect(scan).toMatchObject({ method: 'OCR', usedOcr: true, providerCode: 'doc-gia-lap-kho' });
    expect(scan.pages[0]!.text).toBe('Chữ quét');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.mimeType).toBe('application/pdf');
    const image = await extractFile({ fileName: 'c.png', content: png('x') }, { config, reader, now });
    expect(image.usedOcr).toBe(true);
    expect(calls[1]!.mimeType).toBe('image/png');
    const none = await extractFile({ fileName: 'd.pdf', content: pdfOf([]) }, { config, reader: null, now });
    expect(none).toMatchObject({ pages: [], usedOcr: false, note: OCR_NOT_CONFIGURED });
    const noneImage = await extractFile({ fileName: 'e.jpg', content: png('x') }, { config, reader: null, now });
    expect(noneImage).toMatchObject({ pages: [], note: OCR_NOT_CONFIGURED });
  });

  it('khung giờ chạy việc lớn (giờ Việt Nam, vắt qua nửa đêm): 19:00–06:00; tệp từ ngưỡng số trang chờ đến khung giờ', async () => {
    const window = { tu: '19:00', den: '06:00' };
    expect(inBigJobWindow(new Date('2026-12-05T12:30:00Z'), window)).toBe(true); // 19:30 VN
    expect(inBigJobWindow(new Date('2026-12-05T22:59:00Z'), window)).toBe(true); // 05:59 VN
    expect(inBigJobWindow(new Date('2026-12-05T23:00:00Z'), window)).toBe(false); // 06:00 VN
    expect(inBigJobWindow(new Date('2026-12-05T05:00:00Z'), window)).toBe(false); // 12:00 VN
    expect(nextBigJobStart(new Date('2026-12-05T05:00:00Z'), window).toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(inBigJobWindow(new Date('2026-12-05T05:00:00Z'), { tu: '08:00', den: '17:00' })).toBe(true);
    const config = { ...DEFAULT_TRICH_CHU_CONFIG, soTrangLon: 1 };
    const noon = new Date('2026-12-05T05:00:00Z');
    const deferred = await extractFile({ fileName: 'lon.pdf', content: pdfOf(['VAN BAN LON GIA LAP CO NHIEU CHU']) }, { config, reader: null, now: noon });
    expect(deferred.deferUntil?.toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(deferred.pages).toHaveLength(0);
    const night = await extractFile({ fileName: 'lon.pdf', content: pdfOf(['VAN BAN LON GIA LAP CO NHIEU CHU']) }, { config, reader: null, now: new Date('2026-12-05T13:00:00Z') });
    expect(night.deferUntil).toBeUndefined();
    expect(night.pages).toHaveLength(1);
  });

  it('cấu hình trichChu: nhận mặc định; từ chối biểu thức hỏng, mẫu ngày thiếu nhóm đặt tên, khung giờ trùng nhau, trường lạ', () => {
    expect(() => acceptedTrichChu(DEFAULT_TRICH_CHU_CONFIG)).not.toThrow();
    const bad = (patch: object) => () => acceptedTrichChu({ ...DEFAULT_TRICH_CHU_CONFIG, ...patch });
    expect(bad({ mau: { ...DEFAULT_TRICH_CHU_CONFIG.mau, so: ['(chua-dong'] } })).toThrow();
    expect(bad({ mau: { ...DEFAULT_TRICH_CHU_CONFIG.mau, ngay: ['\\d+/\\d+/\\d+'] } })).toThrow();
    expect(bad({ gioChayLon: { tu: '19:00', den: '19:00' } })).toThrow();
    expect(bad({ truongLa: 1 })).toThrow();
    expect(bad({ gioChayLon: { tu: '25:00', den: '06:00' } })).toThrow();
  });
});

describe('M28-6: trích số – ngày – trích yếu thành bản nháp (TC-PL-015)', () => {
  const types = defaultDocTypes();
  const page = (lines: string[], confidence?: number) => ({
    pageNumber: 1,
    text: lines.join('\n'),
    confidence: confidence ?? null,
    blocks: confidence === undefined ? null : lines.map((text) => ({ text, confidence, box: null })),
  });

  it('quyết định mẫu: số, ký hiệu, ngày, trích yếu, nơi ban hành, người ký, loại đoán — mỗi trường có câu gốc và độ tin cậy', () => {
    const draft = extractDocumentInfo(page(SAMPLE.quyetDinh), DEFAULT_TRICH_CHU_CONFIG, types);
    expect(draft.truong.soVanBan).toMatchObject({ giaTri: '125/QĐ-XL368', doTinCay: 10_000, cauGoc: 'Số: 125/QĐ-XL368' });
    expect(draft.truong.kyHieu?.giaTri).toBe('QĐ-XL368');
    expect(draft.truong.ngayVanBan).toMatchObject({ giaTri: '2026-12-05', cauGoc: 'Hà Nội, ngày 5 tháng 12 năm 2026' });
    expect(draft.truong.trichYeu?.giaTri).toBe('Phê duyệt biện pháp thi công cọc khoan nhồi trụ T3');
    expect(draft.truong.trichYeu?.doTinCay).toBe(9000);
    expect(draft.truong.noiBanHanh?.giaTri).toBe('CÔNG TY CỔ PHẦN XÂY LẮP 368 GIẢ LẬP');
    expect(draft.truong.nguoiKy).toMatchObject({ giaTri: 'Nguyễn Văn Giả', doTinCay: 6000 });
    expect(draft.loaiDoan?.giaTri).toBe('QUYET_DINH');
  });

  it('độ tin cậy = độ tin cậy dòng OCR × hệ số quy tắc; ngày sai (31/02) bị bỏ; thiếu thông tin thì để trống, không bịa', () => {
    const draft = extractDocumentInfo(page(SAMPLE.quyetDinh, 8000), DEFAULT_TRICH_CHU_CONFIG, types);
    expect(draft.truong.soVanBan?.doTinCay).toBe(8000);
    expect(draft.truong.trichYeu?.doTinCay).toBe(7200);
    expect(draft.truong.nguoiKy?.doTinCay).toBe(4800);
    expect(draft.loaiDoan!.doTinCay).toBeLessThanOrEqual(4800);
    const odd = extractDocumentInfo(page(['Ngày 31 tháng 2 năm 2026', 'Một dòng chữ bất kỳ không có số hiệu']), DEFAULT_TRICH_CHU_CONFIG, types);
    expect(odd.truong).toEqual({});
    expect(odd.loaiDoan).toBeNull();
    const numeric = extractDocumentInfo(page(['Số 45', '12/11/2026']), DEFAULT_TRICH_CHU_CONFIG, types);
    expect(numeric.truong.soVanBan?.giaTri).toBe('45');
    expect(numeric.truong.kyHieu).toBeUndefined();
    expect(numeric.truong.ngayVanBan?.giaTri).toBe('2026-11-12');
  });

  it('từ khóa loại hồ sơ khớp nguyên từ: "qđ" không dính vào từ khác', () => {
    const draft = extractDocumentInfo(page(['Bảng chữ quá dài qđx khác pl nq']), DEFAULT_TRICH_CHU_CONFIG, [{ ma: 'QUYET_DINH', tuKhoa: ['qđ'] }]);
    expect(draft.loaiDoan).toBeNull();
    expect(extractDocumentInfo(page(['Ghi chú qđ này']), DEFAULT_TRICH_CHU_CONFIG, [{ ma: 'QUYET_DINH', tuKhoa: ['qđ'] }]).loaiDoan?.giaTri).toBe('QUYET_DINH');
  });
});

describe('M28-6: sổ đăng ký chức năng AI (docs/61 mục 7 số 16, PL-18)', () => {
  it('ba chức năng mới có trong danh mục, đủ mô tả đầu vào, người quyết định, lưu vết; tài liệu kho không gửi ra ngoài', () => {
    for (const ma of ['KHO_HO_SO_NHAN_DANG_CHU', 'KHO_HO_SO_TRICH_THONG_TIN', 'KHO_HO_SO_TIM_BANG_LOI']) {
      const fn = AI_FUNCTIONS.find((f) => f.ma === ma);
      expect(fn, ma).toBeDefined();
      expect(fn!.phanHe).toBe('M28 — Kho hồ sơ');
      expect(fn!.duLieuDauVao.length).toBeGreaterThan(20);
      expect(fn!.nguoiQuyetDinh.length).toBeGreaterThan(20);
      expect(fn!.luuVet.length).toBeGreaterThan(20);
    }
    expect(new Set(AI_FUNCTIONS.map((f) => f.ma)).size).toBe(AI_FUNCTIONS.length);
  });
});

describe.skipIf(!hasDatabase)('M28-6: hàng đợi trích chữ với kho hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let clerk: TestUser;
  let admin: TestUser;
  let outsider: TestUser;
  let projectId: string;
  let folder: string;
  let restoreReader: (() => void) | undefined;

  const upload = async (bytes: Buffer, fileName: string, extra: Record<string, string> = {}) => {
    const res = await api(t.app, clerk).upload('/kho-ho-so/tai-lieu', bytes, fileName, { thuMucId: folder, ten: fileName, ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const attachment = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: res.body.phienBan[0].id } });
    return { id: res.body.id as string, attachmentId: attachment.id };
  };
  const run = async (attachmentIds: string[], now = new Date()) => {
    for (const id of attachmentIds) await enqueueExtraction(t.prisma, id, clerk.id);
    return runExtractionQueue(t.prisma, now, 10, attachmentIds);
  };
  const documentOf = (id: string) => t.prisma.projectDocument.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    t = await createTestApp();
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    // Vai trò gắn một dự án riêng của bài (không gắn toàn công ty, để không lẫn vào bài khác chạy song song trên cùng cơ sở dữ liệu).
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-6' });
    expect(project.status).toBe(201);
    projectId = project.body.id as string;
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const res = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Kho giả lập trích chữ ${uniq('m28-6')}` });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    folder = res.body.id as string;
  });

  afterAll(async () => {
    restoreReader?.();
    await t?.close();
  });

  it('docs/61 mục 7 số 13: PDF có lớp chữ không gọi OCR; chữ lưu theo trang, tìm được không dấu bằng cột tìm kiếm; tài liệu XONG', async () => {
    const calls: DocumentFile[] = [];
    restoreReader = overrideStoreOcr(fakeReader(calls, [{ text: 'khong dung toi', confidence: 9000 }]));
    const doc = await upload(pdfOf(['BIEN BAN NGHIEM THU COC KHOAN NHOI T3 GIA LAP', 'Ngay 5 thang 12 nam 2026']), 'bien-ban-t3.pdf');
    expect((await documentOf(doc.id)).textStatus).toBe('CHUA');
    const summary = await run([doc.attachmentId]);
    expect(summary).toMatchObject({ processed: 1, done: 1, failed: 0 });
    expect(calls).toHaveLength(0);
    const after = await documentOf(doc.id);
    expect(after.textStatus).toBe('XONG');
    const job = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: doc.attachmentId } });
    expect(job).toMatchObject({ status: 'XONG', method: 'LOP_CHU_PDF', external: false, attempts: 1 });
    const pages = await t.prisma.fileTextPage.findMany({ where: { attachmentId: doc.attachmentId } });
    expect(pages).toHaveLength(1);
    expect(pages[0]!.text).toContain('NGHIEM THU COC KHOAN NHOI');
    // Cột tìm kiếm sinh tự động từ chữ đã bỏ dấu: gõ có dấu hay không dấu (sau khi bỏ dấu) đều ra.
    const hit = async (query: string) =>
      t.prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "FileTextPage" WHERE "attachmentId" = ${doc.attachmentId}::uuid AND "searchVector" @@ plainto_tsquery('simple', ${foldVietnamese(query)})`;
    expect(await hit('nghiệm thu cọc')).toHaveLength(1);
    expect(await hit('NGHIEM THU coc')).toHaveLength(1);
    expect(await hit('nghiem thu cau')).toHaveLength(0);
    // Chạy lại không đổi trang (thay thế, không nhân đôi).
    await run([doc.attachmentId]);
    expect(await t.prisma.fileTextPage.count({ where: { attachmentId: doc.attachmentId } })).toBe(1);
  });

  it('docs/61 mục 7 số 13: ảnh quét gọi OCR, lưu độ tin cậy, khối chữ có tọa độ; ghi AiProposal KHO_HO_SO_NHAN_DANG_CHU với external=false', async () => {
    const calls: DocumentFile[] = [];
    restoreReader?.();
    restoreReader = overrideStoreOcr(fakeReader(calls, [{ text: 'BIEN BAN HOP GIA LAP', confidence: 9000 }, { text: 'Noi dung mo', confidence: 6000 }]));
    const doc = await upload(png(uniq('anh')), 'ban-quet.png');
    expect(await run([doc.attachmentId])).toMatchObject({ done: 1 });
    expect(calls).toHaveLength(1);
    const page = await t.prisma.fileTextPage.findFirstOrThrow({ where: { attachmentId: doc.attachmentId } });
    expect(page.text).toBe('BIEN BAN HOP GIA LAP\nNoi dung mo');
    expect(page.confidence).toBe(7500);
    expect(Array.isArray(page.blocks)).toBe(true);
    const job = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: doc.attachmentId } });
    expect(job).toMatchObject({ method: 'OCR', providerCode: 'doc-gia-lap-kho', external: false });
    const proposals = await t.prisma.aiProposal.findMany({ where: { feature: 'KHO_HO_SO_NHAN_DANG_CHU', output: { path: ['attachmentId'], equals: doc.attachmentId } } });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ external: false, projectId: null, providerCode: 'doc-gia-lap-kho' });
    expect((await documentOf(doc.id)).textStatus).toBe('XONG');
    // Bảng việc không cho phép external = true (ràng buộc cơ sở dữ liệu, TC-PL-016).
    await expect(t.prisma.textExtractionJob.update({ where: { id: job.id }, data: { external: true } })).rejects.toThrow();
  });

  it('docs/61 mục 7 số 13: dịch vụ OCR chưa cấu hình → không lỗi, "chưa nhận dạng chữ", tài liệu vẫn lưu và chạy lại được khi đã cấu hình', async () => {
    restoreReader?.();
    restoreReader = overrideStoreOcr(null);
    const doc = await upload(pdfOf([]), 'ban-quet-chua-ocr.pdf');
    expect(await run([doc.attachmentId])).toMatchObject({ done: 1, failed: 0 });
    const job = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: doc.attachmentId } });
    expect(job).toMatchObject({ status: 'XONG', error: OCR_NOT_CONFIGURED });
    expect(await t.prisma.fileTextPage.count({ where: { attachmentId: doc.attachmentId } })).toBe(0);
    expect((await documentOf(doc.id)).textStatus).toBe('CHUA');
    const status = await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${doc.id}/chu`);
    expect(status.status).toBe(200);
    expect(status.body.nhanDangChu).toMatchObject({ sanSang: false });
    expect(status.body.nhanDangChu.lyDo).toBe(OCR_NOT_CONFIGURED);
    // Cấu hình xong rồi xếp lại.
    restoreReader();
    restoreReader = overrideStoreOcr(fakeReader([], [{ text: 'Chu sau khi cau hinh', confidence: 9000 }]));
    const again = await api(t.app, clerk).post(`/kho-ho-so/tai-lieu/${doc.id}/chu/chay-lai`);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body.moiTao).toBe(true);
    await runExtractionQueue(t.prisma, new Date(), 10, [doc.attachmentId]);
    expect((await documentOf(doc.id)).textStatus).toBe('XONG');
    expect((await t.prisma.fileTextPage.findFirstOrThrow({ where: { attachmentId: doc.attachmentId } })).text).toBe('Chu sau khi cau hinh');
  });

  it('TC-PL-016: bộ đọc khai là dịch vụ NGOÀI không bao giờ được dùng cho kho; không gọi, không lỗi; external luôn false', async () => {
    const calls: DocumentFile[] = [];
    restoreReader?.();
    restoreReader = overrideStoreOcr(fakeReader(calls, [{ text: 'khong duoc gui', confidence: 9000 }], true));
    const doc = await upload(png(uniq('ngoai')), 'ban-quet-ngoai.png');
    expect(await run([doc.attachmentId])).toMatchObject({ done: 1 });
    expect(calls).toHaveLength(0);
    const job = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: doc.attachmentId } });
    expect(job).toMatchObject({ external: false, error: OCR_NOT_CONFIGURED });
  });

  it('docs/61 mục 7 số 13 (TC-PL-015): bản nháp số – ngày – trích yếu có độ tin cậy và câu gốc, KHÔNG tự ghi vào tài liệu; người kiểm ghi reviewed; người không xem được thấy 404', async () => {
    restoreReader?.();
    restoreReader = overrideStoreOcr(null);
    const doc = await upload(await docxOf(SAMPLE.quyetDinh), 'quyet-dinh-125.docx');
    expect(await run([doc.attachmentId])).toMatchObject({ done: 1 });
    const before = await documentOf(doc.id);
    expect(before).toMatchObject({ textStatus: 'XONG', documentNumber: null, documentDate: null, summary: null, issuedBy: null, signerName: null });
    const view = await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${doc.id}/chu`);
    expect(view.status).toBe(200);
    const draft = view.body.banNhap;
    expect(draft.goiRaNgoai).toBe(false);
    expect(draft.nhaCungCap).toBe('MAU_QUY_TAC');
    expect(draft.deXuat.truong.soVanBan).toMatchObject({ giaTri: '125/QĐ-XL368', doTinCay: 10_000 });
    expect(draft.deXuat.truong.ngayVanBan.giaTri).toBe('2026-12-05');
    expect(draft.deXuat.truong.trichYeu.giaTri).toContain('cọc khoan nhồi trụ T3');
    expect(draft.deXuat.loaiDoan.giaTri).toBe('QUYET_DINH');
    expect(draft.nguoiKiem).toBeNull();
    const proposal = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: draft.id } });
    expect(proposal).toMatchObject({ feature: 'KHO_HO_SO_TRICH_THONG_TIN', external: false, projectId: null, reviewed: null });
    // Người kiểm sửa từng trường.
    const reviewed = await api(t.app, clerk).put(`/kho-ho-so/tai-lieu/${doc.id}/chu/ban-nhap/${draft.id}/kiem`, {
      truong: { soVanBan: { giaTri: '125/QĐ-XL368', chapNhan: true }, trichYeu: { giaTri: 'Phê duyệt biện pháp thi công cọc T3', chapNhan: false } },
    });
    expect(reviewed.status, JSON.stringify(reviewed.body)).toBe(200);
    const saved = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: draft.id } });
    expect(saved.reviewedById).toBe(clerk.id);
    expect(saved.reviewedAt).not.toBeNull();
    expect((saved.reviewed as { truong: Record<string, { chapNhan: boolean }> }).truong.trichYeu!.chapNhan).toBe(false);
    // Tài liệu vẫn chưa được điền.
    expect(await documentOf(doc.id)).toMatchObject({ documentNumber: null, summary: null });
    expect((await api(t.app, clerk).put(`/kho-ho-so/tai-lieu/${doc.id}/chu/ban-nhap/${draft.id}/kiem`, { truong: {} })).status).toBe(400);
    expect((await api(t.app, clerk).put(`/kho-ho-so/tai-lieu/${doc.id}/chu/ban-nhap/${draft.id}/kiem`, { truong: { khongCo: { giaTri: 'x', chapNhan: true } } })).status).toBe(400);
    // Chữ từng trang qua API.
    const pageRes = await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${doc.id}/chu/trang/1`);
    expect(pageRes.status).toBe(200);
    expect(pageRes.body.chu).toContain('Số: 125/QĐ-XL368');
    expect((await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${doc.id}/chu/trang/2`)).status).toBe(404);
  });

  it('quyền xem ba lớp: người không xem được tài liệu mật không thấy trạng thái, chữ, bản nháp (404); không có quyền sửa thì không kiểm, không chạy lại', async () => {
    restoreReader?.();
    restoreReader = overrideStoreOcr(null);
    const secret = await upload(await docxOf(['Văn bản mật giả lập', 'Số: 9/MAT']), 'tai-lieu-mat.docx', { doMat: 'MAT' });
    expect(await run([secret.attachmentId])).toMatchObject({ done: 1 });
    expect((await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${secret.id}/chu`)).status).toBe(200);
    for (const path of [`/kho-ho-so/tai-lieu/${secret.id}/chu`, `/kho-ho-so/tai-lieu/${secret.id}/chu/trang/1`]) {
      expect((await api(t.app, outsider).get(path)).status, path).toBe(404);
    }
    expect((await api(t.app, outsider).post(`/kho-ho-so/tai-lieu/${secret.id}/chu/chay-lai`)).status).toBe(404);
    expect((await api(t.app, undefined).get(`/kho-ho-so/tai-lieu/${secret.id}/chu`)).status).toBe(401);
    // Người xem được nhưng không có quyền sửa: kho công ty mở cho vai trò đọc.
    const reader = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    const open = await upload(await docxOf(['Văn bản thường giả lập']), 'tai-lieu-thuong.docx');
    expect(await run([open.attachmentId])).toMatchObject({ done: 1 });
    const proposalId = (await api(t.app, clerk).get(`/kho-ho-so/tai-lieu/${open.id}/chu`)).body.banNhap?.id as string | undefined;
    expect((await api(t.app, reader).get(`/kho-ho-so/tai-lieu/${open.id}/chu`)).status).toBe(200);
    expect((await api(t.app, reader).post(`/kho-ho-so/tai-lieu/${open.id}/chu/chay-lai`)).status).toBe(403);
    if (proposalId) expect((await api(t.app, reader).put(`/kho-ho-so/tai-lieu/${open.id}/chu/ban-nhap/${proposalId}/kiem`, { truong: { soVanBan: { giaTri: 'x', chapNhan: true } } })).status).toBe(403);
  });

  it('thử lại tối đa 3 lần rồi báo LOI; tài liệu LOI; lỗi không làm hỏng việc khác; tệp lớn chờ khung giờ rồi chạy không mất lần thử', async () => {
    restoreReader?.();
    restoreReader = overrideStoreOcr(null);
    const bad = await upload(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from(uniq('hong'))]), 'pdf-hong.pdf');
    const t0 = new Date('2026-12-05T10:00:00Z');
    expect(await run([bad.attachmentId], t0)).toMatchObject({ retried: 1, failed: 0 });
    let job = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: bad.attachmentId } });
    expect(job).toMatchObject({ status: 'CHO', attempts: 1 });
    expect(job.error).toBeTruthy();
    // Chưa tới giờ thử lại thì không chạy.
    expect(await runExtractionQueue(t.prisma, t0, 10, [bad.attachmentId])).toMatchObject({ processed: 0 });
    const t1 = new Date(t0.getTime() + 5 * 60_000);
    expect(await runExtractionQueue(t.prisma, t1, 10, [bad.attachmentId])).toMatchObject({ retried: 1 });
    const t2 = new Date(t1.getTime() + 5 * 60_000);
    expect(await runExtractionQueue(t.prisma, t2, 10, [bad.attachmentId])).toMatchObject({ failed: 1 });
    job = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: bad.attachmentId } });
    expect(job).toMatchObject({ status: 'LOI', attempts: 3 });
    expect((await documentOf(bad.id)).textStatus).toBe('LOI');
    expect(await runExtractionQueue(t.prisma, new Date(t2.getTime() + 3_600_000), 10, [bad.attachmentId])).toMatchObject({ processed: 0 });

    // Tệp lớn: ngoài khung giờ → hoãn, không tốn lần thử; trong khung giờ → chạy.
    const big = await upload(pdfOf(['TAI LIEU LON GIA LAP NHIEU CHU NHIEU CHU']), 'tai-lieu-lon.pdf');
    await api(t.app, admin).put('/cau-hinh/kho-ho-so/trich-chu', { ...DEFAULT_TRICH_CHU_CONFIG, soTrangLon: 1 });
    try {
      const noon = new Date('2026-12-05T05:00:00Z');
      expect(await run([big.attachmentId], noon)).toMatchObject({ deferred: 1, done: 0 });
      let bigJob = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: big.attachmentId } });
      expect(bigJob).toMatchObject({ status: 'CHO', attempts: 0 });
      expect(bigJob.runAfter?.toISOString()).toBe('2026-12-05T12:00:00.000Z');
      expect((await documentOf(big.id)).textStatus).toBe('CHUA');
      expect(await runExtractionQueue(t.prisma, noon, 10, [big.attachmentId])).toMatchObject({ processed: 0 });
      expect(await runExtractionQueue(t.prisma, new Date('2026-12-05T13:00:00Z'), 10, [big.attachmentId])).toMatchObject({ done: 1 });
      bigJob = await t.prisma.textExtractionJob.findFirstOrThrow({ where: { attachmentId: big.attachmentId } });
      expect(bigJob).toMatchObject({ status: 'XONG', attempts: 1 });
    } finally {
      await t.prisma.appSetting.deleteMany({ where: { key: 'khoHoSo.trichChu' } });
    }
  });

  it('tệp không trích được (DWG, nén, .doc) không có việc; tài liệu có việc dùng chung một dòng khi xếp hai lần; cấu hình trích chữ đọc ghi qua API cấu hình kho', async () => {
    const zip = new JSZip();
    zip.file('a.txt', 'gia lap');
    const doc = await upload(Buffer.from(await zip.generateAsync({ type: 'nodebuffer' })), 'goi-ho-so.zip');
    expect(await enqueueExtraction(t.prisma, doc.attachmentId)).toBeNull();
    const pdf = await upload(pdfOf(['HAI LAN XEP VIEC GIA LAP']), 'hai-lan.pdf');
    const first = await enqueueExtraction(t.prisma, pdf.attachmentId);
    const second = await enqueueExtraction(t.prisma, pdf.attachmentId);
    expect(first).toMatchObject({ created: true });
    expect(second).toEqual({ id: first!.id, created: false });
    await runExtractionQueue(t.prisma, new Date(), 10, [pdf.attachmentId]);
    const config = await api(t.app, clerk).get('/cau-hinh/kho-ho-so');
    expect(config.status).toBe(200);
    expect(config.body.trichChu.bat).toBe(true);
    expect(config.body.macDinh.trichChu.soTrangOcrToiDa).toBe(200);
    expect((await api(t.app, clerk).put('/cau-hinh/kho-ho-so/trich-chu', DEFAULT_TRICH_CHU_CONFIG)).status).toBe(403);
    const changed = await api(t.app, admin).put('/cau-hinh/kho-ho-so/trich-chu', { ...DEFAULT_TRICH_CHU_CONFIG, soTrangOcrToiDa: 50 });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect((await api(t.app, clerk).get('/cau-hinh/kho-ho-so')).body.trichChu.soTrangOcrToiDa).toBe(50);
    expect((await api(t.app, admin).put('/cau-hinh/kho-ho-so/trich-chu', { ...DEFAULT_TRICH_CHU_CONFIG, bat: 'co' })).status).toBe(400);
    await t.prisma.appSetting.deleteMany({ where: { key: 'khoHoSo.trichChu' } });
  });

  it('chữ trích không còn khi tài liệu bị xóa tệp đính kèm: xóa dòng Attachment kéo theo việc và chữ (khóa ngoại CASCADE)', async () => {
    restoreReader?.();
    restoreReader = overrideStoreOcr(null);
    const doc = await upload(pdfOf(['CHU TRONG TEP SE BI XOA THEO TEP DINH KEM GIA LAP']), 'se-xoa.pdf');
    await run([doc.attachmentId]);
    expect(await t.prisma.fileTextPage.count({ where: { attachmentId: doc.attachmentId } })).toBe(1);
    await t.prisma.attachment.delete({ where: { id: doc.attachmentId } });
    expect(await t.prisma.fileTextPage.count({ where: { attachmentId: doc.attachmentId } })).toBe(0);
    expect(await t.prisma.textExtractionJob.count({ where: { attachmentId: doc.attachmentId } })).toBe(0);
  });
});

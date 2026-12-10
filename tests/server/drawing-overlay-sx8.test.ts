// SX-8 (docs/73): so sánh chồng lớp hai phiên bản PDF theo lớp chữ, và ghi chú, đánh dấu trên bản vẽ.
// Không vẽ trang, không sửa tệp gốc. Dữ liệu trong bài đều là giả lập.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { boxesOnPage, extractPdfTextBoxes } from '../../app/server/src/completion/drawing-pdf-text.js';
import { compareDrawingPages, comparePageBoxes, comparisonNote, markupRejection, type PdfPageBoxes, type TextBox } from '../../app/server/src/completion/drawing-overlay.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const esc = (text: string) => text.replace(/[\\()]/g, (c) => `\\${c}`);

/** PDF một trang, chữ ASCII đặt bằng Tm. Không có dòng chữ thì trang trắng. */
function pdfOf(lines: { text: string; x: number; y: number }[], marker: string): Buffer {
  const stream = lines.length ? `BT /F1 12 Tf ${lines.map((line) => `1 0 0 1 ${line.x} ${line.y} Tm (${esc(line.text)}) Tj`).join(' ')} ET` : '';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = `%PDF-1.4\n%${marker}\n`;
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out));
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

function box(text: string, xBp: number, yBp: number): TextBox {
  return { text, xBp, yBp, wBp: 400, hBp: 120 };
}

function page(boxes: TextBox[], n = 1): PdfPageBoxes {
  return { page: n, widthPt: 595, heightPt: 842, boxes, truncated: false };
}

const kinds = (regions: { kind: string; text: string }[], kind: string) => regions.filter((region) => region.kind === kind).map((region) => region.text);

describe('SX-8: so sánh lớp chữ — hàm thuần', () => {
  it('cùng chỗ khi cách đúng 200 phần vạn; 201 là dời; chữ thêm và mất; khoảng trắng gộp, hoa thường giữ nguyên', () => {
    const same = comparePageBoxes([box('  Cot   T3 ', 0, 0)], [box('Cot T3', 200, 0)]);
    expect(same).toEqual([]);
    const moved = comparePageBoxes([box('Cot T3', 0, 0)], [box('Cot T3', 201, 0)]);
    expect(moved).toEqual([expect.objectContaining({ kind: 'DOI', text: 'Cot T3', fromXBp: 0, fromYBp: 0, xBp: 201 })]);
    const changed = comparePageBoxes([box('CU', 100, 100), box('cot', 500, 500)], [box('MOI', 100, 100), box('Cot', 500, 500)]);
    expect(kinds(changed, 'MAT').sort()).toEqual(['CU', 'cot']);
    expect(kinds(changed, 'THEM').sort()).toEqual(['Cot', 'MOI']);
  });

  it('trang chỉ có một bên và không có chữ thì tô cả trang; lời ghi chú luôn nói tệp gốc không bị sửa', () => {
    const extra = compareDrawingPages([page([box('CU', 100, 100)])], [page([box('CU', 100, 100)]), page([], 2)]);
    expect(extra.pages[1]?.regions).toEqual([expect.objectContaining({ kind: 'THEM', text: '(trang chỉ có ở phiên bản mới)', wBp: 10_000, hBp: 10_000 })]);
    expect(extra.hasText).toBe(true);
    const many = compareDrawingPages(
      Array.from({ length: 31 }, (_, index) => page([], index + 1)),
      [page([])],
    );
    expect(many.truncatedPages).toBe(true);
    expect(many.pages).toHaveLength(30);
    const blank = compareDrawingPages([page([])], [page([])]);
    expect(blank.hasText).toBe(false);
    expect(comparisonNote(blank)).toBe('Hai tệp PDF không có lớp chữ (có thể là bản quét). Phần mềm không tô chỗ khác khi không đọc được chữ. Tệp gốc không bị sửa.');
    const quiet = compareDrawingPages([page([box('CU', 100, 100)])], [page([box('CU', 100, 100)])]);
    expect(comparisonNote(quiet)).toContain('Không thấy chữ khác');
    expect(comparisonNote(quiet).endsWith('Tệp gốc không bị sửa.')).toBe(true);
    expect(comparisonNote(extra).endsWith('Tệp gốc không bị sửa.')).toBe(true);
  });

  it('từ chối ghi chú trống, khung nhỏ, khung tràn và mũi tên ngắn', () => {
    expect(markupRejection({ kind: 'GHI_CHU', xBp: 1, yBp: 2, wBp: 0, hBp: 0, x2Bp: null, y2Bp: null, text: '  ' })).toBe('Phải ghi nội dung ghi chú.');
    expect(markupRejection({ kind: 'GHI_CHU', xBp: 1, yBp: 2, wBp: 0, hBp: 0, x2Bp: null, y2Bp: null, text: 'Xem trụ' })).toBeNull();
    expect(markupRejection({ kind: 'KHUNG', xBp: 1, yBp: 2, wBp: 49, hBp: 80, x2Bp: null, y2Bp: null, text: null })).toBe('Khung quá nhỏ. Hãy kéo rộng hơn.');
    expect(markupRejection({ kind: 'TO', xBp: 9900, yBp: 2, wBp: 200, hBp: 80, x2Bp: null, y2Bp: null, text: null })).toBe('Khung tràn ra ngoài trang.');
    expect(markupRejection({ kind: 'MUI_TEN', xBp: 0, yBp: 0, wBp: 0, hBp: 0, x2Bp: null, y2Bp: null, text: null })).toBe('Mũi tên cần điểm cuối.');
    expect(markupRejection({ kind: 'MUI_TEN', xBp: 0, yBp: 0, wBp: 0, hBp: 0, x2Bp: 49, y2Bp: 0, text: null })).toBe('Mũi tên quá ngắn.');
    expect(markupRejection({ kind: 'MUI_TEN', xBp: 0, yBp: 0, wBp: 0, hBp: 0, x2Bp: 50, y2Bp: 0, text: null })).toBeNull();
  });
});

describe('SX-8: đọc hộp chữ PDF', () => {
  it('đổi gốc dưới-trái của PDF sang phần vạn gốc trên-trái, làm tròn số nguyên', () => {
    const boxes = boxesOnPage(595, 842, [{ str: 'COT', width: 30, height: 12, transform: [12, 0, 0, 12, 50, 700] }], { width: 595, height: 842 });
    expect(boxes).toEqual([{ text: 'COT', xBp: 840, yBp: 1544, wBp: 504, hBp: 143 }]);
  });

  it('pdfjs đọc được chữ đặt sẵn trong PDF ASCII, tọa độ là số nguyên trong 0–10000', async () => {
    const pages = await extractPdfTextBoxes(pdfOf([{ text: 'COT T3', x: 50, y: 700 }], uniq('pdf')));
    expect(pages).toHaveLength(1);
    expect(pages[0]!.boxes.some((item) => item.text.includes('COT'))).toBe(true);
    expect(pages[0]!.widthPt).toBeGreaterThan(500);
    for (const item of pages[0]!.boxes) {
      for (const value of [item.xBp, item.yBp, item.wBp, item.hBp]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(10_000);
      }
    }
  });
});

describe.skipIf(!hasDatabase)('SX-8: so sánh và đánh dấu (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let engineer2: TestUser;
  let chief: TestUser;
  let keeper: TestUser;
  let outsider: TestUser;
  let drawingId: string;
  let revA: string;
  let revB: string;
  let fileA: string;

  const message = (body: { message?: unknown }) => (Array.isArray(body.message) ? body.message.join(' ') : String(body.message ?? ''));

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án so sánh bản vẽ giả lập');
    const otherId = await createProject(t.prisma, 'Dự án khác giả lập (so sánh bản vẽ)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherId }]);
    const created = await api(t.app, engineer).post(`/du-an/${projectId}/ban-ve`, { soHieu: uniq('BV'), ten: 'Mặt bằng trụ giả lập', boMon: 'Kết cấu' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    drawingId = created.body.id as string;
    const first = await api(t.app, engineer).post(`/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    revA = (first.body.phienBan as { id: string }[])[0]!.id;
    const second = await api(t.app, engineer).post(`/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'B', loai: 'THIET_KE' });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    revB = (second.body.phienBan as { id: string }[]).find((row) => row.id !== revA)!.id;
    const upA = await api(t.app, engineer).upload('/tep', pdfOf([{ text: 'CU', x: 40, y: 700 }, { text: 'CHUNG', x: 240, y: 700 }], uniq('a')), 'ban-A.pdf', { doiTuong: 'DrawingRevision', doiTuongId: revA });
    expect(upA.status, JSON.stringify(upA.body)).toBe(201);
    fileA = upA.body.id as string;
    const upB = await api(t.app, engineer).upload('/tep', pdfOf([{ text: 'MOI', x: 40, y: 700 }, { text: 'CHUNG', x: 440, y: 700 }], uniq('b')), 'ban-B.pdf', { doiTuong: 'DrawingRevision', doiTuongId: revB });
    expect(upB.status, JSON.stringify(upB.body)).toBe(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  async function storedHash(fileId: string): Promise<string> {
    const row = await t.prisma.attachment.findUniqueOrThrow({ where: { id: fileId }, select: { sha256: true, storageKey: true } });
    const bytes = await readFile(join(uploadDir(), row.storageKey));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(row.sha256);
    return row.sha256;
  }

  it('tô thêm, mất, dời; tọa độ nguyên; thủ kho xem được; tệp gốc không đổi mã băm', async () => {
    const before = await storedHash(fileA);
    const res = await api(t.app, engineer).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${revA}&phienB=${revB}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.coLopChu).toBe(true);
    expect(String(res.body.ghiChu)).toContain('Tệp gốc không bị sửa.');
    const regions = (res.body.trang as { vung: { loai: string; chu: string; xPhanVan: number; yPhanVan: number; rongPhanVan: number; caoPhanVan: number }[] }[]).flatMap((sheet) => sheet.vung);
    expect(regions.some((region) => region.loai === 'THEM' && region.chu.includes('MOI'))).toBe(true);
    expect(regions.some((region) => region.loai === 'MAT' && region.chu.includes('CU'))).toBe(true);
    expect(regions.some((region) => region.loai === 'DOI' && region.chu.includes('CHUNG'))).toBe(true);
    for (const region of regions) {
      for (const value of [region.xPhanVan, region.yPhanVan, region.rongPhanVan, region.caoPhanVan]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(10_000);
      }
    }
    const keeperView = await api(t.app, keeper).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${revA}&phienB=${revB}`);
    expect(keeperView.status, JSON.stringify(keeperView.body)).toBe(200);
    expect(await storedHash(fileA)).toBe(before);
  });

  it('PDF trắng không có lớp chữ; thiếu PDF, chọn trùng phiên bản, PDF hỏng và dự án khác bị từ chối', async () => {
    const blankA = await api(t.app, engineer).post(`/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'T1', loai: 'THIET_KE' });
    const blankB = await api(t.app, engineer).post(`/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'T2', loai: 'THIET_KE' });
    const idA = (blankA.body.phienBan as { id: string; kyHieu: string }[]).find((row) => row.kyHieu === 'T1')!.id;
    const idB = (blankB.body.phienBan as { id: string; kyHieu: string }[]).find((row) => row.kyHieu === 'T2')!.id;
    await api(t.app, engineer).upload('/tep', pdfOf([], uniq('trang')), 'trang-trang-1.pdf', { doiTuong: 'DrawingRevision', doiTuongId: idA }).expect(201);
    await api(t.app, engineer).upload('/tep', pdfOf([], uniq('trang')), 'trang-trang-2.pdf', { doiTuong: 'DrawingRevision', doiTuongId: idB }).expect(201);
    const blank = await api(t.app, engineer).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${idA}&phienB=${idB}`);
    expect(blank.status, JSON.stringify(blank.body)).toBe(200);
    expect(blank.body.coLopChu).toBe(false);
    expect(String(blank.body.ghiChu)).toContain('không có lớp chữ');
    expect(String(blank.body.ghiChu)).toContain('Tệp gốc không bị sửa.');

    const bare = await api(t.app, engineer).post(`/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'DWG', loai: 'THIET_KE' });
    const bareId = (bare.body.phienBan as { id: string; kyHieu: string }[]).find((row) => row.kyHieu === 'DWG')!.id;
    await api(t.app, engineer).upload('/tep', Buffer.from('dwg gia lap'), 'ban.dwg', { doiTuong: 'DrawingRevision', doiTuongId: bareId }).expect(201);
    const missing = await api(t.app, engineer).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${revA}&phienB=${bareId}`);
    expect(missing.status).toBe(400);
    expect(message(missing.body)).toContain('Mỗi phiên bản cần một tệp PDF');

    const same = await api(t.app, engineer).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${revA}&phienB=${revA}`);
    expect(same.status).toBe(400);
    expect(message(same.body)).toBe('Hãy chọn hai phiên bản khác nhau.');

    const badRev = await api(t.app, engineer).post(`/ban-ve/${drawingId}/phien-ban`, { kyHieu: 'HONG', loai: 'THIET_KE' });
    const badId = (badRev.body.phienBan as { id: string; kyHieu: string }[]).find((row) => row.kyHieu === 'HONG')!.id;
    await api(t.app, engineer).upload('/tep', Buffer.from('day khong phai pdf'), 'hong.pdf', { doiTuong: 'DrawingRevision', doiTuongId: badId }).expect(201);
    const bad = await api(t.app, engineer).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${revA}&phienB=${badId}`);
    expect(bad.status).toBe(400);
    expect(message(bad.body)).toContain('Không đọc được lớp chữ');

    const hidden = await api(t.app, outsider).get(`/ban-ve/${drawingId}/so-sanh-pdf?phienA=${revA}&phienB=${revB}`);
    expect(hidden.status).toBe(404);
  });

  it('kỹ sư ghi chú, vẽ khung, vẽ mũi tên; thủ kho bị từ chối; người tạo xóa được; người khác không có quyền duyệt thì không xóa; chỉ huy xóa được; bản đã duyệt vẫn đánh dấu và PDF không đổi', async () => {
    const before = await storedHash(fileA);
    const note = await api(t.app, engineer).post(`/ban-ve/phien-ban/${revA}/danh-dau`, { loai: 'GHI_CHU', trang: 1, xPhanVan: 2500, yPhanVan: 2500, rongPhanVan: 100, noiDung: 'Kiểm tra trụ T3' });
    expect(note.status, JSON.stringify(note.body)).toBe(201);
    expect(note.body).toMatchObject({ loai: 'GHI_CHU', noiDung: 'Kiểm tra trụ T3', rongPhanVan: 0, xoaDuoc: true, xPhanVan: 2500 });
    const frame = await api(t.app, engineer).post(`/ban-ve/phien-ban/${revA}/danh-dau`, { loai: 'KHUNG', mau: 'DO', xPhanVan: 1000, yPhanVan: 1000, rongPhanVan: 800, caoPhanVan: 600, noiDung: 'bỏ' });
    expect(frame.status, JSON.stringify(frame.body)).toBe(201);
    expect(frame.body).toMatchObject({ loai: 'KHUNG', mau: 'DO', rongPhanVan: 800, noiDung: null });
    const arrow = await api(t.app, engineer).post(`/ban-ve/phien-ban/${revA}/danh-dau`, { loai: 'MUI_TEN', mau: 'XANH', xPhanVan: 100, yPhanVan: 100, x2PhanVan: 900, y2PhanVan: 400 });
    expect(arrow.status, JSON.stringify(arrow.body)).toBe(201);
    expect(arrow.body).toMatchObject({ loai: 'MUI_TEN', x2PhanVan: 900, y2PhanVan: 400 });

    const emptyNote = await api(t.app, engineer).post(`/ban-ve/phien-ban/${revA}/danh-dau`, { loai: 'GHI_CHU', xPhanVan: 1, yPhanVan: 1, noiDung: '   ' });
    expect(emptyNote.status).toBe(400);
    expect(message(emptyNote.body)).toBe('Phải ghi nội dung ghi chú.');
    const tiny = await api(t.app, engineer).post(`/ban-ve/phien-ban/${revA}/danh-dau`, { loai: 'TO', xPhanVan: 1, yPhanVan: 1, rongPhanVan: 10, caoPhanVan: 10 });
    expect(tiny.status).toBe(400);
    expect(message(tiny.body)).toContain('Khung quá nhỏ');

    const denied = await api(t.app, keeper).post(`/ban-ve/phien-ban/${revA}/danh-dau`, { loai: 'GHI_CHU', xPhanVan: 1, yPhanVan: 1, noiDung: 'Thủ kho' });
    expect(denied.status).toBe(403);
    const listed = await api(t.app, keeper).get(`/ban-ve/phien-ban/${revA}/danh-dau`);
    expect(listed.status).toBe(200);
    expect(listed.body.some((row: { noiDung: string | null }) => row.noiDung === 'Kiểm tra trụ T3')).toBe(true);
    expect(listed.body.every((row: { xoaDuoc: boolean }) => row.xoaDuoc === false)).toBe(true);

    const foreign = await api(t.app, engineer2).delete(`/danh-dau-ban-ve/${note.body.id}`);
    expect(foreign.status).toBe(403);
    expect(await t.prisma.drawingMarkup.count({ where: { id: note.body.id as string } })).toBe(1);
    const own = await api(t.app, engineer).delete(`/danh-dau-ban-ve/${note.body.id}`);
    expect(own.status).toBe(200);
    expect(own.body).toEqual({ daXoa: true });
    const byChief = await api(t.app, chief).delete(`/danh-dau-ban-ve/${frame.body.id}`);
    expect(byChief.status).toBe(200);

    expect(await t.prisma.auditLog.count({ where: { entityType: 'DrawingMarkup', action: 'TAO', userId: engineer.id, projectId } })).toBe(3);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'DrawingMarkup', entityId: note.body.id as string, action: 'XOA', userId: engineer.id } })).toBe(1);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'DrawingMarkup', entityId: frame.body.id as string, action: 'XOA', userId: chief.id } })).toBe(1);

    const approvedDrawing = await api(t.app, engineer).post(`/du-an/${projectId}/ban-ve`, { soHieu: uniq('BV'), ten: 'Bản đã duyệt giả lập', boMon: 'Kết cấu' });
    const approvedId = approvedDrawing.body.id as string;
    const approvedRev = await api(t.app, engineer).post(`/ban-ve/${approvedId}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE' });
    const approvedRevisionId = (approvedRev.body.phienBan as { id: string }[])[0]!.id;
    const approvedFile = await api(t.app, engineer).upload('/tep', pdfOf([{ text: 'GIU NGUYEN', x: 80, y: 700 }], uniq('duyet')), 'da-duyet.pdf', { doiTuong: 'DrawingRevision', doiTuongId: approvedRevisionId });
    expect(approvedFile.status).toBe(201);
    const approvedHash = await storedHash(approvedFile.body.id as string);
    const approved = await api(t.app, chief).post(`/ban-ve/phien-ban/${approvedRevisionId}/duyet`, { nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01/2026 (giả lập)', ngayDuyet: '2026-08-15' });
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    const onApproved = await api(t.app, engineer).post(`/ban-ve/phien-ban/${approvedRevisionId}/danh-dau`, { loai: 'GHI_CHU', xPhanVan: 400, yPhanVan: 400, noiDung: 'Ghi trên bản đã duyệt' });
    expect(onApproved.status, JSON.stringify(onApproved.body)).toBe(201);
    expect(await storedHash(approvedFile.body.id as string)).toBe(approvedHash);
    expect(await storedHash(fileA)).toBe(before);
  });
});

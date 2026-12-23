// GY-0033 (bài 14; PL-07): kiểm nội dung ghi nhận duyệt bản vẽ và nhận ra hai tệp không liên quan khi so chồng lớp. Dữ liệu giả lập.
import { describe, expect, it } from 'vitest';
import { approvalProblem } from '../../app/server/src/completion/drawing-approval.js';
import { compareDrawingPages, comparisonNote, unrelatedFiles, type PdfPageBoxes } from '../../app/server/src/completion/drawing-overlay.js';

const TODAY = '2026-12-23';
const input = (over: Partial<Parameters<typeof approvalProblem>[0]> = {}) => ({ nguoiDuyet: 'Ban quản lý dự án giả lập', vanBanDuyet: '113/QĐ-BQLDA', ngayDuyet: new Date('2026-12-23T00:00:00Z'), ...over });
const page = (texts: string[]): PdfPageBoxes => ({ page: 1, widthPt: 595, heightPt: 842, truncated: false, boxes: texts.map((text, i) => ({ text, xBp: 100, yBp: 100 + i * 100, wBp: 400, hBp: 80 })) });

describe('GY-0033: ghi nhận duyệt bản vẽ', () => {
  it('đủ thông tin và ngày hôm nay thì nhận; tên một chữ chỉ nhận khi là bên có trong dự án', () => {
    expect(approvalProblem(input(), [], TODAY)).toBeNull();
    expect(approvalProblem(input({ nguoiDuyet: 'vtpp' }), [], TODAY)).toMatch(/chưa rõ/);
    expect(approvalProblem(input({ nguoiDuyet: '12 34' }), [], TODAY)).toMatch(/chưa rõ/);
    expect(approvalProblem(input({ nguoiDuyet: ' vegagialap ' }), ['VegaGiaLap'], TODAY)).toBeNull();
  });

  it('số văn bản phải có số và ký hiệu; ngày duyệt không sau hôm nay', () => {
    expect(approvalProblem(input({ vanBanDuyet: '113' }), [], TODAY)).toMatch(/số và ký hiệu/);
    expect(approvalProblem(input({ vanBanDuyet: 'QĐ-BQLDA' }), [], TODAY)).toMatch(/số và ký hiệu/);
    expect(approvalProblem(input({ vanBanDuyet: '113/2026' }), [], TODAY)).toBeNull();
    expect(approvalProblem(input({ ngayDuyet: new Date('2026-12-24T00:00:00Z') }), [], TODAY)).toBe('Ngày duyệt không được sau hôm nay.');
  });
});

describe('GY-0033: hai tệp không liên quan', () => {
  const many = Array.from({ length: 30 }, (_, i) => `Dòng tài liệu ${i}`);
  it('gần như không có chữ giống nhau thì nhắc có thể đính nhầm tệp', () => {
    const diff = compareDrawingPages([page(['KC-T2-01'])], [page(many)]);
    expect(unrelatedFiles(diff)).toBe(true);
    expect(comparisonNote(diff)).toContain('có thể đã đính nhầm tệp');
  });
  it('bản điều chỉnh bình thường, hoặc bản vẽ ít chữ, thì không nhắc', () => {
    const revised = compareDrawingPages([page(many)], [page([...many.slice(0, 5), ...Array.from({ length: 25 }, (_, i) => `Dòng mới ${i}`)])]);
    expect(revised.kept).toBe(5);
    expect(unrelatedFiles(revised)).toBe(false);
    expect(unrelatedFiles(compareDrawingPages([page(['A'])], [page(['B'])]))).toBe(false);
  });
});

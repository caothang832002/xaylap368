// docs/72, PL-78 — sổ tay nhắc thí nghiệm khi lập yêu cầu nghiệm thu.
// CHUA-DOI-CHIEU: phần mềm KHÔNG áp sai số hay tần suất lấy từ trí nhớ. Bảng tra do kỹ sư 368 nhập.
// Ô "sai số" chỉ là câu nhắc chữ, máy không so số đo với dung sai.

export const HANDBOOK_LEGAL_NOTE =
  'Sổ tay nghiệm thu chỉ nhắc những dòng kỹ sư đã nhập (PL-78). CHUA-DOI-CHIEU: không có số TCVN nào được viết sẵn trong mã. Cần kỹ sư 368 soạn và cần kiểm quyền dùng nội dung tiêu chuẩn. Máy không kết luận đạt hay không đạt.';

export interface HandbookTest {
  ten: string;
  soLanToiThieu: number;
  /** Câu nhắc, ví dụ "xem chỉ dẫn kỹ thuật của dự án". Không phải công thức máy so. */
  saiSoGhiChu: string | null;
}

export interface HandbookGapRow {
  ten: string;
  can: number;
  co: number;
  saiSoGhiChu: string | null;
  du: boolean;
}

function norm(value: string): string {
  return value.normalize('NFC').trim().toLocaleLowerCase('vi');
}

/** Gộp dòng mới vào danh sách đang có theo tên. Không xóa dòng người dùng không gửi lại. */
export function mergeHandbookTests(existing: readonly HandbookTest[], incoming: readonly HandbookTest[]): HandbookTest[] {
  const merged = existing.map((row) => ({ ...row }));
  for (const item of incoming) {
    const key = norm(item.ten);
    const index = merged.findIndex((row) => norm(row.ten) === key);
    if (index >= 0) merged[index] = { ...item };
    else merged.push({ ...item });
  }
  return merged;
}

/** Đếm phiếu đã có theo tên gần đúng (tên phiếu chứa tên yêu cầu hoặc ngược lại). */
export function handbookGap(required: readonly HandbookTest[] | null, done: readonly { ten: string }[]): { coQuyTac: boolean; du: boolean | null; dong: HandbookGapRow[]; ghiChuPhapLy: string } {
  if (!required || required.length === 0) {
    return { coQuyTac: false, du: null, dong: [], ghiChuPhapLy: `${HANDBOOK_LEGAL_NOTE} Chưa có dòng sổ tay cho công việc này.` };
  }
  const names = done.map((row) => norm(row.ten));
  const dong = required.map((row) => {
    const needle = norm(row.ten);
    const co = names.filter((name) => name.includes(needle) || needle.includes(name)).length;
    const can = Math.max(0, row.soLanToiThieu);
    return { ten: row.ten, can, co, saiSoGhiChu: row.saiSoGhiChu, du: co >= can };
  });
  return { coQuyTac: true, du: dong.every((row) => row.du), dong, ghiChuPhapLy: HANDBOOK_LEGAL_NOTE };
}

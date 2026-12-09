// UX mục A.9: bảng từ dùng chung cho chữ viết tắt hay gặp trên màn hình.
// Bấm vào chữ viết tắt thì hiện tên đầy đủ. Không đổi mã lưu trong máy chủ.

export interface GlossaryTerm {
  ma: string;
  ten: string;
  giaiThich: string;
}

export const GLOSSARY: readonly GlossaryTerm[] = [
  { ma: 'BOQ', ten: 'Bảng khối lượng', giaiThich: 'Bảng khối lượng (BOQ) là danh sách công việc, khối lượng và đơn vị trong hợp đồng.' },
  { ma: 'NCR', ten: 'Phiếu không đạt', giaiThich: 'Phiếu không đạt (NCR) ghi việc thi công hoặc chất lượng chưa đạt và cách xử lý.' },
  { ma: 'KPI', ten: 'Chỉ tiêu', giaiThich: 'Chỉ tiêu (KPI) là số để theo dõi kết quả công việc của người, đơn vị hoặc dự án.' },
  { ma: 'RFI', ten: 'Hỏi đáp kỹ thuật', giaiThich: 'Hỏi đáp kỹ thuật (RFI) là câu hỏi gửi tư vấn hoặc chủ đầu tư khi bản vẽ, hồ sơ chưa rõ.' },
];

const BY_CODE = new Map(GLOSSARY.map((term) => [term.ma, term]));

/** Các chữ viết tắt có trong một nhãn (ví dụ "Dòng khối lượng (BOQ)"). */
export function glossaryHits(label: string): GlossaryTerm[] {
  const found: GlossaryTerm[] = [];
  for (const term of GLOSSARY) {
    const pattern = new RegExp(`(?:^|[^A-Z0-9])${term.ma}(?:[^A-Z0-9]|$)`);
    if (pattern.test(label)) found.push(term);
  }
  return found;
}

export function glossaryTerm(code: string): GlossaryTerm | undefined {
  return BY_CODE.get(code);
}

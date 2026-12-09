// docs/72 — gom chứng cứ và soạn nháp văn bản đề nghị gia hạn. Không phải mẫu nhà nước.
// CHUA-DOI-CHIEU: phòng hợp đồng 368 phải đưa mẫu chính thức. Máy chỉ nháp từ dữ liệu đã có trong phần mềm.

export type DelayReason = 'MUA' | 'CHUA_MAT_BANG' | 'CHO_BAN_VE' | 'CHO_CHU_DAU_TU';

export const DELAY_REASON_LABEL: Record<DelayReason, string> = {
  MUA: 'mưa',
  CHUA_MAT_BANG: 'chưa có mặt bằng',
  CHO_BAN_VE: 'chờ bản vẽ',
  CHO_CHU_DAU_TU: 'chờ chủ đầu tư trả lời',
};

export interface ExtensionEvidence {
  lyDo: DelayReason;
  tuNgay: string;
  denNgay: string;
  tenDuAn: string;
  soHopDong: string;
  nhatKy: readonly { ngay: string; tomTat: string }[];
  ngayMua: readonly string[];
  soAnh: number;
  vanThu: readonly { ngay: string; so: string | null; trichYeu: string; chieu: string }[];
  hoiDapChuaTraLoi: readonly { so: string; tieuDe: string; han: string }[];
  viecGang: readonly { ten: string; batDau: string; ketThuc: string }[];
}

function daysInclusive(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

/** Văn bản nháp. Số ngày là số ngày lịch của khoảng đã chọn, chưa phải số ngày được chấp thuận. */
export function draftExtensionLetter(evidence: ExtensionEvidence): { vanBan: string; soNgayLich: number; soChungCu: number } {
  const soNgayLich = daysInclusive(evidence.tuNgay, evidence.denNgay);
  const lines: string[] = [
    'BẢN NHÁP — cần phòng hợp đồng duyệt mẫu. CHUA-DOI-CHIEU, không phải biểu mẫu nhà nước.',
    '',
    `Kính gửi: Bên giao thầu hợp đồng ${evidence.soHopDong}`,
    `Dự án: ${evidence.tenDuAn}`,
    `Về việc: Đề nghị xem xét gia hạn do ${DELAY_REASON_LABEL[evidence.lyDo]}`,
    '',
    `Trong khoảng từ ${evidence.tuNgay} đến ${evidence.denNgay} (${soNgayLich} ngày lịch, chỉ là khoảng đã chọn trên phần mềm), thi công bị ảnh hưởng vì ${DELAY_REASON_LABEL[evidence.lyDo]}.`,
    '',
    'Chứng cứ đang có trong phần mềm:',
  ];
  if (evidence.nhatKy.length) lines.push(`- Nhật ký: ${evidence.nhatKy.map((row) => `${row.ngay} (${row.tomTat})`).join('; ')}.`);
  else lines.push('- Chưa thấy nhật ký nào trong khoảng này.');
  if (evidence.ngayMua.length) lines.push(`- Ngày nhật ký ghi mưa to, mưa rào hoặc dông: ${evidence.ngayMua.join(', ')}.`);
  lines.push(`- Ảnh hiện trường có dấu thời gian gắn nhật ký trong khoảng: ${evidence.soAnh} ảnh.`);
  if (evidence.vanThu.length) {
    lines.push(`- Văn thư: ${evidence.vanThu.map((row) => `${row.chieu} ${row.so ?? '(chưa số)'} ngày ${row.ngay}: ${row.trichYeu}`).join('; ')}.`);
  } else lines.push('- Chưa thấy công văn đi hoặc đến trong khoảng này.');
  if (evidence.hoiDapChuaTraLoi.length) {
    lines.push(`- Câu hỏi kỹ thuật chưa được trả lời: ${evidence.hoiDapChuaTraLoi.map((row) => `${row.so} ${row.tieuDe} (hạn ${row.han})`).join('; ')}.`);
  } else lines.push('- Không thấy câu hỏi kỹ thuật đang chờ trả lời giao với khoảng này.');
  if (evidence.viecGang.length) {
    lines.push(`- Việc trên đường găng giao với khoảng này: ${evidence.viecGang.map((row) => `${row.ten} (${row.batDau}–${row.ketThuc})`).join('; ')}.`);
  } else lines.push('- Không thấy việc đường găng giao với khoảng này (hoặc tiến độ chưa có bản đang dùng).');
  lines.push('', 'Đề nghị bên giao thầu xem xét gia hạn thời gian thực hiện. Số ngày gia hạn sẽ ghi trên thay đổi hợp đồng sau khi phòng hợp đồng chọn mốc. Bản nháp này chưa phải hồ sơ đã gửi.');
  const soChungCu = evidence.nhatKy.length + evidence.ngayMua.length + evidence.soAnh + evidence.vanThu.length + evidence.hoiDapChuaTraLoi.length + evidence.viecGang.length;
  return { vanBan: lines.join('\n'), soNgayLich, soChungCu };
}

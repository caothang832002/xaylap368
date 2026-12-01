// M30-8 (docs/63 mục 3.4, 6.6, 10): nút Vào họp.
// M29-9 chưa có CallSession. Khi có, đường này mở phiên gọi gắn đối tượng loại CUOC_HOP.
// Hiện chỉ trả liên kết ngoài và dòng nhắc — phần mềm không kiểm soát liên kết đó.

export const EXTERNAL_LINK_NOTE = 'liên kết ngoài, phần mềm không kiểm soát';
export const JOIN_WINDOW_MESSAGE = 'Chưa tới giờ vào họp hoặc cuộc họp đã kết thúc.';

/** Đang trong khung từ `minutesBefore` phút trước giờ bắt đầu đến hết giờ kết thúc. */
export function inJoinWindow(at: Date, startsAt: Date, endsAt: Date, minutesBefore: number): boolean {
  const open = startsAt.getTime() - minutesBefore * 60_000;
  const now = at.getTime();
  return now >= open && now <= endsAt.getTime();
}

/** M29-9 chưa có. Luôn là liên kết ngoài. */
export function externalJoin(url: string | null): { kieu: 'LIEN_KET_NGOAI'; duongDan: string | null; nhac: string; goiM29: false } {
  return { kieu: 'LIEN_KET_NGOAI', duongDan: url, nhac: EXTERNAL_LINK_NOTE, goiM29: false };
}

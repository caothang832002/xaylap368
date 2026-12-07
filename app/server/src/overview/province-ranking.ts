// GD-14 (docs/60 mục 15.8, đợt 3): thẻ "Dự án theo tỉnh" của Tổng quan — xếp hạng tỉnh theo giá trị hợp đồng phần 368.
// - Máy chủ tính, giao diện chỉ hiển thị. Không có công thức tiền mới: giá trị của từng dự án là đúng số `giaTriHopDong368` của dòng
//   tổng quan (TQ-1), ở đây chỉ cộng theo tỉnh bằng số nguyên đồng.
// - Dự án chưa có trường tỉnh riêng: tỉnh đọc từ ô "Địa điểm" của dự án — lấy cụm "tỉnh X" hoặc "thành phố X" / "TP X" cuối cùng,
//   cắt ở dấu phẩy, chấm phẩy, ngoặc. Không đoán theo tên chủ đầu tư hay tọa độ. Không đọc được thì xếp vào nhóm "Chưa rõ tỉnh"
//   (tinh = null), không bỏ dự án. Phiên tự động quyết (chưa có danh mục tỉnh đã đối chiếu): tên tỉnh giữ đúng chữ người nhập,
//   chỉ gộp khác biệt chữ hoa/thường và khoảng trắng; tỉnh đã sáp nhập (2025) không tự quy đổi — việc GD-14b thêm trường tỉnh riêng.
import type { Money } from '../money/money.js';

const PROVINCE_PATTERN = /(?:^|[\s,;(])(tỉnh|thành phố|tp\.?)\s+([^,;()\n]+)/giu;

/** Tên tỉnh đọc từ địa điểm dự án; null khi không có cụm "tỉnh …" / "thành phố …". */
export function provinceFromLocation(location: string | null | undefined): string | null {
  if (!location) return null;
  let last: string | null = null;
  for (const match of location.normalize('NFC').matchAll(PROVINCE_PATTERN)) {
    const name = match[2]!.replace(/\s+/g, ' ').trim().replace(/[.\s]+$/u, '');
    // "Tỉnh lộ 537", "đường tỉnh 537" là tên đường, không phải tên tỉnh.
    if (name && !/^(lộ(\s|$)|\d)/iu.test(name)) last = name;
  }
  return last;
}

export interface ProvinceRankingRow {
  /** null = "Chưa rõ tỉnh" (địa điểm trống hoặc không ghi tỉnh). */
  tinh: string | null;
  soDuAn: number;
  giaTriHopDong368: Money;
  /** Tỷ trọng trong tổng giá trị, phần vạn (làm tròn xuống); null khi tổng bằng 0. */
  tyTrongPhanVan: number | null;
  duAnIds: string[];
}

export interface ProvinceRanking {
  dong: ProvinceRankingRow[];
  tongGiaTriHopDong368: Money;
  soDuAnChuaRoTinh: number;
}

const keyOf = (name: string) => name.toLocaleLowerCase('vi');

/** Cộng giá trị hợp đồng 368 theo tỉnh, xếp giảm dần theo giá trị (bằng nhau thì theo tên); nhóm "Chưa rõ tỉnh" luôn ở cuối. */
export function rankProvinces(rows: readonly { duAnId: string; tinh: string | null; giaTriHopDong368: Money }[]): ProvinceRanking {
  const groups = new Map<string, { tinh: string | null; soDuAn: number; giaTriHopDong368: Money; duAnIds: string[] }>();
  let total = 0n;
  for (const row of rows) {
    const key = row.tinh === null ? '' : keyOf(row.tinh);
    const group = groups.get(key) ?? { tinh: row.tinh, soDuAn: 0, giaTriHopDong368: 0n, duAnIds: [] };
    group.soDuAn += 1;
    group.giaTriHopDong368 += row.giaTriHopDong368;
    group.duAnIds.push(row.duAnId);
    groups.set(key, group);
    total += row.giaTriHopDong368;
  }
  const known = [...groups.entries()].filter(([key]) => key !== '').map(([, g]) => g);
  known.sort((a, b) => (a.giaTriHopDong368 === b.giaTriHopDong368 ? a.tinh!.localeCompare(b.tinh!, 'vi') : a.giaTriHopDong368 > b.giaTriHopDong368 ? -1 : 1));
  const unknown = groups.get('');
  const ordered = unknown ? [...known, unknown] : known;
  return {
    dong: ordered.map((g) => ({ ...g, tyTrongPhanVan: total > 0n ? Number((g.giaTriHopDong368 * 10000n) / total) : null })),
    tongGiaTriHopDong368: total,
    soDuAnChuaRoTinh: unknown?.soDuAn ?? 0,
  };
}

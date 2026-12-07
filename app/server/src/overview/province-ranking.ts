// GD-14 (docs/60 mục 15.8, đợt 3): thẻ "Dự án theo tỉnh" của Tổng quan — xếp hạng tỉnh theo giá trị hợp đồng phần 368.
// - Máy chủ tính, giao diện chỉ hiển thị. Không có công thức tiền mới: giá trị của từng dự án là đúng số `giaTriHopDong368` của dòng
//   tổng quan (TQ-1), ở đây chỉ cộng theo tỉnh bằng số nguyên đồng.
// - Dự án chưa có trường tỉnh riêng: tỉnh đọc từ ô "Địa điểm" của dự án — lấy cụm "tỉnh X" hoặc "thành phố X" / "TP X" cuối cùng,
//   cắt ở dấu phẩy, chấm phẩy, ngoặc. Không đoán theo tên chủ đầu tư hay tọa độ. Không đọc được thì xếp vào nhóm "Chưa rõ tỉnh"
//   (tinh = null), không bỏ dự án. Phiên tự động quyết (chưa có danh mục tỉnh đã đối chiếu): tên tỉnh giữ đúng chữ người nhập,
//   chỉ gộp khác biệt chữ hoa/thường và khoảng trắng; tỉnh đã sáp nhập (2025) không tự quy đổi — việc GD-14b thêm trường tỉnh riêng.
// GD-14b: dự án có trường tỉnh riêng (Project.provinceCode, danh mục cấu hình `danhMucTinh`) thì lấy tỉnh ở đó; ô Địa điểm chỉ dùng
//   khi trường tỉnh trống. Tên đọc từ Địa điểm khớp được danh mục (tên chính hoặc tên khác) thì quy về mục đó (để tô bản đồ); không
//   khớp thì giữ đúng chữ người nhập như GD-14, không có mã bản đồ.
import type { Money } from '../money/money.js';
import { matchProvinceName, type ProvinceConfig } from '../projects/province-catalog.js';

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

export interface ProjectProvince {
  tinh: string | null;
  /** Mã trong danh mục tỉnh; null khi tên đọc từ Địa điểm không khớp danh mục hoặc chưa rõ tỉnh. */
  maTinh: string | null;
  /** Vùng tô trên bản đồ; null khi không có. */
  maBanDo: string | null;
  /** Tỉnh lấy từ đâu: trường tỉnh của dự án, ô Địa điểm, hoặc chưa rõ. */
  nguonTinh: 'TRUONG_TINH' | 'DIA_DIEM' | null;
}

/** GD-14b: tỉnh của một dự án — trường tỉnh trước, ô Địa điểm sau. */
export function projectProvince(config: ProvinceConfig, provinceCode: string | null | undefined, location: string | null | undefined): ProjectProvince {
  if (provinceCode) {
    const item = config.danhSach.find((x) => x.ma === provinceCode);
    // Mã không còn trong danh mục (danh mục bị sửa ngoài API): vẫn hiện mã, không tô bản đồ.
    return { tinh: item?.ten ?? provinceCode, maTinh: provinceCode, maBanDo: item?.maBanDo ?? null, nguonTinh: 'TRUONG_TINH' };
  }
  const name = provinceFromLocation(location);
  if (!name) return { tinh: null, maTinh: null, maBanDo: null, nguonTinh: null };
  const item = matchProvinceName(config, name);
  return item ? { tinh: item.ten, maTinh: item.ma, maBanDo: item.maBanDo, nguonTinh: 'DIA_DIEM' } : { tinh: name, maTinh: null, maBanDo: null, nguonTinh: 'DIA_DIEM' };
}

export interface ProvinceRankingRow {
  /** null = "Chưa rõ tỉnh" (địa điểm trống hoặc không ghi tỉnh). */
  tinh: string | null;
  /** GD-14b: mã danh mục tỉnh và vùng bản đồ (null khi tên không khớp danh mục). */
  maTinh: string | null;
  maBanDo: string | null;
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
  /** GD-14b: số dự án chưa chọn trường tỉnh, tỉnh đọc từ ô Địa điểm. */
  soDuAnDocTuDiaDiem: number;
}

const keyOf = (name: string) => name.toLocaleLowerCase('vi');

/** Cộng giá trị hợp đồng 368 theo tỉnh, xếp giảm dần theo giá trị (bằng nhau thì theo tên); nhóm "Chưa rõ tỉnh" luôn ở cuối. */
export function rankProvinces(
  rows: readonly { duAnId: string; tinh: string | null; maTinh?: string | null; maBanDo?: string | null; nguonTinh?: ProjectProvince['nguonTinh']; giaTriHopDong368: Money }[],
): ProvinceRanking {
  const groups = new Map<string, { tinh: string | null; maTinh: string | null; maBanDo: string | null; soDuAn: number; giaTriHopDong368: Money; duAnIds: string[] }>();
  let total = 0n;
  let fromLocation = 0;
  for (const row of rows) {
    // GD-14b: cùng mã danh mục thì cùng nhóm; tên không khớp danh mục gộp theo chữ (như GD-14).
    const key = row.tinh === null ? '' : row.maTinh ? `ma:${row.maTinh}` : `ten:${keyOf(row.tinh)}`;
    const group = groups.get(key) ?? { tinh: row.tinh, maTinh: row.tinh === null ? null : (row.maTinh ?? null), maBanDo: row.tinh === null ? null : (row.maBanDo ?? null), soDuAn: 0, giaTriHopDong368: 0n, duAnIds: [] };
    if (row.nguonTinh === 'DIA_DIEM') fromLocation += 1;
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
    soDuAnDocTuDiaDiem: fromLocation,
  };
}

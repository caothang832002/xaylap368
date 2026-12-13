// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): kiểu dữ liệu và hàm thuần của màn hình tổng quan. Mọi số do máy chủ tính (GET /tong-quan);
// giao diện KHÔNG cộng, không chia gì — kể cả dòng "toàn công ty" cũng là số máy chủ trả. Số `null` là số người xem không được xem
// ở dự án đó: hiện "không được xem", không hiện 0.
import type { HealthColor, HealthCount, ProjectHealthData } from '../components/ui';

export interface OverviewNumbers {
  giaTriHopDong368: string;
  daNghiemThu368: string | null;
  daXuatHoaDon368: string | null;
  daThu368: string | null;
  conPhaiThu368: string | null;
  phaiThuQuaHan368: string | null;
  conPhaiTra: string | null;
  phaiTraQuaHan: string | null;
  tamUngNhanChuaThuHoi368: string;
  tamUngGiaoChuaThuHoi: string | null;
  baoLanhSapHetHan: number;
  baoLanhQuaHan: number;
  nhatKyChoXacNhan: number;
  nhatKyQuaHanXacNhan: number;
  vuotDinhMucCanhBao: number | null;
  vuotDinhMucCanDuyet: number | null;
  /** M11-7 (docs/47 mục 10): giá trị ĐỀ NGHỊ của phát sinh đã trình chưa có quyết định (hợp đồng nhận thầu) — cùng số với sổ thay đổi. */
  phatSinhChoChapThuan: string;
  soPhatSinhChoChapThuan: number;
  giaHanChoChapThuan: number;
  soNgayGiaHanChoChapThuan: number;
  /** Mốc hợp đồng chưa đạt mà đã qua ngày hiện hành. */
  mocQuaHan: number;
}
export type OverviewKey = keyof OverviewNumbers;

export interface OverviewProject extends OverviewNumbers {
  duAnId: string;
  ma: string;
  ten: string;
  coLienDanh: boolean;
  soHopDongGiaoThauBiChe: number;
  /** M12-7d (docs/48 mục 10): % tiến độ của bản tiến độ đang dùng (phần vạn); null khi dự án chưa có bản đang dùng. Không cộng toàn công ty. */
  tienDoThucTePhanVan?: number | null;
  tienDoKeHoachPhanVan?: number | null;
  tienDoChenhLechPhanVan?: number | null;
  tienDoSoViecCham?: number | null;
  /** % thực hiện chi phí so với dự toán đã duyệt; null khi không được xem chi phí hoặc chưa có dự toán áp dụng. */
  chiPhiThucHienPhanVan?: number | null;
  chiPhiMuc?: 'VANG' | 'DO' | null;
  /** M32-16e (docs/66 mục 7): số đầu kỳ đã duyệt của dự án — phần đã cộng vào đã nghiệm thu, đã thu, còn phải thu (null = không được xem). */
  soDauKy?: OverviewOpening | null;
  /** GD-15 (docs/60 mục 15.9): đèn sức khỏe do máy chủ tính (đèn không được xem là null). Bản máy chủ cũ không có. */
  den?: ProjectHealthData;
}

export interface OverviewOpening {
  ngayChot: string;
  apDung: boolean;
  daNghiemThu: string | null;
  daThu: string | null;
  noPhieuGia: string | null;
  khongQuyDuocTruocThue: boolean;
}

/** M32-16e: số dự án đã cộng số đầu kỳ vào các ô tiền (đã áp dụng, người xem được xem số tiền) — để ghi rõ nguồn "số đầu kỳ". */
export function openingProjectCount(projects: readonly Pick<OverviewProject, 'soDauKy'>[]): number {
  return projects.filter((p) => p.soDauKy?.apDung && p.soDauKy.daThu !== null).length;
}

export interface Overview {
  ngay: string;
  mocNhacBaoLanhNgay: number[];
  nhatKyChoXacNhanNgay: number;
  duAn: OverviewProject[];
  /** Tổng các dự án người xem được thấy; số nào có dự án không cộng được thì ghi ở `soDuAnKhongCong`. */
  tong: { [K in OverviewKey]: NonNullable<OverviewNumbers[K]> } & { soDuAnKhongCong: Partial<Record<OverviewKey, number>> };
  ghiChu: string[];
  /** GD-14: xếp hạng tỉnh theo giá trị hợp đồng phần 368 do máy chủ cộng (tinh null = "Chưa rõ tỉnh"). Bản máy chủ cũ không có. */
  theoTinh?: ProvinceRanking;
  /** GD-15: số dự án theo màu đèn tổng (dải đèn đầu trang). Bản máy chủ cũ không có. */
  demDen?: HealthCount;
}

export interface ProvinceRankingRow {
  tinh: string | null;
  /** GD-14b: mã danh mục tỉnh và vùng bản đồ (null khi tên không khớp danh mục). Bản máy chủ cũ không có. */
  maTinh?: string | null;
  maBanDo?: string | null;
  soDuAn: number;
  giaTriHopDong368: string;
  tyTrongPhanVan: number | null;
  duAnIds: string[];
  /** GD-15: số dự án theo màu đèn tổng trong tỉnh và màu xấu nhất. Bản máy chủ cũ không có. */
  demDen?: HealthCount;
  denXauNhat?: HealthColor;
}

export interface ProvinceRanking {
  dong: ProvinceRankingRow[];
  tongGiaTriHopDong368: string;
  soDuAnChuaRoTinh: number;
  /** GD-14b: số dự án chưa chọn trường tỉnh, tỉnh đọc từ ô Địa điểm. */
  soDuAnDocTuDiaDiem?: number;
}

/**
 * "Bấm vào số nào ra danh sách gốc số đó" (docs/46): đường dẫn (không gồm dấu #) tới danh sách gốc của từng số trong một dự án.
 * Tạm ứng nằm ở thẻ Tạm ứng của từng hợp đồng nên dẫn về trang dự án (danh sách hợp đồng); bảo lãnh dẫn về sổ bảo lãnh.
 */
export function sourcePath(key: OverviewKey, projectId: string): string {
  const project = `du-an/${projectId}`;
  switch (key) {
    case 'giaTriHopDong368':
    case 'tamUngNhanChuaThuHoi368':
    case 'tamUngGiaoChuaThuHoi':
      return project;
    case 'daNghiemThu368':
      return `${project}/dong-tien/tong-hop`;
    case 'daXuatHoaDon368':
      return `${project}/dong-tien/hoa-don`;
    case 'daThu368':
      return `${project}/dong-tien/thu-chi`;
    case 'conPhaiThu368':
    case 'phaiThuQuaHan368':
    case 'conPhaiTra':
    case 'phaiTraQuaHan':
      return `${project}/dong-tien/cong-no`;
    case 'baoLanhSapHetHan':
    case 'baoLanhQuaHan':
      return 'bao-lanh';
    case 'nhatKyChoXacNhan':
    case 'nhatKyQuaHanXacNhan':
      return `${project}/nhat-ky/lich`;
    case 'vuotDinhMucCanhBao':
    case 'vuotDinhMucCanDuyet':
      return `${project}/kho/dinh-muc`;
    // M11-7: phát sinh, gia hạn chờ chấp thuận mở sổ thay đổi của dự án (ô số liệu của sổ có cùng số); mốc quá hạn mở trung tâm nhắc
    // hạn (loại "Mốc hợp đồng", từ đó bấm sang thẻ Mốc của đúng hợp đồng).
    case 'phatSinhChoChapThuan':
    case 'soPhatSinhChoChapThuan':
    case 'giaHanChoChapThuan':
    case 'soNgayGiaHanChoChapThuan':
      return `${project}/thay-doi`;
    case 'mocQuaHan':
      return 'nhac-han';
  }
}

/**
 * Issue #52 mục 01 (TQ-1 docs/46): phạm vi của một số ở dòng toàn công ty, theo `soDuAnKhongCong` máy chủ trả cho từng chỉ tiêu.
 * - `DU`: cộng đủ mọi dự án đang xem (số 0 lúc này là 0 thật).
 * - `MOT_PHAN`: thiếu quyền ở một số dự án — vẫn hiện số đã cộng, kèm "Đã cộng x/y dự án".
 * - `AN_HET`: thiếu quyền ở mọi dự án — hiện "không được xem", không hiện 0.
 */
export type TotalScope = { kind: 'DU' } | { kind: 'MOT_PHAN'; daCong: number; tong: number } | { kind: 'AN_HET' };

/** Dòng tổng nhận vào: bản máy chủ (có `soDuAnKhongCong`) hoặc bộ số đã có null cho số bị che (bản cũ, kiểm thử). */
export type TotalsInput = { [K in OverviewKey]: OverviewNumbers[K] } & { soDuAnKhongCong?: Partial<Record<OverviewKey, number>> };

export function totalScope(total: TotalsInput, key: OverviewKey, projectCount: number): TotalScope {
  const hidden = total.soDuAnKhongCong?.[key] ?? 0;
  if (hidden <= 0 || projectCount <= 0) return { kind: 'DU' };
  if (hidden >= projectCount) return { kind: 'AN_HET' };
  return { kind: 'MOT_PHAN', daCong: projectCount - hidden, tong: projectCount };
}

/** Số đã cộng, hoặc null khi người xem không được xem số này ở dự án nào (giao diện hiện "không được xem"). */
export function visibleTotal<K extends OverviewKey>(total: TotalsInput, key: K, projectCount: number): OverviewNumbers[K] | null {
  return totalScope(total, key, projectCount).kind === 'AN_HET' ? null : (total[key] ?? null);
}

/** "Đã cộng 1/2 dự án" khi thiếu quyền ở một phần dự án; null khi đủ hoặc ẩn hết. */
export function partialNote(total: TotalsInput, key: OverviewKey, projectCount: number): string | null {
  const scope = totalScope(total, key, projectCount);
  return scope.kind === 'MOT_PHAN' ? `Đã cộng ${scope.daCong}/${scope.tong} dự án` : null;
}

/** Tỷ lệ giữa hai số chỉ có nghĩa khi cả tử và mẫu cùng cộng trên một tập dự án. */
export function sameScope(total: TotalsInput, a: OverviewKey, b: OverviewKey): boolean {
  return (total.soDuAnKhongCong?.[a] ?? 0) === (total.soDuAnKhongCong?.[b] ?? 0);
}

/** Dòng toàn công ty đã thay số bị ẩn hết bằng null — dùng cho thẻ đầu trang. */
export function scopedTotals(total: TotalsInput, projectCount: number): { [K in OverviewKey]: OverviewNumbers[K] | null } {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(total)) {
    if (key === 'soDuAnKhongCong') continue;
    out[key] = visibleTotal(total, key as OverviewKey, projectCount);
  }
  return out as { [K in OverviewKey]: OverviewNumbers[K] | null };
}

/** Ghi chú dưới một số của dòng toàn công ty khi có dự án không cộng được (người xem thiếu quyền ở dự án đó). */
export function hiddenNote(total: Overview['tong'], key: OverviewKey): string | null {
  const count = total.soDuAnKhongCong[key] ?? 0;
  return count > 0 ? `chưa gồm ${count} dự án bạn không được xem số này` : null;
}

/** Dự án có việc cần lãnh đạo chú ý: nợ phải thu quá hạn, bảo lãnh quá hạn, xuất vượt định mức cần duyệt, nhật ký quá hạn xác nhận, mốc hợp đồng quá hạn (M11-7). */
export function needsAttention(p: OverviewNumbers): boolean {
  const positive = (value: string | null) => value !== null && value !== '0' && !value.startsWith('-');
  return positive(p.phaiThuQuaHan368) || positive(p.phaiTraQuaHan) || p.baoLanhQuaHan > 0 || (p.vuotDinhMucCanDuyet ?? 0) > 0 || p.nhatKyQuaHanXacNhan > 0 || p.mocQuaHan > 0;
}

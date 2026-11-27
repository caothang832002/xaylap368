// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): kiểu dữ liệu và hàm thuần của màn hình tổng quan. Mọi số do máy chủ tính (GET /tong-quan);
// giao diện KHÔNG cộng, không chia gì — kể cả dòng "toàn công ty" cũng là số máy chủ trả. Số `null` là số người xem không được xem
// ở dự án đó: hiện "không được xem", không hiện 0.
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
}
export type OverviewKey = keyof OverviewNumbers;

export interface OverviewProject extends OverviewNumbers {
  duAnId: string;
  ma: string;
  ten: string;
  coLienDanh: boolean;
  soHopDongGiaoThauBiChe: number;
}

export interface Overview {
  ngay: string;
  mocNhacBaoLanhNgay: number[];
  nhatKyChoXacNhanNgay: number;
  duAn: OverviewProject[];
  /** Tổng các dự án người xem được thấy; số nào có dự án không cộng được thì ghi ở `soDuAnKhongCong`. */
  tong: { [K in OverviewKey]: NonNullable<OverviewNumbers[K]> } & { soDuAnKhongCong: Partial<Record<OverviewKey, number>> };
  ghiChu: string[];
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
  }
}

/** Ghi chú dưới một số của dòng toàn công ty khi có dự án không cộng được (người xem thiếu quyền ở dự án đó). */
export function hiddenNote(total: Overview['tong'], key: OverviewKey): string | null {
  const count = total.soDuAnKhongCong[key] ?? 0;
  return count > 0 ? `chưa gồm ${count} dự án bạn không được xem số này` : null;
}

/** Dự án có việc cần lãnh đạo chú ý: nợ phải thu quá hạn, bảo lãnh quá hạn, xuất vượt định mức cần duyệt, nhật ký quá hạn xác nhận. */
export function needsAttention(p: OverviewNumbers): boolean {
  const positive = (value: string | null) => value !== null && value !== '0' && !value.startsWith('-');
  return positive(p.phaiThuQuaHan368) || positive(p.phaiTraQuaHan) || p.baoLanhQuaHan > 0 || (p.vuotDinhMucCanDuyet ?? 0) > 0 || p.nhatKyQuaHanXacNhan > 0;
}

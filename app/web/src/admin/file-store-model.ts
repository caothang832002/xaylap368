// SX-12b (docs/73 mục SX-12): kiểu dữ liệu và hàm thuần của thẻ Quản trị → Lưu tệp. Máy chủ không bao giờ trả khóa truy cập.

export interface CopyProgressView {
  daXet: number;
  daChep: number;
  daCoSan: number;
  loi: number;
  xong: boolean;
  capNhatLuc: string | null;
  cacLoi: { key: string; loi: string }[];
}

/** GET /quan-tri/luu-tep */
export interface FileStoreStatusView {
  kieu: 'THU_MUC' | 'S3';
  moTa: string;
  s3: {
    diaChi: string | null;
    thung: string | null;
    vung: string;
    tienTo: string | null;
    kieuDuongDan: 'DUONG_DAN' | 'TEN_MIEN';
    daDatKhoaTruyCap: boolean;
  } | null;
  loiCauHinh: string[];
  chepLenS3: CopyProgressView | null;
}

/** POST /quan-tri/luu-tep/kiem-tra */
export interface ProbeResult {
  dat: boolean;
  thoiGianMs: number;
  loi: string | null;
}

export const STORE_KIND_LABELS: Record<FileStoreStatusView['kieu'], string> = {
  THU_MUC: 'Thư mục trên máy chủ ứng dụng',
  S3: 'Kho S3 tại máy chủ công ty (kèm bản đệm ở thư mục)',
};

/** Các dòng thông tin cấu hình hiện cho quản trị (không có khóa). */
export function statusRows(s: FileStoreStatusView): { label: string; value: string }[] {
  const rows = [{ label: 'Kiểu lưu', value: STORE_KIND_LABELS[s.kieu] ?? s.kieu }];
  if (s.s3) {
    rows.push(
      { label: 'Địa chỉ kho', value: s.s3.diaChi ?? '(chưa đặt)' },
      { label: 'Thùng chứa', value: s.s3.thung ?? '(chưa đặt)' },
      { label: 'Vùng', value: s.s3.vung },
      { label: 'Tiền tố', value: s.s3.tienTo ?? '(không có)' },
      { label: 'Kiểu đường dẫn', value: s.s3.kieuDuongDan === 'TEN_MIEN' ? 'Tên miền (thung.dia-chi)' : 'Đường dẫn (dia-chi/thung)' },
      { label: 'Khóa truy cập', value: s.s3.daDatKhoaTruyCap ? 'Đã đặt ở máy chủ' : 'Chưa đặt' },
    );
  }
  return rows;
}

/** Câu tóm tắt tiến độ chép tệp cũ lên S3. */
export function copyProgressText(p: CopyProgressView | null): string {
  if (!p) return 'Chưa chạy lệnh chép tệp cũ lên kho S3.';
  const head = `Đã xét ${p.daXet} tệp: chép mới ${p.daChep}, đã có sẵn trên kho ${p.daCoSan}, lỗi ${p.loi}.`;
  return p.xong ? `${head} Đã xét hết tệp trong thư mục.` : `${head} Chưa xét hết — chạy lại lệnh với --tiep để đi tiếp.`;
}

/** Câu kết quả thử kết nối. */
export function probeText(r: ProbeResult): string {
  return r.dat ? `Kết nối tốt: ghi, đọc lại, xóa tệp thử trong ${r.thoiGianMs} ms.` : `Chưa kết nối được: ${r.loi ?? 'lỗi không rõ.'}`;
}

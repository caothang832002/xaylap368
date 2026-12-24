// Sinh bộ dữ liệu "công ty đầy đủ" giả lập (docs/59, việc GL-1):
//   node data/gia-lap/tao-cong-ty-gia-lap.mjs            → ghi data/gia-lap/cong-ty-gia-lap.json
//   node data/gia-lap/tao-cong-ty-gia-lap.mjs --kiem-tra → chỉ so với tệp đã có (lệch thì báo lỗi)
// Có HẠT GIỐNG CỐ ĐỊNH: chạy lại ra đúng tệp cũ. Bài kiểm thử: tests/server/fake-company-data.test.ts.
//
// TOÀN BỘ LÀ GIẢ (CLAUDE.md, docs/59 mục 1): tên người, công ty, chủ đầu tư, ngân hàng tự đặt; mọi tổ chức có chữ
// "giả lập" trong tên; mã số thuế bắt đầu "00"; KHÔNG có số căn cước, số điện thoại, số tài khoản. Địa danh tỉnh và
// khu vực là thật, tên công trình tự đặt. Mã hiệu công việc dạng "GLC.xxx" là mã tự đặt, không phải mã định mức nhà nước.
//
// Quy ước ngày (docs/59 mục 1):
// - Ngày pháp lý (ký, hiệu lực hợp đồng, quyết định đầu tư) là ngày CỐ ĐỊNH, trải 2024–2026, cả trước và sau
//   các mốc 01/01/2026 và 01/07/2026 của bộ quy tắc pháp lý — để thấy hai chế độ áp dụng không bị trôi theo ngày nạp.
// - Ngày vận hành (hạn bảo lãnh, kiểm định, thuê máy, điều động, dự thầu) dạng "HOM_NAY+n" / "HOM_NAY-n", tính theo
//   ngày nạp, để dữ liệu luôn "đang diễn ra".
//
// Tiền là số nguyên đồng, ghi dạng chuỗi. Thành tiền mỗi dòng khối lượng = khối lượng × đơn giá, làm tròn đến 1 đồng
// theo kiểu HALF_UP (cấu hình làm tròn của hợp đồng: roundingMode HALF_UP, roundingUnit 1). Giá trị hợp đồng = tổng
// thành tiền các dòng (chưa gồm thuế GTGT), nên số tiền khớp nhau ngay từ tệp gốc.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const HAT_GIONG_MAC_DINH = 368_2026;

// ---------------------------------------------------------------- bộ sinh số ngẫu nhiên có hạt giống (mulberry32)
function taoRng(hatGiong) {
  let a = hatGiong >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (arr) => arr[Math.floor(next() * arr.length)];
  const chance = (p) => next() < p;
  return { next, int, pick, chance };
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
const km = (m) => `Km${Math.floor(m / 1000)}+${pad(m % 1000, 3)}`;
const ngay = (n) => (n >= 0 ? `HOM_NAY+${n}` : `HOM_NAY${n}`);

/** Khối lượng lưu theo phần nghìn (số nguyên) → chuỗi thập phân, bỏ số 0 thừa. */
function klChuoi(milli) {
  const s = `${Math.floor(milli / 1000)}.${pad(milli % 1000, 3)}`;
  return s.replace(/\.?0+$/, '');
}
/** Thành tiền = khối lượng (phần nghìn) × đơn giá, làm tròn HALF_UP đến 1 đồng (BigInt, không dùng số thực). */
export function thanhTien(khoiLuong, donGia) {
  const [nguyen, le = ''] = String(khoiLuong).split('.');
  const milli = BigInt(nguyen) * 1000n + BigInt((le + '000').slice(0, 3));
  const tich = milli * BigInt(donGia);
  return (tich + 500n) / 1000n;
}

// ---------------------------------------------------------------- danh mục cố định
const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý', 'Đinh', 'Cao', 'Thái', 'Lương', 'Hà', 'Tạ', 'Kiều', 'Mai', 'Lã'];
const DEM_NAM = ['Văn', 'Đức', 'Minh', 'Hữu', 'Quang', 'Công', 'Đình', 'Tiến', 'Xuân', 'Thanh', 'Ngọc', 'Bá', 'Trọng', 'Duy'];
const DEM_NU = ['Thị', 'Ngọc', 'Thu', 'Thanh', 'Minh', 'Hồng', 'Phương', 'Thùy', 'Kim', 'Bích'];
const TEN_NAM = ['An', 'Bình', 'Cường', 'Dũng', 'Đạt', 'Hải', 'Hùng', 'Huy', 'Khánh', 'Long', 'Mạnh', 'Nam', 'Phong', 'Quân', 'Sơn', 'Tuấn', 'Việt', 'Hiếu', 'Trung', 'Toàn', 'Lực', 'Kiên', 'Tài', 'Hoàng', 'Thành', 'Vinh', 'Lâm', 'Tùng', 'Định', 'Nghĩa', 'Phúc', 'Quý'];
const TEN_NU = ['Hoa', 'Lan', 'Mai', 'Hương', 'Thảo', 'Trang', 'Yến', 'Linh', 'Hà', 'Nga', 'Ngân', 'Oanh', 'Vân', 'Thủy', 'Hằng', 'Dung'];

const NGHE = ['NE', 'BE_TONG', 'COT_THEP', 'COP_PHA', 'LAI_MAY', 'PHU', 'KHOAN_COC', 'HAN', 'DIEN'];
const TEN_NGHE = { NE: 'Nề', BE_TONG: 'Bê tông', COT_THEP: 'Cốt thép', COP_PHA: 'Cốp pha', LAI_MAY: 'Lái máy', PHU: 'Lao động phổ thông', KHOAN_COC: 'Khoan cọc', HAN: 'Hàn', DIEN: 'Điện' };

// Ba ca (docs/59 mục 2). Hệ số làm đêm, tăng ca: GIÁ TRỊ CẤU HÌNH, để trống — CHUA-DOI-CHIEU với quy định lao động,
// không tự đặt mức theo trí nhớ. Tương thích dữ liệu cũ: CA_NGAY ↔ ca 1, CA_DEM ↔ ca 3.
const CA_LAM_VIEC = [
  { ma: 'CA_1', ten: 'Ca 1', gioBatDau: '06:00', gioKetThuc: '14:00', laCaDem: false, tuongThich: 'CA_NGAY', heSoLamDem: null, doiChieu: 'CHUA-DOI-CHIEU' },
  { ma: 'CA_2', ten: 'Ca 2', gioBatDau: '14:00', gioKetThuc: '22:00', laCaDem: false, tuongThich: null, heSoLamDem: null, doiChieu: 'CHUA-DOI-CHIEU' },
  { ma: 'CA_3', ten: 'Ca 3', gioBatDau: '22:00', gioKetThuc: '06:00', laCaDem: true, tuongThich: 'CA_DEM', heSoLamDem: null, doiChieu: 'CHUA-DOI-CHIEU' },
];

// Nguồn vốn chi tiết: danh mục gắn với nhóm FundingSource hiện có (docs/59 mục 3). Quy tắc theo nguồn vốn giữ CHUA-DOI-CHIEU.
const NGUON_VON_CHI_TIET = [
  { ma: 'NSTW', ten: 'Ngân sách trung ương', nhom: 'DAU_TU_CONG' },
  { ma: 'NSDP', ten: 'Ngân sách địa phương', nhom: 'DAU_TU_CONG' },
  { ma: 'ODA', ten: 'Vốn vay ODA, vay ưu đãi nước ngoài', nhom: 'DAU_TU_CONG' },
  { ma: 'PPP_BOT', ten: 'Đối tác công tư — hợp đồng BOT', nhom: 'PPP' },
  // Không có nhóm riêng trong mô hình hiện tại: phiên tự động xếp vào HON_HOP (gần nhất), chờ pháp chế đối chiếu.
  { ma: 'NN_NGOAI_DTC', ten: 'Vốn nhà nước ngoài đầu tư công', nhom: 'HON_HOP' },
  { ma: 'TU_NHAN', ten: 'Vốn tư nhân', nhom: 'TU_NHAN' },
  { ma: 'HON_HOP', ten: 'Vốn hỗn hợp nhiều nguồn', nhom: 'HON_HOP' },
].map((x) => ({ ...x, doiChieu: 'CHUA-DOI-CHIEU' }));

// loai: đơn vị hành chính cấp tỉnh — Hà Nội, Hải Phòng là thành phố trực thuộc trung ương, không viết "tỉnh" (GL-7).
const TINH = {
  NA: { ten: 'Nghệ An', lat: 18.95, lng: 105.3, khuVuc: ['Diễn Châu', 'Quỳnh Lưu', 'Tương Dương', 'Con Cuông', 'Nghi Lộc', 'Hưng Nguyên'] },
  HT: { ten: 'Hà Tĩnh', lat: 18.34, lng: 105.9, khuVuc: ['Kỳ Anh', 'Hương Sơn', 'Cẩm Xuyên'] },
  TH: { ten: 'Thanh Hóa', lat: 19.8, lng: 105.77, khuVuc: ['Nghi Sơn', 'Ngọc Lặc', 'Đông Sơn'] },
  QB: { ten: 'Quảng Bình', lat: 17.47, lng: 106.6, khuVuc: ['Bố Trạch', 'Quảng Trạch'] },
  HN: { ten: 'Hà Nội', loai: 'thành phố', lat: 21.03, lng: 105.85, khuVuc: ['Long Biên', 'Hoàng Mai', 'Đông Anh'] },
  HP: { ten: 'Hải Phòng', loai: 'thành phố', lat: 20.86, lng: 106.68, khuVuc: ['Hải An', 'An Dương'] },
  QN: { ten: 'Quảng Ninh', lat: 21.0, lng: 107.3, khuVuc: ['Cẩm Phả', 'Quảng Yên'] },
  NB: { ten: 'Ninh Bình', lat: 20.25, lng: 105.97, khuVuc: ['Gia Viễn', 'Yên Mô'] },
  LC: { ten: 'Lào Cai', lat: 22.48, lng: 103.97, khuVuc: ['Bảo Thắng', 'Sa Pa', 'Bát Xát'] },
  SL: { ten: 'Sơn La', lat: 21.33, lng: 103.9, khuVuc: ['Mộc Châu', 'Thuận Châu'] },
  DB: { ten: 'Điện Biên', lat: 21.39, lng: 103.02, khuVuc: ['Tuần Giáo', 'Mường Ảng'] },
  BG: { ten: 'Bắc Giang', lat: 21.27, lng: 106.19, khuVuc: ['Lục Nam', 'Yên Thế'] },
  DL: { ten: 'Đắk Lắk', lat: 12.67, lng: 108.04, khuVuc: ['Krông Pắc', 'Ea Kar'] },
  QT: { ten: 'Quảng Trị', lat: 16.75, lng: 107.18, khuVuc: ['Hướng Hóa', 'Gio Linh'] },
};
for (const t of Object.values(TINH)) {
  t.loai ??= 'tỉnh';
  t.tenDayDu = `${t.loai} ${t.ten}`; // "tỉnh Nghệ An", "thành phố Hà Nội"
}

// Hai mươi dự án (docs/59 mục 3). giaTri368Ty: phần giá trị của 368 (tỷ đồng, với dự thầu là giá dự thầu dự kiến).
// soDong: số dòng khối lượng của toàn hợp đồng. tinhHuong: các "chuyện để xem" của tổng quan (mục 4).
const DU_AN = [
  { ma: 'GLC-NA-01', tinh: 'NA', kieu: 'CAU_DUL', ten: 'Cầu Lam Giả qua sông Cả', giaiDoan: 'DANG_THI_CONG', soCa: 3, giaTri368Ty: 420, soDong: 380, hinhThuc: 'LIEN_DANH_DUNG_DAU', tyLe368: 60, phan: ['TRON_GOI', 'DON_GIA_DIEU_CHINH'], nguonVon: 'NSTW', ngayKy: '2025-03-15', cap: 'I', tinhHuong: ['CHAM_TIEN_DO', 'NHA_CUNG_CAP_CHO_TRA'] },
  { ma: 'GLC-NA-02', tinh: 'NA', kieu: 'DUONG_MIEN_NUI', ten: 'Đường cấp IV miền núi bản Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 1, giaTri368Ty: 95, soDong: 140, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_DIEU_CHINH'], nguonVon: 'NSDP', ngayKy: '2025-08-20', cap: 'IV', tinhHuong: ['NO_QUA_HAN', 'NHAT_KY_CHO_XAC_NHAN'] },
  { ma: 'GLC-NA-03', tinh: 'NA', kieu: 'NANG_CAP_QL', ten: 'Nâng cấp quốc lộ đoạn qua thị trấn Giả (thảm đêm)', giaiDoan: 'DANG_THI_CONG', soCa: 3, giaTri368Ty: 180, soDong: 220, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_CO_DINH'], nguonVon: 'ODA', ngayKy: '2026-02-10', cap: 'II', tinhHuong: ['VUOT_CHI_PHI', 'VUOT_DINH_MUC_CANH_BAO'] },
  { ma: 'GLC-NA-04', tinh: 'NA', kieu: 'KE', ten: 'Kè chống sạt lở bờ sông xã Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 2, giaTri368Ty: 65, soDong: 90, hinhThuc: 'DOC_LAP', phan: ['TRON_GOI'], nguonVon: 'NSDP', ngayKy: '2026-04-05', cap: 'III', tinhHuong: ['DE_XUAT_VAT_TU_CHO_DUYET'] },
  { ma: 'GLC-NA-05', tinh: 'NA', kieu: 'CAU_DAN_SINH', ten: 'Cầu dân sinh bản Khe Giả', giaiDoan: 'HOAN_THANH_BAO_HANH', soCa: 1, giaTri368Ty: 8, soDong: 35, hinhThuc: 'DOC_LAP', phan: ['TRON_GOI'], nguonVon: 'NSDP', ngayKy: '2024-03-10', cap: 'IV', tinhHuong: [] },
  { ma: 'GLC-HT-01', tinh: 'HT', kieu: 'CAU_VUOT', ten: 'Cầu vượt nút giao Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 3, giaTri368Ty: 310, soDong: 300, hinhThuc: 'LIEN_DANH_THANH_VIEN', tyLe368: 45, phan: ['DON_GIA_DIEU_CHINH', 'DON_GIA_CO_DINH'], nguonVon: 'PPP_BOT', ngayKy: '2025-06-01', cap: 'I', tinhHuong: ['NGUY_CO_TRE_MOC', 'BAO_LANH_SAP_HET_HAN', 'PHAT_SINH_CHO_CHAP_THUAN'] },
  { ma: 'GLC-HT-02', tinh: 'HT', kieu: 'DUONG_DO_THI', ten: 'Đường đô thị khu Giả Lập', giaiDoan: 'QUYET_TOAN', soCa: 1, giaTri368Ty: 45, soDong: 55, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_CO_DINH'], nguonVon: 'NSDP', ngayKy: '2025-06-25', cap: 'III', tinhHuong: ['NO_QUA_HAN'] },
  { ma: 'GLC-TH-01', tinh: 'TH', kieu: 'CAO_TOC', ten: 'Gói nền đường và cống cao tốc đoạn Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 3, giaTri368Ty: 880, soDong: 400, hinhThuc: 'LIEN_DANH_DUNG_DAU', tyLe368: 70, phan: ['DON_GIA_DIEU_CHINH', 'TRON_GOI'], nguonVon: 'NSTW', ngayKy: '2025-11-05', cap: 'DAC_BIET', tinhHuong: ['THE_CHAM_CONG_CHO_DUYET', 'MAY_SAP_HET_KIEM_DINH'] },
  { ma: 'GLC-TH-02', tinh: 'TH', kieu: 'CONG_HOP', ten: 'Cống hộp và đường gom khu Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 1, giaTri368Ty: 38, soDong: 60, hinhThuc: 'THAU_PHU_CHO_TONG_THAU', phan: ['DON_GIA_CO_DINH'], nguonVon: 'TU_NHAN', ngayKy: '2026-05-12', cap: 'III', tinhHuong: [] },
  { ma: 'GLC-QB-01', tinh: 'QB', kieu: 'CAU_THEP', ten: 'Cầu dầm thép liên hợp Giả Lập', giaiDoan: 'TAM_DUNG', soCa: 1, giaTri368Ty: 150, soDong: 180, hinhThuc: 'DOC_LAP', phan: ['TRON_GOI'], nguonVon: 'ODA', ngayKy: '2025-01-15', cap: 'II', tinhHuong: ['TAM_DUNG_CHO_MAT_BANG'] },
  { ma: 'GLC-HN-01', tinh: 'HN', kieu: 'HAM_CHUI', ten: 'Hầm chui dân sinh nút Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 3, giaTri368Ty: 120, soDong: 160, hinhThuc: 'THIET_KE_THI_CONG', phan: ['TRON_GOI', 'DON_GIA_DIEU_CHINH'], nguonVon: 'HON_HOP', ngayKy: '2026-07-20', cap: 'II', tinhHuong: ['CHAM_TIEN_DO'] },
  { ma: 'GLC-HP-01', tinh: 'HP', kieu: 'DUONG_DO_THI', ten: 'Đường trục khu cảng Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 2, giaTri368Ty: 250, soDong: 260, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_CO_DINH'], nguonVon: 'NN_NGOAI_DTC', ngayKy: '2025-10-01', cap: 'II', tinhHuong: ['NO_QUA_HAN', 'MAY_THUE_NAM_KHONG'] },
  { ma: 'GLC-QN-01', tinh: 'QN', kieu: 'DUONG_MIEN_NUI', ten: 'Đường và cầu nội bộ khu công nghiệp Giả Lập (EPC)', giaiDoan: 'DANG_THI_CONG', soCa: 2, giaTri368Ty: 52, soDong: 70, hinhThuc: 'EPC', phan: ['TRON_GOI', 'TRON_GOI', 'DON_GIA_CO_DINH', 'THEO_THOI_GIAN'], nguonVon: 'TU_NHAN', ngayKy: '2026-08-15', cap: 'III', tinhHuong: [] },
  { ma: 'GLC-NB-01', tinh: 'NB', kieu: 'CAI_TAO_MAT', ten: 'Cải tạo mặt đường tỉnh lộ Giả Lập', giaiDoan: 'HOAN_THANH_BAO_HANH', soCa: 1, giaTri368Ty: 24, soDong: 45, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_CO_DINH'], nguonVon: 'NSTW', ngayKy: '2024-09-01', cap: 'III', tinhHuong: [] },
  { ma: 'GLC-LC-01', tinh: 'LC', kieu: 'DUONG_MIEN_NUI', ten: 'Đường cấp III miền núi tuyến Giả Lập', giaiDoan: 'DANG_THI_CONG', soCa: 2, giaTri368Ty: 210, soDong: 240, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_DIEU_CHINH'], nguonVon: 'ODA', ngayKy: '2024-11-20', cap: 'III', tinhHuong: ['CHAM_TIEN_DO', 'NO_QUA_HAN', 'VUOT_DINH_MUC_CHAN'] },
  { ma: 'GLC-SL-01', tinh: 'SL', kieu: 'KE', ten: 'Kè và đường ven suối Giả Lập', giaiDoan: 'QUYET_TOAN', soCa: 1, giaTri368Ty: 30, soDong: 50, hinhThuc: 'DOC_LAP', phan: ['TRON_GOI'], nguonVon: 'NSDP', ngayKy: '2025-12-15', cap: 'IV', tinhHuong: [] },
  { ma: 'GLC-DB-01', tinh: 'DB', kieu: 'DUONG_MIEN_NUI', ten: 'Đường cấp IV liên xã Giả Lập', giaiDoan: 'MOI_KY', soCa: 1, giaTri368Ty: 80, soDong: 120, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_DIEU_CHINH'], nguonVon: 'NSTW', ngayKy: '2026-10-25', cap: 'IV', tinhHuong: [] },
  { ma: 'GLC-BG-01', tinh: 'BG', kieu: 'CAU_DUL', ten: 'Cầu dầm bê tông dự ứng lực xã Giả Lập', giaiDoan: 'MOI_KY', soCa: 1, giaTri368Ty: 18, soDong: 50, hinhThuc: 'DOC_LAP', phan: ['TRON_GOI'], nguonVon: 'HON_HOP', ngayKy: '2026-11-10', cap: 'III', tinhHuong: [] },
  { ma: 'GLC-DL-01', tinh: 'DL', kieu: 'NANG_CAP_QL', ten: 'Nâng cấp quốc lộ theo hình thức BOT đoạn Giả Lập', giaiDoan: 'DU_THAU', soCa: 2, giaTri368Ty: 600, soDong: 320, hinhThuc: 'DOC_LAP', phan: ['DON_GIA_DIEU_CHINH'], nguonVon: 'PPP_BOT', ngayKy: null, cap: 'I', tinhHuong: [] },
  { ma: 'GLC-QT-01', tinh: 'QT', kieu: 'CAU_DAN_SINH', ten: 'Cầu dân sinh và đường dẫn thôn Giả Lập', giaiDoan: 'DU_THAU', soCa: 1, giaTri368Ty: 10, soDong: 40, hinhThuc: 'DOC_LAP', phan: ['TRON_GOI'], nguonVon: 'NSDP', ngayKy: null, cap: 'IV', tinhHuong: [] },
];

const TEN_KIEU = {
  CAU_DUL: 'Cầu dầm bê tông dự ứng lực', CAU_THEP: 'Cầu dầm thép liên hợp', CAU_VUOT: 'Cầu vượt nút giao', CAU_DAN_SINH: 'Cầu dân sinh',
  DUONG_MIEN_NUI: 'Đường miền núi', DUONG_DO_THI: 'Đường đô thị', NANG_CAP_QL: 'Nâng cấp quốc lộ', CAO_TOC: 'Đường cao tốc (gói nhỏ)',
  CAI_TAO_MAT: 'Cải tạo mặt đường', KE: 'Kè chống sạt lở', HAM_CHUI: 'Hầm chui dân sinh', CONG_HOP: 'Cống hộp',
};
const TEN_GIA = { TRON_GOI: 'trọn gói', DON_GIA_CO_DINH: 'đơn giá cố định', DON_GIA_DIEU_CHINH: 'đơn giá điều chỉnh', THEO_THOI_GIAN: 'theo thời gian' };

// Mẫu công việc theo loại hạng mục: [mã hiệu tự đặt, nội dung, đơn vị, khối lượng min–max, đơn giá giả lập].
const MAU_CONG_VIEC = {
  TRU: [['GLC.CK1', 'Cọc khoan nhồi D1200', 'm', 120, 420, 9_650_000], ['GLC.BT2', 'Bê tông bệ trụ C30', 'm3', 80, 260, 2_280_000], ['GLC.BT3', 'Bê tông thân trụ C35', 'm3', 60, 220, 2_420_000], ['GLC.CT1', 'Cốt thép thân trụ D>18', 'tấn', 8, 40, 26_300_000], ['GLC.BT4', 'Bê tông xà mũ C35', 'm3', 20, 70, 2_510_000]],
  MO: [['GLC.CK1', 'Cọc khoan nhồi D1000', 'm', 100, 300, 8_450_000], ['GLC.BT1', 'Bê tông mố C30', 'm3', 120, 380, 2_290_000], ['GLC.CT2', 'Cốt thép mố D≤18', 'tấn', 10, 45, 25_900_000], ['GLC.DD1', 'Đắp đất sau mố K98', 'm3', 400, 1500, 168_000]],
  NHIP: [['GLC.DL1', 'Dầm Super T dự ứng lực L=38m', 'phiến', 5, 10, 1_065_000_000], ['GLC.BT5', 'Bê tông bản mặt cầu C40', 'm3', 90, 240, 2_740_000], ['GLC.CT3', 'Cốt thép bản mặt cầu', 'tấn', 15, 45, 26_800_000], ['GLC.GC1', 'Gối cầu cao su cốt bản thép', 'cái', 10, 24, 18_500_000], ['GLC.KC1', 'Khe co giãn răng lược', 'm', 10, 24, 14_200_000]],
  NHIP_THEP: [['GLC.DT1', 'Dầm thép tổ hợp liên hợp', 'tấn', 80, 260, 48_500_000], ['GLC.BT5', 'Bê tông bản mặt cầu C40', 'm3', 90, 240, 2_740_000], ['GLC.SN1', 'Sơn bảo vệ kết cấu thép', 'm2', 800, 2400, 285_000], ['GLC.GC2', 'Gối cầu chậu', 'cái', 4, 8, 96_000_000]],
  DOAN_TUYEN: [['GLC.DO1', 'Đào nền đường đất cấp III', 'm3', 2000, 12000, 72_000], ['GLC.DA1', 'Đắp nền đường K95', 'm3', 3000, 15000, 128_000], ['GLC.CP1', 'Móng cấp phối đá dăm loại II', 'm3', 600, 2600, 415_000], ['GLC.CP2', 'Móng cấp phối đá dăm loại I', 'm3', 500, 2200, 462_000], ['GLC.TN1', 'Tưới nhựa thấm bám 1,0 kg/m2', 'm2', 4000, 14000, 21_500], ['GLC.BN1', 'Bê tông nhựa chặt 12,5 dày 7 cm', 'm2', 4000, 14000, 216_000], ['GLC.RA1', 'Rãnh dọc bê tông', 'm', 300, 1000, 1_150_000], ['GLC.ATG', 'Hộ lan tôn lượn sóng', 'm', 100, 600, 980_000]],
  CAI_TAO: [['GLC.CO1', 'Cào bóc mặt đường cũ dày 5 cm', 'm2', 3000, 12000, 38_000], ['GLC.BN2', 'Bê tông nhựa chặt 19 dày 6 cm', 'm2', 3000, 12000, 192_000], ['GLC.TN1', 'Tưới nhựa dính bám 0,5 kg/m2', 'm2', 3000, 12000, 12_800], ['GLC.SK1', 'Sơn kẻ đường nhiệt dẻo', 'm2', 300, 1200, 255_000]],
  KE: [['GLC.DK1', 'Đào móng kè', 'm3', 800, 3000, 85_000], ['GLC.TH1', 'Thảm đá chân kè', 'm2', 300, 1200, 680_000], ['GLC.BK1', 'Bê tông thân kè C25', 'm3', 200, 900, 1_980_000], ['GLC.VD1', 'Vải địa kỹ thuật', 'm2', 1000, 4000, 32_000], ['GLC.CC1', 'Cọc bê tông cốt thép 30x30', 'm', 300, 1500, 395_000]],
  CAU_KIEN: [['GLC.DO2', 'Đào hố móng bằng máy', 'm3', 1500, 6000, 92_000], ['GLC.CV1', 'Cọc ván thép tạm', 'tấn', 40, 160, 6_800_000], ['GLC.BT6', 'Bê tông kết cấu hầm C35', 'm3', 400, 1600, 2_480_000], ['GLC.CT4', 'Cốt thép kết cấu hầm', 'tấn', 60, 260, 25_700_000], ['GLC.CN1', 'Chống thấm màng khò nóng', 'm2', 800, 3000, 245_000]],
  CONG: [['GLC.CH1', 'Cống hộp BTCT 2x2 m đúc sẵn', 'm', 30, 140, 18_900_000], ['GLC.CT5', 'Cống tròn D1500', 'm', 30, 120, 7_450_000], ['GLC.DO3', 'Đào móng cống', 'm3', 300, 1200, 88_000], ['GLC.DA2', 'Đắp hoàn trả K95', 'm3', 300, 1200, 132_000]],
  THIET_KE: [['GLC.TK1', 'Khảo sát địa hình, địa chất', 'gói', 1, 1, 0], ['GLC.TK2', 'Thiết kế bản vẽ thi công', 'gói', 1, 1, 0]],
  MUA_SAM: [['GLC.MS1', 'Cung cấp thiết bị chiếu sáng', 'bộ', 20, 60, 42_000_000], ['GLC.MS2', 'Cung cấp trạm biến áp hợp bộ', 'trạm', 1, 2, 1_250_000_000]],
  CHUYEN_GIA: [['GLC.CG1', 'Chuyên gia quản lý dự án', 'tháng', 6, 18, 65_000_000], ['GLC.CG2', 'Kỹ sư giám sát an toàn', 'tháng', 6, 18, 38_000_000]],
};

// Khoảng 120 vật tư cầu đường (docs/59 mục 2): [nhóm, tên, đơn vị].
function danhMucVatTu() {
  const ds = [];
  const add = (nhom, ten, donVi) => ds.push({ nhom, ten, donVi });
  for (const x of ['PCB30 bao', 'PCB40 bao', 'PCB40 rời', 'PC40 rời', 'PC50 rời', 'bền sun phát PCB40']) add('XI_MANG', `Xi măng ${x}`, 'tấn');
  for (const d of [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32]) add('THEP', `Thép ${d <= 8 ? 'cuộn CB240' : 'thanh vằn CB400'} D${d}`, 'tấn');
  for (const x of ['thép tấm 10 mm', 'thép tấm 20 mm', 'thép hình I400', 'thép hình U200', 'thép góc L100']) add('THEP', x[0].toUpperCase() + x.slice(1), 'tấn');
  for (const x of ['Cáp dự ứng lực 12,7 mm', 'Cáp dự ứng lực 15,2 mm', 'Neo cáp 12 tao', 'Neo cáp 19 tao', 'Ống gen tôn D80']) add('DU_UNG_LUC', x, x.startsWith('Neo') ? 'bộ' : x.startsWith('Ống') ? 'm' : 'tấn');
  for (const x of ['Gối cầu cao su cốt bản thép 300x400', 'Gối cầu cao su cốt bản thép 400x500', 'Gối cầu chậu 3000 kN', 'Gối cầu chậu 5000 kN']) add('GOI_CAU', x, 'cái');
  for (const x of ['Khe co giãn cao su', 'Khe co giãn răng lược', 'Khe co giãn ray thép']) add('KHE_CO_GIAN', x, 'm');
  for (const x of ['Đá 1x2', 'Đá 2x4', 'Đá 4x6', 'Đá hộc', 'Đá mạt', 'Đá 0,5x1']) add('DA', x, 'm3');
  for (const x of ['Cát vàng', 'Cát đen đắp nền', 'Cát nghiền']) add('CAT', x, 'm3');
  for (const x of ['Cấp phối đá dăm loại I', 'Cấp phối đá dăm loại II', 'Cấp phối thiên nhiên', 'Đất đắp K95', 'Đất đắp K98']) add('CAP_PHOI', x, 'm3');
  for (const x of ['Nhựa đường 60/70', 'Nhũ tương nhựa CRS-1', 'Nhựa lỏng MC70', 'Nhựa đường polime PMB']) add('NHUA', x, 'tấn');
  for (const x of ['Bê tông nhựa chặt 12,5', 'Bê tông nhựa chặt 19', 'Bê tông nhựa rỗng 25', 'Bê tông nhựa polime']) add('BE_TONG_NHUA', x, 'tấn');
  for (const x of ['C25', 'C30', 'C35', 'C40', 'C50']) add('BE_TONG_TP', `Bê tông thương phẩm ${x}`, 'm3');
  for (const x of ['Phụ gia siêu dẻo', 'Phụ gia chậm đông kết', 'Phụ gia trương nở vữa bơm cáp', 'Phụ gia chống thấm', 'Phụ gia đông cứng nhanh', 'Chất bảo dưỡng bê tông']) add('PHU_GIA', x, 'kg');
  for (const x of ['Cọc BTCT 30x30', 'Cọc BTCT 35x35', 'Cọc BTCT 40x40', 'Cọc ống ly tâm D600', 'Cọc ván thép Larsen IV']) add('COC', x, x.includes('Larsen') ? 'tấn' : 'm');
  for (const x of ['D600', 'D800', 'D1000', 'D1250', 'D1500', 'D2000']) add('ONG_CONG', `Ống cống BTCT ${x}`, 'm');
  for (const x of ['1,5x1,5 m', '2x2 m', '3x3 m']) add('ONG_CONG', `Đốt cống hộp đúc sẵn ${x}`, 'đốt');
  for (const x of ['Biển báo tròn D70', 'Biển báo tam giác A70', 'Biển chỉ dẫn 1,2x0,8 m', 'Cột biển báo thép mạ kẽm', 'Cọc tiêu bê tông', 'Đinh phản quang', 'Tiêu phản quang', 'Biển báo công trường']) add('AN_TOAN_GT', x, 'cái');
  for (const x of ['Sơn kẻ đường nhiệt dẻo trắng', 'Sơn kẻ đường nhiệt dẻo vàng', 'Hạt bi phản quang', 'Sơn lót gốc nhựa']) add('SON', x, 'kg');
  for (const x of ['Hộ lan tôn lượn sóng', 'Cột hộ lan thép', 'Lưới chắn đá']) add('HO_LAN', x, 'm');
  for (const x of ['Vải địa kỹ thuật 12 kN/m', 'Vải địa kỹ thuật 25 kN/m', 'Bấc thấm', 'Rọ đá mạ kẽm 2x1x1', 'Thảm đá 5x2x0,3']) add('DIA_KY_THUAT', x, x.startsWith('Rọ') || x.startsWith('Thảm') ? 'cái' : 'm2');
  for (const x of ['Ván ép cốp pha phủ phim', 'Gỗ chống cốp pha', 'Cốp pha thép định hình', 'Giáo chống tổ hợp']) add('COP_PHA', x, x.startsWith('Gỗ') ? 'm3' : x.startsWith('Ván') ? 'tấm' : 'tấn');
  for (const x of ['Que hàn E42', 'Dây thép buộc 1 mm', 'Đinh các loại', 'Bu lông cường độ cao M22']) add('PHU_KIEN', x, 'kg');
  for (const x of ['Dầu diesel', 'Xăng RON 95', 'Dầu nhớt động cơ', 'Dầu thủy lực']) add('NHIEN_LIEU', x, 'lít');
  for (const x of ['Màng chống thấm khò nóng', 'Vữa không co ngót', 'Ống nhựa thoát nước D110', 'Ống thép dẫn hướng cọc khoan']) add('KHAC', x, x.startsWith('Màng') ? 'm2' : x.startsWith('Vữa') ? 'tấn' : 'm');
  return ds.map((v, i) => ({ ma: `GLC-VT-${pad(i + 1, 3)}`, ...v }));
}

const LOAI_MAY = [
  ['MAY_DAO', 'Máy đào bánh xích 1,25 m3', 10, 'GIO', 680_000, 18, false],
  ['MAY_UI', 'Máy ủi 110 CV', 4, 'GIO', 620_000, 15, false],
  ['LU_RUNG', 'Lu rung 25 tấn', 6, 'GIO', 520_000, 12, false],
  ['LU_LOP', 'Lu bánh lốp 16 tấn', 4, 'GIO', 480_000, 10, false],
  ['MAY_RAI', 'Máy rải bê tông nhựa', 3, 'GIO', 950_000, 20, false],
  ['O_TO_TU_DO', 'Ô tô tự đổ 15 tấn', 12, 'CA', 2_600_000, 0, true],
  ['CAN_CAU', 'Cần cẩu bánh xích 50 tấn', 4, 'CA', 6_500_000, 0, true],
  ['KHOAN_COC', 'Máy khoan cọc nhồi', 4, 'CA', 9_800_000, 0, true],
  ['TRAM_TRON', 'Trạm trộn bê tông 60 m3/h', 2, 'CA', 7_200_000, 0, true],
  ['MAY_PHAT', 'Máy phát điện 250 kVA', 4, 'GIO', 310_000, 35, false],
  ['XE_BON', 'Xe bồn trộn bê tông 7 m3', 5, 'CA', 2_900_000, 0, true],
  ['BOM_BT', 'Máy bơm bê tông', 2, 'CA', 4_800_000, 0, true],
];

// ---------------------------------------------------------------- bộ sinh chính
// GY-0002b (docs/66 mục 1; docs/67 mục 3.2): bảng ánh xạ nhân viên giả lập vào cây đơn vị của mẫu cấu hình (app/server/config-templates/
// mau-368.json, phần toChuc). Là cấu hình của dữ liệu giả lập — bộ nạp chỉ đọc bảng này, không viết cứng phòng, đội nào.
// Thứ tự tra: theoMaNhanVien (giám đốc dự án cụm, đội trưởng) → công trường theo dự án đầu tiên (theoDuAn) → theo phòng ban (theoPhongBan).
const DON_VI_THEO_PHONG_BAN = { BGD: 'CTY368', KH_KT: 'PTH', HOP_DONG: 'PTH', VAT_TU_THIET_BI: 'PTH', AN_TOAN: 'PTH', PHAP_CHE: 'PTH', TC_KT: 'PTC', TC_HC: 'PTC' };
const DOI_THEO_DU_AN = {
  'GLC-NA-01': 'DOI01', 'GLC-NA-05': 'DOI01', 'GLC-NA-02': 'DOI02', 'GLC-NA-04': 'DOI02', 'GLC-NA-03': 'DOI03', 'GLC-HT-01': 'DOI04', 'GLC-HT-02': 'DOI04',
  'GLC-QB-01': 'DOI05', 'GLC-QT-01': 'DOI05', 'GLC-DL-01': 'DOI05', 'GLC-TH-01': 'DOI06', 'GLC-TH-02': 'DOI06', 'GLC-NB-01': 'DOI06', 'GLC-HN-01': 'DOI07',
  'GLC-HP-01': 'DOI08', 'GLC-BG-01': 'DOI08', 'GLC-QN-01': 'DOI09', 'GLC-LC-01': 'DOI10', 'GLC-SL-01': 'DOI10', 'GLC-DB-01': 'DOI10',
};
const KHU_VUC_THEO_CUM = ['BDH-NAM', 'BDH-NAM', 'BDH-BAC', 'BDH-BAC'];
const LOAI_NHAN_VIEN_THEO_KHOI = { BAN_GIAM_DOC: 'VAN_PHONG', VAN_PHONG: 'VAN_PHONG', CONG_TRUONG: 'GIAN_TIEP_CONG_TRUONG' };
// GD-22c: kho hồ sơ năng lực (công trình đã làm — số giả lập), trạm trộn thứ hai và xe chở đất cho các dự án Nghệ An (fake-company-capability.ts).
const NANG_LUC_VAN_CHUYEN = {
  ghiChu: 'GD-22c: công trình đã làm cho kho hồ sơ năng lực (số giả lập, không phải công trình thật), trạm trộn thứ hai cấp bê tông cho các dự án Nghệ An và xe chở đất cho dự án chưa có ô tô tự đổ điều động.',
  congTrinhDaLam: [
    { ma: 'GLC-NL-01', ten: 'Cầu Bến Giả qua sông Lam (giả lập)', tenChuDauTu: 'Ban quản lý dự án giao thông tỉnh Giả Lập (giả lập)', loaiCongTrinh: 'CAU', capCongTrinh: 'II', diaDiem: 'Huyện Thanh Chương, tỉnh Nghệ An (giả lập)', vaiTro: 'THAU_CHINH', giaTriHopDong: '186450000000', giaTriPhan368: '186450000000', namKhoiCong: 2019, namHoanThanh: 2021, ghiChu: 'Chỉ huy trưởng: Nguyễn Văn Giả (giả lập). Cầu dầm Super-T 5 nhịp 40 m (giả lập).', duocDung: true },
    { ma: 'GLC-NL-02', ten: 'Nâng cấp quốc lộ đoạn Km120–Km138 tuyến Giả Lập (giả lập)', tenChuDauTu: 'Cục Đường bộ khu vực Giả Lập (giả lập)', loaiCongTrinh: 'DUONG', capCongTrinh: 'III', diaDiem: 'Tỉnh Hà Tĩnh (giả lập)', vaiTro: 'THANH_VIEN_LIEN_DANH', giaTriHopDong: '412800000000', giaTriPhan368: '247680000000', namKhoiCong: 2020, namHoanThanh: 2022, ghiChu: 'Liên danh 368 – Công ty Giả Lập Hai, phần 368 60% (giả lập). Giám đốc dự án: Trần Thị Giả (giả lập).', duocDung: true },
    { ma: 'GLC-NL-03', ten: 'Nút giao khác mức tỉnh lộ Giả Lập (giả lập)', tenChuDauTu: 'Sở Giao thông vận tải tỉnh Giả Lập (giả lập)', loaiCongTrinh: 'NUT_GIAO', capCongTrinh: 'II', diaDiem: 'Tỉnh Thanh Hóa (giả lập)', vaiTro: 'THAU_CHINH', giaTriHopDong: '238600000000', giaTriPhan368: '238600000000', namKhoiCong: 2021, namHoanThanh: 2023, ghiChu: 'Chỉ huy trưởng: Lê Văn Mẫu (giả lập).', duocDung: true },
    { ma: 'GLC-NL-04', ten: 'Hạ tầng kỹ thuật khu tái định cư Giả Lập (giả lập)', tenChuDauTu: 'UBND huyện Giả Lập (giả lập)', loaiCongTrinh: 'HA_TANG_KY_THUAT', capCongTrinh: 'III', diaDiem: 'Tỉnh Nghệ An (giả lập)', vaiTro: 'THAU_CHINH', giaTriHopDong: '96350000000', giaTriPhan368: '96350000000', namKhoiCong: 2022, namHoanThanh: 2023, ghiChu: 'Đường nội bộ, thoát nước, cấp nước, chiếu sáng (giả lập).', duocDung: true },
    { ma: 'GLC-NL-05', ten: 'Cầu vượt đường sắt khu Giả Lập (giả lập)', tenChuDauTu: 'Ban quản lý dự án đầu tư xây dựng tỉnh Giả Lập (giả lập)', loaiCongTrinh: 'CAU', capCongTrinh: 'I', diaDiem: 'Tỉnh Ninh Bình (giả lập)', vaiTro: 'THAU_PHU', giaTriHopDong: '154200000000', giaTriPhan368: '61680000000', namKhoiCong: 2022, namHoanThanh: 2024, ghiChu: '368 làm thầu phụ phần mố trụ và kết cấu nhịp (giả lập).', duocDung: true },
    { ma: 'GLC-NL-06', ten: 'Đường giao thông nông thôn liên xã Giả Lập (giả lập)', tenChuDauTu: 'UBND xã Giả Lập (giả lập)', loaiCongTrinh: 'DUONG', capCongTrinh: 'IV', diaDiem: 'Tỉnh Quảng Bình (giả lập)', vaiTro: 'THAU_CHINH', giaTriHopDong: '28750000000', giaTriPhan368: '28750000000', namKhoiCong: 2017, namHoanThanh: 2018, ghiChu: 'Hồ sơ nghiệm thu bản gốc chưa tìm được, chưa cho phép dùng cho dự thầu (giả lập).', duocDung: false },
  ],
  tramTron: { ma: 'GLC-TT-02', ten: 'Trạm trộn bê tông xi măng Nghệ An (giả lập)', kho: 'GLC-KHO-TRAM-NA', tenKho: 'Kho nguyên liệu trạm trộn Nghệ An (giả lập)', diaDiem: 'Khu vực Quỳnh Lưu, tỉnh Nghệ An (giả lập)', duAn: ['GLC-NA-01', 'GLC-NA-02', 'GLC-NA-03', 'GLC-NA-04'] },
  xeChoDat: 'GLC-MAY-034',
};

export function taoCongTy(hatGiong = HAT_GIONG_MAC_DINH) {
  const r = taoRng(hatGiong);
  const daDungTen = new Set();
  const tenNguoi = (nu = r.chance(0.25)) => {
    for (;;) {
      const ten = `${r.pick(HO)} ${nu ? r.pick(DEM_NU) : r.pick(DEM_NAM)} ${nu ? r.pick(TEN_NU) : r.pick(TEN_NAM)}`;
      if (!daDungTen.has(ten)) { daDungTen.add(ten); return ten; }
    }
  };
  let soMst = 0;
  const mst = () => `0010${pad(++soMst, 6)}`; // bắt đầu "00", không trùng bộ M1 (0000000001–0000000368)

  // ---- đối tác (docs/59 mục 2). Pháp nhân 368 dùng lại đối tác GL-XL368 của bộ M1.
  const doiTac = [{ khoa: 'xl368', ma: 'GL-XL368', ten: 'Công ty CP Xây lắp 368 (giả lập)', maSoThue: '0000000368', vaiTro: ['THANH_VIEN_LIEN_DANH'], laPhapNhan368: true, dungLaiBoM1: true }];
  const tenHy = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi', 'Omicron', 'Pi', 'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega'];
  const themDoiTac = (prefix, n, tenFn, vaiTro, them = {}) => {
    const keys = [];
    for (let i = 1; i <= n; i++) {
      const khoa = `${prefix}${pad(i)}`;
      doiTac.push({ khoa, ma: `GLC-${prefix.toUpperCase()}-${pad(i)}`, ten: tenFn(i), maSoThue: mst(), vaiTro, ...them });
      keys.push(khoa);
    }
    return keys;
  };
  // Chủ đầu tư cùng địa phương với dự án (GL-7): mỗi tỉnh/thành phố có dự án vốn nhà nước một ban QLDA của chính địa
  // phương đó; dự án vốn tư nhân một công ty đầu tư hạ tầng mang tên địa phương. Thứ tự: các ban theo thứ tự xuất hiện
  // trong DU_AN, rồi các công ty tư nhân.
  const loaiChuDauTu = (d) => (d.nguonVon === 'TU_NHAN' ? 'TU_NHAN' : 'BAN');
  const dsChuDauTu = [];
  for (const loai of ['BAN', 'TU_NHAN']) {
    for (const d of DU_AN) if (loaiChuDauTu(d) === loai && !dsChuDauTu.some((x) => x.loai === loai && x.tinh === d.tinh)) dsChuDauTu.push({ loai, tinh: d.tinh });
  }
  const chuDauTu = themDoiTac('cdt', dsChuDauTu.length, (i) => {
    const { loai, tinh } = dsChuDauTu[i - 1];
    return loai === 'BAN' ? `Ban QLDA đầu tư xây dựng công trình giao thông ${TINH[tinh].tenDayDu} giả lập` : `Công ty Đầu tư hạ tầng ${TINH[tinh].ten} giả lập ${tenHy[i]}`;
  }, ['CHU_DAU_TU', 'BAN_QUAN_LY']);
  const chuDauTuCua = (d) => chuDauTu[dsChuDauTu.findIndex((x) => x.loai === loaiChuDauTu(d) && x.tinh === d.tinh)];
  const thauPhu = themDoiTac('tp', 10, (i) => `Công ty Thi công chuyên ngành giả lập ${tenHy[i + 2]}`, ['THAU_PHU']);
  const nhaCungCap = themDoiTac('ncc', 20, (i) => `Công ty ${['Vật liệu xây dựng', 'Thép', 'Xi măng', 'Nhựa đường', 'Cho thuê máy', 'Đá xây dựng', 'Dầm cầu', 'Thiết bị cầu'][i % 8]} giả lập ${tenHy[(i + 5) % tenHy.length]} ${i}`, ['NHA_CUNG_CAP']);
  const nganHang = themDoiTac('nh', 3, (i) => `Ngân hàng giả lập ${['Thịnh Phát', 'An Bình Giả', 'Phương Nam Giả'][i - 1]}`, ['NGAN_HANG']);
  const tuVan = themDoiTac('tv', 2, (i) => `Công ty Tư vấn giám sát giả lập ${['Vega', 'Orion'][i - 1]}`, ['TU_VAN']);
  const lienDanh = themDoiTac('ld', 3, (i) => `Tổng công ty Xây dựng công trình giả lập ${['Sao Bắc', 'Hồng Lĩnh', 'Trường Sơn'][i - 1]}`, ['THANH_VIEN_LIEN_DANH']);
  const nccChoThueMay = nhaCungCap.filter((_, i) => (i + 1) % 8 === 4);
  const hanMucNganHang = nganHang.map((k, i) => ({ nganHang: k, hanMuc: String([800, 500, 300][i] * 1_000_000_000) }));

  // ---- nhân viên (~100) và tài khoản (~45)
  const nhanVien = [];
  const themNV = (khoi, phongBan, chucDanh, them = {}) => {
    const nv = { ma: `GLC-NV-${pad(nhanVien.length + 1, 3)}`, hoTen: tenNguoi(them.nu), khoi, phongBan, chucDanh, duAn: [], ...them };
    delete nv.nu;
    nhanVien.push(nv);
    return nv;
  };
  themNV('BAN_GIAM_DOC', 'BGD', 'Tổng giám đốc', { nu: false });
  for (const x of ['Phó tổng giám đốc phụ trách thi công', 'Phó tổng giám đốc phụ trách kinh tế – kế hoạch', 'Phó tổng giám đốc phụ trách thiết bị – vật tư']) themNV('BAN_GIAM_DOC', 'BGD', x);
  const vanPhong = [
    ['KH_KT', ['Trưởng phòng kế hoạch – kỹ thuật', 'Phó phòng kế hoạch – kỹ thuật', 'Kỹ sư kế hoạch', 'Kỹ sư kế hoạch', 'Kỹ sư dự toán', 'Kỹ sư trắc địa']],
    ['HOP_DONG', ['Trưởng phòng hợp đồng', 'Chuyên viên hợp đồng', 'Chuyên viên hợp đồng', 'Chuyên viên thanh toán']],
    ['TC_KT', ['Kế toán trưởng', 'Kế toán tổng hợp', 'Kế toán công nợ', 'Kế toán thanh toán', 'Kế toán vật tư', 'Thủ quỹ']],
    ['VAT_TU_THIET_BI', ['Trưởng phòng vật tư – thiết bị', 'Chuyên viên vật tư', 'Trưởng trạm trộn', 'Kỹ sư thiết bị', 'Kỹ sư thiết bị']], // M16-1: một chuyên viên vật tư thành trưởng trạm trộn
    ['TC_HC', ['Trưởng phòng tổ chức – hành chính', 'Chuyên viên nhân sự', 'Văn thư']],
    ['PHAP_CHE', ['Chuyên viên pháp chế']],
    ['AN_TOAN', ['Trưởng ban an toàn']],
  ];
  for (const [pb, ds] of vanPhong) for (const cd of ds) themNV('VAN_PHONG', pb, cd);

  // Công trường: giám đốc dự án theo cụm, nhân sự theo dự án (một số người phụ trách 2 dự án gần nhau).
  const coCongTruong = DU_AN.filter((d) => ['DANG_THI_CONG', 'TAM_DUNG', 'MOI_KY'].includes(d.giaiDoan));
  const cum = [['GLC-NA-01', 'GLC-NA-02', 'GLC-NA-03', 'GLC-NA-04', 'GLC-NA-05'], ['GLC-HT-01', 'GLC-HT-02', 'GLC-QB-01', 'GLC-QT-01'], ['GLC-TH-01', 'GLC-TH-02', 'GLC-NB-01', 'GLC-HN-01', 'GLC-HP-01', 'GLC-QN-01', 'GLC-BG-01'], ['GLC-LC-01', 'GLC-SL-01', 'GLC-DB-01', 'GLC-DL-01']];
  const gdda = cum.map((ds, i) => themNV('CONG_TRUONG', 'CONG_TRUONG', `Giám đốc dự án cụm ${i + 1}`, { duAn: ds }));
  const ghep = { 'GLC-NA-04': 'GLC-NA-02', 'GLC-TH-02': 'GLC-NB-01', 'GLC-BG-01': 'GLC-HP-01', 'GLC-DB-01': 'GLC-LC-01' }; // dùng chung CHT, thủ kho, an toàn
  const nhanSuDuAn = {};
  for (const d of coCongTruong) {
    const chung = ghep[d.ma] && nhanSuDuAn[ghep[d.ma]];
    const lon = d.giaTri368Ty >= 200;
    const chuaKhoiCong = d.giaiDoan !== 'DANG_THI_CONG';
    const cht = chung ? chung.chiHuyTruong : themNV('CONG_TRUONG', 'CONG_TRUONG', 'Chỉ huy trưởng công trường');
    const soKt = chuaKhoiCong ? 1 : lon ? 3 : d.giaTri368Ty >= 80 ? 2 : 1;
    const kyThuat = Array.from({ length: soKt }, () => themNV('CONG_TRUONG', 'CONG_TRUONG', 'Kỹ thuật hiện trường'));
    const thuKho = chuaKhoiCong ? null : chung ? chung.thuKho : themNV('CONG_TRUONG', 'CONG_TRUONG', 'Thủ kho công trường');
    const anToan = chuaKhoiCong ? null : chung ? chung.anToan : themNV('CONG_TRUONG', 'CONG_TRUONG', 'Cán bộ an toàn');
    nhanSuDuAn[d.ma] = { chiHuyTruong: cht, kyThuat, thuKho, anToan };
  }
  // Dự án đã xong (bảo hành, quyết toán): một kỹ thuật theo dõi; dự thầu: dùng phòng kế hoạch.
  for (const d of DU_AN.filter((x) => ['HOAN_THANH_BAO_HANH', 'QUYET_TOAN'].includes(x.giaiDoan))) {
    nhanSuDuAn[d.ma] = { chiHuyTruong: null, kyThuat: [themNV('CONG_TRUONG', 'CONG_TRUONG', d.giaiDoan === 'QUYET_TOAN' ? 'Kỹ sư hồ sơ quyết toán' : 'Kỹ thuật theo dõi bảo hành')], thuKho: null, anToan: null };
  }
  // Đội trưởng của các tổ 368, kỹ sư thí nghiệm, trắc địa công trường — cho đủ khối công trường ~70 người.
  const doiTruong = Array.from({ length: 6 }, () => themNV('CONG_TRUONG', 'CONG_TRUONG', 'Đội trưởng thi công'));
  while (nhanVien.filter((n) => n.khoi === 'CONG_TRUONG').length < 70) themNV('CONG_TRUONG', 'CONG_TRUONG', r.pick(['Kỹ sư thí nghiệm hiện trường', 'Kỹ thuật trắc địa công trường', 'Nhân viên kinh tế công trường']));
  for (const [maDuAn, ns] of Object.entries(nhanSuDuAn)) {
    for (const nv of [ns.chiHuyTruong, ...ns.kyThuat, ns.thuKho, ns.anToan]) if (nv && !nv.duAn.includes(maDuAn)) nv.duAn.push(maDuAn);
  }
  const tim = (chucDanh, thu = 0) => nhanVien.filter((n) => n.chucDanh === chucDanh)[thu];

  const nguoiDung = [];
  const tk = (tenDangNhap, nv, vaiTro, them = {}) => nguoiDung.push({ tenDangNhap: `${tenDangNhap}.gialap`, hoTen: nv ? nv.hoTen : them.hoTen, maNhanVien: nv ? nv.ma : null, vaiTro, toanCongTy: false, duAn: [], ...them });
  tk('qt.cty', tim('Chuyên viên nhân sự'), 'QUAN_TRI', { toanCongTy: true });
  tk('tgd.cty', tim('Tổng giám đốc'), 'BAN_GIAM_DOC', { toanCongTy: true });
  tk('pgd.thicong', tim('Phó tổng giám đốc phụ trách thi công'), 'BAN_GIAM_DOC', { toanCongTy: true });
  tk('ktt.cty', tim('Kế toán trưởng'), 'KE_TOAN_TRUONG', { toanCongTy: true });
  tk('ketoan.tonghop', tim('Kế toán tổng hợp'), 'KE_TOAN', { toanCongTy: true });
  tk('ketoan.congno', tim('Kế toán công nợ'), 'KE_TOAN', { toanCongTy: true });
  tk('ketoan.na', tim('Kế toán thanh toán'), 'KE_TOAN', { duAn: cum[0].filter((m) => m !== 'GLC-NA-05') });
  tk('phapche.cty', tim('Chuyên viên pháp chế'), 'PHAP_CHE', { toanCongTy: true });
  tk('hopdong.tp', tim('Trưởng phòng hợp đồng'), 'PHONG_HOP_DONG', { toanCongTy: true });
  tk('hopdong.cv', tim('Chuyên viên hợp đồng'), 'PHONG_HOP_DONG', { duAn: [...cum[0], ...cum[1]] });
  tk('vattu.tp', tim('Trưởng phòng vật tư – thiết bị'), 'PHONG_VAT_TU', { toanCongTy: true });
  tk('vattu.cv', tim('Chuyên viên vật tư'), 'PHONG_VAT_TU', { duAn: cum[2] });
  tk('thietbi.ks1', tim('Kỹ sư thiết bị'), 'PHONG_THIET_BI', { toanCongTy: true });
  tk('thietbi.ks2', tim('Kỹ sư thiết bị', 1), 'PHONG_THIET_BI', { duAn: [...cum[0], ...cum[1]] });
  tk('tramtron', tim('Trưởng trạm trộn'), 'TRAM_TRUONG', { toanCongTy: true }); // M16-1 (docs/51 mục M16.5)
  tk('kehoach.dauthau', tim('Kỹ sư kế hoạch'), 'PHONG_KE_HOACH', { toanCongTy: true }); // M17-1 (docs/51 mục M17.5): phòng kế hoạch – đấu thầu
  tk('nhansu.tp', tim('Trưởng phòng tổ chức – hành chính'), 'PHONG_NHAN_SU', { toanCongTy: true }); // M19-1 (docs/52 mục 5): phòng nhân sự
  tk('antoan.tb', tim('Trưởng ban an toàn'), 'CAN_BO_AN_TOAN', { toanCongTy: true }); // M23-1 (docs/56 mục 5): cán bộ an toàn cấp công ty
  tk('vanthu', tim('Văn thư'), 'VAN_THU', { toanCongTy: true }); // M28-1 (docs/61 mục 5): văn thư công ty
  tk('chatluong', tim('Phó phòng kế hoạch – kỹ thuật'), 'CAN_BO_CHAT_LUONG', { toanCongTy: true }); // M31-1 (docs/64 mục 5): cán bộ chất lượng phòng kỹ thuật
  // M32-3 (docs/67 mục 3.2, mục 11 điểm 6, 7): bốn vai trò mới. Bộ giả lập chưa có cây khu vực nên PGĐ khu vực, BĐH khu vực gán theo dự án.
  tk('pgd.thuongtruc', tim('Phó tổng giám đốc phụ trách kinh tế – kế hoạch'), 'PHO_GIAM_DOC_THUONG_TRUC', { toanCongTy: true });
  tk('pgd.khuvuc', tim('Phó tổng giám đốc phụ trách thiết bị – vật tư'), 'PHO_GIAM_DOC_KHU_VUC', { duAn: cum[0] });
  tk('bdh.khuvuc', tim('Kỹ sư dự toán'), 'BAN_DIEU_HANH_KV', { duAn: cum[1] });
  // GY-0042 (phiếu góp ý 24/12): bảng hạn mức của bộ cấu hình mẫu 368 cần Ban điều hành khu vực theo dự án ở cấp 1 (đề xuất vật tư, hóa
  // đơn nhà cung cấp, đơn mua trên 10 triệu), nên mỗi cụm dự án phải có một người giữ vai trò này. Chỉ thêm người cho cụm còn thiếu
  // (cụm 2 đã có bdh.khuvuc), không đổi quyền của vai trò; nhân viên lấy từ người văn phòng chưa có tài khoản.
  tk('bdh.cum1', tim('Kỹ sư kế hoạch', 1), 'BAN_DIEU_HANH_KV', { duAn: cum[0] });
  tk('bdh.cum3', tim('Kỹ sư trắc địa'), 'BAN_DIEU_HANH_KV', { duAn: cum[2] });
  tk('bdh.cum4', tim('Chuyên viên hợp đồng', 1), 'BAN_DIEU_HANH_KV', { duAn: cum[3] });
  // GY-0042 (rà cụm khác cùng lỗi): nhánh "PGĐ khu vực" của đơn mua trên 20 triệu cũng tính theo dự án, mà pgd.khuvuc chỉ giữ cụm 1.
  tk('pgd.khuvuc2', tim('Chuyên viên thanh toán'), 'PHO_GIAM_DOC_KHU_VUC', { duAn: [...cum[1], ...cum[2], ...cum[3]] });
  tk('tonghop.tp', tim('Trưởng phòng kế hoạch – kỹ thuật'), 'PHONG_TONG_HOP', { toanCongTy: true });
  gdda.forEach((nv, i) => tk(`gdda.cum${i + 1}`, nv, 'GIAM_DOC_DU_AN', { duAn: nv.duAn }));
  const daCoTk = new Set();
  const duAnThiCong = DU_AN.filter((d) => d.giaiDoan === 'DANG_THI_CONG');
  for (const d of duAnThiCong) {
    const ns = nhanSuDuAn[d.ma];
    const slug = d.ma.slice(4).toLowerCase().replace('-', '');
    if (!daCoTk.has(ns.chiHuyTruong.ma)) { daCoTk.add(ns.chiHuyTruong.ma); tk(`cht.${slug}`, ns.chiHuyTruong, 'CHI_HUY_TRUONG', { duAn: ns.chiHuyTruong.duAn }); }
  }
  // Kỹ thuật hiện trường: mỗi dự án đang thi công một người (GL-4e: thêm HP-01, QN-01, LC-01 để mọi dự án thi công có nhật ký);
  // thủ kho: bốn người (một người phụ trách 2 dự án).
  for (const d of duAnThiCong) tk(`kt.${d.ma.slice(4).toLowerCase().replace('-', '')}`, nhanSuDuAn[d.ma].kyThuat[0], 'KY_THUAT_HIEN_TRUONG', { duAn: [d.ma] });
  for (const m of ['GLC-NA-01', 'GLC-NA-02', 'GLC-TH-01', 'GLC-LC-01']) {
    const nv = nhanSuDuAn[m].thuKho;
    tk(`thukho.${m.slice(4).toLowerCase().replace('-', '')}`, nv, 'THU_KHO', { duAn: nv.duAn });
  }
  doiTruong.slice(0, 3).forEach((nv, i) => tk(`doitruong.${i + 1}`, nv, 'DOI_TRUONG', { duAn: [duAnThiCong[i].ma] }));
  // Tài khoản ngoài (luôn theo một dự án, gắn đối tác): chỉ xem / làm việc trong đúng một dự án.
  tk('tvgs.na01', null, 'TU_VAN_GIAM_SAT', { hoTen: 'Tư vấn giám sát giả lập Vega', taiKhoanNgoai: true, doiTac: tuVan[0], duAn: ['GLC-NA-01'] });
  tk('cdt.na01', null, 'CHU_DAU_TU', { hoTen: 'Đại diện chủ đầu tư giả lập', taiKhoanNgoai: true, doiTac: chuDauTuCua(DU_AN.find((d) => d.ma === 'GLC-NA-01')), duAn: ['GLC-NA-01'], chiXem: true });
  tk('thauphu.na01', null, 'THAU_PHU', { hoTen: 'Chỉ huy thầu phụ giả lập', taiKhoanNgoai: true, doiTac: thauPhu[0], duAn: ['GLC-NA-01'] });
  // M8-10 (docs/58 mục G.2): tài khoản nhà cung cấp — cổng báo giá, đơn mua của đúng đối tác mình.
  tk('nhacungcap.na01', null, 'NHA_CUNG_CAP', { hoTen: 'Nhân viên kinh doanh nhà cung cấp giả lập', taiKhoanNgoai: true, doiTac: nhaCungCap[0], duAn: ['GLC-NA-01'] });

  // ---- tổ đội (25) và công nhân (250–350)
  const toDoi = [];
  const congNhan = [];
  const ngheTo = ['BE_TONG', 'COT_THEP', 'COP_PHA', 'NE', 'LAI_MAY', 'KHOAN_COC', 'HAN', 'DIEN', 'PHU'];
  for (let i = 1; i <= 25; i++) {
    const loai = i <= 12 ? 'CUA_368' : i <= 18 ? 'KHOAN' : 'THAU_PHU';
    const ngheChinh = ngheTo[(i - 1) % ngheTo.length];
    const to = {
      ma: `GLC-TO-${pad(i)}`,
      ten: `${loai === 'THAU_PHU' ? 'Tổ thầu phụ' : loai === 'KHOAN' ? 'Tổ khoán' : 'Tổ'} ${TEN_NGHE[ngheChinh].toLowerCase()} số ${i}`,
      loai,
      cheDoChiPhi: loai === 'CUA_368' ? 'THEO_CONG' : 'KHONG_GHI',
      doiTac: loai === 'THAU_PHU' ? thauPhu[(i - 19) % thauPhu.length] : null,
      toTruongNhanVien: loai === 'CUA_368' && i <= doiTruong.length ? doiTruong[i - 1].ma : null,
      ngheChinh,
    };
    toDoi.push(to);
    const soNguoi = r.int(9, 15);
    for (let j = 0; j < soNguoi; j++) {
      const nghe = j < soNguoi * 0.6 ? ngheChinh : r.pick(NGHE);
      congNhan.push({
        ma: `GLC-CN-${pad(congNhan.length + 1, 4)}`,
        hoTen: tenNguoi(r.chance(0.08)),
        to: to.ma,
        nghe,
        bac: nghe === 'PHU' ? r.int(1, 3) : r.int(2, 7),
        loai: loai === 'THAU_PHU' ? 'THAU_PHU' : loai === 'CUA_368' && r.chance(0.7) ? 'BIEN_CHE' : 'THOI_VU',
      });
    }
  }
  // Đơn giá công nội bộ giả lập theo nghề và bậc, có hiệu lực theo ngày (hai mốc).
  const donGiaCong = [];
  for (const [tuNgay, heSo] of [['2025-01-01', 100], ['2026-01-01', 106]]) {
    for (const nghe of NGHE) {
      const goc = nghe === 'PHU' ? 280_000 : nghe === 'LAI_MAY' ? 400_000 : 340_000;
      for (let bac = nghe === 'PHU' ? 1 : 2; bac <= (nghe === 'PHU' ? 3 : 7); bac++) {
        donGiaCong.push({ nghe, bac, donGia: String(Math.round(((goc + bac * 20_000) * heSo) / 100 / 1000) * 1000), tuNgay });
      }
    }
  }

  // ---- máy: ~60 của 368, 15 thuê
  const may = [];
  let soMay = 0;
  for (const [loai, ten, soLuong, donViGia, donGia, dinhMuc, canKiemDinh] of LOAI_MAY) {
    for (let i = 1; i <= soLuong; i++) {
      soMay++;
      may.push({
        ma: `GLC-MAY-${pad(soMay, 3)}`,
        ten: `${ten} số ${i}`,
        loai,
        hang: r.pick(['Hãng giả lập A', 'Hãng giả lập B', 'Hãng giả lập C']),
        namSanXuat: r.int(2012, 2024),
        soHuu: 'CUA_368',
        donViDo: donViGia === 'CA' ? 'CA' : 'GIO_MAY',
        dinhMucNhienLieu: dinhMuc ? String(dinhMuc) : null,
        canKiemDinh,
        // Vài máy sắp hết hạn kiểm định (docs/59 mục 4).
        hanKiemDinh: canKiemDinh ? ngay(soMay % 9 === 0 ? r.int(5, 20) : r.int(60, 400)) : null,
        donGia: String(donGia),
        donViGia,
        trangThai: soMay % 17 === 0 ? 'DANG_SUA' : 'SAN_SANG',
      });
    }
  }
  const mayThue = [];
  for (let i = 1; i <= 15; i++) {
    const [loai, ten, , donViGia, donGia, dinhMuc] = LOAI_MAY[[0, 2, 3, 4, 5, 6, 0, 2, 5, 5, 9, 10, 1, 0, 6][i - 1]];
    const tuNgay = -r.int(30, 150);
    // Máy 3, 7, 11 đang nằm không; máy 2, 9, 14 sắp đến hạn trả.
    const denNgay = [2, 9, 14].includes(i) ? r.int(2, 7) : r.int(20, 120);
    mayThue.push({
      ma: `GLC-MT-${pad(i)}`,
      ten: `${ten} thuê số ${i}`,
      loai,
      soHuu: 'THUE',
      donViDo: donViGia === 'CA' ? 'CA' : 'GIO_MAY',
      dinhMucNhienLieu: dinhMuc ? String(dinhMuc) : null,
      canKiemDinh: donViGia === 'CA',
      hanKiemDinh: donViGia === 'CA' ? ngay(r.int(60, 300)) : null,
      thue: { doiTac: nccChoThueMay[i % nccChoThueMay.length], tuNgay: ngay(tuNgay), denNgay: ngay(denNgay), donGia: String(Math.round((donGia * 1.15) / 1000) * 1000), donViGia, dangNamKhong: [3, 7, 11].includes(i), sapDenHanTra: [2, 9, 14].includes(i) },
    });
  }

  const vatTu = danhMucVatTu();
  const kho = [{ ma: 'GLC-KHO-TONG', ten: 'Kho tổng công ty (giả lập)', loai: 'CONG_TY', duAn: null }];
  for (const d of DU_AN.filter((x) => ['DANG_THI_CONG', 'TAM_DUNG'].includes(x.giaiDoan))) kho.push({ ma: `${d.ma}-KHO`, ten: `Kho công trình ${d.ten}`, loai: 'CONG_TRINH', duAn: d.ma });

  // ---- hai mươi dự án
  const duAn = DU_AN.map((d, idx) => taoDuAn(r, d, idx, { chuDauTuCua, tuVan, lienDanh, thauPhu, nganHang, nhanSuDuAn, gdda }));

  // ---- điều động tổ đội và máy về các dự án đang thi công; cố ý trùng lịch hai máy để bảng điều phối có ô đỏ.
  const dieuDong = [];
  const tos = toDoi.slice();
  const mayCuaCty = may.filter((m) => m.trangThai === 'SAN_SANG');
  let iTo = 0;
  let iMay = 0;
  for (const d of duAnThiCong) {
    const soTo = d.giaTri368Ty >= 200 ? 3 : 2;
    for (let k = 0; k < soTo && iTo < tos.length; k++) dieuDong.push({ loai: 'TO_DOI', ma: tos[iTo++].ma, duAn: d.ma, tuNgay: ngay(-r.int(40, 120)), denNgay: ngay(r.int(30, 200)) });
    const soMayDA = d.giaTri368Ty >= 200 ? 6 : d.giaTri368Ty >= 80 ? 4 : 3;
    for (let k = 0; k < soMayDA && iMay < mayCuaCty.length; k++) dieuDong.push({ loai: 'MAY', ma: mayCuaCty[iMay++].ma, duAn: d.ma, tuNgay: ngay(-r.int(20, 90)), denNgay: ngay(r.int(15, 150)) });
  }
  const mayThueDung = mayThue.filter((m) => !m.thue.dangNamKhong);
  mayThueDung.forEach((m, k) => dieuDong.push({ loai: 'MAY', ma: m.ma, duAn: duAnThiCong[k % duAnThiCong.length].ma, tuNgay: m.thue.tuNgay, denNgay: m.thue.denNgay }));
  for (const [maMay, duAnTrung] of [[mayCuaCty[0].ma, 'GLC-NA-03'], [mayCuaCty[10].ma, 'GLC-LC-01']]) {
    dieuDong.push({ loai: 'MAY', ma: maMay, duAn: duAnTrung, tuNgay: ngay(r.int(3, 6)), denNgay: ngay(r.int(10, 14)), trungLich: true });
  }

  // KT-VT-6 (issue #53): tài khoản GIẢ kiêm nhiệm — mỗi người giữ vai trò khác nhau ở các dự án khác nhau, để bộ kiểm thử
  // Playwright thử menu, việc làm nhanh và trang Hôm nay theo đúng dự án đang chọn. Để riêng khỏi `nguoiDung` (64 tài khoản,
  // mỗi người một vai trò) để không đổi người làm các bước nạp dữ liệu khác. Không dùng bộ sinh số ngẫu nhiên: thêm phần này
  // không làm lệch phần còn lại của tệp. Không có mã nhân viên (không gắn hồ sơ nhân sự).
  const kiemNhiem = [
    { tenDangNhap: 'kiemnhiem.ketoan-doitruong.gialap', hoTen: 'Người kiêm nhiệm giả lập Một', kichBan: 'Kế toán ở dự án A, đội trưởng ở dự án B', vaiTro: [{ vaiTro: 'KE_TOAN', duAn: ['GLC-NA-01'] }, { vaiTro: 'DOI_TRUONG', duAn: ['GLC-NA-02'] }] },
    { tenDangNhap: 'kiemnhiem.gdda-cht.gialap', hoTen: 'Người kiêm nhiệm giả lập Hai', kichBan: 'Giám đốc dự án ở dự án A, chỉ huy trưởng ở dự án B', vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAn: ['GLC-HT-01'] }, { vaiTro: 'CHI_HUY_TRUONG', duAn: ['GLC-TH-01'] }] },
    { tenDangNhap: 'kiemnhiem.antoan-kythuat.gialap', hoTen: 'Người kiêm nhiệm giả lập Ba', kichBan: 'Cán bộ an toàn ở dự án A, kỹ thuật hiện trường ở dự án B', vaiTro: [{ vaiTro: 'CAN_BO_AN_TOAN', duAn: ['GLC-HN-01'] }, { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAn: ['GLC-HP-01'] }] },
  ];

  return {
    ghiChu: 'Dữ liệu GIẢ LẬP "công ty đầy đủ" (docs/59). Tên người, công ty, chủ đầu tư, ngân hàng, số liệu đều là giả. Không có số căn cước, điện thoại, tài khoản.',
    hatGiong,
    congTy: { ten: 'Công ty CP Xây lắp 368 (giả lập)', doiTac: 'xl368' },
    caLamViec: CA_LAM_VIEC,
    nguonVonChiTiet: NGUON_VON_CHI_TIET,
    doiTac,
    hanMucNganHang,
    nhanVien,
    nguoiDung,
    kiemNhiem,
    toDoi,
    congNhan,
    donGiaCong,
    may: [...may, ...mayThue],
    vatTu,
    kho,
    duAn,
    dieuDong,
    donVi: {
      ghiChu: 'GY-0002b: nhân viên giả lập thuộc đơn vị nào. Cây đơn vị lấy từ mẫu cấu hình mauToChuc (phần toChuc); bảng này chỉ ánh xạ, sửa ở đây không cần sửa mã.',
      mauToChuc: '368',
      theoMaNhanVien: Object.fromEntries([...gdda.map((nv, i) => [nv.ma, KHU_VUC_THEO_CUM[i]]), ...doiTruong.map((nv, i) => [nv.ma, `DOI${pad(i + 1, 2)}`])]),
      theoDuAn: DOI_THEO_DU_AN,
      theoPhongBan: DON_VI_THEO_PHONG_BAN,
      loaiTheoKhoi: LOAI_NHAN_VIEN_THEO_KHOI,
    },
    nangLucVanChuyen: NANG_LUC_VAN_CHUYEN,
  };
}

function taoDuAn(r, d, idx, ctx) {
  const tinh = TINH[d.tinh];
  const nhomVon = NGUON_VON_CHI_TIET.find((x) => x.ma === d.nguonVon).nhom;
  const khuVuc = r.pick(tinh.khuVuc);
  const chuDauTu = ctx.chuDauTuCua(d);
  const toaDo = { viDo: Number((tinh.lat + (r.next() - 0.5) * 0.3).toFixed(4)), kinhDo: Number((tinh.lng + (r.next() - 0.5) * 0.3).toFixed(4)) };
  const laCau = d.kieu.startsWith('CAU');
  const kmBatDau = r.int(0, 80) * 1000 + r.int(0, 9) * 100;

  // --- các phần hợp đồng. Liên danh: phần của 368 và phần của đối tác liên danh.
  const coLienDanh = d.hinhThuc.startsWith('LIEN_DANH');
  const doiTacLD = coLienDanh ? ctx.lienDanh[idx % 3] : null;
  const tong = coLienDanh ? Math.round((d.giaTri368Ty * 100) / d.tyLe368) : d.giaTri368Ty;
  let phan;
  if (d.hinhThuc === 'EPC') {
    phan = [
      { ma: 'P1', ten: 'Phần thiết kế (trọn gói)', loaiGia: 'TRON_GOI', mau: 'THIET_KE', ty: d.giaTri368Ty * 0.06 },
      { ma: 'P2', ten: 'Phần mua sắm thiết bị (trọn gói)', loaiGia: 'TRON_GOI', mau: 'MUA_SAM', ty: d.giaTri368Ty * 0.14 },
      { ma: 'P3', ten: 'Phần thi công (đơn giá cố định)', loaiGia: 'DON_GIA_CO_DINH', mau: null, ty: d.giaTri368Ty * 0.74 },
      { ma: 'P4', ten: 'Phần chuyên gia quản lý (theo thời gian)', loaiGia: 'THEO_THOI_GIAN', mau: 'CHUYEN_GIA', ty: d.giaTri368Ty * 0.06 },
    ];
  } else if (d.hinhThuc === 'THIET_KE_THI_CONG') {
    phan = [
      { ma: 'P1', ten: 'Phần thiết kế bản vẽ thi công (trọn gói)', loaiGia: 'TRON_GOI', mau: 'THIET_KE', ty: d.giaTri368Ty * 0.05 },
      { ma: 'P2', ten: 'Phần thi công (đơn giá điều chỉnh)', loaiGia: 'DON_GIA_DIEU_CHINH', mau: null, ty: d.giaTri368Ty * 0.95 },
    ];
  } else if (coLienDanh) {
    // Phần 1 (kết cấu chính) và phần 2; 368 nhận phần ứng với vai trò của mình.
    const ty368 = d.giaTri368Ty;
    const tyKhac = tong - ty368;
    phan = [
      { ma: 'P1', ten: `Phần 1 (${TEN_GIA[d.phan[0]]})`, loaiGia: d.phan[0], mau: null, ty: d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? ty368 : tyKhac, ben: d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? 'xl368' : doiTacLD },
      { ma: 'P2', ten: `Phần 2 (${TEN_GIA[d.phan[1]]})`, loaiGia: d.phan[1], mau: null, ty: d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? tyKhac : ty368, ben: d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? doiTacLD : 'xl368' },
    ];
  } else {
    phan = d.phan.map((lg, i) => ({ ma: `P${i + 1}`, ten: `Phần ${i + 1} (${TEN_GIA[lg]})`, loaiGia: lg, mau: null, ty: d.giaTri368Ty / d.phan.length }));
  }

  // --- hạng mục (có lý trình) và dòng khối lượng
  const hangMuc = [];
  const boq = [];
  let soDongCon = d.soDong;
  const tongTy = phan.reduce((s, p) => s + p.ty, 0);
  let mHienTai = kmBatDau;
  for (const [ip, p] of phan.entries()) {
    const soDongPhan = ip === phan.length - 1 ? soDongCon : Math.max(2, Math.round((d.soDong * p.ty) / tongTy));
    soDongCon -= soDongPhan;
    const dongPhan = [];
    if (p.mau) {
      // Phần không theo hạng mục thi công (thiết kế, mua sắm, chuyên gia): một hạng mục chung.
      const maHM = `${p.ma}-CHUNG`;
      hangMuc.push({ ma: maHM, ten: p.ten, loai: 'HANG_MUC' });
      const mau = MAU_CONG_VIEC[p.mau];
      for (let k = 0; k < soDongPhan; k++) dongPhan.push(taoDong(r, mau[k % mau.length], [maHM], p.ma, k >= mau.length ? ` (đợt ${Math.floor(k / mau.length) + 1})` : ''));
    } else {
      mHienTai = taoHangMucThiCong(r, d, p, soDongPhan, mHienTai, hangMuc, dongPhan, laCau);
    }
    // Co giãn khối lượng để tổng phần đạt giá trị mục tiêu (đơn giá giữ nguyên, khối lượng làm tròn phần nghìn).
    const mucTieu = BigInt(Math.round(p.ty * 1000)) * 1_000_000n;
    // Thiết kế, khảo sát trọn gói (mẫu đơn giá 0): đơn giá = giá trị phần chia đều cho các gói.
    const soGoi = dongPhan.filter((y) => y.donGia === '0').length;
    for (const x of dongPhan) if (x.donGia === '0') x.donGia = String((mucTieu / BigInt(soGoi) / 1000n) * 1000n);
    const gocTong = dongPhan.reduce((s, x) => s + thanhTien(x.khoiLuong, x.donGia), 0n);
    for (const x of dongPhan) {
      const [ng, le = ''] = x.khoiLuong.split('.');
      const milli = BigInt(ng) * 1000n + BigInt((le + '000').slice(0, 3));
      let moi = (milli * mucTieu + gocTong / 2n) / gocTong;
      // Đơn vị đếm nguyên (cái, phiến, gói…): làm tròn đến đơn vị, tối thiểu 1.
      if (x.donViGoi) moi = ((moi + 500n) / 1000n) * 1000n;
      if (moi < (x.donViGoi ? 1000n : 1n)) moi = x.donViGoi ? 1000n : 1n;
      x.khoiLuong = klChuoi(Number(moi));
      delete x.donViGoi;
    }
    boq.push(...dongPhan);
  }
  boq.forEach((x, i) => { x.ma = `B${pad(i + 1, 4)}`; x.thanhTien = String(thanhTien(x.khoiLuong, x.donGia)); });
  const tongBoq = (pred) => boq.filter(pred).reduce((s, x) => s + BigInt(x.thanhTien), 0n);
  const giaTri = tongBoq(() => true);
  const giaTriPhan = Object.fromEntries(phan.map((p) => [p.ma, tongBoq((x) => x.phan === p.ma)]));

  const nhom = (x) => String(x);
  const base = {
    ma: d.ma,
    ten: `${d.ten} (giả lập)`,
    tinh: tinh.ten,
    diaDiem: `Khu vực ${khuVuc}, ${tinh.tenDayDu}`,
    lyTrinh: { tu: km(kmBatDau), den: km(mHienTai) },
    toaDo,
    loaiCongTrinh: 'GIAO_THONG',
    loaiCongTrinhChiTiet: TEN_KIEU[d.kieu],
    capCongTrinh: d.cap,
    nguonVon: nhomVon,
    nguonVonChiTiet: d.nguonVon,
    chuDauTu,
    tuVanGiamSat: ctx.tuVan[idx % 2],
    ngayQuyetDinhDauTu: d.ngayKy ? `${Number(d.ngayKy.slice(0, 4)) - 1}-${d.ngayKy.slice(5)}` : '2026-06-30',
    giaiDoan: d.giaiDoan,
    hinhThuc: d.hinhThuc,
    soCa: d.soCa,
    caLamViec: CA_LAM_VIEC.slice(0, d.soCa).map((c) => c.ma),
    tinhHuong: d.tinhHuong,
    giamDocDuAn: ctx.gdda.find((g) => g.duAn.includes(d.ma))?.ma ?? null,
    nhanSu: ctx.nhanSuDuAn[d.ma]
      ? {
          chiHuyTruong: ctx.nhanSuDuAn[d.ma].chiHuyTruong?.ma ?? null,
          kyThuat: ctx.nhanSuDuAn[d.ma].kyThuat.map((n) => n.ma),
          thuKho: ctx.nhanSuDuAn[d.ma].thuKho?.ma ?? null,
          anToan: ctx.nhanSuDuAn[d.ma].anToan?.ma ?? null,
        }
      : null,
    hangMuc,
  };

  const goiThau = {
    ma: `${d.ma.slice(4)}-XL`,
    ten: `Gói thầu thi công ${d.ten.toLowerCase()} (giả lập)`,
    hinhThucLuaChonNhaThau: nhomVon === 'TU_NHAN' ? 'Chỉ định thầu (giả lập)' : 'Đấu thầu rộng rãi trong nước (giả lập)',
  };

  if (d.giaiDoan === 'DU_THAU') {
    // Đang dự thầu: chưa có hợp đồng; có BOQ mời thầu và giá dự thầu, ngày tương đối để luôn "sắp đóng thầu".
    return {
      ...base,
      goiThau: { ...goiThau, ngayPhatHanhHsmt: ngay(-r.int(10, 25)), ngayDongThau: ngay(r.int(7, 25)), giaDuThau: nhom(giaTri) },
      boqMoiThau: boq,
      hopDongNhanThau: null,
      hopDongGiaoThau: [],
      tamUng: null,
      baoLanh: [{ loai: 'DU_THAU', nganHang: ctx.nganHang[idx % 3], soThu: `GLC-BL-DT-${d.ma.slice(4)}`, benNhan: chuDauTu, giaTri: String((giaTri / 100n / 1_000_000n) * 1_000_000n), ngayPhatHanh: ngay(-r.int(1, 5)), ngayHetHan: ngay(r.int(90, 150)) }],
      kichBan: null,
    };
  }

  const nam = Number(d.ngayKy.slice(0, 4));
  const thoiHanNgay = d.giaTri368Ty >= 300 ? 900 : d.giaTri368Ty >= 100 ? 720 : d.giaTri368Ty >= 40 ? 480 : 300;
  let benGiao = chuDauTu;
  let benNhan = 'xl368';
  let lienDanhTV = [];
  if (coLienDanh) {
    benNhan = d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? 'xl368' : doiTacLD;
    lienDanhTV = [
      { doiTac: 'xl368', vaiTro: d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? 'DUNG_DAU' : 'THANH_VIEN', giaTri: nhom(phan.filter((p) => p.ben === 'xl368').reduce((s, p) => s + giaTriPhan[p.ma], 0n)), phamVi: phan.filter((p) => p.ben === 'xl368').map((p) => p.ma).join(','), dauMoiNhanTien: 'Phòng Tài chính – Kế toán 368 (giả lập)' },
      { doiTac: doiTacLD, vaiTro: d.hinhThuc === 'LIEN_DANH_DUNG_DAU' ? 'THANH_VIEN' : 'DUNG_DAU', giaTri: nhom(phan.filter((p) => p.ben !== 'xl368').reduce((s, p) => s + giaTriPhan[p.ma], 0n)), phamVi: phan.filter((p) => p.ben !== 'xl368').map((p) => p.ma).join(','), dauMoiNhanTien: 'Phòng Tài chính đối tác liên danh (giả lập)' },
    ];
  } else if (d.hinhThuc === 'THAU_PHU_CHO_TONG_THAU') {
    benGiao = ctx.lienDanh[2]; // 368 làm thầu phụ cho tổng thầu (đối tác có vai trò nhà thầu liên danh)
  }
  const giaTri368 = coLienDanh ? BigInt(lienDanhTV[0].giaTri) : giaTri;
  const hopDongNhanThau = {
    so: `${pad(idx + 1)}/${nam}/HĐXD-GLC`,
    tieuDe: `Hợp đồng ${d.hinhThuc === 'EPC' ? 'EPC' : d.hinhThuc === 'THIET_KE_THI_CONG' ? 'thiết kế – thi công' : d.hinhThuc === 'THAU_PHU_CHO_TONG_THAU' ? 'thầu phụ' : 'thi công'} ${d.ten.toLowerCase()} (giả lập)`,
    ngayKy: d.ngayKy,
    ngayHieuLuc: d.ngayKy,
    benGiao,
    benNhan,
    giaTri: nhom(giaTri),
    giaTri368: nhom(giaTri368),
    thueGtgtPhanVan: 800,
    lamTron: { kieu: 'HALF_UP', donVi: '1' },
    thoiHanNgay,
    dieuKhoanThanhToan: 'Thanh toán theo kỳ hàng tháng theo khối lượng nghiệm thu; giữ lại 5% mỗi kỳ, tối đa 3% giá hợp đồng (giả lập).',
    soNgayThanhToan: r.pick([30, 45, 60]),
    phan: phan.map((p) => ({ ma: p.ma, ten: p.ten, loaiGia: p.loaiGia, giaTri: nhom(giaTriPhan[p.ma]) })),
    boq,
    lienDanh: lienDanhTV,
    tienGiuLai: { tyLePhanVan: 500, tranTyLePhanVan: 300, loaiHoanTra: 'KHI_NOP_BAO_LANH_BAO_HANH', dieuKienHoanTra: 'Hoàn trả khi nộp bảo lãnh bảo hành thay thế (giả lập).' },
  };

  // --- giao thầu: 1–3 hợp đồng với thầu phụ, chỉ trên dòng của phần 368, khối lượng không vượt, đơn giá thấp hơn.
  const dong368 = boq.filter((x) => !coLienDanh || phan.find((p) => p.ma === x.phan).ben === 'xl368').filter((x) => !x.maHieu.startsWith('GLC.TK') && !x.maHieu.startsWith('GLC.CG'));
  const soGiaoThau = d.giaTri368Ty >= 200 ? 3 : d.giaTri368Ty >= 30 ? 2 : 1;
  const hopDongGiaoThau = [];
  for (let k = 0; k < soGiaoThau; k++) {
    const maHieu = [...new Set(dong368.map((x) => x.maHieu))][k * 2 % Math.max(1, new Set(dong368.map((x) => x.maHieu)).size)];
    const dong = dong368.filter((x) => x.maHieu === maHieu).slice(0, 12).map((x) => {
      const [ng, le = ''] = x.khoiLuong.split('.');
      const milli = Number(ng) * 1000 + Number((le + '000').slice(0, 3));
      const kl = klChuoi(Math.max(1, Math.floor(milli * r.int(60, 95) / 100)));
      const dg = String(Math.round((Number(x.donGia) * r.int(84, 92)) / 100 / 1000) * 1000);
      return { dongNhanThau: x.ma, khoiLuong: kl, donGia: dg, thanhTien: String(thanhTien(kl, dg)) };
    });
    const ngayKyGT = new Date(Date.UTC(nam, Number(d.ngayKy.slice(5, 7)) - 1, Number(d.ngayKy.slice(8)) + 20 + k * 25)).toISOString().slice(0, 10);
    hopDongGiaoThau.push({
      so: `${pad(idx + 1)}.${k + 1}/${ngayKyGT.slice(0, 4)}/HĐTP-GLC`,
      tieuDe: `Giao thầu ${dong[0] ? boq.find((x) => x.ma === dong[0].dongNhanThau).noiDung.split(' — ')[0].toLowerCase() : 'công việc'} — ${d.ten} (giả lập)`,
      ngayKy: ngayKyGT,
      benNhan: ctx.thauPhu[(idx + k) % ctx.thauPhu.length],
      loaiGia: 'DON_GIA_CO_DINH',
      giaTri: String(dong.reduce((s, x) => s + BigInt(x.thanhTien), 0n)),
      dong,
    });
  }

  const daXong = ['HOAN_THANH_BAO_HANH', 'QUYET_TOAN'].includes(d.giaiDoan);
  const tyLeTamUng = d.giaTri368Ty >= 200 ? 1000 : 1500;
  const tamUngGT = (giaTri368 * BigInt(tyLeTamUng)) / 10000n / 1_000_000n * 1_000_000n;
  const tamUng = d.giaiDoan === 'MOI_KY' && d.ma === 'GLC-BG-01' ? null : {
    giaTri: nhom(tamUngGT),
    cachThuHoi: 'THEO_TY_LE',
    tyLeThuHoiPhanVan: 2000,
    batDauThuHoiPhanVan: 0,
    ketThucThuHoiPhanVan: 8000,
    lanCap: [{ ngay: d.ngayKy, soTien: nhom(tamUngGT), chungTu: `UNC giả lập số ${pad(idx + 1, 3)}/${nam}` }],
  };

  // --- bảo lãnh: thực hiện hợp đồng (vài cái sắp hết hạn), tạm ứng; bảo hành cho dự án đã xong.
  const bl = (loai, them) => ({ loai, nganHang: ctx.nganHang[(idx + them.k) % 3], soThu: `GLC-BL-${loai.slice(0, 2)}-${d.ma.slice(4)}`, benNhan: benGiao, ...them, k: undefined });
  const baoLanh = [];
  const sapHetHan = d.tinhHuong.includes('BAO_LANH_SAP_HET_HAN') || ['GLC-NA-02', 'GLC-HP-01'].includes(d.ma);
  if (!daXong) {
    baoLanh.push(bl('THUC_HIEN_HD', { k: 0, giaTri: nhom((giaTri368 / 10n / 1_000_000n) * 1_000_000n), ngayPhatHanh: d.ngayKy, ngayHetHan: sapHetHan ? ngay(r.int(6, 20)) : ngay(r.int(120, 500)), ganHopDong: true }));
    if (tamUng) baoLanh.push(bl('TAM_UNG', { k: 1, giaTri: tamUng.giaTri, ngayPhatHanh: d.ngayKy, ngayHetHan: ngay(r.int(90, 400)), ganHopDong: true, ganTamUng: true }));
  } else {
    baoLanh.push(bl('BAO_HANH', { k: 0, giaTri: nhom((giaTri368 * 3n / 100n / 1_000_000n) * 1_000_000n), ngayPhatHanh: ngay(-r.int(60, 200)), ngayHetHan: d.giaiDoan === 'QUYET_TOAN' ? ngay(r.int(15, 25)) : ngay(r.int(200, 500)), ganHopDong: true }));
  }
  for (const b of baoLanh) delete b.k;

  // --- kịch bản vận hành cho các việc nạp sau (GL-4, GL-5): mức độ thôi, không phải số liệu đã tính.
  const thiCong = d.giaiDoan === 'DANG_THI_CONG';
  const keHoach = thiCong ? r.int(25, 75) : daXong ? 100 : d.giaiDoan === 'TAM_DUNG' ? 35 : 0;
  const cham = d.tinhHuong.includes('CHAM_TIEN_DO') || d.tinhHuong.includes('NGUY_CO_TRE_MOC');
  const kichBan = {
    tienDoKeHoachPhanTram: keHoach,
    tienDoThucTePhanTram: cham ? Math.max(5, keHoach - r.int(10, 18)) : thiCong ? Math.max(5, keHoach - r.int(0, 4)) : d.giaiDoan === 'TAM_DUNG' ? 22 : keHoach,
    soNgayNhatKy: thiCong ? (d.giaTri368Ty >= 100 ? r.int(60, 90) : r.int(30, 50)) : 0,
    soKyThanhToan: thiCong ? Math.min(8, Math.max(2, Math.round(keHoach / 10))) : daXong ? 8 : d.giaiDoan === 'TAM_DUNG' ? 3 : 0,
    noQuaHan: d.tinhHuong.includes('NO_QUA_HAN'),
    vuotChiPhiKhoanMuc: d.tinhHuong.includes('VUOT_CHI_PHI') ? 'VAT_LIEU' : null,
    vuotDinhMuc: d.tinhHuong.includes('VUOT_DINH_MUC_CHAN') ? 'CHAN_CHO_GIAI_TRINH' : d.tinhHuong.includes('VUOT_DINH_MUC_CANH_BAO') ? 'CANH_BAO' : null,
    nhapTienDoTuMsp: ['GLC-NA-01', 'GLC-HT-01'].includes(d.ma),
  };

  return { ...base, goiThau, boqMoiThau: null, hopDongNhanThau, hopDongGiaoThau, tamUng, baoLanh, kichBan };
}

function taoDong(r, mau, hangMuc, phan, hauTo = '') {
  const [maHieu, noiDung, donVi, min, max, donGia] = mau;
  const kl = min === max ? min * 1000 : r.int(min * 1000, max * 1000);
  const tron = ['cái', 'phiến', 'bộ', 'trạm', 'gói', 'tháng'].includes(donVi);
  return {
    phan,
    hangMuc,
    maHieu,
    noiDung: `${noiDung}${hauTo}`,
    donVi,
    khoiLuong: klChuoi(tron ? Math.round(kl / 1000) * 1000 : kl),
    donGia: donGia === 0 ? '0' : String(Math.round((donGia * r.int(88, 112)) / 100 / 1000) * 1000),
    // Đơn vị đếm nguyên (cái, phiến, gói…) không co giãn khối lượng để giữ số nguyên.
    donViGoi: tron,
  };
}

function taoHangMucThiCong(r, d, p, soDong, m, hangMuc, out, laCau) {
  const them = (node) => { if (!hangMuc.some((h) => h.ma === node.ma && h.cha === node.cha)) hangMuc.push(node); };
  const pf = p.ma;
  let soLa = 0;
  const kieuDuong = d.kieu === 'CAI_TAO_MAT' ? 'CAI_TAO' : d.kieu === 'KE' ? 'KE' : d.kieu === 'HAM_CHUI' ? 'CAU_KIEN' : d.kieu === 'CONG_HOP' ? 'CONG' : 'DOAN_TUYEN';
  while (out.length < soDong) {
    soLa++;
    if (laCau) {
      // Cầu: mố, trụ, nhịp xen kẽ theo lý trình.
      const maCau = `${pf}-CAU`;
      them({ ma: maCau, ten: `${d.ten} — ${p.ten.toLowerCase()}`, loai: 'CAU', lyTrinhTu: km(m) });
      const thu = soLa;
      const loai = thu === 1 ? 'MO' : thu % 2 === 0 ? 'NHIP' : 'TRU';
      const ma = loai === 'MO' ? 'M1' : loai === 'TRU' ? `T${(thu - 1) / 2}` : `N${thu / 2}`;
      const ten = loai === 'MO' ? 'Mố M1' : loai === 'TRU' ? `Trụ ${ma}` : `Nhịp ${ma.slice(1)}`;
      them({ cha: maCau, ma, ten, loai, lyTrinhTu: km(m) });
      const mau = MAU_CONG_VIEC[loai === 'NHIP' ? (d.kieu === 'CAU_THEP' ? 'NHIP_THEP' : 'NHIP') : loai];
      for (const x of mau) if (out.length < soDong) out.push(taoDong(r, x, [maCau, ma], pf, ` — ${ten} (${km(m)})`));
      m += loai === 'NHIP' ? 38 : 2;
    } else {
      // Đường, kè, hầm, cống: đoạn tuyến 500 m (hầm/cống: cấu kiện) dưới một hạng mục cha.
      const maCha = `${pf}-${kieuDuong}`;
      them({ ma: maCha, ten: `${p.ten} — ${TEN_KIEU[d.kieu].toLowerCase()}`, loai: kieuDuong === 'CAU_KIEN' || kieuDuong === 'CONG' ? 'HANG_MUC' : 'DUONG', lyTrinhTu: km(m) });
      const dai = kieuDuong === 'CAU_KIEN' || kieuDuong === 'CONG' ? 60 : 500;
      const ma = `${kieuDuong === 'CAU_KIEN' || kieuDuong === 'CONG' ? 'CK' : 'D'}${soLa}`;
      const ten = kieuDuong === 'CAU_KIEN' || kieuDuong === 'CONG' ? `Đốt ${soLa} (${km(m)})` : `Đoạn ${km(m)} – ${km(m + dai)}`;
      them({ cha: maCha, ma, ten, loai: kieuDuong === 'CAU_KIEN' || kieuDuong === 'CONG' ? 'CAU_KIEN' : 'DOAN_TUYEN', lyTrinhTu: km(m), lyTrinhDen: km(m + dai) });
      const mau = MAU_CONG_VIEC[d.kieu === 'CAO_TOC' && soLa % 4 === 0 ? 'CONG' : kieuDuong];
      for (const x of mau) if (out.length < soDong) out.push(taoDong(r, x, [maCha, ma], pf, ` — ${ten}`));
      m += dai;
    }
  }
  return m;
}

// ---------------------------------------------------------------- ghi tệp: đối tượng ngắn viết trên một dòng
export function dinhDang(value, indent = '') {
  const inline = JSON.stringify(value);
  if (inline.length <= 320 || value === null || typeof value !== 'object') return inline;
  const next = `${indent}  `;
  if (Array.isArray(value)) return `[\n${value.map((v) => next + dinhDang(v, next)).join(',\n')}\n${indent}]`;
  return `{\n${Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${next}${JSON.stringify(k)}: ${dinhDang(v, next)}`).join(',\n')}\n${indent}}`;
}

export function noiDungTep(hatGiong = HAT_GIONG_MAC_DINH) {
  return `${dinhDang(taoCongTy(hatGiong))}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = new URL('./cong-ty-gia-lap.json', import.meta.url);
  const text = noiDungTep();
  if (process.argv.includes('--kiem-tra')) {
    if (readFileSync(url, 'utf8') !== text) { console.error('Tệp cong-ty-gia-lap.json lệch với bộ sinh: chạy lại không có --kiem-tra.'); process.exit(1); }
    console.log('Tệp cong-ty-gia-lap.json khớp với bộ sinh.');
  } else {
    writeFileSync(url, text);
    const data = JSON.parse(text);
    const soDong = data.duAn.reduce((s, x) => s + (x.hopDongNhanThau?.boq.length ?? x.boqMoiThau.length), 0);
    console.log(`Đã ghi ${url.pathname}: ${data.duAn.length} dự án, ${soDong} dòng khối lượng, ${data.nhanVien.length} nhân viên, ${data.nguoiDung.length} tài khoản, ${data.congNhan.length} công nhân, ${data.may.length} máy, ${data.vatTu.length} vật tư.`);
  }
}

// GD-1 (docs/60 mục 5): chụp ảnh màn hình các trang chính vào docs/anh-giao-dien/ bằng trình duyệt Chromium (Playwright).
// Máy chủ được GIẢ LẬP ngay trong trình duyệt bằng dữ liệu giả (tên dự án, người đều là giả), không cần cơ sở dữ liệu.
// Cách chạy (cần máy đã có Playwright và Chromium):
//   npm run build -w app/web && (cd app/web && npx vite preview --port 4173 &) && node scripts/chup-anh-giao-dien.cjs
// GD-3: thêm chi tiết hợp đồng, nhập BOQ, nhật ký, nghiệm thu. Trong GitHub Actions chạy với THU_MUC_ANH=<thư mục tạm> để chỉ
// kiểm tràn ngang (không ghi đè ảnh trong kho); trang nào rộng hơn khung nhìn thì tập lệnh kết thúc với mã lỗi.
const { chromium } = require('playwright');
const path = require('node:path');

const BASE = process.env.DIA_CHI_WEB || 'http://localhost:4173';
const OUT = process.env.THU_MUC_ANH || path.join(__dirname, '..', 'docs', 'anh-giao-dien');

const projects = [
  { id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập — gói XL-02', location: 'Tỉnh giả lập', fundingSource: 'DAU_TU_CONG', workGrade: 'II', investor: { name: 'Ban quản lý dự án giả lập' } },
  { id: 'p2', code: 'DA-GL-02', name: 'Đường nối khu công nghiệp giả lập', location: 'Tỉnh giả lập', fundingSource: 'TU_NHAN', workGrade: 'III', investor: { name: 'Công ty hạ tầng giả lập' } },
  { id: 'p3', code: 'DA-GL-03', name: 'Nâng cấp tuyến đường tỉnh giả lập, đoạn Km12–Km31', location: 'Tỉnh giả lập', fundingSource: 'PPP', workGrade: 'II', investor: { name: 'Sở giao thông giả lập' } },
];
// ---- M6-3: dữ liệu giả cho hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ (mọi tên, số đều là giả).
const hsItem = (ma, ten, cap, extra = {}) => ({ id: `m-${ma}`, projectId: 'p1', ma, ten, mucChaId: null, cap, laNhom: false, benChiuTrachNhiem: 'NHA_THAU', ghiChuBenChiuTrachNhiem: null, batBuoc: true, trangThai: 'CHUA_CO', trangThaiDaGhi: 'CHUA_CO', lyDoKhongApDung: null, nguonTuGom: null, hangMucId: null, soTaiLieuTuGom: 0, soTep: 0, ghiChu: null, canhBao: null, ...extra });
const hsTree = {
  duAnId: 'p1', daKhoiTao: true, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', du: false,
  thieu: [{ id: 'm-B.1', ma: 'B.1', ten: 'Nhật ký thi công', trangThai: 'DANG_LAP' }, { id: 'm-B.4.T1', ma: 'B.4.T1', ten: 'Bản vẽ hoàn công — Trụ T1', trangThai: 'CHUA_CO' }],
  tong: { soMucBatBuoc: 5, soMucDu: 3, tyLePhanTram: 60 },
  theoHangMuc: [{ hangMucId: null, maHangMuc: null, tenHangMuc: 'Chung của dự án', soMucBatBuoc: 3, soMucDu: 2, tyLePhanTram: 66 }, { hangMucId: 'w1', maHangMuc: 'T1', tenHangMuc: 'Trụ T1', soMucBatBuoc: 2, soMucDu: 1, tyLePhanTram: 50 }],
  muc: [
    hsItem('A', 'Hợp đồng', 1, { laNhom: true, trangThai: null, trangThaiDaGhi: null, tyLe: { soMucBatBuoc: 1, soMucDu: 1, tyLePhanTram: 100 } }),
    hsItem('A.1', 'Hợp đồng thi công và các phụ lục', 2, { mucChaId: 'm-A', trangThai: 'DU', trangThaiDaGhi: 'DU', nguonTuGom: 'HOP_DONG', soTaiLieuTuGom: 1 }),
    hsItem('B', 'Hồ sơ quản lý chất lượng thi công', 1, { laNhom: true, trangThai: null, trangThaiDaGhi: null, tyLe: { soMucBatBuoc: 4, soMucDu: 2, tyLePhanTram: 50 } }),
    hsItem('B.1', 'Nhật ký thi công', 2, { mucChaId: 'm-B', trangThai: 'DANG_LAP', nguonTuGom: 'NHAT_KY', soTaiLieuTuGom: 30, soTep: 1 }),
    hsItem('B.2', 'Biên bản nghiệm thu', 2, { mucChaId: 'm-B', laNhom: true, trangThai: null, trangThaiDaGhi: null, tyLe: { soMucBatBuoc: 1, soMucDu: 1, tyLePhanTram: 100 } }),
    hsItem('B.2.T1', 'Biên bản nghiệm thu — Trụ T1', 3, { mucChaId: 'm-B.2', hangMucId: 'w1', trangThai: 'DU', trangThaiDaGhi: 'DU', nguonTuGom: 'BIEN_BAN_NGHIEM_THU', soTaiLieuTuGom: 3 }),
    hsItem('B.3', 'Hồ sơ vật liệu: chứng từ xuất xứ, chất lượng, kết quả thí nghiệm', 2, { mucChaId: 'm-B', trangThai: 'DU', trangThaiDaGhi: 'DU', nguonTuGom: 'CHUNG_CHI_VAT_LIEU', soTaiLieuTuGom: 2 }),
    hsItem('B.4', 'Bản vẽ hoàn công', 2, { mucChaId: 'm-B', laNhom: true, trangThai: null, trangThaiDaGhi: null, tyLe: { soMucBatBuoc: 1, soMucDu: 0, tyLePhanTram: 0 } }),
    hsItem('B.4.T1', 'Bản vẽ hoàn công — Trụ T1', 3, { mucChaId: 'm-B.4', hangMucId: 'w1', nguonTuGom: 'BAN_VE_HOAN_CONG' }),
    hsItem('C', 'Tài liệu khác theo yêu cầu của chủ đầu tư', 1, { batBuoc: false }),
  ],
};
const hsDetail = {
  ...hsItem('B.1', 'Nhật ký thi công', 2, { mucChaId: 'm-B', trangThai: 'DANG_LAP', nguonTuGom: 'NHAT_KY', soTaiLieuTuGom: 3, soTep: 1 }),
  nguoiGhiTrangThai: null, ghiTrangThaiLuc: null, nguoiLap: 'Kỹ thuật giả lập',
  taiLieuTuGom: ['18', '19', '20'].map((d) => ({ loai: 'NHAT_KY', id: `n${d}`, ten: `Nhật ký thi công ngày ${d}/11/2026 (ca ngày)`, ngay: `2026-11-${d}T00:00:00.000Z` })),
  tep: [{ id: 'f-hs1', tenTep: 'so-nhat-ky-quet-thang-10.pdf', kichThuoc: 2400000, taiLenLuc: '2026-11-20T02:00:00.000Z' }],
  lichSu: [{ thaoTac: 'DINH_KEM_TEP', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};
const hsLot = {
  id: 'l1', projectId: 'p1', so: 'HSVL-0001', vatTu: { id: 'thep', ma: 'THEP-D16', ten: 'Thép thanh vằn D16 (giả lập)', donVi: 'kg', thuocDienHopQuy: true }, soLo: 'L05', nhaCungCapId: null, tenNhaCungCap: 'Công ty thép giả lập', nhaSanXuat: 'Nhà máy thép giả lập',
  soLuong: '12500.0000', ngayNhap: '2026-11-10T00:00:00.000Z', phieuNhap: { id: 'pn1', so: 'PN-KCT-0001', ngay: '2026-11-10T00:00:00.000Z' }, bienBanNghiemThu: [{ id: 'r1', so: 'BB-NT-01', phienBan: 1, trangThai: 'DA_KY' }], hangMucId: 'w1',
  ketQuaThiNghiem: 'DAT', ghiChuThiNghiem: 'Phiếu kết quả kéo, uốn số 118 (giả lập)', ghiChu: null, daHuy: false, lyDoHuy: null, trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  taiLieu: [{ loai: 'XUAT_XU', batBuoc: true, soTep: 1 }, { loai: 'CHAT_LUONG', batBuoc: true, soTep: 1 }, { loai: 'THI_NGHIEM', batBuoc: false, soTep: 1 }, { loai: 'HOP_QUY', batBuoc: true, soTep: 0 }],
  du: false, thieu: ['HOP_QUY'], canhBao: ['Vật liệu "Thép thanh vằn D16 (giả lập)" lô L05 (HSVL-0001) thuộc diện phải có chứng nhận hợp quy nhưng hồ sơ chưa có chứng nhận hợp quy (PL-06).'],
  nguoiLap: 'Kỹ thuật giả lập', lichSu: [{ thaoTac: 'LAP', luc: '2026-11-10T03:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }, { thaoTac: 'DINH_KEM_TEP', luc: '2026-11-10T03:10:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }],
};
const hsLots = [
  hsLot,
  { ...hsLot, id: 'l2', so: 'HSVL-0002', vatTu: { id: 'xm', ma: 'XM-PCB40', ten: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', thuocDienHopQuy: true }, soLo: 'XM-1125', tenNhaCungCap: 'Công ty vật liệu giả lập', soLuong: '120.0000', taiLieu: hsLot.taiLieu.map((d) => ({ ...d, soTep: 1 })), du: true, thieu: [], canhBao: [] },
  { ...hsLot, id: 'l3', so: 'HSVL-0003', vatTu: { id: 'cat', ma: 'CAT-VANG', ten: 'Cát vàng (giả lập)', donVi: 'm3', thuocDienHopQuy: false }, soLo: 'C-03', tenNhaCungCap: 'Mỏ cát giả lập', phieuNhap: null, soLuong: '350.0000', ketQuaThiNghiem: null, du: false, thieu: ['CHAT_LUONG'], canhBao: ['Vật liệu "Cát vàng (giả lập)" lô C-03 (HSVL-0003) còn thiếu chứng chỉ chất lượng (PL-06).'] },
];
const hsRev = (id, thuTu, kyHieu, loai, trangThai, extra = {}) => ({ id, thuTu, kyHieu, loai, trangThai, noiDungThayDoi: null, nguoiDuyet: null, vanBanDuyet: null, ngayDuyet: null, lyDoHuy: null, nguoiLapId: 'u9', lapLuc: '2026-08-10T02:00:00.000Z', nguoiLap: 'Kỹ thuật giả lập', nguoiGhiNhanDuyet: null, ghiNhanLuc: null, soTep: 1, laBanHienHanh: false, laBanHoanCongHienHanh: false, nguoiLapKhongTuDuyet: false, ...extra });
const hsRevA = hsRev('rv1', 1, 'A', 'THIET_KE', 'DA_DUYET', { nguoiDuyet: 'Ban quản lý dự án giả lập', vanBanDuyet: 'QĐ-01/2026 (giả lập)', ngayDuyet: '2026-08-15T00:00:00.000Z', nguoiGhiNhanDuyet: 'Chỉ huy trưởng giả lập', ghiNhanLuc: '2026-08-16T02:00:00.000Z', laBanHienHanh: true });
const hsRevB = hsRev('rv2', 2, 'B', 'DIEU_CHINH', 'NHAP', { noiDungThayDoi: 'Tăng chiều dày bệ trụ từ 2,0 m lên 2,2 m theo yêu cầu của tư vấn thiết kế (giả lập)', lapLuc: '2026-11-20T02:00:00.000Z' });
const hsDrawing = {
  id: 'bv1', projectId: 'p1', soHieu: 'KC-T1-01', ten: 'Kết cấu bệ và thân trụ T1 (giả lập)', boMon: 'Kết cấu', hangMucId: 'w1', soPhienBan: 2, banHienHanh: hsRevA, banHoanCong: null, soBanChoDuyet: 1, nguoiLap: 'Kỹ thuật giả lập', phienBan: [hsRevA, hsRevB],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-08-10T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: null }, { thaoTac: 'DUYET_PHIEN_BAN', luc: '2026-08-16T02:00:00.000Z', nguoi: 'Chỉ huy trưởng giả lập', ghiChu: 'A: Ban quản lý dự án giả lập, QĐ-01/2026 (giả lập)' }, { thaoTac: 'THEM_PHIEN_BAN', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Kỹ thuật giả lập', ghiChu: 'DIEU_CHINH B' }],
};
const hsDrawings = [
  hsDrawing,
  { ...hsDrawing, id: 'bv2', soHieu: 'KC-T1-02', ten: 'Bố trí cốt thép thân trụ T1 (giả lập)', soPhienBan: 2, soBanChoDuyet: 0, banHoanCong: hsRev('rv4', 2, 'HC1', 'HOAN_CONG', 'DA_DUYET', { laBanHoanCongHienHanh: true }) },
  { ...hsDrawing, id: 'bv3', soHieu: 'TN-01', ten: 'Thoát nước mặt cầu (giả lập)', boMon: 'Thoát nước', hangMucId: null, soPhienBan: 1, banHienHanh: null, soBanChoDuyet: 1 },
];
const me = { id: 'u1', tenDangNhap: 'chihuy', hoTen: 'Nguyễn Văn Giả Lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['TIEN_DO_SUA', 'TIEN_DO_DUYET', 'BAO_HIEM_SUA', 'THIET_BI_SUA', 'BAO_HANH_SUA', 'BAO_HANH_XAC_NHAN', 'BAO_LANH_SUA', 'PHU_LUC_DUYET', 'HO_SO_HOAN_THANH_SUA', 'HO_SO_VAT_LIEU_SUA', 'BAN_VE_SUA', 'BAN_VE_DUYET', 'DE_TRINH_LAP', 'DE_TRINH_TRA_LOI', 'TON_TAI_MO', 'TON_TAI_SUA', 'TON_TAI_DONG', 'KHO_DINH_MUC_SUA', 'KHO_XEM', 'KHO_NHAP_XUAT', 'KHO_XEM_GIA', 'KHO_DANH_MUC_SUA', 'KHO_VUOT_DINH_MUC_DUYET', 'VAT_TU_DE_XUAT', 'VAT_TU_DE_XUAT_DUYET', 'DON_MUA_LAP', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA', 'HOA_DON_NCC_DUYET_TRA', 'DU_AN_XEM', 'DONG_TIEN_XEM', 'DONG_TIEN_SUA', 'NGHIA_VU_HOA_DON_MIEN', 'LIEN_DANH_PHAN_BO_DUYET', 'DU_AN_SUA', 'HOP_DONG_SUA', 'BAO_LANH_SUA', 'NHAN_SU_SUA', 'NGUOI_DUNG_QUAN_LY', 'NHAT_KY_TRUY_CAP_XEM', 'DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA', 'AI_CAU_HINH_SUA', 'NHAT_KY_LAP', 'NHAT_KY_XAC_NHAN', 'LENH_DUNG_SUA', 'NGHIEM_THU_LAP', 'NGHIEM_THU_KY', 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', 'NGHIEM_THU_CAU_HINH_SUA', 'THANH_TOAN_LAP', 'TAM_UNG_SUA', 'THAY_DOI_LAP', 'THAY_DOI_GHI_KET_QUA', 'XEM_DON_GIA_GIAO_THAU', 'CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM'] }], quyenCapRieng: [] };
// ---- M7-3: dữ liệu giả cho bảo hiểm, thiết bị – kiểm định, bảo hành (mọi tên, số đều là giả).
const bhKinds = [
  { ma: 'CONG_TRINH', ten: 'Bảo hiểm công trình trong thời gian xây dựng', benCoNghiaVuMacDinh: 'CHU_DAU_TU', batBuoc: true },
  { ma: 'NGUOI_LAO_DONG', ten: 'Bảo hiểm đối với người lao động thi công trên công trường', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true },
  { ma: 'BEN_THU_BA', ten: 'Bảo hiểm trách nhiệm dân sự đối với bên thứ ba', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true },
  { ma: 'TNNN_TU_VAN', ten: 'Bảo hiểm trách nhiệm nghề nghiệp tư vấn', benCoNghiaVuMacDinh: 'TU_VAN', batBuoc: false },
];
const bhPolicy = (id, extra = {}) => ({ id, projectId: 'p1', hopDongId: 'c1', loai: 'CONG_TRINH', tenLoai: bhKinds[0].ten, benCoNghiaVu: 'CHU_DAU_TU', tenBenMua: 'Ban quản lý dự án giả lập', doanhNghiepBaoHiem: 'Bảo hiểm Giả lập Omega', soHopDong: 'BH-GL-001', soTienBaoHiem: '100000000000', hieuLucTu: '2026-01-01', hieuLucDen: '2026-12-20', trangThai: 'HIEU_LUC', trangThaiThucTe: 'HIEU_LUC', soNgayConLai: 23, lyDoDong: null, ghiChu: null, ...extra });
const bhPolicies = [
  bhPolicy('bh1'),
  bhPolicy('bh2', { loai: 'NGUOI_LAO_DONG', tenLoai: bhKinds[1].ten, benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Xây lắp 368 (giả lập)', soHopDong: 'BH-GL-002', soTienBaoHiem: null, hieuLucDen: '2026-11-22', trangThaiThucTe: 'HET_HAN', soNgayConLai: -5 }),
];
const bhCoverage = { ngay: '2026-11-27', trangThaiPhapLy: 'CHUA_DOI_CHIEU', ghiChu: 'Danh mục loại bảo hiểm và bên có nghĩa vụ mua là cấu hình tạm, chưa đối chiếu văn bản gốc (PL-12). Thiếu chỉ cảnh báo, không chặn.',
  theoLoai: [{ ...bhKinds[0], soHopDongHieuLuc: 1, thieu: false }, { ...bhKinds[1], soHopDongHieuLuc: 0, thieu: true }, { ...bhKinds[2], soHopDongHieuLuc: 0, thieu: true }, { ...bhKinds[3], soHopDongHieuLuc: 0, thieu: false }],
  canhBao: ['Chưa có hợp đồng "Bảo hiểm đối với người lao động thi công trên công trường" còn hiệu lực (theo danh mục, bên có nghĩa vụ mua: NHA_THAU).', 'Chưa có hợp đồng "Bảo hiểm trách nhiệm dân sự đối với bên thứ ba" còn hiệu lực (theo danh mục, bên có nghĩa vụ mua: NHA_THAU).'] };
const tbInspection = (id, extra = {}) => ({ id, loaiKiemDinh: 'Kiểm định an toàn thiết bị nâng', soGiayChungNhan: 'KD-GL-0001', toChucKiemDinh: 'Trung tâm kiểm định giả lập', ngayKiemDinh: '2025-11-24', hanKiemDinh: '2026-11-23', ketQua: 'DAT', ghiChu: null, dangTinh: true, hetHan: true, soNgayConLai: -4, ...extra });
const tbRow = (id, extra = {}) => ({ id, projectId: 'p1', ma: 'CT-01', ten: 'Cần trục bánh xích 50 tấn (giả lập)', loai: 'Thiết bị nâng', chuSoHuu: 'Xây lắp 368 (giả lập)', canKiemDinh: true, trangThai: 'DANG_DUNG', ghiChu: null, tinhTrang: 'KHONG_DU_DIEU_KIEN', duDieuKienSuDung: false, nhan: 'Không đủ điều kiện sử dụng', lyDo: ['Kiểm định Kiểm định an toàn thiết bị nâng hết hạn từ ngày 23/11/2026.'], kiemDinh: [tbInspection('kd1'), tbInspection('kd0', { soGiayChungNhan: 'KD-GL-0000', ngayKiemDinh: '2024-11-25', hanKiemDinh: '2025-11-24', dangTinh: false, soNgayConLai: -368 })], ...extra });
const tbList = [
  tbRow('tb1'),
  tbRow('tb2', { ma: 'MB-02', ten: 'Máy bơm bê tông cần 36 m (giả lập)', loai: 'Thiết bị áp lực', tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true, nhan: 'Còn hạn kiểm định', lyDo: [], kiemDinh: [tbInspection('kd2', { loaiKiemDinh: 'Kiểm định hệ thống thủy lực', hanKiemDinh: '2027-05-10', hetHan: false, soNgayConLai: 164 })] }),
  tbRow('tb3', { ma: 'MX-03', ten: 'Máy xúc bánh xích 0,8 m³ (giả lập)', loai: 'Máy đào', chuSoHuu: 'Thầu phụ giả lập', canKiemDinh: false, tinhTrang: 'KHONG_CAN_KIEM_DINH', duDieuKienSuDung: true, nhan: 'Không thuộc diện kiểm định', lyDo: [], kiemDinh: [] }),
];
const bhWarranty = { id: 'w1', projectId: 'p1', hopDongId: 'c1', phamVi: 'Đường dẫn phía Bắc Km0–Km1+200 (giả lập)', batDau: '2025-11-01', ketThuc: '2026-11-15', trangThai: 'DANG_BAO_HANH', ghiChu: null, soNgayConLai: -12, hetHanChuaXacNhan: true, vanBanXacNhan: null, ngayXacNhan: null, lyDoHuy: null, nguoiLapId: 'u-khac', soYeuCauDangMo: 1, nguoiLap: 'Trần Thị Giả Lập', nguoiXacNhan: null,
  yeuCauSuaChua: [
    { id: 'yc1', so: 1, noiDung: 'Nứt lớp phủ mặt đường tại vị trí khe co giãn (giả lập)', viTri: 'Km0+850', ngayYeuCau: '2026-11-01', hanSua: '2026-11-20', trangThai: 'MO', quaHan: true, ngaySuaXong: null, ghiChuSua: null, lyDoHuy: null },
    { id: 'yc0', so: 2, noiDung: 'Bong sơn lan can (giả lập)', viTri: 'Km0+300', ngayYeuCau: '2026-06-10', hanSua: '2026-06-30', trangThai: 'DA_SUA', quaHan: false, ngaySuaXong: '2026-06-25', ghiChuSua: 'Đã sơn lại', lyDoHuy: null },
  ],
  lichSu: [{ thaoTac: 'LAP', luc: '2025-11-01T02:00:00.000Z', nguoi: 'Trần Thị Giả Lập', ghiChu: null }, { thaoTac: 'YEU_CAU_SUA_CHUA', luc: '2026-11-01T03:00:00.000Z', nguoi: 'Nguyễn Văn Giả Lập', ghiChu: 'Yêu cầu số 1: Nứt lớp phủ mặt đường' }] };
const bhWarranties = [bhWarranty, { ...bhWarranty, id: 'w2', phamVi: 'Cầu chính (giả lập)', batDau: '2026-09-01', ketThuc: '2028-09-01', soNgayConLai: 644, hetHanChuaXacNhan: false, soYeuCauDangMo: 0, yeuCauSuaChua: [] }];
const bhCondition = { ngay: '2026-11-27', coBaoHanh: true, daXacNhanHet: false, duDieuKien: false, soChuaXacNhan: 2, soHetHanChuaXacNhan: 1, thongDiep: 'Đã hết thời hạn bảo hành nhưng chưa có xác nhận hoàn thành bảo hành (Đường dẫn phía Bắc Km0–Km1+200 (giả lập)). Hết hạn không tự coi là hoàn thành bảo hành.', kiemTraPhapLy: [{ ruleCode: 'PL-19-XAC-NHAN-BAO-HANH', outcome: 'CANH_BAO', message: '', rule: { legalStatus: 'GPT_DE_XUAT' } }] };
const bhGuarantees = [{ id: 'bl-bh', contractId: 'c1', type: 'BAO_HANH', letterNumber: 'BL-BH-GL-01', amount: '5000000000', issueDate: '2025-11-01', expiryDate: '2027-01-31', trangThaiThucTe: 'HIEU_LUC', bank: { name: 'Ngân hàng giả lập' }, beneficiary: { name: 'Ban quản lý dự án giả lập' }, canhBao: [] }];

// M7-2: trung tâm nhắc hạn — đủ các loại, có bảng đếm theo loại và thông báo mới (mọi tên, số đều là giả).
const rm = (loai, id, moTa, hetHan, muc, duAnId = 'p1') => ({ loai, id, duAnId, moTa, hetHan, khoa: `${loai}:${id}`, muc });
// M14-3: hộp Chờ tôi duyệt (dữ liệu giả lập).
const choToiDuyet = {
  tong: 3,
  cacLoai: [{ loai: 'DON_MUA', ten: 'Đơn mua' }, { loai: 'KY_THANH_TOAN', ten: 'Kỳ thanh toán' }, { loai: 'THAY_DOI_HOP_DONG', ten: 'Thay đổi hợp đồng' }],
  muc: [
    { id: 'ap1', loai: 'THAY_DOI_HOP_DONG', tenLoai: 'Thay đổi hợp đồng', chungTuId: 'td1', tieuDe: 'Thay đổi PS-001', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', soTien: '300000000', nguoiTrinh: { id: 'u2', hoTen: 'Phòng hợp đồng giả lập' }, trinhLuc: '2026-11-26T02:00:00.000Z', choTu: '2026-11-26T02:00:00.000Z', soGioCho: 30, cap: 2, tongCap: 2, cuaToi: true, thayCho: [] },
    { id: 'ap2', loai: 'DON_MUA', tenLoai: 'Đơn mua', chungTuId: 'dm1', tieuDe: 'Đơn mua DM-0003', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', soTien: '1250000000', nguoiTrinh: { id: 'u3', hoTen: 'Phòng vật tư giả lập' }, trinhLuc: '2026-11-27T08:00:00.000Z', choTu: '2026-11-27T08:00:00.000Z', soGioCho: 5, cap: 1, tongCap: 1, cuaToi: true, thayCho: [] },
    { id: 'ap3', loai: 'KY_THANH_TOAN', tenLoai: 'Kỳ thanh toán', chungTuId: 'k1', tieuDe: 'Kỳ thanh toán số 2', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', soTien: null, nguoiTrinh: { id: 'u4', hoTen: 'Kế toán giả lập' }, trinhLuc: '2026-11-27T09:00:00.000Z', choTu: '2026-11-27T09:00:00.000Z', soGioCho: 2, cap: 1, tongCap: 1, cuaToi: false, thayCho: [{ id: 'u5', hoTen: 'Giám đốc dự án khác giả lập' }] },
  ],
};
const reminders = { ngay: '2026-11-27', mocNgay: [30, 15, 7], nhatKyChoXacNhanNgay: 2,
  cacLoai: ['BAO_LANH', 'CHUNG_CHI', 'BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'SUA_CHUA_BAO_HANH', 'NHAT_KY', 'TON_TAI_NGHIEM_THU', 'DE_TRINH', 'HOI_DAP', 'TON_TAI', 'THANH_TOAN', 'HOA_DON'],
  tongHop: { tong: 8, quaHan: 4, sapDenHan: 4, theoLoai: { BAO_LANH: { quaHan: 0, sapDenHan: 1 }, CHUNG_CHI: { quaHan: 1, sapDenHan: 0 }, NHAT_KY: { quaHan: 1, sapDenHan: 0 }, BAO_HIEM: { quaHan: 0, sapDenHan: 1 }, KIEM_DINH: { quaHan: 1, sapDenHan: 0 }, BAO_HANH: { quaHan: 1, sapDenHan: 0 }, DE_TRINH: { quaHan: 0, sapDenHan: 1 }, THANH_TOAN: { quaHan: 0, sapDenHan: 1 } } },
  muc: [
    rm('BAO_HANH', 'w1', 'Hết thời hạn bảo hành Đường dẫn phía Bắc (hợp đồng HĐ-GL-00) nhưng chưa có xác nhận hoàn thành bảo hành — chưa đủ điều kiện hoàn trả tiền giữ lại, giải tỏa bảo lãnh bảo hành', '2026-11-15', { kind: 'QUA_HAN', daysLeft: -12 }, 'p2'),
    rm('CHUNG_CHI', 'c1', 'Chứng chỉ hành nghề của chỉ huy trưởng giả lập', '2026-11-20', { kind: 'QUA_HAN', daysLeft: -7 }),
    rm('KIEM_DINH', 'kd1', 'Kiểm định an toàn thiết bị nâng của thiết bị CT-01 – Cần trục bánh xích 50 tấn (giả lập) — đã hết hạn, thiết bị không đủ điều kiện sử dụng', '2026-11-23', { kind: 'QUA_HAN', daysLeft: -4 }),
    rm('NHAT_KY', 'n1', 'Nhật ký thi công ngày 24/11/2026 chưa được xác nhận', '2026-11-26', { kind: 'QUA_HAN', daysLeft: -1 }),
    rm('DE_TRINH', 'dt1', 'Đề trình DT-0001 (vòng 2) chờ Tư vấn giám sát giả lập trả lời: Biện pháp thi công thân trụ T2', '2026-11-28', { kind: 'MOC', moc: 2, daysLeft: 1 }),
    rm('BAO_LANH', 'b1', 'Bảo lãnh thực hiện hợp đồng số BL-GL-01 (Ngân hàng giả lập)', '2026-12-06', { kind: 'MOC', moc: 15, daysLeft: 9 }),
    rm('BAO_HIEM', 'bh1', 'Bảo hiểm công trình trong thời gian xây dựng số BH-GL-001 (Bảo hiểm Giả lập Omega) — bên mua: Ban quản lý dự án giả lập', '2026-12-20', { kind: 'MOC', moc: 30, daysLeft: 23 }),
    rm('THANH_TOAN', 'k1', 'Còn phải thu 1.250.000.000 đồng — hợp đồng HĐ-GL-01, kỳ 2', '2026-12-24', { kind: 'MOC', moc: 30, daysLeft: 27 }),
  ] };
const tb = (id, loai, doiTuongId, noiDung, hetHan, mucNhac, moc, duAnId = 'p1') => ({ id, khoa: `${loai}:${doiTuongId}`, loai, doiTuongId, duAnId, noiDung, hetHan, mucNhac, moc, soNgayConLai: 0, kenh: ['UNG_DUNG'], guiLuc: '2026-11-27T01:00:00.000Z', daDocLuc: null });
const notifications = { chuaDoc: 2, moi: 2, muc: [
  tb('tb1', 'KIEM_DINH', 'kd1', 'Kiểm định an toàn thiết bị nâng của thiết bị CT-01 – Cần trục bánh xích 50 tấn (giả lập) — đã hết hạn, thiết bị không đủ điều kiện sử dụng', '2026-11-23', 'QUA_HAN', null),
  tb('tb2', 'DE_TRINH', 'dt1', 'Đề trình DT-0001 (vòng 2) chờ Tư vấn giám sát giả lập trả lời: Biện pháp thi công thân trụ T2', '2026-11-28', 'MOC', 2),
] };


const contracts = [
  { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU', signedDate: '2026-08-01', value: '100000000000', regimeStatus: 'DA_XAC_NHAN', partyA: { name: 'Ban quản lý dự án giả lập' }, partyB: { name: 'Liên danh Xây lắp 368 — Công ty giả lập B' } },
  { id: 'c2', number: 'HĐTP-GL-01', direction: 'GIAO_THAU', signedDate: '2026-08-15', value: '4200000000', regimeStatus: 'DANG_XEM_XET', partyA: { name: 'Xây lắp 368' }, partyB: { name: 'Thầu phụ bê tông giả lập' } },
  { id: 'c3', number: 'HĐTP-GL-02', direction: 'GIAO_THAU', signedDate: '2026-09-01', value: '1850500000', regimeStatus: 'CHUA_XAC_DINH', partyA: { name: 'Xây lắp 368' }, partyB: { name: 'Thầu phụ cốt thép giả lập' } },
];
const people = [
  { id: 'n1', personName: 'Trần Văn Giả Lập', role: 'CHI_HUY_TRUONG', certGrade: 'II', certExpiry: '2026-12-20', requiredGrade: 'I', assessment: 'CHUA_DANH_GIA', canhBao: [{ ruleCode: 'PL-09', outcome: 'CANH_BAO', message: 'Hạng chứng chỉ thấp hơn hạng yêu cầu (dữ liệu giả).' }] },
];

// ---- GD-3: dữ liệu giả cho chi tiết hợp đồng, nhật ký, nghiệm thu (mọi tên, số đều là giả).
const contractDetail = {
  id: 'c1', projectId: 'p1', number: 'HĐ-GL-01', title: 'Thi công cầu chính và đường dẫn (giả lập)', direction: 'NHAN_THAU', signedDate: '2026-08-01', effectiveDate: '2026-08-05', value: '100000000000',
  vatRateBp: 800, durationDays: 540, paymentTerms: 'Thanh toán theo kỳ, mỗi kỳ trong 28 ngày kể từ khi nhận đủ hồ sơ (giả lập).', roundingMode: 'HALF_UP', roundingUnit: '1', regimeStatus: 'DA_XAC_NHAN',
  partyA: { name: 'Ban quản lý dự án giả lập' }, partyB: { name: 'Liên danh Xây lắp 368 — Công ty giả lập B' }, parentContract: null, subcontracts: [{ id: 'c2', number: 'HĐTP-GL-01' }],
  parts: [{ id: 'part1', code: 'P1', name: 'Phần cầu', priceType: 'DON_GIA_CO_DINH' }, { id: 'part2', code: 'P2', name: 'Đường dẫn hai đầu cầu', priceType: 'DON_GIA_DIEU_CHINH' }],
  versions: [
    { id: 'v0', seq: 0, kind: 'GOC', number: 'HĐ-GL-01', status: 'HIEU_LUC', signedDate: '2026-08-01', effectiveDate: '2026-08-05', value: '100000000000', cancelledReason: null },
    { id: 'v1', seq: 1, kind: 'PHU_LUC', number: 'PL-01', status: 'NHAP', signedDate: null, effectiveDate: null, value: '103500000000', cancelledReason: null },
  ],
};
const boqLine = (i, code, description, unit, quantity, unitPrice, part) => ({ id: `l${i}`, lineKey: `k${i}`, code, description, unit, quantity, unitPrice, amount: String(Math.round(Number(quantity) * Number(unitPrice))), section: i < 4 ? 'Trụ T1 – T4' : 'Đường dẫn', part });
const boq = {
  phienBan: contractDetail.versions[0],
  dong: [
    boqLine(1, 'AF.11213', 'Bê tông bệ trụ cầu, đá 1x2, mác 300', 'm3', '800.0000', '2150000', contractDetail.parts[0]),
    boqLine(2, 'AF.61120', 'Gia công, lắp dựng cốt thép bệ trụ, đường kính ≤ 18 mm', 'tấn', '96.5000', '21800000', contractDetail.parts[0]),
    boqLine(3, 'AF.11223', 'Bê tông thân trụ cầu, đá 1x2, mác 350', 'm3', '1250.7500', '2380000', contractDetail.parts[0]),
    boqLine(4, 'AD.23225', 'Rải thảm mặt đường bê tông nhựa chặt C19, dày 7 cm', '100m2', '420.0000', '18500000', contractDetail.parts[1]),
  ],
  tong: '14570285000',
};
const wbs = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [{ id: 'w2', code: 'T1.1', name: 'Bệ trụ T1', children: [] }, { id: 'w3', code: 'T1.2', name: 'Thân trụ T1', children: [] }] }];
const diary = {
  id: 'd1', projectId: 'p1', contractId: 'c1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', authorId: 'u9', status: 'CHO_XAC_NHAN',
  weatherMorning: 'Nắng', weatherAfternoon: 'Mưa rào', weatherNight: null, generalNote: 'Thi công bình thường. Buổi chiều mưa, nghỉ 1 giờ.', syncKey: 'khoa-gia-lap-01', round: 1,
  submittedAt: '2026-11-20T10:30:00.000Z', confirmedAt: null, correctsDiaryId: null, correctionReason: null,
  workLines: [
    { id: 'l1', wbsNodeId: 'w2', boqLineKey: 'k1', location: 'Bệ trụ T1', chainageFromM: 1250, chainageToM: null, description: 'Đổ bê tông bệ trụ T1, đợt 2', quantity: '12.5000', unit: 'm3' },
    { id: 'l2', wbsNodeId: 'w3', boqLineKey: 'k2', location: 'Thân trụ T1', chainageFromM: 1250, chainageToM: null, description: 'Gia công, lắp dựng cốt thép thân trụ', quantity: '3.2000', unit: 'tấn', aiStatus: 'DA_CHAP_NHAN' },
  ],
  resources: [{ id: 'r1', kind: 'NHAN_LUC', name: 'Thợ bê tông', quantity: '8.0000', unit: 'người', partnerId: null }, { id: 'r2', kind: 'THIET_BI', name: 'Xe bơm bê tông', quantity: '1.0000', unit: 'ca', partnerId: 'dt1' }],
  materials: [{ id: 'm1', name: 'Bê tông thương phẩm mác 300', quantity: '12.5000', unit: 'm3', lotNumber: 'L-2011' }],
  incidents: [{ id: 'e1', type: 'CHAT_LUONG', severity: 'NHE', description: 'Một xe bê tông đến chậm 40 phút, đã kiểm tra độ sụt trước khi đổ.', peopleInvolved: null, wbsNodeId: 'w2' }],
  confirmations: [], nguoiLap: 'Kỹ thuật giả lập', thieuTruongBatBuoc: [], conThieuXacNhan: ['CHI_HUY_TRUONG'], dinhChinhBoi: [], canhBao: [],
};
const diaryRows = [
  { id: 'd1', date: '2026-11-20T00:00:00.000Z', shift: 'CA_NGAY', status: 'CHO_XAC_NHAN', authorId: 'u1', nguoiLap: 'Nguyễn Văn Giả Lập', correctsDiaryId: null, soDong: { congViec: 2, nhanLucThietBi: 2, vatTu: 1 } },
  { id: 'd0', date: '2026-11-19T00:00:00.000Z', shift: 'CA_NGAY', status: 'DA_XAC_NHAN', authorId: 'u1', nguoiLap: 'Nguyễn Văn Giả Lập', correctsDiaryId: null, soDong: { congViec: 3, nhanLucThietBi: 4, vatTu: 2 } },
];
const acceptanceSetting = {
  vaiTroKy: { NOI_BO: ['CHI_HUY_TRUONG'], CONG_VIEC: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], GIAI_DOAN: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'], HOAN_THANH: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] },
  noiBoDatTruoc: false, canCu: null, laMacDinh: true, trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  vaiTroCoThe: [{ ma: 'CHI_HUY_TRUONG', ten: 'chỉ huy trưởng', coTaiKhoan: true }, { ma: 'TU_VAN_GIAM_SAT', ten: 'tư vấn giám sát', coTaiKhoan: false }, { ma: 'CHU_DAU_TU', ten: 'chủ đầu tư', coTaiKhoan: false }],
  ghiChuPhapLy: 'Phần mềm chỉ ghi nhận hình thức ký; không tự khẳng định giá trị pháp lý của chữ ký (PL-16, chưa đối chiếu).',
};
const acceptanceRecord = {
  id: 'r1', projectId: 'p1', contractId: 'c1', requestId: null, type: 'CONG_VIEC', number: 'BB-GL-01', date: '2026-11-21T00:00:00.000Z', wbsNodeId: 'w2', location: 'Bệ trụ T1',
  basisDrawings: 'BV-T1-01 (giả lập)', basisStandards: 'Tiêu chuẩn nêu trong hợp đồng (giả lập)', basisTests: 'Phiếu nén mẫu giả lập', basisMaterialCerts: null, diaryIds: ['d1'], internalRecordId: null,
  conclusion: 'DAT', defects: null, defectsDueDate: null, status: 'CHO_KY', authorId: 'u9', nguoiLap: 'Kỹ thuật giả lập', round: 1, submittedAt: '2026-11-21T03:00:00.000Z', signedAt: null, cancelReason: null,
  version: 1, previousVersionId: null, revisionReason: null, reacceptsId: null, signedHash: null,
  lines: [
    { id: 'l1', boqLineKey: 'k1', quantity: '30', note: null, maHieu: 'AF.11213', noiDung: 'Bê tông bệ trụ cầu, đá 1x2, mác 300', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '150.0000', vuotNhatKy: false, choPhatSinh: false },
    { id: 'l2', boqLineKey: 'k2', quantity: '4.5', note: 'Theo phiếu cân giả lập', maHieu: 'AF.61120', noiDung: 'Gia công, lắp dựng cốt thép bệ trụ', donVi: 'tấn', khoiLuongHopDong: '96.5000', luyKeNghiemThu: '40.0000', vuotNhatKy: true, choPhatSinh: false },
  ],
  signatures: [], tinhVaoLuyKe: false, canhBao: ['Dòng "Gia công, lắp dựng cốt thép bệ trụ": lũy kế nghiệm thu vượt nhật ký đã xác nhận (dữ liệu giả).'], vaiTroKyBatBuoc: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], conThieuChuKy: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'],
  phienBanMoi: [], biThayTheBoiId: null, nghiemThuLai: [], banDaKyNguyenVen: null, ghiChuPhapLy: acceptanceSetting.ghiChuPhapLy,
};
const acceptanceRows = [
  { id: 'r1', number: 'BB-GL-01', type: 'CONG_VIEC', date: '2026-11-21T00:00:00.000Z', status: 'CHO_KY', conclusion: 'DAT', contractId: 'c1', wbsNodeId: 'w2', location: 'Bệ trụ T1', version: 1, reacceptsId: null, soDong: 2, nguoiLap: 'Kỹ thuật giả lập' },
  { id: 'r0', number: 'BB-GL-00', type: 'NOI_BO', date: '2026-11-18T00:00:00.000Z', status: 'DA_KY', conclusion: 'DAT_CO_DIEU_KIEN', contractId: 'c1', wbsNodeId: 'w2', location: 'Bệ trụ T1', version: 2, reacceptsId: null, soDong: 1, nguoiLap: 'Kỹ thuật giả lập' },
];

// ---- M4-4: dữ liệu giả cho màn hình thanh toán.
const paymentRows = [
  { id: 'ky1', periodNo: 1, fromDate: '2026-09-01T00:00:00.000Z', toDate: '2026-09-30T00:00:00.000Z', status: 'DA_CHOT', soDong: 3, giaTriKyNay: '533300000', luyKeDenKyNay: '533300000', giaTriDeNghi: '453300000', giaTriDuocChapNhan: '453300000' },
  { id: 'ky2', periodNo: 2, fromDate: '2026-10-01T00:00:00.000Z', toDate: '2026-10-31T00:00:00.000Z', status: 'NHAP', soDong: 2, giaTriKyNay: '508400001', luyKeDenKyNay: '1041700001', giaTriDeNghi: '432140001', giaTriDuocChapNhan: null },
];
const payLine = (change) => ({
  lineKey: 'k1', phanId: 'part1', loaiGia: 'DON_GIA_CO_DINH', cachTinh: 'KHOI_LUONG', maHieu: 'AF.11213', noiDung: 'Bê tông bệ trụ cầu, đá 1x2, mác 300', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '150.0000',
  khoiLuongKyTruoc: '80.0000', khoiLuongKyNay: '70.0000', khoiLuongLuyKe: '150.0000', toiDaKyNay: '70.0000', phatSinhChoDuyet: '0.0000', tyLeKyTruoc: null, tyLeLuyKe: null,
  unitPrice: '2500000', lineValue: '2000000000', previousAmount: '200000000', amount: '175000000', cumulativeAmount: '375000000', coTrongKy: true, ...change,
});
const paymentPeriod = {
  id: 'ky2', projectId: 'p1', contractId: 'c1', periodNo: 2, fromDate: '2026-10-01T00:00:00.000Z', toDate: '2026-10-31T00:00:00.000Z', status: 'NHAP', note: 'Kỳ tháng 10 (giả lập)', returnReason: null, phienBan: { seq: 0, number: 'HĐ-GL-01' },
  dong: [
    payLine({}),
    payLine({ lineKey: 'k3', maHieu: 'AF.61120', noiDung: 'Gia công, lắp dựng cốt thép bệ trụ, đường kính ≤ 18 mm', donVi: 'tấn', khoiLuongHopDong: '96.5000', luyKeNghiemThu: '20.5005', khoiLuongKyTruoc: '0.0000', khoiLuongKyNay: '0.0000', khoiLuongLuyKe: '0.0000', toiDaKyNay: '20.5005', unitPrice: '21800000', lineValue: '2103700000', previousAmount: '0', amount: '0', cumulativeAmount: '0', coTrongKy: false }),
    payLine({ lineKey: 'k2', phanId: 'part2', loaiGia: 'TRON_GOI', cachTinh: 'TY_LE', maHieu: null, noiDung: 'Lán trại, đường công vụ', donVi: 'trọn gói', khoiLuongHopDong: '1.0000', luyKeNghiemThu: null, khoiLuongKyTruoc: null, khoiLuongKyNay: null, khoiLuongLuyKe: null, toiDaKyNay: null, phatSinhChoDuyet: null, tyLeKyTruoc: 3333, tyLeLuyKe: 6667, unitPrice: '1000000001', lineValue: '1000000001', previousAmount: '333300000', amount: '333400001', cumulativeAmount: '666700001' }),
  ],
  tong: { giaTriKyNay: '508400001', luyKeKyTruoc: '533300000', luyKeDenKyNay: '1041700001' },
  tongHop: {
    giaTriThucHien: '508400001', phatSinhDaDuyet: '0', canCuPhatSinh: null, dieuChinhGia: '0', canCuDieuChinhGia: null, giaTriKy: '508400001', congThueGtgt: false, thueSuatHopDongPhanVan: 800, thueGtgt: '0', giaTriSauThue: '508400001',
    tamUng: { soDuTruocKy: '900000000', thuHoiDuKien: '50840000', lyDoDuKien: [], thuHoi: '50840000', suaTay: false, lyDoSuaTay: null, soDuSauKy: '849160000' },
    giuLai: { daGiuLaiTruocKy: '26665000', duKien: '25420000', giuLai: '25420000', suaTay: false, lyDoSuaTay: null, tran: '250000000' },
    khauTruKhac: [], tongKhauTruKhac: '0', giaTriDeNghi: '432140001', giaTriDuocChapNhan: null,
    luyKe: { giaTriSauThueKyTruoc: '533300000', giaTriSauThueDenKyNay: '1041700001', deNghiDenKyNay: '885440001' }, tranThanhToan: '100000000000', vuotTran: false, loi: [],
    canhBao: ['PL-21: đến mốc thu hồi hết mà còn dư tạm ứng (dữ liệu giả, quy tắc chưa đối chiếu).'], canDieuChinh: [],
  },
};
const paymentDossier = {
  danhMuc: { phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' }, du: false, thieu: ['Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói'],
  ghiChuPhapLy: 'Danh mục hồ sơ là cấu hình, chưa đối chiếu với văn bản gốc (PL-03, CHUA-DOI-CHIEU). Thiếu tài liệu chỉ hiển thị, không chặn luồng duyệt.',
  taiLieu: [
    { ma: 'BANG_GIA_TRI_KHOI_LUONG', ten: 'Bảng xác định giá trị khối lượng hoàn thành', batBuoc: true, nguon: 'PHAN_MEM', trangThai: 'DU', ghiChu: null, tep: null },
    { ma: 'GIAY_DE_NGHI', ten: 'Giấy đề nghị thanh toán', batBuoc: true, nguon: 'PHAN_MEM', trangThai: 'DU', ghiChu: null, tep: null },
    { ma: 'BIEN_BAN_NGHIEM_THU', ten: 'Biên bản nghiệm thu khối lượng của kỳ (đã ký)', batBuoc: true, nguon: 'TEP', trangThai: 'DU', ghiChu: 'Biên bản BB-GL-01', tep: { id: 'f1', fileName: 'bien-ban-nghiem-thu-gia-lap.pdf' } },
    { ma: 'XAC_NHAN_TY_LE', ten: 'Biên bản xác nhận tỷ lệ hoặc mốc hoàn thành của phần trọn gói', batBuoc: true, nguon: 'TEP', trangThai: 'THIEU', ghiChu: null, tep: null },
    { ma: 'TAI_LIEU_KHAC', ten: 'Tài liệu khác theo yêu cầu của bên giao thầu', batBuoc: false, nguon: 'TEP', trangThai: 'KHONG_AP_DUNG', ghiChu: 'Chủ đầu tư không yêu cầu thêm (giả lập)', tep: null },
  ],
};
const T = (giaTri) => ({ loai: 'TIEN', giaTri });
const K = (giaTri) => ({ loai: 'KHOI_LUONG', giaTri });
const C = (giaTri) => ({ loai: 'CHU', giaTri });
const X = { loai: 'TRONG' };
const paymentPrint = {
  bieuMau: { phienBan: 0, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', bangGiaTri: 'Bảng xác định giá trị khối lượng hoàn thành', giayDeNghi: 'Giấy đề nghị thanh toán' },
  ghiChuDoiChieu: 'Bố cục theo cấu hình của phần mềm (phiên bản 0), chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU).',
  hopDong: { so: 'HĐ-GL-01', chieu: 'NHAN_THAU', benGiao: 'Ban quản lý dự án giả lập', benNhan: 'Liên danh Xây lắp 368 — Công ty giả lập B' }, ky: { so: 2, tuNgay: '2026-10-01', denNgay: '2026-10-31', trangThai: 'NHAP' },
  bang: {
    cot: [['stt', 'STT', false], ['maHieu', 'Mã hiệu', false], ['noiDung', 'Nội dung công việc', false], ['donVi', 'Đơn vị', false], ['klHopDong', 'Khối lượng theo hợp đồng', true], ['klKyTruoc', 'Lũy kế đến hết kỳ trước', true], ['klKyNay', 'Thực hiện kỳ này', true], ['klLuyKe', 'Lũy kế đến hết kỳ này', true], ['tyLe', 'Tỷ lệ hoàn thành lũy kế', false], ['donGia', 'Đơn giá (đồng)', true], ['ttHopDong', 'Thành tiền theo hợp đồng (đồng)', true], ['ttKyTruoc', 'Thành tiền lũy kế đến hết kỳ trước (đồng)', true], ['ttKyNay', 'Thành tiền kỳ này (đồng)', true], ['ttLuyKe', 'Thành tiền lũy kế đến hết kỳ này (đồng)', true]].map(([ma, tieuDe, so]) => ({ ma, tieuDe, so })),
    dong: [
      [C('1'), C('AF.11213'), C('Bê tông bệ trụ cầu, đá 1x2, mác 300'), C('m3'), K('800.0000'), K('80.0000'), K('70.0000'), K('150.0000'), X, T('2500000'), T('2000000000'), T('200000000'), T('175000000'), T('375000000')],
      [C('2'), X, C('Lán trại, đường công vụ'), C('trọn gói'), X, X, X, X, C('66,67%'), X, T('1000000001'), T('333300000'), T('333400001'), T('666700001')],
    ],
    tong: [C('Tổng cộng'), X, X, X, X, X, X, X, X, X, T('3000000001'), T('533300000'), T('508400001'), T('1041700001')],
  },
  giayDeNghi: [['Giá trị thực hiện kỳ này', '508400001'], ['Thu hồi tạm ứng', '50840000'], ['Tiền giữ lại', '25420000'], ['Giá trị đề nghị thanh toán kỳ này', '432140001']].map(([nhan, soTien], i) => ({ ma: `d${i}`, nhan, soTien })),
};

// ---- M5-3: dữ liệu giả cho màn hình dòng tiền (mọi tên, số đều là giả).
const cashSummary = {
  chieu: 'THU', daNghiemThu: '1041700001',
  nghiaVuHoaDon: { soChoLap: 1, giaTriChoLap: '508400001', soQuaHan: 1, soMien: 0 },
  hoaDon: { soHoaDon: 1, truocThue: '484818182', thue: '48481818', tong: '533300000' },
  thuChi: { soLan: 2, tong: '458300000', daPhanBo: '453300000', chuaPhanBo: '5000000' },
  kyThanhToan: [
    { id: 'ky1', periodNo: 1, status: 'DA_CHOT', giaTri: '453300000', daThuChi: '453300000', conLai: '0' },
    { id: 'ky2', periodNo: 2, status: 'DA_GUI', giaTri: '432140001', daThuChi: '0', conLai: '432140001' },
  ],
};
const cashObligations = [
  { id: 'nv1', amount: '533300000', arisenDate: '2026-09-28', dueDate: '2026-09-28', ruleCode: 'PL-10-HAN-LAP-HOA-DON', ruleVersion: 1, trangThai: 'DA_LAP', exemptReason: null, soHoaDon: 1, daLapSauThue: '533300000', quaHan: false, soNgayQuaHan: null, bienBan: { id: 'r1', so: 'BB-NT-014', phienBan: 1 }, canhBao: [] },
  { id: 'nv2', amount: '508400001', arisenDate: '2026-10-29', dueDate: '2026-10-29', ruleCode: 'PL-10-HAN-LAP-HOA-DON', ruleVersion: 1, trangThai: 'CHO_LAP', exemptReason: null, soHoaDon: 0, daLapSauThue: '0', quaHan: true, soNgayQuaHan: 29, bienBan: { id: 'r1', so: 'BB-NT-021', phienBan: 2 }, canhBao: [] },
];
const cashInvoices = [
  { id: 'hd1', kind: 'GOC', number: '0000128', series: '1C26TGL', date: '2026-09-30', amountBeforeTax: '493796296', vatRateBp: 800, vatAmount: '39503704', totalAmount: '533300000', paymentPeriodId: 'ky1', obligationId: 'nv1', originalInvoiceId: null, note: null, cancelReason: null, trangThai: 'HIEU_LUC', giaTriHieuLuc: { truocThue: '493796296', thue: '39503704', tong: '533300000' }, daPhanBo: '0', conLai: '533300000' },
  { id: 'hd2', kind: 'GOC', number: '0000131', series: '1C26TGL', date: '2026-10-02', amountBeforeTax: '1000000', vatRateBp: 800, vatAmount: '80000', totalAmount: '1080000', paymentPeriodId: null, obligationId: null, originalInvoiceId: null, note: 'Nhập nhầm', cancelReason: 'Nhập nhầm hợp đồng', trangThai: 'DA_HUY', giaTriHieuLuc: { truocThue: '0', thue: '0', tong: '0' }, daPhanBo: '0', conLai: '0' },
];
const cashEntries = [
  { id: 't1', direction: 'THU', date: '2026-10-20', amount: '453300000', documentRef: 'Báo có 2010/GL', note: 'Thanh toán kỳ 1', cancelReason: null, trangThai: 'HIEU_LUC', daPhanBo: '453300000', chuaPhanBo: '0', allocations: [{ id: 'a1', invoiceId: null, paymentPeriodId: 'ky1', amount: '453300000' }] },
  { id: 't2', direction: 'THU', date: '2026-11-18', amount: '5000000', documentRef: 'Báo có 1811/GL', note: null, cancelReason: null, trangThai: 'HIEU_LUC', daPhanBo: '0', chuaPhanBo: '5000000', allocations: [] },
];
const cashDebt = {
  loaiCongNo: 'PHAI_THU', doiTac: 'Ban quản lý dự án giả lập', laLienDanh: true, soNgayThanhToan: 28, nguonSoNgayThanhToan: 'HOP_DONG',
  khoan: [
    { loai: 'KY', id: 'ky1', nhan: 'Kỳ thanh toán 1 (gửi hồ sơ 02/10/2026)', giaTri: '453300000', dieuChinhHoaDon: '0', daThuChi: '453300000', conLai: '0', conLai368: '0', hanThanhToan: '2026-10-30', nguonHan: 'HOP_DONG', nhomTuoi: 'DA_TRA_DU', soNgayQuaHan: null },
    { loai: 'KY', id: 'ky2', nhan: 'Kỳ thanh toán 2 (gửi hồ sơ 03/11/2026)', giaTri: '432140001', dieuChinhHoaDon: '0', daThuChi: '0', conLai: '432140001', conLai368: '172856000', hanThanhToan: '2026-12-01', nguonHan: 'HOP_DONG', nhomTuoi: 'CHUA_DEN_HAN', soNgayQuaHan: null },
  ],
  tong: { giaTri: '885440001', daThuChi: '453300000', conLai: '432140001', quaHan: '0', thuTruocChuaPhanBo: '5000000', congNoRong: '427140001' },
  phan368: { conLai: '172856000', quaHan: '0', thuTruocChuaPhanBo: '2000000', congNoRong: '170856000' },
  tuoiNo: [['CHUA_CO_HAN', 0, '0', '0'], ['CHUA_DEN_HAN', 1, '432140001', '172856000'], ['0-30', 0, '0', '0'], ['31-60', 0, '0', '0'], ['61-90', 0, '0', '0'], ['TREN_90', 0, '0', '0']].map(([nhom, soKhoan, conLai, conLai368]) => ({ nhom, soKhoan, conLai, conLai368 })),
  canhBao: [],
};
const cashJv = {
  phanBo: [{ id: 'pb1', cashEntryId: 't1', amount: '453300000', status: 'DA_DUYET', cachChia: 'theo phần việc của kỳ', note: null, decisionNote: null, createdAt: '2026-10-21', tongPhanBo: '453300000',
    dong: [{ id: 'd1', thanhVienId: 'tv1', thanhVien: 'Công ty giả lập B', la368: false, soTien: '271980000', daChuyenNgay: '2026-10-23', chungTuChuyen: 'UNC 2310/GL' }, { id: 'd2', thanhVienId: 'tv2', thanhVien: 'Xây lắp 368', la368: true, soTien: '181320000', daChuyenNgay: null, chungTuChuyen: null }] }],
  theoThanhVien: [
    { thanhVienId: 'tv1', thanhVien: 'Công ty giả lập B', vaiTro: 'THANH_VIEN', la368: false, duocChia: '271980000', daChuyen: '271980000', conPhaiChuyen: '0' },
    { thanhVienId: 'tv2', thanhVien: 'Xây lắp 368', vaiTro: 'DUNG_DAU', la368: true, duocChia: '181320000', daChuyen: '0', conPhaiChuyen: '0' },
  ],
  tong: { daDuyet: '453300000', phan368: '181320000', conPhaiChuyenThanhVienKhac: '0', choDuyet: '0' },
};
const cashForecast = {
  tuNgay: '2026-11-27', soNgay: 90, quaHan: { thu: '0', chi: '37800000' },
  khoang: Array.from({ length: 13 }, (_, i) => {
    const from = new Date(Date.UTC(2026, 10, 27 + i * 7));
    const to = new Date(Date.UTC(2026, 10, 27 + i * 7 + (i === 12 ? 5 : 6)));
    const thu = i === 0 ? '172856000' : i === 5 ? '96000000' : '0';
    const chi = i === 1 ? '210000000' : i === 6 ? '54000000' : '0';
    const luyKe = ['172856000', '-37144000', '-37144000', '-37144000', '-37144000', '58856000', '4856000', '4856000', '4856000', '4856000', '4856000', '4856000', '4856000'][i];
    return { tuNgay: from.toISOString(), denNgay: to.toISOString(), thu, chi, rong: String(BigInt(thu) - BigInt(chi)), luyKe };
  }),
  trongKy: { thu: '268856000', chi: '264000000', rong: '4856000' }, sauKy: { thu: '0', chi: '0' }, chuaCoHan: { thu: '40000000', chi: '0' },
  khoanLon: [
    { loai: 'CHI', hanThanhToan: '2026-12-05', soTien: '210000000', hopDong: 'HĐTP-GL-01', khoan: 'Kỳ thanh toán 1 (gửi hồ sơ 07/11/2026)' },
    { loai: 'THU', hanThanhToan: '2026-12-01', soTien: '172856000', hopDong: 'HĐ-GL-01', khoan: 'Kỳ thanh toán 2 (gửi hồ sơ 03/11/2026)' },
  ],
  ghiChu: 'Dự báo theo hạn thanh toán của các khoản còn phải thu, phải trả; khoản phải thu chỉ tính phần của 368. Không phải cam kết ngày tiền về.',
};

// ---- M9-5: dữ liệu giả cho màn hình vật tư – kho (mọi tên, số đều là giả).
const stockWarehouse = { id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình cầu giả lập', loai: 'CONG_TRINH', diaDiem: 'Bãi đúc bờ bắc (giả lập)', dangDung: true };
const stockRow = (vatTuId, ma, ten, donVi, soLuong, giaBinhQuan) => ({ khoId: 'k1', vatTuId, ma, ten, donVi, nhom: null, soLuong, giaBinhQuan, giaTri: String(Math.round(Number(soLuong) * Number(giaBinhQuan))) });
const stockRows = [
  stockRow('xm', 'XM-PCB40', 'Xi măng PCB40 (giả lập)', 'tấn', '36.5000', '1500000'),
  stockRow('thep16', 'THEP-D16', 'Thép thanh vằn D16 CB400-V (giả lập)', 'kg', '12480.0000', '15200'),
  stockRow('da12', 'DA-1X2', 'Đá dăm 1x2 (giả lập)', 'm3', '185.2500', '285000'),
  stockRow('cat', 'CAT-VANG', 'Cát vàng đổ bê tông (giả lập)', 'm3', '96.0000', '410000'),
  stockRow('pg', 'PG-R4', 'Phụ gia siêu dẻo R4 (giả lập)', 'lít', '0.0000', '0'),
];
const stockProject = { projectId: 'p1', daCheGia: false, kho: [{ kho: stockWarehouse, dong: stockRows }] };
const voucherHead = { projectId: 'p1', khoId: 'k1', khoNhanId: null, nhaCungCapId: null, donMuaId: null, soChungTu: null, doiTuongXuat: null, hangMucId: null, toDoi: null, hopDongThauPhuId: null, lyDo: null, ghiChu: null, nguoiLapId: 'u9', ghiSoLuc: null, nguoiDuyetVuotDinhMucId: null };
const stockVouchers = [
  { ...voucherHead, id: 'px1', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0003', trangThai: 'NHAP', ngay: '2026-11-26', doiTuongXuat: 'TO_DOI', toDoi: 'Tổ bê tông số 2 (giả lập)', lyDo: 'Đổ bù thân trụ T2', soDong: 1 },
  { ...voucherHead, id: 'px0', loai: 'PHIEU_XUAT', soPhieu: 'PX-KCT-01-0002', trangThai: 'DA_GHI_SO', ngay: '2026-11-22', doiTuongXuat: 'THAU_PHU', hopDongThauPhuId: 'c2', soDong: 2 },
  { ...voucherHead, id: 'pn1', loai: 'PHIEU_NHAP', soPhieu: 'PN-KCT-01-0001', trangThai: 'DA_GHI_SO', ngay: '2026-11-20', donMuaId: 'dm1', soChungTu: 'Biên bản giao nhận 0112 (giả lập)', soDong: 1 },
];
const voucherLine = { soLuongChungTu: null, chenhLechChungTu: null, coDonGia: true, soLo: null, mucVuotDinhMuc: null };
const stockVoucher = {
  ...stockVouchers[0], daCheGia: false, tongGiaTri: null,
  dong: [{ ...voucherLine, id: 'd1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '12.5000', donGia: null, giaTri: null }],
  dinhMuc: { canhBao: [{ dongId: 'd1', muc: 2, noiDung: 'Xi măng PCB40 (giả lập): lũy kế xuất 52,5 tấn cho dòng "Bê tông bệ trụ" vượt 105% mức được phép 48 tấn.' }], canDuyet: true, daDuyet: false },
};
const stockAwaiting = [{ id: 'dm1', so: 'DM-0001', ngay: '2026-11-18', nhaCungCap: 'Công ty vật liệu giả lập', ngayGiaoDuKien: '2026-11-28', dong: [
  { dongDonMuaId: 'dl1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuongDat: '60.0000', daNhan: '40.0000', conNhan: '20.0000' },
  { dongDonMuaId: 'dl2', vatTuId: 'thep16', maVatTu: 'THEP-D16', tenVatTu: 'Thép thanh vằn D16 CB400-V (giả lập)', donVi: 'kg', soLuongDat: '20000.0000', daNhan: '12480.0000', conNhan: '7520.0000' },
] }];
const stockRequisitions = [
  { id: 'dx2', so: 'DX-0002', trangThai: 'CHO_DUYET', ngay: '2026-11-25', ghiChu: 'Vật tư đổ thân trụ T3, T4 (giả lập)', giaiTrinh: null, nguoiLapId: 'u9', ghiChuQuyetDinh: null, soDong: 2 },
  { id: 'dx1', so: 'DX-0001', trangThai: 'DA_DUYET', ngay: '2026-11-15', ghiChu: 'Vật tư bệ trụ T1, T2 (giả lập)', giaiTrinh: null, nguoiLapId: 'u9', ghiChuQuyetDinh: 'Đồng ý', soDong: 2 },
];
const reqLine = (id, vatTuId, maVatTu, tenVatTu, donVi, soLuong, dinhMuc) => ({ id, vatTuId, maVatTu, tenVatTu, donVi, soLuong, soLuongDuyet: null, ngayCan: '2026-12-05', ghiChu: null, daDatMua: '0.0000', daNhan: '0.0000', conDuocMua: null, donMua: [], dinhMuc });
const stockRequisition = { ...stockRequisitions[0], vuotNhuCau: true, dong: [
  reqLine('l1', 'xm', 'XM-PCB40', 'Xi măng PCB40 (giả lập)', 'tấn', '280.0000', { vuot: true, noiDung: 'Xi măng PCB40 (giả lập): lũy kế đề xuất 340 tấn vượt nhu cầu 320 tấn theo định mức của dòng "Bê tông bệ trụ".' }),
  reqLine('l2', 'thep16', 'THEP-D16', 'Thép thanh vằn D16 CB400-V (giả lập)', 'kg', '18000.0000', null),
] };
const normRow = (k, maDong, noiDung, vatTuId, maVatTu, tenVatTu, donVi, dinhMuc, nhuCau, duocPhep, daXuat, tyLePhanVan, mucVuot) => ({ dongBoqKey: k, maDong, noiDung, donViDong: 'm3', vatTuId, maVatTu, tenVatTu, donVi, coDinhMuc: true, dinhMuc, nhuCau, duocPhep, daXuat, conDuocDung: (Number(duocPhep) - Number(daXuat)).toFixed(4), tyLePhanVan, mucVuot, daDeXuat: nhuCau, conDuocDeXuat: '0.0000' });
const stockNorms = {
  ngay: '2026-11-27', cauHinh: { mucCanhBaoPhanVan: 10000, mucCanDuyetPhanVan: 10500, coSo: 'NHAT_KY_DA_XAC_NHAN', laMacDinh: true },
  dong: [
    normRow('k1', 'AF.11213', 'Bê tông bệ trụ cầu, đá 1x2, mác 300', 'xm', 'XM-PCB40', 'Xi măng PCB40 (giả lập)', 'tấn', '0.400000', '320.0000', '48.0000', '52.5000', 10938, 2),
    normRow('k1', 'AF.11213', 'Bê tông bệ trụ cầu, đá 1x2, mác 300', 'da12', 'DA-1X2', 'Đá dăm 1x2 (giả lập)', 'm3', '0.850000', '680.0000', '102.0000', '104.0000', 10196, 1),
    normRow('k3', 'AF.11223', 'Bê tông thân trụ cầu, đá 1x2, mác 350', 'xm', 'XM-PCB40', 'Xi măng PCB40 (giả lập)', 'tấn', '0.450000', '562.8375', '90.0000', '61.0000', 6778, 0),
  ],
  theoVatTu: [
    { vatTuId: 'da12', maVatTu: 'DA-1X2', tenVatTu: 'Đá dăm 1x2 (giả lập)', donVi: 'm3', nhuCau: '680.0000', duocPhep: '102.0000', daXuat: '104.0000', conDuocDung: '-2.0000', tonKhoDuAn: '185.2500' },
    { vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', nhuCau: '882.8375', duocPhep: '138.0000', daXuat: '113.5000', conDuocDung: '24.5000', tonKhoDuAn: '36.5000' },
  ],
};
const stockOrders = [
  { id: 'dm2', so: 'DM-0002', trangThai: 'CHO_DUYET', ngay: '2026-11-26', nhaCungCapId: 'ncc2', nhaCungCap: 'Công ty thép giả lập', thueSuatPhanVan: 1000, tongTruocThue: '273600000', tienThue: '27360000', tong: '300960000', dieuKhoanThanhToan: 'Thanh toán trong 30 ngày kể từ ngày giao đủ hàng (giả lập)', ngayGiaoDuKien: '2026-12-03', nguoiLapId: 'u8', ghiChuQuyetDinh: null, lyDoDong: null, soDong: 1 },
  { id: 'dm1', so: 'DM-0001', trangThai: 'DA_DUYET', ngay: '2026-11-18', nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty vật liệu giả lập', thueSuatPhanVan: 1000, tongTruocThue: '394000000', tienThue: '39400000', tong: '433400000', dieuKhoanThanhToan: null, ngayGiaoDuKien: '2026-11-28', nguoiLapId: 'u8', ghiChuQuyetDinh: 'Đồng ý', lyDoDong: null, soDong: 2 },
];
const stockOrder = { ...stockOrders[0], bacDuyet: { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] }, phieuNhap: [],
  dong: [{ id: 'dl9', maVatTu: 'THEP-D16', tenVatTu: 'Thép thanh vằn D16 CB400-V (giả lập)', donVi: 'kg', soLuong: '18000.0000', donGia: '15200', thanhTien: '273600000', daNhan: '0.0000', conNhan: '18000.0000', soDeXuat: 'DX-0001', goiYGia: { noiDung: 'Đơn giá cao hơn 12,59% so với lần mua gần nhất (đơn DM-0001). Gợi ý xem lại, không chặn.' } }] };
const supplierInvoices = [
  { id: 'hd1', donMuaId: 'dm1', soDonMua: 'DM-0001', nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty vật liệu giả lập', so: '0000412', kyHieu: '1C26TVL', ngay: '2026-11-24', hanThanhToan: '2026-12-24', truocThue: '90000000', tienThue: '9000000', tong: '99000000', trangThai: 'GIU_LAI', daTra: '0', conPhaiTra: '99000000', nguoiLapId: 'u7', lyDoHuy: null },
  { id: 'hd0', donMuaId: 'dm1', soDonMua: 'DM-0001', nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty vật liệu giả lập', so: '0000398', kyHieu: '1C26TVL', ngay: '2026-11-21', hanThanhToan: '2026-12-21', truocThue: '189696000', tienThue: '18969600', tong: '208665600', trangThai: 'DA_DUYET', daTra: '100000000', conPhaiTra: '108665600', nguoiLapId: 'u7', lyDoHuy: null },
];
const supplierInvoice = { ...supplierInvoices[0], canhBao: [],
  doiChieu: { khop: false, dungSai: { soLuongPhanVan: 0, giaPhanVan: 0 }, dong: [{ dongId: 'h1', soLuongHoaDon: '60.0000', luyKeHoaDon: '60.0000', soLuongDat: '60.0000', soLuongDaNhap: '40.0000', donGiaHoaDon: '1500000', donGiaDonMua: '1500000', khop: false, lech: [{ ma: 'VUOT_SO_LUONG_NHAP', noiDung: 'Xi măng PCB40 (giả lập): lũy kế hóa đơn 60.0000 vượt số đã nhập kho 40.0000.' }] }] },
  dong: [{ id: 'h1', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '60.0000', donGia: '1500000', thanhTien: '90000000' }] };
const supplierDebtRow = (nhaCungCapId, nhaCungCap, v) => ({ nhaCungCapId, nhaCungCap, soDuAn: 1, hoaDonTruocThue: '0', hoaDonChoDuyet: '0', daPhanBo: v.daChi, conPhaiTraSauTraTruoc: v.conPhaiTra, ...v });
const supplierDebt = {
  ngayXet: '2026-11-27', mocTuoiNoNgay: [30, 60, 90],
  nhaCungCap: [
    supplierDebtRow('ncc1', 'Công ty vật liệu giả lập', { giaTriDonMua: '433400000', hangDaNhap: '249696000', hoaDonTong: '307665600', hoaDonGiuLai: '99000000', hoaDonDuocDuyetTra: '208665600', hangVeChuaHoaDon: '0', daChi: '100000000', traTruoc: '0', conPhaiTra: '108665600', tuoiNo: { CHUA_CO_HAN: '0', CHUA_DEN_HAN: '108665600', '0-30': '0', '31-60': '0', '61-90': '0', TREN_90: '0' } }),
    supplierDebtRow('ncc2', 'Công ty thép giả lập', { giaTriDonMua: '0', hangDaNhap: '0', hoaDonTong: '0', hoaDonGiuLai: '0', hoaDonDuocDuyetTra: '0', hangVeChuaHoaDon: '0', daChi: '50000000', traTruoc: '50000000', conPhaiTra: '0', tuoiNo: { CHUA_CO_HAN: '0', CHUA_DEN_HAN: '0', '0-30': '0', '31-60': '0', '61-90': '0', TREN_90: '0' } }),
  ],
  tong: { giaTriDonMua: '433400000', hangDaNhap: '249696000', hoaDonTong: '307665600', hoaDonGiuLai: '99000000', hoaDonChoDuyet: '0', hoaDonDuocDuyetTra: '208665600', hangVeChuaHoaDon: '0', daChi: '150000000', traTruoc: '50000000', conPhaiTra: '108665600', conPhaiTraSauTraTruoc: '58665600', tuoiNo: { CHUA_CO_HAN: '0', CHUA_DEN_HAN: '108665600', '0-30': '0', '31-60': '0', '61-90': '0', TREN_90: '0' } },
};

// ---- M9-7: dữ liệu giả cho định mức theo phiên bản, sổ kho, truy vết, vật tư cấp hộ, cấu hình mua hàng (mọi tên, số đều là giả).
const normList = { phienBanId: 'v0', dong: [
  { dongBoqKey: 'k1', ma: 'AF.11213', noiDung: 'Bê tông bệ trụ cầu, đá 1x2, mác 300', donVi: 'm3', khoiLuong: '800.0000', vatTu: [
    { vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', dinhMuc: '0.400000', cuaPhienBanNay: true, nhuCau: '320.0000' },
    { vatTuId: 'da12', maVatTu: 'DA-1X2', tenVatTu: 'Đá dăm 1x2 (giả lập)', donVi: 'm3', dinhMuc: '0.850000', cuaPhienBanNay: true, nhuCau: '680.0000' },
  ] },
  { dongBoqKey: 'k3', ma: 'AF.11223', noiDung: 'Bê tông thân trụ cầu, đá 1x2, mác 350', donVi: 'm3', khoiLuong: '1250.7500', vatTu: [{ vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', dinhMuc: '0.450000', cuaPhienBanNay: true, nhuCau: '562.8375' }] },
  { dongBoqKey: 'k2', ma: 'AF.61120', noiDung: 'Gia công, lắp dựng cốt thép bệ trụ, đường kính ≤ 18 mm', donVi: 'tấn', khoiLuong: '96.5000', vatTu: [] },
] };
const ledgerRow = (thuTu, ngay, phieuId, soPhieu, loaiPhieu, soLuong, giaTri, tonSau, giaTriTonSau) => ({ thuTu, ngay, phieuId, soPhieu, loaiPhieu, phieuCuaKhoKhac: false, vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong, giaTri, tonSau, giaTriTonSau, giaBinhQuanSau: '1500000' });
const stockLedger = { kho: stockWarehouse, daCheGia: false, dong: [
  ledgerRow(1, '2026-11-20', 'pn1', 'PN-KCT-01-0001', 'PHIEU_NHAP', '40.0000', '60000000', '40.0000', '60000000'),
  ledgerRow(2, '2026-11-22', 'px0', 'PX-KCT-01-0002', 'PHIEU_XUAT', '-12.5000', '-18750000', '27.5000', '41250000'),
  ledgerRow(3, '2026-11-23', 'ph1', 'PH-KCT-01-0001', 'PHIEU_HOAN', '2.0000', '3000000', '29.5000', '44250000'),
  ledgerRow(4, '2026-11-24', 'pn2', 'PN-KCT-01-0002', 'PHIEU_NHAP', '7.0000', '10500000', '36.5000', '54750000'),
] };
const postedIssue = { ...stockVouchers[1], daCheGia: false, tongGiaTri: '21790000', dong: [
  { ...voucherLine, id: 'e1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '12.5000', donGia: '1500000', giaTri: '18750000', soLo: 'LÔ 2611-A (giả lập)', mucVuotDinhMuc: 0 },
  { ...voucherLine, id: 'e2', vatTuId: 'thep16', maVatTu: 'THEP-D16', tenVatTu: 'Thép thanh vằn D16 CB400-V (giả lập)', donVi: 'kg', soLuong: '200.0000', donGia: '15200', giaTri: '3040000', mucVuotDinhMuc: null },
] };
const receiptSource = (id, soPhieu, ngay, soLuong, soLo) => ({ loai: 'PHIEU_NHAP', phieuNhap: { id, soPhieu, ngay, soLuong, soLo, soChungTu: 'Biên bản giao nhận 0112 (giả lập)', nhaCungCap: 'Công ty vật liệu giả lập' }, donMua: { id: 'dm1', so: 'DM-0001', ngay: '2026-11-18', nhaCungCap: 'Công ty vật liệu giả lập' }, deXuat: { id: 'dx1', so: 'DX-0001', ngay: '2026-11-15' } });
const stockTrace = { phieuId: 'px0', soPhieu: 'PX-KCT-01-0002', loai: 'PHIEU_XUAT', phieuXuatGoc: null, dong: [
  { dongId: 'e1', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', soLuong: '12.5000', soLo: 'LÔ 2611-A (giả lập)', nguon: [receiptSource('pn1', 'PN-KCT-01-0001', '2026-11-20', '40.0000', 'LÔ 2611-A (giả lập)')] },
  { dongId: 'e2', vatTuId: 'thep16', maVatTu: 'THEP-D16', tenVatTu: 'Thép thanh vằn D16 CB400-V (giả lập)', soLuong: '200.0000', soLo: null, nguon: [
    receiptSource('pn3', 'PN-KCT-01-0003', '2026-11-21', '12480.0000', null),
    { loai: 'DIEU_CHUYEN', phieuDieuChuyen: { id: 'dc1', soPhieu: 'DC-KCT-02-0001', ngay: '2026-11-19', soLuong: '500.0000', tuKhoId: 'k2' }, nguon: [{ loai: 'PHIEU_NHAP', phieuNhap: { id: 'pn9', soPhieu: 'PN-KCT-02-0004', ngay: '2026-11-10', soLuong: '500.0000', soLo: null, soChungTu: null, nhaCungCap: null }, donMua: null, deXuat: null }] },
  ] },
] };
const suppliedReport = {
  phieu: [
    { phieuKhoId: 'px0', soPhieu: 'PX-KCT-01-0002', ngay: '2026-11-22', giaTriXuat: '21790000', giaTriHoan: '3000000', giaTriCapHo: '18790000', kyKhauTru: { id: 'ky2', ky: 2, trangThai: 'NHAP', soTien: '18790000' }, chuaKhauTru: '0', chenhLechCanDieuChinh: '0' },
    { phieuKhoId: 'px5', soPhieu: 'PX-KCT-01-0005', ngay: '2026-11-26', giaTriXuat: '9120000', giaTriHoan: '0', giaTriCapHo: '9120000', kyKhauTru: null, chuaKhauTru: '9120000', chenhLechCanDieuChinh: '0' },
  ],
  tong: { giaTriCapHo: '27910000', daKhauTru: '18790000', chuaKhauTru: '9120000', chenhLechCanDieuChinh: '0' },
};
const purchasingConfig = { bacDuyet: [{ denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] }, { denGiaTri: null, vaiTro: ['BAN_GIAM_DOC'] }], dungSaiNhanVuotPhanVan: 0, nguongLechGiaPhanVan: 1000, dungSaiHoaDonSoLuongPhanVan: 0, dungSaiHoaDonGiaPhanVan: 0 };

// ---- TQ-1: dữ liệu giả cho màn hình tổng quan lãnh đạo (mọi tên, số đều là giả).
const overviewRow = (duAnId, ma, ten, v) => ({ duAnId, ma, ten, coLienDanh: false, soHopDongGiaoThauBiChe: 0, phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0, conPhaiTra: '0', phaiTraQuaHan: '0', tamUngGiaoChuaThuHoi: '0', baoLanhQuaHan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0, ...v });
const overviewData = {
  ngay: '2026-11-27', mocNhacBaoLanhNgay: [30, 15, 7], nhatKyChoXacNhanNgay: 3,
  duAn: [
    overviewRow('p1', 'DA-GL-01', 'Cầu vượt sông giả lập — gói XL-02', { coLienDanh: true, phatSinhChoChapThuan: '1250000000', soPhatSinhChoChapThuan: 1, giaHanChoChapThuan: 1, soNgayGiaHanChoChapThuan: 20, mocQuaHan: 1, giaTriHopDong368: '40000000000', daNghiemThu368: '12480000000', daXuatHoaDon368: '11220000000', daThu368: '9350000000', conPhaiThu368: '1870000000', phaiThuQuaHan368: '172856000', conPhaiTra: '318665600', phaiTraQuaHan: '0', tamUngNhanChuaThuHoi368: '849160000', tamUngGiaoChuaThuHoi: '120000000', baoLanhSapHetHan: 1, nhatKyChoXacNhan: 3, nhatKyQuaHanXacNhan: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 1 }),
    overviewRow('p2', 'DA-GL-02', 'Đường nối khu công nghiệp giả lập', { giaTriHopDong368: '18500000000', daNghiemThu368: '4625000000', daXuatHoaDon368: '4625000000', daThu368: '4625000000', conPhaiThu368: '0', phaiThuQuaHan368: '0', tamUngNhanChuaThuHoi368: '0', baoLanhSapHetHan: 0, nhatKyChoXacNhan: 1 }),
    overviewRow('p3', 'DA-GL-03', 'Nâng cấp tuyến đường tỉnh giả lập, đoạn Km12–Km31', { giaTriHopDong368: '62300000000', daNghiemThu368: '8100000000', daXuatHoaDon368: '6480000000', daThu368: '5200000000', conPhaiThu368: '1280000000', phaiThuQuaHan368: '0', tamUngNhanChuaThuHoi368: '6230000000', baoLanhSapHetHan: 2, nhatKyChoXacNhan: 0 }),
  ],
  tong: {
    giaTriHopDong368: '120800000000', daNghiemThu368: '25205000000', daXuatHoaDon368: '22325000000', daThu368: '19175000000', conPhaiThu368: '3150000000', phaiThuQuaHan368: '172856000', conPhaiTra: '318665600', phaiTraQuaHan: '0',
    phatSinhChoChapThuan: '1250000000', soPhatSinhChoChapThuan: 1, giaHanChoChapThuan: 1, soNgayGiaHanChoChapThuan: 20, mocQuaHan: 1,
    tamUngNhanChuaThuHoi368: '7079160000', tamUngGiaoChuaThuHoi: '120000000', baoLanhSapHetHan: 3, baoLanhQuaHan: 0, nhatKyChoXacNhan: 4, nhatKyQuaHanXacNhan: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 1, soDuAnKhongCong: {},
  },
  ghiChu: ['Số của 368 chỉ tính phần việc của 368 trong liên danh, không cộng phần của thành viên khác.', 'Số để trống là số bạn không được xem ở dự án đó; tổng toàn công ty chỉ cộng các dự án bạn xem được số ấy.'],
};

// ---- M10-2: dữ liệu giả cho đề trình, hỏi đáp kỹ thuật, tồn tại hiện trường (mọi tên, số đều là giả).
const fwRound1 = { id: 'v1', vong: 1, noiDung: 'Trình biện pháp thi công đổ bê tông thân trụ T2 bằng cẩu tháp và phễu, chiều cao mỗi đợt đổ 3 m.', hanTraLoi: '2026-11-18', nguoiTrinhId: 'u9', nguoiTrinh: 'Lê Thị Kỹ Thuật (giả lập)', trinhLuc: '2026-11-12T03:00:00.000Z', ketQua: 'TRINH_LAI', yKien: 'Bổ sung tính toán ván khuôn và biện pháp bảo dưỡng.', nguoiTraLoi: 'Kỹ sư tư vấn giám sát giả lập', nguoiGhiNhan: 'Trần Văn Giả Lập', traLoiLuc: '2026-11-17T08:00:00.000Z' };
const fwRound2 = { id: 'v2', vong: 2, noiDung: 'Đã bổ sung bảng tính ván khuôn và quy trình bảo dưỡng 7 ngày.', hanTraLoi: '2026-11-24', nguoiTrinhId: 'u9', nguoiTrinh: 'Lê Thị Kỹ Thuật (giả lập)', trinhLuc: '2026-11-19T02:30:00.000Z', ketQua: null, yKien: null, nguoiTraLoi: null, nguoiGhiNhan: null, traLoiLuc: null };
const fwSubmittal = {
  id: 'dt1', projectId: 'p1', so: 'DT-0003', loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thi công thân trụ T2 (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập', hangMucId: 'w3', trangThai: 'CHO_TRA_LOI', soVong: 2, nguoiLapId: 'u9', lapLuc: '2026-11-12T02:00:00.000Z',
  hanTraLoi: '2026-11-24', quaHan: true, soNgayQuaHan: 3, nguoiLap: 'Lê Thị Kỹ Thuật (giả lập)', lyDoHuy: null, duocTrinhLai: false, vong: [fwRound1, fwRound2],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-11-12T02:00:00.000Z', nguoi: 'Lê Thị Kỹ Thuật (giả lập)', ghiChu: null }, { thaoTac: 'TRINH', luc: '2026-11-12T03:00:00.000Z', nguoi: 'Lê Thị Kỹ Thuật (giả lập)', ghiChu: null }, { thaoTac: 'TRA_LOI', luc: '2026-11-17T08:00:00.000Z', nguoi: 'Trần Văn Giả Lập', ghiChu: 'Bổ sung tính toán ván khuôn và biện pháp bảo dưỡng.' }, { thaoTac: 'TRINH_LAI', luc: '2026-11-19T02:30:00.000Z', nguoi: 'Lê Thị Kỹ Thuật (giả lập)', ghiChu: null }],
};
const fwSubmittalRow = (extra) => ({ ...fwSubmittal, vong: undefined, lichSu: undefined, quaHan: false, soNgayQuaHan: 0, ...extra });
const fwSubmittals = [
  fwSubmittalRow({ quaHan: true, soNgayQuaHan: 3 }),
  fwSubmittalRow({ id: 'dt2', so: 'DT-0002', loai: 'VAT_LIEU', tieuDe: 'Thép thanh vằn D16 CB400-V, lô 05 (giả lập)', trangThai: 'CHAP_THUAN_CO_Y_KIEN', soVong: 1, hanTraLoi: '2026-11-15' }),
  fwSubmittalRow({ id: 'dt4', so: 'DT-0001', loai: 'NHA_THAU_PHU', tieuDe: 'Thầu phụ gia công cốt thép giả lập', nguoiNhan: 'Ban quản lý dự án giả lập', trangThai: 'KHONG_CHAP_THUAN', soVong: 1, hanTraLoi: '2026-11-10' }),
  fwSubmittalRow({ id: 'dt5', so: 'DT-0004', loai: 'BAN_VE_THI_CONG', tieuDe: 'Bản vẽ thi công mố M1 (giả lập)', trangThai: 'NHAP', soVong: 0, hanTraLoi: null }),
];
const fwRfi = {
  id: 'h1', projectId: 'p1', so: 'HOI-0002', tieuDe: 'Chiều dài neo thép chờ thân trụ (giả lập)', banVe: 'KC-T2-03 (giả lập)', viTri: 'Trụ T2, cao độ +5.200', hangMucId: 'w3', nguoiTraLoi: 'Tư vấn thiết kế giả lập', hanTraLoi: '2026-11-30', trangThai: 'DA_TRA_LOI',
  anhHuongChiPhi: false, anhHuongTienDo: true, ghiChuAnhHuong: 'Chờ 2 ngày gia công lại thép chờ', nguoiHoiId: 'u1', lapLuc: '2026-11-22T02:00:00.000Z', quaHan: false, soNgayQuaHan: 0, nguoiHoi: 'Nguyễn Văn Giả Lập', nguoiDong: null, dongLuc: null, lyDoHuy: null,
  luot: [
    { id: 'l1', loai: 'HOI', noiDung: 'Bản vẽ KC-T2-03 không ghi chiều dài neo thép chờ D25 từ bệ lên thân trụ. Đề nghị làm rõ.', nguoiTraLoi: null, nguoiGhi: 'Nguyễn Văn Giả Lập', luc: '2026-11-22T02:00:00.000Z' },
    { id: 'l2', loai: 'TRA_LOI', noiDung: 'Neo 40d theo ghi chú chung, tính từ mạch ngừng thi công.', nguoiTraLoi: 'Kỹ sư thiết kế giả lập', nguoiGhi: 'Trần Văn Giả Lập', luc: '2026-11-25T07:00:00.000Z' },
  ],
  lichSu: [{ thaoTac: 'LAP', luc: '2026-11-22T02:00:00.000Z', nguoi: 'Nguyễn Văn Giả Lập', ghiChu: null }, { thaoTac: 'TRA_LOI', luc: '2026-11-25T07:00:00.000Z', nguoi: 'Trần Văn Giả Lập', ghiChu: null }],
};
const fwRfis = [
  { ...fwRfi, luot: undefined, lichSu: undefined },
  { ...fwRfi, luot: undefined, lichSu: undefined, id: 'h2', so: 'HOI-0001', tieuDe: 'Mác bê tông bệ trụ giữa bản vẽ và chỉ dẫn kỹ thuật (giả lập)', banVe: 'KC-T1-01 (giả lập)', viTri: null, trangThai: 'CHO_TRA_LOI', hanTraLoi: '2026-11-25', anhHuongChiPhi: null, anhHuongTienDo: null, ghiChuAnhHuong: null, quaHan: true, soNgayQuaHan: 2 },
];
const fwIssue = {
  id: 't1', projectId: 'p1', so: 'TT-0005', loai: 'CHAT_LUONG', mucDo: 'NGHIEM_TRONG', tieuDe: 'Rỗ bề mặt bê tông thân trụ T2 (giả lập)', viTri: 'Trụ T2, mặt thượng lưu, cao độ +3.500', hangMucId: 'w3', nguoiChiuTrachNhiem: 'Tổ bê tông số 2 (giả lập)', hanSua: '2026-11-24',
  trangThai: 'MO', soLanTraLai: 1, nguoiMoId: 'u9', moLuc: '2026-11-20T02:00:00.000Z', quaHan: true, soNgayQuaHan: 3, moTa: 'Rỗ tổ ong diện tích khoảng 0,5 m2, lộ cốt liệu, chưa lộ cốt thép.', nguoiMo: 'Trần Văn Giả Lập', ghiChuSua: null, nguoiSua: null, suaLuc: null,
  lyDoTraLai: 'Bề mặt sau trám còn lệch màu, mài lại', ghiChuDong: null, nguoiDong: null, dongLuc: null, lyDoHuy: null, soAnh: 2, soAnhSauSua: 1, nguoiMoKhongTuDong: false,
  lichSu: [{ thaoTac: 'MO', luc: '2026-11-20T02:00:00.000Z', nguoi: 'Trần Văn Giả Lập', ghiChu: null }, { thaoTac: 'DA_SUA', luc: '2026-11-22T09:00:00.000Z', nguoi: 'Lê Thị Kỹ Thuật (giả lập)', ghiChu: 'Đã đục, trám vữa không co ngót' }, { thaoTac: 'TRA_LAI', luc: '2026-11-23T02:00:00.000Z', nguoi: 'Phạm Giám Đốc (giả lập)', ghiChu: 'Bề mặt sau trám còn lệch màu, mài lại' }],
};
const fwIssueRow = (extra) => ({ ...fwIssue, lichSu: undefined, quaHan: false, soNgayQuaHan: 0, ...extra });
const fwIssues = [
  fwIssueRow({ quaHan: true, soNgayQuaHan: 3 }),
  fwIssueRow({ id: 't2', so: 'TT-0004', loai: 'AN_TOAN', mucDo: 'TRUNG_BINH', tieuDe: 'Lan can sàn công tác thiếu thanh giữa (giả lập)', viTri: 'Sàn công tác trụ T2', nguoiChiuTrachNhiem: 'Tổ giàn giáo (giả lập)', hanSua: '2026-11-28', trangThai: 'DA_SUA', soLanTraLai: 0 }),
  fwIssueRow({ id: 't3', so: 'TT-0003', loai: 'MOI_TRUONG', mucDo: 'NHE', tieuDe: 'Bùn đất rơi vãi cổng công trường (giả lập)', viTri: 'Cổng số 1', nguoiChiuTrachNhiem: 'Đội xe (giả lập)', hanSua: '2026-11-21', trangThai: 'DONG', soLanTraLai: 0 }),
];
const hsFile = (id, fileName, createdAt = '2026-11-10T03:10:00.000Z') => ({ id, fileName, createdAt });
const fwFiles = {
  // M6-3: tệp giả của mục hồ sơ, chứng từ lô vật liệu, phiên bản bản vẽ.
  CompletionItem: [hsFile('f-hs1', 'so-nhat-ky-quet-thang-10.pdf', '2026-11-20T02:00:00.000Z')], MaterialDocOrigin: [hsFile('f-vl1', 'chung-tu-xuat-xu-lo-L05.pdf')], MaterialDocQuality: [hsFile('f-vl2', 'chung-chi-chat-luong-lo-L05.pdf')],
  MaterialDocTest: [hsFile('f-vl3', 'ket-qua-keo-uon-so-118.pdf')], DrawingRevision: [hsFile('f-bv1', 'KC-T1-01.pdf', '2026-08-10T02:10:00.000Z')],
  SiteIssue: [{ id: 'f1', fileName: 'ro-be-mat-1.jpg', createdAt: '2026-11-20T02:05:00.000Z' }, { id: 'f2', fileName: 'ro-be-mat-2.jpg', createdAt: '2026-11-20T02:06:00.000Z' }], SiteIssueFix: [{ id: 'f3', fileName: 'sau-sua-lan-1.jpg', createdAt: '2026-11-22T08:55:00.000Z' }], SubmittalRound: [{ id: 'f4', fileName: 'bien-phap-thi-cong-than-tru.pdf', createdAt: '2026-11-12T02:50:00.000Z' }] };

// ---- M8-5: dữ liệu giả cho màn hình Quản trị (mọi tên, tài khoản đều là giả).
const qtUser = (id, username, fullName, extra = {}) => ({ id, username, fullName, active: true, external: false, partnerId: null, expiresAt: null, roles: [], grants: [], ...extra });
const qtUsers = [
  qtUser('u1', 'chihuy', 'Nguyễn Văn Giả Lập', { roles: [{ id: 'r1', role: 'QUAN_TRI', projectId: null }] }),
  qtUser('u2', 'giamdoc.gl', 'Giám đốc dự án giả lập', { roles: [{ id: 'r2', role: 'GIAM_DOC_DU_AN', projectId: 'p1' }, { id: 'r3', role: 'CHI_HUY_TRUONG', projectId: 'p2' }] }),
  qtUser('u3', 'ketoan.gl', 'Kế toán trưởng giả lập', { roles: [{ id: 'r4', role: 'KE_TOAN_TRUONG', projectId: null }] }),
  qtUser('u4', 'kythuat.gl', 'Kỹ thuật hiện trường giả lập', { roles: [{ id: 'r5', role: 'KY_THUAT_HIEN_TRUONG', projectId: 'p1' }] }),
  qtUser('u5', 'nghiviec.gl', 'Người đã nghỉ giả lập', { active: false }),
];
const qtExternals = [
  { ...qtUser('n1', 'tvgs.gl', 'Tư vấn giám sát giả lập', { external: true, roles: [{ id: 'r9', role: 'TU_VAN_GIAM_SAT', projectId: 'p1' }] }), tenDoiTac: null, daHetHan: false },
  { ...qtUser('n2', 'chudautu.gl', 'Chủ đầu tư giả lập', { external: true, expiresAt: '2027-06-30T16:59:59.000Z', roles: [{ id: 'r10', role: 'CHU_DAU_TU', projectId: 'p1' }] }), tenDoiTac: 'Ban quản lý dự án giả lập', daHetHan: false },
  { ...qtUser('n3', 'thauphu.gl', 'Thầu phụ giả lập', { external: true, expiresAt: '2026-10-31T16:59:59.000Z', roles: [{ id: 'r11', role: 'THAU_PHU', projectId: 'p1' }] }), tenDoiTac: 'Công ty thầu phụ giả lập', daHetHan: true },
];
const qtScope = { danhMuc: [
  { ma: 'thauPhuXemKyThanhToan', ten: 'Thầu phụ xem kỳ thanh toán đã duyệt của hợp đồng mình', vaiTro: 'THAU_PHU', tenVaiTro: 'Thầu phụ', dangBat: true },
  { ma: 'thauPhuXemVatTuCapHo', ten: 'Thầu phụ xem vật tư cấp hộ của hợp đồng mình', vaiTro: 'THAU_PHU', tenVaiTro: 'Thầu phụ', dangBat: false },
  { ma: 'thauPhuXemTonTai', ten: 'Thầu phụ xem tồn tại hiện trường giao cho mình', vaiTro: 'THAU_PHU', tenVaiTro: 'Thầu phụ', dangBat: true },
  { ma: 'thauPhuXemDonGia', ten: 'Thầu phụ thấy đơn giá, thành tiền của chính hợp đồng mình', vaiTro: 'THAU_PHU', tenVaiTro: 'Thầu phụ', dangBat: false },
  { ma: 'tuVanGiamSatXemHopDong', ten: 'Tư vấn giám sát xem hợp đồng nhận thầu và BOQ', vaiTro: 'TU_VAN_GIAM_SAT', tenVaiTro: 'Tư vấn giám sát', dangBat: false },
] };
// ---- M8-9: dữ liệu giả cho hai thẻ Dữ liệu cá nhân và AI của Quản trị (mọi tên, số đều là giả).
const dlChuaXacDinh = 'Chưa xác định — chờ pháp chế 368 chốt theo văn bản gốc (CHUA-DOI-CHIEU)';
const dlNhom = (ma, ten, tenChuThe, truong, mucDich, tenKhiXoa, ghiChu = '') => ({ ma, ten, tenChuThe, truong, mucDich, thoiHanLuu: dlChuaXacDinh, tenKhiXoa, ghiChu });
const dlBangKe = {
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  ghiChu: 'Bảng kê do phần mềm tự liệt kê theo cấu trúc dữ liệu; mục đích, thời hạn lưu và cách xử lý khi xóa là mặc định tạm, chờ pháp chế 368 đối chiếu văn bản gốc.',
  nhom: [
    dlNhom('TAI_KHOAN', 'Tài khoản đăng nhập', 'Người dùng phần mềm (kể cả tài khoản ngoài)', ['User.username', 'User.fullName', 'User.passwordHash'], 'Đăng nhập; ghi nhận ai lập, duyệt, ký từng chứng từ.', 'Ẩn danh khi có yêu cầu, trừ khi người này đã lập, duyệt, ký chứng từ đang được giữ', 'Mật khẩu chỉ lưu dạng băm và luôn bị hủy khi xóa.'),
    dlNhom('PHAN_QUYEN', 'Vai trò, quyền được cấp, thông báo nhắc hạn', 'Người dùng phần mềm (kể cả tài khoản ngoài)', ['RoleAssignment.userId', 'PermissionGrant.userId', 'ReminderNotification.userId'], 'Phân quyền theo dự án; gửi nhắc hạn trong ứng dụng.', 'Xóa khi có yêu cầu'),
    dlNhom('NHAT_KY_TRUY_CAP', 'Nhật ký truy cập', 'Người dùng phần mềm (kể cả tài khoản ngoài)', ['AccessLog.userId', 'AccessLog.username'], 'Kiểm soát truy cập: đăng nhập, xem và xuất dữ liệu nhạy cảm, thay đổi quyền.', 'Giữ lại và đánh dấu (chứng từ, vết kiểm soát)'),
    dlNhom('NHAN_SU_LY_LICH', 'Lý lịch nghề nghiệp của nhân sự chủ chốt', 'Nhân sự chủ chốt của dự án', ['KeyPersonnel.education', 'KeyPersonnel.major', 'KeyPersonnel.experienceMonths', 'KeyPersonnel.pastProjects'], 'Đánh giá năng lực trước khi giao vị trí.', 'Xóa khi có yêu cầu', 'Mặc định do phiên tự động đặt. Cần pháp chế 368 chốt.'),
    dlNhom('TEN_TRONG_CHUNG_TU', 'Tên người ghi tự do trong chứng từ', 'Người khác được ghi tên trong chứng từ', ['SiteDiaryIncident.peopleInvolved', 'Rfi.assigneeName'], 'Ghi người liên quan sự việc, người trả lời theo văn bản.', 'Không tra tự động theo chủ thể được — xử lý thủ công từng trường hợp'),
  ],
};
const dlChuThe = {
  nguoiDung: [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', tenDangNhap: 'ketoan.gl', hoTen: 'Kế toán giả lập', dangHoatDong: true, taiKhoanNgoai: false, daXuLyXoaLuc: null },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', tenDangNhap: 'tvgs.gl', hoTen: 'Tư vấn giám sát giả lập', dangHoatDong: true, taiKhoanNgoai: true, daXuLyXoaLuc: null },
  ],
  nhanSuChuChot: [{ id: 'bbbbbbbb-0000-4000-8000-000000000001', hoTen: 'Trần Văn Giả Lập', viTri: 'CHI_HUY_TRUONG', duAnId: 'p1', maDuAn: 'DA-GL-01', daXuLyXoaLuc: null }],
};
const dlYeuCau = [
  { id: 'y2', loai: 'XOA', loaiChuThe: 'NGUOI_DUNG', chuTheId: 'cccccccc', chuThe: 'Người dùng #cccccccc', canCu: 'Thư yêu cầu giả lập số 02/YC-GL ngày 20/11/2026', ketQua: { daXoa: [{}, {}], giuLai: [{}, {}, {}], daAnDanhHoTen: false }, nguoiXuLy: 'Pháp chế giả lập', luc: '2026-11-20T03:00:00.000Z' },
  { id: 'y1', loai: 'XUAT', loaiChuThe: 'NGUOI_DUNG', chuTheId: 'cccccccc', chuThe: 'Người dùng #cccccccc', canCu: 'Thư yêu cầu giả lập số 01/YC-GL ngày 18/11/2026', ketQua: { soNhom: 4 }, nguoiXuLy: 'Pháp chế giả lập', luc: '2026-11-18T02:00:00.000Z' },
];
const dlKetQuaXoa = {
  yeuCauId: 'y3', chuThe: 'Người dùng #aaaaaaaa', xuLyLuc: '2026-11-27T08:20:00.000Z', daAnDanhHoTen: false,
  daXoa: [{ nhom: 'TAI_KHOAN', noiDung: 'Mật khẩu (đã hủy); tài khoản khóa vĩnh viễn' }, { nhom: 'PHAN_QUYEN', noiDung: '1 vai trò, 0 quyền cấp riêng, 2 thông báo nhắc hạn' }],
  giuLai: [
    { bang: 'User', truong: 'fullName, username', soDong: 1, lyDo: 'Người này đã lập, duyệt hoặc ký chứng từ đang được giữ: giữ họ tên, tên đăng nhập để chứng từ còn truy được người thực hiện.' },
    { bang: 'Invoice', truong: 'createdById', soDong: 3, lyDo: 'Chứng từ, hồ sơ công trình hoặc vết kiểm soát phải lưu: giữ nguyên, chỉ đánh dấu (căn cứ cụ thể chờ pháp chế 368 xác nhận).' },
    { bang: 'AccessLog', truong: 'userId', soDong: 42, lyDo: 'Chứng từ, hồ sơ công trình hoặc vết kiểm soát phải lưu: giữ nguyên, chỉ đánh dấu (căn cứ cụ thể chờ pháp chế 368 xác nhận).' },
  ],
};
const aiSoDangKy = {
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU', ghiChu: 'Mức rủi ro là tự đánh giá nội bộ của 368, không phải kết luận phân loại theo quy định pháp luật về AI.',
  mucRuiRo: [{ ma: 'CHUA_PHAN_LOAI', ten: 'Chưa tự đánh giá' }, { ma: 'THAP', ten: 'Thấp' }, { ma: 'TRUNG_BINH', ten: 'Trung bình' }, { ma: 'CAO', ten: 'Cao' }],
  duocSua: true, ungVienGiamSat: [{ id: 'u-gd', hoTen: 'Giám đốc dự án giả lập' }, { id: 'u-pc', hoTen: 'Pháp chế giả lập' }], nhaCungCapNgoaiDaDangKy: [],
  chucNang: [{
    ma: 'NHAT_KY_TACH_LOI_NOI', ten: 'Tách lời nói, ghi chú thành dòng công việc và sự việc của nhật ký thi công', phanHe: 'M2 — Nhật ký thi công',
    mucDich: 'Giúp người lập nhật ký nhập nhanh: từ đoạn lời nói hoặc ghi chú, đề xuất các dòng công việc (khối lượng, đơn vị, dòng BOQ, hạng mục) và sự việc.',
    duLieuDauVao: 'Đoạn văn người lập đọc hoặc gõ; mã, nội dung, đơn vị của dòng BOQ (không có đơn giá); tên hạng mục.',
    nguoiQuyetDinh: 'Người lập nhật ký chấp nhận hoặc sửa TỪNG dòng có nhãn "AI đề xuất"; còn dòng chưa duyệt thì không gửi xác nhận được. Sau đó nhật ký vẫn phải được người có thẩm quyền xác nhận.',
    luuVet: 'Bảng AiProposal: văn bản đầu vào, bản AI đề xuất, bản người lập đã duyệt, người yêu cầu, người duyệt, thời điểm, có gửi ra dịch vụ ngoài không.',
    mucRuiRo: 'CHUA_PHAN_LOAI', tenMucRuiRo: 'Chưa tự đánh giá', ghiChuRuiRo: null, nguoiGiamSat: null, capNhatLuc: null, canhBao: ['Chưa tự đánh giá mức rủi ro.', 'Chưa ghi người giám sát chức năng.'],
  }],
};
const aiCauHinh = { choPhepGuiRaNgoai: false, nhaCungCapDangDung: { ma: 'NOI_BO', ten: 'Bản tách câu nội bộ', goiRaNgoai: false }, nhaCungCapNgoaiDaDangKy: [] };
const aiNhatKy = {
  tong: 2, trang: 1, soDongMoiTrang: 50,
  dong: [
    { deXuatId: 'd2', chucNang: 'NHAT_KY_TACH_LOI_NOI', tenChucNang: 'Tách lời nói thành dòng nhật ký', nhaCungCap: 'NOI_BO', goiRaNgoai: false, luc: '2026-11-27T02:05:00.000Z', nguoiYeuCau: 'Kỹ thuật giả lập', vanBanDauVao: 'Sáng đổ 5 m3 bê tông giả lập thân trụ T1, chiều lắp 12 tấm ván khuôn giả lập', daDuyet: false, nguoiDuyet: null, duyetLuc: null },
    { deXuatId: 'd1', chucNang: 'NHAT_KY_TACH_LOI_NOI', tenChucNang: 'Tách lời nói thành dòng nhật ký', nhaCungCap: 'NOI_BO', goiRaNgoai: false, luc: '2026-11-26T02:05:00.000Z', nguoiYeuCau: 'Kỹ thuật giả lập', vanBanDauVao: 'Gia công 2 tấn cốt thép giả lập', daDuyet: true, nguoiDuyet: 'Kỹ thuật giả lập', duyetLuc: '2026-11-26T09:00:00.000Z' },
  ],
};
const qtLogRow = (id, luc, loai, tenLoai, tenDangNhap, hoTen, extra = {}) => ({ id, luc, loai, tenLoai, nguoiDungId: 'u', tenDangNhap, hoTen, taiKhoanNgoai: false, nhom: null, tenNhom: null, duAnId: null, phuongThuc: 'GET', duongDan: null, chiTiet: null, ...extra });
const qtLog = {
  tong: 128, trang: 1, soDong: 50,
  loai: { DANG_NHAP: 'Đăng nhập', DANG_NHAP_THAT_BAI: 'Đăng nhập không thành công', XEM_NHAY_CAM: 'Xem dữ liệu nhạy cảm', XUAT_NHAY_CAM: 'Xuất dữ liệu nhạy cảm', DOI_QUYEN: 'Thay đổi quyền', DOI_MAT_KHAU: 'Tự đổi mật khẩu' },
  nhom: { DON_GIA: 'Đơn giá, giá trị', CONG_NO: 'Công nợ, dòng tiền', HO_SO_NHAN_SU: 'Hồ sơ nhân sự' },
  dong: [
    qtLogRow('l1', '2026-11-27T02:05:00.000Z', 'XUAT_NHAY_CAM', 'Xuất dữ liệu nhạy cảm', 'giamdoc.gl', 'Giám đốc dự án giả lập', { nhom: 'DON_GIA', tenNhom: 'Đơn giá, giá trị', duAnId: 'p1', chiTiet: { duongDan: 'hop-dong/:id/boq/xuat-excel', duocXemDonGiaGiaoThau: true } }),
    qtLogRow('l2', '2026-11-27T01:40:00.000Z', 'DOI_QUYEN', 'Thay đổi quyền', 'chihuy', 'Nguyễn Văn Giả Lập', { duAnId: 'p1', chiTiet: { thaoTac: 'GAN_VAI_TRO', doiTuong: { id: 'u4', tenDangNhap: 'kythuat.gl' }, vaiTro: 'KY_THUAT_HIEN_TRUONG' } }),
    qtLogRow('l3', '2026-11-27T01:00:00.000Z', 'DANG_NHAP_THAT_BAI', 'Đăng nhập không thành công', 'khong.co.gl', null, { nguoiDungId: null, chiTiet: { lyDo: 'KHONG_CO_TAI_KHOAN' } }),
    qtLogRow('l4', '2026-11-26T09:30:00.000Z', 'XEM_NHAY_CAM', 'Xem dữ liệu nhạy cảm', 'thauphu.gl', 'Thầu phụ giả lập', { taiKhoanNgoai: true, nhom: 'DON_GIA', tenNhom: 'Đơn giá, giá trị', duAnId: 'p1', chiTiet: { duongDan: 'hop-dong/:id/boq', taiKhoanNgoai: true, duocXemDonGiaGiaoThau: false } }),
    qtLogRow('l5', '2026-11-26T08:10:00.000Z', 'XEM_NHAY_CAM', 'Xem dữ liệu nhạy cảm', 'ketoan.gl', 'Kế toán trưởng giả lập', { nhom: 'CONG_NO', tenNhom: 'Công nợ, dòng tiền', duAnId: 'p1', chiTiet: { duongDan: 'du-an/:projectId/cong-no' } }),
    qtLogRow('l6', '2026-11-26T01:02:00.000Z', 'DANG_NHAP', 'Đăng nhập', 'giamdoc.gl', 'Giám đốc dự án giả lập'),
  ],
};

// ---- M11-5 BẮT ĐẦU: dữ liệu giả cho màn hình thay đổi hợp đồng (docs/47 mục 6; mọi tên, số đều là giả).
const tdHeader = (o) => ({
  id: 'td1', projectId: 'p1', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', chieuHopDong: 'NHAN_THAU', so: 'PS-001', soThuTu: 1, loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông thân trụ T3 theo yêu cầu nâng cao độ đỉnh trụ (giả lập)',
  moTa: 'Chủ đầu tư yêu cầu nâng cao độ đỉnh trụ T3 thêm 0,45 m; tăng khối lượng bê tông và cốt thép thân trụ (giả lập).', nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-11-02T00:00:00.000Z', hanThongBao: '2026-11-30T00:00:00.000Z',
  ngayThongBao: null, vanBanThongBao: null, trangThai: 'NHAP', quaHanThongBao: false, hopDongChuaKhaiHanThongBao: false, giaTriDeNghi: '1264990000', soNgayDeNghi: 0, giaTriChapThuan: null, soNgayChapThuan: null,
  ngayQuyetDinh: null, soVanBanQuyetDinh: null, ghiChuQuyetDinh: null, phuLucId: null, thayDoiChaId: null, nguoiLapId: 'u1', lapLuc: '2026-11-03T02:00:00.000Z', trinhLuc: null, guiLuc: null, lyDoHuy: null, huyLuc: null, duocThanhToan: false, ...o,
});
const tdRows = [
  tdHeader({ id: 'td2', so: 'PS-002', tieuDe: 'Gia cố mái taluy mố M1 bằng đá hộc xây (giả lập)', trangThai: 'DA_GUI', giaTriDeNghi: '1250000000', hanThongBao: '2026-11-10T00:00:00.000Z', quaHanThongBao: true, trinhLuc: '2026-11-04T03:00:00.000Z', guiLuc: '2026-11-06T03:00:00.000Z' }),
  tdHeader({ id: 'td3', so: 'PS-003', tieuDe: 'Bổ sung lan can thép đường dẫn (giả lập)', trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriDeNghi: '800000001', giaTriChapThuan: '640000001', ngayThongBao: '2026-10-05T00:00:00.000Z', ngayQuyetDinh: '2026-11-18T00:00:00.000Z', soVanBanQuyetDinh: '123/QĐ-GL', duocThanhToan: true }),
  tdHeader({ id: 'td4', so: 'GH-004', loai: 'GIA_HAN', tieuDe: 'Gia hạn do mưa lũ ngập hố móng tháng 10 (giả lập)', nguonGoc: 'BAT_KHA_KHANG', trangThai: 'CHO_DUYET', giaTriDeNghi: '0', soNgayDeNghi: 20 }),
  tdHeader({ id: 'td5', so: 'DCG-005', loai: 'DIEU_CHINH_GIA', tieuDe: 'Bù giá thép quý III (giả lập)', nguonGoc: 'BIEN_DONG_GIA', trangThai: 'DA_DUYET', giaTriDeNghi: '-40000000' }),
  tdHeader({ id: 'td6', so: 'PS-001', hopDongId: 'c2', soHopDong: 'HĐTP-GL-01', chieuHopDong: 'GIAO_THAU', tieuDe: 'Phát sinh bê tông thân trụ của thầu phụ (giả lập)', trangThai: 'CHO_DUYET', giaTriDeNghi: '310000000', hanThongBao: null, hopDongChuaKhaiHanThongBao: true, thayDoiChaId: 'td1' }),
  tdHeader({}),
];
const tdLine = (o) => ({
  id: 'tl1', projectId: 'p1', contractId: 'c1', isSubcontract: false, phanId: 'part1', maPhan: 'P1', loaiGia: 'DON_GIA_CO_DINH', dongBoqKey: 'k3', congViecMoi: false, ma: 'AF.11223', noiDung: 'Bê tông thân trụ cầu, đá 1x2, mác 350', donVi: 'm3', hangMucId: 'w3', muc: 'Trụ T1 – T4',
  khoiLuong: '420.5000', unitPrice: '2380000', canCuDonGia: 'DON_GIA_HOP_DONG', ghiChuCanCu: null, amount: '1000790000', khoiLuongChapThuan: null, approvedUnitPrice: null, approvedAmount: null, dongMoiKey: null, ...o,
});
const tdDetail = (o) => ({
  ...tdHeader({}), nguoiLap: 'Phòng hợp đồng giả lập', nguoiTrinh: null, nguoiGui: null, nguoiGhiQuyetDinh: null, capDuyet: [], lichSuDuyet: [],
  canCu: [{ loai: 'RFI', banGhiId: 'h1', nhan: 'Phiếu hỏi đáp HD-0003: Cao độ đỉnh trụ T3 theo bản vẽ sửa đổi (giả lập)' }],
  dong: [tdLine({}), tdLine({ id: 'tl2', dongBoqKey: null, congViecMoi: true, ma: 'PS.01', noiDung: 'Khoan cấy thép chờ D25 vào thân trụ hiện hữu, sâu 40 cm, bơm keo cấy thép (giả lập)', donVi: 'lỗ', hangMucId: null, muc: null, khoiLuong: '1760.0000', unitPrice: '150000', canCuDonGia: 'DON_GIA_MOI', ghiChuCanCu: 'Báo giá của ba nhà cung cấp giả lập', amount: '264000000' }), tdLine({ id: 'tl3', dongBoqKey: 'k1', ma: 'AF.11213', noiDung: 'Bê tông bệ trụ cầu, đá 1x2, mác 300', khoiLuong: '-12.5000', unitPrice: '2150000', amount: '-26875000' })],
  dieuChinhGia: [], canDieuChinhKyThanhToan: [], giaHan: [], phuLuc: null, thayDoiThauPhu: [{ id: 'td6', so: 'PS-001', hopDongId: 'c2', trangThai: 'CHO_DUYET' }], soTepDinhKem: 2,
  kiemTraPhapLy: [], canhBao: ['Phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh (dữ liệu giả). [PL-25-TRON-GOI]'], ...o,
});
const tdApprovals = {
  trinhLuc: '2026-11-04T03:00:00.000Z', guiLuc: '2026-11-06T03:00:00.000Z', nguoiTrinh: 'Phòng hợp đồng giả lập', nguoiGui: 'Phòng hợp đồng giả lập',
  capDuyet: [
    { cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: true, nguoi: 'Giám đốc dự án giả lập', luc: '2026-11-05T03:00:00.000Z', yKien: 'Đồng ý trình chủ đầu tư (giả lập).' },
    { cap: 2, vaiTro: 'BAN_GIAM_DOC', daDuyet: true, nguoi: 'Ban giám đốc giả lập', luc: '2026-11-05T08:00:00.000Z', yKien: null },
  ],
  lichSuDuyet: [{ lanTrinh: 1, cap: 1, vaiTro: 'GIAM_DOC_DU_AN', quyetDinh: 'TRA_LAI', nguoi: 'Giám đốc dự án giả lập', luc: '2026-11-03T09:00:00.000Z', yKien: 'Thiếu bản vẽ sửa đổi kèm theo (giả lập).' }],
  kiemTraPhapLy: [
    { maQuyTac: 'PL-25-CAN-CU-DON-GIA', phienBanQuyTac: 1, ketQua: 'CANH_BAO', noiDung: 'Kiểm tra căn cứ xác định đơn giá theo hợp đồng và quy định (dữ liệu giả).', luc: '2026-11-06T03:00:00.000Z' },
    { maQuyTac: 'PL-30-HAN-THONG-BAO', phienBanQuyTac: 1, ketQua: 'DAT', noiDung: 'Chưa quá hạn thông báo theo hợp đồng (dữ liệu giả).', luc: '2026-11-06T03:00:00.000Z' },
  ],
};
const tdRoutes = {
  '/api/du-an/p1/thay-doi': tdRows,
  '/api/du-an/p1/thay-doi/dau-moi': {
    hoiDap: [{ loai: 'RFI', banGhiId: 'h1', so: 'HD-0003', tieuDe: 'Cao độ đỉnh trụ T3 theo bản vẽ sửa đổi (giả lập)', anhHuongChiPhi: true, anhHuongTienDo: true, ghiChuAnhHuong: 'Tăng khối lượng bê tông, chờ bản vẽ sửa đổi' }],
    lenhDung: [{ loai: 'LENH_DUNG', banGhiId: 's1', lyDo: 'Mưa lũ ngập hố móng trụ T4 (giả lập)', ngayDung: '2026-10-20T00:00:00.000Z', dangDung: false, soNgayDung: 6 }],
  },
  '/api/hop-dong/c1/thay-doi/su-kien-can-cu': {
    ngay: '2026-11-27T00:00:00.000Z', tongNgayDungThamKhao: 6,
    lenhDung: [{ loai: 'LENH_DUNG', banGhiId: 's1', lyDo: 'Mưa lũ ngập hố móng trụ T4 (giả lập)', ngayDung: '2026-10-20T00:00:00.000Z', ngayChoThiCongLai: '2026-10-26T00:00:00.000Z', dangDung: false, soNgayDung: 6 }],
    suViec: [{ loai: 'SU_VIEC_NHAT_KY', banGhiId: 'i1', loaiSuViec: 'THAY_DOI_THIET_KE', ngay: '2026-11-01T00:00:00.000Z', noiDung: 'Tư vấn thiết kế thông báo đổi cao độ đỉnh trụ T3, chờ bản vẽ sửa đổi chính thức (giả lập)' }],
    hoiDap: [{ loai: 'RFI', banGhiId: 'h2', so: 'HD-0005', tieuDe: 'Chờ bản vẽ sửa đổi mố M1 (giả lập)', ghiChuAnhHuong: null }],
    phatSinh: [],
  },
  // M11-6: mốc hợp đồng (dữ liệu giả).
  '/api/hop-dong/c1/moc': {
    ngay: '2026-11-28T00:00:00.000Z', soNgayThongBao: 28, thanhToanTruocPhuLuc: null,
    moc: [
      { id: 'm2', hopDongId: 'c1', ma: 'TG-01', ten: 'Hoàn thành kết cấu phần dưới các trụ T1 – T4 (giả lập)', loai: 'TRUNG_GIAN', thuTu: 10, ngayGoc: '2026-10-31T00:00:00.000Z', ngayHienHanh: '2026-11-06T00:00:00.000Z', soNgayDaGiaHan: 6, ngayThucTe: null, daDat: false, soNgayCham: 22, giaHan: [{ thayDoiId: 'td4', so: 'GH-004', ngayQuyetDinh: '2026-11-05T00:00:00.000Z', soNgay: 6, daTinh: true }] },
      { id: 'm1', hopDongId: 'c1', ma: 'HT', ten: 'Hoàn thành toàn bộ công trình (giả lập)', loai: 'HOAN_THANH', thuTu: 100, ngayGoc: '2027-06-30T00:00:00.000Z', ngayHienHanh: '2027-07-14T00:00:00.000Z', soNgayDaGiaHan: 14, ngayThucTe: null, daDat: false, soNgayCham: 0, giaHan: [{ thayDoiId: 'td4', so: 'GH-004', ngayQuyetDinh: '2026-11-05T00:00:00.000Z', soNgay: 14, daTinh: true }] },
    ],
  },
  '/api/thay-doi/td1': tdDetail({}),
  '/api/thay-doi/td1/lich-su': [
    { thaoTac: 'LAP', luc: '2026-11-03T02:00:00.000Z', nguoi: 'Chỉ huy trưởng giả lập', ghiChu: null },
    { thaoTac: 'DINH_KEM_TEP', luc: '2026-11-03T02:05:00.000Z', nguoi: 'Chỉ huy trưởng giả lập', ghiChu: null },
    { thaoTac: 'SUA', luc: '2026-11-03T08:00:00.000Z', nguoi: 'Phòng hợp đồng giả lập', ghiChu: null },
  ],
  '/api/thay-doi/td2': tdDetail({ ...tdRows[0], ...tdApprovals, dong: [tdLine({ khoiLuong: '525.2100', amount: '1250000000' })], thayDoiThauPhu: [], soTepDinhKem: 0, canhBao: ['Quá hạn thông báo với bên giao thầu mà chưa ghi đã thông báo.'] }),
  '/api/thay-doi/td4': tdDetail({ ...tdRows[2], dong: [], canCu: [], thayDoiThauPhu: [], giaHan: [{ id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành toàn bộ công trình (giả lập)', soNgay: 14, soNgayChapThuan: null }, { id: 'g2', mocId: 'm2', maMoc: 'TG-01', tenMoc: 'Hoàn thành kết cấu phần dưới các trụ T1 – T4 (giả lập)', soNgay: 6, soNgayChapThuan: null }], canhBao: ['Gia hạn chưa gắn căn cứ nào (dữ liệu giả). [PL-27-CAN-CU-GIA-HAN]'] }),
  '/api/thay-doi/td5': tdDetail({
    ...tdRows[3], dong: [], thayDoiThauPhu: [], canhBao: ['Điều chỉnh giá cho phần không theo đơn giá điều chỉnh: kiểm tra điều khoản điều chỉnh giá của hợp đồng (dữ liệu giả). [PL-26-LOAI-GIA]'],
    dieuChinhGia: [
      { id: 'dg1', cach: 'DON_GIA', phanId: 'part2', maPhan: 'P2', loaiGia: 'DON_GIA_DIEU_CHINH', dongBoqKey: 'k4', dienGiai: 'Rải thảm mặt đường bê tông nhựa chặt C19, dày 7 cm', tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-12-31T00:00:00.000Z', kyThanhToanId: null, donGiaHopDong: '18500000', donGia: '19350000', donGiaChapThuan: null, soTien: null, soTienChapThuan: null },
      { id: 'dg2', cach: 'SO_TIEN', phanId: null, maPhan: null, loaiGia: null, dongBoqKey: null, dienGiai: 'Bù chênh lệch giá thép quý III theo bảng tính đính kèm (giả lập)', tuNgay: null, denNgay: null, kyThanhToanId: null, donGiaHopDong: null, donGia: null, donGiaChapThuan: null, soTien: '-40000000', soTienChapThuan: null },
    ],
  }),
};
// ---- M11-5 HẾT

// ---- M12-4: dữ liệu giả cho màn hình Tiến độ (mọi tên, ngày, số đều là giả; số % là số máy chủ giả lập trả, giao diện không tính).
const tdoDay = (d) => `${d}T00:00:00.000Z`;
const tdoBaseline = { id: 'tb0', so: 0, ten: 'Baseline 0', ngayChup: tdoDay('2026-10-01'), nguoiChupId: 'u9', nguoiChup: 'Chỉ huy trưởng giả lập', nguoiDuyetId: 'u8', nguoiDuyet: 'Giám đốc dự án giả lập', duyetLuc: '2026-10-02T03:00:00.000Z', lyDo: null, thayDoiCanCuId: null, trangThai: 'DA_DUYET' };
const tdoDraft = { id: 'tb1', so: 1, ten: 'Baseline 1', ngayChup: tdoDay('2026-11-20'), nguoiChupId: 'u9', nguoiChup: 'Chỉ huy trưởng giả lập', nguoiDuyetId: null, nguoiDuyet: null, duyetLuc: null, lyDo: 'Gia hạn GH-0001 đã được chấp thuận (giả lập)', thayDoiCanCuId: null, trangThai: 'NHAP' };
const tdoTask = (id, ma, ten, cap, chaId, loai, batDau, ketThuc, thucTe, keHoach, extra = {}) => ({
  id, taskKey: `k-${id}`, ma, ten, chaId, cap, loai, gang: false, hangMucId: null, batDau: tdoDay(batDau), ketThuc: tdoDay(ketThuc), thoiLuongNgay: loai === 'MOC' ? 0 : 20,
  baselineBatDau: tdoDay(batDau), baselineKetThuc: tdoDay(ketThuc), coTrongBaseline: true, lechKetThucNgay: 0, cachTinh: loai === 'TOM_TAT' ? 'THEO_VIEC_CON' : loai === 'MOC' ? 'NHAP_TAY' : 'THEO_KHOI_LUONG',
  tyLeThucTePhanVan: thucTe, tyLeKeHoachPhanVan: keHoach, chenhLechPhanVan: thucTe - keHoach, mucCham: null, quaHan: false, duKienKetThuc: null, batDauThucTe: null, ketThucThucTe: null, ngayThucTeTuNhatKy: false,
  mocHopDong: null, khoiLuong: [], canhBao: [], ...extra,
});
const tdoTasks = [
  tdoTask('t1', '1', 'Công tác chuẩn bị (giả lập)', 1, null, 'TOM_TAT', '2026-10-05', '2026-10-24', 10000, 10000),
  tdoTask('t2', '1.1', 'Lán trại, đường công vụ, bãi đúc dầm', 2, 't1', 'CONG_VIEC', '2026-10-05', '2026-10-24', 10000, 10000, { batDauThucTe: tdoDay('2026-10-05'), ketThucThucTe: tdoDay('2026-10-23'), ngayThucTeTuNhatKy: true }),
  tdoTask('t3', '2', 'Kết cấu phần dưới (giả lập)', 1, null, 'TOM_TAT', '2026-10-19', '2027-01-16', 4150, 5480, { mucCham: 'VANG', lechKetThucNgay: 6, baselineKetThuc: tdoDay('2027-01-10') }),
  tdoTask('t4', '2.1', 'Bệ trụ T1 – T4', 2, 't3', 'CONG_VIEC', '2026-10-19', '2026-11-21', 6800, 10000, {
    gang: true, mucCham: 'DO', quaHan: true, duKienKetThuc: tdoDay('2026-12-10'), batDauThucTe: tdoDay('2026-10-20'), ngayThucTeTuNhatKy: true,
    khoiLuong: [
      { dongBoqKey: 'k1', maDong: 'AF.11213', noiDung: 'Bê tông bệ trụ cầu, đá 1x2, mác 300', donVi: 'm3', keHoach: '800.0000', daXacNhan: '544.0000', khongPhanDinh: '0.0000', tyLePhanVan: 6800 },
      { dongBoqKey: 'k2', maDong: 'AF.61120', noiDung: 'Gia công, lắp dựng cốt thép bệ trụ, đường kính ≤ 18 mm', donVi: 'tấn', keHoach: '96.5000', daXacNhan: '65.6200', khongPhanDinh: '0.0000', tyLePhanVan: 6800 },
    ],
    canhBao: ['Đã quá ngày kết thúc kế hoạch 21/11/2026 mà mới đạt 68%.'],
  }),
  tdoTask('t5', '2.2', 'Thân trụ T1 – T4', 2, 't3', 'CONG_VIEC', '2026-11-09', '2026-12-26', 3000, 4250, {
    cachTinh: 'NHAP_TAY', mucCham: 'VANG', duKienKetThuc: tdoDay('2027-01-05'), batDauThucTe: tdoDay('2026-11-10'), lechKetThucNgay: 6, baselineKetThuc: tdoDay('2026-12-20'),
    mocHopDong: { id: 'm2', ma: 'TG-01', ten: 'Hoàn thành kết cấu phần dưới các trụ T1 – T4 (giả lập)', ngayHienHanh: tdoDay('2026-12-31'), soNgayDaGiaHan: 6, daDat: false, nguyCoTre: true },
    canhBao: ['Chậm 12,5 điểm % so với kế hoạch (thực tế 30%, kế hoạch 42,5%).', 'Có nguy cơ trễ mốc hợp đồng "Hoàn thành kết cấu phần dưới các trụ T1 – T4 (giả lập)": dự kiến kết thúc 05/01/2027, sau ngày hiện hành của mốc 31/12/2026.'],
  }),
  tdoTask('t6', '2.3', 'Mố M1, M2 và tường cánh', 2, 't3', 'CONG_VIEC', '2026-12-07', '2027-01-16', 0, 0),
  tdoTask('t7', '3', 'Kết cấu phần trên (giả lập)', 1, null, 'TOM_TAT', '2026-11-23', '2027-03-06', 500, 620),
  tdoTask('t8', '3.1', 'Đúc dầm I33 tại bãi (24 phiến)', 2, 't7', 'CONG_VIEC', '2026-11-23', '2027-01-30', 1250, 1500),
  tdoTask('t9', '3.2', 'Lao lắp dầm, bản mặt cầu', 2, 't7', 'CONG_VIEC', '2027-01-18', '2027-03-06', 0, 0),
  tdoTask('t10', '4', 'Thông xe kỹ thuật (giả lập)', 1, null, 'MOC', '2027-03-20', '2027-03-20', 0, 0, { coTrongBaseline: false, baselineBatDau: null, baselineKetThuc: null, lechKetThucNgay: null }),
];
const tdoRow = { id: 'td-s1', ten: 'Tiến độ thi công cầu chính (giả lập)', trangThai: 'DANG_DUNG', hopDongId: 'c1', soHopDong: 'HĐ-GL-2026/01', soCongViec: tdoTasks.length, batDau: tdoDay('2026-10-05'), ketThuc: tdoDay('2027-03-20'), soBaseline: 2, baselineDaDuyetMoiNhat: { id: 'tb0', so: 0, ten: 'Baseline 0' }, lapLuc: '2026-10-01T02:00:00.000Z' };
const tdoDetail = {
  id: 'td-s1', duAnId: 'p1', hopDongId: 'c1', ten: tdoRow.ten, trangThai: 'DANG_DUNG', lich: { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: [], nguonNgayNghi: 'CHUNG' },
  congViec: tdoTasks.map((t) => ({
    id: t.id, ma: t.ma, maWbs: null, ten: t.ten, chaId: t.chaId, cap: t.cap, loai: t.loai, cachTinh: t.cachTinh, batDau: t.batDau, ketThuc: t.ketThuc, hangMucId: null, gang: t.gang, mocHopDongId: t.mocHopDong ? t.mocHopDong.id : null,
    batDauThucTe: null, ketThucThucTe: null, khoiLuong: t.khoiLuong.map((q) => ({ dongBoqKey: q.dongBoqKey, maDong: q.maDong, noiDung: q.noiDung, donVi: q.donVi, khoiLuong: q.keHoach, conTrongBoq: true })),
  })),
  phuThuoc: [
    { id: 'pt1', viecTruocId: 't4', viecSauId: 't5', kieu: 'SS', doTre: 15, ngaySomNhat: tdoDay('2026-11-06'), viPham: false },
    { id: 'pt2', viecTruocId: 't5', viecSauId: 't9', kieu: 'FS', doTre: 0, ngaySomNhat: tdoDay('2026-12-28'), viPham: false },
  ],
  baseline: [tdoBaseline, tdoDraft], canhBao: [], ghiChu: 'Phần mềm không tự dời lịch theo phụ thuộc; phụ thuộc bị vi phạm chỉ được cảnh báo.',
};
const tdoProgress = {
  id: 'td-s1', duAnId: 'p1', hopDongId: 'c1', ten: tdoRow.ten, trangThai: 'DANG_DUNG', ngay: tdoDay('2026-11-28'), soVoi: { loai: 'BASELINE', baseline: tdoBaseline }, nguong: { chamVangDiem: 10, chamDoDiem: 20 },
  tongHop: { tyLeThucTePhanVan: 3380, tyLeKeHoachPhanVan: 4120, chenhLechPhanVan: -740, soViecCham: 2, soViecChamDo: 1, soMocNguyCoTre: 1 },
  congViec: tdoTasks, phuThuocViPham: [], canhBao: tdoTasks.flatMap((t) => t.canhBao.map((w) => `${t.ten}: ${w}`)),
  ghiChu: '% kế hoạch tính tuyến tính theo ngày làm việc (số ngày làm việc đã qua ÷ thời lượng). % thực tế theo khối lượng chỉ tính nhật ký đã xác nhận.',
};
const tdoPreviewTask = (dong, ma, ten, cap, loai, batDau, ketThuc, hanhDong, extra = {}) => ({ dong, maNgoai: String(dong), ma, ten, cap, loai, batDau: tdoDay(batDau), ketThuc: tdoDay(ketThuc), gang: false, hanhDong, congViecId: hanhDong === 'THEM' ? null : `t${dong}`, baseline: null, viecTruoc: [], goiY: { hangMuc: null, dongBoq: null }, ...extra });
const tdoPreview = {
  tep: 'tien-do-mau-msp.xml', loai: 'MSP_XML', soViecTrongTep: 6, soThem: 1, soSua: 2, soKhongDoi: 3, viecVang: [{ id: 't10', ma: '4', ten: 'Thông xe kỹ thuật (giả lập)' }], xoaViecVang: false, loi: [],
  canhBao: ['4 công việc chưa gắn hạng mục của dự án.', 'Công việc "Lao lắp dầm, bản mặt cầu": độ trễ 2,5 ngày được làm tròn thành 3 ngày làm việc.'],
  boQua: ['Lịch làm việc trong tệp: bỏ qua, phần mềm dùng lịch làm việc đã cấu hình.', 'Nguồn lực và chi phí trong tệp: bỏ qua.', 'Baseline trong tệp: bỏ qua vì bản tiến độ đã có baseline (baseline đã có không bị ghi đè).'],
  baseline0: { coTrongTep: true, seGhi: false, soDong: 6 },
  congViec: [
    tdoPreviewTask(1, '2', 'Kết cấu phần dưới (giả lập)', 1, 'TOM_TAT', '2026-10-19', '2027-01-22', 'SUA'),
    tdoPreviewTask(2, '2.1', 'Bệ trụ T1 – T4', 2, 'CONG_VIEC', '2026-10-19', '2026-11-21', 'GIU_NGUYEN'),
    tdoPreviewTask(3, '2.2', 'Thân trụ T1 – T4', 2, 'CONG_VIEC', '2026-11-09', '2027-01-02', 'SUA', { viecTruoc: [{ dong: 2, ten: 'Bệ trụ T1 – T4', kieu: 'SS', doTre: 15 }] }),
    tdoPreviewTask(4, '2.3', 'Mố M1, M2 và tường cánh', 2, 'CONG_VIEC', '2026-12-07', '2027-01-16', 'GIU_NGUYEN'),
    tdoPreviewTask(5, '2.4', 'Gối cầu, đá kê gối', 2, 'CONG_VIEC', '2027-01-04', '2027-01-22', 'THEM', { viecTruoc: [{ dong: 3, ten: 'Thân trụ T1 – T4', kieu: 'FS', doTre: 0 }], goiY: { hangMuc: { id: 'w3', ma: 'GC', ten: 'Gối cầu' }, dongBoq: null } }),
    tdoPreviewTask(6, '3.2', 'Lao lắp dầm, bản mặt cầu', 1, 'CONG_VIEC', '2027-01-25', '2027-03-06', 'GIU_NGUYEN', { viecTruoc: [{ dong: 5, ten: 'Gối cầu, đá kê gối', kieu: 'FS', doTre: 3 }] }),
  ],
};
const tdoRoutes = {
  '/api/du-an/p1/tien-do': [tdoRow, { ...tdoRow, id: 'td-s0', ten: 'Tiến độ dự thầu (giả lập)', trangThai: 'LUU_TRU', soBaseline: 0, baselineDaDuyetMoiNhat: null }],
  '/api/tien-do/td-s1': tdoDetail,
  '/api/tien-do/td-s1/tinh-hinh': tdoProgress,
  // M12-4b: lịch làm việc của dự án (ngày nghỉ riêng).
  '/api/du-an/p1/tien-do/lich': { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: ['2027-01-01', '2027-02-05', '2027-02-06', '2027-02-08', '2027-02-09', '2027-02-10'], nguonNgayNghi: 'DU_AN' },
  '/api/tien-do/td-s1/nhap-tep/doc-thu': tdoPreview,
  '/api/tien-do/td-s1/lan-nhap': [{ id: 'ln1', loai: 'MSP_XML', tep: 'tien-do-cau-chinh-gia-lap.xml', tepId: 'tep-ln1', soThem: 10, soSua: 0, soXoa: 0, soGiuVaDanhDau: 0, canhBao: [], nguoiNhap: 'Chỉ huy trưởng giả lập', nhapLuc: '2026-10-01T02:30:00.000Z' }],
  '/api/cong-viec-tien-do/t5/phan-tram-tay': [
    { id: 'pt-2', tyLePhanVan: 3000, ngay: tdoDay('2026-11-27'), ghiChu: 'Xong bệ trụ T1, T2; đang lắp cốt thép thân trụ T1 (giả lập)', nguoiGhiId: 'u9', ghiLuc: '2026-11-27T09:00:00.000Z' },
    { id: 'pt-1', tyLePhanVan: 1500, ngay: tdoDay('2026-11-18'), ghiChu: 'Xong bệ trụ T1 (giả lập)', nguoiGhiId: 'u9', ghiLuc: '2026-11-18T09:00:00.000Z' },
  ],
};
// ---- M12-4 HẾT

// ---- M13-3: dữ liệu giả cho chấm công (mọi tên, số đều là giả).
const ccCrews = [{ id: 'to1', ma: 'TO-01', ten: 'Tổ cốt thép giả lập', loai: 'CUA_368', toTruongId: null, dangDung: true }, { id: 'to2', ma: 'TO-02', ten: 'Tổ bê tông giả lập', loai: 'CUA_368', toTruongId: null, dangDung: true }];
const ccWorkers = [{ id: 'cn1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả' }, { id: 'cn2', ma: 'CN-02', hoTen: 'Trần Thị Giả' }, { id: 'cn3', ma: 'CN-03', hoTen: 'Lê Văn Giả Lập' }];
const ccList = [
  { id: 'cc1', ngay: '2026-11-27', ca: 'CA_NGAY', toDoiId: 'to1', tenToDoi: 'Tổ cốt thép giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u5', nguoiLap: 'Đội trưởng giả lập', soCongNhan: 3, tongPhutThuong: 1440, tongPhutLamThem: 120, laDinhChinh: false, conHieuLuc: true },
  { id: 'cc2', ngay: '2026-11-27', ca: 'CA_NGAY', toDoiId: 'to2', tenToDoi: 'Tổ bê tông giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u5', nguoiLap: 'Đội trưởng giả lập', soCongNhan: 5, tongPhutThuong: 2400, tongPhutLamThem: 0, laDinhChinh: false, conHieuLuc: true },
  { id: 'cc3', ngay: '2026-11-26', ca: 'CA_NGAY', toDoiId: 'to1', tenToDoi: 'Tổ cốt thép giả lập', trangThai: 'DA_DUYET', nguoiLapId: 'u5', nguoiLap: 'Đội trưởng giả lập', soCongNhan: 3, tongPhutThuong: 1440, tongPhutLamThem: 0, laDinhChinh: false, conHieuLuc: true },
];
const ccDetail = {
  id: 'cc1', duAnId: 'p1', ngay: '2026-11-27', ca: 'CA_NGAY', toDoiId: 'to1', tenToDoi: 'Tổ cốt thép giả lập', trangThai: 'CHO_DUYET', nguoiLapId: 'u5', nguoiLap: 'Đội trưởng giả lập', nguoiDuyet: null, duyetLuc: null, nguoiTuChoi: null, lyDoTuChoi: null,
  dinhChinhChoId: null, lyDoDinhChinh: null, conHieuLuc: true, dinhChinhBoi: [], ghiChu: 'Chiều mưa nhỏ, nghỉ 30 phút (giả lập)', khoaDongBo: 'khoa-gia-lap', phutMotCong: 480,
  congNhan: ccWorkers.map((w, i) => ({ congNhanId: w.id, ma: w.ma, hoTen: w.hoTen, nghe: 'Thợ sắt', coMat: 'CO_MAT', gioVao: null, gioRa: null, phutThuong: 480, phutLamThem: i === 0 ? 120 : 0, ghiChu: null, congThuong: '1.0000', congLamThem: i === 0 ? '0.2500' : '0.0000' })),
  phanBo: ccWorkers.map((w, i) => ({ congNhanId: w.id, hoTen: w.hoTen, hangMucId: 'w1', dongBoqKey: null, congViecTienDoId: null, moTa: 'Gia công, lắp dựng cốt thép thân trụ T1', phutThuong: 480, phutLamThem: i === 0 ? 120 : 0 })),
  khoiLuong: [],
  may: [{ mayId: 'may1', maMay: 'MD-01', tenMay: 'Máy đào bánh xích giả lập', cachDo: 'GIO_MAY', nguoiVanHanhId: 'cn3', nguoiVanHanh: 'Lê Văn Giả Lập', hangMucId: 'w1', dongBoqKey: null, congViecTienDoId: null, moTa: 'Đào hố móng trụ T1', dongHoDau: '2140.0000', dongHoCuoi: '2147.5000', phutChay: 450, phutCho: 30, lyDoCho: 'Chờ vật tư' }],
  loi: [], canhBao: ['Hạng mục T1 – Trụ T1 đang có lệnh dừng thi công (PL-08). Kiểm tra lại trước khi duyệt.', 'Lê Văn Giả Lập vận hành máy MD-01: không có chứng chỉ vận hành loại máy "Máy đào" (PL-54, chỉ cảnh báo).'], gioLamThem: { coNguong: false, thongBao: 'Chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập (PL-52, CHUA-DOI-CHIEU).' }, kiemTraPhapLy: [],
};
const ccDays = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const ccWorkDays = (skip) => Object.fromEntries(ccDays.filter((d, i) => i < 27 && new Date(`${d}T00:00:00Z`).getUTCDay() !== 0 && !skip.includes(i)).map((d) => [d, '1.0000']));
const ccMonth = {
  duAn: 'DA-GL-01 – Cầu vượt sông giả lập', thang: '2026-11', ngay: ccDays, soThe: 46,
  congNhan: [
    { congNhanId: 'cn1', ma: 'CN-01', hoTen: 'Nguyễn Văn Giả', toDoiId: 'to1', tenToDoi: 'Tổ cốt thép giả lập', theoNgay: ccWorkDays([]), tongCong: '23.0000', tongCongLamThem: '1.5000', tongPhutThuong: 11040, tongPhutLamThem: 720, vuotPL52: [] },
    { congNhanId: 'cn2', ma: 'CN-02', hoTen: 'Trần Thị Giả', toDoiId: 'to1', tenToDoi: 'Tổ cốt thép giả lập', theoNgay: ccWorkDays([4, 5]), tongCong: '21.0000', tongCongLamThem: '0.0000', tongPhutThuong: 10080, tongPhutLamThem: 0, vuotPL52: [] },
    { congNhanId: 'cn4', ma: 'CN-04', hoTen: 'Phạm Thị Giả', toDoiId: 'to2', tenToDoi: 'Tổ bê tông giả lập', theoNgay: { ...ccWorkDays([10]), '2026-11-12': '0.5000' }, tongCong: '21.5000', tongCongLamThem: '0.5000', tongPhutThuong: 10320, tongPhutLamThem: 240, vuotPL52: [] },
  ],
  theoDongCongViec: [
    { hangMucId: 'w1', hangMuc: 'T1 – Trụ T1', dongBoqKey: 'b1', dongBoq: 'AF.61120 – Cốt thép thân trụ', congViecTienDoId: null, congViecTienDo: null, moTa: 'Gia công, lắp dựng cốt thép', phutThuong: 21120, phutLamThem: 720, cong: '45.5000' },
    { hangMucId: 'w1', hangMuc: 'T1 – Trụ T1', dongBoqKey: 'b2', dongBoq: 'AF.22220 – Bê tông thân trụ', congViecTienDoId: null, congViecTienDo: null, moTa: 'Đổ, đầm bê tông', phutThuong: 10320, phutLamThem: 240, cong: '22.0000' },
  ],
  tong: { cong: '65.5000', congLamThem: '2.0000', phutLamThem: 960, congTheoDong: '67.5000' },
  gioLamThem: { coNguong: false, thongBao: 'Chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập (PL-52, CHUA-DOI-CHIEU).', soNguoiVuot: 0 },
  gioMay: 'Giờ máy theo dòng công việc có khi thẻ chấm công có giờ máy (việc M13-4).',
};
const ccRoutes = {
  '/api/to-doi': ccCrews,
  '/api/cong-nhan': ccWorkers,
  '/api/cau-hinh-cham-cong': { phutMotCong: 480, lyDoMayCho: ['Chờ việc', 'Chờ vật tư', 'Thời tiết', 'Hỏng'] },
  // M13-4b: danh mục máy để chọn trên thẻ chấm công.
  '/api/may': [
    { id: 'may1', ma: 'MD-01', ten: 'Máy đào bánh xích giả lập', loaiMay: 'Máy đào', cachDo: 'GIO_MAY', trangThai: 'DANG_LAM', dieuKienSuDung: { duDieuKienSuDung: true, nhan: 'Còn hạn kiểm định', lyDo: [] } },
    { id: 'may2', ma: 'PD-01', ten: 'Trạm phát điện giả lập', loaiMay: 'Trạm phát điện', cachDo: 'CA', trangThai: 'SAN_SANG', dieuKienSuDung: null },
  ],
  '/api/du-an/p1/cham-cong': ccList,
  '/api/cham-cong/cc1': ccDetail,
  '/api/du-an/p1/cham-cong/bang-cong': ccMonth,
};
// ---- M13-3 HẾT

async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/suc-khoe') return json({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' });
    if (url.pathname === '/api/dang-nhap') return json({ token: 'gia-lap' });
    if (url.pathname === '/api/toi') return json(me);
    if (url.pathname === '/api/du-an') return json(projects);
    // M13-3: chấm công.
    if (ccRoutes[url.pathname]) return json(ccRoutes[url.pathname]);
    // M12-4: tiến độ thi công.
    if (tdoRoutes[url.pathname]) return json(tdoRoutes[url.pathname]);
    // M11-5: thay đổi hợp đồng (tệp của thay đổi trả danh sách giả ngay ở đây).
    if (tdRoutes[url.pathname]) return json(url.pathname === '/api/du-an/p1/thay-doi' && url.searchParams.get('hopDongId') ? tdRows.filter((r) => r.hopDongId === url.searchParams.get('hopDongId')) : tdRoutes[url.pathname]);
    if (url.pathname === '/api/tep' && url.searchParams.get('doiTuong') === 'ContractChange') return json([{ id: 'tep-td1', fileName: 'anh-tru-t3-gia-lap.jpg', createdAt: '2026-11-03T02:05:00.000Z' }, { id: 'tep-td2', fileName: 'bang-tinh-khoi-luong-phat-sinh-gia-lap.xlsx', createdAt: '2026-11-03T08:00:00.000Z' }]);
    // M8-5: quản trị.
    if (url.pathname === '/api/nguoi-dung') return json([...qtUsers, ...qtExternals]);
    if (url.pathname === '/api/tai-khoan-ngoai/vai-tro') return json([{ ma: 'TU_VAN_GIAM_SAT', ten: 'Tư vấn giám sát', canDoiTac: false }, { ma: 'CHU_DAU_TU', ten: 'Chủ đầu tư', canDoiTac: false }, { ma: 'THAU_PHU', ten: 'Thầu phụ', canDoiTac: true }]);
    if (url.pathname === '/api/tai-khoan-ngoai') return json(qtExternals);
    if (url.pathname === '/api/du-an/p1/tai-khoan-ngoai/pham-vi') return json(qtScope);
    if (url.pathname === '/api/nhat-ky-truy-cap') return json(qtLog);
    // M8-9: dữ liệu cá nhân, sổ đăng ký AI.
    if (url.pathname === '/api/du-lieu-ca-nhan/bang-ke') return json(dlBangKe);
    if (url.pathname === '/api/du-lieu-ca-nhan/chu-the') return json(dlChuThe);
    if (url.pathname === '/api/du-lieu-ca-nhan/yeu-cau') return json(dlYeuCau);
    if (url.pathname === '/api/du-lieu-ca-nhan/xoa') return json(dlKetQuaXoa);
    if (url.pathname === '/api/ai/so-dang-ky') return json(aiSoDangKy);
    if (url.pathname === '/api/du-an/p1/ai/cau-hinh') return json(aiCauHinh);
    if (url.pathname === '/api/du-an/p1/ai/nhat-ky') return json(aiNhatKy);
    if (url.pathname === '/api/nhac-han') return json(reminders);
    if (url.pathname === '/api/cho-toi-duyet') return json(choToiDuyet);
    if (url.pathname === '/api/thong-bao') return json(notifications);
    if (url.pathname === '/api/tong-quan') return json(overviewData);
    if (url.pathname === '/api/du-an/p1') return json({ ...projects[0], investmentDecisionDate: '2026-03-01', pmu: { name: 'Ban quản lý dự án giả lập' }, supervisor: { name: 'Tư vấn giám sát giả lập' }, bidPackages: [{ id: 'g1', code: 'XL-02', name: 'Xây lắp cầu chính và đường dẫn (giả lập)', hsmtIssuedDate: '2026-05-10', bidClosingDate: '2026-06-15' }] });
    if (url.pathname === '/api/du-an/p1/hop-dong') return json(contracts);
    if (url.pathname === '/api/du-an/p1/nhan-su') return json(people);
    if (url.pathname === '/api/du-an/p1/bao-cao/gia-tri') return json({ tongGiaTri368: '40000000000' });
    // M7-3: bảo hiểm, thiết bị – kiểm định, bảo hành.
    if (url.pathname === '/api/cau-hinh/nhac-han-tong-hop') return json({ loaiBaoHiem: bhKinds, nhacSuaChuaTruocNgay: 3, trangThaiPhapLy: 'CHUA_DOI_CHIEU' });
    if (url.pathname === '/api/du-an/p1/bao-hiem') return json(bhPolicies);
    if (url.pathname === '/api/du-an/p1/bao-hiem/tong-hop') return json(bhCoverage);
    if (url.pathname === '/api/bao-hiem/bh2') return json({ ...bhPolicies[1], lichSu: [{ thaoTac: 'LAP', luc: '2025-11-23T02:00:00.000Z', nguoi: 'Trần Thị Giả Lập', ghiChu: null }] });
    if (url.pathname === '/api/du-an/p1/thiet-bi') return json(tbList);
    if (url.pathname === '/api/thiet-bi/tb1') return json({ ...tbList[0], lichSu: [{ thaoTac: 'LAP', luc: '2024-11-20T02:00:00.000Z', nguoi: 'Nguyễn Văn Giả Lập', ghiChu: null }, { thaoTac: 'KIEM_DINH', luc: '2025-11-24T02:00:00.000Z', nguoi: 'Nguyễn Văn Giả Lập', ghiChu: 'Kiểm định an toàn thiết bị nâng: đạt' }] });
    if (url.pathname === '/api/du-an/p1/bao-hanh') return json(bhWarranties);
    if (url.pathname === '/api/bao-hanh/w1') return json(bhWarranty);
    if (url.pathname === '/api/hop-dong/c1/bao-hanh/dieu-kien-hoan-tra') return json(bhCondition);
    if (url.pathname === '/api/bao-lanh' && url.searchParams.get('loai') === 'BAO_HANH') return json(bhGuarantees);
    if (url.pathname === '/api/doi-tac' || url.pathname === '/api/bao-lanh') return json([]);
    if (url.pathname === '/api/hop-dong/c1') return json(contractDetail);
    if (url.pathname === '/api/hop-dong/c1/boq') return json(boq);
    if (url.pathname === '/api/hop-dong/c1/quy-dinh-ap-dung') return json({ trangThai: 'DA_XAC_NHAN', nguonVon: 'DAU_TU_CONG', goiY: { goiY: 'DAU_TU_CONG', lyDo: ['Dự án dùng vốn đầu tư công (dữ liệu giả).'] }, quyTacDaDung: { ma: 'PL-13', phienBan: 1, trangThaiPhapLy: 'CHUA-DOI-CHIEU' }, quyDinhChon: 'DAU_TU_CONG', canCu: 'Biên bản họp giả lập', phamVi: 'Gợi ý chỉ để tham khảo; người có quyền xác nhận.' });
    if (url.pathname === '/api/hop-dong/c1/rang-buoc') return json({ phatHanhHoSoThanhToan: { choPhep: true, lyDo: null }, lapHoaDon: { choPhep: true, lyDo: null } });
    if (url.pathname === '/api/hop-dong/c1/tran') return json({ tran: '100000000000' });
    if (url.pathname === '/api/hop-dong/c1/thanh-toan/ky') return json(paymentRows);
    if (url.pathname === '/api/hop-dong/c1/tam-ung') return json([{ soDu: '849160000' }]);
    if (url.pathname === '/api/thanh-toan/ky/ky2') return json(paymentPeriod);
    if (url.pathname === '/api/thanh-toan/ky/ky2/ho-so') return json(paymentDossier);
    if (url.pathname === '/api/thanh-toan/ky/ky2/ban-in') return json(paymentPrint);
    if (url.pathname === '/api/cau-hinh/thanh-toan/khau-tru') return json({ danhMuc: [{ ma: 'PHAT', ten: 'Phạt theo hợp đồng' }, { ma: 'KHAC', ten: 'Khấu trừ khác' }] });
    if (url.pathname === '/api/hop-dong/c1/dong-tien/tong-hop') return json(cashSummary);
    if (url.pathname === '/api/hop-dong/c1/nghia-vu-hoa-don') return json(cashObligations);
    if (url.pathname === '/api/hop-dong/c1/hoa-don') return json(cashInvoices);
    if (url.pathname === '/api/hop-dong/c1/thu-chi') return json(cashEntries);
    if (url.pathname === '/api/hop-dong/c1/cong-no') return json(cashDebt);
    if (url.pathname === '/api/hop-dong/c1/lien-danh/phan-bo') return json(cashJv);
    if (url.pathname === '/api/du-an/p1/dong-tien/du-bao') return json(cashForecast);
    // M9-5: vật tư – kho.
    if (url.pathname === '/api/du-an/p1/ton-kho') return json(stockProject);
    if (url.pathname === '/api/kho') return json([stockWarehouse]);
    if (url.pathname === '/api/kho/k1/ton') return json({ kho: stockWarehouse, daCheGia: false, tongGiaTri: null, dong: stockRows });
    if (url.pathname === '/api/kho/k1/phieu') return json(stockVouchers);
    if (url.pathname === '/api/kho/k1/don-mua-cho-nhap') return json(stockAwaiting);
    if (url.pathname === '/api/phieu-kho/px1') return json(stockVoucher);
    if (url.pathname === '/api/vat-tu') return json(stockRows.map((r) => ({ id: r.vatTuId, ma: r.ma, ten: r.ten, donVi: r.donVi, nhom: null })));
    if (url.pathname === '/api/du-an/p1/de-xuat-vat-tu') return json(stockRequisitions);
    if (url.pathname === '/api/de-xuat-vat-tu/dx2') return json(stockRequisition);
    if (url.pathname === '/api/hop-dong/c1/dinh-muc/doi-chieu') return json(stockNorms);
    if (url.pathname === '/api/du-an/p1/don-mua') return json(stockOrders);
    if (url.pathname === '/api/don-mua/dm2') return json(stockOrder);
    if (url.pathname === '/api/du-an/p1/hoa-don-nha-cung-cap') return json(supplierInvoices);
    if (url.pathname === '/api/hoa-don-nha-cung-cap/hd1') return json(supplierInvoice);
    if (url.pathname === '/api/du-an/p1/cong-no-nha-cung-cap') return json(supplierDebt);
    // M9-6: biểu mẫu lập đơn mua, nhập hóa đơn, ghi chi.
    if (url.pathname === '/api/du-an/p1/de-xuat-vat-tu/cho-mua') return json({ goiYGop: [], dong: [
      { dongDeXuatId: 'l1', soDeXuat: 'DX-0001', vatTuId: 'xm', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuongDuyet: '100.0000', daDatMua: '60.0000', conDuocMua: '40.0000', ngayCan: '2026-12-05' },
      { dongDeXuatId: 'l2', soDeXuat: 'DX-0001', vatTuId: 'da12', maVatTu: 'DA-1X2', tenVatTu: 'Đá dăm 1x2 (giả lập)', donVi: 'm3', soLuongDuyet: '300.0000', daDatMua: '0.0000', conDuocMua: '300.0000', ngayCan: null },
    ] });
    if (url.pathname === '/api/nha-cung-cap') return json([{ id: 'ncc1', ma: 'NCC-01', ten: 'Công ty vật liệu giả lập' }, { id: 'ncc2', ma: 'NCC-02', ten: 'Công ty thép giả lập' }]);
    if (url.pathname === '/api/don-mua/dm1') return json({ ...stockOrders[1], bacDuyet: { denGiaTri: '500000000', vaiTro: ['GIAM_DOC_DU_AN'] }, phieuNhap: [], dong: [
      { id: 'dl1', maVatTu: 'XM-PCB40', tenVatTu: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '60.0000', donGia: '1500000', thanhTien: '90000000', daNhan: '40.0000', conNhan: '20.0000', soDeXuat: 'DX-0001', goiYGia: null },
      { id: 'dl2', maVatTu: 'THEP-D16', tenVatTu: 'Thép thanh vằn D16 CB400-V (giả lập)', donVi: 'kg', soLuong: '20000.0000', donGia: '15200', thanhTien: '304000000', daNhan: '12480.0000', conNhan: '7520.0000', soDeXuat: 'DX-0001', goiYGia: null },
    ] });
    if (url.pathname === '/api/du-an/p1/chi-nha-cung-cap') return json([
      { id: 'ch2', nhaCungCapId: 'ncc2', nhaCungCap: 'Công ty thép giả lập', donMuaId: 'dm2', ngay: '2026-11-26', soTien: '50000000', chungTu: 'UNC 0231 (giả lập)', ghiChu: 'Tạm ứng theo đơn mua', trangThai: 'HIEU_LUC', daPhanBo: '0', traTruoc: '50000000', phanBo: [], lyDoHuy: null },
      { id: 'ch1', nhaCungCapId: 'ncc1', nhaCungCap: 'Công ty vật liệu giả lập', donMuaId: 'dm1', ngay: '2026-11-25', soTien: '100000000', chungTu: 'UNC 0228 (giả lập)', ghiChu: null, trangThai: 'HIEU_LUC', daPhanBo: '100000000', traTruoc: '0', phanBo: [{ hoaDonId: 'hd0', soHoaDon: '0000398', kyHieu: '1C26TVL', soTien: '100000000' }], lyDoHuy: null },
    ]);
    // M9-7: định mức theo phiên bản, sổ kho, truy vết, cấp hộ, cấu hình mua hàng, công nợ toàn công ty.
    if (url.pathname === '/api/phien-ban/v0/dinh-muc') return json(normList);
    if (url.pathname === '/api/kho/k1/so-kho') return json(stockLedger);
    if (url.pathname === '/api/phieu-kho/px0') return json(postedIssue);
    if (url.pathname === '/api/phieu-kho/px0/truy-vet') return json(stockTrace);
    if (url.pathname === '/api/hop-dong/c2/cap-ho') return json(suppliedReport);
    if (url.pathname === '/api/cau-hinh/mua-hang') return json(purchasingConfig);
    if (url.pathname === '/api/cong-no-nha-cung-cap') return json(supplierDebt);
    // M6-3: hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ.
    if (url.pathname === '/api/du-an/p1/ho-so-hoan-thanh') return json(hsTree);
    if (url.pathname === '/api/ho-so-hoan-thanh/muc/m-B.1') return json(hsDetail);
    if (url.pathname === '/api/du-an/p1/ho-so-vat-lieu') return json(hsLots);
    if (url.pathname === '/api/ho-so-vat-lieu/l1') return json(hsLot);
    if (url.pathname === '/api/du-an/p1/ban-ve') return json(hsDrawings);
    if (url.pathname === '/api/ban-ve/bv1') return json(hsDrawing);
    if (url.pathname === '/api/du-an/p1/hang-muc') return json(wbs);
    if (url.pathname === '/api/du-an/p1/nhat-ky/mau') return json({ truongBatBuoc: ['thoiTiet', 'congViec'], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [{ ma: 'thoiTiet', ten: 'Thời tiết (ít nhất một buổi)' }, { ma: 'congViec', ten: 'Ít nhất một dòng công việc' }] });
    if (url.pathname === '/api/du-an/p1/nhat-ky') return json(diaryRows);
    if (url.pathname === '/api/nhat-ky/d1') return json(diary);
    if (url.pathname === '/api/tep') return json(fwFiles[url.searchParams.get('doiTuong')] ?? []);
    if (url.pathname === '/api/du-an/p1/de-trinh') return json(fwSubmittals);
    if (url.pathname === '/api/de-trinh/dt1') return json(fwSubmittal);
    if (url.pathname === '/api/du-an/p1/hoi-dap') return json(fwRfis);
    if (url.pathname === '/api/hoi-dap/h1') return json(fwRfi);
    if (url.pathname === '/api/du-an/p1/ton-tai') return json(fwIssues);
    if (url.pathname === '/api/ton-tai/t1') return json(fwIssue);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/bien-ban') return json(acceptanceRows);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/yeu-cau') return json([]);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/cau-hinh') return json(acceptanceSetting);
    if (url.pathname === '/api/nghiem-thu/bien-ban/r1') return json(acceptanceRecord);
    if (url.pathname === '/api/hop-dong/c1/nghiem-thu/goi-y') return json({ denNgay: '2026-11-27', phienBan: { number: 'HĐ-GL-01' }, dong: [] });
    // docs/72: đèn sẵn sàng kiểm tra (dữ liệu giả).
    if (url.pathname === '/api/du-an/p1/san-sang-kiem-tra') return json({
      den: 'VANG', nhan: 'Cần xem lại', ghiChuPhapLy: 'Đèn chỉ cảnh báo. Cần luật sư đối chiếu. CHUA-DOI-CHIEU.',
      hangMuc: [
        { ma: 'PL-05', ten: 'Hồ sơ hoàn thành', den: 'DO', chiTiet: ['Còn 2 mục bắt buộc chưa đủ.'] },
        { ma: 'PL-09', ten: 'Chỉ huy trưởng', den: 'VANG', chiTiet: ['Chứng chỉ sắp hết hạn.'] },
        { ma: 'PL-11', ten: 'Kiểm định thiết bị', den: 'XANH', chiTiet: ['Không có thiết bị đang dùng mà hết hạn kiểm định.'] },
        { ma: 'PL-12', ten: 'Bảo hiểm bắt buộc', den: 'XANH', chiTiet: ['Các loại bắt buộc còn hiệu lực.'] },
        { ma: 'PL-81', ten: 'Hồ sơ khớp thực tế', den: 'VANG', chiTiet: ['1 lỗi vàng.'] },
      ],
    });
    return json({ message: 'Không tìm thấy dữ liệu.' }, 404);
  });
}

async function shoot(browser, name, viewport, prepare) {
  // CHI_CHUP=<biểu thức chính quy>: chỉ chụp các ảnh có tên khớp (dùng khi đang làm một màn hình); không đặt thì chụp tất cả.
  if (process.env.CHI_CHUP && !new RegExp(process.env.CHI_CHUP).test(name)) return 0;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'vi-VN' });
  const page = await context.newPage();
  await mockApi(page);
  await prepare(page);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  // Kiểm tràn ngang: trang không được rộng hơn khung nhìn (bảng tự cuộn bên trong khung của nó).
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`${name}: ${viewport.width}x${viewport.height}, tràn ngang ${overflow}px`);
  await context.close();
  return overflow;
}

const loggedIn = (hash) => async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('xaylap368.token', 'gia-lap');
    localStorage.setItem('xaylap368.huong-dan', 'xong');
  });
  await page.goto(`${BASE}/#/${hash}`);
};

// ---- M8-7: tài khoản ngoài (thầu phụ giả lập) — đè lên máy chủ giả lập chung bằng dữ liệu của riêng các trang rút gọn.
const ngoaiMe = { id: 'n3', tenDangNhap: 'thauphu.gl', hoTen: 'Thầu phụ giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: ['DU_AN_XEM'] }], quyenCapRieng: [] };
const ngoaiContract = { id: 'tp1', number: 'HĐTP-GL-01', title: 'Thi công thân trụ T1–T4 (giả lập)', direction: 'GIAO_THAU', signedDate: '2026-08-15T00:00:00.000Z', projectId: 'p1', partyA: { name: 'Xây lắp 368 (giả lập)' }, partyB: { name: 'Công ty thầu phụ giả lập' } };
const ngoaiBoq = { phienBan: { id: 'v1', number: 'HĐTP-GL-01', seq: 0 }, tong: '650000000', dong: [
  { id: 'b1', code: 'BT.01', description: 'Bê tông thân trụ C30 (giao thầu)', unit: 'm3', quantity: '200.0000', unitPrice: '2000000', amount: '400000000' },
  { id: 'b2', code: 'CT.01', description: 'Gia công, lắp dựng cốt thép thân trụ (giao thầu)', unit: 'tấn', quantity: '50.0000', unitPrice: '5000000', amount: '250000000' },
] };
const ngoaiPeriods = [
  { id: 'k1', ky: 1, tuNgay: '2026-09-01T00:00:00.000Z', denNgay: '2026-09-30T00:00:00.000Z', trangThai: 'DA_CHOT', soDong: 2, giaTriKyNay: '150000000', giaTriDeNghi: '150000000', giaTriDuocChapNhan: '150000000' },
  { id: 'k2', ky: 2, tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-10-31T00:00:00.000Z', trangThai: 'DA_DUYET', soDong: 1, giaTriKyNay: '120000000', giaTriDeNghi: '117000000', giaTriDuocChapNhan: null },
];
const ngoaiPeriod = {
  id: 'k2', ky: 2, tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-10-31T00:00:00.000Z', trangThai: 'DA_DUYET',
  dong: [{ dongBoqKey: 'lk1', maHieu: 'BT.01', noiDung: 'Bê tông thân trụ C30 (giao thầu)', donVi: 'm3', cachTinh: 'KHOI_LUONG', khoiLuongKyNay: '60.0000', tyLeLuyKe: null, unitPrice: '2000000', amount: '120000000' }],
  khauTru: [{ loai: 'VAT_TU_CAP_HO', dienGiai: 'Vật tư cấp hộ theo phiếu xuất PX-KCT-0007 ngày 2026-10-12', tuPhieuKho: true, soTien: '3000000' }],
  tongHop: { giaTriKy: '120000000', thue: '0', thuHoiTamUng: '0', giuLai: '0', khauTruKhac: '3000000', deNghi: '117000000', duocChapNhan: null },
};
const ngoaiSupplied = { contractId: 'tp1', daCheDonGia: true, tong: null, phieu: [
  { soPhieu: 'PX-KCT-0007', ngay: '2026-10-12T00:00:00.000Z', vatTu: [{ ma: 'XM-PCB40', ten: 'Xi măng PCB40 (giả lập)', donVi: 'tấn', soLuong: '2.0000' }], coHoanLai: false, giaTriCapHo: null, kyKhauTru: { id: 'k2', ky: 2, trangThai: 'DA_DUYET', soTien: null } },
  { soPhieu: 'PX-KCT-0011', ngay: '2026-11-05T00:00:00.000Z', vatTu: [{ ma: 'THEP-D16', ten: 'Thép thanh vằn D16 (giả lập)', donVi: 'kg', soLuong: '1250.0000' }], coHoanLai: true, giaTriCapHo: null, kyKhauTru: null },
] };
const ngoaiIssues = [
  { id: 't1', so: 'TT-0003', mucDo: 'TRUNG_BINH', tieuDe: 'Rỗ bề mặt bê tông thân trụ T2 (giả lập)', viTri: 'Trụ T2, mặt thượng lưu', hanSua: '2026-12-05T00:00:00.000Z', trangThai: 'MO' },
  { id: 't2', so: 'TT-0001', mucDo: 'NHE', tieuDe: 'Vệ sinh ván khuôn sau tháo dỡ (giả lập)', viTri: 'Bãi gia công', hanSua: '2026-11-20T00:00:00.000Z', trangThai: 'DONG' },
];
/** Đăng nhập bằng tài khoản thầu phụ giả lập: các đường dẫn nội bộ trả 403 như máy chủ thật, chỉ phần đã mở có dữ liệu. */
const loggedInExternal = (hash) => async (page) => {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/suc-khoe') return json({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' });
    if (url.pathname === '/api/toi') return json(ngoaiMe);
    if (url.pathname === '/api/du-an') return json([projects[0]]);
    if (url.pathname === '/api/du-an/p1/hop-dong') return json([ngoaiContract]);
    if (url.pathname === '/api/du-an/p1/ton-tai') return json(ngoaiIssues);
    if (url.pathname === '/api/hop-dong/tp1') return json(ngoaiContract);
    if (url.pathname === '/api/hop-dong/tp1/boq') return json(ngoaiBoq);
    // M8-8: tệp của chính hợp đồng này (mở cho thầu phụ từ M8-4).
    if (url.pathname === '/api/tep' && url.searchParams.get('doiTuong') === 'Contract') return json([{ id: 'tep-hd', fileName: 'hop-dong-thau-phu-gia-lap.pdf', createdAt: '2026-08-16T02:00:00.000Z' }]);
    if (url.pathname === '/api/hop-dong/tp1/thau-phu/thanh-toan') return json(ngoaiPeriods);
    if (url.pathname === '/api/thau-phu/thanh-toan/k2') return json(ngoaiPeriod);
    if (url.pathname === '/api/hop-dong/tp1/thau-phu/cap-ho') return json(ngoaiSupplied);
    return json({ message: 'Tài khoản ngoài không được dùng chức năng này.' }, 403);
  });
  await loggedIn(hash)(page);
};

// ---- M8-8: tài khoản ngoài của bên giám sát (tư vấn giám sát giả lập) trên các trang nhật ký, nghiệm thu, đề trình. Chỉ các đường
// dẫn máy chủ đã mở cho họ có dữ liệu; còn lại trả 403 như máy chủ thật (hợp đồng: dự án giả lập chưa bật cờ cho tư vấn giám sát).
const giamSatMe = { id: 'n1', tenDangNhap: 'tvgs.gl', hoTen: 'Tư vấn giám sát giả lập', taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'DE_TRINH_TRA_LOI', 'NGHIEM_THU_KY'] }], quyenCapRieng: [] };
const loggedInSupervisor = (hash) => async (page) => {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/suc-khoe') return json({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' });
    if (url.pathname === '/api/toi') return json(giamSatMe);
    if (url.pathname === '/api/du-an') return json([projects[0]]);
    if (url.pathname === '/api/du-an/p1/hang-muc') return json(wbs);
    if (url.pathname === '/api/du-an/p1/nhat-ky') return json(diaryRows.filter((r) => r.status !== 'NHAP'));
    if (url.pathname === '/api/nhat-ky/d1') return json({ ...diary, thieuTruongBatBuoc: [], aiChoDuyet: 0, conThieuXacNhan: ['TU_VAN_GIAM_SAT'] });
    if (url.pathname === '/api/tep') return json(fwFiles[url.searchParams.get('doiTuong')] ?? []);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/bien-ban') return json(acceptanceRows.filter((r) => r.status !== 'NHAP'));
    if (url.pathname === '/api/nghiem-thu/bien-ban/r1') return json({ ...acceptanceRecord, status: 'CHO_KY', conThieuChuKy: ['TU_VAN_GIAM_SAT'] });
    if (url.pathname === '/api/du-an/p1/de-trinh') return json(fwSubmittals);
    if (url.pathname === '/api/de-trinh/dt1') return json(fwSubmittal);
    if (url.pathname === '/api/du-an/p1/hoi-dap') return json(fwRfis);
    if (url.pathname === '/api/hoi-dap/h1') return json(fwRfi);
    if (url.pathname === '/api/du-an/p1/ton-tai') return json(fwIssues);
    if (url.pathname === '/api/ton-tai/t1') return json(fwIssue);
    if (url.pathname.startsWith('/api/hop-dong/') || url.pathname === '/api/du-an/p1/hop-dong') return json({ message: 'Dự án chưa mở phần hợp đồng cho tư vấn giám sát.' }, 403);
    return json({ message: 'Tài khoản ngoài không được dùng chức năng này.' }, 403);
  });
  await page.addInitScript(() => {
    localStorage.setItem('xaylap368.token', 'gia-lap');
    localStorage.setItem('xaylap368.huong-dan', 'xong');
  });
  await page.goto(`${BASE}/#/${hash}`);
};

// M13-3: lập thẻ chấm công — chọn tổ (công nhân điền sẵn), một người vắng, thêm giờ làm thêm, thêm một dòng phân bổ.
const ccCreate = async (page) => {
  await loggedIn('du-an/p1/cham-cong/lap/khoa-anh-chup')(page);
  await page.getByRole('option', { name: 'TO-01 – Tổ cốt thép giả lập' }).waitFor({ state: 'attached' });
  await page.getByLabel('Tổ đội').selectOption('to1');
  await page.getByRole('group', { name: 'Trần Thị Giả' }).getByRole('button', { name: 'Có mặt' }).click();
  await page.getByRole('group', { name: 'Nguyễn Văn Giả' }).getByRole('button', { name: 'Tăng giờ làm thêm 0,5 giờ' }).click();
  await page.getByRole('button', { name: 'Thêm dòng phân bổ' }).click();
  // M13-4b: một dòng máy có giờ chạy, giờ chờ và lý do.
  await page.getByRole('button', { name: 'Thêm máy' }).click();
  const may = page.getByRole('group', { name: 'Máy 1' });
  await may.getByLabel('Máy', { exact: true }).selectOption('may1');
  await may.getByRole('button', { name: 'Tăng giờ chạy 0,5 giờ' }).click();
  await may.getByRole('button', { name: 'Tăng giờ chờ 0,5 giờ' }).click();
  await may.getByLabel('Lý do chờ').selectOption('Chờ vật tư');
};
const ccMonthTab = (tab) => async (page) => {
  await loggedIn(`du-an/p1/cham-cong/${tab}`)(page);
  await page.getByRole('table').first().waitFor();
};

// M12-4: bước nhập tệp — chọn một tệp giả rồi bấm "Đọc thử" để hiện phần xem trước.
const tdoImport = async (page) => {
  await loggedIn('tien-do/td-s1/nhap-tep')(page);
  await page.locator('input[type="file"]').setInputFiles({ name: 'tien-do-mau-msp.xml', mimeType: 'text/xml', buffer: Buffer.from('<Project/>') });
  await page.getByRole('button', { name: 'Đọc thử' }).click();
  await page.getByRole('table', { name: 'Công việc trong tệp' }).waitFor();
};

// M12-4b: hộp thoại thêm công việc; chi tiết công việc mở sẵn khối sửa phụ thuộc và sửa dòng khối lượng; cuối trang tiến độ mở sẵn
// khối ngày nghỉ và quản lý bản tiến độ.
const tdoAddTask = async (page) => {
  await loggedIn('du-an/p1/tien-do')(page);
  await page.getByRole('button', { name: 'Thêm công việc' }).click();
  await page.getByRole('dialog').waitFor();
};
const tdoEditTask = async (page) => {
  await loggedIn('du-an/p1/tien-do/td-s1/viec/t4')(page);
  await page.getByText('Sửa phụ thuộc').click();
  await page.getByRole('navigation', { name: 'Thẻ của công việc' }).getByRole('link', { name: 'Khối lượng' }).click();
  await page.getByText('Sửa dòng khối lượng gắn').click();
  await page.getByText('Sửa dòng khối lượng gắn').scrollIntoViewIfNeeded();
};
const tdoManage = async (page) => {
  await loggedIn('du-an/p1/tien-do')(page);
  await page.getByText('Lịch làm việc và ngày nghỉ của dự án').click();
  await page.getByText('Quản lý bản tiến độ này').click();
  await page.getByText('Quản lý bản tiến độ này').scrollIntoViewIfNeeded();
};

(async () => {
  const browser = await chromium.launch();
  const desktop = { width: 1280, height: 800 };
  const phone = { width: 390, height: 844 };
  const results = [
    await shoot(browser, 'dang-nhap-may-tinh', desktop, (page) => page.goto(BASE)),
    await shoot(browser, 'dang-nhap-dien-thoai', phone, (page) => page.goto(BASE)),
    // TQ-1: tổng quan lãnh đạo.
    await shoot(browser, 'tong-quan-may-tinh', desktop, loggedIn('tong-quan')),
    await shoot(browser, 'tong-quan-dien-thoai', phone, loggedIn('tong-quan')),
    await shoot(browser, 'du-an-may-tinh', desktop, loggedIn('du-an')),
    await shoot(browser, 'du-an-dien-thoai', phone, loggedIn('du-an')),
    await shoot(browser, 'chi-tiet-du-an-may-tinh', desktop, loggedIn('du-an/p1')),
    await shoot(browser, 'chi-tiet-du-an-dien-thoai', phone, loggedIn('du-an/p1')),
    await shoot(browser, 'so-bao-lanh-may-tinh', desktop, loggedIn('bao-lanh')),
    await shoot(browser, 'nhac-han-may-tinh', desktop, loggedIn('nhac-han')),
    await shoot(browser, 'nhac-han-dien-thoai', phone, loggedIn('nhac-han')),
    // M14-3: Chờ tôi duyệt.
    await shoot(browser, 'cho-toi-duyet-may-tinh', desktop, loggedIn('cho-toi-duyet')),
    await shoot(browser, 'cho-toi-duyet-dien-thoai', phone, loggedIn('cho-toi-duyet')),
    // GD-3: chi tiết hợp đồng, nhập BOQ, nhật ký, nghiệm thu.
    await shoot(browser, 'hop-dong-may-tinh', desktop, loggedIn('hop-dong/c1')),
    await shoot(browser, 'hop-dong-dien-thoai', phone, loggedIn('hop-dong/c1')),
    await shoot(browser, 'hop-dong-boq-may-tinh', desktop, loggedIn('hop-dong/c1/boq')),
    await shoot(browser, 'hop-dong-boq-dien-thoai', phone, loggedIn('hop-dong/c1/boq')),
    await shoot(browser, 'hop-dong-phien-ban-may-tinh', desktop, loggedIn('hop-dong/c1/phien-ban')),
    await shoot(browser, 'nhap-boq-may-tinh', desktop, loggedIn('hop-dong/c1/nhap-boq')),
    await shoot(browser, 'nhap-boq-dien-thoai', phone, loggedIn('hop-dong/c1/nhap-boq')),
    await shoot(browser, 'lap-hop-dong-may-tinh', desktop, async (page) => {
      await loggedIn('du-an/p1')(page);
      await page.getByRole('tab', { name: 'Hợp đồng và gói thầu' }).click();
      await page.getByText('Lập hợp đồng mới').click();
      await page.getByText('Lập hợp đồng mới').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    }),
    await shoot(browser, 'lap-hop-dong-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1')(page);
      await page.getByRole('tab', { name: 'Hợp đồng và gói thầu' }).click();
      await page.getByText('Lập hợp đồng mới').click();
      await page.getByText('Lập hợp đồng mới').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    }),
    await shoot(browser, 'nhat-ky-may-tinh', desktop, loggedIn('du-an/p1/nhat-ky')),
    await shoot(browser, 'nhat-ky-dien-thoai', phone, loggedIn('du-an/p1/nhat-ky')),
    await shoot(browser, 'nhat-ky-lich-may-tinh', desktop, loggedIn('du-an/p1/nhat-ky/lich')),
    await shoot(browser, 'nhat-ky-lich-dien-thoai', phone, loggedIn('du-an/p1/nhat-ky/lich')),
    await shoot(browser, 'lap-nhat-ky-may-tinh', desktop, loggedIn('du-an/p1/nhat-ky/lap')),
    await shoot(browser, 'lap-nhat-ky-dien-thoai', phone, loggedIn('du-an/p1/nhat-ky/lap')),
    await shoot(browser, 'chi-tiet-nhat-ky-may-tinh', desktop, loggedIn('nhat-ky/d1')),
    await shoot(browser, 'chi-tiet-nhat-ky-dien-thoai', phone, loggedIn('nhat-ky/d1')),
    await shoot(browser, 'nghiem-thu-may-tinh', desktop, loggedIn('du-an/p1/nghiem-thu')),
    await shoot(browser, 'nghiem-thu-dien-thoai', phone, loggedIn('du-an/p1/nghiem-thu')),
    await shoot(browser, 'nghiem-thu-cau-hinh-dien-thoai', phone, loggedIn('du-an/p1/nghiem-thu/cau-hinh')),
    await shoot(browser, 'lap-nghiem-thu-may-tinh', desktop, loggedIn('du-an/p1/nghiem-thu/lap')),
    await shoot(browser, 'lap-nghiem-thu-dien-thoai', phone, loggedIn('du-an/p1/nghiem-thu/lap')),
    await shoot(browser, 'bien-ban-nghiem-thu-may-tinh', desktop, loggedIn('nghiem-thu/r1')),
    await shoot(browser, 'bien-ban-nghiem-thu-dien-thoai', phone, loggedIn('nghiem-thu/r1')),
    // M4-4: thanh toán.
    await shoot(browser, 'thanh-toan-may-tinh', desktop, loggedIn('du-an/p1/thanh-toan')),
    await shoot(browser, 'thanh-toan-dien-thoai', phone, loggedIn('du-an/p1/thanh-toan')),
    await shoot(browser, 'ky-thanh-toan-may-tinh', desktop, loggedIn('thanh-toan/ky2')),
    await shoot(browser, 'ky-thanh-toan-dien-thoai', phone, loggedIn('thanh-toan/ky2')),
    await shoot(browser, 'ky-thanh-toan-tong-hop-may-tinh', desktop, loggedIn('thanh-toan/ky2/tong-hop')),
    await shoot(browser, 'ky-thanh-toan-tong-hop-dien-thoai', phone, loggedIn('thanh-toan/ky2/tong-hop')),
    await shoot(browser, 'ky-thanh-toan-ho-so-may-tinh', desktop, loggedIn('thanh-toan/ky2/ho-so')),
    await shoot(browser, 'ky-thanh-toan-ho-so-dien-thoai', phone, loggedIn('thanh-toan/ky2/ho-so')),
    await shoot(browser, 'ky-thanh-toan-ban-in-may-tinh', desktop, loggedIn('thanh-toan/ky2/ban-in')),
    await shoot(browser, 'ky-thanh-toan-ban-in-dien-thoai', phone, loggedIn('thanh-toan/ky2/ban-in')),
    // M5-3: dòng tiền.
    await shoot(browser, 'dong-tien-may-tinh', desktop, loggedIn('du-an/p1/dong-tien')),
    await shoot(browser, 'dong-tien-dien-thoai', phone, loggedIn('du-an/p1/dong-tien')),
    await shoot(browser, 'dong-tien-hoa-don-may-tinh', desktop, loggedIn('du-an/p1/dong-tien/hoa-don')),
    await shoot(browser, 'dong-tien-hoa-don-dien-thoai', phone, loggedIn('du-an/p1/dong-tien/hoa-don')),
    await shoot(browser, 'dong-tien-thu-chi-may-tinh', desktop, loggedIn('du-an/p1/dong-tien/thu-chi')),
    await shoot(browser, 'dong-tien-thu-chi-dien-thoai', phone, loggedIn('du-an/p1/dong-tien/thu-chi')),
    await shoot(browser, 'dong-tien-cong-no-may-tinh', desktop, loggedIn('du-an/p1/dong-tien/cong-no')),
    await shoot(browser, 'dong-tien-cong-no-dien-thoai', phone, loggedIn('du-an/p1/dong-tien/cong-no')),
    await shoot(browser, 'dong-tien-lien-danh-may-tinh', desktop, loggedIn('du-an/p1/dong-tien/lien-danh')),
    await shoot(browser, 'dong-tien-lien-danh-dien-thoai', phone, loggedIn('du-an/p1/dong-tien/lien-danh')),
    await shoot(browser, 'dong-tien-du-bao-may-tinh', desktop, loggedIn('du-an/p1/dong-tien/du-bao')),
    await shoot(browser, 'dong-tien-du-bao-dien-thoai', phone, loggedIn('du-an/p1/dong-tien/du-bao')),
    // M9-5: vật tư – kho.
    await shoot(browser, 'kho-ton-kho-may-tinh', desktop, loggedIn('du-an/p1/kho')),
    await shoot(browser, 'kho-ton-kho-dien-thoai', phone, loggedIn('du-an/p1/kho')),
    await shoot(browser, 'kho-nhap-xuat-may-tinh', desktop, loggedIn('du-an/p1/kho/phieu')),
    await shoot(browser, 'kho-nhap-theo-don-mua-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1/kho/phieu')(page);
      await page.getByText('Nhập kho theo đơn mua').click();
      await page.getByLabel('Đơn mua').selectOption('dm1');
    }),
    await shoot(browser, 'kho-phieu-xuat-may-tinh', desktop, loggedIn('phieu-kho/px1')),
    await shoot(browser, 'kho-phieu-xuat-dien-thoai', phone, loggedIn('phieu-kho/px1')),
    await shoot(browser, 'kho-de-xuat-may-tinh', desktop, loggedIn('du-an/p1/kho/de-xuat/dx2')),
    await shoot(browser, 'kho-de-xuat-dien-thoai', phone, loggedIn('du-an/p1/kho/de-xuat/dx2')),
    await shoot(browser, 'kho-dinh-muc-may-tinh', desktop, loggedIn('du-an/p1/kho/dinh-muc')),
    await shoot(browser, 'kho-dinh-muc-dien-thoai', phone, loggedIn('du-an/p1/kho/dinh-muc')),
    await shoot(browser, 'kho-don-mua-may-tinh', desktop, loggedIn('du-an/p1/kho/don-mua/dm2')),
    await shoot(browser, 'kho-don-mua-dien-thoai', phone, loggedIn('du-an/p1/kho/don-mua/dm2')),
    await shoot(browser, 'kho-doi-chieu-ba-chieu-may-tinh', desktop, loggedIn('du-an/p1/kho/hoa-don/hd1')),
    await shoot(browser, 'kho-doi-chieu-ba-chieu-dien-thoai', phone, loggedIn('du-an/p1/kho/hoa-don/hd1')),
    await shoot(browser, 'kho-cong-no-may-tinh', desktop, loggedIn('du-an/p1/kho/cong-no')),
    await shoot(browser, 'kho-cong-no-dien-thoai', phone, loggedIn('du-an/p1/kho/cong-no')),
    // M9-6: biểu mẫu lập đơn mua, nhập hóa đơn nhà cung cấp, ghi chi.
    await shoot(browser, 'kho-lap-don-mua-may-tinh', desktop, async (page) => {
      await loggedIn('du-an/p1/kho/don-mua')(page);
      await page.getByText('Lập đơn mua').click();
    }),
    await shoot(browser, 'kho-lap-don-mua-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1/kho/don-mua')(page);
      await page.getByText('Lập đơn mua').click();
    }),
    await shoot(browser, 'kho-nhap-hoa-don-may-tinh', desktop, async (page) => {
      await loggedIn('du-an/p1/kho/hoa-don')(page);
      await page.getByText('Nhập hóa đơn nhà cung cấp').click();
      await page.getByLabel('Đơn mua của hóa đơn').selectOption('dm1');
    }),
    await shoot(browser, 'kho-nhap-hoa-don-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1/kho/hoa-don')(page);
      await page.getByText('Nhập hóa đơn nhà cung cấp').click();
      await page.getByLabel('Đơn mua của hóa đơn').selectOption('dm1');
    }),
    await shoot(browser, 'kho-ghi-chi-may-tinh', desktop, async (page) => {
      await loggedIn('du-an/p1/kho/cong-no')(page);
      await page.getByText('Ghi chi tiền cho nhà cung cấp').click();
      await page.getByText('Ghi chi tiền cho nhà cung cấp').scrollIntoViewIfNeeded();
    }),
    // M9-7: nhập định mức, sổ kho, truy vết, vật tư cấp hộ, cấu hình mua hàng, sửa phiếu nháp, nhập không theo đơn mua.
    ...(await (async () => {
      const open = (hash, title, after) => async (page) => {
        await loggedIn(hash)(page);
        await page.getByText(title, { exact: true }).click();
        if (after) await after(page);
        await page.getByText(title, { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      };
      const ledger = open('du-an/p1/kho/phieu', 'Sổ kho theo vật tư', async (page) => {
        await page.getByLabel('Vật tư xem sổ').selectOption('xm');
        await page.getByRole('button', { name: 'Xem sổ kho' }).click();
        await page.getByRole('table', { name: /^Sổ kho/ }).waitFor();
      });
      const trace = async (page) => {
        await loggedIn('phieu-kho/px0')(page);
        await page.getByRole('button', { name: 'Truy vết về đơn mua, đề xuất' }).click();
        await page.getByRole('group', { name: /^Nguồn của Xi măng/ }).waitFor();
        await page.getByText('Truy vết nguồn gốc vật tư').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      };
      const supplied = open('du-an/p1/kho/phieu', 'Vật tư cấp hộ thầu phụ', async (page) => {
        await page.getByLabel('Hợp đồng giao thầu xem cấp hộ').selectOption('c2');
        await page.getByRole('table', { name: /^Vật tư cấp hộ/ }).waitFor();
      });
      return [
        await shoot(browser, 'kho-nhap-dinh-muc-may-tinh', desktop, open('du-an/p1/kho/dinh-muc', 'Nhập, sửa định mức vật tư')),
        await shoot(browser, 'kho-nhap-dinh-muc-dien-thoai', phone, open('du-an/p1/kho/dinh-muc', 'Nhập, sửa định mức vật tư')),
        await shoot(browser, 'kho-nguong-dinh-muc-dien-thoai', phone, open('du-an/p1/kho/dinh-muc', 'Ngưỡng cảnh báo vượt định mức của dự án')),
        await shoot(browser, 'kho-so-kho-may-tinh', desktop, ledger),
        await shoot(browser, 'kho-so-kho-dien-thoai', phone, ledger),
        await shoot(browser, 'kho-truy-vet-may-tinh', desktop, trace),
        await shoot(browser, 'kho-truy-vet-dien-thoai', phone, trace),
        await shoot(browser, 'kho-cap-ho-may-tinh', desktop, supplied),
        await shoot(browser, 'kho-cap-ho-dien-thoai', phone, supplied),
        await shoot(browser, 'kho-cau-hinh-mua-hang-may-tinh', desktop, open('du-an/p1/kho/don-mua', 'Cấu hình mua hàng: hạn mức duyệt, dung sai')),
        await shoot(browser, 'kho-cau-hinh-mua-hang-dien-thoai', phone, open('du-an/p1/kho/don-mua', 'Cấu hình mua hàng: hạn mức duyệt, dung sai')),
        await shoot(browser, 'kho-sua-phieu-nhap-dien-thoai', phone, open('phieu-kho/px1', 'Sửa phiếu nháp')),
        await shoot(browser, 'kho-nhap-khong-theo-don-dien-thoai', phone, open('du-an/p1/kho/phieu', 'Nhập kho không theo đơn mua')),
        await shoot(browser, 'kho-duyet-tung-dong-dien-thoai', phone, open('du-an/p1/kho/de-xuat/dx2', 'Duyệt theo số lượng từng dòng')),
        await shoot(browser, 'kho-cong-no-toan-cong-ty-may-tinh', desktop, open('du-an/p1/kho/cong-no', 'Công nợ nhà cung cấp toàn công ty', async (page) => {
          await page.getByRole('button', { name: 'Xem công nợ toàn công ty' }).click();
          await page.getByRole('table', { name: /^Công nợ nhà cung cấp toàn công ty/ }).waitFor();
        })),
      ];
    })()),
    // M9-8: form xuất kho và form đề xuất chọn dòng BOQ (để máy chủ đối chiếu định mức).
    ...(await (async () => {
      const issue = async (page) => {
        await loggedIn('du-an/p1/kho/phieu')(page);
        await page.getByText('Xuất kho', { exact: true }).click();
        await page.getByLabel('Ngày xuất kho').fill('2026-11-27');
        await page.getByLabel('Xuất cho').selectOption('TO_DOI');
        await page.getByLabel('Tổ đội').fill('Tổ bê tông giả lập');
        await page.getByLabel('Vật tư 1').selectOption('xm');
        await page.getByLabel('Số lượng 1').fill('4,5');
        await page.getByLabel('Dùng cho dòng BOQ 1').selectOption('k3');
        await page.getByText(/^Theo định mức:/).waitFor();
        await page.getByText('Xuất kho', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      };
      const requisition = async (page) => {
        await loggedIn('du-an/p1/kho/de-xuat')(page);
        await page.getByText('Lập đề xuất vật tư', { exact: true }).click();
        await page.getByLabel('Ngày đề xuất').fill('2026-11-27');
        await page.getByLabel('Vật tư 1').selectOption('xm');
        await page.getByLabel('Số lượng 1').fill('40');
        await page.getByLabel('Hạng mục 1').selectOption('w3');
        await page.getByLabel('Dùng cho dòng BOQ 1').selectOption('k3');
        await page.getByText(/^Theo định mức:/).waitFor();
        await page.getByText('Lập đề xuất vật tư', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
      };
      return [
        await shoot(browser, 'kho-xuat-chon-dong-boq-may-tinh', desktop, issue),
        await shoot(browser, 'kho-xuat-chon-dong-boq-dien-thoai', phone, issue),
        await shoot(browser, 'kho-de-xuat-chon-dong-boq-may-tinh', desktop, requisition),
        await shoot(browser, 'kho-de-xuat-chon-dong-boq-dien-thoai', phone, requisition),
      ];
    })()),
    // M10-2: đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường.
    await shoot(browser, 'de-trinh-may-tinh', desktop, loggedIn('du-an/p1/hien-truong/de-trinh')),
    await shoot(browser, 'de-trinh-dien-thoai', phone, loggedIn('du-an/p1/hien-truong/de-trinh')),
    await shoot(browser, 'de-trinh-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/hien-truong/de-trinh/dt1')),
    await shoot(browser, 'de-trinh-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/hien-truong/de-trinh/dt1')),
    await shoot(browser, 'hoi-dap-may-tinh', desktop, loggedIn('du-an/p1/hien-truong/hoi-dap')),
    await shoot(browser, 'hoi-dap-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/hien-truong/hoi-dap/h1')),
    await shoot(browser, 'hoi-dap-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/hien-truong/hoi-dap/h1')),
    await shoot(browser, 'ton-tai-may-tinh', desktop, loggedIn('du-an/p1/hien-truong/ton-tai')),
    await shoot(browser, 'ton-tai-dien-thoai', phone, loggedIn('du-an/p1/hien-truong/ton-tai')),
    await shoot(browser, 'ton-tai-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/hien-truong/ton-tai/t1')),
    await shoot(browser, 'ton-tai-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/hien-truong/ton-tai/t1')),
    await shoot(browser, 'ton-tai-mo-moi-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1/hien-truong/ton-tai')(page);
      await page.locator('summary', { hasText: 'Mở tồn tại' }).click();
      await page.locator('summary', { hasText: 'Mở tồn tại' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
    }),
    // M6-3: hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ.
    await shoot(browser, 'ho-so-hoan-thanh-may-tinh', desktop, loggedIn('du-an/p1/ho-so')),
    await shoot(browser, 'ho-so-hoan-thanh-dien-thoai', phone, loggedIn('du-an/p1/ho-so')),
    await shoot(browser, 'ho-so-hoan-thanh-muc-may-tinh', desktop, loggedIn('du-an/p1/ho-so/hoan-thanh/m-B.1')),
    await shoot(browser, 'ho-so-hoan-thanh-muc-dien-thoai', phone, loggedIn('du-an/p1/ho-so/hoan-thanh/m-B.1')),
    await shoot(browser, 'ho-so-vat-lieu-may-tinh', desktop, loggedIn('du-an/p1/ho-so/vat-lieu')),
    await shoot(browser, 'ho-so-vat-lieu-dien-thoai', phone, loggedIn('du-an/p1/ho-so/vat-lieu')),
    await shoot(browser, 'ho-so-vat-lieu-lo-may-tinh', desktop, loggedIn('du-an/p1/ho-so/vat-lieu/l1')),
    await shoot(browser, 'ho-so-vat-lieu-lo-dien-thoai', phone, loggedIn('du-an/p1/ho-so/vat-lieu/l1')),
    await shoot(browser, 'ban-ve-may-tinh', desktop, loggedIn('du-an/p1/ho-so/ban-ve')),
    await shoot(browser, 'ban-ve-dien-thoai', phone, loggedIn('du-an/p1/ho-so/ban-ve')),
    await shoot(browser, 'ban-ve-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/ho-so/ban-ve/bv1')),
    await shoot(browser, 'ban-ve-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/ho-so/ban-ve/bv1')),
    await shoot(browser, 'menu-dien-thoai', phone, async (page) => {
      await loggedIn('du-an')(page);
      await page.getByRole('button', { name: 'Thêm' }).click();
    }),
    // M7-3: bảo hiểm, thiết bị – kiểm định, bảo hành.
    await shoot(browser, 'bao-hiem-may-tinh', desktop, loggedIn('du-an/p1/bao-hiem-bao-hanh')),
    await shoot(browser, 'bao-hiem-dien-thoai', phone, loggedIn('du-an/p1/bao-hiem-bao-hanh')),
    await shoot(browser, 'bao-hiem-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/bao-hiem-bao-hanh/bao-hiem/bh2')),
    await shoot(browser, 'bao-hiem-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/bao-hiem-bao-hanh/bao-hiem/bh2')),
    await shoot(browser, 'thiet-bi-may-tinh', desktop, loggedIn('du-an/p1/bao-hiem-bao-hanh/thiet-bi')),
    await shoot(browser, 'thiet-bi-dien-thoai', phone, loggedIn('du-an/p1/bao-hiem-bao-hanh/thiet-bi')),
    await shoot(browser, 'thiet-bi-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/bao-hiem-bao-hanh/thiet-bi/tb1')),
    await shoot(browser, 'thiet-bi-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/bao-hiem-bao-hanh/thiet-bi/tb1')),
    await shoot(browser, 'bao-hanh-may-tinh', desktop, loggedIn('du-an/p1/bao-hiem-bao-hanh/bao-hanh')),
    await shoot(browser, 'bao-hanh-dien-thoai', phone, loggedIn('du-an/p1/bao-hiem-bao-hanh/bao-hanh')),
    await shoot(browser, 'bao-hanh-chi-tiet-may-tinh', desktop, loggedIn('du-an/p1/bao-hiem-bao-hanh/bao-hanh/w1')),
    await shoot(browser, 'bao-hanh-chi-tiet-dien-thoai', phone, loggedIn('du-an/p1/bao-hiem-bao-hanh/bao-hanh/w1')),
    // M8-5: quản trị — người dùng, tài khoản ngoài (kèm phần việc mở thêm theo dự án), nhật ký truy cập.
    await shoot(browser, 'quan-tri-nguoi-dung-may-tinh', desktop, loggedIn('quan-tri')),
    await shoot(browser, 'quan-tri-nguoi-dung-dien-thoai', phone, loggedIn('quan-tri')),
    await shoot(browser, 'quan-tri-gan-vai-tro-dien-thoai', phone, async (page) => {
      await loggedIn('quan-tri')(page);
      await page.getByRole('button', { name: 'Gán vai trò cho giamdoc.gl' }).click();
    }),
    await shoot(browser, 'quan-tri-tai-khoan-ngoai-may-tinh', desktop, async (page) => {
      await loggedIn('quan-tri/tai-khoan-ngoai')(page);
      await page.getByLabel('Dự án cần đặt').selectOption('p1');
    }),
    await shoot(browser, 'quan-tri-tai-khoan-ngoai-dien-thoai', phone, async (page) => {
      await loggedIn('quan-tri/tai-khoan-ngoai')(page);
      await page.getByText('Mời tài khoản ngoài').first().click();
    }),
    await shoot(browser, 'quan-tri-nhat-ky-truy-cap-may-tinh', desktop, loggedIn('quan-tri/nhat-ky-truy-cap')),
    await shoot(browser, 'quan-tri-nhat-ky-truy-cap-dien-thoai', phone, loggedIn('quan-tri/nhat-ky-truy-cap')),
    // M8-9: quản trị — dữ liệu cá nhân (bảng kê, hộp hỏi lại trước khi xóa, kết quả đã xóa – giữ lại) và AI (sổ đăng ký, theo dự án).
    await shoot(browser, 'quan-tri-du-lieu-ca-nhan-may-tinh', desktop, loggedIn('quan-tri/du-lieu-ca-nhan')),
    await shoot(browser, 'quan-tri-du-lieu-ca-nhan-dien-thoai', phone, loggedIn('quan-tri/du-lieu-ca-nhan')),
    await shoot(browser, 'quan-tri-xoa-du-lieu-hoi-lai-dien-thoai', phone, async (page) => {
      await loggedIn('quan-tri/du-lieu-ca-nhan')(page);
      await page.getByLabel('Chủ thể dữ liệu').selectOption('aaaaaaaa-0000-4000-8000-000000000001');
      await page.getByLabel('Căn cứ').fill('Thư yêu cầu giả lập số 03/YC-GL ngày 27/11/2026');
      await page.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' }).click();
    }),
    await shoot(browser, 'quan-tri-xoa-du-lieu-ket-qua-may-tinh', desktop, async (page) => {
      await loggedIn('quan-tri/du-lieu-ca-nhan')(page);
      await page.getByLabel('Chủ thể dữ liệu').selectOption('aaaaaaaa-0000-4000-8000-000000000001');
      await page.getByLabel('Căn cứ').fill('Thư yêu cầu giả lập số 03/YC-GL ngày 27/11/2026');
      await page.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' }).click();
      await page.getByRole('button', { name: 'Xóa dữ liệu cá nhân', exact: true }).click();
      await page.getByRole('heading', { name: 'Kết quả xử lý xóa' }).waitFor();
    }),
    await shoot(browser, 'quan-tri-ai-may-tinh', desktop, async (page) => {
      await loggedIn('quan-tri/ai')(page);
      await page.getByLabel('Dự án cần xem').selectOption('p1');
    }),
    await shoot(browser, 'quan-tri-ai-dien-thoai', phone, async (page) => {
      await loggedIn('quan-tri/ai')(page);
      await page.getByLabel('Dự án cần xem').selectOption('p1');
    }),
    await shoot(browser, 'quan-tri-ai-ghi-rui-ro-dien-thoai', phone, async (page) => {
      await loggedIn('quan-tri/ai')(page);
      await page.getByRole('button', { name: /Ghi mức rủi ro và người giám sát/ }).click();
    }),
    // M8-7: các trang rút gọn của tài khoản ngoài (thầu phụ giả lập) và trang tài khoản.
    await shoot(browser, 'ngoai-du-an-may-tinh', desktop, loggedInExternal('du-an/p1')),
    await shoot(browser, 'ngoai-du-an-dien-thoai', phone, loggedInExternal('du-an/p1')),
    await shoot(browser, 'ngoai-hop-dong-may-tinh', desktop, loggedInExternal('hop-dong/tp1')),
    await shoot(browser, 'ngoai-hop-dong-dien-thoai', phone, loggedInExternal('hop-dong/tp1')),
    await shoot(browser, 'ngoai-ky-thanh-toan-may-tinh', desktop, async (page) => {
      await loggedInExternal('hop-dong/tp1/thanh-toan')(page);
      await page.getByRole('button', { name: 'Xem kỳ 2' }).click();
    }),
    await shoot(browser, 'ngoai-ky-thanh-toan-dien-thoai', phone, async (page) => {
      await loggedInExternal('hop-dong/tp1/thanh-toan')(page);
      await page.getByRole('button', { name: 'Xem kỳ 2' }).click();
    }),
    await shoot(browser, 'ngoai-cap-ho-may-tinh', desktop, loggedInExternal('hop-dong/tp1/cap-ho')),
    await shoot(browser, 'ngoai-cap-ho-dien-thoai', phone, loggedInExternal('hop-dong/tp1/cap-ho')),
    // M8-8: bên giám sát (tư vấn giám sát giả lập) — nhật ký, nghiệm thu, đề trình; lối sang trang tài khoản trên điện thoại.
    await shoot(browser, 'ngoai-giam-sat-nhat-ky-may-tinh', desktop, loggedInSupervisor('du-an/p1/nhat-ky')),
    await shoot(browser, 'ngoai-giam-sat-nhat-ky-dien-thoai', phone, loggedInSupervisor('du-an/p1/nhat-ky')),
    await shoot(browser, 'ngoai-giam-sat-nhat-ky-chi-tiet-may-tinh', desktop, loggedInSupervisor('nhat-ky/d1')),
    await shoot(browser, 'ngoai-giam-sat-nhat-ky-chi-tiet-dien-thoai', phone, loggedInSupervisor('nhat-ky/d1')),
    await shoot(browser, 'ngoai-giam-sat-nghiem-thu-may-tinh', desktop, loggedInSupervisor('du-an/p1/nghiem-thu')),
    await shoot(browser, 'ngoai-giam-sat-nghiem-thu-dien-thoai', phone, loggedInSupervisor('du-an/p1/nghiem-thu')),
    await shoot(browser, 'ngoai-giam-sat-ky-nghiem-thu-may-tinh', desktop, loggedInSupervisor('nghiem-thu/r1')),
    await shoot(browser, 'ngoai-giam-sat-ky-nghiem-thu-dien-thoai', phone, loggedInSupervisor('nghiem-thu/r1')),
    await shoot(browser, 'ngoai-giam-sat-de-trinh-may-tinh', desktop, loggedInSupervisor('du-an/p1/hien-truong/de-trinh/dt1')),
    await shoot(browser, 'ngoai-giam-sat-de-trinh-dien-thoai', phone, loggedInSupervisor('du-an/p1/hien-truong/de-trinh/dt1')),
    await shoot(browser, 'ngoai-menu-tai-khoan-dien-thoai', phone, async (page) => {
      await loggedInSupervisor('du-an/p1/nhat-ky')(page);
      await page.getByRole('button', { name: 'Thêm' }).click();
    }),
    // M11-5: thay đổi hợp đồng — sổ của dự án, chi tiết (các thẻ, ba loại), thẻ Thay đổi của hợp đồng, form lập nhanh trên điện thoại.
    await shoot(browser, 'thay-doi-may-tinh', desktop, loggedIn('du-an/p1/thay-doi')),
    await shoot(browser, 'thay-doi-dien-thoai', phone, loggedIn('du-an/p1/thay-doi')),
    await shoot(browser, 'thay-doi-chi-tiet-may-tinh', desktop, loggedIn('thay-doi/td1')),
    await shoot(browser, 'thay-doi-chi-tiet-dien-thoai', phone, loggedIn('thay-doi/td1')),
    await shoot(browser, 'thay-doi-dong-may-tinh', desktop, loggedIn('thay-doi/td1/dong')),
    await shoot(browser, 'thay-doi-dong-dien-thoai', phone, loggedIn('thay-doi/td1/dong')),
    await shoot(browser, 'thay-doi-duyet-may-tinh', desktop, loggedIn('thay-doi/td2/duyet')),
    await shoot(browser, 'thay-doi-duyet-dien-thoai', phone, loggedIn('thay-doi/td2/duyet')),
    await shoot(browser, 'thay-doi-tep-dien-thoai', phone, loggedIn('thay-doi/td1/tep')),
    await shoot(browser, 'thay-doi-lich-su-dien-thoai', phone, loggedIn('thay-doi/td1/lich-su')),
    await shoot(browser, 'thay-doi-gia-han-dien-thoai', phone, loggedIn('thay-doi/td4/dong')),
    await shoot(browser, 'thay-doi-dieu-chinh-gia-may-tinh', desktop, loggedIn('thay-doi/td5/dong')),
    await shoot(browser, 'thay-doi-dieu-chinh-gia-dien-thoai', phone, loggedIn('thay-doi/td5/dong')),
    await shoot(browser, 'hop-dong-moc-may-tinh', desktop, loggedIn('hop-dong/c1/moc')),
    await shoot(browser, 'hop-dong-moc-dien-thoai', phone, loggedIn('hop-dong/c1/moc')),
    await shoot(browser, 'hop-dong-thay-doi-may-tinh', desktop, loggedIn('hop-dong/c1/thay-doi')),
    await shoot(browser, 'hop-dong-thay-doi-dien-thoai', phone, loggedIn('hop-dong/c1/thay-doi')),
    await shoot(browser, 'lap-thay-doi-may-tinh', desktop, loggedIn('du-an/p1/thay-doi/lap')),
    await shoot(browser, 'lap-thay-doi-dien-thoai', phone, loggedIn('du-an/p1/thay-doi/lap/RFI/h1')),
    // M12-4: tiến độ — cây công việc và Gantt (máy tính), danh sách cây (điện thoại), chi tiết công việc, nhập tệp, chụp baseline.
    await shoot(browser, 'tien-do-may-tinh', desktop, loggedIn('du-an/p1/tien-do')),
    await shoot(browser, 'tien-do-dien-thoai', phone, loggedIn('du-an/p1/tien-do')),
    await shoot(browser, 'tien-do-gantt-ngay-may-tinh', desktop, async (page) => {
      await loggedIn('du-an/p1/tien-do')(page);
      await page.getByLabel('Tỷ lệ Gantt').selectOption('ngay');
    }),
    await shoot(browser, 'tien-do-gantt-thang-may-tinh', desktop, async (page) => {
      await loggedIn('du-an/p1/tien-do')(page);
      await page.getByLabel('Tỷ lệ Gantt').selectOption('thang');
    }),
    await shoot(browser, 'tien-do-cong-viec-may-tinh', desktop, loggedIn('du-an/p1/tien-do/td-s1/viec/t4')),
    await shoot(browser, 'tien-do-cong-viec-dien-thoai', phone, loggedIn('du-an/p1/tien-do/td-s1/viec/t4')),
    await shoot(browser, 'tien-do-cong-viec-nhap-tay-may-tinh', desktop, loggedIn('du-an/p1/tien-do/viec/t5')),
    await shoot(browser, 'tien-do-cong-viec-nhap-tay-dien-thoai', phone, loggedIn('du-an/p1/tien-do/viec/t5')),
    await shoot(browser, 'tien-do-chup-baseline-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1/tien-do')(page);
      await page.getByRole('button', { name: 'Chụp baseline' }).click();
    }),
    // M12-4b: sửa tay — thêm công việc, sửa phụ thuộc và dòng khối lượng, ngày nghỉ của dự án và quản lý bản tiến độ.
    await shoot(browser, 'tien-do-them-cong-viec-may-tinh', desktop, tdoAddTask),
    await shoot(browser, 'tien-do-them-cong-viec-dien-thoai', phone, tdoAddTask),
    await shoot(browser, 'tien-do-sua-phu-thuoc-khoi-luong-may-tinh', desktop, tdoEditTask),
    await shoot(browser, 'tien-do-sua-phu-thuoc-khoi-luong-dien-thoai', phone, tdoEditTask),
    await shoot(browser, 'tien-do-ngay-nghi-quan-ly-may-tinh', desktop, tdoManage),
    await shoot(browser, 'tien-do-ngay-nghi-quan-ly-dien-thoai', phone, tdoManage),
    await shoot(browser, 'tien-do-nhap-tep-may-tinh', desktop, tdoImport),
    await shoot(browser, 'tien-do-nhap-tep-dien-thoai', phone, tdoImport),
    await shoot(browser, 'tai-khoan-may-tinh', desktop, loggedIn('tai-khoan')),
    await shoot(browser, 'tai-khoan-dien-thoai', phone, loggedIn('tai-khoan')),
    // M13-3: chấm công — danh sách và duyệt nhiều thẻ, lập thẻ trên điện thoại, chi tiết thẻ, bảng công tháng.
    await shoot(browser, 'cham-cong-may-tinh', desktop, loggedIn('du-an/p1/cham-cong')),
    await shoot(browser, 'cham-cong-dien-thoai', phone, loggedIn('du-an/p1/cham-cong')),
    await shoot(browser, 'cham-cong-lap-the-dien-thoai', phone, ccCreate),
    await shoot(browser, 'cham-cong-lap-the-may-tinh', desktop, ccCreate),
    await shoot(browser, 'cham-cong-chi-tiet-dien-thoai', phone, loggedIn('cham-cong/cc1')),
    await shoot(browser, 'cham-cong-chi-tiet-may-tinh', desktop, loggedIn('cham-cong/cc1')),
    await shoot(browser, 'bang-cong-thang-may-tinh', desktop, ccMonthTab('bang-cong')),
    await shoot(browser, 'bang-cong-thang-dien-thoai', phone, ccMonthTab('bang-cong')),
    await shoot(browser, 'bang-cong-theo-cong-viec-may-tinh', desktop, ccMonthTab('theo-cong-viec')),
    // M13-4b: khối Máy trên thẻ chấm công (cuộn tới khối Máy).
    await shoot(browser, 'cham-cong-khoi-may-dien-thoai', phone, async (page) => {
      await ccCreate(page);
      await page.getByRole('group', { name: 'Máy 1' }).scrollIntoViewIfNeeded();
    }),
    // docs/72: đèn sẵn sàng kiểm tra.
    await shoot(browser, 'ho-so-thong-minh-may-tinh', desktop, loggedIn('du-an/p1/ho-so-thong-minh')),
    await shoot(browser, 'ho-so-thong-minh-dien-thoai', phone, loggedIn('du-an/p1/ho-so-thong-minh')),
  ];
  await browser.close();
  if (results.some((o) => o > 0)) {
    console.error('Có trang bị tràn ngang.');
    process.exit(1);
  }
})();

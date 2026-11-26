// Sinh tệp dữ liệu giả lập M1 (docs/40 mục 7): node data/gia-lap/tao-du-lieu-m1.mjs
// Kết quả cố định (không ngẫu nhiên), ghi vào data/gia-lap/m1-du-an-cau-duong.json.
// Mọi tên người, công ty, ngân hàng, số liệu đều là GIẢ. Không có số căn cước, tài khoản, điện thoại.
// Mã số thuế giả bắt đầu bằng "00" (không có mã tỉnh 00) nên không trùng doanh nghiệp thật.
import { writeFileSync } from 'node:fs';

const km = (m) => `Km${Math.floor(m / 1000)}+${String(m % 1000).padStart(3, '0')}`;

// Hai cầu, mỗi cầu có mố M1, M2 và các trụ; lý trình theo tim trụ.
const bridges = [
  { ma: 'CAU-1', ten: 'Cầu Sông Giả 1', tu: 1200, den: 1480, tru: ['T1', 'T2', 'T3', 'T4', 'T5'] },
  { ma: 'CAU-2', ten: 'Cầu Kênh Giả 2', tu: 3100, den: 3220, tru: ['T1', 'T2', 'T3'] },
];

const wbs = [];
const boq = [];
for (const b of bridges) {
  wbs.push({ ma: b.ma, ten: b.ten, loai: 'CAU', lyTrinhTu: km(b.tu), lyTrinhDen: km(b.den) });
  const step = Math.floor((b.den - b.tu) / (b.tru.length + 1));
  const supports = [
    { ma: 'M1', ten: 'Mố M1', loai: 'MO', m: b.tu },
    ...b.tru.map((t, i) => ({ ma: t, ten: `Trụ ${t}`, loai: 'TRU', m: b.tu + step * (i + 1) })),
    { ma: 'M2', ten: 'Mố M2', loai: 'MO', m: b.den },
  ];
  for (const s of supports) {
    wbs.push({ cha: b.ma, ma: s.ma, ten: s.ten, loai: s.loai, lyTrinhTu: km(s.m) });
    const where = `${s.ten} ${b.ten} (${km(s.m)})`;
    if (s.loai === 'TRU') {
      boq.push(
        { phan: 'P1', hangMuc: [b.ma, s.ma], maHieu: 'AC.32222', noiDung: `Cọc khoan nhồi D1200 — ${where}`, donVi: 'm', khoiLuong: '240', donGia: '9850000' },
        { phan: 'P1', hangMuc: [b.ma, s.ma], maHieu: 'AF.22264', noiDung: `Bê tông thân trụ C30 — ${where}`, donVi: 'm3', khoiLuong: '86.45', donGia: '2310000' },
        { phan: 'P1', hangMuc: [b.ma, s.ma], maHieu: 'AF.67120', noiDung: `Cốt thép thân trụ D>18 — ${where}`, donVi: 'tấn', khoiLuong: '14.725', donGia: '26450000' },
      );
    } else {
      boq.push(
        { phan: 'P1', hangMuc: [b.ma, s.ma], maHieu: 'AF.21264', noiDung: `Bê tông mố C30 — ${where}`, donVi: 'm3', khoiLuong: '152.3', donGia: '2290000' },
        { phan: 'P1', hangMuc: [b.ma, s.ma], maHieu: 'AF.67110', noiDung: `Cốt thép mố D≤18 — ${where}`, donVi: 'tấn', khoiLuong: '21.84', donGia: '25980000' },
      );
    }
  }
}

// Đường dẫn: 6 đoạn × 3 công việc = 18 dòng (phần đơn giá điều chỉnh).
wbs.push({ ma: 'DUONG', ten: 'Đường dẫn hai đầu cầu', loai: 'DUONG', lyTrinhTu: km(0), lyTrinhDen: km(3000) });
const segments = [0, 500, 1000, 1500, 2000, 2500];
for (const [i, from] of segments.entries()) {
  const code = `D${i + 1}`;
  const range = `${km(from)} – ${km(from + 500)}`;
  wbs.push({ cha: 'DUONG', ma: code, ten: `Đoạn ${range}`, loai: 'DOAN_TUYEN', lyTrinhTu: km(from), lyTrinhDen: km(from + 500) });
  boq.push(
    { phan: 'P2', hangMuc: ['DUONG', code], maHieu: 'AB.65130', noiDung: `Đắp nền đường K95 — ${range}`, donVi: 'm3', khoiLuong: '6250.5', donGia: '128500' },
    { phan: 'P2', hangMuc: ['DUONG', code], maHieu: 'AD.11222', noiDung: `Móng cấp phối đá dăm loại I — ${range}`, donVi: 'm3', khoiLuong: '1125.75', donGia: '462300' },
    { phan: 'P2', hangMuc: ['DUONG', code], maHieu: 'AD.23224', noiDung: `Bê tông nhựa chặt 12,5 dày 7cm — ${range}`, donVi: 'm2', khoiLuong: '6000', donGia: '215400' },
  );
}

const data = {
  ghiChu: 'Dữ liệu GIẢ LẬP cho M1 (docs/40 mục 7). Tên người, công ty, ngân hàng, số liệu đều là giả.',
  nguoiDung: [
    { tenDangNhap: 'quantri.gialap', hoTen: 'Quản trị giả lập', vaiTro: 'QUAN_TRI', toanCongTy: true },
    { tenDangNhap: 'bgd.gialap', hoTen: 'Ban giám đốc giả lập', vaiTro: 'BAN_GIAM_DOC', toanCongTy: true },
    { tenDangNhap: 'ktt.gialap', hoTen: 'Kế toán trưởng giả lập', vaiTro: 'KE_TOAN_TRUONG', toanCongTy: true },
    { tenDangNhap: 'phapche.gialap', hoTen: 'Pháp chế giả lập', vaiTro: 'PHAP_CHE', toanCongTy: true },
    { tenDangNhap: 'hopdong.gialap', hoTen: 'Phòng hợp đồng giả lập', vaiTro: 'PHONG_HOP_DONG' },
    { tenDangNhap: 'gdda.gialap', hoTen: 'Giám đốc dự án giả lập', vaiTro: 'GIAM_DOC_DU_AN' },
    { tenDangNhap: 'ketoan.gialap', hoTen: 'Kế toán giả lập', vaiTro: 'KE_TOAN' },
    { tenDangNhap: 'cht.gialap', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: 'CHI_HUY_TRUONG' },
  ],
  doiTac: [
    { khoa: 'chuDauTu', ma: 'GL-BQLDA', ten: 'Ban QLDA Giao thông Giả lập', maSoThue: '0000000001', vaiTro: ['CHU_DAU_TU'] },
    { khoa: 'tuVan', ma: 'GL-TVGS', ten: 'Công ty Tư vấn Giám sát Giả lập Omega', maSoThue: '0000000002', vaiTro: ['TU_VAN'] },
    { khoa: 'dungDau', ma: 'GL-GAMMA', ten: 'Tổng công ty Xây dựng Giả lập Gamma', maSoThue: '0000000003', vaiTro: ['THANH_VIEN_LIEN_DANH'] },
    { khoa: 'xl368', ma: 'GL-XL368', ten: 'Công ty CP Xây lắp 368 (giả lập)', maSoThue: '0000000368', vaiTro: ['THANH_VIEN_LIEN_DANH'], laPhapNhan368: true },
    { khoa: 'thauPhu1', ma: 'GL-BETA', ten: 'Công ty Cọc khoan nhồi Giả lập Beta', maSoThue: '0000000004', vaiTro: ['THAU_PHU'] },
    { khoa: 'thauPhu2', ma: 'GL-DELTA', ten: 'Công ty Kết cấu thép Giả lập Delta', maSoThue: '0000000005', vaiTro: ['THAU_PHU', 'NHA_CUNG_CAP'] },
    { khoa: 'nganHang1', ma: 'GL-NH-KAPPA', ten: 'Ngân hàng Giả lập Kappa', maSoThue: '0000000006', vaiTro: ['NGAN_HANG'] },
    { khoa: 'nganHang2', ma: 'GL-NH-SIGMA', ten: 'Ngân hàng Giả lập Sigma', maSoThue: '0000000007', vaiTro: ['NGAN_HANG'] },
  ],
  hanMucNganHang: [
    { nganHang: 'nganHang1', hanMuc: '60000000000' },
    { nganHang: 'nganHang2', hanMuc: '10000000000' },
  ],
  duAn: {
    ma: 'GL-CAU-01',
    ten: 'Dự án cầu và đường dẫn Sông Giả (giả lập)',
    diaDiem: 'Hà Nội (giả lập)',
    loaiCongTrinh: 'GIAO_THONG',
    capCongTrinh: 'II',
    nguonVon: 'DAU_TU_CONG',
    chuDauTu: 'chuDauTu',
    tuVanGiamSat: 'tuVan',
    ngayQuyetDinhDauTu: '2025-12-15',
  },
  goiThau: {
    ma: 'XL-01',
    ten: 'Gói thầu XL-01: thi công cầu và đường dẫn',
    hinhThucLuaChonNhaThau: 'Đấu thầu rộng rãi trong nước',
    ngayPheDuyetHsmt: '2026-04-15',
    ngayPhatHanhHsmt: '2026-05-05',
    ngayDongThau: '2026-06-20',
  },
  hangMuc: wbs,
  hopDongNhanThau: {
    so: '01/2026/HĐXD-GL',
    tieuDe: 'Hợp đồng thi công gói XL-01 (liên danh Gamma – 368)',
    ngayKy: '2026-08-01',
    ngayHieuLuc: '2026-08-01',
    benGiao: 'chuDauTu',
    benNhan: 'dungDau',
    giaTri: '100000000000',
    thueGtgtPhanVan: 800,
    thoiHanNgay: 540,
    dieuKhoanThanhToan: 'Thanh toán theo kỳ hàng tháng; giữ lại 5% mỗi kỳ, tối đa 3% giá hợp đồng (giả lập).',
    phan: [
      { ma: 'P1', ten: 'Phần cầu (trọn gói)', loaiGia: 'TRON_GOI' },
      { ma: 'P2', ten: 'Phần đường dẫn (đơn giá điều chỉnh)', loaiGia: 'DON_GIA_DIEU_CHINH' },
    ],
    boq,
    lienDanh: [
      { doiTac: 'dungDau', vaiTro: 'DUNG_DAU', giaTri: '60000000000', dauMoiNhanTien: 'Phòng Tài chính Gamma (giả lập)', phamVi: 'P2' },
      { doiTac: 'xl368', vaiTro: 'THANH_VIEN', giaTri: '40000000000', dauMoiNhanTien: 'Phòng Tài chính – Kế toán 368 (giả lập)', phamVi: 'P1' },
    ],
    tienGiuLai: { tyLePhanVan: 500, tranTyLePhanVan: 300, loaiHoanTra: 'KHI_NOP_BAO_LANH_BAO_HANH', dieuKienHoanTra: 'Hoàn trả khi nộp bảo lãnh bảo hành thay thế và có biên bản bàn giao (giả lập).' },
  },
  hopDongGiaoThau: [
    {
      so: '01/2026/HĐTP-GL',
      tieuDe: 'Giao thầu cọc khoan nhồi Cầu Sông Giả 1',
      ngayKy: '2026-08-20',
      benNhan: 'thauPhu1',
      giaTri: '9500000000',
      phan: [{ ma: 'P1', ten: 'Cọc khoan nhồi', loaiGia: 'DON_GIA_CO_DINH' }],
      // Giao 200/240 m mỗi trụ của Cầu Sông Giả 1 (không vượt khối lượng của 368).
      dong: { maHieu: 'AC.32222', cau: 'Cầu Sông Giả 1', khoiLuong: '200', donGia: '8900000' },
    },
    {
      so: '02/2026/HĐTP-GL',
      tieuDe: 'Giao thầu cốt thép thân trụ Cầu Kênh Giả 2',
      ngayKy: '2026-09-05',
      benNhan: 'thauPhu2',
      giaTri: '1050000000',
      phan: [{ ma: 'P1', ten: 'Gia công lắp dựng cốt thép', loaiGia: 'DON_GIA_CO_DINH' }],
      dong: { maHieu: 'AF.67120', cau: 'Cầu Kênh Giả 2', khoiLuong: '14.725', donGia: '23500000' },
    },
  ],
  tamUng: {
    giaTri: '15000000000',
    cachThuHoi: 'THEO_TY_LE',
    tyLeThuHoiPhanVan: 2000,
    batDauThuHoiPhanVan: 0,
    ketThucThuHoiPhanVan: 8000,
    lanCap: [{ ngay: '2026-08-15', soTien: '15000000000', chungTu: 'UNC giả lập số 001/2026' }],
  },
  // Ngày dạng "HOM_NAY+n" tính theo ngày nạp dữ liệu, để luôn có một bảo lãnh còn 10 ngày hết hạn.
  baoLanh: [
    { loai: 'DU_THAU', nganHang: 'nganHang1', soThu: 'GL-BL-DT-001', benNhan: 'chuDauTu', giaTri: '1000000000', ngayPhatHanh: '2026-06-10', ngayHetHan: '2026-09-30', thuHoi: { ngay: '2026-08-05', vanBan: 'Văn bản giải tỏa giả lập số 01/CV' } },
    { loai: 'THUC_HIEN_HD', nganHang: 'nganHang1', soThu: 'GL-BL-TH-002', benNhan: 'chuDauTu', giaTri: '10000000000', ngayPhatHanh: '2026-08-01', ngayHetHan: 'HOM_NAY+10', ganHopDong: true },
    { loai: 'TAM_UNG', nganHang: 'nganHang1', soThu: 'GL-BL-TU-003', benNhan: 'chuDauTu', giaTri: '15000000000', ngayPhatHanh: '2026-08-10', ngayHetHan: 'HOM_NAY+300', ganHopDong: true, ganTamUng: true },
    { loai: 'THUC_HIEN_HD', nganHang: 'nganHang2', soThu: 'GL-BL-TH-004', benNhan: 'xl368', giaTri: '950000000', ngayPhatHanh: '2026-08-20', ngayHetHan: 'HOM_NAY+200', ghiChu: 'Bảo lãnh thực hiện hợp đồng của thầu phụ Beta cho 368' },
  ],
  nhanSu: [
    { hoTen: 'Nguyễn Văn Giả', vaiTro: 'CHI_HUY_TRUONG', quyetDinhGiao: 'QĐ giả lập số 15/QĐ-368', trinhDo: 'DAI_HOC', chuyenNganh: 'Cầu đường', soThangKinhNghiem: 108, hangChungChi: 'II', linhVucChungChi: 'Chỉ huy trưởng công trình giao thông', hanChungChi: '2028-03-31', hangYeuCau: 'II', nguoiTrongHoSoDuThau: 'Nguyễn Văn Giả', congTrinhDaLam: [{ ten: 'Cầu giả lập A', loai: 'Cầu', cap: 'II', vaiTro: 'Chỉ huy trưởng' }] },
    { hoTen: 'Trần Thị Mẫu', vaiTro: 'PHU_TRACH_AN_TOAN', trinhDo: 'DAI_HOC', soThangKinhNghiem: 60 },
  ],
};

const url = new URL('./m1-du-an-cau-duong.json', import.meta.url);
writeFileSync(url, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Đã ghi ${url.pathname}: ${boq.length} dòng BOQ, ${wbs.length} hạng mục.`);

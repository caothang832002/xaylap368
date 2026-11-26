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
const me = { id: 'u1', tenDangNhap: 'chihuy', hoTen: 'Nguyễn Văn Giả Lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'DONG_TIEN_XEM', 'DONG_TIEN_SUA', 'NGHIA_VU_HOA_DON_MIEN', 'LIEN_DANH_PHAN_BO_DUYET', 'DU_AN_SUA', 'HOP_DONG_SUA', 'BAO_LANH_SUA', 'NHAN_SU_SUA', 'NGUOI_DUNG_QUAN_LY', 'NHAT_KY_LAP', 'NHAT_KY_XAC_NHAN', 'LENH_DUNG_SUA', 'NGHIEM_THU_LAP', 'NGHIEM_THU_KY', 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', 'NGHIEM_THU_CAU_HINH_SUA', 'THANH_TOAN_LAP', 'TAM_UNG_SUA'] }], quyenCapRieng: [] };
const reminders = { ngay: '2026-11-27', mocNgay: [30, 15, 7], nhatKyChoXacNhanNgay: 2, muc: [
  { loai: 'BAO_LANH', id: 'b1', moTa: 'Bảo lãnh thực hiện hợp đồng HĐ-GL-01 (ngân hàng giả lập)', hetHan: '2026-12-06', muc: { kind: 'MOC', moc: 15, daysLeft: 9 } },
  { loai: 'CHUNG_CHI', id: 'c1', moTa: 'Chứng chỉ hành nghề của chỉ huy trưởng giả lập', hetHan: '2026-11-20', muc: { kind: 'QUA_HAN', daysLeft: -7 } },
  { loai: 'NHAT_KY', id: 'n1', moTa: 'Nhật ký ngày 24/11 chờ xác nhận', hetHan: '2026-11-26', muc: { kind: 'QUA_HAN', daysLeft: -1 } },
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

async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/suc-khoe') return json({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' });
    if (url.pathname === '/api/dang-nhap') return json({ token: 'gia-lap' });
    if (url.pathname === '/api/toi') return json(me);
    if (url.pathname === '/api/du-an') return json(projects);
    if (url.pathname === '/api/nhac-han') return json(reminders);
    if (url.pathname === '/api/du-an/p1') return json({ ...projects[0], investmentDecisionDate: '2026-03-01', pmu: { name: 'Ban quản lý dự án giả lập' }, supervisor: { name: 'Tư vấn giám sát giả lập' }, bidPackages: [{ id: 'g1', code: 'XL-02', name: 'Xây lắp cầu chính và đường dẫn (giả lập)', hsmtIssuedDate: '2026-05-10', bidClosingDate: '2026-06-15' }] });
    if (url.pathname === '/api/du-an/p1/hop-dong') return json(contracts);
    if (url.pathname === '/api/du-an/p1/nhan-su') return json(people);
    if (url.pathname === '/api/du-an/p1/bao-cao/gia-tri') return json({ tongGiaTri368: '40000000000' });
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
    if (url.pathname === '/api/du-an/p1/hang-muc') return json(wbs);
    if (url.pathname === '/api/du-an/p1/nhat-ky/mau') return json({ truongBatBuoc: ['thoiTiet', 'congViec'], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [{ ma: 'thoiTiet', ten: 'Thời tiết (ít nhất một buổi)' }, { ma: 'congViec', ten: 'Ít nhất một dòng công việc' }] });
    if (url.pathname === '/api/du-an/p1/nhat-ky') return json(diaryRows);
    if (url.pathname === '/api/nhat-ky/d1') return json(diary);
    if (url.pathname === '/api/tep') return json([]);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/bien-ban') return json(acceptanceRows);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/yeu-cau') return json([]);
    if (url.pathname === '/api/du-an/p1/nghiem-thu/cau-hinh') return json(acceptanceSetting);
    if (url.pathname === '/api/nghiem-thu/bien-ban/r1') return json(acceptanceRecord);
    if (url.pathname === '/api/hop-dong/c1/nghiem-thu/goi-y') return json({ denNgay: '2026-11-27', phienBan: { number: 'HĐ-GL-01' }, dong: [] });
    return json({ message: 'Không tìm thấy dữ liệu.' }, 404);
  });
}

async function shoot(browser, name, viewport, prepare) {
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
  await page.addInitScript(() => localStorage.setItem('xaylap368.token', 'gia-lap'));
  await page.goto(`${BASE}/#/${hash}`);
};

(async () => {
  const browser = await chromium.launch();
  const desktop = { width: 1280, height: 800 };
  const phone = { width: 390, height: 844 };
  const results = [
    await shoot(browser, 'dang-nhap-may-tinh', desktop, (page) => page.goto(BASE)),
    await shoot(browser, 'dang-nhap-dien-thoai', phone, (page) => page.goto(BASE)),
    await shoot(browser, 'du-an-may-tinh', desktop, loggedIn('du-an')),
    await shoot(browser, 'du-an-dien-thoai', phone, loggedIn('du-an')),
    await shoot(browser, 'chi-tiet-du-an-may-tinh', desktop, loggedIn('du-an/p1')),
    await shoot(browser, 'chi-tiet-du-an-dien-thoai', phone, loggedIn('du-an/p1')),
    await shoot(browser, 'so-bao-lanh-may-tinh', desktop, loggedIn('bao-lanh')),
    await shoot(browser, 'nhac-han-may-tinh', desktop, loggedIn('nhac-han')),
    await shoot(browser, 'nhac-han-dien-thoai', phone, loggedIn('nhac-han')),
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
      await page.getByText('Lập hợp đồng mới').click();
      await page.getByText('Lập hợp đồng mới').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    }),
    await shoot(browser, 'lap-hop-dong-dien-thoai', phone, async (page) => {
      await loggedIn('du-an/p1')(page);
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
    await shoot(browser, 'menu-dien-thoai', phone, async (page) => {
      await loggedIn('du-an')(page);
      await page.getByRole('button', { name: 'Thêm' }).click();
    }),
  ];
  await browser.close();
  if (results.some((o) => o > 0)) {
    console.error('Có trang bị tràn ngang.');
    process.exit(1);
  }
})();

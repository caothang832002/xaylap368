// GD-14b (docs/60 mục 15.8): dựng dữ liệu bản đồ 34 tỉnh, thành phố (sau sắp xếp đơn vị hành chính 2025) cho thẻ "Dự án theo tỉnh".
// Tập lệnh chạy MỘT LẦN trên máy người làm, kết quả ghi vào app/web/src/overview/vn-map-data.ts (đã nằm trong kho). Phần mềm khi
// chạy không cần tập lệnh này, không cần thư viện bản đồ nào.
//
// Nguồn dữ liệu (docs/32): Natural Earth bản 5.x (kho github.com/nvkelso/natural-earth-vector) — PHẠM VI CÔNG CỘNG (public domain),
// dùng, sửa, phát hành, kể cả thương mại, không cần xin phép:
//   - geojson/ne_10m_admin_1_states_provinces.geojson: ranh giới 63 tỉnh, thành phố cũ của Việt Nam (lọc adm0_a3 = VNM).
//   - geojson/ne_10m_admin_0_countries_vnm.geojson: lãnh thổ Việt Nam THEO QUAN ĐIỂM VIỆT NAM (bản "point of view" VNM), có các
//     đảo của quần đảo Hoàng Sa và quần đảo Trường Sa. Lấy các đảo này (kinh độ > 110,5°) gắn vào Đà Nẵng (Hoàng Sa, vĩ độ > 14°)
//     và Khánh Hòa (Trường Sa).
// Gộp 63 tỉnh cũ thành 34 đơn vị theo bảng TINH_MOI bên dưới (mã ISO 3166-2 của tỉnh cũ). Bảng gộp do phiên tự động soạn theo
// Nghị quyết 202/2025/QH15 — CHUA-DOI-CHIEU với văn bản gốc (chưa có trong docs/van-ban-goc/).
//
// Gộp ranh giới (dissolve) và làm đơn giản đường dùng mapshaper (MPL-2.0) qua npx — chỉ là công cụ chạy một lần, KHÔNG thêm vào
// package.json, không đi vào sản phẩm.
//
// Cách chạy:
//   NE_DIR=<thư mục kho natural-earth-vector> node scripts/tao-ban-do-tinh.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const NE_DIR = process.env.NE_DIR;
if (!NE_DIR) {
  console.error('Thiếu biến NE_DIR (thư mục kho natural-earth-vector).');
  process.exit(1);
}
const OUT = path.join(__dirname, '..', 'app', 'web', 'src', 'overview', 'vn-map-data.ts');

/** Mã bản đồ → tên đơn vị mới và các mã ISO 3166-2 của tỉnh cũ hợp thành (CHUA-DOI-CHIEU). */
const TINH_MOI = {
  HA_NOI: ['Hà Nội', ['VN-HN']],
  HUE: ['Huế', ['VN-26']],
  LAI_CHAU: ['Lai Châu', ['VN-01']],
  DIEN_BIEN: ['Điện Biên', ['VN-71']],
  SON_LA: ['Sơn La', ['VN-05']],
  LANG_SON: ['Lạng Sơn', ['VN-09']],
  QUANG_NINH: ['Quảng Ninh', ['VN-13']],
  THANH_HOA: ['Thanh Hóa', ['VN-21']],
  NGHE_AN: ['Nghệ An', ['VN-22']],
  HA_TINH: ['Hà Tĩnh', ['VN-23']],
  CAO_BANG: ['Cao Bằng', ['VN-04']],
  TUYEN_QUANG: ['Tuyên Quang', ['VN-07', 'VN-03']],
  LAO_CAI: ['Lào Cai', ['VN-02', 'VN-06']],
  THAI_NGUYEN: ['Thái Nguyên', ['VN-69', 'VN-53']],
  PHU_THO: ['Phú Thọ', ['VN-68', 'VN-70', 'VN-14']],
  BAC_NINH: ['Bắc Ninh', ['VN-56', 'VN-54']],
  HUNG_YEN: ['Hưng Yên', ['VN-66', 'VN-20']],
  HAI_PHONG: ['Hải Phòng', ['VN-HP', 'VN-61']],
  NINH_BINH: ['Ninh Bình', ['VN-18', 'VN-63', 'VN-67']],
  QUANG_TRI: ['Quảng Trị', ['VN-25', 'VN-24']],
  DA_NANG: ['Đà Nẵng', ['VN-DN', 'VN-27']],
  QUANG_NGAI: ['Quảng Ngãi', ['VN-29', 'VN-28']],
  GIA_LAI: ['Gia Lai', ['VN-30', 'VN-31']],
  KHANH_HOA: ['Khánh Hòa', ['VN-34', 'VN-36']],
  LAM_DONG: ['Lâm Đồng', ['VN-35', 'VN-72', 'VN-40']],
  DAK_LAK: ['Đắk Lắk', ['VN-33', 'VN-32']],
  HO_CHI_MINH: ['TP. Hồ Chí Minh', ['VN-SG', 'VN-57', 'VN-43']],
  DONG_NAI: ['Đồng Nai', ['VN-39', 'VN-58']],
  TAY_NINH: ['Tây Ninh', ['VN-37', 'VN-41']],
  CAN_THO: ['Cần Thơ', ['VN-CT', 'VN-52', 'VN-73']],
  VINH_LONG: ['Vĩnh Long', ['VN-49', 'VN-50', 'VN-51']],
  DONG_THAP: ['Đồng Tháp', ['VN-45', 'VN-46']],
  CA_MAU: ['Cà Mau', ['VN-59', 'VN-55']],
  AN_GIANG: ['An Giang', ['VN-44', 'VN-47']],
};

const isoToNew = new Map();
for (const [ma, [, isos]] of Object.entries(TINH_MOI)) for (const iso of isos) isoToNew.set(iso, ma);
if (Object.keys(TINH_MOI).length !== 34 || isoToNew.size !== 63) throw new Error('Bảng gộp phải có 34 đơn vị từ đúng 63 tỉnh cũ.');

const admin1 = JSON.parse(fs.readFileSync(path.join(NE_DIR, 'geojson', 'ne_10m_admin_1_states_provinces.geojson'), 'utf8'));
const vn = admin1.features.filter((f) => f.properties.adm0_a3 === 'VNM');
if (vn.length !== 63) throw new Error(`Natural Earth có ${vn.length} tỉnh Việt Nam, cần 63.`);
for (const f of vn) {
  const ma = isoToNew.get(f.properties.iso_3166_2);
  if (!ma) throw new Error(`Tỉnh cũ ${f.properties.iso_3166_2} chưa có trong bảng gộp.`);
  f.properties = { ma };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ban-do-'));
const inFile = path.join(tmp, 'vn63.json');
const outFile = path.join(tmp, 'vn34.json');
fs.writeFileSync(inFile, JSON.stringify({ type: 'FeatureCollection', features: vn }));
execFileSync('npx', ['--yes', 'mapshaper@0.6.102', inFile, '-dissolve', 'ma', '-simplify', '12%', 'keep-shapes', '-filter-slivers', '-o', outFile, 'format=geojson'], { stdio: 'inherit' });
const vn34 = JSON.parse(fs.readFileSync(outFile, 'utf8'));

// Các đảo Hoàng Sa, Trường Sa từ bản lãnh thổ theo quan điểm Việt Nam.
const pov = JSON.parse(fs.readFileSync(path.join(NE_DIR, 'geojson', 'ne_10m_admin_0_countries_vnm.geojson'), 'utf8'));
const vnm = pov.features.find((f) => f.properties.ADM0_A3 === 'VNM');
const islands = { HOANG_SA: [], TRUONG_SA: [] };
for (const poly of vnm.geometry.coordinates) {
  const ring = poly[0];
  const lon = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  if (lon <= 110.5) continue;
  islands[lat > 14 ? 'HOANG_SA' : 'TRUONG_SA'].push([lon, lat]);
}
if (islands.HOANG_SA.length === 0 || islands.TRUONG_SA.length === 0) throw new Error('Không tìm thấy đảo Hoàng Sa hoặc Trường Sa.');

// Phép chiếu đơn giản (kinh độ nhân cos 16°), đủ cho bản đồ nhỏ trên trang tổng quan.
const LON0 = 101.8;
const LON1 = 117.6;
const LAT0 = 8.0;
const LAT1 = 23.6;
const COS = Math.cos((16 * Math.PI) / 180);
const WIDTH = 600;
const K = WIDTH / ((LON1 - LON0) * COS);
const HEIGHT = Math.round((LAT1 - LAT0) * K);
const px = ([lon, lat]) => [Math.round((lon - LON0) * COS * K * 10) / 10, Math.round((LAT1 - lat) * K * 10) / 10];
const ringPath = (ring) => {
  const pts = ring.map(px);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  let last = pts[0];
  for (const p of pts.slice(1)) {
    if (p[0] === last[0] && p[1] === last[1]) continue;
    d += `L${p[0]} ${p[1]}`;
    last = p;
  }
  return `${d}Z`;
};
const geomPath = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((poly) => poly.map(ringPath).join('')).join('');

const regions = vn34.features
  .map((f) => ({ ma: f.properties.ma, ten: TINH_MOI[f.properties.ma][0], d: geomPath(f.geometry) }))
  .sort((a, b) => a.ma.localeCompare(b.ma));
if (regions.length !== 34) throw new Error(`Sau khi gộp có ${regions.length} vùng, cần 34.`);

const islandGroups = [
  { ma: 'HOANG_SA', ten: 'Quần đảo Hoàng Sa', maVung: 'DA_NANG', diem: islands.HOANG_SA.map(px) },
  { ma: 'TRUONG_SA', ten: 'Quần đảo Trường Sa', maVung: 'KHANH_HOA', diem: islands.TRUONG_SA.map(px) },
];

const neVersion = fs.existsSync(path.join(NE_DIR, 'VERSION')) ? fs.readFileSync(path.join(NE_DIR, 'VERSION'), 'utf8').trim() : 'không rõ';
const body = `// TỆP SINH TỰ ĐỘNG bởi scripts/tao-ban-do-tinh.cjs — không sửa tay. GD-14b (docs/60 mục 15.8).
// Nguồn: Natural Earth ${neVersion} (phạm vi công cộng — public domain), ranh giới tỉnh cũ gộp thành 34 đơn vị theo bảng trong tập lệnh
// (CHUA-DOI-CHIEU); các đảo của quần đảo Hoàng Sa (thuộc Đà Nẵng) và quần đảo Trường Sa (thuộc Khánh Hòa) lấy từ bản lãnh thổ
// theo quan điểm Việt Nam (ne_10m_admin_0_countries_vnm). Tọa độ đã chiếu sang khung SVG ${WIDTH} × ${HEIGHT}.

export interface VnMapRegion {
  /** Mã bản đồ (cột maBanDo của danh mục tỉnh). */
  ma: string;
  ten: string;
  /** Đường SVG. */
  d: string;
}

export interface VnMapIslandGroup {
  ma: 'HOANG_SA' | 'TRUONG_SA';
  ten: string;
  /** Vùng (tỉnh, thành phố) quản lý quần đảo. */
  maVung: string;
  /** Vị trí từng đảo trong khung SVG. */
  diem: [number, number][];
}

export const VN_MAP_SOURCE = 'Natural Earth ${neVersion} (phạm vi công cộng); gộp 34 tỉnh, thành phố: CHUA-DOI-CHIEU';
export const VN_MAP_WIDTH = ${WIDTH};
export const VN_MAP_HEIGHT = ${HEIGHT};

export const VN_MAP_REGIONS: VnMapRegion[] = ${JSON.stringify(regions, null, 0).replace(/\},\{/g, '},\n  {')};

export const VN_MAP_ISLANDS: VnMapIslandGroup[] = ${JSON.stringify(islandGroups)};
`;
fs.writeFileSync(OUT, body);
console.log(`Đã ghi ${OUT}: ${regions.length} vùng, ${islands.HOANG_SA.length} đảo Hoàng Sa, ${islands.TRUONG_SA.length} đảo Trường Sa, ${(body.length / 1024).toFixed(0)} KB.`);

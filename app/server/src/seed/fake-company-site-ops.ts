// GL-8c (docs/59 mục 3, 4; docs/56 M23; docs/64 M31; docs/51 M16): dữ liệu giả lập công trường của bộ công ty — an toàn, chất lượng,
// trạm trộn, vận chuyển, môi trường. Nạp QUA API bằng đúng vai trò từng bước, nên mọi quy tắc nghiệp vụ và phân quyền đều được áp.
// Chỉ dữ liệu GIẢ. Không bật quy tắc pháp lý nào; danh mục ví dụ (mối nguy, loại việc nguy hiểm, mẫu kiểm tra, loại thí nghiệm, cấp
// phối) là CHUA-DOI-CHIEU — không phải danh mục, tiêu chuẩn, định mức theo văn bản gốc.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-8c):
// - Phần `cong-truong:cong-ty` (một lần, toàn công ty): cán bộ an toàn lập mối nguy, loại việc nguy hiểm, mẫu kiểm tra an toàn – vệ
//   sinh môi trường; ban giám đốc lập loại thí nghiệm và mẫu phiếu kiểm tra chất lượng; phòng thiết bị ghi dung tích thùng của ô tô
//   tự đổ (để tính chuyến theo thùng xe); kho trạm trộn (kho công ty) có tồn nguyên liệu chuyển sang phần mềm; trưởng trạm lập trạm
//   trộn Lào Cai với cân là máy trạm trộn GLC-MAY-048, hai cấp phối bê tông đã duyệt; kế toán trưởng đặt đơn giá chuyển nội bộ.
// - Phần `cong-truong:<mã>` cho mỗi dự án có phần tiền (đang thi công, có nhật ký):
//   - An toàn: tài liệu an toàn (chỉ huy trưởng lập, cán bộ an toàn duyệt, ghi nhận tư vấn giám sát chấp thuận kèm tệp); phân tích rủi
//     ro công việc trên cao (kỹ thuật lập, giám đốc dự án duyệt); giấy phép làm việc: một đang hiệu lực (đã gia hạn), một đã đóng, dự
//     án thứ 2, 4, 6… thêm một chờ cấp; kế hoạch và phiếu kiểm tra an toàn hằng tuần (một mục không đạt); sự cố suýt xảy ra (tiếp nhận, giao
//     hành động khắc phục, đóng); dự án thứ 1, 3, 5… thêm sự cố sơ cứu có người liên quan, thông tin thương tích, điều tra đã duyệt, ghi
//     chú; dự án thứ 3, 7, 11 có lệnh dừng việc theo sự cố thiết bị rồi cho thi công lại; chất thải, quan trắc môi trường; giờ công nhập tay
//     của ba tháng trước khi dùng phần mềm.
//   - Chất lượng: kế hoạch chất lượng (chỉ huy trưởng lập, giám đốc dự án duyệt) có điểm dừng, chấp thuận điểm dừng ghi nhận hộ tư vấn
//     giám sát kèm tệp; mẫu thí nghiệm gắn mục kế hoạch, hạng mục, hồ sơ vật liệu theo lô (GL-5d3), kết quả và kết luận; dự án thứ 3, 6,
//     9 có một mẫu không đạt và NCR mở từ mẫu đó (phân tích, báo sửa, kiểm tra lại đạt); phiếu kiểm tra chất lượng đạt.
//   - Vận chuyển (dự án có ô tô tự đổ được điều động): địa điểm công trường, mỏ đất, bãi thải, tuyến có cự ly; chuyến chở đất đắp và
//     chở đất thải tính theo thùng xe (kỹ thuật ghi, chỉ huy trưởng xác nhận; chuyến cuối còn nháp, một chuyến hủy).
//   - Trạm trộn (dự án GLC-LC-01, nơi có trạm): mẻ trộn hôm qua và hôm nay (một mẻ lệch cấp phối cần xử lý, đã xử lý), phiếu cân xe bồn,
//     vé giao bê tông lên hạng mục, kỹ thuật xác nhận nhận (một vé có phần loại bỏ, một vé chưa nhận), gom tiêu hao nguyên liệu hôm qua.
// Số liệu (khối lượng, kết quả thí nghiệm, cự ly, giờ công) là số giả do phần mềm chọn.
import { fakeSitePhoto, type FakePhotoKind } from './fake-site-photos.js';
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export const SITE_OPS_COMPANY_UNIT = 'cong-truong:cong-ty';

/** Hậu tố dùng trong mã danh mục (mã chỉ gồm chữ không dấu, số, gạch ngang, gạch dưới): bài kiểm thử dùng hậu tố có dấu chấm. */
export function codeSuffix(sfx: string): string {
  return sfx.replace(/[^A-Za-z0-9_-]/g, '-');
}

/** Mã danh mục ví dụ toàn công ty (CHUA-DOI-CHIEU). */
export const HAZARDS = [
  { ma: 'GLC-MN-NGA-CAO', ten: 'Ngã từ trên cao (giả lập)', nhom: 'NGA_CAO', bienPhapGoiY: ['Đeo dây an toàn toàn thân, móc vào điểm neo', 'Lắp lan can, lưới chống rơi'] },
  { ma: 'GLC-MN-VAT-ROI', ten: 'Vật rơi từ trên cao (giả lập)', nhom: 'VAT_ROI', bienPhapGoiY: ['Rào khu vực bên dưới', 'Buộc dụng cụ khi làm trên cao'] },
  { ma: 'GLC-MN-CAU-LAP', ten: 'Cẩu lắp: đứt cáp, lật cẩu (giả lập)', nhom: 'MAY_MOC', bienPhapGoiY: ['Kiểm tra cáp, móc trước ca', 'Người xi nhan có chứng chỉ'] },
  { ma: 'GLC-MN-SAT-LO', ten: 'Sạt lở thành hố đào (giả lập)', nhom: 'SUT_LO', bienPhapGoiY: ['Đào taluy hoặc chống vách', 'Không để vật liệu sát mép hố'] },
  { ma: 'GLC-MN-DIEN', ten: 'Điện giật từ máy hàn, dây tạm (giả lập)', nhom: 'DIEN', bienPhapGoiY: ['Dùng aptomat chống giật', 'Kiểm tra dây trước ca'] },
  { ma: 'GLC-MN-GIAO-THONG', ten: 'Xe máy thi công va chạm trong công trường (giả lập)', nhom: 'GIAO_THONG', bienPhapGoiY: ['Người cảnh giới khi xe lùi', 'Biển báo, hàng rào phân luồng'] },
];
export const WORK_TYPES = [
  { ma: 'GLC-LV-TREN-CAO', ten: 'Làm việc trên cao từ 2 m (giả lập)', moiNguy: ['GLC-MN-NGA-CAO', 'GLC-MN-VAT-ROI'] },
  { ma: 'GLC-LV-CAU-LAP', ten: 'Cẩu lắp dầm, cốt thép (giả lập)', moiNguy: ['GLC-MN-CAU-LAP', 'GLC-MN-VAT-ROI'] },
  { ma: 'GLC-LV-DAO-SAU', ten: 'Đào hố móng sâu trên 1,5 m (giả lập)', moiNguy: ['GLC-MN-SAT-LO', 'GLC-MN-GIAO-THONG'] },
];
export const SAFETY_TEMPLATE_CODE = 'GLC-KT-AT-TUAN';
export const ENV_TEMPLATE_CODE = 'GLC-KT-VSMT-THANG';
export const QUALITY_TEMPLATE_CODE = 'GLC-KT-CL-BT';
export const TEST_TYPES = [
  { ma: 'GLC-TN-BT-NEN', ten: 'Cường độ nén mẫu bê tông (giả lập)', donViKetQua: 'MPa', cacTuoi: [7, 28], soMauMotTo: 3 },
  { ma: 'GLC-TN-DO-CHAT', ten: 'Độ chặt nền đắp K95 (giả lập)', donViKetQua: '%', cacTuoi: [], soMauMotTo: null },
  { ma: 'GLC-TN-THEP-KEO', ten: 'Giới hạn chảy thép cốt (giả lập)', donViKetQua: 'MPa', cacTuoi: [], soMauMotTo: 3 },
];
export const PLANT_CODE = 'GLC-TT-01';
export const PLANT_STORE_CODE = 'GLC-KHO-TRAM-TRON';
/** Dự án được trạm trộn cấp bê tông (cùng tỉnh, có trạm trộn được điều động). */
export const PLANT_PROJECT = 'GLC-LC-01';
/** Cấp phối bê tông (đơn vị 1 m3): xi măng PCB40 rời (tấn), cát vàng (m3), đá 1x2 (m3), phụ gia siêu dẻo (kg). Số giả. */
export const MIX_DESIGNS = [
  { ma: 'C30-1x2', ten: 'Bê tông C30 đá 1x2 (giả lập)', thanhPhan: [['GLC-VT-003', '0.420'], ['GLC-VT-042', '0.450'], ['GLC-VT-036', '0.850'], ['GLC-VT-063', '4.200']], donGia: 1_280_000n },
  { ma: 'C25-1x2', ten: 'Bê tông C25 đá 1x2 (giả lập)', thanhPhan: [['GLC-VT-003', '0.360'], ['GLC-VT-042', '0.480'], ['GLC-VT-036', '0.860'], ['GLC-VT-063', '3.600']], donGia: 1_160_000n },
] as const;
/** Tồn đầu nguyên liệu ở kho trạm (chuyển sang phần mềm) và đơn giá giả. */
export const PLANT_STOCK: [string, string, bigint][] = [['GLC-VT-003', '120', 1_650_000n], ['GLC-VT-042', '150', 320_000n], ['GLC-VT-036', '260', 380_000n], ['GLC-VT-063', '1500', 45_000n]];
/** Dung tích thùng ghi cho ô tô tự đổ 15 tấn (m3, số giả). */
export const DUMP_TRUCK_BODY_M3 = '10';
/** Dự án có ô tô tự đổ được điều động (theo tệp) thì có chuyến vận chuyển. */
export function haulTrucksOf(data: Json, code: string): string[] {
  const truck = new Set((data.may as Json[]).filter((m) => m.loai === 'O_TO_TU_DO').map((m) => m.ma));
  return (data.dieuDong as Json[]).filter((d) => d.duAn === code && truck.has(d.ma)).map((d) => d.ma);
}

/** Số liệu giả của thí nghiệm theo thứ tự dự án (đếm từ 0): chỉ số 2, 5, 8 (dự án thứ 3, 6, 9) có một mẫu không đạt. */
export function testPlan(index: number): { fail: boolean; strength: [string, string]; compaction: string } {
  const fail = index % 3 === 2;
  return { fail, strength: fail ? ['18.4', '26.7'] : ['24.6', '34.8'], compaction: index % 2 ? '96.2' : '97.1' };
}

/** Lý trình dạng "Km13+400" → mét; lỗi thì 0. */
export function chainageM(text: string | undefined): number {
  const m = /^Km(\d+)\+(\d+)/.exec(text ?? '');
  return m ? Number(m[1]) * 1000 + Number(m[2]) : 0;
}
export function chainageText(m: number): string {
  return `Km${Math.floor(m / 1000)}+${String(m % 1000).padStart(3, '0')}`;
}

export interface SiteOpsTokens {
  admin: string;
  safety: string;
  quality: string;
  plant: string;
  equipment: string;
  boss: string;
  chiefAccountant: string;
}

export interface SiteOpsCompanySpec {
  today: string;
  sfx: string;
  data: Json;
  addDays: (iso: string, n: number) => string;
}

type Call = (token: string, method: string, path: string, body?: unknown) => Promise<Json>;
const caller = (api: ApiClient): Call => (token, method, path, body) => api.call(method, path, body ?? {}, token);

// Ảnh PNG (không dùng SVG: máy chủ chỉ làm ảnh thu nhỏ cho JPEG/PNG), ghi rõ "ẢNH GIẢ LẬP".
// GD-21: ảnh giống ảnh chụp thật (data/gia-lap/anh-cong-truong), chọn theo khóa nên chạy lại ra cùng ảnh.
const fakePhoto = (text: string, kind: FakePhotoKind, key: string) => {
  const f = fakeSitePhoto(kind, key, text);
  return { name: f.name, type: f.type, content: new Uint8Array(f.content) };
};
const fakeFile = (title: string, lines: string[]) => ({ name: 'tai-lieu-gia-lap.txt', type: 'text/plain', content: `${title} — TÀI LIỆU GIẢ LẬP, không phải văn bản thật.\n${lines.join('\n')}\n` });

/** Phần toàn công ty. Trả 'XONG' (mỗi bước bỏ qua nếu mã đã có, nên chạy lại không nhân đôi). */
export async function loadSiteOpsCompany(api: ApiClient, t: SiteOpsTokens, s: SiteOpsCompanySpec): Promise<'XONG'> {
  const call = caller(api);
  const sfx = s.sfx;
  const csfx = codeSuffix(sfx);
  const day = (n: number) => s.addDays(s.today, n);

  // 1. Mối nguy, loại việc nguy hiểm (cán bộ an toàn, AN_TOAN_CAU_HINH). Không đặt cờ "yêu cầu nghiêm ngặt" (PL-68 chỉ pháp chế đặt).
  const hazards = (await call(t.safety, 'GET', '/an-toan/moi-nguy')) as { id: string; ma: string }[];
  const hazardId = new Map(hazards.map((h) => [h.ma, h.id]));
  for (const h of HAZARDS) {
    if (hazardId.has(`${h.ma}${csfx}`)) continue;
    const r = await call(t.safety, 'POST', '/an-toan/moi-nguy', { ma: `${h.ma}${csfx}`, ten: h.ten, nhom: h.nhom, bienPhapGoiY: h.bienPhapGoiY });
    hazardId.set(`${h.ma}${csfx}`, r.id);
  }
  const types = (await call(t.safety, 'GET', '/an-toan/loai-viec-nguy-hiem')) as { ma: string }[];
  for (const w of WORK_TYPES) {
    if (types.some((x) => x.ma === `${w.ma}${csfx}`)) continue;
    await call(t.safety, 'POST', '/an-toan/loai-viec-nguy-hiem', {
      ma: `${w.ma}${csfx}`, ten: w.ten, canPhanTichRuiRo: true, canGiayPhep: true, vaiTroCapGiayPhep: ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG'], thoiHanToiDaGio: 12, loaiChungChiYeuCau: [],
    });
  }

  // 2. Mẫu kiểm tra an toàn (hằng tuần) và vệ sinh môi trường (hằng tháng), áp mọi dự án; mẫu phiếu kiểm tra chất lượng bê tông.
  const templates = (await call(t.safety, 'GET', '/an-toan/mau-kiem-tra')) as { ma: string }[];
  const mkTemplate = async (token: string, ma: string, body: Json) => {
    if (templates.some((x) => x.ma === `${ma}${csfx}`)) return;
    const r = await call(token, 'POST', '/an-toan/mau-kiem-tra', { ma: `${ma}${csfx}`, apDung: 'MOI_DU_AN', ...body });
    await call(token, 'POST', `/an-toan/mau-kiem-tra/${r.id}/hieu-luc`);
  };
  const item = (nhomCon: string, noiDung: string, mucDo: string) => ({ nhomCon, noiDung, mucDo, batBuocAnh: false });
  await mkTemplate(t.safety, SAFETY_TEMPLATE_CODE, {
    ten: 'Kiểm tra an toàn hằng tuần công trường (giả lập)', nhom: 'AN_TOAN', tanSuat: 'HANG_TUAN',
    cacMuc: [
      item('Bảo hộ cá nhân', 'Người lao động đội mũ, mặc áo phản quang, đi giày bảo hộ', 'TRUNG_BINH'),
      item('Làm việc trên cao', 'Lan can, dây an toàn ở sàn công tác trên 2 m', 'NGHIEM_TRONG'),
      item('Điện thi công', 'Tủ điện có aptomat chống giật, dây không nằm dưới nước', 'NGHIEM_TRONG'),
      item('Máy thi công', 'Máy có tem kiểm định còn hạn, có người cảnh giới khi lùi', 'TRUNG_BINH'),
      item('Biển báo', 'Biển báo, rào chắn khu vực nguy hiểm đầy đủ', 'NHE'),
    ],
  });
  await mkTemplate(t.safety, ENV_TEMPLATE_CODE, {
    ten: 'Kiểm tra vệ sinh môi trường hằng tháng (giả lập)', nhom: 'VE_SINH_MOI_TRUONG', tanSuat: 'HANG_THANG',
    cacMuc: [item('Bụi', 'Tưới ẩm đường công vụ', 'TRUNG_BINH'), item('Chất thải', 'Thu gom dầu nhớt thải vào thùng có nắp', 'NGHIEM_TRONG'), item('Nước thải', 'Rãnh lắng trước khi xả', 'NHE')],
  });
  await mkTemplate(t.boss, QUALITY_TEMPLATE_CODE, {
    ten: 'Kiểm tra trước khi đổ bê tông kết cấu (giả lập)', nhom: 'CHAT_LUONG', tanSuat: 'DOT_XUAT',
    cacMuc: [item('Cốt thép', 'Đường kính, số lượng, khoảng cách cốt thép đúng bản vẽ', 'NGHIEM_TRONG'), item('Cốp pha', 'Cốp pha kín khít, đúng kích thước, chống đỡ chắc', 'TRUNG_BINH'), item('Vệ sinh', 'Lòng khuôn sạch, đã tưới ẩm', 'NHE')],
  });

  // 3. Loại thí nghiệm (ban giám đốc, CHAT_LUONG_MAU).
  const testTypes = (await call(t.boss, 'GET', '/chat-luong/loai-thi-nghiem')) as { ma: string }[];
  for (const x of TEST_TYPES) {
    if (testTypes.some((y) => y.ma === `${x.ma}${csfx}`)) continue;
    await call(t.boss, 'POST', '/chat-luong/loai-thi-nghiem', { ma: `${x.ma}${csfx}`, ten: x.ten, donViKetQua: x.donViKetQua, cacTuoi: x.cacTuoi, soMauMotTo: x.soMauMotTo });
  }

  // 4. Dung tích thùng của ô tô tự đổ (phòng thiết bị) — để tính chuyến theo thùng xe.
  const machines = (await call(t.equipment, 'GET', '/may')) as { id: string; ma: string; dungTichThung: string | null }[];
  const trucks = new Set((s.data.may as Json[]).filter((m) => m.loai === 'O_TO_TU_DO').map((m) => `${m.ma}${sfx}`));
  for (const m of machines) if (trucks.has(m.ma) && !m.dungTichThung) await call(t.equipment, 'PATCH', `/may/${m.id}`, { dungTichThung: DUMP_TRUCK_BODY_M3 });

  // 5. Trạm trộn: kho nguyên liệu (kho công ty), tồn đầu, trạm, cấp phối đã duyệt, đơn giá chuyển nội bộ.
  const plants = (await call(t.plant, 'GET', '/tram-tron')) as { ma: string }[];
  if (!plants.some((p) => p.ma === `${PLANT_CODE}${sfx}`)) {
    const materials = new Map(((await call(t.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const mat = (ma: string) => materials.get(`${ma}${sfx}`)!;
    const stores = (await call(t.admin, 'GET', '/kho')) as { id: string; ma: string }[];
    let storeId = stores.find((w) => w.ma === `${PLANT_STORE_CODE}${sfx}`)?.id;
    if (!storeId) {
      storeId = (await call(t.admin, 'POST', '/kho', { ma: `${PLANT_STORE_CODE}${sfx}`, ten: 'Kho nguyên liệu trạm trộn Lào Cai (giả lập)', loai: 'CONG_TY', diaDiem: 'Khu trạm trộn, tỉnh Lào Cai (giả lập)' })).id as string;
      const stockIn = await call(t.admin, 'POST', `/kho/${storeId}/phieu`, {
        loai: 'PHIEU_NHAP', ngay: day(-20), soChungTu: `TDK-TRAM${sfx} (giả lập)`, lyDo: 'Tồn nguyên liệu trạm trộn chuyển sang phần mềm (giả lập)',
        dong: PLANT_STOCK.map(([ma, q, gia]) => ({ vatTuId: mat(ma), soLuong: q, donGia: gia.toString() })),
      });
      await call(t.admin, 'POST', `/phieu-kho/${stockIn.id}/ghi-so`);
    }
    const scale = machines.find((m) => m.ma === `GLC-MAY-048${sfx}`);
    const users = (await call(t.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
    const chief = (s.data.nguoiDung as Json[]).find((u) => u.vaiTro === 'TRAM_TRUONG');
    const plant = await call(t.plant, 'POST', '/tram-tron', {
      ma: `${PLANT_CODE}${sfx}`, ten: 'Trạm trộn bê tông xi măng Lào Cai (giả lập)', loaiSanPham: 'BE_TONG_XI_MANG', diaDiem: 'Tỉnh Lào Cai (giả lập)', khoId: storeId,
      canMayId: scale?.id ?? null, truongTramId: chief ? users.find((u) => u.username === `${chief.tenDangNhap}${sfx}`)?.id ?? null : null,
    });
    for (const d of MIX_DESIGNS) {
      const design = await call(t.plant, 'POST', `/tram-tron/${plant.id}/cap-phoi`, {
        ma: d.ma, tenSanPham: d.ten, donVi: 'M3', hieuLucTu: day(-60), ghiChu: 'Cấp phối giả lập — không phải cấp phối thiết kế thật (CHUA-DOI-CHIEU).',
        thanhPhan: d.thanhPhan.map(([ma, kl]) => ({ vatTuId: mat(ma), khoiLuong: kl, saiSoChoPhep: 300 })),
      });
      await call(t.plant, 'POST', `/cap-phoi/${design.id}/duyet`, { soVanBan: `TKCP-${d.ma}/2026 (giả lập)`, ngayVanBan: day(-58), benDuyet: 'Phòng thí nghiệm hiện trường và tư vấn giám sát (giả lập)' });
      await call(t.chiefAccountant, 'POST', `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: d.ma, tuNgay: day(-60), donGia: d.donGia.toString(), ghiChu: 'Đơn giá chuyển nội bộ giả lập' });
    }
  }
  return 'XONG';
}

export interface SiteOpsProjectTokens {
  manager: string;
  engineer: string;
  director: string;
}

export interface SiteOpsProjectSpec {
  code: string;
  index: number;
  projectId: string;
  today: string;
  sfx: string;
  data: Json;
  addDays: (iso: string, n: number) => string;
}

/** Hạng mục lá (không có hạng mục con) theo thứ tự cây. */
function leaves(tree: Json[]): Json[] {
  const out: Json[] = [];
  const walk = (n: Json) => (n.children?.length ? n.children.forEach(walk) : out.push(n));
  tree.forEach(walk);
  return out;
}

const iso = (d: Date) => d.toISOString();

export interface SiteOpsResult {
  anToan: number;
  chatLuong: number;
  vanChuyen: number;
  tramTron: number;
}

/** Phần của một dự án. Gọi khi dự án chưa có phân tích rủi ro nào của bộ này (dấu hiệu đã làm). */
export async function loadProjectSiteOps(api: ApiClient, t: SiteOpsTokens & SiteOpsProjectTokens, s: SiteOpsProjectSpec): Promise<SiteOpsResult> {
  const call = caller(api);
  const sfx = s.sfx;
  const csfx = codeSuffix(sfx);
  const p = (s.data.duAn as Json[]).find((x) => x.ma === s.code);
  const day = (n: number) => s.addDays(s.today, n);
  const now = Date.now();
  const hour = 3_600_000;
  const result: SiteOpsResult = { anToan: 0, chatLuong: 0, vanChuyen: 0, tramTron: 0 };

  // Danh mục dùng chung.
  const users = (await call(t.admin, 'GET', '/nguoi-dung')) as { id: string; username: string; fullName?: string; hoTen?: string }[];
  const meId = async (token: string) => (await call(token, 'GET', '/toi')).id as string;
  const [managerId, engineerId] = [await meId(t.manager), await meId(t.engineer)];
  const tree = (await call(t.admin, 'GET', `/du-an/${s.projectId}/hang-muc`)) as Json[];
  const leafs = leaves(tree);
  const wbs = (k: number) => leafs[k % leafs.length];
  const teams = (await call(t.admin, 'GET', '/to-doi?tatCa=1')) as { id: string; ma: string }[];
  const machines = (await call(t.admin, 'GET', '/may')) as { id: string; ma: string }[];
  const dispatched = (s.data.dieuDong as Json[]).filter((d) => d.duAn === s.code);
  const teamCodes = dispatched.filter((d) => d.loai === 'TO_DOI').map((d) => `${d.ma}${sfx}`);
  const team = teams.find((x) => x.ma === teamCodes[0]) ?? null;
  // GD-22e: hỏi đúng tổ đội — danh sách chung chỉ trả tối đa 5.000 công nhân.
  const crew = team ? ((await call(t.admin, 'GET', `/cong-nhan?tatCa=1&toDoiId=${team.id}`)) as { id: string }[]).slice(0, 4).map((w) => w.id) : [];
  const machineOf = (ma: string) => machines.find((m) => m.ma === `${ma}${sfx}`)?.id ?? null;
  const crane = dispatched.map((d) => d.ma).find((ma) => (s.data.may as Json[]).find((m) => m.ma === ma)?.loai === 'CAN_CAU');
  const hazards = new Map(((await call(t.safety, 'GET', '/an-toan/moi-nguy')) as { id: string; ma: string }[]).map((h) => [h.ma, h.id]));
  const workTypes = new Map(((await call(t.safety, 'GET', '/an-toan/loai-viec-nguy-hiem')) as { id: string; ma: string }[]).map((h) => [h.ma, h.id]));
  const lyTrinh = chainageM(p?.lyTrinh?.tu);
  const located = (k: number) => `${wbs(k).name}, ${chainageText(lyTrinh + 120 * (k + 1))} (giả lập)`;

  // ================================================================ AN TOÀN
  // 1. Tài liệu an toàn: lập → gửi duyệt → cán bộ an toàn duyệt → đính văn bản, ghi nhận tư vấn giám sát chấp thuận.
  const doc = await call(t.manager, 'POST', `/du-an/${s.projectId}/an-toan/tai-lieu`, { loai: 'KE_HOACH_AN_TOAN', ten: `Kế hoạch an toàn tổng thể dự án ${s.code} (giả lập)`, ghiChu: 'Lập theo biện pháp thi công đã duyệt (giả lập).' });
  await call(t.manager, 'POST', `/an-toan/tai-lieu/${doc.id}/gui-duyet`);
  await call(t.safety, 'POST', `/an-toan/tai-lieu/${doc.id}/duyet`);
  const docFile = await api.upload!('/tep', { doiTuong: 'SafetyDocument', doiTuongId: doc.id }, fakeFile('Văn bản chấp thuận kế hoạch an toàn của tư vấn giám sát', [`Dự án: ${s.code}`]), t.manager);
  const supervisor = (p?.tuVanGiamSat as string | undefined) ?? 'Tư vấn giám sát (giả lập)';
  await call(t.manager, 'POST', `/an-toan/tai-lieu/${doc.id}/chap-thuan`, { ben: 'TU_VAN_GIAM_SAT', tenBen: `${supervisor}`.slice(0, 300), ngay: day(-25), soVanBan: `CV-TVGS-AT-${s.index + 1}/2026 (giả lập)`, tepId: docFile.id });
  result.anToan += 1;

  // 2. Phân tích rủi ro công việc trên cao (hoặc cẩu lắp nếu dự án có cần cẩu): kỹ thuật lập, giám đốc dự án duyệt.
  const kind = crane ? WORK_TYPES[1] : WORK_TYPES[0];
  const typeId = workTypes.get(`${kind.ma}${csfx}`)!;
  const step = (buoc: string, mn: string[], bp: string[], who: string) => ({
    buoc, moiNguyIds: mn.map((m) => hazards.get(`${m}${csfx}`)!).filter(Boolean), khaNangTruoc: 3, hauQuaTruoc: 4, bienPhap: bp, khaNangSau: 1, hauQuaSau: 4, nguoiChiuTrachNhiem: who,
  });
  const jha = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/phan-tich-rui-ro`, {
    loaiViecId: typeId, hangMucId: wbs(0).id, moTa: `${kind.ten.replace(' (giả lập)', '')} tại ${located(0)}`, tuNgay: day(-7), denNgay: day(21), toDoiId: team?.id ?? null,
    cacBuoc: [
      step('Chuẩn bị mặt bằng, rào khu vực bên dưới', ['GLC-MN-VAT-ROI'], ['Rào, đặt biển cấm người qua lại', 'Người cảnh giới'], 'Tổ trưởng'),
      step(crane ? 'Móc cáp, nâng hạ cấu kiện' : 'Lắp sàn công tác, lan can', kind.moiNguy, crane ? ['Kiểm tra cáp, móc trước ca', 'Xi nhan bằng còi và cờ'] : ['Lan can cao 1,1 m', 'Dây an toàn móc vào điểm neo'], 'Kỹ thuật hiện trường'),
      step('Thu dọn, bàn giao hiện trường', ['GLC-MN-VAT-ROI'], ['Thu dụng cụ, vật tư thừa trước khi tháo rào'], 'Tổ trưởng'),
    ],
  });
  await call(t.engineer, 'POST', `/an-toan/phan-tich-rui-ro/${jha.id}/gui-duyet`);
  await call(t.director, 'POST', `/an-toan/phan-tich-rui-ro/${jha.id}/duyet`, {});
  result.anToan += 1;
  // Mẫu phân tích từ dự án đầu (một lần).
  if (s.index === 0) {
    const tpl = (await call(t.safety, 'GET', '/an-toan/mau-phan-tich-rui-ro')) as { ma: string }[];
    if (!tpl.some((x) => x.ma === `GLC-JHA-${s.code}${csfx}`)) await call(t.safety, 'POST', `/an-toan/phan-tich-rui-ro/${jha.id}/luu-mau`, { ma: `GLC-JHA-${s.code}${csfx}`, ten: `Mẫu phân tích: ${kind.ten}` });
  }

  // 3. Giấy phép làm việc: kỹ thuật đề nghị, chỉ huy trưởng cấp (loại việc cho vai trò chỉ huy trưởng cấp); kỹ thuật là người giám sát.
  const permit = async (from: number, to: number, note: string) => {
    const r = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/giay-phep`, {
      loaiViecId: typeId, phanTichId: jha.id, viTri: located(0), hangMucId: wbs(0).id, tuGio: iso(new Date(now + from * hour)), denGio: iso(new Date(now + to * hour)),
      toDoiId: team?.id ?? null, congNhanIds: crew, giamSatId: engineerId,
      may: crane && machineOf(crane) ? [{ mayId: machineOf(crane)! }] : [],
      kiemTraTruoc: [{ muc: 'Đã họp phổ biến biện pháp an toàn đầu ca', ketQua: 'DAT' }, { muc: 'Dây an toàn, lan can đã kiểm tra', ketQua: 'DAT' }, { muc: 'Có người cảnh giới phía dưới', ketQua: 'DAT' }],
      ghiChu: note,
    });
    await call(t.engineer, 'POST', `/an-toan/giay-phep/${r.id}/gui`);
    return r.id as string;
  };
  const issue = async (id: string) => {
    try {
      await call(t.manager, 'POST', `/an-toan/giay-phep/${id}/cap`, {});
    } catch (e) {
      if (!/canhBao|cảnh báo/i.test(String(e))) throw e;
      await call(t.manager, 'POST', `/an-toan/giay-phep/${id}/cap`, { daXemCanhBao: true, lyDo: 'Đã kiểm tra tại chỗ, cảnh báo đã được xử lý trước khi làm (giả lập).' });
    }
  };
  const closed = await permit(-3, 3, 'Ca sáng (giả lập)');
  await issue(closed);
  await call(t.engineer, 'POST', `/an-toan/giay-phep/${closed}/dong`, { hienTruongAnToan: true, ghiChu: 'Đã thu dọn, hiện trường an toàn (giả lập).' });
  const active = await permit(-1, 6, 'Ca chiều (giả lập)');
  await issue(active);
  await call(t.manager, 'POST', `/an-toan/giay-phep/${active}/gia-han`, { denGio: iso(new Date(now + 9 * hour)), lyDo: 'Đổ bê tông kéo dài, cần thêm thời gian hoàn thiện (giả lập).' });
  result.anToan += 2;
  if (s.index % 2 === 1) {
    await permit(20, 28, 'Ca sáng mai, chờ chỉ huy trưởng cấp (giả lập)'); // dự án thứ 2, 4, 6…
    result.anToan += 1;
  }

  // 4. Kế hoạch kiểm tra an toàn hằng tuần (cán bộ an toàn giao cho kỹ thuật); hai phiếu kiểm tra, phiếu sau có một mục không đạt.
  const plan = await call(t.safety, 'POST', `/du-an/${s.projectId}/an-toan/ke-hoach-kiem-tra`, { maMau: `${SAFETY_TEMPLATE_CODE}${csfx}`, tanSuat: 'HANG_TUAN', tuNgay: day(-28), nguoiDuocGiaoId: engineerId, ghiChu: 'Kiểm tra sáng thứ hai hằng tuần (giả lập).' });
  const tpls = (await call(t.safety, 'GET', '/an-toan/mau-kiem-tra')) as { id: string; ma: string; cacMuc: { id: string }[] }[];
  const safetyTpl = tpls.find((x) => x.ma === `${SAFETY_TEMPLATE_CODE}${csfx}`)!;
  const envTpl = tpls.find((x) => x.ma === `${ENV_TEMPLATE_CODE}${csfx}`)!;
  const inspect = async (k: number, failOne: boolean, ago: number) => {
    const r = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/kiem-tra`, {
      khoaDongBo: `gl8c-at-${s.code}-${k}${sfx}`, keHoachId: plan.id, ngayGio: iso(new Date(now - ago * 24 * hour)), khuVuc: located(k), hangMucId: wbs(k).id,
      nguoiCungKiemTraTen: 'Tổ trưởng tổ thi công (giả lập)',
      ketQua: safetyTpl.cacMuc.map((m, i) => (failOne && i === 4
        ? { mucId: m.id, ketQua: 'KHONG_DAT', ghiChu: 'Thiếu biển cảnh báo ở lối xuống hố móng (giả lập).', nguoiChiuTrachNhiem: 'Tổ trưởng tổ thi công' }
        : { mucId: m.id, ketQua: 'DAT' })),
    });
    await call(t.engineer, 'POST', `/an-toan/kiem-tra/${r.id}/gui`, {});
  };
  await inspect(1, false, 7);
  await inspect(2, true, 0);
  // Phiếu vệ sinh môi trường (theo mẫu, không theo kế hoạch).
  const env = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/kiem-tra`, {
    khoaDongBo: `gl8c-vsmt-${s.code}${sfx}`, mauId: envTpl.id, ngayGio: iso(new Date(now - 3 * 24 * hour)), khuVuc: `Bãi tập kết vật liệu, ${chainageText(lyTrinh)} (giả lập)`,
    ketQua: envTpl.cacMuc.map((m) => ({ mucId: m.id, ketQua: 'DAT' })),
  });
  await call(t.engineer, 'POST', `/an-toan/kiem-tra/${env.id}/gui`, {});
  result.anToan += 4;

  // 5. Chất thải và quan trắc môi trường (kỹ thuật ghi).
  for (const [k, w] of [['DAT_DA_THAI', '180.5'], ['RAN_THONG_THUONG', '2.4'], ['NGUY_HAI_DAU_NHOT', '35']].entries()) {
    await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/chat-thai`, {
      ngay: day(-20 + k * 7), loai: w[0], khoiLuong: w[1], noiDo: w[0] === 'NGUY_HAI_DAU_NHOT' ? 'Đơn vị thu gom chất thải nguy hại có giấy phép (giả lập)' : `Bãi thải được chấp thuận của dự án ${s.code} (giả lập)`,
      soChungTu: `BBCT-${s.code}-${k + 1} (giả lập)`,
    });
  }
  for (const [k, m] of [['BUI', '0.21', '0.3', 'mg/m3'], ['TIENG_ON', s.index % 4 === 1 ? '72.5' : '64.8', '70', 'dBA']].entries()) {
    await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/quan-trac`, {
      ngay: day(-14 + k), viTri: `Khu dân cư gần ${chainageText(lyTrinh + 300)} (giả lập)`, thongSo: m[0], giaTri: m[1], nguong: m[2], ghiChu: 'Đo tự kiểm bằng máy đo cầm tay; ngưỡng ghi theo hồ sơ môi trường giả lập (CHUA-DOI-CHIEU).',
    });
  }
  result.anToan += 5;

  // 6. Giờ công an toàn nhập tay cho ba tháng trước khi dùng phần mềm (tháng chưa có thẻ chấm công).
  for (const k of [6, 5, 4]) {
    const month = s.addDays(s.today, -30 * k).slice(0, 7);
    await call(t.manager, 'PUT', `/du-an/${s.projectId}/an-toan/gio-cong-nhap-tay/${month}`, { soGio: 9_600 + 400 * ((s.index + k) % 5), ghiChu: 'Tổng hợp từ sổ chấm công giấy trước khi dùng phần mềm (giả lập).' });
  }
  result.anToan += 3;

  // 7. Sự cố suýt xảy ra: kỹ thuật báo, cán bộ an toàn tiếp nhận, giao hành động khắc phục, đóng.
  const nearMiss = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/su-co`, {
    khoaDongBo: `gl8c-sc1-${s.code}${sfx}`, loai: 'SUYT_XAY_RA', mucDo: 'TRUNG_BINH', thoiDiemXayRa: iso(new Date(now - 9 * 24 * hour)), viTri: located(0), hangMucId: wbs(0).id, toDoiId: team?.id ?? null,
    moTa: 'Thanh thép rơi từ sàn công tác xuống khu vực có người qua lại, không ai bị thương (giả lập).',
  });
  await call(t.safety, 'POST', `/an-toan/su-co/${nearMiss.id}/tiep-nhan`, { canDieuTra: false, ghiChu: 'Đã kiểm tra hiện trường (giả lập).' });
  await call(t.safety, 'POST', `/an-toan/su-co/${nearMiss.id}/hanh-dong`, {
    tieuDe: 'Lắp lưới chắn vật rơi quanh sàn công tác', moTa: 'Lưới chắn cao 1 m, buộc dụng cụ khi làm trên cao (giả lập).', viTri: located(0), mucDo: 'TRUNG_BINH', hanSua: day(3), nguoiChiuTrachNhiem: 'Tổ trưởng tổ cốt thép',
  });
  await call(t.safety, 'POST', `/an-toan/su-co/${nearMiss.id}/dong`, { ghiChu: 'Đã phổ biến lại trong họp đầu ca (giả lập).', lyDoDongKhiConViec: 'Hành động khắc phục theo dõi ở danh sách tồn tại (giả lập).' });
  result.anToan += 1;

  // 8. Dự án thứ 1, 3, 5… (chỉ số chẵn): sự cố sơ cứu có người liên quan, thông tin thương tích, điều tra đã duyệt, ghi chú.
  if (s.index % 2 === 0 && crew.length) {
    const firstAid = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/su-co`, {
      khoaDongBo: `gl8c-sc2-${s.code}${sfx}`, loai: 'SO_CUU', mucDo: 'NHE', thoiDiemXayRa: iso(new Date(now - 5 * 24 * hour)), viTri: located(1), hangMucId: wbs(1).id, toDoiId: team?.id ?? null,
      moTa: 'Công nhân bị dập ngón tay khi tháo cốp pha, đã sơ cứu tại lán (giả lập).',
    });
    const person = await call(t.safety, 'POST', `/an-toan/su-co/${firstAid.id}/nguoi-lien-quan`, { congNhanId: crew[0], vaiTro: 'NGUOI_BI_NAN', loiKhai: 'Tay kẹt giữa hai tấm cốp pha khi tháo (giả lập).' });
    const personId = (person.nguoiLienQuan as { id: string }[] | undefined)?.at(-1)?.id;
    if (personId) await call(t.safety, 'PUT', `/an-toan/su-co/nguoi-lien-quan/${personId}/nhay-cam`, { thuongTich: 'Dập phần mềm ngón tay (giả lập).', noiDieuTri: 'Sơ cứu tại lán công trường (giả lập)', soNgayNghi: 0 });
    await call(t.safety, 'POST', `/an-toan/su-co/${firstAid.id}/tiep-nhan`, { canDieuTra: true, ghiChu: 'Lập tổ điều tra nội bộ (giả lập).' });
    await call(t.safety, 'PUT', `/an-toan/su-co/${firstAid.id}/dieu-tra`, {
      toDieuTraIds: [managerId], toDieuTraTen: 'Chỉ huy trưởng, cán bộ an toàn (giả lập)', tuNgay: day(-5), denNgay: day(-4),
      dienBien: 'Tháo cốp pha thành mố, hai công nhân tháo cùng lúc, tấm cốp pha trượt (giả lập).', nguyenNhanTrucTiep: 'Không chèn giữ tấm cốp pha khi tháo bu lông (giả lập).',
      nguyenNhanGoc: ['Biện pháp tháo cốp pha chưa ghi trình tự', 'Chưa phổ biến lại khi đổi tổ'], yeuToGopPhan: ['BIEN_PHAP', 'CON_NGUOI'], ketLuan: 'Bổ sung trình tự tháo cốp pha vào biện pháp, phổ biến lại (giả lập).',
    });
    await call(t.safety, 'POST', `/an-toan/su-co/${firstAid.id}/dieu-tra/gui`);
    await call(t.manager, 'POST', `/an-toan/su-co/${firstAid.id}/dieu-tra/duyet`);
    await call(t.safety, 'POST', `/an-toan/su-co/${firstAid.id}/ghi-chu`, { noiDung: 'Công nhân đã trở lại làm việc ngày hôm sau (giả lập).' });
    result.anToan += 1;
  }

  // 9. Dự án thứ 3, 7, 11: sự cố thiết bị kèm lệnh dừng việc hạng mục, sau đó cho thi công lại.
  if (s.index % 4 === 2) {
    const equip = await call(t.engineer, 'POST', `/du-an/${s.projectId}/an-toan/su-co`, {
      khoaDongBo: `gl8c-sc3-${s.code}${sfx}`, loai: 'SU_CO_THIET_BI', mucDo: 'TRUNG_BINH', thoiDiemXayRa: iso(new Date(now - 12 * 24 * hour)), viTri: located(2), hangMucId: wbs(2).id,
      moTa: 'Đứt cáp tời nâng giàn giáo treo, giàn giáo nghiêng, không có người trên giàn (giả lập).',
    });
    await call(t.safety, 'POST', `/an-toan/su-co/${equip.id}/tiep-nhan`, { canDieuTra: false });
    const stop = await call(t.manager, 'POST', `/an-toan/su-co/${equip.id}/lenh-dung`, { hangMucId: wbs(2).id, lyDo: 'Dừng thi công hạng mục cho đến khi thay cáp, kiểm định lại tời (giả lập).', dieuKienThiCongLai: 'Có biên bản kiểm định tời, cáp mới (giả lập).' });
    const stops = (await call(t.manager, 'GET', `/du-an/${s.projectId}/lenh-dung`)) as { id: string; trangThai?: string; status?: string }[];
    const stopId = stop.lenhDung?.id ?? stop.id ?? stops[0]?.id;
    if (stopId) await call(t.manager, 'POST', `/lenh-dung/${stopId}/cho-thi-cong-lai`, { chungCu: 'Biên bản kiểm định tời số KĐ-GL-0912 (giả lập), đã thay cáp mới.' });
    await call(t.safety, 'POST', `/an-toan/su-co/${equip.id}/dong`, { ghiChu: 'Đã thay cáp, kiểm định lại (giả lập).', lyDoDongKhiConViec: 'Không còn việc tồn đọng (giả lập).' });
    result.anToan += 1;
  }

  // ================================================================ CHẤT LƯỢNG
  const testTypes = new Map(((await call(t.quality, 'GET', '/chat-luong/loai-thi-nghiem')) as { id: string; ma: string }[]).map((x) => [x.ma, x.id]));
  const typeOf = (ma: string) => testTypes.get(`${ma}${csfx}`)!;
  // 1. Kế hoạch chất lượng: chỉ huy trưởng lập mục, trình; giám đốc dự án (rồi ban giám đốc nếu bộ luồng duyệt còn cấp sau) duyệt.
  const qp = await call(t.manager, 'POST', `/du-an/${s.projectId}/chat-luong/ke-hoach`, { ten: `Kế hoạch kiểm soát chất lượng dự án ${s.code} (giả lập)` });
  const addItem = (body: Json) => call(t.manager, 'POST', `/chat-luong/ke-hoach/${qp.id}/muc`, { thamChieuTieuChuan: 'Chỉ dẫn kỹ thuật của dự án (giả lập, CHUA-DOI-CHIEU)', ...body });
  await addItem({ noiDung: 'Kiểm tra cốt thép, cốp pha trước khi đổ bê tông', loai: 'KIEM_TRA_HIEN_TRUONG', tanSuat: 'MOI_LAN', loaiDiem: 'DIEM_DUNG', benThucHien: 'NHA_THAU', canNghiemThu: true, hangMucId: wbs(0).id, nguoiPhuTrachId: engineerId });
  await addItem({ noiDung: 'Lấy mẫu bê tông thí nghiệm cường độ nén', loai: 'THI_NGHIEM_VAT_LIEU', tanSuat: 'THEO_KHOI_LUONG', khoiLuongMoiLan: '100', donVi: 'm3', loaiDiem: 'CHUNG_KIEN', benThucHien: 'PHONG_THI_NGHIEM', loaiThiNghiemId: typeOf('GLC-TN-BT-NEN'), hangMucId: wbs(0).id, khoiLuongThietKe: '450' });
  await addItem({ noiDung: 'Thí nghiệm độ chặt nền đắp', loai: 'THI_NGHIEM_HIEN_TRUONG', tanSuat: 'THEO_KHOI_LUONG', khoiLuongMoiLan: '800', donVi: 'm3', loaiDiem: 'CHUNG_KIEN', benThucHien: 'PHONG_THI_NGHIEM', loaiThiNghiemId: typeOf('GLC-TN-DO-CHAT'), hangMucId: wbs(1).id, khoiLuongThietKe: '4800' });
  await addItem({ noiDung: 'Thí nghiệm kéo thép cốt theo lô nhập', loai: 'THI_NGHIEM_VAT_LIEU', tanSuat: 'THEO_SO_LAN', soLanCoDinh: 2, loaiDiem: 'XEM_HO_SO', benThucHien: 'PHONG_THI_NGHIEM', loaiThiNghiemId: typeOf('GLC-TN-THEP-KEO'), hangMucId: wbs(0).id });
  await call(t.manager, 'POST', `/chat-luong/ke-hoach/${qp.id}/trinh-duyet`);
  for (const token of [t.director, t.boss, t.quality]) {
    const cur = await call(t.quality, 'GET', `/chat-luong/ke-hoach/${qp.id}`);
    if (cur.trangThai !== 'CHO_DUYET') break;
    await call(token, 'POST', `/chat-luong/ke-hoach/${qp.id}/duyet`, {});
  }
  const planView = await call(t.quality, 'GET', `/chat-luong/ke-hoach/${qp.id}`);
  const items = planView.cacMuc as { id: string; loai: string; loaiDiem: string; loaiThiNghiemId: string | null }[];
  result.chatLuong += 1;

  // 2. Phiếu kiểm tra chất lượng trước khi đổ bê tông (theo mục điểm dừng), rồi chấp thuận điểm dừng ghi nhận hộ tư vấn giám sát.
  const holdItem = items.find((i) => i.loaiDiem === 'DIEM_DUNG')!;
  const qTemplates = (await call(t.quality, 'GET', '/an-toan/mau-kiem-tra')) as { id: string; ma: string; cacMuc: { id: string }[] }[];
  const qTpl = qTemplates.find((x) => x.ma === `${QUALITY_TEMPLATE_CODE}${csfx}`)!;
  const qi = await call(t.engineer, 'POST', `/du-an/${s.projectId}/chat-luong/kiem-tra`, {
    khoaDongBo: `gl8c-cl-${s.code}${sfx}`, mauId: qTpl.id, mucKeHoachId: holdItem.id, ngayGio: iso(new Date(now - 2 * 24 * hour)), viTri: `${wbs(0).name} — đợt 1 (giả lập)`, hangMucId: wbs(0).id,
    lyTrinh: chainageText(lyTrinh), moiTvgs: true, nguoiCungKiemTraTen: 'Tư vấn giám sát hiện trường (giả lập)',
    ketQua: qTpl.cacMuc.map((m) => ({ mucId: m.id, ketQua: 'DAT' })),
  });
  await call(t.engineer, 'POST', `/chat-luong/kiem-tra/${qi.id}/gui`, { ketQuaChung: 'DAT' });
  const holdFile = await api.upload!('/tep', { doiTuong: 'QualityPlanItem', doiTuongId: holdItem.id }, fakeFile('Biên bản chấp thuận điểm dừng của tư vấn giám sát', [`Dự án: ${s.code}`, `Vị trí: ${wbs(0).name} — đợt 1`]), t.manager);
  await call(t.manager, 'POST', `/chat-luong/ke-hoach-muc/${holdItem.id}/diem-dung`, {
    viTri: `${wbs(0).name} — đợt 1 (giả lập)`, ketQua: 'CHAP_THUAN', thoiDiem: iso(new Date(now - 2 * 24 * hour + 2 * hour)), phieuKiemTraId: qi.id, tenNguoiTvgs: 'Kỹ sư tư vấn giám sát (giả lập)', tepId: holdFile.id,
  });
  result.chatLuong += 2;

  // 3. Mẫu thí nghiệm: bê tông (tuổi 7, 28), độ chặt nền, kéo thép theo lô vật liệu (GL-5d3). Kỹ thuật lấy mẫu, gửi, nhập kết quả;
  //    chỉ huy trưởng kết luận. Dự án thứ 3, 6, 9: mẫu bê tông không đạt → NCR.
  const tp = testPlan(s.index);
  const lots = (await call(t.quality, 'GET', `/du-an/${s.projectId}/ho-so-vat-lieu`)) as { id: string; vatTu: { ten: string } }[];
  const steelLot = lots.find((l) => /thép/i.test(l.vatTu?.ten ?? '')) ?? lots[0] ?? null;
  const itemOf = (typeMa: string) => items.find((i) => i.loaiThiNghiemId === typeOf(typeMa))?.id ?? null;
  const sample = async (typeMa: string, k: number, ago: number, extra: Json) => {
    const r = await call(t.engineer, 'POST', `/du-an/${s.projectId}/chat-luong/thi-nghiem`, {
      loaiThiNghiemId: typeOf(typeMa), mucKeHoachId: itemOf(typeMa), hangMucId: wbs(k).id, soHieuMau: `M-${s.code}-${typeMa.slice(7)}-${k + 1}`, ngayLayMau: day(-ago),
      viTriLayMau: located(k), lyTrinh: chainageText(lyTrinh + 120 * (k + 1)), phongThiNghiemHienTruong: true, nguoiLayMauId: engineerId, nguoiLayMau: 'Kỹ thuật hiện trường',
      tvgsChungKien: true, tenTvgs: 'Kỹ sư tư vấn giám sát (giả lập)', ...extra,
    });
    await call(t.engineer, 'POST', `/chat-luong/thi-nghiem/${r.id}/gui`);
    return r.id as string;
  };
  const enter = async (testId: string, values: string[], op: string, min: string, max: string | null, conclude: boolean) => {
    const view = await call(t.engineer, 'GET', `/chat-luong/thi-nghiem/${testId}`);
    const rows = (view.ketQua as { id: string; ngayDuKien: string | null }[]);
    for (const [i, row] of rows.entries()) {
      if (values[i] === undefined) continue;
      await call(t.engineer, 'PUT', `/chat-luong/thi-nghiem-ket-qua/${row.id}`, {
        giaTri: values[i], ngayCoKetQua: row.ngayDuKien && row.ngayDuKien.slice(0, 10) <= s.today ? row.ngayDuKien.slice(0, 10) : s.today, kieuSoSanh: op, yeuCauToiThieu: min, yeuCauToiDa: max, soPhieuKetQua: `PKQ-${s.code}-${testId.slice(0, 4)}-${i + 1}`,
      });
      if (!conclude) continue;
      const v = Number(values[i]);
      const ok = op === '>=' ? v >= Number(min) : v >= Number(min) && (max === null || v <= Number(max));
      // Kết quả tuổi sớm (7 ngày) chỉ để theo dõi: đạt hay không xét ở tuổi 28 ngày.
      const verdict = i < rows.length - 1 ? 'DAT' : ok ? 'DAT' : 'KHONG_DAT';
      if (i < rows.length - 1 && !ok) continue;
      const report = `PKQ-${s.code}-${testId.slice(0, 4)}-${i + 1}`;
      const file = await api.upload!('/tep', { doiTuong: 'QualityTest', doiTuongId: testId }, fakeFile('Phiếu kết quả thí nghiệm của phòng thí nghiệm hiện trường', [`Số phiếu: ${report}`, `Giá trị: ${values[i]}`]), t.engineer);
      await call(t.manager, 'POST', `/chat-luong/thi-nghiem-ket-qua/${row.id}/ket-luan`, { ketLuan: verdict, soPhieuKetQua: report, tepId: file.id });
    }
  };
  const concrete = await sample('GLC-TN-BT-NEN', 0, 32, { khoiLuongDaiDien: '42', donViKhoiLuong: 'm3', meTron: s.code === PLANT_PROJECT ? 'Theo vé giao trạm trộn (giả lập)' : null });
  await enter(concrete, [tp.strength[0], tp.strength[1]], '>=', '30', null, true);
  const compaction = await sample('GLC-TN-DO-CHAT', 1, 10, { khoiLuongDaiDien: '800', donViKhoiLuong: 'm3' });
  await enter(compaction, [tp.compaction], '>=', '95', null, true);
  const steel = await sample('GLC-TN-THEP-KEO', 0, 6, { hoSoVatLieuId: steelLot?.id ?? null });
  await enter(steel, ['432'], '>=', '400', null, s.index % 2 === 0); // dự án thứ 2, 4, 6…: đã có kết quả, chờ kết luận
  // Mẫu mới lấy, đang chờ kết quả.
  await sample('GLC-TN-DO-CHAT', 2, 1, { khoiLuongDaiDien: '800', donViKhoiLuong: 'm3' });
  result.chatLuong += 4;

  // 4. NCR từ mẫu bê tông không đạt: chỉ huy trưởng mở, kỹ thuật (người xử lý) phân tích, báo sửa; cán bộ chất lượng kiểm tra lại đạt.
  if (tp.fail) {
    const ncr = await call(t.manager, 'POST', `/du-an/${s.projectId}/chat-luong/ncr`, {
      tieuDe: `Cường độ bê tông ${wbs(0).name} không đạt C30 ở tuổi 28 ngày (giả lập)`, moTa: `Mẫu M-${s.code}-BT-NEN-1 đạt ${tp.strength[1]} MPa, yêu cầu ≥ 30 MPa (giả lập).`,
      viTri: located(0), hangMucId: wbs(0).id, mucDo: 'NGHIEM_TRONG', hanSua: day(10), nguon: { loai: 'THI_NGHIEM', id: concrete },
      nguonPhatHien: 'THI_NGHIEM', nguoiXuLyId: engineerId, lyTrinh: chainageText(lyTrinh + 120),
    });
    await call(t.engineer, 'PUT', `/chat-luong/ncr/${ncr.id}/phan-tich`, {
      nhomNguyenNhan: ['Vật liệu', 'Biện pháp thi công'], moTaNguyenNhan: 'Tỷ lệ nước/xi măng cao do trời mưa, bảo dưỡng chưa đủ ẩm (giả lập).', huongXuLy: 'SUA_CHUA',
      bienPhapKhacPhuc: 'Khoan lõi kiểm tra, gia cường theo thiết kế được duyệt (giả lập).', bienPhapPhongNgua: 'Kiểm soát độ sụt từng xe, che phủ khi mưa (giả lập).',
    });
    const ncrView = await call(t.engineer, 'GET', `/chat-luong/ncr/${ncr.id}`);
    const issueId = ncrView.tonTaiId ?? ncrView.tonTai?.id ?? ncrView.siteIssueId;
    await api.upload!('/tep', { doiTuong: 'SiteIssueFix', doiTuongId: issueId }, fakePhoto('Sau gia cường', 'an-toan', `an-toan:${issueId}`), t.engineer);
    await call(t.engineer, 'POST', `/ton-tai/${issueId}/da-sua`, { ghiChu: 'Đã gia cường theo phương án được duyệt (giả lập).' });
    await call(t.quality, 'POST', `/chat-luong/ncr/${ncr.id}/kiem-tra-lai`, { ketQua: 'DAT', ghiChu: 'Khoan lõi kiểm tra lại đạt (giả lập).' });
    result.chatLuong += 1;
  }

  // ================================================================ VẬN CHUYỂN
  const trucks = haulTrucksOf(s.data, s.code).map(machineOf).filter((x): x is string => Boolean(x));
  if (trucks.length) {
    const locations = (await call(t.equipment, 'GET', '/dia-diem-van-chuyen')) as { id: string; ma: string }[];
    const loc = async (ma: string, body: Json) => locations.find((l) => l.ma === `${ma}${sfx}`)?.id ?? (await call(t.equipment, 'POST', '/dia-diem-van-chuyen', { ma: `${ma}${sfx}`, ...body })).id as string;
    const toa = p?.toaDo ?? { viDo: 20, kinhDo: 105.8 };
    const site = await loc(`GLC-DD-${s.code}`, { ten: `Công trường ${p?.ten ?? s.code}`, loai: 'CONG_TRUONG', duAnId: s.projectId, lyTrinh: p?.lyTrinh?.tu ?? null, viDo: toa.viDo.toFixed(4), kinhDo: toa.kinhDo.toFixed(4) });
    const pit = await loc(`GLC-MO-${s.code}`, { ten: `Mỏ đất đắp ${p?.tinh ?? ''} (giả lập)`.trim(), loai: 'MO', viDo: (toa.viDo + 0.06).toFixed(4), kinhDo: (toa.kinhDo + 0.04).toFixed(4) });
    const dump = await loc(`GLC-BT-${s.code}`, { ten: `Bãi thải được chấp thuận ${p?.tinh ?? ''} (giả lập)`.trim(), loai: 'BAI_THAI', viDo: (toa.viDo - 0.03).toFixed(4), kinhDo: (toa.kinhDo + 0.02).toFixed(4) });
    await call(t.equipment, 'POST', '/tuyen-van-chuyen', { diemDiId: pit, diemDenId: site, cuLyKm: (7.5 + (s.index % 4)).toFixed(1), hieuLucTu: day(-60), coChieuVe: true, ghiChu: 'Đo theo đồng hồ xe (giả lập).' });
    await call(t.equipment, 'POST', '/tuyen-van-chuyen', { diemDiId: site, diemDenId: dump, cuLyKm: '4.2', hieuLucTu: day(-60), coChieuVe: true, ghiChu: 'Đo theo đồng hồ xe (giả lập).' });
    const materials = new Map(((await call(t.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const soil = materials.get(`GLC-VT-048${sfx}`) ?? null;
    const tripIds: string[] = [];
    let n = 0;
    for (const back of [2, 1]) {
      for (const [k, truck] of trucks.entries()) {
        for (const leg of [0, 1]) {
          n += 1;
          const start = new Date(`${day(-back)}T00:00:00.000Z`).getTime() + (1 + 2 * leg + k * 0.5) * hour; // 08:00 giờ Việt Nam trở đi
          const r = await call(t.engineer, 'POST', '/chuyen-xe', {
            maYeuCau: `gl8c-cx-${s.code}-${n}${sfx}`, xeMayId: truck, tenTaiXe: `Lái xe ${k + 1} (giả lập)`, ngay: day(-back), gioNhan: iso(new Date(start)), gioDo: iso(new Date(start + 0.75 * hour)),
            diemNhanId: leg === 0 ? pit : site, diemDoId: leg === 0 ? site : dump, vatTuId: leg === 0 ? soil : null, cachTinh: 'THUNG_XE', heSoDay: '0.9',
            ghiChu: leg === 0 ? 'Chở đất đắp K95 (giả lập)' : 'Chở đất thải hữu cơ ra bãi thải (giả lập)',
          });
          tripIds.push(r.id ?? r.chuyen?.id);
        }
      }
    }
    // Chỉ huy trưởng xác nhận, trừ chuyến cuối (còn nháp); chuyến áp chót bị hủy (ghi trùng).
    for (const [i, id] of tripIds.entries()) {
      if (i === tripIds.length - 1) continue;
      if (i === tripIds.length - 2) await call(t.manager, 'POST', `/chuyen-xe/${id}/huy`, { lyDo: 'Ghi trùng với chuyến trước (giả lập).' });
      else await call(t.manager, 'POST', `/chuyen-xe/${id}/xac-nhan`);
    }
    result.vanChuyen += tripIds.length;
  }

  // ================================================================ TRẠM TRỘN (dự án có trạm)
  if (s.code === PLANT_PROJECT) {
    const plant = ((await call(t.plant, 'GET', '/tram-tron')) as { id: string; ma: string }[]).find((x) => x.ma === `${PLANT_CODE}${sfx}`);
    if (plant) {
      const materials = new Map(((await call(t.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
      const mat = (ma: string) => materials.get(`${ma}${sfx}`)!;
      const design = MIX_DESIGNS[0];
      const batchIds: { id: string; qty: string }[] = [];
      for (const back of [1, 0]) {
        for (let k = 0; k < 4; k++) {
          const qty = '2.5';
          const off = back === 1 && k === 2; // mẻ lệch cấp phối: xi măng thừa 6%
          const at = new Date(`${day(-back)}T00:00:00.000Z`).getTime() + (0.5 + k * 0.4) * hour;
          const r = await call(t.plant, 'POST', `/tram-tron/${plant.id}/me-tron`, {
            so: `${day(-back).replace(/-/g, '').slice(2)}-${k + 1}`, thoiDiemTron: iso(new Date(at)), maCapPhoi: design.ma, khoiLuong: qty, doAm: '3.2',
            thanhPhan: design.thanhPhan.map(([ma, per]) => {
              const exact = Number(per) * Number(qty);
              return { vatTuId: mat(ma), thucCan: (ma === 'GLC-VT-003' && off ? exact * 1.06 : exact * (1 + ((k % 2) ? 0.004 : -0.003))).toFixed(3), soLo: `LO-TT-${ma.slice(-3)}-${day(-back)}` };
            }),
          });
          batchIds.push({ id: r.id, qty });
          if (r.trangThai === 'CAN_XU_LY') await call(t.plant, 'POST', `/me-tron/${r.id}/xu-ly`, { cachXuLy: 'Cân xi măng lệch do cảm biến; đã hiệu chỉnh cân, mẻ dùng cho bê tông lót móng (giả lập).' });
        }
      }
      result.tramTron += batchIds.length;
      // Vé giao: mỗi vé hai mẻ, có phiếu cân xe bồn; kỹ thuật dự án xác nhận nhận.
      const mixer = machineOf('GLC-MAY-054');
      const scale = machineOf('GLC-MAY-048');
      for (let v = 0; v < 4; v++) {
        const pair = batchIds.slice(v * 2, v * 2 + 2);
        const back = v < 2 ? 1 : 0;
        const out = new Date(`${day(-back)}T00:00:00.000Z`).getTime() + (2 + v * 0.6) * hour;
        let weighId: string | null = null;
        if (scale) {
          const w = await call(t.plant, 'POST', '/phieu-can', {
            so: `PC-${day(-back).replace(/-/g, '')}-${v + 1}${sfx}`, canMayId: scale, xeMayId: mixer, bienSoXe: '24C-000.0' + (v + 1) + ' (giả lập)', canVao: (24.8 + v * 0.1).toFixed(3), canRa: '12.600',
            gioVao: iso(new Date(out - 0.2 * hour)), gioRa: iso(new Date(out - 0.05 * hour)),
          });
          weighId = w.id;
        }
        const ticket = await call(t.plant, 'POST', `/tram-tron/${plant.id}/ve-giao`, {
          maYeuCau: `gl8c-vg-${v + 1}${sfx}`, me: pair.map((b) => ({ meId: b.id, khoiLuong: b.qty })), xeMayId: mixer, tenTaiXe: 'Lái xe bồn (giả lập)', phieuCanId: weighId,
          gioDi: iso(new Date(out)), duAnId: s.projectId, hangMucId: wbs(v).id, viTri: located(v), maMauThiNghiem: v === 0 ? `M-${s.code}-BT-NEN-1` : null, ghiChu: 'Bê tông C30 đổ kết cấu (giả lập)',
        });
        result.tramTron += 1;
        if (v === 3) continue; // vé cuối chưa nhận
        await call(t.engineer, 'POST', `/ve-giao/${ticket.id}/nhan`, v === 1
          ? { khoiLuongNhan: '4.5', khoiLuongLoai: '0.5', lyDoLoai: 'QUA_GIO', ghiChuLoai: 'Xe đến chậm do tắc đường, phần cuối bị loại (giả lập).', gioDen: iso(new Date(out + 1.8 * hour)) }
          : { khoiLuongNhan: '5', gioDen: iso(new Date(out + 0.8 * hour)) });
      }
      // Gom tiêu hao nguyên liệu của hôm qua (sinh phiếu xuất kho trạm).
      await call(t.plant, 'POST', `/tram-tron/${plant.id}/gom-tieu-hao`, { ngay: day(-1) });
    }
  }
  return result;
}

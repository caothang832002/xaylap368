// GL-3 (docs/59 mục 1–3): nạp bộ dữ liệu "công ty giả lập" (data/gia-lap/cong-ty-gia-lap.json) QUA API bằng đúng vai trò
// từng bước, như bộ M1 và bộ toàn chuỗi — mọi quy tắc nghiệp vụ, phân quyền, người lập không tự duyệt, SUB-01 đều được áp.
//
// Nạp TỪNG PHẦN có giới hạn thời gian (docs/59 mục 1): bản chạy thử gọi lệnh nạp lúc ứng dụng đang tắt, nên mỗi lần chạy chỉ
// nạp tối đa `budgetMs` (mặc định 180 giây ở lệnh nạp), đánh dấu phần đã nạp, lần sau nạp tiếp. Mỗi PHẦN là một đơn vị:
//   khung:doi-tac, khung:nguoi-dung, khung:vat-tu, khung:nhan-cong, khung:may (danh mục chung), rồi du-an:<mã dự án> (20 phần).
// Phần đang làm thì làm cho xong (không cắt giữa chừng), hết giờ thì không bắt đầu phần mới. Lần chạy nào cũng làm ít nhất
// một phần, để chắc chắn tiến lên. Đã nạp đủ thì lần sau bỏ qua ngay.
//
// Chạy lại không nhân đôi: phần đã đánh dấu thì bỏ qua; phần danh mục làm lại được (bỏ qua mã đã có); phần dự án bị ngắt giữa
// chừng (dự án đã có mà chưa đánh dấu) thì KHÔNG nạp lại, ghi vào `dangDo` để người chạy thử biết (không đoán, không xóa).
//
// Phần này chỉ là KHUNG (người dùng, đối tác, danh mục vật tư – máy – tổ đội – công nhân, đơn giá công, 20 dự án, hạng mục, BOQ,
// hợp đồng, liên danh, giao thầu, tạm ứng, bảo lãnh, nhân sự chủ chốt). Phần vận hành (GL-4) và tiền – hồ sơ (GL-5) thêm phần
// mới cùng cơ chế. Không bật quy tắc pháp lý nào, không đổi trạng thái đối chiếu nào. Chỉ dữ liệu GIẢ trong data/gia-lap/.
import { formatQuantity, parseQuantity } from '../money/money.js';
import { loadTemplates } from '../config-templates/template-schema.js';
import { resolveDate, type ApiClient } from './fake-data-loader.js';
import { loadProjectProcurement, PROCUREMENT_TRADES } from './fake-company-procurement.js';
import { chainageMeters, loadProjectDocs, loadProjectMedia } from './fake-company-media.js';
import { loadProjectTechDocs } from './fake-company-tech-docs.js';
import { loadProjectSiteOps, loadSiteOpsCompany, SITE_OPS_COMPANY_UNIT } from './fake-company-site-ops.js';
import { capabilityUnits, loadCapabilityCompany, loadCapabilityProject, type CapabilityContext } from './fake-company-capability.js';
import { COLLAB_COMPANY_UNIT, loadCompanyCollab, loadProjectCollab } from './fake-company-collab.js';
import { loadCompanyOffice, loadCompanyOfficeTail, loadProjectOffice, OFFICE_FORM_CODES, OFFICE_KPI_CODES, officeFormCode, officeKpiCode, type OfficeContext, type OfficeUser } from './fake-company-office.js';
import { financeUnits, loadFinanceUnit } from './fake-company-finance.js';
import { buildMspXml, type MspRange } from './fake-msp-xml.js';
import { changeStates, loadProjectChanges } from './fake-company-changes.js';
import { loadProjectFieldwork } from './fake-company-fieldwork.js';
import { cameraProjects, loadProjectCamera } from './fake-company-camera.js';
import { loadProjectMaterialLots, type LotSource } from './fake-company-materials.js';
import { GD25B_UNIT, missingExternalAccounts, openSupplierRfq } from './fake-company-gd25b.js';
import { addPendingInvoice, addRequisition, GY0040C_NOTES, GY0040C_UNIT, missingPhases, rejectedOnly } from './fake-company-gy0040c.js';
import { GY0042B_UNIT, openInvoiceApprovals } from './fake-company-gy0042b.js';
import { loadOtherCosts, loadClosedSubcontractMoney, loadProjectMoney, loadSubcontractMoney, type MoneyActors } from './fake-company-money.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** Khóa AppSetting lưu tiến độ nạp (sổ ghi chép của lệnh nạp, không phải dữ liệu nghiệp vụ). */
export const COMPANY_PROGRESS_KEY = 'seed.congTyGiaLap';

export interface CompanyProgress {
  /** Các phần đã nạp xong. */
  daNap: string[];
  /** Phần dự án bị ngắt giữa chừng ở lần trước (dự án đã có, chưa đánh dấu): không nạp lại. */
  dangDo: string[];
  /** Phần đang làm (để biết lần trước có bị ngắt không). */
  dangLam: string | null;
  /** GD-21c: các phần dở dang đã cho thử lại một lần (xem `RETRY_DANG_DO_ONCE`). */
  daThuLai?: string[];
}

/**
 * GD-21c: phần dở dang được thử lại đúng một lần vì phần đó nay nạp tiếp được sau lần hỏng. `van-phong:cong-ty` trên máy chạy thử bị
 * xếp dở dang (lượt 17:41 ngày 15/12, bản trước khi có `loadCompanyOfficeTail`) nên thiếu biểu mẫu, văn thư, họp giao ban công ty.
 * Phần này tự nhận biết đã làm đủ (có biểu mẫu thì trả DANG_DO), nên thử lại không tạo trùng.
 * GY-0040d: phần GY-0040c dừng ở bước duyệt đề xuất (lượt 01:44 ngày 24/12) vì máy chạy thử dùng bảng hạn mức của bộ cấu hình mẫu 368.
 * Mỗi bước của phần này tự nhận việc đã làm.
 */
export const RETRY_DANG_DO_ONCE = ['van-phong:cong-ty', GY0040C_UNIT] as const;

export interface ProgressStore {
  read(): Promise<CompanyProgress | null>;
  write(progress: CompanyProgress): Promise<void>;
}

export interface CompanyLoadOptions {
  today: Date;
  /** Hậu tố mã, tên đăng nhập (bài kiểm thử dùng để không trùng); lệnh nạp thật để trống. */
  suffix: string;
  password: string;
  /** Giới hạn thời gian một lần chạy (mili giây). */
  budgetMs: number;
  /** Đồng hồ (bài kiểm thử thay được). */
  now?: () => number;
  log?: (message: string) => void;
  /**
   * GL-8e: khóa hai kỳ quản trị (cách đây 6 và 5 tháng) rồi chốt hiệu quả hai tháng đó. Kỳ quản trị là của toàn công ty (không theo
   * hậu tố), khóa thì chặn ghi chứng từ vào tháng đó — chỉ lệnh nạp bật; bài kiểm thử dùng chung cơ sở dữ liệu nên để tắt.
   */
  khoaKyQuanTri?: boolean;
}

export interface CompanyStepResult {
  daNapLanNay: string[];
  conLai: string[];
  dangDo: string[];
  xong: boolean;
}

// Tên hiển thị của mã nghề, mã loại máy trong tệp dữ liệu (danh mục nghề, loại máy là cấu hình của 368 — lệnh nạp chỉ THÊM
// tên còn thiếu vào danh mục, không xóa, không đổi tên mục 368 đã có).
const TRADE_NAMES: Record<string, string> = {
  NE: 'Thợ nề', BE_TONG: 'Thợ bê tông', COT_THEP: 'Thợ sắt', COP_PHA: 'Thợ cốp pha', LAI_MAY: 'Lái máy', PHU: 'Lao động phổ thông',
  HAN: 'Thợ hàn', KHOAN_COC: 'Thợ khoan cọc', DIEN: 'Thợ điện',
};
const MACHINE_TYPE_NAMES: Record<string, string> = {
  MAY_DAO: 'Máy đào', MAY_UI: 'Máy ủi', LU_RUNG: 'Máy lu', LU_LOP: 'Máy lu', MAY_RAI: 'Máy rải', O_TO_TU_DO: 'Ô tô tự đổ', CAN_CAU: 'Cần cẩu',
  KHOAN_COC: 'Máy khoan cọc nhồi', TRAM_TRON: 'Trạm trộn', MAY_PHAT: 'Trạm phát điện', XE_BON: 'Xe bồn', BOM_BT: 'Máy bơm bê tông',
};
export const tradeName = (code: string) => TRADE_NAMES[code] ?? code;
export const machineTypeName = (code: string) => MACHINE_TYPE_NAMES[code] ?? code;

/** Đơn giá máy của 368 có hiệu lực từ ngày này (ngày cố định trước mọi hợp đồng của bộ dữ liệu). */
const MACHINE_RATE_FROM = '2024-01-01';

/** GL-3: giới hạn thời gian một lần nạp bộ công ty giả lập (giây), biến SEED_CONG_TY_GIAY, mặc định 180. */
export function companyBudgetMs(value: string | undefined): number {
  const seconds = value === undefined || value.trim() === '' ? 180 : Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error(`SEED_CONG_TY_GIAY phải là số giây không âm (đang là "${value}").`);
  return Math.round(seconds * 1000);
}

/**
 * KT-VT-6 (issue #53): tài khoản kiêm nhiệm nạp được với bộ dữ liệu này — mọi dự án ghi cho tài khoản đều có trong `duAn` của bộ
 * (bài kiểm thử nạp một phần dự án thì bỏ tài khoản có dự án ngoài phần đó).
 */
export function multiRoleAccountsOf(data: Json): Json[] {
  const codes = new Set((data.duAn ?? []).map((p: Json) => p.ma));
  return (data.kiemNhiem ?? []).filter((u: Json) => (u.vaiTro as Json[]).every((r: Json) => (r.duAn as string[]).every((c) => codes.has(c))));
}

/** Thứ tự các phần của bộ khung. */
/**
 * Tiền tố các phần nạp theo dự án (sau phần `du-an:`): dự án bị ngắt giữa chừng (dở dang) thì các phần này của dự án đó cũng bỏ qua.
 * Thêm phần mới theo dự án thì thêm tiền tố vào đây, mỗi dòng một tiền tố.
 */
export const PROJECT_UNIT_PREFIXES = [
  'van-hanh:', 'tien-do:', 'cham-cong:', 'kho:', 'bo-sung:', 'tien-do-msp:', 'tien:', 'tien-ncc:', 'tien-thau-phu:', 'chi-phi:', 'thay-doi:',
  'hien-truong:', 'vat-lieu:', 'chi-thau-phu:',
  'mua-hang:', // GL-8a
  'anh:', // GL-8b
  'cong-truong:', // GL-8c
  'van-phong:', // GL-8d
  'tai-chinh:', // GL-8e
  'cong-tac:', // GD-22a
  'camera:', // GD-22d
  'ho-so-ky-thuat:', // GD-22b
  'nang-luc:', // GD-22c
] as const;

/** Tiền tố các phần nạp từ đợt GL-8 trở đi (luôn nối sau cùng). Thêm đợt mới thì thêm tiền tố vào đây. */
export const LATE_UNIT_PREFIXES = ['mua-hang:', 'anh:', 'cong-truong:', 'van-phong:', 'tai-chinh:', 'cong-tac:' /* GD-22a */, 'camera:' /* GD-22d */, 'ho-so-ky-thuat:' /* GD-22b */, 'nang-luc:' /* GD-22c */, 'bo-sung-gd25b:' /* GD-25b */, 'bo-sung-gy0023:' /* GY-0023c */, 'bo-sung-gy0040c:' /* GY-0040c */, 'bo-sung-gy0042:' /* GY-0042 */, 'bo-sung-gy0042b:' /* GY-0042b */] as const;

/**
 * Các phần nạp từ đợt GL-8 trở đi. Bài kiểm thử dùng hàm này thay cho danh sách viết cứng, để thêm đợt dữ liệu mới không phải sửa lại
 * thứ tự ở nhiều bài kiểm thử; bài kiểm thử phần cũ dùng để đánh dấu các phần này đã nạp (bỏ qua).
 */
export function lateUnits(units: readonly string[]): string[] {
  return units.filter((u) => LATE_UNIT_PREFIXES.some((x) => u.startsWith(x)));
}

/**
 * GY-0042 (phiếu góp ý 24/12): phần nạp bù tài khoản Ban điều hành khu vực giả lập thêm vào tệp cho các cụm còn thiếu (NA, cụm 3, cụm 4).
 * Máy chạy thử đã nạp xong mọi phần thì không còn phần GL-8 nào chạy để bổ sung tài khoản; phần này là phần mới nên lượt nạp kế tiếp
 * chạy nó, và bước bổ sung tài khoản trước phần GL-8 đầu tiên tạo tài khoản, gán vai trò theo dự án còn thiếu (chỉ thêm, không trùng).
 */
export const GY0042_UNIT = 'bo-sung-gy0042:cong-ty';

/** GY-0023c: phần nạp bù hồ sơ mẫu (một phần cho mọi dự án có phần tiền). */
export const GY0023_UNIT = 'bo-sung-gy0023:cong-ty';

export function companyUnits(data: Json): string[] {
  return [
    'khung:doi-tac', 'khung:nguoi-dung', 'khung:vat-tu', 'khung:nhan-cong', 'khung:may', ...data.duAn.map((p: Json) => `du-an:${p.ma}`),
    // GL-4: phần vận hành — kho tổng, rồi mỗi dự án có kho công trình (đang thi công hoặc tạm dừng).
    'van-hanh:kho-tong', ...operatingProjects(data).map((p: Json) => `van-hanh:${p.ma}`),
    // GL-4b: tiến độ có baseline và dự toán nội bộ cho dự án đang thi công. Phần mới luôn NỐI SAU để máy đã nạp dở vẫn nạp tiếp.
    ...data.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG').map((p: Json) => `tien-do:${p.ma}`),
    // GL-4c: số đồng hồ ban đầu, kế hoạch bảo dưỡng, máy đang sửa (toàn công ty), rồi chấm công – ca máy – nhiên liệu từng dự án.
    'cham-cong:may', ...operatingProjects(data).map((p: Json) => `cham-cong:${p.ma}`),
    // GL-4d: kho của các dự án có kho công trình (định mức, đề xuất, mua, nhập, chuyển từ kho tổng, xuất, vượt định mức).
    ...operatingProjects(data).map((p: Json) => `kho:${p.ma}`),
    // GL-4e: máy đã nạp từ trước khi tệp có thêm tài khoản (kỹ thuật hiện trường HP-01, QN-01, LC-01) — thêm tài khoản, vai trò theo dự
    // án, rồi nhật ký và thẻ chấm công cho dự án còn thiếu. Máy nạp mới thì các phần này không còn gì để làm (bỏ qua).
    'bo-sung:tai-khoan', ...operatingProjects(data).map((p: Json) => `bo-sung:${p.ma}`),
    // GL-4f: dự án đang thi công có `kichBan.nhapTienDoTuMsp` nhập bản tiến độ thứ hai từ tệp XML Microsoft Project (nháp).
    ...mspProjects(data).map((p: Json) => `tien-do-msp:${p.ma}`),
    // GL-5: phần tiền của dự án đang thi công — nghiệm thu, kỳ thanh toán nhiều trạng thái, hóa đơn, thu tiền (có nợ quá hạn).
    ...moneyProjects(data).map((p: Json) => `tien:${p.ma}`),
    // GL-5b: phần tiền của dự án không có nhật ký — hoàn thành bảo hành, quyết toán, tạm dừng (khối lượng theo BOQ).
    ...closedMoneyProjects(data).map((p: Json) => `tien:${p.ma}`),
    // GL-5c: hóa đơn nhà cung cấp theo đơn mua đã nhập (GL-4d) và chi trả, cho các dự án có kho công trình.
    ...supplierProjects(data).map((p: Json) => `tien-ncc:${p.ma}`),
    // GL-5c2: kỳ thanh toán hợp đồng giao thầu của dự án đang thi công có nhật ký (sau phần tiền nhận thầu của dự án đó).
    ...moneyProjects(data).filter((p: Json) => (p.hopDongGiaoThau ?? []).length > 0).map((p: Json) => `tien-thau-phu:${p.ma}`),
    // GL-5c3: chi phí chung công trường (ghi tay của kế toán) theo dự toán nội bộ của dự án đang thi công (sau phần tiến độ – dự toán).
    ...data.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG').map((p: Json) => `chi-phi:${p.ma}`),
    // GL-5d: phát sinh và gia hạn ở các trạng thái của dự án có phần tiền (PL-13 đã xác nhận ở phần tiền nên gửi được).
    ...moneyProjects(data).map((p: Json) => `thay-doi:${p.ma}`),
    // GL-5d2: đề trình, tồn tại hiện trường ở các trạng thái của dự án có phần tiền (đang thi công, có nhật ký).
    ...moneyProjects(data).map((p: Json) => `hien-truong:${p.ma}`),
    // GL-5d3: hồ sơ vật liệu theo lô (PL-06) cho phiếu nhập, điều chuyển về kho công trình của dự án có phần tiền.
    ...moneyProjects(data).map((p: Json) => `vat-lieu:${p.ma}`),
    // GD-10b: kỳ thanh toán và chi trả thầu phụ của dự án đã đóng có hợp đồng giao thầu (sau phần tiền nhận thầu GL-5b của dự án đó).
    ...closedSubcontractProjects(data).map((p: Json) => `chi-thau-phu:${p.ma}`),
    // GY-0002b: cây đơn vị theo mẫu cấu hình và nhân viên giả lập thuộc đơn vị (nối tài khoản cùng mã nhân viên). Nối sau cùng.
    ...(data.donVi ? ['to-chuc:don-vi'] : []),
    // KT-VT-6 (issue #53): tài khoản kiêm nhiệm (vai trò khác nhau ở dự án khác nhau) cho bộ kiểm thử vai trò. Nối sau cùng.
    ...(multiRoleAccountsOf(data).length > 0 ? ['kiem-nhiem:tai-khoan'] : []),
    // GL-8a: chuỗi mua hàng đầy đủ (đề xuất → hỏi giá → ba báo giá → chọn → đơn mua → nhập, kiểm nhận → hóa đơn → đánh giá). Nối sau cùng.
    ...supplierProjects(data).map((p: Json) => `mua-hang:${p.ma}`),
    // GL-8b: ảnh và bản vẽ (bản vẽ có phiên bản, ảnh 360, flycam, hồ sơ dự án, tem vị trí, album). Nối sau cùng.
    ...moneyProjects(data).map((p: Json) => `anh:${p.ma}`),
    // GL-8c: công trường — an toàn, chất lượng, vận chuyển, trạm trộn, môi trường (danh mục toàn công ty trước). Nối sau cùng.
    SITE_OPS_COMPANY_UNIT, ...moneyProjects(data).map((p: Json) => `cong-truong:${p.ma}`),
    // GL-8d: phần văn phòng (nhân sự, chỉ tiêu, biểu mẫu, văn thư, họp) toàn công ty, rồi từng dự án có phần tiền. Nối sau cùng.
    ...(moneyProjects(data).length > 0 ? ['van-phong:cong-ty', ...moneyProjects(data).map((p: Json) => `van-phong:${p.ma}`)] : []),
    // GL-8e: kế toán, dự thầu, bảo hiểm, thiết bị, công cụ dụng cụ, bảo hành (phần toàn công ty rồi từng dự án). Nối sau cùng.
    ...financeUnits(data, moneyProjects(data).map((p: Json) => p.ma)),
    // GD-22a: cộng tác — tin nhắn, chuyển giao việc, sổ nội bộ (nhóm lãnh đạo công ty trước, rồi từng dự án có phần tiền). Nối sau cùng.
    ...(moneyProjects(data).length > 0 ? [COLLAB_COMPANY_UNIT, ...moneyProjects(data).map((p: Json) => `cong-tac:${p.ma}`)] : []),
    // GD-22d: camera giả lập (máy phân tích, ba camera, sự kiện một tuần, hồ sơ pháp lý đủ) cho dự án ghi trong tệp camera. Nối sau cùng.
    ...cameraProjects(data).map((p: Json) => `camera:${p.ma}`),
    // GD-22b: mô hình BIM, ghim lỗi trên ảnh 360 mặc định, hồ sơ hoàn thành của dự án có phần tiền (sau ảnh GL-8b). Nối sau cùng.
    ...moneyProjects(data).map((p: Json) => `ho-so-ky-thuat:${p.ma}`),
    // GY-0023c: hồ sơ mẫu cho dự án tạo trước khi có thư mục hồ sơ (phần anh: đã nạp nhưng bỏ qua hồ sơ). Dự án đủ hồ sơ thì không làm gì.
    ...(moneyProjects(data).length > 0 ? [GY0023_UNIT] : []),
    // GY-0042: tài khoản Ban điều hành khu vực cho cụm còn thiếu (trước GY-0040c để phần đó tìm được người duyệt cấp 1 theo bảng mẫu 368).
    GY0042_UNIT,
    // GY-0040c: ghi giai đoạn cho dự án còn trống; thêm đề xuất vật tư, hóa đơn chờ xử lý để thử tiếp (fake-company-gy0040c.ts).
    GY0040C_UNIT,
    // GY-0042b: sau GY-0040c để hóa đơn phần đó vừa thêm cũng được xét.
    GY0042B_UNIT,
    // GD-25b: tài khoản ngoài thêm vào tệp sau khi máy đã nạp dự án, yêu cầu báo giá đang nhận cho nhà cung cấp (fake-company-gd25b.ts).
    // Đặt trước phần năng lực để phần năng lực vẫn là phần cuối như bài kiểm thử GD-22c; máy đã nạp xong vẫn nạp phần này ở lượt sau.
    GD25B_UNIT,
    // GD-22c: kho hồ sơ năng lực, trạm trộn thứ hai cấp bê tông và chuyến xe cho các dự án Nghệ An. Nối sau cùng.
    ...capabilityUnits(data),
  ];
}

/**
 * GY-0002b (docs/66 mục 1; docs/67 mục 3.2): mã đơn vị (theo mẫu cấu hình) của một nhân viên giả lập, tra theo bảng `donVi` của tệp dữ liệu:
 * theoMaNhanVien → công trường theo dự án đầu tiên (theoDuAn) → theoPhongBan. Không có trong bảng thì báo lỗi rõ (không đoán).
 */
export function employeeUnitCode(data: Json, employee: Json): string {
  const map = data.donVi;
  const code = map.theoMaNhanVien?.[employee.ma]
    ?? (employee.khoi === 'CONG_TRUONG' && employee.duAn?.length ? map.theoDuAn?.[employee.duAn[0]] : undefined)
    ?? map.theoPhongBan?.[employee.phongBan];
  if (!code) throw new Error(`Bảng donVi của bộ giả lập chưa ánh xạ nhân viên ${employee.ma} (phòng ban ${employee.phongBan}).`);
  return code;
}

/** Dự án nhập thêm bản tiến độ từ tệp XML Microsoft Project (GL-4f): đang thi công và có `kichBan.nhapTienDoTuMsp`. */
export function mspProjects(data: Json): Json[] {
  return data.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG' && p.kichBan?.nhapTienDoTuMsp === true);
}

/** Dự án có phần tiền (GL-5): đang thi công, có kỳ thanh toán trong kịch bản và có kỹ thuật hiện trường (có nhật ký). */
export function moneyProjects(data: Json): Json[] {
  return data.duAn.filter(
    (p: Json) => p.giaiDoan === 'DANG_THI_CONG' && (p.kichBan?.soKyThanhToan ?? 0) > 0 && data.nguoiDung.some((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma)),
  );
}

/** Giai đoạn dự án có phần tiền nhưng không có nhật ký (GL-5b). */
const CLOSED_MONEY_STAGES = new Set(['HOAN_THANH_BAO_HANH', 'QUYET_TOAN', 'TAM_DUNG']);

/** Dự án có phần tiền theo BOQ (GL-5b): hoàn thành bảo hành, quyết toán, tạm dừng và có kỳ thanh toán trong kịch bản. */
export function closedMoneyProjects(data: Json): Json[] {
  return data.duAn.filter((p: Json) => CLOSED_MONEY_STAGES.has(p.giaiDoan) && (p.kichBan?.soKyThanhToan ?? 0) > 0);
}

/** GD-10b: dự án đã đóng có phần tiền (GL-5b) và có hợp đồng giao thầu — có phần chi trả thầu phụ `chi-thau-phu:<mã>`. */
export function closedSubcontractProjects(data: Json): Json[] {
  return closedMoneyProjects(data).filter((p: Json) => (p.hopDongGiaoThau ?? []).length > 0);
}

/**
 * GL-5b: dự án đã đóng không còn chỉ huy trưởng, kỹ thuật hiện trường riêng trong tệp. Hồ sơ nghiệm thu – thanh toán của dự án đó do
 * chỉ huy trưởng, kỹ thuật hiện trường của dự án đang thi công đầu tiên CÙNG giám đốc dự án (cùng cụm) lập (phiên tự động quyết);
 * lệnh nạp gán thêm vai trò theo dự án cho hai người này ở dự án đã đóng. Trả về mã dự án tham chiếu.
 */
export function closedMoneyReference(data: Json, code: string): string {
  const internal = data.nguoiDung.filter((u: Json) => !u.taiKhoanNgoai && !u.toanCongTy);
  const director = internal.find((u: Json) => u.vaiTro === 'GIAM_DOC_DU_AN' && u.duAn.includes(code));
  const hasRole = (role: string, m: string) => internal.some((u: Json) => u.vaiTro === role && u.duAn.includes(m));
  // Kỹ thuật hiện trường chỉ có ở dự án đang thi công (bộ sinh GL-1), nên dự án có đủ hai vai trò là dự án đang thi công.
  const candidates = internal.filter((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG').flatMap((u: Json) => u.duAn as string[]);
  const ok = (m: string) => m !== code && hasRole('KY_THUAT_HIEN_TRUONG', m) && hasRole('CHI_HUY_TRUONG', m);
  const ref = ((director?.duAn ?? []) as string[]).find(ok) ?? candidates.find(ok);
  if (!ref) throw new Error(`Bộ dữ liệu giả lập không có dự án nào có chỉ huy trưởng và kỹ thuật hiện trường để lập hồ sơ của ${code}.`);
  return ref;
}

/**
 * GL-5b: khoảng thi công đã nghiệm thu của dự án đã đóng. Hoàn thành/quyết toán: từ ngày hiệu lực hợp đồng đến hết thời hạn hợp đồng.
 * Tạm dừng: đến ngày ứng với `tienDoKeHoachPhanTram` thời hạn (lúc dừng), khối lượng `tienDoThucTePhanTram`. Ngày cuối không quá hôm qua.
 * Mọi kỳ đều chốt, kể cả dự án tạm dừng (phiên tự động quyết): dự án dừng đã lâu mà còn kỳ "đã gửi" thì quá hạn thanh toán từ lâu,
 * trái kịch bản `noQuaHan: false` của tệp.
 */
export function closedPlan(p: Json, today: string) {
  const h = p.hopDongNhanThau;
  const T = h.thoiHanNgay ?? 360;
  const paused = p.giaiDoan === 'TAM_DUNG';
  const span = paused ? Math.max(1, Math.floor((T * (p.kichBan.tienDoKeHoachPhanTram ?? 100)) / 100)) : T;
  const to = addDays(h.ngayHieuLuc, span - 1);
  const yesterday = addDays(today, -1);
  return {
    from: h.ngayHieuLuc,
    to: to < yesterday ? to : yesterday,
    donePct: paused ? (p.kichBan.tienDoThucTePhanTram ?? 0) : 100,
    allClosed: true,
  };
}

/** Dự án có đơn mua nhập kho ở GL-4d (dự án có kho công trình, có kỹ thuật hiện trường và nhật ký) — có phần nhà cung cấp GL-5c. */
export function supplierProjects(data: Json): Json[] {
  return operatingProjects(data).filter((p: Json) => (p.kichBan?.soNgayNhatKy ?? 0) > 0 && data.nguoiDung.some((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma)));
}

/**
 * GL-5c: ngày hóa đơn nhà cung cấp, hạn trả, ngày chi của một đơn mua đã nhập kho. Hóa đơn 3 ngày sau ngày đơn (không quá hôm nay);
 * hạn 30 ngày (theo điều khoản đơn mua giả lập). Dự án có tình huống `NHA_CUNG_CAP_CHO_TRA`: hạn 5 ngày, đã qua mà chưa chi (đến hạn
 * chưa trả). Dự án khác: chi đủ 7 ngày sau ngày hóa đơn (không quá hôm nay). Phiên tự động quyết.
 */
export function supplierInvoicePlan(orderDay: string, today: string, waiting: boolean): { ngay: string; han: string; ngayChi: string | null } {
  const ngay = minIso(addDays(orderDay, 3), today);
  if (waiting) {
    const han = minIso(addDays(ngay, 5), addDays(today, -1));
    return { ngay, han: han < ngay ? ngay : han, ngayChi: null };
  }
  return { ngay, han: addDays(ngay, 30), ngayChi: minIso(addDays(ngay, 7), today) };
}
const minIso = (a: string, b: string) => (a < b ? a : b);

/** Tên bản tiến độ nhập từ tệp (dấu hiệu đã làm khi chạy lại). */
export const mspScheduleName = (code: string) => `Tiến độ nhập từ Microsoft Project ${code} (giả lập)`;

/** Dự án có phần vận hành: dự án có kho công trình trong tệp dữ liệu (đang thi công hoặc tạm dừng). */
export function operatingProjects(data: Json): Json[] {
  const withStore = new Set(data.kho.filter((k: Json) => k.duAn).map((k: Json) => k.duAn));
  return data.duAn.filter((p: Json) => withStore.has(p.ma));
}

export async function loadCompanyStep(api: ApiClient, adminToken: string, data: Json, opts: CompanyLoadOptions, store: ProgressStore): Promise<CompanyStepResult> {
  const now = opts.now ?? Date.now;
  const log = opts.log ?? (() => undefined);
  const started = now();
  const progress: CompanyProgress = { daNap: [], dangDo: [], dangLam: null, ...((await store.read()) ?? {}) };
  if (progress.dangLam) log(`Lần nạp trước bị ngắt khi đang làm phần ${progress.dangLam}.`);
  for (const unit of RETRY_DANG_DO_ONCE) {
    if (!progress.dangDo.includes(unit) || (progress.daThuLai ?? []).includes(unit)) continue;
    progress.dangDo = progress.dangDo.filter((u) => u !== unit);
    progress.daThuLai = [...(progress.daThuLai ?? []), unit];
    log(`Thử lại một lần phần dở dang ${unit} (nay nạp tiếp được).`);
    await store.write(progress);
  }
  const units = companyUnits(data);
  const ctx = new CompanyContext(api, adminToken, data, opts);
  const doneNow: string[] = [];

  for (const unit of units) {
    if (progress.daNap.includes(unit) || progress.dangDo.includes(unit)) continue;
    if (doneNow.length > 0 && now() - started >= opts.budgetMs) break;
    // Phần vận hành, tiến độ của dự án có khung dở dang: không nạp (dữ liệu khung chưa đủ).
    const projectOf = unit.includes(':') ? unit.slice(unit.indexOf(':') + 1) : '';
    if (PROJECT_UNIT_PREFIXES.some((x) => unit.startsWith(x)) && progress.dangDo.includes(`du-an:${projectOf}`)) {
      progress.dangDo.push(unit);
      await store.write(progress);
      continue;
    }
    progress.dangLam = unit;
    await store.write(progress);
    let outcome: 'XONG' | 'DANG_DO';
    try {
      outcome = await ctx.run(unit);
    } catch (e) {
      // GD-21c: một phần GL-8 hỏng (dữ liệu máy chạy thử nạp từ bản tệp cũ) từng làm dừng cả lượt nạp mỗi 15 phút, các phần sau không
      // bao giờ vào. Chỉ với các phần GL-8 (độc lập nhau): ghi lỗi rõ, xếp vào dở dang (không nạp lại), nạp tiếp phần sau. Phần cũ vẫn
      // dừng lượt nạp như trước. Bài kiểm thử vẫn bắt được vì kiểm `dangDo` rỗng.
      if (!LATE_UNIT_PREFIXES.some((x) => unit.startsWith(x))) throw e;
      log(`LỖI phần ${unit} (xếp dở dang, nạp tiếp phần sau): ${e instanceof Error ? e.message : String(e)}`);
      progress.dangDo.push(unit);
      progress.dangLam = null;
      await store.write(progress);
      continue;
    }
    if (outcome === 'DANG_DO') {
      progress.dangDo.push(unit);
      log(`Phần ${unit}: dự án đã có trong cơ sở dữ liệu nhưng chưa nạp xong ở lần trước — bỏ qua, không nạp lại.`);
    } else {
      progress.daNap.push(unit);
      doneNow.push(unit);
      log(`Đã nạp phần ${unit}.`);
    }
    progress.dangLam = null;
    await store.write(progress);
  }
  const remaining = units.filter((u) => !progress.daNap.includes(u) && !progress.dangDo.includes(u));
  return { daNapLanNay: doneNow, conLai: remaining, dangDo: [...progress.dangDo], xong: remaining.length === 0 };
}

/** Kho tiến độ trong bộ nhớ (bài kiểm thử). */
export function memoryProgressStore(): ProgressStore & { value: CompanyProgress | null } {
  const store = {
    value: null as CompanyProgress | null,
    read: async () => (store.value ? structuredClone(store.value) : null),
    write: async (p: CompanyProgress) => {
      store.value = structuredClone(p);
    },
  };
  return store;
}

class CompanyContext {
  private readonly sfx: string;
  private partnerIds: Map<string, string> | null = null;
  private userIds: Map<string, string> | null = null;
  private lateAccountsChecked = false;
  private readonly tokens = new Map<string, string>();

  constructor(
    private readonly api: ApiClient,
    private readonly admin: string,
    private readonly data: Json,
    private readonly opts: CompanyLoadOptions,
  ) {
    this.sfx = opts.suffix;
  }

  private call(token: string, method: string, path: string, body?: unknown): Promise<Json> {
    return this.api.call(method, path, body ?? {}, token);
  }

  private date(value: string | null | undefined): string | null {
    return value ? resolveDate(value, this.opts.today) : null;
  }

  async run(unit: string): Promise<'XONG' | 'DANG_DO'> {
    // GD-21b: tài khoản thêm vào tệp sau khi máy đã nạp phần khung và phần bo-sung:tai-khoan (trưởng trạm, cán bộ an toàn, chất lượng
    // thêm ở M16-1 và GL-8c) chưa có trong cơ sở dữ liệu, nên phần GL-8 đăng nhập bằng các tài khoản đó bị từ chối (401) và lượt nạp hỏng.
    // Trước phần GL-8 đầu tiên của mỗi lượt, bổ sung tài khoản còn thiếu (chạy lại không tạo trùng; cơ sở dữ liệu mới thì không có gì).
    if (!this.lateAccountsChecked && LATE_UNIT_PREFIXES.some((x) => unit.startsWith(x))) {
      await this.addMissingAccounts();
      this.lateAccountsChecked = true;
    }
    if (unit === 'khung:doi-tac') await this.partners();
    else if (unit === 'khung:nguoi-dung') await this.users();
    else if (unit === 'khung:vat-tu') await this.materials();
    else if (unit === 'khung:nhan-cong') await this.labor();
    else if (unit === 'khung:may') await this.machines();
    else if (unit.startsWith('du-an:')) return this.project(unit.slice('du-an:'.length));
    else if (unit === 'van-hanh:kho-tong') return this.companyStore();
    else if (unit.startsWith('van-hanh:')) return this.operations(unit.slice('van-hanh:'.length));
    else if (unit.startsWith('tien-do:')) return this.scheduleAndBudget(unit.slice('tien-do:'.length));
    else if (unit === 'cham-cong:may') return this.machineCare();
    else if (unit.startsWith('cham-cong:')) return this.timesheets(unit.slice('cham-cong:'.length));
    else if (unit.startsWith('kho:')) return this.stock(unit.slice('kho:'.length));
    else if (unit === 'bo-sung:tai-khoan') return this.addMissingAccounts();
    else if (unit.startsWith('bo-sung:')) return this.addMissingDiaries(unit.slice('bo-sung:'.length));
    else if (unit.startsWith('tien-do-msp:')) return this.importMspSchedule(unit.slice('tien-do-msp:'.length));
    else if (unit.startsWith('tien:')) return this.money(unit.slice('tien:'.length));
    else if (unit.startsWith('tien-ncc:')) return this.supplierMoney(unit.slice('tien-ncc:'.length));
    else if (unit.startsWith('tien-thau-phu:')) return this.subcontractMoney(unit.slice('tien-thau-phu:'.length));
    else if (unit.startsWith('chi-thau-phu:')) return this.closedSubcontractMoney(unit.slice('chi-thau-phu:'.length));
    else if (unit.startsWith('chi-phi:')) return this.otherCosts(unit.slice('chi-phi:'.length));
    else if (unit.startsWith('thay-doi:')) return this.contractChanges(unit.slice('thay-doi:'.length));
    else if (unit.startsWith('hien-truong:')) return this.fieldwork(unit.slice('hien-truong:'.length));
    else if (unit.startsWith('vat-lieu:')) return this.materialLots(unit.slice('vat-lieu:'.length));
    else if (unit === 'to-chuc:don-vi') await this.orgUnitsAndEmployees();
    else if (unit === 'kiem-nhiem:tai-khoan') await this.multiRoleAccounts();
    else if (unit.startsWith('mua-hang:')) return this.procurement(unit.slice('mua-hang:'.length));
    else if (unit.startsWith('anh:')) return this.media(unit.slice('anh:'.length));
    else if (unit.startsWith('cong-truong:')) return this.siteOps(unit.slice('cong-truong:'.length));
    else if (unit.startsWith('van-phong:')) return this.office(unit.slice('van-phong:'.length));
    else if (unit.startsWith('nang-luc:')) return this.capability(unit.slice('nang-luc:'.length));
    else if (unit === GY0023_UNIT) return this.projectDocs();
    else if (unit === GD25B_UNIT) return this.gd25bTopUp();
    else if (unit === GY0040C_UNIT) return this.gy0040cTopUp();
    // GY-0042: việc thật (tạo tài khoản còn thiếu, gán vai trò theo dự án) đã làm ở bước bổ sung tài khoản ngay trên, trước phần GL-8 đầu tiên.
    else if (unit === GY0042_UNIT) return 'XONG';
    else if (unit === GY0042B_UNIT) return this.openInvoiceApprovals();
    else if (unit.startsWith('tai-chinh:')) return this.finance(unit.slice('tai-chinh:'.length));
    else if (unit.startsWith('camera:')) return this.projectCamera(unit.slice('camera:'.length));
    else if (unit.startsWith('ho-so-ky-thuat:')) return this.techDocs(unit.slice('ho-so-ky-thuat:'.length));
    else if (unit.startsWith('cong-tac:')) return this.collab(unit.slice('cong-tac:'.length));
    else throw new Error(`Không biết phần nạp "${unit}".`);
    return 'XONG';
  }

  // ---------------------------------------------------------------- tra cứu theo mã (để chạy lại không nhân đôi)

  private async partnerMap(): Promise<Map<string, string>> {
    if (!this.partnerIds) {
      const rows = (await this.call(this.admin, 'GET', '/doi-tac')) as { id: string; code: string }[];
      const byCode = new Map(rows.map((r) => [r.code, r.id]));
      this.partnerIds = new Map();
      for (const p of this.data.doiTac) {
        const id = byCode.get(`${p.ma}${this.sfx}`);
        if (id) this.partnerIds.set(p.khoa, id);
      }
    }
    return this.partnerIds;
  }

  private async partner(key: string): Promise<string> {
    const id = (await this.partnerMap()).get(key);
    if (!id) throw new Error(`Đối tác giả lập "${key}" chưa có trong cơ sở dữ liệu (phần khung:doi-tac chưa nạp).`);
    return id;
  }

  private async userMap(): Promise<Map<string, string>> {
    if (!this.userIds) {
      const rows = (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
      this.userIds = new Map(rows.map((r) => [r.username, r.id]));
    }
    return this.userIds;
  }

  /**
   * Tên nghề dùng khi nạp. Bài kiểm thử (có hậu tố) thêm hậu tố vào tên nghề: đơn giá công tra theo nghề × bậc là dữ liệu
   * dùng chung toàn công ty, nên đơn giá của bộ giả lập không được lẫn vào đơn giá các bài kiểm thử khác chạy song song.
   */
  private trade(code: string): string {
    return this.sfx ? `${tradeName(code)} ${this.sfx}` : tradeName(code);
  }

  /**
   * Thêm tên còn thiếu vào một danh mục cấu hình dùng chung.
   * Nhiều bài nạp chạy song song đọc rồi ghi cả danh sách, lần ghi sau có thể xóa tên lần ghi trước vừa thêm,
   * nên đọc lại cho đến khi mọi tên cần dùng vẫn còn trong danh mục.
   */
  private async ensureNames(path: '/cau-hinh-cham-cong' | '/cau-hinh-may-thi-cong', field: 'danhMucNghe' | 'danhMucLoaiMay', names: string[]): Promise<void> {
    const wanted = [...new Set(names)];
    for (let attempt = 0; attempt < 12; attempt++) {
      const config = await this.call(this.admin, 'GET', path);
      const { macDinh: _macDinh, ...current } = config;
      void _macDinh;
      const have = new Set<string>(current[field] ?? []);
      const missing = wanted.filter((n) => !have.has(n));
      if (!missing.length) return;
      await this.call(this.admin, 'PUT', path, { ...current, [field]: [...(current[field] ?? []), ...missing] });
    }
    throw new Error(`Không thêm được mục vào ${path} sau vài lần thử.`);
  }

  private username(u: Json): string {
    return `${u.tenDangNhap}${this.sfx}`;
  }

  private async token(username: string): Promise<string> {
    let t = this.tokens.get(username);
    if (!t) {
      t = await this.api.login(username, this.opts.password);
      this.tokens.set(username, t);
    }
    return t;
  }

  /** Tài khoản đúng vai trò cho dự án: ưu tiên người được giao riêng dự án này, không có thì người toàn công ty. */
  private actor(role: string, projectCode: string): Json {
    const users = this.data.nguoiDung.filter((u: Json) => u.vaiTro === role && !u.taiKhoanNgoai);
    const found = users.find((u: Json) => u.duAn.includes(projectCode)) ?? users.find((u: Json) => u.toanCongTy);
    if (!found) throw new Error(`Bộ dữ liệu giả lập thiếu tài khoản ${role} cho dự án ${projectCode}.`);
    return found;
  }

  private employee(code: string | null | undefined): Json | null {
    return code ? (this.data.nhanVien.find((e: Json) => e.ma === code) ?? null) : null;
  }

  // ---------------------------------------------------------------- to-chuc:don-vi (GY-0002b)

  /**
   * Cây đơn vị theo phần toChuc của mẫu cấu hình (`donVi.mauToChuc`), rồi hồ sơ nhân viên giả lập gắn đơn vị, nối tài khoản cùng mã nhân viên.
   * Chạy lại không nhân đôi: đơn vị, nhân viên đã có mã thì bỏ qua. Pháp nhân gốc của mẫu: đã có pháp nhân còn hiệu lực thì dùng pháp nhân
   * đó (như khi nạp mẫu cấu hình, M32-5). Bài kiểm thử có hậu tố: mã đơn vị, mã nhân viên thêm hậu tố để không lẫn với dữ liệu khác.
   */
  private async orgUnitsAndEmployees(): Promise<void> {
    const spec = this.data.donVi;
    const template = loadTemplates().find((t) => t.ma === spec.mauToChuc);
    if (!template?.toChuc?.length) throw new Error(`Không có mẫu cấu hình ${spec.mauToChuc} (phần toChuc) cho bộ giả lập.`);
    const at = this.date('HOM_NAY+0')!;
    const units = (await this.call(this.admin, 'GET', '/don-vi')) as { id: string; code: string; type: string; validTo: string | null }[];
    const byCode = new Map(units.map((u) => [u.code, u.id]));
    const legal = units.find((u) => u.type === 'PHAP_NHAN' && (u.validTo === null || u.validTo.slice(0, 10) >= at));
    const ids = new Map<string, string>();
    for (const u of template.toChuc) {
      const code = `${u.ma}${this.sfx}`;
      const found = byCode.get(code) ?? (u.loai === 'PHAP_NHAN' && u.maCha === null ? legal?.id : undefined);
      if (found) {
        ids.set(u.ma, found);
        continue;
      }
      const created = await this.call(this.admin, 'POST', '/don-vi', { ma: code, ten: u.ten, loai: u.loai, donViChaId: u.maCha ? ids.get(u.maCha) ?? null : null, hieuLucTu: at });
      ids.set(u.ma, created.id);
    }

    const existing = new Set(((await this.call(this.admin, 'GET', '/nhan-vien')) as { ma: string }[]).map((e) => e.ma));
    this.userIds = null; // tài khoản có thể vừa thêm ở phần bo-sung:tai-khoan cùng lần chạy
    const users = await this.userMap();
    for (const e of this.data.nhanVien) {
      const code = `${e.ma}${this.sfx}`;
      if (existing.has(code)) continue;
      const unitCode = employeeUnitCode(this.data, e);
      const unitId = ids.get(unitCode);
      if (!unitId) throw new Error(`Đơn vị ${unitCode} (nhân viên ${e.ma}) không có trong mẫu cấu hình ${spec.mauToChuc}.`);
      const created = await this.call(this.admin, 'POST', '/nhan-vien', { ma: code, hoTen: e.hoTen, donViId: unitId, loai: spec.loaiTheoKhoi?.[e.khoi] ?? 'VAN_PHONG', ghiChu: `${e.chucDanh} (giả lập)` });
      const account = this.data.nguoiDung.find((u: Json) => u.maNhanVien === e.ma && !u.taiKhoanNgoai);
      const userId = account ? users.get(this.username(account)) : undefined;
      if (userId) await this.call(this.admin, 'PUT', `/nhan-vien/${created.id}/tai-khoan`, { taiKhoanId: userId });
    }
  }

  // ---------------------------------------------------------------- khung:doi-tac

  private async partners(): Promise<void> {
    const existing = await this.partnerMap();
    for (const p of this.data.doiTac) {
      if (existing.has(p.khoa)) continue; // đã có (lần trước hoặc pháp nhân 368 của bộ M1)
      const created = await this.call(this.admin, 'POST', '/doi-tac', {
        ma: `${p.ma}${this.sfx}`,
        ten: p.ten,
        maSoThue: p.maSoThue,
        vaiTro: p.vaiTro,
        laPhapNhan368: p.laPhapNhan368 ?? false,
        boQuaTrungMaSoThue: this.sfx !== '',
      });
      existing.set(p.khoa, created.id);
    }
    // Hạn mức ngân hàng cần kế toán trưởng: nạp ở phần người dùng (sau khi có tài khoản).
  }

  // ---------------------------------------------------------------- khung:nguoi-dung

  private async users(): Promise<void> {
    const existing = await this.userMap();
    for (const u of this.data.nguoiDung) {
      if (u.taiKhoanNgoai) continue; // tài khoản ngoài luôn theo một dự án: tạo ở phần dự án đó
      const username = this.username(u);
      if (existing.has(username)) continue;
      const created = await this.call(this.admin, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: u.hoTen, matKhau: this.opts.password });
      existing.set(username, created.id);
      if (u.toanCongTy) await this.call(this.admin, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: null });
    }
    // Hạn mức tín dụng ngân hàng: kế toán trưởng toàn công ty đặt (ghi đè được, chạy lại không sinh trùng).
    const ktt = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'KE_TOAN_TRUONG' && u.toanCongTy);
    if (ktt) {
      const token = await this.token(this.username(ktt));
      for (const line of this.data.hanMucNganHang) await this.call(token, 'PUT', `/ngan-hang/${await this.partner(line.nganHang)}/han-muc`, { hanMuc: line.hanMuc });
    }
  }

  // ---------------------------------------------------------------- khung:vat-tu

  private async materials(): Promise<void> {
    const rows = (await this.call(this.admin, 'GET', '/vat-tu?tatCa=1')) as { ma: string }[];
    const have = new Set(rows.map((r) => r.ma));
    for (const m of this.data.vatTu) {
      const code = `${m.ma}${this.sfx}`;
      if (have.has(code)) continue;
      await this.call(this.admin, 'POST', '/vat-tu', { ma: code, ten: m.ten, donVi: m.donVi, nhom: m.nhom });
    }
  }

  // ---------------------------------------------------------------- khung:nhan-cong

  /**
   * GD-22e: API danh sách công nhân trả tối đa 5.000 dòng. Cơ sở dữ liệu thử dùng chung có thể vượt số đó, khi ấy danh sách bị cắt và
   * thiếu công nhân của bộ đang nạp; có hậu tố thì chỉ hỏi công nhân mang hậu tố đó.
   */
  private workerListPath(): string {
    return `/cong-nhan?tatCa=1${this.sfx ? `&tim=${encodeURIComponent(this.sfx)}` : ''}`;
  }

  private async labor(): Promise<void> {
    // Danh mục nghề là cấu hình: chỉ thêm tên còn thiếu.
    const trades = new Set<string>([...this.data.congNhan.map((w: Json) => w.nghe), ...this.data.donGiaCong.map((r: Json) => r.nghe)]);
    await this.ensureNames('/cau-hinh-cham-cong', 'danhMucNghe', [...trades].map((c) => this.trade(c)));

    const users = await this.userMap();
    const crewRows = (await this.call(this.admin, 'GET', '/to-doi?tatCa=1')) as { id: string; ma: string }[];
    const crews = new Map(crewRows.map((r) => [r.ma, r.id]));
    for (const c of this.data.toDoi) {
      const code = `${c.ma}${this.sfx}`;
      if (crews.has(code)) continue;
      const leader = this.data.nguoiDung.find((u: Json) => u.maNhanVien === c.toTruongNhanVien && !u.taiKhoanNgoai);
      const created = await this.call(this.admin, 'POST', '/to-doi', {
        ma: code,
        ten: c.ten,
        loai: c.loai,
        doiTacId: c.doiTac ? await this.partner(c.doiTac) : null,
        toTruongId: leader ? (users.get(this.username(leader)) ?? null) : null,
        cachGhiChiPhi: c.cheDoChiPhi,
      });
      crews.set(code, created.id);
    }
    const workerRows = (await this.call(this.admin, 'GET', this.workerListPath())) as { ma: string }[];
    const workers = new Set(workerRows.map((r) => r.ma));
    // PL-17: công nhân chỉ có mã, họ tên giả, nghề, bậc — không số căn cước, điện thoại, tài khoản.
    for (const w of this.data.congNhan) {
      const code = `${w.ma}${this.sfx}`;
      if (workers.has(code)) continue;
      const nghe = this.trade(w.nghe);
      const body = { ma: code, hoTen: w.hoTen, toDoiId: crews.get(`${w.to}${this.sfx}`) ?? null, nghe, bac: w.bac ?? null, loai: w.loai };
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          await this.call(this.admin, 'POST', '/cong-nhan', body);
          break;
        } catch (error) {
          // Danh mục nghề vừa bị một bài nạp khác ghi đè: thêm lại rồi tạo công nhân lần nữa.
          if (attempt === 7 || !String(error).includes('danh mục nghề')) throw error;
          await this.ensureNames('/cau-hinh-cham-cong', 'danhMucNghe', [nghe]);
        }
      }
    }
    const rateRows = (await this.call(this.admin, 'GET', '/don-gia-cong')) as { nghe: string | null; bac: number | null; tuNgay: string; soTien: string }[];
    const rateKey = (nghe: string, bac: number | null, tuNgay: string, soTien: string) => `${nghe}|${bac ?? ''}|${tuNgay}|${soTien}`;
    const rates = new Set(rateRows.map((r) => rateKey(r.nghe ?? '', r.bac, r.tuNgay, String(r.soTien))));
    for (const r of this.data.donGiaCong) {
      const key = rateKey(this.trade(r.nghe), r.bac ?? null, r.tuNgay, r.donGia);
      if (rates.has(key)) continue;
      await this.call(this.admin, 'POST', '/don-gia-cong', { nghe: this.trade(r.nghe), bac: r.bac ?? null, tuNgay: r.tuNgay, soTien: r.donGia, ghiChu: 'Đơn giá công nội bộ giả lập' });
      rates.add(key);
    }
  }

  // ---------------------------------------------------------------- khung:may

  private async machines(): Promise<void> {
    await this.ensureNames('/cau-hinh-may-thi-cong', 'danhMucLoaiMay', this.data.may.map((m: Json) => machineTypeName(m.loai)));

    const rows = (await this.call(this.admin, 'GET', '/may')) as { id: string; ma: string }[];
    const have = new Map(rows.map((r) => [r.ma, r.id]));
    for (const m of this.data.may) {
      const code = `${m.ma}${this.sfx}`;
      if (have.has(code)) continue; // máy đã có: không thêm đơn giá lần nữa
      {
        const created = await this.call(this.admin, 'POST', '/may', {
          ma: code,
          ten: m.ten,
          loaiMay: machineTypeName(m.loai),
          hang: m.hang ?? null,
          doi: m.namSanXuat ?? null,
          soHuu: m.soHuu,
          cachDo: m.donViDo,
          dinhMucNhienLieu: m.dinhMucNhienLieu ?? null,
          canKiemDinh: m.canKiemDinh ?? false,
        });
        have.set(code, created.id);
      }
      const id = have.get(code)!;
      // Đơn giá giờ máy nội bộ: chỉ máy của 368 (máy thuê tính tiền qua hợp đồng thuê, phần GL-4).
      if (m.soHuu === 'CUA_368' && m.donGia) await this.call(this.admin, 'POST', `/may/${id}/don-gia`, { tuNgay: MACHINE_RATE_FROM, soTien: m.donGia, donVi: m.donViGia, ghiChu: 'Đơn giá giờ máy nội bộ giả lập' });
    }
  }

  // ---------------------------------------------------------------- du-an:<mã>

  private async project(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    if (!p) throw new Error(`Bộ dữ liệu giả lập không có dự án ${code}.`);
    const projectCode = `${p.ma}${this.sfx}`;
    const projects = (await this.call(this.admin, 'GET', '/du-an')) as { code: string }[];
    if (projects.some((x) => x.code === projectCode)) return 'DANG_DO';

    // 1. Dự án (quản trị có quyền DU_AN_SUA toàn công ty). Nhóm nguồn vốn tự lấy theo danh mục nguồn vốn chi tiết.
    const project = await this.call(this.admin, 'POST', '/du-an', {
      ma: projectCode,
      ten: p.ten,
      diaDiem: [p.diaDiem, p.lyTrinh ? `lý trình ${p.lyTrinh.tu} – ${p.lyTrinh.den}` : null].filter(Boolean).join(', '),
      loaiCongTrinh: p.loaiCongTrinhChiTiet ?? p.loaiCongTrinh,
      capCongTrinh: p.capCongTrinh,
      nguonVonChiTiet: p.nguonVonChiTiet,
      chuDauTuId: await this.partner(p.chuDauTu),
      tuVanGiamSatId: p.tuVanGiamSat ? await this.partner(p.tuVanGiamSat) : null,
      ngayQuyetDinhDauTu: p.ngayQuyetDinhDauTu,
    });
    const projectId: string = project.id;

    // 2. Giao việc theo dự án: tài khoản trong công ty nhận vai trò ở dự án; tài khoản ngoài được mời vào dự án.
    const users = await this.userMap();
    for (const u of this.data.nguoiDung.filter((x: Json) => x.duAn.includes(p.ma))) {
      if (u.taiKhoanNgoai) {
        const username = this.username(u);
        if (users.has(username)) continue;
        const created = await this.call(this.admin, 'POST', '/tai-khoan-ngoai', { tenDangNhap: username, hoTen: u.hoTen, matKhau: this.opts.password, vaiTro: u.vaiTro, duAnId: projectId, doiTacId: u.doiTac ? await this.partner(u.doiTac) : null });
        users.set(username, created.id);
      } else {
        const id = users.get(this.username(u));
        if (!id) throw new Error(`Tài khoản ${this.username(u)} chưa có (phần khung:nguoi-dung chưa nạp).`);
        await this.call(this.admin, 'POST', `/nguoi-dung/${id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: projectId });
      }
    }
    const editor = await this.token(this.username(this.actor('PHONG_HOP_DONG', p.ma)));
    const approver = await this.token(this.username(this.actor('GIAM_DOC_DU_AN', p.ma)));
    const accountant = await this.token(this.username(this.actor('KE_TOAN', p.ma)));
    const chiefAccountant = await this.token(this.username(this.actor('KE_TOAN_TRUONG', p.ma)));

    // 3. Gói thầu (dự án đang dự thầu có ngày phát hành hồ sơ mời thầu, ngày đóng thầu dạng HOM_NAY±n).
    const g = p.goiThau;
    const pkg = await this.call(editor, 'POST', `/du-an/${projectId}/goi-thau`, {
      ma: g.ma,
      ten: g.ten,
      hinhThucLuaChonNhaThau: g.hinhThucLuaChonNhaThau ?? null,
      ngayPhatHanhHsmt: this.date(g.ngayPhatHanhHsmt),
      ngayDongThau: this.date(g.ngayDongThau),
    });

    // 4. Hạng mục (cây hai tầng, lý trình).
    const wbs = new Map<string, string>();
    for (const node of p.hangMuc) {
      const created = await this.call(editor, 'POST', `/du-an/${projectId}/hang-muc`, {
        nutChaId: node.cha ? wbs.get(node.cha) : null,
        ma: node.ma,
        ten: node.ten,
        loai: node.loai,
        lyTrinhTu: node.lyTrinhTu ?? null,
        lyTrinhDen: node.lyTrinhDen ?? null,
      });
      wbs.set(node.cha ? `${node.cha}/${node.ma}` : node.ma, created.id);
    }

    const h = p.hopDongNhanThau;
    let contractId: string | null = null;
    if (h) {
      // 5. Hợp đồng nhận thầu, BOQ gắn hạng mục (thành tiền máy chủ tự tính theo cách làm tròn của hợp đồng).
      const main = await this.call(editor, 'POST', `/du-an/${projectId}/hop-dong`, {
        chieu: 'NHAN_THAU',
        so: h.so,
        tieuDe: h.tieuDe,
        goiThauId: pkg.id,
        ngayKy: h.ngayKy,
        ngayHieuLuc: h.ngayHieuLuc,
        benGiaoId: await this.partner(h.benGiao),
        benNhanId: await this.partner(h.benNhan),
        giaTri: h.giaTri,
        thueGtgtPhanVan: h.thueGtgtPhanVan,
        thoiHanNgay: h.thoiHanNgay,
        dieuKhoanThanhToan: h.dieuKhoanThanhToan,
        lamTron: h.lamTron ? { cach: h.lamTron.kieu, donVi: h.lamTron.donVi } : undefined,
        phan: h.phan.map((x: Json, i: number) => ({ ma: x.ma, ten: x.ten, loaiGia: x.loaiGia, thuTu: i })),
      });
      contractId = main.id;
      const partId = (c: string) => main.parts.find((x: Json) => x.code === c).id;
      const v0: string = main.versions[0].id;
      const lineOf = new Map<string, { lineKey: string; code: string; description: string; unit: string | null; part: string }>();
      for (const [i, line] of h.boq.entries()) {
        const created = await this.call(editor, 'POST', `/phien-ban/${v0}/boq`, {
          phanId: partId(line.phan),
          maHieu: line.maHieu,
          noiDung: line.noiDung,
          donVi: line.donVi,
          khoiLuong: line.khoiLuong,
          donGia: line.donGia,
          hangMucId: wbs.get(line.hangMuc.join('/')) ?? null,
          thuTu: i,
        });
        lineOf.set(line.ma, { lineKey: created.lineKey, code: line.maHieu, description: line.noiDung, unit: line.donVi ?? null, part: line.phan });
      }

      // 6. Liên danh: thành viên và phạm vi việc theo phần hợp đồng.
      for (const m of h.lienDanh ?? []) {
        const member = await this.call(editor, 'POST', `/hop-dong/${main.id}/lien-danh/thanh-vien`, { doiTacId: await this.partner(m.doiTac), vaiTro: m.vaiTro, giaTri: m.giaTri, dauMoiNhanTien: m.dauMoiNhanTien ?? null });
        await this.call(editor, 'PUT', `/phien-ban/${v0}/lien-danh/pham-vi`, { thanhVienId: member.id, dongBoq: [...lineOf.values()].filter((l) => l.part === m.phamVi).map((l) => l.lineKey) });
      }

      // 7. Đưa bản gốc vào hiệu lực: phòng hợp đồng trình ký, giám đốc dự án duyệt (người lập không tự duyệt). Tiền giữ lại.
      await this.call(editor, 'POST', `/phien-ban/${v0}/trinh-ky`);
      await this.call(approver, 'POST', `/phien-ban/${v0}/hieu-luc`, { ngayHieuLuc: h.ngayHieuLuc });
      if (h.tienGiuLai) await this.call(editor, 'PUT', `/hop-dong/${main.id}/giu-lai`, h.tienGiuLai);

      // 8. Hợp đồng giao thầu: mỗi dòng gắn dòng hợp đồng cha (SUB-01 kiểm khi ghi và khi đưa vào hiệu lực).
      const self = await this.partner('xl368');
      for (const s of p.hopDongGiaoThau ?? []) {
        const sub = await this.call(editor, 'POST', `/du-an/${projectId}/hop-dong`, {
          chieu: 'GIAO_THAU',
          so: s.so,
          tieuDe: s.tieuDe,
          ngayKy: s.ngayKy,
          ngayHieuLuc: s.ngayKy,
          benGiaoId: self,
          benNhanId: await this.partner(s.benNhan),
          giaTri: s.giaTri,
          hopDongChaId: main.id,
          lamTron: h.lamTron ? { cach: h.lamTron.kieu, donVi: h.lamTron.donVi } : undefined,
          phan: [{ ma: 'P1', ten: 'Phần giao thầu', loaiGia: s.loaiGia }],
        });
        for (const [i, d] of s.dong.entries()) {
          const parent = lineOf.get(d.dongNhanThau);
          if (!parent) throw new Error(`Hợp đồng giao thầu ${s.so}: không tìm thấy dòng hợp đồng cha ${d.dongNhanThau}.`);
          await this.call(editor, 'POST', `/phien-ban/${sub.versions[0].id}/boq`, {
            phanId: sub.parts[0].id,
            maHieu: parent.code,
            noiDung: `${parent.description} (giao thầu)`,
            donVi: parent.unit ?? undefined,
            khoiLuong: d.khoiLuong,
            donGia: d.donGia,
            dongChaLineKey: parent.lineKey,
            thuTu: i,
          });
        }
        await this.call(editor, 'POST', `/phien-ban/${sub.versions[0].id}/trinh-ky`);
        await this.call(approver, 'POST', `/phien-ban/${sub.versions[0].id}/hieu-luc`, { ngayHieuLuc: s.ngayKy });
      }
    }

    // 9. Bảo lãnh (kế toán lập; ngày hết hạn dạng HOM_NAY+n để luôn có bảo lãnh sắp hết hạn).
    let advanceGuaranteeId: string | null = null;
    for (const b of p.baoLanh ?? []) {
      const created = await this.call(accountant, 'POST', '/bao-lanh', {
        duAnId: projectId,
        hopDongId: b.ganHopDong && contractId ? contractId : null,
        loai: b.loai,
        nganHangId: await this.partner(b.nganHang),
        soThu: `${b.soThu}${this.sfx}`,
        benNhanId: await this.partner(b.benNhan),
        giaTri: b.giaTri,
        ngayPhatHanh: this.date(b.ngayPhatHanh),
        ngayHetHan: this.date(b.ngayHetHan),
        ghiChu: b.ghiChu ?? null,
      });
      if (b.thuHoi) await this.call(accountant, 'POST', `/bao-lanh/${created.id}/thu-hoi`, b.thuHoi);
      if (b.ganTamUng) advanceGuaranteeId = created.id;
    }

    // 10. Tạm ứng: kế toán lập, kế toán trưởng duyệt lần cấp (người lập không tự duyệt).
    const t = p.tamUng;
    if (t && contractId) {
      const advance = await this.call(accountant, 'POST', `/hop-dong/${contractId}/tam-ung`, {
        giaTri: t.giaTri,
        cachThuHoi: t.cachThuHoi,
        tyLeThuHoiPhanVan: t.tyLeThuHoiPhanVan,
        batDauThuHoiPhanVan: t.batDauThuHoiPhanVan,
        ketThucThuHoiPhanVan: t.ketThucThuHoiPhanVan,
        baoLanhId: advanceGuaranteeId,
      });
      for (const c of t.lanCap) {
        const d = await this.call(accountant, 'POST', `/tam-ung/${advance.id}/cap`, c);
        await this.call(chiefAccountant, 'POST', `/cap-tam-ung/${d.id}/quyet-dinh`, { dongY: true });
      }
    }

    // 11. Nhân sự chủ chốt của dự án (chỉ huy trưởng, phụ trách kỹ thuật, phụ trách an toàn) — họ tên giả của danh sách nhân viên.
    const ns = p.nhanSu;
    if (ns) {
      const people: [string | null | undefined, string][] = [
        [ns.chiHuyTruong, 'CHI_HUY_TRUONG'],
        [ns.kyThuat?.[0], 'PHU_TRACH_KY_THUAT'],
        [ns.anToan, 'PHU_TRACH_AN_TOAN'],
      ];
      for (const [empCode, role] of people) {
        const e = this.employee(empCode);
        if (e) await this.call(editor, 'POST', `/du-an/${projectId}/nhan-su`, { hoTen: e.hoTen, vaiTro: role, quyetDinhGiao: `Quyết định giao việc giả lập — ${p.ma}` });
      }
    }
    return 'XONG';
  }

  // ================================================================ GL-4: phần vận hành

  /**
   * GD-22d: camera giả lập của một dự án (fake-company-camera.ts). Dấu hiệu đã làm: máy phân tích của dự án đã có → dở dang, không làm
   * lại. Lệnh nạp thật (không hậu tố) tạm nâng "nhận trễ" của cổng nhận đủ cả tuần rồi trả lại; bài kiểm thử chỉ gửi 3 ngày gần nhất.
   */
  private async projectCamera(code: string): Promise<'XONG' | 'DANG_DO'> {
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    if (!this.api.baseUrl) throw new Error('Phần camera cần địa chỉ máy chủ (ApiClient.baseUrl) để gửi yêu cầu có ký tới cổng nhận.');
    const real = this.sfx === '';
    const index = cameraProjects(this.data).findIndex((p: Json) => p.ma === code);
    const r = await loadProjectCamera(this.api, {
      now: this.opts.today, adminToken: this.admin, code, index: Math.max(index, 0), projectId: project.id, sfx: this.sfx,
      origin: this.api.baseUrl.replace(/\/api\/?$/, ''), tamNangNhanTre: real, ...(real ? {} : { tuLech: -2, nghiMs: 0 }),
    });
    if (r.camera.boQua) return 'DANG_DO';
    if (r.camera.loi.length) this.opts.log?.(`Camera ${code}: cổng nhận từ chối ${r.camera.loi.length} sự kiện (${r.camera.loi.slice(0, 3).map((l) => `${l.eventKey}: ${l.loi}`).join('; ')}).`);
    return 'XONG';
  }

  private async projectByCode(code: string): Promise<{ id: string; code: string } | null> {
    const projects = (await this.call(this.admin, 'GET', '/du-an')) as { id: string; code: string }[];
    return projects.find((x) => x.code === `${code}${this.sfx}`) ?? null;
  }

  private async warehouseExists(code: string): Promise<boolean> {
    const rows = (await this.call(this.admin, 'GET', '/kho')) as { ma?: string; code?: string }[];
    return rows.some((r) => (r.ma ?? r.code) === `${code}${this.sfx}`);
  }

  // ---------------------------------------------------------------- van-hanh:kho-tong

  private async companyStore(): Promise<'XONG' | 'DANG_DO'> {
    const k = this.data.kho.find((x: Json) => !x.duAn);
    if (!k || (await this.warehouseExists(k.ma))) return 'XONG';
    const vt = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'PHONG_VAT_TU' && u.toanCongTy);
    await this.call(await this.token(this.username(vt)), 'POST', '/kho', { ma: `${k.ma}${this.sfx}`, ten: k.ten, loai: 'CONG_TY', projectId: null, diaDiem: 'Trụ sở công ty (giả lập)' });
    return 'XONG';
  }

  // ---------------------------------------------------------------- van-hanh:<mã dự án>

  /**
   * Phần vận hành lõi của một dự án (GL-4): kho công trình; điều động tổ đội, máy (một hai điều động cố ý trùng lịch lưu ở trạng
   * thái kế hoạch để bảng điều phối có ô đỏ); hợp đồng thuê máy (có máy nằm không, máy sắp đến hạn trả); kiểm định máy (có máy sắp
   * hết hạn); nhật ký theo ca các ngày gần nhất — kỹ thuật hiện trường lập, chỉ huy trưởng xác nhận, ngày cuối còn chờ xác nhận.
   * Dấu hiệu đã làm: kho công trình đã có (bước đầu tiên) thì coi là dở dang, không làm lại.
   */
  private async operations(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const k = this.data.kho.find((x: Json) => x.duAn === code);
    if (await this.warehouseExists(k.ma)) return 'DANG_DO';
    const projectId = project.id;
    const today = this.opts.today;

    // 1. Kho công trình (phòng vật tư).
    const vt = await this.token(this.username(this.actor('PHONG_VAT_TU', code)));
    await this.call(vt, 'POST', '/kho', { ma: `${k.ma}${this.sfx}`, ten: k.ten, loai: 'CONG_TRINH', projectId, diaDiem: p.diaDiem });

    // 2. Điều động về dự án. Điều động trùng lịch (cố ý) lưu ở trạng thái kế hoạch — phần mềm không cho xác nhận khi còn trùng.
    const crews = new Map(((await this.call(this.admin, 'GET', '/to-doi?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const machines = new Map(((await this.call(this.admin, 'GET', '/may')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const equipment = await this.token(this.username(this.data.nguoiDung.find((u: Json) => u.vaiTro === 'PHONG_THIET_BI' && u.toanCongTy)));
    const dispatches = this.data.dieuDong.filter((d: Json) => d.duAn === code);
    for (const d of dispatches) {
      const target = d.loai === 'MAY' ? { loai: 'MAY', mayId: machines.get(`${d.ma}${this.sfx}`) } : { loai: 'TO_DOI', toDoiId: crews.get(`${d.ma}${this.sfx}`) };
      await this.call(d.loai === 'MAY' ? equipment : this.admin, 'POST', '/dieu-dong', {
        ...target,
        duAnId: projectId,
        tuNgay: this.date(d.tuNgay),
        denNgay: this.date(d.denNgay),
        trangThai: d.trungLich ? 'KE_HOACH' : 'XAC_NHAN',
        ghiChu: d.trungLich ? 'Điều động giả lập cố ý trùng lịch (để thấy ô đỏ ở bảng điều phối)' : 'Điều động giả lập',
      });
    }

    // 3. Hợp đồng thuê máy: máy thuê điều động về dự án này; máy thuê đang nằm không (không điều động) đưa về dự án có tình huống
    //    "máy thuê nằm không". Đơn giá thuê cần quyền xem đơn giá nội bộ: tài khoản nạp (quản trị) ghi.
    const idleHere = (p.tinhHuong ?? []).includes('MAY_THUE_NAM_KHONG');
    for (const m of this.data.may.filter((x: Json) => x.soHuu === 'THUE' && x.thue)) {
      const here = dispatches.some((d: Json) => d.loai === 'MAY' && d.ma === m.ma && !d.trungLich);
      const idle = m.thue.dangNamKhong && !this.data.dieuDong.some((d: Json) => d.ma === m.ma);
      if (!here && !(idle && idleHere)) continue;
      await this.call(this.admin, 'POST', '/thue-may', {
        mayId: machines.get(`${m.ma}${this.sfx}`),
        duAnId: projectId,
        nhaCungCapId: await this.partner(m.thue.doiTac),
        soHopDong: `HĐTM-${m.ma}${this.sfx} (giả lập)`,
        ngayNhan: this.date(m.thue.tuNgay),
        ngayTraDuKien: this.date(m.thue.denNgay),
        donGia: m.thue.donGia,
        donViTinh: m.thue.donViGia,
        ghiChu: idle ? 'Máy thuê giả lập đang nằm không' : m.thue.sapDenHanTra ? 'Máy thuê giả lập sắp đến hạn trả' : 'Hợp đồng thuê máy giả lập',
      });
    }

    // 4. Kiểm định máy điều động về dự án (lần kiểm định gần nhất một năm trước hạn; vài máy sắp hết hạn).
    for (const m of this.data.may.filter((x: Json) => x.canKiemDinh && x.hanKiemDinh)) {
      if (!dispatches.some((d: Json) => d.loai === 'MAY' && d.ma === m.ma && !d.trungLich)) continue;
      const due = this.date(m.hanKiemDinh)!;
      const inspected = addDays(due, -365) > isoDay(today) ? isoDay(today) : addDays(due, -365);
      await this.call(equipment, 'POST', `/may/${machines.get(`${m.ma}${this.sfx}`)}/kiem-dinh`, {
        duAnId: projectId,
        loaiKiemDinh: 'Kiểm định an toàn kỹ thuật định kỳ (giả lập)',
        soGiayChungNhan: `KĐ-${m.ma}${this.sfx}`,
        toChucKiemDinh: 'Trung tâm kiểm định giả lập',
        ngayKiemDinh: inspected,
        hanKiemDinh: due,
        ketQua: 'DAT',
      });
    }

    // 5. Nhật ký theo ca.
    await this.diaries(p, projectId);
    return 'XONG';
  }

  /**
   * Kế hoạch công việc theo ca dùng chung cho nhật ký (GL-4) và thẻ chấm công (GL-4c): các ca (ngày × ca của dự án, đến hôm qua) và
   * phần khối lượng mỗi ca. Tính lại từ tệp và BOQ nên lần nào cũng ra đúng như nhau — thẻ chấm công phân bổ giờ công vào đúng dòng
   * công việc nhật ký đã ghi cùng ca.
   */
  private async workPlan(p: Json, projectId: string, token: string): Promise<WorkPlan | null> {
    const days = p.kichBan?.soNgayNhatKy ?? 0;
    if (days <= 0) return null;
    const contracts = (await this.call(token, 'GET', `/du-an/${projectId}/hop-dong`)) as { id: string; direction: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU');
    if (!main) return null;
    const boq = (await this.call(this.admin, 'GET', `/hop-dong/${main.id}/boq`)) as { dong: BoqRow[] };

    // Phần việc của 368: liên danh thì chỉ phần 368 phụ trách; không liên danh thì cả hợp đồng.
    const h = p.hopDongNhanThau;
    const selfParts = new Set<string>((h.lienDanh ?? []).filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
    const lines = boq.dong.filter((l) => selfParts.size === 0 || selfParts.has(l.part.code));
    const total = lines.reduce((sum, l) => sum + BigInt(l.amount), 0n);
    const target = (total * BigInt(p.kichBan.tienDoThucTePhanTram)) / 100n;
    const work: { line: BoqRow; milli: bigint }[] = [];
    let cum = 0n;
    for (const l of lines) {
      if (cum >= target) break;
      const amount = BigInt(l.amount);
      const qtyMilli = toMilli(l.quantity);
      const milli = cum + amount <= target || amount === 0n ? qtyMilli : ((target - cum) * qtyMilli) / amount;
      if (milli > 0n) work.push({ line: l, milli });
      cum += amount;
    }

    // Các ca, theo thời gian: ngày (từ cũ đến hôm qua) × ca của dự án.
    const shifts: string[] = p.caLamViec?.length ? p.caLamViec : ['CA_1'];
    const slots: { date: string; shift: string }[] = [];
    const extraDays = Math.min(days, 30);
    for (let n = days; n >= 1; n--) {
      const date = addDays(isoDay(this.opts.today), -n);
      for (const shift of shifts) if (shift === shifts[0] || n <= extraDays) slots.push({ date, shift });
    }
    const S = slots.length;
    const K = work.length;
    const W = Math.min(S, Math.max(3, Math.ceil((2 * S) / Math.max(1, K))));
    const perSlot: { line: BoqRow; milli: bigint }[][] = slots.map(() => []);
    work.forEach((w, i) => {
      const start = K <= 1 ? 0 : Math.floor((i * (S - W)) / (K - 1));
      const base = w.milli / BigInt(W);
      for (let j = 0; j < W; j++) {
        const part = j === W - 1 ? w.milli - base * BigInt(W - 1) : base;
        if (part > 0n) perSlot[start + j].push({ line: w.line, milli: part });
      }
    });
    return { main, lines, shifts, slots, perSlot };
  }

  /**
   * Nhật ký theo ca các ngày gần nhất (đến hôm qua): ca 1 đủ `kichBan.soNgayNhatKy` ngày; các ca khác của dự án nhiều ca chỉ
   * 30 ngày gần nhất (đủ để thấy ba ca mà không làm lệnh nạp quá lâu). Công việc: các dòng BOQ phần việc của 368 theo thứ tự,
   * đến khi giá trị đạt `kichBan.tienDoThucTePhanTram` — chia đều khối lượng cho các ca liền nhau, nên giá trị thực hiện theo nhật
   * ký khớp tỷ lệ thực tế của kịch bản. Nhân lực, thiết bị lấy từ tổ đội, máy đang điều động về dự án ngày đó.
   * Dự án không có tài khoản kỹ thuật hiện trường trong tệp thì chưa có nhật ký (ghi rõ ở hàng đợi việc).
   */
  private async diaries(p: Json, projectId: string): Promise<void> {
    const days = p.kichBan?.soNgayNhatKy ?? 0;
    const engineerUser = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma));
    if (days <= 0 || !engineerUser) return;
    const engineer = await this.token(this.username(engineerUser));
    const manager = await this.token(this.username(this.actor('CHI_HUY_TRUONG', p.ma)));
    const plan = await this.workPlan(p, projectId, engineer);
    if (!plan) return;
    const { main, slots, perSlot, shifts } = plan;
    const S = slots.length;

    // Tổ của thầu phụ ghi "đơn vị thi công" là đối tác thầu phụ.
    const crewPartner = new Map<string, string>();
    for (const c of this.data.toDoi) if (c.loai === 'THAU_PHU' && c.doiTac) crewPartner.set(c.ma, await this.partner(c.doiTac));
    const crewSize = new Map<string, number>();
    for (const w of this.data.congNhan) crewSize.set(w.to, (crewSize.get(w.to) ?? 0) + 1);
    const active = (d: Json, date: string) => !d.trungLich && this.date(d.tuNgay)! <= date && (!d.denNgay || this.date(d.denNgay)! >= date);
    const weather = ['Nắng', 'Nắng nhẹ', 'Nhiều mây', 'Mưa nhỏ', 'Âm u'];
    const pendingDays = (p.tinhHuong ?? []).includes('NHAT_KY_CHO_XAC_NHAN') ? 3 : 1;
    const lastDate = slots[S - 1].date;
    const pendingFrom = addDays(lastDate, -(pendingDays - 1));

    for (const [i, slot] of slots.entries()) {
      const mainShift = slot.shift === shifts[0];
      const people = this.data.dieuDong
        .filter((d: Json) => d.duAn === p.ma && d.loai === 'TO_DOI' && active(d, slot.date))
        .map((d: Json) => {
          const crew = this.data.toDoi.find((c: Json) => c.ma === d.ma);
          const size = crewSize.get(d.ma) ?? 5;
          return { ten: crew.ten, soLuong: String(mainShift ? size : Math.max(2, Math.ceil(size / 2))), donVi: 'người', donViThiCongId: crewPartner.get(d.ma) ?? null };
        });
      const kit = this.data.dieuDong
        .filter((d: Json) => d.duAn === p.ma && d.loai === 'MAY' && active(d, slot.date))
        .map((d: Json) => ({ ten: this.data.may.find((m: Json) => m.ma === d.ma).ten, soLuong: '1', donVi: 'chiếc' }));
      const h0 = hash(`${p.ma}|${slot.date}`);
      const diary = await this.call(engineer, 'POST', `/du-an/${projectId}/nhat-ky`, {
        khoaDongBo: `gia-lap-cty${this.sfx}-${p.ma}-${slot.date}-${slot.shift}`,
        ngay: slot.date,
        ca: slot.shift,
        hopDongId: main.id,
        thoiTiet: { sang: weather[h0 % 5], chieu: weather[(h0 >> 3) % 5], dem: weather[(h0 >> 6) % 5] },
        ghiChu: 'Nhật ký giả lập',
        congViec: perSlot[i].length
          ? perSlot[i].map((w) => ({
              hangMucId: w.line.wbsNodeId,
              dongBoqKey: w.line.lineKey,
              viTri: w.line.description.split(' — ')[1] ?? w.line.description,
              moTa: w.line.description.split(' — ')[0],
              khoiLuong: fromMilli(w.milli),
              donVi: w.line.unit,
            }))
          : [{ viTri: 'Công trường', moTa: 'Dọn dẹp mặt bằng, bảo dưỡng bê tông, đảm bảo an toàn giao thông (giả lập)' }],
        nhanLuc: people.length ? people : [{ ten: 'Lao động phổ thông', soLuong: '8', donVi: 'người' }],
        thietBi: kit.length ? kit : [{ ten: 'Máy phát điện', soLuong: '1', donVi: 'chiếc' }],
      });
      await this.call(engineer, 'POST', `/nhat-ky/${diary.id}/gui-xac-nhan`);
      if (slot.date < pendingFrom) await this.call(manager, 'POST', `/nhat-ky/${diary.id}/xac-nhan`, { yKien: 'Đồng ý (giả lập)' });
    }
  }

  // ================================================================ GL-4b: tiến độ có baseline, dự toán nội bộ

  /**
   * GL-5 (docs/59 mục 3, 4): nghiệm thu, kỳ thanh toán, hóa đơn, thu tiền của một dự án đang thi công (fake-company-money.ts).
   * Dấu hiệu đã làm: hợp đồng nhận thầu đã có kỳ thanh toán nào thì coi là dở dang, không làm lại.
   */
  private async money(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const closed = CLOSED_MONEY_STAGES.has(p.giaiDoan);
    // GL-5b: dự án đã đóng — người lập hồ sơ lấy từ dự án đang thi công cùng cụm, gán thêm vai trò ở dự án này nếu chưa có.
    const siteCode = closed ? closedMoneyReference(this.data, code) : code;
    if (closed) await this.ensureProjectRoles(project.id, siteCode, ['KY_THUAT_HIEN_TRUONG', 'CHI_HUY_TRUONG']);
    const who = async (role: string, at = code) => this.token(this.username(this.actor(role, at)));
    const actors: MoneyActors = {
      engineer: await who('KY_THUAT_HIEN_TRUONG', siteCode), siteManager: await who('CHI_HUY_TRUONG', siteCode), director: await who('GIAM_DOC_DU_AN'),
      contracts: await who('PHONG_HOP_DONG'), accountant: await who('KE_TOAN'), legal: await who('PHAP_CHE'),
    };
    const contracts = (await this.call(actors.contracts, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
    if (((await this.call(actors.contracts, 'GET', `/hop-dong/${main.id}/thanh-toan/ky`)) as unknown[]).length > 0) return 'DANG_DO';
    const h = p.hopDongNhanThau;
    const today = isoDay(this.opts.today);
    await loadProjectMoney(
      this.api, actors,
      {
        code, projectId: project.id, periods: p.kichBan.soKyThanhToan, overdue: p.kichBan.noQuaHan === true, today, suffix: this.sfx,
        closed: closed ? closedPlan(p, today) : undefined,
      },
      main.id, h.soNgayThanhToan ?? 30,
    );
    // GL-5b: dự án đã hoàn thành, đang bảo hành — 368 đã nộp bảo lãnh bảo hành thay thế nên giám đốc dự án xác nhận hoàn trả tiền giữ
    // lại (PL-19; chưa có biên bản hoàn thành bảo hành vì đang trong bảo hành nên ghi lý do).
    if (p.giaiDoan === 'HOAN_THANH_BAO_HANH' && h.tienGiuLai) {
      const retention = await this.call(actors.director, 'GET', `/hop-dong/${main.id}/giu-lai`);
      if (retention && !retention.duocHoanTra) {
        await this.call(actors.director, 'POST', `/hop-dong/${main.id}/giu-lai/xac-nhan-hoan-tra`, {
          chungCu: 'Bảo lãnh bảo hành thay thế tiền giữ lại đã nộp chủ đầu tư (giả lập)',
          lyDoChuaXacNhanBaoHanh: 'Hợp đồng hoàn trả tiền giữ lại khi nộp bảo lãnh bảo hành, không chờ hết thời hạn bảo hành (giả lập).',
        });
      }
    }
    return 'XONG';
  }

  /**
   * GL-5c2 (docs/59 mục 3, 4; docs/43): kỳ thanh toán các hợp đồng giao thầu của một dự án đang thi công (fake-company-money.ts,
   * `loadSubcontractMoney`) — 2 đợt mỗi hợp đồng theo nhật ký đã xác nhận. Dấu hiệu đã làm: hợp đồng giao thầu nào của dự án đã có
   * kỳ thanh toán thì coi là dở dang, không làm lại.
   */
  private async subcontractMoney(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const who = async (role: string) => this.token(this.username(this.actor(role, code)));
    const actors: MoneyActors = {
      engineer: await who('KY_THUAT_HIEN_TRUONG'), siteManager: await who('CHI_HUY_TRUONG'), director: await who('GIAM_DOC_DU_AN'),
      contracts: await who('PHONG_HOP_DONG'), accountant: await who('KE_TOAN'), legal: await who('PHAP_CHE'),
    };
    const contracts = (await this.call(actors.contracts, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string; number?: string; so?: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
    const subs = contracts.filter((c) => c.direction === 'GIAO_THAU');
    if (this.subcontractsMissing(code, p, subs)) return 'DANG_DO';
    for (const sub of subs) if (((await this.call(actors.contracts, 'GET', `/hop-dong/${sub.id}/thanh-toan/ky`)) as unknown[]).length > 0) return 'DANG_DO';
    // Chỉ huy trưởng duyệt nội bộ biên bản nghiệm thu công việc (như GL-5; đặt lại không hại).
    await this.call(actors.siteManager, 'PUT', `/du-an/${project.id}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    for (const [k, s] of (p.hopDongGiaoThau as Json[]).entries()) {
      const sub = subs.find((c) => (c.number ?? c.so) === s.so);
      if (!sub) throw new Error(`Hợp đồng giao thầu giả lập ${s.so} của ${code} chưa có trong cơ sở dữ liệu.`);
      await loadSubcontractMoney(this.api, actors, { code, projectId: project.id, today: isoDay(this.opts.today), suffix: this.sfx, tag: `TP${k + 1}`, periods: 2 }, sub.id, main.id, s.ngayKy);
    }
    return 'XONG';
  }

  /**
   * GD-21b: hợp đồng giao thầu trong tệp mà cơ sở dữ liệu không có (dự án nạp từ bản tệp cũ: GD-10 ngày 07/12 đổi số hợp đồng giao thầu
   * GLC-HT-02 từ 07.1/2024 sang 07.1/2025, máy chạy thử đã nạp số cũ ngày 28/11). Không đoán hợp đồng nào khớp, không sửa số trong cơ sở
   * dữ liệu: coi phần này là dở dang (ghi lại, như dự án nạp dở), để các phần sau vẫn nạp được. Trước đây lỗi này làm hỏng cả lượt nạp.
   */
  private subcontractsMissing(code: string, p: Json, subs: { number?: string; so?: string }[]): boolean {
    const have = new Set(subs.map((c) => c.number ?? c.so));
    const missing = ((p.hopDongGiaoThau ?? []) as Json[]).map((s) => s.so as string).filter((so) => !have.has(so));
    if (!missing.length) return false;
    this.opts.log?.(`Dự án ${code}: cơ sở dữ liệu không có hợp đồng giao thầu ${missing.join(', ')} như tệp giả lập (có ${[...have].join(', ') || 'không hợp đồng nào'}); nạp từ bản tệp cũ — bỏ qua phần kỳ thanh toán thầu phụ.`);
    return true;
  }

  /**
   * GD-10b (docs/60 mục 15.6): kỳ thanh toán, chi trả thầu phụ của dự án đã đóng — người lập hồ sơ như phần tiền GL-5b (kỹ thuật hiện
   * trường, chỉ huy trưởng của dự án đang thi công cùng cụm, đã gán vai trò ở phần `tien:`; gán lại nếu thiếu). Hợp đồng giao thầu nào
   * đã có kỳ thì coi là dở dang (không nạp chồng).
   */
  private async closedSubcontractMoney(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const siteCode = closedMoneyReference(this.data, code);
    await this.ensureProjectRoles(project.id, siteCode, ['KY_THUAT_HIEN_TRUONG', 'CHI_HUY_TRUONG']);
    const who = async (role: string, at = code) => this.token(this.username(this.actor(role, at)));
    const actors: MoneyActors = {
      engineer: await who('KY_THUAT_HIEN_TRUONG', siteCode), siteManager: await who('CHI_HUY_TRUONG', siteCode), director: await who('GIAM_DOC_DU_AN'),
      contracts: await who('PHONG_HOP_DONG'), accountant: await who('KE_TOAN'), legal: await who('PHAP_CHE'),
    };
    const contracts = (await this.call(actors.contracts, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string; number?: string; so?: string }[];
    const subs = contracts.filter((c) => c.direction === 'GIAO_THAU');
    if (this.subcontractsMissing(code, p, subs)) return 'DANG_DO';
    for (const sub of subs) if (((await this.call(actors.contracts, 'GET', `/hop-dong/${sub.id}/thanh-toan/ky`)) as unknown[]).length > 0) return 'DANG_DO';
    await this.call(actors.siteManager, 'PUT', `/du-an/${project.id}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    const today = isoDay(this.opts.today);
    const plan = closedPlan(p, today);
    for (const [k, s] of (p.hopDongGiaoThau as Json[]).entries()) {
      const sub = subs.find((c) => (c.number ?? c.so) === s.so);
      if (!sub) throw new Error(`Hợp đồng giao thầu giả lập ${s.so} của ${code} chưa có trong cơ sở dữ liệu.`);
      await loadClosedSubcontractMoney(this.api, actors, { code, projectId: project.id, today, suffix: this.sfx, tag: `TP${k + 1}`, periods: p.kichBan.soKyThanhToan, plan }, sub.id, s.ngayKy);
    }
    return 'XONG';
  }

  /**
   * GL-5d2 (docs/59 mục 3, 4; docs/46 mục M10): đề trình và tồn tại hiện trường của một dự án đang thi công (fake-company-fieldwork.ts).
   * Bên nhận đề trình, người trả lời là tư vấn giám sát của dự án trong tệp. Dấu hiệu đã làm: dự án đã có đề trình hoặc tồn tại nào thì
   * coi là dở dang, không lập lại.
   */
  private async fieldwork(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const who = async (role: string) => this.token(this.username(this.actor(role, code)));
    const actors: MoneyActors = {
      engineer: await who('KY_THUAT_HIEN_TRUONG'), siteManager: await who('CHI_HUY_TRUONG'), director: await who('GIAM_DOC_DU_AN'),
      contracts: await who('PHONG_HOP_DONG'), accountant: await who('KE_TOAN'), legal: await who('PHAP_CHE'),
    };
    const submittals = (await this.call(actors.engineer, 'GET', `/du-an/${project.id}/de-trinh`)) as unknown[];
    const issues = (await this.call(actors.engineer, 'GET', `/du-an/${project.id}/ton-tai`)) as unknown[];
    if (submittals.length > 0 || issues.length > 0) return 'DANG_DO';
    const tree = (await this.call(actors.siteManager, 'GET', `/du-an/${project.id}/hang-muc`)) as WbsTreeNode[];
    const consultant = this.data.doiTac.find((d: Json) => d.khoa === p.tuVanGiamSat);
    await loadProjectFieldwork(this.api, actors, {
      code, projectId: project.id, today: isoDay(this.opts.today), ordinal: moneyProjects(this.data).map((x: Json) => x.ma).indexOf(code),
      reviewer: consultant ? consultant.ten : 'Tư vấn giám sát (giả lập)', wbsId: tree[0]?.id ?? null,
    });
    return 'XONG';
  }

  /**
   * GL-5d3 (docs/59 mục 3, 4; docs/46 mục M6; PL-06): hồ sơ vật liệu theo lô của một dự án đang thi công (fake-company-materials.ts).
   * Nguồn lô: phiếu nhập đã ghi sổ của kho công trình (mỗi vật tư trên phiếu một lô) rồi phiếu điều chuyển từ kho tổng đã ghi sổ về kho
   * công trình. Dấu hiệu đã làm: dự án đã có hồ sơ vật liệu nào (kể cả đã hủy) thì coi là dở dang, không lập lại. Dự án không có kho
   * công trình hoặc không có phiếu nào thì không có gì để làm.
   */
  private async materialLots(code: string): Promise<'XONG' | 'DANG_DO'> {
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const engineer = await this.token(this.username(this.actor('KY_THUAT_HIEN_TRUONG', code)));
    if (((await this.call(engineer, 'GET', `/du-an/${project.id}/ho-so-vat-lieu?gomHuy=1`)) as unknown[]).length > 0) return 'DANG_DO';
    const store = this.data.kho.find((k: Json) => k.duAn === code);
    const siteStore = store ? await this.warehouseId(store.ma) : null;
    if (!siteStore) return 'XONG';
    type Header = { id: string; loai: string; trangThai: string; projectId: string | null; khoNhanId: string | null; ngay: string };
    type Line = { vatTuId: string; tenVatTu: string; soLuong: string };
    const headers = ((await this.call(this.admin, 'GET', `/kho/${siteStore}/phieu`)) as Header[])
      .filter((v) => v.trangThai === 'DA_GHI_SO' && ((v.loai === 'PHIEU_NHAP' && v.projectId === project.id) || (v.loai === 'DIEU_CHUYEN' && v.khoNhanId === siteStore)))
      // Phiếu nhập trước, rồi điều chuyển; cùng loại theo ngày tăng dần.
      .sort((a, b) => (a.loai === b.loai ? String(a.ngay).localeCompare(String(b.ngay)) : a.loai === 'PHIEU_NHAP' ? -1 : 1));
    const lots: LotSource[] = [];
    for (const h of headers) {
      const v = (await this.call(this.admin, 'GET', `/phieu-kho/${h.id}`)) as { soPhieu: string; nhaCungCapId: string | null; ngay: string; dong: Line[] };
      const byMaterial = new Map<string, { ten: string; qty: bigint }>();
      for (const l of v.dong) {
        const cur = byMaterial.get(l.vatTuId) ?? { ten: l.tenVatTu, qty: 0n };
        byMaterial.set(l.vatTuId, { ten: cur.ten, qty: cur.qty + (parseQuantity(l.soLuong) ?? 0n) });
      }
      for (const [vatTuId, m] of byMaterial) {
        if (m.qty <= 0n) continue;
        const receipt = h.loai === 'PHIEU_NHAP';
        lots.push({ vatTuId, tenVatTu: m.ten, soLuong: formatQuantity(m.qty), ngayNhap: String(v.ngay).slice(0, 10), phieuNhapId: receipt ? h.id : null, nhaCungCapId: receipt ? v.nhaCungCapId : null, soPhieu: v.soPhieu });
      }
    }
    if (!lots.length) return 'XONG';
    const contracts = (await this.call(engineer, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU');
    const records = main ? ((await this.call(engineer, 'GET', `/du-an/${project.id}/nghiem-thu/bien-ban?hopDongId=${main.id}`)) as { id: string }[]) : [];
    const tree = (await this.call(engineer, 'GET', `/du-an/${project.id}/hang-muc`)) as WbsTreeNode[];
    await loadProjectMaterialLots(this.api, engineer, { code, projectId: project.id, lots, acceptanceRecordId: records[0]?.id ?? null, wbsId: tree[0]?.id ?? null });
    return 'XONG';
  }

  /**
   * GL-5d (docs/59 mục 3, 4; docs/47): phát sinh và gia hạn của một dự án đang thi công trên hợp đồng nhận thầu (fake-company-changes.ts).
   * Trạng thái theo `changeStates`: dự án có tình huống `PHAT_SINH_CHO_CHAP_THUAN` đã gửi chờ chủ đầu tư; dự án khác lần lượt theo thứ
   * tự trong tệp. Dấu hiệu đã làm: dự án đã có thay đổi hợp đồng nào thì coi là dở dang, không lập lại.
   */
  private async contractChanges(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const who = async (role: string) => this.token(this.username(this.actor(role, code)));
    const actors: MoneyActors = {
      engineer: await who('KY_THUAT_HIEN_TRUONG'), siteManager: await who('CHI_HUY_TRUONG'), director: await who('GIAM_DOC_DU_AN'),
      contracts: await who('PHONG_HOP_DONG'), accountant: await who('KE_TOAN'), legal: await who('PHAP_CHE'),
    };
    if (((await this.call(actors.contracts, 'GET', `/du-an/${project.id}/thay-doi`)) as unknown[]).length > 0) return 'DANG_DO';
    const contracts = (await this.call(actors.contracts, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
    const pending = (p: Json) => (p.tinhHuong ?? []).includes('PHAT_SINH_CHO_CHAP_THUAN');
    const others = moneyProjects(this.data).filter((x: Json) => !pending(x)).map((x: Json) => x.ma);
    const selfParts = new Set<string>((p.hopDongNhanThau.lienDanh ?? []).filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
    await loadProjectChanges(this.api, actors, { code, projectId: project.id, today: isoDay(this.opts.today), states: changeStates(pending(p), others.indexOf(code)) }, main.id, selfParts);
    return 'XONG';
  }

  /**
   * GL-5c3 (docs/59 mục 3, 4; docs/48 mục 4.5): chi phí chung công trường (lán trại, điện nước, bảo vệ – vệ sinh – an toàn) vào sổ chi
   * phí của dự án đang thi công — kế toán ghi tay theo dòng khoản mục CPC của dự toán nội bộ đã duyệt (fake-company-money.ts,
   * `otherCostPlan`): dưới dự toán theo tỷ lệ thực tế của kịch bản. Kịch bản `vuotChiPhiKhoanMuc: CHUNG` thì vượt ở khoản mục này;
   * các khoản mục khác (NA-03 vượt vật liệu) đã ghi ở phần tiến độ – dự toán (GL-4b), phần này không đụng tới.
   * Dấu hiệu đã làm: dự án đã có bút toán chứng từ `GLC-CPK-<mã>` thì coi là dở dang, không ghi lại.
   */
  private async otherCosts(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const accountant = await this.token(this.username(this.actor('KE_TOAN', code)));
    const editor = await this.token(this.username(this.actor('PHONG_HOP_DONG', code)));
    const siteManager = await this.token(this.username(this.actor('CHI_HUY_TRUONG', code)));
    const prefix = `GLC-CPK-${p.ma}${this.sfx}`;
    const ledger = await this.call(accountant, 'GET', `/du-an/${project.id}/chi-phi/so?nguon=NHAP_TAY`);
    if ((ledger.dong as { chungTu: string | null }[]).some((r) => (r.chungTu ?? '').startsWith(`${prefix}-`))) return 'DANG_DO';
    await loadOtherCosts(this.api, { accountant, editor, siteManager }, {
      projectId: project.id, today: isoDay(this.opts.today), actualPct: p.kichBan?.tienDoThucTePhanTram ?? 0,
      overFirst: p.kichBan?.vuotChiPhiKhoanMuc ? COST_CODE_OF[p.kichBan.vuotChiPhiKhoanMuc] === 'CPC' : false, prefix,
    });
    return 'XONG';
  }

  /**
   * GL-5c (docs/59 mục 3, 4; docs/45 M9-4): hóa đơn nhà cung cấp cho mỗi đơn mua đã duyệt của dự án (đơn GL-4d đã nhập đủ kho) —
   * kế toán nhập theo đúng số lượng, đơn giá, thuế suất của đơn (đối chiếu ba chiều khớp), kế toán trưởng duyệt trả; rồi chi trả
   * phân bổ vào hóa đơn, trừ dự án có tình huống `NHA_CUNG_CAP_CHO_TRA` (hóa đơn đến hạn chưa trả). Dấu hiệu đã làm: dự án đã có hóa
   * đơn nhà cung cấp nào thì coi là dở dang, không làm lại.
   */
  private async supplierMoney(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const accountant = await this.token(this.username(this.actor('KE_TOAN', code)));
    const chief = await this.token(this.username(this.actor('KE_TOAN_TRUONG', code)));
    if (((await this.call(accountant, 'GET', `/du-an/${project.id}/hoa-don-nha-cung-cap`)) as unknown[]).length > 0) return 'DANG_DO';
    const orders = ((await this.call(accountant, 'GET', `/du-an/${project.id}/don-mua`)) as { id: string; trangThai: string; ngay: string }[])
      .filter((o) => o.trangThai === 'DA_DUYET' || o.trangThai === 'DA_DONG')
      .reverse(); // danh sách mới nhất trước → đánh số hóa đơn theo thứ tự đơn
    const waiting = (p.tinhHuong ?? []).includes('NHA_CUNG_CAP_CHO_TRA');
    const today = isoDay(this.opts.today);
    const series = `1C26T${code.replace(/[^A-Z0-9]/g, '').slice(-5)}${this.sfx.replace(/[^A-Za-z0-9]/g, '').slice(-6)}`;
    for (const [i, head] of orders.entries()) {
      const order = await this.call(accountant, 'GET', `/don-mua/${head.id}`);
      const lines = (order.dong as { id: string; daNhan: string; donGia: string }[]).filter((d) => Number(d.daNhan) > 0);
      if (!lines.length) continue; // chưa nhập kho thì chưa có hóa đơn (đối chiếu ba chiều sẽ lệch)
      const plan = supplierInvoicePlan(String(order.ngay).slice(0, 10), today, waiting);
      const invoice = await this.call(accountant, 'POST', `/du-an/${project.id}/hoa-don-nha-cung-cap`, {
        donMuaId: order.id, so: String(i + 1).padStart(7, '0'), kyHieu: series, ngay: plan.ngay, hanThanhToan: plan.han, thueSuatPhanVan: order.thueSuatPhanVan ?? null,
        ghiChu: 'Hóa đơn nhà cung cấp giả lập', dong: lines.map((d) => ({ dongDonMuaId: d.id, soLuong: d.daNhan, donGia: String(d.donGia) })),
      });
      if (invoice.trangThai !== 'CHO_DUYET') throw new Error(`Hóa đơn nhà cung cấp giả lập của đơn ${order.so} không khớp ba chiều (trạng thái ${invoice.trangThai}).`);
      const approved = await this.call(chief, 'POST', `/hoa-don-nha-cung-cap/${invoice.id}/duyet-tra`);
      if (approved.trangThai !== 'DA_DUYET' || !plan.ngayChi) continue;
      await this.call(accountant, 'POST', `/du-an/${project.id}/chi-nha-cung-cap`, {
        nhaCungCapId: order.nhaCungCapId, ngay: plan.ngayChi, soTien: String(approved.tong), chungTu: `UNC giả lập ${code}-${i + 1}`,
        phanBo: [{ hoaDonId: invoice.id, soTien: String(approved.tong) }],
      });
    }
    return 'XONG';
  }

  /** Gán vai trò theo dự án (nếu chưa có) cho người giữ vai trò đó ở dự án `fromCode` (GL-5b). Không đổi, không xóa vai trò đã có. */
  private async ensureProjectRoles(projectId: string, fromCode: string, roles: string[]): Promise<void> {
    const users = (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string; roles: { role: string; projectId: string | null }[] }[];
    for (const role of roles) {
      const row = users.find((u) => u.username === this.username(this.actor(role, fromCode)));
      if (!row || row.roles.some((r) => r.role === role && r.projectId === projectId)) continue;
      await this.call(this.admin, 'POST', `/nguoi-dung/${row.id}/vai-tro`, { vaiTro: role, duAnId: projectId });
    }
  }

  /**
   * GL-4f (docs/59 mục 3, docs/48 mục M12-2): bản tiến độ THỨ HAI nhập từ tệp XML Microsoft Project dựng theo hạng mục – BOQ của
   * dự án (fake-msp-xml.ts), qua đúng API nhập tiến độ: chỉ huy trưởng lập bản tiến độ gắn hợp đồng nhận thầu, gửi tệp xem trước
   * (còn lỗi chặn thì dừng, báo lỗi), rồi ghi. Bản nhập để NHÁP, không đặt đang dùng — bản đang dùng của GL-4b giữ nguyên; baseline
   * 0 trong tệp thành baseline nháp (bộ nhập tự làm, chưa ai duyệt). Không gắn dòng khối lượng (tệp Microsoft Project không có).
   * Dấu hiệu đã làm: dự án đã có bản tiến độ tên `mspScheduleName` — đã có lần nhập thì coi là xong, chưa có thì dở dang.
   */
  private async importMspSchedule(code: string): Promise<'XONG' | 'DANG_DO'> {
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    if (!this.api.upload) throw new Error('Lệnh nạp cần client gửi được tệp (upload) để nhập tiến độ từ tệp XML.');
    const siteManager = await this.token(this.username(this.actor('CHI_HUY_TRUONG', code)));
    const editor = await this.token(this.username(this.actor('PHONG_HOP_DONG', code)));
    const schedules = (await this.call(siteManager, 'GET', `/du-an/${project.id}/tien-do`)) as { id: string; ten: string; trangThai: string }[];
    const done = schedules.find((s) => s.ten === mspScheduleName(code));
    if (done) return ((await this.call(siteManager, 'GET', `/tien-do/${done.id}/lan-nhap`)) as unknown[]).length > 0 ? 'XONG' : 'DANG_DO';
    const current = schedules.find((s) => s.trangThai === 'DANG_DUNG');
    if (!current) return 'DANG_DO'; // phần tien-do:<mã> chưa nạp xong — không có khoảng ngày để dựng tệp

    const contracts = (await this.call(editor, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
    const boq = (await this.call(editor, 'GET', `/hop-dong/${main.id}/boq`)) as { dong: { wbsNodeId: string | null; code: string | null; description: string; part: { code: string } }[] };
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const selfParts = new Set<string>((p.hopDongNhanThau.lienDanh ?? []).filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
    const lines = boq.dong
      .filter((l) => l.wbsNodeId && (selfParts.size === 0 || selfParts.has(l.part.code)))
      .map((l) => ({ wbsNodeId: l.wbsNodeId!, code: l.code, description: l.description }));
    const tree = (await this.call(siteManager, 'GET', `/du-an/${project.id}/hang-muc`)) as WbsTreeNode[];
    const view = (await this.call(siteManager, 'GET', `/tien-do/${current.id}`)) as { congViec: { hangMucId: string | null; batDau: string; ketThuc: string; loai: string }[] };
    const day = (v: string) => String(v).slice(0, 10);
    const ranges = new Map<string, MspRange>();
    const all = view.congViec.filter((t) => t.loai !== 'MOC');
    for (const t of all) if (t.hangMucId) ranges.set(t.hangMucId, { start: day(t.batDau), end: day(t.ketThuc) });
    const fallback: MspRange = {
      start: all.reduce((m, t) => (day(t.batDau) < m ? day(t.batDau) : m), day(all[0].batDau)),
      end: all.reduce((m, t) => (day(t.ketThuc) > m ? day(t.ketThuc) : m), day(all[0].ketThuc)),
    };
    const { xml } = buildMspXml({ title: `Tiến độ thi công ${code} (giả lập, lập bằng Microsoft Project)`, tree, lines, ranges, fallback });

    const schedule = await this.call(siteManager, 'POST', `/du-an/${project.id}/tien-do`, { ten: mspScheduleName(code), hopDongId: main.id });
    const file = { name: `tien-do-msp-${code.toLowerCase()}.xml`, type: 'application/xml', content: xml };
    const preview = await this.api.upload(`/tien-do/${schedule.id}/nhap-tep/doc-thu`, {}, file, siteManager);
    if (preview.loi?.length) throw new Error(`Tệp tiến độ giả lập của ${code} còn lỗi: ${preview.loi.slice(0, 5).join(' | ')}`);
    await this.api.upload(`/tien-do/${schedule.id}/nhap-tep/ghi`, {}, file, siteManager);
    return 'XONG';
  }

  /**
   * Tiến độ và dự toán nội bộ của một dự án đang thi công (GL-4b, docs/48):
   * - Bản tiến độ gắn hợp đồng nhận thầu, mỗi công việc là một hạng mục có dòng BOQ thuộc phần việc của 368 (gắn hạng mục, gắn
   *   toàn bộ dòng BOQ của hạng mục nên % thực tế lấy từ nhật ký đã xác nhận). Thời lượng công việc tỷ lệ với giá trị, và mọi công
   *   việc đã qua cùng một phần thời lượng = `tienDoKeHoachPhanTram` — nên % kế hoạch của dự án (bình quân theo thời lượng) bằng
   *   tỷ lệ kế hoạch của kịch bản, % thực tế xấp xỉ giá trị nhật ký đã làm (tỷ lệ thực tế của kịch bản). Cách dựng do phần mềm
   *   chọn cho dữ liệu giả, không phải tiến độ thật.
   * - Dự án có tình huống "nguy cơ trễ mốc": thêm mốc hợp đồng sắp đến và mốc tiến độ gắn mốc đó nhưng kế hoạch muộn hơn.
   * - Baseline 0 chỉ huy trưởng chụp, giám đốc dự án duyệt và đặt bản đang dùng (người chụp không tự duyệt).
   * - Dự toán nội bộ (phòng hợp đồng lập, trình; giám đốc dự án duyệt): theo hạng mục cấp 1 và khoản mục vật liệu, nhân công,
   *   máy, chi phí chung; thầu phụ một dòng bằng tổng giá trị giao thầu. Dự án có `vuotChiPhiKhoanMuc` thêm một bút toán ghi tay
   *   của kế toán vượt dự toán đúng khoản mục đó ở hạng mục đầu tiên.
   * Dấu hiệu đã làm: dự án đã có bản tiến độ nào thì coi là dở dang, không làm lại.
   */
  private async scheduleAndBudget(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const projectId = project.id;
    const siteManager = await this.token(this.username(this.actor('CHI_HUY_TRUONG', code)));
    if (((await this.call(siteManager, 'GET', `/du-an/${projectId}/tien-do`)) as unknown[]).length > 0) return 'DANG_DO';
    const director = await this.token(this.username(this.actor('GIAM_DOC_DU_AN', code)));
    const editor = await this.token(this.username(this.actor('PHONG_HOP_DONG', code)));
    const accountant = await this.token(this.username(this.actor('KE_TOAN', code)));
    const contracts = (await this.call(editor, 'GET', `/du-an/${projectId}/hop-dong`)) as { id: string; direction: string; value: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
    const subTotal = contracts.filter((c) => c.direction === 'GIAO_THAU').reduce((sum, c) => sum + BigInt(c.value), 0n);
    const boq = (await this.call(editor, 'GET', `/hop-dong/${main.id}/boq`)) as { dong: { lineKey: string; wbsNodeId: string | null; amount: string; part: { code: string } }[] };
    const h = p.hopDongNhanThau;
    const selfParts = new Set<string>((h.lienDanh ?? []).filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
    const lines = boq.dong.filter((l) => l.wbsNodeId && (selfParts.size === 0 || selfParts.has(l.part.code)));
    const tree = (await this.call(siteManager, 'GET', `/du-an/${projectId}/hang-muc`)) as WbsTreeNode[];
    const nodes = new Map<string, { code: string; name: string; root: string }>();
    const walk = (list: WbsTreeNode[], root: string | null) => {
      for (const n of list) {
        nodes.set(n.id, { code: n.code, name: n.name, root: root ?? n.id });
        walk(n.children ?? [], root ?? n.id);
      }
    };
    walk(tree, null);

    // 1. Công việc: mỗi hạng mục có dòng BOQ một công việc; thời lượng ∝ giá trị; đã qua đúng tỷ lệ kế hoạch.
    const groups = new Map<string, { keys: string[]; value: bigint }>();
    for (const l of lines) {
      const g = groups.get(l.wbsNodeId!) ?? { keys: [], value: 0n };
      g.keys.push(l.lineKey);
      g.value += BigInt(l.amount);
      groups.set(l.wbsNodeId!, g);
    }
    const total = [...groups.values()].reduce((sum, g) => sum + g.value, 0n);
    const today = isoDay(this.opts.today);
    const planned = p.kichBan.tienDoKeHoachPhanTram / 100;
    const T = h.thoiHanNgay ?? 720;
    const schedule = await this.call(siteManager, 'POST', `/du-an/${projectId}/tien-do`, { ten: `Tiến độ thi công ${p.ma} (giả lập)`, hopDongId: main.id });
    let order = 0;
    for (const [wbsId, g] of groups) {
      // % kế hoạch tính cả ngày xem: lùi ngày bắt đầu thêm 1 để số ngày đã qua (gồm hôm nay) đúng tỷ lệ.
      const duration = Math.max(60, Math.round((Number(g.value) / Number(total)) * T));
      const start = addDays(today, 1 - Math.round(planned * duration));
      const task = await this.call(siteManager, 'POST', `/tien-do/${schedule.id}/cong-viec`, {
        ten: nodes.get(wbsId)?.name ?? 'Công việc',
        ma: nodes.get(wbsId)?.code ?? null,
        thuTu: order++,
        batDau: start,
        ketThuc: addDays(start, duration - 1),
        hangMucId: wbsId,
      });
      await this.call(siteManager, 'PUT', `/cong-viec-tien-do/${task.id}/khoi-luong`, { dong: g.keys.map((k) => ({ dongBoqKey: k })) });
    }
    if ((p.tinhHuong ?? []).includes('NGUY_CO_TRE_MOC')) {
      const due = addDays(today, 20);
      const milestone = await this.call(editor, 'POST', `/hop-dong/${main.id}/moc`, { ma: 'GLC-MOC-01', ten: 'Hoàn thành kết cấu phần dưới (giả lập)', loai: 'TRUNG_GIAN', ngayGoc: due, thuTu: 10 });
      await this.call(siteManager, 'POST', `/tien-do/${schedule.id}/cong-viec`, { ten: 'Mốc: hoàn thành kết cấu phần dưới (giả lập)', loai: 'MOC', thuTu: order++, batDau: addDays(due, 15), mocHopDongId: milestone.id });
    }

    // 2. Baseline 0 và bản đang dùng.
    const baseline = await this.call(siteManager, 'POST', `/tien-do/${schedule.id}/baseline`, { ten: 'Baseline 0 (giả lập)' });
    await this.call(director, 'POST', `/baseline-tien-do/${baseline.id}/duyet`);
    await this.call(director, 'POST', `/tien-do/${schedule.id}/dat-dang-dung`);

    // 3. Dự toán nội bộ.
    const codes = (await this.call(editor, 'GET', '/khoan-muc-chi-phi')) as { id: string; ma: string }[];
    const codeOf = (ma: string) => codes.find((c) => c.ma === ma)!.id;
    const byRoot = new Map<string, bigint>();
    for (const [wbsId, g] of groups) {
      const root = nodes.get(wbsId)?.root ?? wbsId;
      byRoot.set(root, (byRoot.get(root) ?? 0n) + g.value);
    }
    const ownWork = total > subTotal ? total - subTotal : total;
    const SPLIT: [string, bigint, string][] = [
      ['VL', 50n, 'Vật liệu (giả lập)'],
      ['NC', 14n, 'Nhân công (giả lập)'],
      ['MTC', 16n, 'Máy thi công (giả lập)'],
      ['CPC', 6n, 'Chi phí chung công trường (giả lập)'],
    ];
    const rows: { hangMucId: string | null; khoanMucId: string; soTien: string; ghiChu: string }[] = [];
    const firstRoot = [...byRoot.keys()][0];
    let firstVl = 0n;
    for (const [root, value] of byRoot) {
      const base = (value * ownWork) / total;
      for (const [ma, pct, note] of SPLIT) {
        const amount = (base * pct) / 100n;
        if (root === firstRoot && ma === 'VL') firstVl = amount;
        if (amount > 0n) rows.push({ hangMucId: root, khoanMucId: codeOf(ma), soTien: amount.toString(), ghiChu: note });
      }
    }
    if (subTotal > 0n) rows.push({ hangMucId: null, khoanMucId: codeOf('TP'), soTien: subTotal.toString(), ghiChu: 'Thầu phụ theo các hợp đồng giao thầu (giả lập)' });
    const budget = await this.call(editor, 'POST', `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: h.ngayHieuLuc, ghiChu: 'Dự toán nội bộ giả lập' });
    await this.call(editor, 'PUT', `/du-toan-chi-phi/${budget.id}/dong`, { dong: rows });
    await this.call(editor, 'POST', `/du-toan-chi-phi/${budget.id}/trinh-duyet`);
    await this.call(director, 'POST', `/du-toan-chi-phi/${budget.id}/duyet`);

    // 4. Vượt chi phí ở một khoản mục (tình huống của kịch bản).
    const over = p.kichBan.vuotChiPhiKhoanMuc ? COST_CODE_OF[p.kichBan.vuotChiPhiKhoanMuc] : null;
    if (over === 'VL' && firstVl > 0n) {
      await this.call(accountant, 'POST', `/du-an/${projectId}/chi-phi/so`, {
        ngay: addDays(today, -1),
        khoanMucId: codeOf('VL'),
        hangMucId: firstRoot,
        soTien: ((firstVl * 108n) / 100n).toString(),
        chungTu: `GLC-CP-${p.ma}${this.sfx}`,
        moTa: 'Chi phí vật liệu lũy kế vượt dự toán (giả lập)',
      });
    }
    return 'XONG';
  }

  // ================================================================ GL-4c: chấm công, ca máy, nhiên liệu, bảo dưỡng, sửa chữa

  /**
   * Phần máy toàn công ty (GL-4c, docs/49 mục 3.3, 4.5, 4.6) — phòng thiết bị toàn công ty làm:
   * - máy của 368 đo theo giờ: một lần ghi số đồng hồ ban đầu (120 ngày trước, trước mọi thẻ chấm công của bộ dữ liệu) và kế hoạch bảo
   *   dưỡng 250 giờ máy, lần làm gần nhất cách số ban đầu 0–199 giờ — nên sau giờ chạy trên thẻ chấm công vài máy đến hạn (phần mềm
   *   tự tạo lệnh bảo dưỡng), vài máy sắp đến hạn;
   * - máy của 368 chấm theo ca: kế hoạch bảo dưỡng 90 ngày, lần gần nhất 0–84 ngày trước (vài máy sắp đến hạn);
   * - máy `trangThai: DANG_SUA` trong tệp: báo hỏng mức dừng máy, duyệt, bắt đầu sửa — máy chuyển "đang sửa" qua lệnh sửa chữa, không
   *   đổi trạng thái máy bằng tay.
   * Chu kỳ 250 giờ, 90 ngày là số phần mềm chọn cho dữ liệu giả, không phải khuyến cáo của hãng máy.
   * Chạy lại không nhân đôi: máy đã có kế hoạch riêng thì bỏ qua đồng hồ và kế hoạch; máy đã có lệnh sửa chữa thì không báo hỏng lại.
   */
  private async machineCare(): Promise<'XONG'> {
    const ks = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'PHONG_THIET_BI' && u.toanCongTy);
    const equipment = await this.token(this.username(ks));
    const machines = new Map(((await this.call(this.admin, 'GET', '/may')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const today = isoDay(this.opts.today);
    const meterAt = `${addDays(today, -120)}T00:00:00.000Z`;
    for (const m of this.data.may.filter((x: Json) => x.soHuu === 'CUA_368')) {
      const id = machines.get(`${m.ma}${this.sfx}`);
      if (!id) throw new Error(`Máy giả lập ${m.ma} chưa có trong cơ sở dữ liệu (phần khung:may chưa nạp).`);
      const h = hash(m.ma);
      const plans = (await this.call(equipment, 'GET', `/bao-duong?mayId=${id}`)) as { mayId: string | null }[];
      if (!plans.some((x) => x.mayId === id)) {
        if (m.donViDo === 'GIO_MAY') {
          const base = 1500 + (h % 4000);
          await this.call(equipment, 'POST', `/may/${id}/dong-ho`, { soDongHo: String(base), thoiDiem: meterAt });
          await this.call(equipment, 'POST', '/bao-duong', {
            mayId: id,
            ten: 'Bảo dưỡng định kỳ 250 giờ máy (giả lập)',
            chuKyGio: '250',
            baoTruocGio: '25',
            lanGanNhatDongHo: String(base - ((h >>> 4) % 200)),
            ghiChu: 'Kế hoạch bảo dưỡng giả lập — chu kỳ do phần mềm chọn cho dữ liệu giả',
          });
        } else {
          await this.call(equipment, 'POST', '/bao-duong', {
            mayId: id,
            ten: 'Bảo dưỡng định kỳ 90 ngày (giả lập)',
            chuKyNgay: 90,
            baoTruocNgay: 7,
            lanGanNhatNgay: addDays(today, -((h >>> 4) % 85)),
            ghiChu: 'Kế hoạch bảo dưỡng giả lập — chu kỳ do phần mềm chọn cho dữ liệu giả',
          });
        }
      }
      if (m.trangThai === 'DANG_SUA') {
        const orders = (await this.call(equipment, 'GET', `/lenh-sua-chua?mayId=${id}&loai=SUA_CHUA`)) as unknown[];
        if (orders.length) continue;
        const order = await this.call(equipment, 'POST', '/lenh-sua-chua', { mayId: id, duAnId: null, moTa: 'Hỏng bơm thủy lực, rò dầu (giả lập)', mucDo: 'DUNG_MAY' });
        await this.call(equipment, 'POST', `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'DA_DUYET', tenNguoiSua: 'Tổ sửa chữa xưởng cơ khí (giả lập)' });
        await this.call(equipment, 'POST', `/lenh-sua-chua/${order.id}/chuyen`, { trangThai: 'DANG_SUA', ghiChu: 'Đưa máy về xưởng (giả lập)' });
      }
    }
    return 'XONG';
  }

  /**
   * Chấm công và ca máy theo ca của một dự án (GL-4c, docs/49 mục 3.2, 4.1–4.4, 4.9) cho {@link TIMESHEET_DAYS} ngày có nhật ký gần
   * nhất — đủ để thấy bảng công, chi phí nhân công – ca máy mà lệnh nạp không quá lâu (số ngày do phần mềm chọn cho dữ liệu giả):
   * - mỗi ca × mỗi tổ đang điều động về dự án một thẻ; dự án nhiều ca thì công nhân của tổ chia lần lượt vào các ca (một người một ca
   *   một ngày); mỗi người 8 giờ thường, phân bổ vào các dòng công việc nhật ký đã ghi cùng ca (ca không có khối lượng thì vào hạng
   *   mục đầu tiên);
   * - máy đang điều động về dự án ghi giờ chạy, giờ chờ (có lý do) ở thẻ của một tổ cùng ca; máy đo theo giờ có số đồng hồ đầu và cuối
   *   ca nối tiếp nhau. Máy thuê đang nằm không (không điều động) nên không có giờ chạy;
   * - kỹ thuật hiện trường lập và gửi, chỉ huy trưởng duyệt (người lập không tự duyệt); duyệt thì sổ chi phí tự ghi nhân công (tổ theo
   *   công) và ca máy (máy của 368). Dự án có tình huống `THE_CHAM_CONG_CHO_DUYET` để thẻ của 2 ngày cuối còn chờ duyệt;
   * - nhiên liệu đổ ngoài theo tuần cho mỗi máy có giờ chạy và có định mức tiêu hao: số lít ≈ định mức × giờ chạy (máy chấm theo
   *   ca: × số ca), 95–105%.
   * Dự án không có nhật ký (chưa có tài khoản kỹ thuật hiện trường) thì chưa có thẻ.
   * Dấu hiệu đã làm: kỹ thuật hiện trường đã có thẻ nào ở dự án thì coi là dở dang, không làm lại.
   */
  private async timesheets(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const projectId = project.id;
    const engineerUser = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(code));
    if (!engineerUser || !(p.kichBan?.soNgayNhatKy > 0)) return 'XONG';
    const engineer = await this.token(this.username(engineerUser));
    if (((await this.call(engineer, 'GET', `/du-an/${projectId}/cham-cong`)) as unknown[]).length > 0) return 'DANG_DO';
    const manager = await this.token(this.username(this.actor('CHI_HUY_TRUONG', code)));
    const plan = await this.workPlan(p, projectId, engineer);
    if (!plan) return 'XONG';
    const { lines, shifts, slots, perSlot } = plan;

    const crews = new Map(((await this.call(this.admin, 'GET', '/to-doi?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const workers = new Map(((await this.call(this.admin, 'GET', this.workerListPath())) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const machineIds = new Map(((await this.call(this.admin, 'GET', '/may')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const shiftOf = new Map<string, Json>(this.data.caLamViec.map((c: Json) => [c.ma, c]));
    const active = (d: Json, date: string) => !d.trungLich && this.date(d.tuNgay)! <= date && (!d.denNgay || this.date(d.denNgay)! >= date);
    const dispatches = this.data.dieuDong.filter((d: Json) => d.duAn === code);

    const dates = [...new Set(slots.map((s) => s.date))].slice(-TIMESHEET_DAYS);
    const pendingFrom = (p.tinhHuong ?? []).includes('THE_CHAM_CONG_CHO_DUYET') ? dates[Math.max(0, dates.length - 2)] : null;
    const fallback = lines.find((l) => l.wbsNodeId) ?? lines[0];

    // Số đồng hồ hiện tại của máy đo theo giờ (lần ghi mới nhất); máy chưa có số (máy thuê) thì thẻ không ghi đồng hồ.
    const meters = new Map<string, bigint>();
    const toApprove: string[] = [];
    const runs = new Map<string, { date: string; minutes: number }[]>();

    for (const [i, slot] of slots.entries()) {
      if (!dates.includes(slot.date)) continue;
      const shiftIdx = shifts.indexOf(slot.shift);
      const mainShift = shiftIdx === 0;
      const hours = shiftOf.get(slot.shift);
      const refs: { hangMucId: string | null; dongBoqKey: string | null; moTa: string }[] = perSlot[i].length
        ? perSlot[i].map((w) => ({ hangMucId: w.line.wbsNodeId, dongBoqKey: w.line.lineKey, moTa: w.line.description.split(' — ')[0] }))
        : [{ hangMucId: fallback.wbsNodeId, dongBoqKey: fallback.wbsNodeId ? null : fallback.lineKey, moTa: 'Dọn dẹp mặt bằng, bảo dưỡng bê tông (giả lập)' }];

      const sheets: { crew: string; congNhan: Json[]; phanBo: Json[]; may: Json[] }[] = [];
      for (const d of dispatches.filter((x: Json) => x.loai === 'TO_DOI' && active(x, slot.date))) {
        const members = this.data.congNhan.filter((w: Json) => w.to === d.ma).filter((_w: Json, j: number) => j % shifts.length === shiftIdx);
        if (!members.length) continue;
        const ids = members.map((w: Json) => workers.get(`${w.ma}${this.sfx}`)!);
        sheets.push({
          crew: d.ma,
          congNhan: ids.map((id: string) => ({ congNhanId: id, coMat: 'CO_MAT', gioVao: hours?.gioBatDau ?? null, gioRa: hours?.gioKetThuc ?? null, phutThuong: 480 })),
          phanBo: ids.map((id: string, k: number) => ({ congNhanId: id, ...refs[k % refs.length], phutThuong: 480 })),
          may: [],
        });
      }
      if (!sheets.length) continue;

      const kit = dispatches.filter((x: Json) => x.loai === 'MAY' && active(x, slot.date));
      for (const [k, d] of kit.entries()) {
        if (!mainShift && k % shifts.length !== shiftIdx) continue;
        const m = this.data.may.find((x: Json) => x.ma === d.ma);
        const id = machineIds.get(`${m.ma}${this.sfx}`)!;
        const hh = hash(`${m.ma}|${slot.date}|${slot.shift}`);
        const run = 360 + (hh % 11) * 6; // bội của 6 phút: số đồng hồ (giờ, 1 chữ số lẻ) khớp đúng giờ chạy
        const idle = hh % 4 === 0 ? 30 : 0;
        const line: Json = { mayId: id, ...refs[k % refs.length], phutChay: run, phutCho: idle, lyDoCho: idle ? 'Chờ vật liệu (giả lập)' : null };
        if (m.donViDo === 'GIO_MAY') {
          if (!meters.has(m.ma)) {
            const detail = await this.call(this.admin, 'GET', `/may/${id}`);
            const last = detail.dongHo?.[0]?.soDongHo as string | undefined;
            if (last) meters.set(m.ma, toMilli(last));
          }
          const start = meters.get(m.ma);
          if (start !== undefined) {
            const end = start + BigInt(run / 6) * 100n;
            line.dongHoDau = fromMilli(start);
            line.dongHoCuoi = fromMilli(end);
            meters.set(m.ma, end);
          }
        }
        sheets[k % sheets.length].may.push(line);
        const list = runs.get(m.ma) ?? [];
        list.push({ date: slot.date, minutes: run });
        runs.set(m.ma, list);
      }

      for (const sh of sheets) {
        const sheet = await this.call(engineer, 'POST', `/du-an/${projectId}/cham-cong`, {
          khoaDongBo: `gia-lap-cc${this.sfx}-${code}-${slot.date}-${slot.shift}-${sh.crew}`,
          ngay: slot.date,
          ca: slot.shift,
          toDoiId: crews.get(`${sh.crew}${this.sfx}`),
          ghiChu: 'Chấm công giả lập',
          congNhan: sh.congNhan,
          phanBo: sh.phanBo,
          may: sh.may,
        });
        await this.call(engineer, 'POST', `/cham-cong/${sheet.id}/gui-duyet`);
        if (!pendingFrom || slot.date < pendingFrom) toApprove.push(sheet.id);
      }
    }

    // Chỉ huy trưởng duyệt nhiều thẻ một lần (mỗi lần tối đa 200 thẻ); thẻ nào không duyệt được thì dừng, báo rõ.
    for (let i = 0; i < toApprove.length; i += 200) {
      const ids = toApprove.slice(i, i + 200);
      const result = await this.call(manager, 'POST', `/du-an/${projectId}/cham-cong/duyet-nhieu`, { ids });
      if (result.soDaDuyet !== ids.length) {
        const errors = (result.ketQua as { daDuyet: boolean; loi: string | null }[]).filter((r) => !r.daDuyet).map((r) => r.loi);
        throw new Error(`Dự án ${code}: ${ids.length - result.soDaDuyet} thẻ chấm công giả lập không duyệt được — ${errors.slice(0, 3).join(' | ')}`);
      }
    }

    // Nhiên liệu đổ ngoài theo tuần (ngày cuối tuần có giờ chạy).
    for (const [ma, list] of runs) {
      const m = this.data.may.find((x: Json) => x.ma === ma);
      const norm = Number(m.dinhMucNhienLieu);
      if (!norm) continue;
      const weeks = new Map<number, { date: string; minutes: number; shifts: number }>();
      for (const r of list) {
        const w = Math.floor(dates.indexOf(r.date) / 7);
        const cur = weeks.get(w) ?? { date: r.date, minutes: 0, shifts: 0 };
        weeks.set(w, { date: r.date > cur.date ? r.date : cur.date, minutes: cur.minutes + r.minutes, shifts: cur.shifts + 1 });
      }
      for (const wk of weeks.values()) {
        const factor = 95 + (hash(`${ma}|${wk.date}`) % 11);
        const amount = m.donViDo === 'GIO_MAY' ? (norm * wk.minutes) / 60 : norm * wk.shifts;
        const tenths = Math.round((amount * factor) / 10);
        if (tenths <= 0) continue;
        await this.call(engineer, 'POST', `/may/${machineIds.get(`${ma}${this.sfx}`)}/nhien-lieu`, {
          duAnId: projectId,
          ngay: wk.date,
          soLit: `${Math.floor(tenths / 10)}.${tenths % 10}`,
          soChungTu: `GLC-NL-${ma}-${wk.date}${this.sfx}`,
          ghiChu: 'Đổ dầu tại cây xăng (giả lập)',
        });
      }
    }
    return 'XONG';
  }

  /**
   * GL-8a (docs/59): chuỗi mua hàng đầy đủ của một dự án có kho công trình và nhật ký — xem `fake-company-procurement.ts`.
   * Dấu hiệu đã làm: dự án đã có yêu cầu báo giá nào thì coi là dở dang, không làm lại.
   */
  private async procurement(code: string): Promise<'XONG' | 'DANG_DO'> {
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const siteStoreId = await this.warehouseId(this.data.kho.find((k: Json) => k.duAn === code).ma);
    if (!siteStoreId) throw new Error(`Dự án ${code}: chưa có kho công trình (phần van-hanh chưa nạp).`);
    const purchasing = await this.token(this.username(this.actor('PHONG_VAT_TU', code)));
    if (((await this.call(purchasing, 'GET', `/du-an/${project.id}/yeu-cau-bao-gia`)) as unknown[]).length > 0) return 'DANG_DO';
    const index = supplierProjects(this.data).findIndex((x: Json) => x.ma === code);
    const trade = PROCUREMENT_TRADES[index % PROCUREMENT_TRADES.length]!;
    const ids = new Map(((await this.call(this.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const materials = (this.data.vatTu as Json[]).filter((m) => trade.nhom.includes(m.nhom)).slice(0, 3)
      .map((m) => ({ id: ids.get(`${m.ma}${this.sfx}`)!, ten: m.ten as string, gia: BigInt(PRICE_OF_GROUP[m.nhom] ?? 100_000) }));
    const listed = (await this.call(purchasing, 'GET', '/nha-cung-cap')) as { id: string; ma: string }[];
    const suppliers = (this.data.doiTac as Json[])
      .filter((x) => [x.vaiTro].flat().includes('NHA_CUNG_CAP') && trade.nhaCungCap.some((k) => String(x.ten).includes(k)))
      .map((x) => ({ id: listed.find((r) => r.ma === `${x.ma}${this.sfx}`)?.id, ten: x.ten as string }))
      .filter((x): x is { id: string; ten: string } => Boolean(x.id)).slice(0, 3);
    if (materials.length < 2 || suppliers.length < 3) throw new Error(`Dự án ${code}: thiếu vật tư hoặc nhà cung cấp giả lập cho ngành hàng ${trade.nhaCungCap.join(', ')}.`);
    const keeperUser = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'THU_KHO' && u.duAn.includes(code));
    await loadProjectProcurement(this.api, {
      manager: await this.token(this.username(this.actor('CHI_HUY_TRUONG', code))),
      director: await this.token(this.username(this.actor('GIAM_DOC_DU_AN', code))),
      purchasing,
      keeper: keeperUser ? await this.token(this.username(keeperUser)) : this.admin,
      accountant: await this.token(this.username(this.actor('KE_TOAN', code))),
      chief: await this.token(this.username(this.actor('KE_TOAN_TRUONG', code))),
    }, { code, index, projectId: project.id, siteStoreId, today: isoDay(this.opts.today), materials, suppliers, trade, sfx: this.sfx, addDays });
    return 'XONG';
  }

  /**
   * GL-8b (docs/59): ảnh và bản vẽ của một dự án đang thi công có phần tiền — xem `fake-company-media.ts`. Dấu hiệu đã làm: dự án đã có
   * bản vẽ nào thì coi là dở dang, không làm lại.
   */
  private async media(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const engineer = await this.token(this.username(this.actor('KY_THUAT_HIEN_TRUONG', code)));
    if (((await this.call(engineer, 'GET', `/du-an/${project.id}/ban-ve`)) as unknown[]).length > 0) return 'DANG_DO';
    const users = (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
    const idOf = (u: Json | undefined) => (u ? (users.find((x) => x.username === this.username(u))?.id ?? null) : null);
    const external = this.data.nguoiDung.find((u: Json) => u.taiKhoanNgoai && ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'].includes(u.vaiTro) && u.duAn.includes(code));
    await loadProjectMedia(this.api, {
      engineer,
      siteManager: await this.token(this.username(this.actor('CHI_HUY_TRUONG', code))),
      director: await this.token(this.username(this.actor('GIAM_DOC_DU_AN', code))),
    }, {
      ...this.docsSpec(p, project.id), actual: (p.kichBan?.tienDoThucTePhanTram ?? 30) / 100,
      siteManagerId: idOf(this.actor('CHI_HUY_TRUONG', code))!, externalViewerId: idOf(external),
    });
    return 'XONG';
  }

  /** Thông tin dự án dùng chung của phần ảnh, bản vẽ (GL-8b) và phần hồ sơ mẫu (GY-0023c). */
  private docsSpec(p: Json, projectId: string) {
    const owner = this.data.doiTac.find((d: Json) => d.khoa === p.chuDauTu);
    const range = [p.lyTrinh?.tu, p.lyTrinh?.den].map((t: string) => chainageMeters(t));
    const from = range[0] ?? 0;
    const to = range[1] !== null && range[1]! > from ? range[1]! : from + 1000;
    return { code: p.ma as string, projectName: p.ten as string, projectId, today: isoDay(this.opts.today), from, to, ownerName: (owner ? owner.ten : 'Chủ đầu tư (giả lập)') as string, seed: hash(p.ma) % 1000 };
  }

  /**
   * GY-0023c: nạp hồ sơ mẫu còn thiếu của các dự án có phần tiền (xem `loadProjectDocs`). Dự án chưa nạp thì bỏ qua. Không đổi, không xóa
   * gì đã có; chạy lại không tạo trùng.
   */
  private async projectDocs(): Promise<'XONG'> {
    for (const p of moneyProjects(this.data)) {
      const project = await this.projectByCode(p.ma);
      if (!project) continue;
      const engineer = await this.token(this.username(this.actor('KY_THUAT_HIEN_TRUONG', p.ma)));
      const director = await this.token(this.username(this.actor('GIAM_DOC_DU_AN', p.ma)));
      const added = await loadProjectDocs(this.api, engineer, director, this.docsSpec(p, project.id));
      if (added.length) this.opts.log?.(`GY-0023c: đã thêm ${added.length} hồ sơ mẫu cho ${p.ma}.`);
    }
    return 'XONG';
  }

  /**
   * GD-22b: hồ sơ kỹ thuật — xem `fake-company-tech-docs.ts`. Dấu hiệu đã làm: dự án đã có mô hình BIM nào thì coi là dở dang, không làm lại.
   */
  private async techDocs(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const engineer = await this.token(this.username(this.actor('KY_THUAT_HIEN_TRUONG', code)));
    if (((await this.call(engineer, 'GET', `/du-an/${project.id}/mo-hinh`)) as unknown[]).length > 0) return 'DANG_DO';
    const users = (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
    const siteManager = this.actor('CHI_HUY_TRUONG', code);
    const owner = this.data.doiTac.find((d: Json) => d.khoa === p.chuDauTu);
    await loadProjectTechDocs(this.api, { engineer, director: await this.token(this.username(this.actor('GIAM_DOC_DU_AN', code))) }, {
      code, projectName: p.ten, projectId: project.id, today: isoDay(this.opts.today), ownerName: owner ? owner.ten : 'Chủ đầu tư (giả lập)',
      siteManagerId: users.find((x) => x.username === this.username(siteManager))?.id ?? null, seed: hash(code) % 1000,
    });
    return 'XONG';
  }

  /**
   * GL-8c (docs/59): công trường — xem `fake-company-site-ops.ts`. `cong-ty`: danh mục, trạm trộn toàn công ty (bỏ qua mã đã có).
   * Dự án: dấu hiệu đã làm là dự án đã có phân tích rủi ro công việc nào thì coi là dở dang, không làm lại.
   */
  private async siteOps(code: string): Promise<'XONG' | 'DANG_DO'> {
    const company = async (role: string) => {
      const u = this.data.nguoiDung.find((x: Json) => x.vaiTro === role && x.toanCongTy && !x.taiKhoanNgoai) ?? this.data.nguoiDung.find((x: Json) => x.vaiTro === role && !x.taiKhoanNgoai);
      if (!u) throw new Error(`Bộ dữ liệu giả lập thiếu tài khoản ${role} toàn công ty.`);
      return this.token(this.username(u));
    };
    const tokens = {
      admin: this.admin, safety: await company('CAN_BO_AN_TOAN'), quality: await company('CAN_BO_CHAT_LUONG'), plant: await company('TRAM_TRUONG'),
      equipment: await company('PHONG_THIET_BI'), boss: await company('BAN_GIAM_DOC'), chiefAccountant: await company('KE_TOAN_TRUONG'),
    };
    const today = isoDay(this.opts.today);
    if (code === 'cong-ty') return loadSiteOpsCompany(this.api, tokens, { today, sfx: this.sfx, data: this.data, addDays });
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const engineer = await this.token(this.username(this.actor('KY_THUAT_HIEN_TRUONG', code)));
    if (((await this.call(engineer, 'GET', `/du-an/${project.id}/an-toan/phan-tich-rui-ro`)) as unknown[]).length > 0) return 'DANG_DO';
    await loadProjectSiteOps(this.api, {
      ...tokens, engineer,
      manager: await this.token(this.username(this.actor('CHI_HUY_TRUONG', code))),
      director: await this.token(this.username(this.actor('GIAM_DOC_DU_AN', code))),
    }, { code, index: moneyProjects(this.data).findIndex((x: Json) => x.ma === code), projectId: project.id, today, sfx: this.sfx, data: this.data, addDays });
    return 'XONG';
  }

  /**
   * GD-22c: kho hồ sơ năng lực và vận chuyển, trạm trộn cho dự án Nghệ An — xem `fake-company-capability.ts`. Dấu hiệu đã làm: toàn công
   * ty — đã có công trình đã làm đầu tiên của tệp và trạm thứ hai; dự án — đã có vé giao của trạm thứ hai.
   */
  private async capability(code: string): Promise<'XONG' | 'DANG_DO'> {
    const ctx: CapabilityContext = {
      api: this.api, admin: this.admin, today: isoDay(this.opts.today), sfx: this.sfx, data: this.data, addDays,
      companyToken: async (role: string) => {
        const u = this.data.nguoiDung.find((x: Json) => x.vaiTro === role && x.toanCongTy && !x.taiKhoanNgoai) ?? this.data.nguoiDung.find((x: Json) => x.vaiTro === role && !x.taiKhoanNgoai);
        if (!u) throw new Error(`Bộ dữ liệu giả lập thiếu tài khoản ${role} toàn công ty.`);
        return this.token(this.username(u));
      },
      projectToken: async (role: string, at: string) => this.token(this.username(this.actor(role, at))),
      log: this.opts.log,
    };
    if (code === 'cong-ty') return (await loadCapabilityCompany(ctx)).outcome;
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    return (await loadCapabilityProject(ctx, code, project.id)).outcome;
  }

  /**
   * GL-8d (docs/59): phần văn phòng — xem `fake-company-office.ts`. Dấu hiệu đã làm: toàn công ty — đã có chỉ tiêu GL-8d; dự án — đã
   * có phiếu hỏi đáp kỹ thuật nào (coi là dở dang, không làm lại).
   */
  private async office(code: string): Promise<'XONG' | 'DANG_DO'> {
    const userIds = new Map(((await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[]).map((u) => [u.username, u.id]));
    const user = async (tenDangNhap: string): Promise<OfficeUser> => {
      const username = `${tenDangNhap}${this.sfx}`;
      const id = userIds.get(username);
      if (!id) throw new Error(`Tài khoản giả lập ${username} chưa có.`);
      return { id, username, token: () => this.token(username) };
    };
    const ctx: OfficeContext = {
      api: this.api, today: isoDay(this.opts.today), sfx: this.sfx, data: this.data, user, admin: this.admin, addDays,
      actor: (role: string, projectCode: string) => user(this.actor(role, projectCode).tenDangNhap),
    };
    if (code === 'cong-ty') {
      const kpis = ((await this.call(this.admin, 'GET', '/chi-tieu/thu-vien')).chiTieu ?? []) as { ma: string }[];
      if (kpis.some((k) => k.ma === officeKpiCode(OFFICE_KPI_CODES[0], this.sfx))) {
        // GD-21b: mục 1–8 đã làm; biểu mẫu (mục 9) chưa có nghĩa là lần trước hỏng giữa chừng — nạp tiếp từ mục 9, không làm lại.
        const forms = (await this.call(this.admin, 'GET', '/bieu-mau-noi-bo')) as { ma: string }[];
        if (forms.some((f) => f.ma === officeFormCode(OFFICE_FORM_CODES.xe, this.sfx))) return 'DANG_DO';
        this.opts.log?.('Phần văn phòng công ty nạp dở ở lần trước (đã có chỉ tiêu, chưa có biểu mẫu) — nạp tiếp từ biểu mẫu, văn thư, họp giao ban.');
        await loadCompanyOfficeTail(ctx);
        return 'XONG';
      }
      await loadCompanyOffice(ctx);
      return 'XONG';
    }
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    if (((await this.call(this.admin, 'GET', `/du-an/${project.id}/hoi-dap`)) as unknown[]).length > 0) return 'DANG_DO';
    const contracts = (await this.call(this.admin, 'GET', `/du-an/${project.id}/hop-dong`)) as { id: string; direction: string }[];
    const partners = (await this.call(this.admin, 'GET', '/doi-tac')) as { id: string; code: string }[];
    const owner = this.data.doiTac.find((x: Json) => x.khoa === p.chuDauTu);
    const supervisor = this.data.doiTac.find((x: Json) => x.khoa === p.tuVanGiamSat);
    await loadProjectOffice(ctx, {
      code, index: moneyProjects(this.data).findIndex((x: Json) => x.ma === code), projectId: project.id,
      contractId: contracts.find((x) => x.direction === 'NHAN_THAU')?.id ?? null,
      supervisorName: supervisor?.ten ?? 'Tư vấn giám sát (giả lập)',
      ownerPartnerId: owner ? partners.find((x) => x.code === `${owner.ma}${this.sfx}`)?.id ?? null : null,
      ownerName: owner?.ten ?? 'Chủ đầu tư (giả lập)',
    });
    return 'XONG';
  }

  /**
   * GD-22a: cộng tác — xem `fake-company-collab.ts`. Từng mục (tin nhắn, chuyển giao việc, sổ nội bộ) tự bỏ qua khi đã có; không có
   * mục nào làm thêm thì coi là dở dang (đã nạp ở lần trước).
   */
  private async collab(code: string): Promise<'XONG' | 'DANG_DO'> {
    const userIds = new Map(((await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[]).map((u) => [u.username, u.id]));
    const user = async (tenDangNhap: string): Promise<OfficeUser> => {
      const username = `${tenDangNhap}${this.sfx}`;
      const id = userIds.get(username);
      if (!id) throw new Error(`Tài khoản giả lập ${username} chưa có.`);
      return { id, username, token: () => this.token(username) };
    };
    const ctx: OfficeContext = {
      api: this.api, today: isoDay(this.opts.today), sfx: this.sfx, data: this.data, user, admin: this.admin, addDays,
      actor: (role: string, projectCode: string) => user(this.actor(role, projectCode).tenDangNhap),
    };
    if (code === 'cong-ty') return Object.keys(await loadCompanyCollab(ctx)).length ? 'XONG' : 'DANG_DO';
    const project = await this.projectByCode(code);
    if (!project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const made = await loadProjectCollab(ctx, { code, index: moneyProjects(this.data).findIndex((x: Json) => x.ma === code), projectId: project.id });
    return Object.keys(made).length ? 'XONG' : 'DANG_DO';
  }

  /** GL-8e (docs/59): kế toán, dự thầu, bảo hiểm, thiết bị, công cụ, bảo hành — xem `fake-company-finance.ts`. */
  private finance(part: string): Promise<'XONG' | 'DANG_DO'> {
    return loadFinanceUnit(
      { api: this.api, login: (u) => this.token(u), admin: this.admin, data: this.data, sfx: this.sfx, today: isoDay(this.opts.today), password: this.opts.password, lockPeriods: this.opts.khoaKyQuanTri ?? false },
      part, moneyProjects(this.data).map((p: Json) => p.ma),
    );
  }

  // ================================================================ GL-4d: kho — định mức, đề xuất, mua, nhập, chuyển, xuất

  private async warehouseId(code: string): Promise<string | null> {
    const rows = (await this.call(this.admin, 'GET', '/kho')) as { id: string; ma?: string; code?: string }[];
    return rows.find((r) => (r.ma ?? r.code) === `${code}${this.sfx}`)?.id ?? null;
  }

  /**
   * Kho của một dự án có kho công trình (GL-4d, docs/45):
   * - định mức vật tư theo dòng BOQ phần việc của 368 (phòng vật tư ghi vào phiên bản hiệu lực): mỗi loại công việc một vật tư chính
   *   theo bảng {@link NORM_OF_WORK} — định mức do phần mềm chọn cho dữ liệu giả, không phải định mức nhà nước;
   * - dự án có nhật ký đã xác nhận: chọn tối đa 4 cặp dòng BOQ – vật tư có lượng "được phép dùng đến nay"; vật tư thứ nhất đi đường mua
   *   (chỉ huy trưởng đề xuất, giám đốc dự án duyệt → phòng vật tư lập đơn mua, giám đốc dự án duyệt — giá trị giữ dưới hạn mức một cấp
   *   → nhập kho theo đơn mua), phần còn lại chuyển từ kho tổng; rồi xuất cho hạng mục 90% lượng được phép (còn tồn ở kho);
   * - `vuotDinhMuc: CANH_BAO`: một lần xuất làm lũy kế 103% lượng được phép (cảnh báo, vẫn ghi sổ);
   * - `vuotDinhMuc: CHAN_CHO_GIAI_TRINH`: phiếu xuất lũy kế 112% lượng được phép (quá ngưỡng cần duyệt), có giải trình, để nháp chờ
   *   giám đốc dự án duyệt (dự án chưa có nhật ký đã xác nhận thì được phép là 0, phiếu nào cũng quá ngưỡng);
   * - `DE_XUAT_VAT_TU_CHO_DUYET`: thêm một đề xuất đã gửi còn chờ duyệt;
   * - dự án chưa có nhật ký đã xác nhận: chỉ chuyển một ít vật tư từ kho tổng về (có tồn), chưa xuất.
   * Kho tổng không có thủ kho trong tệp: tài khoản nạp (quản trị) ghi phiếu nhập kho tổng (không theo đơn mua, có lý do) và phiếu điều
   * chuyển; dự án không có thủ kho cũng do quản trị ghi phiếu. Dấu hiệu đã làm: kho công trình đã có phiếu thì coi là dở dang.
   */
  private async stock(code: string): Promise<'XONG' | 'DANG_DO'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const projectId = project.id;
    const siteStore = await this.warehouseId(this.data.kho.find((k: Json) => k.duAn === code).ma);
    const mainStore = await this.warehouseId(this.data.kho.find((k: Json) => !k.duAn).ma);
    if (!siteStore || !mainStore) throw new Error(`Dự án ${code}: kho công trình hoặc kho tổng chưa có (phần van-hanh chưa nạp).`);
    if (((await this.call(this.admin, 'GET', `/kho/${siteStore}/phieu`)) as unknown[]).length > 0) return 'DANG_DO';

    const purchasing = await this.token(this.username(this.actor('PHONG_VAT_TU', code)));
    // Chỉ huy trưởng, giám đốc dự án chỉ cần khi có đề xuất (dự án tạm dừng có thể không có chỉ huy trưởng).
    const manager = () => this.token(this.username(this.actor('CHI_HUY_TRUONG', code)));
    const director = () => this.token(this.username(this.actor('GIAM_DOC_DU_AN', code)));
    const keeperUser = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'THU_KHO' && u.duAn.includes(code));
    const keeper = keeperUser ? await this.token(this.username(keeperUser)) : this.admin;
    const today = isoDay(this.opts.today);
    const materials = new Map(((await this.call(this.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const specOf = new Map<string, Json>(this.data.vatTu.map((m: Json) => [m.ma, m]));
    const materialId = (ma: string) => materials.get(`${ma}${this.sfx}`)!;

    // 1. Định mức theo dòng BOQ phần việc của 368.
    const contracts = (await this.call(purchasing, 'GET', `/du-an/${projectId}/hop-dong`)) as { id: string; direction: string }[];
    const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
    const boq = (await this.call(this.admin, 'GET', `/hop-dong/${main.id}/boq`)) as { phienBan: { id: string }; dong: BoqRow[] };
    const h = p.hopDongNhanThau;
    const selfParts = new Set<string>((h.lienDanh ?? []).filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
    const normRows = boq.dong
      .filter((l) => selfParts.size === 0 || selfParts.has(l.part.code))
      .map((l) => ({ line: l, norm: NORM_OF_WORK[(l.code ?? '').replace(/^GLC\./, '').replace(/\d+$/, '')] }))
      .filter((x) => x.norm);
    if (!normRows.length) return 'XONG';
    await this.call(purchasing, 'PUT', `/phien-ban/${boq.phienBan.id}/dinh-muc`, {
      nguon: 'Định mức giả lập (phần mềm chọn cho dữ liệu giả)',
      dong: normRows.map((x) => ({ dongBoqKey: x.line.lineKey, vatTuId: materialId(x.norm[0]), dinhMuc: x.norm[1] })),
    });

    // 2. Chọn các cặp dòng BOQ – vật tư sẽ cấp và xuất.
    const compare = (await this.call(purchasing, 'GET', `/hop-dong/${main.id}/dinh-muc/doi-chieu`)) as { dong: { dongBoqKey: string; vatTuId: string; coDinhMuc: boolean; duocPhep: string; nhuCau: string }[] };
    const lineOf = new Map(boq.dong.map((l) => [l.lineKey, l]));
    const codeOfMaterial = new Map([...materials].map(([ma, id]) => [id, ma.slice(0, ma.length - this.sfx.length)]));
    const withAllowance = compare.dong.filter((r) => r.coDinhMuc && toMilli(r.duocPhep) > 0n).slice(0, 4);
    const scenario = p.kichBan?.vuotDinhMuc ?? null;
    type Pick = { lineKey: string; wbs: string | null; material: string; issue: bigint; demand: bigint; level: string | null };
    const picks: Pick[] = withAllowance.map((r, i) => {
      const allowed = toMilli(r.duocPhep);
      const level = i === 0 && (scenario === 'CANH_BAO' || scenario === 'CHAN_CHO_GIAI_TRINH') ? scenario : null;
      const pct = level === 'CANH_BAO' ? 103n : level === 'CHAN_CHO_GIAI_TRINH' ? 112n : 90n;
      return { lineKey: r.dongBoqKey, wbs: lineOf.get(r.dongBoqKey)?.wbsNodeId ?? null, material: codeOfMaterial.get(r.vatTuId)!, issue: (allowed * pct) / 100n, demand: toMilli(r.nhuCau), level };
    });
    // Chưa có nhật ký đã xác nhận: lấy 2 dòng có định mức đầu tiên, chỉ đưa vật tư về kho (5% nhu cầu), chưa xuất — trừ dự án có
    // tình huống "chặn chờ giải trình" (phiếu xuất vượt ngưỡng cần duyệt để nháp).
    const noDiary = picks.length === 0;
    if (noDiary) {
      for (const r of compare.dong.filter((x) => x.coDinhMuc && toMilli(x.nhuCau) > 0n).slice(0, 2)) {
        const demand = toMilli(r.nhuCau);
        picks.push({ lineKey: r.dongBoqKey, wbs: lineOf.get(r.dongBoqKey)?.wbsNodeId ?? null, material: codeOfMaterial.get(r.vatTuId)!, issue: (demand * 5n) / 100n, demand, level: null });
      }
    }
    if (!picks.length) return 'XONG';

    // Số cần đưa về kho theo vật tư: lượng sẽ xuất + 10% dự phòng (còn tồn).
    const need = new Map<string, bigint>();
    for (const x of picks) need.set(x.material, (need.get(x.material) ?? 0n) + (x.issue * 110n) / 100n);
    const priceOf = (ma: string) => BigInt(PRICE_OF_GROUP[specOf.get(ma)?.nhom] ?? 100_000);

    // 3. Đường mua cho vật tư thứ nhất (dự án có nhật ký): đề xuất → duyệt → đơn mua → duyệt → nhập kho theo đơn mua.
    const transfer = new Map(need);
    if (!noDiary) {
      const first = picks[0].material;
      const price = priceOf(first);
      const cap = (ORDER_CAP * 1000n) / price; // phần nghìn đơn vị
      // Mỗi dòng đề xuất không vượt nhu cầu theo định mức của dòng BOQ đó; cả đơn giữ dưới hạn mức một cấp.
      const firstPicks = picks.filter((x) => x.material === first);
      const wanted = firstPicks.map((x) => minBig((x.issue * 110n) / 100n, x.demand));
      const wantedTotal = wanted.reduce((sum, q) => sum + q, 0n);
      const shares = wantedTotal > cap ? wanted.map((q) => (q * cap) / wantedTotal) : wanted;
      const qty = shares.reduce((sum, q) => sum + q, 0n);
      if (qty > 0n) {
        const req = await this.call(await manager(), 'POST', `/du-an/${projectId}/de-xuat-vat-tu`, {
          ngay: addDays(today, -16),
          ghiChu: 'Đề xuất vật tư giả lập',
          dong: firstPicks.map((x, i) => ({ vatTuId: materialId(first), soLuong: fromMilli(shares[i]), ngayCan: addDays(today, -13), dongBoqKey: x.lineKey, hangMucId: x.wbs })).filter((_d, i) => shares[i] > 0n),
        });
        await this.call(await manager(), 'POST', `/de-xuat-vat-tu/${req.id}/gui`);
        const approved = await this.call(await director(), 'POST', `/de-xuat-vat-tu/${req.id}/duyet`, {});
        const suppliers = (await this.call(purchasing, 'GET', '/nha-cung-cap')) as { id: string; ma: string }[];
        const ncc = this.data.doiTac.filter((x: Json) => [x.vaiTro].flat().includes('NHA_CUNG_CAP'));
        const supplierCode = `${ncc[hash(code) % ncc.length].ma}${this.sfx}`;
        const supplier = suppliers.find((s) => s.ma === supplierCode);
        if (!supplier) throw new Error(`Không tìm thấy nhà cung cấp giả lập ${supplierCode}.`);
        const order = await this.call(purchasing, 'POST', `/du-an/${projectId}/don-mua`, {
          ngay: addDays(today, -15),
          nhaCungCapId: supplier.id,
          thueSuatPhanVan: 800,
          ngayGiaoDuKien: addDays(today, -13),
          dieuKhoanThanhToan: 'Thanh toán trong 30 ngày kể từ ngày giao đủ hàng (giả lập)',
          dong: (approved.dong as { id: string; soLuongDuyet?: string; soLuong: string }[]).map((d) => ({ dongDeXuatId: d.id, soLuong: d.soLuongDuyet ?? d.soLuong, donGia: price.toString() })),
        });
        await this.call(purchasing, 'POST', `/don-mua/${order.id}/trinh`);
        await this.call(await director(), 'POST', `/don-mua/${order.id}/duyet`, {});
        const receipt = await this.call(keeper, 'POST', `/kho/${siteStore}/phieu`, {
          loai: 'PHIEU_NHAP',
          ngay: addDays(today, -13),
          donMuaId: order.id,
          soChungTu: `BBGN-${code}${this.sfx} (giả lập)`,
          dong: (order.dong as { id: string; soLuong: string }[]).map((d) => ({ dongDonMuaId: d.id, soLuong: d.soLuong })),
        });
        await this.call(keeper, 'POST', `/phieu-kho/${receipt.id}/ghi-so`);
        transfer.set(first, need.get(first)! > qty ? need.get(first)! - qty : 0n);
      }
    }

    // 4. Phần còn lại: nhập kho tổng (tồn chuyển sang phần mềm) rồi điều chuyển về kho công trình.
    const moving = [...transfer].filter(([, q]) => q > 0n);
    if (moving.length) {
      const stockIn = await this.call(this.admin, 'POST', `/kho/${mainStore}/phieu`, {
        loai: 'PHIEU_NHAP',
        ngay: addDays(today, -20),
        soChungTu: `TDK-${code}${this.sfx} (giả lập)`,
        lyDo: 'Tồn kho tổng chuyển sang phần mềm (giả lập)',
        dong: moving.map(([ma, q]) => ({ vatTuId: materialId(ma), soLuong: fromMilli(q), donGia: priceOf(ma).toString() })),
      });
      await this.call(this.admin, 'POST', `/phieu-kho/${stockIn.id}/ghi-so`);
      const move = await this.call(this.admin, 'POST', `/kho/${mainStore}/phieu`, {
        loai: 'DIEU_CHUYEN',
        ngay: addDays(today, -12),
        khoNhanId: siteStore,
        lyDo: `Chuyển vật tư từ kho tổng về công trình ${code} (giả lập)`,
        dong: moving.map(([ma, q]) => ({ vatTuId: materialId(ma), soLuong: fromMilli(q) })),
      });
      await this.call(this.admin, 'POST', `/phieu-kho/${move.id}/ghi-so`);
    }

    // 5. Xuất cho hạng mục (ghi sổ; mức cảnh báo vẫn ghi sổ). Dự án chặn chờ giải trình: phiếu vượt ngưỡng để nháp chờ duyệt.
    if (!noDiary) {
      for (const x of picks) {
        if (x.issue <= 0n) continue;
        const blocked = x.level === 'CHAN_CHO_GIAI_TRINH';
        const issue = await this.call(keeper, 'POST', `/kho/${siteStore}/phieu`, {
          loai: 'PHIEU_XUAT',
          ngay: today,
          doiTuongXuat: 'HANG_MUC',
          hangMucId: x.wbs,
          lyDo: blocked
            ? 'Giải trình: hao hụt khi thi công trên sườn dốc cao hơn định mức, đề nghị cấp thêm (giả lập)'
            : x.level === 'CANH_BAO' ? 'Xuất bù hao hụt khi thi công (giả lập)' : 'Xuất vật tư thi công (giả lập)',
          dong: [{ vatTuId: materialId(x.material), soLuong: fromMilli(x.issue), dongBoqKey: x.lineKey }],
        });
        // Vượt ngưỡng cần duyệt: để nháp, chờ giám đốc dự án duyệt (chặn chờ giải trình).
        if (!blocked) await this.call(keeper, 'POST', `/phieu-kho/${issue.id}/ghi-so`);
      }
    } else if (scenario === 'CHAN_CHO_GIAI_TRINH') {
      const x = picks[0];
      await this.call(keeper, 'POST', `/kho/${siteStore}/phieu`, {
        loai: 'PHIEU_XUAT',
        ngay: today,
        doiTuongXuat: 'HANG_MUC',
        hangMucId: x.wbs,
        lyDo: 'Giải trình: cần vật tư thi công trước khi nhật ký các ngày qua được xác nhận (giả lập)',
        dong: [{ vatTuId: materialId(x.material), soLuong: fromMilli(x.issue), dongBoqKey: x.lineKey }],
      });
    }

    // 6. Đề xuất còn chờ duyệt (tình huống của kịch bản): 10% nhu cầu của dòng thứ hai (hoặc thứ nhất).
    if ((p.tinhHuong ?? []).includes('DE_XUAT_VAT_TU_CHO_DUYET')) {
      const x = picks[1] ?? picks[0];
      const pending = await this.call(await manager(), 'POST', `/du-an/${projectId}/de-xuat-vat-tu`, {
        ngay: addDays(today, -1),
        ghiChu: 'Đề xuất vật tư đợt tiếp theo (giả lập)',
        dong: [{ vatTuId: materialId(x.material), soLuong: fromMilli(x.demand / 10n || 1000n), ngayCan: addDays(today, 5), dongBoqKey: x.lineKey, hangMucId: x.wbs }],
      });
      await this.call(await manager(), 'POST', `/de-xuat-vat-tu/${pending.id}/gui`);
    }
    return 'XONG';
  }

  // ================================================================ GL-4e: bổ sung cho máy đã nạp từ trước

  /**
   * Tài khoản trong công ty có trong tệp mà cơ sở dữ liệu chưa có (tệp sinh lại có thêm người) thì tạo; vai trò theo dự án còn thiếu
   * thì gán — chỉ ở dự án đã nạp. Không đổi, không xóa tài khoản, vai trò đã có; chạy lại không tạo trùng.
   */
  private async addMissingAccounts(): Promise<'XONG'> {
    const read = async () => (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string; roles: { role: string; projectId: string | null }[] }[];
    const before = new Set((await read()).map((u) => u.username));
    for (const u of this.data.nguoiDung.filter((x: Json) => !x.taiKhoanNgoai && !before.has(this.username(x)))) {
      const created = await this.call(this.admin, 'POST', '/nguoi-dung', { tenDangNhap: this.username(u), hoTen: u.hoTen, matKhau: this.opts.password });
      if (u.toanCongTy) await this.call(this.admin, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: null });
    }
    const users = new Map((await read()).map((u) => [u.username, u]));
    this.userIds = new Map([...users].map(([name, u]) => [name, u.id]));
    const projects = new Map(((await this.call(this.admin, 'GET', '/du-an')) as { id: string; code: string }[]).map((x) => [x.code, x.id]));
    for (const u of this.data.nguoiDung.filter((x: Json) => !x.taiKhoanNgoai && !x.toanCongTy)) {
      const row = users.get(this.username(u))!;
      for (const code of u.duAn) {
        const projectId = projects.get(`${code}${this.sfx}`);
        if (!projectId || row.roles.some((r) => r.role === u.vaiTro && r.projectId === projectId)) continue;
        await this.call(this.admin, 'POST', `/nguoi-dung/${row.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: projectId });
      }
    }
    await this.linkAccountsToEmployees(users);
    return 'XONG';
  }

  /**
   * GD-21b: hồ sơ nhân viên giả lập chưa nối tài khoản mà tài khoản cùng mã nhân viên đã có thì nối. Máy chạy thử tạo nhân viên (phần
   * to-chuc:don-vi) trước khi có tài khoản thêm sau vào tệp, nên tài khoản đó không tự đánh giá chỉ tiêu được (404 ở phần van-phong).
   * Chỉ nối khi cả hai bên đều chưa nối với ai (không đổi liên kết đã có).
   */
  private async linkAccountsToEmployees(users: Map<string, { id: string }>): Promise<void> {
    const employees = new Map(((await this.call(this.admin, 'GET', '/nhan-vien')) as { id: string; ma: string }[]).map((e) => [e.ma, e.id]));
    if (!employees.size) return;
    const linkedUsers = new Set<string>();
    const pending: { employeeId: string; userId: string }[] = [];
    for (const u of this.data.nguoiDung.filter((x: Json) => x.maNhanVien && !x.taiKhoanNgoai)) {
      const employeeId = employees.get(`${u.maNhanVien}${this.sfx}`);
      const userId = users.get(this.username(u))?.id;
      if (!employeeId || !userId) continue;
      const detail = (await this.call(this.admin, 'GET', `/nhan-vien/${employeeId}`)) as { taiKhoan: { id: string } | null };
      if (detail.taiKhoan) linkedUsers.add(detail.taiKhoan.id);
      else pending.push({ employeeId, userId });
    }
    for (const x of pending) {
      if (linkedUsers.has(x.userId)) continue;
      try {
        await this.call(this.admin, 'PUT', `/nhan-vien/${x.employeeId}/tai-khoan`, { taiKhoanId: x.userId });
        linkedUsers.add(x.userId);
      } catch (e) {
        // Tài khoản đã nối nhân viên khác (409): giữ nguyên liên kết đã có, ghi lại.
        if (!String(e).includes('409')) throw e;
        this.opts.log?.(`Không nối tài khoản vào nhân viên ${x.employeeId}: ${String(e).slice(0, 200)}`);
      }
    }
  }

  /**
   * KT-VT-6 (issue #53): tạo tài khoản kiêm nhiệm GIẢ và gán từng vai trò ở đúng dự án ghi trong tệp. Chạy lại không tạo trùng
   * (đã có tài khoản thì dùng lại, vai trò đã gán thì bỏ qua). Dự án chưa có (chưa nạp) thì báo lỗi rõ, không đoán.
   */
  private async multiRoleAccounts(): Promise<void> {
    const read = async () => (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string; roles: { role: string; projectId: string | null }[] }[];
    const projects = new Map(((await this.call(this.admin, 'GET', '/du-an')) as { id: string; code: string }[]).map((x) => [x.code, x.id]));
    for (const u of multiRoleAccountsOf(this.data)) {
      const username = this.username(u);
      let row = (await read()).find((x) => x.username === username);
      if (!row) {
        const created = await this.call(this.admin, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: u.hoTen, matKhau: this.opts.password });
        row = { id: created.id, username, roles: [] };
      }
      for (const r of u.vaiTro as { vaiTro: string; duAn: string[] }[]) {
        for (const code of r.duAn) {
          const projectId = projects.get(`${code}${this.sfx}`);
          if (!projectId) throw new Error(`Tài khoản kiêm nhiệm ${username}: dự án ${code} chưa có (phần du-an:${code} chưa nạp).`);
          if (row.roles.some((x) => x.role === r.vaiTro && x.projectId === projectId)) continue;
          await this.call(this.admin, 'POST', `/nguoi-dung/${row.id}/vai-tro`, { vaiTro: r.vaiTro, duAnId: projectId });
        }
      }
    }
  }

  /**
   * GD-25b (góp ý GY-0005): tài khoản ngoài có trong tệp mà chưa có thì mời theo cơ chế tài khoản ngoài; nhà cung cấp có tài khoản ngoài
   * thì có một yêu cầu báo giá đang nhận ở dự án được mời — xem `fake-company-gd25b.ts`. Không đổi, không xóa gì đã có; chạy lại không
   * tạo trùng (tài khoản đã có thì bỏ qua, yêu cầu báo giá GD-25b đã có thì bỏ qua).
   */
  private async gd25bTopUp(): Promise<'XONG'> {
    const rows = (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
    const projects = new Map(((await this.call(this.admin, 'GET', '/du-an')) as { id: string; code: string }[]).map((x) => [x.code, x.id]));
    const partners = await this.partnerMap();
    const projectIdOf = (code: string) => projects.get(`${code}${this.sfx}`);
    const plans = missingExternalAccounts(this.data.nguoiDung, new Set(rows.map((r) => r.username)), projectIdOf, (u) => this.username(u), (key) => partners.get(key));
    for (const plan of plans) {
      await this.call(this.admin, 'POST', '/tai-khoan-ngoai', { ...plan, matKhau: this.opts.password });
      this.opts.log?.(`GD-25b: đã tạo tài khoản ngoài ${plan.tenDangNhap} (${plan.vaiTro}).`);
    }
    this.userIds = null;
    const today = isoDay(this.opts.today);
    const ids = new Map(((await this.call(this.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    for (const u of this.data.nguoiDung.filter((x: Json) => x.taiKhoanNgoai && x.vaiTro === 'NHA_CUNG_CAP' && x.doiTac)) {
      const partner = this.data.doiTac.find((x: Json) => x.khoa === u.doiTac);
      const supplierId = partners.get(u.doiTac);
      const trade = PROCUREMENT_TRADES.find((tr) => tr.nhaCungCap.some((k) => String(partner?.ten ?? '').includes(k)));
      if (!partner || !supplierId || !trade) continue;
      const materials = (this.data.vatTu as Json[]).filter((m) => trade.nhom.includes(m.nhom)).slice(0, 2)
        .map((m, i) => ({ id: ids.get(`${m.ma}${this.sfx}`), soLuong: trade.soLuong[i] ?? trade.soLuong[0]!, gia: BigInt(PRICE_OF_GROUP[m.nhom] ?? 100_000) }))
        .filter((m): m is { id: string; soLuong: string; gia: bigint } => Boolean(m.id));
      if (!materials.length) continue;
      for (const code of u.duAn as string[]) {
        const projectId = projectIdOf(code);
        if (!projectId) continue;
        const made = await openSupplierRfq(this.api, {
          manager: await this.token(this.username(this.actor('CHI_HUY_TRUONG', code))),
          director: await this.token(this.username(this.actor('GIAM_DOC_DU_AN', code))),
          purchasing: await this.token(this.username(this.actor('PHONG_VAT_TU', code))),
        }, { code, projectId, supplierId, today, materials, addDays });
        if (made) this.opts.log?.(`GD-25b: đã lập yêu cầu báo giá đang nhận ở ${code} cho ${u.tenDangNhap}.`);
      }
    }
    return 'XONG';
  }

  /** GY-0040c: xem `fake-company-gy0040c.ts`. Hai dự án thử là hai dự án đầu và thứ tư có chuỗi mua hàng (GLC-NA-01, GLC-NA-04 trong tệp hiện tại). */
  private async gy0040cTopUp(): Promise<'XONG'> {
    const projects = (await this.call(this.admin, 'GET', '/du-an')) as { id: string; code: string; phaseCode: string | null }[];
    const setup = await this.call(this.admin, 'GET', '/cau-hinh-khoi-tao-du-an');
    const catalog = (setup.danhMuc ?? setup) as { giaiDoan: { ma: string }[] };
    // GL-CAU-01 là dự án của bộ M1 (tệp khác), đang thi công.
    const phases = missingPhases([...this.data.duAn, { ma: 'GL-CAU-01', giaiDoan: 'DANG_THI_CONG' }], projects, new Set(catalog.giaiDoan.map((x) => x.ma)), this.sfx);
    for (const p of phases) await this.call(this.admin, 'PATCH', `/du-an/${p.id}`, { giaiDoan: p.giaiDoan });
    if (phases.length) this.opts.log?.(`GY-0040c: đã ghi giai đoạn cho ${phases.length} dự án giả lập còn trống.`);

    const ids = new Map(((await this.call(this.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const today = isoDay(this.opts.today);
    const list = supplierProjects(this.data).filter((p: Json) => projects.some((x) => x.code === `${p.ma}${this.sfx}`));
    const linesOf = (nhom: string, soLuong: string[]) => (this.data.vatTu as Json[]).filter((m) => m.nhom === nhom)
      .flatMap((m) => { const id = ids.get(`${m.ma}${this.sfx}`); return id ? [id] : []; })
      .slice(0, soLuong.length).map((vatTuId, i) => ({ vatTuId, soLuong: soLuong[i]! }));
    const idOf = (code: string) => projects.find((x) => x.code === `${code}${this.sfx}`)!.id;
    const manager = (code: string) => this.token(this.username(this.actor('CHI_HUY_TRUONG', code)));
    // Người duyệt: chỉ đăng nhập tài khoản giả lập nội bộ (tên có đuôi `.gialap`, chung mật khẩu của lệnh nạp), không dùng tài khoản quản trị,
    // theo đúng danh sách mà phiên duyệt đang chờ.
    const approvers = async (userIds: string[]) => {
      const users = (await this.call(this.admin, 'GET', '/nguoi-dung')) as { id: string; username: string; external: boolean; roles: { role: string }[] }[];
      const names = users.filter((u) => userIds.includes(u.id) && !u.external && u.username.endsWith(`.gialap${this.sfx}`) && !u.roles.some((r) => r.role === 'QUAN_TRI')).map((u) => u.username);
      const tokens: string[] = [];
      for (const name of names) {
        const token = await this.token(name).catch(rejectedOnly([401, 403])); // tài khoản đã đổi mật khẩu, bị khóa thì bỏ qua
        if (token) tokens.push(token);
      }
      return tokens;
    };
    const buy = list[0];
    if (buy) {
      const made = await addRequisition(this.api, { manager: await manager(buy.ma), approvers },
        { projectId: idOf(buy.ma), today, ngayCan: addDays(today, 14), ghiChu: GY0040C_NOTES.daDuyet, dong: linesOf('THEP', ['12', '10', '8', '6']) });
      if (made === 'THEM') this.opts.log?.(`GY-0040c: đã thêm đề xuất vật tư đã duyệt ở ${buy.ma}.`);
      if (made === 'CHO_NGUOI_DUYET') this.opts.log?.(`GY-0040c: đề xuất vật tư ở ${buy.ma} đã gửi, còn chờ duyệt (không tài khoản giả lập nào duyệt được cấp đang chờ).`);
    }
    const wait = list[3];
    if (wait) {
      const made = await addRequisition(this.api, { manager: await manager(wait.ma), approvers: null },
        { projectId: idOf(wait.ma), today, ngayCan: addDays(today, 14), ghiChu: GY0040C_NOTES.choDuyet, dong: linesOf('XI_MANG', ['40', '25']) });
      if (made === 'THEM') this.opts.log?.(`GY-0040c: đã thêm đề xuất vật tư chờ duyệt ở ${wait.ma}.`);
    }
    // Hóa đơn chờ duyệt trả: thử lần lượt từng dự án, có một cái là đủ. Dự án không nhập được (kỳ kho đã khóa…) thì sang dự án sau.
    for (const [i, p] of list.entries()) {
      const keeper = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'THU_KHO' && u.duAn.includes(p.ma));
      const storeId = await this.warehouseId(this.data.kho.find((k: Json) => k.duAn === p.ma)?.ma);
      if (!keeper || !storeId) continue;
      try {
        const made = await addPendingInvoice(this.api, { keeper: await this.token(this.username(keeper)), accountant: await this.token(this.username(this.actor('KE_TOAN', p.ma))) },
          { projectId: idOf(p.ma), storeId, today, hanThanhToan: addDays(today, 30), so: String(900 + i).padStart(7, '0'), kyHieu: `1C26T${String.fromCharCode(65 + (i % 26))}C` });
        if (made === 'THEM') this.opts.log?.(`GY-0040c: đã thêm hóa đơn chờ duyệt trả ở ${p.ma}.`);
        if (made !== 'KHONG') break; // đã có sẵn ở một dự án thì không thêm ở dự án khác
      } catch (error) {
        this.opts.log?.(`GY-0040c: chưa thêm được hóa đơn chờ duyệt ở ${p.ma}: ${String((error as Error).message ?? error).slice(0, 200)}`);
      }
    }
    return 'XONG';
  }

  private async openInvoiceApprovals(): Promise<'XONG'> {
    // Máy chạy thử (không có đuôi mã): xét mọi dự án, kể cả dự án người thử tự lập. Kiểm thử chạy chung cơ sở dữ liệu thì chỉ xét dự án của mình.
    const all = (await this.call(this.admin, 'GET', '/du-an')) as { id: string; code: string }[];
    const projects = this.sfx ? all.filter((p) => p.code.endsWith(this.sfx)) : all;
    const opened = await openInvoiceApprovals(this.api, this.admin, projects.map((p) => p.id));
    if (opened) this.opts.log?.(`GY-0042b: đã đưa ${opened} hóa đơn nhà cung cấp đang chờ vào luồng duyệt.`);
    return 'XONG';
  }

  /** Dự án có kỹ thuật hiện trường mà chưa có nhật ký thì nạp nhật ký theo ca (như GL-4), rồi thẻ chấm công – ca máy (như GL-4c) nếu chưa có. */
  private async addMissingDiaries(code: string): Promise<'XONG'> {
    const p = this.data.duAn.find((x: Json) => x.ma === code);
    const project = await this.projectByCode(code);
    if (!p || !project) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu (phần du-an:${code} chưa nạp).`);
    const engineerUser = this.data.nguoiDung.find((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(code));
    if (!engineerUser || !(p.kichBan?.soNgayNhatKy > 0)) return 'XONG';
    const engineer = await this.token(this.username(engineerUser));
    if (((await this.call(engineer, 'GET', `/du-an/${project.id}/nhat-ky`)) as unknown[]).length === 0) await this.diaries(p, project.id);
    await this.timesheets(code); // đã có thẻ thì trả "dở dang" và không làm gì
    return 'XONG';
  }
}

/** GL-4c: số ngày có nhật ký gần nhất được chấm công (do phần mềm chọn cho dữ liệu giả). */
export const TIMESHEET_DAYS = 14;

/**
 * GL-4d: vật tư chính và định mức (đơn vị vật tư trên một đơn vị khối lượng) theo loại công việc — phần chữ của mã hiệu BOQ trong tệp
 * (GLC.BT1 → BT). Số do phần mềm chọn cho dữ liệu giả, KHÔNG phải định mức nhà nước. Loại công việc không có ở đây thì không gắn định mức.
 */
export const NORM_OF_WORK: Record<string, [string, string]> = {
  BT: ['GLC-VT-059', '1.025'], // bê tông mố, trụ → bê tông thương phẩm C30
  BK: ['GLC-VT-058', '1.025'], // bê tông thân kè → C25
  RA: ['GLC-VT-058', '0.35'], // rãnh dọc bê tông (m) → C25
  CK: ['GLC-VT-060', '0.85'], // cọc khoan nhồi D1000 (m) → C35
  CT: ['GLC-VT-013', '1.02'], // cốt thép → thép thanh vằn D18
  CP: ['GLC-VT-046', '1.25'], // móng cấp phối đá dăm loại II
  BN: ['GLC-VT-054', '0.17'], // bê tông nhựa dày 7 cm (m2) → tấn
  TN: ['GLC-VT-051', '0.001'], // tưới nhựa thấm bám 1 kg/m2 → tấn
  ATG: ['GLC-VT-095', '1'], // hộ lan tôn lượn sóng
  GC: ['GLC-VT-029', '1'], // gối cầu cao su
  KC: ['GLC-VT-034', '1'], // khe co giãn răng lược
  VD: ['GLC-VT-098', '1.1'], // vải địa kỹ thuật
  CC: ['GLC-VT-069', '1.01'], // cọc BTCT 30x30
  CH: ['GLC-VT-081', '0.5'], // cống hộp 2x2 m (m) → đốt 2 m
  SK: ['GLC-VT-091', '3.5'], // sơn kẻ đường nhiệt dẻo (m2) → kg
  CN: ['GLC-VT-115', '1.1'], // chống thấm màng khò nóng
  DT: ['GLC-VT-021', '1.03'], // dầm thép tổ hợp → thép hình
  CV: ['GLC-VT-073', '1'], // cọc ván thép tạm
};
/** GL-4d: đơn giá mua giả lập theo nhóm vật tư (đồng trên một đơn vị vật tư) — chỉ cho dữ liệu giả. */
const PRICE_OF_GROUP: Record<string, number> = {
  XI_MANG: 1_650_000, THEP: 15_800_000, DU_UNG_LUC: 32_000_000, GOI_CAU: 4_500_000, KHE_CO_GIAN: 6_800_000, DA: 380_000, CAT: 320_000, CAP_PHOI: 290_000,
  NHUA: 14_500_000, BE_TONG_NHUA: 1_450_000, BE_TONG_TP: 1_380_000, COC: 480_000, ONG_CONG: 2_600_000, AN_TOAN_GT: 650_000, SON: 38_000, HO_LAN: 650_000,
  DIA_KY_THUAT: 18_000, COP_PHA: 250_000, PHU_KIEN: 60_000, PHU_GIA: 45_000, NHIEN_LIEU: 21_000, KHAC: 100_000,
};
/** GL-4d: giá trị trước thuế tối đa của một đơn mua giả lập — giữ dưới hạn mức duyệt một cấp mặc định (giám đốc dự án). */
const ORDER_CAP = 400_000_000n;
const minBig = (...values: bigint[]) => values.reduce((m, v) => (v < m ? v : m));

const DAY_MS = 86_400_000;
function isoDay(d: Date): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10);
}
function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
/** Khối lượng dạng chuỗi thập phân → số nguyên phần nghìn (làm tròn xuống ở chữ số thứ tư). */
function toMilli(value: string): bigint {
  const [i, f = ''] = String(value).split('.');
  return BigInt(i) * 1000n + BigInt((f + '000').slice(0, 3));
}
function fromMilli(v: bigint): string {
  const s = v.toString().padStart(4, '0');
  return `${s.slice(0, -3)}.${s.slice(-3)}`;
}
/** Băm chuỗi cố định (chọn thời tiết…) — không dùng số ngẫu nhiên, chạy lại ra đúng như cũ. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

interface BoqRow {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  wbsNodeId: string | null;
  quantity: string;
  amount: string;
  part: { code: string };
}

interface WorkPlan {
  main: { id: string };
  lines: BoqRow[];
  shifts: string[];
  slots: { date: string; shift: string }[];
  perSlot: { line: BoqRow; milli: bigint }[][];
}

interface WbsTreeNode {
  id: string;
  code: string;
  name: string;
  children?: WbsTreeNode[];
}

/** Khoản mục chi phí của tình huống "vượt chi phí" trong tệp dữ liệu → mã khoản mục chi phí (danh mục M12). */
const COST_CODE_OF: Record<string, string> = { VAT_LIEU: 'VL', NHAN_CONG: 'NC', MAY: 'MTC', THAU_PHU: 'TP', CHUNG: 'CPC' };

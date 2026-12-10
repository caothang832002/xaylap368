// M14 (docs/51 mục M14.3, M14.4): loại chứng từ của bộ luồng duyệt chung — hằng trong mã, không phải bảng. Mỗi loại khai: tên, bảng
// hạn mức MẶC ĐỊNH (do phiên tự động đặt để giữ hành vi hiện tại, CHƯA PHẢI QUY CHẾ CỦA 368), quyền xem số tiền của phân hệ gốc, và hàm
// lấy số tiền, dự án, hợp đồng, người lập của chứng từ.
// - Việc M14-1 chỉ dựng bộ chung; nối các phân hệ (gọi submit/decide khi trình, duyệt) là việc M14-2. Loại chưa nối phân hệ (`noiPhanHe`
//   = false) thì chỉ trình, duyệt qua API chung khi là `KHAC`; các loại khác trình, duyệt ở trang chứng từ gốc.
import { ROLE_PERMISSIONS, type Permission } from '../access/permissions.js';
import type { Role } from '../generated/prisma/enums.js';
import { CHANGE_SETTING_KEY, changeConfigOf, requiredApprovalLevels, type ChangeConfig } from '../changes/changes-calc.js';
import { purchasingConfigFrom, PURCHASING_SETTING_KEY } from '../purchasing/purchasing-calc.js';
import type { DocValues, PolicySpec, TierCondition, TierSpec } from './approval-calc.js';

export const DOC_TYPES = [
  'DE_XUAT_VAT_TU',
  'DON_MUA',
  'HOA_DON_NCC_TRA',
  'KY_THANH_TOAN',
  'THAY_DOI_HOP_DONG',
  'DU_TOAN_NOI_BO',
  'BASELINE_TIEN_DO',
  'LENH_SUA_CHUA_MAY',
  'HOP_DONG_THUE_MAY',
  'GIA_DU_THAU',
  'QUYET_DINH_DU_THAU',
  'DE_NGHI_CHI',
  'KPI',
  'BANG_LUONG',
  'BANG_THUONG_KPI',
  'KE_HOACH_SAN_LUONG',
  'HUY_TAI_LIEU',
  'VAN_BAN_DI',
  'KE_HOACH_CHAT_LUONG',
  'DANH_GIA_THAU_PHU',
  'DE_NGHI_HOAN_UNG',
  'BIEU_MAU_NOI_BO',
  'KHAC',
] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const isDocType = (v: string): v is DocType => (DOC_TYPES as readonly string[]).includes(v);

/** Thông tin chứng từ phân hệ gốc đưa cho bộ chung lúc trình. */
export interface DocInfo {
  projectId: string | null;
  contractId: string | null;
  amount: bigint | null;
  days: number | null;
  creatorId: string | null;
  title: string | null;
  /** Người phân hệ gốc loại khỏi duyệt (ví dụ DE_NGHI_CHI: người ghi chi). */
  excludedApproverIds?: string[];
  /** M20-6e: chứng từ nói về nhân viên này (KPI cá nhân) — dùng cho điều kiện NHAN_VIEN_THUONG và cấp TRUONG_DON_VI_NHAN_VIEN. */
  employeeId?: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface DocTypeDef {
  ten: string;
  /** Số tiền dùng để so hạn mức: sau thuế hay trước thuế (khai báo của loại chứng từ). */
  soTien: 'SAU_THUE' | 'TRUOC_THUE' | 'KHONG';
  /** Quyền xem số tiền của phân hệ gốc (máy chủ che như phân hệ gốc); null = không có số tiền. */
  quyenXemTien: Permission | null;
  /** Hàm đọc chứng từ (qua client đã lọc phạm vi của người trình); null = loại chưa có bảng chứng từ. */
  docInfo: ((db: Db, id: string) => Promise<DocInfo | null>) | null;
  /**
   * M14-2: bảng mặc định đọc từ cấu hình riêng đang có của phân hệ (ví dụ bậc duyệt đơn mua ở `cau-hinh/mua-hang`) để giữ đúng hành vi
   * hiện tại khi chưa có bảng hạn mức HIEU_LUC. Không khai thì dùng DEFAULT_TIERS.
   * M14-2c: có `values` (giá trị điều kiện của chứng từ lúc trình, lúc xem trước) thì bảng mặc định được dựng ĐÚNG cho chứng từ đó — dùng khi
   * cấu hình riêng của phân hệ không diễn đạt được bằng bậc "hoặc" (ví dụ nhiều cấp có điều kiện độc lập của thay đổi hợp đồng).
   */
  defaultTiers?: (prisma: Db, values?: DocValues) => Promise<TierSpec[]>;
}

/** Vai trò có sẵn một quyền duyệt (gồm quản trị) — để bảng mặc định giữ đúng "ai đang duyệt được" của phân hệ dựa trên quyền. */
export function rolesWithPermission(permission: Permission): Role[] {
  return (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((r) => ROLE_PERMISSIONS[r].includes(permission));
}

/**
 * M32-5 (docs/67 mục 7 bài 10): bảng mặc định giữ đúng cách duyệt trước khi có khu vực — không đưa bốn vai trò mới của M32-3 (quyền của chúng
 * suy ra từ vai trò sẵn có) vào bảng mặc định. Công ty muốn dùng các vai trò này thì lập bảng hạn mức hoặc nạp bộ cấu hình mẫu.
 */
const REGION_ROLES: readonly Role[] = ['PHO_GIAM_DOC_KHU_VUC', 'PHO_GIAM_DOC_THUONG_TRUC', 'BAN_DIEU_HANH_KV', 'PHONG_TONG_HOP'];
const defaultRolesWith = (permission: Permission): Role[] => rolesWithPermission(permission).filter((r) => !REGION_ROLES.includes(r));

const level = (cap: number, vaiTro: TierSpec['cap'][number]['vaiTro'], phamVi: 'THEO_DU_AN' | 'TOAN_CONG_TY' = 'THEO_DU_AN') => ({ cap, vaiTro, phamVi, cach: 'MOT_NGUOI' as const, soGioNhac: 24 });
const oneLevel = (vaiTro: TierSpec['cap'][number]['vaiTro']): TierSpec[] => [{ bac: 1, dieuKien: [], cap: [level(1, vaiTro)] }];

/**
 * Bảng mặc định (phiên bản 0) — dùng khi loại chứng từ chưa có bảng hạn mức HIEU_LUC. Giữ hành vi hiện tại của từng phân hệ
 * (docs/51 mục M14.4). Chưa phải quy chế của 368.
 */
export const DEFAULT_TIERS: Record<DocType, TierSpec[]> = {
  // M9-3: đến 500.000.000 đồng (sau thuế) giám đốc dự án; trên thì ban giám đốc.
  DON_MUA: [
    { bac: 1, dieuKien: [{ loai: 'SO_TIEN', den: '500000000' }], cap: [level(1, ['GIAM_DOC_DU_AN'])] },
    { bac: 2, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'])] },
  ],
  // M11 mục 4.2: cấp 1 giám đốc dự án; thêm cấp 2 ban giám đốc khi vượt 5% giá hợp đồng, hoặc vượt 2.000.000.000 đồng, hoặc gia hạn trên 30 ngày.
  THAY_DOI_HOP_DONG: [
    { bac: 1, dieuKien: [{ loai: 'TY_LE_HOP_DONG', vuotPhanVan: 500 }, { loai: 'SO_TIEN', tu: '2000000001' }, { loai: 'SO_NGAY', vuot: 30 }], cap: [level(1, ['GIAM_DOC_DU_AN']), level(2, ['BAN_GIAM_DOC'])] },
    { bac: 2, dieuKien: [], cap: [level(1, ['GIAM_DOC_DU_AN'])] },
  ],
  // M9-3: người có VAT_TU_DE_XUAT_DUYET ở dự án (giám đốc dự án; quản trị có mọi quyền).
  DE_XUAT_VAT_TU: oneLevel(defaultRolesWith('VAT_TU_DE_XUAT_DUYET')),
  // M9-4: người có HOA_DON_NCC_DUYET_TRA hiện nay (kế toán trưởng; quản trị có mọi quyền).
  HOA_DON_NCC_TRA: oneLevel(defaultRolesWith('HOA_DON_NCC_DUYET_TRA')),
  // M4-2: người có THANH_TOAN_DUYET hiện nay (giám đốc dự án; quản trị có mọi quyền).
  KY_THANH_TOAN: oneLevel(defaultRolesWith('THANH_TOAN_DUYET')),
  // M14-2d: M12-5 — người có CHI_PHI_DU_TOAN_DUYET hiện nay (giám đốc dự án, ban giám đốc; quản trị có mọi quyền).
  DU_TOAN_NOI_BO: oneLevel(defaultRolesWith('CHI_PHI_DU_TOAN_DUYET')),
  // M14-2d: M12-1 — người có TIEN_DO_DUYET hiện nay (giám đốc dự án; quản trị có mọi quyền).
  BASELINE_TIEN_DO: oneLevel(defaultRolesWith('TIEN_DO_DUYET')),
  LENH_SUA_CHUA_MAY: oneLevel(['GIAM_DOC_DU_AN']),
  HOP_DONG_THUE_MAY: oneLevel(['GIAM_DOC_DU_AN']),
  // M17-3 (docs/51 mục M17.5): duyệt giá dự thầu — mặc định ban giám đốc (toàn công ty); giá dự thầu chưa thuộc dự án.
  GIA_DU_THAU: [{ bac: 1, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] }],
  // M17-2 (docs/51 mục M17.5): quyết định tham gia dự thầu — mặc định ban giám đốc (toàn công ty); cơ hội chưa thuộc dự án.
  QUYET_DINH_DU_THAU: [{ bac: 1, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] }],
  // M19-5: tạm ứng lương (không thuộc dự án) trình loại này — thêm kế toán trưởng (vai trò toàn công ty). Chưa phải quy chế của 368.
  DE_NGHI_CHI: oneLevel(['GIAM_DOC_DU_AN', 'KE_TOAN_TRUONG']),
  // M18-1 (docs/51 mục M18.4): duyệt kết quả bộ chỉ tiêu — mặc định ban giám đốc (toàn công ty). Người thuộc đối tượng được đánh giá bị loại.
  // M20-6e (docs/53 mục 4.6): bậc 1 — bộ cá nhân của nhân viên thường (không là trưởng đơn vị, không là chỉ huy trưởng) có trưởng đơn vị:
  // trưởng đơn vị của nhân viên duyệt. Bậc 2 giữ nguyên ban giám đốc cho bộ dự án, đơn vị, bộ của trưởng đơn vị, chỉ huy trưởng.
  KPI: [
    { bac: 1, dieuKien: [{ loai: 'NHAN_VIEN_THUONG' }], cap: [{ ...level(1, [], 'TOAN_CONG_TY'), nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN' }] },
    { bac: 2, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] },
  ],
  // M19-5 (docs/52 mục 4.6): bảng lương — mặc định cấp 1 kế toán trưởng, cấp 2 ban giám đốc (toàn công ty). Bảng mặc định do phiên tự
  // động đặt, chưa phải quy chế của 368 (368 sửa ở bảng hạn mức).
  BANG_LUONG: [{ bac: 1, dieuKien: [], cap: [level(1, ['KE_TOAN_TRUONG'], 'TOAN_CONG_TY'), level(2, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] }],
  // M20-6c (docs/53 mục 3.3): bảng thưởng KPI cá nhân (`kpiCaNhan.thuong`) — ban giám đốc duyệt (toàn công ty). Quy chế nội bộ 368.
  BANG_THUONG_KPI: [{ bac: 1, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] }],
  // M21-2 (docs/54 mục 4.1): kế hoạch sản lượng dự án — người có SAN_LUONG_KE_HOACH_DUYET (giám đốc dự án, ban giám đốc; quản trị). Chưa phải quy chế của 368.
  KE_HOACH_SAN_LUONG: oneLevel(defaultRolesWith('SAN_LUONG_KE_HOACH_DUYET')),
  // M28-2b (docs/61 mục 4.4): đề nghị hủy tài liệu kho hồ sơ đến hạn lưu trữ — "trưởng đơn vị giữ hồ sơ → ban giám đốc" (chờ 368 chốt).
  // Bậc 1: người lập đề nghị là nhân viên thường có trưởng đơn vị → cấp 1 trưởng đơn vị của người lập, cấp 2 ban giám đốc. Bậc 2 (người lập
  // là trưởng đơn vị, chỉ huy trưởng, hoặc chưa có hồ sơ nhân viên): ban giám đốc. Không có điều kiện tiền. Chưa phải quy chế của 368.
  HUY_TAI_LIEU: [
    { bac: 1, dieuKien: [{ loai: 'NHAN_VIEN_THUONG' }], cap: [{ ...level(1, [], 'TOAN_CONG_TY'), nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN' }, level(2, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] },
    { bac: 2, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] },
  ],
  // M28-4 (docs/61 mục 4.5): văn bản đi, nội bộ — "trưởng đơn vị người soạn → người ký". Bậc 1: người soạn là nhân viên thường có trưởng đơn
  // vị → cấp 1 trưởng đơn vị của người soạn, cấp 2 ban giám đốc (người ký). Bậc 2 (người soạn là trưởng đơn vị, chỉ huy trưởng, chưa có hồ sơ
  // nhân viên): ban giám đốc. Không có điều kiện tiền. Người ký theo loại văn bản: 368 sửa ở bảng hạn mức. Chưa phải quy chế của 368.
  VAN_BAN_DI: [
    { bac: 1, dieuKien: [{ loai: 'NHAN_VIEN_THUONG' }], cap: [{ ...level(1, [], 'TOAN_CONG_TY'), nguoiDuyet: 'TRUONG_DON_VI_NHAN_VIEN' }, level(2, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] },
    { bac: 2, dieuKien: [], cap: [level(1, ['BAN_GIAM_DOC'], 'TOAN_CONG_TY')] },
  ],
  // M31-1b (docs/64 mục 3.1): kế hoạch kiểm tra – thử nghiệm của dự án — mặc định chỉ huy trưởng lập → giám đốc dự án duyệt (một cấp, không có
  // điều kiện tiền). Chưa phải quy chế của 368 (368 sửa ở bảng hạn mức).
  KE_HOACH_CHAT_LUONG: oneLevel(['GIAM_DOC_DU_AN']),
  // M31-8 (docs/64 mục 4.6): bản đánh giá thầu phụ — mặc định giám đốc dự án duyệt (một bậc). Hợp đồng giao thầu giá trị lớn lên ban giám đốc
  // thì 368 thêm bậc theo số tiền (giá hợp đồng giao thầu ban đầu, trước thuế) ở bảng hạn mức. Quy chế nội bộ, chưa phải quy chế của 368.
  DANH_GIA_THAU_PHU: oneLevel(['GIAM_DOC_DU_AN']),
  // M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội đi luồng duyệt thường — mặc định như đề nghị chi (giám đốc dự án hoặc kế toán
  // trưởng). Chưa phải quy chế của 368; mẫu 368 đặt Phòng Tổng hợp → PGĐ thường trực hoặc Giám đốc ở bảng hạn mức.
  DE_NGHI_HOAN_UNG: oneLevel(['GIAM_DOC_DU_AN', 'KE_TOAN_TRUONG']),
  // SX-7b (docs/73 mục SX-7): bản ghi biểu mẫu, sổ theo dõi nội bộ (biểu mẫu bật "cần duyệt") — mặc định một cấp chỉ huy trưởng hoặc giám
  // đốc dự án của dự án (người lập bị loại). Chưa phải quy chế của 368 (368 sửa ở bảng hạn mức).
  BIEU_MAU_NOI_BO: oneLevel(['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN']),
  KHAC: oneLevel(['GIAM_DOC_DU_AN']),
};

export function defaultPolicy(docType: DocType): PolicySpec {
  return { id: null, phienBan: 0, hieuLucTu: new Date('2000-01-01T00:00:00.000Z'), bac: DEFAULT_TIERS[docType] };
}

/** Bảng mặc định có đọc cấu hình riêng của phân hệ (nếu loại chứng từ khai `defaultTiers`). */
export async function defaultPolicyFor(prisma: Db, docType: DocType, values?: DocValues): Promise<PolicySpec> {
  const dynamic = DOC_TYPE_DEFS[docType].defaultTiers;
  return dynamic ? { ...defaultPolicy(docType), bac: await dynamic(prisma, values) } : defaultPolicy(docType);
}

/**
 * M14-2c (docs/47 mục 4.2; docs/51 mục M14.4): bậc mặc định của THAY_DOI_HOP_DONG đọc cấu hình `capDuyet` (AppSetting `thayDoi`).
 * - Có giá trị của chứng từ: một bậc duy nhất gồm ĐÚNG các cấp `requiredApprovalLevels` chọn (cùng hàm M11 dùng trước đây) — giữ nguyên hành
 *   vi kể cả khi cấu hình có nhiều cấp với ngưỡng khác nhau (bậc chỉ kết hợp "hoặc" nên không diễn đạt chính xác được trong trường hợp đó).
 * - Không có giá trị (danh sách bảng, ủy quyền): bậc 1 = mọi cấp, khi vượt MỘT ngưỡng bất kỳ của các cấp có điều kiện; bậc 2 = các cấp
 *   luôn cần. Chính xác khi chỉ có một cấp có điều kiện (như mặc định).
 * Mỗi cấp một vai trò, phạm vi THEO_DU_AN (vai trò ở dự án hoặc toàn công ty) như kiểm tra cũ của M11.
 */
export function changeTiers(config: ChangeConfig, values?: DocValues): TierSpec[] {
  const toLevel = (s: { cap: number; vaiTro: string }) => level(s.cap, [s.vaiTro as Role]);
  if (values) {
    const plan = requiredApprovalLevels(config, { proposedAmount: values.amount ?? 0n, proposedDays: values.days ?? 0, contractValue: values.contractValue ?? 0n });
    return [{ bac: 1, dieuKien: [], cap: plan.map(toLevel) }];
  }
  const sorted = [...config.capDuyet].sort((a, b) => a.cap - b.cap);
  const always = sorted.filter((l) => l.luonCan);
  const conditions: TierCondition[] = sorted.filter((l) => !l.luonCan).flatMap((l) => [
    ...(l.vuotTyLeGiaHopDongPhanVan !== null ? [{ loai: 'TY_LE_HOP_DONG' as const, vuotPhanVan: l.vuotTyLeGiaHopDongPhanVan }] : []),
    ...(l.vuotGiaTri !== null ? [{ loai: 'SO_TIEN' as const, tu: (BigInt(l.vuotGiaTri) + 1n).toString() }] : []),
    ...(l.vuotSoNgayGiaHan !== null ? [{ loai: 'SO_NGAY' as const, vuot: l.vuotSoNgayGiaHan }] : []),
  ]);
  return conditions.length ? [{ bac: 1, dieuKien: conditions, cap: sorted.map(toLevel) }, { bac: 2, dieuKien: [], cap: always.map(toLevel) }] : [{ bac: 1, dieuKien: [], cap: always.map(toLevel) }];
}

export const DOC_TYPE_DEFS: Record<DocType, DocTypeDef> = {
  DE_XUAT_VAT_TU: {
    ten: 'Đề xuất vật tư',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.materialRequisition.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Đề xuất vật tư ${r.number}` };
    },
  },
  DON_MUA: {
    ten: 'Đơn mua',
    soTien: 'SAU_THUE',
    quyenXemTien: 'DON_MUA_XEM',
    // M9-3: bậc duyệt theo tổng sau thuế đọc từ cấu hình mua hàng (mỗi bậc một cấp, vai trò ở dự án hoặc toàn công ty).
    defaultTiers: async (prisma) => {
      const setting = await prisma.appSetting.findUnique({ where: { key: PURCHASING_SETTING_KEY } });
      return purchasingConfigFrom(setting?.value).bacDuyet.map((t, i) => ({ bac: i + 1, dieuKien: t.denGiaTri === null ? [] : [{ loai: 'SO_TIEN' as const, den: t.denGiaTri }], cap: [level(1, t.vaiTro as Role[])] }));
    },
    docInfo: async (db, id) => {
      const r = await db.purchaseOrder.findUnique({ where: { id } });
      if (!r) return null;
      // M9-9 (docs/58 mục E.3): người chọn báo giá không duyệt được đơn mua sinh ra từ quyết định chọn đó.
      const award = r.quotationAwardId ? await db.quotationAward.findUnique({ where: { id: r.quotationAwardId }, select: { chosenById: true } }) : null;
      return {
        projectId: r.projectId,
        contractId: null,
        amount: r.total,
        days: null,
        creatorId: r.createdById,
        title: `Đơn mua ${r.number}`,
        ...(award?.chosenById ? { excludedApproverIds: [award.chosenById] } : {}),
      };
    },
  },
  HOA_DON_NCC_TRA: {
    ten: 'Duyệt trả hóa đơn nhà cung cấp',
    soTien: 'SAU_THUE',
    quyenXemTien: 'CONG_NO_NCC_XEM',
    docInfo: async (db, id) => {
      const r = await db.supplierInvoice.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: null, amount: r.totalAmount, days: null, creatorId: r.createdById, title: `Hóa đơn nhà cung cấp số ${r.number}` };
    },
  },
  KY_THANH_TOAN: {
    ten: 'Kỳ thanh toán',
    soTien: 'SAU_THUE',
    quyenXemTien: 'DONG_TIEN_XEM',
    docInfo: async (db, id) => {
      const r = await db.paymentPeriod.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: r.contractId, amount: r.proposedAmount, days: null, creatorId: r.createdById, title: `Kỳ thanh toán số ${r.periodNo}` };
    },
  },
  THAY_DOI_HOP_DONG: {
    ten: 'Thay đổi hợp đồng',
    soTien: 'SAU_THUE',
    quyenXemTien: 'XEM_DON_GIA_GIAO_THAU',
    // M14-2c: cấp duyệt theo cấu hình `capDuyet` của M11 (tỷ lệ so với giá hợp đồng, số tiền, số ngày gia hạn).
    defaultTiers: async (prisma, values) => {
      const setting = await prisma.appSetting.findUnique({ where: { key: CHANGE_SETTING_KEY } });
      return changeTiers(changeConfigOf(setting?.value), values);
    },
    docInfo: async (db, id) => {
      const r = await db.contractChange.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: r.contractId, amount: r.proposedAmount, days: r.proposedDays, creatorId: r.createdById, title: `Thay đổi ${r.number}` };
    },
  },
  DU_TOAN_NOI_BO: {
    ten: 'Dự toán nội bộ',
    soTien: 'KHONG',
    quyenXemTien: 'CHI_PHI_XEM',
    docInfo: async (db, id) => {
      const r = await db.costBudget.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Dự toán nội bộ phiên bản ${r.version}` };
    },
  },
  BASELINE_TIEN_DO: {
    ten: 'Baseline tiến độ',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.scheduleBaseline.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.capturedById, title: `Baseline ${r.name}` };
    },
  },
  LENH_SUA_CHUA_MAY: { ten: 'Lệnh sửa chữa máy', soTien: 'SAU_THUE', quyenXemTien: 'DON_GIA_NOI_BO_XEM', docInfo: null },
  HOP_DONG_THUE_MAY: { ten: 'Hợp đồng thuê máy', soTien: 'TRUOC_THUE', quyenXemTien: 'DON_GIA_NOI_BO_XEM', docInfo: null },
  // M17-3: chứng từ là một phiên bản giá dự thầu (không thuộc dự án). Số tiền so hạn mức do trang giá dự thầu đưa (tổng giá trước thuế,
  // tính từ dòng và bảng giá); đọc lại ở đây không có số tiền. Người không có GIA_DU_THAU_XEM không thấy số tiền ở hộp Chờ tôi duyệt.
  GIA_DU_THAU: {
    ten: 'Giá dự thầu',
    soTien: 'TRUOC_THUE',
    quyenXemTien: 'GIA_DU_THAU_XEM',
    docInfo: async (db, id) => {
      const r = await db.bidEstimate.findUnique({ where: { id } });
      return r && { projectId: null, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Giá dự thầu phương án ${r.option}, phiên bản ${r.version}` };
    },
  },
  // M17-2: chứng từ là cơ hội dự thầu (không thuộc dự án); số tiền so hạn mức là giá gói thầu. Trình, duyệt ở trang cơ hội (src/bidding).
  QUYET_DINH_DU_THAU: {
    ten: 'Quyết định dự thầu',
    soTien: 'TRUOC_THUE',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.bidOpportunity.findUnique({ where: { id } });
      return r && { projectId: null, contractId: null, amount: r.packagePrice, days: null, creatorId: r.createdById, title: `Quyết định dự thầu ${r.code} — ${r.packageName}` };
    },
  },
  DE_NGHI_CHI: { ten: 'Đề nghị chi', soTien: 'SAU_THUE', quyenXemTien: 'DONG_TIEN_XEM', docInfo: null },
  // M18-1: chứng từ là bộ chỉ tiêu đã chốt kỳ (không có số tiền). Trình, duyệt ở trang bộ chỉ tiêu (src/kpi). Người loại khỏi duyệt do trang
  // bộ chỉ tiêu đưa khi trình (chỉ huy trưởng, giám đốc dự án của dự án; người thuộc đơn vị).
  KPI: {
    ten: 'Kết quả bộ chỉ tiêu',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.kpiScorecard.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.closedById ?? r.createdById, title: `Bộ chỉ tiêu ${r.fromDate.toISOString().slice(0, 10)} – ${r.toDate.toISOString().slice(0, 10)}`, employeeId: r.objectKind === 'CA_NHAN' ? r.employeeId : null };
    },
  },
  // M19-5: chứng từ là kỳ lương (không thuộc dự án, không đưa số tiền vào bộ duyệt — lương từng người chỉ xem ở trang kỳ lương theo
  // LUONG_XEM). Trình, duyệt ở trang kỳ lương (src/payroll).
  BANG_LUONG: {
    ten: 'Bảng lương',
    soTien: 'KHONG',
    quyenXemTien: 'LUONG_XEM',
    docInfo: async (db, id) => {
      const r = await db.payrollPeriod.findUnique({ where: { id } });
      return r && { projectId: null, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Bảng lương tháng ${r.month.toISOString().slice(0, 7)}` };
    },
  },
  // M20-6c: chứng từ là một lần trình bảng thưởng KPI (KpiBonusTable, toàn công ty, không có số tiền tổng). Trình, duyệt ở trang cấu hình
  // KPI cá nhân (src/kpi).
  BANG_THUONG_KPI: {
    ten: 'Bảng thưởng KPI cá nhân',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.kpiBonusTable.findUnique({ where: { id } });
      return r && { projectId: null, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Bảng thưởng KPI cá nhân trình ngày ${r.createdAt.toISOString().slice(0, 10)}` };
    },
  },
  // Tờ trình khác: không có bảng chứng từ riêng; số tiền, dự án, hợp đồng, số ngày do người trình nhập. Trình, duyệt qua API chung.
  KE_HOACH_SAN_LUONG: {
    ten: 'Kế hoạch sản lượng',
    soTien: 'KHONG',
    quyenXemTien: 'SAN_LUONG_XEM',
    docInfo: async (db, id) => {
      const r = await db.outputPlan.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: r.contractId, amount: null, days: null, creatorId: r.createdById, title: `Kế hoạch sản lượng năm ${r.year} phiên bản ${r.version}` };
    },
  },
  // M28-2b: chứng từ là đề nghị hủy tài liệu kho hồ sơ (không có số tiền). Trình, duyệt ở trang đề nghị hủy (src/doc-store/disposal.controller.ts).
  // Người lập gửi kèm hồ sơ nhân viên của mình (employeeId) để tìm trưởng đơn vị theo sơ đồ tổ chức.
  HUY_TAI_LIEU: {
    ten: 'Hủy tài liệu hết hạn lưu trữ',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.documentDisposalRequest.findUnique({ where: { id }, include: { _count: { select: { items: true } } } });
      return r && { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Đề nghị hủy tài liệu ${r.number} (${r._count.items} tài liệu)` };
    },
  },
  // M28-4: văn bản đi, nội bộ của sổ văn thư (không có số tiền). Trình, duyệt ở trang mục sổ (src/correspondence/approval.controller.ts).
  // Văn bản mật: tiêu đề phiên duyệt không chứa trích yếu.
  VAN_BAN_DI: {
    ten: 'Văn bản đi, nội bộ',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.correspondence.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: r.contractId, amount: null, days: null, creatorId: r.createdById, title: r.confidentiality === 'BINH_THUONG' ? `Văn bản đi: ${r.summary}`.slice(0, 300) : 'Văn bản đi (văn bản mật)' };
    },
  },
  // M31-1b: kế hoạch kiểm tra – thử nghiệm (không có số tiền). Trình, duyệt ở src/quality/quality-plans.controller.ts.
  KE_HOACH_CHAT_LUONG: {
    ten: 'Kế hoạch kiểm tra – thử nghiệm',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.qualityPlan.findUnique({ where: { id } });
      return r && { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Kế hoạch kiểm tra – thử nghiệm: ${r.name}`.slice(0, 300) };
    },
  },
  // M31-8: bản đánh giá thầu phụ (src/quality/subcontractor-evaluations.controller.ts). Số tiền so hạn mức = giá hợp đồng giao thầu ban đầu
  // (che theo XEM_DON_GIA_GIAO_THAU như phân hệ hợp đồng) — chỉ để 368 đặt bậc "hợp đồng giá trị lớn", không phải tiền của bản đánh giá.
  DANH_GIA_THAU_PHU: {
    ten: 'Đánh giá nhà thầu phụ',
    soTien: 'TRUOC_THUE',
    quyenXemTien: 'XEM_DON_GIA_GIAO_THAU',
    docInfo: async (db, id) => {
      const r = await db.subcontractorEvaluation.findUnique({ where: { id } });
      if (!r) return null;
      const c = await db.contract.findUnique({ where: { id: r.contractId }, select: { number: true, value: true } });
      return { projectId: r.projectId, contractId: r.contractId, amount: c?.value ?? null, days: null, creatorId: r.createdById, title: `Đánh giá thầu phụ — hợp đồng ${c?.number ?? ''} (${r.periodLabel ?? 'kết thúc hợp đồng'})`.slice(0, 300) };
    },
  },
  // M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội — số tiền là tổng các khoản tự quyết (gồm thuế GTGT). Người lập là đội trưởng.
  DE_NGHI_HOAN_UNG: {
    ten: 'Đề nghị hoàn ứng của đội',
    soTien: 'SAU_THUE',
    quyenXemTien: 'DON_MUA_XEM',
    docInfo: async (db, id) => {
      const r = await db.teamReimbursement.findUnique({ where: { id } });
      if (!r) return null;
      return { projectId: r.projectId, contractId: null, amount: r.total, days: null, creatorId: r.createdById, title: `Đề nghị hoàn ứng ${r.number}` };
    },
  },
  // SX-7b: bản ghi biểu mẫu nội bộ (không có trường tiền). Trình, duyệt ở src/internal-forms/internal-forms.controller.ts.
  BIEU_MAU_NOI_BO: {
    ten: 'Biểu mẫu nội bộ',
    soTien: 'KHONG',
    quyenXemTien: null,
    docInfo: async (db, id) => {
      const r = await db.internalFormEntry.findUnique({ where: { id } });
      if (!r) return null;
      const f = await db.internalForm.findUnique({ where: { id: r.formId }, select: { name: true } });
      return { projectId: r.projectId, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `${r.number}${f ? ` — ${f.name}` : ''}`.slice(0, 300) };
    },
  },
  KHAC: { ten: 'Tờ trình khác', soTien: 'SAU_THUE', quyenXemTien: null, docInfo: null },
};

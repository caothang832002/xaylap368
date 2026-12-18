// GD-25b (góp ý GY-0003, GY-0004, GY-0005 ngày 18/12; docs/gd25b-doi-chieu-tai-lieu-kiem-thu.md): phần bù của bộ công ty giả lập cho máy
// đã nạp từ trước. Chỉ THÊM, không xóa, không đổi dữ liệu đã có. Chỉ dữ liệu GIẢ trong data/gia-lap/.
//
// 1. Tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ, nhà cung cấp) có trong tệp mà cơ sở dữ liệu chưa có. Tài khoản ngoài được tạo
//    ở phần `du-an:<mã>`; tài khoản thêm vào tệp SAU khi máy chạy thử đã nạp phần dự án đó (nhacungcap.na01.gialap, thêm ở M8-10 ngày 05/12)
//    nên chưa bao giờ được tạo, đăng nhập báo sai tên hoặc mật khẩu (GY-0005). Tạo đúng cơ chế mời tài khoản ngoài của phần mềm
//    (POST /tai-khoan-ngoai: một dự án, gắn đối tác), mật khẩu là mật khẩu giả lập của lệnh nạp (SEED_PASSWORD).
// 2. Nhà cung cấp có tài khoản ngoài: một yêu cầu báo giá ĐANG NHẬN ở dự án được mời, mời đối tác của tài khoản qua cổng nhà cung cấp,
//    hạn nhận 14 ngày sau lúc nạp, để bài thử "Gửi báo giá" của tài liệu kiểm thử làm được. Yêu cầu báo giá của chuỗi mua hàng GL-8a ở
//    dự án này đã đóng (hạn nhận là lúc nạp cộng vài phút). Đề xuất vật tư gốc: chỉ huy trưởng lập, giám đốc dự án duyệt (người lập không tự
//    duyệt); phòng vật tư lập và gửi yêu cầu báo giá. Số lượng, đơn giá ước tính là số giả.
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** Phần nạp bù GD-25b (một phần toàn công ty, nối sau cùng cùng các phần GL-8 trở đi). */
export const GD25B_UNIT = 'bo-sung-gd25b:cong-ty';

/** Ghi chú của đề xuất vật tư GD-25b (bài kiểm thử phần GL-4d tách đề xuất này ra như đề xuất của chuỗi mua hàng). */
export const GD25B_REQUISITION_NOTE = 'Đề xuất vật tư để nhà cung cấp gửi báo giá qua cổng (giả lập)';

/** Nơi giao của yêu cầu báo giá GD-25b — cũng là dấu hiệu đã làm (chạy lại không lập thêm). */
export const gd25bDeliveryPlace = (code: string) => `Kho công trình ${code} — hỏi giá qua cổng nhà cung cấp (giả lập)`;

/** Số ngày từ lúc nạp đến hạn nhận báo giá của yêu cầu GD-25b. */
export const GD25B_RFQ_DAYS = 14;

export interface ExternalAccountPlan {
  tenDangNhap: string;
  hoTen: string;
  vaiTro: string;
  duAnId: string;
  doiTacId: string | null;
}

/**
 * Tài khoản ngoài cần tạo: có trong tệp, chưa có trong cơ sở dữ liệu, và dự án được mời đã có. Dự án chưa nạp thì bỏ qua (phần du-an của
 * dự án đó sẽ tạo). Tài khoản ngoài theo đúng một dự án (cơ chế mời của phần mềm); tệp ghi nhiều dự án thì mời vào dự án đầu tiên đã có.
 */
export function missingExternalAccounts(
  users: Json[],
  existing: ReadonlySet<string>,
  projectIdOf: (code: string) => string | undefined,
  usernameOf: (u: Json) => string,
  partnerIdOf: (key: string) => string | undefined,
): ExternalAccountPlan[] {
  const plans: ExternalAccountPlan[] = [];
  for (const u of users.filter((x) => x.taiKhoanNgoai)) {
    const username = usernameOf(u);
    if (existing.has(username)) continue;
    const duAnId = (u.duAn as string[]).map(projectIdOf).find((id): id is string => Boolean(id));
    if (!duAnId) continue;
    plans.push({ tenDangNhap: username, hoTen: u.hoTen, vaiTro: u.vaiTro, duAnId, doiTacId: u.doiTac ? (partnerIdOf(u.doiTac) ?? null) : null });
  }
  return plans;
}

export interface SupplierRfqSpec {
  code: string;
  projectId: string;
  supplierId: string;
  today: string;
  /** Vật tư của ngành hàng nhà cung cấp: id, số lượng, đơn giá ước tính (đồng). */
  materials: { id: string; soLuong: string; gia: bigint }[];
  addDays: (iso: string, n: number) => string;
}

/**
 * Lập một yêu cầu báo giá đang nhận cho nhà cung cấp ở một dự án (xem đầu tệp). Đã có yêu cầu mang nơi giao GD-25b thì không lập thêm.
 * Trả về true nếu lần này có lập.
 */
export async function openSupplierRfq(api: ApiClient, t: { manager: string; director: string; purchasing: string }, s: SupplierRfqSpec): Promise<boolean> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? null, token);
  const place = gd25bDeliveryPlace(s.code);
  const have = (await call(t.purchasing, 'GET', `/du-an/${s.projectId}/yeu-cau-bao-gia`)) as { noiGiao: string | null }[];
  if (have.some((r) => r.noiGiao === place)) return false;
  const day = (n: number) => s.addDays(s.today, n);
  const req = await call(t.manager, 'POST', `/du-an/${s.projectId}/de-xuat-vat-tu`, {
    ngay: s.today,
    ghiChu: GD25B_REQUISITION_NOTE,
    dong: s.materials.map((m) => ({ vatTuId: m.id, soLuong: m.soLuong, ngayCan: day(GD25B_RFQ_DAYS + 7) })),
  });
  await call(t.manager, 'POST', `/de-xuat-vat-tu/${req.id}/gui`);
  const approved = await call(t.director, 'POST', `/de-xuat-vat-tu/${req.id}/duyet`, {});
  const lines = approved.dong as { id: string; vatTuId: string; soLuong: string; soLuongDuyet?: string }[];
  const price = new Map(s.materials.map((m) => [m.id, m.gia]));
  const rfq = await call(t.purchasing, 'POST', `/du-an/${s.projectId}/yeu-cau-bao-gia`, {
    ngay: s.today,
    hanNhan: day(GD25B_RFQ_DAYS),
    noiGiao: place,
    dieuKienGiao: 'Giao tại chân công trình, bên bán chịu phí vận chuyển và bốc xếp (giả lập)',
    ghiChu: 'Nhà cung cấp gửi báo giá trên cổng nhà cung cấp của phần mềm (giả lập)',
    dong: lines.map((d) => ({ dongDeXuatId: d.id, soLuong: d.soLuongDuyet ?? d.soLuong, ngayCan: day(GD25B_RFQ_DAYS + 7), donGiaUocTinh: String(price.get(d.vatTuId) ?? 0n) })),
    moiNhaCungCap: [{ nhaCungCapId: s.supplierId, kenh: 'CONG_NHA_CUNG_CAP', ghiChu: 'Mời gửi báo giá trên cổng nhà cung cấp (giả lập)' }],
  });
  await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq.id}/gui`);
  return true;
}

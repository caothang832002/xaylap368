// GL-5d3 (docs/59 mục 3, 4; docs/46 mục M6; PL-06): hồ sơ vật liệu theo lô của bộ công ty giả lập, cho dự án đang thi công có phần
// tiền. Nạp QUA API bằng đúng vai trò: kỹ thuật hiện trường (quyền HO_SO_VAT_LIEU_SUA) lập hồ sơ lô và đính kèm chứng từ. Chứng từ là
// tệp văn bản ghi rõ "tài liệu giả lập" — không phải chứng chỉ thật. Chỉ dữ liệu GIẢ.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-5d3):
// - Mỗi phiếu nhập kho đã ghi sổ của kho công trình (đường mua của GL-4d) một lô cho mỗi vật tư trên phiếu, liên kết phiếu nhập, nhà
//   cung cấp của phiếu; mỗi phiếu điều chuyển từ kho tổng về công trình đã ghi sổ một lô cho mỗi vật tư, không có phiếu nhập của dự án
//   (ghi chú số phiếu điều chuyển).
// - Chứng từ theo thứ tự lô (`materialLotPlan`): lô đầu đủ xuất xứ, chất lượng và kết quả thí nghiệm ĐẠT; các lô giữa có xuất xứ, chất
//   lượng; lô cuối (khi dự án có từ 2 lô) chỉ có xuất xứ — THIẾU chứng chỉ chất lượng (chứng từ bắt buộc theo cấu hình mặc định) và gắn
//   biên bản nghiệm thu mới nhất của hợp đồng nhận thầu, để thấy cảnh báo ở hồ sơ lô và ở biên bản (PL-06 chỉ cảnh báo, không chặn).
// - Không đánh dấu vật tư nào "thuộc diện hợp quy" (danh mục vật tư dùng chung toàn công ty; phần mềm không tự suy).
import type { ApiClient } from './fake-data-loader.js';

export type MaterialDocKind = 'XUAT_XU' | 'CHAT_LUONG' | 'THI_NGHIEM';

export interface LotDocPlan {
  chungTu: MaterialDocKind[];
  ketQuaThiNghiem: 'DAT' | null;
  /** Gắn biên bản nghiệm thu mới nhất của hợp đồng nhận thầu (để cảnh báo hiện ở biên bản). */
  ganNghiemThu: boolean;
}

/** GL-5d3: chứng từ của lô thứ `index` trong `count` lô của một dự án. */
export function materialLotPlan(index: number, count: number): LotDocPlan {
  if (index === 0) return { chungTu: ['XUAT_XU', 'CHAT_LUONG', 'THI_NGHIEM'], ketQuaThiNghiem: 'DAT', ganNghiemThu: false };
  if (index === count - 1) return { chungTu: ['XUAT_XU'], ketQuaThiNghiem: null, ganNghiemThu: true };
  return { chungTu: ['XUAT_XU', 'CHAT_LUONG'], ketQuaThiNghiem: null, ganNghiemThu: false };
}

const ATTACHMENT_OF: Record<MaterialDocKind, string> = { XUAT_XU: 'MaterialDocOrigin', CHAT_LUONG: 'MaterialDocQuality', THI_NGHIEM: 'MaterialDocTest' };
const TITLE_OF: Record<MaterialDocKind, string> = { XUAT_XU: 'Chứng từ xuất xứ', CHAT_LUONG: 'Chứng chỉ chất lượng', THI_NGHIEM: 'Kết quả thí nghiệm' };
const FILE_OF: Record<MaterialDocKind, string> = { XUAT_XU: 'xuat-xu-gia-lap.txt', CHAT_LUONG: 'chat-luong-gia-lap.txt', THI_NGHIEM: 'thi-nghiem-gia-lap.txt' };

/** Một lô sẽ lập: lấy từ phiếu nhập (có `phieuNhapId`) hoặc phiếu điều chuyển từ kho tổng. */
export interface LotSource {
  vatTuId: string;
  tenVatTu: string;
  soLuong: string;
  ngayNhap: string;
  phieuNhapId: string | null;
  nhaCungCapId: string | null;
  /** Số phiếu kho nguồn (phiếu nhập hoặc điều chuyển) để ghi chú. */
  soPhieu: string;
}

export interface MaterialSpec {
  code: string;
  projectId: string;
  lots: LotSource[];
  /** Biên bản nghiệm thu mới nhất của hợp đồng nhận thầu (null nếu chưa có). */
  acceptanceRecordId: string | null;
  /** Hạng mục gắn lô (hạng mục gốc đầu tiên) — có thể null. */
  wbsId: string | null;
}

/** GL-5d3: nạp hồ sơ vật liệu của một dự án. Trả số lô đã lập. Gọi khi dự án chưa có hồ sơ vật liệu nào. */
export async function loadProjectMaterialLots(api: ApiClient, engineer: string, spec: MaterialSpec): Promise<number> {
  if (!api.upload) throw new Error('Lệnh nạp cần gửi được tệp (chứng từ vật liệu giả lập).');
  for (const [i, src] of spec.lots.entries()) {
    const plan = materialLotPlan(i, spec.lots.length);
    const soLo = `LO-${spec.code}-${String(i + 1).padStart(2, '0')}`;
    const lot = await api.call('POST', `/du-an/${spec.projectId}/ho-so-vat-lieu`, {
      vatTuId: src.vatTuId, soLo, nhaCungCapId: src.nhaCungCapId, nhaSanXuat: 'Nhà sản xuất giả lập',
      soLuong: src.soLuong, ngayNhap: src.ngayNhap, phieuNhapId: src.phieuNhapId,
      bienBanNghiemThuIds: plan.ganNghiemThu && spec.acceptanceRecordId ? [spec.acceptanceRecordId] : [],
      hangMucId: spec.wbsId, ketQuaThiNghiem: plan.ketQuaThiNghiem,
      ghiChuThiNghiem: plan.ketQuaThiNghiem ? 'Thí nghiệm mẫu tại phòng thí nghiệm giả lập — đạt yêu cầu.' : null,
      ghiChu: src.phieuNhapId ? `Theo phiếu nhập ${src.soPhieu} (giả lập).` : `Vật tư điều chuyển từ kho tổng, phiếu ${src.soPhieu} (giả lập).`,
    }, engineer);
    for (const kind of plan.chungTu) {
      const content = `${TITLE_OF[kind]} — TÀI LIỆU GIẢ LẬP, không phải chứng từ thật.\nVật tư: ${src.tenVatTu}\nLô: ${soLo}\nSố lượng: ${src.soLuong}\n`;
      await api.upload('/tep', { doiTuong: ATTACHMENT_OF[kind], doiTuongId: lot.id }, { name: FILE_OF[kind], type: 'text/plain', content }, engineer);
    }
  }
  return spec.lots.length;
}

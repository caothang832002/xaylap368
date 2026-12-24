// GY-0042b (24/12/2026): phần nạp bù của bộ công ty giả lập. Hóa đơn nhà cung cấp chờ duyệt trả nhập TRƯỚC khi hóa đơn tự vào luồng duyệt thì
// chưa có phiên duyệt, người ở cấp đầu của bảng hạn mức không thấy. Đối chiếu lại (việc kế toán vẫn làm trên màn hình) để máy mở phiên duyệt.
// Không đổi hóa đơn đã trong luồng duyệt, không duyệt thay ai.
import type { ApiClient } from './fake-data-loader.js';

/** Phần nạp bù GY-0042b (một phần toàn công ty). */
export const GY0042B_UNIT = 'bo-sung-gy0042b:cong-ty';

/** Trả số hóa đơn vừa được đối chiếu lại để vào luồng duyệt. */
export async function openInvoiceApprovals(api: ApiClient, token: string, projectIds: readonly string[]): Promise<number> {
  let opened = 0;
  for (const projectId of projectIds) {
    const invoices = (await api.call('GET', `/du-an/${projectId}/hoa-don-nha-cung-cap?trangThai=CHO_DUYET`, {}, token)) as { id: string }[];
    for (const { id } of invoices) {
      const flow = (await api.call('GET', `/luong-duyet?loai=HOA_DON_NCC_TRA&chungTuId=${id}`, {}, token)) as { lanTrinh: { trangThai: string }[] };
      if (flow.lanTrinh.some((x) => x.trangThai === 'DANG_DUYET')) continue;
      await api.call('POST', `/hoa-don-nha-cung-cap/${id}/doi-chieu-lai`, {}, token);
      opened += 1;
    }
  }
  return opened;
}

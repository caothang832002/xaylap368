// GL-5d (docs/59 mục 3, 4; docs/47): phát sinh và gia hạn của bộ công ty giả lập ở các trạng thái, cho dự án đang thi công. Nạp QUA
// API bằng đúng vai trò từng bước như phần còn lại của lệnh nạp (phòng hợp đồng lập, trình, gửi, ghi quyết định; giám đốc dự án duyệt
// nội bộ — người lập không tự duyệt). Quy tắc pháp lý của thay đổi hợp đồng chỉ cảnh báo; không bật quy tắc nào. Chỉ dữ liệu GIẢ.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-5d):
// - Mỗi dự án một phát sinh khối lượng trên dòng BOQ phần việc của 368 có thành tiền nhỏ nhất (thêm 10% khối lượng dòng, làm tròn
//   xuống 3 chữ số lẻ) — giá trị nhỏ hơn 5% giá hợp đồng và 2 tỷ nên chỉ cần một cấp duyệt (cấu hình mặc định docs/47 mục 4.2).
// - Gia hạn trên mốc đầu tiên của hợp đồng nhận thầu, 15 ngày (dưới 30 ngày — một cấp duyệt).
// - Trạng thái: dự án có tình huống `PHAT_SINH_CHO_CHAP_THUAN` (HT-01) có phát sinh và gia hạn ĐÃ GỬI chờ chủ đầu tư chấp thuận; dự
//   án khác lần lượt theo thứ tự trong tệp: phát sinh chấp thuận / chờ duyệt nội bộ / nháp / không chấp thuận, gia hạn chấp thuận /
//   nháp / không có — nên tổng quan chỉ có "phát sinh chờ chấp thuận" ở đúng dự án của kịch bản.
import type { ApiClient } from './fake-data-loader.js';
import { fromBp4, toBp4, type MoneyActors } from './fake-company-money.js';

export type ChangeState = 'NHAP' | 'CHO_DUYET' | 'DA_GUI' | 'CHAP_THUAN' | 'KHONG_CHAP_THUAN';

const VARIATION_CYCLE: readonly ChangeState[] = ['CHAP_THUAN', 'CHO_DUYET', 'NHAP', 'KHONG_CHAP_THUAN'];
const EXTENSION_CYCLE: readonly (ChangeState | null)[] = ['CHAP_THUAN', 'NHAP', null];

/** GL-5d: trạng thái phát sinh, gia hạn của dự án thứ `ordinal` (0, 1, …) trong các dự án không có tình huống chờ chấp thuận. */
export function changeStates(pendingOwner: boolean, ordinal: number): { phatSinh: ChangeState; giaHan: ChangeState | null } {
  if (pendingOwner) return { phatSinh: 'DA_GUI', giaHan: 'DA_GUI' };
  return { phatSinh: VARIATION_CYCLE[ordinal % VARIATION_CYCLE.length], giaHan: EXTENSION_CYCLE[ordinal % EXTENSION_CYCLE.length] };
}

/** GL-5d: khối lượng phát sinh = 10% khối lượng dòng (phần vạn), làm tròn xuống 3 chữ số lẻ; tối thiểu 0,001. */
export function variationQuantity(lineQty: bigint): bigint {
  const v = ((lineQty / 10n) / 10n) * 10n;
  return v > 0n ? v : 10n;
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
const minDay = (a: string, b: string) => (a < b ? a : b);

export interface ChangeSpec {
  code: string;
  projectId: string;
  today: string;
  states: { phatSinh: ChangeState; giaHan: ChangeState | null };
}

/**
 * GL-5d: phát sinh và gia hạn của một dự án đang thi công trên hợp đồng nhận thầu. Ngày sự việc: 10 ngày sau ngày nhật ký đã xác nhận
 * đầu tiên (không có nhật ký thì 30 ngày trước), không sau hôm qua; thông báo bên giao thầu 5 ngày sau (trong hạn thông báo mặc định);
 * quyết định của bên giao thầu ghi ngày hôm nay. Trả số thay đổi đã lập. Gọi khi dự án chưa có thay đổi nào.
 */
export async function loadProjectChanges(api: ApiClient, actors: MoneyActors, spec: ChangeSpec, mainId: string, selfParts: Set<string>): Promise<number> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const yesterday = addDays(spec.today, -1);
  const diaries = (await call(actors.siteManager, 'GET', `/du-an/${spec.projectId}/nhat-ky?trangThai=DA_XAC_NHAN`)) as { date: string }[];
  const first = diaries.map((d) => String(d.date).slice(0, 10)).sort()[0] ?? addDays(yesterday, -40);
  const eventDay = minDay(addDays(first, 10), addDays(yesterday, -5));
  const noticeDay = minDay(addDays(eventDay, 5), yesterday);

  const drive = async (id: string, state: ChangeState, notice: boolean) => {
    if (notice) await call(actors.contracts, 'POST', `/thay-doi/${id}/da-thong-bao`, { ngay: noticeDay, vanBan: `Công văn thông báo giả lập ${spec.code}` });
    if (state === 'NHAP') return;
    await call(actors.contracts, 'POST', `/thay-doi/${id}/trinh-duyet`);
    if (state === 'CHO_DUYET') return;
    await call(actors.director, 'POST', `/thay-doi/${id}/duyet`, {});
    await call(actors.contracts, 'POST', `/thay-doi/${id}/gui`);
    if (state === 'DA_GUI') return;
    await call(actors.contracts, 'POST', `/thay-doi/${id}/ket-qua`, { ketQua: state, ngay: spec.today, soVanBan: `Văn bản giả lập của chủ đầu tư về thay đổi ${spec.code}` });
  };

  let made = 0;
  // 1. Phát sinh khối lượng trên dòng BOQ phần việc của 368 có thành tiền nhỏ nhất.
  const boq = (await call(actors.contracts, 'GET', `/hop-dong/${mainId}/boq`)) as { dong: { lineKey: string; amount: string | null; quantity: string; part: { code: string } }[] };
  const own = boq.dong.filter((l) => l.amount !== null && BigInt(l.amount) > 0n && (selfParts.size === 0 || selfParts.has(l.part.code)));
  const line = own.sort((a, b) => (BigInt(a.amount!) < BigInt(b.amount!) ? -1 : BigInt(a.amount!) > BigInt(b.amount!) ? 1 : 0))[0];
  if (line) {
    const variation = await call(actors.contracts, 'POST', `/hop-dong/${mainId}/thay-doi`, {
      loai: 'PHAT_SINH', tieuDe: `Phát sinh khối lượng do điều kiện hiện trường khác hồ sơ (giả lập)`, nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: eventDay,
      moTa: 'Khối lượng thực tế tăng so với hồ sơ thiết kế khi thi công (giả lập).',
      dong: [{ dongBoqKey: line.lineKey, khoiLuong: fromBp4(variationQuantity(toBp4(String(line.quantity)))) }],
    });
    await drive(variation.id, spec.states.phatSinh, true);
    made += 1;
  }
  // 2. Gia hạn trên mốc đầu tiên của hợp đồng (mốc hoàn thành mặc định nếu hợp đồng chưa có mốc nào).
  if (spec.states.giaHan) {
    const milestone = ((await call(actors.contracts, 'GET', `/hop-dong/${mainId}/moc`)).moc as { id: string }[])[0];
    if (milestone) {
      const extension = await call(actors.contracts, 'POST', `/hop-dong/${mainId}/thay-doi`, {
        loai: 'GIA_HAN', tieuDe: `Gia hạn do mưa lũ kéo dài (giả lập)`, nguonGoc: 'BAT_KHA_KHANG', ngaySuViec: eventDay,
        moTa: 'Mưa lớn kéo dài làm ngập mặt bằng, không thi công được (giả lập).', giaHan: [{ mocId: milestone.id, soNgay: 15 }],
      });
      await drive(extension.id, spec.states.giaHan, true);
      made += 1;
    }
  }
  return made;
}

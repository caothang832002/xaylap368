// GL-5d2 (docs/59 mục 3, 4; docs/46 mục M10): đề trình và tồn tại hiện trường của bộ công ty giả lập ở các trạng thái, cho dự án đang
// thi công có nhật ký. Nạp QUA API bằng đúng vai trò: kỹ thuật hiện trường lập, trình đề trình và mở, báo sửa tồn tại; chỉ huy trưởng
// ghi nhận hộ câu trả lời của tư vấn giám sát (có tên người trả lời — chưa có tài khoản ngoài) và đóng tồn tại (người mở không tự đóng
// tồn tại chất lượng). Ảnh tồn tại, ảnh sau sửa là tệp SVG ghi chữ "ảnh giả lập". Chỉ dữ liệu GIẢ.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-5d2):
// - Đề trình: vật liệu đã chấp thuận; biện pháp thi công chấp thuận có ý kiến; bản vẽ thi công chờ trả lời (hạn 3 ngày nữa — sắp đến
//   hạn); dự án thứ chẵn thêm một đề trình vật liệu KHÔNG chấp thuận, dự án thứ lẻ thêm một đề trình nhà thầu phụ còn nháp. Hạn trả
//   lời không được trước hôm nay (quy tắc của phân hệ) nên không có đề trình quá hạn.
// - Tồn tại: chất lượng mức trung bình hạn sửa đã qua 3 ngày, còn mở (quá hạn — chỉ dự án thứ chẵn); an toàn mức nhẹ hạn 5 ngày nữa,
//   còn mở; môi trường đã báo sửa, chờ đóng; chất lượng mức nhẹ đã sửa và đã đóng.
import { fakeSitePhoto, type FakePhotoKind } from './fake-site-photos.js';
import type { ApiClient } from './fake-data-loader.js';
import type { MoneyActors } from './fake-company-money.js';

export type SubmittalState = 'NHAP' | 'CHO_TRA_LOI' | 'CHAP_THUAN' | 'CHAP_THUAN_CO_Y_KIEN' | 'KHONG_CHAP_THUAN';
export type IssueState = 'MO' | 'DA_SUA' | 'DONG';

export interface SubmittalPlan {
  loai: 'BIEN_PHAP_THI_CONG' | 'VAT_LIEU' | 'BAN_VE_THI_CONG' | 'NHA_THAU_PHU';
  tieuDe: string;
  trangThai: SubmittalState;
}

export interface IssuePlan {
  loai: 'CHAT_LUONG' | 'AN_TOAN' | 'MOI_TRUONG';
  mucDo: 'NHE' | 'TRUNG_BINH';
  tieuDe: string;
  /** Hạn sửa so với hôm nay (ngày). */
  hanSuaNgay: number;
  trangThai: IssueState;
}

/** GL-5d2: đề trình và tồn tại của dự án thứ `ordinal` (0, 1, …) trong các dự án có phần hồ sơ. */
export function fieldworkPlan(ordinal: number): { deTrinh: SubmittalPlan[]; tonTai: IssuePlan[] } {
  const even = ordinal % 2 === 0;
  const deTrinh: SubmittalPlan[] = [
    { loai: 'VAT_LIEU', tieuDe: 'Đề trình nguồn vật liệu cát, đá cho bê tông (giả lập)', trangThai: 'CHAP_THUAN' },
    { loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Đề trình biện pháp thi công kết cấu chính (giả lập)', trangThai: 'CHAP_THUAN_CO_Y_KIEN' },
    { loai: 'BAN_VE_THI_CONG', tieuDe: 'Đề trình bản vẽ thi công chi tiết hạng mục (giả lập)', trangThai: 'CHO_TRA_LOI' },
    even
      ? { loai: 'VAT_LIEU', tieuDe: 'Đề trình thép cốt thép nhà cung cấp thay thế (giả lập)', trangThai: 'KHONG_CHAP_THUAN' }
      : { loai: 'NHA_THAU_PHU', tieuDe: 'Đề trình năng lực nhà thầu phụ phần hoàn thiện (giả lập)', trangThai: 'NHAP' },
  ];
  const tonTai: IssuePlan[] = [
    ...(even ? [{ loai: 'CHAT_LUONG' as const, mucDo: 'TRUNG_BINH' as const, tieuDe: 'Rỗ bề mặt bê tông cấu kiện (giả lập)', hanSuaNgay: -3, trangThai: 'MO' as const }] : []),
    { loai: 'AN_TOAN', mucDo: 'NHE', tieuDe: 'Thiếu lan can tạm tại mép sàn công tác (giả lập)', hanSuaNgay: 5, trangThai: 'MO' },
    { loai: 'MOI_TRUONG', mucDo: 'NHE', tieuDe: 'Đất đá rơi vãi trên đường công vụ (giả lập)', hanSuaNgay: 7, trangThai: 'DA_SUA' },
    { loai: 'CHAT_LUONG', mucDo: 'NHE', tieuDe: 'Sai lệch cao độ lớp móng cục bộ (giả lập)', hanSuaNgay: 10, trangThai: 'DONG' },
  ];
  return { deTrinh, tonTai };
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
// Ảnh PNG (không dùng SVG: máy chủ chỉ làm ảnh thu nhỏ cho JPEG/PNG), ghi rõ "ẢNH GIẢ LẬP".
// GD-21: ảnh giống ảnh chụp thật (data/gia-lap/anh-cong-truong), chọn theo khóa nên chạy lại ra cùng ảnh.
const photo = (text: string, kind: FakePhotoKind, key: string) => {
  const f = fakeSitePhoto(kind, key, `${text} (giả lập)`);
  return { name: f.name, type: f.type, content: new Uint8Array(f.content) };
};

export interface FieldworkSpec {
  code: string;
  projectId: string;
  today: string;
  ordinal: number;
  /** Tên bên nhận đề trình, người trả lời (tư vấn giám sát giả lập). */
  reviewer: string;
  /** Hạng mục gắn đề trình, tồn tại (hạng mục gốc đầu tiên) — có thể null. */
  wbsId: string | null;
}

/** GL-5d2: nạp đề trình, tồn tại của một dự án. Trả số đề trình và số tồn tại đã lập. Gọi khi dự án chưa có đề trình, tồn tại nào. */
export async function loadProjectFieldwork(api: ApiClient, actors: MoneyActors, spec: FieldworkSpec): Promise<{ deTrinh: number; tonTai: number }> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const plan = fieldworkPlan(spec.ordinal);
  for (const s of plan.deTrinh) {
    const row = await call(actors.engineer, 'POST', `/du-an/${spec.projectId}/de-trinh`, { loai: s.loai, tieuDe: s.tieuDe, nguoiNhan: spec.reviewer, hangMucId: spec.wbsId });
    if (s.trangThai === 'NHAP') continue;
    const due = addDays(spec.today, s.trangThai === 'CHO_TRA_LOI' ? 3 : 7);
    await call(actors.engineer, 'POST', `/de-trinh/${row.id}/gui`, { noiDung: `${s.tieuDe} — hồ sơ kèm theo (giả lập).`, hanTraLoi: due });
    if (s.trangThai === 'CHO_TRA_LOI') continue;
    await call(actors.siteManager, 'POST', `/de-trinh/${row.id}/tra-loi`, {
      ketQua: s.trangThai, nguoiTraLoi: spec.reviewer,
      yKien: s.trangThai === 'CHAP_THUAN' ? null : s.trangThai === 'KHONG_CHAP_THUAN' ? 'Chứng chỉ xuất xứ chưa đủ, đề nghị bổ sung (giả lập).' : 'Bổ sung biện pháp an toàn khi thi công trên cao (giả lập).',
    });
  }
  if (!api.upload) throw new Error('Lệnh nạp cần gửi được tệp (ảnh tồn tại giả lập).');
  for (const s of plan.tonTai) {
    const row = await call(actors.engineer, 'POST', `/du-an/${spec.projectId}/ton-tai`, {
      loai: s.loai, mucDo: s.mucDo, tieuDe: s.tieuDe, viTri: 'Theo hạng mục ghi kèm (giả lập)', hangMucId: spec.wbsId,
      nguoiChiuTrachNhiem: 'Tổ thi công của 368 (giả lập)', hanSua: addDays(spec.today, s.hanSuaNgay), moTa: `${s.tieuDe} — phát hiện khi kiểm tra hiện trường.`,
    });
    await api.upload('/tep', { doiTuong: 'SiteIssue', doiTuongId: row.id }, photo('Tồn tại', 'ton-tai', `ton-tai:${row.id}`), actors.engineer);
    if (s.trangThai === 'MO') continue;
    await api.upload('/tep', { doiTuong: 'SiteIssueFix', doiTuongId: row.id }, photo('Sau sửa', 'sau-sua', `sau-sua:${row.id}`), actors.engineer);
    await call(actors.engineer, 'POST', `/ton-tai/${row.id}/da-sua`, { ghiChu: 'Đã sửa xong (giả lập).' });
    if (s.trangThai === 'DA_SUA') continue;
    await call(actors.siteManager, 'POST', `/ton-tai/${row.id}/dong`, { ghiChu: 'Kiểm tra đạt (giả lập).' });
  }
  return { deTrinh: plan.deTrinh.length, tonTai: plan.tonTai.length };
}

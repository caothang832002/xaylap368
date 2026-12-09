// Tóm tắt báo cáo tuần bằng lời cho chủ đầu tư và giám sát (PL-71, CHUA-DOI-CHIEU).
// Luôn dựng được từ số liệu báo cáo tuần đã có. Khi không có khóa AI thì giữ nguyên câu mẫu, không gọi ra ngoài.
import type { WeeklyProjectBlocks } from './catalog/weekly-project-calc.js';

const vn = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
};

const percent = (bp: number | null) => (bp === null ? 'chưa có' : `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`);

/**
 * Câu tóm tắt chỉ dùng số có trong khối báo cáo tuần. Không bịa thêm khối lượng, tiền, sự cố.
 */
export function draftWeeklyNarrative(blocks: WeeklyProjectBlocks, projectName: string): string {
  const lines: string[] = [];
  lines.push(`Kính gửi chủ đầu tư và tư vấn giám sát. Đây là bản nháp báo cáo tuần ${blocks.tuan.maKy} của ${projectName}, từ ${vn(blocks.tuan.tuNgay)} đến ${vn(blocks.tuan.denNgay)}.`);
  lines.push(`Trong tuần có ${blocks.ketQuaTuan.soNhatKyXacNhan} nhật ký thi công đã xác nhận${blocks.ketQuaTuan.coKeHoachTuan ? ', đã có kế hoạch tuần để so' : ''}.`);
  const work = blocks.ketQuaTuan.dong.slice(0, 8);
  if (work.length === 0) lines.push('Chưa có khối lượng nhật ký đã xác nhận trong tuần.');
  else {
    lines.push('Khối lượng đã ghi nhận:');
    for (const row of work) {
      const plan = row.keHoach !== null ? `, kế hoạch ${row.keHoach}` : '';
      const rate = row.tyLeDatPhanVan !== null ? `, đạt ${percent(row.tyLeDatPhanVan)} so với kế hoạch` : '';
      lines.push(`- ${row.tenHangMuc}: ${row.noiDung} — thực hiện ${row.thucHien} ${row.donVi ?? ''}${plan}${rate}.`.replace(/\s+/g, ' ').trim());
    }
    if (blocks.ketQuaTuan.dong.length > work.length) lines.push(`Còn ${blocks.ketQuaTuan.dong.length - work.length} dòng khối lượng khác trong báo cáo chi tiết.`);
  }
  if (blocks.tienDo.coTienDo) {
    lines.push(`Tiến độ "${blocks.tienDo.tenBanTienDo ?? 'đang dùng'}": thực tế ${percent(blocks.tienDo.tyLeThucTePhanVan)}, kế hoạch ${percent(blocks.tienDo.tyLeKeHoachPhanVan)}, ${blocks.tienDo.soViecCham} việc đang chậm.`);
    for (const task of blocks.tienDo.viecCham.slice(0, 5)) lines.push(`- Việc chậm: ${task.ma} ${task.ten}.`);
  } else lines.push('Dự án chưa có bản tiến độ đang dùng trong tuần này.');
  lines.push(`Nghiệm thu trong tuần: ${blocks.nghiemThu.tongSo} biên bản (đã ký ${blocks.nghiemThu.daKy}, đạt ${blocks.nghiemThu.dat}, đạt có điều kiện ${blocks.nghiemThu.datCoDieuKien}, không đạt ${blocks.nghiemThu.khongDat}).`);
  const open = blocks.deTrinhHoiDapTonTai;
  lines.push(`Đang mở: ${open.deTrinhMo} đề trình (${open.deTrinhQuaHan} quá hạn), ${open.hoiDapMo} hỏi đáp (${open.hoiDapQuaHan} quá hạn), ${open.tonTaiMo} tồn tại (${open.tonTaiQuaHan} quá hạn).`);
  lines.push(`Sự việc trong tuần: ${blocks.suViecLenhDung.soSuViec}. Lệnh dừng đang hiệu lực: ${blocks.suViecLenhDung.soLenhDungDangHieuLuc}.`);
  lines.push(blocks.anToan.ghiChu || 'Chưa có số liệu an toàn trong tuần.');
  lines.push(`Ảnh hiện trường gắn nhật ký: ${blocks.anhTieuBieu.tongSoAnhTrongTuan} ảnh, trong đó ${blocks.anhTieuBieu.soAnhDaChon} ảnh được chọn làm tiêu biểu.`);
  const materials = blocks.vatTuNhapChinh.vatTu.slice(0, 5);
  if (materials.length === 0) lines.push('Không có phiếu nhập kho đã ghi sổ trong tuần.');
  else lines.push(`Vật tư nhập chính: ${materials.map((m) => `${m.ten} ${m.soLuong} ${m.donVi}`).join('; ')}.`);
  const next = blocks.keHoachTuanToi.dong.slice(0, 5);
  if (next.length === 0) lines.push(blocks.keHoachTuanToi.ghiChu ?? 'Chưa có kế hoạch tuần tới.');
  else lines.push(`Tuần tới (${blocks.keHoachTuanToi.maKy}): ${next.map((row) => `${row.noiDung} ${row.khoiLuongKeHoach} ${row.donVi ?? ''}`.trim()).join('; ')}.`);
  lines.push('Chỉ huy công trường cần đọc và sửa bản nháp này trước khi gửi. Phần mềm không tự gửi cho chủ đầu tư hay giám sát.');
  lines.push('Bản tóm tắt lấy từ báo cáo tuần nội bộ. Nội dung báo cáo cho chủ đầu tư theo hợp đồng chưa đối chiếu văn bản gốc (PL-71).');
  return lines.join('\n');
}

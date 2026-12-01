// M25-4 (docs/58 mục B.5; PL-71 CHUA-DOI-CHIEU):
// Tạo tệp Excel (.xlsx) chụp nguyên trạng lúc bấm "Gửi" báo cáo định kỳ / báo cáo tuần của dự án.
// Dùng cùng thư viện ExcelJS sẵn có trong kho. Tệp chụp để gửi ra ngoài (chủ đầu tư / tư vấn giám sát)
// luôn được tạo từ bản chụp ĐÃ CHE toàn bộ tiền/đơn giá nội bộ để không bao giờ lộ số liệu nhạy cảm.

import ExcelJS from 'exceljs';
import { formatVnDate, formatVnDateTime, MANAGEMENT_DISCLAIMER } from '../reports/report-excel.js';
import type { AutoSectionData, AutoSectionsSnapshot, BuiltinReportSectionData } from './periodic-report-metrics.js';

export const SEND_EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface SendExcelSectionInput {
  id: string;
  loai: string;
  tieuDe: string;
  noiDungVietTay?: string;
  keHoachKySau?: { tieuDe: string; nguoiThucHien: string; han: string; moTa?: string }[];
}

export interface SendExcelParams {
  tenMau: string;
  maMau: string;
  maKy: string;
  tuNgay: string;
  denNgay: string;
  tenDoiTuong: string;
  nguoiLap: string;
  nguoiDuyetGui: string;
  nguoiGui: string;
  noiGui: string;
  kenhGui: 'CONG_NGOAI' | 'NGOAI_PHAN_MEM';
  ghiChuGui: string | null;
  guiLuc: Date;
  sections: readonly SendExcelSectionInput[];
  /** Bản chụp số liệu tự động ĐÃ CHE (không chứa cột tiền / giá trị nội bộ). */
  redactedSnapshot: AutoSectionsSnapshot | null;
}

function formatCell(kieu: string, value: string | number | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (kieu === 'phanVan') {
    const n = Number(value);
    return Number.isFinite(n) ? `${(n / 100).toFixed(2).replace('.', ',')}%` : String(value);
  }
  if (kieu === 'ngay' && typeof value === 'string') return formatVnDate(value);
  return value;
}

function appendBuiltinTable(ws: ExcelJS.Worksheet, data: BuiltinReportSectionData): void {
  if (data.loi) {
    ws.addRow([`Lưu ý: ${data.loi}`]).font = { italic: true };
    return;
  }
  const cols = data.cot;
  if (!cols.length) return;
  const header = ws.addRow(cols.map((c) => c.ten));
  header.font = { bold: true };
  for (const row of data.dong) {
    ws.addRow(cols.map((c) => formatCell(c.kieu, row.o[c.ma])));
  }
}

function appendAutoSummary(ws: ExcelJS.Worksheet, data: AutoSectionData | undefined): void {
  if (!data) {
    ws.addRow(['(Chưa có số liệu tự động)']).font = { italic: true };
    return;
  }
  if (data.loai === 'BAO_CAO_DUNG_SAN') {
    appendBuiltinTable(ws, data);
    return;
  }
  if (data.loai === 'VIEC_TRONG_KY') {
    ws.addRow([
      `Hoàn thành: ${data.tongHop.hoanThanh}`,
      `Đang làm: ${data.tongHop.dangLam}`,
      `Quá hạn: ${data.tongHop.quaHan}`,
      `Từ kế hoạch kỳ trước: ${data.tongHop.tuKeHoachKyTruoc}`,
    ]);
    return;
  }
  if (data.loai === 'CHI_TIEU') {
    const hdr = ws.addRow(['Mã chỉ tiêu', 'Tên chỉ tiêu', 'Giá trị', 'Đơn vị', 'Ghi chú']);
    hdr.font = { bold: true };
    for (const item of data.chiTieu) {
      ws.addRow([item.ma, item.ten, item.daChe ? '(không hiện)' : (item.giaTri ?? ''), item.donVi ?? '', item.ghiChu ?? '']);
    }
    return;
  }
  if (data.loai === 'SO_LIEU_DU_AN') {
    const hdr = ws.addRow(['Mục', 'Số lượng', 'Giá trị', 'Ghi chú']);
    hdr.font = { bold: true };
    for (const m of data.muc) {
      ws.addRow([m.ten, m.soLuong ?? '', m.daChe ? '(không hiện)' : (m.giaTri ?? ''), m.ghiChu ?? '']);
    }
  }
}

/**
 * Dựng tệp Excel (.xlsx) chụp thời điểm gửi báo cáo tuần / định kỳ.
 * Dòng đầu ghi đủ tham số kỳ, đối tượng, người lập – người duyệt – người gửi, nơi gửi và câu miễn trừ quản trị (PL-71).
 */
export async function buildPeriodicReportSendExcel(params: SendExcelParams): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Báo cáo gửi');

  ws.addRow([`${params.tenMau} (${params.maMau})`]).font = { bold: true, size: 13 };
  ws.addRow([`Đối tượng / Dự án: ${params.tenDoiTuong}`]);
  ws.addRow([`Kỳ báo cáo: ${params.maKy} (${formatVnDate(params.tuNgay)} – ${formatVnDate(params.denNgay)})`]);
  ws.addRow([`Người lập: ${params.nguoiLap} — Người duyệt để gửi: ${params.nguoiDuyetGui}`]);
  ws.addRow([
    `Người gửi: ${params.nguoiGui} — Nơi gửi: ${params.noiGui} — Kênh: ${
      params.kenhGui === 'CONG_NGOAI' ? 'Cổng tài khoản ngoài (Chủ đầu tư)' : 'Ghi nhận đã gửi ngoài phần mềm'
    }`,
  ]);
  ws.addRow([`Thời điểm gửi: ${formatVnDateTime(params.guiLuc)}`]);
  if (params.ghiChuGui) {
    ws.addRow([`Ghi chú gửi: ${params.ghiChuGui}`]);
  }
  ws.addRow([`${MANAGEMENT_DISCLAIMER} (PL-71 CHUA-DOI-CHIEU).`]).font = { italic: true };
  ws.addRow([]);

  for (const sec of params.sections) {
    ws.addRow([sec.tieuDe]).font = { bold: true, size: 11 };
    if (sec.loai === 'VIET_TAY') {
      ws.addRow([sec.noiDungVietTay?.trim() || '(Không có nội dung)']);
    } else if (sec.loai === 'KE_HOACH_KY_SAU') {
      const items = sec.keHoachKySau ?? [];
      if (!items.length) {
        ws.addRow(['(Chưa có dòng kế hoạch kỳ sau)']).font = { italic: true };
      } else {
        const hdr = ws.addRow(['Công việc', 'Người thực hiện', 'Hạn', 'Mô tả']);
        hdr.font = { bold: true };
        for (const item of items) {
          ws.addRow([item.tieuDe, item.nguoiThucHien, item.han, item.moTa ?? '']);
        }
      }
    } else {
      appendAutoSummary(ws, params.redactedSnapshot?.phan[sec.id]);
    }
    ws.addRow([]);
  }

  [26, 42, 16, 18, 18, 16, 42].forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

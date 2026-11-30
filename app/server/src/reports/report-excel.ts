// M25-1 (docs/58 mục B.5): xuất Excel dùng chung cho mọi báo cáo dựng sẵn.
// Dùng lại bộ ghi Excel có sẵn `writeTableXlsx` (app/server/src/boq/excel.ts, thư viện ExcelJS).
// - Dòng đầu ghi: tiêu đề, tham số, thời điểm chạy (giờ Việt Nam), người chạy,
//   và câu bắt buộc "Số liệu quản trị, không phải báo cáo theo mẫu nhà nước".
// - Chỉ xuất các cột có trong `result.cot` (cột bị che theo quyền đã được loại bỏ từ tầng truy vấn).
// - Tiền (bigint) ghi dạng chuỗi số nguyên đồng để không mất độ chính xác khi Excel chuyển sang số thực
//   (cùng cách với warehouses.controller.ts).

import { BadRequestException } from '@nestjs/common';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import type { ReportColumnDef, ReportRunOutput } from './report-types.js';

export const REPORT_XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const MANAGEMENT_DISCLAIMER = 'Số liệu quản trị, không phải báo cáo theo mẫu nhà nước';

/** Định dạng thời điểm theo giờ Việt Nam (UTC+7): "dd/MM/yyyy HH:mm:ss". */
export function formatVnDateTime(date: Date): string {
  const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}:${pad(vn.getUTCSeconds())} (GMT+7)`;
}

/** Định dạng ngày ISO "YYYY-MM-DD" → "dd/MM/yyyy". */
export function formatVnDate(isoDay: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDay;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Bao cao').slice(0, 31);
}

function formatCellForExcel(col: ReportColumnDef, value: string | number | bigint | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (col.kieu === 'tien') {
    return typeof value === 'bigint' ? value.toString() : String(value);
  }
  if (col.kieu === 'phanVan') {
    const n = Number(value);
    return Number.isFinite(n) ? `${(n / 100).toFixed(2).replace('.', ',')}%` : String(value);
  }
  if (col.kieu === 'ngay' && typeof value === 'string') {
    return formatVnDate(value);
  }
  return typeof value === 'bigint' ? value.toString() : value;
}

/**
 * Dựng tệp Excel (.xlsx) từ kết quả chạy báo cáo đã qua lọc phạm vi và che cột.
 * Kiểm giới hạn số dòng tối đa theo cấu hình `baoCao.soDongToiDaXuatExcel`.
 */
export async function buildReportExcel(result: ReportRunOutput, maxRows: number): Promise<Buffer> {
  if (result.dong.length > maxRows) {
    throw new BadRequestException(
      `Báo cáo có ${result.dong.length} dòng, vượt giới hạn xuất Excel tối đa ${maxRows} dòng. Hãy thu hẹp tham số lọc.`,
    );
  }

  const columns: ExportColumn[] = result.cot.map((c) => ({
    header: c.ten,
    key: c.ma,
    width: c.doRong ?? (c.kieu === 'tien' ? 20 : c.kieu === 'khoiLuong' ? 16 : 18),
  }));

  const rows: Record<string, unknown>[] = result.dong.map((row) => {
    const out: Record<string, unknown> = {};
    for (const col of result.cot) {
      out[col.ma] = formatCellForExcel(col, row.o[col.ma]);
    }
    return out;
  });

  // Dòng tổng cộng cuối bảng nếu có ít nhất một cột được phép xem có coTong = true.
  const hasTotal = result.cot.some((c) => c.coTong && result.tong[c.ma] !== undefined && result.tong[c.ma] !== null);
  if (hasTotal && result.cot.length > 0) {
    const totalRow: Record<string, unknown> = {};
    const labelCol = result.cot.find((c) => c.kieu === 'chu') ?? result.cot[0];
    for (const col of result.cot) {
      if (col.ma === labelCol.ma) {
        totalRow[col.ma] = 'TỔNG CỘNG';
      } else if (col.coTong) {
        totalRow[col.ma] = formatCellForExcel(col, result.tong[col.ma]);
      } else {
        totalRow[col.ma] = '';
      }
    }
    rows.push(totalRow);
  }

  const metaLines: string[] = [
    `Tham số: ${result.nhanThamSo}`,
    `Thời điểm chạy: ${formatVnDateTime(result.chayLuc)} — Người chạy: ${result.nguoiChay.hoTen} (${result.nguoiChay.tenDangNhap})`,
    `${MANAGEMENT_DISCLAIMER}.`,
  ];
  if (result.daCheCot) {
    metaLines.push('Lưu ý: Một số cột nhạy cảm (giá trị, đơn giá) đã được che theo phân quyền người xem.');
  }
  for (const note of result.ghiChu) {
    metaLines.push(`Ghi chú: ${note}`);
  }

  return writeTableXlsx(
    sanitizeSheetName(result.tenBaoCao),
    `${result.tenBaoCao} (${result.maBaoCao})`,
    columns,
    rows,
    metaLines,
  );
}

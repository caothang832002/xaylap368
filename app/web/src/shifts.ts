// GL-2b (docs/59 mục 2): danh mục ca làm việc lấy từ cấu hình của máy chủ (`/cau-hinh-ca-lam-viec`), dùng cho ô chọn ca của
// nhật ký và thẻ chấm công. Giữ một bản trong máy (như danh mục của nhật ký) để mất mạng vẫn chọn được; chưa tải được lần
// nào thì dùng danh mục mặc định (ca 1, ca 2, ca 3).
// Giá trị cũ CA_NGAY / CA_DEM (bản nháp cũ, dữ liệu cũ) hiểu là ca ứng với nó (mặc định ca 1 / ca 3) và vẫn gửi được lên máy chủ.
import { useEffect, useState } from 'react';
import { cachedGet } from './diary/cache';

export interface ShiftItem {
  ma: string;
  ten: string;
  gioBatDau: string;
  gioKetThuc: string;
  laCaDem: boolean;
  heSoLamDemPhanVan: number | null;
  tuongThich: 'CA_NGAY' | 'CA_DEM' | null;
  dangDung: boolean;
}

export const DEFAULT_SHIFTS: ShiftItem[] = [
  { ma: 'CA_1', ten: 'Ca 1', gioBatDau: '06:00', gioKetThuc: '14:00', laCaDem: false, heSoLamDemPhanVan: null, tuongThich: 'CA_NGAY', dangDung: true },
  { ma: 'CA_2', ten: 'Ca 2', gioBatDau: '14:00', gioKetThuc: '22:00', laCaDem: false, heSoLamDemPhanVan: null, tuongThich: null, dangDung: true },
  { ma: 'CA_3', ten: 'Ca 3', gioBatDau: '22:00', gioKetThuc: '06:00', laCaDem: true, heSoLamDemPhanVan: null, tuongThich: 'CA_DEM', dangDung: true },
];

/** Mã ca của danh mục ứng với một giá trị ca (mã mới, hoặc CA_NGAY / CA_DEM cũ). */
export function shiftCode(shifts: ShiftItem[], value: string): string {
  if (value === 'CA_NGAY' || value === 'CA_DEM') return shifts.find((s) => s.tuongThich === value)?.ma ?? value;
  return value;
}

/** Tên ca để hiện, kèm giờ: "Ca 1 (06:00–14:00)". Mã lạ thì hiện nguyên mã. */
export function shiftName(shifts: ShiftItem[], value: string | null | undefined, withHours = false): string {
  if (!value) return '';
  const item = shifts.find((s) => s.ma === shiftCode(shifts, value));
  if (!item) return value;
  return withHours ? `${item.ten} (${item.gioBatDau}–${item.gioKetThuc})` : item.ten;
}

/** Lựa chọn của ô chọn ca: các ca đang dùng, thêm ca hiện tại nếu nó đã ngừng dùng (để bản cũ vẫn hiện đúng). */
export function shiftOptions(shifts: ShiftItem[], current?: string): [string, string][] {
  const code = current ? shiftCode(shifts, current) : '';
  return shifts.filter((s) => s.dangDung || s.ma === code).map((s): [string, string] => [s.ma, shiftName(shifts, s.ma, true)]);
}

export function useShifts(): ShiftItem[] {
  const [shifts, setShifts] = useState<ShiftItem[]>(DEFAULT_SHIFTS);
  useEffect(() => {
    let cancelled = false;
    cachedGet<{ danhSach?: ShiftItem[] }>('/cau-hinh-ca-lam-viec')
      .then((cfg) => {
        if (!cancelled && Array.isArray(cfg?.danhSach) && cfg.danhSach.length) setShifts(cfg.danhSach);
      })
      .catch(() => {
        // Chưa tải được (mất mạng, máy chủ cũ): dùng danh mục mặc định.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return shifts;
}

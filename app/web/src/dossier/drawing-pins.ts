// docs/70: đổi chỗ bấm trên khung xem bản vẽ thành tọa độ phần vạn (0–10000).

export function pinBasisPoints(width: number, height: number, offsetX: number, offsetY: number): { xPhanVan: number; yPhanVan: number } {
  const x = width <= 0 ? 0 : Math.round((offsetX / width) * 10_000);
  const y = height <= 0 ? 0 : Math.round((offsetY / height) * 10_000);
  return {
    xPhanVan: Math.min(10_000, Math.max(0, x)),
    yPhanVan: Math.min(10_000, Math.max(0, y)),
  };
}

export const PIN_STATUS_LABELS: Record<string, string> = {
  MO: 'Mở',
  DANG_XU_LY: 'Đang xử lý',
  DONG: 'Đóng',
  HUY: 'Hủy',
};

export const PIN_KIND_LABELS: Record<string, string> = {
  TON_TAI: 'Tồn tại',
  HOI_DAP: 'Hỏi đáp',
};

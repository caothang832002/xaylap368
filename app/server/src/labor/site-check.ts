// docs/70: đối chiếu vị trí chấm công với tâm công trường. Dùng lại khoảng cách của ảnh hiện trường (M22-6).
// Ngoài bán kính chỉ là cờ và câu cảnh báo — không chặn. Chưa có tọa độ công trường thì ghi nhận nhưng không kết luận ngoài phạm vi.
import { distanceMeters } from '../attachments/field-evidence.js';
import type { LaborConfig } from './labor-calc.js';

export interface LocationFlag {
  khoangCachM: number | null;
  banKinhM: number;
  ngoaiPhamVi: boolean;
  chuaDoiChieu: boolean;
  canhBao: string | null;
}

export function checkInRadiusM(config: Pick<LaborConfig, 'banKinhViTriM'>, siteRadiusM: number): number {
  return config.banKinhViTriM ?? siteRadiusM;
}

/** Ngày lịch YYYY-MM-DD (00:00 UTC) sang khoảng [0h, 24h) giờ Việt Nam (UTC+7). */
export function vietnamDayRange(day: Date): { from: Date; to: Date } {
  const from = new Date(day.getTime() - 7 * 3_600_000);
  return { from, to: new Date(from.getTime() + 86_400_000) };
}

export function flagLocation(input: {
  latitude: number;
  longitude: number;
  siteLatitude: number | null;
  siteLongitude: number | null;
  radiusM: number;
}): LocationFlag {
  if (input.siteLatitude === null || input.siteLongitude === null) {
    return {
      khoangCachM: null,
      banKinhM: input.radiusM,
      ngoaiPhamVi: false,
      chuaDoiChieu: true,
      canhBao: 'Dự án chưa có tọa độ công trường nên chưa đối chiếu được vị trí. Lượt chấm vẫn được ghi.',
    };
  }
  const distance = distanceMeters(input.siteLatitude, input.siteLongitude, input.latitude, input.longitude);
  const outside = distance > input.radiusM;
  return {
    khoangCachM: distance,
    banKinhM: input.radiusM,
    ngoaiPhamVi: outside,
    chuaDoiChieu: false,
    canhBao: outside
      ? `Cách tâm công trường ${distance.toLocaleString('vi-VN')} m, ngoài bán kính ${input.radiusM.toLocaleString('vi-VN')} m. Đã ghi nhận, không chặn. Chỉ huy có thể ghi nhận ngoại lệ.`
      : null,
  };
}

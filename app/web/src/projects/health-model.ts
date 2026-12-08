// GD-15 (docs/60 mục 15.9): đèn sức khỏe các dự án người xem được thấy (GET /tong-quan/den-suc-khoe). Một lần gọi dùng chung cho ô chọn
// dự án ở thanh trên và trang danh sách dự án (giữ 60 giây), vì máy chủ phải tính lại số tổng quan của từng dự án.
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { HealthColor, HealthCount, ProjectHealthData } from '../components/ui';

export interface ProjectHealthRow {
  duAnId: string;
  ma: string;
  ten: string;
  den: ProjectHealthData;
}

export interface ProjectHealthList {
  ngay: string;
  duAn: ProjectHealthRow[];
  demDen: HealthCount;
}

const KEEP_MS = 60_000;
let cache: { at: number; promise: Promise<ProjectHealthList> } | null = null;

/** Lấy (hoặc dùng lại bản vừa lấy) danh sách đèn. Lỗi thì bỏ bản giữ để lần sau gọi lại. */
export function loadProjectHealth(now = Date.now()): Promise<ProjectHealthList> {
  if (cache && now - cache.at < KEEP_MS) return cache.promise;
  const promise = api.get<ProjectHealthList>('/tong-quan/den-suc-khoe');
  cache = { at: now, promise };
  promise.catch(() => {
    if (cache?.promise === promise) cache = null;
  });
  return promise;
}

/** Chỉ dùng cho kiểm thử. */
export function resetProjectHealthCache(): void {
  cache = null;
}

/** Bảng mã dự án → màu đèn tổng; chưa tải xong hoặc lỗi thì rỗng (khung vẫn dùng được, chỉ không có chấm đèn). */
export function useProjectHealthMap(enabled = true): Map<string, ProjectHealthData> {
  const [map, setMap] = useState<Map<string, ProjectHealthData>>(() => new Map());
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadProjectHealth()
      .then((list) => !cancelled && Array.isArray(list?.duAn) && setMap(new Map(list.duAn.map((r) => [r.duAnId, r.den]))))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return map;
}

/** Lọc danh sách dự án theo màu đèn tổng (từ đường dẫn du-an/den/<màu>). Dự án chưa có đèn thì không vào danh sách đã lọc. */
export function filterByHealth<T extends { id: string }>(rows: readonly T[], lights: ReadonlyMap<string, ProjectHealthData>, mau: HealthColor | null | undefined): T[] {
  if (!mau) return [...rows];
  return rows.filter((r) => lights.get(r.id)?.tong.mau === mau);
}

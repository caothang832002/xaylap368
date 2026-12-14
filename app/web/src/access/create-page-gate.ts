// KT-VT-9 (issue #53, anh Thắng chốt "Chặn" ngày 14/12/2026): trang lập mở thẳng bằng địa chỉ mà người dùng thiếu quyền lập
// ở dự án đó thì không vẽ biểu mẫu, chỉ báo không có quyền. Máy chủ vẫn chặn khi lưu (diary.controller.ts NHAT_KY_LAP,
// timesheets.controller.ts CHAM_CONG_LAP, acceptance.controller.ts NGHIEM_THU_LAP); đây chỉ là lớp hiển thị, không đổi quyền.
import { canDo, type Me } from '../components/common';
import type { Route } from '../router';

/** Trang lập theo dự án và quyền cần ở dự án đó (khớp quyền máy chủ đòi khi lưu). */
const CREATE_PAGES: Partial<Record<Route['page'], { permission: string; label: string }>> = {
  'lap-nhat-ky': { permission: 'NHAT_KY_LAP', label: 'lập nhật ký' },
  'lap-cham-cong': { permission: 'CHAM_CONG_LAP', label: 'chấm công' },
  'lap-nghiem-thu': { permission: 'NGHIEM_THU_LAP', label: 'lập biên bản nghiệm thu' },
};

/** Có phải trang lập theo dự án cần xét quyền (nhật ký, chấm công, biên bản nghiệm thu) không. */
export function isCreatePage(route: Route): boolean {
  return CREATE_PAGES[route.page] !== undefined;
}

export interface CreatePageDenial {
  projectId: string;
  label: string;
}

/**
 * Trả lý do chặn nếu đây là trang lập mà `me` thiếu quyền ở dự án trên địa chỉ; null nếu được mở hoặc không phải trang lập.
 * Chưa biết người dùng (`me = null`) thì trả null. Khi tải `/toi` lỗi, App không vẽ các trang này mà báo lỗi và cho thử lại
 * (`isCreatePage`, KT-VT-10), nên null ở đây không có nghĩa là được mở.
 */
export function createPageDenial(route: Route, me: Me | null): CreatePageDenial | null {
  const rule = CREATE_PAGES[route.page];
  if (!rule || !me || !('id' in route) || typeof route.id !== 'string') return null;
  return canDo(me, rule.permission, route.id) ? null : { projectId: route.id, label: rule.label };
}

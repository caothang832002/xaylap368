// M12-9b (docs/58 mục A.4.1 "Lập nhanh từ công việc"; A.6 số 2): form của phân hệ gốc đọc phần điền sẵn mà nút "Lập nhanh" ở trang
// chi tiết công việc đã ghi vào bộ nhớ phiên. Đọc khi dựng form (Strict Mode dựng hai lần vẫn thấy cùng bản), xóa sau khi gắn vào
// màn hình để lần mở form sau không bị điền lại. Chỉ chọn sẵn; người dùng vẫn sửa được mọi ô.
import { useEffect, useState } from 'react';
import { Notice } from '../components/ui';
import { clearTaskPrefill, peekTaskPrefill, type QuickActionCode, type TaskPrefill } from './cost-center-model';

export type FoundTaskPrefill = TaskPrefill & { ma: QuickActionCode };

/** Phần điền sẵn cho một trong các loại form `codes` của dự án `projectId`; `enabled` = false (đang sửa bản đã lưu) thì không đọc. */
export function useTaskPrefill(codes: QuickActionCode | readonly QuickActionCode[], projectId: string | null, enabled = true): FoundTaskPrefill | null {
  const [found] = useState<FoundTaskPrefill | null>(() => {
    if (!enabled || !projectId) return null;
    for (const code of typeof codes === 'string' ? [codes] : codes) {
      const prefill = peekTaskPrefill(code, projectId);
      if (prefill) return { ...prefill, ma: code };
    }
    return null;
  });
  useEffect(() => {
    if (found) clearTaskPrefill();
  }, [found]);
  return found;
}

/** Dòng báo đầu form: đã chọn sẵn theo công việc nào, sửa được. */
export function TaskPrefillNotice({ prefill, extra, what = 'Đã chọn sẵn hạng mục, dòng BOQ của công việc; bạn vẫn sửa hoặc bỏ được.' }: { prefill: TaskPrefill | null; extra?: string; what?: string }) {
  if (!prefill) return null;
  return (
    <Notice passive title="Điền sẵn từ công việc tiến độ:">
      {prefill.tenCongViec?.trim() || 'công việc đã chọn'}. {what}{extra ? ` ${extra}` : ''}
    </Notice>
  );
}

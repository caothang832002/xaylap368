// M15-4 (docs/51 mục M15.6): nhãn trạng thái kế toán ở trang chứng từ gốc (chưa xuất, đã xuất, đã hạch toán + mã). Chỉ đọc; không có số
// tiền. Máy chủ lọc theo phạm vi dự án; lỗi tải thì không hiện nhãn (không làm hỏng trang của phân hệ gốc).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { StatusBadge } from '../components/ui';
import { sourceStatusLabel, type AccountingSource, type SourceStatus } from './model';

/** Trạng thái kế toán của nhiều chứng từ cùng nguồn (một lần gọi). */
export function useAccountingStatuses(source: AccountingSource, ids: readonly string[]): Record<string, SourceStatus> {
  const key = [...new Set(ids)].sort().join(',');
  const [data, setData] = useState<Record<string, SourceStatus>>({});
  useEffect(() => {
    if (!key) {
      setData({});
      return;
    }
    let cancelled = false;
    api
      .get<Record<string, SourceStatus>>(`/ke-toan/trang-thai?nguon=${source}&ids=${key}`)
      .then((d) => !cancelled && setData(d && typeof d === 'object' ? d : {}))
      .catch(() => !cancelled && setData({}));
    return () => {
      cancelled = true;
    };
  }, [source, key]);
  return data;
}

export function AccountingStatusLabel({ status }: { status: SourceStatus | null | undefined }) {
  const l = sourceStatusLabel(status);
  if (!l) return null;
  return (
    <span title={l.title} className="ui-giu-dong">
      <StatusBadge tone={l.tone}>{l.text}</StatusBadge>
    </span>
  );
}

/** Nhãn cho một chứng từ (trang chi tiết). */
export function AccountingStatusBadge({ source, id }: { source: AccountingSource; id: string }) {
  const map = useAccountingStatuses(source, [id]);
  return <AccountingStatusLabel status={map[id]} />;
}

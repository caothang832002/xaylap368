// GY-0010 (mở lại 19/12): mỗi dự án, ngày, ca, người lập chỉ một nhật ký (docs/41 mục 3). Trước đây người lập chỉ biết điều này sau
// khi đã nhập xong và lưu; lập lúc mất mạng thì bản thứ hai nằm lại trong máy với nhãn "Trùng với bản trên máy chủ" nên tưởng là mất.
// Lời nhắc này hiện ngay ở form khi ngày và ca đang chọn đã có nhật ký. Chỉ nhắc, không chặn; máy chủ vẫn kiểm như cũ.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Notice } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { shiftCode, shiftName, useShifts } from '../shifts';
import { cachedGet } from './cache';
import type { DiaryDraft, DiaryQueue } from './queue';

interface MyDiaryRow {
  id: string;
  date: string;
  shift: string;
  shiftCode?: string | null;
  status: string;
  authorId: string;
  syncKey?: string;
}

/** Muốn ghi thêm vào nhật ký đã có thì làm gì, theo trạng thái của nhật ký đó (đúng các nút ở trang chi tiết). */
function howToAdd(status: string): string {
  if (status === 'DA_XAC_NHAN') return 'Nhật ký đó đã được xác nhận: muốn ghi thêm thì mở ra và bấm "Đính chính".';
  if (status === 'CHO_XAC_NHAN') return 'Nhật ký đó đang chờ xác nhận nên chưa sửa được: muốn ghi thêm thì nhờ người xác nhận bấm "Từ chối" rồi sửa, hoặc chờ xác nhận xong rồi đính chính.';
  return 'Muốn ghi thêm thì mở nhật ký đó và bấm "Sửa nhật ký".';
}

export function SameDayNotice({ draft, queue }: { draft: DiaryDraft; queue: DiaryQueue }) {
  const shifts = useShifts();
  const [rows, setRows] = useState<MyDiaryRow[]>([]);
  useEffect(() => {
    let cancelled = false;
    cachedGet<MyDiaryRow[]>(`/du-an/${draft.duAnId}/nhat-ky?cuaToi=true`)
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setRows(list);
      })
      .catch(() => {
        // Không tải được và chưa có bản lưu: không nhắc; máy chủ vẫn kiểm trùng khi nhận.
      });
    return () => {
      cancelled = true;
    };
  }, [draft.duAnId]);
  const local = JSON.parse(
    useSyncExternalStore(
      (notify) => queue.subscribe(notify),
      () => JSON.stringify(queue.list(draft.nguoiLapId)),
    ),
  ) as DiaryDraft[];

  // Nháp đã gắn với nhật ký trên máy chủ là đang sửa chính nhật ký đó, không phải lập thêm.
  if (draft.nhatKyId) return null;
  const ca = shiftCode(shifts, draft.ca);
  // Bản lưu trong máy có thể của người dùng trước trên cùng máy nên lọc lại theo người lập. Có bản đính chính thì lấy bản mới nhất.
  const onServer = rows.filter((r) => r.authorId === draft.nguoiLapId && r.syncKey !== draft.khoaDongBo && r.date.slice(0, 10) === draft.ngay && shiftCode(shifts, r.shiftCode ?? r.shift) === ca).at(-1);
  const inDevice = local.find((d) => d.khoaDongBo !== draft.khoaDongBo && d.duAnId === draft.duAnId && d.ngay === draft.ngay && shiftCode(shifts, d.ca) === ca);
  if (!onServer && !inDevice) return null;

  const when = `ngày ${formatDate(draft.ngay)}, ${shiftName(shifts, draft.ca)}`;
  return (
    <Notice tone="cho" title={onServer ? `Bạn đã có nhật ký ${when}` : `Trong máy đã có một nháp nhật ký ${when}`}>
      Mỗi người chỉ lập một nhật ký cho một ngày, một ca. Làm ca khác thì đổi ô Ca.{' '}
      {onServer ? howToAdd(onServer.status) : 'Muốn ghi thêm thì mở nháp đó để ghi tiếp, không lập bản mới.'}{' '}
      <a href={href(onServer ? `nhat-ky/${onServer.id}` : `du-an/${draft.duAnId}/nhat-ky/lap/${inDevice!.khoaDongBo}`)}>{onServer ? 'Mở nhật ký đó' : 'Mở nháp đó'}</a>
    </Notice>
  );
}

// M30-7 (docs/63 mục 4.4, 6.3): hộp thoại cảnh báo quá tải khi giao việc, chuyển người, chuyển giao hàng loạt.
// Máy chủ trả 409 kèm `canhBao` khi người nhận quá tải; phần mềm KHÔNG chặn — người giao xem rồi chọn "Vẫn giao" (gửi lại với
// xacNhanQuaTai = true) hoặc quay lại chọn người khác. Chỉ hiện mức tải và ngày vượt ngưỡng, không có danh sách việc của người nhận.
import { Button, Dialog, FormActions, Notice } from '../components/ui';
import { overloadLines, type OverloadWarning } from './workload';

export function OverloadDialog({
  warnings,
  busy,
  confirmLabel = 'Vẫn giao',
  onConfirm,
  onClose,
}: {
  warnings: OverloadWarning[] | null;
  busy?: boolean;
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={warnings !== null}
      title="Người nhận đang quá tải"
      onClose={onClose}
      footer={
        <FormActions>
          <Button variant="nguy-hiem" onClick={onConfirm} disabled={busy}>{busy ? 'Đang gửi…' : confirmLabel}</Button>
          <Button variant="phu" onClick={onClose}>Chọn lại</Button>
        </FormActions>
      }
    >
      <Notice tone="cho" passive>
        Trong khoảng ngày của việc, người nhận đã vượt ngưỡng quá tải công ty đặt. Phần mềm không chặn; nếu vẫn giao, lần giao này được ghi
        "giao khi người nhận quá tải".
      </Notice>
      <ul className="ui-ds-the">
        {(warnings ?? []).map((w, i) => (
          <li key={w.nguoiId ?? i} className="ui-the ui-the-gon">
            {w.hoTen && <strong>{w.hoTen}</strong>}
            {overloadLines(w).map((line) => <p key={line}>{line}</p>)}
          </li>
        ))}
      </ul>
      <p className="ui-chu-phu">Chỉ để điều phối việc, không dùng đánh giá nhân sự.</p>
    </Dialog>
  );
}

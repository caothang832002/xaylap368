// GY-0041b: cờ đỏ khi đơn mua có dấu hiệu bị chia nhỏ để né hạn mức duyệt. Máy chủ tính; ở đây chỉ hiện, không chặn trình hay duyệt.
import { Notice, StatusBadge } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { href } from '../router';
import { FLOW_LABELS, type SplitWarning } from './model';

/** Nhãn ở danh sách đơn mua. */
export function SplitOrderBadge() {
  return (
    <>
      {' '}
      <StatusBadge tone="loi">Cờ đỏ: chia nhỏ đơn</StatusBadge>
    </>
  );
}

/** Khung cảnh báo trên đơn mua: từng dấu hiệu kèm các đơn đem cộng để người duyệt mở ra xem. */
export function SplitOrderNotice({ projectId, warning }: { projectId: string; warning: SplitWarning | null }) {
  if (!warning) return null;
  return (
    <Notice tone="loi" title="Dấu hiệu chia nhỏ đơn mua" passive>
      <p>{warning.noiDung}</p>
      {warning.dauHieu.map((d) => (
        <div key={d.lyDo}>
          <p>{d.noiDung}</p>
          <details>
            <summary>Các đơn đem cộng ({d.donMua.length})</summary>
            <ul>
              {d.donMua.map((o) => (
                <li key={o.id}>
                  <a href={href(`du-an/${projectId}/kho/don-mua/${o.id}`)}>{o.so}</a> · {formatDate(o.ngay)} · {o.nhaCungCap} · {formatMoney(o.giaTri)} đ · {FLOW_LABELS[o.trangThai] ?? o.trangThai}
                </li>
              ))}
            </ul>
          </details>
        </div>
      ))}
    </Notice>
  );
}

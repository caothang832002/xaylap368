// UX mục A.2: các cửa cũ vẫn mở, kèm lối về Hôm nay.
import { href } from '../router';

/** Câu dẫn về Hôm nay. Không dùng khung thông báo, để không thêm vùng "note" vào trang đã có ghi chú riêng. */
export function MergedNotice({ name }: { name: string }) {
  return (
    <p className="ui-chu-phu">
      {name} vẫn mở ở trang này. Việc cần làm trong ngày đã gom vào <a href={href('hom-nay')}>Hôm nay</a>.
    </p>
  );
}

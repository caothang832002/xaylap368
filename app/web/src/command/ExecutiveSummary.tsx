// GD-17 (docs/60 mục 15.11; bản mẫu điều hành V2 chủ đầu tư chọn ngày 13/12/2026): khối đầu trang ĐIỀU HÀNH —
// dải ba số lớn có hình cây cầu, hàng năm số tiền và việc, bảng dự án đang thấp hơn kế hoạch (thực tế / kế hoạch / lệch).
// Mọi con số lấy nguyên từ máy chủ (/tong-quan, TQ-1 docs/46; M12-7d docs/48 mục 10): giao diện KHÔNG cộng tiền, không đặt ngưỡng
// "chậm"; chỉ đếm, lọc và xếp các dòng máy chủ đã trả. Số người xem không được xem thì hiện "không được xem".
// Không có quyền xem Tổng quan (403) thì khối này ẩn, phần còn lại của trang Điều hành giữ nguyên.
import { ChevronRight } from 'lucide-react';
import { ApiError, api } from '../api';
import { useLoad } from '../components/common';
import { ButtonLink, Card, formatCompactMoney, formatFullMoney, StatusBadge } from '../components/ui';
import { formatRateBp } from '../format';
import type { Overview, OverviewProject } from '../overview/model';
import { href } from '../router';
import './executive.css';

const HIDDEN = 'không được xem';
/** Số dòng hiện ở bảng "Thấp hơn kế hoạch" (chỉ là độ dài danh sách trên màn hình, không phải ngưỡng nghiệp vụ). */
const LAG_ROWS = 5;

/** Các dự án có bản tiến độ đang dùng và thực tế thấp hơn kế hoạch, xếp lệch nhiều nhất lên trước. */
export function laggingProjects(projects: readonly OverviewProject[]): OverviewProject[] {
  return projects
    .filter((p) => typeof p.tienDoChenhLechPhanVan === 'number' && p.tienDoChenhLechPhanVan < 0)
    .sort((a, b) => (a.tienDoChenhLechPhanVan ?? 0) - (b.tienDoChenhLechPhanVan ?? 0));
}

/** Độ lệch tiến độ (phần vạn, âm) thành chữ "−21,49 điểm %": đổi dấu rồi mới định dạng để không lặp dấu trừ ở phần lẻ. */
export function lagText(bp: number | null | undefined): string {
  if (typeof bp !== 'number') return '—';
  const body = formatRateBp(Math.abs(bp)).replace('%', '').trim();
  return `${bp < 0 ? '−' : bp > 0 ? '+' : ''}${body} điểm %`;
}

function money(value: string | null | undefined): { text: string; title?: string } {
  if (value === null || value === undefined) return { text: HIDDEN };
  return { text: formatCompactMoney(value), title: formatFullMoney(value) };
}

function Bridge() {
  return (
    <svg className="dh-cau" viewBox="0 0 520 160" aria-hidden="true" preserveAspectRatio="xMaxYMax slice">
      <circle cx="430" cy="42" r="26" className="dh-cau-mat-troi" />
      <path d="M150 160 L250 78 L330 120 L400 70 L520 130 L520 160 Z" className="dh-cau-nui" />
      <path d="M60 160 L170 104 L260 140 L340 110 L520 150 L520 160 Z" className="dh-cau-nui-gan" />
      <g className="dh-cau-day">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={`a${i}`} d={`M300 ${22 + i * 9} L${300 - (7 - i) * 22} 118`} />)}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <path key={`b${i}`} d={`M300 ${22 + i * 9} L${300 + (7 - i) * 22} 110`} />)}
      </g>
      <path d="M296 14 h8 l4 132 h-16 z" className="dh-cau-tru" />
      <path d="M90 126 L520 104 L520 114 L90 134 Z" className="dh-cau-mat" />
      <path d="M190 131 v29 h10 v-29 z M420 112 v48 h12 v-48 z" className="dh-cau-tru" />
    </svg>
  );
}

function HeroStat({ label, value, title, note, warn }: { label: string; value: string | number; title?: string; note?: string; warn?: boolean }) {
  return (
    <div className="dh-so-lon">
      <span className="dh-nhan">{label}</span>
      <strong className={warn ? 'dh-canh-bao' : undefined} title={title}>{value}</strong>
      {note && <span className="dh-ghi-chu">{note}</span>}
    </div>
  );
}

function StripStat({ label, value, title, to }: { label: string; value: string | number; title?: string; to: string }) {
  return (
    <a className="dh-o" href={href(to)}>
      <span className="dh-nhan">{label}</span>
      <strong title={title}>{value}</strong>
    </a>
  );
}

export function ExecutiveSummary() {
  const state = useLoad(
    () => api.get<Overview>('/tong-quan').catch((e: unknown) => { if (e instanceof ApiError && e.status === 403) return null; throw e; }),
    [],
  );
  const o = state.data;
  if (!o) return null;
  const withSchedule = o.duAn.filter((p) => typeof p.tienDoChenhLechPhanVan === 'number');
  const lagging = laggingProjects(o.duAn);
  const contract = money(o.tong.giaTriHopDong368);
  const collected = money(o.tong.daThu368);
  const receivable = money(o.tong.conPhaiThu368);
  const overdue = money(o.tong.phaiThuQuaHan368);
  return (
    <>
      <section className="dh-dai" aria-label="Ba chỉ số lớn của công ty">
        <HeroStat label="Giá trị hợp đồng (phần 368)" value={contract.text} title={contract.title} note={`${o.duAn.length} dự án`} />
        <HeroStat label="Dự án có bản tiến độ" value={withSchedule.length} note={`trên ${o.duAn.length} dự án`} />
        <HeroStat label="Thấp hơn kế hoạch" value={lagging.length} warn={lagging.length > 0} note="thực tế dưới kế hoạch" />
        <Bridge />
      </section>
      <nav className="dh-hang" aria-label="Tiền và việc cần theo dõi">
        <StripStat label="Đã thu" value={collected.text} title={collected.title} to="tong-quan" />
        <StripStat label="Còn phải thu" value={receivable.text} title={receivable.title} to="tong-quan" />
        <StripStat label="Phải thu quá hạn" value={overdue.text} title={overdue.title} to="tong-quan" />
        <StripStat label="Mốc hợp đồng quá hạn" value={o.tong.mocQuaHan} to="tong-quan" />
        <StripStat label="Nhật ký chờ xác nhận" value={o.tong.nhatKyChoXacNhan} to="tong-quan" />
      </nav>
      {lagging.length > 0 && (
        <Card
          title="Thấp hơn kế hoạch"
          actions={<ButtonLink small variant="phu" href={href('tong-quan/thi-cong')}>Xem tất cả</ButtonLink>}
        >
          <p className="ui-chu-phu">
            Hiện {Math.min(LAG_ROWS, lagging.length)} trong {lagging.length} dự án, lệch nhiều nhất lên trước. Tính theo bản tiến độ đang dùng của từng dự án.
          </p>
          <ul className="dh-bang">
            {lagging.slice(0, LAG_ROWS).map((p) => (
              <li key={p.duAnId}>
                <a href={href(`du-an/${p.duAnId}`)}>
                  <span className="dh-ten"><strong>{p.ten}</strong><span className="ui-chu-phu ui-chu-nho">{p.ma}</span></span>
                  <span className="dh-tien-do"><strong>{formatRateBp(p.tienDoThucTePhanVan)}</strong> / {formatRateBp(p.tienDoKeHoachPhanVan)}</span>
                  <StatusBadge tone="loi">{`Lệch ${lagText(p.tienDoChenhLechPhanVan)}`}</StatusBadge>
                  <ChevronRight aria-hidden="true" size={18} />
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

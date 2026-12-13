// GD-17 (docs/60 mục 15.11; bản mẫu điều hành V2 chủ đầu tư chọn ngày 13/12/2026): khối đầu trang ĐIỀU HÀNH —
// dải ba số lớn có hình cây cầu, hàng năm số tiền và việc, bảng dự án đang thấp hơn kế hoạch (thực tế / kế hoạch / lệch).
// Mọi con số lấy nguyên từ máy chủ (/tong-quan, TQ-1 docs/46; M12-7d docs/48 mục 10; /hom-nay): giao diện KHÔNG cộng tiền, không đặt
// ngưỡng. "Chậm tiến độ" và "Cần chú ý" là đèn tiến độ đỏ, vàng do máy chủ tính theo ngưỡng 368 cấu hình (GD-15, `denSucKhoeDuAn`);
// ô "An toàn" đếm dự án có đèn an toàn vàng hoặc đỏ. Giao diện chỉ đếm, lọc và xếp các dòng máy chủ đã trả. Số người xem không được xem thì hiện "không được xem".
// Không có quyền xem Tổng quan (403) thì khối này ẩn, phần còn lại của trang Điều hành giữ nguyên.
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { ApiError, api } from '../api';
import { useLoad } from '../components/common';
import { Button, ButtonLink, Card, formatCompactMoney, formatFullMoney, Notice, StatusBadge } from '../components/ui';
import { formatRateBp } from '../format';
import { partialNote, visibleTotal, type Overview, type OverviewProject } from '../overview/model';
import { href } from '../router';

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

/** Dự án có đèn tiến độ đỏ rồi vàng (máy chủ đã so với ngưỡng cấu hình), trong mỗi nhóm lệch nhiều nhất lên trước. */
export function scheduleAlerts(projects: readonly OverviewProject[]): OverviewProject[] {
  const rank = (p: OverviewProject) => (p.den?.tienDo.mau === 'DO' ? 0 : 1);
  return projects
    .filter((p) => p.den?.tienDo.mau === 'DO' || p.den?.tienDo.mau === 'VANG')
    .sort((a, b) => rank(a) - rank(b) || (a.tienDoChenhLechPhanVan ?? 0) - (b.tienDoChenhLechPhanVan ?? 0));
}

/**
 * Ô "An toàn": số dự án có đèn an toàn vàng hoặc đỏ trong các dự án người xem được xem an toàn (Issue #52 mục 01i–01k).
 * `null` = không được xem an toàn ở dự án nào (hoặc máy chủ cũ chưa có đèn); `xemDuoc < tong` thì ghi rõ phạm vi.
 */
export function safetyScope(projects: readonly OverviewProject[]): { canhBao: number; xemDuoc: number; tong: number } | null {
  const seen = projects.filter((p) => p.den?.anToan);
  if (seen.length === 0) return null;
  return { canhBao: seen.filter((p) => p.den?.anToan?.mau === 'DO' || p.den?.anToan?.mau === 'VANG').length, xemDuoc: seen.length, tong: projects.length };
}

/** Giữ cho mã cũ: chỉ số dự án cần chú ý về an toàn (null khi không xem được dự án nào). */
export function safetyAlertCount(projects: readonly OverviewProject[]): number | null {
  return safetyScope(projects)?.canhBao ?? null;
}

/** Ghi chú phạm vi dưới ô An toàn: "trong 1/2 dự án có dữ liệu" khi chỉ xem được một phần. */
export function safetyNote(scope: ReturnType<typeof safetyScope>): string | undefined {
  if (!scope || scope.xemDuoc >= scope.tong) return undefined;
  return `trong ${scope.xemDuoc}/${scope.tong} dự án có dữ liệu`;
}

/**
 * Ba ô tiền của hàng thứ hai (Issue #52 mục 01d, 01e): ẩn ở mọi dự án → "không được xem"; thiếu một phần → số đã cộng kèm
 * "Đã cộng x/y dự án"; đủ quyền → số thật (kể cả 0).
 */
export function moneyTiles(o: Pick<Overview, 'tong' | 'duAn'>) {
  const n = o.duAn.length;
  const tile = (key: 'giaTriHopDong368' | 'daThu368' | 'conPhaiThu368' | 'phaiThuQuaHan368') => ({ ...money(visibleTotal(o.tong, key, n)), note: partialNote(o.tong, key, n) ?? undefined });
  return { contract: tile('giaTriHopDong368'), collected: tile('daThu368'), receivable: tile('conPhaiThu368'), overdue: tile('phaiThuQuaHan368') };
}

/** Ô "Chờ tôi duyệt": phân biệt đang tải, lỗi tải, không có quyền và số thật (kể cả 0). */
export function pendingTile(state: { loading?: boolean; error?: string | null; data?: { tong?: number; khongCoQuyen?: boolean } | null }): { value: string | number; note?: string } {
  if (state.error) return { value: '—', note: 'chưa tải được, mở trang để xem' };
  if (state.loading || !state.data) return { value: '…' };
  if (state.data.khongCoQuyen) return { value: HIDDEN };
  return { value: typeof state.data.tong === 'number' ? state.data.tong : '—' };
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

function StripStat({ label, value, title, note, to }: { label: string; value: string | number; title?: string; note?: string; to: string }) {
  return (
    <a className="dh-o" href={href(to)}>
      <span className="dh-nhan">{label}</span>
      <strong title={title}>{value}</strong>
      {note && <span className="dh-ghi-chu">{note}</span>}
    </a>
  );
}

/**
 * Ô tiến độ của một dòng "Cần xử lý về tiến độ". Dự án chưa có bản tiến độ đang dùng mà vẫn đỏ (ví dụ mốc hợp đồng quá hạn)
 * thì hiện lý do máy chủ ghi trong đèn tiến độ, không hiện "— / — · lệch —" khiến người xem không biết vì sao chậm.
 */
export function progressCell(p: Pick<OverviewProject, 'tienDoThucTePhanVan' | 'tienDoKeHoachPhanVan' | 'tienDoChenhLechPhanVan' | 'den'>): ReactNode {
  if (p.tienDoThucTePhanVan === null && p.tienDoChenhLechPhanVan === null && p.den?.tienDo.lyDo.length) {
    return <span className="ui-chu-phu">{p.den.tienDo.lyDo.join(' ')}</span>;
  }
  return <><strong>{formatRateBp(p.tienDoThucTePhanVan)}</strong> / {formatRateBp(p.tienDoKeHoachPhanVan)} · lệch {lagText(p.tienDoChenhLechPhanVan)}</>;
}

export function ExecutiveSummary() {
  const state = useLoad(
    () => api.get<Overview>('/tong-quan').catch((e: unknown) => { if (e instanceof ApiError && e.status === 403) return null; throw e; }),
    [],
  );
  // Issue #52 mục 09: ô "Chờ tôi duyệt" lấy đúng số `tong` của hộp duyệt chưa lọc (GET /cho-toi-duyet, gồm duyệt thay) —
  // cùng số người dùng thấy khi bấm vào. Không dùng `kpi.choToiXuLy` của Hôm nay (gồm cả việc ký, xác nhận, trả lời).
  const inbox = useLoad(
    () => api.get<{ tong?: number }>('/cho-toi-duyet').catch((e: unknown) => { if (e instanceof ApiError && e.status === 403) return { khongCoQuyen: true }; throw e; }),
    [],
  );
  const o = state.data;
  // Phân biệt: đang tải (chưa hiện gì), lỗi mạng hoặc máy chủ (báo lỗi, có nút thử lại), không có quyền (403 → không hiện khối).
  if (state.error) {
    return (
      <Notice tone="loi" title="Chưa tải được số liệu tổng quan">
        {state.error} <Button small variant="phu" onClick={state.reload}>Thử lại</Button>
      </Notice>
    );
  }
  if (!o) return null;
  const hasLights = o.duAn.some((p) => p.den);
  const withSchedule = o.duAn.filter((p) => typeof p.tienDoChenhLechPhanVan === 'number');
  // Máy chủ cũ chưa trả đèn: lùi về danh sách "thực tế dưới kế hoạch" (không gắn nhãn chậm).
  const rows = hasLights ? scheduleAlerts(o.duAn) : laggingProjects(o.duAn);
  const late = o.duAn.filter((p) => p.den?.tienDo.mau === 'DO').length;
  const watch = o.duAn.filter((p) => p.den?.tienDo.mau === 'VANG').length;
  const safety = safetyScope(o.duAn);
  const pending = pendingTile(inbox);
  const { contract, collected, receivable, overdue } = moneyTiles(o);
  return (
    <>
      <section className="dh-dai" aria-label="Ba chỉ số lớn của công ty">
        <HeroStat label="Giá trị hợp đồng (phần 368)" value={contract.text} title={contract.title} note={contract.note ?? `${o.duAn.length} dự án`} />
        <HeroStat label="Tổng dự án" value={o.duAn.length} note={`${withSchedule.length} dự án có bản tiến độ`} />
        {hasLights
          ? <HeroStat label="Chậm tiến độ" value={late} warn={late > 0} note={`${watch} dự án tiến độ cần chú ý`} />
          : <HeroStat label="Thấp hơn kế hoạch" value={rows.length} warn={rows.length > 0} note="thực tế dưới kế hoạch" />}
        <Bridge />
      </section>
      <nav className="dh-hang" aria-label="Tiền và việc cần theo dõi">
        <StripStat label="Đã thu" value={collected.text} title={collected.title} note={collected.note} to="tong-quan" />
        <StripStat label="Còn phải thu" value={receivable.text} title={receivable.title} note={receivable.note} to="tong-quan" />
        <StripStat label="Phải thu quá hạn" value={overdue.text} title={overdue.title} note={overdue.note} to="tong-quan" />
        <StripStat label="An toàn: dự án cần chú ý" value={safety === null ? HIDDEN : safety.canhBao} note={safetyNote(safety)} to="tong-quan" />
        <StripStat label="Chờ tôi duyệt" value={pending.value} note={pending.note} to="cho-toi-duyet" />
      </nav>
      {rows.length > 0 && (
        <Card
          title={hasLights ? 'Cần xử lý về tiến độ' : 'Thấp hơn kế hoạch'}
          actions={<ButtonLink small variant="phu" href={href('tong-quan/thi-cong')}>Xem tất cả</ButtonLink>}
        >
          <p className="ui-chu-phu">
            Hiện {Math.min(LAG_ROWS, rows.length)} trong {rows.length} dự án, chậm nhiều nhất lên trước.
            {hasLights ? ' Mức "chậm" và "cần chú ý" theo ngưỡng công ty đặt trong cấu hình đèn sức khỏe dự án.' : ' Tính theo bản tiến độ đang dùng của từng dự án.'}
          </p>
          <ul className="dh-bang">
            {rows.slice(0, LAG_ROWS).map((p) => {
              const red = p.den ? p.den.tienDo.mau === 'DO' : true;
              return (
                <li key={p.duAnId}>
                  <a href={href(`du-an/${p.duAnId}`)}>
                    <span className="dh-ten"><strong>{p.ten}</strong><span className="ui-chu-phu ui-chu-nho">{p.ma}</span></span>
                    <span className="dh-tien-do">{progressCell(p)}</span>
                    <StatusBadge tone={red ? 'loi' : 'cho'}>{!p.den ? 'Dưới kế hoạch' : red ? 'Chậm tiến độ' : 'Cần chú ý'}</StatusBadge>
                    <ChevronRight aria-hidden="true" size={18} />
                  </a>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}

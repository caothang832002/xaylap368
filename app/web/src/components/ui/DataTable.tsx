// GD-1 (docs/60 mục 1, 3): Bảng — tiêu đề cố định khi cuộn, cuộn ngang trên màn hình hẹp, cột tên không bị bẻ từng chữ,
// cột số căn phải với chữ số đều. Không có dòng thì hiện ô trống có hướng dẫn.
import { useEffect, useRef, useState, type ReactNode, type TableHTMLAttributes } from 'react';
import { EmptyState } from './Feedback';
import { Pagination } from './Navigation';

export interface Column<T> {
  key: string;
  header: string;
  /** Cột số, tiền: căn phải, chữ số đều. */
  numeric?: boolean;
  /** Cột tên, nội dung: rộng tối thiểu để không bị bẻ từng chữ. */
  wide?: boolean;
  render: (row: T, index: number) => ReactNode;
}

export function DataTable<T>({ columns, rows, rowKey, caption, empty, rowTone, footer }: {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  /** Tên bảng cho trình đọc màn hình. */
  caption?: string;
  empty?: { title: string; hint?: string; action?: ReactNode };
  rowTone?: (row: T) => 'loi' | 'cho' | undefined;
  /** M25-5: dòng tổng cộng cuối bảng (tfoot); nhận từng cột để dựng ô tương ứng. */
  footer?: (column: Column<T>, index: number) => ReactNode;
}) {
  if (rows.length === 0 && empty) return <EmptyState title={empty.title} hint={empty.hint} action={empty.action} />;
  return (
    <div className="ui-bang-khung">
      {/* GD-19 (docs/60 mục 15.13): điện thoại (≤ 640 px) mỗi dòng thành một thẻ, mỗi ô có nhãn cột (data-nhan) — không cuộn ngang. */}
      <table className="ui-bang ui-bang-the">
        {caption && <caption className="ui-an">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.numeric ? 'num' : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const tone = rowTone?.(row);
            return (
              <tr key={rowKey(row, i)} className={tone ? `ui-dong-${tone}` : undefined}>
                {columns.map((c) => (
                  <td key={c.key} data-nhan={c.header || undefined} className={[c.numeric ? 'num' : '', c.wide ? 'ui-cot-rong' : ''].filter(Boolean).join(' ') || undefined}>
                    {c.render(row, i)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {footer && rows.length > 0 && (
          <tfoot>
            <tr className="ui-dong-tong">
              {columns.map((c, i) => (
                <td key={c.key} data-nhan={c.header || undefined} className={c.numeric ? 'num' : undefined}>
                  {footer(c, i)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** GL-6 (docs/59 mục 5, docs/60): số dòng mỗi trang mặc định của bảng dài (bộ công ty giả lập có hàng trăm thẻ, phiếu, vật tư). */
export const PAGE_SIZE = 50;
/** GD-19: trên điện thoại (≤ 640px) mỗi dòng thành một thẻ cao, nên bảng phân trang chỉ hiện chừng này dòng một trang. */
export const MOBILE_PAGE_SIZE = 15;
const CARD_QUERY = '(max-width: 640px)';
const cardMode = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(CARD_QUERY).matches;

/** Màn hình đang ở dạng thẻ (điện thoại). Nơi không có matchMedia (bài kiểm thử) coi là màn hình rộng. */
function useCardMode(): boolean {
  const [on, setOn] = useState(cardMode);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(CARD_QUERY);
    const onChange = () => setOn(media.matches);
    onChange();
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);
  return on;
}

/** GL-6: các dòng của trang `page` (đếm từ 1); trang vượt quá số trang thì lấy trang cuối. */
export function pageRows<T>(rows: readonly T[], page: number, pageSize = PAGE_SIZE): { rows: readonly T[]; page: number } {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((current - 1) * pageSize, current * pageSize), page: current };
}

/**
 * GL-6 (docs/59 mục 5, docs/60): bảng có phân trang phía máy khách cho danh sách dài — dưới `pageSize` dòng thì như DataTable thường.
 * `resetKey` đổi (ví dụ đổi bộ lọc) thì quay về trang 1. Chỉ cắt trang để hiển thị: không đổi, không tính lại số nào của máy chủ.
 */
export function PagedDataTable<T>({ pageSize: wideSize = PAGE_SIZE, resetKey = '', ...table }: Parameters<typeof DataTable<T>>[0] & { pageSize?: number; resetKey?: string }) {
  const pageSize = useCardMode() ? Math.min(wideSize, MOBILE_PAGE_SIZE) : wideSize;
  const [page, setPage] = useState(1);
  const seenKey = useRef(resetKey);
  // Chỉ về trang 1 khi bộ lọc đổi. Không đặt lại lúc mở bảng, kẻo hiệu ứng chạy sau cú bấm "Trang sau".
  useEffect(() => {
    if (seenKey.current === resetKey) return;
    seenKey.current = resetKey;
    setPage(1);
  }, [resetKey]);
  const current = pageRows(table.rows, page, pageSize);
  return (
    <>
      <DataTable {...table} rows={current.rows} rowKey={(row, i) => table.rowKey(row, (current.page - 1) * pageSize + i)} />
      <Pagination page={current.page} pageSize={pageSize} total={table.rows.length} onChange={setPage} />
    </>
  );
}

/**
 * GD-3: bảng tự dựng dòng (có dòng gộp ô, dòng tổng, ô nhập trong bảng) — cùng khung và kiểu với DataTable.
 * Bên trong viết <thead>, <tbody> như thường; cột số thêm lớp `num`, dòng cần chú ý thêm lớp `ui-dong-loi`.
 */
export function Table({ className, children, ...rest }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="ui-bang-khung">
      <table className={['ui-bang', className ?? ''].filter(Boolean).join(' ')} {...rest}>
        {children}
      </table>
    </div>
  );
}

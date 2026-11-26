// GD-1 (docs/60 mục 1, 3): Bảng — tiêu đề cố định khi cuộn, cuộn ngang trên màn hình hẹp, cột tên không bị bẻ từng chữ,
// cột số căn phải với chữ số đều. Không có dòng thì hiện ô trống có hướng dẫn.
import type { ReactNode, TableHTMLAttributes } from 'react';
import { EmptyState } from './Feedback';

export interface Column<T> {
  key: string;
  header: string;
  /** Cột số, tiền: căn phải, chữ số đều. */
  numeric?: boolean;
  /** Cột tên, nội dung: rộng tối thiểu để không bị bẻ từng chữ. */
  wide?: boolean;
  render: (row: T, index: number) => ReactNode;
}

export function DataTable<T>({ columns, rows, rowKey, caption, empty, rowTone }: {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  /** Tên bảng cho trình đọc màn hình. */
  caption?: string;
  empty?: { title: string; hint?: string; action?: ReactNode };
  rowTone?: (row: T) => 'loi' | 'cho' | undefined;
}) {
  if (rows.length === 0 && empty) return <EmptyState title={empty.title} hint={empty.hint} action={empty.action} />;
  return (
    <div className="ui-bang-khung">
      <table className="ui-bang">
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
                  <td key={c.key} className={[c.numeric ? 'num' : '', c.wide ? 'ui-cot-rong' : ''].filter(Boolean).join(' ') || undefined}>
                    {c.render(row, i)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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

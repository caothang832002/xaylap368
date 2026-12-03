// GD-6 (docs/60 mục 15): khung dùng chung cho cả bốn loại biểu đồ —
// khung chờ khi đang tải, ô trống khi không có dữ liệu, chú giải, gợi ý đủ số khi rê chuột,
// và bảng số thay thế cho trình đọc màn hình (luôn có trong DOM, bật/tắt hiện trực quan được).
import { useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../Button';
import { Table } from '../DataTable';
import { EmptyState } from '../Feedback';

export interface ChartLegendItem {
  key: string;
  label: string;
  colorVar: string;
}

export interface ChartTableColumn {
  key: string;
  header: string;
  numeric?: boolean;
}

export interface ChartTableRow {
  key: string;
  cells: ReactNode[];
}

export interface ChartEmptyConfig {
  title: string;
  hint?: string;
  action?: ReactNode;
}

export interface ChartFrameProps {
  title: string;
  loading?: boolean;
  loadingLabel?: string;
  isEmpty?: boolean;
  empty?: ChartEmptyConfig;
  legend?: ChartLegendItem[];
  tooltip?: ReactNode;
  tableColumns: ChartTableColumn[];
  tableRows: ChartTableRow[];
  showTableToggle?: boolean;
  children: ReactNode;
}

const SKELETON_HEIGHTS = ['42%', '74%', '56%', '88%', '64%', '80%'];

/** Kích hoạt phần tử tương tác SVG bằng phím Enter hoặc Space (trợ năng bàn phím). */
export function handleSvgKeyAction(event: KeyboardEvent<Element>, action: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

export function ChartFrame({
  title,
  loading,
  loadingLabel,
  isEmpty,
  empty,
  legend,
  tooltip,
  tableColumns,
  tableRows,
  showTableToggle = true,
  children,
}: ChartFrameProps) {
  const [tableOpen, setTableOpen] = useState(false);

  if (loading) {
    return (
      <div className="ui-bieu-do-tai" role="status" aria-label={loadingLabel ?? `Đang tải biểu đồ ${title}…`}>
        <div className="ui-bieu-do-tai-cot" aria-hidden="true">
          {SKELETON_HEIGHTS.map((height, idx) => (
            <span key={idx} style={{ height }} />
          ))}
        </div>
        <div className="ui-bieu-do-tai-truc" aria-hidden="true" />
      </div>
    );
  }

  if (isEmpty) {
    return <EmptyState title={empty?.title ?? 'Chưa có dữ liệu biểu đồ.'} hint={empty?.hint} action={empty?.action} />;
  }

  const hasHeader = (legend && legend.length > 0) || showTableToggle;

  return (
    <div className="ui-bieu-do">
      {hasHeader && (
        <div className="ui-bieu-do-dau">
          {legend && legend.length > 0 ? (
            <ul className="ui-bieu-do-chu-giai" aria-label={`Chú giải ${title}`}>
              {legend.map((item) => (
                <li key={item.key}>
                  <span className="ui-bieu-do-cham" style={{ '--bd-mau': item.colorVar } as CSSProperties} aria-hidden="true" />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          ) : (
            <span />
          )}
          {showTableToggle && (
            <Button variant="chu" small aria-expanded={tableOpen} onClick={() => setTableOpen((open) => !open)}>
              {tableOpen ? 'Ẩn bảng số' : 'Xem bảng số'}
            </Button>
          )}
        </div>
      )}

      {children}

      {tooltip && (
        <div className="ui-bieu-do-goi-y" role="status" aria-live="polite">
          {tooltip}
        </div>
      )}

      <div className={tableOpen ? undefined : 'ui-an'}>
        <Table>
          <caption className="ui-an">{`Bảng số liệu: ${title}`}</caption>
          <thead>
            <tr>
              {tableColumns.map((col) => (
                <th key={col.key} scope="col" className={col.numeric ? 'num' : undefined}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tableRows.map((row) => (
              <tr key={row.key}>
                {row.cells.map((cell, idx) => {
                  const col = tableColumns[idx];
                  return (
                    <td key={col?.key ?? idx} className={col?.numeric ? 'num' : undefined}>
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}

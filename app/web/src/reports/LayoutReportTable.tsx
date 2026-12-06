// M32-8b (docs/67 mục 6.10): bảng có tiêu đề nhiều tầng như Excel cho báo cáo theo mẫu công ty, dùng chung cho trang báo cáo
// (số liệu thật máy chủ trả) và xem trước ở Quản trị → Bố cục báo cáo (số liệu giả lập). Dùng khung `Table` của bộ thành phần chung.
// Giao diện không cộng tiền: dòng tổng cộng lấy từ `output.tong` của máy chủ; không tự dựng tổng nhóm.
import type { ReactNode } from 'react';
import { Button, Table } from '../components/ui';
import { buildHeaderRows, layoutColumns, layoutRowGroups, type HeaderGroupRun, type LayoutScreenView } from './layout';
import { formatReportCell, isNumericColumn, type ReportCellSourceLink, type ReportColumnDef, type ReportColumnType, type ReportRunOutput } from './model';

export interface MultiTierGroup {
  key: string;
  nhan: string | null;
  rows: { key: string; cells: ReactNode[] }[];
}

/** Khung bảng: tiêu đề nhiều tầng (gộp ô), các nhóm dòng có dòng tên nhóm, dòng tổng cộng (nếu có). */
export function MultiTierTable({
  caption,
  columns,
  tiers,
  groups,
  footer,
}: {
  caption: string;
  columns: readonly { ma: string; nhan: string; kieu: ReportColumnType }[];
  tiers: readonly HeaderGroupRun[][];
  groups: readonly MultiTierGroup[];
  footer?: ReactNode[] | null;
}) {
  const headerRows = buildHeaderRows(columns, tiers);
  const numeric = columns.map((column) => isNumericColumn(column));
  const showGroupRows = groups.some((group) => group.nhan !== null);
  return (
    <Table className="ui-bc-nhieu-tang">
      <caption className="ui-an">{caption}</caption>
      <thead>
        {headerRows.map((row, index) => (
          <tr key={index}>
            {row.map((cell) => (
              <th
                key={cell.key}
                scope={cell.la ? 'col' : 'colgroup'}
                colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                className={cell.la ? (cell.cot !== undefined && numeric[cell.cot] ? 'num' : undefined) : 'ui-bc-tieu-de-nhom'}
              >
                {cell.nhan}
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {groups.map((group) => [
          showGroupRows && group.nhan !== null ? (
            <tr key={`nhom-${group.key}`} className="ui-bc-dong-nhom">
              <th scope="rowgroup" colSpan={columns.length}>
                {group.nhan} ({group.rows.length})
              </th>
            </tr>
          ) : null,
          ...group.rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => (
                <td key={columns[index]?.ma ?? index} className={numeric[index] ? 'num' : undefined}>
                  {cell}
                </td>
              ))}
            </tr>
          )),
        ])}
      </tbody>
      {footer && (
        <tfoot>
          <tr className="ui-dong-tong">
            {footer.map((cell, index) => (
              <td key={columns[index]?.ma ?? index} className={numeric[index] ? 'num' : undefined}>
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </Table>
  );
}

/** Khối ký dưới bảng (chỉ là dòng chữ, không phải chữ ký số). */
export function SignatureBlock({ signers }: { signers: readonly { chucDanh: string; ghiChu: string }[] }) {
  if (!signers.length) return null;
  return (
    <div className="ui-bc-khoi-ky" aria-label="Khối ký">
      {signers.map((signer, index) => (
        <div key={`${signer.chucDanh}-${index}`}>
          <strong>{signer.chucDanh}</strong>
          {signer.ghiChu && <span className="ui-chu-phu">{signer.ghiChu}</span>}
        </div>
      ))}
    </div>
  );
}

/** Trang báo cáo: kết quả thật theo bố cục máy chủ gửi kèm (`output.boCuc`). */
export function LayoutReportTable({
  output,
  view,
  onOpenSource,
}: {
  output: ReportRunOutput;
  view: LayoutScreenView;
  onOpenSource: (link: ReportCellSourceLink, col: ReportColumnDef) => void;
}) {
  const columns = layoutColumns(output, view);
  // Cột che theo quyền đã bị máy chủ loại; tầng nhóm của máy chủ tính theo đúng danh sách cột này.
  const groups = layoutRowGroups(output, view).map((group) => ({
    key: group.ma || '_',
    nhan: group.nhan,
    rows: group.dong.map((row) => ({
      key: row.key,
      cells: columns.map((col) => {
        const text = formatReportCell(col, row.o[col.ma], output.daCheCot);
        const link = row.nguon[col.ma];
        if (!link) return text;
        return (
          <Button variant="chu" small className="ui-o-nguon" aria-label={`Xem chứng từ nguồn ${col.ten}: ${text}`} onClick={() => onOpenSource(link, col)}>
            {text}
          </Button>
        );
      }),
    })),
  }));
  const hasTotals = columns.some((col) => col.coTong && output.tong[col.ma] !== undefined && output.tong[col.ma] !== null && output.tong[col.ma] !== '');
  const footer = hasTotals
    ? columns.map((col, index) => {
        if (index === 0 && !col.coTong) return 'Tổng cộng';
        const value = output.tong[col.ma];
        if (!col.coTong || value === undefined || value === null || value === '') return '';
        return formatReportCell(col, value, output.daCheCot);
      })
    : null;
  return (
    <>
      <div className="ui-bc-tieu-de-mau">
        <h3>{view.tieuDe}</h3>
        {view.dongPhu.map((line, index) => (
          <p key={index} className="ui-chu-phu">
            {line}
          </p>
        ))}
      </div>
      {output.dong.length === 0 ? (
        <p className="ui-chu-phu">Không có số liệu phù hợp với bộ lọc đã chọn.</p>
      ) : (
        <MultiTierTable
          caption={output.tenBaoCao}
          columns={columns.map((col) => ({ ma: col.ma, nhan: col.ten, kieu: col.kieu }))}
          tiers={view.tang}
          groups={groups}
          footer={footer}
        />
      )}
      <SignatureBlock signers={view.khoiKy} />
    </>
  );
}

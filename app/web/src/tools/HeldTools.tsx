// M31-12c (docs/64 mục 4.7, 6 số 6; PL-79 — đề xuất, CHUA-DOI-CHIEU): khối "Công cụ đang giữ" dùng ở hồ sơ nhân viên (M19), bảng điều phối tổ đội
// (M13) và nơi nào cần xem một người, công nhân hay tổ đội đang giữ gì. Chỉ đọc: máy chủ lọc theo quyền (CONG_CU_XEM, đội trưởng chỉ thấy đồ của
// tổ mình); người không có quyền thì khối ẩn hẳn, không báo lỗi. Không hiện giá trị; số tiền (nếu có) là chuyện của thẻ Giá trị.
import { api } from '../api';
import { useLoad } from '../components/common';
import { Card, DataTable, Notice, StatusBadge } from '../components/ui';
import { formatQuantity } from '../format';
import { ConditionBadge } from '../pages/ToolsPage';
import { heldQuery, type ToolItemRow, type ToolLotRow } from './model';

export interface Holder {
  nguoiGiuId?: string | null;
  congNhanId?: string | null;
  toDoiId?: string | null;
}

export function HeldTools({ holder, title = 'Công cụ đang giữ', explainDenied = false }: { holder: Holder; title?: string; explainDenied?: boolean }) {
  const query = heldQuery(holder);
  const state = useLoad(async () => {
    if (!query) return null;
    try {
      const [cai, lo] = await Promise.all([api.get<ToolItemRow[]>(`/cong-cu/cai?${query}`), api.get<ToolLotRow[]>(`/cong-cu/lo?${query}`)]);
      return { cai, lo };
    } catch {
      return { cai: [] as ToolItemRow[], lo: [] as ToolLotRow[], denied: true }; // không có quyền xem công cụ → ẩn khối
    }
  }, [query]);
  if (!query || state.loading || !state.data) return null;
  const { cai, lo } = state.data;
  if ('denied' in state.data) return explainDenied ? <Notice tone="cho" passive>Bạn không có quyền xem công cụ dụng cụ.</Notice> : null;
  return (
    <Card title={title}>
      <DataTable
        caption={`${title} theo từng cái`}
        rows={cai}
        rowKey={(r) => r.id}
        empty={{ title: 'Chưa giữ công cụ nào theo từng cái.' }}
        columns={[
          { key: 'ma', header: 'Mã cái', render: (r) => <strong>{r.ma}</strong> },
          { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
          { key: 'tinh-trang', header: 'Tình trạng', render: (r) => <ConditionBadge value={r.tinhTrang} /> },
          { key: 'hieu-chuan', header: 'Hiệu chuẩn', render: (r) => (r.hieuChuan?.chuaDuDieuKienDo ? <StatusBadge tone="cho">chưa đủ điều kiện đo</StatusBadge> : '—') },
        ]}
      />
      {lo.length > 0 && (
        <DataTable
          caption={`${title} theo lô`}
          rows={lo}
          rowKey={(r) => r.id}
          columns={[
            { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
            { key: 'so-luong', header: 'Số lượng', numeric: true, render: (r) => `${formatQuantity(r.soLuong)} ${r.donVi ?? ''}`.trim() },
          ]}
        />
      )}
    </Card>
  );
}

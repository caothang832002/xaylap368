// M9-5, M9-7 (docs/45 mục 5): màn hình vật tư – kho của dự án — tồn kho theo công trình; nhập, xuất (dùng được trên điện thoại, chụp
// ảnh phiếu cân); đề xuất vật tư và duyệt; bảng định mức – đã dùng – còn được dùng; đơn mua; đối chiếu ba chiều; công nợ nhà cung cấp.
// Giao diện KHÔNG tự tính tồn, giá, định mức, công nợ và không tự đối chiếu: mọi số là số máy chủ trả về. Quyền và che giá do máy
// chủ quyết định (thủ kho, chỉ huy trưởng không nhận được giá: màn hình chỉ ẩn cột theo cờ của máy chủ).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { SteelLine } from '../stock/SteelLine';
import { chooseTab } from '../layout/tab-choice';
import { SteelCatalog } from '../stock/SteelCatalog';
import { steelFieldsPayload } from '../stock/model';
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { Boxes, ClipboardList, HandCoins, PackageCheck, ReceiptText, Scale, TriangleAlert, Warehouse as WarehouseIcon } from 'lucide-react';
import { useState } from 'react';
import { issueDefaultsFromTask, requisitionLinesFromTask, type TaskPrefill } from '../schedule/cost-center-model';
import { TaskPrefillNotice, useTaskPrefill, type FoundTaskPrefill } from '../schedule/task-prefill';
import { AccountingStatusBadge } from '../accounting/AccountingStatus';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, canDo, Status, useLoad, usePermission, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Collapsible, DataTable, DateInput, EmptyState, Field, Kpi, KpiRow, Notice, PagedDataTable, PageHeader, SelectInput, StatusBadge, Table, Tabs, TextInput, type Column } from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import { fieldQueue, isNetworkError, newSyncKey, rememberedOwner } from '../offline/field-queue';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';
import {
  canPriceVoucher,
  EMPTY_ISSUE_FORM,
  EMPTY_REQUISITION_FORM,
  FLOW_LABELS,
  FLOW_TONE,
  ISSUE_TARGET_LABELS,
  NORM_LEVEL_LABELS,
  normTone,
  supplierAgingLabel,
  toIssuePayload,
  toReceiptPayload,
  toRequisitionPayload,
  visibleStockTabs,
  VOUCHER_KIND_LABELS,
  VOUCHER_STATUS_LABELS,
  VOUCHER_STATUS_TONE,
  type AwaitingOrder,
  type IssueForm,
  type Material,
  type NormComparison,
  type NormSetting,
  type ProjectStock,
  type PurchaseOrder,
  type PurchaseOrderHeader,
  type ReceiptForm,
  type Requisition,
  type RequisitionForm,
  type RequisitionHeader,
  type StockRow,
  type StockTab,
  type SupplierDebtReport,
  type SupplierDebtRow,
  type SupplierInvoice,
  type SupplierInvoiceHeader,
  type Voucher,
  type VoucherHeader,
  type Warehouse,
} from '../stock/model';
import { goTo } from './CreateForms';
import { BoqContractSelect, BoqLineSelect, RequisitionLineLinks, useBoqChoices } from './StockBoq';
import { OrderCreateForm, OtherVoucherFormCard, ReturnFormCard, SupplierInvoiceCreateForm, SupplierPayments } from './StockForms';
import { ReceiptInspectionSection } from './StockInspection';
import { CompanySupplierDebt, FreeReceiptFormCard, InvoiceAttachments, NormEditor, NormSettingForm, OrderEditForm, PurchasingConfigCard, RequisitionApproveForm, RequisitionEditForm, StockLedger, SuppliedMaterials, VoucherEditForm, VoucherPriceForm, VoucherTrace } from './StockMore';
import { QuotationsTab } from './StockQuotations';
import { DocReaderTab, RequisitionScanPanel, RequisitionScanReview } from './StockDocReader';
import { requisitionScanId } from '../stock/doc-reader';
import { SuppliersTab } from './StockSuppliers';
import { ReimbursementsTab } from './StockReimbursements';
import { BranchDecisionGate } from '../approvals/BranchDecision';
import { PriceAnomalyConfigCard, PriceFlagNote, ReferencePriceNote } from '../stock/PriceFlag';
import { SplitOrderBadge, SplitOrderNotice } from '../stock/SplitOrder';

const dong = (value: string | null | undefined) => (value === null || value === undefined ? '—' : `${formatMoney(value)} đ`);
const HIDDEN_PRICE = 'không có quyền xem giá';
const askReason = (question: string): string => {
  const text = window.prompt(question);
  if (!text?.trim()) throw new Error('Cần ghi lý do.');
  return text.trim();
};
const flow = (status: string) => <StatusBadge tone={FLOW_TONE[status] ?? 'nhap'}>{FLOW_LABELS[status] ?? status}</StatusBadge>;

/** Trang vật tư – kho của dự án: các thẻ hiện theo quyền của người dùng ở dự án này. */
export function StockProjectPage({ projectId, tab: routeTab, itemId }: { projectId: string; tab: StockTab; itemId: string | null }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const tabs = visibleStockTabs(me.data, projectId);
  // KT-VT (issue #53): menu mở "du-an/<id>/kho" (bộ định tuyến đặt thẻ Tồn kho). Người không có KHO_XEM ở dự án này (đội trưởng chỉ có
  // HOAN_UNG_LAP, kỹ thuật hiện trường chỉ có KIEM_NHAN_LAP) mở thẻ đầu tiên được thấy, không gọi tồn kho. Chưa tải xong thông tin người
  // dùng thì chưa gọi dữ liệu thẻ nào. Máy chủ vẫn kiểm quyền từng lệnh gọi.
  const ready = me.data !== null || me.error !== null;
  // Trang Nhãn lô cần KHO_XEM ở dự án (máy chủ kiểm); người không có thì không hiện nút.
  const canOpenLots = me.data !== null && canDo(me.data, 'KHO_XEM', projectId);
  const visibleTab = ready ? chooseTab(routeTab, tabs.map(([code]) => code)) : null;
  // GY-0042b: người đang đến lượt duyệt trả (ví dụ Ban điều hành khu vực) mở đúng hóa đơn từ "Chờ tôi duyệt" dù không có thẻ Đối chiếu ba chiều.
  const singleInvoice = me.data !== null && routeTab === 'hoa-don' && itemId !== null && visibleTab !== 'hoa-don' ? itemId : null;
  const tab = singleInvoice ? null : visibleTab;
  const path = (code: string) => `du-an/${projectId}/kho/${code}`;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Vật tư, kho' }]} />
      <PageHeader title={`Vật tư, kho${project.data ? ` — ${project.data.name}` : ''}`} actions={canOpenLots ? <ButtonLink variant="phu" href={href(`du-an/${projectId}/lo-vat-tu`)}>Nhãn lô</ButtonLink> : undefined} />
      {ready && visibleTab === null && !singleInvoice && <Notice tone="cho">Bạn không có quyền xem vật tư, kho ở dự án này. Chọn dự án khác.</Notice>}
      {visibleTab !== null && <Tabs label="Các phần của vật tư, kho" active={tab ?? ''} items={tabs.map(([code, text]) => ({ id: code, label: text, href: href(path(code)) }))} />}
      {singleInvoice && <SupplierInvoiceDetail key={singleInvoice} id={singleInvoice} projectId={projectId} onChange={() => goTo('cho-toi-duyet')} single />}
      {tab === 'ton-kho' && <StockTabView projectId={projectId} />}
      {tab === 'phieu' && <VouchersTab projectId={projectId} warehouseId={itemId} />}
      {tab === 'de-xuat' && <RequisitionsTab projectId={projectId} requisitionId={itemId} />}
      {tab === 'dinh-muc' && <NormsTab projectId={projectId} contractId={itemId} />}
      {tab === 'bao-gia' && <QuotationsTab projectId={projectId} requestId={itemId} />}
      {tab === 'don-mua' && <OrdersTab projectId={projectId} orderId={itemId} />}
      {tab === 'hoa-don' && <SupplierInvoicesTab projectId={projectId} invoiceId={itemId} />}
      {tab === 'cong-no' && <SupplierDebtTab projectId={projectId} />}
      {tab === 'doc-phieu' && <DocReaderTab projectId={projectId} extractionId={itemId} />}
      {tab === 'nha-cung-cap' && <SuppliersTab projectId={projectId} supplierId={itemId} />}
      {tab === 'hoan-ung' && <ReimbursementsTab projectId={projectId} itemId={itemId} />}
    </section>
  );
}

// ---------------------------------------------------------------- Tồn kho theo công trình

export function StockTabView({ projectId }: { projectId: string }) {
  const stock = useLoad(() => api.get<ProjectStock>(`/du-an/${projectId}/ton-kho`), [projectId]);
  const canManage = usePermission('KHO_DANH_MUC_SUA', projectId);
  // GL-6: lọc theo mã, tên vật tư (bộ công ty giả lập có hơn trăm vật tư) — chỉ lọc để hiển thị, số tổng ở trên vẫn tính cả kho.
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const matches = (r: StockRow) => !term || r.ma.toLowerCase().includes(term) || r.ten.toLowerCase().includes(term);
  return (
    <Status state={stock}>
      {(s) => {
        const rows = s.kho.flatMap((k) => k.dong);
        const inStock = rows.filter((r) => !/^0+(\.0+)?$/.test(r.soLuong));
        // Tổng giá trị chỉ cộng lại các số máy chủ đã tính cho từng dòng (số nguyên đồng), không nhân chia gì ở đây.
        const total = s.daCheGia ? null : rows.reduce((sum, r) => sum + BigInt(r.giaTri ?? '0'), 0n).toString();
        const columns = (hidden: boolean): Column<StockRow>[] => [
          { key: 'ma', header: 'Mã vật tư', render: (r) => r.ma },
          { key: 'ten', header: 'Tên vật tư', wide: true, render: (r) => r.ten },
          { key: 'don-vi', header: 'Đơn vị', render: (r) => r.donVi },
          { key: 'so-luong', header: 'Tồn', numeric: true, render: (r) => formatQuantity(r.soLuong) },
          ...(hidden
            ? []
            : ([
                { key: 'gia', header: 'Giá bình quân (đồng)', numeric: true, render: (r) => formatMoney(r.giaBinhQuan) },
                { key: 'gia-tri', header: 'Giá trị tồn (đồng)', numeric: true, render: (r) => formatMoney(r.giaTri) },
              ] satisfies Column<StockRow>[])),
        ];
        return (
          <>
            <KpiRow>
              <Kpi label="Số kho của công trình" value={s.kho.length} icon={<WarehouseIcon />} />
              <Kpi label="Vật tư đang có tồn" value={inStock.length} tone="tin" note="số mã vật tư còn hàng ở các kho" icon={<Boxes />} />
              <Kpi label="Giá trị tồn kho" value={total === null ? HIDDEN_PRICE : dong(total)} tone={total === null ? 'nhap' : 'dat'} note="theo giá bình quân của từng kho" icon={<HandCoins />} />
            </KpiRow>
            {s.daCheGia && <Notice passive>Bạn xem được số lượng tồn. Đơn giá và giá trị chỉ hiện với người được cấp quyền xem giá kho.</Notice>}
            {s.kho.length === 0 && <EmptyState title="Công trình chưa có kho." hint="Phòng vật tư lập kho công trình trước, rồi thủ kho mới nhập, xuất được." />}
            {rows.length > 0 && (
              <div className="ui-thanh ui-thanh-khung" role="search" aria-label="Lọc tồn kho">
                <TextInput label="Tìm vật tư" placeholder="Mã hoặc tên vật tư" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            )}
            {s.kho.map((k) => (
              <Card
                key={k.kho.id}
                title={`${k.kho.ma} — ${k.kho.ten}`}
                actions={
                  <>
                    <a href={href(`du-an/${projectId}/kho/phieu/${k.kho.id}`)}>Nhập, xuất</a>{' '}
                    <ActionButton variant="phu" small action={() => downloadFile(`/kho/${k.kho.id}/ton/xuat-excel`, `ton-kho-${k.kho.ma}.xlsx`)}>
                      Xuất Excel
                    </ActionButton>
                  </>
                }
              >
                <PagedDataTable
                  caption={`Tồn kho ${k.kho.ten}`}
                  columns={columns(s.daCheGia)}
                  rows={k.dong.filter(matches)}
                  rowKey={(r) => r.vatTuId}
                  resetKey={term}
                  empty={term && k.dong.length ? { title: 'Không có vật tư nào khớp từ tìm.' } : { title: 'Kho chưa có vật tư nào.', hint: 'Nhập kho theo đơn mua đã duyệt để có tồn.' }}
                />
              </Card>
            ))}
            {canManage && <CatalogForms projectId={projectId} reload={stock.reload} />}
          </>
        );
      }}
    </Status>
  );
}

/** Lập kho công trình và thêm vật tư vào danh mục (phòng vật tư). */
function CatalogForms({ projectId, reload }: { projectId: string; reload: () => void }) {
  const [w, setW] = useState({ ma: '', ten: '', diaDiem: '' });
  const [m, setM] = useState({ ma: '', ten: '', donVi: '', nhom: '', duongKinh: '', donTrong: '' });
  return (
    <>
      <Collapsible title="Lập kho công trình">
        <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
          <TextInput label="Mã kho" value={w.ma} onChange={(e) => setW({ ...w, ma: e.target.value })} />
          <TextInput label="Tên kho" value={w.ten} onChange={(e) => setW({ ...w, ten: e.target.value })} />
          <TextInput label="Địa điểm" value={w.diaDiem} onChange={(e) => setW({ ...w, diaDiem: e.target.value })} />
          <ActionButton
            action={async () => {
              if (!w.ma.trim() || !w.ten.trim()) throw new Error('Cần nhập mã kho và tên kho.');
              return api.post('/kho', { ma: w.ma.trim(), ten: w.ten.trim(), loai: 'CONG_TRINH', projectId, diaDiem: w.diaDiem.trim() || null });
            }}
            onDone={() => {
              setW({ ma: '', ten: '', diaDiem: '' });
              reload();
            }}
          >
            Lập kho
          </ActionButton>
        </form>
      </Collapsible>
      <Collapsible title="Thêm vật tư vào danh mục">
        <p className="ui-chu-phu ui-chu-nho">Danh mục vật tư dùng chung toàn công ty, không chứa giá.</p>
        <p className="ui-chu-phu ui-chu-nho">Đơn trọng theo bảng công ty dùng — phần mềm không có giá trị mặc định.</p>
        <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
          <TextInput label="Mã vật tư" value={m.ma} onChange={(e) => setM({ ...m, ma: e.target.value })} />
          <TextInput label="Tên vật tư" value={m.ten} onChange={(e) => setM({ ...m, ten: e.target.value })} />
          <TextInput label="Đơn vị tính" value={m.donVi} onChange={(e) => setM({ ...m, donVi: e.target.value })} />
          <TextInput label="Nhóm" value={m.nhom} onChange={(e) => setM({ ...m, nhom: e.target.value })} />
          <TextInput label="Đường kính (mm)" inputMode="numeric" value={m.duongKinh} onChange={(e) => setM({ ...m, duongKinh: e.target.value })} hint="Chỉ với thép. Từ 1 đến 100." />
          <TextInput label="Đơn trọng (kg/m)" inputMode="decimal" value={m.donTrong} onChange={(e) => setM({ ...m, donTrong: e.target.value })} hint="Chỉ với thép; đơn vị tính phải là kg hoặc tấn." />
          <ActionButton
            action={async () => {
              if (!m.ma.trim() || !m.ten.trim() || !m.donVi.trim()) throw new Error('Cần nhập mã, tên và đơn vị tính của vật tư.');
              return api.post('/vat-tu', { ma: m.ma.trim(), ten: m.ten.trim(), donVi: m.donVi.trim(), nhom: m.nhom.trim() || null, ...steelFieldsPayload(m.duongKinh, m.donTrong) });
            }}
            onDone={() => setM({ ma: '', ten: '', donVi: '', nhom: '', duongKinh: '', donTrong: '' })}
          >
            Thêm vật tư
          </ActionButton>
        </form>
      </Collapsible>
      <Collapsible title="Đường kính, đơn trọng của thép">
        <SteelCatalog />
      </Collapsible>
    </>
  );
}

// ---------------------------------------------------------------- Nhập, xuất

type VoucherForm = 'nhap' | 'xuat';
/** Issue #53: đoạn cuối địa chỉ kho/phieu/<…> là "nhap" / "xuat" thì mở sẵn biểu mẫu đó (không phải mã kho). */
export function voucherFormOf(segment: string | null): VoucherForm | null {
  return segment === 'nhap' || segment === 'xuat' ? segment : null;
}

export function VouchersTab({ projectId, warehouseId }: { projectId: string; warehouseId: string | null }) {
  const warehouses = useLoad(() => api.get<Warehouse[]>(`/kho?projectId=${projectId}`), [projectId]);
  // M12-9b: "Lập nhanh" phiếu xuất, phiếu hoàn từ công việc tiến độ.
  const taskPrefill = useTaskPrefill(['PHIEU_XUAT', 'PHIEU_HOAN'], projectId);
  // Issue #53 (KT-VT-5): nút làm nhanh "Phiếu nhập" / "Phiếu xuất" mở kho/phieu/nhap | xuat — kho đầu tiên, biểu mẫu tương ứng mở sẵn.
  const openForm = voucherFormOf(warehouseId);
  const selected = (openForm ? null : warehouses.data?.find((w) => w.id === warehouseId)) ?? warehouses.data?.[0] ?? null;
  return (
    <Status state={warehouses}>
      {(list) =>
        !selected ? (
          <EmptyState title="Công trình chưa có kho." hint="Phòng vật tư lập kho công trình ở thẻ Tồn kho trước." />
        ) : (
          <>
            <div className="ui-thanh ui-thanh-khung">
              <Field label="Kho">
                <select value={selected.id} onChange={(e) => goTo(`du-an/${projectId}/kho/phieu/${e.target.value}`)}>
                  {list.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.ma} — {w.ten}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <WarehouseVouchers key={selected.id} projectId={projectId} warehouse={selected} taskPrefill={taskPrefill} openForm={openForm} />
          </>
        )
      }
    </Status>
  );
}

function WarehouseVouchers({ projectId, warehouse, taskPrefill = null, openForm = null }: { projectId: string; warehouse: Warehouse; taskPrefill?: FoundTaskPrefill | null; openForm?: VoucherForm | null }) {
  const vouchers = useLoad(() => api.get<VoucherHeader[]>(`/kho/${warehouse.id}/phieu`), [warehouse.id]);
  const canWrite = usePermission('KHO_NHAP_XUAT', projectId);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  // Bảng cấp hộ có giá trị xuất kho: chỉ hiện với người đã biết chắc là được xem giá kho (thủ kho không thấy mục này).
  const canSeePrice = me.data ? canDo(me.data, 'KHO_XEM_GIA', projectId) : false;
  // GL-6: lọc loại phiếu, trạng thái ngay trên danh sách đã tải (máy chủ trả tối đa 1000 phiếu mới nhất) và phân trang.
  // Phiếu hoàn lập theo một phiếu xuất đã ghi sổ (mở phiếu xuất → "Lập phiếu hoàn kho"): lọc sẵn danh sách về phiếu xuất.
  const returning = taskPrefill?.ma === 'PHIEU_HOAN';
  const [kind, setKind] = useState(returning ? 'PHIEU_XUAT' : '');
  const [status, setStatus] = useState('');
  const columns: Column<VoucherHeader>[] = [
    { key: 'so', header: 'Số phiếu', render: (v) => <a href={href(`phieu-kho/${v.id}`)}>{v.soPhieu}</a> },
    { key: 'loai', header: 'Loại', render: (v) => VOUCHER_KIND_LABELS[v.loai] ?? v.loai },
    { key: 'ngay', header: 'Ngày', render: (v) => formatDate(v.ngay) },
    { key: 'trang-thai', header: 'Trạng thái', render: (v) => <StatusBadge tone={VOUCHER_STATUS_TONE[v.trangThai] ?? 'nhap'}>{VOUCHER_STATUS_LABELS[v.trangThai] ?? v.trangThai}</StatusBadge> },
    { key: 'noi-dung', header: 'Nội dung', wide: true, render: (v) => (v.loai === 'PHIEU_XUAT' ? `Xuất cho ${(ISSUE_TARGET_LABELS[v.doiTuongXuat ?? ''] ?? '—').toLowerCase()}${v.toDoi ? `: ${v.toDoi}` : ''}` : (v.soChungTu ?? v.lyDo ?? '—')) },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (v) => v.soDong ?? '—' },
  ];
  return (
    <>
      {returning && <TaskPrefillNotice prefill={taskPrefill} extra="Phiếu hoàn lập theo phiếu xuất đã ghi sổ: danh sách dưới đây đã lọc sẵn phiếu xuất, mở phiếu xuất của hạng mục này rồi bấm lập phiếu hoàn." />}
      {openForm && !canWrite && me.data && <Notice tone="cho">Bạn không có quyền lập phiếu nhập, xuất ở kho này. Dưới đây là danh sách phiếu.</Notice>}
      {canWrite && (
        <>
          <ReceiptForm warehouse={warehouse} defaultOpen={openForm === 'nhap'} />
          <FreeReceiptFormCard projectId={projectId} warehouse={warehouse} />
          <IssueFormCard projectId={projectId} warehouse={warehouse} taskPrefill={taskPrefill?.ma === 'PHIEU_XUAT' ? taskPrefill : null} defaultOpen={openForm === 'xuat'} />
          <OtherVoucherFormCard projectId={projectId} warehouse={warehouse} />
        </>
      )}
      <Status state={vouchers}>
        {(rows) => (
          <>
            {rows.length > 0 && (
              <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc phiếu kho">
                <SelectInput label="Loại phiếu" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">Tất cả</option>
                  {Object.entries(VOUCHER_KIND_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Trạng thái phiếu" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Tất cả</option>
                  {Object.entries(VOUCHER_STATUS_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
              </div>
            )}
            <PagedDataTable
              caption={`Phiếu kho của ${warehouse.ten}`}
              columns={columns}
              rows={rows.filter((v) => (!kind || v.loai === kind) && (!status || v.trangThai === status))}
              rowKey={(v) => v.id}
              resetKey={`${kind}|${status}`}
              rowTone={(v) => (v.trangThai === 'NHAP' ? 'cho' : undefined)}
              empty={rows.length ? { title: 'Không có phiếu nào khớp bộ lọc.' } : { title: 'Kho chưa có phiếu nào.', hint: 'Lập phiếu nhập theo đơn mua, hoặc phiếu xuất cho hạng mục, tổ đội, thầu phụ.' }}
            />
          </>
        )}
      </Status>
      <StockLedger warehouse={warehouse} />
      {canSeePrice && <SuppliedMaterials projectId={projectId} />}
    </>
  );
}

/** Nhập kho theo đơn mua đã duyệt: thủ kho chỉ ghi số lượng thực nhận, không cần và không thấy giá. */
function ReceiptForm({ warehouse, defaultOpen = false }: { warehouse: Warehouse; defaultOpen?: boolean }) {
  const orders = useLoad(() => api.get<AwaitingOrder[]>(`/kho/${warehouse.id}/don-mua-cho-nhap`), [warehouse.id]);
  const [orderId, setOrderId] = useState('');
  const [form, setForm] = useState<ReceiptForm>({ ngay: '', soChungTu: '', dong: {} });
  const order = orders.data?.find((o) => o.id === orderId) ?? null;
  const setLine = (id: string, change: Partial<{ soLuong: string; soLo: string }>) => setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { soLuong: '', soLo: '' }), ...change } } }));
  return (
    <Collapsible title="Nhập kho theo đơn mua" defaultOpen={defaultOpen}>
      <Status state={orders}>
        {(list) =>
          list.length === 0 ? (
            <p className="ui-chu-phu">Không có đơn mua đã duyệt nào còn hàng chưa nhận.</p>
          ) : (
            <form onSubmit={(e) => e.preventDefault()}>
              <div className="ui-luoi-o">
                <SelectInput label="Đơn mua" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                  <option value="">Chọn đơn mua</option>
                  {list.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.so} — {o.nhaCungCap}
                    </option>
                  ))}
                </SelectInput>
                <DateInput label="Ngày nhập kho" value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
                <TextInput label="Số chứng từ giao hàng, phiếu cân" value={form.soChungTu} onChange={(e) => setForm({ ...form, soChungTu: e.target.value })} />
              </div>
              {/* Mỗi dòng đơn mua một khối xếp dọc (không dùng bảng) để thủ kho nhập được trên điện thoại mà không phải cuộn ngang. */}
              {order && (
                <div className="ui-dong-lap" role="group" aria-label={`Các dòng còn nhận của đơn ${order.so}`}>
                  {order.dong.map((d) => (
                    <div key={d.dongDonMuaId}>
                      <strong>{d.tenVatTu}</strong>{' '}
                      <span className="ui-chu-phu">
                        đặt {formatQuantity(d.soLuongDat)} {d.donVi} · đã nhận {formatQuantity(d.daNhan)} · còn nhận {formatQuantity(d.conNhan)}
                      </span>
                      <div className="ui-luoi-o">
                        <TextInput label={`Thực nhận ${d.tenVatTu}`} inputMode="decimal" value={form.dong[d.dongDonMuaId]?.soLuong ?? ''} onChange={(e) => setLine(d.dongDonMuaId, { soLuong: e.target.value })} hint={`Đơn vị: ${d.donVi}. Để trống nếu lần này không nhận.`} />
                        <TextInput label={`Số lô ${d.tenVatTu}`} value={form.dong[d.dongDonMuaId]?.soLo ?? ''} onChange={(e) => setLine(d.dongDonMuaId, { soLo: e.target.value })} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="ui-thanh">
                <ActionButton
                  action={async () => {
                    if (!order) throw new Error('Cần chọn đơn mua.');
                    return api.post<{ id: string }>(`/kho/${warehouse.id}/phieu`, toReceiptPayload(order, form));
                  }}
                  onDone={(created) => goTo(`phieu-kho/${(created as { id: string }).id}`)}
                >
                  Lập phiếu nhập
                </ActionButton>
                <span className="ui-chu-phu ui-chu-nho">Phiếu lập ở trạng thái nháp: mở phiếu để chụp ảnh phiếu cân rồi ghi sổ. Giá lấy từ đơn mua.</span>
              </div>
            </form>
          )
        }
      </Status>
    </Collapsible>
  );
}

/** Xuất kho cho hạng mục, tổ đội hoặc thầu phụ (cấp hộ). */
function IssueFormCard({ projectId, warehouse, taskPrefill = null, defaultOpen = false }: { projectId: string; warehouse: Warehouse; taskPrefill?: TaskPrefill | null; defaultOpen?: boolean }) {
  const stock = useLoad(() => api.get<{ dong: StockRow[] }>(`/kho/${warehouse.id}/ton`), [warehouse.id]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`), [projectId]);
  const materialList = useLoad(() => api.get<Material[]>('/vat-tu'), []); // M32-13: đơn trọng thép để nhập theo mét dài
  // M12-9b: mở từ "Lập nhanh" của công việc thì xuất cho hạng mục của công việc, mỗi dòng BOQ một dòng vật tư (chưa chọn vật tư).
  const [form, setForm] = useState<IssueForm>(() => (taskPrefill ? { ...EMPTY_ISSUE_FORM, ...issueDefaultsFromTask(taskPrefill) } : EMPTY_ISSUE_FORM));
  // M9-8: dòng BOQ theo phiên bản hợp đồng có hiệu lực tại ngày xuất — có dòng BOQ thì máy chủ mới đối chiếu định mức khi ghi sổ.
  const boq = useBoqChoices(projectId, form.ngay, taskPrefill?.hopDongId);
  const set = (change: Partial<IssueForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (i: number, change: Partial<IssueForm['dong'][number]>) => set({ dong: form.dong.map((d, j) => (j === i ? { ...d, ...change } : d)) });
  const available = (stock.data?.dong ?? []).filter((r) => !/^0+(\.0+)?$/.test(r.soLuong));
  return (
    <Collapsible title="Xuất kho" defaultOpen={defaultOpen || Boolean(taskPrefill)}>
      <TaskPrefillNotice prefill={taskPrefill} />
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <DateInput label="Ngày xuất kho" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          <SelectInput label="Xuất cho" value={form.doiTuong} onChange={(e) => set({ doiTuong: e.target.value as IssueForm['doiTuong'] })}>
            <option value="">Chọn</option>
            {Object.entries(ISSUE_TARGET_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          {form.doiTuong === 'HANG_MUC' && (
            <SelectInput label="Hạng mục" value={form.hangMucId} onChange={(e) => set({ hangMucId: e.target.value })}>
              <option value="">Chọn hạng mục</option>
              {flattenWbs(wbs.data ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </SelectInput>
          )}
          {form.doiTuong === 'TO_DOI' && <TextInput label="Tổ đội" value={form.toDoi} onChange={(e) => set({ toDoi: e.target.value })} />}
          {form.doiTuong === 'CONG_CU' && <p className="ui-chu-phu ui-chu-nho">M31-11b: vật tư phải gắn loại công cụ dụng cụ; ghi sổ thì sinh công cụ ở dự án (theo cái: mỗi đơn vị một mã mới, số lượng nguyên; theo lô: cộng tồn lô).</p>}
          {form.doiTuong === 'THAU_PHU' && (
            <SelectInput label="Hợp đồng giao thầu" value={form.hopDongThauPhuId} onChange={(e) => set({ hopDongThauPhuId: e.target.value })} hint="Vật tư cấp hộ sẽ thành khoản khấu trừ ở kỳ thanh toán của thầu phụ.">
              <option value="">Chọn hợp đồng</option>
              {boq.contracts.filter((c) => c.direction === 'GIAO_THAU').map((c) => (
                <option key={c.id} value={c.id}>
                  {c.number}
                </option>
              ))}
            </SelectInput>
          )}
          <TextInput label="Lý do, giải trình" value={form.lyDo} onChange={(e) => set({ lyDo: e.target.value })} hint="Bắt buộc khi xuất vượt định mức quá ngưỡng cần duyệt." />
          <BoqContractSelect choices={boq} />
        </div>
        <div className="ui-dong-lap">
          <strong>Vật tư xuất</strong>
          {form.dong.map((d, i) => (
            <div key={i} className="ui-luoi-o">
              <SelectInput label={`Vật tư ${i + 1}`} value={d.vatTuId} onChange={(e) => setLine(i, { vatTuId: e.target.value })}>
                <option value="">Chọn vật tư còn tồn</option>
                {available.map((r) => (
                  <option key={r.vatTuId} value={r.vatTuId}>
                    {r.ma} — {r.ten} (tồn {formatQuantity(r.soLuong)} {r.donVi})
                  </option>
                ))}
              </SelectInput>
              {!d.theoMet && <TextInput label={`Số lượng ${i + 1}`} inputMode="decimal" value={d.soLuong} onChange={(e) => setLine(i, { soLuong: e.target.value })} />}
              <SteelLine index={i + 1} material={materialList.data?.find((m) => m.id === d.vatTuId)} line={d} onChange={(change) => setLine(i, change)} />
              <BoqLineSelect label={`Dùng cho dòng BOQ ${i + 1}`} value={d.dongBoqKey ?? ''} onChange={(dongBoqKey) => setLine(i, { dongBoqKey })} choices={boq} materialId={d.vatTuId} purpose="XUAT" />
            </div>
          ))}
          <Button variant="phu" onClick={() => set({ dong: [...form.dong, { vatTuId: '', soLuong: '', dongBoqKey: '' }] })}>
            Thêm dòng vật tư
          </Button>
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/kho/${warehouse.id}/phieu`, toIssuePayload(form))} onDone={(created) => goTo(`phieu-kho/${(created as { id: string }).id}`)}>
            Lập phiếu xuất
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Phiếu lập ở trạng thái nháp; ghi sổ rồi mới trừ tồn. Tồn kho không được âm. Dòng có chọn dòng BOQ được đối chiếu định mức khi ghi sổ.</span>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Một phiếu kho

/** Một phiếu kho: xem dòng, chụp ảnh phiếu cân, ghi sổ, duyệt xuất vượt định mức. */
export function StockVoucherPage({ id }: { id: string }) {
  const voucher = useLoad(() => api.get<Voucher>(`/phieu-kho/${id}`), [id]);
  return (
    <section>
      <Status state={voucher}>{(v) => <VoucherView v={v} reload={voucher.reload} />}</Status>
    </section>
  );
}

function VoucherView({ v, reload }: { v: Voucher; reload: () => void }) {
  const projectId = v.projectId;
  const canWrite = usePermission('KHO_NHAP_XUAT', projectId);
  const canApproveAdjust = usePermission('KHO_DIEU_CHINH_DUYET', projectId);
  const canApproveNorm = usePermission('KHO_VUOT_DINH_MUC_DUYET', projectId);
  const canSeePrice = usePermission('KHO_XEM_GIA', projectId);
  const draft = v.trangThai === 'NHAP';
  const needsOtherApprover = v.loai === 'KIEM_KE' || v.loai === 'DIEU_CHINH';
  const canPost = draft && (needsOtherApprover ? canApproveAdjust : canWrite);
  const back = projectId ? `du-an/${projectId}/kho/phieu/${v.khoId}` : 'du-an';
  const warnings = new Map((v.dinhMuc?.canhBao ?? []).map((w) => [w.dongId, w]));
  return (
    <>
      <Breadcrumb items={[{ label: 'Vật tư, kho', href: href(back) }, { label: v.soPhieu }]} />
      <PageHeader
        title={`${VOUCHER_KIND_LABELS[v.loai] ?? v.loai} ${v.soPhieu}`}
        status={
          <>
            <StatusBadge tone={VOUCHER_STATUS_TONE[v.trangThai] ?? 'nhap'}>{VOUCHER_STATUS_LABELS[v.trangThai] ?? v.trangThai}</StatusBadge>
            {/* M15-4: phiếu kho công trình đã ghi sổ xuất sang kế toán. */}
            <AccountingStatusBadge source="PHIEU_KHO" id={v.id} />
          </>
        }
        actions={
          <>
            {canPost && (
              <ActionButton action={() => api.post(`/phieu-kho/${v.id}/ghi-so`)} onDone={reload} confirm="Ghi sổ phiếu này? Ghi sổ rồi thì không sửa, không xóa được; sai thì lập phiếu điều chỉnh.">
                Ghi sổ
              </ActionButton>
            )}
            {draft && canWrite && (
              <ActionButton variant="nguy-hiem" action={() => api.delete(`/phieu-kho/${v.id}`)} onDone={() => goTo(back)} confirm="Xóa phiếu nháp này?">
                Xóa nháp
              </ActionButton>
            )}
          </>
        }
      />
      <dl className="ui-thong-tin">
        <dt>Ngày</dt>
        <dd>{formatDate(v.ngay)}</dd>
        {v.loai === 'PHIEU_XUAT' && (
          <>
            <dt>Xuất cho</dt>
            <dd>
              {ISSUE_TARGET_LABELS[v.doiTuongXuat ?? ''] ?? '—'}
              {v.toDoi ? `: ${v.toDoi}` : ''}
            </dd>
          </>
        )}
        {v.soChungTu && (
          <>
            <dt>Số chứng từ</dt>
            <dd>{v.soChungTu}</dd>
          </>
        )}
        {v.lyDo && (
          <>
            <dt>Lý do, giải trình</dt>
            <dd>{v.lyDo}</dd>
          </>
        )}
        <dt>Tổng giá trị</dt>
        <dd>{v.daCheGia ? HIDDEN_PRICE : v.tongGiaTri === null ? 'tính khi ghi sổ' : dong(v.tongGiaTri)}</dd>
      </dl>

      {v.dinhMuc && v.dinhMuc.canhBao.length > 0 && (
        <Notice passive tone={v.dinhMuc.canDuyet && !v.dinhMuc.daDuyet ? 'loi' : 'cho'} title="Xuất vượt định mức">
          <ul className="ui-ds-gon">
            {v.dinhMuc.canhBao.map((w) => (
              <li key={w.dongId}>{w.noiDung}</li>
            ))}
          </ul>
          {v.dinhMuc.canDuyet &&
            (v.dinhMuc.daDuyet ? (
              <p>Đã được duyệt cho xuất vượt định mức. Có thể ghi sổ.</p>
            ) : (
              <p>
                Vượt ngưỡng cần duyệt: người có quyền duyệt (mặc định giám đốc dự án) duyệt rồi mới ghi sổ được. Phiếu phải có giải trình.{' '}
                {canApproveNorm && (
                  <ActionButton variant="phu" small action={() => api.post(`/phieu-kho/${v.id}/duyet-vuot-dinh-muc`, {})} onDone={reload}>
                    Duyệt cho xuất vượt định mức
                  </ActionButton>
                )}
              </p>
            ))}
        </Notice>
      )}

      <Card title="Vật tư trên phiếu">
        <Table aria-label="Vật tư trên phiếu">
          <thead>
            <tr>
              <th>Mã</th>
              <th>Vật tư</th>
              <th>Đơn vị</th>
              <th className="num">Số lượng</th>
              {v.loai === 'PHIEU_NHAP' && <th>Số lô</th>}
              {!v.daCheGia && <th className="num">Đơn giá (đồng)</th>}
              {!v.daCheGia && <th className="num">Giá trị (đồng)</th>}
              {v.loai === 'PHIEU_XUAT' && <th>Định mức</th>}
            </tr>
          </thead>
          <tbody>
            {v.dong.map((d) => {
              const level = draft ? (warnings.get(d.id)?.muc ?? null) : d.mucVuotDinhMuc;
              return (
                <tr key={d.id}>
                  <td>{d.maVatTu}</td>
                  <td>{d.tenVatTu}</td>
                  <td>{d.donVi}</td>
                  <td className="num">
                    {formatQuantity(d.soLuong)}
                    {/* M32-13: thép — số mét đã nhập và đơn trọng đã chụp; mét dài quy đổi ngược chỉ để xem. */}
                    {d.soMetDai && <small className="ui-chu-phu ui-chu-nho"> (nhập {formatQuantity(d.soMetDai)} m × {formatQuantity(d.donTrongDaDung)} kg/m)</small>}
                    {!d.soMetDai && d.metDaiQuyDoi && <small className="ui-chu-phu ui-chu-nho"> (≈ {formatQuantity(d.metDaiQuyDoi)} m)</small>}
                  </td>
                  {v.loai === 'PHIEU_NHAP' && <td>{d.soLo ?? '—'}</td>}
                  {!v.daCheGia && <td className="num">{formatMoney(d.donGia)}</td>}
                  {!v.daCheGia && <td className="num">{formatMoney(d.giaTri)}</td>}
                  {v.loai === 'PHIEU_XUAT' && <td>{level === null ? <span className="ui-chu-phu">không đối chiếu</span> : <StatusBadge tone={normTone(level)}>{NORM_LEVEL_LABELS[level]}</StatusBadge>}</td>}
                </tr>
              );
            })}
          </tbody>
        </Table>
        {v.daCheGia && <p className="ui-chu-phu ui-chu-nho">Đơn giá và giá trị chỉ hiện với người được cấp quyền xem giá kho.</p>}
      </Card>

      {v.loai === 'PHIEU_NHAP' && <ReceiptInspectionSection v={v} reload={reload} />}
      {v.loai === 'PHIEU_XUAT' && v.canhBaoChatLuong && v.canhBaoChatLuong.length > 0 && (
        <Notice passive tone="cho" title="Cảnh báo vật tư chờ thí nghiệm (PL-06)">
          <ul className="ui-ds-gon">
            {v.canhBaoChatLuong.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      {draft && canWrite && <VoucherEditForm key={`sua-${v.dong.map((d) => d.id).join()}`} v={v} onDone={reload} />}
      {canPriceVoucher(v) && !v.daCheGia && canSeePrice && <VoucherPriceForm key={`gia-${v.dong.map((d) => `${d.id}${d.donGia}`).join()}`} v={v} onDone={reload} />}
      {v.loai === 'PHIEU_XUAT' && !draft && canWrite && <ReturnFormCard source={v} />}
      {(v.loai === 'PHIEU_XUAT' || v.loai === 'PHIEU_HOAN' || v.loai === 'PHIEU_NHAP') && <VoucherTrace v={v} />}

      <Card title="Ảnh phiếu cân, biên bản giao nhận">
        {/* M22-6b: ảnh có dấu — chụp trong ứng dụng, mã băm tính trên điện thoại; xóa khi nháp, khóa khi ghi sổ. */}
        <EvidencePhotos title="Ảnh, tệp của phiếu" doiTuong="StockVoucher" doiTuongId={v.id} canAdd={canWrite && Boolean(projectId)} allowFiles emptyText="Chưa có ảnh, tệp nào." />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Đề xuất vật tư và duyệt

export function RequisitionsTab({ projectId, requisitionId: itemId }: { projectId: string; requisitionId: string | null }) {
  // M22-9b: `de-xuat/doc-<lần đọc>` mở màn hình kiểm phiếu đề nghị vật tư đã chụp.
  const scanId = requisitionScanId(itemId);
  const requisitionId = scanId ? null : itemId;
  const list = useLoad(() => api.get<RequisitionHeader[]>(`/du-an/${projectId}/de-xuat-vat-tu`), [projectId]);
  const canCreate = usePermission('VAT_TU_DE_XUAT', projectId);
  // M12-9b: "Lập nhanh" đề xuất vật tư từ công việc tiến độ (chỉ khi lập mới, không khi đang mở một đề xuất).
  const taskPrefill = useTaskPrefill('DE_XUAT_VAT_TU', projectId, !requisitionId && !scanId);
  const columns: Column<RequisitionHeader>[] = [
    { key: 'so', header: 'Số đề xuất', render: (r) => <a href={href(`du-an/${projectId}/kho/de-xuat/${r.id}`)}>{r.so}</a> },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => flow(r.trangThai) },
    { key: 'ghi-chu', header: 'Ghi chú', wide: true, render: (r) => r.ghiChu ?? '—' },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (r) => r.soDong ?? '—' },
  ];
  if (scanId) return <RequisitionScanReview key={scanId} projectId={projectId} id={scanId} />;
  return (
    <>
      {requisitionId && <RequisitionDetail key={requisitionId} id={requisitionId} projectId={projectId} onChange={list.reload} />}
      {!requisitionId && <RequisitionScanPanel projectId={projectId} />}
      {canCreate && !requisitionId && (
        <RequisitionCreateForm projectId={projectId} initial={taskPrefill ? { ...EMPTY_REQUISITION_FORM, dong: requisitionLinesFromTask(taskPrefill) } : undefined} taskPrefill={taskPrefill} />
      )}
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Đề xuất vật tư của công trình"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            rowTone={(r) => (r.trangThai === 'CHO_DUYET' ? 'cho' : undefined)}
            empty={{ title: 'Chưa có đề xuất vật tư nào.', hint: 'Chỉ huy trưởng lập đề xuất, giám đốc dự án duyệt, phòng vật tư mua theo đề xuất đã duyệt.' }}
          />
        )}
      </Status>
    </>
  );
}

/** M21-10: `initial` điền sẵn form (ví dụ từ kế hoạch huy động M21) — chỉ điền, KHÔNG tạo đề xuất cho tới khi người lập bấm lưu. */
export function RequisitionCreateForm({ projectId, initial, onCreated, taskPrefill = null }: { projectId: string; initial?: RequisitionForm; onCreated?: (id: string) => void; taskPrefill?: TaskPrefill | null }) {
  const materials = useLoad(() => api.get<Material[]>('/vat-tu'), []);
  const [form, setForm] = useState<RequisitionForm>(initial ?? EMPTY_REQUISITION_FORM);
  const [syncKey] = useState(newSyncKey);
  const [queuedNote, setQueuedNote] = useState<string | null>(null);
  // M9-8: hạng mục và dòng BOQ của từng dòng — có dòng BOQ thì máy chủ mới so đề xuất với nhu cầu theo định mức.
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const boq = useBoqChoices(projectId, form.ngay, taskPrefill?.hopDongId);
  const set = (change: Partial<RequisitionForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (i: number, change: Partial<RequisitionForm['dong'][number]>) => set({ dong: form.dong.map((d, j) => (j === i ? { ...d, ...change } : d)) });
  return (
    <Collapsible title="Lập đề xuất vật tư" defaultOpen={Boolean(initial)}>
      <TaskPrefillNotice prefill={taskPrefill} />
      <form onSubmit={(e) => e.preventDefault()}>
        <Notice passive>Mất mạng thì đề xuất được giữ trong máy và tự gửi khi có mạng. Trạng thái nằm ở thanh đồng bộ.</Notice>
        {queuedNote && <Notice>{queuedNote}</Notice>}
        <div className="ui-luoi-o">
          <DateInput label="Ngày đề xuất" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
          <TextInput label="Giải trình" value={form.giaiTrinh} onChange={(e) => set({ giaiTrinh: e.target.value })} hint="Bắt buộc khi đề xuất vượt nhu cầu theo định mức." />
          <BoqContractSelect choices={boq} />
        </div>
        <div className="ui-dong-lap">
          <strong>Vật tư đề xuất</strong>
          {form.dong.map((d, i) => (
            <div key={i} className="ui-luoi-o">
              <SelectInput label={`Vật tư ${i + 1}`} value={d.vatTuId} onChange={(e) => setLine(i, { vatTuId: e.target.value })}>
                <option value="">Chọn vật tư</option>
                {(materials.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.ma} — {m.ten} ({m.donVi})
                  </option>
                ))}
              </SelectInput>
              <TextInput label={`Số lượng ${i + 1}`} inputMode="decimal" value={d.soLuong} onChange={(e) => setLine(i, { soLuong: e.target.value })} />
              <DateInput label={`Ngày cần ${i + 1}`} value={d.ngayCan} onChange={(e) => setLine(i, { ngayCan: e.target.value })} />
              <RequisitionLineLinks index={i} line={d} onChange={(change) => setLine(i, change)} wbs={wbs.data ?? []} boq={boq} />
            </div>
          ))}
          <Button variant="phu" onClick={() => set({ dong: [...form.dong, { vatTuId: '', soLuong: '', ngayCan: '' }] })}>
            Thêm dòng vật tư
          </Button>
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              const payload = { ...toRequisitionPayload(form), khoaDongBo: syncKey };
              const hold = () => {
                const ownerId = rememberedOwner();
                if (!ownerId) throw new Error('Mất mạng và chưa biết người đăng nhập nên chưa lưu đề xuất trong máy được.');
                fieldQueue.enqueue({
                  khoaDongBo: syncKey,
                  loai: 'DE_XUAT_VAT_TU',
                  nguoiLapId: ownerId,
                  duAnId: projectId,
                  duongDan: `/du-an/${projectId}/de-xuat-vat-tu`,
                  tieuDe: `Đề xuất ngày ${form.ngay}`,
                  noiDung: payload,
                });
                setQueuedNote('Đã lưu đề xuất trong máy. Thanh đồng bộ sẽ gửi khi có mạng.');
                return { trongMay: true as const };
              };
              if (typeof navigator !== 'undefined' && navigator.onLine === false) return hold();
              try {
                return await api.post<{ id: string }>(`/du-an/${projectId}/de-xuat-vat-tu`, payload);
              } catch (error) {
                if (!isNetworkError(error)) throw error;
                return hold();
              }
            }}
            onDone={(created) => {
              if (created && typeof created === 'object' && 'trongMay' in created) return;
              const id = (created as { id: string }).id;
              onCreated?.(id);
              goTo(`du-an/${projectId}/kho/de-xuat/${id}`);
            }}
          >
            Lưu nháp đề xuất
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function RequisitionDetail({ id, projectId, onChange }: { id: string; projectId: string; onChange: () => void }) {
  const detail = useLoad(() => api.get<Requisition>(`/de-xuat-vat-tu/${id}`), [id]);
  const canCreate = usePermission('VAT_TU_DE_XUAT', projectId);
  const canApprove = usePermission('VAT_TU_DE_XUAT_DUYET', projectId);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(r) => (
        <Card
          title={`Đề xuất ${r.so} — ngày ${formatDate(r.ngay)}`}
          actions={
            <>
              {flow(r.trangThai)} <a href={href(`du-an/${projectId}/kho/de-xuat`)}>Đóng</a>
            </>
          }
        >
          {r.vuotNhuCau && (
            <Notice passive tone="cho" title="Đề xuất vượt nhu cầu theo định mức">
              <ul className="ui-ds-gon">
                {r.dong.filter((d) => d.dinhMuc?.vuot).map((d) => (
                  <li key={d.id}>{d.dinhMuc!.noiDung}</li>
                ))}
              </ul>
              <p>{r.giaiTrinh ? `Giải trình: ${r.giaiTrinh}` : 'Chưa có giải trình: phải ghi giải trình rồi mới gửi duyệt được.'}</p>
            </Notice>
          )}
          {r.ghiChuQuyetDinh && <p className="ui-chu-phu">Ý kiến người duyệt: {r.ghiChuQuyetDinh}</p>}
          <Table aria-label={`Vật tư của đề xuất ${r.so}`}>
            <thead>
              <tr>
                <th>Vật tư</th>
                <th>Đơn vị</th>
                <th className="num">Đề xuất</th>
                <th className="num">Được duyệt</th>
                <th>Ngày cần</th>
                <th className="num">Đã đặt mua</th>
                <th className="num">Đã nhận</th>
              </tr>
            </thead>
            <tbody>
              {r.dong.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.tenVatTu}
                    {/* AI-4c (docs/75 mục AI-4): giá tham khảo trung vị các lần mua, chỉ để tham khảo. */}
                    <ReferencePriceNote price={d.giaThamKhao} />
                  </td>
                  <td>{d.donVi}</td>
                  <td className="num">{formatQuantity(d.soLuong)}</td>
                  <td className="num">{formatQuantity(d.soLuongDuyet)}</td>
                  <td>{formatDate(d.ngayCan)}</td>
                  <td className="num">{formatQuantity(d.daDatMua)}</td>
                  <td className="num">{formatQuantity(d.daNhan)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="ui-thanh">
            {r.trangThai === 'NHAP' && canCreate && (
              <ActionButton action={() => api.post(`/de-xuat-vat-tu/${r.id}/gui`)} onDone={done}>
                Gửi duyệt
              </ActionButton>
            )}
            {r.trangThai === 'CHO_DUYET' && canApprove && (
              <>
                {/* M32-2: cấp song song thì duyệt (đủ số lượng) / từ chối qua hộp duyệt theo nhánh. */}
                <BranchDecisionGate loai="DE_XUAT_VAT_TU" chungTuId={r.id} send={(d, extra, yKien) => (d === 'DUYET' ? api.post(`/de-xuat-vat-tu/${r.id}/duyet`, { ghiChu: yKien || null, ...extra }) : api.post(`/de-xuat-vat-tu/${r.id}/tu-choi`, { lyDo: yKien, ...extra }))} onDone={done}>
                  <ActionButton action={() => api.post(`/de-xuat-vat-tu/${r.id}/duyet`, {})} onDone={done} confirm="Duyệt đủ số lượng đề xuất?">
                    Duyệt
                  </ActionButton>
                </BranchDecisionGate>
                <ActionButton variant="nguy-hiem" action={async () => api.post(`/de-xuat-vat-tu/${r.id}/tu-choi`, { lyDo: askReason('Lý do từ chối đề xuất:') })} onDone={done}>
                  Từ chối
                </ActionButton>
              </>
            )}
            {(r.trangThai === 'NHAP' || r.trangThai === 'CHO_DUYET' || r.trangThai === 'TU_CHOI') && canCreate && (
              <ActionButton variant="phu" action={async () => api.post(`/de-xuat-vat-tu/${r.id}/huy`, { lyDo: askReason('Lý do hủy đề xuất:') })} onDone={done}>
                Hủy đề xuất
              </ActionButton>
            )}
          </div>
          <p className="ui-chu-phu ui-chu-nho">Người lập không tự duyệt đề xuất của mình.</p>
          {/* M14-3b (docs/51 mục M14.6 màn hình 4): khung Luồng duyệt dùng chung. */}
          <ApprovalFlow key={r.trangThai} loai="DE_XUAT_VAT_TU" chungTuId={r.id} />
          {r.trangThai === 'CHO_DUYET' && canApprove && <RequisitionApproveForm r={r} onDone={done} />}
          {(r.trangThai === 'NHAP' || r.trangThai === 'TU_CHOI') && canCreate && <RequisitionEditForm projectId={projectId} key={`${r.trangThai}-${r.dong.map((d) => d.id).join()}`} r={r} onDone={done} />}
        </Card>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- Định mức – đã dùng – còn được dùng

export function NormsTab({ projectId, contractId }: { projectId: string; contractId: string | null }) {
  const contracts = useLoad(() => api.get<{ id: string; number: string; direction: string }[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const selected = contracts.data?.find((c) => c.id === contractId) ?? contracts.data?.[0] ?? null;
  return (
    <Status state={contracts}>
      {(list) =>
        !selected ? (
          <EmptyState title="Dự án chưa có hợp đồng." hint="Định mức vật tư ghi theo dòng BOQ của hợp đồng." />
        ) : (
          <>
            <div className="ui-thanh ui-thanh-khung">
              <Field label="Hợp đồng">
                <select value={selected.id} onChange={(e) => goTo(`du-an/${projectId}/kho/dinh-muc/${e.target.value}`)}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <NormComparisonView key={selected.id} projectId={projectId} contractId={selected.id} />
          </>
        )
      }
    </Status>
  );
}

function NormComparisonView({ projectId, contractId }: { projectId: string; contractId: string }) {
  const data = useLoad(() => api.get<NormComparison>(`/hop-dong/${contractId}/dinh-muc/doi-chieu`), [contractId]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canEditNorms = me.data ? canDo(me.data, 'KHO_DINH_MUC_SUA', projectId) : false;
  const canEditSetting = me.data ? canDo(me.data, 'KHO_VUOT_DINH_MUC_DUYET', projectId) : false;
  type Row = NormComparison['dong'][number];
  type Total = NormComparison['theoVatTu'][number];
  const columns: Column<Row>[] = [
    { key: 'dong', header: 'Dòng BOQ', wide: true, render: (r) => `${r.maDong ? `${r.maDong} — ` : ''}${r.noiDung}` },
    { key: 'vat-tu', header: 'Vật tư', render: (r) => `${r.tenVatTu} (${r.donVi})` },
    { key: 'dinh-muc', header: 'Định mức', numeric: true, render: (r) => (r.coDinhMuc ? r.dinhMuc!.replace('.', ',') : <span className="ui-chu-phu">chưa có</span>) },
    { key: 'nhu-cau', header: 'Nhu cầu', numeric: true, render: (r) => formatQuantity(r.nhuCau) },
    { key: 'duoc-phep', header: 'Được phép dùng', numeric: true, render: (r) => formatQuantity(r.duocPhep) },
    { key: 'da-xuat', header: 'Đã xuất', numeric: true, render: (r) => formatQuantity(r.daXuat) },
    { key: 'con', header: 'Còn được dùng', numeric: true, render: (r) => (r.coDinhMuc ? formatQuantity(r.conDuocDung) : '—') },
    { key: 'ty-le', header: 'Đã dùng', numeric: true, render: (r) => formatRateBp(r.tyLePhanVan) },
    { key: 'muc', header: 'Mức', render: (r) => (r.coDinhMuc ? <StatusBadge tone={normTone(r.mucVuot)}>{NORM_LEVEL_LABELS[r.mucVuot] ?? '—'}</StatusBadge> : <span className="ui-chu-phu">không đối chiếu</span>) },
    { key: 'de-xuat', header: 'Đã đề xuất', numeric: true, render: (r) => formatQuantity(r.daDeXuat) },
  ];
  const totals: Column<Total>[] = [
    { key: 'ma', header: 'Mã vật tư', render: (r) => r.maVatTu },
    { key: 'ten', header: 'Tên vật tư', wide: true, render: (r) => `${r.tenVatTu} (${r.donVi})` },
    { key: 'nhu-cau', header: 'Nhu cầu cả hợp đồng', numeric: true, render: (r) => formatQuantity(r.nhuCau) },
    { key: 'duoc-phep', header: 'Được phép dùng', numeric: true, render: (r) => formatQuantity(r.duocPhep) },
    { key: 'da-xuat', header: 'Đã xuất', numeric: true, render: (r) => formatQuantity(r.daXuat) },
    { key: 'ton', header: 'Tồn kho dự án', numeric: true, render: (r) => formatQuantity(r.tonKhoDuAn) },
  ];
  return (
    <Status state={data}>
      {(d) => {
        const over = d.dong.filter((r) => r.mucVuot > 0);
        return (
          <>
            <KpiRow>
              <Kpi label="Cặp dòng BOQ – vật tư có định mức" value={d.dong.filter((r) => r.coDinhMuc).length} icon={<Scale />} />
              <Kpi label="Đang vượt định mức" value={over.length} tone={over.length ? 'loi' : 'dat'} note={`trong đó ${over.filter((r) => r.mucVuot === 2).length} vượt ngưỡng cần duyệt`} icon={<TriangleAlert />} />
              <Kpi label="Ngưỡng cảnh báo, cần duyệt" value={`${formatRateBp(d.cauHinh.mucCanhBaoPhanVan)} · ${formatRateBp(d.cauHinh.mucCanDuyetPhanVan)}`} tone="nhap" note={d.cauHinh.laMacDinh ? 'giá trị mặc định, sửa được theo dự án' : 'cấu hình riêng của dự án'} />
            </KpiRow>
            <p className="ui-chu-phu ui-chu-nho">Số liệu tại ngày {formatDate(d.ngay)}. "Được phép dùng" tính theo khối lượng nhật ký đã xác nhận (hoặc khối lượng hợp đồng, tùy cấu hình dự án).</p>
            <DataTable
              caption="Định mức, đã dùng, còn được dùng theo dòng BOQ"
              columns={columns}
              rows={d.dong}
              rowKey={(r) => `${r.dongBoqKey}:${r.vatTuId}`}
              rowTone={(r) => (r.mucVuot === 2 ? 'loi' : r.mucVuot === 1 ? 'cho' : undefined)}
              empty={{ title: 'Hợp đồng chưa có định mức vật tư.', hint: 'Nhập định mức theo dòng BOQ (nhập tay hoặc từ tệp Excel) để đối chiếu khi xuất kho.' }}
            />
            {d.theoVatTu.length > 0 && (
              <Card title="Tổng theo vật tư">
                <DataTable caption="Tổng theo vật tư" columns={totals} rows={d.theoVatTu} rowKey={(r) => r.vatTuId} />
              </Card>
            )}
            {canEditNorms && <NormEditor contractId={contractId} onChange={data.reload} />}
            {canEditSetting && <NormSettingForm key={`${d.cauHinh.mucCanhBaoPhanVan}-${d.cauHinh.mucCanDuyetPhanVan}-${d.cauHinh.coSo}`} projectId={projectId} current={d.cauHinh as NormSetting} onDone={data.reload} />}
          </>
        );
      }}
    </Status>
  );
}

// ---------------------------------------------------------------- Đơn mua

export function OrdersTab({ projectId, orderId }: { projectId: string; orderId: string | null }) {
  const list = useLoad(() => api.get<PurchaseOrderHeader[]>(`/du-an/${projectId}/don-mua`), [projectId]);
  const columns: Column<PurchaseOrderHeader>[] = [
    { key: 'so', header: 'Số đơn', render: (o) => <a href={href(`du-an/${projectId}/kho/don-mua/${o.id}`)}>{o.so}</a> },
    { key: 'ngay', header: 'Ngày', render: (o) => formatDate(o.ngay) },
    { key: 'ncc', header: 'Nhà cung cấp', wide: true, render: (o) => o.nhaCungCap },
    { key: 'trang-thai', header: 'Trạng thái', render: (o) => <>{flow(o.trangThai)}{o.coChiaNho && <SplitOrderBadge />}</> },
    { key: 'tong', header: 'Tổng sau thuế (đồng)', numeric: true, render: (o) => formatMoney(o.tong) },
    { key: 'giao', header: 'Giao dự kiến', render: (o) => formatDate(o.ngayGiaoDuKien) },
  ];
  const canCreate = usePermission('DON_MUA_LAP', projectId);
  return (
    <>
      {orderId && <OrderDetail key={orderId} id={orderId} projectId={projectId} onChange={list.reload} />}
      {canCreate && !orderId && <OrderCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Đơn mua của công trình"
            columns={columns}
            rows={rows}
            rowKey={(o) => o.id}
            rowTone={(o) => (o.trangThai === 'CHO_DUYET' ? 'cho' : undefined)}
            empty={{ title: 'Chưa có đơn mua nào.', hint: 'Phòng vật tư lập đơn mua theo các dòng đề xuất đã duyệt.' }}
          />
        )}
      </Status>
      {!orderId && <PurchasingConfigCard />}
      {!orderId && <PriceAnomalyConfigCard />}
    </>
  );
}

function OrderDetail({ id, projectId, onChange }: { id: string; projectId: string; onChange: () => void }) {
  const detail = useLoad(() => api.get<PurchaseOrder>(`/don-mua/${id}`), [id]);
  const canEdit = usePermission('DON_MUA_LAP', projectId);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(o) => (
        <Card
          title={`Đơn mua ${o.so} — ${o.nhaCungCap}`}
          actions={
            <>
              {flow(o.trangThai)} <a href={href(`du-an/${projectId}/kho/don-mua`)}>Đóng</a>
            </>
          }
        >
          <KpiRow>
            <Kpi label="Trước thuế" value={dong(o.tongTruocThue)} />
            <Kpi label={`Thuế GTGT ${o.thueSuatPhanVan === null ? '' : formatRateBp(o.thueSuatPhanVan)}`} value={dong(o.tienThue)} tone="nhap" />
            <Kpi label="Tổng sau thuế" value={dong(o.tong)} tone="tin" note={`Bậc duyệt: ${o.bacDuyet.vaiTro.map((r) => ROLE_LABELS[r] ?? r).join(', ')}`} />
          </KpiRow>
          <Table aria-label={`Vật tư của đơn mua ${o.so}`}>
            <thead>
              <tr>
                <th>Vật tư</th>
                <th>Đơn vị</th>
                <th className="num">Số lượng</th>
                <th className="num">Đơn giá (đồng)</th>
                <th className="num">Thành tiền (đồng)</th>
                <th className="num">Đã nhận</th>
                <th className="num">Còn nhận</th>
                <th>Theo đề xuất</th>
              </tr>
            </thead>
            <tbody>
              {o.dong.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.tenVatTu}
                    {d.goiYGia && <div className="ui-chu-phu ui-chu-nho">{d.goiYGia.noiDung}</div>}
                    {/* AI-4 (docs/75): cờ đơn giá bất thường, chỉ cảnh báo. */}
                    <PriceFlagNote orderId={o.id} lineId={d.id} flag={d.canhBaoGia ?? null} canAccept={o.trangThai === 'CHO_DUYET'} onDone={done} />
                  </td>
                  <td>{d.donVi}</td>
                  <td className="num">{formatQuantity(d.soLuong)}</td>
                  <td className="num">{formatMoney(d.donGia)}</td>
                  <td className="num">{formatMoney(d.thanhTien)}</td>
                  <td className="num">{formatQuantity(d.daNhan)}</td>
                  <td className="num">{formatQuantity(d.conNhan)}</td>
                  <td>{d.soDeXuat ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {o.dieuKhoanThanhToan && <p className="ui-chu-phu">Điều khoản thanh toán: {o.dieuKhoanThanhToan}</p>}
          {o.ghiChuQuyetDinh && <p className="ui-chu-phu">Ý kiến người duyệt: {o.ghiChuQuyetDinh}</p>}
          {o.phieuNhap.length > 0 && (
            <p>
              Phiếu nhập:{' '}
              {o.phieuNhap.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ', '}
                  <a href={href(`phieu-kho/${p.id}`)}>{p.soPhieu}</a>
                </span>
              ))}
            </p>
          )}
          {/* GY-0041b: đặt ngay trên nút duyệt để người duyệt thấy trước khi bấm. */}
          <SplitOrderNotice projectId={projectId} warning={o.canhBaoChiaNho ?? null} />
          <div className="ui-thanh">
            {o.trangThai === 'NHAP' && canEdit && (
              <ActionButton action={() => api.post(`/don-mua/${o.id}/trinh`)} onDone={done}>
                Trình duyệt
              </ActionButton>
            )}
            {o.trangThai === 'CHO_DUYET' && (
              <>
                <BranchDecisionGate loai="DON_MUA" chungTuId={o.id} send={(d, extra, yKien) => (d === 'DUYET' ? api.post(`/don-mua/${o.id}/duyet`, { ghiChu: yKien || null, ...extra }) : api.post(`/don-mua/${o.id}/tra-lai`, { lyDo: yKien, ...extra }))} onDone={done}>
                  <ActionButton action={() => api.post(`/don-mua/${o.id}/duyet`, {})} onDone={done} confirm={`Duyệt đơn mua ${o.so}?${o.canhBaoChiaNho ? ' Đơn đang có cờ đỏ chia nhỏ.' : ''}`}>
                    Duyệt đơn
                  </ActionButton>
                </BranchDecisionGate>
                <ActionButton variant="phu" action={async () => api.post(`/don-mua/${o.id}/tra-lai`, { lyDo: askReason('Lý do trả lại đơn mua:') })} onDone={done}>
                  Trả lại
                </ActionButton>
              </>
            )}
            {o.trangThai === 'DA_DUYET' && canEdit && (
              <ActionButton variant="phu" action={async () => api.post(`/don-mua/${o.id}/dong`, { lyDo: askReason('Lý do đóng đơn (phần chưa nhận trả về đề xuất):') })} onDone={done}>
                Đóng đơn
              </ActionButton>
            )}
          </div>
          <p className="ui-chu-phu ui-chu-nho">Duyệt theo hạn mức: chỉ người thuộc bậc duyệt của giá trị đơn duyệt được, người lập không tự duyệt (máy chủ kiểm tra).</p>
          <ApprovalFlow key={o.trangThai} loai="DON_MUA" chungTuId={o.id} />
          {o.trangThai === 'NHAP' && canEdit && <OrderEditForm key={`${o.tong}-${o.dong.map((d) => d.id).join()}`} order={o} onDone={done} />}
        </Card>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- Đối chiếu ba chiều (hóa đơn nhà cung cấp)

export function SupplierInvoicesTab({ projectId, invoiceId }: { projectId: string; invoiceId: string | null }) {
  const list = useLoad(() => api.get<SupplierInvoiceHeader[]>(`/du-an/${projectId}/hoa-don-nha-cung-cap`), [projectId]);
  const columns: Column<SupplierInvoiceHeader>[] = [
    { key: 'so', header: 'Hóa đơn', render: (i) => <a href={href(`du-an/${projectId}/kho/hoa-don/${i.id}`)}>{`${i.kyHieu} số ${i.so}`}</a> },
    { key: 'ngay', header: 'Ngày', render: (i) => formatDate(i.ngay) },
    { key: 'ncc', header: 'Nhà cung cấp', wide: true, render: (i) => i.nhaCungCap },
    { key: 'don', header: 'Đơn mua', render: (i) => i.soDonMua },
    { key: 'trang-thai', header: 'Đối chiếu', render: (i) => flow(i.trangThai) },
    { key: 'tong', header: 'Tổng (đồng)', numeric: true, render: (i) => formatMoney(i.tong) },
    { key: 'con', header: 'Còn phải trả (đồng)', numeric: true, render: (i) => formatMoney(i.conPhaiTra) },
    { key: 'han', header: 'Hạn thanh toán', render: (i) => formatDate(i.hanThanhToan) },
  ];
  const canCreate = usePermission('CONG_NO_NCC_SUA', projectId);
  return (
    <>
      {invoiceId && <SupplierInvoiceDetail key={invoiceId} id={invoiceId} projectId={projectId} onChange={list.reload} />}
      {canCreate && !invoiceId && <SupplierInvoiceCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => {
          const held = rows.filter((i) => i.trangThai === 'GIU_LAI');
          const waiting = rows.filter((i) => i.trangThai === 'CHO_DUYET');
          return (
            <>
              <KpiRow>
                <Kpi label="Hóa đơn bị giữ lại" value={held.length} tone={held.length ? 'loi' : 'dat'} note="lệch đơn mua hoặc phiếu nhập" icon={<TriangleAlert />} />
                <Kpi label="Khớp, chờ duyệt trả" value={waiting.length} tone={waiting.length ? 'cho' : 'nhap'} icon={<ClipboardList />} />
                <Kpi label="Đã được duyệt trả" value={rows.filter((i) => i.trangThai === 'DA_DUYET').length} tone="dat" icon={<PackageCheck />} />
              </KpiRow>
              <Notice passive>
                Hóa đơn chỉ được duyệt trả khi số lượng và đơn giá khớp với đơn mua và phiếu nhập kho. Hóa đơn lệch bị giữ lại: chờ hàng về đủ rồi đối chiếu lại, hoặc hủy và nhập lại hóa đơn đúng.
              </Notice>
              <DataTable
                caption="Hóa đơn nhà cung cấp và kết quả đối chiếu ba chiều"
                columns={columns}
                rows={rows}
                rowKey={(i) => i.id}
                rowTone={(i) => (i.trangThai === 'GIU_LAI' ? 'loi' : i.trangThai === 'CHO_DUYET' ? 'cho' : undefined)}
                empty={{ title: 'Chưa có hóa đơn nhà cung cấp nào.', hint: 'Kế toán nhập hóa đơn theo đơn mua; phần mềm tự đối chiếu với đơn mua và phiếu nhập.' }}
              />
            </>
          );
        }}
      </Status>
    </>
  );
}

/** `single`: người chỉ được xem đúng hóa đơn đang chờ mình duyệt; duyệt xong thì rời trang (hết lượt là hết quyền xem). */
function SupplierInvoiceDetail({ id, projectId, onChange, single = false }: { id: string; projectId: string; onChange: () => void; single?: boolean }) {
  const detail = useLoad(() => api.get<SupplierInvoice>(`/hoa-don-nha-cung-cap/${id}`), [id]);
  const canEdit = usePermission('CONG_NO_NCC_SUA', projectId);
  const canApprove = usePermission('HOA_DON_NCC_DUYET_TRA', projectId);
  const done = () => {
    if (!single) detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(i) => {
        const open = i.trangThai === 'GIU_LAI' || i.trangThai === 'CHO_DUYET';
        const lines = new Map(i.dong.map((d) => [d.id, d]));
        return (
          <Card
            title={`Hóa đơn ${i.kyHieu} số ${i.so} — ${i.nhaCungCap}`}
            tone={i.trangThai === 'GIU_LAI' ? 'loi' : undefined}
            actions={
              <>
                {flow(i.trangThai)} <AccountingStatusBadge source="HOA_DON_NCC" id={i.id} /> <a href={href(single ? 'cho-toi-duyet' : `du-an/${projectId}/kho/hoa-don`)}>Đóng</a>
              </>
            }
          >
            <KpiRow>
              <Kpi label="Tổng hóa đơn" value={dong(i.tong)} note={`trước thuế ${formatMoney(i.truocThue)} đ, thuế ${formatMoney(i.tienThue)} đ`} icon={<ReceiptText />} />
              <Kpi label="Đã trả" value={dong(i.daTra)} tone="dat" />
              <Kpi label="Còn phải trả" value={dong(i.conPhaiTra)} tone={i.conPhaiTra === '0' ? 'nhap' : 'cho'} note={i.hanThanhToan ? `hạn ${formatDate(i.hanThanhToan)}` : 'chưa có hạn thanh toán'} />
            </KpiRow>
            <p>
              Theo đơn mua <a href={href(`du-an/${projectId}/kho/don-mua/${i.donMuaId}`)}>{i.soDonMua}</a>, ngày hóa đơn {formatDate(i.ngay)}.
            </p>
            {i.canhBao.map((w) => (
              <Notice key={w} passive tone="cho">
                {w}
              </Notice>
            ))}
            {i.lyDoHuy && <p className="ui-chu-phu">Lý do hủy: {i.lyDoHuy}</p>}
            {i.doiChieu && (
              <>
                <Table aria-label="Đối chiếu ba chiều: hóa đơn, đơn mua, phiếu nhập">
                  <thead>
                    <tr>
                      <th>Vật tư</th>
                      <th className="num">Hóa đơn</th>
                      <th className="num">Lũy kế hóa đơn</th>
                      <th className="num">Đã nhập kho</th>
                      <th className="num">Đặt mua</th>
                      <th className="num">Giá hóa đơn</th>
                      <th className="num">Giá đơn mua</th>
                      <th>Kết quả</th>
                    </tr>
                  </thead>
                  <tbody>
                    {i.doiChieu.dong.map((m) => (
                      <tr key={m.dongId} className={m.khop ? undefined : 'ui-dong-loi'}>
                        <td>{lines.get(m.dongId)?.tenVatTu ?? '—'}</td>
                        <td className="num">{formatQuantity(m.soLuongHoaDon)}</td>
                        <td className="num">{formatQuantity(m.luyKeHoaDon)}</td>
                        <td className="num">{formatQuantity(m.soLuongDaNhap)}</td>
                        <td className="num">{formatQuantity(m.soLuongDat)}</td>
                        <td className="num">{formatMoney(m.donGiaHoaDon)}</td>
                        <td className="num">{formatMoney(m.donGiaDonMua)}</td>
                        <td>{m.khop ? <StatusBadge tone="dat">Khớp</StatusBadge> : m.lech.map((x) => <div key={x.ma}>{x.noiDung}</div>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                <p className="ui-chu-phu ui-chu-nho">
                  Dung sai đang áp dụng: số lượng {formatRateBp(i.doiChieu.dungSai.soLuongPhanVan)}, đơn giá {formatRateBp(i.doiChieu.dungSai.giaPhanVan)} (cấu hình chung, quản trị sửa).
                </p>
              </>
            )}
            <div className="ui-thanh">
              {open && canEdit && (
                <ActionButton variant="phu" action={() => api.post(`/hoa-don-nha-cung-cap/${i.id}/doi-chieu-lai`)} onDone={done}>
                  Đối chiếu lại
                </ActionButton>
              )}
              {i.trangThai === 'CHO_DUYET' && (i.choToiDuyet ?? canApprove) && (
                <BranchDecisionGate loai="HOA_DON_NCC_TRA" chungTuId={i.id} canReturn={false} send={(_d, extra) => api.post(`/hoa-don-nha-cung-cap/${i.id}/duyet-tra`, extra)} onDone={done}>
                  <ActionButton action={() => api.post(`/hoa-don-nha-cung-cap/${i.id}/duyet-tra`)} onDone={done} confirm={`Duyệt trả hóa đơn số ${i.so}?`}>
                    Duyệt trả
                  </ActionButton>
                </BranchDecisionGate>
              )}
              {i.trangThai !== 'HUY' && canEdit && (
                <ActionButton variant="nguy-hiem" action={async () => api.post(`/hoa-don-nha-cung-cap/${i.id}/huy`, { lyDo: askReason('Lý do hủy hóa đơn:') })} onDone={done}>
                  Hủy hóa đơn
                </ActionButton>
              )}
            </div>
            <ApprovalFlow key={i.trangThai} loai="HOA_DON_NCC_TRA" chungTuId={i.id} title="Luồng duyệt trả" />
            {!single && <InvoiceAttachments invoiceId={i.id} canEdit={canEdit && i.trangThai !== 'HUY'} />}
          </Card>
        );
      }}
    </Status>
  );
}

// ---------------------------------------------------------------- Công nợ nhà cung cấp

export function SupplierDebtTab({ projectId }: { projectId: string }) {
  const report = useLoad(() => api.get<SupplierDebtReport>(`/du-an/${projectId}/cong-no-nha-cung-cap`), [projectId]);
  const columns: Column<SupplierDebtRow>[] = [
    { key: 'ncc', header: 'Nhà cung cấp', wide: true, render: (r) => r.nhaCungCap ?? '—' },
    { key: 'don', header: 'Giá trị đơn mua', numeric: true, render: (r) => formatMoney(r.giaTriDonMua) },
    { key: 'nhap', header: 'Hàng đã nhập', numeric: true, render: (r) => formatMoney(r.hangDaNhap) },
    { key: 'chua-hd', header: 'Hàng về chưa có hóa đơn', numeric: true, render: (r) => formatMoney(r.hangVeChuaHoaDon) },
    { key: 'giu', header: 'Hóa đơn bị giữ', numeric: true, render: (r) => formatMoney(r.hoaDonGiuLai) },
    { key: 'duyet', header: 'Được duyệt trả', numeric: true, render: (r) => formatMoney(r.hoaDonDuocDuyetTra) },
    { key: 'chi', header: 'Đã chi', numeric: true, render: (r) => formatMoney(r.daChi) },
    { key: 'tra-truoc', header: 'Trả trước', numeric: true, render: (r) => formatMoney(r.traTruoc) },
    { key: 'con', header: 'Còn phải trả', numeric: true, render: (r) => <strong>{formatMoney(r.conPhaiTra)}</strong> },
  ];
  return (
    <Status state={report}>
      {(d) => {
        const aging = Object.entries(d.tong.tuoiNo);
        const overdue = aging.filter(([group]) => group !== 'CHUA_CO_HAN' && group !== 'CHUA_DEN_HAN').reduce((sum, [, value]) => sum + BigInt(value), 0n);
        return (
          <>
            <KpiRow>
              <Kpi label="Còn phải trả nhà cung cấp" value={dong(d.tong.conPhaiTra)} tone={d.tong.conPhaiTra === '0' ? 'dat' : 'cho'} note="chỉ tính hóa đơn đã được duyệt trả" icon={<HandCoins />} />
              <Kpi label="Trong đó đã quá hạn" value={dong(overdue.toString())} tone={overdue > 0n ? 'loi' : 'dat'} icon={<TriangleAlert />} />
              <Kpi label="Tiền trả trước" value={dong(d.tong.traTruoc)} tone="tin" note="đã chi, chưa gắn hóa đơn" />
              <Kpi label="Hàng về chưa có hóa đơn" value={dong(d.tong.hangVeChuaHoaDon)} tone="nhap" note="theo giá đơn mua, chưa thuế" icon={<PackageCheck />} />
            </KpiRow>
            <DataTable
              caption="Công nợ theo nhà cung cấp (đồng)"
              columns={columns}
              rows={d.nhaCungCap}
              rowKey={(r) => r.nhaCungCapId ?? ''}
              empty={{ title: 'Chưa có công nợ nhà cung cấp.', hint: 'Công nợ phát sinh khi có đơn mua đã duyệt, hàng nhập kho và hóa đơn nhà cung cấp.' }}
            />
            <Card title="Tuổi nợ (theo hạn thanh toán của hóa đơn được duyệt trả)">
              <Table aria-label="Tuổi nợ nhà cung cấp">
                <thead>
                  <tr>
                    <th>Nhóm</th>
                    <th className="num">Còn phải trả (đồng)</th>
                  </tr>
                </thead>
                <tbody>
                  {aging.map(([group, value]) => (
                    <tr key={group}>
                      <td>{supplierAgingLabel(group)}</td>
                      <td className="num">{formatMoney(value)}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <p className="ui-chu-phu ui-chu-nho">Số liệu tại ngày {formatDate(d.ngayXet)}. Hóa đơn đang bị giữ hoặc chờ duyệt chưa tính là nợ phải trả.</p>
            </Card>
            <SupplierPayments projectId={projectId} onChange={report.reload} />
            <CompanySupplierDebt />
          </>
        );
      }}
    </Status>
  );
}

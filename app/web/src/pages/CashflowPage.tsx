// M5-3 (docs/44 mục 5): màn hình dòng tiền của dự án — bảng ba mốc theo hợp đồng (đã nghiệm thu, đã xuất hóa đơn, đã thu tiền),
// sổ hóa đơn và nghĩa vụ lập hóa đơn (PL-10, chỉ cảnh báo), sổ thu chi và phân bổ, công nợ và tuổi nợ, phân bổ thu hộ liên danh,
// dự báo dòng tiền 90 ngày theo hạn thanh toán.
// Giao diện KHÔNG tự tính tiền: thuế, công nợ, tuổi nợ, phần của 368 đều là số máy chủ trả về. Quyền do máy chủ quyết định
// (chỉ huy trưởng không xem được công nợ: máy chủ từ chối, màn hình hiện đúng thông báo của máy chủ).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { CalendarClock, ClipboardCheck, HandCoins, Landmark, ReceiptText, Scale, TriangleAlert, Wallet } from 'lucide-react';
import { useState } from 'react';
import { AccountingStatusLabel, useAccountingStatuses } from '../accounting/AccountingStatus';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad, usePermission, type Loaded } from '../components/common';
import { Breadcrumb, Card, Collapsible, DataTable, DateInput, EmptyState, Field, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import {
  agingLabel,
  agingTone,
  CASHFLOW_TABS,
  DUE_SOURCE_LABELS,
  EMPTY_CASH_FORM,
  EMPTY_INVOICE_FORM,
  INVOICE_KIND_LABELS,
  mergeAllocation,
  OBLIGATION_LABELS,
  openingTarget,
  OBLIGATION_TONE,
  RECORD_STATE_LABELS,
  RECORD_STATE_TONE,
  toCashPayload,
  toInvoicePayload,
  type AgingRow,
  type CashEntry,
  type CashflowTab,
  type Debt,
  type DebtItem,
  type Forecast,
  type ImportPreview,
  type Invoice,
  type JvOverview,
  type Obligation,
  type Summary,
} from '../cashflow/model';
import { formatDate, formatMoney, formatRateBp, label } from '../format';
import { STATUS_TONE, type PeriodStatus } from '../payments/model';
import { href } from '../router';
import { goTo } from './CreateForms';

/** Issue #53: đoạn cuối địa chỉ dong-tien/<thẻ>/<…> là "thu" / "chi" thì chọn hợp đồng theo chiều tiền (không phải mã hợp đồng). */
export function cashDirectionOf(segment: string | null): 'NHAN_THAU' | 'GIAO_THAU' | null {
  return segment === 'thu' ? 'NHAN_THAU' : segment === 'chi' ? 'GIAO_THAU' : null;
}

interface ContractOption {
  id: string;
  number: string;
  direction: 'NHAN_THAU' | 'GIAO_THAU';
}

const dong = (value: string | null | undefined) => (value === null || value === undefined ? '—' : `${formatMoney(value)} đ`);
const askReason = (question: string): string => {
  const text = window.prompt(question);
  if (!text?.trim()) throw new Error('Cần ghi lý do.');
  return text.trim();
};

/** Trang dòng tiền của dự án: chọn hợp đồng rồi xem theo thẻ; thẻ "Dự báo" là của cả dự án. */
export function CashflowProjectPage({ projectId, tab, contractId }: { projectId: string; tab: CashflowTab; contractId: string | null }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  // Issue #53 (KT-VT-5): nút làm nhanh "Ghi thu" / "Ghi chi" mở thu-chi/thu | chi — hợp đồng nhận thầu (tiền thu) / giao thầu (tiền chi).
  const wanted = cashDirectionOf(contractId);
  const selected = (wanted ? contracts.data?.find((c) => c.direction === wanted) : contracts.data?.find((c) => c.id === contractId)) ?? contracts.data?.[0] ?? null;
  const missingDirection = wanted !== null && contracts.data !== undefined && contracts.data !== null && !contracts.data.some((c) => c.direction === wanted);
  const path = (nextTab: string, contract = selected?.id) => `du-an/${projectId}/dong-tien/${nextTab}${contract ? `/${contract}` : ''}`;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Dòng tiền' }]} />
      <PageHeader title={`Dòng tiền${project.data ? ` — ${project.data.name}` : ''}`} />
      <Tabs label="Các phần của dòng tiền" active={tab} items={CASHFLOW_TABS.map(([code, text]) => ({ id: code, label: text, href: href(path(code)) }))} />
      {tab === 'du-bao' ? (
        <ForecastTab projectId={projectId} />
      ) : (
        <Status state={contracts}>
          {(list) =>
            !selected ? (
              <EmptyState title="Dự án chưa có hợp đồng." hint="Lập hợp đồng trước, rồi mới theo dõi hóa đơn, thu chi và công nợ." />
            ) : (
              <>
                <div className="ui-thanh ui-thanh-khung">
                  <Field label="Hợp đồng">
                    <select value={selected.id} onChange={(e) => goTo(path(tab, e.target.value))}>
                      {list.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.number} ({label(c.direction).toLowerCase()})
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {missingDirection && (
                  <Notice tone="cho" passive>
                    {wanted === 'GIAO_THAU' ? 'Dự án chưa có hợp đồng giao thầu nên chưa có khoản chi theo hợp đồng. Đang mở hợp đồng đầu tiên.' : 'Dự án chưa có hợp đồng nhận thầu nên chưa có khoản thu theo hợp đồng. Đang mở hợp đồng đầu tiên.'}
                  </Notice>
                )}
                {tab === 'tong-hop' && <SummaryTab key={selected.id} contract={selected} projectId={projectId} />}
                {tab === 'hoa-don' && <InvoicesTab key={selected.id} contract={selected} projectId={projectId} />}
                {tab === 'thu-chi' && <CashTab key={selected.id} contract={selected} projectId={projectId} />}
                {tab === 'cong-no' && <DebtTab key={selected.id} contract={selected} projectId={projectId} />}
                {tab === 'lien-danh' && <JvTab key={selected.id} contract={selected} projectId={projectId} />}
              </>
            )
          }
        </Status>
      )}
    </section>
  );
}

type TabProps = { contract: ContractOption; projectId: string };

// ---------------------------------------------------------------- Ba mốc

/** Bảng ba mốc của một hợp đồng: đã nghiệm thu – đã xuất hóa đơn – đã thu (chi); từng kỳ còn phải thu (trả) bao nhiêu. */
export function SummaryTab({ contract, projectId }: TabProps) {
  const summary = useLoad(() => api.get<Summary>(`/hop-dong/${contract.id}/dong-tien/tong-hop`), [contract.id]);
  const canEdit = usePermission('DONG_TIEN_SUA', projectId);
  const columns: Column<Summary['kyThanhToan'][number]>[] = [
    { key: 'ky', header: 'Kỳ', render: (p) => <a href={href(`thanh-toan/${p.id}`)}>Kỳ {p.periodNo}</a> },
    { key: 'trang-thai', header: 'Trạng thái', render: (p) => <StatusBadge tone={STATUS_TONE[p.status as PeriodStatus] ?? 'nhap'}>{label(p.status)}</StatusBadge> },
    { key: 'gia-tri', header: 'Giá trị của kỳ (đồng)', numeric: true, render: (p) => (p.giaTri === null ? <span className="ui-chu-phu">chưa trình duyệt</span> : formatMoney(p.giaTri)) },
    { key: 'da-thu', header: 'Đã thu, chi (đồng)', numeric: true, render: (p) => formatMoney(p.daThuChi) },
    { key: 'con-lai', header: 'Còn lại (đồng)', numeric: true, render: (p) => formatMoney(p.conLai) },
  ];
  return (
    <Status state={summary}>
      {(s) => {
        const receive = s.chieu === 'THU';
        return (
          <>
            <KpiRow>
              <Kpi label="Đã nghiệm thu" value={dong(s.daNghiemThu)} note="giá trị các biên bản đã ký, đạt" icon={<ClipboardCheck />} />
              <Kpi label="Đã xuất hóa đơn" value={dong(s.hoaDon.tong)} tone="tin" note={`${s.hoaDon.soHoaDon} hóa đơn còn hiệu lực, gồm thuế ${formatMoney(s.hoaDon.thue)} đ`} icon={<ReceiptText />} />
              <Kpi label={receive ? 'Đã thu tiền' : 'Đã chi tiền'} value={dong(s.thuChi.tong)} tone="dat" note={`${s.thuChi.soLan} lần`} icon={<Wallet />} />
              <Kpi label={receive ? 'Thu trước chưa phân bổ' : 'Chi trước chưa phân bổ'} value={dong(s.thuChi.chuaPhanBo)} tone={s.thuChi.chuaPhanBo === '0' ? 'nhap' : 'cho'} note="tiền đã ghi sổ nhưng chưa gắn hóa đơn, kỳ" icon={<HandCoins />} />
            </KpiRow>
            {s.nghiaVuHoaDon.soChoLap > 0 && (
              <Notice passive tone={s.nghiaVuHoaDon.soQuaHan > 0 ? 'cho' : 'tin'}>
                Còn {s.nghiaVuHoaDon.soChoLap} giá trị nghiệm thu chưa lập hóa đơn ({dong(s.nghiaVuHoaDon.giaTriChoLap)})
                {s.nghiaVuHoaDon.soQuaHan > 0 ? `, trong đó ${s.nghiaVuHoaDon.soQuaHan} đã quá hạn lập` : ''}. Hóa đơn phải lập khi nghiệm thu, không chờ thu tiền (chỉ cảnh báo, quy định chưa đối chiếu bản gốc).{' '}
                <a href={href(`du-an/${projectId}/dong-tien/hoa-don/${contract.id}`)}>Xem nghĩa vụ lập hóa đơn</a>
              </Notice>
            )}
            <DataTable
              caption="Các kỳ thanh toán: giá trị, đã thu chi, còn lại"
              columns={columns}
              rows={s.kyThanhToan}
              rowKey={(p) => p.id}
              empty={{ title: 'Hợp đồng chưa có kỳ thanh toán.', hint: 'Lập kỳ thanh toán ở mục Thanh toán; tiền thu chi sẽ phân bổ vào kỳ hoặc hóa đơn.' }}
            />
            <ExcelCard contract={contract} canEdit={canEdit} reload={summary.reload} />
          </>
        );
      }}
    </Status>
  );
}

/** Xuất, nhập Excel qua lớp kết nối kế toán (mặc định: tệp Excel, không gửi dữ liệu ra ngoài). */
function ExcelCard({ contract, canEdit, reload }: { contract: ContractOption; canEdit: boolean; reload: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const upload = (commit: boolean) => {
    if (!file) throw new Error('Chưa chọn tệp Excel.');
    const form = new FormData();
    form.append('tep', file);
    return api.upload<ImportPreview>(`/hop-dong/${contract.id}/dong-tien/nhap-excel${commit ? '?ghi=1' : ''}`, form);
  };
  return (
    <Card title="Xuất, nhập Excel">
      <p className="ui-chu-phu ui-chu-nho">Phần mềm chưa nối phần mềm kế toán và hóa đơn điện tử: dữ liệu trao đổi bằng tệp Excel, không gửi ra ngoài. Tệp theo bố cục riêng của phần mềm, không phải mẫu sổ nhà nước.</p>
      <div className="ui-thanh">
        <ActionButton variant="phu" action={() => downloadFile(`/hop-dong/${contract.id}/dong-tien/xuat-excel`, `dong-tien-${contract.number}.xlsx`)}>
          Xuất Excel
        </ActionButton>
      </div>
      {canEdit && (
        <Collapsible title="Nhập hóa đơn, thu chi từ Excel">
          <p className="ui-chu-phu ui-chu-nho">Dùng tệp xuất ở trên làm mẫu. Chỉ nhập hóa đơn gốc và lần thu chi (chưa phân bổ); dòng đã có trên sổ được bỏ qua. Có một dòng lỗi thì không ghi dòng nào.</p>
          <div className="ui-luoi-o">
            <Field label="Tệp Excel (.xlsx)">
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                }}
              />
            </Field>
            <ActionButton variant="phu" action={() => upload(false)} onDone={(result) => setPreview(result as ImportPreview)}>
              Đọc thử
            </ActionButton>
          </div>
          {preview && (
            <>
              {preview.loi.map((text) => (
                <Notice passive tone="loi" key={text}>
                  {text}
                </Notice>
              ))}
              <Notice passive tone={preview.daGhi ? 'dat' : 'tin'}>
                {preview.daGhi
                  ? `Đã ghi ${preview.daGhiHoaDon ?? 0} hóa đơn và ${preview.daGhiThuChi ?? 0} lần thu chi từ tệp ${preview.tep}.`
                  : `Tệp ${preview.tep}: ${preview.tom.hoaDonMoi} hóa đơn mới, ${preview.tom.thuChiMoi} lần thu chi mới; bỏ qua ${preview.tom.hoaDonDaCo} hóa đơn và ${preview.tom.thuChiDaCo} lần thu chi đã có trên sổ.`}
              </Notice>
              {(preview.canhBao ?? []).map((text) => (
                <Notice passive tone="cho" key={text}>
                  {text}
                </Notice>
              ))}
              {!preview.daGhi && preview.loi.length === 0 && preview.tom.hoaDonMoi + preview.tom.thuChiMoi > 0 && (
                <ActionButton
                  action={() => upload(true)}
                  onDone={(result) => {
                    setPreview(result as ImportPreview);
                    reload();
                  }}
                >
                  Ghi vào sổ
                </ActionButton>
              )}
            </>
          )}
        </Collapsible>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Hóa đơn

export function InvoicesTab({ contract, projectId }: TabProps) {
  const sale = contract.direction === 'NHAN_THAU';
  const obligations = useLoad(() => (sale ? api.get<Obligation[]>(`/hop-dong/${contract.id}/nghia-vu-hoa-don`) : Promise.resolve<Obligation[]>([])), [contract.id]);
  const invoices = useLoad(() => api.get<Invoice[]>(`/hop-dong/${contract.id}/hoa-don`), [contract.id]);
  const summary = useLoad(() => api.get<Summary>(`/hop-dong/${contract.id}/dong-tien/tong-hop`), [contract.id]);
  const canEdit = usePermission('DONG_TIEN_SUA', projectId);
  const canExempt = usePermission('NGHIA_VU_HOA_DON_MIEN', projectId);
  const reload = () => {
    obligations.reload();
    invoices.reload();
  };
  const numberOf = (id: string | null) => invoices.data?.find((i) => i.id === id)?.number ?? '—';
  // M15-4: nhãn trạng thái kế toán của hóa đơn bán ra (hóa đơn mua vào theo hợp đồng không xuất qua hộp thư đi nên không có nhãn).
  const invoiceAccounting = useAccountingStatuses('HOA_DON', (invoices.data ?? []).map((i) => i.id));

  const obligationColumns: Column<Obligation>[] = [
    { key: 'bien-ban', header: 'Biên bản nghiệm thu', wide: true, render: (o) => (o.bienBan ? <a href={href(`nghiem-thu/${o.bienBan.id}`)}>{`${o.bienBan.so}${o.bienBan.phienBan > 1 ? ` (phiên bản ${o.bienBan.phienBan})` : ''}`}</a> : '—') },
    { key: 'phat-sinh', header: 'Ngày nghiệm thu', render: (o) => formatDate(o.arisenDate) },
    { key: 'gia-tri', header: 'Giá trị nghiệm thu (đồng)', numeric: true, render: (o) => formatMoney(o.amount) },
    { key: 'han', header: 'Hạn lập hóa đơn', render: (o) => (o.dueDate ? formatDate(o.dueDate) : <span className="ui-chu-phu">chưa có quy tắc</span>) },
    {
      key: 'trang-thai',
      header: 'Trạng thái',
      render: (o) => (
        <>
          <StatusBadge tone={o.quaHan ? 'loi' : OBLIGATION_TONE[o.trangThai]}>{o.quaHan ? `Quá hạn ${o.soNgayQuaHan} ngày` : OBLIGATION_LABELS[o.trangThai]}</StatusBadge>
          {o.trangThai === 'MIEN' && o.exemptReason ? <span className="ui-chu-phu ui-chu-nho"> {o.exemptReason}</span> : null}
        </>
      ),
    },
    { key: 'da-lap', header: 'Đã lập hóa đơn (đồng, sau thuế)', numeric: true, render: (o) => (o.soHoaDon ? formatMoney(o.daLapSauThue) : '—') },
    {
      key: 'thao-tac',
      header: '',
      render: (o) =>
        !canExempt ? null : o.trangThai === 'CHO_LAP' ? (
          <ActionButton variant="chu" small action={async () => api.post(`/nghia-vu-hoa-don/${o.id}/mien`, { lyDo: askReason('Lý do miễn lập hóa đơn cho giá trị nghiệm thu này:') })} onDone={reload}>
            Ghi miễn
          </ActionButton>
        ) : o.trangThai === 'MIEN' ? (
          <ActionButton variant="chu" small action={() => api.post(`/nghia-vu-hoa-don/${o.id}/bo-mien`)} onDone={reload}>
            Bỏ miễn
          </ActionButton>
        ) : null,
    },
  ];
  const invoiceColumns: Column<Invoice>[] = [
    { key: 'so', header: 'Ký hiệu – số', render: (i) => <span className="ui-khong-xuong-dong">{`${i.series} – ${i.number}`}</span> },
    { key: 'ngay', header: 'Ngày', render: (i) => formatDate(i.date) },
    { key: 'loai', header: 'Loại', render: (i) => (i.kind === 'GOC' ? INVOICE_KIND_LABELS.GOC : `${INVOICE_KIND_LABELS[i.kind]} của số ${numberOf(i.originalInvoiceId)}`) },
    { key: 'truoc-thue', header: 'Trước thuế (đồng)', numeric: true, render: (i) => formatMoney(i.amountBeforeTax) },
    { key: 'thue', header: 'Thuế (đồng)', numeric: true, render: (i) => `${formatMoney(i.vatAmount)}${i.vatRateBp === null ? '' : ` (${formatRateBp(i.vatRateBp)})`}` },
    { key: 'tong', header: 'Tổng (đồng)', numeric: true, render: (i) => formatMoney(i.totalAmount) },
    { key: 'hieu-luc', header: 'Còn hiệu lực (đồng)', numeric: true, render: (i) => (i.giaTriHieuLuc ? formatMoney(i.giaTriHieuLuc.tong) : '—') },
    { key: 'con-lai', header: sale ? 'Còn phải thu (đồng)' : 'Còn phải trả (đồng)', numeric: true, render: (i) => (i.conLai === undefined ? '—' : formatMoney(i.conLai)) },
    { key: 'trang-thai', header: 'Trạng thái', render: (i) => <StatusBadge tone={RECORD_STATE_TONE[i.trangThai]}>{RECORD_STATE_LABELS[i.trangThai]}</StatusBadge> },
    ...(sale ? [{ key: 'ke-toan', header: 'Kế toán', render: (i: Invoice) => <AccountingStatusLabel status={invoiceAccounting[i.id]} /> }] : []),
    {
      key: 'thao-tac',
      header: '',
      render: (i) =>
        canEdit && i.trangThai === 'HIEU_LUC' ? (
          <ActionButton variant="chu" small action={async () => api.post(`/hoa-don/${i.id}/huy`, { lyDo: askReason(`Lý do hủy hóa đơn số ${i.number} (nhập sai):`) })} onDone={reload}>
            Hủy
          </ActionButton>
        ) : null,
    },
  ];

  return (
    <>
      {sale && (
        <Status state={obligations}>
          {(rows) => (
            <Card title="Nghĩa vụ lập hóa đơn">
              <p className="ui-chu-phu ui-chu-nho">Mỗi biên bản nghiệm thu đã ký, đạt là một nghĩa vụ lập hóa đơn, dù chưa thu tiền. Quá hạn chỉ cảnh báo; hạn lập lấy từ bộ quy tắc pháp lý (chưa đối chiếu bản gốc).</p>
              <DataTable
                caption="Nghĩa vụ lập hóa đơn"
                columns={obligationColumns}
                rows={rows}
                rowKey={(o) => o.id}
                rowTone={(o) => (o.quaHan ? 'loi' : undefined)}
                empty={{ title: 'Chưa có giá trị nghiệm thu nào cần lập hóa đơn.', hint: 'Khi biên bản nghiệm thu được ký đủ, nghĩa vụ lập hóa đơn hiện ở đây.' }}
              />
            </Card>
          )}
        </Status>
      )}
      {!sale && <Notice passive>Hợp đồng giao thầu: hóa đơn do thầu phụ lập, ở đây ghi hóa đơn mua vào.</Notice>}
      {canEdit && invoices.data && <InvoiceCreateForm contract={contract} obligations={obligations.data ?? []} invoices={invoices.data} periods={summary.data?.kyThanhToan ?? []} onDone={reload} />}
      <Status state={invoices}>
        {(rows) => (
          <DataTable
            caption="Sổ hóa đơn"
            columns={invoiceColumns}
            rows={rows}
            rowKey={(i) => i.id}
            empty={{ title: 'Chưa có hóa đơn nào.', hint: sale ? 'Lập hóa đơn cho giá trị đã nghiệm thu ở form phía trên.' : 'Ghi hóa đơn thầu phụ gửi tới ở form phía trên.' }}
          />
        )}
      </Status>
    </>
  );
}

function InvoiceCreateForm({ contract, obligations, invoices, periods, onDone }: { contract: ContractOption; obligations: Obligation[]; invoices: Invoice[]; periods: Summary['kyThanhToan']; onDone: () => void }) {
  const [form, setForm] = useState(EMPTY_INVOICE_FORM);
  const [warnings, setWarnings] = useState<string[]>([]);
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const roots = invoices.filter((i) => i.kind !== 'DIEU_CHINH' && i.trangThai === 'HIEU_LUC');
  const open = obligations.filter((o) => o.trangThai === 'CHO_LAP' || o.trangThai === 'DA_LAP');
  return (
    <Collapsible title={contract.direction === 'NHAN_THAU' ? 'Lập hóa đơn' : 'Ghi hóa đơn mua vào'}>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <SelectInput label="Loại hóa đơn" value={form.loai} onChange={(e) => set({ loai: e.target.value as typeof form.loai })}>
          <option value="GOC">Hóa đơn gốc</option>
          <option value="DIEU_CHINH">Hóa đơn điều chỉnh</option>
          <option value="THAY_THE">Hóa đơn thay thế</option>
        </SelectInput>
        {form.loai !== 'GOC' && (
          <SelectInput label="Hóa đơn gốc" required value={form.hoaDonGocId} onChange={(e) => set({ hoaDonGocId: e.target.value })}>
            <option value="">— chọn hóa đơn —</option>
            {roots.map((i) => (
              <option key={i.id} value={i.id}>{`${i.series} – ${i.number} (${formatMoney(i.giaTriHieuLuc?.tong ?? i.totalAmount)} đ)`}</option>
            ))}
          </SelectInput>
        )}
        <TextInput label="Ký hiệu" required value={form.kyHieu} onChange={(e) => set({ kyHieu: e.target.value })} />
        <TextInput label="Số hóa đơn" required value={form.so} onChange={(e) => set({ so: e.target.value })} />
        <DateInput label="Ngày hóa đơn" required value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
        <TextInput label="Giá trị trước thuế (đồng)" required inputMode="numeric" value={form.truocThue} onChange={(e) => set({ truocThue: e.target.value })} hint={form.loai === 'DIEU_CHINH' ? 'Số âm là điều chỉnh giảm, ví dụ -18.000.000' : 'Số nguyên đồng, ví dụ 181.818.182'} />
        <TextInput label="Thuế suất (%)" inputMode="decimal" value={form.thueSuat} onChange={(e) => set({ thueSuat: e.target.value })} hint="Bỏ trống nếu hóa đơn không ghi thuế suất" />
        <TextInput label="Tiền thuế (đồng)" inputMode="numeric" value={form.thue} onChange={(e) => set({ thue: e.target.value })} hint="Bỏ trống để phần mềm tính theo thuế suất" />
        {form.loai !== 'DIEU_CHINH' && contract.direction === 'NHAN_THAU' && (
          <SelectInput label="Cho giá trị nghiệm thu" value={form.nghiaVuId} onChange={(e) => set({ nghiaVuId: e.target.value })}>
            <option value="">— không gắn —</option>
            {open.map((o) => (
              <option key={o.id} value={o.id}>{`${o.bienBan?.so ?? 'Biên bản'} ngày ${formatDate(o.arisenDate)} (${formatMoney(o.amount)} đ)`}</option>
            ))}
          </SelectInput>
        )}
        {form.loai !== 'DIEU_CHINH' && (
          <SelectInput label="Thuộc kỳ thanh toán" value={form.kyThanhToanId} onChange={(e) => set({ kyThanhToanId: e.target.value })} hint="Gắn kỳ để công nợ không tính trùng">
            <option value="">— không gắn —</option>
            {periods.map((p) => (
              <option key={p.id} value={p.id}>{`Kỳ ${p.periodNo}`}</option>
            ))}
          </SelectInput>
        )}
        <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        <ActionButton
          action={() => api.post<{ canhBao: string[] }>(`/hop-dong/${contract.id}/hoa-don`, toInvoicePayload(form))}
          onDone={(created) => {
            setWarnings((created as { canhBao?: string[] }).canhBao ?? []);
            setForm(EMPTY_INVOICE_FORM);
            onDone();
          }}
        >
          Lưu hóa đơn
        </ActionButton>
      </form>
      {warnings.map((text) => (
        <Notice passive tone="cho" key={text}>
          Đã lưu hóa đơn. {text}
        </Notice>
      ))}
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Thu chi

export function CashTab({ contract, projectId }: TabProps) {
  const receive = contract.direction === 'NHAN_THAU';
  const entries = useLoad(() => api.get<CashEntry[]>(`/hop-dong/${contract.id}/thu-chi`), [contract.id]);
  const invoices = useLoad(() => api.get<Invoice[]>(`/hop-dong/${contract.id}/hoa-don`), [contract.id]);
  const summary = useLoad(() => api.get<Summary>(`/hop-dong/${contract.id}/dong-tien/tong-hop`), [contract.id]);
  const canEdit = usePermission('DONG_TIEN_SUA', projectId);
  const reload = () => {
    entries.reload();
    invoices.reload();
    summary.reload();
  };
  const targets = [
    ...(invoices.data ?? []).filter((i) => i.kind !== 'DIEU_CHINH' && i.trangThai === 'HIEU_LUC').map((i) => ({ value: `hd:${i.id}`, text: `Hóa đơn ${i.series} – ${i.number} (còn ${formatMoney(i.conLai ?? '0')} đ)` })),
    ...(summary.data?.kyThanhToan ?? []).filter((p) => p.giaTri !== null).map((p) => ({ value: `ky:${p.id}`, text: `Kỳ thanh toán ${p.periodNo} (còn ${formatMoney(p.conLai)} đ)` })),
    // M32-16f: nợ trên phiếu giá đầu kỳ (phiếu giá trước khi dùng phần mềm) — chỉ tiền thu sau ngày chốt.
    ...(summary.data?.noDauKy ? [openingTarget(summary.data.noDauKy)] : []),
  ];
  // M15-4: nhãn trạng thái kế toán của từng lần thu, chi.
  const cashAccounting = useAccountingStatuses('THU_CHI', (entries.data ?? []).map((e) => e.id));
  const targetName = (a: CashEntry['allocations'][number]) =>
    a.invoiceId ? `hóa đơn số ${invoices.data?.find((i) => i.id === a.invoiceId)?.number ?? '?'}` : a.paymentPeriodId ? `kỳ ${summary.data?.kyThanhToan.find((p) => p.id === a.paymentPeriodId)?.periodNo ?? '?'}` : 'nợ phiếu giá đầu kỳ';
  const columns: Column<CashEntry>[] = [
    { key: 'ngay', header: 'Ngày', render: (e) => formatDate(e.date) },
    { key: 'chung-tu', header: 'Chứng từ', wide: true, render: (e) => `${e.documentRef}${e.note ? ` — ${e.note}` : ''}` },
    { key: 'so-tien', header: receive ? 'Số tiền thu (đồng)' : 'Số tiền chi (đồng)', numeric: true, render: (e) => formatMoney(e.amount) },
    { key: 'phan-bo', header: 'Phân bổ vào', wide: true, render: (e) => (e.allocations.length ? e.allocations.map((a) => `${formatMoney(a.amount)} đ vào ${targetName(a)}`).join('; ') : '—') },
    { key: 'chua', header: 'Chưa phân bổ (đồng)', numeric: true, render: (e) => formatMoney(e.chuaPhanBo) },
    { key: 'trang-thai', header: 'Trạng thái', render: (e) => <StatusBadge tone={RECORD_STATE_TONE[e.trangThai]}>{RECORD_STATE_LABELS[e.trangThai]}</StatusBadge> },
    { key: 'ke-toan', header: 'Kế toán', render: (e) => <AccountingStatusLabel status={cashAccounting[e.id]} /> },
    {
      key: 'thao-tac',
      header: '',
      render: (e) =>
        canEdit && e.trangThai === 'HIEU_LUC' ? (
          <ActionButton variant="chu" small action={async () => api.post(`/thu-chi/${e.id}/huy`, { lyDo: askReason(`Lý do hủy lần ${receive ? 'thu' : 'chi'} theo chứng từ ${e.documentRef} (nhập sai):`) })} onDone={reload}>
            Hủy
          </ActionButton>
        ) : null,
    },
  ];
  return (
    <>
      {canEdit && <CashCreateForm contract={contract} targets={targets} onDone={reload} />}
      {canEdit && entries.data && <AllocateForm entries={entries.data.filter((e) => e.trangThai === 'HIEU_LUC' && e.chuaPhanBo !== '0')} targets={targets} onDone={reload} />}
      <Status state={entries}>
        {(rows) => (
          <DataTable
            caption="Sổ thu chi"
            columns={columns}
            rows={rows}
            rowKey={(e) => e.id}
            rowTone={(e) => (e.trangThai === 'HIEU_LUC' && e.chuaPhanBo !== '0' ? 'cho' : undefined)}
            empty={{ title: receive ? 'Chưa ghi lần thu nào.' : 'Chưa ghi lần chi nào.', hint: 'Ghi từng lần tiền về (hoặc tiền trả) theo chứng từ ngân hàng, rồi phân bổ vào hóa đơn hoặc kỳ thanh toán.' }}
          />
        )}
      </Status>
    </>
  );
}

type Target = { value: string; text: string };

function TargetSelect({ label: text, value, onChange, targets, empty }: { label: string; value: string; onChange: (value: string) => void; targets: Target[]; empty: string }) {
  return (
    <SelectInput label={text} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {targets.map((t) => (
        <option key={t.value} value={t.value}>
          {t.text}
        </option>
      ))}
    </SelectInput>
  );
}

function CashCreateForm({ contract, targets, onDone }: { contract: ContractOption; targets: Target[]; onDone: () => void }) {
  const receive = contract.direction === 'NHAN_THAU';
  const [form, setForm] = useState(EMPTY_CASH_FORM);
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Collapsible title={receive ? 'Ghi một lần thu tiền' : 'Ghi một lần chi tiền'}>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <DateInput label={receive ? 'Ngày tiền về' : 'Ngày chi'} required value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
        <TextInput label="Số tiền (đồng)" required inputMode="numeric" value={form.soTien} onChange={(e) => set({ soTien: e.target.value })} hint="Số nguyên đồng, ví dụ 80.000.000" />
        <TextInput label="Số chứng từ" required value={form.chungTu} onChange={(e) => set({ chungTu: e.target.value })} hint="Số báo có, ủy nhiệm chi… (không ghi số tài khoản)" />
        <TargetSelect label="Phân bổ vào" value={form.dich} onChange={(dich) => set({ dich })} targets={targets} empty="— chưa phân bổ —" />
        {form.dich && <TextInput label="Số tiền phân bổ (đồng)" inputMode="numeric" value={form.soTienPhanBo} onChange={(e) => set({ soTienPhanBo: e.target.value })} hint="Bỏ trống để phân bổ cả số tiền" />}
        <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        <ActionButton
          action={() => api.post(`/hop-dong/${contract.id}/thu-chi`, toCashPayload(form))}
          onDone={() => {
            setForm(EMPTY_CASH_FORM);
            onDone();
          }}
        >
          {receive ? 'Lưu lần thu' : 'Lưu lần chi'}
        </ActionButton>
      </form>
    </Collapsible>
  );
}

/** Phân bổ tiếp phần chưa phân bổ của một lần thu chi vào một hóa đơn hoặc một kỳ. */
function AllocateForm({ entries, targets, onDone }: { entries: CashEntry[]; targets: Target[]; onDone: () => void }) {
  const [entryId, setEntryId] = useState('');
  const [dich, setDich] = useState('');
  const [amount, setAmount] = useState('');
  if (entries.length === 0) return null;
  const entry = entries.find((e) => e.id === entryId) ?? null;
  return (
    <Collapsible title="Phân bổ tiền chưa phân bổ">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <SelectInput label="Lần thu chi" value={entryId} onChange={(e) => setEntryId(e.target.value)}>
          <option value="">— chọn —</option>
          {entries.map((e) => (
            <option key={e.id} value={e.id}>{`${formatDate(e.date)} · ${e.documentRef} (chưa phân bổ ${formatMoney(e.chuaPhanBo)} đ)`}</option>
          ))}
        </SelectInput>
        <TargetSelect label="Phân bổ vào" value={dich} onChange={setDich} targets={targets} empty="— chọn hóa đơn, kỳ hoặc nợ đầu kỳ —" />
        <TextInput label="Số tiền phân bổ (đồng)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} hint={entry ? `Tối đa ${formatMoney(entry.chuaPhanBo)} đ` : undefined} />
        <ActionButton
          action={async () => {
            if (!entry) throw new Error('Cần chọn lần thu chi.');
            return api.put(`/thu-chi/${entry.id}/phan-bo`, { phanBo: mergeAllocation(entry, dich, amount.trim() === '' ? entry.chuaPhanBo : amount) });
          }}
          onDone={() => {
            setEntryId('');
            setDich('');
            setAmount('');
            onDone();
          }}
        >
          Phân bổ
        </ActionButton>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Công nợ và tuổi nợ

const agingColumns = (own: boolean): Column<AgingRow>[] => [
  { key: 'nhom', header: 'Tuổi nợ (theo hạn thanh toán)', wide: true, render: (r) => <StatusBadge tone={r.soKhoan ? agingTone(r.nhom) : 'nhap'}>{agingLabel(r.nhom)}</StatusBadge> },
  { key: 'so-khoan', header: 'Số khoản', numeric: true, render: (r) => r.soKhoan },
  { key: 'con-lai', header: 'Còn lại — cả hợp đồng (đồng)', numeric: true, render: (r) => formatMoney(r.conLai) },
  ...(own ? [{ key: 'con-lai-368', header: 'Còn lại — phần của 368 (đồng)', numeric: true, render: (r: AgingRow) => formatMoney(r.conLai368) }] : []),
];

export function DebtTab({ contract, projectId }: TabProps) {
  const debt = useLoad(() => api.get<Debt>(`/hop-dong/${contract.id}/cong-no`), [contract.id]);
  const canEdit = usePermission('DONG_TIEN_SUA', projectId);
  return (
    <Status state={debt}>
      {(d) => {
        const receivable = d.loaiCongNo === 'PHAI_THU';
        const columns: Column<DebtItem>[] = [
          { key: 'khoan', header: 'Khoản', wide: true, render: (k) => (k.loai === 'KY' ? <a href={href(`thanh-toan/${k.id}`)}>{k.nhan}</a> : k.nhan) },
          { key: 'gia-tri', header: 'Giá trị (đồng)', numeric: true, render: (k) => formatMoney(k.giaTri) },
          { key: 'dieu-chinh', header: 'Điều chỉnh hóa đơn (đồng)', numeric: true, render: (k) => (k.dieuChinhHoaDon === '0' ? '—' : formatMoney(k.dieuChinhHoaDon)) },
          { key: 'da-thu', header: receivable ? 'Đã thu (đồng)' : 'Đã trả (đồng)', numeric: true, render: (k) => formatMoney(k.daThuChi) },
          { key: 'con-lai', header: receivable ? 'Còn phải thu (đồng)' : 'Còn phải trả (đồng)', numeric: true, render: (k) => formatMoney(k.conLai) },
          ...(d.laLienDanh ? [{ key: 'phan-368', header: 'Phần của 368 (đồng)', numeric: true, render: (k: DebtItem) => formatMoney(k.conLai368) }] : []),
          { key: 'han', header: 'Hạn thanh toán', render: (k) => (k.hanThanhToan ? <span title={k.nguonHan ? DUE_SOURCE_LABELS[k.nguonHan] : undefined}>{formatDate(k.hanThanhToan)}</span> : <span className="ui-chu-phu">chưa có</span>) },
          { key: 'tuoi', header: 'Tuổi nợ', render: (k) => <StatusBadge tone={agingTone(k.nhomTuoi)}>{k.soNgayQuaHan ? `Quá hạn ${k.soNgayQuaHan} ngày` : agingLabel(k.nhomTuoi)}</StatusBadge> },
        ];
        return (
          <>
            <KpiRow>
              <Kpi label={receivable ? 'Còn phải thu' : 'Còn phải trả'} value={dong(d.tong.conLai)} note={d.doiTac ?? undefined} icon={<Scale />} />
              <Kpi label="Trong đó quá hạn" value={dong(d.tong.quaHan)} tone={d.tong.quaHan === '0' ? 'dat' : 'loi'} note="theo hạn thanh toán" icon={<TriangleAlert />} />
              {d.laLienDanh && <Kpi label="Phần của 368" value={dong(d.phan368.conLai)} tone="tin" note="không cộng phần thành viên khác" icon={<Landmark />} />}
              <Kpi label={receivable ? 'Thu trước chưa phân bổ' : 'Chi trước chưa phân bổ'} value={dong(d.tong.thuTruocChuaPhanBo)} tone={d.tong.thuTruocChuaPhanBo === '0' ? 'nhap' : 'cho'} note={`công nợ ròng ${formatMoney(d.tong.congNoRong)} đ`} icon={<HandCoins />} />
            </KpiRow>
            {d.canhBao.map((text) => (
              <Notice passive tone="cho" key={text}>
                {text}
              </Notice>
            ))}
            <DataTable
              caption="Các khoản công nợ của hợp đồng"
              columns={columns}
              rows={d.khoan}
              rowKey={(k) => `${k.loai}-${k.id}`}
              rowTone={(k) => (k.soNgayQuaHan ? 'loi' : undefined)}
              empty={{ title: 'Hợp đồng chưa có khoản công nợ nào.', hint: 'Công nợ tính từ kỳ thanh toán đã trình duyệt và hóa đơn chưa gắn kỳ.' }}
            />
            <Card title="Bảng tuổi nợ">
              <DataTable caption="Bảng tuổi nợ" columns={agingColumns(d.laLienDanh)} rows={d.tuoiNo} rowKey={(r) => r.nhom} />
              <p className="ui-chu-phu ui-chu-nho">
                Hạn thanh toán = ngày gửi hồ sơ kỳ + {d.soNgayThanhToan} ngày ({DUE_SOURCE_LABELS[d.nguonSoNgayThanhToan]}), trừ khi kế toán ghi hạn riêng cho kỳ. Kỳ chưa gửi hồ sơ thì chưa có hạn.
              </p>
            </Card>
            {canEdit && <DueForm contract={contract} debt={d} onDone={debt.reload} />}
          </>
        );
      }}
    </Status>
  );
}

function DueForm({ contract, debt, onDone }: { contract: ContractOption; debt: Debt; onDone: () => void }) {
  const [days, setDays] = useState(debt.nguonSoNgayThanhToan === 'HOP_DONG' ? String(debt.soNgayThanhToan) : '');
  const [periodId, setPeriodId] = useState('');
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const periods = debt.khoan.filter((k) => k.loai === 'KY');
  return (
    <Collapsible title="Sửa hạn thanh toán">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <TextInput label="Số ngày thanh toán của hợp đồng" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} hint="Kể từ ngày gửi hồ sơ kỳ. Bỏ trống để dùng số ngày mặc định." />
        <ActionButton
          variant="phu"
          action={async () => {
            if (days.trim() !== '' && !/^\d{1,4}$/.test(days.trim())) throw new Error('Số ngày thanh toán phải là số nguyên không âm.');
            return api.put(`/hop-dong/${contract.id}/dong-tien/so-ngay-thanh-toan`, { soNgay: days.trim() === '' ? null : Number(days.trim()) });
          }}
          onDone={onDone}
        >
          Lưu số ngày
        </ActionButton>
      </form>
      {periods.length > 0 && (
        <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
          <SelectInput label="Kỳ thanh toán" value={periodId} onChange={(e) => setPeriodId(e.target.value)}>
            <option value="">— chọn kỳ —</option>
            {periods.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nhan}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Hạn thanh toán ghi tay" value={due} onChange={(e) => setDue(e.target.value)} hint="Bỏ trống để quay về hạn tính tự động" />
          <TextInput label="Căn cứ" value={note} onChange={(e) => setNote(e.target.value)} hint="Ví dụ số văn bản của bên giao thầu" />
          <ActionButton
            variant="phu"
            action={async () => {
              if (!periodId) throw new Error('Cần chọn kỳ thanh toán.');
              return api.put(`/thanh-toan/ky/${periodId}/han-thanh-toan`, { hanThanhToan: due || null, ghiChu: note.trim() || null });
            }}
            onDone={onDone}
          >
            Lưu hạn của kỳ
          </ActionButton>
        </form>
      )}
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Liên danh

export function JvTab({ contract, projectId }: TabProps) {
  const overview = useLoad(() => (contract.direction === 'NHAN_THAU' ? api.get<JvOverview>(`/hop-dong/${contract.id}/lien-danh/phan-bo`) : Promise.resolve<JvOverview | null>(null)), [contract.id]) as Loaded<JvOverview | null>;
  const entries = useLoad(() => (contract.direction === 'NHAN_THAU' ? api.get<CashEntry[]>(`/hop-dong/${contract.id}/thu-chi`) : Promise.resolve<CashEntry[]>([])), [contract.id]);
  const canEdit = usePermission('DONG_TIEN_SUA', projectId);
  const canApprove = usePermission('LIEN_DANH_PHAN_BO_DUYET', projectId);
  const [entryId, setEntryId] = useState('');
  if (contract.direction !== 'NHAN_THAU') return <EmptyState title="Phân bổ liên danh chỉ áp cho hợp đồng nhận thầu." />;
  const reload = () => {
    overview.reload();
    entries.reload();
  };
  return (
    <Status state={overview}>
      {(o) => {
        if (!o || o.theoThanhVien.length === 0) return <EmptyState title="Hợp đồng này không có thành viên liên danh." hint="Khai thành viên liên danh ở trang hợp đồng nếu đây là hợp đồng liên danh." />;
        const taken = new Set(o.phanBo.filter((p) => p.status !== 'TU_CHOI').map((p) => p.cashEntryId));
        const free = (entries.data ?? []).filter((e) => e.trangThai === 'HIEU_LUC' && !taken.has(e.id));
        const entryText = (id: string) => {
          const e = entries.data?.find((x) => x.id === id);
          return e ? `${formatDate(e.date)} · ${e.documentRef}` : 'lần thu';
        };
        const memberColumns: Column<JvOverview['theoThanhVien'][number]>[] = [
          { key: 'thanh-vien', header: 'Thành viên', wide: true, render: (m) => `${m.thanhVien}${m.la368 ? ' (368)' : ''}` },
          { key: 'vai-tro', header: 'Vai trò', render: (m) => label(m.vaiTro) },
          { key: 'duoc-chia', header: 'Được chia (đồng)', numeric: true, render: (m) => formatMoney(m.duocChia) },
          { key: 'da-chuyen', header: 'Đã chuyển (đồng)', numeric: true, render: (m) => (m.la368 ? '—' : formatMoney(m.daChuyen)) },
          { key: 'con', header: 'Còn phải chuyển (đồng)', numeric: true, render: (m) => (m.la368 ? '—' : formatMoney(m.conPhaiChuyen)) },
        ];
        return (
          <>
            <KpiRow>
              <Kpi label="Tiền thu hộ đã phân bổ" value={dong(o.tong.daDuyet)} note="các phân bổ đã duyệt" icon={<Wallet />} />
              <Kpi label="Phần của 368" value={dong(o.tong.phan368)} tone="tin" icon={<Landmark />} />
              <Kpi label="Còn phải chuyển thành viên khác" value={dong(o.tong.conPhaiChuyenThanhVienKhac)} tone={o.tong.conPhaiChuyenThanhVienKhac === '0' ? 'dat' : 'cho'} icon={<HandCoins />} />
              <Kpi label="Đang chờ duyệt" value={dong(o.tong.choDuyet)} tone={o.tong.choDuyet === '0' ? 'nhap' : 'cho'} icon={<CalendarClock />} />
            </KpiRow>
            <DataTable caption="Phân bổ theo thành viên liên danh" columns={memberColumns} rows={o.theoThanhVien} rowKey={(m) => m.thanhVienId} />
            {canEdit && free.length > 0 && (
              <Collapsible title="Lập phân bổ cho một lần thu">
                <p className="ui-chu-phu ui-chu-nho">Máy chia theo phần việc của kỳ mà lần thu gắn tới (không có kỳ thì theo giá trị phần việc của thành viên); phần lẻ dồn vào thành viên đứng đầu nên tổng luôn bằng số thu. Kế toán trưởng duyệt.</p>
                <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
                  <SelectInput label="Lần thu" value={entryId} onChange={(e) => setEntryId(e.target.value)}>
                    <option value="">— chọn —</option>
                    {free.map((e) => (
                      <option key={e.id} value={e.id}>{`${formatDate(e.date)} · ${e.documentRef} (${formatMoney(e.amount)} đ)`}</option>
                    ))}
                  </SelectInput>
                  <ActionButton
                    action={async () => {
                      if (!entryId) throw new Error('Cần chọn lần thu.');
                      return api.post(`/thu-chi/${entryId}/lien-danh/phan-bo`, {});
                    }}
                    onDone={() => {
                      setEntryId('');
                      reload();
                    }}
                  >
                    Lập phân bổ
                  </ActionButton>
                </form>
              </Collapsible>
            )}
            {o.phanBo.length === 0 && <EmptyState title="Chưa có phân bổ thu hộ nào." hint="Ghi lần thu ở thẻ Thu chi, rồi lập phân bổ cho các thành viên ở đây." />}
            {o.phanBo.map((p) => (
              <Card key={p.id} title={`Phân bổ lần thu ${entryText(p.cashEntryId)} — ${formatMoney(p.amount)} đ`} actions={<StatusBadge tone={p.status === 'DA_DUYET' ? 'dat' : p.status === 'CHO_DUYET' ? 'cho' : 'nhap'}>{label(p.status)}</StatusBadge>}>
                <p className="ui-chu-phu ui-chu-nho">
                  Chia {p.cachChia}; tổng các phần {formatMoney(p.tongPhanBo)} đ.{p.note ? ` ${p.note}` : ''}
                  {p.decisionNote ? ` Ý kiến duyệt: ${p.decisionNote}` : ''}
                </p>
                <DataTable
                  caption={`Các phần của phân bổ ${formatMoney(p.amount)} đ`}
                  columns={[
                    { key: 'thanh-vien', header: 'Thành viên', wide: true, render: (l) => `${l.thanhVien ?? '—'}${l.la368 ? ' (368)' : ''}` },
                    { key: 'so-tien', header: 'Số tiền (đồng)', numeric: true, render: (l) => formatMoney(l.soTien) },
                    { key: 'chuyen', header: 'Chuyển trả', render: (l) => (l.la368 ? '—' : l.daChuyenNgay ? `Đã chuyển ${formatDate(l.daChuyenNgay)} · ${l.chungTuChuyen}` : 'Chưa chuyển') },
                    {
                      key: 'thao-tac',
                      header: '',
                      render: (l) =>
                        canEdit && p.status === 'DA_DUYET' && !l.la368 && !l.daChuyenNgay ? (
                          <ActionButton
                            variant="chu"
                            small
                            action={async () => {
                              const text = window.prompt('Ngày chuyển (dd/mm/yyyy) và số chứng từ, cách nhau bằng dấu phẩy:') ?? '';
                              const match = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*,\s*(.+)$/.exec(text);
                              if (!match) throw new Error('Cần ghi dạng: 22/10/2026, UNC 77.');
                              return api.post(`/phan-bo-lien-danh/${p.id}/chuyen`, { thanhVienId: l.thanhVienId, ngay: `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`, chungTu: match[4].trim() });
                            }}
                            onDone={reload}
                          >
                            Ghi đã chuyển
                          </ActionButton>
                        ) : null,
                    },
                  ]}
                  rows={p.dong}
                  rowKey={(l) => l.id}
                />
                {canApprove && p.status === 'CHO_DUYET' && (
                  <div className="ui-thanh">
                    <ActionButton action={() => api.post(`/phan-bo-lien-danh/${p.id}/quyet-dinh`, { dongY: true })} onDone={reload}>
                      Duyệt phân bổ
                    </ActionButton>
                    <ActionButton variant="nguy-hiem" action={async () => api.post(`/phan-bo-lien-danh/${p.id}/quyet-dinh`, { dongY: false, lyDo: askReason('Lý do từ chối phân bổ:') })} onDone={reload}>
                      Từ chối
                    </ActionButton>
                  </div>
                )}
              </Card>
            ))}
          </>
        );
      }}
    </Status>
  );
}

// ---------------------------------------------------------------- Dự báo dòng tiền

export function ForecastTab({ projectId }: { projectId: string }) {
  const forecast = useLoad(() => api.get<Forecast>(`/du-an/${projectId}/dong-tien/du-bao`), [projectId]);
  const columns: Column<Forecast['khoang'][number]>[] = [
    { key: 'tuan', header: 'Tuần', render: (b) => <span className="ui-khong-xuong-dong">{`${formatDate(b.tuNgay)} – ${formatDate(b.denNgay)}`}</span> },
    { key: 'thu', header: 'Dự kiến thu (đồng)', numeric: true, render: (b) => (b.thu === '0' ? '—' : formatMoney(b.thu)) },
    { key: 'chi', header: 'Dự kiến chi (đồng)', numeric: true, render: (b) => (b.chi === '0' ? '—' : formatMoney(b.chi)) },
    { key: 'rong', header: 'Thu trừ chi (đồng)', numeric: true, render: (b) => (b.thu === '0' && b.chi === '0' ? '—' : formatMoney(b.rong)) },
    { key: 'luy-ke', header: 'Cộng dồn (đồng)', numeric: true, render: (b) => formatMoney(b.luyKe) },
  ];
  return (
    <Status state={forecast}>
      {(f) => (
        <>
          <KpiRow>
            <Kpi label={`Dự kiến thu trong ${f.soNgay} ngày`} value={dong(f.trongKy.thu)} tone="dat" note="phần của 368, theo hạn thanh toán" icon={<Wallet />} />
            <Kpi label={`Dự kiến chi trong ${f.soNgay} ngày`} value={dong(f.trongKy.chi)} tone="tin" note="phải trả thầu phụ" icon={<HandCoins />} />
            <Kpi label="Phải thu đã quá hạn" value={dong(f.quaHan.thu)} tone={f.quaHan.thu === '0' ? 'dat' : 'loi'} note="chưa tính vào các tuần" icon={<TriangleAlert />} />
            <Kpi label="Phải trả đã quá hạn" value={dong(f.quaHan.chi)} tone={f.quaHan.chi === '0' ? 'dat' : 'cho'} icon={<CalendarClock />} />
          </KpiRow>
          <DataTable caption="Dự báo dòng tiền theo tuần" columns={columns} rows={f.khoang} rowKey={(b) => b.tuNgay} rowTone={(b) => (b.luyKe.startsWith('-') ? 'cho' : undefined)} />
          <p className="ui-chu-phu ui-chu-nho">
            Ngoài bảng: đến hạn sau {f.soNgay} ngày — thu {formatMoney(f.sauKy.thu)} đ, chi {formatMoney(f.sauKy.chi)} đ; chưa có hạn (kỳ chưa gửi hồ sơ) — thu {formatMoney(f.chuaCoHan.thu)} đ, chi {formatMoney(f.chuaCoHan.chi)} đ. {f.ghiChu}
          </p>
          {f.khoanLon.length > 0 && (
            <Card title="Các khoản lớn nhất">
              <DataTable
                caption="Các khoản lớn nhất trong dự báo"
                columns={[
                  { key: 'loai', header: 'Loại', render: (k) => <StatusBadge tone={k.loai === 'THU' ? 'dat' : 'tin'}>{k.loai === 'THU' ? 'Thu' : 'Chi'}</StatusBadge> },
                  { key: 'khoan', header: 'Khoản', wide: true, render: (k) => `Hợp đồng ${k.hopDong} — ${k.khoan}` },
                  { key: 'han', header: 'Hạn thanh toán', render: (k) => (k.hanThanhToan ? formatDate(k.hanThanhToan) : 'chưa có') },
                  { key: 'so-tien', header: 'Số tiền (đồng)', numeric: true, render: (k) => formatMoney(k.soTien) },
                ]}
                rows={f.khoanLon}
                rowKey={(k, i) => `${i}-${k.hopDong}`}
              />
            </Card>
          )}
        </>
      )}
    </Status>
  );
}

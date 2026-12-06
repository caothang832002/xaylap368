// M9-6 (docs/45 mục 5): các biểu mẫu của màn hình vật tư – kho — lập đơn mua theo đề xuất đã duyệt; nhập hóa đơn nhà cung cấp;
// ghi chi tiền, tiền trả trước và phân bổ cho nhà cung cấp; phiếu điều chuyển, kiểm kê, điều chỉnh; phiếu hoàn theo phiếu xuất gốc.
// Giao diện KHÔNG tự tính tiền, không tự đối chiếu: thành tiền, thuế, hạn mức duyệt, kết quả đối chiếu ba chiều đều do máy chủ
// tính và trả về. Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { SteelLine } from '../stock/SteelLine';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Card, Collapsible, DataTable, DateInput, Notice, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney, formatQuantity } from '../format';
import {
  EMPTY_ORDER_FORM,
  EMPTY_OTHER_VOUCHER_FORM,
  EMPTY_SUPPLIER_INVOICE_FORM,
  EMPTY_SUPPLIER_PAYMENT_FORM,
  mergeSupplierAllocation,
  OTHER_VOUCHER_HINTS,
  toOrderPayload,
  toOtherVoucherPayload,
  toReturnPayload,
  toSupplierInvoicePayload,
  toSupplierPaymentPayload,
  VOUCHER_KIND_LABELS,
  type Material,
  type OpenRequisitionLine,
  type OrderForm,
  type OtherVoucherForm,
  type PurchaseOrder,
  type PurchaseOrderHeader,
  type Supplier,
  type SupplierInvoiceForm,
  type SupplierInvoiceHeader,
  type SupplierPayment,
  type SupplierPaymentForm,
  type Voucher,
  type Warehouse,
} from '../stock/model';
import { goTo } from './CreateForms';

const askReason = (question: string): string => {
  const text = window.prompt(question);
  if (!text?.trim()) throw new Error('Cần ghi lý do.');
  return text.trim();
};

// ---------------------------------------------------------------- Lập đơn mua

/** Lập đơn mua theo các dòng đề xuất đã duyệt còn chưa mua hết (mua phải theo đề xuất). */
export function OrderCreateForm({ projectId }: { projectId: string }) {
  const open = useLoad(() => api.get<{ dong: OpenRequisitionLine[] }>(`/du-an/${projectId}/de-xuat-vat-tu/cho-mua`), [projectId]);
  const suppliers = useLoad(() => api.get<Supplier[]>('/nha-cung-cap'), []);
  const [form, setForm] = useState<OrderForm>(EMPTY_ORDER_FORM);
  const set = (change: Partial<OrderForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (id: string, change: Partial<{ soLuong: string; donGia: string }>) => setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { soLuong: '', donGia: '' }), ...change } } }));
  return (
    <Collapsible title="Lập đơn mua">
      <Status state={open}>
        {(data) =>
          data.dong.length === 0 ? (
            <p className="ui-chu-phu">Không có dòng đề xuất đã duyệt nào còn chưa mua. Đơn mua phải lập theo đề xuất vật tư đã được duyệt.</p>
          ) : (
            <form onSubmit={(e) => e.preventDefault()}>
              <div className="ui-luoi-o">
                <SelectInput label="Nhà cung cấp" value={form.nhaCungCapId} onChange={(e) => set({ nhaCungCapId: e.target.value })}>
                  <option value="">Chọn nhà cung cấp</option>
                  {(suppliers.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.ten}
                    </option>
                  ))}
                </SelectInput>
                <DateInput label="Ngày đơn mua" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
                <TextInput label="Thuế suất GTGT (%)" inputMode="decimal" value={form.thueSuat} onChange={(e) => set({ thueSuat: e.target.value })} hint="Để trống nếu đơn không tính thuế." />
                <DateInput label="Ngày giao dự kiến" value={form.ngayGiaoDuKien} onChange={(e) => set({ ngayGiaoDuKien: e.target.value })} />
                <TextInput label="Điều khoản thanh toán" value={form.dieuKhoanThanhToan} onChange={(e) => set({ dieuKhoanThanhToan: e.target.value })} />
              </div>
              <div className="ui-dong-lap" role="group" aria-label="Các dòng đề xuất đã duyệt còn được mua">
                <strong>Mua theo các dòng đề xuất đã duyệt</strong>
                {data.dong.map((l) => (
                  <div key={l.dongDeXuatId}>
                    <strong>{l.tenVatTu}</strong>{' '}
                    <span className="ui-chu-phu">
                      đề xuất {l.soDeXuat} · được duyệt {formatQuantity(l.soLuongDuyet)} {l.donVi} · còn được mua {formatQuantity(l.conDuocMua)}
                      {l.ngayCan ? ` · cần ngày ${formatDate(l.ngayCan)}` : ''}
                    </span>
                    <div className="ui-luoi-o">
                      <TextInput label={`Số lượng mua ${l.tenVatTu} (${l.soDeXuat})`} inputMode="decimal" value={form.dong[l.dongDeXuatId]?.soLuong ?? ''} onChange={(e) => setLine(l.dongDeXuatId, { soLuong: e.target.value })} hint="Để trống nếu đơn này không mua dòng này." />
                      <TextInput label={`Đơn giá ${l.tenVatTu} (${l.soDeXuat})`} inputMode="numeric" value={form.dong[l.dongDeXuatId]?.donGia ?? ''} onChange={(e) => setLine(l.dongDeXuatId, { donGia: e.target.value })} hint={`Đồng trên một ${l.donVi}, chưa thuế.`} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="ui-thanh">
                <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/don-mua`, toOrderPayload(data.dong, form))} onDone={(created) => goTo(`du-an/${projectId}/kho/don-mua/${(created as { id: string }).id}`)}>
                  Lưu nháp đơn mua
                </ActionButton>
                <span className="ui-chu-phu ui-chu-nho">Phần mềm tính thành tiền, thuế và bậc duyệt theo hạn mức; đơn lưu ở trạng thái nháp, trình duyệt ở bước sau.</span>
              </div>
            </form>
          )
        }
      </Status>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Nhập hóa đơn nhà cung cấp

/** Nhập hóa đơn của nhà cung cấp theo một đơn mua đã duyệt. Máy chủ đối chiếu ba chiều ngay khi lưu. */
export function SupplierInvoiceCreateForm({ projectId }: { projectId: string }) {
  const orders = useLoad(() => api.get<PurchaseOrderHeader[]>(`/du-an/${projectId}/don-mua`), [projectId]);
  const [form, setForm] = useState<SupplierInvoiceForm>(EMPTY_SUPPLIER_INVOICE_FORM);
  const order = useLoad(() => (form.donMuaId ? api.get<PurchaseOrder>(`/don-mua/${form.donMuaId}`) : Promise.resolve(null)), [form.donMuaId]);
  const set = (change: Partial<SupplierInvoiceForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (id: string, change: Partial<{ soLuong: string; donGia: string }>) => setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { soLuong: '', donGia: '' }), ...change } } }));
  const usable = (orders.data ?? []).filter((o) => o.trangThai === 'DA_DUYET' || o.trangThai === 'DA_DONG');
  return (
    <Collapsible title="Nhập hóa đơn nhà cung cấp">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Đơn mua của hóa đơn" value={form.donMuaId} onChange={(e) => set({ donMuaId: e.target.value, dong: {} })}>
            <option value="">Chọn đơn mua đã duyệt</option>
            {usable.map((o) => (
              <option key={o.id} value={o.id}>
                {o.so} — {o.nhaCungCap}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Ký hiệu hóa đơn" value={form.kyHieu} onChange={(e) => set({ kyHieu: e.target.value })} />
          <TextInput label="Số hóa đơn" value={form.so} onChange={(e) => set({ so: e.target.value })} />
          <DateInput label="Ngày hóa đơn" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          <DateInput label="Hạn thanh toán" value={form.hanThanhToan} onChange={(e) => set({ hanThanhToan: e.target.value })} hint="Theo điều khoản của đơn mua; dùng để tính tuổi nợ." />
          <TextInput label="Thuế suất GTGT trên hóa đơn (%)" inputMode="decimal" value={form.thueSuat} onChange={(e) => set({ thueSuat: e.target.value })} />
          <TextInput label="Tiền thuế trên hóa đơn" inputMode="numeric" value={form.tienThue} onChange={(e) => set({ tienThue: e.target.value })} hint="Để trống: phần mềm tính theo thuế suất." />
        </div>
        {order.data && (
          <div className="ui-dong-lap" role="group" aria-label={`Các dòng của đơn mua ${order.data.so}`}>
            <strong>Số lượng và đơn giá ghi trên hóa đơn</strong>
            {order.data.dong.map((d) => (
              <div key={d.id}>
                <strong>{d.tenVatTu}</strong>{' '}
                <span className="ui-chu-phu">
                  đặt {formatQuantity(d.soLuong)} {d.donVi} · đã nhập kho {formatQuantity(d.daNhan)}
                </span>
                <div className="ui-luoi-o">
                  <TextInput label={`Số lượng trên hóa đơn — ${d.tenVatTu}`} inputMode="decimal" value={form.dong[d.id]?.soLuong ?? ''} onChange={(e) => setLine(d.id, { soLuong: e.target.value })} hint="Để trống nếu hóa đơn không có dòng này." />
                  <TextInput label={`Đơn giá trên hóa đơn — ${d.tenVatTu}`} inputMode="numeric" value={form.dong[d.id]?.donGia ?? ''} onChange={(e) => setLine(d.id, { donGia: e.target.value })} hint="Chưa thuế. Ghi đúng số trên hóa đơn, không chép từ đơn mua." />
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="ui-thanh">
          <ActionButton
            action={async () => api.post<{ id: string }>(`/du-an/${projectId}/hoa-don-nha-cung-cap`, toSupplierInvoicePayload(order.data?.dong ?? [], form))}
            onDone={(created) => goTo(`du-an/${projectId}/kho/hoa-don/${(created as { id: string }).id}`)}
          >
            Lưu hóa đơn và đối chiếu
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Lưu xong phần mềm đối chiếu với đơn mua và phiếu nhập: khớp thì chờ duyệt trả, lệch thì giữ lại. Hóa đơn đã lưu không sửa được, sai thì hủy và nhập lại.</span>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Chi tiền cho nhà cung cấp

/** Các lần chi cho nhà cung cấp của dự án: ghi chi (trả hóa đơn đã duyệt hoặc trả trước theo đơn mua), phân bổ tiền trả trước, hủy. */
export function SupplierPayments({ projectId, onChange }: { projectId: string; onChange: () => void }) {
  const payments = useLoad(() => api.get<SupplierPayment[]>(`/du-an/${projectId}/chi-nha-cung-cap`), [projectId]);
  const invoices = useLoad(() => api.get<SupplierInvoiceHeader[]>(`/du-an/${projectId}/hoa-don-nha-cung-cap?trangThai=DA_DUYET`), [projectId]);
  const canEdit = usePermission('CONG_NO_NCC_SUA', projectId);
  const done = () => {
    payments.reload();
    invoices.reload();
    onChange();
  };
  const payable = (invoices.data ?? []).filter((i) => i.conPhaiTra !== '0');
  const columns: Column<SupplierPayment>[] = [
    { key: 'ngay', header: 'Ngày', render: (p) => formatDate(p.ngay) },
    { key: 'ncc', header: 'Nhà cung cấp', wide: true, render: (p) => p.nhaCungCap },
    { key: 'chung-tu', header: 'Chứng từ', render: (p) => p.chungTu },
    { key: 'so-tien', header: 'Số tiền (đồng)', numeric: true, render: (p) => formatMoney(p.soTien) },
    { key: 'phan-bo', header: 'Đã trả vào hóa đơn', wide: true, render: (p) => (p.phanBo.length ? p.phanBo.map((a) => `${a.kyHieu} số ${a.soHoaDon}: ${formatMoney(a.soTien)}`).join(' · ') : '—') },
    { key: 'tra-truoc', header: 'Trả trước (đồng)', numeric: true, render: (p) => formatMoney(p.traTruoc) },
    { key: 'trang-thai', header: 'Trạng thái', render: (p) => (p.trangThai === 'DA_HUY' ? <StatusBadge tone="nhap">Đã hủy{p.lyDoHuy ? `: ${p.lyDoHuy}` : ''}</StatusBadge> : <StatusBadge tone="dat">Hiệu lực</StatusBadge>) },
    ...(canEdit
      ? ([
          {
            key: 'thao-tac',
            header: 'Thao tác',
            render: (p) =>
              p.trangThai === 'HIEU_LUC' ? (
                <ActionButton variant="chu" small action={async () => api.post(`/chi-nha-cung-cap/${p.id}/huy`, { lyDo: askReason('Lý do hủy lần chi (nhập sai):') })} onDone={done}>
                  Hủy
                </ActionButton>
              ) : null,
          },
        ] satisfies Column<SupplierPayment>[])
      : []),
  ];
  return (
    <Card title="Tiền đã chi cho nhà cung cấp">
      {canEdit && <SupplierPaymentCreateForm projectId={projectId} invoices={payable} onDone={done} />}
      {canEdit && <PrepaidAllocateForm payments={(payments.data ?? []).filter((p) => p.trangThai === 'HIEU_LUC' && p.traTruoc !== '0')} invoices={payable} onDone={done} />}
      <Status state={payments}>
        {(rows) => <DataTable caption="Các lần chi cho nhà cung cấp" columns={columns} rows={rows} rowKey={(p) => p.id} empty={{ title: 'Chưa ghi lần chi nào.', hint: 'Chỉ trả được vào hóa đơn đã được duyệt trả; trả trước phải theo đơn mua đã duyệt.' }} />}
      </Status>
    </Card>
  );
}

function SupplierPaymentCreateForm({ projectId, invoices, onDone }: { projectId: string; invoices: SupplierInvoiceHeader[]; onDone: () => void }) {
  const suppliers = useLoad(() => api.get<Supplier[]>('/nha-cung-cap'), []);
  const orders = useLoad(() => api.get<PurchaseOrderHeader[]>(`/du-an/${projectId}/don-mua`), [projectId]);
  const [form, setForm] = useState<SupplierPaymentForm>(EMPTY_SUPPLIER_PAYMENT_FORM);
  const set = (change: Partial<SupplierPaymentForm>) => setForm((f) => ({ ...f, ...change }));
  // Chỉ đơn mua và hóa đơn của đúng nhà cung cấp đang chọn.
  const supplierOrders = (orders.data ?? []).filter((o) => (o.trangThai === 'DA_DUYET' || o.trangThai === 'DA_DONG') && o.nhaCungCapId === form.nhaCungCapId);
  const supplierInvoices = invoices.filter((i) => i.nhaCungCapId === form.nhaCungCapId);
  return (
    <Collapsible title="Ghi chi tiền cho nhà cung cấp">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <SelectInput label="Nhà cung cấp nhận tiền" value={form.nhaCungCapId} onChange={(e) => set({ nhaCungCapId: e.target.value, donMuaId: '', hoaDonId: '' })}>
          <option value="">Chọn nhà cung cấp</option>
          {(suppliers.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.ten}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Ngày chi" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
        <TextInput label="Số tiền chi" inputMode="numeric" value={form.soTien} onChange={(e) => set({ soTien: e.target.value })} />
        <TextInput label="Số chứng từ chi" value={form.chungTu} onChange={(e) => set({ chungTu: e.target.value })} hint="Ủy nhiệm chi, phiếu chi. Không ghi số tài khoản." />
        <SelectInput label="Trả vào hóa đơn" value={form.hoaDonId} onChange={(e) => set({ hoaDonId: e.target.value })} hint="Chỉ hóa đơn đã được duyệt trả và còn nợ. Không chọn: tiền trả trước.">
          <option value="">Không — đây là tiền trả trước</option>
          {supplierInvoices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.kyHieu} số {i.so} — còn {formatMoney(i.conPhaiTra)} đ
            </option>
          ))}
        </SelectInput>
        <TextInput label="Số tiền trả vào hóa đơn" inputMode="numeric" value={form.soTienPhanBo} onChange={(e) => set({ soTienPhanBo: e.target.value })} hint="Để trống: toàn bộ số tiền chi." />
        <SelectInput label="Đơn mua làm căn cứ" value={form.donMuaId} onChange={(e) => set({ donMuaId: e.target.value })} hint="Bắt buộc khi có phần tiền trả trước.">
          <option value="">Không chọn</option>
          {supplierOrders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.so} — {formatMoney(o.tong)} đ
            </option>
          ))}
        </SelectInput>
        <ActionButton
          action={async () => api.post(`/du-an/${projectId}/chi-nha-cung-cap`, toSupplierPaymentPayload(form))}
          onDone={() => {
            setForm(EMPTY_SUPPLIER_PAYMENT_FORM);
            onDone();
          }}
        >
          Ghi chi
        </ActionButton>
      </form>
    </Collapsible>
  );
}

/** Đưa tiền trả trước của một lần chi vào hóa đơn vừa được duyệt trả. */
function PrepaidAllocateForm({ payments, invoices, onDone }: { payments: SupplierPayment[]; invoices: SupplierInvoiceHeader[]; onDone: () => void }) {
  const [paymentId, setPaymentId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  if (payments.length === 0) return null;
  const payment = payments.find((p) => p.id === paymentId) ?? null;
  const matching = invoices.filter((i) => payment && i.nhaCungCapId === payment.nhaCungCapId);
  return (
    <Collapsible title="Đưa tiền trả trước vào hóa đơn">
      <Notice passive>Có {payments.length} lần chi còn tiền trả trước chưa gắn hóa đơn.</Notice>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <SelectInput label="Lần chi còn tiền trả trước" value={paymentId} onChange={(e) => { setPaymentId(e.target.value); setInvoiceId(''); }}>
          <option value="">Chọn lần chi</option>
          {payments.map((p) => (
            <option key={p.id} value={p.id}>
              {p.chungTu} — {p.nhaCungCap} — trả trước {formatMoney(p.traTruoc)} đ
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Hóa đơn nhận tiền" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
          <option value="">Chọn hóa đơn đã được duyệt trả</option>
          {matching.map((i) => (
            <option key={i.id} value={i.id}>
              {i.kyHieu} số {i.so} — còn {formatMoney(i.conPhaiTra)} đ
            </option>
          ))}
        </SelectInput>
        <TextInput label="Số tiền đưa vào hóa đơn" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <ActionButton
          action={async () => {
            if (!payment) throw new Error('Cần chọn lần chi.');
            return api.put(`/chi-nha-cung-cap/${payment.id}/phan-bo`, { phanBo: mergeSupplierAllocation(payment, invoiceId, amount) });
          }}
          onDone={() => {
            setPaymentId('');
            setInvoiceId('');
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

// ---------------------------------------------------------------- Phiếu điều chuyển, kiểm kê, điều chỉnh; phiếu hoàn

export function OtherVoucherFormCard({ projectId, warehouse }: { projectId: string; warehouse: Warehouse }) {
  const materials = useLoad(() => api.get<Material[]>('/vat-tu'), []);
  const warehouses = useLoad(() => api.get<Warehouse[]>(`/kho?projectId=${projectId}`), [projectId]);
  const [form, setForm] = useState<OtherVoucherForm>(EMPTY_OTHER_VOUCHER_FORM);
  const set = (change: Partial<OtherVoucherForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (i: number, change: Partial<OtherVoucherForm['dong'][number]>) => set({ dong: form.dong.map((d, j) => (j === i ? { ...d, ...change } : d)) });
  const quantityLabel = form.loai === 'KIEM_KE' ? 'Số đếm được' : form.loai === 'DIEU_CHINH' ? 'Số lượng tăng (+) hoặc giảm (−)' : 'Số lượng trên phiếu';
  return (
    <Collapsible title="Điều chuyển, kiểm kê, điều chỉnh">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Loại phiếu" value={form.loai} onChange={(e) => set({ loai: e.target.value as OtherVoucherForm['loai'] })}>
            <option value="">Chọn</option>
            {(['DIEU_CHUYEN', 'KIEM_KE', 'DIEU_CHINH'] as const).map((kind) => (
              <option key={kind} value={kind}>
                {VOUCHER_KIND_LABELS[kind]}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Ngày phiếu" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          {form.loai === 'DIEU_CHUYEN' && (
            <SelectInput label="Kho nhận" value={form.khoNhanId} onChange={(e) => set({ khoNhanId: e.target.value })}>
              <option value="">Chọn kho nhận</option>
              {(warehouses.data ?? []).filter((w) => w.id !== warehouse.id && w.dangDung).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.ma} — {w.ten}
                </option>
              ))}
            </SelectInput>
          )}
          <TextInput label="Lý do" value={form.lyDo} onChange={(e) => set({ lyDo: e.target.value })} />
        </div>
        {form.loai && <Notice passive>{OTHER_VOUCHER_HINTS[form.loai]}</Notice>}
        <div className="ui-dong-lap">
          <strong>Vật tư</strong>
          {form.dong.map((d, i) => (
            <div key={i} className="ui-luoi-o">
              <SelectInput label={`Vật tư trên phiếu ${i + 1}`} value={d.vatTuId} onChange={(e) => setLine(i, { vatTuId: e.target.value })}>
                <option value="">Chọn vật tư</option>
                {(materials.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.ma} — {m.ten} ({m.donVi})
                  </option>
                ))}
              </SelectInput>
              {!d.theoMet && <TextInput label={`${quantityLabel} ${i + 1}`} inputMode="text" value={d.soLuong} onChange={(e) => setLine(i, { soLuong: e.target.value })} />}
              {form.loai !== 'DIEU_CHINH' && <SteelLine index={i + 1} material={(materials.data ?? []).find((m) => m.id === d.vatTuId)} line={d} onChange={(change) => setLine(i, change)} />}
            </div>
          ))}
          <Button variant="phu" onClick={() => set({ dong: [...form.dong, { vatTuId: '', soLuong: '' }] })}>
            Thêm dòng
          </Button>
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/kho/${warehouse.id}/phieu`, toOtherVoucherPayload(form))} onDone={(created) => goTo(`phieu-kho/${(created as { id: string }).id}`)}>
            Lập phiếu
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

/** Lập phiếu hoàn theo một phiếu xuất đã ghi sổ: không hoàn quá số đã xuất, nhập lại theo đúng giá đã xuất (máy chủ kiểm tra và tính). */
export function ReturnFormCard({ source }: { source: Voucher }) {
  const [date, setDate] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  return (
    <Collapsible title="Lập phiếu hoàn kho theo phiếu xuất này">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <DateInput label="Ngày hoàn kho" value={date} onChange={(e) => setDate(e.target.value)} />
          {source.dong.map((d) => (
            <TextInput key={d.id} label={`Số lượng hoàn — ${d.tenVatTu}`} inputMode="decimal" value={quantities[d.id] ?? ''} onChange={(e) => setQuantities({ ...quantities, [d.id]: e.target.value })} hint={`Đã xuất ${formatQuantity(d.soLuong)} ${d.donVi}. Để trống nếu không hoàn.`} />
          ))}
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/kho/${source.khoId}/phieu`, toReturnPayload(source, date, quantities))} onDone={(created) => goTo(`phieu-kho/${(created as { id: string }).id}`)}>
            Lập phiếu hoàn
          </ActionButton>
          {source.doiTuongXuat === 'THAU_PHU' && <span className="ui-chu-phu ui-chu-nho">Vật tư cấp hộ thầu phụ hoàn lại sẽ giảm khoản khấu trừ ở kỳ thanh toán còn nháp.</span>}
        </div>
      </form>
    </Collapsible>
  );
}

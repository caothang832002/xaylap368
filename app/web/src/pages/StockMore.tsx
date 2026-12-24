// M9-7 (docs/45 mục 5, 14): phần còn lại của màn hình vật tư – kho — sửa đơn mua nháp và phiếu kho nháp; phiếu nhập không theo
// đơn mua và ghi đơn giá; duyệt ít hơn số đề xuất, sửa đề xuất nháp hoặc bị từ chối; nhập và sửa định mức (tay, Excel), ngưỡng cảnh
// báo theo dự án; sổ kho theo vật tư; truy vết phiếu về đơn mua và đề xuất (bài kiểm thử 7); bảng vật tư cấp hộ thầu phụ (bài 6);
// cấu hình mua hàng; công nợ nhà cung cấp toàn công ty; bản quét hóa đơn nhà cung cấp.
// Giao diện KHÔNG tự tính tồn, giá, định mức, công nợ: mọi số là số máy chủ trả về; quyền và che giá do máy chủ quyết định (bài 8).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { SteelLine } from '../stock/SteelLine';
import { BranchDecisionGate } from '../approvals/BranchDecision';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, Status, useLoad, usePermission, type Me } from '../components/common';
import { Button, Card, CheckInput, Collapsible, DataTable, DateInput, Field, Notice, SelectInput, StatusBadge, Table, TextInput, type Column } from '../components/ui';
import { type WbsNode } from '../diary/model';
import { formatDate, formatMoney, formatQuantity, formatRateBp, label } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';
import {
  bpToInput,
  EMPTY_FREE_RECEIPT_FORM,
  ledgerPath,
  NORM_BASIS_LABELS,
  orderToEditForm,
  purchasingConfigToForm,
  requisitionToForm,
  supplierAgingLabel,
  toApprovePayload,
  toFreeReceiptPayload,
  toNormPayload,
  toNormSettingPayload,
  toOrderEditPayload,
  toPricePayload,
  toPurchasingConfigPayload,
  toRequisitionPayload,
  toVoucherEditPayload,
  VOUCHER_KIND_LABELS,
  voucherToEditForm,
  type FreeReceiptForm,
  type LedgerReport,
  type Material,
  type NormImportResult,
  type NormList,
  type NormSetting,
  type OrderForm,
  type PurchaseOrder,
  type PurchasingConfig,
  type PurchasingConfigForm,
  type Requisition,
  type RequisitionForm,
  type SuppliedReport,
  type Supplier,
  type SupplierDebtReport,
  type SupplierDebtRow,
  type TraceReport,
  type TraceSource,
  type Voucher,
  type VoucherEditForm as VoucherEditState,
  type Warehouse,
} from '../stock/model';
import { goTo } from './CreateForms';
import { BoqContractSelect, BoqLineSelect, RequisitionLineLinks, useBoqChoices } from './StockBoq';

const dong = (value: string | null | undefined) => (value === null || value === undefined ? '—' : `${formatMoney(value)} đ`);

// ---------------------------------------------------------------- Sửa đơn mua nháp

/** Sửa đơn mua còn nháp (kể cả đơn bị trả lại): nhà cung cấp, ngày, thuế, số lượng và đơn giá từng dòng; xóa trống số lượng là bỏ dòng. */
export function OrderEditForm({ order, onDone }: { order: PurchaseOrder; onDone: () => void }) {
  const suppliers = useLoad(() => api.get<Supplier[]>('/nha-cung-cap'), []);
  const [form, setForm] = useState<OrderForm>(() => orderToEditForm(order));
  const set = (change: Partial<OrderForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (id: string, change: Partial<{ soLuong: string; donGia: string }>) => setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { soLuong: '', donGia: '' }), ...change } } }));
  return (
    <Collapsible title="Sửa đơn mua nháp">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Nhà cung cấp của đơn" value={form.nhaCungCapId} onChange={(e) => set({ nhaCungCapId: e.target.value })}>
            {!(suppliers.data ?? []).some((s) => s.id === order.nhaCungCapId) && <option value={order.nhaCungCapId}>{order.nhaCungCap}</option>}
            {(suppliers.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.ten}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Ngày đơn mua (sửa)" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          <TextInput label="Thuế suất GTGT của đơn (%)" inputMode="decimal" value={form.thueSuat} onChange={(e) => set({ thueSuat: e.target.value })} hint="Để trống nếu đơn không tính thuế." />
          <DateInput label="Ngày giao dự kiến (sửa)" value={form.ngayGiaoDuKien} onChange={(e) => set({ ngayGiaoDuKien: e.target.value })} />
          <TextInput label="Điều khoản thanh toán (sửa)" value={form.dieuKhoanThanhToan} onChange={(e) => set({ dieuKhoanThanhToan: e.target.value })} />
        </div>
        <div className="ui-dong-lap" role="group" aria-label={`Sửa các dòng của đơn ${order.so}`}>
          {order.dong.map((d) => (
            <div key={d.id}>
              <strong>{d.tenVatTu}</strong> <span className="ui-chu-phu">theo đề xuất {d.soDeXuat ?? '—'}</span>
              <div className="ui-luoi-o">
                <TextInput label={`Sửa số lượng mua ${d.tenVatTu}`} inputMode="decimal" value={form.dong[d.id]?.soLuong ?? ''} onChange={(e) => setLine(d.id, { soLuong: e.target.value })} hint={`Đơn vị: ${d.donVi}. Xóa trống để bỏ dòng này khỏi đơn.`} />
                <TextInput label={`Sửa đơn giá ${d.tenVatTu}`} inputMode="numeric" value={form.dong[d.id]?.donGia ?? ''} onChange={(e) => setLine(d.id, { donGia: e.target.value })} hint="Đồng, chưa thuế." />
              </div>
            </div>
          ))}
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/don-mua/${order.id}`, toOrderEditPayload(order, form))} onDone={onDone}>
            Lưu đơn mua đã sửa
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Phần mềm tính lại thành tiền, thuế, bậc duyệt. Muốn thêm dòng đề xuất khác: lập đơn mua mới.</span>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Sửa phiếu kho nháp, ghi đơn giá

/** Sửa phiếu kho còn nháp: ngày, số chứng từ, lý do, số lượng và số lô từng dòng. Phiếu đã ghi sổ không sửa được. */
export function VoucherEditForm({ v, onDone }: { v: Voucher; onDone: () => void }) {
  const [form, setForm] = useState<VoucherEditState>(() => voucherToEditForm(v));
  const set = (change: Partial<VoucherEditState>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (id: string, change: Partial<{ soLuong: string; soLo: string; dongBoqKey: string }>) => setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { soLuong: '', soLo: '' }), ...change } } }));
  // M9-8: phiếu xuất nháp gắn hoặc đổi được dòng BOQ của từng dòng (phiếu loại khác không gắn dòng BOQ, không tải gì).
  const isIssue = v.loai === 'PHIEU_XUAT';
  const boq = useBoqChoices(isIssue ? v.projectId : null, form.ngay);
  const quantityLabel = v.loai === 'KIEM_KE' ? 'số đếm được' : 'số lượng';
  return (
    <Collapsible title="Sửa phiếu nháp">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <DateInput label="Ngày phiếu (sửa)" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          {v.loai === 'PHIEU_NHAP' && <TextInput label="Số chứng từ (sửa)" value={form.soChungTu} onChange={(e) => set({ soChungTu: e.target.value })} />}
          <TextInput label="Lý do, giải trình (sửa)" value={form.lyDo} onChange={(e) => set({ lyDo: e.target.value })} />
          {isIssue && <BoqContractSelect choices={boq} />}
        </div>
        <div className="ui-dong-lap" role="group" aria-label={`Sửa các dòng của phiếu ${v.soPhieu}`}>
          {v.dong.map((d) => (
            <div key={d.id} className="ui-luoi-o">
              <TextInput label={`Sửa ${quantityLabel} ${d.tenVatTu}`} inputMode="text" value={form.dong[d.id]?.soLuong ?? ''} onChange={(e) => setLine(d.id, { soLuong: e.target.value })} hint={`Đơn vị: ${d.donVi}. Xóa trống để bỏ dòng.`} />
              {v.loai === 'PHIEU_NHAP' && <TextInput label={`Sửa số lô ${d.tenVatTu}`} value={form.dong[d.id]?.soLo ?? ''} onChange={(e) => setLine(d.id, { soLo: e.target.value })} />}
              {isIssue && <BoqLineSelect label={`Sửa dòng BOQ ${d.tenVatTu}`} value={form.dong[d.id]?.dongBoqKey ?? d.dongBoqKey ?? ''} onChange={(dongBoqKey) => setLine(d.id, { dongBoqKey })} choices={boq} materialId={d.vatTuId} purpose="XUAT" />}
            </div>
          ))}
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/phieu-kho/${v.id}`, toVoucherEditPayload(v, form))} onDone={onDone}>
            Lưu phiếu đã sửa
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">
            Muốn đổi kho nhận, người nhận, đơn mua hoặc thêm vật tư: xóa nháp rồi lập phiếu mới.{v.loai === 'PHIEU_XUAT' ? ' Sửa phiếu xuất thì việc duyệt vượt định mức (nếu đã có) phải duyệt lại.' : ''}
          </span>
        </div>
      </form>
    </Collapsible>
  );
}

/** Ghi đơn giá cho phiếu nháp không theo đơn mua (người có quyền xem giá kho): thủ kho lập phiếu không giá, phòng vật tư hoặc kế toán ghi giá. */
export function VoucherPriceForm({ v, onDone }: { v: Voucher; onDone: () => void }) {
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(v.dong.map((d) => [d.id, d.donGia ?? ''])));
  return (
    <Collapsible title="Ghi đơn giá cho phiếu">
      {v.dong.some((d) => !d.coDonGia) && <Notice passive tone="cho">Phiếu còn dòng chưa có đơn giá: phải ghi đủ đơn giá rồi mới ghi sổ được.</Notice>}
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          {v.dong.map((d) => (
            <TextInput key={d.id} label={`Đơn giá nhập ${d.tenVatTu}`} inputMode="numeric" value={prices[d.id] ?? ''} onChange={(e) => setPrices({ ...prices, [d.id]: e.target.value })} hint={`Đồng trên một ${d.donVi}. Số lượng ${formatQuantity(d.soLuong)}.`} />
          ))}
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/phieu-kho/${v.id}/gia`, toPricePayload(v, prices))} onDone={onDone}>
            Ghi đơn giá
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Giá trị nhập kho do phần mềm tính khi ghi sổ.</span>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Phiếu nhập không theo đơn mua

/** Nhập kho không theo đơn mua: hàng chủ đầu tư cấp, hàng nhận lại, tồn đầu kỳ… Phải ghi lý do; ô đơn giá chỉ có với người được ghi giá. */
export function FreeReceiptFormCard({ projectId, warehouse }: { projectId: string; warehouse: Warehouse }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canPrice = me.data ? canDo(me.data, 'KHO_XEM_GIA', projectId) : false;
  // Danh sách nhà cung cấp chỉ mở cho người làm mua hàng, công nợ: thủ kho không gọi (máy chủ sẽ từ chối).
  const canPickSupplier = me.data ? (['DON_MUA_LAP', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM'] as const).some((p) => canDo(me.data!, p, 'BAT_KY')) : false;
  const suppliers = useLoad(() => (canPickSupplier ? api.get<Supplier[]>('/nha-cung-cap') : Promise.resolve([] as Supplier[])), [canPickSupplier]);
  const materials = useLoad(() => api.get<Material[]>('/vat-tu'), []);
  const [form, setForm] = useState<FreeReceiptForm>(EMPTY_FREE_RECEIPT_FORM);
  const set = (change: Partial<FreeReceiptForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (i: number, change: Partial<FreeReceiptForm['dong'][number]>) => set({ dong: form.dong.map((d, j) => (j === i ? { ...d, ...change } : d)) });
  return (
    <Collapsible title="Nhập kho không theo đơn mua">
      <Notice passive>Dùng cho hàng không qua đơn mua của công trình: chủ đầu tư cấp, nhận lại, tồn đầu kỳ. Hàng mua thì nhập theo đơn mua để đối chiếu được với hóa đơn.</Notice>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <DateInput label="Ngày nhập (không theo đơn)" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          <TextInput label="Lý do, nguồn hàng" value={form.lyDo} onChange={(e) => set({ lyDo: e.target.value })} hint="Bắt buộc: vì sao không nhập theo đơn mua." />
          <TextInput label="Số chứng từ giao nhận" value={form.soChungTu} onChange={(e) => set({ soChungTu: e.target.value })} />
          {canPickSupplier && (
            <SelectInput label="Bên giao hàng (nếu có)" value={form.nhaCungCapId} onChange={(e) => set({ nhaCungCapId: e.target.value })}>
              <option value="">Không ghi</option>
              {(suppliers.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.ten}
                </option>
              ))}
            </SelectInput>
          )}
        </div>
        <div className="ui-dong-lap">
          <strong>Vật tư nhập</strong>
          {form.dong.map((d, i) => (
            <div key={i} className="ui-luoi-o">
              <SelectInput label={`Vật tư nhập ${i + 1}`} value={d.vatTuId} onChange={(e) => setLine(i, { vatTuId: e.target.value })}>
                <option value="">Chọn vật tư</option>
                {(materials.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.ma} — {m.ten} ({m.donVi})
                  </option>
                ))}
              </SelectInput>
              {!d.theoMet && <TextInput label={`Số lượng nhập ${i + 1}`} inputMode="decimal" value={d.soLuong} onChange={(e) => setLine(i, { soLuong: e.target.value })} />}
              <SteelLine index={i + 1} material={materials.data?.find((m) => m.id === d.vatTuId)} line={d} onChange={(change) => setLine(i, change)} />
              <TextInput label={`Số lô nhập ${i + 1}`} value={d.soLo} onChange={(e) => setLine(i, { soLo: e.target.value })} />
              {canPrice && <TextInput label={`Đơn giá nhập ${i + 1}`} inputMode="numeric" value={d.donGia} onChange={(e) => setLine(i, { donGia: e.target.value })} hint="Đồng. Để trống: ghi giá sau." />}
            </div>
          ))}
          <Button variant="phu" onClick={() => set({ dong: [...form.dong, { vatTuId: '', soLuong: '', soLo: '', donGia: '' }] })}>
            Thêm dòng vật tư nhập
          </Button>
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/kho/${warehouse.id}/phieu`, toFreeReceiptPayload(form, canPrice))} onDone={(created) => goTo(`phieu-kho/${(created as { id: string }).id}`)}>
            Lập phiếu nhập không theo đơn
          </ActionButton>
          {!canPrice && <span className="ui-chu-phu ui-chu-nho">Bạn lập phiếu không có giá; phòng vật tư hoặc kế toán ghi đơn giá rồi phiếu mới ghi sổ được.</span>}
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Đề xuất: duyệt từng dòng, sửa

/** Duyệt ít hơn số đề xuất ở từng dòng (0 = không duyệt dòng đó). Để trống là duyệt đủ. */
export function RequisitionApproveForm({ r, onDone }: { r: Requisition; onDone: () => void }) {
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  return (
    <Collapsible title="Duyệt theo số lượng từng dòng">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          {r.dong.map((d) => (
            <TextInput key={d.id} label={`Số lượng duyệt ${d.tenVatTu}`} inputMode="decimal" value={quantities[d.id] ?? ''} onChange={(e) => setQuantities({ ...quantities, [d.id]: e.target.value })} hint={`Đề xuất ${formatQuantity(d.soLuong)} ${d.donVi}. Để trống: duyệt đủ. Ghi 0: không duyệt dòng này.`} />
          ))}
          <TextInput label="Ý kiến người duyệt" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="ui-thanh">
          {/* M32-2b: cấp đang chờ là song song → duyệt theo số đã ghi qua hộp nhánh (nhánh, việc kiểm gửi kèm số lượng). */}
          <BranchDecisionGate
            loai="DE_XUAT_VAT_TU"
            chungTuId={r.id}
            canReturn={false}
            label="Duyệt theo số đã ghi (theo nhánh)"
            note="Duyệt theo số lượng đã ghi ở từng dòng của form; dòng để trống là duyệt đủ, ghi 0 là không duyệt dòng đó."
            send={(_d, extra, yKien) => api.post(`/de-xuat-vat-tu/${r.id}/duyet`, { ...toApprovePayload(r, quantities, yKien || note), ...extra })}
            onDone={onDone}
          >
            <ActionButton action={async () => api.post(`/de-xuat-vat-tu/${r.id}/duyet`, toApprovePayload(r, quantities, note))} onDone={onDone} confirm="Duyệt đề xuất theo số lượng đã ghi ở từng dòng?">
              Duyệt theo số đã ghi
            </ActionButton>
          </BranchDecisionGate>
          <span className="ui-chu-phu ui-chu-nho">Không duyệt quá số đề xuất. Phòng vật tư chỉ mua được trong số đã duyệt.</span>
        </div>
      </form>
    </Collapsible>
  );
}

/** Sửa đề xuất còn nháp hoặc bị từ chối (sửa xong về nháp để gửi lại). Chỉ người lập sửa được — máy chủ kiểm tra. */
export function RequisitionEditForm({ r, onDone, projectId = null }: { r: Requisition; onDone: () => void; projectId?: string | null }) {
  const materials = useLoad(() => api.get<Material[]>('/vat-tu'), []);
  const [form, setForm] = useState<RequisitionForm>(() => requisitionToForm(r));
  // M9-8: sửa được hạng mục và dòng BOQ của từng dòng (đề xuất lập trước đây chưa gắn dòng BOQ thì gắn bổ sung ở đây).
  const wbs = useLoad(() => (projectId ? api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]) : Promise.resolve([] as WbsNode[])), [projectId]);
  const boq = useBoqChoices(projectId, form.ngay);
  const set = (change: Partial<RequisitionForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (i: number, change: Partial<RequisitionForm['dong'][number]>) => set({ dong: form.dong.map((d, j) => (j === i ? { ...d, ...change } : d)) });
  return (
    <Collapsible title={r.trangThai === 'TU_CHOI' ? 'Sửa đề xuất bị từ chối để gửi lại' : 'Sửa đề xuất nháp'}>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <DateInput label="Ngày đề xuất (sửa)" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
          <TextInput label="Ghi chú (sửa)" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
          <TextInput label="Giải trình (sửa)" value={form.giaiTrinh} onChange={(e) => set({ giaiTrinh: e.target.value })} hint="Bắt buộc khi đề xuất vượt nhu cầu theo định mức." />
          {projectId && <BoqContractSelect choices={boq} />}
        </div>
        <div className="ui-dong-lap">
          {form.dong.map((d, i) => (
            <div key={i} className="ui-luoi-o">
              <SelectInput label={`Sửa vật tư ${i + 1}`} value={d.vatTuId} onChange={(e) => setLine(i, { vatTuId: e.target.value })}>
                <option value="">Bỏ dòng này</option>
                {!(materials.data ?? []).some((m) => m.id === d.vatTuId) && d.vatTuId && <option value={d.vatTuId}>{r.dong.find((x) => x.vatTuId === d.vatTuId)?.tenVatTu ?? 'Vật tư đang chọn'}</option>}
                {(materials.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.ma} — {m.ten} ({m.donVi})
                  </option>
                ))}
              </SelectInput>
              <TextInput label={`Sửa số lượng ${i + 1}`} inputMode="decimal" value={d.soLuong} onChange={(e) => setLine(i, { soLuong: e.target.value })} hint="Bỏ dòng: chọn “Bỏ dòng này” và xóa trống số lượng." />
              <DateInput label={`Sửa ngày cần ${i + 1}`} value={d.ngayCan} onChange={(e) => setLine(i, { ngayCan: e.target.value })} />
              {projectId && <RequisitionLineLinks edit index={i} line={d} onChange={(change) => setLine(i, change)} wbs={wbs.data ?? []} boq={boq} />}
            </div>
          ))}
          <Button variant="phu" onClick={() => set({ dong: [...form.dong, { vatTuId: '', soLuong: '', ngayCan: '' }] })}>
            Thêm dòng đề xuất
          </Button>
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/de-xuat-vat-tu/${r.id}`, toRequisitionPayload(form))} onDone={onDone}>
            Lưu đề xuất đã sửa
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Chỉ người lập đề xuất sửa được. Lưu xong đề xuất về trạng thái nháp, bấm Gửi duyệt để gửi lại.</span>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Định mức: nhập tay, nhập Excel, ngưỡng cảnh báo

interface VersionRow {
  id: string;
  seq: number;
  kind: string;
  number: string | null;
  status: string;
}
const versionText = (v: VersionRow) => `${v.kind === 'GOC' ? 'Bản gốc' : `Phụ lục ${v.number ?? v.seq}`} — ${label(v.status)}`;

/** Nhập và sửa định mức vật tư theo dòng BOQ của một phiên bản hợp đồng: từng dòng trên màn hình hoặc cả bảng từ tệp Excel. Không có giá. */
export function NormEditor({ contractId, onChange }: { contractId: string; onChange: () => void }) {
  const contract = useLoad(() => api.get<{ versions: VersionRow[] }>(`/hop-dong/${contractId}`), [contractId]);
  const [picked, setPicked] = useState('');
  const versions = (contract.data?.versions ?? []).filter((v) => v.status !== 'HUY');
  // Mặc định: phiên bản đang hiệu lực mới nhất (nếu chưa có thì phiên bản mới nhất).
  const fallback = [...versions].reverse().find((v) => v.status === 'HIEU_LUC') ?? versions.at(-1);
  const versionId = picked || fallback?.id || '';
  return (
    <Collapsible title="Nhập, sửa định mức vật tư">
      <Status state={contract}>
        {() =>
          !versionId ? (
            <p className="ui-chu-phu">Hợp đồng chưa có phiên bản nào để ghi định mức.</p>
          ) : (
            <>
              <div className="ui-luoi-o">
                <SelectInput label="Ghi định mức cho phiên bản" value={versionId} onChange={(e) => setPicked(e.target.value)} hint="Phụ lục không ghi lại thì kế thừa định mức của phiên bản trước.">
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {versionText(v)}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <NormVersionEditor key={versionId} versionId={versionId} onChange={onChange} />
            </>
          )
        }
      </Status>
    </Collapsible>
  );
}

function NormVersionEditor({ versionId, onChange }: { versionId: string; onChange: () => void }) {
  const norms = useLoad(() => api.get<NormList>(`/phien-ban/${versionId}/dinh-muc`), [versionId]);
  const materials = useLoad(() => api.get<Material[]>('/vat-tu'), []);
  const [form, setForm] = useState({ dongBoqKey: '', vatTuId: '', dinhMuc: '' });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<NormImportResult | null>(null);
  const done = () => {
    norms.reload();
    onChange();
  };
  const upload = (commit: boolean) => {
    if (!file) return Promise.reject(new Error('Chưa chọn tệp Excel.'));
    const body = new FormData();
    body.append('tep', file);
    return api.upload<NormImportResult>(`/phien-ban/${versionId}/dinh-muc/nhap-excel${commit ? '?ghi=1' : ''}`, body);
  };
  type Row = { dongBoqKey: string; dongBoq: string; vatTuId: string; vatTu: string; dinhMuc: string; nhuCau: string; rieng: boolean };
  const columns: Column<Row>[] = [
    { key: 'dong', header: 'Dòng BOQ', wide: true, render: (r) => r.dongBoq },
    { key: 'vat-tu', header: 'Vật tư', render: (r) => r.vatTu },
    { key: 'dinh-muc', header: 'Định mức', numeric: true, render: (r) => r.dinhMuc.replace('.', ',') },
    { key: 'nhu-cau', header: 'Nhu cầu', numeric: true, render: (r) => formatQuantity(r.nhuCau) },
    { key: 'nguon', header: 'Ghi ở', render: (r) => (r.rieng ? <StatusBadge tone="tin">Phiên bản này</StatusBadge> : <StatusBadge tone="nhap">Kế thừa</StatusBadge>) },
    {
      key: 'thao-tac',
      header: 'Thao tác',
      render: (r) => (
        <>
          <Button variant="chu" small onClick={() => setForm({ dongBoqKey: r.dongBoqKey, vatTuId: r.vatTuId, dinhMuc: r.dinhMuc.replace('.', ',') })}>
            Sửa
          </Button>{' '}
          {r.rieng && (
            <ActionButton variant="chu" small action={() => api.put(`/phien-ban/${versionId}/dinh-muc`, { nguon: 'Bỏ trên màn hình', dong: [{ dongBoqKey: r.dongBoqKey, vatTuId: r.vatTuId, dinhMuc: null }] })} onDone={done} confirm="Bỏ định mức riêng của phiên bản này? Nếu phiên bản trước có định mức thì sẽ kế thừa lại.">
              Bỏ
            </ActionButton>
          )}
        </>
      ),
    },
  ];
  return (
    <Status state={norms}>
      {(list) => {
        const rows: Row[] = list.dong.flatMap((l) => l.vatTu.map((m) => ({ dongBoqKey: l.dongBoqKey, dongBoq: `${l.ma ? `${l.ma} — ` : ''}${l.noiDung}`, vatTuId: m.vatTuId, vatTu: `${m.tenVatTu} (${m.donVi})`, dinhMuc: m.dinhMuc, nhuCau: m.nhuCau, rieng: m.cuaPhienBanNay })));
        return (
          <>
            <form onSubmit={(e) => e.preventDefault()}>
              <div className="ui-luoi-o">
                <SelectInput label="Dòng BOQ ghi định mức" value={form.dongBoqKey} onChange={(e) => setForm({ ...form, dongBoqKey: e.target.value })}>
                  <option value="">Chọn dòng BOQ</option>
                  {list.dong.map((l) => (
                    <option key={l.dongBoqKey} value={l.dongBoqKey}>
                      {l.ma ? `${l.ma} — ` : ''}
                      {l.noiDung} ({formatQuantity(l.khoiLuong)} {l.donVi})
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Vật tư của định mức" value={form.vatTuId} onChange={(e) => setForm({ ...form, vatTuId: e.target.value })}>
                  <option value="">Chọn vật tư</option>
                  {(materials.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.ma} — {m.ten} ({m.donVi})
                    </option>
                  ))}
                </SelectInput>
                <TextInput label="Định mức trên một đơn vị khối lượng" inputMode="decimal" value={form.dinhMuc} onChange={(e) => setForm({ ...form, dinhMuc: e.target.value })} hint="Ví dụ 0,35 (tối đa 6 chữ số lẻ). Ghi 0: dòng này không dùng vật tư đó nữa." />
                <ActionButton
                  action={async () => api.put(`/phien-ban/${versionId}/dinh-muc`, toNormPayload(form))}
                  onDone={() => {
                    setForm({ dongBoqKey: '', vatTuId: '', dinhMuc: '' });
                    done();
                  }}
                >
                  Ghi định mức
                </ActionButton>
              </div>
            </form>
            <DataTable caption="Định mức của phiên bản đang chọn" columns={columns} rows={rows} rowKey={(r) => `${r.dongBoqKey}:${r.vatTuId}`} empty={{ title: 'Phiên bản này chưa có định mức nào.', hint: 'Ghi từng dòng ở trên, hoặc nhập cả bảng từ tệp Excel bên dưới.' }} />
            <Card title="Nhập định mức từ tệp Excel">
              <p className="ui-chu-phu ui-chu-nho">Tệp cần ba cột: “Mã công việc” (mã dòng BOQ), “Mã vật tư”, “Định mức”. Luôn đọc thử trước; còn lỗi ở bất kỳ dòng nào thì không ghi dòng nào.</p>
              <div className="ui-thanh">
                <Field label="Tệp Excel định mức">
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={(e) => {
                      setFile(e.target.files?.[0] ?? null);
                      setPreview(null);
                    }}
                  />
                </Field>
                <ActionButton variant="phu" action={() => upload(false)} onDone={(result) => setPreview(result as NormImportResult)}>
                  Đọc thử tệp
                </ActionButton>
                {preview && preview.loi.length === 0 && !preview.daGhi && (
                  <ActionButton
                    action={() => upload(true)}
                    onDone={(result) => {
                      setPreview(result as NormImportResult);
                      done();
                    }}
                    confirm={`Ghi ${preview.soCapDinhMuc} định mức từ tệp vào phiên bản này?`}
                  >
                    Ghi định mức từ tệp
                  </ActionButton>
                )}
              </div>
              {preview && (
                <Notice passive tone={preview.loi.length ? 'loi' : preview.daGhi ? 'dat' : 'tin'} title={preview.daGhi ? 'Đã ghi định mức từ tệp' : preview.loi.length ? 'Tệp còn lỗi, chưa ghi được' : 'Đọc thử xong, chưa ghi'}>
                  <p>
                    Trang tính “{preview.trangTinh}”: đọc {preview.soDongDoc} dòng, được {preview.soCapDinhMuc} cặp dòng BOQ – vật tư.
                  </p>
                  {preview.loi.length > 0 && (
                    <ul className="ui-ds-gon" aria-label="Lỗi của tệp định mức">
                      {preview.loi.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  )}
                </Notice>
              )}
            </Card>
          </>
        );
      }}
    </Status>
  );
}

/** Ngưỡng cảnh báo vượt định mức và cơ sở so sánh của dự án (người có quyền duyệt xuất vượt định mức sửa). */
export function NormSettingForm({ projectId, current, onDone }: { projectId: string; current: NormSetting; onDone: () => void }) {
  const [form, setForm] = useState({ canhBao: bpToInput(current.mucCanhBaoPhanVan), canDuyet: bpToInput(current.mucCanDuyetPhanVan), coSo: current.coSo as string });
  return (
    <Collapsible title="Ngưỡng cảnh báo vượt định mức của dự án">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <TextInput label="Mức cảnh báo (%)" inputMode="decimal" value={form.canhBao} onChange={(e) => setForm({ ...form, canhBao: e.target.value })} hint="Lũy kế xuất vượt mức này so với số được phép dùng thì cảnh báo." />
        <TextInput label="Mức cần duyệt (%)" inputMode="decimal" value={form.canDuyet} onChange={(e) => setForm({ ...form, canDuyet: e.target.value })} hint="Vượt mức này thì phải có người duyệt mới xuất được." />
        <SelectInput label="Số được phép dùng tính theo" value={form.coSo} onChange={(e) => setForm({ ...form, coSo: e.target.value })}>
          {Object.entries(NORM_BASIS_LABELS).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </SelectInput>
        <ActionButton action={async () => api.put(`/du-an/${projectId}/kho/cau-hinh-dinh-muc`, toNormSettingPayload(form))} onDone={onDone}>
          Lưu ngưỡng
        </ActionButton>
      </form>
      <p className="ui-chu-phu ui-chu-nho">{current.laMacDinh ? 'Dự án đang dùng giá trị mặc định (100% và 105%), chờ 368 chốt.' : 'Dự án đang dùng ngưỡng riêng.'} Thay đổi có lưu vết người sửa.</p>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Sổ kho (thẻ kho) theo vật tư

/** Sổ kho của một kho: từng bút toán nhập, xuất theo thứ tự ghi sổ kèm tồn sau bút toán; lọc theo vật tư và khoảng ngày. */
export function StockLedger({ warehouse }: { warehouse: Warehouse }) {
  const materials = useLoad(() => api.get<Material[]>('/vat-tu'), []);
  const [filter, setFilter] = useState({ vatTuId: '', tu: '', den: '' });
  const [report, setReport] = useState<LedgerReport | null>(null);
  type Row = LedgerReport['dong'][number];
  const columns = (hidden: boolean, one: boolean): Column<Row>[] => [
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'phieu', header: 'Phiếu', render: (r) => <a href={href(`phieu-kho/${r.phieuId}`)}>{r.soPhieu || '—'}</a> },
    { key: 'loai', header: 'Loại', render: (r) => `${r.loaiPhieu ? VOUCHER_KIND_LABELS[r.loaiPhieu] : '—'}${r.phieuCuaKhoKhac ? ' (từ kho khác)' : ''}` },
    ...(one ? [] : ([{ key: 'vat-tu', header: 'Vật tư', wide: true, render: (r) => `${r.maVatTu} — ${r.tenVatTu}` }] satisfies Column<Row>[])),
    { key: 'so-luong', header: 'Nhập (+), xuất (−)', numeric: true, render: (r) => (r.soLuong.startsWith('-') ? `−${formatQuantity(r.soLuong.slice(1))}` : `+${formatQuantity(r.soLuong)}`) },
    { key: 'ton', header: 'Tồn sau', numeric: true, render: (r) => `${formatQuantity(r.tonSau)} ${r.donVi}` },
    ...(hidden
      ? []
      : ([
          { key: 'gia-tri', header: 'Giá trị (đồng)', numeric: true, render: (r) => formatMoney(r.giaTri) },
          { key: 'gia-tri-ton', header: 'Giá trị tồn sau (đồng)', numeric: true, render: (r) => formatMoney(r.giaTriTonSau) },
          { key: 'binh-quan', header: 'Giá bình quân sau (đồng)', numeric: true, render: (r) => formatMoney(r.giaBinhQuanSau) },
        ] satisfies Column<Row>[])),
  ];
  return (
    <Collapsible title="Sổ kho theo vật tư">
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <SelectInput label="Vật tư xem sổ" value={filter.vatTuId} onChange={(e) => setFilter({ ...filter, vatTuId: e.target.value })}>
          <option value="">Tất cả vật tư</option>
          {(materials.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.ma} — {m.ten}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Từ ngày" value={filter.tu} onChange={(e) => setFilter({ ...filter, tu: e.target.value })} />
        <DateInput label="Đến ngày" value={filter.den} onChange={(e) => setFilter({ ...filter, den: e.target.value })} />
        <ActionButton variant="phu" action={async () => api.get<LedgerReport>(ledgerPath(warehouse.id, filter))} onDone={(result) => setReport(result as LedgerReport)}>
          Xem sổ kho
        </ActionButton>
      </form>
      {report && (
        <>
          <DataTable caption={`Sổ kho ${warehouse.ten}`} columns={columns(report.daCheGia, Boolean(filter.vatTuId))} rows={report.dong} rowKey={(r) => String(r.thuTu)} empty={{ title: 'Không có bút toán nào trong khoảng đã chọn.', hint: 'Sổ kho chỉ có bút toán của phiếu đã ghi sổ.' }} />
          <p className="ui-chu-phu ui-chu-nho">Sổ kho chỉ thêm bút toán, không sửa đè. Tồn sau luôn tính từ đầu sổ.{report.daCheGia ? ' Giá trị chỉ hiện với người được cấp quyền xem giá kho.' : ''}</p>
        </>
      )}
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Truy vết phiếu kho về đơn mua và đề xuất (bài kiểm thử 7)

function TraceList({ sources, projectId, canSeeOrder }: { sources: TraceSource[]; projectId: string | null; canSeeOrder: boolean }) {
  if (sources.length === 0) return <p className="ui-chu-phu">Không tìm thấy phiếu nhập nguồn (hàng có thể từ kiểm kê, điều chỉnh).</p>;
  return (
    <ul className="ui-ds-gon">
      {sources.map((s) =>
        s.loai === 'PHIEU_NHAP' ? (
          <li key={s.phieuNhap.id + (s.donMua?.id ?? '')}>
            Phiếu nhập <a href={href(`phieu-kho/${s.phieuNhap.id}`)}>{s.phieuNhap.soPhieu}</a> ngày {formatDate(s.phieuNhap.ngay)}, {formatQuantity(s.phieuNhap.soLuong)}
            {s.phieuNhap.soLo ? `, lô ${s.phieuNhap.soLo}` : ''}
            {s.phieuNhap.nhaCungCap ? `, ${s.phieuNhap.nhaCungCap}` : ''}
            {s.donMua ? (
              <>
                {' ← đơn mua '}
                {canSeeOrder && projectId ? <a href={href(`du-an/${projectId}/kho/don-mua/${s.donMua.id}`)}>{s.donMua.so}</a> : s.donMua.so}
              </>
            ) : (
              ' ← không theo đơn mua'
            )}
            {s.deXuat && (
              <>
                {' ← đề xuất '}
                {projectId ? <a href={href(`du-an/${projectId}/kho/de-xuat/${s.deXuat.id}`)}>{s.deXuat.so}</a> : s.deXuat.so} ngày {formatDate(s.deXuat.ngay)}
              </>
            )}
          </li>
        ) : s.ngoaiPhamVi ? (
          <li key={s.phieuDieuChuyen.id}>
            Điều chuyển {s.phieuDieuChuyen.soPhieu} ngày {formatDate(s.phieuDieuChuyen.ngay)}, {formatQuantity(s.phieuDieuChuyen.soLuong)} từ kho khác (kho công ty hoặc kho của dự án khác). Phiếu nhập, đơn mua, đề xuất ở kho đi chỉ người xem được kho đó mới truy tiếp.
          </li>
        ) : (
          <li key={s.phieuDieuChuyen.id}>
            Điều chuyển <a href={href(`phieu-kho/${s.phieuDieuChuyen.id}`)}>{s.phieuDieuChuyen.soPhieu}</a> ngày {formatDate(s.phieuDieuChuyen.ngay)}, {formatQuantity(s.phieuDieuChuyen.soLuong)} từ kho khác:
            <TraceList sources={s.nguon} projectId={projectId} canSeeOrder={canSeeOrder} />
          </li>
        ),
      )}
    </ul>
  );
}

/** Truy vết một phiếu kho ngược về phiếu nhập, đơn mua và đề xuất gốc. Không có giá. */
export function VoucherTrace({ v }: { v: Voucher }) {
  const [report, setReport] = useState<TraceReport | null>(null);
  const canSeeOrder = usePermission('DON_MUA_XEM', v.projectId);
  return (
    <Card title="Truy vết nguồn gốc vật tư">
      <div className="ui-thanh">
        <ActionButton variant="phu" action={() => api.get<TraceReport>(`/phieu-kho/${v.id}/truy-vet`)} onDone={(result) => setReport(result as TraceReport)}>
          Truy vết về đơn mua, đề xuất
        </ActionButton>
      </div>
      {report && (
        <>
          {report.phieuXuatGoc && (
            <p>
              Phiếu hoàn này truy theo phiếu xuất gốc <a href={href(`phieu-kho/${report.phieuXuatGoc.id}`)}>{report.phieuXuatGoc.soPhieu}</a>.
            </p>
          )}
          {report.dong.map((d) => (
            <div key={d.dongId} role="group" aria-label={`Nguồn của ${d.tenVatTu}`}>
              <strong>
                {d.tenVatTu} — {formatQuantity(d.soLuong)}
                {d.soLo ? ` (lô ${d.soLo})` : ''}
              </strong>
              <TraceList sources={d.nguon} projectId={v.projectId} canSeeOrder={canSeeOrder} />
            </div>
          ))}
          {v.loai !== 'PHIEU_NHAP' && <p className="ui-chu-phu ui-chu-nho">Sổ kho tính giá bình quân, không gắn từng đơn vị hàng với một lần nhập: đây là các nguồn CÓ THỂ của vật tư, lần nhập mới nhất trước. Ghi số lô khi nhập và xuất thì truy được đúng lô.</p>}
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Vật tư cấp hộ thầu phụ (bài kiểm thử 6)

/** Bảng vật tư cấp hộ của một hợp đồng giao thầu: từng phiếu xuất, giá trị, đã khấu trừ ở kỳ thanh toán nào, còn chưa khấu trừ. */
export function SuppliedMaterials({ projectId }: { projectId: string }) {
  const contracts = useLoad(() => api.get<{ id: string; number: string; direction: string }[]>(`/du-an/${projectId}/hop-dong`), [projectId]);
  const subcontracts = (contracts.data ?? []).filter((c) => c.direction === 'GIAO_THAU');
  const [contractId, setContractId] = useState('');
  const report = useLoad(() => (contractId ? api.get<SuppliedReport>(`/hop-dong/${contractId}/cap-ho`) : Promise.resolve(null)), [contractId]);
  type Row = SuppliedReport['phieu'][number];
  const columns: Column<Row>[] = [
    { key: 'phieu', header: 'Phiếu xuất', render: (r) => <a href={href(`phieu-kho/${r.phieuKhoId}`)}>{r.soPhieu}</a> },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'xuat', header: 'Giá trị xuất', numeric: true, render: (r) => formatMoney(r.giaTriXuat) },
    { key: 'hoan', header: 'Đã hoàn', numeric: true, render: (r) => formatMoney(r.giaTriHoan) },
    { key: 'cap-ho', header: 'Giá trị cấp hộ', numeric: true, render: (r) => <strong>{formatMoney(r.giaTriCapHo)}</strong> },
    { key: 'ky', header: 'Khấu trừ ở kỳ', render: (r) => (r.kyKhauTru ? <a href={href(`thanh-toan/${r.kyKhauTru.id}`)}>{`Kỳ ${r.kyKhauTru.ky} (${label(r.kyKhauTru.trangThai)}): ${formatMoney(r.kyKhauTru.soTien)}`}</a> : <StatusBadge tone="cho">Chưa khấu trừ</StatusBadge>) },
    { key: 'chua', header: 'Còn chưa khấu trừ', numeric: true, render: (r) => formatMoney(r.chuaKhauTru) },
    { key: 'lech', header: 'Lệch cần điều chỉnh', numeric: true, render: (r) => (r.chenhLechCanDieuChinh === '0' ? '—' : formatMoney(r.chenhLechCanDieuChinh)) },
  ];
  return (
    <Collapsible title="Vật tư cấp hộ thầu phụ">
      <Status state={contracts}>
        {() =>
          subcontracts.length === 0 ? (
            <p className="ui-chu-phu">Dự án chưa có hợp đồng giao thầu nào.</p>
          ) : (
            <>
              <div className="ui-luoi-o">
                <SelectInput label="Hợp đồng giao thầu xem cấp hộ" value={contractId} onChange={(e) => setContractId(e.target.value)}>
                  <option value="">Chọn hợp đồng</option>
                  {subcontracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.number}
                    </option>
                  ))}
                </SelectInput>
              </div>
              {contractId && (
                <Status state={report}>
                  {(d) =>
                    d && (
                      <>
                        <p>
                          Tổng giá trị cấp hộ <strong>{dong(d.tong.giaTriCapHo)}</strong> · đã khấu trừ {dong(d.tong.daKhauTru)} · còn chưa khấu trừ <strong>{dong(d.tong.chuaKhauTru)}</strong>
                        </p>
                        {d.tong.chenhLechCanDieuChinh !== '0' && (
                          <Notice passive tone="cho">
                            Có {dong(d.tong.chenhLechCanDieuChinh)} đã khấu trừ nhiều hơn giá trị cấp hộ thực (thầu phụ hoàn vật tư sau khi kỳ đã trình duyệt): cần điều chỉnh ở kỳ thanh toán sau.
                          </Notice>
                        )}
                        <DataTable caption="Vật tư cấp hộ theo phiếu xuất (đồng)" columns={columns} rows={d.phieu} rowKey={(r) => r.phieuKhoId} rowTone={(r) => (r.kyKhauTru ? undefined : 'cho')} empty={{ title: 'Hợp đồng này chưa được cấp hộ vật tư.', hint: 'Phiếu xuất cho thầu phụ đã ghi sổ sẽ hiện ở đây và tự thành khoản khấu trừ ở kỳ thanh toán còn nháp.' }} />
                        <p className="ui-chu-phu ui-chu-nho">Giá trị theo giá xuất kho (bình quân), đã trừ phần thầu phụ hoàn lại. Cần quyền xem giá kho và xem đơn giá giao thầu.</p>
                      </>
                    )
                  }
                </Status>
              )}
            </>
          )
        }
      </Status>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Cấu hình mua hàng

const APPROVER_ROLES = ['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'KE_TOAN_TRUONG', 'PHONG_VAT_TU'] as const;

/** Hạn mức duyệt đơn mua và các dung sai: ai xem đơn mua cũng xem được; chỉ quản trị sửa (cấu hình toàn công ty, không viết cứng trong mã). */
export function PurchasingConfigCard() {
  const config = useLoad(() => api.get<PurchasingConfig>('/cau-hinh/mua-hang'), []);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canEdit = me.data ? canDo(me.data, 'NGUOI_DUNG_QUAN_LY', null) : false;
  return (
    <Collapsible title="Cấu hình mua hàng: hạn mức duyệt, dung sai">
      <Status state={config}>
        {(c) => (
          <>
            <Table aria-label="Hạn mức duyệt đơn mua">
              <thead>
                <tr>
                  <th>Đơn có tổng sau thuế</th>
                  <th>Người duyệt</th>
                </tr>
              </thead>
              <tbody>
                {c.bacDuyet.map((t, i) => (
                  <tr key={i}>
                    <td>{t.denGiaTri === null ? 'Trên các mức trên (không giới hạn)' : `Đến ${formatMoney(t.denGiaTri)} đ`}</td>
                    <td>{t.vaiTro.map((r) => ROLE_LABELS[r] ?? r).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p>
              Nhận hàng được vượt số đặt: {formatRateBp(c.dungSaiNhanVuotPhanVan)} · gợi ý xem lại khi đơn giá lệch lần mua trước quá: {formatRateBp(c.nguongLechGiaPhanVan)} · dung sai đối chiếu hóa đơn: số lượng {formatRateBp(c.dungSaiHoaDonSoLuongPhanVan)}, đơn giá{' '}
              {formatRateBp(c.dungSaiHoaDonGiaPhanVan)}.
            </p>
            <p>
              {c.canhBaoChiaNho
                ? `Cảnh báo chia nhỏ đơn mua: đang bật. Cộng các đơn cùng đề xuất vật tư, hoặc cùng nhà cung cấp trong ${c.chiaNhoSoNgay} ngày; so với ${c.chiaNhoMucTien === null ? 'các mức của bảng hạn mức duyệt' : `mức ${formatMoney(c.chiaNhoMucTien)} đ`}.`
                : 'Cảnh báo chia nhỏ đơn mua: đang tắt.'}
            </p>
            <p className="ui-chu-phu ui-chu-nho">Áp dụng cho toàn công ty. Các số mặc định do phần mềm tạm đặt, chờ quy chế của 368; chỉ quản trị sửa được, có lưu vết.</p>
            {canEdit && <PurchasingConfigForm key={JSON.stringify(c)} config={c} onDone={config.reload} />}
          </>
        )}
      </Status>
    </Collapsible>
  );
}

function PurchasingConfigForm({ config, onDone }: { config: PurchasingConfig; onDone: () => void }) {
  const [form, setForm] = useState<PurchasingConfigForm>(() => purchasingConfigToForm(config));
  const set = (change: Partial<PurchasingConfigForm>) => setForm((f) => ({ ...f, ...change }));
  const setTier = (i: number, change: Partial<PurchasingConfigForm['bacDuyet'][number]>) => set({ bacDuyet: form.bacDuyet.map((t, j) => (j === i ? { ...t, ...change } : t)) });
  const roles = [...new Set([...APPROVER_ROLES, ...form.bacDuyet.flatMap((t) => t.vaiTro)])];
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <div className="ui-dong-lap">
        <strong>Sửa hạn mức duyệt</strong>
        {form.bacDuyet.map((t, i) => (
          <div key={i} role="group" aria-label={`Bậc duyệt ${i + 1}`}>
            <div className="ui-luoi-o">
              <TextInput label={`Hạn mức bậc ${i + 1} (đồng)`} inputMode="numeric" value={t.denGiaTri} onChange={(e) => setTier(i, { denGiaTri: e.target.value })} hint="Để trống: bậc cuối, không giới hạn." />
            </div>
            {roles.map((r) => (
              <CheckInput key={r} checked={t.vaiTro.includes(r)} onChange={(e) => setTier(i, { vaiTro: e.target.checked ? [...t.vaiTro, r] : t.vaiTro.filter((x) => x !== r) })}>
                {ROLE_LABELS[r] ?? r} duyệt bậc {i + 1}
              </CheckInput>
            ))}
            {form.bacDuyet.length > 1 && (
              <Button variant="chu" small onClick={() => set({ bacDuyet: form.bacDuyet.filter((_, j) => j !== i) })}>
                Bỏ bậc {i + 1}
              </Button>
            )}
          </div>
        ))}
        <Button variant="phu" onClick={() => set({ bacDuyet: [{ denGiaTri: '', vaiTro: [] }, ...form.bacDuyet] })}>
          Thêm bậc duyệt
        </Button>
      </div>
      <div className="ui-luoi-o">
        <TextInput label="Nhận hàng được vượt số đặt (%)" inputMode="decimal" value={form.nhanVuot} onChange={(e) => set({ nhanVuot: e.target.value })} />
        <TextInput label="Gợi ý khi đơn giá lệch lần mua trước quá (%)" inputMode="decimal" value={form.lechGia} onChange={(e) => set({ lechGia: e.target.value })} />
        <TextInput label="Dung sai số lượng hóa đơn (%)" inputMode="decimal" value={form.hoaDonSoLuong} onChange={(e) => set({ hoaDonSoLuong: e.target.value })} />
        <TextInput label="Dung sai đơn giá hóa đơn (%)" inputMode="decimal" value={form.hoaDonGia} onChange={(e) => set({ hoaDonGia: e.target.value })} />
      </div>
      {/* GY-0041b: cờ đỏ khi đơn mua có dấu hiệu bị chia nhỏ để né hạn mức. */}
      <CheckInput checked={form.canhBaoChiaNho} onChange={(e) => set({ canhBaoChiaNho: e.target.checked })}>
        Bật cờ đỏ khi đơn mua có dấu hiệu bị chia nhỏ (không chặn)
      </CheckInput>
      <div className="ui-luoi-o">
        <TextInput label="Cộng đơn cùng nhà cung cấp trong (ngày)" inputMode="numeric" value={form.chiaNhoSoNgay} onChange={(e) => set({ chiaNhoSoNgay: e.target.value })} />
        <TextInput label="Mức tiền cảnh báo chia nhỏ (đồng)" inputMode="numeric" value={form.chiaNhoMucTien} onChange={(e) => set({ chiaNhoMucTien: e.target.value })} hint="Để trống: theo các mức của bảng hạn mức duyệt." />
      </div>
      <div className="ui-thanh">
        <ActionButton action={async () => api.put('/cau-hinh/mua-hang', toPurchasingConfigPayload(form))} onDone={onDone} confirm="Lưu cấu hình mua hàng cho toàn công ty?">
          Lưu cấu hình mua hàng
        </ActionButton>
        <span className="ui-chu-phu ui-chu-nho">Nới dung sai là nới kiểm soát: hóa đơn lệch trong dung sai sẽ không bị giữ lại nữa.</span>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- Công nợ nhà cung cấp toàn công ty

/** Công nợ nhà cung cấp gộp các dự án người xem được phép xem (máy chủ lọc). Tải khi bấm, không tải sẵn. */
export function CompanySupplierDebt() {
  const [report, setReport] = useState<SupplierDebtReport | null>(null);
  const columns: Column<SupplierDebtRow>[] = [
    { key: 'ncc', header: 'Nhà cung cấp', wide: true, render: (r) => r.nhaCungCap ?? '—' },
    { key: 'don', header: 'Giá trị đơn mua', numeric: true, render: (r) => formatMoney(r.giaTriDonMua) },
    { key: 'duyet', header: 'Được duyệt trả', numeric: true, render: (r) => formatMoney(r.hoaDonDuocDuyetTra) },
    { key: 'chi', header: 'Đã chi', numeric: true, render: (r) => formatMoney(r.daChi) },
    { key: 'tra-truoc', header: 'Trả trước', numeric: true, render: (r) => formatMoney(r.traTruoc) },
    { key: 'con', header: 'Còn phải trả', numeric: true, render: (r) => <strong>{formatMoney(r.conPhaiTra)}</strong> },
  ];
  return (
    <Collapsible title="Công nợ nhà cung cấp toàn công ty">
      <div className="ui-thanh">
        <ActionButton variant="phu" action={() => api.get<SupplierDebtReport>('/cong-no-nha-cung-cap')} onDone={(result) => setReport(result as SupplierDebtReport)}>
          Xem công nợ toàn công ty
        </ActionButton>
        <span className="ui-chu-phu ui-chu-nho">Gộp các dự án bạn được xem công nợ nhà cung cấp.</span>
      </div>
      {report && (
        <>
          <p>
            Còn phải trả <strong>{dong(report.tong.conPhaiTra)}</strong> · tiền trả trước {dong(report.tong.traTruoc)} · hàng về chưa có hóa đơn {dong(report.tong.hangVeChuaHoaDon)} (tại ngày {formatDate(report.ngayXet)})
          </p>
          <DataTable caption="Công nợ nhà cung cấp toàn công ty (đồng)" columns={columns} rows={report.nhaCungCap} rowKey={(r) => r.nhaCungCapId ?? ''} empty={{ title: 'Chưa có công nợ nhà cung cấp.' }} />
          <Table aria-label="Tuổi nợ nhà cung cấp toàn công ty">
            <thead>
              <tr>
                <th>Nhóm</th>
                <th className="num">Còn phải trả (đồng)</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(report.tong.tuoiNo).map(([group, value]) => (
                <tr key={group}>
                  <td>{supplierAgingLabel(group)}</td>
                  <td className="num">{formatMoney(value)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Bản quét hóa đơn nhà cung cấp

interface AttachmentRow {
  id: string;
  fileName: string;
  createdAt: string;
}

/** Bản quét, tệp hóa đơn điện tử của một hóa đơn nhà cung cấp: ai xem được hóa đơn thì tải về được; kế toán đính kèm. */
export function InvoiceAttachments({ invoiceId, canEdit }: { invoiceId: string; canEdit: boolean }) {
  const files = useLoad(() => api.get<AttachmentRow[]>(`/tep?doiTuong=SupplierInvoice&doiTuongId=${invoiceId}`), [invoiceId]);
  const [file, setFile] = useState<File | null>(null);
  return (
    <div role="group" aria-label="Bản quét hóa đơn">
      <strong>Bản quét, tệp hóa đơn</strong>
      {canEdit && (
        <div className="ui-thanh">
          <Field label="Chọn bản quét hoặc tệp hóa đơn">
            <input type="file" accept="image/*,application/pdf,.xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <ActionButton
            variant="phu"
            action={() => {
              if (!file) return Promise.reject(new Error('Chưa chọn tệp.'));
              const form = new FormData();
              form.append('tep', file);
              form.append('doiTuong', 'SupplierInvoice');
              form.append('doiTuongId', invoiceId);
              return api.upload('/tep', form);
            }}
            onDone={() => {
              setFile(null);
              files.reload();
            }}
          >
            Đính kèm hóa đơn
          </ActionButton>
        </div>
      )}
      <Status state={files}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="ui-chu-phu">Chưa đính kèm bản quét hóa đơn.</p>
          ) : (
            <ul className="ui-ds-gon" aria-label="Tệp của hóa đơn">
              {rows.map((f) => (
                <li key={f.id}>
                  <Button variant="chu" small onClick={() => void downloadFile(`/tep/${f.id}`, f.fileName)}>
                    {f.fileName}
                  </Button>{' '}
                  <span className="ui-chu-phu ui-chu-nho">{formatDate(f.createdAt)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Status>
    </div>
  );
}

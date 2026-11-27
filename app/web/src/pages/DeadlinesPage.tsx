// M7-3 (docs/46 mục M7; PL-11, PL-12, PL-19): màn hình bảo hiểm, thiết bị – kiểm định, bảo hành của dự án.
// Giao diện KHÔNG tự tính và không tự quyết: hợp đồng bảo hiểm còn hiệu lực hay hết hạn, loại bắt buộc còn thiếu, thiết bị có
// "Không đủ điều kiện sử dụng" hay không, bảo hành hết hạn chưa xác nhận, đủ điều kiện hoàn trả tiền giữ lại và giải tỏa bảo lãnh
// bảo hành hay chưa đều do máy chủ trả về; nút chỉ ẩn bớt theo quyền cho gọn, máy chủ vẫn là nơi từ chối.
// Danh mục loại bảo hiểm và các quy tắc ở đây CHUA-DOI-CHIEU: màn hình ghi rõ, phần mềm chỉ cảnh báo.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { ShieldCheck, TriangleAlert, Truck, Wrench } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Breadcrumb, Card, CheckInput, Collapsible, DataTable, DateInput, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import {
  CLAIM_STATUS_LABELS, CLAIM_STATUS_TONE, daysText, DEADLINE_HISTORY_LABELS, DEADLINE_TABS, ELIGIBILITY_TONE, EMPTY_CLAIM_FORM, EMPTY_EQUIPMENT_FORM, EMPTY_INSPECTION_FORM, EMPTY_POLICY_FORM, EMPTY_WARRANTY_FORM, equipmentToForm,
  INSPECTION_RESULT_LABELS, OBLIGOR_LABELS, POLICY_STATUS_LABELS, POLICY_STATUS_TONE, policyToForm, releaseMode, toClaimFixedPayload, toClaimPayload, toCompletePayload, toEquipmentPayload, toInspectionPayload, toPolicyPayload,
  toRetentionReleasePayload, toRevokePayload, toWarrantyPayload, WARRANTY_STATUS_LABELS, warrantyBadge, warrantyToForm,
  type Claim, type ClaimForm, type Coverage, type DeadlineTab, type EquipmentForm, type EquipmentRow, type Inspection, type InspectionForm, type InsuranceKind, type Policy, type PolicyForm, type ReleaseCondition, type Warranty,
  type WarrantyForm,
} from '../deadlines/model';
import type { HistoryRow } from '../fieldwork/model';
import { formatDate, formatMoney } from '../format';
import { href } from '../router';
import { goTo } from './CreateForms';
import { Files, options, ReasonAction, useAccess } from './FieldworkPage';

const base = (projectId: string, tab: DeadlineTab, id?: string) => `du-an/${projectId}/bao-hiem-bao-hanh/${tab}${id ? `/${id}` : ''}`;
const dateTime = (value: string | null) => (value ? `${formatDate(value)} ${new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '—');

interface ContractOption {
  id: string;
  number: string;
}
function useContracts(projectId: string): ContractOption[] {
  const list = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractOption[]), [projectId]);
  return Array.isArray(list.data) ? list.data : [];
}
const contractOptions = (contracts: ContractOption[]) =>
  contracts.map((c) => (
    <option key={c.id} value={c.id}>
      {c.number}
    </option>
  ));

/** Trang bảo hiểm, thiết bị – kiểm định, bảo hành của dự án. Ai xem được dự án thì xem được cả ba thẻ. */
export function DeadlinesProjectPage({ projectId, tab, itemId }: { projectId: string; tab: DeadlineTab; itemId: string | null }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Bảo hiểm, bảo hành' }]} />
      <PageHeader title={`Bảo hiểm, kiểm định, bảo hành${project.data ? ` — ${project.data.name}` : ''}`} />
      <Tabs label="Các phần theo dõi hạn" active={tab} items={DEADLINE_TABS.map(([code, text]) => ({ id: code, label: text, href: href(base(projectId, code)) }))} />
      {tab === 'bao-hiem' && <InsuranceTab projectId={projectId} itemId={itemId} />}
      {tab === 'thiet-bi' && <EquipmentTab projectId={projectId} itemId={itemId} />}
      {tab === 'bao-hanh' && <WarrantyTab projectId={projectId} itemId={itemId} />}
    </section>
  );
}

function History({ rows }: { rows: HistoryRow[] | undefined }) {
  if (!rows?.length) return null;
  return (
    <Collapsible title="Lịch sử thao tác">
      <ul className="ui-ds-gon">
        {rows.map((h, i) => (
          <li key={i}>
            {dateTime(h.luc)} — {DEADLINE_HISTORY_LABELS[h.thaoTac] ?? h.thaoTac}
            {h.nguoi ? ` — ${h.nguoi}` : ''}
            {h.ghiChu ? `: ${h.ghiChu}` : ''}
          </li>
        ))}
      </ul>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Bảo hiểm (PL-12)

export function InsuranceTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<Policy[]>(`/du-an/${projectId}/bao-hiem`), [projectId]);
  const coverage = useLoad(() => api.get<Coverage>(`/du-an/${projectId}/bao-hiem/tong-hop`), [projectId]);
  const canEdit = useAccess(projectId).can('BAO_HIEM_SUA');
  const reload = () => {
    list.reload();
    coverage.reload();
  };
  const columns: Column<Policy>[] = [
    { key: 'so', header: 'Số hợp đồng', render: (p) => <a href={href(base(projectId, 'bao-hiem', p.id))}>{p.soHopDong}</a> },
    { key: 'loai', header: 'Loại bảo hiểm', wide: true, render: (p) => p.tenLoai },
    { key: 'ben', header: 'Bên có nghĩa vụ mua', render: (p) => `${OBLIGOR_LABELS[p.benCoNghiaVu] ?? p.benCoNghiaVu} — ${p.tenBenMua}` },
    { key: 'dn', header: 'Doanh nghiệp bảo hiểm', render: (p) => p.doanhNghiepBaoHiem },
    { key: 'hieu-luc', header: 'Hiệu lực', render: (p) => `${formatDate(p.hieuLucTu)} – ${formatDate(p.hieuLucDen)}` },
    {
      key: 'trang-thai', header: 'Trạng thái',
      render: (p) => (
        <>
          <StatusBadge tone={POLICY_STATUS_TONE[p.trangThaiThucTe] ?? 'nhap'}>{POLICY_STATUS_LABELS[p.trangThaiThucTe] ?? p.trangThaiThucTe}</StatusBadge>
          {(p.trangThaiThucTe === 'HIEU_LUC' || p.trangThaiThucTe === 'HET_HAN') && <span className="ui-chu-phu ui-chu-nho"> {daysText(p.soNgayConLai)}</span>}
        </>
      ),
    },
  ];
  return (
    <>
      {itemId && <PolicyDetail key={itemId} id={itemId} projectId={projectId} canEdit={canEdit} onChange={reload} />}
      {!itemId && canEdit && <PolicyCreateForm projectId={projectId} />}
      {!itemId && (
        <Status state={coverage}>
          {(c) => (
            <>
              <Notice passive tone="cho" title={`Danh mục loại bảo hiểm: ${c.trangThaiPhapLy === 'CHUA_DOI_CHIEU' ? 'CHUA-DOI-CHIEU' : c.trangThaiPhapLy}`}>
                {c.ghiChu}
              </Notice>
              {c.canhBao.length > 0 && (
                <Notice passive tone="loi" title="Loại bảo hiểm bắt buộc còn thiếu">
                  <ul className="ui-ds-gon">
                    {c.canhBao.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              )}
              <Card title="Theo loại bảo hiểm">
                <DataTable
                  caption="Bảo hiểm theo loại và bên có nghĩa vụ mua"
                  columns={[
                    { key: 'ten', header: 'Loại bảo hiểm', wide: true, render: (k) => k.ten },
                    { key: 'ben', header: 'Bên có nghĩa vụ mua (theo danh mục)', render: (k) => OBLIGOR_LABELS[k.benCoNghiaVuMacDinh] ?? k.benCoNghiaVuMacDinh },
                    { key: 'bat-buoc', header: 'Bắt buộc', render: (k) => (k.batBuoc ? 'Có' : 'Không') },
                    { key: 'so', header: 'Hợp đồng còn hiệu lực', numeric: true, render: (k) => k.soHopDongHieuLuc },
                    { key: 'thieu', header: 'Tình trạng', render: (k) => (k.thieu ? <StatusBadge tone="loi">Còn thiếu</StatusBadge> : k.soHopDongHieuLuc > 0 ? <StatusBadge tone="dat">Đã có</StatusBadge> : '—') },
                  ]}
                  rows={c.theoLoai}
                  rowKey={(k) => k.ma}
                  rowTone={(k) => (k.thieu ? 'loi' : undefined)}
                />
              </Card>
            </>
          )}
        </Status>
      )}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <KpiRow>
                <Kpi label="Hợp đồng bảo hiểm còn hiệu lực" value={rows.filter((p) => p.trangThaiThucTe === 'HIEU_LUC').length} tone="tin" icon={<ShieldCheck />} />
                <Kpi label="Đã hết hạn, chưa gia hạn" value={rows.filter((p) => p.trangThaiThucTe === 'HET_HAN').length} tone={rows.some((p) => p.trangThaiThucTe === 'HET_HAN') ? 'loi' : 'dat'} icon={<TriangleAlert />} />
              </KpiRow>
            )}
            <DataTable
              caption="Hợp đồng bảo hiểm của dự án"
              columns={columns}
              rows={rows}
              rowKey={(p) => p.id}
              rowTone={(p) => (p.trangThaiThucTe === 'HET_HAN' ? 'loi' : undefined)}
              empty={{ title: 'Chưa có hợp đồng bảo hiểm nào.', hint: 'Lập từng hợp đồng bảo hiểm, ghi rõ bên có nghĩa vụ mua; phần mềm nhắc trước khi hết hạn.' }}
            />
          </>
        )}
      </Status>
    </>
  );
}

function PolicyFields({ form, set, projectId, edit = false }: { form: PolicyForm; set: (change: Partial<PolicyForm>) => void; projectId: string; edit?: boolean }) {
  const config = useLoad(() => api.get<{ loaiBaoHiem: InsuranceKind[] }>('/cau-hinh/nhac-han-tong-hop'), []);
  const kinds = config.data?.loaiBaoHiem ?? [];
  const contracts = useContracts(projectId);
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      <SelectInput
        label={`Loại bảo hiểm${suffix}`}
        value={form.loai}
        onChange={(e) => {
          // Chọn loại thì điền sẵn bên có nghĩa vụ mua theo danh mục; người lập vẫn sửa được.
          const kind = kinds.find((k) => k.ma === e.target.value);
          set({ loai: e.target.value, ...(kind && !form.benCoNghiaVu ? { benCoNghiaVu: kind.benCoNghiaVuMacDinh } : {}) });
        }}
      >
        <option value="">Chọn loại</option>
        {form.loai && !kinds.some((k) => k.ma === form.loai) && <option value={form.loai}>(loại đang ghi)</option>}
        {kinds.map((k) => (
          <option key={k.ma} value={k.ma}>
            {k.ten}
          </option>
        ))}
      </SelectInput>
      <SelectInput label={`Bên có nghĩa vụ mua${suffix}`} value={form.benCoNghiaVu} onChange={(e) => set({ benCoNghiaVu: e.target.value })}>
        <option value="">Chọn bên</option>
        {options(OBLIGOR_LABELS)}
      </SelectInput>
      <TextInput label={`Tên bên mua${suffix}`} value={form.tenBenMua} onChange={(e) => set({ tenBenMua: e.target.value })} />
      <TextInput label={`Doanh nghiệp bảo hiểm${suffix}`} value={form.doanhNghiepBaoHiem} onChange={(e) => set({ doanhNghiepBaoHiem: e.target.value })} />
      <TextInput label={`Số hợp đồng bảo hiểm${suffix}`} value={form.soHopDong} onChange={(e) => set({ soHopDong: e.target.value })} />
      <TextInput label={`Số tiền bảo hiểm (đồng)${suffix}`} inputMode="numeric" value={form.soTienBaoHiem} onChange={(e) => set({ soTienBaoHiem: e.target.value })} hint="Không bắt buộc." />
      <DateInput label={`Hiệu lực từ${suffix}`} value={form.hieuLucTu} onChange={(e) => set({ hieuLucTu: e.target.value })} />
      <DateInput label={`Hiệu lực đến${suffix}`} value={form.hieuLucDen} onChange={(e) => set({ hieuLucDen: e.target.value })} />
      <SelectInput label={`Hợp đồng xây lắp liên quan${suffix}`} value={form.hopDongId} onChange={(e) => set({ hopDongId: e.target.value })}>
        <option value="">Không gắn hợp đồng</option>
        {contractOptions(contracts)}
      </SelectInput>
      <TextArea label={`Ghi chú${suffix}`} value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
    </div>
  );
}

function PolicyCreateForm({ projectId }: { projectId: string }) {
  const [form, setForm] = useState<PolicyForm>(EMPTY_POLICY_FORM);
  return (
    <Collapsible title="Lập hợp đồng bảo hiểm">
      <form onSubmit={(e) => e.preventDefault()}>
        <PolicyFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/bao-hiem`, toPolicyPayload(form))} onDone={(created) => goTo(base(projectId, 'bao-hiem', (created as { id: string }).id))}>
            Lập hợp đồng bảo hiểm
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function PolicyDetail({ id, projectId, canEdit, onChange }: { id: string; projectId: string; canEdit: boolean; onChange: () => void }) {
  const detail = useLoad(() => api.get<Policy>(`/bao-hiem/${id}`), [id]);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(p) => (
        <Card
          title={`Bảo hiểm ${p.soHopDong} — ${p.tenLoai}`}
          tone={p.trangThaiThucTe === 'HET_HAN' ? 'loi' : undefined}
          actions={
            <>
              <StatusBadge tone={POLICY_STATUS_TONE[p.trangThaiThucTe] ?? 'nhap'}>{POLICY_STATUS_LABELS[p.trangThaiThucTe] ?? p.trangThaiThucTe}</StatusBadge> <a href={href(base(projectId, 'bao-hiem'))}>Đóng</a>
            </>
          }
        >
          <dl className="ui-thong-tin">
            <dt>Bên có nghĩa vụ mua</dt>
            <dd>
              {OBLIGOR_LABELS[p.benCoNghiaVu] ?? p.benCoNghiaVu} — {p.tenBenMua}
            </dd>
            <dt>Doanh nghiệp bảo hiểm</dt>
            <dd>{p.doanhNghiepBaoHiem}</dd>
            <dt>Số tiền bảo hiểm</dt>
            <dd>{p.soTienBaoHiem ? `${formatMoney(p.soTienBaoHiem)} đồng` : '—'}</dd>
            <dt>Hiệu lực</dt>
            <dd>
              {formatDate(p.hieuLucTu)} – {formatDate(p.hieuLucDen)}
              {p.trangThai === 'HIEU_LUC' ? ` (${daysText(p.soNgayConLai)})` : ''}
            </dd>
            {p.lyDoDong && (
              <>
                <dt>Lý do kết thúc, hủy</dt>
                <dd>{p.lyDoDong}</dd>
              </>
            )}
            {p.ghiChu && (
              <>
                <dt>Ghi chú</dt>
                <dd>{p.ghiChu}</dd>
              </>
            )}
          </dl>
          {p.trangThaiThucTe === 'HET_HAN' && (
            <Notice passive tone="loi" title="Hợp đồng bảo hiểm đã hết hạn">
              Nếu đã gia hạn, sửa ngày "Hiệu lực đến" bên dưới; nếu không còn cần thì kết thúc theo dõi để thôi nhắc.
            </Notice>
          )}
          <Files title="Bản quét hợp đồng bảo hiểm" entityType="InsurancePolicy" entityId={p.id} canAdd={canEdit && p.trangThai === 'HIEU_LUC'} addLabel="Đính kèm bản quét" />
          {canEdit && p.trangThai === 'HIEU_LUC' && (
            <>
              <PolicyEditForm key={`${p.hieuLucDen}-${p.soHopDong}`} policy={p} projectId={projectId} onDone={done} />
              <ReasonAction label="Lý do kết thúc theo dõi" button="Kết thúc theo dõi" send={(body) => api.post(`/bao-hiem/${p.id}/ket-thuc`, body)} onDone={done} />
              <ReasonAction label="Lý do hủy (lập nhầm)" button="Hủy" variant="nguy-hiem" send={(body) => api.post(`/bao-hiem/${p.id}/huy`, body)} onDone={done} />
            </>
          )}
          <History rows={p.lichSu} />
        </Card>
      )}
    </Status>
  );
}

function PolicyEditForm({ policy, projectId, onDone }: { policy: Policy; projectId: string; onDone: () => void }) {
  const [form, setForm] = useState<PolicyForm>(() => policyToForm(policy));
  return (
    <Collapsible title="Sửa hoặc gia hạn">
      <form onSubmit={(e) => e.preventDefault()}>
        <PolicyFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} edit />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/bao-hiem/${policy.id}`, toPolicyPayload(form))} onDone={onDone}>
            Lưu thay đổi
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Thiết bị, kiểm định (PL-11)

const eligibilityBadge = (e: Pick<EquipmentRow, 'tinhTrang' | 'nhan'>) => <StatusBadge tone={ELIGIBILITY_TONE[e.tinhTrang] ?? 'nhap'}>{e.nhan}</StatusBadge>;

export function EquipmentTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<EquipmentRow[]>(`/du-an/${projectId}/thiet-bi`), [projectId]);
  const canEdit = useAccess(projectId).can('THIET_BI_SUA');
  const columns: Column<EquipmentRow>[] = [
    { key: 'ma', header: 'Mã', render: (e) => <a href={href(base(projectId, 'thiet-bi', e.id))}>{e.ma}</a> },
    { key: 'ten', header: 'Thiết bị', wide: true, render: (e) => e.ten },
    { key: 'loai', header: 'Loại', render: (e) => e.loai ?? '—' },
    { key: 'chu', header: 'Chủ sở hữu', render: (e) => e.chuSoHuu ?? '—' },
    { key: 'tinh-trang', header: 'Kiểm định', render: (e) => (e.trangThai === 'NGUNG_DUNG' ? <StatusBadge tone="nhap">Đã ngừng dùng</StatusBadge> : eligibilityBadge(e)) },
    { key: 'ly-do', header: 'Lý do', wide: true, render: (e) => (e.trangThai === 'NGUNG_DUNG' ? '' : e.lyDo.join(' ')) },
  ];
  return (
    <>
      {itemId && <EquipmentDetail key={itemId} id={itemId} projectId={projectId} canEdit={canEdit} onChange={list.reload} />}
      {!itemId && canEdit && <EquipmentCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => {
          const active = rows.filter((e) => e.trangThai === 'DANG_DUNG');
          const blocked = active.filter((e) => !e.duDieuKienSuDung);
          return (
            <>
              {!itemId && (
                <>
                  <KpiRow>
                    <Kpi label="Thiết bị đang dùng" value={active.length} tone="tin" icon={<Truck />} />
                    <Kpi label="Không đủ điều kiện sử dụng" value={blocked.length} tone={blocked.length ? 'loi' : 'dat'} icon={<TriangleAlert />} note="hết hạn, không đạt hoặc chưa có kiểm định" />
                  </KpiRow>
                  <Notice passive tone="cho" title="Phần mềm chỉ hiển thị và nhắc">
                    Thiết bị nào thuộc diện kiểm định là do người lập đánh dấu; hạn ghi theo giấy chứng nhận kiểm định. Quy định về kiểm định chưa được pháp chế đối chiếu nên phần mềm không chặn việc nào.
                  </Notice>
                </>
              )}
              <DataTable
                caption="Thiết bị của công trường"
                columns={columns}
                rows={rows}
                rowKey={(e) => e.id}
                rowTone={(e) => (e.trangThai === 'DANG_DUNG' && !e.duDieuKienSuDung ? 'loi' : undefined)}
                empty={{ title: 'Chưa có thiết bị nào.', hint: 'Lập thiết bị rồi ghi các lần kiểm định; phần mềm nhắc trước khi hết hạn kiểm định.' }}
              />
            </>
          );
        }}
      </Status>
    </>
  );
}

function EquipmentFields({ form, set, edit = false }: { form: EquipmentForm; set: (change: Partial<EquipmentForm>) => void; edit?: boolean }) {
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      <TextInput label={`Mã thiết bị${suffix}`} value={form.ma} onChange={(e) => set({ ma: e.target.value })} />
      <TextInput label={`Tên thiết bị${suffix}`} value={form.ten} onChange={(e) => set({ ten: e.target.value })} />
      <TextInput label={`Loại thiết bị${suffix}`} value={form.loai} onChange={(e) => set({ loai: e.target.value })} hint="Ví dụ thiết bị nâng, bình chịu áp lực." />
      <TextInput label={`Chủ sở hữu${suffix}`} value={form.chuSoHuu} onChange={(e) => set({ chuSoHuu: e.target.value })} />
      <CheckInput checked={form.canKiemDinh} onChange={(e) => set({ canKiemDinh: e.target.checked })}>
        Thuộc diện phải kiểm định{suffix}
      </CheckInput>
      <TextArea label={`Ghi chú${suffix}`} value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
    </div>
  );
}

function EquipmentCreateForm({ projectId }: { projectId: string }) {
  const [form, setForm] = useState<EquipmentForm>(EMPTY_EQUIPMENT_FORM);
  return (
    <Collapsible title="Lập thiết bị">
      <form onSubmit={(e) => e.preventDefault()}>
        <EquipmentFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/thiet-bi`, toEquipmentPayload(form))} onDone={(created) => goTo(base(projectId, 'thiet-bi', (created as { id: string }).id))}>
            Lập thiết bị
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Lập xong thì ghi lần kiểm định ở trang của thiết bị.</span>
        </div>
      </form>
    </Collapsible>
  );
}

function EquipmentDetail({ id, projectId, canEdit, onChange }: { id: string; projectId: string; canEdit: boolean; onChange: () => void }) {
  const detail = useLoad(() => api.get<EquipmentRow>(`/thiet-bi/${id}`), [id]);
  const done = () => {
    detail.reload();
    onChange();
  };
  const columns: Column<Inspection>[] = [
    { key: 'loai', header: 'Loại kiểm định', wide: true, render: (i) => i.loaiKiemDinh },
    { key: 'so', header: 'Số giấy', render: (i) => i.soGiayChungNhan },
    { key: 'to-chuc', header: 'Tổ chức kiểm định', render: (i) => i.toChucKiemDinh },
    { key: 'ngay', header: 'Ngày kiểm định', render: (i) => formatDate(i.ngayKiemDinh) },
    { key: 'han', header: 'Hạn', render: (i) => formatDate(i.hanKiemDinh) },
    { key: 'ket-qua', header: 'Kết quả', render: (i) => <StatusBadge tone={i.ketQua === 'DAT' ? 'dat' : 'loi'}>{INSPECTION_RESULT_LABELS[i.ketQua] ?? i.ketQua}</StatusBadge> },
    { key: 'tinh', header: 'Đang tính', render: (i) => (!i.dangTinh ? <span className="ui-chu-phu">lần cũ</span> : i.hetHan ? <StatusBadge tone="loi">Hết hạn, {daysText(i.soNgayConLai)}</StatusBadge> : <StatusBadge tone="tin">{daysText(i.soNgayConLai)}</StatusBadge>) },
  ];
  return (
    <Status state={detail}>
      {(e) => (
        <Card
          title={`Thiết bị ${e.ma} — ${e.ten}`}
          tone={e.trangThai === 'DANG_DUNG' && !e.duDieuKienSuDung ? 'loi' : undefined}
          actions={
            <>
              {e.trangThai === 'NGUNG_DUNG' ? <StatusBadge tone="nhap">Đã ngừng dùng</StatusBadge> : eligibilityBadge(e)} <a href={href(base(projectId, 'thiet-bi'))}>Đóng</a>
            </>
          }
        >
          <p className="ui-chu-phu">
            Loại: {e.loai ?? '—'} · chủ sở hữu: {e.chuSoHuu ?? '—'} · {e.canKiemDinh ? 'thuộc diện phải kiểm định' : 'không thuộc diện kiểm định'}
            {e.ghiChu ? ` · ${e.ghiChu}` : ''}
          </p>
          {e.trangThai === 'DANG_DUNG' && !e.duDieuKienSuDung && (
            <Notice passive tone="loi" title={e.nhan}>
              <ul className="ui-ds-gon">
                {e.lyDo.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              Phần mềm chỉ cảnh báo; người phụ trách an toàn quyết định việc dùng thiết bị.
            </Notice>
          )}
          <DataTable caption="Các lần kiểm định" columns={columns} rows={e.kiemDinh} rowKey={(i) => i.id} rowTone={(i) => (i.dangTinh && (i.hetHan || i.ketQua !== 'DAT') ? 'loi' : undefined)} empty={{ title: 'Chưa có lần kiểm định nào.' }} />
          <Files title="Giấy chứng nhận, biên bản kiểm định" entityType="Equipment" entityId={e.id} canAdd={canEdit} addLabel="Đính kèm bản quét" />
          {canEdit && (
            <>
              <InspectionCreateForm equipmentId={e.id} onDone={done} />
              <EquipmentEditForm key={`${e.ma}-${e.ten}-${e.canKiemDinh}`} equipment={e} onDone={done} />
              {e.trangThai === 'DANG_DUNG' ? (
                <ReasonAction label="Lý do ngừng dùng" button="Ngừng dùng ở công trường" send={(body) => api.post(`/thiet-bi/${e.id}/ngung-dung`, body)} onDone={done} />
              ) : (
                <ReasonAction label="Lý do dùng lại" button="Dùng lại" send={(body) => api.post(`/thiet-bi/${e.id}/dung-lai`, body)} onDone={done} />
              )}
            </>
          )}
          <History rows={e.lichSu} />
        </Card>
      )}
    </Status>
  );
}

function InspectionCreateForm({ equipmentId, onDone }: { equipmentId: string; onDone: () => void }) {
  const [form, setForm] = useState<InspectionForm>(EMPTY_INSPECTION_FORM);
  const set = (change: Partial<InspectionForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Collapsible title="Ghi lần kiểm định">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextInput label="Loại kiểm định" value={form.loaiKiemDinh} onChange={(e) => set({ loaiKiemDinh: e.target.value })} hint="Ghi đúng tên như lần trước để lần mới thay lần cũ." />
          <TextInput label="Số giấy chứng nhận" value={form.soGiayChungNhan} onChange={(e) => set({ soGiayChungNhan: e.target.value })} />
          <TextInput label="Tổ chức kiểm định" value={form.toChucKiemDinh} onChange={(e) => set({ toChucKiemDinh: e.target.value })} />
          <DateInput label="Ngày kiểm định" value={form.ngayKiemDinh} onChange={(e) => set({ ngayKiemDinh: e.target.value })} />
          <DateInput label="Hạn kiểm định" value={form.hanKiemDinh} onChange={(e) => set({ hanKiemDinh: e.target.value })} />
          <SelectInput label="Kết quả" value={form.ketQua} onChange={(e) => set({ ketQua: e.target.value })}>
            {options(INSPECTION_RESULT_LABELS)}
          </SelectInput>
          <TextArea label="Ghi chú kiểm định" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => api.post(`/thiet-bi/${equipmentId}/kiem-dinh`, toInspectionPayload(form))}
            onDone={() => {
              setForm(EMPTY_INSPECTION_FORM);
              onDone();
            }}
          >
            Ghi kiểm định
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function EquipmentEditForm({ equipment, onDone }: { equipment: EquipmentRow; onDone: () => void }) {
  const [form, setForm] = useState<EquipmentForm>(() => equipmentToForm(equipment));
  return (
    <Collapsible title="Sửa thiết bị">
      <form onSubmit={(e) => e.preventDefault()}>
        <EquipmentFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} edit />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/thiet-bi/${equipment.id}`, toEquipmentPayload(form))} onDone={onDone}>
            Lưu thiết bị
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Bảo hành (PL-19)

export function WarrantyTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<Warranty[]>(`/du-an/${projectId}/bao-hanh`), [projectId]);
  const access = useAccess(projectId);
  const canEdit = access.can('BAO_HANH_SUA');
  const contracts = useContracts(projectId);
  const contractNumber = (id: string) => contracts.find((c) => c.id === id)?.number ?? '';
  const columns: Column<Warranty>[] = [
    { key: 'pham-vi', header: 'Phạm vi bảo hành', wide: true, render: (w) => <a href={href(base(projectId, 'bao-hanh', w.id))}>{w.phamVi}</a> },
    { key: 'hop-dong', header: 'Hợp đồng', render: (w) => contractNumber(w.hopDongId) },
    { key: 'thoi-han', header: 'Thời hạn', render: (w) => `${formatDate(w.batDau)} – ${formatDate(w.ketThuc)}` },
    {
      key: 'trang-thai', header: 'Trạng thái',
      render: (w) => {
        const badge = warrantyBadge(w);
        return (
          <>
            <StatusBadge tone={badge.tone}>{badge.text}</StatusBadge>
            {w.trangThai === 'DANG_BAO_HANH' && <span className="ui-chu-phu ui-chu-nho"> {daysText(w.soNgayConLai)}</span>}
          </>
        );
      },
    },
    { key: 'yeu-cau', header: 'Sửa chữa đang mở', numeric: true, render: (w) => w.soYeuCauDangMo },
  ];
  return (
    <>
      {itemId && <WarrantyDetail key={itemId} id={itemId} projectId={projectId} contractNumber={contractNumber} onChange={list.reload} />}
      {!itemId && canEdit && <WarrantyCreateForm projectId={projectId} contracts={contracts} />}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <>
                <KpiRow>
                  <Kpi label="Đang bảo hành" value={rows.filter((w) => w.trangThai === 'DANG_BAO_HANH' && !w.hetHanChuaXacNhan).length} tone="tin" icon={<ShieldCheck />} />
                  <Kpi label="Hết hạn, chưa có xác nhận hoàn thành" value={rows.filter((w) => w.hetHanChuaXacNhan).length} tone={rows.some((w) => w.hetHanChuaXacNhan) ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                  <Kpi label="Yêu cầu sửa chữa đang mở" value={rows.reduce((n, w) => n + w.soYeuCauDangMo, 0)} tone={rows.some((w) => w.soYeuCauDangMo > 0) ? 'cho' : 'dat'} icon={<Wrench />} />
                </KpiRow>
                <Notice passive tone="cho" title="Hết thời hạn bảo hành không tự coi là hoàn thành bảo hành">
                  Tiền giữ lại và bảo lãnh bảo hành chỉ nên hoàn trả, giải tỏa khi đã có xác nhận hoàn thành bảo hành. Quy tắc này chưa được pháp chế xác nhận nên phần mềm cảnh báo và yêu cầu ghi lý do, chưa chặn hẳn.
                </Notice>
              </>
            )}
            <DataTable
              caption="Các đợt bảo hành của dự án"
              columns={columns}
              rows={rows}
              rowKey={(w) => w.id}
              rowTone={(w) => (w.hetHanChuaXacNhan ? 'loi' : undefined)}
              empty={{ title: 'Chưa có đợt bảo hành nào.', hint: 'Lập đợt bảo hành theo hợp đồng khi bàn giao công trình, hạng mục.' }}
            />
          </>
        )}
      </Status>
    </>
  );
}

function WarrantyFields({ form, set, contracts, edit = false }: { form: WarrantyForm; set: (change: Partial<WarrantyForm>) => void; contracts: ContractOption[]; edit?: boolean }) {
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      {!edit && (
        <SelectInput label="Hợp đồng" value={form.hopDongId} onChange={(e) => set({ hopDongId: e.target.value })}>
          <option value="">Chọn hợp đồng</option>
          {contractOptions(contracts)}
        </SelectInput>
      )}
      <TextInput label={`Phạm vi bảo hành${suffix}`} value={form.phamVi} onChange={(e) => set({ phamVi: e.target.value })} hint="Công trình hoặc hạng mục được bảo hành." />
      <DateInput label={`Bắt đầu bảo hành${suffix}`} value={form.batDau} onChange={(e) => set({ batDau: e.target.value })} />
      <DateInput label={`Hết thời hạn bảo hành${suffix}`} value={form.ketThuc} onChange={(e) => set({ ketThuc: e.target.value })} />
      <TextArea label={`Ghi chú${suffix}`} value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
    </div>
  );
}

function WarrantyCreateForm({ projectId, contracts }: { projectId: string; contracts: ContractOption[] }) {
  const [form, setForm] = useState<WarrantyForm>(EMPTY_WARRANTY_FORM);
  return (
    <Collapsible title="Lập đợt bảo hành">
      <form onSubmit={(e) => e.preventDefault()}>
        <WarrantyFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} contracts={contracts} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/bao-hanh`, toWarrantyPayload(form))} onDone={(created) => goTo(base(projectId, 'bao-hanh', (created as { id: string }).id))}>
            Lập đợt bảo hành
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function WarrantyDetail({ id, projectId, contractNumber, onChange }: { id: string; projectId: string; contractNumber: (id: string) => string; onChange: () => void }) {
  const detail = useLoad(() => api.get<Warranty>(`/bao-hanh/${id}`), [id]);
  const access = useAccess(projectId);
  const canEdit = access.can('BAO_HANH_SUA');
  const canConfirm = access.can('BAO_HANH_XAC_NHAN');
  const [version, setVersion] = useState(0);
  const done = () => {
    detail.reload();
    setVersion((v) => v + 1);
    onChange();
  };
  return (
    <Status state={detail}>
      {(w) => {
        const badge = warrantyBadge(w);
        const open = w.trangThai === 'DANG_BAO_HANH';
        return (
          <Card
            title={`Bảo hành — ${w.phamVi}`}
            tone={w.hetHanChuaXacNhan ? 'loi' : undefined}
            actions={
              <>
                <StatusBadge tone={badge.tone}>{badge.text}</StatusBadge> <a href={href(base(projectId, 'bao-hanh'))}>Đóng</a>
              </>
            }
          >
            <p className="ui-chu-phu">
              Hợp đồng {contractNumber(w.hopDongId) || '—'} · thời hạn {formatDate(w.batDau)} – {formatDate(w.ketThuc)}
              {open ? ` (${daysText(w.soNgayConLai)})` : ''} · người lập: {w.nguoiLap ?? '—'}
              {w.ghiChu ? ` · ${w.ghiChu}` : ''}
            </p>
            {w.hetHanChuaXacNhan && (
              <Notice passive tone="loi" title="Đã hết thời hạn bảo hành nhưng chưa có xác nhận hoàn thành bảo hành">
                Hết hạn không tự coi là hoàn thành: chưa đủ điều kiện hoàn trả tiền giữ lại, giải tỏa bảo lãnh bảo hành. Cần ghi nhận xác nhận hoàn thành bảo hành theo văn bản của chủ đầu tư.
              </Notice>
            )}
            {w.trangThai === 'DA_XAC_NHAN_HOAN_THANH' && (
              <Notice passive tone="dat" title="Đã có xác nhận hoàn thành bảo hành">
                Văn bản: {w.vanBanXacNhan} · ngày {formatDate(w.ngayXacNhan)} · người ghi nhận: {w.nguoiXacNhan ?? '—'}
              </Notice>
            )}
            {w.trangThai === 'HUY' && <p className="ui-chu-phu">Lý do hủy: {w.lyDoHuy}</p>}
            <ClaimsTable claims={w.yeuCauSuaChua} canEdit={canEdit} onDone={done} />
            <Files title="Văn bản xác nhận, biên bản sửa chữa" entityType="Warranty" entityId={w.id} canAdd={canEdit || canConfirm} addLabel="Đính kèm bản quét" />
            {open && canEdit && <ClaimCreateForm warrantyId={w.id} onDone={done} />}
            {open && canConfirm && <CompleteForm warranty={w} selfMade={access.isMe(w.nguoiLapId)} onDone={done} />}
            {open && canEdit && (
              <>
                <WarrantyEditForm key={`${w.ketThuc}-${w.phamVi}`} warranty={w} onDone={done} />
                <ReasonAction label="Lý do hủy (lập nhầm)" button="Hủy đợt bảo hành" variant="nguy-hiem" send={(body) => api.post(`/bao-hanh/${w.id}/huy`, body)} onDone={done} />
              </>
            )}
            <ReleaseCard key={version} contractId={w.hopDongId} projectId={projectId} contractNumber={contractNumber(w.hopDongId)} />
            <History rows={w.lichSu} />
          </Card>
        );
      }}
    </Status>
  );
}

function ClaimsTable({ claims, canEdit, onDone }: { claims: Claim[]; canEdit: boolean; onDone: () => void }) {
  const columns: Column<Claim>[] = [
    { key: 'so', header: 'Số', numeric: true, render: (c) => c.so },
    { key: 'noi-dung', header: 'Nội dung cần sửa chữa', wide: true, render: (c) => `${c.noiDung}${c.viTri ? ` — ${c.viTri}` : ''}` },
    { key: 'yeu-cau', header: 'Ngày yêu cầu', render: (c) => formatDate(c.ngayYeuCau) },
    { key: 'han', header: 'Hạn sửa', render: (c) => formatDate(c.hanSua) },
    {
      key: 'trang-thai', header: 'Trạng thái',
      render: (c) => (
        <>
          <StatusBadge tone={CLAIM_STATUS_TONE[c.trangThai] ?? 'nhap'}>{CLAIM_STATUS_LABELS[c.trangThai] ?? c.trangThai}</StatusBadge> {c.quaHan && <StatusBadge tone="loi">quá hạn sửa</StatusBadge>}
          {c.ngaySuaXong ? <span className="ui-chu-phu ui-chu-nho"> {formatDate(c.ngaySuaXong)}</span> : null}
        </>
      ),
    },
  ];
  const open = claims.filter((c) => c.trangThai === 'MO');
  return (
    <>
      <DataTable caption="Yêu cầu sửa chữa bảo hành" columns={columns} rows={claims} rowKey={(c) => c.id} rowTone={(c) => (c.quaHan ? 'loi' : undefined)} empty={{ title: 'Chưa có yêu cầu sửa chữa nào.' }} />
      {canEdit && open.map((c) => <ClaimActions key={c.id} claim={c} onDone={onDone} />)}
    </>
  );
}

function ClaimActions({ claim, onDone }: { claim: Claim; onDone: () => void }) {
  const [form, setForm] = useState({ ngaySuaXong: '', ghiChu: '' });
  return (
    <Collapsible title={`Đóng yêu cầu sửa chữa số ${claim.so}`}>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <DateInput label={`Ngày sửa xong (yêu cầu ${claim.so})`} value={form.ngaySuaXong} onChange={(e) => setForm({ ...form, ngaySuaXong: e.target.value })} />
          <TextInput label={`Kết quả sửa chữa (yêu cầu ${claim.so})`} value={form.ghiChu} onChange={(e) => setForm({ ...form, ghiChu: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/yeu-cau-sua-chua/${claim.id}/da-sua`, toClaimFixedPayload(form))} onDone={onDone}>
            Ghi đã sửa xong
          </ActionButton>
        </div>
      </form>
      <ReasonAction label={`Lý do hủy yêu cầu ${claim.so}`} button="Hủy yêu cầu" variant="nguy-hiem" send={(body) => api.post(`/yeu-cau-sua-chua/${claim.id}/huy`, body)} onDone={onDone} />
    </Collapsible>
  );
}

function ClaimCreateForm({ warrantyId, onDone }: { warrantyId: string; onDone: () => void }) {
  const [form, setForm] = useState<ClaimForm>(EMPTY_CLAIM_FORM);
  const set = (change: Partial<ClaimForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Collapsible title="Thêm yêu cầu sửa chữa">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextArea label="Nội dung cần sửa chữa" value={form.noiDung} onChange={(e) => set({ noiDung: e.target.value })} />
          <TextInput label="Vị trí" value={form.viTri} onChange={(e) => set({ viTri: e.target.value })} />
          <DateInput label="Ngày yêu cầu" value={form.ngayYeuCau} onChange={(e) => set({ ngayYeuCau: e.target.value })} />
          <DateInput label="Hạn sửa" value={form.hanSua} onChange={(e) => set({ hanSua: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => api.post(`/bao-hanh/${warrantyId}/yeu-cau-sua-chua`, toClaimPayload(form))}
            onDone={() => {
              setForm(EMPTY_CLAIM_FORM);
              onDone();
            }}
          >
            Thêm yêu cầu sửa chữa
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function CompleteForm({ warranty, selfMade, onDone }: { warranty: Warranty; selfMade: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ vanBan: '', ngay: '' });
  if (selfMade) {
    return (
      <Notice passive tone="tin" title="Người lập không tự ghi nhận xác nhận hoàn thành">
        Đợt bảo hành này do bạn lập; cần người khác có quyền ghi nhận xác nhận hoàn thành bảo hành.
      </Notice>
    );
  }
  return (
    <Card title="Ghi nhận xác nhận hoàn thành bảo hành">
      {warranty.soYeuCauDangMo > 0 && <p className="ui-chu-phu">Còn {warranty.soYeuCauDangMo} yêu cầu sửa chữa chưa sửa xong: máy chủ sẽ chưa cho ghi nhận.</p>}
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextInput label="Văn bản xác nhận hoàn thành bảo hành" value={form.vanBan} onChange={(e) => setForm({ ...form, vanBan: e.target.value })} hint="Số, ngày văn bản của chủ đầu tư." />
          <DateInput label="Ngày xác nhận" value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/bao-hanh/${warranty.id}/xac-nhan-hoan-thanh`, toCompletePayload(form))} onDone={onDone}>
            Ghi nhận xác nhận hoàn thành
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

function WarrantyEditForm({ warranty, onDone }: { warranty: Warranty; onDone: () => void }) {
  const [form, setForm] = useState<WarrantyForm>(() => warrantyToForm(warranty));
  return (
    <Collapsible title="Sửa hoặc gia hạn bảo hành">
      <form onSubmit={(e) => e.preventDefault()}>
        <WarrantyFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} contracts={[]} edit />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/bao-hanh/${warranty.id}`, toWarrantyPayload(form))} onDone={onDone}>
            Lưu thay đổi
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

interface RetentionView {
  duocHoanTra: boolean;
  releaseEvidence: string | null;
  releaseConditionText: string;
}
interface GuaranteeRow {
  id: string;
  contractId: string | null;
  type: string;
  letterNumber: string;
  amount: string;
  expiryDate: string;
  trangThaiThucTe: string;
  bank: { name: string };
}

/**
 * PL-19 (TC-PL-013): điều kiện hoàn trả tiền giữ lại và giải tỏa bảo lãnh bảo hành của hợp đồng. Máy chủ quyết định: đủ điều kiện
 * thì làm bình thường; chưa đủ thì phải ghi lý do (quy tắc đang là cảnh báo) hoặc không làm được (quy tắc đã được pháp chế xác nhận).
 */
function ReleaseCard({ contractId, projectId, contractNumber }: { contractId: string; projectId: string; contractNumber: string }) {
  const cond = useLoad(() => api.get<ReleaseCondition>(`/hop-dong/${contractId}/bao-hanh/dieu-kien-hoan-tra`), [contractId]);
  const retention = useLoad(() => api.get<RetentionView | null>(`/hop-dong/${contractId}/giu-lai`).catch(() => null), [contractId]);
  const guarantees = useLoad(() => api.get<GuaranteeRow[]>(`/bao-lanh?duAnId=${projectId}&loai=BAO_HANH`).catch(() => [] as GuaranteeRow[]), [projectId]);
  const access = useAccess(projectId);
  const [release, setRelease] = useState({ chungCu: '', lyDo: '' });
  const reload = () => {
    cond.reload();
    retention.reload();
    guarantees.reload();
  };
  return (
    <Status state={cond}>
      {(c) => {
        const mode = releaseMode(c);
        const mine = (Array.isArray(guarantees.data) ? guarantees.data : []).filter((g) => g.contractId === contractId && g.type === 'BAO_HANH');
        return (
          <Card title={`Hoàn trả tiền giữ lại, giải tỏa bảo lãnh bảo hành — hợp đồng ${contractNumber || ''}`} tone={mode === 'DUOC' ? undefined : 'cho'}>
            <Notice passive tone={c.duDieuKien ? 'dat' : 'cho'} title={c.duDieuKien ? 'Đã đủ điều kiện về bảo hành' : 'Chưa đủ điều kiện về bảo hành'}>
              {c.thongDiep}
              {c.kiemTraPhapLy[0]?.rule && !c.duDieuKien ? ` Quy tắc ${c.kiemTraPhapLy[0].ruleCode} (${c.kiemTraPhapLy[0].rule.legalStatus}): ${mode === 'CHAN' ? 'không cho hoàn trả, giải tỏa.' : 'phải ghi rõ lý do nếu vẫn hoàn trả, giải tỏa.'}` : ''}
            </Notice>
            {retention.data && (
              <>
                <p>
                  Tiền giữ lại: {retention.data.duocHoanTra ? `đã xác nhận được hoàn trả (${retention.data.releaseEvidence ?? ''})` : `chưa xác nhận hoàn trả — điều kiện: ${retention.data.releaseConditionText}`}
                </p>
                {!retention.data.duocHoanTra && access.can('PHU_LUC_DUYET') && mode !== 'CHAN' && (
                  <form onSubmit={(e) => e.preventDefault()}>
                    <div className="ui-luoi-o">
                      <TextInput label="Chứng cứ hoàn trả tiền giữ lại" value={release.chungCu} onChange={(e) => setRelease({ ...release, chungCu: e.target.value })} hint="Ví dụ số biên bản xác nhận hoàn thành bảo hành." />
                      {mode === 'CAN_LY_DO' && <TextInput label="Lý do hoàn trả khi chưa có xác nhận hoàn thành bảo hành" value={release.lyDo} onChange={(e) => setRelease({ ...release, lyDo: e.target.value })} />}
                    </div>
                    <div className="ui-thanh">
                      <ActionButton action={async () => api.post(`/hop-dong/${contractId}/giu-lai/xac-nhan-hoan-tra`, toRetentionReleasePayload(release, mode))} onDone={reload}>
                        Xác nhận hoàn trả tiền giữ lại
                      </ActionButton>
                    </div>
                  </form>
                )}
              </>
            )}
            {mine.map((g) => (
              <RevokeForm key={g.id} guarantee={g} mode={mode} canRevoke={access.can('BAO_LANH_SUA')} onDone={reload} />
            ))}
          </Card>
        );
      }}
    </Status>
  );
}

function RevokeForm({ guarantee, mode, canRevoke, onDone }: { guarantee: GuaranteeRow; mode: 'DUOC' | 'CAN_LY_DO' | 'CHAN'; canRevoke: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ ngay: '', vanBan: '', lyDo: '' });
  const name = `Bảo lãnh bảo hành số ${guarantee.letterNumber}`;
  if (guarantee.trangThaiThucTe === 'DA_THU_HOI') return <p>{name}: đã giải tỏa.</p>;
  return (
    <>
      <p>
        {name} ({guarantee.bank.name}) — {formatMoney(guarantee.amount)} đồng, hết hạn {formatDate(guarantee.expiryDate)}: chưa giải tỏa.
      </p>
      {canRevoke && mode !== 'CHAN' && (
        <form onSubmit={(e) => e.preventDefault()}>
          <div className="ui-luoi-o">
            <DateInput label={`Ngày giải tỏa (${guarantee.letterNumber})`} value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
            <TextInput label={`Văn bản giải tỏa (${guarantee.letterNumber})`} value={form.vanBan} onChange={(e) => setForm({ ...form, vanBan: e.target.value })} />
            {mode === 'CAN_LY_DO' && <TextInput label={`Lý do giải tỏa khi chưa có xác nhận hoàn thành bảo hành (${guarantee.letterNumber})`} value={form.lyDo} onChange={(e) => setForm({ ...form, lyDo: e.target.value })} />}
          </div>
          <div className="ui-thanh">
            <ActionButton variant="phu" action={async () => api.post(`/bao-lanh/${guarantee.id}/thu-hoi`, toRevokePayload(form, mode))} onDone={onDone}>
              Giải tỏa bảo lãnh bảo hành
            </ActionButton>
          </div>
        </form>
      )}
    </>
  );
}

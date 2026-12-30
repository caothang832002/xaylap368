// M6-3 (docs/46 mục M6; PL-05, PL-06, PL-07, PL-02): màn hình hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ của dự án.
// Giao diện KHÔNG tự tính và không tự quyết: hồ sơ đủ hay chưa, tỷ lệ theo hạng mục, trạng thái hiển thị của từng mục, chứng từ
// nào bắt buộc, cảnh báo thiếu chứng nhận hợp quy, bản vẽ nào là bản hiện hành, "người lập không tự ghi nhận duyệt" đều do máy chủ
// trả về; nút chỉ ẩn bớt theo quyền cho gọn, máy chủ vẫn là nơi từ chối.
// Bộ mục mặc định và danh sách chứng từ bắt buộc là CHUA-DOI-CHIEU: màn hình ghi rõ, không khẳng định "đủ" là đủ theo quy định.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { FileCheck2, FolderCheck, PencilRuler, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, Collapsible, DataTable, DateInput, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import {
  CDE_STATE_TONE, cdeCountText, cdeLabel, supersededText, cdeTotals, currentText, DOC_KIND_ATTACHMENT, DOC_KIND_LABELS, DOSSIER_HISTORY_LABELS, DOSSIER_TABS, DRAWING_KIND_LABELS, drawingToForm, EMPTY_APPROVE_FORM, EMPTY_DRAWING_FORM, EMPTY_ITEM_FORM, EMPTY_LOT_FORM, EMPTY_REVISION_FORM,
  isShared, ITEM_STATUS_LABELS, ITEM_STATUS_TONE, itemToForm, lotDocText, lotToForm, PARTY_LABELS, ratioText, REVISION_STATUS_LABELS, REVISION_STATUS_TONE, SOURCE_LABELS, TEST_RESULT_LABELS, toApprovePayload, toDrawingPayload,
  toItemCreatePayload, toItemUpdatePayload, toLotPayload, toRevisionPayload, toStatusPayload,
  type ApproveForm, type DossierItem, type DossierItemDetail, type DossierTab, type DossierTree, type Drawing, type DrawingForm, type DrawingHeader, type ItemForm, type Lot, type LotDetail, type LotForm, type Revision, type RevisionForm,
  type StatusForm,
} from '../dossier/model';
import type { Catalog, Watchers } from '../dossier/drawing-catalog';
import type { HistoryRow } from '../fieldwork/model';
import { formatDate } from '../format';
import { vnToday } from '../safety/model';
import { TrailLink } from '../audit/TrailLink';
import { href } from '../router';
import { goTo } from './CreateForms';
import { DrawingCatalogView, FollowControl, NewDrawingNotice, RevisionCompare, RevisionFiles, UnacknowledgedCard, WatchersCard } from './DrawingCatalog';
import { DrawingOverlayCompare, DrawingMarkup } from './DrawingOverlay';
import { DrawingPins } from './DrawingPins';
import { Files, options, ReasonAction, useAccess, useWbsOptions, WbsSelect } from './FieldworkPage';

const dateTime = (value: string | null) => (value ? `${formatDate(value)} ${new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '—');

/** Trang hồ sơ của dự án. Ai xem được dự án thì xem được cả ba thẻ (không có đơn giá, giá trị). */
export function DossierProjectPage({ projectId, tab, itemId }: { projectId: string; tab: DossierTab; itemId: string | null }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Hồ sơ hoàn thành' }]} />
      <PageHeader title={`Hồ sơ hoàn thành, vật liệu, bản vẽ${project.data ? ` — ${project.data.name}` : ''}`} />
      <Tabs label="Các phần của hồ sơ" active={tab} items={DOSSIER_TABS.map(([code, text]) => ({ id: code, label: text, href: href(`du-an/${projectId}/ho-so/${code}`) }))} />
      {tab === 'hoan-thanh' && <CompletionTab projectId={projectId} itemId={itemId} />}
      {tab === 'vat-lieu' && <LotsTab projectId={projectId} itemId={itemId} />}
      {tab === 'ban-ve' && <DrawingsTab projectId={projectId} itemId={itemId} />}
    </section>
  );
}

function History({ rows }: { rows: HistoryRow[] }) {
  return (
    <Collapsible title="Lịch sử thao tác">
      <ul className="ui-ds-gon">
        {rows.map((h, i) => (
          <li key={i}>
            {dateTime(h.luc)} — {DOSSIER_HISTORY_LABELS[h.thaoTac] ?? h.thaoTac}
            {h.nguoi ? ` — ${h.nguoi}` : ''}
            {h.ghiChu ? `: ${h.ghiChu}` : ''}
          </li>
        ))}
      </ul>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Hồ sơ hoàn thành (PL-05)

export function CompletionTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const tree = useLoad(() => api.get<DossierTree>(`/du-an/${projectId}/ho-so-hoan-thanh`), [projectId]);
  const access = useAccess(projectId);
  const canEdit = access.can('HO_SO_HOAN_THANH_SUA');
  const columns: Column<DossierItem>[] = [
    { key: 'ma', header: 'Mã', render: (r) => <span className="ui-giu-dong">{`${'— '.repeat(r.cap - 1)}${r.ma}`}</span> },
    { key: 'ten', header: 'Mục hồ sơ', wide: true, render: (r) => (r.laNhom ? <strong>{r.ten}</strong> : <a href={href(`du-an/${projectId}/ho-so/hoan-thanh/${r.id}`)}>{r.ten}</a>) },
    { key: 'ben', header: 'Bên chịu trách nhiệm', render: (r) => PARTY_LABELS[r.benChiuTrachNhiem] ?? r.benChiuTrachNhiem },
    { key: 'bat-buoc', header: 'Bắt buộc', render: (r) => (r.laNhom ? '' : r.batBuoc ? 'Có' : 'Không') },
    { key: 'tai-lieu', header: 'Tài liệu', numeric: true, render: (r) => (r.laNhom ? '' : r.soTaiLieuTuGom + r.soTep) },
    {
      key: 'trang-thai', header: 'Trạng thái',
      render: (r) =>
        r.laNhom ? (
          <span className="ui-chu-phu">{r.tyLe ? ratioText(r.tyLe) : ''}</span>
        ) : (
          <>
            <StatusBadge tone={ITEM_STATUS_TONE[r.trangThai ?? ''] ?? 'nhap'}>{ITEM_STATUS_LABELS[r.trangThai ?? ''] ?? r.trangThai}</StatusBadge> {r.canhBao && <StatusBadge tone="loi">cần xem lại</StatusBadge>}
          </>
        ),
    },
  ];
  return (
    <>
      {itemId && <ItemDetail key={itemId} id={itemId} projectId={projectId} canEdit={canEdit} onChange={tree.reload} />}
      <Status state={tree}>
        {(t) =>
          !t.daKhoiTao ? (
            <Card title="Dự án chưa có danh mục hồ sơ hoàn thành">
              <p>Khởi tạo danh mục từ bộ mục mặc định của công ty, sau đó thêm, sửa, bỏ mục cho hợp với dự án. Mục theo hạng mục được tách theo từng hạng mục gốc của dự án.</p>
              <Notice passive tone="cho" title={`Bộ mục mặc định: ${t.trangThaiDoiChieu}`}>
                Bộ mục mặc định chưa được đối chiếu với phụ lục danh mục hồ sơ hoàn thành của quy định hiện hành. Cần phòng kỹ thuật, pháp chế rà lại trước khi dùng để nộp.
              </Notice>
              {canEdit && (
                <div className="ui-thanh">
                  <ActionButton action={() => api.post(`/du-an/${projectId}/ho-so-hoan-thanh/khoi-tao`)} onDone={tree.reload}>
                    Khởi tạo danh mục
                  </ActionButton>
                </div>
              )}
            </Card>
          ) : (
            <>
              {!itemId && (
                <>
                  <KpiRow>
                    <Kpi label="Hồ sơ hoàn thành" value={t.du ? 'Đủ' : 'Chưa đủ'} tone={t.du ? 'dat' : 'cho'} icon={<FolderCheck />} note="theo danh mục của dự án" />
                    <Kpi label="Mục bắt buộc đã đủ" value={t.tong.tyLePhanTram === null ? '—' : `${t.tong.tyLePhanTram}%`} note={ratioText(t.tong)} tone="tin" />
                    <Kpi label="Mục bắt buộc còn thiếu" value={t.thieu.length} tone={t.thieu.length ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                  </KpiRow>
                  <Notice passive tone="cho" title={`Danh mục: ${t.trangThaiDoiChieu}`}>
                    "Đủ" ở đây là đủ theo danh mục của dự án; bộ mục chưa được đối chiếu với quy định nên phần mềm không khẳng định hồ sơ đã đủ theo quy định. Phần mềm chỉ báo, không chặn việc nào.
                  </Notice>
                  <div className="ui-thanh">
                    <Button variant="phu" onClick={() => void downloadFile(`/du-an/${projectId}/ho-so-hoan-thanh/muc-luc/xuat-excel`, 'muc-luc-ho-so-hoan-thanh.xlsx')}>
                      Tải mục lục (Excel)
                    </Button>
                    <Button variant="phu" onClick={() => void downloadFile(`/du-an/${projectId}/ho-so-hoan-thanh/goi`, 'ho-so-hoan-thanh.zip')}>
                      Tải gói hồ sơ (tệp nén)
                    </Button>
                    <span className="ui-chu-phu ui-chu-nho">Gói nén xếp tệp theo đúng cây danh mục, kèm mục lục. Nhật ký thi công in từ màn hình nhật ký.</span>
                  </div>
                  <Card title="Tỷ lệ hoàn thành hồ sơ theo hạng mục">
                    <DataTable
                      caption="Tỷ lệ hoàn thành hồ sơ theo hạng mục"
                      columns={[
                        { key: 'hang-muc', header: 'Hạng mục', wide: true, render: (r) => `${r.maHangMuc ? `${r.maHangMuc} — ` : ''}${r.tenHangMuc ?? '—'}` },
                        { key: 'bat-buoc', header: 'Mục bắt buộc', numeric: true, render: (r) => r.soMucBatBuoc },
                        { key: 'du', header: 'Đã đủ', numeric: true, render: (r) => r.soMucDu },
                        { key: 'ty-le', header: 'Tỷ lệ', numeric: true, render: (r) => (r.tyLePhanTram === null ? '—' : `${r.tyLePhanTram}%`) },
                      ]}
                      rows={t.theoHangMuc}
                      rowKey={(r) => r.hangMucId ?? 'chung'}
                    />
                  </Card>
                </>
              )}
              <DataTable
                caption="Danh mục hồ sơ hoàn thành"
                columns={columns}
                rows={t.muc}
                rowKey={(r) => r.id}
                rowTone={(r) => (r.laNhom ? undefined : r.batBuoc && r.trangThai === 'CHUA_CO' ? 'loi' : r.batBuoc && r.trangThai === 'DANG_LAP' ? 'cho' : undefined)}
              />
              {!itemId && canEdit && <ItemCreateForm projectId={projectId} groups={t.muc.filter((m) => m.laNhom)} onDone={tree.reload} />}
            </>
          )
        }
      </Status>
    </>
  );
}

function ItemFields({ form, set, projectId, groups, edit = false }: { form: ItemForm; set: (change: Partial<ItemForm>) => void; projectId: string; groups?: DossierItem[]; edit?: boolean }) {
  const nodes = useWbsOptions(projectId);
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      {!edit && <TextInput label="Mã mục" value={form.ma} onChange={(e) => set({ ma: e.target.value })} hint="Ví dụ D.1 — chữ, số, dấu chấm, gạch." />}
      <TextInput label={`Tên mục${suffix}`} value={form.ten} onChange={(e) => set({ ten: e.target.value })} />
      {!edit && (
        <SelectInput label="Thuộc nhóm" value={form.mucChaId} onChange={(e) => set({ mucChaId: e.target.value })}>
          <option value="">Không thuộc nhóm nào</option>
          {(groups ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.ma} {g.ten}
            </option>
          ))}
        </SelectInput>
      )}
      <SelectInput label={`Bên chịu trách nhiệm${suffix}`} value={form.benChiuTrachNhiem} onChange={(e) => set({ benChiuTrachNhiem: e.target.value })}>
        {options(PARTY_LABELS)}
      </SelectInput>
      <TextInput label={`Tên đơn vị, người phụ trách${suffix}`} value={form.ghiChuBenChiuTrachNhiem} onChange={(e) => set({ ghiChuBenChiuTrachNhiem: e.target.value })} />
      {!form.laNhom && (
        <>
          <SelectInput label={`Tự gom tài liệu từ${suffix}`} value={form.nguonTuGom} onChange={(e) => set({ nguonTuGom: e.target.value })}>
            <option value="">Không tự gom (đính kèm tệp)</option>
            {options(SOURCE_LABELS)}
          </SelectInput>
          <WbsSelect label={`Hạng mục${suffix}`} value={form.hangMucId} onChange={(hangMucId) => set({ hangMucId })} nodes={nodes} />
        </>
      )}
      <TextArea label={`Ghi chú${suffix}`} value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      <CheckInput checked={form.batBuoc} onChange={(e) => set({ batBuoc: e.target.checked })}>
        Mục bắt buộc{suffix}
      </CheckInput>
      {!edit && (
        <CheckInput checked={form.laNhom} onChange={(e) => set({ laNhom: e.target.checked })}>
          Là nhóm (chỉ để gom các mục con)
        </CheckInput>
      )}
    </div>
  );
}

function ItemCreateForm({ projectId, groups, onDone }: { projectId: string; groups: DossierItem[]; onDone: () => void }) {
  const [form, setForm] = useState<ItemForm>(EMPTY_ITEM_FORM);
  return (
    <Collapsible title="Thêm mục hồ sơ">
      <form onSubmit={(e) => e.preventDefault()}>
        <ItemFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} groups={groups} />
        <div className="ui-thanh">
          <ActionButton
            action={async () => api.post(`/du-an/${projectId}/ho-so-hoan-thanh/muc`, toItemCreatePayload(form))}
            onDone={() => {
              setForm(EMPTY_ITEM_FORM);
              onDone();
            }}
          >
            Thêm mục
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function ItemDetail({ id, projectId, canEdit, onChange }: { id: string; projectId: string; canEdit: boolean; onChange: () => void }) {
  const detail = useLoad(() => api.get<DossierItemDetail>(`/ho-so-hoan-thanh/muc/${id}`), [id]);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(i) => (
        <Card
          title={`${i.ma} — ${i.ten}`}
          actions={
            <>
              {i.trangThai && <StatusBadge tone={ITEM_STATUS_TONE[i.trangThai] ?? 'nhap'}>{ITEM_STATUS_LABELS[i.trangThai] ?? i.trangThai}</StatusBadge>} <a href={href(`du-an/${projectId}/ho-so/hoan-thanh`)}>Đóng</a>
            </>
          }
        >
          <p className="ui-chu-phu">
            Bên chịu trách nhiệm: {PARTY_LABELS[i.benChiuTrachNhiem] ?? i.benChiuTrachNhiem}
            {i.ghiChuBenChiuTrachNhiem ? ` (${i.ghiChuBenChiuTrachNhiem})` : ''} · {i.batBuoc ? 'bắt buộc' : 'không bắt buộc'}
            {i.nguonTuGom ? ` · tự gom từ: ${(SOURCE_LABELS[i.nguonTuGom] ?? i.nguonTuGom).toLowerCase()}` : ''}
            {i.nguoiGhiTrangThai ? ` · ghi trạng thái: ${i.nguoiGhiTrangThai}, ${dateTime(i.ghiTrangThaiLuc)}` : ''}
          </p>
          {i.ghiChu && <p>{i.ghiChu}</p>}
          {i.trangThai === 'KHONG_AP_DUNG' && <Notice passive>Không áp dụng. Lý do: {i.lyDoKhongApDung ?? '—'}</Notice>}
          {i.canhBao && (
            <Notice passive tone="loi" title="Cần xem lại">
              {i.canhBao}
            </Notice>
          )}
          {i.nguonTuGom && (
            <div role="group" aria-label="Tài liệu tự gom">
              <strong>Tài liệu tự gom ({i.taiLieuTuGom.length})</strong>
              {i.taiLieuTuGom.length === 0 ? (
                <p className="ui-chu-phu">Chưa có tài liệu nào trong phần mềm cho mục này.</p>
              ) : (
                <ul className="ui-ds-gon">
                  {i.taiLieuTuGom.map((d) => (
                    <li key={d.id}>
                      {d.ten}
                      {d.ngay ? <span className="ui-chu-phu ui-chu-nho"> {formatDate(d.ngay)}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {!i.laNhom && <Files title={`Tệp đính kèm của mục (${i.soTep})`} entityType="CompletionItem" entityId={i.id} canAdd={canEdit} addLabel="Chọn tệp của mục hồ sơ" onChange={done} />}
          {!i.laNhom && canEdit && <StatusCard key={i.trangThaiDaGhi ?? ''} item={i} onDone={done} />}
          {canEdit && (
            <>
              <ItemEditForm key={`${i.ten}-${i.benChiuTrachNhiem}-${i.batBuoc}-${i.nguonTuGom}-${i.hangMucId}`} item={i} onDone={done} />
              <div className="ui-thanh">
                <ActionButton variant="nguy-hiem" action={() => api.delete(`/ho-so-hoan-thanh/muc/${i.id}`)} onDone={() => { onChange(); goTo(`du-an/${projectId}/ho-so/hoan-thanh`); }}>
                  Xóa mục
                </ActionButton>
                <span className="ui-chu-phu ui-chu-nho">Chỉ xóa được mục chưa có tệp; nhóm phải hết mục con. Mục không cần thì ghi "không áp dụng" kèm lý do.</span>
              </div>
            </>
          )}
          <History rows={i.lichSu} />
        </Card>
      )}
    </Status>
  );
}

function StatusCard({ item, onDone }: { item: DossierItemDetail; onDone: () => void }) {
  const [form, setForm] = useState<StatusForm>({ trangThai: item.trangThaiDaGhi ?? '', lyDo: item.lyDoKhongApDung ?? '', ghiChu: '' });
  const set = (change: Partial<StatusForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Card title="Ghi trạng thái của mục">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Trạng thái" value={form.trangThai} onChange={(e) => set({ trangThai: e.target.value })} hint='Ghi "đủ" khi mục đã có tài liệu; phần mềm không tự ghi "đủ".'>
            <option value="">Chọn trạng thái</option>
            {options(ITEM_STATUS_LABELS)}
          </SelectInput>
          {form.trangThai === 'KHONG_AP_DUNG' && <TextInput label="Lý do không áp dụng" value={form.lyDo} onChange={(e) => set({ lyDo: e.target.value })} />}
          <TextInput label="Ghi chú trạng thái" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton action={async () => api.post(`/ho-so-hoan-thanh/muc/${item.id}/trang-thai`, toStatusPayload(form))} onDone={onDone}>
            Ghi trạng thái
          </ActionButton>
        </div>
      </form>
    </Card>
  );
}

function ItemEditForm({ item, onDone }: { item: DossierItemDetail; onDone: () => void }) {
  const [form, setForm] = useState<ItemForm>(() => itemToForm(item));
  return (
    <Collapsible title="Sửa mục hồ sơ">
      <form onSubmit={(e) => e.preventDefault()}>
        <ItemFields edit form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={item.projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/ho-so-hoan-thanh/muc/${item.id}`, toItemUpdatePayload(form))} onDone={onDone}>
            Lưu mục đã sửa
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Hồ sơ vật liệu (PL-06)

export function LotsTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<Lot[]>(`/du-an/${projectId}/ho-so-vat-lieu`), [projectId]);
  const access = useAccess(projectId);
  const canEdit = access.can('HO_SO_VAT_LIEU_SUA');
  const columns: Column<Lot>[] = [
    { key: 'so', header: 'Số', render: (r) => <a href={href(`du-an/${projectId}/ho-so/vat-lieu/${r.id}`)}>{r.so}</a> },
    { key: 'vat-tu', header: 'Vật liệu', wide: true, render: (r) => (r.vatTu ? `${r.vatTu.ten}` : '—') },
    { key: 'lo', header: 'Số lô', render: (r) => r.soLo },
    { key: 'ncc', header: 'Nhà cung cấp', render: (r) => r.tenNhaCungCap ?? '—' },
    { key: 'ngay', header: 'Ngày nhập', render: (r) => (r.ngayNhap ? formatDate(r.ngayNhap) : '—') },
    { key: 'phieu', header: 'Phiếu nhập', render: (r) => (r.phieuNhap ? <a href={href(`phieu-kho/${r.phieuNhap.id}`)}>{r.phieuNhap.so}</a> : '—') },
    { key: 'thi-nghiem', header: 'Thí nghiệm', render: (r) => (r.ketQuaThiNghiem ? <StatusBadge tone={r.ketQuaThiNghiem === 'DAT' ? 'dat' : 'loi'}>{TEST_RESULT_LABELS[r.ketQuaThiNghiem] ?? r.ketQuaThiNghiem}</StatusBadge> : '—') },
    { key: 'chung-tu', header: 'Chứng từ', render: (r) => <StatusBadge tone={r.du ? 'dat' : r.thieu.includes('HOP_QUY') ? 'loi' : 'cho'}>{lotDocText(r)}</StatusBadge> },
  ];
  return (
    <>
      {itemId && <LotDetailCard key={itemId} id={itemId} projectId={projectId} canEdit={canEdit} onChange={list.reload} />}
      {!itemId && canEdit && <LotCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <>
                <KpiRow>
                  <Kpi label="Lô vật liệu có hồ sơ" value={rows.length} icon={<FileCheck2 />} />
                  <Kpi label="Lô thiếu chứng từ bắt buộc" value={rows.filter((r) => !r.du).length} tone={rows.some((r) => !r.du) ? 'cho' : 'dat'} />
                  <Kpi label="Lô thiếu chứng nhận hợp quy" value={rows.filter((r) => r.thieu.includes('HOP_QUY')).length} tone={rows.some((r) => r.thieu.includes('HOP_QUY')) ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                </KpiRow>
                <Notice passive tone="cho" title={`Chứng từ bắt buộc: ${rows[0]?.trangThaiDoiChieu ?? 'CHUA-DOI-CHIEU'}`}>
                  Danh sách chứng từ bắt buộc là cấu hình tạm, chưa đối chiếu với quy định. Chứng nhận hợp quy chỉ bắt buộc với vật tư được đánh dấu thuộc diện. Thiếu chứng từ thì phần mềm cảnh báo (cả ở biên bản nghiệm thu có gắn lô), không chặn.
                </Notice>
              </>
            )}
            <DataTable
              caption="Hồ sơ vật liệu theo lô"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              rowTone={(r) => (r.thieu.includes('HOP_QUY') || r.ketQuaThiNghiem === 'KHONG_DAT' ? 'loi' : r.du ? undefined : 'cho')}
              empty={{ title: 'Chưa có hồ sơ vật liệu nào.', hint: 'Lập hồ sơ cho từng lô vật liệu đưa vào công trình, rồi đính kèm chứng từ xuất xứ, chất lượng, kết quả thí nghiệm, hợp quy.' }}
            />
          </>
        )}
      </Status>
    </>
  );
}

interface MaterialOption {
  id: string;
  ma: string;
  ten: string;
  donVi: string;
  thuocDienHopQuy?: boolean;
}
interface ReceiptOption {
  id: string;
  soPhieu: string;
  ngay?: string;
}
interface RecordOption {
  id: string;
  number: string;
  version: number;
  status: string;
  date: string;
}

/** Phiếu nhập kho của các kho công trình thuộc dự án. Người không được xem kho thì không có lựa chọn (máy chủ từ chối). */
function useReceiptOptions(projectId: string) {
  const receipts = useLoad(async () => {
    const warehouses = await api.get<{ id: string }[]>(`/kho?projectId=${projectId}`).catch(() => []);
    const lists = await Promise.all(warehouses.map((w) => api.get<ReceiptOption[]>(`/kho/${w.id}/phieu?loai=PHIEU_NHAP`).catch(() => [])));
    return lists.flat();
  }, [projectId]);
  return receipts.data ?? [];
}

function LotFields({ form, set, projectId, edit = false }: { form: LotForm; set: (change: Partial<LotForm>) => void; projectId: string; edit?: boolean }) {
  const nodes = useWbsOptions(projectId);
  const materials = useLoad(() => api.get<MaterialOption[]>('/vat-tu').catch(() => [] as MaterialOption[]), []);
  const records = useLoad(() => api.get<RecordOption[]>(`/du-an/${projectId}/nghiem-thu/bien-ban`).catch(() => [] as RecordOption[]), [projectId]);
  const receipts = useReceiptOptions(projectId);
  const suffix = edit ? ' (sửa)' : '';
  const toggleRecord = (id: string, on: boolean) => set({ bienBanNghiemThuIds: on ? [...new Set([...form.bienBanNghiemThuIds, id])] : form.bienBanNghiemThuIds.filter((x) => x !== id) });
  const usable = (records.data ?? []).filter((r) => r.status !== 'HUY');
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label={`Vật liệu${suffix}`} value={form.vatTuId} onChange={(e) => set({ vatTuId: e.target.value })}>
          <option value="">Chọn vật liệu trong danh mục</option>
          {(materials.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.ma} — {m.ten} ({m.donVi}){m.thuocDienHopQuy ? ' — thuộc diện hợp quy' : ''}
            </option>
          ))}
        </SelectInput>
        <TextInput label={`Số lô${suffix}`} value={form.soLo} onChange={(e) => set({ soLo: e.target.value })} />
        <TextInput label={`Nhà cung cấp${suffix}`} value={form.tenNhaCungCap} onChange={(e) => set({ tenNhaCungCap: e.target.value })} />
        <TextInput label={`Nhà sản xuất${suffix}`} value={form.nhaSanXuat} onChange={(e) => set({ nhaSanXuat: e.target.value })} />
        <TextInput label={`Số lượng của lô${suffix}`} inputMode="decimal" value={form.soLuong} onChange={(e) => set({ soLuong: e.target.value })} />
        <DateInput label={`Ngày nhập${suffix}`} value={form.ngayNhap} onChange={(e) => set({ ngayNhap: e.target.value })} />
        <SelectInput label={`Phiếu nhập kho${suffix}`} value={form.phieuNhapId} onChange={(e) => set({ phieuNhapId: e.target.value })} hint="Phiếu nhập phải có vật liệu này.">
          <option value="">Không gắn phiếu nhập</option>
          {form.phieuNhapId && !receipts.some((r) => r.id === form.phieuNhapId) && <option value={form.phieuNhapId}>(phiếu đang gắn)</option>}
          {receipts.map((r) => (
            <option key={r.id} value={r.id}>
              {r.soPhieu}
              {r.ngay ? ` — ${formatDate(r.ngay)}` : ''}
            </option>
          ))}
        </SelectInput>
        <WbsSelect label={`Hạng mục${suffix}`} value={form.hangMucId} onChange={(hangMucId) => set({ hangMucId })} nodes={nodes} />
        <SelectInput label={`Kết quả thí nghiệm${suffix}`} value={form.ketQuaThiNghiem} onChange={(e) => set({ ketQuaThiNghiem: e.target.value })}>
          <option value="">Chưa có kết quả</option>
          {options(TEST_RESULT_LABELS)}
        </SelectInput>
        <TextInput label={`Ghi chú thí nghiệm${suffix}`} value={form.ghiChuThiNghiem} onChange={(e) => set({ ghiChuThiNghiem: e.target.value })} />
        <TextArea label={`Ghi chú${suffix}`} value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      </div>
      {usable.length > 0 && (
        <div role="group" aria-label={`Biên bản nghiệm thu dùng lô này${suffix}`}>
          <strong>Biên bản nghiệm thu dùng lô này{suffix}</strong>
          <div className="ui-thanh">
            {usable.map((r) => (
              <CheckInput key={r.id} checked={form.bienBanNghiemThuIds.includes(r.id)} onChange={(e) => toggleRecord(r.id, e.target.checked)}>
                {r.number}
                {r.version > 1 ? ` (phiên bản ${r.version})` : ''} — {formatDate(r.date)}
              </CheckInput>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function LotCreateForm({ projectId }: { projectId: string }) {
  const [form, setForm] = useState<LotForm>(EMPTY_LOT_FORM);
  return (
    <Collapsible title="Lập hồ sơ lô vật liệu">
      <form onSubmit={(e) => e.preventDefault()}>
        <LotFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/ho-so-vat-lieu`, toLotPayload(form))} onDone={(created) => goTo(`du-an/${projectId}/ho-so/vat-lieu/${(created as { id: string }).id}`)}>
            Lập hồ sơ lô
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Lập xong thì đính kèm chứng từ ở trang của lô.</span>
        </div>
      </form>
    </Collapsible>
  );
}

function LotDetailCard({ id, projectId, canEdit, onChange }: { id: string; projectId: string; canEdit: boolean; onChange: () => void }) {
  const detail = useLoad(() => api.get<LotDetail>(`/ho-so-vat-lieu/${id}`), [id]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canCatalog = me.data ? canDo(me.data, 'KHO_DANH_MUC_SUA', 'BAT_KY') : false;
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(l) => (
        <Card
          tone={l.daHuy ? undefined : l.thieu.includes('HOP_QUY') ? 'loi' : l.du ? undefined : 'cho'}
          title={`Hồ sơ vật liệu ${l.so} — ${l.vatTu?.ten ?? 'vật liệu'}, lô ${l.soLo}`}
          actions={
            <>
              {l.daHuy ? <StatusBadge tone="nhap">Đã hủy</StatusBadge> : <StatusBadge tone={l.du ? 'dat' : 'cho'}>{lotDocText(l)}</StatusBadge>} <TrailLink loai="ho-so-vat-lieu" id={l.id} /> <a href={href(`du-an/${projectId}/ho-so/vat-lieu`)}>Đóng</a>
            </>
          }
        >
          <p className="ui-chu-phu">
            Nhà cung cấp: {l.tenNhaCungCap ?? '—'} · nhà sản xuất: {l.nhaSanXuat ?? '—'} · số lượng: {l.soLuong ? `${Number(l.soLuong).toLocaleString('vi-VN')} ${l.vatTu?.donVi ?? ''}` : '—'} · ngày nhập: {l.ngayNhap ? formatDate(l.ngayNhap) : '—'} · người lập: {l.nguoiLap ?? '—'}
          </p>
          <p>
            Phiếu nhập kho: {l.phieuNhap ? <a href={href(`phieu-kho/${l.phieuNhap.id}`)}>{l.phieuNhap.so}</a> : '—'} · Biên bản nghiệm thu:{' '}
            {l.bienBanNghiemThu.length === 0
              ? '—'
              : l.bienBanNghiemThu.map((b, i) => (
                  <span key={b.id}>
                    {i > 0 ? ', ' : ''}
                    <a href={href(`nghiem-thu/${b.id}`)}>{b.so}</a>
                  </span>
                ))}
            {l.ketQuaThiNghiem ? ` · Thí nghiệm: ${(TEST_RESULT_LABELS[l.ketQuaThiNghiem] ?? l.ketQuaThiNghiem).toLowerCase()}${l.ghiChuThiNghiem ? ` (${l.ghiChuThiNghiem})` : ''}` : ''}
          </p>
          {l.ghiChu && <p>{l.ghiChu}</p>}
          {l.daHuy && <Notice passive>Hồ sơ đã hủy. Lý do: {l.lyDoHuy ?? '—'}</Notice>}
          {l.canhBao.map((w, i) => (
            <Notice key={i} passive tone={w.includes('hợp quy') || w.includes('KHÔNG ĐẠT') ? 'loi' : 'cho'} title="Cảnh báo">
              {w} Phần mềm chỉ cảnh báo, không chặn.
            </Notice>
          ))}
          <p>
            Vật tư này {l.vatTu?.thuocDienHopQuy ? <strong>thuộc diện phải có chứng nhận hợp quy</strong> : 'chưa được đánh dấu thuộc diện hợp quy'}.{' '}
            {canCatalog && l.vatTu && !l.daHuy && (
              <ActionButton variant="chu" small action={() => api.patch(`/vat-tu/${l.vatTu!.id}`, { thuocDienHopQuy: !l.vatTu!.thuocDienHopQuy })} onDone={done}>
                {l.vatTu.thuocDienHopQuy ? 'Bỏ đánh dấu thuộc diện hợp quy' : 'Đánh dấu thuộc diện hợp quy'}
              </ActionButton>
            )}
          </p>
          {l.taiLieu.map((d) => (
            <Files
              key={d.loai}
              title={`${DOC_KIND_LABELS[d.loai] ?? d.loai} (${d.soTep})${d.batBuoc ? ' — bắt buộc' : ''}`}
              entityType={DOC_KIND_ATTACHMENT[d.loai] ?? d.loai}
              entityId={l.id}
              canAdd={canEdit && !l.daHuy}
              addLabel={`Chọn tệp ${(DOC_KIND_LABELS[d.loai] ?? d.loai).toLowerCase()}`}
              onChange={done}
            />
          ))}
          {canEdit && !l.daHuy && (
            <>
              <LotEditForm key={`${l.soLo}-${l.vatTu?.id}-${l.ketQuaThiNghiem}-${l.bienBanNghiemThu.length}-${l.phieuNhap?.id}`} lot={l} onDone={done} />
              <ReasonAction label="Lý do hủy hồ sơ" button="Hủy hồ sơ lô" send={(body) => api.post(`/ho-so-vat-lieu/${l.id}/huy`, body)} onDone={done} />
            </>
          )}
          <History rows={l.lichSu} />
        </Card>
      )}
    </Status>
  );
}

function LotEditForm({ lot, onDone }: { lot: LotDetail; onDone: () => void }) {
  const [form, setForm] = useState<LotForm>(() => lotToForm(lot));
  return (
    <Collapsible title="Sửa hồ sơ lô">
      <form onSubmit={(e) => e.preventDefault()}>
        <LotFields edit form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={lot.projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/ho-so-vat-lieu/${lot.id}`, toLotPayload(form, lot.nhaCungCapId))} onDone={onDone}>
            Lưu hồ sơ lô đã sửa
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Bản vẽ (PL-07)

/** Người theo dõi của dự án (chỉ người có quyền lập hoặc ghi nhận duyệt bản vẽ xem được) và mã người đang dùng; lỗi thì coi như chưa biết. */
function useWatchers(projectId: string, enabled: boolean) {
  const me = useLoad(() => api.get<{ id?: string }>('/toi'), []);
  const watchers = useLoad(() => (enabled ? api.get<Watchers>(`/du-an/${projectId}/ban-ve/theo-doi`) : Promise.resolve(null)), [projectId, enabled]);
  return { watchers: watchers.data, myId: me.data?.id ?? null, reload: watchers.reload };
}

export function DrawingsTab({ projectId, itemId }: { projectId: string; itemId: string | null }) {
  const list = useLoad(() => api.get<DrawingHeader[]>(`/du-an/${projectId}/ban-ve`), [projectId]);
  const access = useAccess(projectId);
  const canEdit = access.can('BAN_VE_SUA');
  const canApprove = access.can('BAN_VE_DUYET');
  const [ackKey, setAckKey] = useState(0);
  // M28-11: danh mục theo hạng mục từ máy chủ; không tải được (tài khoản ngoài, lỗi) thì quay về bảng phẳng như M6-3.
  const catalog = useLoad(() => api.get<Catalog>(`/du-an/${projectId}/ban-ve/danh-muc`), [projectId, ackKey]);
  const { watchers, myId, reload: reloadWatchers } = useWatchers(projectId, canEdit || canApprove);
  const columns: Column<DrawingHeader>[] = [
    { key: 'so-hieu', header: 'Số hiệu', render: (r) => <a href={href(`du-an/${projectId}/ho-so/ban-ve/${r.id}`)}>{r.soHieu}</a> },
    { key: 'ten', header: 'Bản vẽ', wide: true, render: (r) => r.ten },
    { key: 'bo-mon', header: 'Bộ môn', render: (r) => r.boMon ?? '—' },
    { key: 'hien-hanh', header: 'Bản hiện hành', render: (r) => (r.banHienHanh ? <StatusBadge tone="dat">{currentText(r.banHienHanh)}</StatusBadge> : <StatusBadge tone="loi">{currentText(null)}</StatusBadge>) },
    { key: 'hoan-cong', header: 'Hoàn công', render: (r) => (r.banHoanCong ? <StatusBadge tone="dat">{r.banHoanCong.kyHieu}</StatusBadge> : '—') },
    { key: 'cho-duyet', header: 'Chờ ghi nhận duyệt', render: (r) => (r.soBanChoDuyet ? <StatusBadge tone="cho">{r.soBanChoDuyet} bản</StatusBadge> : '—') },
    // VC-1b: bộ đếm phiên bản theo bốn trạng thái vòng đời (máy chủ đếm).
    { key: 'vong-doi', header: 'Phiên bản theo vòng đời', render: (r) => cdeCountText(r.soPhienBanTheoVongDoi) },
  ];
  const acked = () => setAckKey((k) => k + 1);
  return (
    <>
      {itemId && <DrawingDetail key={itemId} id={itemId} projectId={projectId} onChange={() => { list.reload(); acked(); }} />}
      {!itemId && <NewDrawingNotice projectId={projectId} reloadKey={ackKey} onDone={acked} />}
      {!itemId && canEdit && <DrawingCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <>
            {!itemId && (
              <KpiRow>
                <Kpi label="Bản vẽ" value={rows.length} icon={<PencilRuler />} />
                <Kpi label="Chưa có bản được duyệt" value={rows.filter((r) => !r.banHienHanh).length} tone={rows.some((r) => !r.banHienHanh) ? 'loi' : 'dat'} />
                <Kpi label="Có bản chờ ghi nhận duyệt" value={rows.filter((r) => r.soBanChoDuyet > 0).length} tone={rows.some((r) => r.soBanChoDuyet > 0) ? 'cho' : 'dat'} />
                <Kpi label="Đã có bản hoàn công" value={rows.filter((r) => r.banHoanCong).length} tone="tin" />
              </KpiRow>
            )}
            {!itemId && rows.some((r) => r.soPhienBanTheoVongDoi) && (
              <p className="ui-chu-phu" aria-label="Phiên bản theo vòng đời thông tin">
                Phiên bản theo vòng đời thông tin: {cdeCountText(cdeTotals(rows))}. Chỉ bản Phát hành đang thi công mới được dùng thi công.
              </p>
            )}
            {!itemId && rows.length > 0 && (
              <p className="ui-chu-phu">Bấm số hiệu bản vẽ để mở{canEdit ? ', thêm phiên bản mới, tải tệp lên' : ''} và so sánh các phiên bản.</p>
            )}
            {!itemId && catalog.data ? (
              <DrawingCatalogView projectId={projectId} catalog={catalog.data} canWatch watchers={watchers} myId={myId} onWatchChange={reloadWatchers} />
            ) : (
              <DataTable
                caption="Bản vẽ của công trình"
                columns={columns}
                rows={rows}
                rowKey={(r) => r.id}
                rowTone={(r) => (!r.banHienHanh ? 'loi' : r.soBanChoDuyet ? 'cho' : undefined)}
                empty={{ title: 'Chưa có bản vẽ nào.', hint: 'Lập bản vẽ theo số hiệu, thêm phiên bản thiết kế kèm tệp, rồi ghi nhận duyệt theo văn bản duyệt.' }}
              />
            )}
          </>
        )}
      </Status>
      {!itemId && watchers && <WatchersCard watchers={watchers} />}
      {!itemId && canApprove && <UnacknowledgedCard projectId={projectId} reloadKey={ackKey} />}
    </>
  );
}

function DrawingFields({ form, set, projectId, edit = false }: { form: DrawingForm; set: (change: Partial<DrawingForm>) => void; projectId: string; edit?: boolean }) {
  const nodes = useWbsOptions(projectId);
  const suffix = edit ? ' (sửa)' : '';
  return (
    <div className="ui-luoi-o">
      <TextInput label={`Số hiệu bản vẽ${suffix}`} value={form.soHieu} onChange={(e) => set({ soHieu: e.target.value })} />
      <TextInput label={`Tên bản vẽ${suffix}`} value={form.ten} onChange={(e) => set({ ten: e.target.value })} />
      <TextInput label={`Bộ môn${suffix}`} value={form.boMon} onChange={(e) => set({ boMon: e.target.value })} hint="Ví dụ kết cấu, nền móng, thoát nước." />
      <WbsSelect label={`Hạng mục${suffix}`} value={form.hangMucId} onChange={(hangMucId) => set({ hangMucId })} nodes={nodes} />
    </div>
  );
}

function DrawingCreateForm({ projectId }: { projectId: string }) {
  const [form, setForm] = useState<DrawingForm>(EMPTY_DRAWING_FORM);
  return (
    <Collapsible title="Lập bản vẽ">
      <form onSubmit={(e) => e.preventDefault()}>
        <DrawingFields form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.post<{ id: string }>(`/du-an/${projectId}/ban-ve`, toDrawingPayload(form))} onDone={(created) => goTo(`du-an/${projectId}/ho-so/ban-ve/${(created as { id: string }).id}`)}>
            Lập bản vẽ
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Lập xong thì thêm phiên bản và tệp ở trang của bản vẽ.</span>
        </div>
      </form>
    </Collapsible>
  );
}

function DrawingDetail({ id, projectId, onChange }: { id: string; projectId: string; onChange: () => void }) {
  const detail = useLoad(() => api.get<Drawing>(`/ban-ve/${id}`), [id]);
  const access = useAccess(projectId);
  const canEdit = access.can('BAN_VE_SUA');
  const canApprove = access.can('BAN_VE_DUYET');
  const canMark = access.loaded && (canEdit || access.can('TON_TAI_MO') || access.can('DE_TRINH_LAP'));
  const { watchers, myId, reload: reloadWatchers } = useWatchers(projectId, canEdit || canApprove);
  const done = () => {
    detail.reload();
    onChange();
  };
  return (
    <Status state={detail}>
      {(d) => (
        <Card
          title={`Bản vẽ ${d.soHieu} — ${d.ten}`}
          actions={
            <>
              <StatusBadge tone={d.banHienHanh ? 'dat' : 'loi'}>Bản hiện hành: {currentText(d.banHienHanh)}</StatusBadge> <TrailLink loai="ban-ve" id={d.id} /> <a href={href(`du-an/${projectId}/ho-so/ban-ve`)}>Đóng</a>
            </>
          }
        >
          <p className="ui-chu-phu">
            Bộ môn: {d.boMon ?? '—'} · bản hoàn công: {d.banHoanCong ? d.banHoanCong.kyHieu : 'chưa có'} · người lập: {d.nguoiLap ?? '—'}
          </p>
          {d.soBanChoDuyet > 0 && (
            <Notice passive tone="cho" title={`Có ${d.soBanChoDuyet} phiên bản chờ ghi nhận duyệt`}>
              Phiên bản chưa được ghi nhận duyệt không phải bản hiện hành. Thi công theo bản hiện hành: {currentText(d.banHienHanh, 'chưa có bản nào được duyệt')}.
            </Notice>
          )}
          <FollowControl projectId={projectId} scope={{ phamVi: 'BAN_VE', banVeId: d.id }} label="bản vẽ này" watchers={watchers} myId={myId} onDone={reloadWatchers} />
          {d.phienBan.length === 0 && <p className="ui-chu-phu">Chưa có phiên bản nào. Thêm phiên bản thiết kế kèm tệp bản vẽ.</p>}
          <div className="ui-ds-the">
            {d.phienBan.map((r) => (
              <RevisionCard key={r.id} projectId={projectId} rev={r} approvers={d.goiYNguoiDuyet ?? []} canEdit={canEdit} canApprove={canApprove} canMark={canMark} isMine={access.isMe(r.nguoiLapId)} onDone={done} />
            ))}
          </div>
          <RevisionCompare revisions={d.phienBan.map((r) => ({ id: r.id, thuTu: r.thuTu, kyHieu: r.kyHieu, trangThai: r.trangThai }))} />
          <DrawingOverlayCompare drawingId={d.id} revisions={d.phienBan.map((r) => ({ id: r.id, thuTu: r.thuTu, kyHieu: r.kyHieu, trangThai: r.trangThai }))} />
          {canEdit && (
            <>
              <RevisionCreateForm drawingId={d.id} onDone={done} />
              <DrawingEditForm key={`${d.soHieu}-${d.ten}-${d.boMon}-${d.hangMucId}`} drawing={d} onDone={done} />
            </>
          )}
          <History rows={d.lichSu} />
        </Card>
      )}
    </Status>
  );
}

function RevisionCard({ projectId, rev, approvers, canEdit, canApprove, canMark, isMine, onDone }: { projectId: string; rev: Revision; approvers: string[]; canEdit: boolean; canApprove: boolean; canMark: boolean; isMine: boolean; onDone: () => void }) {
  const [form, setForm] = useState<ApproveForm>(EMPTY_APPROVE_FORM);
  const set = (change: Partial<ApproveForm>) => setForm((f) => ({ ...f, ...change }));
  const name = `${DRAWING_KIND_LABELS[rev.loai] ?? rev.loai} ${rev.kyHieu}`;
  // VC-1b: đang Chia sẻ thì khóa sửa và tệp; người lập rút về, người có quyền ghi nhận duyệt trả lại (máy chủ kiểm lại).
  const shared = isShared(rev);
  const vongDoi = cdeLabel(rev);
  const [shareNote, setShareNote] = useState('');
  return (
    <Card
      title={`Phiên bản ${rev.kyHieu} — ${(DRAWING_KIND_LABELS[rev.loai] ?? rev.loai).toLowerCase()}`}
      tone={rev.trangThai === 'NHAP' ? 'cho' : undefined}
      actions={
        <>
          <StatusBadge tone={REVISION_STATUS_TONE[rev.trangThai] ?? 'nhap'}>{REVISION_STATUS_LABELS[rev.trangThai] ?? rev.trangThai}</StatusBadge>
          {rev.laBanHienHanh && <StatusBadge tone="tin">Bản hiện hành</StatusBadge>}
          {/* GY-0051: bản cũ sau khi bản mới phát hành ghi rõ "Bị thay thế bởi …" (máy chủ suy ra), không chỉ "Đã duyệt" và nhãn vòng đời. */}
          {supersededText(rev) && <StatusBadge tone="nhap">{supersededText(rev)}</StatusBadge>}
          {rev.laBanHoanCongHienHanh && <StatusBadge tone="tin">Bản hoàn công hiện hành</StatusBadge>}
          {vongDoi && rev.trangThaiVongDoi && <StatusBadge tone={CDE_STATE_TONE[rev.trangThaiVongDoi] ?? 'nhap'}>Vòng đời: {vongDoi}</StatusBadge>}
          {rev.duocDungThiCong && <StatusBadge tone="dat">Được dùng thi công</StatusBadge>}
        </>
      }
    >
      <p className="ui-chu-phu">
        Người lập: {rev.nguoiLap ?? '—'}, {dateTime(rev.lapLuc)}
        {rev.noiDungThayDoi ? ` · nội dung thay đổi: ${rev.noiDungThayDoi}` : ''}
      </p>
      {rev.trangThai === 'DA_DUYET' && (
        <p>
          Duyệt: {rev.nguoiDuyet ?? '—'}, văn bản {rev.vanBanDuyet ?? '—'}, ngày {rev.ngayDuyet ? formatDate(rev.ngayDuyet) : '—'} (ghi nhận: {rev.nguoiGhiNhanDuyet ?? '—'}, {dateTime(rev.ghiNhanLuc)})
        </p>
      )}
      {rev.trangThai === 'HUY' && <Notice passive>Phiên bản đã hủy. Lý do: {rev.lyDoHuy ?? '—'}</Notice>}
      {shared && (
        <Notice passive tone="cho" title="Đang chia sẻ để xem xét">
          Chia sẻ bởi {rev.nguoiChiaSe ?? '—'}, {dateTime(rev.chiaSeLuc ?? null)}{rev.ghiChuChiaSe ? ` · ghi chú: ${rev.ghiChuChiaSe}` : ''}. Phiên bản đang khóa sửa và khóa tệp; chưa được dùng thi công cho tới khi ghi nhận duyệt (Phát hành).
        </Notice>
      )}
      <Files title={`Tệp bản vẽ của ${name} (${rev.soTep})`} entityType="DrawingRevision" entityId={rev.id} canAdd={canEdit && rev.trangThai === 'NHAP' && !shared} addLabel={`Chọn tệp bản vẽ của ${name}`} onChange={onDone} />
      {rev.soTep > 0 && <RevisionFiles revisionId={rev.id} label={rev.kyHieu} approved={rev.trangThai === 'DA_DUYET'} canAck onAck={onDone} />}
      <DrawingPins projectId={projectId} revisionId={rev.id} label={rev.kyHieu} />
      <DrawingMarkup revisionId={rev.id} label={rev.kyHieu} canMark={canMark} />
      {rev.trangThai === 'DA_DUYET' && <p className="ui-chu-phu ui-chu-nho">Bản đã duyệt giữ nguyên: không sửa, không thêm tệp. Cần thay đổi thì lập phiên bản mới.</p>}
      {rev.trangThai === 'NHAP' && !shared && canEdit && isMine && (
        <div className="ui-thanh">
          <TextInput label={`Ghi chú khi chia sẻ ${name}`} value={shareNote} onChange={(e) => setShareNote(e.target.value)} hint="Không bắt buộc. Cần có tệp bản vẽ trước khi chia sẻ." />
          <ActionButton variant="phu" action={async () => api.post(`/ban-ve/phien-ban/${rev.id}/chia-se`, shareNote.trim() ? { ghiChu: shareNote.trim() } : {})} onDone={() => { setShareNote(''); onDone(); }}>
            Chia sẻ để xem xét {name}
          </ActionButton>
        </div>
      )}
      {shared && canEdit && isMine && (
        <ReasonAction label={`Lý do rút ${name} về Đang soạn`} button={`Rút ${name} về Đang soạn`} send={(body) => api.post(`/ban-ve/phien-ban/${rev.id}/tra-ve-dang-soan`, body)} onDone={onDone} />
      )}
      {shared && canApprove && !(canEdit && isMine) && (
        <ReasonAction label={`Lý do trả lại ${name}`} button={`Trả lại ${name} về Đang soạn`} send={(body) => api.post(`/ban-ve/phien-ban/${rev.id}/tra-ve-dang-soan`, body)} onDone={onDone} />
      )}
      {rev.trangThai === 'NHAP' && canApprove && (
        rev.nguoiLapKhongTuDuyet ? (
          <Notice passive tone="cho" title="Bạn là người lập phiên bản này">
            Người lập bản điều chỉnh, bản hoàn công không tự ghi nhận duyệt cho bản của mình. Cần người khác có quyền ghi nhận theo văn bản duyệt.
          </Notice>
        ) : (
          <form onSubmit={(e) => e.preventDefault()}>
            <div className="ui-luoi-o">
              <TextInput label={`Người hoặc đơn vị duyệt ${name}`} value={form.nguoiDuyet} onChange={(e) => set({ nguoiDuyet: e.target.value })} list={approvers.length ? `goi-y-duyet-${rev.id}` : undefined} hint={approvers.length ? 'Chọn trong gợi ý hoặc ghi đủ họ tên, tên đơn vị.' : 'Ghi đủ họ tên hoặc tên đơn vị.'} />
              {approvers.length > 0 && <datalist id={`goi-y-duyet-${rev.id}`}>{approvers.map((text) => <option key={text} value={text} />)}</datalist>}
              <TextInput label={`Số văn bản duyệt ${name}`} value={form.vanBanDuyet} onChange={(e) => set({ vanBanDuyet: e.target.value })} hint="Cả số và ký hiệu, ví dụ 113/QĐ-BQLDA." />
              <DateInput label={`Ngày duyệt ${name}`} value={form.ngayDuyet} onChange={(e) => set({ ngayDuyet: e.target.value })} max={vnToday()} hint="Không sau hôm nay." />
            </div>
            <div className="ui-thanh">
              <ActionButton action={async () => api.post(`/ban-ve/phien-ban/${rev.id}/duyet`, toApprovePayload(form))} onDone={onDone}>
                Ghi nhận đã duyệt {name}
              </ActionButton>
              <span className="ui-chu-phu ui-chu-nho">Ghi đúng theo văn bản duyệt. Tên người ghi nhận và giờ ghi được lưu lại.</span>
            </div>
          </form>
        )
      )}
      {((rev.trangThai === 'NHAP' && canEdit && isMine) || (rev.trangThai === 'DA_DUYET' && canApprove)) && (
        <ReasonAction label={`Lý do hủy ${name}`} button={`Hủy ${name}`} variant={rev.trangThai === 'DA_DUYET' ? 'nguy-hiem' : 'phu'} send={(body) => api.post(`/ban-ve/phien-ban/${rev.id}/huy`, body)} onDone={onDone} />
      )}
    </Card>
  );
}

function RevisionCreateForm({ drawingId, onDone }: { drawingId: string; onDone: () => void }) {
  const [form, setForm] = useState<RevisionForm>(EMPTY_REVISION_FORM);
  const set = (change: Partial<RevisionForm>) => setForm((f) => ({ ...f, ...change }));
  return (
    <Collapsible title="Thêm phiên bản">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Loại phiên bản" value={form.loai} onChange={(e) => set({ loai: e.target.value })} hint="Bản điều chỉnh chỉ thêm được khi đã có bản thiết kế được duyệt.">
            <option value="">Chọn loại</option>
            {options(DRAWING_KIND_LABELS)}
          </SelectInput>
          <TextInput label="Ký hiệu phiên bản" value={form.kyHieu} onChange={(e) => set({ kyHieu: e.target.value })} hint="Ví dụ A, B, HC1." />
          <TextArea label="Nội dung thay đổi" value={form.noiDungThayDoi} onChange={(e) => set({ noiDungThayDoi: e.target.value })} />
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => api.post(`/ban-ve/${drawingId}/phien-ban`, toRevisionPayload(form))}
            onDone={() => {
              setForm(EMPTY_REVISION_FORM);
              onDone();
            }}
          >
            Thêm phiên bản
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

function DrawingEditForm({ drawing, onDone }: { drawing: Drawing; onDone: () => void }) {
  const [form, setForm] = useState<DrawingForm>(() => drawingToForm(drawing));
  return (
    <Collapsible title="Sửa thông tin bản vẽ">
      <form onSubmit={(e) => e.preventDefault()}>
        <DrawingFields edit form={form} set={(change) => setForm((f) => ({ ...f, ...change }))} projectId={drawing.projectId} />
        <div className="ui-thanh">
          <ActionButton action={async () => api.put(`/ban-ve/${drawing.id}`, toDrawingPayload(form))} onDone={onDone}>
            Lưu bản vẽ đã sửa
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}

// M17-4b (docs/51 mục M17.6 "giá dự thầu", M17.4; BID-02): trang một giá dự thầu (phương án, phiên bản) — bảng dòng có cột đơn giá, thành
// tiền; ngăn bên phân tích đơn giá của dòng chọn có ô tham khảo thực tế và giá mua gần nhất ("dùng số này" ghi nguồn, không tự điền); bảng
// giá phương án; tỷ lệ chung – dự phòng – lợi nhuận, thuế; trình, duyệt, rút lại, phiên bản mới; so sánh phương án tô chênh; nhập BOQ mời
// thầu, xuất Excel. Quyền do máy chủ quyết định (GIA_DU_THAU_SUA, GIA_DU_THAU_XEM, DAU_THAU_XEM, DON_MUA_XEM); người không xem được giá
// nhận null và thấy dòng không có giá. Giao diện không tự tính tiền: mọi đơn giá dòng, thành tiền, tổng, chênh do máy chủ tính.
import { Download, FileUp, GitBranchPlus, Send, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { bidStatusText, type BidDetail } from '../bidding/model';
import {
  applyReference,
  COST_KIND_LABELS,
  COST_KINDS,
  costOfDraft,
  diffTone,
  draftOf,
  EMPTY_COST_DRAFT,
  estimateActions,
  estimateStatusText,
  estimateStatusTone,
  formatDecimal,
  linesPayload,
  parseDecimalInput,
  PRICE_SOURCE_LABELS,
  priceDraftOf,
  pricesPayload,
  QTY_DECIMALS,
  signedMoney,
  TOTAL_ROWS,
  type Comparison,
  type CostDraft,
  type CostKind,
  type EstimateDetail,
  type EstimateLine,
  type EstimateSummary,
  type PriceDraft,
  type PriceSource,
  type ReferenceResult,
} from '../bidding/estimate-model';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, DataTable, Dialog, Field, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatMoney, formatQuantity, formatRateBp, parsePercentBp } from '../format';
import { href } from '../router';
import type { Material } from '../stock/model';

function useMe() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  return { loaded: !!me.data, can: (permission: string) => !me.data || canDo(me.data, permission, null), canAny: (permission: string) => !me.data || canDo(me.data, permission, 'BAT_KY') };
}

const go = (path: string) => {
  window.location.hash = href(path);
};

export function BidEstimatePage({ id }: { id: string }) {
  const me = useMe();
  const state = useLoad(() => api.get<EstimateDetail>(`/dau-thau/gia-du-thau/${id}`), [id]);
  const coHoiId = state.data?.coHoiId ?? null;
  const opportunity = useLoad(() => (coHoiId ? api.get<BidDetail>(`/dau-thau/co-hoi/${coHoiId}`) : Promise.resolve(null)), [coHoiId]);
  const siblings = useLoad(() => (coHoiId ? api.get<{ giaDuThau: EstimateSummary[] }>(`/dau-thau/co-hoi/${coHoiId}/gia-du-thau`) : Promise.resolve({ giaDuThau: [] })), [coHoiId]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'ty-le' | 'nhap-excel' | 'them-dong' | null>(null);
  const [notice, setNotice] = useState<string[] | null>(null);
  const o = opportunity.data;
  return (
    <section>
      <Breadcrumb items={[{ label: 'Đấu thầu', href: href('dau-thau') }, ...(o ? [{ label: o.ma, href: href(`dau-thau/co-hoi/${o.id}`) }] : []), { label: state.data ? `Phương án ${state.data.phuongAn} · phiên bản ${state.data.phienBan}` : 'Giá dự thầu' }]} />
      <Status state={state}>
        {(e) => {
          const all = Array.isArray(siblings.data?.giaDuThau) ? siblings.data!.giaDuThau : [];
          const latest = Math.max(e.phienBan, ...all.filter((x) => x.phuongAn === e.phuongAn).map((x) => x.phienBan));
          const seePrices = e.tong !== null;
          const acts = estimateActions(e.trangThai, { sua: me.can('GIA_DU_THAU_SUA'), xemGia: seePrices }, e.phienBan === latest);
          const line = e.dong.find((l) => l.id === selected) ?? null;
          const reload = () => {
            state.reload();
            siblings.reload();
          };
          return (
            <>
              <PageHeader
                title={`Giá dự thầu${o ? ` ${o.ma}` : ''} — phương án ${e.phuongAn}, phiên bản ${e.phienBan}`}
                status={<StatusBadge tone={estimateStatusTone(e.trangThai)}>{estimateStatusText(e.trangThai)}</StatusBadge>}
                actions={
                  <div className="ui-thanh">
                    {acts.trinh && (
                      <ActionButton action={() => api.post<EstimateDetail>(`/dau-thau/gia-du-thau/${e.id}/trinh`)} onDone={(r) => { setNotice((r as EstimateDetail).canhBao ?? []); reload(); }}>
                        <Send size={18} aria-hidden="true" /> Trình duyệt giá
                      </ActionButton>
                    )}
                    {acts.rutLai && (
                      <ActionButton variant="phu" action={() => api.post(`/dau-thau/gia-du-thau/${e.id}/rut-lai`)} onDone={reload}>
                        <Undo2 size={18} aria-hidden="true" /> Rút lại
                      </ActionButton>
                    )}
                    {acts.phienBanMoi && (
                      <ActionButton variant="phu" action={() => api.post<EstimateDetail>(`/dau-thau/gia-du-thau/${e.id}/phien-ban-moi`)} onDone={(r) => go(`dau-thau/gia-du-thau/${(r as EstimateDetail).id}`)}>
                        <GitBranchPlus size={18} aria-hidden="true" /> Phiên bản mới
                      </ActionButton>
                    )}
                    {acts.sua && <Button variant="phu" icon={<FileUp size={18} />} onClick={() => setDialog('nhap-excel')}>Nhập BOQ mời thầu</Button>}
                    {acts.xuat && <Button variant="phu" icon={<Download size={18} />} onClick={() => downloadFile(`/dau-thau/gia-du-thau/${e.id}/xuat-excel`, `gia-du-thau-${o?.ma ?? 'co-hoi'}-${e.phuongAn}${e.phienBan}.xlsx`)}>Xuất Excel</Button>}
                  </div>
                }
              >
                <p className="ui-chu-phu">{e.ghiChuCachTinh}</p>
                {o && <p className="ui-chu-phu">Cơ hội: {o.tenGoiThau} ({bidStatusText(o.trangThai)})</p>}
              </PageHeader>
              {notice && (
                <Notice tone={notice.length ? 'cho' : 'dat'} title="Đã trình duyệt giá" onClose={() => setNotice(null)}>
                  {notice.length ? notice.join(' ') : 'Giá dự thầu đang chờ duyệt theo bảng hạn mức.'}
                </Notice>
              )}
              {e.trangThai === 'CHO_DUYET' && <DecisionCard id={e.id} onDone={reload} />}
              {!seePrices && <Notice tone="tin" passive>Bạn xem được dòng (mã, nội dung, đơn vị, khối lượng) nhưng không có quyền xem đơn giá, phân tích (GIA_DU_THAU_XEM).</Notice>}
              {e.tong && <TotalsRow detail={e} />}
              <RatesCard detail={e} canEdit={acts.sua} onEdit={() => setDialog('ty-le')} />
              <div className="ui-luoi-gia-du-thau">
                <LinesCard detail={e} selected={selected} onSelect={setSelected} canEdit={acts.sua} onAdd={() => setDialog('them-dong')} onChanged={reload} />
                {line && seePrices && <CostPanel key={line.id} detail={e} line={line} canEdit={acts.sua} onClose={() => setSelected(null)} onSaved={reload} />}
              </div>
              {e.bangGia && <PriceSheetCard detail={e} canEdit={acts.sua} onSaved={reload} />}
              {acts.soSanh && <CompareCard detail={e} others={all.filter((x) => x.id !== e.id)} code={o?.ma ?? 'co-hoi'} />}
              <ApprovalFlow loai="GIA_DU_THAU" chungTuId={e.id} title="Luồng duyệt giá dự thầu" />
              {dialog === 'ty-le' && <RatesDialog detail={e} onClose={() => setDialog(null)} onSaved={reload} />}
              {dialog === 'nhap-excel' && <ImportDialog id={e.id} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'them-dong' && <AddLineDialog detail={e} onClose={() => setDialog(null)} onSaved={reload} />}
            </>
          );
        }}
      </Status>
    </section>
  );
}

function DecisionCard({ id, onDone }: { id: string; onDone: () => void }) {
  const [comment, setComment] = useState('');
  const send = (quyetDinh: 'DUYET' | 'TRA_LAI') => api.post(`/dau-thau/gia-du-thau/${id}/quyet-dinh`, { quyetDinh, yKien: comment.trim() || null });
  return (
    <Card title="Duyệt giá dự thầu" tone="cho">
      <p className="ui-chu-phu">Phiên bản đang chờ duyệt theo bảng hạn mức (mặc định ban giám đốc). Người không phải cấp đang chờ sẽ bị máy chủ từ chối. Bản đã duyệt không sửa được; sửa thì tạo phiên bản mới.</p>
      <TextArea label="Ý kiến" value={comment} onChange={(e) => setComment(e.target.value)} />
      <FormActions>
        <ActionButton action={() => send('DUYET')} onDone={onDone}>Duyệt giá</ActionButton>
        <ActionButton variant="phu" action={() => send('TRA_LAI')} onDone={onDone}>Trả lại</ActionButton>
      </FormActions>
    </Card>
  );
}

function TotalsRow({ detail: e }: { detail: EstimateDetail }) {
  const t = e.tong!;
  return (
    <>
      <KpiRow>
        <Kpi label="Chi phí trực tiếp" value={formatMoney(t.tongTrucTiep)} note="đồng" />
        <Kpi label="Chung + dự phòng + lợi nhuận" value={formatMoney(String(BigInt(t.chiPhiChung) + BigInt(t.duPhong) + BigInt(t.loiNhuan)))} note="đồng" />
        <Kpi label="Tổng trước thuế" value={formatMoney(t.tongTruocThue)} note="đồng" />
        <Kpi label="Tổng giá" value={formatMoney(t.tongGia)} note={e.tinhThue ? `gồm thuế GTGT ${formatMoney(t.thueGtgt)} đồng` : 'chưa tính thuế'} tone="tin" />
      </KpiRow>
      <p className="ui-chu-phu">
        Theo loại chi phí: {t.theoLoai.filter((x) => x.giaTri !== '0').map((x) => `${x.ten} ${formatMoney(x.giaTri)}`).join(' · ') || 'chưa có'}.
        {t.thanhPhanThieuGia > 0 && <> <StatusBadge tone="cho">{t.thanhPhanThieuGia} thành phần chưa có giá (tính như 0)</StatusBadge></>}
      </p>
    </>
  );
}

function RatesCard({ detail: e, canEdit, onEdit }: { detail: EstimateDetail; canEdit: boolean; onEdit: () => void }) {
  const t = e.tong;
  return (
    <Card title="Tỷ lệ, giả định" actions={canEdit ? <Button small variant="phu" onClick={onEdit}>Sửa tỷ lệ</Button> : undefined}>
      <p>
        Chi phí chung {formatRateBp(e.tyLeChiPhiChung)}
        {t && ` (${formatMoney(t.chiPhiChung)} đồng)`} · Dự phòng {formatRateBp(e.tyLeDuPhong)}
        {t && ` (${formatMoney(t.duPhong)} đồng)`} · Lợi nhuận {formatRateBp(e.tyLeLoiNhuan)}
        {t && ` (${formatMoney(t.loiNhuan)} đồng)`} · Thuế GTGT {e.tinhThue ? formatRateBp(e.thueSuat) : 'không tính'}
      </p>
      <p className="ui-chu-phu">Tỷ lệ do người lập nhập (không có mặc định); tính trên tổng chi phí trực tiếp, làm tròn một lần. {e.ghiChu ? `Giả định: ${e.ghiChu}` : ''}</p>
    </Card>
  );
}

function RatesDialog({ detail: e, onClose, onSaved }: { detail: EstimateDetail; onClose: () => void; onSaved: () => void }) {
  const pct = (v: number | null) => (v === null ? '' : formatRateBp(v).replace('%', ''));
  const [f, setF] = useState({ chung: pct(e.tyLeChiPhiChung), duPhong: pct(e.tyLeDuPhong), loiNhuan: pct(e.tyLeLoiNhuan), tinhThue: e.tinhThue, thueSuat: pct(e.thueSuat), ghiChu: e.ghiChu ?? '' });
  return (
    <Dialog
      open
      title="Tỷ lệ, giả định"
      onClose={onClose}
      footer={
        <ActionButton
          action={() =>
            api.put(`/dau-thau/gia-du-thau/${e.id}`, {
              tyLeChiPhiChung: parsePercentBp(f.chung, 'Chi phí chung'),
              tyLeDuPhong: parsePercentBp(f.duPhong, 'Dự phòng'),
              tyLeLoiNhuan: parsePercentBp(f.loiNhuan, 'Lợi nhuận'),
              tinhThue: f.tinhThue,
              thueSuat: f.tinhThue ? parsePercentBp(f.thueSuat, 'Thuế suất') : null,
              ghiChu: f.ghiChu.trim() || null,
            })
          }
          onDone={() => { onSaved(); onClose(); }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <TextInput label="Chi phí chung (%)" inputMode="decimal" value={f.chung} onChange={(x) => setF({ ...f, chung: x.target.value })} />
        <TextInput label="Dự phòng (%)" inputMode="decimal" value={f.duPhong} onChange={(x) => setF({ ...f, duPhong: x.target.value })} />
        <TextInput label="Lợi nhuận (%)" inputMode="decimal" value={f.loiNhuan} onChange={(x) => setF({ ...f, loiNhuan: x.target.value })} />
        <TextInput label="Thuế suất GTGT (%)" inputMode="decimal" disabled={!f.tinhThue} value={f.thueSuat} onChange={(x) => setF({ ...f, thueSuat: x.target.value })} />
      </div>
      <CheckInput checked={f.tinhThue} onChange={(x) => setF({ ...f, tinhThue: x.target.checked })}>Tính thuế GTGT vào tổng giá</CheckInput>
      <TextArea label="Ghi chú giả định" value={f.ghiChu} onChange={(x) => setF({ ...f, ghiChu: x.target.value })} />
    </Dialog>
  );
}

function LinesCard({ detail: e, selected, onSelect, canEdit, onAdd, onChanged }: { detail: EstimateDetail; selected: string | null; onSelect: (id: string | null) => void; canEdit: boolean; onAdd: () => void; onChanged: () => void }) {
  const seePrices = e.tong !== null;
  const columns: Column<EstimateLine>[] = [
    { key: 'ma', header: 'Mã', render: (l) => l.ma },
    { key: 'nd', header: 'Nội dung', wide: true, render: (l) => <>{l.noiDung}{l.hangMuc && <div className="ui-chu-phu ui-chu-nho">{l.hangMuc}</div>}</> },
    { key: 'dv', header: 'Đơn vị', render: (l) => l.donVi },
    { key: 'kl', header: 'Khối lượng', numeric: true, render: (l) => formatQuantity(l.khoiLuong) },
    ...(seePrices
      ? ([
          { key: 'dg', header: 'Đơn giá (đồng)', numeric: true, render: (l) => formatMoney(l.donGia) },
          { key: 'tt', header: 'Thành tiền (đồng)', numeric: true, render: (l) => formatMoney(l.thanhTien) },
          {
            key: 'pt',
            header: 'Phân tích',
            render: (l) => (
              <Button small variant={selected === l.id ? 'chinh' : 'chu'} aria-pressed={selected === l.id} onClick={() => onSelect(selected === l.id ? null : l.id)} aria-label={`Phân tích đơn giá dòng ${l.ma}`}>
                {l.phanTich?.length ? `${l.phanTich.length} thành phần` : 'Chưa có'}
              </Button>
            ),
          },
        ] as Column<EstimateLine>[])
      : []),
    ...(canEdit
      ? ([{ key: 'xoa', header: '', render: (l) => <ActionButton small variant="chu" confirm={`Bỏ dòng ${l.ma} cùng phân tích đơn giá?`} action={() => api.put(`/dau-thau/gia-du-thau/${e.id}/dong`, linesPayload(e.dong, { removedId: l.id }))} onDone={onChanged}>Bỏ</ActionButton> }] as Column<EstimateLine>[])
      : []),
  ];
  return (
    <Card title={`Bảng dòng (${e.dong.length})`} actions={canEdit ? <Button small variant="phu" onClick={onAdd}>Thêm dòng</Button> : undefined}>
      <DataTable columns={columns} rows={e.dong} rowKey={(l) => l.id} caption="Dòng giá dự thầu" empty={{ title: 'Chưa có dòng nào.', hint: canEdit ? 'Nhập BOQ mời thầu từ Excel hoặc thêm dòng.' : undefined }} />
    </Card>
  );
}

function AddLineDialog({ detail: e, onClose, onSaved }: { detail: EstimateDetail; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ ma: '', noiDung: '', donVi: '', khoiLuong: '', hangMuc: '' });
  return (
    <Dialog
      open
      title="Thêm dòng"
      onClose={onClose}
      footer={
        <ActionButton
          action={() => {
            if (!f.ma.trim() || !f.noiDung.trim() || !f.donVi.trim()) throw new Error('Phải ghi mã, nội dung, đơn vị.');
            return api.put(`/dau-thau/gia-du-thau/${e.id}/dong`, linesPayload(e.dong, { added: { ...f, khoiLuong: parseDecimalInput(f.khoiLuong, QTY_DECIMALS, 'Khối lượng') } }));
          }}
          onDone={() => { onSaved(); onClose(); }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <TextInput label="Mã" required value={f.ma} onChange={(x) => setF({ ...f, ma: x.target.value })} />
        <TextInput label="Nội dung" required value={f.noiDung} onChange={(x) => setF({ ...f, noiDung: x.target.value })} />
        <TextInput label="Đơn vị" required value={f.donVi} onChange={(x) => setF({ ...f, donVi: x.target.value })} />
        <TextInput label="Khối lượng" required inputMode="decimal" value={f.khoiLuong} onChange={(x) => setF({ ...f, khoiLuong: x.target.value })} />
        <TextInput label="Hạng mục" value={f.hangMuc} onChange={(x) => setF({ ...f, hangMuc: x.target.value })} />
      </div>
    </Dialog>
  );
}

/** Ngăn bên: phân tích đơn giá của dòng chọn; ô tham khảo cho từng thành phần; "dùng số này" ghi nguồn. */
function CostPanel({ detail: e, line, canEdit, onClose, onSaved }: { detail: EstimateDetail; line: EstimateLine; canEdit: boolean; onClose: () => void; onSaved: () => void }) {
  const [drafts, setDrafts] = useState<CostDraft[]>(() => (line.phanTich ?? []).map(draftOf));
  const [refFor, setRefFor] = useState<number | null>(null);
  const materials = useLoad(() => (canEdit ? api.get<Material[]>('/vat-tu') : Promise.resolve([] as Material[])), [canEdit]);
  const materialList = Array.isArray(materials.data) ? materials.data : [];
  const set = (i: number, change: Partial<CostDraft>) => setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...change } : d)));
  const priceName = (kind: CostKind, code: string) => e.bangGia?.find((p) => p.loai === kind && p.ma === code);
  return (
    <Card title={`Phân tích đơn giá — ${line.ma}`} actions={<Button small variant="chu" onClick={onClose}>Đóng ngăn</Button>}>
      <p className="ui-chu-phu">
        {line.noiDung} · {formatQuantity(line.khoiLuong)} {line.donVi} · đơn giá dòng {formatMoney(line.donGia)} đồng = Σ (hao phí × đơn giá) các thành phần.
      </p>
      {!canEdit ? (
        <DataTable
          columns={[
            { key: 'loai', header: 'Loại', render: (c) => COST_KIND_LABELS[c.loai] },
            { key: 'ten', header: 'Thành phần', wide: true, render: (c) => `${c.ma} – ${c.ten}` },
            { key: 'hp', header: 'Hao phí', numeric: true, render: (c) => formatDecimal(c.haoPhi) },
            { key: 'dg', header: 'Đơn giá dùng', numeric: true, render: (c) => formatMoney(c.donGiaDung ?? null) },
            { key: 'ng', header: 'Nguồn', render: (c) => <>{PRICE_SOURCE_LABELS[c.nguon]}{c.maNguon && <div className="ui-chu-nho ui-chu-phu">{c.maNguon}</div>}</> },
          ]}
          rows={line.phanTich ?? []}
          rowKey={(c, i) => c.id ?? String(i)}
          caption={`Phân tích đơn giá dòng ${line.ma}`}
          empty={{ title: 'Dòng này chưa có phân tích đơn giá.' }}
        />
      ) : (
        <>
          <ol className="ui-ds-gon" aria-label={`Thành phần của dòng ${line.ma}`}>
            {drafts.map((d, i) => {
              const sheetItem = d.nguon === 'BANG_GIA_PHUONG_AN' ? priceName(d.loai, d.ma.trim()) : undefined;
              return (
                <li key={i}>
                  <div className="ui-luoi-o">
                    <SelectInput label={`Loại ${i + 1}`} value={d.loai} onChange={(x) => set(i, { loai: x.target.value as CostKind })}>
                      {COST_KINDS.map((k) => (
                        <option key={k} value={k}>{COST_KIND_LABELS[k]}</option>
                      ))}
                    </SelectInput>
                    {d.loai === 'VAT_LIEU' && materialList.length > 0 && (
                      <SelectInput
                        label={`Vật tư ${i + 1}`}
                        value={d.vatTuId}
                        onChange={(x) => {
                          const m = materialList.find((v) => v.id === x.target.value);
                          set(i, m ? { vatTuId: m.id, ma: m.ma, ten: m.ten } : { vatTuId: '' });
                        }}
                      >
                        <option value="">— Không gắn danh mục —</option>
                        {materialList.map((m) => (
                          <option key={m.id} value={m.id}>{m.ma} – {m.ten}</option>
                        ))}
                      </SelectInput>
                    )}
                    <TextInput label={`Mã ${i + 1}`} value={d.ma} onChange={(x) => set(i, { ma: x.target.value })} />
                    <TextInput label={`Tên ${i + 1}`} value={d.ten} onChange={(x) => set(i, { ten: x.target.value })} />
                    <TextInput label={`Hao phí ${i + 1}`} inputMode="decimal" value={d.haoPhi} onChange={(x) => set(i, { haoPhi: x.target.value })} />
                    <SelectInput label={`Nguồn giá ${i + 1}`} value={d.nguon} onChange={(x) => set(i, { nguon: x.target.value as PriceSource, ...(x.target.value === 'NHAP_TAY' || x.target.value === 'BANG_GIA_PHUONG_AN' ? { maNguon: '' } : {}) })}>
                      <option value="NHAP_TAY">Nhập tay</option>
                      <option value="BANG_GIA_PHUONG_AN">Bảng giá phương án</option>
                      {d.nguon === 'GIA_MUA_GAN_NHAT' && <option value="GIA_MUA_GAN_NHAT">Giá mua gần nhất</option>}
                      {d.nguon === 'THUC_TE_CONG_TRINH' && <option value="THUC_TE_CONG_TRINH">Thực tế công trình</option>}
                    </SelectInput>
                    {d.nguon === 'BANG_GIA_PHUONG_AN' ? (
                      <Field label={`Đơn giá ${i + 1}`}>
                        <span className="ui-chu-phu">{sheetItem ? `${formatMoney(sheetItem.donGia)} đồng (bảng giá)` : 'chưa có trong bảng giá (tính như 0)'}</span>
                      </Field>
                    ) : (
                      <TextInput label={`Đơn giá ${i + 1} (đồng)`} inputMode="numeric" value={d.donGia} onChange={(x) => set(i, { donGia: x.target.value, ...(d.nguon !== 'NHAP_TAY' ? { nguon: 'NHAP_TAY' as PriceSource, maNguon: '' } : {}) })} />
                    )}
                  </div>
                  {d.maNguon && <div className="ui-chu-nho ui-chu-phu">Nguồn: {PRICE_SOURCE_LABELS[d.nguon]} · {d.maNguon}</div>}
                  <div className="ui-thanh">
                    <Button small variant="chu" onClick={() => setRefFor(refFor === i ? null : i)} aria-expanded={refFor === i}>Tham khảo</Button>
                    <Button small variant="chu" onClick={() => setDrafts((ds) => ds.filter((_, j) => j !== i))}>Bỏ thành phần</Button>
                  </div>
                  {refFor === i && <ReferenceBox draft={d} onUse={(use) => { set(i, applyReference(d, use)); setRefFor(null); }} />}
                </li>
              );
            })}
          </ol>
          <FormActions>
            <Button small variant="phu" onClick={() => setDrafts((ds) => [...ds, EMPTY_COST_DRAFT])}>Thêm thành phần</Button>
            <ActionButton action={() => api.put(`/dau-thau/gia-du-thau/${e.id}/dong`, linesPayload(e.dong, { lineId: line.id, costs: drafts.map(costOfDraft) }))} onDone={onSaved}>
              Lưu phân tích
            </ActionButton>
          </FormActions>
        </>
      )}
    </Card>
  );
}

/** Ô tham khảo: năng suất thực tế (DS-7 — chưa có thì "chưa có số liệu thực tế"), giá mua gần nhất (chỉ người có DON_MUA_XEM). */
function ReferenceBox({ draft: d, onUse }: { draft: CostDraft; onUse: (use: { nguon: PriceSource; maNguon: string; donGia: string }) => void }) {
  const query = `loai=${d.loai}${d.vatTuId ? `&vatTuId=${encodeURIComponent(d.vatTuId)}` : ''}`;
  const state = useLoad(() => api.get<ReferenceResult>(`/dau-thau/gia-du-thau-tham-khao?${query}`), [query]);
  return (
    <div className="ui-the" role="region" aria-label="Tham khảo">
      <Status state={state}>
        {(r) => (
          <>
            <p className="ui-chu-nho">
              <strong>Năng suất, đơn giá thực tế:</strong> {r.thucTe.coSoLieu ? `${r.thucTe.bo.length} bộ số liệu` : r.thucTe.thongBao.toLowerCase()}. <span className="ui-chu-phu">{r.thucTe.ghiNhac}</span>
            </p>
            {d.loai !== 'VAT_LIEU' ? null : !d.vatTuId ? (
              <p className="ui-chu-nho ui-chu-phu">Chọn vật tư trong danh mục để xem giá mua gần nhất.</p>
            ) : r.giaMuaGanNhat && !r.giaMuaGanNhat.duocXem ? (
              <p className="ui-chu-nho ui-chu-phu">{r.giaMuaGanNhat.thongBao}</p>
            ) : r.giaMuaGanNhat?.dong?.length ? (
              <ul className="ui-ds-gon" aria-label="Giá mua gần nhất">
                {r.giaMuaGanNhat.dong.map((p) => (
                  <li key={p.dungSoNay.maNguon}>
                    {formatMoney(p.donGia)} đồng/{p.donVi} · đơn {p.soDon} ngày {p.ngay.split('-').reverse().join('/')} · {p.nhaCungCap ?? 'nhà cung cấp'}{' '}
                    <Button small variant="phu" onClick={() => onUse(p.dungSoNay)}>Dùng số này</Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ui-chu-nho ui-chu-phu">{r.giaMuaGanNhat?.thongBao ?? 'Chưa có đơn mua đã duyệt cho vật tư này.'}</p>
            )}
          </>
        )}
      </Status>
    </div>
  );
}

function PriceSheetCard({ detail: e, canEdit, onSaved }: { detail: EstimateDetail; canEdit: boolean; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<PriceDraft[]>([]);
  const rows = e.bangGia ?? [];
  const set = (i: number, change: Partial<PriceDraft>) => setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...change } : d)));
  return (
    <Card
      title="Bảng giá phương án"
      actions={canEdit && !editing ? <Button small variant="phu" onClick={() => { setDrafts(rows.map(priceDraftOf)); setEditing(true); }}>Sửa bảng giá</Button> : undefined}
    >
      <p className="ui-chu-phu">Giá vật tư, đơn giá công, đơn giá máy dùng chung cho cả phương án: đổi một chỗ, mọi thành phần lấy theo bảng giá của phương án này đổi theo (phương án khác không đổi).</p>
      {!editing ? (
        <DataTable
          columns={[
            { key: 'loai', header: 'Loại', render: (p) => COST_KIND_LABELS[p.loai] },
            { key: 'ma', header: 'Mã', render: (p) => p.ma },
            { key: 'ten', header: 'Tên', wide: true, render: (p) => p.ten },
            { key: 'dv', header: 'Đơn vị', render: (p) => p.donVi ?? '—' },
            { key: 'dg', header: 'Đơn giá (đồng)', numeric: true, render: (p) => formatMoney(p.donGia) },
          ]}
          rows={rows}
          rowKey={(p) => `${p.loai}:${p.ma}`}
          caption="Bảng giá phương án"
          empty={{ title: 'Bảng giá còn trống.' }}
        />
      ) : (
        <>
          <ol className="ui-ds-gon" aria-label="Sửa bảng giá">
            {drafts.map((d, i) => (
              <li key={i} className="ui-luoi-o">
                <SelectInput label={`Loại giá ${i + 1}`} value={d.loai} onChange={(x) => set(i, { loai: x.target.value as CostKind })}>
                  {COST_KINDS.map((k) => (
                    <option key={k} value={k}>{COST_KIND_LABELS[k]}</option>
                  ))}
                </SelectInput>
                <TextInput label={`Mã giá ${i + 1}`} value={d.ma} onChange={(x) => set(i, { ma: x.target.value })} />
                <TextInput label={`Tên giá ${i + 1}`} value={d.ten} onChange={(x) => set(i, { ten: x.target.value })} />
                <TextInput label={`Đơn vị giá ${i + 1}`} value={d.donVi} onChange={(x) => set(i, { donVi: x.target.value })} />
                <TextInput label={`Đơn giá bảng ${i + 1} (đồng)`} inputMode="numeric" value={d.donGia} onChange={(x) => set(i, { donGia: x.target.value })} />
                <Button small variant="chu" onClick={() => setDrafts((ds) => ds.filter((_, j) => j !== i))}>Bỏ</Button>
              </li>
            ))}
          </ol>
          <FormActions>
            <Button small variant="phu" onClick={() => setDrafts((ds) => [...ds, { loai: 'VAT_LIEU', ma: '', ten: '', donVi: '', donGia: '' }])}>Thêm mục giá</Button>
            <Button small variant="chu" onClick={() => setEditing(false)}>Thôi</Button>
            <ActionButton action={() => api.put(`/dau-thau/gia-du-thau/${e.id}/bang-gia`, pricesPayload(drafts))} onDone={() => { setEditing(false); onSaved(); }}>
              Lưu bảng giá
            </ActionButton>
          </FormActions>
        </>
      )}
    </Card>
  );
}

/** So sánh phương án: phiên bản đang xem là A, chọn B; tổng, theo loại, phần chênh tới dòng tô màu; xuất Excel phần chênh. */
function CompareCard({ detail: e, others, code }: { detail: EstimateDetail; others: EstimateSummary[]; code: string }) {
  const [b, setB] = useState('');
  const state = useLoad(() => (b ? api.get<Comparison>(`/dau-thau/co-hoi/${e.coHoiId}/so-sanh-gia?a=${e.id}&b=${b}`) : Promise.resolve(null)), [e.id, b]);
  const cmp = state.data;
  const money = (v: string) => formatMoney(v);
  const diffCell = (v: string) => {
    const tone = diffTone(v);
    return tone ? <StatusBadge tone={tone}>{signedMoney(v, money)}</StatusBadge> : '0';
  };
  return (
    <Card title="So sánh phương án">
      {others.length === 0 ? (
        <p className="ui-chu-phu">Cơ hội chưa có phương án, phiên bản khác để so sánh.</p>
      ) : (
        <>
          <div className="ui-thanh">
            <SelectInput label="So với" value={b} onChange={(x) => setB(x.target.value)}>
              <option value="">— Chọn phương án, phiên bản —</option>
              {others.map((x) => (
                <option key={x.id} value={x.id}>Phương án {x.phuongAn}, phiên bản {x.phienBan} ({estimateStatusText(x.trangThai)})</option>
              ))}
            </SelectInput>
            {cmp && (
              <Button variant="phu" icon={<Download size={18} />} onClick={() => downloadFile(`/dau-thau/co-hoi/${e.coHoiId}/so-sanh-gia/xuat-excel?a=${cmp.a.id}&b=${cmp.b.id}`, `so-sanh-gia-${code}-${cmp.a.phuongAn}${cmp.a.phienBan}-${cmp.b.phuongAn}${cmp.b.phienBan}.xlsx`)}>
                Xuất phần chênh
              </Button>
            )}
          </div>
          {b && (
            <Status state={state}>
              {(c) =>
                c && (
                  <>
                    <p className="ui-chu-phu">Chênh lệch = B − A (A: phương án {c.a.phuongAn} phiên bản {c.a.phienBan}; B: phương án {c.b.phuongAn} phiên bản {c.b.phienBan}). Vàng: B cao hơn; xanh: B thấp hơn.</p>
                    <DataTable
                      columns={[
                        { key: 'k', header: 'Khoản', wide: true, render: ([, name]) => name },
                        { key: 'a', header: 'A (đồng)', numeric: true, render: ([k]) => money(c.tong[k].a) },
                        { key: 'b', header: 'B (đồng)', numeric: true, render: ([k]) => money(c.tong[k].b) },
                        { key: 'cl', header: 'Chênh', numeric: true, render: ([k]) => diffCell(c.tong[k].chenhLech) },
                      ]}
                      rows={TOTAL_ROWS}
                      rowKey={([k]) => k}
                      caption="So sánh theo tổng"
                    />
                    <DataTable
                      columns={[
                        { key: 'k', header: 'Loại chi phí', wide: true, render: (r) => r.ten },
                        { key: 'a', header: 'A (đồng)', numeric: true, render: (r) => money(r.a) },
                        { key: 'b', header: 'B (đồng)', numeric: true, render: (r) => money(r.b) },
                        { key: 'cl', header: 'Chênh', numeric: true, render: (r) => diffCell(r.chenhLech) },
                      ]}
                      rows={c.theoLoai}
                      rowKey={(r) => r.loai}
                      caption="So sánh theo loại chi phí"
                    />
                    <DataTable
                      columns={[
                        { key: 'ma', header: 'Mã', render: (r) => r.ma },
                        { key: 'nd', header: 'Nội dung', wide: true, render: (r) => <>{r.noiDung ?? '—'}{r.co !== 'CA_HAI' && <> <StatusBadge tone="tin">{r.co === 'CHI_A' ? 'chỉ có ở A' : 'chỉ có ở B'}</StatusBadge></>}</> },
                        { key: 'dga', header: 'Đơn giá A', numeric: true, render: (r) => formatMoney(r.donGiaA) },
                        { key: 'dgb', header: 'Đơn giá B', numeric: true, render: (r) => formatMoney(r.donGiaB) },
                        { key: 'tta', header: 'Thành tiền A', numeric: true, render: (r) => formatMoney(r.thanhTienA) },
                        { key: 'ttb', header: 'Thành tiền B', numeric: true, render: (r) => formatMoney(r.thanhTienB) },
                        { key: 'cl', header: 'Chênh', numeric: true, render: (r) => diffCell(r.chenhLech) },
                      ]}
                      rows={c.dongChenh}
                      rowKey={(r) => r.ma}
                      caption="Phần chênh tới dòng"
                      empty={{ title: 'Hai bản giống nhau ở mọi dòng.' }}
                      rowTone={(r) => (diffTone(r.chenhLech) === 'cho' ? 'cho' : undefined)}
                    />
                  </>
                )
              }
            </Status>
          )}
        </>
      )}
    </Card>
  );
}

interface ImportPreview {
  tep: string;
  phanMem: { ma: string; ten: string };
  trangTinh: string;
  dongTieuDe: number;
  dong: { ma: string; noiDung: string; donVi: string; khoiLuong: string; hangMuc: string | null }[];
  loi: { sourceRow: number; message: string }[];
  giuPhanTich: number;
  dongMoi: number;
  dongBo: string[];
  daNhan?: number;
}

/** Nhập BOQ mời thầu: đọc thử trước (không ghi), xem số dòng, dòng giữ phân tích, dòng bỏ; đồng ý thì nhận. */
function ImportDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const send = (dryRun: boolean) => {
    if (!file) throw new Error('Chọn tệp Excel BOQ mời thầu.');
    const form = new FormData();
    form.append('tep', file);
    form.append('docThu', dryRun ? 'true' : 'false');
    return api.upload<ImportPreview>(`/dau-thau/gia-du-thau/${id}/nhap-excel`, form);
  };
  return (
    <Dialog
      open
      title="Nhập BOQ mời thầu từ Excel"
      onClose={onClose}
      footer={
        preview && !preview.loi.length && preview.dong.length ? (
          <ActionButton confirm={preview.dongBo.length ? `Nhập sẽ bỏ ${preview.dongBo.length} dòng cũ không có trong tệp (${preview.dongBo.join(', ')}). Tiếp tục?` : undefined} action={() => send(false)} onDone={() => { onDone(); onClose(); }}>
            Nhận {preview.dong.length} dòng
          </ActionButton>
        ) : (
          <ActionButton action={() => send(true)} onDone={(r) => setPreview(r as ImportPreview)}>Đọc thử</ActionButton>
        )
      }
    >
      <p className="ui-chu-phu">Chỉ đọc mã, nội dung, đơn vị, khối lượng, hạng mục; thay danh sách dòng của bản nháp. Dòng cũ cùng mã giữ nguyên phân tích đơn giá.</p>
      <Field label="Tệp BOQ mời thầu (.xlsx)">
        <input type="file" accept=".xlsx,.xls" aria-label="Tệp BOQ mời thầu" onChange={(x) => { setFile(x.target.files?.[0] ?? null); setPreview(null); }} />
      </Field>
      {preview && (
        <Notice tone={preview.loi.length ? 'loi' : 'tin'} title={`Đọc thử: ${preview.dong.length} dòng`}>
          Trang tính {preview.trangTinh}, dòng tiêu đề {preview.dongTieuDe} ({preview.phanMem.ten}). Giữ phân tích {preview.giuPhanTich} dòng, dòng mới {preview.dongMoi}, bỏ {preview.dongBo.length} dòng cũ.
          {preview.loi.length > 0 && ` Có ${preview.loi.length} dòng lỗi (dòng ${preview.loi.slice(0, 5).map((l) => l.sourceRow).join(', ')}…) — sửa tệp rồi đọc lại.`}
        </Notice>
      )}
    </Dialog>
  );
}

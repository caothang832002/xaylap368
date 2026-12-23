// M21-10 (docs/54 mục 6.1, ba thẻ sau): thẻ Năng suất, Hao hụt, Huy động nguồn lực của màn hình SẢN LƯỢNG dự án.
// - Năng suất: lọc loại công việc, khoảng ngày; bảng theo loại công việc (đv/công, giờ công/đv so định mức, máy: đv/giờ máy và tỷ lệ giờ
//   chờ, bộ tham khảo); thẻ phụ theo tổ đội, theo máy (không có năng suất từng người); nút "Kết thúc hạng mục" (NANG_SUAT_SUA) đề xuất bộ số
//   liệu tham khảo; danh sách bộ số liệu tham khảo của dự án.
// - Hao hụt: chọn tháng, lọc hạng mục; bảng vật tư × (được phép, đã xuất ròng, tồn hiện trường, hao hụt, tỷ lệ, cho phép) tô màu theo mức;
//   thẻ "Hao hụt kho" (chênh lệch kiểm kê). Giá trị tiền chỉ khi có CHI_PHI_XEM (máy chủ trả null).
// - Huy động nguồn lực: lưới kỳ (tháng, tuần) × (nhân công, loại máy, vật tư chính): cần – có – chênh, thiếu tô đỏ; chọn nguồn hao phí;
//   ghi chú điều phối; "Tạo đề xuất vật tư" chỉ ĐIỀN SẴN form đề xuất M9 — không tạo gì cho tới khi người lập bấm lưu.
// Mọi con số do máy chủ trả. Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Collapsible, DataTable, DateInput, Dialog, FormActions, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import {
  LEVEL_LABELS, levelTone, machineTypesOf, quantityToInput, materialsOf, monthPeriod, normDeviationBp, periodLabel, REFERENCE_STATUS_LABELS, REFERENCE_STATUS_TONES, RESOURCE_SOURCE_LABELS,
  type LossReport, type LossRowView, type ProductivityReport, type ReferenceSetView, type RequisitionDraft, type ResourcePeriod, type ResourcePlanReport, type ResourceSource,
} from '../output/model';
import { href } from '../router';
import { RequisitionCreateForm } from './StockPage';

const money = (v: string | null) => (v === null ? 'không được xem' : formatMoney(v));
const bpText = (v: number | null) => (v === null ? '' : ` (${v >= 0 ? '+' : ''}${formatRateBp(v)})`);
const typeName = (t: { ma: string | null; ten: string | null }) => `${t.ma ?? ''} ${t.ten ?? ''}`.trim() || 'Chưa gắn loại công việc';
const vnMonth = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);

function useWbs(projectId: string) {
  return useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).then((n) => flattenWbs(n)).catch(() => [] as { id: string; label: string; name: string }[]), [projectId]);
}

// ---------------------------------------------------------------- Năng suất

function FinishWbs({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const wbs = useWbs(projectId);
  const [wbsId, setWbsId] = useState('');
  const [result, setResult] = useState<{ boDeXuat: ReferenceSetView[]; boQua: { loaiCongViecId: string; lyDo: string }[] } | null>(null);
  return (
    <Collapsible title="Kết thúc hạng mục — đề xuất bộ số liệu tham khảo">
      <p className="ui-chu-phu">Phần mềm gom các ngày có đủ khối lượng và giờ của hạng mục (kể cả hạng mục con) thành bộ nháp cho mỗi loại công việc; người lập xem, loại ngày bất thường có lý do rồi trình duyệt.</p>
      <div className="ui-luoi-o">
        <SelectInput label="Hạng mục kết thúc" value={wbsId} onChange={(e) => setWbsId(e.target.value)}>
          <option value="">— chọn —</option>
          {(wbs.data ?? []).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
        </SelectInput>
        {wbsId && (
          <ActionButton
            confirm="Kết thúc hạng mục và đề xuất bộ số liệu tham khảo từ số liệu thực tế?"
            action={() => api.post<{ boDeXuat: ReferenceSetView[]; boQua: { loaiCongViecId: string; lyDo: string }[] }>(`/du-an/${projectId}/hang-muc/${wbsId}/ket-thuc`)}
            onDone={(r) => { setResult(r as NonNullable<typeof result>); onDone(); }}
          >
            Kết thúc hạng mục
          </ActionButton>
        )}
      </div>
      {result && (
        <Notice tone={result.boDeXuat.length ? 'dat' : 'cho'}>
          {result.boDeXuat.length ? `Đã đề xuất ${result.boDeXuat.length} bộ: ${result.boDeXuat.map((b) => b.ma).join(', ')}.` : 'Hạng mục chưa có ngày nào đủ số liệu để đề xuất bộ.'}
          {result.boQua.length > 0 && ` Bỏ qua: ${result.boQua.map((b) => b.lyDo).join(' ')}`}
        </Notice>
      )}
    </Collapsible>
  );
}

export function ProductivityTab({ projectId }: { projectId: string }) {
  const [filter, setFilter] = useState({ loaiCongViecId: '', tuNgay: '', denNgay: '' });
  const types = useLoad(() => api.get<{ id: string; ma: string; ten: string; laNhom: boolean }[]>('/loai-cong-viec?chiLoaiCongViec=1').catch(() => []), []);
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]);
  const state = useLoad(() => api.get<ProductivityReport>(`/du-an/${projectId}/nang-suat${qs.toString() ? `?${qs.toString()}` : ''}`), [projectId, qs.toString()]);
  const sets = useLoad(() => api.get<ReferenceSetView[]>(`/bo-tham-khao?duAnId=${projectId}`).catch(() => [] as ReferenceSetView[]), [projectId]);
  const canFinish = usePermission('NANG_SUAT_SUA', projectId);
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Loại công việc" value={filter.loaiCongViecId} onChange={(e) => setFilter({ ...filter, loaiCongViecId: e.target.value })}>
          <option value="">Tất cả</option>
          {(types.data ?? []).map((t) => <option key={t.id} value={t.id}>{`${t.ma} ${t.ten}`}</option>)}
        </SelectInput>
        <DateInput label="Từ ngày" value={filter.tuNgay} onChange={(e) => setFilter({ ...filter, tuNgay: e.target.value })} />
        <DateInput label="Đến ngày" value={filter.denNgay} onChange={(e) => setFilter({ ...filter, denNgay: e.target.value })} />
      </div>
      <Status state={state}>
        {(r) => {
          type W = ProductivityReport['theoLoaiCongViec'][number];
          const cols: Column<W>[] = [
            { key: 'lcv', header: 'Loại công việc', wide: true, render: (w) => typeName(w.loaiCongViec) },
            { key: 'nd', header: 'Số ngày', numeric: true, render: (w) => w.soNgay },
            { key: 'kl', header: 'Khối lượng', numeric: true, render: (w) => `${formatQuantity(w.khoiLuongChuan)} ${w.loaiCongViec.donViChuan ?? ''}` },
            { key: 'dvc', header: 'Đv/công', numeric: true, render: (w) => formatQuantity(w.donViTrenCong) },
            {
              key: 'gc', header: 'Giờ công/đv so định mức', render: (w) => {
                const dev = normDeviationBp(w.gioCongTrenDv, w.dinhMuc?.gioCongTrenDv ?? null);
                const text = `${formatQuantity(w.gioCongTrenDv)}${w.dinhMuc ? ` / ĐM ${formatQuantity(w.dinhMuc.gioCongTrenDv)}${bpText(dev)}` : ' (chưa có định mức)'}`;
                return dev !== null && dev > 0 ? <strong>{text}</strong> : text;
              },
            },
            { key: 'may', header: 'Máy (đv/giờ máy · giờ chờ)', render: (w) => w.may.map((m) => `${m.loaiMay}: ${formatQuantity(m.donViTrenGioMay)} · chờ ${formatRateBp(m.tyLeGioChoPhanVan)}`).join('; ') || '—' },
            { key: 'tk', header: 'Bộ tham khảo (giờ công/đv)', render: (w) => w.boThamKhao.map((b) => `${b.ma}: ${formatQuantity(b.gioCongTrenDv)} (${b.soNgay} ngày)`).join('; ') || '—' },
          ];
          type C = ProductivityReport['theoTo'][number];
          const crewCols: Column<C>[] = [
            { key: 'to', header: 'Tổ đội', wide: true, render: (c) => `${c.to.ma ?? ''} ${c.to.ten ?? ''}`.trim() },
            { key: 'lcv', header: 'Loại công việc', render: (c) => typeName(c.loaiCongViec) },
            { key: 'nd', header: 'Số ngày', numeric: true, render: (c) => c.soNgay },
            { key: 'kl', header: 'Khối lượng', numeric: true, render: (c) => formatQuantity(c.khoiLuongChuan) },
            { key: 'cong', header: 'Công', numeric: true, render: (c) => formatQuantity(c.cong) },
            { key: 'dvc', header: 'Đv/công', numeric: true, render: (c) => formatQuantity(c.donViTrenCong) },
          ];
          type M = ProductivityReport['theoMay'][number];
          const machineCols: Column<M>[] = [
            { key: 'may', header: 'Máy', wide: true, render: (m) => `${m.may.ma ?? ''} ${m.may.ten ?? m.may.loaiMay}`.trim() },
            { key: 'lcv', header: 'Loại công việc', render: (m) => typeName(m.loaiCongViec) },
            { key: 'nd', header: 'Số ngày', numeric: true, render: (m) => m.soNgay },
            { key: 'gc', header: 'Giờ chạy', numeric: true, render: (m) => formatQuantity(m.gioChay) },
            { key: 'dv', header: 'Đv/giờ máy', numeric: true, render: (m) => formatQuantity(m.donViTrenGioMay) },
            { key: 'cho', header: 'Tỷ lệ giờ chờ', numeric: true, render: (m) => formatRateBp(m.tyLeGioChoPhanVan) },
          ];
          return (
            <>
              <p className="ui-chu-phu">Từ {formatDate(r.tuNgay)} đến {formatDate(r.denNgay)}. {r.ghiChu}</p>
              <DataTable caption="Năng suất theo loại công việc" columns={cols} rows={r.theoLoaiCongViec} rowKey={(w) => w.loaiCongViec.id} rowTone={(w) => ((normDeviationBp(w.gioCongTrenDv, w.dinhMuc?.gioCongTrenDv ?? null) ?? 0) > 0 ? 'cho' : undefined)} empty={{ title: 'Chưa có ngày nào đủ khối lượng và giờ công trong khoảng này.' }} />
              <Collapsible title="Theo tổ đội">
                <DataTable caption="Năng suất theo tổ đội" columns={crewCols} rows={r.theoTo} rowKey={(c) => `${c.to.id}|${c.loaiCongViec.id}`} empty={{ title: 'Chưa có số liệu tách được theo tổ.' }} />
                {r.khongTachDuocTheoTo > 0 && <p className="ui-chu-phu">{r.khongTachDuocTheoTo} dòng – ngày nhiều tổ cùng làm mà không ghi khối lượng từng tổ nên không chia.</p>}
              </Collapsible>
              <Collapsible title="Theo máy">
                <DataTable caption="Năng suất theo máy" columns={machineCols} rows={r.theoMay} rowKey={(m) => `${m.may.id}|${m.loaiCongViec.id}`} empty={{ title: 'Chưa có giờ máy trong khoảng này.' }} />
              </Collapsible>
            </>
          );
        }}
      </Status>
      {canFinish && <FinishWbs projectId={projectId} onDone={sets.reload} />}
      <h3>Bộ số liệu tham khảo của dự án</h3>
      <Status state={sets}>
        {(list) => (
          <DataTable
            caption="Bộ số liệu tham khảo của dự án"
            columns={[
              { key: 'ma', header: 'Mã bộ', render: (b) => b.ma },
              { key: 'tt', header: 'Trạng thái', render: (b) => <StatusBadge tone={REFERENCE_STATUS_TONES[b.trangThai]}>{REFERENCE_STATUS_LABELS[b.trangThai]}</StatusBadge> },
              { key: 'ky', header: 'Khoảng ngày', render: (b) => `${formatDate(b.tuNgay)} – ${formatDate(b.denNgay)}` },
              { key: 'gc', header: 'Giờ công/đv', numeric: true, render: (b) => formatQuantity(b.giaTri.find((v) => v.loai === 'GIO_CONG_TREN_DV')?.haoPhi ?? null) },
              { key: 'dk', header: 'Điều kiện', wide: true, render: (b) => [b.dieuKien, b.nhanToThauPhu].filter(Boolean).join(' ') || '—' },
            ]}
            rows={list}
            rowKey={(b) => b.id}
            empty={{ title: 'Dự án chưa có bộ số liệu tham khảo nào.' }}
          />
        )}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Hao hụt

export function LossTab({ projectId }: { projectId: string }) {
  const [month, setMonth] = useState(vnMonth());
  const [wbsId, setWbsId] = useState('');
  const wbs = useWbs(projectId);
  const period = monthPeriod(month);
  const qs = new URLSearchParams({ ...period, ...(wbsId ? { hangMucId: wbsId } : {}) });
  const state = useLoad(() => api.get<LossReport>(`/du-an/${projectId}/hao-hut?${qs.toString()}`), [projectId, qs.toString()]);
  return (
    <>
      <div className="ui-luoi-o">
        <TextInput label="Tháng" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <SelectInput label="Hạng mục" value={wbsId} onChange={(e) => setWbsId(e.target.value)}>
          <option value="">Tất cả</option>
          {(wbs.data ?? []).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
        </SelectInput>
      </div>
      <Status state={state}>
        {(r) => {
          const cols: Column<LossRowView>[] = [
            { key: 'vt', header: 'Vật tư', wide: true, render: (x) => `${x.maVatTu ?? ''} ${x.vatTu ?? ''}`.trim() },
            { key: 'hm', header: 'Hạng mục', render: (x) => x.hangMuc ?? (x.hangMucId ? '' : 'Chung') },
            { key: 'dp', header: 'Được phép', numeric: true, render: (x) => formatQuantity(x.duocPhep) },
            { key: 'xr', header: 'Đã xuất ròng', numeric: true, render: (x) => formatQuantity(x.daXuatRong) },
            { key: 'ton', header: 'Tồn hiện trường', numeric: true, render: (x) => (x.tonHienTruong === null ? (x.ghiChuTon ?? '—') : `${formatQuantity(x.tonHienTruong)} (${formatDate(x.ngayKiemKeHienTruong)})`) },
            { key: 'hh', header: 'Hao hụt', numeric: true, render: (x) => `${formatQuantity(x.haoHut)} ${x.donVi ?? ''}` },
            { key: 'tl', header: 'Tỷ lệ', numeric: true, render: (x) => formatRateBp(x.tyLePhanVan) },
            { key: 'cp', header: 'Cho phép', numeric: true, render: (x) => formatRateBp(x.choPhep?.phanVan) },
            { key: 'muc', header: 'Mức', render: (x) => (x.muc && levelTone(x.muc) ? <StatusBadge tone={levelTone(x.muc)!}>{LEVEL_LABELS[x.muc]}</StatusBadge> : (x.ghiChu ?? '')) },
            ...(r.duocXemGiaTri ? [{ key: 'gt', header: 'Giá trị hao hụt', numeric: true, render: (x: LossRowView) => money(x.giaTriHaoHut) }] : []),
          ];
          type K = LossReport['kho'][number];
          const kCols: Column<K>[] = [
            { key: 'kho', header: 'Kho', render: (k) => k.kho ?? '' },
            { key: 'vt', header: 'Vật tư', wide: true, render: (k) => `${k.maVatTu ?? ''} ${k.vatTu ?? ''}`.trim() },
            { key: 'ts', header: 'Tồn sổ', numeric: true, render: (k) => formatQuantity(k.tonSo) },
            { key: 'cl', header: 'Chênh lệch kiểm kê', numeric: true, render: (k) => `${formatQuantity(k.chenhLech)} ${k.donVi ?? ''}` },
            { key: 'tl', header: 'Tỷ lệ', numeric: true, render: (k) => formatRateBp(k.tyLePhanVan) },
            { key: 'pk', header: 'Phiếu kiểm kê', render: (k) => k.phieuKiemKeIds.map((id, i) => <a key={id} href={href(`phieu-kho/${id}`)}>{`Phiếu ${i + 1} `}</a>) },
            ...(r.duocXemGiaTri ? [{ key: 'gt', header: 'Giá trị chênh', numeric: true, render: (k: K) => money(k.giaTriChenhLech) }] : []),
          ];
          return (
            <>
              <Notice tone="tin">{r.nhan}</Notice>
              {!r.duocXemGiaTri && <p className="ui-chu-phu">Bạn xem được lượng hao hụt; giá trị tiền chỉ hiện với người có quyền xem chi phí.</p>}
              <DataTable caption="Hao hụt thi công theo vật tư" columns={cols} rows={r.thiCong} rowKey={(x) => `${x.hangMucId ?? ''}|${x.vatTuId}`} rowTone={(x) => (x.muc === 'DO' ? 'loi' : x.muc === 'VANG' ? 'cho' : undefined)} empty={{ title: 'Tháng này chưa xuất vật tư nào cho thi công.' }} />
              <Collapsible title="Cộng theo vật tư">
                <DataTable caption="Hao hụt cộng theo vật tư" columns={cols.filter((c) => c.key !== 'hm')} rows={r.tongTheoVatTu} rowKey={(x) => x.vatTuId} />
              </Collapsible>
              <h3>Hao hụt kho</h3>
              <DataTable caption="Hao hụt kho (chênh lệch kiểm kê)" columns={kCols} rows={r.kho} rowKey={(k) => `${k.khoId}|${k.vatTuId}`} rowTone={(k) => (k.vuotChoPhep ? 'loi' : undefined)} empty={{ title: 'Tháng này không có phiếu kiểm kê nào có chênh lệch.' }} />
            </>
          );
        }}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Huy động nguồn lực

interface GridLine {
  key: string;
  nhan: string;
  cell: (p: ResourcePeriod) => { text: string; thieu: boolean } | null;
}

function NoteDialog({ projectId, periods, onClose, onSaved }: { projectId: string; periods: ResourcePeriod[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ ky: periods[0] ? `${periods[0].loaiKy}|${periods[0].tuNgay}` : '', doiTuong: 'CHUNG', doiTuongChu: '', noiDung: '' });
  return (
    <Dialog open title="Ghi chú điều phối" onClose={onClose}>
      <SelectInput label="Kỳ" value={form.ky} onChange={(e) => setForm({ ...form, ky: e.target.value })}>
        {periods.map((p) => <option key={`${p.loaiKy}|${p.tuNgay}`} value={`${p.loaiKy}|${p.tuNgay}`}>{periodLabel(p)}</option>)}
      </SelectInput>
      <SelectInput label="Đối tượng" value={form.doiTuong} onChange={(e) => setForm({ ...form, doiTuong: e.target.value })}>
        <option value="CHUNG">Chung</option>
        <option value="NHAN_CONG">Nhân công</option>
        <option value="MAY">Máy</option>
        <option value="VAT_TU">Vật tư</option>
      </SelectInput>
      <TextInput label="Cụ thể (loại máy, nghề…)" value={form.doiTuongChu} onChange={(e) => setForm({ ...form, doiTuongChu: e.target.value })} />
      <TextArea label="Nội dung" required value={form.noiDung} onChange={(e) => setForm({ ...form, noiDung: e.target.value })} />
      <FormActions>
        <Button variant="phu" onClick={onClose}>Đóng</Button>
        <ActionButton
          action={() => {
            const [loaiKy, tuNgay] = form.ky.split('|');
            return api.post(`/du-an/${projectId}/huy-dong/ghi-chu`, { loaiKy, tuNgay, doiTuong: form.doiTuong, doiTuongChu: form.doiTuongChu.trim() || null, noiDung: form.noiDung });
          }}
          onDone={() => { onSaved(); onClose(); }}
        >
          Lưu ghi chú
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

function RequisitionDraftDialog({ projectId, month, source, onClose }: { projectId: string; month: string; source: ResourceSource; onClose: () => void }) {
  const draft = useLoad(() => api.get<RequisitionDraft>(`/du-an/${projectId}/huy-dong/de-xuat-vat-tu?thang=${month}&nguon=${source}`), [projectId, month, source]);
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  return (
    <Dialog open title={`Đề xuất vật tư tháng ${month.split('-').reverse().join('/')} (điền sẵn)`} onClose={onClose}>
      <Status state={draft}>
        {(d) => (d.dong.length === 0 ? (
          <Notice tone="tin">Tồn kho dự án và đề xuất đang chờ đã đủ nhu cầu tháng này — không cần đề xuất thêm.</Notice>
        ) : (
          <>
            <Notice tone="cho">Form chỉ được điền sẵn theo kế hoạch huy động; chưa có đề xuất nào được tạo. Kiểm tra, sửa rồi bấm "Lưu nháp đề xuất" để lập theo luồng vật tư.</Notice>
            <RequisitionCreateForm
              projectId={projectId}
              initial={{ ngay: today, ghiChu: d.ghiChu, giaiTrinh: '', dong: d.dong.map((l) => ({ vatTuId: l.vatTuId, soLuong: quantityToInput(l.soLuong), ngayCan: l.ngayCan < today ? today : l.ngayCan, ghiChu: l.ghiChu })) }}
            />
          </>
        ))}
      </Status>
    </Dialog>
  );
}

export function ResourceTab({ projectId }: { projectId: string }) {
  const [source, setSource] = useState<ResourceSource>('NOI_BO');
  const [maBo, setMaBo] = useState('');
  const [view, setView] = useState<'THANG' | 'TUAN'>('THANG');
  const [noting, setNoting] = useState(false);
  const [draftMonth, setDraftMonth] = useState<string | null>(null);
  const qs = new URLSearchParams({ nguon: source, ...(source === 'BO_THAM_KHAO' && maBo.trim() ? { maBo: maBo.trim() } : {}) });
  const state = useLoad(() => api.get<ResourcePlanReport>(`/du-an/${projectId}/huy-dong?${qs.toString()}`), [projectId, qs.toString()]);
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Nguồn hao phí" value={source} onChange={(e) => setSource(e.target.value as ResourceSource)}>
          {RESOURCE_SOURCE_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </SelectInput>
        {source === 'BO_THAM_KHAO' && <TextInput label="Mã bộ tham khảo" value={maBo} onChange={(e) => setMaBo(e.target.value)} hint="Để trống: bộ đã duyệt mới nhất của từng loại công việc." />}
        <SelectInput label="Chia theo" value={view} onChange={(e) => setView(e.target.value as 'THANG' | 'TUAN')}>
          <option value="THANG">Tháng</option>
          <option value="TUAN">Tuần</option>
        </SelectInput>
      </div>
      <Status state={state}>
        {(r) => {
          const periods = r.ky.filter((p) => p.loaiKy === view);
          const fq = (v: string) => formatQuantity(v);
          const lines: GridLine[] = [
            { key: 'cong', nhan: 'Nhân công (công)', cell: (p) => ({ text: `Cần ${fq(p.nhanCong.nhuCauCong)} · có ${fq(p.nhanCong.coTheCong)} · chênh ${fq(p.nhanCong.chenhCong)}`, thieu: p.nhanCong.thieu }) },
            ...machineTypesOf(r.ky).map((t) => ({
              key: `may:${t}`,
              nhan: `${t} (giờ máy)`,
              cell: (p: ResourcePeriod) => {
                const m = p.may.find((x) => x.loaiMay === t);
                return m ? { text: `Cần ${fq(m.nhuCauGio)} · có ${fq(m.coTheGio)} · chênh ${fq(m.chenhGio)}`, thieu: m.thieu } : null;
              },
            })),
            ...materialsOf(r.ky).map((v) => ({
              key: `vt:${v.vatTuId}`,
              nhan: `${v.nhan}${v.donVi ? ` (${v.donVi})` : ''}`,
              cell: (p: ResourcePeriod) => {
                const x = p.vatTu.find((y) => y.vatTuId === v.vatTuId);
                return x ? { text: `Cần ${fq(x.nhuCau)}`, thieu: false } : null;
              },
            })),
          ];
          const cols: Column<GridLine>[] = [
            { key: 'nhan', header: 'Nguồn lực', wide: true, render: (l) => l.nhan },
            ...periods.map((p) => ({
              key: p.tuNgay,
              header: periodLabel(p),
              render: (l: GridLine) => {
                const c = l.cell(p);
                if (!c) return '—';
                return c.thieu ? <StatusBadge tone="loi">{`${c.text} · thiếu`}</StatusBadge> : c.text;
              },
            })),
          ];
          return (
            <>
              <Notice tone="tin">{r.nhan}</Notice>
              <p className="ui-chu-phu">
                {r.keHoachDangDung.length ? `Theo kế hoạch sản lượng đã duyệt: ${r.keHoachDangDung.map((k) => `năm ${k.nam} phiên bản ${k.phienBan}`).join(', ')}.` : 'Chưa có kế hoạch sản lượng đã duyệt nên chưa có nhu cầu.'}
                {r.boThamKhao ? ` Bộ tham khảo: ${r.boThamKhao}.` : ''}
              </p>
              {r.dongThieuHaoPhiNhanCong.length > 0 && <Notice tone="cho">{`${r.dongThieuHaoPhiNhanCong.length} dòng BOQ chưa có hao phí nhân công nên chưa tính nhu cầu công: ${r.dongThieuHaoPhiNhanCong.slice(0, 5).map((d) => d.maHieu ?? d.noiDung ?? '').join(', ')}.`}</Notice>}
              {r.keHoachChuaCoKhoiLuong > 0 && <Notice tone="cho">{`${r.keHoachChuaCoKhoiLuong} dòng kế hoạch chỉ có giá trị, chưa có khối lượng nên không tính được nguồn lực.`}</Notice>}
              <DataTable caption="Lưới huy động nguồn lực" columns={cols} rows={lines} rowKey={(l) => l.key} rowTone={(l) => (periods.some((p) => l.cell(p)?.thieu) ? 'loi' : undefined)} />
              <h3>Kế hoạch vật tư theo tháng</h3>
              {r.keHoachVatTuThang.map((m) => (
                <Collapsible key={m.thang} title={`Tháng ${m.thang.split('-').reverse().join('/')}`}>
                  <DataTable
                    caption={`Kế hoạch vật tư tháng ${m.thang}`}
                    columns={[
                      { key: 'vt', header: 'Vật tư', wide: true, render: (d) => `${d.maVatTu ?? ''} ${d.vatTu ?? ''}`.trim() },
                      { key: 'nc', header: 'Nhu cầu', numeric: true, render: (d) => `${fq(d.nhuCau)} ${d.donVi ?? ''}` },
                      { key: 'ton', header: 'Tồn kho dự án', numeric: true, render: (d) => fq(d.tonKhoDuAn) },
                      { key: 'cho', header: 'Đề xuất đang chờ', numeric: true, render: (d) => fq(d.deXuatDangCho) },
                      { key: 'them', header: 'Đề nghị thêm', numeric: true, render: (d) => fq(d.deNghiThem) },
                    ]}
                    rows={m.dong}
                    rowKey={(d) => d.vatTuId}
                    empty={{ title: 'Tháng này chưa có nhu cầu vật tư.' }}
                  />
                  {r.duocLapDeXuat && <Button variant="phu" onClick={() => setDraftMonth(m.thang)}>Tạo đề xuất vật tư</Button>}
                </Collapsible>
              ))}
              <h3>Ghi chú điều phối</h3>
              <DataTable
                caption="Ghi chú điều phối"
                columns={[
                  { key: 'ky', header: 'Kỳ', render: (n) => periodLabel(n) },
                  { key: 'dt', header: 'Đối tượng', render: (n) => [n.doiTuong === 'NHAN_CONG' ? 'Nhân công' : n.doiTuong === 'MAY' ? 'Máy' : n.doiTuong === 'VAT_TU' ? 'Vật tư' : 'Chung', n.doiTuongChu].filter(Boolean).join(' — ') },
                  { key: 'nd', header: 'Nội dung', wide: true, render: (n) => n.noiDung },
                  { key: 'tt', header: 'Trạng thái', render: (n) => (n.trangThai === 'DA_XU_LY' ? <StatusBadge tone="dat">Đã xử lý</StatusBadge> : r.duocGhiChu ? <ActionButton small variant="phu" action={() => api.post(`/huy-dong/ghi-chu/${n.id}/da-xu-ly`, {})} onDone={state.reload}>Đánh dấu đã xử lý</ActionButton> : 'Chưa xử lý') },
                ]}
                rows={r.ghiChuDieuPhoi}
                rowKey={(n) => n.id}
                empty={{ title: 'Chưa có ghi chú điều phối.' }}
              />
              {r.duocGhiChu && <Button variant="phu" onClick={() => setNoting(true)}>Thêm ghi chú điều phối</Button>}
              {noting && <NoteDialog projectId={projectId} periods={r.ky} onClose={() => setNoting(false)} onSaved={state.reload} />}
              {draftMonth && <RequisitionDraftDialog projectId={projectId} month={draftMonth} source={source} onClose={() => setDraftMonth(null)} />}
            </>
          );
        }}
      </Status>
    </>
  );
}

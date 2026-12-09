// M12-7 (docs/48 mục 6.4): màn hình CHI PHÍ của dự án — ba thẻ:
// - Dự toán – thực tế: chọn ngày xem; ô số liệu dự toán, thực tế, cam kết, dự báo cuối; bảng ô hạng mục × khoản mục (vượt tô đỏ,
//   sắp vượt tô vàng, ngoài dự toán); bấm một ô ra danh sách bút toán gốc; xuất Excel.
// - Sổ chi phí: lọc theo nguồn, khoản mục, ngày; ghi tay và đảo bút toán ghi tay (quyền CHI_PHI_GHI).
// - Dự toán: các phiên bản, trình duyệt, duyệt, trả lại (người lập không tự duyệt — máy chủ chặn).
// M12-7b: bấm bút toán tự gom ra chứng từ gốc (phiếu kho M9, kỳ thanh toán M4, hóa đơn nhà cung cấp M9-4); nút "Dựng lại sổ" (xem chênh
// lệch, người có CHI_PHI_GHI ghi bù); M12-7d: mục "So tiến độ – chi phí theo hạng mục" dưới báo cáo (chỉ hiện, không kết luận); thẻ Dự toán chuyển sang CostBudget.tsx (lập, sửa dòng, nhập Excel, khởi tạo từ BOQ, hủy).
// M13-9b: mục "Chưa có đơn giá" ở thẻ Sổ chi phí — công nhân, máy của 368 có giờ trên thẻ chấm công đã duyệt mà chưa có đơn giá nội
// bộ (chưa ghi sổ); người có CHI_PHI_GHI bấm "Ghi bù" sau khi bổ sung đơn giá. Bút toán chấm công, ca máy bấm ra thẻ chấm công.
// Mọi con số do máy chủ trả (M12-5, M12-6); số tiền người không được xem là null → "không được xem". Nút chỉ ẩn bớt theo quyền.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { FileSpreadsheet, Plus, RefreshCw, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { AccountingStatusLabel, useAccountingStatuses } from '../accounting/AccountingStatus';
import { api, downloadFile } from '../api';
import { ActionButton, errorText, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, Collapsible, DataTable, DateInput, Dialog, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import {
  cellLedgerQuery, COST_TABS, groupMissingRates, ledgerQuery, type MissingRateRow, levelLabel, levelTone, SOURCE_LABELS, sourceHref, toEntryPayload,
  type CostCodeRow, type CostReport, type CostTab, type EntryForm, type Figures, type Ledger, type LedgerRow, type ProgressVsCost, type RebuildResult,
} from '../cost/model';
import { flattenWbs, type WbsNode } from '../diary/model';
import { BudgetTab } from './CostBudget';
import { formatDate, formatMoney, formatRateBp } from '../format';
import { href } from '../router';

const todayIso = () => new Date().toISOString().slice(0, 10);
const money = (v: string | null) => (v === null ? 'không được xem' : formatMoney(v));
const percent = (f: Figures) => (f.tyLeThucHienPhanVan === null ? '—' : formatRateBp(f.tyLeThucHienPhanVan));

function LevelBadge({ f }: { f: Figures }) {
  const text = levelLabel(f);
  const tone = levelTone(f);
  return text && tone ? <StatusBadge tone={tone}>{text}</StatusBadge> : null;
}

/** Danh sách bút toán của một ô hoặc theo bộ lọc; nút đảo cho bút toán ghi tay chưa đảo. */
function LedgerTable({ projectId, ledger, canWrite, onReverse }: { projectId: string; ledger: Ledger; canWrite: boolean; onReverse?: (row: LedgerRow) => void }) {
  // M15-4: nhãn trạng thái kế toán của bút toán ghi tay (nguồn khác xuất theo chứng từ gốc của phân hệ đó).
  const manualAccounting = useAccountingStatuses('CHI_PHI_GHI_TAY', ledger.dong.filter((r) => r.nguon === 'NHAP_TAY').map((r) => r.id));
  const columns: Column<LedgerRow>[] = [
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'nguon', header: 'Nguồn', render: (r) => SOURCE_LABELS[r.nguon] ?? r.nguon },
    { key: 'hangMuc', header: 'Hạng mục', render: (r) => (r.maHangMuc ? `${r.maHangMuc} ${r.tenHangMuc ?? ''}` : (r.tenHangMuc ?? 'Chung toàn dự án')) },
    { key: 'khoanMuc', header: 'Khoản mục', render: (r) => r.maKhoanMuc ?? '' },
    { key: 'moTa', header: 'Mô tả', wide: true, render: (r) => r.moTa },
    { key: 'chungTu', header: 'Chứng từ', render: (r) => {
      const link = sourceHref(r, projectId);
      return link ? <a href={href(link)}>{r.chungTu || 'Chứng từ gốc'}</a> : (r.chungTu ?? '');
    } },
    { key: 'soTien', header: 'Số tiền', numeric: true, render: (r) => money(r.soTien) },
    { key: 'keToan', header: 'Kế toán', render: (r) => (r.nguon === 'NHAP_TAY' ? <AccountingStatusLabel status={manualAccounting[r.id]} /> : null) },
    ...(canWrite && onReverse
      ? [{ key: 'dao', header: '', render: (r: LedgerRow) => (r.nguon === 'NHAP_TAY' && !r.daoButToanId && !r.biDaoBoiId ? <Button small variant="phu" onClick={() => onReverse(r)}><Undo2 size={14} aria-hidden="true" /> Đảo</Button> : r.biDaoBoiId ? <StatusBadge tone="nhap">Đã đảo</StatusBadge> : null) }]
      : []),
  ];
  return (
    <>
      <DataTable caption="Bút toán chi phí" columns={columns} rows={ledger.dong} rowKey={(r) => r.id} empty={{ title: 'Chưa có bút toán nào.' }} />
      <p className="ui-chu-phu">
        {ledger.soButToan} bút toán · tổng {money(ledger.tongSoTien)}
        {ledger.conNua ? ' · chỉ hiện các bút toán mới nhất, hãy lọc hẹp hơn' : ''}
      </p>
    </>
  );
}

function ReportTab({ projectId }: { projectId: string }) {
  const [ngay, setNgay] = useState(todayIso());
  const [cell, setCell] = useState<{ hangMucId: string | null; khoanMucId: string; title: string } | null>(null);
  const report = useLoad(() => api.get<CostReport>(`/du-an/${projectId}/chi-phi/bao-cao?ngay=${ngay}`), [projectId, ngay]);
  const cellLedger = useLoad(() => (cell ? api.get<Ledger>(`/du-an/${projectId}/chi-phi/so${cellLedgerQuery(cell, ngay)}`) : Promise.resolve(null)), [projectId, ngay, cell?.hangMucId, cell?.khoanMucId]);
  return (
    <Status state={report}>
      {(r) => {
        const wbsName = new Map(r.hangMuc.map((h) => [h.id, h.ma ? `${h.ma} ${h.ten}` : h.ten]));
        const codeName = new Map(r.khoanMuc.map((k) => [k.id, `${k.ma} ${k.ten}`]));
        type Cell = CostReport['o'][number];
        const columns: Column<Cell>[] = [
          { key: 'hangMuc', header: 'Hạng mục', wide: true, render: (c) => wbsName.get(c.hangMucId) ?? 'Chung toàn dự án' },
          { key: 'khoanMuc', header: 'Khoản mục', render: (c) => codeName.get(c.khoanMucId) ?? '' },
          { key: 'duToan', header: 'Dự toán', numeric: true, render: (c) => money(c.duToan) },
          { key: 'camKet', header: 'Cam kết', numeric: true, render: (c) => money(c.camKet) },
          { key: 'thucTe', header: 'Thực tế', numeric: true, render: (c) => money(c.thucTe) },
          { key: 'daTra', header: 'Đã trả', numeric: true, render: (c) => money(c.daTra) },
          { key: 'conLai', header: 'Còn lại', numeric: true, render: (c) => money(c.conLai) },
          { key: 'duBaoCuoi', header: 'Dự báo cuối', numeric: true, render: (c) => money(c.duBaoCuoi) },
          { key: 'tyLe', header: '% thực hiện', numeric: true, render: (c) => percent(c) },
          { key: 'muc', header: 'Cảnh báo', render: (c) => <LevelBadge f={c} /> },
          { key: 'xem', header: '', render: (c) => <Button small variant="phu" onClick={() => setCell({ hangMucId: c.hangMucId, khoanMucId: c.khoanMucId, title: `${wbsName.get(c.hangMucId) ?? 'Chung toàn dự án'} — ${codeName.get(c.khoanMucId) ?? ''}` })}>Bút toán</Button> },
        ];
        return (
          <>
            <div className="ui-luoi-o">
              <DateInput label="Ngày xem" value={ngay} onChange={(e) => e.target.value && setNgay(e.target.value)} />
              {r.duocXemSoTien && (
                <Button variant="phu" onClick={() => downloadFile(`/du-an/${projectId}/chi-phi/bao-cao/xuat-excel?ngay=${ngay}`, `bao-cao-chi-phi-${ngay}.xlsx`)}>
                  <FileSpreadsheet size={16} aria-hidden="true" /> Xuất Excel
                </Button>
              )}
            </div>
            {!r.duocXemSoTien && <Notice tone="cho">Bạn không được xem số tiền chi phí của dự án này.</Notice>}
            <p className="ui-chu-phu">
              {r.duToan ? `So với dự toán phiên bản ${r.duToan.phienBan} (hiệu lực từ ${formatDate(r.duToan.ngayHieuLuc)}).` : 'Chưa có dự toán đã duyệt có hiệu lực tại ngày xem — mọi khoản chi là ngoài dự toán.'}{' '}
              Sắp vượt từ {formatRateBp(r.nguong.sapVuotPhanVan)}, vượt từ {formatRateBp(r.nguong.vuotPhanVan)} hoặc khi dự báo cuối lớn hơn dự toán.
            </p>
            <KpiRow>
              <Kpi label="Dự toán" value={money(r.tongHop.duToan)} />
              <Kpi label="Thực tế" value={money(r.tongHop.thucTe)} note={percent(r.tongHop)} tone={levelTone(r.tongHop) === 'loi' ? 'loi' : levelTone(r.tongHop) === 'cho' ? 'cho' : undefined} />
              <Kpi label="Cam kết" value={money(r.tongHop.camKet)} />
              <Kpi label="Dự báo cuối" value={money(r.tongHop.duBaoCuoi)} />
            </KpiRow>
            <DataTable caption="Dự toán – thực tế theo hạng mục và khoản mục" columns={columns} rows={r.o} rowKey={(c) => `${c.hangMucId ?? ''}|${c.khoanMucId}`} rowTone={(c) => (c.muc === 'DO' ? 'loi' : c.muc === 'VANG' ? 'cho' : undefined)} empty={{ title: 'Chưa có dự toán hay chi phí nào.' }} />
            <p className="ui-chu-phu">{r.ghiChu}</p>
            <ProgressCompare projectId={projectId} ngay={ngay} />
            <Dialog open={cell !== null} title={cell ? `Bút toán: ${cell.title}` : ''} onClose={() => setCell(null)}>
              <Status state={cellLedger}>{(l) => (l ? <LedgerTable projectId={projectId} ledger={l} canWrite={false} /> : null)}</Status>
            </Dialog>
          </>
        );
      }}
    </Status>
  );
}

/** M12-7d: so tiến độ – chi phí theo hạng mục tại ngày xem — chỉ hiện cạnh nhau, không kết luận (số do máy chủ trả). */
function ProgressCompare({ projectId, ngay }: { projectId: string; ngay: string }) {
  const state = useLoad(() => api.get<ProgressVsCost>(`/du-an/${projectId}/chi-phi/so-tien-do?ngay=${ngay}`), [projectId, ngay]);
  const chiPhi = (v: number | null, seen: boolean) => (seen ? formatRateBp(v) : 'không được xem');
  return (
    <Collapsible title="So tiến độ – chi phí theo hạng mục">
      <Status state={state}>
        {(c) => (
          <>
            <p className="ui-chu-phu">
              {c.banTienDo ? <>Tiến độ theo bản đang dùng <a href={href(`du-an/${projectId}/tien-do/${c.banTienDo.id}`)}>{c.banTienDo.ten}</a>{c.banTienDo.soVoi === 'BASELINE' ? ' (kế hoạch theo baseline đã duyệt)' : ' (kế hoạch hiện tại, chưa có baseline đã duyệt)'}. </> : 'Dự án chưa có bản tiến độ đang dùng. '}
              Toàn dự án: tiến độ thực tế {formatRateBp(c.toanDuAn.tienDoThucTePhanVan)}, kế hoạch {formatRateBp(c.toanDuAn.tienDoKeHoachPhanVan)}; chi phí thực hiện {chiPhi(c.toanDuAn.chiPhiThucHienPhanVan, c.duocXemSoTien)}.
            </p>
            <DataTable
              caption="So tiến độ – chi phí theo hạng mục"
              columns={[
                { key: 'hangMuc', header: 'Hạng mục', wide: true, render: (h) => `${'· '.repeat(h.cap - 1)}${h.ma} ${h.ten}` },
                { key: 'viec', header: 'Số công việc', numeric: true, render: (h) => h.soCongViec },
                { key: 'thucTe', header: 'Tiến độ thực tế', numeric: true, render: (h) => formatRateBp(h.tienDoThucTePhanVan) },
                { key: 'keHoach', header: 'Tiến độ kế hoạch', numeric: true, render: (h) => formatRateBp(h.tienDoKeHoachPhanVan) },
                { key: 'chiPhi', header: 'Chi phí thực hiện', numeric: true, render: (h) => chiPhi(h.chiPhiThucHienPhanVan, c.duocXemSoTien) },
                { key: 'muc', header: 'Cảnh báo chi phí', render: (h) => <LevelBadge f={{ ...h, duToan: null, camKet: null, thucTe: null, daTra: null, conLai: null, duBaoCuoi: null, tyLeThucHienPhanVan: h.chiPhiThucHienPhanVan }} /> },
              ]}
              rows={c.hangMuc}
              rowKey={(h) => h.hangMucId}
              empty={{ title: 'Chưa có hạng mục nào có công việc tiến độ hay chi phí.' }}
            />
            <p className="ui-chu-phu">{c.ghiChu}</p>
          </>
        )}
      </Status>
    </Collapsible>
  );
}

function LedgerTab({ projectId }: { projectId: string }) {
  const canWrite = usePermission('CHI_PHI_GHI', projectId);
  const [filter, setFilter] = useState({ nguon: '', khoanMucId: '', tuNgay: '', denNgay: '' });
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<LedgerRow | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const codes = useLoad(() => api.get<CostCodeRow[]>('/khoan-muc-chi-phi'), []);
  const ledger = useLoad(() => api.get<Ledger>(`/du-an/${projectId}/chi-phi/so${ledgerQuery(filter)}`), [projectId, filter.nguon, filter.khoanMucId, filter.tuNgay, filter.denNgay, version]);
  const reload = () => setVersion((v) => v + 1);
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Nguồn" value={filter.nguon} onChange={(e) => setFilter({ ...filter, nguon: e.target.value })}>
          <option value="">Tất cả nguồn</option>
          {Object.entries(SOURCE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Khoản mục" value={filter.khoanMucId} onChange={(e) => setFilter({ ...filter, khoanMucId: e.target.value })}>
          <option value="">Tất cả khoản mục</option>
          {(codes.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {`${'· '.repeat(c.cap - 1)}${c.ma} ${c.ten}`}
            </option>
          ))}
        </SelectInput>
        <DateInput label="Từ ngày" value={filter.tuNgay} onChange={(e) => setFilter({ ...filter, tuNgay: e.target.value })} />
        <DateInput label="Đến ngày" value={filter.denNgay} onChange={(e) => setFilter({ ...filter, denNgay: e.target.value })} />
        {canWrite && (
          <Button onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden="true" /> Ghi tay
          </Button>
        )}
        <Button variant="phu" onClick={() => setRebuilding(true)}>
          <RefreshCw size={16} aria-hidden="true" /> Dựng lại sổ
        </Button>
      </div>
      <MissingRates projectId={projectId} canWrite={canWrite} onWritten={reload} />
      <Status state={ledger}>{(l) => <LedgerTable projectId={projectId} ledger={l} canWrite={canWrite} onReverse={setReversing} />}</Status>
      {adding && <EntryDialog projectId={projectId} codes={(codes.data ?? []).filter((c) => c.dangDung)} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
      {rebuilding && <RebuildDialog projectId={projectId} canWrite={canWrite} codes={codes.data ?? []} onClose={() => setRebuilding(false)} onWritten={reload} />}
      {reversing && <ReverseDialog row={reversing} onClose={() => setReversing(null)} onDone={() => { setReversing(null); reload(); }} />}
    </>
  );
}

function EntryDialog({ projectId, codes, onClose, onDone }: { projectId: string; codes: CostCodeRow[]; onClose: () => void; onDone: () => void }) {
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const [form, setForm] = useState<EntryForm>({ ngay: todayIso(), khoanMucId: '', hangMucId: '', soTien: '', chungTu: '', moTa: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    const { payload, error: invalid } = toEntryPayload(form);
    if (!payload) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      await api.post(`/du-an/${projectId}/chi-phi/so`, payload);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open title="Ghi tay chi phí" onClose={onClose} footer={<FormActions><Button variant="phu" onClick={onClose}>Đóng</Button><Button disabled={busy} onClick={save}>{busy ? 'Đang ghi…' : 'Ghi sổ'}</Button></FormActions>}>
      <div className="ui-luoi-o">
        <DateInput label="Ngày" required value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
        <SelectInput label="Khoản mục" required value={form.khoanMucId} onChange={(e) => setForm({ ...form, khoanMucId: e.target.value })}>
          <option value="">Chọn khoản mục</option>
          {codes.map((c) => (
            <option key={c.id} value={c.id}>
              {`${c.ma} ${c.ten}`}
            </option>
          ))}
        </SelectInput>
        <SelectInput label="Hạng mục" value={form.hangMucId} onChange={(e) => setForm({ ...form, hangMucId: e.target.value })}>
          <option value="">Chung toàn dự án</option>
          {flattenWbs(wbs.data ?? []).map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Số tiền (đồng)" required inputMode="numeric" value={form.soTien} onChange={(e) => setForm({ ...form, soTien: e.target.value })} />
        <TextInput label="Chứng từ tham chiếu" required value={form.chungTu} onChange={(e) => setForm({ ...form, chungTu: e.target.value })} />
        <TextInput label="Mô tả" required value={form.moTa} onChange={(e) => setForm({ ...form, moTa: e.target.value })} />
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function ReverseDialog({ row, onClose, onDone }: { row: LedgerRow; onClose: () => void; onDone: () => void }) {
  const [lyDo, setLyDo] = useState('');
  return (
    <Dialog open title="Đảo bút toán ghi tay" onClose={onClose}>
      <p>
        Ghi một bút toán âm {money(row.soTien)} cho "{row.moTa}" ngày {formatDate(row.ngay)}. Sổ chi phí chỉ thêm, không sửa, không xóa.
      </p>
      <TextInput label="Lý do đảo" required value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
      <FormActions>
        <Button variant="phu" onClick={onClose}>
          Đóng
        </Button>
        <ActionButton action={() => api.post(`/but-toan-chi-phi/${row.id}/dao`, { lyDo })} onDone={onDone}>
          Đảo bút toán
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

/**
 * Dựng lại sổ tự gom từ chứng từ nguồn (M12-6, bài 10): mặc định chỉ so, không ghi; có chênh lệch thì người có CHI_PHI_GHI bấm "Ghi bù"
 * (vẫn chỉ thêm bút toán, máy chủ ghi nhật ký).
 */
/**
 * M13-9b: công nhân, máy thiếu đơn giá nội bộ nên giờ trên thẻ chấm công đã duyệt chưa vào sổ. Không có số tiền. Máy chủ từ chối (không
 * có quyền) hoặc danh sách trống thì mục tự ẩn. Bổ sung đơn giá ở màn hình Nhân công (đơn giá công) hoặc Máy thi công (đơn giá giờ máy).
 */
export function MissingRates({ projectId, canWrite, onWritten }: { projectId: string; canWrite: boolean; onWritten: () => void }) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ soButToanGhiBu: number; conThieuDonGia: number } | null>(null);
  const list = useLoad(() => api.get<MissingRateRow[]>(`/du-an/${projectId}/chi-phi/thieu-don-gia`).catch(() => [] as MissingRateRow[]), [projectId, version]);
  const groups = groupMissingRates(list.data ?? []);
  if (!groups.length && !result) return null;
  return (
    <Card title={`Chưa có đơn giá (${groups.length})`} aria-label="Chưa có đơn giá">
      {result && (
        <Notice tone={result.conThieuDonGia ? 'cho' : 'dat'}>
          Đã ghi bù {result.soButToanGhiBu} bút toán.{result.conThieuDonGia ? ` Còn ${result.conThieuDonGia} dòng chưa có đơn giá.` : ''}
        </Notice>
      )}
      {groups.length > 0 && (
        <>
          <p className="ui-chu-phu ui-chu-nho">
            Giờ công, giờ máy trên các thẻ chấm công đã duyệt dưới đây chưa vào sổ vì chưa có đơn giá nội bộ hiệu lực tại ngày thẻ. Bổ sung đơn giá công (mục Nhân công) hoặc đơn giá giờ máy (mục Máy thi công), rồi bấm Ghi bù.
          </p>
          <DataTable
            caption="Công nhân, máy chưa có đơn giá"
            columns={[
              { key: 'loai', header: 'Loại', render: (g) => (g.loai === 'CONG_NHAN' ? 'Công nhân' : 'Máy') },
              { key: 'ten', header: 'Mã, tên', render: (g) => `${g.ma} ${g.ten}` },
              { key: 'nhom', header: 'Nghề, bậc / loại máy', render: (g) => g.nhom },
              { key: 'soThe', header: 'Số thẻ', numeric: true, render: (g) => String(g.soThe) },
              { key: 'gio', header: 'Giờ', numeric: true, render: (g) => String(g.gio).replace('.', ',') },
              { key: 'tuNgay', header: 'Từ ngày', render: (g) => <a href={href(`cham-cong/${g.theDau}`)}>{formatDate(g.tuNgay)}</a> },
            ]}
            rows={groups}
            rowKey={(g) => `${g.loai}|${g.doiTuongId}`}
          />
        </>
      )}
      {canWrite && (
        <FormActions>
          <ActionButton
            confirm="Ghi bù sổ chi phí theo các thẻ chấm công đã duyệt của dự án? Sổ chỉ thêm phần chênh, không sửa, không xóa."
            action={() => api.post<{ soButToanGhiBu: number; conThieuDonGia: number }>(`/du-an/${projectId}/chi-phi/thieu-don-gia/ghi-bu`)}
            onDone={(res) => {
              setResult(res as { soButToanGhiBu: number; conThieuDonGia: number });
              setVersion((v) => v + 1);
              onWritten();
            }}
          >
            Ghi bù
          </ActionButton>
        </FormActions>
      )}
    </Card>
  );
}

function RebuildDialog({ projectId, canWrite, codes, onClose, onWritten }: { projectId: string; canWrite: boolean; codes: CostCodeRow[]; onClose: () => void; onWritten: () => void }) {
  const [written, setWritten] = useState<RebuildResult | null>(null);
  const check = useLoad(() => api.post<RebuildResult>(`/du-an/${projectId}/chi-phi/so/dung-lai`), [projectId, written?.soButToanGhiBu]);
  const codeName = new Map(codes.map((c) => [c.id, c.ma]));
  return (
    <Dialog open title="Dựng lại sổ chi phí từ chứng từ nguồn" onClose={onClose}>
      {written && <Notice tone="dat">Đã ghi bù {written.soButToanGhiBu} bút toán.</Notice>}
      <Status state={check}>
        {(r) => (
          <>
            <Notice tone={r.khop ? 'dat' : 'cho'}>
              {r.khop ? 'Sổ tự gom khớp với chứng từ nguồn đến từng đồng.' : `Có ${r.chenhLech.length} chỗ chênh lệch giữa sổ và chứng từ nguồn.`} Đã so {r.soChungTu} chứng từ, {r.soButToanTuGom} bút toán tự gom
              {r.tongSoTuGom !== null ? ` (trên sổ ${formatMoney(r.tongSoTuGom)}, dựng lại ${formatMoney(r.tongDungLai ?? '0')})` : ''}.
              {r.khoanMucThieu.length ? ` Thiếu khoản mục trong cấu hình: ${r.khoanMucThieu.join(', ')}.` : ''}
            </Notice>
            {r.chenhLech.length > 0 && (
              <DataTable
                caption="Chênh lệch khi dựng lại sổ"
                columns={[
                  { key: 'nguon', header: 'Nguồn', render: (c) => SOURCE_LABELS[c.nguon] ?? c.nguon },
                  { key: 'chungTu', header: 'Chứng từ', render: (c) => { const link = sourceHref(c, projectId); return link ? <a href={href(link)}>Mở chứng từ</a> : ''; } },
                  { key: 'khoanMuc', header: 'Khoản mục', render: (c) => codeName.get(c.khoanMucId) ?? '' },
                  { key: 'trenSo', header: 'Trên sổ', numeric: true, render: (c) => money(c.trenSo) },
                  { key: 'dungLai', header: 'Dựng lại', numeric: true, render: (c) => money(c.dungLai) },
                ]}
                rows={r.chenhLech}
                rowKey={(c) => `${c.nguon}|${c.maNguon}|${c.hangMucId ?? ''}|${c.khoanMucId}`}
              />
            )}
            <FormActions>
              <Button variant="phu" onClick={onClose}>
                Đóng
              </Button>
              {canWrite && !r.khop && r.chenhLech.length > 0 && (
                <ActionButton
                  confirm="Ghi bù các bút toán chênh lệch vào sổ chi phí? Sổ chỉ thêm, không sửa, không xóa."
                  action={() => api.post<RebuildResult>(`/du-an/${projectId}/chi-phi/so/dung-lai?ghi=1`)}
                  onDone={(res) => { setWritten(res as RebuildResult); onWritten(); }}
                >
                  Ghi bù
                </ActionButton>
              )}
            </FormActions>
          </>
        )}
      </Status>
    </Dialog>
  );
}

export function CostProjectPage({ projectId, tab }: { projectId: string; tab: CostTab }) {
  const project = useLoad(() => api.get<{ code: string }>(`/du-an/${projectId}`), [projectId]);
  return (
    <>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Chi phí' }]} />
      <PageHeader title="Chi phí dự án" actions={<ButtonLink variant="phu" href={href(`du-an/${projectId}/nhap-du-toan`)}>Nhập dự toán Excel</ButtonLink>} />
      <Tabs label="Chi phí" active={tab} items={COST_TABS.map(([id, label]) => ({ id, label, href: href(`du-an/${projectId}/chi-phi/${id}`) }))} />
      <Card>
        {tab === 'du-toan-thuc-te' && <ReportTab projectId={projectId} />}
        {tab === 'so' && <LedgerTab projectId={projectId} />}
        {tab === 'du-toan' && <BudgetTab projectId={projectId} />}
      </Card>
    </>
  );
}

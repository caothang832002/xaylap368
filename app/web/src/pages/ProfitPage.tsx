// M21-11 (docs/54 mục 6.2, 4.3, 4.10; PL-64 CHUA-DOI-CHIEU): màn hình HIỆU QUẢ — mục menu "Hiệu quả" (nhóm Hợp đồng và tiền, chỉ hiện với
// HIEU_QUA_XEM).
// - Danh sách dự án: doanh thu lũy kế phần 368, chi phí, lãi gộp, tỷ suất, dự báo lãi cuối (hai cột), trạng thái chốt tháng gần nhất;
//   dòng tổng chỉ có với vai trò toàn công ty (máy chủ quyết).
// - Một dự án: ô số liệu; bảng tháng (sản lượng nhật ký, doanh thu theo cơ sở, chi phí theo khoản mục, lãi, tỷ suất, chốt); bảng theo hạng
//   mục; khối dự báo cuối hai cột; nút "Chốt tháng", "Hủy chốt" (HIEU_QUA_CHOT), "Xuất Excel"; nhãn cố định "Số quản trị, không phải số kế toán".
// - Cấu hình thuế của hợp đồng nhận thầu (sửa: HIEU_QUA_CHOT): đơn giá đã gồm thuế hay chưa, thuế suất — không có mặc định.
// Mọi con số do máy chủ tính và che; null → "không được xem". Nút chỉ ẩn bớt theo quyền, máy chủ vẫn quyết. Dùng bộ thành phần components/ui.
import { FileSpreadsheet, Lock } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import {
  Breadcrumb, Button, Card, DataTable, Dialog, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, TextInput, type Column,
} from '../components/ui';
import { formatMoney } from '../format';
import {
  CLOSE_LABELS, closableMonths, closeText, MANAGEMENT_LABEL, monthLabel, moneyText, parseVatPercent, profitTone, rateText, vatPercentText,
  type ProfitList, type ProfitListRow, type ProfitMonth, type ProfitReport, type VatSettingView,
} from '../output/profit-model';
import { href } from '../router';

const thisYear = () => new Date().getFullYear();
const YEARS = () => [thisYear() - 3, thisYear() - 2, thisYear() - 1, thisYear(), thisYear() + 1];

function useMinRate() {
  return useLoad(() => api.get<{ tySuatLaiGopToiThieuPhanVan: number | null }>('/cau-hinh-san-luong').then((c) => c.tySuatLaiGopToiThieuPhanVan).catch(() => null), []);
}

function YearSelect({ year, onChange }: { year: number; onChange: (y: number) => void }) {
  return (
    <SelectInput label="Năm" value={String(year)} onChange={(e) => onChange(Number(e.target.value))}>
      {YEARS().map((y) => <option key={y} value={y}>{y}</option>)}
    </SelectInput>
  );
}

// ---------------------------------------------------------------- Danh sách dự án

export function ProfitListPage() {
  const [year, setYear] = useState(thisYear());
  const list = useLoad(() => api.get<ProfitList>(`/hieu-qua?nam=${year}`), [year]);
  const minRate = useMinRate();
  const min = minRate.data ?? null;
  const columns: Column<ProfitListRow>[] = [
    { key: 'duAn', header: 'Dự án', wide: true, render: (r) => <a href={href(`du-an/${r.duAnId}/hieu-qua`)}>{`${r.ma} — ${r.ten}`}</a> },
    { key: 'dt', header: 'Doanh thu lũy kế (phần 368)', numeric: true, render: (r) => `${moneyText(r.doanhThu)}${r.chuaTachThue ? ' *' : ''}` },
    { key: 'cp', header: 'Chi phí lũy kế', numeric: true, render: (r) => moneyText(r.chiPhi) },
    { key: 'lai', header: 'Lãi gộp', numeric: true, render: (r) => moneyText(r.laiGop) },
    { key: 'ts', header: 'Tỷ suất', numeric: true, render: (r) => rateText(r.tySuatLaiGopPhanVan) },
    { key: 'dbdt', header: 'Lãi cuối dự kiến (theo dự toán)', numeric: true, render: (r) => (r.duBaoLaiCuoi ? moneyText(r.duBaoLaiCuoi.theoDuToanNoiBo, 'chưa có dự toán') : 'không được xem') },
    { key: 'dbm12', header: 'Lãi cuối dự kiến (theo dự báo chi phí)', numeric: true, render: (r) => (r.duBaoLaiCuoi ? moneyText(r.duBaoLaiCuoi.theoDuBaoM12, '—') : 'không được xem') },
    {
      key: 'chot', header: 'Chốt gần nhất', render: (r) => (r.chotGanNhat
        ? <StatusBadge tone={r.chotGanNhat.trangThai === 'DA_CHOT' ? 'dat' : 'nhap'}>{`${monthLabel(r.chotGanNhat.thang)}: ${CLOSE_LABELS[r.chotGanNhat.trangThai]}`}</StatusBadge>
        : 'Chưa chốt tháng nào'),
    },
    { key: 'cb', header: 'Cảnh báo', render: (r) => (r.soCanhBao ? <StatusBadge tone="loi">{`${r.soCanhBao} cảnh báo`}</StatusBadge> : '—') },
  ];
  return (
    <>
      <PageHeader title="Hiệu quả kinh doanh" actions={<YearSelect year={year} onChange={setYear} />} />
      <Notice tone="cho" passive>{MANAGEMENT_LABEL}. Số lũy kế từ đầu dự án đến hết năm đang chọn; doanh thu là phần của 368.</Notice>
      <Card>
        <Status state={list}>
          {(l) => (
            <>
              <DataTable
                caption={`Hiệu quả kinh doanh các dự án năm ${l.nam}`}
                columns={columns}
                rows={l.duAn}
                rowKey={(r) => r.duAnId}
                rowTone={(r) => profitTone(r.laiGop, r.tySuatLaiGopPhanVan, min)}
                empty={{ title: 'Chưa có dự án nào bạn được xem hiệu quả.' }}
                footer={l.tong ? (c) => {
                  if (c.key === 'duAn') return <strong>Tổng các dự án</strong>;
                  if (c.key === 'dt') return moneyText(l.tong!.doanhThu, '—');
                  if (c.key === 'cp') return moneyText(l.tong!.chiPhi, '—');
                  if (c.key === 'lai') return moneyText(l.tong!.laiGop, '—');
                  if (c.key === 'ts') return rateText(l.tong!.tySuatLaiGopPhanVan);
                  return null;
                } : undefined}
              />
              {l.duAn.some((r) => r.chuaTachThue) && <p className="ui-chu-phu">* Có tháng doanh thu chưa tách thuế GTGT (kế toán chưa nhập thuế suất của hợp đồng) — không so được trực tiếp với chi phí trước thuế.</p>}
              {l.tong && <p className="ui-chu-phu">Dòng tổng chỉ cộng cột mà mọi dự án đều xem được; cột có số bị che để trống.</p>}
            </>
          )}
        </Status>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Một dự án

function CloseDialog({ projectId, year, onClose, onDone }: { projectId: string; year: number; onClose: () => void; onDone: () => void }) {
  const months = closableMonths(year, new Date());
  const [month, setMonth] = useState(months.at(-1) ?? 0);
  const key = `${year}-${String(month).padStart(2, '0')}`;
  return (
    <Dialog open title="Chốt hiệu quả tháng" onClose={onClose}>
      {months.length === 0 ? (
        <p>Năm {year} chưa có tháng nào kết thúc để chốt.</p>
      ) : (
        <>
          <SelectInput label="Tháng" value={String(month)} onChange={(e) => setMonth(Number(e.target.value))}>
            {months.map((m) => <option key={m} value={m}>{`Tháng ${m}/${year}`}</option>)}
          </SelectInput>
          <p className="ui-chu-phu">Chốt sẽ chụp số doanh thu, chi phí theo khoản mục và hạng mục của tháng. Kỳ quản trị của tháng phải đã khóa (Kết nối kế toán → Kỳ quản trị).</p>
          <FormActions>
            <ActionButton action={() => api.post(`/du-an/${projectId}/hieu-qua/chot`, { thang: key })} onDone={onDone}>Chốt {monthLabel(key).toLowerCase()}</ActionButton>
            <Button variant="phu" onClick={onClose}>Đóng</Button>
          </FormActions>
        </>
      )}
    </Dialog>
  );
}

function CancelDialog({ projectId, year, month, onClose, onDone }: { projectId: string; year: number; month: number; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const short = reason.trim().length < 5;
  return (
    <Dialog open title={`Hủy chốt ${monthLabel(key).toLowerCase()}`} onClose={onClose}>
      <TextInput label="Lý do hủy chốt" required value={reason} onChange={(e) => setReason(e.target.value)} error={reason && short ? 'Ghi lý do ít nhất 5 ký tự.' : undefined} />
      <p className="ui-chu-phu">Sau khi hủy chốt, tháng trở về tính trực tiếp từ số gốc.</p>
      <FormActions>
        {short ? <Button disabled>Hủy chốt</Button> : <ActionButton variant="nguy-hiem" action={() => api.post(`/du-an/${projectId}/hieu-qua/huy-chot`, { thang: key, lyDo: reason.trim() })} onDone={onDone}>Hủy chốt</ActionButton>}
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function costBreakdown(m: ProfitMonth): string {
  return (m.chiPhiTheoKhoanMuc ?? []).map((k) => `${k.ma ?? ''} ${formatMoney(k.soTien)}`.trim()).join(' · ');
}

function ReportView({ projectId, r, canClose, min, reload }: { projectId: string; r: ProfitReport; canClose: boolean; min: number | null; reload: () => void }) {
  const [cancelMonth, setCancelMonth] = useState<number | null>(null);
  const [wbsMonth, setWbsMonth] = useState<number | null>(r.bangHangMuc.thang);
  const wbs = useLoad(
    () => (wbsMonth === r.bangHangMuc.thang ? Promise.resolve(r) : api.get<ProfitReport>(`/du-an/${projectId}/hieu-qua?nam=${r.nam}${wbsMonth ? `&thang=${wbsMonth}` : ''}`)),
    [wbsMonth, r],
  );
  const profitCell = (m: ProfitMonth) => {
    if (m.laiGop !== null) return formatMoney(m.laiGop);
    if (!r.duocXemChiPhi) return 'không được xem';
    return m.duLieuChiPhi && !m.duLieuChiPhi.du ? (m.duLieuChiPhi.nhan ?? 'chưa đủ dữ liệu chi phí') : '—';
  };
  const columns: Column<ProfitMonth>[] = [
    { key: 'thang', header: 'Tháng', render: (m) => `Tháng ${m.thang}` },
    { key: 'sl', header: 'Sản lượng theo nhật ký', numeric: true, render: (m) => moneyText(m.sanLuongNhatKy) },
    { key: 'dt', header: 'Doanh thu', numeric: true, render: (m) => `${moneyText(m.doanhThu)}${m.chuaTachThue ? ' *' : ''}` },
    { key: 'cp', header: 'Chi phí', numeric: true, render: (m) => moneyText(m.chiPhi) },
    { key: 'kmuc', header: 'Theo khoản mục', render: (m) => (m.chiPhiTheoKhoanMuc === null ? 'không được xem' : costBreakdown(m) || '—') },
    { key: 'lai', header: 'Lãi gộp', numeric: true, render: profitCell },
    { key: 'ts', header: 'Tỷ suất', numeric: true, render: (m) => rateText(m.tySuatLaiGopPhanVan) },
    {
      key: 'chot', header: 'Chốt', render: (m) => (
        <>
          {m.chot?.trangThai === 'DA_CHOT' ? <StatusBadge tone={m.chot.soGocDaDoi ? 'cho' : 'dat'}>{closeText(m.chot)}</StatusBadge> : <span>{closeText(m.chot)}</span>}
          {m.chot?.trangThai === 'HUY_CHOT' && m.chot.lyDoHuy && <span className="ui-chu-phu">{` (lý do: ${m.chot.lyDoHuy})`}</span>}
          {canClose && m.chot?.trangThai === 'DA_CHOT' && <> <Button small variant="phu" onClick={() => setCancelMonth(m.thang)}>Hủy chốt</Button></>}
        </>
      ),
    },
  ];
  type WbsRow = ProfitReport['bangHangMuc']['dong'][number];
  const wbsColumns: Column<WbsRow>[] = [
    { key: 'hm', header: 'Hạng mục', wide: true, render: (h) => [h.ma, h.ten].filter(Boolean).join(' ') },
    { key: 'dt', header: 'Doanh thu', numeric: true, render: (h) => moneyText(h.doanhThu) },
    { key: 'cp', header: 'Chi phí', numeric: true, render: (h) => moneyText(h.chiPhi) },
    { key: 'lai', header: 'Lãi gộp', numeric: true, render: (h) => moneyText(h.laiGop) },
    { key: 'ts', header: 'Tỷ suất', numeric: true, render: (h) => rateText(h.tySuatLaiGopPhanVan) },
  ];
  const y = r.luyKeNam;
  const all = r.luyKeTuDauDuAn;
  const f = r.duBaoCuoi;
  return (
    <>
      <Notice tone="tin" passive>{r.nhanCoSoDoanhThu}.</Notice>
      {r.ghiChuChe && <Notice tone="cho">{r.ghiChuChe}</Notice>}
      {r.canhBao.map((c) => <Notice key={c.ma} tone="loi">{c.noiDung}</Notice>)}
      {!r.duocXemSoTien && <Notice tone="cho">Bạn không được xem doanh thu, chi phí, lãi (cần quyền xem hiệu quả kinh doanh).</Notice>}
      <KpiRow>
        <Kpi label={`Doanh thu năm ${r.nam}`} value={moneyText(y.doanhThu)} note={y.chuaTachThue ? 'có tháng chưa tách thuế GTGT' : 'phần 368'} />
        <Kpi label={`Chi phí năm ${r.nam}`} value={moneyText(y.chiPhi)} />
        <Kpi label={`Lãi gộp năm ${r.nam}`} value={moneyText(y.laiGop)} note={`Tỷ suất ${rateText(y.tySuatLaiGopPhanVan)}`} tone={profitTone(y.laiGop, y.tySuatLaiGopPhanVan, min) === 'loi' ? 'loi' : undefined} />
        <Kpi label="Lãi gộp lũy kế từ đầu dự án" value={moneyText(all.laiGop)} note={`Đến ${monthLabel(all.denThang).toLowerCase()} · tỷ suất ${rateText(all.tySuatLaiGopPhanVan)}`} tone={profitTone(all.laiGop, all.tySuatLaiGopPhanVan, min) === 'loi' ? 'loi' : undefined} />
      </KpiRow>
      <Card title="Theo tháng">
        <DataTable
          caption={`Hiệu quả kinh doanh theo tháng năm ${r.nam}`}
          columns={columns}
          rows={r.thang}
          rowKey={(m) => String(m.thang)}
          rowTone={(m) => profitTone(m.laiGop, m.tySuatLaiGopPhanVan, min)}
          footer={(c) => {
            if (c.key === 'thang') return <strong>Cả năm</strong>;
            if (c.key === 'sl') return moneyText(y.sanLuongNhatKy ?? null);
            if (c.key === 'dt') return moneyText(y.doanhThu);
            if (c.key === 'cp') return moneyText(y.chiPhi);
            if (c.key === 'lai') return moneyText(y.laiGop);
            if (c.key === 'ts') return rateText(y.tySuatLaiGopPhanVan);
            return null;
          }}
        />
        <p className="ui-chu-phu">* Doanh thu chưa tách thuế GTGT (kế toán chưa nhập thuế suất của hợp đồng). Tháng chưa chốt tính trực tiếp từ số gốc; tháng đã chốt đọc từ bản chốt.</p>
      </Card>
      <Card
        title="Theo hạng mục"
        actions={(
          <SelectInput label="Kỳ" value={wbsMonth ? String(wbsMonth) : ''} onChange={(e) => setWbsMonth(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{`Cả năm ${r.nam}`}</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{`Tháng ${i + 1}`}</option>)}
          </SelectInput>
        )}
      >
        <Status state={wbs}>
          {(w) => (
            <DataTable caption="Hiệu quả theo hạng mục" columns={wbsColumns} rows={w.bangHangMuc.dong} rowKey={(h) => h.hangMucId ?? 'chung'} empty={{ title: 'Kỳ này chưa có doanh thu, chi phí theo hạng mục.' }} />
          )}
        </Status>
        <p className="ui-chu-phu">Doanh thu theo hạng mục của dòng BOQ, chi phí theo hạng mục của bút toán; bút toán không có hạng mục vào dòng "Chung toàn dự án".</p>
      </Card>
      {f && (
        <Card title="Dự báo cuối dự án (tham khảo)">
          <p>Doanh thu dự kiến: <strong>{formatMoney(f.doanhThuDuKien)} đ</strong>{f.chuaTachThue ? ' (chưa tách thuế GTGT)' : ''}</p>
          <div className="ui-luoi-o">
            <div>
              <h3>Theo dự toán nội bộ{f.theoDuToanNoiBo.phienBanDuToan !== null ? ` (phiên bản ${f.theoDuToanNoiBo.phienBanDuToan})` : ''}</h3>
              <p>Chi phí dự kiến: {moneyText(f.theoDuToanNoiBo.chiPhiDuKien, 'chưa có dự toán đã duyệt')}</p>
              <p>Lãi dự kiến: {moneyText(f.theoDuToanNoiBo.laiDuKien, '—')}</p>
            </div>
            <div>
              <h3>Theo dự báo chi phí (thực tế + cam kết)</h3>
              <p>Chi phí dự kiến: {moneyText(f.theoDuBaoM12.chiPhiDuKien, '—')}</p>
              <p>Lãi dự kiến: {moneyText(f.theoDuBaoM12.laiDuKien, '—')}</p>
            </div>
          </div>
          <p className="ui-chu-phu">{f.cachTinh}</p>
        </Card>
      )}
      <Card title="Ghi chú">
        <ul>{r.ghiChu.map((g) => <li key={g}>{g}</li>)}</ul>
      </Card>
      {cancelMonth !== null && <CancelDialog projectId={projectId} year={r.nam} month={cancelMonth} onClose={() => setCancelMonth(null)} onDone={() => { setCancelMonth(null); reload(); }} />}
    </>
  );
}

interface ContractOption {
  id: string;
  number: string;
  direction: string;
}

function VatSettingRow({ contract, canEdit }: { contract: ContractOption; canEdit: boolean }) {
  const setting = useLoad(() => api.get<VatSettingView>(`/hop-dong/${contract.id}/cau-hinh-thue-doanh-thu`), [contract.id]);
  const [editing, setEditing] = useState(false);
  const [included, setIncluded] = useState<'' | 'true' | 'false'>('');
  const [rate, setRate] = useState('');
  const parsed = parseVatPercent(rate);
  const start = (v: VatSettingView) => {
    setIncluded(v.donGiaGomThue === null ? '' : v.donGiaGomThue ? 'true' : 'false');
    setRate(vatPercentText(v.thueSuatPhanVan));
    setEditing(true);
  };
  return (
    <Status state={setting}>
      {(v) => (
        <div>
          <p>
            <strong>Hợp đồng {contract.number}</strong>:{' '}
            {v.apDung.donGiaGomThue ? 'đơn giá đã gồm thuế GTGT' : 'đơn giá chưa gồm thuế GTGT'}
            {v.apDung.theoKyThanhToan ? ' (theo cờ thuế của kỳ thanh toán)' : ''}
            {' · '}thuế suất {v.thueSuatPhanVan === null ? 'chưa nhập' : rateText(v.thueSuatPhanVan)}
          </p>
          {v.nhan && <p className="ui-chu-phu">{v.nhan}</p>}
          {canEdit && !editing && <Button small variant="phu" onClick={() => start(v)}>Sửa cấu hình thuế</Button>}
          {editing && (
            <>
              <SelectInput label="Đơn giá hợp đồng" value={included} onChange={(e) => setIncluded(e.target.value as '' | 'true' | 'false')}>
                <option value="">Theo cờ thuế của kỳ thanh toán</option>
                <option value="true">Đã gồm thuế GTGT</option>
                <option value="false">Chưa gồm thuế GTGT</option>
              </SelectInput>
              <TextInput
                label="Thuế suất GTGT (%)"
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                hint="Để trống = chưa nhập (doanh thu ghi chưa tách thuế). Phần mềm không có thuế suất mặc định."
                error={parsed === undefined ? 'Thuế suất là số phần trăm từ 0 đến 100, tối đa hai chữ số lẻ.' : undefined}
              />
              <FormActions>
                {parsed === undefined ? <Button disabled>Lưu</Button> : (
                  <ActionButton
                    action={() => api.put(`/hop-dong/${contract.id}/cau-hinh-thue-doanh-thu`, { donGiaGomThue: included === '' ? null : included === 'true', thueSuatPhanVan: parsed })}
                    onDone={() => { setEditing(false); setting.reload(); }}
                  >
                    Lưu
                  </ActionButton>
                )}
                <Button variant="phu" onClick={() => setEditing(false)}>Thôi</Button>
              </FormActions>
            </>
          )}
        </div>
      )}
    </Status>
  );
}

function VatSettings({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).then((r) => r.filter((c) => c.direction === 'NHAN_THAU')), [projectId]);
  return (
    <Card title="Cấu hình thuế của hợp đồng nhận thầu">
      <Status state={contracts}>
        {(list) => (list.length === 0 ? <p>Dự án chưa có hợp đồng nhận thầu.</p> : <>{list.map((c) => <VatSettingRow key={c.id} contract={c} canEdit={canEdit} />)}</>)}
      </Status>
    </Card>
  );
}

export function ProfitProjectPage({ projectId }: { projectId: string }) {
  const [year, setYear] = useState(thisYear());
  const [closing, setClosing] = useState(false);
  const project = useLoad(() => api.get<{ code: string; name?: string }>(`/du-an/${projectId}`), [projectId]);
  const report = useLoad(() => api.get<ProfitReport>(`/du-an/${projectId}/hieu-qua?nam=${year}`), [projectId, year]);
  const minRate = useMinRate();
  const canClose = usePermission('HIEU_QUA_CHOT', projectId);
  const canSee = usePermission('HIEU_QUA_XEM', projectId);
  return (
    <>
      <Breadcrumb items={[{ label: 'Hiệu quả', href: href('hieu-qua') }, { label: project.data?.code ?? '…' }]} />
      <PageHeader
        title="Hiệu quả kinh doanh dự án"
        status={<StatusBadge tone="nhap">{MANAGEMENT_LABEL}</StatusBadge>}
        actions={(
          <>
            <YearSelect year={year} onChange={setYear} />
            {canClose && <Button variant="phu" onClick={() => setClosing(true)}><Lock size={16} aria-hidden /> Chốt tháng</Button>}
            <ActionButton variant="phu" action={() => downloadFile(`/du-an/${projectId}/hieu-qua/xuat-excel?nam=${year}`, `hieu-qua-${year}.xlsx`)}>
              <FileSpreadsheet size={16} aria-hidden /> Xuất Excel
            </ActionButton>
          </>
        )}
      />
      <Status state={report}>
        {(r) => <ReportView projectId={projectId} r={r} canClose={canClose} min={minRate.data ?? null} reload={report.reload} />}
      </Status>
      {(canSee || canClose) && <VatSettings projectId={projectId} canEdit={canClose} />}
      {closing && <CloseDialog projectId={projectId} year={year} onClose={() => setClosing(false)} onDone={() => { setClosing(false); report.reload(); }} />}
    </>
  );
}

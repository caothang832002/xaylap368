// M30-4 (docs/63 mục 6.2): khối Tiến độ trong chi tiết việc, hộp thoại báo và chấm.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { errorText } from '../components/common';
import { Button, DataTable, DateInput, Dialog, FormActions, FormSection, Notice, SelectInput, TextArea, TextInput } from '../components/ui';
import { formatDate, formatRateBp } from '../format';
import { PROGRESS_MODE_LABELS, type WorkDetail } from './model';
import {
  assessBody,
  assessedLine,
  canEditEstimate,
  canEditProgressSetup,
  canReassess,
  canUpdateProgress,
  effectiveLine,
  formatEstimatedMinutes,
  hourTextFromMinutes,
  minutesFromHourText,
  modeChoicesForDraft,
  percentTextFromBp,
  previewQuantityBp,
  progressHistory,
  reportBody,
  reportedLine,
  setupBody,
  vietnamDateTimeText,
  type HistoryRow,
} from './progress';

function modeLabel(mode: string): string {
  const label = PROGRESS_MODE_LABELS[mode] ?? mode;
  if (mode === 'NHAP_TAY' || mode === 'THEO_VIEC_CON' || mode === 'THEO_DANH_MUC') return `${label} (cách cũ)`;
  return label;
}

export function ProgressReportFields({
  mode, computerBp, plannedQty, unit, percent, onPercent, qty, onQty, expected, onExpected, note, onNote,
}: {
  mode: string;
  computerBp: number | null;
  plannedQty: string | null;
  unit: string | null;
  percent: string;
  onPercent: (value: string) => void;
  qty: string;
  onQty: (value: string) => void;
  expected: string;
  onExpected: (value: string) => void;
  note: string;
  onNote: (value: string) => void;
}) {
  const planned = plannedQty?.trim() ?? '';
  const preview = mode === 'KHOI_LUONG' && planned ? previewQuantityBp(qty, planned) : null;
  const unitText = unit?.trim() ? ` ${unit.trim()}` : '';
  return (
    <>
      {mode === 'TU_NHAP' && (
        <TextInput label="Phần trăm" value={percent} onChange={(event) => onPercent(event.target.value)} required />
      )}
      {mode === 'KHOI_LUONG' && (
        <TextInput
          label="Khối lượng đã làm"
          value={qty}
          onChange={(event) => onQty(event.target.value)}
          required
          hint={planned ? `Phải làm ${planned}${unitText}.${preview != null ? ` Tương đương ${formatRateBp(preview)}.` : ''}` : 'Chưa có khối lượng phải làm.'}
        />
      )}
      {mode !== 'TU_NHAP' && mode !== 'KHOI_LUONG' && (
        computerBp == null
          ? <Notice tone="cho" passive>Chưa tính được tiến độ.</Notice>
          : <p>Số máy tính: <strong>{formatRateBp(computerBp)}</strong></p>
      )}
      <DateInput label="Ngày dự kiến xong" value={expected} onChange={(event) => onExpected(event.target.value)} />
      <TextArea label="Ghi chú" value={note} onChange={(event) => onNote(event.target.value)} />
    </>
  );
}

export function WorkProgress({ data, meId, canAssign, onSaved }: { data: WorkDetail; meId: string | null; canAssign: boolean; onSaved: () => void }) {
  const progress = data.tienDo;
  const me = meId ?? '';
  const facts = {
    coQuyenGiao: canAssign,
    meId: me,
    assignerId: data.nguoiGiao.id,
    assigneeId: data.nguoiThucHien.id,
    reviewerId: data.nguoiDuyetKetQuaId,
    status: data.trangThai,
    mode: data.cheDoTienDo,
  };
  const showReport = canUpdateProgress(facts);
  const showAssess = canReassess(facts);
  const showHours = canEditEstimate(facts);
  const showSetup = canEditProgressSetup(facts);
  const [hours, setHours] = useState(hourTextFromMinutes(data.gioUocTinhPhut));
  const [hourError, setHourError] = useState<string | null>(null);
  const [mode, setMode] = useState(data.cheDoTienDo);
  const [qty, setQty] = useState(data.khoiLuongPhaiLam ?? '');
  const [unit, setUnit] = useState(data.donViKhoiLuong ?? '');
  const [start, setStart] = useState('');
  const [dialog, setDialog] = useState<'bao' | 'cham' | null>(null);
  const [percent, setPercent] = useState('');
  const [doneQty, setDoneQty] = useState('');
  const [expected, setExpected] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Chỉ đặt lại ô nhập khi giá trị đã lưu trên máy chủ thật sự đổi: nạp lại cùng dữ liệu (hoặc lượt chạy đầu sau khi hiện) không được xóa
  // chữ người dùng đang gõ.
  const savedKey = JSON.stringify([data.id, data.gioUocTinhPhut ?? null, data.cheDoTienDo, data.khoiLuongPhaiLam ?? null, data.donViKhoiLuong ?? null, data.ngayBatDau ?? null]);
  const shownKey = useRef(savedKey);
  useEffect(() => {
    if (shownKey.current === savedKey) return;
    shownKey.current = savedKey;
    setHours(hourTextFromMinutes(data.gioUocTinhPhut));
    setHourError(null);
    setMode(data.cheDoTienDo);
    setQty(data.khoiLuongPhaiLam ?? '');
    setUnit(data.donViKhoiLuong ?? '');
    setStart('');
    setError(null);
  }, [data, savedKey]);

  const choices = modeChoicesForDraft({
    server: progress?.cach,
    savedStart: data.ngayBatDau ?? null,
    draftStart: start,
    draftQty: qty,
    savedQty: data.khoiLuongPhaiLam ?? null,
    countableChecks: data.danhMuc.filter((item) => !item.boQua).length,
    validChildren: data.viecCon.filter((child) => child.trangThai !== 'HUY' && child.trangThai !== 'TU_CHOI_NHAN').length,
  });
  const selected = choices.find((choice) => choice.ma === mode) ?? null;
  const blocked = choices.filter((choice) => choice.lyDo && choice.ma !== mode);
  const history = progressHistory(progress?.lichSuBao ?? [], progress?.lichSuCham ?? []);
  const effectiveBp = progress?.phanTramHieuLuc ?? data.phanTram * 100;
  const source = progress?.nguon ?? 'MAY_TINH';
  const computerBp = progress?.phanTramMayTinh ?? null;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setDialog(null);
      onSaved();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const saveHours = () => {
    const parsed = minutesFromHourText(hours);
    if ('error' in parsed) {
      setHourError(parsed.error);
      return;
    }
    setHourError(null);
    void run(() => api.put(`/cong-viec/${data.id}`, { gioUocTinhPhut: parsed.minutes }));
  };

  const saveSetup = () => {
    if (selected?.lyDo) return;
    const built = setupBody({ mode, qty, unit, start });
    if ('error' in built) {
      setError(built.error);
      return;
    }
    void run(() => api.put(`/cong-viec/${data.id}`, built.body));
  };

  const openReport = () => {
    const bao = progress?.bao;
    const bp = bao?.phanTramPhanVan ?? progress?.phanTramHieuLuc;
    setPercent(data.cheDoTienDo === 'TU_NHAP' && bp != null ? percentTextFromBp(bp) : '');
    setDoneQty(bao?.khoiLuongDaLam ?? '');
    setExpected('');
    setNote('');
    setError(null);
    setDialog('bao');
  };

  const openAssess = () => {
    const bp = progress?.cham?.phanTramPhanVan ?? progress?.phanTramHieuLuc;
    setPercent(bp != null ? percentTextFromBp(bp) : '');
    setExpected('');
    setNote('');
    setError(null);
    setDialog('cham');
  };

  const submitReport = () => {
    if (data.cheDoTienDo !== 'TU_NHAP' && data.cheDoTienDo !== 'KHOI_LUONG' && computerBp == null) {
      setError('Chưa tính được tiến độ.');
      return;
    }
    const built = reportBody({ mode: data.cheDoTienDo, percentText: percent, qtyText: doneQty, expected, note });
    if ('error' in built) {
      setError(built.error);
      return;
    }
    void run(() => api.post(`/cong-viec/${data.id}/bao-tien-do`, built.body));
  };

  const submitAssess = () => {
    const built = assessBody({ percentText: percent, expected, note, baoCaoId: progress?.bao?.id ?? null });
    if ('error' in built) {
      setError(built.error);
      return;
    }
    void run(() => api.post(`/cong-viec/${data.id}/cham-tien-do`, built.body));
  };

  const reportBlocked = data.cheDoTienDo !== 'TU_NHAP' && data.cheDoTienDo !== 'KHOI_LUONG' && computerBp == null;

  return (
    <FormSection title="Tiến độ">
      {error && !dialog && <div className="ui-dong-lap"><Notice tone="loi">{error}</Notice></div>}
      <div className="ui-dong-lap">
        <p>Cách tính: <strong>{modeLabel(data.cheDoTienDo)}</strong></p>
        <Notice passive>Cách tính: làm tròn nửa lên ở bước cuối.</Notice>
        <p>{effectiveLine(effectiveBp, source)}</p>
        {progress?.ngayDuKienXong && <p>Ngày dự kiến xong: <strong>{formatDate(progress.ngayDuKienXong)}</strong></p>}
        {progress?.duKienTre && <Notice passive tone="cho">Dự kiến xong muộn hơn hạn. Hạn hiệu lực không đổi.</Notice>}
        <div className="ui-tien-do-doi">
          <p>{reportedLine(progress?.bao)}</p>
          <p>{assessedLine(progress?.cham)}</p>
        </div>
        {typeof data.tyTrongViecCha === 'number' && <p className="ui-chu-phu">Tỷ trọng trong việc cha: {data.tyTrongViecCha}</p>}
      </div>

      {showHours ? (
        <div className="ui-dong-lap">
          <TextInput
            label="Giờ ước tính"
            value={hours}
            onChange={(event) => { setHours(event.target.value); setHourError(null); }}
            error={hourError}
            hint={data.gioUocTinhPhut != null ? `Đang lưu: ${formatEstimatedMinutes(data.gioUocTinhPhut)}. Để trống rồi lưu thì xóa.` : 'Ví dụ 8, 1,5 hoặc 1:30. Để trống rồi lưu thì xóa.'}
          />
          <Button variant="phu" onClick={saveHours} disabled={busy}>Lưu giờ ước tính</Button>
        </div>
      ) : (
        data.gioUocTinhPhut != null && <p>Giờ ước tính: <strong>{formatEstimatedMinutes(data.gioUocTinhPhut)}</strong></p>
      )}

      {showSetup && (
        <div className="ui-dong-lap">
          <SelectInput label="Cách tính" value={mode} onChange={(event) => setMode(event.target.value)}>
            {choices.map((choice) => (
              <option key={choice.ma} value={choice.ma} disabled={choice.lyDo != null && choice.ma !== mode}>
                {modeLabel(choice.ma)}
              </option>
            ))}
          </SelectInput>
          {selected?.lyDo && <Notice passive tone="cho">{selected.lyDo}</Notice>}
          {blocked.length > 0 && (
            <div>
              <p className="ui-chu-phu">Cách chưa dùng được</p>
              <ul>
                {blocked.map((choice) => <li key={choice.ma}>{modeLabel(choice.ma)}: {choice.lyDo}</li>)}
              </ul>
            </div>
          )}
          <TextInput label="Khối lượng phải làm" value={qty} onChange={(event) => setQty(event.target.value)} hint="Dùng dấu phẩy hoặc chấm. Chỉ gửi khi cách tính là theo khối lượng." />
          <TextInput label="Đơn vị khối lượng" value={unit} onChange={(event) => setUnit(event.target.value)} />
          <DateInput label="Ngày bắt đầu" value={start} onChange={(event) => setStart(event.target.value)} hint={data.ngayBatDau ? `Để trống thì giữ ngày đang lưu (${formatDate(data.ngayBatDau)}).` : 'Để trống thì giữ ngày đang lưu.'} />
          <Button variant="phu" onClick={saveSetup} disabled={busy || Boolean(selected?.lyDo)}>Lưu cách tính</Button>
        </div>
      )}

      {(showReport || showAssess) && (
        <div className="ui-dong-lap">
          <div className="ui-thanh">
            {showReport && <Button onClick={openReport}>Cập nhật tiến độ</Button>}
            {showAssess && <Button variant="phu" onClick={openAssess}>Chấm lại</Button>}
          </div>
        </div>
      )}

      <div className="ui-dong-lap">
        <DataTable
          caption="Lịch sử báo và chấm"
          rows={history}
          rowKey={(row) => row.id}
          empty={{ title: 'Chưa có lần báo hay chấm.' }}
          columns={[
            { key: 'luc', header: 'Thời điểm', render: (row: HistoryRow) => vietnamDateTimeText(row.luc) },
            { key: 'loai', header: 'Loại', render: (row: HistoryRow) => row.loai },
            { key: 'phanTram', header: '%', numeric: true, render: (row: HistoryRow) => formatRateBp(row.phanTramPhanVan) },
            { key: 'khoiLuong', header: 'Khối lượng', render: (row: HistoryRow) => row.khoiLuong ?? '—' },
            { key: 'ngay', header: 'Ngày dự kiến xong', render: (row: HistoryRow) => formatDate(row.ngayDuKienXong) },
            { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (row: HistoryRow) => row.ghiChu ?? '—' },
          ]}
        />
      </div>

      <Dialog
        open={dialog === 'bao'}
        title="Cập nhật tiến độ"
        onClose={() => setDialog(null)}
        footer={<FormActions><Button onClick={submitReport} disabled={busy || reportBlocked}>{busy ? 'Đang xử lý…' : 'Ghi'}</Button><Button variant="phu" onClick={() => setDialog(null)}>Hủy</Button></FormActions>}
      >
        <ProgressReportFields
          mode={data.cheDoTienDo}
          computerBp={computerBp}
          plannedQty={data.khoiLuongPhaiLam ?? null}
          unit={data.donViKhoiLuong ?? null}
          percent={percent}
          onPercent={setPercent}
          qty={doneQty}
          onQty={setDoneQty}
          expected={expected}
          onExpected={setExpected}
          note={note}
          onNote={setNote}
        />
        {error && <Notice tone="loi">{error}</Notice>}
      </Dialog>
      <Dialog
        open={dialog === 'cham'}
        title="Chấm lại"
        onClose={() => setDialog(null)}
        footer={<FormActions><Button onClick={submitAssess} disabled={busy}>{busy ? 'Đang xử lý…' : 'Ghi'}</Button><Button variant="phu" onClick={() => setDialog(null)}>Hủy</Button></FormActions>}
      >
        <Notice passive>Lần chấm không ghi đè báo cáo của người làm.</Notice>
        <TextInput label="Phần trăm" value={percent} onChange={(event) => setPercent(event.target.value)} required />
        <DateInput label="Ngày dự kiến xong" value={expected} onChange={(event) => setExpected(event.target.value)} />
        <TextArea label="Nhận xét" value={note} onChange={(event) => setNote(event.target.value)} />
        {error && <Notice tone="loi">{error}</Notice>}
      </Dialog>
    </FormSection>
  );
}

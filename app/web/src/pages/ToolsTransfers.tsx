// M31-12c (docs/64 mục 4.7 "Điều chuyển", 6.5; kiểm thử M31 số 15 phần công cụ; PL-79 — đề xuất, CHUA-DOI-CHIEU): thẻ Điều chuyển của trang
// Công cụ dụng cụ — phiếu hai bước: lập (nháp) → gửi (đồ sang "Đang chuyển", không cấp phát được) → nhận (đủ, hoặc nhận thiếu kèm cách xử lý
// phần thiếu: lập biên bản mất nháp hoặc ghi "trả về nơi gửi").
// - Mọi quy tắc (vị trí, quyền, không gửi đồ hỏng/mất, số nhận không vượt số gửi) do máy chủ M31-10 quyết; trang hiển thị điều máy chủ trả và lỗi
//   nguyên văn. Không có phép tính tiền ở đây.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, DataTable, DateInput, Dialog, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatQuantity } from '../format';
import { vnToday } from '../safety/model';
import {
  itemQuery, receiveBody, receiveProblems, receiveShortage, receivedOf, SHORTAGE_ACTION_LABELS, TRANSFER_STATUS_LABELS, transferBody, transferProblems,
  type ToolItemRow, type ToolTypeRow, type TransferDraft, type TransferDraftLine, type TransferRow,
} from '../tools/model';
import { CodeScanner } from './ToolsPage';

type Can = (permission: string) => boolean;
interface Place { id: string; ma: string; ten: string; projectId?: string | null }

function TransferStatus({ value }: { value: string }) {
  const tone = value === 'DA_NHAN' ? 'dat' : value === 'HUY' ? 'nhap' : value === 'NHAN_THIEU' ? 'loi' : value === 'DANG_CHUYEN' ? 'cho' : 'nhap';
  return <StatusBadge tone={tone}>{TRANSFER_STATUS_LABELS[value] ?? value}</StatusBadge>;
}

/** Tên kho, dự án để hiện nơi gửi và nơi nhận; không tải được thì chỉ hiện loại nơi. */
function usePlaces() {
  return useLoad(async () => {
    const [warehouses, projects] = await Promise.all([
      api.get<Place[]>('/kho').catch(() => [] as Place[]),
      api.get<{ id: string; code: string; name: string }[]>('/du-an').catch(() => []),
    ]);
    return {
      warehouses,
      projects: projects.map((p) => ({ id: p.id, ma: p.code, ten: p.name })),
    };
  }, []);
}

export function TransfersTab({ projectId, can }: { projectId: string; can: Can }) {
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const places = usePlaces();
  const query = new URLSearchParams({ projectId, ...(status ? { trangThai: status } : {}) }).toString();
  const list = useLoad(() => api.get<TransferRow[]>(`/cong-cu/dieu-chuyen?${query}`), [query]);
  const canIssue = can('CONG_CU_CAP_PHAT');
  const placeName = (kind: string, khoId: string | null, duAnId: string | null) => {
    if (kind === 'KHO') {
      const w = places.data?.warehouses.find((x) => x.id === khoId);
      return w ? `Kho ${w.ma}` : 'Kho';
    }
    if (duAnId === projectId) return 'Dự án này';
    const p = places.data?.projects.find((x) => x.id === duAnId);
    return p ? `Dự án ${p.ma}` : 'Dự án';
  };
  const columns: Column<TransferRow>[] = [
    { key: 'so', header: 'Số phiếu', render: (r) => <a href="#dieu-chuyen" onClick={(e) => { e.preventDefault(); setOpen(r.id); }}>{r.so}</a> },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'tu', header: 'Từ', render: (r) => placeName(r.tuViTri, r.tuKhoId, r.tuDuAnId) },
    { key: 'den', header: 'Đến', render: (r) => placeName(r.denViTri, r.denKhoId, r.denDuAnId) },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <TransferStatus value={r.trangThai} /> },
  ];
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(TRANSFER_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        {canIssue && <Button onClick={() => setCreating(true)}>Lập phiếu điều chuyển</Button>}
      </div>
      <Card title="Phiếu điều chuyển (gửi rồi nhận)">
        <Status state={list}>
          {(rows) => <DataTable caption="Phiếu điều chuyển công cụ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có phiếu điều chuyển nào.' }} />}
        </Status>
      </Card>
      {creating && <TransferForm projectId={projectId} places={places.data} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      {open && <TransferDetail id={open} canIssue={canIssue} onClose={() => setOpen(null)} onChanged={() => list.reload()} />}
    </>
  );
}

let transferLineSeq = 0;

function TransferForm({ projectId, places, onClose, onSaved }: { projectId: string; places: { warehouses: Place[]; projects: Place[] } | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<TransferDraft>({ den: '', ngay: vnToday(), ghiChu: '', dong: [] });
  const [error, setError] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problems = transferProblems(d, `DU_AN:${projectId}`);

  const add = async (code: string) => {
    setLookupError(null);
    try {
      const rows = await api.get<ToolItemRow[]>(`/cong-cu/cai?${itemQuery(projectId, { tim: code })}`);
      const hit = rows.find((r) => r.ma.toUpperCase() === code || (r.maQr ?? '').toUpperCase() === code);
      if (hit) {
        if (d.dong.some((l) => l.caiId === hit.id)) return setLookupError(`Công cụ ${hit.ma} đã có trong phiếu.`);
        const line: TransferDraftLine = { key: `t${++transferLineSeq}`, caiId: hit.id, loaiId: hit.loaiId, ma: hit.ma, ten: hit.tenLoai ?? hit.ma, theoDoi: 'THEO_CAI', soLuong: '1' };
        return setD((x) => ({ ...x, dong: [...x.dong, line] }));
      }
      const types = await api.get<ToolTypeRow[]>(`/cong-cu/loai?tim=${encodeURIComponent(code)}`);
      const type = types.find((t) => t.ma.toUpperCase() === code && t.theoDoi === 'THEO_LO');
      if (!type) return setLookupError(`Không tìm thấy công cụ hoặc loại theo lô có mã ${code} trong dự án.`);
      if (d.dong.some((l) => l.caiId === null && l.loaiId === type.id)) return setLookupError(`Loại ${type.ma} đã có trong phiếu.`);
      const line: TransferDraftLine = { key: `t${++transferLineSeq}`, caiId: null, loaiId: type.id, ma: type.ma, ten: type.ten, theoDoi: 'THEO_LO', soLuong: '1' };
      setD((x) => ({ ...x, dong: [...x.dong, line] }));
    } catch (e) {
      setLookupError(errorText(e));
    }
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post('/cong-cu/dieu-chuyen', transferBody({ projectId }, d));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const otherProjects = (places?.projects ?? []).filter((p) => p.id !== projectId);
  return (
    <Dialog open title="Lập phiếu điều chuyển" onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button disabled={busy || problems.length > 0} onClick={() => void save()}>Lưu phiếu nháp</Button></>}>
      <p className="ui-chu-phu">Nơi gửi: dự án đang chọn. Phiếu nháp chưa đổi gì; chỉ khi bấm "Xác nhận gửi" đồ mới chuyển sang "Đang chuyển".</p>
      <SelectInput label="Nơi nhận" value={d.den} onChange={(e) => setD({ ...d, den: e.target.value })}>
        <option value="">Chọn nơi nhận</option>
        {(places?.warehouses ?? []).length > 0 && (
          <optgroup label="Kho">
            {(places?.warehouses ?? []).map((w) => <option key={w.id} value={`KHO:${w.id}`}>{w.ma} — {w.ten}</option>)}
          </optgroup>
        )}
        {otherProjects.length > 0 && (
          <optgroup label="Dự án khác">
            {otherProjects.map((p) => <option key={p.id} value={`DU_AN:${p.id}`}>{p.ma} — {p.ten}</option>)}
          </optgroup>
        )}
      </SelectInput>
      <DateInput label="Ngày điều chuyển" value={d.ngay} onChange={(e) => setD({ ...d, ngay: e.target.value })} />
      <CodeScanner label="Quét tem công cụ" onCode={add} />
      {lookupError && <Notice tone="loi">{lookupError}</Notice>}
      <ul className="ui-at-danh-sach" aria-label="Công cụ trong phiếu điều chuyển">
        {d.dong.map((l) => (
          <li key={l.key}>
            {l.ma} — {l.ten}
            {l.theoDoi === 'THEO_LO' && (
              <TextInput label={`Số lượng ${l.ma}`} value={l.soLuong} onChange={(e) => setD({ ...d, dong: d.dong.map((x) => (x.key === l.key ? { ...x, soLuong: e.target.value } : x)) })} />
            )}
            <Button small variant="phu" onClick={() => setD({ ...d, dong: d.dong.filter((x) => x.key !== l.key) })}>{`Bỏ ${l.ma}`}</Button>
          </li>
        ))}
      </ul>
      <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => setD({ ...d, ghiChu: e.target.value })} />
      {problems.length > 0 && <ul className="ui-chu-loi" aria-label="Còn thiếu">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function TransferDetail({ id, canIssue, onClose, onChanged }: { id: string; canIssue: boolean; onClose: () => void; onChanged: () => void }) {
  const transfer = useLoad(() => api.get<TransferRow>(`/cong-cu/dieu-chuyen/${id}`), [id]);
  const [receiving, setReceiving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const done = () => { transfer.reload(); onChanged(); };
  return (
    <Dialog open title="Phiếu điều chuyển công cụ" onClose={onClose} footer={<Button variant="phu" onClick={onClose}>Đóng</Button>}>
      <Status state={transfer}>
        {(t) => (
          <>
            <p><strong>{t.so}</strong> — ngày {formatDate(t.ngay)} <TransferStatus value={t.trangThai} /></p>
            {t.ghiChu && <p className="ui-chu-phu">{t.ghiChu}</p>}
            {t.lyDoHuy && <Notice tone="cho">Lý do hủy: {t.lyDoHuy}</Notice>}
            {t.xuLyThieu && <Notice tone="cho">Phần thiếu: {SHORTAGE_ACTION_LABELS[t.xuLyThieu] ?? t.xuLyThieu}</Notice>}
            {(t.bienBanMatNhap ?? []).length > 0 && <p>Biên bản mất nháp đã lập: {(t.bienBanMatNhap ?? []).map((b) => b.so).join(', ')}</p>}
            <ul className="ui-at-danh-sach" aria-label="Các dòng của phiếu điều chuyển">
              {(t.dong ?? []).map((l) => (
                <li key={l.id}>
                  {l.maCai ? `${l.maCai} — ` : ''}{l.tenLoai ?? l.maLoai}: gửi {formatQuantity(l.soLuongGui)} {l.donVi ?? ''}
                  {l.soLuongNhan !== null && <>, nhận {formatQuantity(l.soLuongNhan)}</>}
                  {l.soLuongThieu !== null && Number(l.soLuongThieu) > 0 && <> <StatusBadge tone="loi">{`thiếu ${formatQuantity(l.soLuongThieu)}`}</StatusBadge></>}
                </li>
              ))}
            </ul>
            <div className="ui-thanh">
              {canIssue && t.trangThai === 'NHAP' && <ActionButton action={() => api.post(`/cong-cu/dieu-chuyen/${t.id}/gui`)} onDone={done}>Xác nhận gửi</ActionButton>}
              {canIssue && t.trangThai === 'DANG_CHUYEN' && <Button onClick={() => setReceiving(true)}>Xác nhận nhận</Button>}
              {canIssue && (t.trangThai === 'NHAP' || t.trangThai === 'DANG_CHUYEN') && <Button variant="nguy-hiem" onClick={() => setCancelling(true)}>Hủy phiếu</Button>}
            </div>
            {cancelling && (
              <div>
                <TextArea label="Lý do hủy phiếu điều chuyển" value={reason} onChange={(e) => setReason(e.target.value)} />
                <ActionButton variant="nguy-hiem" action={() => api.post(`/cong-cu/dieu-chuyen/${t.id}/huy`, { lyDo: reason })} onDone={() => { setCancelling(false); setReason(''); done(); }}>Xác nhận hủy</ActionButton>
              </div>
            )}
            {receiving && <ReceiveForm transfer={t} onClose={() => setReceiving(false)} onReceived={() => { setReceiving(false); done(); }} />}
          </>
        )}
      </Status>
    </Dialog>
  );
}

function ReceiveForm({ transfer, onClose, onReceived }: { transfer: TransferRow; onClose: () => void; onReceived: () => void }) {
  const lines = transfer.dong ?? [];
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [action, setAction] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shortage = receiveShortage(lines, edits);
  const problems = receiveProblems(lines, edits, action);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cong-cu/dieu-chuyen/${transfer.id}/nhan`, receiveBody(lines, edits, action, note));
      onReceived();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title={`Nhận phiếu ${transfer.so}`} onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button disabled={busy || problems.length > 0} onClick={() => void submit()}>Xác nhận đã nhận</Button></>}>
      <p className="ui-chu-phu">Mặc định nhận đủ số đã gửi. Nhận ít hơn thì sửa số nhận của dòng đó; phần thiếu phải chọn cách xử lý.</p>
      {lines.map((l) => (
        <TextInput
          key={l.id}
          label={`Số nhận ${l.maCai ?? l.maLoai ?? ''} (gửi ${formatQuantity(l.soLuongGui)})`}
          value={receivedOf(l, edits)}
          onChange={(e) => setEdits({ ...edits, [l.id]: e.target.value })}
        />
      ))}
      {shortage > 0 && (
        <>
          <Notice tone="cho" passive>Có {shortage} dòng nhận thiếu.</Notice>
          <SelectInput label="Cách xử lý phần thiếu" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Chọn cách xử lý</option>
            {Object.entries(SHORTAGE_ACTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectInput>
        </>
      )}
      <TextArea label="Ghi chú khi nhận" value={note} onChange={(e) => setNote(e.target.value)} />
      {problems.length > 0 && <ul className="ui-chu-loi" aria-label="Còn thiếu">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

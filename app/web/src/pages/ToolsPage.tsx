// M31-12 (docs/64 mục 6.5; kiểm thử M31 số 15 phần công cụ; PL-79 — đề xuất, CHUA-DOI-CHIEU): trang Công cụ dụng cụ của dự án —
// thẻ Đang ở đâu (bảng cái, bảng lô, nhãn "chưa đủ điều kiện đo"), Phiếu (cấp phát, thu hồi: danh sách, lập bằng quét tem QR hoặc gõ mã,
// gửi ký, xác nhận trên ứng dụng, hủy), Kiểm kê (danh sách), Biên bản hỏng – mất (danh sách), Hiệu chuẩn (quá hạn, sắp đến hạn, ghi lần mới),
// Danh mục (loại công cụ, in tem QR nhiều tem trên một trang A4) và Giá trị (chỉ người có CONG_CU_XEM_GIA).
// - Mọi quy tắc (một vị trí, không cấp đồ hỏng/mất/đang chuyển, quyền, che giá) do máy chủ M31-10, M31-11 quyết; trang hiển thị điều máy chủ
//   trả và lỗi nguyên văn. Giá trị null được hiển thị "Không có quyền xem giá"; không có phép tính tiền ở giao diện.
// - Quét tem dùng BarcodeDetector của trình duyệt khi có; không có thì ô gõ mã — không thêm thư viện quét.
// - Việc còn lại (M31-12b): ký vẽ trên màn hình, chụp phiếu giấy, kiểm kê bằng quét, khối "Công cụ đang giữ" ở công nhân – tổ đội – nhân viên,
//   Quản trị → Công cụ dụng cụ, điều chuyển giữa kho – dự án.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import {
  Button, ButtonLink, Card, DataTable, DateInput, Dialog, EmptyState, Kpi, KpiRow, Notice, PageHeader, QrCode, SelectInput, StatusBadge, Tabs, TextArea, TextInput,
  type Column,
} from '../components/ui';
import { formatDate, formatMoney, formatQuantity } from '../format';
import { href } from '../router';
import { vnToday } from '../safety/model';
import {
  CALIBRATION_STATE_TONES, calibrationQueue, COMPENSATION_NOTE, CONDITION_LABELS, INCIDENT_KIND_LABELS, INCIDENT_STATUS_LABELS, isToolTab, itemQuery, locationText,
  LOCATION_LABELS, SIGN_METHOD_LABELS, SLIP_KIND_LABELS, SLIP_STATUS_LABELS, slipBody, slipProblems, stampPages, stampValue, STOCKTAKE_STATUS_LABELS, TOOL_TAB_LABELS, TOOL_TABS,
  toolCodeFromScan, TRACKING_LABELS, VALUE_NOTE, valueText,
  type IncidentRow, type MyTools, type SlipDraft, type SlipDraftLine, type SlipRow, type StocktakeRow, type ToolItemRow, type ToolLotRow, type ToolTab, type ToolTypeRow, type ValueView,
} from '../tools/model';

type Can = (permission: string) => boolean;

export function ToolsPage({ projectId, tab }: { projectId: string; tab: ToolTab }) {
  const me = useLoad(() => api.get<Me & { id?: string }>('/toi'), []);
  const active = isToolTab(tab) ? tab : 'dang-o-dau';
  const can: Can = (p) => (me.data ? canDo(me.data, p, projectId) : false);
  return (
    <section>
      <PageHeader title="Công cụ dụng cụ" actions={<ButtonLink variant="phu" href={href('cong-cu/cua-toi')}>Đồ tôi đang giữ</ButtonLink>} />
      <Tabs label="Các phần của Công cụ dụng cụ" active={active} items={TOOL_TABS.filter((t) => t !== 'gia-tri' || can('CONG_CU_XEM_GIA')).map((t) => ({ id: t, label: TOOL_TAB_LABELS[t], href: href(`du-an/${projectId}/cong-cu/${t}`) }))} />
      {active === 'dang-o-dau' && <WhereTab projectId={projectId} />}
      {active === 'phieu' && <SlipsTab projectId={projectId} can={can} meId={me.data?.id} />}
      {active === 'kiem-ke' && <StocktakesTab projectId={projectId} />}
      {active === 'bien-ban' && <IncidentsTab projectId={projectId} />}
      {active === 'hieu-chuan' && <CalibrationTab projectId={projectId} can={can} />}
      {active === 'danh-muc' && <CatalogTab projectId={projectId} />}
      {active === 'gia-tri' && <ValueTab projectId={projectId} />}
    </section>
  );
}

function ConditionBadge({ value }: { value: string }) {
  const tone = value === 'TOT' ? 'dat' : value === 'THANH_LY' ? 'nhap' : value === 'HONG' || value === 'MAT' ? 'loi' : 'cho';
  return <StatusBadge tone={tone}>{CONDITION_LABELS[value] ?? value}</StatusBadge>;
}

/** Tên tổ đội, công nhân để hiện vị trí; người xem không có quyền danh mục thì bỏ qua (chỉ hiện nhãn loại vị trí). */
function useNames() {
  return useLoad(async () => {
    const [crews, workers] = await Promise.all([
      api.get<{ id: string; ma: string; ten: string }[]>('/to-doi').catch(() => []),
      api.get<{ id: string; ma: string; hoTen: string }[]>('/cong-nhan').catch(() => []),
    ]);
    return {
      toDoi: new Map(crews.map((c) => [c.id, `${c.ma} — ${c.ten}`])),
      congNhan: new Map(workers.map((w) => [w.id, `${w.ma} — ${w.hoTen}`])),
    };
  }, []);
}

// ------------------------------------------------------------ Đang ở đâu

function WhereTab({ projectId }: { projectId: string }) {
  const [f, setF] = useState({ loaiId: '', viTri: '', tinhTrang: '', tim: '' });
  const types = useLoad(() => api.get<ToolTypeRow[]>('/cong-cu/loai'), []);
  const names = useNames();
  const query = itemQuery(projectId, f);
  const items = useLoad(() => api.get<ToolItemRow[]>(`/cong-cu/cai?${query}`), [query]);
  const lots = useLoad(() => api.get<ToolLotRow[]>(`/cong-cu/lo?${new URLSearchParams({ projectId, ...(f.loaiId ? { loaiId: f.loaiId } : {}), ...(f.viTri ? { viTri: f.viTri } : {}) }).toString()}`), [projectId, f.loaiId, f.viTri]);
  const where = (r: { viTri: string; nguoiGiuId: string | null; congNhanId: string | null; toDoiId: string | null }) => locationText(r, { congNhan: names.data?.congNhan, toDoi: names.data?.toDoi });
  const itemColumns: Column<ToolItemRow>[] = [
    { key: 'ma', header: 'Mã cái', render: (r) => <strong>{r.ma}</strong> },
    { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
    { key: 'seri', header: 'Số seri', render: (r) => r.soSeri ?? '—' },
    { key: 'vi-tri', header: 'Đang ở', wide: true, render: (r) => where(r) },
    { key: 'tinh-trang', header: 'Tình trạng', render: (r) => <ConditionBadge value={r.tinhTrang} /> },
    {
      key: 'hieu-chuan', header: 'Hiệu chuẩn',
      render: (r) => (r.hieuChuan && r.hieuChuan.trangThai !== 'KHONG_CAN' ? (
        <>
          <StatusBadge tone={CALIBRATION_STATE_TONES[r.hieuChuan.trangThai] ?? 'nhap'}>{r.hieuChuan.nhan}</StatusBadge>
          {r.hieuChuan.chuaDuDieuKienDo && <StatusBadge tone="cho">chưa đủ điều kiện đo</StatusBadge>}
        </>
      ) : '—'),
    },
  ];
  const lotColumns: Column<ToolLotRow>[] = [
    { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
    { key: 'vi-tri', header: 'Đang ở', wide: true, render: (r) => where(r) },
    { key: 'so-luong', header: 'Dùng được', numeric: true, render: (r) => `${formatQuantity(r.soLuong)} ${r.donVi ?? ''}`.trim() },
    { key: 'hong', header: 'Hỏng chờ xử lý', numeric: true, render: (r) => formatQuantity(r.soLuongHongChoXuLy) },
  ];
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Loại công cụ" value={f.loaiId} onChange={(e) => setF({ ...f, loaiId: e.target.value })}>
          <option value="">Tất cả loại</option>
          {(types.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>)}
        </SelectInput>
        <SelectInput label="Vị trí" value={f.viTri} onChange={(e) => setF({ ...f, viTri: e.target.value })}>
          <option value="">Mọi vị trí</option>
          {Object.entries(LOCATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <SelectInput label="Tình trạng" value={f.tinhTrang} onChange={(e) => setF({ ...f, tinhTrang: e.target.value })}>
          <option value="">Mọi tình trạng</option>
          {Object.entries(CONDITION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <TextInput label="Tìm theo mã, số seri" value={f.tim} onChange={(e) => setF({ ...f, tim: e.target.value })} />
      </div>
      <Card title="Công cụ theo từng cái">
        <Status state={items}>
          {(rows) => <DataTable caption="Công cụ theo từng cái" columns={itemColumns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Chưa có công cụ nào khớp bộ lọc." }} />}
        </Status>
      </Card>
      <Card title="Công cụ theo lô (chỉ theo số lượng)">
        <Status state={lots}>
          {(rows) => <DataTable caption="Công cụ theo lô" columns={lotColumns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Chưa có lô nào." }} />}
        </Status>
      </Card>
    </>
  );
}

// ------------------------------------------------------------ Quét tem hoặc gõ mã

interface DetectorLike { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (options: { formats: string[] }) => DetectorLike;
function detectorCtor(): DetectorCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return typeof ctor === 'function' ? ctor : null;
}

/** Quét tem QR bằng máy ảnh (BarcodeDetector) hoặc gõ mã in dưới tem; trả mã đã chuẩn hóa cho nơi gọi tra. */
export function CodeScanner({ onCode, label = 'Quét tem công cụ' }: { onCode: (code: string) => void | Promise<void>; label?: string }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);

  const submit = async (raw: string) => {
    const code = toolCodeFromScan(raw);
    if (!code) return setError('Mã trên tem không đúng dạng.');
    setError(null);
    await onCode(code);
    setText('');
  };
  const start = async () => {
    const Ctor = detectorCtor();
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) return setError('Máy này không đọc được mã QR bằng máy ảnh. Gõ mã in dưới tem.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const detector = new Ctor({ formats: ['qr_code'] });
      let active = true;
      stop.current = () => {
        active = false;
        stream.getTracks().forEach((t) => t.stop());
        setScanning(false);
      };
      setScanning(true);
      if (video.current) {
        video.current.srcObject = stream;
        await video.current.play().catch(() => undefined);
      }
      const tick = async () => {
        if (!active || !video.current) return;
        const found = await detector.detect(video.current).catch(() => []);
        if (found[0]?.rawValue) {
          stop.current();
          await submit(found[0].rawValue);
          return;
        }
        window.setTimeout(() => void tick(), 300);
      };
      void tick();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="cc-quet">
      <div className="ui-thanh">
        <Button variant="phu" onClick={() => void (scanning ? stop.current() : start())}>{scanning ? 'Dừng quét' : label}</Button>
      </div>
      <video ref={video} className={scanning ? 'ui-at-video' : 'ui-an'} muted playsInline aria-label="Máy ảnh quét tem công cụ" />
      <TextInput label="Hoặc gõ mã tem" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(text); } }} />
      <Button small variant="phu" onClick={() => void submit(text)}>Thêm</Button>
      {error && <Notice tone="loi">{error}</Notice>}
    </div>
  );
}

// ------------------------------------------------------------ Phiếu

function SlipStatus({ value }: { value: string }) {
  const tone = value === 'HOAN_TAT' ? 'dat' : value === 'HUY' ? 'nhap' : value === 'CHO_KY_NHAN' ? 'cho' : 'nhap';
  return <StatusBadge tone={tone}>{SLIP_STATUS_LABELS[value] ?? value}</StatusBadge>;
}

function SlipsTab({ projectId, can, meId }: { projectId: string; can: Can; meId: string | undefined }) {
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const query = new URLSearchParams({ projectId, ...(kind ? { loai: kind } : {}), ...(status ? { trangThai: status } : {}) }).toString();
  const list = useLoad(() => api.get<SlipRow[]>(`/cong-cu/phieu?${query}`), [query]);
  const canIssue = can('CONG_CU_CAP_PHAT');
  const columns: Column<SlipRow>[] = [
    { key: 'so', header: 'Số phiếu', render: (r) => <a href={href(`du-an/${projectId}/cong-cu/phieu`)} onClick={(e) => { e.preventDefault(); setOpen(r.id); }}>{r.so}</a> },
    { key: 'loai', header: 'Loại', render: (r) => SLIP_KIND_LABELS[r.loai] ?? r.loai },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'nguoi-nhan', header: 'Người nhận', render: (r) => (r.loaiNguoiNhan === 'TO_DOI' ? 'Tổ đội' : r.loaiNguoiNhan === 'CONG_NHAN' ? 'Công nhân' : r.nguoiNhanId === meId ? 'Tôi' : 'Người dùng') },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <><SlipStatus value={r.trangThai} />{r.quaHanKyNhan && <StatusBadge tone="loi">quá hạn ký nhận</StatusBadge>}</> },
  ];
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Loại phiếu" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Cấp phát và thu hồi</option>
          {Object.entries(SLIP_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          {Object.entries(SLIP_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        {canIssue && <Button onClick={() => setCreating(true)}>Lập phiếu</Button>}
      </div>
      <Card title="Phiếu cấp phát, thu hồi">
        <Status state={list}>
          {(rows) => <DataTable caption="Phiếu công cụ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Chưa có phiếu nào." }} />}
        </Status>
      </Card>
      {creating && <SlipForm projectId={projectId} meId={meId} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); list.reload(); }} />}
      {open && <SlipDetail id={open} canIssue={canIssue} onClose={() => setOpen(null)} onChanged={() => list.reload()} />}
    </>
  );
}

function SlipDetail({ id, canIssue, onClose, onChanged, mine = false }: { id: string; canIssue: boolean; onClose: () => void; onChanged: () => void; mine?: boolean }) {
  const slip = useLoad(() => api.get<SlipRow>(`/cong-cu/phieu/${id}`), [id]);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const done = () => { slip.reload(); onChanged(); };
  return (
    <Dialog open title="Phiếu công cụ" onClose={onClose} footer={<Button variant="phu" onClick={onClose}>Đóng</Button>}>
      <Status state={slip}>
        {(s) => (
          <>
            <p><strong>{s.so}</strong> — {SLIP_KIND_LABELS[s.loai]} ngày {formatDate(s.ngay)} <SlipStatus value={s.trangThai} /></p>
            {s.phuongThucKy && <p className="ui-chu-phu">Cách ký nhận: {SIGN_METHOD_LABELS[s.phuongThucKy] ?? s.phuongThucKy}</p>}
            {s.lyDoHuy && <Notice tone="cho">Lý do hủy: {s.lyDoHuy}</Notice>}
            <ul className="ui-at-danh-sach" aria-label="Các dòng của phiếu">
              {(s.dong ?? []).map((l) => (
                <li key={l.id}>
                  {l.maCai ? `${l.maCai} — ` : ''}{l.tenLoai ?? l.maLoai}: {formatQuantity(l.soLuong)} {l.donVi ?? ''}
                  {l.tinhTrang && <> <ConditionBadge value={l.tinhTrang} /></>}
                </li>
              ))}
            </ul>
            <div className="ui-thanh">
              {canIssue && s.loai === 'CAP_PHAT' && s.trangThai === 'NHAP' && <ActionButton action={() => api.post(`/cong-cu/phieu/${s.id}/gui-ky`)} onDone={done}>Gửi ký nhận</ActionButton>}
              {s.loai === 'CAP_PHAT' && s.trangThai === 'CHO_KY_NHAN' && (mine || canIssue) && (
                <ActionButton action={() => api.post(`/cong-cu/phieu/${s.id}/ky-nhan`, { phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG' })} onDone={done}>
                  {mine ? 'Tôi xác nhận đã nhận' : 'Xác nhận trên ứng dụng'}
                </ActionButton>
              )}
              {canIssue && s.loai === 'THU_HOI' && (s.trangThai === 'NHAP' || s.trangThai === 'CHO_KY_NHAN') && (
                <ActionButton action={() => api.post(`/cong-cu/phieu/${s.id}/ky-nhan`, { phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG' })} onDone={done}>Xác nhận đã thu hồi</ActionButton>
              )}
              {canIssue && (s.trangThai === 'NHAP' || s.trangThai === 'CHO_KY_NHAN') && <Button variant="nguy-hiem" onClick={() => setCancelling(true)}>Hủy phiếu</Button>}
            </div>
            {cancelling && (
              <div>
                <TextArea label="Lý do hủy phiếu" value={reason} onChange={(e) => setReason(e.target.value)} />
                <ActionButton variant="nguy-hiem" action={() => api.post(`/cong-cu/phieu/${s.id}/huy`, { lyDo: reason })} onDone={() => { setCancelling(false); setReason(''); done(); }}>Xác nhận hủy</ActionButton>
              </div>
            )}
          </>
        )}
      </Status>
    </Dialog>
  );
}

let lineSeq = 0;

function SlipForm({ projectId, meId, onClose, onSaved }: { projectId: string; meId: string | undefined; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<SlipDraft>({ loai: 'CAP_PHAT', nguoiNhan: 'CONG_NHAN', nguoiNhanId: '', daiDienToDoiId: '', ngay: vnToday(), ghiChu: '', dong: [] });
  const [error, setError] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const people = useLoad(async () => {
    const [crews, workers] = await Promise.all([
      api.get<{ id: string; ma: string; ten: string; toTruongId: string | null }[]>('/to-doi').catch(() => []),
      api.get<{ id: string; ma: string; hoTen: string }[]>('/cong-nhan').catch(() => []),
    ]);
    return { crews, workers };
  }, []);
  const options = useMemo(() => {
    if (d.nguoiNhan === 'TO_DOI') return (people.data?.crews ?? []).map((c) => ({ id: c.id, ten: `${c.ma} — ${c.ten}` }));
    if (d.nguoiNhan === 'CONG_NHAN') return (people.data?.workers ?? []).map((w) => ({ id: w.id, ten: `${w.ma} — ${w.hoTen}` }));
    return meId ? [{ id: meId, ten: 'Tôi (tài khoản đang đăng nhập)' }] : [];
  }, [d.nguoiNhan, people.data, meId]);
  const problems = slipProblems(d);

  const add = async (code: string) => {
    setLookupError(null);
    try {
      const rows = await api.get<ToolItemRow[]>(`/cong-cu/cai?${itemQuery(projectId, { tim: code })}`);
      const hit = rows.find((r) => r.ma.toUpperCase() === code || (r.maQr ?? '').toUpperCase() === code);
      if (hit) {
        if (d.dong.some((l) => l.caiId === hit.id)) return setLookupError(`Công cụ ${hit.ma} đã có trong phiếu.`);
        const line: SlipDraftLine = { key: `l${++lineSeq}`, caiId: hit.id, loaiId: hit.loaiId, ma: hit.ma, ten: hit.tenLoai ?? hit.ma, theoDoi: 'THEO_CAI', soLuong: '1', tinhTrang: 'TOT' };
        return setD((x) => ({ ...x, dong: [...x.dong, line] }));
      }
      const types = await api.get<ToolTypeRow[]>(`/cong-cu/loai?tim=${encodeURIComponent(code)}`);
      const type = types.find((t) => t.ma.toUpperCase() === code && t.theoDoi === 'THEO_LO');
      if (!type) return setLookupError(`Không tìm thấy công cụ hoặc loại theo lô có mã ${code} trong dự án.`);
      const line: SlipDraftLine = { key: `l${++lineSeq}`, caiId: null, loaiId: type.id, ma: type.ma, ten: type.ten, theoDoi: 'THEO_LO', soLuong: '1', tinhTrang: 'TOT' };
      setD((x) => ({ ...x, dong: [...x.dong, line] }));
    } catch (e) {
      setLookupError(errorText(e));
    }
  };
  const patchLine = (key: string, patch: Partial<SlipDraftLine>) => setD((x) => ({ ...x, dong: x.dong.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const crew = d.nguoiNhan === 'TO_DOI' ? people.data?.crews.find((c) => c.id === d.nguoiNhanId) : undefined;
      await api.post('/cong-cu/phieu', slipBody(projectId, { ...d, daiDienToDoiId: d.daiDienToDoiId || crew?.toTruongId || '' }));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title="Lập phiếu cấp phát, thu hồi" onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button disabled={busy || problems.length > 0} onClick={() => void save()}>Lưu phiếu nháp</Button></>}>
      <SelectInput label="Loại phiếu" value={d.loai} onChange={(e) => setD({ ...d, loai: e.target.value as SlipDraft['loai'] })}>
        {Object.entries(SLIP_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </SelectInput>
      <SelectInput label={d.loai === 'CAP_PHAT' ? 'Giao cho' : 'Thu hồi từ'} value={d.nguoiNhan} onChange={(e) => setD({ ...d, nguoiNhan: e.target.value as SlipDraft['nguoiNhan'], nguoiNhanId: '' })}>
        <option value="CONG_NHAN">Công nhân</option>
        <option value="TO_DOI">Tổ đội</option>
        <option value="NGUOI_DUNG">Tôi (nhân viên)</option>
      </SelectInput>
      <SelectInput label={d.loai === 'CAP_PHAT' ? 'Người nhận' : 'Người trả'} value={d.nguoiNhanId} onChange={(e) => setD({ ...d, nguoiNhanId: e.target.value })}>
        <option value="">Chọn…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.ten}</option>)}
      </SelectInput>
      <DateInput label="Ngày" value={d.ngay} onChange={(e) => setD({ ...d, ngay: e.target.value })} />
      <CodeScanner onCode={add} />
      {lookupError && <Notice tone="loi">{lookupError}</Notice>}
      <ul className="ui-at-danh-sach" aria-label="Công cụ trên phiếu">
        {d.dong.map((l) => (
          <li key={l.key}>
            <strong>{l.ma}</strong> — {l.ten}{' '}
            {l.theoDoi === 'THEO_LO' && <TextInput label={`Số lượng ${l.ma}`} value={l.soLuong} onChange={(e) => patchLine(l.key, { soLuong: e.target.value })} />}
            {d.loai === 'THU_HOI' && (
              <SelectInput label={`Tình trạng khi trả ${l.ma}`} value={l.tinhTrang} onChange={(e) => patchLine(l.key, { tinhTrang: e.target.value as SlipDraftLine['tinhTrang'] })}>
                <option value="TOT">Tốt</option>
                <option value="CAN_SUA">Cần sửa</option>
                <option value="HONG">Hỏng</option>
              </SelectInput>
            )}
            <Button small variant="phu" onClick={() => setD((x) => ({ ...x, dong: x.dong.filter((y) => y.key !== l.key) }))}>Bỏ</Button>
          </li>
        ))}
      </ul>
      <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => setD({ ...d, ghiChu: e.target.value })} />
      <Notice tone="tin" passive>Lưu xong là phiếu nháp. Phiếu cấp phát phải gửi ký nhận; chỉ khi hoàn tất mới ghi vị trí mới của công cụ. Ký vẽ trên màn hình và chụp phiếu giấy làm ở việc M31-12b.</Notice>
      {problems.length > 0 && <ul className="ui-chu-loi" aria-label="Còn thiếu">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

// ------------------------------------------------------------ Kiểm kê, biên bản

function StocktakesTab({ projectId }: { projectId: string }) {
  const list = useLoad(() => api.get<StocktakeRow[]>(`/cong-cu/kiem-ke?projectId=${projectId}`), [projectId]);
  const columns: Column<StocktakeRow>[] = [
    { key: 'so', header: 'Số phiên', render: (r) => <strong>{r.so}</strong> },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <StatusBadge tone={r.trangThai === 'DA_DUYET' ? 'dat' : r.trangThai === 'CHO_DUYET' ? 'cho' : 'nhap'}>{STOCKTAKE_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
    { key: 'ghi-chu', header: 'Ghi chú', wide: true, render: (r) => r.lyDoHuy ?? r.ghiChu ?? '—' },
  ];
  return (
    <Card title="Phiên kiểm kê">
      <Notice tone="tin" passive>Danh sách các phiên kiểm kê của dự án. Đếm bằng quét tem trên điện thoại làm ở việc M31-12b; hiện lập và đếm qua máy chủ.</Notice>
      <Status state={list}>{(rows) => <DataTable caption="Phiên kiểm kê công cụ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Chưa có phiên kiểm kê nào." }} />}</Status>
    </Card>
  );
}

function IncidentsTab({ projectId }: { projectId: string }) {
  const list = useLoad(() => api.get<IncidentRow[]>(`/cong-cu/bien-ban?projectId=${projectId}`), [projectId]);
  const columns: Column<IncidentRow>[] = [
    { key: 'so', header: 'Số biên bản', render: (r) => <strong>{r.so}</strong> },
    { key: 'loai', header: 'Loại', render: (r) => <StatusBadge tone={r.loai === 'MAT' ? 'loi' : 'cho'}>{INCIDENT_KIND_LABELS[r.loai]}</StatusBadge> },
    { key: 'cong-cu', header: 'Công cụ', wide: true, render: (r) => `${r.maCai ? `${r.maCai} — ` : ''}${r.tenLoai ?? r.maLoai ?? ''}` },
    { key: 'so-luong', header: 'Số lượng', numeric: true, render: (r) => formatQuantity(r.soLuong) },
    { key: 'ngay', header: 'Ngày phát hiện', render: (r) => formatDate(r.ngayPhatHien) },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => INCIDENT_STATUS_LABELS[r.trangThai] ?? r.trangThai },
    { key: 'ghi-chu', header: 'Ghi chú', wide: true, render: (r) => r.ghiChuBoiThuong ?? r.moTa ?? '—' },
  ];
  return (
    <Card title="Biên bản hỏng – mất">
      <Notice tone="tin" passive>{COMPENSATION_NOTE}</Notice>
      <Status state={list}>{(rows) => <DataTable caption="Biên bản hỏng – mất" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Chưa có biên bản nào." }} />}</Status>
    </Card>
  );
}

// ------------------------------------------------------------ Hiệu chuẩn

function CalibrationTab({ projectId, can }: { projectId: string; can: Can }) {
  const items = useLoad(() => api.get<ToolItemRow[]>(`/cong-cu/cai?projectId=${projectId}`), [projectId]);
  const [target, setTarget] = useState<ToolItemRow | null>(null);
  const canCalibrate = can('CONG_CU_DANH_MUC');
  const columns: Column<ToolItemRow>[] = [
    { key: 'ma', header: 'Mã cái', render: (r) => <strong>{r.ma}</strong> },
    { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
    { key: 'trang-thai', header: 'Trạng thái', render: (r) => <StatusBadge tone={CALIBRATION_STATE_TONES[r.hieuChuan?.trangThai ?? ''] ?? 'nhap'}>{r.hieuChuan?.nhan}</StatusBadge> },
    { key: 'lan-cuoi', header: 'Lần gần nhất', render: (r) => formatDate(r.hieuChuan?.lanGanNhat) },
    { key: 'han', header: 'Hạn tiếp theo', render: (r) => formatDate(r.hieuChuan?.hanTiepTheo) },
    { key: 'ghi', header: '', render: (r) => (canCalibrate ? <Button small variant="phu" onClick={() => setTarget(r)}>Ghi hiệu chuẩn</Button> : null) },
  ];
  return (
    <Status state={items}>
      {(all) => {
        const rows = calibrationQueue(all);
        const overdue = rows.filter((r) => r.hieuChuan?.trangThai === 'QUA_HAN' || r.hieuChuan?.trangThai === 'CHUA_HIEU_CHUAN').length;
        const soon = rows.filter((r) => r.hieuChuan?.trangThai === 'SAP_DEN_HAN').length;
        return (
          <>
            <KpiRow>
              <Kpi label="Quá hạn hoặc chưa hiệu chuẩn" value={overdue} tone={overdue ? 'loi' : 'dat'} />
              <Kpi label="Sắp đến hạn" value={soon} tone={soon ? 'cho' : 'dat'} />
              <Kpi label="Cái cần theo dõi" value={rows.length} />
            </KpiRow>
            <Card title="Công cụ cần hiệu chuẩn, kiểm định">
              <DataTable caption="Hiệu chuẩn công cụ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Không có công cụ nào cần hiệu chuẩn." }} />
            </Card>
            {target && <CalibrationForm item={target} onClose={() => setTarget(null)} onSaved={() => { setTarget(null); items.reload(); }} />}
          </>
        );
      }}
    </Status>
  );
}

function CalibrationForm({ item, onClose, onSaved }: { item: ToolItemRow; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ ngay: vnToday(), donViThucHien: '', soGiayChungNhan: '', ketQua: 'DAT', hanTiepTheo: '', ghiChu: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cong-cu/cai/${item.id}/hieu-chuan`, {
        ngay: f.ngay, ketQua: f.ketQua, donViThucHien: f.donViThucHien.trim() || null, soGiayChungNhan: f.soGiayChungNhan.trim() || null,
        hanTiepTheo: f.hanTiepTheo || undefined, ghiChu: f.ghiChu.trim() || null,
      });
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title={`Ghi hiệu chuẩn — ${item.ma}`} onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button disabled={busy} onClick={() => void save()}>Lưu</Button></>}>
      <DateInput label="Ngày hiệu chuẩn" value={f.ngay} onChange={(e) => setF({ ...f, ngay: e.target.value })} />
      <SelectInput label="Kết quả" value={f.ketQua} onChange={(e) => setF({ ...f, ketQua: e.target.value })}>
        <option value="DAT">Đạt</option>
        <option value="KHONG_DAT">Không đạt</option>
      </SelectInput>
      <TextInput label="Đơn vị thực hiện" value={f.donViThucHien} onChange={(e) => setF({ ...f, donViThucHien: e.target.value })} />
      <TextInput label="Số giấy chứng nhận" value={f.soGiayChungNhan} onChange={(e) => setF({ ...f, soGiayChungNhan: e.target.value })} />
      <DateInput label="Hạn tiếp theo" hint="Để trống thì máy chủ tính theo chu kỳ của loại công cụ." value={f.hanTiepTheo} onChange={(e) => setF({ ...f, hanTiepTheo: e.target.value })} />
      <TextArea label="Ghi chú" value={f.ghiChu} onChange={(e) => setF({ ...f, ghiChu: e.target.value })} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

// ------------------------------------------------------------ Danh mục và in tem QR

function CatalogTab({ projectId }: { projectId: string }) {
  const types = useLoad(() => api.get<ToolTypeRow[]>('/cong-cu/loai?tatCa=1'), []);
  const items = useLoad(() => api.get<ToolItemRow[]>(`/cong-cu/cai?projectId=${projectId}`), [projectId]);
  const [picked, setPicked] = useState<string[]>([]);
  const [printing, setPrinting] = useState(false);
  const columns: Column<ToolTypeRow>[] = [
    { key: 'ma', header: 'Mã loại', render: (r) => <strong>{r.ma}</strong> },
    { key: 'ten', header: 'Tên', wide: true, render: (r) => r.ten },
    { key: 'nhom', header: 'Nhóm', render: (r) => r.nhom },
    { key: 'theo-doi', header: 'Theo dõi', render: (r) => TRACKING_LABELS[r.theoDoi] ?? r.theoDoi },
    { key: 'hieu-chuan', header: 'Hiệu chuẩn', render: (r) => (r.canHieuChuan ? `Cần${r.chuKyHieuChuanThang ? ` (${r.chuKyHieuChuanThang} tháng)` : ''}` : 'Không') },
    { key: 'dung', header: 'Đang dùng', render: (r) => (r.dangDung ? 'Có' : 'Không') },
  ];
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <>
      <Card title="Loại công cụ">
        <Status state={types}>{(rows) => <DataTable caption="Loại công cụ dụng cụ" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: "Chưa có loại công cụ nào." }} />}</Status>
      </Card>
      <Card title="In tem QR" actions={<Button disabled={!picked.length} onClick={() => setPrinting(true)}>{`In tem (${picked.length})`}</Button>}>
        <Status state={items}>
          {(rows) => (
            <>
              <div className="ui-thanh">
                <Button small variant="phu" onClick={() => setPicked(picked.length === rows.length ? [] : rows.map((r) => r.id))}>{picked.length === rows.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</Button>
              </div>
              {rows.length === 0 ? <EmptyState title="Dự án chưa có công cụ nào để in tem." /> : (
                <ul className="ui-at-danh-sach" aria-label="Chọn công cụ để in tem">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <label><input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Chọn ${r.ma} để in tem`} /> {r.ma} — {r.tenLoai}</label>
                    </li>
                  ))}
                </ul>
              )}
              {printing && <StampSheet items={rows.filter((r) => picked.includes(r.id))} onClose={() => setPrinting(false)} />}
            </>
          )}
        </Status>
      </Card>
    </>
  );
}

/** Trang in tem: nhiều tem trên một trang A4 (ba cột); tem chỉ mã hóa mã cái, không kèm tên người hay giá trị. */
export function StampSheet({ items, onClose }: { items: ToolItemRow[]; onClose: () => void }) {
  const pages = stampPages(items);
  return (
    <Dialog open title="In tem QR công cụ" onClose={onClose} footer={<><Button variant="phu" onClick={onClose}>Đóng</Button><Button onClick={() => window.print()}>In</Button></>}>
      <div className="cc-in" aria-label="Trang in tem">
        {pages.map((page, p) => (
          <div key={p} className="cc-trang" data-trang={p + 1}>
            {page.map((it) => (
              <figure key={it.id} className="cc-tem">
                <QrCode value={stampValue(it)} size={96} label={`Tem QR ${it.ma}`} />
                <figcaption><strong>{it.ma}</strong><br />{it.tenLoai}</figcaption>
              </figure>
            ))}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------ Giá trị

function ValueTab({ projectId }: { projectId: string }) {
  const value = useLoad(() => api.get<ValueView>(`/cong-cu/gia-tri?projectId=${projectId}`), [projectId]);
  return (
    <Status state={value}>
      {(v) => (
        <>
          <Notice tone="tin" passive>{VALUE_NOTE}</Notice>
          <KpiRow>
            <Kpi label="Tổng giá trị ghi nhận (đồng)" value={valueText(v.tongGiaTri, formatMoney)} note="chưa hạch toán" />
          </KpiRow>
          <Card title="Công cụ theo từng cái">
            <DataTable
              caption="Giá trị công cụ theo từng cái"
              rows={v.cai}
              rowKey={(r) => r.caiId}
              empty={{ title: "Chưa có công cụ nào." }}
              columns={[
                { key: 'ma', header: 'Mã cái', render: (r) => <strong>{r.maCai}</strong> },
                { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
                { key: 'thang', header: 'Số tháng phân bổ', numeric: true, render: (r) => r.soThangPhanBo ?? '—' },
                { key: 'gia-tri', header: 'Giá trị ghi nhận (đồng)', numeric: true, render: (r) => valueText(r.giaTriGhiNhan, formatMoney) },
              ]}
            />
          </Card>
          <Card title="Công cụ theo lô">
            <DataTable
              caption="Giá trị công cụ theo lô"
              rows={v.lo}
              rowKey={(r, i) => `${r.loaiId}-${i}`}
              empty={{ title: "Chưa có lô nào." }}
              columns={[
                { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
                { key: 'so-luong', header: 'Số lượng', numeric: true, render: (r) => `${formatQuantity(r.soLuong)} ${r.donVi ?? ''}`.trim() },
                { key: 'gia-tri', header: 'Giá trị (đồng)', numeric: true, render: (r) => valueText(r.giaTri, formatMoney) },
              ]}
            />
          </Card>
        </>
      )}
    </Status>
  );
}

// ------------------------------------------------------------ Đồ tôi đang giữ

export function MyToolsPage() {
  const mine = useLoad(() => api.get<MyTools>('/cong-cu/cua-toi'), []);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section>
      <PageHeader title="Đồ tôi đang giữ" />
      <Status state={mine}>
        {(m) => (
          <>
            <Card title="Phiếu chờ tôi ký nhận" tone={m.phieuChoKy.length ? 'cho' : undefined}>
              {m.phieuChoKy.length === 0 ? <EmptyState title="Không có phiếu nào chờ ký nhận." /> : (
                <ul className="ui-at-danh-sach" aria-label="Phiếu chờ ký nhận">
                  {m.phieuChoKy.map((s) => (
                    <li key={s.id}>
                      <strong>{s.so}</strong> — {SLIP_KIND_LABELS[s.loai]} ngày {formatDate(s.ngay)}{' '}
                      <Button small onClick={() => setOpen(s.id)}>Xem và xác nhận</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Công cụ tôi đang giữ">
              <DataTable
                caption="Công cụ tôi đang giữ"
                rows={m.cai}
                rowKey={(r) => r.id}
                empty={{ title: "Bạn chưa giữ công cụ nào theo từng cái." }}
                columns={[
                  { key: 'ma', header: 'Mã cái', render: (r) => <strong>{r.ma}</strong> },
                  { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
                  { key: 'tinh-trang', header: 'Tình trạng', render: (r) => <ConditionBadge value={r.tinhTrang} /> },
                  { key: 'hieu-chuan', header: 'Hiệu chuẩn', render: (r) => r.hieuChuan?.chuaDuDieuKienDo ? <StatusBadge tone="cho">chưa đủ điều kiện đo</StatusBadge> : '—' },
                ]}
              />
              {m.lo.length > 0 && (
                <DataTable
                  caption="Lô tôi đang giữ"
                  rows={m.lo}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: 'loai', header: 'Loại', wide: true, render: (r) => `${r.maLoai ?? ''} ${r.tenLoai ?? ''}`.trim() },
                    { key: 'so-luong', header: 'Số lượng', numeric: true, render: (r) => `${formatQuantity(r.soLuong)} ${r.donVi ?? ''}`.trim() },
                  ]}
                />
              )}
            </Card>
            <Card title="Phiếu tôi đã ký">
              {m.phieuDaKy.length === 0 ? <EmptyState title="Chưa có phiếu nào đã ký." /> : (
                <ul className="ui-at-danh-sach" aria-label="Phiếu đã ký">
                  {m.phieuDaKy.map((s) => <li key={s.id}><strong>{s.so}</strong> — {SLIP_KIND_LABELS[s.loai]} ngày {formatDate(s.ngay)}</li>)}
                </ul>
              )}
            </Card>
            {open && <SlipDetail id={open} mine canIssue={false} onClose={() => setOpen(null)} onChanged={() => mine.reload()} />}
          </>
        )}
      </Status>
    </section>
  );
}

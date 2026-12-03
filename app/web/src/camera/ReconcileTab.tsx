// M24-7 (docs/57 mục 4.4, 6.1; kiểm thử M24 số 12 phần giao diện): thẻ Đối chiếu của màn hình Camera — ba thẻ con Xe – Kho, Người – Chấm công,
// Máy – Ca máy; bảng theo ngày; bấm dòng xem chi tiết; giải thích (chọn lý do trong danh mục cấu hình + chữ) và bỏ qua.
// Giao diện KHÔNG tự tính lệch, tỷ lệ hay trạng thái: máy chủ trả sẵn. Mọi số camera ghi nhãn "số camera — tham khảo".
// Chỉ cảnh báo: không có nút nào sửa phiếu kho, thẻ chấm công hay ca máy. Nút Giải thích, Bỏ qua chỉ hiện với người có CAMERA_DOI_CHIEU_XU_LY.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Dialog, EmptyState, Notice, SelectInput, StatusBadge, Tabs, TextArea, type Column, DataTable } from '../components/ui';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import {
  addDays, clockText, countText, dateClockText, dayText, percentText, reconHours, reconReason, reconStatusText, RECON_KINDS, RECON_STATUS_TONE, RECON_UNIT, vnDate,
  type ReconKind, type ReconList, type ReconRow,
} from './model';

const KIND_TABS: [ReconKind, string][] = RECON_KINDS;
const WINDOW_DAYS = 30;

export function ReconcileTab({ projectId, kind }: { projectId: string; kind: ReconKind }) {
  const today = vnDate();
  const [only, setOnly] = useState('');
  const [open, setOpen] = useState<ReconRow | null>(null);
  const list = useLoad(
    () => api.get<ReconList>(`/camera/doi-chieu?duAnId=${projectId}&loai=${kind}&tuNgay=${addDays(today, -(WINDOW_DAYS - 1))}&denNgay=${today}${only ? `&trangThai=${only}` : ''}`),
    [projectId, kind, today, only],
  );
  const canHandle = usePermission('CAMERA_DOI_CHIEU_XU_LY', projectId);
  const narrow = useNarrow();
  const base = (k: ReconKind) => `du-an/${projectId}/camera/doi-chieu/${k}`;
  return (
    <>
      <Tabs label="Loại đối chiếu" active={kind} items={KIND_TABS.map(([code, text]) => ({ id: code, label: text, href: href(base(code)) }))} />
      <Status state={list}>
        {(data) => (
          <>
            <Notice passive>{data.nhan}</Notice>
            <div className="cam-hang-loc">
              <SelectInput label="Trạng thái" value={only} onChange={(e) => setOnly(e.target.value)}>
                <option value="">Mọi trạng thái</option>
                <option value="CHO_XEM">Chờ xem</option>
                <option value="KHOP">Khớp</option>
                <option value="DA_GIAI_THICH">Đã giải thích</option>
                <option value="BO_QUA">Bỏ qua</option>
              </SelectInput>
              <span className="ui-chu-phu" role="status">
                {WINDOW_DAYS} ngày gần nhất: chờ xem {data.tongKet.choXem} · khớp {data.tongKet.khop} · đã giải thích {data.tongKet.daGiaiThich} · bỏ qua {data.tongKet.boQua}
              </span>
            </div>
            {data.doiChieu.length === 0 ? (
              <EmptyState title="Chưa có dòng đối chiếu nào." hint="Đối chiếu chạy lúc 21:00 hằng ngày; chỉ có dòng khi dự án có camera phù hợp và đã có số đếm." />
            ) : narrow ? (
              <ul className="ui-ds-gon" aria-label="Danh sách đối chiếu">
                {data.doiChieu.map((r) => (
                  <li key={r.id}>
                    <Button variant="chu" className="cam-nut-dong" onClick={() => setOpen(r)} aria-label={`Xem chi tiết đối chiếu ngày ${dayText(r.ngay)} ${r.tenDoiTuong ?? ''}`}>
                      <strong>{dayText(r.ngay)}</strong> {r.tenDoiTuong ?? ''} <StatusBadge tone={RECON_STATUS_TONE[r.trangThai] ?? 'nhap'}>{reconStatusText(r.trangThai)}</StatusBadge>
                    </Button>
                    <div className="ui-chu-phu ui-chu-nho">
                      Camera {countText(r.soCamera)} · Hệ thống {countText(r.soHeThong)} · Lệch {countText(r.lech)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <DataTable caption={`Đối chiếu ${KIND_TABS.find(([k]) => k === kind)?.[1] ?? ''}`} columns={columns(kind, setOpen)} rows={data.doiChieu} rowKey={(r) => r.id} />
            )}
          </>
        )}
      </Status>
      {open && <DetailDialog row={open} canHandle={canHandle} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

function columns(kind: ReconKind, onOpen: (r: ReconRow) => void): Column<ReconRow>[] {
  const unit = RECON_UNIT[kind];
  return [
    { key: 'ngay', header: 'Ngày', render: (r) => dayText(r.ngay) },
    { key: 'doi-tuong', header: kind === 'MAY_CA_MAY' ? 'Máy' : kind === 'NGUOI_CHAM_CONG' ? 'Khung giờ' : 'Đối tượng', wide: true, render: (r) => r.tenDoiTuong ?? r.doiTuong },
    { key: 'camera', header: `Số camera — tham khảo (${unit})`, numeric: true, render: (r) => countText(r.soCamera) },
    { key: 'he-thong', header: `Số hệ thống (${unit})`, numeric: true, render: (r) => (r.chuaCoSoLieuHeThong ? 'Chưa có' : countText(r.soHeThong)) },
    { key: 'lech', header: 'Lệch', numeric: true, render: (r) => (r.lech === null ? '—' : `${countText(r.lech)} (${percentText(r.tyLeLechPhanVan)})`) },
    {
      key: 'trang-thai', header: 'Trạng thái',
      render: (r) => (
        <>
          <StatusBadge tone={RECON_STATUS_TONE[r.trangThai] ?? 'nhap'}>{reconStatusText(r.trangThai)}</StatusBadge>
          {reconReason(r) && <div className="ui-chu-phu ui-chu-nho">{reconReason(r)}</div>}
          {r.soDaDoiSauGiaiThich && <div className="ui-chu-phu ui-chu-nho">Số đã đổi sau khi giải thích</div>}
        </>
      ),
    },
    { key: 'chi-tiet', header: 'Chi tiết', render: (r) => <Button variant="chu" small onClick={() => onOpen(r)} aria-label={`Xem chi tiết đối chiếu ngày ${dayText(r.ngay)} ${r.tenDoiTuong ?? ''}`}>Xem</Button> },
  ];
}

// ---------------------------------------------------------------- Chi tiết, giải thích, bỏ qua

interface Source {
  id: string;
  so?: string;
}
const SOURCE_LABELS: Record<string, string> = {
  phieuNhapKho: 'Phiếu nhập kho đã ghi sổ',
  veGiao: 'Vé giao đã nhận',
  chuyenXe: 'Chuyến xe đã xác nhận (chưa gắn vé)',
  theChamCong: 'Thẻ chấm công đã duyệt',
  dongMayTrenThe: 'Dòng máy trên thẻ chấm công',
};
function sources(details: Record<string, unknown> | null): { nhan: string; muc: Source[] }[] {
  const raw = details?.chungTuNguon;
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw as Record<string, unknown>).flatMap(([key, value]) =>
    Array.isArray(value) && value.length > 0 ? [{ nhan: SOURCE_LABELS[key] ?? key, muc: value.filter((v): v is Source => !!v && typeof (v as Source).id === 'string') }] : [],
  );
}
function lossIntervals(details: Record<string, unknown> | null): { tu: string; den: string }[] {
  const raw = details?.matTinHieu;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c) => ((c as { khoang?: unknown }).khoang as { tu: string; den: string }[] | undefined) ?? []);
}

function DetailDialog({ row, canHandle, onClose, onChanged }: { row: ReconRow; canHandle: boolean; onClose: () => void; onChanged: () => void }) {
  const config = useLoad(() => (canHandle ? api.get<{ lyDoGiaiThichDoiChieu: string[] }>('/camera/cau-hinh') : Promise.resolve(null)), [canHandle]);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const hours = reconHours(row.chiTiet);
  const docs = sources(row.chiTiet);
  const losses = lossIntervals(row.chiTiet);
  const explainable = canHandle && (row.trangThai === 'CHO_XEM' || row.trangThai === 'DA_GIAI_THICH');
  const reasons = config.data?.lyDoGiaiThichDoiChieu ?? [];
  return (
    <Dialog open title={`Đối chiếu ${dayText(row.ngay)} — ${row.tenDoiTuong ?? row.doiTuong}`} onClose={onClose}>
      <p>
        <StatusBadge tone={RECON_STATUS_TONE[row.trangThai] ?? 'nhap'}>{reconStatusText(row.trangThai)}</StatusBadge> Số camera — tham khảo: <strong>{countText(row.soCamera)}</strong> · Số hệ thống:{' '}
        <strong>{row.chuaCoSoLieuHeThong ? 'chưa có số liệu hệ thống' : countText(row.soHeThong)}</strong> · Lệch: {row.lech === null ? '—' : `${countText(row.lech)} (${percentText(row.tyLeLechPhanVan)})`}
      </p>
      <Notice passive>{row.nhan}</Notice>
      {reconReason(row) && <p className="ui-chu-phu">Lý do: {reconReason(row)}</p>}
      {row.soDaDoiSauGiaiThich && <Notice tone="cho">Số đã đổi sau khi giải thích; hãy xem lại lời giải thích.</Notice>}
      <p className="ui-chu-nho ui-chu-phu">Tính lúc {dateClockText(row.tinhLuc)}.</p>
      {hours.length > 0 && (
        <section aria-label="Số xe vào theo giờ">
          <h4>Số xe vào theo giờ</h4>
          <ul>
            {hours.map((h) => (
              <li key={h.gio}>
                {clockText(h.gio)}: {h.soLuot} lượt
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Chứng từ nguồn">
        <h4>Chứng từ nguồn</h4>
        {docs.length === 0 ? (
          <p className="ui-chu-phu">Không có chứng từ nguồn nào được đếm.</p>
        ) : (
          <ul>
            {docs.map((d) => (
              <li key={d.nhan}>
                {d.nhan}: {d.muc.map((m) => m.so ?? m.id.slice(0, 8)).join(', ')}
              </li>
            ))}
          </ul>
        )}
      </section>
      {losses.length > 0 && (
        <section aria-label="Khoảng mất tín hiệu">
          <h4>Khoảng mất tín hiệu</h4>
          <ul>
            {losses.map((l) => (
              <li key={`${l.tu}-${l.den}`}>
                Camera mất tín hiệu từ {dateClockText(l.tu)} đến {dateClockText(l.den)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {explainable && (
        <section aria-label="Giải thích">
          <h4>Giải thích</h4>
          <SelectInput label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Chọn lý do…</option>
            {reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </SelectInput>
          <TextArea label="Ghi chú (bắt buộc khi chọn lý do Khác)" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          <ActionButton
            action={async () => {
              if (!reason) throw new Error('Hãy chọn lý do giải thích.');
              if (reason === 'Khác' && !note.trim()) throw new Error('Chọn lý do "Khác" thì cần ghi chữ giải thích.');
              return api.post(`/camera/doi-chieu/${row.id}/giai-thich`, { lyDo: reason, ...(note.trim() ? { ghiChu: note.trim() } : {}) });
            }}
            onDone={onChanged}
          >
            Giải thích
          </ActionButton>{' '}
          <ActionButton variant="phu" confirm="Bỏ qua dòng đối chiếu này? Dòng sẽ không còn tính là chờ xem." action={() => api.post(`/camera/doi-chieu/${row.id}/bo-qua`, {})} onDone={onChanged}>
            Bỏ qua
          </ActionButton>
        </section>
      )}
      {!canHandle && <p className="ui-chu-phu ui-chu-nho">Bạn chỉ xem được; giải thích hoặc bỏ qua cần quyền xử lý đối chiếu camera.</p>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Cảnh báo an toàn (khung)

/**
 * Khung thẻ Cảnh báo an toàn. Hàng chờ xác nhận, ảnh minh chứng và ba nút xác nhận/báo sai cần phần máy chủ M24-5 (quyền CAMERA_ANH_XEM,
 * nhật ký truy cập ảnh, quan sát an toàn M23) nên CHƯA có ở đây; chỉ hiện số cảnh báo đang chờ do máy chủ đếm.
 */
export function SafetyTabFrame({ waiting }: { waiting: number | null }) {
  return (
    <>
      <Notice tone="cho">
        Thẻ này chưa dùng được: việc xác nhận hoặc báo sai cảnh báo an toàn và xem ảnh minh chứng chờ phần máy chủ M24-5 (có kiểm soát quyền xem ảnh có người). Phần mềm chưa tự tạo tồn tại hay sự cố từ camera.
      </Notice>
      {waiting !== null && <p role="status">Số cảnh báo camera đang chờ xác nhận: <strong>{waiting}</strong></p>}
    </>
  );
}

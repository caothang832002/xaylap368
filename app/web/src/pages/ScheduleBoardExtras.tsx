// M12-11 (docs/58 mục A.4.2, A.4.3, A.6 số 1): phần thêm của màn hình Tiến độ — ô của các cột (số do máy chủ tính ở M12-10),
// hộp chọn và sắp cột (lưu theo người, `PUT /tuy-chinh-bang/tien-do`), hộp xác nhận kéo thả (ngày cũ – mới, thời lượng, cảnh báo,
// lý do), thẻ Lịch sử chỉnh (ai, lúc nào, cũ – mới, lý do).
// - Kéo thả không tự dời việc khác, không đổi baseline; cảnh báo trễ mốc hợp đồng lấy từ M11 qua máy chủ (PL-27, CHUA-DOI-CHIEU) —
//   chỉ báo, không chặn. Máy chủ là nơi quyết định (quyền TIEN_DO_SUA, bản lưu trữ, cấu hình bật kéo thả, lý do bắt buộc).
// - Cột tiền chỉ hiện khi máy chủ báo người xem được đơn giá (che như BOQ); máy chủ trả `null` cho người không xem được.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import { Button, CheckInput, DataTable, Dialog, Notice, StatusBadge, TextArea, type Column } from '../components/ui';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import {
  CHANGE_KIND_LABELS, delayLabel, delayTone, MONEY_COLUMNS, moveColumn, rangeText, SCHEDULE_COLUMN_LABELS, SCHEDULE_COLUMNS, SCHEDULE_TABLE_CODE, signedDays, toColumnsPayload, toDragPayload, varianceText,
  type ColumnPreference, type DragBox, type ProgressTask, type ScheduleChangeRow, type ScheduleColumn,
} from '../schedule/model';

const dash = <span className="ui-chu-phu">—</span>;
const quantity = (v: string | null | undefined) => (v === null || v === undefined ? dash : formatQuantity(v));
const money = (v: string | number | null | undefined) => (v === null || v === undefined ? dash : formatMoney(v));
const date = (v: string | null | undefined) => (v ? formatDate(v) : dash);
const isNegative = (v: string | null | undefined) => typeof v === 'string' && v.trim().startsWith('-');

/** Cột số (canh phải). */
export const NUMERIC_COLUMNS: ReadonlySet<ScheduleColumn> = new Set([
  'thoiLuong', 'lechBatDau', 'lechKetThuc', 'tyLeKeHoach', 'tyLeThucTe', 'soNgayDaQua', 'khoiLuongKeHoach', 'khoiLuongCanDat', 'khoiLuongThucTe', 'chenhLechKhoiLuong', 'soNgayDat', 'chenhLechNgay', ...MONEY_COLUMNS,
]);

/** Nội dung một ô (trừ cột "Công việc" — trang tự vẽ vì có nút mở/thu gọn cây). Chỉ hiện số máy chủ trả. */
export function scheduleCell(col: ScheduleColumn, t: ProgressTask): ReactNode {
  switch (col) {
    case 'ma':
      return t.ma;
    case 'ten':
      return t.ten;
    case 'batDau':
      return formatDate(t.batDau);
    case 'ketThuc':
      return t.loai === 'MOC' ? dash : formatDate(t.ketThuc);
    case 'thoiLuong':
      return t.loai === 'MOC' ? dash : t.thoiLuongNgay;
    case 'baselineBatDau':
      return date(t.baselineBatDau);
    case 'baselineKetThuc':
      return t.loai === 'MOC' ? dash : date(t.baselineKetThuc);
    case 'lechBatDau':
      return signedDays(t.lechBatDauNgay);
    case 'lechKetThuc':
      return signedDays(t.lechKetThucNgay);
    case 'tyLeKeHoach':
      return formatRateBp(t.tyLeKeHoachPhanVan);
    case 'tyLeThucTe':
      return formatRateBp(t.tyLeThucTePhanVan);
    case 'chenhLech': {
      const label = delayLabel(t);
      return (
        <>
          <span className={delayTone(t) === 'loi' ? 'ui-chu-loi' : undefined}>{varianceText(t.chenhLechPhanVan)}</span> {label ? <StatusBadge tone={delayTone(t) ?? 'cho'}>{label}</StatusBadge> : null}
        </>
      );
    }
    case 'soNgayDaQua':
      return t.soNgayDaQua ?? dash;
    case 'khoiLuongKeHoach':
      return quantity(t.khoiLuongKeHoach);
    case 'khoiLuongCanDat':
      return quantity(t.khoiLuongCanDat);
    case 'khoiLuongThucTe':
      return quantity(t.khoiLuongThucTe);
    case 'chenhLechKhoiLuong':
      return t.chenhLechKhoiLuong === null || t.chenhLechKhoiLuong === undefined ? dash : <span className={isNegative(t.chenhLechKhoiLuong) ? 'ui-chu-loi' : undefined}>{formatQuantity(t.chenhLechKhoiLuong)}</span>;
    case 'soNgayDat':
      return t.soNgayDat ?? dash;
    case 'chenhLechNgay':
      return t.chenhLechNgay === undefined ? dash : <span className={t.chenhLechNgay < 0 ? 'ui-chu-loi' : undefined}>{signedDays(t.chenhLechNgay)}</span>;
    case 'thanhTienKeHoach':
      return money(t.thanhTienKeHoach);
    case 'thanhTienThucTe':
      return money(t.thanhTienThucTe);
    case 'thanhTienConLai':
      return money(t.thanhTienConLai);
    case 'duKienKetThuc':
      return date(t.duKienKetThuc);
    case 'mocHopDong':
      return t.mocHopDong ? (
        <>
          {t.mocHopDong.ten} {t.mocHopDong.nguyCoTre ? <StatusBadge tone="loi">Nguy cơ trễ</StatusBadge> : null}
        </>
      ) : (
        dash
      );
  }
}

/** Hộp chọn và sắp xếp cột: đánh dấu cột hiện, nút lên/xuống, lưu theo người, về mặc định. */
export function ColumnChooser({ pref, canSeeMoney, onClose, onSaved }: { pref: ColumnPreference | null; canSeeMoney: boolean; onClose: () => void; onSaved: (pref: ColumnPreference) => void }) {
  const known = (list: readonly string[] | undefined) => (list ?? []).filter((c): c is ScheduleColumn => SCHEDULE_COLUMNS.includes(c as ScheduleColumn));
  const current = known(pref?.cot);
  const [order, setOrder] = useState<ScheduleColumn[]>(() => [...current, ...SCHEDULE_COLUMNS.filter((c) => !current.includes(c))]);
  const [checked, setChecked] = useState<Set<string>>(() => new Set([...current, 'ten']));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<ColumnPreference>) {
    setError(null);
    setBusy(true);
    try {
      onSaved(await action());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const toggle = (c: ScheduleColumn) =>
    setChecked((old) => {
      const next = new Set(old);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  return (
    <Dialog
      open
      title="Chọn và sắp xếp cột"
      onClose={onClose}
      footer={
        <>
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
          <Button variant="chu" disabled={busy} onClick={() => run(() => api.delete<ColumnPreference>(`/tuy-chinh-bang/${SCHEDULE_TABLE_CODE}`))}>
            Về mặc định
          </Button>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button disabled={busy} onClick={() => run(async () => api.put<ColumnPreference>(`/tuy-chinh-bang/${SCHEDULE_TABLE_CODE}`, toColumnsPayload(order, checked)))}>
            {busy ? 'Đang lưu…' : 'Lưu cột'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">Cột chọn ở đây chỉ áp cho tài khoản của bạn. Cột Công việc luôn hiện.{canSeeMoney ? '' : ' Các cột thành tiền chỉ hiện với người xem được đơn giá hợp đồng.'}</p>
      <ul className="ui-danh-sach-cot" aria-label="Các cột của bảng tiến độ">
        {order.map((c, i) => (
          <li key={c}>
            <CheckInput checked={c === 'ten' || checked.has(c)} disabled={c === 'ten'} onChange={() => toggle(c)}>
              {SCHEDULE_COLUMN_LABELS[c]}
              {MONEY_COLUMNS.includes(c) && !canSeeMoney ? ' (không hiện với bạn)' : ''}
            </CheckInput>
            <Button variant="chu" small icon={<ArrowUp />} aria-label={`Đưa cột ${SCHEDULE_COLUMN_LABELS[c]} lên`} disabled={i === 0} onClick={() => setOrder((o) => moveColumn(o, i, -1))} />
            <Button variant="chu" small icon={<ArrowDown />} aria-label={`Đưa cột ${SCHEDULE_COLUMN_LABELS[c]} xuống`} disabled={i === order.length - 1} onClick={() => setOrder((o) => moveColumn(o, i, 1))} />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** Hộp xác nhận sau khi thả thanh: số liệu do máy chủ trả ở bước xem trước; chỉ "Lưu" mới ghi; "Hủy" thì thanh ở chỗ cũ. */
export function DragConfirm({ box, dates, onClose, onSaved }: { box: DragBox; dates: { batDau: string; ketThuc?: string }; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setError(null);
    setBusy(true);
    try {
      await api.post(`/cong-viec-tien-do/${box.congViecId}/keo-tha`, toDragPayload(dates, reason, box.canLyDo));
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title={`Đổi ngày "${box.ten}"`}
      onClose={onClose}
      footer={
        <>
          {error && <span className="ui-chu-loi" role="alert">{error}</span>}
          <Button variant="phu" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu'}
          </Button>
        </>
      }
    >
      <dl className="ui-thong-tin">
        <dt>Ngày cũ</dt>
        <dd>{rangeText(box.cu, box.loai)}</dd>
        <dt>Ngày mới</dt>
        <dd>
          <strong>{rangeText(box.moi, box.loai)}</strong>
        </dd>
      </dl>
      {box.daLamTronNgayLamViec && (
        <Notice passive tone="tin">
          Ngày thả rơi vào ngày nghỉ nên đã làm tròn về ngày làm việc gần nhất theo lịch của dự án.
        </Notice>
      )}
      {box.canhBao.length > 0 ? (
        <>
          <Notice passive tone="cho">
            Có {box.canhBao.length} cảnh báo. Phần mềm không tự dời việc khác và không đổi baseline.
          </Notice>
          <ul className="ui-canh-bao" aria-label="Cảnh báo khi đổi ngày">
            {box.canhBao.map((w) => (
              <li key={w.noiDung}>{w.noiDung}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="ui-chu-phu">Không có cảnh báo phụ thuộc hay mốc hợp đồng. Phần mềm không tự dời việc khác và không đổi baseline.</p>
      )}
      <TextArea
        label="Lý do"
        required={box.canLyDo}
        hint={box.canLyDo ? 'Bản tiến độ đang dùng: bắt buộc ghi lý do. Lý do được lưu vào lịch sử chỉnh.' : 'Lý do được lưu vào lịch sử chỉnh.'}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </Dialog>
  );
}

const HISTORY_COLUMNS: Column<ScheduleChangeRow>[] = [
  { key: 'luc', header: 'Lúc', render: (r) => <span className="ui-khong-xuong-dong">{formatDate(r.luc)}</span> },
  { key: 'nguoi', header: 'Người chỉnh', render: (r) => r.nguoiChinh ?? dash },
  { key: 'viec', header: 'Công việc', render: (r) => r.tenCongViec },
  { key: 'kieu', header: 'Cách chỉnh', render: (r) => CHANGE_KIND_LABELS[r.kieu] },
  { key: 'cu', header: 'Ngày cũ', render: (r) => rangeText(r.cu) },
  { key: 'moi', header: 'Ngày mới', render: (r) => rangeText(r.moi) },
  { key: 'ly-do', header: 'Lý do', wide: true, render: (r) => r.lyDo ?? dash },
  {
    key: 'canh-bao',
    header: 'Cảnh báo lúc lưu',
    wide: true,
    render: (r) =>
      r.canhBao.length ? (
        <ul className="ui-canh-bao">
          {r.canhBao.map((w) => (
            <li key={w.noiDung}>{w.noiDung}</li>
          ))}
        </ul>
      ) : (
        dash
      ),
  },
];

/** Thẻ Lịch sử chỉnh: mọi lần đổi ngày kế hoạch (kéo thả, sửa bằng form, nhập tệp), mới nhất trước. Chỉ xem, không sửa được. */
export function ChangeHistory({ scheduleId }: { scheduleId: string }) {
  const rows = useLoad(() => api.get<ScheduleChangeRow[]>(`/tien-do/${scheduleId}/lich-su-chinh`), [scheduleId]);
  return (
    <Status state={rows}>
      {(list) => (
        <DataTable
          columns={HISTORY_COLUMNS}
          rows={list}
          rowKey={(r) => r.id}
          caption="Lịch sử chỉnh ngày kế hoạch"
          empty={{ title: 'Chưa có lần chỉnh ngày nào', hint: 'Mỗi lần đổi ngày kế hoạch (kéo thả trên Gantt, sửa bằng form, nhập lại tệp) đều được ghi ở đây, không sửa, không xóa được.' }}
        />
      )}
    </Status>
  );
}

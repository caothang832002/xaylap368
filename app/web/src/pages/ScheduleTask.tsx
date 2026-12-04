// M12-4 (docs/48 mục 6.2): CHI TIẾT CÔNG VIỆC của bản tiến độ — thông tin, phụ thuộc, dòng khối lượng gắn (kế hoạch, nhật ký đã
// xác nhận, %), lịch sử % nhập tay, liên kết sang nhật ký thi công (M2).
// - % của công việc và của từng dòng do máy chủ trả; chỉ nhật ký ĐÃ XÁC NHẬN được tính (docs/48 mục 4.2).
// - Ghi % tay chỉ có ở việc lấy % bằng cách nhập tay; mỗi lần ghi lưu một dòng lịch sử, không sửa, không xóa.
// - Mốc hợp đồng là của M11 (PL-27, CHUA-DOI-CHIEU): ở đây chỉ hiện ngày hiện hành và cảnh báo nguy cơ trễ.
// M12-9 (docs/58 mục A.6 số 2): trang có thẻ — Thông tin, Khối lượng, Dự trù, Thống kê theo ngày, Chi phí (chỉ khi có CHI_PHI_XEM), Nhật ký —
// và dải nút "Lập nhanh" (điền sẵn dự án – hạng mục – dòng BOQ). Thẻ nằm trong đường dẫn: .../viec/<công việc>/<thẻ>.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, Collapsible, DataTable, DateInput, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import { formatDate, formatQuantity, formatRateBp } from '../format';
import { href } from '../router';
import { DependencyEditor, QuantityEditor, TaskDialog } from './ScheduleEdit';
import { CostTab, DailyTab, DiaryTab, EstimateTab, QuickActions } from './ScheduleTaskCost';
import { visibleTaskTabs, type CostCenter, type TaskTab } from '../schedule/cost-center-model';
import {
  delayLabel, delayTone, DEPENDENCY_LABELS, KIND_LABELS, MODE_LABELS, modesOf, toManualPercentPayload, toModePayload, varianceText,
  type DependencyView, type ManualPercentRow, type Progress, type ProgressMode, type QuantityLine, type ScheduleDetail,
} from '../schedule/model';

function lagText(days: number): string {
  return days === 0 ? '' : `, ${days > 0 ? 'trễ' : 'sớm'} ${Math.abs(days)} ngày làm việc`;
}

function ManualPercent({ taskId, canEdit, onChanged }: { taskId: string; canEdit: boolean; onChanged: () => void }) {
  const history = useLoad(() => api.get<ManualPercentRow[]>(`/cong-viec-tien-do/${taskId}/phan-tram-tay`), [taskId]);
  const [form, setForm] = useState({ tyLe: '', ngay: '', ghiChu: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const columns: Column<ManualPercentRow>[] = [
    { key: 'ngay', header: 'Ngày ghi', render: (r) => formatDate(r.ngay) },
    { key: 'ty-le', header: '% thực tế', numeric: true, render: (r) => formatRateBp(r.tyLePhanVan) },
    { key: 'ghi-chu', header: 'Ghi chú', wide: true, render: (r) => r.ghiChu ?? '—' },
    { key: 'luc', header: 'Ghi lúc', render: (r) => formatDate(r.ghiLuc) },
  ];

  async function save() {
    setError(null);
    let payload;
    try {
      payload = toManualPercentPayload(form);
    } catch (e) {
      return setError(errorText(e));
    }
    setBusy(true);
    try {
      await api.post(`/cong-viec-tien-do/${taskId}/phan-tram-tay`, payload);
      setForm({ tyLe: '', ngay: '', ghiChu: '' });
      history.reload();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="% thực tế nhập tay">
      {canEdit && (
        <div className="ui-luoi-o">
          <TextInput label="% thực tế" required inputMode="decimal" hint="Từ 0 đến 100, ví dụ 45 hoặc 62,5." value={form.tyLe} error={error} onChange={(e) => setForm({ ...form, tyLe: e.target.value })} />
          <DateInput label="Ngày ghi" hint="Bỏ trống là hôm nay; không được sau hôm nay." value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
          <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => setForm({ ...form, ghiChu: e.target.value })} />
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang ghi…' : 'Ghi % thực tế'}
          </Button>
        </div>
      )}
      <Status state={history}>
        {(rows) => <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} caption="Lịch sử % nhập tay" empty={{ title: 'Chưa ghi % lần nào', hint: 'Mỗi lần ghi lưu lại một dòng; % có hiệu lực từ ngày ghi.' }} />}
      </Status>
    </Card>
  );
}

function Dependencies({ detail, taskId, link, canEdit, onChanged }: { detail: ScheduleDetail; taskId: string; link: (id: string) => string; canEdit: boolean; onChanged: () => void }) {
  const name = new Map(detail.congViec.map((t) => [t.id, `${t.ma} ${t.ten}`]));
  const before = detail.phuThuoc.filter((d) => d.viecSauId === taskId);
  const after = detail.phuThuoc.filter((d) => d.viecTruocId === taskId);
  const row = (d: DependencyView, otherId: string) => (
    <li key={d.id}>
      <a href={link(otherId)}>{name.get(otherId) ?? 'Công việc không còn'}</a> — {d.kieu} ({DEPENDENCY_LABELS[d.kieu]}
      {lagText(d.doTre)}){d.ngaySomNhat && d.viecSauId === taskId ? `, sớm nhất ${formatDate(d.ngaySomNhat)}` : ''} {d.viPham && <StatusBadge tone="cho">Bị vi phạm theo kế hoạch</StatusBadge>}
    </li>
  );
  return (
    <Card title="Phụ thuộc">
      {before.length + after.length === 0 ? (
        <p className="ui-chu-phu">Công việc không có phụ thuộc.</p>
      ) : (
        <>
          {before.length > 0 && (
            <>
              <p>
                <strong>Việc trước</strong> (việc này phải chờ):
              </p>
              <ul className="ui-ds-gon" aria-label="Việc trước">
                {before.map((d) => row(d, d.viecTruocId))}
              </ul>
            </>
          )}
          {after.length > 0 && (
            <>
              <p>
                <strong>Việc sau</strong> (chờ việc này):
              </p>
              <ul className="ui-ds-gon" aria-label="Việc sau">
                {after.map((d) => row(d, d.viecSauId))}
              </ul>
            </>
          )}
        </>
      )}
      {/* M12-4b: thêm việc trước, sửa kiểu và độ trễ, gỡ phụ thuộc. */}
      {canEdit && (
        <Collapsible title="Sửa phụ thuộc">
          <DependencyEditor detail={detail} taskId={taskId} onChanged={onChanged} />
        </Collapsible>
      )}
    </Card>
  );
}

const QUANTITY_COLUMNS: Column<QuantityLine>[] = [
  { key: 'ma', header: 'Mã dòng BOQ', render: (q) => <span className="ui-khong-xuong-dong">{q.maDong ?? '—'}</span> },
  { key: 'noi-dung', header: 'Nội dung', wide: true, render: (q) => q.noiDung ?? <span className="ui-chu-phu">Dòng không còn trong phiên bản hợp đồng hiện hành</span> },
  { key: 'don-vi', header: 'Đơn vị', render: (q) => q.donVi ?? '—' },
  { key: 'ke-hoach', header: 'Khối lượng kế hoạch', numeric: true, render: (q) => formatQuantity(q.keHoach) },
  { key: 'da-xac-nhan', header: 'Nhật ký đã xác nhận', numeric: true, render: (q) => formatQuantity(q.daXacNhan) },
  { key: 'ty-le', header: '%', numeric: true, render: (q) => formatRateBp(q.tyLePhanVan) },
  { key: 'khong-phan-dinh', header: 'Chưa phân định được', numeric: true, render: (q) => (/^0(\.0+)?$/.test(q.khongPhanDinh) ? '—' : formatQuantity(q.khongPhanDinh)) },
];

export function ScheduleTaskView({ projectId, detail, progress, taskId, tab = 'thong-tin', canEdit, onChanged }: { projectId: string; detail: ScheduleDetail; progress: Progress; taskId: string; tab?: TaskTab; canEdit: boolean; onChanged: () => void }) {
  const task = progress.congViec.find((t) => t.id === taskId);
  const center = useLoad(() => api.get<CostCenter>(`/cong-viec-tien-do/${taskId}/trung-tam-chi-phi`), [taskId]);
  const [mode, setMode] = useState<ProgressMode | ''>('');
  const [dialog, setDialog] = useState<'SUA' | 'THEM_CON' | null>(null);
  const full = detail.congViec.find((t) => t.id === taskId);
  const back = href(`du-an/${projectId}/tien-do/${detail.id}`);
  const link = (id: string) => href(`du-an/${projectId}/tien-do/${detail.id}/viec/${id}`);
  if (!task) {
    return (
      <Notice tone="cho" passive>
        Không tìm thấy công việc này trong bản tiến độ. <a href={back}>Về bản tiến độ</a>
      </Notice>
    );
  }
  const delay = delayLabel(task);
  const modes = modesOf(task.loai);
  const chosenMode = mode || task.cachTinh;
  const m = task.mocHopDong;

  return (
    <>
      <PageHeader
        title={`${task.ma} ${task.ten}`}
        status={delay ? <StatusBadge tone={delayTone(task) ?? 'cho'}>{delay}</StatusBadge> : undefined}
        actions={
          canEdit && full ? (
            <>
              <Button variant="phu" onClick={() => setDialog('SUA')}>
                Sửa công việc
              </Button>
              {/* Mốc không có việc con; việc đang gắn dòng khối lượng phải gỡ dòng trước khi thêm việc con (máy chủ cũng kiểm). */}
              {task.loai !== 'MOC' && full.khoiLuong.length === 0 && (
                <Button variant="phu" onClick={() => setDialog('THEM_CON')}>
                  Thêm việc con
                </Button>
              )}
              {task.loai !== 'TOM_TAT' && (
                <ActionButton
                  variant="nguy-hiem"
                  action={() => api.delete(`/cong-viec-tien-do/${task.id}`)}
                  onDone={() => {
                    onChanged();
                    window.location.hash = back;
                  }}
                  confirm={`Xóa công việc "${task.ten}"? Phụ thuộc và dòng khối lượng của nó bị xóa theo; baseline đã chụp giữ nguyên.`}
                >
                  Xóa công việc
                </ActionButton>
              )}
            </>
          ) : undefined
        }
      >
        <p className="ui-chu-phu">
          {KIND_LABELS[task.loai]} của bản tiến độ <a href={back}>{detail.ten}</a>
          {task.gang ? ' · việc găng (theo tệp nhập)' : ''}
        </p>
      </PageHeader>
      <KpiRow>
        <Kpi label="% thực tế" value={formatRateBp(task.tyLeThucTePhanVan)} tone="tin" note={MODE_LABELS[task.cachTinh]} />
        <Kpi label="% kế hoạch" value={formatRateBp(task.tyLeKeHoachPhanVan)} tone="nhap" note={`tại ngày ${formatDate(progress.ngay)}`} />
        <Kpi label="Chênh lệch" value={`${varianceText(task.chenhLechPhanVan)} điểm %`} tone={delayTone(task) ?? 'dat'} note={delay ?? 'không chậm'} />
        <Kpi label="Dự kiến kết thúc" value={task.duKienKetThuc ? formatDate(task.duKienKetThuc) : '—'} tone="nhap" note="chỉ để tham khảo" />
      </KpiRow>
      {center.data && <QuickActions projectId={projectId} view={center.data} />}
      <Tabs label="Thẻ của công việc" active={tab} items={visibleTaskTabs(center.data ? center.data.duocXemChiPhi : null).map(([id, label]) => ({ id, label, href: `${link(task.id)}/${id}` }))} />
      {tab === 'thong-tin' && (
        <>
      {task.canhBao.length > 0 && (
        <ul className="ui-canh-bao" aria-label="Cảnh báo của công việc">
          {task.canhBao.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <Card title="Thông tin">
        <dl className="ui-thong-tin">
          <dt>Kế hoạch</dt>
          <dd>
            {task.loai === 'MOC' ? formatDate(task.batDau) : `${formatDate(task.batDau)} – ${formatDate(task.ketThuc)}`} ({task.thoiLuongNgay} ngày làm việc)
          </dd>
          <dt>Baseline đang so</dt>
          <dd>
            {task.baselineBatDau && task.baselineKetThuc
              ? `${formatDate(task.baselineBatDau)} – ${formatDate(task.baselineKetThuc)}${task.lechKetThucNgay ? ` (kết thúc ${task.lechKetThucNgay > 0 ? 'muộn' : 'sớm'} hơn baseline ${Math.abs(task.lechKetThucNgay)} ngày)` : ''}`
              : task.coTrongBaseline === false
                ? 'Việc chưa có trong baseline đang so; đang so theo ngày kế hoạch hiện tại'
                : 'Chưa có baseline'}
          </dd>
          <dt>Thực tế</dt>
          <dd>
            {task.batDauThucTe ? `Bắt đầu ${formatDate(task.batDauThucTe)}` : 'Chưa bắt đầu'}
            {task.ketThucThucTe ? `, kết thúc ${formatDate(task.ketThucThucTe)}` : ''}
            {task.ngayThucTeTuNhatKy ? ' (tự lấy theo nhật ký đã xác nhận)' : ''}
          </dd>
          <dt>Mốc hợp đồng</dt>
          <dd>
            {m ? (
              <>
                <a href={href(`moc/${m.id}`)}>{m.ma ? `${m.ma} — ` : ''}{m.ten}</a>, ngày hiện hành {formatDate(m.ngayHienHanh)}
                {m.soNgayDaGiaHan ? ` (đã gia hạn ${m.soNgayDaGiaHan} ngày)` : ''} {m.daDat ? <StatusBadge tone="dat">Đã đạt</StatusBadge> : m.nguyCoTre ? <StatusBadge tone="loi">Nguy cơ trễ mốc</StatusBadge> : null}
              </>
            ) : (
              'Không gắn'
            )}
          </dd>
          <dt>Cách lấy % thực tế</dt>
          <dd>{MODE_LABELS[task.cachTinh]}</dd>
        </dl>
        {canEdit && modes.length > 1 && (
          <div className="ui-thanh">
            <SelectInput label="Đổi cách lấy % thực tế" value={chosenMode} onChange={(e) => setMode(e.target.value as ProgressMode)}>
              {modes.map((code) => (
                <option key={code} value={code}>
                  {MODE_LABELS[code]}
                </option>
              ))}
            </SelectInput>
            {chosenMode !== task.cachTinh && (
              <ActionButton
                variant="phu"
                action={() => api.put(`/cong-viec-tien-do/${task.id}`, toModePayload(task, chosenMode))}
                onDone={() => {
                  setMode('');
                  onChanged();
                }}
              >
                Lưu cách lấy %
              </ActionButton>
            )}
          </div>
        )}
      </Card>

      <Dependencies detail={detail} taskId={task.id} link={link} canEdit={canEdit} onChanged={onChanged} />
      {task.cachTinh === 'NHAP_TAY' && <ManualPercent taskId={task.id} canEdit={canEdit} onChanged={onChanged} />}
        </>
      )}

      {/* M12-9: thẻ Khối lượng. Mốc, việc tóm tắt không gắn dòng BOQ. */}
      {tab === 'khoi-luong' && task.loai !== 'CONG_VIEC' && (
        <Notice tone="tin" passive>
          Chỉ công việc (không phải mốc, việc tóm tắt) mới gắn dòng khối lượng.
        </Notice>
      )}
      {tab === 'khoi-luong' && task.loai === 'CONG_VIEC' && (
        <Card title="Dòng khối lượng gắn" actions={<a href={href(`du-an/${projectId}/nhat-ky`)}>Mở nhật ký thi công của dự án</a>}>
          <DataTable
            columns={QUANTITY_COLUMNS}
            rows={task.khoiLuong}
            rowKey={(q) => q.dongBoqKey}
            caption="Dòng khối lượng gắn với công việc"
            empty={{ title: 'Công việc chưa gắn dòng BOQ nào', hint: 'Gắn dòng BOQ qua cột "Mã dòng BOQ" của tệp Excel nhập tiến độ, hoặc chọn cách lấy % là nhập tay.' }}
          />
          <p className="ui-chu-phu ui-chu-nho">Chỉ nhật ký đã xác nhận được tính; nhật ký nháp, chờ xác nhận, bị từ chối không tính.</p>
          {/* M12-4b: gắn dòng BOQ và khối lượng kế hoạch ngay trên màn hình (bản tiến độ phải gắn hợp đồng). */}
          {canEdit && full && detail.hopDongId && (
            <Collapsible title="Sửa dòng khối lượng gắn">
              <QuantityEditor
                detail={detail}
                task={full}
                onChanged={() => {
                  onChanged();
                  center.reload();
                }}
              />
            </Collapsible>
          )}
          {canEdit && !detail.hopDongId && <p className="ui-chu-phu ui-chu-nho">Bản tiến độ chưa gắn hợp đồng nên chưa gắn được dòng BOQ.</p>}
        </Card>
      )}

      {tab !== 'thong-tin' && tab !== 'khoi-luong' && (
        <Status state={center}>
          {(view) => (
            <>
              {tab === 'du-tru' && <EstimateTab view={view} />}
              {tab === 'thong-ke' && <DailyTab view={view} />}
              {tab === 'chi-phi' && <CostTab view={view} />}
              {tab === 'nhat-ky' && <DiaryTab projectId={projectId} view={view} />}
            </>
          )}
        </Status>
      )}
      {dialog && full && (
        <TaskDialog
          detail={detail}
          task={dialog === 'SUA' ? full : null}
          parentId={dialog === 'THEM_CON' ? full.id : null}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

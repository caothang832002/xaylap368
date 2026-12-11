// M24-7b (docs/57 mục 4.5, 4.8, 6.1; kiểm thử M24 số 10, 12 phần giao diện; PL-08, PL-17, PL-44 — CHUA-DOI-CHIEU):
// thẻ Cảnh báo an toàn của màn hình Camera — hàng chờ xác nhận các cảnh báo máy phân tích gửi về (thiếu mũ, thiếu áo phản quang,
// vào vùng cấm, người ngoài giờ), ba nút Xác nhận – tạo tồn tại / Xác nhận – ghi suýt xảy ra / Báo sai.
//  - Cảnh báo của máy chỉ là ĐỀ XUẤT: chưa xác nhận thì không vào chỉ số an toàn, không sinh tồn tại (máy chủ M23 bảo đảm).
//  - Ảnh minh chứng có người: máy chủ chỉ trả mã ảnh cho người có CAMERA_ANH_XEM; mỗi lần mở ảnh máy chủ ghi nhật ký truy cập nhóm
//    ANH_CAMERA (/api/tep/:id). Trên máy tính ảnh chỉ tải khi người dùng bấm "Xem ảnh" (không tải hàng loạt khi mở bảng); trên điện
//    thoại thẻ chờ xác nhận hiện ảnh lớn để xử lý tại chỗ.
//  - Không nhận diện khuôn mặt, không có ô nào ghi tên người trong ảnh.
//  - Xác nhận, báo sai dùng đường của M23 (quyền SU_CO_XU_LY); nút chỉ hiện khi máy chủ báo `duocXacNhan`.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, ButtonLink, Card, DataTable, DateInput, Dialog, EmptyState, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { AuthImage } from './AuthImage';
import {
  addDays, alertPlace, confidenceText, dateClockText, FIRE_DISCLAIMER, FIRE_SEVERITY_TONE, fireSeverityText, percentText, SAFETY_ALERT_KIND_OPTIONS, SAFETY_OUTCOME_LABELS,
  SAFETY_STATUS_LABELS, SAFETY_STATUS_TONE, sortSafetyAlerts, suggestedIssueTitle, vnDate,
  type FireFalseAlarmCameraRow, type SafetyAlert, type SafetyAlertList, type SafetyAlertStats,
} from './model';

type Mode = 'TAO_TON_TAI' | 'SU_CO_SUYT_XAY_RA' | 'CHI_GHI_NHAN' | 'BAO_SAI' | 'CO_CHAY' | 'BAO_NHAM_KHOI_LUA';

export function SafetyAlertsTab({ projectId }: { projectId: string }) {
  const [only, setOnly] = useState('CHO_XAC_NHAN');
  const [kind, setKind] = useState('');
  const [photosOf, setPhotosOf] = useState<SafetyAlert | null>(null);
  const [acting, setActing] = useState<{ alert: SafetyAlert; mode: Mode } | null>(null);
  const list = useLoad(
    () => api.get<SafetyAlertList>(`/camera/canh-bao-an-toan?duAnId=${projectId}${only ? `&trangThai=${only}` : ''}${kind ? `&loai=${kind}` : ''}`),
    [projectId, only, kind],
  );
  const stats = useLoad(() => api.get<SafetyAlertStats>(`/camera/canh-bao-an-toan/thong-ke?duAnId=${projectId}`), [projectId]);
  const narrow = useNarrow();
  const reload = () => {
    list.reload();
    stats.reload();
  };
  return (
    <>
      <Notice tone="cho" passive>
        {FIRE_DISCLAIMER}
      </Notice>
      <div className="cam-hang-loc">
        <SelectInput label="Trạng thái" value={only} onChange={(e) => setOnly(e.target.value)}>
          <option value="CHO_XAC_NHAN">Chờ xác nhận</option>
          <option value="XAC_NHAN">Đã xác nhận</option>
          <option value="BAO_SAI">Báo sai</option>
          <option value="">Mọi trạng thái</option>
        </SelectInput>
        <SelectInput label="Loại" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Mọi loại</option>
          {SAFETY_ALERT_KIND_OPTIONS.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </SelectInput>
      </div>
      <Status state={list}>
        {(data) => {
          const rows = sortSafetyAlerts(data.dong);
          return (
            <>
              {data.ghiChu.map((g) => (
                <Notice key={g} passive>
                  {g}
                </Notice>
              ))}
              {!data.duocXemAnh && <Notice tone="tin">Bạn không xem được ảnh minh chứng (ảnh có người — cần quyền xem ảnh camera của dự án). Các thông tin khác vẫn hiện.</Notice>}
              {data.duocXemAnh && <p className="ui-chu-phu ui-chu-nho">Mỗi lần mở ảnh minh chứng đều được ghi nhật ký truy cập.</p>}
              {!data.duocXacNhan && <p className="ui-chu-phu ui-chu-nho">Bạn chỉ xem được; xác nhận hoặc báo sai cần quyền xử lý sự cố an toàn của dự án.</p>}
              {rows.length === 0 ? (
                <EmptyState
                  title={only === 'CHO_XAC_NHAN' ? 'Không có cảnh báo nào chờ xác nhận.' : 'Không có cảnh báo nào.'}
                  hint="Cảnh báo có khi máy phân tích phát hiện khói lửa, thiếu mũ, thiếu áo phản quang, vào vùng cấm hoặc người ngoài giờ."
                />
              ) : narrow ? (
                <ul className="cam-the-canh-bao-ds" aria-label="Danh sách cảnh báo an toàn">
                  {rows.map((a) => (
                    <li key={a.id}>
                      <AlertCard alert={a} canSee={data.duocXemAnh} canAct={data.duocXacNhan} projectId={projectId} onAct={(mode) => setActing({ alert: a, mode })} />
                    </li>
                  ))}
                </ul>
              ) : (
                <DataTable caption="Cảnh báo an toàn từ camera" columns={columns(projectId, data, setPhotosOf, (alert, mode) => setActing({ alert, mode }))} rows={rows} rowKey={(a) => a.id} />
              )}
            </>
          );
        }}
      </Status>
      <Status state={stats}>{(s) => <StatsCard stats={s} />}</Status>
      <Dialog open={photosOf !== null} title={photosOf ? `Ảnh minh chứng — ${photosOf.tenLoai}, ${dateClockText(photosOf.thoiDiem)}` : ''} onClose={() => setPhotosOf(null)}>
        {photosOf && (
          <>
            <p className="ui-chu-phu ui-chu-nho">Lần mở này được ghi nhật ký truy cập. Ảnh chỉ để xác nhận cảnh báo, không dùng để nhận diện người.</p>
            <ul className="cam-luoi">
              {photosOf.anh.map((p, i) => (
                <li key={p.id}>
                  <AuthImage attachmentId={p.id} alt={`Ảnh minh chứng ${i + 1} — ${photosOf.tenLoai}`} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Dialog>
      {acting && <ActDialog alert={acting.alert} mode={acting.mode} onClose={() => setActing(null)} onDone={() => { setActing(null); reload(); }} />}
    </>
  );
}

function columns(projectId: string, data: SafetyAlertList, onPhotos: (a: SafetyAlert) => void, onAct: (a: SafetyAlert, mode: Mode) => void): Column<SafetyAlert>[] {
  return [
    { key: 'thoi-diem', header: 'Giờ', render: (a) => dateClockText(a.thoiDiem) },
    {
      key: 'loai', header: 'Loại', wide: true,
      render: (a) => {
        const sev = a.loai === 'KHOI_LUA' ? fireSeverityText(a) : null;
        return (
          <>
            <strong>{a.tenLoai}</strong>
            {sev && (
              <>
                {' '}
                <StatusBadge tone={(a.mucDo ? FIRE_SEVERITY_TONE[a.mucDo] : undefined) ?? 'cho'}>{sev}</StatusBadge>
              </>
            )}
            <div className="ui-chu-phu ui-chu-nho">{alertPlace(a)}</div>
            {a.loai === 'KHOI_LUA' && a.soGiayDuyTri != null && <div className="ui-chu-phu ui-chu-nho">Duy trì {a.soGiayDuyTri} giây</div>}
          </>
        );
      },
    },
    { key: 'tin-cay', header: 'Độ tin cậy', numeric: true, render: (a) => confidenceText(a.doTinCayPhanVan) },
    { key: 'lan', header: 'Số lần phát hiện', numeric: true, render: (a) => a.soLanPhatHien },
    { key: 'anh', header: 'Ảnh', render: (a) => <PhotoCell alert={a} canSee={data.duocXemAnh} onOpen={() => onPhotos(a)} /> },
    { key: 'trang-thai', header: 'Trạng thái', render: (a) => <Outcome alert={a} projectId={projectId} /> },
    {
      key: 'xu-ly', header: 'Xử lý',
      render: (a) => (data.duocXacNhan && a.trangThai === 'CHO_XAC_NHAN' ? <ActionRow kind={a.loai} onAct={(mode) => onAct(a, mode)} small /> : '—'),
    },
  ];
}

function PhotoCell({ alert, canSee, onOpen }: { alert: SafetyAlert; canSee: boolean; onOpen: () => void }) {
  if (!alert.coAnh) return <span className="ui-chu-phu ui-chu-nho">Không có ảnh</span>;
  if (!canSee || alert.anh.length === 0) return <span className="ui-chu-phu ui-chu-nho">Có ảnh (không đủ quyền xem)</span>;
  return (
    <Button variant="chu" small onClick={onOpen} aria-label={`Xem ảnh minh chứng ${alert.tenLoai} lúc ${dateClockText(alert.thoiDiem)}`}>
      Xem ảnh ({alert.anh.length})
    </Button>
  );
}

function Outcome({ alert, projectId }: { alert: SafetyAlert; projectId: string }) {
  const statusLabel = alert.loai === 'KHOI_LUA' && alert.trangThai === 'BAO_SAI' ? 'Đã kiểm tra – báo nhầm' : (SAFETY_STATUS_LABELS[alert.trangThai] ?? alert.trangThai);
  return (
    <>
      <StatusBadge tone={SAFETY_STATUS_TONE[alert.trangThai] ?? 'nhap'}>{statusLabel}</StatusBadge>
      {alert.ketQua && <div className="ui-chu-phu ui-chu-nho">{SAFETY_OUTCOME_LABELS[alert.ketQua] ?? alert.ketQua}</div>}
      {alert.tonTaiId && (
        <div className="ui-chu-nho">
          <a href={href(`du-an/${projectId}/hien-truong/ton-tai/${alert.tonTaiId}`)}>Mở tồn tại</a>
        </div>
      )}
      {alert.trangThai !== 'CHO_XAC_NHAN' && alert.nguoiXacNhan && <div className="ui-chu-phu ui-chu-nho">Người kiểm tra: {alert.nguoiXacNhan}</div>}
      {alert.trangThai !== 'CHO_XAC_NHAN' && alert.xacNhanLuc && <div className="ui-chu-phu ui-chu-nho">Xử lý lúc {dateClockText(alert.xacNhanLuc)}</div>}
      {alert.trangThai !== 'CHO_XAC_NHAN' && alert.ghiChu && <div className="ui-chu-phu ui-chu-nho">Ghi chú: {alert.ghiChu}</div>}
    </>
  );
}

function ActionRow({ kind, onAct, small, large }: { kind: string; onAct: (mode: Mode) => void; small?: boolean; large?: boolean }) {
  const cls = large ? 'cam-nut-lon' : undefined;
  if (kind === 'KHOI_LUA') {
    return (
      <div className={large ? 'cam-nut-canh-bao' : 'ui-thanh'}>
        <Button small={small} className={cls} variant="nguy-hiem" onClick={() => onAct('CO_CHAY')}>
          Đã kiểm tra – có cháy
        </Button>
        <Button small={small} className={cls} variant="phu" onClick={() => onAct('BAO_NHAM_KHOI_LUA')}>
          Đã kiểm tra – báo nhầm
        </Button>
      </div>
    );
  }
  return (
    <div className={large ? 'cam-nut-canh-bao' : 'ui-thanh'}>
      <Button small={small} className={cls} onClick={() => onAct('TAO_TON_TAI')}>
        Xác nhận – tạo tồn tại
      </Button>
      <Button small={small} className={cls} variant="phu" onClick={() => onAct('SU_CO_SUYT_XAY_RA')}>
        Xác nhận – ghi suýt xảy ra
      </Button>
      <Button small={small} className={cls} variant="nguy-hiem" onClick={() => onAct('BAO_SAI')}>
        Báo sai
      </Button>
      <Button small className={cls} variant="chu" onClick={() => onAct('CHI_GHI_NHAN')}>
        Chỉ ghi nhận
      </Button>
    </div>
  );
}

/** Thẻ điện thoại (390px): ảnh lớn khi chờ xác nhận và được xem ảnh, nút cao ≥ 44px. */
function AlertCard({ alert, canSee, canAct, projectId, onAct }: { alert: SafetyAlert; canSee: boolean; canAct: boolean; projectId: string; onAct: (mode: Mode) => void }) {
  const pending = alert.trangThai === 'CHO_XAC_NHAN';
  const first = canSee ? alert.anh[0] : undefined;
  const sev = alert.loai === 'KHOI_LUA' ? fireSeverityText(alert) : null;
  return (
    <article className="cam-the-canh-bao" aria-label={`${alert.tenLoai} lúc ${dateClockText(alert.thoiDiem)}`}>
      {pending && first ? (
        <AuthImage attachmentId={first.id} alt={`Ảnh minh chứng — ${alert.tenLoai}`} />
      ) : (
        <p className="ui-chu-phu ui-chu-nho">{alert.coAnh ? (canSee ? 'Có ảnh minh chứng' : 'Có ảnh (không đủ quyền xem)') : 'Không có ảnh'}</p>
      )}
      <h3 className="cam-ngay">
        {alert.tenLoai}
        {sev && (
          <>
            {' '}
            <StatusBadge tone={(alert.mucDo ? FIRE_SEVERITY_TONE[alert.mucDo] : undefined) ?? 'cho'}>{sev}</StatusBadge>
          </>
        )}
      </h3>
      <p className="ui-chu-nho">
        {dateClockText(alert.thoiDiem)} · {alertPlace(alert)}
      </p>
      <p className="ui-chu-phu ui-chu-nho">
        Độ tin cậy {confidenceText(alert.doTinCayPhanVan)} · phát hiện {alert.soLanPhatHien} lần
        {alert.loai === 'KHOI_LUA' && alert.soGiayDuyTri != null ? ` · duy trì ${alert.soGiayDuyTri} giây` : ''}
        {alert.moHinh ? ` · mô hình ${alert.moHinh}` : ''}
      </p>
      <Outcome alert={alert} projectId={projectId} />
      {canAct && pending && <ActionRow kind={alert.loai} onAct={onAct} large />}
    </article>
  );
}

const MODE_TITLES: Record<Mode, string> = {
  TAO_TON_TAI: 'Xác nhận cảnh báo và tạo tồn tại an toàn',
  SU_CO_SUYT_XAY_RA: 'Xác nhận cảnh báo và ghi sự cố suýt xảy ra',
  CHI_GHI_NHAN: 'Xác nhận cảnh báo, chỉ ghi nhận',
  BAO_SAI: 'Báo sai cảnh báo',
  CO_CHAY: 'Đã kiểm tra – có cháy',
  BAO_NHAM_KHOI_LUA: 'Đã kiểm tra – báo nhầm (khói, lửa)',
};

function ActDialog({ alert, mode, onClose, onDone }: { alert: SafetyAlert; mode: Mode; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(suggestedIssueTitle(alert));
  const [severity, setSeverity] = useState('TRUNG_BINH');
  const [due, setDue] = useState(addDays(vnDate(), 3));
  const [owner, setOwner] = useState('');
  const [note, setNote] = useState('');
  const isFalse = mode === 'BAO_SAI' || mode === 'BAO_NHAM_KHOI_LUA';
  const submit = async () => {
    const ghiChu = note.trim() || undefined;
    if (isFalse) return api.post(`/an-toan/quan-sat/${alert.id}/bao-sai`, { ...(ghiChu ? { ghiChu } : {}) });
    if (mode !== 'TAO_TON_TAI') return api.post(`/an-toan/quan-sat/${alert.id}/xac-nhan`, { ketQua: mode, ...(ghiChu ? { ghiChu } : {}) });
    if (!title.trim()) throw new Error('Cần ghi việc khắc phục.');
    if (!owner.trim()) throw new Error('Cần ghi người hoặc đơn vị chịu trách nhiệm.');
    if (!due) throw new Error('Cần chọn hạn sửa.');
    return api.post(`/an-toan/quan-sat/${alert.id}/xac-nhan`, {
      ketQua: 'TAO_TON_TAI',
      ...(ghiChu ? { ghiChu } : {}),
      tonTai: { tieuDe: title.trim(), loai: 'AN_TOAN', mucDo: severity, hanSua: due, nguoiChiuTrachNhiem: owner.trim(), ...(alert.vung ? { viTri: alert.vung.ten.slice(0, 300) } : {}) },
    });
  };
  return (
    <Dialog
      open
      title={MODE_TITLES[mode]}
      onClose={onClose}
      footer={
        <>
          <Button variant="chu" onClick={onClose}>
            Hủy
          </Button>
          <ActionButton variant={mode === 'BAO_SAI' || mode === 'CO_CHAY' ? 'nguy-hiem' : 'chinh'} action={submit} onDone={onDone}>
            {mode === 'BAO_SAI' ? 'Ghi báo sai' : mode === 'BAO_NHAM_KHOI_LUA' ? 'Ghi báo nhầm' : mode === 'CO_CHAY' ? 'Xác nhận có cháy' : 'Xác nhận'}
          </ActionButton>
        </>
      }
    >
      <p>
        <strong>{alert.tenLoai}</strong> · {dateClockText(alert.thoiDiem)} · {alertPlace(alert)}
      </p>
      {mode === 'CO_CHAY' && <Notice tone="cho" passive>{FIRE_DISCLAIMER}</Notice>}
      {mode === 'BAO_SAI' && <p className="ui-chu-phu">Báo sai được đếm vào tỷ lệ báo sai của camera; không tạo tồn tại hay sự cố.</p>}
      {mode === 'BAO_NHAM_KHOI_LUA' && <p className="ui-chu-phu">Báo nhầm được đếm theo camera để quản trị chỉnh độ nhạy trên máy phân tích.</p>}
      {mode === 'SU_CO_SUYT_XAY_RA' && <p className="ui-chu-phu">Phần mềm ghi một sự cố "suýt xảy ra" mức nhẹ vào sổ sự cố an toàn của dự án; người phụ trách an toàn bổ sung chi tiết sau.</p>}
      {mode === 'CHI_GHI_NHAN' && <p className="ui-chu-phu">Cảnh báo được tính là đúng nhưng không tạo tồn tại hay sự cố.</p>}
      {mode === 'TAO_TON_TAI' && (
        <>
          <TextInput label="Việc khắc phục" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
          <SelectInput label="Mức độ" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="NHE">Nhẹ</option>
            <option value="TRUNG_BINH">Trung bình</option>
            <option value="NGHIEM_TRONG">Nghiêm trọng</option>
          </SelectInput>
          <DateInput label="Hạn sửa" value={due} min={vnDate()} onChange={(e) => setDue(e.target.value)} />
          <TextInput label="Người hoặc đơn vị chịu trách nhiệm" value={owner} maxLength={200} onChange={(e) => setOwner(e.target.value)} />
        </>
      )}
      <TextArea label="Ghi chú (không ghi tên người trong ảnh)" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
    </Dialog>
  );
}

function StatsCard({ stats }: { stats: SafetyAlertStats }) {
  const canConfigure = usePermission('CAMERA_CAU_HINH', null);
  const columns: Column<SafetyAlertStats['theoLoai'][number]>[] = [
    { key: 'loai', header: 'Loại cảnh báo', wide: true, render: (r) => r.tenLoai },
    { key: 'cho', header: 'Chờ xác nhận', numeric: true, render: (r) => r.choXacNhan },
    { key: 'xn', header: 'Đã xác nhận', numeric: true, render: (r) => r.xacNhan },
    { key: 'bs', header: 'Báo sai', numeric: true, render: (r) => r.baoSai },
    { key: 'tl', header: 'Tỷ lệ báo sai', numeric: true, render: (r) => (r.tyLeBaoSaiBp === null ? 'Chưa có' : percentText(r.tyLeBaoSaiBp)) },
  ];
  const fireCamColumns: Column<FireFalseAlarmCameraRow>[] = [
    { key: 'cam', header: 'Camera', wide: true, render: (r) => `${r.cameraMa} — ${r.cameraTen}` },
    { key: 'xn', header: 'Có cháy', numeric: true, render: (r) => r.xacNhan },
    { key: 'bs', header: 'Báo nhầm', numeric: true, render: (r) => r.baoSai },
    { key: 'tl', header: 'Tỷ lệ báo nhầm', numeric: true, render: (r) => (r.tyLeBaoSaiBp === null ? 'Chưa có' : percentText(r.tyLeBaoSaiBp)) },
  ];
  return (
    <Card title={`Độ chính xác ${stats.soNgay} ngày gần nhất`}>
      <p className="ui-chu-phu ui-chu-nho">Tỷ lệ báo sai chỉ tính lượt đã xử lý. Tỷ lệ cao thì người cấu hình camera xem lại vùng, ngưỡng; phần mềm không tự tắt cảnh báo.</p>
      <DataTable caption="Độ chính xác theo loại cảnh báo" columns={columns} rows={stats.theoLoai} rowKey={(r) => r.loai} />
      {stats.baoNhamTheoCamera && stats.baoNhamTheoCamera.length > 0 && (
        <DataTable caption="Báo nhầm khói, lửa theo camera" columns={fireCamColumns} rows={stats.baoNhamTheoCamera} rowKey={(r) => r.cameraId ?? r.cameraMa} />
      )}
      {canConfigure && (
        <ButtonLink variant="chu" small href={href('quan-tri/camera')}>
          Xem độ chính xác theo camera (quản trị)
        </ButtonLink>
      )}
    </Card>
  );
}

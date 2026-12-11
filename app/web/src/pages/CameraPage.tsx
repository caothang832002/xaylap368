// M24-6 (docs/57 mục 6.1, 6.3; kiểm thử M24 số 6 phần giao diện): màn hình Camera của dự án — thẻ Tổng quan và thẻ Ảnh tiến độ.
// Giao diện KHÔNG tự tính: số KPI, số xe theo giờ, ảnh nào đúng mốc giờ đều do máy chủ trả về. Camera không nhận diện khuôn mặt;
// ảnh tiến độ là ảnh toàn cảnh, chỉ để tham khảo. Nút đưa ảnh vào nhật ký chỉ đưa ảnh người dùng TỰ CHỌN vào nhật ký nháp (không tự gắn).
// PL-17, PL-70 (dữ liệu cá nhân, giám sát bằng camera): ảnh có người không đi qua màn hình này; chỉ ảnh tiến độ toàn cảnh. Thẻ Đối chiếu (M24-7) ở camera/ReconcileTab.tsx; thẻ Cảnh báo an toàn (M24-7b) ở camera/SafetyAlertsTab.tsx — ảnh minh chứng có người chỉ người có CAMERA_ANH_XEM. Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { AuthImage } from '../camera/AuthImage';
import { NeedsCheckBadge, PeopleChart } from '../camera/PeopleChart';
import { ReconcileTab } from '../camera/ReconcileTab';
import { SafetyAlertsTab } from '../camera/SafetyAlertsTab';
import {
  addDays, CAMERA_STATUS_LABELS, CAMERA_STATUS_TONE, CAMERA_TABS, clockText, dateClockText, dayText, daysBetween, frameDelayMs, groupByDay, hourBars, MAX_RANGE_DAYS, nextFrame, purposeText, slideFrames, SPEEDS, vnDate,
  type CameraOverview, type CameraRow, type ProgressPhoto, type ProgressRange, type CameraTab, type ReconKind,
} from '../camera/model';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextInput, type Column } from '../components/ui';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';

const base = (projectId: string, tab: CameraTab) => `du-an/${projectId}/camera/${tab}`;

/** Trang Camera của dự án. Ai có quyền xem camera của dự án thì xem được cả hai thẻ. */
export function CameraProjectPage({ projectId, tab, sub }: { projectId: string; tab: CameraTab; sub?: ReconKind }) {
  const project = useLoad(() => api.get<{ code: string; name: string }>(`/du-an/${projectId}`), [projectId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: project.data?.code ?? '…', href: href(`du-an/${projectId}`) }, { label: 'Camera' }]} />
      <PageHeader title={`Camera${project.data ? ` — ${project.data.name}` : ''}`} />
      <Notice passive>Camera chỉ đếm xe, đếm người và chụp ảnh toàn cảnh; không nhận diện khuôn mặt. Ảnh và số đếm chỉ để tham khảo, không thay ghi nhận của người làm hiện trường.</Notice>
      <Tabs label="Các phần của màn hình camera" active={tab} items={CAMERA_TABS.map(([code, text]) => ({ id: code, label: text, href: href(base(projectId, code)) }))} />
      {tab === 'tong-quan' && <OverviewTab projectId={projectId} />}
      {tab === 'anh-tien-do' && <ProgressTab projectId={projectId} />}
      {tab === 'doi-chieu' && <ReconcileTab projectId={projectId} kind={sub ?? 'XE_KHO'} />}
      {tab === 'canh-bao-an-toan' && <SafetyAlertsTab projectId={projectId} />}
    </section>
  );
}

// ---------------------------------------------------------------- Tổng quan

export function OverviewTab({ projectId }: { projectId: string }) {
  const [day, setDay] = useState(vnDate());
  const data = useLoad(() => api.get<CameraOverview>(`/camera/tong-quan?duAnId=${projectId}&ngay=${day}`), [projectId, day]);
  return (
    <>
      <div className="cam-hang-loc">
        <DateInput label="Ngày xem số đếm" value={day} max={vnDate()} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>
      <Status state={data}>
        {(overview) => (
          <>
            <KpiRow>
              <Kpi
                label="Camera đang hoạt động"
                value={`${overview.kpi.cameraHoatDong}/${overview.kpi.cameraTong}`}
                tone={overview.kpi.cameraTong === 0 ? 'nhap' : overview.kpi.cameraHoatDong === overview.kpi.cameraTong ? 'dat' : 'cho'}
              />
              <Kpi label="Camera mất tín hiệu" value={overview.kpi.matTinHieu} tone={overview.kpi.matTinHieu > 0 ? 'loi' : 'dat'} />
              <Kpi label="Cảnh báo chờ xác nhận" value={overview.kpi.canhBaoChoXacNhan} tone={overview.kpi.canhBaoChoXacNhan > 0 ? 'cho' : 'dat'} />
              <Kpi label="Đối chiếu chờ xem" value={overview.kpi.doiChieuChoXem} tone={overview.kpi.doiChieuChoXem > 0 ? 'cho' : 'dat'} />
              {overview.kpi.canKiemTra !== undefined && <Kpi label="Camera cần kiểm tra" value={overview.kpi.canKiemTra} tone={overview.kpi.canKiemTra > 0 ? 'cho' : 'dat'} />}
            </KpiRow>
            {(overview.kpi.canKiemTra ?? 0) > 0 && overview.ghiChuCanKiemTra && <Notice>{overview.ghiChuCanKiemTra}</Notice>}
            <Card title="Camera của dự án">
              <CameraTable rows={overview.camera} />
            </Card>
            <Card title={`Số xe qua cổng theo giờ — ${dayText(overview.ngay)}`}>
              <HourChart counts={overview.demXeTheoGio} />
            </Card>
            {overview.demNguoiTheoGio && overview.demNguoiTheoGio.length > 0 && (
              <Card title={`Số người theo giờ — ${dayText(overview.ngay)}`}>
                <PeopleChart cameras={overview.demNguoiTheoGio} note={overview.ghiChuDemNguoi ?? 'Số camera — tham khảo, không thay chấm công.'} />
              </Card>
            )}
          </>
        )}
      </Status>
    </>
  );
}

function CameraTable({ rows }: { rows: CameraRow[] }) {
  const narrow = useNarrow();
  if (rows.length === 0) return <EmptyState title="Dự án chưa có camera." hint="Camera được gắn vào dự án ở phần quản trị camera (người cấu hình camera)." />;
  if (narrow) {
    return (
      <ul className="ui-ds-gon" aria-label="Danh sách camera">
        {rows.map((c) => (
          <li key={c.id}>
            <div className="cam-the-nho">
              {c.anhGanNhat ? <AuthImage attachmentId={c.anhGanNhat.anhId} alt={`Ảnh gần nhất của ${c.ten}`} className="cam-anh-nho" /> : <span className="cam-khung-anh" aria-hidden="true" />}
              <div>
                <strong>{c.ten}</strong> <StatusBadge tone={CAMERA_STATUS_TONE[c.trangThai] ?? 'nhap'}>{CAMERA_STATUS_LABELS[c.trangThai] ?? c.trangThai}</StatusBadge>
                <NeedsCheckBadge value={c.canKiemTra} />
                <div className="ui-chu-phu ui-chu-nho">Tín hiệu lần cuối: {dateClockText(c.coTinHieuGanNhat)}</div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    );
  }
  const columns: Column<CameraRow>[] = [
    {
      key: 'ten', header: 'Camera', wide: true,
      render: (c) => (
        <>
          <strong>{c.ten}</strong>
          <div className="ui-chu-phu ui-chu-nho">
            {c.ma}
            {c.viTri ? ` · ${c.viTri}` : ''}
          </div>
        </>
      ),
    },
    { key: 'muc-dich', header: 'Mục đích', render: (c) => purposeText(c.mucDich) },
    {
      key: 'trang-thai', header: 'Trạng thái',
      render: (c) => (
        <>
          <StatusBadge tone={CAMERA_STATUS_TONE[c.trangThai] ?? 'nhap'}>{CAMERA_STATUS_LABELS[c.trangThai] ?? c.trangThai}</StatusBadge>
          <NeedsCheckBadge value={c.canKiemTra} />
        </>
      ),
    },
    { key: 'tin-hieu', header: 'Có tín hiệu lần cuối', render: (c) => dateClockText(c.coTinHieuGanNhat) },
    {
      key: 'anh', header: 'Ảnh gần nhất',
      render: (c) =>
        c.anhGanNhat ? (
          <div className="cam-the-nho">
            <AuthImage attachmentId={c.anhGanNhat.anhId} alt={`Ảnh gần nhất của ${c.ten}`} className="cam-anh-nho" />
            <span className="ui-chu-phu ui-chu-nho">{dateClockText(c.anhGanNhat.luc)}</span>
          </div>
        ) : (
          '—'
        ),
    },
  ];
  return <DataTable caption="Camera của dự án" columns={columns} rows={rows} rowKey={(c) => c.id} />;
}

/** Biểu đồ cột SVG: mỗi giờ hai cột (xe vào, xe ra), cao theo giá trị lớn nhất trong ngày. */
export function HourChart({ counts }: { counts: { gio: number; vao: number; ra: number }[] }) {
  const { bars, max, tongVao, tongRa } = hourBars(counts);
  const W = 240;
  const H = 100;
  const slot = W / 24;
  const plot = 80;
  if (max === 0) return <EmptyState title="Chưa có số đếm xe trong ngày này." hint="Số đếm có khi camera cổng ra vào đã gửi sự kiện về." />;
  return (
    <div>
      <svg className="cam-bieu-do" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Số xe vào ${tongVao}, số xe ra ${tongRa} trong ngày, theo từng giờ`}>
        {bars.map((b) => (
          <g key={b.gio}>
            <rect className="cam-cot-vao" x={b.gio * slot + 1} width={slot / 2 - 1} y={plot - (b.caoVao * plot) / 100} height={(b.caoVao * plot) / 100}>
              <title>{`${String(b.gio).padStart(2, '0')}:00 — xe vào ${b.vao}`}</title>
            </rect>
            <rect className="cam-cot-ra" x={b.gio * slot + slot / 2} width={slot / 2 - 1} y={plot - (b.caoRa * plot) / 100} height={(b.caoRa * plot) / 100}>
              <title>{`${String(b.gio).padStart(2, '0')}:00 — xe ra ${b.ra}`}</title>
            </rect>
            {b.gio % 3 === 0 && (
              <text x={b.gio * slot + slot / 2} y={plot + 12} textAnchor="middle">
                {String(b.gio).padStart(2, '0')}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="cam-chu-giai">
        <span>Xe vào: {tongVao}</span>
        <span>Xe ra: {tongRa}</span>
        <span>Cao nhất một giờ: {max}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Ảnh tiến độ

const rangeQuery = (projectId: string, from: string, to: string, cameraId: string, moc: string | null) =>
  `/camera/anh-tien-do/khoang?duAnId=${projectId}&tuNgay=${from}&denNgay=${to}${cameraId ? `&cameraId=${cameraId}` : ''}${moc ? `&moc=${encodeURIComponent(moc)}` : ''}`;

function rangeError(from: string, to: string): string | null {
  if (!from || !to) return 'Chọn đủ ngày bắt đầu và ngày kết thúc.';
  if (to < from) return 'Ngày kết thúc không được trước ngày bắt đầu.';
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return 'Khoảng ngày tối đa 6 tháng.';
  return null;
}

export function ProgressTab({ projectId }: { projectId: string }) {
  const today = vnDate();
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [cameraId, setCameraId] = useState('');
  const [open, setOpen] = useState<ProgressPhoto | null>(null);
  const [slides, setSlides] = useState(false);
  const [pickDay, setPickDay] = useState<string | null>(null);
  const error = rangeError(from, to);
  const cameras = useLoad(() => api.get<CameraOverview>(`/camera/tong-quan?duAnId=${projectId}&ngay=${today}`).then((o) => o.camera).catch(() => [] as CameraRow[]), [projectId, today]);
  const photos = useLoad(() => (error ? Promise.resolve(null) : api.get<ProgressRange>(rangeQuery(projectId, from, to, cameraId, null))), [projectId, from, to, cameraId, error]);
  const canPick = usePermission('NHAT_KY_LAP', projectId);
  return (
    <>
      <div className="cam-hang-loc">
        <DateInput label="Từ ngày" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <DateInput label="Đến ngày" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} />
        <SelectInput label="Camera" value={cameraId} onChange={(e) => setCameraId(e.target.value)}>
          <option value="">Mọi camera</option>
          {(cameras.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.ten}
            </option>
          ))}
        </SelectInput>
        <Button variant="phu" onClick={() => setSlides(true)}>
          Tua nhanh tuần
        </Button>
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      {!error && (
        <Status state={photos}>
          {(range) => {
            if (!range) return null;
            const groups = groupByDay(range.anhTienDo);
            if (groups.length === 0) return <EmptyState title="Chưa có ảnh tiến độ trong khoảng ngày này." hint="Ảnh do camera chụp theo lịch rồi gửi về; thử mở rộng khoảng ngày." />;
            return (
              <>
                {range.catBot && <Notice tone="cho">Có quá nhiều ảnh nên chỉ hiện {range.soAnh} ảnh đầu; hãy thu hẹp khoảng ngày hoặc chọn một camera.</Notice>}
                {groups.map((g) => (
                  <section key={g.ngay} aria-label={`Ảnh ngày ${dayText(g.ngay)}`}>
                    <h3 className="cam-ngay">
                      {dayText(g.ngay)}{' '}
                      {canPick && (
                        <Button variant="chu" small onClick={() => setPickDay(g.ngay)}>
                          Đưa vào nhật ký ngày này
                        </Button>
                      )}
                    </h3>
                    <ul className="cam-luoi">
                      {g.anh.map((p) => (
                        <li key={p.suKienId}>
                          <Button variant="chu" className="cam-nut-anh" aria-label={`Mở lớn ảnh ${p.tenCamera ?? p.maCamera ?? 'camera'} lúc ${clockText(p.luc)}`} onClick={() => setOpen(p)}>
                            <AuthImage attachmentId={p.anhId} alt={`${p.tenCamera ?? p.maCamera ?? 'Camera'} lúc ${clockText(p.luc)}`} />
                          </Button>
                          <span className="ui-chu-nho">
                            {p.tenCamera ?? p.maCamera ?? 'Camera'} · {clockText(p.luc)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </>
            );
          }}
        </Status>
      )}
      <Dialog open={open !== null} title={open ? `${open.tenCamera ?? open.maCamera ?? 'Camera'} — ${dayText(open.ngay)} ${clockText(open.luc)}` : ''} onClose={() => setOpen(null)}>
        {open && <AuthImage attachmentId={open.anhId} alt={`Ảnh lớn ${open.tenCamera ?? open.maCamera ?? ''} lúc ${clockText(open.luc)}`} />}
      </Dialog>
      {slides && <SlideshowDialog projectId={projectId} cameras={cameras.data ?? []} initialFrom={addDays(today, -6)} initialTo={today} onClose={() => setSlides(false)} />}
      {pickDay && <PickDialog projectId={projectId} day={pickDay} photos={(photos.data?.anhTienDo ?? []).filter((p) => p.ngay === pickDay)} onClose={() => setPickDay(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- Trình chiếu tua nhanh

/** Mốc giờ "mọi ảnh" thay cho một giờ cố định. */
const ALL_PHOTOS = 'TAT_CA';

export function SlideshowDialog({ projectId, cameras, initialFrom, initialTo, onClose }: { projectId: string; cameras: CameraRow[]; initialFrom: string; initialTo: string; onClose: () => void }) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [cameraId, setCameraId] = useState('');
  const [moc, setMoc] = useState('11:00');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const error = rangeError(from, to);
  const mocValid = moc === ALL_PHOTOS || /^([01]\d|2[0-3]):[0-5]\d$/.test(moc);
  const data = useLoad(
    () => (error || !mocValid ? Promise.resolve(null) : api.get<ProgressRange>(rangeQuery(projectId, from, to, cameraId, moc === ALL_PHOTOS ? null : moc))),
    [projectId, from, to, cameraId, moc, error, mocValid],
  );
  const frames = useMemo(() => slideFrames(data.data?.anhTienDo ?? []), [data.data]);
  // Đổi điều kiện lọc thì về khung đầu và dừng.
  const key = `${from}|${to}|${cameraId}|${moc}`;
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      setIndex(0);
      setPlaying(false);
    }
  }, [key]);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const next = nextFrame(index, frames.length);
      if (next === null) setPlaying(false);
      else setIndex(next);
    }, frameDelayMs(speed));
    return () => clearTimeout(timer);
  }, [playing, index, speed, frames.length]);
  const current = frames[index] ?? null;
  const upcoming = frames[index + 1] ?? null;
  return (
    <Dialog open title="Tua nhanh ảnh tiến độ" onClose={onClose}>
      <div className="cam-trinh-chieu">
        <div className="cam-hang-loc">
          <DateInput label="Từ ngày" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          <DateInput label="Đến ngày" value={to} min={from} max={vnDate()} onChange={(e) => e.target.value && setTo(e.target.value)} />
          <SelectInput label="Camera" value={cameraId} onChange={(e) => setCameraId(e.target.value)}>
            <option value="">Mọi camera</option>
            {cameras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.ten}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Mốc giờ" type="time" value={moc === ALL_PHOTOS ? '' : moc} disabled={moc === ALL_PHOTOS} onChange={(e) => setMoc(e.target.value || '11:00')} />
          <CheckInput checked={moc === ALL_PHOTOS} onChange={(e) => setMoc(e.target.checked ? ALL_PHOTOS : '11:00')}>
            Mọi ảnh trong khoảng ngày (không chọn mốc giờ)
          </CheckInput>
        </div>
        {error && <Notice tone="loi">{error}</Notice>}
        {!error && (
          <Status state={data}>
            {() =>
              !current ? (
                <EmptyState title="Không có ảnh nào khớp." hint="Thử mốc giờ khác, chọn mọi ảnh hoặc mở rộng khoảng ngày." />
              ) : (
                <>
                  <p role="status" aria-live="polite">
                    {current.tenCamera ?? current.maCamera ?? 'Camera'} — {dayText(current.ngay)} {clockText(current.luc)} · ảnh {index + 1}/{frames.length}
                  </p>
                  <AuthImage attachmentId={current.anhId} alt={`Khung ${index + 1}: ${current.tenCamera ?? current.maCamera ?? 'camera'} ${dayText(current.ngay)} ${clockText(current.luc)}`} />
                  {upcoming && (
                    // Tải trước ảnh kế tiếp cho mượt; không hiện.
                    <div hidden>
                      <AuthImage attachmentId={upcoming.anhId} alt="" />
                    </div>
                  )}
                  <div className="cam-dieu-khien">
                    <Button onClick={() => (index >= frames.length - 1 && !playing ? (setIndex(0), setPlaying(true)) : setPlaying(!playing))}>{playing ? 'Dừng' : 'Phát'}</Button>
                    <SelectInput label="Tốc độ (ảnh/giây)" value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value))}>
                      {SPEEDS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                  <input
                    className="cam-thanh-thoi-gian"
                    type="range"
                    aria-label="Thanh thời gian"
                    min={0}
                    max={Math.max(0, frames.length - 1)}
                    value={index}
                    onChange={(e) => {
                      setPlaying(false);
                      setIndex(Number(e.target.value));
                    }}
                  />
                </>
              )
            }
          </Status>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Đưa ảnh vào nhật ký (người dùng chọn, không tự gắn)

interface DraftDiary {
  id: string;
  date: string;
  shift: string;
  shiftCode?: string | null;
  status: string;
}

function PickDialog({ projectId, day, photos, onClose }: { projectId: string; day: string; photos: ProgressPhoto[]; onClose: () => void }) {
  const drafts = useLoad(() => api.get<DraftDiary[]>(`/du-an/${projectId}/nhat-ky?cuaToi=true&trangThai=NHAP&tuNgay=${day}&denNgay=${day}`), [projectId, day]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [diaryId, setDiaryId] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const list = drafts.data ?? [];
  const target = diaryId || list[0]?.id || '';
  return (
    <Dialog
      open
      title={`Đưa ảnh vào nhật ký ngày ${dayText(day)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="chu" onClick={onClose}>
            Đóng
          </Button>
          <ActionButton
            action={async () => {
              if (!target) throw new Error('Chưa có nhật ký nháp của bạn cho ngày này.');
              if (chosen.length === 0) throw new Error('Hãy chọn ít nhất một ảnh.');
              for (const anhId of chosen) await api.post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: target, anhId });
              return chosen.length;
            }}
            onDone={(n) => setDone(`Đã đưa ${String(n)} ảnh vào nhật ký nháp. Mở nhật ký để xem lại trước khi gửi xác nhận.`)}
          >
            Đưa vào nhật ký
          </ActionButton>
        </>
      }
    >
      <Status state={drafts}>
        {() =>
          list.length === 0 ? (
            <Notice tone="cho">
              Bạn chưa có nhật ký nháp cho ngày này. Hãy <a href={href(`du-an/${projectId}/nhat-ky/lap`)}>lập và lưu nháp nhật ký</a> trước, rồi quay lại chọn ảnh. Phần mềm không tự gắn ảnh camera vào nhật ký.
            </Notice>
          ) : (
            <>
              {list.length > 1 && (
                <SelectInput label="Nhật ký nháp" value={target} onChange={(e) => setDiaryId(e.target.value)}>
                  {list.map((d) => (
                    <option key={d.id} value={d.id}>
                      {dayText(d.date.slice(0, 10))} · {d.shiftCode ?? d.shift}
                    </option>
                  ))}
                </SelectInput>
              )}
              <p className="ui-chu-phu">Chọn ảnh muốn đưa vào nhật ký (mặc định không chọn ảnh nào):</p>
              <ul className="cam-luoi">
                {photos.map((p) => (
                  <li key={p.suKienId}>
                    <AuthImage attachmentId={p.anhId} alt={`${p.tenCamera ?? p.maCamera ?? 'Camera'} lúc ${clockText(p.luc)}`} />
                    <CheckInput checked={chosen.includes(p.anhId)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.anhId] : chosen.filter((x) => x !== p.anhId))}>
                      {p.tenCamera ?? p.maCamera ?? 'Camera'} · {clockText(p.luc)}
                    </CheckInput>
                  </li>
                ))}
              </ul>
            </>
          )
        }
      </Status>
      {done && <Notice tone="dat">{done}</Notice>}
      <ButtonLink variant="chu" href={href(`du-an/${projectId}/nhat-ky`)}>
        Về danh sách nhật ký
      </ButtonLink>
    </Dialog>
  );
}

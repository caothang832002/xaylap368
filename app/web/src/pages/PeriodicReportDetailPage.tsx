// M20-5 (docs/53 mục 4.7, 6.2; kiểm thử 15 phần báo cáo): lập, nộp, xem, nhận xét và trả lại một kỳ báo cáo định kỳ.
// - Phần tự động hiện với mốc "Tính lúc …" hoặc "Đã chụp lúc …"; tiền che theo quyền người xem (`daChe`).
// - Lưu nháp và nộp khi mất mạng: giữ trong hàng đợi máy (`PeriodicReportQueue`), tự gửi khi có mạng trở lại.
// - Bố cục 390px: dòng kế hoạch kỳ sau xếp dọc (`ui-dong-lap` + `ui-luoi-o`), thanh nút lưu cố định cuối màn hình (`FormActions`).
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, downloadFile } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import {
  Breadcrumb,
  Button,
  Card,
  Collapsible,
  DataTable,
  DateInput,
  Dialog,
  Field,
  FormActions,
  Kpi,
  KpiRow,
  Notice,
  PageHeader,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
  type Column,
} from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import { TASK_PRIORITY_LABELS, type MeView, type WorkPerson } from '../work/model';
import {
  formatDateTimeVn,
  missingRequiredSections,
  REPORT_COMMENT_KIND_LABELS,
  REPORT_CYCLE_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_SUBJECT_LABELS,
  reportStatusTone,
  type PlanItemPayload,
  type PlanItemView,
  type ReportDetail,
} from '../work/periodic-report-model';
import { WeeklySummaryCard } from './WeeklySummaryCard';
import {
  periodicReportQueue,
  startPeriodicReportAutoSync,
  type PeriodicReportLocalDraft,
  type PeriodicReportQueue,
} from '../work/periodic-report-queue';
import { AutoSectionCard } from '../work/PeriodicReportSections';

interface PlanRowDraft {
  localKey: string;
  id?: string;
  phanId: string;
  tieuDe: string;
  moTa: string;
  nguoiThucHienId: string;
  han: string;
  uuTien: 'THAP' | 'BINH_THUONG' | 'CAO' | 'KHAN';
  duAnId: string;
  viecDaTaoId?: string | null;
}

function toPlanRows(report: ReportDetail): PlanRowDraft[] {
  const rows: PlanRowDraft[] = [];
  for (const sec of report.phan) {
    if (sec.loai !== 'KE_HOACH_KY_SAU') continue;
    for (const item of sec.keHoachKySau ?? []) {
      rows.push({
        localKey: item.id,
        id: item.id,
        phanId: sec.id,
        tieuDe: item.tieuDe,
        moTa: item.moTa ?? '',
        nguoiThucHienId: item.nguoiThucHienId,
        han: item.han.slice(0, 10),
        uuTien: item.uuTien ?? 'BINH_THUONG',
        duAnId: item.duAnId ?? '',
        viecDaTaoId: item.viecDaTaoId ?? null,
      });
    }
  }
  return rows;
}

function toPlanRowsFromLocal(items: readonly PlanItemPayload[], existing: readonly PlanRowDraft[]): PlanRowDraft[] {
  const existingTaskMap = new Map(existing.filter((r) => r.id).map((r) => [r.id as string, r.viecDaTaoId ?? null]));
  return items.map((item, idx) => ({
    localKey: item.id ?? `local-${idx}-${item.phanId}`,
    id: item.id,
    phanId: item.phanId,
    tieuDe: item.tieuDe,
    moTa: item.moTa ?? '',
    nguoiThucHienId: item.nguoiThucHienId,
    han: item.han.slice(0, 10),
    uuTien: item.uuTien ?? 'BINH_THUONG',
    duAnId: item.duAnId ?? '',
    viecDaTaoId: item.id ? (existingTaskMap.get(item.id) ?? null) : null,
  }));
}

function toManualMap(report: ReportDetail): Record<string, string> {
  const map: Record<string, string> = {};
  for (const sec of report.phan) {
    if (sec.loai === 'VIET_TAY') map[sec.id] = sec.noiDungVietTay ?? '';
  }
  return map;
}

interface FormContent {
  manual: Record<string, string>;
  plan: PlanRowDraft[];
}

const sameContent = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Nội dung nạp vào form: dữ liệu máy chủ, chồng nháp còn trong máy của đúng người lập (nếu còn được sửa). */
function loadFormContent(report: ReportDetail, ownerId: string | null, queue: PeriodicReportQueue): FormContent & { saved: PeriodicReportLocalDraft | null } {
  const manual = toManualMap(report);
  const plan = toPlanRows(report);
  const saved = ownerId && report.coTheSua ? queue.get(ownerId, report.id) : null;
  if (!saved) return { manual, plan, saved: null };
  return { manual: { ...manual, ...saved.noiDungVietTay }, plan: toPlanRowsFromLocal(saved.keHoachKySau, plan), saved };
}

function buildPlanPayload(rows: readonly PlanRowDraft[]): { items: PlanItemPayload[]; error: string | null } {
  const items: PlanItemPayload[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const hasAny = r.tieuDe.trim() || r.moTa.trim() || r.nguoiThucHienId || r.han;
    if (!hasAny) continue;
    if (!r.tieuDe.trim()) return { items: [], error: `Dòng kế hoạch ${i + 1}: phải ghi tiêu đề việc.` };
    if (!r.nguoiThucHienId) return { items: [], error: `Dòng kế hoạch "${r.tieuDe.trim()}": phải chọn người thực hiện.` };
    if (!r.han) return { items: [], error: `Dòng kế hoạch "${r.tieuDe.trim()}": phải chọn hạn hoàn thành.` };
    items.push({
      ...(r.id ? { id: r.id } : {}),
      phanId: r.phanId,
      tieuDe: r.tieuDe.trim(),
      ...(r.moTa.trim() ? { moTa: r.moTa.trim() } : {}),
      nguoiThucHienId: r.nguoiThucHienId,
      han: r.han,
      uuTien: r.uuTien,
      ...(r.duAnId ? { duAnId: r.duAnId } : {}),
    });
  }
  return { items, error: null };
}

export function PeriodicReportDetailPage({
  id,
  queue = periodicReportQueue,
}: {
  id: string;
  queue?: PeriodicReportQueue;
}) {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  const reportState = useLoad(() => api.get<ReportDetail>(`/bao-cao-dinh-ky/${id}`), [id]);
  const people = useLoad(() => api.get<WorkPerson[]>('/cong-viec/nguoi').catch(() => [] as WorkPerson[]), []);
  const projects = useLoad(
    () => api.get<{ id: string; code: string; name: string }[]>('/du-an').catch(() => [] as { id: string; code: string; name: string }[]),
    [],
  );
  // M20-5b: chờ biết người đăng nhập rồi mới mở form. Nếu form mở trước, lúc có mã người dùng phần nạp nháp
  // trong máy chạy lại và xóa chữ vừa gõ. Không tải được người dùng (mất mạng) thì vẫn mở form như cũ.
  const waitingForUser = me.loading && !me.data && !reportState.error;
  const formState = waitingForUser ? { ...reportState, data: null, loading: true } : reportState;

  return (
    <section>
      <Breadcrumb items={[{ label: 'Báo cáo định kỳ', href: href('bao-cao-dinh-ky') }, { label: reportState.data ? `${reportState.data.tenMau} (${reportState.data.maKy})` : 'Chi tiết' }]} />
      <Status state={formState}>
        {(report) => (
          <ReportDetailView
            report={report}
            ownerId={me.data?.id ?? null}
            people={people.data ?? []}
            projects={projects.data ?? []}
            queue={queue}
            reload={reportState.reload}
          />
        )}
      </Status>
    </section>
  );
}

function ReportDetailView({
  report,
  ownerId,
  people,
  projects,
  queue,
  reload,
}: {
  report: ReportDetail;
  ownerId: string | null;
  people: WorkPerson[];
  projects: { id: string; code: string; name: string }[];
  queue: PeriodicReportQueue;
  reload: () => void;
}) {
  const [first] = useState(() => loadFormContent(report, ownerId, queue));
  const [manual, setManual] = useState<Record<string, string>>(first.manual);
  const [planRows, setPlanRows] = useState<PlanRowDraft[]>(first.plan);
  const [localDraft, setLocalDraft] = useState<PeriodicReportLocalDraft | null>(first.saved);
  // Nguồn đang hiện trên form và nội dung đã cất gần nhất (máy chủ hoặc nháp trong máy), để biết chữ nào còn gõ dở.
  const [source, setSource] = useState({ report, ownerId, queue });
  const [stored, setStored] = useState<FormContent>({ manual: first.manual, plan: first.plan });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'dat' | 'cho' | 'loi'; text: string } | null>(null);

  // Tệp đính kèm
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Hộp thoại xem / trả lại
  const [viewOpen, setViewOpen] = useState(false);
  const [viewNote, setViewNote] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Nhận xét
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  // Báo cáo tải lại (đính kèm tệp, nhận xét, tự gửi nháp…) hoặc có nháp trong máy: nạp dữ liệu mới vào form.
  // M20-7d: làm ngay trong lượt vẽ (không dùng useEffect, vì effect chạy sau khi form đã hiện nên xóa mất chữ gõ sớm),
  // và giữ phần người lập đang gõ dở, chưa cất.
  if (source.report !== report || source.ownerId !== ownerId || source.queue !== queue) {
    const next = loadFormContent(report, ownerId, queue);
    const canKeep = report.coTheSua && source.report.id === report.id;
    setSource({ report, ownerId, queue });
    setStored({ manual: next.manual, plan: next.plan });
    setLocalDraft(next.saved);
    if (!canKeep || sameContent(manual, stored.manual)) setManual(next.manual);
    if (!canKeep || sameContent(planRows, stored.plan)) setPlanRows(next.plan);
  }

  // Theo dõi hàng đợi và tự gửi khi trình duyệt báo có mạng trở lại.
  useEffect(() => {
    if (!ownerId) return undefined;
    const refreshLocal = () => setLocalDraft(queue.get(ownerId, report.id));
    const unsub = queue.subscribe(refreshLocal);
    const stop = startPeriodicReportAutoSync(queue, ownerId, (outcomes) => {
      const hit = outcomes.find((o) => o.baoCaoId === report.id);
      if (!hit) return;
      if (hit.ketQua === 'DA_GUI') {
        setMessage({
          tone: 'dat',
          text: hit.daNop
            ? 'Đã tự động nộp báo cáo từ nháp lưu trong máy lên máy chủ.'
            : 'Đã tự động gửi nháp báo cáo lưu trong máy lên máy chủ.',
        });
        reload();
      } else if (hit.ketQua === 'LOI') {
        setMessage({ tone: 'loi', text: `Máy chủ từ chối nháp lưu trong máy: ${hit.thongBao}` });
      }
    });
    return () => {
      unsub();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, report.id, queue]);

  const saveOrSubmit = async (submit: boolean) => {
    setMessage(null);
    const { items: planPayload, error: planErr } = buildPlanPayload(planRows);
    if (planErr) {
      setMessage({ tone: 'loi', text: planErr });
      return;
    }
    if (submit) {
      const missing = missingRequiredSections(report.phan, manual, planPayload);
      if (missing.length > 0) {
        setMessage({ tone: 'loi', text: `Chưa điền đủ các phần bắt buộc: ${missing.join(', ')}.` });
        return;
      }
    }

    const payload = { noiDungVietTay: manual, keHoachKySau: planPayload };
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    const saveLocally = () => {
      const uid = ownerId ?? report.nguoiLap?.id ?? '';
      if (!uid) {
        setMessage({ tone: 'loi', text: 'Không xác định được người lập để lưu nháp trong máy.' });
        return;
      }
      queue.save({
        baoCaoId: report.id,
        nguoiLapId: uid,
        tenMau: report.tenMau,
        maKy: report.maKy,
        noiDungVietTay: manual,
        keHoachKySau: planPayload,
        nopKhiCoMang: submit,
      });
      setStored({ manual, plan: planRows });
      setMessage({
        tone: 'cho',
        text: submit
          ? 'Đang mất mạng — đã lưu bản chờ nộp trong máy. Phần mềm sẽ tự nộp lên máy chủ khi có mạng.'
          : 'Đang mất mạng — đã lưu nháp trong máy. Phần mềm sẽ tự gửi lên máy chủ khi có mạng.',
      });
    };

    if (isOffline) {
      saveLocally();
      return;
    }

    setBusy(true);
    try {
      if (submit) {
        await api.post(`/bao-cao-dinh-ky/${report.id}/nop`, payload);
      } else {
        await api.put(`/bao-cao-dinh-ky/${report.id}`, payload);
      }
      if (ownerId) queue.remove(ownerId, report.id);
      setStored({ manual, plan: planRows });
      setMessage({ tone: 'dat', text: submit ? 'Đã nộp báo cáo định kỳ.' : 'Đã lưu nháp lên máy chủ.' });
      reload();
    } catch (e) {
      if (!(e instanceof ApiError)) {
        saveLocally();
      } else {
        setMessage({ tone: 'loi', text: errorText(e) });
      }
    } finally {
      setBusy(false);
    }
  };

  const addPlanRow = (sectionId: string) => {
    setPlanRows((prev) => [
      ...prev,
      {
        localKey: `new-${Date.now()}-${prev.length}`,
        phanId: sectionId,
        tieuDe: '',
        moTa: '',
        nguoiThucHienId: report.nguoiLap?.id ?? ownerId ?? '',
        han: '',
        uuTien: 'BINH_THUONG',
        duAnId: report.duAnId ?? '',
      },
    ]);
  };

  const updatePlanRow = (localKey: string, patch: Partial<PlanRowDraft>) => {
    setPlanRows((prev) => prev.map((r) => (r.localKey === localKey ? { ...r, ...patch } : r)));
  };

  const removePlanRow = (localKey: string) => {
    setPlanRows((prev) => prev.filter((r) => r.localKey !== localKey));
  };

  const uploadAttachment = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setUploadError('Chọn một tệp trước khi tải lên.');
      return;
    }
    setUploadBusy(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append('tep', file, file.name);
      await api.upload(`/bao-cao-dinh-ky/${report.id}/tep`, form);
      if (fileRef.current) fileRef.current.value = '';
      reload();
    } catch (e) {
      setUploadError(errorText(e));
    } finally {
      setUploadBusy(false);
    }
  };

  const confirmViewed = async () => {
    setDialogBusy(true);
    setDialogError(null);
    try {
      await api.post(`/bao-cao-dinh-ky/${report.id}/xem`, viewNote.trim() ? { nhanXet: viewNote.trim() } : {});
      setViewOpen(false);
      setViewNote('');
      reload();
    } catch (e) {
      setDialogError(errorText(e));
    } finally {
      setDialogBusy(false);
    }
  };

  const confirmReturn = async () => {
    if (!returnReason.trim()) {
      setDialogError('Phải ghi lý do trả lại báo cáo.');
      return;
    }
    setDialogBusy(true);
    setDialogError(null);
    try {
      await api.post(`/bao-cao-dinh-ky/${report.id}/tra-lai`, { lyDo: returnReason.trim() });
      setReturnOpen(false);
      setReturnReason('');
      reload();
    } catch (e) {
      setDialogError(errorText(e));
    } finally {
      setDialogBusy(false);
    }
  };

  const sendComment = async () => {
    if (!commentText.trim()) {
      setCommentError('Phải ghi nội dung nhận xét.');
      return;
    }
    setCommentBusy(true);
    setCommentError(null);
    try {
      await api.post(`/bao-cao-dinh-ky/${report.id}/nhan-xet`, { noiDung: commentText.trim() });
      setCommentText('');
      reload();
    } catch (e) {
      setCommentError(errorText(e));
    } finally {
      setCommentBusy(false);
    }
  };

  const planColumns: Column<PlanItemView>[] = [
    { key: 'tieuDe', header: 'Việc dự kiến kỳ sau', wide: true, render: (p) => p.tieuDe },
    { key: 'nguoi', header: 'Người thực hiện', render: (p) => p.nguoiThucHien || '—' },
    { key: 'han', header: 'Hạn', render: (p) => formatDate(p.han) },
    { key: 'uuTien', header: 'Ưu tiên', render: (p) => TASK_PRIORITY_LABELS[p.uuTien ?? 'BINH_THUONG'] ?? p.uuTien ?? 'Bình thường' },
    {
      key: 'viec',
      header: 'Việc đã tạo',
      render: (p) => (p.viecDaTaoId ? <a href={href(`cong-viec/${p.viecDaTaoId}`)}>Mở việc</a> : 'Chưa tạo'),
    },
  ];

  return (
    <>
      <PageHeader
        title={`${report.tenMau} — ${report.maKy}`}
        status={
          <>
            <StatusBadge tone={reportStatusTone(report.trangThai)}>
              {REPORT_STATUS_LABELS[report.trangThai] ?? report.trangThai}
            </StatusBadge>{' '}
            {report.nopTre && <StatusBadge tone="loi">Nộp trễ</StatusBadge>}
          </>
        }
        actions={
          <div className="ui-thanh">
            {report.coTheXem && (
              <Button onClick={() => { setDialogError(null); setViewOpen(true); }}>
                Xác nhận đã xem
              </Button>
            )}
            {report.coTheTraLai && (
              <Button variant="nguy-hiem" onClick={() => { setDialogError(null); setReturnOpen(true); }}>
                Trả lại
              </Button>
            )}
          </div>
        }
      >
        <p className="ui-chu-phu">
          {REPORT_SUBJECT_LABELS[report.doiTuong] ?? report.doiTuong}: <strong>{report.tenDoiTuong || '—'}</strong> · Kỳ{' '}
          {formatDate(report.tuNgay)} – {formatDate(report.denNgay)} ({REPORT_CYCLE_LABELS[report.chuKy] ?? report.chuKy}) · Người lập:{' '}
          <strong>{report.nguoiLap?.hoTen ?? '—'}</strong>
        </p>
      </PageHeader>

      {report.trangThai === 'TRA_LAI' && report.lyDoTraLai && (
        <Notice tone="loi" title={`Báo cáo bị trả lại${report.nguoiTraLai ? ` bởi ${report.nguoiTraLai.hoTen}` : ''}`}>
          {report.lyDoTraLai}
          {report.traLaiLuc ? ` (${formatDateTimeVn(report.traLaiLuc)})` : ''}. Sửa nội dung rồi nộp lại; thời điểm nộp lần đầu vẫn được giữ để tính trễ.
        </Notice>
      )}

      {localDraft && (
        <Notice
          tone={localDraft.trangThai === 'LOI' ? 'loi' : 'cho'}
          title={localDraft.trangThai === 'LOI' ? 'Nháp trong máy bị máy chủ từ chối' : 'Đang có nháp lưu trong máy'}
        >
          <div>
            Lưu trong máy lúc {formatDateTimeVn(localDraft.capNhatLuc)} ({localDraft.nopKhiCoMang ? 'chờ nộp khi có mạng' : 'chờ lưu nháp khi có mạng'}).
            {localDraft.loi && ` Lý do: ${localDraft.loi}`}
          </div>
          {ownerId && (
            <div className="ui-thanh">
              <Button
                variant="phu"
                small
                onClick={async () => {
                  queue.retry(ownerId, report.id);
                  const outcomes = await queue.sync(ownerId);
                  const hit = outcomes.find((o) => o.baoCaoId === report.id);
                  if (hit?.ketQua === 'DA_GUI') {
                    setMessage({ tone: 'dat', text: hit.daNop ? 'Đã nộp báo cáo lên máy chủ.' : 'Đã gửi nháp lên máy chủ.' });
                    reload();
                  } else if (hit?.ketQua === 'CHO_MANG') {
                    setMessage({ tone: 'cho', text: 'Chưa kết nối được máy chủ. Nháp vẫn giữ trong máy.' });
                  } else if (hit?.ketQua === 'LOI') {
                    setMessage({ tone: 'loi', text: hit.thongBao });
                  }
                }}
              >
                Gửi ngay
              </Button>
              <Button
                variant="chu"
                small
                onClick={() => {
                  queue.remove(ownerId, report.id);
                  setManual(toManualMap(report));
                  setPlanRows(toPlanRows(report));
                  setStored({ manual: toManualMap(report), plan: toPlanRows(report) });
                  setMessage({ tone: 'dat', text: 'Đã bỏ nháp trong máy và lấy lại bản trên máy chủ.' });
                }}
              >
                Bỏ nháp trong máy
              </Button>
            </div>
          )}
        </Notice>
      )}

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <KpiRow>
        <Kpi label="Hạn nộp" value={formatDateTimeVn(report.hanNop)} tone={report.nopTre ? 'loi' : 'tin'} />
        <Kpi
          label="Thời điểm nộp"
          value={report.nopLuc ? formatDateTimeVn(report.nopLuc) : 'Chưa nộp'}
          note={report.nopLanDauLuc && report.nopLanDauLuc !== report.nopLuc ? `Lần đầu: ${formatDateTimeVn(report.nopLanDauLuc)}` : undefined}
          tone={report.nopTre ? 'loi' : report.nopLuc ? 'dat' : 'cho'}
        />
        <Kpi
          label="Người nhận xem"
          value={report.xemLuc ? formatDateTimeVn(report.xemLuc) : 'Chưa xem'}
          note={report.nguoiXem?.hoTen}
          tone={report.xemLuc ? 'dat' : 'nhap'}
        />
        <Kpi
          label="Số lần trả lại"
          value={report.soLanTraLai}
          tone={report.soLanTraLai > 0 ? 'cho' : 'dat'}
        />
      </KpiRow>

      <WeeklySummaryCard report={report} ownerId={ownerId} onSaved={reload} />

      {report.thamKhaoDonVi.length > 0 && (
        <Collapsible title={`Tham khảo báo cáo cá nhân trong đơn vị (${report.thamKhaoDonVi.length})`}>
          <p className="ui-chu-phu ui-chu-nho">
            Phần viết tay của các báo cáo cá nhân đã nộp cùng kỳ trong đơn vị (chỉ để tham khảo khi tổng hợp).
          </p>
          <div className="ui-ds-the">
            {report.thamKhaoDonVi.map((item) => (
              <Card key={item.baoCaoId} title={`${item.nguoiLap} — ${item.tenMau} (${item.maKy})`}>
                <p className="ui-chu-phu ui-chu-nho">
                  Nộp lúc {formatDateTimeVn(item.nopLuc)} {item.nopTre ? '· Nộp trễ' : ''}
                </p>
                {item.phanVietTay.map((sec) => (
                  <div key={sec.phanId} className="ui-dong-lap">
                    <strong>{sec.tieuDe}</strong>
                    <p className="ui-giu-dong">{sec.noiDung || '—'}</p>
                  </div>
                ))}
              </Card>
            ))}
          </div>
        </Collapsible>
      )}

      {report.phan.map((sec) => {
        if (sec.loai === 'VIEC_TRONG_KY' || sec.loai === 'CHI_TIEU' || sec.loai === 'SO_LIEU_DU_AN') {
          return (
            <AutoSectionCard
              key={sec.id}
              title={sec.tieuDe}
              data={sec.duLieuTuDong}
              calculatedAt={report.tinhSoLieuLuc}
              snapshot={report.daChupSoLieu}
            />
          );
        }

        if (sec.loai === 'VIET_TAY') {
          return (
            <Card key={sec.id} title={`${sec.tieuDe}${sec.batBuoc ? ' *' : ''}`}>
              {report.coTheSua ? (
                <TextArea
                  label={sec.tieuDe}
                  required={sec.batBuoc}
                  hint={sec.goiY ?? undefined}
                  rows={4}
                  value={manual[sec.id] ?? ''}
                  onChange={(e) => setManual((prev) => ({ ...prev, [sec.id]: e.target.value }))}
                />
              ) : (
                <>
                  {sec.goiY && <p className="ui-chu-phu ui-chu-nho">{sec.goiY}</p>}
                  <p className="ui-giu-dong">{sec.noiDungVietTay?.trim() ? sec.noiDungVietTay : 'Chưa có nội dung.'}</p>
                </>
              )}
            </Card>
          );
        }

        // KE_HOACH_KY_SAU
        const rowsForSection = planRows.filter((r) => r.phanId === sec.id);
        return (
          <Card
            key={sec.id}
            title={`${sec.tieuDe}${sec.batBuoc ? ' *' : ''}`}
            actions={
              report.coTheSua ? (
                <Button variant="phu" small onClick={() => addPlanRow(sec.id)}>
                  Thêm dòng kế hoạch
                </Button>
              ) : undefined
            }
          >
            {sec.goiY && <p className="ui-chu-phu ui-chu-nho">{sec.goiY}</p>}
            {report.coTheSua ? (
              <>
                <p className="ui-chu-phu ui-chu-nho">
                  Khi nộp báo cáo, mỗi dòng kế hoạch chưa tạo việc sẽ tự tạo thành một việc (nguồn Báo cáo) cho người thực hiện.
                </p>
                {rowsForSection.length === 0 ? (
                  <p className="ui-chu-phu">Chưa có dòng kế hoạch nào. Bấm "Thêm dòng kế hoạch" để nhập.</p>
                ) : (
                  rowsForSection.map((row, index) => (
                    <div key={row.localKey} className="ui-dong-lap">
                      <div className="ui-thanh">
                        <strong>Dòng kế hoạch #{index + 1}</strong>
                        {row.viecDaTaoId ? (
                          <a href={href(`cong-viec/${row.viecDaTaoId}`)}>Đã tạo việc</a>
                        ) : (
                          <Button variant="chu" small onClick={() => removePlanRow(row.localKey)}>
                            Xóa dòng
                          </Button>
                        )}
                      </div>
                      <div className="ui-luoi-o">
                        <TextInput
                          label={`Tiêu đề việc #${index + 1}`}
                          required
                          value={row.tieuDe}
                          onChange={(e) => updatePlanRow(row.localKey, { tieuDe: e.target.value })}
                        />
                        <SelectInput
                          label={`Người thực hiện #${index + 1}`}
                          required
                          value={row.nguoiThucHienId}
                          onChange={(e) => updatePlanRow(row.localKey, { nguoiThucHienId: e.target.value })}
                        >
                          <option value="">Chọn người thực hiện</option>
                          {people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.hoTen}{p.tenDonVi ? ` — ${p.tenDonVi}` : ''}
                            </option>
                          ))}
                        </SelectInput>
                        <DateInput
                          label={`Hạn hoàn thành #${index + 1}`}
                          required
                          value={row.han}
                          onChange={(e) => updatePlanRow(row.localKey, { han: e.target.value })}
                        />
                        <SelectInput
                          label={`Ưu tiên #${index + 1}`}
                          value={row.uuTien}
                          onChange={(e) => updatePlanRow(row.localKey, { uuTien: e.target.value as PlanRowDraft['uuTien'] })}
                        >
                          {Object.entries(TASK_PRIORITY_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>{v}</option>
                          ))}
                        </SelectInput>
                        <SelectInput
                          label={`Dự án gắn kèm #${index + 1}`}
                          value={row.duAnId}
                          onChange={(e) => updatePlanRow(row.localKey, { duAnId: e.target.value })}
                        >
                          <option value="">Theo báo cáo / không gắn dự án</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                          ))}
                        </SelectInput>
                        <TextInput
                          label={`Mô tả thêm #${index + 1}`}
                          value={row.moTa}
                          onChange={(e) => updatePlanRow(row.localKey, { moTa: e.target.value })}
                        />
                      </div>
                    </div>
                  ))
                )}
              </>
            ) : (
              <DataTable
                caption={sec.tieuDe}
                columns={planColumns}
                rows={sec.keHoachKySau ?? []}
                rowKey={(p) => p.id}
                empty={{ title: 'Không có dòng kế hoạch kỳ sau.' }}
              />
            )}
          </Card>
        );
      })}

      <Card title={`Tệp đính kèm (${report.tep.length})`}>
        {report.tep.length === 0 ? (
          <p className="ui-chu-phu">Chưa có tệp đính kèm.</p>
        ) : (
          <ul className="ui-ds-gon">
            {report.tep.map((file) => (
              <li key={file.id}>
                <strong>{file.tenTep}</strong> <span className="ui-chu-phu ui-chu-nho">({Math.max(1, Math.round(file.kichThuoc / 1024))} KB · {formatDateTimeVn(file.taiLuc)})</span>{' '}
                <Button variant="chu" small onClick={() => void downloadFile(file.duongDanTai, file.tenTep)}>
                  Tải về
                </Button>
              </li>
            ))}
          </ul>
        )}
        {report.coTheSua && (
          <div className="ui-thanh">
            <Field label="Đính kèm tệp minh chứng" hint="Chỉ đính kèm khi có mạng.">
              <input ref={fileRef} type="file" />
            </Field>
            <Button variant="phu" disabled={uploadBusy} onClick={uploadAttachment}>
              {uploadBusy ? 'Đang tải…' : 'Đính kèm tệp'}
            </Button>
          </div>
        )}
        {uploadError && <Notice tone="loi">{uploadError}</Notice>}
      </Card>

      <Card title="Người nhận và trao đổi">
        <div className="ui-dong-lap">
          <h3>Người nhận ({report.nguoiNhan.length})</h3>
          {report.nguoiNhan.length === 0 ? (
            <p className="ui-chu-phu">Chưa có người nhận theo cấu hình mẫu.</p>
          ) : (
            <ul className="ui-ds-gon">
              {report.nguoiNhan.map((r) => (
                <li key={r.nguoiDungId}>
                  <strong>{r.hoTen}</strong> — {r.xemLuc ? `Đã xem lúc ${formatDateTimeVn(r.xemLuc)}` : 'Chưa xem'}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ui-dong-lap">
          <h3>Nhận xét và lịch sử trả lại ({report.nhanXet.length})</h3>
          {report.nhanXet.length === 0 ? (
            <p className="ui-chu-phu">Chưa có nhận xét nào.</p>
          ) : (
            <ul className="ui-ds-gon">
              {report.nhanXet.map((c) => (
                <li key={c.id}>
                  <StatusBadge tone={c.loai === 'TRA_LAI' ? 'loi' : 'tin'}>
                    {REPORT_COMMENT_KIND_LABELS[c.loai] ?? c.loai}
                  </StatusBadge>{' '}
                  <strong>{c.nguoi?.hoTen ?? '—'}</strong>{' '}
                  <span className="ui-chu-phu ui-chu-nho">({formatDateTimeVn(c.luc)})</span>
                  <div className="ui-giu-dong">{c.noiDung}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ui-dong-lap">
          <TextArea
            label="Thêm nhận xét"
            rows={2}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            error={commentError}
          />
          <div className="ui-thanh">
            <Button variant="phu" disabled={commentBusy} onClick={sendComment}>
              {commentBusy ? 'Đang gửi…' : 'Gửi nhận xét'}
            </Button>
          </div>
        </div>
      </Card>

      {report.coTheSua && (
        <FormActions>
          <Button variant="phu" disabled={busy} onClick={() => void saveOrSubmit(false)}>
            {busy ? 'Đang lưu…' : 'Lưu nháp'}
          </Button>
          <Button disabled={busy} onClick={() => void saveOrSubmit(true)}>
            {busy ? 'Đang nộp…' : 'Nộp báo cáo'}
          </Button>
        </FormActions>
      )}

      <Dialog
        open={viewOpen}
        title="Xác nhận đã xem báo cáo"
        onClose={() => setViewOpen(false)}
        footer={
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setViewOpen(false)}>Đóng</Button>
            <Button disabled={dialogBusy} onClick={confirmViewed}>{dialogBusy ? 'Đang lưu…' : 'Xác nhận đã xem'}</Button>
          </div>
        }
      >
        <TextArea
          label="Nhận xét kèm theo (tùy chọn)"
          rows={3}
          value={viewNote}
          onChange={(e) => setViewNote(e.target.value)}
        />
        {dialogError && <Notice tone="loi">{dialogError}</Notice>}
      </Dialog>

      <Dialog
        open={returnOpen}
        title="Trả lại báo cáo"
        onClose={() => setReturnOpen(false)}
        footer={
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setReturnOpen(false)}>Đóng</Button>
            <Button variant="nguy-hiem" disabled={dialogBusy} onClick={confirmReturn}>
              {dialogBusy ? 'Đang trả lại…' : 'Xác nhận trả lại'}
            </Button>
          </div>
        }
      >
        <p className="ui-chu-phu">Người lập sẽ sửa và nộp lại. Thời điểm nộp lần đầu vẫn giữ nguyên để tính trễ.</p>
        <TextArea
          label="Lý do trả lại"
          required
          rows={3}
          value={returnReason}
          onChange={(e) => setReturnReason(e.target.value)}
        />
        {dialogError && <Notice tone="loi">{dialogError}</Notice>}
      </Dialog>
    </>
  );
}

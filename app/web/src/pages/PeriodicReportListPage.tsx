// M20-5 (docs/53 mục 6.2; kiểm thử 15 phần báo cáo): màn hình danh sách báo cáo định kỳ —
// Báo cáo của tôi, Báo cáo tôi nhận, Toàn công ty (nếu có BAO_CAO_XEM_TAT_CA), Mẫu báo cáo (nếu có BAO_CAO_MAU_SUA / BAO_CAO_XEM_TAT_CA).
// Đồng bộ tự động các nháp báo cáo lưu trong máy khi mất mạng.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad } from '../components/common';
import {
  Button,
  ButtonLink,
  Card,
  CheckInput,
  Collapsible,
  DataTable,
  DateInput,
  Dialog,
  Kpi,
  KpiRow,
  Notice,
  PageHeader,
  PagedDataTable,
  SelectInput,
  StatusBadge,
  Tabs,
  TextInput,
  type Column,
} from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import type { MeView } from '../work/model';
import {
  formatDateTimeVn,
  formatDueSchedule,
  REPORT_CYCLE_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_SUBJECT_LABELS,
  REPORT_TAB_LABELS,
  reportQueryString,
  reportStatusTone,
  visibleReportTabs,
  type MyReportsResponse,
  type PeriodicReportTab,
  type ReceivedReportsResponse,
  type ReportSummary,
  type ReportTemplate,
} from '../work/periodic-report-model';
import {
  periodicReportQueue,
  startPeriodicReportAutoSync,
  type PeriodicReportLocalDraft,
  type PeriodicReportQueue,
  type PeriodicReportSyncOutcome,
} from '../work/periodic-report-queue';

type SentOutcome = Extract<PeriodicReportSyncOutcome, { ketQua: 'DA_GUI' }>;

export function PendingPeriodicReportDrafts({
  ownerId,
  queue = periodicReportQueue,
  onSynced,
}: {
  ownerId: string | null;
  queue?: PeriodicReportQueue;
  onSynced?: () => void;
}) {
  const [drafts, setDrafts] = useState<PeriodicReportLocalDraft[]>([]);
  const [sent, setSent] = useState<SentOutcome[]>([]);

  useEffect(() => {
    if (!ownerId) return undefined;
    const refresh = () => setDrafts(queue.list(ownerId));
    refresh();
    const unsub = queue.subscribe(refresh);
    const stop = startPeriodicReportAutoSync(queue, ownerId, (outcomes) => {
      const done = outcomes.filter((o): o is SentOutcome => o.ketQua === 'DA_GUI');
      if (done.length > 0) {
        setSent((old) => [...old.filter((x) => !done.some((d) => d.baoCaoId === x.baoCaoId)), ...done]);
        onSynced?.();
      }
    });
    return () => {
      unsub();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, queue]);

  if (!ownerId || (drafts.length === 0 && sent.length === 0)) return null;

  return (
    <Card title="Nháp báo cáo lưu trong máy này" aria-label="Nháp báo cáo lưu trong máy này">
      {sent.map((item) => (
        <Notice key={item.baoCaoId} tone="dat">
          Đã đồng bộ báo cáo lên máy chủ ({item.daNop ? 'đã nộp' : 'đã lưu nháp'}).{' '}
          <a href={href(`bao-cao-dinh-ky/${item.baoCaoId}`)}>Mở báo cáo</a>
        </Notice>
      ))}
      {drafts.length > 0 && (
        <>
          <p className="ui-chu-phu ui-chu-nho">
            Các nháp dưới đây được lưu khi mất mạng và mới nằm trên máy này. Phần mềm tự gửi lên máy chủ khi có mạng trở lại.
          </p>
          <ul className="ui-ds-gon" aria-label="Danh sách nháp báo cáo chờ gửi">
            {drafts.map((d) => (
              <li key={d.baoCaoId}>
                <strong>{d.tenMau}</strong> ({d.maKy}) — {d.nopKhiCoMang ? 'Chờ nộp' : 'Chờ lưu nháp'}{' '}
                {d.trangThai === 'LOI' ? (
                  <StatusBadge tone="loi">Máy chủ từ chối</StatusBadge>
                ) : (
                  <StatusBadge tone="cho">Chờ có mạng</StatusBadge>
                )}{' '}
                {d.loi && <span className="ui-chu-loi">{d.loi} </span>}
                <a href={href(`bao-cao-dinh-ky/${d.baoCaoId}`)}>Mở sửa</a>{' '}
                {d.trangThai === 'LOI' && (
                  <Button
                    variant="phu"
                    small
                    onClick={() => {
                      queue.retry(ownerId, d.baoCaoId);
                      void queue.sync(ownerId);
                    }}
                  >
                    Gửi lại
                  </Button>
                )}{' '}
                <Button variant="chu" small onClick={() => queue.remove(ownerId, d.baoCaoId)}>
                  Xóa nháp trong máy
                </Button>
              </li>
            ))}
          </ul>
          {drafts.some((d) => d.trangThai === 'CHO_GUI') && (
            <div className="ui-thanh">
              <ActionButton
                variant="phu"
                action={async () => {
                  const outcomes = await queue.sync(ownerId);
                  const done = outcomes.filter((o): o is SentOutcome => o.ketQua === 'DA_GUI');
                  if (done.length > 0) {
                    setSent((old) => [...old.filter((x) => !done.some((d) => d.baoCaoId === x.baoCaoId)), ...done]);
                    onSynced?.();
                  }
                  if (outcomes.some((o) => o.ketQua === 'CHO_MANG')) {
                    throw new Error('Chưa kết nối được máy chủ. Nháp vẫn được giữ trong máy.');
                  }
                }}
              >
                Gửi ngay
              </ActionButton>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export function PeriodicReportListPage({
  tab = 'cua-toi',
  queue = periodicReportQueue,
}: {
  tab?: PeriodicReportTab;
  queue?: PeriodicReportQueue;
}) {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  const templates = useLoad(() => api.get<ReportTemplate[]>('/bao-cao-dinh-ky/mau').catch(() => [] as ReportTemplate[]), []);
  const canEditTemplate = Boolean(me.data && canDo(me.data, 'BAO_CAO_MAU_SUA', null));
  const canRunGenerate = Boolean(
    me.data && (canDo(me.data, 'BAO_CAO_MAU_SUA', null) || canDo(me.data, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)),
  );
  const tabs = visibleReportTabs(me.data);
  const activeTab: PeriodicReportTab = tabs.includes(tab) ? tab : 'cua-toi';

  const [genOpen, setGenOpen] = useState(false);
  const [genDate, setGenDate] = useState('');
  const [genTemplateId, setGenTemplateId] = useState('');
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genResult, setGenResult] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const runGenerate = async () => {
    setGenBusy(true);
    setGenError(null);
    setGenResult(null);
    try {
      const body: Record<string, string> = {};
      if (genDate) body.luc = genDate;
      if (genTemplateId) body.mauId = genTemplateId;
      const res = await api.post<{ sinhMoi: number; daCo: number; boQuaThieuNguoiLap: number }>('/bao-cao-dinh-ky/tien-trinh', body);
      setGenResult(`Đã sinh mới ${res.sinhMoi} kỳ báo cáo (đã có sẵn ${res.daCo}, bỏ qua thiếu người lập ${res.boQuaThieuNguoiLap}).`);
      setGenOpen(false);
      setReloadKey((k) => k + 1);
      templates.reload();
    } catch (e) {
      setGenError(errorText(e));
    } finally {
      setGenBusy(false);
    }
  };

  return (
    <section>
      <PageHeader
        title="Báo cáo định kỳ"
        actions={
          <div className="ui-thanh">
            {canRunGenerate && (
              <Button variant="phu" onClick={() => { setGenError(null); setGenOpen(true); }}>
                Tạo kỳ báo cáo
              </Button>
            )}
            {canEditTemplate && <ButtonLink href={href('bao-cao-dinh-ky/mau/lap')}>Lập mẫu báo cáo</ButtonLink>}
          </div>
        }
      >
        <p className="ui-chu-phu">Báo cáo tuần, tháng, quý tự gom số liệu từ phần mềm, nộp đúng hạn và chuyển kế hoạch kỳ sau thành công việc.</p>
      </PageHeader>
      {genResult && <Notice tone="dat">{genResult}</Notice>}
      <Tabs
        label="Các mục báo cáo định kỳ"
        active={activeTab}
        items={tabs.map((id) => ({ id, label: REPORT_TAB_LABELS[id], href: href(`bao-cao-dinh-ky/${id}`) }))}
      />
      {activeTab === 'cua-toi' && (
        <MyReportsTab
          ownerId={me.data?.id ?? null}
          templates={templates.data ?? []}
          queue={queue}
          reloadKey={reloadKey}
        />
      )}
      {activeTab === 'toi-nhan' && (
        <ReceivedReportsTab endpoint="/bao-cao-dinh-ky/toi-nhan" templates={templates.data ?? []} reloadKey={reloadKey} />
      )}
      {activeTab === 'tat-ca' && (
        <ReceivedReportsTab
          endpoint="/bao-cao-dinh-ky"
          templates={templates.data ?? []}
          showScopeFilters
          reloadKey={reloadKey}
        />
      )}
      {activeTab === 'mau' && (
        <TemplatesTab
          templates={templates}
          canEdit={canEditTemplate}
        />
      )}
      <Dialog
        open={genOpen}
        title="Chạy tạo kỳ báo cáo định kỳ"
        onClose={() => setGenOpen(false)}
        footer={
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setGenOpen(false)}>Đóng</Button>
            <Button disabled={genBusy} onClick={runGenerate}>{genBusy ? 'Đang chạy…' : 'Tạo kỳ'}</Button>
          </div>
        }
      >
        <p className="ui-chu-phu">Tạo các kỳ báo cáo chưa lập cho ngày chọn (để trống là hôm nay). Mỗi mẫu, mỗi đối tượng, mỗi kỳ chỉ sinh đúng một bản.</p>
        <div className="ui-luoi-o">
          <DateInput label="Ngày chạy (tùy chọn)" value={genDate} onChange={(e) => setGenDate(e.target.value)} />
          <SelectInput label="Mẫu báo cáo" value={genTemplateId} onChange={(e) => setGenTemplateId(e.target.value)}>
            <option value="">Tất cả mẫu đang bật</option>
            {(templates.data ?? []).filter((t) => t.dangBat).map((t) => (
              <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>
            ))}
          </SelectInput>
        </div>
        {genError && <Notice tone="loi">{genError}</Notice>}
      </Dialog>
    </section>
  );
}

function statusCell(row: ReportSummary, hasLocalDraft?: boolean) {
  return (
    <>
      <StatusBadge tone={reportStatusTone(row.trangThai)}>{REPORT_STATUS_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge>{' '}
      {row.nopTre && <StatusBadge tone="loi">Nộp trễ</StatusBadge>}{' '}
      {row.quaHanChuaNop && <StatusBadge tone="loi">Quá hạn</StatusBadge>}{' '}
      {hasLocalDraft && <StatusBadge tone="cho">Có nháp trong máy</StatusBadge>}
    </>
  );
}

function MyReportsTab({
  ownerId,
  templates,
  queue,
  reloadKey,
}: {
  ownerId: string | null;
  templates: ReportTemplate[];
  queue: PeriodicReportQueue;
  reloadKey: number;
}) {
  const [trangThai, setTrangThai] = useState('');
  const [mauId, setMauId] = useState('');
  const [maKy, setMaKy] = useState('');
  const qs = reportQueryString({ trangThai, mauId, maKy });
  const state = useLoad(() => api.get<MyReportsResponse>(`/bao-cao-dinh-ky/cua-toi${qs}`), [qs, reloadKey]);

  const localIds = new Set(ownerId ? queue.list(ownerId).map((d) => d.baoCaoId) : []);

  const columns: Column<ReportSummary>[] = [
    {
      key: 'mau',
      header: 'Báo cáo & kỳ',
      wide: true,
      render: (r) => (
        <>
          <strong>{r.tenMau}</strong>
          <div className="ui-chu-phu ui-chu-nho">
            {r.maKy} ({formatDate(r.tuNgay)} – {formatDate(r.denNgay)}) · {REPORT_CYCLE_LABELS[r.chuKy] ?? r.chuKy}
          </div>
        </>
      ),
    },
    {
      key: 'doiTuong',
      header: 'Đối tượng',
      render: (r) => (
        <>
          <div>{r.tenDoiTuong || '—'}</div>
          <span className="ui-chu-phu ui-chu-nho">{REPORT_SUBJECT_LABELS[r.doiTuong] ?? r.doiTuong}</span>
        </>
      ),
    },
    { key: 'han', header: 'Hạn nộp', render: (r) => formatDateTimeVn(r.hanNop) },
    { key: 'trangThai', header: 'Trạng thái', render: (r) => statusCell(r, localIds.has(r.id)) },
    {
      key: 'mo',
      header: 'Thao tác',
      render: (r) => {
        const editable = r.trangThai === 'CHUA_LAP' || r.trangThai === 'NHAP' || r.trangThai === 'TRA_LAI';
        const text = r.trangThai === 'TRA_LAI' ? 'Sửa và nộp lại' : editable ? 'Lập báo cáo' : 'Xem';
        return (
          <ButtonLink href={href(`bao-cao-dinh-ky/${r.id}`)} variant={editable ? 'chinh' : 'phu'} small>
            {text}
          </ButtonLink>
        );
      },
    },
  ];

  return (
    <>
      <PendingPeriodicReportDrafts ownerId={ownerId} queue={queue} onSynced={state.reload} />
      <Card>
        <div className="ui-thanh ui-thanh-khung">
          <SelectInput label="Trạng thái" value={trangThai} onChange={(e) => setTrangThai(e.target.value)}>
            <option value="">Mọi trạng thái</option>
            {Object.entries(REPORT_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </SelectInput>
          <SelectInput label="Mẫu báo cáo" value={mauId} onChange={(e) => setMauId(e.target.value)}>
            <option value="">Mọi mẫu</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>
            ))}
          </SelectInput>
          <TextInput label="Mã kỳ" placeholder="Ví dụ: 2026-W48" value={maKy} onChange={(e) => setMaKy(e.target.value)} />
        </div>
      </Card>
      <Status state={state}>
        {(data) => {
          const canNop = data.tongHop.chuaLap + data.tongHop.nhap + data.tongHop.traLai;
          return (
            <>
              <KpiRow>
                <Kpi label="Cần nộp" value={canNop} tone={canNop > 0 ? 'cho' : 'dat'} />
                <Kpi label="Bị trả lại" value={data.tongHop.traLai} tone={data.tongHop.traLai > 0 ? 'loi' : 'dat'} />
                <Kpi label="Quá hạn chưa nộp" value={data.tongHop.quaHanChuaNop} tone={data.tongHop.quaHanChuaNop > 0 ? 'loi' : 'dat'} />
                <Kpi label="Đã nộp / Đã xem" value={data.tongHop.daNop + data.tongHop.daXem} tone="dat" />
              </KpiRow>
              <PagedDataTable
                caption="Danh sách báo cáo của tôi"
                columns={columns}
                rows={data.baoCao}
                rowKey={(r) => r.id}
                rowTone={(r) => (r.quaHanChuaNop || r.trangThai === 'TRA_LAI' ? 'loi' : undefined)}
                empty={{
                  title: 'Chưa có kỳ báo cáo nào của bạn.',
                  hint: 'Khi đến kỳ theo mẫu báo cáo đang bật, hệ thống sẽ tự tạo kỳ báo cáo cần nộp ở đây.',
                }}
              />
            </>
          );
        }}
      </Status>
    </>
  );
}

function ReceivedReportsTab({
  endpoint,
  templates,
  showScopeFilters = false,
  reloadKey,
}: {
  endpoint: '/bao-cao-dinh-ky/toi-nhan' | '/bao-cao-dinh-ky';
  templates: ReportTemplate[];
  showScopeFilters?: boolean;
  reloadKey: number;
}) {
  const [trangThai, setTrangThai] = useState('');
  const [mauId, setMauId] = useState('');
  const [maKy, setMaKy] = useState('');
  const [doiTuong, setDoiTuong] = useState('');
  const [duAnId, setDuAnId] = useState('');
  const [donViId, setDonViId] = useState('');
  const [chiChuaNop, setChiChuaNop] = useState(false);
  const [chiTre, setChiTre] = useState(false);

  const projects = useLoad(
    () => (showScopeFilters ? api.get<{ id: string; code: string; name: string }[]>('/du-an').catch(() => []) : Promise.resolve([])),
    [showScopeFilters],
  );
  const units = useLoad(
    () => (showScopeFilters ? api.get<{ id: string; code: string; name: string }[]>('/don-vi').catch(() => []) : Promise.resolve([])),
    [showScopeFilters],
  );

  const qs = reportQueryString({
    trangThai,
    mauId,
    maKy,
    doiTuong,
    duAnId: showScopeFilters ? duAnId : undefined,
    donViId: showScopeFilters ? donViId : undefined,
    chiChuaNop,
    chiTre,
  });
  const state = useLoad(() => api.get<ReceivedReportsResponse>(`${endpoint}${qs}`), [endpoint, qs, reloadKey]);

  const columns: Column<ReportSummary>[] = [
    {
      key: 'mau',
      header: 'Báo cáo & kỳ',
      wide: true,
      render: (r) => (
        <>
          <strong>{r.tenMau}</strong>
          <div className="ui-chu-phu ui-chu-nho">
            {r.maKy} ({formatDate(r.tuNgay)} – {formatDate(r.denNgay)})
          </div>
        </>
      ),
    },
    {
      key: 'doiTuong',
      header: 'Đối tượng',
      render: (r) => (
        <>
          <div>{r.tenDoiTuong || '—'}</div>
          <span className="ui-chu-phu ui-chu-nho">{REPORT_SUBJECT_LABELS[r.doiTuong] ?? r.doiTuong}</span>
        </>
      ),
    },
    { key: 'nguoiLap', header: 'Người lập', render: (r) => r.nguoiLap || '—' },
    {
      key: 'han',
      header: 'Hạn / Nộp lúc',
      render: (r) => (
        <>
          <div>Hạn: {formatDateTimeVn(r.hanNop)}</div>
          {r.nopLuc && <div className="ui-chu-phu ui-chu-nho">Nộp: {formatDateTimeVn(r.nopLuc)}</div>}
        </>
      ),
    },
    { key: 'trangThai', header: 'Trạng thái', render: (r) => statusCell(r) },
    { key: 'nhanXet', header: 'Nhận xét', numeric: true, render: (r) => r.soNhanXet },
    {
      key: 'mo',
      header: 'Thao tác',
      render: (r) => (
        <ButtonLink href={href(`bao-cao-dinh-ky/${r.id}`)} variant={r.trangThai === 'DA_NOP' ? 'chinh' : 'phu'} small>
          {r.trangThai === 'DA_NOP' ? 'Xem và nhận xét' : 'Xem'}
        </ButtonLink>
      ),
    },
  ];

  return (
    <>
      <Card>
        <div className="ui-thanh ui-thanh-khung">
          <SelectInput label="Mẫu báo cáo" value={mauId} onChange={(e) => setMauId(e.target.value)}>
            <option value="">Mọi mẫu</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>
            ))}
          </SelectInput>
          <TextInput label="Mã kỳ" placeholder="Ví dụ: 2026-W48" value={maKy} onChange={(e) => setMaKy(e.target.value)} />
          <SelectInput label="Đối tượng" value={doiTuong} onChange={(e) => setDoiTuong(e.target.value)}>
            <option value="">Mọi đối tượng</option>
            {Object.entries(REPORT_SUBJECT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </SelectInput>
          <SelectInput label="Trạng thái" value={trangThai} onChange={(e) => setTrangThai(e.target.value)}>
            <option value="">Mọi trạng thái</option>
            {Object.entries(REPORT_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </SelectInput>
          {showScopeFilters && (
            <>
              <SelectInput label="Dự án" value={duAnId} onChange={(e) => setDuAnId(e.target.value)}>
                <option value="">Mọi dự án</option>
                {(projects.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                ))}
              </SelectInput>
              <SelectInput label="Đơn vị" value={donViId} onChange={(e) => setDonViId(e.target.value)}>
                <option value="">Mọi đơn vị</option>
                {(units.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
                ))}
              </SelectInput>
            </>
          )}
        </div>
        <div className="ui-thanh">
          <CheckInput checked={chiChuaNop} onChange={(e) => setChiChuaNop(e.target.checked)}>
            Chỉ hiện kỳ chưa nộp
          </CheckInput>
          <CheckInput checked={chiTre} onChange={(e) => setChiTre(e.target.checked)}>
            Chỉ hiện kỳ nộp trễ
          </CheckInput>
        </div>
      </Card>
      <Status state={state}>
        {(data) => (
          <>
            <KpiRow>
              <Kpi label="Đã nộp" value={data.tongHop.daNop} tone="tin" />
              {data.tongHop.daXem !== undefined && <Kpi label="Đã xem" value={data.tongHop.daXem} tone="dat" />}
              <Kpi label="Chưa nộp" value={data.tongHop.chuaNop} tone={data.tongHop.chuaNop > 0 ? 'cho' : 'dat'} />
              <Kpi label="Nộp trễ" value={data.tongHop.nopTre} tone={data.tongHop.nopTre > 0 ? 'loi' : 'dat'} />
              <Kpi label="Quá hạn chưa nộp" value={data.tongHop.quaHanChuaNop} tone={data.tongHop.quaHanChuaNop > 0 ? 'loi' : 'dat'} />
            </KpiRow>
            {data.danhSachChuaNop.length > 0 && !chiChuaNop && (
              <Collapsible title={`Danh sách chưa nộp (${data.danhSachChuaNop.length})`}>
                <ul className="ui-ds-gon">
                  {data.danhSachChuaNop.map((item) => (
                    <li key={item.id}>
                      <strong>{item.nguoiLap || item.tenDoiTuong}</strong> — {item.tenMau} ({item.maKy}), hạn {formatDateTimeVn(item.hanNop)}{' '}
                      {item.quaHanChuaNop && <StatusBadge tone="loi">Quá hạn</StatusBadge>}{' '}
                      <a href={href(`bao-cao-dinh-ky/${item.id}`)}>Mở</a>
                    </li>
                  ))}
                </ul>
              </Collapsible>
            )}
            <PagedDataTable
              caption={showScopeFilters ? 'Báo cáo định kỳ toàn công ty' : 'Báo cáo tôi nhận'}
              columns={columns}
              rows={data.baoCao}
              rowKey={(r) => r.id}
              rowTone={(r) => (r.quaHanChuaNop ? 'loi' : undefined)}
              empty={{
                title: 'Không có báo cáo nào phù hợp bộ lọc.',
                hint: 'Thử đổi bộ lọc kỳ, mẫu hoặc trạng thái.',
              }}
            />
          </>
        )}
      </Status>
    </>
  );
}

function TemplatesTab({
  templates,
  canEdit,
}: {
  templates: ReturnType<typeof useLoad<ReportTemplate[]>>;
  canEdit: boolean;
}) {
  const columns: Column<ReportTemplate>[] = [
    {
      key: 'ten',
      header: 'Mẫu báo cáo',
      wide: true,
      render: (t) => (
        <>
          <strong>{t.ten}</strong>
          <div className="ui-chu-phu ui-chu-nho">{t.ma}</div>
        </>
      ),
    },
    { key: 'doiTuong', header: 'Đối tượng', render: (t) => REPORT_SUBJECT_LABELS[t.doiTuong] ?? t.doiTuong },
    { key: 'chuKy', header: 'Chu kỳ', render: (t) => REPORT_CYCLE_LABELS[t.chuKy] ?? t.chuKy },
    { key: 'han', header: 'Hạn nộp', render: (t) => formatDueSchedule(t.chuKy, t.hanNgayTrongKy, t.hanGio) },
    { key: 'soPhan', header: 'Số phần', numeric: true, render: (t) => t.phan.length },
    { key: 'soKy', header: 'Kỳ đã tạo', numeric: true, render: (t) => t.soKyDaTao },
    {
      key: 'trangThai',
      header: 'Trạng thái',
      render: (t) => <StatusBadge tone={t.dangBat ? 'dat' : 'nhap'}>{t.dangBat ? 'Đang bật' : 'Đang tắt'}</StatusBadge>,
    },
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (t) => (
        <div className="ui-thanh">
          <ButtonLink href={href(`bao-cao-dinh-ky/mau/${t.id}`)} variant="phu" small>
            {canEdit ? 'Sửa và xem trước' : 'Xem trước'}
          </ButtonLink>
          {canEdit && (
            <ActionButton
              variant="chu"
              small
              action={() => api.put(`/bao-cao-dinh-ky/mau/${t.id}`, { dangBat: !t.dangBat })}
              onDone={templates.reload}
            >
              {t.dangBat ? 'Tắt' : 'Bật'}
            </ActionButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <Status state={templates}>
      {(rows) => (
        <DataTable
          caption="Danh sách mẫu báo cáo định kỳ"
          columns={columns}
          rows={rows}
          rowKey={(t) => t.id}
          empty={{
            title: 'Chưa có mẫu báo cáo định kỳ nào.',
            hint: canEdit ? 'Bấm "Lập mẫu báo cáo" để tạo mẫu báo cáo tuần, tháng hoặc quý.' : undefined,
            action: canEdit ? <ButtonLink href={href('bao-cao-dinh-ky/mau/lap')}>Lập mẫu báo cáo</ButtonLink> : undefined,
          }}
        />
      )}
    </Status>
  );
}

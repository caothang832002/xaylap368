// SX-10 (docs/73): màn hình Báo cáo tuần nhanh trên điện thoại — điền khối lượng theo hạng mục,
// tự cộng kế hoạch so với thực tế và dự báo ngày xong (luôn ghi rõ là ước tính tham khảo).
// - Điện thoại (< 900px): thẻ xếp dọc theo hạng mục, ô nhập lớn (vùng bấm ≥ 44px, inputMode="decimal"),
//   nút lấy nhanh từ nhật ký, thanh lưu cố định cuối màn hình; không tràn ngang.
// - Máy tính (≥ 900px): bảng đầy đủ kế hoạch tuần, nhật ký tuần, ô điền khối lượng tuần, lũy kế/tổng KH và dự báo ước tính.
// - Chỉ dùng bộ thành phần trong components/ui và biến trong theme.css.
import { CalendarCheck2, CheckCircle2, ChevronLeft, ChevronRight, Plus, RotateCcw, Send, Sparkles } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import {
  Breadcrumb,
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  FormActions,
  Kpi,
  KpiRow,
  Notice,
  PageHeader,
  SelectInput,
  Skeleton,
  StatusBadge,
  TabButtons,
  Table,
  TextArea,
  TextInput,
  tabPanelProps,
  type Column,
} from '../components/ui';
import { formatDate, formatQuantity, formatRateBp } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import {
  FORECAST_STATUS_LABELS,
  SOURCE_LABELS,
  WEEKLY_QUICK_STATUS_LABELS,
  alertLabel,
  alertTone,
  draftFromView,
  isPositiveQtyText,
  progressBarWidthPct,
  nextOpenWeekMonday,
  shiftMondayIso,
  toSaveWeekPayload,
  validateDraftLines,
  varianceWorkdaysText,
  type WeeklyQuickDraftLine,
  type WeeklyQuickHistoryRow,
  type WeeklyQuickLineView,
  type WeeklyQuickWeekView,
} from '../schedule/weekly-quick-model';

type PageTab = 'tuan' | 'lich-su';

const barStyle = (bp: number | null) => ({ '--ty-le': `${progressBarWidthPct(bp)}%` }) as CSSProperties;

function cardToneClass(level: WeeklyQuickLineView['mucCanhBao']): string {
  if (level === 'DO') return 'ui-the-gon ui-bctn-the-muc ui-bctn-the-muc-loi';
  if (level === 'VANG') return 'ui-the-gon ui-bctn-the-muc ui-bctn-the-muc-cho';
  if (level === 'DAT') return 'ui-the-gon ui-bctn-the-muc ui-bctn-the-muc-dat';
  return 'ui-the-gon ui-bctn-the-muc';
}

function progressToneClass(level: WeeklyQuickLineView['mucCanhBao']): string {
  if (level === 'DO') return 'ui-tien-do-loi';
  if (level === 'VANG') return 'ui-tien-do-cho';
  return '';
}

function forecastSummaryText(row: WeeklyQuickLineView): string {
  if (row.trangThaiDuBao === 'UOC_TINH' && row.duBaoNgayXong) {
    return `${formatDate(row.duBaoNgayXong)} (ước tính)`;
  }
  return FORECAST_STATUS_LABELS[row.trangThaiDuBao];
}

/** GY-0036: vì sao tuần này không nhập được khối lượng. */
function lockedReason(view: WeeklyQuickWeekView): string {
  if (view.trangThai === 'DA_GUI') return `Báo cáo tuần này đã gửi${view.nguoiGui ? ` (${view.nguoiGui})` : ''} nên các ô khối lượng đang khóa`;
  if (view.trangThai === 'DA_XAC_NHAN') return `Báo cáo tuần này đã được xác nhận${view.nguoiXacNhan ? ` (${view.nguoiXacNhan})` : ''} nên các ô khối lượng đang khóa`;
  return 'Bạn chỉ xem được báo cáo tuần này';
}

/** GY-0036c: người đang xem không trả lại được thì ai trả được. Máy chủ: bản đã gửi — người gửi hoặc người duyệt; bản đã xác nhận — chỉ người duyệt. */
function lockedHint(view: WeeklyQuickWeekView): string {
  if (view.trangThai === 'DA_XAC_NHAN') return 'Báo cáo đã xác nhận thì chỉ chỉ huy trưởng hoặc giám đốc dự án trả về nháp được. Cần sửa tuần này thì nhờ một trong hai người đó; cần nhập tiếp thì mở tuần sau.';
  if (view.trangThai === 'DA_GUI') return 'Muốn sửa thì nhờ người gửi hoặc chỉ huy trưởng trả báo cáo về nháp.';
  return 'Tài khoản này không có quyền nhập báo cáo tuần của dự án.';
}

export function WeeklyQuickReportPage({ projectId, initialWeek }: { projectId: string; initialWeek: string | null }) {
  const narrow = useNarrow();
  const [tab, setTab] = useState<PageTab>('tuan');
  const [selectedWeek, setSelectedWeek] = useState<string>(initialWeek ?? '');
  const [search, setSearch] = useState('');
  const [filterWbsId, setFilterWbsId] = useState('');

  const weekQuery = selectedWeek ? `?tuan=${encodeURIComponent(selectedWeek)}` : '';
  const weekLoad = useLoad(
    () => api.get<WeeklyQuickWeekView>(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan${weekQuery}`),
    [projectId, weekQuery],
  );
  const historyLoad = useLoad(
    () => api.get<WeeklyQuickHistoryRow[]>(`/du-an/${projectId}/bao-cao-tuan-nhanh`),
    [projectId],
  );

  const view = weekLoad.data;
  const [draftLines, setDraftLines] = useState<WeeklyQuickDraftLine[]>([]);
  const [weekNote, setWeekNote] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Hộp thoại thêm hạng mục thủ công
  const [addOpen, setAddOpen] = useState(false);
  const [newWbsId, setNewWbsId] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [newQty, setNewQty] = useState('0');
  const [newTotalPlan, setNewTotalPlan] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  // Hộp thoại trả lại có lý do
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnError, setReturnError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedWeek(initialWeek ?? '');
  }, [initialWeek]);

  useEffect(() => {
    if (!view) return;
    setDraftLines(draftFromView(view));
    setWeekNote(view.ghiChu ?? '');
    setDirty(false);
  }, [view]);

  const editable = Boolean(view?.thaoTac.luu);
  const viewLineByKey = new Map((view?.dong ?? []).map((row) => [row.itemKey, row]));

  const updateLine = (itemKey: string, patch: Partial<WeeklyQuickDraftLine>) => {
    setDraftLines((prev) => prev.map((line) => (line.itemKey === itemKey ? { ...line, ...patch } : line)));
    setDirty(true);
    setActionError(null);
    setActionNotice(null);
  };

  const applyDiaryToAll = () => {
    if (!view || !editable) return;
    let filled = 0;
    setDraftLines((prev) =>
      prev.map((line) => {
        const meta = viewLineByKey.get(line.itemKey);
        if (!meta || !isPositiveQtyText(meta.nhatKyTuanNay)) return line;
        filled += 1;
        return { ...line, thucHienTuanNay: meta.nhatKyTuanNay.replace(/\.?0+$/, '') };
      }),
    );
    if (filled > 0) {
      setDirty(true);
      setActionNotice(`Đã điền nhanh khối lượng từ nhật ký đã xác nhận cho ${filled} hạng mục. Hãy kiểm tra rồi bấm Lưu nháp.`);
    } else {
      setActionNotice('Tuần này chưa có khối lượng nhật ký thi công đã xác nhận để điền sẵn.');
    }
  };

  const saveDraft = async (): Promise<WeeklyQuickWeekView | null> => {
    if (!view) return null;
    const problems = validateDraftLines(draftLines);
    if (problems.length > 0) {
      setActionError(problems[0]);
      return null;
    }
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const payload = toSaveWeekPayload(view.tuan.maKy, weekNote, draftLines);
      const updated = await api.put<WeeklyQuickWeekView>(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan`, payload);
      setDraftLines(draftFromView(updated));
      setWeekNote(updated.ghiChu ?? '');
      setDirty(false);
      setActionNotice('Đã lưu nháp và cập nhật lại bảng kế hoạch – thực tế và dự báo ngày xong (ước tính).');
      weekLoad.reload();
      historyLoad.reload();
      return updated;
    } catch (e) {
      setActionError(errorText(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const submitWeek = async () => {
    if (!view) return;
    setActionError(null);
    setActionNotice(null);
    let reportId = view.id;
    if (!reportId || dirty) {
      const saved = await saveDraft();
      if (!saved?.id) return;
      reportId = saved.id;
    }
    setBusy(true);
    try {
      await api.post<WeeklyQuickWeekView>(`/bao-cao-tuan-nhanh/${reportId}/gui`, {});
      setActionNotice('Đã gửi báo cáo tuần nhanh.');
      weekLoad.reload();
      historyLoad.reload();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmWeek = async () => {
    if (!view?.id) return;
    setBusy(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await api.post<WeeklyQuickWeekView>(`/bao-cao-tuan-nhanh/${view.id}/xac-nhan`, {});
      setActionNotice('Đã xác nhận báo cáo tuần nhanh.');
      weekLoad.reload();
      historyLoad.reload();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const openReturn = () => {
    setReturnError(null);
    setReturnReason('');
    setReturnOpen(true);
  };

  const submitReturn = async () => {
    if (!view?.id) return;
    if (!returnReason.trim()) {
      setReturnError('Phải ghi rõ lý do trả lại báo cáo tuần.');
      return;
    }
    setBusy(true);
    setReturnError(null);
    try {
      await api.post<WeeklyQuickWeekView>(`/bao-cao-tuan-nhanh/${view.id}/tra-lai`, { lyDo: returnReason.trim() });
      setReturnOpen(false);
      setReturnReason('');
      setActionNotice('Đã trả lại báo cáo tuần về trạng thái nháp.');
      weekLoad.reload();
      historyLoad.reload();
    } catch (e) {
      setReturnError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomLine = () => {
    const desc = newDesc.trim();
    if (!desc) {
      setAddError('Cần nhập tên công việc hoặc hạng mục.');
      return;
    }
    const candidate: WeeklyQuickDraftLine = {
      itemKey: '',
      hangMucId: newWbsId || null,
      dongBoqKey: null,
      noiDung: desc,
      donVi: newUnit.trim(),
      thucHienTuanNay: newQty.trim() || '0',
      tongKeHoachNhapTay: newTotalPlan.trim(),
      ghiChu: '',
    };
    const errs = validateDraftLines([candidate]);
    if (errs.length > 0) {
      setAddError(errs[0]);
      return;
    }
    const tempKey = `TAM:${Date.now()}:${draftLines.length}`;
    setDraftLines((prev) => [...prev, { ...candidate, itemKey: tempKey }]);
    setDirty(true);
    setAddOpen(false);
    setNewWbsId('');
    setNewDesc('');
    setNewUnit('');
    setNewQty('0');
    setNewTotalPlan('');
    setAddError(null);
  };

  const openWeek = (weekParam: string) => {
    setSelectedWeek(weekParam);
    setTab('tuan');
    setActionError(null);
    setActionNotice(null);
  };

  const filteredDraftLines = draftLines.filter((line) => {
    if (filterWbsId && line.hangMucId !== filterWbsId) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    const meta = viewLineByKey.get(line.itemKey);
    return (
      line.noiDung.toLowerCase().includes(q) ||
      (meta?.tenHangMuc.toLowerCase().includes(q) ?? false) ||
      (meta?.maBoq?.toLowerCase().includes(q) ?? false)
    );
  });

  const historyColumns: Column<WeeklyQuickHistoryRow>[] = [
    {
      key: 'tuan',
      header: 'Tuần',
      render: (row) => (
        <Button variant="chu" small onClick={() => openWeek(row.maTuan)}>
          {row.maTuan} ({formatDate(row.tuNgay)} – {formatDate(row.denNgay)})
        </Button>
      ),
    },
    {
      key: 'trangThai',
      header: 'Trạng thái',
      render: (row) => <StatusBadge status={row.trangThai}>{WEEKLY_QUICK_STATUS_LABELS[row.trangThai]}</StatusBadge>,
    },
    {
      key: 'daDien',
      header: 'Hạng mục đã điền',
      numeric: true,
      render: (row) => `${row.soHangMucDaDien}/${row.soHangMuc}`,
    },
    {
      key: 'tienDo',
      header: 'Lũy kế thực tế / KH',
      numeric: true,
      render: (row) =>
        `${row.tyLeLuyKeThucTePhanVan !== null ? formatRateBp(row.tyLeLuyKeThucTePhanVan) : '—'} / ${
          row.tyLeLuyKeKeHoachPhanVan !== null ? formatRateBp(row.tyLeLuyKeKeHoachPhanVan) : '—'
        }`,
    },
    {
      key: 'duBao',
      header: 'Dự báo xong (ước tính)',
      render: (row) => (row.duBaoNgayXong ? `${formatDate(row.duBaoNgayXong)} (ước tính)` : 'Chưa đủ dữ liệu'),
    },
    {
      key: 'nguoiLap',
      header: 'Người lập / xác nhận',
      render: (row) => row.nguoiXacNhan ? `${row.nguoiLap ?? '—'} · XN: ${row.nguoiXacNhan}` : (row.nguoiLap ?? '—'),
    },
  ];

  const diaryAvailableCount = (view?.dong ?? []).filter((d) => isPositiveQtyText(d.nhatKyTuanNay)).length;

  // GY-0036b: trên điện thoại hộp chọn tuần gọn một dòng, đặt sát tiêu đề (không phải cuộn mới thấy).
  const weekBar = view ? (
    <Card>
      <div className={narrow ? 'ui-bctn-tuan-bar ui-bctn-tuan-gon' : 'ui-bctn-tuan-bar'}>
        <div className="ui-thanh">
          <Button
            variant="phu"
            small
            aria-label={narrow ? 'Tuần trước' : undefined}
            onClick={() => openWeek(shiftMondayIso(view.tuan.tuNgay, -1))}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            {narrow ? null : ' Tuần trước'}
          </Button>
          <span className="ui-bctn-tuan-nhan">
            Tuần {view.tuan.maKy} ({formatDate(view.tuan.tuNgay)} – {formatDate(view.tuan.denNgay)})
          </span>
          <Button
            variant="phu"
            small
            aria-label={narrow ? 'Tuần sau' : undefined}
            onClick={() => openWeek(shiftMondayIso(view.tuan.tuNgay, 1))}
          >
            {narrow ? null : 'Tuần sau '}
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
          <Button variant="chu" small onClick={() => openWeek('')}>
            Tuần hiện tại
          </Button>
        </div>
        {!narrow && (
          <div className="ui-chu-phu ui-chu-nho">
            {view.coTienDoDangDung ? `Tiến độ: ${view.tenBanTienDo}` : 'Chưa có tiến độ đang dùng'}
            {view.coKeHoachTuan ? ' · Có kế hoạch tuần đã giao' : ''}
          </div>
        )}
      </div>
    </Card>
  ) : null;

  const forecastNote =
    view?.tongHop.tuyenBoUocTinh ??
    'Dự báo ngày xong chỉ là ước tính tham khảo dựa trên tốc độ thực hiện gần đây, không thay thế tiến độ đã duyệt.';

  return (
    <div className={narrow ? 'ui-bctn-trang-hep' : undefined}>
      <Breadcrumb
        items={[
          { label: 'Dự án', href: href('du-an') },
          { label: view?.tenDuAn ?? 'Dự án', href: href(`du-an/${projectId}`) },
          { label: 'Báo cáo tuần nhanh' },
        ]}
      />

      <PageHeader
        title="Báo cáo tuần nhanh"
        status={
          view ? (
            <StatusBadge status={view.trangThai}>{WEEKLY_QUICK_STATUS_LABELS[view.trangThai]}</StatusBadge>
          ) : undefined
        }
        actions={
          editable ? (
            <Button variant="phu" onClick={() => setAddOpen(true)}>
              <Plus size={16} aria-hidden="true" /> Thêm hạng mục
            </Button>
          ) : undefined
        }
      >
        <p className="ui-chu-phu">
          {view
            ? `Tuần ${view.tuan.maKy} (${formatDate(view.tuan.tuNgay)} – ${formatDate(view.tuan.denNgay)}) · Điền nhanh khối lượng theo hạng mục trên điện thoại`
            : 'Điền nhanh khối lượng theo hạng mục, tự cộng kế hoạch so với thực tế và ước tính ngày xong'}
        </p>
      </PageHeader>

      {narrow && tab === 'tuan' && weekBar}

      {narrow ? (
        // GY-0036b: điện thoại thu gọn lưu ý, bấm vào mới mở; vẫn ghi rõ dự báo là ước tính.
        <details className="ui-bctn-luu-y">
          <summary>Lưu ý về dự báo ngày xong (ước tính tham khảo)</summary>
          <p className="ui-chu-phu ui-chu-nho">{forecastNote}</p>
        </details>
      ) : (
        <Notice passive tone="cho" title="Lưu ý về dự báo ngày xong">
          {forecastNote}
        </Notice>
      )}

      <TabButtons<PageTab>
        idPrefix="bctn"
        label="Mục báo cáo tuần nhanh"
        active={tab}
        onChange={setTab}
        items={[
          {
            id: 'tuan',
            label: (
              <>
                <CalendarCheck2 size={15} aria-hidden="true" /> Báo cáo tuần
              </>
            ),
          },
          { id: 'lich-su', label: `Lịch sử các tuần (${historyLoad.data?.length ?? 0})` },
        ]}
      />

      {tab === 'tuan' && (
        <div {...tabPanelProps('bctn', 'tuan')}>
          {weekLoad.loading && <Skeleton />}
          {weekLoad.error && <Notice tone="loi">{weekLoad.error}</Notice>}
          {view && (
            <>
              {!narrow && weekBar}

              {/* GY-0036: báo cáo đã gửi thì khóa ô nhập. Nói rõ lý do ngay trên đầu, có nút mở lại cho người được phép. */}
              {!editable && (
                <Notice passive tone="cho" title={lockedReason(view)}>
                  <p>{view.thaoTac.traLai ? narrow ? 'Muốn sửa số liệu thì bấm Trả về nháp để sửa ở thanh nút cuối màn hình, sửa xong gửi lại. Muốn nhập tuần khác thì bấm mũi tên cạnh tên tuần.' : 'Muốn sửa số liệu thì trả báo cáo về nháp, sửa xong gửi lại. Muốn nhập tuần khác thì bấm Tuần trước hoặc Tuần sau.' : lockedHint(view)}</p>
                  {/* GY-0036c: người không trả lại được vẫn có lối đi tiếp ngay tại chỗ, không phải tự tìm mũi tên chọn tuần. */}
                  {!view.thaoTac.traLai && view.trangThai !== 'NHAP' && view.trangThai !== 'CHUA_LAP' && (
                    // GY-0036 (mở lại lần 4): bỏ qua các tuần sau cũng đã khóa, mở thẳng tuần gần nhất còn nhập được.
                    <Button variant="phu" small onClick={() => openWeek(nextOpenWeekMonday(view.tuan.tuNgay, historyLoad.data ?? []))}>
                      Mở tuần còn nhập được (từ {formatDate(nextOpenWeekMonday(view.tuan.tuNgay, historyLoad.data ?? []))}) <ChevronRight size={16} aria-hidden="true" />
                    </Button>
                  )}
                  {view.thaoTac.traLai && !narrow && (
                    <Button variant="phu" small disabled={busy} onClick={openReturn}>
                      <RotateCcw size={16} aria-hidden="true" /> Trả về nháp để sửa
                    </Button>
                  )}
                </Notice>
              )}

              {view.lyDoTraLai && (
                <Notice passive tone="loi" title="Lý do trả lại lần trước">
                  {view.lyDoTraLai}
                </Notice>
              )}

              <KpiRow>
                <Kpi
                  label="Hạng mục đã điền tuần này"
                  value={`${view.tongHop.soHangMucDaDien} / ${view.tongHop.soHangMuc}`}
                  note={
                    view.tongHop.soHangMucDatKeHoachTuan > 0
                      ? `${view.tongHop.soHangMucDatKeHoachTuan} hạng mục đạt kế hoạch tuần`
                      : 'Nhập khối lượng tuần rồi bấm Lưu nháp'
                  }
                />
                <Kpi
                  label="Lũy kế thực tế / Kế hoạch"
                  value={
                    view.tongHop.tyLeLuyKeThucTePhanVan !== null
                      ? formatRateBp(view.tongHop.tyLeLuyKeThucTePhanVan)
                      : 'Chưa có KH'
                  }
                  note={
                    view.tongHop.tyLeLuyKeKeHoachPhanVan !== null
                      ? `Kế hoạch đến hết tuần: ${formatRateBp(view.tongHop.tyLeLuyKeKeHoachPhanVan)}`
                      : 'Chưa có kế hoạch theo tiến độ'
                  }
                />
                <Kpi
                  label="Hạng mục chậm / cần chú ý"
                  value={String(view.tongHop.soHangMucCham)}
                  tone={view.tongHop.soHangMucCham > 0 ? 'cho' : 'dat'}
                  note={`${view.tongHop.soHangMucHoanThanh} hạng mục đã đạt tổng kế hoạch`}
                />
                <Kpi
                  label="Dự báo ngày xong (ước tính)"
                  value={view.tongHop.duBaoNgayXong ? formatDate(view.tongHop.duBaoNgayXong) : 'Chưa đủ dữ liệu'}
                  tone={alertTone(view.tongHop.mucCanhBaoDuAn)}
                  note={
                    view.tongHop.duBaoNgayXong
                      ? `Ước tính · ${varianceWorkdaysText(view.tongHop.chenhLechNgayDuBao)}`
                      : view.tongHop.ngayKetThucKeHoach
                        ? `KH kết thúc: ${formatDate(view.tongHop.ngayKetThucKeHoach)}`
                        : 'Cần có tổng khối lượng kế hoạch và khối lượng thực hiện'
                  }
                />
              </KpiRow>

              <Card title="Khối lượng theo hạng mục trong tuần">
                <div className="ui-thanh ui-thanh-khung">
                  <TextInput
                    label="Tìm hạng mục / công việc"
                    placeholder="Nhập tên hạng mục, mã BOQ…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {view.hangMuc.length > 0 && (
                    <SelectInput
                      label="Lọc theo hạng mục"
                      value={filterWbsId}
                      onChange={(e) => setFilterWbsId(e.target.value)}
                    >
                      <option value="">Tất cả hạng mục</option>
                      {view.hangMuc.map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.ma} – {node.ten}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                  {editable && diaryAvailableCount > 0 && (
                    <Button variant="phu" onClick={applyDiaryToAll}>
                      <Sparkles size={16} aria-hidden="true" /> Điền nhanh từ nhật ký ({diaryAvailableCount})
                    </Button>
                  )}
                </div>

                {filteredDraftLines.length === 0 ? (
                  <EmptyState
                    title="Chưa có hạng mục nào trong tuần này."
                    hint="Dự án chưa có tiến độ, BOQ hay hạng mục phù hợp bộ lọc. Bạn có thể bấm Thêm hạng mục ở đầu trang."
                  />
                ) : narrow ? (
                  <div className="ui-bctn-ds-the">
                    {filteredDraftLines.map((line) => {
                      const meta = viewLineByKey.get(line.itemKey);
                      const unit = line.donVi || meta?.donVi || '';
                      const hasDiary = meta ? isPositiveQtyText(meta.nhatKyTuanNay) : false;
                      return (
                        <Card key={line.itemKey} className={cardToneClass(meta?.mucCanhBao ?? null)}>
                          <div className="ui-the-gon-dau">
                            <div>
                              <strong>{line.noiDung}</strong>
                              <div className="ui-chu-phu ui-chu-nho">
                                {meta?.tenHangMuc ?? 'Hạng mục mới'}
                                {meta?.maBoq ? ` · ${meta.maBoq}` : ''}
                                {unit ? ` · ĐVT: ${unit}` : ''}
                              </div>
                            </div>
                            <StatusBadge tone={alertTone(meta?.mucCanhBao ?? null)}>
                              {meta ? alertLabel(meta.mucCanhBao) : 'Dòng mới'}
                            </StatusBadge>
                          </div>

                          <div className="ui-bctn-chi-so-nho">
                            <div>
                              <span className="ui-bctn-nhan-nho">Kế hoạch tuần</span>
                              <span className="ui-bctn-so-nho">
                                {meta?.keHoachTuan ? `${formatQuantity(meta.keHoachTuan)} ${unit}` : 'Chưa có'}
                              </span>
                            </div>
                            <div>
                              <span className="ui-bctn-nhan-nho">Nhật ký tuần này</span>
                              <span className="ui-bctn-so-nho">
                                {meta ? `${formatQuantity(meta.nhatKyTuanNay)} ${unit}` : '0'}
                              </span>
                            </div>
                            <div>
                              <span className="ui-bctn-nhan-nho">Lũy kế thực tế / Tổng KH</span>
                              <span className="ui-bctn-so-nho">
                                {meta ? formatQuantity(meta.luyKeThucHien) : '0'} /{' '}
                                {meta?.tongKeHoach ? formatQuantity(meta.tongKeHoach) : '—'} {unit}
                              </span>
                            </div>
                            <div>
                              <span className="ui-bctn-nhan-nho">% lũy kế thực tế / KH</span>
                              <span className="ui-bctn-so-nho">
                                {meta?.tyLeLuyKeThucTePhanVan !== null && meta?.tyLeLuyKeThucTePhanVan !== undefined
                                  ? formatRateBp(meta.tyLeLuyKeThucTePhanVan)
                                  : '—'}{' '}
                                /{' '}
                                {meta?.tyLeLuyKeKeHoachPhanVan !== null && meta?.tyLeLuyKeKeHoachPhanVan !== undefined
                                  ? formatRateBp(meta.tyLeLuyKeKeHoachPhanVan)
                                  : '—'}
                              </span>
                            </div>
                          </div>

                          {meta && meta.tyLeLuyKeThucTePhanVan !== null && (
                            <div className={progressToneClass(meta.mucCanhBao)}>
                              <div className="ui-tien-trinh" aria-hidden="true">
                                <span style={barStyle(meta.tyLeLuyKeThucTePhanVan)} />
                              </div>
                            </div>
                          )}

                          <div className="ui-luoi-o">
                            <TextInput
                              label={`Khối lượng tuần này${unit ? ` (${unit})` : ''}`}
                              inputMode="decimal"
                              value={line.thucHienTuanNay}
                              readOnly={!editable}
                              onChange={(e) => updateLine(line.itemKey, { thucHienTuanNay: e.target.value })}
                            />
                            {(!meta || meta.nguon === 'HANG_MUC' || meta.nguon === 'TU_NHAP') && (
                              <TextInput
                                label={`Tổng KH tham khảo${unit ? ` (${unit})` : ''}`}
                                inputMode="decimal"
                                value={line.tongKeHoachNhapTay}
                                readOnly={!editable}
                                onChange={(e) => updateLine(line.itemKey, { tongKeHoachNhapTay: e.target.value })}
                              />
                            )}
                            <TextInput
                              label="Ghi chú hạng mục"
                              placeholder="Vướng mắc, thời tiết…"
                              value={line.ghiChu}
                              readOnly={!editable}
                              onChange={(e) => updateLine(line.itemKey, { ghiChu: e.target.value })}
                            />
                          </div>

                          {editable && hasDiary && meta && (
                            <div className="ui-thanh">
                              <Button
                                variant="phu"
                                small
                                onClick={() =>
                                  updateLine(line.itemKey, {
                                    thucHienTuanNay: meta.nhatKyTuanNay.replace(/\.?0+$/, ''),
                                  })
                                }
                              >
                                Lấy từ nhật ký ({formatQuantity(meta.nhatKyTuanNay)})
                              </Button>
                            </div>
                          )}

                          {meta && (
                            <div className="ui-bctn-du-bao">
                              <div className="ui-bctn-du-bao-dong">
                                <strong>Dự báo xong (ước tính): {forecastSummaryText(meta)}</strong>
                                {meta.ngayKetThucKeHoach && (
                                  <span className="ui-chu-phu ui-chu-nho">KH: {formatDate(meta.ngayKetThucKeHoach)}</span>
                                )}
                              </div>
                              <div className="ui-chu-phu ui-chu-nho">{meta.ghiChuDuBao}</div>
                              {meta.chenhLechNgayDuBao !== null && (
                                <div className="ui-chu-nho">{varianceWorkdaysText(meta.chenhLechNgayDuBao)}</div>
                              )}
                            </div>
                          )}
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <Table aria-label="Bảng khối lượng báo cáo tuần nhanh">
                    <thead>
                      <tr>
                        <th>Hạng mục &amp; nội dung</th>
                        <th>ĐVT</th>
                        <th className="num">KH tuần</th>
                        <th className="num">Nhật ký tuần</th>
                        <th>Thực hiện tuần này</th>
                        <th className="num">Lũy kế / Tổng KH</th>
                        <th>Dự báo xong (ước tính)</th>
                        <th>Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDraftLines.map((line) => {
                        const meta = viewLineByKey.get(line.itemKey);
                        const unit = line.donVi || meta?.donVi || '';
                        const hasDiary = meta ? isPositiveQtyText(meta.nhatKyTuanNay) : false;
                        return (
                          <tr key={line.itemKey} className={meta?.mucCanhBao === 'DO' ? 'ui-dong-loi' : undefined}>
                            <td className="ui-cot-rong">
                              <strong>{line.noiDung}</strong>
                              <div className="ui-chu-phu ui-chu-nho">
                                {meta?.tenHangMuc ?? 'Hạng mục mới'}
                                {meta?.maBoq ? ` · ${meta.maBoq}` : ''}
                                {meta ? ` · ${SOURCE_LABELS[meta.nguon]}` : ''}
                              </div>
                            </td>
                            <td>{unit || '—'}</td>
                            <td className="num">
                              {meta?.keHoachTuan ? formatQuantity(meta.keHoachTuan) : '—'}
                              {meta?.tyLeTuanPhanVan !== null && meta?.tyLeTuanPhanVan !== undefined && (
                                <div className="ui-chu-phu ui-chu-nho">Đạt {formatRateBp(meta.tyLeTuanPhanVan)}</div>
                              )}
                            </td>
                            <td className="num">
                              <div>{meta ? formatQuantity(meta.nhatKyTuanNay) : '0'}</div>
                              {editable && hasDiary && meta && (
                                <Button
                                  variant="chu"
                                  small
                                  onClick={() =>
                                    updateLine(line.itemKey, {
                                      thucHienTuanNay: meta.nhatKyTuanNay.replace(/\.?0+$/, ''),
                                    })
                                  }
                                >
                                  Lấy số này
                                </Button>
                              )}
                            </td>
                            <td className="ui-bctn-o-nhap-bang">
                              <TextInput
                                label={`Khối lượng tuần — ${line.noiDung}`}
                                inputMode="decimal"
                                value={line.thucHienTuanNay}
                                readOnly={!editable}
                                onChange={(e) => updateLine(line.itemKey, { thucHienTuanNay: e.target.value })}
                              />
                              {(!meta || meta.nguon === 'HANG_MUC' || meta.nguon === 'TU_NHAP') && (
                                <TextInput
                                  label={`Tổng KH tham khảo — ${line.noiDung}`}
                                  inputMode="decimal"
                                  placeholder="Tổng KH"
                                  value={line.tongKeHoachNhapTay}
                                  readOnly={!editable}
                                  onChange={(e) => updateLine(line.itemKey, { tongKeHoachNhapTay: e.target.value })}
                                />
                              )}
                            </td>
                            <td className="num ui-bctn-tien-do-cot">
                              <div>
                                {meta ? formatQuantity(meta.luyKeThucHien) : '0'} /{' '}
                                {meta?.tongKeHoach ? formatQuantity(meta.tongKeHoach) : '—'}
                              </div>
                              <div className="ui-chu-phu ui-chu-nho">
                                {meta?.tyLeLuyKeThucTePhanVan !== null && meta?.tyLeLuyKeThucTePhanVan !== undefined
                                  ? `TT ${formatRateBp(meta.tyLeLuyKeThucTePhanVan)}`
                                  : '—'}
                                {meta?.tyLeLuyKeKeHoachPhanVan !== null && meta?.tyLeLuyKeKeHoachPhanVan !== undefined
                                  ? ` · KH ${formatRateBp(meta.tyLeLuyKeKeHoachPhanVan)}`
                                  : ''}
                              </div>
                              {meta && meta.tyLeLuyKeThucTePhanVan !== null && (
                                <div className={progressToneClass(meta.mucCanhBao)}>
                                  <div className="ui-tien-trinh" aria-hidden="true">
                                    <span style={barStyle(meta.tyLeLuyKeThucTePhanVan)} />
                                  </div>
                                </div>
                              )}
                            </td>
                            <td>
                              {meta ? (
                                <>
                                  <div>
                                    <StatusBadge tone={alertTone(meta.mucCanhBao)}>
                                      {forecastSummaryText(meta)}
                                    </StatusBadge>
                                  </div>
                                  <div className="ui-chu-phu ui-chu-nho">
                                    {meta.chenhLechNgayDuBao !== null
                                      ? varianceWorkdaysText(meta.chenhLechNgayDuBao)
                                      : meta.ghiChuDuBao}
                                  </div>
                                </>
                              ) : (
                                <span className="ui-chu-phu ui-chu-nho">Lưu nháp để tính dự báo (ước tính)</span>
                              )}
                            </td>
                            <td>
                              <TextInput
                                label={`Ghi chú — ${line.noiDung}`}
                                placeholder="Ghi chú…"
                                value={line.ghiChu}
                                readOnly={!editable}
                                onChange={(e) => updateLine(line.itemKey, { ghiChu: e.target.value })}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </Table>
                )}
              </Card>

              <Card title="Ghi chú tuần và xác nhận">
                <TextArea
                  label="Tóm tắt vướng mắc / đề xuất trong tuần"
                  rows={3}
                  value={weekNote}
                  readOnly={!editable}
                  placeholder="Ví dụ: Mưa chiều thứ Năm, thiếu đá dăm, đề nghị điều thêm xe…"
                  onChange={(e) => {
                    setWeekNote(e.target.value);
                    setDirty(true);
                  }}
                />
                {(view.nguoiLap || view.nguoiGui || view.nguoiXacNhan) && (
                  <p className="ui-chu-phu ui-chu-nho">
                    {view.nguoiLap ? `Người lập: ${view.nguoiLap}. ` : ''}
                    {view.nguoiGui ? `Người gửi: ${view.nguoiGui}. ` : ''}
                    {view.nguoiXacNhan ? `Người xác nhận: ${view.nguoiXacNhan}.` : ''}
                  </p>
                )}
                {!narrow && (
                  <>
                {actionError && <Notice tone="loi">{actionError}</Notice>}
                {actionNotice && <Notice tone="dat">{actionNotice}</Notice>}

                <FormActions>
                  {view.thaoTac.luu && (
                    <Button variant="phu" disabled={busy} onClick={() => void saveDraft()}>
                      Lưu nháp
                    </Button>
                  )}
                  {(view.thaoTac.gui || (view.thaoTac.luu && draftLines.length > 0)) && (
                    <Button disabled={busy} onClick={() => void submitWeek()}>
                      <Send size={16} aria-hidden="true" /> Gửi báo cáo tuần
                    </Button>
                  )}
                  {view.thaoTac.xacNhan && (
                    <Button disabled={busy} onClick={() => void confirmWeek()}>
                      <CheckCircle2 size={16} aria-hidden="true" /> Xác nhận báo cáo tuần
                    </Button>
                  )}
                  {view.thaoTac.traLai && (
                    <Button
                      variant="nguy-hiem"
                      disabled={busy}
                      onClick={openReturn}
                    >
                      <RotateCcw size={16} aria-hidden="true" /> Trả lại về nháp
                    </Button>
                  )}
                </FormActions>
                  </>
                )}
              </Card>

              {narrow && (
                // GY-0036b: thanh nút dính đáy màn hình trên điện thoại, nằm trên thanh dưới,
                // chừa chỗ bên phải cho nút Thêm nhanh nên không che nhau.
                <div className="ui-bctn-thanh-nut" role="region" aria-label="Thao tác báo cáo tuần">
                  {actionError && <Notice tone="loi">{actionError}</Notice>}
                  {actionNotice && <Notice tone="dat">{actionNotice}</Notice>}
                  {!editable && <p className="ui-bctn-khoa">Tuần này đang khóa, chỉ xem.</p>}
                  <div className="ui-bctn-thanh-nut-hang">
                    {view.thaoTac.luu && (
                      <Button variant="phu" disabled={busy} onClick={() => void saveDraft()}>
                        Lưu nháp
                      </Button>
                    )}
                    {(view.thaoTac.gui || (view.thaoTac.luu && draftLines.length > 0)) && (
                      <Button disabled={busy} onClick={() => void submitWeek()}>
                        <Send size={16} aria-hidden="true" /> Gửi báo cáo tuần
                      </Button>
                    )}
                    {view.thaoTac.xacNhan && (
                      <Button disabled={busy} onClick={() => void confirmWeek()}>
                        <CheckCircle2 size={16} aria-hidden="true" /> Xác nhận
                      </Button>
                    )}
                    {view.thaoTac.traLai && (
                      <Button variant="phu" disabled={busy} onClick={openReturn}>
                        <RotateCcw size={16} aria-hidden="true" /> Trả về nháp để sửa
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'lich-su' && (
        <div {...tabPanelProps('bctn', 'lich-su')}>
          {historyLoad.loading && <Skeleton />}
          {historyLoad.error && <Notice tone="loi">{historyLoad.error}</Notice>}
          <Card title="Các tuần đã lập báo cáo nhanh">
            {historyLoad.data && historyLoad.data.length === 0 ? (
              <EmptyState
                title="Chưa có báo cáo tuần nhanh nào được lưu."
                hint="Mở thẻ Báo cáo tuần, điền khối lượng theo hạng mục rồi bấm Lưu nháp hoặc Gửi báo cáo tuần."
              />
            ) : (
              <DataTable
                rows={historyLoad.data ?? []}
                columns={historyColumns}
                rowKey={(r) => r.id}
                empty={{ title: 'Chưa có báo cáo tuần nhanh nào.' }}
              />
            )}
          </Card>
        </div>
      )}

      <Dialog
        open={addOpen}
        title="Thêm hạng mục vào báo cáo tuần"
        onClose={() => setAddOpen(false)}
        footer={
          <>
            {addError && <span className="ui-chu-loi" role="alert">{addError}</span>}
            <Button variant="phu" onClick={() => setAddOpen(false)}>
              Thôi
            </Button>
            <Button onClick={handleAddCustomLine}>Thêm vào bảng</Button>
          </>
        }
      >
        <div className="ui-luoi-o">
          <SelectInput
            label="Hạng mục (WBS)"
            value={newWbsId}
            onChange={(e) => {
              const id = e.target.value;
              setNewWbsId(id);
              const found = view?.hangMuc.find((h) => h.id === id);
              if (found && !newDesc.trim()) setNewDesc(found.ten);
            }}
          >
            <option value="">Chung / không gắn hạng mục</option>
            {(view?.hangMuc ?? []).map((node) => (
              <option key={node.id} value={node.id}>
                {node.ma} – {node.ten}
              </option>
            ))}
          </SelectInput>
          <TextInput
            label="Tên công việc / hạng mục"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Ví dụ: Đổ bê tông bệ trụ T2"
          />
          <TextInput
            label="Đơn vị tính"
            value={newUnit}
            onChange={(e) => setNewUnit(e.target.value)}
            placeholder="m3, tấn, m2…"
          />
          <TextInput
            label="Khối lượng thực hiện tuần này"
            inputMode="decimal"
            value={newQty}
            onChange={(e) => setNewQty(e.target.value)}
          />
          <TextInput
            label="Tổng khối lượng kế hoạch tham khảo (tùy chọn)"
            inputMode="decimal"
            value={newTotalPlan}
            onChange={(e) => setNewTotalPlan(e.target.value)}
            hint="Dùng để ước tính ngày xong khi hạng mục chưa có trong tiến độ/BOQ."
          />
        </div>
      </Dialog>

      <Dialog
        open={returnOpen}
        title="Trả lại báo cáo tuần về nháp"
        onClose={() => setReturnOpen(false)}
        footer={
          <>
            {returnError && <span className="ui-chu-loi" role="alert">{returnError}</span>}
            <Button variant="phu" onClick={() => setReturnOpen(false)}>
              Thôi
            </Button>
            <Button variant="nguy-hiem" disabled={busy} onClick={() => void submitReturn()}>
              Xác nhận trả lại
            </Button>
          </>
        }
      >
        <TextArea
          label="Lý do trả lại"
          rows={3}
          value={returnReason}
          onChange={(e) => setReturnReason(e.target.value)}
          placeholder="Ghi rõ mục cần kiểm tra hoặc bổ sung khối lượng…"
        />
      </Dialog>
    </div>
  );
}

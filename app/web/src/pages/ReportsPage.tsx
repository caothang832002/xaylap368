// M25-5 (docs/58 mục B.7): Màn hình Báo cáo dựng sẵn — mục menu "Báo cáo" (nhóm Chung, không bắt buộc chọn dự án).
// - Bên trái (máy tính) / trên (điện thoại): danh sách 6 nhóm, ô tìm, danh sách báo cáo trong phạm vi quyền.
// - Bên phải: mô tả cách tính, ô tham số động theo khai báo máy chủ, nút "Xem", "Xuất Excel", "Lưu bản này".
// - Kết quả: DataTable có dòng cộng (tổng do máy chủ trả), ô có liên kết nguồn bấm mở Dialog chứng từ gốc.
// - Điện thoại (≤ 900px): báo cáo rộng (> 6 cột) hiện dạng thẻ theo nhóm dòng, không tràn ngang ở 390px,
//   kèm khuyến nghị "xem đầy đủ trên máy tính".
// M32-8b (docs/67 mục 6.10): báo cáo nhóm "Báo cáo theo mẫu công ty" (kết quả có `boCuc`) hiện bảng tiêu đề nhiều tầng như Excel
//   (LayoutReportTable; điện thoại: thẻ, khuyên xem trên máy tính); nút "Xuất Excel theo mẫu" gọi `/bao-cao/:ma/xuat-excel-bo-cuc`,
//   lỗi có mã EXCEL_* hiện kèm mã.

import { Download, FileSpreadsheet, Play, Save } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, downloadFile } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import {
  Button,
  Card,
  Collapsible,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  Notice,
  PageHeader,
  SelectInput,
  Skeleton,
  StatusBadge,
  TextArea,
  TextInput,
  type Column,
} from '../components/ui';
import { formatDate, formatMoney, formatQuantity, label } from '../format';
import { readWorkingProject, useWorkingProject } from '../layout/working-project';
import {
  buildReportQuery,
  defaultReportParams,
  filterCatalogReports,
  formatDateTimeVn,
  formatFileSize,
  formatReportCell,
  groupReportRows,
  hasReportTotals,
  isNumericColumn,
  isWideReport,
  sourceTypeLabel,
  validateReportParams,
  vnTodayIso,
  type ProjectContractItem,
  type ReportCatalogItem,
  type ReportCatalogView,
  type ReportCellSourceLink,
  type ReportColumnDef,
  type ReportGroupCode,
  type ReportOutputRow,
  type ReportParamDef,
  type ReportRunOutput,
  type ReportSourceRecord,
  type ReportSourceResult,
  type SavedReportRunView,
} from '../reports/model';
import { href } from '../router';
import { canExportByLayout, layoutExportErrorText, outputInLayoutOrder, usesCompanyLayoutTable, type ReportRunWithLayout } from '../reports/layout';
import { LayoutReportTable } from '../reports/LayoutReportTable';
import { useNarrow } from '../schedule/useNarrow';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

interface WarehouseOption {
  id: string;
  projectId: string | null;
  ma: string;
  ten: string;
}

interface MaterialOption {
  id: string;
  ma: string;
  ten: string;
  donVi: string;
}

interface ActiveSourceDialog {
  link: ReportCellSourceLink;
  columnName: string;
}

/** Hộp thoại xem danh sách chứng từ nguồn đã cộng nên một ô báo cáo (docs/58 mục B.5, B.7, B.9 số 2). */
function ReportSourceDialog({
  active,
  narrow,
  onClose,
}: {
  active: ActiveSourceDialog | null;
  narrow: boolean;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ReportSourceResult | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    api
      .get<ReportSourceResult>(active.link.duongDanApi)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorText(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const showValue = Boolean(data && (data.tongGiaTri !== null || data.banGhi.some((r) => r.giaTri !== null)));
  const showQty = Boolean(data && (data.tongSoLuong !== null || data.banGhi.some((r) => r.soLuong !== null)));

  const columns: Column<ReportSourceRecord>[] = [
    {
      key: 'soHieu',
      header: 'Số hiệu',
      render: (r) =>
        r.duocMo && r.duongDan ? (
          <a href={href(r.duongDan)} onClick={onClose}>
            {r.soHieu || 'Mở chứng từ'}
          </a>
        ) : (
          <span>{r.soHieu || '—'}</span>
        ),
    },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    {
      key: 'dienGiai',
      header: 'Loại / Diễn giải',
      wide: true,
      render: (r) => (
        <>
          <strong>{sourceTypeLabel(r.loai)}</strong>
          {r.dienGiai ? ` — ${r.dienGiai}` : ''}
          {!r.duocMo && r.ghiChu && <div className="ui-chu-phu ui-chu-nho">{r.ghiChu}</div>}
        </>
      ),
    },
    ...(showQty ? [{ key: 'soLuong', header: 'Số lượng', numeric: true, render: (r: ReportSourceRecord) => formatQuantity(r.soLuong) }] : []),
    ...(showValue ? [{ key: 'giaTri', header: 'Giá trị (đ)', numeric: true, render: (r: ReportSourceRecord) => formatMoney(r.giaTri) }] : []),
    {
      key: 'mo',
      header: 'Quyền mở',
      render: (r) =>
        r.duocMo && r.duongDan ? (
          <a href={href(r.duongDan)} onClick={onClose}>
            Mở chứng từ
          </a>
        ) : (
          <StatusBadge tone="nhap">Không có quyền mở</StatusBadge>
        ),
    },
  ];

  return (
    <Dialog
      open={Boolean(active)}
      title={active ? `Chứng từ nguồn — ${active.columnName}` : 'Chứng từ nguồn'}
      onClose={onClose}
      footer={
        <Button variant="phu" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      {loading && <Skeleton lines={3} />}
      {error && <Notice tone="loi">{error}</Notice>}
      {data && (
        <>
          <p className="ui-chu-phu ui-chu-nho">
            Tổng số chứng từ: <strong>{data.tongSoBanGhi}</strong>
            {data.tongSoLuong !== null && (
              <>
                {' · '}Tổng số lượng: <strong>{formatQuantity(data.tongSoLuong)}</strong>
              </>
            )}
            {data.tongGiaTri !== null && (
              <>
                {' · '}Tổng giá trị: <strong>{formatMoney(data.tongGiaTri)} đ</strong>
              </>
            )}
          </p>
          {data.banGhi.length === 0 ? (
            <EmptyState title="Không có chứng từ phát sinh cho ô này." />
          ) : narrow ? (
            <ul className="ui-ds-the">
              {data.banGhi.map((r, idx) => (
                <li key={`${r.id ?? r.soHieu}-${idx}`} className="ui-the">
                  <div className="ui-bc-o-hang">
                    <span className="ui-bc-o-nhan">Số hiệu</span>
                    <span className="ui-bc-o-gia-tri">
                      {r.duocMo && r.duongDan ? (
                        <a href={href(r.duongDan)} onClick={onClose}>
                          {r.soHieu || 'Mở chứng từ'}
                        </a>
                      ) : (
                        <strong>{r.soHieu || '—'}</strong>
                      )}
                    </span>
                  </div>
                  <div className="ui-bc-o-hang">
                    <span className="ui-bc-o-nhan">Ngày</span>
                    <span className="ui-bc-o-gia-tri">{formatDate(r.ngay)}</span>
                  </div>
                  <div className="ui-bc-o-hang">
                    <span className="ui-bc-o-nhan">Diễn giải</span>
                    <span className="ui-bc-o-gia-tri">
                      {sourceTypeLabel(r.loai)}
                      {r.dienGiai ? ` — ${r.dienGiai}` : ''}
                    </span>
                  </div>
                  {showQty && (
                    <div className="ui-bc-o-hang">
                      <span className="ui-bc-o-nhan">Số lượng</span>
                      <span className="ui-bc-o-gia-tri">{formatQuantity(r.soLuong)}</span>
                    </div>
                  )}
                  {showValue && (
                    <div className="ui-bc-o-hang">
                      <span className="ui-bc-o-nhan">Giá trị (đ)</span>
                      <span className="ui-bc-o-gia-tri">{formatMoney(r.giaTri)}</span>
                    </div>
                  )}
                  {!r.duocMo && (
                    <p className="ui-chu-phu ui-chu-nho">
                      <StatusBadge tone="nhap">Không có quyền mở</StatusBadge> {r.ghiChu ?? ''}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <DataTable
              caption={`Chứng từ nguồn của cột ${data.tenCot}`}
              columns={columns}
              rows={data.banGhi}
              rowKey={(r, i) => `${r.id ?? r.soHieu}-${i}`}
            />
          )}
        </>
      )}
    </Dialog>
  );
}

/** Kết quả dạng thẻ theo nhóm dòng trên điện thoại cho báo cáo rộng (> 6 cột), không tràn ngang ở 390px. */
function MobileReportCards({
  output,
  onOpenSource,
}: {
  output: ReportRunOutput;
  onOpenSource: (link: ReportCellSourceLink, col: ReportColumnDef) => void;
}) {
  if (output.dong.length === 0) {
    return <EmptyState title="Không có số liệu phù hợp với bộ lọc đã chọn." hint="Thử đổi khoảng ngày hoặc phạm vi dự án, kho." />;
  }
  const groups = groupReportRows(output.dong);
  const showTotals = hasReportTotals(output);
  return (
    <>
      {groups.map((group) => (
        <section key={group.tenNhom} className="ui-bc-the-nhom" aria-label={group.tenNhom}>
          <h3>
            {group.tenNhom} ({group.dong.length})
          </h3>
          <div className="ui-bc-the-luoi">
            {group.dong.map((row) => (
              <Card key={row.key}>
                {output.cot.map((col) => {
                  const text = formatReportCell(col, row.o[col.ma], output.daCheCot);
                  const link = row.nguon[col.ma];
                  return (
                    <div key={col.ma} className="ui-bc-o-hang">
                      <span className="ui-bc-o-nhan">{col.ten}</span>
                      <span className="ui-bc-o-gia-tri">
                        {link ? (
                          <Button
                            variant="chu"
                            small
                            className="ui-o-nguon"
                            aria-label={`Xem chứng từ nguồn ${col.ten}: ${text}`}
                            onClick={() => onOpenSource(link, col)}
                          >
                            {text}
                          </Button>
                        ) : (
                          text
                        )}
                      </span>
                    </div>
                  );
                })}
              </Card>
            ))}
          </div>
        </section>
      ))}
      {showTotals && (
        <Card title="Tổng cộng">
          {output.cot
            .filter((col) => col.coTong && output.tong[col.ma] !== undefined && output.tong[col.ma] !== null)
            .map((col) => (
              <div key={col.ma} className="ui-bc-o-hang">
                <span className="ui-bc-o-nhan">{col.ten}</span>
                <strong className="ui-bc-o-gia-tri">{formatReportCell(col, output.tong[col.ma], output.daCheCot)}</strong>
              </div>
            ))}
        </Card>
      )}
    </>
  );
}

/** Kết quả báo cáo dạng bảng DataTable có dòng cộng (tổng lấy trực tiếp từ máy chủ). */
function DesktopReportTable({
  output,
  onOpenSource,
}: {
  output: ReportRunOutput;
  onOpenSource: (link: ReportCellSourceLink, col: ReportColumnDef) => void;
}) {
  const showTotals = hasReportTotals(output);
  const columns: Column<ReportOutputRow>[] = output.cot.map((col) => ({
    key: col.ma,
    header: col.ten,
    numeric: isNumericColumn(col),
    wide: !isNumericColumn(col) && (col.doRong ?? 0) >= 24,
    render: (row) => {
      const text = formatReportCell(col, row.o[col.ma], output.daCheCot);
      const link = row.nguon[col.ma];
      if (link) {
        return (
          <Button
            variant="chu"
            small
            className="ui-o-nguon"
            aria-label={`Xem chứng từ nguồn ${col.ten}: ${text}`}
            onClick={() => onOpenSource(link, col)}
          >
            {text}
          </Button>
        );
      }
      return text;
    },
  }));

  const footer = showTotals
    ? (col: Column<ReportOutputRow>, index: number) => {
        if (index === 0) return 'Tổng cộng';
        const def = output.cot[index];
        if (!def?.coTong) return '';
        const totalVal = output.tong[def.ma];
        if (totalVal === undefined || totalVal === null || totalVal === '') return '';
        return formatReportCell(def, totalVal, output.daCheCot);
      }
    : undefined;

  return (
    <DataTable
      caption={output.tenBaoCao}
      columns={columns}
      rows={output.dong}
      rowKey={(r) => r.key}
      footer={footer}
      empty={{
        title: 'Không có số liệu phù hợp với bộ lọc đã chọn.',
        hint: 'Thử đổi khoảng ngày hoặc phạm vi dự án, kho rồi bấm Xem lại.',
      }}
    />
  );
}

/** Ô nhập một tham số báo cáo theo khai báo kiểu từ danh mục máy chủ. */
function ParamInput({
  param,
  value,
  onChange,
  projects,
  warehouses,
  materials,
  contracts,
  selectedProjectId,
}: {
  param: ReportParamDef;
  value: string;
  onChange: (next: string) => void;
  projects: readonly ProjectOption[];
  warehouses: readonly WarehouseOption[];
  materials: readonly MaterialOption[];
  contracts: readonly ProjectContractItem[];
  selectedProjectId: string;
}) {
  if (param.loai === 'duAn') {
    return (
      <SelectInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{param.batBuoc ? '— Chọn dự án —' : '— Tất cả dự án trong phạm vi quyền —'}</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} — {p.name}
          </option>
        ))}
      </SelectInput>
    );
  }
  if (param.loai === 'kho') {
    const list = selectedProjectId ? warehouses.filter((w) => w.projectId === selectedProjectId) : warehouses;
    return (
      <SelectInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{param.batBuoc ? '— Chọn kho —' : '— Tất cả kho —'}</option>
        {list.map((w) => (
          <option key={w.id} value={w.id}>
            {w.ma} — {w.ten}
          </option>
        ))}
      </SelectInput>
    );
  }
  if (param.loai === 'vatTu') {
    return (
      <SelectInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{param.batBuoc ? '— Chọn vật tư —' : '— Tất cả vật tư —'}</option>
        {materials.map((m) => (
          <option key={m.id} value={m.id}>
            {m.ma} — {m.ten} ({m.donVi})
          </option>
        ))}
      </SelectInput>
    );
  }
  if (param.loai === 'hopDong') {
    return (
      <SelectInput
        label={param.ten}
        required={param.batBuoc}
        hint={selectedProjectId ? param.moTa : 'Chọn dự án trước để nạp danh sách hợp đồng.'}
        value={value}
        disabled={!selectedProjectId}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{param.batBuoc ? '— Chọn hợp đồng —' : '— Tất cả hợp đồng —'}</option>
        {contracts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.number} ({label(c.direction)}){c.title ? ` — ${c.title}` : ''}
          </option>
        ))}
      </SelectInput>
    );
  }
  if (param.loai === 'ngay') {
    return (
      <DateInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (param.loai === 'luaChon') {
    return (
      <SelectInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {!param.batBuoc && <option value="">— Tất cả —</option>}
        {(param.luaChon ?? []).map((opt) => (
          <option key={opt.giaTri} value={opt.giaTri}>
            {opt.nhan}
          </option>
        ))}
      </SelectInput>
    );
  }
  if (param.loai === 'thang') {
    return (
      <TextInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa ?? 'Định dạng YYYY-MM (ví dụ 2026-11).'}
        placeholder="YYYY-MM"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (param.loai === 'tuan') {
    return (
      <TextInput
        label={param.ten}
        required={param.batBuoc}
        hint={param.moTa}
        placeholder="Ví dụ 2026-W48 hoặc 2026-11-30"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <TextInput
      label={param.ten}
      required={param.batBuoc}
      hint={param.moTa}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Bảng các bản báo cáo đã lưu gần đây (SavedReportRun) kèm nút tải Excel. */
function SavedRunsSection({
  reportCode,
  refreshKey,
}: {
  reportCode: string;
  refreshKey: number;
}) {
  const saved = useLoad(() => api.get<SavedReportRunView[]>(`/bao-cao/da-luu?maBaoCao=${encodeURIComponent(reportCode)}`), [reportCode, refreshKey]);
  const [downloadErr, setDownloadErr] = useState<string | null>(null);

  return (
    <Collapsible title="Bản đã lưu gần đây">
      {downloadErr && <Notice tone="loi">{downloadErr}</Notice>}
      <Status state={saved}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title="Chưa có bản nào được lưu cho báo cáo này."
              hint='Mặc định phần mềm không lưu khi xem. Bấm "Lưu bản này" khi cần chụp tệp Excel để đối chiếu hoặc gửi kèm.'
            />
          ) : (
            <ul className="ui-ds-gon">
              {rows.map((r) => (
                <li key={r.id}>
                  <Button
                    variant="chu"
                    small
                    onClick={async () => {
                      setDownloadErr(null);
                      try {
                        await downloadFile(r.duongDanTai, r.tenTep);
                      } catch (e) {
                        setDownloadErr(errorText(e));
                      }
                    }}
                  >
                    {r.tenTep}
                  </Button>{' '}
                  <span className="ui-chu-phu ui-chu-nho">
                    {formatDateTimeVn(r.luuLuc)} · {r.nguoiLuu?.hoTen ?? '—'} · {r.soDong} dòng · {formatFileSize(r.kichThuoc)}
                    {r.daCheCot ? ' · Đã che cột nhạy cảm' : ''}
                    {r.ghiChu ? ` · ${r.ghiChu}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </Status>
    </Collapsible>
  );
}

export function ReportsPage({ code }: { code: string | null }) {
  const narrow = useNarrow();
  const workingFromContext = useWorkingProject();
  const workingProjectId = workingFromContext ?? readWorkingProject();

  const catalog = useLoad(() => api.get<ReportCatalogView>('/bao-cao/danh-muc'), []);
  const [selectedGroup, setSelectedGroup] = useState<ReportGroupCode | 'TAT_CA'>('TAT_CA');
  const [search, setSearch] = useState('');
  const [selectedCode, setSelectedCode] = useState<string | null>(code);

  // Đồng bộ khi người dùng đổi địa chỉ #/bao-cao/<mã>.
  useEffect(() => {
    if (code) setSelectedCode(code);
  }, [code]);

  const allReports = catalog.data?.baoCao ?? [];
  const filteredReports = useMemo(
    () => filterCatalogReports(allReports, selectedGroup, search),
    [allReports, selectedGroup, search],
  );

  // Chọn mặc định báo cáo đầu tiên khi chưa chọn hoặc mã không có trong danh mục được phép.
  const activeReport: ReportCatalogItem | null = useMemo(() => {
    if (!allReports.length) return null;
    if (selectedCode) {
      const exact = allReports.find((r) => r.ma === selectedCode);
      if (exact) return exact;
    }
    return filteredReports[0] ?? allReports[0] ?? null;
  }, [allReports, filteredReports, selectedCode]);

  const [paramState, setParamState] = useState<{ code: string; values: Record<string, string> } | null>(null);
  const defaultValues = useMemo(
    () => (activeReport ? defaultReportParams(activeReport, workingProjectId, vnTodayIso()) : {}),
    [activeReport, workingProjectId],
  );
  const params = useMemo(
    () => (activeReport && paramState?.code === activeReport.ma ? paramState.values : defaultValues),
    [activeReport, paramState, defaultValues],
  );
  const setParams = (updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => {
    if (!activeReport) return;
    setParamState((prev) => {
      const base = prev?.code === activeReport.ma ? prev.values : defaultValues;
      const next = typeof updater === 'function' ? updater(base) : updater;
      return { code: activeReport.ma, values: next };
    });
  };
  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [output, setOutput] = useState<ReportRunWithLayout | null>(null);
  const [exportingLayout, setExportingLayout] = useState(false);
  const [activeSource, setActiveSource] = useState<ActiveSourceDialog | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveNote, setSaveNote] = useState('');
  const [savedNotice, setSavedNotice] = useState<SavedReportRunView | null>(null);
  const [savedRefresh, setSavedRefresh] = useState(0);

  // Nạp danh sách chọn cho các kiểu tham số khi báo cáo đang chọn thực sự dùng tới chúng.
  const needsProjects = Boolean(activeReport?.thamSo.some((p) => p.loai === 'duAn'));
  const needsWarehouses = Boolean(activeReport?.thamSo.some((p) => p.loai === 'kho'));
  const needsMaterials = Boolean(activeReport?.thamSo.some((p) => p.loai === 'vatTu'));
  const needsContracts = Boolean(activeReport?.thamSo.some((p) => p.loai === 'hopDong'));

  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [materials, setMaterials] = useState<MaterialOption[]>([]);
  const [contracts, setContracts] = useState<ProjectContractItem[]>([]);

  useEffect(() => {
    if (!needsProjects) return;
    let cancelled = false;
    api
      .get<ProjectOption[]>('/du-an')
      .then((list) => !cancelled && setProjects(Array.isArray(list) ? list : []))
      .catch(() => !cancelled && setProjects([]));
    return () => {
      cancelled = true;
    };
  }, [needsProjects]);

  useEffect(() => {
    if (!needsWarehouses) return;
    let cancelled = false;
    api
      .get<WarehouseOption[]>('/kho')
      .then((list) => !cancelled && setWarehouses(Array.isArray(list) ? list : []))
      .catch(() => !cancelled && setWarehouses([]));
    return () => {
      cancelled = true;
    };
  }, [needsWarehouses]);

  useEffect(() => {
    if (!needsMaterials) return;
    let cancelled = false;
    api
      .get<MaterialOption[]>('/vat-tu')
      .then((list) => !cancelled && setMaterials(Array.isArray(list) ? list : []))
      .catch(() => !cancelled && setMaterials([]));
    return () => {
      cancelled = true;
    };
  }, [needsMaterials]);

  const currentProjectId = params.projectId ?? '';
  useEffect(() => {
    if (!needsContracts || !currentProjectId) {
      setContracts([]);
      return;
    }
    let cancelled = false;
    api
      .get<ProjectContractItem[]>(`/du-an/${currentProjectId}/hop-dong`)
      .then((list) => !cancelled && setContracts(Array.isArray(list) ? list : []))
      .catch(() => !cancelled && setContracts([]));
    return () => {
      cancelled = true;
    };
  }, [needsContracts, currentProjectId]);

  // Đặt lại kết quả khi đổi báo cáo.
  useEffect(() => {
    if (!activeReport) return;
    setOutput(null);
    setRunError(null);
    setSavedNotice(null);
    setActiveSource(null);
  }, [activeReport?.ma]);

  // Khi dự án nạp xong và báo cáo bắt buộc chọn dự án mà chưa có giá trị -> chọn dự án đầu tiên.
  useEffect(() => {
    if (!activeReport || !projects.length) return;
    const projectParam = activeReport.thamSo.find((p) => p.loai === 'duAn');
    if (!projectParam?.batBuoc) return;
    setParams((prev) => {
      const cur = prev[projectParam.ma];
      if (cur && projects.some((p) => p.id === cur)) return prev;
      return { ...prev, [projectParam.ma]: projects[0].id };
    });
  }, [activeReport?.ma, projects]);

  function selectReport(report: ReportCatalogItem) {
    setSelectedCode(report.ma);
    window.location.hash = href(`bao-cao/${encodeURIComponent(report.ma)}`);
  }

  function updateParam(ma: string, value: string) {
    setParams((prev) => {
      const next = { ...prev, [ma]: value };
      // Đổi dự án thì xóa chọn kho/hợp đồng cũ để tránh lệch dự án.
      if (ma === 'projectId') {
        if ('khoId' in next) next.khoId = '';
        if ('hopDongId' in next) next.hopDongId = '';
      }
      return next;
    });
  }

  async function handleRun(e?: FormEvent) {
    e?.preventDefault();
    if (!activeReport) return;
    const problem = validateReportParams(activeReport, params);
    if (problem) {
      setRunError(problem);
      return;
    }
    setRunning(true);
    setRunError(null);
    try {
      const qs = buildReportQuery(activeReport, params);
      const path = `/bao-cao/${encodeURIComponent(activeReport.ma)}${qs ? `?${qs}` : ''}`;
      const result = await api.get<ReportRunWithLayout>(path);
      setOutput(result);
    } catch (err) {
      setRunError(errorText(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleExport() {
    if (!activeReport) return;
    const problem = validateReportParams(activeReport, params);
    if (problem) {
      setRunError(problem);
      return;
    }
    setExporting(true);
    setRunError(null);
    try {
      const qs = buildReportQuery(activeReport, params);
      const path = `/bao-cao/${encodeURIComponent(activeReport.ma)}/xuat-excel${qs ? `?${qs}` : ''}`;
      const fileName = `bao-cao-${activeReport.ma.toLowerCase()}-${vnTodayIso()}.xlsx`;
      await downloadFile(path, fileName);
    } catch (err) {
      setRunError(errorText(err));
    } finally {
      setExporting(false);
    }
  }

  /** M32-8b (docs/67 mục 6.10): xuất Excel theo bố cục cấu hình; lỗi có mã EXCEL_* hiện kèm mã để báo quản trị. */
  async function handleExportLayout() {
    if (!activeReport) return;
    const problem = validateReportParams(activeReport, params);
    if (problem) {
      setRunError(problem);
      return;
    }
    setExportingLayout(true);
    setRunError(null);
    try {
      const qs = buildReportQuery(activeReport, params);
      const path = `/bao-cao/${encodeURIComponent(activeReport.ma)}/xuat-excel-bo-cuc${qs ? `?${qs}` : ''}`;
      const fileName = `bao-cao-${activeReport.ma.toLowerCase()}-theo-mau-${vnTodayIso()}.xlsx`;
      await downloadFile(path, fileName);
    } catch (err) {
      setRunError(layoutExportErrorText(err));
    } finally {
      setExportingLayout(false);
    }
  }

  async function handleSaveSnapshot() {
    if (!activeReport) return;
    const problem = validateReportParams(activeReport, params);
    if (problem) {
      setRunError(problem);
      setSaveDialogOpen(false);
      return;
    }
    setSaving(true);
    setRunError(null);
    try {
      const thamSo: Record<string, string> = {};
      for (const p of activeReport.thamSo) {
        const val = (params[p.ma] ?? '').trim();
        if (val) thamSo[p.ma] = val;
      }
      const saved = await api.post<SavedReportRunView>(`/bao-cao/${encodeURIComponent(activeReport.ma)}/luu`, {
        thamSo,
        ghiChu: saveNote.trim() || null,
      });
      setSavedNotice(saved);
      setSaveNote('');
      setSaveDialogOpen(false);
      setSavedRefresh((n) => n + 1);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : errorText(err);
      setRunError(msg);
      setSaveDialogOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <PageHeader title="Báo cáo">
        <p className="ui-chu-phu">Danh mục báo cáo dựng sẵn lấy trực tiếp từ dữ liệu gốc của các phân hệ. Bấm vào ô số có gạch chân để xem chứng từ nguồn.</p>
      </PageHeader>

      <Status state={catalog}>
        {(cat) =>
          cat.baoCao.length === 0 ? (
            <EmptyState
              title="Chưa có báo cáo nào trong phạm vi quyền của bạn."
              hint="Danh mục chỉ hiện những báo cáo mà tài khoản của bạn được phép chạy ở ít nhất một dự án."
            />
          ) : (
            <div className="ui-bc-khung">
              {/* Bên trái (máy tính) hoặc phía trên (điện thoại): nhóm, ô tìm, danh sách báo cáo */}
              <Card title="Danh mục báo cáo">
                <TextInput
                  label="Tìm báo cáo"
                  placeholder="Tìm theo tên, mã, mô tả…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className="ui-bc-nhom-ds" role="group" aria-label="Nhóm báo cáo">
                  <Button
                    variant={selectedGroup === 'TAT_CA' ? 'chinh' : 'phu'}
                    small
                    onClick={() => setSelectedGroup('TAT_CA')}
                  >
                    Tất cả ({cat.baoCao.length})
                  </Button>
                  {cat.nhom.map((g) => (
                    <Button
                      key={g.ma}
                      variant={selectedGroup === g.ma ? 'chinh' : 'phu'}
                      small
                      onClick={() => setSelectedGroup(g.ma)}
                    >
                      {g.ten} ({g.soBaoCao})
                    </Button>
                  ))}
                </div>
                {filteredReports.length === 0 ? (
                  <EmptyState title="Không tìm thấy báo cáo phù hợp." hint="Xóa từ khóa tìm hoặc chọn nhóm Tất cả." />
                ) : (
                  <ul className="ui-bc-ds" aria-label="Danh sách báo cáo">
                    {filteredReports.map((r) => {
                      const active = activeReport?.ma === r.ma;
                      return (
                        <li key={r.ma}>
                          <Button
                            variant="chu"
                            className={active ? 'ui-bc-muc ui-bc-muc-chon' : 'ui-bc-muc'}
                            aria-current={active ? 'true' : undefined}
                            onClick={() => selectReport(r)}
                          >
                            <span>
                              <strong>{r.ten}</strong>
                              <span className="ui-chu-phu ui-chu-nho">
                                {' '}
                                · {r.tenNhom} ({r.ma})
                              </span>
                            </span>
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>

              {/* Bên phải (máy tính) hoặc phía dưới (điện thoại): cách tính, tham số, kết quả */}
              <div>
                {activeReport && (
                  <>
                    <Card
                      title={activeReport.ten}
                      actions={
                        <div className="ui-thanh">
                          <StatusBadge tone="tin">{activeReport.tenNhom}</StatusBadge>
                          {activeReport.coDuLieuNhayCam && <StatusBadge tone="cho">Ghi nhật ký khi xuất Excel</StatusBadge>}
                        </div>
                      }
                    >
                      <p>{activeReport.moTa}</p>
                      {/* GY-0036: người thử vào nhầm trang này để nhập khối lượng tuần (trang chỉ xem) nên có đường sang trang nhập. */}
                      {activeReport.ma === 'TUAN_DU_AN' && workingProjectId && (
                        <p>
                          Trang này chỉ để xem số đã tổng hợp. Muốn nhập khối lượng tuần thì mở{' '}
                          <a href={href(`du-an/${workingProjectId}/bao-cao-tuan-nhanh`)}>Báo cáo tuần nhanh</a>.
                        </p>
                      )}
                      <Notice passive tone="tin" title="Cách tính">
                        {activeReport.cachTinh}{' '}
                        <span className="ui-chu-phu">Số liệu quản trị nội bộ, không phải báo cáo theo mẫu nhà nước.</span>
                      </Notice>

                      <form onSubmit={handleRun} aria-label="Tham số báo cáo">
                        <div className="ui-luoi-o">
                          {activeReport.thamSo.map((p) => (
                            <ParamInput
                              key={p.ma}
                              param={p}
                              value={params[p.ma] ?? ''}
                              onChange={(val) => updateParam(p.ma, val)}
                              projects={projects}
                              warehouses={warehouses}
                              materials={materials}
                              contracts={contracts}
                              selectedProjectId={currentProjectId}
                            />
                          ))}
                        </div>
                        <div className="ui-thanh">
                          <Button type="submit" icon={<Play />} disabled={running}>
                            {running ? 'Đang chạy…' : 'Xem'}
                          </Button>
                          <Button variant="phu" icon={<Download />} disabled={exporting} onClick={handleExport}>
                            {exporting ? 'Đang xuất…' : 'Xuất Excel'}
                          </Button>
                          {canExportByLayout(activeReport, output) && (
                            <Button variant="phu" icon={<FileSpreadsheet />} disabled={exportingLayout} onClick={handleExportLayout}>
                              {exportingLayout ? 'Đang xuất theo mẫu…' : 'Xuất Excel theo mẫu'}
                            </Button>
                          )}
                          <Button variant="phu" icon={<Save />} disabled={saving} onClick={() => setSaveDialogOpen(true)}>
                            Lưu bản này
                          </Button>
                        </div>
                      </form>

                      {runError && <Notice tone="loi">{runError}</Notice>}
                      {savedNotice && (
                        <Notice tone="dat" title="Đã lưu bản báo cáo">
                          Tệp <strong>{savedNotice.tenTep}</strong> ({savedNotice.soDong} dòng).{' '}
                          <Button
                            variant="chu"
                            small
                            onClick={() => downloadFile(savedNotice.duongDanTai, savedNotice.tenTep).catch((e) => setRunError(errorText(e)))}
                          >
                            Tải tệp vừa lưu
                          </Button>
                        </Notice>
                      )}
                    </Card>

                    {running && <Skeleton lines={5} />}

                    {output && !running && (
                      <Card
                        title={`Kết quả: ${output.tenBaoCao}`}
                        actions={
                          <span className="ui-chu-phu ui-chu-nho">
                            {output.dong.length} dòng · Chạy lúc {formatDateTimeVn(output.chayLuc)} · {output.nguoiChay.hoTen}
                          </span>
                        }
                      >
                        <p className="ui-chu-phu ui-chu-nho">{output.nhanThamSo}</p>
                        {output.ghiChu.map((note, idx) => (
                          <Notice key={idx} passive tone="cho">
                            {note}
                          </Notice>
                        ))}
                        {usesCompanyLayoutTable(output) ? (
                          narrow ? (
                            <>
                              <Notice passive tone="tin" title="Nên xem đầy đủ trên máy tính">
                                Báo cáo theo mẫu công ty có tiêu đề nhiều tầng như tệp Excel — nên xem trên máy tính hoặc bấm "Xuất Excel theo mẫu". Trên điện thoại mỗi dòng hiện thành một thẻ.
                              </Notice>
                              <MobileReportCards
                                output={outputInLayoutOrder(output)}
                                onOpenSource={(link, col) => setActiveSource({ link, columnName: col.ten })}
                              />
                            </>
                          ) : (
                            <LayoutReportTable
                              output={output}
                              view={output.boCuc}
                              onOpenSource={(link, col) => setActiveSource({ link, columnName: col.ten })}
                            />
                          )
                        ) : narrow && isWideReport(output.cot) ? (
                          <>
                            <Notice passive tone="tin" title="Nên xem đầy đủ trên máy tính">
                              Báo cáo có {output.cot.length} cột — nên xem đầy đủ trên máy tính để đối chiếu toàn bộ cột. Trên điện thoại các dòng được gom theo nhóm dưới dạng thẻ để tránh cuộn ngang.
                            </Notice>
                            <MobileReportCards
                              output={output}
                              onOpenSource={(link, col) => setActiveSource({ link, columnName: col.ten })}
                            />
                          </>
                        ) : (
                          <DesktopReportTable
                            output={output}
                            onOpenSource={(link, col) => setActiveSource({ link, columnName: col.ten })}
                          />
                        )}
                      </Card>
                    )}

                    <SavedRunsSection reportCode={activeReport.ma} refreshKey={savedRefresh} />
                  </>
                )}
              </div>
            </div>
          )
        }
      </Status>

      <ReportSourceDialog active={activeSource} narrow={narrow} onClose={() => setActiveSource(null)} />

      <Dialog
        open={saveDialogOpen}
        title={activeReport ? `Lưu bản báo cáo — ${activeReport.ten}` : 'Lưu bản báo cáo'}
        onClose={() => setSaveDialogOpen(false)}
        footer={
          <>
            <Button variant="phu" onClick={() => setSaveDialogOpen(false)}>
              Thôi
            </Button>
            <Button disabled={saving} onClick={handleSaveSnapshot}>
              {saving ? 'Đang lưu…' : 'Xác nhận lưu'}
            </Button>
          </>
        }
      >
        <p className="ui-chu-phu">
          Hệ thống sẽ chạy lại báo cáo theo bộ tham số đang chọn và lưu tệp Excel đã che đúng cột theo quyền của bạn.
        </p>
        <TextArea
          label="Ghi chú bản lưu (tùy chọn)"
          placeholder="Ví dụ: Chốt số liệu họp giao ban tuần 48"
          value={saveNote}
          onChange={(e) => setSaveNote(e.target.value)}
        />
      </Dialog>
    </section>
  );
}

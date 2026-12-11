// VC-7 (docs/74): khối giao diện kiểm xung đột giữa hai mô hình IFC theo hộp bao cấu kiện, tạo tồn tại ghim trên mô hình.
// Chỉ dùng bộ thành phần app/web/src/components/ui (docs/60); không tự tính hình học trên trình duyệt (máy chủ tính và lưu).
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import {
  Button, Card, CheckInput, DataTable, DateInput, Dialog, Kpi, KpiRow, Notice, SelectInput, StatusBadge, TextArea, TextInput,
  type Column,
} from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import {
  CLASH_ISSUE_KINDS, CLASH_ISSUE_SEVERITIES, CLASH_STATUS_LABELS, CLASH_STATUS_TONE,
  EMPTY_CLASH_ISSUE_FORM, EMPTY_RUN_CLASH_FORM, clashElementText, toBatchClashIssuePayload, toClashIssuePayload, toRunClashPayload, versionText,
  type ClashItem, type ClashItemStatus, type ClashIssueForm, type ClashRunDetail, type ClashRunSummary, type ModelRow, type RunClashForm,
} from './model';

const DEFAULT_DISCLAIMER =
  'Kết quả kiểm xung đột theo hộp bao cấu kiện chỉ là gợi ý để kỹ sư xem lại, không thay thế kiểm tra thiết kế chi tiết.';

function modelOptionText(row: ModelRow): string {
  const ver = versionText(row);
  return ver === '—' ? `${row.ten} (${row.tep})` : `${row.ten} — ${ver}`;
}

export function BimClashSection({ projectId, models }: { projectId: string; models: readonly ModelRow[] }) {
  const canEditModel = usePermission('BAN_VE_SUA', projectId);
  const canOpenIssue = usePermission('TON_TAI_MO', projectId);
  const canRun = canEditModel || canOpenIssue;

  const runs = useLoad(() => api.get<ClashRunSummary[]>(`/du-an/${projectId}/mo-hinh/xung-dot`).catch(() => []), [projectId]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const activeRunId = selectedRunId ?? runs.data?.[0]?.id ?? null;
  const runDetail = useLoad(
    () => (activeRunId ? api.get<ClashRunDetail>(`/luot-xung-dot-bim/${activeRunId}`) : Promise.resolve(null)),
    [activeRunId],
  );

  const [runForm, setRunForm] = useState<RunClashForm>(EMPTY_RUN_CLASH_FORM);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ClashItemStatus>('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [issueTarget, setIssueTarget] = useState<ClashItem | null>(null);
  const [issueForm, setIssueForm] = useState<ClashIssueForm>(EMPTY_CLASH_ISSUE_FORM);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchForm, setBatchForm] = useState<ClashIssueForm>(EMPTY_CLASH_ISSUE_FORM);
  const [ignoreTarget, setIgnoreTarget] = useState<ClashItem | null>(null);
  const [ignoreReason, setIgnoreReason] = useState('');

  const reloadAll = () => {
    setSelectedIds([]);
    runs.reload();
    runDetail.reload();
  };

  const toggleSelected = (id: string, checked: boolean) => {
    setSelectedIds((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));
  };

  const detail = runDetail.data;
  const openItems = (detail?.xungDot ?? []).filter((item) => item.trangThai === 'CHO_XEM');
  const visibleItems = (detail?.xungDot ?? []).filter((item) => statusFilter === 'ALL' || item.trangThai === statusFilter);

  const runColumns: Column<ClashRunSummary>[] = [
    { key: 'luc', header: 'Thời điểm', render: (r) => formatDate(r.luc) },
    { key: 'cap', header: 'Cặp mô hình', wide: true, render: (r) => `${r.tenMoHinhA} ↔ ${r.tenMoHinhB}` },
    { key: 'dung-sai', header: 'Dung sai (mm)', numeric: true, render: (r) => r.dungSaiMm.toLocaleString('vi-VN') },
    { key: 'so', header: 'Xung đột', numeric: true, render: (r) => `${r.soXungDot.toLocaleString('vi-VN')}${r.cat ? '+' : ''}` },
    {
      key: 'tt',
      header: 'Xử lý',
      render: (r) => (
        <span className="ui-thanh">
          <StatusBadge tone="cho">Chờ xem: {r.demTrangThai.choXem}</StatusBadge>
          <StatusBadge tone="dat">Tồn tại: {r.demTrangThai.daTaoTonTai}</StatusBadge>
          {r.demTrangThai.boQua > 0 && <StatusBadge tone="nhap">Bỏ qua: {r.demTrangThai.boQua}</StatusBadge>}
        </span>
      ),
    },
    {
      key: 'xem',
      header: 'Chi tiết',
      render: (r) => (
        <Button
          variant={r.id === activeRunId ? 'chinh' : 'phu'}
          small
          onClick={() => {
            setSelectedRunId(r.id);
            setSelectedIds([]);
          }}
        >
          {r.id === activeRunId ? 'Đang xem' : 'Xem'}
        </Button>
      ),
    },
  ];

  const clashColumns: Column<ClashItem>[] = [
    ...(canOpenIssue
      ? [
          {
            key: 'chon',
            header: 'Chọn',
            render: (item: ClashItem) =>
              item.trangThai === 'CHO_XEM' ? (
                <CheckInput
                  aria-label={`Chọn xung đột #${item.thuTu}`}
                  checked={selectedIds.includes(item.id)}
                  onChange={(e) => toggleSelected(item.id, e.target.checked)}
                >
                  #{item.thuTu}
                </CheckInput>
              ) : (
                `#${item.thuTu}`
              ),
          },
        ]
      : [{ key: 'stt', header: '#', numeric: true, render: (item: ClashItem) => item.thuTu }]),
    {
      key: 'a',
      header: 'Cấu kiện mô hình A',
      wide: true,
      render: (item) => (
        <a href={href(`du-an/${projectId}/mo-hinh/${detail!.moHinhAId}`)}>
          {clashElementText(item.cauKienA)}
        </a>
      ),
    },
    {
      key: 'b',
      header: 'Cấu kiện mô hình B',
      wide: true,
      render: (item) => (
        <a href={href(`du-an/${projectId}/mo-hinh/${detail!.moHinhBId}`)}>
          {clashElementText(item.cauKienB)}
        </a>
      ),
    },
    {
      key: 'xam-nhap',
      header: 'Xâm nhập (mm)',
      numeric: true,
      render: (item) => item.doXamNhapMm.toLocaleString('vi-VN'),
    },
    {
      key: 'vung',
      header: 'Vùng giao & tâm',
      render: (item) => (
        <span className="ui-chu-nho">
          {item.vungGiaoMm.x}×{item.vungGiaoMm.y}×{item.vungGiaoMm.z} mm · tâm ({item.tamM.x}; {item.tamM.y}; {item.tamM.z}) m
        </span>
      ),
    },
    {
      key: 'trang-thai',
      header: 'Trạng thái',
      render: (item) => (
        <span className="ui-thanh">
          <StatusBadge tone={CLASH_STATUS_TONE[item.trangThai]}>{CLASH_STATUS_LABELS[item.trangThai]}</StatusBadge>
          {item.tonTai && (
            <a href={href(`du-an/${projectId}/hien-truong/ton-tai/${item.tonTai.id}`)}>
              {item.tonTai.so}
            </a>
          )}
          {item.trangThai === 'BO_QUA' && item.lyDoBoQua && <span className="ui-chu-nho">({item.lyDoBoQua})</span>}
        </span>
      ),
    },
    {
      key: 'thao-tac',
      header: 'Thao tác',
      render: (item) => (
        <span className="ui-thanh">
          {item.trangThai === 'CHO_XEM' && canOpenIssue && (
            <Button
              variant="chinh"
              small
              onClick={() => {
                setIssueTarget(item);
                setIssueForm(EMPTY_CLASH_ISSUE_FORM);
              }}
            >
              Tạo tồn tại
            </Button>
          )}
          {item.trangThai === 'CHO_XEM' && canRun && (
            <Button
              variant="phu"
              small
              onClick={() => {
                setIgnoreTarget(item);
                setIgnoreReason('');
              }}
            >
              Bỏ qua
            </Button>
          )}
          {item.trangThai === 'BO_QUA' && canRun && (
            <ActionButton
              variant="phu"
              small
              action={async () => api.post(`/xung-dot-bim/${item.id}/mo-lai`, {})}
              onDone={reloadAll}
            >
              Mở lại
            </ActionButton>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <Card title="Kiểm xung đột giữa hai mô hình IFC (hộp bao cấu kiện)">
        <Notice passive tone="cho">{DEFAULT_DISCLAIMER}</Notice>
        {canRun && models.length < 2 && (
          <Notice passive>Cần tải ít nhất hai mô hình IFC trong dự án (ví dụ kết cấu và hạ tầng kỹ thuật, đường ống) để chạy kiểm xung đột.</Notice>
        )}
        {canRun && models.length >= 2 && (
          <form onSubmit={(e) => e.preventDefault()} aria-label="Chạy kiểm xung đột mô hình IFC">
            <div className="ui-luoi-o">
              <SelectInput
                label="Mô hình A"
                value={runForm.moHinhAId}
                onChange={(e) => setRunForm((f) => ({ ...f, moHinhAId: e.target.value }))}
                hint="Ví dụ mô hình kết cấu."
              >
                <option value="">— Chọn mô hình A —</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>{modelOptionText(m)}</option>
                ))}
              </SelectInput>
              <SelectInput
                label="Mô hình B"
                value={runForm.moHinhBId}
                onChange={(e) => setRunForm((f) => ({ ...f, moHinhBId: e.target.value }))}
                hint="Ví dụ mô hình hạ tầng kỹ thuật, đường ống."
              >
                <option value="">— Chọn mô hình B —</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>{modelOptionText(m)}</option>
                ))}
              </SelectInput>
              <TextInput
                label="Dung sai (mm)"
                inputMode="numeric"
                value={runForm.dungSaiMm}
                onChange={(e) => setRunForm((f) => ({ ...f, dungSaiMm: e.target.value }))}
                hint="Chỉ báo khi độ xâm nhập lớn hơn dung sai này (0–5000 mm)."
              />
              <TextInput
                label="Ghi chú lượt kiểm"
                value={runForm.ghiChu}
                onChange={(e) => setRunForm((f) => ({ ...f, ghiChu: e.target.value }))}
                hint="Không bắt buộc."
              />
            </div>
            <ActionButton
              action={async () => {
                const payload = toRunClashPayload(runForm);
                const created = await api.post<ClashRunDetail>(`/du-an/${projectId}/mo-hinh/kiem-xung-dot`, payload);
                setSelectedRunId(created.id);
                setSelectedIds([]);
                setRunForm(EMPTY_RUN_CLASH_FORM);
                runs.reload();
              }}
            >
              Chạy kiểm xung đột
            </ActionButton>
          </form>
        )}

        <Status state={runs}>
          {(list) =>
            list.length > 0 ? (
              <DataTable
                caption="Lượt kiểm xung đột đã chạy"
                columns={runColumns}
                rows={list}
                rowKey={(r) => r.id}
                empty={{ title: 'Chưa có lượt kiểm xung đột nào.' }}
              />
            ) : (
              <p className="ui-chu-phu">Chưa có lượt kiểm xung đột nào trong dự án này.</p>
            )
          }
        </Status>
      </Card>

      {activeRunId && (
        <Status state={runDetail}>
          {(run) =>
            run ? (
              <Card title={`Kết quả xung đột: ${run.tenMoHinhA} ↔ ${run.tenMoHinhB}`}>
                <Notice passive tone="cho">{run.luuY || DEFAULT_DISCLAIMER}</Notice>
                {run.cat && (
                  <Notice passive tone="cho">Số xung đột vượt giới hạn hiển thị một lượt; danh sách đã giữ các cặp có độ xâm nhập lớn nhất.</Notice>
                )}
                <KpiRow>
                  <Kpi label="Xung đột phát hiện" value={`${run.soXungDot.toLocaleString('vi-VN')}${run.cat ? '+' : ''}`} />
                  <Kpi label="Chờ xem" value={run.demTrangThai.choXem.toLocaleString('vi-VN')} tone={run.demTrangThai.choXem > 0 ? 'cho' : 'dat'} />
                  <Kpi label="Đã tạo tồn tại" value={run.demTrangThai.daTaoTonTai.toLocaleString('vi-VN')} tone="dat" />
                  <Kpi label="Đã bỏ qua" value={run.demTrangThai.boQua.toLocaleString('vi-VN')} />
                </KpiRow>
                <p className="ui-chu-phu">
                  Hộp bao đọc được: Mô hình A ({run.soHopBaoA.toLocaleString('vi-VN')} cấu kiện), Mô hình B ({run.soHopBaoB.toLocaleString('vi-VN')} cấu kiện) · Dung sai {run.dungSaiMm} mm
                  {run.nguoiKiem ? ` · Người kiểm: ${run.nguoiKiem}` : ''} · {formatDate(run.luc)}
                  {run.ghiChu ? ` · Ghi chú: ${run.ghiChu}` : ''}
                </p>
                <div className="ui-thanh ui-thanh-khung">
                  <SelectInput
                    label="Lọc trạng thái xung đột"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ClashItemStatus)}
                  >
                    <option value="ALL">Tất cả ({run.xungDot.length})</option>
                    <option value="CHO_XEM">Chờ xem ({run.demTrangThai.choXem})</option>
                    <option value="DA_TAO_TON_TAI">Đã tạo tồn tại ({run.demTrangThai.daTaoTonTai})</option>
                    <option value="BO_QUA">Đã bỏ qua ({run.demTrangThai.boQua})</option>
                  </SelectInput>
                  {canOpenIssue && openItems.length > 0 && (
                    <Button
                      variant="chinh"
                      onClick={() => {
                        setBatchForm(EMPTY_CLASH_ISSUE_FORM);
                        setBatchOpen(true);
                      }}
                    >
                      {selectedIds.length > 0
                        ? `Tạo tồn tại cho ${selectedIds.length} xung đột đã chọn`
                        : `Tạo tồn tại cho tất cả đang chờ xem (${openItems.length})`}
                    </Button>
                  )}
                </div>
                <DataTable
                  caption="Danh sách cặp cấu kiện xung đột"
                  columns={clashColumns}
                  rows={visibleItems}
                  rowKey={(item) => item.id}
                  empty={{ title: 'Không có xung đột nào phù hợp bộ lọc.', hint: 'Hai mô hình không có hộp bao chồng nhau vượt dung sai hoặc đã xử lý hết.' }}
                />
              </Card>
            ) : null
          }
        </Status>
      )}

      <Dialog
        open={Boolean(issueTarget)}
        title={issueTarget ? `Tạo tồn tại từ xung đột #${issueTarget.thuTu}` : 'Tạo tồn tại'}
        onClose={() => setIssueTarget(null)}
      >
        {issueTarget && (
          <>
            <p className="ui-chu-phu">
              {clashElementText(issueTarget.cauKienA)} ↔ {clashElementText(issueTarget.cauKienB)} · xâm nhập {issueTarget.doXamNhapMm} mm.
              Tồn tại mới sẽ tự động ghim lên cả hai mô hình.
            </p>
            <div className="ui-luoi-o">
              <SelectInput label="Loại tồn tại" value={issueForm.loai} onChange={(e) => setIssueForm((f) => ({ ...f, loai: e.target.value }))}>
                {CLASH_ISSUE_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>{k.label}</option>
                ))}
              </SelectInput>
              <SelectInput label="Mức độ" value={issueForm.mucDo} onChange={(e) => setIssueForm((f) => ({ ...f, mucDo: e.target.value }))}>
                {CLASH_ISSUE_SEVERITIES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </SelectInput>
              <TextInput
                label="Người / đơn vị chịu trách nhiệm"
                value={issueForm.nguoiChiuTrachNhiem}
                onChange={(e) => setIssueForm((f) => ({ ...f, nguoiChiuTrachNhiem: e.target.value }))}
              />
              <DateInput label="Hạn sửa" value={issueForm.hanSua} onChange={(e) => setIssueForm((f) => ({ ...f, hanSua: e.target.value }))} />
            </div>
            <TextInput
              label="Tiêu đề tồn tại"
              value={issueForm.tieuDe}
              onChange={(e) => setIssueForm((f) => ({ ...f, tieuDe: e.target.value }))}
              hint="Để trống thì máy chủ tự đặt theo cặp cấu kiện xung đột."
            />
            <TextInput
              label="Vị trí"
              value={issueForm.viTri}
              onChange={(e) => setIssueForm((f) => ({ ...f, viTri: e.target.value }))}
              hint="Để trống thì máy chủ tự điền tên hai mô hình và tâm vùng giao."
            />
            <TextArea label="Mô tả thêm" value={issueForm.moTa} onChange={(e) => setIssueForm((f) => ({ ...f, moTa: e.target.value }))} />
            <div className="ui-thanh">
              <ActionButton
                action={async () => {
                  const payload = toClashIssuePayload(issueForm);
                  await api.post(`/xung-dot-bim/${issueTarget.id}/tao-ton-tai`, payload);
                  setIssueTarget(null);
                  reloadAll();
                }}
              >
                Tạo tồn tại và ghim trên mô hình
              </ActionButton>
              <Button variant="phu" onClick={() => setIssueTarget(null)}>Đóng</Button>
            </div>
          </>
        )}
      </Dialog>

      <Dialog
        open={batchOpen}
        title={
          selectedIds.length > 0
            ? `Tạo tồn tại cho ${selectedIds.length} xung đột đã chọn`
            : `Tạo tồn tại cho ${openItems.length} xung đột đang chờ xem`
        }
        onClose={() => setBatchOpen(false)}
      >
        <p className="ui-chu-phu">
          Mỗi xung đột sẽ tạo một phiếu tồn tại riêng và tự động ghim lên cả hai mô hình IFC. Xung đột đã có tồn tại hoặc đã bỏ qua sẽ được giữ nguyên.
        </p>
        <div className="ui-luoi-o">
          <SelectInput label="Loại tồn tại chung" value={batchForm.loai} onChange={(e) => setBatchForm((f) => ({ ...f, loai: e.target.value }))}>
            {CLASH_ISSUE_KINDS.map((k) => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </SelectInput>
          <SelectInput label="Mức độ chung" value={batchForm.mucDo} onChange={(e) => setBatchForm((f) => ({ ...f, mucDo: e.target.value }))}>
            {CLASH_ISSUE_SEVERITIES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </SelectInput>
          <TextInput
            label="Người / đơn vị chịu trách nhiệm chung"
            value={batchForm.nguoiChiuTrachNhiem}
            onChange={(e) => setBatchForm((f) => ({ ...f, nguoiChiuTrachNhiem: e.target.value }))}
          />
          <DateInput label="Hạn sửa chung" value={batchForm.hanSua} onChange={(e) => setBatchForm((f) => ({ ...f, hanSua: e.target.value }))} />
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              if (!activeRunId) return;
              const payload = toBatchClashIssuePayload(selectedIds, batchForm);
              await api.post(`/luot-xung-dot-bim/${activeRunId}/tao-ton-tai-hang-loat`, payload);
              setBatchOpen(false);
              reloadAll();
            }}
          >
            Xác nhận tạo hàng loạt
          </ActionButton>
          <Button variant="phu" onClick={() => setBatchOpen(false)}>Đóng</Button>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(ignoreTarget)}
        title={ignoreTarget ? `Bỏ qua xung đột #${ignoreTarget.thuTu}` : 'Bỏ qua xung đột'}
        onClose={() => setIgnoreTarget(null)}
      >
        {ignoreTarget && (
          <>
            <p className="ui-chu-phu">
              {clashElementText(ignoreTarget.cauKienA)} ↔ {clashElementText(ignoreTarget.cauKienB)}
            </p>
            <TextArea
              label="Lý do bỏ qua"
              value={ignoreReason}
              onChange={(e) => setIgnoreReason(e.target.value)}
              hint="Không bắt buộc, ví dụ: hộp bao chồng nhau nhưng cấu kiện thật không chạm."
            />
            <div className="ui-thanh">
              <ActionButton
                action={async () => {
                  await api.post(`/xung-dot-bim/${ignoreTarget.id}/bo-qua`, ignoreReason.trim() ? { lyDo: ignoreReason.trim() } : {});
                  setIgnoreTarget(null);
                  reloadAll();
                }}
              >
                Xác nhận bỏ qua
              </ActionButton>
              <Button variant="phu" onClick={() => setIgnoreTarget(null)}>Đóng</Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}

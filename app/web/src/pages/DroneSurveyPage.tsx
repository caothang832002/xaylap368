// SX-11 (docs/73): màn hình nhận ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt cho công trình tuyến dài.
// Chỉ dùng bộ thành phần components/ui và biến trong theme.css. Máy chủ kiểm quyền và ghép cặp lý trình; giao diện chỉ hiển thị.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import {
  Breadcrumb,
  Button,
  Card,
  Collapsible,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  FormActions,
  Kpi,
  KpiRow,
  Notice,
  PageHeader,
  SelectInput,
  StatusBadge,
  TabButtons,
  tabPanelProps,
  TextArea,
  TextInput,
  type Column,
} from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate } from '../format';
import {
  batchChainageText,
  buildBatchDetailQuery,
  buildCompareQuery,
  COMPARE_STATUS_LABELS,
  COMPARE_STATUS_TONE,
  DRONE_KIND_LABELS,
  DRONE_KIND_TONE,
  dronePhotoFilePath,
  formatBytes,
  photoMetaText,
  TOLERANCE_OPTIONS,
  type DroneBatchDetail,
  type DroneBatchList,
  type DroneBatchSummary,
  type DroneComparePair,
  type DroneCompareResponse,
  type DronePhotoItem,
  type DronePhotoKind,
  type DroneTab,
} from '../photos/drone-model';
import { href } from '../router';
import { AuthImage } from './FieldPhotoPage';

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function DroneSurveyPage({ projectId, initialTab = 'dot' }: { projectId: string; initialTab?: DroneTab }) {
  const [tab, setTab] = useState<DroneTab>(initialTab);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((v) => v + 1);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const batches = useLoad(() => api.get<DroneBatchList>(`/du-an/${projectId}/anh-tuyen/dot`), [projectId, tick]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const wbsNodes = flattenWbs(wbs.data ?? []);

  const dotList = batches.data?.dot ?? [];
  const canEdit = batches.data?.duocSua === true;

  const [selectedBatchId, setSelectedBatchId] = useState('');
  const activeBatchId = selectedBatchId && dotList.some((b) => b.id === selectedBatchId) ? selectedBatchId : (dotList[0]?.id ?? '');

  // Form lập đợt mới
  const [batchName, setBatchName] = useState('');
  const [batchDate, setBatchDate] = useState(todayIso);
  const [batchFrom, setBatchFrom] = useState('');
  const [batchTo, setBatchTo] = useState('');
  const [batchNote, setBatchNote] = useState('');

  // Hộp thoại sửa / xóa đợt
  const [editingBatch, setEditingBatch] = useState<DroneBatchSummary | null>(null);
  const [editBatchName, setEditBatchName] = useState('');
  const [editBatchDate, setEditBatchDate] = useState('');
  const [editBatchFrom, setEditBatchFrom] = useState('');
  const [editBatchTo, setEditBatchTo] = useState('');
  const [editBatchNote, setEditBatchNote] = useState('');
  const [deletingBatch, setDeletingBatch] = useState<DroneBatchSummary | null>(null);

  // Thống kê đầu trang
  const totalPhotos = dotList.reduce((acc, b) => acc + b.soAnh, 0);
  const totalCorridor = dotList.reduce((acc, b) => acc + b.soAnhToanTuyen, 0);
  const latestBatch = dotList[0] ?? null;

  const batchColumns: Column<DroneBatchSummary>[] = [
    {
      key: 'ten',
      header: 'Đợt chụp',
      wide: true,
      render: (r) => (
        <div>
          <strong>{r.ten}</strong>
          {r.ghiChu && <div className="ui-chu-phu ui-chu-nho">{r.ghiChu}</div>}
        </div>
      ),
    },
    { key: 'ngay', header: 'Ngày chụp', render: (r) => formatDate(r.ngayChup) },
    { key: 'ly-trinh', header: 'Dải lý trình', render: (r) => <span className="drone-ly-trinh">{batchChainageText(r)}</span> },
    { key: 'flycam', header: 'Flycam', numeric: true, render: (r) => r.soAnhFlycam },
    { key: 'toan-tuyen', header: 'Toàn tuyến', numeric: true, render: (r) => r.soAnhToanTuyen },
    {
      key: 'thao-tac',
      header: 'Thao tác',
      render: (r) => (
        <div className="ui-thanh">
          <Button variant={r.id === activeBatchId ? 'chinh' : 'phu'} small onClick={() => setSelectedBatchId(r.id)}>
            {r.id === activeBatchId ? 'Đang xem' : 'Xem ảnh'}
          </Button>
          {canEdit && (
            <>
              <Button
                variant="phu"
                small
                onClick={() => {
                  setEditingBatch(r);
                  setEditBatchName(r.ten);
                  setEditBatchDate(r.ngayChup);
                  setEditBatchFrom(r.lyTrinhTu ?? '');
                  setEditBatchTo(r.lyTrinhDen ?? '');
                  setEditBatchNote(r.ghiChu ?? '');
                }}
              >
                Sửa
              </Button>
              <Button variant="nguy-hiem" small onClick={() => setDeletingBatch(r)}>
                Xóa
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const tabItems: { id: DroneTab; label: string }[] = [
    { id: 'dot', label: `Đợt chụp & ảnh tuyến (${dotList.length})` },
    { id: 'so-sanh', label: 'So hai đợt' },
  ];

  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href(`du-an/${projectId}`) }, { label: 'Ảnh flycam, toàn tuyến' }]} />
      <PageHeader title="Ảnh flycam & toàn tuyến theo đợt" />
      <Notice passive>
        Nhận ảnh flycam và ảnh toàn tuyến theo từng đợt bay của công trình tuyến dài, gắn lý trình (dạng Km1+250) và ngày chụp để theo dõi tiến độ tuyến và đặt hai đợt cạnh nhau so sánh.
      </Notice>

      {batches.data && (
        <KpiRow>
          <Kpi label="Số đợt chụp" value={dotList.length} />
          <Kpi label="Tổng số ảnh" value={totalPhotos} />
          <Kpi label="Ảnh toàn tuyến" value={totalCorridor} />
          <Kpi label="Đợt gần nhất" value={latestBatch ? formatDate(latestBatch.ngayChup) : '—'} />
        </KpiRow>
      )}

      <TabButtons
        idPrefix="anh-tuyen"
        label="Các phần của ảnh flycam, toàn tuyến"
        active={tab}
        items={tabItems}
        onChange={(next) => {
          setTab(next);
          window.location.hash = href(`du-an/${projectId}/anh-tuyen/${next}`);
        }}
      />

      {tab === 'dot' && (
        <div {...tabPanelProps('anh-tuyen', 'dot')}>
          <Status state={batches}>
            {() => (
              <>
                {canEdit && (
                  <Collapsible title="Lập đợt chụp mới" defaultOpen={dotList.length === 0}>
                    <div className="ui-luoi-o">
                      <TextInput
                        label="Tên đợt chụp"
                        required
                        value={batchName}
                        placeholder="Ví dụ: Đợt 1 — Trước đắp nền K95"
                        onChange={(e) => setBatchName(e.target.value)}
                      />
                      <DateInput label="Ngày chụp của đợt" required value={batchDate} onChange={(e) => setBatchDate(e.target.value)} />
                    </div>
                    <div className="ui-luoi-o">
                      <TextInput
                        label="Lý trình đầu (tùy chọn)"
                        value={batchFrom}
                        placeholder="Ví dụ: Km0+000"
                        onChange={(e) => setBatchFrom(e.target.value)}
                      />
                      <TextInput
                        label="Lý trình cuối (tùy chọn)"
                        value={batchTo}
                        placeholder="Ví dụ: Km5+500"
                        onChange={(e) => setBatchTo(e.target.value)}
                      />
                    </div>
                    <TextArea
                      label="Ghi chú đợt bay"
                      value={batchNote}
                      placeholder="Thời tiết, đoạn tuyến bay, thiết bị flycam…"
                      onChange={(e) => setBatchNote(e.target.value)}
                    />
                    <FormActions>
                      <ActionButton
                        action={async () => {
                          if (!batchName.trim()) throw new Error('Cần nhập tên đợt chụp.');
                          if (!batchDate) throw new Error('Cần chọn ngày chụp của đợt.');
                          const created = await api.post<DroneBatchSummary>(`/du-an/${projectId}/anh-tuyen/dot`, {
                            ten: batchName.trim(),
                            ngayChup: batchDate,
                            lyTrinhTu: batchFrom.trim() || null,
                            lyTrinhDen: batchTo.trim() || null,
                            ghiChu: batchNote.trim() || null,
                          });
                          setBatchName('');
                          setBatchFrom('');
                          setBatchTo('');
                          setBatchNote('');
                          setSelectedBatchId(created.id);
                          reload();
                        }}
                      >
                        Lập đợt chụp
                      </ActionButton>
                    </FormActions>
                  </Collapsible>
                )}

                <Card title="Danh sách đợt chụp">
                  <DataTable
                    caption="Các đợt bay flycam và chụp toàn tuyến"
                    columns={batchColumns}
                    rows={dotList}
                    rowKey={(r) => r.id}
                    empty={{
                      title: 'Chưa có đợt chụp flycam, toàn tuyến nào.',
                      hint: canEdit
                        ? 'Lập đợt chụp mới ở khối trên rồi tải ảnh gắn lý trình (Km0+000…) vào đợt.'
                        : 'Kỹ thuật hiện trường hoặc chỉ huy trưởng sẽ lập đợt bay và tải ảnh của dự án.',
                    }}
                  />
                </Card>

                {activeBatchId && (
                  <BatchPhotosPanel
                    batchId={activeBatchId}
                    canEdit={canEdit}
                    wbsNodes={wbsNodes}
                    parentTick={tick}
                    onBatchChanged={reload}
                  />
                )}
              </>
            )}
          </Status>
        </div>
      )}

      {tab === 'so-sanh' && (
        <div {...tabPanelProps('anh-tuyen', 'so-sanh')}>
          <Status state={batches}>
            {() => <CompareBatchesPanel projectId={projectId} batches={dotList} />}
          </Status>
        </div>
      )}

      <Dialog
        open={editingBatch !== null}
        title={editingBatch ? `Sửa đợt "${editingBatch.ten}"` : ''}
        onClose={() => setEditingBatch(null)}
        footer={
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setEditingBatch(null)}>
              Thôi
            </Button>
            {editingBatch && (
              <ActionButton
                action={async () => {
                  await api.put(`/anh-tuyen/dot/${editingBatch.id}`, {
                    ten: editBatchName.trim(),
                    ngayChup: editBatchDate,
                    lyTrinhTu: editBatchFrom.trim() || null,
                    lyTrinhDen: editBatchTo.trim() || null,
                    ghiChu: editBatchNote.trim() || null,
                  });
                  setEditingBatch(null);
                  reload();
                }}
              >
                Lưu đợt chụp
              </ActionButton>
            )}
          </div>
        }
      >
        <TextInput label="Tên đợt chụp" required value={editBatchName} onChange={(e) => setEditBatchName(e.target.value)} />
        <DateInput label="Ngày chụp của đợt" required value={editBatchDate} onChange={(e) => setEditBatchDate(e.target.value)} />
        <div className="ui-luoi-o">
          <TextInput label="Lý trình đầu" value={editBatchFrom} placeholder="Km0+000" onChange={(e) => setEditBatchFrom(e.target.value)} />
          <TextInput label="Lý trình cuối" value={editBatchTo} placeholder="Km5+500" onChange={(e) => setEditBatchTo(e.target.value)} />
        </div>
        <TextArea label="Ghi chú đợt bay" value={editBatchNote} onChange={(e) => setEditBatchNote(e.target.value)} />
      </Dialog>

      <Dialog
        open={deletingBatch !== null}
        title="Xóa đợt chụp"
        onClose={() => setDeletingBatch(null)}
        footer={
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setDeletingBatch(null)}>
              Thôi
            </Button>
            {deletingBatch && (
              <ActionButton
                variant="nguy-hiem"
                action={async () => {
                  await api.delete(`/anh-tuyen/dot/${deletingBatch.id}`);
                  setDeletingBatch(null);
                  setSelectedBatchId('');
                  reload();
                }}
              >
                Xác nhận xóa
              </ActionButton>
            )}
          </div>
        }
      >
        {deletingBatch && (
          <p>
            Xóa đợt <strong>{deletingBatch.ten}</strong> (ngày {formatDate(deletingBatch.ngayChup)}) cùng toàn bộ{' '}
            <strong>{deletingBatch.soAnh} ảnh</strong> trong đợt này? Thao tác này không hoàn tác được.
          </p>
        )}
      </Dialog>
    </section>
  );
}

// ---------------------------------------------------------------- chi tiết ảnh trong một đợt

function BatchPhotosPanel({
  batchId,
  canEdit,
  wbsNodes,
  parentTick,
  onBatchChanged,
}: {
  batchId: string;
  canEdit: boolean;
  wbsNodes: { id: string; label: string }[];
  parentTick: number;
  onBatchChanged: () => void;
}) {
  const [filterDraft, setFilterDraft] = useState({ loai: '', lyTrinhTu: '', lyTrinhDen: '' });
  const [appliedFilter, setAppliedFilter] = useState({ loai: '', lyTrinhTu: '', lyTrinhDen: '' });
  const [localTick, setLocalTick] = useState(0);

  const query = buildBatchDetailQuery(appliedFilter);
  const detail = useLoad(() => api.get<DroneBatchDetail>(`/anh-tuyen/dot/${batchId}${query}`), [batchId, query, parentTick, localTick]);

  // Form tải ảnh mới
  const [kind, setKind] = useState<DronePhotoKind>('FLYCAM');
  const [chainageFrom, setChainageFrom] = useState('');
  const [chainageTo, setChainageTo] = useState('');
  const [photoDate, setPhotoDate] = useState('');
  const [title, setTitle] = useState('');
  const [wbsNodeId, setWbsNodeId] = useState('');
  const [altitudeM, setAltitudeM] = useState('');
  const [headingDeg, setHeadingDeg] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);

  // Xem lớn, sửa, xóa ảnh
  const [previewPhoto, setPreviewPhoto] = useState<DronePhotoItem | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<DronePhotoItem | null>(null);
  const [editKind, setEditKind] = useState<DronePhotoKind>('FLYCAM');
  const [editFrom, setEditFrom] = useState('');
  const [editTo, setEditTo] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editWbs, setEditWbs] = useState('');
  const [editAltitude, setEditAltitude] = useState('');
  const [editHeading, setEditHeading] = useState('');
  const [editNote, setEditNote] = useState('');
  const [deletingPhoto, setDeletingPhoto] = useState<DronePhotoItem | null>(null);

  useEffect(() => {
    setPhotoDate(detail.data?.dot.ngayChup ?? '');
  }, [batchId, detail.data?.dot.ngayChup]);

  const reloadAll = () => {
    setLocalTick((v) => v + 1);
    onBatchChanged();
  };

  return (
    <Status state={detail}>
      {(data) => (
        <>
          {canEdit && (
            <Card title={`Tải ảnh vào ${data.dot.ten}`}>
              <div className="ui-luoi-o">
                <SelectInput label="Loại ảnh" value={kind} onChange={(e) => setKind(e.target.value as DronePhotoKind)}>
                  <option value="FLYCAM">Ảnh flycam (từng vị trí / đoạn)</option>
                  <option value="TOAN_TUYEN">Ảnh toàn tuyến (ghép bình đồ / panorama tuyến)</option>
                </SelectInput>
                <DateInput
                  label="Ngày chụp ảnh"
                  value={photoDate || data.dot.ngayChup}
                  onChange={(e) => setPhotoDate(e.target.value)}
                  hint={`Mặc định theo ngày của đợt (${formatDate(data.dot.ngayChup)}).`}
                />
              </div>
              <div className="ui-luoi-o">
                <TextInput
                  label="Lý trình từ"
                  required
                  value={chainageFrom}
                  placeholder="Ví dụ: Km1+250"
                  hint="Bắt buộc, định dạng Km1+250."
                  onChange={(e) => setChainageFrom(e.target.value)}
                />
                <TextInput
                  label="Lý trình đến (tùy chọn)"
                  value={chainageTo}
                  placeholder="Ví dụ: Km1+500"
                  hint="Nhập khi ảnh bao trùm một đoạn tuyến."
                  onChange={(e) => setChainageTo(e.target.value)}
                />
              </div>
              <div className="ui-luoi-o">
                <TextInput
                  label="Tiêu đề vị trí"
                  value={title}
                  placeholder="Ví dụ: Nút giao cầu vượt / Đoạn nền đào"
                  onChange={(e) => setTitle(e.target.value)}
                />
                {wbsNodes.length > 0 && (
                  <SelectInput label="Hạng mục (tùy chọn)" value={wbsNodeId} onChange={(e) => setWbsNodeId(e.target.value)}>
                    <option value="">Không gắn hạng mục</option>
                    {wbsNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label}
                      </option>
                    ))}
                  </SelectInput>
                )}
              </div>
              <div className="ui-luoi-o">
                <TextInput label="Độ cao bay (m)" value={altitudeM} placeholder="Ví dụ: 80" onChange={(e) => setAltitudeM(e.target.value)} />
                <TextInput label="Hướng chụp (độ, 0–359)" value={headingDeg} placeholder="Ví dụ: 90" onChange={(e) => setHeadingDeg(e.target.value)} />
              </div>
              <TextInput label="Ghi chú ảnh" value={note} onChange={(e) => setNote(e.target.value)} />
              <Field label="Tệp ảnh (JPEG hoặc PNG, tối đa 30 MB)">
                <input aria-label="Tệp ảnh flycam hoặc toàn tuyến" type="file" accept="image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
              <FormActions>
                <ActionButton
                  action={async () => {
                    if (!chainageFrom.trim()) throw new Error('Cần gắn lý trình cho ảnh (ví dụ Km1+250).');
                    if (!file) throw new Error('Hãy chọn tệp ảnh JPEG hoặc PNG.');
                    const form = new FormData();
                    form.append('tep', file);
                    form.append('loai', kind);
                    form.append('lyTrinhTu', chainageFrom.trim());
                    if (chainageTo.trim()) form.append('lyTrinhDen', chainageTo.trim());
                    if (photoDate || data.dot.ngayChup) form.append('ngayChup', photoDate || data.dot.ngayChup);
                    if (title.trim()) form.append('tieuDe', title.trim());
                    if (wbsNodeId) form.append('hangMucId', wbsNodeId);
                    if (altitudeM.trim()) form.append('doCaoMet', altitudeM.trim());
                    if (headingDeg.trim()) form.append('huongDo', headingDeg.trim());
                    if (note.trim()) form.append('ghiChu', note.trim());
                    await api.post(`/anh-tuyen/dot/${data.dot.id}/anh`, form);
                    setChainageFrom('');
                    setChainageTo('');
                    setTitle('');
                    setAltitudeM('');
                    setHeadingDeg('');
                    setNote('');
                    setFile(null);
                    reloadAll();
                  }}
                >
                  Tải ảnh vào đợt
                </ActionButton>
              </FormActions>
            </Card>
          )}

          <Card
            title={`Ảnh trong đợt: ${data.dot.ten} (${formatDate(data.dot.ngayChup)})`}
            actions={<span className="drone-ly-trinh">{batchChainageText(data.dot)}</span>}
          >
            <div className="ui-thanh ui-thanh-khung">
              <SelectInput label="Lọc loại ảnh" value={filterDraft.loai} onChange={(e) => setFilterDraft((f) => ({ ...f, loai: e.target.value }))}>
                <option value="">Tất cả loại</option>
                <option value="FLYCAM">Ảnh flycam</option>
                <option value="TOAN_TUYEN">Ảnh toàn tuyến</option>
              </SelectInput>
              <TextInput
                label="Lý trình từ"
                value={filterDraft.lyTrinhTu}
                placeholder="Km0+000"
                onChange={(e) => setFilterDraft((f) => ({ ...f, lyTrinhTu: e.target.value }))}
              />
              <TextInput
                label="Lý trình đến"
                value={filterDraft.lyTrinhDen}
                placeholder="Km5+000"
                onChange={(e) => setFilterDraft((f) => ({ ...f, lyTrinhDen: e.target.value }))}
              />
              <Button variant="chinh" onClick={() => setAppliedFilter({ ...filterDraft })}>
                Lọc ảnh
              </Button>
              {(appliedFilter.loai || appliedFilter.lyTrinhTu || appliedFilter.lyTrinhDen) && (
                <Button
                  variant="phu"
                  onClick={() => {
                    const empty = { loai: '', lyTrinhTu: '', lyTrinhDen: '' };
                    setFilterDraft(empty);
                    setAppliedFilter(empty);
                  }}
                >
                  Bỏ lọc
                </Button>
              )}
            </div>

            {data.anh.length === 0 ? (
              <EmptyState
                title="Chưa có ảnh nào phù hợp trong đợt này."
                hint={canEdit ? 'Tải ảnh flycam hoặc ảnh toàn tuyến gắn lý trình ở khối phía trên.' : 'Thử nới lỏng điều kiện lọc lý trình hoặc chọn đợt khác.'}
              />
            ) : (
              <div className="drone-luoi-anh">
                {data.anh.map((photo) => (
                  <article key={photo.id} className="drone-the-anh">
                    <div className="drone-dau-the">
                      <span className="drone-ly-trinh">{photo.lyTrinh}</span>
                      <StatusBadge tone={DRONE_KIND_TONE[photo.loai]}>{DRONE_KIND_LABELS[photo.loai]}</StatusBadge>
                    </div>
                    <div className="drone-khung-anh">
                      <AuthImage path={dronePhotoFilePath(photo.id)} alt={`${photo.tenLoai} ${photo.lyTrinh}`} />
                    </div>
                    {photo.tieuDe && <strong>{photo.tieuDe}</strong>}
                    <p className="ui-chu-phu ui-chu-nho">{photoMetaText(photo)}</p>
                    {photo.ghiChu && <p className="ui-chu-nho">{photo.ghiChu}</p>}
                    <div className="ui-thanh">
                      <Button variant="phu" small onClick={() => setPreviewPhoto(photo)}>
                        Xem lớn
                      </Button>
                      {canEdit && (
                        <>
                          <Button
                            variant="phu"
                            small
                            onClick={() => {
                              setEditingPhoto(photo);
                              setEditKind(photo.loai);
                              setEditFrom(photo.lyTrinhTu);
                              setEditTo(photo.lyTrinhDen ?? '');
                              setEditDate(photo.ngayChup);
                              setEditTitle(photo.tieuDe ?? '');
                              setEditWbs(photo.hangMucId ?? '');
                              setEditAltitude(photo.doCaoMet !== null ? String(photo.doCaoMet) : '');
                              setEditHeading(photo.huongDo !== null ? String(photo.huongDo) : '');
                              setEditNote(photo.ghiChu ?? '');
                            }}
                          >
                            Sửa lý trình
                          </Button>
                          <Button variant="nguy-hiem" small onClick={() => setDeletingPhoto(photo)}>
                            Xóa
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Card>

          <Dialog
            open={previewPhoto !== null}
            title={previewPhoto ? `${previewPhoto.tenLoai} — ${previewPhoto.lyTrinh}` : ''}
            onClose={() => setPreviewPhoto(null)}
            footer={
              <Button variant="phu" onClick={() => setPreviewPhoto(null)}>
                Đóng
              </Button>
            }
          >
            {previewPhoto && (
              <>
                <div className="drone-khung-lon">
                  <AuthImage path={dronePhotoFilePath(previewPhoto.id)} alt={`${previewPhoto.tenLoai} ${previewPhoto.lyTrinh}`} />
                </div>
                <p className="ui-chu-phu ui-chu-nho">
                  {previewPhoto.tieuDe ? `${previewPhoto.tieuDe} · ` : ''}
                  {photoMetaText(previewPhoto)} · {previewPhoto.tep} ({formatBytes(previewPhoto.kichThuoc)}
                  {previewPhoto.rong && previewPhoto.cao ? `, ${previewPhoto.rong}×${previewPhoto.cao}` : ''})
                </p>
                {previewPhoto.ghiChu && <p>{previewPhoto.ghiChu}</p>}
              </>
            )}
          </Dialog>

          <Dialog
            open={editingPhoto !== null}
            title={editingPhoto ? `Cập nhật thông tin ảnh (${editingPhoto.lyTrinh})` : ''}
            onClose={() => setEditingPhoto(null)}
            footer={
              <div className="ui-thanh">
                <Button variant="phu" onClick={() => setEditingPhoto(null)}>
                  Thôi
                </Button>
                {editingPhoto && (
                  <ActionButton
                    action={async () => {
                      await api.put(`/anh-tuyen/anh/${editingPhoto.id}`, {
                        loai: editKind,
                        lyTrinhTu: editFrom.trim(),
                        lyTrinhDen: editTo.trim() || null,
                        ngayChup: editDate,
                        tieuDe: editTitle.trim() || null,
                        hangMucId: editWbs || null,
                        doCaoMet: editAltitude.trim() ? Number.parseInt(editAltitude.trim(), 10) : null,
                        huongDo: editHeading.trim() ? Number.parseInt(editHeading.trim(), 10) : null,
                        ghiChu: editNote.trim() || null,
                      });
                      setEditingPhoto(null);
                      reloadAll();
                    }}
                  >
                    Lưu thay đổi
                  </ActionButton>
                )}
              </div>
            }
          >
            <div className="ui-luoi-o">
              <SelectInput label="Loại ảnh" value={editKind} onChange={(e) => setEditKind(e.target.value as DronePhotoKind)}>
                <option value="FLYCAM">Ảnh flycam</option>
                <option value="TOAN_TUYEN">Ảnh toàn tuyến</option>
              </SelectInput>
              <DateInput label="Ngày chụp" required value={editDate} onChange={(e) => setEditDate(e.target.value)} />
            </div>
            <div className="ui-luoi-o">
              <TextInput label="Lý trình từ" required value={editFrom} onChange={(e) => setEditFrom(e.target.value)} />
              <TextInput label="Lý trình đến" value={editTo} onChange={(e) => setEditTo(e.target.value)} />
            </div>
            <TextInput label="Tiêu đề vị trí" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            {wbsNodes.length > 0 && (
              <SelectInput label="Hạng mục" value={editWbs} onChange={(e) => setEditWbs(e.target.value)}>
                <option value="">Không gắn hạng mục</option>
                {wbsNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </SelectInput>
            )}
            <div className="ui-luoi-o">
              <TextInput label="Độ cao bay (m)" value={editAltitude} onChange={(e) => setEditAltitude(e.target.value)} />
              <TextInput label="Hướng chụp (độ)" value={editHeading} onChange={(e) => setEditHeading(e.target.value)} />
            </div>
            <TextArea label="Ghi chú ảnh" value={editNote} onChange={(e) => setEditNote(e.target.value)} />
          </Dialog>

          <Dialog
            open={deletingPhoto !== null}
            title="Xóa ảnh khỏi đợt"
            onClose={() => setDeletingPhoto(null)}
            footer={
              <div className="ui-thanh">
                <Button variant="phu" onClick={() => setDeletingPhoto(null)}>
                  Thôi
                </Button>
                {deletingPhoto && (
                  <ActionButton
                    variant="nguy-hiem"
                    action={async () => {
                      await api.delete(`/anh-tuyen/anh/${deletingPhoto.id}`);
                      setDeletingPhoto(null);
                      reloadAll();
                    }}
                  >
                    Xác nhận xóa
                  </ActionButton>
                )}
              </div>
            }
          >
            {deletingPhoto && (
              <p>
                Xóa ảnh <strong>{deletingPhoto.tep}</strong> tại lý trình <strong>{deletingPhoto.lyTrinh}</strong>?
              </p>
            )}
          </Dialog>
        </>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- so hai đợt theo lý trình

function CompareBatchesPanel({ projectId, batches }: { projectId: string; batches: DroneBatchSummary[] }) {
  const [leftId, setLeftId] = useState(() => (batches.length >= 2 ? batches[1].id : ''));
  const [rightId, setRightId] = useState(() => (batches.length >= 1 ? batches[0].id : ''));
  const [kind, setKind] = useState('');
  const [tolerance, setTolerance] = useState('50');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [mode, setMode] = useState<'song-song' | 'chong-lop'>('song-song');
  const [result, setResult] = useState<DroneCompareResponse | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<DronePhotoItem | null>(null);

  useEffect(() => {
    if (batches.length >= 2 && !leftId && !rightId) {
      setLeftId(batches[1].id);
      setRightId(batches[0].id);
    }
  }, [batches, leftId, rightId]);

  if (batches.length < 2) {
    return (
      <Card title="So hai đợt bay / chụp toàn tuyến">
        <EmptyState
          title="Cần ít nhất hai đợt chụp để so sánh."
          hint="Lập thêm một đợt chụp khác ở thẻ Đợt chụp & ảnh tuyến rồi quay lại đây để đặt hai đợt cạnh nhau theo lý trình."
        />
      </Card>
    );
  }

  return (
    <>
      <Card title="Chọn hai đợt cần so sánh">
        <div className="ui-luoi-o">
          <SelectInput label="Đợt trước" value={leftId} onChange={(e) => { setLeftId(e.target.value); setResult(null); }}>
            <option value="">— Chọn đợt trước —</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.ten} ({formatDate(b.ngayChup)} · {b.soAnh} ảnh)
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Đợt sau" value={rightId} onChange={(e) => { setRightId(e.target.value); setResult(null); }}>
            <option value="">— Chọn đợt sau —</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.ten} ({formatDate(b.ngayChup)} · {b.soAnh} ảnh)
              </option>
            ))}
          </SelectInput>
        </div>
        <div className="ui-luoi-o">
          <SelectInput label="Loại ảnh so sánh" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Cả flycam và toàn tuyến</option>
            <option value="FLYCAM">Chỉ ảnh flycam</option>
            <option value="TOAN_TUYEN">Chỉ ảnh toàn tuyến</option>
          </SelectInput>
          <SelectInput label="Dung sai ghép lý trình" value={tolerance} onChange={(e) => setTolerance(e.target.value)}>
            {TOLERANCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </SelectInput>
        </div>
        <div className="ui-luoi-o">
          <TextInput label="Lọc từ lý trình" value={fromText} placeholder="Ví dụ: Km0+000" onChange={(e) => setFromText(e.target.value)} />
          <TextInput label="Lọc đến lý trình" value={toText} placeholder="Ví dụ: Km3+000" onChange={(e) => setToText(e.target.value)} />
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              if (!leftId || !rightId) throw new Error('Hãy chọn đủ đợt trước và đợt sau.');
              if (leftId === rightId) throw new Error('Hai đợt so sánh phải khác nhau.');
              const qs = buildCompareQuery({
                dotTruoc: leftId,
                dotSau: rightId,
                loai: kind,
                lyTrinhTu: fromText,
                lyTrinhDen: toText,
                dungSaiMet: tolerance,
              });
              const data = await api.get<DroneCompareResponse>(`/du-an/${projectId}/anh-tuyen/so-sanh${qs}`);
              setResult(data);
            }}
          >
            So hai đợt
          </ActionButton>
          {result && (
            <>
              <Button variant={mode === 'song-song' ? 'chinh' : 'phu'} small onClick={() => setMode('song-song')}>
                Xem song song
              </Button>
              <Button variant={mode === 'chong-lop' ? 'chinh' : 'phu'} small onClick={() => setMode('chong-lop')}>
                Kéo so chồng lớp
              </Button>
            </>
          )}
        </div>
      </Card>

      {result && (
        <>
          <KpiRow>
            <Kpi label="Cặp khớp lý trình" value={result.thongKe.soCapKhop} tone="dat" />
            <Kpi label="Chỉ có ở đợt trước" value={result.thongKe.chiDotTruoc} tone={result.thongKe.chiDotTruoc > 0 ? 'cho' : 'nhap'} />
            <Kpi label="Chỉ có ở đợt sau" value={result.thongKe.chiDotSau} tone={result.thongKe.chiDotSau > 0 ? 'tin' : 'nhap'} />
            <Kpi label="Dung sai ghép" value={`${result.thongKe.dungSaiMet} m`} />
          </KpiRow>

          {result.cap.length === 0 ? (
            <EmptyState
              title="Không có ảnh nào trong phạm vi lý trình đã chọn."
              hint="Kiểm tra lại khoảng lý trình lọc hoặc tải ảnh vào hai đợt này."
            />
          ) : (
            <div className="drone-cap-ds">
              {result.cap.map((pair) => (
                <ComparePairCard
                  key={pair.khoa}
                  pair={pair}
                  leftLabel={`${result.dotTruoc.ten} (${formatDate(result.dotTruoc.ngayChup)})`}
                  rightLabel={`${result.dotSau.ten} (${formatDate(result.dotSau.ngayChup)})`}
                  mode={mode}
                  onPreview={setPreviewPhoto}
                />
              ))}
            </div>
          )}
        </>
      )}

      <Dialog
        open={previewPhoto !== null}
        title={previewPhoto ? `${previewPhoto.tenLoai} — ${previewPhoto.lyTrinh}` : ''}
        onClose={() => setPreviewPhoto(null)}
        footer={
          <Button variant="phu" onClick={() => setPreviewPhoto(null)}>
            Đóng
          </Button>
        }
      >
        {previewPhoto && (
          <>
            <div className="drone-khung-lon">
              <AuthImage path={dronePhotoFilePath(previewPhoto.id)} alt={`${previewPhoto.tenLoai} ${previewPhoto.lyTrinh}`} />
            </div>
            <p className="ui-chu-phu ui-chu-nho">{photoMetaText(previewPhoto)}</p>
          </>
        )}
      </Dialog>
    </>
  );
}

function ComparePairCard({
  pair,
  leftLabel,
  rightLabel,
  mode,
  onPreview,
}: {
  pair: DroneComparePair;
  leftLabel: string;
  rightLabel: string;
  mode: 'song-song' | 'chong-lop';
  onPreview: (photo: DronePhotoItem) => void;
}) {
  const [splitPct, setSplitPct] = useState(50);

  return (
    <Card
      title={`${pair.lyTrinh} · ${pair.tenLoai}`}
      actions={
        <div className="ui-thanh">
          <StatusBadge tone={COMPARE_STATUS_TONE[pair.trangThai]}>{COMPARE_STATUS_LABELS[pair.trangThai]}</StatusBadge>
          {pair.lechMet !== null && pair.lechMet > 0 && <StatusBadge tone="nhap">Lệch tâm {pair.lechMet} m</StatusBadge>}
        </div>
      }
    >
      {mode === 'chong-lop' && pair.trai && pair.phai ? (
        <>
          <div className="drone-so-chong-lop">
            <div className="drone-lop-duoi">
              <AuthImage path={dronePhotoFilePath(pair.phai.id)} alt={`Đợt sau ${pair.phai.lyTrinh}`} />
            </div>
            <div className="drone-lop-tren" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
              <AuthImage path={dronePhotoFilePath(pair.trai.id)} alt={`Đợt trước ${pair.trai.lyTrinh}`} />
            </div>
            <div className="drone-vach-chia" style={{ left: `${splitPct}%` }} aria-hidden="true" />
          </div>
          <div className="drone-thanh-keo">
            <label htmlFor={`keo-${pair.khoa}`} className="ui-chu-phu ui-chu-nho">
              Trái: {leftLabel} ({pair.trai.lyTrinh}) · Phải: {rightLabel} ({pair.phai.lyTrinh}) — {splitPct}%
            </label>
            <input
              id={`keo-${pair.khoa}`}
              type="range"
              min={0}
              max={100}
              value={splitPct}
              aria-label={`Thanh kéo so hai đợt tại ${pair.lyTrinh}`}
              onChange={(e) => setSplitPct(Number(e.target.value))}
            />
          </div>
        </>
      ) : (
        <div className="drone-so-song-song">
          <div className="drone-cot-so">
            <div className="drone-dau-the">
              <strong>Đợt trước: {leftLabel}</strong>
              {pair.trai && <span className="drone-ly-trinh">{pair.trai.lyTrinh}</span>}
            </div>
            {pair.trai ? (
              <>
                <div className="drone-khung-anh">
                  <AuthImage path={dronePhotoFilePath(pair.trai.id)} alt={`Đợt trước ${pair.trai.lyTrinh}`} />
                </div>
                {pair.trai.tieuDe && <span>{pair.trai.tieuDe}</span>}
                <p className="ui-chu-phu ui-chu-nho">{photoMetaText(pair.trai)}</p>
                <div>
                  <Button variant="phu" small onClick={() => onPreview(pair.trai!)}>
                    Xem lớn
                  </Button>
                </div>
              </>
            ) : (
              <div className="drone-trong-cot">Đợt trước chưa có ảnh tại lý trình này.</div>
            )}
          </div>

          <div className="drone-cot-so">
            <div className="drone-dau-the">
              <strong>Đợt sau: {rightLabel}</strong>
              {pair.phai && <span className="drone-ly-trinh">{pair.phai.lyTrinh}</span>}
            </div>
            {pair.phai ? (
              <>
                <div className="drone-khung-anh">
                  <AuthImage path={dronePhotoFilePath(pair.phai.id)} alt={`Đợt sau ${pair.phai.lyTrinh}`} />
                </div>
                {pair.phai.tieuDe && <span>{pair.phai.tieuDe}</span>}
                <p className="ui-chu-phu ui-chu-nho">{photoMetaText(pair.phai)}</p>
                <div>
                  <Button variant="phu" small onClick={() => onPreview(pair.phai!)}>
                    Xem lớn
                  </Button>
                </div>
              </>
            ) : (
              <div className="drone-trong-cot">Đợt sau chưa có ảnh tại lý trình này.</div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

// docs/71 + SX-1 (docs/73): ảnh 360 trên bản vẽ — đặt ảnh, so cùng một điểm qua các ngày,
// ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và quản lý phiếu khắc phục (giao người, hạn, ảnh sau khắc phục).
// Bộ xem cầu three.js chỉ tải lười qua import('../photos/Photo360View'). Mọi thành phần lấy từ components/ui.
import { lazy, Suspense, useEffect, useState } from 'react';
import { api, getToken } from '../api';
import { ActionButton, canDo, Status, useLoad, usePermission, type Me } from '../components/common';
import {
  Breadcrumb,
  Button,
  Card,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  Field,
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
import { CapturePoints } from '../photos/CapturePoints';
import { pinBasisPoints } from '../dossier/drawing-pins';
import { RevisionPicker } from '../photos/RevisionPicker';
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { PhotoLabelSuggest } from '../ai/PhotoLabelSuggest';
import { ISSUE_SEVERITY_LABELS, ISSUE_SEVERITY_TONE, ISSUE_STATUS_LABELS, ISSUE_STATUS_TONE, overdueText, requiredReason } from '../fieldwork/model';
import { formatDate } from '../format';
import type { SharedLook } from '../photos/Photo360View';
import { href } from '../router';
import {
  bpToSphericalDeg,
  EMPTY_PIN_360_FORM,
  PIN_360_KIND_LABELS,
  PIN_360_KIND_TONE,
  PIN_360_KINDS,
  PIN_360_SHORT_LABELS,
  pinMarkerClass,
  toPin360Payload,
  type CreatePin360Form,
  type Photo360Assignee,
  type Photo360Board,
  type Photo360Pin,
  type Photo360PinBoard,
  type Photo360Shot,
  type Pin360Kind,
} from '../photos/pin-model';

const Photo360View = lazy(() => import('../photos/Photo360View').then((mod) => ({ default: mod.Photo360View })));

type PageTab = 'ghim' | 'so-sanh' | 'dat-anh' | 'co-dinh';
type MeInfo = Me & { id?: string };

/** Tải ảnh equirectangular qua API có token để hiển thị khung 2D đặt ghim (không dùng WebGL, hoạt động cả trên máy yếu). */
function useAuthPhotoUrl(photoId: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photoId) {
      setUrl(null);
      return;
    }
    let alive = true;
    let objectUrl: string | null = null;
    const token = getToken();
    void (async () => {
      try {
        const res = await fetch(`/api/anh-360/${photoId}/tep`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok || !alive) return;
        const blob = await res.blob();
        if (!alive) return;
        if (typeof URL.createObjectURL === 'function') {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      } catch {
        // Bỏ qua lỗi mạng khi tải nền ảnh xem trước; khung đặt ghim vẫn dùng được theo tọa độ.
      }
    })();
    return () => {
      alive = false;
      if (objectUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(objectUrl);
    };
  }, [photoId]);
  return url;
}

export function Photo360Page({ projectId }: { projectId: string }) {
  const me = useLoad(() => api.get<MeInfo>('/toi'), []);
  const board = useLoad(() => api.get<Photo360Board>(`/du-an/${projectId}/anh-360`), [projectId]);
  const pinBoard = useLoad(() => api.get<Photo360PinBoard>(`/du-an/${projectId}/anh-360/ghim`), [projectId]);
  const assignees = useLoad(() => api.get<Photo360Assignee[]>(`/du-an/${projectId}/anh-360/nguoi-giao`).catch(() => [] as Photo360Assignee[]), [projectId]);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);

  const canPlace = usePermission('BAN_VE_SUA', projectId);
  const canOpen = me.data ? canDo(me.data, 'TON_TAI_MO', projectId) : false;
  const canFix = me.data ? canDo(me.data, 'TON_TAI_SUA', projectId) : false;
  const canClose = me.data ? canDo(me.data, 'TON_TAI_DONG', projectId) : false;
  const meId = me.data?.id ?? null;

  const [tab, setTab] = useState<PageTab>('ghim');
  const [selectedPhotoId, setSelectedPhotoId] = useState('');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  // Form tải ảnh 360 mới (TN-15)
  const [revisionId, setRevisionId] = useState('');
  const [spot, setSpot] = useState('Điểm 1');
  const [day, setDay] = useState('2026-12-08');
  const [place, setPlace] = useState({ xPhanVan: 5000, yPhanVan: 5000 });
  const [file, setFile] = useState<File | null>(null);

  // So hai ngày (TN-15)
  const [compareSpot, setCompareSpot] = useState('');
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [openCompareView, setOpenCompareView] = useState(false);
  // GY-0028: một hướng nhìn chung cho hai ảnh đang so.
  const [compareLook] = useState<SharedLook>(() => ({ yaw: 0, pitch: 0 }));

  const photos = board.data?.anh ?? [];
  const activePhotoId = selectedPhotoId && photos.some((p) => p.id === selectedPhotoId) ? selectedPhotoId : (photos[0]?.id ?? '');
  const activePhoto = photos.find((p) => p.id === activePhotoId) ?? null;

  const reloadAll = () => {
    board.reload();
    pinBoard.reload();
  };

  const tabItems: { id: PageTab; label: string }[] = [
    { id: 'ghim', label: `Ghim lỗi & khắc phục (${pinBoard.data?.tong ?? 0})` },
    { id: 'so-sanh', label: 'So cùng một điểm' },
    ...(canPlace ? [{ id: 'dat-anh' as const, label: 'Đặt ảnh 360' }] : []),
    // docs/73 SX-2: điểm chụp cố định trên mặt bằng, xem theo ngày, so hai ngày.
    { id: 'co-dinh', label: 'Điểm chụp cố định' },
  ];

  const shotsOf = (spotName: string) => [...(board.data?.diem.find((group) => group.ten === spotName)?.anh ?? [])].sort((a, b) => String(a.ngay).localeCompare(String(b.ngay)));
  const shots = shotsOf(compareSpot);

  return (
    <section>
      <Breadcrumb items={[{ label: 'Dự án', href: href('du-an') }, { label: 'Ảnh 360' }]} />
      <PageHeader title="Ảnh 360 & ghim lỗi hiện trường" />
      <Notice passive>
        Soát ảnh 360 equirectangular, ghim trực tiếp lỗi an toàn, vệ sinh, chất lượng và lập phiếu khắc phục (giao người, hạn, ảnh sau khắc phục). Phiếu tự vào danh sách Tồn tại hiện trường và Trung tâm nhắc hạn. Bộ xem cầu 360 chỉ tải khi bấm mở.
      </Notice>

      {pinBoard.data && (
        <KpiRow>
          <Kpi label="Tổng ghim lỗi 360" value={pinBoard.data.tong} />
          <Kpi label="Đang mở" value={pinBoard.data.dangMo} tone={pinBoard.data.dangMo > 0 ? 'loi' : 'dat'} />
          <Kpi label="Chờ kiểm tra" value={pinBoard.data.daSua} tone={pinBoard.data.daSua > 0 ? 'cho' : 'nhap'} />
          <Kpi label="Quá hạn khắc phục" value={pinBoard.data.quaHan} tone={pinBoard.data.quaHan > 0 ? 'loi' : 'dat'} />
        </KpiRow>
      )}

      <TabButtons idPrefix="anh-360" label="Các phần của ảnh 360" active={tab} items={tabItems} onChange={setTab} />

      {tab === 'ghim' && (
        <div {...tabPanelProps('anh-360', 'ghim')}>
          <Status state={board}>
            {(data) =>
              data.anh.length === 0 ? (
                <EmptyState
                  title="Chưa có ảnh 360 nào trong dự án."
                  hint={canPlace ? 'Mở thẻ "Đặt ảnh 360" để tải ảnh 360 equirectangular lên phiên bản bản vẽ.' : 'Liên hệ kỹ thuật hiện trường để tải ảnh 360 của dự án.'}
                />
              ) : (
                <PinWorkspace
                  projectId={projectId}
                  photos={data.anh}
                  activePhoto={activePhoto!}
                  onSelectPhoto={(id) => {
                    setSelectedPhotoId(id);
                    setSelectedPinId(null);
                  }}
                  pinBoard={pinBoard.data}
                  selectedPinId={selectedPinId}
                  onSelectPin={(pin) => {
                    if (pin.anh360Id !== activePhotoId) setSelectedPhotoId(pin.anh360Id);
                    setSelectedPinId(pin.id);
                  }}
                  onClearPin={() => setSelectedPinId(null)}
                  assignees={assignees.data ?? []}
                  wbsNodes={flattenWbs(wbs.data ?? [])}
                  canOpen={canOpen}
                  canFix={canFix}
                  canClose={canClose}
                  meId={meId}
                  onChanged={reloadAll}
                />
              )
            }
          </Status>
        </div>
      )}

      {tab === 'so-sanh' && (
        <div {...tabPanelProps('anh-360', 'so-sanh')}>
          <Status state={board}>
            {(data) => (
              <Card title="So cùng một điểm">
                {data.anh.length === 0 && <p>Chưa có ảnh 360.</p>}
                <SelectInput
                  label="Điểm"
                  value={compareSpot}
                  onChange={(event) => {
                    setCompareSpot(event.target.value);
                    // GY-0028: chọn sẵn ngày đầu và ngày mới nhất, để không so nhầm một ngày với chính nó.
                    const days = shotsOf(event.target.value);
                    setLeft(days[0]?.id ?? '');
                    setRight(days.length > 1 ? days[days.length - 1]!.id : '');
                  }}
                >
                  <option value="">—</option>
                  {data.diem.map((group) => (
                    <option key={group.ten} value={group.ten}>
                      {group.ten} ({group.anh.length} ngày)
                    </option>
                  ))}
                </SelectInput>
                {shots.length > 0 && (
                  <div className="ui-luoi-o">
                    <SelectInput label="Ngày bên trái" value={left} onChange={(event) => setLeft(event.target.value)}>
                      <option value="">—</option>
                      {shots.map((shot) => (
                        <option key={shot.id} value={shot.id}>
                          {formatDate(shot.ngay)}
                          {shot.canhBaoTyLe ? ' (tỷ lệ lệch)' : ''}
                        </option>
                      ))}
                    </SelectInput>
                    <SelectInput label="Ngày bên phải" value={right} onChange={(event) => setRight(event.target.value)}>
                      <option value="">—</option>
                      {shots.map((shot) => (
                        <option key={shot.id} value={shot.id}>
                          {formatDate(shot.ngay)}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                )}
                {(left || right) && !openCompareView && <ActionButton action={async () => setOpenCompareView(true)}>Mở bộ xem 360</ActionButton>}
                {openCompareView && (
                  <Suspense fallback={<p>Đang tải bộ xem…</p>}>
                    {left && right && <p className="ui-chu-phu">{left === right ? 'Hai bên đang chọn cùng một ngày, hãy đổi một bên.' : 'Kéo xoay một ảnh, ảnh kia xoay theo cùng hướng.'}</p>}
                    <div className="p360-so-sanh">
                      {left && <Photo360View photoId={left} label="Bên trái" look={compareLook} />}
                      {right && <Photo360View photoId={right} label="Bên phải" look={compareLook} />}
                    </div>
                  </Suspense>
                )}
              </Card>
            )}
          </Status>
        </div>
      )}

      {tab === 'dat-anh' && canPlace && (
        <div {...tabPanelProps('anh-360', 'dat-anh')}>
          <Card title="Đặt ảnh 360 lên phiên bản bản vẽ">
            <div className="ui-luoi-o">
              <RevisionPicker projectId={projectId} onChange={setRevisionId} />
              <TextInput label="Tên điểm" value={spot} onChange={(event) => setSpot(event.target.value)} />
              <DateInput label="Ngày chụp" value={day} onChange={(event) => setDay(event.target.value)} />
            </div>
            <div
              role="application"
              aria-label="Khung đặt ảnh"
              className="p360-khung-dat"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setPlace(pinBasisPoints(rect.width, rect.height, event.clientX - rect.left, event.clientY - rect.top));
              }}
            >
              <span className="p360-ghim-moi" style={{ left: `${place.xPhanVan / 100}%`, top: `${place.yPhanVan / 100}%` }} />
            </div>
            <p className="ui-chu-phu">
              Vị trí {place.xPhanVan} / {place.yPhanVan} phần vạn.
            </p>
            <Field label="Ảnh 360 (JPEG hoặc PNG)">
              <input aria-label="Ảnh 360" type="file" accept="image/jpeg,image/png" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </Field>
            <ActionButton
              action={async () => {
                if (!revisionId) throw new Error('Hãy chọn bản vẽ và phiên bản.');
                if (!file) throw new Error('Hãy chọn ảnh JPEG hoặc PNG.');
                const form = new FormData();
                form.append('tep', file);
                form.append('diem', spot);
                form.append('xPhanVan', String(place.xPhanVan));
                form.append('yPhanVan', String(place.yPhanVan));
                form.append('ngay', day);
                const saved = await api.post<Photo360Shot>(`/ban-ve/phien-ban/${revisionId}/anh-360`, form);
                setSelectedPhotoId(saved.id);
                setTab('ghim');
                reloadAll();
              }}
            >
              Lưu ảnh
            </ActionButton>
          </Card>
        </div>
      )}

      {tab === 'co-dinh' && (
        <div {...tabPanelProps('anh-360', 'co-dinh')}>
          <CapturePoints projectId={projectId} />
        </div>
      )}
    </section>
  );
}

function PinWorkspace({
  projectId,
  photos,
  activePhoto,
  onSelectPhoto,
  pinBoard,
  selectedPinId,
  onSelectPin,
  onClearPin,
  assignees,
  wbsNodes,
  canOpen,
  canFix,
  canClose,
  meId,
  onChanged,
}: {
  projectId: string;
  photos: Photo360Shot[];
  activePhoto: Photo360Shot;
  onSelectPhoto: (id: string) => void;
  pinBoard: Photo360PinBoard | null;
  selectedPinId: string | null;
  onSelectPin: (pin: Photo360Pin) => void;
  onClearPin: () => void;
  assignees: Photo360Assignee[];
  wbsNodes: { id: string; label: string }[];
  canOpen: boolean;
  canFix: boolean;
  canClose: boolean;
  meId: string | null;
  onChanged: () => void;
}) {
  const [coords, setCoords] = useState({ xPhanVan: 5000, yPhanVan: 5000 });
  const [form, setForm] = useState<CreatePin360Form>(EMPTY_PIN_360_FORM);
  const [open3d, setOpen3d] = useState(false);
  const [filterKind, setFilterKind] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterScope, setFilterScope] = useState<'anh' | 'du-an'>('anh');

  const photoUrl = useAuthPhotoUrl(activePhoto.id);
  const allPins = pinBoard?.ghim ?? [];
  const photoPins = allPins.filter((p) => p.anh360Id === activePhoto.id);
  const filteredPins = (filterScope === 'anh' ? photoPins : allPins).filter((p) => {
    if (filterKind && p.loai !== filterKind) return false;
    if (filterStatus && p.phieu.trangThai !== filterStatus) return false;
    return true;
  });
  const selectedPin = allPins.find((p) => p.id === selectedPinId) ?? null;
  const angles = bpToSphericalDeg(coords.xPhanVan, coords.yPhanVan);

  const columns: Column<Photo360Pin>[] = [
    { key: 'so', header: 'Số phiếu', render: (r) => <strong>{r.phieu.so}</strong> },
    {
      key: 'loai',
      header: 'Loại lỗi',
      render: (r) => <StatusBadge tone={PIN_360_KIND_TONE[r.loai]}>{PIN_360_KIND_LABELS[r.loai]}</StatusBadge>,
    },
    { key: 'tieu-de', header: 'Nội dung lỗi', wide: true, render: (r) => r.phieu.tieuDe },
    {
      key: 'diem',
      header: 'Điểm chụp / góc',
      render: (r) => (
        <span>
          {r.diem} · {formatDate(r.ngayAnh)} ({r.gocNgangDo}° / {r.gocDocDo}°)
        </span>
      ),
    },
    {
      key: 'nguoi',
      header: 'Người chịu trách nhiệm',
      // GY-0047: ghi rõ phiếu đã giao cho tài khoản nào; chỉ ghi tên thì không ai thấy ở Việc của tôi.
      render: (r) => (
        <>
          {r.phieu.nguoiChiuTrachNhiem}
          <br />
          <span className="ui-chu-phu ui-chu-nho">{assigneeText(r)}</span>
        </>
      ),
    },
    {
      key: 'han',
      header: 'Hạn khắc phục',
      render: (r) => (
        <span>
          {formatDate(r.phieu.hanSua)}{' '}
          {r.phieu.quaHan && <StatusBadge tone="loi">{overdueText(r.phieu)}</StatusBadge>}
        </span>
      ),
    },
    { key: 'anh-sau', header: 'Ảnh sau sửa', numeric: true, render: (r) => r.phieu.soAnhSauSua },
    {
      key: 'trang-thai',
      header: 'Trạng thái',
      render: (r) => <StatusBadge tone={ISSUE_STATUS_TONE[r.phieu.trangThai] ?? 'nhap'}>{ISSUE_STATUS_LABELS[r.phieu.trangThai] ?? r.phieu.trangThai}</StatusBadge>,
    },
    {
      key: 'xem',
      header: 'Thao tác',
      render: (r) => (
        <Button variant={r.id === selectedPinId ? 'chinh' : 'phu'} small onClick={() => onSelectPin(r)}>
          {r.id === selectedPinId ? 'Đang xem' : 'Chi tiết'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <div className="p360-luoi-chinh">
        <Card
          title="Ảnh 360 & điểm ghim lỗi"
          actions={
            <Button variant="phu" small onClick={() => setOpen3d((v) => !v)}>
              {open3d ? 'Đóng bộ xem cầu 360' : 'Mở bộ xem cầu 360'}
            </Button>
          }
        >
          <SelectInput label="Chọn ảnh 360" value={activePhoto.id} onChange={(e) => onSelectPhoto(e.target.value)}>
            {photos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.diem} — {String(p.ngay).slice(0, 10)} ({p.soGhimMo ?? 0} mở / {p.soGhim ?? 0} ghim)
              </option>
            ))}
          </SelectInput>
          {activePhoto.canhBaoTyLe && <Notice passive tone="cho">{activePhoto.canhBaoTyLe}</Notice>}

          <p className="ui-chu-phu ui-chu-nho">
            Bấm trực tiếp lên khung ảnh 360 bên dưới (hoặc trong bộ xem cầu 360) để chọn vị trí đặt ghim lỗi. Bấm vào ghim màu để mở phiếu khắc phục.
          </p>

          <div
            role="application"
            aria-label="Khung ảnh 360 đặt ghim lỗi"
            className="p360-khung"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                setCoords(pinBasisPoints(rect.width, rect.height, event.clientX - rect.left, event.clientY - rect.top));
              }
            }}
          >
            {photoUrl ? (
              <img src={photoUrl} alt={`Ảnh 360 ${activePhoto.diem}`} className="p360-anh" />
            ) : (
              <div className="p360-khung-rong">Ảnh 360 {activePhoto.diem} ({formatDate(activePhoto.ngay)}) — bấm để chọn điểm ghim</div>
            )}
            {photoPins.map((pin) => (
              <span
                key={pin.id}
                role="button"
                tabIndex={0}
                aria-label={`Ghim ${pin.phieu.so} ${PIN_360_KIND_LABELS[pin.loai]}: ${pin.phieu.tieuDe}`}
                className={pinMarkerClass(pin, pin.id === selectedPinId)}
                style={{ left: `${pin.xPhanVan / 100}%`, top: `${pin.yPhanVan / 100}%` }}
                title={`${pin.phieu.so} — ${PIN_360_KIND_LABELS[pin.loai]}: ${pin.phieu.tieuDe}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectPin(pin);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    onSelectPin(pin);
                  }
                }}
              >
                {PIN_360_SHORT_LABELS[pin.loai]}
              </span>
            ))}
            {canOpen && (
              <span
                className="p360-ghim-moi"
                aria-hidden
                style={{ left: `${coords.xPhanVan / 100}%`, top: `${coords.yPhanVan / 100}%` }}
              />
            )}
          </div>
          <p className="ui-chu-phu ui-chu-nho">
            Điểm đang chọn: {coords.xPhanVan} / {coords.yPhanVan} phần vạn (ngang {angles.gocNgangDo}°, dọc {angles.gocDocDo}°). Ký hiệu: AT = An toàn, VS = Vệ sinh, CL = Chất lượng.
          </p>

          {open3d && (
            <Suspense fallback={<p>Đang tải bộ xem cầu 360…</p>}>
              <Photo360View
                photoId={activePhoto.id}
                label={`${activePhoto.diem} (${formatDate(activePhoto.ngay)})`}
                pins={photoPins}
                selectedPinId={selectedPinId}
                pickMode={canOpen}
                onSelectPin={onSelectPin}
                onPickPoint={(pt) => setCoords(pt)}
              />
            </Suspense>
          )}
        </Card>

        {canOpen ? (
          <Card title="Ghim lỗi & tạo phiếu khắc phục">
            <form onSubmit={(e) => e.preventDefault()}>
              {/* AI-3: gợi ý loại lỗi từ ảnh đang ghim; chọn thì điền loại, tiêu đề còn trống — người dùng xem lại trước khi lưu. */}
              <PhotoLabelSuggest
                projectId={projectId}
                source={() => ({ nguon: 'ANH_360', anhId: activePhoto.id, xPhanVan: coords.xPhanVan, yPhanVan: coords.yPhanVan })}
                onPick={(l) => setForm((f) => ({ ...f, loai: l.nhom, tieuDe: f.tieuDe.trim() ? f.tieuDe : l.ten }))}
              />
              <div className="ui-luoi-o">
                <SelectInput label="Loại lỗi" value={form.loai} onChange={(e) => setForm((f) => ({ ...f, loai: e.target.value as Pin360Kind | '' }))}>
                  <option value="">Chọn loại lỗi</option>
                  {PIN_360_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {PIN_360_KIND_LABELS[k]}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Mức độ" value={form.mucDo} onChange={(e) => setForm((f) => ({ ...f, mucDo: e.target.value }))}>
                  <option value="">Chọn mức độ</option>
                  {Object.entries(ISSUE_SEVERITY_LABELS).map(([k, text]) => (
                    <option key={k} value={k}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <TextInput label="Tiêu đề lỗi" value={form.tieuDe} onChange={(e) => setForm((f) => ({ ...f, tieuDe: e.target.value }))} placeholder="Ví dụ: Thiếu lan can an toàn mép sàn" />
              <TextArea label="Mô tả chi tiết" value={form.moTa} onChange={(e) => setForm((f) => ({ ...f, moTa: e.target.value }))} />
              <div className="ui-luoi-o">
                <SelectInput
                  label="Giao người xử lý"
                  value={form.nguoiXuLyId}
                  onChange={(e) => {
                    const picked = assignees.find((a) => a.id === e.target.value);
                    setForm((f) => ({
                      ...f,
                      nguoiXuLyId: e.target.value,
                      nguoiChiuTrachNhiem: picked ? picked.hoTen : f.nguoiChiuTrachNhiem,
                    }));
                  }}
                  hint="Người được chọn thấy phiếu ở Việc của tôi. Danh sách chỉ có người được quyền báo đã khắc phục ở dự án này."
                >
                  <option value="">— Chọn tài khoản nội bộ —</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.hoTen}
                    </option>
                  ))}
                </SelectInput>
                <TextInput
                  label="Người / đơn vị chịu trách nhiệm"
                  value={form.nguoiChiuTrachNhiem}
                  onChange={(e) => setForm((f) => ({ ...f, nguoiChiuTrachNhiem: e.target.value }))}
                  hint="Tự điền khi chọn người xử lý, hoặc nhập tên tổ đội, thầu phụ. Chỉ ghi tên ở ô này (không chọn ở ô Giao người xử lý) thì không ai nhận việc ở Việc của tôi, trừ khi gõ đúng họ tên hoặc tên đăng nhập của một người trong danh sách."
                />
              </div>
              <div className="ui-luoi-o">
                <DateInput label="Hạn khắc phục" value={form.hanSua} onChange={(e) => setForm((f) => ({ ...f, hanSua: e.target.value }))} />
                <TextInput label="Vị trí cụ thể" value={form.viTri} onChange={(e) => setForm((f) => ({ ...f, viTri: e.target.value }))} placeholder={`Mặc định: ${activePhoto.diem}`} />
              </div>
              {wbsNodes.length > 0 && (
                <SelectInput label="Hạng mục" value={form.hangMucId} onChange={(e) => setForm((f) => ({ ...f, hangMucId: e.target.value }))}>
                  <option value="">Không gắn hạng mục</option>
                  {wbsNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label}
                    </option>
                  ))}
                </SelectInput>
              )}
              <TextInput label="Ghi chú ghim" value={form.ghiChu} onChange={(e) => setForm((f) => ({ ...f, ghiChu: e.target.value }))} />
              <div className="ui-thanh">
                <ActionButton
                  action={async () => {
                    const payload = toPin360Payload(form, coords);
                    const created = await api.post<Photo360Pin>(`/anh-360/${activePhoto.id}/ghim`, payload);
                    setForm(EMPTY_PIN_360_FORM);
                    onSelectPin(created);
                    onChanged();
                    return created;
                  }}
                >
                  Ghim lỗi & tạo phiếu
                </ActionButton>
              </div>
            </form>
          </Card>
        ) : (
          <Card title="Ghim lỗi & tạo phiếu khắc phục">
            <Notice passive>Bạn chỉ có quyền xem ghim lỗi trên ảnh 360 ở dự án này. Cần quyền mở tồn tại hiện trường để tạo ghim mới.</Notice>
          </Card>
        )}
      </div>

      {selectedPin && (
        <PinTicketDetail
          projectId={projectId}
          pin={selectedPin}
          canOpen={canOpen}
          canFix={canFix}
          canClose={canClose}
          isOwner={Boolean(meId && selectedPin.phieu.nguoiMoId === meId)}
          canAssign={canOpen || Boolean(meId && selectedPin.nguoiTaoId === meId)}
          assignees={assignees}
          onClosePanel={onClearPin}
          onChanged={onChanged}
        />
      )}

      <Card title="Danh sách ghim lỗi & phiếu khắc phục">
        <div className="ui-thanh ui-thanh-khung">
          <SelectInput label="Phạm vi" value={filterScope} onChange={(e) => setFilterScope(e.target.value as 'anh' | 'du-an')}>
            <option value="anh">Ảnh 360 đang chọn ({photoPins.length})</option>
            <option value="du-an">Toàn dự án ({allPins.length})</option>
          </SelectInput>
          <SelectInput label="Lọc loại lỗi" value={filterKind} onChange={(e) => setFilterKind(e.target.value)}>
            <option value="">Tất cả loại</option>
            {PIN_360_KINDS.map((k) => (
              <option key={k} value={k}>
                {PIN_360_KIND_LABELS[k]}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Lọc trạng thái" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            {Object.entries(ISSUE_STATUS_LABELS).map(([k, text]) => (
              <option key={k} value={k}>
                {text}
              </option>
            ))}
          </SelectInput>
        </div>
        <DataTable
          caption="Danh sách ghim lỗi trên ảnh 360"
          columns={columns}
          rows={filteredPins}
          rowKey={(r) => r.id}
          empty={{ title: 'Chưa có ghim lỗi nào phù hợp.', hint: 'Bấm trên khung ảnh 360 và điền biểu mẫu để ghim lỗi an toàn, vệ sinh hoặc chất lượng.' }}
        />
      </Card>
    </>
  );
}

function PinTicketDetail({
  projectId,
  pin,
  canOpen,
  canFix,
  canClose,
  isOwner,
  canAssign,
  assignees,
  onClosePanel,
  onChanged,
}: {
  projectId: string;
  pin: Photo360Pin;
  canOpen: boolean;
  canFix: boolean;
  canClose: boolean;
  isOwner: boolean;
  canAssign: boolean;
  assignees: Photo360Assignee[];
  onClosePanel: () => void;
  onChanged: () => void;
}) {
  const [fixNote, setFixNote] = useState('');
  const [closeNote, setCloseNote] = useState('');
  const [dialogMode, setDialogMode] = useState<'tra-lai' | 'huy' | null>(null);
  const [reason, setReason] = useState('');
  const [pickedAssignee, setPickedAssignee] = useState('');

  const p = pin.phieu;
  const live = p.trangThai === 'MO' || p.trangThai === 'DA_SUA';

  return (
    <Card
      title={`Phiếu khắc phục ${p.so} — ${p.tieuDe}`}
      actions={
        <>
          <StatusBadge tone={PIN_360_KIND_TONE[pin.loai]}>{PIN_360_KIND_LABELS[pin.loai]}</StatusBadge>{' '}
          <StatusBadge tone={ISSUE_SEVERITY_TONE[p.mucDo] ?? 'nhap'}>{ISSUE_SEVERITY_LABELS[p.mucDo] ?? p.mucDo}</StatusBadge>{' '}
          <StatusBadge tone={ISSUE_STATUS_TONE[p.trangThai] ?? 'nhap'}>{ISSUE_STATUS_LABELS[p.trangThai] ?? p.trangThai}</StatusBadge>{' '}
          <a href={href(`du-an/${projectId}/hien-truong/ton-tai/${p.id}`)}>Mở ở Tồn tại hiện trường</a>{' '}
          <Button variant="chu" small onClick={onClosePanel}>
            Ẩn chi tiết
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">
        Điểm chụp 360: {pin.diem} ({formatDate(pin.ngayAnh)}, góc ngang {pin.gocNgangDo}° · dọc {pin.gocDocDo}°) · vị trí: {p.viTri} · chịu trách nhiệm: {p.nguoiChiuTrachNhiem} · hạn khắc phục: {formatDate(p.hanSua)} · người lập: {p.nguoiMo ?? '—'}
      </p>
      <p className="ui-chu-phu">{assigneeText(pin)}</p>
      {p.trangThai === 'MO' && canAssign && (
        // GY-0047: giao hoặc đổi tài khoản xử lý khi phiếu còn mở (máy chủ kiểm lại quyền và danh sách người được giao).
        <div className="ui-thanh">
          <SelectInput
            label={pin.nguoiXuLyId ? 'Đổi người xử lý' : 'Giao người xử lý'}
            value={pickedAssignee}
            onChange={(e) => setPickedAssignee(e.target.value)}
            hint="Người được chọn thấy phiếu ở Việc của tôi, nhóm Tôi làm."
          >
            <option value="">— Chọn tài khoản nội bộ —</option>
            {assignees.filter((a) => a.id !== pin.nguoiXuLyId).map((a) => (
              <option key={a.id} value={a.id}>
                {a.hoTen}
              </option>
            ))}
          </SelectInput>
          <ActionButton
            action={async () => {
              if (!pickedAssignee) throw new Error('Cần chọn người xử lý.');
              await api.put(`/anh-360/ghim/${pin.id}`, { nguoiXuLyId: pickedAssignee });
              setPickedAssignee('');
              onChanged();
            }}
          >
            Lưu người xử lý
          </ActionButton>
        </div>
      )}
      {p.moTa && <p>{p.moTa}</p>}
      {pin.ghiChu && <p className="ui-chu-phu">Ghi chú ghim: {pin.ghiChu}</p>}
      {p.quaHan && (
        <Notice passive tone="loi" title={`Chưa khắc phục, ${overdueText(p)}`}>
          Phiếu đang nằm trong Trung tâm nhắc hạn của dự án.
        </Notice>
      )}
      {p.trangThai === 'MO' && p.soLanTraLai > 0 && (
        <Notice passive tone="cho" title={`Đã bị trả lại ${p.soLanTraLai} lần vì khắc phục chưa đạt`}>
          Lý do gần nhất: {p.lyDoTraLai ?? '—'}. Hãy khắc phục lại và chụp ảnh sau khắc phục mới.
        </Notice>
      )}
      {p.trangThai === 'DA_SUA' && (
        <p>
          Đã báo khắc phục: {p.nguoiSua ?? '—'}
          {p.ghiChuSua ? ` — ${p.ghiChuSua}` : ''}
        </p>
      )}
      {p.trangThai === 'DONG' && (
        <p>
          Đã kiểm tra và đóng: {p.nguoiDong ?? '—'}
          {p.ghiChuDong ? ` — ${p.ghiChuDong}` : ''}
        </p>
      )}
      {p.trangThai === 'HUY' && <Notice passive>Phiếu đã hủy. Lý do: {p.lyDoHuy ?? '—'}</Notice>}

      <div className="ui-luoi-o">
        <EvidencePhotos
          title={`Ảnh hiện trạng (${p.soAnh})`}
          doiTuong="SiteIssue"
          doiTuongId={p.id}
          canAdd={live && (canOpen || canFix || canClose)}
          emptyText="Chưa đính kèm ảnh hiện trạng riêng (đã ghim trên ảnh 360)."
          onChange={onChanged}
        />
        <EvidencePhotos
          title={`Ảnh sau khắc phục (${p.soAnhSauSua})`}
          doiTuong="SiteIssueFix"
          doiTuongId={p.id}
          canAdd={p.trangThai === 'MO' && (canFix || canClose)}
          emptyText="Chưa có ảnh sau khắc phục."
          onChange={onChanged}
        />
      </div>

      {p.trangThai === 'MO' && canFix && (
        <div className="ui-thanh">
          <TextInput label="Ghi chú khắc phục" value={fixNote} onChange={(e) => setFixNote(e.target.value)} />
          <ActionButton
            action={async () => {
              await api.post(`/ton-tai/${p.id}/da-sua`, { ghiChu: fixNote.trim() || null });
              setFixNote('');
              onChanged();
            }}
          >
            Báo đã khắc phục
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Mặc định cần đính kèm ít nhất một ảnh sau khắc phục.</span>
        </div>
      )}

      {p.trangThai === 'DA_SUA' && canClose && (
        <>
          {p.nguoiMoKhongTuDong ? (
            <Notice passive tone="cho" title="Bạn là người mở phiếu chất lượng này">
              Người mở không tự đóng tồn tại chất lượng (IAM-02). Cần người khác có quyền kiểm tra và đóng.
            </Notice>
          ) : (
            <div className="ui-thanh">
              <TextInput label="Ghi chú kiểm tra" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
              <ActionButton
                action={async () => {
                  await api.post(`/ton-tai/${p.id}/dong`, { ghiChu: closeNote.trim() || null });
                  setCloseNote('');
                  onChanged();
                }}
              >
                Đóng phiếu (đạt)
              </ActionButton>
            </div>
          )}
          <div className="ui-thanh">
            <Button
              variant="nguy-hiem"
              onClick={() => {
                setReason('');
                setDialogMode('tra-lai');
              }}
            >
              Trả lại (chưa đạt)
            </Button>
          </div>
        </>
      )}

      {p.trangThai === 'MO' && isOwner && canOpen && (
        <div className="ui-thanh">
          <Button
            variant="phu"
            onClick={() => {
              setReason('');
              setDialogMode('huy');
            }}
          >
            Hủy phiếu mở nhầm
          </Button>
        </div>
      )}

      <Dialog
        open={dialogMode !== null}
        title={dialogMode === 'tra-lai' ? `Trả lại phiếu ${p.so}` : `Hủy phiếu ${p.so}`}
        onClose={() => setDialogMode(null)}
        footer={
          <div className="ui-thanh">
            <Button variant="phu" onClick={() => setDialogMode(null)}>
              Thôi
            </Button>
            <ActionButton
              variant={dialogMode === 'tra-lai' ? 'nguy-hiem' : 'chinh'}
              action={async () => {
                const payload = requiredReason(reason, dialogMode === 'tra-lai' ? 'lý do trả lại' : 'lý do hủy');
                await api.post(`/ton-tai/${p.id}/${dialogMode === 'tra-lai' ? 'tra-lai' : 'huy'}`, payload);
                setDialogMode(null);
                setReason('');
                onChanged();
              }}
            >
              {dialogMode === 'tra-lai' ? 'Xác nhận trả lại' : 'Xác nhận hủy'}
            </ActionButton>
          </div>
        }
      >
        <TextArea
          label={dialogMode === 'tra-lai' ? 'Lý do khắc phục chưa đạt' : 'Lý do hủy phiếu'}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Dialog>
    </Card>
  );
}

/** GY-0047: dòng cho biết phiếu đã giao cho tài khoản nào (người đó thấy ở Việc của tôi) hay chưa giao ai. */
export function assigneeText(pin: Pick<Photo360Pin, 'nguoiXuLyId' | 'nguoiXuLy'>): string {
  if (!pin.nguoiXuLyId) return 'Chưa giao tài khoản nào: không ai thấy phiếu ở Việc của tôi.';
  return `Giao tài khoản: ${pin.nguoiXuLy ?? 'người xử lý'} (thấy ở Việc của tôi).`;
}

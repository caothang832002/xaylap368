// M28-9 (docs/61 mục 6 số 1, 6): Kho hồ sơ toàn công ty — chọn phạm vi (Công ty · Đơn vị · Dự án), cây thư mục, bảng tài liệu có lọc,
// tải nhiều tệp có cảnh báo trùng, thư mục mới, tải gói, chi tiết tài liệu, Đến hạn lưu trữ. Điện thoại: đường dẫn phía trên, danh sách bên dưới.
// Nhánh dự án của kho vẫn là màn hình Hồ sơ dự án (M27): chọn "Dự án …" ở đầu trang thì chuyển sang đó.
// M28-9b: hộp Quyền thư mục (tên, chuyển vào thư mục khác, quyền xem thêm, vai trò được tải lên) cho người quản lý kho.
// Quyền chỉ để ẩn nút; máy chủ vẫn từ chối (docs/61 mục 5). PL-74 (CHUA-DOI-CHIEU): nhắc không tải tài liệu bí mật nhà nước.
// PL-73 (CHUA-DOI-CHIEU): thời hạn lưu theo cấu hình, trống số năm thì không đến hạn; hủy tệp luôn qua đề nghị đã duyệt và biên bản.
import { Folder, FolderSync, Upload } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { api, ApiError, downloadFile } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Button, CheckInput, DataTable, Dialog, EmptyState, Notice, PageHeader, SelectInput, Skeleton, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import {
  confidentialityTone, CONFIDENTIALITY_LABELS, defaultScope, moveTargets, DUE_PATH, EMPTY_FILTER, fileSizeLabel, filterDocuments, issueStateText, latestStoreVersion, orderedStoreFolders,
  scopeTarget, scopeValue, STATUS_LABELS, storeAncestors, storeChildren, storeDateText, storePath, textStatusLabel,
  type FolderRights, type StoreConfig, type StoreDocument, type StoreFilter, type StoreFolder, type StoreFolderContent, type StorePham, type StoreScopes,
} from '../docstore/model';
import { formatDate } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { DocStoreDetail } from './DocStoreDetail';
import { FileNameHint, renamedFile } from '../files/FileNameHint';
import { namingNoticeText, type FileNameCheck } from '../../../server/src/completion/file-naming';
import { TRANSMITTAL_PATH } from '../docstore/transmittal-model';
import { STANDARDS_PATH } from '../docstore/standards-model';

const levelStyle = (cap: number) => ({ '--cap': cap }) as CSSProperties;

function FolderMark({ auto }: { auto: boolean }) {
  return <span aria-hidden="true">{auto ? <FolderSync size={16} /> : <Folder size={16} />}</span>;
}

const scopeQuery = (pham: StorePham, donViId: string | null) => (pham === 'don-vi' && donViId ? `phamVi=DON_VI&donViId=${donViId}` : 'phamVi=CONG_TY');

interface PickedFile {
  key: number;
  file: File;
  ten: string;
  loai: string;
  state: 'cho' | 'dang' | 'xong' | 'trung' | 'loi';
  message: string;
  existingId: string | null;
  lyDoTrung: string;
}

let fileKey = 0;

function nameOf(file: File): string {
  return file.name.replace(/\.[^.]+$/, '');
}

interface DuplicateInfo { taiLieuId: string }

function UploadDialog({ folder, config, onClose, onDone }: { folder: StoreFolder; config: StoreConfig | null; onClose: () => void; onDone: () => void }) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const patch = (key: number, change: Partial<PickedFile>) => setFiles((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const add = (list: FileList | File[] | null) => {
    if (!list) return;
    const picked = [...list].map((file): PickedFile => ({ key: ++fileKey, file, ten: nameOf(file), loai: folder.loaiMacDinh ?? '', state: 'cho', message: '', existingId: null, lyDoTrung: '' }));
    setFiles((rows) => [...rows, ...picked]);
  };
  const send = async (row: PickedFile, again: boolean) => {
    patch(row.key, { state: 'dang', message: '' });
    const body = new FormData();
    body.append('tep', row.file);
    body.append('thuMucId', folder.id);
    body.append('ten', row.ten.trim() || nameOf(row.file));
    if (row.loai) body.append('loai', row.loai);
    if (again) {
      body.append('xuLyTrung', 'TAI_LIEU_MOI');
      body.append('lyDoTrung', row.lyDoTrung.trim());
    }
    try {
      const result = await api.upload<StoreDocument & { quyUocTen?: FileNameCheck | null }>('/kho-ho-so/tai-lieu', body);
      const extra = namingNoticeText(result.quyUocTen);
      patch(row.key, { state: 'xong', message: extra ? `${result.canhBao?.thongBao ?? 'Đã tải lên.'} ${extra}` : (result.canhBao?.thongBao ?? 'Đã tải lên.'), existingId: result.id });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const duplicates = ((error.body as { trung?: DuplicateInfo[] } | null)?.trung ?? []);
        patch(row.key, { state: 'trung', message: error.message, existingId: duplicates[0]?.taiLieuId ?? null });
      } else {
        patch(row.key, { state: 'loi', message: error instanceof Error ? error.message : 'Không tải lên được.' });
      }
    }
  };
  const uploadAll = async () => {
    setBusy(true);
    for (const row of files.filter((item) => item.state === 'cho' || item.state === 'loi')) await send(row, false);
    setBusy(false);
    onDone();
  };
  return (
    <Dialog
      open
      title={`Tải tài liệu vào "${folder.ten}"`}
      onClose={onClose}
      footer={<Button disabled={busy || files.every((row) => row.state !== 'cho' && row.state !== 'loi')} onClick={() => void uploadAll()}>{busy ? 'Đang tải…' : 'Tải lên'}</Button>}
    >
      <div className="ui-luoi-o">
        {config?.phapLy.nhacBiMatNhaNuoc && <Notice passive tone="cho">{config.phapLy.nhacBiMatNhaNuoc}</Notice>}
        <div
          className="ui-tha-tep"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            add(event.dataTransfer.files);
          }}
        >
          <p>Kéo thả nhiều tệp vào đây hoặc chọn tệp.</p>
          <input type="file" multiple aria-label="Chọn nhiều tệp" onChange={(event) => { add(event.target.files); event.target.value = ''; }} />
        </div>
        {files.map((row) => (
          <div key={row.key} className="ui-the">
            <p><strong>{row.file.name}</strong> <span className="ui-chu-phu">({fileSizeLabel(row.file.size)})</span></p>
            {(row.state === 'cho' || row.state === 'loi') && (
              <FileNameHint tenTep={row.file.name} onRename={(name) => patch(row.key, { file: renamedFile(row.file, name) })} />
            )}
            {(row.state === 'cho' || row.state === 'loi') && (
              <>
                <TextInput label="Tên tài liệu" value={row.ten} onChange={(event) => patch(row.key, { ten: event.target.value })} />
                <SelectInput label="Loại hồ sơ" value={row.loai} onChange={(event) => patch(row.key, { loai: event.target.value })}>
                  <option value="">Chưa chọn loại</option>
                  {(config?.loaiHoSo ?? []).map((type) => <option key={type.ma} value={type.ma}>{type.ten}</option>)}
                </SelectInput>
              </>
            )}
            {row.state === 'dang' && <p className="ui-chu-phu">Đang tải…</p>}
            {row.state === 'xong' && (
              <p>
                <StatusBadge tone="dat">Đã tải</StatusBadge> {row.message}
                {row.existingId && <> · <a href={href(storePath(folder.phamVi === 'DON_VI' ? 'don-vi' : 'cong-ty', folder.donViId, folder.id, row.existingId))}>Mở tài liệu</a></>}
              </p>
            )}
            {row.state === 'loi' && <Notice tone="loi">{row.message}</Notice>}
            {row.state === 'trung' && (
              <>
                <Notice tone="cho">{row.message}</Notice>
                {row.existingId && <p><a href={href(storePath(folder.phamVi === 'DON_VI' ? 'don-vi' : 'cong-ty', folder.donViId, folder.id, row.existingId))}>Mở tài liệu đã có</a></p>}
                <TextArea label="Lý do vẫn lưu thành tài liệu mới" value={row.lyDoTrung} onChange={(event) => patch(row.key, { lyDoTrung: event.target.value })} />
                <Button variant="phu" disabled={!row.lyDoTrung.trim()} onClick={() => void send(row, true)}>Vẫn lưu thành tài liệu mới</Button>
              </>
            )}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function NewFolderDialog({ pham, donViId, parent, onClose, onDone }: { pham: StorePham; donViId: string | null; parent: StoreFolder | null; onClose: () => void; onDone: () => void }) {
  const [ten, setTen] = useState('');
  return (
    <Dialog
      open
      title="Thư mục mới"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!ten.trim()) throw new Error('Cần tên thư mục.');
            return api.post('/kho-ho-so/thu-muc', { phamVi: pham === 'don-vi' ? 'DON_VI' : 'CONG_TY', donViId: pham === 'don-vi' ? donViId : undefined, ten: ten.trim(), chaId: parent?.id ?? null });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Tạo thư mục
        </ActionButton>
      )}
    >
      <TextInput label="Tên thư mục" required value={ten} onChange={(event) => setTen(event.target.value)} hint={parent ? `Tạo trong "${parent.ten}".` : 'Tạo ở gốc của kho.'} />
    </Dialog>
  );
}

/**
 * M28-9b (docs/61 mục 3.1, 4.1, 5): quyền thư mục — tên, chuyển vào thư mục khác (thư mục gốc theo mẫu không chuyển), quyền xem thêm
 * (`quyenXem`: chỉ người có quyền này mới thấy thư mục và tài liệu bên trong), vai trò được tải lên (trống = ai sửa được kho đều tải).
 * Lựa chọn quyền, vai trò lấy từ máy chủ; máy chủ ghi nhật ký thay đổi.
 */
export function FolderRightsDialog({ folder, folders, onClose, onDone }: { folder: StoreFolder; folders: StoreFolder[]; onClose: () => void; onDone: () => void }) {
  const rights = useLoad(() => api.get<FolderRights>(`/kho-ho-so/thu-muc/${folder.id}/quyen`), [folder.id]);
  const [ten, setTen] = useState(folder.ten);
  const [chaId, setChaId] = useState(folder.chaId ?? '');
  const [quyenXem, setQuyenXem] = useState<string | null>(null);
  const [vaiTro, setVaiTro] = useState<string[] | null>(null);
  const pinnedRoot = folder.chaId === null && folder.maMau !== null;
  const targets = moveTargets(folders, folder.id);
  const currentView = quyenXem ?? rights.data?.quyenXem ?? '';
  const currentRoles = vaiTro ?? rights.data?.vaiTroTaiLen ?? [];
  const toggle = (code: string) => setVaiTro(currentRoles.includes(code) ? currentRoles.filter((item) => item !== code) : [...currentRoles, code]);
  return (
    <Dialog
      open
      title={`Quyền thư mục — ${folder.ten}`}
      onClose={onClose}
      footer={rights.data ? (
        <ActionButton
          action={async () => {
            if (!ten.trim()) throw new Error('Cần tên thư mục.');
            return api.patch(`/kho-ho-so/thu-muc/${folder.id}`, {
              ten: ten.trim(),
              ...(pinnedRoot ? {} : { chaId: chaId || null }),
              quyenXem: currentView || null,
              vaiTroTaiLen: currentRoles,
            });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Lưu
        </ActionButton>
      ) : undefined}
    >
      <Status state={rights}>
        {(data) => (
          <>
            <TextInput label="Tên thư mục" required value={ten} onChange={(event) => setTen(event.target.value)} />
            {pinnedRoot ? <Notice passive tone="cho">Thư mục gốc theo mẫu của kho không chuyển chỗ được.</Notice> : (
              <SelectInput label="Nằm trong" value={chaId} onChange={(event) => setChaId(event.target.value)}>
                <option value="">— Gốc của kho —</option>
                {targets.map((item) => <option key={item.id} value={item.id}>{`${'\u00a0\u00a0'.repeat(item.cap)}${item.ten}`}</option>)}
              </SelectInput>
            )}
            <SelectInput label="Quyền xem thêm" value={currentView} onChange={(event) => setQuyenXem(event.target.value)} hint="Chỉ người có quyền này (ngoài quyền xem kho) mới thấy thư mục và tài liệu bên trong, áp cho cả thư mục con. Bạn không có quyền này thì chính bạn cũng không thấy thư mục nữa.">
              <option value="">Không yêu cầu thêm</option>
              {data.luaChonQuyen.map((code) => <option key={code} value={code}>{code}</option>)}
            </SelectInput>
            <fieldset className="ui-nhom-o">
              <legend>Vai trò được tải lên</legend>
              <p className="ui-chu-phu">Không chọn vai trò nào = ai sửa được kho của phạm vi này đều tải lên được.</p>
              {data.luaChonVaiTro.map((code) => (
                <CheckInput key={code} checked={currentRoles.includes(code)} onChange={() => toggle(code)}>{ROLE_LABELS[code] ?? code}</CheckInput>
              ))}
            </fieldset>
          </>
        )}
      </Status>
    </Dialog>
  );
}

function FilterBar({ filter, types, onChange }: { filter: StoreFilter; types: StoreConfig['loaiHoSo']; onChange: (next: StoreFilter) => void }) {
  const set = (key: keyof StoreFilter) => (event: { target: { value: string } }) => onChange({ ...filter, [key]: event.target.value });
  return (
    <form className="ui-thanh ui-thanh-khung" aria-label="Lọc tài liệu" onSubmit={(event) => event.preventDefault()}>
      <SelectInput label="Loại" value={filter.loai} onChange={set('loai')}>
        <option value="">Mọi loại</option>
        {types.map((type) => <option key={type.ma} value={type.ma}>{type.ten}</option>)}
      </SelectInput>
      <SelectInput label="Độ mật" value={filter.doMat} onChange={set('doMat')}>
        <option value="">Mọi độ mật</option>
        {Object.entries(CONFIDENTIALITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
      </SelectInput>
      <SelectInput label="Trạng thái" value={filter.trangThai} onChange={set('trangThai')}>
        <option value="">Mọi trạng thái</option>
        <option value="CHUA_BAN_HANH">Chưa ban hành</option>
        <option value="DA_BAN_HANH">Đã ban hành</option>
        {Object.entries(STATUS_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
      </SelectInput>
      <TextInput label="Nhãn" value={filter.nhan} onChange={set('nhan')} />
      {(filter.loai || filter.doMat || filter.trangThai || filter.nhan) && <Button variant="phu" onClick={() => onChange(EMPTY_FILTER)}>Bỏ lọc</Button>}
    </form>
  );
}

function DocumentTable({ rows, config, linkOf }: { rows: StoreDocument[]; config: StoreConfig | null; linkOf: (row: StoreDocument) => string }) {
  const typeName = (code: string | null) => config?.loaiHoSo.find((type) => type.ma === code)?.ten ?? code ?? '—';
  const columns: Column<StoreDocument>[] = [
    {
      key: 'ten',
      header: 'Tên',
      wide: true,
      render: (row) => (
        <>
          <a href={href(linkOf(row))}>{row.ten}</a>
          {textStatusLabel(row.trangThaiChu) && row.trangThaiChu !== 'XONG' && <> <span className="ui-chu-phu">{textStatusLabel(row.trangThaiChu)}</span></>}
        </>
      ),
    },
    { key: 'loai', header: 'Loại', render: (row) => typeName(row.loai) },
    { key: 'so', header: 'Số – ngày', render: (row) => `${row.soVanBan || '—'} · ${storeDateText(row)}` },
    { key: 'trich', header: 'Trích yếu', wide: true, render: (row) => row.trichYeu || '—' },
    { key: 'mat', header: 'Độ mật', render: (row) => <StatusBadge tone={confidentialityTone(row.doMat)}>{CONFIDENTIALITY_LABELS[row.doMat] ?? row.doMat}</StatusBadge> },
    {
      key: 'bh',
      header: 'Ban hành',
      render: (row) => (
        <>
          <StatusBadge tone={row.banHanhLuc ? 'dat' : 'cho'}>{issueStateText(row)}</StatusBadge>
          {row.trangThai !== 'HIEN_HANH' && <> <StatusBadge tone="nhap">{STATUS_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge></>}
        </>
      ),
    },
    { key: 'pb', header: 'Phiên bản', numeric: true, render: (row) => latestStoreVersion(row)?.so ?? '—' },
    { key: 'nguoi', header: 'Người', render: (row) => latestStoreVersion(row)?.nguoi ?? '—' },
  ];
  return <DataTable caption="Tài liệu trong thư mục" columns={columns} rows={rows} rowKey={(row) => row.id} empty={{ title: 'Không có tài liệu.', hint: 'Bấm Tải lên để thêm tệp vào thư mục thường, hoặc bỏ bớt bộ lọc.' }} />;
}

/** Đến hạn lưu trữ (docs/61 mục 6 số 6): chọn nhiều → Đề nghị hủy; xem trạng thái đề nghị; Hủy tệp bắt buộc kèm biên bản (chỉ đề nghị đã duyệt). */
interface DisposalRequest {
  id: string;
  so: string;
  trangThai: string;
  lyDo: string;
  coBienBan: boolean;
  taiLieu: { id: string; ten: string | null }[];
}

export const DISPOSAL_REQUEST_LABELS: Record<string, string> = {
  CHO_DUYET: 'Chờ duyệt',
  DA_DUYET: 'Đã duyệt, chờ hủy tệp',
  TRA_LAI: 'Bị trả lại',
  HUY: 'Đã hủy đề nghị',
  DA_HUY_TEP: 'Đã hủy tệp',
};

function DestroyDialog({ request, onClose, onDone }: { request: DisposalRequest; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [ghiChu, setGhiChu] = useState('');
  return (
    <Dialog
      open
      title={`Hủy tệp theo đề nghị ${request.so}`}
      onClose={onClose}
      footer={(
        <ActionButton
          variant="nguy-hiem"
          confirm="Hủy tệp là không khôi phục được. Bản ghi, mô tả và mã băm vẫn giữ. Tiếp tục?"
          action={async () => {
            if (!file) throw new Error('Phải kèm tệp biên bản hủy.');
            const body = new FormData();
            body.append('tep', file);
            if (ghiChu.trim()) body.append('ghiChu', ghiChu.trim());
            return api.upload(`/kho-ho-so/de-nghi-huy/${request.id}/huy-tep`, body);
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Hủy tệp
        </ActionButton>
      )}
    >
      <div className="ui-luoi-o">
        <Notice passive tone="cho">Chỉ hủy tệp sau khi đề nghị đã được duyệt. Bắt buộc có biên bản hủy; tài liệu đang giữ hồ sơ thì không hủy được.</Notice>
        <ul className="ui-ds-gon">{request.taiLieu.map((item) => <li key={item.id}>{item.ten ?? item.id}</li>)}</ul>
        <label>
          Tệp biên bản hủy
          <input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </label>
        <TextArea label="Ghi chú" value={ghiChu} onChange={(event) => setGhiChu(event.target.value)} />
      </div>
    </Dialog>
  );
}

function DueView({ config }: { config: StoreConfig | null }) {
  const due = useLoad(() => api.get<StoreDocument[]>('/kho-ho-so/den-han'), []);
  const requests = useLoad(() => api.get<DisposalRequest[]>('/kho-ho-so/de-nghi-huy').catch(() => [] as DisposalRequest[]), []);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [lyDo, setLyDo] = useState('');
  const [destroying, setDestroying] = useState<DisposalRequest | null>(null);
  const toggle = (id: string) => setChosen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const typeName = (code: string | null) => config?.loaiHoSo.find((type) => type.ma === code)?.ten ?? code ?? '—';
  const columns: Column<StoreDocument>[] = [
    { key: 'chon', header: 'Chọn', render: (row) => <input type="checkbox" aria-label={`Chọn ${row.ten}`} checked={chosen.has(row.id)} onChange={() => toggle(row.id)} /> },
    { key: 'ten', header: 'Tên', wide: true, render: (row) => <a href={href(storePath(row.phamVi === 'DON_VI' ? 'don-vi' : 'cong-ty', row.donViId ?? null, row.thuMucId, row.id))}>{row.ten}</a> },
    { key: 'loai', header: 'Loại', render: (row) => typeName(row.loai) },
    { key: 'nhom', header: 'Nhóm thời hạn', render: (row) => row.nhomThoiHan ?? '—' },
    { key: 'han', header: 'Hạn lưu', render: (row) => (row.hanLuu ? formatDate(row.hanLuu) : '—') },
  ];
  const requestColumns: Column<DisposalRequest>[] = [
    { key: 'so', header: 'Số', render: (row) => row.so },
    { key: 'tt', header: 'Trạng thái', render: (row) => <StatusBadge tone={row.trangThai === 'DA_HUY_TEP' ? 'nhap' : row.trangThai === 'TRA_LAI' ? 'loi' : 'cho'}>{DISPOSAL_REQUEST_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge> },
    { key: 'ly', header: 'Lý do', wide: true, render: (row) => row.lyDo },
    { key: 'sl', header: 'Số tài liệu', numeric: true, render: (row) => row.taiLieu.length },
    {
      key: 'viec',
      header: 'Thao tác',
      render: (row) => (
        <span className="ui-thanh">
          {row.trangThai === 'DA_DUYET' && <Button variant="nguy-hiem" small onClick={() => setDestroying(row)}>Hủy tệp</Button>}
          {row.coBienBan && <Button variant="chu" small onClick={() => void downloadFile(`/kho-ho-so/de-nghi-huy/${row.id}/bien-ban`, 'bien-ban-huy')}>Tải biên bản</Button>}
          {(row.trangThai === 'CHO_DUYET' || row.trangThai === 'DA_DUYET') && (
            <ActionButton variant="chu" small confirm="Hủy đề nghị này? Tài liệu quay về trạng thái đến hạn." action={() => api.post(`/kho-ho-so/de-nghi-huy/${row.id}/huy`, { lyDo: 'Lập nhầm' })} onDone={() => { due.reload(); requests.reload(); }}>Hủy đề nghị</ActionButton>
          )}
        </span>
      ),
    },
  ];
  return (
    <>
      <Notice passive tone="tin">Chỉ liệt kê tài liệu đến hạn xem xét theo cấu hình thời hạn lưu (nhóm để trống số năm thì không bao giờ đến hạn). Phần mềm không tự xóa gì. Hủy tệp chỉ làm sau đề nghị được duyệt và có biên bản; bản ghi và mã băm vẫn còn. Thời hạn lưu: CHUA-DOI-CHIEU (PL-73).</Notice>
      <Status state={due}>
        {(rows) => (
          <>
            <DataTable caption="Tài liệu đến hạn lưu trữ" columns={columns} rows={rows} rowKey={(row) => row.id} empty={{ title: 'Không có tài liệu đến hạn.', hint: 'Hiện chưa có tài liệu nào đến hạn xem xét, hoặc bạn không quản lý chúng.' }} />
            {rows.length > 0 && (
              <div className="ui-luoi-o">
                <TextArea label="Lý do đề nghị hủy" value={lyDo} onChange={(event) => setLyDo(event.target.value)} />
                <ActionButton
                  action={async () => {
                    if (chosen.size === 0) throw new Error('Chọn ít nhất một tài liệu.');
                    if (!lyDo.trim()) throw new Error('Phải ghi lý do đề nghị hủy.');
                    return api.post('/kho-ho-so/de-nghi-huy', { taiLieuIds: [...chosen], lyDo: lyDo.trim() });
                  }}
                  onDone={() => {
                    setChosen(new Set());
                    setLyDo('');
                    due.reload();
                    requests.reload();
                  }}
                >
                  Đề nghị hủy
                </ActionButton>
              </div>
            )}
          </>
        )}
      </Status>
      <h2>Đề nghị hủy</h2>
      <Status state={requests}>{(rows) => <DataTable caption="Đề nghị hủy tài liệu" columns={requestColumns} rows={rows} rowKey={(row) => row.id} empty={{ title: 'Chưa có đề nghị hủy.' }} />}</Status>
      {destroying && <DestroyDialog request={destroying} onClose={() => setDestroying(null)} onDone={() => { due.reload(); requests.reload(); }} />}
    </>
  );
}

export function DocStorePage({ pham, donViId, folderId, documentId }: { pham: 'cong-ty' | 'don-vi' | 'den-han' | null; donViId: string | null; folderId: string | null; documentId: string | null }) {
  const narrow = useNarrow();
  const scopes = useLoad(() => api.get<StoreScopes>('/kho-ho-so/pham-vi'), []);
  const config = useLoad(() => api.get<StoreConfig>('/cau-hinh/kho-ho-so').catch(() => null), []);
  const canEdit = usePermission('KHO_HO_SO_SUA', 'BAT_KY');
  const canManage = usePermission('KHO_HO_SO_QUAN_LY', 'BAT_KY');
  const canShare = usePermission('KHO_HO_SO_CHIA_SE', 'BAT_KY');
  const [filter, setFilter] = useState<StoreFilter>(EMPTY_FILTER);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [rightsOpen, setRightsOpen] = useState(false);

  const showDue = pham === 'den-han';
  const fallback = scopes.data ? defaultScope(scopes.data) : null;
  const activePham: StorePham = pham === 'don-vi' ? 'don-vi' : pham === 'cong-ty' ? 'cong-ty' : (fallback?.pham ?? 'cong-ty');
  const activeUnit = pham === 'don-vi' ? donViId : pham === 'cong-ty' || pham === 'den-han' ? null : (fallback?.donViId ?? null);
  const ready = Boolean(scopes.data) && !showDue;
  const tree = useLoad(
    () => (ready ? api.get<StoreFolder[]>(`/kho-ho-so/thu-muc?${scopeQuery(activePham, activeUnit)}`) : Promise.resolve([] as StoreFolder[])),
    [ready, activePham, activeUnit],
  );
  const listing = useLoad(
    () => (ready && folderId && !documentId ? api.get<StoreFolderContent>(`/kho-ho-so/thu-muc/${folderId}`) : Promise.resolve(null)),
    [ready, folderId, documentId],
  );
  const folders = tree.data ?? [];
  const current = folders.find((folder) => folder.id === folderId) ?? listing.data?.thuMuc ?? null;
  const readOnly = current ? current.chiDoc || current.loai === 'TU_GOM' : false;
  const ancestors = storeAncestors(folders, folderId);
  const kids = storeChildren(folders, folderId);
  const reload = () => {
    tree.reload();
    listing.reload();
  };
  const backPath = storePath(activePham, activeUnit, folderId);
  const scopeName = activePham === 'don-vi' ? (scopes.data?.donVi.find((unit) => unit.id === activeUnit)?.ten ?? 'Đơn vị') : 'Công ty';

  const crumbs: { label: string; href?: string }[] = [
    { label: 'Kho hồ sơ', href: ancestors.length || documentId ? href(storePath(activePham, activeUnit)) : undefined },
    ...(showDue ? [{ label: 'Đến hạn lưu trữ' }] : [{ label: scopeName, href: ancestors.length || documentId ? href(storePath(activePham, activeUnit)) : undefined }]),
  ];
  ancestors.forEach((folder, index) => {
    const last = index === ancestors.length - 1 && !documentId;
    crumbs.push({ label: folder.ten, href: last ? undefined : href(storePath(activePham, activeUnit, folder.id)) });
  });

  const scopeSelect = scopes.data ? (
    <SelectInput
      label="Phạm vi"
      value={scopeValue(activePham, activeUnit)}
      onChange={(event) => {
        window.location.hash = href(scopeTarget(event.target.value));
      }}
    >
      {scopes.data.congTy && <option value="cong-ty">Công ty</option>}
      {scopes.data.donVi.map((unit) => <option key={unit.id} value={`don-vi:${unit.id}`}>Đơn vị: {unit.ten}</option>)}
      {scopes.data.duAn.map((project) => <option key={project.id} value={`du-an:${project.id}`}>Dự án: {project.ma} — {project.ten}</option>)}
    </SelectInput>
  ) : null;

  const tabs = [
    { id: 'kho', label: 'Tài liệu', href: href(storePath(activePham, activeUnit)) },
    ...(canManage ? [{ id: 'den-han', label: 'Đến hạn lưu trữ', href: href(DUE_PATH) }] : []),
    // VC-3b: phiếu chuyển giao tài liệu cho bên ngoài (người lập, người có quyền chia sẻ ra ngoài; máy chủ lọc).
    // AI-1b (docs/75): văn bản kỹ thuật và hỏi đáp tiêu chuẩn — mọi người xem được kho (máy chủ lọc văn bản theo quyền xem tài liệu).
    { id: 'van-ban', label: 'Văn bản kỹ thuật', href: href(STANDARDS_PATH) },
    ...(canShare || canManage ? [{ id: 'phieu', label: 'Phiếu chuyển giao', href: href(TRANSMITTAL_PATH) }] : []),
  ];

  let body;
  if (showDue) body = <DueView config={config.data} />;
  else if (scopes.loading && !scopes.data) body = <Skeleton />;
  else if (scopes.error) body = <Notice tone="loi">{scopes.error}</Notice>;
  else if (!scopes.data?.congTy && (scopes.data?.donVi.length ?? 0) === 0) {
    body = <EmptyState title="Bạn chưa được xem kho hồ sơ công ty hay đơn vị nào." hint="Hồ sơ dự án mở ở mục Hồ sơ dự án hoặc chọn một dự án ở ô Phạm vi." />;
  } else if (tree.loading && !tree.data) body = <Skeleton />;
  else if (tree.error) body = <Notice tone="loi">{tree.error}</Notice>;
  else {
    const list = listing.data;
    const rows = list ? filterDocuments(list.taiLieu, filter) : [];
    body = (
      <div className="ui-kho-ho-so">
        {!narrow && (
          <nav className="ui-kho-ho-so-cay" aria-label="Cây thư mục">
            <ul className="ui-cay-ho-so">
              {orderedStoreFolders(folders).map((folder) => (
                <li key={folder.id}>
                  <a href={href(storePath(activePham, activeUnit, folder.id))} aria-current={folder.id === folderId ? 'page' : undefined} style={levelStyle(folder.cap)}>
                    <FolderMark auto={folder.chiDoc} />
                    {folder.chiDoc && <span className="ui-an">Thư mục tự gom. </span>}
                    {folder.ten}
                  </a>
                </li>
              ))}
            </ul>
            {folders.length === 0 && <EmptyState title="Phạm vi này chưa có thư mục." hint="Người cấu hình kho bổ sung cây từ mẫu." />}
          </nav>
        )}
        <div>
          {narrow && (kids.length > 0 || !folderId) && (
            <ul className="ui-ds-gon" aria-label="Thư mục">
              {(folderId ? kids : storeChildren(folders, null)).map((folder) => (
                <li key={folder.id}>
                  <a href={href(storePath(activePham, activeUnit, folder.id))}><FolderMark auto={folder.chiDoc} />{folder.chiDoc ? `Tự gom: ${folder.ten}` : folder.ten}</a>
                </li>
              ))}
            </ul>
          )}
          {documentId ? (
            <DocStoreDetail documentId={documentId} backPath={backPath} config={config.data} />
          ) : !folderId ? (
            <EmptyState title="Chọn một thư mục để xem tài liệu." hint={narrow ? 'Chọn thư mục ở danh sách phía trên.' : 'Chọn thư mục ở cây bên trái.'} />
          ) : (
            <Status state={listing}>
              {(content) => content && (
                <>
                  {readOnly && <Notice passive tone="cho">Thư mục tự gom chỉ để xem, không tải tệp vào đây.</Notice>}
                  <FilterBar filter={filter} types={config.data?.loaiHoSo ?? []} onChange={setFilter} />
                  <DocumentTable rows={rows} config={config.data} linkOf={(row) => storePath(activePham, activeUnit, folderId, row.id)} />
                  {content.tuGom.length > 0 && (
                    <ul className="ui-ds-gon" aria-label="Mục tự gom">
                      {content.tuGom.map((item) => (
                        <li key={`${item.nguon}:${item.ten}`}>
                          <strong>{item.ten}</strong> <span className="ui-chu-phu">{item.nguon}</span>
                          {item.lienKet && <> · <a href={href(item.lienKet)}>Mở bản ghi</a></>}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Status>
          )}
        </div>
      </div>
    );
  }

  return (
    <section>
      <Breadcrumb items={crumbs} />
      <PageHeader
        title="Kho hồ sơ"
        actions={!showDue && !documentId && (
          <>
            {canEdit && current && !readOnly && <Button icon={<Upload size={18} />} onClick={() => setUploadOpen(true)}>Tải lên</Button>}
            {canEdit && ready && !(current && readOnly) && <Button variant="phu" onClick={() => setFolderOpen(true)}>Thư mục mới</Button>}
            {canManage && current && ready && <Button variant="phu" onClick={() => setRightsOpen(true)}>Quyền thư mục</Button>}
            {folderId && (
              <ActionButton variant="phu" action={() => downloadFile(`/kho-ho-so/thu-muc/${folderId}/goi`, 'kho-ho-so.zip')}>
                Tải gói
              </ActionButton>
            )}
          </>
        )}
      />
      {!showDue && scopeSelect}
      <Tabs label="Các phần của kho hồ sơ" active={showDue ? 'den-han' : 'kho'} items={tabs} />
      {body}
      {uploadOpen && current && <UploadDialog folder={current} config={config.data} onClose={() => setUploadOpen(false)} onDone={reload} />}
      {rightsOpen && current && <FolderRightsDialog folder={current} folders={folders} onClose={() => setRightsOpen(false)} onDone={reload} />}
      {folderOpen && <NewFolderDialog pham={activePham} donViId={activeUnit} parent={readOnly ? null : current} onClose={() => setFolderOpen(false)} onDone={reload} />}
    </section>
  );
}

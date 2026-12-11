// M27-2 (docs/58 mục F.6 số 1): Hồ sơ dự án — cây thư mục, danh sách tài liệu, tải lên, phiên bản, xem trước, tải gói.
// Điện thoại: đường dẫn phía trên và danh sách bên dưới, không vẽ cây. Thư mục tự gom chỉ xem.
// Quyền chỉ để ẩn nút; máy chủ vẫn từ chối. Không sửa docs/60 (Làn C).
// M8-11: tài khoản ngoài mở được trang này (nút "Hồ sơ dự án" ở trang dự án rút gọn).
import { Folder, FolderSync, Upload } from 'lucide-react';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { api, ApiError, downloadFile, getToken } from '../api';
import { EvidenceBanner, readEvidencePrefill, type EvidencePrefill } from '../chat/evidence-prefill';
import { ObjectChatActions } from '../chat/ObjectChatActions';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Button, Card, DataTable, DateInput, Dialog, EmptyState, Field, Notice, PageHeader, SelectInput, Skeleton, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  childFolders, DIRECTION_LABELS, documentDateText, documentPerson, documentVersionText, DOCUMENT_STATUS_LABELS, fileSizeText, folderAncestors, folderPath, isAutoFolder, latestPreview, orderedFolders, previewKind,
  type CollectedItem, type DossierDocument, type DossierFile, type DossierFolder, type DossierVersion,
} from '../dossier/project-dossier';
import { loadProjectHeader } from '../external/model';
import { formatDate } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { FileNameHint, renamedFile } from '../files/FileNameHint';

interface ProjectHead {
  code: string;
  name: string;
}

interface FolderContent {
  thuMuc: DossierFolder | null;
  taiLieu: DossierDocument[];
  tuGom: CollectedItem[];
}

const levelStyle = (cap: number) => ({ '--cap': cap }) as CSSProperties;

function FolderMark({ auto }: { auto: boolean }) {
  return <span aria-hidden="true">{auto ? <FolderSync size={16} /> : <Folder size={16} />}</span>;
}

function FilePreview({ file }: { file: DossierFile }) {
  const kind = previewKind(file.loaiTep, file.tenTep);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!kind) return;
    let cancelled = false;
    let created: string | null = null;
    const token = getToken();
    fetch(`/api/tep/${file.id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (response) => {
        if (!response.ok) throw new Error('Không xem trước được tệp.');
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [file.id, kind]);
  if (!kind) return <p className="ui-chu-phu">Tệp này không xem trước được. Dùng nút Tải.</p>;
  if (failed) return <Notice tone="loi">Không xem trước được tệp.</Notice>;
  if (!url) return <Skeleton quiet />;
  if (kind === 'anh') return <img className="ui-xem-truoc-anh" src={url} alt={`Xem trước ${file.tenTep}`} />;
  return <iframe className="ui-xem-truoc-pdf" title={`Xem trước ${file.tenTep}`} src={url} />;
}

interface ContractOption {
  id: string;
  number: string;
  title: string | null;
}

function appendText(form: FormData, key: string, value: string) {
  const text = value.trim();
  if (text) form.append(key, text);
}

function UploadDialog({ projectId, folderId, projectCode, prefill, external = false, onClose, onDone }: { projectId: string; folderId: string; projectCode?: string | null; prefill: EvidencePrefill | null; external?: boolean; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ ten: prefill?.tieuDe ?? '', soVanBan: '', ngayVanBan: '', noiBanHanh: '', chieu: '', nhan: '', moTa: prefill?.noiDung ?? '', ghiChu: '', hopDongId: '' });
  // M28-2d (docs/61 mục 4.4): gắn tài liệu với hợp đồng của dự án — mốc thời hạn lưu "kết thúc hợp đồng". Tài khoản ngoài không có ô này.
  const contracts = useLoad(
    () => (external ? Promise.resolve([] as ContractOption[]) : api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractOption[])),
    [projectId, external],
  );
  const [file, setFile] = useState<File | null>(null);
  // M28-2c (docs/61 mục 4.2): tệp trùng tài liệu đã có mà người tải xem được → hiện chỗ đã có, cho vẫn lưu thành tài liệu mới có lý do.
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [lyDoTrung, setLyDoTrung] = useState('');
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return (
    <Dialog
      open
      title="Tải tài liệu lên"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!file) throw new Error('Chưa chọn tệp.');
            if (!form.ten.trim()) throw new Error('Cần tên tài liệu.');
            if (duplicate && !lyDoTrung.trim()) throw new Error('Ghi lý do vẫn lưu tệp trùng thành tài liệu mới.');
            const body = new FormData();
            body.append('tep', file);
            body.append('thuMucId', folderId);
            body.append('ten', form.ten.trim());
            appendText(body, 'soVanBan', form.soVanBan);
            appendText(body, 'ngayVanBan', form.ngayVanBan);
            appendText(body, 'noiBanHanh', form.noiBanHanh);
            appendText(body, 'chieu', form.chieu);
            appendText(body, 'nhan', form.nhan);
            appendText(body, 'moTa', form.moTa);
            appendText(body, 'ghiChu', form.ghiChu);
            appendText(body, 'hopDongId', form.hopDongId);
            if (duplicate) {
              body.append('xuLyTrung', 'TAI_LIEU_MOI');
              body.append('lyDoTrung', lyDoTrung.trim());
            }
            try {
              return await api.upload(`/du-an/${projectId}/ho-so/tai-lieu`, body);
            } catch (error) {
              if (error instanceof ApiError && error.status === 409) {
                setDuplicate(error.message);
                throw new Error(`${error.message}. Đóng hộp này để mở tài liệu đã có, hoặc ghi lý do rồi bấm "Vẫn lưu thành tài liệu mới".`);
              }
              throw error;
            }
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          {duplicate ? 'Vẫn lưu thành tài liệu mới' : 'Tải lên'}
        </ActionButton>
      )}
    >
      <EvidenceBanner prefill={prefill} />
      <div className="ui-luoi-o">
        <Field label="Tệp" hint="Loại tệp và dung lượng tối đa theo cấu hình kho hồ sơ. Ảnh và PDF xem trước được.">
          <input
            type="file"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setDuplicate(null);
            }}
          />
        </Field>
        <FileNameHint tenTep={file?.name ?? null} values={projectCode ? { duAn: projectCode } : undefined} onRename={(name) => setFile((current) => (current ? renamedFile(current, name) : current))} />
        {duplicate && (
          <>
            <Notice tone="cho">{duplicate}</Notice>
            <TextArea label="Lý do vẫn lưu thành tài liệu mới" required value={lyDoTrung} onChange={(event) => setLyDoTrung(event.target.value)} />
          </>
        )}
        <TextInput label="Tên tài liệu" required value={form.ten} onChange={set('ten')} />
        <TextInput label="Số văn bản" value={form.soVanBan} onChange={set('soVanBan')} />
        <DateInput label="Ngày văn bản" value={form.ngayVanBan} onChange={set('ngayVanBan')} />
        <TextInput label="Nơi ban hành" value={form.noiBanHanh} onChange={set('noiBanHanh')} />
        <SelectInput label="Chiều" value={form.chieu} onChange={set('chieu')}>
          <option value="">Không ghi</option>
          {Object.entries(DIRECTION_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
        </SelectInput>
        <TextInput label="Nhãn" hint="Nhiều nhãn cách nhau bằng dấu phẩy." value={form.nhan} onChange={set('nhan')} />
        {!external && (contracts.data?.length ?? 0) > 0 && (
          <SelectInput label="Hợp đồng" hint="Tài liệu thuộc hợp đồng nào (tính thời hạn lưu theo ngày kết thúc hợp đồng)." value={form.hopDongId} onChange={set('hopDongId')}>
            <option value="">Không gắn hợp đồng</option>
            {contracts.data!.map((item) => <option key={item.id} value={item.id}>{item.number}{item.title ? ` — ${item.title}` : ''}</option>)}
          </SelectInput>
        )}
        <TextArea label="Mô tả" value={form.moTa} onChange={set('moTa')} />
        <TextArea label="Ghi chú phiên bản" value={form.ghiChu} onChange={set('ghiChu')} />
      </div>
    </Dialog>
  );
}

function NewFolderDialog({ projectId, parentId, parentName, onClose, onDone }: { projectId: string; parentId: string | null; parentName: string | null; onClose: () => void; onDone: () => void }) {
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
            return api.post(`/du-an/${projectId}/ho-so/thu-muc`, { ten: ten.trim(), chaId: parentId });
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
      <TextInput label="Tên thư mục" required value={ten} onChange={(event) => setTen(event.target.value)} hint={parentName ? `Tạo trong "${parentName}".` : 'Tạo ở gốc cây hồ sơ.'} />
    </Dialog>
  );
}

function VersionDialog({ projectId, documentId, projectCode, onClose, onDone }: { projectId: string; documentId: string; projectCode?: string | null; onClose: () => void; onDone: () => void }) {
  const [ghiChu, setGhiChu] = useState('');
  const [file, setFile] = useState<File | null>(null);
  return (
    <Dialog
      open
      title="Phiên bản mới"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!file) throw new Error('Chưa chọn tệp.');
            const body = new FormData();
            body.append('tep', file);
            appendText(body, 'ghiChu', ghiChu);
            return api.upload(`/du-an/${projectId}/ho-so/tai-lieu/${documentId}/phien-ban`, body);
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Thêm phiên bản
        </ActionButton>
      )}
    >
      <div className="ui-luoi-o">
        <Notice passive tone="tin">Bản cũ được giữ nguyên. Không sửa tệp đã tải.</Notice>
        <Field label="Tệp phiên bản mới" hint="Tối đa 50 MB.">
          <input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </Field>
        <FileNameHint tenTep={file?.name ?? null} values={projectCode ? { duAn: projectCode } : undefined} onRename={(name) => setFile((current) => (current ? renamedFile(current, name) : current))} />
        <TextArea label="Ghi chú thay đổi" value={ghiChu} onChange={(event) => setGhiChu(event.target.value)} />
      </div>
    </Dialog>
  );
}

function CancelDialog({ projectId, documentId, onClose, onDone }: { projectId: string; documentId: string; onClose: () => void; onDone: () => void }) {
  const [lyDo, setLyDo] = useState('');
  return (
    <Dialog
      open
      title="Hủy tài liệu"
      onClose={onClose}
      footer={(
        <ActionButton
          variant="nguy-hiem"
          action={async () => {
            if (!lyDo.trim()) throw new Error('Phải ghi lý do hủy.');
            return api.post(`/du-an/${projectId}/ho-so/tai-lieu/${documentId}/huy`, { lyDo: lyDo.trim() });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Hủy tài liệu
        </ActionButton>
      )}
    >
      <TextArea label="Lý do hủy" required value={lyDo} onChange={(event) => setLyDo(event.target.value)} hint="Tệp vẫn được giữ. Không xóa tài liệu." />
    </Dialog>
  );
}

function statusTone(status: string): 'dat' | 'cho' | 'nhap' {
  if (status === 'HIEN_HANH') return 'dat';
  if (status === 'THAY_THE') return 'cho';
  return 'nhap';
}

function DocumentTable({ projectId, rows, empty }: { projectId: string; rows: DossierDocument[]; empty: { title: string; hint: string } }) {
  const columns: Column<DossierDocument>[] = [
    {
      key: 'ten',
      header: 'Tên',
      wide: true,
      render: (row) => (
        <a href={href(folderPath(projectId, row.thuMucId, row.id))}>
          {row.ten}
          {row.trangThai !== 'HIEN_HANH' && <> <StatusBadge tone={statusTone(row.trangThai)}>{DOCUMENT_STATUS_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge></>}
        </a>
      ),
    },
    { key: 'so', header: 'Số văn bản', render: (row) => row.soVanBan || '—' },
    { key: 'phien', header: 'Phiên bản', numeric: true, render: (row) => documentVersionText(row) },
    { key: 'ngay', header: 'Ngày', render: (row) => documentDateText(row) },
    { key: 'nguoi', header: 'Người', render: (row) => documentPerson(row) },
    { key: 'nhan', header: 'Nhãn', render: (row) => (row.nhan.length ? row.nhan.join(', ') : '—') },
  ];
  return <DataTable caption="Tài liệu trong thư mục" columns={columns} rows={rows} rowKey={(row) => row.id} empty={empty} />;
}

function CollectedList({ items }: { items: CollectedItem[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (items.length === 0) return null;
  return (
    <Card title="Tệp tự gom">
      <Notice passive tone="tin">Thư mục tự gom chỉ để xem. Bấm tên bản ghi để mở chỗ tệp được đính kèm, không tải lại.</Notice>
      <ul className="ui-ds-gon">
        {items.map((item) => (
          <li key={`${item.thuMucId ?? ''}:${item.ten}:${item.tep[0]?.id ?? ''}`}>
            <strong>{item.ten}</strong>
            <span className="ui-chu-phu"> {item.nguon}</span>
            {item.lienKet && <> · <a href={href(item.lienKet)}>Mở bản ghi</a></>}
            <ul className="ui-ds-gon">
              {item.tep.map((file) => (
                <li key={file.id}>
                  <span className="ui-thanh">
                    <span>{file.tenTep} <span className="ui-chu-phu">({fileSizeText(file.kichThuoc)})</span></span>
                    <Button variant="chu" small onClick={() => void downloadFile(`/tep/${file.id}`, file.tenTep)}>Tải</Button>
                    {previewKind(file.loaiTep, file.tenTep) && (
                      <Button variant="chu" small onClick={() => setOpenId((current) => (current === file.id ? null : file.id))}>
                        {openId === file.id ? 'Đóng xem trước' : 'Xem trước'}
                      </Button>
                    )}
                  </span>
                  {openId === file.id && <FilePreview file={file} />}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function DocumentDetail({ projectId, documentId, projectCode, readOnly, onBack }: { projectId: string; documentId: string; projectCode?: string | null; readOnly: boolean; onBack: string }) {
  const detail = useLoad(() => api.get<DossierDocument>(`/du-an/${projectId}/ho-so/tai-lieu/${documentId}`), [projectId, documentId]);
  const canEdit = usePermission('HO_SO_DU_AN_SUA', projectId);
  const canManage = usePermission('HO_SO_DU_AN_QUAN_LY', projectId);
  const [versionOpen, setVersionOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <Status state={detail}>
      {(document) => {
        const current = document.phienBan.find((version) => version.id === picked && version.tep) ?? latestPreview(document);
        const alive = document.trangThai === 'HIEN_HANH';
        const columns: Column<DossierVersion>[] = [
          { key: 'so', header: 'Phiên bản', numeric: true, render: (row) => row.so },
          { key: 'ghi', header: 'Ghi chú', render: (row) => row.ghiChu || '—' },
          { key: 'tep', header: 'Tệp', wide: true, render: (row) => (row.tep ? `${row.tep.tenTep} (${fileSizeText(row.tep.kichThuoc)})` : '—') },
          { key: 'nguoi', header: 'Người', render: (row) => row.nguoi || '—' },
          { key: 'luc', header: 'Lúc', render: (row) => documentDateText({ ...document, ngayVanBan: null, phienBan: [row] }) },
          {
            key: 'tai',
            header: 'Tải',
            render: (row) => row.tep && (
              <span className="ui-thanh">
                <Button variant="chu" small onClick={() => void downloadFile(`/tep/${row.tep!.id}`, row.tep!.tenTep)}>Tải</Button>
                {previewKind(row.tep.loaiTep, row.tep.tenTep) && <Button variant="chu" small onClick={() => setPicked(row.id)}>Xem trước</Button>}
              </span>
            ),
          },
        ];
        return (
          <Card
            title={document.ten}
            actions={(
              <span className="ui-thanh">
                <a href={href(onBack)}>Về thư mục</a>
                {canEdit && alive && !readOnly && <Button variant="phu" onClick={() => setVersionOpen(true)}>Phiên bản mới</Button>}
                {canEdit && alive && (
                  <ActionButton variant="phu" confirm="Đánh dấu tài liệu này đã được thay thế? Tệp vẫn giữ." action={() => api.post(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/thay-the`)} onDone={detail.reload}>
                    Đánh dấu đã thay thế
                  </ActionButton>
                )}
                {canManage && document.trangThai !== 'HUY' && <Button variant="nguy-hiem" onClick={() => setCancelOpen(true)}>Hủy tài liệu</Button>}
                <ObjectChatActions loai={document.chieu === 'DEN' ? 'VAN_BAN_DEN' : 'TAI_LIEU_KHO'} ma={document.id} />
              </span>
            )}
          >
            <p>
              <StatusBadge tone={statusTone(document.trangThai)}>{DOCUMENT_STATUS_LABELS[document.trangThai] ?? document.trangThai}</StatusBadge>
            </p>
            <dl className="ui-thong-tin">
              <dt>Số văn bản</dt>
              <dd>{document.soVanBan || '—'}</dd>
              <dt>Ngày văn bản</dt>
              <dd>{document.ngayVanBan ? formatDate(document.ngayVanBan) : '—'}</dd>
              <dt>Nơi ban hành</dt>
              <dd>{document.noiBanHanh || '—'}</dd>
              <dt>Chiều</dt>
              <dd>{document.chieu ? (DIRECTION_LABELS[document.chieu] ?? document.chieu) : '—'}</dd>
              <dt>Nhãn</dt>
              <dd>{document.nhan.length ? document.nhan.join(', ') : '—'}</dd>
              <dt>Mô tả</dt>
              <dd>{document.moTa || '—'}</dd>
              {document.lyDoHuy && (
                <>
                  <dt>Lý do hủy</dt>
                  <dd>{document.lyDoHuy}</dd>
                </>
              )}
            </dl>
            <DataTable caption="Các phiên bản" columns={columns} rows={[...document.phienBan].sort((a, b) => b.so - a.so)} rowKey={(row) => row.id} empty={{ title: 'Chưa có phiên bản.' }} />
            {current?.tep && (
              <div className="ui-xem-truoc">
                <p className="ui-chu-phu">Xem trước phiên bản {current.so}: {current.tep.tenTep}</p>
                <FilePreview file={current.tep} />
              </div>
            )}
            {versionOpen && <VersionDialog projectId={projectId} documentId={document.id} projectCode={projectCode} onClose={() => setVersionOpen(false)} onDone={detail.reload} />}
            {cancelOpen && <CancelDialog projectId={projectId} documentId={document.id} onClose={() => setCancelOpen(false)} onDone={detail.reload} />}
          </Card>
        );
      }}
    </Status>
  );
}

// M8-11 (docs/58 mục G.3): `external` — tài khoản ngoài (bên giám sát, thầu phụ) xem hồ sơ dự án khi dự án bật cờ; tên dự án lấy từ
// danh sách dự án được mời (đường dẫn chi tiết dự án không mở cho họ). Nút tải lên, thư mục mới vẫn theo quyền như cũ.
export function ProjectDossierPage({ projectId, folderId, documentId, external = false }: { projectId: string; folderId: string | null; documentId: string | null; external?: boolean }) {
  const narrow = useNarrow();
  const project = useLoad((): Promise<ProjectHead> => loadProjectHeader(projectId, external), [projectId, external]);
  const tree = useLoad(() => api.get<DossierFolder[]>(`/du-an/${projectId}/ho-so/thu-muc`), [projectId]);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [evidencePrefill] = useState(() => readEvidencePrefill('TAI_LIEU_KHO', projectId));
  const [uploadOpen, setUploadOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const listing = useLoad((): Promise<FolderContent> => {
    if (query) {
      return api.get<{ taiLieu: DossierDocument[]; tuGom: CollectedItem[] }>(`/du-an/${projectId}/ho-so/tim?q=${encodeURIComponent(query)}`).then((found) => ({ thuMuc: null, taiLieu: found.taiLieu, tuGom: found.tuGom }));
    }
    if (!folderId) return Promise.resolve({ thuMuc: null, taiLieu: [], tuGom: [] });
    return api.get<FolderContent>(`/du-an/${projectId}/ho-so/thu-muc/${folderId}`);
  }, [projectId, folderId, query]);
  const canEdit = usePermission('HO_SO_DU_AN_SUA', projectId);
  const canManage = usePermission('HO_SO_DU_AN_QUAN_LY', projectId);
  const folders = tree.data ?? [];
  const current = folders.find((folder) => folder.id === folderId) ?? listing.data?.thuMuc ?? null;
  const readOnly = current ? isAutoFolder(current) : false;
  const ancestors = folderAncestors(folders, folderId ?? current?.id ?? null);
  const kids = childFolders(folders, folderId);
  const showList = !documentId || Boolean(query);
  const reload = () => {
    tree.reload();
    listing.reload();
  };

  const crumbs: { label: string; href?: string }[] = [
    { label: 'Dự án', href: href('du-an') },
    { label: project.data?.code ?? 'Dự án này', href: href(`du-an/${projectId}`) },
    { label: 'Hồ sơ dự án', href: ancestors.length || documentId ? href(folderPath(projectId)) : undefined },
  ];
  ancestors.forEach((folder, index) => {
    const last = index === ancestors.length - 1 && !documentId;
    crumbs.push({ label: folder.ten, href: last ? undefined : href(folderPath(projectId, folder.id)) });
  });

  let body: ReactNode;
  if (tree.loading && !tree.data) body = <Skeleton />;
  else if (tree.error) body = <Notice tone="loi">{tree.error}</Notice>;
  else {
    body = (
      <div className="ui-kho-ho-so">
        {!narrow && (
          <nav className="ui-kho-ho-so-cay" aria-label="Cây thư mục">
            <ul className="ui-cay-ho-so">
              {orderedFolders(folders).map((folder) => {
                const auto = isAutoFolder(folder);
                return (
                  <li key={folder.id}>
                    <a href={href(folderPath(projectId, folder.id))} aria-current={folder.id === folderId ? 'page' : undefined} style={levelStyle(folder.cap)}>
                      <FolderMark auto={auto} />
                      {auto && <span className="ui-an">Thư mục tự gom. </span>}
                      {folder.ten}
                    </a>
                  </li>
                );
              })}
            </ul>
            {folders.length === 0 && <EmptyState title="Dự án chưa có thư mục hồ sơ." hint="Người quản lý hồ sơ bấm Bổ sung từ mẫu." />}
          </nav>
        )}
        <div>
          {narrow && (kids.length > 0 || !folderId) && (
            <Card title={folderId ? 'Thư mục con' : 'Thư mục'}>
              {kids.length === 0 ? (
                <EmptyState title="Chưa có thư mục." hint="Bấm Thư mục mới nếu bạn được phép tạo." />
              ) : (
                <ul className="ui-ds-gon">
                  {kids.map((folder) => {
                    const auto = isAutoFolder(folder);
                    return (
                      <li key={folder.id}>
                        <a href={href(folderPath(projectId, folder.id))}>
                          <FolderMark auto={auto} />
                          {auto ? `Tự gom: ${folder.ten}` : folder.ten}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          )}
          {documentId && !query ? (
            <DocumentDetail projectId={projectId} documentId={documentId} projectCode={project.data?.code ?? null} readOnly={readOnly} onBack={folderPath(projectId, folderId ?? current?.id)} />
          ) : (
            <Status state={listing}>
              {(list) => (
                <>
                  {query && <Notice passive tone="tin">Đang hiện kết quả tìm “{query}”.</Notice>}
                  {readOnly && !query && <Notice passive tone="cho">Thư mục tự gom chỉ để xem, không tải tệp vào đây.</Notice>}
                  {!folderId && !query && <EmptyState title="Chọn một thư mục để xem tài liệu." hint={narrow ? 'Chọn thư mục ở danh sách phía trên.' : 'Chọn thư mục ở cây bên trái.'} />}
                  {(folderId || query) && (
                    <DocumentTable
                      projectId={projectId}
                      rows={list.taiLieu}
                      empty={query
                        ? { title: 'Không có tài liệu khớp.', hint: 'Thử tên, nhãn hoặc số văn bản khác.' }
                        : readOnly
                          ? { title: 'Không có tài liệu tải lên.', hint: 'Thư mục tự gom chỉ hiện tệp được gắn từ chỗ khác.' }
                          : { title: 'Chưa có tài liệu.', hint: 'Bấm Tải lên để thêm tệp vào thư mục thường.' }}
                    />
                  )}
                  <CollectedList items={list.tuGom} />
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
        title={project.data ? `Hồ sơ dự án — ${project.data.name}` : 'Hồ sơ dự án'}
        actions={(
          <>
            {canEdit && folderId && !readOnly && showList && <Button icon={<Upload size={18} />} onClick={() => setUploadOpen(true)}>Tải lên</Button>}
            {canEdit && !readOnly && showList && <Button variant="phu" onClick={() => setFolderOpen(true)}>Thư mục mới</Button>}
            {folderId && (
              <ActionButton variant="phu" action={() => downloadFile(`/du-an/${projectId}/ho-so/thu-muc/${folderId}/goi`, 'ho-so.zip')}>
                Tải gói
              </ActionButton>
            )}
            {canManage && (
              <ActionButton variant="phu" confirm="Chỉ thêm thư mục còn thiếu theo mẫu. Thư mục đã có không đổi." action={() => api.post(`/du-an/${projectId}/ho-so/bo-sung-tu-mau`, {})} onDone={reload}>
                Bổ sung từ mẫu
              </ActionButton>
            )}
          </>
        )}
      />
      <form
        className="ui-thanh ui-thanh-khung"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(draft.trim());
        }}
      >
        <TextInput label="Tìm tài liệu" value={draft} onChange={(event) => setDraft(event.target.value)} hint="Theo tên, nhãn hoặc số văn bản." />
        <Button type="submit">Tìm</Button>
        {query && (
          <Button
            variant="phu"
            onClick={() => {
              setDraft('');
              setQuery('');
            }}
          >
            Bỏ tìm
          </Button>
        )}
      </form>
      {body}
      {evidencePrefill ? <EvidenceBanner prefill={evidencePrefill} /> : null}
      {uploadOpen && folderId && <UploadDialog projectId={projectId} folderId={folderId} projectCode={project.data?.code ?? null} prefill={evidencePrefill} external={external} onClose={() => setUploadOpen(false)} onDone={reload} />}
      {folderOpen && (
        <NewFolderDialog
          projectId={projectId}
          parentId={readOnly ? null : folderId}
          parentName={readOnly ? null : current?.ten ?? null}
          onClose={() => setFolderOpen(false)}
          onDone={reload}
        />
      )}
    </section>
  );
}

// M28-10 (docs/61 mục 4.5, 6 số 2): tải bản quét / dự thảo của văn thư vào kho hồ sơ (tệp nằm ở kho, mục sổ trỏ tới).
// - Sổ công ty, đơn vị: thư mục kho công ty, đơn vị (`/kho-ho-so/tai-lieu`); sổ dự án: thư mục hồ sơ dự án M27 (`/du-an/:id/ho-so/tai-lieu`).
//   Thư mục tự gom (Văn bản đến, Văn bản đi…) chỉ để xem nên không có trong danh sách chọn.
// - Chụp nhiều trang trên điện thoại: mỗi lần bấm "Chụp trang" thêm một ảnh; khi tải lên, các ảnh ghép thành một tệp PDF ngay trên máy.
// - Tệp trùng tài liệu người tải xem được (409): hiện chỗ đã có; muốn vẫn lưu thành tài liệu mới thì ghi lý do (quy tắc M28-2).
import { useState } from 'react';
import { api, ApiError } from '../api';
import { errorText, useLoad } from '../components/common';
import { Button, Notice, SelectInput, TextInput } from '../components/ui';
import { imagesToPdf, jpegSize, type BookView } from './model';
import { FileNameHint, renamedFile } from '../files/FileNameHint';
import { namingNoticeText, type FileNameCheck } from '../../../server/src/completion/file-naming';

interface FolderOption {
  id: string;
  ten: string;
  chiDoc: boolean;
}

const FOLDER_KEY = 'van-thu-thu-muc';

function rememberedFolder(scopeKey: string): string {
  try {
    return window.localStorage.getItem(`${FOLDER_KEY}:${scopeKey}`) ?? '';
  } catch {
    return '';
  }
}

function rememberFolder(scopeKey: string, folderId: string): void {
  try {
    window.localStorage.setItem(`${FOLDER_KEY}:${scopeKey}`, folderId);
  } catch {
    // Trình duyệt chặn lưu cục bộ: lần sau chọn lại thư mục.
  }
}

/** Đường dẫn cây thư mục và tải lên theo phạm vi của sổ. */
export function storePaths(book: Pick<BookView, 'phamVi' | 'duAnId' | 'donViId'>): { tree: string; upload: string; key: string } {
  if (book.phamVi === 'DU_AN' && book.duAnId) return { tree: `/du-an/${book.duAnId}/ho-so/thu-muc`, upload: `/du-an/${book.duAnId}/ho-so/tai-lieu`, key: `DU_AN:${book.duAnId}` };
  if (book.phamVi === 'DON_VI' && book.donViId) return { tree: `/kho-ho-so/thu-muc?phamVi=DON_VI&donViId=${book.donViId}`, upload: '/kho-ho-so/tai-lieu', key: `DON_VI:${book.donViId}` };
  return { tree: '/kho-ho-so/thu-muc?phamVi=CONG_TY', upload: '/kho-ho-so/tai-lieu', key: 'CONG_TY' };
}

/** Ảnh chụp → byte JPEG kèm kích thước. Ảnh không phải JPEG thì vẽ lại thành JPEG (trình duyệt). */
async function jpegOf(file: File): Promise<{ bytes: Uint8Array; width: number; height: number; components: number }> {
  let bytes = new Uint8Array(await file.arrayBuffer());
  let size = jpegSize(bytes);
  if (!size) {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error(`Không đọc được ảnh "${file.name}".`);
    bytes = new Uint8Array(await blob.arrayBuffer());
    size = jpegSize(bytes);
  }
  if (!size) throw new Error(`Không đọc được ảnh "${file.name}".`);
  return { bytes, ...size };
}

/** Một tệp chọn sẵn, hoặc các trang chụp ghép thành một PDF. */
export async function fileToSend(picked: File | null, pages: readonly File[], baseName: string): Promise<File> {
  if (picked) return picked;
  if (!pages.length) throw new Error('Chưa chọn tệp hoặc chụp trang nào.');
  const images = [];
  for (const page of pages) images.push(await jpegOf(page));
  const pdf = imagesToPdf(images);
  const copy = new Uint8Array(pdf.length);
  copy.set(pdf);
  return new File([copy.buffer], `${baseName}.pdf`, { type: 'application/pdf' });
}

export function StoreUpload({
  book,
  direction,
  defaultName,
  submitLabel,
  onUploaded,
}: {
  book: BookView;
  direction: 'DEN' | 'DI' | 'NOI_BO';
  defaultName: string;
  submitLabel: string;
  onUploaded: (documentId: string, name: string) => void;
}) {
  const paths = storePaths(book);
  const folders = useLoad(() => api.get<FolderOption[]>(paths.tree).then((rows) => rows.filter((row) => !row.chiDoc)), [paths.tree]);
  const [folderId, setFolderId] = useState(() => rememberedFolder(paths.key));
  const [name, setName] = useState(defaultName);
  const [picked, setPicked] = useState<File | null>(null);
  const [pages, setPages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [namingNote, setNamingNote] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const options = folders.data ?? [];
  const chosen = options.some((row) => row.id === folderId) ? folderId : (options[0]?.id ?? '');

  const send = async (force: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (!chosen) throw new Error('Chọn thư mục lưu trong kho hồ sơ.');
      const title = name.trim() || defaultName;
      const file = await fileToSend(picked, pages, title);
      const form = new FormData();
      form.append('tep', file);
      form.append('thuMucId', chosen);
      form.append('ten', title);
      form.append('chieu', direction);
      if (force) {
        form.append('xuLyTrung', 'TAI_LIEU_MOI');
        form.append('lyDoTrung', reason.trim());
      }
      const created = await api.upload<{ id: string; quyUocTen?: FileNameCheck | null }>(paths.upload, form);
      rememberFolder(paths.key, chosen);
      setDuplicate(null);
      setNamingNote(namingNoticeText(created.quyUocTen));
      onUploaded(created.id, title);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDuplicate(e.message);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-dong-lap">
      <div className="ui-luoi-o">
        <SelectInput label="Lưu vào thư mục" value={chosen} onChange={(e) => setFolderId(e.target.value)} required>
          {options.length === 0 && <option value="">(Không có thư mục được tải lên)</option>}
          {options.map((row) => (
            <option key={row.id} value={row.id}>{row.ten}</option>
          ))}
        </SelectInput>
        <TextInput label="Tên tài liệu" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="ui-thanh">
        <label className="ui-o">
          <span className="ui-o-nhan">Chọn tệp (PDF, ảnh, Word)</span>
          <input
            type="file"
            aria-label="Chọn tệp"
            accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx"
            onChange={(e) => {
              setPicked(e.target.files?.[0] ?? null);
              setPages([]);
            }}
          />
        </label>
        <label className="ui-o">
          <span className="ui-o-nhan">Chụp trang (điện thoại)</span>
          <input
            type="file"
            aria-label="Chụp trang"
            accept="image/*"
            capture="environment"
            multiple
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) {
                setPages((list) => [...list, ...files]);
                setPicked(null);
              }
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {pages.length > 0 && (
        <p className="ui-chu-phu">
          Đã chụp {pages.length} trang — sẽ ghép thành một tệp PDF.{' '}
          <Button variant="chu" small onClick={() => setPages([])}>Chụp lại</Button>
        </p>
      )}
      {picked && <p className="ui-chu-phu">Tệp: {picked.name}</p>}
      <FileNameHint
        tenTep={picked?.name ?? (pages.length > 0 ? `${(name.trim() || defaultName)}.pdf` : null)}
        onRename={picked ? (next) => setPicked(renamedFile(picked, next)) : undefined}
      />
      {namingNote && <Notice passive tone="cho">{namingNote}</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      {duplicate && (
        <Notice tone="cho" title="Tệp trùng">
          {duplicate}
          <div className="ui-thanh">
            <TextInput label="Lý do vẫn lưu thành tài liệu mới" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button variant="phu" disabled={busy || !reason.trim()} onClick={() => void send(true)}>Vẫn lưu tài liệu mới</Button>
          </div>
        </Notice>
      )}
      <div className="ui-thanh">
        <Button disabled={busy || (!picked && pages.length === 0)} onClick={() => void send(false)}>{busy ? 'Đang tải lên…' : submitLabel}</Button>
      </div>
    </div>
  );
}

// M28-9 (docs/61 mục 6 số 1): chi tiết một tài liệu của kho hồ sơ công ty, đơn vị — xem trực tuyến có thanh trang, thông tin sửa được
// trước ban hành, bản nháp đọc từ bản quét (chấp nhận hoặc sửa từng trường, TC-PL-015), phiên bản, người được chỉ định, chia sẻ ngoài,
// lịch sử, Ban hành, Thay thế, Giữ hồ sơ. Quyền chỉ để ẩn nút; máy chủ vẫn từ chối (docs/61 mục 4.9, 5).
// PL-16 (CHUA-DOI-CHIEU): ban hành trong phần mềm khác với văn bản đã ký số. PL-73 (CHUA-DOI-CHIEU): thời hạn lưu theo cấu hình.
import { lazy, Suspense, useEffect, useState } from 'react';
import { api, downloadFile, getToken } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Card, CheckInput, Collapsible, DataTable, DateInput, Dialog, Notice, SelectInput, Skeleton, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  canShareOut, confidenceTone, confidencePercent, endOfDayVn, vnDatePlus, confidentialityTone, CONFIDENTIALITY_LABELS, DISPOSAL_LABELS, DRAFT_FIELD_LABELS, DRAFT_TO_DOCUMENT_FIELD, fileSizeLabel, issueStateText,
  previewKindOf, previewVersion, STATUS_LABELS, storeDateText, storeLifecycleActions, textStatusLabel,
  type DraftOutput, type PickablePerson, type StoreConfig, type StoreDocument, type StoreFolderContent, type StoreVersion,
} from '../docstore/model';
import { formatDate } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { TrailLink } from '../audit/TrailLink';
import { href } from '../router';
import { CDE_STATE_TONE } from '../dossier/model';
import { ReasonAction } from './FieldworkPage';
import { FileNameHint, renamedFile } from '../files/FileNameHint';
import { DocumentTransmittals } from './TransmittalPage';
import { transmittalStoreKey } from '../docstore/transmittal-model';

const BASE = '/kho-ho-so/tai-lieu';
/** VC-6: bộ xem DXF chỉ tải khi mở xem tệp DXF (thư viện dxf-parser không vào gói chính). */
const DxfViewer = lazy(() => import('../docstore/DxfViewer'));

/** M28-13b: phát ghi âm, video; mở từ tìm theo nghĩa thì nhảy tới đúng giây khi tệp đã tải xong phần đầu. */
export function MediaPlayer({ kind, url, fileName, startSecond }: { kind: 'am-thanh' | 'video'; url: string; fileName: string; startSecond: number | null }) {
  const seek = (element: HTMLMediaElement) => {
    if (startSecond !== null && startSecond > 0) element.currentTime = startSecond;
  };
  const src = startSecond ? `${url}#t=${startSecond}` : url;
  return (
    <div>
      {startSecond !== null && <p className="ui-chu-phu" role="status">Phát từ giây {startSecond} (chỗ khớp với câu tìm).</p>}
      {kind === 'am-thanh'
        ? <audio className="ui-xem-truoc-am-thanh" controls preload="metadata" src={src} aria-label={`Nghe ${fileName}`} onLoadedMetadata={(e) => seek(e.currentTarget)} />
        : <video className="ui-xem-truoc-video" controls preload="metadata" src={src} aria-label={`Xem ${fileName}`} onLoadedMetadata={(e) => seek(e.currentTarget)} />}
    </div>
  );
}

function PreviewFrame({ documentId, version, initialPage = 1, startSecond = null }: { documentId: string; version: StoreVersion; initialPage?: number; startSecond?: number | null }) {
  const file = version.tep;
  const kind = file ? previewKindOf(file.loaiTep, file.tenTep) : null;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // M28-12: "Mở đúng trang" từ Tìm hồ sơ đặt sẵn trang chứa đoạn khớp.
  const [page, setPage] = useState(initialPage);
  useEffect(() => {
    if (!file || !kind) return;
    let cancelled = false;
    let created: string | null = null;
    setUrl(null);
    setFailed(null);
    const token = getToken();
    fetch(`/api${BASE}/${documentId}/phien-ban/${version.id}/tep?xem=1`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async (response) => {
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { message?: string } | null;
          throw new Error(body?.message ?? 'Không xem trực tuyến được tệp này.');
        }
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailed(error instanceof Error ? error.message : 'Không xem trực tuyến được tệp này.');
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [documentId, version.id, file, kind]);
  if (file && !kind && /\.dwg$/i.test(file.tenTep)) {
    // VC-6: DWG là định dạng đóng, chỉ tải về.
    return <p className="ui-chu-phu">Tệp DWG chỉ tải về, chưa xem trực tuyến được. Muốn xem trên trình duyệt, xuất bản vẽ ra DXF hoặc PDF rồi tải lên làm phiên bản mới.</p>;
  }
  if (!file || !kind) return <p className="ui-chu-phu">Tệp này không xem trực tuyến được. Dùng nút Tải.</p>;
  if (failed) return <Notice tone="loi">{failed}</Notice>;
  if (!url) return <Skeleton quiet />;
  if (kind === 'anh') return <img className="ui-xem-truoc-anh" src={url} alt={`Xem trước ${file.tenTep}`} />;
  if (kind === 'am-thanh' || kind === 'video') return <MediaPlayer kind={kind} url={url} fileName={file.tenTep} startSecond={startSecond} />;
  if (kind === 'dxf') {
    return (
      <Suspense fallback={<Skeleton quiet />}>
        <DxfViewer url={url} fileName={file.tenTep} />
      </Suspense>
    );
  }
  return (
    <div>
      <div className="ui-thanh" role="group" aria-label="Thanh trang">
        <Button variant="phu" small disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Trang trước</Button>
        <span>Trang {page}</span>
        <Button variant="phu" small onClick={() => setPage((current) => current + 1)}>Trang sau</Button>
      </div>
      <iframe className="ui-xem-truoc-pdf" title={`Xem trước ${file.tenTep}`} src={`${url}#page=${page}`} />
    </div>
  );
}

interface EditForm {
  ten: string; loai: string; doMat: string; soVanBan: string; ngayVanBan: string; noiBanHanh: string; trichYeu: string; nguoiKy: string; moTa: string; nhan: string;
}

function formOf(document: StoreDocument): EditForm {
  return {
    ten: document.ten, loai: document.loai ?? '', doMat: document.doMat, soVanBan: document.soVanBan ?? '', ngayVanBan: document.ngayVanBan?.slice(0, 10) ?? '',
    noiBanHanh: document.noiBanHanh ?? '', trichYeu: document.trichYeu ?? '', nguoiKy: document.nguoiKy ?? '', moTa: document.moTa ?? '', nhan: document.nhan.join(', '),
  };
}

function EditDialog({ document, config, issued, onClose, onDone }: { document: StoreDocument; config: StoreConfig | null; issued: boolean; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState(formOf(document));
  const [lyDo, setLyDo] = useState('');
  const set = (key: keyof EditForm) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const blank = (text: string) => (text.trim() ? text.trim() : null);
  return (
    <Dialog
      open
      title={issued ? 'Sửa thông tin sau ban hành' : 'Sửa thông tin tài liệu'}
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!form.ten.trim()) throw new Error('Cần tên tài liệu.');
            const body: Record<string, unknown> = {
              ten: form.ten.trim(), loai: form.loai || null, moTa: blank(form.moTa), trichYeu: blank(form.trichYeu), nguoiKy: blank(form.nguoiKy),
              soVanBan: blank(form.soVanBan), ngayVanBan: form.ngayVanBan || null, noiBanHanh: blank(form.noiBanHanh),
            };
            if (issued) {
              if (!lyDo.trim()) throw new Error('Phải ghi lý do sửa sau ban hành.');
              return api.post(`${BASE}/${document.id}/sua-sau-ban-hanh`, { ...body, lyDo: lyDo.trim() });
            }
            return api.patch(`${BASE}/${document.id}`, { ...body, doMat: form.doMat, nhan: form.nhan.split(',').map((item) => item.trim()).filter(Boolean) });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Lưu
        </ActionButton>
      )}
    >
      <div className="ui-luoi-o">
        {issued && (
          <>
            <Notice passive tone="cho">Tài liệu đã ban hành. Chỉ người quản lý kho sửa được mô tả; tệp không đổi, giá trị cũ và mới được ghi vào lịch sử.</Notice>
            <TextArea label="Lý do sửa" required value={lyDo} onChange={(event) => setLyDo(event.target.value)} />
          </>
        )}
        <TextInput label="Tên tài liệu" required value={form.ten} onChange={set('ten')} />
        <SelectInput label="Loại hồ sơ" value={form.loai} onChange={set('loai')}>
          <option value="">Chưa chọn loại</option>
          {(config?.loaiHoSo ?? []).map((type) => <option key={type.ma} value={type.ma}>{type.ten}</option>)}
        </SelectInput>
        {!issued && (
          <SelectInput label="Độ mật (nội bộ)" value={form.doMat} onChange={set('doMat')}>
            {Object.entries(CONFIDENTIALITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
          </SelectInput>
        )}
        <TextInput label="Số văn bản" value={form.soVanBan} onChange={set('soVanBan')} />
        <DateInput label="Ngày văn bản" value={form.ngayVanBan} onChange={set('ngayVanBan')} />
        <TextInput label="Nơi ban hành" value={form.noiBanHanh} onChange={set('noiBanHanh')} />
        <TextInput label="Người ký" value={form.nguoiKy} onChange={set('nguoiKy')} />
        <TextArea label="Trích yếu" value={form.trichYeu} onChange={set('trichYeu')} />
        {!issued && <TextInput label="Nhãn" hint="Nhiều nhãn cách nhau bằng dấu phẩy." value={form.nhan} onChange={set('nhan')} />}
        <TextArea label="Mô tả" value={form.moTa} onChange={set('moTa')} />
      </div>
    </Dialog>
  );
}

function VersionDialog({ documentId, onClose, onDone }: { documentId: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [ghiChu, setGhiChu] = useState('');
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
            if (ghiChu.trim()) body.append('ghiChu', ghiChu.trim());
            return api.upload(`${BASE}/${documentId}/phien-ban`, body);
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
        <label>
          Tệp phiên bản mới
          <input type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </label>
        <FileNameHint tenTep={file?.name ?? null} onRename={(name) => setFile((current) => (current ? renamedFile(current, name) : current))} />
        <TextArea label="Ghi chú thay đổi" value={ghiChu} onChange={(event) => setGhiChu(event.target.value)} />
      </div>
    </Dialog>
  );
}

function ReplaceDialog({ document, onClose, onDone }: { document: StoreDocument; onClose: () => void; onDone: () => void }) {
  const siblings = useLoad(() => api.get<StoreFolderContent>(`/kho-ho-so/thu-muc/${document.thuMucId}`), [document.thuMucId]);
  const [newerId, setNewerId] = useState('');
  const [lyDo, setLyDo] = useState('');
  const choices = (siblings.data?.taiLieu ?? []).filter((item) => item.id !== document.id && item.trangThai === 'HIEN_HANH');
  return (
    <Dialog
      open
      title="Đánh dấu đã được thay thế"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!newerId) throw new Error('Chọn tài liệu thay thế.');
            return api.post(`${BASE}/${document.id}/thay-the`, { taiLieuMoiId: newerId, lyDo: lyDo.trim() || undefined });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Đánh dấu đã thay thế
        </ActionButton>
      )}
    >
      <div className="ui-luoi-o">
        <Notice passive tone="tin">Tài liệu cũ vẫn xem được, có nhãn trỏ sang tài liệu mới. Tệp không bị xóa.</Notice>
        <SelectInput label="Tài liệu thay thế (cùng thư mục, đang hiện hành)" value={newerId} onChange={(event) => setNewerId(event.target.value)}>
          <option value="">Chọn tài liệu</option>
          {choices.map((item) => <option key={item.id} value={item.id}>{item.ten}</option>)}
        </SelectInput>
        <TextArea label="Lý do (không bắt buộc)" value={lyDo} onChange={(event) => setLyDo(event.target.value)} />
      </div>
    </Dialog>
  );
}

function HoldDialog({ document, onClose, onDone }: { document: StoreDocument; onClose: () => void; onDone: () => void }) {
  const [lyDo, setLyDo] = useState('');
  const hold = !document.giuHoSo;
  return (
    <Dialog
      open
      title={hold ? 'Giữ hồ sơ' : 'Gỡ giữ hồ sơ'}
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!lyDo.trim()) throw new Error('Phải ghi lý do.');
            return api.post(`${BASE}/${document.id}/giu-ho-so`, { giu: hold, lyDo: lyDo.trim() });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          {hold ? 'Giữ hồ sơ' : 'Gỡ giữ'}
        </ActionButton>
      )}
    >
      <TextArea label="Lý do" required value={lyDo} onChange={(event) => setLyDo(event.target.value)} hint={hold ? 'Hồ sơ đang giữ không đến hạn và không đề nghị hủy được.' : undefined} />
    </Dialog>
  );
}

interface DraftState {
  trangThaiChu: string;
  nhanDangChu: { sanSang: boolean; lyDo?: string };
  banNhap: { id: string; deXuat: DraftOutput; nguoiKiem: unknown; kiemLuc: string | null; goiRaNgoai: boolean } | null;
}

/** Khối "Thông tin đọc được từ bản quét": bản nháp, mỗi trường chấp nhận hoặc sửa. Không tự điền vào tài liệu (TC-PL-015). */
function ScanDraft({ document, canEdit, locked, onApplied }: { document: StoreDocument; canEdit: boolean; locked: boolean; onApplied: () => void }) {
  const state = useLoad(() => api.get<DraftState>(`${BASE}/${document.id}/chu`), [document.id, document.trangThaiChu]);
  // GD-22e: chỉ giữ phần người dùng đã sửa, gắn với mã bản nháp; chưa sửa thì hiện đúng giá trị đọc được. Không chép giá trị vào ô bằng
  // useEffect: hiệu ứng chạy sau khi ô đã hiện nên có thể đè mất chữ người dùng vừa gõ.
  const [edits, setEdits] = useState<{ draftId: string | null; values: Record<string, string>; accepted: Record<string, boolean> }>({ draftId: null, values: {}, accepted: {} });
  const draft = state.data?.banNhap ?? null;
  const draftId = draft?.id ?? null;
  const fields = Object.entries(draft?.deXuat.truong ?? {});
  const current = edits.draftId === draftId ? edits : { draftId, values: {}, accepted: {} };
  const accepted: Record<string, boolean> = current.accepted;
  const values: Record<string, string> = { ...Object.fromEntries(fields.map(([name, field]) => [name, field.giaTri])), ...current.values };
  const edit = (kind: 'values' | 'accepted', name: string, value: string | boolean) =>
    setEdits((before) => {
      const base = before.draftId === draftId ? before : { draftId, values: {}, accepted: {} };
      return { ...base, [kind]: { ...base[kind], [name]: value } };
    });
  const statusText = textStatusLabel(document.trangThaiChu);
  return (
    <Card title="Thông tin đọc được từ bản quét">
      <p>{statusText && <StatusBadge tone={document.trangThaiChu === 'XONG' ? 'dat' : document.trangThaiChu === 'LOI' ? 'loi' : 'cho'}>{statusText}</StatusBadge>}</p>
      <Status state={state}>
        {(info) => (
          <>
            {!info.nhanDangChu.sanSang && info.nhanDangChu.lyDo && <Notice passive tone="tin">{info.nhanDangChu.lyDo}</Notice>}
            {canEdit && (
              <ActionButton variant="phu" small action={() => api.post(`${BASE}/${document.id}/chu/chay-lai`)} onDone={state.reload}>Nhận dạng lại</ActionButton>
            )}
            {!draft && <p className="ui-chu-phu">Chưa có bản nháp thông tin đọc từ bản quét.</p>}
            {draft && (
              <>
                <Notice passive tone="cho">Đây chỉ là bản nháp để đối chiếu với bản gốc. Phần mềm không tự điền vào tài liệu; chỉ trường bạn chấp nhận mới được áp vào thông tin.</Notice>
                <ul className="ui-ds-gon">
                  {fields.map(([name, field]) => (
                    <li key={name}>
                      <TextInput
                        label={DRAFT_FIELD_LABELS[name] ?? name}
                        value={values[name] ?? ''}
                        disabled={!canEdit}
                        onChange={(event) => edit('values', name, event.target.value)}
                        hint={`Câu gốc: ${field.cauGoc}`}
                      />
                      <StatusBadge tone={confidenceTone(field.doTinCay)}>Tin cậy {confidencePercent(field.doTinCay)}</StatusBadge>
                      {canEdit && (
                        <label className="ui-chu-phu">
                          {' '}
                          <input type="checkbox" checked={Boolean(accepted[name])} onChange={(event) => edit('accepted', name, event.target.checked)} /> Chấp nhận
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
                {draft.deXuat.loaiDoan && <p className="ui-chu-phu">Loại hồ sơ đoán: {draft.deXuat.loaiDoan.giaTri} (tin cậy {confidencePercent(draft.deXuat.loaiDoan.doTinCay)}).</p>}
                {draft.kiemLuc && <p className="ui-chu-phu">Đã kiểm lúc {formatDate(draft.kiemLuc)}.</p>}
                {canEdit && (
                  <span className="ui-thanh">
                    <ActionButton
                      action={async () => {
                        const truong = Object.fromEntries(fields.map(([name]) => [name, { giaTri: (values[name] ?? '').trim() || null, chapNhan: Boolean(accepted[name]) }]));
                        await api.put(`${BASE}/${document.id}/chu/ban-nhap/${draft.id}/kiem`, { truong });
                        const patch: Record<string, string> = {};
                        for (const [name] of fields) {
                          const target = DRAFT_TO_DOCUMENT_FIELD[name];
                          const value = (values[name] ?? '').trim();
                          if (accepted[name] && target && value) patch[target] = value;
                        }
                        if (Object.keys(patch).length === 0) return null;
                        if (locked) throw new Error('Đã lưu kết quả kiểm, nhưng tài liệu đã ban hành và khóa nên chưa áp vào thông tin. Dùng "Sửa thông tin sau ban hành".');
                        return api.patch(`${BASE}/${document.id}`, patch);
                      }}
                      onDone={() => {
                        state.reload();
                        onApplied();
                      }}
                    >
                      Lưu kết quả kiểm và áp trường đã chấp nhận
                    </ActionButton>
                  </span>
                )}
              </>
            )}
          </>
        )}
      </Status>
    </Card>
  );
}

interface Grant { id: string; nguoiDung: string | null; quyen: string; lyDo: string; hetHan: string | null; conHieuLuc: boolean }
interface Share { id: string; nguoiDung: string | null; choTai: boolean; lyDo: string; hetHan: string; soLanMo: number; conHieuLuc: boolean }
interface HistoryRow { hanhDong: string; luc: string; nguoi: string | null }

/**
 * M28-9b: ô chọn người — gõ họ tên để lọc, máy chủ chỉ trả người trong phạm vi của tài liệu (tối đa 50 người).
 * `url` là đường dẫn danh sách (chỉ định: nội bộ; chia sẻ: tài khoản ngoài).
 */
export function PersonPicker({ url, value, onChange, label, emptyHint }: { url: string; value: string; onChange: (id: string) => void; label: string; /** Câu báo khi chưa gõ gì mà danh sách đã trống. */ emptyHint?: string }) {
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const people = useLoad(() => api.get<PickablePerson[]>(`${url}${q ? `&q=${encodeURIComponent(q)}` : ''}`), [url, q]);
  const rows = people.data ?? [];
  return (
    <>
      <TextInput label="Tìm theo họ tên" value={typed} onChange={(event) => setTyped(event.target.value)} hint="Chỉ hiện người trong phạm vi của tài liệu." />
      {people.error ? <Notice tone="loi">{people.error}</Notice> : (
        <SelectInput label={label} required value={value} onChange={(event) => onChange(event.target.value)} hint={people.loading ? 'Đang tải danh sách…' : rows.length === 0 ? (q && !emptyHint ? 'Không có ai phù hợp.' : q ? `Không có ai phù hợp. ${emptyHint}` : emptyHint ?? 'Không có ai phù hợp.') : undefined}>
          <option value="">— Chọn người —</option>
          {rows.map((person) => (
            <option key={person.id} value={person.id}>
              {person.hoTen}{person.vaiTro.length ? ` (${person.vaiTro.map((code) => ROLE_LABELS[code] ?? code).join(', ')})` : ''}
            </option>
          ))}
        </SelectInput>
      )}
    </>
  );
}

/** M28-9b (docs/61 mục 3.3, 4.10): chỉ định người trong công ty xem tài liệu — bắt buộc lý do, hạn tùy chọn; máy chủ ghi nhật ký thay đổi. */
export function GrantDialog({ documentId, onClose, onDone }: { documentId: string; onClose: () => void; onDone: () => void }) {
  const [nguoi, setNguoi] = useState('');
  const [quyen, setQuyen] = useState<'XEM' | 'XEM_TAI'>('XEM');
  const [lyDo, setLyDo] = useState('');
  const [han, setHan] = useState('');
  return (
    <Dialog
      open
      title="Chỉ định người xem"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!nguoi) throw new Error('Cần chọn người được chỉ định.');
            if (!lyDo.trim()) throw new Error('Phải ghi lý do chỉ định.');
            return api.post('/kho-ho-so/chi-dinh', { taiLieuId: documentId, nguoiDungId: nguoi, quyen, lyDo: lyDo.trim(), hetHan: han ? endOfDayVn(han) : undefined });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Chỉ định
        </ActionButton>
      )}
    >
      <PersonPicker url={`/kho-ho-so/nguoi-chon?taiLieuId=${documentId}`} value={nguoi} onChange={setNguoi} label="Người được chỉ định" />
      <SelectInput label="Quyền" value={quyen} onChange={(event) => setQuyen(event.target.value as 'XEM' | 'XEM_TAI')}>
        <option value="XEM">Chỉ xem</option>
        <option value="XEM_TAI">Xem và tải</option>
      </SelectInput>
      <DateInput label="Hết hạn" value={han} onChange={(event) => setHan(event.target.value)} hint="Để trống nếu không hạn. Hết ngày đã chọn thì thôi xem." />
      <TextArea label="Lý do" required value={lyDo} onChange={(event) => setLyDo(event.target.value)} />
    </Dialog>
  );
}

/** M28-9b (docs/61 mục 3.9): chia sẻ cho tài khoản ngoài — bắt buộc hạn (không quá số ngày cấu hình) và lý do; không có liên kết công khai. */
export function ShareDialog({ documentId, maxDays, canDownload, onClose, onDone }: { documentId: string; maxDays: number | null; canDownload: boolean; onClose: () => void; onDone: () => void }) {
  const [nguoi, setNguoi] = useState('');
  const [choTai, setChoTai] = useState(false);
  const [lyDo, setLyDo] = useState('');
  const [han, setHan] = useState(() => vnDatePlus(Math.min(7, maxDays ?? 7)));
  return (
    <Dialog
      open
      title="Chia sẻ ra ngoài"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            if (!nguoi) throw new Error('Cần chọn tài khoản ngoài nhận chia sẻ.');
            if (!han) throw new Error('Phải ghi hạn chia sẻ.');
            if (!lyDo.trim()) throw new Error('Phải ghi lý do chia sẻ.');
            return api.post('/kho-ho-so/chia-se', { taiLieuId: documentId, nguoiDungId: nguoi, choTai, hetHan: endOfDayVn(han), lyDo: lyDo.trim() });
          }}
          onDone={() => {
            onDone();
            onClose();
          }}
        >
          Chia sẻ
        </ActionButton>
      )}
    >
      <PersonPicker url={`/kho-ho-so/nguoi-nhan-chia-se?taiLieuId=${documentId}`} value={nguoi} onChange={setNguoi} label="Tài khoản ngoài" />
      <DateInput label="Hết hạn" required value={han} onChange={(event) => setHan(event.target.value)} hint={maxDays ? `Tối đa ${maxDays} ngày kể từ hôm nay.` : undefined} />
      {canDownload && <CheckInput checked={choTai} onChange={(event) => setChoTai(event.target.checked)}>Cho tải tệp (không chọn thì chỉ xem trực tuyến)</CheckInput>}
      <TextArea label="Lý do" required value={lyDo} onChange={(event) => setLyDo(event.target.value)} />
    </Dialog>
  );
}

function Grants({ document, canManage, canShare, maxShareDays }: { document: StoreDocument; canManage: boolean; canShare: boolean; maxShareDays: number | null }) {
  const documentId = document.id;
  const [open, setOpen] = useState<'chi-dinh' | 'chia-se' | null>(null);
  const shareable = canShareOut(document.doMat, canShare, canManage);
  const grants = useLoad(() => (canManage ? api.get<Grant[]>(`/kho-ho-so/chi-dinh?taiLieuId=${documentId}`) : Promise.resolve([] as Grant[])), [documentId, canManage]);
  const shares = useLoad(() => api.get<Share[]>(`/kho-ho-so/chia-se?taiLieuId=${documentId}`).catch(() => [] as Share[]), [documentId]);
  const grantColumns: Column<Grant>[] = [
    { key: 'nguoi', header: 'Người', render: (row) => row.nguoiDung ?? '—' },
    { key: 'quyen', header: 'Quyền', render: (row) => (row.quyen === 'XEM_TAI' ? 'Xem và tải' : 'Chỉ xem') },
    { key: 'ly', header: 'Lý do', wide: true, render: (row) => row.lyDo },
    { key: 'han', header: 'Hết hạn', render: (row) => (row.hetHan ? formatDate(row.hetHan) : 'Không hạn') },
    {
      key: 'tt',
      header: 'Trạng thái',
      render: (row) => (row.conHieuLuc ? (
        <ActionButton variant="chu" small confirm="Thu hồi chỉ định này?" action={() => api.post(`/kho-ho-so/chi-dinh/${row.id}/thu-hoi`, {})} onDone={grants.reload}>Thu hồi</ActionButton>
      ) : <StatusBadge tone="nhap">Hết hiệu lực</StatusBadge>),
    },
  ];
  const shareColumns: Column<Share>[] = [
    { key: 'nguoi', header: 'Tài khoản ngoài', render: (row) => row.nguoiDung ?? '—' },
    { key: 'tai', header: 'Tải', render: (row) => (row.choTai ? 'Được tải' : 'Chỉ xem') },
    { key: 'han', header: 'Hết hạn', render: (row) => formatDate(row.hetHan) },
    { key: 'mo', header: 'Số lần mở', numeric: true, render: (row) => row.soLanMo },
    {
      key: 'tt',
      header: 'Trạng thái',
      render: (row) => (row.conHieuLuc ? (
        <ActionButton variant="chu" small confirm="Thu hồi chia sẻ này?" action={() => api.post(`/kho-ho-so/chia-se/${row.id}/thu-hoi`, {})} onDone={shares.reload}>Thu hồi</ActionButton>
      ) : <StatusBadge tone="nhap">Hết hiệu lực</StatusBadge>),
    },
  ];
  return (
    <>
      {canManage && (
        <Card title="Người được chỉ định xem" actions={<Button variant="phu" small onClick={() => setOpen('chi-dinh')}>Chỉ định người xem</Button>}>
          <Status state={grants}>{(rows) => <DataTable caption="Người được chỉ định" columns={grantColumns} rows={rows} rowKey={(row) => row.id} empty={{ title: 'Chưa chỉ định ai.' }} />}</Status>
        </Card>
      )}
      <Card title="Chia sẻ cho tài khoản ngoài" actions={shareable ? <Button variant="phu" small onClick={() => setOpen('chia-se')}>Chia sẻ ra ngoài</Button> : undefined}>
        {document.doMat === 'MAT' && <Notice passive tone="cho">Tài liệu mật không chia sẻ ra ngoài được.</Notice>}
        <Status state={shares}>{(rows) => <DataTable caption="Chia sẻ ra ngoài" columns={shareColumns} rows={rows} rowKey={(row) => row.id} empty={{ title: 'Chưa chia sẻ ra ngoài.' }} />}</Status>
      </Card>
      {open === 'chi-dinh' && <GrantDialog documentId={documentId} onClose={() => setOpen(null)} onDone={grants.reload} />}
      {open === 'chia-se' && <ShareDialog documentId={documentId} maxDays={maxShareDays} canDownload={document.duocTai !== false} onClose={() => setOpen(null)} onDone={shares.reload} />}
    </>
  );
}

function History({ documentId }: { documentId: string }) {
  const rows = useLoad(() => api.get<HistoryRow[]>(`${BASE}/${documentId}/lich-su`), [documentId]);
  const columns: Column<HistoryRow>[] = [
    { key: 'luc', header: 'Lúc', render: (row) => formatDate(row.luc) },
    { key: 'viec', header: 'Việc đã làm', wide: true, render: (row) => row.hanhDong },
    { key: 'nguoi', header: 'Người', render: (row) => row.nguoi ?? '—' },
  ];
  return (
    <>
      <p><TrailLink loai="tai-lieu" id={documentId} /></p>
      <Status state={rows}>{(list) => <DataTable caption="Lịch sử tài liệu" columns={columns} rows={list} rowKey={(row) => `${row.luc}:${row.hanhDong}`} empty={{ title: 'Chưa có lịch sử.' }} />}</Status>
    </>
  );
}

/** VC-1f: Đang soạn → Chia sẻ để xem xét (ghi chú không bắt buộc). Máy chủ đòi tài liệu có tệp và đúng loại hồ sơ thiết kế. */
function ShareForReview({ documentId, onDone }: { documentId: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="ui-thanh">
      <TextInput label="Ghi chú khi chia sẻ để xem xét" value={note} onChange={(e) => setNote(e.target.value)} hint="Không bắt buộc. Sau khi chia sẻ, tài liệu khóa sửa cho tới khi ban hành hoặc rút về." />
      <ActionButton variant="phu" action={async () => api.post(`${BASE}/${documentId}/chia-se`, note.trim() ? { ghiChu: note.trim() } : {})} onDone={() => { setNote(''); onDone(); }}>
        Chia sẻ để xem xét
      </ActionButton>
    </div>
  );
}

export function DocStoreDetail({ documentId, backPath, config, initialPage, initialSecond }: { documentId: string; backPath: string; config: StoreConfig | null; initialPage?: number | null; initialSecond?: number | null }) {
  const detail = useLoad(() => api.get<StoreDocument>(`${BASE}/${documentId}`), [documentId]);
  const canEdit = usePermission('KHO_HO_SO_SUA', 'BAT_KY');
  const canIssue = usePermission('KHO_HO_SO_BAN_HANH', 'BAT_KY');
  const canManage = usePermission('KHO_HO_SO_QUAN_LY', 'BAT_KY');
  const canShare = usePermission('KHO_HO_SO_CHIA_SE', 'BAT_KY');
  const [dialog, setDialog] = useState<'sua' | 'phien-ban' | 'thay-the' | 'giu' | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [signNotice, setSignNotice] = useState<string | null>(null);
  const me = useLoad(() => api.get<{ id?: string }>('/toi'), []);
  return (
    <Status state={detail}>
      {(document) => {
        const type = config?.loaiHoSo.find((item) => item.ma === document.loai);
        const issued = Boolean(document.banHanhLuc);
        const alive = document.trangThai === 'HIEN_HANH';
        const locked = issued && Boolean(type?.khoaKhiBanHanh);
        const current = document.phienBan.find((version) => version.id === picked && version.tep) ?? previewVersion(document);
        // VC-1f (docs/74; PL-85 CHUA-DOI-CHIEU): vòng đời thông tin hồ sơ thiết kế — nhãn và cờ do máy chủ trả; đang Chia sẻ thì khóa sửa, thêm phiên bản.
        const life = document.vongDoi ?? null;
        const shared = life?.trangThai === 'CHIA_SE';
        const cdeActions = storeLifecycleActions(document, { id: me.data?.id ?? null, canEdit, canIssue });
        const versionColumns: Column<StoreVersion>[] = [
          { key: 'so', header: 'Phiên bản', numeric: true, render: (row) => row.so },
          { key: 'ghi', header: 'Ghi chú', render: (row) => row.ghiChu || '—' },
          { key: 'tep', header: 'Tệp', wide: true, render: (row) => (row.tep ? `${row.tep.tenTep} (${fileSizeLabel(row.tep.kichThuoc)})` : '—') },
          { key: 'nguoi', header: 'Người', render: (row) => row.nguoi ?? '—' },
          { key: 'luc', header: 'Lúc', render: (row) => formatDate(row.luc) },
          {
            key: 'tai',
            header: 'Thao tác',
            render: (row) => row.tep && (
              <span className="ui-thanh">
                {previewKindOf(row.tep.loaiTep, row.tep.tenTep) && <Button variant="chu" small onClick={() => setPicked(row.id)}>Xem</Button>}
                {document.duocTai !== false && <Button variant="chu" small onClick={() => void downloadFile(`${BASE}/${document.id}/phien-ban/${row.id}/tep`, row.tep!.tenTep)}>Tải</Button>}
              </span>
            ),
          },
        ];
        return (
          <>
            <Card
              title={document.ten}
              actions={(
                <span className="ui-thanh">
                  <a href={href(backPath)}>Về thư mục</a>
                  {canEdit && alive && !shared && (!issued || canManage) && <Button variant="phu" onClick={() => setDialog('sua')}>{issued ? 'Sửa sau ban hành' : 'Sửa thông tin'}</Button>}
                  {canEdit && alive && !issued && !shared && <Button variant="phu" onClick={() => setDialog('phien-ban')}>Phiên bản mới</Button>}
                  {canIssue && alive && !issued && (
                    <ActionButton confirm="Ban hành tài liệu này? Sau khi ban hành, loại có khóa sẽ không thêm phiên bản hay sửa mô tả được." action={() => api.post<{ ghiChuKySo?: string }>(`${BASE}/${document.id}/ban-hanh`)} onDone={(result) => {
                      setSignNotice((result as { ghiChuKySo?: string } | undefined)?.ghiChuKySo ?? config?.phapLy.nhacKySo ?? null);
                      detail.reload();
                    }}>
                      Ban hành
                    </ActionButton>
                  )}
                  {canIssue && alive && <Button variant="phu" onClick={() => setDialog('thay-the')}>Đánh dấu đã thay thế</Button>}
                  {canManage && document.trangThai !== 'HUY' && <Button variant="phu" onClick={() => setDialog('giu')}>{document.giuHoSo ? 'Gỡ giữ hồ sơ' : 'Giữ hồ sơ'}</Button>}
                </span>
              )}
            >
              <p className="ui-thanh">
                <StatusBadge tone={alive ? 'dat' : 'nhap'}>{STATUS_LABELS[document.trangThai] ?? document.trangThai}</StatusBadge>
                <StatusBadge tone={confidentialityTone(document.doMat)}>{CONFIDENTIALITY_LABELS[document.doMat] ?? document.doMat}</StatusBadge>
                <StatusBadge tone={issued ? 'dat' : 'cho'}>{issueStateText(document)}</StatusBadge>
                {document.giuHoSo && <StatusBadge tone="cho">Đang giữ hồ sơ</StatusBadge>}
                {life && <StatusBadge tone={CDE_STATE_TONE[life.trangThai] ?? 'nhap'}>Vòng đời: {life.nhan}</StatusBadge>}
                {life?.duocDungThiCong && <StatusBadge tone="dat">Được dùng thi công</StatusBadge>}
              </p>
              {shared && (
                <Notice passive tone="cho" title="Đang chia sẻ để xem xét">
                  Chia sẻ lúc {life?.chiaSeLuc ? formatDate(life.chiaSeLuc) : '—'}{life?.ghiChuChiaSe ? ` · ghi chú: ${life.ghiChuChiaSe}` : ''}. Tài liệu đang khóa sửa thông tin và khóa thêm phiên bản; chưa được dùng thi công cho tới khi ban hành (Phát hành). Muốn sửa thì rút về Đang soạn.
                </Notice>
              )}
              {cdeActions.chiaSe && <ShareForReview documentId={document.id} onDone={detail.reload} />}
              {cdeActions.rutVe && (
                <ReasonAction label="Lý do rút về Đang soạn" button="Rút về Đang soạn" send={(body) => api.post(`${BASE}/${document.id}/tra-ve-dang-soan`, body)} onDone={detail.reload} />
              )}
              {cdeActions.traLai && (
                <ReasonAction label="Lý do trả lại" button="Trả lại Đang soạn" send={(body) => api.post(`${BASE}/${document.id}/tra-ve-dang-soan`, body)} onDone={detail.reload} />
              )}
              {signNotice && <Notice passive tone="cho">{signNotice}</Notice>}
              {!issued && alive && config?.phapLy.nhacKySo && <p className="ui-chu-phu">{config.phapLy.nhacKySo}</p>}
              {document.thayTheBoi && <Notice passive tone="cho">Tài liệu này đã được thay thế. <a href={href(`${backPath}/tai-lieu/${document.thayTheBoi}`)}>Mở tài liệu thay thế</a></Notice>}
              <dl className="ui-thong-tin">
                <dt>Loại hồ sơ</dt>
                <dd>{type?.ten ?? document.loai ?? '—'}</dd>
                <dt>Số văn bản</dt>
                <dd>{document.soVanBan || '—'}</dd>
                <dt>Ngày</dt>
                <dd>{storeDateText(document)}</dd>
                <dt>Nơi ban hành</dt>
                <dd>{document.noiBanHanh || '—'}</dd>
                <dt>Người ký</dt>
                <dd>{document.nguoiKy || '—'}</dd>
                <dt>Trích yếu</dt>
                <dd>{document.trichYeu || '—'}</dd>
                <dt>Nhãn</dt>
                <dd>{document.nhan.length ? document.nhan.join(', ') : '—'}</dd>
                <dt>Thời hạn lưu</dt>
                <dd>{document.nhomThoiHan ? `${document.nhomThoiHan}${document.hanLuu ? `, đến ${formatDate(document.hanLuu)}` : ''}` : 'Chưa xác định'}</dd>
                <dt>Xử lý khi hết hạn</dt>
                <dd>{DISPOSAL_LABELS[document.trangThaiHuy] ?? document.trangThaiHuy}</dd>
                <dt>Bản giấy</dt>
                <dd>{document.coBanGiay ? `Có${document.noiGiuBanGiay ? `, giữ tại ${document.noiGiuBanGiay}` : ''}` : 'Không'}</dd>
                <dt>Mô tả</dt>
                <dd>{document.moTa || '—'}</dd>
              </dl>
            </Card>
            {current?.tep && (
              <Card title={`Xem trực tuyến — phiên bản ${current.so}`}>
                <p className="ui-chu-phu">{current.tep.tenTep}</p>
                <PreviewFrame key={current.id} documentId={document.id} version={current} initialPage={picked === null && initialPage ? initialPage : 1} startSecond={picked === null ? initialSecond ?? null : null} />
              </Card>
            )}
            {(type?.canOcr !== false) && <ScanDraft document={document} canEdit={canEdit && alive} locked={locked} onApplied={detail.reload} />}
            <Card title="Các phiên bản">
              <DataTable caption="Các phiên bản" columns={versionColumns} rows={[...document.phienBan].sort((a, b) => b.so - a.so)} rowKey={(row) => row.id} empty={{ title: 'Chưa có phiên bản.' }} />
            </Card>
            <Grants document={document} canManage={canManage} canShare={canShare} maxShareDays={config?.chung?.chiaSeToiDaNgay ?? null} />
            {/* VC-3b: các phiếu chuyển giao đã giao tài liệu này; lập phiếu sẵn tài liệu (máy chủ kiểm quyền, độ mật, vòng đời). */}
            <DocumentTransmittals
              document={{ id: document.id, ten: document.ten, soVanBan: document.soVanBan ?? null, doMat: document.doMat, kho: transmittalStoreKey(document) }}
              canCreate={canShareOut(document.doMat, canShare, canManage) && document.trangThai !== 'HUY'}
              maxDays={config?.chung?.chiaSeToiDaNgay ?? null}
            />
            <Collapsible title="Lịch sử">
              <History documentId={document.id} />
            </Collapsible>
            {dialog === 'sua' && <EditDialog document={document} config={config} issued={issued} onClose={() => setDialog(null)} onDone={detail.reload} />}
            {dialog === 'phien-ban' && <VersionDialog documentId={document.id} onClose={() => setDialog(null)} onDone={detail.reload} />}
            {dialog === 'thay-the' && <ReplaceDialog document={document} onClose={() => setDialog(null)} onDone={detail.reload} />}
            {dialog === 'giu' && <HoldDialog document={document} onClose={() => setDialog(null)} onDone={detail.reload} />}
          </>
        );
      }}
    </Status>
  );
}

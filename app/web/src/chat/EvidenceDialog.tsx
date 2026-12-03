// M29-8 (docs/62 mục 6 số 3): hộp thoại gắn tin làm căn cứ. Không gửi gì khi mới mở.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorText } from '../components/common';
import { Button, Dialog, Notice, SelectInput, TextArea, TextInput } from '../components/ui';
import { href } from '../router';
import { saveEvidencePrefill, type EvidencePrefill } from './evidence-prefill';
import type { ChatMessage } from './model';

const TARGETS: { id: string; label: string }[] = [
  { id: 'NHAT_KY', label: 'Nhật ký' },
  { id: 'TON_TAI', label: 'Tồn tại' },
  { id: 'HOI_DAP', label: 'Hỏi đáp' },
  { id: 'DE_TRINH', label: 'Đề trình' },
  { id: 'THAY_DOI_HOP_DONG', label: 'Thay đổi hợp đồng' },
  { id: 'CONG_VIEC', label: 'Việc' },
  { id: 'TAI_LIEU_KHO', label: 'Tài liệu hồ sơ' },
];

interface TargetRow {
  id: string;
  so: string | null;
  ten: string;
}

interface PreviewBody {
  ghiGio: string;
  giaTriChungCu: string;
  tin: { id: string; gioMayChu: string; nguoiGui: string; maBam: string }[];
}

function rowLabel(row: TargetRow): string {
  return row.so ? `${row.so} — ${row.ten}` : row.ten;
}

export function EvidenceDialog({
  open,
  conversationId,
  anchor,
  messages,
  projectId,
  onClose,
  onLinked,
}: {
  open: boolean;
  conversationId: string | null;
  anchor: ChatMessage | null;
  messages: ChatMessage[];
  projectId: string | null;
  onClose: () => void;
  onLinked: (tin: ChatMessage) => void;
}) {
  const [loai, setLoai] = useState('');
  const [tim, setTim] = useState('');
  const [rows, setRows] = useState<TargetRow[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [span, setSpan] = useState<string[]>([]);
  const [preview, setPreview] = useState<PreviewBody | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoai('');
    setTim('');
    setRows([]);
    setPicked(null);
    setNote('');
    setSpan(anchor ? [anchor.id] : []);
    setPreview(null);
    setError(null);
    setBusy(false);
    setEmpty(false);
  }, [open, anchor?.id]);

  useEffect(() => {
    if (!open || !loai || !conversationId) return;
    let cancel = false;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ loai, tim });
      api.get<{ doiTuong?: TargetRow[] }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/doi-tuong?${query.toString()}`)
        .then((body) => {
          if (cancel) return;
          const list = Array.isArray(body.doiTuong) ? body.doiTuong : [];
          setRows(list);
          setEmpty(list.length === 0);
          setError(null);
        })
        .catch((reason: unknown) => {
          if (!cancel) setError(errorText(reason));
        });
    }, tim ? 200 : 0);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [open, loai, tim, conversationId]);

  useEffect(() => {
    if (!open || !loai || !conversationId || span.length === 0) return;
    let cancel = false;
    const query = new URLSearchParams({ tinIds: span.join(',') });
    api.get<PreviewBody>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/xem-truoc?${query.toString()}`)
      .then((body) => {
        if (!cancel) setPreview(body);
      })
      .catch((reason: unknown) => {
        if (!cancel) setError(errorText(reason));
      });
    return () => {
      cancel = true;
    };
  }, [open, loai, conversationId, span]);

  const extend = (direction: -1 | 1) => {
    const sorted = [...messages].sort((a, b) => a.seq - b.seq);
    const selected = sorted.filter((row) => span.includes(row.id));
    const edge = direction < 0 ? selected[0] : selected[selected.length - 1];
    if (!edge) return;
    const index = sorted.findIndex((row) => row.id === edge.id);
    const neighbor = sorted[index + direction];
    if (!neighbor) {
      setError('Tin kế tiếp chưa có trong đoạn đang xem.');
      return;
    }
    if (neighbor.loai === 'HE_THONG') {
      setError('Tin hệ thống không gắn làm căn cứ được.');
      return;
    }
    if (neighbor.daThuHoi) {
      setError('Tin đã thu hồi không gắn làm căn cứ được.');
      return;
    }
    if (Math.abs(neighbor.seq - edge.seq) !== 1) {
      setError('Chỉ gắn được các tin liên tiếp.');
      return;
    }
    setError(null);
    setSpan((current) => direction < 0 ? [neighbor.id, ...current] : [...current, neighbor.id]);
  };

  const gan = async () => {
    if (!conversationId || !loai || !picked) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ tin: ChatMessage }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu`, {
        tinIds: span,
        loai,
        doiTuongId: picked,
        ghiChu: note.trim() || undefined,
      });
      onLinked(result.tin);
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };

  const lapMoi = async () => {
    if (!conversationId || !loai || span.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const query = new URLSearchParams({ loai, tinIds: span.join(',') });
      if (projectId) query.set('duAnId', projectId);
      const body = await api.get<EvidencePrefill & { duongDan: string }>(`/lien-lac/cuoc-tro-chuyen/${conversationId}/can-cu/lap-moi?${query.toString()}`);
      saveEvidencePrefill({
        loai: body.loai,
        duAnId: body.duAnId,
        tieuDe: body.tieuDe,
        noiDung: body.noiDung,
        tep: body.tep ?? [],
        ghiGio: body.ghiGio,
        giaTriChungCu: body.giaTriChungCu,
      });
      window.location.hash = href(body.duongDan);
      onClose();
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="Gắn làm căn cứ"
      onClose={onClose}
      footer={(
        <>
          {error ? <Notice tone="loi">{error}</Notice> : null}
          <Button variant="phu" onClick={() => void lapMoi()} disabled={!loai || busy || span.length === 0}>Lập mới…</Button>
          <Button onClick={() => void gan()} disabled={!loai || !picked || busy}>Gắn</Button>
        </>
      )}
    >
      <p>Chọn loại đối tượng. Giờ do máy chủ phần mềm ghi. Giá trị chứng cứ CHUA-DOI-CHIEU. Phần mềm không tự tạo hồ sơ.</p>
      <SelectInput label="Loại đối tượng" value={loai} onChange={(event) => { setLoai(event.target.value); setPicked(null); setError(null); }}>
        <option value="">Chọn loại đối tượng</option>
        {TARGETS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </SelectInput>
      {span.length > 0 ? (
        <div className="ui-thanh">
          <Button variant="chu" small type="button" onClick={() => extend(-1)}>Thêm tin trước</Button>
          <span>Đang chọn {span.length} tin liên tiếp</span>
          <Button variant="chu" small type="button" onClick={() => extend(1)}>Thêm tin sau</Button>
        </div>
      ) : null}
      {loai ? (
        <>
          <TextInput label="Tìm theo số hoặc tên" value={tim} onChange={(event) => setTim(event.target.value)} />
          {empty ? <p>Không có đối tượng bạn được ghi.</p> : null}
          <ul className="ui-tin-goi-y" aria-label="Đối tượng đích">
            {rows.map((row) => (
              <li key={row.id}>
                <Button variant="phu" aria-pressed={picked === row.id} onClick={() => setPicked(row.id)}>{rowLabel(row)}</Button>
              </li>
            ))}
          </ul>
          <TextArea label="Ghi chú" value={note} onChange={(event) => setNote(event.target.value)} />
          {preview ? (
            <Notice tone="tin">
              {preview.ghiGio}. Giá trị chứng cứ {preview.giaTriChungCu}.
              {preview.tin.length ? ` Mã băm: ${preview.tin.map((row) => row.maBam).join(', ')}.` : ''}
            </Notice>
          ) : null}
        </>
      ) : null}
    </Dialog>
  );
}

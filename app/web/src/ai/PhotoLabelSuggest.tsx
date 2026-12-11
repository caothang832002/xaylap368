// AI-3 (docs/75 mục AI-3): nút "Gợi ý loại lỗi" trên ảnh hiện trường. Tối đa 3 nhãn trong danh mục lỗi của 368, mỗi nhãn có độ
// tin cậy. Người dùng chọn một nhãn (máy điền loại, tiêu đề còn trống) hoặc bỏ qua; máy không tự điền.
// Nút ẩn khi máy chủ chưa có bộ phân loại ảnh dùng được cho dự án (PL-17: ảnh chỉ rời máy chủ khi dự án cho phép).
// AI-3b: không truyền `source` thì hiện ô chọn ảnh (form mở tồn tại); `fileToPhotoSource` cho ảnh đã chụp (quan sát an toàn).
import { useState } from 'react';
import { api, ApiError } from '../api';
import { Button, Notice } from '../components/ui';
import { useLoad } from '../components/common';

export type PhotoLabelGroup = 'AN_TOAN' | 'VE_SINH' | 'CHAT_LUONG';
export interface SuggestedLabel {
  ma: string;
  ten: string;
  nhom: PhotoLabelGroup;
  doTinCayBp: number;
}
interface SuggestResult {
  goiYId: string;
  nhan: SuggestedLabel[];
  ghiChu: string;
}
export type PhotoSource =
  | { nguon: 'ANH_360'; anhId: string; xPhanVan?: number; yPhanVan?: number; nhom?: PhotoLabelGroup }
  | { nguon: 'TAI_LEN'; anh: string; nhom?: PhotoLabelGroup };

/** Giới hạn ảnh gửi gợi ý (khớp máy chủ: JPEG hoặc PNG, không quá 6 MB). */
export const MAX_SUGGEST_BYTES = 6 * 1024 * 1024;

/** AI-3b: đọc ảnh đã chụp thành nguồn TAI_LEN (base64). Không phải JPEG/PNG hoặc quá 6 MB → null. */
export async function fileToPhotoSource(file: File, nhom?: PhotoLabelGroup): Promise<PhotoSource | null> {
  if (!/^image\/(jpeg|png)$/.test(file.type) || file.size === 0 || file.size > MAX_SUGGEST_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { nguon: 'TAI_LEN', anh: btoa(binary), ...(nhom ? { nhom } : {}) };
}

const GROUP_LABELS: Record<PhotoLabelGroup, string> = { AN_TOAN: 'An toàn', VE_SINH: 'Vệ sinh', CHAT_LUONG: 'Chất lượng' };
/** Độ tin cậy phần vạn → "82%". */
export const confidenceText = (bp: number) => `${Math.round(bp / 100)}%`;

export function PhotoLabelSuggest({ projectId, source, onPick }: { projectId: string; source?: () => PhotoSource | null | Promise<PhotoSource | null>; onPick: (label: SuggestedLabel) => void }) {
  const status = useLoad(() => api.get<{ coSan: boolean }>(`/du-an/${projectId}/ai/goi-y-loai-loi`).catch(() => ({ coSan: false })), [projectId]);
  const [result, setResult] = useState<SuggestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  if (!status.data?.coSan) return null;

  const ask = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const src = source ? await source() : file ? await fileToPhotoSource(file) : null;
      if (!src) {
        setError(source || file ? 'Ảnh phải là JPEG hoặc PNG, không quá 6 MB.' : 'Chọn hoặc chụp một ảnh để máy gợi ý.');
        return;
      }
      setResult(await api.post<SuggestResult>(`/du-an/${projectId}/ai/goi-y-loai-loi`, src));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không gợi ý được, hãy chọn loại lỗi bằng tay.');
    } finally {
      setBusy(false);
    }
  };
  const decide = async (label: SuggestedLabel | null) => {
    if (!result) return;
    setBusy(true);
    try {
      await api.post(`/ai/goi-y-loai-loi/${result.goiYId}/chon`, { ma: label?.ma ?? null });
    } catch {
      // Ghi thống kê lỗi không chặn người dùng.
    } finally {
      setBusy(false);
    }
    if (label) onPick(label);
    setDone(label ? `Đã chọn: ${label.ten}. Hãy xem lại trước khi lưu.` : 'Đã bỏ qua gợi ý.');
    setResult(null);
  };

  return (
    <div className="ai-goi-y-loai-loi">
      {!source && !result && (
        <label className="ui-chu-nho">
          Ảnh để máy gợi ý loại lỗi (không lưu){' '}
          <input type="file" accept="image/jpeg,image/png" capture="environment" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} />
        </label>
      )}
      {!result && (
        <Button variant="phu" small disabled={busy || (!source && !file)} onClick={() => void ask()}>
          Gợi ý loại lỗi
        </Button>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
      {result && (
        <div role="group" aria-label="Gợi ý loại lỗi của máy">
          <p className="ui-chu-phu ui-chu-nho">{result.ghiChu}</p>
          <div className="ui-thanh">
            {result.nhan.map((l) => (
              <Button key={l.ma} variant="phu" small disabled={busy} onClick={() => void decide(l)}>
                {l.ten} · {GROUP_LABELS[l.nhom]} · {confidenceText(l.doTinCayBp)}
              </Button>
            ))}
            <Button variant="phu" small disabled={busy} onClick={() => void decide(null)}>
              Bỏ qua
            </Button>
          </div>
        </div>
      )}
      {done && <p className="ui-chu-phu ui-chu-nho">{done}</p>}
    </div>
  );
}

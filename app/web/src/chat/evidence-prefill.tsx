// M29-8: nội dung điền sẵn khi bấm "Lập mới" từ tin nhắn. Không tạo hồ sơ.
// Chỉ áp khi loại và dự án khớp, để form khác vẫn trống.
import { Notice } from '../components/ui';

export const EVIDENCE_PREFILL_KEY = 'xaylap368.can-cu-dien-san';

export interface EvidencePrefillFile {
  tenTep: string;
  maBam: string;
}

export interface EvidencePrefill {
  loai: string;
  duAnId: string | null;
  tieuDe: string;
  noiDung: string;
  tep: EvidencePrefillFile[];
  ghiGio: string;
  giaTriChungCu: string;
}

let pending: EvidencePrefill | null = null;
let clearTimer: number | null = null;

function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function parsePrefill(raw: string): EvidencePrefill | null {
  try {
    const value = JSON.parse(raw) as Partial<EvidencePrefill>;
    if (!value || typeof value.loai !== 'string' || typeof value.tieuDe !== 'string' || typeof value.noiDung !== 'string') return null;
    return {
      loai: value.loai,
      duAnId: typeof value.duAnId === 'string' ? value.duAnId : null,
      tieuDe: value.tieuDe,
      noiDung: value.noiDung,
      tep: Array.isArray(value.tep) ? value.tep.filter((file) => file && typeof file.tenTep === 'string' && typeof file.maBam === 'string') : [],
      ghiGio: typeof value.ghiGio === 'string' ? value.ghiGio : 'Giờ do máy chủ phần mềm ghi',
      giaTriChungCu: typeof value.giaTriChungCu === 'string' ? value.giaTriChungCu : 'CHUA-DOI-CHIEU',
    };
  } catch {
    return null;
  }
}

function matches(value: EvidencePrefill | null, loai: string, duAnId: string | null): value is EvidencePrefill {
  if (!value || value.loai !== loai) return false;
  if (duAnId && value.duAnId && value.duAnId !== duAnId) return false;
  return true;
}

export function saveEvidencePrefill(value: EvidencePrefill): void {
  const raw = JSON.stringify(value);
  pending = value;
  storage()?.setItem(EVIDENCE_PREFILL_KEY, raw);
}

export function clearEvidencePrefill(): void {
  pending = null;
  if (clearTimer != null) {
    window.clearTimeout(clearTimer);
    clearTimer = null;
  }
  storage()?.removeItem(EVIDENCE_PREFILL_KEY);
}

/** Đọc một lần. Lần dựng lại ngay sau đó (Strict Mode) vẫn thấy cùng bản. */
export function readEvidencePrefill(loai: string, duAnId: string | null): EvidencePrefill | null {
  const raw = storage()?.getItem(EVIDENCE_PREFILL_KEY) ?? null;
  const stored = raw ? parsePrefill(raw) : null;
  const candidate = matches(stored, loai, duAnId) ? stored : (matches(pending, loai, duAnId) ? pending : null);
  if (!candidate) return null;
  if (stored && matches(stored, loai, duAnId)) storage()?.removeItem(EVIDENCE_PREFILL_KEY);
  pending = candidate;
  if (clearTimer != null) window.clearTimeout(clearTimer);
  clearTimer = window.setTimeout(() => {
    pending = null;
    clearTimer = null;
  }, 0);
  return candidate;
}

export function EvidenceBanner({ prefill }: { prefill: EvidencePrefill | null }) {
  if (!prefill) return null;
  const files = prefill.tep.length
    ? ` Tệp ghi trong tin (mã băm, chưa chép vào hồ sơ này): ${prefill.tep.map((file) => `${file.tenTep} (${file.maBam})`).join('; ')}.`
    : '';
  return (
    <Notice tone="tin">
      {prefill.ghiGio} — giá trị chứng cứ {prefill.giaTriChungCu}. Kiểm rồi lưu. Phần mềm không tự tạo hồ sơ.{files}
    </Notice>
  );
}

// M30-13 (docs/63 mục 4.9, 6.8): giao việc bằng giọng nói — kiểu dữ liệu bản nháp và hàm thuần áp bản nháp vào hộp thoại Giao việc.
// Bản nháp chỉ ĐIỀN SẴN; người giao xem lại, sửa, rồi tự bấm "Giao việc". Chỗ mơ hồ để trống kèm danh sách chọn.
import type { WorkPerson } from './model';

export type DraftFieldName = 'tieuDe' | 'nguoiThucHien' | 'han' | 'uuTien' | 'duAn' | 'phoiHop' | 'danhMuc';

export interface DraftPerson {
  id: string;
  hoTen: string;
  capDuoi?: boolean;
  cungDuAn?: boolean;
  tenDonVi?: string | null;
}

export interface DraftField<T> {
  giaTri: T | null;
  doChac: number;
  cauGoc: string | null;
}

export interface TaskDraft {
  tieuDe: DraftField<string>;
  nguoiThucHien: DraftField<DraftPerson>;
  han: DraftField<string>;
  uuTien: DraftField<'KHAN' | 'CAO'>;
  duAn: DraftField<{ id: string; ma: string; ten: string }>;
  phoiHop: DraftField<DraftPerson[]>;
  danhMuc: DraftField<string[]>;
  moHo: { truong: DraftFieldName; ghiChu: string; luaChon?: DraftPerson[] }[];
}

export interface DraftResponse {
  deXuatId: string;
  cauNoi: string;
  banNhap: TaskDraft;
  ghiChu: string[];
  nhaCungCap: { ma: string; ten?: string; guiRaNgoai: boolean };
}

export interface VoiceConfig {
  batNutMicro: boolean;
  khaDung: boolean;
  lyDo: string[];
  ghiChuNhanDang: string;
}

/** Kết quả trợ lý khi nhận ý định "giao việc" (POST /tro-ly/hoi). */
export interface AssignIntentTurn {
  yDinh: 'SOAN_GIAO_VIEC';
  cauHoi: string;
  traLoi: string;
  deXuatId: string;
  banNhap: TaskDraft;
  duongDan: string;
}

export const AI_FILLED_LABEL = 'AI điền — kiểm tra lại';

export function asWorkPerson(p: DraftPerson): WorkPerson {
  return { id: p.id, hoTen: p.hoTen, donViId: null, tenDonVi: p.tenDonVi ?? null, capDuoi: p.capDuoi ?? false, cungDuAn: p.cungDuAn ?? false };
}

export interface AppliedDraft {
  title: string | null;
  assignee: WorkPerson | null;
  due: string | null;
  priority: string | null;
  projectId: string | null;
  helpers: WorkPerson[] | null;
  lines: string[] | null;
  /** Ô do AI điền (có viền nét đứt và nhãn "AI điền"). */
  aiFields: DraftFieldName[];
}

/** Giá trị mỗi ô sau khi áp bản nháp. `null` = AI không điền ô đó, giữ giá trị người dùng đang có. */
export function applyDraft(draft: TaskDraft): AppliedDraft {
  const ai: DraftFieldName[] = [];
  const mark = <T>(name: DraftFieldName, value: T | null): T | null => {
    if (value !== null) ai.push(name);
    return value;
  };
  return {
    title: mark('tieuDe', draft.tieuDe.giaTri),
    assignee: mark('nguoiThucHien', draft.nguoiThucHien.giaTri ? asWorkPerson(draft.nguoiThucHien.giaTri) : null),
    due: mark('han', draft.han.giaTri),
    priority: mark('uuTien', draft.uuTien.giaTri),
    projectId: mark('duAn', draft.duAn.giaTri?.id ?? null),
    helpers: mark('phoiHop', draft.phoiHop.giaTri ? draft.phoiHop.giaTri.map(asWorkPerson) : null),
    lines: mark('danhMuc', draft.danhMuc.giaTri ? [...draft.danhMuc.giaTri] : null),
    aiFields: ai,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mã bản nháp trên đường dẫn `cong-viec/giao?deXuat=…` (trợ lý mở hộp thoại). */
export function draftIdFromHash(hash: string): string | null {
  const id = new URLSearchParams(hash.split('?')[1] ?? '').get('deXuat');
  return id && UUID.test(id) ? id : null;
}

export function isAssignIntentTurn(value: unknown): value is AssignIntentTurn {
  return typeof value === 'object' && value !== null && (value as { yDinh?: unknown }).yDinh === 'SOAN_GIAO_VIEC';
}

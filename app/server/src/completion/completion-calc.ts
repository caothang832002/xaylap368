// M6-1 (docs/46 mục M6; PL-05): danh mục hồ sơ hoàn thành — hàm thuần (bộ mục mặc định, trạng thái, hồ sơ đủ hay chưa, tỷ lệ).
//
// CHUA-DOI-CHIEU: bộ mục mặc định dưới đây KHÔNG phải bản chép Phụ lục VII Nghị định 207/2026 (văn bản gốc chưa có trong
// docs/van-ban-goc/, xem Issue #33). Nó chỉ gồm các loại tài liệu mà đặc tả docs/46 mục M6 nêu (hợp đồng, nhật ký, biên bản
// nghiệm thu, hồ sơ vật liệu, bản vẽ hoàn công) để phần mềm chạy được; là CẤU HÌNH (AppSetting), quản trị sửa được, từng dự án
// sửa tiếp được sau khi khởi tạo. Phần mềm không khẳng định bộ này đủ theo quy định.

export const COMPLETION_SETTING_KEY = 'ho-so-hoan-thanh.danh-muc';
export const COMPLETION_TEMPLATE_STATUS = 'CHUA-DOI-CHIEU';

export const COMPLETION_STATUSES = ['CHUA_CO', 'DANG_LAP', 'DU', 'KHONG_AP_DUNG'] as const;
export const COMPLETION_PARTIES = ['NHA_THAU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT', 'TU_VAN_THIET_KE', 'THAU_PHU', 'KHAC'] as const;
/** M31-4 (docs/64 mục 3.5, 4.5; PL-05): HO_SO_CHAT_LUONG — tự gom từ hồ sơ chất lượng của hạng mục gắn với mục (src/quality/quality-dossier.ts). */
export const COMPLETION_SOURCES = ['HOP_DONG', 'NHAT_KY', 'BIEN_BAN_NGHIEM_THU', 'CHUNG_CHI_VAT_LIEU', 'BAN_VE_HOAN_CONG', 'HO_SO_CHAT_LUONG'] as const;
/** Nguồn tự gom đã có dữ liệu trong hệ thống (hồ sơ vật liệu và bản vẽ hoàn công có từ việc M6-2). */
export const AVAILABLE_SOURCES: readonly CompletionSource[] = COMPLETION_SOURCES;

export type CompletionStatus = (typeof COMPLETION_STATUSES)[number];
export type CompletionParty = (typeof COMPLETION_PARTIES)[number];
export type CompletionSource = (typeof COMPLETION_SOURCES)[number];

export interface TemplateItem {
  ma: string;
  ten: string;
  benChiuTrachNhiem: CompletionParty;
  batBuoc: boolean;
  nguonTuGom?: CompletionSource | null;
  /** Khi khởi tạo cho dự án: tách thành một mục con cho mỗi hạng mục gốc của dự án (để báo tỷ lệ theo hạng mục). */
  theoHangMuc?: boolean;
  mucCon?: TemplateItem[];
}

export interface CompletionTemplate {
  phienBan: number;
  trangThaiDoiChieu: string;
  muc: TemplateItem[];
}

/** Bộ mục mặc định (CHUA-DOI-CHIEU, xem đầu tệp). */
export const DEFAULT_COMPLETION_TEMPLATE: CompletionTemplate = {
  phienBan: 0,
  trangThaiDoiChieu: COMPLETION_TEMPLATE_STATUS,
  muc: [
    {
      ma: 'A', ten: 'Hợp đồng', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true,
      mucCon: [{ ma: 'A.1', ten: 'Hợp đồng thi công và các phụ lục', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true, nguonTuGom: 'HOP_DONG' }],
    },
    {
      ma: 'B', ten: 'Hồ sơ quản lý chất lượng thi công', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true,
      mucCon: [
        { ma: 'B.1', ten: 'Nhật ký thi công', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true, nguonTuGom: 'NHAT_KY' },
        { ma: 'B.2', ten: 'Biên bản nghiệm thu', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true, nguonTuGom: 'BIEN_BAN_NGHIEM_THU', theoHangMuc: true },
        { ma: 'B.3', ten: 'Hồ sơ vật liệu: chứng từ xuất xứ, chất lượng, kết quả thí nghiệm', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true, nguonTuGom: 'CHUNG_CHI_VAT_LIEU' },
        { ma: 'B.4', ten: 'Bản vẽ hoàn công', benChiuTrachNhiem: 'NHA_THAU', batBuoc: true, nguonTuGom: 'BAN_VE_HOAN_CONG', theoHangMuc: true },
      ],
    },
    { ma: 'C', ten: 'Tài liệu khác theo yêu cầu của chủ đầu tư', benChiuTrachNhiem: 'NHA_THAU', batBuoc: false },
  ],
};

const isParty = (v: unknown): v is CompletionParty => (COMPLETION_PARTIES as readonly unknown[]).includes(v);
const isSource = (v: unknown): v is CompletionSource => (COMPLETION_SOURCES as readonly unknown[]).includes(v);

function templateItemsFrom(value: unknown, depth: number): TemplateItem[] | null {
  if (!Array.isArray(value)) return null;
  const items: TemplateItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.ma !== 'string' || !r.ma.trim() || typeof r.ten !== 'string' || !r.ten.trim() || !isParty(r.benChiuTrachNhiem) || typeof r.batBuoc !== 'boolean') return null;
    const children = r.mucCon === undefined || r.mucCon === null ? [] : depth < 3 ? templateItemsFrom(r.mucCon, depth + 1) : null;
    if (!children) return null;
    items.push({
      ma: r.ma.trim(), ten: r.ten.trim(), benChiuTrachNhiem: r.benChiuTrachNhiem, batBuoc: r.batBuoc,
      nguonTuGom: isSource(r.nguonTuGom) ? r.nguonTuGom : null, theoHangMuc: r.theoHangMuc === true,
      ...(children.length ? { mucCon: children } : {}),
    });
  }
  return items;
}

/** Đọc bộ mục đã lưu; thiếu hoặc sai dạng thì lấy bộ mặc định. Trạng thái đối chiếu luôn là CHUA-DOI-CHIEU (không tự nâng). */
export function completionTemplateFrom(value: unknown): CompletionTemplate {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const muc = templateItemsFrom(v.muc, 1);
  if (!muc || !muc.length || !uniqueCodes(muc)) return DEFAULT_COMPLETION_TEMPLATE;
  return { phienBan: typeof v.phienBan === 'number' && Number.isInteger(v.phienBan) && v.phienBan >= 0 ? v.phienBan : 0, trangThaiDoiChieu: COMPLETION_TEMPLATE_STATUS, muc };
}

export function flattenTemplate(items: readonly TemplateItem[]): TemplateItem[] {
  return items.flatMap((i) => [i, ...flattenTemplate(i.mucCon ?? [])]);
}

export function uniqueCodes(items: readonly TemplateItem[]): boolean {
  const codes = flattenTemplate(items).map((i) => i.ma);
  return new Set(codes).size === codes.length;
}

export interface PlannedItem {
  code: string;
  parentCode: string | null;
  name: string;
  sortOrder: number;
  isGroup: boolean;
  responsible: CompletionParty;
  required: boolean;
  autoSource: CompletionSource | null;
  wbsNodeId: string | null;
}

/**
 * Dựng danh mục của một dự án từ bộ mục: mục có mục con là nhóm; mục "theo hạng mục" được tách thành một mục con cho mỗi hạng
 * mục gốc của dự án (mã = mã mục + "." + mã hạng mục). Dự án chưa có hạng mục thì giữ một mục chung.
 */
export function planFromTemplate(template: CompletionTemplate, rootWbs: readonly { id: string; code: string; name: string }[]): PlannedItem[] {
  const out: PlannedItem[] = [];
  const walk = (items: readonly TemplateItem[], parentCode: string | null) => {
    items.forEach((item, index) => {
      const children = item.mucCon ?? [];
      const perWbs = !children.length && item.theoHangMuc === true && rootWbs.length > 0;
      out.push({
        code: item.ma, parentCode, name: item.ten, sortOrder: index, isGroup: children.length > 0 || perWbs, responsible: item.benChiuTrachNhiem,
        required: item.batBuoc, autoSource: children.length || perWbs ? null : (item.nguonTuGom ?? null), wbsNodeId: null,
      });
      if (perWbs) {
        rootWbs.forEach((w, i) => out.push({
          code: `${item.ma}.${w.code}`, parentCode: item.ma, name: `${item.ten} — ${w.name}`, sortOrder: i, isGroup: false, responsible: item.benChiuTrachNhiem,
          required: item.batBuoc, autoSource: item.nguonTuGom ?? null, wbsNodeId: w.id,
        }));
      }
      walk(children, item.ma);
    });
  };
  walk(template.muc, null);
  return out;
}

/**
 * Trạng thái hiển thị của một mục: người phụ trách ghi "đủ" hoặc "không áp dụng" thì giữ nguyên; còn lại, đã có tài liệu
 * (tự gom hoặc tệp đính kèm) thì là "đang lập", chưa có gì thì "chưa có". Phần mềm KHÔNG tự ghi "đủ".
 */
export function effectiveStatus(stored: CompletionStatus, documents: number): CompletionStatus {
  if (stored === 'DU' || stored === 'KHONG_AP_DUNG') return stored;
  return documents > 0 ? 'DANG_LAP' : stored;
}

export interface LeafState {
  id: string;
  code: string;
  name: string;
  required: boolean;
  status: CompletionStatus;
  wbsNodeId: string | null;
}

export interface Ratio {
  /** Số mục bắt buộc có áp dụng (không tính mục ghi "không áp dụng"). */
  soMucBatBuoc: number;
  soMucDu: number;
  /** Phần trăm làm tròn xuống số nguyên; null khi không có mục bắt buộc nào áp dụng. */
  tyLePhanTram: number | null;
}

export function ratioOf(leaves: readonly LeafState[]): Ratio {
  const applicable = leaves.filter((l) => l.required && l.status !== 'KHONG_AP_DUNG');
  const done = applicable.filter((l) => l.status === 'DU').length;
  return { soMucBatBuoc: applicable.length, soMucDu: done, tyLePhanTram: applicable.length ? Math.floor((done * 100) / applicable.length) : null };
}

/**
 * PL-05: hồ sơ hoàn thành "đủ" khi MỌI mục bắt buộc đã đủ hoặc được ghi không áp dụng (có lý do). Thiếu một mục bắt buộc là chưa
 * đủ. Danh mục rỗng (chưa khởi tạo) cũng là chưa đủ. Kèm tỷ lệ chung và theo từng hạng mục (null = phần chung của dự án).
 */
export function completeness(leaves: readonly LeafState[]) {
  const missing = leaves.filter((l) => l.required && l.status !== 'DU' && l.status !== 'KHONG_AP_DUNG');
  const groups = new Map<string | null, LeafState[]>();
  for (const l of leaves) groups.set(l.wbsNodeId, [...(groups.get(l.wbsNodeId) ?? []), l]);
  return {
    du: leaves.length > 0 && missing.length === 0,
    thieu: missing.map((l) => ({ id: l.id, ma: l.code, ten: l.name, trangThai: l.status })),
    tong: ratioOf(leaves),
    theoHangMuc: [...groups.entries()].map(([hangMucId, rows]) => ({ hangMucId, ...ratioOf(rows) })),
  };
}

/** Tập mã của một hạng mục và mọi hạng mục con cháu của nó. */
export function wbsSubtree(nodes: readonly { id: string; parentId: string | null }[], rootId: string): Set<string> {
  const byParent = new Map<string | null, string[]>();
  for (const n of nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n.id]);
  const out = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length) for (const child of byParent.get(queue.shift() as string) ?? []) if (!out.has(child)) { out.add(child); queue.push(child); }
  return out;
}

/** Xếp các mục theo cây (cha trước con, theo thứ tự rồi theo mã), kèm cấp và các mục cha ông. */
export function treeOrder<T extends { id: string; parentId: string | null; sortOrder: number; code: string }>(rows: readonly T[]): { row: T; level: number; ancestors: T[] }[] {
  const byParent = new Map<string | null, T[]>();
  for (const r of [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))) byParent.set(r.parentId, [...(byParent.get(r.parentId) ?? []), r]);
  const out: { row: T; level: number; ancestors: T[] }[] = [];
  const walk = (parentId: string | null, ancestors: T[]) => {
    for (const r of byParent.get(parentId) ?? []) {
      out.push({ row: r, level: ancestors.length + 1, ancestors });
      walk(r.id, [...ancestors, r]);
    }
  };
  walk(null, []);
  return out;
}

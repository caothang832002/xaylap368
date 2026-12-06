// M26-4 (docs/58 mục C.3, C.6 số 4): nội dung dự án mẫu — hàm thuần, không đụng cơ sở dữ liệu.
// Lược đồ không có đơn giá, tiền, đối tác, người, tệp. Ngày tiến độ là độ lệch theo NGÀY LÀM VIỆC kể từ ngày khởi công,
// không phải ngày dương lịch. Tạo dự án từ mẫu mới đổi độ lệch đó thành ngày, theo lịch làm việc (bỏ chủ nhật và ngày nghỉ).
import { z } from 'zod';
import { createsCycle, isWorkday, rollupDates, shiftWorkdays, type WorkCalendar } from '../schedule/schedule-calc.js';

/** Khóa cấm trong nội dung mẫu: đơn giá, tiền, đối tác, người, tệp, tọa độ, nhật ký. Khớp cả khóa tiếng Anh lẫn tiếng Việt. */
export const FORBIDDEN_CONTENT_KEY = /^(donGia|unitPrice|amount|thanhTien|giaTri|soTien|tien|gia|doiTac|partner|partnerId|chuDauTuId|nhaCungCap|userId|createdById|hoTen|fullName|nguoiLap|tep|fileName|attachmentId|dinhKem|toaDo|latitude|longitude|viDo|kinhDo|nhatKy)$/i;

export const TEMPLATE_PARTS = [
  'CAY_HANG_MUC', 'TIEN_DO', 'BOQ_MAU', 'DINH_MUC', 'TY_LE_DU_TOAN', 'CAY_THU_MUC', 'HO_SO_HOAN_THANH', 'KIEM_TRA_AN_TOAN', 'BUOC_KHONG_AP_DUNG',
] as const;
export type TemplatePart = (typeof TEMPLATE_PARTS)[number];

/** Phân hệ an toàn (M23) chưa có: mục này luôn rỗng, và lời lưu mẫu nói rõ điều đó. */
export const SAFETY_SECTION_NOTE = 'Mục kiểm tra an toàn để trống: phân hệ an toàn (M23) chưa có trong phần mềm.';

const zMa = (max: number) => z.string().trim().min(1).max(max);
const zTen = z.string().trim().min(1).max(500);

const WbsNodeContent = z.object({
  ma: zMa(200),
  maCha: zMa(200).nullable().default(null),
  /** Mã ghi lại lên hạng mục (không cắt theo dấu /). */
  maNut: zMa(50),
  ten: zTen,
  loai: z.enum(['HANG_MUC', 'CAU', 'DUONG', 'TRU', 'MO', 'NHIP', 'DOAN_TUYEN', 'CAU_KIEN', 'KHAC']),
  thuTu: z.number().int().min(0).max(1_000_000).default(0),
  lyTrinhTuM: z.number().int().min(0).max(50_000_000).nullable().default(null),
  lyTrinhDenM: z.number().int().min(0).max(50_000_000).nullable().default(null),
}).strict();

const TaskContent = z.object({
  ma: zMa(60),
  maCha: zMa(60).nullable().default(null),
  ten: z.string().trim().min(1).max(300),
  thuTu: z.number().int().min(0).max(1_000_000).default(0),
  loai: z.enum(['TOM_TAT', 'CONG_VIEC', 'MOC']),
  /** Số ngày LÀM VIỆC từ ngày khởi công (đã đẩy tới ngày làm việc) tới ngày bắt đầu. 0 = bắt đầu ngay ngày đó. */
  lechBatDauNgayLamViec: z.number().int().min(0).max(20_000),
  /** Thời lượng tính bằng ngày làm việc, tính cả hai đầu. Mốc = 0. */
  thoiLuongNgayLamViec: z.number().int().min(0).max(20_000),
  maHangMuc: zMa(200).nullable().default(null),
  gang: z.boolean().default(false),
}).strict().superRefine((task, ctx) => {
  if (task.loai === 'MOC' && task.thoiLuongNgayLamViec !== 0) {
    ctx.addIssue({ code: 'custom', message: 'Mốc có thời lượng 0 ngày làm việc.', path: ['thoiLuongNgayLamViec'] });
  }
  if (task.loai === 'CONG_VIEC' && task.thoiLuongNgayLamViec < 1) {
    ctx.addIssue({ code: 'custom', message: 'Công việc phải có thời lượng ít nhất 1 ngày làm việc.', path: ['thoiLuongNgayLamViec'] });
  }
});

const DependencyContent = z.object({
  viecTruoc: zMa(60),
  viecSau: zMa(60),
  kieu: z.enum(['FS', 'SS', 'FF', 'SF']).default('FS'),
  doTreNgayLamViec: z.number().int().min(-3650).max(3650).default(0),
}).strict();

const TienDoContent = z.object({
  congViec: z.array(TaskContent).max(10_000).default([]),
  phuThuoc: z.array(DependencyContent).max(20_000).default([]),
}).strict();

const BoqContent = z.object({
  ma: zMa(80),
  ten: zTen,
  donVi: z.string().trim().min(1).max(40).nullable().default(null),
  maHangMuc: zMa(200).nullable().default(null),
}).strict();

const NormContent = z.object({
  maCongViecMau: zMa(80),
  maVatTu: zMa(50),
  tenVatTu: zTen,
  donVi: z.string().trim().min(1).max(40),
  /** Hao phí trên một đơn vị khối lượng, tối đa 6 chữ số lẻ. Không phải tiền. */
  haoPhi: z.string().regex(/^\d+(\.\d{1,6})?$/, 'Hao phí phải là số không âm, tối đa 6 chữ số lẻ.'),
}).strict();

const RatioContent = z.object({
  maKhoanMuc: zMa(40),
  tenKhoanMuc: zTen,
  /** Phần vạn (10% = 1000). Không lưu số tiền. */
  tyLePhanVan: z.number().int().min(0).max(10_000),
}).strict();

const FolderContent = z.object({
  ma: zMa(80),
  maCha: zMa(80).nullable().default(null),
  ten: zTen,
  thuTu: z.number().int().min(0).max(1_000_000).default(0),
}).strict();

const CompletionContent = z.object({
  ma: zMa(80),
  maCha: zMa(80).nullable().default(null),
  ten: zTen,
  thuTu: z.number().int().min(0).max(1_000_000).default(0),
  laNhom: z.boolean().default(false),
  ben: z.enum(['NHA_THAU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT', 'TU_VAN_THIET_KE', 'THAU_PHU', 'KHAC']).default('NHA_THAU'),
  batBuoc: z.boolean().default(true),
  maHangMuc: zMa(200).nullable().default(null),
  nguonTuGom: z.enum(['HOP_DONG', 'NHAT_KY', 'BIEN_BAN_NGHIEM_THU', 'CHUNG_CHI_VAT_LIEU', 'BAN_VE_HOAN_CONG', 'HO_SO_CHAT_LUONG']).nullable().default(null),
}).strict();

const SafetyContent = z.object({ ma: zMa(80), ten: zTen }).strict();

const WaiverContent = z.object({
  maBuoc: zMa(80),
  lyDo: z.string().trim().min(1).max(500),
}).strict();

/** Đối tượng strict, để bài kiểm thử đi hết khóa. `ProjectTemplateContent` thêm các ràng buộc cây, vòng lặp, tổng tỷ lệ. */
export const TemplateContentObject = z.object({
  cayHangMuc: z.array(WbsNodeContent).max(5000).default([]),
  tienDo: TienDoContent.default({ congViec: [], phuThuoc: [] }),
  boqMau: z.array(BoqContent).max(10_000).default([]),
  dinhMuc: z.array(NormContent).max(20_000).default([]),
  tyLeDuToan: z.array(RatioContent).max(500).default([]),
  cayThuMuc: z.array(FolderContent).max(2000).default([]),
  hoSoHoanThanh: z.array(CompletionContent).max(5000).default([]),
  kiemTraAnToan: z.array(SafetyContent).max(2000).default([]),
  buocKhongApDung: z.array(WaiverContent).max(50).default([]),
}).strict();

function duplicate(codes: readonly string[], index: number, code: string, ctx: z.RefinementCtx, path: (string | number)[]): void {
  if (codes.indexOf(code) !== index) ctx.addIssue({ code: 'custom', message: `Mã "${code}" bị trùng.`, path });
}

function treeIssues(
  nodes: readonly { ma: string; maCha: string | null }[],
  ctx: z.RefinementCtx,
  path: (string | number)[],
): Map<string, { maCha: string | null }> {
  const byMa = new Map<string, { maCha: string | null }>();
  nodes.forEach((node, index) => {
    if (byMa.has(node.ma)) ctx.addIssue({ code: 'custom', message: `Mã "${node.ma}" bị trùng.`, path: [...path, index, 'ma'] });
    else byMa.set(node.ma, node);
  });
  nodes.forEach((node, index) => {
    if (!node.maCha) return;
    if (!byMa.has(node.maCha)) {
      ctx.addIssue({ code: 'custom', message: `Không có nút cha "${node.maCha}".`, path: [...path, index, 'maCha'] });
      return;
    }
    const seen = new Set<string>();
    let at: string | null = node.ma;
    while (at) {
      if (seen.has(at)) {
        ctx.addIssue({ code: 'custom', message: `Cây bị vòng tại "${node.ma}".`, path: [...path, index, 'maCha'] });
        return;
      }
      seen.add(at);
      at = byMa.get(at)?.maCha ?? null;
    }
  });
  return byMa;
}

export const ProjectTemplateContent = TemplateContentObject.superRefine((content, ctx) => {
  treeIssues(content.cayHangMuc, ctx, ['cayHangMuc']);
  content.cayHangMuc.forEach((node, index) => {
    if (node.lyTrinhTuM !== null && node.lyTrinhDenM !== null && node.lyTrinhDenM < node.lyTrinhTuM) {
      ctx.addIssue({ code: 'custom', message: 'Lý trình đến không được nhỏ hơn lý trình từ.', path: ['cayHangMuc', index, 'lyTrinhDenM'] });
    }
  });
  treeIssues(content.tienDo.congViec, ctx, ['tienDo', 'congViec']);
  const taskCodes = content.tienDo.congViec.map((task) => task.ma);
  const linked: { predecessorId: string; successorId: string }[] = [];
  content.tienDo.phuThuoc.forEach((dep, index) => {
    if (!taskCodes.includes(dep.viecTruoc) || !taskCodes.includes(dep.viecSau)) {
      ctx.addIssue({ code: 'custom', message: 'Phụ thuộc trỏ tới công việc không có trong mẫu.', path: ['tienDo', 'phuThuoc', index] });
      return;
    }
    if (createsCycle(linked, dep.viecTruoc, dep.viecSau)) {
      ctx.addIssue({ code: 'custom', message: 'Phụ thuộc tạo vòng lặp.', path: ['tienDo', 'phuThuoc', index] });
      return;
    }
    linked.push({ predecessorId: dep.viecTruoc, successorId: dep.viecSau });
  });
  content.boqMau.forEach((line, index) => duplicate(content.boqMau.map((row) => row.ma), index, line.ma, ctx, ['boqMau', index, 'ma']));
  content.dinhMuc.forEach((row, index) => {
    const key = `${row.maCongViecMau}\0${row.maVatTu}`;
    const keys = content.dinhMuc.map((item) => `${item.maCongViecMau}\0${item.maVatTu}`);
    if (keys.indexOf(key) !== index) ctx.addIssue({ code: 'custom', message: `Định mức "${row.maVatTu}" cho "${row.maCongViecMau}" bị trùng.`, path: ['dinhMuc', index] });
  });
  let ratioSum = 0;
  content.tyLeDuToan.forEach((row, index) => {
    duplicate(content.tyLeDuToan.map((item) => item.maKhoanMuc), index, row.maKhoanMuc, ctx, ['tyLeDuToan', index, 'maKhoanMuc']);
    ratioSum += row.tyLePhanVan;
  });
  if (ratioSum > 10_000) ctx.addIssue({ code: 'custom', message: 'Tổng tỷ lệ dự toán không được quá 10000 phần vạn.', path: ['tyLeDuToan'] });
  treeIssues(content.cayThuMuc, ctx, ['cayThuMuc']);
  treeIssues(content.hoSoHoanThanh, ctx, ['hoSoHoanThanh']);
  content.hoSoHoanThanh.forEach((item, index) => {
    if (!item.maCha) return;
    const parent = content.hoSoHoanThanh.find((row) => row.ma === item.maCha);
    if (parent && !parent.laNhom) ctx.addIssue({ code: 'custom', message: 'Mục cha phải là một nhóm.', path: ['hoSoHoanThanh', index, 'maCha'] });
  });
  content.kiemTraAnToan.forEach((row, index) => duplicate(content.kiemTraAnToan.map((item) => item.ma), index, row.ma, ctx, ['kiemTraAnToan', index, 'ma']));
  content.buocKhongApDung.forEach((row, index) => duplicate(content.buocKhongApDung.map((item) => item.maBuoc), index, row.maBuoc, ctx, ['buocKhongApDung', index, 'maBuoc']));
});

export type TemplateContent = z.infer<typeof ProjectTemplateContent>;

function unwrapSchema(schema: z.ZodType): z.ZodType {
  let current = schema;
  for (let guard = 0; guard < 8; guard += 1) {
    if (
      current instanceof z.ZodDefault || current instanceof z.ZodPrefault || current instanceof z.ZodOptional
      || current instanceof z.ZodNullable || current instanceof z.ZodCatch || current instanceof z.ZodNonOptional
    ) {
      current = current.unwrap() as z.ZodType;
      continue;
    }
    break;
  }
  return current;
}

/** Mọi tên khóa của lược đồ (kể cả khóa lồng), để soát không có đơn giá, tiền, đối tác, người, tệp. */
export function schemaKeys(schema: z.ZodType): string[] {
  const keys: string[] = [];
  const walk = (node: z.ZodType) => {
    const inner = unwrapSchema(node);
    if (inner instanceof z.ZodObject) {
      for (const [key, child] of Object.entries(inner.shape)) {
        keys.push(key);
        walk(child as z.ZodType);
      }
      return;
    }
    if (inner instanceof z.ZodArray) walk(inner.element as z.ZodType);
  };
  walk(schema);
  return keys;
}

/** Khóa cấm còn nằm trong một giá trị JSON đã dựng. */
export function forbiddenContentKeys(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => forbiddenContentKeys(item, `${path}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  const found: string[] = [];
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const here = path ? `${path}.${key}` : key;
    if (FORBIDDEN_CONTENT_KEY.test(key)) found.push(here);
    found.push(...forbiddenContentKeys(child, here));
  }
  return found;
}

export function emptyTemplateContent(): TemplateContent {
  return ProjectTemplateContent.parse({});
}

/** Cha đứng trước con. Nút không có cha trong danh sách được coi là gốc. Anh em giữ thứ tự gặp. */
export function orderByParent<T extends { ma: string; maCha: string | null }>(nodes: readonly T[]): T[] {
  const ids = new Set(nodes.map((node) => node.ma));
  const byParent = new Map<string | null, T[]>();
  for (const node of nodes) {
    const parent = node.maCha && ids.has(node.maCha) ? node.maCha : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), node]);
  }
  const ordered: T[] = [];
  const walk = (parent: string | null) => {
    for (const node of byParent.get(parent) ?? []) {
      ordered.push(node);
      walk(node.ma);
    }
  };
  walk(null);
  return ordered;
}

/**
 * Chia 10000 phần vạn theo số tiền (chỉ dùng lúc rút tỷ lệ, không ghi vào mẫu).
 * Phần dư đưa cho khoản có phần dư lớn nhất. Âm và 0 không lấy phần.
 */
export function ratiosFromAmounts(amounts: readonly bigint[]): number[] {
  const parts = amounts.map((amount) => (amount > 0n ? amount : 0n));
  const total = parts.reduce((sum, amount) => sum + amount, 0n);
  if (total === 0n) return parts.map(() => 0);
  const floors = parts.map((amount) => (amount * 10_000n) / total);
  const remainders = parts.map((amount) => (amount * 10_000n) % total);
  let left = Number(10_000n - floors.reduce((sum, amount) => sum + amount, 0n));
  const result = floors.map((amount) => Number(amount));
  const order = remainders
    .map((remainder, index) => ({ remainder, index }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (let i = 0; left > 0 && order.length > 0 && i < left + order.length; i += 1) {
    result[order[i % order.length].index] += 1;
    left -= 1;
  }
  return result;
}

export interface ScheduleSeed {
  ma: string;
  maCha: string | null;
  loai: 'TOM_TAT' | 'CONG_VIEC' | 'MOC';
  lechBatDauNgayLamViec: number;
  thoiLuongNgayLamViec: number;
}

export interface PlannedTaskDate {
  ma: string;
  batDau: Date;
  ketThuc: Date;
}

export interface PlannedSchedule {
  /** Ngày làm việc đầu tiên dùng làm mốc (ngày khởi công, hoặc ngày làm việc kế tiếp nếu ngày đó nghỉ). */
  ngayBatDau: Date;
  ngayKetThuc: Date | null;
  congViec: PlannedTaskDate[];
}

function copyDate(date: Date): Date {
  return new Date(date.getTime());
}

/** Ngày làm việc đầu tiên vào đúng `date` hoặc sau đó. */
export function firstWorkdayOnOrAfter(calendar: WorkCalendar, date: Date): Date {
  if (isWorkday(calendar, date)) return copyDate(date);
  return shiftWorkdays(calendar, date, 1);
}

/** Ngày kết thúc khi thời lượng tính cả hai đầu. Thời lượng 0 (mốc) thì trùng ngày bắt đầu. */
export function endFromDuration(calendar: WorkCalendar, start: Date, durationWorkdays: number): Date {
  if (durationWorkdays <= 1) return copyDate(start);
  return copyDate(shiftWorkdays(calendar, start, durationWorkdays - 1));
}

/**
 * Đổi độ lệch ngày làm việc thành ngày dương lịch. Việc cha lấy ngày theo việc con (cùng cách `rollupDates` của tiến độ).
 * Không có công việc thì `ngayKetThuc` là null và không dựng bản tiến độ.
 */
export function planSchedule(calendar: WorkCalendar, commencement: Date, tasks: readonly ScheduleSeed[]): PlannedSchedule {
  const day0 = firstWorkdayOnOrAfter(calendar, commencement);
  const dated = tasks.map((task) => {
    const start = shiftWorkdays(calendar, day0, task.lechBatDauNgayLamViec);
    const duration = task.loai === 'MOC' ? 0 : task.thoiLuongNgayLamViec;
    return { ma: task.ma, maCha: task.maCha, batDau: copyDate(start), ketThuc: endFromDuration(calendar, start, duration) };
  });
  const known = new Set(dated.map((task) => task.ma));
  const spans = rollupDates(dated.map((task) => ({
    id: task.ma,
    parentId: task.maCha && known.has(task.maCha) ? task.maCha : null,
    sortOrder: 0,
    plannedStart: task.batDau,
    plannedEnd: task.ketThuc,
  })));
  for (const task of dated) {
    const span = spans.get(task.ma);
    if (!span) continue;
    task.batDau = span.start;
    task.ketThuc = span.end;
  }
  if (!dated.length) return { ngayBatDau: day0, ngayKetThuc: null, congViec: [] };
  let start = dated[0].batDau;
  let end = dated[0].ketThuc;
  for (const task of dated) {
    if (task.batDau < start) start = task.batDau;
    if (task.ketThuc > end) end = task.ketThuc;
  }
  return { ngayBatDau: start, ngayKetThuc: end, congViec: dated.map(({ ma, batDau, ketThuc }) => ({ ma, batDau, ketThuc })) };
}

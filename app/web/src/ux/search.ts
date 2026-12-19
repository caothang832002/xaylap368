// UX mục A.4: ô tìm chung — dự án, người, hợp đồng, biên bản, vật tư, và tên việc ("lập nhật ký").
import type { MenuItem } from '../layout/menu';
import { canDo, type Me } from '../components/common';
import { searchPath } from '../docstore/search-model';

export interface ProjectHit {
  id: string;
  code: string;
  name: string;
}

export interface SearchHit {
  kind: 'du-an' | 'viec' | 'menu' | 'nguoi' | 'hop-dong' | 'bien-ban' | 'vat-tu' | 'ho-so';
  label: string;
  path: string;
}

/** Bỏ dấu để "lập nhật ký" khớp "lap nhat ky". Chữ đ thành d. */
export function foldVi(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().trim();
}

// Issue #53 (GPT 14/12): mỗi lệnh lập ghi quyền cần ở dự án đang chọn; thiếu quyền thì không chuyển tới trang lập.
const COMMANDS: { label: string; phrases: string[]; path: (projectId: string | null) => string; permission?: string }[] = [
  { label: 'Lập nhật ký', phrases: ['lap nhat ky', 'tao nhat ky'], path: (id) => (id ? `du-an/${id}/nhat-ky/lap` : 'du-an'), permission: 'NHAT_KY_LAP' },
  // Issue #53: "Yêu cầu nghiệm thu" mở thẻ Yêu cầu nghiệm thu (lập phiếu đề nghị, hẹn ngày); lập biên bản là việc riêng.
  { label: 'Yêu cầu nghiệm thu', phrases: ['yeu cau nghiem thu', 'de nghi nghiem thu'], path: (id) => (id ? `du-an/${id}/nghiem-thu/yeu-cau` : 'du-an'), permission: 'NGHIEM_THU_LAP' },
  // GY-0020: "biên bản nghiệm thu" không có chữ "lập" là đi tìm biên bản, không phải lệnh lập.
  { label: 'Lập biên bản nghiệm thu', phrases: ['lap bien ban nghiem thu', 'tao bien ban nghiem thu', 'lap nghiem thu'], path: (id) => (id ? `du-an/${id}/nghiem-thu/lap` : 'du-an'), permission: 'NGHIEM_THU_LAP' },
  { label: 'Đề xuất vật tư', phrases: ['de xuat vat tu', 'de xuat vat'], path: (id) => (id ? `du-an/${id}/kho/de-xuat` : 'du-an'), permission: 'VAT_TU_DE_XUAT' },
  { label: 'Chấm công', phrases: ['cham cong', 'lap cham cong'], path: (id) => (id ? `du-an/${id}/cham-cong/lap` : 'du-an'), permission: 'CHAM_CONG_LAP' },
  { label: 'Chụp ảnh hiện trường', phrases: ['chup anh', 'anh hien truong'], path: () => 'anh-hien-truong' },
];

function findCommand(query: string) {
  const folded = foldVi(query);
  if (folded.length < 3) return null;
  return COMMANDS.find((command) => command.phrases.some((phrase) => folded === phrase || folded.includes(phrase))) ?? null;
}

/** Lệnh đó có bị chặn với người này ở dự án đang chọn không. Chưa biết người dùng thì không chặn (máy chủ vẫn quyết). */
function blocked(command: { permission?: string }, projectId: string | null, me: Me | null | undefined): boolean {
  if (!command.permission || !me) return false;
  return !canDo(me, command.permission, projectId ?? 'BAT_KY');
}

/** Lệnh "việc" khớp câu tìm. Truyền `me` thì lệnh thiếu quyền ở dự án đang chọn trả null (xem `deniedCommand`). */
export function commandHit(query: string, projectId: string | null, me?: Me | null): SearchHit | null {
  const found = findCommand(query);
  if (!found || blocked(found, projectId, me)) return null;
  return { kind: 'viec', label: found.label, path: found.path(projectId) };
}

/** Tên lệnh khớp câu tìm nhưng người này không có quyền ở dự án đang chọn; null nếu không có. */
export function deniedCommand(query: string, projectId: string | null, me: Me | null | undefined): string | null {
  const found = findCommand(query);
  return found && blocked(found, projectId, me) ? found.label : null;
}

/**
 * Issue #53 (GPT 14/12 03:18): lệnh cần quyền khi chưa tải xong quyền người dùng (`me === null`).
 * Trả tên lệnh để ô tìm không mở trang lập mà báo chờ và thử lại. `me === undefined` (nơi gọi không xét quyền) thì null.
 */
export function pendingCommand(query: string, me: Me | null | undefined): string | null {
  if (me !== null) return null;
  const found = findCommand(query);
  return found?.permission ? found.label : null;
}

function projectLabel(project: ProjectHit): string {
  return `${project.code} — ${project.name}`;
}

/** Khớp cả mã, cả tên, hoặc cả dòng "mã — tên" thì mở thẳng. Khớp một mẩu thì chỉ đưa vào danh sách. */
export function exactProject(query: string, projects: readonly ProjectHit[]): ProjectHit | null {
  const folded = foldVi(query);
  if (!folded) return null;
  return projects.find((project) => foldVi(project.code) === folded || foldVi(project.name) === folded || foldVi(projectLabel(project)) === folded) ?? null;
}

export function projectHits(query: string, projects: readonly ProjectHit[]): SearchHit[] {
  const folded = foldVi(query);
  if (folded.length < 2) return [];
  return projects
    .filter((project) => foldVi(project.code).includes(folded) || foldVi(project.name).includes(folded))
    .slice(0, 5)
    .map((project) => ({ kind: 'du-an' as const, label: projectLabel(project), path: `du-an/${project.id}` }));
}

export function menuHits(query: string, items: readonly MenuItem[], projectId: string | null): SearchHit[] {
  const folded = foldVi(query);
  if (folded.length < 2) return [];
  return items
    .filter((item) => !item.soon && foldVi(item.label).includes(folded))
    .slice(0, 6)
    .map((item) => ({ kind: 'menu' as const, label: item.label, path: item.path(projectId) }));
}

/** GY-0020: dòng dẫn sang trang Tìm hồ sơ kèm từ khóa; chỉ khi người này có mục đó trong menu. */
export function docSearchHit(query: string, items: readonly MenuItem[]): SearchHit | null {
  const text = query.trim();
  if (text.length < 2 || !items.some((item) => item.id === 'tim-ho-so' && !item.soon)) return null;
  return { kind: 'ho-so', label: `Tìm trong hồ sơ: ${text}`, path: searchPath(text) };
}

function textOf(row: Record<string, unknown>): string {
  return ['hoTen', 'ten', 'ma', 'code', 'number', 'so', 'title', 'name'].map((key) => (typeof row[key] === 'string' ? row[key] : '')).join(' ');
}

function rowsOf(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object');
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    for (const key of ['muc', 'dong', 'items']) {
      if (Array.isArray(record[key])) return rowsOf(record[key]);
    }
  }
  return [];
}

/** Lọc một danh sách máy chủ theo chữ người gõ. Bỏ qua khi máy chủ từ chối. */
export function filterRows(body: unknown, query: string, kind: SearchHit['kind'], pathOf: (row: Record<string, unknown>) => string | null, limit = 5): SearchHit[] {
  const folded = foldVi(query);
  const hits: SearchHit[] = [];
  for (const row of rowsOf(body)) {
    const label = textOf(row).trim();
    if (!label || !foldVi(label).includes(folded)) continue;
    const path = pathOf(row);
    if (!path) continue;
    hits.push({ kind, label, path });
    if (hits.length >= limit) break;
  }
  return hits;
}

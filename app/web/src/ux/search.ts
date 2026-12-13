// UX mục A.4: ô tìm chung — dự án, người, hợp đồng, biên bản, vật tư, và tên việc ("lập nhật ký").
import type { MenuItem } from '../layout/menu';

export interface ProjectHit {
  id: string;
  code: string;
  name: string;
}

export interface SearchHit {
  kind: 'du-an' | 'viec' | 'menu' | 'nguoi' | 'hop-dong' | 'bien-ban' | 'vat-tu';
  label: string;
  path: string;
}

/** Bỏ dấu để "lập nhật ký" khớp "lap nhat ky". Chữ đ thành d. */
export function foldVi(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().trim();
}

const COMMANDS: { label: string; phrases: string[]; path: (projectId: string | null) => string }[] = [
  { label: 'Lập nhật ký', phrases: ['lap nhat ky', 'tao nhat ky'], path: (id) => (id ? `du-an/${id}/nhat-ky/lap` : 'du-an') },
  // Issue #53: "Yêu cầu nghiệm thu" mở thẻ Yêu cầu nghiệm thu (lập phiếu đề nghị, hẹn ngày); lập biên bản là việc riêng.
  { label: 'Yêu cầu nghiệm thu', phrases: ['yeu cau nghiem thu', 'de nghi nghiem thu'], path: (id) => (id ? `du-an/${id}/nghiem-thu/yeu-cau` : 'du-an') },
  { label: 'Lập biên bản nghiệm thu', phrases: ['lap bien ban nghiem thu', 'bien ban nghiem thu', 'lap nghiem thu'], path: (id) => (id ? `du-an/${id}/nghiem-thu/lap` : 'du-an') },
  { label: 'Đề xuất vật tư', phrases: ['de xuat vat tu', 'de xuat vat'], path: (id) => (id ? `du-an/${id}/kho/de-xuat` : 'du-an') },
  { label: 'Chấm công', phrases: ['cham cong', 'lap cham cong'], path: (id) => (id ? `du-an/${id}/cham-cong/lap` : 'du-an') },
  { label: 'Chụp ảnh hiện trường', phrases: ['chup anh', 'anh hien truong'], path: () => 'anh-hien-truong' },
];

export function commandHit(query: string, projectId: string | null): SearchHit | null {
  const folded = foldVi(query);
  if (folded.length < 3) return null;
  const found = COMMANDS.find((command) => command.phrases.some((phrase) => folded === phrase || folded.includes(phrase)));
  if (!found) return null;
  return { kind: 'viec', label: found.label, path: found.path(projectId) };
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

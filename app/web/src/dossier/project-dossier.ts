// M27-2 (docs/58 mục F.6 số 1, 3): hàm thuần của màn hình Hồ sơ dự án và cây mẫu.
// Máy chủ quyết định quyền và nội dung; ở đây chỉ xếp cây, nhãn và thứ tự để giao diện không tự tính.
import { formatDate } from '../format';

export interface DossierFolder {
  id: string;
  maMau: string | null;
  ten: string;
  chaId: string | null;
  thuTu: number;
  loai: string;
  tuGom: string | null;
  vaiTroNgoai: string[];
  quyenXem: string | null;
  ngoaiDuocTaiLen: boolean;
  chiDoc: boolean;
}

export interface DossierFile {
  id: string;
  tenTep: string;
  sha256: string;
  kichThuoc: number;
  loaiTep?: string | null;
}

export interface DossierVersion {
  id: string;
  so: number;
  ghiChu: string | null;
  tep: DossierFile | null;
  nguoiTaiId: string | null;
  nguoi: string | null;
  luc: string;
}

export interface DossierDocument {
  id: string;
  ten: string;
  moTa: string | null;
  soVanBan: string | null;
  ngayVanBan: string | null;
  noiBanHanh: string | null;
  chieu: string | null;
  nhan: string[];
  trangThai: string;
  lyDoHuy: string | null;
  thuMucId: string;
  phienBan: DossierVersion[];
}

export interface CollectedItem {
  nguon: string;
  ten: string;
  lienKet: string | null;
  thuMucId?: string;
  tep: DossierFile[];
}

export interface TemplateNode {
  ma: string;
  ten: string;
  maCha: string | null;
  thuTu: number;
  tuGom: string | null;
  vaiTroNgoai: string[];
  quyenXem: string | null;
}

/** Khớp `COLLECT_LABELS` của máy chủ (docs/58 mục F.3). */
export const COLLECT_LABELS: Record<string, string> = {
  HOP_DONG: 'Hợp đồng',
  TIEN_DO: 'Tiến độ',
  DU_TOAN: 'Dự toán, chi phí',
  BAN_VE: 'Bản vẽ',
  HOI_DAP: 'Hỏi đáp kỹ thuật',
  DE_TRINH: 'Đề trình',
  VAT_LIEU: 'Hồ sơ vật liệu',
  NGHIEM_THU: 'Nghiệm thu',
  THAY_DOI: 'Thay đổi hợp đồng',
  BAO_CAO: 'Báo cáo',
  AN_TOAN: 'An toàn, môi trường',
  HO_SO_HOAN_THANH: 'Hồ sơ hoàn thành',
  VAN_THU: 'Văn thư đến – đi', // M28-3
};

export const EXTERNAL_ROLE_OPTIONS = [
  ['TU_VAN_GIAM_SAT', 'Tư vấn giám sát'],
  ['CHU_DAU_TU', 'Chủ đầu tư'],
  ['THAU_PHU', 'Thầu phụ'],
] as const;

export const DOCUMENT_STATUS_LABELS: Record<string, string> = {
  HIEN_HANH: 'Hiện hành',
  THAY_THE: 'Đã thay thế',
  HUY: 'Đã hủy',
};

export const DIRECTION_LABELS: Record<string, string> = {
  DEN: 'Đến',
  DI: 'Đi',
  NOI_BO: 'Nội bộ',
};

const CODE = /^[A-Za-z0-9_-]{1,40}$/;

export function isAutoFolder(folder: Pick<DossierFolder, 'loai' | 'chiDoc'>): boolean {
  return folder.loai === 'TU_GOM' || folder.chiDoc;
}

function byOrder<T extends { thuTu: number; ten?: string; ma?: string }>(a: T, b: T): number {
  return a.thuTu - b.thuTu || (a.ten ?? a.ma ?? '').localeCompare(b.ten ?? b.ma ?? '', 'vi');
}

/** Cây thư mục xếp trước theo cha rồi thứ tự, kèm cấp để thụt lề. Thư mục mồ côi (cha không thấy) đưa lên gốc. */
export function orderedFolders(folders: readonly DossierFolder[]): (DossierFolder & { cap: number })[] {
  const byParent = new Map<string | null, DossierFolder[]>();
  const ids = new Set(folders.map((folder) => folder.id));
  for (const folder of folders) {
    const parent = folder.chaId && ids.has(folder.chaId) ? folder.chaId : null;
    const list = byParent.get(parent) ?? [];
    list.push(folder);
    byParent.set(parent, list);
  }
  for (const list of byParent.values()) list.sort(byOrder);
  const out: (DossierFolder & { cap: number })[] = [];
  const walk = (parentId: string | null, cap: number) => {
    for (const folder of byParent.get(parentId) ?? []) {
      out.push({ ...folder, cap });
      walk(folder.id, cap + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function childFolders(folders: readonly DossierFolder[], parentId: string | null): DossierFolder[] {
  return folders.filter((folder) => folder.chaId === parentId).sort(byOrder);
}

/** Đường dẫn từ gốc tới thư mục đang mở. */
export function folderAncestors(folders: readonly DossierFolder[], folderId: string | null): DossierFolder[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const chain: DossierFolder[] = [];
  const seen = new Set<string>();
  let current = byId.get(folderId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.chaId ? byId.get(current.chaId) : undefined;
  }
  return chain;
}

export function latestVersion(document: DossierDocument): DossierVersion | null {
  return document.phienBan.reduce<DossierVersion | null>((best, version) => (!best || version.so > best.so ? version : best), null);
}

/** Ngày trên danh sách: ngày văn bản nếu có, không thì ngày tải phiên bản mới nhất theo giờ Việt Nam. */
export function documentDateText(document: DossierDocument): string {
  if (document.ngayVanBan) return formatDate(document.ngayVanBan);
  const latest = latestVersion(document);
  if (!latest?.luc) return '—';
  const at = new Date(latest.luc);
  if (Number.isNaN(at.getTime())) return '—';
  const vn = new Date(at.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return formatDate(vn);
}

export function documentPerson(document: DossierDocument): string {
  return latestVersion(document)?.nguoi || '—';
}

export function documentVersionText(document: DossierDocument): string {
  const latest = latestVersion(document);
  return latest ? String(latest.so) : '—';
}

/** Ảnh và PDF xem trước được; tệp khác chỉ tải. */
export function previewKind(mime: string | null | undefined, fileName: string): 'anh' | 'pdf' | null {
  const type = (mime ?? '').toLowerCase();
  const name = fileName.toLowerCase();
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/.test(name)) return 'anh';
  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  return null;
}

export function latestPreview(document: DossierDocument): DossierVersion | null {
  const versions = [...document.phienBan].sort((a, b) => b.so - a.so);
  return versions.find((version) => version.tep && previewKind(version.tep.loaiTep, version.tep.tenTep)) ?? versions.find((version) => version.tep) ?? null;
}

export function fileSizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

export function folderPath(projectId: string, folderId?: string | null, documentId?: string | null): string {
  const base = `du-an/${projectId}/kho-ho-so`;
  if (documentId && folderId) return `${base}/thu-muc/${folderId}/tai-lieu/${documentId}`;
  if (documentId) return `${base}/tai-lieu/${documentId}`;
  if (folderId) return `${base}/thu-muc/${folderId}`;
  return base;
}

function byTemplate(a: TemplateNode, b: TemplateNode): number {
  return a.thuTu - b.thuTu || a.ma.localeCompare(b.ma, 'vi');
}

export function orderedTemplate(nodes: readonly TemplateNode[]): (TemplateNode & { cap: number })[] {
  const byParent = new Map<string | null, TemplateNode[]>();
  const codes = new Set(nodes.map((node) => node.ma));
  for (const node of nodes) {
    const parent = node.maCha && codes.has(node.maCha) ? node.maCha : null;
    const list = byParent.get(parent) ?? [];
    list.push(node);
    byParent.set(parent, list);
  }
  for (const list of byParent.values()) list.sort(byTemplate);
  const out: (TemplateNode & { cap: number })[] = [];
  const walk = (parent: string | null, cap: number) => {
    for (const node of byParent.get(parent) ?? []) {
      out.push({ ...node, cap });
      walk(node.ma, cap + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function siblingPlace(nodes: readonly TemplateNode[], ma: string): { index: number; count: number } {
  const node = nodes.find((item) => item.ma === ma);
  if (!node) return { index: -1, count: 0 };
  const siblings = nodes.filter((item) => item.maCha === node.maCha).sort(byTemplate);
  return { index: siblings.findIndex((item) => item.ma === ma), count: siblings.length };
}

/** Đổi thứ tự trong cùng thư mục cha. Nút lên ở đầu hoặc xuống ở cuối thì giữ nguyên. */
export function moveTemplate(nodes: readonly TemplateNode[], ma: string, direction: 'len' | 'xuong'): TemplateNode[] {
  const node = nodes.find((item) => item.ma === ma);
  if (!node) return nodes.map((item) => ({ ...item }));
  const siblings = nodes.filter((item) => item.maCha === node.maCha).sort(byTemplate);
  const index = siblings.findIndex((item) => item.ma === ma);
  const target = direction === 'len' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= siblings.length) return nodes.map((item) => ({ ...item, vaiTroNgoai: [...item.vaiTroNgoai] }));
  const next = [...siblings];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item!);
  const order = new Map(next.map((row, i) => [row.ma, i]));
  return nodes.map((row) => (order.has(row.ma) ? { ...row, vaiTroNgoai: [...row.vaiTroNgoai], thuTu: order.get(row.ma)! } : { ...row, vaiTroNgoai: [...row.vaiTroNgoai] }));
}

export function patchTemplate(nodes: readonly TemplateNode[], ma: string, patch: Partial<Pick<TemplateNode, 'ten' | 'tuGom' | 'vaiTroNgoai'>>): TemplateNode[] {
  return nodes.map((node) => (node.ma === ma ? { ...node, ...patch, vaiTroNgoai: patch.vaiTroNgoai ? [...patch.vaiTroNgoai] : [...node.vaiTroNgoai] } : { ...node, vaiTroNgoai: [...node.vaiTroNgoai] }));
}

export function toggleExternalRole(nodes: readonly TemplateNode[], ma: string, role: string): TemplateNode[] {
  return nodes.map((node) => {
    if (node.ma !== ma) return { ...node, vaiTroNgoai: [...node.vaiTroNgoai] };
    const has = node.vaiTroNgoai.includes(role);
    return { ...node, vaiTroNgoai: has ? node.vaiTroNgoai.filter((item) => item !== role) : [...node.vaiTroNgoai, role] };
  });
}

export function nextTemplateCode(nodes: readonly { ma: string }[]): string {
  const used = new Set(nodes.map((node) => node.ma));
  let n = nodes.length + 1;
  let code = `M${String(n).padStart(2, '0')}`;
  while (used.has(code)) {
    n += 1;
    code = `M${String(n).padStart(2, '0')}`;
  }
  return code.slice(0, 40);
}

export function addTemplate(nodes: readonly TemplateNode[], input: { ma: string; ten: string; maCha: string | null; tuGom: string | null; vaiTroNgoai: string[] }): { nodes: TemplateNode[]; error: string | null } {
  const ma = input.ma.trim();
  const ten = input.ten.trim();
  if (!CODE.test(ma)) return { nodes: [...nodes], error: 'Mã thư mục chỉ gồm chữ, số, gạch, tối đa 40 ký tự.' };
  if (nodes.some((node) => node.ma === ma)) return { nodes: [...nodes], error: `Mã "${ma}" đã có trong cây mẫu.` };
  if (!ten) return { nodes: [...nodes], error: 'Cần tên thư mục.' };
  if (ten.length > 200) return { nodes: [...nodes], error: 'Tên thư mục tối đa 200 ký tự.' };
  if (input.maCha && !nodes.some((node) => node.ma === input.maCha)) return { nodes: [...nodes], error: 'Thư mục cha không có trong cây mẫu.' };
  if (input.tuGom && !(input.tuGom in COLLECT_LABELS)) return { nodes: [...nodes], error: 'Cách tự gom không có trong danh mục.' };
  const siblings = nodes.filter((node) => node.maCha === input.maCha);
  const thuTu = siblings.reduce((max, node) => Math.max(max, node.thuTu), -1) + 1;
  const created: TemplateNode = {
    ma,
    ten,
    maCha: input.maCha,
    thuTu,
    tuGom: input.tuGom,
    vaiTroNgoai: [...new Set(input.vaiTroNgoai)],
    quyenXem: null,
  };
  return { nodes: [...nodes.map((node) => ({ ...node, vaiTroNgoai: [...node.vaiTroNgoai] })), created], error: null };
}

/** Lỗi tiếng Việt trước khi gửi. Máy chủ vẫn kiểm lại. */
export function templateProblem(nodes: readonly TemplateNode[]): string | null {
  const seen = new Set<string>();
  const byMa = new Map(nodes.map((node) => [node.ma, node]));
  for (const node of nodes) {
    if (!CODE.test(node.ma)) return `Mã "${node.ma}" không hợp lệ.`;
    if (seen.has(node.ma)) return `Mã "${node.ma}" bị lặp.`;
    seen.add(node.ma);
    if (!node.ten.trim()) return `Thư mục "${node.ma}" chưa có tên.`;
    if (node.maCha && !byMa.has(node.maCha)) return `Thư mục cha "${node.maCha}" không có trong cây mẫu.`;
    if (node.tuGom && !(node.tuGom in COLLECT_LABELS)) return `Cách tự gom của "${node.ma}" không có trong danh mục.`;
    const walk = new Set<string>();
    let parent = node.maCha;
    while (parent) {
      if (parent === node.ma || walk.has(parent)) return `Cây mẫu bị vòng tại "${node.ma}".`;
      walk.add(parent);
      parent = byMa.get(parent)?.maCha ?? null;
    }
  }
  return null;
}

// SX-13: dấu vết một hồ sơ trên giao diện. Lọc nhóm ở máy người xem; danh sách và chữ là của máy chủ.

export type TrailGroup = 'SUA' | 'DUYET' | 'KY' | 'KHAC';
export type TrailFilter = 'TAT_CA' | 'SUA' | 'DUYET' | 'KY';

export interface TrailRow {
  id: string;
  luc: string;
  nguoi: string;
  nhom: TrailGroup;
  hanhDong: string;
  nhan: string;
  moTa: string | null;
}

export interface TrailView {
  loai: string;
  id: string;
  loaiNhan: string;
  tieuDe: string;
  duAnId: string | null;
  chiXem: boolean;
  conNua: boolean;
  dong: TrailRow[];
}

export const GROUP_LABELS: Record<TrailGroup, string> = {
  SUA: 'Sửa',
  DUYET: 'Duyệt',
  KY: 'Ký',
  KHAC: 'Khác',
};

export const GROUP_TONES = {
  SUA: 'nhap',
  DUYET: 'cho',
  KY: 'dat',
  KHAC: 'tin',
} as const;

export const TRAIL_FILTERS: { id: TrailFilter; label: string }[] = [
  { id: 'TAT_CA', label: 'Tất cả' },
  { id: 'SUA', label: 'Sửa' },
  { id: 'DUYET', label: 'Duyệt' },
  { id: 'KY', label: 'Ký' },
];

export function trailPath(loai: string, id: string): string {
  return `dau-vet/${loai}/${id}`;
}

export function filterTrail(rows: readonly TrailRow[], filter: TrailFilter): TrailRow[] {
  if (filter === 'TAT_CA') return [...rows];
  return rows.filter((row) => row.nhom === filter);
}

/** Giờ Việt Nam (UTC+7), dd/mm/yyyy HH:mm. */
export function formatTrailTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const local = new Date(date.getTime() + 7 * 3600 * 1000).toISOString();
  const [year, month, day] = local.slice(0, 10).split('-');
  return `${day}/${month}/${year} ${local.slice(11, 16)}`;
}

// SX-11 (docs/73): hàm thuần cho ảnh flycam và ảnh toàn tuyến theo đợt — chuẩn hóa lý trình, tổng hợp đợt, ghép cặp so hai đợt.
import { formatChainage, parseChainage } from '../wbs/chainage.js';

export const DRONE_PHOTO_KINDS = ['FLYCAM', 'TOAN_TUYEN'] as const;
export type DronePhotoKindValue = (typeof DRONE_PHOTO_KINDS)[number];

export const DRONE_PHOTO_KIND_LABELS: Record<DronePhotoKindValue, string> = {
  FLYCAM: 'Ảnh flycam',
  TOAN_TUYEN: 'Ảnh toàn tuyến',
};

export const DEFAULT_COMPARE_TOLERANCE_M = 50;
export const MAX_COMPARE_TOLERANCE_M = 5000;

export function dayText(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function batchNameOf(value: string): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, 120);
}

/** Chuyển chuỗi lý trình dạng "Km1+250" thành số nguyên mét; chuỗi trống trả null. */
export function parseOptionalChainage(text: string | null | undefined): { value: number | null; error: string | null } {
  if (text == null) return { value: null, error: null };
  const trimmed = text.trim();
  if (!trimmed) return { value: null, error: null };
  const parsed = parseChainage(trimmed);
  if (parsed === null) return { value: null, error: 'Lý trình phải có dạng Km1+250.' };
  return { value: parsed, error: null };
}

/** Hiển thị một điểm hoặc đoạn lý trình (ví dụ "Km1+250" hoặc "Km1+000 – Km1+500"). */
export function formatChainageSpan(fromM: number | null, toM: number | null): string | null {
  if (fromM === null) return null;
  if (toM === null || toM === fromM) return formatChainage(fromM);
  return `${formatChainage(fromM)} – ${formatChainage(toM)}`;
}

/** Ảnh ở đoạn [photoFromM, photoToM ?? photoFromM] có giao với khoảng lọc [filterFromM, filterToM] không. */
export function overlapsChainageRange(
  photoFromM: number,
  photoToM: number | null,
  filterFromM: number | null,
  filterToM: number | null,
): boolean {
  const end = photoToM ?? photoFromM;
  if (filterFromM !== null && end < filterFromM) return false;
  if (filterToM !== null && photoFromM > filterToM) return false;
  return true;
}

export interface DroneBatchRow {
  id: string;
  projectId: string;
  name: string;
  capturedOn: Date;
  chainageFromM: number | null;
  chainageToM: number | null;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
}

export interface DronePhotoRow {
  id: string;
  projectId: string;
  batchId: string;
  kind: DronePhotoKindValue;
  title: string | null;
  capturedOn: Date;
  chainageFromM: number;
  chainageToM: number | null;
  wbsNodeId: string | null;
  altitudeM: number | null;
  headingDeg: number | null;
  fileName: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  note: string | null;
  createdAt: Date;
}

export interface DronePhotoView {
  id: string;
  duAnId: string;
  dotId: string;
  loai: DronePhotoKindValue;
  tenLoai: string;
  tieuDe: string | null;
  ngayChup: string;
  lyTrinhTuM: number;
  lyTrinhDenM: number | null;
  lyTrinhTu: string;
  lyTrinhDen: string | null;
  lyTrinh: string;
  hangMucId: string | null;
  tenHangMuc: string | null;
  doCaoMet: number | null;
  huongDo: number | null;
  tep: string;
  kichThuoc: number;
  rong: number | null;
  cao: number | null;
  ghiChu: string | null;
  luc: Date;
}

export interface DroneBatchSummary {
  id: string;
  duAnId: string;
  ten: string;
  ngayChup: string;
  lyTrinhTuM: number | null;
  lyTrinhDenM: number | null;
  lyTrinhTu: string | null;
  lyTrinhDen: string | null;
  lyTrinh: string | null;
  ghiChu: string | null;
  soAnh: number;
  soAnhFlycam: number;
  soAnhToanTuyen: number;
  phamViAnhTuM: number | null;
  phamViAnhDenM: number | null;
  phamViAnh: string | null;
  luc: Date;
}

export function dronePhotoView(row: DronePhotoRow, wbsName: string | null = null): DronePhotoView {
  return {
    id: row.id,
    duAnId: row.projectId,
    dotId: row.batchId,
    loai: row.kind,
    tenLoai: DRONE_PHOTO_KIND_LABELS[row.kind],
    tieuDe: row.title,
    ngayChup: dayText(row.capturedOn),
    lyTrinhTuM: row.chainageFromM,
    lyTrinhDenM: row.chainageToM,
    lyTrinhTu: formatChainage(row.chainageFromM),
    lyTrinhDen: row.chainageToM !== null ? formatChainage(row.chainageToM) : null,
    lyTrinh: formatChainageSpan(row.chainageFromM, row.chainageToM)!,
    hangMucId: row.wbsNodeId,
    tenHangMuc: wbsName,
    doCaoMet: row.altitudeM,
    huongDo: row.headingDeg,
    tep: row.fileName,
    kichThuoc: row.byteSize,
    rong: row.width,
    cao: row.height,
    ghiChu: row.note,
    luc: row.createdAt,
  };
}

export function chainageSpanOfPhotos(photos: readonly { chainageFromM: number; chainageToM: number | null }[]): { fromM: number; toM: number; text: string } | null {
  if (photos.length === 0) return null;
  let minM = photos[0].chainageFromM;
  let maxM = photos[0].chainageToM ?? photos[0].chainageFromM;
  for (const photo of photos) {
    if (photo.chainageFromM < minM) minM = photo.chainageFromM;
    const end = photo.chainageToM ?? photo.chainageFromM;
    if (end > maxM) maxM = end;
  }
  return { fromM: minM, toM: maxM, text: formatChainageSpan(minM, maxM)! };
}

export function droneBatchView(
  row: DroneBatchRow,
  photos: readonly { kind: DronePhotoKindValue; chainageFromM: number; chainageToM: number | null }[],
): DroneBatchSummary {
  let flycam = 0;
  let corridor = 0;
  for (const photo of photos) {
    if (photo.kind === 'TOAN_TUYEN') corridor += 1;
    else flycam += 1;
  }
  const span = chainageSpanOfPhotos(photos);
  return {
    id: row.id,
    duAnId: row.projectId,
    ten: row.name,
    ngayChup: dayText(row.capturedOn),
    lyTrinhTuM: row.chainageFromM,
    lyTrinhDenM: row.chainageToM,
    lyTrinhTu: row.chainageFromM !== null ? formatChainage(row.chainageFromM) : null,
    lyTrinhDen: row.chainageToM !== null ? formatChainage(row.chainageToM) : null,
    lyTrinh: formatChainageSpan(row.chainageFromM, row.chainageToM),
    ghiChu: row.note,
    soAnh: photos.length,
    soAnhFlycam: flycam,
    soAnhToanTuyen: corridor,
    phamViAnhTuM: span?.fromM ?? null,
    phamViAnhDenM: span?.toM ?? null,
    phamViAnh: span?.text ?? null,
    luc: row.createdAt,
  };
}

export type CompareStatus = 'KHOP' | 'CHI_DOT_TRUOC' | 'CHI_DOT_SAU';

export interface ComparePair {
  khoa: string;
  loai: DronePhotoKindValue;
  tenLoai: string;
  trangThai: CompareStatus;
  lyTrinhM: number;
  lyTrinh: string;
  lechMet: number | null;
  trai: DronePhotoView | null;
  phai: DronePhotoView | null;
}

export interface CompareResult {
  thongKe: {
    tongDong: number;
    soCapKhop: number;
    chiDotTruoc: number;
    chiDotSau: number;
    dungSaiMet: number;
  };
  cap: ComparePair[];
}

export interface CompareOptions {
  kind?: DronePhotoKindValue | null;
  fromM?: number | null;
  toM?: number | null;
  toleranceM?: number;
}

function intervalGapM(aFrom: number, aTo: number, bFrom: number, bTo: number): number {
  if (Math.max(aFrom, bFrom) <= Math.min(aTo, bTo)) return 0;
  return Math.max(aFrom - bTo, bFrom - aTo);
}

function midpoint(fromM: number, toM: number | null): number {
  const end = toM ?? fromM;
  return (fromM + end) / 2;
}

function kindOrder(kind: DronePhotoKindValue): number {
  return kind === 'TOAN_TUYEN' ? 0 : 1;
}

/**
 * Ghép cặp ảnh của hai đợt theo cùng loại ảnh và lý trình gần nhất trong ngưỡng dungSaiMet (mặc định 50 m).
 * Hai ảnh cùng loại giao nhau về đoạn lý trình (gap = 0) được ưu tiên ghép trước; lệch lý trình giữ rõ bằng mét.
 */
export function compareDroneBatches(
  leftPhotos: readonly DronePhotoView[],
  rightPhotos: readonly DronePhotoView[],
  options: CompareOptions = {},
): CompareResult {
  const toleranceM = Math.max(0, Math.min(MAX_COMPARE_TOLERANCE_M, Math.trunc(options.toleranceM ?? DEFAULT_COMPARE_TOLERANCE_M)));
  const filterOne = (photo: DronePhotoView) => {
    if (options.kind && photo.loai !== options.kind) return false;
    return overlapsChainageRange(photo.lyTrinhTuM, photo.lyTrinhDenM, options.fromM ?? null, options.toM ?? null);
  };
  const left = leftPhotos.filter(filterOne);
  const right = rightPhotos.filter(filterOne);

  const pairs: ComparePair[] = [];
  let matchedCount = 0;
  let leftOnlyCount = 0;
  let rightOnlyCount = 0;

  for (const kind of DRONE_PHOTO_KINDS) {
    const lList = left.filter((p) => p.loai === kind);
    const rList = right.filter((p) => p.loai === kind);
    if (lList.length === 0 && rList.length === 0) continue;

    type Candidate = { li: number; ri: number; gap: number; midDiff: number; lFrom: number; rFrom: number; lId: string; rId: string };
    const candidates: Candidate[] = [];
    for (let li = 0; li < lList.length; li++) {
      const l = lList[li];
      const lEnd = l.lyTrinhDenM ?? l.lyTrinhTuM;
      const lMid = midpoint(l.lyTrinhTuM, l.lyTrinhDenM);
      for (let ri = 0; ri < rList.length; ri++) {
        const r = rList[ri];
        const rEnd = r.lyTrinhDenM ?? r.lyTrinhTuM;
        const gap = intervalGapM(l.lyTrinhTuM, lEnd, r.lyTrinhTuM, rEnd);
        if (gap <= toleranceM) {
          const midDiff = Math.round(Math.abs(lMid - midpoint(r.lyTrinhTuM, r.lyTrinhDenM)));
          candidates.push({ li, ri, gap, midDiff, lFrom: l.lyTrinhTuM, rFrom: r.lyTrinhTuM, lId: l.id, rId: r.id });
        }
      }
    }

    candidates.sort((a, b) => a.gap - b.gap || a.midDiff - b.midDiff || a.lFrom - b.lFrom || a.rFrom - b.rFrom || a.lId.localeCompare(b.lId) || a.rId.localeCompare(b.rId));

    const usedLeft = new Set<number>();
    const usedRight = new Set<number>();
    for (const c of candidates) {
      if (usedLeft.has(c.li) || usedRight.has(c.ri)) continue;
      usedLeft.add(c.li);
      usedRight.add(c.ri);
      const l = lList[c.li];
      const r = rList[c.ri];
      const fromM = Math.min(l.lyTrinhTuM, r.lyTrinhTuM);
      const toCandidates = [l.lyTrinhDenM, r.lyTrinhDenM].filter((v): v is number => v !== null);
      const toM = toCandidates.length ? Math.max(...toCandidates) : (l.lyTrinhTuM === r.lyTrinhTuM ? null : Math.max(l.lyTrinhTuM, r.lyTrinhTuM));
      matchedCount += 1;
      pairs.push({
        khoa: `KHOP:${l.id}:${r.id}`,
        loai: kind,
        tenLoai: DRONE_PHOTO_KIND_LABELS[kind],
        trangThai: 'KHOP',
        lyTrinhM: fromM,
        lyTrinh: formatChainageSpan(fromM, toM)!,
        lechMet: c.midDiff,
        trai: l,
        phai: r,
      });
    }

    for (let li = 0; li < lList.length; li++) {
      if (usedLeft.has(li)) continue;
      const l = lList[li];
      leftOnlyCount += 1;
      pairs.push({
        khoa: `TRAI:${l.id}`,
        loai: kind,
        tenLoai: DRONE_PHOTO_KIND_LABELS[kind],
        trangThai: 'CHI_DOT_TRUOC',
        lyTrinhM: l.lyTrinhTuM,
        lyTrinh: l.lyTrinh,
        lechMet: null,
        trai: l,
        phai: null,
      });
    }

    for (let ri = 0; ri < rList.length; ri++) {
      if (usedRight.has(ri)) continue;
      const r = rList[ri];
      rightOnlyCount += 1;
      pairs.push({
        khoa: `PHAI:${r.id}`,
        loai: kind,
        tenLoai: DRONE_PHOTO_KIND_LABELS[kind],
        trangThai: 'CHI_DOT_SAU',
        lyTrinhM: r.lyTrinhTuM,
        lyTrinh: r.lyTrinh,
        lechMet: null,
        trai: null,
        phai: r,
      });
    }
  }

  pairs.sort((a, b) => a.lyTrinhM - b.lyTrinhM || kindOrder(a.loai) - kindOrder(b.loai) || a.khoa.localeCompare(b.khoa));

  return {
    thongKe: {
      tongDong: pairs.length,
      soCapKhop: matchedCount,
      chiDotTruoc: leftOnlyCount,
      chiDotSau: rightOnlyCount,
      dungSaiMet: toleranceM,
    },
    cap: pairs,
  };
}

// docs/73 SX-4: lắp thẻ quét của một vị trí. Quyền từng mục giống khi mở mục đó trong phần mềm.
// Đúng vị trí = mục gắn tay, cộng bản vẽ, lỗi và ảnh tồn tại của đúng hạng mục. Không ghép theo lý trình hay theo tên.
import type { UserContext } from '../access/user-context.js';
import { externalGateOpen } from '../access/external-access.js';
import { zUuid } from '../common/validation.js';
import { canViewDocument, documentVisibility, loadDocAccess } from '../doc-store/access.js';
import { cameraPhotoClass, canReadFieldPhoto, lookupCameraKinds, shotAt, vietnamDay } from '../overview/field-photos.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { formatChainage } from '../wbs/chainage.js';

const CAP = 80;
const OPEN_ISSUE = new Set(['MO', 'DA_SUA']);
const ISSUE_GATE = { TU_VAN_GIAM_SAT: null, CHU_DAU_TU: null, THAU_PHU: 'thauPhuXemTonTai' } as const;
/** GY-0023b: như BEN_GIAM_SAT ở GET nghiem-thu/bien-ban/:id. Nháp và nghiệm thu nội bộ do lớp lọc dòng ẩn với tài khoản ngoài. */
export const ACCEPTANCE_GATE = { TU_VAN_GIAM_SAT: null, CHU_DAU_TU: null } as const;

export const LOCATION_KIND_LABEL = { TRU: 'Trụ', NHIP: 'Nhịp', LY_TRINH: 'Lý trình' } as const;
export const LINK_KIND_LABEL = { ANH: 'Ảnh hiện trường', ANH_360: 'Ảnh 360', BAN_VE: 'Bản vẽ', HO_SO: 'Hồ sơ', LOI: 'Lỗi', NGHIEM_THU: 'Biên bản nghiệm thu' } as const;
const ACCEPTANCE_STATUS_LABEL = { NHAP: 'Nháp', CHO_KY: 'Chờ ký', DA_KY: 'Đã ký', HUY: 'Đã hủy' } as const;
const CONCLUSION_LABEL = { DAT: 'Đạt', DAT_CO_DIEU_KIEN: 'Đạt có điều kiện', KHONG_DAT: 'Không đạt' } as const;
const ISSUE_STATUS_LABEL: Record<string, string> = { MO: 'Đang mở', DA_SUA: 'Đã sửa, chờ đóng', DONG: 'Đã đóng', HUY: 'Đã hủy' };

export type LocationKind = keyof typeof LOCATION_KIND_LABEL;
export type LinkKind = keyof typeof LINK_KIND_LABEL;

export interface LocationTagRecord {
  id: string;
  projectId: string;
  kind: LocationKind;
  name: string;
  qrCode: string;
  wbsNodeId: string | null;
  chainageFromM: number | null;
  chainageToM: number | null;
  note: string | null;
  active: boolean;
}

export interface LocationHeader {
  id: string;
  duAnId: string;
  loaiViTri: LocationKind;
  tenLoai: string;
  ten: string;
  maQr: string;
  duongDan: string;
  hangMucId: string | null;
  tenHangMuc: string | null;
  lyTrinh: string | null;
  lyTrinhTu: string | null;
  lyTrinhDen: string | null;
  ghiChu: string | null;
  dangDung: boolean;
}

export interface LocationPhoto {
  id: string;
  nguon: 'HIEN_TRUONG' | 'ANH_360';
  ten: string;
  ngay: string;
  duongAnh: string;
}

export interface LocationCard extends LocationHeader {
  loai: 'VI_TRI';
  anh: LocationPhoto[];
  banVe: { id: string; soHieu: string; ten: string; duongDan: string }[];
  hoSo: { id: string; ten: string; soHieu: string | null; duongDan: string }[];
  nghiemThu: { id: string; so: string; phienBan: number; ngay: string; viTri: string | null; trangThai: string; tenTrangThai: string; tenKetLuan: string | null; daThayThe: boolean; duongDan: string }[];
  loiDangMo: { id: string; so: string; tieuDe: string; viTri: string; trangThai: string; tenTrangThai: string; mucDo: string; hanSua: string; duongDan: string }[];
  gan?: { loai: LinkKind; tenLoai: string; doiTuongId: string; ten: string; hienKhiQuet: boolean }[];
}

/** Tên vị trí: cắt đầu cuối, gộp khoảng trắng, tối đa 120 ký tự. */
export function locationNameOf(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 120);
}

export function chainageLabel(from: number | null, to: number | null): string | null {
  if (from === null) return null;
  const start = formatChainage(from);
  if (to === null || to === from) return start;
  return `${start} – ${formatChainage(to)}`;
}

export function locationHeader(tag: LocationTagRecord, tenHangMuc: string | null): LocationHeader {
  return {
    id: tag.id,
    duAnId: tag.projectId,
    loaiViTri: tag.kind,
    tenLoai: LOCATION_KIND_LABEL[tag.kind],
    ten: tag.name,
    maQr: tag.qrCode,
    duongDan: `nhan-qr/${tag.qrCode}`,
    hangMucId: tag.wbsNodeId,
    tenHangMuc,
    lyTrinh: chainageLabel(tag.chainageFromM, tag.chainageToM),
    lyTrinhTu: tag.chainageFromM === null ? null : formatChainage(tag.chainageFromM),
    lyTrinhDen: tag.chainageToM === null ? null : formatChainage(tag.chainageToM),
    ghiChu: tag.note,
    dangDung: tag.active,
  };
}

function idsOf(links: { kind: string; targetId: string }[], kind: LinkKind): string[] {
  return links.filter((link) => link.kind === kind).map((link) => link.targetId);
}

function dedupe<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
    if (out.length >= CAP) break;
  }
  return out;
}

function dayOf(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Tra mã tem vị trí trước máy và lô. null = không phải tem vị trí (để luồng cũ xử lý).
 * 'hidden' = tem có thật nhưng ngừng dùng hoặc ngoài phạm vi: 404, không rơi sang máy hay lô.
 */
export async function readLocationScan(prisma: PrismaService, me: UserContext, code: string): Promise<LocationCard | 'hidden' | null> {
  const tag = await prisma.locationTag.findFirst({ where: { qrCode: code } });
  if (!tag) return null;
  if (!tag.active) return 'hidden';
  const visible = zUuid.safeParse(tag.projectId).success
    ? await prisma.forUser(me).project.findUnique({ where: { id: tag.projectId }, select: { id: true } })
    : null;
  if (!visible) return 'hidden';
  return assembleLocationCard(prisma, me, tag, false);
}

export async function assembleLocationCard(prisma: PrismaService, me: UserContext, tag: LocationTagRecord, includeGan: boolean): Promise<LocationCard> {
  const scoped = prisma.forUser(me);
  const links = await scoped.locationTagLink.findMany({ where: { tagId: tag.id }, orderBy: { createdAt: 'asc' }, take: 400 });
  const gate = externalGateOpen(me, tag.projectId, ISSUE_GATE);
  const tenHangMuc = await wbsName(scoped, tag);

  const drawingIds = idsOf(links, 'BAN_VE');
  const issueIds = idsOf(links, 'LOI');
  const photoIds = idsOf(links, 'ANH');
  const photo360Ids = idsOf(links, 'ANH_360');
  const docIds = idsOf(links, 'HO_SO');
  const acceptanceIds = externalGateOpen(me, tag.projectId, ACCEPTANCE_GATE) ? idsOf(links, 'NGHIEM_THU') : [];

  const drawingOr = [...(drawingIds.length ? [{ id: { in: drawingIds } }] : []), ...(tag.wbsNodeId ? [{ wbsNodeId: tag.wbsNodeId }] : [])];
  const issueOr = [...(issueIds.length ? [{ id: { in: issueIds } }] : []), ...(tag.wbsNodeId ? [{ wbsNodeId: tag.wbsNodeId }] : [])];
  const [drawings, issues] = await Promise.all([
    drawingOr.length
      ? scoped.drawing.findMany({ where: { projectId: tag.projectId, OR: drawingOr }, select: { id: true, number: true, title: true, wbsNodeId: true }, take: 200 })
      : [],
    issueOr.length
      ? scoped.siteIssue.findMany({
          where: { projectId: tag.projectId, OR: issueOr },
          select: { id: true, number: true, title: true, location: true, status: true, severity: true, dueDate: true, wbsNodeId: true },
          take: 200,
        })
      : [],
  ]);

  const wbsIssueIds = tag.wbsNodeId ? issues.filter((issue) => issue.wbsNodeId === tag.wbsNodeId).map((issue) => issue.id) : [];
  const photoOr = [
    ...(photoIds.length ? [{ id: { in: photoIds } }] : []),
    ...(gate && wbsIssueIds.length ? [{ entityType: { in: ['SiteIssue', 'SiteIssueFix'] }, entityId: { in: wbsIssueIds } }] : []),
  ];
  const [attachments, photos360, documents, acceptances, replacements] = await Promise.all([
    photoOr.length
      ? scoped.attachment.findMany({
          where: { projectId: tag.projectId, mimeType: { startsWith: 'image/' }, OR: photoOr },
          select: { id: true, projectId: true, fileName: true, entityType: true, entityId: true, capturedAt: true, createdAt: true, mimeType: true },
          take: 200,
        })
      : [],
    photo360Ids.length
      ? scoped.sitePhoto360.findMany({
          where: { projectId: tag.projectId, id: { in: photo360Ids } },
          select: { id: true, spotKey: true, fileName: true, capturedOn: true },
          take: 200,
        })
      : [],
    docIds.length
      ? scoped.projectDocument.findMany({
          where: { projectId: tag.projectId, id: { in: docIds } },
          select: { id: true, name: true, documentNumber: true, status: true },
          take: 200,
        })
      : [],
    acceptanceIds.length
      ? scoped.acceptanceRecord.findMany({
          where: { projectId: tag.projectId, id: { in: acceptanceIds } },
          select: { id: true, number: true, date: true, location: true, status: true, conclusion: true, version: true },
        })
      : [],
    // PL-16: bản đã ký bị thay khi phiên bản mới cũng đã ký (như recordView).
    acceptanceIds.length
      ? scoped.acceptanceRecord.findMany({
          where: { projectId: tag.projectId, previousVersionId: { in: acceptanceIds }, status: 'DA_KY' },
          select: { previousVersionId: true },
        })
      : [],
  ]);

  const eventIds = attachments.filter((photo) => photo.entityType === 'CameraEvent').map((photo) => photo.entityId);
  const kinds = await lookupCameraKinds(prisma, eventIds);
  const readablePhotos = attachments.filter((photo) => canReadFieldPhoto(me, photo, cameraPhotoClass(photo.entityType, photo.entityType === 'CameraEvent' ? (kinds.get(photo.entityId) ?? null) : null)));
  const photoRank = new Map(photoIds.map((id, index) => [id, index]));
  readablePhotos.sort((a, b) => (photoRank.get(a.id) ?? 1000) - (photoRank.get(b.id) ?? 1000) || a.fileName.localeCompare(b.fileName, 'vi'));

  const photoById = new Map(readablePhotos.map((photo) => [photo.id, photo]));
  const photo360ById = new Map(photos360.map((photo) => [photo.id, photo]));
  const drawingById = new Map(drawings.map((drawing) => [drawing.id, drawing]));
  const issueById = new Map(issues.map((issue) => [issue.id, issue]));

  const access = docIds.length ? await loadDocAccess(prisma, me) : null;
  const docView = new Map<string, { visible: boolean; showOnScan: boolean; ten: string; soHieu: string | null }>();
  for (const document of documents) {
    const visible = access ? (await documentVisibility(prisma, me, document.id, access)).visible : await canViewDocument(prisma, me, document.id);
    if (!visible) continue;
    docView.set(document.id, { visible: true, showOnScan: document.status !== 'HUY', ten: document.name, soHieu: document.documentNumber });
  }

  const fieldPhotos: LocationPhoto[] = readablePhotos.slice(0, CAP).map((photo) => ({
    id: photo.id,
    nguon: 'HIEN_TRUONG',
    ten: photo.fileName,
    ngay: vietnamDay(shotAt(photo)),
    duongAnh: `/anh-hien-truong/${photo.id}/anh`,
  }));
  const aroundPhotos: LocationPhoto[] = photo360Ids.flatMap((id) => {
    const photo = photo360ById.get(id);
    return photo ? [{ id: photo.id, nguon: 'ANH_360' as const, ten: photo.spotKey || photo.fileName, ngay: dayOf(photo.capturedOn), duongAnh: `/anh-360/${photo.id}/tep` }] : [];
  });
  const anh = dedupe([...aroundPhotos, ...fieldPhotos]);

  const explicitDrawings = drawingIds.flatMap((id) => {
    const drawing = drawingById.get(id);
    return drawing ? [drawing] : [];
  });
  const autoDrawings = drawings.filter((drawing) => tag.wbsNodeId && drawing.wbsNodeId === tag.wbsNodeId).sort((a, b) => a.number.localeCompare(b.number, 'vi'));
  const banVe = dedupe([...explicitDrawings, ...autoDrawings]).map((drawing) => ({
    id: drawing.id,
    soHieu: drawing.number,
    ten: drawing.title,
    duongDan: `du-an/${tag.projectId}/ho-so/ban-ve/${drawing.id}`,
  }));

  const hoSo = docIds.flatMap((id) => {
    const document = docView.get(id);
    if (!document?.showOnScan) return [];
    return [{ id, ten: document.ten, soHieu: document.soHieu, duongDan: `du-an/${tag.projectId}/kho-ho-so/tai-lieu/${id}` }];
  }).slice(0, CAP);

  const acceptanceById = new Map(acceptances.map((record) => [record.id, record]));
  const replaced = new Set(replacements.map((record) => record.previousVersionId));
  const nghiemThu = acceptanceIds.flatMap((id) => {
    const record = acceptanceById.get(id);
    if (!record || record.status === 'HUY') return [];
    return [{
      id,
      so: record.number,
      phienBan: record.version,
      ngay: dayOf(record.date),
      viTri: record.location,
      trangThai: record.status,
      tenTrangThai: ACCEPTANCE_STATUS_LABEL[record.status],
      tenKetLuan: record.conclusion ? CONCLUSION_LABEL[record.conclusion] : null,
      daThayThe: replaced.has(id),
      duongDan: `nghiem-thu/${id}`,
    }];
  }).slice(0, CAP);

  const explicitOpen = issueIds.flatMap((id) => {
    const issue = issueById.get(id);
    return issue && OPEN_ISSUE.has(issue.status) ? [issue] : [];
  });
  const autoOpen = issues
    .filter((issue) => tag.wbsNodeId && issue.wbsNodeId === tag.wbsNodeId && OPEN_ISSUE.has(issue.status))
    .sort((a, b) => a.number.localeCompare(b.number, 'vi'));
  const loiDangMo = gate
    ? dedupe([...explicitOpen, ...autoOpen]).map((issue) => ({
        id: issue.id,
        so: issue.number,
        tieuDe: issue.title,
        viTri: issue.location,
        trangThai: issue.status,
        tenTrangThai: ISSUE_STATUS_LABEL[issue.status] ?? issue.status,
        mucDo: issue.severity,
        hanSua: dayOf(issue.dueDate),
        duongDan: `du-an/${tag.projectId}/hien-truong/ton-tai/${issue.id}`,
      }))
    : [];

  const card: LocationCard = { loai: 'VI_TRI', ...locationHeader(tag, tenHangMuc), anh, banVe, hoSo, nghiemThu, loiDangMo };
  if (!includeGan) return card;

  const gan: NonNullable<LocationCard['gan']> = [];
  for (const link of links) {
    if (gan.length >= CAP) break;
    const kind = link.kind as LinkKind;
    if (kind === 'ANH') {
      const photo = photoById.get(link.targetId);
      if (!photo) continue;
      gan.push({ loai: kind, tenLoai: LINK_KIND_LABEL[kind], doiTuongId: link.targetId, ten: photo.fileName, hienKhiQuet: true });
    } else if (kind === 'ANH_360') {
      const photo = photo360ById.get(link.targetId);
      if (!photo) continue;
      gan.push({ loai: kind, tenLoai: LINK_KIND_LABEL[kind], doiTuongId: link.targetId, ten: photo.spotKey || photo.fileName, hienKhiQuet: true });
    } else if (kind === 'BAN_VE') {
      const drawing = drawingById.get(link.targetId);
      if (!drawing) continue;
      gan.push({ loai: kind, tenLoai: LINK_KIND_LABEL[kind], doiTuongId: link.targetId, ten: drawing.title, hienKhiQuet: true });
    } else if (kind === 'HO_SO') {
      const document = docView.get(link.targetId);
      if (!document) continue;
      gan.push({ loai: kind, tenLoai: LINK_KIND_LABEL[kind], doiTuongId: link.targetId, ten: document.ten, hienKhiQuet: document.showOnScan });
    } else if (kind === 'NGHIEM_THU') {
      const record = acceptanceById.get(link.targetId);
      if (!record) continue;
      gan.push({ loai: kind, tenLoai: LINK_KIND_LABEL[kind], doiTuongId: link.targetId, ten: record.version > 1 ? `${record.number} (phiên bản ${record.version})` : record.number, hienKhiQuet: record.status !== 'HUY' });
    } else if (kind === 'LOI') {
      if (!gate) continue;
      const issue = issueById.get(link.targetId);
      if (!issue) continue;
      gan.push({ loai: kind, tenLoai: LINK_KIND_LABEL[kind], doiTuongId: link.targetId, ten: issue.title, hienKhiQuet: OPEN_ISSUE.has(issue.status) });
    }
  }
  return { ...card, gan };
}

async function wbsName(scoped: ScopedPrisma, tag: LocationTagRecord): Promise<string | null> {
  if (!tag.wbsNodeId) return null;
  const node = await scoped.wbsNode.findFirst({ where: { id: tag.wbsNodeId, projectId: tag.projectId }, select: { name: true } });
  return node?.name ?? null;
}

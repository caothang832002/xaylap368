// M28-7 (docs/61 mục 4.8, 4.9; PL-17 — CHUA-DOI-CHIEU): tìm toàn văn trong kho hồ sơ (mọi phạm vi: công ty, đơn vị, dự án).
// - PostgreSQL có sẵn, không thêm máy tìm kiếm riêng. Chữ theo trang đã có cột tsvector (cấu hình `simple`) trên chữ đã bỏ dấu
//   (FileTextPage, M28-6); mô tả tài liệu bỏ dấu ngay trong câu truy vấn bằng hàm `xl_vn_fold` (migration M28-7) — gõ có dấu hay
//   không dấu đều ra như nhau.
// - Tìm trên: chữ theo trang (phiên bản mới nhất), tên tài liệu, số văn bản, trích yếu, mô tả, nơi ban hành, người ký, nhãn, tên tệp,
//   tên tệp trong ZIP, tên thư mục.
// - Xếp hạng: khớp số văn bản trước, rồi tên – trích yếu, rồi phần còn lại và chữ trong trang (ts_rank có trọng số).
// - LỌC QUYỀN TRƯỚC, KHÔNG LỌC SAU: tập tài liệu đưa vào câu truy vấn xếp hạng là tập do `visibleDocumentsWhere` (ba lớp quyền, mục 4.9)
//   sinh cho chính người tìm; đếm, phân trang, trích đoạn đều tính trên tập đó. Không có "có N tài liệu bạn không được xem".
// - M28-13 (docs/61 mục 4.8): khi tìm theo nghĩa đã bật và đã cài tiến trình mô hình, câu tìm được nhúng thành véc-tơ và so với chỉ mục
//   đoạn (trang, ảnh, đoạn ghi âm, cảnh video) của CÙNG tập tài liệu đã lọc quyền; kết quả gộp với tìm toàn văn bằng xếp hạng lai
//   (RRF). Tiến trình mô hình lỗi → chỉ tìm toàn văn, không báo lỗi cho người tìm.
// - GY-0020: lọc theo loại vẫn nhận tài liệu CHƯA GẮN LOẠI có tên loại ở tên, trích yếu, tên tệp hoặc đầu trang 1; biên bản lập ở mục
//   Nghiệm thu (M3) trả ở mục riêng `bienBanNghiemThu`, lọc quyền theo phân hệ gốc trong câu truy vấn.
// - Thư mục tự gom (văn bản đến, nhân sự…) không phải tài liệu kho nên không nằm trong kết quả này (nội dung tự gom tìm ở phân hệ gốc).
import { Prisma } from '../../generated/prisma/client.js';
import { visibleProjects, type UserContext } from '../../access/user-context.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { loadDocAccess, visibleDocumentsWhere, type DocAccess, type StoreFolderRow } from '../access.js';
import { docTypes, generalConfig } from '../config.js';
import { searchDictionary } from './dictionary.js';
import { maxGapOf, minScoreOf } from '../semantic/config.js';
import { activeEmbeddingProvider, DIARY_ENTITY } from '../semantic/indexer.js';
import { scopeSqlProjectIds } from '../../access/project-scope.js';
import { normalizeVector, type SegmentKind } from '../semantic/provider.js';
import { foldAligned, foldText, foldTokens, type ParsedFilters, type SearchCatalog } from './query-parser.js';

export const MAX_PAGE_SIZE = 50;
export const NOT_FOUND_MESSAGE = 'Không tìm thấy hồ sơ phù hợp trong phạm vi anh/chị được xem. Thử bỏ bớt điều kiện (loại, thời gian, hạng mục) hoặc từ khóa.';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const SNIPPET_RADIUS = 90;

export interface SearchHit {
  taiLieuId: string;
  ten: string;
  phamVi: string;
  duAn: { id: string; ma: string; ten: string } | null;
  thuMuc: { id: string; ten: string };
  loai: string | null;
  doMat: string;
  trangThai: string;
  soVanBan: string | null;
  ngayVanBan: Date | null;
  trichYeu: string | null;
  /** Tệp (phiên bản mới nhất) và số trang chứa đoạn khớp; trang trống khi chỉ khớp phần mô tả. */
  tep: { id: string; tenTep: string; phienBanId: string } | null;
  trang: number | null;
  /** Nơi khớp tốt nhất: SO_VAN_BAN, TEN_TRICH_YEU, NOI_DUNG (chữ trong trang), MO_TA (tên tệp, thư mục, nhãn…), BO_LOC (không có từ khóa),
   *  NGHIA (M28-13: chỉ khớp theo nghĩa — ảnh, trang scan, đoạn ghi âm, cảnh video). */
  khop: 'SO_VAN_BAN' | 'TEN_TRICH_YEU' | 'NOI_DUNG' | 'MO_TA' | 'BO_LOC' | 'NGHIA';
  /** M28-13: đoạn khớp nghĩa tốt nhất (nếu có): trang, hoặc giây bắt đầu – kết thúc của đoạn ghi âm, cảnh video; điểm 0–10.000. */
  khopNghia: { loai: SegmentKind; trang: number | null; giayBatDau: number | null; giayKetThuc: number | null; diem: number } | null;
  /** Trích đoạn chữ GỐC (có dấu) và các đoạn cần tô [đầu, cuối) tính theo vị trí trong `chu`. */
  trichDoan: { chu: string; toSang: [number, number][] } | null;
}

export interface SearchPage {
  tong: number;
  trang: number;
  soDong: number;
  ketQua: SearchHit[];
  /** M28-13: mã nhà cung cấp véc-tơ nếu lượt này có phần tìm theo nghĩa; null = chỉ tìm toàn văn. */
  nhaCungCapNghia?: string | null;
  /** M28-13d: ảnh hiện trường nhật ký M2 khớp nghĩa (chỉ trang 1, chỉ nhật ký người tìm được xem). Không tính vào `tong`. */
  anhNhatKy?: DiaryPhotoHit[];
  /** GY-0020: biên bản lập ở mục Nghiệm thu khớp câu tìm (chỉ trang 1, chỉ dự án người tìm được xem). Không tính vào `tong`. */
  bienBanNghiemThu?: { tong: number; muc: AcceptanceHit[] };
}

export interface AcceptanceHit {
  id: string;
  so: string;
  phienBan: number;
  /** Ngày biên bản YYYY-MM-DD. */
  ngay: string;
  loai: string;
  trangThai: string;
  ketLuan: string | null;
  duAn: { id: string; ma: string; ten: string };
  hangMuc: string | null;
  viTri: string | null;
}

/** Mã loại hồ sơ ứng với biên bản của phân hệ Nghiệm thu. */
const ACCEPTANCE_DOC_TYPE = 'BIEN_BAN_NGHIEM_THU';
/** Số biên bản nghiệm thu tối đa mỗi lượt tìm. */
const MAX_ACCEPTANCE = 20;
/** Số chữ đầu trang 1 dùng để nhận ra loại của tài liệu chưa gắn loại (chỗ ghi tên văn bản, không lấy chỗ chỉ nhắc tới). */
const TITLE_CHARS = 600;

export interface DiaryPhotoHit {
  nhatKyId: string;
  duAnId: string;
  tenDuAn: string;
  /** Ngày nhật ký YYYY-MM-DD. */
  ngay: string;
  tepId: string;
  tenTep: string;
  /** Độ giống × 10.000. */
  diem: number;
}

/** Số ảnh nhật ký tối đa mỗi lượt tìm. */
const MAX_DIARY_PHOTOS = 20;

/** Số tài liệu tối đa của mỗi danh sách (toàn văn, nghĩa) đưa vào xếp hạng lai. */
const FUSE_LIMIT = 1000;
/** Hằng số của xếp hạng lai RRF (reciprocal rank fusion). */
const RRF_K = 60;

// ---------------------------------------------------------------- tập thư mục, tập tài liệu được xem

/** Mọi thư mục kho mà tài liệu trong đó CÓ THỂ được người này xem: công ty, đơn vị đã bật, dự án được xem, và chỗ được chỉ định. */
async function candidateFolders(prisma: PrismaService, access: DocAccess): Promise<StoreFolderRow[]> {
  const config = await generalConfig(prisma);
  const projects = visibleProjects(access.me);
  const grantedProjectIds = new Set<string>();
  const docIds = [...access.grantedDocuments.keys()];
  const folderIds = [...access.grantedFolders.keys()];
  if (docIds.length || folderIds.length) {
    const [docs, folders] = await Promise.all([
      docIds.length ? prisma.projectDocument.findMany({ where: { id: { in: docIds } }, select: { projectId: true } }) : [],
      folderIds.length ? prisma.projectFolder.findMany({ where: { id: { in: folderIds } }, select: { projectId: true } }) : [],
    ]);
    for (const row of [...docs, ...folders]) if (row.projectId) grantedProjectIds.add(row.projectId);
  }
  const projectWhere: Prisma.ProjectFolderWhereInput = projects === 'ALL'
    ? { scope: 'DU_AN' }
    : { scope: 'DU_AN', projectId: { in: [...new Set([...projects, ...grantedProjectIds])] } };
  return prisma.projectFolder.findMany({
    where: { OR: [{ scope: 'CONG_TY' }, { scope: 'DON_VI', orgUnitId: { in: config.donViBat } }, projectWhere] },
  });
}

function vnDayStart(isoDate: string): Date {
  return new Date(Date.parse(`${isoDate}T00:00:00.000Z`) - VN_OFFSET_MS);
}

/** Điều kiện có cấu trúc (loại, dự án, đơn vị, chiều, thời gian). Thời gian: ngày văn bản; chưa có ngày văn bản thì ngày tải lên (giờ VN). */
function structuredWhere(filters: ParsedFilters): Prisma.ProjectDocumentWhereInput[] {
  const and: Prisma.ProjectDocumentWhereInput[] = [];
  // Tài liệu chưa gắn loại đi tiếp tới `keepUntypedOfType` (GY-0020).
  if (filters.loai) and.push({ OR: [{ docTypeCode: filters.loai.ma }, { docTypeCode: null }] });
  if (filters.duAn) and.push({ projectId: filters.duAn.id });
  if (filters.donVi) and.push({ orgUnitId: filters.donVi.id });
  if (filters.chieu) and.push({ direction: filters.chieu });
  if (filters.tuNgay || filters.denNgay) {
    const from = filters.tuNgay ?? '1900-01-01';
    const to = filters.denNgay ?? '2200-12-31';
    const nextDay = new Date(Date.parse(`${to}T00:00:00.000Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    and.push({
      OR: [
        { documentDate: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } },
        { documentDate: null, createdAt: { gte: vnDayStart(from), lt: vnDayStart(nextDay) } },
      ],
    });
  }
  return and;
}

/**
 * GY-0020: trong các tài liệu CHƯA GẮN LOẠI (đã lọc quyền), giữ tài liệu có tên loại hoặc từ khóa nhận biết của loại đứng liền nhau ở tên,
 * trích yếu, tên tệp (phiên bản mới nhất) hoặc đầu trang 1. Từ khóa quá ngắn ("sổ", "qđ") dễ trùng từ thường nên không dùng.
 */
async function keepUntypedOfType(prisma: PrismaService, ids: string[], type: { ma: string; ten: string }): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const def = (await docTypes(prisma)).find((item) => item.ma === type.ma);
  const phrases = [type.ten, ...(def?.tuKhoa ?? [])].map(foldTokens).filter((tokens) => tokens.join('').length > 2);
  if (phrases.length === 0) return new Set();
  const query = [...new Set(phrases.map((tokens) => `(${tokens.join(' <-> ')})`))].join(' | ');
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT d."id"
    FROM "ProjectDocument" d
    LEFT JOIN LATERAL (
      SELECT v."id" FROM "ProjectDocumentVersion" v WHERE v."documentId" = d."id" ORDER BY v."versionNumber" DESC LIMIT 1
    ) lv ON true
    WHERE d."id" = ANY(${ids}::uuid[]) AND (
      to_tsvector('simple', xl_search_text(concat_ws(' . ', d."name", d."summary"))) @@ to_tsquery('simple', ${query}::text)
      OR EXISTS (
        SELECT 1 FROM "Attachment" a
        LEFT JOIN "FileTextPage" p ON p."attachmentId" = a."id" AND p."pageNumber" = 1
        WHERE a."entityType" = 'ProjectDocumentVersion' AND a."entityId" = lv."id" AND (
          to_tsvector('simple', xl_search_text(a."fileName")) @@ to_tsquery('simple', ${query}::text)
          OR to_tsvector('simple', xl_search_text(left(p."text", ${TITLE_CHARS}::int))) @@ to_tsquery('simple', ${query}::text)
        )
      )
    )
  `;
  return new Set(rows.map((row) => row.id));
}

// ---------------------------------------------------------------- câu truy vấn chữ

/** Biểu thức tsquery (cấu hình simple) từ từ khóa và hạng mục. Từ chỉ gồm [a-z0-9] nên không cần thoát ký tự. */
export function buildTsQuery(filters: Pick<ParsedFilters, 'tuKhoa' | 'hangMuc'>): { all: string; any: string; tokens: string[] } {
  const groups: string[][] = [];
  for (const keyword of filters.tuKhoa) {
    const tokens = foldTokens(keyword);
    if (tokens.length) groups.push(tokens);
  }
  if (filters.hangMuc) {
    const tokens = foldTokens(filters.hangMuc.ten);
    if (tokens.length) groups.push(tokens);
  }
  const tokens = [...new Set(groups.flat())];
  return {
    all: groups.map((group) => (group.length > 1 ? `(${group.join(' <-> ')})` : group[0]!)).join(' & '),
    any: tokens.join(' | '),
    tokens,
  };
}

interface RankedRow {
  id: string;
  attachmentId: string | null;
  pageNumber: number | null;
  tier: number;
  pageHit: boolean;
  total: bigint;
}

async function rankDocuments(
  prisma: PrismaService,
  ids: string[],
  filters: ParsedFilters,
  limit: number,
  offset: number,
): Promise<RankedRow[]> {
  const query = buildTsQuery(filters);
  const sender = filters.noiGui ? foldText(filters.noiGui.ten) : '';
  return prisma.$queryRaw<RankedRow[]>`
    WITH docs AS (
      SELECT d."id", d."documentDate", d."createdAt", lv."id" AS "versionId",
        setweight(to_tsvector('simple', xl_search_text(d."documentNumber")), 'A') AS "vNum",
        setweight(to_tsvector('simple', xl_search_text(concat_ws(' ', d."name", d."summary"))), 'B') AS "vTitle",
        setweight(to_tsvector('simple', xl_search_text(concat_ws(' ', d."description", d."issuedBy", d."signerName",
          array_to_string(d."labels", ' '), f."name", files."names", arch."paths"))), 'C') AS "vMeta"
      FROM "ProjectDocument" d
      JOIN "ProjectFolder" f ON f."id" = d."folderId"
      LEFT JOIN LATERAL (
        SELECT v."id" FROM "ProjectDocumentVersion" v WHERE v."documentId" = d."id" ORDER BY v."versionNumber" DESC LIMIT 1
      ) lv ON true
      LEFT JOIN LATERAL (
        SELECT string_agg(a."fileName", ' ') AS "names" FROM "Attachment" a
        WHERE a."entityType" = 'ProjectDocumentVersion' AND a."entityId" = lv."id"
      ) files ON true
      LEFT JOIN LATERAL (SELECT string_agg(e."path", ' ') AS "paths" FROM "ArchiveEntry" e WHERE e."versionId" = lv."id") arch ON true
      WHERE d."id" = ANY(${ids}::uuid[])
        AND (${sender}::text = '' OR xl_vn_fold(d."issuedBy") LIKE '%' || ${sender}::text || '%')
    ),
    hits AS (
      SELECT docs."id", docs."documentDate", docs."createdAt", p."attachmentId", p."pageNumber", p."searchVector" AS "vPage",
        docs."vNum", docs."vTitle",
        docs."vNum" || docs."vTitle" || docs."vMeta" || coalesce(setweight(p."searchVector", 'D'), ''::tsvector) AS "vAll"
      FROM docs
      LEFT JOIN "Attachment" a ON a."entityType" = 'ProjectDocumentVersion' AND a."entityId" = docs."versionId"
      LEFT JOIN "FileTextPage" p ON p."attachmentId" = a."id"
    ),
    scored AS (
      SELECT DISTINCT ON (h."id") h."id", h."attachmentId", h."pageNumber", h."documentDate", h."createdAt",
        CASE WHEN ${query.any}::text = '' THEN 0
             WHEN h."vNum" @@ to_tsquery('simple', ${query.any}::text) THEN 3
             WHEN h."vTitle" @@ to_tsquery('simple', ${query.any}::text) THEN 2 ELSE 1 END AS "tier",
        CASE WHEN ${query.all}::text = '' THEN 0 ELSE ts_rank(h."vAll", to_tsquery('simple', ${query.all}::text)) END AS "rank",
        (${query.any}::text <> '' AND h."vPage" IS NOT NULL AND h."vPage" @@ to_tsquery('simple', ${query.any}::text)) AS "pageHit",
        CASE WHEN ${query.any}::text = '' OR h."vPage" IS NULL THEN 0 ELSE ts_rank(h."vPage", to_tsquery('simple', ${query.any}::text)) END AS "pageRank"
      FROM hits h
      WHERE ${query.all}::text = '' OR h."vAll" @@ to_tsquery('simple', ${query.all}::text)
      ORDER BY h."id", "pageHit" DESC, "pageRank" DESC, h."pageNumber" ASC NULLS LAST
    )
    SELECT s."id", s."attachmentId", s."pageNumber", s."tier", s."pageHit", count(*) OVER () AS "total"
    FROM scored s
    ORDER BY s."tier" DESC, s."rank" DESC, s."documentDate" DESC NULLS LAST, s."createdAt" DESC, s."id"
    LIMIT ${limit} OFFSET ${offset}
  `;
}

// ---------------------------------------------------------------- tìm theo nghĩa (M28-13)

interface SemanticRow {
  id: string;
  attachmentId: string;
  kind: SegmentKind;
  pageNumber: number | null;
  startMs: number | null;
  endMs: number | null;
  score: number;
}

/**
 * Đoạn khớp nghĩa tốt nhất của mỗi tài liệu TRONG tập `ids` (đã lọc quyền), chỉ trên tệp phiên bản mới nhất, bỏ tài liệu đã hủy tệp,
 * chỉ so với véc-tơ cùng mô hình, cùng số chiều. Điểm dưới ngưỡng không tính.
 */
async function semanticRank(
  prisma: PrismaService,
  ids: string[],
  vector: number[],
  model: string,
  minScore: number,
  limit: number,
  minImageScore = minScore,
  maxGap = 2,
): Promise<SemanticRow[]> {
  return prisma.$queryRaw<SemanticRow[]>`
    WITH latest AS (
      SELECT d."id", a."id" AS "attachmentId"
      FROM "ProjectDocument" d
      JOIN LATERAL (
        SELECT v."id" FROM "ProjectDocumentVersion" v WHERE v."documentId" = d."id" ORDER BY v."versionNumber" DESC LIMIT 1
      ) lv ON true
      JOIN "Attachment" a ON a."entityType" = 'ProjectDocumentVersion' AND a."entityId" = lv."id"
      WHERE d."id" = ANY(${ids}::uuid[]) AND d."disposalStatus" <> 'DA_HUY_TEP'
    ),
    scored AS (
      SELECT l."id", e."attachmentId", e."kind"::text AS "kind", e."pageNumber", e."startMs", e."endMs",
        xl_dot(e."vector", ${vector}::double precision[]) AS "score"
      FROM latest l
      JOIN "FileEmbedding" e ON e."attachmentId" = l."attachmentId"
      WHERE e."model" = ${model} AND e."dim" = ${vector.length}
    ),
    -- M28-13c: ngưỡng theo loại đoạn (ảnh, cảnh video so chữ với hình nên điểm thấp hơn chữ – chữ), lọc trước khi chọn đoạn tốt nhất.
    seg AS (
      SELECT DISTINCT ON (s."id") s.*
      FROM scored s
      WHERE s."score" >= CASE WHEN s."kind" IN ('ANH', 'VIDEO') THEN ${minImageScore / 10_000}::double precision ELSE ${minScore / 10_000}::double precision END
      ORDER BY s."id", s."score" DESC NULLS LAST, s."pageNumber" ASC NULLS LAST, s."startMs" ASC NULLS LAST
    ),
    -- RS-2312b: cắt theo khoảng cách tới điểm cao nhất của cùng nhóm (chữ: trang, ghi âm; hình: ảnh, cảnh video) trong tập đã lọc quyền.
    -- maxGap = 2 (cấu hình trống) thì không cắt gì.
    best AS (
      SELECT seg.*, max(seg."score") OVER (PARTITION BY (seg."kind" IN ('ANH', 'VIDEO'))) AS "groupBest" FROM seg
    )
    SELECT "id", "attachmentId", "kind", "pageNumber", "startMs", "endMs", "score" FROM best
    WHERE best."score" >= best."groupBest" - ${maxGap}::double precision
    ORDER BY "score" DESC, "id" LIMIT ${limit}
  `;
}

/** Câu đưa đi nhúng: từ khóa còn lại và hạng mục (loại, thời gian, dự án đã thành bộ lọc có cấu trúc). */
export function semanticQueryText(filters: Pick<ParsedFilters, 'tuKhoa' | 'hangMuc'>): string {
  return [...filters.tuKhoa, filters.hangMuc?.ten ?? ''].map((part) => part.trim()).filter(Boolean).join(' ').slice(0, 500);
}

/** Xếp hạng lai: số văn bản khớp vẫn đứng trước; còn lại theo RRF của hai danh sách. */
export function fuseRankings<T extends { id: string; tier: number }>(fullText: readonly T[], semantic: readonly { id: string }[]): string[] {
  const score = new Map<string, number>();
  const tier = new Map<string, number>();
  fullText.forEach((row, index) => {
    score.set(row.id, (score.get(row.id) ?? 0) + 1 / (RRF_K + index + 1));
    tier.set(row.id, row.tier === 3 ? 1 : 0);
  });
  semantic.forEach((row, index) => score.set(row.id, (score.get(row.id) ?? 0) + 1 / (RRF_K + index + 1)));
  return [...score.keys()].sort((a, b) => (tier.get(b) ?? 0) - (tier.get(a) ?? 0) || score.get(b)! - score.get(a)! || (a < b ? -1 : 1));
}

// ---------------------------------------------------------------- trích đoạn

/** Trích đoạn quanh chỗ khớp đầu tiên, giữ chữ gốc có dấu; vị trí tô tính trên chữ đã bỏ dấu cùng độ dài. */
export function snippetOf(text: string, tokens: readonly string[], radius = SNIPPET_RADIUS): { chu: string; toSang: [number, number][] } | null {
  const original = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!original) return null;
  const folded = foldAligned(original);
  const marks: [number, number][] = [];
  for (const token of tokens) {
    const re = new RegExp(`(?<![a-z0-9])${token}(?![a-z0-9])`, 'g');
    for (const match of folded.matchAll(re)) marks.push([match.index!, match.index! + token.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const first = marks[0]?.[0] ?? 0;
  let start = Math.max(0, first - radius);
  let end = Math.min(original.length, (marks[0]?.[1] ?? 0) + radius * 2);
  if (start > 0) {
    const space = original.indexOf(' ', start);
    if (space !== -1 && space < first) start = space + 1;
  }
  if (end < original.length) {
    const space = original.lastIndexOf(' ', end);
    if (space > (marks[0]?.[1] ?? start)) end = space;
  }
  const prefix = start > 0 ? '…' : '';
  const suffix = end < original.length ? '…' : '';
  const chu = `${prefix}${original.slice(start, end)}${suffix}`;
  const toSang = marks
    .filter(([a, b]) => a >= start && b <= end)
    .map(([a, b]) => [a - start + prefix.length, b - start + prefix.length] as [number, number]);
  return { chu, toSang };
}

// ---------------------------------------------------------------- tìm

export async function searchDocuments(
  prisma: PrismaService,
  me: UserContext,
  filters: ParsedFilters,
  page = 1,
  pageSize = 20,
  access?: DocAccess,
): Promise<SearchPage> {
  const result = await searchStoreDocuments(prisma, me, filters, page, pageSize, access);
  if (Math.max(1, page) !== 1) return result;
  const acceptance = await searchAcceptanceRecords(prisma, me, filters);
  const withRecords: SearchPage = acceptance ? { ...result, bienBanNghiemThu: acceptance } : result;
  const photos = await searchDiaryPhotos(prisma, me, filters);
  if (photos === null) return withRecords;
  return { ...withRecords, nhaCungCapNghia: result.nhaCungCapNghia ?? photos.provider, anhNhatKy: photos.hits };
}

// ---------------------------------------------------------------- biên bản nghiệm thu M3 (GY-0020)

/**
 * GY-0020 (docs/61 mục 4.11 "M3: biên bản nghiệm thu … tìm được"): biên bản lập ở mục Nghiệm thu khớp câu tìm. LỌC QUYỀN THEO PHÂN HỆ GỐC
 * TRONG câu truy vấn: đúng các dự án người tìm được xem, như danh sách biên bản của dự án; người ngoài không nhận mục này. Bỏ biên bản đã
 * hủy và bản đã có phiên bản sau được ký. Khớp trên số, loại, vị trí, hạng mục, tên – mã dự án, nội dung dòng khối lượng (không có tiền).
 * Trả null khi câu tìm không nói tới biên bản nghiệm thu: lọc loại hồ sơ khác; lọc đơn vị, chiều, nơi gửi (chỉ có nghĩa với tài liệu kho);
 * không có loại mà cũng không có từ khóa, hạng mục.
 */
export async function searchAcceptanceRecords(prisma: PrismaService, me: UserContext, filters: ParsedFilters): Promise<{ tong: number; muc: AcceptanceHit[] } | null> {
  if (me.external) return null;
  if (filters.donVi || filters.chieu || filters.noiGui) return null;
  const { all } = buildTsQuery(filters);
  if (filters.loai ? filters.loai.ma !== ACCEPTANCE_DOC_TYPE : !all) return null;
  const allowed = scopeSqlProjectIds(visibleProjects(me));
  if (allowed !== null && allowed.length === 0) return { tong: 0, muc: [] };
  const rows = await prisma.$queryRaw<{
    id: string; number: string; version: number; date: Date; type: string; status: string; conclusion: string | null; location: string | null;
    projectId: string; projectCode: string; projectName: string; wbsName: string | null; total: bigint;
  }[]>`
    SELECT r."id", r."number", r."version", r."date", r."type"::text AS "type", r."status"::text AS "status", r."conclusion"::text AS "conclusion",
      r."location", r."projectId", p."code" AS "projectCode", p."name" AS "projectName", w."name" AS "wbsName", count(*) OVER () AS "total"
    FROM "AcceptanceRecord" r
    JOIN "Project" p ON p."id" = r."projectId"
    LEFT JOIN "WbsNode" w ON w."id" = r."wbsNodeId"
    LEFT JOIN LATERAL (
      SELECT string_agg(DISTINCT concat_ws(' ', b."code", b."description"), ' . ') AS "text"
      FROM "AcceptanceLine" l JOIN "BoqLine" b ON b."contractId" = r."contractId" AND b."lineKey" = l."boqLineKey"
      WHERE l."recordId" = r."id"
    ) lines ON true
    WHERE r."status" <> 'HUY'
      AND NOT EXISTS (SELECT 1 FROM "AcceptanceRecord" n WHERE n."previousVersionId" = r."id" AND n."status" = 'DA_KY')
      AND (${allowed === null ? Prisma.sql`TRUE` : Prisma.sql`r."projectId" = ANY(${allowed}::uuid[])`})
      AND (${filters.duAn ? Prisma.sql`r."projectId" = ${filters.duAn.id}::uuid` : Prisma.sql`TRUE`})
      AND (${filters.tuNgay ? Prisma.sql`r."date" >= ${filters.tuNgay}::date` : Prisma.sql`TRUE`})
      AND (${filters.denNgay ? Prisma.sql`r."date" <= ${filters.denNgay}::date` : Prisma.sql`TRUE`})
      AND (${all ? Prisma.sql`to_tsvector('simple', xl_search_text(concat_ws(' . ', 'biên bản nghiệm thu', r."number",
        CASE r."type" WHEN 'CONG_VIEC' THEN 'nghiệm thu công việc' WHEN 'GIAI_DOAN' THEN 'nghiệm thu giai đoạn'
          WHEN 'HOAN_THANH' THEN 'nghiệm thu hoàn thành' ELSE 'nghiệm thu nội bộ' END,
        r."location", w."name", p."code", p."name", lines."text"))) @@ to_tsquery('simple', ${all}::text)` : Prisma.sql`TRUE`})
    ORDER BY r."date" DESC, r."createdAt" DESC, r."id"
    LIMIT ${MAX_ACCEPTANCE}
  `;
  return {
    tong: rows.length ? Number(rows[0]!.total) : 0,
    muc: rows.map((row) => ({
      id: row.id,
      so: row.number,
      phienBan: row.version,
      ngay: row.date.toISOString().slice(0, 10),
      loai: row.type,
      trangThai: row.status,
      ketLuan: row.conclusion,
      duAn: { id: row.projectId, ma: row.projectCode, ten: row.projectName },
      hangMuc: row.wbsName,
      viTri: row.location,
    })),
  };
}

// ---------------------------------------------------------------- ảnh hiện trường nhật ký M2 (M28-13d)

/**
 * M28-13d (docs/61 mục 4.8): ảnh hiện trường đính kèm nhật ký thi công khớp nghĩa câu tìm. LỌC QUYỀN THEO PHÂN HỆ GỐC (M2) TRONG câu truy
 * vấn, trước khi xếp hạng: chỉ dự án người tìm được xem (cùng lớp phạm vi với danh sách nhật ký), nhật ký nháp chỉ người lập thấy, người
 * ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ) không nhận mục này, ảnh đã đánh dấu "không dùng" bị bỏ. Bộ lọc dự án và thời gian áp theo
 * ngày nhật ký; lọc theo loại hồ sơ, đơn vị, chiều, nơi gửi chỉ có nghĩa với tài liệu kho nên khi có các lọc đó thì không trả ảnh nhật ký.
 * Trả null khi lượt này không có phần tìm theo nghĩa (chưa bật, chưa cài, tắt anhNhatKy, không có từ khóa, lỗi tiến trình mô hình).
 */
export async function searchDiaryPhotos(prisma: PrismaService, me: UserContext, filters: ParsedFilters): Promise<{ provider: string; hits: DiaryPhotoHit[] } | null> {
  if (me.external) return null;
  if (filters.loai || filters.donVi || filters.chieu || filters.noiGui) return null;
  const queryText = semanticQueryText(filters);
  if (!queryText) return null;
  const active = await activeEmbeddingProvider(prisma);
  if (!active || !active.config.anhNhatKy) return null;
  let vector: number[] | null;
  try {
    vector = normalizeVector(await active.provider.embedQuery(queryText));
  } catch {
    return null;
  }
  if (!vector) return null;
  const allowed = scopeSqlProjectIds(visibleProjects(me));
  if (allowed !== null && allowed.length === 0) return { provider: active.provider.code, hits: [] };
  if (filters.duAn && allowed !== null && !allowed.includes(filters.duAn.id)) return { provider: active.provider.code, hits: [] };
  const rows = await prisma.$queryRaw<{ nhatKyId: string; duAnId: string; tenDuAn: string; ngay: Date; tepId: string; tenTep: string; score: number }[]>`
    WITH seg AS (
      SELECT DISTINCT ON (a."id") a."id" AS "tepId", a."fileName" AS "tenTep", s."id" AS "nhatKyId", s."projectId" AS "duAnId", s."date" AS "ngay",
        xl_dot(e."vector", ${vector}::double precision[]) AS "score"
      FROM "Attachment" a
      JOIN "SiteDiary" s ON s."id" = a."entityId"
      JOIN "FileEmbedding" e ON e."attachmentId" = a."id"
      WHERE a."entityType" = ${DIARY_ENTITY}
        AND a."unusedAt" IS NULL
        AND (s."authorId" = ${me.userId}::uuid OR s."status" <> 'NHAP')
        AND (${allowed === null ? Prisma.sql`TRUE` : Prisma.sql`s."projectId" = ANY(${allowed}::uuid[])`})
        AND (${filters.duAn ? Prisma.sql`s."projectId" = ${filters.duAn.id}::uuid` : Prisma.sql`TRUE`})
        AND (${filters.tuNgay ? Prisma.sql`s."date" >= ${filters.tuNgay}::date` : Prisma.sql`TRUE`})
        AND (${filters.denNgay ? Prisma.sql`s."date" <= ${filters.denNgay}::date` : Prisma.sql`TRUE`})
        AND e."model" = ${active.provider.model} AND e."dim" = ${vector.length}
      ORDER BY a."id", "score" DESC NULLS LAST
    )
    SELECT seg.*, p."name" AS "tenDuAn" FROM seg JOIN "Project" p ON p."id" = seg."duAnId"
    WHERE seg."score" >= ${minScoreOf(active.config, 'ANH') / 10_000}
    ORDER BY seg."score" DESC, seg."tepId"
    LIMIT ${MAX_DIARY_PHOTOS}
  `;
  return {
    provider: active.provider.code,
    hits: rows.map((row) => ({
      nhatKyId: row.nhatKyId,
      duAnId: row.duAnId,
      tenDuAn: row.tenDuAn,
      ngay: row.ngay.toISOString().slice(0, 10),
      tepId: row.tepId,
      tenTep: row.tenTep,
      diem: Math.round(Math.min(1, Math.max(0, Number(row.score))) * 10_000),
    })),
  };
}

async function searchStoreDocuments(
  prisma: PrismaService,
  me: UserContext,
  filters: ParsedFilters,
  page = 1,
  pageSize = 20,
  access?: DocAccess,
): Promise<SearchPage> {
  const size = Math.min(Math.max(1, pageSize), MAX_PAGE_SIZE);
  const current = Math.max(1, page);
  const ctx = access ?? await loadDocAccess(prisma, me);
  const folders = await candidateFolders(prisma, ctx);
  // Ba lớp quyền (mục 4.9) và bộ lọc có cấu trúc: CHỈ tập này đi vào câu truy vấn xếp hạng.
  const permitted = await prisma.projectDocument.findMany({
    where: { AND: [visibleDocumentsWhere(ctx, folders), ...structuredWhere(filters)] },
    select: { id: true, docTypeCode: true },
  });
  const untyped = filters.loai ? await keepUntypedOfType(prisma, permitted.filter((row) => row.docTypeCode === null).map((row) => row.id), filters.loai) : null;
  const visible = untyped ? permitted.filter((row) => row.docTypeCode !== null || untyped.has(row.id)) : permitted;
  const empty: SearchPage = { tong: 0, trang: current, soDong: size, ketQua: [] };
  if (visible.length === 0) return empty;
  const visibleIds = visible.map((row) => row.id);
  // M28-13: phần tìm theo nghĩa (nếu đã bật, đã cài, và có từ khóa).
  const queryText = semanticQueryText(filters);
  let semantic: SemanticRow[] = [];
  let semanticProvider: string | null = null;
  const active = queryText ? await activeEmbeddingProvider(prisma) : null;
  if (active) {
    try {
      const vector = normalizeVector(await active.provider.embedQuery(queryText));
      if (vector) {
        semantic = await semanticRank(
          prisma, visibleIds, vector, active.provider.model, active.config.diemToiThieu, active.config.soKetQuaNghiaToiDa, minScoreOf(active.config, 'ANH'), maxGapOf(active.config),
        );
        semanticProvider = active.provider.code;
      }
    } catch {
      semantic = [];
      semanticProvider = null;
    }
  }
  let ranked: RankedRow[];
  let total: number;
  const fullTextIds = new Set<string>();
  if (semanticProvider === null) {
    ranked = await rankDocuments(prisma, visibleIds, filters, size, (current - 1) * size);
    if (ranked.length === 0) return { ...empty, nhaCungCapNghia: null };
    total = Number(ranked[0]!.total);
  } else {
    const fullText = await rankDocuments(prisma, visibleIds, filters, FUSE_LIMIT, 0);
    for (const row of fullText) fullTextIds.add(row.id);
    const order = fuseRankings(fullText, semantic);
    total = order.length;
    const byFullText = new Map(fullText.map((row) => [row.id, row]));
    ranked = order.slice((current - 1) * size, current * size).map((id) => byFullText.get(id) ?? { id, attachmentId: null, pageNumber: null, tier: 0, pageHit: false, total: BigInt(total) });
    if (ranked.length === 0) return { ...empty, tong: total, nhaCungCapNghia: semanticProvider };
  }
  const semanticOf = new Map(semantic.map((row) => [row.id, row]));

  const docs = await prisma.projectDocument.findMany({
    where: { id: { in: ranked.map((row) => row.id) } },
    include: { folder: { select: { id: true, name: true } }, project: { select: { id: true, code: true, name: true } }, versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
  });
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const versionIds = docs.flatMap((doc) => doc.versions.map((version) => version.id));
  const files = versionIds.length
    ? await prisma.attachment.findMany({ where: { entityType: 'ProjectDocumentVersion', entityId: { in: versionIds } }, select: { id: true, entityId: true, fileName: true } })
    : [];
  const fileOf = new Map(files.map((file) => [file.entityId, file]));
  const pageKeys = ranked.filter((row) => row.pageHit && row.attachmentId && row.pageNumber != null);
  const pages = pageKeys.length
    ? await prisma.fileTextPage.findMany({
      where: { OR: pageKeys.map((row) => ({ attachmentId: row.attachmentId!, pageNumber: row.pageNumber! })) },
      select: { attachmentId: true, pageNumber: true, text: true },
    })
    : [];
  const pageText = new Map(pages.map((row) => [`${row.attachmentId}:${row.pageNumber}`, row.text]));
  const { tokens } = buildTsQuery(filters);

  const ketQua: SearchHit[] = [];
  for (const row of ranked) {
    const doc = byId.get(row.id);
    if (!doc) continue;
    const version = doc.versions[0];
    const file = version ? fileOf.get(version.id) : undefined;
    const pageHit = row.pageHit && row.pageNumber != null;
    const text = pageHit ? pageText.get(`${row.attachmentId}:${row.pageNumber}`) ?? '' : [doc.summary, doc.name, doc.description].filter(Boolean).join(' — ');
    const sem = semanticOf.get(doc.id);
    const fullTextHit = semanticProvider === null || fullTextIds.has(doc.id);
    const khop: SearchHit['khop'] = !fullTextHit ? 'NGHIA' : tokens.length === 0 ? 'BO_LOC' : row.tier === 3 ? 'SO_VAN_BAN' : row.tier === 2 ? 'TEN_TRICH_YEU' : pageHit ? 'NOI_DUNG' : 'MO_TA';
    const khopNghia: SearchHit['khopNghia'] = sem
      ? {
        loai: sem.kind,
        trang: sem.pageNumber,
        giayBatDau: sem.startMs == null ? null : Math.floor(sem.startMs / 1000),
        giayKetThuc: sem.endMs == null ? null : Math.ceil(sem.endMs / 1000),
        diem: Math.round(Number(sem.score) * 10_000),
      }
      : null;
    const semanticPage = !pageHit && sem && (sem.kind === 'TRANG' || sem.kind === 'ANH') ? sem.pageNumber : null;
    ketQua.push({
      taiLieuId: doc.id,
      ten: doc.name,
      phamVi: doc.scope,
      duAn: doc.project ? { id: doc.project.id, ma: doc.project.code, ten: doc.project.name } : null,
      thuMuc: { id: doc.folder.id, ten: doc.folder.name },
      loai: doc.docTypeCode,
      doMat: doc.confidentiality,
      trangThai: doc.status,
      soVanBan: doc.documentNumber,
      ngayVanBan: doc.documentDate,
      trichYeu: doc.summary,
      tep: file && version ? { id: file.id, tenTep: file.fileName, phienBanId: version.id } : null,
      trang: pageHit ? row.pageNumber : semanticPage,
      khop,
      khopNghia,
      trichDoan: khop === 'NGHIA' ? null : snippetOf(text, tokens),
    });
  }
  return { tong: total, trang: current, soDong: size, ketQua, nhaCungCapNghia: semanticProvider };
}

// ---------------------------------------------------------------- danh mục cho bộ phân tích

/**
 * Danh mục tên đưa cho bộ phân tích câu hỏi: loại hồ sơ, từ điển tìm, dự án NGƯỜI HỎI ĐƯỢC XEM (lớp lọc phạm vi dự án), hạng mục của
 * các dự án đó, đơn vị, nơi gửi (đối tác). Không có mã tài liệu, không có nội dung tài liệu (docs/61 mục 4.8 "AI không quyết quyền").
 */
export async function buildCatalog(prisma: PrismaService, me: UserContext): Promise<SearchCatalog> {
  const [types, dictionary, projects, units, partners] = await Promise.all([
    docTypes(prisma),
    searchDictionary(prisma),
    prisma.forUser(me).project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    prisma.orgUnit.findMany({ where: { validTo: null }, select: { id: true, name: true } }),
    prisma.partner.findMany({ where: { mergedIntoId: null, isInternal: false }, select: { id: true, name: true }, take: 5000 }),
  ]);
  const nodes = projects.length
    ? await prisma.wbsNode.findMany({ where: { projectId: { in: projects.map((project) => project.id) } }, select: { id: true, projectId: true, name: true }, take: 20_000 })
    : [];
  return {
    loaiHoSo: types.map((type) => ({ ma: type.ma, ten: type.ten, tuKhoa: type.tuKhoa })),
    duAn: projects.map((project) => ({ id: project.id, ma: project.code, ten: project.name })),
    hangMuc: nodes.map((node) => ({ id: node.id, duAnId: node.projectId, ten: node.name })),
    donVi: units.map((unit) => ({ id: unit.id, ten: unit.name })),
    noiGui: partners.map((partner) => ({ id: partner.id, ten: partner.name })),
    tuDien: dictionary,
  };
}

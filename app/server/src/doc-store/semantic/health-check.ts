// M28-13c (docs/61 mục 4.8, mục 9 điểm 14): tự kiểm tìm theo nghĩa trên máy chủ — máy chủ hiện là máy Windows của chủ dự án (quyết định
// 20/12/2026). deploy/windows/tim-theo-nghia.ps1 gọi định kỳ qua check-cli.ts và ghi kết quả vào log\tim-theo-nghia-kiem-tra.json để người
// điều phối đọc lại.
// - `semanticHealthReport`: CHỈ ĐỌC. Chỉ có số đếm, điểm, thời gian, loại tệp; KHÔNG có tên tệp, tên dự án, nội dung tài liệu, chuỗi kết nối.
//   Câu tìm thử là câu mẫu cố định (không phải câu người dùng gõ), đếm trên toàn chỉ mục không theo quyền ai — kết quả không trả tài liệu nào.
// - `fixDemoConfig`: chỉ cho máy chạy thử (CLI chỉ gọi khi CHO_PHEP_NAP_GIA_LAP=co): bật tìm theo nghĩa đúng địa chỉ tiến trình đã cài, tên
//   mô hình theo tiến trình, chạy cả ngày, ngưỡng điểm riêng cho ảnh; ghi AuditLog như sửa cấu hình bằng tay.
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { writeAudit } from '../../common/audit.js';
import { isLocalAddress, mediaKindOf, minScoreOf, SEMANTIC_KEY, TimTheoNghiaInput, timTheoNghiaConfig, type TimTheoNghiaConfig } from './config.js';
import { BACKFILL_KEY, DIARY_ENTITY, DOC_VERSION_ENTITY } from './indexer.js';
import { normalizeVector, type EmbeddingProvider, type SegmentKind } from './provider.js';

/** Câu tìm thử mặc định (mô tả cảnh công trường, không chứa dữ liệu thật). */
export const SAMPLE_QUERIES = ['đổ bê tông sàn', 'công nhân không đội mũ bảo hộ', 'cốp pha cột', 'máy đào đang đào đất', 'biên bản nghiệm thu'] as const;
export const DEMO_ADDRESS = 'http://127.0.0.1:8765';
/** Ngưỡng ảnh đặt cho demo (CLIP chữ – ảnh: ảnh đúng nghĩa thường 0,25–0,33). Xem lại theo `timThu[].theoLoai.ANH.diemCaoNhat`. */
export const DEMO_IMAGE_MIN_SCORE = 2300;

export interface ProcessHealth {
  traLoi: boolean;
  moHinh: string | null;
  thietBi: string | null;
  gpu: string | null;
  daNap: boolean | null;
}

/** Hỏi /suc-khoe của tiến trình mô hình (chỉ địa chỉ trên chính máy chủ). */
export async function processHealth(address: string, timeoutMs = 10_000): Promise<ProcessHealth> {
  const none: ProcessHealth = { traLoi: false, moHinh: null, thietBi: null, gpu: null, daNap: null };
  if (!address || !isLocalAddress(address)) return none;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${address.replace(/\/+$/, '')}/suc-khoe`, { signal: controller.signal, redirect: 'error' });
    if (!res.ok) return none;
    const body = (await res.json()) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 120) : null);
    return { traLoi: body.ok === true, moHinh: str(body.moHinh), thietBi: str(body.thietBi), gpu: str(body.gpu), daNap: typeof body.daNap === 'boolean' ? body.daNap : null };
  } catch {
    return none;
  } finally {
    clearTimeout(timer);
  }
}

interface KindHit {
  soTepKhop: number;
  diemCaoNhat: number | null;
  nguong: number;
}

export interface SemanticHealthReport {
  luc: string;
  cauHinh: {
    bat: boolean;
    diaChi: string;
    moHinh: string;
    diemToiThieu: number;
    diemToiThieuAnh: number | null;
    gioChay: { tu: string; den: string };
    anhNhatKy: boolean;
    soLoaiTep: number;
  };
  tienTrinh: ProcessHealth | null;
  lapBu: unknown;
  doanTheoLoai: Record<string, number>;
  doanKhacMoHinh: number;
  tepDaLapChiMuc: { khoHoSo: number; anhNhatKy: number };
  anhNhatKy: { tong: number; daLap: number };
  viec: { cho: number; choTienTrinh: number; dangChay: number; xong: number; loi: number };
  loiGanNhat: { luc: string | null; loaiTep: string | null; loi: string }[];
  timThu: { cau: string; mili: number; soTepKhop: number; theoLoai: Partial<Record<SegmentKind, KindHit>> }[] | null;
  ghiChu: string[];
}

const KINDS: readonly SegmentKind[] = ['TRANG', 'ANH', 'AM_THANH', 'VIDEO'];

/** Báo cáo chỉ đọc. `provider` null = không tìm thử (tiến trình chưa trả lời hoặc chưa bật). */
export async function semanticHealthReport(
  prisma: PrismaService,
  opts: { provider: EmbeddingProvider | null; health: ProcessHealth | null; queries?: readonly string[]; now?: Date },
): Promise<SemanticHealthReport> {
  const config = await timTheoNghiaConfig(prisma);
  const ghiChu: string[] = [];
  const [byKind, otherModel, byStatus, waitingProvider, backfill, errors] = await Promise.all([
    prisma.fileEmbedding.groupBy({ by: ['kind'], _count: { _all: true } }),
    prisma.fileEmbedding.count({ where: { model: { not: opts.provider?.model ?? config.moHinh } } }),
    prisma.embeddingJob.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.embeddingJob.count({ where: { status: 'CHO', error: { startsWith: 'Tiến trình mô hình chưa trả lời' } } }),
    prisma.appSetting.findUnique({ where: { key: BACKFILL_KEY } }),
    prisma.embeddingJob.findMany({ where: { status: 'LOI' }, orderBy: { finishedAt: 'desc' }, take: 5, select: { finishedAt: true, error: true, attachment: { select: { fileName: true } } } }),
  ]);
  const files = await prisma.$queryRaw<{ entityType: string; n: bigint }[]>`
    SELECT a."entityType", count(DISTINCT a."id") AS "n" FROM "Attachment" a
    WHERE EXISTS (SELECT 1 FROM "FileEmbedding" e WHERE e."attachmentId" = a."id")
    GROUP BY a."entityType"`;
  const photos = await prisma.$queryRaw<{ tong: bigint; daLap: bigint }[]>`
    SELECT count(*) AS "tong", count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "FileEmbedding" e WHERE e."attachmentId" = a."id")) AS "daLap"
    FROM "Attachment" a
    WHERE a."entityType" = ${DIARY_ENTITY} AND a."unusedAt" IS NULL
      AND lower(substring(a."fileName" from '\\.([A-Za-z0-9]+)$')) IN ('jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'bmp', 'heic')`;
  const count = (status: string) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
  const filesOf = (entity: string) => Number(files.find((row) => row.entityType === entity)?.n ?? 0);

  let timThu: SemanticHealthReport['timThu'] = null;
  if (opts.provider) {
    timThu = [];
    for (const cau of opts.queries ?? SAMPLE_QUERIES) {
      const started = Date.now();
      let vector: number[] | null = null;
      try {
        vector = normalizeVector(await opts.provider.embedQuery(cau));
      } catch (error) {
        ghiChu.push(`Không nhúng được câu tìm thử: ${(error instanceof Error ? error.message : String(error)).slice(0, 160)}`);
        break;
      }
      if (!vector) continue;
      const rows = await prisma.$queryRaw<{ kind: SegmentKind; attachmentId: string; score: number }[]>`
        SELECT e."kind"::text AS "kind", e."attachmentId", max(xl_dot(e."vector", ${vector}::double precision[])) AS "score"
        FROM "FileEmbedding" e
        WHERE e."model" = ${opts.provider.model} AND e."dim" = ${vector.length}
        GROUP BY e."kind", e."attachmentId"`;
      const theoLoai: Partial<Record<SegmentKind, KindHit>> = {};
      const matched = new Set<string>();
      for (const kind of KINDS) {
        const ofKind = rows.filter((row) => row.kind === kind);
        if (!ofKind.length) continue;
        const nguong = minScoreOf(config, kind);
        const hits = ofKind.filter((row) => Number(row.score) * 10_000 >= nguong);
        hits.forEach((row) => matched.add(row.attachmentId));
        theoLoai[kind] = { soTepKhop: hits.length, diemCaoNhat: Math.round(Math.max(...ofKind.map((row) => Number(row.score))) * 10_000), nguong };
      }
      timThu.push({ cau, mili: Date.now() - started, soTepKhop: matched.size, theoLoai });
    }
  } else {
    ghiChu.push('Không tìm thử: tiến trình mô hình chưa trả lời hoặc tìm theo nghĩa chưa bật.');
  }
  if (!config.bat) ghiChu.push('Tìm theo nghĩa đang TẮT trong cấu hình khoHoSo.timTheoNghia.');
  if (opts.provider && otherModel > 0) ghiChu.push(`${otherModel} đoạn lập bằng mô hình khác mô hình đang dùng — sẽ được lập lại.`);

  return {
    luc: (opts.now ?? new Date()).toISOString(),
    cauHinh: {
      bat: config.bat,
      diaChi: config.diaChi, // chỉ nhận địa chỉ trên chính máy chủ (127.0.0.1…), không phải dữ liệu nhạy cảm
      moHinh: config.moHinh,
      diemToiThieu: config.diemToiThieu,
      diemToiThieuAnh: config.diemToiThieuAnh ?? null,
      gioChay: config.gioChay,
      anhNhatKy: config.anhNhatKy,
      soLoaiTep: config.loaiTep.length,
    },
    tienTrinh: opts.health,
    lapBu: backfill?.value ?? null,
    doanTheoLoai: Object.fromEntries(byKind.map((row) => [row.kind, row._count._all])),
    doanKhacMoHinh: otherModel,
    tepDaLapChiMuc: { khoHoSo: filesOf(DOC_VERSION_ENTITY), anhNhatKy: filesOf(DIARY_ENTITY) },
    anhNhatKy: { tong: Number(photos[0]?.tong ?? 0), daLap: Number(photos[0]?.daLap ?? 0) },
    viec: { cho: count('CHO'), choTienTrinh: waitingProvider, dangChay: count('DANG_CHAY'), xong: count('XONG'), loi: count('LOI') },
    // Không ghi tên tệp: chỉ loại đoạn theo đuôi tệp và lỗi đã cắt ngắn.
    loiGanNhat: errors.map((row) => ({ luc: row.finishedAt?.toISOString() ?? null, loaiTep: mediaKindOf(row.attachment.fileName), loi: (row.error ?? '').slice(0, 200) })),
    timThu,
    ghiChu,
  };
}

/**
 * Cấu hình đúng cho máy chạy thử (demo) sau khi tiến trình mô hình đã trả lời. Trả danh sách thay đổi (rỗng = đã đúng, không ghi gì).
 * Không đổi `soKetQuaNghiaToiDa`, `dungLuongToiDaMb`, `diemToiThieu` (chữ – chữ); không tắt gì người quản trị đã bật.
 */
export function demoConfigChanges(current: TimTheoNghiaConfig, health: ProcessHealth): { next: TimTheoNghiaConfig; changes: string[] } {
  const next: TimTheoNghiaConfig = { ...current, gioChay: { ...current.gioChay }, loaiTep: [...current.loaiTep] };
  const changes: string[] = [];
  if (!health.traLoi) return { next, changes };
  if (!next.bat) { next.bat = true; changes.push('bat: true'); }
  if (!next.diaChi || !isLocalAddress(next.diaChi)) { next.diaChi = DEMO_ADDRESS; changes.push(`diaChi: ${DEMO_ADDRESS}`); }
  const model = health.moHinh ? health.moHinh.slice(0, 100) : null;
  if (model && next.moHinh !== model) { next.moHinh = model; changes.push(`moHinh: ${model}`); }
  if (next.gioChay.tu !== next.gioChay.den) { next.gioChay = { tu: '00:00', den: '00:00' }; changes.push('gioChay: cả ngày'); }
  if (next.diemToiThieuAnh === undefined) { next.diemToiThieuAnh = DEMO_IMAGE_MIN_SCORE; changes.push(`diemToiThieuAnh: ${DEMO_IMAGE_MIN_SCORE}`); }
  if (!next.anhNhatKy) { next.anhNhatKy = true; changes.push('anhNhatKy: true'); }
  for (const ext of ['pdf', 'jpg', 'jpeg', 'png']) if (!next.loaiTep.includes(ext)) { next.loaiTep.push(ext); changes.push(`loaiTep thêm ${ext}`); }
  return { next, changes };
}

/** Ghi cấu hình của `demoConfigChanges` (kèm AuditLog). Trả danh sách thay đổi đã ghi. */
export async function fixDemoConfig(prisma: PrismaService, health: ProcessHealth, now = new Date()): Promise<string[]> {
  const { next, changes } = demoConfigChanges(await timTheoNghiaConfig(prisma), health);
  if (!changes.length) return [];
  const value = TimTheoNghiaInput.parse(next) as unknown as Prisma.InputJsonValue;
  await prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.findUnique({ where: { key: SEMANTIC_KEY } });
    await tx.appSetting.upsert({ where: { key: SEMANTIC_KEY }, create: { key: SEMANTIC_KEY, value }, update: { value } });
    await writeAudit(tx, {
      entityType: 'AppSetting', entityId: SEMANTIC_KEY, action: 'SUA', projectId: null, userId: null,
      before: before?.value ?? null, after: { ...(value as object), nguon: `M28-13c tự cấu hình máy chạy thử ${now.toISOString()}` },
    });
  });
  return changes;
}

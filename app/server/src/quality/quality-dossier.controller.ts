// M31-4 (docs/64 mục 3.5, 4.5, 5; kiểm thử M31 số 7; PL-05 — CHUA-DOI-CHIEU): hồ sơ chất lượng theo hạng mục — API.
// - Cây hạng mục có số đếm từng nhóm và cờ (còn thiếu theo kế hoạch, điểm dừng chưa chấp thuận, NCR mở, thí nghiệm chờ kết quả).
// - Hồ sơ một hạng mục (qualityDossierFor): bản ghi theo nhóm, mỗi dòng có đường dẫn về bản ghi gốc. Không lưu bảng gom.
// - Tải gói hồ sơ chất lượng của một hoặc nhiều hạng mục: tệp nén gồm BANG-KE.xlsx và tệp đính kèm xếp theo thư mục hạng mục / nhóm,
//   dùng lại cách làm gói của M27, M6-2: tệp kiểm mã băm SHA-256 trước khi đưa vào (sai thì không đưa, ghi TEP-LOI.txt), tên tệp an toàn,
//   chống trùng tên; giới hạn dung lượng (QUALITY_BUNDLE_MAX_BYTES) — vượt thì từ chối và đề nghị chọn ít hạng mục hơn. CHƯA có chạy nền
//   khi gói lớn (M27 cũng chưa có). Mỗi lần tải ghi AccessLog XUAT_NHAY_CAM nhóm HO_SO_CHAT_LUONG.
// - Chỉ người trong công ty có CHAT_LUONG_XEM ở dự án (tài khoản ngoài bị chặn ở cổng: không gắn @ExternalAllowed). Mọi truy vấn đi qua
//   lớp lọc phạm vi dự án, nên gói chỉ gồm bản ghi người tải xem được.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Controller, Get, NotFoundException, Param, PayloadTooLargeException, Query, StreamableFile } from '@nestjs/common';
import JSZip from 'jszip';
import { AccessLogService } from '../access/access-log.service.js';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import { zUuid } from '../common/validation.js';
import { safeFileName, safePathPart, uniqueName } from '../completion/records-calc.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { requireQualityRead } from './quality-access.js';
import {
  countsOf, DOSSIER_GROUP_FOLDERS, DOSSIER_GROUP_LABELS, DOSSIER_GROUPS, loadQualityRecords, recordsOfNode, type DossierRecord, type QualityRecords,
} from './quality-dossier.js';
import { QualityPlansController } from './quality-plans.controller.js';
// Nguồn việc trang Hôm nay của chất lượng (đăng ký khi nạp bộ điều khiển này).
import './quality-sources.js';

/** Giới hạn tổng dung lượng tệp của một gói (byte). Vượt thì từ chối, đề nghị chọn ít hạng mục hơn. */
export const QUALITY_BUNDLE_MAX_BYTES = 300 * 1024 * 1024;
const MAX_NODES = 50;
const NOTE = 'Hồ sơ gom từ phân hệ gốc lúc xem (không lưu bảng gom). Số lần yêu cầu – đã làm – còn thiếu là phép đếm để theo dõi, không phải kết luận hồ sơ chất lượng đủ hay không (PL-77, chưa đối chiếu).';

type PlanCount = ReturnType<QualityPlansController['itemCounts']>;

/** Phép đếm M31-1 cho mọi mục kế hoạch của dự án (một lần cho cả trang). */
async function planCountsOf(prisma: PrismaService, scoped: ScopedPrisma, projectId: string): Promise<Map<string, PlanCount>> {
  const plans = new QualityPlansController(prisma);
  const [items, counts] = await Promise.all([scoped.qualityPlanItem.findMany({ where: { projectId } }), plans.projectCounts(scoped, projectId)]);
  return new Map(items.map((i) => [i.id, plans.itemCounts(i, counts)]));
}

function rowOut(r: DossierRecord, planCounts: ReadonlyMap<string, PlanCount>) {
  const c = r.mucKeHoachId ? planCounts.get(r.mucKeHoachId) : undefined;
  return {
    nhom: r.nhom, id: r.id, so: r.so, ten: r.ten, ngay: r.ngay, trangThai: r.trangThai, hangMucId: r.hangMucId, lienKet: r.lienKet,
    ...(c ? { soLanYeuCau: c.soLanYeuCau, daLam: c.daLam, conThieu: c.conThieu } : {}),
  };
}

/**
 * Hồ sơ chất lượng của một hạng mục (kể cả hạng mục con cháu): bản ghi theo nhóm, số đếm và cờ. Đọc lại từ phân hệ gốc mỗi lần gọi.
 * `wbsNodeId` phải thuộc dự án (không thì 404).
 */
export async function qualityDossierFor(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, wbsNodeId: string, loaded?: { data: QualityRecords; planCounts: Map<string, PlanCount> }) {
  const data = loaded?.data ?? (await loadQualityRecords(scoped, projectId));
  const node = data.wbs.find((w) => w.id === wbsNodeId);
  if (!node) throw new NotFoundException('Không tìm thấy hạng mục của dự án.');
  const planCounts = loaded?.planCounts ?? (await planCountsOf(prisma, scoped, projectId));
  const rows = recordsOfNode(data, wbsNodeId);
  const { dem, co } = countsOf(rows, (id) => planCounts.get(id)?.conThieu ?? null);
  return {
    duAnId: projectId,
    hangMuc: { id: node.id, ma: node.code, ten: node.name },
    dem, co,
    nhom: DOSSIER_GROUPS.map((g) => {
      const list = rows.filter((r) => r.nhom === g);
      return { ma: g, ten: DOSSIER_GROUP_LABELS[g], soDong: list.length, dong: list.map((r) => rowOut(r, planCounts)) };
    }),
    ghiChu: NOTE,
  };
}

const COLUMNS: ExportColumn[] = [
  { key: 'stt', header: 'STT', width: 6 },
  { key: 'hangMuc', header: 'Hạng mục', width: 30 },
  { key: 'nhom', header: 'Nhóm', width: 28 },
  { key: 'so', header: 'Số', width: 14 },
  { key: 'ten', header: 'Bản ghi', width: 50 },
  { key: 'ngay', header: 'Ngày', width: 12 },
  { key: 'trangThai', header: 'Trạng thái', width: 18 },
  { key: 'tenTep', header: 'Tên tệp', width: 36 },
  { key: 'duongDan', header: 'Đường dẫn trong gói', width: 70 },
  { key: 'sha256', header: 'Mã băm SHA-256', width: 66 },
];
const vnDate = (d: Date | null) => (d ? `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}` : '');

@Controller()
export class QualityDossierController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  /** Cây hạng mục với số đếm từng nhóm và cờ của mỗi hạng mục (gồm hạng mục con cháu); kèm phần chưa gắn hạng mục. */
  @Get('du-an/:projectId/chat-luong/ho-so')
  async tree(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = await this.open(me, projectId);
    const [data, planCounts] = await Promise.all([loadQualityRecords(scoped, projectId), planCountsOf(this.prisma, scoped, projectId)]);
    const missingOf = (id: string) => planCounts.get(id)?.conThieu ?? null;
    return {
      duAnId: projectId,
      hangMuc: data.wbs.map((w) => ({ id: w.id, chaId: w.parentId, ma: w.code, ten: w.name, ...countsOf(recordsOfNode(data, w.id), missingOf) })),
      chuaGanHangMuc: countsOf(data.records.filter((r) => r.hangMucId === null), missingOf),
      tong: countsOf(data.records, missingOf),
      ghiChu: NOTE,
    };
  }

  /** Gói tệp nén hồ sơ chất lượng của một hoặc nhiều hạng mục (`hangMucIds` cách nhau dấu phẩy). */
  @Get('du-an/:projectId/chat-luong/ho-so/goi')
  async bundle(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('hangMucIds') idsText?: string): Promise<StreamableFile> {
    const scoped = await this.open(me, projectId);
    const ids = [...new Set((idsText ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
    if (!ids.length || ids.length > MAX_NODES || ids.some((id) => !zUuid.safeParse(id).success)) {
      throw new BadRequestException(`Chọn từ 1 đến ${MAX_NODES} hạng mục (mã hạng mục cách nhau dấu phẩy).`);
    }
    const data = await loadQualityRecords(scoped, projectId);
    const nodes = ids.map((id) => data.wbs.find((w) => w.id === id));
    if (nodes.some((n) => !n)) throw new NotFoundException('Không tìm thấy hạng mục của dự án.');
    const planCounts = await planCountsOf(this.prisma, scoped, projectId);

    // Bản ghi theo từng hạng mục đã chọn, và mọi tệp cần cho gói.
    const parts = nodes.map((node) => ({ node: node!, rows: recordsOfNode(data, node!.id) }));
    const wanted = new Map<string, Set<string>>();
    for (const p of parts) for (const r of p.rows) for (const s of r.tepTu) wanted.set(s.entityType, (wanted.get(s.entityType) ?? new Set()).add(s.entityId));
    const attachments = wanted.size
      ? await scoped.attachment.findMany({ where: { projectId, OR: [...wanted.entries()].map(([entityType, set]) => ({ entityType, entityId: { in: [...set] } })) }, orderBy: { createdAt: 'asc' } })
      : [];
    const filesOf = new Map<string, typeof attachments>();
    for (const a of attachments) filesOf.set(`${a.entityType}:${a.entityId}`, [...(filesOf.get(`${a.entityType}:${a.entityId}`) ?? []), a]);
    const total = parts.reduce((n, p) => n + p.rows.reduce((m, r) => m + r.tepTu.reduce((k, s) => k + (filesOf.get(`${s.entityType}:${s.entityId}`) ?? []).reduce((x, a) => x + a.size, 0), 0), 0), 0);
    if (total > QUALITY_BUNDLE_MAX_BYTES) {
      throw new PayloadTooLargeException(`Gói hồ sơ chất lượng quá lớn (${Math.ceil(total / 1024 / 1024)} MB, tối đa ${QUALITY_BUNDLE_MAX_BYTES / 1024 / 1024} MB). Chọn ít hạng mục hơn để tải.`);
    }

    const zip = new JSZip();
    const now = new Date();
    const sheet: Record<string, unknown>[] = [];
    const failed: string[] = [];
    let fileCount = 0;
    const usedNodeDirs = new Set<string>();
    for (const { node, rows } of parts) {
      const nodeDir = uniqueName(safePathPart(`${node.code} ${node.name}`), usedNodeDirs);
      const usedRecordDirs = new Map<string, Set<string>>();
      for (const r of rows) {
        const base = { hangMuc: `${node.code} ${node.name}`, nhom: DOSSIER_GROUP_LABELS[r.nhom], so: r.so ?? '', ten: r.ten, ngay: vnDate(r.ngay), trangThai: r.trangThai };
        const files = r.tepTu.flatMap((s) => filesOf.get(`${s.entityType}:${s.entityId}`) ?? []);
        if (!files.length) {
          sheet.push({ ...base, tenTep: r.nhom === 'KE_HOACH' || r.nhom === 'NHAT_KY' ? '(bản ghi trong phần mềm)' : '(chưa có tệp)' });
          continue;
        }
        const groupDir = `${nodeDir}/${DOSSIER_GROUP_FOLDERS[r.nhom]}`;
        const recordDirs = usedRecordDirs.get(groupDir) ?? new Set<string>();
        usedRecordDirs.set(groupDir, recordDirs);
        const dir = `${groupDir}/${uniqueName(safePathPart(r.so ?? r.ten), recordDirs)}`;
        const usedNames = new Set<string>();
        for (const a of files) {
          const path = `${dir}/${uniqueName(safeFileName(a.fileName), usedNames)}`;
          try {
            const content = await readFile(join(uploadDir(), a.storageKey));
            if (sha256(content) !== a.sha256) throw new Error('sai mã băm');
            zip.file(path, content, { date: now });
            fileCount += 1;
            sheet.push({ ...base, tenTep: a.fileName, duongDan: path, sha256: a.sha256 });
          } catch {
            failed.push(path);
            sheet.push({ ...base, tenTep: a.fileName, duongDan: `(KHÔNG CÓ TRONG GÓI: tệp lỗi) ${path}`, sha256: a.sha256 });
          }
        }
      }
    }
    sheet.forEach((r, i) => { r.stt = i + 1; });
    const project = await scoped.project.findUnique({ where: { id: projectId }, select: { code: true, name: true } });
    zip.file('BANG-KE.xlsx', await writeTableXlsx('Bảng kê', `BẢNG KÊ HỒ SƠ CHẤT LƯỢNG — ${project?.name ?? ''} (bố cục của phần mềm, CHUA-DOI-CHIEU)`, COLUMNS, sheet), { date: now });
    if (failed.length) zip.file('TEP-LOI.txt', `Các tệp sau không đọc được hoặc đã bị thay đổi so với lúc tải lên (sai mã băm) nên KHÔNG có trong gói:\n${failed.join('\n')}\n`, { date: now });
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    await this.accessLog.record({
      kind: 'XUAT_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_CHAT_LUONG', projectId, method: 'GET',
      path: `/api/du-an/${projectId}/chat-luong/ho-so/goi`,
      detail: { hangMucIds: ids, soBanGhi: parts.reduce((n, p) => n + p.rows.length, 0), soTep: fileCount, soTepLoi: failed.length, conThieu: Object.fromEntries(parts.map((p) => [p.node.id, countsOf(p.rows, (id) => planCounts.get(id)?.conThieu ?? null).co.conThieuTheoKeHoach])) },
    });
    const name = `ho-so-chat-luong-${(project?.code ?? 'du-an').normalize('NFD').replace(/[^\w.-]+/g, '-').slice(0, 60)}.zip`;
    return new StreamableFile(buffer, { type: 'application/zip', disposition: `attachment; filename="${name}"` });
  }

  /** Hồ sơ chất lượng của một hạng mục: bản ghi theo nhóm, có đường dẫn về bản ghi gốc. */
  @Get('du-an/:projectId/chat-luong/ho-so/:wbsNodeId')
  async dossier(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('wbsNodeId') wbsNodeId: string) {
    const scoped = await this.open(me, projectId);
    if (!zUuid.safeParse(wbsNodeId).success) throw new NotFoundException('Không tìm thấy hạng mục của dự án.');
    return qualityDossierFor(this.prisma, scoped, projectId, wbsNodeId);
  }

  private async open(me: UserContext, projectId: string): Promise<ScopedPrisma> {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    requireQualityRead(me, projectId);
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    return scoped;
  }
}

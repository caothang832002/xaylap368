// M6-2 (docs/46 mục M6; PL-02, PL-05): xuất mục lục và gói tệp nén của hồ sơ hoàn thành theo đúng cây danh mục, để in hoặc nộp
// khi cơ quan yêu cầu.
// - Gói gồm: tệp đính kèm trực tiếp của từng mục và tệp của tài liệu tự gom (bản quét hợp đồng và phụ lục, biên bản nghiệm thu đã
//   ký, chứng từ lô vật liệu, bản vẽ hoàn công hiện hành), xếp trong thư mục theo cây; kèm MUC-LUC.xlsx ở gốc.
// - Nhật ký thi công là bản ghi trong phần mềm (không phải tệp): có trong mục lục, in từ màn hình nhật ký.
// - Mỗi tệp được kiểm mã băm SHA-256 trước khi đưa vào gói; tệp không đọc được hoặc sai mã băm thì KHÔNG đưa vào và ghi rõ.
// - Mục lục theo bố cục riêng của phần mềm (CHUA-DOI-CHIEU), không phải mẫu nhà nước.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Controller, Get, Param, StreamableFile } from '@nestjs/common';
import JSZip from 'jszip';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { completeness, effectiveStatus, treeOrder, type LeafState } from './completion-calc.js';
import { COMPLETION_ATTACHMENT, completionTemplate, gatherer } from './completion-queries.js';
import { safeFileName, safePathPart, uniqueName } from './records-calc.js';

interface IndexFile {
  id: string;
  tenTep: string;
  kichThuoc: number;
  sha256: string;
  /** Đường dẫn của tệp trong gói nén. */
  duongDan: string;
}
interface IndexDoc {
  nguon: string;
  ten: string;
  ngay: Date | null;
  tep: IndexFile[];
}
export interface IndexEntry {
  mucId: string;
  ma: string;
  ten: string;
  cap: number;
  laNhom: boolean;
  /** Thư mục của mục trong gói nén. */
  duongDan: string;
  benChiuTrachNhiem: string;
  batBuoc: boolean;
  trangThai: string | null;
  lyDoKhongApDung: string | null;
  taiLieu: IndexDoc[];
  tep: IndexFile[];
}

const PARTY_LABELS: Record<string, string> = { NHA_THAU: 'Nhà thầu', CHU_DAU_TU: 'Chủ đầu tư', TU_VAN_GIAM_SAT: 'Tư vấn giám sát', TU_VAN_THIET_KE: 'Tư vấn thiết kế', THAU_PHU: 'Thầu phụ', KHAC: 'Khác' };
const STATUS_LABELS: Record<string, string> = { CHUA_CO: 'Chưa có', DANG_LAP: 'Đang lập', DU: 'Đủ', KHONG_AP_DUNG: 'Không áp dụng' };
const vnDate = (d: Date | null) => (d ? `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}` : '');

const COLUMNS: ExportColumn[] = [
  { key: 'stt', header: 'STT', width: 6 },
  { key: 'ma', header: 'Mã mục', width: 14 },
  { key: 'ten', header: 'Tên mục', width: 46 },
  { key: 'ben', header: 'Bên chịu trách nhiệm', width: 20 },
  { key: 'batBuoc', header: 'Bắt buộc', width: 10 },
  { key: 'trangThai', header: 'Trạng thái', width: 22 },
  { key: 'taiLieu', header: 'Tài liệu', width: 50 },
  { key: 'ngay', header: 'Ngày', width: 12 },
  { key: 'tenTep', header: 'Tên tệp', width: 36 },
  { key: 'duongDan', header: 'Đường dẫn trong gói', width: 70 },
  { key: 'sha256', header: 'Mã băm SHA-256', width: 66 },
];

@Controller()
export class CompletionExportController {
  constructor(private readonly prisma: PrismaService) {}

  /** Mục lục hồ sơ hoàn thành: từng mục theo cây, tài liệu tự gom và tệp của mục, kèm đường dẫn trong gói nén. */
  @Get('du-an/:projectId/ho-so-hoan-thanh/muc-luc')
  async index(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const { header, entries } = await this.build(scoped, projectId);
    return { ...header, muc: entries };
  }

  @Get('du-an/:projectId/ho-so-hoan-thanh/muc-luc/xuat-excel')
  async indexExcel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const { header, entries } = await this.build(scoped, projectId);
    const buffer = await indexWorkbook(header.tenDuAn, entries);
    return new StreamableFile(buffer, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', disposition: `attachment; filename="muc-luc-ho-so-hoan-thanh-${safeAscii(header.maDuAn)}.xlsx"` });
  }

  /** Gói tệp nén theo cây danh mục, kèm MUC-LUC.xlsx. Mỗi lần xuất được ghi vào nhật ký thay đổi. */
  @Get('du-an/:projectId/ho-so-hoan-thanh/goi')
  async bundle(@CurrentUser() me: UserContext, @Param('projectId') projectId: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const { header, entries, storage } = await this.build(scoped, projectId);
    const zip = new JSZip();
    const failed: string[] = [];
    for (const entry of entries) {
      if (entry.trangThai !== 'KHONG_AP_DUNG') zip.folder(entry.duongDan);
      for (const file of [...entry.tep, ...entry.taiLieu.flatMap((d) => d.tep)]) {
        try {
          const content = await readFile(join(uploadDir(), storage.get(file.id) ?? ''));
          if (sha256(content) !== file.sha256) throw new Error('sai mã băm');
          zip.file(file.duongDan, content, { date: header.lapLuc });
        } catch {
          failed.push(file.duongDan);
        }
      }
    }
    zip.file('MUC-LUC.xlsx', await indexWorkbook(header.tenDuAn, entries, failed), { date: header.lapLuc });
    if (failed.length) zip.file('TEP-LOI.txt', `Các tệp sau không đọc được hoặc đã bị thay đổi so với lúc tải lên (sai mã băm) nên KHÔNG có trong gói:\n${failed.join('\n')}\n`, { date: header.lapLuc });
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    await writeAudit(scoped, { entityType: 'CompletionDossier', entityId: projectId, action: 'XUAT_GOI', projectId, userId: me.userId, after: { soTep: header.soTep - failed.length, soTepLoi: failed.length, du: header.du } });
    return new StreamableFile(buffer, { type: 'application/zip', disposition: `attachment; filename="ho-so-hoan-thanh-${safeAscii(header.maDuAn)}.zip"` });
  }

  private async build(scoped: ScopedPrisma, projectId: string) {
    const [project, rows, g, template] = await Promise.all([
      scoped.project.findUnique({ where: { id: projectId }, select: { code: true, name: true } }),
      scoped.completionItem.findMany({ where: { projectId } }),
      gatherer(scoped, projectId),
      completionTemplate(this.prisma),
    ]);
    const docsOf = new Map(rows.map((r) => [r.id, r.isGroup ? [] : g.docsFor(r.autoSource, r.wbsNodeId)]));
    // Mọi tệp cần cho gói: tệp của mục và tệp của các tài liệu tự gom.
    const wanted = new Map<string, Set<string>>();
    const want = (entityType: string, entityId: string) => wanted.set(entityType, (wanted.get(entityType) ?? new Set()).add(entityId));
    for (const r of rows) want(COMPLETION_ATTACHMENT, r.id);
    for (const docs of docsOf.values()) for (const d of docs) for (const s of d.tepTu) want(s.entityType, s.entityId);
    const attachments = wanted.size
      ? await scoped.attachment.findMany({ where: { projectId, OR: [...wanted.entries()].map(([entityType, ids]) => ({ entityType, entityId: { in: [...ids] } })) }, orderBy: { createdAt: 'asc' } })
      : [];
    const filesOf = new Map<string, typeof attachments>();
    for (const a of attachments) filesOf.set(`${a.entityType}:${a.entityId}`, [...(filesOf.get(`${a.entityType}:${a.entityId}`) ?? []), a]);
    const storage = new Map(attachments.map((a) => [a.id, a.storageKey]));

    const folderName = (r: { code: string; name: string }) => safePathPart(`${r.code} ${r.name}`);
    const leaves: LeafState[] = [];
    let total = 0;
    const entries: IndexEntry[] = treeOrder(rows).map(({ row, level, ancestors }) => {
      const folder = [...ancestors, row].map(folderName).join('/');
      const used = new Set<string>();
      const place = (dir: string, list: typeof attachments): IndexFile[] =>
        list.map((a) => ({ id: a.id, tenTep: a.fileName, kichThuoc: a.size, sha256: a.sha256, duongDan: `${dir}/${uniqueName(safeFileName(a.fileName), used)}` }));
      const own = place(folder, filesOf.get(`${COMPLETION_ATTACHMENT}:${row.id}`) ?? []);
      const usedDirs = new Set<string>();
      const docs: IndexDoc[] = (docsOf.get(row.id) ?? []).map((d) => {
        const list = d.tepTu.flatMap((s) => filesOf.get(`${s.entityType}:${s.entityId}`) ?? []);
        // Mỗi tài liệu tự gom có tệp nằm trong một thư mục con mang tên tài liệu.
        const dir = list.length ? `${folder}/${uniqueName(safePathPart(d.ten), usedDirs)}` : folder;
        used.clear();
        return { nguon: d.loai, ten: d.ten, ngay: d.ngay, tep: place(dir, list) };
      });
      const status = row.isGroup ? null : effectiveStatus(row.status, docs.length + own.length);
      if (!row.isGroup) leaves.push({ id: row.id, code: row.code, name: row.name, required: row.required, status: status!, wbsNodeId: row.wbsNodeId });
      total += own.length + docs.reduce((n, d) => n + d.tep.length, 0);
      return { mucId: row.id, ma: row.code, ten: row.name, cap: level, laNhom: row.isGroup, duongDan: folder, benChiuTrachNhiem: row.responsible, batBuoc: row.required, trangThai: status, lyDoKhongApDung: row.naReason, taiLieu: docs, tep: own };
    });
    const result = completeness(leaves);
    return {
      header: { duAnId: projectId, maDuAn: project?.code ?? '', tenDuAn: project?.name ?? '', lapLuc: new Date(), trangThaiDoiChieu: template.trangThaiDoiChieu, du: result.du, thieu: result.thieu, tong: result.tong, soTep: total },
      entries,
      storage,
    };
  }
}

const safeAscii = (text: string) => text.normalize('NFD').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'du-an';

/** Mục lục dạng Excel: mỗi tệp một dòng; tài liệu không có tệp và mục chưa có gì cũng có dòng để thấy còn thiếu. */
async function indexWorkbook(projectName: string, entries: readonly IndexEntry[], failed: readonly string[] = []): Promise<Buffer> {
  const bad = new Set(failed);
  const rows: Record<string, unknown>[] = [];
  const base = (e: IndexEntry) => ({
    ma: e.ma, ten: `${'  '.repeat(e.cap - 1)}${e.ten}`, ben: PARTY_LABELS[e.benChiuTrachNhiem] ?? e.benChiuTrachNhiem, batBuoc: e.laNhom ? '' : e.batBuoc ? 'Có' : 'Không',
    trangThai: e.trangThai ? `${STATUS_LABELS[e.trangThai] ?? e.trangThai}${e.trangThai === 'KHONG_AP_DUNG' && e.lyDoKhongApDung ? `: ${e.lyDoKhongApDung}` : ''}` : '',
  });
  const fileCells = (f: IndexFile) => ({ tenTep: f.tenTep, duongDan: bad.has(f.duongDan) ? `(KHÔNG CÓ TRONG GÓI: tệp lỗi) ${f.duongDan}` : f.duongDan, sha256: f.sha256 });
  for (const e of entries) {
    const before = rows.length;
    for (const f of e.tep) rows.push({ ...base(e), taiLieu: 'Tệp đính kèm của mục', ...fileCells(f) });
    for (const d of e.taiLieu) {
      if (!d.tep.length) rows.push({ ...base(e), taiLieu: d.ten, ngay: vnDate(d.ngay), tenTep: d.nguon === 'NHAT_KY' ? '(bản ghi trong phần mềm, in từ màn hình nhật ký)' : '(chưa có tệp)' });
      for (const f of d.tep) rows.push({ ...base(e), taiLieu: d.ten, ngay: vnDate(d.ngay), ...fileCells(f) });
    }
    if (rows.length === before) rows.push(base(e));
  }
  rows.forEach((r, i) => { r.stt = i + 1; });
  return writeTableXlsx('Mục lục', `MỤC LỤC HỒ SƠ HOÀN THÀNH — ${projectName} (bố cục của phần mềm, CHUA-DOI-CHIEU)`, COLUMNS, rows);
}

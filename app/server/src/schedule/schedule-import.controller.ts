// M12-2 (docs/48 mục 4.1; kiểm thử 1–4): nhập tiến độ từ tệp XML của Microsoft Project hoặc Excel theo mẫu; xuất Excel.
// - Luôn XEM TRƯỚC rồi mới ghi (`doc-thu` không ghi gì). Bước ghi tính lại đúng kế hoạch đó; còn lỗi chặn thì không ghi dòng nào.
// - Nhập lại vào bản đã có: khớp theo khóa của phần mềm (tệp Excel do phần mềm xuất), theo UID của Microsoft Project, rồi theo
//   mã WBS. Việc khớp giữ `taskKey`, dòng khối lượng, % tay, ngày thực tế, hạng mục, mốc hợp đồng. Việc không còn trong tệp:
//   mặc định GIỮ và đánh dấu; gửi `xoaViecVang=true` thì xóa.
// - Gợi ý gắn hạng mục và dòng BOQ theo mã, tên trùng: CHỈ gợi ý ở bước xem trước, người dùng tự gắn. Không dùng AI.
// - Quyền: TIEN_DO_SUA để nhập; ai xem được dự án thì xuất được Excel (tệp không có số tiền nào).
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, Controller, Get, Param, Post, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { readWorkbook, UnsupportedFileError } from '../boq/excel.js';
import { normalizeText } from '../boq/readers/text.js';
import { milestoneRows } from '../changes/milestone-queries.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { baselineName, defaultProgressMode, progressModeAllowed } from './schedule-calc.js';
import {
  looksLikeXml, MAX_IMPORT_TASKS, MAX_SCHEDULE_IMPORT_BYTES, parseMspXml, parseScheduleSheets, SCHEDULE_FIELDS, SCHEDULE_HEADERS, ScheduleFileError, writeScheduleXlsx,
  type ImportedSchedule, type ScheduleColumnMapping, type ScheduleExportRow,
} from './schedule-import-files.js';
import { looksLikeMpp, looksLikeXer, MPP_REFUSAL, parseXer } from './xer-parser.js';
import { cyclicNodes, planImport, type ExistingTask, type ImportPlan } from './schedule-import-plan.js';
import { assertScheduleEditable } from './schedule.controller.js';
import { currentBoq, normalizeTree, scheduleOr404, scheduleView } from './schedule-queries.js';

interface UploadedFileBlob {
  buffer: Buffer;
  originalname: string;
  mimetype?: string;
  size: number;
}

const ImportFields = z.object({
  /** Chỉ với Excel: trang tính, dòng tiêu đề (đánh số từ 1), cách ghép cột dạng JSON { truong: chỉ số cột từ 0 }. */
  trangTinh: z.string().optional(),
  dongTieuDe: z.coerce.number().int().min(1).max(10_000).optional(),
  banGhep: z.string().optional(),
  /** "true" = xóa công việc không còn trong tệp; mặc định giữ và đánh dấu. */
  xoaViecVang: z.enum(['true', 'false']).optional(),
});
const MappingInput = z.record(z.enum(SCHEDULE_FIELDS), z.number().int().min(0).max(200));

type Schedule = Awaited<ReturnType<typeof scheduleOr404>>;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const same = (a: string | null | undefined, b: string | null | undefined) => normalizeText(a ?? null) !== '' && normalizeText(a ?? null) === normalizeText(b ?? null);

@Controller()
export class ScheduleImportController {
  constructor(private readonly prisma: PrismaService) {}

  /** Tệp mẫu Excel để lập tiến độ rồi nhập vào phần mềm. */
  @Get('tep-mau-tien-do')
  async template(): Promise<StreamableFile> {
    const buffer = await writeScheduleXlsx('Mẫu nhập tiến độ thi công', [], false, [
      'Mỗi dòng một công việc. Cấp: 1 là việc gốc, 2 là việc con của việc cấp 1 ngay phía trên… Việc có việc con là việc tóm tắt, ngày lấy theo việc con.',
      'Ngày ghi dạng ngày/tháng/năm. Có ngày bắt đầu mà để trống ngày kết thúc là mốc.',
      'Việc trước: số thứ tự (hoặc mã WBS) của việc trước, kiểu liên kết FS, SS, FF, SF (mặc định FS) và độ trễ theo ngày làm việc, ví dụ 3FS+2; nhiều việc cách nhau bằng dấu chấm phẩy.',
      'Mã dòng BOQ, mã hạng mục: không bắt buộc; ghi đúng mã trong hợp đồng và trong cây hạng mục của dự án.',
    ]);
    return new StreamableFile(buffer, { type: XLSX, disposition: 'attachment; filename="mau-nhap-tien-do.xlsx"' });
  }

  /** Xem trước một tệp: số việc thêm, sửa, không còn trong tệp; lỗi chặn; cảnh báo; phần bị bỏ qua. KHÔNG ghi gì. */
  @Post('tien-do/:id/nhap-tep/doc-thu')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_SCHEDULE_IMPORT_BYTES } }))
  async preview(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedFileBlob | undefined, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const fields = parseInput(ImportFields, body ?? {});
    return (await this.analyse(scoped, schedule, file, fields)).view;
  }

  /** Ghi tệp vào bản tiến độ. Còn lỗi chặn thì từ chối và không ghi dòng nào. */
  @Post('tien-do/:id/nhap-tep/ghi')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_SCHEDULE_IMPORT_BYTES } }))
  async commit(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedFileBlob | undefined, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', schedule.projectId);
    assertScheduleEditable(schedule);
    const fields = parseInput(ImportFields, body ?? {});
    const analysis = await this.analyse(scoped, schedule, file, fields);
    const { plan, parsed, view, resolved } = analysis;
    if (plan.errors.length) throw new BadRequestException({ message: 'Tệp còn lỗi nên chưa nhập. Sửa tệp rồi thử lại; chưa có gì được ghi.', ...view });
    if (!plan.tasks.length) throw new BadRequestException('Không tìm thấy công việc nào trong tệp.');

    const blob = file!;
    const hash = sha256(blob.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), blob.buffer);
    const fileName = Buffer.from(blob.originalname, 'latin1').toString('utf8');
    const removeMissing = fields.xoaViecVang === 'true';
    const ids = plan.tasks.map((t) => t.existing?.id ?? randomUUID());
    const keys = plan.tasks.map((t) => t.existing?.taskKey ?? randomUUID());

    const importId = await scoped.$transaction(async (tx) => {
      // Phụ thuộc cũ giữa các việc có trong tệp được thay bằng phụ thuộc của tệp; phụ thuộc chạm tới việc vắng mặt thì giữ
      // (trừ khi tạo vòng lặp với phụ thuộc mới — đã báo ở bước xem trước).
      const inFile = plan.tasks.filter((t) => t.existing).map((t) => t.existing!.id);
      if (inFile.length) await tx.scheduleDependency.deleteMany({ where: { scheduleId: schedule.id, predecessorId: { in: inFile }, successorId: { in: inFile } } });
      if (analysis.dropLegacyLinks) await tx.scheduleDependency.deleteMany({ where: { scheduleId: schedule.id } });

      for (const t of plan.tasks) {
        const parentId = t.parentIndex === null ? null : ids[t.parentIndex];
        const wbsNodeId = resolved.wbsNode.get(t.index);
        const percent = t.source.percentComplete === null ? null : Math.round(t.source.percentComplete * 100);
        let mode = defaultProgressMode(t.kind);
        if (t.existing) {
          if (progressModeAllowed(t.kind, t.existing.progressMode)) mode = t.existing.progressMode;
          if (t.dropQuantities) await tx.scheduleTaskQuantity.deleteMany({ where: { taskId: t.existing.id } });
          // M12-10 (docs/58 mục A.3): nhập lại tệp đổi ngày kế hoạch của việc đã có → một dòng lịch sử chỉnh cho mỗi việc.
          if (t.kind !== 'TOM_TAT' && (t.existing.plannedStart.getTime() !== t.start.getTime() || t.existing.plannedEnd.getTime() !== t.end.getTime())) {
            await tx.scheduleTaskChange.create({
              data: {
                projectId: schedule.projectId, scheduleId: schedule.id, taskKey: t.existing.taskKey, taskName: t.source.name, kind: 'NHAP_TEP', startBefore: t.existing.plannedStart, endBefore: t.existing.plannedEnd,
                startAfter: t.start, endAfter: t.end, reason: `Nhập tệp "${fileName}"`, warnings: [], changedById: me.userId,
              },
            });
          }
          await tx.scheduleTask.update({
            where: { id: t.existing.id },
            data: {
              name: t.source.name, wbsCode: t.source.wbs, parentId, sortOrder: t.sortOrder, kind: t.kind, plannedStart: t.start, plannedEnd: t.end, progressMode: mode, missingFromFile: false,
              ...(t.source.critical === null ? {} : { critical: t.source.critical }), ...(t.source.uid === null ? {} : { externalUid: t.source.uid }), ...(wbsNodeId ? { wbsNodeId } : {}),
            },
          });
        } else {
          await tx.scheduleTask.create({
            data: {
              id: ids[t.index], taskKey: keys[t.index], projectId: schedule.projectId, scheduleId: schedule.id, name: t.source.name, wbsCode: t.source.wbs, parentId, sortOrder: t.sortOrder, kind: t.kind,
              plannedStart: t.start, plannedEnd: t.end, progressMode: mode, critical: t.source.critical ?? false, externalUid: t.source.uid, wbsNodeId: wbsNodeId ?? null, createdById: me.userId,
            },
          });
        }
        // % hoàn thành ghi trong tệp chỉ nhận cho việc lấy % bằng cách nhập tay (docs/48 mục 4.2); việc theo khối lượng lấy từ nhật ký.
        const currentPercent = t.existing ? (analysis.manualPercent.get(t.existing.id) ?? null) : null;
        if (percent !== null && mode === 'NHAP_TAY' && t.kind !== 'TOM_TAT' && percent !== currentPercent && !(percent === 0 && currentPercent === null)) {
          await tx.scheduleTaskManualProgress.create({ data: { projectId: schedule.projectId, taskId: ids[t.index], percentBp: percent, recordedDate: today(), note: `Từ tệp nhập "${fileName}"`, recordedById: me.userId } });
          await tx.scheduleTask.update({ where: { id: ids[t.index] }, data: { manualPercentBp: percent, manualPercentDate: today() } });
        }
      }

      const missingIds = plan.missing.map((m) => m.id);
      if (missingIds.length && removeMissing) await tx.scheduleTask.deleteMany({ where: { id: { in: missingIds } } });
      else if (missingIds.length) await tx.scheduleTask.updateMany({ where: { id: { in: missingIds } }, data: { missingFromFile: true } });

      for (const l of plan.links) {
        await tx.scheduleDependency.create({ data: { projectId: schedule.projectId, scheduleId: schedule.id, predecessorId: ids[l.predecessorIndex], successorId: ids[l.successorIndex], kind: l.kind, lagDays: l.lagDays } });
      }
      for (const q of resolved.quantities) {
        await tx.scheduleTaskQuantity.create({ data: { projectId: schedule.projectId, taskId: ids[q.index], boqLineKey: q.lineKey, plannedQuantity: formatQuantity(q.quantity) } });
      }
      await normalizeTree(tx, schedule.id);

      // Baseline 0 có trong tệp Microsoft Project: ghi thành baseline NHÁP khi bản tiến độ chưa có baseline nào (vẫn phải được duyệt).
      if (view.baseline0.seGhi) {
        await tx.scheduleBaseline.create({
          data: {
            projectId: schedule.projectId, scheduleId: schedule.id, seq: 0, name: `${baselineName(0)} (từ tệp Microsoft Project)`, capturedDate: today(), capturedById: me.userId,
            tasks: { create: plan.tasks.filter((t) => t.source.baseline).map((t) => ({ projectId: schedule.projectId, taskKey: keys[t.index], plannedStart: t.source.baseline!.start, plannedEnd: t.source.baseline!.end, quantities: [] })) },
          },
        });
      }

      const record = await tx.scheduleImport.create({
        data: {
          projectId: schedule.projectId, scheduleId: schedule.id, kind: parsed.kind, fileName, added: plan.counts.them, updated: plan.counts.sua, deleted: removeMissing ? missingIds.length : 0,
          keptMissing: removeMissing ? 0 : missingIds.length, warnings: [...view.canhBao, ...view.boQua], createdById: me.userId,
        },
      });
      const attachment = await tx.attachment.create({
        data: { projectId: schedule.projectId, entityType: 'ScheduleImport', entityId: record.id, fileName, mimeType: blob.mimetype || 'application/octet-stream', size: blob.size, sha256: hash, storageKey, uploadedById: me.userId },
      });
      await tx.scheduleImport.update({ where: { id: record.id }, data: { attachmentId: attachment.id } });
      await writeAudit(tx, {
        entityType: 'Schedule', entityId: schedule.id, action: 'NHAP_TEP', projectId: schedule.projectId, userId: me.userId,
        after: { tep: fileName, maBam: hash, loai: parsed.kind, them: plan.counts.them, sua: plan.counts.sua, vang: missingIds.length, xoaViecVang: removeMissing, baseline0: view.baseline0.seGhi },
      });
      return record.id;
    });

    return {
      lanNhapId: importId, daThem: plan.counts.them, daSua: plan.counts.sua, khongDoi: plan.counts.giuNguyen, daXoa: removeMissing ? plan.missing.length : 0, giuVaDanhDau: removeMissing ? 0 : plan.missing.length,
      daGhiBaseline0: view.baseline0.seGhi, canhBao: view.canhBao, boQua: view.boQua, tienDo: await scheduleView(this.prisma, scoped, schedule),
    };
  }

  @Get('tien-do/:id/lan-nhap')
  async imports(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    const rows = await scoped.scheduleImport.findMany({ where: { scheduleId: schedule.id }, orderBy: { createdAt: 'desc' } });
    const names = await userNames(this.prisma, rows.map((r) => r.createdById));
    return rows.map((r) => ({
      id: r.id, loai: r.kind, tep: r.fileName, tepId: r.attachmentId, soThem: r.added, soSua: r.updated, soXoa: r.deleted, soGiuVaDanhDau: r.keptMissing, canhBao: r.warnings,
      nguoiNhapId: r.createdById, nguoiNhap: r.createdById ? (names.get(r.createdById) ?? null) : null, nhapLuc: r.createdAt,
    }));
  }

  /** Xuất bản tiến độ ra Excel theo đúng bố cục của mẫu nhập (sửa rồi nhập lại được; cột "Khóa" để khớp lại đúng công việc). */
  @Get('tien-do/:id/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    const view = await scheduleView(this.prisma, scoped, schedule);
    const nodes = await scoped.wbsNode.findMany({ where: { projectId: schedule.projectId }, select: { id: true, code: true } });
    const nodeCode = new Map(nodes.map((n) => [n.id, n.code]));
    const stt = new Map(view.congViec.map((t, i) => [t.id, i + 1]));
    const rows: ScheduleExportRow[] = view.congViec.map((t, i) => ({
      stt: i + 1, wbs: t.maWbs ?? '', name: t.ten, level: t.cap, start: t.batDau, end: t.loai === 'MOC' ? null : t.ketThuc,
      predecessors: view.phuThuoc.filter((d) => d.viecSauId === t.id).sort((a, b) => stt.get(a.viecTruocId)! - stt.get(b.viecTruocId)!).map((d) => `${stt.get(d.viecTruocId)}${d.kieu}${d.doTre > 0 ? `+${d.doTre}` : d.doTre < 0 ? d.doTre : ''}`).join('; '),
      boq: t.khoiLuong.map((q) => q.maDong).filter(Boolean).join('; '), wbsNode: t.hangMucId ? (nodeCode.get(t.hangMucId) ?? '') : '', durationDays: t.thoiLuongNgay, critical: t.gang, key: t.taskKey,
    }));
    const buffer = await writeScheduleXlsx(`Tiến độ thi công: ${schedule.name}`, rows, true, ['Cột "Khóa (không sửa)" giúp phần mềm nhận lại đúng công việc khi nhập lại tệp này. Thêm việc mới thì để trống ô Khóa.']);
    return new StreamableFile(buffer, { type: XLSX, disposition: `attachment; filename="tien-do-${schedule.id.slice(0, 8)}.xlsx"` });
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async read(file: UploadedFileBlob | undefined, fields: z.infer<typeof ImportFields>): Promise<ImportedSchedule> {
    if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp tiến độ (trường "tep").');
    try {
      if (looksLikeMpp(file.buffer) || file.originalname.toLowerCase().endsWith('.mpp')) throw new ScheduleFileError(MPP_REFUSAL);
      if (looksLikeXml(file.buffer)) return parseMspXml(file.buffer);
      if (looksLikeXer(file.buffer) || file.originalname.toLowerCase().endsWith('.xer')) return parseXer(file.buffer);
      let mapping: ScheduleColumnMapping | undefined;
      if (fields.banGhep) {
        let raw: unknown;
        try {
          raw = JSON.parse(fields.banGhep);
        } catch {
          throw new BadRequestException('Cách ghép cột (banGhep) không phải JSON hợp lệ.');
        }
        mapping = parseInput(MappingInput, raw) as ScheduleColumnMapping;
      }
      return parseScheduleSheets(await readWorkbook(file.buffer), { sheetName: fields.trangTinh, headerRow: fields.dongTieuDe, mapping });
    } catch (error) {
      if (error instanceof ScheduleFileError || error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  /** Đọc tệp, lập kế hoạch nhập, dựng phần xem trước. Dùng chung cho `doc-thu` và `ghi`. */
  private async analyse(scoped: ScopedPrisma, schedule: Schedule, file: UploadedFileBlob | undefined, fields: z.infer<typeof ImportFields>) {
    const parsed = await this.read(file, fields);
    if (parsed.tasks.length > MAX_IMPORT_TASKS) throw new BadRequestException(`Tệp có ${parsed.tasks.length} công việc, vượt giới hạn ${MAX_IMPORT_TASKS} công việc của một bản tiến độ.`);
    const [rows, legacyLinks, baselineCount, nodes, boq, contract] = await Promise.all([
      scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, include: { quantities: { select: { boqLineKey: true } } } }),
      scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id }, select: { predecessorId: true, successorId: true } }),
      scoped.scheduleBaseline.count({ where: { scheduleId: schedule.id } }),
      scoped.wbsNode.findMany({ where: { projectId: schedule.projectId }, select: { id: true, code: true, name: true } }),
      schedule.contractId ? currentBoq(scoped, schedule.contractId) : Promise.resolve(new Map() as Awaited<ReturnType<typeof currentBoq>>),
      schedule.contractId ? scoped.contract.findUnique({ where: { id: schedule.contractId }, select: { id: true, signedDate: true, effectiveDate: true } }) : null,
    ]);
    const existing: ExistingTask[] = rows.map((r) => ({
      id: r.id, taskKey: r.taskKey, externalUid: r.externalUid, wbsCode: r.wbsCode, name: r.name, parentId: r.parentId, sortOrder: r.sortOrder, kind: r.kind, plannedStart: r.plannedStart, plannedEnd: r.plannedEnd,
      critical: r.critical, progressMode: r.progressMode, hasQuantities: r.quantities.length > 0, missingFromFile: r.missingFromFile,
    }));
    const plan: ImportPlan = planImport(parsed, existing, fields.xoaViecVang !== 'true');
    const warnings = [...plan.warnings];
    const rowOf = new Map(rows.map((r) => [r.id, r]));
    const where = (index: number) => (parsed.kind === 'EXCEL' ? `Dòng ${plan.tasks[index].source.row}` : `Công việc "${plan.tasks[index].source.name}"`);

    // Phụ thuộc cũ chạm tới việc vắng mặt: giữ, trừ khi ghép với phụ thuộc của tệp thì thành vòng lặp.
    let dropLegacyLinks = false;
    if (plan.missing.length && fields.xoaViecVang !== 'true' && !plan.errors.length) {
      const missingIds = new Set(plan.missing.map((m) => m.id));
      const nodeIndex = new Map<string, number>();
      plan.tasks.forEach((t) => t.existing && nodeIndex.set(t.existing.id, t.index));
      plan.missing.forEach((m, i) => nodeIndex.set(m.id, plan.tasks.length + i));
      const kept = legacyLinks.filter((l) => missingIds.has(l.predecessorId) || missingIds.has(l.successorId)).map((l) => ({ from: nodeIndex.get(l.predecessorId)!, to: nodeIndex.get(l.successorId)! })).filter((e) => e.from !== undefined && e.to !== undefined);
      if (cyclicNodes(plan.tasks.length + plan.missing.length, [...plan.links.map((l) => ({ from: l.predecessorIndex, to: l.successorIndex })), ...kept]).length) {
        dropLegacyLinks = true;
        warnings.push('Phụ thuộc cũ của các công việc không còn trong tệp tạo vòng lặp với phụ thuộc mới nên sẽ bị gỡ.');
      }
    }

    // Excel: cột mã hạng mục và mã dòng BOQ được GẮN khi ghi (mã phải khớp đúng một hạng mục, một dòng BOQ).
    const nodeByCode = new Map<string, typeof nodes>();
    for (const n of nodes) nodeByCode.set(normalizeText(n.code), [...(nodeByCode.get(normalizeText(n.code)) ?? []), n]);
    const lineByCode = new Map<string, string[]>();
    for (const [lineKey, line] of boq) if (line.ma) lineByCode.set(normalizeText(line.ma), [...(lineByCode.get(normalizeText(line.ma)) ?? []), lineKey]);
    const resolved = { wbsNode: new Map<number, string>(), quantities: [] as { index: number; lineKey: string; quantity: bigint }[] };
    const wanted: { index: number; lineKey: string }[] = [];
    for (const t of plan.tasks) {
      if (t.source.wbsNodeCode) {
        const hits = nodeByCode.get(normalizeText(t.source.wbsNodeCode)) ?? [];
        if (hits.length === 1) resolved.wbsNode.set(t.index, hits[0].id);
        else warnings.push(`${where(t.index)}: mã hạng mục "${t.source.wbsNodeCode}" ${hits.length ? 'trùng nhiều hạng mục' : 'không có trong dự án'} nên không gắn.`);
      }
      for (const code of t.source.boqCodes) {
        const hits = lineByCode.get(normalizeText(code)) ?? [];
        if (!schedule.contractId) warnings.push(`${where(t.index)}: bản tiến độ chưa gắn hợp đồng nên không gắn dòng BOQ "${code}".`);
        else if (hits.length !== 1) warnings.push(`${where(t.index)}: mã dòng BOQ "${code}" ${hits.length ? 'trùng nhiều dòng' : 'không có trong hợp đồng'} nên không gắn.`);
        else if (t.kind !== 'CONG_VIEC') warnings.push(`${where(t.index)}: ${t.kind === 'MOC' ? 'mốc' : 'việc tóm tắt'} không gắn dòng BOQ.`);
        else if (!(t.existing && !t.dropQuantities && rowOf.get(t.existing.id)!.quantities.some((q) => q.boqLineKey === hits[0])) && !wanted.some((w) => w.index === t.index && w.lineKey === hits[0])) wanted.push({ index: t.index, lineKey: hits[0] });
      }
    }
    // Khối lượng kế hoạch mặc định = khối lượng BOQ, chỉ khi dòng BOQ gắn đúng MỘT công việc (docs/48 mục 3.1).
    const attachedElsewhere = new Map<string, number>();
    for (const r of rows) if (!plan.missing.some((m) => m.id === r.id) || fields.xoaViecVang !== 'true') for (const q of r.quantities) attachedElsewhere.set(q.boqLineKey, (attachedElsewhere.get(q.boqLineKey) ?? 0) + 1);
    for (const w of wanted) {
      const users = (attachedElsewhere.get(w.lineKey) ?? 0) + wanted.filter((o) => o.lineKey === w.lineKey).length;
      const line = boq.get(w.lineKey)!;
      if (users > 1) warnings.push(`${where(w.index)}: dòng BOQ "${line.ma}" gắn nhiều công việc nên phần mềm không tự chia khối lượng; hãy gắn và ghi khối lượng kế hoạch bằng tay.`);
      else if (line.quantity <= 0n) warnings.push(`${where(w.index)}: dòng BOQ "${line.ma}" có khối lượng bằng 0 nên không gắn.`);
      else resolved.quantities.push({ index: w.index, lineKey: w.lineKey, quantity: line.quantity });
    }

    // Cảnh báo: ngày ngoài thời hạn hợp đồng (từ ngày hiệu lực đến ngày hiện hành của mốc hoàn thành — hàm của M11).
    if (contract) {
      const from = contract.effectiveDate ?? contract.signedDate;
      const completion = (await milestoneRows(scoped, { contractId: contract.id }, today())).filter((m) => m.loai === 'HOAN_THANH').map((m) => m.ngayHienHanh).sort((a, b) => b.getTime() - a.getTime())[0];
      const outside = plan.tasks.filter((t) => t.kind !== 'TOM_TAT' && t.source.start && (t.start < from || (completion && t.end > completion)));
      if (outside.length) warnings.push(`${outside.length} công việc có ngày nằm ngoài thời hạn hợp đồng (ví dụ "${outside[0].source.name}").`);
    }
    const noNode = plan.tasks.filter((t) => t.kind !== 'TOM_TAT' && !resolved.wbsNode.has(t.index) && !(t.existing && rowOf.get(t.existing.id)!.wbsNodeId)).length;
    if (noNode) warnings.push(`${noNode} công việc chưa gắn hạng mục của dự án.`);
    const ignoredPercent = plan.tasks.filter((t) => t.source.percentComplete && t.kind === 'CONG_VIEC' && (t.existing ? t.existing.progressMode : defaultProgressMode(t.kind)) !== 'NHAP_TAY').length;
    if (ignoredPercent) parsed.ignored.push(`% hoàn thành ghi trong tệp của ${ignoredPercent} công việc: bỏ qua, vì các việc này lấy % thực tế từ nhật ký thi công đã xác nhận.`);

    const seGhiBaseline0 = plan.hasBaseline0 && baselineCount === 0;
    if (plan.hasBaseline0 && baselineCount > 0) parsed.ignored.push('Baseline trong tệp: bỏ qua vì bản tiến độ đã có baseline (baseline đã có không bị ghi đè).');

    const view = {
      tep: file ? Buffer.from(file.originalname, 'latin1').toString('utf8') : '', loai: parsed.kind, ...(parsed.excel ?? {}),
      soViecTrongTep: plan.tasks.length, soThem: plan.counts.them, soSua: plan.counts.sua, soKhongDoi: plan.counts.giuNguyen,
      viecVang: plan.missing.map((m) => ({ id: m.id, ma: m.wbsCode, ten: m.name })), xoaViecVang: fields.xoaViecVang === 'true',
      loi: plan.errors, canhBao: [...new Set(warnings)], boQua: parsed.ignored,
      baseline0: { coTrongTep: plan.hasBaseline0, seGhi: seGhiBaseline0, soDong: plan.tasks.filter((t) => t.source.baseline).length },
      congViec: plan.tasks.map((t) => {
        const current = t.existing ? rowOf.get(t.existing.id)! : null;
        // Gợi ý (không tự gắn): hạng mục và dòng BOQ có mã hoặc tên trùng với công việc.
        const node = current?.wbsNodeId || resolved.wbsNode.has(t.index) || t.kind === 'TOM_TAT' ? null : (nodes.find((n) => same(n.code, t.source.wbs) || same(n.name, t.source.name)) ?? null);
        const line = t.kind !== 'CONG_VIEC' || current?.quantities.length || resolved.quantities.some((q) => q.index === t.index) ? null : ([...boq].find(([, l]) => same(l.ma, t.source.wbs) || same(l.noiDung, t.source.name)) ?? null);
        return {
          dong: t.source.row, maNgoai: t.source.uid, ma: t.source.wbs, ten: t.source.name, cap: t.source.level, loai: t.kind, batDau: t.start, ketThuc: t.end, gang: t.source.critical,
          hanhDong: t.action, congViecId: t.existing?.id ?? null, baseline: t.source.baseline ? { batDau: t.source.baseline.start, ketThuc: t.source.baseline.end } : null,
          viecTruoc: plan.links.filter((l) => l.successorIndex === t.index).map((l) => ({ dong: plan.tasks[l.predecessorIndex].source.row, ten: plan.tasks[l.predecessorIndex].source.name, kieu: l.kind, doTre: l.lagDays })),
          goiY: { hangMuc: node ? { id: node.id, ma: node.code, ten: node.name } : null, dongBoq: line ? { dongBoqKey: line[0], ma: line[1].ma, noiDung: line[1].noiDung } : null },
        };
      }),
    };
    return { parsed, plan, view, resolved, dropLegacyLinks, manualPercent: new Map(rows.map((r) => [r.id, r.manualPercentBp])) };
  }
}

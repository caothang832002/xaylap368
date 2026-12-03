// M21-1 (docs/54 mục 3.1, 4.5, 5): định mức hao phí nội bộ (giờ công, giờ máy theo loại máy trên một đơn vị)
// có ngày hiệu lực, phiên bản, duyệt và nhập Excel.
// - Hai phạm vi:
//   1) LOAI_CONG_VIEC (toàn công ty, projectId = null): sửa = NANG_SUAT_SUA toàn công ty; duyệt = NANG_SUAT_DUYET toàn công ty.
//   2) DONG_BOQ (ghi đè riêng một dòng BOQ của hợp đồng, có projectId): sửa = NANG_SUAT_SUA trên dự án; duyệt = NANG_SUAT_DUYET trên dự án.
// - Người lập hoặc người trình KHÔNG được tự duyệt (IAM-02).
// - Phiên bản DA_DUYET không sửa, không hủy; muốn thay đổi phải lập phiên bản mới có ngày hiệu lực và lý do.
// - Hao phí vật tư dùng định mức vật tư của M9 (MaterialNorm), không lưu trùng ở đây.
// - Đây là định mức quản trị nội bộ của 368, không phải định mức dự toán của nhà nước (đề xuất PL-51, CHUA-DOI-CHIEU).
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { normalizeText } from '../boq/readers/text.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { MAX_COST_ROWS, MAX_COST_UPLOAD_BYTES, readUploadedWorkbook, uploadedName, XLSX_MIME, type UploadedExcel } from '../cost/cost-queries.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { machineConfig } from '../machines/machines.controller.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cellDate } from '../schedule/schedule-import-files.js';
import {
  effectiveProductivityNormAt,
  findProductivityNormTable,
  formatNormRate,
  parseExcelNormCell,
  parseMachineUnitCell,
  parseNormRate,
  resolveEffectiveNorm,
} from './productivity-calc.js';
import { resolveContractVersionForBoq, workTypeOr404 } from './work-types.controller.js';

const OPEN_STATUSES = ['NHAP', 'CHO_DUYET'] as const;
const LOCKED_MESSAGE = 'Phiên bản định mức đã duyệt không sửa được; muốn thay đổi hãy lập phiên bản mới có hiệu lực từ ngày mới.';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(1000);
const zRate = z
  .union([z.string(), z.number()])
  .transform((value, ctx) => {
    const scaled = parseNormRate(typeof value === 'number' ? value.toFixed(6) : String(value));
    if (scaled === null) {
      ctx.addIssue({ code: 'custom', message: 'Hao phí phải là số không âm, tối đa 6 chữ số lẻ.' });
      return z.NEVER;
    }
    return scaled;
  });

const MachineLineInput = z
  .object({
    loaiMay: z.string().trim().min(1, 'Phải chọn loại máy.').max(100),
    donVi: z.enum(['GIO_MAY', 'CA']).default('GIO_MAY'),
    haoPhi: zRate,
    ghiChu: zText(500),
  })
  .strict();

const NormPayloadBase = z
  .object({
    tuNgay: zDate,
    haoPhiNhanCong: zRate,
    may: z.array(MachineLineInput).max(100).default([]),
    nguon: z.enum(['NHAP_TAY', 'BO_THAM_KHAO']).default('NHAP_TAY'),
    maBoThamKhao: zText(100),
    lyDo: zText(1000),
    ghiChu: zText(1000),
  })
  .strict();

const CreateWorkTypeNormInput = NormPayloadBase.extend({ loaiCongViecId: zUuid }).strict();
const CreateBoqNormInput = NormPayloadBase.extend({ dongBoqKey: zUuid }).strict();
const UpdateNormInput = NormPayloadBase;
const ReasonInput = z.object({ lyDo: zReason }).strict();

const INCLUDE_FULL = {
  workType: { select: { id: true, code: true, name: true, standardUnit: true } },
  machines: { orderBy: [{ sortOrder: 'asc' }, { machineType: 'asc' }] },
} satisfies Prisma.ProductivityNormInclude;

type NormWithMachines = Prisma.ProductivityNormGetPayload<{ include: typeof INCLUDE_FULL }>;
type NormTx = Prisma.TransactionClient;

const iso = (d: Date) => d.toISOString().slice(0, 10);

function assertDraft(norm: { status: string }): void {
  if (norm.status === 'DA_DUYET') throw new ConflictException(LOCKED_MESSAGE);
  if (norm.status !== 'NHAP') {
    throw new ConflictException(
      norm.status === 'CHO_DUYET'
        ? 'Phiên bản định mức đang chờ duyệt nên không sửa được; người duyệt trả lại thì mới sửa.'
        : 'Phiên bản định mức đã hủy.',
    );
  }
}

@Controller()
export class ProductivityNormsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Mẫu Excel

  @Get('tep-mau-dinh-muc-hao-phi')
  async template(@Query('phamVi') scope?: string): Promise<StreamableFile> {
    const isBoq = scope === 'DONG_BOQ';
    const buffer = await writeTableXlsx(
      'Định mức hao phí',
      isBoq
        ? 'Mẫu nhập định mức hao phí nội bộ theo dòng BOQ — một dòng BOQ có nhiều loại máy thì ghi nhiều dòng cùng Mã dòng BOQ; đơn vị máy: GIO_MAY (mặc định) hoặc CA'
        : 'Mẫu nhập định mức hao phí nội bộ theo loại công việc — một loại công việc có nhiều loại máy thì ghi nhiều dòng cùng Mã loại công việc; đơn vị máy: GIO_MAY (mặc định) hoặc CA',
      [
        { header: isBoq ? 'Mã dòng BOQ' : 'Mã loại công việc', key: 'code', width: 22 },
        { header: 'Giờ công/đv', key: 'labor', width: 16 },
        { header: 'Loại máy', key: 'machineType', width: 22 },
        { header: 'Giờ máy/đv', key: 'machineRate', width: 16 },
        { header: 'Đơn vị máy', key: 'machineUnit', width: 14 },
        { header: 'Ngày hiệu lực', key: 'effectiveFrom', width: 16 },
        { header: 'Ghi chú', key: 'note', width: 32 },
      ],
      [],
    );
    const filename = isBoq ? 'mau-dinh-muc-hao-phi-boq.xlsx' : 'mau-dinh-muc-hao-phi-loai-cong-viec.xlsx';
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: `attachment; filename="${filename}"` });
  }

  // ---------------------------------------------------------------- Định mức theo loại công việc (toàn công ty)

  @Get('dinh-muc-hao-phi')
  async listCompany(
    @Query('loaiCongViecId') workTypeId?: string,
    @Query('trangThai') status?: string,
    @Query('ngay') dateText?: string,
  ) {
    if (workTypeId && !zUuid.safeParse(workTypeId).success) throw new BadRequestException('Mã loại công việc không hợp lệ.');
    const at = dateText ? parseInput(zDate, dateText) : today();
    const rows = (await this.prisma.productivityNorm.findMany({
      where: {
        scope: 'LOAI_CONG_VIEC',
        projectId: null,
        ...(workTypeId ? { workTypeId } : {}),
        ...(status && ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'HUY'].includes(status) ? { status: status as 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY' } : {}),
      },
      include: INCLUDE_FULL,
      orderBy: [{ workTypeId: 'asc' }, { version: 'desc' }],
    })) as unknown as NormWithMachines[];

    const byWorkType = new Map<string, NormWithMachines[]>();
    for (const r of rows) {
      if (!r.workTypeId) continue;
      byWorkType.set(r.workTypeId, [...(byWorkType.get(r.workTypeId) ?? []), r]);
    }
    const effectiveIds = new Set<string>();
    for (const list of byWorkType.values()) {
      const eff = effectiveProductivityNormAt(list, at);
      if (eff) effectiveIds.add(eff.id);
    }
    const names = await userNames(
      this.prisma,
      rows.flatMap((r) => [r.createdById, r.submittedById, r.approvedById]),
    );
    return {
      ngay: iso(at),
      phienBan: rows.map((r) => this.view(r, names, effectiveIds.has(r.id))),
    };
  }

  @Post('dinh-muc-hao-phi')
  async createCompany(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NANG_SUAT_SUA', null);
    const input = parseInput(CreateWorkTypeNormInput, body);
    const wt = await workTypeOr404(this.prisma, input.loaiCongViecId);
    if (wt.isGroup) throw new BadRequestException('Không lập định mức cho nhóm phân loại; hãy chọn loại công việc cụ thể.');
    if (wt.status !== 'DANG_DUNG') throw new BadRequestException(`Loại công việc "${wt.name}" đã ngừng dùng.`);
    await this.validatePayload(input);

    const existing = await this.prisma.productivityNorm.findMany({
      where: { scope: 'LOAI_CONG_VIEC', workTypeId: wt.id },
      orderBy: { version: 'asc' },
    });
    if (existing.some((n) => (OPEN_STATUSES as readonly string[]).includes(n.status))) {
      throw new ConflictException('Loại công việc này đang có một phiên bản định mức nháp hoặc chờ duyệt; hãy hoàn tất hoặc hủy trước.');
    }
    const hasApproved = existing.some((n) => n.status === 'DA_DUYET');
    if (hasApproved && !input.lyDo) throw new BadRequestException('Phiên bản định mức điều chỉnh phải ghi lý do.');

    const nextVersion = (existing.at(-1)?.version ?? 0) + 1;
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.productivityNorm.create({
        data: {
          scope: 'LOAI_CONG_VIEC',
          projectId: null,
          contractId: null,
          boqLineKey: null,
          workTypeId: wt.id,
          version: nextVersion,
          effectiveFrom: input.tuNgay,
          laborHoursPerUnit: formatNormRate(input.haoPhiNhanCong),
          source: input.nguon,
          referenceSetCode: input.nguon === 'BO_THAM_KHAO' ? input.maBoThamKhao!.trim() : null,
          sourceNote: input.nguon === 'NHAP_TAY' ? 'Nhập tay' : null,
          reason: input.lyDo || null,
          note: input.ghiChu || null,
          createdById: me.userId,
          machines: {
            create: input.may.map((m, idx) => ({
              projectId: null,
              machineType: m.loaiMay,
              unit: m.donVi,
              ratePerUnit: formatNormRate(m.haoPhi),
              note: m.ghiChu || null,
              sortOrder: idx + 1,
            })),
          },
        },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: row.id, action: 'LAP', projectId: null, userId: me.userId, after: row });
      return row;
    });

    const names = await userNames(this.prisma, [created.createdById]);
    return this.view(created as unknown as NormWithMachines, names, false);
  }

  /** Nhập Excel định mức theo loại công việc toàn công ty. Mặc định đọc thử; `?ghi=1` để tạo các phiên bản NHAP khi không còn lỗi. */
  @Post('dinh-muc-hao-phi/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async importCompanyExcel(
    @CurrentUser() me: UserContext,
    @UploadedFile() file: UploadedExcel | undefined,
    @Query('ghi') commit?: string,
    @Query('ngayHieuLuc') defaultDateText?: string,
    @Query('lyDo') defaultReason?: string,
  ) {
    requirePermission(me, 'NANG_SUAT_SUA', null);
    const defaultDate = defaultDateText ? parseInput(zDate, defaultDateText) : today();
    const sheets = await readUploadedWorkbook(file);
    const found = findProductivityNormTable(sheets, 'LOAI_CONG_VIEC');
    if (!found) {
      throw new BadRequestException('Không tìm thấy bảng định mức hao phí: cần ít nhất hai cột "Mã loại công việc" và "Giờ công/đv".');
    }
    const workTypes = await this.prisma.workType.findMany();
    const byCode = new Map(workTypes.map((w) => [w.code.trim().toLowerCase(), w]));
    const allowedMachines = await this.allowedMachineMap();
    const existingAll = await this.prisma.productivityNorm.findMany({ where: { scope: 'LOAI_CONG_VIEC', projectId: null }, orderBy: { version: 'asc' } });
    const existingByWt = new Map<string, typeof existingAll>();
    for (const n of existingAll) {
      if (!n.workTypeId) continue;
      existingByWt.set(n.workTypeId, [...(existingByWt.get(n.workTypeId) ?? []), n]);
    }

    const { problems, groups, rowCount } = this.parseExcelGroups(found.rows.slice(0, MAX_COST_ROWS), allowedMachines, defaultDate);
    const ready: {
      workTypeId: string;
      nextVersion: number;
      effectiveFrom: Date;
      laborHours: bigint;
      machines: { machineType: string; unit: 'GIO_MAY' | 'CA'; rate: bigint; note: string | null }[];
      note: string | null;
      reason: string | null;
    }[] = [];

    for (const g of groups.values()) {
      const wt = byCode.get(g.codeKey);
      if (!wt) {
        problems.push(`Dòng ${g.firstRow}: không có loại công việc mã "${g.codeOriginal}".`);
        continue;
      }
      if (wt.isGroup) {
        problems.push(`Dòng ${g.firstRow}: mã "${g.codeOriginal}" là nhóm phân loại, không lập định mức.`);
        continue;
      }
      if (wt.status !== 'DANG_DUNG') {
        problems.push(`Dòng ${g.firstRow}: loại công việc "${g.codeOriginal}" đã ngừng dùng.`);
        continue;
      }
      const existing = existingByWt.get(wt.id) ?? [];
      if (existing.some((n) => (OPEN_STATUSES as readonly string[]).includes(n.status))) {
        problems.push(`Dòng ${g.firstRow}: loại công việc "${g.codeOriginal}" đang có phiên bản nháp hoặc chờ duyệt.`);
        continue;
      }
      const hasApproved = existing.some((n) => n.status === 'DA_DUYET');
      const reason = defaultReason?.trim() || null;
      if (hasApproved && !reason) {
        problems.push(`Dòng ${g.firstRow}: loại công việc "${g.codeOriginal}" đã có bản duyệt nên phải truyền lý do điều chỉnh (tham số lyDo).`);
        continue;
      }
      ready.push({
        workTypeId: wt.id,
        nextVersion: (existing.at(-1)?.version ?? 0) + 1,
        effectiveFrom: g.effectiveFrom,
        laborHours: g.laborHours,
        machines: g.machines,
        note: g.note,
        reason,
      });
    }

    const write = commit === '1' && problems.length === 0;
    const createdIds: string[] = [];
    if (write && file) {
      const sourceNote = `Tệp ${uploadedName(file)}`;
      await this.prisma.$transaction(async (tx) => {
        for (const item of ready) {
          const row = await tx.productivityNorm.create({
            data: {
              scope: 'LOAI_CONG_VIEC',
              projectId: null,
              contractId: null,
              boqLineKey: null,
              workTypeId: item.workTypeId,
              version: item.nextVersion,
              effectiveFrom: item.effectiveFrom,
              laborHoursPerUnit: formatNormRate(item.laborHours),
              source: 'NHAP_TAY',
              sourceNote,
              reason: item.reason,
              note: item.note,
              createdById: me.userId,
              machines: {
                create: item.machines.map((m, idx) => ({
                  projectId: null,
                  machineType: m.machineType,
                  unit: m.unit,
                  ratePerUnit: formatNormRate(m.rate),
                  note: m.note,
                  sortOrder: idx + 1,
                })),
              },
            },
          });
          createdIds.push(row.id);
          await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: row.id, action: 'NHAP_EXCEL', projectId: null, userId: me.userId, after: row });
        }
      });
    }
    return {
      trangTinh: found.sheetName,
      soDongDoc: rowCount,
      soDinhMuc: ready.length,
      loi: problems,
      daGhi: write,
      daTaoIds: createdIds,
    };
  }

  // ---------------------------------------------------------------- Định mức ghi đè theo dòng BOQ của hợp đồng

  @Get('hop-dong/:contractId/dinh-muc-hao-phi')
  async listByContract(
    @CurrentUser() me: UserContext,
    @Param('contractId') contractId: string,
    @Query('dongBoqKey') boqLineKey?: string,
    @Query('trangThai') status?: string,
    @Query('ngay') dateText?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    if (boqLineKey && !zUuid.safeParse(boqLineKey).success) throw new BadRequestException('Mã dòng BOQ không hợp lệ.');
    const at = dateText ? parseInput(zDate, dateText) : today();

    const rows = (await scoped.productivityNorm.findMany({
      where: {
        scope: 'DONG_BOQ',
        contractId: contract.id,
        ...(boqLineKey ? { boqLineKey } : {}),
        ...(status && ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'HUY'].includes(status) ? { status: status as 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY' } : {}),
      },
      include: INCLUDE_FULL,
      orderBy: [{ boqLineKey: 'asc' }, { version: 'desc' }],
    })) as unknown as NormWithMachines[];

    const byKey = new Map<string, NormWithMachines[]>();
    for (const r of rows) {
      if (!r.boqLineKey) continue;
      byKey.set(r.boqLineKey, [...(byKey.get(r.boqLineKey) ?? []), r]);
    }
    const effectiveIds = new Set<string>();
    for (const list of byKey.values()) {
      const eff = effectiveProductivityNormAt(list, at);
      if (eff) effectiveIds.add(eff.id);
    }
    const names = await userNames(
      this.prisma,
      rows.flatMap((r) => [r.createdById, r.submittedById, r.approvedById]),
    );
    return {
      hopDongId: contract.id,
      ngay: iso(at),
      phienBan: rows.map((r) => this.view(r, names, effectiveIds.has(r.id))),
    };
  }

  /**
   * Định mức hao phí hiệu lực cho từng dòng BOQ của hợp đồng tại ngày `ngay`:
   * ưu tiên định mức riêng dòng BOQ (DONG_BOQ), không có thì lấy định mức theo loại công việc đã gắn (LOAI_CONG_VIEC).
   */
  @Get('hop-dong/:contractId/dinh-muc-hao-phi/hieu-luc')
  async resolveByContract(
    @CurrentUser() me: UserContext,
    @Param('contractId') contractId: string,
    @Query('ngay') dateText?: string,
    @Query('phienBanId') versionId?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    const at = dateText ? parseInput(zDate, dateText) : today();
    const version = await resolveContractVersionForBoq(scoped, contract.id, versionId, at);
    const lines = version
      ? await scoped.boqLine.findMany({
          where: { versionId: version.id },
          select: { lineKey: true, code: true, description: true, unit: true },
          orderBy: { sortOrder: 'asc' },
        })
      : [];
    const links = await scoped.boqLineWorkType.findMany({
      where: { contractId: contract.id },
      include: { workType: { select: { id: true, code: true, name: true, standardUnit: true } } },
    });
    const linkByKey = new Map(links.map((l) => [l.boqLineKey, l]));
    const boqNorms = (await scoped.productivityNorm.findMany({
      where: { scope: 'DONG_BOQ', contractId: contract.id, status: 'DA_DUYET' },
      include: INCLUDE_FULL,
    })) as unknown as NormWithMachines[];
    const workTypeIds = [...new Set(links.map((l) => l.workTypeId))];
    const wtNorms = workTypeIds.length
      ? ((await this.prisma.productivityNorm.findMany({
          where: { scope: 'LOAI_CONG_VIEC', projectId: null, workTypeId: { in: workTypeIds }, status: 'DA_DUYET' },
          include: INCLUDE_FULL,
        })) as unknown as NormWithMachines[])
      : [];

    const boqNormsByKey = new Map<string, NormWithMachines[]>();
    for (const n of boqNorms) if (n.boqLineKey) boqNormsByKey.set(n.boqLineKey, [...(boqNormsByKey.get(n.boqLineKey) ?? []), n]);
    const wtNormsById = new Map<string, NormWithMachines[]>();
    for (const n of wtNorms) if (n.workTypeId) wtNormsById.set(n.workTypeId, [...(wtNormsById.get(n.workTypeId) ?? []), n]);

    const names = await userNames(
      this.prisma,
      [...boqNorms, ...wtNorms].flatMap((r) => [r.createdById, r.submittedById, r.approvedById]),
    );

    return {
      hopDongId: contract.id,
      phienBanHopDongId: version?.id ?? null,
      ngay: iso(at),
      dong: lines.map((line) => {
        const link = linkByKey.get(line.lineKey) ?? null;
        const resolved = resolveEffectiveNorm(boqNormsByKey.get(line.lineKey) ?? [], link ? (wtNormsById.get(link.workTypeId) ?? []) : [], at);
        return {
          dongBoqKey: line.lineKey,
          maDong: line.code,
          noiDung: line.description,
          donViDong: line.unit,
          loaiCongViecId: link?.workTypeId ?? null,
          maLoaiCongViec: link?.workType.code ?? null,
          tenLoaiCongViec: link?.workType.name ?? null,
          donViChuan: link?.workType.standardUnit ?? null,
          heSoQuyDoi: link ? link.conversionFactor.toFixed(6) : '1.000000',
          nguonApDung: resolved.source,
          dinhMuc: resolved.norm ? this.view(resolved.norm, names, true) : null,
        };
      }),
    };
  }

  @Post('hop-dong/:contractId/dinh-muc-hao-phi')
  async createForBoq(@CurrentUser() me: UserContext, @Param('contractId') contractId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'NANG_SUAT_SUA', contract.projectId);
    const input = parseInput(CreateBoqNormInput, body);
    await this.validatePayload(input);

    const boqExists = await scoped.boqLine.findFirst({
      where: { contractId: contract.id, lineKey: input.dongBoqKey, version: { status: { not: 'HUY' } } },
      select: { lineKey: true },
    });
    if (!boqExists) throw new BadRequestException('Dòng BOQ không thuộc hợp đồng này.');

    const existing = await scoped.productivityNorm.findMany({
      where: { scope: 'DONG_BOQ', contractId: contract.id, boqLineKey: input.dongBoqKey },
      orderBy: { version: 'asc' },
    });
    if (existing.some((n) => (OPEN_STATUSES as readonly string[]).includes(n.status))) {
      throw new ConflictException('Dòng BOQ này đang có một phiên bản định mức nháp hoặc chờ duyệt; hãy hoàn tất hoặc hủy trước.');
    }
    const hasApproved = existing.some((n) => n.status === 'DA_DUYET');
    if (hasApproved && !input.lyDo) throw new BadRequestException('Phiên bản định mức điều chỉnh phải ghi lý do.');

    const link = await scoped.boqLineWorkType.findUnique({ where: { contractId_boqLineKey: { contractId: contract.id, boqLineKey: input.dongBoqKey } } });
    const nextVersion = (existing.at(-1)?.version ?? 0) + 1;

    const created = await scoped.$transaction(async (tx) => {
      const row = await tx.productivityNorm.create({
        data: {
          scope: 'DONG_BOQ',
          projectId: contract.projectId,
          contractId: contract.id,
          boqLineKey: input.dongBoqKey,
          workTypeId: link?.workTypeId ?? null,
          version: nextVersion,
          effectiveFrom: input.tuNgay,
          laborHoursPerUnit: formatNormRate(input.haoPhiNhanCong),
          source: input.nguon,
          referenceSetCode: input.nguon === 'BO_THAM_KHAO' ? input.maBoThamKhao!.trim() : null,
          sourceNote: input.nguon === 'NHAP_TAY' ? 'Nhập tay' : null,
          reason: input.lyDo || null,
          note: input.ghiChu || null,
          createdById: me.userId,
          machines: {
            create: input.may.map((m, idx) => ({
              projectId: contract.projectId,
              machineType: m.loaiMay,
              unit: m.donVi,
              ratePerUnit: formatNormRate(m.haoPhi),
              note: m.ghiChu || null,
              sortOrder: idx + 1,
            })),
          },
        },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: row.id, action: 'LAP', projectId: contract.projectId, userId: me.userId, after: row });
      return row;
    });

    const names = await userNames(this.prisma, [created.createdById]);
    return this.view(created as unknown as NormWithMachines, names, false);
  }

  /** Nhập Excel định mức ghi đè theo dòng BOQ của hợp đồng. Mặc định đọc thử; `?ghi=1` để tạo các phiên bản NHAP khi không còn lỗi. */
  @Post('hop-dong/:contractId/dinh-muc-hao-phi/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async importBoqExcel(
    @CurrentUser() me: UserContext,
    @Param('contractId') contractId: string,
    @UploadedFile() file: UploadedExcel | undefined,
    @Query('ghi') commit?: string,
    @Query('ngayHieuLuc') defaultDateText?: string,
    @Query('lyDo') defaultReason?: string,
    @Query('phienBanId') versionId?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, contractId);
    requirePermission(me, 'NANG_SUAT_SUA', contract.projectId);
    const defaultDate = defaultDateText ? parseInput(zDate, defaultDateText) : today();
    const sheets = await readUploadedWorkbook(file);
    const found = findProductivityNormTable(sheets, 'DONG_BOQ');
    if (!found) {
      throw new BadRequestException('Không tìm thấy bảng định mức hao phí: cần ít nhất hai cột "Mã dòng BOQ" (hoặc "Mã hiệu") và "Giờ công/đv".');
    }

    const version = await resolveContractVersionForBoq(scoped, contract.id, versionId, defaultDate);
    if (!version) throw new BadRequestException('Hợp đồng chưa có phiên bản BOQ nào.');
    const boqLines = await scoped.boqLine.findMany({ where: { versionId: version.id }, select: { lineKey: true, code: true } });
    const byCode = new Map<string, string[]>();
    for (const l of boqLines) {
      if (!l.code) continue;
      const k = l.code.trim().toLowerCase();
      byCode.set(k, [...(byCode.get(k) ?? []), l.lineKey]);
    }
    const links = await scoped.boqLineWorkType.findMany({ where: { contractId: contract.id } });
    const linkByKey = new Map(links.map((l) => [l.boqLineKey, l.workTypeId]));
    const allowedMachines = await this.allowedMachineMap();
    const existingAll = await scoped.productivityNorm.findMany({ where: { scope: 'DONG_BOQ', contractId: contract.id }, orderBy: { version: 'asc' } });
    const existingByKey = new Map<string, typeof existingAll>();
    for (const n of existingAll) {
      if (!n.boqLineKey) continue;
      existingByKey.set(n.boqLineKey, [...(existingByKey.get(n.boqLineKey) ?? []), n]);
    }

    const { problems, groups, rowCount } = this.parseExcelGroups(found.rows.slice(0, MAX_COST_ROWS), allowedMachines, defaultDate);
    const ready: {
      boqLineKey: string;
      workTypeId: string | null;
      nextVersion: number;
      effectiveFrom: Date;
      laborHours: bigint;
      machines: { machineType: string; unit: 'GIO_MAY' | 'CA'; rate: bigint; note: string | null }[];
      note: string | null;
      reason: string | null;
    }[] = [];

    for (const g of groups.values()) {
      const lineKeys = byCode.get(g.codeKey);
      if (!lineKeys) {
        problems.push(`Dòng ${g.firstRow}: không có dòng BOQ mã "${g.codeOriginal}" trong phiên bản hợp đồng này.`);
        continue;
      }
      for (const lineKey of lineKeys) {
        const existing = existingByKey.get(lineKey) ?? [];
        if (existing.some((n) => (OPEN_STATUSES as readonly string[]).includes(n.status))) {
          problems.push(`Dòng ${g.firstRow}: dòng BOQ "${g.codeOriginal}" đang có phiên bản định mức nháp hoặc chờ duyệt.`);
          continue;
        }
        const hasApproved = existing.some((n) => n.status === 'DA_DUYET');
        const reason = defaultReason?.trim() || null;
        if (hasApproved && !reason) {
          problems.push(`Dòng ${g.firstRow}: dòng BOQ "${g.codeOriginal}" đã có bản duyệt nên phải truyền lý do điều chỉnh (tham số lyDo).`);
          continue;
        }
        ready.push({
          boqLineKey: lineKey,
          workTypeId: linkByKey.get(lineKey) ?? null,
          nextVersion: (existing.at(-1)?.version ?? 0) + 1,
          effectiveFrom: g.effectiveFrom,
          laborHours: g.laborHours,
          machines: g.machines,
          note: g.note,
          reason,
        });
      }
    }

    const write = commit === '1' && problems.length === 0;
    const createdIds: string[] = [];
    if (write && file) {
      const sourceNote = `Tệp ${uploadedName(file)}`;
      await scoped.$transaction(async (tx) => {
        for (const item of ready) {
          const row = await tx.productivityNorm.create({
            data: {
              scope: 'DONG_BOQ',
              projectId: contract.projectId,
              contractId: contract.id,
              boqLineKey: item.boqLineKey,
              workTypeId: item.workTypeId,
              version: item.nextVersion,
              effectiveFrom: item.effectiveFrom,
              laborHoursPerUnit: formatNormRate(item.laborHours),
              source: 'NHAP_TAY',
              sourceNote,
              reason: item.reason,
              note: item.note,
              createdById: me.userId,
              machines: {
                create: item.machines.map((m, idx) => ({
                  projectId: contract.projectId,
                  machineType: m.machineType,
                  unit: m.unit,
                  ratePerUnit: formatNormRate(m.rate),
                  note: m.note,
                  sortOrder: idx + 1,
                })),
              },
            },
          });
          createdIds.push(row.id);
          await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: row.id, action: 'NHAP_EXCEL', projectId: contract.projectId, userId: me.userId, after: row });
        }
      });
    }
    return {
      hopDongId: contract.id,
      trangTinh: found.sheetName,
      soDongDoc: rowCount,
      soDinhMuc: ready.length,
      loi: problems,
      daGhi: write,
      daTaoIds: createdIds,
    };
  }

  // ---------------------------------------------------------------- Chi tiết, sửa nháp, trình, duyệt, trả lại, hủy

  @Get('dinh-muc-hao-phi/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const norm = await this.loadVisibleNorm(me, id);
    const names = await userNames(this.prisma, [norm.createdById, norm.submittedById, norm.approvedById]);
    return this.view(norm, names, false);
  }

  @Put('dinh-muc-hao-phi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.loadVisibleNorm(me, id);
    requirePermission(me, 'NANG_SUAT_SUA', before.projectId);
    assertDraft(before);
    const input = parseInput(UpdateNormInput, body);
    await this.validatePayload(input);

    const hasApproved = await this.hasApprovedSibling(before);
    if (hasApproved && !input.lyDo) throw new BadRequestException('Phiên bản định mức điều chỉnh phải ghi lý do.');

    const after = await this.runTx(me, before.projectId, async (tx) => {
      await tx.productivityNormMachine.deleteMany({ where: { normId: id } });
      const row = await tx.productivityNorm.update({
        where: { id },
        data: {
          effectiveFrom: input.tuNgay,
          laborHoursPerUnit: formatNormRate(input.haoPhiNhanCong),
          source: input.nguon,
          referenceSetCode: input.nguon === 'BO_THAM_KHAO' ? input.maBoThamKhao!.trim() : null,
          reason: input.lyDo || null,
          note: input.ghiChu || null,
          machines: {
            create: input.may.map((m, idx) => ({
              projectId: before.projectId,
              machineType: m.loaiMay,
              unit: m.donVi,
              ratePerUnit: formatNormRate(m.haoPhi),
              note: m.ghiChu || null,
              sortOrder: idx + 1,
            })),
          },
        },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    const names = await userNames(this.prisma, [after.createdById, after.submittedById, after.approvedById]);
    return this.view(after, names, false);
  }

  @Post('dinh-muc-hao-phi/:id/trinh-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const before = await this.loadVisibleNorm(me, id);
    requirePermission(me, 'NANG_SUAT_SUA', before.projectId);
    assertDraft(before);
    const after = await this.runTx(me, before.projectId, async (tx) => {
      const row = await tx.productivityNorm.update({
        where: { id },
        data: { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date(), returnReason: null },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: id, action: 'TRINH_DUYET', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    const names = await userNames(this.prisma, [after.createdById, after.submittedById, after.approvedById]);
    return this.view(after, names, false);
  }

  /** Duyệt định mức hao phí nội bộ (NANG_SUAT_DUYET). Người lập hoặc người trình không được tự duyệt (IAM-02). */
  @Post('dinh-muc-hao-phi/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const before = await this.loadVisibleNorm(me, id);
    requirePermission(me, 'NANG_SUAT_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ duyệt được phiên bản định mức đang chờ duyệt.');
    if (before.createdById === me.userId || before.submittedById === me.userId) {
      throw new ForbiddenException('Người lập hoặc người trình định mức không được tự duyệt (IAM-02).');
    }
    const after = await this.runTx(me, before.projectId, async (tx) => {
      const row = await tx.productivityNorm.update({
        where: { id },
        data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    const names = await userNames(this.prisma, [after.createdById, after.submittedById, after.approvedById]);
    return this.view(after, names, false);
  }

  @Post('dinh-muc-hao-phi/:id/tra-lai')
  async returnDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.loadVisibleNorm(me, id);
    requirePermission(me, 'NANG_SUAT_DUYET', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được phiên bản định mức đang chờ duyệt.');
    const { lyDo } = parseInput(ReasonInput, body);
    const after = await this.runTx(me, before.projectId, async (tx) => {
      const row = await tx.productivityNorm.update({
        where: { id },
        data: { status: 'NHAP', returnReason: lyDo },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: id, action: 'TRA_LAI', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    const names = await userNames(this.prisma, [after.createdById, after.submittedById, after.approvedById]);
    return this.view(after, names, false);
  }

  @Post('dinh-muc-hao-phi/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.loadVisibleNorm(me, id);
    requirePermission(me, 'NANG_SUAT_SUA', before.projectId);
    if (before.status === 'DA_DUYET') throw new ConflictException('Phiên bản định mức đã duyệt không hủy được.');
    if (before.status === 'HUY') throw new ConflictException('Phiên bản định mức đã hủy trước đó.');
    const { lyDo } = parseInput(ReasonInput, body);
    const after = await this.runTx(me, before.projectId, async (tx) => {
      const row = await tx.productivityNorm.update({
        where: { id },
        data: { status: 'HUY', cancelReason: lyDo },
        include: INCLUDE_FULL,
      });
      await writeAudit(tx, { entityType: 'ProductivityNorm', entityId: id, action: 'HUY', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    const names = await userNames(this.prisma, [after.createdById, after.submittedById, after.approvedById]);
    return this.view(after, names, false);
  }

  // ---------------------------------------------------------------- Hàm nội bộ

  private runTx<T>(me: UserContext, projectId: string | null, fn: (tx: NormTx) => Promise<T>): Promise<T> {
    return projectId ? this.prisma.forUser(me).$transaction((tx) => fn(tx as unknown as NormTx)) : this.prisma.$transaction((tx) => fn(tx));
  }

  /** Đọc một bản định mức: bản DONG_BOQ bắt buộc đi qua lớp lọc phạm vi dự án, bản LOAI_CONG_VIEC toàn công ty đọc trực tiếp. */
  private async loadVisibleNorm(me: UserContext, id: string): Promise<NormWithMachines> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy phiên bản định mức hao phí.');
    const meta = await this.prisma.productivityNorm.findUnique({ where: { id }, select: { id: true, scope: true, projectId: true } });
    if (!meta) throw new NotFoundException('Không tìm thấy phiên bản định mức hao phí.');
    if (meta.scope === 'DONG_BOQ') {
      const row = await this.prisma.forUser(me).productivityNorm.findUnique({ where: { id }, include: INCLUDE_FULL });
      if (!row) throw new NotFoundException('Không tìm thấy phiên bản định mức hao phí.');
      return row as unknown as NormWithMachines;
    }
    const row = await this.prisma.productivityNorm.findUnique({ where: { id }, include: INCLUDE_FULL });
    if (!row) throw new NotFoundException('Không tìm thấy phiên bản định mức hao phí.');
    return row as unknown as NormWithMachines;
  }

  private async hasApprovedSibling(norm: { scope: string; workTypeId: string | null; contractId: string | null; boqLineKey: string | null }): Promise<boolean> {
    if (norm.scope === 'LOAI_CONG_VIEC') {
      return (await this.prisma.productivityNorm.count({ where: { scope: 'LOAI_CONG_VIEC', workTypeId: norm.workTypeId, status: 'DA_DUYET' } })) > 0;
    }
    return (
      (await this.prisma.productivityNorm.count({
        where: { scope: 'DONG_BOQ', contractId: norm.contractId, boqLineKey: norm.boqLineKey, status: 'DA_DUYET' },
      })) > 0
    );
  }

  private async allowedMachineMap(): Promise<Map<string, string>> {
    const config = await machineConfig(this.prisma);
    return new Map(config.danhMucLoaiMay.map((m) => [normalizeText(m), m]));
  }

  private async validatePayload(input: z.infer<typeof NormPayloadBase>): Promise<void> {
    const problems: string[] = [];
    if (input.nguon === 'BO_THAM_KHAO' && !input.maBoThamKhao?.trim()) {
      problems.push('Nguồn từ bộ số liệu tham khảo phải ghi mã bộ số liệu (maBoThamKhao).');
    } else if (input.nguon === 'BO_THAM_KHAO') {
      // M21-6 (docs/54 mục 3.1, 4.5): chỉ lấy từ bộ số liệu tham khảo ĐÃ DUYỆT (bộ ngừng dùng, nháp, chờ duyệt không dùng được).
      const set = await this.prisma.productivityReferenceSet.findUnique({ where: { code: input.maBoThamKhao!.trim() }, select: { status: true } });
      if (!set) problems.push(`Không tìm thấy bộ số liệu tham khảo mã "${input.maBoThamKhao!.trim()}".`);
      else if (set.status !== 'DA_DUYET') problems.push(`Bộ số liệu tham khảo "${input.maBoThamKhao!.trim()}" chưa được duyệt hoặc đã ngừng dùng.`);
    }
    const allowedMachines = await this.allowedMachineMap();
    const seen = new Set<string>();
    input.may.forEach((m, idx) => {
      const key = normalizeText(m.loaiMay);
      const canonical = allowedMachines.get(key);
      if (!canonical) problems.push(`Dòng máy ${idx + 1}: loại máy "${m.loaiMay}" chưa có trong danh mục loại máy (cấu hình máy thi công).`);
      else m.loaiMay = canonical;
      if (seen.has(key)) problems.push(`Dòng máy ${idx + 1}: loại máy "${m.loaiMay}" bị ghi lặp.`);
      seen.add(key);
    });
    if (problems.length) throw new BadRequestException({ message: 'Định mức hao phí chưa hợp lệ.', chiTiet: problems });
  }

  private parseExcelGroups(
    rows: ReturnType<typeof findProductivityNormTable> extends infer R ? (R extends { rows: infer X } ? X : never) : never,
    allowedMachines: Map<string, string>,
    defaultDate: Date,
  ) {
    const problems: string[] = [];
    type Group = {
      codeKey: string;
      codeOriginal: string;
      firstRow: number;
      laborHours: bigint;
      effectiveFrom: Date;
      note: string | null;
      machines: { machineType: string; unit: 'GIO_MAY' | 'CA'; rate: bigint; note: string | null }[];
      seenMachines: Set<string>;
    };
    const groups = new Map<string, Group>();
    let rowCount = 0;

    for (const row of rows) {
      rowCount += 1;
      const at = `Dòng ${row.rowNumber}`;
      if (!row.targetCode) {
        problems.push(`${at}: chưa ghi mã đối tượng.`);
        continue;
      }
      const codeKey = row.targetCode.trim().toLowerCase();
      const existing = groups.get(codeKey);

      let laborHours: bigint | null = null;
      if (row.laborHoursText !== '') {
        laborHours = parseExcelNormCell(row.rawLaborHours);
        if (laborHours === null) problems.push(`${at}: giờ công/đv "${row.laborHoursText}" không hợp lệ (số không âm, tối đa 6 chữ số lẻ).`);
      } else if (!existing) {
        problems.push(`${at}: chưa ghi giờ công/đv.`);
      }

      let effectiveFrom: Date | null = null;
      if (row.effectiveFromRaw !== null && row.effectiveFromRaw !== '') {
        const parsedDate = cellDate(row.effectiveFromRaw);
        if (!parsedDate || parsedDate === 'INVALID') problems.push(`${at}: ngày hiệu lực không đúng dạng.`);
        else effectiveFrom = parsedDate;
      }

      let machineEntry: { machineType: string; unit: 'GIO_MAY' | 'CA'; rate: bigint; note: string | null } | null = null;
      if (row.machineType !== '' || row.machineRateText !== '') {
        if (!row.machineType) {
          problems.push(`${at}: có giờ máy/đv nhưng chưa ghi loại máy.`);
        } else {
          const canonical = allowedMachines.get(normalizeText(row.machineType));
          if (!canonical) problems.push(`${at}: loại máy "${row.machineType}" chưa có trong danh mục loại máy.`);
          const rate = parseExcelNormCell(row.rawMachineRate);
          if (rate === null) problems.push(`${at}: giờ máy/đv "${row.machineRateText}" không hợp lệ (số không âm, tối đa 6 chữ số lẻ).`);
          const unit = parseMachineUnitCell(row.machineUnitText);
          if (unit === null) problems.push(`${at}: đơn vị máy "${row.machineUnitText}" chỉ nhận GIO_MAY (hoặc Giờ máy) hay CA.`);
          if (canonical && rate !== null && unit !== null) {
            machineEntry = { machineType: canonical, unit, rate, note: row.note || null };
          }
        }
      }

      if (!existing) {
        if (laborHours === null) continue;
        const g: Group = {
          codeKey,
          codeOriginal: row.targetCode,
          firstRow: row.rowNumber,
          laborHours,
          effectiveFrom: effectiveFrom ?? defaultDate,
          note: row.note || null,
          machines: [],
          seenMachines: new Set(),
        };
        if (machineEntry) {
          g.machines.push(machineEntry);
          g.seenMachines.add(normalizeText(machineEntry.machineType));
        }
        groups.set(codeKey, g);
      } else {
        if (laborHours !== null && laborHours !== existing.laborHours) {
          problems.push(`${at}: mã "${row.targetCode}" ghi hai mức giờ công/đv khác nhau.`);
        }
        if (effectiveFrom && effectiveFrom.getTime() !== existing.effectiveFrom.getTime()) {
          problems.push(`${at}: mã "${row.targetCode}" ghi hai ngày hiệu lực khác nhau.`);
        }
        if (machineEntry) {
          const mk = normalizeText(machineEntry.machineType);
          if (existing.seenMachines.has(mk)) {
            problems.push(`${at}: mã "${row.targetCode}" ghi lặp loại máy "${machineEntry.machineType}".`);
          } else {
            existing.machines.push(machineEntry);
            existing.seenMachines.add(mk);
          }
        }
      }
    }

    if (!rowCount) problems.push('Bảng định mức hao phí không có dòng dữ liệu nào.');
    return { problems, groups, rowCount };
  }

  private view(r: NormWithMachines, names: Map<string, string>, isEffective: boolean) {
    return {
      id: r.id,
      phamVi: r.scope,
      duAnId: r.projectId,
      hopDongId: r.contractId,
      dongBoqKey: r.boqLineKey,
      loaiCongViecId: r.workTypeId,
      maLoaiCongViec: r.workType?.code ?? null,
      tenLoaiCongViec: r.workType?.name ?? null,
      donViChuan: r.workType?.standardUnit ?? null,
      phienBan: r.version,
      trangThai: r.status,
      dangHieuLuc: isEffective,
      tuNgay: iso(r.effectiveFrom),
      haoPhiNhanCong: r.laborHoursPerUnit.toFixed(6),
      may: r.machines.map((m) => ({
        id: m.id,
        loaiMay: m.machineType,
        donVi: m.unit,
        haoPhi: m.ratePerUnit.toFixed(6),
        ghiChu: m.note,
      })),
      nguon: r.source,
      maBoThamKhao: r.referenceSetCode,
      ghiChuNguon: r.sourceNote,
      lyDo: r.reason,
      ghiChu: r.note,
      nguoiLapId: r.createdById,
      tenNguoiLap: r.createdById ? (names.get(r.createdById) ?? null) : null,
      nguoiTrinhId: r.submittedById,
      tenNguoiTrinh: r.submittedById ? (names.get(r.submittedById) ?? null) : null,
      trinhLuc: r.submittedAt,
      nguoiDuyetId: r.approvedById,
      tenNguoiDuyet: r.approvedById ? (names.get(r.approvedById) ?? null) : null,
      duyetLuc: r.approvedAt,
      lyDoTraLai: r.returnReason,
      lyDoHuy: r.cancelReason,
      taoLuc: r.createdAt,
      suaLuc: r.updatedAt,
    };
  }
}

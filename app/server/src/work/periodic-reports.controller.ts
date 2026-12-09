// M20-4 (docs/53 mục 3.4, 4.7, 4.8, 4.9, 5; kiểm thử 14): API báo cáo định kỳ.
// M25-4 (docs/58 mục B.4 số 1, B.5; kiểm thử B.9 số 6; PL-71 CHUA-DOI-CHIEU):
// - Nối M25: loại phần BAO_CAO_DUNG_SAN, mẫu mặc định "Báo cáo tuần của dự án" nạp ở trạng thái tắt,
//   trạng thái DA_DUYET_GUI (đã duyệt để gửi) và DA_GUI (đã gửi kèm tệp Excel chụp lúc gửi).
// - Đường dẫn gốc `bao-cao-dinh-ky` (tách hẳn `bao-cao` của M25). Không gắn @ExternalAllowed: tài khoản ngoài bị chặn.
// - Số liệu tự động tính trực tiếp từ phân hệ gốc; nộp thì chụp bản thô và khi đọc luôn che tiền theo quyền của NGƯỜI XEM.
// - Nộp sau hạn đánh dấu trễ; trả lại rồi nộp lại vẫn giữ thời điểm nộp lần đầu để tính trễ.
// - Kế hoạch kỳ sau sinh việc M20 nguồn BAO_CAO (áp quy tắc tự nhận mục 4.1 khi người lập là quản lý/chỉ huy/trưởng đơn vị).
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
import { ownerReportsEnabled } from '../access/external-access.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { MAX_BYTES, sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { OrgUnitType, Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { findReport } from '../reports/catalog/index.js';
import { commandsProject } from './work-access.js';
import { parseDue, vnDate } from './work-calendar.js';
import { giaoViecConfig, type GiaoViecConfig } from './work-config.js';
import { ensureDefaultWeeklyProjectTemplate } from './periodic-report-default-templates.js';
import { generatePeriodicReports, parseAppliesTo, parseRecipients } from './periodic-report-generate.js';
import {
  computeAutoSections,
  descendantOrgUnitIds,
  redactAutoSections,
  type AutoSectionsSnapshot,
  type SectionSpec,
} from './periodic-report-metrics.js';
import {
  isSubmissionLate,
  isValidDueTime,
  periodForDate,
  PERIODIC_REPORT_CYCLES,
  PERIODIC_REPORT_STATUSES,
  PERIODIC_REPORT_SUBJECTS,
  PROJECT_METRIC_CODES,
  RECIPIENT_RULES,
  REPORT_SECTION_KINDS,
  SUBMITTED_REPORT_STATUSES,
  type PeriodicReportCycleName,
  type PeriodicReportSubjectName,
  type ReportSectionKindName,
} from './periodic-report-schedule.js';
import { buildPeriodicReportSendExcel, SEND_EXCEL_MIME } from './periodic-report-send-excel.js';

const ROLES = Object.values(Role) as [Role, ...Role[]];
const ORG_TYPES = Object.values(OrgUnitType) as [OrgUnitType, ...OrgUnitType[]];
const PRIORITIES = ['THAP', 'BINH_THUONG', 'CAO', 'KHAN'] as const;
const EDITABLE_STATUSES = new Set(['CHUA_LAP', 'NHAP', 'TRA_LAI']);

const zCode = z
  .string()
  .trim()
  .regex(/^[A-Z0-9_-]{2,60}$/, 'Mã mẫu dùng chữ in hoa không dấu, chữ số, gạch dưới hoặc gạch ngang (2–60 ký tự).');
const zText = (max: number, empty: string) => z.string().trim().min(1, empty).max(max);

const AppliesToInput = z
  .object({
    chucDanhIds: z.array(zUuid).max(100).optional(),
    donViIds: z.array(zUuid).max(100).optional(),
    loaiDonVi: z.array(z.enum(ORG_TYPES)).max(20).optional(),
    duAnIds: z.array(zUuid).max(200).optional(),
    giaiDoanDuAn: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
    vaiTroDuAn: z.array(z.enum(ROLES)).max(30).optional(),
    vaiTroLap: z.enum(ROLES).optional(),
    nguoiDungIds: z.array(zUuid).max(500).optional(),
  })
  .optional();

const RecipientsInput = z
  .object({
    quyTac: z.array(z.enum(RECIPIENT_RULES)).max(10).optional(),
    vaiTroToanCongTy: z.array(z.enum(ROLES)).max(30).optional(),
    nguoiDungIds: z.array(zUuid).max(200).optional(),
  })
  .optional();

const SectionConfigInput = z
  .object({
    maChiTieu: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
    muc: z.array(z.enum(PROJECT_METRIC_CODES)).max(20).optional(),
    maBaoCao: z.string().trim().min(1).max(60).optional(),
    thamSoMacDinh: z.record(z.string(), z.unknown()).optional(),
  })
  .nullable()
  .optional();

const SectionInput = z.object({
  id: zUuid.optional(),
  thuTu: z.number().int().min(0).max(1000).optional(),
  loai: z.enum(REPORT_SECTION_KINDS),
  tieuDe: zText(200, 'Phải ghi tiêu đề phần.'),
  goiY: z.string().trim().max(1000).nullable().optional(),
  batBuoc: z.boolean().optional(),
  cauHinh: SectionConfigInput,
});

const CreateTemplateInput = z.object({
  ma: zCode,
  ten: zText(200, 'Phải ghi tên mẫu báo cáo.'),
  doiTuong: z.enum(PERIODIC_REPORT_SUBJECTS),
  chuKy: z.enum(PERIODIC_REPORT_CYCLES),
  hanNgayTrongKy: z.number().int().min(1).max(31),
  hanGio: z
    .string()
    .trim()
    .refine(isValidDueTime, 'Giờ hạn phải có dạng HH:mm (ví dụ 17:00).')
    .optional(),
  ngayChoXem: z.number().int().min(0).max(30).optional(),
  apCho: AppliesToInput,
  nguoiNhan: RecipientsInput,
  dangBat: z.boolean().optional(),
  phan: z.array(SectionInput).min(1, 'Mẫu báo cáo phải có ít nhất một phần.').max(50),
});

const UpdateTemplateInput = z.object({
  ten: zText(200, 'Phải ghi tên mẫu báo cáo.').optional(),
  chuKy: z.enum(PERIODIC_REPORT_CYCLES).optional(),
  hanNgayTrongKy: z.number().int().min(1).max(31).optional(),
  hanGio: z
    .string()
    .trim()
    .refine(isValidDueTime, 'Giờ hạn phải có dạng HH:mm (ví dụ 17:00).')
    .optional(),
  ngayChoXem: z.number().int().min(0).max(30).optional(),
  apCho: AppliesToInput,
  nguoiNhan: RecipientsInput,
  dangBat: z.boolean().optional(),
  phan: z.array(SectionInput).min(1, 'Mẫu báo cáo phải có ít nhất một phần.').max(50).optional(),
});

const PreviewInput = z.object({
  doiTuongId: zUuid,
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  luc: z.string().optional(),
});

const RunPeriodInput = z.object({
  luc: z.string().optional(),
  mauId: zUuid.optional(),
});

const PlanItemInput = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  phanId: zUuid,
  tieuDe: zText(300, 'Phải ghi tiêu đề việc trong kế hoạch kỳ sau.'),
  moTa: z.string().trim().max(2000).optional(),
  nguoiThucHienId: zUuid,
  han: z.string().trim().min(1, 'Phải ghi hạn cho việc trong kế hoạch kỳ sau.'),
  uuTien: z.enum(PRIORITIES).optional(),
  duAnId: zUuid.optional(),
});

const ManualEntryList = z.array(
  z.object({
    phanId: zUuid,
    noiDung: z.string().max(20_000),
  }),
);
const ManualContentInput = z.union([ManualEntryList, z.record(z.string(), z.string().max(20_000))]).optional();

const SaveDraftInput = z.object({
  noiDungVietTay: ManualContentInput,
  keHoachKySau: z.array(PlanItemInput).max(100).optional(),
  anhTieuBieuIds: z.array(zUuid).max(50).optional(),
});

const ViewReportInput = z.object({
  nhanXet: z.string().trim().max(2000).optional(),
});

const ApproveSendInput = z.object({
  nhanXet: z.string().trim().max(2000).optional(),
});

const SendReportInput = z.object({
  noiGui: zText(300, 'Phải ghi nơi gửi (ví dụ: Chủ đầu tư, Tư vấn giám sát).'),
  ghiChu: z.string().trim().max(2000).optional(),
});

const CommentReportInput = z.object({
  noiDung: zText(2000, 'Phải ghi nội dung nhận xét.'),
});

const ReturnReportInput = z.object({
  lyDo: zText(2000, 'Phải ghi lý do trả lại báo cáo.'),
});

const ListQueryInput = z.object({
  trangThai: z.enum(PERIODIC_REPORT_STATUSES).optional(),
  mauId: zUuid.optional(),
  maKy: z.string().trim().max(30).optional(),
  doiTuong: z.enum(PERIODIC_REPORT_SUBJECTS).optional(),
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  chiChuaNop: z.enum(['1', 'true']).optional(),
  chiTre: z.enum(['1', 'true']).optional(),
});

interface StoredPlanItem {
  id: string;
  phanId: string;
  tieuDe: string;
  moTa?: string;
  nguoiThucHienId: string;
  han: string;
  uuTien?: (typeof PRIORITIES)[number];
  duAnId?: string;
  viecDaTaoId?: string | null;
}

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

type Tx = Prisma.TransactionClient;

const REPORT_DETAIL_INCLUDE = {
  template: { include: { sections: { orderBy: { sortOrder: 'asc' as const } } } },
  recipients: { orderBy: { id: 'asc' as const } },
  comments: { orderBy: { createdAt: 'asc' as const } },
  files: { orderBy: { createdAt: 'desc' as const } },
};

type ReportWithDetail = Prisma.PeriodicReportGetPayload<{ include: typeof REPORT_DETAIL_INCLUDE }>;

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function taskNumber(seq: number): string {
  return `CV-${String(seq).padStart(5, '0')}`;
}

function assertDueDayForCycle(cycle: PeriodicReportCycleName, dueDay: number): void {
  if (cycle === 'TUAN' && (dueDay < 1 || dueDay > 7)) {
    throw new BadRequestException('Chu kỳ tuần phải chọn ngày hạn từ 1 (thứ hai) đến 7 (chủ nhật).');
  }
  if ((cycle === 'THANG' || cycle === 'QUY') && (dueDay < 1 || dueDay > 31)) {
    throw new BadRequestException('Chu kỳ tháng hoặc quý phải chọn ngày hạn từ 1 đến 31.');
  }
}

function normalizeManualRecord(raw: Prisma.JsonValue | null | undefined): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function normalizePlanItems(raw: Prisma.JsonValue | null | undefined): StoredPlanItem[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredPlanItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const o = entry as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.phanId !== 'string' || typeof o.tieuDe !== 'string' || typeof o.nguoiThucHienId !== 'string' || typeof o.han !== 'string') {
      continue;
    }
    out.push({
      id: o.id,
      phanId: o.phanId,
      tieuDe: o.tieuDe,
      ...(typeof o.moTa === 'string' ? { moTa: o.moTa } : {}),
      nguoiThucHienId: o.nguoiThucHienId,
      han: o.han,
      ...(typeof o.uuTien === 'string' && (PRIORITIES as readonly string[]).includes(o.uuTien)
        ? { uuTien: o.uuTien as (typeof PRIORITIES)[number] }
        : {}),
      ...(typeof o.duAnId === 'string' ? { duAnId: o.duAnId } : {}),
      viecDaTaoId: typeof o.viecDaTaoId === 'string' ? o.viecDaTaoId : null,
    });
  }
  return out;
}

function parseSnapshot(raw: Prisma.JsonValue | null | undefined): AutoSectionsSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.tinhLuc !== 'string' || !o.phan || typeof o.phan !== 'object' || Array.isArray(o.phan)) return null;
  return o as unknown as AutoSectionsSnapshot;
}

function normalizeSelectedPhotoIds(raw: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string' && zUuid.safeParse(v).success);
}

function assertBuiltinReportSections(sections: readonly z.infer<typeof SectionInput>[]): void {
  for (const sec of sections) {
    if (sec.loai !== 'BAO_CAO_DUNG_SAN') continue;
    const code = sec.cauHinh?.maBaoCao?.trim().toUpperCase();
    if (!code) {
      throw new BadRequestException(`Phần "${sec.tieuDe}" loại BAO_CAO_DUNG_SAN phải khai báo mã báo cáo (cauHinh.maBaoCao).`);
    }
    if (!findReport(code)) {
      throw new BadRequestException(`Báo cáo mã "${code}" chưa được đăng ký trong danh mục báo cáo dựng sẵn.`);
    }
  }
}

/** Ngữ cảnh tài khoản ngoài tối giản dùng để che toàn bộ cột tiền/giá trị nội bộ khi chụp tệp Excel gửi ra ngoài. */
function externalRedactionContext(actor: UserContext): UserContext {
  return {
    userId: actor.userId,
    username: actor.username,
    fullName: actor.fullName,
    external: true,
    roles: [],
    grants: [],
  };
}

@Controller('bao-cao-dinh-ky')
export class PeriodicReportsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Mẫu báo cáo

  @Get('mau')
  async listTemplates(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    await ensureDefaultWeeklyProjectTemplate(this.prisma);
    const manageAll = can(me, 'BAO_CAO_MAU_SUA', null) || can(me, 'BAO_CAO_XEM_TAT_CA', null);
    const rows = await this.prisma.reportTemplate.findMany({
      where: manageAll ? undefined : { enabled: true },
      include: { sections: { orderBy: { sortOrder: 'asc' } }, _count: { select: { reports: true } } },
      orderBy: [{ enabled: 'desc' }, { code: 'asc' }],
      take: 200,
    });
    return rows.map((row) => this.presentTemplate(row, row._count.reports));
  }

  @Post('mau')
  async createTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'BAO_CAO_MAU_SUA', null)) {
      throw new ForbiddenException('Chỉ người có quyền sửa mẫu báo cáo định kỳ mới lập mẫu được.');
    }
    const input = parseInput(CreateTemplateInput, body);
    assertDueDayForCycle(input.chuKy, input.hanNgayTrongKy);
    assertBuiltinReportSections(input.phan);
    const exists = await this.prisma.reportTemplate.findUnique({ where: { code: input.ma }, select: { id: true } });
    if (exists) throw new ConflictException(`Mã mẫu báo cáo "${input.ma}" đã tồn tại.`);

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.reportTemplate.create({
        data: {
          code: input.ma,
          name: input.ten,
          subjectType: input.doiTuong,
          cycle: input.chuKy,
          dueDay: input.hanNgayTrongKy,
          dueTime: input.hanGio ?? '17:00',
          reviewWaitDays: input.ngayChoXem ?? 3,
          appliesTo: (input.apCho ?? {}) as Prisma.InputJsonValue,
          recipients: (input.nguoiNhan ?? {}) as Prisma.InputJsonValue,
          enabled: input.dangBat ?? true,
          createdById: me.userId,
          sections: {
            create: input.phan.map((sec, idx) => ({
              sortOrder: sec.thuTu ?? idx,
              kind: sec.loai,
              title: sec.tieuDe,
              prompt: sec.goiY ?? null,
              required: sec.batBuoc ?? false,
              config: sec.cauHinh ? (sec.cauHinh as Prisma.InputJsonValue) : Prisma.JsonNull,
            })),
          },
        },
        include: { sections: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ReportTemplate',
        entityId: row.id,
        action: 'LAP',
        projectId: null,
        userId: me.userId,
        after: { ma: row.code, ten: row.name, doiTuong: row.subjectType, chuKy: row.cycle },
      });
      return row;
    });
    return this.presentTemplate(created, 0);
  }

  @Get('mau/:id')
  async getTemplate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    const tid = parseInput(zUuid, id);
    const row = await this.prisma.reportTemplate.findUnique({
      where: { id: tid },
      include: { sections: { orderBy: { sortOrder: 'asc' } }, _count: { select: { reports: true } } },
    });
    if (!row) throw new NotFoundException('Không tìm thấy mẫu báo cáo định kỳ.');
    if (!row.enabled && !can(me, 'BAO_CAO_MAU_SUA', null) && !can(me, 'BAO_CAO_XEM_TAT_CA', null)) {
      throw new NotFoundException('Không tìm thấy mẫu báo cáo định kỳ.');
    }
    return this.presentTemplate(row, row._count.reports);
  }

  @Put('mau/:id')
  async updateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'BAO_CAO_MAU_SUA', null)) {
      throw new ForbiddenException('Chỉ người có quyền sửa mẫu báo cáo định kỳ mới sửa mẫu được.');
    }
    const tid = parseInput(zUuid, id);
    const existing = await this.prisma.reportTemplate.findUnique({
      where: { id: tid },
      include: { sections: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!existing) throw new NotFoundException('Không tìm thấy mẫu báo cáo định kỳ.');

    const input = parseInput(UpdateTemplateInput, body);
    const nextCycle = (input.chuKy ?? existing.cycle) as PeriodicReportCycleName;
    const nextDueDay = input.hanNgayTrongKy ?? existing.dueDay;
    assertDueDayForCycle(nextCycle, nextDueDay);
    if (input.phan) assertBuiltinReportSections(input.phan);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.reportTemplate.update({
        where: { id: tid },
        data: {
          ...(input.ten !== undefined ? { name: input.ten } : {}),
          ...(input.chuKy !== undefined ? { cycle: input.chuKy } : {}),
          ...(input.hanNgayTrongKy !== undefined ? { dueDay: input.hanNgayTrongKy } : {}),
          ...(input.hanGio !== undefined ? { dueTime: input.hanGio } : {}),
          ...(input.ngayChoXem !== undefined ? { reviewWaitDays: input.ngayChoXem } : {}),
          ...(input.apCho !== undefined ? { appliesTo: input.apCho as Prisma.InputJsonValue } : {}),
          ...(input.nguoiNhan !== undefined ? { recipients: input.nguoiNhan as Prisma.InputJsonValue } : {}),
          ...(input.dangBat !== undefined ? { enabled: input.dangBat } : {}),
        },
      });
      if (input.phan) {
        const existingIds = new Set(existing.sections.map((s) => s.id));
        const keptIds = new Set<string>();
        for (let idx = 0; idx < input.phan.length; idx += 1) {
          const sec = input.phan[idx];
          const sortOrder = sec.thuTu ?? idx;
          const configVal = sec.cauHinh ? (sec.cauHinh as Prisma.InputJsonValue) : Prisma.JsonNull;
          if (sec.id && existingIds.has(sec.id)) {
            keptIds.add(sec.id);
            await tx.reportTemplateSection.update({
              where: { id: sec.id },
              data: {
                sortOrder,
                kind: sec.loai,
                title: sec.tieuDe,
                prompt: sec.goiY ?? null,
                required: sec.batBuoc ?? false,
                config: configVal,
              },
            });
          } else {
            await tx.reportTemplateSection.create({
              data: {
                templateId: tid,
                sortOrder,
                kind: sec.loai,
                title: sec.tieuDe,
                prompt: sec.goiY ?? null,
                required: sec.batBuoc ?? false,
                config: configVal,
              },
            });
          }
        }
        const toDelete = existing.sections.filter((s) => !keptIds.has(s.id)).map((s) => s.id);
        if (toDelete.length > 0) {
          await tx.reportTemplateSection.deleteMany({ where: { id: { in: toDelete } } });
        }
      }
      const fresh = await tx.reportTemplate.findUniqueOrThrow({
        where: { id: tid },
        include: { sections: { orderBy: { sortOrder: 'asc' } }, _count: { select: { reports: true } } },
      });
      await writeAudit(tx, {
        entityType: 'ReportTemplate',
        entityId: tid,
        action: 'SUA',
        projectId: null,
        userId: me.userId,
        before: { ten: existing.name, dangBat: existing.enabled },
        after: { ten: fresh.name, dangBat: fresh.enabled },
      });
      return fresh;
    });
    return this.presentTemplate(updated, updated._count.reports);
  }

  /** M20-4 / M20-5: xem trước phần tự động của mẫu với dữ liệu của một đối tượng cụ thể, che theo người xem. */
  @Post('mau/:id/xem-truoc')
  async previewTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'BAO_CAO_MAU_SUA', null) && !can(me, 'BAO_CAO_XEM_TAT_CA', null)) {
      throw new ForbiddenException('Chỉ người có quyền sửa mẫu hoặc xem toàn bộ báo cáo mới xem trước được.');
    }
    const tid = parseInput(zUuid, id);
    const template = await this.prisma.reportTemplate.findUnique({
      where: { id: tid },
      include: { sections: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!template) throw new NotFoundException('Không tìm thấy mẫu báo cáo định kỳ.');
    const input = parseInput(PreviewInput, body);
    const now = input.luc ? parseDue(input.luc)?.at : new Date();
    if (!now) throw new BadRequestException('Thời điểm xem trước không hợp lệ.');

    const range = periodForDate(template.cycle as PeriodicReportCycleName, vnDate(now));
    const from = input.tuNgay ?? new Date(`${range.from}T00:00:00.000Z`);
    const to = input.denNgay ?? new Date(`${range.to}T00:00:00.000Z`);
    if (to.getTime() < from.getTime()) throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');

    const subjectType = template.subjectType as PeriodicReportSubjectName;
    let projectId: string | null = null;
    let orgUnitId: string | null = null;
    if (subjectType === 'DU_AN') {
      const proj = await this.prisma.forUser(me).project.findUnique({ where: { id: input.doiTuongId }, select: { id: true } });
      if (!proj) throw new NotFoundException('Không tìm thấy dự án hoặc bạn không có quyền xem dự án này.');
      projectId = proj.id;
    } else if (subjectType === 'DON_VI') {
      const unit = await this.prisma.orgUnit.findUnique({ where: { id: input.doiTuongId }, select: { id: true } });
      if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
      orgUnitId = unit.id;
    } else {
      const user = await this.prisma.user.findUnique({ where: { id: input.doiTuongId }, select: { id: true, external: true } });
      if (!user || user.external) throw new NotFoundException('Không tìm thấy người dùng nội bộ.');
    }

    const sectionSpecs: SectionSpec[] = template.sections.map((s) => ({
      id: s.id,
      kind: s.kind as ReportSectionKindName,
      title: s.title,
      config: s.config,
    }));
    const raw = await computeAutoSections(this.prisma, me, {
      subjectType,
      subjectId: input.doiTuongId,
      projectId,
      orgUnitId,
      from,
      to,
      periodKey: range.periodKey,
      sections: sectionSpecs,
      calculatedAt: now,
    });
    const masked = redactAutoSections(raw, me, projectId);
    const labels = await this.subjectLabels([{ subjectType, subjectId: input.doiTuongId }]);
    return {
      mauId: template.id,
      maMau: template.code,
      tenMau: template.name,
      doiTuong: subjectType,
      doiTuongId: input.doiTuongId,
      tenDoiTuong: labels.get(`${subjectType}:${input.doiTuongId}`) ?? '',
      tuNgay: iso(from),
      denNgay: iso(to),
      tinhLuc: masked?.tinhLuc ?? now.toISOString(),
      phan: template.sections.map((sec) => ({
        id: sec.id,
        thuTu: sec.sortOrder,
        loai: sec.kind,
        tieuDe: sec.title,
        goiY: sec.prompt,
        batBuoc: sec.required,
        duLieuTuDong: masked?.phan[sec.id] ?? null,
      })),
    };
  }

  // ---------------------------------------------------------------- Tạo kỳ báo cáo

  @Post('tien-trinh')
  async runGenerate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'BAO_CAO_MAU_SUA', null) && !can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) {
      throw new ForbiddenException('Chỉ người quản lý mẫu báo cáo hoặc xem việc toàn công ty mới chạy được tiến trình tạo kỳ.');
    }
    const input = parseInput(RunPeriodInput, body ?? {});
    const now = input.luc ? parseDue(input.luc)?.at : new Date();
    if (!now) throw new BadRequestException('Thời điểm chạy phải là ngày YYYY-MM-DD hoặc thời điểm ISO.');
    return generatePeriodicReports(this.prisma, now, input.mauId);
  }

  // ---------------------------------------------------------------- Danh sách báo cáo

  @Get('cua-toi')
  async myReports(@CurrentUser() me: UserContext, @Query() rawQuery: Record<string, string | undefined>) {
    this.requireUse(me);
    const query = parseInput(ListQueryInput, rawQuery);
    const rows = await this.prisma.periodicReport.findMany({
      where: {
        authorId: me.userId,
        ...(query.trangThai ? { status: query.trangThai } : {}),
        ...(query.mauId ? { templateId: query.mauId } : {}),
        ...(query.maKy ? { periodKey: query.maKy } : {}),
      },
      include: { template: { select: { id: true, code: true, name: true, cycle: true } }, _count: { select: { comments: true } } },
      orderBy: [{ dueAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const now = new Date();
    const presented = await this.presentList(rows, now);
    const tongHop = {
      tong: presented.length,
      chuaLap: presented.filter((r) => r.trangThai === 'CHUA_LAP').length,
      nhap: presented.filter((r) => r.trangThai === 'NHAP').length,
      traLai: presented.filter((r) => r.trangThai === 'TRA_LAI').length,
      daNop: presented.filter((r) => r.trangThai === 'DA_NOP').length,
      daXem: presented.filter((r) => r.trangThai === 'DA_XEM').length,
      daDuyetGui: presented.filter((r) => r.trangThai === 'DA_DUYET_GUI').length,
      daGui: presented.filter((r) => r.trangThai === 'DA_GUI').length,
      quaHanChuaNop: presented.filter((r) => r.quaHanChuaNop).length,
    };
    return { tongHop, baoCao: presented };
  }

  @Get('toi-nhan')
  async receivedReports(@CurrentUser() me: UserContext, @Query() rawQuery: Record<string, string | undefined>) {
    this.requireUse(me);
    const query = parseInput(ListQueryInput, rawQuery);
    const where: Prisma.PeriodicReportWhereInput = {
      recipients: { some: { userId: me.userId } },
      ...(query.trangThai ? { status: query.trangThai } : {}),
      ...(query.mauId ? { templateId: query.mauId } : {}),
      ...(query.maKy ? { periodKey: query.maKy } : {}),
      ...(query.doiTuong ? { subjectType: query.doiTuong } : {}),
      ...(query.chiChuaNop ? { status: { in: ['CHUA_LAP', 'NHAP', 'TRA_LAI'] } } : {}),
      ...(query.chiTre ? { late: true } : {}),
    };
    const rows = await this.prisma.periodicReport.findMany({
      where,
      include: { template: { select: { id: true, code: true, name: true, cycle: true } }, _count: { select: { comments: true } } },
      orderBy: [{ dueAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const now = new Date();
    const presented = await this.presentList(rows, now);
    const chuaNop = presented.filter((r) => EDITABLE_STATUSES.has(r.trangThai));
    const tongHop = {
      tong: presented.length,
      daNop: presented.filter((r) => r.trangThai === 'DA_NOP').length,
      daXem: presented.filter((r) => r.trangThai === 'DA_XEM').length,
      daDuyetGui: presented.filter((r) => r.trangThai === 'DA_DUYET_GUI').length,
      daGui: presented.filter((r) => r.trangThai === 'DA_GUI').length,
      chuaNop: chuaNop.length,
      traLai: presented.filter((r) => r.trangThai === 'TRA_LAI').length,
      nopTre: presented.filter((r) => r.nopTre).length,
      quaHanChuaNop: presented.filter((r) => r.quaHanChuaNop).length,
    };
    return { tongHop, baoCao: presented, danhSachChuaNop: chuaNop };
  }

  @Get()
  async listAll(@CurrentUser() me: UserContext, @Query() rawQuery: Record<string, string | undefined>) {
    this.denyExternal(me);
    if (!can(me, 'BAO_CAO_XEM_TAT_CA', null)) {
      throw new ForbiddenException('Chỉ người có quyền xem tất cả báo cáo định kỳ mới xem danh sách toàn công ty.');
    }
    const query = parseInput(ListQueryInput, rawQuery);
    const rows = await this.prisma.periodicReport.findMany({
      where: {
        ...(query.trangThai ? { status: query.trangThai } : {}),
        ...(query.mauId ? { templateId: query.mauId } : {}),
        ...(query.maKy ? { periodKey: query.maKy } : {}),
        ...(query.doiTuong ? { subjectType: query.doiTuong } : {}),
        ...(query.duAnId ? { projectId: query.duAnId } : {}),
        ...(query.donViId ? { orgUnitId: query.donViId } : {}),
        ...(query.chiChuaNop ? { status: { in: ['CHUA_LAP', 'NHAP', 'TRA_LAI'] } } : {}),
        ...(query.chiTre ? { late: true } : {}),
      },
      include: { template: { select: { id: true, code: true, name: true, cycle: true } }, _count: { select: { comments: true } } },
      orderBy: [{ dueAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const now = new Date();
    const presented = await this.presentList(rows, now);
    const chuaNop = presented.filter((r) => EDITABLE_STATUSES.has(r.trangThai));
    return {
      tongHop: {
        tong: presented.length,
        daNop: presented.filter((r) => (SUBMITTED_REPORT_STATUSES as readonly string[]).includes(r.trangThai)).length,
        daDuyetGui: presented.filter((r) => r.trangThai === 'DA_DUYET_GUI').length,
        daGui: presented.filter((r) => r.trangThai === 'DA_GUI').length,
        chuaNop: chuaNop.length,
        nopTre: presented.filter((r) => r.nopTre).length,
        quaHanChuaNop: presented.filter((r) => r.quaHanChuaNop).length,
      },
      baoCao: presented,
      danhSachChuaNop: chuaNop,
    };
  }

  // ---------------------------------------------------------------- Chi tiết & thao tác kỳ báo cáo

  @Get(':id')
  async getOne(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    const report = await this.visibleReport(me, id);
    return this.presentDetail(me, report);
  }

  @Put(':id')
  async saveDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.loadReportOr404(id);
    if (report.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập mới sửa được báo cáo này.');
    if (!EDITABLE_STATUSES.has(report.status)) throw new ConflictException('Báo cáo đã nộp, không sửa được.');

    const input = parseInput(SaveDraftInput, body);
    const merged = await this.mergeDraftData(report, input);
    const nextStatus = report.status === 'CHUA_LAP' ? 'NHAP' : report.status;

    const updated = await this.prisma.periodicReport.update({
      where: { id: report.id },
      data: {
        status: nextStatus,
        manualContent: merged.manual as Prisma.InputJsonValue,
        nextPlanItems: merged.plan as unknown as Prisma.InputJsonValue,
        selectedPhotoIds: merged.selectedPhotoIds as unknown as Prisma.InputJsonValue,
      },
      include: REPORT_DETAIL_INCLUDE,
    });
    return this.presentDetail(me, updated);
  }

  @Post(':id/nop')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.loadReportOr404(id);
    if (report.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập mới nộp được báo cáo này.');
    if (!EDITABLE_STATUSES.has(report.status)) throw new ConflictException('Báo cáo đã nộp rồi.');

    const input = parseInput(SaveDraftInput, body ?? {});
    const merged = await this.mergeDraftData(report, input);

    // Kiểm tra mọi phần bắt buộc (VIET_TAY và KE_HOACH_KY_SAU).
    for (const sec of report.template.sections) {
      if (!sec.required) continue;
      if (sec.kind === 'VIET_TAY') {
        const text = (merged.manual[sec.id] ?? '').trim();
        if (!text) throw new BadRequestException(`Phần bắt buộc "${sec.title}" chưa có nội dung.`);
      } else if (sec.kind === 'KE_HOACH_KY_SAU') {
        const count = merged.plan.filter((item) => item.phanId === sec.id).length;
        if (count === 0) throw new BadRequestException(`Phần bắt buộc "${sec.title}" phải có ít nhất một dòng kế hoạch.`);
      }
    }

    const now = new Date();
    // Chụp số liệu tự động bằng ngữ cảnh toàn quyền — đổi số gốc sau khi nộp không đổi báo cáo; che theo từng người xem khi đọc.
    const sectionSpecs: SectionSpec[] = report.template.sections.map((s) => ({
      id: s.id,
      kind: s.kind as ReportSectionKindName,
      title: s.title,
      config: s.config,
    }));
    const snapshot = await computeAutoSections(this.prisma, me, {
      subjectType: report.subjectType as PeriodicReportSubjectName,
      subjectId: report.subjectId,
      projectId: report.projectId,
      orgUnitId: report.orgUnitId,
      from: report.periodFrom,
      to: report.periodTo,
      periodKey: report.periodKey,
      selectedPhotoIds: merged.selectedPhotoIds,
      sections: sectionSpecs,
      calculatedAt: now,
    });

    const firstSubmittedAt = report.firstSubmittedAt ?? now;
    const late = isSubmissionLate(firstSubmittedAt, report.dueAt);
    const workConfig = await giaoViecConfig(this.prisma);

    // Xác định tập đơn vị người lập làm trưởng để áp quy tắc tự nhận mục 4.1 khi báo cáo đơn vị tạo việc cho cấp dưới.
    const unitScopeForAutoAccept =
      report.subjectType === 'DON_VI' && report.orgUnitId
        ? await descendantOrgUnitIds(this.prisma, [report.orgUnitId])
        : [];
    const authorEmp = await this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true } });
    const authorIsUnitHead =
      report.subjectType === 'DON_VI' &&
      Boolean(report.orgUnitId && authorEmp) &&
      Boolean(
        await this.prisma.orgUnit.findFirst({
          where: { id: report.orgUnitId!, headEmployeeId: authorEmp!.id },
          select: { id: true },
        }),
      );

    const saved = await this.prisma.$transaction(async (tx) => {
      const updatedPlan: StoredPlanItem[] = [];
      const toCreate = merged.plan.filter((item) => !item.viecDaTaoId);

      let seq = 0;
      if (toCreate.length > 0) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cong-viec-m20'))`;
        seq = (await tx.workTask.aggregate({ _max: { seq: true } }))._max.seq ?? 0;
      }

      for (const item of merged.plan) {
        if (item.viecDaTaoId) {
          updatedPlan.push(item);
          continue;
        }
        const due = parseDue(item.han);
        if (!due) throw new BadRequestException(`Hạn của dòng kế hoạch "${item.tieuDe}" không hợp lệ.`);
        const taskProjectId = item.duAnId ?? report.projectId ?? null;
        const assigneeEmp = await tx.employee.findUnique({
          where: { userId: item.nguoiThucHienId },
          select: { orgUnitId: true, manager: { select: { userId: true } } },
        });
        const taskOrgUnitId = assigneeEmp?.orgUnitId ?? report.orgUnitId ?? null;
        const reception = this.taskReceptionFromReport(
          me,
          item.nguoiThucHienId,
          taskProjectId,
          assigneeEmp?.manager?.userId ?? null,
          assigneeEmp?.orgUnitId ?? null,
          authorIsUnitHead ? unitScopeForAutoAccept : [],
          workConfig,
          now,
        );
        seq += 1;
        const task = await tx.workTask.create({
          data: {
            seq,
            number: taskNumber(seq),
            title: item.tieuDe,
            description: item.moTa || `Tạo từ kế hoạch kỳ sau của báo cáo định kỳ "${report.template.name}" (${report.periodKey}).`,
            assignerId: me.userId,
            assigneeId: item.nguoiThucHienId,
            projectId: taskProjectId,
            orgUnitId: taskOrgUnitId,
            priority: item.uuTien ?? 'BINH_THUONG',
            originalDueAt: due.at,
            effectiveDueAt: due.at,
            dueDateOnly: due.dateOnly,
            needsResultApproval: reception.needsResultApproval,
            private: false,
            status: reception.status,
            progressMode: 'NHAP_TAY',
            acceptedAt: reception.acceptedAt,
            source: 'BAO_CAO',
            periodicReportId: report.id,
          },
        });
        await tx.workTaskEvent.create({
          data: {
            taskId: task.id,
            kind: 'GIAO',
            actorId: me.userId,
            content: reception.note,
            after: { trangThai: reception.status, baoCaoId: report.id },
          },
        });
        updatedPlan.push({ ...item, viecDaTaoId: task.id });
      }

      // Nộp lại sau trả lại: đặt lại trạng thái chưa xem của người nhận để người nhận xem bản mới.
      await tx.periodicReportRecipient.updateMany({
        where: { reportId: report.id },
        data: { viewedAt: null },
      });

      const updated = await tx.periodicReport.update({
        where: { id: report.id },
        data: {
          status: 'DA_NOP',
          submittedAt: now,
          firstSubmittedAt,
          late,
          autoSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          autoCalculatedAt: now,
          manualContent: merged.manual as Prisma.InputJsonValue,
          nextPlanItems: updatedPlan as unknown as Prisma.InputJsonValue,
          selectedPhotoIds: merged.selectedPhotoIds as unknown as Prisma.InputJsonValue,
          viewedById: null,
          viewedAt: null,
          approvedForSendById: null,
          approvedForSendAt: null,
          approvedForSendNote: null,
        },
        include: REPORT_DETAIL_INCLUDE,
      });

      await writeAudit(tx, {
        entityType: 'PeriodicReport',
        entityId: report.id,
        action: 'NOP',
        projectId: report.projectId,
        userId: me.userId,
        after: {
          maKy: report.periodKey,
          nopTre: late,
          soViecTaoMoi: toCreate.length,
        },
      });
      return updated;
    });

    return this.presentDetail(me, saved);
  }

  @Post(':id/xem')
  async markViewed(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.loadReportOr404(id);
    this.assertReviewer(report, me, 'Chỉ người nhận báo cáo mới xác nhận đã xem được.');
    if (report.status !== 'DA_NOP' && report.status !== 'DA_XEM') {
      throw new ConflictException('Chỉ xác nhận đã xem với báo cáo đã nộp.');
    }
    const input = parseInput(ViewReportInput, body ?? {});
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.periodicReportRecipient.updateMany({
        where: { reportId: report.id, userId: me.userId },
        data: { viewedAt: now },
      });
      if (input.nhanXet) {
        await tx.periodicReportComment.create({
          data: { reportId: report.id, authorId: me.userId, kind: 'NHAN_XET', content: input.nhanXet },
        });
      }
      const row = await tx.periodicReport.update({
        where: { id: report.id },
        data: {
          status: 'DA_XEM',
          viewedById: report.viewedById ?? me.userId,
          viewedAt: report.viewedAt ?? now,
        },
        include: REPORT_DETAIL_INCLUDE,
      });
      await writeAudit(tx, {
        entityType: 'PeriodicReport',
        entityId: report.id,
        action: 'DA_XEM',
        projectId: report.projectId,
        userId: me.userId,
        after: { maKy: report.periodKey, coNhanXet: Boolean(input.nhanXet) },
      });
      return row;
    });
    return this.presentDetail(me, updated);
  }

  /**
   * M25-4 (docs/58 mục B.5, kiểm thử B.9 số 6): người nhận duyệt báo cáo để gửi ra ngoài (DA_DUYET_GUI).
   * Người lập không tự duyệt báo cáo của chính mình; chỉ duyệt được khi báo cáo ở trạng thái DA_NOP hoặc DA_XEM.
   */
  @Post(':id/duyet-gui')
  async approveForSend(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.loadReportOr404(id);
    this.assertReviewer(report, me, 'Chỉ người nhận báo cáo mới duyệt để gửi được.');
    if (report.status !== 'DA_NOP' && report.status !== 'DA_XEM') {
      throw new ConflictException('Chỉ duyệt để gửi với báo cáo đã nộp hoặc đã xem.');
    }
    const input = parseInput(ApproveSendInput, body ?? {});
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.periodicReportRecipient.updateMany({
        where: { reportId: report.id, userId: me.userId },
        data: { viewedAt: now },
      });
      if (input.nhanXet) {
        await tx.periodicReportComment.create({
          data: { reportId: report.id, authorId: me.userId, kind: 'NHAN_XET', content: input.nhanXet },
        });
      }
      const row = await tx.periodicReport.update({
        where: { id: report.id },
        data: {
          status: 'DA_DUYET_GUI',
          viewedById: report.viewedById ?? me.userId,
          viewedAt: report.viewedAt ?? now,
          approvedForSendById: me.userId,
          approvedForSendAt: now,
          approvedForSendNote: input.nhanXet ?? null,
        },
        include: REPORT_DETAIL_INCLUDE,
      });
      await writeAudit(tx, {
        entityType: 'PeriodicReport',
        entityId: report.id,
        action: 'DUYET_GUI',
        projectId: report.projectId,
        userId: me.userId,
        after: { maKy: report.periodKey, nhanXet: input.nhanXet ?? null },
      });
      return row;
    });
    return this.presentDetail(me, updated);
  }

  /**
   * M25-4 (docs/58 mục B.5, kiểm thử B.9 số 6; PL-71 CHUA-DOI-CHIEU):
   * Thao tác Gửi báo cáo (chỉ cho phép khi trạng thái là DA_DUYET_GUI — đã được người nhận duyệt để gửi).
   * - Ghi người gửi, nơi gửi (chủ đầu tư, tư vấn giám sát…), kênh gửi (CONG_NGOAI nếu dự án bật ownerReports,
   *   không thì NGOAI_PHAN_MEM — ghi nhận đã gửi ngoài phần mềm), chụp tệp Excel đã che toàn bộ tiền nội bộ.
   * - Đồng thời tạo bản ghi Attachment (entityType = 'PeriodicReport') khi thuộc dự án để thư mục tự gom 12 Báo cáo (M27) tự gom.
   */
  @Post(':id/gui')
  async sendReport(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.loadReportOr404(id);
    const maySend =
      report.authorId === me.userId ||
      this.isRecipient(report, me.userId) ||
      can(me, 'BAO_CAO_XEM_TAT_CA', null);
    if (!maySend) {
      throw new ForbiddenException('Bạn không có quyền gửi báo cáo này.');
    }
    if (report.status === 'DA_GUI') {
      throw new ConflictException('Báo cáo này đã được gửi.');
    }
    if (report.status !== 'DA_DUYET_GUI') {
      throw new ConflictException('Chỉ được gửi báo cáo sau khi người nhận đã duyệt để gửi.');
    }

    const input = parseInput(SendReportInput, body);
    const now = new Date();
    const ownerPortalOn = report.projectId ? await ownerReportsEnabled(this.prisma, report.projectId) : false;
    const sentChannel: 'CONG_NGOAI' | 'NGOAI_PHAN_MEM' = ownerPortalOn ? 'CONG_NGOAI' : 'NGOAI_PHAN_MEM';

    // Chuẩn bị tệp Excel chụp nguyên trạng lúc gửi — che toàn bộ cột tiền/giá trị nội bộ để an toàn khi gửi ra ngoài.
    const rawSnapshot = parseSnapshot(report.autoSnapshot);
    const redactedForSend = redactAutoSections(rawSnapshot, externalRedactionContext(me), report.projectId);
    const manual = normalizeManualRecord(report.manualContent);
    const plan = normalizePlanItems(report.nextPlanItems);

    const userIds = [
      report.authorId,
      ...(report.approvedForSendById ? [report.approvedForSendById] : []),
      me.userId,
      ...plan.map((p) => p.nguoiThucHienId),
    ];
    const [users, labels] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, fullName: true } }),
      this.subjectLabels([{ subjectType: report.subjectType, subjectId: report.subjectId }]),
    ]);
    const nameOf = new Map(users.map((u) => [u.id, u.fullName]));

    const excelBuffer = await buildPeriodicReportSendExcel({
      tenMau: report.template.name,
      maMau: report.template.code,
      maKy: report.periodKey,
      tuNgay: iso(report.periodFrom),
      denNgay: iso(report.periodTo),
      tenDoiTuong: labels.get(`${report.subjectType}:${report.subjectId}`) ?? '',
      nguoiLap: nameOf.get(report.authorId) ?? '',
      nguoiDuyetGui: report.approvedForSendById ? (nameOf.get(report.approvedForSendById) ?? '') : '',
      nguoiGui: nameOf.get(me.userId) ?? me.fullName,
      noiGui: input.noiGui,
      kenhGui: sentChannel,
      ghiChuGui: input.ghiChu ?? null,
      guiLuc: now,
      sections: report.template.sections.map((sec) => ({
        id: sec.id,
        loai: sec.kind,
        tieuDe: sec.title,
        noiDungVietTay: sec.kind === 'VIET_TAY' ? (manual[sec.id] ?? '') : undefined,
        keHoachKySau:
          sec.kind === 'KE_HOACH_KY_SAU'
            ? plan
                .filter((p) => p.phanId === sec.id)
                .map((p) => ({
                  tieuDe: p.tieuDe,
                  nguoiThucHien: nameOf.get(p.nguoiThucHienId) ?? '',
                  han: p.han,
                  moTa: p.moTa,
                }))
            : undefined,
      })),
      redactedSnapshot: redactedForSend,
    });

    const hash = sha256(excelBuffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), excelBuffer);
    const fileName = `bao-cao-${report.template.code.toLowerCase()}-${report.periodKey}.xlsx`;

    const updated = await this.prisma.$transaction(async (tx) => {
      const savedFile = await tx.periodicReportFile.create({
        data: {
          reportId: report.id,
          fileName,
          mimeType: SEND_EXCEL_MIME,
          size: excelBuffer.length,
          sha256: hash,
          storageKey,
          uploadedById: me.userId,
        },
      });
      let sentAttachmentId: string | null = null;
      if (report.projectId) {
        const attachment = await tx.attachment.create({
          data: {
            projectId: report.projectId,
            entityType: 'PeriodicReport',
            entityId: report.id,
            fileName,
            mimeType: SEND_EXCEL_MIME,
            size: excelBuffer.length,
            sha256: hash,
            storageKey,
            uploadedById: me.userId,
          },
        });
        sentAttachmentId = attachment.id;
      }
      const row = await tx.periodicReport.update({
        where: { id: report.id },
        data: {
          status: 'DA_GUI',
          sentById: me.userId,
          sentAt: now,
          sentTo: input.noiGui,
          sentChannel,
          sentNote: input.ghiChu ?? null,
          sentFileId: savedFile.id,
          sentAttachmentId,
        },
        include: REPORT_DETAIL_INCLUDE,
      });
      await writeAudit(tx, {
        entityType: 'PeriodicReport',
        entityId: report.id,
        action: 'GUI',
        projectId: report.projectId,
        userId: me.userId,
        after: {
          maKy: report.periodKey,
          noiGui: input.noiGui,
          kenhGui: sentChannel,
          tepGuiId: savedFile.id,
          sha256: hash,
        },
      });
      return row;
    });

    return this.presentDetail(me, updated);
  }

  @Post(':id/nhan-xet')
  async addComment(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.visibleReport(me, id);
    const input = parseInput(CommentReportInput, body);
    await this.prisma.periodicReportComment.create({
      data: { reportId: report.id, authorId: me.userId, kind: 'NHAN_XET', content: input.noiDung },
    });
    const fresh = await this.loadReportOr404(report.id);
    return this.presentDetail(me, fresh);
  }

  @Post(':id/tra-lai')
  async returnReport(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const report = await this.loadReportOr404(id);
    this.assertReviewer(report, me, 'Chỉ người nhận báo cáo mới trả lại được.');
    if (report.status === 'DA_GUI') {
      throw new ConflictException('Báo cáo đã gửi ra ngoài, không trả lại được.');
    }
    if (report.status !== 'DA_NOP' && report.status !== 'DA_XEM' && report.status !== 'DA_DUYET_GUI') {
      throw new ConflictException('Chỉ trả lại được báo cáo đã nộp, đã xem hoặc đã duyệt để gửi.');
    }
    const input = parseInput(ReturnReportInput, body);
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.periodicReportComment.create({
        data: { reportId: report.id, authorId: me.userId, kind: 'TRA_LAI', content: input.lyDo },
      });
      const row = await tx.periodicReport.update({
        where: { id: report.id },
        data: {
          status: 'TRA_LAI',
          returnReason: input.lyDo,
          returnedById: me.userId,
          returnedAt: now,
          returnCount: { increment: 1 },
          approvedForSendById: null,
          approvedForSendAt: null,
          approvedForSendNote: null,
        },
        include: REPORT_DETAIL_INCLUDE,
      });
      await writeAudit(tx, {
        entityType: 'PeriodicReport',
        entityId: report.id,
        action: 'TRA_LAI',
        projectId: report.projectId,
        userId: me.userId,
        after: { lyDo: input.lyDo },
      });
      return row;
    });
    return this.presentDetail(me, updated);
  }

  // ---------------------------------------------------------------- Tệp đính kèm báo cáo

  @Post(':id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async uploadFile(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined) {
    this.requireUse(me);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const report = await this.loadReportOr404(id);
    if (report.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập mới đính kèm tệp vào báo cáo này.');
    if (!EDITABLE_STATUSES.has(report.status)) throw new ConflictException('Báo cáo đã nộp, không đính kèm thêm tệp.');

    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);

    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const saved = await this.prisma.periodicReportFile.create({
      data: {
        reportId: report.id,
        fileName,
        mimeType: file.mimetype || 'application/octet-stream',
        size: file.size,
        sha256: hash,
        storageKey,
        uploadedById: me.userId,
      },
    });
    return {
      id: saved.id,
      tenTep: saved.fileName,
      loaiTep: saved.mimeType,
      kichThuoc: saved.size,
      sha256: saved.sha256,
      taiLuc: saved.createdAt,
      duongDanTai: `/bao-cao-dinh-ky/${report.id}/tep/${saved.id}`,
    };
  }

  @Get(':id/tep/:tepId')
  async downloadFile(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('tepId') tepId: string): Promise<StreamableFile> {
    this.requireUse(me);
    const report = await this.visibleReport(me, id);
    const fid = parseInput(zUuid, tepId);
    const row = report.files.find((f) => f.id === fid);
    if (!row) throw new NotFoundException('Không tìm thấy tệp đính kèm.');
    const content = await readFile(join(uploadDir(), row.storageKey));
    if (sha256(content) !== row.sha256) {
      throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
    }
    return new StreamableFile(content, {
      type: row.mimeType,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    });
  }

  // ---------------------------------------------------------------- Hỗ trợ nội bộ

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireUse(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền dùng chức năng công việc và báo cáo.');
  }

  private async loadReportOr404(id: string): Promise<ReportWithDetail> {
    const rid = parseInput(zUuid, id);
    const row = await this.prisma.periodicReport.findUnique({ where: { id: rid }, include: REPORT_DETAIL_INCLUDE });
    if (!row) throw new NotFoundException('Không tìm thấy kỳ báo cáo định kỳ.');
    return row;
  }

  private isRecipient(report: ReportWithDetail, userId: string): boolean {
    return report.recipients.some((r) => r.userId === userId);
  }

  private async visibleReport(me: UserContext, id: string): Promise<ReportWithDetail> {
    const report = await this.loadReportOr404(id);
    const allowed =
      report.authorId === me.userId ||
      this.isRecipient(report, me.userId) ||
      can(me, 'BAO_CAO_XEM_TAT_CA', null);
    if (!allowed) throw new NotFoundException('Không tìm thấy kỳ báo cáo định kỳ.');
    return report;
  }

  private assertReviewer(report: ReportWithDetail, me: UserContext, message: string): void {
    if (report.authorId === me.userId) throw new ForbiddenException('Người lập không tự xác nhận đã xem hoặc trả lại báo cáo của chính mình.');
    if (!this.isRecipient(report, me.userId) && !can(me, 'BAO_CAO_XEM_TAT_CA', null)) {
      throw new ForbiddenException(message);
    }
  }

  private async mergeDraftData(
    report: ReportWithDetail,
    input: z.infer<typeof SaveDraftInput>,
  ): Promise<{ manual: Record<string, string>; plan: StoredPlanItem[]; selectedPhotoIds: string[] }> {
    const sectionsById = new Map(report.template.sections.map((s) => [s.id, s]));
    const manual = normalizeManualRecord(report.manualContent);

    if (input.noiDungVietTay !== undefined) {
      const entries = Array.isArray(input.noiDungVietTay)
        ? input.noiDungVietTay.map((e) => [e.phanId, e.noiDung] as const)
        : Object.entries(input.noiDungVietTay);
      for (const [phanId, content] of entries) {
        const sec = sectionsById.get(phanId);
        if (!sec || sec.kind !== 'VIET_TAY') {
          throw new BadRequestException('Phần viết tay không thuộc mẫu của báo cáo này.');
        }
        manual[phanId] = content;
      }
    }

    let plan = normalizePlanItems(report.nextPlanItems);
    if (input.keHoachKySau !== undefined) {
      const existingById = new Map(plan.map((item) => [item.id, item]));
      const next: StoredPlanItem[] = [];
      const assigneeIds = [...new Set(input.keHoachKySau.map((i) => i.nguoiThucHienId))];
      if (assigneeIds.length > 0) {
        const users = await this.prisma.user.findMany({
          where: { id: { in: assigneeIds }, active: true, external: false },
          select: { id: true, employee: { select: { status: true } } },
        });
        const valid = new Set(users.filter((u) => u.employee?.status !== 'DA_NGHI').map((u) => u.id));
        for (const uid of assigneeIds) {
          if (!valid.has(uid)) throw new BadRequestException('Người thực hiện trong kế hoạch kỳ sau phải là người nội bộ đang làm việc.');
        }
      }
      for (const item of input.keHoachKySau) {
        const sec = sectionsById.get(item.phanId);
        if (!sec || sec.kind !== 'KE_HOACH_KY_SAU') {
          throw new BadRequestException('Dòng kế hoạch kỳ sau không thuộc phần kế hoạch của mẫu báo cáo.');
        }
        if (!parseDue(item.han)) {
          throw new BadRequestException(`Hạn "${item.han}" của dòng kế hoạch không hợp lệ (cần YYYY-MM-DD hoặc ISO).`);
        }
        if (item.duAnId) {
          const proj = await this.prisma.project.findUnique({ where: { id: item.duAnId }, select: { id: true } });
          if (!proj) throw new BadRequestException('Không tìm thấy dự án gắn với dòng kế hoạch kỳ sau.');
        }
        const id = item.id ?? randomUUID();
        const prev = existingById.get(id);
        next.push({
          id,
          phanId: item.phanId,
          tieuDe: item.tieuDe,
          ...(item.moTa ? { moTa: item.moTa } : {}),
          nguoiThucHienId: item.nguoiThucHienId,
          han: item.han,
          ...(item.uuTien ? { uuTien: item.uuTien } : {}),
          ...(item.duAnId ? { duAnId: item.duAnId } : {}),
          viecDaTaoId: prev?.viecDaTaoId ?? null,
        });
      }
      plan = next;
    }

    let selectedPhotoIds = normalizeSelectedPhotoIds(report.selectedPhotoIds);
    if (input.anhTieuBieuIds !== undefined) {
      const uniqueIds = [...new Set(input.anhTieuBieuIds)];
      if (uniqueIds.length > 0 && report.projectId) {
        const validPhotos = await this.prisma.attachment.findMany({
          where: {
            id: { in: uniqueIds },
            projectId: report.projectId,
            entityType: 'SiteDiary',
            mimeType: { startsWith: 'image/' },
          },
          select: { id: true },
        });
        const validSet = new Set(validPhotos.map((p) => p.id));
        for (const pid of uniqueIds) {
          if (!validSet.has(pid)) {
            throw new BadRequestException('Ảnh tiêu biểu được chọn phải là ảnh đính kèm nhật ký thuộc đúng dự án này.');
          }
        }
      }
      selectedPhotoIds = uniqueIds;
    }

    return { manual, plan, selectedPhotoIds };
  }

  private taskReceptionFromReport(
    assigner: UserContext,
    assigneeId: string,
    projectId: string | null,
    assigneeManagerUserId: string | null,
    assigneeOrgUnitId: string | null,
    headedUnitIds: readonly string[],
    config: GiaoViecConfig,
    now: Date,
  ) {
    if (assigner.userId === assigneeId) {
      return {
        status: 'DA_NHAN' as const,
        acceptedAt: now,
        needsResultApproval: false,
        note: 'Tạo từ kế hoạch kỳ sau của báo cáo định kỳ. Tự giao, đã nhận.',
      };
    }
    let auto = false;
    if (config.tuNhanKhiQuanLyGiao) {
      if (assigneeManagerUserId === assigner.userId) auto = true;
      if (projectId && commandsProject(assigner, projectId)) auto = true;
      if (assigneeOrgUnitId && headedUnitIds.includes(assigneeOrgUnitId)) auto = true;
    }
    if (auto) {
      return {
        status: 'DA_NHAN' as const,
        acceptedAt: now,
        needsResultApproval: true,
        note: 'Tạo từ kế hoạch kỳ sau của báo cáo định kỳ. Quản lý giao, việc được nhận ngay.',
      };
    }
    return {
      status: 'CHO_NHAN' as const,
      acceptedAt: null,
      needsResultApproval: true,
      note: 'Tạo từ kế hoạch kỳ sau của báo cáo định kỳ.',
    };
  }

  /** Khối tham khảo đơn vị (docs/53 mục 4.7): phần viết tay của báo cáo cá nhân đã nộp trong cùng đơn vị (gồm đơn vị con) cùng kỳ. */
  private async unitReferenceBlock(report: ReportWithDetail) {
    if (report.subjectType !== 'DON_VI' || !report.orgUnitId) return [];
    const unitIds = await descendantOrgUnitIds(this.prisma, [report.orgUnitId]);
    const memberReports = await this.prisma.periodicReport.findMany({
      where: {
        subjectType: 'CA_NHAN',
        orgUnitId: { in: unitIds },
        status: { in: [...SUBMITTED_REPORT_STATUSES] },
        periodFrom: { lte: report.periodTo },
        periodTo: { gte: report.periodFrom },
      },
      include: {
        template: { include: { sections: { where: { kind: 'VIET_TAY' }, orderBy: { sortOrder: 'asc' } } } },
      },
      orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
      take: 200,
    });
    if (memberReports.length === 0) return [];
    const authors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(memberReports.map((r) => r.authorId))] } },
      select: { id: true, fullName: true },
    });
    const nameOf = new Map(authors.map((u) => [u.id, u.fullName]));
    return memberReports.map((r) => {
      const manual = normalizeManualRecord(r.manualContent);
      return {
        baoCaoId: r.id,
        nguoiLapId: r.authorId,
        nguoiLap: nameOf.get(r.authorId) ?? '',
        maMau: r.template.code,
        tenMau: r.template.name,
        maKy: r.periodKey,
        nopLuc: r.submittedAt,
        nopTre: r.late,
        phanVietTay: r.template.sections.map((s) => ({
          phanId: s.id,
          tieuDe: s.title,
          noiDung: manual[s.id] ?? '',
        })),
      };
    });
  }

  private async subjectLabels(items: readonly { subjectType: string; subjectId: string }[]): Promise<Map<string, string>> {
    const userIds = [...new Set(items.filter((i) => i.subjectType === 'CA_NHAN').map((i) => i.subjectId))];
    const unitIds = [...new Set(items.filter((i) => i.subjectType === 'DON_VI').map((i) => i.subjectId))];
    const projIds = [...new Set(items.filter((i) => i.subjectType === 'DU_AN').map((i) => i.subjectId))];
    const [users, units, projects] = await Promise.all([
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : [],
      unitIds.length ? this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, name: true } }) : [],
      projIds.length ? this.prisma.project.findMany({ where: { id: { in: projIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    const map = new Map<string, string>();
    for (const u of users) map.set(`CA_NHAN:${u.id}`, u.fullName);
    for (const o of units) map.set(`DON_VI:${o.id}`, `${o.code} — ${o.name}`);
    for (const p of projects) map.set(`DU_AN:${p.id}`, `${p.code} — ${p.name}`);
    return map;
  }

  private async presentList(
    rows: (Prisma.PeriodicReportGetPayload<{ include: { template: { select: { id: true; code: true; name: true; cycle: true } }; _count: { select: { comments: true } } } }>)[],
    now: Date,
  ) {
    const authorIds = [...new Set(rows.map((r) => r.authorId))];
    const [authors, labels] = await Promise.all([
      authorIds.length ? this.prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, fullName: true } }) : [],
      this.subjectLabels(rows),
    ]);
    const nameOf = new Map(authors.map((u) => [u.id, u.fullName]));
    return rows.map((r) => {
      const editable = EDITABLE_STATUSES.has(r.status);
      return {
        id: r.id,
        mauId: r.templateId,
        maMau: r.template.code,
        tenMau: r.template.name,
        chuKy: r.template.cycle,
        maKy: r.periodKey,
        tuNgay: iso(r.periodFrom),
        denNgay: iso(r.periodTo),
        doiTuong: r.subjectType,
        doiTuongId: r.subjectId,
        tenDoiTuong: labels.get(`${r.subjectType}:${r.subjectId}`) ?? '',
        duAnId: r.projectId,
        donViId: r.orgUnitId,
        nguoiLapId: r.authorId,
        nguoiLap: nameOf.get(r.authorId) ?? '',
        hanNop: r.dueAt,
        trangThai: r.status,
        nopLuc: r.submittedAt,
        nopLanDauLuc: r.firstSubmittedAt,
        nopTre: r.late,
        quaHanChuaNop: editable && now.getTime() > r.dueAt.getTime(),
        xemLuc: r.viewedAt,
        duyetGuiLuc: r.approvedForSendAt,
        guiLuc: r.sentAt,
        noiGui: r.sentTo,
        kenhGui: r.sentChannel,
        soLanTraLai: r.returnCount,
        soNhanXet: r._count.comments,
      };
    });
  }

  private async presentDetail(me: UserContext, report: ReportWithDetail) {
    const editable = EDITABLE_STATUSES.has(report.status);
    const selectedPhotoIds = normalizeSelectedPhotoIds(report.selectedPhotoIds);
    let rawSnapshot: AutoSectionsSnapshot | null;
    if (editable) {
      const sectionSpecs: SectionSpec[] = report.template.sections.map((s) => ({
        id: s.id,
        kind: s.kind as ReportSectionKindName,
        title: s.title,
        config: s.config,
      }));
      rawSnapshot = await computeAutoSections(this.prisma, me, {
        subjectType: report.subjectType as PeriodicReportSubjectName,
        subjectId: report.subjectId,
        projectId: report.projectId,
        orgUnitId: report.orgUnitId,
        from: report.periodFrom,
        to: report.periodTo,
        periodKey: report.periodKey,
        selectedPhotoIds,
        sections: sectionSpecs,
        calculatedAt: new Date(),
      });
    } else {
      rawSnapshot = parseSnapshot(report.autoSnapshot);
    }

    const maskedSnapshot = redactAutoSections(rawSnapshot, me, report.projectId);
    const manual = normalizeManualRecord(report.manualContent);
    const plan = normalizePlanItems(report.nextPlanItems);

    const userIds = [
      report.authorId,
      ...(report.viewedById ? [report.viewedById] : []),
      ...(report.returnedById ? [report.returnedById] : []),
      ...(report.approvedForSendById ? [report.approvedForSendById] : []),
      ...(report.sentById ? [report.sentById] : []),
      ...report.recipients.map((r) => r.userId),
      ...report.comments.map((c) => c.authorId),
      ...plan.map((p) => p.nguoiThucHienId),
    ];
    const [users, labels, thamKhaoDonVi, ownerPortalOn] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, fullName: true } }),
      this.subjectLabels([{ subjectType: report.subjectType, subjectId: report.subjectId }]),
      this.unitReferenceBlock(report),
      report.projectId ? ownerReportsEnabled(this.prisma, report.projectId) : Promise.resolve(false),
    ]);
    const nameOf = new Map(users.map((u) => [u.id, u.fullName]));
    const person = (uid: string | null) => (uid ? { id: uid, hoTen: nameOf.get(uid) ?? '' } : null);

    const isAuthor = report.authorId === me.userId;
    const isReviewer = !isAuthor && (this.isRecipient(report, me.userId) || can(me, 'BAO_CAO_XEM_TAT_CA', null));
    const canReviewNow = isReviewer && (report.status === 'DA_NOP' || report.status === 'DA_XEM');
    const canReturnNow = isReviewer && (report.status === 'DA_NOP' || report.status === 'DA_XEM' || report.status === 'DA_DUYET_GUI');
    const canSendNow =
      report.status === 'DA_DUYET_GUI' &&
      (isAuthor || this.isRecipient(report, me.userId) || can(me, 'BAO_CAO_XEM_TAT_CA', null));

    const sentFileRow = report.sentFileId ? report.files.find((f) => f.id === report.sentFileId) ?? null : null;

    return {
      id: report.id,
      mauId: report.templateId,
      maMau: report.template.code,
      tenMau: report.template.name,
      chuKy: report.template.cycle,
      maKy: report.periodKey,
      tuNgay: iso(report.periodFrom),
      denNgay: iso(report.periodTo),
      doiTuong: report.subjectType,
      doiTuongId: report.subjectId,
      tenDoiTuong: labels.get(`${report.subjectType}:${report.subjectId}`) ?? '',
      duAnId: report.projectId,
      donViId: report.orgUnitId,
      nguoiLap: person(report.authorId),
      hanNop: report.dueAt,
      trangThai: report.status,
      nopLuc: report.submittedAt,
      nopLanDauLuc: report.firstSubmittedAt,
      nopTre: report.late,
      tinhSoLieuLuc: maskedSnapshot?.tinhLuc ?? report.autoCalculatedAt?.toISOString() ?? null,
      daChupSoLieu: !editable && Boolean(report.autoSnapshot),
      anhTieuBieuIds: selectedPhotoIds,
      nguoiXem: person(report.viewedById),
      xemLuc: report.viewedAt,
      nguoiDuyetGui: person(report.approvedForSendById),
      duyetGuiLuc: report.approvedForSendAt,
      ghiChuDuyetGui: report.approvedForSendNote,
      nguoiGui: person(report.sentById),
      guiLuc: report.sentAt,
      noiGui: report.sentTo,
      kenhGui: report.sentChannel,
      ghiChuGui: report.sentNote,
      tomTat: rowHasSummary(report)
        ? { vanBan: report.summaryDraft, nguon: report.summarySource, suaLuc: report.summaryEditedAt, daGui: false }
        : null,
      tepGui: sentFileRow
        ? {
            id: sentFileRow.id,
            tepDinhKemId: report.sentAttachmentId,
            tenTep: sentFileRow.fileName,
            loaiTep: sentFileRow.mimeType,
            kichThuoc: sentFileRow.size,
            sha256: sentFileRow.sha256,
            taiLuc: sentFileRow.createdAt,
            duongDanTai: `/bao-cao-dinh-ky/${report.id}/tep/${sentFileRow.id}`,
          }
        : null,
      coMoBaoCaoChoChuDauTu: ownerPortalOn,
      lyDoTraLai: report.returnReason,
      nguoiTraLai: person(report.returnedById),
      traLaiLuc: report.returnedAt,
      soLanTraLai: report.returnCount,
      phan: report.template.sections.map((sec) => ({
        id: sec.id,
        thuTu: sec.sortOrder,
        loai: sec.kind,
        tieuDe: sec.title,
        goiY: sec.prompt,
        batBuoc: sec.required,
        cauHinh: sec.config,
        duLieuTuDong: maskedSnapshot?.phan[sec.id] ?? null,
        noiDungVietTay: sec.kind === 'VIET_TAY' ? (manual[sec.id] ?? '') : undefined,
        keHoachKySau:
          sec.kind === 'KE_HOACH_KY_SAU'
            ? plan
                .filter((p) => p.phanId === sec.id)
                .map((p) => ({
                  ...p,
                  nguoiThucHien: nameOf.get(p.nguoiThucHienId) ?? '',
                }))
            : undefined,
      })),
      nguoiNhan: report.recipients.map((r) => ({
        nguoiDungId: r.userId,
        hoTen: nameOf.get(r.userId) ?? '',
        xemLuc: r.viewedAt,
      })),
      nhanXet: report.comments.map((c) => ({
        id: c.id,
        loai: c.kind,
        nguoi: person(c.authorId),
        noiDung: c.content,
        luc: c.createdAt,
      })),
      tep: report.files.map((f) => ({
        id: f.id,
        tenTep: f.fileName,
        loaiTep: f.mimeType,
        kichThuoc: f.size,
        sha256: f.sha256,
        taiLuc: f.createdAt,
        duongDanTai: `/bao-cao-dinh-ky/${report.id}/tep/${f.id}`,
      })),
      thamKhaoDonVi,
      coTheSua: isAuthor && editable,
      coTheNop: isAuthor && editable,
      coTheXem: canReviewNow,
      coTheDuyetGui: canReviewNow,
      coTheGui: canSendNow,
      coTheTraLai: canReturnNow,
    };
  }

  private presentTemplate(
    row: Prisma.ReportTemplateGetPayload<{ include: { sections: true } }>,
    reportCount: number,
  ) {
    return {
      id: row.id,
      ma: row.code,
      ten: row.name,
      doiTuong: row.subjectType,
      chuKy: row.cycle,
      hanNgayTrongKy: row.dueDay,
      hanGio: row.dueTime,
      ngayChoXem: row.reviewWaitDays,
      apCho: parseAppliesTo(row.appliesTo),
      nguoiNhan: parseRecipients(row.recipients),
      dangBat: row.enabled,
      soKyDaTao: reportCount,
      phan: row.sections.map((sec) => ({
        id: sec.id,
        thuTu: sec.sortOrder,
        loai: sec.kind,
        tieuDe: sec.title,
        goiY: sec.prompt,
        batBuoc: sec.required,
        cauHinh: sec.config,
      })),
    };
  }
}

function rowHasSummary(report: { summaryDraft: string | null }): boolean {
  return Boolean(report.summaryDraft && report.summaryDraft.trim());
}

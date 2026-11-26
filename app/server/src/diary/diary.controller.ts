// M2, PL-01 (docs/41): nhật ký thi công — dữ liệu, API và mẫu trường bắt buộc theo dự án (việc M2-1).
// Xác nhận, đính chính, sự việc, lệnh dừng, lũy kế khối lượng làm ở việc M2-2.
// Mọi truy vấn đi qua lớp lọc phạm vi dự án dùng chung; nhật ký không chứa đơn giá.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { DiaryShift, DiaryStatus } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { parseChainage } from '../wbs/chainage.js';
import { DEFAULT_REQUIRED_FIELDS, DIARY_FIELDS, DIARY_TEMPLATE_STATUS, isDiaryField, missingRequiredFields } from './diary-template.js';

/** Khối lượng, số lượng: chuỗi thập phân (không nhận số thực), không âm, lưu Decimal 4 chữ số lẻ như BOQ. */
const zQuantity = z.string().transform((value, ctx) => {
  const scaled = parseQuantity(value);
  if (scaled === null || scaled < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số không âm, gửi dạng chuỗi (ví dụ "12.5").' });
    return z.NEVER;
  }
  return formatQuantity(scaled);
});

const zChainage = z
  .string()
  .transform((value, ctx) => {
    const metres = parseChainage(value);
    if (metres === null) {
      ctx.addIssue({ code: 'custom', message: 'Lý trình phải có dạng Km1+250.' });
      return z.NEVER;
    }
    return metres;
  })
  .nullable()
  .optional();

const zText = z.string().trim().min(1);
const zOptionalText = z.string().trim().nullable().optional();

const WorkLineInput = z.object({
  hangMucId: zUuid.nullable().optional(),
  /** Khóa ổn định của dòng BOQ (lineKey); cần nhật ký gắn hợp đồng. */
  dongBoqKey: zUuid.nullable().optional(),
  viTri: zOptionalText,
  lyTrinhTu: zChainage,
  lyTrinhDen: zChainage,
  moTa: zText,
  khoiLuong: zQuantity.nullable().optional(),
  donVi: zOptionalText,
});

const ResourceInput = z.object({
  ten: zText,
  soLuong: zQuantity,
  donVi: zOptionalText,
  /** Đơn vị thi công: để trống = 368; có = thầu phụ trong danh mục đối tác. */
  donViThiCongId: zUuid.nullable().optional(),
});

const MaterialInput = z.object({ ten: zText, soLuong: zQuantity, donVi: zOptionalText, lo: zOptionalText });

const contentFields = {
  hopDongId: zUuid.nullable().optional(),
  thoiTiet: z.object({ sang: zOptionalText, chieu: zOptionalText, dem: zOptionalText }).optional(),
  ghiChu: zOptionalText,
  congViec: z.array(WorkLineInput).max(500).default([]),
  nhanLuc: z.array(ResourceInput).max(200).default([]),
  thietBi: z.array(ResourceInput).max(200).default([]),
  vatTu: z.array(MaterialInput).max(200).default([]),
};

const CreateInput = z.object({
  /** Khóa đồng bộ do máy khách sinh (ví dụ UUID); gửi lại cùng khóa không tạo nhật ký mới. */
  khoaDongBo: z.string().min(8).max(100),
  ngay: zDate,
  ca: z.enum(Object.values(DiaryShift) as [DiaryShift, ...DiaryShift[]]),
  ...contentFields,
});
const UpdateInput = z.object(contentFields);
type Content = z.infer<typeof UpdateInput>;

const TemplateInput = z.object({
  truongBatBuoc: z.array(z.string().refine(isDiaryField, 'Trường không có trong danh sách trường của nhật ký.')),
  canCu: zOptionalText,
});

const DETAIL = {
  workLines: { orderBy: { sortOrder: 'asc' } },
  resources: { orderBy: { sortOrder: 'asc' } },
  materials: { orderBy: { sortOrder: 'asc' } },
} as const;

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

@Controller()
export class DiaryController {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ Mẫu trường bắt buộc (PL-01)

  @Get('du-an/:projectId/nhat-ky/mau')
  async getTemplate(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const template = await scoped.siteDiaryTemplate.findUnique({ where: { projectId } });
    return this.templateView(template);
  }

  @Put('du-an/:projectId/nhat-ky/mau')
  async putTemplate(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAT_KY_MAU_SUA', projectId);
    const input = parseInput(TemplateInput, body);
    const requiredFields = [...new Set(input.truongBatBuoc)];
    return scoped.$transaction(async (tx) => {
      const before = await tx.siteDiaryTemplate.findUnique({ where: { projectId } });
      const data = { requiredFields, basis: input.canCu ?? null, updatedById: me.userId };
      const after = before
        ? await tx.siteDiaryTemplate.update({ where: { projectId }, data })
        : await tx.siteDiaryTemplate.create({ data: { ...data, projectId } });
      await writeAudit(tx, { entityType: 'SiteDiaryTemplate', entityId: after.id, action: before ? 'SUA' : 'TAO', projectId, userId: me.userId, before, after });
      return this.templateView(after);
    });
  }

  // ------------------------------------------------------------ Nhật ký ngày

  /** Nháp chỉ người lập thấy; nhật ký đã gửi thì mọi người trong phạm vi dự án thấy. */
  @Get('du-an/:projectId/nhat-ky')
  async list(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('tuNgay') from?: string,
    @Query('denNgay') to?: string,
    @Query('trangThai') status?: string,
    @Query('cuaToi') mine?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const range = parseInput(z.object({ tuNgay: zDate.optional(), denNgay: zDate.optional() }), { tuNgay: from || undefined, denNgay: to || undefined });
    const statusFilter = status && (Object.values(DiaryStatus) as string[]).includes(status) ? (status as DiaryStatus) : null;
    const rows = await scoped.siteDiary.findMany({
      where: {
        projectId,
        ...(range.tuNgay || range.denNgay ? { date: { gte: range.tuNgay, lte: range.denNgay } } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(mine === 'true' ? { authorId: me.userId } : { OR: [{ authorId: me.userId }, { status: { not: 'NHAP' } }] }),
      },
      include: { _count: { select: { workLines: true, resources: true, materials: true } } },
      orderBy: [{ date: 'desc' }, { shift: 'asc' }, { createdAt: 'asc' }],
    });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId))] } }, select: { id: true, fullName: true } });
    const nameOf = new Map(authors.map((a) => [a.id, a.fullName]));
    return rows.map(({ _count, ...r }) => ({ ...r, nguoiLap: nameOf.get(r.authorId) ?? null, soDong: { congViec: _count.workLines, nhanLucThietBi: _count.resources, vatTu: _count.materials } }));
  }

  @Post('du-an/:projectId/nhat-ky')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const input = parseInput(CreateInput, body);

    // Gửi lại cùng khóa đồng bộ (máy khách gửi lại sau khi mất mạng): trả nhật ký đã có, không tạo bản mới.
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;

    if (input.ngay > todayVietnam()) throw new BadRequestException('Không lập nhật ký cho ngày chưa đến.');
    const duplicate = await scoped.siteDiary.findFirst({ where: { projectId, date: input.ngay, shift: input.ca, authorId: me.userId }, select: { id: true } });
    if (duplicate) {
      // Lần gửi lại đến ngay sau khi lần đầu vừa ghi xong: vẫn là cùng khóa đồng bộ, trả bản đã có.
      const justCreated = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
      if (justCreated) return justCreated;
      throw new ConflictException({ message: 'Bạn đã có nhật ký cho ngày và ca này. Hãy mở nhật ký đã có để sửa.', nhatKyDaCoId: duplicate.id });
    }
    const children = await this.childrenData(scoped, projectId, input);
    try {
      return await scoped.$transaction(async (tx) => {
        const diary = await tx.siteDiary.create({
          data: { projectId, date: input.ngay, shift: input.ca, authorId: me.userId, syncKey: input.khoaDongBo, ...this.headerData(input), ...children },
          include: DETAIL,
        });
        await writeAudit(tx, { entityType: 'SiteDiary', entityId: diary.id, action: 'TAO', projectId, userId: me.userId, after: diary });
        return { ...diary, daCo: false };
      });
    } catch (error) {
      // Hai lần gửi cùng khóa đến gần như đồng thời: lần sau vấp khóa duy nhất, trả bản của lần trước.
      const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
      if (again) return again;
      throw error;
    }
  }

  @Get('nhat-ky/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const diary = await this.diaryOr404(scoped, me, id);
    const template = await scoped.siteDiaryTemplate.findUnique({ where: { projectId: diary.projectId } });
    const author = await this.prisma.user.findUnique({ where: { id: diary.authorId }, select: { fullName: true } });
    return { ...diary, nguoiLap: author?.fullName ?? null, thieuTruongBatBuoc: missingRequiredFields(template?.requiredFields ?? DEFAULT_REQUIRED_FIELDS, diary) };
  }

  /** Sửa nháp: chỉ người lập, chỉ khi còn ở trạng thái NHAP. Thay toàn bộ nội dung. */
  @Put('nhat-ky/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    const input = parseInput(UpdateInput, body);
    const children = await this.childrenData(scoped, before.projectId, input);
    return scoped.$transaction(async (tx) => {
      await tx.siteDiaryWorkLine.deleteMany({ where: { diaryId: id } });
      await tx.siteDiaryResource.deleteMany({ where: { diaryId: id } });
      await tx.siteDiaryMaterial.deleteMany({ where: { diaryId: id } });
      const after = await tx.siteDiary.update({ where: { id }, data: { ...this.headerData(input), ...children }, include: DETAIL });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  @Delete('nhat-ky/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    return scoped.$transaction(async (tx) => {
      await tx.siteDiary.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'XOA_NHAP', projectId: before.projectId, userId: me.userId, before });
      return { daXoa: true };
    });
  }

  /** PL-01: gửi xác nhận. Thiếu trường bắt buộc theo mẫu của dự án thì không gửi được. */
  @Post('nhat-ky/:id/gui-xac-nhan')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownDraft(scoped, me, id);
    const template = await scoped.siteDiaryTemplate.findUnique({ where: { projectId: before.projectId } });
    const missing = missingRequiredFields(template?.requiredFields ?? DEFAULT_REQUIRED_FIELDS, before);
    if (missing.length) {
      throw new BadRequestException({ message: 'Nhật ký còn thiếu trường bắt buộc theo mẫu của dự án (PL-01), chưa gửi xác nhận được.', chiTiet: missing });
    }
    return scoped.$transaction(async (tx) => {
      const after = await tx.siteDiary.update({ where: { id }, data: { status: 'CHO_XAC_NHAN', submittedAt: new Date() }, include: DETAIL });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'GUI_XAC_NHAN', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: after.status } });
      return after;
    });
  }

  // ------------------------------------------------------------ Hàm dùng chung

  private templateView(template: { requiredFields: string[]; basis: string | null } | null) {
    return {
      truongBatBuoc: template ? template.requiredFields.filter(isDiaryField) : [...DEFAULT_REQUIRED_FIELDS],
      laMacDinh: !template,
      canCu: template?.basis ?? null,
      // Bộ mặc định chưa đối chiếu văn bản gốc; không khẳng định là đúng mẫu nhà nước.
      trangThaiDoiChieu: DIARY_TEMPLATE_STATUS,
      cacTruong: Object.entries(DIARY_FIELDS).map(([ma, ten]) => ({ ma, ten })),
    };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  /** Nhật ký trong phạm vi dự án của người dùng; nháp của người khác coi như không có. */
  private async diaryOr404(scoped: ScopedPrisma, me: UserContext, id: string) {
    const diary = zUuid.safeParse(id).success ? await scoped.siteDiary.findUnique({ where: { id }, include: DETAIL }) : null;
    if (!diary || (diary.status === 'NHAP' && diary.authorId !== me.userId)) throw new NotFoundException('Không tìm thấy nhật ký.');
    return diary;
  }

  private async ownDraft(scoped: ScopedPrisma, me: UserContext, id: string) {
    const diary = await this.diaryOr404(scoped, me, id);
    requirePermission(me, 'NHAT_KY_LAP', diary.projectId);
    if (diary.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được sửa nhật ký của mình.');
    if (diary.status !== 'NHAP') throw new ConflictException('Nhật ký đã gửi xác nhận nên không sửa đè được.');
    return diary;
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    // Tra không qua lớp lọc để phát hiện khóa trùng của người khác, nhưng chỉ trả nội dung khi đúng người lập.
    const existing = await this.prisma.siteDiary.findUnique({ where: { syncKey }, select: { id: true, authorId: true, projectId: true } });
    if (!existing) return null;
    if (existing.authorId !== me.userId || existing.projectId !== projectId) throw new ConflictException('Khóa đồng bộ đã được dùng cho một nhật ký khác.');
    const diary = await scoped.siteDiary.findUniqueOrThrow({ where: { id: existing.id }, include: DETAIL });
    return { ...diary, daCo: true };
  }

  private headerData(input: Content) {
    return {
      contractId: input.hopDongId ?? null,
      weatherMorning: input.thoiTiet?.sang || null,
      weatherAfternoon: input.thoiTiet?.chieu || null,
      weatherNight: input.thoiTiet?.dem || null,
      generalNote: input.ghiChu || null,
    };
  }

  /** Kiểm tra các tham chiếu (hợp đồng, hạng mục, dòng BOQ, đơn vị thi công) rồi dựng dữ liệu các dòng con. */
  private async childrenData(scoped: ScopedPrisma, projectId: string, input: Content) {
    if (input.hopDongId) {
      const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId }, select: { projectId: true } });
      if (!contract || contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    }
    const wbsIds = [...new Set(input.congViec.map((l) => l.hangMucId).filter((v): v is string => Boolean(v)))];
    if (wbsIds.length) {
      const found = await scoped.wbsNode.count({ where: { projectId, id: { in: wbsIds } } });
      if (found !== wbsIds.length) throw new BadRequestException('Có hạng mục không thuộc dự án này.');
    }
    const lineKeys = [...new Set(input.congViec.map((l) => l.dongBoqKey).filter((v): v is string => Boolean(v)))];
    if (lineKeys.length) {
      if (!input.hopDongId) throw new BadRequestException('Chọn dòng BOQ thì nhật ký phải gắn hợp đồng.');
      const found = await scoped.boqLine.findMany({ where: { contractId: input.hopDongId, lineKey: { in: lineKeys } }, select: { lineKey: true }, distinct: ['lineKey'] });
      if (found.length !== lineKeys.length) throw new BadRequestException('Có dòng BOQ không thuộc hợp đồng của nhật ký.');
    }
    const partnerIds = [...new Set([...input.nhanLuc, ...input.thietBi].map((r) => r.donViThiCongId).filter((v): v is string => Boolean(v)))];
    if (partnerIds.length) {
      const found = await this.prisma.partner.count({ where: { id: { in: partnerIds }, mergedIntoId: null } });
      if (found !== partnerIds.length) throw new BadRequestException('Có đơn vị thi công không có trong danh mục đối tác.');
    }
    for (const l of input.congViec) {
      if (l.lyTrinhTu != null && l.lyTrinhDen != null && l.lyTrinhDen < l.lyTrinhTu) throw new BadRequestException('Lý trình đến phải sau lý trình từ.');
    }
    const resource = (kind: 'NHAN_LUC' | 'THIET_BI') => (r: z.infer<typeof ResourceInput>, i: number) => ({
      projectId, kind, name: r.ten, quantity: r.soLuong, unit: r.donVi || null, partnerId: r.donViThiCongId ?? null, sortOrder: i,
    });
    return {
      workLines: {
        create: input.congViec.map((l, i) => ({
          projectId,
          wbsNodeId: l.hangMucId ?? null,
          boqLineKey: l.dongBoqKey ?? null,
          location: l.viTri || null,
          chainageFromM: l.lyTrinhTu ?? null,
          chainageToM: l.lyTrinhDen ?? null,
          description: l.moTa,
          quantity: l.khoiLuong ?? null,
          unit: l.donVi || null,
          sortOrder: i,
        })),
      },
      resources: { create: [...input.nhanLuc.map(resource('NHAN_LUC')), ...input.thietBi.map(resource('THIET_BI'))] },
      materials: { create: input.vatTu.map((m, i) => ({ projectId, name: m.ten, quantity: m.soLuong, unit: m.donVi || null, lotNumber: m.lo || null, sortOrder: i })) },
    };
  }
}

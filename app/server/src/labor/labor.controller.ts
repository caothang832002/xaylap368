// M13-1 (docs/49 mục 3.1, 3.4 cấu hình, 4.11, 5): danh mục nhân công — tổ đội, công nhân, đơn giá công nội bộ, cấu hình chamCong.
// - Danh mục toàn công ty. Xem: người có một trong các quyền chấm công, danh mục nhân công, đơn giá nội bộ, máy, điều phối ở ít nhất
//   một dự án. Lọc "chỉ tổ, người đang hoặc sắp điều động về dự án mình" cần bảng điều động (việc M13-8) — trước đó thấy cả danh mục
//   (không có số tiền, không có dữ liệu định danh).
// - Công nhân KHÔNG có số căn cước, số tài khoản, số điện thoại (CLAUDE.md; PL-17): đầu vào từ chối trường lạ, đầu ra không có.
// - Đơn giá công: chỉ người có DON_GIA_NOI_BO_XEM xem, sửa; người khác nhận null (bài kiểm thử bắt buộc 12 của docs/49).
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import type { Permission } from '../access/permissions.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_SHIFT_CONFIG, SHIFT_LEGAL_NOTE, SHIFT_SETTING_KEY, ShiftConfigInput, shiftConfigOf, type ShiftConfig } from './shift-config.js';
import { DEFAULT_LABOR_CONFIG, defaultCostMode, LABOR_SETTING_KEY, LaborConfigInput, laborConfigOf, laborRateAt, type LaborConfig, type RateRow } from './labor-calc.js';

const CATALOG_VIEW_PERMISSIONS: readonly Permission[] = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'DIEU_PHOI_SUA'];

const zCode = z.string().trim().min(1, 'Phải ghi mã.').max(50);
const zName = (message: string) => z.string().trim().min(1, message).max(300);
const zNote = z.string().trim().max(1000).nullable().optional();

const CrewInput = z
  .object({
    ma: zCode,
    ten: zName('Phải ghi tên tổ đội.'),
    loai: z.enum(['CUA_368', 'THAU_PHU', 'KHOAN']),
    doiTacId: zUuid.nullable().optional(),
    toTruongId: zUuid.nullable().optional(),
    cachGhiChiPhi: z.enum(['THEO_CONG', 'KHONG_GHI']).optional(),
    ghiChu: zNote,
  })
  .strict();
const CrewUpdate = CrewInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();

const Certificate = z
  .object({
    loaiMay: z.string().trim().min(1, 'Phải ghi loại máy của chứng chỉ.').max(100),
    so: z.string().trim().max(100).nullable().optional(),
    hetHan: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Hạn chứng chỉ phải có dạng YYYY-MM-DD.').nullable().optional(),
  })
  .strict();

/** `.strict()`: trường lạ (ví dụ số căn cước, số điện thoại) bị từ chối, không lặng lẽ bỏ qua. */
const WorkerInput = z
  .object({
    ma: zCode,
    hoTen: zName('Phải ghi họ tên công nhân.'),
    toDoiId: zUuid.nullable().optional(),
    nghe: z.string().trim().min(1, 'Phải chọn nghề.').max(100),
    bac: z.number().int().min(1).max(10).nullable().optional(),
    loai: z.enum(['BIEN_CHE', 'THOI_VU', 'THAU_PHU']),
    chungChi: z.array(Certificate).max(20).optional(),
    ngayVao: zDate.nullable().optional(),
    ngayNghi: zDate.nullable().optional(),
    ghiChu: zNote,
  })
  .strict();
const WorkerUpdate = WorkerInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();

const RateInput = z
  .object({
    /** Đơn giá riêng một công nhân (ghi đè); khi đó không ghi nghề, bậc. */
    congNhanId: zUuid.nullable().optional(),
    nghe: z.string().trim().min(1).max(100).nullable().optional(),
    bac: z.number().int().min(1).max(10).nullable().optional(),
    tuNgay: zDate,
    soTien: zMoney,
    ghiChu: zNote,
  })
  .strict();

type CrewRow = Awaited<ReturnType<PrismaService['crew']['findUniqueOrThrow']>>;
type WorkerRow = Awaited<ReturnType<PrismaService['worker']['findUniqueOrThrow']>>;
type RateDbRow = Awaited<ReturnType<PrismaService['laborRate']['findUniqueOrThrow']>>;

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002' || (error instanceof Error && /Unique constraint/i.test(error.message));
}

export async function laborConfig(prisma: PrismaService): Promise<LaborConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: LABOR_SETTING_KEY } });
  return laborConfigOf(row?.value);
}

/** GL-2 (docs/59 mục 2): danh mục ca làm việc (AppSetting `caLamViec`), dùng chung cho nhật ký và chấm công. */
export async function shiftConfig(prisma: PrismaService): Promise<ShiftConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: SHIFT_SETTING_KEY } });
  return shiftConfigOf(row?.value);
}

@Controller()
export class LaborController {
  constructor(private readonly prisma: PrismaService) {}

  private requireCatalogView(me: UserContext): void {
    if (!CATALOG_VIEW_PERMISSIONS.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem danh mục nhân công.');
  }

  private requireCatalogEdit(me: UserContext): void {
    if (!canAnywhere(me, 'NHAN_CONG_DANH_MUC_SUA')) throw new ForbiddenException('Bạn không có quyền sửa danh mục nhân công (cần quyền NHAN_CONG_DANH_MUC_SUA).');
  }

  private requireRates(me: UserContext): void {
    if (!canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) throw new ForbiddenException('Bạn không có quyền xem, sửa đơn giá nội bộ (cần quyền DON_GIA_NOI_BO_XEM).');
  }

  // ---------------------------------------------------------------- Cấu hình chamCong

  @Get('cau-hinh-cham-cong')
  async getConfig() {
    return { ...(await laborConfig(this.prisma)), macDinh: DEFAULT_LABOR_CONFIG };
  }

  /** Cấu hình của 368, cần quyền MAY_CAU_HINH toàn công ty (docs/49 mục 5). */
  @Put('cau-hinh-cham-cong')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'MAY_CAU_HINH', null);
    const before = await laborConfig(this.prisma);
    // CC-QR-1: màn hình cũ không gửi anhKhuonMat thì giữ cấu hình đang có, không lặng lẽ tắt.
    const keepFace = body && typeof body === 'object' && !('anhKhuonMat' in body) ? { anhKhuonMat: before.anhKhuonMat } : {};
    const value = parseInput(LaborConfigInput, body && typeof body === 'object' ? { ...body, ...keepFace } : body);
    if (value.phutToiDaMotCa < value.phutMotCong) throw new BadRequestException('Số giờ tối đa một ca không được nhỏ hơn số giờ một công.');
    if (value.anhKhuonMat.bat && value.anhKhuonMat.soNgayLuu === null) throw new BadRequestException('Chưa bật được ảnh khuôn mặt: cần nhập số ngày lưu ảnh (pháp chế 368 chốt, PL-86).');
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: LABOR_SETTING_KEY }, create: { key: LABOR_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: LABOR_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- GL-2: danh mục ca làm việc

  /** Ai đăng nhập cũng đọc được (màn hình nhật ký, chấm công cần danh sách ca). */
  @Get('cau-hinh-ca-lam-viec')
  async getShiftConfig() {
    return { ...(await shiftConfig(this.prisma)), macDinh: DEFAULT_SHIFT_CONFIG, ghiChuPhapLy: SHIFT_LEGAL_NOTE };
  }

  /** Cấu hình của 368, cần quyền MAY_CAU_HINH toàn công ty (như cấu hình chấm công). Không xóa được ca đã có dữ liệu — chỉ ngừng dùng. */
  @Put('cau-hinh-ca-lam-viec')
  async putShiftConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'MAY_CAU_HINH', null);
    const before = await shiftConfig(this.prisma);
    const value = parseInput(ShiftConfigInput, body);
    const codes = new Set(value.danhSach.map((s) => s.ma));
    const [diaries, sheets] = await Promise.all([
      this.prisma.siteDiary.findMany({ where: { shiftCode: { not: null } }, distinct: ['shiftCode'], select: { shiftCode: true } }),
      this.prisma.timesheet.findMany({ where: { shiftCode: { not: null } }, distinct: ['shiftCode'], select: { shiftCode: true } }),
    ]);
    const missing = [...new Set([...diaries, ...sheets].map((r) => r.shiftCode as string))].filter((c) => !codes.has(c));
    if (missing.length) throw new BadRequestException(`Không bỏ được ca đã có nhật ký hoặc thẻ chấm công: ${missing.join(', ')}. Hãy đặt "ngừng dùng" thay vì xóa.`);
    // Đổi ca tương thích làm đổi nghĩa của dữ liệu cũ chưa có mã ca: không cho đổi.
    for (const legacy of ['CA_NGAY', 'CA_DEM'] as const) {
      if (value.danhSach.find((s) => s.tuongThich === legacy)!.ma !== before.danhSach.find((s) => s.tuongThich === legacy)!.ma) {
        throw new BadRequestException(`Không đổi được ca ứng với ${legacy === 'CA_NGAY' ? 'ca ngày' : 'ca đêm'} của dữ liệu cũ.`);
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: SHIFT_SETTING_KEY }, create: { key: SHIFT_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: SHIFT_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Tổ đội

  @Get('to-doi')
  async crews(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    this.requireCatalogView(me);
    const rows = await this.prisma.crew.findMany({ where: all === '1' ? {} : { active: true }, orderBy: { code: 'asc' } });
    return this.crewViews(rows);
  }

  @Get('to-doi/:id')
  async crew(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCatalogView(me);
    const row = await this.crewOr404(id);
    const workers = await this.prisma.worker.findMany({ where: { crewId: id }, orderBy: { code: 'asc' } });
    return { ...(await this.crewViews([row]))[0], congNhan: await this.workerViews(me, workers) };
  }

  @Post('to-doi')
  async createCrew(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCatalogEdit(me);
    const input = parseInput(CrewInput, body);
    await this.checkCrew(input.loai, input.doiTacId ?? null, input.toTruongId ?? null);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.crew.create({
          data: { code: input.ma, name: input.ten, kind: input.loai, partnerId: input.doiTacId ?? null, leaderUserId: input.toTruongId ?? null, costMode: input.cachGhiChiPhi ?? defaultCostMode(input.loai), note: input.ghiChu || null, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'Crew', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
        return row;
      });
      return (await this.crewViews([created]))[0];
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã tổ đội "${input.ma}" đã có.`);
      throw error;
    }
  }

  @Patch('to-doi/:id')
  async updateCrew(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCatalogEdit(me);
    const before = await this.crewOr404(id);
    const input = parseInput(CrewUpdate, body);
    const kind = input.loai ?? before.kind;
    const partnerId = input.doiTacId === undefined ? before.partnerId : input.doiTacId;
    const leaderId = input.toTruongId === undefined ? before.leaderUserId : input.toTruongId;
    await this.checkCrew(kind, partnerId, input.toTruongId === undefined ? null : leaderId);
    if (input.dangDung === false && (await this.prisma.worker.count({ where: { crewId: id, active: true } }))) {
      throw new ConflictException('Tổ đội còn công nhân đang làm; hãy chuyển công nhân sang tổ khác hoặc cho nghỉ trước khi ngừng dùng tổ.');
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.crew.update({
        where: { id },
        data: {
          name: input.ten, kind, partnerId, leaderUserId: leaderId,
          // Đổi loại tổ mà không ghi cách ghi chi phí thì lấy mặc định của loại mới (tránh tổ thầu phụ còn "theo công").
          costMode: input.cachGhiChiPhi ?? (input.loai && input.loai !== before.kind ? defaultCostMode(input.loai) : undefined),
          note: input.ghiChu === undefined ? undefined : input.ghiChu || null, active: input.dangDung,
        },
      });
      await writeAudit(tx, { entityType: 'Crew', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    return (await this.crewViews([after]))[0];
  }

  private async crewOr404(id: string): Promise<CrewRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.crew.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy tổ đội.');
    return row;
  }

  /** Tổ thầu phụ phải gắn đối tác vai trò thầu phụ; tổ trưởng (nếu đổi) phải là tài khoản đang dùng, không phải tài khoản ngoài. */
  private async checkCrew(kind: string, partnerId: string | null, leaderId: string | null): Promise<void> {
    const problems: string[] = [];
    if (kind === 'THAU_PHU' && !partnerId) problems.push('Tổ của thầu phụ phải chọn đối tác thầu phụ.');
    if (partnerId) {
      const partner = await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { roles: true } });
      if (!partner) problems.push('Không tìm thấy đối tác.');
      else if (!partner.roles.includes('THAU_PHU')) problems.push('Đối tác của tổ đội phải có vai trò thầu phụ.');
    }
    if (leaderId) {
      const user = await this.prisma.user.findUnique({ where: { id: leaderId }, select: { active: true, external: true } });
      if (!user || !user.active) problems.push('Không tìm thấy tài khoản tổ trưởng đang dùng.');
      else if (user.external) problems.push('Tổ trưởng không được là tài khoản ngoài.');
    }
    if (problems.length) throw new BadRequestException({ message: 'Tổ đội chưa hợp lệ.', chiTiet: problems });
  }

  private async crewViews(rows: readonly CrewRow[]) {
    const partnerIds = [...new Set(rows.map((r) => r.partnerId).filter((x): x is string => Boolean(x)))];
    const leaderIds = [...new Set(rows.map((r) => r.leaderUserId).filter((x): x is string => Boolean(x)))];
    const [partners, leaders, counts] = await Promise.all([
      partnerIds.length ? this.prisma.partner.findMany({ where: { id: { in: partnerIds } }, select: { id: true, name: true } }) : [],
      leaderIds.length ? this.prisma.user.findMany({ where: { id: { in: leaderIds } }, select: { id: true, fullName: true } }) : [],
      rows.length ? this.prisma.worker.groupBy({ by: ['crewId'], where: { crewId: { in: rows.map((r) => r.id) }, active: true }, _count: { _all: true } }) : [],
    ]);
    const partnerName = new Map(partners.map((p) => [p.id, p.name]));
    const leaderName = new Map(leaders.map((u) => [u.id, u.fullName]));
    const count = new Map(counts.map((c) => [c.crewId, c._count._all]));
    return rows.map((r) => ({
      id: r.id, ma: r.code, ten: r.name, loai: r.kind, doiTacId: r.partnerId, tenDoiTac: r.partnerId ? (partnerName.get(r.partnerId) ?? null) : null,
      toTruongId: r.leaderUserId, tenToTruong: r.leaderUserId ? (leaderName.get(r.leaderUserId) ?? null) : null, cachGhiChiPhi: r.costMode, dangDung: r.active,
      soCongNhan: count.get(r.id) ?? 0, ghiChu: r.note,
    }));
  }

  // ---------------------------------------------------------------- Công nhân

  @Get('cong-nhan')
  async workers(@CurrentUser() me: UserContext, @Query('toDoiId') crewId?: string, @Query('nghe') trade?: string, @Query('tim') search?: string, @Query('tatCa') all?: string) {
    this.requireCatalogView(me);
    const q = search?.trim();
    const rows = await this.prisma.worker.findMany({
      where: {
        ...(all === '1' ? {} : { active: true }),
        ...(crewId && zUuid.safeParse(crewId).success ? { crewId } : {}),
        ...(trade ? { trade } : {}),
        ...(q ? { OR: [{ code: { contains: q, mode: 'insensitive' } }, { fullName: { contains: q, mode: 'insensitive' } }] } : {}),
      },
      orderBy: { code: 'asc' },
      take: 5000,
    });
    return this.workerViews(me, rows);
  }

  @Get('cong-nhan/:id')
  async worker(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCatalogView(me);
    return (await this.workerViews(me, [await this.workerOr404(id)]))[0];
  }

  @Post('cong-nhan')
  async createWorker(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCatalogEdit(me);
    const input = parseInput(WorkerInput, body);
    await this.checkWorker(input.nghe, input.toDoiId ?? null, input.ngayVao ?? null, input.ngayNghi ?? null);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.worker.create({
          data: {
            code: input.ma, fullName: input.hoTen, crewId: input.toDoiId ?? null, trade: input.nghe, grade: input.bac ?? null, kind: input.loai,
            startDate: input.ngayVao ?? null, endDate: input.ngayNghi ?? null, active: !input.ngayNghi || input.ngayNghi.getTime() > today().getTime(), note: input.ghiChu || null, createdById: me.userId,
          },
        });
        const chungChi = await replaceMachineCertificates(tx, row.id, input.chungChi ?? [], me.userId);
        await writeAudit(tx, { entityType: 'Worker', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...row, chungChi } });
        return row;
      });
      return (await this.workerViews(me, [created]))[0];
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã công nhân "${input.ma}" đã có.`);
      throw error;
    }
  }

  @Patch('cong-nhan/:id')
  async updateWorker(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCatalogEdit(me);
    const before = await this.workerOr404(id);
    const input = parseInput(WorkerUpdate, body);
    const crewId = input.toDoiId === undefined ? before.crewId : input.toDoiId;
    const startDate = input.ngayVao === undefined ? before.startDate : input.ngayVao;
    const endDate = input.ngayNghi === undefined ? before.endDate : input.ngayNghi;
    // Nghề mới phải có trong danh mục; giữ nguyên nghề cũ thì không kiểm lại (danh mục có thể đã đổi tên sau khi nhập công nhân).
    await this.checkWorker(input.nghe !== undefined && input.nghe !== before.trade ? input.nghe : null, crewId !== before.crewId ? crewId : null, startDate, endDate);
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.worker.update({
        where: { id },
        data: {
          fullName: input.hoTen, crewId, trade: input.nghe, grade: input.bac === undefined ? undefined : input.bac, kind: input.loai,
          startDate, endDate,
          note: input.ghiChu === undefined ? undefined : input.ghiChu || null, active: input.dangDung,
        },
      });
      const chungChi = input.chungChi === undefined ? undefined : await replaceMachineCertificates(tx, id, input.chungChi, me.userId);
      await writeAudit(tx, { entityType: 'Worker', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: { ...row, ...(chungChi ? { chungChi } : {}) } });
      return row;
    });
    return (await this.workerViews(me, [after]))[0];
  }

  private async workerOr404(id: string): Promise<WorkerRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.worker.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy công nhân.');
    return row;
  }

  /** `trade`, `crewId` = null: không kiểm lại phần đó. */
  private async checkWorker(trade: string | null, crewId: string | null, startDate: Date | null, endDate: Date | null): Promise<void> {
    const problems: string[] = [];
    if (trade !== null) {
      const config = await laborConfig(this.prisma);
      if (!config.danhMucNghe.includes(trade)) problems.push(`Nghề "${trade}" chưa có trong danh mục nghề (cấu hình chấm công).`);
    }
    if (crewId) {
      const crew = await this.prisma.crew.findUnique({ where: { id: crewId }, select: { active: true, name: true } });
      if (!crew) problems.push('Không tìm thấy tổ đội.');
      else if (!crew.active) problems.push(`Tổ đội "${crew.name}" đã ngừng dùng.`);
    }
    if (startDate && endDate && endDate.getTime() < startDate.getTime()) problems.push('Ngày nghỉ không được trước ngày vào.');
    if (problems.length) throw new BadRequestException({ message: 'Công nhân chưa hợp lệ.', chiTiet: problems });
  }

  /** Đầu ra công nhân: chỉ các trường của danh mục; đơn giá công hiện hành chỉ có với người có DON_GIA_NOI_BO_XEM. */
  private async workerViews(me: UserContext, rows: readonly WorkerRow[]) {
    const showRates = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const crewIds = [...new Set(rows.map((r) => r.crewId).filter((x): x is string => Boolean(x)))];
    const [crews, rates, certs] = await Promise.all([
      crewIds.length ? this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true, code: true, name: true } }) : [],
      showRates && rows.length ? this.prisma.laborRate.findMany({ where: { OR: [{ workerId: { in: rows.map((r) => r.id) } }, { trade: { in: [...new Set(rows.map((r) => r.trade))] } }] }, orderBy: { createdAt: 'asc' } }) : [],
      // M23-6b: chứng chỉ vận hành máy ghi theo công nhân ở bảng chứng chỉ chung.
      rows.length ? this.prisma.employeeCertificate.findMany({ where: { workerId: { in: rows.map((r) => r.id) }, machineType: { not: null } }, orderBy: { createdAt: 'asc' }, select: { workerId: true, machineType: true, number: true, expiryDate: true } }) : [],
    ]);
    const crewOf = new Map(crews.map((c) => [c.id, c]));
    const at = today();
    return rows.map((r) => {
      const found = showRates ? laborRateAt(rates as RateRow[], r, at) : null;
      return {
        id: r.id, ma: r.code, hoTen: r.fullName, toDoiId: r.crewId, maToDoi: r.crewId ? (crewOf.get(r.crewId)?.code ?? null) : null, tenToDoi: r.crewId ? (crewOf.get(r.crewId)?.name ?? null) : null,
        nghe: r.trade, bac: r.grade, loai: r.kind, chungChi: certs.filter((c) => c.workerId === r.id).map((c) => ({ loaiMay: c.machineType!, so: c.number, hetHan: iso(c.expiryDate) })), ngayVao: iso(r.startDate), ngayNghi: iso(r.endDate), dangDung: r.active,
        coHoSoNhanSu: r.employeeId !== null, ghiChu: r.note,
        duocXemDonGia: showRates, donGiaCongHienHanh: found ? found.rate.amount : null, nguonDonGia: found ? found.source : null,
      };
    });
  }

  // ---------------------------------------------------------------- Đơn giá công nội bộ

  @Get('don-gia-cong')
  async rates(@CurrentUser() me: UserContext, @Query('nghe') trade?: string, @Query('congNhanId') workerId?: string) {
    this.requireRates(me);
    const rows = await this.prisma.laborRate.findMany({
      where: { ...(trade ? { trade } : {}), ...(workerId && zUuid.safeParse(workerId).success ? { workerId } : {}) },
      orderBy: [{ trade: 'asc' }, { grade: 'asc' }, { effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      take: 5000,
    });
    return this.rateViews(rows);
  }

  /** Thêm một dòng đơn giá có hiệu lực từ ngày. Đơn giá không sửa đè: đổi giá thì thêm dòng mới có ngày hiệu lực mới. */
  @Post('don-gia-cong')
  async createRate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireRates(me);
    const input = parseInput(RateInput, body);
    const problems: string[] = [];
    if (Boolean(input.congNhanId) === Boolean(input.nghe)) problems.push('Đơn giá phải ghi hoặc theo nghề (bậc tùy chọn), hoặc riêng một công nhân.');
    if (input.congNhanId && input.bac != null) problems.push('Đơn giá riêng một công nhân không ghi bậc.');
    if (input.soTien <= 0n) problems.push('Đơn giá phải lớn hơn 0.');
    if (input.congNhanId && !(await this.prisma.worker.findUnique({ where: { id: input.congNhanId }, select: { id: true } }))) problems.push('Không tìm thấy công nhân.');
    if (input.nghe && !(await laborConfig(this.prisma)).danhMucNghe.includes(input.nghe)) problems.push(`Nghề "${input.nghe}" chưa có trong danh mục nghề (cấu hình chấm công).`);
    if (problems.length) throw new BadRequestException({ message: 'Đơn giá công chưa hợp lệ.', chiTiet: problems });
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.laborRate.create({
        data: { workerId: input.congNhanId ?? null, trade: input.congNhanId ? null : input.nghe!, grade: input.congNhanId ? null : (input.bac ?? null), effectiveFrom: input.tuNgay, amount: input.soTien, note: input.ghiChu || null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'LaborRate', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return row;
    });
    return (await this.rateViews([created]))[0];
  }

  /** Xóa dòng nhập nhầm: chỉ dòng chưa đến ngày hiệu lực (dòng đã hiệu lực có thể đã dùng để tính chi phí — thêm dòng mới thay vào). */
  @Delete('don-gia-cong/:id')
  async deleteRate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireRates(me);
    const row = zUuid.safeParse(id).success ? await this.prisma.laborRate.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy dòng đơn giá.');
    if (row.effectiveFrom.getTime() <= today().getTime()) throw new ConflictException('Dòng đơn giá đã có hiệu lực nên không xóa được; hãy thêm dòng mới với ngày hiệu lực mới.');
    await this.prisma.$transaction(async (tx) => {
      await tx.laborRate.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'LaborRate', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before: row });
    });
    return { daXoa: true };
  }

  /** Đơn giá công hiệu lực của một công nhân tại ngày (mặc định hôm nay) và nguồn của đơn giá. */
  @Get('cong-nhan/:id/don-gia')
  async workerRate(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') day?: string) {
    this.requireRates(me);
    const worker = await this.workerOr404(id);
    const at = day ? parseInput(zDate, day) : today();
    const rates = await this.prisma.laborRate.findMany({ where: { OR: [{ workerId: id }, { trade: worker.trade }] }, orderBy: { createdAt: 'asc' } });
    const found = laborRateAt(rates, worker, at);
    return { congNhanId: id, ngay: iso(at), donGia: found?.rate.amount ?? null, nguon: found?.source ?? null, dongDonGiaId: found?.rate.id ?? null };
  }

  private async rateViews(rows: readonly RateDbRow[]) {
    const workerIds = [...new Set(rows.map((r) => r.workerId).filter((x): x is string => Boolean(x)))];
    const workers = workerIds.length ? await this.prisma.worker.findMany({ where: { id: { in: workerIds } }, select: { id: true, code: true, fullName: true } }) : [];
    const workerOf = new Map(workers.map((w) => [w.id, w]));
    return rows.map((r) => ({
      id: r.id, congNhanId: r.workerId, maCongNhan: r.workerId ? (workerOf.get(r.workerId)?.code ?? null) : null, tenCongNhan: r.workerId ? (workerOf.get(r.workerId)?.fullName ?? null) : null,
      nghe: r.trade, bac: r.grade, tuNgay: iso(r.effectiveFrom), soTien: r.amount, ghiChu: r.note, ghiLuc: r.createdAt,
    }));
  }
}

/**
 * M23-6b (docs/56 mục 10; docs/49): chứng chỉ vận hành máy nhập ở danh mục công nhân lưu vào bảng chứng chỉ chung (chủ thể công nhân) để
 * PL-54 và PL-67 đọc một nguồn. Thay toàn bộ dòng nhập tay có loại máy của công nhân (không đụng thẻ đã cấp mã QR, chứng chỉ sinh từ đào tạo
 * hay chứng chỉ ở hồ sơ nhân viên). Mã loại: loại đầu tiên có cờ vận hành máy trong cấu hình nhân sự.
 */
async function replaceMachineCertificates(
  tx: Pick<PrismaService, 'employeeCertificate' | 'appSetting'>,
  workerId: string,
  list: readonly { loaiMay: string; so?: string | null; hetHan?: string | null }[],
  userId: string,
) {
  const certType = (await nhanSuConfig(tx)).loaiChungChi.find((t) => t.vanHanhMay)?.ma ?? 'VAN_HANH_MAY';
  await tx.employeeCertificate.deleteMany({ where: { workerId, machineType: { not: null }, source: 'NHAP_TAY', qrToken: null } });
  const out = list.map((c) => ({ loaiMay: c.loaiMay, so: c.so || null, hetHan: c.hetHan || null }));
  for (const c of out) {
    await tx.employeeCertificate.create({
      data: { workerId, certType, machineType: c.loaiMay, number: c.so, expiryDate: c.hetHan ? new Date(`${c.hetHan}T00:00:00.000Z`) : null, source: 'NHAP_TAY', createdById: userId },
    });
  }
  return out;
}

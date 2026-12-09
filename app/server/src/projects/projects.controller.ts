// Dự án và gói thầu. Đọc, ghi qua lớp lọc phạm vi dùng chung (IAM-01, docs/40 mục 5).
import { ExternalAllowed, MOI_TAI_KHOAN_NGOAI } from '../access/external-access.js';
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { unitFilterProjects } from '../access/region-scope.js';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { FundingSource, WorkGrade } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { writeAudit } from '../common/audit.js';
import { DEFAULT_FUNDING_DETAIL_CONFIG, FUNDING_DETAIL_NOTE, FUNDING_DETAIL_SETTING_KEY, FundingDetailConfigInput, fundingDetailConfigOf, resolveFunding, type FundingDetailConfig } from './funding-detail.js';
import { seedMissingDossierFolders } from '../dossiers/folder-template.js';
import { onProjectPhaseChanged } from '../chat/chat-groups.js';
import { syncProjectEnd } from '../doc-store/lifecycle.js';
import { assertProjectClassifiers, loadCatalog } from './setup-queries.js';
import { defaultLifecycleConfig, LIFECYCLE_SETTING_KEY, LifecycleConfigInput, lifecycleConfigOf, lifecycleView, type LifecycleConfig } from './lifecycle-steps.js';
import { DEFAULT_PROVINCE_CONFIG, PROVINCE_NOTE, PROVINCE_SETTING_KEY, ProvinceConfigInput, loadProvinceConfig as provinceConfig, resolveProvince } from './province-catalog.js';
import { PROJECT_CODE_SETTING_KEY, projectCodeConventionOf, projectCodeWarning } from '../config-templates/project-code.js';

/** GD-13 (docs/60 mục 15.8): cấu hình các bước vòng đời dự án (mặc định khi chưa có hoặc hỏng). */
export async function lifecycleConfig(prisma: PrismaService): Promise<LifecycleConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: LIFECYCLE_SETTING_KEY } });
  return lifecycleConfigOf(row?.value);
}

export async function fundingDetailConfig(prisma: PrismaService): Promise<FundingDetailConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: FUNDING_DETAIL_SETTING_KEY } });
  return fundingDetailConfigOf(row?.value);
}

const projectFields = {
  ten: z.string().min(1),
  diaDiem: z.string().nullable().optional(),
  loaiCongTrinh: z.string().nullable().optional(),
  capCongTrinh: z.enum(Object.values(WorkGrade) as [WorkGrade, ...WorkGrade[]]).nullable().optional(),
  nguonVon: z.enum(Object.values(FundingSource) as [FundingSource, ...FundingSource[]]).nullable().optional(),
  /** GL-2 (docs/59 mục 3): mã nguồn vốn chi tiết trong danh mục cấu hình `nguonVonChiTiet`; nhóm nguồn vốn tự lấy theo danh mục. */
  nguonVonChiTiet: z.string().trim().min(1).max(30).nullable().optional(),
  chuDauTuId: zUuid.nullable().optional(),
  banQuanLyId: zUuid.nullable().optional(),
  tuVanGiamSatId: zUuid.nullable().optional(),
  ngayQuyetDinhDauTu: zDate.nullable().optional(),
  /** M26-3 (docs/58 mục C.2): mã trong cấu hình `khoiTaoDuAn.danhMuc`. Null = xóa phân loại. */
  nhom: z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã nhóm không hợp lệ.').nullable().optional(),
  linhVuc: z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã lĩnh vực không hợp lệ.').nullable().optional(),
  giaiDoan: z.string().regex(/^[A-Z0-9_]{1,40}$/, 'Mã giai đoạn không hợp lệ.').nullable().optional(),
  /** M22-6 (docs/55 mục 3.3): tâm công trường (chuỗi thập phân) và bán kính chấp nhận (m). Tọa độ trống = không kiểm vị trí ảnh. */
  viDoCongTruong: z.string().regex(/^-?\d{1,2}(\.\d{1,6})?$/, 'Vĩ độ công trường không hợp lệ.').nullable().optional(),
  kinhDoCongTruong: z.string().regex(/^-?\d{1,3}(\.\d{1,6})?$/, 'Kinh độ công trường không hợp lệ.').nullable().optional(),
  banKinhCongTruongM: z.number().int().min(50, 'Bán kính công trường tối thiểu 50 m.').max(500_000).optional(),
  /** GD-14b: mã tỉnh, thành phố trong cấu hình `danhMucTinh`. Null = xóa (Tổng quan đọc lại tỉnh từ ô Địa điểm). */
  tinh: z.string().trim().regex(/^[A-Z0-9_]{1,30}$/, 'Mã tỉnh không hợp lệ.').nullable().optional(),
  /** PL-48: mã định danh quốc gia của dự án. Trống = xóa. Chưa kết nối hệ thống nhà nước. */
  maDinhDanhQuocGia: z.string().trim().max(80).nullable().optional(),
};

const CreateProjectInput = z.object({ ma: z.string().min(1).max(50), ...projectFields });
const UpdateProjectInput = z.object(projectFields).partial();

const bidPackageFields = {
  ten: z.string().min(1),
  hinhThucLuaChonNhaThau: z.string().nullable().optional(),
  ngayPheDuyetHsmt: zDate.nullable().optional(),
  ngayPhatHanhHsmt: zDate.nullable().optional(),
  ngayDongThau: zDate.nullable().optional(),
};
const CreateBidPackageInput = z.object({ ma: z.string().min(1).max(50), ...bidPackageFields });
const UpdateBidPackageInput = z.object(bidPackageFields).partial();

function projectData(input: z.infer<typeof UpdateProjectInput>) {
  return {
    name: input.ten,
    location: input.diaDiem,
    workType: input.loaiCongTrinh,
    workGrade: input.capCongTrinh,
    investorId: input.chuDauTuId,
    pmuId: input.banQuanLyId,
    supervisorId: input.tuVanGiamSatId,
    investmentDecisionDate: input.ngayQuyetDinhDauTu,
    groupCode: input.nhom,
    fieldCode: input.linhVuc,
    phaseCode: input.giaiDoan,
    siteLatitude: input.viDoCongTruong,
    siteLongitude: input.kinhDoCongTruong,
    siteRadiusM: input.banKinhCongTruongM,
    ...(input.maDinhDanhQuocGia !== undefined ? { stateIdCode: input.maDinhDanhQuocGia || null } : {}),
  };
}

function bidPackageData(input: z.infer<typeof UpdateBidPackageInput>) {
  const data = {
    name: input.ten,
    selectionMethod: input.hinhThucLuaChonNhaThau,
    hsmtApprovedDate: input.ngayPheDuyetHsmt,
    hsmtIssuedDate: input.ngayPhatHanhHsmt,
    bidClosingDate: input.ngayDongThau,
  };
  const { hsmtApprovedDate: approved, hsmtIssuedDate: issued, bidClosingDate: closing } = data;
  if (approved && issued && issued < approved) {
    throw new BadRequestException('Ngày phát hành hồ sơ mời thầu không được trước ngày phê duyệt.');
  }
  if (issued && closing && closing < issued) {
    throw new BadRequestException('Ngày đóng thầu không được trước ngày phát hành hồ sơ mời thầu.');
  }
  return data;
}

@Controller()
export class ProjectsController {
  constructor(private readonly prisma: PrismaService) {}

  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('du-an')
  async list(@CurrentUser() me: UserContext, @Query('khuVucId') khuVucId?: string, @Query('doiId') doiId?: string) {
    // M32-3 (docs/67 mục 4.2 điểm 6): bộ lọc khu vực, đội — chỉ lọc trong phạm vi người xem đã có, không cấp thêm quyền.
    const filter = await unitFilterProjects(this.prisma, khuVucId, doiId);
    if (filter.invalid) throw new BadRequestException('Mã khu vực, đội không hợp lệ.');
    return this.prisma.forUser(me).project.findMany({
      ...(filter.ids ? { where: { id: { in: [...filter.ids] } } } : {}),
      orderBy: { code: 'asc' },
      include: { investor: { select: { id: true, name: true } } },
    });
  }

  @Get('du-an/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy dự án.');
    const project = await this.prisma.forUser(me).project.findUnique({
      where: { id },
      include: {
        investor: true,
        pmu: true,
        supervisor: true,
        bidPackages: { orderBy: { code: 'asc' } },
      },
    });
    // Dự án ngoài phạm vi trả 404 như không tồn tại, để không lộ sự tồn tại của dự án.
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    // GD-13: bước vòng đời tính ở máy chủ từ giai đoạn dự án và cấu hình, giao diện không suy đoán.
    const vongDoi = lifecycleView(await lifecycleConfig(this.prisma), await loadCatalog(this.prisma), project.phaseCode);
    return { ...project, vongDoi };
  }

  @Post('du-an')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    // Tạo dự án mới cần quyền DU_AN_SUA ở cấp công ty (chưa có dự án để gán vai trò).
    requirePermission(me, 'DU_AN_SUA', null);
    const input = parseInput(CreateProjectInput, body);
    // M32-5 (docs/67 mục 4.3 điểm 5): quy ước mã công trình (cấu hình `maCongTrinh`) — chỉ cảnh báo, hoặc lỗi 400 khi đặt bắt buộc.
    const convention = projectCodeConventionOf((await this.prisma.appSetting.findUnique({ where: { key: PROJECT_CODE_SETTING_KEY } }))?.value);
    const canhBaoMa = projectCodeWarning(convention, input.ma);
    if (canhBaoMa && convention.batBuoc) throw new BadRequestException(canhBaoMa);
    await this.assertPartnersUsable(input);
    await assertProjectClassifiers(this.prisma, input);
    const funding = resolveFunding(await fundingDetailConfig(this.prisma), input, null);
    const province = resolveProvince(await provinceConfig(this.prisma), input.tinh, null);
    const project = await this.prisma.forUser(me).$transaction(async (tx) => {
      const created = await tx.project.create({ data: { code: input.ma, ...projectData(input), ...funding, ...province, name: input.ten } });
      await seedMissingDossierFolders(tx as never, created.id, me.userId);
      return created;
    });
    // M28-2c: dự án tạo thẳng ở giai đoạn kết thúc (nhập dự án cũ) cũng có mốc kết thúc.
    if (!project.phaseCode) return { ...project, canhBaoMa };
    const end = await syncProjectEnd(this.prisma, project.id, me.userId);
    return { ...project, endedAt: end.endedAt, canhBaoMa };
  }

  @Patch('du-an/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const current = await this.get(me, id);
    requirePermission(me, 'DU_AN_SUA', id);
    const input = parseInput(UpdateProjectInput, body);
    await this.assertPartnersUsable(input);
    await assertProjectClassifiers(this.prisma, input);
    const funding = resolveFunding(await fundingDetailConfig(this.prisma), input, current);
    const province = resolveProvince(await provinceConfig(this.prisma), input.tinh, current.provinceCode);
    const updated = await this.prisma.forUser(me).project.update({ where: { id }, data: { ...projectData(input), ...funding, ...province } });
    if (input.giaiDoan !== undefined) {
      await onProjectPhaseChanged(this.prisma, id, me.userId);
      // M28-2c (docs/61 mục 4.4): mốc kết thúc dự án cho thời hạn lưu hồ sơ.
      const end = await syncProjectEnd(this.prisma, id, me.userId);
      if (end.changed) return { ...updated, endedAt: end.endedAt };
    }
    return updated;
  }

  // ---------------------------------------------------------------- GL-2: danh mục nguồn vốn chi tiết

  @Get('cau-hinh-nguon-von-chi-tiet')
  async getFundingDetails() {
    return { ...(await fundingDetailConfig(this.prisma)), macDinh: DEFAULT_FUNDING_DETAIL_CONFIG, ghiChuPhapLy: FUNDING_DETAIL_NOTE };
  }

  /** Cần quyền DU_AN_SUA toàn công ty. Mục đã có dự án dùng: không xóa, không đổi nhóm (chỉ đổi tên hoặc ngừng dùng). */
  @Put('cau-hinh-nguon-von-chi-tiet')
  async putFundingDetails(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const before = await fundingDetailConfig(this.prisma);
    const value = parseInput(FundingDetailConfigInput, body);
    const used = await this.prisma.project.findMany({ where: { fundingDetailCode: { not: null } }, distinct: ['fundingDetailCode'], select: { fundingDetailCode: true } });
    for (const { fundingDetailCode: code } of used) {
      const next = value.danhSach.find((x) => x.ma === code);
      if (!next) throw new BadRequestException(`Không bỏ được nguồn vốn chi tiết "${code}" vì đã có dự án dùng. Hãy đặt "ngừng dùng".`);
      const prev = before.danhSach.find((x) => x.ma === code);
      if (prev && prev.nhom !== next.nhom) throw new BadRequestException(`Không đổi được nhóm của nguồn vốn chi tiết "${code}" vì đã có dự án dùng.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: FUNDING_DETAIL_SETTING_KEY }, create: { key: FUNDING_DETAIL_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: FUNDING_DETAIL_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- GD-14b: danh mục tỉnh, thành phố

  @Get('cau-hinh-danh-muc-tinh')
  async getProvinces() {
    return { ...(await provinceConfig(this.prisma)), macDinh: DEFAULT_PROVINCE_CONFIG, ghiChuPhapLy: PROVINCE_NOTE };
  }

  /** Cần quyền DU_AN_SUA toàn công ty. Mục đã có dự án dùng: không xóa được (chỉ đổi tên hoặc ngừng dùng). */
  @Put('cau-hinh-danh-muc-tinh')
  async putProvinces(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const before = await provinceConfig(this.prisma);
    const value = parseInput(ProvinceConfigInput, body);
    const used = await this.prisma.project.findMany({ where: { provinceCode: { not: null } }, distinct: ['provinceCode'], select: { provinceCode: true } });
    for (const { provinceCode: code } of used) {
      if (!value.danhSach.some((x) => x.ma === code)) throw new BadRequestException(`Không bỏ được tỉnh "${code}" vì đã có dự án dùng. Hãy đặt "ngừng dùng".`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: PROVINCE_SETTING_KEY }, create: { key: PROVINCE_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: PROVINCE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- GD-13: các bước vòng đời dự án

  @Get('cau-hinh-vong-doi-du-an')
  async getLifecycleConfig() {
    return { ...(await lifecycleConfig(this.prisma)), macDinh: defaultLifecycleConfig() };
  }

  /** Cần quyền DU_AN_SUA toàn công ty. Chỉ đổi cách hiển thị thanh bước, không đổi dữ liệu dự án. */
  @Put('cau-hinh-vong-doi-du-an')
  async putLifecycleConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'DU_AN_SUA', null);
    const before = await lifecycleConfig(this.prisma);
    const value = parseInput(LifecycleConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: LIFECYCLE_SETTING_KEY }, create: { key: LIFECYCLE_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: LIFECYCLE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  @Post('du-an/:id/goi-thau')
  async createBidPackage(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    await this.get(me, id);
    requirePermission(me, 'DU_AN_SUA', id);
    const input = parseInput(CreateBidPackageInput, body);
    return this.prisma.forUser(me).bidPackage.create({
      data: { projectId: id, code: input.ma, ...bidPackageData(input), name: input.ten },
    });
  }

  @Patch('goi-thau/:id')
  async updateBidPackage(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const pkg = zUuid.safeParse(id).success ? await scoped.bidPackage.findUnique({ where: { id } }) : null;
    if (!pkg) throw new NotFoundException('Không tìm thấy gói thầu.');
    requirePermission(me, 'DU_AN_SUA', pkg.projectId);
    const input = parseInput(UpdateBidPackageInput, body);
    const merged = {
      ten: input.ten,
      hinhThucLuaChonNhaThau: input.hinhThucLuaChonNhaThau,
      ngayPheDuyetHsmt: input.ngayPheDuyetHsmt === undefined ? pkg.hsmtApprovedDate : input.ngayPheDuyetHsmt,
      ngayPhatHanhHsmt: input.ngayPhatHanhHsmt === undefined ? pkg.hsmtIssuedDate : input.ngayPhatHanhHsmt,
      ngayDongThau: input.ngayDongThau === undefined ? pkg.bidClosingDate : input.ngayDongThau,
    };
    return scoped.bidPackage.update({ where: { id }, data: bidPackageData(merged) });
  }

  /** Đối tác gắn vào dự án phải tồn tại và chưa bị hợp nhất vào đối tác khác. */
  private async assertPartnersUsable(input: z.infer<typeof UpdateProjectInput>) {
    const ids = [input.chuDauTuId, input.banQuanLyId, input.tuVanGiamSatId].filter((v): v is string => !!v);
    if (ids.length === 0) return;
    const found = await this.prisma.partner.findMany({ where: { id: { in: ids }, mergedIntoId: null } });
    if (found.length !== new Set(ids).size) throw new BadRequestException('Đối tác không tồn tại hoặc đã hợp nhất.');
  }
}

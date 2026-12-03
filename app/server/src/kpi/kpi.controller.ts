// M18-1 (docs/51 mục M18.3–M18.5; kiểm thử M18 số 1–6): bộ chỉ tiêu KPI của dự án và đơn vị theo kỳ.
// - Thư viện chỉ tiêu: chỉ tiêu tự động khai trong mã (kpi-library.ts), chỉ tiêu nhập tay lưu ở KpiDefinition. Không có ngôn ngữ công thức.
// - Luồng: NHAP (lập, sửa dòng) → DANG_THEO_DOI (tổng trọng số đúng 10.000; giá trị tính khi xem, không lưu, có "tính lúc …")
//   → chốt kỳ: CHO_DUYET (chụp giá trị mọi dòng, chấm điểm, mở phiên duyệt M14 loại KPI) → DA_DUYET. Trả lại: về DANG_THEO_DOI, bỏ bản chụp.
// - Người được đánh giá không tự sửa kết quả: chỉ huy trưởng, giám đốc dự án của dự án (người thuộc đơn vị với bộ đơn vị) không điều chỉnh,
//   không duyệt. Điều chỉnh bắt buộc lý do, giữ nguyên số máy tính bên cạnh. Chỉ tiêu nhập tay: người nhập khác người duyệt, bắt buộc minh chứng.
// - Phạm vi: bộ dự án — dự án người xem thấy (cùng tập với lớp lọc) và có KPI_XEM / KPI_LAP ở dự án; bộ đơn vị — người thuộc đơn vị đó
//   (Employee.orgUnitId), trưởng đơn vị, hoặc vai trò toàn công ty có KPI_XEM / KPI_LAP. KpiScorecard miễn lớp lọc (project-scope.ts).
// - Che: chỉ tiêu tiền (THU_TIEN_KY, NO_QUA_HAN, GIA_TRI_NGHIEM_THU_KY, GIA_TRI_THANH_TOAN_CHOT_KY, CHI_PHI_THUC_HIEN; giá trị vượt của VUOT_DINH_MUC theo KHO_XEM_GIA) — người không có quyền xem tiền của phân hệ gốc thấy
//   điểm nhưng giá trị là null.
// - Không có quy tắc pháp lý nào ở đây (docs/51 mục M18.4).
// M20-6 (docs/53 mục 3.3, 4.6, 4.8, 4.9; kiểm thử M20 số 10, 13): bộ chỉ tiêu cá nhân (đối tượng CA_NHAN, hồ sơ nhân viên M19).
// - Chỉ tiêu tự động của cá nhân ở kpi-personal.ts; chỉ tiêu dự án M18 dùng được trong bộ cá nhân làm "chỉ tiêu tập thể" (dòng ghi dự án).
// - Xem bộ cá nhân: chính nhân viên, chuỗi quản lý (managerId), trưởng đơn vị (và đơn vị cha), người lập được, KPI_CA_NHAN_XEM_TOAN_BO.
//   Người theo dự án nói chung (KPI_XEM) KHÔNG thấy. Xem bộ của người khác ghi AccessLog nhóm HO_SO_NHAN_SU (PL-17); xuất Excel khai ở
//   sensitive-routes.ts. Lập, sửa, chốt bộ cá nhân: trưởng đơn vị hoặc người có KPI_LAP / KPI_CA_NHAN_CAU_HINH toàn công ty; không với bộ của mình.
// - PL-63 (CHUA-DOI-CHIEU): quy chế đánh giá trống thì kết quả "chỉ để tham khảo"; không quy tắc nào chặn. Ba bước đánh giá, duyệt theo
//   trưởng đơn vị, cảnh báo tỷ lệ phân bổ, gợi ý thưởng sang lương: việc M20-6b, M20-6c.
// M20-6c (docs/53 mục 3.3, 4.6): bảng thưởng `kpiCaNhan.thuong` trình ban giám đốc duyệt qua M14 loại BANG_THUONG_KPI (bản chụp KpiBonusTable).
// - Trình: người có KPI_CA_NHAN_CAU_HINH; bảng trống, bảng đang chờ duyệt, bảng đã duyệt thì không trình.
// - Duyệt xong mà bảng trong cấu hình vẫn đúng bản chụp: `thuongDaDuyet` = true (lương nhận nguồn TINH thay cho GOI_Y_CHUA_XAC_NHAN).
// - Sửa bảng thưởng ở cấu hình: bảng về "chưa duyệt"; bản đang chờ duyệt thành THAY_THE và phiên duyệt bị hủy.
// - Quy chế nội bộ của 368, không phải quy tắc pháp lý; không chặn gì ở phân hệ lương.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, visibleProjects, type UserContext } from '../access/user-context.js';
import { isPersonLevel, type LevelSpec } from '../approvals/approval-calc.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { Prisma } from '../generated/prisma/client.js';
import { XLSX_MIME } from '../cost/cost-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { gradeOf, gradeTableAt, gradeTableProblems, kpiCaNhanConfig, kpiCaNhanConfigFrom, KPI_CA_NHAN_SETTING_KEY, PERSONAL_KPI_BY_CODE, PERSONAL_KPIS, regulationNotice } from './kpi-personal.js';
import { allocationWarnings, approvalWaitersOf, directManagerUserIdOf, managerStepBlocked, pendingStep, personalApprovalRouteOf, REVIEW_STEP_LABELS, stepDeadlines, type PersonalApprovalRoute, type ReviewStep } from './kpi-review.js';
import { bandPoint, bandProblems, effectiveValue, formatPoint, periodProblem, totalPoint, weightProblems, type KpiBand, type KpiDirection } from './kpi-calc.js';
import { AUTO_KPI_BY_CODE, AUTO_KPIS, type KpiMoneyPermission, type KpiRecord, type KpiResult } from './kpi-library.js';

const zInt = z.union([z.string().regex(/^-?\d{1,18}$/, 'Phải là số nguyên.'), z.number().int()]).transform((v) => BigInt(v));
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(1000);
const BandInput = z.object({ nguong: zInt, diem: z.union([z.string(), z.number()]).transform((v) => String(v)) });
const LineInput = z.object({ maChiTieu: z.string().trim().min(1).max(60), mucTieu: zInt.nullable().optional(), trongSoPhanVan: z.number().int(), bac: z.array(BandInput).max(20), duAnTapTheId: zUuid.nullable().optional() });
const OBJECT_KINDS = ['DU_AN', 'DON_VI', 'CA_NHAN'] as const;
const OBJECT_TEXT: Record<string, string> = { DU_AN: 'dự án', DON_VI: 'đơn vị', CA_NHAN: 'cá nhân' };
const LinesInput = z.object({ dong: z.array(LineInput).max(40) });
const DefinitionInput = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{2,60}$/, 'Mã chỉ tiêu viết hoa không dấu, dùng chữ số và gạch dưới.'),
  ten: z.string().trim().min(1).max(200),
  donVi: z.enum(['PHAN_VAN', 'DONG', 'SO_LUONG', 'NGAY']),
  chieuTot: z.enum(['CAO_TOT', 'THAP_TOT']),
  apDung: z.array(z.enum(OBJECT_KINDS)).min(1),
  moTa: zText(2000),
});
const TemplateInput = z.object({ ten: z.string().trim().min(1).max(200), doiTuong: z.enum(OBJECT_KINDS), dong: z.array(LineInput).max(40), dangDung: z.boolean().optional(), chucDanhId: zUuid.nullable().optional() });
const CreateInput = z.object({
  doiTuong: z.enum(OBJECT_KINDS),
  duAnId: zUuid.nullable().optional(),
  donViId: zUuid.nullable().optional(),
  nhanVienId: zUuid.nullable().optional(),
  loaiKy: z.enum(['THANG', 'QUY', 'NAM']),
  tuNgay: z.string(),
  denNgay: z.string(),
  mauId: zUuid.nullable().optional(),
  ghiChu: zText(1000),
});
const ManualInput = z.object({ giaTri: zInt, minhChung: z.string().trim().min(1, 'Chỉ tiêu nhập tay bắt buộc có minh chứng (ghi chú hoặc tệp).').max(2000), tepId: zUuid.nullable().optional() });
const AdjustInput = z.object({ giaTri: zInt, lyDo: zReason });
const DecideInput = z.object({ thayCho: zUuid.nullable().optional(), nhanXet: z.string().trim().max(2000).optional() });
// M20-6b: một bước đánh giá cá nhân — giá trị chỉ cho dòng nhập tay; nhận xét từng dòng (định tính) và nhận xét chung.
const StepLineInput = z.object({ dongId: zUuid, giaTri: zInt.nullable().optional(), nhanXet: z.string().trim().max(2000).optional() });
const StepInput = z.object({ dong: z.array(StepLineInput).max(40).optional(), nhanXet: z.string().trim().max(4000).optional() });
const DelegateInput = z.object({ nguoiId: zUuid, lyDo: zReason });
const ReturnInput = z.object({ lyDo: zReason, thayCho: zUuid.nullable().optional() });
const BulkInput = z.object({ donViId: zUuid, gomDonViCon: z.boolean().optional(), loaiKy: z.enum(['THANG', 'QUY', 'NAM']), tuNgay: z.string(), denNgay: z.string(), mauId: zUuid.nullable().optional() });
const zPointText = z.union([z.string(), z.number()]).transform((v) => String(v)).pipe(z.string().regex(/^\d{1,6}(?:\.\d{1,4})?$/, 'Điểm là số không âm, tối đa 4 chữ số lẻ.'));
const zRegulation = z.object({ so: z.string().trim().min(1).max(200), ngayBanHanh: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), tepId: zUuid.nullable().optional() }).nullable().optional();
const BonusSubmitInput = z.object({ ghiChu: zText(1000) });
const BonusDecideInput = z.object({ thayCho: zUuid.nullable().optional(), yKien: z.string().trim().max(2000).optional() });
const BonusReturnInput = z.object({ lyDo: zReason, thayCho: zUuid.nullable().optional() });
const PersonalConfigInput = z.object({
  ky: z.enum(['THANG', 'QUY', 'NAM']),
  coTuDanhGia: z.boolean(),
  hanBuoc: z.object({ tuDanhGia: z.number().int().min(0).max(90), quanLy: z.number().int().min(0).max(90), duyet: z.number().int().min(0).max(120) }),
  tinhViecTuGiao: z.boolean(),
  xepLoai: z.array(z.object({ hieuLucTu: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), muc: z.array(z.object({ ten: z.string().trim().min(1).max(60), tu: zPointText, den: zPointText })).min(1).max(20) })).max(20),
  phanBo: z.array(z.object({ xepLoai: z.string().trim().min(1).max(60), toiDaPhanVan: z.number().int().min(0).max(10_000) })).max(20),
  thuong: z.array(z.object({ xepLoai: z.string().trim().min(1).max(60), heSoPhanVan: z.number().int().min(0).max(1_000_000).nullable().optional(), soTien: z.string().regex(/^\d{1,15}$/).nullable().optional() })).max(20),
  quyChe: z.object({ danhGia: zRegulation, thuong: zRegulation }),
});

type LineSpec = z.infer<typeof LineInput>;
type Scorecard = Prisma.KpiScorecardGetPayload<{ include: { lines: true } }>;
type Line = Scorecard['lines'][number];
type Tx = Prisma.TransactionClient;
type CardRef = { id: string; objectKind: string; projectId: string | null; orgUnitId: string | null; employeeId: string | null; fromDate: Date; toDate: Date };
type LineRef = { kpiCode: string; groupProjectId: string | null };
interface PersonalAccess { view: boolean; manage: boolean; self: boolean }

interface KpiMeta {
  code: string;
  name: string;
  unit: string;
  direction: KpiDirection;
  appliesTo: readonly string[];
  manual: boolean;
  moneyPermission: KpiMoneyPermission | null;
  coHam: boolean;
  description: string | null;
  /** M18-1b: quyền xem số tiền từng bản ghi và ghi chú (giá trị chỉ tiêu vẫn hiện), ví dụ giá trị vượt định mức cần KHO_XEM_GIA. */
  recordValuePermission?: 'KHO_XEM_GIA';
  maskedNote?: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const STATUS_TEXT: Record<string, string> = { NHAP: 'nháp', DANG_THEO_DOI: 'đang theo dõi', CHO_DUYET: 'chờ duyệt', DA_DUYET: 'đã duyệt' };

/** Ngữ cảnh đọc toàn quyền dùng khi CHỐT KỲ: bản chụp không phụ thuộc quyền xem tiền của người bấm chốt. */
function snapshotContext(me: UserContext): UserContext {
  return { userId: me.userId, username: me.username, fullName: me.fullName, roles: [{ role: 'QUAN_TRI', projectId: null }], grants: [] };
}

const bandsOf = (json: Prisma.JsonValue): KpiBand[] => (Array.isArray(json) ? json : []).map((b) => {
  const o = b as { nguong?: string; diem?: string };
  return { nguong: BigInt(o.nguong ?? '0'), diem: String(o.diem ?? '0') };
});
const bandsJson = (bands: readonly KpiBand[]) => bands.map((b) => ({ nguong: b.nguong.toString(), diem: b.diem }));

@Controller()
export class KpiController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Thư viện chỉ tiêu

  @Get('chi-tieu/thu-vien')
  async library(@CurrentUser() me: UserContext) {
    this.requireAnyKpi(me);
    const manual = await this.prisma.kpiDefinition.findMany({ orderBy: { code: 'asc' } });
    return {
      chiTieu: [
        ...AUTO_KPIS.map((k) => ({ ma: k.code, ten: k.name, donVi: k.unit, chieuTot: k.direction, apDung: k.appliesTo, nguon: 'TU_DONG', coHam: k.coHam, moTa: k.description, quyenXemTien: k.moneyPermission, dangDung: k.coHam, tapTheChoCaNhan: k.appliesTo.includes('DU_AN') })),
        ...PERSONAL_KPIS.map((k) => ({ ma: k.code, ten: k.name, donVi: k.unit, chieuTot: k.direction, apDung: ['CA_NHAN'], nguon: 'TU_DONG', coHam: true, moTa: k.description, quyenXemTien: null, dangDung: true, tapTheChoCaNhan: false })),
        ...manual.map((d) => ({ ma: d.code, ten: d.name, donVi: d.unit, chieuTot: d.direction, apDung: d.appliesTo, nguon: 'NHAP_TAY', coHam: false, moTa: d.description, quyenXemTien: null, dangDung: d.active })),
      ],
      ghiChu: 'Chỉ tiêu tự động tính từ số liệu của phân hệ gốc, không có công thức người dùng tự viết. Chỉ tiêu nhập tay bắt buộc có minh chứng. Chỉ tiêu của dự án dùng được trong bộ cá nhân làm chỉ tiêu tập thể (chọn dự án ở dòng).',
    };
  }

  @Post('chi-tieu/dinh-nghia')
  async createDefinition(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KPI_LAP', null);
    const input = parseInput(DefinitionInput, body);
    if (AUTO_KPI_BY_CODE.has(input.ma) || (await this.prisma.kpiDefinition.findUnique({ where: { code: input.ma } }))) throw new ConflictException(`Mã chỉ tiêu ${input.ma} đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kpiDefinition.create({ data: { code: input.ma, name: input.ten, unit: input.donVi, direction: input.chieuTot, appliesTo: input.apDung, description: input.moTa || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'KpiDefinition', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return { id: row.id, ma: row.code };
  }

  // ---------------------------------------------------------------- Mẫu bộ chỉ tiêu

  @Get('chi-tieu/mau')
  async templates(@CurrentUser() me: UserContext) {
    this.requireAnyKpi(me);
    const rows = await this.prisma.kpiTemplate.findMany({ orderBy: { createdAt: 'asc' } });
    return rows.map((r) => ({ id: r.id, ten: r.name, doiTuong: r.objectKind, chucDanhId: r.jobTitleId, dangDung: r.active, dong: r.lines }));
  }

  @Post('chi-tieu/mau')
  async createTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(TemplateInput, body);
    this.requireTemplateEdit(me, input.doiTuong);
    await this.assertLines(input.dong, input.doiTuong, false, true);
    const jobTitleId = await this.templateJobTitle(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kpiTemplate.create({ data: { name: input.ten, objectKind: input.doiTuong, jobTitleId, lines: this.linesJson(input.dong), active: input.dangDung ?? true, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'KpiTemplate', entityId: created.id, action: 'LAP', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return { id: row.id, ten: row.name, doiTuong: row.objectKind, chucDanhId: row.jobTitleId, dangDung: row.active, dong: row.lines };
  }

  @Put('chi-tieu/mau/:id')
  async updateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.prisma.kpiTemplate.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!before) throw new NotFoundException('Không tìm thấy mẫu bộ chỉ tiêu.');
    const input = parseInput(TemplateInput, body);
    this.requireTemplateEdit(me, before.objectKind);
    this.requireTemplateEdit(me, input.doiTuong);
    await this.assertLines(input.dong, input.doiTuong, false, true);
    const jobTitleId = await this.templateJobTitle(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.kpiTemplate.update({ where: { id: before.id }, data: { name: input.ten, objectKind: input.doiTuong, jobTitleId, lines: this.linesJson(input.dong), active: input.dangDung ?? before.active } });
      await writeAudit(tx, { entityType: 'KpiTemplate', entityId: before.id, action: 'SUA', projectId: null, userId: me.userId, before, after: updated });
      return updated;
    });
    return { id: row.id, ten: row.name, doiTuong: row.objectKind, chucDanhId: row.jobTitleId, dangDung: row.active, dong: row.lines };
  }

  // ---------------------------------------------------------------- Bộ chỉ tiêu

  @Get('chi-tieu/bo')
  async list(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('donViId') donViId?: string, @Query('tuNgay') tuNgay?: string) {
    this.requireAnyKpi(me, true);
    const where: Prisma.KpiScorecardWhereInput = { objectKind: { not: 'CA_NHAN' } }; // bộ cá nhân: GET chi-tieu/ca-nhan
    if (duAnId) where.projectId = parseInput(zUuid, duAnId);
    if (donViId) where.orgUnitId = parseInput(zUuid, donViId);
    if (tuNgay) where.toDate = { gte: parseInput(zDate, tuNgay) };
    const rows = await this.prisma.kpiScorecard.findMany({ where, orderBy: [{ fromDate: 'desc' }, { createdAt: 'asc' }] });
    const units = await this.myUnits(me);
    const visible = rows.filter((r) => this.canView(me, r, units));
    const names = await this.subjectNames(visible);
    return visible.map((r) => ({ ...this.header(r, names), tongDiem: r.totalScore === null ? null : r.totalScore.toFixed(4) }));
  }

  @Post('chi-tieu/bo')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CreateInput, body);
    const problem = periodProblem(input.loaiKy, input.tuNgay, input.denNgay);
    if (problem) throw new BadRequestException(problem);
    const from = parseInput(zDate, input.tuNgay);
    const to = parseInput(zDate, input.denNgay);
    let projectId: string | null = null;
    let orgUnitId: string | null = null;
    let employeeId: string | null = null;
    let jobTitleId: string | null = null;
    if (input.doiTuong !== 'CA_NHAN' && input.nhanVienId) throw new BadRequestException('Chỉ bộ chỉ tiêu cá nhân mới chọn nhân viên.');
    if (input.doiTuong === 'CA_NHAN') {
      if (!input.nhanVienId || input.duAnId || input.donViId) throw new BadRequestException('Bộ chỉ tiêu cá nhân phải chọn đúng một nhân viên (không chọn dự án, đơn vị).');
      const employee = await this.prisma.employee.findUnique({ where: { id: input.nhanVienId }, select: { id: true, orgUnitId: true, jobTitleId: true } });
      if (!employee) throw new NotFoundException('Không tìm thấy nhân viên.');
      const access = await this.personalAccess(me, employee.id);
      if (access.self) throw new ForbiddenException('Không tự lập bộ chỉ tiêu cá nhân của mình.');
      if (!access.manage) throw new ForbiddenException('Chỉ trưởng đơn vị hoặc phòng nhân sự lập bộ chỉ tiêu cá nhân.');
      employeeId = employee.id;
      orgUnitId = employee.orgUnitId;
      jobTitleId = employee.jobTitleId;
    } else if (input.doiTuong === 'DU_AN') {
      if (!input.duAnId || input.donViId) throw new BadRequestException('Bộ chỉ tiêu dự án phải chọn đúng một dự án (không chọn đơn vị).');
      projectId = input.duAnId;
      if (!(await this.prisma.forUser(me).project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
      requirePermission(me, 'KPI_LAP', projectId);
    } else {
      if (!input.donViId || input.duAnId) throw new BadRequestException('Bộ chỉ tiêu đơn vị phải chọn đúng một đơn vị (không chọn dự án).');
      orgUnitId = input.donViId;
      if (!(await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị.');
      requirePermission(me, 'KPI_LAP', null);
    }
    const dup = await this.prisma.kpiScorecard.findFirst({ where: employeeId ? { objectKind: 'CA_NHAN', employeeId, fromDate: from, toDate: to } : { objectKind: input.doiTuong, projectId, orgUnitId, fromDate: from, toDate: to }, select: { id: true } });
    if (dup) throw new ConflictException('Đối tượng này đã có bộ chỉ tiêu cho kỳ này.');
    let lines: LineSpec[] = [];
    let templateId: string | null = input.mauId ?? null;
    if (input.mauId) {
      const template = await this.prisma.kpiTemplate.findUnique({ where: { id: input.mauId } });
      if (!template || !template.active) throw new BadRequestException('Không tìm thấy mẫu bộ chỉ tiêu đang dùng.');
      if (template.objectKind !== input.doiTuong) throw new BadRequestException('Mẫu này dành cho đối tượng khác.');
      lines = this.linesFromJson(template.lines);
    } else if (employeeId && jobTitleId) {
      // Không chọn mẫu: lấy mẫu cá nhân đang dùng của chức danh nhân viên (nếu có).
      const template = await this.prisma.kpiTemplate.findFirst({ where: { objectKind: 'CA_NHAN', jobTitleId, active: true }, orderBy: { createdAt: 'asc' } });
      if (template) {
        lines = this.linesFromJson(template.lines);
        templateId = template.id;
      }
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.kpiScorecard.create({ data: { objectKind: input.doiTuong, projectId, orgUnitId, employeeId, periodKind: input.loaiKy, fromDate: from, toDate: to, templateId, note: input.ghiChu || null, createdById: me.userId } });
      if (lines.length) await tx.kpiScorecardLine.createMany({ data: lines.map((l, i) => this.lineData(created.id, l, i)) });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: created.id, action: 'LAP', projectId, userId: me.userId, after: { ...created, soDong: lines.length } });
      return created;
    });
    return this.detailView(me, row.id);
  }

  /**
   * M18-2b (docs/51 mục M18.6, docs/46 M7): ô "Chỉ tiêu kỳ này" theo dự án ở tổng quan lãnh đạo. Mỗi dự án người xem được xem bộ chỉ tiêu:
   * bộ có kỳ chứa ngày xem (mặc định hôm nay theo giờ Việt Nam), ưu tiên kỳ tháng, rồi quý, rồi năm. Tổng điểm lấy đúng như chi tiết bộ
   * (đang theo dõi: tạm tính lúc mở; đã chốt: điểm đã chụp). Người không có quyền chỉ tiêu nhận danh sách rỗng (tổng quan không báo lỗi).
   */
  @Get('chi-tieu/ky-nay')
  async currentPeriod(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    const date = ngay ? parseInput(zDate, ngay) : new Date(`${new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (me.external || (!canAnywhere(me, 'KPI_XEM') && !canAnywhere(me, 'KPI_LAP'))) return { ngay: iso(date), duAn: [] };
    const rows = await this.prisma.kpiScorecard.findMany({ where: { objectKind: 'DU_AN', fromDate: { lte: date }, toDate: { gte: date } }, orderBy: { createdAt: 'asc' } });
    const units = new Set<string>();
    const rank: Record<string, number> = { THANG: 0, QUY: 1, NAM: 2 };
    const chosen = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      if (!r.projectId || !this.canView(me, r, units)) continue;
      const prev = chosen.get(r.projectId);
      if (!prev || rank[r.periodKind]! < rank[prev.periodKind]!) chosen.set(r.projectId, r);
    }
    const duAn = [];
    for (const r of chosen.values()) {
      const d = await this.detailView(me, r.id);
      duAn.push({ duAnId: r.projectId, tenDuAn: d.tenDoiTuong, boId: r.id, loaiKy: r.periodKind, tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, tongDiem: d.tongDiem, soChiTieu: d.dong.length });
    }
    duAn.sort((a, b) => (a.tenDuAn ?? '').localeCompare(b.tenDuAn ?? ''));
    return { ngay: iso(date), duAn };
  }

  @Get('chi-tieu/bo/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const card = await this.viewable(me, id);
    await this.logPersonalView(me, card, 'chi-tieu/bo/:id');
    return this.detailView(me, id);
  }

  /** Ghi lại toàn bộ dòng (bộ nháp hoặc đang theo dõi; đang theo dõi thì tổng trọng số vẫn phải đủ 10.000). */
  @Put('chi-tieu/bo/:id/dong')
  async putLines(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    await this.requireManage(me, card);
    if (card.status !== 'NHAP' && card.status !== 'DANG_THEO_DOI') throw new ConflictException(`Bộ chỉ tiêu ${STATUS_TEXT[card.status]} nên không sửa dòng được.`);
    const { dong } = parseInput(LinesInput, body);
    await this.assertLines(dong, card.objectKind, card.status === 'DANG_THEO_DOI');
    await this.prisma.$transaction(async (tx) => {
      await tx.kpiScorecardLine.deleteMany({ where: { scorecardId: card.id } });
      if (dong.length) await tx.kpiScorecardLine.createMany({ data: dong.map((l, i) => this.lineData(card.id, l, i)) });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'GHI_DONG', projectId: card.projectId, userId: me.userId, before: { soDong: card.lines.length }, after: { dong: this.linesJson(dong) } });
    });
    return this.detailView(me, card.id);
  }

  /** Chuyển sang theo dõi: tổng trọng số đúng 10.000 phần vạn, mỗi dòng có bảng bậc hợp lệ. */
  @Post('chi-tieu/bo/:id/theo-doi')
  async track(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const card = await this.viewable(me, id);
    await this.requireManage(me, card);
    if (card.status !== 'NHAP') throw new ConflictException('Chỉ bộ chỉ tiêu nháp mới chuyển sang theo dõi được.');
    const problems = weightProblems(card.lines);
    if (problems.length) throw new BadRequestException({ message: 'Bộ chỉ tiêu chưa đủ điều kiện theo dõi.', chiTiet: problems });
    await this.transition(me, card, 'THEO_DOI', { status: 'DANG_THEO_DOI' });
    return this.detailView(me, card.id);
  }

  /** Nhập giá trị cho dòng chỉ tiêu nhập tay, bắt buộc minh chứng. Người nhập không duyệt bộ này. */
  @Post('chi-tieu/bo/:id/dong/:lineId/nhap-tay')
  async enterManual(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    await this.requireManage(me, card);
    if (card.status !== 'NHAP' && card.status !== 'DANG_THEO_DOI') throw new ConflictException('Chỉ nhập giá trị tay trước khi chốt kỳ.');
    const line = this.lineOr404(card, lineId);
    const meta = await this.meta(line.kpiCode);
    if (!meta?.manual) throw new ConflictException('Dòng này là chỉ tiêu tự động: giá trị do phần mềm tính, không nhập tay.');
    const input = parseInput(ManualInput, body);
    if (input.tepId && !(await this.prisma.attachment.findUnique({ where: { id: input.tepId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy tệp minh chứng.');
    await this.prisma.$transaction(async (tx) => {
      await tx.kpiScorecardLine.update({ where: { id: line.id }, data: { manualValue: input.giaTri, evidenceNote: input.minhChung, evidenceAttachmentId: input.tepId ?? null, manualEnteredById: me.userId, manualEnteredAt: new Date() } });
      await writeAudit(tx, { entityType: 'KpiScorecardLine', entityId: line.id, action: 'NHAP_TAY', projectId: card.projectId, userId: me.userId, before: { giaTri: line.manualValue }, after: { giaTri: input.giaTri, minhChung: input.minhChung } });
    });
    return this.detailView(me, card.id);
  }

  /**
   * Chốt kỳ: chụp giá trị mọi dòng (tính bằng quyền đọc đầy đủ, không phụ thuộc quyền xem tiền của người chốt), chấm điểm theo bậc, tổng điểm;
   * mở phiên duyệt M14 loại KPI. Số liệu gốc đổi sau khi chốt không đổi kết quả.
   */
  @Post('chi-tieu/bo/:id/chot')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const card = await this.viewable(me, id);
    await this.requireManage(me, card);
    if (card.status !== 'DANG_THEO_DOI') throw new ConflictException('Chỉ chốt được bộ chỉ tiêu đang theo dõi.');
    const problems = weightProblems(card.lines);
    const metas = new Map<string, KpiMeta>();
    for (const l of card.lines) {
      const m = await this.meta(l.kpiCode);
      if (!m) problems.push(`Dòng ${l.sortOrder + 1}: chỉ tiêu ${l.kpiCode} không còn trong thư viện.`);
      else {
        metas.set(l.kpiCode, m);
        // M20-6b: bộ cá nhân — dòng nhập tay do các bước đánh giá chấm sau khi chốt, không bắt buộc có giá trị lúc chốt.
        if (m.manual && l.manualValue === null && card.objectKind !== 'CA_NHAN') problems.push(`Dòng ${l.sortOrder + 1}: chỉ tiêu nhập tay ${m.name} chưa có giá trị.`);
      }
    }
    if (problems.length) throw new BadRequestException({ message: 'Chưa chốt kỳ được.', chiTiet: problems });
    const now = new Date();
    const sys = snapshotContext(me);
    const computed = new Map<string, KpiResult | null>();
    for (const l of card.lines) computed.set(l.id, metas.get(l.kpiCode)!.manual ? null : await this.compute(sys, card, l));
    const excluded = await this.excludedApprovers(card);
    const approval = await this.approvalInfo(card, me.userId, excluded);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'DANG_THEO_DOI' }, data: { status: 'CHO_DUYET', closedById: me.userId, closedAt: now, returnReason: null, ...(card.objectKind === 'CA_NHAN' ? { reviewRound: { increment: 1 } } : {}) } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      const scored: { point: bigint | null; weightBp: number }[] = [];
      for (const l of card.lines) {
        const meta = metas.get(l.kpiCode)!;
        const result = computed.get(l.id) ?? null;
        const computedValue = result ? result.value : null;
        const value = effectiveValue({ adjustedValue: null, manualValue: l.manualValue, computedValue }, meta.manual);
        const point = bandPoint(bandsOf(l.bands), meta.direction, value);
        scored.push({ point, weightBp: l.weightBp });
        await tx.kpiScorecardLine.update({
          where: { id: l.id },
          data: { computedValue, computedAt: meta.manual ? null : now, computedDetail: result ? ({ banGhi: result.records, ghiChu: result.note ?? null } as unknown as Prisma.InputJsonValue) : Prisma.DbNull, adjustedValue: null, adjustReason: null, adjustedById: null, adjustedAt: null, score: point === null ? null : formatPoint(point) },
        });
      }
      await tx.kpiScorecard.update({ where: { id: card.id }, data: { totalScore: formatPoint(totalPoint(scored)) } });
      // M20-6e: mọi bộ (kể cả bộ cá nhân của nhân viên thường — cấp "trưởng đơn vị của nhân viên") mở phiên duyệt chung M14 khi chốt kỳ.
      await startDocumentApproval(tx, this.prisma, me, 'KPI', card.id, approval.info, approval.submittedById);
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'CHOT_KY', projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'CHO_DUYET', tongDiem: formatPoint(totalPoint(scored)) } });
    });
    return this.detailView(me, card.id);
  }

  /** Điều chỉnh giá trị đã chụp của một dòng (sau khi chốt, trước khi duyệt): bắt buộc lý do, giữ số máy tính, người thuộc đối tượng không làm được. */
  @Post('chi-tieu/bo/:id/dong/:lineId/dieu-chinh')
  async adjust(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    requirePermission(me, 'KPI_DIEU_CHINH', card.projectId);
    if (card.status !== 'CHO_DUYET') throw new ConflictException('Chỉ điều chỉnh sau khi chốt kỳ và trước khi duyệt.');
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người thuộc đối tượng được đánh giá không tự điều chỉnh kết quả của mình.');
    const line = this.lineOr404(card, lineId);
    const meta = await this.meta(line.kpiCode);
    if (!meta) throw new ConflictException('Chỉ tiêu không còn trong thư viện.');
    const input = parseInput(AdjustInput, body);
    await this.prisma.$transaction(async (tx) => {
      const point = bandPoint(bandsOf(line.bands), meta.direction, input.giaTri);
      await tx.kpiScorecardLine.update({ where: { id: line.id }, data: { adjustedValue: input.giaTri, adjustReason: input.lyDo, adjustedById: me.userId, adjustedAt: new Date(), score: point === null ? null : formatPoint(point) } });
      const all = await tx.kpiScorecardLine.findMany({ where: { scorecardId: card.id } });
      const total = totalPoint(all.map((l) => ({ point: l.score === null ? null : BigInt(l.score.mul(10_000).toFixed(0)), weightBp: l.weightBp })));
      await tx.kpiScorecard.update({ where: { id: card.id }, data: { totalScore: formatPoint(total) } });
      await writeAudit(tx, { entityType: 'KpiScorecardLine', entityId: line.id, action: 'DIEU_CHINH', projectId: card.projectId, userId: me.userId, before: { giaTriMayTinh: line.computedValue, giaTriNhapTay: line.manualValue, giaTriDieuChinh: line.adjustedValue }, after: { giaTriDieuChinh: input.giaTri, lyDo: input.lyDo } });
    });
    return this.detailView(me, card.id);
  }

  /** Duyệt kết quả: quyết định của cấp đang chờ ở bộ luồng duyệt chung (loại KPI). Người thuộc đối tượng, người chốt, người nhập tay bị loại. */
  @Post('chi-tieu/bo/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    if (card.status !== 'CHO_DUYET') throw new ConflictException(card.status === 'DA_DUYET' ? 'Bộ chỉ tiêu đã được duyệt.' : 'Bộ chỉ tiêu chưa chốt kỳ.');
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người thuộc đối tượng được đánh giá không duyệt kết quả của mình.');
    const { thayCho, nhanXet } = parseInput(DecideInput, body ?? {});
    const excluded = await this.excludedApprovers(card);
    if (card.objectKind === 'CA_NHAN') return this.approvePersonal(me, card, thayCho ?? null, nhanXet ?? null, excluded);
    await this.prisma.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'KPI', card.id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: await this.legacyApproval(card, excluded) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'DUYET_CAP', projectId: card.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'DUYET', projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return this.detailView(me, card.id);
  }

  /** Trả lại: về đang theo dõi, bỏ bản chụp và điều chỉnh (chốt lại sẽ chụp lại). */
  @Post('chi-tieu/bo/:id/tra-lai')
  async returnBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    if (card.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được bộ chỉ tiêu đang chờ duyệt.');
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người thuộc đối tượng được đánh giá không duyệt kết quả của mình.');
    const { lyDo, thayCho } = parseInput(ReturnInput, body);
    const excluded = await this.excludedApprovers(card);
    const legacy = await this.legacyApproval(card, excluded);
    await this.prisma.$transaction(async (tx) => {
      // M20-6e: bộ cá nhân cũng trả lại qua phiên M14 (người trả lại phải là người duyệt được cấp đang chờ, hoặc người được ủy quyền).
      await decideDocumentApproval(tx, this.prisma, me, 'KPI', card.id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy });
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'CHO_DUYET' }, data: { status: 'DANG_THEO_DOI', returnReason: lyDo, totalScore: null, closedAt: null, closedById: null } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      await tx.kpiScorecardLine.updateMany({ where: { scorecardId: card.id }, data: { computedValue: null, computedDetail: Prisma.DbNull, computedAt: null, adjustedValue: null, adjustReason: null, adjustedById: null, adjustedAt: null, score: null } });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'TRA_LAI', projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'DANG_THEO_DOI', lyDo } });
    });
    return this.detailView(me, card.id);
  }

  // ---------------------------------------------------------------- M20-6b: ba bước đánh giá cá nhân

  /** Bước 1 — nhân viên tự đánh giá (cấu hình `kpiCaNhan.coTuDanhGia`). Chỉ chính nhân viên, sau khi chốt kỳ, mỗi vòng một lần. */
  @Post('chi-tieu/bo/:id/tu-danh-gia')
  async selfReview(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.personalCardUnderReview(me, id);
    const config = await kpiCaNhanConfig(this.prisma);
    if (!config.coTuDanhGia) throw new ConflictException('Cấu hình hiện không có bước tự đánh giá.');
    const employee = await this.prisma.employee.findUnique({ where: { id: card.employeeId! }, select: { userId: true } });
    if (!employee?.userId || employee.userId !== me.userId) throw new ForbiddenException('Chỉ nhân viên được đánh giá mới tự đánh giá.');
    const done = await this.doneSteps(card);
    if (done.has('QUAN_LY_DANH_GIA')) throw new ConflictException('Quản lý đã đánh giá vòng này; không tự đánh giá được nữa.');
    await this.saveStep(me, card, 'TU_DANH_GIA', parseInput(StepInput, body ?? {}), null, false);
    return this.detailView(me, card.id);
  }

  /**
   * M20-7b (docs/53 mục 6.3): danh sách tài khoản nội bộ đang hoạt động (chỉ mã và họ tên) để phòng nhân sự chọn người đánh giá thay.
   * Chỉ người có KPI_CA_NHAN_CAU_HINH (người được gọi API chỉ định) mới gọi được.
   */
  @Get('chi-tieu/ca-nhan/nguoi-danh-gia-thay')
  async delegateCandidates(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng bộ chỉ tiêu.');
    requirePermission(me, 'KPI_CA_NHAN_CAU_HINH', null);
    const users = await this.prisma.user.findMany({ where: { active: true, external: false }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } });
    return users.map((u) => ({ id: u.id, hoTen: u.fullName }));
  }

  /** Phòng nhân sự chỉ định người đánh giá thay quản lý trực tiếp (quản lý vắng), bắt buộc lý do. */
  @Post('chi-tieu/bo/:id/chi-dinh-quan-ly')
  async delegateManager(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.viewable(me, id);
    if (card.objectKind !== 'CA_NHAN') throw new BadRequestException('Chỉ bộ chỉ tiêu cá nhân mới có bước quản lý đánh giá.');
    requirePermission(me, 'KPI_CA_NHAN_CAU_HINH', null);
    if (card.status !== 'NHAP' && card.status !== 'DANG_THEO_DOI' && card.status !== 'CHO_DUYET') throw new ConflictException('Bộ chỉ tiêu đã duyệt.');
    if ((await this.doneSteps(card)).has('QUAN_LY_DANH_GIA')) throw new ConflictException('Bước quản lý của vòng này đã ghi.');
    const input = parseInput(DelegateInput, body);
    const members = await this.subjectMembers(card);
    if (members.has(input.nguoiId) || members.has(me.userId)) throw new ForbiddenException('Không chỉ định chính người được đánh giá, và người được đánh giá không tự chỉ định.');
    const person = await this.prisma.user.findUnique({ where: { id: input.nguoiId }, select: { id: true, active: true, external: true } });
    if (!person || !person.active || person.external) throw new BadRequestException('Người được chỉ định phải là người dùng nội bộ đang hoạt động.');
    await this.prisma.$transaction(async (tx) => {
      await tx.kpiScorecard.update({ where: { id: card.id }, data: { managerDelegateId: input.nguoiId, managerDelegateReason: input.lyDo, managerDelegateById: me.userId } });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'CHI_DINH_QUAN_LY', projectId: null, userId: me.userId, before: { nguoiChiDinh: card.managerDelegateId }, after: { nguoiChiDinh: input.nguoiId, lyDo: input.lyDo } });
    });
    return this.detailView(me, card.id);
  }

  /**
   * Bước 2 — quản lý trực tiếp (hoặc người được chỉ định thay) chấm lại từng dòng nhập tay và dòng định tính. Chỉ tiêu tự động không sửa ở
   * đây (điều chỉnh có lý do theo KPI_DIEU_CHINH). Giá trị bước này thành giá trị của bộ đưa lên duyệt; các bước vẫn giữ riêng.
   */
  @Post('chi-tieu/bo/:id/quan-ly-danh-gia')
  async managerReview(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const card = await this.personalCardUnderReview(me, id);
    if ((await this.subjectMembers(card)).has(me.userId)) throw new ForbiddenException('Người được đánh giá không ghi bước quản lý của mình.');
    const manager = await this.directManagerUserId(card);
    const delegated = card.managerDelegateId === me.userId;
    if (manager !== me.userId && !delegated) throw new ForbiddenException('Chỉ quản lý trực tiếp hoặc người được phòng nhân sự chỉ định thay mới ghi bước quản lý.');
    const done = await this.doneSteps(card);
    if (done.has('QUAN_LY_DANH_GIA')) throw new ConflictException('Bước quản lý của vòng này đã ghi; các bước không sửa, không ghi đè.');
    const config = await kpiCaNhanConfig(this.prisma);
    const blocked = managerStepBlocked(config, iso(card.toDate), done.has('TU_DANH_GIA'), new Date());
    if (blocked) throw new ConflictException(blocked);
    await this.saveStep(me, card, 'QUAN_LY_DANH_GIA', parseInput(StepInput, body ?? {}), delegated && manager !== me.userId ? card.managerDelegateReason : null, true);
    return this.detailView(me, card.id);
  }

  /** Bộ cá nhân đang ở bước đánh giá (đã chốt, chưa duyệt) mà người này xem được. */
  private async personalCardUnderReview(me: UserContext, id: string): Promise<Scorecard> {
    const card = await this.viewable(me, id);
    if (card.objectKind !== 'CA_NHAN' || !card.employeeId) throw new BadRequestException('Chỉ bộ chỉ tiêu cá nhân mới có các bước đánh giá.');
    if (card.status !== 'CHO_DUYET') throw new ConflictException(card.status === 'DA_DUYET' ? 'Bộ chỉ tiêu đã duyệt.' : 'Chỉ đánh giá sau khi chốt kỳ.');
    return card;
  }

  private async doneSteps(card: { id: string; reviewRound: number }): Promise<Set<ReviewStep>> {
    const rows = await this.prisma.kpiPersonalReview.findMany({ where: { scorecardId: card.id, round: card.reviewRound }, select: { step: true } });
    return new Set(rows.map((r) => r.step as ReviewStep));
  }

  private async directManagerUserId(card: { employeeId: string | null }): Promise<string | null> {
    return directManagerUserIdOf(this.prisma, card.employeeId);
  }

  /**
   * Cách duyệt bộ cá nhân đang áp (M20-6e): có phiên M14 đang chờ thì đọc từ phiên (cấp "trưởng đơn vị của nhân viên" đã chụp người); chưa có
   * phiên thì dự kiến theo bảng mặc định (`personalApprovalRouteOf`).
   */
  private async personalApprovalRoute(card: { id: string; employeeId: string | null }): Promise<PersonalApprovalRoute> {
    const active = await this.prisma.approvalRequest.findFirst({ where: { docType: 'KPI', docId: card.id, status: 'DANG_DUYET' }, select: { levels: true } });
    if (active) {
      const person = ((active.levels ?? []) as unknown as LevelSpec[]).find((l) => isPersonLevel(l) && (l.nguoiCuThe ?? []).length > 0);
      return person ? { kind: 'TRUONG_DON_VI', userId: person.nguoiCuThe![0]! } : { kind: 'M14' };
    }
    return personalApprovalRouteOf(this.prisma, card.employeeId);
  }

  /**
   * Thông tin chứng từ đưa cho bộ chung (M20-6e). Bộ cá nhân: người trình ghi trên phiên là chính nhân viên được đánh giá (docs/53 mục 4.6 —
   * người được đánh giá không tự duyệt; người lập, chốt bộ thường là trưởng đơn vị, cũng là người duyệt mặc định nên không bị loại). Nhân viên
   * không có tài khoản thì người trình là người thao tác. Bộ dự án, đơn vị: như M18-1 (người chốt là người lập).
   */
  private async approvalInfo(card: Scorecard, actorId: string | null, excluded: string[]): Promise<{ info: DocInfo; submittedById: string | null }> {
    if (card.objectKind !== 'CA_NHAN') return { info: this.docInfo(card, actorId, excluded), submittedById: null };
    const employee = card.employeeId ? await this.prisma.employee.findUnique({ where: { id: card.employeeId }, select: { userId: true } }) : null;
    const subjectUser = employee?.userId ?? null;
    return { info: { ...this.docInfo(card, subjectUser, excluded), employeeId: card.employeeId }, submittedById: subjectUser };
  }

  /** Dựng phiên cho bộ đã chốt trước khi nối M14 (chưa có phiên) — người trình gốc theo `approvalInfo`. */
  private async legacyApproval(card: Scorecard, excluded: string[]) {
    const { info, submittedById } = await this.approvalInfo(card, card.closedById, excluded);
    return { info, submittedById: submittedById ?? card.closedById, submittedAt: card.closedAt };
  }

  /** Bước 3 — duyệt bộ cá nhân: cần bước quản lý của vòng này; ghi bước DUYET (điểm tổng lúc duyệt). */
  private async approvePersonal(me: UserContext, card: Scorecard, thayCho: string | null, nhanXet: string | null, excluded: string[]) {
    if (!(await this.doneSteps(card)).has('QUAN_LY_DANH_GIA')) throw new ConflictException('Chưa có bước quản lý trực tiếp đánh giá; chưa duyệt được.');
    if (excluded.includes(me.userId)) throw new ForbiddenException('Người đã nhập giá trị hoặc đánh giá bộ này không duyệt bộ này.');
    const route = await this.personalApprovalRoute(card);
    const legacy = await this.legacyApproval(card, excluded);
    const fresh = await this.prisma.kpiScorecard.findUniqueOrThrow({ where: { id: card.id }, select: { totalScore: true } });
    await this.prisma.$transaction(async (tx) => {
      // M20-6e: luôn qua phiên M14 (ai duyệt được, ủy quyền, nhiều cấp do bảng hạn mức loại KPI quyết định). Bước DUYET của phân hệ KPI chỉ
      // ghi khi phiên đã duyệt xong mọi cấp.
      const result = await decideDocumentApproval(tx, this.prisma, me, 'KPI', card.id, { decision: 'DUYET', onBehalfOfId: thayCho, legacy });
      const requestId = result.requestId;
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'DUYET_CAP', projectId: null, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      await tx.kpiPersonalReview.create({ data: { scorecardId: card.id, round: card.reviewRound, step: 'DUYET', reviewerId: me.userId, comment: nhanXet, totalScore: fresh.totalScore } });
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: 'DUYET', projectId: null, userId: me.userId, before: { trangThai: card.status }, after: { trangThai: 'DA_DUYET', cachDuyet: route.kind, phienDuyet: requestId } });
    });
    return this.detailView(me, card.id);
  }

  /**
   * Ghi một bước: giá trị dòng nhập tay lấy theo bước này, thiếu thì theo bước trước của vòng, rồi theo giá trị đã nhập trước chốt; dòng tự
   * động lấy số đã chụp (gồm điều chỉnh). Điểm dòng theo bậc, điểm tổng theo trọng số. Bước quản lý (`apply`) ghi giá trị vào bộ.
   */
  private async saveStep(me: UserContext, card: Scorecard, step: ReviewStep, input: z.infer<typeof StepInput>, onBehalfReason: string | null, apply: boolean): Promise<void> {
    const given = new Map<string, z.infer<typeof StepLineInput>>();
    for (const d of input.dong ?? []) {
      if (given.has(d.dongId)) throw new BadRequestException('Một dòng chỉ ghi một lần trong bước.');
      this.lineOr404(card, d.dongId);
      given.set(d.dongId, d);
    }
    const previous = await this.prisma.kpiPersonalReview.findMany({ where: { scorecardId: card.id, round: card.reviewRound }, orderBy: { createdAt: 'asc' } });
    const prevValue = new Map<string, string>();
    for (const r of previous) for (const ls of (Array.isArray(r.lineScores) ? r.lineScores : []) as { dongId?: string; giaTri?: string | null }[]) if (ls.dongId && ls.giaTri != null) prevValue.set(ls.dongId, ls.giaTri);
    const scored: { point: bigint | null; weightBp: number }[] = [];
    const lineScores: { dongId: string; giaTri: string | null; diem: string | null; nhanXet: string | null }[] = [];
    const updates: { id: string; manualValue: bigint | null; point: bigint | null }[] = [];
    const problems: string[] = [];
    for (const l of card.lines) {
      const meta = await this.meta(l.kpiCode);
      const g = given.get(l.id);
      if (!meta) { scored.push({ point: null, weightBp: l.weightBp }); continue; }
      if (!meta.manual && g?.giaTri != null) problems.push(`Dòng ${l.sortOrder + 1}: chỉ tiêu tự động không chấm tay (điều chỉnh có lý do theo quyền KPI_DIEU_CHINH).`);
      let value: bigint | null;
      if (meta.manual) {
        value = g?.giaTri != null ? g.giaTri : prevValue.has(l.id) ? BigInt(prevValue.get(l.id)!) : l.manualValue;
        if (value === null && step === 'QUAN_LY_DANH_GIA') problems.push(`Dòng ${l.sortOrder + 1}: chỉ tiêu nhập tay ${meta.name} chưa có giá trị.`);
      } else {
        value = effectiveValue({ adjustedValue: l.adjustedValue, manualValue: l.manualValue, computedValue: l.computedValue }, false);
      }
      const point = bandPoint(bandsOf(l.bands), meta.direction, value);
      scored.push({ point, weightBp: l.weightBp });
      lineScores.push({ dongId: l.id, giaTri: meta.manual && value !== null ? value.toString() : null, diem: point === null ? null : formatPoint(point), nhanXet: g?.nhanXet || null });
      if (meta.manual) updates.push({ id: l.id, manualValue: value, point });
    }
    if (problems.length) throw new BadRequestException({ message: 'Chưa ghi được bước đánh giá.', chiTiet: problems });
    const total = totalPoint(scored);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.kpiPersonalReview.create({ data: { scorecardId: card.id, round: card.reviewRound, step, reviewerId: me.userId, onBehalfReason, lineScores: lineScores as unknown as Prisma.InputJsonValue, comment: input.nhanXet || null, totalScore: formatPoint(total) } });
        if (apply) {
          const now = new Date();
          for (const u of updates) await tx.kpiScorecardLine.update({ where: { id: u.id }, data: { manualValue: u.manualValue, manualEnteredById: me.userId, manualEnteredAt: now, evidenceNote: input.nhanXet || REVIEW_STEP_LABELS[step], score: u.point === null ? null : formatPoint(u.point) } });
          await tx.kpiScorecard.update({ where: { id: card.id }, data: { totalScore: formatPoint(total) } });
        }
        await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action: step, projectId: null, userId: me.userId, after: { vong: card.reviewRound, diemTong: formatPoint(total), thayCho: onBehalfReason } });
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('Bước này của vòng đánh giá đã ghi; các bước không sửa, không ghi đè.');
      throw e;
    }
  }

  /** Phần đánh giá trong chi tiết bộ cá nhân: các bước (mọi vòng), người duyệt theo quy tắc, hạn bước, cảnh báo phân bổ cho người duyệt. */
  private async personalReviewView(card: Scorecard, config: Awaited<ReturnType<typeof kpiCaNhanConfig>>) {
    const reviews = await this.prisma.kpiPersonalReview.findMany({ where: { scorecardId: card.id }, orderBy: [{ round: 'asc' }, { createdAt: 'asc' }] });
    const route = await this.personalApprovalRoute(card);
    const managerId = await this.directManagerUserId(card);
    const people = await userNames(this.prisma, [...reviews.map((r) => r.reviewerId), managerId, card.managerDelegateId, route.kind === 'TRUONG_DON_VI' ? route.userId : null]);
    const done = new Set(reviews.filter((r) => r.round === card.reviewRound).map((r) => r.step as ReviewStep));
    const deadlines = stepDeadlines(config, iso(card.toDate));
    let warnings: string[] = [];
    if (card.status === 'CHO_DUYET' && config.phanBo.length && card.orgUnitId) {
      const table = gradeTableAt(config, iso(card.toDate));
      const peers = await this.prisma.kpiScorecard.findMany({ where: { objectKind: 'CA_NHAN', orgUnitId: card.orgUnitId, fromDate: card.fromDate, toDate: card.toDate, status: { in: ['CHO_DUYET', 'DA_DUYET'] }, totalScore: { not: null } }, select: { totalScore: true } });
      warnings = allocationWarnings(config.phanBo, peers.map((p) => gradeOf(table, BigInt(p.totalScore!.mul(10_000).toFixed(0)))));
    }
    return {
      vongDanhGia: card.reviewRound,
      buocDangCho: card.status === 'CHO_DUYET' ? pendingStep(config, done) : null,
      hanBuoc: { TU_DANH_GIA: config.coTuDanhGia ? deadlines.TU_DANH_GIA : null, QUAN_LY_DANH_GIA: deadlines.QUAN_LY_DANH_GIA, DUYET: deadlines.DUYET },
      quanLyTrucTiep: managerId ? { id: managerId, hoTen: people.get(managerId) ?? null } : null,
      nguoiChiDinhThay: card.managerDelegateId ? { id: card.managerDelegateId, hoTen: people.get(card.managerDelegateId) ?? null, lyDo: card.managerDelegateReason } : null,
      cachDuyet: route.kind,
      nguoiDuyetTheoQuyTac: route.kind === 'TRUONG_DON_VI' ? { id: route.userId, hoTen: people.get(route.userId) ?? null } : null,
      canhBaoPhanBo: warnings,
      danhGia: reviews.map((r) => ({
        id: r.id, vong: r.round, buoc: r.step, tenBuoc: REVIEW_STEP_LABELS[r.step as ReviewStep], nguoi: { id: r.reviewerId, hoTen: people.get(r.reviewerId) ?? null }, luc: r.createdAt,
        thayChoLyDo: r.onBehalfReason, nhanXet: r.comment, diemTong: r.totalScore === null ? null : r.totalScore.toFixed(4), dong: r.lineScores,
      })),
    };
  }

  // ---------------------------------------------------------------- M20-6: bộ chỉ tiêu cá nhân

  /** Danh sách bộ cá nhân người xem được (mục 4.8). Có bộ của người khác thì ghi nhật ký truy cập HO_SO_NHAN_SU. */
  @Get('chi-tieu/ca-nhan')
  async personalList(@CurrentUser() me: UserContext, @Query('donViId') donViId?: string, @Query('nhanVienId') nhanVienId?: string, @Query('tuNgay') tuNgay?: string) {
    const visible = await this.visiblePersonal(me, { donViId, nhanVienId, tuNgay });
    const others = visible.filter((v) => !v.self);
    if (others.length) await this.prisma.accessLog.create({ data: { kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_NHAN_SU', projectId: null, method: 'GET', path: 'chi-tieu/ca-nhan', detail: { soBoCuaNguoiKhac: others.length } } });
    const config = await kpiCaNhanConfig(this.prisma);
    const names = await this.subjectNames(visible.map((v) => v.card));
    // M20-7 (docs/53 mục 6.3): điểm từng bước của vòng đánh giá hiện tại và bước đang chờ, để bảng thẻ Cá nhân hiện cạnh nhau.
    const reviews = visible.length ? await this.prisma.kpiPersonalReview.findMany({ where: { scorecardId: { in: visible.map((v) => v.card.id) } }, select: { scorecardId: true, round: true, step: true, totalScore: true } }) : [];
    return {
      quyChe: regulationNotice(config),
      bo: visible.map(({ card, self }) => {
        const total = card.totalScore === null ? null : BigInt(card.totalScore.mul(10_000).toFixed(0));
        const locked = card.status === 'CHO_DUYET' || card.status === 'DA_DUYET';
        const mine = reviews.filter((r) => r.scorecardId === card.id && r.round === card.reviewRound);
        const stepPoint = (step: ReviewStep) => {
          const r = mine.find((x) => x.step === step);
          return r?.totalScore ? formatPoint(BigInt(r.totalScore.mul(10_000).toFixed(0))) : null;
        };
        return {
          ...this.header(card, names), laCuaToi: self, tongDiem: locked && total !== null ? formatPoint(total) : null, xepLoai: locked ? gradeOf(gradeTableAt(config, iso(card.toDate)), total) : null,
          diemTuDanhGia: stepPoint('TU_DANH_GIA'), diemQuanLy: stepPoint('QUAN_LY_DANH_GIA'), diemDuyet: stepPoint('DUYET'),
          buocDangCho: card.status === 'CHO_DUYET' ? pendingStep(config, new Set(mine.map((r) => r.step as ReviewStep))) : null,
        };
      }),
    };
  }

  /** Xuất Excel kết quả KPI cá nhân người xem được (khai ở sensitive-routes.ts: luôn ghi nhật ký HO_SO_NHAN_SU). */
  @Get('chi-tieu/ca-nhan/xuat-excel')
  async personalExport(@CurrentUser() me: UserContext, @Query('donViId') donViId?: string, @Query('tuNgay') tuNgay?: string): Promise<StreamableFile> {
    const visible = await this.visiblePersonal(me, { donViId, tuNgay });
    const config = await kpiCaNhanConfig(this.prisma);
    const names = await this.subjectNames(visible.map((v) => v.card));
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet('KPI ca nhan');
    ws.addRow(['Kết quả chỉ tiêu cá nhân']).font = { bold: true, size: 13 };
    ws.addRow([regulationNotice(config).ghiChu]);
    ws.addRow([]);
    ws.addRow(['Nhân viên', 'Loại kỳ', 'Từ ngày', 'Đến ngày', 'Trạng thái', 'Tổng điểm (đã chốt)', 'Xếp loại']).font = { bold: true };
    for (const { card } of visible) {
      const total = card.totalScore === null ? null : BigInt(card.totalScore.mul(10_000).toFixed(0));
      const locked = card.status === 'CHO_DUYET' || card.status === 'DA_DUYET';
      ws.addRow([names.get(card.employeeId ?? '') ?? '', card.periodKind, iso(card.fromDate), iso(card.toDate), STATUS_TEXT[card.status] ?? card.status, locked && total !== null ? formatPoint(total) : '', (locked ? gradeOf(gradeTableAt(config, iso(card.toDate)), total) : null) ?? '']);
    }
    [30, 10, 12, 12, 14, 18, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    const content = Buffer.from(await workbook.xlsx.writeBuffer());
    return new StreamableFile(content, { type: XLSX_MIME, disposition: 'attachment; filename="kpi-ca-nhan.xlsx"' });
  }

  /**
   * M20-6d (docs/53 mục 4.6): bảng so sánh điểm cá nhân trong một đơn vị với điểm bộ của đơn vị, cùng kỳ (từ ngày – đến ngày). Chỉ so điểm đã
   * chốt (chờ duyệt, đã duyệt). Bộ cá nhân theo quyền xem cá nhân (mục 4.8; xem bộ của người khác ghi nhật ký HO_SO_NHAN_SU); bộ đơn vị theo
   * quyền xem bộ đơn vị của M18 — không xem được thì điểm đơn vị trống. Chênh lệch = điểm cá nhân − điểm đơn vị (phần vạn điểm, không làm tròn).
   */
  @Get('chi-tieu/ca-nhan/so-sanh')
  async personalVsUnit(@CurrentUser() me: UserContext, @Query('donViId') donViId?: string, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    if (!donViId || !tuNgay || !denNgay) throw new BadRequestException('Cần chọn đơn vị, từ ngày và đến ngày của kỳ.');
    const unitId = parseInput(zUuid, donViId);
    const from = parseInput(zDate, tuNgay);
    const to = parseInput(zDate, denNgay);
    const sameKy = (c: { fromDate: Date; toDate: Date }) => c.fromDate.getTime() === from.getTime() && c.toDate.getTime() === to.getTime();
    const visible = (await this.visiblePersonal(me, { donViId: unitId })).filter((v) => sameKy(v.card));
    const others = visible.filter((v) => !v.self);
    if (others.length) await this.prisma.accessLog.create({ data: { kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_NHAN_SU', projectId: null, method: 'GET', path: 'chi-tieu/ca-nhan/so-sanh', detail: { donViId: unitId, soBoCuaNguoiKhac: others.length } } });
    const scaledOf = (c: { status: string; totalScore: Prisma.Decimal | null }): bigint | null =>
      (c.status === 'CHO_DUYET' || c.status === 'DA_DUYET') && c.totalScore !== null ? BigInt(c.totalScore.mul(10_000).toFixed(0)) : null;
    const unitCards = await this.prisma.kpiScorecard.findMany({ where: { objectKind: 'DON_VI', orgUnitId: unitId, fromDate: from, toDate: to }, orderBy: { createdAt: 'asc' } });
    const units = await this.myUnits(me);
    const unitCard = unitCards.find((c) => this.canView(me, c, units)) ?? null;
    const unitScore = unitCard ? scaledOf(unitCard) : null;
    const config = await kpiCaNhanConfig(this.prisma);
    const names = await this.subjectNames(visible.map((v) => v.card));
    const unitNames = await this.subjectNames([{ projectId: null, orgUnitId: unitId }]);
    const rows = visible.map(({ card }) => {
      const score = scaledOf(card);
      return {
        boId: card.id,
        nhanVienId: card.employeeId,
        tenNhanVien: names.get(card.employeeId ?? '') ?? null,
        trangThai: card.status,
        tongDiem: score === null ? null : formatPoint(score),
        xepLoai: gradeOf(gradeTableAt(config, iso(card.toDate)), score),
        chenhLechVoiDonVi: score === null || unitScore === null ? null : formatPoint(score - unitScore),
      };
    });
    rows.sort((a, b) => (a.tenNhanVien ?? '').localeCompare(b.tenNhanVien ?? '', 'vi') || (a.boId < b.boId ? -1 : 1));
    return {
      quyChe: regulationNotice(config),
      donVi: {
        id: unitId,
        ten: unitNames.get(unitId) ?? null,
        boId: unitCard?.id ?? null,
        trangThai: unitCard?.status ?? null,
        tongDiem: unitScore === null ? null : formatPoint(unitScore),
        ghiChu: unitCard ? (unitScore === null ? 'Bộ chỉ tiêu của đơn vị chưa chốt kỳ nên chưa có điểm để so.' : null) : unitCards.length ? 'Bạn không có quyền xem bộ chỉ tiêu của đơn vị.' : 'Đơn vị chưa có bộ chỉ tiêu cho kỳ này.',
      },
      tuNgay: iso(from),
      denNgay: iso(to),
      dong: rows,
    };
  }

  /**
   * Tạo bộ cá nhân cho cả đơn vị (mục 4.6): mỗi nhân viên đang làm (không DA_NGHI) một bộ theo mẫu của chức danh, không có thì theo mẫu chọn;
   * bỏ qua (kèm lý do) người đã có bộ kỳ này, người không có mẫu, chính người lập. Một giao dịch.
   */
  @Post('chi-tieu/ca-nhan/tao-cho-don-vi')
  async personalBulk(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(BulkInput, body);
    const problem = periodProblem(input.loaiKy, input.tuNgay, input.denNgay);
    if (problem) throw new BadRequestException(problem);
    const from = parseInput(zDate, input.tuNgay);
    const to = parseInput(zDate, input.denNgay);
    if (!(await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị.');
    const unitIds = [input.donViId];
    if (input.gomDonViCon) {
      for (let i = 0; i < unitIds.length && i < 500; i += 1) {
        for (const c of await this.prisma.orgUnit.findMany({ where: { parentId: unitIds[i] }, select: { id: true } })) unitIds.push(c.id);
      }
    }
    let fallback: LineSpec[] | null = null;
    if (input.mauId) {
      const template = await this.prisma.kpiTemplate.findUnique({ where: { id: input.mauId } });
      if (!template || !template.active || template.objectKind !== 'CA_NHAN') throw new BadRequestException('Không tìm thấy mẫu bộ chỉ tiêu cá nhân đang dùng.');
      fallback = this.linesFromJson(template.lines);
    }
    const templates = await this.prisma.kpiTemplate.findMany({ where: { objectKind: 'CA_NHAN', active: true, jobTitleId: { not: null } }, orderBy: { createdAt: 'asc' } });
    const byTitle = new Map<string, { id: string; lines: LineSpec[] }>();
    for (const t of templates) if (t.jobTitleId && !byTitle.has(t.jobTitleId)) byTitle.set(t.jobTitleId, { id: t.id, lines: this.linesFromJson(t.lines) });
    const employees = await this.prisma.employee.findMany({ where: { orgUnitId: { in: unitIds }, status: { not: 'DA_NGHI' } }, select: { id: true, code: true, fullName: true, orgUnitId: true, jobTitleId: true }, orderBy: { code: 'asc' } });
    const created: { nhanVienId: string; hoTen: string; boId: string; mauId: string | null }[] = [];
    const skipped: { nhanVienId: string; hoTen: string; lyDo: string }[] = [];
    const plan: { employee: (typeof employees)[number]; lines: LineSpec[]; templateId: string | null }[] = [];
    let anyManage = false;
    for (const e of employees) {
      const access = await this.personalAccess(me, e.id);
      if (access.self) { skipped.push({ nhanVienId: e.id, hoTen: e.fullName, lyDo: 'Người lập không lập bộ của chính mình.' }); continue; }
      if (!access.manage) { skipped.push({ nhanVienId: e.id, hoTen: e.fullName, lyDo: 'Bạn không phải trưởng đơn vị của nhân viên này.' }); continue; }
      anyManage = true;
      if (await this.prisma.kpiScorecard.findFirst({ where: { objectKind: 'CA_NHAN', employeeId: e.id, fromDate: from, toDate: to }, select: { id: true } })) { skipped.push({ nhanVienId: e.id, hoTen: e.fullName, lyDo: 'Đã có bộ chỉ tiêu kỳ này.' }); continue; }
      const byJob = e.jobTitleId ? byTitle.get(e.jobTitleId) : undefined;
      if (!byJob && !fallback) { skipped.push({ nhanVienId: e.id, hoTen: e.fullName, lyDo: 'Chức danh chưa có mẫu bộ chỉ tiêu cá nhân và chưa chọn mẫu chung.' }); continue; }
      plan.push({ employee: e, lines: byJob ? byJob.lines : fallback!, templateId: byJob ? byJob.id : (input.mauId ?? null) });
    }
    if (!anyManage && employees.length) throw new ForbiddenException('Chỉ trưởng đơn vị hoặc phòng nhân sự lập bộ chỉ tiêu cá nhân.');
    await this.prisma.$transaction(async (tx) => {
      for (const p of plan) {
        const card = await tx.kpiScorecard.create({ data: { objectKind: 'CA_NHAN', employeeId: p.employee.id, orgUnitId: p.employee.orgUnitId, periodKind: input.loaiKy, fromDate: from, toDate: to, templateId: p.templateId, createdById: me.userId } });
        if (p.lines.length) await tx.kpiScorecardLine.createMany({ data: p.lines.map((l, i) => this.lineData(card.id, l, i)) });
        created.push({ nhanVienId: p.employee.id, hoTen: p.employee.fullName, boId: card.id, mauId: p.templateId });
      }
      await writeAudit(tx, { entityType: 'OrgUnit', entityId: input.donViId, action: 'TAO_BO_KPI_CA_NHAN', projectId: null, userId: me.userId, after: { ky: `${input.tuNgay} – ${input.denNgay}`, soBo: created.length, boQua: skipped.length } });
    });
    return { taoMoi: created, boQua: skipped };
  }

  @Get('chi-tieu/ca-nhan/cau-hinh')
  async personalConfig(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng bộ chỉ tiêu.');
    const config = await kpiCaNhanConfig(this.prisma);
    return { ...config, quyCheThongBao: regulationNotice(config), coTheSua: can(me, 'KPI_CA_NHAN_CAU_HINH', null) };
  }

  /** Cấu hình kpiCaNhan (mục 3.3). Sửa bảng thưởng thì bảng thưởng về "chưa duyệt" (ban giám đốc duyệt qua M14 — việc sau). */
  @Put('chi-tieu/ca-nhan/cau-hinh')
  async savePersonalConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KPI_CA_NHAN_CAU_HINH', null);
    const input = parseInput(PersonalConfigInput, body);
    const problems: string[] = [];
    const days = new Set<string>();
    for (const t of input.xepLoai) {
      if (days.has(t.hieuLucTu)) problems.push(`Hai bảng xếp loại cùng hiệu lực từ ${t.hieuLucTu}.`);
      days.add(t.hieuLucTu);
      for (const p of gradeTableProblems(t)) problems.push(`Bảng hiệu lực từ ${t.hieuLucTu}: ${p}`);
    }
    for (const t of input.thuong) if ((t.heSoPhanVan ?? null) === null && (t.soTien ?? null) === null) problems.push(`Thưởng của xếp loại ${t.xepLoai}: phải ghi hệ số hoặc số tiền.`);
    if (problems.length) throw new BadRequestException({ message: 'Cấu hình KPI cá nhân chưa hợp lệ.', chiTiet: problems });
    const before = await kpiCaNhanConfig(this.prisma);
    const thuongChanged = JSON.stringify(before.thuong) !== JSON.stringify(kpiCaNhanConfigFrom({ thuong: input.thuong }).thuong);
    const stored = { ...input, thuongDaDuyet: thuongChanged ? false : before.thuongDaDuyet };
    const normalized = kpiCaNhanConfigFrom(stored);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: KPI_CA_NHAN_SETTING_KEY }, create: { key: KPI_CA_NHAN_SETTING_KEY, value: normalized as unknown as Prisma.InputJsonValue }, update: { value: normalized as unknown as Prisma.InputJsonValue } });
      // M20-6c: bảng thưởng đổi khi đang chờ duyệt — bản chờ duyệt không còn là bảng đang dùng: hủy phiên, đánh dấu THAY_THE.
      if (thuongChanged) {
        const pending = await tx.kpiBonusTable.findMany({ where: { status: 'CHO_DUYET' }, select: { id: true } });
        for (const b of pending) {
          await cancelDocumentApproval(tx, me, 'BANG_THUONG_KPI', b.id, 'Bảng thưởng đã được sửa ở cấu hình KPI cá nhân.');
          await tx.kpiBonusTable.update({ where: { id: b.id }, data: { status: 'THAY_THE', decidedAt: new Date() } });
        }
      }
      await writeAudit(tx, { entityType: 'AppSetting', entityId: KPI_CA_NHAN_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: normalized });
    });
    return { ...normalized, quyCheThongBao: regulationNotice(normalized), coTheSua: true };
  }

  // ---------------------------------------------------------------- M20-6c: duyệt bảng thưởng KPI (M14 loại BANG_THUONG_KPI)

  /** Các lần trình bảng thưởng (mới nhất trước) — người có KPI_CA_NHAN_CAU_HINH hoặc ban giám đốc (vai trò duyệt mặc định). */
  @Get('chi-tieu/ca-nhan/bang-thuong')
  async bonusTables(@CurrentUser() me: UserContext) {
    this.requireBonusViewer(me);
    const [rows, config] = await Promise.all([this.prisma.kpiBonusTable.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }), kpiCaNhanConfig(this.prisma)]);
    return { bangHienTai: config.thuong, daDuyet: config.thuongDaDuyet, lanTrinh: rows.map((r) => this.bonusView(r, config)) };
  }

  /** Trình bảng thưởng đang ở cấu hình (chụp lại) cho ban giám đốc duyệt. */
  @Post('chi-tieu/ca-nhan/bang-thuong/trinh')
  async submitBonusTable(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KPI_CA_NHAN_CAU_HINH', null);
    const input = parseInput(BonusSubmitInput, body ?? {});
    const config = await kpiCaNhanConfig(this.prisma);
    if (config.thuong.length === 0) throw new ConflictException('Bảng thưởng đang trống — chưa có gì để trình.');
    if (config.thuongDaDuyet) throw new ConflictException('Bảng thưởng hiện tại đã được duyệt.');
    const row = await this.prisma.$transaction(async (tx) => {
      if (await tx.kpiBonusTable.findFirst({ where: { status: 'CHO_DUYET' }, select: { id: true } })) throw new ConflictException('Đang có một bảng thưởng chờ duyệt.');
      const created = await tx.kpiBonusTable.create({ data: { content: config.thuong as unknown as Prisma.InputJsonValue, createdById: me.userId, note: input.ghiChu } });
      await startDocumentApproval(tx, this.prisma, me, 'BANG_THUONG_KPI', created.id, this.bonusInfo(created));
      await writeAudit(tx, { entityType: 'KpiBonusTable', entityId: created.id, action: 'TRINH', projectId: null, userId: me.userId, after: { bang: config.thuong } });
      return created;
    });
    return this.bonusView(row, config);
  }

  @Post('chi-tieu/ca-nhan/bang-thuong/:id/duyet')
  async approveBonusTable(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(BonusDecideInput, body ?? {});
    const row = await this.pendingBonus(id);
    await this.prisma.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'BANG_THUONG_KPI', row.id, { decision: 'DUYET', comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, legacy: { info: this.bonusInfo(row), submittedById: row.createdById, submittedAt: row.createdAt } });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'KpiBonusTable', entityId: row.id, action: 'DUYET_CAP', projectId: null, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.kpiBonusTable.updateMany({ where: { id: row.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', decidedById: me.userId, decidedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Bảng thưởng vừa được người khác xử lý. Hãy tải lại.');
      // Bảng trong cấu hình vẫn đúng bản chụp thì đánh dấu đã duyệt (sửa bảng khi chờ duyệt đã chuyển bản này sang THAY_THE).
      const setting = await tx.appSetting.findUnique({ where: { key: KPI_CA_NHAN_SETTING_KEY } });
      const current = kpiCaNhanConfigFrom(setting?.value);
      const same = JSON.stringify(current.thuong) === JSON.stringify(kpiCaNhanConfigFrom({ thuong: row.content }).thuong);
      if (same) {
        const value = { ...current, thuongDaDuyet: true };
        await tx.appSetting.update({ where: { key: KPI_CA_NHAN_SETTING_KEY }, data: { value: value as unknown as Prisma.InputJsonValue } });
      }
      await writeAudit(tx, { entityType: 'KpiBonusTable', entityId: row.id, action: 'DUYET', projectId: null, userId: me.userId, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId, apDung: same } });
    });
    return this.bonusTables(me);
  }

  @Post('chi-tieu/ca-nhan/bang-thuong/:id/tra-lai')
  async returnBonusTable(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(BonusReturnInput, body);
    const row = await this.pendingBonus(id);
    await this.prisma.$transaction(async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'BANG_THUONG_KPI', row.id, { decision: 'TRA_LAI', comment: input.lyDo, onBehalfOfId: input.thayCho ?? null, legacy: { info: this.bonusInfo(row), submittedById: row.createdById, submittedAt: row.createdAt } });
      const changed = await tx.kpiBonusTable.updateMany({ where: { id: row.id, status: 'CHO_DUYET' }, data: { status: 'TRA_LAI', decidedById: me.userId, decidedAt: new Date(), returnReason: input.lyDo } });
      if (changed.count !== 1) throw new ConflictException('Bảng thưởng vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'KpiBonusTable', entityId: row.id, action: 'TRA_LAI', projectId: null, userId: me.userId, after: { lyDo: input.lyDo } });
    });
    return this.bonusTables(me);
  }

  private async pendingBonus(id: string) {
    const row = await this.prisma.kpiBonusTable.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy lần trình bảng thưởng.');
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Bảng thưởng này không còn chờ duyệt.');
    return row;
  }

  private bonusInfo(r: { createdById: string; createdAt: Date }): DocInfo {
    return { projectId: null, contractId: null, amount: null, days: null, creatorId: r.createdById, title: `Bảng thưởng KPI cá nhân trình ngày ${r.createdAt.toISOString().slice(0, 10)}` };
  }

  private bonusView(r: { id: string; content: unknown; status: string; note: string | null; createdById: string; createdAt: Date; decidedById: string | null; decidedAt: Date | null; returnReason: string | null }, config: { thuong: unknown }) {
    const content = kpiCaNhanConfigFrom({ thuong: r.content }).thuong;
    return {
      id: r.id, trangThai: r.status, bang: content, laBangHienTai: JSON.stringify(content) === JSON.stringify(config.thuong), ghiChu: r.note,
      nguoiTrinhId: r.createdById, trinhLuc: r.createdAt, nguoiQuyetDinhId: r.decidedById, quyetDinhLuc: r.decidedAt, lyDoTraLai: r.returnReason,
    };
  }

  private requireBonusViewer(me: UserContext): void {
    if (me.external || !(can(me, 'KPI_CA_NHAN_CAU_HINH', null) || me.roles.some((r) => r.projectId === null && (r.role === 'BAN_GIAM_DOC' || r.role === 'QUAN_TRI')))) throw new ForbiddenException('Chỉ người cấu hình KPI cá nhân hoặc ban giám đốc xem được bảng thưởng.');
  }

  private async visiblePersonal(me: UserContext, filter: { donViId?: string; nhanVienId?: string; tuNgay?: string }) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng bộ chỉ tiêu.');
    const where: Prisma.KpiScorecardWhereInput = { objectKind: 'CA_NHAN' };
    if (filter.donViId) where.orgUnitId = parseInput(zUuid, filter.donViId);
    if (filter.nhanVienId) where.employeeId = parseInput(zUuid, filter.nhanVienId);
    if (filter.tuNgay) where.toDate = { gte: parseInput(zDate, filter.tuNgay) };
    const rows = await this.prisma.kpiScorecard.findMany({ where, orderBy: [{ fromDate: 'desc' }, { createdAt: 'asc' }] });
    const cache = new Map<string, PersonalAccess>();
    const out: { card: (typeof rows)[number]; self: boolean }[] = [];
    for (const r of rows) {
      if (!r.employeeId) continue;
      let access = cache.get(r.employeeId);
      if (!access) {
        access = await this.personalAccess(me, r.employeeId);
        cache.set(r.employeeId, access);
      }
      if (access.view) out.push({ card: r, self: access.self });
    }
    return out;
  }

  /** Bản ghi gốc của một dòng: bản chụp lúc chốt (nếu đã chốt) hoặc tính lúc xem; che số tiền theo quyền người xem. */
  @Get('chi-tieu/bo/:id/dong/:lineId/ban-ghi')
  async records(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('lineId') lineId: string) {
    const card = await this.viewable(me, id);
    const line = this.lineOr404(card, lineId);
    await this.logPersonalView(me, card, 'chi-tieu/bo/:id/dong/:lineId/ban-ghi');
    const meta = await this.meta(line.kpiCode);
    if (!meta || meta.manual) return { maChiTieu: line.kpiCode, banGhi: [], ghiChu: meta?.manual ? 'Chỉ tiêu nhập tay: xem minh chứng ở dòng.' : null };
    const scope = this.scopeOf(card, line);
    const sees = this.seesRecordValues(me, scope, meta);
    if (line.computedAt) {
      const detail = (line.computedDetail ?? {}) as { banGhi?: KpiRecord[]; ghiChu?: string | null };
      return { maChiTieu: line.kpiCode, tinhLuc: line.computedAt, banChup: true, banGhi: (detail.banGhi ?? []).map((r) => (sees ? r : { ...r, giaTri: null })), ghiChu: this.shownNote(me, scope, meta, detail.ghiChu ?? null) };
    }
    const result = await this.compute(me, card, line);
    return { maChiTieu: line.kpiCode, tinhLuc: new Date(), banChup: false, banGhi: (result?.records ?? []).map((r) => (sees ? r : { ...r, giaTri: null })), ghiChu: this.shownNote(me, scope, meta, result?.note ?? null) };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  /**
   * Quyền với bộ cá nhân của một nhân viên (docs/53 mục 4.6, 4.8). Chuỗi quản lý theo Employee.managerId (mọi cấp trên); trưởng đơn vị của
   * đơn vị nhân viên hoặc đơn vị cha. Người lập: trưởng đơn vị, hoặc KPI_LAP / KPI_CA_NHAN_CAU_HINH toàn công ty — không với bộ của chính mình.
   */
  private async personalAccess(me: UserContext, employeeId: string): Promise<PersonalAccess> {
    const none = { view: false, manage: false, self: false };
    if (me.external) return none;
    const employee = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, userId: true, orgUnitId: true, managerId: true } });
    if (!employee) return none;
    const self = employee.userId === me.userId;
    const mine = await this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true } });
    let chain = false;
    let head = false;
    if (mine && !self) {
      let cursor = employee.managerId;
      for (let guard = 0; cursor && guard < 30 && !chain; guard += 1) {
        if (cursor === mine.id) chain = true;
        else cursor = (await this.prisma.employee.findUnique({ where: { id: cursor }, select: { managerId: true } }))?.managerId ?? null;
      }
      let unitId: string | null = employee.orgUnitId;
      for (let guard = 0; unitId && guard < 30 && !head; guard += 1) {
        const unit: { headEmployeeId: string | null; parentId: string | null } | null = await this.prisma.orgUnit.findUnique({ where: { id: unitId }, select: { headEmployeeId: true, parentId: true } });
        if (unit?.headEmployeeId === mine.id) head = true;
        else unitId = unit?.parentId ?? null;
      }
    }
    const manage = !self && (head || can(me, 'KPI_LAP', null) || can(me, 'KPI_CA_NHAN_CAU_HINH', null));
    const view = self || chain || head || manage || can(me, 'KPI_CA_NHAN_XEM_TOAN_BO', null);
    return { view, manage, self };
  }

  /** Lập, sửa dòng, nhập tay, chốt: bộ dự án/đơn vị theo KPI_LAP như M18; bộ cá nhân theo personalAccess. */
  private async requireManage(me: UserContext, card: { objectKind: string; projectId: string | null; employeeId: string | null }): Promise<void> {
    if (card.objectKind !== 'CA_NHAN') {
      requirePermission(me, 'KPI_LAP', card.projectId);
      return;
    }
    const access = card.employeeId ? await this.personalAccess(me, card.employeeId) : { view: false, manage: false, self: false };
    if (access.self) throw new ForbiddenException('Người được đánh giá không tự lập, sửa, chốt bộ chỉ tiêu của mình.');
    if (!access.manage) throw new ForbiddenException('Chỉ trưởng đơn vị hoặc phòng nhân sự sửa bộ chỉ tiêu cá nhân.');
  }

  /** PL-17 (docs/53 mục 4.8): xem bộ cá nhân của người khác ghi nhật ký truy cập nhóm HO_SO_NHAN_SU. Xem bộ của mình không ghi. */
  private async logPersonalView(me: UserContext, card: { id: string; objectKind: string; employeeId: string | null }, path: string): Promise<void> {
    if (card.objectKind !== 'CA_NHAN') return;
    const employee = card.employeeId ? await this.prisma.employee.findUnique({ where: { id: card.employeeId }, select: { userId: true } }) : null;
    if (employee?.userId === me.userId) return;
    await this.prisma.accessLog.create({ data: { kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_NHAN_SU', projectId: null, method: 'GET', path, detail: { boChiTieuId: card.id, nhanVienId: card.employeeId } } });
  }

  /** Mẫu cá nhân có thể gắn chức danh M19; mẫu dự án, đơn vị không có chức danh. */
  private async templateJobTitle(input: { doiTuong: string; chucDanhId?: string | null }): Promise<string | null> {
    if (!input.chucDanhId) return null;
    if (input.doiTuong !== 'CA_NHAN') throw new BadRequestException('Chỉ mẫu bộ cá nhân mới gắn chức danh.');
    if (!(await this.prisma.jobTitle.findUnique({ where: { id: input.chucDanhId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy chức danh.');
    return input.chucDanhId;
  }

  private requireAnyKpi(me: UserContext, viewOnly = false): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng bộ chỉ tiêu.');
    if (viewOnly) return; // danh sách tự lọc theo phạm vi (gồm người thuộc đơn vị không có quyền KPI)
    // M20-6: phòng nhân sự (KPI_CA_NHAN_*) xem thư viện, mẫu để lập bộ cá nhân.
    if (!canAnywhere(me, 'KPI_XEM') && !canAnywhere(me, 'KPI_LAP') && !can(me, 'KPI_CA_NHAN_XEM_TOAN_BO', null) && !can(me, 'KPI_CA_NHAN_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền xem bộ chỉ tiêu (cần quyền KPI_XEM).');
  }

  /** Mẫu dự án, đơn vị: KPI_LAP như M18. Mẫu cá nhân: thêm phòng nhân sự (KPI_CA_NHAN_CAU_HINH). */
  private requireTemplateEdit(me: UserContext, objectKind: string): void {
    if (objectKind === 'CA_NHAN' && can(me, 'KPI_CA_NHAN_CAU_HINH', null)) return;
    requirePermission(me, 'KPI_LAP', null);
  }

  private async myUnits(me: UserContext): Promise<Set<string>> {
    const units = new Set<string>();
    const employee = await this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true, orgUnitId: true } });
    if (!employee) return units;
    units.add(employee.orgUnitId);
    for (const u of await this.prisma.orgUnit.findMany({ where: { headEmployeeId: employee.id }, select: { id: true } })) units.add(u.id);
    return units;
  }

  private canView(me: UserContext, card: { objectKind: string; projectId: string | null; orgUnitId: string | null }, units: Set<string>): boolean {
    if (me.external) return false;
    if (card.objectKind === 'CA_NHAN') return false; // bộ cá nhân xét riêng bằng personalAccess (mục 4.8)
    if (card.objectKind === 'DU_AN') {
      if (!card.projectId || !inProjectSet(visibleProjects(me), card.projectId)) return false;
      return can(me, 'KPI_XEM', card.projectId) || can(me, 'KPI_LAP', card.projectId);
    }
    if (can(me, 'KPI_XEM', null) || can(me, 'KPI_LAP', null)) return true;
    return card.orgUnitId !== null && units.has(card.orgUnitId);
  }

  /** Bộ chỉ tiêu người này xem được; không xem được thì 404 (không lộ là có). */
  private async viewable(me: UserContext, id: string): Promise<Scorecard> {
    const card = await this.prisma.kpiScorecard.findUnique({ where: { id: parseInput(zUuid, id) }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    if (!card) throw new NotFoundException('Không tìm thấy bộ chỉ tiêu.');
    if (card.objectKind === 'CA_NHAN') {
      // M20-6b: người được phòng nhân sự chỉ định đánh giá thay quản lý cũng xem được bộ này.
      const delegated = !me.external && card.managerDelegateId === me.userId;
      if (me.external || !card.employeeId) throw new NotFoundException('Không tìm thấy bộ chỉ tiêu.');
      if (delegated || (await this.personalAccess(me, card.employeeId)).view) return card;
      // M20-6e: người đang được phiên M14 của bộ chờ duyệt (trưởng đơn vị của nhân viên, người được ủy quyền) xem được bộ để duyệt.
      if (card.status === 'CHO_DUYET' && (await approvalWaitersOf(this.prisma, card)).includes(me.userId)) return card;
      throw new NotFoundException('Không tìm thấy bộ chỉ tiêu.');
    }
    if (!this.canView(me, card, await this.myUnits(me))) throw new NotFoundException('Không tìm thấy bộ chỉ tiêu.');
    return card;
  }

  private lineOr404(card: Scorecard, lineId: string): Line {
    const line = card.lines.find((l) => l.id === lineId);
    if (!line) throw new NotFoundException('Không tìm thấy dòng chỉ tiêu.');
    return line;
  }

  private async meta(code: string): Promise<KpiMeta | null> {
    const personal = PERSONAL_KPI_BY_CODE.get(code);
    if (personal) return { code, name: personal.name, unit: personal.unit, direction: personal.direction, appliesTo: ['CA_NHAN'], manual: false, moneyPermission: null, coHam: true, description: personal.description };
    const auto = AUTO_KPI_BY_CODE.get(code);
    if (auto) return { code, name: auto.name, unit: auto.unit, direction: auto.direction, appliesTo: auto.appliesTo, manual: false, moneyPermission: auto.moneyPermission, coHam: auto.coHam, description: auto.description, recordValuePermission: auto.recordValuePermission, maskedNote: auto.maskedNote };
    const d = await this.prisma.kpiDefinition.findUnique({ where: { code } });
    return d ? { code, name: d.name, unit: d.unit, direction: d.direction as KpiDirection, appliesTo: d.appliesTo, manual: true, moneyPermission: null, coHam: false, description: d.description } : null;
  }

  private seesMoney(me: UserContext, card: { projectId: string | null }, meta: KpiMeta): boolean {
    return meta.moneyPermission === null || can(me, meta.moneyPermission, card.projectId);
  }

  /** Thấy số tiền từng bản ghi và ghi chú: quyền xem tiền của chỉ tiêu và (nếu khai) quyền riêng của bản ghi (M18-1b). */
  private seesRecordValues(me: UserContext, card: { projectId: string | null }, meta: KpiMeta): boolean {
    return this.seesMoney(me, card, meta) && (!meta.recordValuePermission || can(me, meta.recordValuePermission, card.projectId));
  }

  private shownNote(me: UserContext, card: { projectId: string | null }, meta: KpiMeta, note: string | null): string | null {
    if (note === null || this.seesRecordValues(me, card, meta) || !meta.recordValuePermission) return note;
    return meta.maskedNote ?? null;
  }

  /** Dự án dùng để tính và che tiền của một dòng: dự án của chỉ tiêu tập thể (bộ cá nhân) hoặc dự án của bộ. */
  private scopeOf(card: { projectId: string | null }, line: LineRef): { projectId: string | null } {
    return { projectId: line.groupProjectId ?? card.projectId };
  }

  private async compute(me: UserContext, card: CardRef, line: LineRef): Promise<KpiResult | null> {
    const personal = PERSONAL_KPI_BY_CODE.get(line.kpiCode);
    if (personal) {
      if (card.objectKind !== 'CA_NHAN' || !card.employeeId) return null;
      const employee = await this.prisma.employee.findUnique({ where: { id: card.employeeId }, select: { id: true, userId: true } });
      if (!employee) return null;
      return personal.compute({ prisma: this.prisma, employee, from: card.fromDate, to: card.toDate, config: await kpiCaNhanConfig(this.prisma), now: new Date() });
    }
    const auto = AUTO_KPI_BY_CODE.get(line.kpiCode);
    const projectId = this.scopeOf(card, line).projectId;
    if (!auto?.compute || !projectId) return null;
    return auto.compute({ prisma: this.prisma, scoped: this.prisma.forUser(me), me, projectId, from: card.fromDate, to: card.toDate });
  }

  private async assertLines(lines: LineSpec[], objectKind: string, requireWeights: boolean, forTemplate = false): Promise<void> {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const [i, l] of lines.entries()) {
      const at = `Dòng ${i + 1}`;
      const meta = await this.meta(l.maChiTieu);
      // M20-6: chỉ tiêu dự án M18 trong bộ cá nhân = chỉ tiêu tập thể, phải chọn dự án ở từng bộ (mẫu không ghi dự án).
      const collective = objectKind === 'CA_NHAN' && meta !== null && !meta.manual && meta.appliesTo.includes('DU_AN');
      if (!meta) problems.push(`${at}: không có chỉ tiêu mã ${l.maChiTieu} trong thư viện.`);
      else {
        if (collective) {
          if (forTemplate) problems.push(`${at}: chỉ tiêu tập thể ${meta.name} chọn dự án khi lập bộ của từng người, không đưa vào mẫu.`);
          else if (!l.duAnTapTheId) problems.push(`${at}: chỉ tiêu tập thể ${meta.name} phải chọn dự án.`);
          else if (!(await this.prisma.project.findUnique({ where: { id: l.duAnTapTheId }, select: { id: true } }))) problems.push(`${at}: không tìm thấy dự án của chỉ tiêu tập thể.`);
        } else if (!meta.appliesTo.includes(objectKind)) problems.push(`${at}: chỉ tiêu ${meta.name} không áp cho đối tượng ${OBJECT_TEXT[objectKind] ?? objectKind}.`);
        if (!meta.manual && !meta.coHam) problems.push(`${at}: chỉ tiêu ${meta.name} chưa có hàm tính nên chưa chọn được.`);
      }
      if (l.duAnTapTheId && !collective) problems.push(`${at}: chỉ dòng chỉ tiêu tập thể trong bộ cá nhân mới chọn dự án.`);
      const key = `${l.maChiTieu}:${l.duAnTapTheId ?? ''}`;
      if (seen.has(key)) problems.push(`${at}: chỉ tiêu ${l.maChiTieu} bị lặp.`);
      seen.add(key);
      for (const p of bandProblems(l.bac)) problems.push(`${at}: ${p}.`);
    }
    problems.push(...(requireWeights ? weightProblems(lines.map((l) => ({ weightBp: l.trongSoPhanVan }))) : lines.some((l) => l.trongSoPhanVan <= 0 || l.trongSoPhanVan > 10_000) ? ['Trọng số mỗi dòng phải từ 1 đến 10.000 phần vạn.'] : []));
    if (problems.length) throw new BadRequestException({ message: 'Dòng chỉ tiêu chưa hợp lệ.', chiTiet: problems });
  }

  private linesJson(lines: LineSpec[]) {
    return lines.map((l) => ({ maChiTieu: l.maChiTieu, mucTieu: l.mucTieu === null || l.mucTieu === undefined ? null : l.mucTieu.toString(), trongSoPhanVan: l.trongSoPhanVan, bac: bandsJson(l.bac), duAnTapTheId: l.duAnTapTheId ?? null }));
  }

  private linesFromJson(json: Prisma.JsonValue): LineSpec[] {
    return (Array.isArray(json) ? json : []).map((raw) => {
      const o = raw as { maChiTieu: string; mucTieu: string | null; trongSoPhanVan: number; bac: unknown; duAnTapTheId?: string | null };
      return { maChiTieu: o.maChiTieu, mucTieu: o.mucTieu === null ? null : BigInt(o.mucTieu), trongSoPhanVan: o.trongSoPhanVan, bac: bandsOf(o.bac as Prisma.JsonValue), duAnTapTheId: o.duAnTapTheId ?? null };
    });
  }

  private lineData(scorecardId: string, l: LineSpec, i: number) {
    return { scorecardId, sortOrder: i, kpiCode: l.maChiTieu, target: l.mucTieu ?? null, weightBp: l.trongSoPhanVan, bands: bandsJson(l.bac), groupProjectId: l.duAnTapTheId ?? null };
  }

  /** Người thuộc đối tượng được đánh giá: chỉ huy trưởng, giám đốc dự án của dự án; người thuộc đơn vị (gồm trưởng đơn vị); bộ cá nhân: chính nhân viên. */
  private async subjectMembers(card: { objectKind: string; projectId: string | null; orgUnitId: string | null; employeeId: string | null }): Promise<Set<string>> {
    const ids = new Set<string>();
    if (card.objectKind === 'CA_NHAN') {
      const employee = card.employeeId ? await this.prisma.employee.findUnique({ where: { id: card.employeeId }, select: { userId: true } }) : null;
      if (employee?.userId) ids.add(employee.userId);
      return ids;
    }

    if (card.projectId) {
      for (const r of await this.prisma.roleAssignment.findMany({ where: { projectId: card.projectId, role: { in: ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN'] } }, select: { userId: true } })) ids.add(r.userId);
    }
    if (card.orgUnitId) {
      for (const e of await this.prisma.employee.findMany({ where: { orgUnitId: card.orgUnitId, userId: { not: null } }, select: { userId: true } })) ids.add(e.userId!);
      const unit = await this.prisma.orgUnit.findUnique({ where: { id: card.orgUnitId }, select: { headEmployee: { select: { userId: true } } } });
      if (unit?.headEmployee?.userId) ids.add(unit.headEmployee.userId);
    }
    return ids;
  }

  /** Loại khỏi duyệt: người thuộc đối tượng và người nhập giá trị tay của bộ này. */
  private async excludedApprovers(card: Scorecard): Promise<string[]> {
    const ids = await this.subjectMembers(card);
    for (const l of card.lines) if (l.manualEnteredById) ids.add(l.manualEnteredById);
    return [...ids];
  }

  private docInfo(card: Scorecard, creatorId: string | null, excluded: string[]): DocInfo {
    return { projectId: card.projectId, contractId: null, amount: null, days: null, creatorId, title: `Bộ chỉ tiêu${card.objectKind === 'CA_NHAN' ? ' cá nhân' : ''} ${iso(card.fromDate)} – ${iso(card.toDate)}`, excludedApproverIds: excluded };

  }

  private async transition(me: UserContext, card: Scorecard, action: string, data: Prisma.KpiScorecardUpdateManyMutationInput, also?: (tx: Tx) => Promise<unknown>) {
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.kpiScorecard.updateMany({ where: { id: card.id, status: card.status }, data });
      if (changed.count !== 1) throw new ConflictException('Bộ chỉ tiêu vừa được người khác xử lý. Hãy tải lại.');
      if (also) await also(tx);
      await writeAudit(tx, { entityType: 'KpiScorecard', entityId: card.id, action, projectId: card.projectId, userId: me.userId, before: { trangThai: card.status }, after: data });
    });
  }

  private async subjectNames(cards: { projectId: string | null; orgUnitId: string | null; employeeId?: string | null }[]) {
    const projectIds = [...new Set(cards.map((c) => c.projectId).filter((v): v is string => v !== null))];
    const unitIds = [...new Set(cards.map((c) => c.orgUnitId).filter((v): v is string => v !== null))];
    const employeeIds = [...new Set(cards.map((c) => c.employeeId ?? null).filter((v): v is string => v !== null))];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const units = unitIds.length ? await this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, name: true } }) : [];
    const employees = employeeIds.length ? await this.prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, code: true, fullName: true } }) : [];
    return new Map<string, string>([
      ...projects.map((p) => [p.id, `${p.code} — ${p.name}`] as const),
      ...units.map((u) => [u.id, `${u.code} — ${u.name}`] as const),
      ...employees.map((e) => [e.id, `${e.code} — ${e.fullName}`] as const),
    ]);
  }

  private header(r: { id: string; objectKind: string; projectId: string | null; orgUnitId: string | null; employeeId?: string | null; periodKind: string; fromDate: Date; toDate: Date; status: string; note: string | null; closedAt: Date | null; approvedAt: Date | null; returnReason: string | null }, names: Map<string, string>) {
    return {
      id: r.id, doiTuong: r.objectKind, duAnId: r.projectId, donViId: r.orgUnitId, nhanVienId: r.employeeId ?? null, tenDoiTuong: names.get(r.employeeId ?? r.projectId ?? r.orgUnitId ?? '') ?? null,
      loaiKy: r.periodKind, tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, ghiChu: r.note, chotLuc: r.closedAt, duyetLuc: r.approvedAt, lyDoTraLai: r.returnReason,
    };
  }

  private async detailView(me: UserContext, id: string) {
    const card = await this.prisma.kpiScorecard.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    const names = await this.subjectNames([card]);
    const people = await userNames(this.prisma, [card.createdById, card.closedById, card.approvedById, ...card.lines.flatMap((l) => [l.manualEnteredById, l.adjustedById])]);
    const live = card.status === 'NHAP' || card.status === 'DANG_THEO_DOI';
    const now = new Date();
    const lines = [];
    const scored: { point: bigint | null; weightBp: number }[] = [];
    const groupNames = await this.subjectNames(card.lines.filter((l) => l.groupProjectId).map((l) => ({ projectId: l.groupProjectId, orgUnitId: null })));
    for (const l of card.lines) {
      const meta = await this.meta(l.kpiCode);
      const scope = this.scopeOf(card, l);
      const sees = meta ? this.seesMoney(me, scope, meta) : true;
      let computedValue = l.computedValue;
      let changedAfterClose: string | null = null;
      let note: string | null = null;
      if (meta && !meta.manual) {
        if (live) {
          // Tính bằng quyền đọc đầy đủ để chấm điểm (người không xem được tiền vẫn thấy điểm); giá trị tiền che ở bước hiển thị.
          const result = await this.compute(snapshotContext(me), card, l);
          computedValue = result ? result.value : null;
          note = result?.note ?? null;
        } else if (l.computedAt && sees) {
          // Số liệu gốc đổi sau khi chốt: hiện chú thích, không đổi kết quả đã chốt.
          const current = await this.compute(snapshotContext(me), card, l);
          if (current && current.value !== l.computedValue) changedAfterClose = `Số liệu gốc đã đổi sau khi chốt: hiện tính được ${current.value === null ? 'không có giá trị' : current.value.toString()}.`;
        }
      }
      const value = meta ? effectiveValue({ adjustedValue: l.adjustedValue, manualValue: l.manualValue, computedValue }, meta.manual) : null;
      const point = live && meta ? bandPoint(bandsOf(l.bands), meta.direction, value) : l.score === null ? null : BigInt(l.score.mul(10_000).toFixed(0));
      scored.push({ point, weightBp: l.weightBp });
      const show = (v: bigint | null) => (sees && v !== null ? v.toString() : null);
      lines.push({
        id: l.id, thuTu: l.sortOrder + 1, maChiTieu: l.kpiCode, tenChiTieu: meta?.name ?? null, donVi: meta?.unit ?? null, chieuTot: meta?.direction ?? null, nguon: meta?.manual ? 'NHAP_TAY' : 'TU_DONG',
        duAnTapTheId: l.groupProjectId, tenDuAnTapThe: l.groupProjectId ? (groupNames.get(l.groupProjectId) ?? null) : null,
        mucTieu: show(l.target), trongSoPhanVan: l.weightBp, bac: bandsOf(l.bands).map((b) => ({ nguong: sees ? b.nguong.toString() : null, diem: b.diem })),
        giaTri: show(value), giaTriMayTinh: show(computedValue), giaTriNhapTay: show(l.manualValue), minhChung: l.evidenceNote, tepMinhChungId: l.evidenceAttachmentId,
        nguoiNhapTay: l.manualEnteredById ? (people.get(l.manualEnteredById) ?? null) : null,
        giaTriDieuChinh: show(l.adjustedValue), lyDoDieuChinh: l.adjustReason, nguoiDieuChinh: l.adjustedById ? (people.get(l.adjustedById) ?? null) : null, dieuChinhLuc: l.adjustedAt,
        biChe: !sees, diem: point === null ? null : formatPoint(point), tinhLuc: live ? now : l.computedAt, ghiChu: meta ? this.shownNote(me, scope, meta, note) : note, chuThichSauChot: changedAfterClose,
      });
    }
    const total = live ? totalPoint(scored) : card.totalScore === null ? null : BigInt(card.totalScore.mul(10_000).toFixed(0));
    let personal: Record<string, unknown> = {};
    if (card.objectKind === 'CA_NHAN') {
      // M20-6 (mục 3.3, 4.6, 4.9): xếp loại theo bảng hiệu lực tại ngày cuối kỳ (trống thì chỉ có điểm); dải PL-63.
      const config = await kpiCaNhanConfig(this.prisma);
      const table = gradeTableAt(config, iso(card.toDate));
      const employee = card.employeeId ? await this.prisma.employee.findUnique({ where: { id: card.employeeId }, select: { id: true, code: true, fullName: true, orgUnitId: true, jobTitleId: true } }) : null;
      personal = {
        nhanVien: employee ? { id: employee.id, ma: employee.code, hoTen: employee.fullName, donViId: employee.orgUnitId, chucDanhId: employee.jobTitleId } : null,
        xepLoai: gradeOf(table, total),
        coBangXepLoai: table !== null,
        quyChe: regulationNotice(config),
        ...(await this.personalReviewView(card, config)),
      };
    }
    return {
      ...this.header(card, names),
      ...personal,
      nguoiLap: card.createdById ? (people.get(card.createdById) ?? null) : null, nguoiChot: card.closedById ? (people.get(card.closedById) ?? null) : null, nguoiDuyet: card.approvedById ? (people.get(card.approvedById) ?? null) : null,
      tongTrongSoPhanVan: card.lines.reduce((s, l) => s + l.weightBp, 0),
      tongDiem: total === null ? null : formatPoint(total),
      dong: lines,
      cachTinh: 'Điểm dòng = điểm của bậc chứa giá trị (so theo chiều tốt); tổng điểm = Σ điểm × trọng số ÷ 10.000. Cách tổng hợp do phần mềm chọn; 368 có quy chế riêng thì sửa bảng bậc.',
    };
  }
}

// M19-1 (docs/52 mục 3.1, 4.1, 4.10, 5): hồ sơ nhân viên — chức danh, nhân viên, dữ liệu riêng tư tách bảng, tệp hồ sơ,
// nối tài khoản và công nhân M13, cấu hình `nhanSu`.
// - Hồ sơ là danh mục toàn công ty (không có projectId): quyền NHAN_SU_* chỉ có tác dụng khi vai trò gán toàn công ty.
// - Nhân viên luôn xem được hồ sơ của chính mình (qua Employee.userId), không sửa được.
// - Người chỉ có vai trò theo dự án xem thẻ gọn của người điều động về dự án mình: điều động nhân viên đã có (M19-3); thẻ gọn chưa làm ở đây.
// - Dữ liệu riêng tư (PL-17): chỉ ở EmployeePrivate; trả qua `nhan-vien/:id/rieng-tu` (khai báo sensitive-routes.ts nhóm
//   HO_SO_NHAN_SU nên mỗi lần xem có dòng nhật ký truy cập); sửa ghi nhật ký truy cập riêng; vết sửa chỉ ghi TÊN trường đổi, không ghi giá trị.
// CHUA-DOI-CHIEU: PL-17 chưa đối chiếu văn bản gốc (docs/10).
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { onEmployeePlacementChanged } from '../chat/chat-groups.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import type { Prisma } from '../generated/prisma/client.js';
import { Education, EmployeeKind, EmployeeStatus, JobTitleGroup } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { HOLDING_STATUSES } from '../machines/dispatch-calc.js';
import { certificateStatus } from './competency-calc.js';
import { appendStatusHistory, STATUS_HISTORY_SELECT, totalExperienceMonths } from './employee-dispatch.js';
import { contractEnd, termsAt } from './labor-contract-calc.js';
import { canSeeDecisionFiles } from './employee-files.js';
import { NHAN_SU_SETTING_KEY, nhanSuConfig, nhanSuConfigFrom } from './hr-config.js';
import { PRIVATE_FIELDS, privateAccess, privateView, type PrivateKey } from './hr-privacy.js';

const MAX_BYTES = 20 * 1024 * 1024;
const enumOf = <T extends Record<string, string>>(e: T) => z.enum(Object.values(e) as [T[keyof T], ...T[keyof T][]]);
const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const JobTitleInput = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9_]{1,40}$/, 'Mã chức danh chỉ gồm chữ in hoa không dấu, số, gạch dưới.'),
  ten: z.string().trim().min(1, 'Cần tên chức danh.').max(200),
  nhom: enumOf(JobTitleGroup),
  nghe: zText(60),
  dangDung: z.boolean().optional(),
});

const EmployeeInput = z.object({
  ma: z.string().trim().min(1, 'Cần mã nhân viên.').max(40),
  hoTen: z.string().trim().min(1, 'Cần họ tên.').max(200),
  gioiTinh: z.enum(['NAM', 'NU', 'KHAC']).nullable().optional(),
  ngaySinh: zDate.nullable().optional(),
  donViId: zUuid,
  chucDanhId: zUuid.nullable().optional(),
  quanLyId: zUuid.nullable().optional(),
  loai: enumOf(EmployeeKind).optional(),
  trinhDo: enumOf(Education).nullable().optional(),
  chuyenNganh: zText(200),
  soThangKinhNghiemTruoc: z.number().int().min(0).max(720).optional(),
  ngayVao: zDate.nullable().optional(),
  ngayNghi: zDate.nullable().optional(),
  lyDoNghi: zText(40),
  trangThai: enumOf(EmployeeStatus).optional(),
  ghiChu: zText(2000),
  // M19-3c: ngày trạng thái mới có hiệu lực (ghi vào lịch sử trạng thái). Mặc định: đã nghỉ — ngày nghỉ; lập mới — ngày vào; còn lại hôm nay.
  ngayHieuLucTrangThai: zDate.optional(),
});

const PrivateInput = z.object({
  soDinhDanh: zText(30),
  ngayCap: zDate.nullable().optional(),
  noiCap: zText(200),
  maSoThue: zText(30),
  soSoBaoHiem: zText(30),
  nganHang: zText(200),
  soTaiKhoan: zText(40),
  dienThoai: zText(30),
  thuCaNhan: z.email('Thư điện tử không hợp lệ.').nullable().optional().transform((v) => v ?? null),
  diaChiThuongTru: zText(500),
  choOHienTai: zText(500),
  lienHeKhanCapTen: zText(200),
  lienHeKhanCapQuanHe: zText(100),
  lienHeKhanCapDienThoai: zText(30),
  soNguoiPhuThuoc: z.number().int().min(0).max(30).nullable().optional().transform((v) => v ?? null),
  phuThuocTuThang: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng phải có dạng YYYY-MM.').nullable().optional().transform((v) => v ?? null),
});

const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  donViId: zUuid.optional(),
  chucDanhId: zUuid.optional(),
  loai: enumOf(EmployeeKind).optional(),
  trangThai: enumOf(EmployeeStatus).optional(),
  // M19-8: lọc người đang ở (điều động đã xác nhận, đang ở) một dự án hôm nay.
  duAnId: zUuid.optional(),
});

const LinkUserInput = z.object({ taiKhoanId: zUuid.nullable() });
const LinkWorkerInput = z.object({ congNhanId: zUuid.nullable() });
// M19-2: thêm loại hợp đồng, số ngày báo trước, mẫu in. Trường không gửi thì giữ giá trị đang lưu.
const ConfigInput = z.object({
  nhomTep: z.array(z.object({ ma: z.string(), ten: z.string() })).max(50).optional(),
  lyDoNghi: z.array(z.object({ ma: z.string(), ten: z.string() })).max(50).optional(),
  loaiHopDong: z.array(z.object({ ma: z.string(), ten: z.string(), coThoiHan: z.boolean(), laHopDongLaoDong: z.boolean(), tinhBaoHiemBatBuoc: z.boolean() })).max(50).optional(),
  baoTruocHetHanNgay: z.number().int().min(0).max(365).optional(),
  baoTruocHetThuViecNgay: z.number().int().min(0).max(365).optional(),
  mauInHopDong: z.string().trim().max(200).nullable().optional(),
  // M19-3: ánh xạ chức danh → vai trò theo dự án (chỉ để đề xuất).
  anhXaChucDanhVaiTro: z.array(z.object({ chucDanh: z.string(), vaiTro: z.string() })).max(100).optional(),
  // M19-4: ký hiệu công (công quy đổi phần vạn).
  kyHieuCong: z.array(z.object({ ma: z.string(), ten: z.string(), congPhanVan: z.number().int().min(0).max(10_000), tinhLuong: z.boolean(), truPhepNam: z.boolean(), loai: z.string() })).max(50).optional(),
  // M19-7: loại chứng chỉ, báo trước hết hạn chứng chỉ, cấp bắt buộc thực chứng.
  loaiChungChi: z.array(z.object({ ma: z.string(), ten: z.string(), hanhNghe: z.boolean(), vanHanhMay: z.boolean() })).max(50).optional(),
  baoTruocHetHanChungChiNgay: z.number().int().min(0).max(365).optional(),
  capCanThucChung: z.number().int().min(1).max(10).optional(),
  // M19-7b: loại khóa đào tạo.
  loaiKhoaDaoTao: z.array(z.object({ ma: z.string(), ten: z.string() })).max(50).optional(),
});

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

const EMPLOYEE_INCLUDE = {
  orgUnit: { select: { id: true, code: true, name: true } },
  jobTitle: { select: { id: true, code: true, name: true, group: true } },
  manager: { select: { id: true, code: true, fullName: true } },
  user: { select: { id: true, username: true, active: true } },
  worker: { select: { id: true, code: true, fullName: true } },
  // M19-3c: lịch sử trạng thái (chỉ thêm) — trừ thời gian TAM_NGHI khỏi tổng kinh nghiệm.
  statusHistory: STATUS_HISTORY_SELECT,
} satisfies Prisma.EmployeeInclude;

type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof EMPLOYEE_INCLUDE }>;

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Ghép dữ liệu riêng tư từ tên trường API sang cột của EmployeePrivate. */
function privateData(input: z.infer<typeof PrivateInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(PRIVATE_FIELDS) as [PrivateKey, string][]) {
    if (key in input) out[column] = (input as Record<string, unknown>)[key] ?? null;
  }
  return out;
}

@Controller()
export class EmployeesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình, chức danh

  @Get('cau-hinh/nhan-su')
  async getConfig(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    return nhanSuConfig(this.prisma);
  }

  @Put('cau-hinh/nhan-su')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCompany(me, 'NHAN_SU_CAU_HINH', 'Chỉ người cấu hình nhân sự (toàn công ty) đổi được cấu hình nhân sự.');
    const input = parseInput(ConfigInput, body);
    const before = await nhanSuConfig(this.prisma);
    const value = nhanSuConfigFrom({ ...before, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) });
    const stored = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
    await this.prisma.appSetting.upsert({ where: { key: NHAN_SU_SETTING_KEY }, create: { key: NHAN_SU_SETTING_KEY, value: stored }, update: { value: stored } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: NHAN_SU_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    return value;
  }

  @Get('chuc-danh')
  async jobTitles(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const rows = await this.prisma.jobTitle.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] });
    return rows.map((r) => ({ id: r.id, ma: r.code, ten: r.name, nhom: r.group, nghe: r.trade, dangDung: r.active }));
  }

  @Post('chuc-danh')
  async createJobTitle(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireJobTitleEdit(me);
    const input = parseInput(JobTitleInput, body);
    if (await this.prisma.jobTitle.findUnique({ where: { code: input.ma } })) throw new ConflictException(`Mã chức danh ${input.ma} đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.jobTitle.create({ data: { code: input.ma, name: input.ten, group: input.nhom, trade: input.nghe, active: input.dangDung ?? true } });
      await writeAudit(tx, { entityType: 'JobTitle', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: input });
      return created;
    });
    return { id: row.id, ma: row.code, ten: row.name, nhom: row.group, nghe: row.trade, dangDung: row.active };
  }

  @Put('chuc-danh/:id')
  async updateJobTitle(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireJobTitleEdit(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.jobTitle.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy chức danh.');
    const input = parseInput(JobTitleInput, body);
    if (input.ma !== before.code && (await this.prisma.jobTitle.findUnique({ where: { code: input.ma } }))) throw new ConflictException(`Mã chức danh ${input.ma} đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.jobTitle.update({ where: { id }, data: { code: input.ma, name: input.ten, group: input.nhom, trade: input.nghe, active: input.dangDung ?? before.active } });
      await writeAudit(tx, { entityType: 'JobTitle', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: input });
      return saved;
    });
    return { id: row.id, ma: row.code, ten: row.name, nhom: row.group, nghe: row.trade, dangDung: row.active };
  }

  // ---------------------------------------------------------------- Nhân viên

  /** Danh sách: người có NHAN_SU_HO_SO_XEM toàn công ty thấy mọi người; người khác chỉ thấy hồ sơ của chính mình. */
  @Get('nhan-vien')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.denyExternal(me);
    const q = parseInput(ListQuery, Object.fromEntries(Object.entries(query ?? {}).filter(([, v]) => v !== '')));
    const where: Prisma.EmployeeWhereInput = {
      ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }] } : {}),
      ...(q.donViId ? { orgUnitId: q.donViId } : {}),
      ...(q.chucDanhId ? { jobTitleId: q.chucDanhId } : {}),
      ...(q.loai ? { kind: q.loai } : {}),
      ...(q.trangThai ? { status: q.trangThai } : {}),
      ...(this.canViewAll(me) ? {} : { userId: me.userId }),
    };
    const rows = await this.prisma.employee.findMany({ where, include: EMPLOYEE_INCLUDE, orderBy: [{ fullName: 'asc' }, { code: 'asc' }], take: 2000 });
    const facts = await this.listFacts(rows.map((r) => r.id));
    return rows
      .map((r) => ({ ...this.summary(r), ...facts.get(r.id)! }))
      .filter((r) => !q.duAnId || r.dangODuAn.some((p) => p.id === q.duAnId));
  }

  /**
   * M19-8 (docs/52 mục 6.1): cột của danh sách nhân viên — đang ở dự án nào (điều động NHAN_VIEN đã xác nhận / đang ở phủ hôm nay),
   * hợp đồng lao động hiệu lực hôm nay (đến ngày, kể cả phụ lục gia hạn; null = không thời hạn), số chứng chỉ sắp hết, đã hết hạn.
   * Không có lương. Người chỉ xem được hồ sơ của mình thì chỉ nhận dòng của mình (lọc ở `where`).
   */
  private async listFacts(ids: string[]) {
    const at = today();
    const cfg = await nhanSuConfig(this.prisma);
    const [assignments, contracts, certificates] = await Promise.all([
      this.prisma.resourceAssignment.findMany({
        where: { kind: 'NHAN_VIEN', employeeId: { in: ids }, projectId: { not: null }, status: { in: [...HOLDING_STATUSES] }, fromDate: { lte: at }, OR: [{ toDate: null }, { toDate: { gte: at } }] },
        select: { employeeId: true, projectId: true },
      }),
      this.prisma.laborContract.findMany({ where: { employeeId: { in: ids }, status: 'HIEU_LUC' }, include: { amendments: true } }),
      this.prisma.employeeCertificate.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, expiryDate: true } }),
    ]);
    const projectIds = [...new Set(assignments.map((a) => a.projectId!))];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const out = new Map(ids.map((id) => [id, { dangODuAn: [] as { id: string; ma: string; ten: string }[], coHopDongHieuLuc: false, hopDongDen: null as string | null, chungChiSapHet: 0, chungChiHetHan: 0 }]));
    for (const a of assignments) {
      const row = out.get(a.employeeId!);
      const p = projects.find((x) => x.id === a.projectId);
      if (row && p && !row.dangODuAn.some((x) => x.id === p.id)) row.dangODuAn.push({ id: p.id, ma: p.code, ten: p.name });
    }
    for (const c of contracts) {
      const row = out.get(c.employeeId);
      if (!row || !termsAt(c, c.amendments, at)) continue;
      row.coHopDongHieuLuc = true;
      row.hopDongDen = day(contractEnd(c, c.amendments));
    }
    for (const c of certificates) {
      const row = c.employeeId ? out.get(c.employeeId) : undefined;
      if (!row) continue;
      const status = certificateStatus(c.expiryDate, at, cfg.baoTruocHetHanChungChiNgay);
      if (status === 'SAP_HET_HAN') row.chungChiSapHet += 1;
      if (status === 'HET_HAN') row.chungChiHetHan += 1;
    }
    return out;
  }

  @Get('nhan-vien/cua-toi')
  async mine(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const row = await this.prisma.employee.findUnique({ where: { userId: me.userId }, include: EMPLOYEE_INCLUDE });
    if (!row) throw new NotFoundException('Tài khoản của bạn chưa nối với hồ sơ nhân viên nào.');
    return this.detail(row);
  }

  @Get('nhan-vien/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.detail(await this.findVisible(me, id));
  }

  /** Lập hồ sơ. Trùng họ tên + ngày sinh với hồ sơ có sẵn thì vẫn lập, trả kèm cảnh báo (docs/52 mục 4.1). */
  @Post('nhan-vien')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(EmployeeInput, body);
    if (await this.prisma.employee.findUnique({ where: { code: input.ma } })) throw new ConflictException(`Mã nhân viên ${input.ma} đã có.`);
    await this.checkRefs(input, null);
    const duplicates = await this.duplicatesOf(input.hoTen, input.ngaySinh ?? null, null);
    const data = this.employeeData(input);
    // M19-3c: dòng đầu của lịch sử trạng thái — chỉ ghi khi biết ngày (ngày ghi rõ, ngày vào; đã nghỉ: ngày nghỉ; tạm nghỉ: hôm nay). Thử việc,
    // chính thức mà chưa có ngày vào thì chưa ghi (không ảnh hưởng cách trừ tạm nghỉ, và không chặn ghi lùi ngày lần đổi trạng thái đầu).
    const effective = input.ngayHieuLucTrangThai ?? (data.status === 'DA_NGHI' ? (data.leaveDate ?? today()) : data.status === 'TAM_NGHI' ? today() : data.joinDate);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.employee.create({ data });
      if (effective) await appendStatusHistory(tx, { employeeId: created.id, status: created.status, effectiveDate: effective, userId: me.userId, note: 'Lập hồ sơ.' });
      await writeAudit(tx, { entityType: 'Employee', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: input });
      return tx.employee.findUniqueOrThrow({ where: { id: created.id }, include: EMPLOYEE_INCLUDE });
    });
    return { ...this.detail(row), canhBaoTrung: duplicates };
  }

  @Put('nhan-vien/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.findEmployee(id);
    const input = parseInput(EmployeeInput, body);
    if (input.ma !== before.code && (await this.prisma.employee.findUnique({ where: { code: input.ma } }))) throw new ConflictException(`Mã nhân viên ${input.ma} đã có.`);
    await this.checkRefs(input, id);
    const data = this.employeeData(input);
    // Chuyển sang đã nghỉ mà chưa ghi ngày nghỉ thì lấy hôm nay. Không tự khóa tài khoản: nhắc quản trị (loại NHAN_SU).
    if (data.status === 'DA_NGHI' && !data.leaveDate) data.leaveDate = today();
    const duplicates = input.hoTen !== before.fullName || day(input.ngaySinh ?? null) !== day(before.birthDate) ? await this.duplicatesOf(input.hoTen, input.ngaySinh ?? null, id) : [];
    // M19-3c: đổi trạng thái thì ghi thêm một dòng lịch sử (chỉ thêm, không trước ngày của dòng gần nhất).
    const statusChanged = data.status !== before.status;
    const effective = input.ngayHieuLucTrangThai ?? (data.status === 'DA_NGHI' ? (data.leaveDate ?? today()) : today());
    if (statusChanged) {
      const last = before.statusHistory[before.statusHistory.length - 1];
      if (last && effective < last.effectiveDate) {
        throw new BadRequestException(`Ngày hiệu lực của trạng thái mới không được trước ngày của trạng thái gần nhất (${day(last.effectiveDate)}); lịch sử trạng thái chỉ ghi thêm.`);
      }
    }
    const row = await this.prisma.$transaction(async (tx) => {
      if (statusChanged) await appendStatusHistory(tx, { employeeId: id, status: data.status, effectiveDate: effective, userId: me.userId });
      const saved = await tx.employee.update({ where: { id }, data, include: EMPLOYEE_INCLUDE });
      await writeAudit(tx, { entityType: 'Employee', entityId: id, action: before.status !== saved.status ? `TRANG_THAI_${saved.status}` : 'SUA', projectId: null, userId: me.userId, before: this.summary(before), after: input });
      return saved;
    });
    const warnings: string[] = [];
    if (row.status === 'DA_NGHI' && row.user?.active) warnings.push(`Tài khoản ${row.user.username} vẫn hoạt động: quản trị cần khóa tài khoản và gỡ vai trò (phần mềm không tự khóa).`);
    if (before.orgUnitId !== row.orgUnitId || before.userId !== row.userId || before.status !== row.status) {
      await onEmployeePlacementChanged(this.prisma, [before.orgUnitId, row.orgUnitId], me.userId);
    }
    return { ...this.detail(row), canhBaoTrung: duplicates, canhBao: warnings };
  }

  /** Dữ liệu riêng tư (PL-17): đủ với NHAN_SU_RIENG_TU_XEM hoặc chính mình; 4 số cuối với LUONG_LAP; còn lại null. Có nhật ký truy cập. */
  @Get('nhan-vien/:id/rieng-tu')
  async getPrivate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.denyExternal(me);
    const employee = await this.findEmployee(id);
    const access = privateAccess({ self: employee.userId === me.userId, canViewPrivate: can(me, 'NHAN_SU_RIENG_TU_XEM', null), canPayroll: can(me, 'LUONG_LAP', null) });
    const row = access === 'KHONG' ? null : await this.prisma.employeePrivate.findUnique({ where: { employeeId: id } });
    return privateView(row, access);
  }

  @Put('nhan-vien/:id/rieng-tu')
  async setPrivate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCompany(me, 'NHAN_SU_RIENG_TU_XEM', 'Bạn không có quyền sửa dữ liệu riêng tư của nhân viên.');
    const employee = await this.findEmployee(id);
    const input = parseInput(PrivateInput, body);
    const data = privateData(input);
    const before = await this.prisma.employeePrivate.findUnique({ where: { employeeId: id } });
    const changed = (Object.entries(PRIVATE_FIELDS) as [PrivateKey, string][])
      .filter(([key, column]) => key in input && String((before as Record<string, unknown> | null)?.[column] ?? '') !== String(data[column] ?? '') && !(data[column] instanceof Date && day((before as Record<string, unknown> | null)?.[column] as Date | null) === day(data[column] as Date)))
      .map(([key]) => key);
    const saved = await this.prisma.$transaction(async (tx) => {
      const row = await tx.employeePrivate.upsert({
        where: { employeeId: id },
        create: { employeeId: id, ...data, updatedById: me.userId } as Prisma.EmployeePrivateUncheckedCreateInput,
        update: { ...data, updatedById: me.userId } as Prisma.EmployeePrivateUncheckedUpdateInput,
      });
      // Vết sửa chỉ có TÊN trường đổi — không chép số định danh, số tài khoản… sang bảng vết.
      await writeAudit(tx, { entityType: 'EmployeePrivate', entityId: id, action: 'SUA_RIENG_TU', projectId: null, userId: me.userId, after: { truongDoi: changed } });
      return row;
    });
    await this.accessLog.record({ kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'HO_SO_NHAN_SU', method: 'PUT', path: `/api/nhan-vien/${id}/rieng-tu`, detail: { thaoTac: 'SUA_RIENG_TU', nhanVien: employee.code, truongDoi: changed } });
    return privateView(saved, 'DAY_DU');
  }

  /** Nối tài khoản phần mềm (một nhân viên một tài khoản; chỉ tài khoản nội bộ). */
  @Put('nhan-vien/:id/tai-khoan')
  async linkUser(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const employee = await this.findEmployee(id);
    const { taiKhoanId } = parseInput(LinkUserInput, body);
    if (taiKhoanId) {
      const user = await this.prisma.user.findUnique({ where: { id: taiKhoanId }, select: { id: true, external: true, employee: { select: { id: true, code: true } } } });
      if (!user) throw new NotFoundException('Không tìm thấy tài khoản.');
      if (user.external) throw new BadRequestException('Không nối hồ sơ nhân viên với tài khoản ngoài.');
      if (user.employee && user.employee.id !== id) throw new ConflictException(`Tài khoản này đã nối với nhân viên ${user.employee.code}.`);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.employee.update({ where: { id }, data: { userId: taiKhoanId }, include: EMPLOYEE_INCLUDE });
      await writeAudit(tx, { entityType: 'Employee', entityId: id, action: 'NOI_TAI_KHOAN', projectId: null, userId: me.userId, before: { taiKhoanId: employee.userId }, after: { taiKhoanId } });
      return saved;
    });
    await onEmployeePlacementChanged(this.prisma, [employee.orgUnitId], me.userId);
    return this.detail(row);
  }

  /** Nối công nhân M13 (docs/52 mục 4.1): chỉ nhân viên trực tiếp; một nhân viên một công nhân, một công nhân một nhân viên. */
  @Put('nhan-vien/:id/cong-nhan')
  async linkWorker(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const employee = await this.findEmployee(id);
    const { congNhanId } = parseInput(LinkWorkerInput, body);
    if (congNhanId) {
      if (employee.kind !== 'TRUC_TIEP') throw new BadRequestException('Chỉ nối công nhân với nhân viên loại trực tiếp (công nhân).');
      const worker = await this.prisma.worker.findUnique({ where: { id: congNhanId }, select: { id: true, employeeId: true } });
      if (!worker) throw new NotFoundException('Không tìm thấy công nhân.');
      if (worker.employeeId && worker.employeeId !== id) throw new ConflictException('Công nhân này đã nối với hồ sơ nhân viên khác.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.worker.updateMany({ where: { employeeId: id, ...(congNhanId ? { id: { not: congNhanId } } : {}) }, data: { employeeId: null } });
      if (congNhanId) await tx.worker.update({ where: { id: congNhanId }, data: { employeeId: id } });
      await writeAudit(tx, { entityType: 'Employee', entityId: id, action: 'NOI_CONG_NHAN', projectId: null, userId: me.userId, before: { congNhanId: employee.worker?.id ?? null }, after: { congNhanId } });
    });
    return this.detail(await this.findEmployee(id));
  }

  // ---------------------------------------------------------------- Tệp hồ sơ

  @Post('nhan-vien/:id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    this.requireEdit(me);
    await this.findEmployee(id);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const groups = (await nhanSuConfig(this.prisma)).nhomTep;
    const nhom = (body as { nhom?: unknown } | null)?.nhom;
    if (typeof nhom !== 'string' || !groups.some((g) => g.ma === nhom)) throw new BadRequestException(`Phải chọn nhóm tệp: ${groups.map((g) => g.ten).join(', ')}.`);
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.employeeFile.create({ data: { employeeId: id, fileGroup: nhom, fileName, mimeType: file.mimetype || 'application/octet-stream', size: file.size, sha256: hash, storageKey, uploadedById: me.userId } });
      await writeAudit(tx, { entityType: 'Employee', entityId: id, action: 'DINH_KEM_TEP', projectId: null, userId: me.userId, after: { tep: fileName, nhom, sha256: hash, kichThuoc: file.size } });
      return created;
    });
    return this.fileView(row);
  }

  @Get('nhan-vien/:id/tep')
  async files(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const employee = await this.findVisible(me, id);
    const rows = await this.prisma.employeeFile.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => this.fileView(r));
  }

  /** Tải tệp hồ sơ (khai báo sensitive-routes.ts nhóm HO_SO_NHAN_SU: mỗi lần tải có nhật ký truy cập). */
  @Get('nhan-vien/tep/:fileId')
  async download(@CurrentUser() me: UserContext, @Param('fileId') fileId: string): Promise<StreamableFile> {
    this.denyExternal(me);
    const row = zUuid.safeParse(fileId).success ? await this.prisma.employeeFile.findUnique({ where: { id: fileId }, include: { employee: { select: { userId: true } } } }) : null;
    if (!row || !(this.canViewAll(me) || row.employee.userId === me.userId || (await this.canSeeAssignmentFile(me, row)))) throw new NotFoundException('Không tìm thấy tệp.');
    const content = await readFile(join(uploadDir(), row.storageKey));
    if (sha256(content) !== row.sha256) throw new ConflictException('Tệp trên máy chủ không khớp mã băm đã lưu.');
    return new StreamableFile(content, { type: row.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}` });
  }

  @Delete('nhan-vien/tep/:fileId')
  async removeFile(@CurrentUser() me: UserContext, @Param('fileId') fileId: string) {
    this.requireEdit(me);
    const row = zUuid.safeParse(fileId).success ? await this.prisma.employeeFile.findUnique({ where: { id: fileId } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy tệp.');
    await this.prisma.$transaction(async (tx) => {
      await tx.employeeFile.delete({ where: { id: fileId } });
      await writeAudit(tx, { entityType: 'Employee', entityId: row.employeeId, action: 'GO_TEP', projectId: null, userId: me.userId, before: this.fileView(row) });
    });
    return { id: fileId, daGo: true };
  }

  // ---------------------------------------------------------------- Phần chung

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireCompany(me: UserContext, permission: Parameters<typeof can>[1], message: string): void {
    this.denyExternal(me);
    if (!can(me, permission, null)) throw new ForbiddenException(message);
  }

  private requireEdit(me: UserContext): void {
    this.requireCompany(me, 'NHAN_SU_HO_SO_SUA', 'Bạn không có quyền lập, sửa hồ sơ nhân viên.');
  }

  private requireJobTitleEdit(me: UserContext): void {
    this.denyExternal(me);
    if (!can(me, 'NHAN_SU_HO_SO_SUA', null) && !can(me, 'NHAN_SU_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền sửa danh mục chức danh.');
  }

  /** M19-3c: tệp quyết định điều động — người lập, sửa được điều động đó cũng tải được (canSeeDecisionFiles). */
  private async canSeeAssignmentFile(me: UserContext, row: { assignmentId: string | null; employeeId: string }): Promise<boolean> {
    if (!row.assignmentId) return false;
    const a = await this.prisma.resourceAssignment.findUnique({ where: { id: row.assignmentId }, select: { projectId: true, employeeId: true } });
    return !!a && a.employeeId === row.employeeId && (await canSeeDecisionFiles(this.prisma, me, a));
  }

  private canViewAll(me: UserContext): boolean {
    return !me.external && (can(me, 'NHAN_SU_HO_SO_XEM', null) || can(me, 'NHAN_SU_HO_SO_SUA', null));
  }

  private async findEmployee(id: string): Promise<EmployeeRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.employee.findUnique({ where: { id }, include: EMPLOYEE_INCLUDE }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy nhân viên.');
    return row;
  }

  /** Người không xem được thì báo "không tìm thấy" (không lộ có hồ sơ hay không). */
  private async findVisible(me: UserContext, id: string): Promise<EmployeeRow> {
    this.denyExternal(me);
    const row = await this.findEmployee(id);
    if (!this.canViewAll(me) && row.userId !== me.userId) throw new NotFoundException('Không tìm thấy nhân viên.');
    return row;
  }

  private async checkRefs(input: z.infer<typeof EmployeeInput>, selfId: string | null): Promise<void> {
    if (!(await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đơn vị.');
    if (input.chucDanhId && !(await this.prisma.jobTitle.findUnique({ where: { id: input.chucDanhId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy chức danh.');
    if (input.lyDoNghi && !(await nhanSuConfig(this.prisma)).lyDoNghi.some((r) => r.ma === input.lyDoNghi)) throw new BadRequestException('Lý do nghỉ không có trong cấu hình nhân sự.');
    if (input.ngayVao && input.ngayNghi && input.ngayNghi < input.ngayVao) throw new BadRequestException('Ngày nghỉ không được trước ngày vào.');
    if (input.quanLyId) {
      if (input.quanLyId === selfId) throw new BadRequestException('Nhân viên không là quản lý trực tiếp của chính mình.');
      // Không tạo vòng: đi ngược chuỗi quản lý từ người được chọn, không được gặp lại chính nhân viên này.
      let cursor: string | null = input.quanLyId;
      for (let step = 0; cursor && step < 50; step += 1) {
        const node: { id: string; managerId: string | null } | null = await this.prisma.employee.findUnique({ where: { id: cursor }, select: { id: true, managerId: true } });
        if (!node) throw new BadRequestException('Không tìm thấy quản lý trực tiếp.');
        if (selfId && node.managerId === selfId) throw new BadRequestException('Chọn quản lý này sẽ tạo vòng trong chuỗi quản lý.');
        cursor = node.managerId;
      }
    }
  }

  private employeeData(input: z.infer<typeof EmployeeInput>) {
    return {
      code: input.ma,
      fullName: input.hoTen,
      gender: input.gioiTinh ?? null,
      birthDate: input.ngaySinh ?? null,
      orgUnitId: input.donViId,
      jobTitleId: input.chucDanhId ?? null,
      managerId: input.quanLyId ?? null,
      kind: input.loai ?? 'VAN_PHONG',
      education: input.trinhDo ?? null,
      major: input.chuyenNganh,
      priorExperienceMonths: input.soThangKinhNghiemTruoc ?? 0,
      joinDate: input.ngayVao ?? null,
      leaveDate: input.ngayNghi ?? null,
      leaveReason: input.lyDoNghi,
      status: input.trangThai ?? 'CHINH_THUC',
      note: input.ghiChu,
    } satisfies Prisma.EmployeeUncheckedCreateInput;
  }

  private async duplicatesOf(fullName: string, birthDate: Date | null, exceptId: string | null) {
    if (!birthDate) return [];
    const rows = await this.prisma.employee.findMany({
      where: { fullName: { equals: fullName, mode: 'insensitive' }, birthDate, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true, code: true, fullName: true, status: true },
    });
    return rows.map((r) => ({ id: r.id, ma: r.code, hoTen: r.fullName, trangThai: r.status }));
  }

  private summary(r: EmployeeRow) {
    return {
      id: r.id,
      ma: r.code,
      hoTen: r.fullName,
      donVi: { id: r.orgUnit.id, ma: r.orgUnit.code, ten: r.orgUnit.name },
      chucDanh: r.jobTitle ? { id: r.jobTitle.id, ma: r.jobTitle.code, ten: r.jobTitle.name, nhom: r.jobTitle.group } : null,
      loai: r.kind,
      trangThai: r.status,
      ngayVao: day(r.joinDate),
      ngayNghi: day(r.leaveDate),
    };
  }

  private detail(r: EmployeeRow) {
    return {
      ...this.summary(r),
      gioiTinh: r.gender,
      ngaySinh: day(r.birthDate),
      quanLy: r.manager ? { id: r.manager.id, ma: r.manager.code, hoTen: r.manager.fullName } : null,
      trinhDo: r.education,
      chuyenNganh: r.major,
      soThangKinhNghiemTruoc: r.priorExperienceMonths,
      // M19-3 (docs/52 mục 4.3): tổng kinh nghiệm — cách tính của phần mềm, không thay cách xét theo PL-09.
      tongKinhNghiemThang: totalExperienceMonths(r, today()),
      // M19-3c: lịch sử trạng thái (chỉ thêm).
      lichSuTrangThai: r.statusHistory.map((h) => ({ trangThai: h.status, tuNgay: day(h.effectiveDate), ghiLuc: h.createdAt.toISOString() })),
      lyDoNghi: r.leaveReason,
      ghiChu: r.note,
      taiKhoan: r.user ? { id: r.user.id, tenDangNhap: r.user.username, hoatDong: r.user.active } : null,
      congNhan: r.worker ? { id: r.worker.id, ma: r.worker.code, hoTen: r.worker.fullName } : null,
    };
  }

  private fileView(r: { id: string; employeeId: string; fileGroup: string; fileName: string; mimeType: string; size: number; createdAt: Date; assignmentId?: string | null; projectHistoryId?: string | null }) {
    return {
      id: r.id, nhanVienId: r.employeeId, nhom: r.fileGroup, tenTep: r.fileName, loaiTep: r.mimeType, kichThuoc: r.size, luc: r.createdAt.toISOString(),
      // M19-3c: tệp quyết định điều động, minh chứng công trình đã làm.
      dieuDongId: r.assignmentId ?? null, congTrinhId: r.projectHistoryId ?? null,
    };
  }
}

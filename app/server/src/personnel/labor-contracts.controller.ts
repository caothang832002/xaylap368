// M19-2 (docs/52 mục 3.2, 4.2, 4.10, 5; PL-57, PL-61 — CHUA-DOI-CHIEU): hợp đồng lao động và phụ lục.
// - Lập, sửa nháp, cho hiệu lực, chấm dứt, đánh dấu hết hạn: quyền HOP_DONG_LD_SUA (vai trò gán toàn công ty).
// - Xem: người có NHAN_SU_HO_SO_XEM / NHAN_SU_HO_SO_SUA / HOP_DONG_LD_SUA (toàn công ty) và chính nhân viên (qua Employee.userId).
// - Lương (mức lương, phụ cấp, lương đóng bảo hiểm) trả null cho người không có LUONG_XEM, trừ chính nhân viên (mục 4.10).
//   Đường dẫn xem chi tiết có lương khai báo sensitive-routes.ts nhóm HO_SO_NHAN_SU (nhật ký truy cập); danh sách không có lương.
// - Mỗi nhân viên tại một ngày chỉ một hợp đồng hiệu lực: kiểm khi cho hiệu lực hợp đồng và phụ lục gia hạn, khóa theo nhân viên.
//   Đây là ràng buộc dữ liệu (chặn), không phải quy tắc pháp lý.
// - Phụ lục đã hiệu lực không sửa, không xóa; sai thì lập phụ lục mới.
// - PL-57, PL-61: chỉ cảnh báo (tham số trống thì ghi "chưa có tham số"); không bao giờ chặn lưu.
// - Mẫu in: chỗ cắm theo cấu hình nhanSu.mauInHopDong; phần mềm KHÔNG soạn nội dung mẫu, chỉ trả trang tóm tắt.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import type { Prisma } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { LOAI_HOP_DONG_DOI_CHIEU, nhanSuConfig, type LaborContractType } from './hr-config.js';
import {
  allowancesJson,
  allowancesOf,
  changesJson,
  changesOf,
  consecutiveFixedTerm,
  contractEnd,
  orderedAmendments,
  overlapProblem,
  PL57_RULE_CODE,
  pl57Evaluation,
  PL61_RULE_CODE,
  pl61Evaluation,
  PRINT_TEMPLATE_NOTE,
  termsAsOf,
  termsAt,
  type AmendmentChanges,
  type ContractTerms,
  type JobGroupValue,
  type RuleEvaluation,
} from './labor-contract-calc.js';

const MAX_BYTES = 20 * 1024 * 1024;
/** Nhóm tệp của bản ký hợp đồng, phụ lục (tệp nằm trong EmployeeFile, tải qua nhan-vien/tep/:fileId có nhật ký truy cập). */
export const LABOR_CONTRACT_FILE_GROUP = 'HOP_DONG_LD';
const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const zAllowances = z.array(z.object({ thanhPhan: z.string().trim().min(1, 'Cần tên thành phần phụ cấp.').max(100), soTien: zMoney })).max(30);

const ContractInput = z.object({
  so: z.string().trim().min(1, 'Cần số hợp đồng.').max(60),
  loai: z.string().trim().min(1, 'Cần loại hợp đồng.').max(40),
  ngayKy: zDate.nullable().optional(),
  hieuLucTu: zDate,
  hieuLucDen: zDate.nullable().optional(),
  thuViec: z.boolean().optional(),
  thuViecTu: zDate.nullable().optional(),
  thuViecDen: zDate.nullable().optional(),
  chucDanhId: zUuid.nullable().optional(),
  donViId: zUuid.nullable().optional(),
  noiLamViec: zText(300),
  duAnNoiLamViecId: zUuid.nullable().optional(),
  luong: zMoney,
  donViLuong: z.enum(['THANG', 'NGAY', 'GIO']).optional(),
  phuCap: zAllowances.optional(),
  luongDongBaoHiem: zMoney.nullable().optional(),
  ghiChu: zText(2000),
});

const AmendmentInput = z.object({
  so: z.string().trim().min(1, 'Cần số phụ lục.').max(60),
  ngayKy: zDate.nullable().optional(),
  hieuLucTu: zDate,
  thayDoi: z
    .object({
      luong: zMoney.optional(),
      donViLuong: z.enum(['THANG', 'NGAY', 'GIO']).optional(),
      phuCap: zAllowances.optional(),
      chucDanhId: zUuid.nullable().optional(),
      noiLamViec: z.string().trim().max(300).nullable().optional(),
      duAnNoiLamViecId: zUuid.nullable().optional(),
      giaHanDen: zDate.nullable().optional(),
    })
    .refine((v) => Object.values(v).some((x) => x !== undefined), 'Phụ lục phải có ít nhất một nội dung thay đổi.'),
  ghiChu: zText(2000),
});

const TerminateInput = z.object({ ngay: zDate, lyDo: z.string().trim().min(1, 'Chấm dứt hợp đồng phải ghi lý do.').max(1000) });
const AtQuery = z.object({ ngay: zDate.optional() });
const ListQuery = z.object({
  nhanVienId: zUuid.optional(),
  trangThai: z.enum(['NHAP', 'HIEU_LUC', 'HET_HAN', 'CHAM_DUT']).optional(),
  sapHetTrongNgay: z.coerce.number().int().min(1).max(366).optional(),
  hetThuViecTrongNgay: z.coerce.number().int().min(1).max(366).optional(),
});

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

const CONTRACT_INCLUDE = {
  employee: { select: { id: true, code: true, fullName: true, userId: true, status: true, jobTitle: { select: { group: true } } } },
  amendments: true,
} satisfies Prisma.LaborContractInclude;

type ContractRow = Prisma.LaborContractGetPayload<{ include: typeof CONTRACT_INCLUDE }>;
type AmendmentRow = ContractRow['amendments'][number];

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const money = (v: bigint | null | undefined) => (v === null || v === undefined ? null : v.toString());

@Controller()
export class LaborContractsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Danh mục, danh sách

  /** Loại hợp đồng theo cấu hình; bộ mặc định CHUA-DOI-CHIEU (pháp chế 368 sửa theo văn bản, đề xuất PL-57). */
  @Get('hop-dong-lao-dong/loai')
  async types(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    return { doiChieu: LOAI_HOP_DONG_DOI_CHIEU, loai: (await nhanSuConfig(this.prisma)).loaiHopDong };
  }

  /** Danh sách hợp đồng toàn công ty (không có lương): lọc trạng thái, sắp hết hạn trong N ngày, hết thử việc trong N ngày. */
  @Get('hop-dong-lao-dong')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    if (!this.canViewAll(me)) throw new ForbiddenException('Bạn không có quyền xem danh sách hợp đồng lao động.');
    const q = parseInput(ListQuery, query);
    const rows = await this.prisma.laborContract.findMany({
      where: { ...(q.nhanVienId ? { employeeId: q.nhanVienId } : {}), ...(q.trangThai ? { status: q.trangThai } : {}) },
      include: CONTRACT_INCLUDE,
      orderBy: [{ effectiveFrom: 'desc' }, { number: 'asc' }],
      take: 2000,
    });
    const at = today();
    const types = (await nhanSuConfig(this.prisma)).loaiHopDong;
    return rows
      .map((r) => ({ row: r, end: contractEnd(r, r.amendments) }))
      .filter(({ row, end }) => {
        if (q.sapHetTrongNgay !== undefined) {
          if (row.status !== 'HIEU_LUC' || !end) return false;
          const left = daysBetween(at, end);
          if (left < 0 || left > q.sapHetTrongNgay) return false;
        }
        if (q.hetThuViecTrongNgay !== undefined) {
          if (row.status === 'CHAM_DUT' || !row.probation || !row.probationTo) return false;
          const left = daysBetween(at, row.probationTo);
          if (left < 0 || left > q.hetThuViecTrongNgay) return false;
        }
        return true;
      })
      .map(({ row, end }) => this.summary(row, end, types));
  }

  /** Hợp đồng của một nhân viên (có lương theo quyền). Khai báo sensitive-routes.ts. */
  @Get('nhan-vien/:id/hop-dong-lao-dong')
  async ofEmployee(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const employee = await this.findEmployee(id);
    if (!this.canView(me, employee.userId)) throw new NotFoundException('Không tìm thấy nhân viên.');
    const rows = await this.prisma.laborContract.findMany({ where: { employeeId: employee.id }, include: CONTRACT_INCLUDE, orderBy: { effectiveFrom: 'desc' } });
    const types = (await nhanSuConfig(this.prisma)).loaiHopDong;
    const salary = this.canSeeSalary(me, employee.userId);
    const at = today();
    return rows.map((r) => {
      const terms = termsAt(r, r.amendments, at);
      return { ...this.summary(r, contractEnd(r, r.amendments), types), hieuLucHomNay: terms ? this.termsView(terms, salary) : null };
    });
  }

  // ---------------------------------------------------------------- Chi tiết, giá trị hiệu lực, bản in

  /** Chi tiết hợp đồng: phụ lục, tệp bản ký, giá trị hiệu lực hôm nay, đánh giá PL-57, PL-61. Khai báo sensitive-routes.ts. */
  @Get('hop-dong-lao-dong/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.findVisible(me, id);
    return this.detail(me, row);
  }

  /** Giá trị hiệu lực tại một ngày = hợp đồng + phụ lục hiệu lực từ ≤ ngày. Ngoài thời hạn hợp đồng thì `hieuLuc: null`. */
  @Get('hop-dong-lao-dong/:id/hieu-luc')
  async effectiveAt(@CurrentUser() me: UserContext, @Param('id') id: string, @Query() query: Record<string, string>) {
    const row = await this.findVisible(me, id);
    const at = parseInput(AtQuery, query).ngay ?? today();
    const terms = row.status === 'NHAP' ? null : termsAt(row, row.amendments, at);
    return { hopDongId: row.id, ngay: day(at), hieuLuc: terms ? this.termsView(terms, this.canSeeSalary(me, row.employee.userId)) : null };
  }

  /** Dữ liệu bản in: chỗ cắm mẫu theo cấu hình (không có nội dung mẫu mặc định) và trang tóm tắt. Khai báo sensitive-routes.ts. */
  @Get('hop-dong-lao-dong/:id/ban-in')
  async print(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.findVisible(me, id);
    const cfg = await nhanSuConfig(this.prisma);
    const at = today();
    const terms = termsAt(row, row.amendments, at) ?? termsAsOf(row, row.amendments, row.effectiveFrom);
    const type = cfg.loaiHopDong.find((t) => t.ma === row.contractType);
    return {
      mauIn: cfg.mauInHopDong,
      doiChieu: LOAI_HOP_DONG_DOI_CHIEU,
      ghiChu: PRINT_TEMPLATE_NOTE,
      tomTat: {
        so: row.number,
        loai: type?.ten ?? row.contractType,
        nhanVien: { ma: row.employee.code, hoTen: row.employee.fullName },
        ngayKy: day(row.signDate),
        hieuLucTu: day(row.effectiveFrom),
        hieuLucDen: day(contractEnd(row, row.amendments)),
        thuViec: row.probation ? { tu: day(row.probationFrom), den: day(row.probationTo) } : null,
        trangThai: row.status,
        ...this.termsView(terms, this.canSeeSalary(me, row.employee.userId)),
      },
    };
  }

  // ---------------------------------------------------------------- Lập, sửa nháp, xóa nháp

  @Post('nhan-vien/:id/hop-dong-lao-dong')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const employee = await this.findEmployee(id);
    const input = parseInput(ContractInput, body);
    const data = await this.contractData(input);
    if (await this.prisma.laborContract.findUnique({ where: { employeeId_number: { employeeId: employee.id, number: input.so } } })) {
      throw new ConflictException(`Nhân viên đã có hợp đồng số ${input.so}.`);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.laborContract.create({ data: { ...data, employeeId: employee.id, createdById: me.userId }, include: CONTRACT_INCLUDE });
      await writeAudit(tx, { entityType: 'LaborContract', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { so: created.number, nhanVienId: employee.id, loai: created.contractType, hieuLucTu: day(created.effectiveFrom) } });
      return created;
    });
    return this.detail(me, row);
  }

  @Put('hop-dong-lao-dong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const current = await this.findContract(id);
    if (current.status !== 'NHAP') throw new ConflictException('Chỉ sửa được hợp đồng nháp. Hợp đồng đã hiệu lực thì lập phụ lục.');
    const input = parseInput(ContractInput, body);
    const data = await this.contractData(input);
    if (input.so !== current.number && (await this.prisma.laborContract.findUnique({ where: { employeeId_number: { employeeId: current.employeeId, number: input.so } } }))) {
      throw new ConflictException(`Nhân viên đã có hợp đồng số ${input.so}.`);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.laborContract.update({ where: { id }, data, include: CONTRACT_INCLUDE });
      // Vết sửa chỉ ghi tên trường đổi, không ghi số tiền.
      await writeAudit(tx, { entityType: 'LaborContract', entityId: id, action: 'SUA', projectId: null, userId: me.userId, after: { truongDoi: changedFields(current, updated) } });
      return updated;
    });
    return this.detail(me, row);
  }

  @Delete('hop-dong-lao-dong/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const current = await this.findContract(id);
    if (current.status !== 'NHAP') throw new ConflictException('Chỉ xóa được hợp đồng nháp.');
    await this.prisma.$transaction(async (tx) => {
      await tx.laborContractAmendment.deleteMany({ where: { contractId: id } });
      await tx.laborContract.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'LaborContract', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before: { so: current.number, nhanVienId: current.employeeId } });
    });
    return { id, daXoa: true };
  }

  // ---------------------------------------------------------------- Cho hiệu lực, chấm dứt, hết hạn

  /** Cho hiệu lực: chặn khi chồng ngày với hợp đồng đã ký khác của cùng nhân viên (khóa theo nhân viên trong giao dịch). */
  @Post('hop-dong-lao-dong/:id/hieu-luc')
  async activate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await tx.laborContract.findUnique({ where: { id }, include: CONTRACT_INCLUDE });
      if (!current) throw new NotFoundException('Không tìm thấy hợp đồng lao động.');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`hop-dong-lao-dong:${current.employeeId}`}))`;
      const fresh = await tx.laborContract.findUnique({ where: { id }, include: CONTRACT_INCLUDE });
      if (!fresh || fresh.status !== 'NHAP') throw new ConflictException('Chỉ cho hiệu lực được hợp đồng nháp.');
      await this.assertNoOverlap(tx, fresh.employeeId, fresh.id, { from: fresh.effectiveFrom, to: contractEnd(fresh, fresh.amendments) });
      const updated = await tx.laborContract.update({ where: { id }, data: { status: 'HIEU_LUC', activatedById: me.userId, activatedAt: new Date() }, include: CONTRACT_INCLUDE });
      await writeAudit(tx, { entityType: 'LaborContract', entityId: id, action: 'HIEU_LUC', projectId: null, userId: me.userId, after: { so: updated.number } });
      return updated;
    });
    return this.detail(me, row);
  }

  @Post('hop-dong-lao-dong/:id/cham-dut')
  async terminate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(TerminateInput, body);
    const current = await this.findContract(id);
    if (current.status !== 'HIEU_LUC') throw new ConflictException('Chỉ chấm dứt được hợp đồng đang hiệu lực.');
    if (input.ngay < current.effectiveFrom) throw new BadRequestException('Ngày chấm dứt không trước ngày hiệu lực của hợp đồng.');
    const end = contractEnd(current, current.amendments);
    if (end && input.ngay > end) throw new BadRequestException(`Ngày chấm dứt không sau ngày kết thúc hợp đồng (${day(end)}).`);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.laborContract.update({ where: { id }, data: { status: 'CHAM_DUT', terminatedOn: input.ngay, terminationReason: input.lyDo }, include: CONTRACT_INCLUDE });
      await writeAudit(tx, { entityType: 'LaborContract', entityId: id, action: 'CHAM_DUT', projectId: null, userId: me.userId, after: { ngay: day(input.ngay), lyDo: input.lyDo } });
      return updated;
    });
    return this.detail(me, row);
  }

  /** Đánh dấu hết hạn: chỉ khi đã qua ngày kết thúc (kể cả phụ lục gia hạn). Phần mềm không tự đổi trạng thái. */
  @Post('hop-dong-lao-dong/:id/het-han')
  async expire(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const current = await this.findContract(id);
    if (current.status !== 'HIEU_LUC') throw new ConflictException('Chỉ đánh dấu hết hạn được hợp đồng đang hiệu lực.');
    const end = contractEnd(current, current.amendments);
    if (!end || end >= today()) throw new ConflictException('Hợp đồng chưa qua ngày kết thúc nên chưa đánh dấu hết hạn được.');
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.laborContract.update({ where: { id }, data: { status: 'HET_HAN' }, include: CONTRACT_INCLUDE });
      await writeAudit(tx, { entityType: 'LaborContract', entityId: id, action: 'HET_HAN', projectId: null, userId: me.userId, after: { denNgay: day(end) } });
      return updated;
    });
    return this.detail(me, row);
  }

  // ---------------------------------------------------------------- Phụ lục

  @Post('hop-dong-lao-dong/:id/phu-luc')
  async createAmendment(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const contract = await this.findContract(id);
    if (contract.status !== 'HIEU_LUC') throw new ConflictException('Chỉ lập phụ lục cho hợp đồng đang hiệu lực.');
    const input = parseInput(AmendmentInput, body);
    await this.checkAmendment(contract, input);
    if (contract.amendments.some((a) => a.number === input.so)) throw new ConflictException(`Hợp đồng đã có phụ lục số ${input.so}.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.laborContractAmendment.create({
        data: { contractId: id, number: input.so, signDate: input.ngayKy ?? null, effectiveFrom: input.hieuLucTu, changes: changesJson(toChanges(input.thayDoi)) as Prisma.InputJsonValue, note: input.ghiChu, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'LaborContractAmendment', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { hopDongId: id, so: created.number, truongDoi: Object.keys(changesJson(toChanges(input.thayDoi))) } });
      return created;
    });
    return this.amendmentResult(me, id, row.id);
  }

  @Put('phu-luc-hop-dong-lao-dong/:id')
  async updateAmendment(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const current = await this.findAmendment(id);
    if (current.status !== 'NHAP') throw new ConflictException('Phụ lục đã hiệu lực không sửa được; sai thì lập phụ lục mới.');
    const contract = await this.findContract(current.contractId);
    const input = parseInput(AmendmentInput, body);
    await this.checkAmendment(contract, input);
    if (input.so !== current.number && contract.amendments.some((a) => a.number === input.so)) throw new ConflictException(`Hợp đồng đã có phụ lục số ${input.so}.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.laborContractAmendment.update({ where: { id }, data: { number: input.so, signDate: input.ngayKy ?? null, effectiveFrom: input.hieuLucTu, changes: changesJson(toChanges(input.thayDoi)) as Prisma.InputJsonValue, note: input.ghiChu } });
      await writeAudit(tx, { entityType: 'LaborContractAmendment', entityId: id, action: 'SUA', projectId: null, userId: me.userId, after: { so: input.so, truongDoi: Object.keys(changesJson(toChanges(input.thayDoi))) } });
    });
    return this.amendmentResult(me, current.contractId, id);
  }

  @Delete('phu-luc-hop-dong-lao-dong/:id')
  async removeAmendment(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const current = await this.findAmendment(id);
    if (current.status !== 'NHAP') throw new ConflictException('Phụ lục đã hiệu lực không xóa được.');
    await this.prisma.$transaction(async (tx) => {
      await tx.laborContractAmendment.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'LaborContractAmendment', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before: { so: current.number, hopDongId: current.contractId } });
    });
    return { id, daXoa: true };
  }

  /** Cho hiệu lực phụ lục; phụ lục gia hạn thì kiểm không chồng ngày với hợp đồng khác của nhân viên. */
  @Post('phu-luc-hop-dong-lao-dong/:id/hieu-luc')
  async activateAmendment(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const current = await this.findAmendment(id);
    await this.prisma.$transaction(async (tx) => {
      const contract = await tx.laborContract.findUnique({ where: { id: current.contractId }, include: CONTRACT_INCLUDE });
      if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng lao động.');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`hop-dong-lao-dong:${contract.employeeId}`}))`;
      const fresh = await tx.laborContractAmendment.findUnique({ where: { id } });
      if (!fresh || fresh.status !== 'NHAP') throw new ConflictException('Chỉ cho hiệu lực được phụ lục nháp.');
      if (contract.status !== 'HIEU_LUC') throw new ConflictException('Hợp đồng không còn hiệu lực nên không cho hiệu lực phụ lục được.');
      const activated = { ...fresh, status: 'HIEU_LUC' as const };
      const amendments = [...contract.amendments.filter((a) => a.id !== id), activated];
      if (changesOf(fresh.changes).giaHanDen !== undefined) {
        await this.assertNoOverlap(tx, contract.employeeId, contract.id, { from: contract.effectiveFrom, to: contractEnd(contract, amendments) });
      }
      await tx.laborContractAmendment.update({ where: { id }, data: { status: 'HIEU_LUC', activatedById: me.userId, activatedAt: new Date() } });
      await writeAudit(tx, { entityType: 'LaborContractAmendment', entityId: id, action: 'HIEU_LUC', projectId: null, userId: me.userId, after: { so: fresh.number, hopDongId: contract.id } });
    });
    return this.amendmentResult(me, current.contractId, id);
  }

  // ---------------------------------------------------------------- Tệp bản ký

  /** Tải lên bản ký của hợp đồng (hoặc phụ lục: trường `phuLucId`). Tệp lưu ở EmployeeFile nhóm HOP_DONG_LD, không sửa tệp đã tải. */
  @Post('hop-dong-lao-dong/:id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async upload(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    this.requireEdit(me);
    const contract = await this.findContract(id);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const amendmentId = (body as { phuLucId?: unknown } | null)?.phuLucId;
    if (amendmentId !== undefined && amendmentId !== '' && (typeof amendmentId !== 'string' || !contract.amendments.some((a) => a.id === amendmentId))) {
      throw new BadRequestException('Phụ lục không thuộc hợp đồng này.');
    }
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.employeeFile.create({
        data: {
          employeeId: contract.employeeId,
          fileGroup: LABOR_CONTRACT_FILE_GROUP,
          fileName,
          mimeType: file.mimetype || 'application/octet-stream',
          size: file.size,
          sha256: hash,
          storageKey,
          uploadedById: me.userId,
          laborContractId: contract.id,
          laborAmendmentId: typeof amendmentId === 'string' && amendmentId ? amendmentId : null,
        },
      });
      await writeAudit(tx, { entityType: 'LaborContract', entityId: contract.id, action: 'DINH_KEM_TEP', projectId: null, userId: me.userId, after: { tep: fileName, sha256: hash, kichThuoc: file.size, phuLucId: created.laborAmendmentId } });
      return created;
    });
    return { id: row.id, tenTep: row.fileName, sha256: row.sha256, kichThuoc: row.size, phuLucId: row.laborAmendmentId, duongDan: `/api/nhan-vien/tep/${row.id}` };
  }

  // ---------------------------------------------------------------- Phần chung

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireEdit(me: UserContext): void {
    this.denyExternal(me);
    if (!can(me, 'HOP_DONG_LD_SUA', null)) throw new ForbiddenException('Bạn không có quyền lập, sửa hợp đồng lao động.');
  }

  private canViewAll(me: UserContext): boolean {
    return !me.external && (can(me, 'NHAN_SU_HO_SO_XEM', null) || can(me, 'NHAN_SU_HO_SO_SUA', null) || can(me, 'HOP_DONG_LD_SUA', null));
  }

  private canView(me: UserContext, employeeUserId: string | null): boolean {
    return this.canViewAll(me) || (!me.external && employeeUserId !== null && employeeUserId === me.userId);
  }

  /** Mục 4.10: lương chỉ cho LUONG_XEM (toàn công ty) hoặc chính nhân viên. */
  private canSeeSalary(me: UserContext, employeeUserId: string | null): boolean {
    if (me.external) return false;
    return can(me, 'LUONG_XEM', null) || (employeeUserId !== null && employeeUserId === me.userId);
  }

  private async findEmployee(id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.employee.findUnique({ where: { id }, select: { id: true, userId: true } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy nhân viên.');
    return row;
  }

  private async findContract(id: string): Promise<ContractRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.laborContract.findUnique({ where: { id }, include: CONTRACT_INCLUDE }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy hợp đồng lao động.');
    return row;
  }

  /** Người không xem được thì báo "không tìm thấy" (không lộ có hợp đồng hay không). */
  private async findVisible(me: UserContext, id: string): Promise<ContractRow> {
    this.denyExternal(me);
    const row = await this.findContract(id);
    if (!this.canView(me, row.employee.userId)) throw new NotFoundException('Không tìm thấy hợp đồng lao động.');
    return row;
  }

  private async findAmendment(id: string): Promise<AmendmentRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.laborContractAmendment.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy phụ lục hợp đồng lao động.');
    return row;
  }

  private async contractData(input: z.infer<typeof ContractInput>) {
    const cfg = await nhanSuConfig(this.prisma);
    const type = cfg.loaiHopDong.find((t) => t.ma === input.loai);
    if (!type) throw new BadRequestException(`Loại hợp đồng không có trong cấu hình: ${cfg.loaiHopDong.map((t) => t.ma).join(', ')}.`);
    const to = input.hieuLucDen ?? null;
    if (type.coThoiHan && !to) throw new BadRequestException(`${type.ten} phải có ngày hiệu lực đến.`);
    if (!type.coThoiHan && to) throw new BadRequestException(`${type.ten} không có ngày hiệu lực đến.`);
    if (to && to < input.hieuLucTu) throw new BadRequestException('Ngày hiệu lực đến phải sau ngày hiệu lực từ.');
    const probation = input.thuViec === true;
    if (probation) {
      if (!input.thuViecTu || !input.thuViecDen) throw new BadRequestException('Có thử việc thì phải ghi thử việc từ ngày, đến ngày.');
      if (input.thuViecDen < input.thuViecTu) throw new BadRequestException('Ngày kết thúc thử việc phải sau ngày bắt đầu.');
    }
    await this.checkRefs(input.chucDanhId ?? null, input.donViId ?? null, input.duAnNoiLamViecId ?? null);
    return {
      number: input.so,
      contractType: input.loai,
      signDate: input.ngayKy ?? null,
      effectiveFrom: input.hieuLucTu,
      effectiveTo: to,
      probation,
      probationFrom: probation ? input.thuViecTu! : null,
      probationTo: probation ? input.thuViecDen! : null,
      jobTitleId: input.chucDanhId ?? null,
      orgUnitId: input.donViId ?? null,
      workplaceText: input.noiLamViec,
      workplaceProjectId: input.duAnNoiLamViecId ?? null,
      salaryAmount: input.luong,
      salaryUnit: input.donViLuong ?? 'THANG',
      allowances: allowancesJson(input.phuCap ?? []) as Prisma.InputJsonValue,
      insuranceSalary: input.luongDongBaoHiem ?? null,
      note: input.ghiChu,
    };
  }

  private async checkRefs(jobTitleId: string | null, orgUnitId: string | null, projectId: string | null): Promise<void> {
    if (jobTitleId && !(await this.prisma.jobTitle.findUnique({ where: { id: jobTitleId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy chức danh.');
    if (orgUnitId && !(await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đơn vị.');
    if (projectId && !(await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy dự án nơi làm việc.');
  }

  private async checkAmendment(contract: ContractRow, input: z.infer<typeof AmendmentInput>): Promise<void> {
    if (input.hieuLucTu < contract.effectiveFrom) throw new BadRequestException('Phụ lục không hiệu lực trước ngày hiệu lực của hợp đồng.');
    const end = contractEnd(contract, contract.amendments);
    if (end && input.hieuLucTu > end) throw new BadRequestException(`Phụ lục phải hiệu lực trong thời hạn hợp đồng (đến ${day(end)}).`);
    const ext = input.thayDoi.giaHanDen;
    if (ext !== undefined) {
      const types = (await nhanSuConfig(this.prisma)).loaiHopDong;
      if (!types.find((t) => t.ma === contract.contractType)?.coThoiHan) throw new BadRequestException('Hợp đồng không thời hạn thì không gia hạn bằng phụ lục.');
      if (!ext) throw new BadRequestException('Gia hạn phải ghi ngày đến.');
      if (ext < input.hieuLucTu) throw new BadRequestException('Ngày gia hạn đến phải sau ngày hiệu lực của phụ lục.');
    }
    await this.checkRefs(input.thayDoi.chucDanhId ?? null, null, input.thayDoi.duAnNoiLamViecId ?? null);
  }

  private async assertNoOverlap(tx: Prisma.TransactionClient, employeeId: string, selfId: string, range: { from: Date; to: Date | null }): Promise<void> {
    const others = await tx.laborContract.findMany({ where: { employeeId, id: { not: selfId }, status: { in: ['HIEU_LUC', 'HET_HAN', 'CHAM_DUT'] } }, include: { amendments: true } });
    const problem = overlapProblem(range, others.map((o) => ({ number: o.number, range: { from: o.effectiveFrom, to: contractEnd(o, o.amendments) } })));
    if (problem) throw new ConflictException(problem);
  }

  private async amendmentResult(me: UserContext, contractId: string, amendmentId: string) {
    const contract = await this.findContract(contractId);
    const detail = await this.detail(me, contract);
    return { ...detail, phuLucId: amendmentId };
  }

  /** PL-57 (hợp đồng) và PL-61 (lương tại ngày hiệu lực của hợp đồng và từng phụ lục). Chỉ cảnh báo. */
  private async legalChecks(row: ContractRow, types: readonly LaborContractType[]): Promise<RuleEvaluation[]> {
    const type = types.find((t) => t.ma === row.contractType);
    const pl57Rule = await this.rules.findRule(PL57_RULE_CODE, { date: row.effectiveFrom, fundingSource: null });
    const earlier = await this.prisma.laborContract.findMany({ where: { employeeId: row.employeeId, id: { not: row.id }, status: { in: ['HIEU_LUC', 'HET_HAN', 'CHAM_DUT'] } }, select: { effectiveFrom: true, contractType: true } });
    const fixed = (code: string) => types.find((t) => t.ma === code)?.coThoiHan ?? false;
    let group: JobGroupValue | null = (row.employee.jobTitle?.group as JobGroupValue | undefined) ?? null;
    if (row.jobTitleId) group = ((await this.prisma.jobTitle.findUnique({ where: { id: row.jobTitleId }, select: { group: true } }))?.group as JobGroupValue | undefined) ?? group;
    const pl57 = pl57Evaluation(pl57Rule, {
      coThoiHan: type?.coThoiHan ?? false,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
      probation: row.probation,
      probationFrom: row.probationFrom,
      probationTo: row.probationTo,
      nhomChucDanh: group,
      soLanCoThoiHanLienTiep: consecutiveFixedTerm({ effectiveFrom: row.effectiveFrom, coThoiHan: type?.coThoiHan ?? false }, earlier.map((e) => ({ effectiveFrom: e.effectiveFrom, coThoiHan: fixed(e.contractType) }))),
    });
    // PL-61 tại ngày hiệu lực của hợp đồng và của từng phụ lục (kể cả nháp: xem trước cảnh báo trước khi cho hiệu lực).
    const pl61Rule = await this.rules.findRule(PL61_RULE_CODE, { date: row.effectiveFrom, fundingSource: null });
    const evaluations = [pl61Evaluation(pl61Rule, termsAsOf(row, row.amendments, row.effectiveFrom), row.effectiveFrom)];
    for (const a of row.amendments) {
      const withThis = row.amendments.map((x) => (x.id === a.id ? { ...x, status: 'HIEU_LUC' as const } : x));
      evaluations.push(pl61Evaluation(pl61Rule, termsAsOf(row, withThis, a.effectiveFrom), a.effectiveFrom));
    }
    const pl61: RuleEvaluation = evaluations.find((e) => e.checks.some((c) => c.outcome !== 'DAT')) ?? evaluations[evaluations.length - 1];
    return [pl57, pl61];
  }

  private summary(r: ContractRow, end: Date | null, types: readonly LaborContractType[]) {
    return {
      id: r.id,
      so: r.number,
      loai: r.contractType,
      tenLoai: types.find((t) => t.ma === r.contractType)?.ten ?? r.contractType,
      nhanVien: { id: r.employee.id, ma: r.employee.code, hoTen: r.employee.fullName, trangThai: r.employee.status },
      ngayKy: day(r.signDate),
      hieuLucTu: day(r.effectiveFrom),
      hieuLucDen: day(r.effectiveTo),
      denNgayThucTe: day(end),
      thuViec: r.probation,
      thuViecTu: day(r.probationFrom),
      thuViecDen: day(r.probationTo),
      trangThai: r.status,
      ngayChamDut: day(r.terminatedOn),
      soPhuLuc: r.amendments.length,
    };
  }

  private termsView(t: ContractTerms, salary: boolean) {
    return {
      luong: salary ? money(t.luong) : null,
      donViLuong: t.donViLuong,
      phuCap: salary ? t.phuCap.map((p) => ({ thanhPhan: p.thanhPhan, soTien: money(p.soTien) })) : null,
      chucDanhId: t.chucDanhId,
      noiLamViec: t.noiLamViec,
      duAnNoiLamViecId: t.duAnNoiLamViecId,
      denNgay: day(t.denNgay),
      phuLucDaAp: t.phuLucDaAp,
    };
  }

  private async detail(me: UserContext, r: ContractRow) {
    const types = (await nhanSuConfig(this.prisma)).loaiHopDong;
    const salary = this.canSeeSalary(me, r.employee.userId);
    const files = await this.prisma.employeeFile.findMany({ where: { laborContractId: r.id }, orderBy: { createdAt: 'asc' } });
    const at = today();
    const terms = r.status === 'NHAP' ? null : termsAt(r, r.amendments, at);
    return {
      ...this.summary(r, contractEnd(r, r.amendments), types),
      chucDanhId: r.jobTitleId,
      donViId: r.orgUnitId,
      noiLamViec: r.workplaceText,
      duAnNoiLamViecId: r.workplaceProjectId,
      duocXemLuong: salary,
      luong: salary ? money(r.salaryAmount) : null,
      donViLuong: r.salaryUnit,
      phuCap: salary ? allowancesOf(r.allowances).map((p) => ({ thanhPhan: p.thanhPhan, soTien: money(p.soTien) })) : null,
      luongDongBaoHiem: salary ? money(r.insuranceSalary) : null,
      lyDoChamDut: r.terminationReason,
      ghiChu: r.note,
      phuLuc: orderedAmendments(r.amendments)
        .concat(r.amendments.filter((a) => a.status !== 'HIEU_LUC'))
        .map((a) => ({ id: a.id, so: a.number, ngayKy: day(a.signDate), hieuLucTu: day(a.effectiveFrom), trangThai: a.status, ghiChu: a.note, thayDoi: this.changesView(changesOf(a.changes), salary) })),
      tep: files.map((f) => ({ id: f.id, tenTep: f.fileName, sha256: f.sha256, kichThuoc: f.size, phuLucId: f.laborAmendmentId, duongDan: `/api/nhan-vien/tep/${f.id}` })),
      hieuLucHomNay: terms ? this.termsView(terms, salary) : null,
      phapLy: await this.legalChecks(r, types),
    };
  }

  private changesView(c: AmendmentChanges, salary: boolean) {
    const out: Record<string, unknown> = changesJson(c);
    if (!salary) {
      if ('luong' in out) out.luong = null;
      if ('phuCap' in out) out.phuCap = null;
    }
    return out;
  }
}

function toChanges(input: z.infer<typeof AmendmentInput>['thayDoi']): AmendmentChanges {
  const out: AmendmentChanges = {};
  if (input.luong !== undefined) out.luong = input.luong;
  if (input.donViLuong !== undefined) out.donViLuong = input.donViLuong;
  if (input.phuCap !== undefined) out.phuCap = input.phuCap;
  if (input.chucDanhId !== undefined) out.chucDanhId = input.chucDanhId;
  if (input.noiLamViec !== undefined) out.noiLamViec = input.noiLamViec ? input.noiLamViec : null;
  if (input.duAnNoiLamViecId !== undefined) out.duAnNoiLamViecId = input.duAnNoiLamViecId;
  if (input.giaHanDen !== undefined) out.giaHanDen = input.giaHanDen;
  return out;
}

function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const keys = ['number', 'contractType', 'signDate', 'effectiveFrom', 'effectiveTo', 'probation', 'probationFrom', 'probationTo', 'jobTitleId', 'orgUnitId', 'workplaceText', 'workplaceProjectId', 'salaryAmount', 'salaryUnit', 'allowances', 'insuranceSalary', 'note'];
  const norm = (v: unknown) => JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x));
  return keys.filter((k) => norm(before[k]) !== norm(after[k]));
}

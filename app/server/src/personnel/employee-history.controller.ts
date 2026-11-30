// M19-3 (docs/52 mục 3.3, 4.3): công trình đã làm của nhân viên và tổng kinh nghiệm.
// - Xem: người có NHAN_SU_HO_SO_XEM / NHAN_SU_HO_SO_SUA (toàn công ty) hoặc chính nhân viên (Employee.userId).
// - Nhập tay, sửa, xóa: NHAN_SU_HO_SO_SUA (toàn công ty), chỉ dòng nguồn NHAP_TAY. Dòng nguồn DIEU_DONG sinh từ điều động kết thúc,
//   không sửa tay (sửa điều động thì sinh lại). Sửa dòng đã xác nhận thì bỏ xác nhận.
// - Xác nhận: NANG_LUC_DANH_GIA (toàn công ty); người nhập dòng không tự xác nhận.
// - M19-3c: minh chứng (tệp) của dòng công trình đã làm — NHAN_SU_HO_SO_SUA hoặc NANG_LUC_DANH_GIA (toàn công ty) đính, mọi nguồn dòng; lưu ở
//   bảng tệp hồ sơ nhân viên (không thuộc dự án), tải qua `nhan-vien/tep/:fileId` (nhật ký truy cập HO_SO_NHAN_SU). Dòng nguồn điều động
//   được sinh lại khi điều động đổi thì tệp vẫn ở hồ sơ, chỉ mất liên kết dòng (phiên tự động quyết).
// Tổng kinh nghiệm: cách tính do phần mềm chọn (employee-dispatch.ts), không thay cách xét kinh nghiệm theo luật của PL-09.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { WorkGrade } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EXPERIENCE_RULE_TEXT, STATUS_HISTORY_SELECT, totalExperienceMonths } from './employee-dispatch.js';
import { EMPLOYEE_FILE_MAX_BYTES, employeeFileView, EVIDENCE_FILE_GROUP, storeEmployeeFile, type EmployeeFileRow, type UploadedBlob } from './employee-files.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const HistoryInput = z
  .object({
    duAnId: zUuid.nullable().optional(),
    tenCongTrinh: zText(300),
    loaiCongTrinh: zText(60),
    cap: z.enum(Object.values(WorkGrade) as [WorkGrade, ...WorkGrade[]]).nullable().optional(),
    vaiTro: zText(200),
    tuNgay: zDate,
    denNgay: zDate.nullable().optional(),
    chuDauTu: zText(300),
  })
  .strict();

type HistoryRow = Awaited<ReturnType<PrismaService['employeeProjectHistory']['findUniqueOrThrow']>>;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

@Controller()
export class EmployeeHistoryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('nhan-vien/:id/cong-trinh')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const e = await this.visibleEmployee(me, id);
    const rows = await this.prisma.employeeProjectHistory.findMany({ where: { employeeId: e.id }, orderBy: [{ fromDate: 'desc' }, { createdAt: 'desc' }] });
    const files = await this.prisma.employeeFile.findMany({ where: { employeeId: e.id, projectHistoryId: { not: null } }, orderBy: { createdAt: 'asc' } });
    return {
      nhanVienId: e.id,
      tongKinhNghiemThang: totalExperienceMonths(e, today()),
      cachTinhKinhNghiem: EXPERIENCE_RULE_TEXT,
      congTrinh: rows.map((r) => this.view(r, files.filter((f) => f.projectHistoryId === r.id))),
    };
  }

  @Post('nhan-vien/:id/cong-trinh')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const e = await this.employeeOr404(id);
    const input = parseInput(HistoryInput, body);
    await this.validate(input);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.employeeProjectHistory.create({ data: { ...this.data(input), employeeId: e.id, source: 'NHAP_TAY', createdById: me.userId } });
      await writeAudit(tx, { entityType: 'EmployeeProjectHistory', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return row;
    });
    return this.view(created);
  }

  @Patch('cong-trinh-da-lam/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.manualRow(id);
    const input = parseInput(HistoryInput, body);
    await this.validate(input);
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.employeeProjectHistory.update({ where: { id }, data: { ...this.data(input), confirmedById: null, confirmedAt: null } });
      await writeAudit(tx, { entityType: 'EmployeeProjectHistory', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    return this.view(after);
  }

  @Delete('cong-trinh-da-lam/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEdit(me);
    const before = await this.manualRow(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.employeeProjectHistory.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'EmployeeProjectHistory', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before });
    });
    return { ok: true };
  }

  @Post('cong-trinh-da-lam/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (me.external || !can(me, 'NANG_LUC_DANH_GIA', null)) throw new ForbiddenException('Bạn không có quyền xác nhận công trình đã làm (cần NANG_LUC_DANH_GIA).');
    const before = zUuid.safeParse(id).success ? await this.prisma.employeeProjectHistory.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy công trình đã làm.');
    if (before.createdById === me.userId) throw new ForbiddenException('Người nhập dòng không tự xác nhận.');
    const own = await this.prisma.employee.findUnique({ where: { id: before.employeeId }, select: { userId: true } });
    if (own?.userId === me.userId) throw new ForbiddenException('Không tự xác nhận công trình của chính mình.');
    if (before.confirmedAt) throw new ConflictException('Dòng này đã được xác nhận.');
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.employeeProjectHistory.update({ where: { id }, data: { confirmedById: me.userId, confirmedAt: new Date() } });
      await writeAudit(tx, { entityType: 'EmployeeProjectHistory', entityId: id, action: 'XAC_NHAN', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    return this.view(after);
  }

  /** M19-3c: đính minh chứng vào dòng công trình đã làm. */
  @Post('cong-trinh-da-lam/:id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: EMPLOYEE_FILE_MAX_BYTES } }))
  async uploadEvidence(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined) {
    if (me.external || !(can(me, 'NHAN_SU_HO_SO_SUA', null) || can(me, 'NANG_LUC_DANH_GIA', null))) {
      throw new ForbiddenException('Bạn không có quyền đính minh chứng công trình đã làm (cần NHAN_SU_HO_SO_SUA hoặc NANG_LUC_DANH_GIA).');
    }
    const row = zUuid.safeParse(id).success ? await this.prisma.employeeProjectHistory.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy công trình đã làm.');
    const saved = await storeEmployeeFile(this.prisma, { employeeId: row.employeeId, fileGroup: EVIDENCE_FILE_GROUP, file, userId: me.userId, projectHistoryId: row.id });
    return employeeFileView(saved);
  }

  // ---------------------------------------------------------------- Nội bộ

  private requireEdit(me: UserContext): void {
    if (me.external || !can(me, 'NHAN_SU_HO_SO_SUA', null)) throw new ForbiddenException('Bạn không có quyền nhập công trình đã làm (cần NHAN_SU_HO_SO_SUA).');
  }

  private async employeeOr404(id: string) {
    const e = zUuid.safeParse(id).success
      ? await this.prisma.employee.findUnique({ where: { id }, select: { id: true, userId: true, priorExperienceMonths: true, joinDate: true, leaveDate: true, statusHistory: STATUS_HISTORY_SELECT } })
      : null;
    if (!e) throw new NotFoundException('Không tìm thấy nhân viên.');
    return e;
  }

  /** Người không xem được thì báo "không tìm thấy" (không lộ có hồ sơ hay không). */
  private async visibleEmployee(me: UserContext, id: string) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const e = await this.employeeOr404(id);
    const all = can(me, 'NHAN_SU_HO_SO_XEM', null) || can(me, 'NHAN_SU_HO_SO_SUA', null);
    if (!all && e.userId !== me.userId) throw new NotFoundException('Không tìm thấy nhân viên.');
    return e;
  }

  private async manualRow(id: string): Promise<HistoryRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.employeeProjectHistory.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy công trình đã làm.');
    if (row.source !== 'NHAP_TAY') throw new ConflictException('Dòng sinh từ điều động không sửa tay được; sửa điều động thì dòng được sinh lại.');
    return row;
  }

  private async validate(input: z.infer<typeof HistoryInput>): Promise<void> {
    const problems: string[] = [];
    if (!input.duAnId && !input.tenCongTrinh) problems.push('Cần chọn dự án hoặc ghi tên công trình.');
    if (input.denNgay && input.denNgay < input.tuNgay) problems.push('Đến ngày không được trước từ ngày.');
    if (input.duAnId && !(await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) problems.push('Không tìm thấy dự án.');
    if (problems.length) throw new BadRequestException({ message: 'Công trình đã làm chưa hợp lệ.', chiTiet: problems });
  }

  private data(input: z.infer<typeof HistoryInput>) {
    return {
      projectId: input.duAnId ?? null, projectName: input.tenCongTrinh, workTypeCode: input.loaiCongTrinh, grade: input.cap ?? null, role: input.vaiTro,
      fromDate: input.tuNgay, toDate: input.denNgay ?? null, investorName: input.chuDauTu,
    };
  }

  private view(r: HistoryRow, files: readonly EmployeeFileRow[] = []) {
    return {
      minhChung: files.map(employeeFileView),
      id: r.id, nhanVienId: r.employeeId, duAnId: r.projectId, tenCongTrinh: r.projectName, loaiCongTrinh: r.workTypeCode, cap: r.grade, vaiTro: r.role,
      tuNgay: day(r.fromDate), denNgay: day(r.toDate), chuDauTu: r.investorName, nguon: r.source, nhanNguon: r.source === 'DIEU_DONG' ? 'Từ điều động' : 'Nhập tay',
      daXacNhan: r.confirmedAt !== null, nguoiXacNhanId: r.confirmedById, xacNhanLuc: r.confirmedAt,
    };
  }
}

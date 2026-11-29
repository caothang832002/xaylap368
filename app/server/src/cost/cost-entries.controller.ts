// M12-5 (docs/48 mục 3.2, 4.5 phần ghi tay, 4.8, 5): sổ chi phí thực tế của dự án — phần ghi tay.
// - Sổ CHỈ THÊM: không có đường dẫn sửa, xóa; cơ sở dữ liệu cũng chặn sửa, xóa. Ghi sai thì ghi bút toán đảo (số tiền âm).
// - Ghi tay, đảo, nhập Excel: quyền CHI_PHI_GHI (kế toán, kế toán trưởng). Bắt buộc chứng từ tham chiếu.
// - Bút toán tự gom từ kho, thầu phụ, hóa đơn nhà cung cấp do việc M12-6 ghi; ở đây chỉ đảo được bút toán ghi tay (bút toán
//   tự gom đảo theo sự kiện gốc: phiếu hoàn, hủy chốt kỳ…).
// - Che số tiền (mục 4.8): người không được xem nhận `null`; bút toán nguồn thầu phụ còn cần XEM_DON_GIA_GIAO_THAU.
// - Tiền là số nguyên đồng; ở đây chỉ có phép cộng, không có làm tròn.
import { BadRequestException, Body, ConflictException, Controller, Get, Param, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen, lockedPeriodProblem } from '../accounting/management-period.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { cellDate } from '../schedule/schedule-import-files.js';
import { COST_SOURCES, findEntryTable } from './cost-calc.js';
import {
  activeCodesByCode, costCodes, costEntryOr404, costVisibility, MAX_COST_ROWS, MAX_COST_UPLOAD_BYTES, readUploadedWorkbook, resolveWbsCode, uploadedName, wbsLookup, XLSX_MIME, type UploadedExcel,
} from './cost-queries.js';

const MAX_LIST = 2000;
const zReference = z.string().trim().min(1, 'Phải ghi chứng từ tham chiếu.').max(200);
const EntryInput = z.object({
  ngay: zDate,
  khoanMucId: zUuid,
  hangMucId: zUuid.nullable().optional(),
  soTien: zMoney,
  chungTu: zReference,
  moTa: z.string().trim().min(1, 'Phải ghi mô tả.').max(500),
});
const ReverseInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do đảo bút toán.').max(500), ngay: zDate.optional() });
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
const ListQuery = z.object({ tuNgay: optional(zDate), denNgay: optional(zDate), nguon: optional(z.enum(COST_SOURCES)), khoanMucId: optional(zUuid), hangMucId: optional(zUuid), chung: optional(z.enum(['1'])) });

const iso = (date: Date) => date.toISOString().slice(0, 10);

@Controller()
export class CostEntriesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Tệp mẫu Excel để nhập các khoản chi phí ghi tay (bố cục riêng của phần mềm, không phải mẫu sổ kế toán của nhà nước). */
  @Get('tep-mau-so-chi-phi')
  async template(): Promise<StreamableFile> {
    const buffer = await writeTableXlsx('Sổ chi phí', 'Mẫu nhập sổ chi phí ghi tay — ngày dạng ngày/tháng/năm; mã hạng mục để trống là chung toàn dự án; số tiền là số nguyên đồng, lớn hơn 0', [
      { header: 'Ngày', key: 'date', width: 14 }, { header: 'Mã khoản mục', key: 'code', width: 16 }, { header: 'Mã hạng mục', key: 'wbs', width: 18 }, { header: 'Số tiền', key: 'amount', width: 20 },
      { header: 'Chứng từ', key: 'reference', width: 24 }, { header: 'Mô tả', key: 'description', width: 40 },
    ], []);
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: 'attachment; filename="mau-nhap-so-chi-phi.xlsx"' });
  }

  /** Sổ chi phí của dự án, lọc theo ngày, nguồn, khoản mục, hạng mục (`chung=1`: chỉ các bút toán không gắn hạng mục). */
  @Get('du-an/:projectId/chi-phi/so')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() query: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const q = parseInput(ListQuery, query ?? {});
    const where = {
      projectId,
      ...(q.tuNgay || q.denNgay ? { entryDate: { ...(q.tuNgay ? { gte: q.tuNgay } : {}), ...(q.denNgay ? { lte: q.denNgay } : {}) } } : {}),
      ...(q.nguon ? { source: q.nguon } : {}),
      ...(q.khoanMucId ? { costCodeId: q.khoanMucId } : {}),
      ...(q.chung ? { wbsNodeId: null } : q.hangMucId ? { wbsNodeId: q.hangMucId } : {}),
    };
    const [rows, total, subcontractCount, codes, wbs] = await Promise.all([
      scoped.costEntry.findMany({ where, orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }], take: MAX_LIST }),
      scoped.costEntry.aggregate({ where, _sum: { amount: true }, _count: { _all: true } }),
      scoped.costEntry.count({ where: { ...where, source: 'THAU_PHU' } }),
      costCodes(this.prisma),
      wbsLookup(scoped, projectId),
    ]);
    const reversedBy = new Map((rows.length ? await scoped.costEntry.findMany({ where: { projectId, reversesId: { in: rows.map((r) => r.id) } }, select: { id: true, reversesId: true } }) : []).map((r) => [r.reversesId!, r.id]));
    const names = await userNames(this.prisma, rows.map((r) => r.createdById));
    const visibility = costVisibility(me, projectId);
    const codeOf = new Map(codes.map((c) => [c.id, c]));
    // Tổng có lẫn bút toán thầu phụ mà người xem không được xem đơn giá giao thầu thì không trả tổng (tránh suy ngược).
    const totalVisible = visibility.ledger && (visibility.subcontract || subcontractCount === 0);
    return {
      duocXemSoTien: visibility.ledger, soButToan: total._count._all, tongSoTien: totalVisible ? (total._sum.amount ?? 0n) : null, conNua: total._count._all > rows.length,
      dong: rows.map((r) => ({
        id: r.id, ngay: r.entryDate, hangMucId: r.wbsNodeId, maHangMuc: r.wbsNodeId ? (wbs.byId.get(r.wbsNodeId)?.code ?? null) : null, tenHangMuc: r.wbsNodeId ? (wbs.byId.get(r.wbsNodeId)?.name ?? null) : 'Chung toàn dự án',
        khoanMucId: r.costCodeId, maKhoanMuc: codeOf.get(r.costCodeId)?.code ?? null, tenKhoanMuc: codeOf.get(r.costCodeId)?.name ?? null,
        soTien: visibility.ledger && (r.source !== 'THAU_PHU' || visibility.subcontract) ? r.amount : null,
        nguon: r.source, maNguon: r.sourceId, chungTu: r.reference, moTa: r.description, daoButToanId: r.reversesId, biDaoBoiId: reversedBy.get(r.id) ?? null,
        nguoiGhiId: r.createdById, nguoiGhi: r.createdById ? (names.get(r.createdById) ?? null) : null, ghiLuc: r.createdAt,
      })),
    };
  }

  /** Ghi tay một khoản chi phí chưa có phân hệ (nhân công, máy, chi phí chung, tài chính…). Số tiền phải lớn hơn 0; muốn giảm thì đảo bút toán. */
  @Post('du-an/:projectId/chi-phi/so')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'CHI_PHI_GHI', projectId);
    const input = parseInput(EntryInput, body);
    const problems: string[] = [];
    const code = (await costCodes(this.prisma)).find((c) => c.id === input.khoanMucId);
    if (!code) problems.push('Không tìm thấy khoản mục chi phí.');
    else if (!code.active) problems.push(`Khoản mục "${code.code}" đã ngừng dùng.`);
    if (input.hangMucId && !(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId }, select: { id: true } }))) problems.push('Không tìm thấy hạng mục trong dự án.');
    if (input.soTien <= 0n) problems.push('Số tiền phải lớn hơn 0. Muốn ghi giảm thì đảo bút toán đã ghi.');
    if (input.ngay > today()) problems.push('Ngày ghi không được sau hôm nay.');
    if (problems.length) throw new BadRequestException({ message: 'Bút toán chi phí chưa hợp lệ.', chiTiet: problems });
    const created = await scoped.$transaction(async (tx) => {
      // M15-3 (docs/51 mục M15.4, FIN-03): ngày ghi trong tháng đã khóa kỳ quản trị thì không ghi.
      await assertPeriodsOpen(tx, [input.ngay], 'ghi');
      const row = await tx.costEntry.create({ data: { projectId, entryDate: input.ngay, wbsNodeId: input.hangMucId ?? null, costCodeId: input.khoanMucId, amount: input.soTien, source: 'NHAP_TAY', reference: input.chungTu, description: input.moTa, createdById: me.userId } });
      // M15-1b (docs/51 mục M15.4): chi phí ghi tay vào hộp thư đi kế toán trong cùng giao dịch.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'CHI_PHI_GHI_TAY', row.id, me.userId);
      await writeAudit(tx, { entityType: 'CostEntry', entityId: row.id, action: 'GHI', projectId, userId: me.userId, after: row });
      return row;
    });
    return { id: created.id, ngay: created.entryDate, khoanMucId: created.costCodeId, hangMucId: created.wbsNodeId, soTien: created.amount, nguon: created.source, chungTu: created.reference, moTa: created.description };
  }

  /** Đảo một bút toán ghi tay: ghi thêm một bút toán số tiền âm đúng bằng bút toán gốc. Mỗi bút toán chỉ đảo một lần; bút toán đảo không đảo tiếp. */
  @Post('but-toan-chi-phi/:id/dao')
  async reverse(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const original = await costEntryOr404(scoped, id);
    requirePermission(me, 'CHI_PHI_GHI', original.projectId);
    const input = parseInput(ReverseInput, body);
    if (original.source !== 'NHAP_TAY') throw new ConflictException('Bút toán tự gom từ phân hệ khác không đảo tay được; hãy xử lý ở chứng từ gốc (phiếu kho, kỳ thanh toán, hóa đơn).');
    if (original.reversesId) throw new ConflictException('Đây là bút toán đảo nên không đảo tiếp được; hãy ghi lại bút toán đúng.');
    if (await scoped.costEntry.count({ where: { reversesId: id } })) throw new ConflictException('Bút toán này đã được đảo rồi.');
    const date = input.ngay ?? today();
    if (date > today()) throw new BadRequestException('Ngày đảo không được sau hôm nay.');
    if (date < original.entryDate) throw new BadRequestException('Ngày đảo không được trước ngày của bút toán gốc.');
    try {
      const created = await scoped.$transaction(async (tx) => {
        await assertPeriodsOpen(tx, [date], 'ghi bút toán đảo cho'); // M15-3: bút toán đảo phải có ngày trong kỳ đang mở
        const row = await tx.costEntry.create({
          data: { projectId: original.projectId, entryDate: date, wbsNodeId: original.wbsNodeId, costCodeId: original.costCodeId, amount: -original.amount, source: 'NHAP_TAY', reference: original.reference, description: `Đảo bút toán ngày ${iso(original.entryDate)}: ${input.lyDo}`, reversesId: id, createdById: me.userId },
        });
        // M15-1b: sổ chỉ thêm — bút toán đảo là chứng từ riêng (số âm) gửi sang kế toán.
        await syncAccountingDocument(tx as unknown as ScopedPrisma, 'CHI_PHI_GHI_TAY', row.id, me.userId);
        await writeAudit(tx, { entityType: 'CostEntry', entityId: row.id, action: 'DAO', projectId: original.projectId, userId: me.userId, before: original, after: row });
        return row;
      });
      return { id: created.id, ngay: created.entryDate, soTien: created.amount, daoButToanId: id, moTa: created.description };
    } catch (error) {
      // Hai người cùng đảo một bút toán: ràng buộc duy nhất ở cơ sở dữ liệu chặn người sau.
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Bút toán này đã được đảo rồi.');
      throw error;
    }
  }

  /** Nhập nhiều bút toán ghi tay từ tệp Excel theo mẫu. Mặc định chỉ đọc thử; `?ghi=1` để ghi khi không còn lỗi (có lỗi ở bất kỳ dòng nào thì không ghi dòng nào). */
  @Post('du-an/:projectId/chi-phi/so/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @UploadedFile() file: UploadedExcel | undefined, @Query('ghi') commit?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'CHI_PHI_GHI', projectId);
    const found = findEntryTable(await readUploadedWorkbook(file));
    if (!found) throw new BadRequestException('Không tìm thấy bảng sổ chi phí: cần các cột "Ngày", "Mã khoản mục", "Số tiền", "Chứng từ" (và "Mã hạng mục", "Mô tả" nếu có).');
    const codes = activeCodesByCode(await costCodes(this.prisma));
    const wbs = await wbsLookup(scoped, projectId);
    const problems: string[] = [];
    const writes: { entryDate: Date; wbsNodeId: string | null; costCodeId: string; amount: bigint; reference: string; description: string }[] = [];
    if (found.rows.length > MAX_COST_ROWS) problems.push(`Tệp có ${found.rows.length} dòng, vượt giới hạn ${MAX_COST_ROWS} dòng một lần nhập.`);
    for (const row of found.rows.slice(0, MAX_COST_ROWS)) {
      const at = `Dòng ${row.rowNumber}`;
      const date = cellDate(row.date);
      const code = codes.get(row.code.toLowerCase());
      const node = resolveWbsCode(wbs, row.wbs);
      const before = problems.length;
      if (date === null) problems.push(`${at}: chưa ghi ngày.`);
      else if (date === 'INVALID') problems.push(`${at}: ngày không hợp lệ (ghi dạng ngày/tháng/năm).`);
      else if (date > today()) problems.push(`${at}: ngày ghi không được sau hôm nay.`);
      if (!code) problems.push(`${at}: không có khoản mục đang dùng mang mã "${row.code}".`);
      if ('error' in node) problems.push(`${at}: ${node.error}.`);
      if (row.amount === null) problems.push(`${at}: số tiền "${row.amountText}" không hợp lệ (phải là số nguyên đồng).`);
      else if (row.amount <= 0n) problems.push(`${at}: số tiền phải lớn hơn 0.`);
      if (row.reference === '') problems.push(`${at}: chưa ghi chứng từ tham chiếu.`);
      if (problems.length > before || !(date instanceof Date) || !code || 'error' in node || row.amount === null) continue;
      writes.push({ entryDate: date, wbsNodeId: node.id, costCodeId: code.id, amount: row.amount, reference: row.reference.slice(0, 200), description: (row.description || `Nhập từ tệp ${uploadedName(file!)}`).slice(0, 500) });
    }
    if (!found.rows.length) problems.push('Bảng sổ chi phí không có dòng dữ liệu nào.');
    // M15-3: dòng có ngày trong tháng đã khóa kỳ quản trị là lỗi (báo ngay ở lần đọc thử).
    const locked = await lockedPeriodProblem(this.prisma, writes.map((w) => w.entryDate), 'ghi');
    if (locked) problems.push(locked.message);
    const write = commit === '1' && problems.length === 0;
    if (write) {
      await scoped.$transaction(async (tx) => {
        await assertPeriodsOpen(tx, writes.map((w) => w.entryDate), 'ghi'); // M15-3
        const rows = await tx.costEntry.createManyAndReturn({ data: writes.map((w) => ({ ...w, projectId, source: 'NHAP_TAY' as const, createdById: me.userId })), select: { id: true } });
        // M15-1b: mỗi bút toán nhập từ tệp là một chứng từ xuất sang kế toán.
        for (const r of rows) await syncAccountingDocument(tx as unknown as ScopedPrisma, 'CHI_PHI_GHI_TAY', r.id, me.userId);
        await writeAudit(tx, { entityType: 'CostEntry', entityId: projectId, action: 'NHAP_EXCEL', projectId, userId: me.userId, after: { tep: uploadedName(file!), soButToan: writes.length, tongSoTien: writes.reduce((s, w) => s + w.amount, 0n) } });
      });
    }
    return { trangTinh: found.sheetName, soDongDoc: found.rows.length, soButToanHopLe: writes.length, tongSoTien: writes.reduce((s, w) => s + w.amount, 0n), loi: problems, daGhi: write };
  }
}

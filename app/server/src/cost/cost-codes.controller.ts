// M12-5 (docs/48 mục 3.2, 5): khoản mục chi phí (cây dùng chung toàn công ty) và cấu hình `chiPhi`.
// - Khoản mục là cấu hình quản trị nội bộ của 368 — KHÔNG phải cấu trúc dự toán của nhà nước (đề xuất PL-51, CHUA-DOI-CHIEU).
// - Sửa: quyền CHI_PHI_CAU_HINH toàn công ty (quản trị). Xem: mọi người đã đăng nhập (chỉ có mã và tên, không có số tiền).
// - Bộ mặc định VL, NC, MTC, TP, CPC, TC, K nạp sẵn ở migration của việc này; quản trị thêm, sửa, ngừng dùng được.
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AUTO_COST_SOURCES, codeDescendants, codeOutline, COST_SETTING_KEY, CostConfigInput } from './cost-calc.js';
import { costCodeOr404, costCodes, costConfig, type CostCodeRow } from './cost-queries.js';

const zCodeText = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/, 'Mã khoản mục chỉ gồm chữ không dấu, số, dấu chấm, gạch (tối đa 30 ký tự).')
  .transform((v) => v.toUpperCase());
const zName = z.string().trim().min(1, 'Phải ghi tên khoản mục.').max(200);
const zOrder = z.number().int().min(0).max(1_000_000);
const CreateInput = z.object({ ma: zCodeText, ten: zName, chaId: zUuid.nullable().optional(), thuTu: zOrder.optional() });
const UpdateInput = z.object({ ten: zName.optional(), chaId: zUuid.nullable().optional(), thuTu: zOrder.optional(), dangDung: z.boolean().optional() });

function view(codes: readonly CostCodeRow[]) {
  return codeOutline(codes).map(({ node, level }) => ({ id: node.id, ma: node.code, ten: node.name, chaId: node.parentId, cap: level, thuTu: node.sortOrder, dangDung: node.active }));
}

@Controller()
export class CostCodesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('khoan-muc-chi-phi')
  async list() {
    return view(await costCodes(this.prisma));
  }

  @Post('khoan-muc-chi-phi')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CHI_PHI_CAU_HINH', null);
    const input = parseInput(CreateInput, body);
    const codes = await costCodes(this.prisma);
    if (codes.some((c) => c.code.toUpperCase() === input.ma)) throw new ConflictException(`Mã khoản mục "${input.ma}" đã có.`);
    if (input.chaId && !codes.some((c) => c.id === input.chaId)) throw new BadRequestException('Không tìm thấy khoản mục cha.');
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.costCode.create({ data: { code: input.ma, name: input.ten, parentId: input.chaId ?? null, sortOrder: input.thuTu ?? codes.filter((c) => c.parentId === (input.chaId ?? null)).length + 1 } });
      await writeAudit(tx, { entityType: 'CostCode', entityId: row.id, action: 'LAP', projectId: null, userId: me.userId, after: row });
    });
    return view(await costCodes(this.prisma));
  }

  /** Sửa tên, cha, thứ tự, ngừng dùng. Mã không đổi (đã đi vào dòng dự toán, bút toán và tệp Excel). */
  @Put('khoan-muc-chi-phi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CHI_PHI_CAU_HINH', null);
    const before = await costCodeOr404(this.prisma, id);
    const input = parseInput(UpdateInput, body);
    const codes = await costCodes(this.prisma);
    if (input.chaId) {
      if (!codes.some((c) => c.id === input.chaId)) throw new BadRequestException('Không tìm thấy khoản mục cha.');
      if (input.chaId === id || codeDescendants(codes, id).has(input.chaId)) throw new BadRequestException('Không chuyển khoản mục vào chính nó hoặc vào khoản mục con của nó.');
    }
    if (input.dangDung === false && before.active) await this.assertNotMapped(before.code, 'ngừng dùng');
    await this.prisma.$transaction(async (tx) => {
      const after = await tx.costCode.update({ where: { id }, data: { name: input.ten ?? before.name, parentId: input.chaId === undefined ? before.parentId : input.chaId, sortOrder: input.thuTu ?? before.sortOrder, active: input.dangDung ?? before.active } });
      await writeAudit(tx, { entityType: 'CostCode', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after });
    });
    return view(await costCodes(this.prisma));
  }

  /** Xóa khoản mục lập nhầm: chỉ khi chưa có khoản mục con, chưa dùng ở dòng dự toán hay bút toán nào, không nằm trong cấu hình. */
  @Delete('khoan-muc-chi-phi/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'CHI_PHI_CAU_HINH', null);
    const before = await costCodeOr404(this.prisma, id);
    if (await this.prisma.costCode.count({ where: { parentId: id } })) throw new ConflictException('Khoản mục còn khoản mục con nên chưa xóa được.');
    // Đếm trên MỌI dự án (client hệ thống): khoản mục là danh mục chung, không phụ thuộc người xóa thấy dự án nào.
    const [lines, entries] = await Promise.all([this.prisma.costBudgetLine.count({ where: { costCodeId: id } }), this.prisma.costEntry.count({ where: { costCodeId: id } })]);
    if (lines || entries) throw new ConflictException('Khoản mục đã dùng ở dự toán hoặc sổ chi phí nên không xóa được; hãy chuyển sang ngừng dùng.');
    await this.assertNotMapped(before.code, 'xóa');
    await this.prisma.$transaction(async (tx) => {
      await tx.costCode.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'CostCode', entityId: id, action: 'XOA', projectId: null, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Cấu hình chiPhi

  @Get('cau-hinh-chi-phi')
  async getConfig() {
    return costConfig(this.prisma);
  }

  /** Ánh xạ nguồn tự gom → khoản mục, ngưỡng cảnh báo: cấu hình của 368, quyền CHI_PHI_CAU_HINH toàn công ty (docs/48 mục 5). */
  @Put('cau-hinh-chi-phi')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CHI_PHI_CAU_HINH', null);
    const before = await costConfig(this.prisma);
    const parsed = parseInput(CostConfigInput, body);
    const active = new Map((await costCodes(this.prisma)).filter((c) => c.active).map((c) => [c.code.toUpperCase(), c.code]));
    const problems = AUTO_COST_SOURCES.filter((s) => !active.has(parsed.khoanMucTheoNguon[s].toUpperCase())).map((s) => `khoanMucTheoNguon.${s}: không có khoản mục đang dùng mang mã "${parsed.khoanMucTheoNguon[s]}".`);
    // M12-6: ánh xạ nhóm vật tư → khoản mục cũng phải trỏ tới khoản mục đang dùng.
    for (const [group, code] of Object.entries(parsed.khoanMucTheoNhomVatTu)) if (!active.has(code.toUpperCase())) problems.push(`khoanMucTheoNhomVatTu["${group}"]: không có khoản mục đang dùng mang mã "${code}".`);
    if (problems.length) throw new BadRequestException({ message: 'Cấu hình chi phí chưa hợp lệ.', chiTiet: problems });
    const value = {
      ...parsed,
      khoanMucTheoNguon: Object.fromEntries(AUTO_COST_SOURCES.map((s) => [s, active.get(parsed.khoanMucTheoNguon[s].toUpperCase())!])) as typeof parsed.khoanMucTheoNguon,
      khoanMucTheoNhomVatTu: Object.fromEntries(Object.entries(parsed.khoanMucTheoNhomVatTu).map(([g, c]) => [g, active.get(c.toUpperCase())!])),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: COST_SETTING_KEY }, create: { key: COST_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: COST_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  private async assertNotMapped(code: string, action: string): Promise<void> {
    const config = await costConfig(this.prisma);
    const used = [
      ...AUTO_COST_SOURCES.filter((s) => config.khoanMucTheoNguon[s].toUpperCase() === code.toUpperCase()),
      ...Object.entries(config.khoanMucTheoNhomVatTu).filter(([, c]) => c.toUpperCase() === code.toUpperCase()).map(([g]) => `nhóm vật tư "${g}"`),
    ];
    if (used.length) throw new ConflictException(`Khoản mục đang là khoản mục mặc định của nguồn ${used.join(', ')} trong cấu hình chi phí nên chưa ${action} được; hãy đổi cấu hình trước.`);
  }
}

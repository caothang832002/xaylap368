// SX-3 (docs/73): biên bản bàn giao dở dang giữa tổ đội, thầu phụ.
// - Mỗi bên là một tổ đội (Crew M13) hoặc một hợp đồng giao thầu của dự án. Bên giao khác bên nhận.
// - Dòng khối lượng: theo dòng BOQ (lineKey) hoặc nhập tay. Bên giao là hợp đồng giao thầu và dòng có lineKey thì khối lượng giao lấy từ
//   phiên bản hiệu lực của hợp đồng đó (dòng có lineKey hoặc parentLineKey trùng), người dùng không tự nhập. Còn lại = giao − đã làm;
//   vượt thì cảnh báo, không chặn (wip-handover-calc.ts).
// - Vật tư, thiết bị để lại: tên, đơn vị, số lượng, tình trạng. Ảnh: đính kèm tệp loại "WipHandover" qua /tep.
// - Luồng: NHAP → (trình, đủ số ảnh tối thiểu của cấu hình) → CHO_XAC_NHAN → bên giao và bên nhận xác nhận (hai người khác nhau, ghi tên người
//   đại diện của bên) → DA_XAC_NHAN, khóa. Trả lại (có lý do) → NHAP, xóa các xác nhận đã có. Hủy (có lý do) khi chưa xác nhận xong.
// - Biên bản đã xác nhận là căn cứ đối chiếu khối lượng khi quyết toán với thầu phụ; phần mềm KHÔNG tự sửa kỳ thanh toán hay hợp đồng.
// - Mẫu biên bản CHUA-DOI-CHIEU (cấu hình `banGiaoDoDang`). Không hiện đơn giá, tiền. Tài khoản ngoài không gọi được (cổng đóng mặc định).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { Prisma, WipHandover, WipHandoverItem, WipHandoverLine } from '../generated/prisma/client.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { currentVersionId } from './sub01.js';
import {
  DEFAULT_WIP_HANDOVER_CONFIG, WIP_HANDOVER_FORM_STATUS, WIP_HANDOVER_SETTING_KEY, WipHandoverConfigInput, confirmError, handoverNumberOf, lineRemaining, samePartyError,
  wipHandoverConfigOf, type PartyRef,
} from './wip-handover-calc.js';

export const WIP_HANDOVER_FILE = 'WipHandover';
// Ảnh chỉ thêm được khi biên bản chưa khóa (đã xác nhận hoặc đã hủy thì coi như không có đối tượng để đính kèm).
registerAttachable(WIP_HANDOVER_FILE, 'BAN_GIAO_DO_DANG_LAP', async (s, id) => {
  const r = await s.wipHandover.findUnique({ where: { id }, select: { projectId: true, status: true } });
  return r && (r.status === 'NHAP' || r.status === 'CHO_XAC_NHAN') ? r.projectId : null;
});

const zQty = (label: string) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const q = parseQuantity(String(v));
    if (q === null || q < 0n) {
      ctx.addIssue({ code: 'custom', message: `${label} phải là số không âm.` });
      return z.NEVER;
    }
    return q;
  });

const Party = z
  .object({ loai: z.enum(['TO_DOI', 'HOP_DONG_GIAO_THAU']), toDoiId: zUuid.nullable().optional(), hopDongId: zUuid.nullable().optional() })
  .strict();
const LineInput = z
  .object({
    dongBoqLineKey: zUuid.nullable().optional(),
    noiDung: z.string().trim().max(500).nullable().optional(),
    donVi: z.string().trim().max(50).nullable().optional(),
    khoiLuongGiao: zQty('Khối lượng giao').nullable().optional(),
    khoiLuongDaLam: zQty('Khối lượng đã làm'),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const ItemInput = z
  .object({
    loai: z.enum(['VAT_TU', 'THIET_BI']),
    ten: z.string().trim().min(1, 'Phải ghi tên vật tư, thiết bị.').max(300),
    donVi: z.string().trim().max(50).nullable().optional(),
    soLuong: zQty('Số lượng'),
    tinhTrang: z.string().trim().max(500).nullable().optional(),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const BodyInput = z
  .object({
    ngayBanGiao: zDate,
    benGiao: Party,
    benNhan: Party,
    viTri: z.string().trim().max(500).nullable().optional(),
    lyDo: z.string().trim().max(2000).nullable().optional(),
    ghiChu: z.string().trim().max(2000).nullable().optional(),
    dong: z.array(LineInput).max(500).default([]),
    vatTuThietBi: z.array(ItemInput).max(500).default([]),
  })
  .strict();
const ConfirmInput = z
  .object({ ben: z.enum(['GIAO', 'NHAN']), nguoiDaiDien: z.string().trim().min(1, 'Phải ghi tên người đại diện của bên.').max(200) })
  .strict();
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(2000) }).strict();

type Full = WipHandover & { lines: WipHandoverLine[]; items: WipHandoverItem[] };
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const q = (v: { toFixed(n: number): string } | null | undefined) => (v === null || v === undefined ? null : (parseQuantity(v.toFixed(4)) ?? 0n));
const qs = (v: bigint | null) => (v === null ? null : formatQuantity(v));

@Controller()
export class WipHandoverController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- cấu hình mẫu

  private async config() {
    return wipHandoverConfigOf((await this.prisma.appSetting.findUnique({ where: { key: WIP_HANDOVER_SETTING_KEY } }))?.value);
  }

  @Get('cau-hinh/ban-giao-do-dang')
  async getConfig() {
    return { ...(await this.config()), macDinh: DEFAULT_WIP_HANDOVER_CONFIG, trangThaiMau: WIP_HANDOVER_FORM_STATUS };
  }

  @Put('cau-hinh/ban-giao-do-dang')
  async saveConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'BAN_GIAO_DO_DANG_CAU_HINH', null);
    const value = parseInput(WipHandoverConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      const before = (await tx.appSetting.findUnique({ where: { key: WIP_HANDOVER_SETTING_KEY } }))?.value ?? null;
      await tx.appSetting.upsert({ where: { key: WIP_HANDOVER_SETTING_KEY }, create: { key: WIP_HANDOVER_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: WIP_HANDOVER_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return { ...value, macDinh: DEFAULT_WIP_HANDOVER_CONFIG, trangThaiMau: WIP_HANDOVER_FORM_STATUS };
  }

  // ---------------------------------------------------------------- danh sách, xem

  @Get('du-an/:id/ban-giao-do-dang')
  async list(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Query('hopDongId') contractId?: string) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'DU_AN_XEM', projectId);
    const scoped = this.prisma.forUser(me);
    const where: Prisma.WipHandoverWhereInput = { projectId };
    if (contractId && zUuid.safeParse(contractId).success) where.OR = [{ fromContractId: contractId }, { toContractId: contractId }];
    const rows = await scoped.wipHandover.findMany({ where, orderBy: { seq: 'desc' }, take: 500, include: { lines: true, items: true } });
    const names = await this.partyNames(scoped, rows);
    return rows.map((r) => ({
      id: r.id,
      so: r.number,
      ngayBanGiao: iso(r.handoverDate),
      trangThai: r.status,
      benGiao: names.get(partyOf(r, 'from')) ?? null,
      benNhan: names.get(partyOf(r, 'to')) ?? null,
      soDong: r.lines.length,
      soVatTuThietBi: r.items.length,
      coVuot: r.lines.some((l) => lineRemaining({ assigned: q(l.assignedQuantity), done: q(l.doneQuantity)! }).over),
    }));
  }

  @Get('ban-giao-do-dang/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.or404(scoped, id);
    requirePermission(me, 'DU_AN_XEM', row.projectId);
    return this.detail(scoped, me, row);
  }

  // ---------------------------------------------------------------- lập, sửa

  @Post('du-an/:id/ban-giao-do-dang')
  async create(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Body() body: unknown) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'BAN_GIAO_DO_DANG_LAP', projectId);
    const scoped = this.prisma.forUser(me);
    const input = parseInput(BodyInput, body);
    const data = await this.prepare(scoped, projectId, input);
    const created = await scoped.$transaction(async (tx) => {
      const seq = ((await tx.wipHandover.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const r = await tx.wipHandover.create({
        data: {
          projectId, seq, number: handoverNumberOf(seq), createdById: me.userId, ...data.header,
          lines: { create: data.lines }, items: { create: data.items },
        },
      });
      await writeAudit(tx, { entityType: 'WipHandover', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: { ...r, dong: data.lines.length, vatTuThietBi: data.items.length } });
      return r;
    });
    return this.detail(scoped, me, await this.or404(scoped, created.id));
  }

  @Put('ban-giao-do-dang/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.or404(scoped, id);
    requirePermission(me, 'BAN_GIAO_DO_DANG_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được biên bản còn nháp.');
    const input = parseInput(BodyInput, body);
    const data = await this.prepare(scoped, before.projectId, input);
    await scoped.$transaction(async (tx) => {
      await tx.wipHandoverLine.deleteMany({ where: { handoverId: id } });
      await tx.wipHandoverItem.deleteMany({ where: { handoverId: id } });
      const after = await tx.wipHandover.update({ where: { id }, data: { ...data.header, lines: { create: data.lines }, items: { create: data.items } } });
      await writeAudit(tx, { entityType: 'WipHandover', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: { ...after, dong: data.lines.length, vatTuThietBi: data.items.length } });
    });
    return this.detail(scoped, me, await this.or404(scoped, id));
  }

  // ---------------------------------------------------------------- luồng

  @Post('ban-giao-do-dang/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.or404(scoped, id);
    requirePermission(me, 'BAN_GIAO_DO_DANG_LAP', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ trình được biên bản còn nháp.');
    if (before.lines.length === 0) throw new BadRequestException('Biên bản phải có ít nhất một dòng khối lượng.');
    const cfg = await this.config();
    const photos = await scoped.attachment.count({ where: { entityType: WIP_HANDOVER_FILE, entityId: id } });
    if (photos < cfg.soAnhToiThieuKhiTrinh) throw new BadRequestException(`Phải đính kèm ít nhất ${cfg.soAnhToiThieuKhiTrinh} ảnh hiện trường trước khi trình (đang có ${photos}).`);
    await scoped.$transaction(async (tx) => {
      const after = await tx.wipHandover.update({ where: { id }, data: { status: 'CHO_XAC_NHAN', submittedById: me.userId, submittedAt: new Date(), returnReason: null } });
      await writeAudit(tx, { entityType: 'WipHandover', entityId: id, action: 'TRINH', projectId: before.projectId, userId: me.userId, before, after });
    });
    return this.detail(scoped, me, await this.or404(scoped, id));
  }

  /** Ghi nhận xác nhận của một bên. Hai bên phải do hai người khác nhau ghi nhận; đủ hai bên thì biên bản khóa (DA_XAC_NHAN). */
  @Post('ban-giao-do-dang/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.or404(scoped, id);
    requirePermission(me, 'BAN_GIAO_DO_DANG_XAC_NHAN', before.projectId);
    if (before.status !== 'CHO_XAC_NHAN') throw new ConflictException('Biên bản không ở trạng thái chờ xác nhận.');
    const input = parseInput(ConfirmInput, body);
    const err = confirmError(input.ben, before, me.userId);
    if (err) throw (err.startsWith('Một người') ? new ForbiddenException(err) : new ConflictException(err));
    const now = new Date();
    const patch: Prisma.WipHandoverUpdateInput =
      input.ben === 'GIAO'
        ? { fromConfirmedById: me.userId, fromConfirmedAt: now, fromRepresentative: input.nguoiDaiDien }
        : { toConfirmedById: me.userId, toConfirmedAt: now, toRepresentative: input.nguoiDaiDien };
    const bothDone = input.ben === 'GIAO' ? !!before.toConfirmedById : !!before.fromConfirmedById;
    if (bothDone) patch.status = 'DA_XAC_NHAN';
    await scoped.$transaction(async (tx) => {
      // Ghi có điều kiện để hai người bấm cùng lúc không đè nhau.
      const res = await tx.wipHandover.updateMany({
        where: { id, status: 'CHO_XAC_NHAN', ...(input.ben === 'GIAO' ? { fromConfirmedById: null } : { toConfirmedById: null }) },
        data: patch as Prisma.WipHandoverUpdateManyMutationInput,
      });
      if (res.count !== 1) throw new ConflictException('Biên bản vừa được người khác cập nhật, tải lại rồi thử lại.');
      const after = await tx.wipHandover.findUniqueOrThrow({ where: { id } });
      await writeAudit(tx, { entityType: 'WipHandover', entityId: id, action: input.ben === 'GIAO' ? 'XAC_NHAN_BEN_GIAO' : 'XAC_NHAN_BEN_NHAN', projectId: before.projectId, userId: me.userId, before, after });
    });
    return this.detail(scoped, me, await this.or404(scoped, id));
  }

  @Post('ban-giao-do-dang/:id/tra-lai')
  async giveBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.or404(scoped, id);
    requirePermission(me, 'BAN_GIAO_DO_DANG_XAC_NHAN', before.projectId);
    if (before.status !== 'CHO_XAC_NHAN') throw new ConflictException('Chỉ trả lại được biên bản đang chờ xác nhận.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const after = await tx.wipHandover.update({
        where: { id },
        data: { status: 'NHAP', returnReason: lyDo, fromConfirmedById: null, fromConfirmedAt: null, fromRepresentative: null, toConfirmedById: null, toConfirmedAt: null, toRepresentative: null },
      });
      await writeAudit(tx, { entityType: 'WipHandover', entityId: id, action: 'TRA_LAI', projectId: before.projectId, userId: me.userId, before, after });
    });
    return this.detail(scoped, me, await this.or404(scoped, id));
  }

  @Post('ban-giao-do-dang/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.or404(scoped, id);
    requirePermission(me, 'BAN_GIAO_DO_DANG_LAP', before.projectId);
    if (before.status === 'DA_XAC_NHAN') throw new ConflictException('Biên bản đã được hai bên xác nhận, không hủy được.');
    if (before.status === 'HUY') throw new ConflictException('Biên bản đã hủy.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const after = await tx.wipHandover.update({ where: { id }, data: { status: 'HUY', cancelReason: lyDo } });
      await writeAudit(tx, { entityType: 'WipHandover', entityId: id, action: 'HUY', projectId: before.projectId, userId: me.userId, before, after });
    });
    return this.detail(scoped, me, await this.or404(scoped, id));
  }

  // ---------------------------------------------------------------- nội bộ

  private async or404(scoped: ScopedPrisma, id: string): Promise<Full> {
    const row = zUuid.safeParse(id).success
      ? await scoped.wipHandover.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } }, items: { orderBy: { sortOrder: 'asc' } } } })
      : null;
    if (!row) throw new NotFoundException('Không tìm thấy biên bản bàn giao dở dang.');
    return row;
  }

  /** Kiểm hai bên, dựng dòng khối lượng (lấy khối lượng giao từ hợp đồng giao thầu của bên giao khi có lineKey). */
  private async prepare(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof BodyInput>) {
    const from = await this.party(scoped, projectId, input.benGiao, 'Bên giao');
    const to = await this.party(scoped, projectId, input.benNhan, 'Bên nhận');
    const same = samePartyError(from, to);
    if (same) throw new BadRequestException(same);

    // Dòng của hợp đồng giao thầu bên giao (phiên bản hiệu lực): lineKey hoặc dòng cha → khối lượng, nội dung, đơn vị.
    const fromLines = new Map<string, { quantity: bigint; description: string; unit: string | null }>();
    if (from.kind === 'HOP_DONG_GIAO_THAU') {
      const versionId = await currentVersionId(scoped, from.contractId!);
      if (versionId) {
        for (const l of await scoped.boqLine.findMany({ where: { versionId } })) {
          for (const key of new Set([l.lineKey, l.parentLineKey].filter((k): k is string => !!k))) {
            const prev = fromLines.get(key);
            fromLines.set(key, { quantity: (prev?.quantity ?? 0n) + (q(l.quantity) ?? 0n), description: prev?.description ?? l.description, unit: prev?.unit ?? l.unit });
          }
        }
      }
    }
    const keys = [...new Set(input.dong.map((d) => d.dongBoqLineKey).filter((k): k is string => !!k))];
    const projectLines = new Map<string, { description: string; unit: string | null }>();
    if (keys.length > 0) {
      for (const l of await scoped.boqLine.findMany({ where: { projectId, lineKey: { in: keys } }, orderBy: { createdAt: 'desc' } })) {
        if (!projectLines.has(l.lineKey)) projectLines.set(l.lineKey, { description: l.description, unit: l.unit });
      }
    }

    const lines = input.dong.map((d, i) => {
      const key = d.dongBoqLineKey ?? null;
      let assigned: bigint | null = d.khoiLuongGiao ?? null;
      let description = d.noiDung?.trim() || null;
      let unit = d.donVi?.trim() || null;
      if (key) {
        const fromLine = fromLines.get(key);
        const projLine = projectLines.get(key);
        if (!fromLine && !projLine) throw new BadRequestException(`Dòng ${i + 1}: không tìm thấy dòng BOQ trong dự án.`);
        if (from.kind === 'HOP_DONG_GIAO_THAU') {
          if (!fromLine) throw new BadRequestException(`Dòng ${i + 1}: dòng BOQ không có trong hợp đồng giao thầu của bên giao.`);
          if (d.khoiLuongGiao !== undefined && d.khoiLuongGiao !== null && d.khoiLuongGiao !== fromLine.quantity) {
            throw new BadRequestException(`Dòng ${i + 1}: khối lượng giao lấy theo hợp đồng giao thầu (${formatQuantity(fromLine.quantity)}), không nhập tay.`);
          }
          assigned = fromLine.quantity;
        }
        const src = fromLine ?? projLine!;
        description ??= src.description;
        unit ??= src.unit;
      }
      if (!description) throw new BadRequestException(`Dòng ${i + 1}: phải ghi nội dung công việc hoặc chọn dòng BOQ.`);
      const { remaining } = lineRemaining({ assigned, done: d.khoiLuongDaLam });
      return {
        projectId, sortOrder: i, boqLineKey: key, description, unit,
        assignedQuantity: qs(assigned), doneQuantity: formatQuantity(d.khoiLuongDaLam), remainingQuantity: qs(remaining), note: d.ghiChu?.trim() || null,
      };
    });
    const items = input.vatTuThietBi.map((it, i) => ({
      projectId, sortOrder: i, kind: it.loai, name: it.ten, unit: it.donVi?.trim() || null, quantity: formatQuantity(it.soLuong),
      condition: it.tinhTrang?.trim() || null, note: it.ghiChu?.trim() || null,
    }));
    return {
      header: {
        handoverDate: input.ngayBanGiao,
        fromKind: from.kind, fromCrewId: from.crewId, fromContractId: from.contractId,
        toKind: to.kind, toCrewId: to.crewId, toContractId: to.contractId,
        location: input.viTri?.trim() || null, reason: input.lyDo?.trim() || null, note: input.ghiChu?.trim() || null,
      },
      lines,
      items,
    };
  }

  private async party(scoped: ScopedPrisma, projectId: string, p: z.infer<typeof Party>, label: string): Promise<PartyRef> {
    if (p.loai === 'TO_DOI') {
      if (!p.toDoiId || p.hopDongId) throw new BadRequestException(`${label}: chọn đúng một tổ đội.`);
      const crew = await this.prisma.crew.findUnique({ where: { id: p.toDoiId }, select: { id: true } });
      if (!crew) throw new BadRequestException(`${label}: không tìm thấy tổ đội.`);
      return { kind: 'TO_DOI', crewId: crew.id, contractId: null };
    }
    if (!p.hopDongId || p.toDoiId) throw new BadRequestException(`${label}: chọn đúng một hợp đồng giao thầu.`);
    const c = await scoped.contract.findUnique({ where: { id: p.hopDongId }, select: { id: true, projectId: true, direction: true } });
    if (!c || c.projectId !== projectId || c.direction !== 'GIAO_THAU') throw new BadRequestException(`${label}: không tìm thấy hợp đồng giao thầu của dự án.`);
    return { kind: 'HOP_DONG_GIAO_THAU', crewId: null, contractId: c.id };
  }

  private async partyNames(scoped: ScopedPrisma, rows: WipHandover[]) {
    const crewIds = new Set<string>();
    const contractIds = new Set<string>();
    for (const r of rows) {
      for (const side of ['from', 'to'] as const) {
        const crew = side === 'from' ? r.fromCrewId : r.toCrewId;
        const contract = side === 'from' ? r.fromContractId : r.toContractId;
        if (crew) crewIds.add(crew);
        if (contract) contractIds.add(contract);
      }
    }
    const names = new Map<string, { loai: string; id: string; ten: string }>();
    for (const c of await this.prisma.crew.findMany({ where: { id: { in: [...crewIds] } }, select: { id: true, code: true, name: true } })) {
      names.set(`TO_DOI:${c.id}`, { loai: 'TO_DOI', id: c.id, ten: `${c.code} — ${c.name}` });
    }
    const contracts = await scoped.contract.findMany({ where: { id: { in: [...contractIds] } }, select: { id: true, number: true, partyBId: true } });
    const partners = new Map((await this.prisma.partner.findMany({ where: { id: { in: contracts.map((c) => c.partyBId) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    for (const c of contracts) names.set(`HOP_DONG_GIAO_THAU:${c.id}`, { loai: 'HOP_DONG_GIAO_THAU', id: c.id, ten: `${c.number} — ${partners.get(c.partyBId) ?? ''}`.trim() });
    return names;
  }

  private async detail(scoped: ScopedPrisma, me: UserContext, r: Full) {
    const names = await this.partyNames(scoped, [r]);
    const cfg = await this.config();
    const photos = await scoped.attachment.count({ where: { entityType: WIP_HANDOVER_FILE, entityId: r.id } });
    const lines = r.lines.map((l) => {
      const assigned = q(l.assignedQuantity);
      const { remaining, over } = lineRemaining({ assigned, done: q(l.doneQuantity)! });
      return {
        id: l.id, dongBoqLineKey: l.boqLineKey, noiDung: l.description, donVi: l.unit,
        khoiLuongGiao: qs(assigned), khoiLuongDaLam: formatQuantity(q(l.doneQuantity)!), khoiLuongConLai: qs(remaining), vuot: over, ghiChu: l.note,
      };
    });
    const editable = r.status === 'NHAP';
    const canConfirm = r.status === 'CHO_XAC_NHAN' && can(me, 'BAN_GIAO_DO_DANG_XAC_NHAN', r.projectId);
    return {
      id: r.id,
      so: r.number,
      tieuDe: cfg.tieuDe,
      cauCuoi: cfg.cauCuoi,
      trangThaiMau: WIP_HANDOVER_FORM_STATUS,
      duAnId: r.projectId,
      ngayBanGiao: iso(r.handoverDate),
      trangThai: r.status,
      benGiao: names.get(partyOf(r, 'from')) ?? null,
      benNhan: names.get(partyOf(r, 'to')) ?? null,
      viTri: r.location,
      lyDo: r.reason,
      ghiChu: r.note,
      dong: lines,
      vatTuThietBi: r.items.map((it) => ({ id: it.id, loai: it.kind, ten: it.name, donVi: it.unit, soLuong: formatQuantity(q(it.quantity)!), tinhTrang: it.condition, ghiChu: it.note })),
      soAnh: photos,
      soAnhToiThieuKhiTrinh: cfg.soAnhToiThieuKhiTrinh,
      canhBao: lines.filter((l) => l.vuot).map((l) => `Dòng "${l.noiDung}": đã làm ${l.khoiLuongDaLam} vượt khối lượng giao ${l.khoiLuongGiao}.`),
      xacNhanBenGiao: r.fromConfirmedById ? { nguoiGhiNhanId: r.fromConfirmedById, luc: r.fromConfirmedAt, nguoiDaiDien: r.fromRepresentative } : null,
      xacNhanBenNhan: r.toConfirmedById ? { nguoiGhiNhanId: r.toConfirmedById, luc: r.toConfirmedAt, nguoiDaiDien: r.toRepresentative } : null,
      lyDoTraLai: r.returnReason,
      lyDoHuy: r.cancelReason,
      nguoiLapId: r.createdById,
      khoa: r.status === 'DA_XAC_NHAN' || r.status === 'HUY',
      thaoTac: {
        sua: editable && can(me, 'BAN_GIAO_DO_DANG_LAP', r.projectId),
        trinh: editable && can(me, 'BAN_GIAO_DO_DANG_LAP', r.projectId),
        xacNhanBenGiao: canConfirm && !r.fromConfirmedById && r.toConfirmedById !== me.userId,
        xacNhanBenNhan: canConfirm && !r.toConfirmedById && r.fromConfirmedById !== me.userId,
        traLai: canConfirm,
        huy: (r.status === 'NHAP' || r.status === 'CHO_XAC_NHAN') && can(me, 'BAN_GIAO_DO_DANG_LAP', r.projectId),
      },
    };
  }
}

function partyOf(r: WipHandover, side: 'from' | 'to'): string {
  return side === 'from'
    ? `${r.fromKind}:${r.fromKind === 'TO_DOI' ? r.fromCrewId : r.fromContractId}`
    : `${r.toKind}:${r.toKind === 'TO_DOI' ? r.toCrewId : r.toContractId}`;
}

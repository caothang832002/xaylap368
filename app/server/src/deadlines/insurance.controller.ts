// M7-1 (docs/46 mục M7; PL-12, CHUA-DOI-CHIEU): bảo hiểm của dự án — loại, bên có nghĩa vụ mua, số hợp đồng, hiệu lực.
// - Loại bảo hiểm lấy từ danh mục cấu hình (cau-hinh/nhac-han-tong-hop); mỗi hợp đồng bảo hiểm ghi rõ bên có nghĩa vụ mua.
// - Bảng tổng hợp theo loại: loại bắt buộc mà dự án không có hợp đồng còn hiệu lực thì CẢNH BÁO, không chặn việc gì.
// - Hợp đồng bảo hiểm sắp hết hạn, đã hết hạn vào trung tâm nhắc hạn cho đến khi gia hạn (sửa ngày), kết thúc hoặc hủy.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { historyOf, projectOr404, ReasonInput, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { DEADLINES_SETTING_KEY, effectivePolicyStatus, INSURANCE_OBLIGORS, insuranceCoverage } from './deadlines-calc.js';
import { deadlinesConfig } from './deadlines-queries.js';

const PolicyInput = z.object({
  loai: zText(60, 'Phải chọn loại bảo hiểm.'),
  hopDongId: zUuid.nullable().optional(),
  benCoNghiaVu: z.enum(INSURANCE_OBLIGORS),
  tenBenMua: zText(300, 'Phải ghi tên bên mua bảo hiểm.'),
  doanhNghiepBaoHiem: zText(300, 'Phải ghi doanh nghiệp bảo hiểm.'),
  soHopDong: zText(100, 'Phải ghi số hợp đồng bảo hiểm.'),
  soTienBaoHiem: zMoney.refine((v) => v >= 0n, 'Số tiền bảo hiểm không được âm.').nullable().optional(),
  hieuLucTu: zDate,
  hieuLucDen: zDate,
  ghiChu: zOptionalText(2000),
});
const ConfigInput = z.object({
  loaiBaoHiem: z.array(z.object({ ma: zText(60), ten: zText(300), benCoNghiaVuMacDinh: z.enum(INSURANCE_OBLIGORS), batBuoc: z.boolean() })).min(1).max(50),
  nhacSuaChuaTruocNgay: z.number().int().min(0).max(60),
});

/** Tên bên có nghĩa vụ mua để ghi trong câu cảnh báo (trước đây câu hiện thẳng mã CHU_DAU_TU). */
const OBLIGOR_NAMES: Readonly<Record<string, string>> = { CHU_DAU_TU: 'chủ đầu tư', NHA_THAU: 'nhà thầu', NHA_THAU_PHU: 'nhà thầu phụ', TU_VAN: 'tư vấn', KHAC: 'bên khác' };

async function policyOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.insurancePolicy.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy hợp đồng bảo hiểm.');
  return row;
}
type PolicyRow = Awaited<ReturnType<typeof policyOr404>>;

function view(p: PolicyRow, at: Date) {
  return {
    id: p.id, projectId: p.projectId, hopDongId: p.contractId, loai: p.kindCode, tenLoai: p.kindName, benCoNghiaVu: p.obligor, tenBenMua: p.obligorName,
    doanhNghiepBaoHiem: p.insurerName, soHopDong: p.policyNumber, soTienBaoHiem: p.insuredAmount, hieuLucTu: p.startDate, hieuLucDen: p.endDate,
    trangThai: p.status, trangThaiThucTe: effectivePolicyStatus(p, at), soNgayConLai: daysBetween(at, p.endDate), lyDoDong: p.closeReason, ghiChu: p.note,
  };
}

@Controller()
export class InsuranceController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/bao-hiem')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.insurancePolicy.findMany({ where: { projectId }, orderBy: [{ endDate: 'asc' }, { createdAt: 'asc' }], take: 1000 });
    return rows.map((p) => view(p, at));
  }

  /** PL-12: theo từng loại trong danh mục — bên có nghĩa vụ mua, số hợp đồng còn hiệu lực, loại bắt buộc đang thiếu (cảnh báo). */
  @Get('du-an/:projectId/bao-hiem/tong-hop')
  async coverage(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const config = await deadlinesConfig(this.prisma);
    const rows = await scoped.insurancePolicy.findMany({ where: { projectId } });
    const theoLoai = insuranceCoverage(config.loaiBaoHiem, rows, at);
    return {
      ngay: at,
      trangThaiPhapLy: 'CHUA_DOI_CHIEU',
      ghiChu: 'Danh mục loại bảo hiểm và bên có nghĩa vụ mua là cấu hình tạm, chưa đối chiếu văn bản gốc (PL-12). Thiếu chỉ cảnh báo, không chặn.',
      theoLoai,
      canhBao: theoLoai.filter((k) => k.thieu).map((k) => `Chưa có hợp đồng "${k.ten}" còn hiệu lực (theo danh mục, bên có nghĩa vụ mua: ${OBLIGOR_NAMES[k.benCoNghiaVuMacDinh] ?? k.benCoNghiaVuMacDinh}).`),
    };
  }

  @Get('bao-hiem/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await policyOr404(scoped, id);
    return { ...view(row, today()), lichSu: await historyOf(scoped, this.prisma, 'InsurancePolicy', id) };
  }

  @Post('du-an/:projectId/bao-hiem')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'BAO_HIEM_SUA', projectId);
    const data = await this.dataOf(scoped, projectId, parseInput(PolicyInput, body));
    const row = await scoped.$transaction(async (tx) => {
      const created = await tx.insurancePolicy.create({ data: { projectId, ...data, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'InsurancePolicy', entityId: created.id, action: 'LAP', projectId, userId: me.userId, after: created });
      return created;
    });
    return view(row, today());
  }

  /** Sửa hoặc gia hạn (đổi ngày hết hiệu lực) khi hợp đồng bảo hiểm còn trên sổ; mọi lần sửa vào lịch sử. */
  @Put('bao-hiem/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await policyOr404(scoped, id);
    requirePermission(me, 'BAO_HIEM_SUA', before.projectId);
    if (before.status !== 'HIEU_LUC') throw new ConflictException('Hợp đồng bảo hiểm đã kết thúc hoặc đã hủy, không sửa được.');
    const data = await this.dataOf(scoped, before.projectId, parseInput(PolicyInput, body));
    const row = await scoped.$transaction(async (tx) => {
      const saved = await tx.insurancePolicy.update({ where: { id }, data });
      await writeAudit(tx, { entityType: 'InsurancePolicy', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: saved });
      return saved;
    });
    return view(row, today());
  }

  /** Kết thúc theo dõi (hết việc được bảo hiểm) — thôi nhắc hạn. */
  @Post('bao-hiem/:id/ket-thuc')
  async finish(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.close(me, id, 'DA_KET_THUC', 'KET_THUC', parseInput(ReasonInput, body).lyDo);
  }

  /** Hủy bản ghi lập nhầm; bản ghi vẫn giữ. */
  @Post('bao-hiem/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.close(me, id, 'HUY', 'HUY', parseInput(ReasonInput, body).lyDo);
  }

  // ---------------------------------------------------------------- Cấu hình (toàn công ty)

  @Get('cau-hinh/nhac-han-tong-hop')
  async getConfig() {
    return { ...(await deadlinesConfig(this.prisma)), trangThaiPhapLy: 'CHUA_DOI_CHIEU' };
  }

  @Put('cau-hinh/nhac-han-tong-hop')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được danh mục loại bảo hiểm và cấu hình nhắc hạn bảo hành.');
    const input = parseInput(ConfigInput, body);
    const codes = input.loaiBaoHiem.map((k) => k.ma);
    if (new Set(codes).size !== codes.length) throw new BadRequestException('Mã loại bảo hiểm bị trùng.');
    const before = await deadlinesConfig(this.prisma);
    await this.prisma.appSetting.upsert({ where: { key: DEADLINES_SETTING_KEY }, create: { key: DEADLINES_SETTING_KEY, value: input }, update: { value: input } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DEADLINES_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: input });
    return this.getConfig();
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async dataOf(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof PolicyInput>) {
    const kind = (await deadlinesConfig(this.prisma)).loaiBaoHiem.find((k) => k.ma === input.loai);
    if (!kind) throw new BadRequestException('Loại bảo hiểm không có trong danh mục.');
    if (input.hieuLucDen < input.hieuLucTu) throw new BadRequestException('Ngày hết hiệu lực phải từ ngày bắt đầu hiệu lực trở đi.');
    if (input.hopDongId && !(await scoped.contract.findFirst({ where: { id: input.hopDongId, projectId }, select: { id: true } }))) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    return {
      contractId: input.hopDongId ?? null, kindCode: kind.ma, kindName: kind.ten, obligor: input.benCoNghiaVu, obligorName: input.tenBenMua, insurerName: input.doanhNghiepBaoHiem,
      policyNumber: input.soHopDong, insuredAmount: input.soTienBaoHiem ?? null, startDate: input.hieuLucTu, endDate: input.hieuLucDen, note: input.ghiChu || null,
    };
  }

  private async close(me: UserContext, id: string, status: 'DA_KET_THUC' | 'HUY', action: string, reason: string) {
    const scoped = this.prisma.forUser(me);
    const before = await policyOr404(scoped, id);
    requirePermission(me, 'BAO_HIEM_SUA', before.projectId);
    if (before.status !== 'HIEU_LUC') throw new ConflictException('Hợp đồng bảo hiểm đã kết thúc hoặc đã hủy.');
    const row = await scoped.$transaction(async (tx) => {
      const saved = await tx.insurancePolicy.update({ where: { id }, data: { status, closeReason: reason } });
      await writeAudit(tx, { entityType: 'InsurancePolicy', entityId: id, action, projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: status, ghiChu: reason } });
      return saved;
    });
    return view(row, today());
  }
}

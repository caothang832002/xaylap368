// Tem QR máy thi công và lô vật tư. Mã là chuỗi ngẫu nhiên (cùng cách thẻ an toàn), không chứa biển số hay tên nhà cung cấp.
// Quét để xem lịch sử, bàn giao, hạn kiểm tra. Hết hạn chỉ cảnh báo, không tự cấm dùng (PL-11 chưa đối chiếu cho lô vật tư).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { Permission } from '../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { readGateScan } from '../labor/gate-codes.controller.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { newQrToken } from '../safety/safety-training-calc.js';
import { readLocationScan } from './location-tags.js';

const VIEW: readonly Permission[] = ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'DON_GIA_NOI_BO_XEM', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA', 'KHO_XEM'];

const HandoverInput = z.object({
  tenNguoiNhan: z.string().trim().min(1, 'Phải ghi người hoặc tổ nhận.').max(200),
  duAnId: zUuid.optional(),
  ghiChu: z.string().trim().max(1000).optional(),
});
const LotInput = z.object({
  vatTuId: zUuid,
  ma: z.string().trim().min(1).max(40),
  soLo: z.string().trim().max(60).optional(),
  khoiLuong: z.union([z.string(), z.number()]),
  donVi: z.string().trim().min(1).max(20),
  khoId: zUuid.optional(),
  ngayNhap: zDate.optional(),
  hanKiemTra: zDate.nullable().optional(),
  tenNhaCungCap: z.string().trim().max(200).optional(),
  ghiChu: z.string().trim().max(1000).optional(),
});
const InspectInput = z.object({
  hanKiemTra: zDate,
  ghiChu: z.string().trim().max(1000).optional(),
});

const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

@Controller()
export class AssetLabelsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('may/:id/qr')
  async issueMachine(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!canAnywhere(me, 'MAY_SUA')) throw new ForbiddenException('Cần quyền MAY_SUA để cấp tem QR máy.');
    const machine = await this.machineOr404(id);
    const token = newQrToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.machine.update({ where: { id }, data: { qrCode: token } });
      await tx.machineLabelEvent.create({ data: { machineId: id, kind: 'CAP_TEM', note: machine.qrCode ? 'Thu hồi mã cũ' : 'Cấp tem', createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Machine', entityId: id, action: machine.qrCode ? 'DOI_MA_QR' : 'CAP_MA_QR', projectId: null, userId: me.userId, after: { daThuHoiMaCu: Boolean(machine.qrCode) } });
    });
    return { mayId: id, maQr: token, duongDan: `nhan-qr/${token}`, daThuHoiMaCu: Boolean(machine.qrCode) };
  }

  @Get('may/:id/nhan')
  async machineLabel(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.assertView(me);
    const machine = await this.machineOr404(id);
    if (!machine.qrCode) throw new ConflictException('Máy chưa có tem QR. Bấm cấp tem trước khi in.');
    return { ...(await this.machineCard(me, machine)), inDuoc: true };
  }

  @Post('may/:id/ban-giao')
  async handoverMachine(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!canAnywhere(me, 'MAY_SUA') && !canAnywhere(me, 'DIEU_PHOI_SUA')) throw new ForbiddenException('Cần quyền MAY_SUA hoặc DIEU_PHOI_SUA để ghi bàn giao máy.');
    const machine = await this.machineOr404(id);
    const input = parseInput(HandoverInput, body);
    if (input.duAnId) {
      const project = await this.prisma.forUser(me).project.findUnique({ where: { id: input.duAnId }, select: { id: true } });
      if (!project) throw new BadRequestException('Không tìm thấy dự án nhận bàn giao trong phạm vi của bạn.');
    }
    const row = await this.prisma.machineLabelEvent.create({
      data: { machineId: machine.id, kind: 'BAN_GIAO', holderName: input.tenNguoiNhan, siteProjectId: input.duAnId ?? null, note: input.ghiChu || null, createdById: me.userId },
    });
    return { id: row.id, daGhi: true };
  }

  @Get('du-an/:projectId/lo-vat-tu')
  async lots(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    requirePermission(me, 'KHO_XEM', projectId);
    const rows = await scoped.materialLot.findMany({ where: { projectId }, orderBy: { receivedOn: 'desc' } });
    const materials = await this.prisma.material.findMany({ where: { id: { in: rows.map((r) => r.materialId) } }, select: { id: true, code: true, name: true } });
    const nameOf = new Map(materials.map((m) => [m.id, m]));
    return rows.map((r) => this.lotView(r, nameOf.get(r.materialId) ?? null));
  }

  @Post('du-an/:projectId/lo-vat-tu')
  async createLot(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    requirePermission(me, 'KHO_NHAP_XUAT', projectId);
    const input = parseInput(LotInput, body);
    const quantity = parseQuantity(String(input.khoiLuong));
    if (quantity === null || quantity <= 0n) throw new BadRequestException('Khối lượng lô phải lớn hơn 0.');
    const material = await this.prisma.material.findUnique({ where: { id: input.vatTuId } });
    if (!material) throw new BadRequestException('Không tìm thấy vật tư.');
    if (input.khoId) {
      const warehouse = await scoped.warehouse.findFirst({ where: { id: input.khoId, OR: [{ projectId }, { projectId: null }] } });
      if (!warehouse) throw new BadRequestException('Không tìm thấy kho.');
    }
    const token = newQrToken();
    const row = await scoped.$transaction(async (tx) => {
      const created = await tx.materialLot.create({
        data: {
          projectId, materialId: material.id, code: input.ma, qrCode: token, lotNumber: input.soLo || null, quantity: formatQuantity(quantity), unit: input.donVi,
          warehouseId: input.khoId ?? null, receivedOn: input.ngayNhap ?? today(), inspectionExpiry: input.hanKiemTra ?? null, supplierName: input.tenNhaCungCap || null, note: input.ghiChu || null, createdById: me.userId,
        },
      });
      await tx.materialLotEvent.create({ data: { projectId, lotId: created.id, kind: 'NHAP', note: input.ghiChu || 'Nhập lô', inspectionExpiry: input.hanKiemTra ?? null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'MaterialLot', entityId: created.id, action: 'LAP', projectId, userId: me.userId, after: { ma: created.code } });
      return created;
    });
    return { ...this.lotView(row, material), maQr: token, duongDan: `nhan-qr/${token}` };
  }

  @Post('lo-vat-tu/:id/ban-giao')
  async handoverLot(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const lot = await this.lotOr404(me, id);
    requirePermission(me, 'KHO_NHAP_XUAT', lot.projectId);
    const input = parseInput(HandoverInput, body);
    await this.prisma.forUser(me).$transaction(async (tx) => {
      await tx.materialLot.update({ where: { id: lot.id }, data: { status: 'DA_BAN_GIAO' } });
      await tx.materialLotEvent.create({ data: { projectId: lot.projectId, lotId: lot.id, kind: 'BAN_GIAO', holderName: input.tenNguoiNhan, note: input.ghiChu || null, createdById: me.userId } });
    });
    return { daGhi: true };
  }

  @Post('lo-vat-tu/:id/kiem-tra')
  async inspectLot(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const lot = await this.lotOr404(me, id);
    requirePermission(me, 'KHO_NHAP_XUAT', lot.projectId);
    const input = parseInput(InspectInput, body);
    await this.prisma.forUser(me).$transaction(async (tx) => {
      await tx.materialLot.update({ where: { id: lot.id }, data: { inspectionExpiry: input.hanKiemTra } });
      await tx.materialLotEvent.create({ data: { projectId: lot.projectId, lotId: lot.id, kind: 'KIEM_TRA', inspectionExpiry: input.hanKiemTra, note: input.ghiChu || null, createdById: me.userId } });
    });
    return { daGhi: true, hanKiemTra: iso(input.hanKiemTra), hetHan: input.hanKiemTra < today() };
  }

  @Get('lo-vat-tu/:id/nhan')
  async lotLabel(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const lot = await this.lotOr404(me, id);
    requirePermission(me, 'KHO_XEM', lot.projectId);
    const material = await this.prisma.material.findUnique({ where: { id: lot.materialId }, select: { code: true, name: true } });
    const events = await this.prisma.forUser(me).materialLotEvent.findMany({ where: { lotId: lot.id }, orderBy: { createdAt: 'desc' } });
    return { ...this.lotView(lot, material), maQr: lot.qrCode, duongDan: `nhan-qr/${lot.qrCode}`, inDuoc: true, lichSu: events.map((e) => ({ loai: e.kind, ghiChu: e.note, nguoiNhan: e.holderName, hanKiemTra: iso(e.inspectionExpiry), luc: e.createdAt })) };
  }

  /** Quét tem: vị trí, rồi máy, rồi lô. Mã không có thì 404, không đoán. Tem vị trí kiểm trước quyền xem máy/lô. */
  @Get('nhan-qr/:token')
  async scan(@CurrentUser() me: UserContext, @Param('token') token: string) {
    // Nest đã giải mã tham số đường dẫn một lần. Giải thêm lần nữa làm mã có dấu % thành lỗi 500.
    const code = token.replace(/^nhan-qr\//, '').trim();
    if (!code || code.length > 80) throw new NotFoundException('Không thấy tem này.');
    // CC-QR-1 (docs/76 mục 1): mã cổng chấm công kiểm trước — người không được chấm ở dự án đó nhận 404 như tem ngoài phạm vi.
    const gate = await readGateScan(this.prisma, me, code);
    if (gate === 'hidden') throw new NotFoundException('Không thấy tem này trong phạm vi của bạn.');
    if (gate) return gate;
    const location = await readLocationScan(this.prisma, me, code);
    if (location === 'hidden') throw new NotFoundException('Không thấy tem này trong phạm vi của bạn.');
    if (location) return location;
    this.assertView(me);
    const machine = await this.prisma.machine.findFirst({ where: { qrCode: code } });
    if (machine) return { loai: 'MAY', ...(await this.machineCard(me, machine)) };
    const lot = await this.prisma.forUser(me).materialLot.findFirst({ where: { qrCode: code } });
    if (!lot) throw new NotFoundException('Không thấy tem này trong phạm vi của bạn.');
    requirePermission(me, 'KHO_XEM', lot.projectId);
    const material = await this.prisma.material.findUnique({ where: { id: lot.materialId }, select: { code: true, name: true } });
    const events = await this.prisma.forUser(me).materialLotEvent.findMany({ where: { lotId: lot.id }, orderBy: { createdAt: 'desc' } });
    return {
      loai: 'LO_VAT_TU', ...this.lotView(lot, material), maQr: lot.qrCode,
      lichSu: events.map((e) => ({ loai: e.kind, ghiChu: e.note, nguoiNhan: e.holderName, hanKiemTra: iso(e.inspectionExpiry), luc: e.createdAt })),
    };
  }

  private assertView(me: UserContext) {
    if (!VIEW.some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem tem máy hoặc lô vật tư.');
  }

  private async machineOr404(id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.machine.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy máy.');
    return row;
  }

  private async lotOr404(me: UserContext, id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.forUser(me).materialLot.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy lô vật tư.');
    return row;
  }

  private async machineCard(me: UserContext, machine: { id: string; code: string; name: string; machineType: string; plateNumber: string | null; qrCode: string | null; requiresInspection: boolean }) {
    const scoped = this.prisma.forUser(me);
    const [events, inspections, rentals] = await Promise.all([
      this.prisma.machineLabelEvent.findMany({ where: { machineId: machine.id }, orderBy: { createdAt: 'desc' }, take: 30 }),
      scoped.equipmentInspection.findMany({ where: { machineId: machine.id }, orderBy: { expiryDate: 'desc' }, take: 10 }),
      scoped.machineRental.findMany({ where: { machineId: machine.id }, orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
    const latest = inspections[0] ?? null;
    const hetHan = Boolean(latest && latest.expiryDate < today());
    return {
      mayId: machine.id, ma: machine.code, ten: machine.name, loaiMay: machine.machineType, bienSo: machine.plateNumber, maQr: machine.qrCode, duongDan: machine.qrCode ? `nhan-qr/${machine.qrCode}` : null,
      hanKiemDinh: iso(latest?.expiryDate), hetHanKiemDinh: hetHan, canhBao: hetHan ? 'Kiểm định đã quá hạn. Đây là cảnh báo, phần mềm không tự cấm dùng.' : null,
      lichSu: [
        ...events.map((e) => ({ loai: e.kind, ghiChu: e.note, nguoiNhan: e.holderName, duAnId: e.siteProjectId, luc: e.createdAt })),
        ...inspections.map((i) => ({ loai: 'KIEM_DINH', ghiChu: `${i.inspectionType} — ${i.result}`, nguoiNhan: i.inspectorName, duAnId: i.projectId, luc: i.inspectedDate, han: iso(i.expiryDate) })),
        ...rentals.map((r) => ({ loai: 'THUE', ghiChu: r.contractRef || 'Hợp đồng thuê', nguoiNhan: null, duAnId: r.projectId, luc: r.createdAt })),
      ],
    };
  }

  private lotView(row: { id: string; projectId: string; code: string; lotNumber: string | null; quantity: { toFixed(n: number): string }; unit: string; receivedOn: Date; inspectionExpiry: Date | null; supplierName: string | null; status: string; qrCode: string }, material: { code: string; name: string } | null) {
    const hetHan = Boolean(row.inspectionExpiry && row.inspectionExpiry < today());
    return {
      id: row.id, duAnId: row.projectId, ma: row.code, soLo: row.lotNumber, maVatTu: material?.code ?? null, tenVatTu: material?.name ?? null,
      khoiLuong: row.quantity.toFixed(4), donVi: row.unit, ngayNhap: iso(row.receivedOn), hanKiemTra: iso(row.inspectionExpiry), hetHan, trangThai: row.status,
      tenNhaCungCap: row.supplierName, duongDan: `nhan-qr/${row.qrCode}`,
      canhBao: hetHan ? 'Hạn kiểm tra lô đã qua. Đây là cảnh báo, không tự chặn xuất kho.' : null,
    };
  }
}

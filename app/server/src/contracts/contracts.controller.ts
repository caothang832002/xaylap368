// CON-01: sổ hợp đồng (nhận thầu, giao thầu), loại giá theo phần, điều khoản.
// Mọi truy vấn qua lớp lọc phạm vi dùng chung (IAM-01); mọi thay đổi có lưu vết (mục 4.10).
import { ExternalAllowed, externalGateOpen } from '../access/external-access.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { actionLabel } from '../audit/dossier-trail.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { ensureDefaultMilestone } from '../changes/milestone-queries.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { ContractDirection, PriceType, RoundingMode } from '../generated/prisma/enums.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';

const PartInput = z.object({
  ma: z.string().min(1).max(30),
  ten: z.string().min(1),
  loaiGia: z.enum(Object.values(PriceType) as [PriceType, ...PriceType[]]),
  thuTu: z.number().int().optional(),
});

const RoundingInput = z.object({
  cach: z.enum(Object.values(RoundingMode) as [RoundingMode, ...RoundingMode[]]),
  donVi: zMoney.refine((v) => v > 0n, 'Đơn vị làm tròn phải lớn hơn 0.'),
});

const CreateInput = z.object({
  chieu: z.enum(Object.values(ContractDirection) as [ContractDirection, ...ContractDirection[]]),
  so: z.string().min(1).max(100),
  tieuDe: z.string().optional(),
  goiThauId: zUuid.nullable().optional(),
  ngayKy: zDate,
  ngayHieuLuc: zDate.nullable().optional(),
  benGiaoId: zUuid,
  benNhanId: zUuid,
  giaTri: zMoney.refine((v) => v >= 0n, 'Giá trị hợp đồng không được âm.'),
  thueGtgtPhanVan: zRateBp.nullable().optional(),
  thoiHanNgay: z.number().int().positive().nullable().optional(),
  dieuKhoanThanhToan: z.string().nullable().optional(),
  hopDongChaId: zUuid.nullable().optional(),
  lamTron: RoundingInput.optional(),
  phan: z.array(PartInput).min(1, 'Hợp đồng cần ít nhất một phần (mỗi phần một loại giá).'),
});

const UpdateInput = z.object({
  tieuDe: z.string().nullable().optional(),
  thueGtgtPhanVan: zRateBp.nullable().optional(),
  thoiHanNgay: z.number().int().positive().nullable().optional(),
  dieuKhoanThanhToan: z.string().nullable().optional(),
  lamTron: RoundingInput.optional(),
});

// M28-2d (docs/61 mục 4.4; PL-73 CHUA-DOI-CHIEU): ngày kết thúc/thanh lý hợp đồng — mốc thời hạn lưu nhóm KET_THUC_HOP_DONG. null = bỏ ngày.
const EndInput = z.object({
  ngayKetThuc: zDate.nullable(),
  lyDo: z.string().trim().max(1000).optional(),
});

export async function getContractOr404(scoped: ScopedPrisma, id: string) {
  const contract = zUuid.safeParse(id).success ? await scoped.contract.findUnique({ where: { id } }) : null;
  if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng.');
  return contract;
}

/**
 * M8-6 (docs/46 mục M8): tư vấn giám sát chỉ xem hợp đồng nhận thầu và BOQ khi dự án bật cờ `tuVanGiamSatXemHopDong`
 * (mặc định tắt). Thầu phụ, chủ đầu tư mở sẵn từ M8-2, M8-4. Tài khoản trong công ty không qua cửa này.
 */
export function assertContractGate(me: UserContext, projectId: string): void {
  if (!externalGateOpen(me, projectId, { THAU_PHU: null, CHU_DAU_TU: null, TU_VAN_GIAM_SAT: 'tuVanGiamSatXemHopDong' })) {
    throw new ForbiddenException('Dự án chưa mở phần hợp đồng cho tài khoản của bạn.');
  }
}

@Controller()
export class ContractsController {
  constructor(private readonly prisma: PrismaService) {}

  // M8-2: thầu phụ chỉ thấy hợp đồng giao thầu của chính mình (lọc dòng ở lớp lọc phạm vi, src/access/external-access.ts).
  // M8-4: chủ đầu tư thấy hợp đồng nhận thầu (hợp đồng của chính họ với 368), không thấy hợp đồng giao thầu.
  @ExternalAllowed('THAU_PHU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/hop-dong')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success
      ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } })
      : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    assertContractGate(me, projectId);
    return scoped.contract.findMany({
      where: { projectId },
      include: { partyA: { select: { id: true, name: true } }, partyB: { select: { id: true, name: true } } },
      orderBy: [{ direction: 'asc' }, { signedDate: 'asc' }],
    });
  }

  @ExternalAllowed('THAU_PHU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT')
  @Get('hop-dong/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    assertContractGate(me, (await getContractOr404(scoped, id)).projectId);
    const contract = await scoped.contract.findUnique({
      where: { id },
      include: {
        partyA: true,
        partyB: true,
        bidPackage: true,
        parentContract: { select: { id: true, number: true, direction: true } },
        subcontracts: { select: { id: true, number: true, partyBId: true } },
        parts: { orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] },
        versions: { orderBy: { seq: 'asc' } },
      },
    });
    // M8-2: tài khoản ngoài không nhận thông tin về hợp đồng cha (hợp đồng nhận thầu), gói thầu, hợp đồng con.
    // M8-4: và chỉ thấy các phiên bản đã hiệu lực (không thấy phụ lục đang soạn, chờ ký).
    if (contract && me.external) {
      return { ...contract, parentContract: null, parentContractId: null, bidPackage: null, bidPackageId: null, subcontracts: [], versions: contract.versions.filter((v) => v.status === 'HIEU_LUC') };
    }
    return contract;
  }

  @Post('du-an/:projectId/hop-dong')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success
      ? await scoped.project.findUnique({ where: { id: projectId } })
      : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'HOP_DONG_SUA', projectId);
    const input = parseInput(CreateInput, body);

    if (input.ngayHieuLuc === undefined) input.ngayHieuLuc = null;
    if (new Set(input.phan.map((p) => p.ma)).size !== input.phan.length) {
      throw new BadRequestException('Mã các phần hợp đồng không được trùng nhau.');
    }
    if (input.benGiaoId === input.benNhanId) throw new BadRequestException('Bên giao và bên nhận phải khác nhau.');
    const partners = await this.prisma.partner.count({
      where: { id: { in: [input.benGiaoId, input.benNhanId] }, mergedIntoId: null },
    });
    if (partners !== 2) throw new BadRequestException('Bên giao hoặc bên nhận không có trong danh mục đối tác.');
    if (input.goiThauId) {
      const pkg = await scoped.bidPackage.findUnique({ where: { id: input.goiThauId } });
      if (!pkg || pkg.projectId !== projectId) throw new BadRequestException('Gói thầu không thuộc dự án này.');
    }
    if (input.chieu === 'GIAO_THAU') {
      if (!input.hopDongChaId) throw new BadRequestException('Hợp đồng giao thầu phải gắn hợp đồng nhận thầu (hợp đồng cha).');
      const parent = await scoped.contract.findUnique({ where: { id: input.hopDongChaId } });
      if (!parent || parent.projectId !== projectId || parent.direction !== 'NHAN_THAU') {
        throw new BadRequestException('Hợp đồng cha phải là hợp đồng nhận thầu của cùng dự án.');
      }
    } else if (input.hopDongChaId) {
      throw new BadRequestException('Hợp đồng nhận thầu không có hợp đồng cha.');
    }
    const duplicate = await scoped.contract.findFirst({ where: { projectId, number: input.so }, select: { id: true } });
    if (duplicate) throw new ConflictException(`Số hợp đồng "${input.so}" đã có trong dự án.`);

    return scoped.$transaction(async (tx) => {
      const contract = await tx.contract.create({
        data: {
          projectId,
          bidPackageId: input.goiThauId ?? null,
          direction: input.chieu,
          number: input.so,
          title: input.tieuDe,
          signedDate: input.ngayKy,
          effectiveDate: input.ngayHieuLuc,
          partyAId: input.benGiaoId,
          partyBId: input.benNhanId,
          value: input.giaTri,
          vatRateBp: input.thueGtgtPhanVan ?? null,
          durationDays: input.thoiHanNgay ?? null,
          paymentTerms: input.dieuKhoanThanhToan ?? null,
          parentContractId: input.hopDongChaId ?? null,
          roundingMode: input.lamTron?.cach ?? 'HALF_UP',
          roundingUnit: input.lamTron?.donVi ?? 1n,
          createdById: me.userId,
          parts: {
            create: input.phan.map((p, i) => ({
              projectId,
              code: p.ma,
              name: p.ten,
              priceType: p.loaiGia,
              sortOrder: p.thuTu ?? i,
            })),
          },
        },
        include: { parts: true },
      });
      // M11-3 (docs/47 mục 3): hợp đồng có thời hạn thực hiện thì tạo sẵn mốc hoàn thành = ngày hiệu lực + số ngày (sửa được).
      await ensureDefaultMilestone(tx, contract, me.userId);
      // Phiên bản gốc ở trạng thái NHAP để nhập BOQ; đưa vào hiệu lực theo luồng phiên bản (việc 5).
      const original = await tx.contractVersion.create({
        data: {
          projectId,
          contractId: contract.id,
          seq: 0,
          kind: 'GOC',
          number: input.so,
          status: 'NHAP',
          signedDate: input.ngayKy,
          effectiveDate: input.ngayHieuLuc ?? input.ngayKy,
          value: input.giaTri,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'Contract',
        entityId: contract.id,
        action: 'TAO',
        projectId,
        userId: me.userId,
        after: contract,
      });
      return { ...contract, versions: [original] };
    });
  }

  @Patch('hop-dong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', before.projectId);
    const input = parseInput(UpdateInput, body);
    return scoped.$transaction(async (tx) => {
      const after = await tx.contract.update({
        where: { id },
        data: {
          title: input.tieuDe,
          vatRateBp: input.thueGtgtPhanVan,
          durationDays: input.thoiHanNgay,
          paymentTerms: input.dieuKhoanThanhToan,
          roundingMode: input.lamTron?.cach,
          roundingUnit: input.lamTron?.donVi,
        },
      });
      await writeAudit(tx, { entityType: 'Contract', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  /**
   * Ghi hoặc xóa ngày kết thúc/thanh lý hợp đồng (M28-2d, docs/61 mục 4.4; PL-73 CHUA-DOI-CHIEU). Cần HOP_DONG_SUA; ghi vết.
   * Sau đó tính lại hạn lưu các tài liệu kho hồ sơ đã ban hành gắn với hợp đồng có nhóm mốc KET_THUC_HOP_DONG (không xóa tài liệu nào).
   */
  @Post('hop-dong/:id/ket-thuc')
  async setEnd(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const input = parseInput(EndInput, body);
    if (input.ngayKetThuc && input.ngayKetThuc < contract.signedDate) throw new BadRequestException('Ngày kết thúc không được trước ngày ký hợp đồng.');
    // Nạp muộn: doc-store/lifecycle kéo theo AttachmentsController; nạp sớm ở đây tạo vòng nạp mô-đun làm Nest không giải được phụ thuộc.
    const { syncContractEnd } = await import('../doc-store/lifecycle.js');
    const sync = await this.prisma.$transaction((tx) => syncContractEnd(tx, contract.id, input.ngayKetThuc, me.userId, input.lyDo ?? null));
    return { hopDongId: contract.id, ngayKetThuc: sync.endedAt, daDoi: sync.changed, soTaiLieuTinhLai: sync.recomputed };
  }

  @Post('hop-dong/:id/phan')
  async addPart(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'HOP_DONG_SUA', contract.projectId);
    const input = parseInput(PartInput, body);
    const clash = await scoped.contractPart.findFirst({ where: { contractId: id, code: input.ma } });
    if (clash) throw new ConflictException(`Mã phần "${input.ma}" đã có trong hợp đồng.`);
    return scoped.contractPart.create({
      data: { projectId: contract.projectId, contractId: id, code: input.ma, name: input.ten, priceType: input.loaiGia, sortOrder: input.thuTu ?? 0 },
    });
  }

  /** Lịch sử thay đổi của hợp đồng và các phiên bản (mục 4.10). */
  @Get('hop-dong/:id/lich-su')
  async history(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const versionIds = (await scoped.contractVersion.findMany({ where: { contractId: id }, select: { id: true } })).map((v) => v.id);
    const rows = await scoped.auditLog.findMany({
      where: { projectId: contract.projectId, entityId: { in: [id, ...versionIds] } },
      orderBy: { at: 'desc' },
    });
    // Chữ cho người đọc (trước 23/12 thẻ Lịch sử hiện thẳng mã "Contract — XAC_NHAN_QUY_DINH_AP_DUNG").
    const entries = rows.map((e) => ({ ...e, nhanDoiTuong: e.entityType === 'ContractVersion' ? 'Phiên bản hợp đồng' : 'Hợp đồng', nhanHanhDong: actionLabel(e.action) }));
    // Giá trị trước/sau có thể chứa số tiền suy ra từ đơn giá giao thầu: người không được xem thì chỉ thấy
    // ai làm gì, lúc nào (mục 5).
    if (canSeeContractPriceTotals(outputContextFor(me), contract)) return entries;
    return entries.map((e) => ({ ...e, before: null, after: null, daCheChiTiet: true }));
  }
}

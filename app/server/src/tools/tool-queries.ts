// M31-10 (docs/64 mục 3.7, 4.7, 5): truy vấn, khóa dòng, đánh số chứng từ, cập nhật tồn lô,
// lọc phạm vi đội trưởng và định dạng dữ liệu trả về. M31-11: trường giá trị chỉ trả cho người có CONG_CU_XEM_GIA (còn lại null),
// trạng thái hiệu chuẩn của từng cái.
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../access/permissions.js';
import { can, projectsWith, type UserContext } from '../access/user-context.js';
import { requirePermission } from '../common/guards.js';
import { zUuid } from '../common/validation.js';
import type {
  ToolCondition,
  ToolIncidentReport,
  ToolIssueSlip,
  ToolIssueSlipKind,
  ToolIssueSlipLine,
  ToolItem,
  ToolLocationKind,
  ToolLotBalance,
  ToolMovement,
  ToolMovementKind,
  ToolTransfer,
  ToolTransferLine,
  ToolType,
} from '../generated/prisma/client.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import {
  CALIBRATION_STATE_LABELS,
  calibrationState,
  latestCalibration,
  lotValue,
  notFitForMeasurement,
  vnToday,
  type CalibrationState,
} from './tool-value-calc.js';
import {
  formatToolQuantity,
  isIssueSlipOverdueForSign,
  locationColumns,
  locationKey,
  validateSingleLocation,
  type ToolLocationRef,
} from './tool-calc.js';

export type AnyTx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
export type ScopedTx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002' || (error instanceof Error && /Unique constraint/i.test(error.message));
}

/** Khóa theo khóa chuỗi trong giao dịch PostgreSQL (tự giải phóng khi commit/rollback) để sinh mã không trùng. */
export async function advisoryLock(tx: { $executeRaw: PrismaService['$executeRaw'] }, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

/** Sinh `count` mã cái công cụ liên tiếp theo tiền tố (ví dụ CC-000001). */
export async function nextToolItemCodes(
  tx: Pick<AnyTx, '$executeRaw' | '$queryRaw'>,
  prefix: string,
  count: number,
): Promise<string[]> {
  await advisoryLock(tx, `ToolItem:${prefix}`);
  const pattern = `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-([0-9]+)$`;
  const rows = await tx.$queryRaw<{ max_num: number | null }[]>`
    SELECT MAX(CAST(substring("code" FROM ${pattern}) AS INTEGER)) AS max_num
    FROM "ToolItem"
    WHERE "code" ~ ${pattern}
  `;
  let seq = Number(rows[0]?.max_num ?? 0);
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    seq += 1;
    codes.push(`${prefix}-${String(seq).padStart(6, '0')}`);
  }
  return codes;
}

export async function nextIssueSlipSeq(
  tx: Pick<AnyTx, '$executeRaw' | 'toolIssueSlip'>,
  scopeKey: string,
  kind: ToolIssueSlipKind,
  prefix: string,
): Promise<{ seq: number; number: string }> {
  await advisoryLock(tx, `ToolIssueSlip:${scopeKey}:${kind}`);
  const last = await tx.toolIssueSlip.aggregate({ where: { scopeKey, kind }, _max: { seq: true } });
  const seq = (last._max.seq ?? 0) + 1;
  return { seq, number: `${prefix}-${String(seq).padStart(4, '0')}` };
}

export async function nextTransferSeq(
  tx: Pick<AnyTx, '$executeRaw' | 'toolTransfer'>,
  prefix: string,
): Promise<{ seq: number; number: string }> {
  await advisoryLock(tx, 'ToolTransfer');
  const last = await tx.toolTransfer.aggregate({ _max: { seq: true } });
  const seq = (last._max.seq ?? 0) + 1;
  return { seq, number: `${prefix}-${String(seq).padStart(4, '0')}` };
}

export async function nextIncidentSeq(
  tx: Pick<AnyTx, '$executeRaw' | 'toolIncidentReport'>,
  scopeKey: string,
  prefix: string,
): Promise<{ seq: number; number: string }> {
  await advisoryLock(tx, `ToolIncidentReport:${scopeKey}`);
  const last = await tx.toolIncidentReport.aggregate({ where: { scopeKey }, _max: { seq: true } });
  const seq = (last._max.seq ?? 0) + 1;
  return { seq, number: `${prefix}-${String(seq).padStart(4, '0')}` };
}

/** Khóa các dòng ToolItem theo thứ tự ID để tránh deadlock khi giao dịch đồng thời. */
export async function lockToolItems(tx: Pick<AnyTx, '$queryRaw'>, itemIds: readonly string[]): Promise<void> {
  const unique = [...new Set(itemIds)].sort();
  if (!unique.length) return;
  await tx.$queryRaw`SELECT id FROM "ToolItem" WHERE id = ANY(${unique}::uuid[]) ORDER BY id FOR UPDATE`;
}

/**
 * Cập nhật tồn lô (ToolLotBalance) trong giao dịch với khóa dòng, bảo đảm tồn và tồn hỏng không âm.
 */
export async function adjustLotBalance(
  tx: Pick<AnyTx, '$executeRaw' | '$queryRaw' | 'toolLotBalance'>,
  toolTypeId: string,
  loc: ToolLocationRef,
  deltaQty: bigint,
  deltaDamagedQty: bigint = 0n,
): Promise<ToolLotBalance> {
  const err = validateSingleLocation(loc);
  if (err) throw new BadRequestException(err);
  const key = locationKey(loc);
  await advisoryLock(tx, `ToolLotBalance:${toolTypeId}:${key}`);
  const existing = await tx.toolLotBalance.findUnique({
    where: { toolTypeId_locationKey: { toolTypeId, locationKey: key } },
  });
  const curQty = existing ? (parseQuantity(existing.quantity.toFixed(4)) ?? 0n) : 0n;
  const curDmg = existing ? (parseQuantity(existing.damagedQuantity.toFixed(4)) ?? 0n) : 0n;
  const nextQty = curQty + deltaQty;
  const nextDmg = curDmg + deltaDamagedQty;
  if (nextQty < 0n) {
    throw new ConflictException(`Số lượng tồn lô không đủ (hiện có ${formatQuantity(curQty)}, cần ${formatQuantity(-deltaQty)}).`);
  }
  if (nextDmg < 0n) {
    throw new ConflictException(`Số lượng hỏng chờ xử lý không đủ (hiện có ${formatQuantity(curDmg)}).`);
  }
  const cols = locationColumns(loc);
  if (existing) {
    return tx.toolLotBalance.update({
      where: { id: existing.id },
      data: {
        quantity: formatQuantity(nextQty),
        damagedQuantity: formatQuantity(nextDmg),
      },
    });
  }
  return tx.toolLotBalance.create({
    data: {
      toolTypeId,
      locationKey: key,
      ...cols,
      transferId: loc.locationKind === 'DANG_CHUYEN' ? (loc.transferId ?? null) : null,
      quantity: formatQuantity(nextQty),
      damagedQuantity: formatQuantity(nextDmg),
    },
  });
}

/** Ghi một dòng biến động vào sổ chỉ thêm ToolMovement. */
export async function recordToolMovement(
  tx: Pick<AnyTx, 'toolMovement'>,
  input: {
    projectId: string | null;
    kind: ToolMovementKind;
    toolTypeId: string;
    toolItemId: string | null;
    quantity: bigint;
    from: ToolLocationRef | null;
    to: ToolLocationRef | null;
    sourceType: string;
    sourceId: string | null;
    conditionAfter?: ToolCondition | null;
    performedById: string | null;
    note?: string | null;
  },
): Promise<ToolMovement> {
  return tx.toolMovement.create({
    data: {
      projectId: input.projectId,
      kind: input.kind,
      toolTypeId: input.toolTypeId,
      toolItemId: input.toolItemId,
      quantity: formatQuantity(input.quantity),
      fromLocationKey: input.from ? locationKey(input.from) : null,
      fromLocationKind: input.from?.locationKind ?? null,
      fromWarehouseId: input.from?.locationKind === 'KHO' ? (input.from.warehouseId ?? null) : null,
      fromProjectId: input.from?.locationKind === 'DU_AN' ? (input.from.locationProjectId ?? null) : null,
      fromHolderUserId: input.from?.locationKind === 'NGUOI_DUNG' ? (input.from.holderUserId ?? null) : null,
      fromHolderWorkerId: input.from?.locationKind === 'CONG_NHAN' ? (input.from.holderWorkerId ?? null) : null,
      fromHolderCrewId: input.from?.locationKind === 'TO_DOI' ? (input.from.holderCrewId ?? null) : null,
      fromScopeProjectId: input.from?.scopeProjectId ?? null,
      toLocationKey: input.to ? locationKey(input.to) : null,
      toLocationKind: input.to?.locationKind ?? null,
      toWarehouseId: input.to?.locationKind === 'KHO' ? (input.to.warehouseId ?? null) : null,
      toProjectId: input.to?.locationKind === 'DU_AN' ? (input.to.locationProjectId ?? null) : null,
      toHolderUserId: input.to?.locationKind === 'NGUOI_DUNG' ? (input.to.holderUserId ?? null) : null,
      toHolderWorkerId: input.to?.locationKind === 'CONG_NHAN' ? (input.to.holderWorkerId ?? null) : null,
      toHolderCrewId: input.to?.locationKind === 'TO_DOI' ? (input.to.holderCrewId ?? null) : null,
      toScopeProjectId: input.to?.scopeProjectId ?? null,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      conditionAfter: input.conditionAfter ?? null,
      performedById: input.performedById,
      note: input.note ?? null,
    },
  });
}

export function itemLocationRef(item: ToolItem): ToolLocationRef {
  return {
    locationKind: item.locationKind,
    warehouseId: item.warehouseId,
    locationProjectId: item.locationProjectId,
    holderUserId: item.holderUserId,
    holderWorkerId: item.holderWorkerId,
    holderCrewId: item.holderCrewId,
    transferId: item.activeTransferId,
    scopeProjectId: item.projectId,
  };
}

export interface ResolvedPool {
  loc: ToolLocationRef;
  scopeProjectId: string | null;
  scopeKey: string;
  warehouseId: string | null;
}

/** Xác thực và phân giải địa điểm nguồn/đích là KHO hoặc DU_AN (không chọn cả hai, không bỏ trống). */
export async function resolvePoolLocation(
  prisma: PrismaService,
  me: UserContext,
  input: { khoId?: string | null; projectId?: string | null },
  permission: Permission | null,
): Promise<ResolvedPool> {
  const hasWarehouse = Boolean(input.khoId);
  const hasProject = Boolean(input.projectId);
  if (hasWarehouse === hasProject) {
    throw new BadRequestException('Phải chọn đúng một địa điểm: kho (khoId) hoặc dự án (projectId).');
  }
  const scoped = prisma.forUser(me);
  if (input.khoId) {
    if (!zUuid.safeParse(input.khoId).success) throw new NotFoundException('Không tìm thấy kho.');
    const wh = await scoped.warehouse.findUnique({ where: { id: input.khoId } });
    if (!wh) throw new NotFoundException('Không tìm thấy kho.');
    if (!wh.active) throw new ConflictException('Kho đã ngừng dùng.');
    if (permission) requirePermission(me, permission, wh.projectId);
    const scopeKey = wh.projectId ? `PRJ:${wh.projectId}` : `KHO:${wh.id}`;
    return {
      loc: { locationKind: 'KHO', warehouseId: wh.id, scopeProjectId: wh.projectId },
      scopeProjectId: wh.projectId,
      scopeKey,
      warehouseId: wh.id,
    };
  }
  const projectId = input.projectId!;
  if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
  const prj = await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } });
  if (!prj) throw new NotFoundException('Không tìm thấy dự án.');
  if (permission) requirePermission(me, permission, projectId);
  return {
    loc: { locationKind: 'DU_AN', locationProjectId: projectId, scopeProjectId: projectId },
    scopeProjectId: projectId,
    scopeKey: `PRJ:${projectId}`,
    warehouseId: null,
  };
}

/** Kiểm tra người dùng có vai trò đầy đủ xem công cụ trên dự án (ngoài vai trò chỉ là DOI_TRUONG). */
const FULL_TOOL_VIEW_ROLES = new Set(['QUAN_TRI', 'THU_KHO', 'CHI_HUY_TRUONG', 'PHONG_THIET_BI', 'PHONG_VAT_TU']);

export function hasFullToolView(me: UserContext, projectId: string | null): boolean {
  if (projectId === null) {
    return me.roles.some((r) => r.projectId === null && FULL_TOOL_VIEW_ROLES.has(r.role));
  }
  return me.roles.some(
    (r) => (r.projectId === null || r.projectId === projectId) && FULL_TOOL_VIEW_ROLES.has(r.role),
  );
}

/** Danh sách tổ đội mà người dùng là tổ trưởng (Crew.leaderUserId = me.userId). */
export async function crewIdsLedBy(prisma: PrismaService, userId: string): Promise<string[]> {
  const crews = await prisma.crew.findMany({ where: { leaderUserId: userId }, select: { id: true } });
  return crews.map((c) => c.id);
}

/** Kiểm tra người dùng có quyền xem ít nhất một kho/dự án công cụ hay không. */
export function hasAnyToolView(me: UserContext): boolean {
  const set = projectsWith(me, 'CONG_CU_XEM');
  return set === 'ALL' || set.size > 0;
}

export async function assertCanViewPool(
  prisma: PrismaService,
  me: UserContext,
  projectId: string | null,
): Promise<{ crewOnly: boolean; ledCrewIds: string[] }> {
  if (!can(me, 'CONG_CU_XEM', projectId)) {
    throw new ForbiddenException('Bạn không có quyền xem công cụ dụng cụ (cần quyền CONG_CU_XEM).');
  }
  if (hasFullToolView(me, projectId)) return { crewOnly: false, ledCrewIds: [] };
  const ledCrewIds = await crewIdsLedBy(prisma, me.userId);
  return { crewOnly: true, ledCrewIds };
}

// ---------------------------------------------------------------------------
// Định dạng dữ liệu trả về (tiếng Việt). M31-11: giá trị che bằng null khi không có CONG_CU_XEM_GIA.
// ---------------------------------------------------------------------------

export interface ItemCalibrationInfo {
  state: CalibrationState;
  lastDate: Date | null;
  nextDueDate: Date | null;
}

export function calibrationFields(info: ItemCalibrationInfo | null | undefined) {
  if (!info) return {};
  return {
    hieuChuan: {
      trangThai: info.state,
      nhan: CALIBRATION_STATE_LABELS[info.state],
      chuaDuDieuKienDo: notFitForMeasurement(info.state),
      lanGanNhat: info.lastDate ? info.lastDate.toISOString().slice(0, 10) : null,
      hanTiepTheo: info.nextDueDate ? info.nextDueDate.toISOString().slice(0, 10) : null,
    },
  };
}

export function toolTypeView(row: ToolType, showPrice = false) {
  return {
    id: row.id,
    ma: row.code,
    ten: row.name,
    nhom: row.group,
    donVi: row.unit,
    theoDoi: row.trackingMode,
    canHieuChuan: row.requiresCalibration,
    chuKyHieuChuanThang: row.calibrationCycleMonths,
    vatTuId: row.materialId,
    dangDung: row.active,
    giaTriThamKhao: showPrice ? row.unitValue : null,
    soThangPhanBo: row.amortizationMonths,
    ghiChu: row.note,
    taoLuc: row.createdAt,
  };
}

export function toolItemView(
  row: ToolItem,
  type?: ToolType | null,
  opts: { showPrice?: boolean; calibration?: ItemCalibrationInfo | null } = {},
) {
  return {
    id: row.id,
    loaiId: row.toolTypeId,
    ...(type ? { maLoai: type.code, tenLoai: type.name, nhom: type.group, donVi: type.unit } : {}),
    ma: row.code,
    maQr: row.qrCode,
    soSeri: row.serialNumber,
    hang: row.brand,
    ngayDuaVaoDung: row.putInUseDate ? row.putInUseDate.toISOString().slice(0, 10) : null,
    tinhTrang: row.condition,
    viTri: row.locationKind,
    khoId: row.warehouseId,
    duAnViTriId: row.locationProjectId,
    nguoiGiuId: row.holderUserId,
    congNhanId: row.holderWorkerId,
    toDoiId: row.holderCrewId,
    projectId: row.projectId,
    phieuDieuChuyenId: row.activeTransferId,
    giaTriGhiNhan: opts.showPrice ? row.recordedValue : null,
    ...calibrationFields(opts.calibration),
    ghiChu: row.note,
    taoLuc: row.createdAt,
  };
}

export function toolLotBalanceView(row: ToolLotBalance, type?: ToolType | null, opts: { showPrice?: boolean } = {}) {
  return {
    id: row.id,
    loaiId: row.toolTypeId,
    ...(type ? { maLoai: type.code, tenLoai: type.name, nhom: type.group, donVi: type.unit } : {}),
    khoaViTri: row.locationKey,
    viTri: row.locationKind,
    khoId: row.warehouseId,
    duAnViTriId: row.locationProjectId,
    nguoiGiuId: row.holderUserId,
    congNhanId: row.holderWorkerId,
    toDoiId: row.holderCrewId,
    phieuDieuChuyenId: row.transferId,
    projectId: row.projectId,
    soLuong: formatToolQuantity(row.quantity),
    soLuongHongChoXuLy: formatToolQuantity(row.damagedQuantity),
    // M31-11: giá trị lô = giá trị tham khảo × (dùng được + hỏng chờ xử lý), làm tròn xuống đến đồng — chỉ để xem.
    giaTri:
      opts.showPrice && type
        ? lotValue(type.unitValue, (parseQuantity(row.quantity.toFixed(4)) ?? 0n) + (parseQuantity(row.damagedQuantity.toFixed(4)) ?? 0n))
        : null,
    capNhatLuc: row.updatedAt,
  };
}

export function toolMovementView(row: ToolMovement, type?: ToolType | null, itemCode?: string | null) {
  return {
    id: row.id,
    projectId: row.projectId,
    loaiBienDong: row.kind,
    loaiId: row.toolTypeId,
    ...(type ? { maLoai: type.code, tenLoai: type.name, donVi: type.unit } : {}),
    caiId: row.toolItemId,
    ...(itemCode !== undefined ? { maCai: itemCode } : {}),
    soLuong: formatToolQuantity(row.quantity),
    tuViTri: row.fromLocationKind,
    tuKhoaViTri: row.fromLocationKey,
    tuKhoId: row.fromWarehouseId,
    tuDuAnId: row.fromProjectId,
    tuNguoiGiuId: row.fromHolderUserId,
    tuCongNhanId: row.fromHolderWorkerId,
    tuToDoiId: row.fromHolderCrewId,
    denViTri: row.toLocationKind,
    denKhoaViTri: row.toLocationKey,
    denKhoId: row.toWarehouseId,
    denDuAnId: row.toProjectId,
    denNguoiGiuId: row.toHolderUserId,
    denCongNhanId: row.toHolderWorkerId,
    denToDoiId: row.toHolderCrewId,
    loaiChungTu: row.sourceType,
    chungTuId: row.sourceId,
    tinhTrangSau: row.conditionAfter,
    nguoiThucHienId: row.performedById,
    thoiDiem: row.occurredAt,
    ghiChu: row.note,
  };
}

export function toolIssueSlipView(
  slip: ToolIssueSlip & { lines?: ToolIssueSlipLine[] },
  typesById?: ReadonlyMap<string, ToolType>,
  itemsById?: ReadonlyMap<string, ToolItem>,
) {
  return {
    id: slip.id,
    loai: slip.kind,
    so: slip.number,
    projectId: slip.projectId,
    khoId: slip.warehouseId,
    nguoiGiaoId: slip.issuerUserId,
    loaiNguoiNhan: slip.recipientKind,
    nguoiNhanId: slip.recipientUserId,
    congNhanId: slip.recipientWorkerId,
    toDoiId: slip.recipientCrewId,
    daiDienToDoiId: slip.crewRepresentativeUserId,
    ngay: slip.date.toISOString().slice(0, 10),
    trangThai: slip.status,
    phuongThucKy: slip.signMethod,
    nguoiKyId: slip.signedById,
    kyLuc: slip.signedAt,
    anhChuKyTepId: slip.signatureAttachmentId,
    coAnhChuKy: Boolean(slip.signatureAttachmentId || slip.signatureStorageKey),
    guiKyLuc: slip.submittedAt,
    quaHanKyNhan: isIssueSlipOverdueForSign(slip),
    lyDoHuy: slip.cancelReason,
    ghiChu: slip.note,
    taoLuc: slip.createdAt,
    ...(slip.lines
      ? {
          dong: slip.lines.map((l) => {
            const t = typesById?.get(l.toolTypeId);
            const it = l.toolItemId ? itemsById?.get(l.toolItemId) : null;
            return {
              id: l.id,
              loaiId: l.toolTypeId,
              ...(t ? { maLoai: t.code, tenLoai: t.name, donVi: t.unit, theoDoi: t.trackingMode } : {}),
              caiId: l.toolItemId,
              ...(it ? { maCai: it.code, maQr: it.qrCode } : {}),
              soLuong: formatToolQuantity(l.quantity),
              tinhTrang: l.condition,
              xacNhanVanDungDuoc: l.canSuaConfirmed,
              ghiChu: l.note,
            };
          }),
        }
      : {}),
  };
}

export function toolTransferView(
  transfer: ToolTransfer & { lines?: ToolTransferLine[] },
  typesById?: ReadonlyMap<string, ToolType>,
  itemsById?: ReadonlyMap<string, ToolItem>,
) {
  return {
    id: transfer.id,
    so: transfer.number,
    tuViTri: transfer.fromLocationKind,
    tuKhoId: transfer.fromWarehouseId,
    tuDuAnId: transfer.fromProjectId,
    denViTri: transfer.toLocationKind,
    denKhoId: transfer.toWarehouseId,
    denDuAnId: transfer.toProjectId,
    ngay: transfer.date.toISOString().slice(0, 10),
    trangThai: transfer.status,
    nguoiGuiId: transfer.senderUserId,
    guiLuc: transfer.sentAt,
    nguoiNhanId: transfer.receiverUserId,
    nhanLuc: transfer.receivedAt,
    xuLyThieu: transfer.shortageAction,
    lyDoHuy: transfer.cancelReason,
    ghiChu: transfer.note,
    taoLuc: transfer.createdAt,
    ...(transfer.lines
      ? {
          dong: transfer.lines.map((l) => {
            const t = typesById?.get(l.toolTypeId);
            const it = l.toolItemId ? itemsById?.get(l.toolItemId) : null;
            return {
              id: l.id,
              loaiId: l.toolTypeId,
              ...(t ? { maLoai: t.code, tenLoai: t.name, donVi: t.unit, theoDoi: t.trackingMode } : {}),
              caiId: l.toolItemId,
              ...(it ? { maCai: it.code, maQr: it.qrCode } : {}),
              soLuongGui: formatToolQuantity(l.sentQuantity),
              soLuongNhan: l.receivedQuantity !== null ? formatToolQuantity(l.receivedQuantity) : null,
              soLuongThieu: l.missingQuantity !== null ? formatToolQuantity(l.missingQuantity) : null,
              ghiChu: l.note,
            };
          }),
        }
      : {}),
  };
}

export function toolIncidentView(row: ToolIncidentReport, type?: ToolType | null, item?: ToolItem | null) {
  return {
    id: row.id,
    so: row.number,
    projectId: row.projectId,
    loai: row.kind,
    trangThai: row.status,
    loaiId: row.toolTypeId,
    ...(type ? { maLoai: type.code, tenLoai: type.name, donVi: type.unit } : {}),
    caiId: row.toolItemId,
    ...(item ? { maCai: item.code } : {}),
    soLuong: formatToolQuantity(row.quantity),
    khoId: row.warehouseId,
    nguoiGiuId: row.holderUserId,
    congNhanId: row.holderWorkerId,
    toDoiId: row.holderCrewId,
    ngayPhatHien: row.discoveredDate.toISOString().slice(0, 10),
    moTa: row.description,
    nguyenNhan: row.cause,
    huongXuLy: row.disposition,
    loaiNguon: row.sourceType,
    nguonId: row.sourceId,
    nguoiXacNhanId: row.confirmedById,
    xacNhanLuc: row.confirmedAt,
    ketThuc: row.closedAction,
    nguoiKetThucId: row.closedById,
    ketThucLuc: row.closedAt,
    lyDoHuy: row.cancelReason,
    // PL-79 (đề xuất, CHUA-DOI-CHIEU): "đề nghị bồi thường" chỉ là ghi nhận — phần mềm không trừ lương, không tạo khoản phải thu.
    ...(row.disposition === 'DE_NGHI_BOI_THUONG' ? { ghiChuBoiThuong: 'Chỉ ghi nhận đề nghị; phần mềm không trừ lương, không tạo khoản phải thu.' } : {}),
    ghiChu: row.note,
    taoLuc: row.createdAt,
  };
}

/**
 * M31-11 (docs/64 mục 4.7): trạng thái hiệu chuẩn của các cái thuộc loại cần hiệu chuẩn (lần gần nhất, hạn tiếp theo).
 * Đọc ToolCalibration không qua lớp lọc phạm vi vì chỉ trả cho các cái người gọi đã được xem.
 */
export async function loadCalibrationInfo(
  prisma: PrismaService,
  items: readonly Pick<ToolItem, 'id' | 'toolTypeId'>[],
  typesById: ReadonlyMap<string, Pick<ToolType, 'requiresCalibration'>>,
  warnDays: number,
  today: Date = vnToday(),
): Promise<Map<string, ItemCalibrationInfo>> {
  const out = new Map<string, ItemCalibrationInfo>();
  const need = items.filter((i) => typesById.get(i.toolTypeId)?.requiresCalibration);
  for (const i of items) if (!typesById.get(i.toolTypeId)?.requiresCalibration) out.set(i.id, { state: 'KHONG_CAN', lastDate: null, nextDueDate: null });
  if (!need.length) return out;
  const rows = await prisma.toolCalibration.findMany({
    where: { toolItemId: { in: need.map((i) => i.id) } },
    select: { toolItemId: true, date: true, result: true, nextDueDate: true, createdAt: true },
  });
  const byItem = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byItem.get(r.toolItemId) ?? [];
    list.push(r);
    byItem.set(r.toolItemId, list);
  }
  for (const i of need) {
    const last = latestCalibration(byItem.get(i.id) ?? []);
    out.set(i.id, {
      state: calibrationState(true, last, today, warnDays),
      lastDate: last?.date ?? null,
      nextDueDate: last?.nextDueDate ?? null,
    });
  }
  return out;
}

export function toolCalibrationView(row: {
  id: string;
  toolItemId: string;
  projectId: string | null;
  date: Date;
  performerPartnerId: string | null;
  performerName: string | null;
  certificateNumber: string | null;
  result: string;
  nextDueDate: Date;
  attachmentId: string | null;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    caiId: row.toolItemId,
    projectId: row.projectId,
    ngay: row.date.toISOString().slice(0, 10),
    donViThucHienId: row.performerPartnerId,
    donViThucHien: row.performerName,
    soGiayChungNhan: row.certificateNumber,
    ketQua: row.result,
    hanTiepTheo: row.nextDueDate.toISOString().slice(0, 10),
    tepId: row.attachmentId,
    ghiChu: row.note,
    nguoiGhiId: row.createdById,
    taoLuc: row.createdAt,
  };
}

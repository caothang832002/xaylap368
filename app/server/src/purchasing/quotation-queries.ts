// M9-9 (docs/58 mục E.2, E.4): truy vấn dùng chung và kiểm tra quyền cho yêu cầu báo giá, báo giá, so sánh và chọn.
import { NotFoundException } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { PROCUREMENT_SETTING_KEY, procurementConfigFrom, type ProcurementConfig } from './quotation-calc.js';

export async function procurementConfig(prisma: PrismaService): Promise<ProcurementConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: PROCUREMENT_SETTING_KEY } });
  return procurementConfigFrom(setting?.value);
}

/** Xem yêu cầu báo giá: người có quyền kho, báo giá hoặc đơn mua. Giá báo giá vẫn che riêng theo `canSeeQuotationPrice`. */
export function canViewQuotations(me: UserContext, projectId: string | null): boolean {
  return (
    can(me, 'BAO_GIA_LAP', projectId) ||
    can(me, 'BAO_GIA_CHON', projectId) ||
    can(me, 'DON_MUA_XEM', projectId) ||
    can(me, 'KHO_XEM_GIA', projectId) ||
    can(me, 'KHO_XEM', projectId)
  );
}

/** Xem giá báo giá (docs/58 mục E.4): KHO_XEM_GIA hoặc DON_MUA_XEM. Thủ kho không có hai quyền này nên không thấy giá. */
export function canSeeQuotationPrice(me: UserContext, projectId: string | null): boolean {
  return can(me, 'KHO_XEM_GIA', projectId) || can(me, 'DON_MUA_XEM', projectId);
}

export function loadQuotationRequest(db: ScopedPrisma, id: string) {
  return db.quotationRequest.findUnique({
    where: { id },
    include: {
      lines: { orderBy: { sortOrder: 'asc' } },
      invites: { orderBy: { createdAt: 'asc' } },
      quotations: { include: { lines: true }, orderBy: [{ supplierId: 'asc' }, { revision: 'desc' }] },
      award: { include: { selections: true } },
    },
  });
}
export type QuotationRequestRow = NonNullable<Awaited<ReturnType<typeof loadQuotationRequest>>>;

export async function quotationRequestOr404(scoped: ScopedPrisma, id: string): Promise<QuotationRequestRow> {
  const row = zUuid.safeParse(id).success ? await loadQuotationRequest(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy yêu cầu báo giá.');
  return row;
}

export function loadQuotation(db: ScopedPrisma, id: string) {
  return db.quotation.findUnique({
    where: { id },
    include: { lines: true, request: { include: { lines: { orderBy: { sortOrder: 'asc' } } } } },
  });
}
export type QuotationRow = NonNullable<Awaited<ReturnType<typeof loadQuotation>>>;

export async function quotationOr404(scoped: ScopedPrisma, id: string): Promise<QuotationRow> {
  const row = zUuid.safeParse(id).success ? await loadQuotation(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy báo giá.');
  return row;
}

export async function supplierNamesMap(prisma: PrismaService, ids: readonly string[]): Promise<Map<string, { code: string; name: string }>> {
  const unique = [...new Set(ids)];
  const rows = unique.length
    ? await prisma.partner.findMany({ where: { id: { in: unique } }, select: { id: true, code: true, name: true } })
    : [];
  return new Map(rows.map((p) => [p.id, { code: p.code, name: p.name }]));
}

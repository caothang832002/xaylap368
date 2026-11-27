// M12-5 (docs/48 mục 3.2, 4.7, 4.8): truy vấn dùng chung của chi phí dự án (khoản mục, dự toán nội bộ, sổ chi phí).
// - Dữ liệu dự án đi qua client đã lọc phạm vi; khoản mục và cấu hình `chiPhi` dùng chung toàn công ty, đọc bằng client hệ thống.
// - Che số tiền (mục 4.8): máy chủ trả `null` cho người không được xem — xem costVisibility() bên dưới.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { readWorkbook, UnsupportedFileError } from '../boq/excel.js';
import { zUuid } from '../common/validation.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { COST_SETTING_KEY, costConfigOf, type CostConfig } from './cost-calc.js';

export const MAX_COST_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_COST_ROWS = 5000;
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface UploadedExcel {
  buffer: Buffer;
  originalname: string;
}

/** Tên tệp tải lên: trình duyệt gửi UTF-8 nhưng thư viện đọc thành latin1. */
export const uploadedName = (file: UploadedExcel) => Buffer.from(file.originalname, 'latin1').toString('utf8');

export async function readUploadedWorkbook(file: UploadedExcel | undefined) {
  if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp Excel (trường "tep").');
  try {
    return await readWorkbook(file.buffer);
  } catch (error) {
    if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
    throw error;
  }
}

export async function costConfig(prisma: PrismaService): Promise<CostConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: COST_SETTING_KEY } });
  return costConfigOf(setting?.value);
}

/**
 * Ai được thấy số tiền (docs/48 mục 4.8, 5) — quyết định của phiên tự động, ghi ở docs/48 mục 16:
 * - Dự toán: người có CHI_PHI_XEM; và người lập, người duyệt dự toán (CHI_PHI_DU_TOAN_SUA, CHI_PHI_DU_TOAN_DUYET) vì không
 *   thấy số thì không lập, không duyệt được. Phòng hợp đồng nhờ vậy thấy dự toán nhưng KHÔNG thấy sổ chi phí thực tế.
 * - Sổ chi phí: người có CHI_PHI_XEM; và người ghi sổ (CHI_PHI_GHI).
 * - Bút toán nguồn thầu phụ (M12-6) còn phải có XEM_DON_GIA_GIAO_THAU.
 * Chỉ huy trưởng mặc định không có quyền nào ở trên: mọi số tiền là `null`.
 */
export function costVisibility(me: UserContext, projectId: string) {
  const view = can(me, 'CHI_PHI_XEM', projectId);
  return {
    budget: view || can(me, 'CHI_PHI_DU_TOAN_SUA', projectId) || can(me, 'CHI_PHI_DU_TOAN_DUYET', projectId),
    ledger: view || can(me, 'CHI_PHI_GHI', projectId),
    subcontract: can(me, 'XEM_DON_GIA_GIAO_THAU', projectId),
  };
}

export async function costCodes(prisma: PrismaService) {
  return prisma.costCode.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
}

export type CostCodeRow = Awaited<ReturnType<typeof costCodes>>[number];

export async function costCodeOr404(prisma: PrismaService, id: string) {
  const row = zUuid.safeParse(id).success ? await prisma.costCode.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy khoản mục chi phí.');
  return row;
}

export async function costBudgetOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.costBudget.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy phiên bản dự toán.');
  return row;
}

export async function costEntryOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.costEntry.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy bút toán chi phí.');
  return row;
}

/** Hạng mục của dự án theo mã (chữ thường) — một mã có thể nằm ở nhiều nhánh của cây, khi đó tệp Excel phải báo lỗi. */
export async function wbsLookup(scoped: ScopedPrisma, projectId: string) {
  const nodes = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, code: true, name: true } });
  const byCode = new Map<string, string[]>();
  for (const n of nodes) byCode.set(n.code.trim().toLowerCase(), [...(byCode.get(n.code.trim().toLowerCase()) ?? []), n.id]);
  return { byId: new Map(nodes.map((n) => [n.id, n])), byCode };
}

/** Tra mã hạng mục trong tệp: trống = chung toàn dự án; không có hoặc trùng nhiều nhánh thì trả lỗi. */
export function resolveWbsCode(lookup: Awaited<ReturnType<typeof wbsLookup>>, code: string): { id: string | null } | { error: string } {
  if (code === '') return { id: null };
  const ids = lookup.byCode.get(code.toLowerCase());
  if (!ids) return { error: `không có hạng mục mã "${code}" trong dự án` };
  if (ids.length > 1) return { error: `mã hạng mục "${code}" có ở ${ids.length} nhánh của cây hạng mục nên không biết gắn vào đâu` };
  return { id: ids[0] };
}

/** Khoản mục đang dùng theo mã (chữ thường). */
export function activeCodesByCode(codes: readonly CostCodeRow[]) {
  return new Map(codes.filter((c) => c.active).map((c) => [c.code.toLowerCase(), c]));
}

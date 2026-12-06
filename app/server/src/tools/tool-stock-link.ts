// M31-11b (docs/64 mục 3.7, 4.7; kiểm thử M31 số 12): nối kho M9 với công cụ dụng cụ.
// - Phiếu xuất kho đối tượng CONG_CU: vật tư của mỗi dòng phải có loại công cụ đang dùng trỏ về nó (ToolType.materialId).
//   Ghi sổ phiếu xuất (cùng giao dịch) → biến động NHAP_TU_KHO tại dự án của phiếu (vị trí DU_AN, chưa giao ai):
//     · loại THEO_CAI: số cái = số lượng xuất (phải là số nguyên), mỗi cái một mã mới theo tiền tố cấu hình congCu.tienToMaCai;
//       giá trị ghi nhận = giá trị ghi sổ của dòng chia đều cho số cái — LÀM TRÒN XUỐNG ĐẾN ĐỒNG, phần dư dồn vào cái cuối
//       (cách chia do phần mềm chọn để tổng các cái đúng bằng giá trị dòng; chỉ chép để xem, không sinh CostEntry);
//     · loại THEO_LO: cộng tồn lô ở dự án của phiếu.
// - Phiếu hoàn của phiếu xuất CONG_CU (M9 không hủy phiếu đã ghi sổ — sửa sai bằng phiếu hoàn): ghi sổ đảo bằng biến động HOAN_KHO khi các
//   cái nhận từ dòng gốc chưa có biến động khác và còn ở dự án; thiếu cái như vậy (đã cấp phát, điều chuyển, báo hỏng…) thì TỪ CHỐI ghi sổ
//   kèm lý do. Lô: trừ tồn lô ở dự án, không đủ thì từ chối. Cái đã đảo giữ lại (sổ biến động chỉ thêm, có khóa ngoại) với tình trạng
//   THANH_LY và ghi chú — không còn dùng được.
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ToolType } from '../generated/prisma/client.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { asWholePositiveInt, type ToolLocationRef } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import { adjustLotBalance, lockToolItems, nextToolItemCodes, recordToolMovement, type AnyTx } from './tool-queries.js';

export const STOCK_LINE_SOURCE = 'STOCK_VOUCHER_LINE';

/** Chia giá trị dòng cho n cái: làm tròn xuống đến đồng, phần dư dồn vào cái cuối. Không có giá trị → null cho mọi cái. */
export function splitRecordedValue(total: bigint | null, count: number): (bigint | null)[] {
  if (count <= 0) return [];
  if (total === null) return Array.from({ length: count }, () => null);
  const n = BigInt(count);
  const each = total / n;
  const out = Array.from({ length: count }, () => each);
  out[count - 1] = each + (total - each * n);
  return out;
}

const projectPool = (projectId: string): ToolLocationRef => ({ locationKind: 'DU_AN', locationProjectId: projectId, scopeProjectId: projectId });

/** Loại công cụ đang dùng của từng vật tư (vật tư có nhiều loại trỏ về thì lấy loại có mã nhỏ nhất — ghi trong mã). */
export async function toolTypesByMaterial(db: Pick<PrismaService, 'toolType'>, materialIds: readonly string[]): Promise<Map<string, ToolType>> {
  const ids = [...new Set(materialIds)];
  if (!ids.length) return new Map();
  const rows = await db.toolType.findMany({ where: { materialId: { in: ids }, active: true }, orderBy: { code: 'asc' } });
  const out = new Map<string, ToolType>();
  for (const r of rows) if (r.materialId && !out.has(r.materialId)) out.set(r.materialId, r);
  return out;
}

/** Lỗi lập phiếu xuất CONG_CU (kiểm cả khi lập, khi ghi sổ): vật tư chưa gắn loại công cụ; loại theo cái mà số lượng không nguyên. */
export async function toolIssueProblems(
  db: Pick<PrismaService, 'toolType'>,
  lines: readonly { materialId: string; quantity: string; materialName?: string }[],
): Promise<string[]> {
  const types = await toolTypesByMaterial(db, lines.map((l) => l.materialId));
  const out: string[] = [];
  lines.forEach((l, i) => {
    const at = `Dòng ${i + 1}${l.materialName ? ` (${l.materialName})` : ''}`;
    const type = types.get(l.materialId);
    if (!type) return void out.push(`${at}: vật tư chưa gắn loại công cụ dụng cụ đang dùng (Danh mục công cụ → vật tư M9 tương ứng), không xuất thành công cụ được.`);
    if (type.trackingMode === 'THEO_CAI' && asWholePositiveInt(parseQuantity(l.quantity) ?? 0n) === null) out.push(`${at}: loại "${type.name}" theo dõi từng cái nên số lượng xuất phải là số nguyên dương.`);
  });
  return out;
}

interface VoucherForLink {
  id: string;
  number: string;
  projectId: string | null;
  date: Date;
  lines: { id: string; materialId: string; quantity: { toFixed(d: number): string } | string; sourceLineId: string | null }[];
}

/** Ghi sổ phiếu xuất CONG_CU: sinh cái / cộng lô với biến động NHAP_TU_KHO. `values`: giá trị ghi sổ của từng dòng (đồng). */
export async function receiveToolsFromIssue(tx: AnyTx, voucher: VoucherForLink, values: ReadonlyMap<string, bigint | null>, userId: string): Promise<{ items: number; lots: number }> {
  if (!voucher.projectId) throw new BadRequestException('Phiếu xuất thành công cụ dụng cụ phải của kho công trình (có dự án).');
  const qty = (l: VoucherForLink['lines'][number]) => parseQuantity(typeof l.quantity === 'string' ? l.quantity : l.quantity.toFixed(4)) ?? 0n;
  const problems = await toolIssueProblems(tx, voucher.lines.map((l) => ({ materialId: l.materialId, quantity: formatQuantity(qty(l)) })));
  if (problems.length) throw new ConflictException({ message: 'Chưa ghi sổ được phiếu xuất thành công cụ dụng cụ.', chiTiet: problems });
  const types = await toolTypesByMaterial(tx, voucher.lines.map((l) => l.materialId));
  const cfg = await toolConfig(tx as unknown as PrismaService);
  const pool = projectPool(voucher.projectId);
  let items = 0;
  let lots = 0;
  for (const line of voucher.lines) {
    const type = types.get(line.materialId) as ToolType;
    const q = qty(line);
    const note = `Nhận từ phiếu xuất kho ${voucher.number}`;
    if (type.trackingMode === 'THEO_CAI') {
      const count = asWholePositiveInt(q) as number;
      const codes = await nextToolItemCodes(tx, cfg.tienToMaCai, count);
      const split = splitRecordedValue(values.get(line.id) ?? null, count);
      for (let i = 0; i < count; i++) {
        const created = await tx.toolItem.create({
          data: {
            toolTypeId: type.id, code: codes[i], qrCode: codes[i], putInUseDate: voucher.date, condition: 'TOT', locationKind: 'DU_AN', locationProjectId: voucher.projectId,
            projectId: voucher.projectId, recordedValue: split[i], note, createdById: userId,
          },
        });
        await recordToolMovement(tx, {
          projectId: voucher.projectId, kind: 'NHAP_TU_KHO', toolTypeId: type.id, toolItemId: created.id, quantity: QUANTITY_SCALE, from: null, to: pool,
          sourceType: STOCK_LINE_SOURCE, sourceId: line.id, conditionAfter: 'TOT', performedById: userId, note,
        });
        items += 1;
      }
    } else {
      const bal = await adjustLotBalance(tx, type.id, pool, q);
      await recordToolMovement(tx, {
        projectId: voucher.projectId, kind: 'NHAP_TU_KHO', toolTypeId: type.id, toolItemId: null, quantity: q, from: null, to: pool,
        sourceType: STOCK_LINE_SOURCE, sourceId: line.id, performedById: userId, note: `${note} (tồn lô ${bal.id})`,
      });
      lots += 1;
    }
  }
  return { items, lots };
}

/**
 * Ghi sổ phiếu hoàn của phiếu xuất CONG_CU: đảo NHAP_TU_KHO bằng HOAN_KHO. Mỗi dòng hoàn trỏ dòng xuất gốc (sourceLineId):
 * - theo cái: cần đủ số cái nhận từ dòng gốc mà chưa có biến động nào khác ngoài NHAP_TU_KHO và còn ở dự án (lấy cái mã lớn nhất trước);
 * - theo lô: trừ tồn lô ở dự án.
 * Thiếu thì từ chối cả phiếu (ConflictException kèm lý do) — giao dịch ghi sổ hủy theo.
 */
export async function reverseToolsForReturn(tx: AnyTx, voucher: VoucherForLink, userId: string): Promise<{ items: number; lots: number }> {
  if (!voucher.projectId) return { items: 0, lots: 0 };
  const types = await toolTypesByMaterial(tx, voucher.lines.map((l) => l.materialId));
  const pool = projectPool(voucher.projectId);
  const problems: string[] = [];
  let items = 0;
  let lots = 0;
  for (const [i, line] of voucher.lines.entries()) {
    const at = `Dòng ${i + 1}`;
    if (!line.sourceLineId) continue;
    const received = await tx.toolMovement.findMany({ where: { sourceType: STOCK_LINE_SOURCE, sourceId: line.sourceLineId, kind: 'NHAP_TU_KHO' }, orderBy: { occurredAt: 'asc' } });
    if (!received.length) continue;
    const typeId = received[0].toolTypeId;
    const type = types.get(line.materialId);
    const q = parseQuantity(typeof line.quantity === 'string' ? line.quantity : line.quantity.toFixed(4)) ?? 0n;
    const note = `Đảo do phiếu hoàn kho ${voucher.number}`;
    if (received[0].toolItemId) {
      const count = asWholePositiveInt(q);
      if (count === null) {
        problems.push(`${at}: công cụ theo dõi từng cái nên số lượng hoàn phải là số nguyên dương.`);
        continue;
      }
      const itemIds = received.map((m) => m.toolItemId).filter((v): v is string => Boolean(v));
      await lockToolItems(tx, itemIds);
      const rows = await tx.toolItem.findMany({ where: { id: { in: itemIds } }, orderBy: { code: 'desc' } });
      const moves = await tx.toolMovement.groupBy({ by: ['toolItemId'], where: { toolItemId: { in: itemIds } }, _count: { _all: true } });
      const moveCount = new Map(moves.map((m) => [m.toolItemId, m._count._all]));
      const untouched = rows.filter((r) => (moveCount.get(r.id) ?? 0) === 1 && r.locationKind === 'DU_AN' && r.locationProjectId === voucher.projectId && r.condition !== 'THANH_LY');
      if (untouched.length < count) {
        const used = rows.filter((r) => !untouched.includes(r)).map((r) => r.code);
        problems.push(`${at}: chỉ còn ${untouched.length}/${count} cái nhận từ phiếu xuất gốc chưa có biến động khác; các cái ${used.join(', ') || '—'} đã cấp phát, điều chuyển, báo hỏng hoặc đã đảo — thu hồi về dự án rồi lập phiếu điều chỉnh công cụ, không hoàn kho được.`);
        continue;
      }
      for (const r of untouched.slice(0, count)) {
        await recordToolMovement(tx, {
          projectId: voucher.projectId, kind: 'HOAN_KHO', toolTypeId: r.toolTypeId, toolItemId: r.id, quantity: QUANTITY_SCALE, from: pool, to: null,
          sourceType: STOCK_LINE_SOURCE, sourceId: line.id, conditionAfter: 'THANH_LY', performedById: userId, note,
        });
        await tx.toolItem.update({ where: { id: r.id }, data: { condition: 'THANH_LY', note: `${r.note ? `${r.note}. ` : ''}${note}` } });
        items += 1;
      }
    } else {
      try {
        await adjustLotBalance(tx, typeId, pool, -q);
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        problems.push(`${at}: tồn lô "${type?.name ?? 'công cụ'}" ở dự án không đủ để hoàn kho (${error.message}).`);
        continue;
      }
      await recordToolMovement(tx, {
        projectId: voucher.projectId, kind: 'HOAN_KHO', toolTypeId: typeId, toolItemId: null, quantity: q, from: pool, to: null,
        sourceType: STOCK_LINE_SOURCE, sourceId: line.id, performedById: userId, note,
      });
      lots += 1;
    }
  }
  if (problems.length) throw new ConflictException({ message: 'Không hoàn kho được: công cụ nhận từ phiếu xuất gốc đã có biến động khác.', chiTiet: problems });
  return { items, lots };
}

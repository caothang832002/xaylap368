// CON-03 (docs/40 mục 4.3): tra phiên bản hợp đồng có hiệu lực tại một ngày.
// Phiên bản hiệu lực tại ngày X = phiên bản có trạng thái HIEU_LUC và ngày hiệu lực ≤ X, lấy phiên bản có
// ngày hiệu lực muộn nhất (cùng ngày thì lấy số thứ tự lớn hơn). Không dùng ngày tạo bản ghi.
// Phiên bản NHAP, CHO_KY, HUY không bao giờ được chọn.
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { ScopedPrisma } from '../prisma/prisma.service.js';

export interface VersionLike {
  id: string;
  seq: number;
  status: 'NHAP' | 'CHO_KY' | 'HIEU_LUC' | 'HUY';
  effectiveDate: Date | null;
}

/** Hàm thuần: chọn phiên bản hiệu lực tại ngày `at` từ danh sách phiên bản. */
export function pickEffectiveVersion<T extends VersionLike>(versions: readonly T[], at: Date): T | null {
  let best: T | null = null;
  for (const v of versions) {
    if (v.status !== 'HIEU_LUC' || !v.effectiveDate || v.effectiveDate > at) continue;
    if (
      !best ||
      v.effectiveDate > best.effectiveDate! ||
      (v.effectiveDate.getTime() === best.effectiveDate!.getTime() && v.seq > best.seq)
    ) {
      best = v;
    }
  }
  return best;
}

export async function effectiveVersionAt(scoped: ScopedPrisma, contractId: string, at: Date) {
  const versions = await scoped.contractVersion.findMany({
    where: { contractId, status: 'HIEU_LUC', effectiveDate: { lte: at } },
  });
  return pickEffectiveVersion(versions, at);
}

/** Ngày hôm nay (00:00 UTC), dùng làm mặc định khi tra theo ngày. */
export function today(): Date {
  return new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/** Dòng BOQ chỉ được sửa trên phiên bản NHAP; phiên bản đã hiệu lực phải lập phụ lục (mục 3). */
export function assertVersionEditable(version: { status: string }): void {
  if (version.status !== 'NHAP') {
    throw new ConflictException(
      'Phiên bản này không còn ở trạng thái nháp nên không được sửa đè. Hãy lập phụ lục (phiên bản mới).',
    );
  }
}

export async function getVersionOr404(scoped: ScopedPrisma, versionId: string) {
  const version = await scoped.contractVersion.findUnique({ where: { id: versionId } });
  if (!version) throw new NotFoundException('Không tìm thấy phiên bản hợp đồng.');
  return version;
}

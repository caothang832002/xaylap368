// docs/71: khóa đồng bộ do máy sinh khi lập chứng từ lúc mất mạng.
// Gửi lại cùng khóa thì trả bản đã có. Trùng nội dung với khóa khác thì 409 mã XUNG_DOT để người lập chọn.
import { ConflictException } from '@nestjs/common';
import { z } from 'zod';

export const zSyncKey = z
  .string()
  .trim()
  .min(8, 'Khóa đồng bộ quá ngắn.')
  .max(80)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Khóa đồng bộ chỉ gồm chữ, số, dấu chấm, gạch ngang, gạch dưới.');

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002' || (error instanceof Error && /Unique constraint/i.test(error.message));
}

/** 409 để hàng đợi trên máy đánh dấu xung đột. `banTrungId` là bản đã có trên máy chủ. */
export function conflictException(message: string, existingId: string): ConflictException {
  return new ConflictException({ message, ma: 'XUNG_DOT', banTrungId: existingId });
}

/** Cửa sổ một phút quanh thời điểm chấm, để hai lượt cùng loại trong cùng phút được coi là trùng. */
export function minuteWindow(at: Date): { from: Date; to: Date } {
  const from = new Date(Math.floor(at.getTime() / 60_000) * 60_000);
  return { from, to: new Date(from.getTime() + 60_000) };
}

/** Khóa so sánh các dòng đề xuất: vật tư + số lượng (chuỗi đã chuẩn), không phụ thuộc thứ tự dòng. */
export function lineSetKey(lines: { materialId: string; quantity: string }[]): string {
  return [...lines]
    .map((line) => `${line.materialId}:${line.quantity}`)
    .sort()
    .join('|');
}

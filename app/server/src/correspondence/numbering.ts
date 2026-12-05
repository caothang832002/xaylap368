// M28-3 (docs/61 mục 4.5; kiểm thử mục 7 số 10 — PL-72 CHUA-DOI-CHIEU): cấp số văn thư.
// - Trong MỘT giao dịch: khóa dòng sổ của năm cấp số, lấy số hiện tại + 1, ghi vào mục sổ, cập nhật sổ. Câu UPDATE … RETURNING giữ khóa
//   dòng tới khi giao dịch xong (tương đương SELECT … FOR UPDATE rồi UPDATE), nên lượt vào sổ đồng thời xếp hàng và nhận số liên tiếp;
//   giao dịch hỏng thì số cũng không tăng (không có số bỏ trống).
// - Số không trùng trong sổ – năm (ràng buộc duy nhất bookId + number). Hủy mục giữ số, không dùng lại.
// - Sang năm mới: dùng sổ năm mới cùng mã, tự sinh khi cấp số đầu tiên của năm (chép tên, chiều, phạm vi, mẫu số), số bắt đầu lại từ 1 —
//   chờ 368 xác nhận (docs/61 mục 9 số 5).
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { addCalendarDays, isWorkingDay, type WorkCalendar } from '../work/work-calendar.js';
import { formatReference } from './config.js';

export interface IssuedNumber {
  bookId: string;
  year: number;
  number: number;
  reference: string;
}

interface LockedRow {
  id: string;
  currentNumber: number;
  numberPattern: string;
  year: number;
  code: string;
  active: boolean;
}

/**
 * Cấp số cho một mục sổ ở năm của `onDay` (YYYY-MM-DD). `codeText` thay cho {ma} trong mẫu (sổ dự án: mã dự án).
 * Gọi trong giao dịch; bản ghi mục sổ phải ghi số trong cùng giao dịch.
 */
export async function issueNumber(tx: Prisma.TransactionClient, bookId: string, onDay: string, codeText?: string): Promise<IssuedNumber> {
  const base = await tx.correspondenceBook.findUnique({ where: { id: bookId } });
  if (!base) throw new NotFoundException('Không tìm thấy sổ.');
  const year = Number(onDay.slice(0, 4));
  if (base.year !== year) {
    // Sổ năm mới tự sinh (hai lượt đồng thời: một lượt chèn, lượt kia bỏ qua nhờ ON CONFLICT).
    await tx.$executeRaw`
      INSERT INTO "CorrespondenceBook" ("id", "code", "year", "name", "direction", "scope", "projectId", "orgUnitId", "numberPattern", "currentNumber", "docTypeCodes", "active", "createdById", "createdAt", "updatedAt")
      SELECT gen_random_uuid(), b."code", ${year}, b."name", b."direction", b."scope", b."projectId", b."orgUnitId", b."numberPattern", 0, b."docTypeCodes", true, b."createdById", now(), now()
      FROM "CorrespondenceBook" b WHERE b."id" = ${bookId}::uuid
      ON CONFLICT ("code", "year") DO NOTHING`;
  }
  const rows = await tx.$queryRaw<LockedRow[]>`
    UPDATE "CorrespondenceBook" SET "currentNumber" = "currentNumber" + 1, "updatedAt" = now()
    WHERE "code" = ${base.code} AND "year" = ${year}
    RETURNING "id", "currentNumber", "numberPattern", "year", "code", "active"`;
  const row = rows[0];
  if (!row) throw new ConflictException('Không cấp được số: không có sổ của năm này.');
  if (!row.active) throw new ConflictException('Sổ của năm này đã ngừng dùng.');
  return {
    bookId: row.id,
    year: row.year,
    number: row.currentNumber,
    reference: formatReference(row.numberPattern, row.currentNumber, row.year, codeText ?? row.code),
  };
}

/** Ngày làm việc thứ `days` sau `fromDay` (0 = chính ngày đó). Dùng cho hạn xử lý mặc định theo độ khẩn. */
export function addWorkingDays(fromDay: string, days: number, calendar: WorkCalendar): string {
  let cursor = fromDay;
  let left = days;
  for (let guard = 0; left > 0 && guard < 4000; guard += 1) {
    cursor = addCalendarDays(cursor, 1);
    if (isWorkingDay(cursor, calendar)) left -= 1;
  }
  return cursor;
}

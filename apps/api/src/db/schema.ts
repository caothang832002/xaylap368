/**
 * Lược đồ dữ liệu (Drizzle ORM). Các bảng nghiệp vụ thêm từ việc 2 trở đi (docs/40-dac-ta-M1-hop-dong.md).
 * Quy ước: tiền dùng bigint({ mode: 'bigint' }) – số nguyên đồng; tỷ lệ dùng integer – phần vạn.
 * Không dùng real, double, numeric cho tiền.
 */
import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** Bảng ghi phiên bản lược đồ ứng dụng; dùng để kiểm tra lần chạy migration đầu. */
export const schemaInfo = pgTable('schema_info', {
  id: integer('id').primaryKey().default(1),
  note: text('note').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

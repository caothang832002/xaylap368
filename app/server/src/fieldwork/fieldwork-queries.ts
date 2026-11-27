// M10-1 (docs/46): truy vấn dùng chung của đề trình, hỏi đáp, tồn tại — cấu hình, kiểm tra dự án, họ tên, lịch sử, mục nhắc hạn.
import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { dueLevel, FIELDWORK_SETTING_KEY, fieldworkConfigFrom, overdueDays, type DueLevel, type FieldworkConfig } from './fieldwork-calc.js';

export const zText = (max: number, message = 'Không được để trống.') => z.string().trim().min(1, message).max(max);
export const zOptionalText = (max: number) => z.string().trim().max(max).nullable().optional();
export const ReasonInput = z.object({ lyDo: zText(1000, 'Phải ghi lý do.') });

export async function fieldworkConfig(prisma: PrismaService): Promise<FieldworkConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: FIELDWORK_SETTING_KEY } });
  return fieldworkConfigFrom(setting?.value);
}

export async function projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
  if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
}

/** Hạng mục phải thuộc đúng dự án; đối tác phải có trong danh mục. Trả về danh sách lỗi (rỗng là hợp lệ). */
export async function linkProblems(scoped: ScopedPrisma, prisma: PrismaService, projectId: string, links: { wbsNodeId?: string | null; partnerId?: string | null }): Promise<string[]> {
  const problems: string[] = [];
  if (links.wbsNodeId && !(await scoped.wbsNode.findFirst({ where: { id: links.wbsNodeId, projectId }, select: { id: true } }))) problems.push('Không tìm thấy hạng mục trong dự án.');
  if (links.partnerId && !(await prisma.partner.findUnique({ where: { id: links.partnerId }, select: { id: true } }))) problems.push('Không tìm thấy đối tác.');
  return problems;
}

/** Họ tên theo mã người dùng (bảng người dùng không thuộc dự án; chỉ lấy họ tên). */
export async function userNames(prisma: PrismaService, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  const rows = wanted.length ? await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, fullName: true } }) : [];
  return new Map(rows.map((u) => [u.id, u.fullName]));
}

/** Lịch sử thao tác của một đối tượng, đọc từ nhật ký thay đổi (không sửa, không xóa được). */
export async function historyOf(scoped: ScopedPrisma, prisma: PrismaService, entityType: string, entityId: string) {
  const rows = await scoped.auditLog.findMany({ where: { entityType, entityId }, orderBy: { at: 'asc' }, select: { action: true, at: true, userId: true, after: true } });
  const names = await userNames(prisma, rows.map((r) => r.userId));
  return rows.map((r) => ({ thaoTac: r.action, luc: r.at, nguoi: r.userId ? (names.get(r.userId) ?? null) : null, ghiChu: noteOf(r.after) }));
}
const noteOf = (after: unknown): string | null => {
  const note = after && typeof after === 'object' ? (after as Record<string, unknown>).ghiChu : null;
  return typeof note === 'string' && note ? note : null;
};

/** Hạn của một việc còn chờ: có quá hạn không, quá mấy ngày. Việc đã xong thì không tính quá hạn. */
export function dueView(dueDate: Date, waiting: boolean, at: Date) {
  const days = waiting ? overdueDays(dueDate, at) : 0;
  return { quaHan: days > 0, soNgayQuaHan: days };
}

export interface FieldworkReminder {
  loai: 'DE_TRINH' | 'HOI_DAP' | 'TON_TAI';
  id: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: NonNullable<DueLevel>;
}

const SEVERITY_LABELS: Record<string, string> = { NHE: 'nhẹ', TRUNG_BINH: 'trung bình', NGHIEM_TRONG: 'nghiêm trọng' };

/**
 * Mục nhắc hạn của M10 (docs/46: quá hạn vào bảng nhắc hạn): đề trình chờ trả lời, hỏi đáp chờ trả lời, tồn tại chưa sửa.
 * Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem. Mỗi việc ra đúng một mục.
 */
export async function fieldworkReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<FieldworkReminder[]> {
  const scoped = prisma.forUser(me);
  const config = await fieldworkConfig(prisma);
  const items: FieldworkReminder[] = [];
  const push = (loai: FieldworkReminder['loai'], id: string, duAnId: string, moTa: string, hetHan: Date) => {
    const muc = dueLevel(hetHan, at, config.nhacTruocNgay);
    if (muc) items.push({ loai, id, duAnId, moTa, hetHan, muc });
  };
  const submittals = await scoped.submittal.findMany({ where: { status: 'CHO_TRA_LOI' }, include: { rounds: { orderBy: { round: 'desc' }, take: 1 } } });
  for (const s of submittals) {
    const round = s.rounds[0];
    if (round) push('DE_TRINH', s.id, s.projectId, `Đề trình ${s.number} (vòng ${round.round}) chờ ${s.recipientName} trả lời: ${s.title}`, round.dueDate);
  }
  const rfis = await scoped.rfi.findMany({ where: { status: 'CHO_TRA_LOI' } });
  for (const r of rfis) push('HOI_DAP', r.id, r.projectId, `Hỏi đáp kỹ thuật ${r.number} chờ ${r.assigneeName} trả lời: ${r.subject}`, r.dueDate);
  const issues = await scoped.siteIssue.findMany({ where: { status: 'MO' } });
  for (const i of issues) push('TON_TAI', i.id, i.projectId, `Tồn tại ${i.number} (mức ${SEVERITY_LABELS[i.severity] ?? i.severity}) chưa sửa — ${i.responsibleName}: ${i.title}`, i.dueDate);
  return items;
}

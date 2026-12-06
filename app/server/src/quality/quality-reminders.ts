// M31-2 (docs/64 mục 4.3; kiểm thử M31 số 4): nhắc THI_NGHIEM — dòng kết quả thí nghiệm hiện hành (chưa bị đính chính) chưa có giá trị
// và chưa kết luận của mẫu chưa hủy: trước ngày dự kiến 1 ngày (mốc 1) và quá ngày dự kiến (QUA_HAN). Khóa chống trùng = mẫu + tuổi + mốc
// (khoaId = mã mẫu:tuổi; reminderKey thêm mốc), nên mỗi mốc chỉ một dòng dù xem bảng nhắc nhiều lần trong ngày.
// Người nhận: người có CHAT_LUONG_LAP hoặc CHAT_LUONG_KET_LUAN ở dự án. Tài khoản ngoài không nhận.
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { testReminderLevel } from './quality-inspection-calc.js';

export interface QualityTestReminderItem {
  loai: 'THI_NGHIEM';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
}

export async function qualityTestReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<QualityTestReminderItem[]> {
  if (me.external) return [];
  const today = new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const scoped = prisma.forUser(me);
  const rows = await scoped.qualityTestResult.findMany({
    where: { supersededAt: null, conclusion: null, value: null, expectedDate: { lte: tomorrow }, test: { status: { not: 'HUY' } } },
    select: { id: true, ageDays: true, expectedDate: true, projectId: true, test: { select: { id: true, number: true, sampleCode: true, testTypeId: true } } },
    orderBy: { expectedDate: 'asc' },
    take: 2000,
  });
  const mine = rows.filter((r) => can(me, 'CHAT_LUONG_LAP', r.projectId) || can(me, 'CHAT_LUONG_KET_LUAN', r.projectId));
  if (!mine.length) return [];
  const types = new Map((await prisma.qualityTestType.findMany({ where: { id: { in: [...new Set(mine.map((r) => r.test.testTypeId))] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const out: QualityTestReminderItem[] = [];
  for (const r of mine) {
    const muc = testReminderLevel(today, r.expectedDate);
    if (!muc) continue;
    const age = r.ageDays === null ? 'một lần' : `tuổi ${r.ageDays} ngày`;
    const what = `Thí nghiệm ${r.test.number} (${types.get(r.test.testTypeId) ?? 'thí nghiệm'}, mẫu ${r.test.sampleCode}, ${age})`;
    out.push({
      loai: 'THI_NGHIEM', id: r.id, khoaId: `${r.test.id}:${r.ageDays ?? 'mot-lan'}`, duAnId: r.projectId, hetHan: r.expectedDate, muc,
      moTa: muc.kind === 'QUA_HAN' ? `${what}: quá ngày thí nghiệm dự kiến chưa có kết quả` : `${what}: đến ngày thí nghiệm dự kiến`,
    });
  }
  return out;
}

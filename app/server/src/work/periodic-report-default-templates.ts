// M25-4 (docs/58 mục B.5 (b), kiểm thử B.9 số 6; PL-71 CHUA-DOI-CHIEU):
// Mẫu báo cáo định kỳ mặc định "Báo cáo tuần của dự án" nạp sẵn ở trạng thái TẮT (enabled = false), quản trị bật.
// - Đối tượng: DU_AN, chu kỳ: TUAN, hạn mặc định thứ Sáu 17:00.
// - Áp cho: chỉ huy trưởng các dự án đang thi công (giaiDoanDuAn: ['THI_CONG'], vaiTroLap: 'CHI_HUY_TRUONG').
// - Người nhận: giám đốc dự án (quyTac: ['GIAM_DOC_DU_AN']).
// - Các phần: (1) BAO_CAO_DUNG_SAN trỏ tới `TUAN_DU_AN`; (2) VIET_TAY "Khó khăn, kiến nghị"; (3) KE_HOACH_KY_SAU.
// - Idempotent: nếu mã mẫu đã tồn tại thì không ghi đè (giữ nguyên mọi chỉnh sửa của quản trị).

import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CONSTRUCTION_PHASE_CODE } from '../projects/setup.js';
import { WEEKLY_PROJECT_REPORT_CODE } from '../reports/catalog/weekly-project.report.js';

export const DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE = 'BAO_CAO_TUAN_DU_AN';

export const DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF = {
  code: DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE,
  name: 'Báo cáo tuần của dự án',
  subjectType: 'DU_AN' as const,
  cycle: 'TUAN' as const,
  dueDay: 5,
  dueTime: '17:00',
  reviewWaitDays: 3,
  appliesTo: {
    giaiDoanDuAn: [CONSTRUCTION_PHASE_CODE],
    vaiTroLap: 'CHI_HUY_TRUONG',
  },
  recipients: {
    quyTac: ['GIAM_DOC_DU_AN'],
  },
  enabled: false,
  sections: [
    {
      sortOrder: 0,
      kind: 'BAO_CAO_DUNG_SAN' as const,
      title: 'Tổng hợp thi công tuần của dự án',
      prompt: 'Số liệu tự động lấy từ báo cáo dựng sẵn TUAN_DU_AN theo đúng tuần của kỳ báo cáo (không dùng AI).',
      required: false,
      config: { maBaoCao: WEEKLY_PROJECT_REPORT_CODE },
    },
    {
      sortOrder: 1,
      kind: 'VIET_TAY' as const,
      title: 'Khó khăn, kiến nghị',
      prompt: 'Ghi nhận các vướng mắc thực tế về mặt bằng, thiết kế, vật tư, nhân lực, thời tiết và kiến nghị giải quyết.',
      required: false,
      config: null,
    },
    {
      sortOrder: 2,
      kind: 'KE_HOACH_KY_SAU' as const,
      title: 'Kế hoạch kỳ sau',
      prompt: 'Các đầu việc trọng tâm triển khai trong tuần tới.',
      required: false,
      config: null,
    },
  ],
} as const;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

/**
 * Đảm bảo mẫu mặc định "Báo cáo tuần của dự án" đã được nạp ở trạng thái TẮT.
 * An toàn khi gọi song song từ nhiều yêu cầu hoặc nhiều tệp kiểm thử.
 */
export async function ensureDefaultWeeklyProjectTemplate(prisma: PrismaService): Promise<string> {
  const existing = await prisma.reportTemplate.findUnique({
    where: { code: DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE },
    select: { id: true },
  });
  if (existing) return existing.id;

  try {
    const created = await prisma.reportTemplate.create({
      data: {
        code: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.code,
        name: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.name,
        subjectType: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.subjectType,
        cycle: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.cycle,
        dueDay: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.dueDay,
        dueTime: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.dueTime,
        reviewWaitDays: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.reviewWaitDays,
        appliesTo: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.appliesTo as unknown as Prisma.InputJsonValue,
        recipients: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.recipients as unknown as Prisma.InputJsonValue,
        enabled: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.enabled,
        createdById: null,
        sections: {
          create: DEFAULT_WEEKLY_PROJECT_TEMPLATE_DEF.sections.map((s) => ({
            sortOrder: s.sortOrder,
            kind: s.kind,
            title: s.title,
            prompt: s.prompt,
            required: s.required,
            config: s.config ? (s.config as unknown as Prisma.InputJsonValue) : undefined,
          })),
        },
      },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await prisma.reportTemplate.findUniqueOrThrow({
        where: { code: DEFAULT_WEEKLY_PROJECT_TEMPLATE_CODE },
        select: { id: true },
      });
      return raced.id;
    }
    throw error;
  }
}

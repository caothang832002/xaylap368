// docs/40 mục 4.8, 6.5 — bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng) và cấu hình mốc nhắc.
// docs/41 mục 3 — nhật ký thi công gửi quá số ngày cấu hình (mặc định 3) mà chưa xác nhận cũng vào bảng này.
// docs/44 mục 3 (M5-2) — hạn thanh toán của các khoản còn phải thu, phải trả (nhắc trước hạn theo mốc cấu hình, sau hạn luôn
// nhắc) và nghĩa vụ lập hóa đơn còn chờ lập (PL-10, chỉ cảnh báo). Hai loại này CHỈ hiện với người có quyền xem dòng tiền ở dự
// án đó (chỉ huy trưởng không thấy công nợ).
// docs/46 (M10-1) — đề trình, hỏi đáp kỹ thuật chờ trả lời và tồn tại hiện trường chưa sửa: nhắc trước hạn theo cấu hình
// "hien-truong.cau-hinh", quá hạn luôn nhắc.
// docs/46 mục M7 (M7-1) — TRUNG TÂM NHẮC HẠN: thêm bảo hiểm (PL-12), kiểm định thiết bị (PL-11), bảo hành và yêu cầu sửa chữa bảo hành
// (PL-19), tồn tại của biên bản nghiệm thu đạt có điều kiện; lọc theo dự án và loại; bảng đếm theo loại; mỗi mục có `khoa` theo mốc
// để lớp gửi nhắc (M7-2) không gửi trùng trong cùng một mốc.
// Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem.
import { Body, Controller, ForbiddenException, Get, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { cashflowConfig, contractDebt } from '../cashflow/debt-queries.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { reminderKey } from '../deadlines/deadlines-calc.js';
import { deadlineReminders } from '../deadlines/deadlines-queries.js';
import { fieldworkReminders } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { confirmationDueDate, DEFAULT_DIARY_CONFIRM_DAYS, DIARY_CONFIRM_SETTING_KEY } from '../diary/diary-progress.js';
import { daysBetween, DEFAULT_REMINDER_DAYS, effectiveGuaranteeStatus, REMINDER_SETTING_KEY, reminderLevel, type ReminderLevel } from './reminders.js';

const GUARANTEE_LABELS: Record<string, string> = {
  DU_THAU: 'dự thầu',
  THUC_HIEN_HD: 'thực hiện hợp đồng',
  TAM_UNG: 'tạm ứng',
  BAO_HANH: 'bảo hành',
};
const ROLE_LABELS: Record<string, string> = {
  CHI_HUY_TRUONG: 'chỉ huy trưởng',
  PHU_TRACH_AN_TOAN: 'phụ trách an toàn',
  PHU_TRACH_KY_THUAT: 'phụ trách kỹ thuật',
  PHU_TRACH_CHAT_LUONG: 'phụ trách chất lượng',
  KHAC: 'nhân sự chủ chốt',
};

/** Các loại mục của trung tâm nhắc hạn (docs/46 mục M7). */
export const REMINDER_KINDS = ['BAO_LANH', 'CHUNG_CHI', 'BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'SUA_CHUA_BAO_HANH', 'NHAT_KY', 'TON_TAI_NGHIEM_THU', 'DE_TRINH', 'HOI_DAP', 'TON_TAI', 'THANH_TOAN', 'HOA_DON'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

const ThresholdsInput = z.object({
  mocNgay: z.array(z.number().int().min(1).max(365)).min(1).max(10),
  /** Số ngày chờ xác nhận nhật ký trước khi nhắc (docs/41 mục 3); bỏ trống = giữ như đang có. */
  nhatKyChoXacNhanNgay: z.number().int().min(1).max(60).optional(),
});

export async function diaryConfirmDays(prisma: PrismaService): Promise<number> {
  const setting = await prisma.appSetting.findUnique({ where: { key: DIARY_CONFIRM_SETTING_KEY } });
  return typeof setting?.value === 'number' && setting.value >= 1 ? setting.value : DEFAULT_DIARY_CONFIRM_DAYS;
}

export async function reminderThresholds(prisma: PrismaService): Promise<number[]> {
  const setting = await prisma.appSetting.findUnique({ where: { key: REMINDER_SETTING_KEY } });
  const value = setting?.value as number[] | undefined;
  return Array.isArray(value) && value.length ? value : [...DEFAULT_REMINDER_DAYS];
}

@Controller()
export class RemindersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('nhac-han')
  async board(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string, @Query('duAnId') duAnId?: string, @Query('loai') loai?: string) {
    const at = ngay ? parseInput(zDate, ngay) : today();
    const thresholds = await reminderThresholds(this.prisma);
    const scoped = this.prisma.forUser(me);
    const guarantees = await scoped.guarantee.findMany({
      where: { status: 'HIEU_LUC' },
      include: { bank: { select: { name: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    const people = await scoped.keyPersonnel.findMany({ where: { certExpiry: { not: null } }, orderBy: { certExpiry: 'asc' } });
    const confirmDays = await diaryConfirmDays(this.prisma);
    const waiting = await scoped.siteDiary.findMany({ where: { status: 'CHO_XAC_NHAN', submittedAt: { not: null } }, select: { id: true, projectId: true, date: true, submittedAt: true } });
    const all: { loai: ReminderKind; id: string; duAnId: string; moTa: string; hetHan: Date; muc: ReminderLevel }[] = [
      // M7-1 (docs/46 mục M7): bảo hiểm, kiểm định, bảo hành, sửa chữa bảo hành, tồn tại nghiệm thu.
      ...(await deadlineReminders(this.prisma, me, at, thresholds)),
      ...(await this.cashflowItems(me, at)),
      // M10-1 (docs/46): đề trình, hỏi đáp chờ trả lời và tồn tại chưa sửa đến gần hoặc quá hạn.
      ...(await fieldworkReminders(this.prisma, me, at)),
      ...waiting.flatMap((d) => {
        const due = confirmationDueDate(d.submittedAt!, at, confirmDays);
        if (!due) return [];
        const ngay = d.date.toISOString().slice(0, 10).split('-').reverse().join('/');
        return [{ loai: 'NHAT_KY' as const, id: d.id, duAnId: d.projectId, moTa: `Nhật ký thi công ngày ${ngay} chưa được xác nhận`, hetHan: due, muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, due) } }];
      }),
      ...guarantees
        .filter((g) => effectiveGuaranteeStatus(g, at) !== 'DA_THU_HOI')
        .map((g) => ({
          loai: 'BAO_LANH' as const,
          id: g.id,
          duAnId: g.projectId,
          moTa: `Bảo lãnh ${GUARANTEE_LABELS[g.type] ?? g.type} số ${g.letterNumber} (${g.bank.name})`,
          hetHan: g.expiryDate,
          muc: reminderLevel(g.expiryDate, at, thresholds),
        })),
      ...people.map((p) => ({
        loai: 'CHUNG_CHI' as const,
        id: p.id,
        duAnId: p.projectId,
        moTa: `Chứng chỉ hành nghề của ${p.personName} (${ROLE_LABELS[p.role] ?? p.role})`,
        hetHan: p.certExpiry!,
        muc: reminderLevel(p.certExpiry!, at, thresholds),
      })),
    ];
    const kinds = (loai ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const items = all
      .filter((i): i is typeof i & { muc: NonNullable<ReminderLevel> } => i.muc !== null)
      .filter((i) => (!duAnId || i.duAnId === duAnId) && (kinds.length === 0 || kinds.includes(i.loai)))
      // Mỗi mục chỉ ra một dòng ở một thời điểm; `khoa` giống nhau khi cùng mục, cùng mốc (TC: không nhắc trùng trong cùng mốc).
      .map((i) => ({ ...i, khoa: reminderKey(i.loai, i.id, i.muc) }));
    items.sort((a, b) => a.hetHan.getTime() - b.hetHan.getTime());
    const theoLoai: Partial<Record<ReminderKind, { quaHan: number; sapDenHan: number }>> = {};
    for (const i of items) {
      const row = (theoLoai[i.loai] ??= { quaHan: 0, sapDenHan: 0 });
      if (i.muc.kind === 'QUA_HAN') row.quaHan += 1;
      else row.sapDenHan += 1;
    }
    const quaHan = items.filter((i) => i.muc.kind === 'QUA_HAN').length;
    return { ngay: at, mocNgay: thresholds, nhatKyChoXacNhanNgay: confirmDays, cacLoai: REMINDER_KINDS, tongHop: { tong: items.length, quaHan, sapDenHan: items.length - quaHan, theoLoai }, muc: items };
  }

  /** M5-2 (docs/44 mục 3): khoản còn phải thu, phải trả đến gần hoặc quá hạn thanh toán; nghĩa vụ lập hóa đơn còn chờ lập. */
  private async cashflowItems(me: UserContext, at: Date) {
    const allowed = projectsWith(me, 'DONG_TIEN_XEM');
    if (allowed !== 'ALL' && allowed.size === 0) return [];
    const scoped = this.prisma.forUser(me);
    const config = await cashflowConfig(this.prisma);
    const out = outputContextFor(me);
    const inScope = allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } };
    const money = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const items: { loai: 'THANH_TOAN' | 'HOA_DON'; id: string; duAnId: string; moTa: string; hetHan: Date; muc: ReminderLevel }[] = [];
    const contracts = await scoped.contract.findMany({ where: { ...inScope, OR: [{ paymentPeriods: { some: { status: { notIn: ['NHAP', 'HUY'] } } } }, { id: { in: (await scoped.invoice.findMany({ where: { ...inScope, cancelledAt: null }, select: { contractId: true }, distinct: ['contractId'] })).map((i) => i.contractId) } }] } });
    for (const contract of contracts) {
      if (!inProjectSet(allowed, contract.projectId) || !canSeeContractPriceTotals(out, contract)) continue;
      const debt = await contractDebt(scoped, this.prisma, contract, config, at);
      for (const k of debt.khoan) {
        if (k.conLai <= 0n || !k.hanThanhToan) continue;
        items.push({ loai: 'THANH_TOAN', id: k.id, duAnId: contract.projectId, moTa: `${debt.loaiCongNo === 'PHAI_THU' ? 'Còn phải thu' : 'Còn phải trả'} ${money(k.conLai)} đồng — hợp đồng ${contract.number}, ${k.nhan}`, hetHan: k.hanThanhToan, muc: reminderLevel(k.hanThanhToan, at, config.nhacTruocNgay) });
      }
    }
    const obligations = await scoped.invoiceObligation.findMany({ where: { ...inScope, status: 'CHO_LAP', supersededAt: null, dueDate: { not: null } } });
    const numbers = new Map((await scoped.contract.findMany({ where: { id: { in: [...new Set(obligations.map((o) => o.contractId))] } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    for (const o of obligations) {
      if (!inProjectSet(allowed, o.projectId)) continue;
      const ngay = o.arisenDate.toISOString().slice(0, 10).split('-').reverse().join('/');
      items.push({ loai: 'HOA_DON', id: o.id, duAnId: o.projectId, moTa: `Chưa lập hóa đơn cho giá trị nghiệm thu ngày ${ngay} — hợp đồng ${numbers.get(o.contractId) ?? ''} (chỉ cảnh báo)`, hetHan: o.dueDate!, muc: reminderLevel(o.dueDate!, at, config.nhacTruocNgay) });
    }
    return items;
  }

  @Get('cau-hinh/nhac-han')
  async getThresholds() {
    return { mocNgay: await reminderThresholds(this.prisma), nhatKyChoXacNhanNgay: await diaryConfirmDays(this.prisma) };
  }

  @Put('cau-hinh/nhac-han')
  async setThresholds(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình nhắc hạn.');
    const { mocNgay, nhatKyChoXacNhanNgay } = parseInput(ThresholdsInput, body);
    if (nhatKyChoXacNhanNgay !== undefined) {
      const days = await this.prisma.appSetting.upsert({ where: { key: DIARY_CONFIRM_SETTING_KEY }, create: { key: DIARY_CONFIRM_SETTING_KEY, value: nhatKyChoXacNhanNgay }, update: { value: nhatKyChoXacNhanNgay } });
      await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DIARY_CONFIRM_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: days });
    }
    const value = [...new Set(mocNgay)].sort((a, b) => b - a);
    const saved = await this.prisma.appSetting.upsert({ where: { key: REMINDER_SETTING_KEY }, create: { key: REMINDER_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: REMINDER_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return { mocNgay: value, nhatKyChoXacNhanNgay: await diaryConfirmDays(this.prisma) };
  }
}

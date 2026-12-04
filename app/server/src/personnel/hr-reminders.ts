// M19-1 (docs/52 mục 4.1, 6.9): nhắc loại NHAN_SU ở trung tâm nhắc hạn — nhân viên đã nghỉ (`DA_NGHI`) mà tài khoản phần mềm
// vẫn hoạt động. Phần mềm KHÔNG tự khóa: quản trị khóa và gỡ vai trò (ghi nhật ký DOI_QUYEN như M8-2).
// Người nhận: người có NGUOI_DUNG_QUAN_LY ở vai trò toàn công ty. Hồ sơ không thuộc dự án → `duAnId: null`.
// M19-2 (docs/52 mục 4.2, 6.9): nhắc hợp đồng lao động cho người có HOP_DONG_LD_SUA (toàn công ty): hợp đồng có thời hạn sắp hết
// (báo trước theo nhanSu.baoTruocHetHanNgay), đã hết mà nhân viên vẫn CHINH_THUC, thử việc sắp kết thúc hoặc đã qua mà nhân viên còn
// THU_VIEC (báo trước theo nhanSu.baoTruocHetThuViecNgay), nhân viên đang làm mà không có hợp đồng hiệu lực hôm nay.
// "Còn chấm công" (docs/52 mục 4.2) cần chấm công văn phòng M19-4 — chưa xét ở đây.
// Các nhắc NHAN_SU khác (chứng chỉ, đơn nghỉ, bảng công) thêm ở M19-4, M19-7.
// M19-7 (docs/52 mục 4.7): chứng chỉ sắp hết hạn (báo trước nhanSu.baoTruocHetHanChungChiNgay) và đã hết hạn của nhân viên đang làm —
// nhắc chính nhân viên (có tài khoản), quản lý trực tiếp và phòng nhân sự (NHAN_SU_HO_SO_SUA toàn công ty). Nhắc chỉ huy trưởng, giám đốc
// dự án theo chứng chỉ của nhân sự chủ chốt đã nối hồ sơ: việc M19-7b.
// M19-7b (docs/52 mục 4.7): nhân sự chủ chốt (KeyPersonnel) đã nối hồ sơ nhân viên — nhắc loại CHUNG_CHI theo chứng chỉ hành nghề
// (loại có cờ hanhNghe) ở hồ sơ, gửi chỉ huy trưởng và giám đốc dự án của dự án đó (vai trò theo dự án hoặc toàn công ty), thay cho
// nhắc theo cột certExpiry của dòng KeyPersonnel. Dòng chưa nối vẫn nhắc theo certExpiry như cũ (reminder-center.service.ts).
import type { Role } from '../generated/prisma/enums.js';
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween, reminderLevel, type ReminderLevel } from '../reminders/reminders.js';
import { nhanSuConfig } from './hr-config.js';
import { contractEnd, termsAt } from './labor-contract-calc.js';

const MAX_ITEMS = 500;

type HrReminder = { loai: 'NHAN_SU'; id: string; khoaId: string; duAnId: string | null; moTa: string; hetHan: Date; muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number } };

export async function hrReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<HrReminder[]> {
  return [...(await accountReminders(prisma, me, at)), ...(await laborContractReminders(prisma, me, at)), ...(await certificateReminders(prisma, me, at))];
}

async function accountReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<HrReminder[]> {
  if (me.external || !can(me, 'NGUOI_DUNG_QUAN_LY', null)) return [];
  const rows = await prisma.employee.findMany({
    where: { status: 'DA_NGHI', user: { active: true } },
    select: { id: true, code: true, fullName: true, leaveDate: true, updatedAt: true, user: { select: { username: true } } },
    orderBy: { leaveDate: 'asc' },
    take: MAX_ITEMS,
  });
  return rows.map((r) => {
    const since = r.leaveDate ?? r.updatedAt;
    return {
      loai: 'NHAN_SU' as const,
      id: r.id,
      khoaId: `${r.id}:tai-khoan`,
      duAnId: null as string | null,
      moTa: `${r.fullName} (${r.code}) đã nghỉ việc nhưng tài khoản ${r.user?.username ?? ''} vẫn hoạt động — khóa tài khoản và gỡ vai trò`,
      hetHan: since,
      muc: { kind: 'QUA_HAN' as const, daysLeft: Math.min(0, daysBetween(at, since)) },
    };
  });
}

const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** M19-2: nhắc hợp đồng lao động, thử việc, nhân viên đang làm mà không có hợp đồng hiệu lực. */
export async function laborContractReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<HrReminder[]> {
  if (me.external || !can(me, 'HOP_DONG_LD_SUA', null)) return [];
  const cfg = await nhanSuConfig(prisma);
  const contracts = await prisma.laborContract.findMany({
    where: { status: { in: ['NHAP', 'HIEU_LUC'] }, employee: { status: { in: ['THU_VIEC', 'CHINH_THUC'] } } },
    include: { amendments: true, employee: { select: { id: true, code: true, fullName: true, status: true } } },
    take: MAX_ITEMS * 4,
  });
  const out: HrReminder[] = [];
  for (const c of contracts) {
    const who = `${c.employee.fullName} (${c.employee.code})`;
    if (c.status === 'HIEU_LUC') {
      const end = contractEnd(c, c.amendments);
      if (end) {
        const left = daysBetween(at, end);
        if (left >= 0 && left <= cfg.baoTruocHetHanNgay) {
          out.push({ loai: 'NHAN_SU', id: c.id, khoaId: `${c.id}:het-han`, duAnId: null, moTa: `Hợp đồng lao động ${c.number} của ${who} hết hạn ngày ${fmt(end)} — lập hợp đồng tiếp hoặc chuẩn bị chấm dứt`, hetHan: end, muc: { kind: 'MOC', moc: cfg.baoTruocHetHanNgay, daysLeft: left } });
        } else if (left < 0 && c.employee.status === 'CHINH_THUC') {
          out.push({ loai: 'NHAN_SU', id: c.id, khoaId: `${c.id}:het-han`, duAnId: null, moTa: `Hợp đồng lao động ${c.number} của ${who} đã hết hạn ngày ${fmt(end)} mà nhân viên vẫn chính thức — lập hợp đồng tiếp, đánh dấu hết hạn hoặc cập nhật trạng thái`, hetHan: end, muc: { kind: 'QUA_HAN', daysLeft: left } });
        }
      }
    }
    if (c.probation && c.probationTo && c.employee.status === 'THU_VIEC') {
      const left = daysBetween(at, c.probationTo);
      if (left >= 0 && left <= cfg.baoTruocHetThuViecNgay) {
        out.push({ loai: 'NHAN_SU', id: c.id, khoaId: `${c.id}:thu-viec`, duAnId: null, moTa: `Thử việc của ${who} kết thúc ngày ${fmt(c.probationTo)} — đánh giá, chuyển chính thức hoặc chấm dứt`, hetHan: c.probationTo, muc: { kind: 'MOC', moc: cfg.baoTruocHetThuViecNgay, daysLeft: left } });
      } else if (left < 0) {
        out.push({ loai: 'NHAN_SU', id: c.id, khoaId: `${c.id}:thu-viec`, duAnId: null, moTa: `Thử việc của ${who} đã kết thúc ngày ${fmt(c.probationTo)} mà nhân viên vẫn ở trạng thái thử việc`, hetHan: c.probationTo, muc: { kind: 'QUA_HAN', daysLeft: left } });
      }
    }
  }
  // Nhân viên đang làm (thử việc, chính thức; đã đến ngày vào) mà hôm nay không có hợp đồng hiệu lực.
  const working = await prisma.employee.findMany({
    where: { status: { in: ['THU_VIEC', 'CHINH_THUC'] }, OR: [{ joinDate: null }, { joinDate: { lte: at } }] },
    select: { id: true, code: true, fullName: true, joinDate: true, createdAt: true, laborContracts: { where: { status: 'HIEU_LUC' }, include: { amendments: true } } },
    orderBy: { createdAt: 'desc' },
    take: MAX_ITEMS * 4,
  });
  for (const e of working) {
    if (e.laborContracts.some((c) => termsAt(c, c.amendments, at) !== null)) continue;
    const since = e.joinDate ?? e.createdAt;
    out.push({ loai: 'NHAN_SU', id: e.id, khoaId: `${e.id}:khong-hop-dong`, duAnId: null, moTa: `${e.fullName} (${e.code}) đang làm việc nhưng không có hợp đồng lao động hiệu lực hôm nay`, hetHan: since, muc: { kind: 'QUA_HAN', daysLeft: Math.min(0, daysBetween(at, since)) } });
  }
  return out.slice(0, MAX_ITEMS);
}

/** M19-7: chứng chỉ sắp hết hạn, đã hết hạn (mỗi chứng chỉ một nhắc). */
export async function certificateReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<HrReminder[]> {
  if (me.external) return [];
  const cfg = await nhanSuConfig(prisma);
  const hr = can(me, 'NHAN_SU_HO_SO_SUA', null);
  const until = new Date(at.getTime() + cfg.baoTruocHetHanChungChiNgay * 86_400_000);
  const scope = hr ? {} : { OR: [{ userId: me.userId }, { manager: { userId: me.userId } }] };
  const rows = await prisma.employeeCertificate.findMany({
    where: { expiryDate: { not: null, lte: until }, employeeId: { not: null }, employee: { status: { in: ['THU_VIEC', 'CHINH_THUC', 'TAM_NGHI'] }, ...scope } },
    select: { id: true, certType: true, number: true, expiryDate: true, employee: { select: { code: true, fullName: true } } },
    orderBy: { expiryDate: 'asc' },
    take: MAX_ITEMS,
  });
  return rows.map((c) => {
    const end = c.expiryDate!;
    const left = daysBetween(at, end);
    const name = cfg.loaiChungChi.find((t) => t.ma === c.certType)?.ten ?? c.certType;
    const what = `${name}${c.number ? ` số ${c.number}` : ''} của ${c.employee?.fullName ?? ''} (${c.employee?.code ?? ''})`;
    return left >= 0
      ? { loai: 'NHAN_SU' as const, id: c.id, khoaId: `${c.id}:chung-chi`, duAnId: null, moTa: `${what} hết hạn ngày ${fmt(end)} — gia hạn hoặc thi lại`, hetHan: end, muc: { kind: 'MOC' as const, moc: cfg.baoTruocHetHanChungChiNgay, daysLeft: left } }
      : { loai: 'NHAN_SU' as const, id: c.id, khoaId: `${c.id}:chung-chi`, duAnId: null, moTa: `${what} đã hết hạn ngày ${fmt(end)}`, hetHan: end, muc: { kind: 'QUA_HAN' as const, daysLeft: left } };
  });
}

const KEY_CERT_RECIPIENT_ROLES: readonly Role[] = ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN'];

/** M19-7b: chứng chỉ hành nghề ở hồ sơ của nhân sự chủ chốt đã nối — nhắc chỉ huy trưởng, giám đốc dự án của dự án đó. */
export async function keyPersonnelCertificateReminders(prisma: PrismaService, me: UserContext, at: Date, thresholds: readonly number[]) {
  if (me.external) return [];
  const mine = me.roles.filter((r) => KEY_CERT_RECIPIENT_ROLES.includes(r.role));
  if (!mine.length) return [];
  const companyWide = mine.some((r) => r.projectId === null);
  const projectIds = [...new Set(mine.map((r) => r.projectId).filter((v): v is string => Boolean(v)))];
  const cfg = await nhanSuConfig(prisma);
  const practiceTypes = cfg.loaiChungChi.filter((t) => t.hanhNghe).map((t) => t.ma);
  if (!practiceTypes.length) return [];
  const people = await prisma.keyPersonnel.findMany({
    where: { employeeId: { not: null }, personalDataErasedAt: null, ...(companyWide ? {} : { projectId: { in: projectIds } }) },
    select: { id: true, projectId: true, role: true, personName: true, employeeId: true },
    take: MAX_ITEMS,
  });
  if (!people.length) return [];
  const certs = await prisma.employeeCertificate.findMany({
    where: { employeeId: { in: [...new Set(people.map((p) => p.employeeId!))] }, certType: { in: practiceTypes }, expiryDate: { not: null } },
    select: { id: true, employeeId: true, certType: true, number: true, grade: true, expiryDate: true },
  });
  const out: { loai: 'CHUNG_CHI'; id: string; khoaId: string; duAnId: string; moTa: string; hetHan: Date; muc: NonNullable<ReminderLevel> }[] = [];
  for (const p of people) {
    // Nhiều chứng chỉ hành nghề: nhắc chứng chỉ còn hạn xa nhất (người đã gia hạn thì không nhắc chứng chỉ cũ).
    const own = certs.filter((c) => c.employeeId === p.employeeId).sort((a, b) => b.expiryDate!.getTime() - a.expiryDate!.getTime());
    const latest = own[0];
    if (!latest) continue;
    const muc = reminderLevel(latest.expiryDate!, at, thresholds);
    if (!muc) continue;
    const name = cfg.loaiChungChi.find((t) => t.ma === latest.certType)?.ten ?? latest.certType;
    out.push({
      loai: 'CHUNG_CHI',
      id: p.id,
      khoaId: `${p.id}:${latest.id}`,
      duAnId: p.projectId,
      moTa: `${name}${latest.grade ? ` hạng ${latest.grade}` : ''}${latest.number ? ` số ${latest.number}` : ''} của ${p.personName} (nhân sự chủ chốt, theo hồ sơ nhân viên)`,
      hetHan: latest.expiryDate!,
      muc,
    });
  }
  return out;
}

// M23-1 (docs/56 mục 3.7): nhắc hạn loại AN_TOAN — khung. Ở việc này chỉ có một nguồn: tài liệu an toàn bắt buộc chưa có bản đã duyệt
// (chỉ khi 368 đã đánh dấu loại bắt buộc trong cấu hình `anToan`; mặc định chưa loại nào bắt buộc nên không có dòng nào).
// M23-6b thêm thẻ, chứng chỉ an toàn sắp hết hạn và người đến chu kỳ huấn luyện lại (safety-training-reminders.ts).
// Người nhận: người có AN_TOAN_TAI_LIEU_SUA của dự án (lập, duyệt được tài liệu). Tài khoản ngoài không nhận.
// M23-3b thêm nguồn giấy phép quá giờ chưa đóng. M23-4 thêm lượt kiểm tra quá hạn (người được giao — người dùng hoặc vai trò; kế hoạch
// chưa giao ai thì người có KIEM_TRA_AN_TOAN_LAP) và tồn tại nghiêm trọng sinh từ kiểm tra còn mở (người phụ trách an toàn của dự án,
// chỉ huy trưởng — "báo ngay", gợi ý lập lệnh dừng, không tự lập). Các nguồn khác của mục 3.7 (lượt kiểm tra quá hạn, thẻ an toàn sắp hết hạn, sự cố chưa tiếp nhận, nghĩa vụ báo
// cáo) thêm ở M23-2…M23-6 vào hàm này. M23-5 thêm sự cố chưa tiếp nhận quá 24 giờ và nghĩa vụ báo cáo sắp hạn/quá hạn (người có SU_CO_XU_LY).
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { safetyConfig, type SafetyConfig } from './safety-config.js';
import { overdueRounds } from './safety-inspection-calc.js';
import { hasRoleAt } from './safety-jha-calc.js';
import { expirePermits } from './safety-permit-jobs.js';
import { keyPersonActiveOn } from './safety-config.js';
import { trainingReminders } from './safety-training-reminders.js';

export interface SafetyReminderItem {
  loai: 'AN_TOAN';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number };
}

/** `config` chỉ truyền khi kiểm thử (không đổi cấu hình dùng chung của cơ sở dữ liệu); mặc định đọc `anToan`. */
export async function safetyReminders(prisma: PrismaService, me: UserContext, at: Date, config?: SafetyConfig): Promise<SafetyReminderItem[]> {
  if (me.external) return [];
  const scoped = prisma.forUser(me);
  const items: SafetyReminderItem[] = [];
  const cfg = config ?? (await safetyConfig(prisma));
  const required = cfg.loaiTaiLieu.filter((t) => t.batBuoc);
  if (required.length) {
    const projects = (await scoped.project.findMany({ select: { id: true, code: true } })).filter((p) => can(me, 'AN_TOAN_TAI_LIEU_SUA', p.id));
    const approved = projects.length
      ? await scoped.safetyDocument.findMany({
          where: { projectId: { in: projects.map((p) => p.id) }, status: 'DA_DUYET', docType: { in: required.map((t) => t.ma) } },
          select: { projectId: true, docType: true },
        })
      : [];
    const has = new Set(approved.map((d) => `${d.projectId}|${d.docType}`));
    for (const p of projects) {
      for (const t of required) {
        if (has.has(`${p.id}|${t.ma}`)) continue;
        items.push({ loai: 'AN_TOAN', id: p.id, khoaId: `tai-lieu:${p.id}:${t.ma}`, duAnId: p.id, moTa: `Dự án ${p.code}: chưa có bản đã duyệt của tài liệu an toàn bắt buộc "${t.ten}"`, hetHan: at, muc: { kind: 'QUA_HAN', daysLeft: 0 } });
      }
    }
  }
  // M23-3b (docs/56 mục 3.7, 4.3): giấy phép làm việc quá giờ chưa đóng (HET_HAN) — nhắc người cấp được (GIAY_PHEP_CAP) và người giám sát tại chỗ.
  // Tiến trình 15 phút chuyển trạng thái; ở đây chạy lại phần hết hạn trong phạm vi người xem để nhắc không trễ.
  await expirePermits(scoped, at);
  const expired = await scoped.workPermit.findMany({ where: { status: 'HET_HAN' }, select: { id: true, projectId: true, number: true, location: true, expiredAt: true, supervisorUserId: true } });
  for (const p of expired) {
    if (!can(me, 'GIAY_PHEP_CAP', p.projectId) && p.supervisorUserId !== me.userId) continue;
    items.push({ loai: 'AN_TOAN', id: p.id, khoaId: `giay-phep-het-han:${p.id}`, duAnId: p.projectId, moTa: `Giấy phép làm việc ${p.number} (${p.location}) đã quá giờ hiệu lực mà chưa đóng`, hetHan: p.expiredAt ?? at, muc: { kind: 'QUA_HAN', daysLeft: 0 } });
  }
  // M23-4 (docs/56 mục 3.4, 3.7): lượt kiểm tra quá hạn chưa có phiếu đã gửi.
  const today = new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  const schedules = await scoped.inspectionSchedule.findMany({ where: { status: 'HOAT_DONG', startDate: { lte: today } } });
  const mine = schedules.filter((s) =>
    s.assigneeUserId ? s.assigneeUserId === me.userId : s.assigneeRole ? hasRoleAt(me, [s.assigneeRole], s.projectId) : can(me, 'KIEM_TRA_AN_TOAN_LAP', s.projectId));
  if (mine.length) {
    const done = await scoped.safetyInspection.findMany({ where: { scheduleId: { in: mine.map((s) => s.id) }, status: 'DA_GUI', roundDate: { not: null } }, select: { scheduleId: true, roundDate: true } });
    const doneOf = new Map<string, Set<string>>();
    for (const d of done) {
      const set = doneOf.get(d.scheduleId as string) ?? new Set<string>();
      set.add((d.roundDate as Date).toISOString().slice(0, 10));
      doneOf.set(d.scheduleId as string, set);
    }
    for (const s of mine) {
      for (const r of overdueRounds(s, doneOf.get(s.id) ?? new Set(), today)) {
        const day = r.ngay.toISOString().slice(0, 10);
        const daysLeft = Math.round((r.han.getTime() - today.getTime()) / 86_400_000);
        items.push({ loai: 'AN_TOAN', id: s.id, khoaId: `luot-kiem-tra:${s.id}:${day}`, duAnId: s.projectId, moTa: `Lượt kiểm tra theo mẫu ${s.templateCode} ngày ${day.split('-').reverse().join('/')} đã quá hạn mà chưa có phiếu`, hetHan: r.han, muc: { kind: 'QUA_HAN', daysLeft } });
      }
    }
  }
  // M23-4 (docs/56 mục 4.4): mục nghiêm trọng không đạt → tồn tại nghiêm trọng còn mở: báo người phụ trách an toàn và chỉ huy trưởng.
  const serious = await scoped.siteIssue.findMany({ where: { sourceType: 'KIEM_TRA_AN_TOAN', severity: 'NGHIEM_TRONG', status: 'MO' }, select: { id: true, projectId: true, number: true, title: true, dueDate: true } });
  if (serious.length) {
    const officers = await scoped.keyPersonnel.findMany({ where: { projectId: { in: [...new Set(serious.map((i) => i.projectId))] }, role: 'PHU_TRACH_AN_TOAN', userId: me.userId }, select: { projectId: true, fromDate: true, toDate: true } });
    const officerOf = new Set(officers.filter((o) => keyPersonActiveOn(o, today)).map((o) => o.projectId));
    for (const i of serious) {
      if (!officerOf.has(i.projectId) && !hasRoleAt(me, ['CHI_HUY_TRUONG'], i.projectId)) continue;
      const daysLeft = Math.round((i.dueDate.getTime() - today.getTime()) / 86_400_000);
      items.push({ loai: 'AN_TOAN', id: i.id, khoaId: `kiem-tra-nghiem-trong:${i.id}`, duAnId: i.projectId, moTa: `Kiểm tra an toàn có mục nghiêm trọng không đạt — tồn tại ${i.number}: ${i.title}. Cân nhắc lập lệnh dừng.`, hetHan: i.dueDate, muc: { kind: 'QUA_HAN', daysLeft } });
    }
  }
  // M23-5 (docs/56 mục 3.7): sự cố chưa tiếp nhận quá 24 giờ — người có SU_CO_XU_LY của dự án.
  const pending = await scoped.safetyEvent.findMany({ where: { status: 'MOI', reportedAt: { lt: new Date(at.getTime() - 24 * 3600_000) } }, select: { id: true, projectId: true, number: true, reportedAt: true } });
  for (const e of pending) {
    if (!can(me, 'SU_CO_XU_LY', e.projectId)) continue;
    items.push({ loai: 'AN_TOAN', id: e.id, khoaId: `su-co-chua-tiep-nhan:${e.id}`, duAnId: e.projectId, moTa: `Sự cố ${e.number} đã báo quá 24 giờ mà chưa tiếp nhận`, hetHan: new Date(e.reportedAt.getTime() + 24 * 3600_000), muc: { kind: 'QUA_HAN', daysLeft: 0 } });
  }
  // M23-5: nghĩa vụ báo cáo chưa làm, còn dưới 24 giờ hoặc đã quá hạn (chỉ khi pháp chế đã nhập tham số PL-69 — không có tham số thì không có dòng).
  const obligations = await scoped.safetyEventObligation.findMany({ where: { doneAt: null, dueAt: { not: null, lt: new Date(at.getTime() + 24 * 3600_000) } }, select: { id: true, projectId: true, name: true, dueAt: true, eventId: true } });
  if (obligations.length) {
    const events = await scoped.safetyEvent.findMany({ where: { id: { in: [...new Set(obligations.map((o) => o.eventId))] }, status: { notIn: ['HUY'] } }, select: { id: true, number: true } });
    const numberOf = new Map(events.map((e) => [e.id, e.number]));
    for (const o of obligations) {
      if (!numberOf.has(o.eventId) || !can(me, 'SU_CO_XU_LY', o.projectId)) continue;
      const due = o.dueAt as Date;
      const daysLeft = Math.round((vnDayOf(due).getTime() - today.getTime()) / 86_400_000);
      items.push({ loai: 'AN_TOAN', id: o.id, khoaId: `nghia-vu-bao-cao:${o.id}`, duAnId: o.projectId, moTa: `Sự cố ${numberOf.get(o.eventId)}: nghĩa vụ "${o.name}" ${due < at ? 'đã quá hạn' : 'sắp đến hạn'} mà chưa ghi đã làm`, hetHan: due, muc: { kind: 'QUA_HAN', daysLeft } });
    }
  }
  // M23-6b (docs/56 mục 3.7): thẻ, chứng chỉ an toàn sắp hết hạn của người đang được điều động; người đến chu kỳ huấn luyện lại.
  items.push(...(await trainingReminders(prisma, me, at, cfg)));
  return items;
}

function vnDayOf(at: Date): Date {
  return new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

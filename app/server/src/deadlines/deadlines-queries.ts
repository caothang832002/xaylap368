// M7-1 (docs/46 mục M7): truy vấn dùng chung của bảo hiểm, kiểm định, bảo hành — cấu hình, mục nhắc hạn, điều kiện PL-19.
import { ConflictException } from '@nestjs/common';
import { inProjectSet, visibleProjects, type UserContext } from '../access/user-context.js';
import { dueLevel } from '../fieldwork/fieldwork-calc.js';
import { fieldworkConfig } from '../fieldwork/fieldwork-queries.js';
import type { LegalRulesService } from '../legal/legal-rules.service.js';
import { blocks, checkResult, type RuleCheck } from '../legal/rules.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { reminderLevel, type ReminderLevel } from '../reminders/reminders.js';
import { DEADLINES_SETTING_KEY, deadlinesConfigFrom, latestInspections, warrantyReleaseState, type DeadlinesConfig } from './deadlines-calc.js';

export const PL19_RULE_CODE = 'PL-19-XAC-NHAN-BAO-HANH';

export async function deadlinesConfig(prisma: PrismaService): Promise<DeadlinesConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: DEADLINES_SETTING_KEY } });
  return deadlinesConfigFrom(setting?.value);
}

const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

export interface DeadlineReminder {
  loai: 'BAO_HIEM' | 'KIEM_DINH' | 'BAO_HANH' | 'SUA_CHUA_BAO_HANH' | 'TON_TAI_NGHIEM_THU';
  id: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: NonNullable<ReminderLevel>;
}

/**
 * Mục nhắc hạn của M7: bảo hiểm sắp hết hạn (PL-12), kiểm định thiết bị sắp hết hạn (PL-11), bảo hành sắp hết hoặc đã hết mà chưa
 * có xác nhận hoàn thành (PL-19), yêu cầu sửa chữa bảo hành chưa xong, tồn tại của biên bản nghiệm thu "đạt có điều kiện".
 * Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem. Mỗi mục ra đúng MỘT dòng nhắc ở một thời điểm.
 */
export async function deadlineReminders(prisma: PrismaService, me: UserContext, at: Date, thresholds: readonly number[]): Promise<DeadlineReminder[]> {
  const scoped = prisma.forUser(me);
  const config = await deadlinesConfig(prisma);
  const items: DeadlineReminder[] = [];
  const push = (loai: DeadlineReminder['loai'], id: string, duAnId: string, moTa: string, hetHan: Date, muc: ReminderLevel) => {
    if (muc) items.push({ loai, id, duAnId, moTa, hetHan, muc });
  };

  // PL-12: hợp đồng bảo hiểm còn trên sổ (chưa kết thúc, chưa hủy).
  for (const p of await scoped.insurancePolicy.findMany({ where: { status: 'HIEU_LUC' } })) {
    push('BAO_HIEM', p.id, p.projectId, `${p.kindName} số ${p.policyNumber} (${p.insurerName}) — bên mua: ${p.obligorName}`, p.endDate, reminderLevel(p.endDate, at, thresholds));
  }

  // PL-11: lần kiểm định đang tính của từng loại kiểm định, thiết bị đang dùng và thuộc diện kiểm định.
  const equipment = await scoped.equipment.findMany({ where: { status: 'DANG_DUNG', requiresInspection: true }, include: { inspections: true } });
  for (const e of equipment) {
    for (const i of latestInspections(e.inspections)) {
      if (i.result !== 'DAT') continue;
      const muc = reminderLevel(i.expiryDate, at, thresholds);
      const suffix = muc?.kind === 'QUA_HAN' ? ' — đã hết hạn, thiết bị không đủ điều kiện sử dụng' : '';
      push('KIEM_DINH', i.id, e.projectId, `Kiểm định ${i.inspectionType} của thiết bị ${e.code} – ${e.name}${suffix}`, i.expiryDate, muc);
    }
  }
  // M13-4 (docs/49 mục 10): máy thi công thuộc diện kiểm định, còn dùng (chưa ngừng, chưa trả). Lần kiểm định đang tính lấy theo mọi
  // dự án của máy; dòng nhắc thuộc dự án ghi lần kiểm định đó và chỉ hiện với người xem được dự án đó (lớp lọc phạm vi).
  const visible = new Set((await scoped.equipmentInspection.findMany({ where: { machineId: { not: null } }, select: { id: true } })).map((i) => i.id));
  if (visible.size) {
    const machines = await prisma.machine.findMany({ where: { requiresInspection: true, status: { notIn: ['NGUNG_DUNG', 'DA_TRA'] } }, include: { inspections: true } });
    for (const m of machines) {
      for (const i of latestInspections(m.inspections)) {
        if (i.result !== 'DAT' || !visible.has(i.id)) continue;
        const muc = reminderLevel(i.expiryDate, at, thresholds);
        const suffix = muc?.kind === 'QUA_HAN' ? ' — đã hết hạn, máy không đủ điều kiện sử dụng' : '';
        push('KIEM_DINH', i.id, i.projectId, `Kiểm định ${i.inspectionType} của máy ${m.code} – ${m.name}${suffix}`, i.expiryDate, muc);
      }
    }
  }

  // PL-19: bảo hành chưa có xác nhận hoàn thành. Hết hạn vẫn nhắc cho đến khi có xác nhận.
  const warranties = await scoped.warranty.findMany({ where: { status: 'DANG_BAO_HANH' } });
  const contractNumbers = new Map((await scoped.contract.findMany({ where: { id: { in: [...new Set(warranties.map((w) => w.contractId))] } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
  for (const w of warranties) {
    const muc = reminderLevel(w.endDate, at, thresholds);
    const text = muc?.kind === 'QUA_HAN'
      ? `Hết thời hạn bảo hành ${w.scope} (hợp đồng ${contractNumbers.get(w.contractId) ?? ''}) nhưng chưa có xác nhận hoàn thành bảo hành — chưa đủ điều kiện hoàn trả tiền giữ lại, giải tỏa bảo lãnh bảo hành`
      : `Sắp hết thời hạn bảo hành ${w.scope} (hợp đồng ${contractNumbers.get(w.contractId) ?? ''})`;
    push('BAO_HANH', w.id, w.projectId, text, w.endDate, muc);
  }
  const claims = await scoped.warrantyClaim.findMany({ where: { status: 'MO' }, include: { warranty: { select: { scope: true } } } });
  for (const c of claims) push('SUA_CHUA_BAO_HANH', c.id, c.projectId, `Yêu cầu sửa chữa bảo hành số ${c.seq} (${c.warranty.scope}) chưa sửa xong: ${c.description}`, c.dueDate, dueLevel(c.dueDate, at, config.nhacSuaChuaTruocNgay));

  // Tồn tại của biên bản nghiệm thu "đạt có điều kiện" đã ký (docs/42; M3-2 để lại cho M7-1): nhắc theo hạn sửa cho đến khi ghi nhận đã sửa.
  const fieldwork = await fieldworkConfig(prisma);
  const records = await scoped.acceptanceRecord.findMany({
    where: { status: 'DA_KY', conclusion: 'DAT_CO_DIEU_KIEN', defectsDueDate: { not: null }, defectsFixedAt: null },
    select: { id: true, projectId: true, number: true, defects: true, defectsDueDate: true },
  });
  const superseded = new Set((await scoped.acceptanceRecord.findMany({ where: { previousVersionId: { in: records.map((r) => r.id) }, status: 'DA_KY' }, select: { previousVersionId: true } })).map((r) => r.previousVersionId));
  for (const r of records) {
    if (superseded.has(r.id)) continue;
    push('TON_TAI_NGHIEM_THU', r.id, r.projectId, `Tồn tại của biên bản nghiệm thu ${r.number} chưa ghi nhận sửa xong: ${(r.defects ?? '').slice(0, 200)}`, r.defectsDueDate!, dueLevel(r.defectsDueDate!, at, fieldwork.nhacTruocNgay));
  }
  return items;
}

/**
 * M23-7 (docs/56 mục 3.7, 10; docs/46 M7): người phụ trách an toàn của dự án (KeyPersonnel PHU_TRACH_AN_TOAN có tài khoản, còn hiệu lực
 * hôm nay) cũng nhận nhắc KIEM_DINH của dự án đó. Người có vai trò ở dự án đã nhận qua lớp lọc phạm vi; hàm này chỉ thêm dự án mà người
 * đó là người phụ trách an toàn nhưng KHÔNG có trong phạm vi xem (chỉ dòng kiểm định thiết bị, máy của đúng dự án đó, cùng mốc nhắc).
 */
export async function safetyOfficerInspectionReminders(prisma: PrismaService, me: UserContext, at: Date, thresholds: readonly number[]): Promise<DeadlineReminder[]> {
  if (me.external) return [];
  const visible = visibleProjects(me);
  if (visible === 'ALL') return [];
  const day = new Date(`${new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  const officers = await prisma.keyPersonnel.findMany({ where: { role: 'PHU_TRACH_AN_TOAN', userId: me.userId }, select: { projectId: true, fromDate: true, toDate: true } });
  const ids = [...new Set(officers.filter((o) => (!o.fromDate || o.fromDate <= day) && (!o.toDate || o.toDate >= day)).map((o) => o.projectId))].filter((id) => !inProjectSet(visible, id));
  if (!ids.length) return [];
  const items: DeadlineReminder[] = [];
  const equipment = await prisma.equipment.findMany({ where: { projectId: { in: ids }, status: 'DANG_DUNG', requiresInspection: true }, include: { inspections: true } });
  for (const e of equipment) {
    for (const i of latestInspections(e.inspections)) {
      if (i.result !== 'DAT') continue;
      const muc = reminderLevel(i.expiryDate, at, thresholds);
      if (!muc) continue;
      const suffix = muc.kind === 'QUA_HAN' ? ' — đã hết hạn, thiết bị không đủ điều kiện sử dụng' : '';
      items.push({ loai: 'KIEM_DINH', id: i.id, duAnId: e.projectId, moTa: `Kiểm định ${i.inspectionType} của thiết bị ${e.code} – ${e.name}${suffix}`, hetHan: i.expiryDate, muc });
    }
  }
  const machines = await prisma.machine.findMany({ where: { requiresInspection: true, status: { notIn: ['NGUNG_DUNG', 'DA_TRA'] }, inspections: { some: { projectId: { in: ids } } } }, include: { inspections: true } });
  for (const m of machines) {
    for (const i of latestInspections(m.inspections)) {
      if (i.result !== 'DAT' || !i.projectId || !ids.includes(i.projectId)) continue;
      const muc = reminderLevel(i.expiryDate, at, thresholds);
      if (!muc) continue;
      const suffix = muc.kind === 'QUA_HAN' ? ' — đã hết hạn, máy không đủ điều kiện sử dụng' : '';
      items.push({ loai: 'KIEM_DINH', id: i.id, duAnId: i.projectId, moTa: `Kiểm định ${i.inspectionType} của máy ${m.code} – ${m.name}${suffix}`, hetHan: i.expiryDate, muc });
    }
  }
  return items;
}

/**
 * PL-19 (TC-PL-013): kiểm tra điều kiện bảo hành trước khi xác nhận hoàn trả tiền giữ lại hoặc giải tỏa bảo lãnh bảo hành.
 * Trả null khi hợp đồng chưa khai báo bảo hành (không có gì để đối chiếu). Cách xử lý lấy từ bộ quy tắc pháp lý: quy tắc này
 * đang GPT_DE_XUAT nên chỉ CANH_BAO; phần mềm KHÔNG tự bật CHAN.
 */
export async function warrantyReleaseCheck(scoped: ScopedPrisma, rules: LegalRulesService, contractId: string, at: Date): Promise<RuleCheck | null> {
  const warranties = await scoped.warranty.findMany({ where: { contractId } });
  const state = warrantyReleaseState(warranties, at);
  if (!state.coBaoHanh) return null;
  const rule = await rules.findRule(PL19_RULE_CODE, { date: at, fundingSource: null });
  return checkResult(PL19_RULE_CODE, rule, !state.daXacNhanHet, state.thongDiep, { soChuaXacNhan: state.soChuaXacNhan, soHetHanChuaXacNhan: state.soHetHanChuaXacNhan });
}

/**
 * Áp kết quả kiểm tra PL-19 vào thao tác hoàn trả, giải tỏa:
 * - Quy tắc đã được pháp chế xác nhận và đặt CHAN: không cho làm.
 * - Còn CANH_BAO (mặc định): phần mềm không mặc nhiên cho qua — người làm phải ghi rõ lý do vẫn tiếp tục khi chưa có xác nhận
 *   hoàn thành bảo hành; lý do được lưu vào lịch sử. Không ghi lý do thì từ chối kèm cảnh báo.
 * Trả về lý do đã ghi (hoặc null nếu không vướng).
 */
export function enforceWarrantyGate(check: RuleCheck | null, reason: string | null | undefined, action: string): string | null {
  if (!check || check.outcome === 'DAT' || check.outcome === 'KHONG_AP_DUNG') return null;
  if (blocks([check])) throw new ConflictException({ message: `Không ${action} được: ${check.message}`, kiemTraPhapLy: [check] });
  const text = reason?.trim();
  if (!text) {
    throw new ConflictException({
      message: `Chưa ${action} được: ${check.message} Hãy ghi nhận xác nhận hoàn thành bảo hành trước; nếu vẫn phải làm thì ghi rõ lý do (lyDoChuaXacNhanBaoHanh).`,
      kiemTraPhapLy: [check],
    });
  }
  return text;
}

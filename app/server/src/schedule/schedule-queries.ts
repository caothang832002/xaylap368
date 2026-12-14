// M12-1 (docs/48 mục 3.1, 4.4): truy vấn dùng chung của tiến độ thi công (controller tiến độ, baseline; về sau nhập tệp M12-2,
// % thực tế M12-3). Mọi truy vấn dữ liệu dự án đi qua client đã lọc phạm vi; cấu hình chung đọc bằng client hệ thống.
import { NotFoundException } from '@nestjs/common';
import { zUuid } from '../common/validation.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { userNames } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import {
  calendarOf, checkDependency, defaultProgressMode, outline, progressModeAllowed, rollupDates, SCHEDULE_SETTING_KEY, scheduleConfigOf, taskDuration,
  type ScheduleConfig, type WorkCalendar,
} from './schedule-calc.js';

export async function scheduleConfig(prisma: PrismaService): Promise<ScheduleConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: SCHEDULE_SETTING_KEY } });
  return scheduleConfigOf(setting?.value);
}

function holidayList(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((v) => typeof v === 'string') ? (value as string[]) : null;
}

/** Lịch làm việc áp cho một dự án: cấu hình chung, ngày nghỉ của dự án (nếu có) thay danh sách chung. */
export async function projectCalendar(prisma: PrismaService, scoped: ScopedPrisma, projectId: string) {
  return (await projectCalendars(prisma, scoped, [projectId])).get(projectId)!;
}

/** GL-8g: lịch làm việc của nhiều dự án, đọc cấu hình chung và ngày nghỉ riêng một lần. */
export async function projectCalendars(prisma: PrismaService, scoped: ScopedPrisma, projectIds: readonly string[]) {
  const config = await scheduleConfig(prisma);
  const ids = [...new Set(projectIds)];
  const settings = new Map((await scoped.scheduleSetting.findMany({ where: { projectId: { in: ids } } })).map((r) => [r.projectId, r]));
  return new Map(
    ids.map((projectId) => {
      const own = holidayList(settings.get(projectId)?.holidays);
      const calendar: WorkCalendar = calendarOf(config, own);
      return [projectId, { config, calendar, view: { ngayLamViec: config.ngayLamViec, ngayNghi: own ?? config.ngayNghi, nguonNgayNghi: own ? ('DU_AN' as const) : ('CHUNG' as const) } }] as const;
    }),
  );
}

export async function scheduleOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.schedule.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy bản tiến độ.');
  return row;
}

export async function scheduleTaskOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.scheduleTask.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy công việc của bản tiến độ.');
  return row;
}

type TreeDb = Pick<ScopedPrisma, 'scheduleTask'>;

/**
 * Sau mỗi lần thêm, sửa, xóa, chuyển việc: việc có con thành việc tóm tắt (% theo việc con), việc tóm tắt hết con trở lại
 * công việc thường; ngày của việc tóm tắt lấy theo việc con. Không dời việc nào khác (docs/48 mục 2).
 */
export async function normalizeTree(tx: TreeDb, scheduleId: string): Promise<void> {
  const tasks = await tx.scheduleTask.findMany({ where: { scheduleId }, select: { id: true, parentId: true, sortOrder: true, kind: true, progressMode: true, plannedStart: true, plannedEnd: true } });
  const withChildren = new Set(tasks.map((t) => t.parentId).filter((id): id is string => id !== null));
  for (const t of tasks) {
    const isSummary = withChildren.has(t.id);
    if (isSummary && t.kind !== 'TOM_TAT') {
      t.kind = 'TOM_TAT';
      t.progressMode = defaultProgressMode('TOM_TAT');
      await tx.scheduleTask.update({ where: { id: t.id }, data: { kind: t.kind, progressMode: t.progressMode } });
    } else if (!isSummary && t.kind === 'TOM_TAT') {
      t.kind = 'CONG_VIEC';
      if (!progressModeAllowed('CONG_VIEC', t.progressMode)) t.progressMode = defaultProgressMode('CONG_VIEC');
      await tx.scheduleTask.update({ where: { id: t.id }, data: { kind: t.kind, progressMode: t.progressMode } });
    }
  }
  const spans = rollupDates(tasks);
  for (const t of tasks) {
    const span = spans.get(t.id);
    if (span && (span.start.getTime() !== t.plannedStart.getTime() || span.end.getTime() !== t.plannedEnd.getTime())) {
      await tx.scheduleTask.update({ where: { id: t.id }, data: { plannedStart: span.start, plannedEnd: span.end } });
    }
  }
}

export interface BoqInfo {
  ma: string | null;
  noiDung: string;
  donVi: string | null;
  quantity: bigint;
}

/**
 * Dòng BOQ hiện hành của hợp đồng (phiên bản có hiệu lực hôm nay; chưa có thì phiên bản mới nhất), theo lineKey.
 * Chỉ lấy mã, nội dung, đơn vị, khối lượng — KHÔNG lấy đơn giá (tiến độ không hiện tiền, docs/48 mục 4.8).
 */
export async function currentBoq(scoped: ScopedPrisma, contractId: string): Promise<Map<string, BoqInfo>> {
  return (await currentBoqs(scoped, [contractId])).get(contractId)!;
}

/**
 * GL-8g: BOQ hiện hành của nhiều hợp đồng một lần. Như `currentBoq`: phiên bản hiệu lực hôm nay; chưa có thì phiên bản chưa hủy có
 * số thứ tự lớn nhất.
 */
export async function currentBoqs(scoped: ScopedPrisma, contractIds: readonly string[]): Promise<Map<string, Map<string, BoqInfo>>> {
  const ids = [...new Set(contractIds)];
  const out = new Map<string, Map<string, BoqInfo>>(ids.map((id) => [id, new Map()]));
  if (!ids.length) return out;
  const day = today();
  const versions = await scoped.contractVersion.findMany({ where: { contractId: { in: ids }, status: { not: 'HUY' } } });
  const versionOf = new Map<string, string>();
  for (const id of ids) {
    const own = versions.filter((v) => v.contractId === id);
    const effective = pickEffectiveVersion(own.filter((v) => v.status === 'HIEU_LUC' && v.effectiveDate !== null && v.effectiveDate <= day), day);
    const latest = own.reduce<(typeof own)[number] | null>((best, v) => (!best || v.seq > best.seq ? v : best), null);
    const version = effective ?? latest;
    if (version) versionOf.set(id, version.id);
  }
  const versionIds = [...new Set(versionOf.values())];
  const lines = versionIds.length ? await scoped.boqLine.findMany({ where: { versionId: { in: versionIds } }, select: { versionId: true, lineKey: true, code: true, description: true, unit: true, quantity: true } }) : [];
  for (const [contractId, versionId] of versionOf) {
    out.set(contractId, new Map(lines.filter((l) => l.versionId === versionId).map((l) => [l.lineKey, { ma: l.code, noiDung: l.description, donVi: l.unit, quantity: parseQuantity(l.quantity.toString()) ?? 0n }])));
  }
  return out;
}

const vnDate = (date: Date) => `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
const DEPENDENCY_LABELS = { FS: 'xong rồi mới bắt đầu', SS: 'bắt đầu rồi mới bắt đầu', FF: 'xong rồi mới xong', SF: 'bắt đầu rồi mới xong' } as const;

export function baselineView(b: { id: string; seq: number; name: string; capturedDate: Date; capturedById: string | null; approvedById: string | null; approvedAt: Date | null; reason: string | null; basisChangeId: string | null; status: string }, names: Map<string, string>) {
  return {
    id: b.id, so: b.seq, ten: b.name, ngayChup: b.capturedDate, nguoiChupId: b.capturedById, nguoiChup: b.capturedById ? (names.get(b.capturedById) ?? null) : null,
    nguoiDuyetId: b.approvedById, nguoiDuyet: b.approvedById ? (names.get(b.approvedById) ?? null) : null, duyetLuc: b.approvedAt, lyDo: b.reason, thayDoiCanCuId: b.basisChangeId, trangThai: b.status,
  };
}

/** Toàn bộ một bản tiến độ: lịch, cây công việc (đã xếp, có cấp, mã, thời lượng), phụ thuộc kèm kết quả kiểm, baseline, cảnh báo. */
export async function scheduleView(prisma: PrismaService, scoped: ScopedPrisma, schedule: { id: string; projectId: string; contractId: string | null; name: string; status: string; createdById: string | null; activatedAt: Date | null; createdAt: Date }) {
  const [{ calendar, view: lich }, tasks, dependencies, baselines, boq] = await Promise.all([
    projectCalendar(prisma, scoped, schedule.projectId),
    scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, include: { quantities: true } }),
    scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id } }),
    scoped.scheduleBaseline.findMany({ where: { scheduleId: schedule.id }, orderBy: { seq: 'asc' } }),
    schedule.contractId ? currentBoq(scoped, schedule.contractId) : Promise.resolve(new Map<string, BoqInfo>()),
  ]);
  const names = await userNames(prisma, baselines.flatMap((b) => [b.capturedById, b.approvedById]));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const canhBao: string[] = [];

  const congViec = outline(tasks).map(({ task: t, level, number }) => {
    if (t.kind === 'CONG_VIEC' && t.progressMode === 'THEO_KHOI_LUONG' && !t.quantities.length) canhBao.push(`Công việc "${t.name}" lấy % theo khối lượng nhật ký nhưng chưa gắn dòng BOQ nào.`);
    return {
      id: t.id, taskKey: t.taskKey, ma: t.wbsCode ?? number, maWbs: t.wbsCode, soThuTuCay: number, ten: t.name, chaId: t.parentId, cap: level, thuTu: t.sortOrder, loai: t.kind,
      batDau: t.plannedStart, ketThuc: t.plannedEnd, thoiLuongNgay: taskDuration(calendar, t), hangMucId: t.wbsNodeId, gang: t.critical, maNgoai: t.externalUid,
      cachTinh: t.progressMode, tyLeTayPhanVan: t.manualPercentBp, ngayGhiTay: t.manualPercentDate, batDauThucTe: t.actualStart, ketThucThucTe: t.actualEnd, mocHopDongId: t.milestoneId,
      khoiLuong: t.quantities
        .map((q) => ({ dongBoqKey: q.boqLineKey, maDong: boq.get(q.boqLineKey)?.ma ?? null, noiDung: boq.get(q.boqLineKey)?.noiDung ?? null, donVi: boq.get(q.boqLineKey)?.donVi ?? null, khoiLuong: formatQuantity(parseQuantity(q.plannedQuantity.toString()) ?? 0n), conTrongBoq: boq.has(q.boqLineKey) }))
        .sort((a, b) => (a.maDong ?? '').localeCompare(b.maDong ?? '') || a.dongBoqKey.localeCompare(b.dongBoqKey)),
    };
  });

  // Tổng khối lượng kế hoạch của các công việc trên một dòng BOQ lớn hơn khối lượng BOQ hiện hành: chỉ cảnh báo.
  const plannedByLine = new Map<string, bigint>();
  for (const t of tasks) for (const q of t.quantities) plannedByLine.set(q.boqLineKey, (plannedByLine.get(q.boqLineKey) ?? 0n) + (parseQuantity(q.plannedQuantity.toString()) ?? 0n));
  for (const [lineKey, planned] of plannedByLine) {
    const line = boq.get(lineKey);
    if (!line) canhBao.push('Có dòng khối lượng gắn với dòng BOQ không còn trong phiên bản hợp đồng hiện hành.');
    else if (planned > line.quantity) canhBao.push(`Dòng BOQ "${line.ma ?? line.noiDung}": tổng khối lượng kế hoạch của các công việc (${formatQuantity(planned)}) lớn hơn khối lượng hợp đồng (${formatQuantity(line.quantity)}).`);
  }

  const phuThuoc = dependencies
    .map((d) => {
      const pred = byId.get(d.predecessorId);
      const succ = byId.get(d.successorId);
      const check = pred && succ ? checkDependency(calendar, pred, succ, d.kind, d.lagDays) : null;
      if (check?.violated && pred && succ) canhBao.push(`Phụ thuộc bị vi phạm: "${succ.name}" phải chờ "${pred.name}" (${d.kind} — ${DEPENDENCY_LABELS[d.kind]}${d.lagDays ? `, độ trễ ${d.lagDays} ngày làm việc` : ''}), sớm nhất ${vnDate(check.earliest)}.`);
      return { id: d.id, viecTruocId: d.predecessorId, viecSauId: d.successorId, kieu: d.kind, doTre: d.lagDays, ngaySomNhat: check?.earliest ?? null, viPham: check?.violated ?? false };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    id: schedule.id, duAnId: schedule.projectId, hopDongId: schedule.contractId, ten: schedule.name, trangThai: schedule.status, lapLuc: schedule.createdAt, datDangDungLuc: schedule.activatedAt,
    lich, congViec, phuThuoc, baseline: baselines.map((b) => baselineView(b, names)), canhBao: [...new Set(canhBao)],
    ghiChu: 'Phần mềm không tự dời lịch theo phụ thuộc. Sửa một việc có thể lập đề xuất dời các việc sau; đề xuất chờ người khác duyệt vì có thể ảnh hưởng hạn hợp đồng. Phụ thuộc bị vi phạm vẫn được cảnh báo.',
  };
}

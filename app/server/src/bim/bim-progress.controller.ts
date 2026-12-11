// SX-9 (docs/73): tô màu tiến độ trên mô hình IFC theo trạng thái cấu kiện (chưa làm, đang làm, làm xong, đã nghiệm thu) và bóc
// khối lượng đã nghiệm thu từ mô hình để ĐỐI CHIẾU.
// - % thực tế của công việc lấy bằng đúng hàm tình hình thực hiện của M12-3 (scheduleProgress) — không có cách tính thứ hai.
// - Lũy kế nghiệm thu lấy bằng hàm của M3 (recordQuantities + countsAsAccepted): biên bản đã ký, đạt hoặc đạt có điều kiện,
//   không tính nghiệm thu nội bộ, bản cũ đã có phiên bản mới được ký thì không tính.
// - Chỉ đọc: không ghi CSDL, không đổi % tiến độ, không đổi số nghiệm thu, không có đơn giá hay tiền. Ai xem được dự án thì xem được.
// - Số bóc từ mô hình chỉ để đối chiếu, không thay số nghiệm thu, không dùng làm căn cứ thanh toán.
import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { countsAsAccepted } from '../acceptance/acceptance-calc.js';
import { recordQuantities } from '../acceptance/acceptance-queries.js';
import { readStoredFile } from '../attachments/file-store.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { sumByLine } from '../diary/diary-progress.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { scheduleProgress } from '../schedule/schedule-progress-queries.js';
import { currentBoq } from '../schedule/schedule-queries.js';
import {
  allocateAccepted, ELEMENT_STATE_COLORS, ELEMENT_STATE_LABELS, ELEMENT_STATES, elementState, summaryAccepted, taskState,
  type ElementState, type TaskState,
} from './bim-progress.js';
import { QTY_UNIT, readIfcQuantities, toQuantity4, type QtyKind } from './ifc-quantities.js';

const scaled = (value: { toString(): string }) => parseQuantity(value.toString()) ?? 0n;

export const SX9_NOTE =
  'Màu theo công việc tiến độ đã gắn với cấu kiện: % thực tế lấy từ bảng tình hình thực hiện; "đã nghiệm thu" khi lũy kế biên bản nghiệm thu đã ký (đạt, đạt có điều kiện, không tính nội bộ) phủ đủ khối lượng kế hoạch của công việc. Một dòng BOQ gắn nhiều công việc thì lũy kế nghiệm thu được chia cho việc bắt đầu sớm hơn trước.';
export const SX9_TAKEOFF_NOTE = 'Số bóc từ mô hình chỉ để đối chiếu. Không thay số nghiệm thu, không dùng làm căn cứ thanh toán.';

interface TaskInfo {
  id: string;
  ten: string;
  tienDo: string;
  state: TaskState;
  actualBp: number;
  lines: { lineKey: string; planned: bigint; accepted: bigint; ma: string | null; noiDung: string | null; donVi: string | null }[];
}

@Controller()
export class BimProgressController {
  constructor(private readonly prisma: PrismaService) {}

  /** Trạng thái tiến độ của từng cấu kiện đã gắn công việc, kèm màu để bộ xem tô. `ngay`: xem tại ngày (mặc định hôm nay). */
  @Get('mo-hinh/:id/tien-do')
  async progress(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const { elements, tasks } = await this.modelProgress(scoped, model.id, at);
    const dem = Object.fromEntries(ELEMENT_STATES.map((s) => [s, 0])) as Record<ElementState, number>;
    for (const e of elements) dem[e.state] += 1;
    dem.CHUA_GAN = Math.max(model.elementCount - elements.length, 0);
    return {
      id: model.id, ngay: at, ghiChu: SX9_NOTE,
      chuThich: ELEMENT_STATES.map((s) => ({ trangThai: s, nhan: ELEMENT_STATE_LABELS[s], mau: ELEMENT_STATE_COLORS[s], soPhanTu: dem[s] })),
      phanTu: elements.map((e) => ({
        expressId: e.expressId, globalId: e.globalId, trangThai: e.state, mau: ELEMENT_STATE_COLORS[e.state],
        congViec: e.taskIds.map((taskId) => tasks.get(taskId)).filter((t): t is TaskInfo => Boolean(t)).map((t) => ({ id: t.id, ten: t.ten, tienDo: t.tienDo, trangThai: t.state, tyLeThucTePhanVan: t.actualBp })),
      })),
    };
  }

  /**
   * Bóc khối lượng từ bộ khối lượng IFC của cấu kiện (IfcElementQuantity), nhóm theo loại cấu kiện và tên khối lượng: toàn mô hình,
   * cấu kiện đã gắn tiến độ, cấu kiện đã nghiệm thu; và theo từng công việc: khối lượng mô hình của cấu kiện gắn việc đó cạnh
   * khối lượng BOQ kế hoạch và đã nghiệm thu (chia về việc) để đối chiếu. Không có đơn giá, không có tiền.
   */
  @Get('mo-hinh/:id/boc-khoi-luong')
  async takeoff(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    const model = await this.modelOr404(scoped, id);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const { elements, tasks } = await this.modelProgress(scoped, model.id, at);
    const qty = readIfcQuantities((await readStoredFile(model.storageKey)).toString('utf8'));
    const stateOf = new Map(elements.map((e) => [e.expressId, e.state]));

    type Group = { loaiIfc: string; tenKhoiLuong: string; loai: QtyKind; soPhanTu: number; toan: bigint; daGan: bigint; daNghiemThu: bigint; soDaNghiemThu: number };
    const groups = new Map<string, Group>();
    for (const [expressId, list] of qty.byElement) {
      const type = qty.typeOf.get(expressId) ?? 'KHONG_RO';
      const state = stateOf.get(expressId) ?? 'CHUA_GAN';
      for (const q of list) {
        const key = `${type}|${q.kind}|${q.name}`;
        const g = groups.get(key) ?? { loaiIfc: type, tenKhoiLuong: q.name, loai: q.kind, soPhanTu: 0, toan: 0n, daGan: 0n, daNghiemThu: 0n, soDaNghiemThu: 0 };
        g.soPhanTu += 1;
        g.toan += q.value;
        if (state !== 'CHUA_GAN') g.daGan += q.value;
        if (state === 'DA_NGHIEM_THU') {
          g.daNghiemThu += q.value;
          g.soDaNghiemThu += 1;
        }
        groups.set(key, g);
      }
    }
    const nhom = [...groups.values()]
      .sort((a, b) => a.loaiIfc.localeCompare(b.loaiIfc) || a.loai.localeCompare(b.loai) || a.tenKhoiLuong.localeCompare(b.tenKhoiLuong))
      .map((g) => ({
        loaiIfc: g.loaiIfc, tenKhoiLuong: g.tenKhoiLuong, loai: g.loai, donVi: QTY_UNIT[g.loai], soPhanTu: g.soPhanTu, soPhanTuDaNghiemThu: g.soDaNghiemThu,
        toanMoHinh: formatQuantity(toQuantity4(g.toan)), daGanTienDo: formatQuantity(toQuantity4(g.daGan)), daNghiemThu: formatQuantity(toQuantity4(g.daNghiemThu)),
      }));

    const byTask = new Map<string, number[]>();
    for (const e of elements) for (const taskId of e.taskIds) byTask.set(taskId, [...(byTask.get(taskId) ?? []), e.expressId]);
    const theoCongViec = [...tasks.values()]
      .filter((t) => byTask.has(t.id))
      .sort((a, b) => a.tienDo.localeCompare(b.tienDo) || a.ten.localeCompare(b.ten))
      .map((t) => {
        const ids = byTask.get(t.id)!;
        const sums = new Map<string, { tenKhoiLuong: string; loai: QtyKind; tong: bigint; soPhanTu: number }>();
        for (const expressId of ids) for (const q of qty.byElement.get(expressId) ?? []) {
          const key = `${q.kind}|${q.name}`;
          const s = sums.get(key) ?? { tenKhoiLuong: q.name, loai: q.kind, tong: 0n, soPhanTu: 0 };
          s.tong += q.value;
          s.soPhanTu += 1;
          sums.set(key, s);
        }
        return {
          congViecId: t.id, ten: t.ten, tienDo: t.tienDo, trangThai: t.state, soPhanTu: ids.length,
          khoiLuongMoHinh: [...sums.values()].sort((a, b) => a.loai.localeCompare(b.loai) || a.tenKhoiLuong.localeCompare(b.tenKhoiLuong)).map((s) => ({ tenKhoiLuong: s.tenKhoiLuong, loai: s.loai, donVi: QTY_UNIT[s.loai], soPhanTu: s.soPhanTu, tong: formatQuantity(toQuantity4(s.tong)) })),
          dongBoq: t.lines.map((l) => ({ dongBoqKey: l.lineKey, maDong: l.ma, noiDung: l.noiDung, donVi: l.donVi, keHoach: formatQuantity(l.planned), daNghiemThu: formatQuantity(l.accepted) })),
        };
      });

    const canhBao: string[] = [];
    if (!qty.byElement.size) canhBao.push('Tệp mô hình không có bộ khối lượng của cấu kiện (IfcElementQuantity). Khi xuất IFC từ phần mềm thiết kế hãy bật xuất khối lượng cơ bản (base quantities).');
    if (qty.skipped) canhBao.push(`Có ${qty.skipped} khối lượng bỏ qua vì đơn vị không phải hệ mét (SI) hoặc giá trị không đọc được.`);
    return { id: model.id, ngay: at, ghiChu: SX9_TAKEOFF_NOTE, cachChia: SX9_NOTE, coKhoiLuong: qty.byElement.size > 0, canhBao, nhom, theoCongViec };
  }

  /** Trạng thái các cấu kiện đã gắn công việc và thông tin các công việc đó tại ngày `at`. */
  private async modelProgress(scoped: ScopedPrisma, modelId: string, at: Date) {
    const links = await scoped.bimElementTask.findMany({ where: { modelId }, orderBy: { createdAt: 'asc' }, take: 5000 });
    const linkedTaskIds = [...new Set(links.map((l) => l.scheduleTaskId))];
    const linkedTasks = linkedTaskIds.length ? await scoped.scheduleTask.findMany({ where: { id: { in: linkedTaskIds } }, select: { id: true, scheduleId: true } }) : [];
    const scheduleIds = [...new Set(linkedTasks.map((t) => t.scheduleId))];
    const schedules = scheduleIds.length ? await scoped.schedule.findMany({ where: { id: { in: scheduleIds } }, select: { id: true, projectId: true, contractId: true, name: true, status: true } }) : [];
    const wanted = new Set(linkedTaskIds);
    const tasks = new Map<string, TaskInfo>();
    for (const schedule of schedules) {
      const [view, all] = await Promise.all([
        scheduleProgress(this.prisma, scoped, schedule, at),
        scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id }, select: { id: true, parentId: true, kind: true, plannedStart: true, plannedEnd: true, sortOrder: true, wbsNodeId: true, quantities: { select: { boqLineKey: true, plannedQuantity: true } } } }),
      ]);
      const rows = new Map(view.congViec.map((r) => [r.id, r]));
      const accepted = schedule.contractId ? sumByLine(await recordQuantities(scoped, schedule.contractId, at, countsAsAccepted)) : new Map<string, bigint>();
      const boq = schedule.contractId ? await currentBoq(scoped, schedule.contractId) : new Map();
      const allocation = allocateAccepted(
        all.filter((t) => t.kind !== 'TOM_TAT').map((t) => ({ id: t.id, start: t.plannedStart, end: t.plannedEnd, sortOrder: t.sortOrder, lines: t.quantities.map((q) => ({ lineKey: q.boqLineKey, planned: scaled(q.plannedQuantity) })) })),
        accepted,
      );
      // Việc không gắn dòng BOQ: đã nghiệm thu khi có biên bản được tính (đã ký, đạt) của đúng hạng mục (và đúng hợp đồng nếu bản tiến độ có hợp đồng).
      const wbsIds = [...new Set(all.filter((t) => t.kind !== 'TOM_TAT' && !t.quantities.length && t.wbsNodeId).map((t) => t.wbsNodeId!))];
      const wbsRecords = wbsIds.length
        ? await scoped.acceptanceRecord.findMany({ where: { projectId: schedule.projectId, wbsNodeId: { in: wbsIds }, status: 'DA_KY', date: { lte: at }, ...(schedule.contractId ? { contractId: schedule.contractId } : {}) }, select: { wbsNodeId: true, status: true, conclusion: true, type: true } })
        : [];
      const acceptedWbs = new Set(wbsRecords.filter((r) => countsAsAccepted(r)).map((r) => r.wbsNodeId));
      const children = new Map<string, string[]>();
      for (const t of all) if (t.parentId) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
      const kindOf = new Map(all.map((t) => [t.id, t]));
      const leafAccepted = (taskId: string): boolean => {
        const t = kindOf.get(taskId);
        if (!t) return false;
        if (t.quantities.length) return allocation.get(taskId)?.accepted ?? false;
        return Boolean(t.wbsNodeId && acceptedWbs.has(t.wbsNodeId));
      };
      for (const t of all) {
        if (!wanted.has(t.id)) continue;
        const row = rows.get(t.id);
        const isSummary = t.kind === 'TOM_TAT' || (children.get(t.id)?.length ?? 0) > 0;
        const accepted = isSummary ? summaryAccepted(t.id, children, leafAccepted) : leafAccepted(t.id);
        const actualBp = row?.tyLeThucTePhanVan ?? 0;
        const lines = t.quantities.map((q) => {
          const info = boq.get(q.boqLineKey) as { ma: string | null; noiDung: string | null; donVi: string | null } | undefined;
          return { lineKey: q.boqLineKey, planned: scaled(q.plannedQuantity), accepted: allocation.get(t.id)?.lines.get(q.boqLineKey) ?? 0n, ma: info?.ma ?? null, noiDung: info?.noiDung ?? null, donVi: info?.donVi ?? null };
        });
        tasks.set(t.id, {
          id: t.id, ten: row ? `${row.ma} ${row.ten}` : t.id, tienDo: schedule.name, actualBp, lines,
          state: taskState({ accepted, actualBp, actualStart: row?.batDauThucTe ?? null, actualEnd: row?.ketThucThucTe ?? null }),
        });
      }
    }
    const byElement = new Map<number, { expressId: number; globalId: string | null; taskIds: string[] }>();
    for (const link of links) {
      if (!tasks.has(link.scheduleTaskId)) continue; // công việc đã bị xóa: coi như chưa gắn
      const e = byElement.get(link.expressId) ?? { expressId: link.expressId, globalId: link.globalId, taskIds: [] };
      e.taskIds.push(link.scheduleTaskId);
      byElement.set(link.expressId, e);
    }
    const elements = [...byElement.values()]
      .sort((a, b) => a.expressId - b.expressId)
      .map((e) => ({ ...e, state: elementState(e.taskIds.map((taskId) => tasks.get(taskId)!.state)) }));
    return { elements, tasks };
  }

  private async modelOr404(scoped: ScopedPrisma, id: string) {
    const model = zUuid.safeParse(id).success ? await scoped.bimModel.findUnique({ where: { id }, select: { id: true, projectId: true, storageKey: true, elementCount: true } }) : null;
    if (!model) throw new NotFoundException('Không tìm thấy mô hình.');
    return model;
  }
}

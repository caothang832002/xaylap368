// M26-4 (docs/58 mục C.3): rút nội dung mẫu từ một dự án, theo đúng các phần người dùng chọn.
// Chỉ đọc mã, tên, đơn vị, cây, thời lượng. Không đọc đơn giá, thành tiền, số tiền, đối tác, người, tệp, tọa độ, nhật ký.
import { parseInput } from '../common/validation.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { taskDuration, workdaysBetween, type WorkCalendar } from '../schedule/schedule-calc.js';
import { projectCalendar } from '../schedule/schedule-queries.js';
import { measuredVersion } from './setup.js';
import {
  emptyTemplateContent, firstWorkdayOnOrAfter, ProjectTemplateContent, ratiosFromAmounts, type TemplateContent, type TemplatePart,
} from './template-content.js';

const HAS = (parts: readonly TemplatePart[], part: TemplatePart) => parts.includes(part);

function formatHaoPhi(rate: { toFixed(digits: number): string }): string | null {
  const [whole, fraction = ''] = rate.toFixed(6).split('.');
  if (!/^\d+$/.test(whole)) return null;
  const trimmed = fraction.replace(/0+$/, '');
  const text = trimmed ? `${whole}.${trimmed}` : whole;
  return /^\d+(\.\d{1,6})?$/.test(text) ? text : null;
}

/** Độ lệch ngày làm việc so với ngày làm việc đầu của bản tiến độ. Ngày bắt đầu trước mốc thì lệch 0. */
function startOffset(calendar: WorkCalendar, day0: Date, start: Date): number {
  if (start.getTime() <= day0.getTime()) return 0;
  return Math.max(0, workdaysBetween(calendar, day0, start) - 1);
}

interface WbsRow {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  kind: TemplateContent['cayHangMuc'][number]['loai'];
  chainageFromM: number | null;
  chainageToM: number | null;
  sortOrder: number;
}

/** Mã mẫu duy nhất. Mã hạng mục trùng nhau thì mọi nút dùng đường dẫn; `maNut` vẫn là mã ghi lại. */
function wbsContent(rows: readonly WbsRow[]): { nodes: TemplateContent['cayHangMuc']; maById: Map<string, string> } {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.code, (counts.get(row.code) ?? 0) + 1);
  const usePath = [...counts.values()].some((count) => count > 1);
  const byParent = new Map<string | null, WbsRow[]>();
  const ids = new Set(rows.map((row) => row.id));
  for (const row of rows) {
    const parent = row.parentId && ids.has(row.parentId) ? row.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), row]);
  }
  const out: TemplateContent['cayHangMuc'] = [];
  const maById = new Map<string, string>();
  const walk = (parentId: string | null, parentMa: string | null) => {
    const children = [...(byParent.get(parentId) ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, 'vi'));
    const used = new Set<string>();
    for (const child of children) {
      let maNut = child.code.slice(0, 50);
      if (used.has(maNut)) {
        let n = 2;
        while (used.has(`${maNut.slice(0, 46)}-${n}`)) n += 1;
        maNut = `${maNut.slice(0, 46)}-${n}`;
      }
      used.add(maNut);
      const ma = (usePath && parentMa ? `${parentMa}/${maNut}` : maNut).slice(0, 200);
      maById.set(child.id, ma);
      out.push({
        ma, maCha: parentMa, maNut, ten: child.name.slice(0, 500), loai: child.kind, thuTu: child.sortOrder,
        lyTrinhTuM: child.chainageFromM, lyTrinhDenM: child.chainageToM,
      });
      walk(child.id, ma);
    }
  };
  walk(null, null);
  return { nodes: out, maById };
}

function folderCodes(rows: readonly { id: string; parentId: string | null; templateCode: string | null; name: string; sortOrder: number }[]): TemplateContent['cayThuMuc'] {
  const assigned = new Set<string>();
  const codeOf = new Map<string, string>();
  let n = 1;
  for (const row of rows) {
    let code = row.templateCode?.trim() ?? '';
    if (!code || assigned.has(code) || code.length > 80) {
      do {
        code = `TM${n}`;
        n += 1;
      } while (assigned.has(code));
    }
    assigned.add(code);
    codeOf.set(row.id, code);
  }
  const ids = new Set(rows.map((row) => row.id));
  return [...rows]
    .sort((a, b) => a.sortOrder - b.sortOrder || (codeOf.get(a.id) ?? '').localeCompare(codeOf.get(b.id) ?? ''))
    .map((row) => ({
      ma: codeOf.get(row.id) ?? '',
      maCha: row.parentId && ids.has(row.parentId) ? (codeOf.get(row.parentId) ?? null) : null,
      ten: row.name.slice(0, 500),
      thuTu: row.sortOrder,
    }));
}

/** Bản đang dùng trước, rồi bản không gắn hợp đồng, rồi bản sửa gần nhất. Bản lưu trữ không lấy. */
function pickSchedule<T extends { status: string; contractId: string | null; updatedAt: Date }>(rows: readonly T[]): T | null {
  const rank = (row: T) => (row.status === 'DANG_DUNG' ? 0 : 2) + (row.contractId === null ? 0 : 1);
  return [...rows]
    .filter((row) => row.status !== 'LUU_TRU')
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.getTime() - a.updatedAt.getTime())[0] ?? null;
}

export async function extractTemplateContent(
  prisma: PrismaService,
  scoped: ScopedPrisma,
  projectId: string,
  parts: readonly TemplatePart[],
): Promise<TemplateContent> {
  await projectOr404(scoped, projectId);
  const draft = emptyTemplateContent();
  const wbs = HAS(parts, 'CAY_HANG_MUC') || HAS(parts, 'TIEN_DO') || HAS(parts, 'BOQ_MAU') || HAS(parts, 'HO_SO_HOAN_THANH')
    ? await scoped.wbsNode.findMany({
      where: { projectId },
      select: { id: true, parentId: true, code: true, name: true, kind: true, chainageFromM: true, chainageToM: true, sortOrder: true },
    })
    : [];
  const builtWbs = wbsContent(wbs);
  if (HAS(parts, 'CAY_HANG_MUC')) draft.cayHangMuc = builtWbs.nodes;
  const wbsCodeById = new Map(wbs.map((node) => [node.id, node.code]));
  const hangMuc = (wbsNodeId: string | null): string | null => {
    if (!wbsNodeId) return null;
    if (HAS(parts, 'CAY_HANG_MUC')) return builtWbs.maById.get(wbsNodeId) ?? null;
    // Không rút cây: giữ mã nút để tham chiếu. Lúc tạo dự án, mã không có trong cây thì bỏ trống.
    return wbsCodeById.get(wbsNodeId) ?? null;
  };

  if (HAS(parts, 'TIEN_DO')) {
    const schedules = await scoped.schedule.findMany({
      where: { projectId },
      select: { id: true, status: true, contractId: true, updatedAt: true },
    });
    const schedule = pickSchedule(schedules);
    if (schedule) {
      const [tasks, dependencies, calendar] = await Promise.all([
        scoped.scheduleTask.findMany({
          where: { scheduleId: schedule.id },
          select: { id: true, parentId: true, wbsCode: true, name: true, sortOrder: true, kind: true, plannedStart: true, plannedEnd: true, wbsNodeId: true, critical: true },
        }),
        scoped.scheduleDependency.findMany({
          where: { scheduleId: schedule.id },
          select: { predecessorId: true, successorId: true, kind: true, lagDays: true },
        }),
        projectCalendar(prisma, scoped, projectId),
      ]);
      const used = new Set<string>();
      const codeOf = new Map<string, string>();
      let n = 1;
      const ordered = [...tasks].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      for (const task of ordered) {
        let code = task.wbsCode?.trim() ?? '';
        if (!code || used.has(code) || code.length > 60) {
          do {
            code = `CV-${n}`;
            n += 1;
          } while (used.has(code));
        }
        used.add(code);
        codeOf.set(task.id, code);
      }
      const earliest = ordered.reduce<Date | null>((min, task) => (!min || task.plannedStart < min ? task.plannedStart : min), null);
      const day0 = earliest ? firstWorkdayOnOrAfter(calendar.calendar, earliest) : null;
      const ids = new Set(ordered.map((task) => task.id));
      draft.tienDo = {
        congViec: ordered.map((task) => {
          const duration = task.kind === 'MOC' ? 0 : taskDuration(calendar.calendar, task);
          return {
            ma: codeOf.get(task.id) ?? '',
            maCha: task.parentId && ids.has(task.parentId) ? (codeOf.get(task.parentId) ?? null) : null,
            ten: task.name.slice(0, 300),
            thuTu: task.sortOrder,
            loai: task.kind,
            lechBatDauNgayLamViec: day0 ? Math.min(20_000, startOffset(calendar.calendar, day0, task.plannedStart)) : 0,
            thoiLuongNgayLamViec: task.kind === 'CONG_VIEC' ? Math.max(1, duration) : duration,
            maHangMuc: hangMuc(task.wbsNodeId),
            gang: task.critical,
          };
        }),
        phuThuoc: dependencies.flatMap((dep) => {
          const viecTruoc = codeOf.get(dep.predecessorId);
          const viecSau = codeOf.get(dep.successorId);
          if (!viecTruoc || !viecSau) return [];
          return [{ viecTruoc, viecSau, kieu: dep.kind, doTreNgayLamViec: dep.lagDays }];
        }),
      };
    }
  }

  if (HAS(parts, 'BOQ_MAU') || HAS(parts, 'DINH_MUC')) {
    const contracts = await scoped.contract.findMany({
      where: { projectId },
      select: {
        id: true,
        versions: {
          select: {
            id: true, seq: true, status: true, effectiveDate: true,
            boqLines: { select: { lineKey: true, code: true, description: true, unit: true, wbsNodeId: true } },
          },
        },
      },
    });
    const chosen: { versionId: string; lineKey: string; code: string; description: string; unit: string | null; wbsNodeId: string | null }[] = [];
    const seenCodes = new Set<string>();
    for (const contract of [...contracts].sort((a, b) => a.id.localeCompare(b.id))) {
      const version = measuredVersion(contract.versions);
      if (!version) continue;
      for (const line of version.boqLines) {
        const code = line.code?.trim();
        if (!code || seenCodes.has(code)) continue;
        seenCodes.add(code);
        chosen.push({ versionId: version.id, lineKey: line.lineKey, code, description: line.description, unit: line.unit, wbsNodeId: line.wbsNodeId });
      }
    }
    if (HAS(parts, 'BOQ_MAU')) {
      draft.boqMau = chosen.map((line) => ({
        ma: line.code.slice(0, 80),
        ten: line.description.slice(0, 500),
        donVi: line.unit ? line.unit.slice(0, 40) : null,
        maHangMuc: hangMuc(line.wbsNodeId),
      }));
    }
    if (HAS(parts, 'DINH_MUC') && chosen.length) {
      const norms = await scoped.materialNorm.findMany({
        where: { versionId: { in: [...new Set(chosen.map((line) => line.versionId))] } },
        select: { versionId: true, lineKey: true, materialId: true, rate: true },
      });
      const materials = await prisma.material.findMany({
        where: { id: { in: [...new Set(norms.map((norm) => norm.materialId))] } },
        select: { id: true, code: true, name: true, unit: true },
      });
      const materialOf = new Map(materials.map((material) => [material.id, material]));
      const lineOf = new Map(chosen.map((line) => [`${line.versionId}:${line.lineKey}`, line.code]));
      const seen = new Set<string>();
      const rows: TemplateContent['dinhMuc'] = [];
      for (const norm of norms) {
        const code = lineOf.get(`${norm.versionId}:${norm.lineKey}`);
        const material = materialOf.get(norm.materialId);
        const haoPhi = formatHaoPhi(norm.rate);
        if (!code || !material || !haoPhi) continue;
        const key = `${code}\0${material.code}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ maCongViecMau: code.slice(0, 80), maVatTu: material.code.slice(0, 50), tenVatTu: material.name.slice(0, 500), donVi: material.unit.slice(0, 40), haoPhi });
      }
      draft.dinhMuc = rows.sort((a, b) => a.maCongViecMau.localeCompare(b.maCongViecMau, 'vi') || a.maVatTu.localeCompare(b.maVatTu, 'vi'));
    }
  }

  if (HAS(parts, 'TY_LE_DU_TOAN')) {
    const budget = await scoped.costBudget.findFirst({
      where: { projectId, status: 'DA_DUYET' },
      orderBy: { version: 'desc' },
      select: { id: true },
    });
    if (budget) {
      const lines = await scoped.costBudgetLine.findMany({
        where: { budgetId: budget.id },
        select: { costCodeId: true, amount: true },
      });
      const totals = new Map<string, bigint>();
      for (const line of lines) {
        if (line.amount <= 0n) continue;
        totals.set(line.costCodeId, (totals.get(line.costCodeId) ?? 0n) + line.amount);
      }
      const codes = await prisma.costCode.findMany({
        where: { id: { in: [...totals.keys()] } },
        select: { id: true, code: true, name: true },
      });
      const ordered = codes.sort((a, b) => a.code.localeCompare(b.code, 'vi'));
      const shares = ratiosFromAmounts(ordered.map((code) => totals.get(code.id) ?? 0n));
      draft.tyLeDuToan = ordered.map((code, index) => ({
        maKhoanMuc: code.code.slice(0, 40), tenKhoanMuc: code.name.slice(0, 500), tyLePhanVan: shares[index] ?? 0,
      }));
    }
  }

  if (HAS(parts, 'CAY_THU_MUC')) {
    const folders = await scoped.projectFolder.findMany({
      where: { projectId },
      select: { id: true, parentId: true, templateCode: true, name: true, sortOrder: true },
    });
    draft.cayThuMuc = folderCodes(folders);
  }

  if (HAS(parts, 'HO_SO_HOAN_THANH')) {
    const items = await scoped.completionItem.findMany({
      where: { projectId },
      select: { id: true, parentId: true, code: true, name: true, sortOrder: true, isGroup: true, responsible: true, required: true, autoSource: true, wbsNodeId: true },
    });
    const ids = new Set(items.map((item) => item.id));
    const parents = new Set(items.map((item) => item.parentId).filter((id): id is string => id !== null));
    draft.hoSoHoanThanh = [...items]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code, 'vi'))
      .map((item) => ({
        ma: item.code.slice(0, 80),
        maCha: item.parentId && ids.has(item.parentId) ? (items.find((row) => row.id === item.parentId)?.code.slice(0, 80) ?? null) : null,
        ten: item.name.slice(0, 500),
        thuTu: item.sortOrder,
        laNhom: item.isGroup || parents.has(item.id),
        ben: item.responsible,
        batBuoc: item.required,
        maHangMuc: hangMuc(item.wbsNodeId),
        nguonTuGom: item.autoSource,
      }));
  }

  // M23 chưa có bảng kiểm tra an toàn. Phần được chọn vẫn để mảng rỗng; bộ điều khiển ghi chú điều này.
  if (HAS(parts, 'KIEM_TRA_AN_TOAN')) draft.kiemTraAnToan = [];

  if (HAS(parts, 'BUOC_KHONG_AP_DUNG')) {
    const waivers = await scoped.projectSetupWaiver.findMany({
      where: { projectId },
      select: { stepCode: true, reason: true },
      orderBy: { stepCode: 'asc' },
    });
    const seen = new Set<string>();
    draft.buocKhongApDung = waivers.flatMap((waiver) => {
      const maBuoc = waiver.stepCode.trim().slice(0, 80);
      const lyDo = waiver.reason.trim().slice(0, 500);
      if (!maBuoc || !lyDo || seen.has(maBuoc)) return [];
      seen.add(maBuoc);
      return [{ maBuoc, lyDo }];
    });
  }

  return parseInput(ProjectTemplateContent, draft);
}

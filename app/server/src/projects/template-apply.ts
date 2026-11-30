// M26-4 (docs/58 mục C.3): xem trước và tạo dự án từ mẫu.
// Tạo: dự án, cây hạng mục, bản tiến độ NHÁP (ngày theo lịch làm việc), cây thư mục, mục hồ sơ hoàn thành, bước không áp dụng.
// KHÔNG tạo hợp đồng, dòng BOQ, định mức, dự toán tiền. BOQ mẫu chỉ để tham chiếu. Định mức chỉ áp khi người dùng
// xác nhận khớp mã với dòng BOQ thật — việc này không tự áp và không có đường dẫn áp định mức.
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { writeAudit } from '../common/audit.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { calendarOf, defaultProgressMode, type WorkCalendar } from '../schedule/schedule-calc.js';
import { normalizeTree, scheduleConfig } from '../schedule/schedule-queries.js';
import { seedMissingDossierFolders } from '../dossiers/folder-template.js';
import { loadCatalog } from './setup-queries.js';
import { orderByParent, planSchedule, type PlannedSchedule, type TemplateContent } from './template-content.js';

export interface TemplatePreview {
  soHangMuc: number;
  soCongViec: number;
  soThuMuc: number;
  ngayKhoiCong: Date;
  ngayBatDau: Date;
  ngayKetThuc: Date | null;
  plan: PlannedSchedule;
}

/** Lịch của dự án mới: lịch chung. Dự án mới chưa có ngày nghỉ riêng. */
export async function newProjectCalendar(prisma: PrismaService): Promise<WorkCalendar> {
  return calendarOf(await scheduleConfig(prisma));
}

export function previewTemplate(calendar: WorkCalendar, commencement: Date, content: TemplateContent): TemplatePreview {
  const plan = planSchedule(calendar, commencement, content.tienDo.congViec);
  return {
    soHangMuc: content.cayHangMuc.length,
    soCongViec: content.tienDo.congViec.length,
    soThuMuc: content.cayThuMuc.length,
    ngayKhoiCong: commencement,
    ngayBatDau: plan.ngayBatDau,
    ngayKetThuc: plan.ngayKetThuc,
    plan,
  };
}

export interface AppliedProject {
  duAnId: string;
  ma: string;
  ten: string;
  mauId: string;
  tienDoId: string | null;
  soHangMuc: number;
  soCongViec: number;
  soThuMuc: number;
  soHoSo: number;
  soBuoc: number;
  ngayKhoiCong: Date;
  ngayBatDau: Date;
  ngayKetThuc: Date | null;
}

function siblingKey(parent: string | null, code: string): string {
  return `${parent ?? ''}\0${code}`;
}

export async function applyTemplate(
  prisma: PrismaService,
  scoped: ScopedPrisma,
  userId: string,
  template: { id: string; code: string; name: string; fieldCode: string | null },
  content: TemplateContent,
  input: { ma: string; ten: string; ngayKhoiCong: Date; chuDauTuId: string | null },
): Promise<AppliedProject> {
  const calendar = await newProjectCalendar(prisma);
  const preview = previewTemplate(calendar, input.ngayKhoiCong, content);
  const catalog = await loadCatalog(prisma);
  const fieldCode = template.fieldCode && catalog.linhVuc.some((item) => item.ma === template.fieldCode) ? template.fieldCode : null;
  const dates = new Map(preview.plan.congViec.map((task) => [task.ma, task]));
  const wbsNodes = orderByParent(content.cayHangMuc);
  const wbsIds = new Map(wbsNodes.map((node) => [node.ma, randomUUID()]));
  const seenWbs = new Set<string>();
  for (const node of wbsNodes) {
    const parent = node.maCha && wbsIds.has(node.maCha) ? node.maCha : null;
    const key = siblingKey(parent, node.maNut);
    if (seenWbs.has(key)) throw new BadRequestException(`Mã hạng mục "${node.maNut}" bị trùng trong cùng nút cha.`);
    seenWbs.add(key);
  }
  const tasks = orderByParent(content.tienDo.congViec);
  const taskIds = new Map(tasks.map((task) => [task.ma, randomUUID()]));
  const parents = new Set(tasks.map((task) => task.maCha).filter((code): code is string => !!code && taskIds.has(code)));
  const folders = orderByParent(content.cayThuMuc);
  const folderIds = new Map(folders.map((folder) => [folder.ma, randomUUID()]));
  const items = orderByParent(content.hoSoHoanThanh);
  const itemIds = new Map(items.map((item) => [item.ma, randomUUID()]));

  const created = await scoped.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: { code: input.ma, name: input.ten, investorId: input.chuDauTuId, fieldCode },
    });
    for (const node of wbsNodes) {
      await tx.wbsNode.create({
        data: {
          id: wbsIds.get(node.ma),
          projectId: project.id,
          parentId: node.maCha && wbsIds.has(node.maCha) ? wbsIds.get(node.maCha) : null,
          code: node.maNut,
          name: node.ten,
          kind: node.loai,
          chainageFromM: node.lyTrinhTuM,
          chainageToM: node.lyTrinhDenM,
          sortOrder: node.thuTu,
        },
      });
    }
    let scheduleId: string | null = null;
    if (tasks.length) {
      const schedule = await tx.schedule.create({
        data: {
          projectId: project.id,
          contractId: null,
          name: `Tiến độ từ mẫu ${template.name}`.slice(0, 300),
          status: 'NHAP',
          createdById: userId,
        },
      });
      scheduleId = schedule.id;
      for (const task of tasks) {
        const span = dates.get(task.ma);
        if (!span) continue;
        const kind = parents.has(task.ma) ? 'TOM_TAT' : task.loai === 'TOM_TAT' ? 'CONG_VIEC' : task.loai;
        await tx.scheduleTask.create({
          data: {
            id: taskIds.get(task.ma),
            projectId: project.id,
            scheduleId: schedule.id,
            wbsCode: task.ma,
            name: task.ten,
            parentId: task.maCha && taskIds.has(task.maCha) ? taskIds.get(task.maCha) : null,
            sortOrder: task.thuTu,
            kind,
            plannedStart: span.batDau,
            plannedEnd: span.ketThuc,
            wbsNodeId: task.maHangMuc && wbsIds.has(task.maHangMuc) ? wbsIds.get(task.maHangMuc) : null,
            critical: task.gang,
            progressMode: defaultProgressMode(kind),
            createdById: userId,
          },
        });
      }
      for (const dep of content.tienDo.phuThuoc) {
        const predecessorId = taskIds.get(dep.viecTruoc);
        const successorId = taskIds.get(dep.viecSau);
        if (!predecessorId || !successorId) continue;
        await tx.scheduleDependency.create({
          data: { projectId: project.id, scheduleId: schedule.id, predecessorId, successorId, kind: dep.kieu, lagDays: dep.doTreNgayLamViec },
        });
      }
      await normalizeTree(tx, schedule.id);
    }
    for (const folder of folders) {
      await tx.projectFolder.create({
        data: {
          id: folderIds.get(folder.ma),
          projectId: project.id,
          templateCode: folder.ma,
          name: folder.ten,
          parentId: folder.maCha && folderIds.has(folder.maCha) ? folderIds.get(folder.maCha) : null,
          sortOrder: folder.thuTu,
          kind: 'THUONG',
          collectKind: null,
          externalRoles: [],
          requiredPermission: null,
          createdById: userId,
        },
      });
    }
    // M27-1: sau thư mục của mẫu dự án, thêm mã hồ sơ còn thiếu. Mã đã có thì giữ nguyên.
    await seedMissingDossierFolders(tx as never, project.id, userId);
    for (const item of items) {
      await tx.completionItem.create({
        data: {
          id: itemIds.get(item.ma),
          projectId: project.id,
          parentId: item.maCha && itemIds.has(item.maCha) ? itemIds.get(item.maCha) : null,
          code: item.ma,
          name: item.ten,
          sortOrder: item.thuTu,
          isGroup: item.laNhom,
          responsible: item.ben,
          responsibleNote: null,
          required: item.batBuoc,
          status: 'CHUA_CO',
          autoSource: item.nguonTuGom,
          wbsNodeId: item.maHangMuc && wbsIds.has(item.maHangMuc) ? wbsIds.get(item.maHangMuc) : null,
          note: null,
          createdById: userId,
        },
      });
    }
    for (const waiver of content.buocKhongApDung) {
      await tx.projectSetupWaiver.create({
        data: { projectId: project.id, stepCode: waiver.maBuoc, reason: waiver.lyDo.slice(0, 500), userId },
      });
    }
    await writeAudit(tx, {
      entityType: 'Project', entityId: project.id, action: 'TAO_TU_MAU', projectId: project.id, userId,
      after: { ma: project.code, mauId: template.id, maMau: template.code },
    });
    return { id: project.id, scheduleId };
  });

  return {
    duAnId: created.id, ma: input.ma, ten: input.ten, mauId: template.id, tienDoId: created.scheduleId,
    soHangMuc: preview.soHangMuc, soCongViec: preview.soCongViec, soThuMuc: preview.soThuMuc,
    soHoSo: items.length, soBuoc: content.buocKhongApDung.length,
    ngayKhoiCong: preview.ngayKhoiCong, ngayBatDau: preview.ngayBatDau, ngayKetThuc: preview.ngayKetThuc,
  };
}

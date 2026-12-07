// M32-10, M32-14 (docs/67 mục 4.5 "Chung"): bộ lọc dùng chung của các báo cáo nhóm MAU_CONG_TY — dự án (tùy chọn), khu vực và đội
// nhập theo MÃ đơn vị (như báo cáo M32-9). Lọc bằng hàm M32-3 `unitFilterProjects` (gồm đơn vị con còn hiệu lực); chỉ THU HẸP phạm vi
// người xem đã có (danh sách dự án vẫn đi qua lớp lọc phạm vi ở nơi gọi), không cấp thêm quyền.
import { BadRequestException } from '@nestjs/common';
import { unitFilterProjects } from '../../access/region-scope.js';
import { zUuid } from '../../common/validation.js';
import type { PrismaService } from '../../prisma/prisma.service.js';

export interface UnitFilterParams {
  projectId: string | null;
  khuVuc: string | null;
  doi: string | null;
}

function strParam(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** Đọc và kiểm dạng ba tham số lọc (mã đơn vị chỉ kiểm độ dài; tồn tại hay không kiểm ở `projectIdsForFilter`). */
export function parseUnitFilter(raw: Record<string, unknown>): UnitFilterParams {
  const projectId = strParam(raw, 'projectId');
  if (projectId && !zUuid.safeParse(projectId).success) throw new BadRequestException('Mã dự án không hợp lệ.');
  const khuVuc = strParam(raw, 'khuVuc');
  const doi = strParam(raw, 'doi');
  for (const code of [khuVuc, doi]) if (code && code.length > 80) throw new BadRequestException('Mã khu vực, đội quá dài.');
  return { projectId, khuVuc, doi };
}

/** Danh sách mã dự án cần giới hạn (null = không giới hạn thêm). Mã khu vực/đội không có hoặc sai loại → 400. */
export async function projectIdsForFilter(prisma: PrismaService, p: UnitFilterParams): Promise<string[] | null> {
  const unitIds: (string | undefined)[] = [];
  for (const [code, type, label] of [[p.khuVuc, 'KHU_VUC', 'khu vực'], [p.doi, 'DOI_THI_CONG', 'đội thi công']] as const) {
    if (!code) { unitIds.push(undefined); continue; }
    const unit = await prisma.orgUnit.findUnique({ where: { code }, select: { id: true, type: true } });
    if (!unit || unit.type !== type) throw new BadRequestException(`Không tìm thấy ${label} có mã "${code}".`);
    unitIds.push(unit.id);
  }
  const filter = await unitFilterProjects(prisma, unitIds[0], unitIds[1]);
  if (filter.invalid) throw new BadRequestException('Mã khu vực, đội không hợp lệ.');
  if (filter.ids) return [...filter.ids].filter((id) => !p.projectId || id === p.projectId);
  return p.projectId ? [p.projectId] : null;
}

/** Tham số lọc ghi lại vào kết quả (để liên kết nguồn chạy lại đúng phạm vi). */
export function unitFilterParamsOut(p: UnitFilterParams): Record<string, string> {
  return { ...(p.projectId ? { projectId: p.projectId } : {}), ...(p.khuVuc ? { khuVuc: p.khuVuc } : {}), ...(p.doi ? { doi: p.doi } : {}) };
}

/** Phần nhãn tham số lọc. */
export function unitFilterLabels(p: UnitFilterParams): string[] {
  return [...(p.khuVuc ? [`Khu vực ${p.khuVuc}`] : []), ...(p.doi ? [`Đội ${p.doi}`] : []), p.projectId ? 'Một dự án đã chọn' : 'Mọi dự án trong phạm vi quyền'];
}

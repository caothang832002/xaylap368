// M19-3c (docs/52 mục 3.3): lưu tệp vào bảng tệp hồ sơ nhân viên (EmployeeFile — không thuộc dự án, kiểm quyền theo hồ sơ nhân viên) cho
// tệp quyết định điều động và minh chứng công trình đã làm. Phiên tự động quyết dùng bảng tệp hồ sơ có sẵn thay vì nới Attachment (Attachment
// thuộc lớp lọc dự án, bắt buộc projectId): tải về đi qua `nhan-vien/tep/:fileId` đã khai báo sensitive-routes.ts nhóm HO_SO_NHAN_SU.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { can, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { writeAudit } from '../common/audit.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export const EMPLOYEE_FILE_MAX_BYTES = 20 * 1024 * 1024;
/** Nhóm tệp của quyết định điều động (cùng mã với nhóm "Quyết định" trong cấu hình nhanSu.nhomTep mặc định). */
export const DECISION_FILE_GROUP = 'QUYET_DINH';
/** Nhóm tệp của minh chứng công trình đã làm. */
export const EVIDENCE_FILE_GROUP = 'MINH_CHUNG_CONG_TRINH';

export interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export type EmployeeFileRow = Awaited<ReturnType<PrismaService['employeeFile']['findUniqueOrThrow']>>;

export async function storeEmployeeFile(
  db: PrismaService,
  input: { employeeId: string; fileGroup: string; file: UploadedBlob | undefined; userId: string; assignmentId?: string | null; projectHistoryId?: string | null; projectId?: string | null },
): Promise<EmployeeFileRow> {
  const file = input.file;
  if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
  const hash = sha256(file.buffer);
  const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
  await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
  await writeFile(join(uploadDir(), storageKey), file.buffer);
  const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  return db.$transaction(async (tx) => {
    const created = await tx.employeeFile.create({
      data: {
        employeeId: input.employeeId, fileGroup: input.fileGroup, fileName, mimeType: file.mimetype || 'application/octet-stream', size: file.size, sha256: hash, storageKey,
        uploadedById: input.userId, assignmentId: input.assignmentId ?? null, projectHistoryId: input.projectHistoryId ?? null,
      },
    });
    await writeAudit(tx, {
      entityType: 'Employee', entityId: input.employeeId, action: 'DINH_KEM_TEP', projectId: input.projectId ?? null, userId: input.userId,
      after: { tep: fileName, nhom: input.fileGroup, sha256: hash, kichThuoc: file.size, dieuDongId: input.assignmentId ?? null, congTrinhId: input.projectHistoryId ?? null },
    });
    return created;
  });
}

export function employeeFileView(r: EmployeeFileRow) {
  return {
    id: r.id, nhanVienId: r.employeeId, nhom: r.fileGroup, tenTep: r.fileName, loaiTep: r.mimeType, kichThuoc: r.size, luc: r.createdAt.toISOString(),
    dieuDongId: r.assignmentId, congTrinhId: r.projectHistoryId, duongDanTai: `/nhan-vien/tep/${r.id}`,
  };
}

/**
 * M19-3c: ai xem, tải được tệp quyết định của một điều động NHAN_VIEN — người lập, sửa được điều động (DIEU_DONG_NHAN_VIEN ở dự án đến,
 * hoặc toàn công ty với điều động về đơn vị), người xem hồ sơ nhân viên toàn công ty, hoặc chính nhân viên. Dùng chung cho tải tệp
 * `nhan-vien/tep/:fileId`.
 */
export async function canSeeDecisionFiles(db: PrismaService, me: UserContext, row: { projectId: string | null; employeeId: string | null }): Promise<boolean> {
  if (me.external) return false;
  if (can(me, 'NHAN_SU_HO_SO_XEM', null) || can(me, 'NHAN_SU_HO_SO_SUA', null)) return true;
  if (can(me, 'DIEU_DONG_NHAN_VIEN', row.projectId)) return true;
  if (!row.employeeId) return false;
  const e = await db.employee.findUnique({ where: { id: row.employeeId }, select: { userId: true } });
  return !!e?.userId && e.userId === me.userId;
}

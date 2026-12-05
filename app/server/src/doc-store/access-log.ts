// M28-8 (docs/61 mục 4.10): nhật ký truy cập tài liệu kho hồ sơ theo ĐỘ MẬT của từng tài liệu.
// Mọi lần xem chi tiết, xem trực tuyến, tải tài liệu HAN_CHE hoặc MAT (mọi đường: kho công ty/đơn vị, hồ sơ dự án M27, đường dẫn tệp chung
// /tep/:id) ghi AccessLog nhóm HO_SO_MAT có mã tài liệu trong `detail`. Tài liệu BINH_THUONG không ghi. Vì nhóm phụ thuộc độ mật của
// từng tài liệu (không chỉ theo đường dẫn) nên ghi trực tiếp ở bộ điều khiển, không khai đường dẫn ở SENSITIVE_ROUTES.
import type { Prisma } from '../generated/prisma/client.js';
import type { UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';

type Db = Pick<PrismaService, 'accessLog'> | Pick<Prisma.TransactionClient, 'accessLog'>;

export interface ConfidentialDocRef {
  id: string;
  confidentiality: string;
  projectId: string | null;
}

export function isConfidential(confidentiality: string): boolean {
  return confidentiality === 'HAN_CHE' || confidentiality === 'MAT';
}

/** Ghi AccessLog HO_SO_MAT khi tài liệu HAN_CHE/MAT. Trả về có ghi hay không. */
export async function logConfidentialDocument(
  db: Db,
  me: UserContext,
  document: ConfidentialDocRef,
  access: { kind: 'XEM_NHAY_CAM' | 'XUAT_NHAY_CAM'; path: string; versionId?: string | null; action: string },
): Promise<boolean> {
  if (!isConfidential(document.confidentiality)) return false;
  await db.accessLog.create({
    data: {
      kind: access.kind,
      userId: me.userId,
      username: me.username,
      category: 'HO_SO_MAT',
      projectId: document.projectId,
      method: 'GET',
      path: access.path,
      detail: { taiLieuId: document.id, phienBanId: access.versionId ?? null, doMat: document.confidentiality, thaoTac: access.action },
    },
  });
  return true;
}

/** Từ mã phiên bản (tệp của đường dẫn chung /tep/:id) ra tài liệu — để ghi nhật ký theo độ mật. */
export async function logConfidentialVersion(
  prisma: PrismaService,
  me: UserContext,
  versionId: string,
  access: { kind: 'XEM_NHAY_CAM' | 'XUAT_NHAY_CAM'; path: string; action: string },
): Promise<boolean> {
  const version = await prisma.projectDocumentVersion.findUnique({
    where: { id: versionId },
    select: { document: { select: { id: true, confidentiality: true, projectId: true } } },
  });
  if (!version) return false;
  return logConfidentialDocument(prisma, me, version.document, { ...access, versionId });
}

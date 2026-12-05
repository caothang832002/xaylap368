// M27-1 (docs/58 mục F.3, F.4): cây mẫu hồ sơ dự án, khóa cấu hình `hoSoDuAn.cayMau`.
// Sửa mẫu không viết lại cây của dự án đã có. Tạo dự án (kể cả từ mẫu C.3) chỉ thêm những mã còn thiếu.
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { EXTERNAL_ROLES, type ExternalRole } from '../access/external-access.js';
import { PERMISSIONS } from '../access/permissions.js';
import { parseInput } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { orderByParent } from '../projects/template-content.js';

export const DOSSIER_TEMPLATE_KEY = 'hoSoDuAn.cayMau';

export const COLLECT_KINDS = [
  'HOP_DONG',
  'TIEN_DO',
  'DU_TOAN',
  'BAN_VE',
  'HOI_DAP',
  'DE_TRINH',
  'VAT_LIEU',
  'NGHIEM_THU',
  'THAY_DOI',
  'BAO_CAO',
  'AN_TOAN',
  'HO_SO_HOAN_THANH',
  // M28-3 (docs/61 mục 4.5, 10): thư mục 15 gom mục sổ văn thư (đến, đi, nội bộ) của dự án.
  'VAN_THU',
] as const;
export type CollectKind = (typeof COLLECT_KINDS)[number];

/** Nhóm tự gom có đơn giá hoặc giá trị hợp đồng: gói nén ghi nhật ký truy cập DON_GIA. */
export const SENSITIVE_COLLECT_KINDS: readonly CollectKind[] = ['HOP_DONG', 'DU_TOAN', 'THAY_DOI'];

export const COLLECT_LABELS: Record<CollectKind, string> = {
  HOP_DONG: 'Hợp đồng',
  TIEN_DO: 'Tiến độ',
  DU_TOAN: 'Dự toán, chi phí',
  BAN_VE: 'Bản vẽ',
  HOI_DAP: 'Hỏi đáp kỹ thuật',
  DE_TRINH: 'Đề trình',
  VAT_LIEU: 'Hồ sơ vật liệu',
  NGHIEM_THU: 'Nghiệm thu',
  THAY_DOI: 'Thay đổi hợp đồng',
  BAO_CAO: 'Báo cáo',
  AN_TOAN: 'An toàn, môi trường',
  HO_SO_HOAN_THANH: 'Hồ sơ hoàn thành',
  VAN_THU: 'Văn thư đến – đi',
};

export interface DossierTemplateNode {
  ma: string;
  ten: string;
  maCha: string | null;
  thuTu: number;
  tuGom: CollectKind | null;
  vaiTroNgoai: ExternalRole[];
  quyenXem: string | null;
}

const roleEnum = z.enum(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU']);
const collectEnum = z.enum(COLLECT_KINDS);

const NodeInput = z.object({
  ma: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Mã thư mục chỉ gồm chữ, số, gạch, tối đa 40 ký tự.'),
  ten: z.string().trim().min(1, 'Thiếu tên thư mục.').max(200),
  maCha: z.string().trim().min(1).max(40).nullable(),
  thuTu: z.number().int().min(0).max(100_000),
  tuGom: collectEnum.nullable(),
  vaiTroNgoai: z.array(roleEnum).max(3).default([]),
  quyenXem: z.string().trim().min(1).max(80).nullable(),
});

export const DossierTemplateBody = z.object({
  nut: z.array(NodeInput).max(2000),
});

/** 15 thư mục mặc định (docs/58 mục F.3). Mã ổn định để bổ sung từ mẫu không tạo trùng. */
export function defaultDossierNodes(): DossierTemplateNode[] {
  const row = (ma: string, ten: string, tuGom: CollectKind | null, quyenXem: string | null = null): DossierTemplateNode => ({
    ma, ten, maCha: null, thuTu: Number(ma), tuGom, vaiTroNgoai: [], quyenXem,
  });
  return [
    row('01', 'Pháp lý dự án và giấy phép', null),
    row('02', 'Hợp đồng và phụ lục', 'HOP_DONG'),
    row('03', 'Tiến độ và kế hoạch', 'TIEN_DO'),
    row('04', 'Dự toán và chi phí', 'DU_TOAN', 'CHI_PHI_XEM'),
    row('05', 'Tiêu chuẩn, chỉ dẫn kỹ thuật', null),
    row('06', 'Bản vẽ', 'BAN_VE'),
    row('07', 'Hỏi đáp kỹ thuật, làm rõ thiết kế', 'HOI_DAP'),
    row('08', 'Đề trình', 'DE_TRINH'),
    row('09', 'Chất lượng, thí nghiệm, vật liệu', 'VAT_LIEU'),
    row('10', 'Nghiệm thu', 'NGHIEM_THU'),
    row('11', 'Thay đổi hợp đồng', 'THAY_DOI'),
    row('12', 'Báo cáo', 'BAO_CAO'),
    row('13', 'An toàn, môi trường', 'AN_TOAN'),
    row('14', 'Hồ sơ hoàn thành', 'HO_SO_HOAN_THANH'),
    row('15', 'Thư từ, công văn đi – đến', 'VAN_THU'), // M28-3: tự gom sổ văn thư của dự án
  ];
}

export function assertDossierTemplate(nodes: readonly DossierTemplateNode[]): void {
  const seen = new Set<string>();
  const byMa = new Map(nodes.map((node) => [node.ma, node]));
  if (byMa.size !== nodes.length) {
    for (const node of nodes) {
      if (seen.has(node.ma)) throw new BadRequestException(`Mã thư mục "${node.ma}" bị lặp.`);
      seen.add(node.ma);
    }
  }
  const permissions = new Set<string>(PERMISSIONS);
  for (const node of nodes) {
    if (node.quyenXem && !permissions.has(node.quyenXem)) {
      throw new BadRequestException(`Quyền xem "${node.quyenXem}" không có trong hệ thống.`);
    }
    if (node.maCha && !byMa.has(node.maCha)) throw new BadRequestException(`Thư mục cha "${node.maCha}" không có trong cây mẫu.`);
    const walk = new Set<string>();
    let parent = node.maCha;
    while (parent) {
      if (parent === node.ma || walk.has(parent)) throw new BadRequestException(`Cây mẫu bị vòng tại "${node.ma}".`);
      walk.add(parent);
      parent = byMa.get(parent)?.maCha ?? null;
    }
  }
}

function normalize(nodes: z.infer<typeof DossierTemplateBody>['nut']): DossierTemplateNode[] {
  return nodes.map((node) => ({
    ma: node.ma,
    ten: node.ten,
    maCha: node.maCha,
    thuTu: node.thuTu,
    tuGom: node.tuGom,
    vaiTroNgoai: [...new Set(node.vaiTroNgoai)],
    quyenXem: node.quyenXem,
  }));
}

/** Đọc cây đang lưu. Thiếu hoặc hỏng thì dùng 15 thư mục mặc định (tạo dự án không bị kẹt). */
export async function dossierTemplateNodes(db: { appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: unknown } | null> } }): Promise<DossierTemplateNode[]> {
  const row = await db.appSetting.findUnique({ where: { key: DOSSIER_TEMPLATE_KEY } });
  if (!row) return defaultDossierNodes();
  const parsed = DossierTemplateBody.safeParse(row.value);
  if (!parsed.success) return defaultDossierNodes();
  try {
    const nodes = normalize(parsed.data.nut);
    assertDossierTemplate(nodes);
    return nodes;
  } catch {
    return defaultDossierNodes();
  }
}

/** Kiểm cây gửi lên và trả về bản đã chuẩn hóa. */
export function acceptedTemplate(value: unknown): DossierTemplateNode[] {
  const nodes = normalize(parseInput(DossierTemplateBody, value).nut);
  assertDossierTemplate(nodes);
  return nodes;
}

export function templateValue(nodes: readonly DossierTemplateNode[]): Prisma.InputJsonValue {
  return { nut: nodes.map((node) => ({ ...node })) } as Prisma.InputJsonValue;
}

/** Thêm vào dự án những mã mẫu chưa có. Không đổi thư mục đã có. Trả về mã vừa thêm. */
export async function seedMissingDossierFolders(
  db: {
    appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: unknown } | null> };
    projectFolder: {
      findMany(args: { where: { projectId: string }; select: { id: true; templateCode: true } }): Promise<{ id: string; templateCode: string | null }[]>;
      create(args: { data: Record<string, unknown> }): Promise<unknown>;
    };
  },
  projectId: string,
  userId: string | null,
): Promise<string[]> {
  const nodes = orderByParent(await dossierTemplateNodes(db));
  const existing = await db.projectFolder.findMany({ where: { projectId }, select: { id: true, templateCode: true } });
  const ids = new Map<string, string>();
  for (const folder of existing) if (folder.templateCode) ids.set(folder.templateCode, folder.id);
  const added: string[] = [];
  for (const node of nodes) {
    if (ids.has(node.ma)) continue;
    const id = randomUUID();
    await db.projectFolder.create({
      data: {
        id,
        projectId,
        templateCode: node.ma,
        name: node.ten,
        parentId: node.maCha ? ids.get(node.maCha) ?? null : null,
        sortOrder: node.thuTu,
        kind: node.tuGom ? 'TU_GOM' : 'THUONG',
        collectKind: node.tuGom,
        externalRoles: node.vaiTroNgoai,
        requiredPermission: node.quyenXem,
        externalUpload: false,
        createdById: userId,
      },
    });
    ids.set(node.ma, id);
    added.push(node.ma);
  }
  return added;
}

export function isExternalRoleCode(role: string): role is ExternalRole {
  return (EXTERNAL_ROLES as readonly string[]).includes(role);
}

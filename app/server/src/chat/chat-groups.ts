// M29-2 (docs/62 mục 3.1, 4.1): nhóm dự án và nhóm phòng tự gom, cuộc trò chuyện gắn đối tượng.
// Đồng bộ chạy sau khi giao dịch nghiệp vụ đã xong, trong giao dịch riêng. Không nhập chat.service (tránh vòng import).
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { isExternalRole } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { loadUserContext } from '../auth/auth.guard.js';
import { Prisma } from '../generated/prisma/client.js';
import type { ChatMemberRole, ChatMemberSource, Role } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CONSTRUCTION_PHASE_CODE } from '../projects/setup.js';
import { knownRole, lienLacConfig, type LienLacConfig } from './chat-config.js';
import { ghiSuKienLienLac, ghiThanhVien, phatSuKienLienLac } from './chat-realtime.js';
import { canViewChatObject, chatObjectFacts, isChatObjectType } from './chat-object-access.js';
import { MAX_GROUP_MEMBERS, searchTextOf } from './chat-rules.js';

type Db = PrismaService | Prisma.TransactionClient;

const TX = { timeout: 20_000, maxWait: 20_000 };
const MODULE_OFF = 'Phân hệ nhắn tin đang tắt.';
const OPENED_GROUP = 'Đã mở nhóm điều hành.';

// Quản trị nhóm dự án: tạm lấy giám đốc dự án và chỉ huy trưởng khi vai trò đó nằm trong danh sách gom. Chờ 368 chốt.
const PROJECT_GROUP_ADMIN_ROLES = new Set<Role>(['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG']);

interface DesiredMember {
  role: ChatMemberRole;
  name: string;
}

interface MemberSnap {
  id: string;
  userId: string;
  role: ChatMemberRole;
  source: ChatMemberSource;
  leftAt: Date | null;
}

interface AutoGroupSpec {
  kind: 'DU_AN' | 'DON_VI';
  where: Prisma.ChatConversationWhereInput;
  open: boolean;
  name: string;
  projectId: string | null;
  orgUnitId: string | null;
  createEvenIfEmpty: boolean;
  archiveText: string;
  reopenText: string;
  loadDesired: (db: Db) => Promise<Map<string, DesiredMember>>;
}

export function projectGroupName(code: string): string {
  return `${code} — Điều hành`.slice(0, 120);
}

export function unitGroupName(code: string, name: string): string {
  return `${code} — ${name}`.slice(0, 120);
}

function gomRoles(config: LienLacConfig): Role[] {
  return config.nhomTuGom.vaiTroGom.filter((role): role is Role => knownRole(role) && !isExternalRole(role));
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

async function once<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return run();
  }
}

async function lockConversation(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "ChatConversation" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function postSystem(tx: Prisma.TransactionClient, conversationId: string, senderId: string | null, body: string, at: Date): Promise<void> {
  await lockConversation(tx, conversationId);
  const row = await tx.chatConversation.findUnique({ where: { id: conversationId }, select: { lastSeq: true } });
  if (!row) return;
  const seq = row.lastSeq + 1;
  await tx.chatConversation.update({ where: { id: conversationId }, data: { lastSeq: seq, lastMessageAt: at } });
  const created = await tx.chatMessage.create({ data: { conversationId, seq, senderId, kind: 'HE_THONG', body, searchText: searchTextOf([body]), createdAt: at } });
  await ghiSuKienLienLac(tx, { kind: 'TIN_MOI', conversationId, userId: senderId, payload: { tinId: created.id }, at });
  if (senderId) {
    const read = await tx.chatMember.updateMany({ where: { conversationId, userId: senderId, leftAt: null, lastReadSeq: { lt: seq } }, data: { lastReadSeq: seq } });
    if (read.count > 0) {
      await ghiSuKienLienLac(tx, { kind: 'DA_XEM', conversationId, userId: senderId, payload: { nguoiId: senderId, docDen: seq }, at });
    }
  }
}

async function projectDesired(db: Db, projectId: string, roles: Role[]): Promise<Map<string, DesiredMember>> {
  const desired = new Map<string, DesiredMember>();
  if (!roles.length) return desired;
  const rows = await db.roleAssignment.findMany({
    where: { projectId, role: { in: roles }, user: { active: true, external: false } },
    select: { userId: true, role: true, user: { select: { fullName: true } } },
  });
  for (const row of rows) {
    if (isExternalRole(row.role)) continue;
    const admin = PROJECT_GROUP_ADMIN_ROLES.has(row.role);
    const current = desired.get(row.userId);
    if (!current) desired.set(row.userId, { role: admin ? 'QUAN_TRI_NHOM' : 'THANH_VIEN', name: row.user.fullName });
    else if (admin) current.role = 'QUAN_TRI_NHOM';
  }
  return desired;
}

async function unitDesired(db: Db, orgUnitId: string): Promise<Map<string, DesiredMember>> {
  const unit = await db.orgUnit.findUnique({ where: { id: orgUnitId }, select: { headEmployee: { select: { userId: true } } } });
  const headUserId = unit?.headEmployee?.userId ?? null;
  const rows = await db.employee.findMany({
    where: { orgUnitId, status: { not: 'DA_NGHI' }, userId: { not: null }, user: { active: true, external: false } },
    select: { userId: true, user: { select: { fullName: true } } },
  });
  const desired = new Map<string, DesiredMember>();
  for (const row of rows) {
    if (!row.userId || !row.user) continue;
    desired.set(row.userId, { role: row.userId === headUserId ? 'QUAN_TRI_NHOM' : 'THANH_VIEN', name: row.user.fullName });
  }
  return desired;
}

async function applyDesired(
  tx: Prisma.TransactionClient,
  conversationId: string,
  members: MemberSnap[],
  desired: Map<string, DesiredMember>,
  actorId: string | null,
  now: Date,
): Promise<void> {
  for (const [userId, want] of desired) {
    const row = members.find((member) => member.userId === userId);
    if (row && !row.leftAt && row.source === 'TU_GOM') {
      if (row.role !== want.role) {
        await tx.chatMember.update({ where: { id: row.id }, data: { role: want.role } });
        await ghiThanhVien(tx, conversationId, userId, want.role, 'TU_GOM', false, now);
      }
      continue;
    }
    if (row && !row.leftAt && row.source === 'TU_THEM') {
      await tx.chatMember.update({ where: { id: row.id }, data: { source: 'TU_GOM', role: want.role } });
      await ghiThanhVien(tx, conversationId, userId, want.role, 'TU_GOM', false, now);
      continue;
    }
    if (row) {
      await tx.chatMember.update({ where: { id: row.id }, data: { leftAt: null, joinedAt: now, source: 'TU_GOM', role: want.role } });
    } else {
      await tx.chatMember.create({ data: { conversationId, userId, role: want.role, source: 'TU_GOM', joinedAt: now } });
    }
    await ghiThanhVien(tx, conversationId, userId, want.role, 'TU_GOM', false, now);
    await postSystem(tx, conversationId, actorId, `${want.name} đã được thêm vào nhóm.`, now);
  }
  const leaving = members.filter((member) => !member.leftAt && member.source === 'TU_GOM' && !desired.has(member.userId));
  if (!leaving.length) return;
  const names = await tx.user.findMany({ where: { id: { in: leaving.map((member) => member.userId) } }, select: { id: true, fullName: true } });
  const nameOf = new Map(names.map((row) => [row.id, row.fullName]));
  for (const member of leaving) {
    await tx.chatMember.update({ where: { id: member.id }, data: { leftAt: now } });
    await ghiThanhVien(tx, conversationId, member.userId, member.role, member.source, true, now);
    await postSystem(tx, conversationId, actorId, `${nameOf.get(member.userId) ?? 'Người dùng'} đã được đưa ra khỏi nhóm.`, now);
  }
}

async function writeAutoGroup(prisma: PrismaService, spec: AutoGroupSpec, actorId: string | null): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const existing = await tx.chatConversation.findFirst({ where: spec.where, include: { members: true } });
    if (!spec.open) {
      if (existing && !existing.archivedAt) {
        await lockConversation(tx, existing.id);
        await tx.chatConversation.update({ where: { id: existing.id }, data: { archivedAt: now } });
        await postSystem(tx, existing.id, actorId, spec.archiveText, now);
      }
      return;
    }
    if (!existing) {
      const desired = await spec.loadDesired(tx);
      if (!spec.createEvenIfEmpty && desired.size === 0) return;
      const created = await tx.chatConversation.create({
        data: {
          kind: spec.kind,
          name: spec.name,
          projectId: spec.projectId,
          orgUnitId: spec.orgUnitId,
          createdById: actorId,
          ...(desired.size
            ? { members: { create: [...desired.entries()].map(([userId, want]) => ({ userId, role: want.role, source: 'TU_GOM' as const, joinedAt: now })) } }
            : {}),
        },
      });
      for (const [userId, want] of desired) await ghiThanhVien(tx, created.id, userId, want.role, 'TU_GOM', false, now);
      await postSystem(tx, created.id, actorId, OPENED_GROUP, now);
      return;
    }
    await lockConversation(tx, existing.id);
    const fresh = await tx.chatConversation.findUnique({ where: { id: existing.id }, include: { members: true } });
    if (!fresh) return;
    const desired = await spec.loadDesired(tx);
    if (fresh.archivedAt) {
      await tx.chatConversation.update({ where: { id: fresh.id }, data: { archivedAt: null, name: spec.name } });
      await postSystem(tx, fresh.id, actorId, spec.reopenText, now);
    } else if (fresh.name !== spec.name) {
      await tx.chatConversation.update({ where: { id: fresh.id }, data: { name: spec.name } });
    }
    await applyDesired(tx, fresh.id, fresh.members, desired, actorId, now);
  }, TX);
  phatSuKienLienLac(prisma);
}

export async function syncProjectGroup(prisma: PrismaService, projectId: string, actorId: string | null): Promise<void> {
  const config = await lienLacConfig(prisma);
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, phaseCode: true } });
  if (!project) return;
  const open = config.nhomTuGom.batNhomDuAn && project.phaseCode === CONSTRUCTION_PHASE_CODE;
  if (!open) {
    const live = await prisma.chatConversation.findFirst({ where: { kind: 'DU_AN', projectId, archivedAt: null }, select: { id: true } });
    if (!live) return;
  }
  const roles = gomRoles(config);
  await once(() => writeAutoGroup(prisma, {
    kind: 'DU_AN',
    where: { kind: 'DU_AN', projectId },
    open,
    name: projectGroupName(project.code),
    projectId,
    orgUnitId: null,
    createEvenIfEmpty: true,
    archiveText: config.nhomTuGom.batNhomDuAn ? 'Dự án đã kết thúc, nhóm được lưu trữ.' : 'Nhóm dự án tự gom đang tắt, nhóm được lưu trữ.',
    reopenText: 'Dự án đang thi công, nhóm được mở lại.',
    loadDesired: (db) => projectDesired(db, projectId, roles),
  }, actorId));
}

export async function syncOrgUnitGroup(prisma: PrismaService, orgUnitId: string, actorId: string | null): Promise<void> {
  const config = await lienLacConfig(prisma);
  const unit = await prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true, code: true, name: true } });
  if (!unit) return;
  const open = config.nhomTuGom.batNhomPhong;
  if (!open) {
    const live = await prisma.chatConversation.findFirst({ where: { kind: 'DON_VI', orgUnitId, archivedAt: null }, select: { id: true } });
    if (!live) return;
  } else {
    const preview = await unitDesired(prisma, orgUnitId);
    if (preview.size === 0) {
      const any = await prisma.chatConversation.findFirst({ where: { kind: 'DON_VI', orgUnitId }, select: { id: true } });
      if (!any) return;
    }
  }
  await once(() => writeAutoGroup(prisma, {
    kind: 'DON_VI',
    where: { kind: 'DON_VI', orgUnitId },
    open,
    name: unitGroupName(unit.code, unit.name),
    projectId: null,
    orgUnitId,
    createEvenIfEmpty: false,
    archiveText: 'Nhóm phòng tự gom đang tắt, nhóm được lưu trữ.',
    reopenText: 'Nhóm phòng được mở lại.',
    loadDesired: (db) => unitDesired(db, orgUnitId),
  }, actorId));
}

export async function onRoleChanged(prisma: PrismaService, userId: string, projectId: string | null, actorId: string | null): Promise<void> {
  if (projectId) await syncProjectGroup(prisma, projectId, actorId);
  await evictLostObjectAccess(prisma, userId, actorId);
}

export async function onProjectPhaseChanged(prisma: PrismaService, projectId: string, actorId: string | null): Promise<void> {
  await syncProjectGroup(prisma, projectId, actorId);
}

export async function onEmployeePlacementChanged(prisma: PrismaService, orgUnitIds: Array<string | null>, actorId: string | null): Promise<void> {
  const ids = [...new Set(orgUnitIds.filter((id): id is string => Boolean(id)))];
  for (const id of ids) await syncOrgUnitGroup(prisma, id, actorId);
}

/** Vai trò đã bị xóa trước đó (xóa dữ liệu cá nhân): đồng bộ đúng các dự án đã chụp. */
export async function syncRemovedUser(
  prisma: PrismaService,
  input: { userId: string; projectIds: string[]; orgUnitId: string | null; actorId: string | null },
): Promise<void> {
  for (const projectId of input.projectIds) await syncProjectGroup(prisma, projectId, input.actorId);
  if (input.orgUnitId) await syncOrgUnitGroup(prisma, input.orgUnitId, input.actorId);
  await evictLostObjectAccess(prisma, input.userId, input.actorId);
}

export async function onUserAccessChanged(prisma: PrismaService, userId: string, actorId: string | null): Promise<void> {
  const [roles, employee] = await Promise.all([
    prisma.roleAssignment.findMany({ where: { userId }, select: { projectId: true } }),
    prisma.employee.findUnique({ where: { userId }, select: { orgUnitId: true } }),
  ]);
  const projectIds = [...new Set(roles.map((row) => row.projectId).filter((id): id is string => Boolean(id)))];
  await syncRemovedUser(prisma, { userId, projectIds, orgUnitId: employee?.orgUnitId ?? null, actorId });
}

export async function resyncAutoGroups(prisma: PrismaService, actorId: string | null): Promise<void> {
  const [construction, groupedProjects, linkedUnits, groupedUnits] = await Promise.all([
    prisma.project.findMany({ where: { phaseCode: CONSTRUCTION_PHASE_CODE }, select: { id: true } }),
    prisma.chatConversation.findMany({ where: { kind: 'DU_AN', projectId: { not: null } }, select: { projectId: true } }),
    prisma.employee.findMany({ where: { userId: { not: null }, status: { not: 'DA_NGHI' } }, select: { orgUnitId: true }, distinct: ['orgUnitId'] }),
    prisma.chatConversation.findMany({ where: { kind: 'DON_VI', orgUnitId: { not: null } }, select: { orgUnitId: true } }),
  ]);
  const projectIds = new Set<string>(construction.map((row) => row.id));
  for (const row of groupedProjects) if (row.projectId) projectIds.add(row.projectId);
  for (const id of projectIds) await syncProjectGroup(prisma, id, actorId);
  const unitIds = new Set<string>(linkedUnits.map((row) => row.orgUnitId));
  for (const row of groupedUnits) if (row.orgUnitId) unitIds.add(row.orgUnitId);
  for (const id of unitIds) await syncOrgUnitGroup(prisma, id, actorId);
}

/** Nguồn và vai trò khi quản trị thêm người vào nhóm tự gom. Người đã đủ điều kiện gom thì do hệ thống giữ. */
export async function autoMembership(
  db: Db,
  conversation: { kind: string; projectId: string | null; orgUnitId: string | null },
  userId: string,
): Promise<{ source: ChatMemberSource; role: ChatMemberRole }> {
  if (conversation.kind === 'DU_AN' && conversation.projectId) {
    const config = await lienLacConfig(db);
    const hit = (await projectDesired(db, conversation.projectId, gomRoles(config))).get(userId);
    if (hit) return { source: 'TU_GOM', role: hit.role };
  }
  if (conversation.kind === 'DON_VI' && conversation.orgUnitId) {
    const hit = (await unitDesired(db, conversation.orgUnitId)).get(userId);
    if (hit) return { source: 'TU_GOM', role: hit.role };
  }
  return { source: 'TU_THEM', role: 'THANH_VIEN' };
}

async function activeInternalNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, active: true, external: true } });
  if (rows.length !== ids.length || rows.some((row) => !row.active || row.external)) {
    throw new BadRequestException('Chỉ thêm được người trong công ty đang dùng được.');
  }
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

export async function evictLostObjectAccess(prisma: PrismaService, userId: string, actorId: string | null): Promise<void> {
  const memberships = await prisma.chatMember.findMany({
    where: { userId, leftAt: null, conversation: { kind: 'DOI_TUONG', archivedAt: null } },
    select: { id: true, conversationId: true, role: true, source: true, conversation: { select: { objectType: true, objectId: true } } },
  });
  if (!memberships.length) return;
  const viewer = await loadUserContext(prisma, userId);
  const name = (await prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } }))?.fullName ?? 'Người dùng';
  for (const row of memberships) {
    const loai = row.conversation.objectType;
    const ma = row.conversation.objectId;
    const allowed = Boolean(viewer && loai && ma && (await canViewChatObject(prisma, viewer, loai, ma)));
    if (allowed) continue;
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await lockConversation(tx, row.conversationId);
      const member = await tx.chatMember.findUnique({ where: { id: row.id }, select: { leftAt: true } });
      if (!member || member.leftAt) return;
      await tx.chatMember.update({ where: { id: row.id }, data: { leftAt: now } });
      await ghiThanhVien(tx, row.conversationId, userId, row.role, row.source, true, now);
      await postSystem(tx, row.conversationId, actorId, `${name} không còn quyền xem đối tượng nên đã được đưa ra khỏi cuộc trò chuyện.`, now);
    }, TX);
    phatSuKienLienLac(prisma);
  }
}

/** Mở hoặc vào lại cuộc trò chuyện đang mở của một đối tượng. Trả về mã cuộc trò chuyện. */
export async function openObjectConversation(prisma: PrismaService, me: UserContext, loai: string, objectId: string, inviteIds: string[]): Promise<string> {
  if (!isChatObjectType(loai)) throw new BadRequestException('Loại đối tượng không gắn được cuộc trò chuyện.');
  const config = await lienLacConfig(prisma);
  if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
  if (!(await canViewChatObject(prisma, me, loai, objectId))) throw new NotFoundException('Không tìm thấy đối tượng.');
  const invites = [...new Set(inviteIds.filter((id) => id !== me.userId))];
  if (invites.length + 1 > MAX_GROUP_MEMBERS) throw new BadRequestException(`Nhóm không quá ${MAX_GROUP_MEMBERS} người.`);
  const names = await activeInternalNames(prisma, invites);
  for (const id of invites) {
    const viewer = await loadUserContext(prisma, id);
    if (!viewer || !(await canViewChatObject(prisma, viewer, loai, objectId))) {
      throw new BadRequestException('Chỉ mời được người xem được đối tượng này.');
    }
  }
  const facts = await chatObjectFacts(prisma, loai, objectId);
  const run = async (): Promise<string> => prisma.$transaction(async (tx) => {
    const now = new Date();
    const existing = await tx.chatConversation.findFirst({
      where: { kind: 'DOI_TUONG', objectType: loai, objectId, archivedAt: null },
      include: { members: true },
    });
    if (!existing) {
      const created = await tx.chatConversation.create({
        data: {
          kind: 'DOI_TUONG',
          name: facts.title,
          projectId: facts.projectId,
          objectType: loai,
          objectId,
          createdById: me.userId,
          members: {
            create: [
              { userId: me.userId, role: 'QUAN_TRI_NHOM', source: 'TU_THEM', joinedAt: now },
              ...invites.map((userId) => ({ userId, role: 'THANH_VIEN' as const, source: 'TU_THEM' as const, joinedAt: now })),
            ],
          },
        },
      });
      await ghiThanhVien(tx, created.id, me.userId, 'QUAN_TRI_NHOM', 'TU_THEM', false, now);
      for (const id of invites) await ghiThanhVien(tx, created.id, id, 'THANH_VIEN', 'TU_THEM', false, now);
      await postSystem(tx, created.id, me.userId, 'Đã mở cuộc trò chuyện gắn đối tượng.', now);
      for (const id of invites) {
        await postSystem(tx, created.id, me.userId, `${names.get(id) ?? 'Người dùng'} đã được thêm vào cuộc trò chuyện.`, now);
      }
      return created.id;
    }
    await lockConversation(tx, existing.id);
    const fresh = await tx.chatConversation.findUnique({ where: { id: existing.id }, include: { members: true } });
    if (!fresh) return existing.id;
    if (fresh.name !== facts.title || (facts.projectId && fresh.projectId !== facts.projectId)) {
      await tx.chatConversation.update({ where: { id: fresh.id }, data: { name: facts.title, ...(facts.projectId ? { projectId: facts.projectId } : {}) } });
    }
    const active = new Set(fresh.members.filter((member) => !member.leftAt).map((member) => member.userId));
    const joining = [me.userId, ...invites].filter((id, index, all) => all.indexOf(id) === index && !active.has(id));
    if (active.size + joining.length > MAX_GROUP_MEMBERS) throw new BadRequestException(`Nhóm không quá ${MAX_GROUP_MEMBERS} người.`);
    for (const userId of joining) {
      const previous = fresh.members.find((member) => member.userId === userId);
      const hasOtherAdmin = fresh.members.some((member) => member.userId !== userId && !member.leftAt && member.role === 'QUAN_TRI_NHOM');
      const role: ChatMemberRole = userId === me.userId
        ? (previous ? previous.role : (hasOtherAdmin ? 'THANH_VIEN' : 'QUAN_TRI_NHOM'))
        : 'THANH_VIEN';
      if (previous) {
        await tx.chatMember.update({ where: { id: previous.id }, data: { leftAt: null, joinedAt: now, source: 'TU_THEM', role } });
      } else {
        await tx.chatMember.create({ data: { conversationId: fresh.id, userId, role, source: 'TU_THEM', joinedAt: now } });
      }
      const label = userId === me.userId ? me.fullName : (names.get(userId) ?? 'Người dùng');
      await ghiThanhVien(tx, fresh.id, userId, role, 'TU_THEM', false, now);
      await postSystem(tx, fresh.id, me.userId, `${label} đã được thêm vào cuộc trò chuyện.`, now);
    }
    return fresh.id;
  }, TX);
  const id = await once(run);
  phatSuKienLienLac(prisma);
  return id;
}

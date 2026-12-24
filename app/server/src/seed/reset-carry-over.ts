// DEMO-2 (anh Cao Thắng duyệt 24/12/2026): nạp lại dữ liệu giả lập gốc cho máy chạy thử mà không mất những thứ KHÔNG PHẢI dữ liệu thử.
// Cơ sở dữ liệu mới được nạp sạch ở bên cạnh; tệp này chép từ cơ sở dữ liệu cũ sang:
// - phiếu góp ý (cả tin trả lời, tệp đính kèm), giữ nguyên số phiếu GY-xxxx;
// - tài khoản: mật khẩu, trạng thái đang dùng, tài khoản tự lập thêm, vai trò và quyền cấp thêm (đúng như bản cũ, kể cả phần đã gỡ);
// - cấu hình: đơn vị, bảng hạn mức duyệt đang hiệu lực, các cấu hình toàn công ty, lịch sử nạp bộ cấu hình mẫu.
// Chứng từ người dùng nhập thử (đơn mua, nhật ký, nghiệm thu…) và dự án tự lập thêm thì KHÔNG chép: đó là phần cần làm sạch.
// Mã (id) của người dùng, đơn vị, dự án ở hai bên khác nhau nên đối chiếu theo tên đăng nhập, mã đơn vị, mã dự án rồi đổi trong cả phần JSON.
import { FEEDBACK_FILE_TYPE, FEEDBACK_MESSAGE_FILE_TYPE } from '../feedback/feedback.controller.js';
import { BACKFILL_KEY } from '../doc-store/semantic/indexer.js';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';

export interface CarryOverSummary {
  phieuGopY: number;
  tinNhan: number;
  tepGopY: number;
  donViThem: number;
  taiKhoanDaCo: number;
  taiKhoanThem: number;
  vaiTroThem: number;
  /** Vai trò, quyền lệnh nạp vừa cấp mà bản cũ đã gỡ: gỡ lại. */
  vaiTroGo: number;
  quyenThem: number;
  quyenGo: number;
  cauHinh: number;
  bangHanMuc: number;
  /** Mục không chép được và lý do, để người chạy đọc lại. */
  boQua: string[];
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Đổi mọi mã cũ sang mã mới trong một giá trị JSON. `la` = các mã không đối chiếu được. */
export function remapJson(value: unknown, ids: ReadonlyMap<string, string>): { value: unknown; la: string[] } {
  const unknown = new Set<string>();
  const text = JSON.stringify(value ?? null).replace(UUID, (id) => {
    const mapped = ids.get(id.toLowerCase());
    if (!mapped) unknown.add(id);
    return mapped ?? id;
  });
  return { value: JSON.parse(text), la: [...unknown] };
}

/** Xếp cha trước con (đơn vị có cha không nằm trong danh sách thì coi như gốc). */
export function parentsFirst<T extends { id: string; parentId: string | null }>(rows: readonly T[]): T[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: T[] = [];
  const seen = new Set<string>();
  const visit = (r: T) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    const parent = r.parentId ? byId.get(r.parentId) : undefined;
    if (parent) visit(parent);
    out.push(r);
  };
  rows.forEach(visit);
  return out;
}

const json = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue));

/**
 * Chép trong MỘT giao dịch ở cơ sở dữ liệu mới; bản cũ chỉ đọc. Chạy lại không tạo trùng. `check` chạy trong cùng giao dịch: ném lỗi thì bản mới
 * trở lại y như trước khi chép (không để lại mật khẩu, trạng thái tài khoản của bản cũ).
 */
export async function carryOver(from: PrismaClient, target: PrismaClient, check: (tx: Prisma.TransactionClient) => Promise<void> = async () => {}): Promise<CarryOverSummary> {
  return target.$transaction(
    async (tx) => {
      const summary = await copyAll(from, tx);
      await check(tx);
      return summary;
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
}

async function copyAll(from: PrismaClient, to: Prisma.TransactionClient): Promise<CarryOverSummary> {
  const s: CarryOverSummary = { phieuGopY: 0, tinNhan: 0, tepGopY: 0, donViThem: 0, taiKhoanDaCo: 0, taiKhoanThem: 0, vaiTroThem: 0, vaiTroGo: 0, quyenThem: 0, quyenGo: 0, cauHinh: 0, bangHanMuc: 0, boQua: [] };
  const ids = new Map<string, string>();
  const mapped = (id: string | null) => (id ? (ids.get(id) ?? null) : null);

  // 1. Đơn vị (khu vực, đội của bộ cấu hình mẫu) — trưởng đơn vị trỏ tới hồ sơ nhân viên nên không chép.
  const newUnits = new Map((await to.orgUnit.findMany({ select: { id: true, code: true } })).map((u) => [u.code, u.id]));
  for (const u of parentsFirst(await from.orgUnit.findMany())) {
    let id = newUnits.get(u.code);
    if (!id) {
      id = (await to.orgUnit.create({ data: { code: u.code, name: u.name, type: u.type, parentId: mapped(u.parentId), validFrom: u.validFrom, validTo: u.validTo, stateIdCode: u.stateIdCode } })).id;
      s.donViThem += 1;
    }
    ids.set(u.id, id);
  }

  // 2. Dự án cùng mã; gắn lại khu vực, đội khi bản mới còn trống.
  const newProjects = new Map((await to.project.findMany({ select: { id: true, code: true, regionUnitId: true, teamUnitId: true } })).map((p) => [p.code, p]));
  const missing: string[] = [];
  for (const p of await from.project.findMany({ select: { id: true, code: true, regionUnitId: true, teamUnitId: true } })) {
    const found = newProjects.get(p.code);
    if (!found) {
      missing.push(p.code);
      continue;
    }
    ids.set(p.id, found.id);
    const data = { ...(!found.regionUnitId && mapped(p.regionUnitId) ? { regionUnitId: mapped(p.regionUnitId) } : {}), ...(!found.teamUnitId && mapped(p.teamUnitId) ? { teamUnitId: mapped(p.teamUnitId) } : {}) };
    if (Object.keys(data).length) await to.project.update({ where: { id: found.id }, data });
  }
  if (missing.length) s.boQua.push(`${missing.length} dự án tự lập ở bản cũ không chép sang: ${missing.join(', ')}`);

  // 3. Tài khoản. Tài khoản ngoài cần đúng đối tác; không tìm được đối tác cùng mã thì không lập (tránh mở nhầm phạm vi).
  const newUsers = new Map((await to.user.findMany({ select: { id: true, username: true } })).map((u) => [u.username, u.id]));
  const partners = new Map((await to.partner.findMany({ select: { id: true, code: true } })).map((p) => [p.code, p.id]));
  for (const u of await from.user.findMany({ include: { partner: { select: { code: true } } }, orderBy: { createdAt: 'asc' } })) {
    if (u.personalDataErasedAt) continue;
    const found = newUsers.get(u.username);
    if (found) {
      await to.user.update({ where: { id: found }, data: { passwordHash: u.passwordHash, active: u.active, expiresAt: u.expiresAt } });
      ids.set(u.id, found);
      s.taiKhoanDaCo += 1;
      continue;
    }
    const partnerId = u.partner ? (partners.get(u.partner.code) ?? null) : null;
    if (u.external && !partnerId) {
      s.boQua.push(`tài khoản ngoài ${u.username}: không có đối tác tương ứng ở bản mới`);
      continue;
    }
    const made = await to.user.create({ data: { username: u.username, fullName: u.fullName, passwordHash: u.passwordHash, active: u.active, external: u.external, partnerId, expiresAt: u.expiresAt, createdAt: u.createdAt } });
    ids.set(u.id, made.id);
    s.taiKhoanThem += 1;
  }

  // Xác thực hai lớp đã bật thì phải còn (khóa mã hóa theo AUTH_SECRET của máy, không theo cơ sở dữ liệu).
  for (const f of await from.userTwoFactor.findMany()) {
    const userId = mapped(f.userId);
    if (userId) await to.userTwoFactor.upsert({ where: { userId }, create: { ...f, userId }, update: { ...f, userId } });
  }

  // 4. Vai trò, quyền cấp thêm: người có ở cả hai bên thì đúng như bản cũ — thêm phần còn thiếu, gỡ phần bản cũ đã gỡ (lệnh nạp vừa cấp lại).
  // Gắn với dự án không chép sang thì bỏ.
  const carried = new Set(ids.values());
  const wantedRoles = new Set<string>();
  const roleKey = (r: { userId: string; role: string; projectId: string | null; orgUnitId: string | null }) => [r.userId, r.role, r.projectId, r.orgUnitId].join('|');
  const seededRoles = await to.roleAssignment.findMany();
  const haveRoles = new Set(seededRoles.map(roleKey));
  for (const r of await from.roleAssignment.findMany()) {
    const row = { userId: mapped(r.userId), role: r.role, projectId: mapped(r.projectId), orgUnitId: mapped(r.orgUnitId) };
    // Mất dự án hoặc đơn vị mà vẫn ghi thì vai trò một dự án sẽ thành vai trò toàn công ty.
    if (!row.userId || (r.projectId && !row.projectId) || (r.orgUnitId && !row.orgUnitId)) continue;
    const data = { ...row, userId: row.userId };
    wantedRoles.add(roleKey(data));
    if (haveRoles.has(roleKey(data))) continue;
    haveRoles.add(roleKey(data));
    await to.roleAssignment.create({ data });
    s.vaiTroThem += 1;
  }
  const revokedRoles = seededRoles.filter((r) => carried.has(r.userId) && (!r.projectId || carried.has(r.projectId)) && (!r.orgUnitId || carried.has(r.orgUnitId)) && !wantedRoles.has(roleKey(r)));
  s.vaiTroGo = (await to.roleAssignment.deleteMany({ where: { id: { in: revokedRoles.map((r) => r.id) } } })).count;
  const grantKey = (g: { userId: string; projectId: string; permission: string }) => `${g.userId}|${g.projectId}|${g.permission}`;
  const seededGrants = await to.permissionGrant.findMany();
  const haveGrants = new Set(seededGrants.map(grantKey));
  const wantedGrants = new Set<string>();
  for (const g of await from.permissionGrant.findMany()) {
    const userId = mapped(g.userId);
    const projectId = mapped(g.projectId);
    if (!userId || !projectId) continue;
    wantedGrants.add(grantKey({ userId, projectId, permission: g.permission }));
    if (haveGrants.has(grantKey({ userId, projectId, permission: g.permission }))) continue;
    await to.permissionGrant.create({ data: { userId, projectId, permission: g.permission, grantedById: mapped(g.grantedById) } });
    s.quyenThem += 1;
  }
  const revokedGrants = seededGrants.filter((g) => carried.has(g.userId) && carried.has(g.projectId) && !wantedGrants.has(grantKey(g)));
  s.quyenGo = (await to.permissionGrant.deleteMany({ where: { id: { in: revokedGrants.map((g) => g.id) } } })).count;

  // 5. Cấu hình toàn công ty. Khóa `seed.*` là sổ ghi chép của lệnh nạp, dấu lập chỉ mục tìm theo nghĩa cũng phải theo bản mới.
  for (const a of await from.appSetting.findMany({ where: { NOT: [{ key: { startsWith: 'seed.' } }, { key: BACKFILL_KEY }] } })) {
    const { value, la } = remapJson(a.value, ids);
    if (la.length) {
      s.boQua.push(`cấu hình ${a.key}: trỏ tới dữ liệu không có ở bản mới, giữ giá trị của bản mới`);
      continue;
    }
    const data = { value: value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue) };
    await to.appSetting.upsert({ where: { key: a.key }, create: { key: a.key, ...data }, update: data });
    s.cauHinh += 1;
  }

  // 6. Bảng hạn mức đang hiệu lực: thay bảng cùng loại của bản mới.
  for (const p of await from.approvalPolicy.findMany({ where: { status: 'HIEU_LUC' }, include: { tiers: { include: { levels: true } } }, orderBy: [{ docType: 'asc' }, { version: 'asc' }] })) {
    if (await to.approvalPolicy.findUnique({ where: { id: p.id } })) continue;
    const tiers = p.tiers.map((t) => ({ t, conditions: remapJson(t.conditions, ids), levels: t.levels.map((l) => ({ l, branches: remapJson(l.branches, ids) })) }));
    if (tiers.some((t) => t.conditions.la.length || t.levels.some((l) => l.branches.la.length))) {
      s.boQua.push(`bảng hạn mức ${p.docType} phiên bản ${p.version}: trỏ tới đơn vị không có ở bản mới`);
      continue;
    }
    const same = await to.approvalPolicy.findMany({ where: { docType: p.docType }, select: { id: true, version: true, status: true } });
    const copied = new Set(ids.values());
    await to.approvalPolicy.updateMany({ where: { id: { in: same.filter((x) => x.status === 'HIEU_LUC' && !copied.has(x.id)).map((x) => x.id) } }, data: { status: 'HET_HIEU_LUC' } });
    await to.approvalPolicy.create({
      data: {
        id: p.id, docType: p.docType, version: same.some((x) => x.version === p.version) ? Math.max(...same.map((x) => x.version)) + 1 : p.version, effectiveFrom: p.effectiveFrom, status: p.status,
        basisNumber: p.basisNumber, basisNote: p.basisNote, note: p.note, createdById: mapped(p.createdById), submittedAt: p.submittedAt, approvedById: mapped(p.approvedById), approvedAt: p.approvedAt, createdAt: p.createdAt,
        tiers: {
          create: tiers.map(({ t, conditions, levels }) => ({
            seq: t.seq, kind: t.kind, conditions: conditions.value as Prisma.InputJsonValue,
            levels: { create: levels.map(({ l, branches }) => ({ seq: l.seq, roles: l.roles, scope: l.scope, mode: l.mode, remindAfterHours: l.remindAfterHours, approverKind: l.approverKind, branches: json(branches.value) })) },
          })),
        },
      },
    });
    ids.set(p.id, p.id);
    s.bangHanMuc += 1;
  }
  for (const c of await from.configTemplateLoad.findMany()) {
    const loadedById = mapped(c.loadedById);
    if (!loadedById || (await to.configTemplateLoad.findUnique({ where: { id: c.id } }))) continue;
    await to.configTemplateLoad.create({ data: { ...c, loadedById, results: c.results as Prisma.InputJsonValue, policyIds: c.policyIds.filter((id) => ids.has(id)) } });
  }

  // 7. Phiếu góp ý: giữ nguyên mã và số phiếu vì hộp thư trên GitHub, tệp trả lời đều nhắc theo số.
  for (const f of await from.feedback.findMany({ include: { messages: true }, orderBy: { seq: 'asc' } })) {
    if (await to.feedback.findUnique({ where: { id: f.id } })) continue;
    const { messages, ...row } = f;
    const reporterId = mapped(f.reporterId);
    if (!reporterId || messages.some((m) => !mapped(m.authorId))) throw new Error(`Phiếu góp ý số ${f.seq}: không đối chiếu được người gửi hoặc người trả lời. Dừng, không đổi cơ sở dữ liệu.`);
    await to.feedback.create({ data: { ...row, reporterId, handlerId: mapped(f.handlerId) } });
    for (const m of messages) await to.feedbackMessage.create({ data: { ...m, authorId: mapped(m.authorId)! } });
    s.phieuGopY += 1;
    s.tinNhan += messages.length;
  }
  for (const a of await from.attachment.findMany({ where: { entityType: { in: [FEEDBACK_FILE_TYPE, FEEDBACK_MESSAGE_FILE_TYPE] } } })) {
    if (await to.attachment.findUnique({ where: { id: a.id } })) continue;
    await to.attachment.create({ data: { ...a, projectId: mapped(a.projectId), uploadedById: mapped(a.uploadedById) } as Prisma.AttachmentUncheckedCreateInput });
    s.tepGopY += 1;
  }
  await to.$executeRaw`SELECT setval(pg_get_serial_sequence('"Feedback"', 'seq'), GREATEST((SELECT COALESCE(MAX(seq), 0) FROM "Feedback"), 1), (SELECT COUNT(*) > 0 FROM "Feedback"))`;
  return s;
}

// DEMO-2: nạp lại dữ liệu giả lập gốc cho máy chạy thử — cơ sở dữ liệu cũ được cất chứ không xóa; phiếu góp ý, tài khoản, vai trò, cấu hình
// được chép sang; chứng từ nhập thử thì không. Dùng hai cơ sở dữ liệu tạm riêng, không đụng cơ sở dữ liệu kiểm thử chung.
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../../app/server/src/generated/prisma/client.js';
import { createEmpty, databaseName, latestBackup, restore, stamp, swap, withDatabase } from '../../app/server/src/seed/reset-cli.js';
import { parentsFirst, remapJson } from '../../app/server/src/seed/reset-carry-over.js';
import { COMPANY_PROGRESS_KEY } from '../../app/server/src/seed/fake-company-loader.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

describe('DEMO-2: hàm thuần', () => {
  it('đổi mã trong JSON, báo mã không đối chiếu được', () => {
    expect(remapJson([{ loai: 'DON_VI', thuoc: [A] }], new Map([[A, B]]))).toEqual({ value: [{ loai: 'DON_VI', thuoc: [B] }], la: [] });
    expect(remapJson({ x: A, y: C }, new Map([[A, B]]))).toEqual({ value: { x: B, y: C }, la: [C] });
    expect(remapJson(null, new Map())).toEqual({ value: null, la: [] });
  });

  it('đơn vị cha đứng trước con', () => {
    expect(parentsFirst([{ id: 'c', parentId: 'b' }, { id: 'b', parentId: 'a' }, { id: 'a', parentId: null }, { id: 'd', parentId: 'x' }]).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('tên cơ sở dữ liệu: chỉ nhận tên an toàn; tìm bản cất mới nhất của đúng tên đó', () => {
    expect(databaseName('postgresql://u:p@localhost:5432/xaylap368?schema=public')).toBe('xaylap368');
    expect(() => databaseName('postgresql://u:p@localhost:5432/a%22;drop')).toThrow(/không hợp lệ/);
    expect(withDatabase('postgresql://u:p@localhost:5432/xaylap368', 'postgres')).toBe('postgresql://u:p@localhost:5432/postgres');
    expect(stamp(new Date('2026-12-24T01:02:03Z'))).toBe('20261224_010203');
    expect(latestBackup(['db', 'db_moi', 'db_truoc_20261224_010203', 'db_truoc_20261225_000000', 'khac_truoc_20270101_000000'], 'db')).toBe('db_truoc_20261225_000000');
    expect(latestBackup(['db'], 'db')).toBeNull();
  });
});

const url = process.env.DATABASE_URL;
const connect = (to: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: to }) });

describe.skipIf(!url)('DEMO-2: đổi cơ sở dữ liệu (PostgreSQL)', () => {
  const name = `xl368_thu_${randomBytes(4).toString('hex')}`;
  const main = url ? withDatabase(url, name) : '';
  const fresh = main && withDatabase(main, `${name}_moi`);
  const server = connect(url ? withDatabase(url, 'postgres') : 'postgresql://khong');
  const databases = async () => (await server.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database WHERE datname LIKE ${`${name}%`} ORDER BY datname`).map((r) => r.datname);
  const using = async <T>(to: string, run: (db: PrismaClient) => Promise<T>) => {
    const db = connect(to);
    try {
      return await run(db);
    } finally {
      await db.$disconnect();
    }
  };
  // Dựng bảng bằng chính các tệp migration; gói mỗi tệp trong một khối để gửi nhiều câu lệnh một lần.
  const migrate = async (to: string) => {
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: to });
    await client.connect();
    try {
      const dir = resolve(import.meta.dirname, '../../app/server/prisma/migrations');
      for (const m of readdirSync(dir).sort()) if (statSync(join(dir, m)).isDirectory()) await client.query(readFileSync(join(dir, m, 'migration.sql'), 'utf8'));
    } finally {
      await client.end();
    }
  };
  /** Phần mà lệnh nạp giả lập tạo ở cả hai bên: cùng tên đăng nhập, mã dự án, mã đơn vị nhưng khác id. */
  const seedBase = async (db: PrismaClient) => {
    const unit = await db.orgUnit.create({ data: { code: 'PN', name: 'Công ty giả lập', type: 'PHAP_NHAN', validFrom: new Date('2026-01-01') } });
    const project = await db.project.create({ data: { code: 'GLC-NA-01', name: 'Dự án giả lập' } as never });
    const admin = await db.user.create({ data: { username: 'quantri.gialap', fullName: 'Quản trị giả lập', passwordHash: 'goc', roles: { create: { role: 'QUAN_TRI' } } } });
    const chief = await db.user.create({ data: { username: 'cht.gialap', fullName: 'Chỉ huy trưởng giả lập', passwordHash: 'goc', roles: { create: { role: 'CHI_HUY_TRUONG', projectId: project.id } } } });
    return { unit, project, admin, chief };
  };

  beforeAll(async () => {
    await server.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    await migrate(main);
    expect(await createEmpty(main)).toBe(`${name}_moi`);
    await migrate(fresh);
  }, 180_000);
  afterAll(async () => {
    for (const d of await databases()) await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${d}" WITH (FORCE)`);
    await server.$disconnect();
  });

  it('chép phần phải giữ, bỏ dữ liệu thử, cất bản cũ và quay lại được', async () => {
    const old = await using(main, async (db) => {
      const base = await seedBase(db);
      const region = await db.orgUnit.create({ data: { code: 'BDH-MB', name: 'Ban điều hành miền Bắc', type: 'KHU_VUC', parentId: base.unit.id, validFrom: new Date('2026-12-01') } });
      await db.project.update({ where: { id: base.project.id }, data: { regionUnitId: region.id } });
      const own = await db.project.create({ data: { code: 'THU-01', name: 'Dự án tự lập để thử' } as never });
      await db.user.update({ where: { id: base.chief.id }, data: { passwordHash: 'da-doi' } });
      // Bản cũ đã gỡ quyền quản trị của một người; lệnh nạp ở bản mới cấp lại.
      await db.user.create({ data: { username: 'nghi-viec.gialap', fullName: 'Người đã gỡ quyền', passwordHash: 'x' } });
      const extra = await db.user.create({
        data: { username: 'bdh.mb', fullName: 'Ban điều hành', passwordHash: 'x', roles: { create: [{ role: 'BAN_DIEU_HANH_KV', orgUnitId: region.id }, { role: 'GIAM_DOC_DU_AN', projectId: own.id }] } },
      });
      await db.user.create({ data: { username: 'tvgs.ngoai', fullName: 'Tài khoản ngoài không có đối tác', passwordHash: 'x', external: true } });
      await db.permissionGrant.create({ data: { userId: base.chief.id, projectId: base.project.id, permission: 'KHO_XEM_GIA', grantedById: base.admin.id } });
      await db.appSetting.createMany({ data: [{ key: 'MUA_HANG_CAU_HINH', value: { chiaNhoSoNgay: 7 } }, { key: 'cauHinhTheoDonVi', value: { donVi: region.id } }, { key: 'cauHinhLa', value: { id: C } }, { key: COMPANY_PROGRESS_KEY, value: { daNap: ['cu'] } }] });
      await db.approvalPolicy.create({
        data: {
          docType: 'DE_XUAT_VAT_TU', version: 1, status: 'HIEU_LUC', effectiveFrom: new Date('2026-12-05'), createdById: base.admin.id,
          tiers: { create: [{ seq: 1, conditions: [{ loai: 'DON_VI', thuoc: [region.id] }], levels: { create: { seq: 1, roles: ['BAN_DIEU_HANH_KV'] } } }, { seq: 2, conditions: [], levels: { create: { seq: 1, roles: ['GIAM_DOC_DU_AN'] } } }] },
        },
      });
      await db.material.create({ data: { code: 'THU', name: 'Vật tư nhập thử', unit: 'cái' } });
      const ticket = await db.feedback.create({ data: { seq: 41, kind: 'DE_XUAT', title: 'Chống xé nhỏ đơn mua', body: 'giả lập', priority: 'P4', reporterId: extra.id, handlerId: base.admin.id, messages: { create: { authorId: base.admin.id, fromHandler: true, body: 'Đã nhận (giả lập)' } } } });
      await db.attachment.create({ data: { entityType: 'GopY', entityId: ticket.id, fileName: 'anh.png', mimeType: 'image/png', size: 1, sha256: 'a', storageKey: 'k1', uploadedById: extra.id } as never });
      return { ...base, ticket };
    });

    // Chưa nạp bộ công ty ở bản mới thì không đổi; cơ sở dữ liệu đang dùng còn nguyên tên.
    const now = await using(fresh, async (db) => {
      const base = await seedBase(db);
      await db.user.create({ data: { username: 'nghi-viec.gialap', fullName: 'Người đã gỡ quyền', passwordHash: 'goc', roles: { create: { role: 'QUAN_TRI' } }, grants: { create: { projectId: base.project.id, permission: 'KHO_XEM_GIA' } } } });
      return base;
    });
    await expect(swap(main)).rejects.toThrow(/chưa nạp bộ công ty/);
    expect(await databases()).toEqual([name, `${name}_moi`]);
    // Chưa đổi thì bản mới phải y nguyên: lượt sau lệnh nạp còn đăng nhập được bằng mật khẩu gốc.
    await using(fresh, async (db) => {
      expect((await db.user.findMany({ select: { passwordHash: true } })).map((u) => u.passwordHash)).toEqual(['goc', 'goc', 'goc']);
      expect(await db.feedback.count()).toBe(0);
    });

    await using(fresh, (db) => db.appSetting.create({ data: { key: COMPANY_PROGRESS_KEY, value: { daNap: ['moi'] } } }));
    const backup = `${name}_truoc_20261224_010203`;
    let announced = '';
    const result = await swap(main, new Date('2026-12-24T01:02:03Z'), (b) => { announced = b; });
    expect(announced).toBe(backup);
    expect(result).toMatchObject({ vaiTroGo: 1, quyenGo: 1 });
    expect(result.boQua.join('\n')).toMatch(/THU-01[\s\S]*tvgs\.ngoai[\s\S]*cauHinhLa/);
    expect(await databases()).toEqual([name, `${name}_truoc_20261224_010203`]);

    await using(main, async (db) => {
      expect(await db.project.findMany({ select: { id: true, regionUnit: { select: { code: true } } } })).toEqual([{ id: now.project.id, regionUnit: { code: 'BDH-MB' } }]);
      expect(await db.material.count()).toBe(0);
      const users = await db.user.findMany({ orderBy: { username: 'asc' }, include: { roles: { orderBy: { role: 'asc' } }, grants: true } });
      expect(users.map((u) => u.username)).toEqual(['bdh.mb', 'cht.gialap', 'nghi-viec.gialap', 'quantri.gialap']);
      expect(users[2]).toMatchObject({ roles: [], grants: [] });
      const region = await db.orgUnit.findUniqueOrThrow({ where: { code: 'BDH-MB' } });
      // Vai trò ở dự án không chép sang bị bỏ, không biến thành vai trò toàn công ty.
      expect(users[0]!.roles).toMatchObject([{ role: 'BAN_DIEU_HANH_KV', projectId: null, orgUnitId: region.id }]);
      expect(users[1]).toMatchObject({ id: now.chief.id, passwordHash: 'da-doi', roles: [{ role: 'CHI_HUY_TRUONG', projectId: now.project.id }], grants: [{ permission: 'KHO_XEM_GIA', projectId: now.project.id, grantedById: now.admin.id }] });
      const settings = Object.fromEntries((await db.appSetting.findMany()).map((s) => [s.key, s.value]));
      expect(settings).toEqual({ MUA_HANG_CAU_HINH: { chiaNhoSoNgay: 7 }, cauHinhTheoDonVi: { donVi: region.id }, [COMPANY_PROGRESS_KEY]: { daNap: ['moi'] } });
      const policy = await db.approvalPolicy.findFirstOrThrow({ include: { tiers: { orderBy: { seq: 'asc' }, include: { levels: true } } } });
      expect(policy).toMatchObject({ status: 'HIEU_LUC', createdById: now.admin.id, tiers: [{ conditions: [{ loai: 'DON_VI', thuoc: [region.id] }], levels: [{ roles: ['BAN_DIEU_HANH_KV'] }] }, { levels: [{ roles: ['GIAM_DOC_DU_AN'] }] }] });
      expect(await db.feedback.findFirstOrThrow({ include: { messages: true } })).toMatchObject({ id: old.ticket.id, seq: 41, reporterId: users[0]!.id, handlerId: now.admin.id, messages: [{ authorId: now.admin.id }] });
      expect(await db.attachment.findMany()).toMatchObject([{ entityId: old.ticket.id, storageKey: 'k1', uploadedById: users[0]!.id }]);
      // Phiếu mới nối tiếp số cũ.
      expect((await db.feedback.create({ data: { kind: 'LOI', title: 'x', body: 'x', priority: 'P3', reporterId: now.admin.id } })).seq).toBe(42);
    });

    expect(await restore(main, new Date('2026-12-24T02:00:00Z'), backup)).toBe(backup);
    // Gọi lại vì tưởng hỏng: bản đó đã về chỗ nên không làm gì, không lấy nhầm bản khác.
    expect(await restore(main, new Date('2026-12-24T03:00:00Z'), backup)).toBeNull();
    await expect(restore(main, new Date(), 'postgres')).rejects.toThrow(/không hợp lệ/);
    expect(await databases()).toEqual([name, `${name}_bo_20261224_020000`]);
    await using(main, async (db) => expect(await db.material.count()).toBe(1));
    await expect(restore(main)).rejects.toThrow(/Không có bản cất/);
  }, 120_000);
});

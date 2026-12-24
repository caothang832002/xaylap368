// GY-0042 (phiếu góp ý GY-0042 và GY-0040 ý 1, 2 ngày 24/12; docs/67 mục 4.3): bảng hạn mức của bộ cấu hình mẫu 368 đặt Ban điều hành khu vực
// (theo dự án) ở cấp 1 của đề xuất vật tư, hóa đơn nhà cung cấp, đơn mua trên 10 triệu, và nhánh PGĐ khu vực (theo dự án) ở đơn mua trên 20 triệu.
// Bộ công ty giả lập chỉ có Ban điều hành khu vực ở cụm 2 và PGĐ khu vực ở cụm 1, nên dự án các cụm khác báo "Chưa có ai duyệt được cấp này".
// Bài này kiểm: mọi dự án trong tệp có người nội bộ giữ mọi vai trò theo dự án mà bảng mẫu 368 dùng; máy chạy thử đã nạp xong bằng tệp cũ thì
// lượt nạp sau tạo đúng các tài khoản còn thiếu, gán vai trò ở đúng dự án, không đổi tài khoản đã có, chạy lại không tạo trùng.
// Không đổi bảng hạn mức, không đổi quyền của vai trò. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activeRoleAssignments } from '../../app/server/src/approvals/approval-service.js';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { loadTemplates } from '../../app/server/src/config-templates/template-schema.js';
import { GY0040C_UNIT } from '../../app/server/src/seed/fake-company-gy0040c.js';
import { companyUnits, GY0042_UNIT, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const ADDED = ['bdh.cum1.gialap', 'bdh.cum3.gialap', 'bdh.cum4.gialap', 'pgd.khuvuc2.gialap'];

/** Vai trò ở cấp phạm vi THEO_DU_AN trong bảng hạn mức của mẫu 368 (cả cấp thường và các nhánh song song). */
function projectScopedRoles(): string[] {
  const found = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      if (o.phamVi === 'THEO_DU_AN' && Array.isArray(o.vaiTro)) for (const r of o.vaiTro as string[]) found.add(r);
      Object.values(o).forEach(walk);
    }
  };
  walk(loadTemplates().find((t) => t.ma === '368')!.hanMuc);
  return [...found].sort();
}

describe('GY-0042: người duyệt theo dự án của bảng mẫu 368 có ở mọi dự án giả lập', () => {
  it('bảng mẫu 368 dùng Ban điều hành khu vực và PGĐ khu vực theo dự án', () => {
    expect(projectScopedRoles()).toEqual(['BAN_DIEU_HANH_KV', 'PHO_GIAM_DOC_KHU_VUC']);
  });

  it('mọi dự án (cả năm dự án Nghệ An) có tài khoản nội bộ giữ từng vai trò đó — rà đủ bốn cụm', () => {
    const internal = (full.nguoiDung as Json[]).filter((u) => !u.taiKhoanNgoai);
    const missing: string[] = [];
    for (const role of projectScopedRoles()) {
      for (const p of full.duAn as Json[]) {
        if (!internal.some((u) => u.vaiTro === role && (u.toanCongTy || u.duAn.includes(p.ma)))) missing.push(`${role}@${p.ma}`);
      }
    }
    expect(missing).toEqual([]);
    const na = ['GLC-NA-01', 'GLC-NA-02', 'GLC-NA-03', 'GLC-NA-04', 'GLC-NA-05'];
    expect(internal.find((u) => u.tenDangNhap === 'bdh.cum1.gialap')).toMatchObject({ vaiTro: 'BAN_DIEU_HANH_KV', toanCongTy: false, duAn: na });
  });

  it('chỉ thêm: tài khoản cũ giữ nguyên dự án; tài khoản mới nối nhân viên văn phòng chưa có tài khoản (mỗi nhân viên một tài khoản)', () => {
    const users = full.nguoiDung as Json[];
    expect(users.find((u) => u.tenDangNhap === 'bdh.khuvuc.gialap').duAn).toEqual(['GLC-HT-01', 'GLC-HT-02', 'GLC-QB-01', 'GLC-QT-01']);
    expect(users.find((u) => u.tenDangNhap === 'pgd.khuvuc.gialap').duAn).toEqual(['GLC-NA-01', 'GLC-NA-02', 'GLC-NA-03', 'GLC-NA-04', 'GLC-NA-05']);
    const staff = new Map((full.nhanVien as Json[]).map((e) => [e.ma, e]));
    for (const name of ADDED) {
      const u = users.find((x) => x.tenDangNhap === name);
      expect(u, name).toBeTruthy();
      expect(staff.get(u.maNhanVien)?.khoi, name).toBe('VAN_PHONG');
    }
    const codes = users.filter((u) => u.maNhanVien).map((u) => u.maNhanVien);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('phần nạp bù là phần GL-8 trở đi (máy đã nạp xong vẫn nạp ở lượt sau), đứng trước phần GY-0040c', () => {
    const units = companyUnits(full);
    expect(units.filter((u) => u === GY0042_UNIT)).toHaveLength(1);
    expect(lateUnits(units)).toContain(GY0042_UNIT);
    expect(units.indexOf(GY0042_UNIT)).toBe(units.indexOf(GY0040C_UNIT) - 1);
  });
});

/** Tệp thu gọn: một dự án Nghệ An (cụm 1) và một dự án cụm 4. */
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => ['GLC-NA-01', 'GLC-LC-01'].includes(p.ma)) };
/** Tệp như lúc máy chạy thử nạp (chưa có bốn tài khoản GY-0042). */
const before: Json = { ...data, nguoiDung: data.nguoiDung.filter((u: Json) => !ADDED.includes(u.tenDangNhap)) };
const NEEDED = ['khung:doi-tac', 'khung:nguoi-dung', 'khung:vat-tu', 'du-an:GLC-NA-01', 'du-an:GLC-LC-01'];

describe.skipIf(!hasDatabase)('GY-0042: nạp bù tài khoản Ban điều hành khu vực, PGĐ khu vực cho máy đã nạp (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gy0042')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 1_500_000 });
  const projectId = async (code: string) => (await t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } })).id;
  const snapshot = async () =>
    (await t.prisma.user.findMany({ where: { username: { endsWith: suffix } }, include: { roles: true }, orderBy: { username: 'asc' } })).map((u) => [
      u.username,
      u.passwordHash,
      u.roles.map((r) => `${r.role}:${r.projectId}`).sort(),
    ]);
  let usersBefore: Json[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gy0042');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Lượt cũ: tệp chưa có bốn tài khoản; chỉ nạp phần cần cho hai dự án, mọi phần khác (kể cả phần bù) coi như đã nạp.
    store.value = { daNap: companyUnits(before).filter((u) => !NEEDED.includes(u)), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, before, opts(), store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    usersBefore = await snapshot();
  }, 1_500_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GY-0042: trước phần bù không ai giữ Ban điều hành khu vực ở GLC-NA-01; lượt sau tạo tài khoản, gán đúng dự án, đăng nhập được', async () => {
    const na = await projectId('GLC-NA-01');
    const lc = await projectId('GLC-LC-01');
    const holders = async (role: string, pid: string) => {
      const ids = (await activeRoleAssignments(t.prisma)).filter((a) => a.role === role && a.projectId === pid).map((a) => a.userId);
      return (await t.prisma.user.findMany({ where: { id: { in: ids }, username: { endsWith: suffix } }, select: { username: true } })).map((u) => u.username).sort();
    };
    expect(await holders('BAN_DIEU_HANH_KV', na)).toEqual([]);
    expect(await holders('BAN_DIEU_HANH_KV', lc)).toEqual([]);
    expect(await holders('PHO_GIAM_DOC_KHU_VUC', lc)).toEqual([]);

    store.value!.daNap = store.value!.daNap.filter((u) => u !== GY0042_UNIT);
    const r = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(r.daNapLanNay).toEqual([GY0042_UNIT]);
    expect(r.dangDo).toEqual([]);

    expect(await holders('BAN_DIEU_HANH_KV', na)).toEqual([`bdh.cum1.gialap${suffix}`]);
    expect(await holders('BAN_DIEU_HANH_KV', lc)).toEqual([`bdh.cum4.gialap${suffix}`]);
    expect(await holders('PHO_GIAM_DOC_KHU_VUC', lc)).toEqual([`pgd.khuvuc2.gialap${suffix}`]);
    // Dự án cụm 3 chưa nạp ở bài này: tài khoản có, chưa có vai trò (không đoán dự án khác).
    const cum3 = await t.prisma.user.findUniqueOrThrow({ where: { username: `bdh.cum3.gialap${suffix}` }, include: { roles: true } });
    expect(cum3.roles).toEqual([]);
    expect(await client.login(`bdh.cum1.gialap${suffix}`, password)).toBeTruthy();
  }, 600_000);

  it('không đổi tài khoản đã có (mật khẩu, vai trò), chỉ thêm đúng bốn tài khoản; chạy lại không tạo trùng', async () => {
    const after = await snapshot();
    expect(after.filter(([name]) => !ADDED.some((a) => name === `${a}${suffix}`))).toEqual(usersBefore);
    expect(after).toHaveLength(usersBefore.length + ADDED.length);

    store.value!.daNap = store.value!.daNap.filter((u) => u !== GY0042_UNIT);
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.daNapLanNay).toEqual([GY0042_UNIT]);
    expect(await snapshot()).toEqual(after);
  }, 300_000);
});

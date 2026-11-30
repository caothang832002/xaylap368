// M20-3 (docs/53 mục 6.1): xếp người khi giao việc — cấp dưới, cùng dự án, rồi tên.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rankPeople } from '../../app/server/src/work/work-people.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M20-3: xếp người giao việc', () => {
  it('cấp dưới trước người cùng dự án, rồi theo tên tiếng Việt', () => {
    const rows = rankPeople([
      { hoTen: 'Cao', capDuoi: false, cungDuAn: false },
      { hoTen: 'Bình', capDuoi: false, cungDuAn: true },
      { hoTen: 'Anh', capDuoi: false, cungDuAn: false },
      { hoTen: 'An', capDuoi: true, cungDuAn: true },
    ]);
    expect(rows.map((row) => row.hoTen)).toEqual(['An', 'Bình', 'Anh', 'Cao']);
  });
});

describe.skipIf(!hasDatabase)('M20-3: tìm người giao việc (PostgreSQL)', () => {
  let t: TestApp;
  let projectA = '';
  let projectB = '';
  let unitA = '';
  let unitB = '';
  let manager: TestUser;
  let names: Record<'sub' | 'same' | 'company' | 'other' | 'plain' | 'quitter' | 'outsider' | 'locked', string>;

  beforeAll(async () => {
    t = await createTestApp();
    const mark = uniq('N');
    names = {
      sub: `An Cap Duoi ${mark}`,
      same: `Binh Cung Du An ${mark}`,
      company: `Anh Toan Cong Ty ${mark}`,
      other: `Cao Khac ${mark}`,
      plain: `Duong Khong Ho So ${mark}`,
      quitter: `Nghi Viec ${mark}`,
      outsider: `Ngoai Cuoc ${mark}`,
      locked: `Khoa Tai Khoan ${mark}`,
    };
    projectA = await createProject(t.prisma, 'Dự án tìm người A');
    projectB = await createProject(t.prisma, 'Dự án tìm người B');
    unitA = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Đội tìm người', type: 'PHONG', validFrom: new Date('2026-01-01') } })).id;
    unitB = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng khác', type: 'PHONG', validFrom: new Date('2026-01-01') } })).id;
    manager = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    const sub = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    const same = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    const company = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const other = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectB }]);
    const plain = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectB }]);
    const quitter = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    const outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    const locked = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: manager.id }, data: { fullName: `Quan Ly Truc Tiep ${mark}` } });
    await t.prisma.user.update({ where: { id: sub.id }, data: { fullName: names.sub } });
    await t.prisma.user.update({ where: { id: same.id }, data: { fullName: names.same } });
    await t.prisma.user.update({ where: { id: company.id }, data: { fullName: names.company } });
    await t.prisma.user.update({ where: { id: other.id }, data: { fullName: names.other } });
    await t.prisma.user.update({ where: { id: plain.id }, data: { fullName: names.plain } });
    await t.prisma.user.update({ where: { id: quitter.id }, data: { fullName: names.quitter } });
    await t.prisma.user.update({ where: { id: outsider.id }, data: { fullName: names.outsider, external: true } });
    await t.prisma.user.update({ where: { id: locked.id }, data: { fullName: names.locked, active: false } });
    const boss = await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: `Quan Ly Truc Tiep ${mark}`, orgUnitId: unitA, userId: manager.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: names.sub, orgUnitId: unitA, managerId: boss.id, userId: sub.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: names.same, orgUnitId: unitA, userId: same.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: names.company, orgUnitId: unitB, userId: company.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: names.other, orgUnitId: unitA, userId: other.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: names.quitter, orgUnitId: unitA, userId: quitter.id, status: 'DA_NGHI' } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: names.locked, orgUnitId: unitA, userId: locked.id } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('cấp dưới và người cùng dự án đứng trước; nghỉ việc, khóa và tài khoản ngoài không có', async () => {
    const res = await api(t.app, manager).get(`/cong-viec/nguoi?duAnId=${projectA}`);
    expect(res.status).toBe(200);
    const rows = res.body as { hoTen: string; donViId: string | null; capDuoi: boolean; cungDuAn: boolean }[];
    const wanted = [names.sub, names.same, names.company, names.other, names.plain];
    expect(rows.map((row) => row.hoTen).filter((name) => wanted.includes(name))).toEqual(wanted);
    expect(rows.find((row) => row.hoTen === names.sub)).toMatchObject({ capDuoi: true, cungDuAn: true });
    expect(rows.find((row) => row.hoTen === names.same)).toMatchObject({ capDuoi: false, cungDuAn: true });
    expect(rows.find((row) => row.hoTen === names.company)).toMatchObject({ capDuoi: false, cungDuAn: false });
    expect(rows.find((row) => row.hoTen === names.plain)).toMatchObject({ donViId: null, capDuoi: false, cungDuAn: false });
    const listed = rows.map((row) => row.hoTen);
    expect(listed).not.toContain(names.quitter);
    expect(listed).not.toContain(names.outsider);
    expect(listed).not.toContain(names.locked);
  });

  it('lọc theo đơn vị và theo tên; tài khoản ngoài bị từ chối', async () => {
    const byUnit = await api(t.app, manager).get(`/cong-viec/nguoi?donViId=${unitA}`);
    expect(byUnit.status).toBe(200);
    const unitNames = (byUnit.body as { hoTen: string }[]).map((row) => row.hoTen);
    expect(unitNames).toEqual(expect.arrayContaining([names.sub, names.same, names.other]));
    expect(unitNames).not.toContain(names.company);
    expect(unitNames).not.toContain(names.plain);
    expect(unitNames).not.toContain(names.quitter);

    const byName = await api(t.app, manager).get(`/cong-viec/nguoi?q=${encodeURIComponent(names.same)}`);
    expect(byName.status).toBe(200);
    expect((byName.body as { hoTen: string }[]).map((row) => row.hoTen)).toContain(names.same);
    expect((byName.body as { hoTen: string }[]).map((row) => row.hoTen)).not.toContain(names.other);

    const outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    expect((await api(t.app, outsider).get('/cong-viec/nguoi')).status).toBe(403);
  });
});

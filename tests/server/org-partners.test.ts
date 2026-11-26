// ORG-01, ORG-02: đơn vị có ngày hiệu lực; đối tác nhiều vai trò, gợi ý hợp nhất khi trùng mã số thuế;
// dữ liệu dùng chung chỉ hiện phần liên quan dự án được giao (docs/40 mục 5).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PARTNER_REFERENCES } from '../../app/server/src/partners/partners.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

/** Mã số thuế giả lập 10 số, không trùng giữa các lần chạy. */
function fakeTaxCode(): string {
  return `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
}

describe('ORG-02: hợp nhất đối tác phủ hết các cột tham chiếu đối tác', () => {
  it('mọi quan hệ tới Partner trong schema.prisma đều có trong PARTNER_REFERENCES', () => {
    const schema = readFileSync(new URL('../../app/server/prisma/schema.prisma', import.meta.url), 'utf8');
    const expected: string[] = [];
    for (const model of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
      for (const rel of model[2].matchAll(/^\s+\w+\s+Partner\??\s+@relation\([^)]*fields: \[(\w+)\]/gm)) {
        expected.push(`${model[1][0].toLowerCase()}${model[1].slice(1)}.${rel[1]}`);
      }
    }
    const declared = PARTNER_REFERENCES.map(([m, f]) => `${m}.${f}`);
    expect(declared.sort()).toEqual(expected.sort());
  });
});

describe.skipIf(!hasDatabase)('ORG-01, ORG-02: đơn vị và đối tác', () => {
  let t: TestApp;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('ORG-01: đơn vị hết hiệu lực không còn trong danh sách tại ngày sau đó', async () => {
    const code = uniq('BCH');
    const res = await api(t.app, admin)
      .post('/don-vi', { ma: code, ten: 'Ban chỉ huy giả lập', loai: 'BAN_CHI_HUY', hieuLucTu: '2026-01-01', hieuLucDen: '2026-06-30' })
      .expect(201);
    const active = await api(t.app, admin).get('/don-vi?ngay=2026-03-01').expect(200);
    expect(active.body.map((u: { id: string }) => u.id)).toContain(res.body.id);
    const later = await api(t.app, admin).get('/don-vi?ngay=2026-07-01').expect(200);
    expect(later.body.map((u: { id: string }) => u.id)).not.toContain(res.body.id);
  });

  it('ORG-02: một đối tác nhiều vai trò; trùng mã số thuế thì gợi ý hợp nhất, hợp nhất chuyển tham chiếu', async () => {
    const taxCode = fakeTaxCode();
    const first = await api(t.app, admin)
      .post('/doi-tac', { ma: uniq('DT'), ten: 'Công ty Giả lập Alpha', maSoThue: taxCode, vaiTro: ['THAU_PHU', 'NHA_CUNG_CAP'] })
      .expect(201);
    expect(first.body.roles).toEqual(['THAU_PHU', 'NHA_CUNG_CAP']);

    const dup = await api(t.app, admin)
      .post('/doi-tac', { ma: uniq('DT'), ten: 'Cty Giả lập Alpha (nhập lại)', maSoThue: taxCode, vaiTro: ['TU_VAN'] })
      .expect(409);
    expect(dup.body.goiYHopNhat.map((p: { id: string }) => p.id)).toEqual([first.body.id]);

    const second = await api(t.app, admin)
      .post('/doi-tac', { ma: uniq('DT'), ten: 'Cty Giả lập Alpha (nhập lại)', maSoThue: taxCode, vaiTro: ['TU_VAN'], boQuaTrungMaSoThue: true })
      .expect(201);
    const suggestions = await api(t.app, admin).get('/doi-tac/goi-y-hop-nhat').expect(200);
    const group = suggestions.body.find((g: { maSoThue: string }) => g.maSoThue === taxCode);
    expect(group.doiTac).toHaveLength(2);

    // Dự án đang tham chiếu đối tác thứ hai; hợp nhất vào đối tác thứ nhất.
    const projectId = await createProject(t.prisma);
    await t.prisma.project.update({ where: { id: projectId }, data: { supervisorId: second.body.id } });
    const merged = await api(t.app, admin).post(`/doi-tac/${second.body.id}/hop-nhat`, { hopNhatVaoId: first.body.id }).expect(201);
    expect(merged.body.roles.sort()).toEqual(['NHA_CUNG_CAP', 'THAU_PHU', 'TU_VAN']);
    const project = await t.prisma.project.findUnique({ where: { id: projectId } });
    expect(project?.supervisorId).toBe(first.body.id);
    const old = await t.prisma.partner.findUnique({ where: { id: second.body.id } });
    expect(old?.mergedIntoId).toBe(first.body.id);
  });

  it('mục 5: người được giao một dự án chỉ thấy đối tác liên quan dự án đó; ban giám đốc thấy hết', async () => {
    const investorA = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả A', roles: ['CHU_DAU_TU'] } });
    const investorB = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả B', roles: ['CHU_DAU_TU'] } });
    const projectA = await createProject(t.prisma);
    const projectB = await createProject(t.prisma);
    await t.prisma.project.update({ where: { id: projectA }, data: { investorId: investorA.id } });
    await t.prisma.project.update({ where: { id: projectB }, data: { investorId: investorB.id } });

    const contractsA = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: projectA }]);
    const ids = (await api(t.app, contractsA).get('/doi-tac').expect(200)).body.map((p: { id: string }) => p.id);
    expect(ids).toContain(investorA.id);
    expect(ids).not.toContain(investorB.id);
    await api(t.app, contractsA).get(`/doi-tac/${investorB.id}`).expect(404);

    const director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const all = (await api(t.app, director).get('/doi-tac').expect(200)).body.map((p: { id: string }) => p.id);
    expect(all).toEqual(expect.arrayContaining([investorA.id, investorB.id]));
  });

  it('dự án: lưu nguồn vốn, cấp công trình; gói thầu kiểm thứ tự các mốc', async () => {
    const res = await api(t.app, admin)
      .post('/du-an', { ma: uniq('DA'), ten: 'Dự án đường giả lập', nguonVon: 'DAU_TU_CONG', capCongTrinh: 'II', ngayQuyetDinhDauTu: '2025-12-15' })
      .expect(201);
    expect(res.body).toMatchObject({ fundingSource: 'DAU_TU_CONG', workGrade: 'II' });
    await api(t.app, admin)
      .post(`/du-an/${res.body.id}/goi-thau`, { ma: 'XL-01', ten: 'Gói xây lắp', ngayPhatHanhHsmt: '2026-05-10', ngayDongThau: '2026-05-01' })
      .expect(400);
    const pkg = await api(t.app, admin)
      .post(`/du-an/${res.body.id}/goi-thau`, {
        ma: 'XL-01',
        ten: 'Gói xây lắp',
        ngayPheDuyetHsmt: '2026-05-01',
        ngayPhatHanhHsmt: '2026-05-10',
        ngayDongThau: '2026-06-20',
      })
      .expect(201);
    expect(pkg.body.bidClosingDate).toBe('2026-06-20T00:00:00.000Z');
    const detail = await api(t.app, admin).get(`/du-an/${res.body.id}`).expect(200);
    expect(detail.body.bidPackages).toHaveLength(1);
  });
});

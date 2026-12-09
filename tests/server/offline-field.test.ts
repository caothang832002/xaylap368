// docs/71: khóa đồng bộ chấm vào/ra, biên bản nghiệm thu, đề xuất vật tư.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lineSetKey, minuteWindow } from '../../app/server/src/offline/sync-key.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('khóa đồng bộ: hàm thuần', () => {
  it('cửa sổ một phút và khóa dòng đề xuất không phụ thuộc thứ tự', () => {
    const window = minuteWindow(new Date('2026-12-09T01:02:40.000Z'));
    expect([window.from.toISOString(), window.to.toISOString()]).toEqual(['2026-12-09T01:02:00.000Z', '2026-12-09T01:03:00.000Z']);
    const a = lineSetKey([
      { materialId: 'b', quantity: '2.0000' },
      { materialId: 'a', quantity: '1.0000' },
    ]);
    const b = lineSetKey([
      { materialId: 'a', quantity: '1.0000' },
      { materialId: 'b', quantity: '2.0000' },
    ]);
    expect(a).toBe(b);
    expect(lineSetKey([{ materialId: 'a', quantity: '1.5000' }])).not.toBe(a);
  });
});

describe.skipIf(!hasDatabase)('lập khi mất mạng: gửi lại và xung đột (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let worker: TestUser;
  let tech: TestUser;
  let contractId: string;
  let materialId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường ngoại tuyến giả lập');
    worker = await createUser(t.prisma, [
      { role: 'DOI_TRUONG', projectId },
      { role: 'KY_THUAT_HIEN_TRUONG', projectId },
      { role: 'CHI_HUY_TRUONG', projectId },
    ]);
    tech = worker;
    const partyA = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả lập', roles: ['CHU_DAU_TU'] } });
    const partyB = await t.prisma.partner.create({ data: { code: uniq('NT'), name: 'Nhà thầu giả lập', roles: ['THAU_PHU'], isInternal: true } });
    contractId = (await t.prisma.contract.create({
      data: { projectId, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: new Date('2026-12-01T00:00:00.000Z'), partyAId: partyA.id, partyBId: partyB.id, value: 0n },
    })).id;
    materialId = (await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Xi măng giả lập ngoại tuyến', unit: 'tấn' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('chấm vào: gửi lại cùng khóa không tạo thêm; cùng phút khóa khác thì xung đột, chấp nhận trùng thì giữ cả hai', async () => {
    const key = uniq('nt-cham');
    const body = { loai: 'VAO' as const, viDo: 21, kinhDo: 105, luc: '2026-12-08T01:00:00.000Z', khoaDongBo: key };
    const first = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, body).expect(201)).body;
    const again = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, body).expect(201)).body;
    expect(again).toMatchObject({ id: first.id, daCo: true, khoaDongBo: key });
    const clash = await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { ...body, khoaDongBo: uniq('nt-cham'), luc: '2026-12-08T01:00:30.000Z' });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ ma: 'XUNG_DOT', banTrungId: first.id });
    const kept = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { ...body, khoaDongBo: uniq('nt-cham'), luc: '2026-12-08T01:00:40.000Z', chapNhanTrung: true }).expect(201)).body;
    expect(kept.id).not.toBe(first.id);
  });

  it('biên bản: gửi lại cùng khóa; trùng số thì xung đột; ghi đè nháp hoặc đổi số', async () => {
    const key = uniq('nt-nt');
    const payload = { hopDongId: contractId, loai: 'CONG_VIEC', so: uniq('BB'), ngay: '2026-12-08', khoaDongBo: key, dong: [] };
    const first = (await api(t.app, tech).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, payload).expect(201)).body;
    const again = (await api(t.app, tech).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, payload).expect(201)).body;
    expect(again).toMatchObject({ id: first.id, daCo: true });
    const clash = await api(t.app, tech).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { ...payload, khoaDongBo: uniq('nt-nt') });
    expect(clash.status).toBe(409);
    expect(clash.body.ma).toBe('XUNG_DOT');
    const overwritten = (await api(t.app, tech).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { ...payload, viTri: 'Trụ T1 giả lập', khoaDongBo: uniq('nt-nt'), ghiDeNhap: true }).expect(201)).body;
    expect(overwritten).toMatchObject({ id: first.id, daGhiDe: true, location: 'Trụ T1 giả lập' });
    const other = (await api(t.app, tech).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { ...payload, so: uniq('BB'), khoaDongBo: uniq('nt-nt') }).expect(201)).body;
    expect(other.id).not.toBe(first.id);
  });

  it('đề xuất vật tư: gửi lại cùng khóa; cùng dòng thì xung đột; chấp nhận trùng thì có hai phiếu', async () => {
    const key = uniq('nt-dx');
    const payload = { ngay: '2026-12-08', khoaDongBo: key, dong: [{ vatTuId: materialId, soLuong: '1.5' }] };
    const first = (await api(t.app, worker).post(`/du-an/${projectId}/de-xuat-vat-tu`, payload).expect(201)).body;
    const again = (await api(t.app, worker).post(`/du-an/${projectId}/de-xuat-vat-tu`, payload).expect(201)).body;
    expect(again).toMatchObject({ id: first.id, daCo: true });
    const clash = await api(t.app, worker).post(`/du-an/${projectId}/de-xuat-vat-tu`, { ...payload, khoaDongBo: uniq('nt-dx') });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ ma: 'XUNG_DOT', banTrungId: first.id });
    const kept = (await api(t.app, worker).post(`/du-an/${projectId}/de-xuat-vat-tu`, { ...payload, khoaDongBo: uniq('nt-dx'), chapNhanTrung: true }).expect(201)).body;
    expect(kept.id).not.toBe(first.id);
    const rows = await t.prisma.materialRequisition.findMany({ where: { projectId, createdById: worker.id } });
    expect(rows).toHaveLength(2);
  });
});

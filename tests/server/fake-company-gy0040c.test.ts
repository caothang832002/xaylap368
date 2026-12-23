// GY-0040c (góp ý GY-0040 ngày 23/12): phần nạp bù cho máy chạy thử đã dùng hết dữ liệu chờ xử lý — ghi giai đoạn dự án còn trống, thêm đề xuất
// vật tư đã duyệt để lập đơn mua. Chỉ thêm, không đổi dữ liệu đã có; chạy lại không lập trùng. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { GY0040C_NOTES, GY0040C_UNIT, halfRemaining, missingPhases, PHASE_OF_STAGE } from '../../app/server/src/seed/fake-company-gy0040c.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

describe('GY-0040c: phần tính thuần', () => {
  it('là phần nạp sau cùng nên máy đã nạp xong vẫn nạp ở lượt sau; giai đoạn trong tệp đều có mã tương ứng', () => {
    const units = companyUnits(full);
    expect(units.filter((u) => u === GY0040C_UNIT)).toHaveLength(1);
    expect(lateUnits(units)).toContain(GY0040C_UNIT);
    for (const p of full.duAn as Json[]) expect(PHASE_OF_STAGE[p.giaiDoan], p.ma).toBeTruthy();
  });

  it('chỉ ghi giai đoạn cho dự án có trong tệp, còn để trống, và mã còn trong danh mục', () => {
    const specs = [{ ma: 'A', giaiDoan: 'DANG_THI_CONG' }, { ma: 'B', giaiDoan: 'QUYET_TOAN' }, { ma: 'C', giaiDoan: 'TAM_DUNG' }, { ma: 'D', giaiDoan: 'MOI_KY' }];
    const projects = [{ id: '1', code: 'A', phaseCode: null }, { id: '2', code: 'B', phaseCode: 'BAO_HANH' }, { id: '3', code: 'C', phaseCode: null }, { id: '4', code: 'NGOAI-TEP', phaseCode: null }, { id: '5', code: 'D', phaseCode: null }];
    expect(missingPhases(specs, projects, new Set(['THI_CONG', 'DA_DONG']))).toEqual([{ id: '1', giaiDoan: 'THI_CONG' }, { id: '3', giaiDoan: 'THI_CONG' }]);
  });

  it('số lượng nhập cho hóa đơn mẫu: một nửa phần còn lại, tròn phần nghìn; đã đủ thì không nhập', () => {
    expect(halfRemaining('6', '0')).toBe('3');
    expect(halfRemaining('1.001', '0')).toBe('0.5');
    expect(halfRemaining('0.001', '0')).toBe('0.001');
    expect(halfRemaining('5', '5')).toBeNull();
  });
});

const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === 'GLC-NA-01') };
const NEEDED = ['khung:doi-tac', 'khung:nguoi-dung', 'khung:vat-tu', 'du-an:GLC-NA-01'];

describe.skipIf(!hasDatabase)('GY-0040c: nạp bù trên cơ sở dữ liệu (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gy0040c')}`;
  const store = memoryProgressStore();
  const run = () => loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 1_500_000 }, store);
  const project = () => t.prisma.project.findUniqueOrThrow({ where: { code: `GLC-NA-01${suffix}` } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gy0040c');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    store.value = { daNap: companyUnits(data).filter((u) => !NEEDED.includes(u)), dangDo: [], dangLam: null };
    expect((await run()).xong).toBe(true);
  }, 1_500_000);

  afterAll(async () => {
    await t?.close();
  });

  it('dự án trước đó trống giai đoạn; nạp bù ghi "thi công" và thêm một đề xuất đã duyệt; chạy lại không thêm', async () => {
    expect((await project()).phaseCode).toBeNull();
    for (const lan of [1, 2]) {
      store.value!.daNap = store.value!.daNap.filter((u) => u !== GY0040C_UNIT);
      expect((await run()).daNapLanNay, `lần ${lan}`).toEqual([GY0040C_UNIT]);
      const p = await project();
      expect(p.phaseCode).toBe('THI_CONG');
      const rows = await t.prisma.materialRequisition.findMany({ where: { projectId: p.id, note: GY0040C_NOTES.daDuyet }, include: { lines: true } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'DA_DUYET' });
      expect(rows[0]!.lines.length).toBeGreaterThanOrEqual(2);
      // Người lập không tự duyệt.
      expect(rows[0]!.decidedById).not.toBe(rows[0]!.createdById);
    }
  }, 600_000);
});

// GY-0040c (góp ý GY-0040 ngày 23/12): phần nạp bù cho máy chạy thử đã dùng hết dữ liệu chờ xử lý — ghi giai đoạn dự án còn trống, thêm đề xuất
// vật tư đã duyệt để lập đơn mua. Chỉ thêm, không đổi dữ liệu đã có; chạy lại không lập trùng. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { addPendingInvoice, addRequisition, GY0040C_NOTES, GY0040C_UNIT, halfRemaining, missingPhases, PHASE_OF_STAGE } from '../../app/server/src/seed/fake-company-gy0040c.js';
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

describe('GY-0040c: làm nốt khi lượt trước dừng giữa chừng', () => {
  const fake = (reads: Record<string, unknown>) => {
    const posts: { path: string; body: any }[] = [];
    const api = { call: async (method: string, path: string, body: unknown) => {
      if (method === 'GET') return reads[path];
      posts.push({ path, body });
      return { id: 'moi', trangThai: 'CHO_DUYET' };
    } } as unknown as ApiClient;
    return { api, posts };
  };
  const req = { projectId: 'p', today: '2026-12-23', ngayCan: '2027-01-06', ghiChu: 'x', dong: [{ vatTuId: 'v', soLuong: '1' }] };

  it.each([
    ['NHAP', 'gd', ['gui', 'duyet']],
    ['CHO_DUYET', 'gd', ['duyet']],
    ['CHO_DUYET', null, []],
    ['DA_DUYET', 'gd', []],
  ] as const)('đề xuất đang %s (người duyệt: %s): chỉ làm bước còn thiếu, không lập thêm', async (trangThai, director, steps) => {
    const { api, posts } = fake({ '/du-an/p/de-xuat-vat-tu': [{ id: 'cu', trangThai, ghiChu: 'x' }] });
    expect(await addRequisition(api, { manager: 'cht', director }, req)).toBe(steps.length > 0);
    expect(posts.map((p) => p.path)).toEqual(steps.map((s) => `/de-xuat-vat-tu/cu/${s}`));
  });

  const spec = { projectId: 'p', storeId: 'k', today: '2026-12-23', hanThanhToan: '2027-01-22', so: '1', kyHieu: 'A' };
  const order = { id: 'd', thueSuatPhanVan: 800, dong: [{ id: 'l1', soLuong: '6', daNhan: '3', donGia: '100' }, { id: 'l2', soLuong: '4', daNhan: '0', donGia: '50' }] };

  const reads = (over: Record<string, unknown> = {}) => ({
    '/du-an/p/hoa-don-nha-cung-cap': [], '/du-an/p/don-mua': [{ id: 'd', trangThai: 'DA_DUYET' }], '/don-mua/d': order, '/kho/k/phieu?loai=PHIEU_NHAP': [], ...over,
  });
  const own = (trangThai: string) => ({ id: 'pn', trangThai, soChungTu: 'BBGN-1 (giả lập)', donMuaId: 'd' });
  const who = { keeper: 'tk', accountant: 'kt' };

  it.each([
    ['DA_GHI_SO', ['/du-an/p/hoa-don-nha-cung-cap']],
    ['NHAP', ['/phieu-kho/pn/ghi-so', '/du-an/p/hoa-don-nha-cung-cap']],
  ] as const)('phiếu nhập của chính phần này đang %s mà chưa có hóa đơn: làm nốt, không lập phiếu nhập thêm', async (trangThai, paths) => {
    const { api, posts } = fake(reads({ '/kho/k/phieu?loai=PHIEU_NHAP': [own(trangThai)] }));
    expect(await addPendingInvoice(api, who, spec)).toBe('THEM');
    expect(posts.map((p) => p.path)).toEqual(paths);
    expect(posts.at(-1)!.body.dong).toEqual([{ dongDonMuaId: 'l1', soLuong: '3', donGia: '100' }]);
  });

  it('phiếu nhập của chính phần này đã có hóa đơn: không làm lại', async () => {
    const { api, posts } = fake(reads({ '/kho/k/phieu?loai=PHIEU_NHAP': [own('DA_GHI_SO')], '/du-an/p/hoa-don-nha-cung-cap': [{ trangThai: 'DA_DUYET', donMuaId: 'd' }] }));
    expect(await addPendingInvoice(api, who, spec)).toBe('KHONG');
    expect(posts).toEqual([]);
  });

  it('đơn đã nhận hàng theo phiếu của người khác: không lập hóa đơn hộ, chuyển sang đơn chưa nhận hàng', async () => {
    const fresh = { id: 'e', thueSuatPhanVan: 800, dong: [{ id: 'm1', soLuong: '6', daNhan: '0', donGia: '100' }] };
    const { api, posts } = fake(reads({ '/du-an/p/don-mua': [{ id: 'd', trangThai: 'DA_DUYET' }, { id: 'e', trangThai: 'DA_DUYET' }], '/don-mua/e': fresh }));
    expect(await addPendingInvoice(api, who, spec)).toBe('THEM');
    expect(posts.map((p) => p.path)).toEqual(['/kho/k/phieu', '/phieu-kho/moi/ghi-so', '/du-an/p/hoa-don-nha-cung-cap']);
    expect(posts.map((p) => p.body.donMuaId)).toEqual(['e', undefined, 'e']);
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

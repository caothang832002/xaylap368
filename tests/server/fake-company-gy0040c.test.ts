// GY-0040c (góp ý GY-0040 ngày 23/12): phần nạp bù cho máy chạy thử đã dùng hết dữ liệu chờ xử lý — ghi giai đoạn dự án còn trống, thêm đề xuất
// vật tư đã duyệt để lập đơn mua. Chỉ thêm, không đổi dữ liệu đã có; chạy lại không lập trùng. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { addPendingInvoice, addRequisition, GY0040C_NOTES, GY0040C_UNIT, halfRemaining, missingPhases, PHASE_OF_STAGE, waitingApprovers } from '../../app/server/src/seed/fake-company-gy0040c.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore, RETRY_DANG_DO_ONCE } from '../../app/server/src/seed/fake-company-loader.js';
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
  const fake = (reads: Record<string, unknown>, stateOf: (path: string, token: string) => string = () => 'CHO_DUYET') => {
    const posts: { path: string; body: any; token: string }[] = [];
    const api = { call: async (method: string, path: string, body: unknown, token: string) => {
      if (method === 'GET') return typeof reads[path] === 'function' ? (reads[path] as () => unknown)() : reads[path];
      posts.push({ path, body, token });
      return { id: 'moi', trangThai: stateOf(path, token) };
    } } as unknown as ApiClient;
    return { api, posts };
  };
  const req = { projectId: 'p', today: '2026-12-23', ngayCan: '2027-01-06', ghiChu: 'x', dong: [{ vatTuId: 'v', soLuong: '1' }] };

  const flowPath = '/luong-duyet?loai=DE_XUAT_VAT_TU&chungTuId=cu';
  const waitingFor = (...ids: string[]) => ({ lanTrinh: [{ trangThai: 'DANG_DUYET', cap: [{ dangCho: { nguoiDuyet: ids.map((id) => ({ id })) }, nhanh: null }] }] });
  const old = (trangThai: string) => ({ '/du-an/p/de-xuat-vat-tu': [{ id: 'cu', trangThai, ghiChu: 'x' }], [flowPath]: waitingFor('u1') });
  const same = async (ids: string[]) => ids;

  it.each([
    ['NHAP', true, 'THEM', ['gui', 'duyet']],
    ['CHO_DUYET', true, 'THEM', ['duyet']],
    ['CHO_DUYET', false, 'DA_CO', []],
    ['DA_DUYET', true, 'DA_CO', []],
  ] as const)('đề xuất đang %s (cần duyệt: %s): %s, chỉ làm bước còn thiếu, không lập thêm', async (trangThai, approve, outcome, steps) => {
    const { api, posts } = fake(old(trangThai), () => 'DA_DUYET');
    expect(await addRequisition(api, { manager: 'cht', approvers: approve ? same : null }, req)).toBe(outcome);
    expect(posts.map((p) => p.path)).toEqual(steps.map((s) => `/de-xuat-vat-tu/cu/${s}`));
  });

  it('GY-0040d: duyệt theo người mà luồng đang chờ, qua từng cấp; người không duyệt được thì thử người kế tiếp', async () => {
    const levels = [waitingFor('hong', 'bdh'), waitingFor('pgd')];
    const { api, posts } = fake({ ...old('CHO_DUYET'), [flowPath]: () => levels.shift() }, (_path, token) => {
      if (token === 'hong') throw new Error('POST /x → 403: {}');
      return token === 'pgd' ? 'DA_DUYET' : 'CHO_DUYET';
    });
    expect(await addRequisition(api, { manager: 'cht', approvers: same }, req)).toBe('THEM');
    expect(posts.map((p) => p.token)).toEqual(['hong', 'bdh', 'pgd']);
  });

  it('GY-0040d: lỗi máy chủ hay mất mạng khi duyệt thì báo hỏng, không coi là "chờ người duyệt"', async () => {
    for (const message of ['POST /x → 500: {}', 'fetch failed']) {
      const { api } = fake(old('CHO_DUYET'), () => { throw new Error(message); });
      await expect(addRequisition(api, { manager: 'cht', approvers: same }, req)).rejects.toThrow(message);
    }
  });

  it('GY-0040d: không ai duyệt được cấp đang chờ thì để đề xuất chờ duyệt, không báo hỏng cả phần nạp', async () => {
    const { api, posts } = fake(old('CHO_DUYET'));
    expect(await addRequisition(api, { manager: 'cht', approvers: async () => [] }, req)).toBe('CHO_NGUOI_DUYET');
    expect(posts).toEqual([]);
  });

  it('GY-0040d: đọc người đang được chờ ở cấp thường và nhánh song song, bỏ phiên đã kết thúc', () => {
    const slot = (id: string) => ({ nguoiDuyet: [{ id }] });
    expect(waitingApprovers({ lanTrinh: [
      { trangThai: 'DANG_DUYET', cap: [{ dangCho: slot('a'), nhanh: null }, { dangCho: null, nhanh: [{ dangCho: slot('b') }, { dangCho: null }] }] },
      { trangThai: 'HUY', cap: [{ dangCho: slot('c') }] },
    ] })).toEqual(['a', 'b']);
    expect(waitingApprovers({ lanTrinh: [] })).toEqual([]);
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

  it('GY-0040d: đề xuất đang chờ ban điều hành khu vực (bộ cấu hình mẫu 368) và phần nạp đã xếp dở dang: thử lại một lần, đúng người duyệt', async () => {
    expect(RETRY_DANG_DO_ONCE).toContain(GY0040C_UNIT);
    const p = await project();
    const db = t.prisma;
    // Dựng đúng tình trạng máy chạy thử: đề xuất đã gửi, phiên duyệt chụp cấp của ban điều hành khu vực. Sửa bản chụp của riêng phiên này,
    // không đặt bảng hạn mức chung vì các bài khác dùng cùng cơ sở dữ liệu.
    await db.materialRequisition.updateMany({ where: { projectId: p.id, note: GY0040C_NOTES.daDuyet }, data: { note: 'Đề xuất của bài trước (giả lập)' } });
    const manager = await client.login(`cht.na01.gialap${suffix}`, password);
    const material = await db.material.findFirstOrThrow({ where: { code: { endsWith: suffix } } });
    const req = await client.call('POST', `/du-an/${p.id}/de-xuat-vat-tu`, { ngay: '2026-12-24', ghiChu: GY0040C_NOTES.daDuyet, dong: [{ vatTuId: material.id, soLuong: '1' }] }, manager);
    await client.call('POST', `/de-xuat-vat-tu/${req.id}/gui`, {}, manager);
    const request = await db.approvalRequest.findFirstOrThrow({ where: { docType: 'DE_XUAT_VAT_TU', docId: req.id } });
    await db.approvalRequest.update({ where: { id: request.id }, data: { levels: (request.levels as Json[]).map((l) => ({ ...l, vaiTro: ['BAN_DIEU_HANH_KV'] })) } });
    const bdh = await db.user.findUniqueOrThrow({ where: { username: `bdh.khuvuc.gialap${suffix}` } });
    const status = async () => (await db.materialRequisition.findUniqueOrThrow({ where: { id: req.id } }));
    const retry = async () => {
      store.value = { ...store.value!, daNap: store.value!.daNap.filter((u) => u !== GY0040C_UNIT), dangDo: [GY0040C_UNIT], daThuLai: [] };
      const r = await run();
      expect(r).toMatchObject({ daNapLanNay: [GY0040C_UNIT], dangDo: [] });
    };

    // Chưa ai ở dự án giữ vai trò đó: để đề xuất chờ, không duyệt sai người, không làm hỏng phần nạp. GY-0042: tệp nay có bdh.cum1 cho
    // cụm Nghệ An; tắt tài khoản đó để dựng lại đúng máy chạy thử lúc chưa có (tắt chứ không gỡ vai trò, vì mỗi lượt nạp bù lại vai trò còn thiếu).
    await db.user.update({ where: { username: `bdh.cum1.gialap${suffix}` }, data: { active: false } });
    await retry();
    expect((await status()).status).toBe('CHO_DUYET');

    await db.roleAssignment.create({ data: { userId: bdh.id, role: 'BAN_DIEU_HANH_KV', projectId: p.id } });
    await retry();
    expect(await status()).toMatchObject({ status: 'DA_DUYET', decidedById: bdh.id });
    expect(await db.materialRequisition.count({ where: { projectId: p.id, note: GY0040C_NOTES.daDuyet } })).toBe(1);
  }, 600_000);
});

// M21-11c (docs/54 mục 6.5, 10; data/gia-lap/README.md): nạp bộ giả lập SẢN LƯỢNG – HIỆU QUẢ QUA API trên cơ sở dữ liệu kiểm thử: loại công
// việc, gắn dòng BOQ, định mức hao phí đã duyệt (người lập không tự duyệt), kế hoạch sản lượng đã duyệt với giá trị máy chủ tự tính theo đơn giá
// hợp đồng, mục tiêu công ty, hao hụt cho phép, thuế hợp đồng; chạy lại thì bỏ qua, không trùng. Bài dùng năm riêng và hậu tố riêng để không
// đụng số liệu dùng chung của bài khác. Dữ liệu trong tệp này đều là giả lập.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { DEFAULT_MACHINE_CONFIG } from '../../app/server/src/machines/machine-calc.js';
import { DEFAULT_WORK_TYPE_GROUPS } from '../../app/server/src/output/output-config.js';
import { parseNormRate } from '../../app/server/src/output/productivity-calc.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { hasYearTarget, loadOutputData, seedYear, type OutputSeedResult } from '../../app/server/src/seed/fake-output-loader.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const spec: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m21-san-luong-hieu-qua.json', import.meta.url), 'utf8'));
const chain: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/chuoi-toan-trinh.json', import.meta.url), 'utf8'));
const m1: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m1-du-an-cau-duong.json', import.meta.url), 'utf8'));

/** Khối lượng hợp đồng của dòng BOQ giả lập (bộ M1) theo khóa của bộ toàn chuỗi. */
function m1Quantity(key: string): number {
  const ref = chain.dongBoq[key];
  let found: Json = null;
  const walk = (o: Json): void => {
    if (found || !o || typeof o !== 'object') return;
    if (!Array.isArray(o) && o.maHieu === ref.maHieu && String(o.noiDung ?? '').includes(ref.chua)) found = o;
    for (const v of Object.values(o)) walk(v);
  };
  walk(m1.hopDongNhanThau);
  if (!found) throw new Error(`Không thấy dòng ${key} trong bộ M1`);
  return Number(found.khoiLuong);
}

describe('M21-11c: hàm thuần và bộ dữ liệu', () => {
  it('năm nạp theo giờ Việt Nam, ghi đè được', () => {
    expect(seedYear(new Date('2026-12-31T17:30:00Z'))).toBe(2027); // 17:30 UTC 31/12 đã là 00:30 01/01/2027 giờ Việt Nam
    expect(seedYear(new Date('2026-12-31T10:00:00Z'))).toBe(2026);
    expect(seedYear(new Date('2026-06-01T00:00:00Z'), 2091)).toBe(2091);
  });

  it('mục tiêu năm đã có (trừ bản đã hủy, trừ mục tiêu tháng) thì không lập chồng', () => {
    expect(hasYearTarget([])).toBe(false);
    expect(hasYearTarget([{ thang: null, trangThai: 'HUY' }, { thang: 3, trangThai: 'DA_DUYET' }])).toBe(false);
    expect(hasYearTarget([{ thang: null, trangThai: 'NHAP' }])).toBe(true);
  });

  it('mọi con số ghi rõ là ví dụ; tài khoản, loại công việc đều giả lập', () => {
    expect(spec.ghiChuViDu).toContain('CHỈ LÀ VÍ DỤ');
    for (const u of spec.nguoiDung) expect(u.tenDangNhap).toContain('gialap');
    for (const w of spec.loaiCongViec) expect(w.ten).toContain('giả lập');
    for (const n of spec.dinhMuc) expect(n.ghiChu).toContain('ví dụ');
    for (const h of spec.haoHutChoPhep) expect(h.ghiChu).toContain('ví dụ');
    expect(spec.mucTieuCongTy.ghiChu).toContain('ví dụ');
    expect(spec.cauHinhThue.ghiChu).toContain('ví dụ');
  });

  it('nhóm khung có sẵn, loại máy trong danh mục mặc định, hao phí hợp lệ; khóa tham chiếu khớp nhau', () => {
    const groups = new Set(DEFAULT_WORK_TYPE_GROUPS.map((g) => g.code));
    const keys = new Set(spec.loaiCongViec.map((w: Json) => w.khoa));
    for (const w of spec.loaiCongViec) expect(groups.has(w.nhom)).toBe(true);
    for (const g of spec.ganBoq) {
      expect(keys.has(g.loai)).toBe(true);
      expect(chain.dongBoq[g.dong]).toBeTruthy();
    }
    for (const n of spec.dinhMuc) {
      expect(keys.has(n.loai)).toBe(true);
      expect(parseNormRate(n.haoPhiNhanCong)).not.toBeNull();
      for (const m of n.may) {
        expect(DEFAULT_MACHINE_CONFIG.danhMucLoaiMay).toContain(m.loaiMay);
        expect(parseNormRate(m.haoPhi)).not.toBeNull();
      }
    }
  });

  it('kế hoạch sản lượng không vượt khối lượng hợp đồng của bộ M1 (cộng theo dòng BOQ), tháng hợp lệ', () => {
    const sum = new Map<string, number>();
    for (const l of spec.keHoachSanLuong.dong) {
      expect(l.thang).toBeGreaterThanOrEqual(1);
      expect(l.thang).toBeLessThanOrEqual(12);
      expect(chain.dongBoq[l.dong]).toBeTruthy();
      sum.set(l.dong, (sum.get(l.dong) ?? 0) + Number(l.khoiLuong));
    }
    for (const [key, total] of sum) expect(total).toBeLessThanOrEqual(m1Quantity(key));
  });
});

describe.skipIf(!hasDatabase)('M21-11c: nạp bộ sản lượng – hiệu quả qua API', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let projectId: string;
  let contractId: string;
  let first: OutputSeedResult;
  const lineKeys: Record<string, string> = {};
  const unitPrice: Record<string, bigint> = { DAP_D1: 128_500n, CPDD_D1: 462_300n, BT_MO_M1: 2_290_000n };
  const year = 2040 + Math.floor(Math.random() * 60); // năm riêng, không đụng số liệu dùng chung của bài khác
  const password = 'mat-khau-gia-lap-m21';
  const suffix = `_${uniq('T').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const run = () =>
    loadOutputData(client, {
      today: new Date(), nam: year, duAnId: projectId, hopDongId: contractId, suffix, password, adminToken,
      lineKeyOf: (key) => {
        if (!lineKeys[key]) throw new Error(`thiếu dòng ${key}`);
        return lineKeys[key];
      },
    }, spec);

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-m21');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-11c');
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-11c', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-11c', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M21C'), ngayKy: '2026-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '9000000000',
      phan: [{ ma: 'P1', ten: 'Cầu và đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    for (const key of Object.keys(unitPrice)) {
      const ref = chain.dongBoq[key];
      const body = (await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
        phanId: contract.parts[0].id, maHieu: ref.maHieu, noiDung: `Dòng giả lập ${ref.chua}`, donVi: 'm3', khoiLuong: String(m1Quantity(key)), donGia: String(unitPrice[key]),
      }).expect(201)).body as { lineKey: string };
      lineKeys[key] = body.lineKey;
    }
    await activateVersion(t.prisma, contract.versions[0].id, '2026-01-01');
    // Hao hụt cho phép theo nhóm cần nhóm đã có vật tư (lệnh nạp thật dùng nhóm "Xi măng" của bộ toàn chuỗi).
    await t.prisma.material.create({ data: { code: uniq('XM'), name: 'Xi măng giả lập M21-11c', unit: 'tấn', group: `${spec.haoHutChoPhep[0].nhomVatTu}${suffix}` } });
    first = await run();
  }, 180_000);

  afterAll(async () => {
    await t?.close();
  });

  it('M21-11c: loại công việc dưới nhóm khung, dòng BOQ đã gắn, định mức đã duyệt bởi người khác người lập', async () => {
    expect(first.boQua).toBe(false);
    expect(first.nam).toBe(year);
    const types = await t.prisma.workType.findMany({ where: { id: { in: Object.values(first.loaiCongViecIds) } }, include: { parent: true } });
    expect(types).toHaveLength(spec.loaiCongViec.length);
    for (const w of spec.loaiCongViec) {
      const row = types.find((x) => x.code === `${w.ma}${suffix}`.toUpperCase());
      expect(row?.parent?.code).toBe(w.nhom);
      expect(row?.standardUnit).toBe('m3');
    }
    expect(first.dongBoqDaGan).toBe(spec.ganBoq.length);
    const links = await t.prisma.boqLineWorkType.findMany({ where: { contractId } });
    expect(links).toHaveLength(spec.ganBoq.length);
    const norms = await t.prisma.productivityNorm.findMany({ where: { id: { in: first.dinhMucIds } } });
    expect(norms).toHaveLength(spec.dinhMuc.length);
    for (const n of norms) {
      expect(n.status).toBe('DA_DUYET');
      expect(n.approvedById).not.toBe(n.createdById);
    }
  });

  it('M21-11c: kế hoạch sản lượng đã duyệt; giá trị dòng = khối lượng × đơn giá hợp đồng (máy chủ tự tính)', async () => {
    expect(first.keHoach).toMatchObject({ trangThai: 'DA_NAP', trangThaiDuyet: 'DA_DUYET', soDong: spec.keHoachSanLuong.dong.length });
    const plan = await t.prisma.outputPlan.findUniqueOrThrow({ where: { id: first.keHoach.id! }, include: { lines: true } });
    expect(plan).toMatchObject({ year, status: 'DA_DUYET', version: 0 });
    expect(plan.lines).toHaveLength(spec.keHoachSanLuong.dong.length);
    const expected = spec.keHoachSanLuong.dong.reduce((s: bigint, l: Json) => s + BigInt(l.khoiLuong) * unitPrice[l.dong]!, 0n);
    expect(plan.lines.reduce((s, l) => s + l.amount, 0n)).toBe(expected);
  });

  it('M21-11c: mục tiêu công ty đã duyệt (hai người ban giám đốc), hao hụt cho phép theo nhóm, thuế hợp đồng nhập bởi kế toán trưởng', async () => {
    const target = await t.prisma.companyOutputTarget.findUniqueOrThrow({ where: { id: first.mucTieu.id! } });
    expect(target).toMatchObject({ year, month: null, status: 'DA_DUYET', amount: BigInt(spec.mucTieuCongTy.giaTri) });
    expect(target.approvedById).not.toBe(target.createdById);
    expect(first.haoHut).toEqual({ daGhi: spec.haoHutChoPhep.length, daCo: 0 });
    const allowance = await t.prisma.materialLossAllowance.findFirstOrThrow({ where: { materialGroup: `${spec.haoHutChoPhep[0].nhomVatTu}${suffix}` } });
    expect(allowance).toMatchObject({ allowanceBp: spec.haoHutChoPhep[0].tyLeChoPhepPhanVan, normIncludesLoss: true });
    expect(first.thue).toBe('DA_NAP');
    const vat = await t.prisma.contractRevenueSetting.findUniqueOrThrow({ where: { contractId } });
    expect(vat).toMatchObject({ priceIncludesVat: true, vatRateBp: spec.cauHinhThue.thueSuatPhanVan });
  });

  it('M21-11c: chạy lại thì bỏ qua cả bộ, không trùng bản ghi', async () => {
    const counts = async () => ({
      types: await t.prisma.workType.count({ where: { code: { endsWith: suffix.toUpperCase() } } }),
      norms: await t.prisma.productivityNorm.count({ where: { workTypeId: { in: Object.values(first.loaiCongViecIds) } } }),
      plans: await t.prisma.outputPlan.count({ where: { projectId, year } }),
      targets: await t.prisma.companyOutputTarget.count({ where: { year } }),
      allowances: await t.prisma.materialLossAllowance.count({ where: { materialGroup: { endsWith: suffix } } }),
    });
    const before = await counts();
    const again = await run();
    expect(again.boQua).toBe(true);
    expect(again.lyDoBoQua).toContain('đã nạp');
    expect(await counts()).toEqual(before);
  });
});

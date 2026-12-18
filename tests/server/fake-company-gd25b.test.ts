// GD-25b (góp ý GY-0003, GY-0004, GY-0005 ngày 18/12; docs/gd25b-doi-chieu-tai-lieu-kiem-thu.md): phần nạp bù của bộ công ty giả lập.
// Máy chạy thử (368.bonben.us) đã nạp dự án GLC-NA-01 trước khi tệp có tài khoản nhacungcap.na01.gialap (M8-10, 05/12), nên tài khoản này
// chưa bao giờ được tạo: đăng nhập báo sai tên hoặc mật khẩu. Bài này dựng lại đúng tình huống đó (nạp bằng tệp chưa có tài khoản, đánh dấu
// mọi phần khác đã nạp), rồi nạp lượt sau bằng tệp hiện tại: phần bù tạo tài khoản theo cơ chế tài khoản ngoài, đăng nhập được bằng mật khẩu
// giả lập, gửi được báo giá trên cổng nhà cung cấp; không đổi dữ liệu đã có; chạy lại không tạo trùng. Mọi số liệu là giả lập (data/gia-lap).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { GD25B_REQUISITION_NOTE, GD25B_UNIT, gd25bDeliveryPlace, missingExternalAccounts } from '../../app/server/src/seed/fake-company-gd25b.js';
import { capabilityUnits } from '../../app/server/src/seed/fake-company-capability.js';
import { companyUnits, lateUnits, loadCompanyStep, memoryProgressStore } from '../../app/server/src/seed/fake-company-loader.js';
import { PROCUREMENT_REQUISITION_NOTES } from '../../app/server/src/seed/fake-company-procurement.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));
const SUPPLIER = 'nhacungcap.na01.gialap';

describe('GD-25b: phần nạp bù trong danh sách phần nạp', () => {
  it('là phần GL-8 trở đi (máy đã nạp xong vẫn nạp ở lượt sau), đứng ngay trước phần năng lực GD-22c', () => {
    const units = companyUnits(full);
    expect(lateUnits(units)).toContain(GD25B_UNIT);
    expect(units.filter((u) => u === GD25B_UNIT)).toHaveLength(1);
    expect(units.indexOf(GD25B_UNIT)).toBe(units.length - capabilityUnits(full).length - 1);
    // Đề xuất của yêu cầu báo giá GD-25b thuộc đường hỏi giá, không lẫn vào đề xuất của phần kho GL-4d.
    expect(PROCUREMENT_REQUISITION_NOTES).toContain(GD25B_REQUISITION_NOTE);
  });

  it('tài khoản ngoài cần tạo: có trong tệp, chưa có trong cơ sở dữ liệu, dự án đã có; dự án chưa nạp thì bỏ qua', () => {
    const users = full.nguoiDung as Json[];
    expect(users.find((u) => u.tenDangNhap === SUPPLIER)).toMatchObject({ vaiTro: 'NHA_CUNG_CAP', taiKhoanNgoai: true, duAn: ['GLC-NA-01'], doiTac: 'ncc01' });
    const existing = new Set(users.filter((u) => u.taiKhoanNgoai && u.tenDangNhap !== SUPPLIER).map((u) => u.tenDangNhap as string));
    const plans = missingExternalAccounts(users, existing, (c) => (c === 'GLC-NA-01' ? 'p-na01' : undefined), (u) => u.tenDangNhap, (k) => `doi-tac-${k}`);
    expect(plans).toEqual([{ tenDangNhap: SUPPLIER, hoTen: expect.any(String), vaiTro: 'NHA_CUNG_CAP', duAnId: 'p-na01', doiTacId: 'doi-tac-ncc01' }]);
    expect(missingExternalAccounts(users, existing, () => undefined, (u) => u.tenDangNhap, () => 'x')).toEqual([]);
    // Tài khoản trong công ty không thuộc phần này (phần bo-sung:tai-khoan lo).
    expect(plans.every((p) => users.find((u) => u.tenDangNhap === p.tenDangNhap).taiKhoanNgoai)).toBe(true);
  });
});

/** Tệp thu gọn: chỉ dự án GLC-NA-01. */
const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => p.ma === 'GLC-NA-01') };
/** Tệp như lúc máy chạy thử nạp GLC-NA-01 (chưa có tài khoản nhà cung cấp). */
const before: Json = { ...data, nguoiDung: data.nguoiDung.filter((u: Json) => u.tenDangNhap !== SUPPLIER) };
const NEEDED = ['khung:doi-tac', 'khung:nguoi-dung', 'khung:vat-tu', 'du-an:GLC-NA-01'];

describe.skipIf(!hasDatabase)('GD-25b: nạp bù tài khoản ngoài và yêu cầu báo giá đang nhận (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gd25b')}`;
  const store = memoryProgressStore();
  const opts = () => ({ today: new Date(), suffix, password, budgetMs: 1_500_000 });
  const projectId = async () => (await t.prisma.project.findUniqueOrThrow({ where: { code: `GLC-NA-01${suffix}` } })).id;
  const otherExternals = () => t.prisma.user.findMany({ where: { external: true, username: { endsWith: suffix } }, include: { roles: true }, orderBy: { username: 'asc' } });
  let externalsBefore: Json[] = [];
  let usersBefore = 0;

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gd25b');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Lượt cũ: tệp chưa có tài khoản nhà cung cấp; chỉ nạp phần cần cho dự án, mọi phần khác (kể cả phần bù) coi như đã nạp.
    store.value = { daNap: companyUnits(before).filter((u) => !NEEDED.includes(u)), dangDo: [], dangLam: null };
    const r = await loadCompanyStep(client, adminToken, before, opts(), store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
    externalsBefore = await otherExternals();
    usersBefore = await t.prisma.user.count({ where: { username: { endsWith: suffix } } });
  }, 1_500_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GY-0005: trước phần bù tài khoản nhà cung cấp chưa có (đăng nhập báo sai); lượt nạp sau tạo tài khoản ngoài đúng dự án, đối tác', async () => {
    expect(await t.prisma.user.findUnique({ where: { username: `${SUPPLIER}${suffix}` } })).toBeNull();
    await expect(client.login(`${SUPPLIER}${suffix}`, password)).rejects.toThrow();

    store.value!.daNap = store.value!.daNap.filter((u) => u !== GD25B_UNIT);
    const r = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(r.daNapLanNay).toEqual([GD25B_UNIT]);
    expect(r.dangDo).toEqual([]);

    const user = await t.prisma.user.findUniqueOrThrow({ where: { username: `${SUPPLIER}${suffix}` }, include: { roles: true, partner: true } });
    expect(user.external).toBe(true);
    expect(user.active).toBe(true);
    expect(user.roles).toEqual([expect.objectContaining({ role: 'NHA_CUNG_CAP', projectId: await projectId() })]);
    expect(user.partner?.code).toBe(`GLC-NCC-01${suffix}`);
    // Mật khẩu là mật khẩu giả lập của lệnh nạp (SEED_PASSWORD), không viết trong kho.
    const token = await client.login(`${SUPPLIER}${suffix}`, password);
    expect(token).toBeTruthy();
  }, 600_000);

  it('không đổi dữ liệu đã có: tài khoản ngoài khác giữ nguyên (mật khẩu, vai trò), chỉ thêm đúng một tài khoản', async () => {
    const after = await otherExternals();
    const same = after.filter((u) => u.username !== `${SUPPLIER}${suffix}`);
    expect(same.map((u) => [u.username, u.passwordHash, u.roles.map((r: Json) => `${r.role}:${r.projectId}`)])).toEqual(
      externalsBefore.map((u) => [u.username, u.passwordHash, u.roles.map((r: Json) => `${r.role}:${r.projectId}`)]),
    );
    expect(await t.prisma.user.count({ where: { username: { endsWith: suffix } } })).toBe(usersBefore + 1);
  });

  it('nhà cung cấp thấy yêu cầu báo giá đang nhận của GLC-NA-01 trên cổng và gửi được báo giá; không thấy báo giá của ai khác', async () => {
    const token = await client.login(`${SUPPLIER}${suffix}`, password);
    const list = (await client.call('GET', '/nha-cung-cap/yeu-cau-bao-gia', {}, token)) as Json[];
    const open = list.filter((r) => new Date(r.hanNhan).getTime() > Date.now());
    expect(open).toHaveLength(1);
    expect(open[0].duAnId).toBe(await projectId());
    const detail = await client.call('GET', `/nha-cung-cap/yeu-cau-bao-gia/${open[0].id}`, {}, token);
    expect(detail.noiGiao).toBe(gd25bDeliveryPlace('GLC-NA-01'));
    expect(detail.dong.length).toBeGreaterThan(0);
    expect(detail.baoGiaCuaToi).toEqual([]);
    const sent = await client.call('POST', `/nha-cung-cap/yeu-cau-bao-gia/${open[0].id}/bao-gia`, {
      hieuLucDen: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
      thueSuatPhanVan: 800,
      dieuKhoanThanhToan: 'Thanh toán trong 30 ngày (giả lập)',
      soNgayNo: 30,
      thoiGianGiaoNgay: 5,
      dong: detail.dong.map((l: Json) => ({ dongYeuCauId: l.id, donGia: '15000000', soLuongCungCap: l.soLuong })),
    }, token);
    expect(sent.baoGiaCuaToi).toHaveLength(1);
    // Đề xuất gốc: người lập không tự duyệt.
    const req = await t.prisma.materialRequisition.findFirstOrThrow({ where: { projectId: await projectId(), note: GD25B_REQUISITION_NOTE } });
    expect(req.status).toBe('DA_DUYET');
    expect(req.decidedById).not.toBe(req.createdById);
  }, 300_000);

  it('chạy lại không tạo trùng tài khoản, đề xuất hay yêu cầu báo giá', async () => {
    const pid = await projectId();
    const count = async () => [
      await t.prisma.user.count({ where: { username: { endsWith: suffix } } }),
      await t.prisma.materialRequisition.count({ where: { projectId: pid, note: GD25B_REQUISITION_NOTE } }),
      await t.prisma.quotationRequest.count({ where: { projectId: pid, deliveryLocation: gd25bDeliveryPlace('GLC-NA-01') } }),
    ];
    const first = await count();
    expect(first.slice(1)).toEqual([1, 1]);
    store.value!.daNap = store.value!.daNap.filter((u) => u !== GD25B_UNIT);
    const again = await loadCompanyStep(client, adminToken, data, opts(), store);
    expect(again.daNapLanNay).toEqual([GD25B_UNIT]);
    expect(await count()).toEqual(first);
  }, 300_000);
});

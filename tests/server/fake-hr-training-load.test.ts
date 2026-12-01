// M19-11b (docs/52 mục 8 — M19-11; data/gia-lap/README.md): nạp bộ giả lập nhân sự – năng lực – đào tạo QUA API trên cơ sở dữ liệu kiểm thử:
// năng lực, chức danh và yêu cầu, khóa, kế hoạch năm, 5 nhân viên GL-NS-xxx, chứng chỉ, hai buổi (buổi đã qua có kết quả do người khác
// người học xác nhận), hợp đồng lao động hiệu lực, chấm công văn phòng một tháng đã chốt, kỳ lương nháp đã tính; chạy lại thì bỏ qua.
// Bài chạy song song với bài khác trên cùng cơ sở dữ liệu nên dùng đơn vị riêng, tháng công xa (2039-07), hậu tố mã, và thành phần lương
// tạo ở trạng thái ngừng dùng (thành phần lương là chung toàn công ty — đang dùng thì làm lệch số của bài bảng lương khác).
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { loadHrTraining, previousMonth, resolveDay, type HrTrainingSeedResult } from '../../app/server/src/seed/fake-hr-training-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const spec: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/m19-nang-luc-dao-tao.json', import.meta.url), 'utf8'));

describe('M19-11b: hàm thuần và phần bổ sung của bộ dữ liệu', () => {
  it('ngày HOM_NAY±n theo ngày Việt Nam, tháng trước (qua năm), ngày cố định giữ nguyên', () => {
    const now = new Date('2026-12-01T03:00:00Z');
    expect(resolveDay('HOM_NAY-20', now)).toBe('2026-11-11');
    expect(resolveDay('HOM_NAY+30', now)).toBe('2026-12-31');
    expect(resolveDay('2025-08-01', now)).toBe('2025-08-01');
    expect(previousMonth(now)).toBe('2026-11');
    // 31/12 lúc 20:00 UTC đã là 01/01 giờ Việt Nam → tháng trước là tháng 12.
    expect(previousMonth(new Date('2026-12-31T20:00:00Z'))).toBe('2026-12');
    expect(previousMonth(new Date('2027-01-10T00:00:00Z'))).toBe('2026-12');
  });

  it('hợp đồng, thành phần lương, tài khoản: tiền là chuỗi số nguyên đồng, mỗi nhân viên một hợp đồng, tài khoản đủ ba vai trò', () => {
    const employees = new Set(spec.nhanVien.map((e: Json) => e.khoa));
    expect(spec.hopDongLaoDong.map((c: Json) => c.nhanVien).sort()).toEqual([...employees].sort());
    for (const c of spec.hopDongLaoDong) {
      expect(c.luong).toMatch(/^\d+$/);
      for (const p of c.phuCap) expect(p.soTien).toMatch(/^\d+$/);
      expect(c.so).toMatch(/^GL-HDLD-/);
    }
    expect(spec.nguoiDung.map((u: Json) => u.vaiTro).sort()).toEqual(['KE_TOAN', 'KE_TOAN_TRUONG', 'PHONG_NHAN_SU']);
    for (const u of spec.nguoiDung) expect(u.tenDangNhap).toContain('gialap');
    for (const c of spec.thanhPhanLuong) expect(c.ma).toMatch(/^GL_/);
    for (const x of spec.chamCongVanPhong.ngoaiLe) expect(employees.has(x.nhanVien)).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M19-11b: nạp bộ nhân sự – năng lực – đào tạo qua API', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  let unitId: string;
  let first: HrTrainingSeedResult;
  const password = 'mat-khau-gia-lap-m19';
  const suffix = `_${uniq('T').slice(2).toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const thang = '2039-07';
  // Thành phần lương ngừng dùng (xem đầu tệp).
  const testSpec = { ...spec, thanhPhanLuong: spec.thanhPhanLuong.map((c: Json) => ({ ...c, dangDung: false })) };
  const run = () =>
    loadHrTraining(client, {
      today: new Date(), thang, donViId: unitId, suffix, password, adminToken,
      employeeExists: async (code) => (await t.prisma.employee.count({ where: { code } })) > 0,
    }, testSpec);

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-m19');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV-M19'), name: 'Phòng giả lập M19-11b', type: 'PHONG', validFrom: new Date('2010-01-01') } })).id;
    first = await run();
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('danh mục năng lực, chức danh có yêu cầu, khóa, kế hoạch năm đúng số của bộ dữ liệu; nhân viên thuộc đơn vị đã chọn', async () => {
    expect(first.boQua).toBe(false);
    expect(Object.keys(first.nangLuc)).toHaveLength(spec.nangLuc.length);
    expect(Object.keys(first.chucDanh)).toHaveLength(spec.chucDanh.length);
    expect(Object.keys(first.khoa)).toHaveLength(spec.khoaDaoTao.length);
    expect(first.keHoach).toHaveLength(spec.keHoachNam.length);
    const requirements = await t.prisma.jobTitleRequirement.count({ where: { jobTitleId: first.chucDanh['chi-huy-truong'] } });
    expect(requirements).toBe(5);
    const employees = await t.prisma.employee.findMany({ where: { code: { endsWith: suffix } }, select: { code: true, orgUnitId: true, userId: true } });
    expect(employees.map((e) => e.code).sort()).toEqual(spec.nhanVien.map((e: Json) => `${e.ma}${suffix}`).sort());
    expect(employees.every((e) => e.orgUnitId === unitId && e.userId === null)).toBe(true);
    expect(Object.values(first.taiKhoan).every((u) => u.endsWith(suffix.toLowerCase()))).toBe(true);
  });

  it('buổi đã qua: đạt, không đạt, vắng; người xác nhận là phòng nhân sự (không phải người học); người đạt có chứng chỉ an toàn từ đào tạo', async () => {
    const hrToken = await client.login(first.taiKhoan.PHONG_NHAN_SU, password);
    const past = await client.call('GET', `/dao-tao/buoi/${first.buoiIds[0]}`, {}, hrToken);
    const byEmp = (k: string) => past.nguoiHoc.find((r: Json) => r.nhanVienId === first.nhanVien[k]);
    expect(byEmp('ks1')).toMatchObject({ coMat: true, ketQua: 'DAT', diem: 85 });
    expect(byEmp('ks1').chungChiId).toBeTruthy();
    expect(byEmp('ks2')).toMatchObject({ coMat: true, ketQua: 'KHONG_DAT', diem: 45, chungChiId: null });
    expect(byEmp('ks3')).toMatchObject({ coMat: false, ketQua: 'CHUA_CO' });
    const hrUser = await t.prisma.user.findUnique({ where: { username: first.taiKhoan.PHONG_NHAN_SU } });
    expect(byEmp('ks1').nguoiXacNhanId).toBe(hrUser!.id);
    // Buổi sắp tới: hai người học, chưa có kết quả.
    const upcoming = await client.call('GET', `/dao-tao/buoi/${first.buoiIds[1]}`, {}, hrToken);
    expect(upcoming.nguoiHoc).toHaveLength(2);
    expect(upcoming.nguoiHoc.every((r: Json) => r.ketQua === 'CHUA_CO' && !r.nguoiXacNhanId)).toBe(true);
    // Chứng chỉ: hai chứng chỉ nhập tay của bộ dữ liệu, cộng chứng chỉ an toàn của người đạt.
    expect(first.chungChiIds).toHaveLength(2);
    const ks1Certs = await client.call('GET', `/nhan-vien/${first.nhanVien.ks1}/chung-chi`, {}, hrToken);
    expect((Array.isArray(ks1Certs) ? ks1Certs : ks1Certs.chungChi ?? ks1Certs.dong).some((c: Json) => c.loai === 'AN_TOAN')).toBe(true);
  });

  it('hợp đồng lao động hiệu lực, chấm công tháng đã chốt có ngày sửa tay, kỳ lương nháp đã tính chỉ gồm người có hợp đồng phủ tháng', async () => {
    const contracts = await t.prisma.laborContract.findMany({ where: { id: { in: first.hopDongIds } }, select: { status: true } });
    expect(contracts).toHaveLength(5);
    expect(contracts.every((c) => c.status === 'HIEU_LUC')).toBe(true);
    expect(first.thang).toBe(thang);
    expect(first.soNgayCong).toBeGreaterThanOrEqual(5 * 18);
    expect(first.bangCongDaChot).toBe(true);
    const period = await t.prisma.attendancePeriod.findFirst({ where: { month: new Date(`${thang}-01`), scopeKey: `DV:${unitId}` } });
    expect(period?.status).toBe('DA_CHOT');
    // Thành phần lương mang hậu tố, tạo ngừng dùng trong bài này.
    expect(first.thanhPhanLuong.tao.sort()).toEqual(spec.thanhPhanLuong.map((c: Json) => `${c.ma}${suffix}`.toUpperCase()).sort());
    expect(first.kyLuongId).toBeTruthy();
    const accountant = await client.login(first.taiKhoan.KE_TOAN, password);
    const payroll = await client.call('GET', `/bang-luong/${first.kyLuongId}`, {}, accountant);
    expect(payroll.trangThai).toBe('NHAP');
    // Hợp đồng của GL-NS-002 hết hạn 31/07/2027 nên không có dòng ở tháng 2039-07.
    const expected = ['ks1', 'ks3', 'cht1', 'dt1'].map((k) => first.nhanVien[k]).sort();
    expect(payroll.dong.map((d: Json) => d.nhanVienId).sort()).toEqual(expected);
  });

  it('chạy lại: mã GL-NS-001 đã có thì bỏ qua cả bộ, không tạo thêm', async () => {
    const before = await t.prisma.employee.count({ where: { code: { endsWith: suffix } } });
    const again = await run();
    expect(again.boQua).toBe(true);
    expect(await t.prisma.employee.count({ where: { code: { endsWith: suffix } } })).toBe(before);
  });
});

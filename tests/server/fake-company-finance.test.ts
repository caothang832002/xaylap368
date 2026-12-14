// GL-8e (docs/59): dữ liệu giả lập kế toán, dự thầu, bảo hiểm, thiết bị, công cụ dụng cụ, bảo hành của bộ công ty giả lập.
// PL-66 (CHUA-DOI-CHIEU): hóa đơn điện tử đầu vào giả lập đọc được bằng bộ đọc XML của phần mềm. Mọi số liệu là giả lập.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { parseEInvoiceXml } from '../../app/server/src/einvoice/tt78-parser.js';
import { lateUnits, companyUnits, loadCompanyStep, memoryProgressStore, moneyProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { addDays, einvoiceXml, financeUnits, monthBack, scaleQuantity, warrantyProjects } from '../../app/server/src/seed/fake-company-finance.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const full: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

describe('GL-8e: các phần nạp và phép tính thuần', () => {
  it('phần toàn công ty trước, rồi mỗi dự án có phần tiền, rồi dự án đang bảo hành; nối sau cùng', () => {
    const money = moneyProjects(full).map((p: Json) => p.ma);
    const units = financeUnits(full, money);
    expect(units[0]).toBe('tai-chinh:cong-ty');
    expect(units.slice(1, 1 + money.length)).toEqual(money.map((c: string) => `tai-chinh:${c}`));
    expect(units.slice(1 + money.length)).toEqual(['tai-chinh:GLC-NA-05', 'tai-chinh:GLC-NB-01']);
    expect(warrantyProjects(full).every((p: Json) => p.giaiDoan === 'HOAN_THANH_BAO_HANH')).toBe(true);
    const all = companyUnits(full);
    // Nằm liền một khối trong nhóm GL-8 (nối sau tài khoản kiêm nhiệm); các đợt GL-8 khác có thể đứng trước hoặc sau.
    const late = lateUnits(all);
    expect(late.slice(late.indexOf(units[0]!), late.indexOf(units[0]!) + units.length)).toEqual(units);
  });

  it('số lượng × phần trăm làm tròn xuống 3 chữ số lẻ; tháng lùi; cộng ngày', () => {
    expect(scaleQuantity('100.0000', 97)).toBe('97.000');
    expect(scaleQuantity('12.345', 97)).toBe('11.974');
    expect(scaleQuantity('7', 35)).toBe('2.450');
    expect(monthBack('2026-12-14', 6)).toBe('2026-06');
    expect(monthBack('2026-03-31', 5)).toBe('2025-10');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('PL-66: hóa đơn điện tử giả lập đọc được, đúng số, ký hiệu, tiền như hóa đơn trong phần mềm', () => {
    const xml = einvoiceXml({
      kyHieu: '1C26TAM', so: '0000500', ngay: '2026-12-14', tenBan: 'Công ty Thép giả lập Eta 1', mstBan: '0000000101', thueSuatPhanVan: 800,
      truocThue: '154840000', tienThue: '12387200', tong: '167227200', maCqt: 'M1-26-GL-NA-01-0001',
      dong: [
        { ten: 'Thép cuộn CB240 D6', donVi: 'tấn', soLuong: '6.0000', donGia: '15484000', thanhTien: '92904000' },
        { ten: 'Thép cuộn CB240 D8', donVi: 'tấn', soLuong: '4.0000', donGia: '15484000', thanhTien: '61936000' },
      ],
    });
    const parsed = parseEInvoiceXml(xml);
    expect(parsed.loi).toEqual([]);
    expect(parsed.hopLe).toBe(true);
    expect(parsed.hoaDon).toMatchObject({ kyHieu: '1C26TAM', so: '0000500', ngay: '2026-12-14', tienHang: '154840000', tienThue: '12387200', tongTien: '167227200' });
    expect(parsed.hoaDon?.dong).toHaveLength(2);
  });
});

describe.skipIf(!hasDatabase)('GL-8e: nạp qua API (PostgreSQL)', () => {
  // Ba dự án cho nhanh: NA-01 (có liên danh), NA-02 (bảo hiểm sắp hết hạn, máy khoan hỏng), NA-05 (đang bảo hành).
  const CODES = ['GLC-NA-01', 'GLC-NA-02', 'GLC-NA-05'];
  const data: Json = { ...full, duAn: full.duAn.filter((p: Json) => CODES.includes(p.ma)) };
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl8e')}`;
  const store = memoryProgressStore();
  const projectOf = (code: string) => t.prisma.project.findUniqueOrThrow({ where: { code: `${code}${suffix}` } });

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-gl8e');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 1_500_000 }, store);
    expect(r.dangDo).toEqual([]);
    expect(r.xong).toBe(true);
  }, 1_500_000);

  afterAll(async () => {
    await t?.close();
  });

  it('dự án có phần tiền: bảo hiểm, thiết bị có kiểm định, đề nghị xuất hóa đơn, hóa đơn điện tử khớp hóa đơn nhà cung cấp, kiểm kê hiện trường, công cụ', async () => {
    for (const code of ['GLC-NA-01', 'GLC-NA-02']) {
      const project = await projectOf(code);
      const where = { projectId: project.id };
      const policies = await t.prisma.insurancePolicy.findMany({ where });
      expect(policies.map((x) => x.kindCode).sort()).toEqual(['BEN_THU_BA', 'CONG_TRINH', 'NGUOI_LAO_DONG']);
      expect(await t.prisma.equipment.count({ where })).toBe(3);
      expect(await t.prisma.invoiceRequest.count({ where })).toBe(1);
      const approved = await t.prisma.supplierInvoice.findMany({ where: { ...where, status: 'DA_DUYET' } });
      const inbound = await t.prisma.inboundEInvoice.findMany({ where });
      expect(inbound).toHaveLength(approved.length);
      for (const inv of approved) expect(inbound.some((e) => e.number === inv.number && e.totalAmount === inv.totalAmount)).toBe(true);
      expect(await t.prisma.siteMaterialCount.count({ where })).toBeGreaterThan(0);
      expect(await t.prisma.toolIssueSlip.count({ where })).toBe(1);
      expect(await t.prisma.toolCalibration.count({ where: { projectId: project.id } })).toBe(1);
    }
    // NA-02 (thứ 2): bảo hiểm người lao động sắp hết hạn; biên bản hỏng máy khoan đã xác nhận đưa đi sửa.
    const na02 = await projectOf('GLC-NA-02');
    const labor = await t.prisma.insurancePolicy.findFirstOrThrow({ where: { projectId: na02.id, kindCode: 'NGUOI_LAO_DONG' } });
    expect((labor.endDate.getTime() - Date.now()) / 86_400_000).toBeLessThan(20);
    expect(await t.prisma.toolIncidentReport.count({ where: { projectId: na02.id } })).toBe(1);
    // NA-01 (thứ 1): bàn giao dở dang hai bên đã xác nhận; phân bổ liên danh đã duyệt; gia hạn bảo lãnh thực hiện.
    const na01 = await projectOf('GLC-NA-01');
    const handover = await t.prisma.wipHandover.findFirstOrThrow({ where: { projectId: na01.id } });
    expect(handover.fromConfirmedById).not.toBeNull();
    expect(handover.toConfirmedById).not.toBeNull();
    expect(await t.prisma.jvDistribution.count({ where: { projectId: na01.id, status: 'DA_DUYET' } })).toBe(1);
    expect(await t.prisma.guaranteeAmendment.count({ where: { projectId: na01.id } })).toBe(1);
  });

  it('dự án đang bảo hành: cầu bảo hành 24 tháng, có yêu cầu đã sửa và yêu cầu đang mở quá hạn', async () => {
    const na05 = await projectOf('GLC-NA-05');
    const w = await t.prisma.warranty.findFirstOrThrow({ where: { projectId: na05.id }, include: { claims: true } });
    expect(w.status).toBe('DANG_BAO_HANH');
    expect(w.claims.map((c) => c.status).sort()).toEqual(['DA_SUA', 'MO']);
    expect(w.claims.find((c) => c.status === 'MO')!.dueDate.getTime()).toBeLessThan(Date.now());
  });

  it('toàn công ty: chứng chỉ, báo cáo tài chính, giá dự thầu đã duyệt, làm rõ; tệp số dư phải trả lệch đúng một dòng; không khóa kỳ quản trị', async () => {
    expect(await t.prisma.companyCertificate.count({ where: { number: { endsWith: suffix } } })).toBe(4);
    const ch05 = await t.prisma.bidOpportunity.findUniqueOrThrow({ where: { code: `GLC-CH-05${suffix}` } });
    const estimates = await t.prisma.bidEstimate.findMany({ where: { opportunityId: ch05.id }, include: { lines: true, prices: true } });
    expect(estimates.map((e) => e.status)).toEqual(['DA_DUYET']);
    expect(estimates[0]!.lines).toHaveLength(5);
    expect(estimates[0]!.prices.length).toBeGreaterThan(0);
    expect(await t.prisma.bidClarification.count({ where: { opportunityId: ch05.id } })).toBe(2);

    const chief = full.nguoiDung.find((u: Json) => u.vaiTro === 'KE_TOAN_TRUONG');
    const token = await client.login(`${chief.tenDangNhap}${suffix}`, password);
    const imports = (await client.call('GET', '/ke-toan/so-du', {}, token)) as Json[];
    const mine = imports.find((i) => i.tenTep.endsWith('gia-lap.xlsx') && i.soDong > 0)!;
    const check = await client.call('GET', `/ke-toan/so-du/${mine.id}/doi-chieu`, {}, token);
    const rowsOfMine = (check.chenh as Json[]).filter((r) => String(r.maCongTrinh ?? '').endsWith(suffix));
    expect(rowsOfMine).toHaveLength(1);
    expect(BigInt(rowsOfMine[0].soDuPhanMem) - BigInt(rowsOfMine[0].soDuKeToan)).toBe(1_500_000n);
    // Không bật khoaKyQuanTri: kỳ quản trị toàn công ty không bị bài kiểm thử khóa.
    const month = new Date(`${monthBack(new Date().toISOString().slice(0, 10), 6)}-01T00:00:00.000Z`);
    expect(await t.prisma.managementPeriod.count({ where: { month, status: 'KHOA', lockedById: { not: null } } })).toBe(0);
  });

  it('chạy lại không nhân đôi', async () => {
    const project = await projectOf('GLC-NA-01');
    const count = () => Promise.all([t.prisma.insurancePolicy.count({ where: { projectId: project.id } }), t.prisma.companyCertificate.count({ where: { number: { endsWith: suffix } } })]);
    const before = await count();
    store.value!.daNap = store.value!.daNap.filter((u) => !u.startsWith('tai-chinh:'));
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 600_000 }, store);
    expect(again.xong).toBe(true);
    expect(await count()).toEqual(before);
  }, 600_000);
});

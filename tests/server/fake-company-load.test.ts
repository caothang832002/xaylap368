// GL-3 (docs/59 mục 1–3, 5): nạp bộ "công ty giả lập" QUA API, TỪNG PHẦN có giới hạn thời gian.
// - nạp hết qua nhiều lần chạy có giới hạn thời gian thì ra đủ 20 dự án (khung: hợp đồng, BOQ, liên danh, giao thầu, tạm ứng, bảo lãnh);
// - chạy lại không nhân đôi; đã nạp đủ thì lần sau bỏ qua ngay;
// - lần chạy nào cũng tiến ít nhất một phần, hết giờ thì không bắt đầu phần mới;
// - phần dự án bị ngắt giữa chừng không nạp lại (ghi "dở dang").
// Bài này kiểm cơ chế nạp và khung; phần vận hành GL-4, GL-4b, GL-4c (chấm công, ca máy, nhiên liệu, bảo dưỡng, sửa chữa), GL-4d (kho); tiền là việc GL-5.
import { PROCUREMENT_REQUISITION_NOTES } from '../../app/server/src/seed/fake-company-procurement.js';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { lateUnits, employeeUnitCode, closedMoneyProjects, closedMoneyReference, closedSubcontractProjects, supplierProjects, companyBudgetMs, companyUnits, moneyProjects, mspProjects, mspScheduleName, operatingProjects, loadCompanyStep, memoryProgressStore, TIMESHEET_DAYS, tradeName, type CompanyStepResult } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
import { loadTemplates } from '../../app/server/src/config-templates/template-schema.js';
import { createTestApp, hasDatabase, uniq, type TestApp } from './helpers/app.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const data: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

describe('GL-3: các phần nạp của bộ công ty giả lập', () => {
  it('GL-3, GL-4: năm phần danh mục chung, 20 phần dự án, rồi phần vận hành (kho tổng và 12 dự án có kho công trình), theo thứ tự tệp', () => {
    const units = companyUnits(data);
    expect(units.slice(0, 5)).toEqual(['khung:doi-tac', 'khung:nguoi-dung', 'khung:vat-tu', 'khung:nhan-cong', 'khung:may']);
    expect(units.slice(5, 25)).toEqual(data.duAn.map((p: Json) => `du-an:${p.ma}`));
    expect(units[25]).toBe('van-hanh:kho-tong');
    expect(operatingProjects(data)).toHaveLength(12);
    expect(operatingProjects(data).every((p: Json) => ['DANG_THI_CONG', 'TAM_DUNG'].includes(p.giaiDoan))).toBe(true);
    expect(units.slice(26, 38)).toEqual(operatingProjects(data).map((p: Json) => `van-hanh:${p.ma}`));
    // GL-4b: tiến độ – dự toán của 11 dự án đang thi công, nối sau (không đổi thứ tự các phần cũ).
    expect(units.slice(38, 49)).toEqual(data.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG').map((p: Json) => `tien-do:${p.ma}`));
    // GL-4c: phần máy toàn công ty, rồi chấm công – ca máy của 12 dự án có phần vận hành, nối sau.
    expect(units[49]).toBe('cham-cong:may');
    expect(units.slice(50, 62)).toEqual(operatingProjects(data).map((p: Json) => `cham-cong:${p.ma}`));
    // GL-4d: kho của 12 dự án có kho công trình, nối sau.
    expect(units.slice(62, 74)).toEqual(operatingProjects(data).map((p: Json) => `kho:${p.ma}`));
    // GL-4e: bổ sung tài khoản, nhật ký, thẻ chấm công cho máy đã nạp từ trước, nối sau.
    expect(units[74]).toBe('bo-sung:tai-khoan');
    expect(units.slice(75, 87)).toEqual(operatingProjects(data).map((p: Json) => `bo-sung:${p.ma}`));
    // GL-4f: bản tiến độ nhập từ tệp XML Microsoft Project của dự án có nhapTienDoTuMsp, nối sau.
    expect(units.slice(87, 89)).toEqual(mspProjects(data).map((p: Json) => `tien-do-msp:${p.ma}`));
    // GL-5: phần tiền của 11 dự án đang thi công, nối sau.
    expect(units.slice(89, 100)).toEqual(moneyProjects(data).map((p: Json) => `tien:${p.ma}`));
    // GL-5b: phần tiền của 5 dự án không có nhật ký (hoàn thành bảo hành, quyết toán, tạm dừng), nối sau.
    expect(units.slice(100, 105)).toEqual(closedMoneyProjects(data).map((p: Json) => `tien:${p.ma}`));
    // GL-5c: hóa đơn, chi trả nhà cung cấp của dự án có đơn mua nhập kho (có kho công trình và nhật ký), nối sau.
    const ncc = supplierProjects(data).map((p: Json) => `tien-ncc:${p.ma}`);
    expect(units.slice(105, 105 + ncc.length)).toEqual(ncc);
    // GL-5c2: kỳ thanh toán giao thầu của dự án có phần tiền nhận thầu và có hợp đồng giao thầu, nối sau.
    const subs = moneyProjects(data).filter((p: Json) => (p.hopDongGiaoThau ?? []).length > 0).map((p: Json) => `tien-thau-phu:${p.ma}`);
    expect(units.slice(105 + ncc.length, 105 + ncc.length + subs.length)).toEqual(subs);
    // GL-5c3: chi phí chung công trường của mọi dự án đang thi công, nối sau.
    const other = data.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG').map((p: Json) => `chi-phi:${p.ma}`);
    expect(units.slice(105 + ncc.length + subs.length, 105 + ncc.length + subs.length + other.length)).toEqual(other);
    // GL-5d: phát sinh, gia hạn của dự án có phần tiền, nối sau.
    const changes = moneyProjects(data).map((p: Json) => `thay-doi:${p.ma}`);
    const base = 105 + ncc.length + subs.length + other.length;
    expect(units.slice(base, base + changes.length)).toEqual(changes);
    // GL-5d2: đề trình, tồn tại hiện trường của dự án có phần tiền, nối sau.
    const field = moneyProjects(data).map((p: Json) => `hien-truong:${p.ma}`);
    expect(units.slice(base + changes.length, base + changes.length + field.length)).toEqual(field);
    // GL-5d3: hồ sơ vật liệu theo lô của dự án có phần tiền, nối sau.
    const lots = moneyProjects(data).map((p: Json) => `vat-lieu:${p.ma}`);
    expect(units.slice(base + changes.length + field.length, base + changes.length + field.length + lots.length)).toEqual(lots);
    // GD-10b: chi trả thầu phụ của dự án đã đóng có hợp đồng giao thầu, nối sau cùng.
    const closedSubs = closedSubcontractProjects(data).map((p: Json) => `chi-thau-phu:${p.ma}`);
    const after = base + changes.length + field.length + lots.length;
    expect(units.slice(after, after + closedSubs.length)).toEqual(closedSubs);
    // GY-0002b: cây đơn vị và nhân viên giả lập thuộc đơn vị, nối sau cùng.
    // KT-VT-6: tài khoản kiêm nhiệm (vai trò khác nhau ở các dự án) nối sau cùng.
    // GL-8a: chuỗi mua hàng có báo giá của dự án có kho công trình và nhật ký, nối sau cùng.
    // GL-8 trở đi (mua hàng, ảnh, công trường, văn phòng, tài chính…): nối sau cùng, mỗi phần là phần toàn công ty hoặc phần của một dự án.
    expect(units.slice(after + closedSubs.length, after + closedSubs.length + 2)).toEqual(['to-chuc:don-vi', 'kiem-nhiem:tai-khoan']);
    const late = lateUnits(units);
    expect(units).toHaveLength(after + closedSubs.length + 2 + late.length);
    const codes = new Set(data.duAn.map((p: Json) => p.ma));
    const external = data.nguoiDung.filter((u: Json) => u.taiKhoanNgoai).map((u: Json) => `tai-khoan-ngoai:${u.tenDangNhap}`); // GY-0005
    expect(late.slice(-external.length)).toEqual(external);
    expect(late.slice(0, -external.length).every((u) => u.endsWith(':cong-ty') || codes.has(u.slice(u.indexOf(':') + 1)))).toBe(true);
    expect(late.filter((u) => u.startsWith('mua-hang:'))).toEqual(supplierProjects(data).map((p: Json) => `mua-hang:${p.ma}`));
    expect(tradeName('BE_TONG')).toBe('Thợ bê tông');
  });

  it('GL-3: giới hạn thời gian mặc định 180 giây, đặt bằng biến SEED_CONG_TY_GIAY; giá trị sai thì báo lỗi rõ', () => {
    expect(companyBudgetMs(undefined)).toBe(180_000);
    expect(companyBudgetMs('')).toBe(180_000);
    expect(companyBudgetMs('45')).toBe(45_000);
    expect(() => companyBudgetMs('ba phút')).toThrow(/SEED_CONG_TY_GIAY/);
    expect(() => companyBudgetMs('-1')).toThrow(/SEED_CONG_TY_GIAY/);
  });
});

describe('GY-0002b (docs/66 mục 1; docs/67 mục 3.2): bảng ánh xạ nhân viên giả lập → đơn vị là cấu hình trong tệp dữ liệu', () => {
  it('GY-0002b: mọi nhân viên giả lập có đơn vị, và đơn vị đó có trong phần toChuc của mẫu cấu hình', () => {
    const template = loadTemplates().find((x) => x.ma === data.donVi.mauToChuc)!;
    const codes = new Set(template.toChuc!.map((u) => u.ma));
    for (const e of data.nhanVien) expect(codes.has(employeeUnitCode(data, e))).toBe(true);
    // Có người ở cả phòng ban, khu vực và đội (thẻ người không còn trống tên đơn vị).
    const used = new Set(data.nhanVien.map((e: Json) => employeeUnitCode(data, e)));
    for (const code of ['PTH', 'PTC', 'BDH-NAM', 'BDH-BAC', 'DOI01', 'DOI10']) expect(used.has(code)).toBe(true);
    expect(() => employeeUnitCode({ donVi: { theoPhongBan: {} } }, { ma: 'X', phongBan: 'LA' })).toThrow(/chưa ánh xạ/);
  });
});

describe.skipIf(!hasDatabase)('GL-3: nạp từng phần qua API (PostgreSQL)', () => {
  let t: TestApp;
  let client: ApiClient;
  let adminToken: string;
  const password = 'mat-khau-kiem-thu';
  const suffix = `.${uniq('gl3')}`;
  const store = memoryProgressStore();
  const runs: CompanyStepResult[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    client = httpApiClient(`http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}/api`);
    const adminName = uniq('nap-cong-ty');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    adminToken = await client.login(adminName, password);
    // Nhiều lần chạy, mỗi lần giới hạn 20 giây (lệnh nạp thật mặc định 180 giây).
    for (let i = 0; i < 80; i++) {
      const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 20_000 }, store);
      runs.push(r);
      if (r.xong) break;
    }
  }, 1_800_000);

  afterAll(async () => {
    await t?.close();
  });

  it('GL-3: nạp hết qua nhiều lần chạy có giới hạn thời gian thì ra đủ 20 dự án, mỗi lần tiến ít nhất một phần', async () => {
    expect(runs.length).toBeGreaterThan(1);
    expect(runs.at(-1)!.xong).toBe(true);
    expect(runs.every((r) => r.daNapLanNay.length >= 1)).toBe(true);
    expect(store.value!.daNap).toEqual(companyUnits(data));
    expect(store.value!.dangDo).toEqual([]);
    const projects = await t.prisma.project.findMany({ where: { code: { in: data.duAn.map((p: Json) => `${p.ma}${suffix}`) } } });
    expect(projects).toHaveLength(20);
  });

  it('GL-3: khung đủ — danh mục chung, tài khoản theo vai trò; dự án thi công có hợp đồng hiệu lực, BOQ đúng tổng, liên danh, giao thầu, tạm ứng, bảo lãnh', async () => {
    const db = t.prisma;
    const sfxCodes = (list: Json[], key = 'ma') => list.map((x: Json) => `${x[key]}${suffix}`);
    expect(await db.material.count({ where: { code: { in: sfxCodes(data.vatTu) } } })).toBe(data.vatTu.length);
    expect(await db.crew.count({ where: { code: { in: sfxCodes(data.toDoi) } } })).toBe(data.toDoi.length);
    expect(await db.worker.count({ where: { code: { in: sfxCodes(data.congNhan) } } })).toBe(data.congNhan.length);
    expect(await db.machine.count({ where: { code: { in: sfxCodes(data.may) } } })).toBe(data.may.length);
    expect(await db.partner.count({ where: { code: { in: sfxCodes(data.doiTac) } } })).toBe(data.doiTac.length);
    const users = await db.user.findMany({ where: { username: { in: sfxCodes(data.nguoiDung, 'tenDangNhap') } }, include: { roles: true } });
    expect(users).toHaveLength(data.nguoiDung.length);
    expect(users.filter((u) => u.external)).toHaveLength(data.nguoiDung.filter((u: Json) => u.taiKhoanNgoai).length);
    // KT-VT-6: tài khoản kiêm nhiệm có đúng từng vai trò ở đúng dự án, không có vai trò toàn công ty.
    const codeOf = new Map((await db.project.findMany({ where: { code: { in: sfxCodes(data.duAn) } }, select: { id: true, code: true } })).map((p) => [p.id, p.code]));
    for (const k of data.kiemNhiem as Json[]) {
      const u = await db.user.findUnique({ where: { username: `${k.tenDangNhap}${suffix}` }, include: { roles: true } });
      expect(u, k.tenDangNhap).not.toBeNull();
      const got = u!.roles.map((r) => `${r.role}@${r.projectId ? codeOf.get(r.projectId) : 'cong-ty'}`).sort();
      const want = (k.vaiTro as Json[]).flatMap((r: Json) => (r.duAn as string[]).map((c) => `${r.vaiTro}@${c}${suffix}`)).sort();
      expect(got).toEqual(want);
    }

    // Tài khoản chỉ một dự án chỉ thấy đúng dự án đó; tài khoản phụ trách hai dự án thấy cả hai (lớp lọc phạm vi IAM-01). GL-5b: chỉ
    // huy trưởng lập hồ sơ tiền của dự án đã đóng cùng cụm thì thấy thêm dự án đó (được gán vai trò ở đó).
    for (const name of ['cht.na01.gialap', 'cht.na02.gialap']) {
      const u = data.nguoiDung.find((x: Json) => x.tenDangNhap === name);
      const token = await client.login(`${name}${suffix}`, password);
      const seen = ((await client.call('GET', '/du-an', {}, token)) as { code: string }[]).map((x) => x.code).sort();
      const closed = closedMoneyProjects(data).map((p: Json) => p.ma).filter((code: string) => u.duAn.includes(closedMoneyReference(data, code)));
      expect(seen).toEqual([...u.duAn, ...closed].map((c: string) => `${c}${suffix}`).sort());
    }

    for (const p of data.duAn) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      expect(project.fundingDetailCode).toBe(p.nguonVonChiTiet);
      expect(project.fundingSource).toBe(p.nguonVon);
      expect(await db.wbsNode.count({ where: { projectId: project.id } })).toBe(p.hangMuc.length);
      expect(await db.guarantee.count({ where: { projectId: project.id } })).toBe(p.baoLanh.length);
      const contracts = await db.contract.findMany({ where: { projectId: project.id }, include: { versions: true } });
      const h = p.hopDongNhanThau;
      if (!h) {
        // Dự án đang dự thầu: chỉ có gói thầu (có ngày đóng thầu) và bảo lãnh dự thầu, chưa có hợp đồng.
        expect(contracts).toHaveLength(0);
        expect((await db.bidPackage.findFirstOrThrow({ where: { projectId: project.id } })).bidClosingDate).not.toBeNull();
        continue;
      }
      expect(contracts).toHaveLength(1 + p.hopDongGiaoThau.length);
      expect(contracts.every((c) => c.versions.some((v) => v.status === 'HIEU_LUC'))).toBe(true);
      const main = contracts.find((c) => c.direction === 'NHAN_THAU')!;
      const lines = await db.boqLine.findMany({ where: { contractId: main.id } });
      expect(lines).toHaveLength(h.boq.length);
      expect(lines.reduce((sum, l) => sum + l.amount, 0n)).toBe(BigInt(h.giaTri)); // máy chủ tự tính thành tiền, khớp từng đồng với tệp
      expect(await db.jvMember.count({ where: { contractId: main.id } })).toBe((h.lienDanh ?? []).length);
      for (const s of p.hopDongGiaoThau) {
        const sub = contracts.find((c) => c.number === s.so)!;
        const subLines = await db.boqLine.findMany({ where: { contractId: sub.id } });
        expect(subLines.reduce((sum, l) => sum + l.amount, 0n)).toBe(BigInt(s.giaTri));
        expect(subLines.every((l) => l.parentLineKey)).toBe(true);
      }
      const advances = await db.advance.findMany({ where: { contractId: main.id }, include: { disbursements: true } });
      expect(advances).toHaveLength(p.tamUng ? 1 : 0);
      if (p.tamUng) expect(advances[0].disbursements.every((d) => d.status === 'DA_DUYET')).toBe(true);
    }
  });

  it('GL-4: phần vận hành — kho, điều động (trùng lịch ở trạng thái kế hoạch), thuê máy (nằm không, sắp trả), kiểm định sắp hết hạn', async () => {
    const db = t.prisma;
    const day = (offset: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) + offset * 86_400_000);
    expect(await db.warehouse.count({ where: { code: { in: data.kho.map((k: Json) => `${k.ma}${suffix}`) } } })).toBe(data.kho.length);
    for (const p of operatingProjects(data)) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const assignments = await db.resourceAssignment.findMany({ where: { projectId: project.id } });
      const planned = data.dieuDong.filter((d: Json) => d.duAn === p.ma);
      expect(assignments).toHaveLength(planned.length);
      expect(assignments.filter((a) => a.status === 'KE_HOACH')).toHaveLength(planned.filter((d: Json) => d.trungLich).length);
    }
    // Hai điều động cố ý trùng lịch: lưu kế hoạch (không xác nhận được khi còn trùng).
    expect(data.dieuDong.filter((d: Json) => d.trungLich)).toHaveLength(2);

    const rentals = await db.machineRental.findMany({ where: { machine: { code: { endsWith: suffix } } }, include: { machine: true } });
    expect(rentals).toHaveLength(data.may.filter((m: Json) => m.thue).length);
    const soon = rentals.filter((r) => r.expectedReturnDate <= day(7));
    expect(soon.map((r) => r.machine.code).sort()).toEqual(data.may.filter((m: Json) => m.thue?.sapDenHanTra).map((m: Json) => `${m.ma}${suffix}`).sort());
    const idleProject = await db.project.findUniqueOrThrow({ where: { code: `${data.duAn.find((p: Json) => p.tinhHuong.includes('MAY_THUE_NAM_KHONG')).ma}${suffix}` } });
    const idle = data.may.filter((m: Json) => m.thue?.dangNamKhong).map((m: Json) => `${m.ma}${suffix}`);
    expect(rentals.filter((r) => idle.includes(r.machine.code)).every((r) => r.projectId === idleProject.id)).toBe(true);

    const inspections = await db.equipmentInspection.findMany({ where: { machine: { code: { endsWith: suffix } } } });
    expect(inspections.length).toBeGreaterThan(20);
    expect(inspections.filter((x) => x.expiryDate <= day(30)).length).toBeGreaterThanOrEqual(2); // máy sắp hết hạn kiểm định
    expect(inspections.every((x) => x.inspectedDate <= day(0) && x.result === 'DAT')).toBe(true);
  });

  it('GL-4: nhật ký theo ca — kỹ thuật hiện trường lập, chỉ huy trưởng xác nhận, ngày cuối còn chờ; khối lượng theo nhật ký đạt đúng tỷ lệ thực tế của kịch bản', async () => {
    const db = t.prisma;
    for (const p of operatingProjects(data)) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const diaries = await db.siteDiary.findMany({ where: { projectId: project.id }, include: { workLines: true } });
      const days = p.kichBan.soNgayNhatKy;
      const hasEngineer = data.nguoiDung.some((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma));
      if (!days || !hasEngineer) {
        expect(diaries).toHaveLength(0);
        continue;
      }
      expect(diaries).toHaveLength(days + (p.caLamViec.length - 1) * Math.min(days, 30));
      expect(new Set(diaries.map((d) => d.shiftCode))).toEqual(new Set(p.caLamViec));
      const lastDay = diaries.reduce((m, d) => (d.date > m ? d.date : m), diaries[0].date);
      const pendingDays = p.tinhHuong.includes('NHAT_KY_CHO_XAC_NHAN') ? 3 : 1;
      const pending = diaries.filter((d) => d.status === 'CHO_XAC_NHAN');
      expect(pending.length).toBeGreaterThan(0);
      expect(pending.every((d) => d.date.getTime() > lastDay.getTime() - pendingDays * 86_400_000)).toBe(true);
      expect(diaries.filter((d) => d.status === 'DA_XAC_NHAN')).toHaveLength(diaries.length - pending.length);
      expect(lastDay.getTime()).toBeLessThan(Date.now());

      // Giá trị khối lượng theo nhật ký (theo đơn giá hợp đồng) ≈ tỷ lệ thực tế × giá trị phần việc của 368.
      const main = await db.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      const lines = await db.boqLine.findMany({ where: { contractId: main.id }, include: { part: true } });
      const selfParts = new Set((p.hopDongNhanThau.lienDanh ?? []).filter((m: Json) => m.doiTac === 'xl368').map((m: Json) => m.phamVi));
      const mine = lines.filter((l) => selfParts.size === 0 || selfParts.has(l.part.code));
      const price = new Map(mine.map((l) => [l.lineKey, Number(l.unitPrice)]));
      const done = diaries.flatMap((d) => d.workLines).reduce((sum, w) => sum + (w.boqLineKey && w.quantity ? Number(w.quantity) * (price.get(w.boqLineKey) ?? 0) : 0), 0);
      const total = mine.reduce((sum, l) => sum + Number(l.amount), 0);
      expect(Math.abs(done / total - p.kichBan.tienDoThucTePhanTram / 100)).toBeLessThan(0.002);
    }
  });

  it('GL-4b: tiến độ có baseline đã duyệt — % kế hoạch, % thực tế (từ nhật ký đã xác nhận) khớp kịch bản; mốc nguy cơ trễ; dự toán nội bộ đã duyệt, một khoản mục vượt', async () => {
    const db = t.prisma;
    for (const p of data.duAn.filter((x: Json) => x.giaiDoan === 'DANG_THI_CONG')) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      // GL-4f: dự án nhập thêm bản tiến độ từ tệp XML (nháp) — bản đang dùng vẫn là bản của GL-4b.
      const schedule = await db.schedule.findFirstOrThrow({ where: { projectId: project.id, status: 'DANG_DUNG' } });
      expect(schedule.name).not.toBe(mspScheduleName(p.ma));
      const baselines = await db.scheduleBaseline.findMany({ where: { scheduleId: schedule.id } });
      expect(baselines).toHaveLength(1);
      const director = data.nguoiDung.find((u: Json) => u.vaiTro === 'GIAM_DOC_DU_AN' && u.duAn.includes(p.ma));
      const token = await client.login(`${director.tenDangNhap}${suffix}`, password);
      const view = await client.call('GET', `/tien-do/${schedule.id}/tinh-hinh`, {}, token);
      const hasDiary = data.nguoiDung.some((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma));
      expect(Math.abs(view.tongHop.tyLeKeHoachPhanVan - p.kichBan.tienDoKeHoachPhanTram * 100)).toBeLessThanOrEqual(300);
      if (hasDiary) expect(Math.abs(view.tongHop.tyLeThucTePhanVan - p.kichBan.tienDoThucTePhanTram * 100)).toBeLessThanOrEqual(500);
      else expect(view.tongHop.tyLeThucTePhanVan).toBe(0); // chưa có nhật ký (việc GL-4e)
      expect(view.tongHop.soMocNguyCoTre > 0).toBe(p.tinhHuong.includes('NGUY_CO_TRE_MOC'));

      const budget = await db.costBudget.findFirstOrThrow({ where: { projectId: project.id }, include: { lines: true } });
      expect(budget.status).toBe('DA_DUYET');
      // Chỉ bút toán ghi tay (chấm công, ca máy của GL-4c tự ghi sổ khi duyệt thẻ); bỏ chi phí chung công trường của GL-5c3.
      const entries = await db.costEntry.findMany({ where: { projectId: project.id, source: 'NHAP_TAY', NOT: { reference: { startsWith: 'GLC-CPK-' } } } });
      if (p.kichBan.vuotChiPhiKhoanMuc) {
        expect(entries).toHaveLength(1);
        const line = budget.lines.find((l) => l.costCodeId === entries[0].costCodeId && l.wbsNodeId === entries[0].wbsNodeId)!;
        expect(entries[0].amount > line.amount).toBe(true);
      } else expect(entries).toHaveLength(0);
    }
  });

  it('GL-4c: chấm công và ca máy theo ca các ngày có nhật ký — một người một ca một ngày, thẻ đã duyệt vào sổ chi phí, dự án THE_CHAM_CONG_CHO_DUYET còn thẻ chờ duyệt, máy thuê nằm không không có giờ chạy', async () => {
    const db = t.prisma;
    let withSheets = 0;
    for (const p of operatingProjects(data)) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const sheets = await db.timesheet.findMany({ where: { projectId: project.id }, include: { workers: true, machineLines: true } });
      const hasEngineer = data.nguoiDung.some((u: Json) => u.vaiTro === 'KY_THUAT_HIEN_TRUONG' && u.duAn.includes(p.ma));
      if (!hasEngineer || !p.kichBan.soNgayNhatKy) {
        expect(sheets).toHaveLength(0); // chưa có nhật ký thì chưa có thẻ (GL-4e)
        continue;
      }
      withSheets++;
      const day = (d: Date) => d.toISOString().slice(0, 10);
      // Chỉ các ngày có nhật ký, đúng TIMESHEET_DAYS ngày gần nhất; ca theo danh mục ca của dự án.
      const diaryDays = new Set((await db.siteDiary.findMany({ where: { projectId: project.id }, select: { date: true } })).map((d) => day(d.date)));
      const sheetDays = [...new Set(sheets.map((s) => day(s.date)))].sort();
      expect(sheetDays).toHaveLength(Math.min(TIMESHEET_DAYS, diaryDays.size));
      expect(sheetDays.every((d) => diaryDays.has(d))).toBe(true);
      expect(sheetDays.at(-1)).toBe([...diaryDays].sort().at(-1));
      expect(sheets.every((s) => p.caLamViec.includes(s.shiftCode))).toBe(true);
      if (p.caLamViec.length > 1) expect(new Set(sheets.map((s) => s.shiftCode)).size).toBe(p.caLamViec.length);
      // Một công nhân chỉ một ca trong một ngày; mỗi người 8 giờ thường.
      const seen = new Set<string>();
      for (const s of sheets)
        for (const w of s.workers) {
          const key = `${day(s.date)}|${w.workerId}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
          expect(w.regularMinutes).toBe(480);
        }
      // Duyệt: dự án có tình huống thẻ chờ duyệt thì 2 ngày cuối còn chờ; còn lại đã duyệt hết.
      const pending = sheets.filter((s) => s.status === 'CHO_DUYET');
      expect(pending.length + sheets.filter((s) => s.status === 'DA_DUYET').length).toBe(sheets.length);
      if (p.tinhHuong.includes('THE_CHAM_CONG_CHO_DUYET')) {
        expect(pending.length).toBeGreaterThan(0);
        expect(new Set(pending.map((s) => day(s.date)))).toEqual(new Set(sheetDays.slice(-2)));
      } else expect(pending).toHaveLength(0);
      expect(sheets.every((s) => s.status !== 'DA_DUYET' || s.approvedById !== s.authorId)).toBe(true); // người lập không tự duyệt
      // Sổ chi phí: nhân công (tổ theo công) và ca máy (máy của 368) tự ghi khi duyệt.
      const entries = await db.costEntry.groupBy({ by: ['source'], where: { projectId: project.id }, _count: { _all: true } });
      const byLabor = data.dieuDong.some((d: Json) => d.duAn === p.ma && d.loai === 'TO_DOI' && !d.trungLich && data.toDoi.find((c: Json) => c.ma === d.ma).cheDoChiPhi === 'THEO_CONG');
      // Tổ khoán, tổ thầu phụ không ghi chi phí theo công (tránh tính hai lần với hợp đồng khoán, giao thầu).
      expect((entries.find((e) => e.source === 'CHAM_CONG')?._count._all ?? 0) > 0).toBe(byLabor);
      expect(entries.find((e) => e.source === 'CA_MAY')?._count._all ?? 0).toBeGreaterThan(0);
      // Số đồng hồ cuối − đầu ca khớp đúng giờ chạy.
      const lines = sheets.flatMap((s) => s.machineLines);
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines.filter((x) => x.meterStart && x.meterEnd)) expect(Math.round((Number(l.meterEnd) - Number(l.meterStart)) * 60)).toBe(l.runMinutes);
      expect(lines.every((l) => l.idleMinutes === 0 || l.idleReason)).toBe(true);
    }
    expect(withSheets).toBe(11); // GL-4e: mọi dự án đang thi công đều có kỹ thuật hiện trường nên có nhật ký
    // Máy thuê đang nằm không: không có giờ chạy ở thẻ nào.
    const idle = data.may.filter((m: Json) => m.thue?.dangNamKhong).map((m: Json) => `${m.ma}${suffix}`);
    expect(idle.length).toBeGreaterThan(0);
    expect(await db.timesheetMachineLine.count({ where: { machine: { code: { in: idle } } } })).toBe(0);
  });

  it('GL-4c: nhiên liệu theo tuần ≈ định mức × giờ chạy; kế hoạch bảo dưỡng cho mọi máy của 368 (vài máy đến hạn có lệnh bảo dưỡng); máy DANG_SUA qua lệnh sửa chữa', async () => {
    const db = t.prisma;
    const machines = await db.machine.findMany({ where: { code: { endsWith: suffix } } });
    const byCode = new Map(machines.map((m) => [m.code, m]));
    // Nhiên liệu: mỗi máy có giờ chạy và có định mức tiêu hao đều có lần đổ; tổng lít ÷ tổng giờ chạy trong khoảng 95–105% định mức (máy đo theo giờ).
    const lines = await db.timesheetMachineLine.findMany({ where: { machine: { code: { endsWith: suffix } } } });
    const runBy = new Map<string, number>();
    for (const l of lines) runBy.set(l.machineId, (runBy.get(l.machineId) ?? 0) + l.runMinutes);
    let checked = 0;
    for (const [machineId, minutes] of runBy) {
      const m = machines.find((x) => x.id === machineId)!;
      const spec = data.may.find((x: Json) => `${x.ma}${suffix}` === m.code);
      const fuel = await db.fuelLog.findMany({ where: { machineId } });
      expect(fuel.length > 0).toBe(Boolean(Number(spec.dinhMucNhienLieu)));
      if (spec.donViDo !== 'GIO_MAY') continue;
      const ratio = fuel.reduce((sum, f) => sum + Number(f.quantity), 0) / (minutes / 60) / Number(spec.dinhMucNhienLieu);
      expect(ratio).toBeGreaterThan(0.94);
      expect(ratio).toBeLessThan(1.06);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);

    // Kế hoạch bảo dưỡng: mỗi máy của 368 một kế hoạch riêng (giờ máy hoặc ngày).
    const own = data.may.filter((m: Json) => m.soHuu === 'CUA_368');
    const plans = await db.maintenancePlan.findMany({ where: { machine: { code: { endsWith: suffix } } } });
    expect(plans).toHaveLength(own.length);
    expect(plans.filter((x) => x.intervalHours !== null)).toHaveLength(own.filter((m: Json) => m.donViDo === 'GIO_MAY').length);
    const maintenance = await db.workOrder.findMany({ where: { kind: 'BAO_DUONG', machine: { code: { endsWith: suffix } } } });
    expect(maintenance.length).toBeGreaterThan(0); // máy đã chạy quá chu kỳ: phần mềm tự tạo lệnh bảo dưỡng

    // Máy đang sửa: trạng thái DANG_SUA nhờ lệnh sửa chữa đang sửa, không đổi tay.
    const repairing = data.may.filter((m: Json) => m.trangThai === 'DANG_SUA');
    expect(repairing.length).toBeGreaterThan(0);
    for (const m of repairing) {
      const machine = byCode.get(`${m.ma}${suffix}`)!;
      expect(machine.status).toBe('DANG_SUA');
      const orders = await db.workOrder.findMany({ where: { machineId: machine.id, kind: 'SUA_CHUA' } });
      expect(orders).toHaveLength(1);
      expect(orders[0].status).toBe('DANG_SUA');
      expect(orders[0].severity).toBe('DUNG_MAY');
    }
    expect(machines.filter((m) => m.status === 'DANG_SUA')).toHaveLength(repairing.length);
  });

  it('GL-4d: kho — định mức theo dòng BOQ, đề xuất → đơn mua → nhập theo đơn mua, chuyển từ kho tổng, xuất cho hạng mục; vượt định mức mức cảnh báo và mức chặn chờ giải trình; đề xuất chờ duyệt; tồn không âm', async () => {
    const db = t.prisma;
    const mainStore = await db.warehouse.findUniqueOrThrow({ where: { code: `${data.kho.find((k: Json) => !k.duAn).ma}${suffix}` } });
    for (const p of operatingProjects(data)) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const store = await db.warehouse.findUniqueOrThrow({ where: { code: `${data.kho.find((k: Json) => k.duAn === p.ma).ma}${suffix}` } });
      const main = await db.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      expect(await db.materialNorm.count({ where: { contractId: main.id } })).toBeGreaterThan(0);
      const vouchers = await db.stockVoucher.findMany({ where: { OR: [{ warehouseId: store.id }, { toWarehouseId: store.id }] }, include: { lines: true } });
      // Chuyển từ kho tổng về (mọi dự án), tồn kho công trình dương, không âm.
      expect(vouchers.some((v) => v.kind === 'DIEU_CHUYEN' && v.warehouseId === mainStore.id && v.status === 'DA_GHI_SO')).toBe(true);
      const balances = await db.stockEntry.groupBy({ by: ['materialId'], where: { warehouseId: store.id }, _sum: { quantity: true } });
      expect(balances.length).toBeGreaterThan(0);
      expect(balances.every((b) => Number(b._sum.quantity) > 0)).toBe(true);
      const issues = vouchers.filter((v) => v.kind === 'PHIEU_XUAT');
      const posted = issues.filter((v) => v.status === 'DA_GHI_SO');
      const drafts = issues.filter((v) => v.status === 'NHAP');
      const confirmed = await db.siteDiary.count({ where: { projectId: project.id, status: 'DA_XAC_NHAN' } });
      // Chỉ xét đề xuất, đơn mua của phần GL-4d; chuỗi mua hàng có báo giá GL-8a (nối sau cùng) có bài riêng.
      const requisitions = await db.materialRequisition.findMany({ where: { projectId: project.id, OR: [{ note: null }, { note: { notIn: [...PROCUREMENT_REQUISITION_NOTES] } }] } });
      // "Chặn chờ giải trình": một phiếu xuất nháp vượt ngưỡng cần duyệt, có giải trình, chưa duyệt — thủ kho không ghi sổ được.
      if (p.kichBan?.vuotDinhMuc === 'CHAN_CHO_GIAI_TRINH') {
        expect(drafts).toHaveLength(1);
        expect(drafts[0].reason).toMatch(/Giải trình/);
        expect(drafts[0].overNormApprovedById).toBeNull();
        const keeper = data.nguoiDung.find((u: Json) => u.vaiTro === 'THU_KHO' && u.duAn.includes(p.ma));
        const token = await client.login(`${keeper.tenDangNhap}${suffix}`, password);
        await expect(client.call('POST', `/phieu-kho/${drafts[0].id}/ghi-so`, {}, token)).rejects.toThrow(/vượt định mức/);
      } else expect(drafts).toHaveLength(0);
      if (!confirmed) {
        // Chưa có nhật ký đã xác nhận (dự án tạm dừng): chỉ có vật tư chuyển về, chưa xuất.
        expect(issues).toHaveLength(0);
        continue;
      }
      // Có nhật ký đã xác nhận: đường mua đủ bước (người lập không tự duyệt), nhập theo đơn mua, xuất cho hạng mục gắn dòng BOQ.
      const approved = requisitions.filter((r) => r.status === 'DA_DUYET');
      expect(approved).toHaveLength(1);
      expect(approved[0].decidedById).not.toBe(approved[0].createdById);
      const orders = await db.purchaseOrder.findMany({ where: { projectId: project.id, quotationAwardId: null } });
      expect(orders).toHaveLength(1);
      expect(orders[0].status).toBe('DA_DUYET');
      expect(vouchers.some((v) => v.kind === 'PHIEU_NHAP' && v.purchaseOrderId === orders[0].id && v.status === 'DA_GHI_SO')).toBe(true);
      expect(posted.length).toBeGreaterThan(0);
      expect(posted.every((v) => v.issueTarget === 'HANG_MUC' && v.lines.every((l) => l.boqLineKey))).toBe(true);
      const levels = posted.flatMap((v) => v.lines.map((l) => l.normLevel ?? 0));
      if (p.kichBan?.vuotDinhMuc === 'CANH_BAO') {
        expect(levels.filter((l) => l === 1)).toHaveLength(1); // một lần vượt mức cảnh báo, vẫn ghi sổ
        expect(levels.every((l) => l < 2)).toBe(true);
      } else expect(levels.every((l) => l === 0)).toBe(true);
      // Đề xuất chờ duyệt (tình huống của kịch bản).
      expect(requisitions.filter((r) => r.status === 'CHO_DUYET').length > 0).toBe(p.tinhHuong.includes('DE_XUAT_VAT_TU_CHO_DUYET'));
      // Xuất kho ghi sổ chi phí vật liệu (M12-6).
      expect(await db.costEntry.count({ where: { projectId: project.id, source: 'KHO_XUAT' } })).toBeGreaterThan(0);
    }
    // Đủ ba tình huống của kịch bản.
    for (const flag of ['DE_XUAT_VAT_TU_CHO_DUYET', 'VUOT_DINH_MUC_CANH_BAO', 'VUOT_DINH_MUC_CHAN']) expect(operatingProjects(data).some((p: Json) => p.tinhHuong.includes(flag))).toBe(true);
  });

  it('GL-4f: dự án có nhapTienDoTuMsp có bản tiến độ thứ hai nhập qua API từ tệp XML — nháp, đủ hạng mục và dòng BOQ, baseline 0 nháp, bản đang dùng giữ nguyên', async () => {
    const db = t.prisma;
    for (const p of data.duAn.filter((x: Json) => x.giaiDoan === 'DANG_THI_CONG')) {
      const project = await db.project.findUniqueOrThrow({ where: { code: `${p.ma}${suffix}` } });
      const schedules = await db.schedule.findMany({ where: { projectId: project.id }, orderBy: { createdAt: 'asc' } });
      if (!mspProjects(data).includes(p)) {
        expect(schedules).toHaveLength(1);
        continue;
      }
      expect(schedules.map((s) => s.status)).toEqual(['DANG_DUNG', 'NHAP']);
      const imported = schedules[1];
      expect(imported.name).toBe(mspScheduleName(p.ma));
      const main = await db.contract.findFirstOrThrow({ where: { projectId: project.id, direction: 'NHAN_THAU' } });
      expect(imported.contractId).toBe(main.id);
      const imports = await db.scheduleImport.findMany({ where: { scheduleId: imported.id } });
      expect(imports).toHaveLength(1);
      expect(imports[0].kind).toBe('MSP_XML');
      expect(await db.attachment.count({ where: { projectId: project.id, entityType: 'ScheduleImport' } })).toBe(1);

      // Mỗi dòng BOQ (phần việc của 368, có hạng mục) một công việc; mỗi hạng mục chứa chúng một việc tóm tắt.
      const tasks = await db.scheduleTask.findMany({ where: { scheduleId: imported.id }, include: { quantities: true } });
      const current = await db.scheduleTask.findMany({ where: { scheduleId: schedules[0].id, kind: 'CONG_VIEC' }, include: { quantities: true } });
      const lineCount = current.reduce((sum, c) => sum + c.quantities.length, 0);
      expect(tasks.filter((x) => x.kind === 'CONG_VIEC')).toHaveLength(lineCount);
      expect(tasks.filter((x) => x.kind === 'TOM_TAT').length).toBeGreaterThanOrEqual(current.length);
      expect(tasks.filter((x) => x.kind === 'MOC')).toHaveLength(0);
      expect(tasks.every((x) => x.externalUid !== null && x.quantities.length === 0)).toBe(true);
      // Việc con của một hạng mục nằm trong khoảng ngày của công việc cùng hạng mục ở bản đang dùng.
      const nodes = await db.wbsNode.findMany({ where: { projectId: project.id } });
      for (const c of current.slice(0, 3)) {
        const path = (id: string | null): string => {
          const n = nodes.find((x) => x.id === id)!;
          return n.parentId ? `${path(n.parentId)}.${n.code}` : n.code;
        };
        const code = path(c.wbsNodeId);
        const leaves = tasks.filter((x) => x.kind === 'CONG_VIEC' && x.wbsCode?.startsWith(`${code}.`) && x.wbsCode.split('.').length === code.split('.').length + 1);
        expect(leaves).toHaveLength(c.quantities.length);
        expect(leaves.every((x) => x.plannedStart >= c.plannedStart && x.plannedEnd <= c.plannedEnd)).toBe(true);
      }
      expect(await db.scheduleDependency.count({ where: { scheduleId: imported.id } })).toBe(lineCount - current.length);
      const baselines = await db.scheduleBaseline.findMany({ where: { scheduleId: imported.id } });
      expect(baselines.map((b) => b.status)).toEqual(['NHAP']);
    }
  });

  it('GY-0002b: cây đơn vị theo mẫu cấu hình; mỗi nhân viên giả lập có đơn vị, nối tài khoản cùng mã; /cong-viec/nguoi?donViId= lọc đúng', async () => {
    const db = t.prisma;
    const template = loadTemplates().find((x) => x.ma === data.donVi.mauToChuc)!;
    const d06 = await db.orgUnit.findUniqueOrThrow({ where: { code: `DOI06${suffix}` }, include: { parent: true } });
    expect(d06.type).toBe('DOI_THI_CONG');
    expect(d06.parent?.code).toBe(`BDH-BAC${suffix}`);
    const own = template.toChuc!.filter((u) => u.loai !== 'PHAP_NHAN').map((u) => `${u.ma}${suffix}`);
    expect(await db.orgUnit.count({ where: { code: { in: own } } })).toBe(own.length);

    const employees = await db.employee.findMany({ where: { code: { in: data.nhanVien.map((e: Json) => `${e.ma}${suffix}`) } }, include: { orgUnit: true, user: true } });
    expect(employees).toHaveLength(data.nhanVien.length);
    for (const e of data.nhanVien) {
      const row = employees.find((x) => x.code === `${e.ma}${suffix}`)!;
      const unit = employeeUnitCode(data, e);
      if (unit === 'CTY368') expect(row.orgUnit.type).toBe('PHAP_NHAN');
      else expect(row.orgUnit.code).toBe(`${unit}${suffix}`);
      const account = data.nguoiDung.find((u: Json) => u.maNhanVien === e.ma && !u.taiKhoanNgoai);
      expect(row.user?.username ?? null).toBe(account ? `${account.tenDangNhap}${suffix}` : null);
    }

    // Ô Đơn vị khi giao việc: lọc theo đơn vị chỉ ra người của đơn vị đó, thẻ người có tên đơn vị.
    const teamUsers = employees.filter((x) => x.orgUnitId === d06.id && x.userId);
    expect(teamUsers.length).toBeGreaterThan(0);
    const people = (await client.call('GET', `/cong-viec/nguoi?donViId=${d06.id}`, {}, adminToken)) as { id: string; donViId: string | null; tenDonVi: string | null }[];
    expect(people.map((p) => p.id).sort()).toEqual(teamUsers.map((x) => x.userId!).sort());
    expect(people.every((p) => p.donViId === d06.id && p.tenDonVi === d06.name)).toBe(true);
  });

  it('GL-3: chạy lại không nhân đôi — đã nạp đủ thì bỏ qua ngay; mất dấu tiến độ thì danh mục bỏ qua mã đã có, dự án đã có ghi "dở dang" và không nạp lại', async () => {
    // Chỉ đếm dữ liệu của lần nạp này (các tệp kiểm thử khác chạy song song trên cùng cơ sở dữ liệu).
    const mine = { endsWith: suffix };
    const count = () =>
      Promise.all([
        t.prisma.project.count({ where: { code: mine } }),
        t.prisma.contract.count({ where: { project: { code: mine } } }),
        t.prisma.boqLine.count({ where: { contract: { project: { code: mine } } } }),
        t.prisma.worker.count({ where: { code: mine } }),
        t.prisma.partner.count({ where: { code: mine } }),
        t.prisma.user.count({ where: { username: mine } }),
        t.prisma.project.findMany({ where: { code: mine }, select: { id: true } }).then((ps) => t.prisma.guarantee.count({ where: { projectId: { in: ps.map((x) => x.id) } } })),
        t.prisma.laborRate.count({ where: { note: 'Đơn giá công nội bộ giả lập' } }),
        t.prisma.machineRate.count({ where: { machine: { code: mine } } }),
        t.prisma.project.findMany({ where: { code: mine }, select: { id: true } }).then((ps) => t.prisma.timesheet.count({ where: { projectId: { in: ps.map((x) => x.id) } } })),
        t.prisma.maintenancePlan.count({ where: { machine: { code: mine } } }),
        t.prisma.workOrder.count({ where: { kind: 'SUA_CHUA', machine: { code: mine } } }),
        t.prisma.fuelLog.count({ where: { machine: { code: mine } } }),
        t.prisma.warehouse.findMany({ where: { code: mine }, select: { id: true } }).then((ws) => t.prisma.stockVoucher.count({ where: { warehouseId: { in: ws.map((w) => w.id) } } })),
        t.prisma.project.findMany({ where: { code: mine }, select: { id: true } }).then((ps) => t.prisma.materialRequisition.count({ where: { projectId: { in: ps.map((x) => x.id) } } })),
        t.prisma.project.findMany({ where: { code: mine }, select: { id: true } }).then((ps) => t.prisma.schedule.count({ where: { projectId: { in: ps.map((x) => x.id) } } })),
        t.prisma.project.findMany({ where: { code: mine }, select: { id: true } }).then((ps) => t.prisma.scheduleImport.count({ where: { projectId: { in: ps.map((x) => x.id) } } })),
        // GY-0002b: chạy lại không nhân đôi đơn vị, nhân viên.
        t.prisma.orgUnit.count({ where: { code: mine } }),
        t.prisma.employee.count({ where: { code: mine } }),
      ]);
    const before = await count();
    const again = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 180_000 }, store);
    expect(again).toMatchObject({ daNapLanNay: [], conLai: [], xong: true });
    expect(await count()).toEqual(before);

    // Mất dấu tiến độ (kho mới), giới hạn 0 giây: mỗi lần chạy làm đúng một phần.
    const lost = memoryProgressStore();
    const first = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 0 }, lost);
    expect(first.daNapLanNay).toEqual(['khung:doi-tac']);
    let last = first;
    for (let i = 0; i < 30 && !last.xong; i++) last = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 0 }, lost);
    expect(last.xong).toBe(true);
    // KT-VT-6: phần tài khoản kiêm nhiệm (nối sau cùng) chạy lại xong ngay, không tạo trùng.
    // Dự án bị ngắt giữa chừng: mọi phần theo dự án đều dở dang; phần toàn công ty vẫn nạp.
    const isProjectUnit = (u: string) => data.duAn.some((p: Json) => u.endsWith(`:${p.ma}`));
    // Phần toàn công ty của các đợt GL-8 (…:cong-ty) tự nhận ra đã nạp: có đợt bỏ qua mã đã có (đã nạp), có đợt ghi dở dang.
    const all = companyUnits(data);
    expect([...lost.value!.daNap, ...lost.value!.dangDo].sort()).toEqual([...all].sort());
    expect(all.filter((u) => !isProjectUnit(u) && !lateUnits([u]).length).every((u) => lost.value!.daNap.includes(u))).toBe(true);
    expect(all.filter(isProjectUnit).every((u) => lost.value!.dangDo.includes(u))).toBe(true);
    expect(await count()).toEqual(before);
  }, 300_000);
});


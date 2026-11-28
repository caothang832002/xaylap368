// GL-3 (docs/59 mục 1–3, 5): nạp bộ "công ty giả lập" QUA API, TỪNG PHẦN có giới hạn thời gian.
// - nạp hết qua nhiều lần chạy có giới hạn thời gian thì ra đủ 20 dự án (khung: hợp đồng, BOQ, liên danh, giao thầu, tạm ứng, bảo lãnh);
// - chạy lại không nhân đôi; đã nạp đủ thì lần sau bỏ qua ngay;
// - lần chạy nào cũng tiến ít nhất một phần, hết giờ thì không bắt đầu phần mới;
// - phần dự án bị ngắt giữa chừng không nạp lại (ghi "dở dang").
// Bài này kiểm cơ chế nạp và khung; số liệu vận hành, tiền là việc GL-4, GL-5.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { companyBudgetMs, companyUnits, operatingProjects, loadCompanyStep, memoryProgressStore, tradeName, type CompanyStepResult } from '../../app/server/src/seed/fake-company-loader.js';
import { httpApiClient, type ApiClient } from '../../app/server/src/seed/fake-data-loader.js';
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
    expect(units.slice(38)).toEqual(data.duAn.filter((p: Json) => p.giaiDoan === 'DANG_THI_CONG').map((p: Json) => `tien-do:${p.ma}`));
    expect(units).toHaveLength(49);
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
    for (let i = 0; i < 40; i++) {
      const r = await loadCompanyStep(client, adminToken, data, { today: new Date(), suffix, password, budgetMs: 20_000 }, store);
      runs.push(r);
      if (r.xong) break;
    }
  }, 900_000);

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

    // Tài khoản chỉ một dự án chỉ thấy đúng dự án đó; tài khoản phụ trách hai dự án thấy cả hai (lớp lọc phạm vi IAM-01).
    for (const name of ['cht.na01.gialap', 'cht.na02.gialap']) {
      const u = data.nguoiDung.find((x: Json) => x.tenDangNhap === name);
      const token = await client.login(`${name}${suffix}`, password);
      const seen = ((await client.call('GET', '/du-an', {}, token)) as { code: string }[]).map((x) => x.code).sort();
      expect(seen).toEqual(u.duAn.map((c: string) => `${c}${suffix}`).sort());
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
      const schedule = await db.schedule.findFirstOrThrow({ where: { projectId: project.id } });
      expect(schedule.status).toBe('DANG_DUNG');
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
      const entries = await db.costEntry.findMany({ where: { projectId: project.id } });
      if (p.kichBan.vuotChiPhiKhoanMuc) {
        expect(entries).toHaveLength(1);
        const line = budget.lines.find((l) => l.costCodeId === entries[0].costCodeId && l.wbsNodeId === entries[0].wbsNodeId)!;
        expect(entries[0].amount > line.amount).toBe(true);
      } else expect(entries).toHaveLength(0);
    }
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
    expect(lost.value!.daNap).toEqual([...companyUnits(data).slice(0, 5), 'van-hanh:kho-tong']);
    expect(lost.value!.dangDo).toEqual(companyUnits(data).filter((u) => u.startsWith('du-an:') || u.startsWith('tien-do:') || (u.startsWith('van-hanh:') && u !== 'van-hanh:kho-tong')));
    expect(await count()).toEqual(before);
  }, 300_000);
});


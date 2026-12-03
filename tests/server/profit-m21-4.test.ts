// M21-4 (docs/54 mục 3.3, 4.3, 4.10; kiểm thử bắt buộc M21 số 6, 7 và phần hiệu quả của số 15): hiệu quả kinh doanh dự án — doanh thu
// phần 368 theo cơ sở cấu hình, tách thuế khi kế toán nhập thuế suất, chi phí từ sổ M12, lãi và tỷ suất, dự báo cuối hai cột, chốt và
// hủy chốt tháng, che theo HIEU_QUA_XEM. Dữ liệu trong tệp này đều là giả lập (năm 2019 để chốt được tháng đã qua mà không đụng tệp khác).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { lineAmount, parseQuantity } from '../../app/server/src/money/money.js';
import { marginBp, splitVat, spreadByWeights } from '../../app/server/src/output/profit-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const big = (v: unknown) => BigInt(v as string);

describe('M21-4: hàm thuần hiệu quả kinh doanh', () => {
  it('M21 số 6 (phần tính): tách thuế chỉ khi có thuế suất, làm tròn một lần nửa lên; đơn giá chưa gồm thuế giữ nguyên', () => {
    expect(splitVat(10_000_001n, { vatRateBp: null, priceIncludesVat: true })).toEqual({ net: 10_000_001n, split: false });
    expect(splitVat(10_000_001n, { vatRateBp: 1000, priceIncludesVat: true })).toEqual({ net: 9_090_910n, split: true });
    expect(splitVat(11_000n, { vatRateBp: 1000, priceIncludesVat: true })).toEqual({ net: 10_000n, split: true });
    expect(splitVat(10_000_001n, { vatRateBp: 1000, priceIncludesVat: false })).toEqual({ net: 10_000_001n, split: true });
    expect(splitVat(10_000n, { vatRateBp: 0, priceIncludesVat: true }).net).toBe(10_000n);
  });

  it('tỷ suất lãi gộp phần vạn, doanh thu 0 thì trống; chia doanh thu về hạng mục giữ đúng tổng', () => {
    expect(marginBp(1n, 3n)).toBe(3333);
    expect(marginBp(-2n, 3n)).toBe(-6667);
    expect(marginBp(5n, 0n)).toBeNull();
    const parts = spreadByWeights(9_090_910n, new Map([['a', 6_000_000n], ['', 4_000_001n]]));
    expect([...parts.values()].reduce((s, v) => s + v, 0n)).toBe(9_090_910n);
    expect(spreadByWeights(100n, new Map([['a', 0n]]))).toEqual(new Map([['', 100n]]));
    expect(spreadByWeights(0n, new Map([['a', 5n]])).size).toBe(0);
  });

  it('xem và xuất Excel báo cáo hiệu quả được ghi nhật ký truy cập', () => {
    expect(findSensitiveRoute('get', '/api/du-an/:projectId/hieu-qua')).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'DON_GIA' });
    expect(findSensitiveRoute('get', '/api/du-an/:projectId/hieu-qua/xuat-excel')).toMatchObject({ kind: 'XUAT_NHAY_CAM', category: 'DON_GIA' });
  });
});

interface MonthRow {
  thang: number;
  sanLuongNhatKy: string | null;
  doanhThu: string | null;
  chuaTachThue: boolean;
  chiPhi: string | null;
  chiPhiTheoKhoanMuc: { khoanMucId: string; ma: string; soTien: string }[] | null;
  laiGop: string | null;
  tySuatLaiGopPhanVan: number | null;
  duLieuChiPhi: { du: boolean; nhan: string | null; khoanMucThieu: { ma: string }[] } | null;
  chot: { trangThai: string; soGocDaDoi: boolean; lyDoHuy: string | null } | null;
}
interface Totals { doanhThu: string | null; chiPhi: string | null; laiGop: string | null; tySuatLaiGopPhanVan: number | null }
interface Report {
  nhan: string;
  coSoDoanhThu: string;
  duocXemSoTien: boolean;
  thang: MonthRow[];
  luyKeNam: Totals;
  luyKeTuDauDuAn: Totals;
  bangHangMuc: { dong: (Totals & { hangMucId: string | null; ten: string })[] };
  duBaoCuoi: { doanhThuDuKien: string; theoDuToanNoiBo: { chiPhiDuKien: string | null; laiDuKien: string | null }; theoDuBaoM12: { chiPhiDuKien: string | null } } | null;
  canhBao: { ma: string }[];
}

describe.skipIf(!hasDatabase)('M21-4: hiệu quả kinh doanh qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let director: TestUser;
  let chief: TestUser;
  let accountant: TestUser;
  let chiefAccountant: TestUser;
  let outsider: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let wbs1Id: string;
  let wbs2Id: string;
  let vlId: string;
  let ncId: string;
  const MARCH = day('2019-03-01');

  async function cost(date: string, costCodeId: string, amount: bigint, wbsNodeId: string | null) {
    await t.prisma.costEntry.create({ data: { projectId, entryDate: day(date), wbsNodeId, costCodeId, amount, source: 'NHAP_TAY', reference: uniq('CT'), description: 'Bút toán giả lập M21-4' } });
  }

  async function report(user: TestUser, query = 'nam=2019'): Promise<Report> {
    return (await api(t.app, user).get(`/du-an/${projectId}/hieu-qua?${query}`).expect(200)).body as Report;
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-4 (hiệu quả kinh doanh)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-4');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    vlId = (await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'VL' } })).id;
    ncId = (await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'NC' } })).id;

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-4', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-4', ['THANH_VIEN_LIEN_DANH'], true);
    wbs1Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Mố cầu giả lập', sortOrder: 1 } })).id;
    wbs2Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-2', name: 'Nền đường giả lập', sortOrder: 2 } })).id;
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-HQ'), ngayKy: '2019-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Cầu và đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const boq = async (ma: string, hangMucId: string, donGia: string) => ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: ma, noiDung: `Công việc ${ma} giả lập`, donVi: 'm3', khoiLuong: '100', donGia, hangMucId,
    }).expect(201)).body as { lineKey: string }).lineKey;
    const bt01 = await boq('BT-01', wbs1Id, '2000000');
    const dd01 = await boq('DD-01', wbs2Id, '500000');
    await activateVersion(t.prisma, contract.versions[0].id, '2019-01-01');
    await t.prisma.contractVersion.update({ where: { id: contract.versions[0].id }, data: { value: 1_000_000_000n } });

    // Nghiệm thu (cơ sở doanh thu mặc định): tháng 3 = 6.000.000 (HM-1) + 4.000.001 (HM-2); tháng 4 = 2.000.000 (HM-1).
    const event = (date: string, lines: { key: string; amount: bigint }[]) => t.prisma.acceptanceEvent.create({
      data: { projectId, contractId: contract.id, recordId: crypto.randomUUID(), acceptedDate: day(date), amount: lines.reduce((s, l) => s + l.amount, 0n), lines: lines.map((l) => ({ lineKey: l.key, quantity: '0', unitPrice: null, amount: l.amount.toString(), missingFromVersion: false })) },
    });
    await event('2019-03-10', [{ key: bt01, amount: 6_000_000n }, { key: dd01, amount: 4_000_001n }]);
    await event('2019-04-05', [{ key: bt01, amount: 2_000_000n }]);
    // Nhật ký đã xác nhận tháng 3: 1,5 m3 BT-01 (cột sản lượng theo nhật ký).
    const diary = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day('2019-03-12'), shift: 'CA_NGAY', authorId: chief.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: diary.id, boqLineKey: bt01, quantity: '1.5', description: 'Đổ bê tông giả lập', sortOrder: 0 } });

    // Sổ chi phí: tháng 3 VL 3.000.000 (HM-1), NC 1.500.000 (chung) + 500.000 (HM-1); tháng 4 chỉ có VL 1.000.000 (HM-2).
    await cost('2019-03-05', vlId, 3_000_000n, wbs1Id);
    await cost('2019-03-20', ncId, 1_500_000n, null);
    await cost('2019-03-21', ncId, 500_000n, wbs1Id);
    await cost('2019-04-10', vlId, 1_000_000n, wbs2Id);
    // Dự toán nội bộ đã duyệt: VL 50 triệu, NC 20 triệu (khoản mục bắt buộc có dự toán là VL, NC).
    const budget = await t.prisma.costBudget.create({ data: { projectId, version: 0, status: 'DA_DUYET', effectiveDate: day('2019-01-01') } });
    await t.prisma.costBudgetLine.createMany({ data: [{ projectId, budgetId: budget.id, costCodeId: vlId, amount: 50_000_000n }, { projectId, budgetId: budget.id, costCodeId: ncId, amount: 20_000_000n }] });
    await t.prisma.managementPeriod.deleteMany({ where: { month: MARCH } });
  });

  afterAll(async () => {
    await t?.prisma.managementPeriod.deleteMany({ where: { month: MARCH } });
    await t?.app.close();
  });

  it('M21 số 6: doanh thu theo nghiệm thu phần 368; chi phí bằng đúng sổ chi phí theo khoản mục; hạng mục cộng dòng chung bằng tổng; chưa nhập thuế thì có nhãn', async () => {
    const r = await report(director);
    expect(r.nhan).toBe('Số quản trị, không phải số kế toán');
    expect(r.coSoDoanhThu).toBe('NGHIEM_THU');
    const march = r.thang[2]!;
    expect(big(march.doanhThu)).toBe(10_000_001n);
    expect(march.chuaTachThue).toBe(true);
    expect(big(march.sanLuongNhatKy)).toBe(lineAmount(parseQuantity('1.5')!, 2_000_000n, { mode: 'HALF_UP', unit: 1n }));
    // Chi phí = tổng sổ M12 trong tháng, từng khoản mục đến từng đồng.
    const entries = await t.prisma.costEntry.findMany({ where: { projectId, entryDate: { gte: day('2019-03-01'), lte: day('2019-03-31') } } });
    expect(big(march.chiPhi)).toBe(entries.reduce((s, e) => s + e.amount, 0n));
    const byCode = new Map(march.chiPhiTheoKhoanMuc!.map((k) => [k.khoanMucId, big(k.soTien)]));
    expect(byCode.get(vlId)).toBe(3_000_000n);
    expect(byCode.get(ncId)).toBe(2_000_000n);
    expect(big(march.laiGop)).toBe(5_000_001n);
    expect(march.tySuatLaiGopPhanVan).toBe(marginBp(5_000_001n, 10_000_001n));
    expect(march.duLieuChiPhi!.du).toBe(true);
    // Tháng 4 thiếu bút toán khoản mục NC đã có dự toán → chưa đủ dữ liệu chi phí: không hiện lãi.
    const april = r.thang[3]!;
    expect(big(april.doanhThu)).toBe(2_000_000n);
    expect(april.laiGop).toBeNull();
    expect(april.duLieuChiPhi!.du).toBe(false);
    expect(april.duLieuChiPhi!.khoanMucThieu.map((k) => k.ma)).toContain('NC');
    // Bảng hạng mục tháng 3: tổng hạng mục + chung bằng tổng dự án.
    const table = await report(director, 'nam=2019&thang=3');
    const rows = table.bangHangMuc.dong;
    expect(rows.reduce((s, h) => s + big(h.doanhThu), 0n)).toBe(10_000_001n);
    expect(rows.reduce((s, h) => s + big(h.chiPhi), 0n)).toBe(5_000_000n);
    expect(big(rows.find((h) => h.hangMucId === wbs2Id)!.doanhThu)).toBe(4_000_001n);
    expect(big(rows.find((h) => h.hangMucId === null)!.chiPhi)).toBe(1_500_000n);
    expect(big(r.luyKeNam.doanhThu)).toBe(12_000_001n);
    expect(big(r.luyKeNam.chiPhi)).toBe(6_000_000n);

    // Kế toán trưởng nhập thuế suất 10%, đơn giá đã gồm thuế; kế toán thường không sửa được.
    await api(t.app, accountant).put(`/hop-dong/${contract.id}/cau-hinh-thue-doanh-thu`, { donGiaGomThue: true, thueSuatPhanVan: 1000 }).expect(403);
    await api(t.app, chiefAccountant).put(`/hop-dong/${contract.id}/cau-hinh-thue-doanh-thu`, { donGiaGomThue: true, thueSuatPhanVan: 100_001 }).expect(400);
    const saved = (await api(t.app, chiefAccountant).put(`/hop-dong/${contract.id}/cau-hinh-thue-doanh-thu`, { donGiaGomThue: true, thueSuatPhanVan: 1000 }).expect(200)).body as { thueSuatPhanVan: number; nhan: string | null };
    expect(saved).toMatchObject({ thueSuatPhanVan: 1000, nhan: null });
    const taxed = await report(director);
    const netMarch = splitVat(10_000_001n, { vatRateBp: 1000, priceIncludesVat: true }).net;
    const netApril = splitVat(2_000_000n, { vatRateBp: 1000, priceIncludesVat: true }).net;
    expect(big(taxed.thang[2]!.doanhThu)).toBe(netMarch);
    expect(taxed.thang[2]!.chuaTachThue).toBe(false);
    // Làm tròn một lần mỗi tháng mỗi hợp đồng: năm = cộng các tháng đã tách.
    expect(big(taxed.luyKeNam.doanhThu)).toBe(netMarch + netApril);
    const taxedTable = await report(director, 'nam=2019&thang=3');
    expect(taxedTable.bangHangMuc.dong.reduce((s, h) => s + big(h.doanhThu), 0n)).toBe(netMarch);
    // Dự báo cuối hai cột.
    expect(big(taxed.duBaoCuoi!.doanhThuDuKien)).toBe(splitVat(1_000_000_000n, { vatRateBp: 1000, priceIncludesVat: true }).net);
    expect(big(taxed.duBaoCuoi!.theoDuToanNoiBo.chiPhiDuKien)).toBe(70_000_000n);
    expect(big(taxed.duBaoCuoi!.theoDuToanNoiBo.laiDuKien)).toBe(big(taxed.duBaoCuoi!.doanhThuDuKien) - 70_000_000n);
    expect(big(taxed.duBaoCuoi!.theoDuBaoM12.chiPhiDuKien)).toBe(6_000_000n);
  });

  it('M21 số 7: chốt tháng sau khi khóa kỳ quản trị, chụp số; sửa số gốc sau khi chốt không đổi bản chốt và có chú thích; hủy chốt bắt buộc lý do', async () => {
    await api(t.app, director).post(`/du-an/${projectId}/hieu-qua/chot`, { thang: '2019-03' }).expect(403);
    await api(t.app, chiefAccountant).post(`/du-an/${projectId}/hieu-qua/chot`, { thang: '2019-03' }).expect(409);
    await api(t.app, chiefAccountant).post(`/du-an/${projectId}/hieu-qua/chot`, { thang: '2099-01' }).expect(400);
    await t.prisma.managementPeriod.create({ data: { month: MARCH, status: 'KHOA', lockedAt: new Date() } });
    const closed = (await api(t.app, chiefAccountant).post(`/du-an/${projectId}/hieu-qua/chot`, { thang: '2019-03' }).expect(201)).body as { id: string; chiPhi: string; doanhThu: string };
    expect(big(closed.chiPhi)).toBe(5_000_000n);
    const lines = await t.prisma.profitSnapshotLine.findMany({ where: { snapshotId: closed.id } });
    expect(lines.filter((l) => l.costCodeId).reduce((s, l) => s + l.amount, 0n)).toBe(5_000_000n);
    expect(lines.filter((l) => !l.costCodeId).reduce((s, l) => s + l.amount, 0n)).toBe(big(closed.doanhThu));
    await api(t.app, chiefAccountant).post(`/du-an/${projectId}/hieu-qua/chot`, { thang: '2019-03' }).expect(409);

    // Số gốc đổi sau khi chốt (bút toán thêm vào tháng đã chốt): báo cáo vẫn đọc bản chốt, có cờ.
    await cost('2019-03-25', vlId, 700_000n, wbs1Id);
    const r = await report(director);
    expect(big(r.thang[2]!.chiPhi)).toBe(5_000_000n);
    expect(r.thang[2]!.chot).toMatchObject({ trangThai: 'DA_CHOT', soGocDaDoi: true });

    await api(t.app, chiefAccountant).post(`/du-an/${projectId}/hieu-qua/huy-chot`, { thang: '2019-03' }).expect(400);
    await api(t.app, chiefAccountant).post(`/du-an/${projectId}/hieu-qua/huy-chot`, { thang: '2019-03', lyDo: 'Bổ sung bút toán vật liệu giả lập' }).expect(201);
    const reopened = await report(director);
    expect(big(reopened.thang[2]!.chiPhi)).toBe(5_700_000n);
    expect(reopened.thang[2]!.chot).toMatchObject({ trangThai: 'HUY_CHOT', lyDoHuy: 'Bổ sung bút toán vật liệu giả lập' });
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'ProfitSnapshot', entityId: closed.id } });
    expect(audit.map((a) => a.action).sort()).toEqual(['CHOT', 'HUY_CHOT']);
  });

  it('M21 số 15 (phần hiệu quả): người ngoài dự án không thấy; chỉ huy trưởng, kế toán nhận null doanh thu – chi phí – lãi (API và Excel); xem được ghi nhật ký truy cập', async () => {
    await api(t.app, outsider).get(`/du-an/${projectId}/hieu-qua?nam=2019`).expect(404);
    for (const user of [chief, accountant]) {
      const r = await report(user);
      expect(r.duocXemSoTien).toBe(false);
      expect(r.thang.every((m) => m.doanhThu === null && m.chiPhi === null && m.laiGop === null && m.chot === null)).toBe(true);
      expect(r.luyKeTuDauDuAn.doanhThu).toBeNull();
      expect(r.bangHangMuc.dong.every((h) => h.doanhThu === null && h.chiPhi === null)).toBe(true);
      expect(r.duBaoCuoi).toBeNull();
    }
    // Chỉ huy trưởng vẫn thấy sản lượng theo nhật ký (SAN_LUONG_XEM).
    expect((await report(chief)).thang[2]!.sanLuongNhatKy).not.toBeNull();
    await api(t.app, accountant).get(`/hop-dong/${contract.id}/cau-hinh-thue-doanh-thu`).expect(403);

    const ExcelJS = (await import('exceljs')).default;
    const read = async (user: TestUser) => {
      const res = await api(t.app, user).get(`/du-an/${projectId}/hieu-qua/xuat-excel?nam=2019`).buffer(true).parse((resp, cb) => {
        const chunks: Buffer[] = [];
        resp.on('data', (c: Buffer) => chunks.push(c));
        resp.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as ArrayBuffer);
      const values: unknown[] = [];
      wb.worksheets[0]!.eachRow((row) => row.eachCell((cell) => values.push(cell.value)));
      return values;
    };
    expect(await read(director)).toContain(5_700_000);
    const masked = await read(chief);
    expect(masked).not.toContain(5_700_000);
    expect(masked.some((v) => typeof v === 'string' && v.includes('không được xem doanh thu, chi phí, lãi'))).toBe(true);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: director.id } });
    expect(logs.some((l) => l.kind === 'XEM_NHAY_CAM' && (l.path ?? '').includes('/hieu-qua'))).toBe(true);
    expect(logs.some((l) => l.kind === 'XUAT_NHAY_CAM' && (l.path ?? '').includes('hieu-qua/xuat-excel'))).toBe(true);
  });
});

// M18-1b (docs/51 mục M18.3; kiểm thử M18 số 2): phần còn lại của thư viện chỉ tiêu tự động —
// GIA_TRI_THANH_TOAN_CHOT_KY, VUOT_DINH_MUC có hàm tính; số liệu tính tay cho TIEN_DO_CHENH, CHI_PHI_THUC_HIEN, NO_QUA_HAN có dữ liệu.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUTO_KPIS, excessOfLine } from '../../app/server/src/kpi/kpi-library.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe('M18-1b: hàm thuần chỉ tiêu vượt định mức', () => {
  it('thư viện: mọi chỉ tiêu tự động đều có hàm tính', () => {
    expect(AUTO_KPIS.filter((k) => !k.coHam)).toEqual([]);
    expect(AUTO_KPIS.every((k) => typeof k.compute === 'function')).toBe(true);
    expect(AUTO_KPIS.find((k) => k.code === 'VUOT_DINH_MUC')).toMatchObject({ unit: 'SO_LUONG', direction: 'THAP_TOT', moneyPermission: null });
  });

  it('phần vượt của một dòng = min(số xuất của dòng, lũy kế − được phép); giá trị vượt chia theo tỷ lệ, làm tròn xuống', () => {
    // Số lượng 4 chữ số lẻ (× 10.000). Dòng xuất 10, lũy kế 25, được phép 18 → vượt 7; giá trị 1.000.000 × 7 / 10 = 700.000.
    expect(excessOfLine(100_000n, 250_000n, 180_000n, 1_000_000n)).toEqual({ quantity: 70_000n, value: 700_000n });
    // Cả dòng nằm ngoài định mức (lũy kế − được phép lớn hơn số xuất) → vượt bằng số xuất.
    expect(excessOfLine(100_000n, 500_000n, 180_000n, 1_000_000n)).toEqual({ quantity: 100_000n, value: 1_000_000n });
    // Làm tròn xuống: 1.000 × 1 / 3.
    expect(excessOfLine(30_000n, 40_000n, 30_000n, 1_000n)).toEqual({ quantity: 10_000n, value: 333n });
    // Không vượt, chưa có giá trị, số xuất 0.
    expect(excessOfLine(100_000n, 150_000n, 180_000n, 1_000_000n)).toEqual({ quantity: 0n, value: 0n });
    expect(excessOfLine(100_000n, 250_000n, 180_000n, null)).toEqual({ quantity: 70_000n, value: null });
    expect(excessOfLine(0n, 250_000n, 180_000n, 0n)).toEqual({ quantity: 0n, value: 0n });
  });
});

describe.skipIf(!hasDatabase)('M18-1b: chỉ tiêu có dữ liệu (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let board: TestUser;
  let chief: TestUser;
  const ids: Record<string, string> = {};
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const PERIOD = { doiTuong: 'DU_AN', loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  type LineView = { id: string; maChiTieu: string; giaTri: string | null; biChe: boolean; ghiChu: string | null };
  type RecordView = { loai: string; id: string; giaTri: string | null; ngay: string | null; duongDan: string | null };
  const lineOf = (card: { dong: LineView[] }, code: string) => card.dong.find((l) => l.maChiTieu === code)!;
  const band = (nguong: number | string, diem: string) => ({ nguong: String(nguong), diem });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án chỉ tiêu giả lập (M18-1b)');
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);

    // Hợp đồng nhận thầu liên danh: 368 (nội bộ) 60%, thành viên khác 40%.
    const self = await createPartner(t.prisma, 'Công ty 368 giả lập (M18-1b)', ['THANH_VIEN_LIEN_DANH'], true);
    const partner = await createPartner(t.prisma, 'Thành viên liên danh giả lập (M18-1b)', ['THANH_VIEN_LIEN_DANH']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M18-1b)', ['CHU_DAU_TU']);
    const contractId = (await t.prisma.contract.create({ data: { projectId, direction: 'NHAN_THAU', number: uniq('HD-KPI-B'), signedDate: day('2026-01-10'), effectiveDate: day('2026-01-10'), partyAId: investor.id, partyBId: self.id, value: 10_000_000_000n } })).id;
    await t.prisma.jvMember.create({ data: { projectId, contractId, partnerId: self.id, role: 'DUNG_DAU', value: 6_000_000_000n } });
    await t.prisma.jvMember.create({ data: { projectId, contractId, partnerId: partner.id, role: 'THANH_VIEN', value: 4_000_000_000n } });

    // Kỳ thanh toán:
    // - kỳ 1 chốt 25/10 (giờ VN), chấp nhận 50.000.000 (đề nghị 55.000.000) → tính 50.000.000 × 60% = 30.000.000; hạn trả 10/10 chưa thu → quá hạn;
    // - kỳ 2 chốt 30/09 18:00 UTC = 01/10 giờ VN → trong kỳ; chưa ghi số chấp nhận, đề nghị 10.000.000 → 6.000.000; hạn 31/12 chưa quá hạn;
    // - kỳ 3 chốt 02/11 → ngoài kỳ; hạn 20/11 chưa quá hạn tại 31/10;
    // - kỳ 4 mới được chấp nhận, chưa chốt → không tính chốt; hạn 15/10 nhưng đã thu đủ → không quá hạn.
    const period = (periodNo: number, data: object) => t.prisma.paymentPeriod.create({ data: { projectId, contractId, periodNo, fromDate: day('2026-09-01'), toDate: day('2026-09-30'), ...data } });
    ids.p1 = (await period(1, { status: 'DA_CHOT', lockedAt: new Date('2026-10-25T03:00:00Z'), proposedAmount: 55_000_000n, acceptedAmount: 50_000_000n, sentDate: day('2026-09-25'), paymentDueDate: day('2026-10-10') })).id;
    ids.p2 = (await period(2, { status: 'DA_CHOT', lockedAt: new Date('2026-09-30T18:00:00Z'), proposedAmount: 10_000_000n, sentDate: day('2026-09-28'), paymentDueDate: day('2026-12-31') })).id;
    ids.p3 = (await period(3, { status: 'DA_CHOT', lockedAt: new Date('2026-11-02T03:00:00Z'), proposedAmount: 20_000_000n, acceptedAmount: 20_000_000n, sentDate: day('2026-10-20'), paymentDueDate: day('2026-11-20') })).id;
    ids.p4 = (await period(4, { status: 'DUOC_CHAP_NHAN', proposedAmount: 8_000_000n, acceptedAmount: 8_000_000n, sentDate: day('2026-10-01'), paymentDueDate: day('2026-10-15') })).id;
    const cash = await t.prisma.cashEntry.create({ data: { projectId, contractId, partnerId: investor.id, direction: 'THU', date: day('2026-10-14'), amount: 8_000_000n, documentRef: uniq('PT'), paymentPeriodId: ids.p4 } });
    await t.prisma.cashAllocation.create({ data: { projectId, contractId, cashEntryId: cash.id, paymentPeriodId: ids.p4, amount: 8_000_000n } });

    // Tiến độ đang dùng: một công việc 01/10 – 31/10 lấy % nhập tay; ghi 30% ngày 20/10 → tại 31/10 kế hoạch 100%, thực tế 30%, chênh −70% = −7000 phần vạn.
    const director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const scheduleId = (await post(chief, `/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giả lập (M18-1b)' })).id;
    const task = await post(chief, `/tien-do/${scheduleId}/cong-viec`, { ten: 'Đổ bê tông giả lập', batDau: '2026-10-01', ketThuc: '2026-10-31', cachTinh: 'NHAP_TAY' });
    await post(chief, `/cong-viec-tien-do/${task.id}/phan-tram-tay`, { tyLePhanVan: 3000, ngay: '2026-10-20' });
    await post(director, `/tien-do/${scheduleId}/dat-dang-dung`);

    // Dự toán nội bộ đã duyệt hiệu lực 01/10 (một ô 20.000.000); sổ chi phí: 5.000.000 ngày 05/10, 3.000.000 ngày 31/10, 9.000.000 ngày 01/11 (sau kỳ).
    // Thực hiện tại 31/10 = 8.000.000 / 20.000.000 = 40% = 4000 phần vạn.
    const costCode = (await t.prisma.costCode.findFirst({ orderBy: { sortOrder: 'asc' } })) ?? (await t.prisma.costCode.create({ data: { code: uniq('KM'), name: 'Khoản mục giả lập' } }));
    const budget = await t.prisma.costBudget.create({ data: { projectId, version: 0, status: 'DA_DUYET', effectiveDate: day('2026-10-01'), createdById: board.id, approvedById: board.id, approvedAt: new Date() } });
    await t.prisma.costBudgetLine.create({ data: { projectId, budgetId: budget.id, wbsNodeId: null, costCodeId: costCode.id, amount: 20_000_000n, sortOrder: 0 } });
    for (const [date, amount] of [['2026-10-05', 5_000_000n], ['2026-10-31', 3_000_000n], ['2026-11-01', 9_000_000n]] as const) {
      await t.prisma.costEntry.create({ data: { projectId, entryDate: day(date), costCodeId: costCode.id, amount, source: 'NHAP_TAY', description: 'Chi phí giả lập (M18-1b)' } });
    }

    // Phiếu xuất kho công trình (dựng thẳng kết quả đối chiếu định mức lúc ghi sổ — M9-2):
    // - PX1 (12/10, đã ghi sổ): dòng mức 2 xuất 10, lũy kế 25, được phép 18, giá trị 1.000.000 → vượt 7 → 700.000; dòng mức 1 không tính;
    // - PX2 (20/10, đã ghi sổ): dòng mức 2 xuất 5, lũy kế 40, được phép 18 → cả dòng vượt, giá trị 600.000;
    // - PX3 (03/11) mức 2 ngoài kỳ; PX4 (15/10) chỉ mức 1; PX5 (16/10) nháp có mức 2 → không tính.
    // → 2 phiếu, giá trị vượt 1.300.000.
    const warehouse = await t.prisma.warehouse.create({ data: { projectId, code: uniq('KHO'), name: 'Kho công trình giả lập', kind: 'CONG_TRINH' } });
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Xi măng giả lập', unit: 'tấn' } });
    let seq = 0;
    const voucher = async (date: string, status: 'NHAP' | 'DA_GHI_SO', lines: { quantity: string; level: number; allowed: string; cumulative: string; value: bigint }[]) => {
      seq += 1;
      const v = await t.prisma.stockVoucher.create({ data: { projectId, warehouseId: warehouse.id, kind: 'PHIEU_XUAT', seq, number: `PX-${seq}`, status, date: day(date), issueTarget: 'HANG_MUC', overNormApprovedById: board.id, overNormApprovedAt: new Date() } });
      for (const [i, l] of lines.entries()) {
        await t.prisma.stockVoucherLine.create({ data: { projectId, voucherId: v.id, materialId: material.id, quantity: l.quantity, value: l.value, normLevel: l.level, normAllowed: l.allowed, normCumulative: l.cumulative, sortOrder: i } });
      }
      return v.id;
    };
    ids.px1 = await voucher('2026-10-12', 'DA_GHI_SO', [{ quantity: '10', level: 2, allowed: '18', cumulative: '25', value: 1_000_000n }, { quantity: '3', level: 1, allowed: '100', cumulative: '101', value: 300_000n }]);
    ids.px2 = await voucher('2026-10-20', 'DA_GHI_SO', [{ quantity: '5', level: 2, allowed: '18', cumulative: '40', value: 600_000n }]);
    await voucher('2026-11-03', 'DA_GHI_SO', [{ quantity: '5', level: 2, allowed: '18', cumulative: '45', value: 600_000n }]);
    await voucher('2026-10-15', 'DA_GHI_SO', [{ quantity: '2', level: 1, allowed: '18', cumulative: '19', value: 200_000n }]);
    await voucher('2026-10-16', 'NHAP', [{ quantity: '9', level: 2, allowed: '18', cumulative: '60', value: 900_000n }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử M18 số 2: năm chỉ tiêu khớp số tính tay và bấm số ra đúng bản ghi gốc', async () => {
    const card0 = await post(board, '/chi-tieu/bo', { ...PERIOD, duAnId: projectId });
    const card = await put(board, `/chi-tieu/bo/${card0.id}/dong`, {
      dong: [
        { maChiTieu: 'GIA_TRI_THANH_TOAN_CHOT_KY', trongSoPhanVan: 2000, bac: [band(30_000_000, '10'), band(0, '2')] },
        { maChiTieu: 'VUOT_DINH_MUC', trongSoPhanVan: 2000, bac: [band(0, '10'), band(2, '5'), band(5, '1')] },
        { maChiTieu: 'TIEN_DO_CHENH', trongSoPhanVan: 2000, bac: [band(0, '10'), band(-10_000, '1')] },
        { maChiTieu: 'CHI_PHI_THUC_HIEN', trongSoPhanVan: 2000, bac: [band(10_000, '10')] },
        { maChiTieu: 'NO_QUA_HAN', trongSoPhanVan: 2000, bac: [band(0, '10'), band(100_000_000, '3')] },
      ],
    });
    ids.card = card.id;
    expect(lineOf(card, 'GIA_TRI_THANH_TOAN_CHOT_KY').giaTri).toBe('36000000'); // (50.000.000 + 10.000.000) × 60%
    expect(lineOf(card, 'VUOT_DINH_MUC').giaTri).toBe('2'); // PX1, PX2
    expect(lineOf(card, 'TIEN_DO_CHENH').giaTri).toBe('-7000'); // 30% − 100%
    expect(lineOf(card, 'CHI_PHI_THUC_HIEN').giaTri).toBe('4000'); // 8.000.000 / 20.000.000
    expect(lineOf(card, 'NO_QUA_HAN').giaTri).toBe('30000000'); // kỳ 1: 50.000.000 × 60%

    const recs = async (user: TestUser, code: string) => get(user, `/chi-tieu/bo/${card.id}/dong/${lineOf(card, code).id}/ban-ghi`) as Promise<{ banGhi: RecordView[]; ghiChu: string | null }>;
    const closed = await recs(board, 'GIA_TRI_THANH_TOAN_CHOT_KY');
    expect(closed.banGhi.map((r) => [r.id, r.giaTri, r.ngay, r.duongDan])).toEqual([
      [ids.p2, '6000000', '2026-10-01', `thanh-toan/${ids.p2}`],
      [ids.p1, '30000000', '2026-10-25', `thanh-toan/${ids.p1}`],
    ]);
    const over = await recs(board, 'VUOT_DINH_MUC');
    expect(over.banGhi.map((r) => [r.loai, r.id, r.giaTri, r.duongDan])).toEqual([
      ['PHIEU_XUAT', ids.px1, '700000', `phieu-kho/${ids.px1}`],
      ['PHIEU_XUAT', ids.px2, '600000', `phieu-kho/${ids.px2}`],
    ]);
    expect(over.ghiChu).toBe('Giá trị vượt: 1.300.000 đồng.');
    expect(lineOf(card, 'VUOT_DINH_MUC').ghiChu).toBe('Giá trị vượt: 1.300.000 đồng.');
    expect((await recs(board, 'NO_QUA_HAN')).banGhi.map((r) => r.giaTri)).toEqual(['30000000']);
    expect((await recs(board, 'TIEN_DO_CHENH')).banGhi).toHaveLength(1);
    expect((await recs(board, 'CHI_PHI_THUC_HIEN')).banGhi[0].giaTri).toBe('4000');
  });

  it('che tiền: chỉ huy trưởng không có quyền xem tiền thấy null ở chỉ tiêu tiền; người không có quyền xem giá kho không thấy giá trị vượt nhưng vẫn thấy số phiếu', async () => {
    const card = await get(chief, `/chi-tieu/bo/${ids.card}`);
    expect(lineOf(card, 'GIA_TRI_THANH_TOAN_CHOT_KY')).toMatchObject({ giaTri: null, biChe: true });
    expect(lineOf(card, 'VUOT_DINH_MUC')).toMatchObject({ giaTri: '2', biChe: false });
    const over = await get(chief, `/chi-tieu/bo/${ids.card}/dong/${lineOf(card, 'VUOT_DINH_MUC').id}/ban-ghi`);
    expect(over.banGhi.map((r: RecordView) => r.giaTri)).toEqual([null, null]);
    expect(over.ghiChu).toBe('Giá trị vượt bị che (cần quyền xem giá kho).');
    expect(lineOf(card, 'VUOT_DINH_MUC').ghiChu).toBe('Giá trị vượt bị che (cần quyền xem giá kho).'); // điểm chấm bằng quyền đầy đủ nhưng ghi chú che theo người xem
    const closed = await get(chief, `/chi-tieu/bo/${ids.card}/dong/${lineOf(card, 'GIA_TRI_THANH_TOAN_CHOT_KY').id}/ban-ghi`);
    expect(closed.banGhi.every((r: RecordView) => r.giaTri === null)).toBe(true);
  });
});

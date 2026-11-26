// M4-1 (docs/43): kỳ thanh toán — lập kỳ, dòng kỳ theo loại giá, lũy kế.
// Mục 6: bài 1 (kỳ 1 và kỳ 2 nối lũy kế đúng; thành tiền từng dòng rồi cộng), bài 4 (PL-03, TC-PL-009: phần trọn gói không đòi
// khối lượng chi tiết), bài 10 (giá trị lớn và làm tròn: tổng dòng bằng tổng kỳ đến từng đồng), phần xem của bài 9 (chỉ huy
// trưởng không thấy đơn giá giao thầu). Tổng hợp kỳ, tạm ứng, giữ lại, trần, chốt (bài 2, 3, 5, 6, 7): việc M4-2. Xuất Excel (bài 8, 9): M4-3.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { basisOf, computeLines, defaultInputs, formatBp, previousTotals, type BoqForPayment } from '../../app/server/src/payments/payment-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n; // 1 đơn vị khối lượng
const HALF_UP = { mode: 'HALF_UP', unit: 1n } as const;

describe('M4-1: hàm thuần', () => {
  const boq: BoqForPayment[] = [
    { lineKey: 'a', priceType: 'DON_GIA_CO_DINH', description: 'Bê tông thân trụ', quantity: 800n * Q, unitPrice: 2_500_000n, lineValue: 2_000_000_000n },
    { lineKey: 'b', priceType: 'DON_GIA_DIEU_CHINH', description: 'Cốt thép', quantity: 300n * Q, unitPrice: 1_234_567n, lineValue: 370_370_100n },
    { lineKey: 't', priceType: 'TRON_GOI', description: 'Lán trại, đường công vụ', quantity: 1n * Q, unitPrice: 1_000_000_001n, lineValue: 1_000_000_001n },
    { lineKey: 'g', priceType: 'THEO_THOI_GIAN', description: 'Chuyên gia giám sát', quantity: 100n * Q, unitPrice: 3_333_333n, lineValue: 333_333_300n },
  ];
  const accepted = new Map([['a', 150n * Q], ['b', 205_005n], ['g', 10n * Q]]);

  it('PL-03 (TC-PL-009), M4 bài 4 (phần tính): phần trọn gói tính theo tỷ lệ hoàn thành lũy kế, không đòi và không nhận khối lượng chi tiết', () => {
    expect(basisOf('TRON_GOI')).toBe('TY_LE');
    expect(['DON_GIA_CO_DINH', 'DON_GIA_DIEU_CHINH', 'THEO_THOI_GIAN'].map((p) => basisOf(p as 'TRON_GOI'))).toEqual(['KHOI_LUONG', 'KHOI_LUONG', 'KHOI_LUONG']);
    // Không cần nghiệm thu theo khối lượng, không cần khối lượng: chỉ tỷ lệ lũy kế.
    const ok = computeLines(boq, new Map(), new Map(), [{ lineKey: 't', percentBp: 3_333 }], HALF_UP);
    expect(ok.errors).toEqual([]);
    expect(ok.lines).toEqual([{ lineKey: 't', basis: 'TY_LE', unitPrice: 1_000_000_001n, quantity: 0n, percentBp: 3_333, amount: 333_300_000n }]); // 1.000.000.001 × 33,33% = 333.300.000,3333
    expect(computeLines(boq, new Map(), new Map(), [{ lineKey: 't', quantity: 5_000n }], HALF_UP).errors).toEqual(['Dòng "Lán trại, đường công vụ": phần trọn gói thanh toán theo tỷ lệ hoàn thành, không nhập khối lượng chi tiết.']);
    expect(computeLines(boq, new Map(), new Map(), [{ lineKey: 't', percentBp: 10_001 }], HALF_UP).errors).toHaveLength(1);
    expect(computeLines(boq, new Map(), accepted, [{ lineKey: 'a', percentBp: 5_000 }], HALF_UP).errors).toEqual(['Dòng "Bê tông thân trụ": phần theo đơn giá thanh toán theo khối lượng, không nhập tỷ lệ.']);
  });

  it('phần trọn gói qua nhiều kỳ: làm tròn một lần trên lũy kế nên cộng các kỳ đúng bằng lũy kế, ở 100% đúng bằng giá trị dòng đến từng đồng', () => {
    const steps = [3_333, 6_667, 9_999, 10_000];
    const prior: { lineKey: string; periodNo: number; quantity: bigint; percentBp: number | null; amount: bigint }[] = [];
    steps.forEach((bp, i) => {
      const result = computeLines(boq, previousTotals(prior), new Map(), [{ lineKey: 't', percentBp: bp }], HALF_UP);
      expect(result.errors).toEqual([]);
      prior.push({ lineKey: 't', periodNo: i + 1, quantity: 0n, percentBp: bp, amount: result.lines[0].amount });
    });
    // Lũy kế: 333.300.000 → 666.700.001 → 999.900.001 → 1.000.000.001; mỗi kỳ là hiệu của hai lũy kế liền nhau.
    expect(prior.map((p) => p.amount)).toEqual([333_300_000n, 333_400_001n, 333_200_000n, 100_000n]);
    expect(previousTotals(prior).get('t')).toMatchObject({ percentBp: 10_000, amount: 1_000_000_001n });
    // Tỷ lệ lũy kế không được bằng hoặc thấp hơn kỳ trước.
    expect(computeLines(boq, previousTotals(prior.slice(0, 2)), new Map(), [{ lineKey: 't', percentBp: 6_667 }], HALF_UP).errors).toEqual(['Dòng "Lán trại, đường công vụ": tỷ lệ hoàn thành lũy kế 66,67% phải lớn hơn tỷ lệ đến hết kỳ trước 66,67%.']);
    expect(formatBp(1_250)).toBe('12,5%');
    expect(formatBp(10_000)).toBe('100%');
  });

  it('M4 bài 1 (phần tính): mặc định kỳ này = đã nghiệm thu chưa thanh toán; sửa được trong giới hạn đó; thành tiền từng dòng rồi cộng', () => {
    const previous = previousTotals([{ lineKey: 'a', periodNo: 1, quantity: 100n * Q, percentBp: null, amount: 250_000_000n }]);
    expect(defaultInputs(boq, previous, accepted)).toEqual([{ lineKey: 'a', quantity: 50n * Q }, { lineKey: 'b', quantity: 205_005n }, { lineKey: 'g', quantity: 10n * Q }]); // dòng trọn gói không tự điền
    const result = computeLines(boq, previous, accepted, defaultInputs(boq, previous, accepted), HALF_UP);
    expect(result.errors).toEqual([]);
    // b: 20,5005 × 1.234.567 = 25.309.240,7... → 25.309.241 ; g: 10 × 3.333.333
    expect(result.lines.map((l) => l.amount)).toEqual([125_000_000n, 25_309_241n, 33_333_330n]);
    expect(computeLines(boq, previous, accepted, [{ lineKey: 'a', quantity: 500_001n }], HALF_UP).errors).toEqual(['Dòng "Bê tông thân trụ": lũy kế thanh toán 150.0001 vượt lũy kế đã nghiệm thu 150.0000.']);
    expect(computeLines(boq, previous, accepted, [{ lineKey: 'a', quantity: 0n }], HALF_UP).errors).toHaveLength(1);
    expect(computeLines(boq, previous, accepted, [{ lineKey: 'a', quantity: Q }, { lineKey: 'a', quantity: Q }], HALF_UP).errors).toEqual(['Dòng "Bê tông thân trụ": mỗi dòng BOQ chỉ ghi một lần trong một kỳ.']);
    expect(computeLines(boq, previous, accepted, [{ lineKey: 'x', quantity: Q }], HALF_UP).errors).toEqual(['Có dòng không thuộc phiên bản hợp đồng áp dụng cho kỳ này.']);
  });

  it('M4 bài 10 (phần tính): giá trị lớn và làm tròn — tổng các dòng bằng tổng kỳ đến từng đồng, theo quy tắc làm tròn của hợp đồng', () => {
    const big: BoqForPayment[] = Array.from({ length: 200 }, (_, i) => ({ lineKey: `l${i}`, priceType: 'DON_GIA_CO_DINH', description: `Dòng ${i}`, quantity: 10_000_000n * Q, unitPrice: 987_654_321n + BigInt(i) * 7n, lineValue: 0n }));
    const inputs = big.map((b, i) => ({ lineKey: b.lineKey, quantity: 1_234_567_891n + BigInt(i) * 3_333n })); // 123.456,7891 + …
    const limit = new Map(inputs.map((l) => [l.lineKey, l.quantity]));
    for (const rule of [HALF_UP, { mode: 'DOWN', unit: 1n }, { mode: 'HALF_UP', unit: 1000n }] as const) {
      const { lines, errors } = computeLines(big, new Map(), limit, inputs, rule);
      expect(errors).toEqual([]);
      // Tính lại từng dòng bằng phép chia số nguyên độc lập rồi cộng.
      const expected = inputs.map((l, i) => {
        const exact = l.quantity * big[i].unitPrice;
        const d = Q * rule.unit;
        const q = exact / d;
        const r = exact % d;
        return (rule.mode === 'HALF_UP' && 2n * r >= d ? q + 1n : q) * rule.unit;
      });
      expect(lines.map((l) => l.amount)).toEqual(expected);
      const total = lines.reduce((sum, l) => sum + l.amount, 0n);
      expect(total).toBe(expected.reduce((a, b) => a + b, 0n));
      expect(total > 24_000_000_000_000_000n).toBe(true); // ~2,4 × 10^16 đồng, vượt giới hạn số nguyên an toàn của số thực 9.007.199.254.740.991
      if (rule.unit === 1000n) expect(lines.every((l) => l.amount % 1000n === 0n)).toBe(true);
    }
    expect(computeLines(big.slice(0, 1), new Map(), limit, inputs.slice(0, 1), HALF_UP).lines[0].amount).toBe(121_932_631_211_401n); // 123.456,7891 × 987.654.321 = 121.932.631.211.400,7011
  });
});

describe.skipIf(!hasDatabase)('M4-1: kỳ thanh toán (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let subContractId: string;
  let lineA: string;
  let lineB: string;
  let lineLump: string;
  let subLine: string;
  let counter = 0;

  /** Biên bản nghiệm thu đã ký, đạt (dự án cấu hình chỉ cần chỉ huy trưởng ký để dựng dữ liệu nhanh). */
  const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[], ketLuan = 'DAT') => {
    const record = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-TT-${++counter}`, ngay, viTri: 'Trụ T2', ketLuan, tonTai: ketLuan === 'DAT' ? null : 'Tồn tại giả lập', dong }).expect(201);
    await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.body.id}/trinh-ky`).expect(201);
    expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.body.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
  };
  const rowOf = (body: { dong: { lineKey: string }[] }, lineKey: string) => body.dong.find((r) => r.lineKey === lineKey) as unknown as Record<string, unknown>;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (thanh toán)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (thanh toán)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (thanh toán)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (thanh toán)', ['THAU_PHU']);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-TT-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }, { ma: 'P2', ten: 'Hạng mục chung', loaiGia: 'TRON_GOI', thuTu: 2 }],
    });
    contractId = main.id;
    const add = async (versionId: string, body: Record<string, unknown>) => (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, body).expect(201)).body.lineKey as string;
    const [p1, p2] = [main.parts.find((p) => p.code === 'P1')!, main.parts.find((p) => p.code === 'P2')!];
    lineA = await add(main.versions[0].id, { phanId: p1.id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' });
    lineB = await add(main.versions[0].id, { phanId: p1.id, noiDung: 'Cốt thép thân trụ', donVi: 'tấn', khoiLuong: '300', donGia: '1234567' });
    lineLump = await add(main.versions[0].id, { phanId: p2.id, noiDung: 'Lán trại, đường công vụ', donVi: 'trọn gói', khoiLuong: '1', donGia: '1000000001' });
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    // Hợp đồng giao thầu: 200 m3 bê tông thân trụ với đơn giá giao thầu 2.100.000.
    const sub = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'GIAO_THAU', so: 'HĐTP-TT-01', ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '420000000', hopDongChaId: main.id,
      phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    subContractId = sub.id;
    subLine = await add(sub.versions[0].id, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '2100000', dongChaLineKey: lineA });
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);
    // Nghiệm thu tháng 9: A 100, B 20,5005. Một biên bản không đạt (A 7) không được tính.
    await accept(contractId, '2026-09-20', [{ dongBoqKey: lineA, khoiLuong: '100' }, { dongBoqKey: lineB, khoiLuong: '20.5005' }]);
    await accept(contractId, '2026-09-25', [{ dongBoqKey: lineA, khoiLuong: '7' }], 'KHONG_DAT');
    await accept(subContractId, '2026-09-20', [{ dongBoqKey: subLine, khoiLuong: '60' }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  let period1: string;
  let period2: string;

  it('M4 bài 1 (kỳ 1): lập kỳ lấy sẵn khối lượng đã nghiệm thu chưa thanh toán; thành tiền từng dòng rồi cộng; quyền lập', async () => {
    await api(t.app, chief).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(403);
    await api(t.app, engineer).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(403);
    await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-30', denNgay: '2026-09-01' }).expect(400);
    await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-07-01', denNgay: '2026-07-31' }).expect(409); // chưa có phiên bản hiệu lực
    const created = (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30', ghiChu: 'Kỳ đầu' }).expect(201)).body;
    period1 = created.id;
    expect(created).toMatchObject({ periodNo: 1, status: 'NHAP', note: 'Kỳ đầu', lockedAt: null, lamTron: { cach: 'HALF_UP', donVi: '1' } });
    expect(created.phienBan.id).toBe(created.contractVersionId);
    expect(rowOf(created, lineA)).toMatchObject({
      noiDung: 'Bê tông thân trụ C30', loaiGia: 'DON_GIA_CO_DINH', cachTinh: 'KHOI_LUONG', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '100.0000', // 7 không đạt không tính
      khoiLuongKyTruoc: '0.0000', khoiLuongKyNay: '100.0000', khoiLuongLuyKe: '100.0000', toiDaKyNay: '100.0000', unitPrice: '2500000', previousAmount: '0', amount: '250000000', cumulativeAmount: '250000000', coTrongKy: true,
    });
    // 20,5005 × 1.234.567 = 25.309.240,7… → làm tròn theo dòng 25.309.241
    expect(rowOf(created, lineB)).toMatchObject({ khoiLuongKyNay: '20.5005', amount: '25309241' });
    // Dòng trọn gói: không tự điền, không có khối lượng.
    expect(rowOf(created, lineLump)).toMatchObject({ loaiGia: 'TRON_GOI', cachTinh: 'TY_LE', khoiLuongKyNay: null, luyKeNghiemThu: null, tyLeKyTruoc: 0, tyLeLuyKe: 0, lineValue: '1000000001', amount: '0', coTrongKy: false });
    expect(created.tong).toMatchObject({ giaTriKyNay: '275309241', luyKeKyTruoc: '0', luyKeDenKyNay: '275309241' });
    expect(created.tong.theoPhan.map((p: { ma: string; giaTriKyNay: string }) => [p.ma, p.giaTriKyNay])).toEqual([['P1', '275309241'], ['P2', '0']]);
    expect(await t.prisma.paymentLine.count({ where: { periodId: period1 } })).toBe(2);

    // Sửa trong giới hạn đã nghiệm thu: A 80 (còn 20 để kỳ sau), B giữ nguyên. Vượt nghiệm thu thì bị từ chối, không đổi dữ liệu.
    const over = await api(t.app, editor).put(`/thanh-toan/ky/${period1}`, { dong: [{ dongBoqKey: lineA, khoiLuong: '100.0001' }] }).expect(400);
    expect(over.body.chiTiet).toEqual(['Dòng "Bê tông thân trụ C30": lũy kế thanh toán 100.0001 vượt lũy kế đã nghiệm thu 100.0000.']);
    await api(t.app, editor).put(`/thanh-toan/ky/${period1}`, { dong: [{ dongBoqKey: lineA, khoiLuong: 80 as unknown as string }] }).expect(400); // không nhận số thực
    await api(t.app, chief).put(`/thanh-toan/ky/${period1}`, { dong: [] }).expect(403);
    const saved = (await api(t.app, editor).put(`/thanh-toan/ky/${period1}`, { dong: [{ dongBoqKey: lineA, khoiLuong: '80' }, { dongBoqKey: lineB, khoiLuong: '20.5005' }] }).expect(200)).body;
    expect(rowOf(saved, lineA)).toMatchObject({ khoiLuongKyNay: '80.0000', amount: '200000000', toiDaKyNay: '100.0000' });
    expect(saved.tong.giaTriKyNay).toBe('225309241');
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'PaymentPeriod', entityId: period1 }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['TAO', 'SUA']);
  });

  it('M4 bài 1 (kỳ 2): kỳ 2 nối lũy kế đúng với kỳ 1; kỳ sau phải bắt đầu sau kỳ trước; chỉ sửa, xóa được kỳ mới nhất', async () => {
    await accept(contractId, '2026-10-15', [{ dongBoqKey: lineA, khoiLuong: '50' }]);
    await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-30', denNgay: '2026-10-31' }).expect(400); // chồng lên kỳ 1
    const second = (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' }).expect(201)).body;
    period2 = second.id;
    // A: nghiệm thu lũy kế 150, kỳ 1 đã tính 80 → kỳ 2 mặc định 70 (20 còn lại của tháng 9 + 50 tháng 10). B: đã tính hết.
    expect(second.periodNo).toBe(2);
    expect(rowOf(second, lineA)).toMatchObject({ luyKeNghiemThu: '150.0000', khoiLuongKyTruoc: '80.0000', khoiLuongKyNay: '70.0000', khoiLuongLuyKe: '150.0000', previousAmount: '200000000', amount: '175000000', cumulativeAmount: '375000000' });
    expect(rowOf(second, lineB)).toMatchObject({ khoiLuongKyTruoc: '20.5005', khoiLuongKyNay: '0.0000', khoiLuongLuyKe: '20.5005', toiDaKyNay: '0.0000', previousAmount: '25309241', amount: '0', cumulativeAmount: '25309241', coTrongKy: false });
    expect(second.tong).toMatchObject({ giaTriKyNay: '175000000', luyKeKyTruoc: '225309241', luyKeDenKyNay: '400309241' });
    // Tổng kỳ = cộng từng dòng; lũy kế đến kỳ này = lũy kế kỳ trước + kỳ này, đến từng đồng.
    const sum = (key: string) => (second.dong as Record<string, string>[]).reduce((total, r) => total + BigInt(r[key]), 0n).toString();
    expect([sum('amount'), sum('previousAmount'), sum('cumulativeAmount')]).toEqual([second.tong.giaTriKyNay, second.tong.luyKeKyTruoc, second.tong.luyKeDenKyNay]);

    // Kỳ 1 không còn là kỳ mới nhất: không sửa, không xóa.
    expect((await api(t.app, editor).put(`/thanh-toan/ky/${period1}`, { dong: [] }).expect(409)).body.message).toContain('chỉ sửa, xóa được kỳ mới nhất');
    await api(t.app, editor).delete(`/thanh-toan/ky/${period1}`).expect(409);
    // Kỳ 2 không tính quá phần còn lại: 71 > 150 − 80.
    await api(t.app, editor).put(`/thanh-toan/ky/${period2}`, { dong: [{ dongBoqKey: lineA, khoiLuong: '71' }] }).expect(400);

    const list = (await api(t.app, director).get(`/hop-dong/${contractId}/thanh-toan/ky`).expect(200)).body;
    expect(list.map((p: Record<string, unknown>) => [p.periodNo, p.status, p.soDong, p.giaTriKyNay, p.luyKeDenKyNay])).toEqual([[1, 'NHAP', 2, '225309241', '225309241'], [2, 'NHAP', 1, '175000000', '400309241']]);
  });

  it('PL-03 (TC-PL-009), M4 bài 4: phần trọn gói thanh toán theo tỷ lệ hoàn thành lũy kế, không đòi khối lượng chi tiết', async () => {
    const lump = (tyLeLuyKe: number) => [{ dongBoqKey: lineA, khoiLuong: '70' }, { dongBoqKey: lineLump, tyLeLuyKe }];
    // Gửi khối lượng cho dòng trọn gói thì bị từ chối; chỉ cần tỷ lệ, không cần biên bản nghiệm thu theo khối lượng cho dòng này.
    const wrong = await api(t.app, editor).put(`/thanh-toan/ky/${period2}`, { dong: [{ dongBoqKey: lineLump, khoiLuong: '0.3' }] }).expect(400);
    expect(wrong.body.chiTiet).toEqual(['Dòng "Lán trại, đường công vụ": phần trọn gói thanh toán theo tỷ lệ hoàn thành, không nhập khối lượng chi tiết.']);
    await api(t.app, editor).put(`/thanh-toan/ky/${period2}`, { dong: lump(10_001) }).expect(400);
    await api(t.app, editor).put(`/thanh-toan/ky/${period2}`, { dong: [{ dongBoqKey: lineLump, tyLeLuyKe: 33.33 }] }).expect(400);
    const saved = (await api(t.app, editor).put(`/thanh-toan/ky/${period2}`, { dong: lump(3_333) }).expect(200)).body;
    // 1.000.000.001 × 33,33% = 333.300.000,33… → 333.300.000
    expect(rowOf(saved, lineLump)).toMatchObject({ cachTinh: 'TY_LE', khoiLuongKyNay: null, tyLeKyTruoc: 0, tyLeLuyKe: 3333, previousAmount: '0', amount: '333300000', cumulativeAmount: '333300000', coTrongKy: true });
    expect(saved.tong).toMatchObject({ giaTriKyNay: '508300000', luyKeDenKyNay: '733609241' });
    expect(saved.tong.theoPhan.map((p: Record<string, string>) => [p.ma, p.loaiGia, p.giaTriKyNay])).toEqual([['P1', 'DON_GIA_CO_DINH', '175000000'], ['P2', 'TRON_GOI', '333300000']]);
    expect(await t.prisma.paymentLine.findFirstOrThrow({ where: { periodId: period2, boqLineKey: lineLump } })).toMatchObject({ basis: 'TY_LE', percentBp: 3333, amount: 333_300_000n });

    // Kỳ 3: lên 100% → phần còn lại đúng bằng giá trị dòng trừ đã tính, đến từng đồng; tỷ lệ không được lùi.
    const third = (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-11-01', denNgay: '2026-11-20' }).expect(201)).body;
    expect(rowOf(third, lineLump)).toMatchObject({ tyLeKyTruoc: 3333, tyLeLuyKe: 3333, amount: '0', coTrongKy: false });
    expect(third.tong.giaTriKyNay).toBe('0'); // không còn khối lượng nghiệm thu chưa thanh toán
    await api(t.app, editor).put(`/thanh-toan/ky/${third.id}`, { dong: [{ dongBoqKey: lineLump, tyLeLuyKe: 3_333 }] }).expect(400);
    const full = (await api(t.app, editor).put(`/thanh-toan/ky/${third.id}`, { dong: [{ dongBoqKey: lineLump, tyLeLuyKe: 10_000 }] }).expect(200)).body;
    expect(rowOf(full, lineLump)).toMatchObject({ tyLeLuyKe: 10000, previousAmount: '333300000', amount: '666700001', cumulativeAmount: '1000000001' });
    // Xóa kỳ nháp mới nhất; sau đó kỳ 2 lại là kỳ mới nhất.
    await api(t.app, chief).delete(`/thanh-toan/ky/${third.id}`).expect(403);
    await api(t.app, editor).delete(`/thanh-toan/ky/${third.id}`).expect(200);
    await api(t.app, editor).get(`/thanh-toan/ky/${third.id}`).expect(404);
    await api(t.app, editor).put(`/thanh-toan/ky/${period2}`, { dong: lump(3_333) }).expect(200);
  });

  it('M4 bài 10: giá trị lớn và làm tròn theo quy tắc của hợp đồng — tổng dòng bằng tổng kỳ đến từng đồng', async () => {
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (số lớn)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, số lớn)', ['THANH_VIEN_LIEN_DANH'], true);
    const big = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-TT-LON', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '900000000000000000', lamTron: { cach: 'HALF_UP', donVi: '1000' },
      phan: [{ ma: 'P1', ten: 'Phần đường', loaiGia: 'DON_GIA_DIEU_CHINH' }],
    });
    const prices = ['987654321', '123456789', '999999999'];
    const quantities = ['123456.7891', '98765.4321', '0.0001'];
    const keys: string[] = [];
    for (const [i, donGia] of prices.entries()) keys.push((await api(t.app, editor).post(`/phien-ban/${big.versions[0].id}/boq`, { phanId: big.parts[0].id, noiDung: `Dòng số lớn ${i + 1}`, donVi: 'm3', khoiLuong: '10000000', donGia }).expect(201)).body.lineKey);
    await activateViaApi(t.app, editor, director, big.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await accept(big.id, '2026-09-20', keys.map((dongBoqKey, i) => ({ dongBoqKey, khoiLuong: quantities[i] })));
    const period = (await api(t.app, editor).post(`/hop-dong/${big.id}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body;
    expect(period.lamTron).toEqual({ cach: 'HALF_UP', donVi: '1000' });
    // 123.456,7891 × 987.654.321 = 121.932.631.211.400,7011 → làm tròn đến nghìn đồng: 121.932.631.211.000
    // 98.765,4321 × 123.456.789 = 12.193.263.111.263,5… → 12.193.263.111.000 ; 0,0001 × 999.999.999 = 99.999,9999 → 100.000
    expect(keys.map((k) => rowOf(period, k).amount)).toEqual(['121932631211000', '12193263111000', '100000']);
    expect(period.tong.giaTriKyNay).toBe('134125894422000');
    expect((period.dong as { amount: string }[]).reduce((sum, r) => sum + BigInt(r.amount), 0n).toString()).toBe(period.tong.giaTriKyNay);
    const stored = await t.prisma.paymentLine.findMany({ where: { periodId: period.id } });
    expect(stored.reduce((sum, l) => sum + l.amount, 0n).toString()).toBe(period.tong.giaTriKyNay);
  });

  it('M4 bài 9 (phần xem): kỳ của hợp đồng giao thầu — chỉ huy trưởng thấy khối lượng, không thấy đơn giá, thành tiền, số tổng; người có quyền thì thấy', async () => {
    const created = (await api(t.app, editor).post(`/hop-dong/${subContractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body;
    expect(rowOf(created, subLine)).toMatchObject({ isSubcontract: true, khoiLuongKyNay: '60.0000', unitPrice: '2100000', amount: '126000000', cumulativeAmount: '126000000', lineValue: '420000000' });
    expect(created.tong.giaTriKyNay).toBe('126000000');

    const seenByChief = (await api(t.app, chief).get(`/thanh-toan/ky/${created.id}`).expect(200)).body;
    expect(rowOf(seenByChief, subLine)).toMatchObject({ khoiLuongHopDong: '200.0000', khoiLuongKyNay: '60.0000', luyKeNghiemThu: '60.0000', unitPrice: null, amount: null, lineValue: null, previousAmount: null, cumulativeAmount: null, daCheDonGia: true });
    expect(seenByChief).toMatchObject({ tong: null, daCheDonGia: true });
    const listByChief = (await api(t.app, chief).get(`/hop-dong/${subContractId}/thanh-toan/ky`).expect(200)).body;
    expect(listByChief[0]).toMatchObject({ periodNo: 1, soDong: 1, giaTriKyNay: null, luyKeDenKyNay: null, daCheDonGia: true });
    expect(JSON.stringify([seenByChief, listByChief])).not.toMatch(/2100000|126000000|420000000/);
    // Kỳ của hợp đồng nhận thầu (với chủ đầu tư): chỉ huy trưởng xem được như BOQ của hợp đồng chính.
    expect((await api(t.app, chief).get(`/thanh-toan/ky/${period2}`).expect(200)).body.tong.giaTriKyNay).toBe('508300000');
    expect((await api(t.app, director).get(`/hop-dong/${subContractId}/thanh-toan/ky`).expect(200)).body[0]).toMatchObject({ giaTriKyNay: '126000000' });
  });

  it('phạm vi dự án: người ngoài dự án không thấy, không lập, không sửa kỳ thanh toán của dự án này', async () => {
    await api(t.app, outsider).get(`/hop-dong/${contractId}/thanh-toan/ky`).expect(404);
    await api(t.app, outsider).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-12-01', denNgay: '2026-12-31' }).expect(404);
    await api(t.app, outsider).get(`/thanh-toan/ky/${period2}`).expect(404);
    await api(t.app, outsider).put(`/thanh-toan/ky/${period2}`, { dong: [] }).expect(404);
    await api(t.app, outsider).delete(`/thanh-toan/ky/${period2}`).expect(404);
    await api(t.app).get(`/thanh-toan/ky/${period2}`).expect(401);
  });
});

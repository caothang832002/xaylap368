// M25-2b (docs/58 mục B.4 số 2; kiểm thử bắt buộc B.9 số 1): cột khối lượng theo ba thước đo (nhật ký, nghiệm thu, thanh toán chốt)
// cho báo cáo dựng sẵn "Sản lượng thi công tháng" (SAN_LUONG_THANG). Khối lượng lấy từ chính dữ kiện M21-3 (dòng nhật ký, dòng sự kiện
// nghiệm thu, dòng kỳ thanh toán), cộng theo dòng BOQ; hạng mục không cộng khối lượng; mọi số tiền của M21-3 giữ nguyên.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { groupedByMeasure, groupedQuantityByMeasure, type OutputFact } from '../../app/server/src/output/output-actual-calc.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import { mergeMonthlyRows, MONTHLY_OUTPUT_REPORT_CODE } from '../../app/server/src/reports/catalog/monthly-output.report.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const big = (v: unknown) => BigInt(v as string);
const Q = 10_000n;

describe('M25-2b: hàm thuần', () => {
  const fact = (measure: OutputFact['measure'], date: string, boq: string | null, amount: bigint, quantity: bigint | null): OutputFact => ({ measure, contractId: 'c', date, sourceId: `s-${date}`, wbsNodeId: 'w', boqLineKey: boq, amount, quantity });

  it('B.9 số 1: khối lượng cộng theo dòng BOQ và thước đo, trong khoảng ngày; dữ kiện không có khối lượng (phần chung, kỳ theo tỷ lệ) không cộng; không chia liên danh', () => {
    const facts = [
      fact('NHAT_KY', '2026-03-05', 'b1', 5_000_000n, 2n * Q),
      fact('NHAT_KY', '2026-03-20', 'b1', 1_250_000n, Q / 2n),
      fact('NHAT_KY', '2026-02-10', 'b1', 2_500_000n, Q),
      fact('NGHIEM_THU', '2026-03-25', 'b1', 6_000_000n, 24n * Q / 10n),
      fact('THANH_TOAN_CHOT', '2026-03-28', 'b2', 1_000_000n, null),
      fact('THANH_TOAN_CHOT', '2026-03-28', null, 200_000n, null),
    ];
    const qty = groupedQuantityByMeasure(facts.filter((f) => f.boqLineKey), '2026-03-01', '2026-03-31', (f) => f.boqLineKey!);
    expect(qty.get('b1')).toEqual({ NHAT_KY: 25n * Q / 10n, NGHIEM_THU: 24n * Q / 10n, THANH_TOAN_CHOT: 0n });
    expect(qty.has('b2')).toBe(false);
    // Tiền vẫn đi qua hàm cũ, không đổi: chia liên danh 50% chỉ áp cho tiền.
    const half = (a: bigint) => a / 2n;
    expect(groupedByMeasure(facts, '2026-03-01', '2026-03-31', (f) => f.boqLineKey ?? '', half).get('b1')!.NHAT_KY).toBe(3_125_000n);
    expect(qty.get('b1')!.NHAT_KY).toBe(25n * Q / 10n);
  });

  it('ghép dòng: dòng BOQ mang khối lượng và đơn vị của tháng và lũy kế năm; dòng hạng mục không có khối lượng', () => {
    const v = (nhatKy: bigint) => ({ keHoach: 0n, nhatKy, nghiemThu: 0n, thanhToan: 0n });
    const boq = (nk: string) => ({ dongBoqKey: 'b1', ma: 'BT', noiDung: 'Bê tông', donVi: 'm3', ...v(1n), khoiLuongNhatKy: nk, khoiLuongNghiemThu: '0.0000', khoiLuongThanhToan: '0.0000' });
    const month = { bangHangMuc: { dong: [{ hangMucId: 'w1', ma: 'HM-1', ten: 'Mố', ...v(1n), tyLeHoanThanhPhanVan: null, dongBoq: [boq('2.5000')] }] } };
    const ytd = { bangHangMuc: { dong: [{ hangMucId: 'w1', ma: 'HM-1', ten: 'Mố', ...v(1n), tyLeHoanThanhPhanVan: null, dongBoq: [boq('3.5000')] }] } };
    const rows = mergeMonthlyRows(month as never, ytd as never);
    expect(rows[0]).toMatchObject({ loai: 'HANG_MUC', monthQty: null, ytdQty: null, donVi: null });
    expect(rows[1]).toMatchObject({ loai: 'DONG_BOQ', donVi: 'm3', monthQty: { nhatKy: '2.5000' }, ytdQty: { nhatKy: '3.5000' } });
  });

  it('cột khối lượng không phải tiền: không che, không cộng dòng tổng, có liên kết nguồn', () => {
    const cols = findReport(MONTHLY_OUTPUT_REPORT_CODE)!.cot.filter((c) => c.kieu === 'khoiLuong');
    expect(cols.map((c) => c.ma)).toEqual(['klNhatKyThang', 'klNghiemThuThang', 'klThanhToanThang', 'klNhatKyLuyKe', 'klNghiemThuLuyKe', 'klThanhToanLuyKe']);
    expect(cols.every((c) => !c.quyenXem && !c.coTong && c.coNguon)).toBe(true);
  });
});

interface RunResult {
  cot: { ma: string }[];
  dong: { key: string; o: Record<string, unknown>; nguon: Record<string, { duongDanApi: string }> }[];
  tong: Record<string, unknown>;
  ghiChu: string[];
}
interface SourceResult { tongSoLuong: string | null; tongGiaTri: string | null; tongSoBanGhi: number; banGhi: { soLuong: string | null; giaTri: string | null; loai: string }[] }

describe.skipIf(!hasDatabase)('M25-2b: cột khối lượng qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let director: TestUser;
  let engineer: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let bt01: string;
  let ct01: string;
  let wbs1Id: string;
  const P1 = 2_500_000n;

  async function diary(date: string, q: string) {
    const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt01, quantity: q, wbsNodeId: wbs1Id, description: 'Công việc giả lập', sortOrder: 0 } });
  }

  const run = async (user: TestUser) => (await api(t.app, user).get(`/bao-cao/${MONTHLY_OUTPUT_REPORT_CODE}?projectId=${projectId}&thang=2026-03`).expect(200)).body as RunResult;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M25-2b');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M25-2b', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M25-2b', ['THANH_VIEN_LIEN_DANH'], true);
    wbs1Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Mố cầu M1', sortOrder: 1 } })).id;
    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M25-2b'), ngayKy: '2026-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '300000000',
      phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const line = async (maHieu: string, donVi: string, khoiLuong: string, donGia: bigint) => ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu, noiDung: `Công việc ${maHieu}`, donVi, khoiLuong, donGia: donGia.toString(), hangMucId: wbs1Id,
    }).expect(201)).body as { lineKey: string }).lineKey;
    bt01 = await line('BT-01', 'm3', '100', P1);
    ct01 = await line('CT-01', 'tấn', '10', 5_000_000n);
    await activateVersion(t.prisma, contract.versions[0].id, '2026-01-01');

    await diary('2026-02-10', '1');
    await diary('2026-03-05', '2');
    await diary('2026-03-20', '0.5');
    await t.prisma.acceptanceEvent.create({ data: { projectId, contractId: contract.id, recordId: crypto.randomUUID(), acceptedDate: day('2026-03-25'), amount: 6_000_000n, lines: [{ lineKey: bt01, quantity: '2.4000', unitPrice: P1.toString(), amount: '6000000', missingFromVersion: false }] } });
    // Kỳ thanh toán chốt 28/03 (giờ Việt Nam): BT-01 theo khối lượng 1,5 m3; CT-01 theo tỷ lệ % (không có khối lượng); phát sinh 200.000 vào "chung".
    const p = await t.prisma.paymentPeriod.create({
      data: { projectId, contractId: contract.id, periodNo: 1, fromDate: day('2026-03-01'), toDate: day('2026-03-31'), status: 'DA_CHOT', lockedAt: new Date('2026-03-28T03:00:00.000Z'), variationAmount: 200_000n, variationBasis: 'Văn bản duyệt phát sinh giả lập', contractVersionId: contract.versions[0].id },
    });
    await t.prisma.paymentLine.create({ data: { projectId, periodId: p.id, contractId: contract.id, partId: contract.parts[0].id, boqLineKey: bt01, basis: 'KHOI_LUONG', isSubcontract: false, unitPrice: P1, quantity: '1.5', amount: 3_750_000n } });
    await t.prisma.paymentLine.create({ data: { projectId, periodId: p.id, contractId: contract.id, partId: contract.parts[0].id, boqLineKey: ct01, basis: 'TY_LE', isSubcontract: false, unitPrice: 5_000_000n, quantity: '0', percentBp: 200, amount: 1_000_000n, sortOrder: 1 } });
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('B.9 số 1: khối lượng dòng BOQ theo ba thước đo đúng nguồn; tiền không đổi và tổng vẫn bằng số tháng của API M21-3', async () => {
    const r = await run(director);
    const m21 = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/thuc-hien?nam=2026&thang=3`).expect(200)).body as {
      thang: { thang: number; nhatKy: string; nghiemThu: string; thanhToan: string }[];
      bangHangMuc: { dong: { hangMucId: string | null; dongBoq: { dongBoqKey: string; nhatKy: string; donVi: string | null; khoiLuongNhatKy: string; khoiLuongNghiemThu: string; khoiLuongThanhToan: string }[] }[] };
    };
    const bt = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${bt01}`)!;
    expect(bt.o).toMatchObject({ donVi: 'm3', klNhatKyThang: '2.5000', klNghiemThuThang: '2.4000', klThanhToanThang: '1.5000', klNhatKyLuyKe: '3.5000', klNghiemThuLuyKe: '2.4000', klThanhToanLuyKe: '1.5000' });
    // Tiền giữ nguyên như M25-2 / M21-3.
    expect(big(bt.o.nhatKyThang)).toBe(25n * P1 / 10n);
    expect(big(bt.o.thanhToanThang)).toBe(3_750_000n);
    const m21Boq = m21.bangHangMuc.dong.find((d) => d.hangMucId === wbs1Id)!.dongBoq.find((b) => b.dongBoqKey === bt01)!;
    expect(m21Boq).toMatchObject({ donVi: 'm3', khoiLuongNhatKy: '2.5000', khoiLuongNghiemThu: '2.4000', khoiLuongThanhToan: '1.5000' });
    expect(big(m21Boq.nhatKy)).toBe(big(bt.o.nhatKyThang));
    const march = m21.thang.find((x) => x.thang === 3)!;
    expect(big(r.tong.thanhToanThang)).toBe(big(march.thanhToan));
    expect(big(march.thanhToan)).toBe(4_950_000n);
    // Kỳ theo tỷ lệ: có tiền, không có khối lượng.
    const ct = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${ct01}`)!;
    expect(ct.o).toMatchObject({ donVi: 'tấn', klThanhToanThang: '0.0000' });
    expect(big(ct.o.thanhToanThang)).toBe(1_000_000n);
    expect(ct.nguon.klThanhToanThang).toBeUndefined();
    // Hạng mục không cộng khối lượng; dòng tổng không có cột khối lượng.
    const hm = r.dong.find((d) => d.key === `HM:${wbs1Id}`)!;
    expect(hm.o.klNhatKyThang).toBeNull();
    expect(Object.keys(r.tong).some((k) => k.startsWith('kl'))).toBe(false);
    expect(r.ghiChu.join(' ')).toContain('không chia liên danh');
  });

  it('B.9 số 2: nguồn của ô khối lượng là đúng các nhật ký cộng nên ô, có khối lượng từng bản ghi', async () => {
    const r = await run(director);
    const bt = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${bt01}`)!;
    const src = (await api(t.app, director).get(bt.nguon.klNhatKyThang!.duongDanApi).expect(200)).body as SourceResult;
    expect(src.tongSoBanGhi).toBe(2);
    expect(src.tongSoLuong).toBe('2.5000');
    expect(src.banGhi.map((b) => b.soLuong)).toEqual(['2.0000', '0.5000']);
    expect(big(src.tongGiaTri)).toBe(big(bt.o.nhatKyThang));
    const pay = (await api(t.app, director).get(bt.nguon.klThanhToanThang!.duongDanApi).expect(200)).body as SourceResult;
    expect(pay).toMatchObject({ tongSoBanGhi: 1, tongSoLuong: '1.5000' });
    expect(pay.banGhi[0]!.loai).toBe('KY_THANH_TOAN');
    await api(t.app, director).get(`/bao-cao/${MONTHLY_OUTPUT_REPORT_CODE}/nguon?projectId=${projectId}&thang=2026-03&dongKey=HM:${wbs1Id}&cot=klNhatKyThang`).expect(400);
  });

  it('che: người không có SAN_LUONG_XEM vẫn thấy khối lượng và nguồn khối lượng nhưng không thấy giá trị', async () => {
    const r = await run(engineer);
    expect(r.cot.map((c) => c.ma)).toContain('klNhatKyThang');
    expect(r.cot.map((c) => c.ma)).not.toContain('nhatKyThang');
    const bt = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${bt01}`)!;
    expect(bt.o.klNhatKyThang).toBe('2.5000');
    expect(bt.o.nhatKyThang).toBeUndefined();
    const src = (await api(t.app, engineer).get(bt.nguon.klNhatKyThang!.duongDanApi).expect(200)).body as SourceResult;
    expect(src.tongSoLuong).toBe('2.5000');
    expect(src.tongGiaTri).toBeNull();
    expect(src.banGhi.every((b) => b.giaTri === null)).toBe(true);
  });

  it('xuất Excel có cột khối lượng chạy được', async () => {
    const res = await api(t.app, director)
      .get(`/bao-cao/${MONTHLY_OUTPUT_REPORT_CODE}/xuat-excel?projectId=${projectId}&thang=2026-03`)
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (c: Buffer) => chunks.push(c));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
  });
});

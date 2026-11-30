// M17-2b (docs/51 mục M17.4 "Chuyển trúng thành dự án", mục 9.19; BID-03; kiểm thử M17 số 3 — phần BOQ, dự toán): chuyển gói trúng thành
// dự án dựng BOQ phiên bản gốc nháp và dự toán nội bộ nháp (M12) đúng số của giá dự thầu phương án đã nộp; hồ sơ dự thầu gốc không đổi;
// gửi lại lệnh không tạo thêm. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BID_CONFIG } from '../../app/server/src/bidding/bid-calc.js';
import { contractUnitPrice, handoverPlan } from '../../app/server/src/bidding/bid-handover-calc.js';
import { estimateTotals, parseScaled, priceKey, type LineInput } from '../../app/server/src/bidding/estimate-calc.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const N = (s: string) => parseScaled(s, 6)!;
const Q = (s: string) => parseScaled(s, 4)!;
const RATES = { overheadBp: 650, contingencyBp: 500, profitBp: 300, vatEnabled: true, vatRateBp: 1000 };
const LINES_PURE: LineInput[] = [
  {
    code: 'L1',
    quantity: Q('12.5'),
    costs: [
      { kind: 'VAT_LIEU', objectKey: 'THEP', norm: N('1.025'), unitPrice: null, priceSource: 'BANG_GIA_PHUONG_AN' },
      { kind: 'NHAN_CONG', objectKey: 'NHOM_4', norm: N('2.35'), unitPrice: 350_000n, priceSource: 'NHAP_TAY' },
      { kind: 'MAY', objectKey: 'CAU_25T', norm: N('0.125'), unitPrice: 1_234_567n, priceSource: 'NHAP_TAY' },
    ],
  },
  { code: 'L2', quantity: Q('3.3333'), costs: [{ kind: 'KHAC', objectKey: 'KHAC', norm: N('1'), unitPrice: 1_000_001n, priceSource: 'NHAP_TAY' }] },
];
const SHEET = new Map([[priceKey('VAT_LIEU', 'THEP'), 18_500n]]);

describe('M17-2b: hàm thuần dựng BOQ và dự toán từ giá dự thầu', () => {
  it('M17 số 3 (phần BOQ, dự toán): đơn giá BOQ = trực tiếp + chung + dự phòng + lợi nhuận làm tròn theo dòng; dự toán theo loại → khoản mục, cộng đúng chi phí trực tiếp', () => {
    // 995.783 × 14,5% = 144.388,535 → 144.389; 1.000.001 × 14,5% = 145.000,145 → 145.000.
    expect(contractUnitPrice(995_783n, RATES)).toBe(1_140_172n);
    expect(contractUnitPrice(1_000_001n, RATES)).toBe(1_145_001n);
    expect(contractUnitPrice(500n, { overheadBp: null, contingencyBp: null, profitBp: null, vatEnabled: false, vatRateBp: null })).toBe(500n);

    const totals = estimateTotals(LINES_PURE, SHEET, RATES);
    const plan = handoverPlan(
      [
        { code: 'L1', content: 'Bê tông cốt thép dầm (giả lập)', unit: 'm3', quantity: Q('12.5'), wbsName: 'Kết cấu nhịp' },
        { code: 'L2', content: 'Hạng mục khác (giả lập)', unit: 'trọn gói', quantity: Q('3.3333'), wbsName: null },
      ],
      totals,
      RATES,
      DEFAULT_BID_CONFIG.khoanMucTheoLoai,
    );
    // 12,5 × 1.140.172 = 14.252.150; 3,3333 × 1.145.001 = 3.816.631,8333 → 3.816.632. Tổng lệch tổng trước thuế 18.068.777 vài đồng do làm tròn theo dòng.
    expect(plan.boq.map((b) => [b.code, b.unitPrice, b.amount, b.section])).toEqual([
      ['L1', 1_140_172n, 14_252_150n, 'Kết cấu nhịp'],
      ['L2', 1_145_001n, 3_816_632n, null],
    ]);
    expect(plan.boqTotal).toBe(18_068_782n);
    // Dự toán: chỉ chi phí trực tiếp, mỗi dòng × loại có tiền; cộng đúng tổng trực tiếp 15.780.591.
    expect(plan.budget.map((b) => [b.boqIndex, b.kind, b.costCode])).toEqual([
      [0, 'VAT_LIEU', 'VL'],
      [0, 'NHAN_CONG', 'NC'],
      [0, 'MAY', 'MTC'],
      [1, 'KHAC', 'K'],
    ]);
    expect(plan.budget.map((b) => b.amount)).toEqual([totals.dong[0]!.theoLoai.VAT_LIEU, totals.dong[0]!.theoLoai.NHAN_CONG, totals.dong[0]!.theoLoai.MAY, 3_333_303n]);
    expect(plan.budgetTotal).toBe(15_780_591n);
    expect(plan.costCodesNeeded).toEqual(['K', 'MTC', 'NC', 'VL']);
    // Vận chuyển mặc định vào khoản mục vật liệu.
    expect(DEFAULT_BID_CONFIG.khoanMucTheoLoai).toMatchObject({ VAT_LIEU: 'VL', NHAN_CONG: 'NC', MAY: 'MTC', VAN_CHUYEN: 'VL', THAU_PHU: 'TP', KHAC: 'K' });
  });
});

describe.skipIf(!hasDatabase)('M17-2b: chuyển trúng thành dự án có BOQ và dự toán nháp (PostgreSQL)', () => {
  let t: TestApp;
  let planning: TestUser;
  let board: TestUser;
  let contractsDept: TestUser;
  let inviterId: string;
  const ymd = (x: Date) => x.toISOString().slice(0, 10);

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const LINES = {
    dong: [
      {
        ma: 'L1',
        noiDung: 'Bê tông cốt thép dầm (giả lập)',
        donVi: 'm3',
        khoiLuong: '12.5',
        hangMuc: 'Kết cấu nhịp',
        phanTich: [
          { loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép cốt (giả lập)', haoPhi: '1.025', nguon: 'BANG_GIA_PHUONG_AN' },
          { loai: 'NHAN_CONG', ma: 'NHOM_4', ten: 'Nhân công nhóm 4 (giả lập)', haoPhi: '2.35', donGia: '350000' },
          { loai: 'MAY', ma: 'CAU_25T', ten: 'Cần cẩu 25 tấn (giả lập)', haoPhi: '0.125', donGia: '1234567' },
        ],
      },
      { ma: 'L2', noiDung: 'Hạng mục khác (giả lập)', donVi: 'trọn gói', khoiLuong: '3.3333', phanTich: [{ loai: 'KHAC', ma: 'KHAC', ten: 'Khác', haoPhi: '1', donGia: '1000001' }] },
    ],
  };

  beforeAll(async () => {
    t = await createTestApp();
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    contractsDept = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    inviterId = (await t.prisma.partner.create({ data: { code: uniq('BMT'), name: 'Ban quản lý dự án giả lập M17-2b', roles: ['CHU_DAU_TU'] } })).id;
    await t.prisma.partner.create({ data: { code: uniq('368'), name: 'Pháp nhân 368 giả lập M17-2b', roles: ['THANH_VIEN_LIEN_DANH'], isInternal: true } });
    for (const [code, name] of [['VL', 'Vật liệu'], ['NC', 'Nhân công'], ['MTC', 'Máy thi công'], ['TP', 'Thầu phụ'], ['K', 'Khác']] as const) {
      await t.prisma.costCode.upsert({ where: { code }, create: { code, name }, update: { active: true } });
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  const newOpportunity = async () =>
    (await t.prisma.bidOpportunity.create({ data: { code: uniq('CH-TRUNG'), packageName: 'Gói thầu giả lập M17-2b', projectName: 'Dự án giả lập M17-2b', inviterId, submissionDeadline: new Date(Date.now() + 30 * 86_400_000), requirements: {}, jvPlan: [], status: 'THAM_GIA', contractType: 'DON_GIA_CO_DINH' } })).id;
  const approvedEstimate = async (opportunityId: string) => {
    const e = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, {}, 201);
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}/dong`, LINES, 200);
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}/bang-gia`, { bangGia: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép cốt (giả lập)', donVi: 'kg', donGia: '18500' }] }, 200);
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}`, { tyLeChiPhiChung: 650, tyLeDuPhong: 500, tyLeLoiNhuan: 300, tinhThue: true, thueSuat: 1000 }, 200);
    return e.id as string;
  };
  const upload = (opportunityId: string, fields: Record<string, string>) =>
    api(t.app, planning).upload(`/dau-thau/co-hoi/${opportunityId}/ho-so-nop`, Buffer.from('ban nop gia lap M17-2b'), 'ho-so-du-thau.pdf', { nopLuc: new Date().toISOString(), giaDuThau: '19875655', ...fields });

  it('M17 số 3 (phần BOQ, dự toán): hồ sơ nộp nối giá dự thầu đã duyệt; chuyển trúng tạo BOQ gốc nháp và dự toán nháp đúng số phương án đã nộp; gửi lại không tạo thêm; hồ sơ gốc không đổi', async () => {
    const opportunityId = await newOpportunity();
    const estimateId = await approvedEstimate(opportunityId);
    const other = await newOpportunity();

    // Chưa duyệt → không nộp được; giá dự thầu của cơ hội khác → không nộp được.
    expect((await upload(opportunityId, { giaDuThauId: estimateId })).status).toBe(400);
    await call('post', planning, `/dau-thau/gia-du-thau/${estimateId}/trinh`, {}, 201);
    await call('post', board, `/dau-thau/gia-du-thau/${estimateId}/quyet-dinh`, { quyetDinh: 'DUYET', yKien: 'Đồng ý giá' }, 201);
    expect((await upload(other, { giaDuThauId: estimateId })).status).toBe(400);
    const res = await upload(opportunityId, { giaDuThauId: estimateId });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ giaDuThauId: estimateId, phuongAn: 'Phương án A, phiên bản 1' });
    expect((await t.prisma.bidEstimate.findUniqueOrThrow({ where: { id: estimateId } })).submittedAt).not.toBeNull();

    await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/ket-qua`, { ketQua: 'TRUNG', ngayQuyetDinh: ymd(new Date()), giaTrung: '19800000' }, 201);
    const subsBefore = await t.prisma.bidSubmission.findMany({ where: { opportunityId } });
    const estBefore = await call('get', board, `/dau-thau/gia-du-thau/${estimateId}`, undefined, 200);

    const r = await call('post', contractsDept, `/dau-thau/co-hoi/${opportunityId}/chuyen-du-an`, { maDuAn: uniq('DA-2B') }, 201);
    expect(r).toMatchObject({ daCoTruoc: false, giaDuThauId: estimateId, boq: { soDong: 2, tong: '18068782' }, duToan: { soDong: 4, tong: '15780591' }, lyDoKhongDung: null });
    const projectId = r.duAn.id as string;

    // BOQ phiên bản gốc NHÁP: khối lượng, đơn giá đúng phương án đã nộp.
    const version = await t.prisma.contractVersion.findFirstOrThrow({ where: { contractId: r.hopDong.id, seq: 0 }, include: { boqLines: { orderBy: { sortOrder: 'asc' } } } });
    expect(version.status).toBe('NHAP');
    expect(version.boqLines.map((l) => [l.code, l.description, l.unit, l.quantity.toFixed(4), l.unitPrice, l.amount, l.section, l.isSubcontract])).toEqual([
      ['L1', 'Bê tông cốt thép dầm (giả lập)', 'm3', '12.5000', 1_140_172n, 14_252_150n, 'Kết cấu nhịp', false],
      ['L2', 'Hạng mục khác (giả lập)', 'trọn gói', '3.3333', 1_145_001n, 3_816_632n, null, false],
    ]);
    const part = await t.prisma.contractPart.findFirstOrThrow({ where: { contractId: r.hopDong.id } });
    expect(part).toMatchObject({ code: 'P1', priceType: 'DON_GIA_CO_DINH' });

    // Dự toán nội bộ NHÁP: phiên bản 0, khoản mục theo loại, gắn dòng BOQ.
    const budget = await t.prisma.costBudget.findFirstOrThrow({ where: { projectId }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
    expect(budget).toMatchObject({ id: r.duToan.id, version: 0, status: 'NHAP' });
    const codes = new Map((await t.prisma.costCode.findMany()).map((c) => [c.id, c.code]));
    const keyOf = new Map(version.boqLines.map((l) => [l.lineKey, l.code]));
    expect(budget.lines.map((l) => [keyOf.get(l.boqLineKey!), codes.get(l.costCodeId)])).toEqual([
      ['L1', 'VL'],
      ['L1', 'NC'],
      ['L1', 'MTC'],
      ['L2', 'K'],
    ]);
    const kinds = estimateTotals(LINES_PURE, SHEET, RATES).dong[0]!.theoLoai; // cùng bộ số với giá dự thầu đã nộp
    expect(budget.lines.slice(0, 3).reduce((s, l) => s + l.amount, 0n)).toBe(12_447_288n);
    expect(budget.lines.slice(0, 3).map((l) => l.amount)).toEqual([kinds.VAT_LIEU, kinds.NHAN_CONG, kinds.MAY]);
    expect(budget.lines[3]!.amount).toBe(3_333_303n);

    // Gửi lại: không tạo dự án, BOQ, dự toán thứ hai. Hồ sơ gốc (bản nộp, giá dự thầu) không đổi.
    const again = await call('post', board, `/dau-thau/co-hoi/${opportunityId}/chuyen-du-an`, {}, 201);
    expect(again).toMatchObject({ daCoTruoc: true, duAn: { id: projectId } });
    expect(await t.prisma.costBudget.count({ where: { projectId } })).toBe(1);
    expect(await t.prisma.boqLine.count({ where: { projectId } })).toBe(2);
    expect(await t.prisma.bidSubmission.findMany({ where: { opportunityId } })).toEqual(subsBefore);
    expect(await call('get', board, `/dau-thau/gia-du-thau/${estimateId}`, undefined, 200)).toEqual(estBefore);
  });

  it('bản nộp mới nhất không ghi giá dự thầu thì vẫn tạo dự án, không dựng BOQ, dự toán; khoản mục thiếu trong danh mục thì từ chối cả lệnh', async () => {
    const plain = await newOpportunity();
    expect((await upload(plain, { phuongAn: 'Ghi chữ' })).status).toBe(201);
    await call('post', planning, `/dau-thau/co-hoi/${plain}/ket-qua`, { ketQua: 'TRUNG', ngayQuyetDinh: ymd(new Date()), giaTrung: '19800000' }, 201);
    const r = await call('post', contractsDept, `/dau-thau/co-hoi/${plain}/chuyen-du-an`, { maDuAn: uniq('DA-2B') }, 201);
    expect(r).toMatchObject({ daCoTruoc: false, boq: null, duToan: null });
    expect(r.lyDoKhongDung).toContain('không ghi giá dự thầu');
    expect(await t.prisma.costBudget.count({ where: { projectId: r.duAn.id } })).toBe(0);

    // Khoản mục ánh xạ không có trong danh mục: từ chối, không tạo nửa chừng. Dùng mã riêng của bài để không ảnh hưởng bài khác.
    const missingCode = uniq('KM-KHONG-CO').slice(0, 40);
    const opportunityId = await newOpportunity();
    const estimateId = await approvedEstimate(opportunityId);
    await call('post', planning, `/dau-thau/gia-du-thau/${estimateId}/trinh`, {}, 201);
    await call('post', board, `/dau-thau/gia-du-thau/${estimateId}/quyet-dinh`, { quyetDinh: 'DUYET' }, 201);
    expect((await upload(opportunityId, { giaDuThauId: estimateId })).status).toBe(201);
    await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/ket-qua`, { ketQua: 'TRUNG', ngayQuyetDinh: ymd(new Date()), giaTrung: '19800000' }, 201);
    const saved = await t.prisma.appSetting.findUnique({ where: { key: 'dauThau' } });
    try {
      await call('put', planning, '/cau-hinh-dau-thau', { ...DEFAULT_BID_CONFIG, khoanMucTheoLoai: { ...DEFAULT_BID_CONFIG.khoanMucTheoLoai, KHAC: missingCode } }, 200);
      const code = uniq('DA-2B');
      const refused = await call('post', contractsDept, `/dau-thau/co-hoi/${opportunityId}/chuyen-du-an`, { maDuAn: code }, 400);
      expect(JSON.stringify(refused)).toContain(missingCode);
      expect(await t.prisma.project.count({ where: { code } })).toBe(0);
      expect((await t.prisma.bidOpportunity.findUniqueOrThrow({ where: { id: opportunityId } })).convertedProjectId).toBeNull();
    } finally {
      if (saved) await t.prisma.appSetting.update({ where: { key: 'dauThau' }, data: { value: saved.value ?? {} } });
      else await t.prisma.appSetting.deleteMany({ where: { key: 'dauThau' } });
    }
  });
});

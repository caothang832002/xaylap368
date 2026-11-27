// M11-4 (docs/47 mục 4.5, 10; PL-25, PL-26 — CHUA-DOI-CHIEU; TC-PL-018): dòng điều chỉnh giá và nối thay đổi hợp đồng sang kỳ thanh toán.
// Mục 7: bài 1 (TC-PL-018: phát sinh chưa chấp thuận không vào kỳ; cờ bật thì vào, tổng các kỳ không vượt giá trị chấp thuận),
// bài 5 (không thanh toán hai lần), bài 6 (PL-26: chênh đơn giá theo khoảng ngày; cảnh báo PL-26-LOAI-GIA không chặn),
// bài 7 (điều chỉnh chấp thuận sau khi kỳ đã chốt: kỳ cũ không đổi, sinh "cần điều chỉnh" với số chênh đúng).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dateRangesOverlap, priceChangeEstimate, priceLinesAmount, validatePriceLines, type PriceLineDraft } from '../../app/server/src/changes/changes-calc.js';
import { allocatePaidVariation, checkVariationPayment, coversPeriodEnd, priceDifference, quantityOfAmount } from '../../app/server/src/payments/payment-changes-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const HALF_UP = { mode: 'HALF_UP', unit: 1n } as const;
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M11-4: hàm thuần điều chỉnh giá và nối kỳ thanh toán', () => {
  it('PL-26: phần chênh = (đơn giá điều chỉnh − đơn giá hợp đồng) × khối lượng kỳ, làm tròn theo dòng bằng quy tắc của hợp đồng; âm khi điều chỉnh giảm', () => {
    expect(priceDifference(1_000_000n, 2_500_000n, 2_650_000n, HALF_UP)).toBe(15_000_000n); // 100 × 150.000
    expect(priceDifference(33_333n, 1_234_567n, 1_300_000n, HALF_UP)).toBe(218_108n); // 3,3333 × 65.433 = 218.107,82 → 218.108
    expect(priceDifference(33_333n, 1_234_567n, 1_300_000n, { mode: 'DOWN', unit: 1000n })).toBe(218_000n);
    expect(priceDifference(1_000_000n, 2_500_000n, 2_400_000n, HALF_UP)).toBe(-10_000_000n);
  });

  it('PL-26: đơn giá điều chỉnh áp cho kỳ có NGÀY CUỐI KỲ trong khoảng (tính cả hai đầu); hai khoảng giao nhau thì nhận ra', () => {
    const range = { fromDate: d('2026-09-01'), toDate: d('2026-09-30') };
    expect([coversPeriodEnd(range, d('2026-09-01')), coversPeriodEnd(range, d('2026-09-30')), coversPeriodEnd(range, d('2026-10-01')), coversPeriodEnd(range, d('2026-08-31'))]).toEqual([true, true, false, false]);
    expect(dateRangesOverlap(range, { fromDate: d('2026-09-30'), toDate: d('2026-10-31') })).toBe(true);
    expect(dateRangesOverlap(range, { fromDate: d('2026-10-01'), toDate: d('2026-10-31') })).toBe(false);
  });

  it('M11 bài 5 (phần tính): số đã trả trước phụ lục chia theo tỷ trọng thành tiền chấp thuận, phần lẻ dồn vào dòng lớn nhất, tổng đúng đến từng đồng', () => {
    const lines = [
      { targetKey: 'a', approvedAmount: 50_000_000n, unitPrice: 2_500_000n },
      { targetKey: 'b', approvedAmount: 4_115_182n, unitPrice: 1_234_567n },
      { targetKey: 'c', approvedAmount: -3_000_000n, unitPrice: 2_500_000n }, // dòng giảm: không nhận phần nào
      { targetKey: null, approvedAmount: 9_000_000n, unitPrice: 1n }, // chưa có khóa dòng: bỏ qua
    ];
    const shares = allocatePaidVariation(21_646_073n, lines);
    // b = 21.646.073 × 4.115.182 ÷ 54.115.182 = 1.646.072,8… làm tròn xuống = 1.646.072; a (dòng lớn nhất) nhận phần còn lại.
    expect(shares.map((s) => [s.lineKey, s.amount])).toEqual([['a', 20_000_001n], ['b', 1_646_072n]]);
    expect(shares.reduce((sum, s) => sum + s.amount, 0n)).toBe(21_646_073n);
    expect(shares.map((s) => s.quantity)).toEqual([80_000n, 13_333n]); // 20.000.001 ÷ 2.500.000 ≈ 8; 1.646.072 ÷ 1.234.567 ≈ 1,3333
    expect(allocatePaidVariation(0n, lines)).toEqual([]);
    // Khối lượng tương đương làm tròn gần nhất: 4.115.182 đồng với đơn giá 1.234.567 là 3,3333.
    expect(quantityOfAmount(4_115_182n, 1_234_567n)).toBe(33_333n);
    expect(quantityOfAmount(1n, 0n)).toBe(0n);
  });

  it('TC-PL-018 (phần tính): chỉ phát sinh đã chấp thuận chưa vào phụ lục mới vào kỳ; tổng các kỳ không vượt giá trị chấp thuận', () => {
    const base = { number: 'PS-001', kind: 'PHAT_SINH', approvedAmount: 50_000_000n, inOtherPeriods: 20_000_000n, amount: 30_000_000n };
    expect(checkVariationPayment({ ...base, status: 'CHAP_THUAN' })).toEqual([]);
    expect(checkVariationPayment({ ...base, status: 'CHAP_THUAN_MOT_PHAN', amount: 30_000_001n })[0]).toContain('vượt giá trị chấp thuận');
    for (const status of ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'KHONG_CHAP_THUAN', 'HUY']) expect(checkVariationPayment({ ...base, status })[0]).toContain('chưa được chấp thuận');
    expect(checkVariationPayment({ ...base, status: 'DA_VAO_PHU_LUC' })[0]).toContain('đã vào phụ lục');
    expect(checkVariationPayment({ ...base, status: 'CHAP_THUAN', kind: 'GIA_HAN' })).toHaveLength(1);
    expect(checkVariationPayment({ ...base, status: 'CHAP_THUAN', amount: 0n })).toHaveLength(1);
  });

  it('PL-26: kiểm tra dòng điều chỉnh giá; giá trị đề nghị chỉ gồm dòng cách số tiền; hạn mức duyệt xét theo giá trị ước tính', () => {
    const current = new Map([['k1', { quantity: 8_000_000n, unitPrice: 2_500_000n }]]);
    const unit: PriceLineDraft = { mode: 'DON_GIA', boqLineKey: 'k1', description: 'Bê tông', fromDate: d('2026-09-01'), toDate: d('2026-09-30'), unitPrice: 2_650_000n, amount: null };
    const lump: PriceLineDraft = { mode: 'SO_TIEN', boqLineKey: null, description: 'Bù giá thép', fromDate: null, toDate: null, unitPrice: null, amount: -12_000_000n };
    expect(validatePriceLines([unit, lump], current)).toEqual([]);
    expect(priceLinesAmount([unit, lump])).toBe(-12_000_000n);
    expect(priceChangeEstimate([unit, lump], current, HALF_UP)).toBe(800n * 150_000n + 12_000_000n);
    const bad = validatePriceLines(
      [{ ...unit, boqLineKey: 'la' }, { ...unit, fromDate: d('2026-10-02'), toDate: d('2026-10-01') }, { ...unit, unitPrice: 2_500_000n }, { ...unit, unitPrice: null, fromDate: null }, { ...lump, amount: 0n }, { ...lump, description: '' }, unit, { ...unit, fromDate: d('2026-09-30'), toDate: d('2026-10-15') }],
      current,
    );
    expect(bad).toHaveLength(9); // dòng thứ tư thiếu cả khoảng ngày lẫn đơn giá
    expect(bad[0]).toContain('phải chọn một dòng BOQ');
    expect(bad.at(-1)).toContain('khoảng ngày giao nhau');
  });
});

describe.skipIf(!hasDatabase)('M11-4: điều chỉnh giá và nối kỳ thanh toán (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser; // phòng hợp đồng: lập thay đổi, lập kỳ
  let director: TestUser; // giám đốc dự án: duyệt
  let accountant: TestUser; // kế toán: chấp nhận, chốt kỳ
  let chief: TestUser;
  let engineer: TestUser;
  let legal: TestUser;
  let counter = 0;
  let investorId: string;
  let selfId: string;

  type Change = { id: string; so: string; trangThai: string; giaTriDeNghi: string | null; giaTriChapThuan: string | null; canhBao: string[]; capDuyet: { cap: number }[]; dieuChinhGia: Record<string, unknown>[]; dong: { id: string; dongMoiKey: string | null }[]; canDieuChinhKyThanhToan: Record<string, unknown>[]; kiemTraPhapLy: { maQuyTac: string; ketQua: string }[] };
  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const put = async (user: TestUser, url: string, body: object, status = 200) => {
    const res = await api(t.app, user).put(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string, status = 200) => (await api(t.app, user).get(url).expect(status)).body;

  /** Hợp đồng nhận thầu đã hiệu lực từ 01/08/2026 với một phần và các dòng BOQ [khối lượng, đơn giá]. */
  const makeContract = async (so: string, giaTri: string, loaiGia: string, boq: [string, string][]) => {
    const contract = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so, ngayKy: '2026-08-01', benGiaoId: investorId, benNhanId: selfId, giaTri, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia, thuTu: 1 }] });
    const lines: string[] = [];
    for (const [i, [khoiLuong, donGia]] of boq.entries()) lines.push((await post(editor, `/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung: `Công việc ${i + 1} (${so})`, donVi: 'm3', khoiLuong, donGia })).lineKey);
    await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    // PL-13: xác nhận quy định áp dụng của hợp đồng để gửi được hồ sơ thanh toán.
    await put(director, `/hop-dong/${contract.id}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' });
    await post(legal, `/hop-dong/${contract.id}/quy-dinh-ap-dung/xac-nhan`);
    return { id: contract.id as string, partId: contract.parts[0].id as string, lines };
  };
  /** Biên bản nghiệm thu công việc đã ký, đạt — nền của khối lượng được thanh toán. */
  const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[]) => {
    const record = await post(engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-NK-${++counter}`, ngay, viTri: 'Trụ T3', ketLuan: 'DAT', tonTai: null, dong });
    await post(engineer, `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
    expect((await post(chief, `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' })).status).toBe('DA_KY');
  };
  const newPeriod = async (contractId: string, tuNgay: string, denNgay: string) => post(editor, `/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay, denNgay });
  const view = async (id: string) => get(editor, `/thanh-toan/ky/${id}`);
  /** Trình → duyệt → gửi → chấp nhận → chốt một kỳ. */
  const close = async (id: string) => {
    await post(editor, `/thanh-toan/ky/${id}/trinh-duyet`);
    await post(director, `/thanh-toan/ky/${id}/duyet`, { dongY: true });
    await post(editor, `/thanh-toan/ky/${id}/gui`, {});
    const proposed = (await view(id)).tongHop.giaTriDeNghi as string;
    await post(accountant, `/thanh-toan/ky/${id}/chap-nhan`, { giaTriDuocChapNhan: proposed });
    return post(accountant, `/thanh-toan/ky/${id}/chot`);
  };
  const base = { nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-09-05' };
  /** Lập → trình → giám đốc dự án duyệt → gửi (chưa ghi quyết định). */
  const sent = async (contractId: string, body: object): Promise<Change> => {
    const created = await post(editor, `/hop-dong/${contractId}/thay-doi`, { ...base, ...body });
    await post(editor, `/thay-doi/${created.id}/trinh-duyet`);
    await post(director, `/thay-doi/${created.id}/duyet`);
    return post(editor, `/thay-doi/${created.id}/gui`);
  };
  const decide = async (id: string, body: object = {}): Promise<Change> => post(editor, `/thay-doi/${id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-11-20', soVanBan: 'QĐ-GL-TT', ...body });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (thay đổi nối kỳ thanh toán)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    await put(chief, `/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (nối kỳ)', ['CHU_DAU_TU'])).id;
    selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true)).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M11 bài 1 (TC-PL-018, PL-25): phát sinh đã gửi chưa chấp thuận không đưa vào kỳ được; cờ tắt cũng không; sau chấp thuận và bật cờ thì đưa vào được, tổng các kỳ không vượt giá trị chấp thuận', async () => {
    const k = await makeContract('HĐ-NK-01', '2000000000', 'DON_GIA_CO_DINH', [['800', '2500000']]);
    await accept(k.id, '2026-09-20', [{ dongBoqKey: k.lines[0], khoiLuong: '100' }]);
    const period1 = await newPeriod(k.id, '2026-09-01', '2026-09-30');
    expect(period1.tongHop).toMatchObject({ giaTriThucHien: '250000000', phatSinhDaDuyet: '0', thayDoi: { phatSinh: [] } });
    const change = await sent(k.id, { loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông (giả lập)', dong: [{ dongBoqKey: k.lines[0], khoiLuong: '20' }] }); // 50.000.000
    const url = `/thanh-toan/ky/${period1.id}/thay-doi`;
    // Mặc định cờ tắt: phát sinh chỉ thanh toán qua dòng BOQ khi phụ lục hiệu lực.
    expect((await get(editor, url)).choThanhToanTruocPhuLuc).toBe(false);
    expect((await put(editor, url, { phatSinh: [{ thayDoiId: change.id, soTien: '20000000' }] }, 409)).message).toContain('chưa cho thanh toán phát sinh trước khi có phụ lục');
    // Bật cờ theo hợp đồng cần quyền cấu hình (giám đốc dự án); phòng hợp đồng không tự bật.
    await put(editor, `/hop-dong/${k.id}/cau-hinh-thay-doi`, { thanhToanTruocPhuLuc: true }, 403);
    expect(await put(director, `/hop-dong/${k.id}/cau-hinh-thay-doi`, { thanhToanTruocPhuLuc: true })).toMatchObject({ thanhToanTruocPhuLuc: true, soNgayThongBao: null });
    // Đã gửi, CHƯA có quyết định: chặn (TC-PL-018), kỳ không đổi.
    const blocked = await put(editor, url, { phatSinh: [{ thayDoiId: change.id, soTien: '20000000' }] }, 400);
    expect(blocked.chiTiet[0]).toBe(`Thay đổi ${change.so} chưa được chấp thuận nên chưa đưa vào giá trị đề nghị của kỳ thanh toán (TC-PL-018).`);
    expect((await get(editor, url)).coTheDua.phatSinh).toEqual([]);
    expect((await view(period1.id)).tongHop.giaTriKy).toBe('250000000');

    // Chấp thuận: đưa 20 triệu vào kỳ 1; quá giá trị chấp thuận 50 triệu thì chặn.
    expect(await decide(change.id)).toMatchObject({ trangThai: 'CHAP_THUAN', giaTriChapThuan: '50000000' });
    expect((await get(editor, url)).coTheDua.phatSinh).toMatchObject([{ thayDoiId: change.id, giaTriChapThuan: '50000000', daDuaVaoCacKy: '0', conLai: '50000000' }]);
    await put(chief, url, { phatSinh: [{ thayDoiId: change.id, soTien: '20000000' }] }, 403); // cần quyền lập kỳ thanh toán
    expect((await put(editor, url, { phatSinh: [{ thayDoiId: change.id, soTien: '50000001' }] }, 400)).chiTiet[0]).toContain('vượt giá trị chấp thuận 50000000 đồng');
    const added = await put(editor, url, { phatSinh: [{ thayDoiId: change.id, soTien: '20000000' }] });
    expect(added.daDua).toMatchObject({ phatSinhTong: '20000000', phatSinh: [{ thayDoiId: change.id, so: change.so, soTien: '20000000' }] });
    expect((await view(period1.id)).tongHop).toMatchObject({ giaTriThucHien: '250000000', phatSinhDaDuyet: '20000000', phatSinhNhapTay: '0', giaTriKy: '270000000', giaTriDeNghi: '270000000' });
    // Ô phát sinh nhập tự do của M4-2 đã bỏ.
    await put(editor, `/thanh-toan/ky/${period1.id}/tong-hop`, { phatSinhDaDuyet: { soTien: '5000000', canCu: 'Văn bản giả lập' } }, 400);
    await close(period1.id);
    // Kỳ đã trình duyệt dùng số ĐÃ CHỤP; không đổi được nữa.
    expect((await view(period1.id)).tongHop.thayDoi).toMatchObject({ daChup: true, phatSinhTong: '20000000' });
    await put(editor, url, { phatSinh: [] }, 409);

    // Kỳ 2: còn lại 30 triệu; 30.000.001 thì vượt.
    await accept(k.id, '2026-10-20', [{ dongBoqKey: k.lines[0], khoiLuong: '50' }]);
    const period2 = await newPeriod(k.id, '2026-10-01', '2026-10-31');
    const url2 = `/thanh-toan/ky/${period2.id}/thay-doi`;
    expect((await get(editor, url2)).coTheDua.phatSinh).toMatchObject([{ daDuaVaoCacKy: '20000000', conLai: '30000000' }]);
    expect((await put(editor, url2, { phatSinh: [{ thayDoiId: change.id, soTien: '30000001' }] }, 400)).chiTiet[0]).toContain('tổng đưa vào các kỳ 50000001 đồng vượt giá trị chấp thuận');
    await put(editor, url2, { phatSinh: [{ thayDoiId: change.id, soTien: '30000000' }] });
    expect((await view(period2.id)).tongHop).toMatchObject({ giaTriThucHien: '125000000', phatSinhDaDuyet: '30000000', giaTriKy: '155000000' });
    // Tắt cờ sau khi đã đưa vào kỳ nháp: trình duyệt bị chặn cho đến khi bỏ khoản đó.
    await put(director, `/hop-dong/${k.id}/cau-hinh-thay-doi`, { thanhToanTruocPhuLuc: false });
    expect((await post(editor, `/thanh-toan/ky/${period2.id}/trinh-duyet`, undefined, 400)).chiTiet[0]).toContain('không cho thanh toán phát sinh trước khi có phụ lục');
    await put(editor, url2, { phatSinh: [] });
    expect((await post(editor, `/thanh-toan/ky/${period2.id}/trinh-duyet`)).status).toBe('CHO_DUYET');
  });

  it('M11 bài 5: không thanh toán hai lần — phát sinh đã trả 40% trước phụ lục; phụ lục hiệu lực; kỳ sau lũy kế kỳ trước của dòng mới bằng đúng số đã trả, tổng đến từng đồng', async () => {
    const k = await makeContract('HĐ-NK-05', '2000000000', 'DON_GIA_CO_DINH', [['800', '2500000']]);
    await put(director, `/hop-dong/${k.id}/cau-hinh-thay-doi`, { thanhToanTruocPhuLuc: true });
    // Phát sinh: +20 m3 dòng có sẵn (50.000.000) và một công việc mới 3,3333 m × 1.234.567 = 4.115.182 → chấp thuận 54.115.182.
    const sentChange = await sent(k.id, { loai: 'PHAT_SINH', tieuDe: 'Phát sinh trả trước phụ lục (giả lập)', dong: [{ dongBoqKey: k.lines[0], khoiLuong: '20' }, { phanId: k.partId, noiDung: 'Khoan cọc bổ sung', donVi: 'm', khoiLuong: '3.3333', donGia: '1234567', canCuDonGia: 'DON_GIA_MOI' }] });
    expect(await decide(sentChange.id)).toMatchObject({ giaTriChapThuan: '54115182' });
    await accept(k.id, '2026-09-20', [{ dongBoqKey: k.lines[0], khoiLuong: '800' }]);
    const period1 = await newPeriod(k.id, '2026-09-01', '2026-09-30');
    await put(editor, `/thanh-toan/ky/${period1.id}`, { dong: [{ dongBoqKey: k.lines[0], khoiLuong: '700' }] });
    // Trả 40% của 54.115.182 = 21.646.072,8 → người lập nhập 21.646.073 đồng.
    await put(editor, `/thanh-toan/ky/${period1.id}/thay-doi`, { phatSinh: [{ thayDoiId: sentChange.id, soTien: '21646073' }] });
    await close(period1.id);
    expect((await view(period1.id)).tongHop).toMatchObject({ giaTriThucHien: '1750000000', phatSinhDaDuyet: '21646073', giaTriKy: '1771646073' });

    // Phụ lục từ thay đổi, hiệu lực 22/11: dòng có sẵn 800 → 820, thêm dòng mới.
    const made = await post(editor, `/hop-dong/${k.id}/thay-doi/tao-phu-luc`, { thayDoiIds: [sentChange.id], so: 'PL-NK-05', ngayKy: '2026-11-22', ngayHieuLuc: '2026-11-22' });
    await activateViaApi(t.app, editor, director, made.phienBan.id);
    const change = (await get(editor, `/thay-doi/${sentChange.id}`)) as Change;
    expect(change.trangThai).toBe('DA_VAO_PHU_LUC');
    const newKey = change.dong[1].dongMoiKey!;

    // Kỳ 2 TRƯỚC ngày hiệu lực phụ lục (BOQ cũ): chưa tính gì vào lũy kế của dòng — còn 100 m3 theo hợp đồng cũ.
    await accept(k.id, '2026-11-24', [{ dongBoqKey: k.lines[0], khoiLuong: '20' }, { dongBoqKey: newKey, khoiLuong: '3.3333' }]);
    const early = await newPeriod(k.id, '2026-10-01', '2026-10-31');
    expect(early.dong.find((r: { lineKey: string }) => r.lineKey === k.lines[0])).toMatchObject({ khoiLuongHopDong: '800.0000', khoiLuongKyTruoc: '700.0000', previousAmount: '1750000000' });
    await api(t.app, editor).delete(`/thanh-toan/ky/${early.id}`).expect(200);

    // Kỳ 2 SAU ngày hiệu lực: số đã trả trước phụ lục chia 20.000.001 (dòng có sẵn, ≈ 8 m3) + 1.646.072 (dòng mới) — tổng đúng từng đồng.
    const period2 = await newPeriod(k.id, '2026-11-01', '2026-11-26');
    const rowOld = period2.dong.find((r: { lineKey: string }) => r.lineKey === k.lines[0]);
    const rowNew = period2.dong.find((r: { lineKey: string }) => r.lineKey === newKey);
    expect(rowOld).toMatchObject({ khoiLuongHopDong: '820.0000', khoiLuongKyTruoc: '708.0000', previousAmount: '1770000001', toiDaKyNay: '112.0000', khoiLuongKyNay: '112.0000', amount: '279999999' });
    expect(rowNew).toMatchObject({ khoiLuongHopDong: '3.3333', previousAmount: '1646072' });
    expect(BigInt(rowOld.previousAmount) + BigInt(rowNew.previousAmount)).toBe(1_750_000_000n + 21_646_073n);
    // Phần đã trả của dòng mới ≈ 1,3333 m (1.646.072 ÷ 1.234.567); còn được trả 2,0000 m, không trả lại phần đã trả.
    expect(rowNew).toMatchObject({ khoiLuongKyTruoc: '1.3333', toiDaKyNay: '2.0000' });
    await put(editor, `/thanh-toan/ky/${period2.id}`, { dong: [{ dongBoqKey: k.lines[0], khoiLuong: '112' }, { dongBoqKey: newKey, khoiLuong: '2.0001' }] }, 400);
    await put(editor, `/thanh-toan/ky/${period2.id}`, { dong: [{ dongBoqKey: k.lines[0], khoiLuong: '112.0001' }, { dongBoqKey: newKey, khoiLuong: '2' }] }, 400);
    const full = await put(editor, `/thanh-toan/ky/${period2.id}`, { dong: [{ dongBoqKey: k.lines[0], khoiLuong: '112' }, { dongBoqKey: newKey, khoiLuong: '2' }] });
    // Trả hết khối lượng còn lại: lũy kế thành tiền của từng dòng dừng ở ĐÚNG giá trị dòng của phụ lục (820 × 2.500.000; 3,3333 × 1.234.567),
    // dù số đã trả trước phụ lục quy ra khối lượng bị lẻ — không dòng nào được trả quá một đồng.
    expect(full.dong.find((r: { lineKey: string }) => r.lineKey === k.lines[0])).toMatchObject({ amount: '279999999', cumulativeAmount: '2050000000', lineValue: '2050000000' });
    expect(full.dong.find((r: { lineKey: string }) => r.lineKey === newKey)).toMatchObject({ amount: '2469110', cumulativeAmount: '4115182', lineValue: '4115182' });
    // Thay đổi đã vào phụ lục: không còn đưa vào kỳ theo đường trước phụ lục.
    expect((await get(editor, `/thanh-toan/ky/${period2.id}/thay-doi`)).coTheDua.phatSinh).toEqual([]);
    expect((await put(editor, `/thanh-toan/ky/${period2.id}/thay-doi`, { phatSinh: [{ thayDoiId: change.id, soTien: '1000000' }] }, 400)).chiTiet[0]).toContain('đã vào phụ lục');
    // Tổng lũy kế giá trị các kỳ không vượt trần mới của hợp đồng (2.000.000.000 + 54.115.182).
    expect(full.tongHop).toMatchObject({ vuotTran: false, tranThanhToan: '2054115182' });
    // Lũy kế các kỳ = giá trị cũ đã trả 1.750.000.000 + toàn bộ phát sinh chấp thuận 54.115.182 + phần còn lại của dòng cũ 250.000.000 = đúng trần mới.
    expect(BigInt(full.tongHop.luyKe.giaTriSauThueDenKyNay)).toBe(1_771_646_073n + 279_999_999n + 2_469_110n);
    expect(full.tongHop.luyKe.giaTriSauThueDenKyNay).toBe('2054115182');
  });

  it('M11 bài 6 (PL-26): đơn giá điều chỉnh chấp thuận cho khoảng ngày → kỳ có ngày cuối trong khoảng tính chênh đúng theo dòng, kỳ ngoài khoảng không tính; điều chỉnh cho phần trọn gói có cảnh báo PL-26-LOAI-GIA, không chặn', async () => {
    const k = await makeContract('HĐ-NK-06', '3000000000', 'DON_GIA_DIEU_CHINH', [['800', '2500000'], ['100', '1234567']]);
    await accept(k.id, '2026-09-20', [{ dongBoqKey: k.lines[0], khoiLuong: '100' }, { dongBoqKey: k.lines[1], khoiLuong: '3.3333' }]);
    const period1 = await newPeriod(k.id, '2026-09-01', '2026-09-30');
    const body = {
      loai: 'DIEU_CHINH_GIA', tieuDe: 'Điều chỉnh giá quý 3 (giả lập)', nguonGoc: 'BIEN_DONG_GIA',
      dieuChinhGia: [
        { cach: 'DON_GIA', dongBoqKey: k.lines[0], tuNgay: '2026-09-01', denNgay: '2026-09-30', donGia: '2650000' },
        { cach: 'DON_GIA', dongBoqKey: k.lines[1], tuNgay: '2026-09-01', denNgay: '2026-09-30', donGia: '1300000' },
        { cach: 'SO_TIEN', soTien: '-12000000', dienGiai: 'Giảm trừ bù giá thép (giả lập)' },
      ],
    };
    await post(chief, `/hop-dong/${k.id}/thay-doi`, { ...base, ...body }, 403); // chỉ huy trưởng không lập điều chỉnh giá
    expect((await post(editor, `/hop-dong/${k.id}/thay-doi`, { ...base, ...body, dieuChinhGia: [{ cach: 'DON_GIA', dongBoqKey: k.lines[0], tuNgay: '2026-09-10', denNgay: '2026-09-01', donGia: '2650000' }] }, 400)).chiTiet[0]).toContain('ngày bắt đầu áp dụng không được sau ngày kết thúc');
    const created = (await post(editor, `/hop-dong/${k.id}/thay-doi`, { ...base, ...body })) as Change;
    expect(created).toMatchObject({ so: 'DCG-001', giaTriDeNghi: '-12000000' });
    expect(created.dieuChinhGia).toMatchObject([{ cach: 'DON_GIA', donGiaHopDong: '2500000', donGia: '2650000', tuNgay: '2026-09-01T00:00:00.000Z' }, { cach: 'DON_GIA', donGiaHopDong: '1234567', donGia: '1300000' }, { cach: 'SO_TIEN', soTien: '-12000000', dienGiai: 'Giảm trừ bù giá thép (giả lập)' }]);
    // Khoảng ngày giao với đơn giá điều chỉnh của thay đổi khác trên cùng dòng BOQ: từ chối.
    const clash = await post(editor, `/hop-dong/${k.id}/thay-doi`, { ...base, ...body, dieuChinhGia: [{ cach: 'DON_GIA', dongBoqKey: k.lines[0], tuNgay: '2026-09-30', denNgay: '2026-10-31', donGia: '2700000' }] }, 400);
    expect(clash.chiTiet[0]).toContain('đã có đơn giá điều chỉnh với khoảng ngày giao nhau ở thay đổi DCG-001');
    // Chưa chấp thuận: kỳ chưa có chênh; dòng số tiền chưa đưa vào kỳ được.
    await post(editor, `/thay-doi/${created.id}/trinh-duyet`);
    // Hạn mức xét theo giá trị ước tính: 800 × 150.000 + 100 × 65.433 + 12.000.000 = 138.543.300 < 5% của 3 tỷ → chỉ cần giám đốc dự án.
    expect(((await get(editor, `/thay-doi/${created.id}`)) as Change).capDuyet.map((c) => c.cap)).toEqual([1]);
    await post(director, `/thay-doi/${created.id}/duyet`);
    await post(editor, `/thay-doi/${created.id}/gui`);
    expect((await view(period1.id)).tongHop).toMatchObject({ dieuChinhGia: '0', thayDoi: { chenhDonGia: [] } });
    const amountLine = created.dieuChinhGia[2].id as string;
    expect((await put(editor, `/thanh-toan/ky/${period1.id}/thay-doi`, { dieuChinhSoTien: [amountLine] }, 400)).chiTiet[0]).toContain('chưa được chấp thuận');

    // Chấp thuận một phần: dòng 1 chỉ 2.600.000, dòng 2 nguyên 1.300.000, số tiền −10.000.000.
    const partial = await post(editor, `/thay-doi/${created.id}/ket-qua`, { ketQua: 'CHAP_THUAN_MOT_PHAN', ngay: '2026-11-20', soVanBan: 'QĐ-GL-TT', dieuChinhGia: [{ id: created.dieuChinhGia[0].id, donGia: '2600000' }] }, 400);
    expect(partial.chiTiet[0]).toContain('phải ghi số được chấp thuận của từng dòng điều chỉnh giá (còn thiếu 2 dòng)');
    const decided = await decide(created.id, { ketQua: 'CHAP_THUAN_MOT_PHAN', dieuChinhGia: [{ id: created.dieuChinhGia[0].id, donGia: '2600000' }, { id: created.dieuChinhGia[1].id, donGia: '1300000' }, { id: amountLine, soTien: '-10000000' }] });
    expect(decided).toMatchObject({ trangThai: 'CHAP_THUAN_MOT_PHAN', giaTriChapThuan: '-10000000', canDieuChinhKyThanhToan: [] });
    expect(decided.dieuChinhGia).toMatchObject([{ donGiaChapThuan: '2600000' }, { donGiaChapThuan: '1300000' }, { soTienChapThuan: '-10000000' }]);

    // Kỳ 1 (ngày cuối 30/9, trong khoảng): 100 × 100.000 = 10.000.000; 3,3333 × 65.433 = 218.107,82 → 218.108 (làm tròn theo dòng).
    const summary1 = (await view(period1.id)).tongHop;
    expect(summary1.thayDoi.chenhDonGia).toMatchObject([
      { so: 'DCG-001', dongBoqKey: k.lines[0], khoiLuong: '100.0000', donGiaHopDong: '2500000', donGiaDieuChinh: '2600000', soTien: '10000000' },
      { dongBoqKey: k.lines[1], khoiLuong: '3.3333', donGiaHopDong: '1234567', donGiaDieuChinh: '1300000', soTien: '218108' },
    ]);
    // Giá trị thực hiện 250.000.000 + 4.115.182; điều chỉnh giá 10.218.108.
    expect(summary1).toMatchObject({ giaTriThucHien: '254115182', dieuChinhGia: '10218108', dieuChinhGiaNhapTay: '0', giaTriKy: '264333290' });
    // Dòng số tiền: chọn đưa vào kỳ 1 → điều chỉnh giá = 10.218.108 − 10.000.000.
    const picked = await put(editor, `/thanh-toan/ky/${period1.id}/thay-doi`, { dieuChinhSoTien: [amountLine] });
    expect(picked.daDua).toMatchObject({ dieuChinhGiaTong: '218108', dieuChinhSoTien: [{ dongId: amountLine, soTien: '-10000000' }] });
    expect((await view(period1.id)).tongHop).toMatchObject({ dieuChinhGia: '218108', giaTriKy: '254333290' });
    // Bộ hồ sơ của kỳ đòi căn cứ điều chỉnh giá như khi nhập tay.
    await close(period1.id);
    expect((await view(period1.id)).tongHop).toMatchObject({ dieuChinhGia: '218108', thayDoi: { daChup: true } });

    // Kỳ 2 (ngày cuối 31/10, NGOÀI khoảng): không tính chênh; dòng số tiền đã vào kỳ 1 nên không chọn lại được.
    await accept(k.id, '2026-10-20', [{ dongBoqKey: k.lines[0], khoiLuong: '50' }]);
    const period2 = await newPeriod(k.id, '2026-10-01', '2026-10-31');
    expect(period2.tongHop).toMatchObject({ giaTriThucHien: '125000000', dieuChinhGia: '0', giaTriKy: '125000000', thayDoi: { chenhDonGia: [] } });
    expect((await get(editor, `/thanh-toan/ky/${period2.id}/thay-doi`)).coTheDua.dieuChinhSoTien).toEqual([]);
    expect((await put(editor, `/thanh-toan/ky/${period2.id}/thay-doi`, { dieuChinhSoTien: [amountLine] }, 400)).chiTiet[0]).toContain('đã đưa vào một kỳ khác');
    // Số điều chỉnh giá nhập tay của M4-2: khác 0 thì phải chọn thay đổi làm căn cứ.
    await put(editor, `/thanh-toan/ky/${period2.id}/tong-hop`, { dieuChinhGia: { soTien: '1000000', canCu: 'Bảng tính giả lập' } }, 400);
    expect((await put(editor, `/thanh-toan/ky/${period2.id}/tong-hop`, { dieuChinhGia: { soTien: '1000000', canCu: 'Bảng tính giả lập', thayDoiId: created.id } })).tongHop).toMatchObject({ dieuChinhGia: '1000000', dieuChinhGiaNhapTay: '1000000', thayDoiCanCuDieuChinhGiaId: created.id });

    // Phần TRỌN GÓI: lập và trình được, có cảnh báo PL-26-LOAI-GIA (CANH_BAO, không chặn).
    const lump = await makeContract('HĐ-NK-06B', '1000000000', 'TRON_GOI', [['1', '1000000000']]);
    const lumpChange = (await post(editor, `/hop-dong/${lump.id}/thay-doi`, { ...base, loai: 'DIEU_CHINH_GIA', tieuDe: 'Bù giá phần trọn gói (giả lập)', nguonGoc: 'BIEN_DONG_GIA', dieuChinhGia: [{ cach: 'SO_TIEN', soTien: '30000000', dienGiai: 'Bù giá nhiên liệu (giả lập)' }] })) as Change;
    const submitted = (await post(editor, `/thay-doi/${lumpChange.id}/trinh-duyet`)) as Change;
    expect(submitted.trangThai).toBe('CHO_DUYET');
    expect(submitted.kiemTraPhapLy.find((c) => c.maQuyTac === 'PL-26-LOAI-GIA')).toMatchObject({ ketQua: 'CANH_BAO' });
    expect(submitted.canhBao.some((w) => w.includes('[PL-26-LOAI-GIA]') && w.includes('kiểm tra điều khoản điều chỉnh giá của hợp đồng'))).toBe(true);
    // Hợp đồng theo đơn giá điều chỉnh: quy tắc đạt, không cảnh báo.
    expect(decided.kiemTraPhapLy.find((c) => c.maQuyTac === 'PL-26-LOAI-GIA')).toMatchObject({ ketQua: 'DAT' });
    // Không quy tắc nào của M11 được tự bật CHAN.
    expect(await t.prisma.legalRule.count({ where: { code: 'PL-26-LOAI-GIA', action: 'CHAN' } })).toBe(0);
  });

  it('M11 bài 7: điều chỉnh giá chấp thuận SAU khi kỳ trong khoảng đã chốt — kỳ cũ không đổi, sinh bản ghi cần điều chỉnh với số chênh đúng, người lập đưa vào kỳ sau', async () => {
    const k = await makeContract('HĐ-NK-07', '3000000000', 'DON_GIA_DIEU_CHINH', [['800', '2500000']]);
    await accept(k.id, '2026-09-20', [{ dongBoqKey: k.lines[0], khoiLuong: '33.3333' }]);
    const period1 = await newPeriod(k.id, '2026-09-01', '2026-09-30');
    await close(period1.id);
    const before = (await view(period1.id)).tongHop;
    expect(before).toMatchObject({ giaTriThucHien: '83333250', dieuChinhGia: '0', giaTriDeNghi: '83333250' });

    // Đơn giá điều chỉnh 2.500.000 → 2.512.345 cho tháng 9–10, chấp thuận ngày 20/11 khi kỳ 1 đã chốt.
    const change = await sent(k.id, { loai: 'DIEU_CHINH_GIA', tieuDe: 'Điều chỉnh giá sau khi chốt kỳ (giả lập)', nguonGoc: 'BIEN_DONG_GIA', dieuChinhGia: [{ cach: 'DON_GIA', dongBoqKey: k.lines[0], tuNgay: '2026-09-01', denNgay: '2026-10-31', donGia: '2512345' }] });
    const decided = await decide(change.id);
    // 33,3333 × 12.345 = 411.499,5885 → 411.500 (làm tròn theo dòng, nửa lên).
    expect(decided.canDieuChinhKyThanhToan).toMatchObject([{ kyBiAnhHuongId: period1.id, soTien: '411500', daDuaVaoKyId: null }]);
    expect(decided.canDieuChinhKyThanhToan[0].lyDo).toContain('Kỳ 1 đã chốt trước khi đơn giá điều chỉnh của thay đổi DCG-001 được chấp thuận');
    // Kỳ cũ không đổi một đồng.
    const after = (await view(period1.id)).tongHop;
    expect(after).toMatchObject({ giaTriThucHien: '83333250', dieuChinhGia: '0', giaTriKy: before.giaTriKy, giaTriDeNghi: '83333250', thayDoi: { chenhDonGia: [] } });
    expect((await t.prisma.paymentPeriod.findUniqueOrThrow({ where: { id: period1.id } })).status).toBe('DA_CHOT');

    // Kỳ 2 (ngày cuối 31/10, trong khoảng): tự tính chênh của kỳ 2; khoản cần điều chỉnh của kỳ 1 hiện ra để người lập đưa vào.
    await accept(k.id, '2026-10-20', [{ dongBoqKey: k.lines[0], khoiLuong: '10' }]);
    const period2 = await newPeriod(k.id, '2026-10-01', '2026-10-31');
    expect(period2.tongHop).toMatchObject({ giaTriThucHien: '25000000', dieuChinhGia: '123450' });
    const pending = period2.tongHop.canDieuChinh.find((p: { thayDoiId: string | null }) => p.thayDoiId === change.id);
    expect(pending).toMatchObject({ kyBiAnhHuongId: period1.id, soTien: '411500' });
    const options = await get(editor, `/thanh-toan/ky/${period2.id}/thay-doi`);
    expect(options.coTheDua.dieuChinhKyTruoc).toMatchObject([{ id: pending.id, kyBiAnhHuong: 1, soTien: '411500', daChon: false }]);
    const added = await put(editor, `/thanh-toan/ky/${period2.id}/thay-doi`, { dieuChinhKyTruoc: [pending.id] });
    expect(added.daDua).toMatchObject({ dieuChinhGiaTong: '534950', dieuChinhKyTruoc: [{ id: pending.id, soTien: '411500' }] });
    const summary2 = (await view(period2.id)).tongHop;
    expect(summary2).toMatchObject({ dieuChinhGia: '534950', giaTriKy: '25534950' });
    expect(summary2.canDieuChinh.some((p: { id: string }) => p.id === pending.id)).toBe(false); // đã đưa vào kỳ thì không còn nhắc
    // Hủy kỳ 2: khoản cần điều chỉnh được trả lại để đưa vào kỳ khác.
    await post(editor, `/thanh-toan/ky/${period2.id}/huy`, { lyDo: 'Lập lại kỳ (giả lập)' });
    const period3 = await newPeriod(k.id, '2026-10-01', '2026-10-31');
    expect((await get(editor, `/thanh-toan/ky/${period3.id}/thay-doi`)).coTheDua.dieuChinhKyTruoc).toMatchObject([{ id: pending.id, daChon: false }]);
    expect(((await get(editor, `/thay-doi/${change.id}`)) as Change).canDieuChinhKyThanhToan).toMatchObject([{ daDuaVaoKyId: null }]);
  });

  it('M11-4b (docs/47 mục 4.4, PL-26): phụ lục từ thay đổi điều chỉnh đơn giá — dòng BOQ của phụ lục nhận đơn giá điều chỉnh chấp thuận, giá trị phụ lục cộng đúng phần chênh; kỳ dùng phụ lục đó không tính chênh lần nữa', async () => {
    const k = await makeContract('HĐ-NK-4B', '2000000000', 'DON_GIA_DIEU_CHINH', [['800', '2500000'], ['33.3333', '1234567']]);
    const priceChange = async (tuNgay: string, denNgay: string, donGia: string, extra: object[] = []) => {
      const c = await sent(k.id, { loai: 'DIEU_CHINH_GIA', tieuDe: `Điều chỉnh giá ${tuNgay} (giả lập)`, nguonGoc: 'BIEN_DONG_GIA', dieuChinhGia: [{ cach: 'DON_GIA', dongBoqKey: k.lines[0], tuNgay, denNgay, donGia }, ...extra] });
      return decide(c.id);
    };
    // Thay đổi 1: dòng 1 lên 2.600.000 (tháng 9–11), dòng 2 lên 1.300.000, và một khoản số tiền 5.000.000.
    const first = await priceChange('2026-09-01', '2026-11-30', '2600000', [{ cach: 'DON_GIA', dongBoqKey: k.lines[1], tuNgay: '2026-09-01', denNgay: '2026-11-30', donGia: '1300000' }, { cach: 'SO_TIEN', soTien: '5000000', dienGiai: 'Bù giá nhiên liệu (giả lập)' }]);
    const second = await priceChange('2026-12-01', '2026-12-31', '2620000'); // khoảng ngày khác, đơn giá khác (ước tính 96 triệu < 5% giá hợp đồng nên chỉ cần một cấp duyệt)
    const variation = await sent(k.id, { loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông (giả lập)', dong: [{ dongBoqKey: k.lines[0], khoiLuong: '10' }] });
    await decide(variation.id);
    // Kỳ 1 (30/9) theo hợp đồng gốc: chênh 100 × 100.000 = 10.000.000, chốt.
    await accept(k.id, '2026-09-20', [{ dongBoqKey: k.lines[0], khoiLuong: '100' }]);
    const period1 = await newPeriod(k.id, '2026-09-01', '2026-09-30');
    expect(period1.tongHop).toMatchObject({ giaTriThucHien: '250000000', dieuChinhGia: '10000000' });
    await close(period1.id);

    const amend = (thayDoiIds: string[], status = 201) => post(editor, `/hop-dong/${k.id}/thay-doi/tao-phu-luc`, { thayDoiIds, so: 'PL-NK-4B', ngayKy: '2026-11-22', ngayHieuLuc: '2026-11-22' }, status);
    // Một dòng BOQ chỉ có một đơn giá: hai thay đổi mang hai đơn giá khác nhau cho cùng dòng thì từ chối; không gộp với phát sinh khối lượng trên chính dòng đó.
    expect((await amend([first.id, second.id], 400)).chiTiet[0]).toContain('có hai đơn giá điều chỉnh khác nhau trong các thay đổi được chọn');
    expect((await amend([first.id, variation.id], 400)).chiTiet[0]).toContain('hãy tách thành hai phụ lục');
    const made = await amend([first.id]);
    // Chênh thành tiền: 800 × 100.000 = 80.000.000; 33,3333 × 1.300.000 = 43.333.290 so với 33,3333 × 1.234.567 = 41.152.192 → 2.181.098.
    expect(made).toMatchObject({ soDongDoiDonGia: 2, soDongDoiKhoiLuong: 0, soDongMoi: 0, tongChapThuan: '5000000', chenhDoDoiDonGia: '82181098', phienBan: { trangThai: 'NHAP', giaTri: '2087181098' } });
    const boq = (await get(editor, `/hop-dong/${k.id}/boq?phienBanId=${made.phienBan.id}`)).dong as { lineKey: string; quantity: string; unitPrice: string; amount: string }[];
    expect(boq.find((l) => l.lineKey === k.lines[0])).toMatchObject({ quantity: '800', unitPrice: '2600000', amount: '2080000000' });
    expect(boq.find((l) => l.lineKey === k.lines[1])).toMatchObject({ quantity: '33.3333', unitPrice: '1300000', amount: '43333290' });
    expect((await get(editor, `/hop-dong/${k.id}/tran`)).tran).toBe('2000000000'); // phụ lục còn nháp: trần chưa đổi
    await activateViaApi(t.app, editor, director, made.phienBan.id);
    expect((await get(editor, `/hop-dong/${k.id}/tran`)).tran).toBe('2087181098');
    expect(((await get(editor, `/thay-doi/${first.id}`)) as Change).trangThai).toBe('DA_VAO_PHU_LUC');

    // Kỳ 2 (26/11, sau ngày hiệu lực phụ lục, vẫn trong khoảng tháng 9–11): dòng kỳ đã theo đơn giá 2.600.000 nên KHÔNG tính chênh lần nữa.
    await accept(k.id, '2026-11-24', [{ dongBoqKey: k.lines[0], khoiLuong: '50' }]);
    const period2 = await newPeriod(k.id, '2026-11-01', '2026-11-26');
    expect(period2.dong.find((r: { lineKey: string }) => r.lineKey === k.lines[0])).toMatchObject({ unitPrice: '2600000', khoiLuongKyNay: '50.0000', amount: '130000000' });
    expect(period2.tongHop).toMatchObject({ giaTriThucHien: '130000000', dieuChinhGia: '0', giaTriKy: '130000000', thayDoi: { chenhDonGia: [] } });
    // Kỳ 1 đã chốt không đổi.
    expect((await view(period1.id)).tongHop).toMatchObject({ giaTriThucHien: '250000000', dieuChinhGia: '10000000' });
  });
});

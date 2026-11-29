// M17-3 (docs/51 mục M17.3 "Giá dự thầu", M17.4, M17.5, M17.7; BID-02; PL-51 — đề xuất, CHUA-DOI-CHIEU): giá dự thầu có phương án và
// phiên bản — đơn giá, thành tiền làm tròn theo dòng đến đồng, tổng giá đúng bộ số tính tay (bài bắt buộc M17 số 5); phương án độc lập, so
// sánh ra phần chênh tới dòng (số 4); che đơn giá, phân tích với người không có GIA_DU_THAU_XEM (số 7, phần che — phần giá mua gần nhất thuộc
// việc M17-3b); duyệt qua luồng duyệt M14, bản đã duyệt không sửa. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS } from '../../app/server/src/approvals/approval-doc-types.js';
import { compareEstimates, estimateTotals, nextOptionName, parseScaled, priceKey, type LineInput } from '../../app/server/src/bidding/estimate-calc.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const N = (s: string) => parseScaled(s, 6)!;
const Q = (s: string) => parseScaled(s, 4)!;
const RATES = { overheadBp: 650, contingencyBp: 500, profitBp: 300, vatEnabled: true, vatRateBp: 1000 };

describe('M17-3: hàm thuần tính giá dự thầu', () => {
  const lines: LineInput[] = [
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
  const sheet = new Map([[priceKey('VAT_LIEU', 'THEP'), 18_500n]]);

  it('M17 số 5: đơn giá, thành tiền làm tròn nửa lên theo dòng đến đồng; chi phí chung, dự phòng, lợi nhuận, thuế làm tròn một lần; tổng đúng bộ số tính tay', () => {
    const t = estimateTotals(lines, sheet, RATES);
    // L1: 1,025 × 18.500 + 2,35 × 350.000 + 0,125 × 1.234.567 = 995.783,375 → 995.783; × 12,5 = 12.447.287,5 → 12.447.288.
    expect(t.dong[0]).toMatchObject({ donGia: 995_783n, thanhTien: 12_447_288n, thieuGia: 0 });
    // L2: 1.000.001 × 3,3333 = 3.333.303,3333 → 3.333.303.
    expect(t.dong[1]).toMatchObject({ donGia: 1_000_001n, thanhTien: 3_333_303n });
    expect(t).toMatchObject({ tongTrucTiep: 15_780_591n, chiPhiChung: 1_025_738n, duPhong: 789_030n, loiNhuan: 473_418n, tongTruocThue: 18_068_777n, thueGtgt: 1_806_878n, tongGia: 19_875_655n });
    // Theo loại chi phí: cộng các loại đúng bằng thành tiền dòng.
    expect(Object.values(t.dong[0]!.theoLoai).reduce((s, v) => s + v, 0n)).toBe(12_447_288n);
    expect(Object.values(t.theoLoai).reduce((s, v) => s + v, 0n)).toBe(t.tongTrucTiep);
    // Không bật thuế: tổng giá = tổng trước thuế. Không nhập tỷ lệ: các khoản bằng 0.
    expect(estimateTotals(lines, sheet, { ...RATES, vatEnabled: false }).tongGia).toBe(18_068_777n);
    expect(estimateTotals(lines, sheet, { overheadBp: null, contingencyBp: null, profitBp: null, vatEnabled: false, vatRateBp: null }).tongGia).toBe(15_780_591n);
  });

  it('bảng giá phương án: thành phần lấy theo bảng giá đổi theo bảng; chưa có giá thì tính 0 và đếm "thiếu giá"', () => {
    const missing = estimateTotals(lines, new Map(), RATES);
    expect(missing.thieuGia).toBe(1);
    expect(missing.dong[0]!.donGia).toBe(976_821n); // 822.500 + 154.320,875 = 976.820,875 → 976.821
    const higher = estimateTotals(lines, new Map([[priceKey('VAT_LIEU', 'THEP'), 20_000n]]), RATES);
    expect(higher.dong[0]!.donGia).toBe(997_321n); // 20.500 + 976.820,875 = 997.320,875
    expect(higher.dong[1]!.thanhTien).toBe(3_333_303n);
  });

  it('M17 số 4: so sánh B − A theo tổng, loại chi phí, từng dòng; phần chênh chỉ gồm dòng khác nhau hoặc chỉ có ở một bên', () => {
    const a = estimateTotals(lines, sheet, RATES);
    const b = estimateTotals([...lines, { code: 'L3', quantity: Q('1'), costs: [] }], new Map([[priceKey('VAT_LIEU', 'THEP'), 20_000n]]), RATES);
    const c = compareEstimates(a, b);
    expect(c.dongChenh.map((d) => [d.ma, d.co])).toEqual([['L1', 'CA_HAI'], ['L3', 'CHI_B']]);
    expect(c.dongChenh[0]!.chenhLech).toBe(b.dong[0]!.thanhTien - a.dong[0]!.thanhTien);
    expect(c.tong.tongGia.chenhLech).toBe(b.tongGia - a.tongGia);
    expect(c.theoLoai.NHAN_CONG.a).toBe(a.theoLoai.NHAN_CONG);
  });

  it('hao phí tối đa 6 chữ số lẻ, khối lượng 4 chữ số lẻ, không âm; tên phương án kế tiếp; duyệt giá mặc định ban giám đốc', () => {
    expect(parseScaled('1.1234567', 6)).toBeNull();
    expect(parseScaled('-1', 4)).toBeNull();
    expect(parseScaled('2,5', 4)).toBe(25_000n);
    expect(nextOptionName([])).toBe('A');
    expect(nextOptionName(['A', 'C'])).toBe('D');
    expect(nextOptionName(['Z'])).toBe('AA');
    expect(DEFAULT_TIERS.GIA_DU_THAU).toEqual([{ bac: 1, dieuKien: [], cap: [expect.objectContaining({ vaiTro: ['BAN_GIAM_DOC'], phamVi: 'TOAN_CONG_TY' })] }]);
  });
});

describe.skipIf(!hasDatabase)('M17-3: giá dự thầu qua API (PostgreSQL)', () => {
  let t: TestApp;
  let planning: TestUser; // phòng kế hoạch: lập, sửa, trình giá
  let board: TestUser; // ban giám đốc: duyệt giá
  let contractsDept: TestUser; // phòng hợp đồng: có DAU_THAU_XEM, không có GIA_DU_THAU_XEM
  let chiefAccountant: TestUser; // kế toán trưởng: GIA_DU_THAU_XEM
  let opportunityId: string;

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
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    const o = await t.prisma.bidOpportunity.create({ data: { code: uniq('CH-GIA'), packageName: 'Gói thầu giả lập M17-3', submissionDeadline: new Date(Date.now() + 30 * 86_400_000), requirements: {}, jvPlan: [], status: 'THAM_GIA' } });
    opportunityId = o.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M17 số 5, số 4, số 7: tổng giá qua API đúng bộ số tính tay; tăng giá thép ở phương án B không đổi phương án A; so sánh ra phần chênh tới dòng; người không có GIA_DU_THAU_XEM nhận null', async () => {
    await call('post', contractsDept, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, {}, 403);
    const a = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, { ghiChu: 'Giả định: thép theo giá tháng 11 (giả lập)' }, 201);
    expect(a).toMatchObject({ phuongAn: 'A', phienBan: 1, trangThai: 'NHAP' });
    await call('put', planning, `/dau-thau/gia-du-thau/${a.id}/dong`, { dong: [{ ...LINES.dong[1], phanTich: [{ loai: 'KHAC', ma: 'K', ten: 'Khác', haoPhi: '1' }] }] }, 400); // thiếu đơn giá
    await call('put', planning, `/dau-thau/gia-du-thau/${a.id}/dong`, LINES, 200);
    await call('put', planning, `/dau-thau/gia-du-thau/${a.id}/bang-gia`, { bangGia: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép cốt (giả lập)', donVi: 'kg', donGia: '18500' }] }, 200);
    const aFull = await call('put', planning, `/dau-thau/gia-du-thau/${a.id}`, { tyLeChiPhiChung: 650, tyLeDuPhong: 500, tyLeLoiNhuan: 300, tinhThue: true, thueSuat: 1000 }, 200);
    expect(aFull.tong).toMatchObject({ tongTrucTiep: '15780591', chiPhiChung: '1025738', duPhong: '789030', loiNhuan: '473418', tongTruocThue: '18068777', thueGtgt: '1806878', tongGia: '19875655', thanhPhanThieuGia: 0 });
    expect(aFull.dong.map((d: { ma: string; donGia: string; thanhTien: string }) => [d.ma, d.donGia, d.thanhTien])).toEqual([['L1', '995783', '12447288'], ['L2', '1000001', '3333303']]);
    expect(aFull.ghiChuCachTinh).toContain('không phải cấu trúc dự toán');

    // Số 4: phương án B chép từ A rồi tăng giá thép — A không đổi.
    const b = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, { tuGiaDuThauId: a.id }, 201);
    expect(b).toMatchObject({ phuongAn: 'B', phienBan: 1, chepTuId: a.id });
    expect(b.tong.tongGia).toBe('19875655');
    await call('put', planning, `/dau-thau/gia-du-thau/${b.id}/bang-gia`, { bangGia: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép cốt (giả lập)', donVi: 'kg', donGia: '20000' }] }, 200);
    const aAfter = await call('get', planning, `/dau-thau/gia-du-thau/${a.id}`, undefined, 200);
    expect(aAfter.tong.tongGia).toBe('19875655');
    expect(aAfter.bangGia[0].donGia).toBe('18500');
    const bAfter = await call('get', planning, `/dau-thau/gia-du-thau/${b.id}`, undefined, 200);
    expect(bAfter.dong[0].donGia).toBe('997321');
    const cmp = await call('get', chiefAccountant, `/dau-thau/co-hoi/${opportunityId}/so-sanh-gia?a=${a.id}&b=${b.id}`, undefined, 200);
    expect(cmp.dongChenh.map((d: { ma: string }) => d.ma)).toEqual(['L1']);
    expect(cmp.dongChenh[0]).toMatchObject({ noiDung: 'Bê tông cốt thép dầm (giả lập)', donGiaA: '995783', donGiaB: '997321', thanhTienA: '12447288', thanhTienB: '12466513', chenhLech: '19225' });
    expect(cmp.tong.tongTrucTiep.chenhLech).toBe('19225');
    expect(cmp.theoLoai.reduce((sum: bigint, k: { chenhLech: string }) => sum + BigInt(k.chenhLech), 0n)).toBe(19_225n);

    // Số 7 (phần che): phòng hợp đồng xem được dòng nhưng không thấy đơn giá, thành tiền, phân tích, bảng giá, tỷ lệ; không so sánh được.
    const masked = await call('get', contractsDept, `/dau-thau/gia-du-thau/${a.id}`, undefined, 200);
    expect(masked).toMatchObject({ tong: null, bangGia: null, tyLeChiPhiChung: null, tyLeLoiNhuan: null });
    expect(masked.dong[0]).toMatchObject({ ma: 'L1', khoiLuong: '12.5000', donGia: null, thanhTien: null, phanTich: null });
    const list = await call('get', contractsDept, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, undefined, 200);
    expect(list.giaDuThau.every((e: { tong: unknown }) => e.tong === null)).toBe(true);
    await call('get', contractsDept, `/dau-thau/co-hoi/${opportunityId}/so-sanh-gia?a=${a.id}&b=${b.id}`, undefined, 403);
    const seen = await call('get', chiefAccountant, `/dau-thau/gia-du-thau/${a.id}`, undefined, 200);
    expect(seen.dong[0].phanTich[0]).toMatchObject({ ma: 'THEP', nguon: 'BANG_GIA_PHUONG_AN', donGia: null, donGiaDung: '18500', haoPhi: '1.025000' });
  });

  it('duyệt giá qua luồng duyệt M14: đang chờ không sửa; ban giám đốc duyệt; bản đã duyệt không sửa, sửa = phiên bản mới chép đủ', async () => {
    const e = await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, { phuongAn: 'C' }, 201);
    await call('post', planning, `/dau-thau/gia-du-thau/${e.id}/trinh`, {}, 400); // chưa có dòng
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}/dong`, LINES, 200);
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}/bang-gia`, { bangGia: [{ loai: 'VAT_LIEU', ma: 'THEP', ten: 'Thép', donGia: '18500' }] }, 200);
    const sub = await call('post', planning, `/dau-thau/gia-du-thau/${e.id}/trinh`, {}, 201);
    expect(sub.trangThai).toBe('CHO_DUYET');
    const req = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'GIA_DU_THAU', docId: e.id } });
    expect(req).toMatchObject({ status: 'DANG_DUYET', projectId: null, amount: 15_780_591n });
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}`, { ghiChu: 'x' }, 409);
    await call('post', planning, `/dau-thau/gia-du-thau/${e.id}/quyet-dinh`, { quyetDinh: 'DUYET' }, 403);
    const ok = await call('post', board, `/dau-thau/gia-du-thau/${e.id}/quyet-dinh`, { quyetDinh: 'DUYET', yKien: 'Đồng ý giá' }, 201);
    expect(ok.trangThai).toBe('DA_DUYET');
    await call('put', planning, `/dau-thau/gia-du-thau/${e.id}/dong`, LINES, 409);
    await call('post', planning, `/dau-thau/co-hoi/${opportunityId}/gia-du-thau`, { phuongAn: 'C' }, 409);
    const v2 = await call('post', planning, `/dau-thau/gia-du-thau/${e.id}/phien-ban-moi`, {}, 201);
    expect(v2).toMatchObject({ phuongAn: 'C', phienBan: 2, trangThai: 'NHAP', chepTuId: e.id });
    expect(v2.tong.tongTrucTiep).toBe('15780591');
    expect(v2.dong).toHaveLength(2);
    await call('post', planning, `/dau-thau/gia-du-thau/${e.id}/phien-ban-moi`, {}, 409); // đã có bản nháp
    // Trả lại → về nháp; rút lại → về nháp, hủy phiên.
    await call('post', planning, `/dau-thau/gia-du-thau/${v2.id}/trinh`, {}, 201);
    const back = await call('post', board, `/dau-thau/gia-du-thau/${v2.id}/quyet-dinh`, { quyetDinh: 'TRA_LAI', yKien: 'Xem lại tỷ lệ dự phòng' }, 201);
    expect(back.trangThai).toBe('NHAP');
    await call('post', planning, `/dau-thau/gia-du-thau/${v2.id}/trinh`, {}, 201);
    expect((await call('post', planning, `/dau-thau/gia-du-thau/${v2.id}/rut-lai`, {}, 201)).trangThai).toBe('NHAP');
    const last = await t.prisma.approvalRequest.findFirstOrThrow({ where: { docType: 'GIA_DU_THAU', docId: v2.id }, orderBy: { round: 'desc' } });
    expect(last.status).toBe('HUY');
  });
});

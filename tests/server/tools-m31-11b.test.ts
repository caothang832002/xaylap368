// M31-11b (docs/64 mục 3.7, 4.2, 4.7; kiểm thử bắt buộc M31 số 12 và số 3 phần thiết bị đo; PL-55 — CANH_BAO, CHUA-DOI-CHIEU):
// nhận công cụ dụng cụ từ kho M9 — phiếu xuất đối tượng CONG_CU ghi sổ sinh NHAP_TU_KHO (theo cái: mỗi đơn vị một mã mới, giá trị ghi nhận
// = giá xuất kho chia đều, làm tròn xuống, dư vào cái cuối; theo lô: cộng tồn lô ở dự án), phiếu hoàn của nó đảo bằng HOAN_KHO khi các cái
// chưa có biến động khác, ngược lại từ chối; cảnh báo "thiết bị đo chưa đủ điều kiện đo" trên phiếu kiểm tra chất lượng.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recomputeLotBalances } from '../../app/server/src/tools/tool-calc.js';
import { splitRecordedValue } from '../../app/server/src/tools/tool-stock-link.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = 10_000n;

describe('M31-11b: hàm thuần', () => {
  it('giá trị ghi nhận từng cái: chia đều làm tròn xuống đến đồng, phần dư vào cái cuối, tổng đúng bằng giá trị dòng', () => {
    expect(splitRecordedValue(3_000_002n, 3)).toEqual([1_000_000n, 1_000_000n, 1_000_002n]);
    expect(splitRecordedValue(4_500_003n, 3)).toEqual([1_500_001n, 1_500_001n, 1_500_001n]);
    expect(splitRecordedValue(5n, 1)).toEqual([5n]);
    expect(splitRecordedValue(null, 2)).toEqual([null, null]);
    expect(splitRecordedValue(10n, 0)).toEqual([]);
  });

  it('tồn lô tính lại từ biến động: HOAN_KHO trừ ở vị trí đi', () => {
    const balances = recomputeLotBalances([
      { toolTypeId: 't', kind: 'NHAP_TU_KHO', quantity: 20n * Q, fromLocationKey: null, toLocationKey: 'DU_AN:p1' },
      { toolTypeId: 't', kind: 'HOAN_KHO', quantity: 5n * Q, fromLocationKey: 'DU_AN:p1', toLocationKey: null },
    ]);
    expect(balances.get('t|DU_AN:p1')?.quantity).toBe(15n * Q);
  });
});

describe.skipIf(!hasDatabase)('M31-11b: kiểm thử số 12 và PL-55 với PostgreSQL thật', () => {
  let t: TestApp;
  let projectId: string;
  let supply: TestUser; // phòng vật tư + thủ kho toàn công ty: danh mục vật tư, kho, phiếu nhập có giá
  let keeper: TestUser; // thủ kho dự án: phiếu xuất, phiếu hoàn
  let admin: TestUser; // quản trị: loại công cụ, hiệu chuẩn, mẫu phiếu chất lượng
  let officer: TestUser; // cán bộ chất lượng: lập phiếu kiểm tra
  let warehouseId: string;
  let drillMaterial: string;
  let shovelMaterial: string;
  let plainMaterial: string;
  let drillType: string;
  let shovelType: string;

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (công cụ từ kho M31-11b)');
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    drillMaterial = (await call('post', supply, '/vat-tu', { ma: uniq('VT-KHOAN'), ten: 'Máy khoan cầm tay giả lập', donVi: 'cái' }, 201)).id;
    shovelMaterial = (await call('post', supply, '/vat-tu', { ma: uniq('VT-XENG'), ten: 'Xẻng giả lập', donVi: 'cái' }, 201)).id;
    plainMaterial = (await call('post', supply, '/vat-tu', { ma: uniq('VT-XM'), ten: 'Xi măng giả lập', donVi: 'tấn' }, 201)).id;
    drillType = (await call('post', admin, '/cong-cu/loai', { ma: uniq('KHOAN'), ten: 'Máy khoan', nhom: 'Dụng cụ điện cầm tay', donVi: 'cái', theoDoi: 'THEO_CAI', vatTuId: drillMaterial }, 201)).id;
    shovelType = (await call('post', admin, '/cong-cu/loai', { ma: uniq('XENG'), ten: 'Xẻng', nhom: 'Dụng cụ cầm tay', donVi: 'cái', theoDoi: 'THEO_LO', vatTuId: shovelMaterial }, 201)).id;
    warehouseId = (await call('post', supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập', loai: 'CONG_TRINH', projectId }, 201)).id;
    // Hai lần nhập giá khác nhau để giá xuất trung bình không chia hết cho số cái.
    for (const [qty, cost] of [['1', '1000000'], ['2', '1000001']] as const) {
      const receipt = await call('post', supply, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-20', dong: [{ vatTuId: drillMaterial, soLuong: qty, donGia: cost }, { vatTuId: shovelMaterial, soLuong: '10', donGia: '50000' }, { vatTuId: plainMaterial, soLuong: '5', donGia: '1500000' }] }, 201);
      await call('post', supply, `/phieu-kho/${receipt.id}/ghi-so`, undefined, 201);
    }
  });

  afterAll(async () => {
    await t?.close();
  });

  const issueBody = (dong: object[]) => ({ loai: 'PHIEU_XUAT', ngay: '2026-11-25', doiTuongXuat: 'CONG_CU', dong });

  it('số 12 — lập phiếu xuất CONG_CU: vật tư chưa gắn loại công cụ, loại theo cái mà số lượng lẻ đều bị từ chối', async () => {
    const noType = await call('post', keeper, `/kho/${warehouseId}/phieu`, issueBody([{ vatTuId: plainMaterial, soLuong: '1' }]), 400);
    expect(JSON.stringify(noType)).toMatch(/chưa gắn loại công cụ dụng cụ/);
    const fraction = await call('post', keeper, `/kho/${warehouseId}/phieu`, issueBody([{ vatTuId: drillMaterial, soLuong: '1.5' }]), 400);
    expect(JSON.stringify(fraction)).toMatch(/số lượng xuất phải là số nguyên dương/);
  });

  it('số 12 — ghi sổ phiếu xuất CONG_CU sinh đúng số cái mới (giá trị = giá xuất chia đều, dư vào cái cuối) và cộng tồn lô ở dự án; phiếu hoàn đảo khi cái chưa có biến động khác, có biến động khác thì từ chối', async () => {
    const draft = await call('post', keeper, `/kho/${warehouseId}/phieu`, issueBody([{ vatTuId: drillMaterial, soLuong: '3' }, { vatTuId: shovelMaterial, soLuong: '20' }]), 201);
    const posted = await call('post', keeper, `/phieu-kho/${draft.id}/ghi-so`, undefined, 201);
    const [drillLine, shovelLine] = posted.dong as { id: string }[];
    const lineValue = (await t.prisma.stockVoucherLine.findUniqueOrThrow({ where: { id: drillLine.id } })).value;
    expect(lineValue).toBe(3_000_002n);

    const received = await t.prisma.toolMovement.findMany({ where: { sourceType: 'STOCK_VOUCHER_LINE', sourceId: drillLine.id, kind: 'NHAP_TU_KHO' } });
    expect(received).toHaveLength(3);
    const items = await t.prisma.toolItem.findMany({ where: { id: { in: received.map((m) => m.toolItemId!) } }, orderBy: { code: 'asc' } });
    expect(items.map((i) => i.toolTypeId)).toEqual([drillType, drillType, drillType]);
    expect(new Set(items.map((i) => i.code)).size).toBe(3);
    expect(items.every((i) => i.locationKind === 'DU_AN' && i.locationProjectId === projectId && i.projectId === projectId && i.condition === 'TOT')).toBe(true);
    expect(items.map((i) => i.recordedValue)).toEqual([1_000_000n, 1_000_000n, 1_000_002n]);
    const lot = await t.prisma.toolLotBalance.findUniqueOrThrow({ where: { toolTypeId_locationKey: { toolTypeId: shovelType, locationKey: `DU_AN:${projectId}` } } });
    expect(lot.quantity.toFixed(0)).toBe('20');
    // Công cụ dụng cụ không sinh khoản chi phí riêng: chỉ có bút toán xuất kho của phiếu (nguồn KHO_XUAT), không có nguồn công cụ.
    const costSources = await t.prisma.costEntry.findMany({ where: { projectId }, select: { source: true } });
    expect(costSources.every((c) => c.source === 'KHO_XUAT')).toBe(true);

    // Hoàn 1 khoan + 5 xẻng: đảo bằng HOAN_KHO, cái mã lớn nhất ngừng dùng, tồn lô còn 15.
    const back = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-11-26', phieuGocId: draft.id, dong: [{ dongGocId: drillLine.id, soLuong: '1' }, { dongGocId: shovelLine.id, soLuong: '5' }] }, 201);
    await call('post', keeper, `/phieu-kho/${back.id}/ghi-so`, undefined, 201);
    const reversed = await t.prisma.toolMovement.findMany({ where: { kind: 'HOAN_KHO', sourceType: 'STOCK_VOUCHER_LINE', sourceId: { in: (await t.prisma.stockVoucherLine.findMany({ where: { voucherId: back.id } })).map((l) => l.id) } } });
    expect(reversed).toHaveLength(2);
    const lastDrill = await t.prisma.toolItem.findUniqueOrThrow({ where: { id: items[2].id } });
    expect(lastDrill.condition).toBe('THANH_LY');
    expect(reversed.find((m) => m.toolItemId)?.toolItemId).toBe(items[2].id);
    expect((await t.prisma.toolLotBalance.findUniqueOrThrow({ where: { id: lot.id } })).quantity.toFixed(0)).toBe('15');

    // Cái thứ hai đã có biến động khác (giả lập một lần báo hỏng sau khi nhận) → hoàn 2 khoan bị từ chối, phiếu hoàn vẫn nháp.
    await t.prisma.toolMovement.create({
      data: { projectId, kind: 'BAO_HONG', toolTypeId: drillType, toolItemId: items[1].id, quantity: '1', fromLocationKey: `DU_AN:${projectId}`, fromLocationKind: 'DU_AN', fromProjectId: projectId, fromScopeProjectId: projectId, sourceType: 'GIA_LAP', note: 'Biến động giả lập' },
    });
    const back2 = await call('post', keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_HOAN', ngay: '2026-11-27', phieuGocId: draft.id, dong: [{ dongGocId: drillLine.id, soLuong: '2' }] }, 201);
    const refused = await call('post', keeper, `/phieu-kho/${back2.id}/ghi-so`, undefined, 409);
    expect(JSON.stringify(refused)).toMatch(/chỉ còn 1\/2 cái/);
    expect((await t.prisma.stockVoucher.findUniqueOrThrow({ where: { id: back2.id } })).status).toBe('NHAP');
    expect(await t.prisma.toolMovement.count({ where: { kind: 'HOAN_KHO', toolTypeId: drillType } })).toBe(1);
    expect((await t.prisma.toolItem.findUniqueOrThrow({ where: { id: items[0].id } })).condition).toBe('TOT');
    // Không còn bút toán kho nào của phiếu hoàn bị từ chối.
    expect(await t.prisma.stockEntry.count({ where: { voucherId: back2.id } })).toBe(0);
  });

  it('số 3 (phần thiết bị đo, PL-55): thiết bị đo quá hạn hoặc lần hiệu chuẩn gần nhất không đạt → phiếu kiểm tra chất lượng có cảnh báo, không chặn; thiết bị còn hạn không cảnh báo', async () => {
    const meterType = (await call('post', admin, '/cong-cu/loai', { ma: uniq('THUOC'), ten: 'Thước kẹp điện tử', nhom: 'Thiết bị đo đạc', donVi: 'cái', theoDoi: 'THEO_CAI', canHieuChuan: true, chuKyHieuChuanThang: 12 }, 201)).id;
    const opening = await call('post', admin, '/cong-cu/nhap-dau-ky', { khoId: warehouseId, dong: [{ loaiId: meterType, soLuong: 3 }] }, 201);
    const [failed, expired, fine] = opening.cai as { id: string; ma: string }[];
    await call('post', admin, `/cong-cu/cai/${failed.id}/hieu-chuan`, { ngay: '2026-11-01', ketQua: 'KHONG_DAT', donViThucHien: 'Trung tâm đo lường giả lập' }, 201);
    await call('post', admin, `/cong-cu/cai/${expired.id}/hieu-chuan`, { ngay: '2025-01-01', ketQua: 'DAT', hanTiepTheo: '2025-12-31', donViThucHien: 'Trung tâm đo lường giả lập' }, 201);
    await call('post', admin, `/cong-cu/cai/${fine.id}/hieu-chuan`, { ngay: '2026-11-01', ketQua: 'DAT', hanTiepTheo: '2099-11-01', donViThucHien: 'Trung tâm đo lường giả lập' }, 201);

    const tpl = await call('post', admin, '/an-toan/mau-kiem-tra', { ma: uniq('PKCL'), ten: 'Phiếu kiểm tra kích thước (giả lập)', nhom: 'CHAT_LUONG', tanSuat: 'DOT_XUAT', cacMuc: [{ noiDung: 'Kích thước tiết diện', mucDo: 'TRUNG_BINH', batBuocAnh: false }] }, 201);
    await call('post', admin, `/an-toan/mau-kiem-tra/${tpl.id}/hieu-luc`, {}, 201);
    const ins = await call('post', officer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: uniq('khoa-ktcl'), mauId: tpl.id, viTri: 'Dầm D1', thietBiDoIds: [failed.id, expired.id, fine.id] }, 201);
    const pl55 = (ins.canhBao as string[]).filter((w) => w.startsWith('PL-55'));
    expect(pl55).toHaveLength(2);
    expect(pl55.join(' ')).toContain(failed.ma);
    expect(pl55.join(' ')).toContain(expired.ma);
    expect(pl55.join(' ')).not.toContain(fine.ma);
    expect(pl55.join(' ')).toMatch(/chưa đủ điều kiện đo/);
    // Không chặn: chấm mục và gửi được, cảnh báo ghi vào phiếu.
    await call('put', officer, `/chat-luong/kiem-tra/${ins.id}`, { ketQua: [{ mucId: tpl.cacMuc[0].id, ketQua: 'DAT' }] }, 200);
    const sent = await call('post', officer, `/chat-luong/kiem-tra/${ins.id}/gui`, { ketQuaChung: 'DAT' }, 201);
    expect(sent.trangThai).toBe('DA_GUI');
    expect((sent.canhBao as string[]).filter((w) => w.startsWith('PL-55'))).toHaveLength(2);
    // Bỏ thiết bị hỏng khỏi phiếu nháp khác thì hết cảnh báo.
    const clean = await call('post', officer, `/du-an/${projectId}/chat-luong/kiem-tra`, { khoaDongBo: uniq('khoa-ktcl'), mauId: tpl.id, thietBiDoIds: [fine.id] }, 201);
    expect((clean.canhBao as string[]).some((w) => w.startsWith('PL-55'))).toBe(false);
  });
});

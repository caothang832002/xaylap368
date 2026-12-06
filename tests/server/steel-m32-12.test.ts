// M32-12 (docs/67 mục 3.6, 4.7; kiểm thử bắt buộc M32 số 16): thép quy đổi — đường kính, đơn trọng ở danh mục vật tư; dòng phiếu kho nhập theo
// mét dài, máy chủ ra kg/tấn làm tròn một lần nửa lên; thành tiền làm tròn đến đồng một lần; đổi đơn trọng không đổi phiếu cũ; kiểm đơn vị
// kg/tấn; chặn đổi đơn vị chính khi đã có phiếu. Đơn trọng trong bài là số giả lập, không dùng làm tham chiếu.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lineAmount } from '../../app/server/src/money/money.js';
import { kgPerUnit, lengthToQuantity, MASS_UNIT_ERROR, quantityToLength, steelProblem } from '../../app/server/src/stock/steel-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = 10_000n;

describe('M32-12: hàm thuần thép quy đổi', () => {
  it('bài 16: 1.234,5 m × 0,888 kg/m → 1.096,2360 kg; 1,0962 tấn nếu đơn vị chính là tấn; làm tròn một lần nửa lên', () => {
    expect(lengthToQuantity(12_345_000n, 8_880n, 'kg')).toBe(10_962_360n);
    expect(lengthToQuantity(12_345_000n, 8_880n, 'tấn')).toBe(10_962n);
    expect(lengthToQuantity(12_345_000n, 8_880n, 'Tấn')).toBe(10_962n);
    // Nửa lên: 0,5 m × 0,0001 kg/m = 0,00005 kg → 0,0001 kg; số âm (phiếu điều chỉnh) làm tròn đối xứng.
    expect(lengthToQuantity(5_000n, 1n, 'kg')).toBe(1n);
    expect(lengthToQuantity(4_999n, 1n, 'kg')).toBe(0n);
    expect(lengthToQuantity(-5_000n, 1n, 'kg')).toBe(-1n);
    // Làm tròn một lần ở cuối (không làm tròn kg rồi mới đổi tấn).
    expect(lengthToQuantity(56_300_000n, 8_880n, 'tấn')).toBe(49_994n); // 5.630 m × 0,888 = 4.999,44 kg → 4,9994 tấn
    expect(() => lengthToQuantity(1n, 8_880n, 'cây')).toThrow(MASS_UNIT_ERROR);
    // Mét quy đổi ngược chỉ để xem.
    expect(quantityToLength(10_962_360n, 8_880n, 'kg')).toBe(12_345_000n);
    expect(quantityToLength(1n * Q, 8_880n, 'tấn')).toBe(11_261_261n); // 1 tấn ÷ 0,888 kg/m ≈ 1.126,1261 m
    expect(quantityToLength(1n, 0n, 'kg')).toBeNull();
    // Thành tiền làm tròn đến đồng một lần: 1.096,2360 kg × 15.555 đ/kg = 17.051.950,98 → 17.051.951.
    expect(lineAmount(10_962_360n, 15_555n)).toBe(17_051_951n);
  });

  it('bài 16 (kiểm): đơn trọng > 0 và ≤ 100; đường kính 1–100; có đơn trọng mà đơn vị không phải kg/tấn thì lỗi', () => {
    expect(kgPerUnit('kg')).toBe(1n);
    expect(kgPerUnit('tấn')).toBe(1000n);
    expect(kgPerUnit('m')).toBeNull();
    expect(steelProblem('kg', 8_880n, 12)).toBeNull();
    expect(steelProblem('cây', 8_880n, 12)).toBe(MASS_UNIT_ERROR);
    expect(steelProblem('cây', null, 12)).toBeNull();
    expect(steelProblem('kg', 0n, null)).toMatch(/lớn hơn 0/);
    expect(steelProblem('kg', 1_000_001n, null)).toMatch(/không quá 100/);
    expect(steelProblem('kg', null, 0)).toMatch(/1 đến 100/);
    expect(steelProblem('kg', null, 101)).toMatch(/1 đến 100/);
  });
});

describe.skipIf(!hasDatabase)('M32-12: danh mục vật tư, phiếu kho theo mét dài (PostgreSQL)', () => {
  let t: TestApp;
  let supply: TestUser;
  let director: TestUser;
  let siteId: string;
  let steel: string;
  let steelTon: string;

  const call = async (method: 'get' | 'post' | 'patch' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    const projectId = await createProject(t.prisma, 'Dự án thép quy đổi giả lập');
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    siteId = (await call('post', supply, '/kho', { ma: uniq('KCT'), ten: 'Kho thép giả lập', loai: 'CONG_TRINH', projectId }, 201)).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 16: danh mục — đường kính, đơn trọng; có đơn trọng mà đơn vị không phải kg/tấn thì 400; đổi đơn trọng ghi AuditLog', async () => {
    await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép giả lập sai đơn vị', donVi: 'cây', donTrongKgM: '0.888' }, 400);
    await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép giả lập đơn trọng 0', donVi: 'kg', donTrongKgM: '0' }, 400);
    await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép giả lập đường kính sai', donVi: 'kg', duongKinhMm: 0 }, 400);
    const created = await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép D12 giả lập', donVi: 'kg', nhom: 'Thép', duongKinhMm: 12, donTrongKgM: '0.888' }, 201);
    expect(created).toMatchObject({ duongKinhMm: 12, donTrongKgM: '0.8880' });
    steel = created.id;
    steelTon = (await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép D12 giả lập (tấn)', donVi: 'tấn', duongKinhMm: 12, donTrongKgM: '0.888' }, 201)).id;
    // Không có đơn trọng mặc định: vật tư không nhập thì để trống.
    const plain = await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Cát giả lập', donVi: 'm3' }, 201);
    expect(plain).toMatchObject({ duongKinhMm: null, donTrongKgM: null });
    // Đổi đơn vị sang loại không phải kg/tấn khi còn đơn trọng thì lỗi.
    await call('patch', supply, `/vat-tu/${plain.id}`, { donTrongKgM: '1.5' }, 400);
  });

  it('bài 16: phiếu nhập theo mét dài — máy chủ tính kg/tấn, chụp đơn trọng; thành tiền làm tròn một lần; đổi đơn trọng không đổi phiếu cũ', async () => {
    const voucher = await call('post', supply, `/kho/${siteId}/phieu`, {
      loai: 'PHIEU_NHAP', ngay: '2026-11-02', soChungTu: 'BBGN giả lập',
      dong: [
        { vatTuId: steel, soMetDai: '1234,5', donGia: '15555' },
        { vatTuId: steelTon, soMetDai: '1234.5', donGia: '15555000' },
      ],
    }, 201);
    const view = await call('get', director, `/phieu-kho/${voucher.id}`, undefined, 200);
    expect(view.dong[0]).toMatchObject({ soLuong: '1096.2360', soMetDai: '1234.5000', donTrongDaDung: '0.8880', metDaiQuyDoi: '1234.5000' });
    expect(view.dong[1]).toMatchObject({ soLuong: '1.0962', soMetDai: '1234.5000', donTrongDaDung: '0.8880' });
    await call('post', supply, `/phieu-kho/${voucher.id}/ghi-so`, undefined, 201);
    const posted = await call('get', director, `/phieu-kho/${voucher.id}`, undefined, 200);
    expect(posted.dong[0].giaTri).toBe('17051951'); // 1.096,2360 × 15.555 = 17.051.950,98 → làm tròn một lần
    expect(posted.dong[1].giaTri).toBe('17051391'); // 1,0962 × 15.555.000 = 17.051.391
    // Đổi đơn trọng ở danh mục: phiếu cũ giữ đơn trọng đã chụp; AuditLog ghi cũ – mới.
    await call('patch', supply, `/vat-tu/${steel}`, { donTrongKgM: '0.9' }, 200);
    const after = await call('get', director, `/phieu-kho/${voucher.id}`, undefined, 200);
    expect(after.dong[0]).toMatchObject({ soLuong: '1096.2360', donTrongDaDung: '0.8880' });
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'Material', entityId: steel, action: 'SUA' }, orderBy: { at: 'desc' } });
    expect(JSON.stringify(audit?.before)).toContain('0.888');
    expect(JSON.stringify(audit?.after)).toContain('0.9');
    // Vật tư đã có phiếu thì không đổi đơn vị chính.
    await call('patch', supply, `/vat-tu/${steel}`, { donVi: 'tấn' }, 409);
  });

  it('nhập theo mét: vật tư chưa có đơn trọng thì lỗi; ghi cả số lượng lẫn số mét thì lỗi; phiếu nháp cũng chặn đổi đơn vị', async () => {
    const sand = (await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép chưa có đơn trọng giả lập', donVi: 'kg' }, 201)).id;
    const bad = await call('post', supply, `/kho/${siteId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-03', dong: [{ vatTuId: sand, soMetDai: '10', donGia: '1000' }] }, 400);
    expect(JSON.stringify(bad)).toContain('chưa có đơn trọng');
    await call('post', supply, `/kho/${siteId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-03', dong: [{ vatTuId: steelTon, soLuong: '1', soMetDai: '10', donGia: '1000' }] }, 400);
    await call('post', supply, `/kho/${siteId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-03', dong: [{ vatTuId: steelTon, donGia: '1000' }] }, 400);
    const fresh = (await call('post', supply, '/vat-tu', { ma: uniq('TG'), ten: 'Thép giả lập phiếu nháp', donVi: 'kg', donTrongKgM: '2.466' }, 201)).id;
    await call('post', supply, `/kho/${siteId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-11-03', dong: [{ vatTuId: fresh, soMetDai: '100', donGia: '1000' }] }, 201);
    await call('patch', supply, `/vat-tu/${fresh}`, { donVi: 'tấn' }, 409);
  });
});

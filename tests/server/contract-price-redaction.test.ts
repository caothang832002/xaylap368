// GD-25a (góp ý GY-0006): thủ kho bị lộ đơn giá hợp đồng nhận thầu qua API. Giao diện kho không hiện cột giá, nhưng
// GET /hop-dong/:id/boq vẫn trả unitPrice, amount. Quy tắc ở máy chủ (docs/40 mục 5 — che trường ở máy chủ, áp cho mọi đường ra):
// đơn giá, thành tiền của hợp đồng NHẬN THẦU chỉ trả cho người có quyền xem tiền theo đơn giá nhận thầu ở dự án đó
// (SAN_LUONG_XEM — docs/54 mục 5), hoặc quyền xem đơn giá giao thầu (rộng hơn), hoặc quyền sửa hợp đồng, BOQ. Người khác nhận null
// kèm cờ daCheDonGia (như đơn giá giao thầu). Không đổi quyền của vai trò nào.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { outputContextFor, toOutput } from '../../app/server/src/access/redaction.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

type Row = Record<string, unknown>;

describe('GD-25a: che đơn giá hợp đồng nhận thầu theo quyền (hàm thuần)', () => {
  const ctx = (roles: UserContext['roles'], grants: UserContext['grants'] = []) => ({ userId: 'u', roles, grants }) as unknown as UserContext;
  // Dòng phát sinh (ContractChangeLine) của hợp đồng nhận thầu: cùng quy tắc với dòng BOQ, dòng kỳ thanh toán.
  const changeLine = { projectId: 'p1', contractId: 'c1', isSubcontract: false, quantity: '2.0000', unitPrice: 1_500_000n, amount: 3_000_000n, approvedUnitPrice: 1_400_000n, approvedAmount: 2_800_000n };

  it('GD-25a: thủ kho, kỹ thuật hiện trường không nhận đơn giá, thành tiền nhận thầu; khối lượng vẫn còn', () => {
    for (const role of ['THU_KHO', 'KY_THUAT_HIEN_TRUONG', 'DOI_TRUONG', 'PHONG_VAT_TU'] as const) {
      const out = toOutput(changeLine, outputContextFor(ctx([{ role, projectId: 'p1' }]))) as Row;
      expect(out, role).toMatchObject({ quantity: '2.0000', unitPrice: null, amount: null, approvedUnitPrice: null, approvedAmount: null, daCheDonGia: true });
    }
  });

  it('GD-25a: vai có quyền (chỉ huy trưởng, phòng hợp đồng, kế toán, giám đốc dự án) vẫn nhận giá; quyền ở dự án khác không mở', () => {
    for (const role of ['CHI_HUY_TRUONG', 'PHONG_HOP_DONG', 'KE_TOAN', 'GIAM_DOC_DU_AN'] as const) {
      const out = toOutput(changeLine, outputContextFor(ctx([{ role, projectId: 'p1' }]))) as Row;
      expect(out, role).toMatchObject({ unitPrice: '1500000', amount: '3000000', approvedAmount: '2800000' });
      expect(out.daCheDonGia, role).toBeUndefined();
      const other = toOutput(changeLine, outputContextFor(ctx([{ role, projectId: 'p2' }]))) as Row;
      expect(other, `${role} ở dự án khác`).toMatchObject({ unitPrice: null, amount: null, daCheDonGia: true });
    }
    // Cấp riêng XEM_DON_GIA_GIAO_THAU cho một thủ kho (quyền rộng hơn) thì thấy cả đơn giá nhận thầu ở dự án đó.
    const granted = toOutput(changeLine, outputContextFor(ctx([{ role: 'THU_KHO', projectId: 'p1' }], [{ projectId: 'p1', permission: 'XEM_DON_GIA_GIAO_THAU' }]))) as Row;
    expect(granted).toMatchObject({ unitPrice: '1500000', amount: '3000000' });
  });

  it('GD-25a: đơn giá giao thầu giữ nguyên quy tắc cũ — chỉ huy trưởng vẫn không thấy nếu không được cấp', () => {
    const sub = { ...changeLine, isSubcontract: true };
    expect(toOutput(sub, outputContextFor(ctx([{ role: 'CHI_HUY_TRUONG', projectId: 'p1' }])))).toMatchObject({ unitPrice: null, daCheDonGia: true });
    expect(toOutput(sub, outputContextFor(ctx([{ role: 'PHONG_HOP_DONG', projectId: 'p1' }])))).toMatchObject({ unitPrice: '1500000' });
  });
});

describe.skipIf(!hasDatabase)('GD-25a: API hợp đồng nhận thầu không lộ đơn giá cho vai không có quyền', () => {
  let t: TestApp;
  let projectId: string;
  let contractId: string;
  let editor: TestUser;
  let director: TestUser;
  let storekeeper: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let accountant: TestUser;
  let periodId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (GD-25a)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    storekeeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (GD-25a)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, GD-25a)', ['THANH_VIEN_LIEN_DANH'], true);
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-GD25A-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '3000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }, { ma: 'P2', ten: 'Hạng mục chung', loaiGia: 'TRON_GOI', thuTu: 2 }],
    });
    contractId = main.id;
    const version = main.versions[0].id;
    const [p1, p2] = [main.parts.find((p) => p.code === 'P1')!, main.parts.find((p) => p.code === 'P2')!];
    await api(t.app, editor).post(`/phien-ban/${version}/boq`, { phanId: p1.id, maHieu: 'GLC.BT4', noiDung: 'Bê tông xà mũ C35 (giả lập)', donVi: 'm3', khoiLuong: '26.526', donGia: '2560000' }).expect(201);
    const lump = (await api(t.app, editor).post(`/phien-ban/${version}/boq`, { phanId: p2.id, noiDung: 'Lán trại (giả lập)', donVi: 'trọn gói', khoiLuong: '1', donGia: '1000000001' }).expect(201)).body.lineKey as string;
    await activateViaApi(t.app, editor, director, version, { ngayHieuLuc: '2026-08-01' });
    const period = (await api(t.app, editor).post(`/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body;
    periodId = period.id;
    await api(t.app, editor).put(`/thanh-toan/ky/${periodId}`, { dong: [{ dongBoqKey: lump, tyLeLuyKe: 2_500 }] }).expect(200);
  });

  afterAll(async () => {
    await t?.close();
  });

  const boqOf = async (user: TestUser) => (await api(t.app, user).get(`/hop-dong/${contractId}/boq`).expect(200)).body as { dong: Row[]; tong: string | null };

  it('GD-25a (GY-0006): thủ kho gọi GET /hop-dong/:id/boq không nhận unitPrice, amount, tổng; vẫn có khối lượng để chọn dòng BOQ', async () => {
    for (const user of [storekeeper, engineer]) {
      const body = await boqOf(user);
      expect(body.dong).toHaveLength(2);
      const line = body.dong.find((l) => l.code === 'GLC.BT4')!;
      expect(line).toMatchObject({ description: 'Bê tông xà mũ C35 (giả lập)', unit: 'm3', quantity: '26.526', unitPrice: null, amount: null, daCheDonGia: true });
      expect(body.tong).toBeNull();
      expect(JSON.stringify(body)).not.toContain('2560000');
      expect(JSON.stringify(body)).not.toContain('67906560');
    }
  });

  it('GD-25a: chỉ huy trưởng, phòng hợp đồng, kế toán vẫn nhận đơn giá, thành tiền, tổng như cũ', async () => {
    for (const user of [chief, editor, accountant, director]) {
      const body = await boqOf(user);
      const line = body.dong.find((l) => l.code === 'GLC.BT4')!;
      expect(line).toMatchObject({ unitPrice: '2560000', amount: '67906560' }); // 26,526 × 2.560.000 = 67.906.560
      expect(line.daCheDonGia).toBeUndefined();
      expect(body.tong).toBe('1067906561');
    }
  });

  it('GD-25a: xuất Excel BOQ của thủ kho không có cột giá; của chỉ huy trưởng có', async () => {
    const download = async (user: TestUser) => {
      const file = await api(t.app, user)
        .get(`/hop-dong/${contractId}/boq/xuat-excel`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.body as ArrayBuffer);
      return wb.worksheets[0].getSheetValues().flat().map(String).join(' | ');
    };
    const hidden = await download(storekeeper);
    expect(hidden).toContain('Bê tông xà mũ C35 (giả lập)');
    expect(hidden).not.toContain('2560000');
    expect(hidden).not.toContain('67906560');
    expect(hidden).toContain('(không có quyền xem)');
    const shown = await download(chief);
    expect(shown).toContain('2560000');
    expect(shown).toContain('67906560');
  });

  it('GD-25a: kỳ thanh toán hợp đồng nhận thầu — thủ kho không nhận đơn giá, giá trị dòng, tổng; chỉ huy trưởng nhận như cũ', async () => {
    const hidden = (await api(t.app, storekeeper).get(`/thanh-toan/ky/${periodId}`).expect(200)).body;
    expect(hidden.daCheDonGia).toBe(true);
    expect(hidden.tong).toBeNull();
    expect(hidden.tongHop).toBeNull();
    for (const row of hidden.dong as Row[]) {
      expect(row).toMatchObject({ unitPrice: null, lineValue: null, amount: null, previousAmount: null, cumulativeAmount: null, daCheDonGia: true });
    }
    expect(JSON.stringify(hidden)).not.toContain('1000000001');
    const list = (await api(t.app, storekeeper).get(`/hop-dong/${contractId}/thanh-toan/ky`).expect(200)).body as Row[];
    expect(list[0]).toMatchObject({ giaTriKyNay: null, luyKeDenKyNay: null, daCheDonGia: true });

    const shown = (await api(t.app, chief).get(`/thanh-toan/ky/${periodId}`).expect(200)).body;
    expect(shown.daCheDonGia).toBeUndefined();
    expect(shown.tong.giaTriKyNay).toBe('250000000'); // 25% × 1.000.000.001 = 250.000.000,25 → 250.000.000
    expect((shown.dong as Row[]).find((r) => r.loaiGia === 'TRON_GOI')).toMatchObject({ unitPrice: '1000000001', lineValue: '1000000001', amount: '250000000' });
  });

  it('GD-25a: báo cáo "Phát sinh so hợp đồng" và "So sánh giao – nhận" — thủ kho không nhận cột tiền nhận thầu; chỉ huy trưởng nhận', async () => {
    type Report = { cot: { ma: string }[]; daCheCot: boolean; dong: { key: string; o: Row; nguon: Row }[]; tong: Row };
    const run = async (user: TestUser, code: string) => (await api(t.app, user).get(`/bao-cao/${code}?projectId=${projectId}`).expect(200)).body as Report;
    const money = ['giaTriDeNghi', 'giaTriChapThuan', 'giaTri', 'giaTriChenh'];
    const hidden = await run(storekeeper, 'PHAT_SINH_SO_HOP_DONG');
    expect(hidden.daCheCot).toBe(true);
    expect(hidden.cot.map((c) => c.ma)).not.toEqual(expect.arrayContaining(['giaTri']));
    expect(hidden.dong.length).toBeGreaterThan(0);
    for (const r of hidden.dong) for (const k of money) expect(r.o[k], k).toBeUndefined();
    expect(JSON.stringify(hidden)).not.toContain('67906560');
    const key = hidden.dong.find((r) => r.o.loaiDong === 'Dòng BOQ')!.key;
    await api(t.app, storekeeper).get(`/bao-cao/PHAT_SINH_SO_HOP_DONG/nguon?projectId=${projectId}&dongKey=${encodeURIComponent(key)}&cot=giaTri`).expect(403);
    const shown = await run(chief, 'PHAT_SINH_SO_HOP_DONG');
    expect(shown.daCheCot).toBe(false);
    expect(shown.dong.find((r) => r.key === key)!.o.giaTri).toBe('67906560');

    const cmpHidden = await run(storekeeper, 'SO_SANH_GIAO_NHAN');
    expect(cmpHidden.daCheCot).toBe(true);
    expect(cmpHidden.cot.map((c) => c.ma)).not.toContain('donGiaNhanThau');
    for (const r of cmpHidden.dong) expect(r.o.donGiaNhanThau).toBeUndefined();
    expect(cmpHidden.tong.thanhTienThanhToanNhanThau).toBeUndefined();
    expect(JSON.stringify(cmpHidden)).not.toContain('2560000');
    const cmpShown = await run(chief, 'SO_SANH_GIAO_NHAN');
    expect(cmpShown.cot.map((c) => c.ma)).toContain('donGiaNhanThau');
    expect(cmpShown.dong.some((r) => r.o.donGiaNhanThau === '2560000')).toBe(true);
  });

  it('GD-25a: lịch sử nhập BOQ, tổng của hợp đồng — thủ kho không nhận số tiền tổng hợp từ đơn giá', async () => {
    // Giá trị trước/sau của lịch sử có thể chứa tổng tiền suy ra từ đơn giá (nhập BOQ Excel): thủ kho chỉ thấy ai làm gì, lúc nào.
    const hidden = (await api(t.app, storekeeper).get(`/hop-dong/${contractId}/lich-su`).expect(200)).body as Row[];
    expect(hidden.length).toBeGreaterThan(0);
    for (const e of hidden) expect(e).toMatchObject({ before: null, after: null, daCheChiTiet: true });
    const shown = (await api(t.app, chief).get(`/hop-dong/${contractId}/lich-su`).expect(200)).body as Row[];
    expect(shown.some((e) => e.daCheChiTiet)).toBe(false);
  });
});

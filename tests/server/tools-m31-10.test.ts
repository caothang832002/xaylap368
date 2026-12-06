// M31-10 (docs/64 mục 3.7, 4.7, 5; kiểm thử bắt buộc số 11):
// Công cụ dụng cụ — danh mục, từng cái (CHECK đúng một vị trí), tồn lô, biến động chỉ thêm (trigger chặn sửa/xóa),
// phiếu cấp phát – thu hồi (ba cách ký nhận), phiếu điều chuyển hai bước (nhận đủ, nhận thiếu sinh biên bản mất nháp / trả về nơi gửi),
// nhập đầu kỳ (tay và Excel), quyền CONG_CU_* (trừ giá), cấu hình congCu.
// Dữ liệu trong tệp này đều là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  isIssueSlipOverdueForSign,
  locationKey,
  parseOpeningExcel,
  recomputeLotBalances,
  validateSingleLocation,
  type OpeningTypeRef,
} from '../../app/server/src/tools/tool-calc.js';
import { DEFAULT_TOOL_CONFIG } from '../../app/server/src/tools/tool-config.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = 10_000n;

async function makeExcelBuffer(rows: (string | number | null)[][], sheetName = 'CongCu'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------------------------------------------------------------------------
// 1. Kiểm thử hàm thuần & ma trận quyền (không cần CSDL)
// ---------------------------------------------------------------------------

describe('M31-10: quyền CONG_CU_* và hàm thuần công cụ dụng cụ', () => {
  it('ma trận quyền CONG_CU_* khớp docs/64 mục 5 (CONG_CU_XEM_GIA thêm ở M31-11)', () => {
    expect(PERMISSIONS).toContain('CONG_CU_XEM');
    expect(PERMISSIONS).toContain('CONG_CU_CAP_PHAT');
    expect(PERMISSIONS).toContain('CONG_CU_KIEM_KE_DUYET');
    expect(PERMISSIONS).toContain('CONG_CU_DANH_MUC');
    expect(PERMISSIONS).toContain('CONG_CU_XEM_GIA');

    for (const role of ['QUAN_TRI', 'THU_KHO', 'CHI_HUY_TRUONG', 'DOI_TRUONG', 'PHONG_THIET_BI', 'PHONG_VAT_TU'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('CONG_CU_XEM');
    }
    for (const role of ['QUAN_TRI', 'THU_KHO', 'CHI_HUY_TRUONG', 'PHONG_THIET_BI'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('CONG_CU_CAP_PHAT');
    }
    expect(ROLE_PERMISSIONS.DOI_TRUONG).not.toContain('CONG_CU_CAP_PHAT');
    expect(ROLE_PERMISSIONS.PHONG_VAT_TU).not.toContain('CONG_CU_CAP_PHAT');

    for (const role of ['QUAN_TRI', 'CHI_HUY_TRUONG', 'PHONG_THIET_BI'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('CONG_CU_KIEM_KE_DUYET');
    }
    for (const role of ['QUAN_TRI', 'PHONG_THIET_BI', 'PHONG_VAT_TU'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('CONG_CU_DANH_MUC');
    }
    expect(ROLE_PERMISSIONS.THU_KHO).not.toContain('CONG_CU_DANH_MUC');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('CONG_CU_DANH_MUC');
    for (const ext of ['THAU_PHU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const) {
      expect(ROLE_PERMISSIONS[ext].filter((p) => p.startsWith('CONG_CU_'))).toEqual([]);
    }
  });

  it('validateSingleLocation chấp nhận đúng một vị trí và chặn 0 hoặc 2 vị trí', () => {
    expect(validateSingleLocation({ locationKind: 'KHO', warehouseId: 'w1', scopeProjectId: null })).toBeNull();
    expect(validateSingleLocation({ locationKind: 'DANG_CHUYEN', transferId: 't1', scopeProjectId: null })).toBeNull();
    expect(validateSingleLocation({ locationKind: 'KHO', warehouseId: 'w1', holderUserId: 'u1', scopeProjectId: null })).not.toBeNull();
    expect(validateSingleLocation({ locationKind: 'KHO', scopeProjectId: null })).not.toBeNull();
    expect(validateSingleLocation({ locationKind: 'DANG_CHUYEN', warehouseId: 'w1', scopeProjectId: null })).not.toBeNull();
    expect(locationKey({ locationKind: 'NGUOI_DUNG', holderUserId: 'u1', scopeProjectId: 'p1' })).toBe('NGUOI_DUNG:u1:p1');
  });

  it('recomputeLotBalances tính lại chính xác tồn dùng được và tồn hỏng từ sổ biến động', () => {
    const map = recomputeLotBalances([
      { toolTypeId: 't1', kind: 'NHAP_DAU_KY', quantity: 20n * Q, fromLocationKey: null, toLocationKey: 'KHO:w1' },
      { toolTypeId: 't1', kind: 'CAP_PHAT', quantity: 8n * Q, fromLocationKey: 'KHO:w1', toLocationKey: 'TO_DOI:c1:p1' },
      { toolTypeId: 't1', kind: 'THU_HOI', quantity: 3n * Q, fromLocationKey: 'TO_DOI:c1:p1', toLocationKey: 'KHO:w1' },
      { toolTypeId: 't1', kind: 'BAO_HONG', quantity: 1n * Q, fromLocationKey: 'KHO:w1', toLocationKey: 'KHO:w1' },
      { toolTypeId: 't1', kind: 'DIEU_CHUYEN_DI', quantity: 5n * Q, fromLocationKey: 'KHO:w1', toLocationKey: 'DANG_CHUYEN:tr1' },
      { toolTypeId: 't1', kind: 'DIEU_CHUYEN_DEN', quantity: 4n * Q, fromLocationKey: 'DANG_CHUYEN:tr1', toLocationKey: 'KHO:w2' },
    ]);
    // KHO:w1 = 20 - 8 + 3 - 1 - 5 = 9 dùng được, 1 hỏng
    expect(map.get('t1|KHO:w1')).toEqual({ toolTypeId: 't1', locationKey: 'KHO:w1', quantity: 9n * Q, damagedQuantity: 1n * Q });
    expect(map.get('t1|TO_DOI:c1:p1')).toEqual({ toolTypeId: 't1', locationKey: 'TO_DOI:c1:p1', quantity: 5n * Q, damagedQuantity: 0n });
    expect(map.get('t1|DANG_CHUYEN:tr1')).toEqual({ toolTypeId: 't1', locationKey: 'DANG_CHUYEN:tr1', quantity: 1n * Q, damagedQuantity: 0n });
    expect(map.get('t1|KHO:w2')).toEqual({ toolTypeId: 't1', locationKey: 'KHO:w2', quantity: 4n * Q, damagedQuantity: 0n });
  });

  it('isIssueSlipOverdueForSign phát hiện phiếu chờ ký quá 2 ngày', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    expect(isIssueSlipOverdueForSign({ status: 'CHO_KY_NHAN', submittedAt: new Date('2026-11-28T11:59:00Z') }, now)).toBe(true);
    expect(isIssueSlipOverdueForSign({ status: 'CHO_KY_NHAN', submittedAt: new Date('2026-11-28T12:01:00Z') }, now)).toBe(false);
    expect(isIssueSlipOverdueForSign({ status: 'HOAN_TAT', submittedAt: new Date('2026-11-20T00:00:00Z') }, now)).toBe(false);
  });

  it('parseOpeningExcel đọc đúng dòng hợp lệ và báo lỗi rõ dòng sai', () => {
    const types = new Map<string, OpeningTypeRef>([
      ['mk', { id: 'id-mk', code: 'MK', name: 'Máy khoan', trackingMode: 'THEO_CAI', active: true }],
      ['xeng', { id: 'id-x', code: 'XENG', name: 'Xẻng', trackingMode: 'THEO_LO', active: true }],
    ]);
    const res = parseOpeningExcel(
      [
        {
          name: 'DauKy',
          rows: [
            ['Mã loại', 'Số lượng', 'Mã cái', 'Tình trạng', 'Ngày đưa vào dùng'],
            ['MK', 1, 'CC-TEST-01', 'Tốt', '2026-11-01'],
            ['XENG', 15, null, 'Tốt', null],
            ['KHONG_CO', 1, null, null, null],
            ['MK', 1, 'CC-TEST-01', 'Tốt', null], // trùng mã cái
          ],
        },
      ],
      types,
      { defaultTarget: { kind: 'KHO', warehouseId: 'w1', projectId: null, scopeProjectId: 'p1' } },
    );
    expect(res.rowCount).toBe(4);
    expect(res.rows).toHaveLength(2);
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0]).toContain('KHONG_CO');
    expect(res.errors[1]).toContain('bị lặp');
    expect(DEFAULT_TOOL_CONFIG.soNgayNhacHieuChuan).toBe(15);
  });
});

// ---------------------------------------------------------------------------
// 2. Kiểm thử tích hợp với PostgreSQL thật — Kiểm thử bắt buộc số 11
// ---------------------------------------------------------------------------

describe.skipIf(!hasDatabase)('M31-10: kiểm thử số 11 — vị trí, biến động, cấp phát, điều chuyển, nhập Excel', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let warehouseA: string;
  let warehouseB: string;
  let warehouseCompany: string;

  let equipmentMgr: TestUser; // PHONG_THIET_BI toàn công ty (CONG_CU_DANH_MUC, CONG_CU_CAP_PHAT, CONG_CU_XEM)
  let storekeeperA: TestUser; // THU_KHO dự án A
  let storekeeperB: TestUser; // THU_KHO dự án B
  let crewLeaderA: TestUser; // DOI_TRUONG dự án A
  let receiverUser: TestUser; // KY_THUAT_HIEN_TRUONG dự án A (KHÔNG có CONG_CU_XEM)
  let otherCrewLeaderA: TestUser; // DOI_TRUONG của tổ khác tại dự án A

  let crewAId: string;
  let crewOtherId: string;
  let workerAId: string;

  let drillTypeId: string; // THEO_CAI
  let shovelTypeId: string; // THEO_LO
  let drillCode: string;
  let shovelCode: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án Công cụ A');
    projectB = await createProject(ctx.prisma, 'Dự án Công cụ B');

    equipmentMgr = await createUser(ctx.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    storekeeperA = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    storekeeperB = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectB }]);
    crewLeaderA = await createUser(ctx.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    otherCrewLeaderA = await createUser(ctx.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    receiverUser = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);

    const whA = await ctx.prisma.warehouse.create({
      data: { code: uniq('KCC-A'), name: 'Kho công trình A', kind: 'CONG_TRINH', projectId: projectA },
    });
    const whB = await ctx.prisma.warehouse.create({
      data: { code: uniq('KCC-B'), name: 'Kho công trình B', kind: 'CONG_TRINH', projectId: projectB },
    });
    const whCty = await ctx.prisma.warehouse.create({
      data: { code: uniq('KCC-CTY'), name: 'Kho công ty', kind: 'CONG_TY', projectId: null },
    });
    warehouseA = whA.id;
    warehouseB = whB.id;
    warehouseCompany = whCty.id;

    const crewA = await ctx.prisma.crew.create({
      data: { code: uniq('TO-A'), name: 'Tổ bê tông A', kind: 'CUA_368', costMode: 'THEO_CONG', leaderUserId: crewLeaderA.id },
    });
    const crewOther = await ctx.prisma.crew.create({
      data: { code: uniq('TO-KHAC'), name: 'Tổ sắt A', kind: 'CUA_368', costMode: 'THEO_CONG', leaderUserId: otherCrewLeaderA.id },
    });
    crewAId = crewA.id;
    crewOtherId = crewOther.id;

    const worker = await ctx.prisma.worker.create({
      data: { code: uniq('CN-A'), fullName: 'Nguyễn Văn Công Nhân', crewId: crewAId, trade: 'Thợ nề', kind: 'BIEN_CHE' },
    });
    workerAId = worker.id;
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('cấu hình congCu và danh mục loại công cụ kiểm quyền đúng', async () => {
    const getCfg = await api(ctx.app, storekeeperA).get('/cau-hinh-cong-cu').expect(200);
    expect(getCfg.body.tienToMaCai).toBe('CC');
    expect(getCfg.body.soNgayNhacHieuChuan).toBe(15);

    // Thủ kho không được sửa cấu hình congCu
    await api(ctx.app, storekeeperA).put('/cau-hinh-cong-cu', { ...DEFAULT_TOOL_CONFIG, soNgayNhacHieuChuan: 20 }).expect(403);

    // Phòng thiết bị toàn công ty sửa được
    const updatedCfg = await api(ctx.app, equipmentMgr)
      .put('/cau-hinh-cong-cu', { ...DEFAULT_TOOL_CONFIG, soNgayNhacHieuChuan: 15 })
      .expect(200);
    expect(updatedCfg.body.soNgayNhacHieuChuan).toBe(15);

    // Thủ kho không được lập loại công cụ
    drillCode = uniq('KHOAN');
    shovelCode = uniq('XENG');
    await api(ctx.app, storekeeperA)
      .post('/cong-cu/loai', { ma: drillCode, ten: 'Máy khoan cầm tay', nhom: 'Dụng cụ điện cầm tay', donVi: 'cái', theoDoi: 'THEO_CAI' })
      .expect(403);

    // Phòng thiết bị lập loại THEO_CAI và THEO_LO
    const t1 = await api(ctx.app, equipmentMgr)
      .post('/cong-cu/loai', {
        ma: drillCode,
        ten: 'Máy khoan bê tông',
        nhom: 'Dụng cụ điện cầm tay',
        donVi: 'cái',
        theoDoi: 'THEO_CAI',
        canHieuChuan: false,
      })
      .expect(201);
    drillTypeId = t1.body.id;

    const t2 = await api(ctx.app, equipmentMgr)
      .post('/cong-cu/loai', {
        ma: shovelCode,
        ten: 'Xẻng xúc đất',
        nhom: 'Dụng cụ cầm tay',
        donVi: 'cái',
        theoDoi: 'THEO_LO',
      })
      .expect(201);
    shovelTypeId = t2.body.id;

    // Trùng mã bị 409
    await api(ctx.app, equipmentMgr)
      .post('/cong-cu/loai', { ma: drillCode, ten: 'Trùng', nhom: 'Khác', donVi: 'cái', theoDoi: 'THEO_CAI' })
      .expect(409);
  });

  it('nhập đầu kỳ tay và Excel (đọc thử trước, lỗi không ghi dòng nào; hợp lệ ghi nguyên khối)', async () => {
    // Nhập đầu kỳ tay vào kho A: 3 cái (2 TOT, 1 CAN_SUA, 1 HONG) + 20 cái theo lô
    const manualRes = await api(ctx.app, equipmentMgr)
      .post('/cong-cu/nhap-dau-ky', {
        khoId: warehouseA,
        dong: [
          { loaiId: drillTypeId, soLuong: 2, tinhTrang: 'TOT' },
          { loaiId: drillTypeId, soLuong: 1, tinhTrang: 'CAN_SUA' },
          { loaiId: drillTypeId, soLuong: 1, tinhTrang: 'HONG' },
          { loaiId: shovelTypeId, soLuong: 20 },
        ],
      })
      .expect(201);
    expect(manualRes.body.soCaiTao).toBe(4);
    expect(manualRes.body.soDongLo).toBe(1);
    // Mã tem QR = mã cái, không có trường tiền
    const firstItem = manualRes.body.cai[0];
    expect(firstItem.maQr).toBe(firstItem.ma);
    expect(firstItem.viTri).toBe('KHO');
    // M31-11: trường giá trị có mặt nhưng che bằng null với người không có CONG_CU_XEM_GIA.
    expect(firstItem.giaTriGhiNhan).toBeNull();

    // Excel có dòng lỗi: ?ghi=1 KHÔNG ghi dòng nào
    const badCode = uniq('BAD-CC');
    const badXlsx = await makeExcelBuffer([
      ['Mã loại', 'Số lượng', 'Mã cái', 'Tình trạng'],
      [drillCode, 1, badCode, 'Tốt'],
      ['MA_KHONG_TON_TAI', 5, null, 'Tốt'],
    ]);
    const badRes = await api(ctx.app, equipmentMgr)
      .upload('/cong-cu/nhap-dau-ky/excel?ghi=1', badXlsx, 'dau-ky-loi.xlsx', { khoId: warehouseA })
      .expect(201);
    expect(badRes.body.daGhi).toBe(false);
    expect(badRes.body.loi.length).toBeGreaterThan(0);
    expect(await ctx.prisma.toolItem.findUnique({ where: { code: badCode } })).toBeNull();

    // Excel hợp lệ: đọc thử (không ghi), rồi ghi thật
    const customItemCode = uniq('CC-XL');
    const goodXlsx = await makeExcelBuffer([
      ['Mã loại', 'Số lượng', 'Mã cái', 'Số seri', 'Hãng', 'Tình trạng'],
      [drillCode, 1, customItemCode, 'SN-001', 'Bosch', 'Tốt'],
      [shovelCode, 10, null, null, null, 'Tốt'],
    ]);
    const previewRes = await api(ctx.app, equipmentMgr)
      .upload('/cong-cu/nhap-dau-ky/excel', goodXlsx, 'dau-ky-ok.xlsx', { khoId: warehouseA })
      .expect(201);
    expect(previewRes.body.daGhi).toBe(false);
    expect(previewRes.body.loi).toEqual([]);
    expect(previewRes.body.soDongHopLe).toBe(2);
    expect(await ctx.prisma.toolItem.findUnique({ where: { code: customItemCode } })).toBeNull();

    const commitRes = await api(ctx.app, equipmentMgr)
      .upload('/cong-cu/nhap-dau-ky/excel?ghi=1', goodXlsx, 'dau-ky-ok.xlsx', { khoId: warehouseA })
      .expect(201);
    expect(commitRes.body.daGhi).toBe(true);
    expect(commitRes.body.soCaiTao).toBe(1);
    expect(commitRes.body.soDongLo).toBe(1);
    expect(await ctx.prisma.toolItem.findUnique({ where: { code: customItemCode } })).not.toBeNull();
  });

  it('CHECK đúng một vị trí trên ToolItem và trigger chỉ thêm trên ToolMovement hoạt động ở PostgreSQL', async () => {
    const anyItem = await ctx.prisma.toolItem.findFirstOrThrow({ where: { warehouseId: warehouseA, condition: 'TOT' } });

    // Thử đặt đồng thời 2 vị trí (warehouseId + holderUserId) -> PostgreSQL CHECK chặn
    await expect(
      ctx.prisma.$executeRaw`
        UPDATE "ToolItem" SET "holderUserId" = ${receiverUser.id}::uuid WHERE "id" = ${anyItem.id}::uuid
      `,
    ).rejects.toThrow(/ToolItem_mot_vi_tri_check/i);

    // Thử xóa hết vị trí -> PostgreSQL CHECK chặn
    await expect(
      ctx.prisma.$executeRaw`
        UPDATE "ToolItem" SET "warehouseId" = NULL WHERE "id" = ${anyItem.id}::uuid
      `,
    ).rejects.toThrow(/ToolItem_mot_vi_tri_check/i);

    // Thử đặt DANG_CHUYEN nhưng vẫn giữ warehouseId -> PostgreSQL CHECK chặn
    await expect(
      ctx.prisma.$executeRaw`
        UPDATE "ToolItem" SET "locationKind" = 'DANG_CHUYEN' WHERE "id" = ${anyItem.id}::uuid
      `,
    ).rejects.toThrow(/ToolItem_mot_vi_tri_check/i);

    // Sổ biến động ToolMovement không sửa, không xóa được
    const anyMov = await ctx.prisma.toolMovement.findFirstOrThrow({ where: { toolItemId: anyItem.id } });
    await expect(
      ctx.prisma.$executeRaw`UPDATE "ToolMovement" SET "note" = 'sua' WHERE "id" = ${anyMov.id}::uuid`,
    ).rejects.toThrow(/chỉ được thêm/i);
    await expect(
      ctx.prisma.$executeRaw`DELETE FROM "ToolMovement" WHERE "id" = ${anyMov.id}::uuid`,
    ).rejects.toThrow(/chỉ được thêm/i);
  });

  it('cấp phát chỉ sinh biến động khi HOAN_TAT; đủ ba cách ký nhận; chặn đồ HONG, CAN_SUA chưa xác nhận, dự án khác', async () => {
    const itemsA = await ctx.prisma.toolItem.findMany({ where: { warehouseId: warehouseA }, orderBy: { createdAt: 'asc' } });
    const good1 = itemsA.find((i) => i.condition === 'TOT')!;
    const good2 = itemsA.filter((i) => i.condition === 'TOT')[1]!;
    const good3 = itemsA.filter((i) => i.condition === 'TOT')[2]!;
    const canSuaItem = itemsA.find((i) => i.condition === 'CAN_SUA')!;
    const hongItem = itemsA.find((i) => i.condition === 'HONG')!;

    // Không cấp được đồ HONG
    await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseA,
        nguoiNhanId: receiverUser.id,
        ngay: '2026-11-30',
        dong: [{ caiId: hongItem.id }],
      })
      .expect(409);

    // Không cấp được đồ CAN_SUA khi chưa xác nhận "vẫn dùng được"
    await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseA,
        nguoiNhanId: receiverUser.id,
        ngay: '2026-11-30',
        dong: [{ caiId: canSuaItem.id }],
      })
      .expect(400);

    // Không cấp được đồ ở dự án khác (kho B không cấp được đồ đang ở kho A)
    await api(ctx.app, storekeeperB)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseB,
        nguoiNhanId: receiverUser.id,
        ngay: '2026-11-30',
        dong: [{ caiId: good1.id }],
      })
      .expect(409);

    // --- Cách ký nhận 1: XAC_NHAN_TREN_UNG_DUNG (người dùng) ---
    const movBefore = await ctx.prisma.toolMovement.count({ where: { toolItemId: good1.id } });
    const slip1Res = await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseA,
        nguoiNhanId: receiverUser.id,
        ngay: '2026-11-30',
        dong: [
          { caiId: good1.id },
          { caiId: canSuaItem.id, xacNhanVanDungDuoc: true },
          { loaiId: shovelTypeId, soLuong: 5 },
        ],
      })
      .expect(201);
    const slip1Id = slip1Res.body.id;
    expect(slip1Res.body.trangThai).toBe('NHAP');
    // Chưa HOAN_TAT -> KHÔNG sinh biến động
    expect(await ctx.prisma.toolMovement.count({ where: { toolItemId: good1.id } })).toBe(movBefore);

    await api(ctx.app, storekeeperA).post(`/cong-cu/phieu/${slip1Id}/gui-ky`).expect(201);
    // Gửi ký xong vẫn CHƯA sinh biến động!
    expect(await ctx.prisma.toolMovement.count({ where: { toolItemId: good1.id } })).toBe(movBefore);

    // Thủ kho không bấm XAC_NHAN_TREN_UNG_DUNG thay cho người nhận được
    await api(ctx.app, storekeeperA)
      .post(`/cong-cu/phieu/${slip1Id}/ky-nhan`, { phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG' })
      .expect(403);

    // Người nhận thấy phiếu chờ ký ở /cong-cu/cua-toi (dù không có CONG_CU_XEM) và tự xác nhận
    const myBefore = await api(ctx.app, receiverUser).get('/cong-cu/cua-toi').expect(200);
    expect(myBefore.body.phieuChoKy.some((s: { id: string }) => s.id === slip1Id)).toBe(true);

    const signed1 = await api(ctx.app, receiverUser)
      .post(`/cong-cu/phieu/${slip1Id}/ky-nhan`, { phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG' })
      .expect(201);
    expect(signed1.body.trangThai).toBe('HOAN_TAT');
    expect(signed1.body.phuongThucKy).toBe('XAC_NHAN_TREN_UNG_DUNG');

    // Lúc này mới sinh biến động và vị trí đổi sang NGUOI_DUNG
    expect(await ctx.prisma.toolMovement.count({ where: { toolItemId: good1.id } })).toBe(movBefore + 1);
    const afterGood1 = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: good1.id } });
    expect(afterGood1.locationKind).toBe('NGUOI_DUNG');
    expect(afterGood1.holderUserId).toBe(receiverUser.id);
    expect(afterGood1.warehouseId).toBeNull();

    const myAfter = await api(ctx.app, receiverUser).get('/cong-cu/cua-toi').expect(200);
    expect(myAfter.body.cai.some((i: { id: string }) => i.id === good1.id)).toBe(true);
    expect(myAfter.body.lo.some((l: { loaiId: string; soLuong: string }) => l.loaiId === shovelTypeId && l.soLuong === '5.0000')).toBe(true);

    // --- Cách ký nhận 2: ANH_CHU_KY (giao cho tổ đội) ---
    const slip2Res = await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseA,
        toDoiId: crewAId,
        ngay: '2026-11-30',
        dong: [{ caiId: good2.id }, { loaiId: shovelTypeId, soLuong: 4 }],
      })
      .expect(201);
    const slip2Id = slip2Res.body.id;
    await api(ctx.app, storekeeperA).post(`/cong-cu/phieu/${slip2Id}/gui-ky`).expect(201);

    // Không có ảnh chữ ký -> bị chặn
    await api(ctx.app, storekeeperA)
      .post(`/cong-cu/phieu/${slip2Id}/ky-nhan`, { phuongThucKy: 'ANH_CHU_KY' })
      .expect(400);

    // Tải ảnh chữ ký rồi hoàn tất
    await api(ctx.app, storekeeperA)
      .upload(`/cong-cu/phieu/${slip2Id}/anh-chu-ky`, Buffer.from('fake-png-bytes'), 'chu-ky.png')
      .expect(201);
    const signed2 = await api(ctx.app, storekeeperA)
      .post(`/cong-cu/phieu/${slip2Id}/ky-nhan`, { phuongThucKy: 'ANH_CHU_KY' })
      .expect(201);
    expect(signed2.body.trangThai).toBe('HOAN_TAT');
    expect(signed2.body.coAnhChuKy).toBe(true);

    // Đội trưởng tổ A chỉ thấy đồ của tổ mình, KHÔNG thấy đồ còn ở kho A hay của người khác
    const leaderItems = await api(ctx.app, crewLeaderA).get(`/cong-cu/cai?projectId=${projectA}`).expect(200);
    expect(leaderItems.body.map((i: { id: string }) => i.id)).toEqual([good2.id]);
    const otherLeaderItems = await api(ctx.app, otherCrewLeaderA).get(`/cong-cu/cai?projectId=${projectA}`).expect(200);
    expect(otherLeaderItems.body).toEqual([]);

    // --- Cách ký nhận 3: DOI_TRUONG_XAC_NHAN_HO (công nhân không có tài khoản) ---
    const slip3Res = await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseA,
        congNhanId: workerAId,
        ngay: '2026-11-30',
        dong: [{ caiId: good3.id }],
      })
      .expect(201);
    const slip3Id = slip3Res.body.id;
    await api(ctx.app, storekeeperA).post(`/cong-cu/phieu/${slip3Id}/gui-ky`).expect(201);

    // Công nhân không xác nhận trên ứng dụng được
    await api(ctx.app, crewLeaderA)
      .post(`/cong-cu/phieu/${slip3Id}/ky-nhan`, { phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG' })
      .expect(400);
    // Đội trưởng xác nhận hộ thiếu ảnh -> 400
    await api(ctx.app, crewLeaderA)
      .post(`/cong-cu/phieu/${slip3Id}/ky-nhan`, { phuongThucKy: 'DOI_TRUONG_XAC_NHAN_HO' })
      .expect(400);
    // Đính ảnh qua /tep (Attachment) rồi đội trưởng xác nhận hộ -> HOAN_TAT
    const attRes = await api(ctx.app, crewLeaderA)
      .upload('/tep', Buffer.from('fake-paper-signature'), 'phieu-ky.jpg', { doiTuong: 'ToolIssueSlip', doiTuongId: slip3Id })
      .expect(201);
    const signed3 = await api(ctx.app, crewLeaderA)
      .post(`/cong-cu/phieu/${slip3Id}/ky-nhan`, { phuongThucKy: 'DOI_TRUONG_XAC_NHAN_HO', anhChuKyTepId: attRes.body.id })
      .expect(201);
    expect(signed3.body.trangThai).toBe('HOAN_TAT');
    expect(signed3.body.phuongThucKy).toBe('DOI_TRUONG_XAC_NHAN_HO');
    const afterGood3 = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: good3.id } });
    expect(afterGood3.locationKind).toBe('CONG_NHAN');
    expect(afterGood3.holderWorkerId).toBe(workerAId);

    // --- Thu hồi (có 1 cái và 1 phần lô bị HONG -> sinh BAO_HONG + biên bản hỏng nháp) ---
    const retRes = await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'THU_HOI',
        khoId: warehouseA,
        nguoiNhanId: receiverUser.id,
        ngay: '2026-11-30',
        dong: [
          { caiId: good1.id, tinhTrang: 'TOT' },
          { caiId: canSuaItem.id, tinhTrang: 'HONG' },
          { loaiId: shovelTypeId, soLuong: 2, tinhTrang: 'TOT' },
          { loaiId: shovelTypeId, soLuong: 1, tinhTrang: 'HONG' },
        ],
      })
      .expect(201);
    const retDone = await api(ctx.app, storekeeperA)
      .post(`/cong-cu/phieu/${retRes.body.id}/ky-nhan`, {})
      .expect(201);
    expect(retDone.body.trangThai).toBe('HOAN_TAT');
    expect(retDone.body.bienBanHongNhap).toHaveLength(2);
    expect(retDone.body.bienBanHongNhap.every((b: { loai: string; trangThai: string }) => b.loai === 'HONG' && b.trangThai === 'NHAP')).toBe(true);

    const returnedDamaged = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: canSuaItem.id } });
    expect(returnedDamaged.locationKind).toBe('KHO');
    expect(returnedDamaged.warehouseId).toBe(warehouseA);
    expect(returnedDamaged.condition).toBe('HONG');
  });

  it('điều chuyển hai bước: chặn cấp đồ DANG_CHUYEN, nhận đủ, nhận thiếu sinh biên bản mất nháp đúng số thiếu & trả về nơi gửi', async () => {
    // Nhập thêm 3 cái TOT vào kho A để thử đủ 3 kịch bản điều chuyển
    const extra = await api(ctx.app, equipmentMgr)
      .post('/cong-cu/nhap-dau-ky', {
        khoId: warehouseA,
        dong: [{ loaiId: drillTypeId, soLuong: 3, tinhTrang: 'TOT' }],
      })
      .expect(201);
    const [trItem1, trItem2, trItem3] = extra.body.cai as { id: string }[];

    // 1) Điều chuyển nhận đủ từ Kho A -> Kho B (1 cái + 5 lô)
    const tFullRes = await api(ctx.app, storekeeperA)
      .post('/cong-cu/dieu-chuyen', {
        tuKhoId: warehouseA,
        denKhoId: warehouseB,
        ngay: '2026-11-30',
        dong: [{ caiId: trItem1.id }, { loaiId: shovelTypeId, soLuong: 5 }],
      })
      .expect(201);
    const tFullId = tFullRes.body.id;
    expect(tFullRes.body.trangThai).toBe('NHAP');

    // Bước 1: gửi
    await api(ctx.app, storekeeperA).post(`/cong-cu/dieu-chuyen/${tFullId}/gui`).expect(201);
    const midItem1 = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: trItem1.id } });
    expect(midItem1.locationKind).toBe('DANG_CHUYEN');
    expect(midItem1.warehouseId).toBeNull();

    // Trong lúc DANG_CHUYEN: KHÔNG cấp phát được!
    await api(ctx.app, storekeeperA)
      .post('/cong-cu/phieu', {
        loai: 'CAP_PHAT',
        khoId: warehouseA,
        nguoiNhanId: receiverUser.id,
        ngay: '2026-11-30',
        dong: [{ caiId: trItem1.id }],
      })
      .expect(409);

    // Thủ kho A không nhận thay cho kho B được
    await api(ctx.app, storekeeperA).post(`/cong-cu/dieu-chuyen/${tFullId}/nhan`, {}).expect(403);

    // Bước 2: Thủ kho B nhận đủ
    const recFull = await api(ctx.app, storekeeperB).post(`/cong-cu/dieu-chuyen/${tFullId}/nhan`, {}).expect(201);
    expect(recFull.body.trangThai).toBe('DA_NHAN');
    const doneItem1 = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: trItem1.id } });
    expect(doneItem1.locationKind).toBe('KHO');
    expect(doneItem1.warehouseId).toBe(warehouseB);
    expect(doneItem1.projectId).toBe(projectB);

    // 2) Điều chuyển nhận thiếu (BIEN_BAN_MAT): gửi trItem2 (nhận 0 -> thiếu 1) + 6 lô (nhận 4 -> thiếu 2)
    const tShortRes = await api(ctx.app, storekeeperA)
      .post('/cong-cu/dieu-chuyen', {
        tuKhoId: warehouseA,
        denKhoId: warehouseB,
        ngay: '2026-11-30',
        dong: [{ caiId: trItem2.id }, { loaiId: shovelTypeId, soLuong: 6 }],
      })
      .expect(201);
    const tShortId = tShortRes.body.id;
    const [lineItem2, lineLot6] = tShortRes.body.dong as { id: string }[];
    await api(ctx.app, storekeeperA).post(`/cong-cu/dieu-chuyen/${tShortId}/gui`).expect(201);

    // Nhận thiếu mà không chọn xuLyThieu -> 400
    await api(ctx.app, storekeeperB)
      .post(`/cong-cu/dieu-chuyen/${tShortId}/nhan`, {
        dong: [
          { dongId: lineItem2.id, soLuongNhan: 0 },
          { dongId: lineLot6.id, soLuongNhan: 4 },
        ],
      })
      .expect(400);

    // Nhận thiếu chọn BIEN_BAN_MAT -> sinh đúng 2 biên bản mất nháp (cái thiếu 1, lô thiếu 2)
    const recShort = await api(ctx.app, storekeeperB)
      .post(`/cong-cu/dieu-chuyen/${tShortId}/nhan`, {
        dong: [
          { dongId: lineItem2.id, soLuongNhan: 0 },
          { dongId: lineLot6.id, soLuongNhan: 4 },
        ],
        xuLyThieu: 'BIEN_BAN_MAT',
      })
      .expect(201);
    expect(recShort.body.trangThai).toBe('NHAN_THIEU');
    expect(recShort.body.xuLyThieu).toBe('BIEN_BAN_MAT');
    expect(recShort.body.bienBanMatNhap).toHaveLength(2);
    const bbItem = recShort.body.bienBanMatNhap.find((b: { caiId: string | null }) => b.caiId === trItem2.id);
    const bbLot = recShort.body.bienBanMatNhap.find((b: { caiId: string | null }) => b.caiId === null);
    expect(bbItem).toMatchObject({ loai: 'MAT', trangThai: 'NHAP', soLuong: '1.0000' });
    expect(bbLot).toMatchObject({ loai: 'MAT', trangThai: 'NHAP', soLuong: '2.0000', loaiId: shovelTypeId });

    // Xem biên bản nháp qua API danh sách
    const bbList = await api(ctx.app, storekeeperB).get(`/cong-cu/bien-ban?nguonId=${tShortId}`).expect(200);
    expect(bbList.body).toHaveLength(2);

    // 3) Điều chuyển nhận thiếu (TRA_VE_NOI_GUI): gửi trItem3 + 3 lô sang kho công ty, nhận 0 & 1 -> 1 cái + 2 lô quay về kho A
    const tRetRes = await api(ctx.app, storekeeperA)
      .post('/cong-cu/dieu-chuyen', {
        tuKhoId: warehouseA,
        denKhoId: warehouseCompany,
        ngay: '2026-11-30',
        dong: [{ caiId: trItem3.id }, { loaiId: shovelTypeId, soLuong: 3 }],
      })
      .expect(201);
    const tRetId = tRetRes.body.id;
    const [lineItem3, lineLot3] = tRetRes.body.dong as { id: string }[];
    await api(ctx.app, storekeeperA).post(`/cong-cu/dieu-chuyen/${tRetId}/gui`).expect(201);

    const recBack = await api(ctx.app, equipmentMgr)
      .post(`/cong-cu/dieu-chuyen/${tRetId}/nhan`, {
        dong: [
          { dongId: lineItem3.id, soLuongNhan: 0 },
          { dongId: lineLot3.id, soLuongNhan: 1 },
        ],
        xuLyThieu: 'TRA_VE_NOI_GUI',
      })
      .expect(201);
    expect(recBack.body.trangThai).toBe('NHAN_THIEU');
    expect(recBack.body.bienBanMatNhap).toEqual([]);
    const backItem3 = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: trItem3.id } });
    expect(backItem3.locationKind).toBe('KHO');
    expect(backItem3.warehouseId).toBe(warehouseA);
    expect(backItem3.projectId).toBe(projectA);
  });

  it('tồn lô tính lại từ sổ biến động khớp 100% cột đọc nhanh ToolLotBalance và cách ly dự án', async () => {
    const reconcile = await api(ctx.app, equipmentMgr).get(`/cong-cu/lo/doi-chieu?loaiId=${shovelTypeId}`).expect(200);
    expect(reconcile.body.khopHoanToan).toBe(true);
    expect(reconcile.body.chenhLech).toEqual([]);
    expect(reconcile.body.soDongKiemTra).toBeGreaterThanOrEqual(4);

    // Thủ kho B KHÔNG thấy công cụ ở dự án A
    const bViewA = await api(ctx.app, storekeeperB).get(`/cong-cu/cai?projectId=${projectA}`).expect(403);
    expect(bViewA.status).toBe(403);
    const bAll = await api(ctx.app, storekeeperB).get('/cong-cu/cai').expect(200);
    expect(bAll.body.every((i: { projectId: string | null }) => i.projectId === projectB)).toBe(true);
  });
});

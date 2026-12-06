// M31-11 (docs/64 mục 3.7, 4.7, 5; kiểm thử bắt buộc số 13, 14; PL-55 mở rộng, PL-79 đề xuất — CHUA-DOI-CHIEU):
// Công cụ dụng cụ — kiểm kê (chụp danh sách, quét, thừa/ở sai chỗ, người đếm một mình không tự duyệt, cái thiếu → biên bản mất nháp),
// biên bản hỏng – mất (chỉ sinh biến động khi xác nhận; tìm thấy, sửa xong, thanh lý; đề nghị bồi thường không tạo khoản tiền),
// hiệu chuẩn (chỉ thêm, hạn mặc định theo chu kỳ, nhãn "chưa đủ điều kiện đo", nhắc HIEU_CHUAN_CONG_CU không trùng),
// nhắc thu hồi khi nhân viên nghỉ việc, giá trị ghi nhận và phân bổ tham khảo (che null khi không có CONG_CU_XEM_GIA; không sinh CostEntry).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { REMINDER_KINDS } from '../../app/server/src/reminders/reminder-center.service.js';
import {
  addMonthsDate,
  amortizationSchedule,
  calibrationReminderLevel,
  calibrationState,
  canApproveStocktake,
  latestCalibration,
  locationRefFromKey,
  lotValue,
  notFitForMeasurement,
  stocktakeLineDiff,
  vnToday,
} from '../../app/server/src/tools/tool-value-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = 10_000n;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

describe('M31-11: hàm thuần kiểm kê, hiệu chuẩn, giá trị', () => {
  it('quyền CONG_CU_XEM_GIA đúng vai trò mặc định docs/64 mục 5 (kế toán, kế toán trưởng, giám đốc dự án, ban giám đốc)', () => {
    expect(PERMISSIONS).toContain('CONG_CU_XEM_GIA');
    for (const role of ['KE_TOAN', 'KE_TOAN_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'QUAN_TRI'] as const) {
      expect(ROLE_PERMISSIONS[role], role).toContain('CONG_CU_XEM_GIA');
    }
    for (const role of ['THU_KHO', 'CHI_HUY_TRUONG', 'PHONG_THIET_BI', 'PHONG_VAT_TU', 'DOI_TRUONG', 'THAU_PHU'] as const) {
      expect(ROLE_PERMISSIONS[role], role).not.toContain('CONG_CU_XEM_GIA');
    }
    expect(REMINDER_KINDS).toContain('HIEU_CHUAN_CONG_CU');
    expect(REMINDER_KINDS).toContain('THU_HOI_CONG_CU');
  });

  it('hạn hiệu chuẩn mặc định = ngày + chu kỳ (giữ ngày cuối tháng), trạng thái và nhãn "chưa đủ điều kiện đo"', () => {
    expect(iso(addMonthsDate(d('2026-01-31'), 1))).toBe('2026-02-28');
    expect(iso(addMonthsDate(d('2028-01-31'), 1))).toBe('2028-02-29');
    expect(iso(addMonthsDate(d('2026-03-15'), 12))).toBe('2027-03-15');
    const today = d('2026-12-06');
    expect(calibrationState(false, null, today, 15)).toBe('KHONG_CAN');
    expect(calibrationState(true, null, today, 15)).toBe('CHUA_CO');
    expect(calibrationState(true, { date: d('2026-01-01'), result: 'DAT', nextDueDate: d('2026-12-30') }, today, 15)).toBe('CON_HAN');
    expect(calibrationState(true, { date: d('2026-01-01'), result: 'DAT', nextDueDate: d('2026-12-21') }, today, 15)).toBe('SAP_HET_HAN');
    expect(calibrationState(true, { date: d('2026-01-01'), result: 'DAT', nextDueDate: d('2026-12-05') }, today, 15)).toBe('HET_HAN');
    expect(calibrationState(true, { date: d('2026-11-01'), result: 'KHONG_DAT', nextDueDate: d('2027-11-01') }, today, 15)).toBe('KHONG_DAT');
    expect(notFitForMeasurement('HET_HAN')).toBe(true);
    expect(notFitForMeasurement('KHONG_DAT')).toBe(true);
    expect(notFitForMeasurement('CHUA_CO')).toBe(false);
    const last = latestCalibration([
      { date: d('2026-01-01'), result: 'DAT' as const, nextDueDate: d('2027-01-01'), createdAt: d('2026-01-02') },
      { date: d('2026-06-01'), result: 'KHONG_DAT' as const, nextDueDate: d('2027-06-01'), createdAt: d('2026-06-01') },
    ]);
    expect(last?.result).toBe('KHONG_DAT');
  });

  it('mốc nhắc hiệu chuẩn: trước 15 ngày (một mốc) và quá hạn', () => {
    const today = d('2026-12-06');
    expect(calibrationReminderLevel(today, d('2026-12-22'), 15)).toBeNull();
    expect(calibrationReminderLevel(today, d('2026-12-21'), 15)).toEqual({ kind: 'MOC', moc: 15, daysLeft: 15 });
    expect(calibrationReminderLevel(today, d('2026-12-06'), 15)).toEqual({ kind: 'MOC', moc: 15, daysLeft: 0 });
    expect(calibrationReminderLevel(today, d('2026-12-05'), 15)).toEqual({ kind: 'QUA_HAN', daysLeft: -1 });
  });

  it('phân bổ tham khảo chia đều làm tròn xuống, phần dư vào tháng cuối; giá trị lô làm tròn xuống', () => {
    const rows = amortizationSchedule(1_200_011n, 12, d('2026-11-15'));
    expect(rows).toHaveLength(12);
    expect(rows[0]).toEqual({ thang: '2026-11', soTien: 100_000n, luyKe: 100_000n });
    expect(rows[10].soTien).toBe(100_000n);
    expect(rows[11]).toEqual({ thang: '2027-10', soTien: 100_011n, luyKe: 1_200_011n });
    expect(rows.reduce((s, r) => s + r.soTien, 0n)).toBe(1_200_011n);
    expect(amortizationSchedule(5n, 3, d('2026-01-01')).map((r) => r.soTien)).toEqual([1n, 1n, 3n]);
    expect(lotValue(33_333n, 15_000n)).toBe(49_999n); // 33.333 × 1,5 = 49.999,5 → 49.999
    expect(lotValue(null, 10n * Q)).toBeNull();
  });

  it('kiểm kê: chênh lệch từng dòng; người đếm một mình không tự duyệt', () => {
    expect(stocktakeLineDiff({ toolItemId: 'a', isExtra: false, expectedQuantity: Q, present: false, countedQuantity: null })).toBe(-Q);
    expect(stocktakeLineDiff({ toolItemId: 'a', isExtra: true, expectedQuantity: 0n, present: true, countedQuantity: null })).toBe(Q);
    expect(stocktakeLineDiff({ toolItemId: 'a', isExtra: false, expectedQuantity: Q, present: null, countedQuantity: null })).toBeNull();
    expect(stocktakeLineDiff({ toolItemId: null, isExtra: false, expectedQuantity: 20n * Q, present: null, countedQuantity: 18n * Q })).toBe(-2n * Q);
    expect(canApproveStocktake('u1', ['u1'])).toBe(false);
    expect(canApproveStocktake('u1', ['u1', 'u2'])).toBe(true);
    expect(canApproveStocktake('u3', ['u1'])).toBe(true);
    expect(locationRefFromKey('TO_DOI:c1:p1', null)).toEqual({ locationKind: 'TO_DOI', holderCrewId: 'c1', scopeProjectId: 'p1' });
    expect(locationRefFromKey('KHO:w1', 'p9')).toEqual({ locationKind: 'KHO', warehouseId: 'w1', scopeProjectId: 'p9' });
  });
});

describe.skipIf(!hasDatabase)('M31-11: kiểm thử số 13, 14 với PostgreSQL thật', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let warehouseA: string;
  let warehouseB: string;
  let admin: TestUser; // QUAN_TRI toàn công ty (có CONG_CU_XEM_GIA)
  let equipmentMgr: TestUser; // PHONG_THIET_BI toàn công ty (duyệt, danh mục, KHÔNG xem giá)
  let storekeeperA: TestUser; // THU_KHO dự án A
  let commanderA: TestUser; // CHI_HUY_TRUONG dự án A
  let accountant: TestUser; // KE_TOAN dự án A (CONG_CU_XEM_GIA, không CONG_CU_XEM)
  let leaver: TestUser; // nhân viên đã nghỉ việc còn giữ đồ

  let drillType: string;
  let levelType: string;
  let shovelType: string;
  let drills: { id: string; ma: string; giaTriGhiNhan?: string | null }[] = [];
  let levels: { id: string; ma: string }[] = [];
  let strayItem: { id: string; ma: string };
  const today = vnToday();
  const todayIso = iso(today);
  const addDays = (n: number) => iso(new Date(today.getTime() + n * 86_400_000));

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án công cụ M31-11 A');
    projectB = await createProject(ctx.prisma, 'Dự án công cụ M31-11 B');
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    equipmentMgr = await createUser(ctx.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    storekeeperA = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    commanderA = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    accountant = await createUser(ctx.prisma, [{ role: 'KE_TOAN', projectId: projectA }]);
    leaver = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    warehouseA = (await ctx.prisma.warehouse.create({ data: { code: uniq('K11-A'), name: 'Kho công trình A', kind: 'CONG_TRINH', projectId: projectA } })).id;
    warehouseB = (await ctx.prisma.warehouse.create({ data: { code: uniq('K11-B'), name: 'Kho công trình B', kind: 'CONG_TRINH', projectId: projectB } })).id;

    // Danh mục có giá trị tham khảo: chỉ người có CONG_CU_XEM_GIA ghi được giá.
    await api(ctx.app, equipmentMgr)
      .post('/cong-cu/loai', { ma: uniq('KH'), ten: 'Máy khoan', nhom: 'Dụng cụ điện cầm tay', donVi: 'cái', theoDoi: 'THEO_CAI', giaTriThamKhao: '1200011' })
      .expect(403);
    drillType = (
      await api(ctx.app, admin)
        .post('/cong-cu/loai', { ma: uniq('KH'), ten: 'Máy khoan', nhom: 'Dụng cụ điện cầm tay', donVi: 'cái', theoDoi: 'THEO_CAI', giaTriThamKhao: '1200011', soThangPhanBo: 12 })
        .expect(201)
    ).body.id;
    levelType = (
      await api(ctx.app, admin)
        .post('/cong-cu/loai', { ma: uniq('TB'), ten: 'Máy thủy bình', nhom: 'Thiết bị đo đạc', donVi: 'cái', theoDoi: 'THEO_CAI', canHieuChuan: true, chuKyHieuChuanThang: 12 })
        .expect(201)
    ).body.id;
    shovelType = (
      await api(ctx.app, admin)
        .post('/cong-cu/loai', { ma: uniq('XE'), ten: 'Xẻng', nhom: 'Dụng cụ cầm tay', donVi: 'cái', theoDoi: 'THEO_LO', giaTriThamKhao: '50000' })
        .expect(201)
    ).body.id;

    const opening = await api(ctx.app, admin)
      .post('/cong-cu/nhap-dau-ky', {
        khoId: warehouseA,
        dong: [
          { loaiId: drillType, soLuong: 3, ngayDuaVaoDung: '2026-11-15' },
          { loaiId: levelType, soLuong: 3 },
          { loaiId: shovelType, soLuong: 20 },
        ],
      })
      .expect(201);
    const created = opening.body.cai as { id: string; ma: string; loaiId: string; giaTriGhiNhan: string | null }[];
    drills = created.filter((c) => c.loaiId === drillType);
    levels = created.filter((c) => c.loaiId === levelType);
    expect(drills[0].giaTriGhiNhan).toBe('1200011'); // mặc định = giá trị tham khảo của loại

    const strayRes = await api(ctx.app, admin).post('/cong-cu/nhap-dau-ky', { khoId: warehouseB, dong: [{ loaiId: drillType, soLuong: 1 }] }).expect(201);
    strayItem = strayRes.body.cai[0];
  });

  afterAll(async () => {
    await ctx?.close();
  });

  it('số 13 — kiểm kê: chụp danh sách, quét thừa/ở sai chỗ, người đếm một mình không tự duyệt, cái thiếu → biên bản mất nháp', async () => {
    await api(ctx.app, accountant).post('/cong-cu/kiem-ke', { khoId: warehouseA, ngay: todayIso }).expect(403);
    const opened = await api(ctx.app, commanderA).post('/cong-cu/kiem-ke', { khoId: warehouseA, ngay: todayIso }).expect(201);
    const st = opened.body;
    expect(st.so).toMatch(/^KK-\d{4}$/);
    expect(st.trangThai).toBe('DANG_DEM');
    expect(st.dong).toHaveLength(7); // 3 khoan + 3 thủy bình + 1 dòng lô
    // Danh sách dự kiến đã chụp: nhập thêm sau khi mở không làm đổi phiên.
    await api(ctx.app, admin).post('/cong-cu/nhap-dau-ky', { khoId: warehouseA, dong: [{ loaiId: drillType, soLuong: 1 }] }).expect(201);
    const again = await api(ctx.app, commanderA).get(`/cong-cu/kiem-ke/${st.id}`).expect(200);
    expect(again.body.dong).toHaveLength(7);

    const lineOf = (caiId: string) => st.dong.find((l: { caiId: string | null }) => l.caiId === caiId).id;
    const lotLine = st.dong.find((l: { caiId: string | null }) => l.caiId === null);
    expect(Number(lotLine.soDuKien)).toBe(20);

    // Trình khi còn dòng chưa đếm → từ chối.
    await api(ctx.app, commanderA).post(`/cong-cu/kiem-ke/${st.id}/dem`, { dong: [{ dongId: lineOf(drills[0].id), coMat: true }] }).expect(201);
    await api(ctx.app, commanderA).post(`/cong-cu/kiem-ke/${st.id}/trinh`).expect(409);

    const counted = await api(ctx.app, commanderA)
      .post(`/cong-cu/kiem-ke/${st.id}/dem`, {
        dong: [
          { dongId: lineOf(drills[1].id), coMat: false },
          { dongId: lineOf(levels[0].id), coMat: true },
          { dongId: lineOf(levels[1].id), coMat: true },
          { dongId: lineOf(levels[2].id), coMat: true },
          { dongId: lotLine.id, soDem: 18 },
        ],
        quet: [{ maQr: drills[2].ma, tinhTrang: 'CAN_SUA' }, { maQr: strayItem.ma }],
      })
      .expect(201);
    expect(counted.body.tongHop).toEqual({ soDong: 8, chuaDem: 0, thieu: 2, thua: 1 });
    const extra = counted.body.dong.find((l: { caiId: string }) => l.caiId === strayItem.id);
    expect(extra.thuaHoacSaiCho).toBe(true);
    expect(extra.viTriHeThong).toBe(`KHO:${warehouseB}`);

    await api(ctx.app, commanderA).post(`/cong-cu/kiem-ke/${st.id}/trinh`).expect(201);
    // Chỉ huy trưởng đếm một mình → không tự duyệt.
    await api(ctx.app, commanderA).post(`/cong-cu/kiem-ke/${st.id}/duyet`).expect(403);
    // Thủ kho không có quyền duyệt.
    await api(ctx.app, storekeeperA).post(`/cong-cu/kiem-ke/${st.id}/duyet`).expect(403);
    const before = await ctx.prisma.toolMovement.count({ where: { sourceType: 'STOCKTAKE', sourceId: st.id } });
    expect(before).toBe(0);
    const approved = await api(ctx.app, equipmentMgr).post(`/cong-cu/kiem-ke/${st.id}/duyet`).expect(201);
    expect(approved.body.trangThai).toBe('DA_DUYET');
    expect(approved.body.bienBanMatNhap).toHaveLength(1);
    expect(approved.body.bienBanMatNhap[0]).toMatchObject({ loai: 'MAT', trangThai: 'NHAP', caiId: drills[1].id, loaiNguon: 'STOCKTAKE' });

    // Cái thiếu: chưa có BAO_MAT (chỉ sinh khi xác nhận biên bản), vẫn tình trạng TOT.
    const missing = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: drills[1].id } });
    expect(missing.condition).toBe('TOT');
    expect(await ctx.prisma.toolMovement.count({ where: { toolItemId: drills[1].id, kind: 'BAO_MAT' } })).toBe(0);
    // Tình trạng thực tế khác → điều chỉnh; đồ ở sai chỗ về kho A; lô 20 → 18.
    expect((await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: drills[2].id } })).condition).toBe('CAN_SUA');
    const moved = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: strayItem.id } });
    expect(moved.warehouseId).toBe(warehouseA);
    expect(moved.projectId).toBe(projectA);
    const lot = await ctx.prisma.toolLotBalance.findUniqueOrThrow({ where: { toolTypeId_locationKey: { toolTypeId: shovelType, locationKey: `KHO:${warehouseA}` } } });
    expect(lot.quantity.toFixed(0)).toBe('18');
    expect(await ctx.prisma.toolMovement.count({ where: { sourceType: 'STOCKTAKE', sourceId: st.id, kind: 'KIEM_KE_DIEU_CHINH' } })).toBe(3);
    const rec = await api(ctx.app, equipmentMgr).get(`/cong-cu/lo/doi-chieu?loaiId=${shovelType}`).expect(200);
    expect(rec.body.khopHoanToan).toBe(true);
  });

  it('số 13 — biên bản hỏng – mất: chỉ sinh biến động sau khi xác nhận; đề nghị bồi thường không tạo khoản tiền; tìm thấy, sửa xong, thanh lý', async () => {
    const draft = (await ctx.prisma.toolIncidentReport.findFirstOrThrow({ where: { toolItemId: drills[1].id, status: 'NHAP' } }));
    // Thủ kho không xác nhận được (cần CONG_CU_KIEM_KE_DUYET).
    await api(ctx.app, storekeeperA).post(`/cong-cu/bien-ban/${draft.id}/xac-nhan`, { huongXuLy: 'DE_NGHI_BOI_THUONG' }).expect(403);
    const confirmed = await api(ctx.app, commanderA)
      .post(`/cong-cu/bien-ban/${draft.id}/xac-nhan`, { huongXuLy: 'DE_NGHI_BOI_THUONG', nguyenNhan: 'Để quên ở hiện trường (giả lập)' })
      .expect(201);
    expect(confirmed.body).toMatchObject({ trangThai: 'DA_XAC_NHAN', huongXuLy: 'DE_NGHI_BOI_THUONG' });
    expect(confirmed.body.ghiChuBoiThuong).toContain('không trừ lương');
    expect(await ctx.prisma.toolMovement.count({ where: { toolItemId: drills[1].id, kind: 'BAO_MAT', sourceId: draft.id } })).toBe(1);
    expect((await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: drills[1].id } })).condition).toBe('MAT');
    // Xác nhận lần hai bị từ chối.
    await api(ctx.app, commanderA).post(`/cong-cu/bien-ban/${draft.id}/xac-nhan`, { huongXuLy: 'KHONG_XU_LY' }).expect(409);

    // Tìm thấy lại phải có ghi chú.
    await api(ctx.app, storekeeperA).post(`/cong-cu/bien-ban/${draft.id}/tim-thay`, { khoId: warehouseA }).expect(400);
    const found = await api(ctx.app, storekeeperA).post(`/cong-cu/bien-ban/${draft.id}/tim-thay`, { khoId: warehouseA, ghiChu: 'Tìm thấy ở lán trại (giả lập)' }).expect(201);
    expect(found.body.ketThuc).toBe('TIM_THAY');
    const back = await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: drills[1].id } });
    expect(back.condition).toBe('TOT');
    expect(back.warehouseId).toBe(warehouseA);
    expect(await ctx.prisma.toolMovement.count({ where: { toolItemId: drills[1].id, kind: 'TIM_THAY' } })).toBe(1);

    // Biên bản hỏng lập tay: nháp chưa sinh biến động; trùng biên bản mở bị chặn; xác nhận SUA → BAO_HONG, DANG_SUA; sửa xong → TOT.
    const hong = await api(ctx.app, storekeeperA)
      .post('/cong-cu/bien-ban', { loai: 'HONG', caiId: drills[0].id, ngayPhatHien: todayIso, moTa: 'Gãy tay cầm (giả lập)' })
      .expect(201);
    expect(hong.body.so).toMatch(/^BB-\d{4}$/);
    await api(ctx.app, storekeeperA).post('/cong-cu/bien-ban', { loai: 'MAT', caiId: drills[0].id, ngayPhatHien: todayIso, moTa: 'Trùng' }).expect(409);
    expect(await ctx.prisma.toolMovement.count({ where: { sourceType: 'INCIDENT', sourceId: hong.body.id } })).toBe(0);
    await api(ctx.app, commanderA).post(`/cong-cu/bien-ban/${hong.body.id}/xac-nhan`, { huongXuLy: 'SUA' }).expect(201);
    expect((await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: drills[0].id } })).condition).toBe('DANG_SUA');
    expect(await ctx.prisma.toolMovement.count({ where: { sourceType: 'INCIDENT', sourceId: hong.body.id, kind: 'BAO_HONG' } })).toBe(1);
    await api(ctx.app, storekeeperA).post(`/cong-cu/bien-ban/${hong.body.id}/sua-xong`, {}).expect(201);
    expect((await ctx.prisma.toolItem.findUniqueOrThrow({ where: { id: drills[0].id } })).condition).toBe('TOT');

    // Lô hỏng 2 cái → xác nhận: dùng được 18 → 16, hỏng chờ xử lý 2; thanh lý cần CONG_CU_DANH_MUC.
    const lotInc = await api(ctx.app, storekeeperA)
      .post('/cong-cu/bien-ban', { loai: 'HONG', loaiId: shovelType, soLuong: 2, khoaViTri: `KHO:${warehouseA}`, ngayPhatHien: todayIso, moTa: 'Gãy cán (giả lập)' })
      .expect(201);
    await api(ctx.app, storekeeperA).post(`/cong-cu/bien-ban/${lotInc.body.id}/huy`, { lyDo: 'Thử hủy' }).expect(201);
    const lotInc2 = await api(ctx.app, storekeeperA)
      .post('/cong-cu/bien-ban', { loai: 'HONG', loaiId: shovelType, soLuong: 2, khoaViTri: `KHO:${warehouseA}`, ngayPhatHien: todayIso, moTa: 'Gãy cán (giả lập)' })
      .expect(201);
    await api(ctx.app, commanderA).post(`/cong-cu/bien-ban/${lotInc2.body.id}/xac-nhan`, { huongXuLy: 'THANH_LY' }).expect(201);
    let lot = await ctx.prisma.toolLotBalance.findUniqueOrThrow({ where: { toolTypeId_locationKey: { toolTypeId: shovelType, locationKey: `KHO:${warehouseA}` } } });
    expect([lot.quantity.toFixed(0), lot.damagedQuantity.toFixed(0)]).toEqual(['16', '2']);
    await api(ctx.app, storekeeperA).post(`/cong-cu/bien-ban/${lotInc2.body.id}/thanh-ly`, {}).expect(403);
    await api(ctx.app, equipmentMgr).post(`/cong-cu/bien-ban/${lotInc2.body.id}/thanh-ly`, { ghiChu: 'Bán phế liệu (giả lập)' }).expect(201);
    lot = await ctx.prisma.toolLotBalance.findUniqueOrThrow({ where: { toolTypeId_locationKey: { toolTypeId: shovelType, locationKey: `KHO:${warehouseA}` } } });
    expect([lot.quantity.toFixed(0), lot.damagedQuantity.toFixed(0)]).toEqual(['16', '0']);
    const rec = await api(ctx.app, equipmentMgr).get(`/cong-cu/lo/doi-chieu?loaiId=${shovelType}`).expect(200);
    expect(rec.body.khopHoanToan).toBe(true);

    // PL-79: đề nghị bồi thường, thanh lý không tạo khoản tiền ở bảng tiền nào.
    expect(await ctx.prisma.costEntry.count({ where: { projectId: projectA } })).toBe(0);
    expect(await ctx.prisma.accountingOutbox.count({ where: { projectId: projectA } })).toBe(0);
  });

  it('số 13 — hiệu chuẩn chỉ thêm, nhãn "chưa đủ điều kiện đo", nhắc HIEU_CHUAN_CONG_CU trước 15 ngày và quá hạn không trùng', async () => {
    // Loại không cần hiệu chuẩn → từ chối; thủ kho không ghi được (cần CONG_CU_DANH_MUC).
    await api(ctx.app, equipmentMgr).post(`/cong-cu/cai/${drills[0].id}/hieu-chuan`, { ngay: todayIso, ketQua: 'DAT' }).expect(409);
    await api(ctx.app, storekeeperA).post(`/cong-cu/cai/${levels[0].id}/hieu-chuan`, { ngay: todayIso, ketQua: 'DAT' }).expect(403);
    const def = await api(ctx.app, equipmentMgr).post(`/cong-cu/cai/${levels[0].id}/hieu-chuan`, { ngay: '2026-01-31', ketQua: 'DAT', soGiayChungNhan: 'GCN-GL-01' }).expect(201);
    expect(def.body.hanTiepTheo).toBe('2027-01-31');
    await api(ctx.app, equipmentMgr).post(`/cong-cu/cai/${levels[1].id}/hieu-chuan`, { ngay: addDays(-30), ketQua: 'DAT', hanTiepTheo: addDays(10) }).expect(201);
    const overdue = await api(ctx.app, equipmentMgr).post(`/cong-cu/cai/${levels[2].id}/hieu-chuan`, { ngay: addDays(-60), ketQua: 'DAT', hanTiepTheo: addDays(-2) }).expect(201);
    expect(overdue.body.cai.hieuChuan).toMatchObject({ trangThai: 'HET_HAN', chuaDuDieuKienDo: true });

    const list = await api(ctx.app, storekeeperA).get(`/cong-cu/cai?khoId=${warehouseA}&loaiId=${levelType}`).expect(200);
    const byId = new Map(list.body.map((i: { id: string; hieuChuan: { trangThai: string } }) => [i.id, i.hieuChuan.trangThai]));
    expect(byId.get(levels[1].id)).toBe('SAP_HET_HAN');
    expect(byId.get(levels[2].id)).toBe('HET_HAN');

    // Chỉ thêm: CSDL chặn sửa, xóa.
    await expect(ctx.prisma.toolCalibration.updateMany({ where: { toolItemId: levels[0].id }, data: { note: 'sửa' } })).rejects.toThrow();
    await expect(ctx.prisma.toolCalibration.deleteMany({ where: { toolItemId: levels[0].id } })).rejects.toThrow();

    const board1 = await api(ctx.app, storekeeperA).get(`/nhac-han?ngay=${todayIso}&loai=HIEU_CHUAN_CONG_CU`).expect(200);
    const mine = board1.body.muc.filter((m: { id: string }) => [levels[1].id, levels[2].id].includes(m.id));
    expect(mine).toHaveLength(2);
    expect(mine.find((m: { id: string }) => m.id === levels[1].id).muc).toMatchObject({ kind: 'MOC', moc: 15 });
    expect(mine.find((m: { id: string }) => m.id === levels[2].id).muc).toMatchObject({ kind: 'QUA_HAN' });
    const board2 = await api(ctx.app, storekeeperA).get(`/nhac-han?ngay=${todayIso}&loai=HIEU_CHUAN_CONG_CU`).expect(200);
    const keys1 = mine.map((m: { khoa: string }) => m.khoa).sort();
    const keys2 = board2.body.muc.filter((m: { id: string }) => [levels[1].id, levels[2].id].includes(m.id)).map((m: { khoa: string }) => m.khoa).sort();
    expect(keys2).toEqual(keys1);
    expect(new Set(keys1).size).toBe(2);
    // Người dự án khác, người không giữ kho không nhận nhắc.
    const accBoard = await api(ctx.app, accountant).get(`/nhac-han?ngay=${todayIso}&loai=HIEU_CHUAN_CONG_CU`).expect(200);
    expect(accBoard.body.muc.filter((m: { id: string }) => m.id === levels[2].id)).toEqual([]);
  });

  it('số 13 — nhân viên nghỉ việc còn giữ đồ sinh nhắc thu hồi (mỗi ngày một dòng)', async () => {
    const org = await ctx.prisma.orgUnit.create({ data: { code: uniq('PB'), name: 'Phòng giả lập', type: 'PHONG', validFrom: d('2026-01-01') } });
    await ctx.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Trần Văn Nghỉ (giả lập)', orgUnitId: org.id, userId: leaver.id, status: 'DA_NGHI' } });
    const [code] = [uniq('CC-NGHI')];
    const item = await ctx.prisma.toolItem.create({
      data: { toolTypeId: drillType, code, qrCode: code, locationKind: 'NGUOI_DUNG', holderUserId: leaver.id, projectId: projectA, condition: 'TOT' },
    });
    const board = await api(ctx.app, storekeeperA).get(`/nhac-han?ngay=${todayIso}&loai=THU_HOI_CONG_CU`).expect(200);
    const rows = board.body.muc.filter((m: { id: string }) => m.id === item.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].moTa).toContain('đã nghỉ việc');
    expect(rows[0].khoa).toContain(todayIso);
    const other = await api(ctx.app, storekeeperA).get(`/nhac-han?ngay=${addDays(1)}&loai=THU_HOI_CONG_CU`).expect(200);
    const next = other.body.muc.find((m: { id: string }) => m.id === item.id);
    expect(next.khoa).not.toBe(rows[0].khoa);
  });

  it('số 14 — giá trị: người không có CONG_CU_XEM_GIA nhận null ở mọi API; phân bổ tham khảo đúng; không sinh CostEntry', async () => {
    const typesNoPrice = await api(ctx.app, equipmentMgr).get('/cong-cu/loai?tatCa=1').expect(200);
    expect(typesNoPrice.body.find((t: { id: string }) => t.id === drillType).giaTriThamKhao).toBeNull();
    const typesPrice = await api(ctx.app, admin).get('/cong-cu/loai?tatCa=1').expect(200);
    expect(typesPrice.body.find((t: { id: string }) => t.id === drillType).giaTriThamKhao).toBe('1200011');

    const items = await api(ctx.app, storekeeperA).get(`/cong-cu/cai?khoId=${warehouseA}`).expect(200);
    expect(items.body.length).toBeGreaterThan(0);
    expect(items.body.every((i: { giaTriGhiNhan: unknown }) => i.giaTriGhiNhan === null)).toBe(true);
    const detail = await api(ctx.app, storekeeperA).get(`/cong-cu/cai/${drills[0].id}`).expect(200);
    expect(detail.body.giaTriGhiNhan).toBeNull();
    const lots = await api(ctx.app, storekeeperA).get(`/cong-cu/lo?khoId=${warehouseA}`).expect(200);
    expect(lots.body.every((l: { giaTri: unknown }) => l.giaTri === null)).toBe(true);
    const adminLots = await api(ctx.app, admin).get(`/cong-cu/lo?khoId=${warehouseA}`).expect(200);
    expect(adminLots.body.find((l: { loaiId: string }) => l.loaiId === shovelType).giaTri).toBe('800000'); // 16 × 50.000

    const valuesNo = await api(ctx.app, storekeeperA).get(`/cong-cu/gia-tri?projectId=${projectA}`).expect(200);
    expect(valuesNo.body.tongGiaTri).toBeNull();
    expect(valuesNo.body.cai.every((i: { giaTriGhiNhan: unknown }) => i.giaTriGhiNhan === null)).toBe(true);
    expect(valuesNo.body.lo.every((l: { giaTri: unknown }) => l.giaTri === null)).toBe(true);
    // Kế toán có CONG_CU_XEM_GIA (không có CONG_CU_XEM) vẫn xem được bảng giá trị.
    const valuesAcc = await api(ctx.app, accountant).get(`/cong-cu/gia-tri?projectId=${projectA}`).expect(200);
    expect(valuesAcc.body.hachToan).toBe('CHUA_HACH_TOAN');
    expect(valuesAcc.body.ghiChu).toContain('không phải cách hạch toán');
    expect(valuesAcc.body.cai.find((i: { caiId: string }) => i.caiId === drills[0].id).giaTriGhiNhan).toBe('1200011');
    expect(BigInt(valuesAcc.body.tongGiaTri)).toBeGreaterThan(0n);

    const amortNo = await api(ctx.app, storekeeperA).get(`/cong-cu/cai/${drills[0].id}/phan-bo`).expect(200);
    expect(amortNo.body.giaTri).toBeNull();
    expect(amortNo.body.bang).toBeNull();
    const amort = await api(ctx.app, accountant).get(`/cong-cu/cai/${drills[0].id}/phan-bo`).expect(200);
    expect(amort.body.bang).toHaveLength(12);
    expect(amort.body.bang[0]).toMatchObject({ thang: '2026-11', soTien: '100000' });
    expect(amort.body.bang[11]).toMatchObject({ thang: '2027-10', soTien: '100011', luyKe: '1200011' });

    // Không có CostEntry hay dòng hàng chờ kế toán nào sinh từ công cụ dụng cụ.
    const toolIds = [...drills, ...levels].map((i) => i.id);
    expect(await ctx.prisma.costEntry.count({ where: { OR: [{ projectId: projectA }, { sourceId: { in: toolIds } }] } })).toBe(0);
    expect(await ctx.prisma.accountingOutbox.count({ where: { OR: [{ projectId: projectA }, { sourceId: { in: toolIds } }] } })).toBe(0);
  });
});

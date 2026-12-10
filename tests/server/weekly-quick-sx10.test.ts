// SX-10 (docs/73): kiểm thử báo cáo tuần nhanh trên điện thoại — hàm thuần tính kế hoạch so thực tế,
// ước tính ngày hoàn thành theo lịch làm việc, và API đầy đủ qua PostgreSQL thật (quyền, phạm vi dự án, IAM-02, chống cộng trùng).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueToken } from '../../app/server/src/auth/token.js';
import {
  buildQuickItemKey,
  computeWeeklyQuickBoard,
  FORECAST_DISCLAIMER,
  forecastItemFinish,
  type WeeklyQuickCalcItem,
} from '../../app/server/src/schedule/weekly-quick-calc.js';
import type { WorkCalendar } from '../../app/server/src/schedule/schedule-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Lịch làm việc Thứ 2 – Thứ 7 (nghỉ Chủ nhật), không có ngày lễ. */
const MON_SAT: WorkCalendar = { workdays: new Set([1, 2, 3, 4, 5, 6]), holidays: new Set() };

describe('SX-10: hàm thuần tính kế hoạch – thực tế và dự báo ngày xong (ước tính)', () => {
  it('buildQuickItemKey ưu tiên dòng BOQ, sau đó hạng mục + đơn vị, không phụ thuộc khoảng trắng thừa', () => {
    expect(buildQuickItemKey({ wbsNodeId: 'w1', boqLineKey: 'b1', description: 'Đổ bê tông', unit: 'm3' })).toBe('BOQ:b1');
    expect(buildQuickItemKey({ wbsNodeId: 'w1', boqLineKey: null, description: 'Đào đất', unit: '  M3 ' })).toBe('WBS:w1:m3');
    expect(buildQuickItemKey({ wbsNodeId: null, boqLineKey: null, description: '  Đào   đất ', unit: null })).toBe('MUC:đào đất:none');
  });

  it('forecastItemFinish tính đúng số ngày làm việc cần thêm (chia nguyên làm tròn lên), dời theo lịch bỏ Chủ nhật và so với ngày kết thúc KH', () => {
    // Tổng KH = 300 m3, đã làm 100 m3 trong tuần 2026-12-07..2026-12-13 (6 ngày làm việc T2–T7) → còn 200 m3.
    // Tốc độ = 100 m3 / 6 ngày làm việc → cần thêm 12 ngày làm việc sau Chủ nhật 2026-12-13:
    // Tuần 14–19/12 (6 ngày) + Tuần 21–26/12 (6 ngày) → xong thứ Bảy 2026-12-26!
    const result = forecastItemFinish(MON_SAT, {
      totalPlanned: 3_000_000n,
      cumulativeActual: 1_000_000n,
      plannedStart: d('2026-12-07'),
      plannedEnd: d('2026-12-19'), // trễ 6 ngày làm việc (1..10 → VANG)
      weekToDate: d('2026-12-13'),
      recentWeeks: [{ from: d('2026-12-07'), to: d('2026-12-13'), quantity: 1_000_000n }],
    });
    expect(result.trangThaiDuBao).toBe('UOC_TINH');
    expect(result.soNgayLamViecCanThem).toBe(12);
    expect(result.duBaoNgayXong?.toISOString().slice(0, 10)).toBe('2026-12-26');
    expect(result.chenhLechNgayDuBao).toBe(6);
    expect(result.mucCanhBao).toBe('VANG');
    expect(result.tocDoTuanUocTinh).toBe(1_000_000n);
    expect(result.ghiChuDuBao).toContain('Ước tính');

    // Nếu ngày kết thúc KH là 2027-01-02 (sớm hơn 6 ngày làm việc → âm, mức DAT)
    const early = forecastItemFinish(MON_SAT, {
      totalPlanned: 3_000_000n,
      cumulativeActual: 1_000_000n,
      plannedStart: d('2026-12-07'),
      plannedEnd: d('2027-01-02'),
      weekToDate: d('2026-12-13'),
      recentWeeks: [{ from: d('2026-12-07'), to: d('2026-12-13'), quantity: 1_000_000n }],
    });
    expect(early.chenhLechNgayDuBao).toBe(-6);
    expect(early.mucCanhBao).toBe('DAT');
  });

  it('forecastItemFinish xử lý đủ các biên: đã hoàn thành, chưa có kế hoạch, chưa có tốc độ gần đây, tốc độ quá nhỏ', () => {
    const done = forecastItemFinish(MON_SAT, {
      totalPlanned: 1_000_000n,
      cumulativeActual: 1_050_000n,
      plannedStart: d('2026-12-01'),
      plannedEnd: d('2026-12-20'),
      weekToDate: d('2026-12-13'),
      recentWeeks: [{ from: d('2026-12-07'), to: d('2026-12-13'), quantity: 500_000n }],
    });
    expect(done.trangThaiDuBao).toBe('DA_HOAN_THANH');
    expect(done.mucCanhBao).toBe('DAT');
    expect(done.duBaoNgayXong).toBeNull();

    const noPlan = forecastItemFinish(MON_SAT, {
      totalPlanned: null,
      cumulativeActual: 500_000n,
      plannedStart: null,
      plannedEnd: null,
      weekToDate: d('2026-12-13'),
      recentWeeks: [{ from: d('2026-12-07'), to: d('2026-12-13'), quantity: 500_000n }],
    });
    expect(noPlan.trangThaiDuBao).toBe('CHUA_CO_KE_HOACH');

    const noRate = forecastItemFinish(MON_SAT, {
      totalPlanned: 1_000_000n,
      cumulativeActual: 0n,
      plannedStart: d('2026-12-01'),
      plannedEnd: d('2026-12-20'),
      weekToDate: d('2026-12-13'),
      recentWeeks: [{ from: d('2026-12-07'), to: d('2026-12-13'), quantity: 0n }],
    });
    expect(noRate.trangThaiDuBao).toBe('CHUA_DU_DU_LIEU');
    expect(noRate.mucCanhBao).toBe('VANG');

    // Tốc độ 0.0001 / tuần mà còn 100.000 → vượt trần 3.650 ngày làm việc → trả CHUA_DU_DU_LIEU, không treo.
    const tiny = forecastItemFinish(MON_SAT, {
      totalPlanned: 1_000_000_000n,
      cumulativeActual: 1n,
      plannedStart: d('2026-12-01'),
      plannedEnd: d('2026-12-20'),
      weekToDate: d('2026-12-13'),
      recentWeeks: [{ from: d('2026-12-07'), to: d('2026-12-13'), quantity: 1n }],
    });
    expect(tiny.trangThaiDuBao).toBe('CHUA_DU_DU_LIEU');
  });

  it('computeWeeklyQuickBoard tổng hợp % kế hoạch – thực tế và ngày xong dự báo toàn dự án (lấy ngày muộn nhất, ghi rõ ước tính)', () => {
    const items: WeeklyQuickCalcItem[] = [
      {
        itemKey: 'BOQ:a',
        wbsNodeId: 'w1',
        wbsCode: 'T1',
        wbsName: 'T1 – Trụ T1',
        boqLineKey: 'a',
        boqCode: 'AF.1',
        description: 'Bê tông bệ trụ',
        unit: 'm3',
        source: 'TIEN_DO',
        weekPlan: 1_000_000n, // 100
        cumulativePlanToWeek: 2_000_000n, // 200
        totalPlan: 4_000_000n, // 400
        manualTotalPlan: null,
        actualBeforeWeek: 1_000_000n, // 100
        diaryThisWeek: 800_000n,
        reportedThisWeek: 1_000_000n, // 100 -> cum = 200 (50%)
        hasSavedLine: true,
        plannedStart: d('2026-11-30'),
        plannedEnd: d('2026-12-26'),
        durationWorkdays: 24,
        priorRecentWeeks: [{ from: d('2026-11-30'), to: d('2026-12-06'), quantity: 1_000_000n }],
        note: null,
      },
      {
        itemKey: 'BOQ:b',
        wbsNodeId: 'w2',
        wbsCode: 'T2',
        wbsName: 'T2 – Trụ T2',
        boqLineKey: 'b',
        boqCode: 'AF.2',
        description: 'Cốt thép thân trụ',
        unit: 'tấn',
        source: 'TIEN_DO',
        weekPlan: 500_000n, // 50
        cumulativePlanToWeek: 1_000_000n, // 100
        totalPlan: 2_000_000n, // 200
        manualTotalPlan: null,
        actualBeforeWeek: 250_000n, // 25
        diaryThisWeek: 250_000n,
        reportedThisWeek: 250_000n, // 25 -> cum = 50 (25%), tốc độ TB 25/tuần → cần 6 tuần = 36 ngày làm việc → 2027-01-23 (trễ > 10 ngày -> DO)
        hasSavedLine: true,
        plannedStart: d('2026-11-30'),
        plannedEnd: d('2026-12-26'),
        durationWorkdays: 24,
        priorRecentWeeks: [{ from: d('2026-11-30'), to: d('2026-12-06'), quantity: 250_000n }],
        note: null,
      },
    ];
    const board = computeWeeklyQuickBoard(MON_SAT, { from: d('2026-12-07'), to: d('2026-12-13') }, items);
    expect(board.dong).toHaveLength(2);
    expect(board.dong[0].tyLeTuanPhanVan).toBe(10_000); // 100%
    expect(board.dong[0].tyLeLuyKeThucTePhanVan).toBe(5_000); // 50%
    expect(board.dong[0].duBaoNgayXong).toBe('2026-12-26');
    expect(board.dong[0].mucCanhBao).toBe('DAT');

    expect(board.dong[1].tyLeTuanPhanVan).toBe(5_000); // 50%
    expect(board.dong[1].tyLeLuyKeThucTePhanVan).toBe(2_500); // 25%
    expect(board.dong[1].duBaoNgayXong).toBe('2027-01-23');
    expect(board.dong[1].mucCanhBao).toBe('DO');

    expect(board.tongHop.tyLeLuyKeThucTePhanVan).toBe(3_750); // (5000 + 2500)/2
    expect(board.tongHop.tyLeLuyKeKeHoachPhanVan).toBe(5_000);
    expect(board.tongHop.chenhLechPhanVan).toBe(-1_250);
    expect(board.tongHop.duBaoNgayXong).toBe('2027-01-23');
    expect(board.tongHop.mucCanhBaoDuAn).toBe('DO');
    expect(board.tongHop.tuyenBoUocTinh).toBe(FORECAST_DISCLAIMER);
    expect(board.tongHop.tuyenBoUocTinh.toLowerCase()).toContain('ước tính');
  });
});

describe.skipIf(!hasDatabase)('SX-10: API báo cáo tuần nhanh trên điện thoại (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let chief: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let externalSub: TestUser;
  let wbsId: string;
  let boqLineKey: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu SX-10 giả lập');
    otherProjectId = await createProject(t.prisma, 'Dự án khác SX-10 giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    const extUser = await t.prisma.user.create({
      data: {
        username: uniq('ngoai-sx10'),
        fullName: 'Thầu phụ giả lập',
        passwordHash: 'khong-dang-nhap',
        external: true,
        roles: { create: [{ role: 'THAU_PHU', projectId }] },
      },
    });
    externalSub = { id: extUser.id, token: issueToken(extUser.id) };

    // Tạo hạng mục WBS, hợp đồng nhận thầu + BOQ, bản tiến độ ĐANG DÙNG, kế hoạch tuần đã giao và nhật ký đã xác nhận.
    const wbs = await t.prisma.wbsNode.create({
      data: { projectId, code: 'T1', name: 'Trụ T1 giả lập', kind: 'HANG_MUC' },
    });
    wbsId = wbs.id;

    const partnerA = await t.prisma.partner.create({
      data: { code: uniq('CDT'), name: 'Ban QLDA giả lập', roles: ['CHU_DAU_TU'] },
    });
    const partnerB = await t.prisma.partner.create({
      data: { code: uniq('XL'), name: 'Xây lắp 368 giả lập', isInternal: true },
    });
    const contract = await t.prisma.contract.create({
      data: {
        projectId,
        number: uniq('HD-SX10'),
        title: 'Hợp đồng cầu SX-10 giả lập',
        direction: 'NHAN_THAU',
        partyAId: partnerA.id,
        partyBId: partnerB.id,
        signedDate: d('2026-10-01'),
        effectiveDate: d('2026-10-01'),
        value: 50_000_000_000n,
      },
    });
    const part = await t.prisma.contractPart.create({
      data: { projectId, contractId: contract.id, code: 'P1', name: 'Phần cầu', priceType: 'DON_GIA_CO_DINH' },
    });
    const version = await t.prisma.contractVersion.create({
      data: {
        projectId,
        contractId: contract.id,
        seq: 0,
        kind: 'GOC',
        number: contract.number,
        signedDate: d('2026-10-01'),
        effectiveDate: d('2026-10-01'),
        status: 'HIEU_LUC',
        value: 50_000_000_000n,
      },
    });
    const boq = await t.prisma.boqLine.create({
      data: {
        projectId,
        contractId: contract.id,
        versionId: version.id,
        partId: part.id,
        wbsNodeId: wbsId,
        lineKey: randomUUID(),
        isSubcontract: false,
        code: 'AF.100',
        description: 'Bê tông bệ trụ T1',
        unit: 'm3',
        quantity: '400.0000',
        unitPrice: 2_500_000n,
        amount: 1_000_000_000n,
      },
    });
    boqLineKey = boq.lineKey;

    const schedule = await t.prisma.schedule.create({
      data: {
        projectId,
        contractId: contract.id,
        name: 'Tiến độ thi công tổng thể giả lập',
        status: 'DANG_DUNG',
        createdById: chief.id,
      },
    });
    const task = await t.prisma.scheduleTask.create({
      data: {
        projectId,
        scheduleId: schedule.id,
        wbsNodeId: wbsId,
        name: 'Thi công bê tông bệ trụ T1',
        kind: 'CONG_VIEC',
        progressMode: 'THEO_KHOI_LUONG',
        plannedStart: d('2026-11-30'),
        plannedEnd: d('2026-12-26'),
      },
    });
    await t.prisma.scheduleTaskQuantity.create({
      data: {
        projectId,
        taskId: task.id,
        boqLineKey,
        plannedQuantity: '400.0000',
      },
    });

    // Kế hoạch tuần 2026-W49 (30/11 – 06/12/2026) đã giao: 100 m3
    await t.prisma.periodPlan.create({
      data: {
        projectId,
        contractId: contract.id,
        kind: 'TUAN',
        fromDate: d('2026-11-30'),
        toDate: d('2026-12-06'),
        version: 1,
        status: 'DA_GIAO',
        createdById: chief.id,
        issuedById: chief.id,
        issuedAt: new Date(),
        lines: {
          create: {
            projectId,
            boqLineKey,
            wbsNodeId: wbsId,
            description: 'Bê tông bệ trụ T1',
            unit: 'm3',
            plannedQuantity: '100.0000',
          },
        },
      },
    });

    // Nhật ký đã xác nhận ngày 2026-12-02 (trong tuần 2026-W49): 60 m3
    await t.prisma.siteDiary.create({
      data: {
        projectId,
        contractId: contract.id,
        date: d('2026-12-02'),
        shift: 'CA_NGAY',
        syncKey: uniq('nk-sx10'),
        authorId: engineer.id,
        status: 'DA_XAC_NHAN',
        confirmedAt: new Date(),
        workLines: {
          create: {
            projectId,
            wbsNodeId: wbsId,
            boqLineKey,
            description: 'Bê tông bệ trụ T1',
            unit: 'm3',
            quantity: '60.0000',
          },
        },
      },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('tự nạp hạng mục, kế hoạch tuần, nhật ký; kỹ sư lưu – gửi; nhiều tuần không cộng trùng nhật ký và cập nhật dự báo ước tính', async () => {
    // 1. Mở tuần 2026-W49: tự nạp dòng BOQ từ tiến độ + kế hoạch tuần (100 m3) + nhật ký đã xác nhận (60 m3); KHÔNG trả đơn giá/tiền.
    const w49Init = (await api(t.app, engineer).get(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan?tuan=2026-W49`).expect(200)).body;
    expect(w49Init.trangThai).toBe('CHUA_LAP');
    expect(w49Init.tuan.maKy).toBe('2026-W49');
    expect(w49Init.dong).toHaveLength(1);
    expect(w49Init.dong[0].keHoachTuan).toBe('100.0000');
    expect(w49Init.dong[0].nhatKyTuanNay).toBe('60.0000');
    expect(w49Init.dong[0].tongKeHoach).toBe('400.0000');
    expect(w49Init.tongHop.tuyenBoUocTinh.toLowerCase()).toContain('ước tính');
    expect(JSON.stringify(w49Init)).not.toContain('2500000'); // không lộ đơn giá

    // 2. Kỹ sư điền 100 m3 cho tuần 2026-W49, lưu nháp rồi gửi
    const savedW49 = (
      await api(t.app, engineer)
        .put(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan`, {
          tuan: '2026-W49',
          ghiChu: 'Thi công thuận lợi tuần 49',
          dong: [
            {
              itemKey: w49Init.dong[0].itemKey,
              hangMucId: wbsId,
              dongBoqKey: boqLineKey,
              noiDung: 'Bê tông bệ trụ T1',
              donVi: 'm3',
              thucHienTuanNay: '100',
              ghiChu: 'Đạt kế hoạch tuần',
            },
          ],
        })
        .expect(200)
    ).body;
    expect(savedW49.trangThai).toBe('NHAP');
    expect(savedW49.dong[0].thucHienTuanNay).toBe('100.0000');
    expect(savedW49.dong[0].tyLeTuanPhanVan).toBe(10_000); // 100%
    expect(savedW49.dong[0].luyKeThucHien).toBe('100.0000');
    expect(savedW49.dong[0].conLai).toBe('300.0000');
    expect(savedW49.dong[0].trangThaiDuBao).toBe('UOC_TINH');
    expect(savedW49.dong[0].duBaoNgayXong).toBe('2026-12-26'); // 3 tuần × 6 ngày làm việc sau 06/12

    const submittedW49 = (await api(t.app, engineer).post(`/bao-cao-tuan-nhanh/${savedW49.id}/gui`, {}).expect(200)).body;
    expect(submittedW49.trangThai).toBe('DA_GUI');

    // 3. IAM-02: người gửi không tự xác nhận; chỉ huy trưởng xác nhận được; đã xác nhận thì khóa sửa (409)
    await api(t.app, engineer).post(`/bao-cao-tuan-nhanh/${savedW49.id}/xac-nhan`, {}).expect(403);
    const confirmedW49 = (await api(t.app, chief).post(`/bao-cao-tuan-nhanh/${savedW49.id}/xac-nhan`, {}).expect(200)).body;
    expect(confirmedW49.trangThai).toBe('DA_XAC_NHAN');
    await api(t.app, engineer)
      .put(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan`, {
        tuan: '2026-W49',
        dong: [
          {
            itemKey: w49Init.dong[0].itemKey,
            hangMucId: wbsId,
            dongBoqKey: boqLineKey,
            noiDung: 'Bê tông bệ trụ T1',
            donVi: 'm3',
            thucHienTuanNay: '120',
          },
        ],
      })
      .expect(409);

    // 4. Tuần kế tiếp 2026-W50: lũy kế trước tuần = 100 m3 (KHÔNG cộng trùng 60 m3 nhật ký của tuần 49!)
    const w50Init = (await api(t.app, engineer).get(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan?tuan=2026-W50`).expect(200)).body;
    expect(w50Init.dong[0].thucHienTruocTuan).toBe('100.0000');

    // Kỹ sư điền 50 m3 ở tuần 50 → lũy kế = 150 m3, còn lại = 250 m3; tốc độ TB 2 tuần = 75 m3/tuần (150 m3 / 12 ngày làm việc) → cần ceil(250 * 12 / 150) = 20 ngày làm việc sau 13/12!
    const savedW50 = (
      await api(t.app, engineer)
        .put(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan`, {
          tuan: '2026-W50',
          dong: [
            {
              itemKey: w49Init.dong[0].itemKey,
              hangMucId: wbsId,
              dongBoqKey: boqLineKey,
              noiDung: 'Bê tông bệ trụ T1',
              donVi: 'm3',
              thucHienTuanNay: '50',
            },
          ],
        })
        .expect(200)
    ).body;
    expect(savedW50.dong[0].luyKeThucHien).toBe('150.0000');
    expect(savedW50.dong[0].conLai).toBe('250.0000');
    expect(savedW50.dong[0].soTuanTinhTocDo).toBe(2);
    expect(savedW50.dong[0].soNgayLamViecCanThem).toBe(20);
    expect(savedW50.dong[0].duBaoNgayXong).toBe('2027-01-05'); // sau 26/12 → chậm 8 ngày làm việc (VANG)
    expect(savedW50.dong[0].mucCanhBao).toBe('VANG');

    // 5. Trả lại tuần 49 về nháp (bắt buộc có lý do)
    await api(t.app, chief).post(`/bao-cao-tuan-nhanh/${savedW49.id}/tra-lai`, { lyDo: '' }).expect(400);
    const returned = (
      await api(t.app, chief).post(`/bao-cao-tuan-nhanh/${savedW49.id}/tra-lai`, { lyDo: 'Kiểm tra lại phiếu bê tông.' }).expect(200)
    ).body;
    expect(returned.trangThai).toBe('NHAP');
    expect(returned.lyDoTraLai).toBe('Kiểm tra lại phiếu bê tông.');

    // 6. Lịch sử có đủ 2 tuần
    const history = (await api(t.app, engineer).get(`/du-an/${projectId}/bao-cao-tuan-nhanh`).expect(200)).body;
    expect(history.map((h: { maTuan: string }) => h.maTuan)).toEqual(['2026-W50', '2026-W49']);
  });

  it('phân quyền và phạm vi dự án: kế toán chỉ xem không được lưu; người dự án khác nhận 404; tài khoản ngoài bị chặn', async () => {
    await api(t.app, accountant).get(`/du-an/${projectId}/bao-cao-tuan-nhanh`).expect(200);
    await api(t.app, accountant).get(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan?tuan=2026-W50`).expect(200);
    await api(t.app, accountant)
      .put(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan`, { tuan: '2026-W50', dong: [] })
      .expect(403);

    await api(t.app, outsider).get(`/du-an/${projectId}/bao-cao-tuan-nhanh`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/bao-cao-tuan-nhanh/tuan?tuan=2026-W50`).expect(404);

    await api(t.app, externalSub).get(`/du-an/${projectId}/bao-cao-tuan-nhanh`).expect(403);
  });
});

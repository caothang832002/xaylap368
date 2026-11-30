// M26-4 (docs/58 mục C.3, C.4, C.6 số 4): lưu dự án thành mẫu không giữ đơn giá, tiền, đối tác, người, tệp;
// tạo dự án từ mẫu ra đúng số hạng mục và công việc, ngày theo lịch làm việc, tiến độ còn nháp.
// Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  emptyTemplateContent, firstWorkdayOnOrAfter, forbiddenContentKeys, FORBIDDEN_CONTENT_KEY, planSchedule, ProjectTemplateContent,
  ratiosFromAmounts, schemaKeys, TemplateContentObject,
} from '../../app/server/src/projects/template-content.js';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG, isWorkday, scheduleConfigOf, taskDuration } from '../../app/server/src/schedule/schedule-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const day = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString().slice(0, 10) : null);

describe('M26-4: lược đồ và lịch của dự án mẫu', () => {
  it('lược đồ không có đơn giá, tiền, đối tác, người, tệp; nội dung rỗng thì mọi phần rỗng', () => {
    const keys = schemaKeys(TemplateContentObject);
    expect(keys).toEqual(expect.arrayContaining([
      'cayHangMuc', 'tienDo', 'congViec', 'lechBatDauNgayLamViec', 'thoiLuongNgayLamViec', 'boqMau', 'dinhMuc', 'haoPhi',
      'tyLeDuToan', 'tyLePhanVan', 'cayThuMuc', 'hoSoHoanThanh', 'kiemTraAnToan', 'buocKhongApDung',
    ]));
    expect(keys.filter((key) => FORBIDDEN_CONTENT_KEY.test(key))).toEqual([]);
    expect(keys).not.toContain('donGia');
    expect(emptyTemplateContent()).toMatchObject({
      cayHangMuc: [], tienDo: { congViec: [], phuThuoc: [] }, boqMau: [], dinhMuc: [], tyLeDuToan: [],
      cayThuMuc: [], hoSoHoanThanh: [], kiemTraAnToan: [], buocKhongApDung: [],
    });
    expect(ProjectTemplateContent.safeParse({ donGia: 1 }).success).toBe(false);
    expect(ProjectTemplateContent.safeParse({
      cayHangMuc: [{ ma: 'A', maNut: 'A', ten: 'Mố', loai: 'MO', donGia: 1 }],
    }).success).toBe(false);
    expect(forbiddenContentKeys({ cayHangMuc: [{ ten: 'Mố', donGia: 1 }] })).toEqual(['cayHangMuc[0].donGia']);
  });

  it('tỷ lệ phần vạn cộng đủ 10000, phần dư vào khoản dư lớn hơn', () => {
    expect(ratiosFromAmounts([1n, 2n])).toEqual([3333, 6667]);
    expect(ratiosFromAmounts([1n, 1n])).toEqual([5000, 5000]);
    expect(ratiosFromAmounts([1n, 2n]).reduce((sum, part) => sum + part, 0)).toBe(10_000);
    expect(ratiosFromAmounts([0n, -5n])).toEqual([0, 0]);
  });

  it('ngày khởi công rơi vào chủ nhật thì đẩy sang thứ Hai; bỏ ngày nghỉ giữa chừng', () => {
    const calendar = calendarOf({ ...DEFAULT_SCHEDULE_CONFIG, ngayNghi: ['2026-12-09'] });
    const sunday = new Date('2026-12-06T00:00:00.000Z');
    expect(day(firstWorkdayOnOrAfter(calendar, sunday))).toBe('2026-12-07');
    const plan = planSchedule(calendar, sunday, [
      { ma: 'MOC', maCha: null, loai: 'MOC', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: 0 },
      { ma: 'W5', maCha: null, loai: 'CONG_VIEC', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: 5 },
      { ma: 'P', maCha: null, loai: 'TOM_TAT', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: 1 },
      { ma: 'W2', maCha: 'P', loai: 'CONG_VIEC', lechBatDauNgayLamViec: 5, thoiLuongNgayLamViec: 2 },
    ]);
    const at = (ma: string) => plan.congViec.find((task) => task.ma === ma)!;
    expect(day(at('MOC').batDau)).toBe('2026-12-07');
    expect(day(at('MOC').ketThuc)).toBe('2026-12-07');
    expect(day(at('W5').batDau)).toBe('2026-12-07');
    expect(day(at('W5').ketThuc)).toBe('2026-12-12');
    expect(day(at('W2').batDau)).toBe('2026-12-14');
    expect(day(at('W2').ketThuc)).toBe('2026-12-15');
    expect(day(at('P').batDau)).toBe('2026-12-14');
    expect(day(at('P').ketThuc)).toBe('2026-12-15');
    expect(day(plan.ngayBatDau)).toBe('2026-12-07');
    expect(day(plan.ngayKetThuc)).toBe('2026-12-15');
    expect(planSchedule(calendar, sunday, []).ngayKetThuc).toBeNull();
  });

  it('quyền DU_AN_MAU_SUA thuộc quản trị, giám đốc dự án và phòng hợp đồng', () => {
    expect(ROLE_PERMISSIONS.QUAN_TRI).toContain('DU_AN_MAU_SUA');
    expect(ROLE_PERMISSIONS.GIAM_DOC_DU_AN).toContain('DU_AN_MAU_SUA');
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).toContain('DU_AN_MAU_SUA');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('DU_AN_MAU_SUA');
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).not.toContain('DU_AN_MAU_SUA');
  });
});

describe.skipIf(!hasDatabase)('M26-4, C.6 số 4: lưu mẫu và tạo dự án từ mẫu', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let projectId = '';
  let projectCode = '';
  let freshInvestorId = '';
  let sourceInvestorId = '';
  let sourcePmuId = '';
  const tag = uniq('MAU');
  const partnerName = `Chủ đầu tư MẪU-ĐỐI-TÁC-${tag}`;
  const pmuName = `Ban QLDA MẪU-ĐỐI-TÁC-${tag}`;
  const contractNo = `HD-MAU-BI-MAT-${tag}`;
  const fileName = `ban-ve-bi-mat-${tag}.pdf`;
  const location = `DIA-DIEM-BI-MAT-${tag}`;
  const person = 'Nguyễn Văn Giả Lập';
  const price = '2500000';
  const quantity = '9999.5';
  const amountA = '123456789';
  const amountB = '370370367';
  const latitude = '10.123456';
  const longitude = '106.654321';

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án nguồn mẫu giả lập');
    const project = await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    projectCode = project.code;
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const investor = await createPartner(t.prisma, partnerName, ['CHU_DAU_TU']);
    const pmu = await createPartner(t.prisma, pmuName, ['BAN_QUAN_LY']);
    const self = await createPartner(t.prisma, `Pháp nhân giả lập ${tag}`, ['THANH_VIEN_LIEN_DANH'], true);
    const fresh = await createPartner(t.prisma, `Chủ đầu tư mới ${tag}`, ['CHU_DAU_TU']);
    freshInvestorId = fresh.id;
    sourceInvestorId = investor.id;
    sourcePmuId = pmu.id;
    await t.prisma.project.update({
      where: { id: projectId },
      data: { location, investorId: investor.id, pmuId: pmu.id, fieldCode: 'GT_CAU', fundingSource: 'DAU_TU_CONG', workType: 'Cầu giả lập' },
    });
    const root = await t.prisma.wbsNode.create({ data: { projectId, code: 'CAU', name: 'Cầu mẫu', kind: 'CAU', sortOrder: 0 } });
    const pier = await t.prisma.wbsNode.create({
      data: { projectId, parentId: root.id, code: 'MO1', name: 'Mố 1', kind: 'MO', sortOrder: 1, chainageFromM: 1250, chainageToM: 1300 },
    });
    const contract = await t.prisma.contract.create({
      data: {
        projectId, direction: 'NHAN_THAU', number: contractNo, signedDate: new Date('2026-10-01T00:00:00.000Z'),
        partyAId: investor.id, partyBId: self.id, value: 9_999_000_000n,
      },
    });
    const part = await t.prisma.contractPart.create({ data: { projectId, contractId: contract.id, code: 'P1', name: 'Phần cầu', priceType: 'DON_GIA_CO_DINH' } });
    const version = await t.prisma.contractVersion.create({
      data: {
        projectId, contractId: contract.id, seq: 0, kind: 'GOC', status: 'HIEU_LUC', value: 9_999_000_000n,
        effectiveDate: new Date('2026-11-01T00:00:00.000Z'),
      },
    });
    const lineKey = randomUUID();
    await t.prisma.boqLine.create({
      data: {
        projectId, contractId: contract.id, versionId: version.id, partId: part.id, lineKey, code: 'BT-MAU',
        description: 'Bê tông mố mẫu', unit: 'm3', quantity, unitPrice: BigInt(price), amount: 4_242_424_242n,
        isSubcontract: false, wbsNodeId: pier.id,
      },
    });
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Xi măng giả lập', unit: 'kg' } });
    await t.prisma.materialNorm.create({
      data: { projectId, contractId: contract.id, versionId: version.id, lineKey, materialId: material.id, rate: '1.25', createdById: director.id },
    });
    const fri = new Date('2026-12-04T00:00:00.000Z');
    const mon = new Date('2026-12-07T00:00:00.000Z');
    const summary = await t.prisma.scheduleTask.create({
      data: {
        projectId,
        schedule: { create: { projectId, name: 'Tiến độ gốc giả lập', status: 'NHAP', createdById: director.id } },
        wbsCode: 'TD-SUM', name: 'Hạng mục tổng', sortOrder: 0, kind: 'TOM_TAT', progressMode: 'THEO_VIEC_CON',
        plannedStart: fri, plannedEnd: mon, createdById: director.id,
      },
    });
    const work = await t.prisma.scheduleTask.create({
      data: {
        projectId, scheduleId: summary.scheduleId, parentId: summary.id, wbsCode: 'TD-VIEC', name: 'Đổ bê tông mố',
        sortOrder: 1, kind: 'CONG_VIEC', progressMode: 'THEO_KHOI_LUONG', plannedStart: fri, plannedEnd: mon,
        wbsNodeId: pier.id, createdById: director.id,
      },
    });
    const milestone = await t.prisma.scheduleTask.create({
      data: {
        projectId, scheduleId: summary.scheduleId, parentId: summary.id, wbsCode: 'TD-MOC', name: 'Mốc khởi công',
        sortOrder: 2, kind: 'MOC', progressMode: 'NHAP_TAY', plannedStart: fri, plannedEnd: fri, createdById: director.id,
      },
    });
    await t.prisma.scheduleDependency.create({
      data: { projectId, scheduleId: summary.scheduleId, predecessorId: milestone.id, successorId: work.id, kind: 'FS', lagDays: 0 },
    });
    await t.prisma.completionItem.create({
      data: {
        projectId, code: 'HT-NHOM', name: 'Nhóm hồ sơ giả lập', isGroup: true, sortOrder: 0, createdById: director.id,
      },
    });
    const group = await t.prisma.completionItem.findFirstOrThrow({ where: { projectId, code: 'HT-NHOM' } });
    await t.prisma.completionItem.create({
      data: {
        projectId, parentId: group.id, code: 'HT-01', name: 'Biên bản giả lập', isGroup: false, sortOrder: 1,
        responsible: 'NHA_THAU', responsibleNote: person, required: true, status: 'DANG_LAP', note: 'ghi chú nội bộ',
        wbsNodeId: pier.id, createdById: director.id,
      },
    });
    await t.prisma.projectSetupWaiver.create({
      data: { projectId, stepCode: 'HOP_DONG_GIAO_THAU', reason: 'Không giao thầu ở mẫu này', userId: director.id },
    });
    const codeA = await t.prisma.costCode.create({ data: { code: uniq('CP'), name: 'Vật liệu mẫu' } });
    const codeB = await t.prisma.costCode.create({ data: { code: uniq('CP'), name: 'Nhân công mẫu' } });
    const budget = await t.prisma.costBudget.create({
      data: {
        projectId, version: 0, status: 'DA_DUYET', effectiveDate: new Date('2026-11-01T00:00:00.000Z'), createdById: director.id,
      },
    });
    await t.prisma.costBudgetLine.create({ data: { projectId, budgetId: budget.id, costCodeId: codeA.id, amount: BigInt(amountA) } });
    await t.prisma.costBudgetLine.create({ data: { projectId, budgetId: budget.id, costCodeId: codeB.id, amount: BigInt(amountB) } });
    await t.prisma.attachment.create({
      data: {
        projectId, entityType: 'WbsNode', entityId: pier.id, fileName, mimeType: 'application/pdf', size: 12,
        sha256: 'a'.repeat(64), storageKey: `gia-lap/${tag}.pdf`, uploadedById: director.id, latitude, longitude,
      },
    });
    const folder = await t.prisma.projectFolder.create({
      data: { projectId, templateCode: 'HS-01', name: 'Hồ sơ giả lập', sortOrder: 0, kind: 'THUONG', createdById: director.id },
    });
    await t.prisma.projectFolder.create({
      data: { projectId, parentId: folder.id, templateCode: 'HS-02', name: 'Bản vẽ giả lập', sortOrder: 1, kind: 'THUONG', externalRoles: ['CHU_DAU_TU'], createdById: director.id },
    });
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('lưu mẫu bỏ dữ liệu giao dịch; tạo dự án đúng cây, ngày làm việc và tiến độ nháp', async () => {
    const parts = ['CAY_HANG_MUC', 'TIEN_DO', 'BOQ_MAU', 'DINH_MUC', 'TY_LE_DU_TOAN', 'CAY_THU_MUC', 'HO_SO_HOAN_THANH', 'KIEM_TRA_AN_TOAN', 'BUOC_KHONG_AP_DUNG'];
    const body = { ma: uniq('MAU'), ten: 'Mẫu cầu giả lập', phan: parts };
    await api(t.app, chief).post(`/du-an/${projectId}/luu-thanh-mau`, body).expect(403);
    await api(t.app, chief).get('/du-an-mau').expect(403);

    const saved = await api(t.app, director).post(`/du-an/${projectId}/luu-thanh-mau`, body).expect(201);
    const content = saved.body.noiDung;
    const blob = JSON.stringify(content);
    for (const secret of [price, quantity, contractNo, partnerName, pmuName, fileName, latitude, longitude, amountA, amountB, person, location, director.id, admin.id, sourceInvestorId, sourcePmuId, '2026-12-04', '9999000000', '4242424242', 'CHU_DAU_TU']) {
      expect(blob, secret).not.toContain(secret);
    }
    expect(forbiddenContentKeys(content)).toEqual([]);
    expect(saved.body.nguon).toBe('TU_DU_AN');
    expect(saved.body.maDuAnGoc).toBe(projectCode);
    expect(saved.body.trangThai).toBe('DANG_DUNG');
    expect(saved.body.phan).toEqual(parts);
    expect(saved.body.ghiChu).toContain('M23');
    expect(content.kiemTraAnToan).toEqual([]);
    expect(content.cayHangMuc).toHaveLength(2);
    expect(content.cayHangMuc.find((node: { maNut: string }) => node.maNut === 'MO1')).toMatchObject({ lyTrinhTuM: 1250, lyTrinhDenM: 1300 });
    expect(content.tienDo.congViec).toHaveLength(3);
    expect(content.tienDo.phuThuoc).toHaveLength(1);
    expect(content.boqMau).toEqual([expect.objectContaining({ ma: 'BT-MAU', ten: 'Bê tông mố mẫu', donVi: 'm3' })]);
    expect(content.dinhMuc).toEqual([expect.objectContaining({ maCongViecMau: 'BT-MAU', haoPhi: '1.25' })]);
    const ratios = content.tyLeDuToan as { tyLePhanVan: number }[];
    expect(ratios.map((row) => row.tyLePhanVan).sort((a, b) => a - b)).toEqual([2500, 7500]);
    expect(ratios.reduce((sum, row) => sum + row.tyLePhanVan, 0)).toBe(10_000);
    expect(content.cayThuMuc).toHaveLength(2);
    expect(content.hoSoHoanThanh.find((item: { ma: string }) => item.ma === 'HT-01')).toMatchObject({ ben: 'NHA_THAU', maCha: 'HT-NHOM' });
    expect(content.buocKhongApDung).toEqual([{ maBuoc: 'HOP_DONG_GIAO_THAU', lyDo: 'Không giao thầu ở mẫu này' }]);
    expect(blob).toContain('1250');

    const config = await api(t.app, admin).get('/cau-hinh-tien-do').expect(200);
    const calendar = calendarOf(scheduleConfigOf(config.body));
    const fri = new Date('2026-12-04T00:00:00.000Z');
    const mon = new Date('2026-12-07T00:00:00.000Z');
    const work = content.tienDo.congViec.find((task: { ma: string }) => task.ma === 'TD-VIEC');
    expect(work).toMatchObject({ loai: 'CONG_VIEC', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: taskDuration(calendar, { kind: 'CONG_VIEC', plannedStart: fri, plannedEnd: mon }) });
    expect(content.tienDo.congViec.find((task: { ma: string }) => task.ma === 'TD-MOC')).toMatchObject({ loai: 'MOC', thoiLuongNgayLamViec: 0 });

    const templateId = saved.body.id as string;
    await api(t.app, director).post(`/du-an-mau/${templateId}/xem-truoc`, { ngayKhoiCong: '2026-12-06' }).expect(403);
    await api(t.app, director).post(`/du-an-mau/${templateId}/tao-du-an`, { ma: uniq('DA'), ten: 'Không được', ngayKhoiCong: '2026-12-06' }).expect(403);

    const commencement = new Date('2026-12-06T00:00:00.000Z');
    const expected = planSchedule(calendar, commencement, content.tienDo.congViec);
    const preview = await api(t.app, admin).post(`/du-an-mau/${templateId}/xem-truoc`, { ngayKhoiCong: '2026-12-06' }).expect(201);
    expect(preview.body.soHangMuc).toBe(2);
    expect(preview.body.soCongViec).toBe(3);
    expect(preview.body.soThuMuc).toBe(2);
    expect(day(preview.body.ngayBatDau)).toBe(day(expected.ngayBatDau));
    expect(day(preview.body.ngayKetThuc)).toBe(day(expected.ngayKetThuc));
    const defaultWeek = [...config.body.ngayLamViec].sort((a: number, b: number) => a - b).join(',') === '1,2,3,4,5,6';
    const holidayInWindow = (config.body.ngayNghi as string[]).some((item) => item >= '2026-12-04' && item <= '2026-12-15');
    if (defaultWeek && !holidayInWindow) {
      expect(day(preview.body.ngayBatDau)).toBe('2026-12-07');
      expect(day(preview.body.ngayKetThuc)).toBe('2026-12-09');
    }

    const createdCode = uniq('DA');
    const created = await api(t.app, admin).post(`/du-an-mau/${templateId}/tao-du-an`, {
      ma: createdCode, ten: 'Dự án tạo từ mẫu giả lập', ngayKhoiCong: '2026-12-06', chuDauTuId: freshInvestorId,
    }).expect(201);
    expect(created.body.soHangMuc).toBe(2);
    expect(created.body.soCongViec).toBe(3);
    expect(created.body.tienDoId).toBeTruthy();
    await api(t.app, admin).post(`/du-an-mau/${templateId}/tao-du-an`, {
      ma: createdCode, ten: 'Trùng mã', ngayKhoiCong: '2026-12-06',
    }).expect(409);

    const project = await t.prisma.project.findUniqueOrThrow({ where: { id: created.body.duAnId } });
    expect(project).toMatchObject({ code: createdCode, investorId: freshInvestorId, pmuId: null, supervisorId: null, location: null, fundingSource: null, workType: null });
    const nodes = await t.prisma.wbsNode.findMany({ where: { projectId: project.id } });
    expect(nodes).toHaveLength(2);
    expect(nodes.find((node) => node.code === 'MO1')).toMatchObject({ chainageFromM: 1250, chainageToM: 1300, parentId: nodes.find((node) => node.code === 'CAU')?.id });

    const schedule = await api(t.app, admin).get(`/tien-do/${created.body.tienDoId}`).expect(200);
    expect(schedule.body.trangThai).toBe('NHAP');
    expect(schedule.body.hopDongId).toBeNull();
    expect(schedule.body.congViec).toHaveLength(3);
    expect(schedule.body.phuThuoc).toHaveLength(1);
    for (const task of schedule.body.congViec as { ma: string; batDau: string; ketThuc: string; loai: string }[]) {
      const planned = expected.congViec.find((item) => item.ma === task.ma);
      expect(planned, task.ma).toBeTruthy();
      expect(day(task.batDau)).toBe(day(planned!.batDau));
      expect(day(task.ketThuc)).toBe(day(planned!.ketThuc));
      expect(isWorkday(calendar, new Date(task.batDau))).toBe(true);
      expect(isWorkday(calendar, new Date(task.ketThuc))).toBe(true);
    }
    expect(await t.prisma.contract.count({ where: { projectId: project.id } })).toBe(0);
    expect(await t.prisma.boqLine.count({ where: { projectId: project.id } })).toBe(0);
    expect(await t.prisma.materialNorm.count({ where: { projectId: project.id } })).toBe(0);
    expect(await t.prisma.costBudget.count({ where: { projectId: project.id } })).toBe(0);

    const folders = await t.prisma.projectFolder.findMany({ where: { projectId: project.id } });
    // M27-1: tạo từ mẫu vẫn chép HS-*, rồi thêm mã hồ sơ mặc định còn thiếu. Không khóa tổng số vì cây mẫu có thể đang được sửa ở bài khác.
    const fromTemplate = folders.filter((folder) => folder.templateCode === 'HS-01' || folder.templateCode === 'HS-02');
    expect(fromTemplate).toHaveLength(2);
    expect(fromTemplate.every((folder) => folder.kind === 'THUONG' && folder.externalRoles.length === 0 && folder.requiredPermission === null)).toBe(true);
    expect(folders.find((folder) => folder.templateCode === 'HS-02')?.parentId).toBe(folders.find((folder) => folder.templateCode === 'HS-01')?.id);
    for (const code of ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15']) {
      expect(folders.some((folder) => folder.templateCode === code), code).toBe(true);
    }

    const items = await t.prisma.completionItem.findMany({ where: { projectId: project.id } });
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.responsibleNote === null && item.note === null && item.status === 'CHUA_CO')).toBe(true);
    const waivers = await t.prisma.projectSetupWaiver.findMany({ where: { projectId: project.id } });
    expect(waivers).toEqual([expect.objectContaining({ stepCode: 'HOP_DONG_GIAO_THAU', reason: 'Không giao thầu ở mẫu này', userId: admin.id })]);

    const renamed = await api(t.app, admin).put(`/du-an-mau/${templateId}`, { ten: 'Mẫu cầu đã sửa tên' }).expect(200);
    expect(renamed.body.phienBan).toBe(1);
    expect(renamed.body.ten).toBe('Mẫu cầu đã sửa tên');
    await api(t.app, admin).put(`/du-an-mau/${templateId}`, { noiDung: { donGia: 1 } }).expect(400);
    const still = await api(t.app, admin).get(`/du-an-mau/${templateId}`).expect(200);
    expect(JSON.stringify(still.body.noiDung)).not.toContain('donGia');
    expect(still.body.phienBan).toBe(1);

    await api(t.app, admin).post(`/du-an-mau/${templateId}/luu-tru`).expect(201);
    await api(t.app, admin).post(`/du-an-mau/${templateId}/tao-du-an`, { ma: uniq('DA'), ten: 'Từ mẫu lưu trữ', ngayKhoiCong: '2026-12-06' }).expect(409);

    const blank = await api(t.app, admin).post('/du-an-mau', { ma: uniq('MAU'), ten: 'Mẫu nạp sẵn trống' }).expect(201);
    expect(blank.body.trangThai).toBe('NHAP');
    expect(blank.body.nguon).toBe('NAP_SAN');
    expect(blank.body.noiDung.tienDo.congViec).toEqual([]);
    const blankPreview = await api(t.app, admin).post(`/du-an-mau/${blank.body.id}/xem-truoc`, { ngayKhoiCong: '2026-12-06' }).expect(201);
    expect(blankPreview.body.ngayKetThuc).toBeNull();
    expect(blankPreview.body.soCongViec).toBe(0);
  }, 120_000);
});


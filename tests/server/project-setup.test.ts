// M26-3 (docs/58 mục C.2, C.6 số 3): bước khởi tạo tính từ dữ liệu thật; phân hệ chưa có thì ẩn;
// không áp dụng bắt buộc lý do và có vết. Dữ liệu trong tệp này đều là giả lập.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  assembleSetup, catalogOf, catalogRemovalError, checkStep, constructionPhaseWhere, coveredAmounts, defaultStepConfig,
  fillPath, measuredVersion, normRatioMet, SITE_COORDINATES_READY, splitVisible, stepConfigOf, UNBUILT_STEP_CODE,
  type CheckFacts, type StepConfig,
} from '../../app/server/src/projects/setup.js';
import { SETUP_CATALOG_KEY, SETUP_STEPS_KEY } from '../../app/server/src/projects/setup.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

function facts(patch: Partial<CheckFacts> = {}): CheckFacts {
  return {
    investorId: null, location: null, hasCoordinates: false, mainContractWithBoq: false, activeSchedule: false,
    normCovered: 0n, normTotal: 0n, hasSubcontract: false, approvedBudget: false, assignedRoles: [],
    diaryTemplateSaved: false, acceptanceSettingSaved: false, ...patch,
  };
}

describe('M26-3: hàm thuần của bước khởi tạo', () => {
  it('tỷ lệ định mức so bằng số nguyên, đúng ngưỡng thì đạt, dòng thành tiền bằng 0 không tính', () => {
    expect(normRatioMet(800n, 1000n, 8000)).toBe(true);
    expect(normRatioMet(799n, 1000n, 8000)).toBe(false);
    expect(normRatioMet(0n, 0n, 8000)).toBe(false);
    expect(coveredAmounts([{ amount: 0n, hasNorm: true }, { amount: 800n, hasNorm: true }, { amount: 200n, hasNorm: false }])).toEqual({ covered: 800n, total: 1000n });
  });

  it('chọn phiên bản hiệu lực mới nhất, chưa có thì bản số thứ tự cao nhất', () => {
    const nhap = { id: 'n', seq: 2, status: 'NHAP', effectiveDate: null };
    const old = { id: 'a', seq: 0, status: 'HIEU_LUC', effectiveDate: new Date('2026-01-01') };
    const newer = { id: 'b', seq: 1, status: 'HIEU_LUC', effectiveDate: new Date('2026-06-01') };
    expect(measuredVersion([nhap, old, newer])?.id).toBe('b');
    expect(measuredVersion([nhap, { ...nhap, id: 'm', seq: 1 }])?.id).toBe('n');
    expect(measuredVersion([])).toBeNull();
  });

  it('phân hệ chưa có và mã lạ bị ẩn; không áp dụng đè trạng thái; bước không bắt buộc không chặn xong', () => {
    const config: StepConfig = {
      nguongDinhMucPhanVan: 8000,
      buoc: [
        { ma: 'TIEN_DO_DANG_DUNG', ten: 'Tiến độ', batBuoc: true, duongDan: 'du-an/{duAnId}/tien-do' },
        { ma: 'HOP_DONG_GIAO_THAU', ten: 'Giao thầu', batBuoc: false, duongDan: 'du-an/{duAnId}' },
        { ma: UNBUILT_STEP_CODE, ten: 'Hồ sơ dự án', batBuoc: true, duongDan: 'du-an/{duAnId}/ho-so' },
        { ma: 'MA_CHUA_CO', ten: 'Bước lạ', batBuoc: true, duongDan: 'https://ngoai' },
      ],
    };
    const hidden = splitVisible(config.buoc);
    expect(hidden.buoc.map((step) => step.ma)).toEqual(['TIEN_DO_DANG_DUNG', 'HOP_DONG_GIAO_THAU']);
    expect(hidden.an.map((step) => step.lyDo)).toEqual(['Phân hệ chưa có', 'Phân hệ chưa có']);

    const open = assembleSetup(config, facts(), 'p1', []);
    expect(open.soBuoc).toBe(2);
    expect(open.xong).toBe(false);
    expect(open.buoc[0]).toMatchObject({ trangThai: 'CHUA', duongDan: 'du-an/p1/tien-do' });

    const waived = assembleSetup(config, facts({ activeSchedule: true }), 'p1', []);
    expect(waived.xong).toBe(true);
    expect(waived.soDat).toBe(1);

    const marked = assembleSetup(config, facts({ activeSchedule: true }), 'p1', [{
      stepCode: 'TIEN_DO_DANG_DUNG', reason: 'Không lập tiến độ riêng.', userId: 'u1', fullName: 'Người giả lập', at: '2026-11-30T00:00:00.000Z',
    }]);
    expect(marked.buoc[0]).toMatchObject({ trangThai: 'KHONG_AP_DUNG', lyDo: 'Không lập tiến độ riêng.', nguoi: { hoTen: 'Người giả lập' } });
    expect(marked.xong).toBe(true);
    expect(fillPath('https://acme.example/ra', 'p1')).toBe('du-an/p1');
    expect(fillPath('//acme.example/ra', 'p1')).toBe('du-an/p1');
  });

  it('tọa độ chỉ bị đòi khi M22-6 đã có; cấu hình hỏng thì về mặc định, danh sách rỗng hợp lệ thì giữ', () => {
    expect(SITE_COORDINATES_READY).toBe(false);
    expect(checkStep('THONG_TIN_DU_AN', facts({ investorId: 'i', location: 'Km 1', hasCoordinates: false }), 8000, 'p1').dat).toBe(true);
    expect(checkStep('THONG_TIN_DU_AN', facts({ investorId: 'i', location: 'Km 1', hasCoordinates: false }), 8000, 'p1', true).dat).toBe(false);
    expect(stepConfigOf({ buoc: 'sai' }).buoc).toHaveLength(defaultStepConfig().buoc.length);
    expect(stepConfigOf({ buoc: [], nguongDinhMucPhanVan: 5000 })).toMatchObject({ buoc: [], nguongDinhMucPhanVan: 5000 });
    expect(catalogOf('sai').linhVuc.map((item) => item.ma)).toContain('GT_CAU');
    expect(catalogRemovalError(catalogOf('sai'), [{ groupCode: null, fieldCode: 'GT_CAU', phaseCode: 'THI_CONG' }])).toBeNull();
    const stripped = { ...catalogOf('sai'), giaiDoan: catalogOf('sai').giaiDoan.filter((item) => item.ma !== 'THI_CONG') };
    expect(catalogRemovalError(stripped, [{ groupCode: null, fieldCode: null, phaseCode: 'THI_CONG' }])).toContain('THI_CONG');
    expect(constructionPhaseWhere()).toEqual({ phaseCode: 'THI_CONG' });
  });
});

describe.skipIf(!hasDatabase)('M26-3, C.6 số 3: khởi tạo dự án từ dữ liệu thật', () => {
  let t: TestApp;
  let admin: TestUser;
  let investorId: string;
  let selfId: string;
  let subId: string;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    investorId = (await createPartner(t.prisma, 'Ban QLDA giả lập', ['CHU_DAU_TU'])).id;
    selfId = (await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    subId = (await createPartner(t.prisma, 'Thầu phụ giả lập', ['THAU_PHU'])).id;
  });

  afterEach(async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: { in: [SETUP_STEPS_KEY, SETUP_CATALOG_KEY] } } });
  });

  afterAll(async () => {
    await t?.close();
  });

  async function setup(projectId: string, user: TestUser = admin) {
    const res = await api(t.app, user).get(`/du-an/${projectId}/khoi-tao`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as {
      xong: boolean; soDat: number; soBuoc: number; duocSua: boolean;
      buoc: { ma: string; trangThai: string; chiTiet: string; lyDo: string | null; batBuoc: boolean; duongDan: string; lamDuoc: boolean; vaiTroPhuTrach: string[] }[];
      an: { ma: string; lyDo: string }[];
      nguoiTheoDoi: { nguoiDungId: string }[];
      nguoiNoiBo: { id: string }[] | null;
    };
  }

  function step(body: Awaited<ReturnType<typeof setup>>, ma: string) {
    const found = body.buoc.find((item) => item.ma === ma);
    expect(found, ma).toBeTruthy();
    return found!;
  }

  async function mainContract(projectId: string, withBoq: boolean) {
    const contract = await createContractViaApi(t.app, admin, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HD'), ngayKy: '2026-03-01', benGiaoId: investorId, benNhanId: selfId, giaTri: '1000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu giả lập', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    if (withBoq) {
      const line = await api(t.app, admin).post(`/phien-ban/${contract.versions[0].id}/boq`, {
        phanId: contract.parts[0].id, maHieu: 'AF.1', noiDung: 'Bê tông giả lập', donVi: 'm3', khoiLuong: '1', donGia: '800',
      });
      expect(line.status, JSON.stringify(line.body)).toBe(201);
      return { contract, line: line.body as { lineKey: string; amount: string } };
    }
    return { contract, line: null };
  }

  it('C.6 số 3: thêm hợp đồng có BOQ thì bước 2 đạt; xóa bản tiến độ đang dùng thì bước 3 chưa', async () => {
    const projectId = await createProject(t.prisma, 'Dự án khởi tạo giả lập');
    const before = await setup(projectId);
    expect(before.soBuoc).toBe(8);
    expect(step(before, 'HOP_DONG_NHAN_THAU').trangThai).toBe('CHUA');
    expect(step(before, 'TIEN_DO_DANG_DUNG').trangThai).toBe('CHUA');
    expect(before.an).toEqual([]);

    const bare = await mainContract(projectId, false);
    expect(step(await setup(projectId), 'HOP_DONG_NHAN_THAU').trangThai).toBe('CHUA');
    const sub = await createContractViaApi(t.app, admin, projectId, {
      chieu: 'GIAO_THAU', so: uniq('TP'), ngayKy: '2026-04-01', benGiaoId: selfId, benNhanId: subId, giaTri: '500000',
      hopDongChaId: bare.contract.id,
      phan: [{ ma: 'P1', ten: 'Phần phụ giả lập', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await api(t.app, admin).post(`/phien-ban/${sub.versions[0].id}/boq`, {
      phanId: sub.parts[0].id, maHieu: 'TP.1', noiDung: 'Việc giao thầu giả lập', donVi: 'm3', khoiLuong: '1', donGia: '100',
    }).expect(201);
    const onlySub = await setup(projectId);
    expect(step(onlySub, 'HOP_DONG_NHAN_THAU').trangThai).toBe('CHUA');
    expect(step(onlySub, 'HOP_DONG_GIAO_THAU').trangThai).toBe('DAT');

    const added = await api(t.app, admin).post(`/phien-ban/${bare.contract.versions[0].id}/boq`, {
      phanId: bare.contract.parts[0].id, maHieu: 'AF.1', noiDung: 'Bê tông giả lập', donVi: 'm3', khoiLuong: '1', donGia: '800',
    });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(step(await setup(projectId), 'HOP_DONG_NHAN_THAU').trangThai).toBe('DAT');

    const schedule = await api(t.app, admin).post(`/du-an/${projectId}/tien-do`, { ten: 'Tiến độ giả lập' });
    expect(schedule.status, JSON.stringify(schedule.body)).toBe(201);
    await api(t.app, admin).post(`/tien-do/${schedule.body.id}/cong-viec`, { ten: 'Đổ bê tông giả lập', batDau: '2026-11-01', ketThuc: '2026-11-15' }).expect(201);
    await api(t.app, admin).post(`/tien-do/${schedule.body.id}/dat-dang-dung`).expect(201);
    expect(step(await setup(projectId), 'TIEN_DO_DANG_DUNG').trangThai).toBe('DAT');
    await t.prisma.schedule.delete({ where: { id: schedule.body.id } });
    expect(step(await setup(projectId), 'TIEN_DO_DANG_DUNG').trangThai).toBe('CHUA');
  });

  it('C.6 số 3: phân hệ chưa có thì bước ẩn, kể cả khi cấu hình có ghi bước đó', async () => {
    const projectId = await createProject(t.prisma);
    const current = await api(t.app, admin).get('/cau-hinh-khoi-tao-du-an').expect(200);
    const saved = await api(t.app, admin).put('/cau-hinh-khoi-tao-du-an', {
      buoc: {
        ...current.body.buoc,
        buoc: [
          ...current.body.buoc.buoc,
          { ma: UNBUILT_STEP_CODE, ten: 'Hồ sơ dự án', batBuoc: true, duongDan: 'du-an/{duAnId}/ho-so' },
          { ma: 'MA_CHUA_CO', ten: 'Bước lạ', batBuoc: true, duongDan: 'du-an/{duAnId}' },
        ],
      },
      danhMuc: current.body.danhMuc,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const body = await setup(projectId);
    expect(body.soBuoc).toBe(8);
    expect(body.buoc.map((item) => item.ma)).not.toContain(UNBUILT_STEP_CODE);
    expect(body.an).toEqual(expect.arrayContaining([
      expect.objectContaining({ ma: UNBUILT_STEP_CODE, lyDo: 'Phân hệ chưa có' }),
      expect.objectContaining({ ma: 'MA_CHUA_CO', lyDo: 'Phân hệ chưa có' }),
    ]));
  });

  it('C.6 số 3: không áp dụng bắt buộc lý do và có vết; bỏ đánh dấu thì tính lại', async () => {
    const projectId = await createProject(t.prisma);
    const empty = await api(t.app, admin).post(`/du-an/${projectId}/khoi-tao/khong-ap-dung`, { ma: 'TIEN_DO_DANG_DUNG', lyDo: '   ' });
    expect(empty.status).toBe(400);
    expect(JSON.stringify(empty.body)).toContain('Cần ghi lý do không áp dụng.');

    const marked = await api(t.app, admin).post(`/du-an/${projectId}/khoi-tao/khong-ap-dung`, { ma: 'TIEN_DO_DANG_DUNG', lyDo: 'Công trình không lập tiến độ riêng.' });
    expect(marked.status, JSON.stringify(marked.body)).toBe(201);
    const body = await setup(projectId);
    expect(step(body, 'TIEN_DO_DANG_DUNG')).toMatchObject({ trangThai: 'KHONG_AP_DUNG', lyDo: 'Công trình không lập tiến độ riêng.' });
    const logs = await t.prisma.auditLog.findMany({ where: { projectId, entityType: 'ProjectSetupWaiver' } });
    expect(logs).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'DANH_DAU', userId: admin.id })]));
    expect(logs.find((row) => row.action === 'DANH_DAU')?.after).toMatchObject({ lyDo: 'Công trình không lập tiến độ riêng.' });

    await api(t.app, admin).delete(`/du-an/${projectId}/khoi-tao/khong-ap-dung/TIEN_DO_DANG_DUNG`).expect(200);
    expect(step(await setup(projectId), 'TIEN_DO_DANG_DUNG').trangThai).toBe('CHUA');
    const undone = await t.prisma.auditLog.findMany({ where: { projectId, entityType: 'ProjectSetupWaiver', action: 'BO_DANH_DAU' } });
    expect(undone).toHaveLength(1);
  });

  it('người chỉ xem được đọc bước nhưng không đánh dấu; người ngoài dự án nhận 404; người theo dõi không được thêm quyền xem', async () => {
    const projectId = await createProject(t.prisma);
    const otherId = await createProject(t.prisma);
    const viewer = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherId }]);
    const seen = await setup(projectId, viewer);
    expect(seen.duocSua).toBe(false);
    expect(seen.nguoiNoiBo).toBeNull();
    expect((await api(t.app, viewer).post(`/du-an/${projectId}/khoi-tao/khong-ap-dung`, { ma: 'TIEN_DO_DANG_DUNG', lyDo: 'Không dùng.' })).status).toBe(403);
    expect((await api(t.app, outsider).get(`/du-an/${projectId}/khoi-tao`)).status).toBe(404);

    const follower = await createUser(t.prisma, []);
    const external = await t.prisma.user.create({ data: { username: uniq('ngoai'), fullName: 'Tài khoản ngoài giả lập', passwordHash: 'x', external: true } });
    expect((await api(t.app, admin).put(`/du-an/${projectId}/nguoi-theo-doi`, { nguoiDungIds: [external.id] })).status).toBe(400);
    const saved = await api(t.app, admin).put(`/du-an/${projectId}/nguoi-theo-doi`, { nguoiDungIds: [follower.id, follower.id] });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.nguoiTheoDoi).toEqual([expect.objectContaining({ nguoiDungId: follower.id })]);
    expect(await t.prisma.roleAssignment.count({ where: { userId: follower.id } })).toBe(0);
    expect((await api(t.app, follower).get(`/du-an/${projectId}`)).status).toBe(404);
    expect((await api(t.app, follower).get(`/du-an/${projectId}/khoi-tao`)).status).toBe(404);
  });

  it('định mức tính trên BOQ nhận thầu: đủ ngưỡng thì đạt, định mức 0 thì chưa', async () => {
    const projectId = await createProject(t.prisma);
    const { contract, line } = await mainContract(projectId, true);
    const small = await api(t.app, admin).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: 'AF.2', noiDung: 'Cốt thép giả lập', donVi: 'kg', khoiLuong: '1', donGia: '200',
    });
    expect(small.status).toBe(201);
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Xi măng giả lập', unit: 'kg' } });
    const norm = await t.prisma.materialNorm.create({
      data: { projectId, contractId: contract.id, versionId: contract.versions[0].id, lineKey: line!.lineKey, materialId: material.id, rate: '1.500000' },
    });
    const enough = step(await setup(projectId), 'DINH_MUC_VAT_TU');
    expect(enough.trangThai).toBe('DAT');
    expect(enough.chiTiet).toContain('800 đồng');
    expect(enough.chiTiet).toContain('1000 đồng');
    await t.prisma.materialNorm.update({ where: { id: norm.id }, data: { rate: '0' } });
    expect(step(await setup(projectId), 'DINH_MUC_VAT_TU').trangThai).toBe('CHUA');
  });

  it('thông tin, dự toán đã duyệt, vai trò theo dự án, mẫu nhật ký và thành phần ký đọc từ bản ghi thật', async () => {
    const projectId = await createProject(t.prisma);
    expect(step(await setup(projectId), 'THONG_TIN_DU_AN').trangThai).toBe('CHUA');
    expect(step(await setup(projectId), 'GAN_NGUOI').trangThai).toBe('CHUA');
    const patched = await api(t.app, admin).patch(`/du-an/${projectId}`, { diaDiem: 'Km 12 giả lập', chuDauTuId: investorId, nhom: 'CHUNG', linhVuc: 'GT_CAU', giaiDoan: 'THI_CONG' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body).toMatchObject({ groupCode: 'CHUNG', fieldCode: 'GT_CAU', phaseCode: 'THI_CONG', location: 'Km 12 giả lập' });
    expect(step(await setup(projectId), 'THONG_TIN_DU_AN').trangThai).toBe('DAT');
    expect((await api(t.app, admin).patch(`/du-an/${projectId}`, { linhVuc: 'KHONG_CO' })).status).toBe(400);

    await t.prisma.costBudget.create({ data: { projectId, version: 0, status: 'NHAP', effectiveDate: new Date('2026-11-01T00:00:00.000Z') } });
    expect(step(await setup(projectId), 'DU_TOAN_NOI_BO').trangThai).toBe('CHUA');
    await t.prisma.costBudget.update({ where: { projectId_version: { projectId, version: 0 } }, data: { status: 'DA_DUYET' } });
    expect(step(await setup(projectId), 'DU_TOAN_NOI_BO').trangThai).toBe('DAT');

    for (const vaiTro of ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG', 'THU_KHO'] as const) {
      expect((await api(t.app, admin).post(`/nguoi-dung/${admin.id}/vai-tro`, { vaiTro, duAnId: projectId })).status).toBe(201);
    }
    expect(step(await setup(projectId), 'GAN_NGUOI').trangThai).toBe('DAT');

    expect((await api(t.app, admin).put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['thoiTiet'] })).status).toBe(200);
    expect(step(await setup(projectId), 'MAU_NHAT_KY_VA_KY').trangThai).toBe('CHUA');
    expect(step(await setup(projectId), 'MAU_NHAT_KY_VA_KY').duongDan).toContain('nghiem-thu/cau-hinh');
    expect((await api(t.app, admin).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { noiBoDatTruoc: true })).status).toBe(200);
    const signing = step(await setup(projectId), 'MAU_NHAT_KY_VA_KY');
    expect(signing.trangThai).toBe('DAT');
  });

  it('GY-0004b, PL-01: bước mẫu nhật ký dẫn tới thẻ Mẫu nhật ký; từng bước báo người gọi làm được không và vai trò phụ trách', async () => {
    const projectId = await createProject(t.prisma);
    const chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    const director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const forChief = await setup(projectId, chief);
    expect(step(forChief, 'MAU_NHAT_KY_VA_KY')).toMatchObject({ duongDan: `du-an/${projectId}/nhat-ky/mau`, lamDuoc: true });
    expect(step(forChief, 'GAN_NGUOI')).toMatchObject({ lamDuoc: false, vaiTroPhuTrach: ['QUAN_TRI'] });
    expect(step(forChief, 'HOP_DONG_NHAN_THAU').lamDuoc).toBe(false);
    const forDirector = step(await setup(projectId, director), 'MAU_NHAT_KY_VA_KY');
    expect(forDirector.lamDuoc).toBe(false);
    expect(forDirector.vaiTroPhuTrach).toContain('CHI_HUY_TRUONG');
    expect(forDirector.vaiTroPhuTrach).not.toContain('QUAN_TRI');
    // Cờ chỉ để hiển thị: API vẫn tự kiểm quyền, đúng với cờ.
    const body = { truongBatBuoc: ['thoiTiet'] };
    expect((await api(t.app, director).put(`/du-an/${projectId}/nhat-ky/mau`, body)).status).toBe(403);
    expect((await api(t.app, chief).put(`/du-an/${projectId}/nhat-ky/mau`, body)).status).toBe(200);
    expect((await setup(projectId, admin)).buoc.every((item) => item.lamDuoc)).toBe(true);
  });

  it('lọc tổng quan theo giai đoạn không đổi danh sách khi không gửi mã; mã lạ thì từ chối', async () => {
    const building = await createProject(t.prisma, 'Dự án đang thi công giả lập');
    const other = await createProject(t.prisma, 'Dự án chưa phân giai đoạn giả lập');
    await api(t.app, admin).patch(`/du-an/${building}`, { giaiDoan: 'THI_CONG' }).expect(200);
    const all = await api(t.app, admin).get('/tong-quan').expect(200);
    const ids = (rows: { duAnId: string }[]) => rows.map((row) => row.duAnId);
    expect(ids(all.body.duAn)).toEqual(expect.arrayContaining([building, other]));
    const filtered = await api(t.app, admin).get('/tong-quan?giaiDoan=THI_CONG').expect(200);
    expect(ids(filtered.body.duAn)).toContain(building);
    expect(ids(filtered.body.duAn)).not.toContain(other);
    const supplement = await api(t.app, admin).get('/tong-quan/bo-sung?giaiDoan=BAO_HANH').expect(200);
    expect(JSON.stringify(supplement.body)).not.toContain(building);
    const materials = await api(t.app, admin).get('/tong-quan/vat-tu?giaiDoan=THI_CONG').expect(200);
    expect(ids(materials.body.duAn)).toContain(building);
    expect(ids(materials.body.duAn)).not.toContain(other);
    const bad = await api(t.app, admin).get('/tong-quan?giaiDoan=KHONG_CO');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('Giai đoạn không có trong danh mục khởi tạo dự án.');
  }, 30_000);

  it('không bỏ mã danh mục đang có dự án dùng; đổi tên thì được', async () => {
    const projectId = await createProject(t.prisma);
    await api(t.app, admin).patch(`/du-an/${projectId}`, { giaiDoan: 'THI_CONG' }).expect(200);
    const current = await api(t.app, admin).get('/cau-hinh-khoi-tao-du-an').expect(200);
    const without = {
      ...current.body.danhMuc,
      giaiDoan: current.body.danhMuc.giaiDoan.filter((item: { ma: string }) => item.ma !== 'THI_CONG'),
    };
    const removed = await api(t.app, admin).put('/cau-hinh-khoi-tao-du-an', { buoc: current.body.buoc, danhMuc: without });
    expect(removed.status).toBe(400);
    expect(JSON.stringify(removed.body)).toContain('THI_CONG');
    const renamed = {
      ...current.body.danhMuc,
      giaiDoan: current.body.danhMuc.giaiDoan.map((item: { ma: string; ten: string }) => item.ma === 'THI_CONG' ? { ...item, ten: 'Đang thi công' } : item),
    };
    expect((await api(t.app, admin).put('/cau-hinh-khoi-tao-du-an', { buoc: current.body.buoc, danhMuc: renamed })).status).toBe(200);
  });
});

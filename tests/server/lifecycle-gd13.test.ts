// GD-13 (docs/60 mục 15.8): bước vòng đời dự án do máy chủ tính từ giai đoạn dự án và cấu hình `vongDoiDuAn`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_DONE, defaultLifecycleConfig, LIFECYCLE_SETTING_KEY, LifecycleConfigInput, lifecycleConfigOf, lifecycleView } from '../../app/server/src/projects/lifecycle-steps.js';
import { defaultCatalog } from '../../app/server/src/projects/setup.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const cfg = defaultLifecycleConfig();
const catalog = defaultCatalog();
const states = (phase: string | null) => lifecycleView(cfg, catalog, phase).buoc.map((b) => b.trangThai);

describe('GD-13: hàm thuần các bước vòng đời', () => {
  it('GD-13: mặc định năm bước Chuẩn bị, Thi công, Nghiệm thu, Bàn giao, Quyết toán', () => {
    expect(cfg.buoc.map((b) => b.ten)).toEqual(['Chuẩn bị', 'Thi công', 'Nghiệm thu', 'Bàn giao', 'Quyết toán']);
  });

  it('GD-13: bước trước bước hiện tại là XONG, bước hiện tại DANG, sau là CHUA; giai đoạn mặc định của danh mục đều gắn được', () => {
    expect(states('CHUAN_BI')).toEqual(['DANG', 'CHUA', 'CHUA', 'CHUA', 'CHUA']);
    expect(states('THI_CONG')).toEqual(['XONG', 'DANG', 'CHUA', 'CHUA', 'CHUA']);
    expect(states('BAO_HANH')).toEqual(['XONG', 'XONG', 'XONG', 'XONG', 'DANG']);
    expect(states('DA_DONG')).toEqual(['XONG', 'XONG', 'XONG', 'XONG', 'XONG']);
    for (const phase of catalog.giaiDoan) expect(lifecycleView(cfg, catalog, phase.ma).ghiChu).toBeNull();
    expect(lifecycleView(cfg, catalog, 'THI_CONG').giaiDoan).toEqual({ ma: 'THI_CONG', ten: 'Thi công' });
  });

  it('GD-13: chưa chọn giai đoạn hoặc giai đoạn chưa gắn bước thì mọi bước CHUA kèm ghi chú, không đoán', () => {
    const none = lifecycleView(cfg, catalog, null);
    expect(none.buoc.every((b) => b.trangThai === 'CHUA')).toBe(true);
    expect(none.ghiChu).toBe('Dự án chưa chọn giai đoạn.');
    const strange = lifecycleView(cfg, { ...catalog, giaiDoan: [...catalog.giaiDoan, { ma: 'TAM_DUNG', ten: 'Tạm dừng' }] }, 'TAM_DUNG');
    expect(strange.buoc.every((b) => b.trangThai === 'CHUA')).toBe(true);
    expect(strange.ghiChu).toMatch(/Giai đoạn "Tạm dừng" chưa gắn với bước nào/);
  });

  it('GD-13: cấu hình kiểm mã bước trùng, bước gắn không có, giai đoạn gắn hai lần, mã HOAN_TAT dành riêng; hỏng thì dùng mặc định', () => {
    const ok = (value: unknown) => LifecycleConfigInput.safeParse(value).success;
    expect(ok(cfg)).toBe(true);
    expect(ok({ ...cfg, buoc: [...cfg.buoc, cfg.buoc[0]] })).toBe(false);
    expect(ok({ ...cfg, ganGiaiDoan: [{ giaiDoan: 'X', buoc: 'KHONG_CO' }] })).toBe(false);
    expect(ok({ ...cfg, ganGiaiDoan: [{ giaiDoan: 'X', buoc: 'THI_CONG' }, { giaiDoan: 'X', buoc: 'CHUAN_BI' }] })).toBe(false);
    expect(ok({ ...cfg, buoc: [{ ma: ALL_DONE, ten: 'Xong' }], ganGiaiDoan: [] })).toBe(false);
    expect(ok({ buoc: [], ganGiaiDoan: [] })).toBe(false);
    expect(lifecycleConfigOf({ buoc: 'hỏng' })).toEqual(cfg);
    expect(lifecycleConfigOf(undefined)).toEqual(cfg);
  });
});

describe.skipIf(!hasDatabase)('GD-13: bước vòng đời qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let contracts: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
  });

  afterAll(async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: LIFECYCLE_SETTING_KEY } });
    await t.close();
  });

  it('GD-13: chi tiết dự án trả vongDoi theo giai đoạn; đổi giai đoạn thì bước đổi theo', async () => {
    const before = (await api(t.app, engineer).get(`/du-an/${projectId}`).expect(200)).body;
    expect(before.vongDoi.ghiChu).toBe('Dự án chưa chọn giai đoạn.');
    expect(before.vongDoi.buoc.map((b: { trangThai: string }) => b.trangThai)).toEqual(['CHUA', 'CHUA', 'CHUA', 'CHUA', 'CHUA']);
    await api(t.app, contracts).patch(`/du-an/${projectId}`, { giaiDoan: 'THI_CONG' }).expect(200);
    const after = (await api(t.app, engineer).get(`/du-an/${projectId}`).expect(200)).body;
    expect(after.vongDoi).toMatchObject({ giaiDoan: { ma: 'THI_CONG', ten: 'Thi công' }, ghiChu: null });
    expect(after.vongDoi.buoc.find((b: { trangThai: string }) => b.trangThai === 'DANG')).toMatchObject({ ma: 'THI_CONG', ten: 'Thi công' });
  });

  it('GD-13: cấu hình đọc được, chỉ người có DU_AN_SUA toàn công ty sửa được, có vết; tên bước mới hiện ngay ở chi tiết dự án', async () => {
    const got = (await api(t.app, engineer).get('/cau-hinh-vong-doi-du-an').expect(200)).body;
    expect(got.macDinh).toEqual(cfg);
    await api(t.app, engineer).put('/cau-hinh-vong-doi-du-an', cfg).expect(403);
    await api(t.app, contracts).put('/cau-hinh-vong-doi-du-an', { ...cfg, ganGiaiDoan: [{ giaiDoan: 'THI_CONG', buoc: 'KHONG_CO' }] }).expect(400);
    const renamed = { ...cfg, buoc: cfg.buoc.map((b) => (b.ma === 'THI_CONG' ? { ...b, ten: 'Thi công xây lắp' } : b)) };
    await api(t.app, contracts).put('/cau-hinh-vong-doi-du-an', renamed).expect(200);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: LIFECYCLE_SETTING_KEY }, orderBy: { at: 'desc' } });
    expect(audit?.userId).toBe(contracts.id);
    const detail = (await api(t.app, engineer).get(`/du-an/${projectId}`).expect(200)).body;
    expect(detail.vongDoi.buoc.find((b: { trangThai: string }) => b.trangThai === 'DANG').ten).toBe('Thi công xây lắp');
    await api(t.app, contracts).put('/cau-hinh-vong-doi-du-an', cfg).expect(200);
  });
});

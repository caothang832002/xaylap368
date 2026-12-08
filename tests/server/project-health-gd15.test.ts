// GD-15 (docs/60 mục 15.9): đèn giao thông sức khỏe dự án — đèn tổng và 4 đèn thành phần do máy chủ tính từ số đã có.
// Kiểm: ngưỡng chuyển vàng, đỏ (cấu hình của 368, không viết cứng); người không có quyền xem tiền thì đèn tiền null và đèn tổng không
// dựa vào tiền; đèn chất lượng, an toàn theo quyền xem phân hệ; API cấu hình có quyền và vết.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  countHealth,
  defaultHealthConfig,
  HEALTH_SETTING_KEY,
  HealthConfigInput,
  healthConfigOf,
  projectHealth,
  worstColor,
  type HealthInput,
} from '../../app/server/src/overview/project-health.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const cfg = defaultHealthConfig();
const base = (change: Partial<HealthInput> = {}): HealthInput => ({
  tienDo: { coTienDo: true, chenhLechPhanVan: 0, tyLeThucTePhanVan: 5000, tyLeKeHoachPhanVan: 5000, mocQuaHan: 0 },
  tien: { chiPhiMuc: null, chiPhiThucHienPhanVan: 4000, daNghiemThu368: 1_000_000_000n, phaiThuQuaHan368: 0n },
  chatLuong: { ncrMo: 0, ncrQuaHan: 0 },
  anToan: { suCoMo: 0, suCoNghiemTrong: 0 },
  ...change,
});
const progress = (chenhLechPhanVan: number, mocQuaHan = 0) => projectHealth(base({ tienDo: { coTienDo: true, chenhLechPhanVan, tyLeThucTePhanVan: 5000 + chenhLechPhanVan, tyLeKeHoachPhanVan: 5000, mocQuaHan } }), cfg).tienDo.mau;

describe('GD-15: hàm thuần đèn sức khỏe dự án', () => {
  it('GD-15: mọi mặt ổn thì đèn tổng xanh kèm lý do bằng chữ', () => {
    const h = projectHealth(base(), cfg);
    expect([h.tong.mau, h.tienDo.mau, h.tien?.mau, h.chatLuong?.mau, h.anToan?.mau]).toEqual(['XANH', 'XANH', 'XANH', 'XANH', 'XANH']);
    expect(h.tong.lyDo).toEqual(['Các mặt đang theo dõi đều ổn.']);
    expect(h.tienDo.lyDo[0]).toMatch(/Đúng hoặc nhanh hơn kế hoạch/);
  });

  it('GD-15: ngưỡng tiến độ — chậm 5 điểm % là vàng, 10 điểm % là đỏ (ngay tại ngưỡng); mốc quá hạn là đỏ; chưa có tiến độ là chưa rõ', () => {
    expect(progress(-499)).toBe('XANH');
    expect(progress(-500)).toBe('VANG');
    expect(progress(-999)).toBe('VANG');
    expect(progress(-1000)).toBe('DO');
    expect(progress(300)).toBe('XANH');
    expect(progress(0, 1)).toBe('DO');
    const late = projectHealth(base({ tienDo: { coTienDo: true, chenhLechPhanVan: -1250, tyLeThucTePhanVan: 3750, tyLeKeHoachPhanVan: 5000, mocQuaHan: 0 } }), cfg);
    expect(late.tienDo.lyDo[0]).toBe('Chậm 12,5 điểm % so với kế hoạch (thực tế 37,5%, kế hoạch 50%).');
    const none = projectHealth(base({ tienDo: { coTienDo: false, chenhLechPhanVan: null, tyLeThucTePhanVan: null, tyLeKeHoachPhanVan: null, mocQuaHan: 0 } }), cfg);
    expect(none.tienDo.mau).toBe('CHUA_RO');
    // Ngưỡng là cấu hình: nới ngưỡng thì cùng số đổi màu.
    const loose = { ...cfg, tienDo: { chamVangDiem: 15, chamDoDiem: 30, mocQuaHanDo: 0 } };
    expect(projectHealth(base({ tienDo: { coTienDo: true, chenhLechPhanVan: -1000, tyLeThucTePhanVan: 4000, tyLeKeHoachPhanVan: 5000, mocQuaHan: 3 } }), loose).tienDo.mau).toBe('XANH');
  });

  it('GD-15: đèn tiền — mức chi phí đỏ, vàng lấy từ báo cáo chi phí; phải thu quá hạn so giá trị đã nghiệm thu tính bằng số nguyên', () => {
    const money = (tien: HealthInput['tien']) => projectHealth(base({ tien }), cfg).tien!;
    expect(money({ chiPhiMuc: 'DO', chiPhiThucHienPhanVan: 10_250, daNghiemThu368: 1n, phaiThuQuaHan368: 0n })).toMatchObject({ mau: 'DO', lyDo: ['Chi phí đã vượt hoặc dự báo vượt dự toán (thực hiện 102,5% dự toán).', 'Không có nợ phải thu quá hạn.'] });
    expect(money({ chiPhiMuc: 'VANG', chiPhiThucHienPhanVan: 9_000, daNghiemThu368: 1n, phaiThuQuaHan368: 0n }).mau).toBe('VANG');
    // Mặc định: có nợ quá hạn là vàng; từ 10% giá trị đã nghiệm thu là đỏ. Số tiền lớn hơn số nguyên an toàn vẫn đúng.
    const big = 90_071_992_547_409_930n;
    expect(money({ chiPhiMuc: null, chiPhiThucHienPhanVan: null, daNghiemThu368: big, phaiThuQuaHan368: big / 10n - 1n }).mau).toBe('VANG');
    expect(money({ chiPhiMuc: null, chiPhiThucHienPhanVan: null, daNghiemThu368: big, phaiThuQuaHan368: big / 10n })).toMatchObject({ mau: 'DO', lyDo: ['Phải thu quá hạn bằng 10% giá trị đã nghiệm thu.'] });
    expect(money({ chiPhiMuc: null, chiPhiThucHienPhanVan: null, daNghiemThu368: 0n, phaiThuQuaHan368: 5n })).toMatchObject({ mau: 'DO', lyDo: ['Có nợ phải thu quá hạn.'] });
    const noCost = { ...cfg, tien: { theoMucChiPhi: false, noQuaHanVangPhanVan: 500, noQuaHanDoPhanVan: 2000 } };
    expect(projectHealth(base({ tien: { chiPhiMuc: 'DO', chiPhiThucHienPhanVan: 12_000, daNghiemThu368: 100n, phaiThuQuaHan368: 4n } }), noCost).tien!.mau).toBe('XANH');
  });

  it('GD-15: không được xem tiền thì đèn tiền null và đèn tổng không dựa vào tiền (không lộ tình trạng tiền)', () => {
    const red = { chiPhiMuc: 'DO' as const, chiPhiThucHienPhanVan: 11_000, daNghiemThu368: 1n, phaiThuQuaHan368: 1n };
    expect(projectHealth(base({ tien: red }), cfg).tong.mau).toBe('DO');
    const hidden = projectHealth(base({ tien: null }), cfg);
    expect(hidden.tien).toBeNull();
    expect(hidden.tong.mau).toBe('XANH');
    expect(hidden.tong.lyDo.join(' ')).not.toMatch(/Tiền|Chi phí|phải thu/);
  });

  it('GD-15: chất lượng (NCR mở vàng, NCR quá hạn đỏ), an toàn (sự cố chưa đóng vàng, tai nạn hoặc nghiêm trọng đỏ); đèn tổng là màu xấu nhất, lý do ghi mặt nào', () => {
    expect(projectHealth(base({ chatLuong: { ncrMo: 2, ncrQuaHan: 0 } }), cfg).chatLuong!.mau).toBe('VANG');
    expect(projectHealth(base({ chatLuong: { ncrMo: 2, ncrQuaHan: 1 } }), cfg).chatLuong!.mau).toBe('DO');
    expect(projectHealth(base({ anToan: { suCoMo: 1, suCoNghiemTrong: 0 } }), cfg).anToan!.mau).toBe('VANG');
    const h = projectHealth(base({ anToan: { suCoMo: 1, suCoNghiemTrong: 1 }, chatLuong: { ncrMo: 1, ncrQuaHan: 0 } }), cfg);
    expect(h.anToan!.mau).toBe('DO');
    expect(h.tong.mau).toBe('DO');
    expect(h.tong.lyDo).toEqual(['Chất lượng: 1 NCR đang mở, chưa có NCR quá hạn.', 'An toàn: 1 tai nạn lao động hoặc sự cố mức nghiêm trọng trở lên trong 30 ngày gần nhất.']);
    expect(projectHealth(base({ chatLuong: null, anToan: null, tien: null, tienDo: { coTienDo: false, chenhLechPhanVan: null, tyLeThucTePhanVan: null, tyLeKeHoachPhanVan: null, mocQuaHan: 0 } }), cfg).tong).toEqual({ mau: 'CHUA_RO', lyDo: ['Chưa đủ số liệu để đánh giá.'] });
    expect(worstColor(['XANH', 'CHUA_RO', 'VANG'])).toBe('VANG');
    expect(worstColor([])).toBe('CHUA_RO');
    expect(countHealth(['DO', 'XANH', 'DO', 'CHUA_RO'])).toEqual({ XANH: 1, VANG: 0, DO: 2, CHUA_RO: 1 });
  });

  it('GD-15: cấu hình ngưỡng kiểm vàng không lớn hơn đỏ, số nguyên không âm; hỏng thì dùng mặc định', () => {
    const ok = (v: unknown) => HealthConfigInput.safeParse(v).success;
    expect(ok(cfg)).toBe(true);
    expect(ok({ ...cfg, tienDo: { ...cfg.tienDo, chamVangDiem: 20 } })).toBe(false);
    expect(ok({ ...cfg, tien: { ...cfg.tien, noQuaHanVangPhanVan: 3000 } })).toBe(false);
    expect(ok({ ...cfg, chatLuong: { ncrMoVang: -1, ncrQuaHanDo: 1 } })).toBe(false);
    expect(ok({ ...cfg, anToan: { ...cfg.anToan, soNgayXet: 1.5 } })).toBe(false);
    expect(healthConfigOf({ tienDo: 'hỏng' })).toEqual(cfg);
    expect(healthConfigOf(undefined)).toEqual(cfg);
  });
});

describe.skipIf(!hasDatabase)('GD-15: đèn sức khỏe qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProject: string;
  let chiefAccountant: TestUser;
  let commander: TestUser;
  let engineer: TestUser;
  let contracts: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập GD-15');
    otherProject = await createProject(t.prisma, 'Dự án khác GD-15');
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    commander = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'VAN_THU', projectId }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    // Một tai nạn lao động vừa xảy ra (chưa đóng) ở dự án.
    await t.prisma.safetyEvent.create({ data: { projectId, seq: 1, number: 'SC-0001', kind: 'TAI_NAN_LAO_DONG', occurredAt: new Date(), description: 'Sự cố giả lập GD-15', reporterId: commander.id, syncKey: uniq('sc'), status: 'DA_TIEP_NHAN' } });
  });

  afterAll(async () => {
    await t.prisma.appSetting.deleteMany({ where: { key: HEALTH_SETTING_KEY } });
    await t.close();
  });

  type Light = { mau: string; lyDo: string[] } | null;
  type Row = { duAnId: string; den: { tong: Light; tienDo: Light; tien: Light; chatLuong: Light; anToan: Light } };
  const lights = async (user: TestUser, query = '') => (await api(t.app, user).get(`/tong-quan/den-suc-khoe${query}`).expect(200)).body as { duAn: Row[]; demDen: Record<string, number> };

  it('GD-15: tai nạn lao động làm đèn an toàn và đèn tổng đỏ; người có quyền xem tiền thấy đèn tiền, chỉ huy trưởng (không xem dòng tiền) thấy null', async () => {
    const full = (await lights(chiefAccountant)).duAn.find((r) => r.duAnId === projectId)!;
    expect(full.den.anToan?.mau).toBe('DO');
    expect(full.den.tong?.mau).toBe('DO');
    expect(full.den.tien).toMatchObject({ mau: 'XANH' });
    expect(full.den.chatLuong).toMatchObject({ mau: 'XANH', lyDo: ['Không có NCR đang mở.'] });
    const commanderView = (await lights(commander)).duAn.find((r) => r.duAnId === projectId)!;
    expect(commanderView.den.tien).toBeNull();
    expect(commanderView.den.anToan?.mau).toBe('DO');
    // Văn thư không có quyền xem an toàn, tiền: hai đèn đó null, đèn tổng không lộ tai nạn (chỉ dựa vào tiến độ, chất lượng).
    const eng = await lights(engineer);
    const engRow = eng.duAn.find((r) => r.duAnId === projectId)!;
    expect([engRow.den.tien, engRow.den.anToan]).toEqual([null, null]);
    expect(engRow.den.chatLuong?.mau).toBe('XANH');
    expect(engRow.den.tong).toEqual({ mau: 'XANH', lyDo: ['Các mặt đang theo dõi đều ổn.'] });
    expect(eng.duAn.some((r) => r.duAnId === otherProject)).toBe(false);
  });

  it('GD-15: GET /tong-quan trả đèn từng dự án, số dự án theo màu và màu xấu nhất theo tỉnh — cùng kết quả với API đèn', async () => {
    const o = (await api(t.app, chiefAccountant).get('/tong-quan').expect(200)).body as { duAn: Row[]; demDen: Record<string, number>; theoTinh: { dong: { duAnIds: string[]; demDen: Record<string, number>; denXauNhat: string }[] } };
    const row = o.duAn.find((r) => r.duAnId === projectId)!;
    const viaApi = (await lights(chiefAccountant, `?duAnId=${projectId}`)).duAn;
    expect(viaApi).toHaveLength(1);
    expect(row.den).toEqual(viaApi[0]!.den);
    expect(o.demDen.DO).toBeGreaterThanOrEqual(1);
    const province = o.theoTinh.dong.find((d) => d.duAnIds.includes(projectId))!;
    expect(province.denXauNhat).toBe('DO');
    expect(province.demDen.DO).toBeGreaterThanOrEqual(1);
    await api(t.app, chiefAccountant).get('/tong-quan/den-suc-khoe?duAnId=khong-phai-ma').expect(400);
    expect((await lights(chiefAccountant, `?duAnId=${otherProject}`)).duAn).toEqual([]);
  });

  it('GD-15: ngưỡng là cấu hình — chỉ DU_AN_SUA toàn công ty sửa được, có vết; tắt ngưỡng đỏ thì sự cố chưa đóng chỉ còn vàng', async () => {
    const got = (await api(t.app, engineer).get('/cau-hinh-den-suc-khoe').expect(200)).body;
    expect(got.macDinh).toEqual(cfg);
    await api(t.app, commander).put('/cau-hinh-den-suc-khoe', cfg).expect(403);
    await api(t.app, contracts).put('/cau-hinh-den-suc-khoe', { ...cfg, tienDo: { ...cfg.tienDo, chamVangDiem: 50 } }).expect(400);
    await api(t.app, contracts).put('/cau-hinh-den-suc-khoe', { ...cfg, anToan: { ...cfg.anToan, suCoNghiemTrongDo: 0 } }).expect(200);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: HEALTH_SETTING_KEY }, orderBy: { at: 'desc' } });
    expect(audit?.userId).toBe(contracts.id);
    const row = (await lights(commander, `?duAnId=${projectId}`)).duAn[0]!;
    expect(row.den.anToan).toEqual({ mau: 'VANG', lyDo: ['1 sự cố an toàn chưa đóng.'] });
    await api(t.app, contracts).put('/cau-hinh-den-suc-khoe', cfg).expect(200);
  });
});

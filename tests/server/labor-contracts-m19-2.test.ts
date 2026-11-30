// M19-2 (docs/52 mục 3.2, 4.2, 4.10; kiểm thử M19 số 3, 4, 5): hợp đồng lao động và phụ lục, giá trị hiệu lực tại ngày,
// quy tắc PL-57, PL-61 nạp sẵn tham số trống (CANH_BAO, CHUA-DOI-CHIEU), nhắc NHAN_SU, mẫu in là chỗ cắm.
// Dữ liệu đều là giả lập; số tiền là số nguyên đồng.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import type { LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { DEFAULT_NHAN_SU_CONFIG, nhanSuConfigFrom } from '../../app/server/src/personnel/hr-config.js';
import {
  addMonths,
  consecutiveFixedTerm,
  contractEnd,
  overlapProblem,
  PL57_NO_PARAMS,
  PL57_RULE_CODE,
  pl57Evaluation,
  PL61_NO_PARAMS,
  PL61_RULE_CODE,
  pl61Evaluation,
  termsAt,
  type AmendmentForTerms,
  type ContractForTerms,
} from '../../app/server/src/personnel/labor-contract-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
const plusDays = (n: number) => {
  const now = new Date();
  return iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + n)));
};

function contract(over: Partial<ContractForTerms> = {}): ContractForTerms {
  return { effectiveFrom: d('2026-01-01'), effectiveTo: d('2026-12-31'), terminatedOn: null, salaryAmount: 10_000_000n, salaryUnit: 'THANG', allowances: [{ thanhPhan: 'AN_CA', soTien: '500000' }], jobTitleId: null, workplaceText: 'Trụ sở', workplaceProjectId: null, ...over };
}

function amendment(over: Partial<AmendmentForTerms> & { changes: unknown }): AmendmentForTerms {
  return { id: over.id ?? 'a', number: over.number ?? 'PL', effectiveFrom: over.effectiveFrom ?? d('2026-03-01'), createdAt: over.createdAt ?? d('2026-02-01'), status: over.status ?? 'HIEU_LUC', changes: over.changes };
}

function rule(code: string, params: unknown, extra: Partial<LegalRuleRow> = {}): LegalRuleRow {
  return { id: 'r', code, version: 1, description: '', basisDocument: 'Văn bản giả lập', basisArticle: null, basisClause: null, effectiveFrom: d('2026-01-01'), effectiveTo: null, fundingSources: [], directions: [], workTypes: [], params, action: 'CANH_BAO', legalStatus: 'CHUA_DOI_CHIEU', supersededAt: null, ...extra };
}

describe('M19-2: hàm thuần hợp đồng lao động', () => {
  it('kiểm thử M19 số 3: giá trị hiệu lực tại ngày = hợp đồng + phụ lục HIEU_LUC có hiệu lực ≤ ngày, theo thứ tự; nháp không áp', () => {
    const c = contract();
    const list = [
      amendment({ id: 'p2', number: 'PL02', effectiveFrom: d('2026-06-01'), changes: { luong: '14000000', noiLamViec: 'Dự án giả lập' } }),
      amendment({ id: 'p1', number: 'PL01', effectiveFrom: d('2026-03-01'), changes: { luong: '12000000', phuCap: [] } }),
      amendment({ id: 'p3', number: 'PL03', effectiveFrom: d('2026-04-01'), status: 'NHAP', changes: { luong: '99000000' } }),
    ];
    expect(termsAt(c, list, d('2025-12-31'))).toBeNull();
    const feb = termsAt(c, list, d('2026-02-28'))!;
    expect([feb.luong, feb.phuCap, feb.phuLucDaAp]).toEqual([10_000_000n, [{ thanhPhan: 'AN_CA', soTien: 500_000n }], []]);
    const apr = termsAt(c, list, d('2026-04-15'))!;
    expect([apr.luong, apr.phuCap, apr.phuLucDaAp]).toEqual([12_000_000n, [], ['PL01']]);
    const jul = termsAt(c, list, d('2026-07-01'))!;
    expect([jul.luong, jul.noiLamViec, jul.phuLucDaAp]).toEqual([14_000_000n, 'Dự án giả lập', ['PL01', 'PL02']]);
    expect(termsAt(c, list, d('2027-01-01'))).toBeNull();
    // Gia hạn bằng phụ lục kéo dài thời hạn; chấm dứt cắt ngắn.
    const ext = [amendment({ number: 'PL04', effectiveFrom: d('2026-12-01'), changes: { giaHanDen: '2027-06-30' } })];
    expect(iso(contractEnd(c, ext)!)).toBe('2027-06-30');
    expect(termsAt(c, ext, d('2027-03-01'))?.denNgay).toEqual(d('2027-06-30'));
    const ended = contract({ terminatedOn: d('2026-05-31') });
    expect(termsAt(ended, ext, d('2026-06-01'))).toBeNull();
    expect(iso(contractEnd(ended, ext)!)).toBe('2026-05-31');
    expect(contractEnd(contract({ effectiveTo: null }), [])).toBeNull();
  });

  it('kiểm thử M19 số 3: không có hai hợp đồng hiệu lực chồng ngày cho một người', () => {
    const old = [{ number: 'HD01', range: { from: d('2025-01-01'), to: d('2025-12-31') } }];
    expect(overlapProblem({ from: d('2026-01-01'), to: null }, old)).toBeNull();
    expect(overlapProblem({ from: d('2025-12-31'), to: d('2026-12-31') }, old)).toMatch(/HD01.*chấm dứt hoặc hết hạn hợp đồng cũ/);
    expect(overlapProblem({ from: d('2024-01-01'), to: null }, old)).not.toBeNull();
    expect(overlapProblem({ from: d('2026-01-01'), to: null }, [{ number: 'HD02', range: { from: d('2025-01-01'), to: null } }])).toMatch(/HD02/);
  });

  it('kiểm thử M19 số 4 (PL-57): tham số trống thì không đánh giá; có tham số thì cảnh báo đúng trường hợp vượt; luôn CANH_BAO', () => {
    expect(consecutiveFixedTerm({ effectiveFrom: d('2027-01-01'), coThoiHan: true }, [
      { effectiveFrom: d('2025-01-01'), coThoiHan: true },
      { effectiveFrom: d('2024-01-01'), coThoiHan: false },
      { effectiveFrom: d('2026-01-01'), coThoiHan: true },
    ])).toBe(3);
    expect(consecutiveFixedTerm({ effectiveFrom: d('2027-01-01'), coThoiHan: false }, [])).toBe(0);
    expect(iso(addMonths(d('2026-01-31'), 1))).toBe('2026-02-28');
    const input = { coThoiHan: true, effectiveFrom: d('2026-01-01'), effectiveTo: d('2029-01-01'), probation: true, probationFrom: d('2026-01-01'), probationTo: d('2026-03-01'), nhomChucDanh: 'KY_THUAT' as const, soLanCoThoiHanLienTiep: 3 };
    const seed = INITIAL_RULES.find((r) => r.code === PL57_RULE_CODE)!;
    expect(seed.legalStatus).toBe('CHUA_DOI_CHIEU');
    expect(Object.values(seed.params).every((v) => v === null)).toBe(true);
    expect(pl57Evaluation(rule(PL57_RULE_CODE, seed.params), input)).toEqual({ ma: 'PL-57', maQuyTac: PL57_RULE_CODE, coThamSo: false, thongBao: PL57_NO_PARAMS, checks: [] });
    expect(pl57Evaluation(null, input).coThamSo).toBe(false);
    // Kể cả ai đó đặt CHAN mà chưa pháp chế xác nhận, kết quả vẫn chỉ CANH_BAO.
    const filled = rule(PL57_RULE_CODE, { soLanCoThoiHanLienTiepToiDa: 2, thoiHanToiDaThang: 36, thuViecToiDaNgayTheoNhom: { KY_THUAT: 30 } }, { action: 'CHAN' });
    const result = pl57Evaluation(filled, input);
    expect(result.coThamSo).toBe(true);
    expect(result.checks.map((c) => c.outcome)).toEqual(['CANH_BAO', 'CANH_BAO', 'CANH_BAO']);
    expect(result.checks.map((c) => c.message).join(' ')).toMatch(/thứ 3 liên tiếp.*36 tháng.*60 ngày/);
    const ok = pl57Evaluation(filled, { ...input, effectiveTo: d('2028-12-31'), probationTo: d('2026-01-30'), soLanCoThoiHanLienTiep: 2 });
    expect(ok.checks.map((c) => c.outcome)).toEqual(['DAT']);
  });

  it('kiểm thử M19 số 4 (PL-61): mức theo vùng trống thì "chưa có tham số"; có mức thì cảnh báo lương quy ra tháng thấp hơn mức vùng nơi làm việc', () => {
    const seed = INITIAL_RULES.find((r) => r.code === PL61_RULE_CODE)!;
    expect(seed.legalStatus).toBe('CHUA_DOI_CHIEU');
    expect(Object.values(seed.params).every((v) => v === null)).toBe(true);
    const terms = { luong: 4_000_000n, donViLuong: 'THANG' as const, duAnNoiLamViecId: null };
    expect(pl61Evaluation(rule(PL61_RULE_CODE, seed.params), terms, d('2026-02-01'))).toMatchObject({ coThamSo: false, thongBao: PL61_NO_PARAMS, checks: [] });
    const params = { mucTheoVung: { I: '5000000', II: '3500000' }, apDungTuNgay: '2026-01-01', vungTruSo: 'I', vungTheoDuAn: { 'du-an-1': 'II' }, soNgayCongThang: 26, soGioCongThang: null };
    const r = rule(PL61_RULE_CODE, params, { action: 'CHAN' });
    const head = pl61Evaluation(r, terms, d('2026-02-01'));
    expect(head.checks.map((c) => c.outcome)).toEqual(['CANH_BAO']);
    expect(head.checks[0].message).not.toMatch(/4000000|4\.000\.000/); // câu báo không lộ số lương
    expect(pl61Evaluation(r, { ...terms, duAnNoiLamViecId: 'du-an-1' }, d('2026-02-01')).checks.map((c) => c.outcome)).toEqual(['DAT']);
    expect(pl61Evaluation(r, { ...terms, duAnNoiLamViecId: 'du-an-khac' }, d('2026-02-01'))).toMatchObject({ coThamSo: true, checks: [], thongBao: expect.stringMatching(/vùng của dự án/) });
    expect(pl61Evaluation(r, { luong: 200_000n, donViLuong: 'NGAY', duAnNoiLamViecId: null }, d('2026-02-01')).checks[0].outcome).toBe('DAT'); // 200.000 × 26 = 5.200.000
    expect(pl61Evaluation(r, { luong: 30_000n, donViLuong: 'GIO', duAnNoiLamViecId: null }, d('2026-02-01'))).toMatchObject({ checks: [], thongBao: expect.stringMatching(/số giờ công tháng/) });
    expect(pl61Evaluation(r, terms, d('2025-12-01'))).toMatchObject({ checks: [], thongBao: expect.stringMatching(/áp dụng từ 2026-01-01/) });
  });

  it('cấu hình loại hợp đồng mặc định (CHUA-DOI-CHIEU), số ngày báo trước, mẫu in trống; đường dẫn xem có lương khai báo nhật ký truy cập', () => {
    expect(DEFAULT_NHAN_SU_CONFIG.loaiHopDong.map((t) => t.ma)).toEqual(['KHONG_XAC_DINH_THOI_HAN', 'XAC_DINH_THOI_HAN', 'KHOAN_VIEC', 'DICH_VU']);
    expect(DEFAULT_NHAN_SU_CONFIG.mauInHopDong).toBeNull();
    const cfg = nhanSuConfigFrom({ loaiHopDong: [{ ma: 'THU', ten: 'Thử', coThoiHan: true, laHopDongLaoDong: false }], baoTruocHetHanNgay: -1, mauInHopDong: '  Mẫu pháp chế  ' });
    expect(cfg.loaiHopDong).toEqual([{ ma: 'THU', ten: 'Thử', coThoiHan: true, laHopDongLaoDong: false, tinhBaoHiemBatBuoc: false }]);
    expect([cfg.baoTruocHetHanNgay, cfg.baoTruocHetThuViecNgay, cfg.mauInHopDong]).toEqual([30, 7, 'Mẫu pháp chế']);
    for (const path of ['/api/hop-dong-lao-dong/:id', '/api/nhan-vien/:id/hop-dong-lao-dong', '/api/hop-dong-lao-dong/:id/hieu-luc', '/api/hop-dong-lao-dong/:id/ban-in']) {
      expect(findSensitiveRoute('GET', path), path).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU' });
    }
  });
});

describe.skipIf(!hasDatabase)('M19-2: hợp đồng lao động (PostgreSQL)', () => {
  let t: TestApp;
  let unitId = '';
  let hr: TestUser;
  let viewer: TestUser;
  let staff: TestUser;
  let siteChief: TestUser;
  let mark = '';

  async function employee(status: 'THU_VIEC' | 'CHINH_THUC' = 'CHINH_THUC', userId: string | null = null) {
    return t.prisma.employee.create({ data: { code: uniq(mark), fullName: `Nhân viên giả lập ${mark}`, orgUnitId: unitId, status, userId, joinDate: d('2024-01-01') } });
  }

  const base = (over: Record<string, unknown> = {}) => ({ so: uniq('HD'), loai: 'XAC_DINH_THOI_HAN', ngayKy: '2025-01-01', hieuLucTu: '2025-01-01', hieuLucDen: '2025-12-31', luong: '10000000', phuCap: [{ thanhPhan: 'AN_CA', soTien: '500000' }], ...over });

  beforeAll(async () => {
    t = await createTestApp();
    mark = uniq('M192');
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-2', type: 'PHONG', validFrom: d('2024-01-01') } })).id;
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    viewer = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: null }]); // NHAN_SU_HO_SO_XEM, không LUONG_XEM
    staff = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    // Gán theo một dự án riêng (không gán toàn công ty) để không thành người duyệt ở dự án của bài kiểm thử khác chạy song song (M14-1 bài 6).
    siteChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: await createProject(t.prisma, 'Dự án giả lập M19-2') }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử M19 số 3: chỉ HOP_DONG_LD_SUA lập; chồng ngày thì không cho hiệu lực; giá trị tại ngày; phụ lục đã hiệu lực không sửa, không xóa; che lương', async () => {
    const emp = await employee('CHINH_THUC', staff.id);
    for (const user of [viewer, staff, siteChief]) await api(t.app, user).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, base()).expect(403);
    await api(t.app, hr).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, base({ loai: 'KHONG_XAC_DINH_THOI_HAN' })).expect(400); // không thời hạn mà có ngày đến
    await api(t.app, hr).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, base({ loai: 'KHONG_CO' })).expect(400);
    await api(t.app, hr).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, base({ luong: '1.5' })).expect(400);
    const c1 = (await api(t.app, hr).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, base({ so: `${mark}-01` })).expect(201)).body;
    expect(c1).toMatchObject({ trangThai: 'NHAP', luong: '10000000', hieuLucHomNay: null });
    await api(t.app, hr).put(`/hop-dong-lao-dong/${c1.id}`, base({ so: `${mark}-01`, luong: '11000000' })).expect(200);
    const a1 = (await api(t.app, hr).post(`/hop-dong-lao-dong/${c1.id}/hieu-luc`).expect(201)).body;
    expect(a1.trangThai).toBe('HIEU_LUC');
    await api(t.app, hr).put(`/hop-dong-lao-dong/${c1.id}`, base({ so: `${mark}-01` })).expect(409); // đã hiệu lực: lập phụ lục
    // Hợp đồng thứ hai chồng ngày: lưu nháp được, cho hiệu lực bị chặn.
    const c2 = (await api(t.app, hr).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, base({ so: `${mark}-02`, loai: 'KHONG_XAC_DINH_THOI_HAN', hieuLucTu: '2025-10-01', hieuLucDen: null, luong: '15000000' })).expect(201)).body;
    const blocked = await api(t.app, hr).post(`/hop-dong-lao-dong/${c2.id}/hieu-luc`).expect(409);
    expect(blocked.body.message).toMatch(/chấm dứt hoặc hết hạn hợp đồng cũ/);
    // Phụ lục: tăng lương từ 01/06; nháp sửa được, đã hiệu lực thì không sửa, không xóa.
    const p1 = (await api(t.app, hr).post(`/hop-dong-lao-dong/${c1.id}/phu-luc`, { so: 'PL01', hieuLucTu: '2025-06-01', thayDoi: { luong: '12000000' } }).expect(201)).body;
    await api(t.app, hr).put(`/phu-luc-hop-dong-lao-dong/${p1.phuLucId}`, { so: 'PL01', hieuLucTu: '2025-06-01', thayDoi: { luong: '13000000' } }).expect(200);
    await api(t.app, hr).post(`/hop-dong-lao-dong/${c1.id}/phu-luc`, { so: 'PL09', hieuLucTu: '2024-06-01', thayDoi: { luong: '1' } }).expect(400); // trước hiệu lực hợp đồng
    await api(t.app, hr).post(`/hop-dong-lao-dong/${c1.id}/phu-luc`, { so: 'PL08', hieuLucTu: '2025-07-01', thayDoi: {} }).expect(400);
    // Trước khi phụ lục hiệu lực: giá trị vẫn theo hợp đồng.
    expect((await api(t.app, hr).get(`/hop-dong-lao-dong/${c1.id}/hieu-luc?ngay=2025-07-01`).expect(200)).body.hieuLuc).toMatchObject({ luong: '11000000', phuLucDaAp: [] });
    await api(t.app, hr).post(`/phu-luc-hop-dong-lao-dong/${p1.phuLucId}/hieu-luc`).expect(201);
    await api(t.app, hr).put(`/phu-luc-hop-dong-lao-dong/${p1.phuLucId}`, { so: 'PL01', hieuLucTu: '2025-06-01', thayDoi: { luong: '1' } }).expect(409);
    await api(t.app, hr).delete(`/phu-luc-hop-dong-lao-dong/${p1.phuLucId}`).expect(409);
    const at = async (ngay: string) => (await api(t.app, hr).get(`/hop-dong-lao-dong/${c1.id}/hieu-luc?ngay=${ngay}`).expect(200)).body.hieuLuc;
    expect(await at('2025-05-31')).toMatchObject({ luong: '11000000', phuLucDaAp: [] });
    expect(await at('2025-06-01')).toMatchObject({ luong: '13000000', phuCap: [{ thanhPhan: 'AN_CA', soTien: '500000' }], phuLucDaAp: ['PL01'] });
    expect(await at('2026-01-01')).toBeNull();
    // Che lương: người xem hồ sơ không có LUONG_XEM thấy hợp đồng, lương null; chính nhân viên thấy lương của mình; chỉ huy trưởng không thấy.
    const masked = (await api(t.app, viewer).get(`/hop-dong-lao-dong/${c1.id}`).expect(200)).body;
    expect([masked.duocXemLuong, masked.luong, masked.phuCap, masked.phuLuc[0].thayDoi.luong]).toEqual([false, null, null, null]);
    expect((await api(t.app, staff).get(`/hop-dong-lao-dong/${c1.id}`).expect(200)).body.luong).toBe('11000000');
    await api(t.app, siteChief).get(`/hop-dong-lao-dong/${c1.id}`).expect(404);
    expect((await api(t.app, viewer).get('/hop-dong-lao-dong').expect(200)).body.find((r: { id: string }) => r.id === c1.id)).not.toHaveProperty('luong');
    await api(t.app, staff).get('/hop-dong-lao-dong').expect(403);
    // Xem chi tiết có lương ghi nhật ký truy cập HO_SO_NHAN_SU.
    expect(await t.prisma.accessLog.count({ where: { category: 'HO_SO_NHAN_SU', path: { contains: c1.id }, userId: viewer.id } })).toBeGreaterThan(0);
    // Chấm dứt hợp đồng cũ trước ngày hiệu lực hợp đồng mới thì cho hiệu lực được; chấm dứt bắt buộc lý do.
    await api(t.app, hr).post(`/hop-dong-lao-dong/${c1.id}/cham-dut`, { ngay: '2025-09-30' }).expect(400);
    await api(t.app, hr).post(`/hop-dong-lao-dong/${c1.id}/cham-dut`, { ngay: '2025-09-30', lyDo: 'Chuyển sang hợp đồng không thời hạn' }).expect(201);
    expect((await api(t.app, hr).post(`/hop-dong-lao-dong/${c2.id}/hieu-luc`).expect(201)).body.trangThai).toBe('HIEU_LUC');
    const list = (await api(t.app, staff).get(`/nhan-vien/${emp.id}/hop-dong-lao-dong`).expect(200)).body;
    expect(list.map((r: { so: string; trangThai: string; denNgayThucTe: string | null }) => [r.so, r.trangThai, r.denNgayThucTe])).toEqual([[`${mark}-02`, 'HIEU_LUC', null], [`${mark}-01`, 'CHAM_DUT', '2025-09-30']]);
    // Bản in: chỗ cắm mẫu (trống), ghi chú CHUA-DOI-CHIEU, trang tóm tắt.
    const print = (await api(t.app, hr).get(`/hop-dong-lao-dong/${c2.id}/ban-in`).expect(200)).body;
    expect(print).toMatchObject({ mauIn: null, doiChieu: 'CHUA-DOI-CHIEU', tomTat: { so: `${mark}-02`, luong: '15000000' } });
    expect(print.ghiChu).toMatch(/pháp chế 368/);
  }, 60_000);

  it('kiểm thử M19 số 4: PL-57, PL-61 nạp sẵn CANH_BAO, tham số trống thì "chưa có tham số"; nhập tham số thì cảnh báo, vẫn lưu và cho hiệu lực được', async () => {
    for (const code of [PL57_RULE_CODE, PL61_RULE_CODE]) {
      const seeded = await t.prisma.legalRule.findFirst({ where: { code, supersededAt: null } });
      expect(seeded).toMatchObject({ action: 'CANH_BAO', legalStatus: 'CHUA_DOI_CHIEU' });
    }
    const title = await t.prisma.jobTitle.create({ data: { code: uniq('KS').toUpperCase().replace(/[^A-Z0-9_]/g, '_'), name: 'Kỹ sư giả lập', group: 'KY_THUAT' } });
    const emp = await employee('THU_VIEC');
    const body = base({ so: `${mark}-PL`, hieuLucTu: '2026-01-01', hieuLucDen: '2026-12-31', thuViec: true, thuViecTu: '2026-01-01', thuViecDen: '2026-03-01', chucDanhId: title.id, luong: '3000000' });
    const empty = (await api(t.app, hr).post(`/nhan-vien/${emp.id}/hop-dong-lao-dong`, body).expect(201)).body;
    expect(empty.phapLy).toEqual([
      expect.objectContaining({ ma: 'PL-57', coThamSo: false, thongBao: PL57_NO_PARAMS, checks: [] }),
      expect.objectContaining({ ma: 'PL-61', coThamSo: false, thongBao: PL61_NO_PARAMS, checks: [] }),
    ]);
    const saved: Record<string, unknown> = {};
    try {
      for (const [code, params] of [
        [PL57_RULE_CODE, { soLanCoThoiHanLienTiepToiDa: null, thoiHanToiDaThang: null, thuViecToiDaNgayTheoNhom: { KY_THUAT: 30 } }],
        [PL61_RULE_CODE, { mucTheoVung: { I: '5000000' }, apDungTuNgay: null, vungTruSo: 'I', vungTheoDuAn: null, soNgayCongThang: null, soGioCongThang: null }],
      ] as const) {
        const current = await t.prisma.legalRule.findFirstOrThrow({ where: { code, supersededAt: null } });
        saved[code] = current.params;
        await t.prisma.legalRule.update({ where: { id: current.id }, data: { params } });
      }
      const warned = (await api(t.app, hr).get(`/hop-dong-lao-dong/${empty.id}`).expect(200)).body;
      expect(warned.phapLy.map((r: { ma: string; coThamSo: boolean; checks: { outcome: string }[] }) => [r.ma, r.coThamSo, r.checks.map((c) => c.outcome)])).toEqual([['PL-57', true, ['CANH_BAO']], ['PL-61', true, ['CANH_BAO']]]);
      expect(warned.phapLy[0].checks[0].message).toMatch(/Thử việc 60 ngày.*30 ngày/);
      // Cảnh báo không chặn: sửa nháp, cho hiệu lực vẫn được.
      expect((await api(t.app, hr).post(`/hop-dong-lao-dong/${empty.id}/hieu-luc`).expect(201)).body.trangThai).toBe('HIEU_LUC');
      // Phụ lục tăng lương đạt mức vùng thì PL-61 của phụ lục không còn cảnh báo (hợp đồng gốc vẫn được báo).
      const p = (await api(t.app, hr).post(`/hop-dong-lao-dong/${empty.id}/phu-luc`, { so: 'PL01', hieuLucTu: '2026-04-01', thayDoi: { luong: '6000000' } }).expect(201)).body;
      expect(p.phapLy[1].checks.map((c: { outcome: string }) => c.outcome)).toEqual(['CANH_BAO']);
    } finally {
      for (const [code, params] of Object.entries(saved)) {
        const current = await t.prisma.legalRule.findFirstOrThrow({ where: { code, supersededAt: null } });
        await t.prisma.legalRule.update({ where: { id: current.id }, data: { params: params as object } });
      }
    }
  }, 60_000);

  it('kiểm thử M19 số 5: nhắc NHAN_SU — hợp đồng sắp hết, đã hết mà vẫn chính thức, thử việc sắp hết, đang làm không có hợp đồng; nghỉ việc còn tài khoản không tự khóa', async () => {
    const soon = await employee('THU_VIEC');
    const c = await t.prisma.laborContract.create({
      data: { employeeId: soon.id, number: `${mark}-S`, contractType: 'XAC_DINH_THOI_HAN', effectiveFrom: d(plusDays(-100)), effectiveTo: d(plusDays(20)), probation: true, probationFrom: d(plusDays(-100)), probationTo: d(plusDays(3)), salaryAmount: 10_000_000n, status: 'HIEU_LUC' },
    });
    const far = await employee('CHINH_THUC');
    const cFar = await t.prisma.laborContract.create({ data: { employeeId: far.id, number: `${mark}-F`, contractType: 'XAC_DINH_THOI_HAN', effectiveFrom: d(plusDays(-10)), effectiveTo: d(plusDays(200)), salaryAmount: 10_000_000n, status: 'HIEU_LUC' } });
    const expired = await employee('CHINH_THUC');
    const cOld = await t.prisma.laborContract.create({ data: { employeeId: expired.id, number: `${mark}-E`, contractType: 'XAC_DINH_THOI_HAN', effectiveFrom: d(plusDays(-400)), effectiveTo: d(plusDays(-5)), salaryAmount: 10_000_000n, status: 'HIEU_LUC' } });
    const none = await employee('CHINH_THUC');
    const quitterUser = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
    const quitter = await t.prisma.employee.create({ data: { code: uniq(mark), fullName: 'Người nghỉ giả lập', orgUnitId: unitId, status: 'DA_NGHI', leaveDate: d(plusDays(-2)), userId: quitterUser.id } });

    const board = (await api(t.app, hr).get('/nhac-han?loai=NHAN_SU').expect(200)).body;
    const items = board.muc as { loai: string; id: string; moTa: string; muc: { kind: string } }[];
    const find = (id: string, pattern: RegExp) => items.find((i) => i.id === id && pattern.test(i.moTa));
    expect(find(c.id, /hết hạn ngày/)).toMatchObject({ loai: 'NHAN_SU', muc: { kind: 'MOC' } });
    expect(find(c.id, /Thử việc .* kết thúc/)).toMatchObject({ loai: 'NHAN_SU', muc: { kind: 'MOC' } });
    expect(find(cOld.id, /đã hết hạn .* vẫn chính thức/)).toMatchObject({ muc: { kind: 'QUA_HAN' } });
    expect(items.some((i) => i.id === cFar.id)).toBe(false);
    expect(items.some((i) => i.id === far.id)).toBe(false);
    expect(find(none.id, /không có hợp đồng lao động hiệu lực/)).toBeDefined();
    expect(find(expired.id, /không có hợp đồng lao động hiệu lực/)).toBeDefined();
    // Người không có HOP_DONG_LD_SUA không nhận các nhắc hợp đồng.
    const other = (await api(t.app, viewer).get('/nhac-han?loai=NHAN_SU').expect(200)).body;
    expect((other.muc as { id: string }[]).some((i) => i.id === none.id)).toBe(false);
    // Nhân viên đã nghỉ còn tài khoản: có nhắc ở M19-1, tài khoản KHÔNG tự bị khóa.
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: quitterUser.id } })).active).toBe(true);
    expect(items.some((i) => i.id === quitter.id)).toBe(false);
  }, 60_000);
});

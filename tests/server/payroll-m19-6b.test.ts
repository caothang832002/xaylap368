// M19-6b (docs/52 mục 4.6, 4.8; kiểm thử M19 số 12 — phần chứng từ xuất): chốt kỳ lương sinh chứng từ xuất kế toán BANG_LUONG (M15) theo
// khóa nghiệp vụ = kỳ + lần thay đổi; hủy chốt thì bản đã xuất CAN_HUY (chưa xuất thì DA_HUY), chốt lại sinh bản mới; ánh xạ thành phần
// lương, đơn vị sang mã bên kế toán; chứng từ không thuộc dự án chỉ người phạm vi toàn công ty thấy; báo cáo chênh lệch lương thực trả với
// chi phí nhân công nội bộ M13 (chỉ xem). Dữ liệu đều là giả lập (tháng 6/2034 để không đụng bài khác). Thành phần lương tạo ở trạng thái
// ngừng dùng (active = false) để không làm đổi kỳ lương của bài kiểm thử khác chạy song song.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SENSITIVE_ROUTES } from '../../app/server/src/access/sensitive-routes.js';
import { MAPPING_KINDS, resolveMappings, SOURCE_NAMES, SOURCE_TYPES, voucherExportRow } from '../../app/server/src/accounting/accounting-calc.js';
import { gapRows } from '../../app/server/src/payroll/payroll-labor-gap.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const JUNE = d('2034-06-01');

describe('M19-6b: chứng từ BANG_LUONG và báo cáo chênh lệch (hàm thuần)', () => {
  it('loại nguồn BANG_LUONG, ánh xạ DON_VI và THANH_PHAN_LUONG có trong danh mục; thiếu mã thì câu lỗi tiếng Việt; dòng xuất lấy tổng chi phí lương', () => {
    expect(SOURCE_TYPES).toContain('BANG_LUONG');
    expect(SOURCE_NAMES.BANG_LUONG).toBe('Bảng lương');
    expect(MAPPING_KINDS).toEqual(expect.arrayContaining(['DON_VI', 'THANH_PHAN_LUONG']));
    const content = { loai: 'BANG_LUONG' as const, ngay: '2034-06-30', canAnhXa: [{ loai: 'THANH_PHAN_LUONG' as const, maNoiBo: 'LCB', ten: 'LCB – Lương cơ bản' }, { loai: 'DON_VI' as const, maNoiBo: 'dv1', ten: 'P01 – Phòng giả lập' }] };
    const { errors } = resolveMappings(content, [], {});
    expect(errors).toEqual([
      'Thành phần lương "LCB – Lương cơ bản" chưa có mã khoản lương bên kế toán.',
      'Đơn vị "P01 – Phòng giả lập" chưa có mã bộ phận bên kế toán.',
      'Loại chứng từ "Bảng lương" chưa có mã loại chứng từ bên kế toán.',
    ]);
    const ok = resolveMappings(content, [
      { kind: 'THANH_PHAN_LUONG', internalId: 'LCB', externalCode: '3341', externalName: null, effectiveFrom: d('2000-01-01') },
      { kind: 'DON_VI', internalId: 'dv1', externalCode: 'BP01', externalName: null, effectiveFrom: d('2000-01-01') },
      { kind: 'LOAI_CHUNG_TU', internalId: 'BANG_LUONG', externalCode: 'BL', externalName: null, effectiveFrom: d('2000-01-01') },
    ], {});
    expect(ok.errors).toEqual([]);
    const row = voucherExportRow({ businessKey: 'BANG_LUONG:x:1', sourceType: 'BANG_LUONG', revision: 1, voucherDate: d('2034-06-30'), voucherNo: 'BL-2034-06', content: { ...content, dienGiai: 'Bảng lương', tong: '12000000' }, mapped: ok.mapped, accountingRef: null }, null);
    expect(row).toMatchObject({ loai: 'BANG_LUONG', soTien: 12_000_000n, maLoaiChungTu: 'BL', maCongTrinh: null, duAn: null });
    expect(row.maKhac).toContain('Thành phần lương: 3341');
    expect(row.maKhac).toContain('Đơn vị (bộ phận): BP01');
  });

  it('chênh lệch gộp theo tháng, dự án (phần về đơn vị cuối tháng); chênh = lương thực trả − chi phí nội bộ, chỉ cộng trừ số nguyên', () => {
    const rows = gapRows([
      { thang: '2034-06', duAnId: 'p1', nhanVienId: 'a', luong: 9_000_000n, noiBo: 8_000_000n },
      { thang: '2034-06', duAnId: 'p1', nhanVienId: 'b', luong: 1n, noiBo: 2n },
      { thang: '2034-06', duAnId: null, nhanVienId: 'b', luong: 500n, noiBo: 0n },
      { thang: '2034-05', duAnId: 'p2', nhanVienId: 'a', luong: 0n, noiBo: 700n },
    ]);
    expect(rows).toEqual([
      { thang: '2034-05', duAnId: 'p2', soNguoi: 1, luongThucTra: 0n, chiPhiNoiBo: 700n, chenhLech: -700n },
      { thang: '2034-06', duAnId: 'p1', soNguoi: 2, luongThucTra: 9_000_001n, chiPhiNoiBo: 8_000_002n, chenhLech: 999_999n },
      { thang: '2034-06', duAnId: null, soNguoi: 1, luongThucTra: 500n, chiPhiNoiBo: 0n, chenhLech: 500n },
    ]);
    expect(SENSITIVE_ROUTES.find((r) => r.path === 'luong/chenh-lech-nhan-cong')?.category).toBe('HO_SO_NHAN_SU');
  });
});

describe.skipIf(!hasDatabase)('M19-6b: chốt kỳ lương sinh chứng từ xuất kế toán BANG_LUONG; báo cáo chênh lệch (PostgreSQL)', () => {
  let t: TestApp;
  let unitId = '';
  let unitCode = '';
  let p1 = '';
  let maker: TestUser; // kế toán toàn công ty: lập, xem lương; ánh xạ, hộp thư đi
  let ktt: TestUser;
  let projectAccountant: TestUser; // kế toán chỉ có vai trò ở dự án P1
  let planner: TestUser; // không có quyền lương
  const emp: Record<string, string> = {};
  const comp: Record<string, { id: string; code: string }> = {};
  let periodId = '';

  const outbox = () => t.prisma.accountingOutbox.findMany({ where: { sourceType: 'BANG_LUONG', sourceId: periodId }, orderBy: { revision: 'asc' } });

  async function employee(name: string) {
    return (await t.prisma.employee.create({ data: { code: uniq('NV6B'), fullName: `Nhân viên giả lập ${name}`, orgUnitId: unitId, status: 'CHINH_THUC', joinDate: d('2030-01-01') } })).id;
  }

  async function component(code: string, name: string, kind: 'THU_NHAP' | 'KHAU_TRU' | 'DONG_GOP_CONG_TY', seq: number) {
    const c = await t.prisma.payComponent.create({ data: { code, name, kind, method: 'NHAP_TAY', seq, active: false } });
    return { id: c.id, code: c.code };
  }

  async function line(employeeId: string, gross: bigint, employer: bigint, deduction: bigint, items: [string, bigint][]) {
    const l = await t.prisma.payrollLine.create({ data: { periodId, employeeId, contracts: [], work: { tamUng: [] }, payBp: 260_000, standardBp: 260_000, grossIncome: gross, employerContribution: employer, totalDeduction: deduction, netPay: gross - deduction } });
    for (const [key, amount] of items) await t.prisma.payrollLineItem.create({ data: { lineId: l.id, componentId: comp[key]!.id, amount, source: 'NHAP_TAY' } });
  }

  beforeAll(async () => {
    t = await createTestApp();
    unitCode = uniq('DV6B');
    unitId = (await t.prisma.orgUnit.create({ data: { code: unitCode, name: 'Phòng giả lập M19-6b', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    p1 = await createProject(t.prisma, 'Dự án giả lập M19-6b');
    maker = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    ktt = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    projectAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: p1 }]);
    planner = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    comp.LCB = await component(uniq('LCB6B'), 'Lương cơ bản giả lập', 'THU_NHAP', 10);
    comp.BH = await component(uniq('BH6B'), 'Bảo hiểm người lao động giả lập', 'KHAU_TRU', 20);
    comp.CTY = await component(uniq('CTY6B'), 'Bảo hiểm công ty đóng giả lập', 'DONG_GOP_CONG_TY', 30);
    emp.A = await employee('A');
    emp.C = await employee('C');
    emp.D = await employee('D');
    await t.prisma.resourceAssignment.create({ data: { projectId: p1, kind: 'NHAN_VIEN', employeeId: emp.A, timeShareBp: 10_000, fromDate: d('2034-01-01'), status: 'XAC_NHAN' } });
    await t.prisma.resourceAssignment.create({ data: { projectId: p1, kind: 'NHAN_VIEN', employeeId: emp.D, timeShareBp: 10_000, fromDate: d('2034-06-01'), toDate: d('2034-06-30'), status: 'XAC_NHAN' } });
    // D có công từ thẻ chấm công M13 đã duyệt trong tháng; sổ chi phí đã ghi 6.500.000 theo đơn giá nội bộ (và một cặp ghi – đảo của thẻ bị đính chính).
    const worker = await t.prisma.worker.create({ data: { code: uniq('CN6B'), fullName: 'Công nhân biên chế giả lập M19-6b', trade: 'NE', kind: 'BIEN_CHE', employeeId: emp.D } });
    const nc = (await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'NC' } })).id;
    const sheet = async (date: string, status: 'DA_DUYET', superseded: boolean) => {
      const s = await t.prisma.timesheet.create({ data: { projectId: p1, date: d(date), shift: 'CA_NGAY', crewId: randomUUID(), authorId: ktt.id, status, syncKey: uniq('TS6B'), approvedAt: new Date(), minutesPerWorkday: 480, supersededAt: superseded ? new Date() : null } });
      await t.prisma.timesheetWorker.create({ data: { projectId: p1, timesheetId: s.id, workerId: worker.id, attendance: 'CO_MAT' } });
      const l = await t.prisma.timesheetLaborLine.create({ data: { projectId: p1, timesheetId: s.id, workerId: worker.id, regularMinutes: 480 } });
      return `${s.id}/${l.id}`;
    };
    const ok = await sheet('2034-06-10', 'DA_DUYET', false);
    const old = await sheet('2034-06-11', 'DA_DUYET', true);
    const cost = (sourceId: string, amount: bigint) => t.prisma.costEntry.create({ data: { projectId: p1, entryDate: d('2034-06-10'), costCodeId: nc, amount, source: 'CHAM_CONG', sourceId, description: 'Nhân công giả lập' } });
    await cost(ok, 6_500_000n);
    await cost(old, 400_000n);
    await cost(old, -400_000n);
    periodId = (await t.prisma.payrollPeriod.create({ data: { month: JUNE, scopeKey: `DV:${unitId}`, orgUnitId: unitId, status: 'DA_DUYET', standardBp: 260_000, createdById: maker.id, approvedAt: new Date() } })).id;
    // A: 10.000.000 thu nhập, trừ 1.050.000, công ty đóng 2.150.000 → về P1. C: không điều động → về đơn vị. D: 8.000.000 về P1, có thẻ M13.
    await line(emp.A, 10_000_000n, 2_150_000n, 1_050_000n, [['LCB', 10_000_000n], ['BH', 1_050_000n], ['CTY', 2_150_000n]]);
    await line(emp.C, 7_000_000n, 1_505_000n, 735_000n, [['LCB', 7_000_000n], ['BH', 735_000n], ['CTY', 1_505_000n]]);
    await line(emp.D, 8_000_000n, 0n, 0n, [['LCB', 8_000_000n]]);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('kiểm thử M19 số 12: chốt sinh đúng một chứng từ BANG_LUONG (không thuộc dự án), khóa = kỳ + lần thay đổi; số gộp theo thành phần và nơi chịu chi phí, không có tên từng người; thiếu ánh xạ thì LOI nhưng vẫn chốt', async () => {
    const closed = await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`);
    expect(closed.status, JSON.stringify(closed.body)).toBe(201);
    const rows = await outbox();
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r).toMatchObject({ projectId: null, revision: 1, businessKey: `BANG_LUONG:${periodId}:1`, status: 'LOI', voucherNo: `BL-2034-06-${unitCode}` });
    expect(r.voucherDate.toISOString().slice(0, 10)).toBe('2034-06-30');
    const c = r.content as Record<string, unknown>;
    expect(c).toMatchObject({ loai: 'BANG_LUONG', soNguoi: 3, tongThuNhap: '25000000', tongKhauTru: '1785000', tongThucLinh: '23215000', tongCongTyDong: '3655000', tong: '28655000' });
    expect(c.thanhPhan).toEqual([
      { thanhPhanId: comp.LCB!.id, ma: comp.LCB!.code, ten: 'Lương cơ bản giả lập', loai: 'THU_NHAP', soTien: '25000000' },
      { thanhPhanId: comp.BH!.id, ma: comp.BH!.code, ten: 'Bảo hiểm người lao động giả lập', loai: 'KHAU_TRU', soTien: '1785000' },
      { thanhPhanId: comp.CTY!.id, ma: comp.CTY!.code, ten: 'Bảo hiểm công ty đóng giả lập', loai: 'DONG_GOP_CONG_TY', soTien: '3655000' },
    ]);
    expect(c.phanBo).toEqual([
      { duAn: { id: p1, ma: expect.any(String), ten: 'Dự án giả lập M19-6b' }, donVi: null, soTien: '20150000', trongDoCoTheChamCong: '8000000' },
      { duAn: null, donVi: { id: unitId, ma: unitCode, ten: 'Phòng giả lập M19-6b' }, soTien: '8505000', trongDoCoTheChamCong: '0' },
    ]);
    expect(JSON.stringify(c)).not.toMatch(/Nhân viên giả lập/);
    expect(r.errors).toEqual(expect.arrayContaining([
      `Thành phần lương "${comp.LCB!.code} – Lương cơ bản giả lập" chưa có mã khoản lương bên kế toán.`,
      `Đơn vị "${unitCode} – Phòng giả lập M19-6b" chưa có mã bộ phận bên kế toán.`,
    ]));
    // Chứng từ không thuộc dự án: kế toán chỉ có vai trò ở dự án không thấy; kế toán toàn công ty thấy.
    expect((await api(t.app, projectAccountant).get(`/ke-toan/hop-thu-di/${r.id}`)).status).toBe(404);
    const seen = await api(t.app, maker).get(`/ke-toan/hop-thu-di/${r.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ duAnId: null, loai: 'BANG_LUONG', tenLoai: 'Bảng lương' });
  });

  it('ánh xạ thành phần lương, đơn vị (kiểm mã nội bộ có thật); kiểm lại → chờ xuất; xuất tệp được chứng từ không thuộc dự án', async () => {
    expect((await api(t.app, maker).get(`/ke-toan/anh-xa/ung-vien?loai=THANH_PHAN_LUONG&q=${comp.LCB!.code}`)).body).toEqual([{ maNoiBo: comp.LCB!.code, ten: `${comp.LCB!.code} – Lương cơ bản giả lập`, maKeToan: null }]);
    expect((await api(t.app, maker).post('/ke-toan/anh-xa', { loai: 'THANH_PHAN_LUONG', maNoiBo: 'KHONG-CO-6B', maKeToan: '334', hieuLucTu: '2000-01-01' })).status).toBe(400);
    expect((await api(t.app, maker).post('/ke-toan/anh-xa', { loai: 'DON_VI', maNoiBo: 'khong-phai-uuid', maKeToan: 'BP', hieuLucTu: '2000-01-01' })).status).toBe(400);
    const add = async (loai: string, maNoiBo: string, maKeToan: string) => {
      const res = await api(t.app, maker).post('/ke-toan/anh-xa', { loai, maNoiBo, maKeToan, hieuLucTu: '2000-01-01' });
      expect([201, 409], JSON.stringify(res.body)).toContain(res.status);
    };
    await add('THANH_PHAN_LUONG', comp.LCB!.code, '3341');
    await add('THANH_PHAN_LUONG', comp.BH!.code, '3383');
    await add('THANH_PHAN_LUONG', comp.CTY!.code, '3384');
    await add('DON_VI', unitId, 'BP6B');
    await add('CONG_TRINH', p1, 'CT6B');
    await add('LOAI_CHUNG_TU', 'BANG_LUONG', 'BL');
    const [r] = await outbox();
    const recheck = await api(t.app, maker).post('/ke-toan/hop-thu-di/kiem-lai', { ids: [r!.id] });
    expect(recheck.status, JSON.stringify(recheck.body)).toBe(201);
    expect((await outbox())[0]).toMatchObject({ status: 'CHO_XUAT', errors: [] });
    const exported = await api(t.app, ktt).post('/ke-toan/xuat', { ids: [r!.id] });
    expect(exported.status, JSON.stringify(exported.body)).toBe(201);
    expect((await outbox())[0]!.status).toBe('DA_XUAT');
  });

  it('kiểm thử M19 số 12: hủy chốt chuyển bản đã xuất sang CAN_HUY; chốt lại sinh bản mới (lần thay đổi 2); hủy chốt khi bản mới chưa xuất thì DA_HUY', async () => {
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Sai thành phần (giả lập)' })).body.trangThai).toBe('NHAP');
    let rows = await outbox();
    expect(rows.map((x) => [x.revision, x.status])).toEqual([[1, 'CAN_HUY']]);
    await t.prisma.payrollPeriod.update({ where: { id: periodId }, data: { status: 'DA_DUYET' } });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`)).body.trangThai).toBe('DA_CHOT');
    rows = await outbox();
    expect(rows.map((x) => [x.revision, x.status, x.businessKey])).toEqual([[1, 'CAN_HUY', `BANG_LUONG:${periodId}:1`], [2, 'CHO_XUAT', `BANG_LUONG:${periodId}:2`]]);
    expect((rows[1]!.content as { dienGiai: string }).dienGiai).toMatch(/chốt lần 2$/);
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Thử lần nữa (giả lập)' })).body.trangThai).toBe('NHAP');
    expect((await outbox()).map((x) => [x.revision, x.status])).toEqual([[1, 'CAN_HUY'], [2, 'DA_HUY']]);
    await t.prisma.payrollPeriod.update({ where: { id: periodId }, data: { status: 'DA_DUYET' } });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`)).body.trangThai).toBe('DA_CHOT');
    // Ghi nhận đã chi: chứng từ giữ nguyên (không sinh thêm).
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/da-chi`, { ngay: '2034-07-05', chungTu: 'UNC-6B' })).body.trangThai).toBe('DA_CHI');
    expect((await outbox()).map((x) => [x.revision, x.status])).toEqual([[1, 'CAN_HUY'], [2, 'DA_HUY'], [3, 'CHO_XUAT']]);
  });

  it('báo cáo chênh lệch lương thực trả với chi phí nhân công nội bộ M13 theo dự án, tháng: chỉ người có công thẻ M13; theo người chỉ khi có LUONG_XEM; không có quyền lương thì chặn', async () => {
    expect((await api(t.app, planner).get('/luong/chenh-lech-nhan-cong?tuThang=2034-06')).status).toBe(403);
    expect((await api(t.app, maker).get('/luong/chenh-lech-nhan-cong?tuThang=2034-06&denThang=2034-05')).status).toBe(400);
    const res = await api(t.app, maker).get(`/luong/chenh-lech-nhan-cong?tuThang=2034-06&duAnId=${p1}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.dong).toEqual([{ thang: '2034-06', duAnId: p1, ten: expect.stringContaining('Dự án giả lập M19-6b'), soNguoi: 1, luongThucTra: '8000000', chiPhiNoiBo: '6500000', chenhLech: '1500000' }]);
    expect(res.body.tong).toEqual({ luongThucTra: '8000000', chiPhiNoiBo: '6500000', chenhLech: '1500000' });
    expect(res.body.theoNguoi).toEqual([expect.objectContaining({ nhanVienId: emp.D, hoTen: 'Nhân viên giả lập D', luongThucTra: '8000000', chiPhiNoiBo: '6500000', chenhLech: '1500000' })]);
    // Kỳ lương chưa chốt thì không có số (tháng khác).
    expect((await api(t.app, maker).get(`/luong/chenh-lech-nhan-cong?tuThang=2034-07&duAnId=${p1}`)).body.dong).toEqual([]);
  });
});

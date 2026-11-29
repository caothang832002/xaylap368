// M17-1 (docs/51 mục M17.3, M17.4, M17.5, M17.7; BID-04; PL-42 — đề xuất, CHUA-DOI-CHIEU): kho hồ sơ năng lực — công trình đã làm có tệp
// minh chứng và cờ được dùng, chứng chỉ doanh nghiệp và nhắc DAU_THAU, tài chính năm (chỉ vai trò toàn công ty), đọc nhân sự chủ chốt và máy
// M13, lọc theo tiêu chí (bài bắt buộc M17 số 1), xuất Excel, tải tệp gộp. Dữ liệu trong tệp này đều là giả lập.
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { SCOPE_EXEMPT_MODELS } from '../../app/server/src/access/project-scope.js';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import {
  capabilityConfigOf,
  DEFAULT_CAPABILITY_CONFIG,
  earliestCompletionYear,
  filterReferenceProjects,
  groupPersonnel,
  inspectionExpiry,
  safeZipName,
  splitByExpiry,
  validOn,
  type ReferenceRow,
} from '../../app/server/src/bidding/capability-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TY = 1_000_000_000n;
const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: unknown) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('M17-1: hàm thuần của kho hồ sơ năng lực', () => {
  const row = (id: string, extra: Partial<ReferenceRow> = {}): ReferenceRow => ({
    id,
    workType: 'CAU',
    workGrade: 'I',
    status: 'HOAN_THANH',
    completionYear: 2024,
    contractValue: 200n * TY,
    shareValue: 120n * TY,
    usableForBid: true,
    ...extra,
  });

  it('M17 số 1 (BID-04): lọc theo loại, cấp, hoàn thành trong N năm, giá trị phần 368 hoặc giá trị hợp đồng; không được dùng hoặc thiếu tệp bắt buộc thì không vào danh sách', () => {
    const rows = [
      row('dat'),
      row('duong', { workType: 'DUONG', shareValue: 90n * TY }), // đúng bằng 90 tỷ: đạt
      row('thap', { shareValue: 90n * TY - 1n }), // dưới 90 tỷ phần 368
      row('cu', { completionYear: 2020 }), // ngoài 5 năm (từ 2021)
      row('bien', { completionYear: 2021 }), // đúng năm đầu: đạt
      row('dang', { status: 'DANG_THI_CONG' }),
      row('nut', { workType: 'NUT_GIAO' }),
      row('khong-dung', { usableForBid: false }),
      row('thieu-tep'),
      row('khong-nam', { completionYear: null }),
    ];
    const files = (id: string) => new Set(id === 'thieu-tep' ? ['HOP_DONG'] : ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']);
    const criteria = { loaiCongTrinh: ['CAU', 'DUONG'], soNam: 5, giaTriToiThieu: 90n * TY, theoGiaTri: 'PHAN_368' as const, ngayLoc: d('2026-11-30') };
    const r = filterReferenceProjects(rows, criteria, files, DEFAULT_CAPABILITY_CONFIG.nhomTepBatBuoc);
    expect(r.dat.map((x) => x.id)).toEqual(['dat', 'duong', 'bien']);
    expect(r.khongDat.map((x) => [x.row.id, x.lyDo.length])).toEqual([['khong-dung', 1], ['thieu-tep', 1]]);
    expect(r.khongDat[1].lyDo[0]).toContain('Biên bản nghiệm thu hoàn thành');
    // Theo giá trị hợp đồng: "thap" có giá trị hợp đồng 200 tỷ nên đạt.
    expect(filterReferenceProjects(rows, { ...criteria, theoGiaTri: 'HOP_DONG' }, files, DEFAULT_CAPABILITY_CONFIG.nhomTepBatBuoc).dat.map((x) => x.id)).toContain('thap');
    // Cấp công trình: chỉ cấp đặc biệt thì không ai đạt; nhóm tệp bắt buộc rỗng thì "thieu-tep" đạt.
    expect(filterReferenceProjects(rows, { ...criteria, capCongTrinh: ['DAC_BIET'] }, files, []).dat).toEqual([]);
    expect(filterReferenceProjects(rows, criteria, files, []).dat.map((x) => x.id)).toContain('thieu-tep');
    expect(earliestCompletionYear(d('2026-11-30'), 5)).toBe(2021);
  });

  it('M17 số 1: chứng chỉ hết hạn TRƯỚC ngày đóng thầu bị loại sang "cần thay"; hết hạn đúng ngày đóng thầu, không thời hạn vẫn dùng được', () => {
    const items = [{ id: 'a', exp: d('2026-12-14') }, { id: 'b', exp: d('2026-12-15') }, { id: 'c', exp: null }, { id: 'e', exp: d('2027-06-01') }];
    const r = splitByExpiry(items, (i) => i.exp, d('2026-12-15'));
    expect(r.conHan.map((i) => i.id)).toEqual(['b', 'c', 'e']);
    expect(r.canThay.map((i) => i.id)).toEqual(['a']);
    expect(validOn(null, d('2030-01-01'))).toBe(true);
  });

  it('M17.3: nhân sự chủ chốt gộp theo tên (bỏ khoảng trắng thừa, không phân biệt hoa thường), lấy chứng chỉ có hạn xa nhất; máy cần kiểm định lấy hạn của lần đạt xa nhất', () => {
    const p = (id: string, projectId: string, personName: string, certExpiry: string | null, role = 'CHI_HUY_TRUONG') => ({ id, projectId, personName, role, certField: certExpiry ? 'Giám sát cầu' : null, certGrade: certExpiry ? 'II' : null, certExpiry: certExpiry ? d(certExpiry) : null });
    const g = groupPersonnel([p('1', 'A', 'Nguyễn Văn Giả', '2026-01-01'), p('2', 'B', '  nguyễn  văn giả ', '2028-01-01', 'PHU_TRACH_KY_THUAT'), p('3', 'A', 'Trần Thị Lập', null)]);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ ten: 'Nguyễn Văn Giả', soDuAn: 2, vaiTro: ['CHI_HUY_TRUONG', 'PHU_TRACH_KY_THUAT'], hetHan: d('2028-01-01'), coChungChi: true });
    expect(g[1]).toMatchObject({ ten: 'Trần Thị Lập', coChungChi: false, hetHan: null });
    expect(inspectionExpiry(false, [])).toEqual({ canKiemDinh: false, hetHan: null, chuaKiemDinh: false });
    expect(inspectionExpiry(true, [])).toEqual({ canKiemDinh: true, hetHan: null, chuaKiemDinh: true });
    expect(inspectionExpiry(true, [{ expiryDate: d('2026-05-01'), result: 'DAT' }, { expiryDate: d('2027-05-01'), result: 'KHONG_DAT' }, { expiryDate: d('2026-12-01'), result: 'DAT' }]).hetHan).toEqual(d('2026-12-01'));
  });

  it('M17.5: vai trò phòng kế hoạch, quyền mặc định theo bảng; cấu hình nangLuc sai thì dùng mặc định; tên tệp trong tệp nén an toàn', () => {
    expect(ROLE_PERMISSIONS.PHONG_KE_HOACH).toEqual(expect.arrayContaining(['NANG_LUC_XEM', 'NANG_LUC_SUA', 'DAU_THAU_XEM', 'DAU_THAU_SUA', 'GIA_DU_THAU_SUA', 'GIA_DU_THAU_XEM']));
    expect(ROLE_PERMISSIONS.PHONG_KE_HOACH).not.toContain('DU_AN_XEM');
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).toEqual(expect.arrayContaining(['NANG_LUC_XEM', 'DAU_THAU_XEM', 'DAU_THAU_CHUYEN_DU_AN']));
    expect(ROLE_PERMISSIONS.PHONG_HOP_DONG).not.toContain('NANG_LUC_SUA');
    expect(ROLE_PERMISSIONS.BAN_GIAM_DOC).toEqual(expect.arrayContaining(['NANG_LUC_XEM', 'DAU_THAU_XEM', 'GIA_DU_THAU_XEM', 'DAU_THAU_CHUYEN_DU_AN']));
    expect(ROLE_PERMISSIONS.KE_TOAN_TRUONG).toContain('GIA_DU_THAU_XEM');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('NANG_LUC_XEM');
    expect(capabilityConfigOf(null)).toEqual(DEFAULT_CAPABILITY_CONFIG);
    expect(capabilityConfigOf({ loaiCongTrinh: [] })).toEqual(DEFAULT_CAPABILITY_CONFIG);
    expect(DEFAULT_CAPABILITY_CONFIG.nhomTepBatBuoc).toEqual(['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']);
    expect(safeZipName('../hop/dong:1?.pdf')).toBe('_._hop_dong_1_.pdf');
    expect(SCOPE_EXEMPT_MODELS.ReferenceProject).toBeTruthy();
    expect(findSensitiveRoute('GET', '/api/nang-luc/loc/xuat-excel')?.kind).toBe('XUAT_NHAY_CAM');
    expect(findSensitiveRoute('GET', '/api/nang-luc/nhan-su')?.category).toBe('HO_SO_NHAN_SU');
  });
});

describe.skipIf(!hasDatabase)('M17-1: kho hồ sơ năng lực qua API (PostgreSQL)', () => {
  let t: TestApp;
  let planning: TestUser; // phòng kế hoạch (toàn công ty)
  let contracts: TestUser; // phòng hợp đồng gán theo một dự án: xem kho, không thấy tài chính năm, không sửa
  let chief: TestUser; // chỉ huy trưởng: không có quyền kho
  let projectId: string;
  const created: Record<string, string> = {};
  const person = uniq('Nguyễn Văn Năng Lực');

  const call = async (method: 'post' | 'patch' | 'put', user: TestUser, url: string, body: object, status: number) => {
    const res = await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const reference = (code: string, extra: object = {}) => ({
    ma: uniq(code),
    ten: `Công trình giả lập ${code}`,
    tenChuDauTu: 'Ban quản lý dự án giả lập',
    loaiCongTrinh: 'CAU',
    capCongTrinh: 'I',
    vaiTro: 'THAU_CHINH',
    giaTriHopDong: (200n * TY).toString(),
    giaTriPhan368: (120n * TY).toString(),
    namKhoiCong: 2020,
    namHoanThanh: 2024,
    tinhTrang: 'HOAN_THANH',
    ...extra,
  });
  const upload = async (id: string, nhom: string, name: string) => {
    const res = await api(t.app, planning).upload('/nang-luc/tep', Buffer.from(`noi dung gia lap ${name}`), name, { doiTuong: 'ReferenceProject', doiTuongId: id, nhom });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (hồ sơ năng lực)');
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    // Bộ dữ liệu giả lập cho bài M17 số 1: cầu, đường hoàn thành trong 5 năm, phần 368 từ 90 tỷ.
    const specs: [string, object, boolean, string[]][] = [
      ['DAT-CAU', {}, true, ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH', 'XAC_NHAN_GIA_TRI']],
      ['DAT-DUONG', { loaiCongTrinh: 'DUONG', giaTriPhan368: (90n * TY).toString(), namHoanThanh: 2022 }, true, ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']],
      ['NHO', { giaTriPhan368: (89n * TY).toString() }, true, ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']],
      ['CU', { namKhoiCong: 2015, namHoanThanh: 2019 }, true, ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']],
      ['KHONG-DUNG', {}, false, ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']],
      ['THIEU-TEP', {}, true, ['HOP_DONG']],
      ['DANG', { tinhTrang: 'DANG_THI_CONG', namHoanThanh: null }, true, ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH']],
    ];
    for (const [key, extra, usable, groups] of specs) {
      const body = await call('post', planning, '/nang-luc/cong-trinh', reference(key, extra), 201);
      created[key] = body.id;
      for (const g of groups) await upload(body.id, g, `${key}-${g}.pdf`);
      if (usable) await call('post', planning, `/nang-luc/cong-trinh/${body.id}/cho-phep-dung`, { duocDung: true, ghiChu: 'Chỉ dùng cho gói giao thông' }, 201);
    }
    // Chứng chỉ doanh nghiệp: một hết hạn trước ngày đóng thầu, một còn hạn.
    created.certOld = (await call('post', planning, '/nang-luc/chung-chi', { loai: 'NANG_LUC_HOAT_DONG_XAY_DUNG', linhVuc: 'Thi công cầu', hang: 'I', so: uniq('CC-CU'), ngayCap: '2021-01-01', ngayHetHan: '2026-12-10' }, 201)).id;
    created.certNew = (await call('post', planning, '/nang-luc/chung-chi', { loai: 'NANG_LUC_HOAT_DONG_XAY_DUNG', linhVuc: 'Thi công đường', hang: 'I', so: uniq('CC-MOI'), ngayCap: '2026-01-01', ngayHetHan: '2031-01-01' }, 201)).id;
    const certFile = await api(t.app, planning).upload('/nang-luc/tep', Buffer.from('ban quet chung chi gia lap'), 'chung-chi.pdf', { doiTuong: 'CompanyCertificate', doiTuongId: created.certNew });
    expect(certFile.status).toBe(201);
    // Nhân sự chủ chốt ở dự án (M1): hai dòng cùng người ở hai dự án, chứng chỉ hết hạn trước ngày đóng thầu.
    const other = await createProject(t.prisma, 'Dự án giả lập 2 (hồ sơ năng lực)');
    await t.prisma.keyPersonnel.create({ data: { projectId, personName: person, role: 'CHI_HUY_TRUONG', certField: 'Giám sát cầu', certGrade: 'II', certExpiry: d('2026-12-01') } });
    await t.prisma.keyPersonnel.create({ data: { projectId: other, personName: ` ${person.toUpperCase()} `, role: 'PHU_TRACH_KY_THUAT', certField: 'Giám sát cầu', certGrade: 'II', certExpiry: d('2026-11-01') } });
  });

  afterAll(async () => {
    await t?.close();
  });

  const mine = (ids: string[]) => ids.filter((id) => Object.values(created).includes(id));

  it('M17 số 1 (BID-04): lọc cầu – đường hoàn thành trong 5 năm, phần 368 từ 90 tỷ trả đúng danh sách giả lập kèm tệp; chứng chỉ, nhân sự hết hạn trước ngày đóng thầu ở mục "cần thay"', async () => {
    const res = await api(t.app, planning).get(`/nang-luc/loc?loaiCongTrinh=CAU,DUONG&soNam=5&giaTriToiThieu=${90n * TY}&theoGiaTri=PHAN_368&ngayLoc=2026-11-30&ngayDongThau=2026-12-15`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ids = mine(res.body.congTrinh.map((c: { id: string }) => c.id));
    expect(ids.sort()).toEqual([created['DAT-CAU'], created['DAT-DUONG']].sort());
    const cau = res.body.congTrinh.find((c: { id: string }) => c.id === created['DAT-CAU']);
    expect(cau.tep.map((f: { nhom: string }) => f.nhom).sort()).toEqual(['BIEN_BAN_NGHIEM_THU_HOAN_THANH', 'HOP_DONG', 'XAC_NHAN_GIA_TRI']);
    expect(cau).toMatchObject({ giaTriPhan368: (120n * TY).toString(), duocDung: true, ghiChuHanChe: 'Chỉ dùng cho gói giao thông' });
    const rejected = Object.fromEntries(res.body.congTrinhKhongDat.filter((x: { id: string }) => mine([x.id]).length).map((x: { id: string; lyDo: string[] }) => [x.id, x.lyDo.join(' ')]));
    expect(Object.keys(rejected).sort()).toEqual([created['KHONG-DUNG'], created['THIEU-TEP']].sort());
    expect(rejected[created['THIEU-TEP']]).toContain('Biên bản nghiệm thu hoàn thành');
    expect(res.body.tieuChi).toMatchObject({ namHoanThanhTu: 2021, ngayDongThau: '2026-12-15' });
    expect(mine(res.body.chungChi.conHan.map((c: { id: string }) => c.id))).toEqual([created.certNew]);
    expect(mine(res.body.chungChi.canThay.map((c: { id: string }) => c.id))).toEqual([created.certOld]);
    const people = res.body.nhanSu.canThay.filter((p: { ten: string }) => p.ten.toLowerCase() === person.toLowerCase());
    expect(people).toEqual([expect.objectContaining({ soDuAn: 2, hetHan: '2026-12-01', conHan: false })]);
    expect(res.body.nhanSu.conHan.some((p: { ten: string }) => p.ten.toLowerCase() === person.toLowerCase())).toBe(false);
    expect(Array.isArray(res.body.taiChinh)).toBe(true);
    // Đóng thầu sớm hơn (05/12/2026): chứng chỉ cũ còn hạn, nhân sự còn hạn.
    const early = await api(t.app, planning).get('/nang-luc/loc?ngayLoc=2026-11-30&ngayDongThau=2026-11-30');
    expect(mine(early.body.chungChi.conHan.map((c: { id: string }) => c.id)).sort()).toEqual([created.certNew, created.certOld].sort());
    expect(early.body.nhanSu.conHan.some((p: { ten: string }) => p.ten.toLowerCase() === person.toLowerCase())).toBe(true);
  });

  it('M17-1: xuất Excel đúng danh sách lọc; tệp gộp (zip) có tệp minh chứng của công trình đạt và chứng chỉ còn hạn, mã băm khớp; xem, xuất đều ghi nhật ký truy cập', async () => {
    const q = `loaiCongTrinh=CAU,DUONG&soNam=5&giaTriToiThieu=${90n * TY}&ngayLoc=2026-11-30&ngayDongThau=2026-12-15`;
    const xlsx = await api(t.app, planning).get(`/nang-luc/loc/xuat-excel?${q}`).buffer(true).parse(binary as never);
    expect(xlsx.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Cong trinh', 'Chung chi', 'Nhan su', 'Thiet bi']);
    const codes: string[] = [];
    wb.getWorksheet('Cong trinh')!.eachRow((r, i) => { if (i > 4) codes.push(String(r.getCell(1).value)); });
    const refCodes = await t.prisma.referenceProject.findMany({ where: { id: { in: [created['DAT-CAU'], created['DAT-DUONG'], created['NHO'], created['THIEU-TEP']] } }, select: { id: true, code: true } });
    const codeOf = Object.fromEntries(refCodes.map((r) => [r.id, r.code]));
    expect(codes).toEqual(expect.arrayContaining([codeOf[created['DAT-CAU']], codeOf[created['DAT-DUONG']]]));
    expect(codes).not.toContain(codeOf[created['NHO']]);
    expect(codes).not.toContain(codeOf[created['THIEU-TEP']]);

    const zipRes = await api(t.app, planning).get(`/nang-luc/loc/goi?${q}`).buffer(true).parse(binary as never);
    expect(zipRes.status).toBe(200);
    const zip = await JSZip.loadAsync(zipRes.body as Buffer);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(names.filter((n) => n.includes(codeOf[created['DAT-CAU']])).length).toBe(3);
    expect(names.some((n) => n.includes(codeOf[created['THIEU-TEP']]))).toBe(false);
    expect(names.some((n) => n.startsWith('chung-chi/') && n.endsWith('chung-chi.pdf'))).toBe(true);
    const hd = names.find((n) => n.includes(codeOf[created['DAT-CAU']]) && n.endsWith('DAT-CAU-HOP_DONG.pdf'))!;
    expect(await zip.file(hd)!.async('string')).toBe('noi dung gia lap DAT-CAU-HOP_DONG.pdf');

    const logs = await t.prisma.accessLog.findMany({ where: { userId: planning.id }, select: { kind: true, category: true, path: true } });
    expect(logs).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', path: '/api/nang-luc/loc' }),
      expect.objectContaining({ kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', path: '/api/nang-luc/loc/xuat-excel' }),
      expect.objectContaining({ kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', path: '/api/nang-luc/loc/goi' }),
    ]));
  });

  it('M17.5: phòng hợp đồng theo dự án xem kho nhưng không thấy tài chính năm, không sửa được; chỉ huy trưởng không vào được kho; nhóm tệp, loại theo cấu hình', async () => {
    await call('put', planning, '/nang-luc/tai-chinh/2025', { daKiemToan: true, doanhThu: (1500n * TY).toString(), loiNhuanSauThue: (45n * TY).toString(), vonChuSoHuu: (300n * TY).toString() }, 200);
    const fin = await api(t.app, planning).get('/nang-luc/tai-chinh');
    expect(fin.body.find((f: { nam: number }) => f.nam === 2025)).toMatchObject({ daKiemToan: true, doanhThu: (1500n * TY).toString() });

    const view = await api(t.app, contracts).get('/nang-luc/loc?ngayLoc=2026-11-30');
    expect(view.status).toBe(200);
    expect(view.body.taiChinh).toBeNull();
    expect((await api(t.app, contracts).get('/nang-luc/tai-chinh')).status).toBe(403);
    expect((await api(t.app, contracts).post('/nang-luc/cong-trinh', reference('PHD'))).status).toBe(403);
    expect((await api(t.app, chief).get('/nang-luc/cong-trinh')).status).toBe(403);
    expect((await api(t.app, chief).get('/nang-luc/loc')).status).toBe(403);

    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', reference('LOAI-LA', { loaiCongTrinh: 'SAN_BAY' }))).status).toBe(400);
    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', reference('PHAN-LON', { giaTriPhan368: (300n * TY).toString() }))).status).toBe(400);
    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', reference('HT-KHONG-NAM', { namHoanThanh: null }))).status).toBe(400);
    const noGroup = await api(t.app, planning).upload('/nang-luc/tep', Buffer.from('x'), 'x.pdf', { doiTuong: 'ReferenceProject', doiTuongId: created['DAT-CAU'] });
    expect(noGroup.status).toBe(400);
    // Thôi cho phép dùng: công trình rời danh sách đề xuất, ghi người cho phép.
    const off = await call('post', planning, `/nang-luc/cong-trinh/${created['DAT-DUONG']}/cho-phep-dung`, { duocDung: false, ghiChu: 'Chờ xác nhận giá trị' }, 201);
    expect(off).toMatchObject({ duocDung: false, nguoiChoPhepId: planning.id });
    const after = await api(t.app, planning).get(`/nang-luc/loc?loaiCongTrinh=CAU,DUONG&soNam=5&giaTriToiThieu=${90n * TY}&ngayLoc=2026-11-30`);
    expect(mine(after.body.congTrinh.map((c: { id: string }) => c.id))).toEqual([created['DAT-CAU']]);
    await call('post', planning, `/nang-luc/cong-trinh/${created['DAT-DUONG']}/cho-phep-dung`, { duocDung: true }, 201);
  });

  it('M17-1: nhắc DAU_THAU cho người có NANG_LUC_SUA toàn công ty khi chứng chỉ doanh nghiệp vào mốc 30/15/7 ngày; chứng chỉ thôi dùng không nhắc; người khác không thấy', async () => {
    const board = await api(t.app, planning).get('/nhac-han?ngay=2026-11-30&loai=DAU_THAU');
    expect(board.status, JSON.stringify(board.body)).toBe(200);
    const item = board.body.muc.find((m: { id: string }) => m.id === created.certOld);
    expect(item).toMatchObject({ loai: 'DAU_THAU', duAnId: null, muc: expect.objectContaining({ daysLeft: 10 }) }); // mốc mặc định 30/15/7 → mốc 15 (mốc là cấu hình chung)
    expect(board.body.muc.some((m: { id: string }) => m.id === created.certNew)).toBe(false);
    const other = await api(t.app, contracts).get('/nhac-han?ngay=2026-11-30&loai=DAU_THAU');
    expect(other.body.muc.some((m: { id: string }) => m.id === created.certOld)).toBe(false);
    await call('patch', planning, `/nang-luc/chung-chi/${created.certOld}`, { dangDung: false }, 200);
    const off = await api(t.app, planning).get('/nhac-han?ngay=2026-11-30&loai=DAU_THAU');
    expect(off.body.muc.some((m: { id: string }) => m.id === created.certOld)).toBe(false);
    await call('patch', planning, `/nang-luc/chung-chi/${created.certOld}`, { dangDung: true }, 200);
  });
});

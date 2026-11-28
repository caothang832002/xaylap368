// M15-1, M15-1b (docs/51 mục M15.3–M15.5; kiểm thử bắt buộc M15 số 1, 3; FIN-01, INT-01): bảng ánh xạ sang mã bên kế toán, hộp thư đi chứng từ
// với khóa nghiệp vụ duy nhất, hàng đợi lỗi thiếu ánh xạ, "kiểm lại", nối các phân hệ nguồn trong cùng giao dịch (hóa đơn bán ra, thu chi,
// hóa đơn nhà cung cấp đã duyệt trả, kỳ thầu phụ đã chốt), chứng từ cần hủy khi gốc đổi sau khi đã xuất. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountDefaultsOf, businessKey, effectiveMapping, planSync, requiredRefs, resolveMappings, type MappingRow, type VoucherContent } from '../../app/server/src/accounting/accounting-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const content = (extra: Partial<VoucherContent> = {}): VoucherContent => ({ loai: 'THU', ngay: '2026-10-05', so: 'PT-01', dienGiai: 'Thu giả lập', canAnhXa: [{ loai: 'DOI_TUONG', maNoiBo: 'p1', ten: 'Chủ đầu tư giả lập' }], soTien: '1000', ...extra });

describe('M15-1: hàm thuần hộp thư đi kế toán', () => {
  it('khóa nghiệp vụ; ánh xạ hiệu lực theo ngày chứng từ; thiếu mã thì báo lỗi tiếng Việt; tài khoản mặc định không có giá trị sẵn', () => {
    expect(businessKey('KY_THAU_PHU', 'abc', 2)).toBe('KY_THAU_PHU:abc:2');
    const rows: MappingRow[] = [
      { kind: 'DOI_TUONG', internalId: 'p1', externalCode: 'KH001', externalName: null, effectiveFrom: d('2026-01-01') },
      { kind: 'DOI_TUONG', internalId: 'p1', externalCode: 'KH001-MOI', externalName: null, effectiveFrom: d('2026-11-01') },
    ];
    expect(effectiveMapping(rows, 'DOI_TUONG', 'p1', d('2026-10-31'))!.externalCode).toBe('KH001');
    expect(effectiveMapping(rows, 'DOI_TUONG', 'p1', d('2026-11-01'))!.externalCode).toBe('KH001-MOI');
    expect(effectiveMapping(rows, 'DOI_TUONG', 'p1', d('2025-12-31'))).toBeNull();
    // Loại chứng từ luôn phải có mã; bỏ trùng.
    expect(requiredRefs(content({ canAnhXa: [{ loai: 'VAT_TU', maNoiBo: 'm', ten: 'X' }, { loai: 'VAT_TU', maNoiBo: 'm', ten: 'X' }] })).map((r) => r.loai)).toEqual(['VAT_TU', 'LOAI_CHUNG_TU']);
    const { mapped, errors } = resolveMappings(content(), rows, {});
    expect(mapped.ma['DOI_TUONG:p1']).toEqual({ ma: 'KH001', ten: null });
    expect(errors).toEqual(['Loại chứng từ "Phiếu thu" chưa có mã loại chứng từ bên kế toán.']);
    expect(resolveMappings(content({ ngay: '2025-06-01' }), rows, {}).errors[0]).toBe('Đối tác "Chủ đầu tư giả lập" chưa có mã đối tượng bên kế toán.');
    expect(accountDefaultsOf(undefined)).toEqual({});
    expect(accountDefaultsOf({ THU: { no: ' 1121 ', co: '131', thue: '' }, KHONG_CO: { no: '1' } })).toEqual({ THU: { no: '1121', co: '131', thue: null } });
  });

  it('cách đồng bộ: tạo, giữ nguyên, thay tại chỗ khi chưa xuất, bản mới số lần + 1 khi đã xuất, hủy theo trạng thái xuất', () => {
    const c = content();
    expect(planSync(null, 0, c)).toEqual({ kind: 'CREATE', revision: 1 });
    expect(planSync(null, 2, c)).toEqual({ kind: 'CREATE', revision: 3 });
    expect(planSync({ id: 'a', status: 'LOI', revision: 1, content: { ...c } }, 1, c)).toEqual({ kind: 'NONE' });
    expect(planSync({ id: 'a', status: 'CHO_XUAT', revision: 1, content: c }, 1, content({ soTien: '2000' }))).toEqual({ kind: 'UPDATE', id: 'a' });
    expect(planSync({ id: 'a', status: 'DA_XUAT', revision: 1, content: c }, 1, content({ soTien: '2000' }))).toEqual({ kind: 'REPLACE', cancelId: 'a', revision: 2 });
    expect(planSync({ id: 'a', status: 'DA_HACH_TOAN', revision: 1, content: c }, 1, null)).toEqual({ kind: 'CANCEL', id: 'a', status: 'CAN_HUY' });
    expect(planSync({ id: 'a', status: 'LOI', revision: 1, content: c }, 1, null)).toEqual({ kind: 'CANCEL', id: 'a', status: 'DA_HUY' });
    expect(planSync(null, 1, null)).toEqual({ kind: 'NONE' });
  });
});

describe.skipIf(!hasDatabase)('M15-1: hộp thư đi chứng từ kế toán qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let accountant: TestUser; // kế toán dự án
  let chiefAccountant: TestUser; // kế toán trưởng toàn công ty
  let editor: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let legal: TestUser;
  let supply: TestUser;
  let keeper: TestUser;
  let outsider: TestUser; // kế toán dự án khác
  let investorId: string;
  let subPartnerId: string;
  let mainId: string;
  let subId: string;

  const call = async (method: 'post' | 'put' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const outboxOf = (sourceId: string) => t.prisma.accountingOutbox.findMany({ where: { sourceId }, orderBy: { revision: 'asc' } });
  const map = (loai: string, maNoiBo: string, maKeToan: string, hieuLucTu = '2026-01-01') => post(chiefAccountant, '/ke-toan/anh-xa', { loai, maNoiBo, maKeToan, tenKeToan: `${maKeToan} (giả lập)`, hieuLucTu });

  beforeAll(async () => {
    t = await createTestApp();
    // Ánh xạ loại chứng từ, khoản mục (theo mã) là dữ liệu toàn công ty: xóa phần còn lại của lần chạy trước để bài kiểm thử bắt đầu từ "chưa có mã".
    await t.prisma.accountingMapping.deleteMany({ where: { kind: { in: ['LOAI_CHUNG_TU', 'KHOAN_MUC'] } } });
    await t.prisma.appSetting.deleteMany({ where: { key: 'keToanTaiKhoan' } });
    projectId = await createProject(t.prisma, 'Dự án giả lập (kết nối kế toán)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (kết nối kế toán)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: otherProjectId }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M15-1)', ['CHU_DAU_TU']);
    investorId = investor.id;
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, M15-1)', ['THANH_VIEN_LIEN_DANH'], true);
    const subPartner = await createPartner(t.prisma, 'Thầu phụ giả lập (M15-1)', ['THAU_PHU']);
    subPartnerId = subPartner.id;
    const main = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-KT'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    mainId = main.id;
    const lineA = (await post(editor, `/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' })).lineKey as string;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const sub = await createContractViaApi(t.app, editor, projectId, { chieu: 'GIAO_THAU', so: uniq('HĐTP-KT'), ngayKy: '2026-08-15', benGiaoId: self.id, benNhanId: subPartner.id, giaTri: '100000000', hopDongChaId: main.id, phan: [{ ma: 'P1', ten: 'Bê tông trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    subId = sub.id;
    const subLine = (await post(editor, `/phien-ban/${sub.versions[0].id}/boq`, { phanId: sub.parts[0].id, noiDung: 'Bê tông thân trụ (giao thầu)', donVi: 'm3', khoiLuong: '200', donGia: '500000', dongChaLineKey: lineA })).lineKey as string;
    await activateViaApi(t.app, editor, director, sub.versions[0].id, { ngayHieuLuc: '2026-08-15' });
    await put(chief, `/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });
    const record = await post(engineer, `/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: sub.id, loai: 'CONG_VIEC', so: uniq('BB-KT'), ngay: '2026-10-08', viTri: 'Trụ T1', ketLuan: 'DAT', tonTai: null, dong: [{ dongBoqKey: subLine, khoiLuong: '40' }] });
    await post(engineer, `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
    await post(chief, `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' });
    await put(director, `/hop-dong/${sub.id}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' });
    await post(legal, `/hop-dong/${sub.id}/quy-dinh-ap-dung/xac-nhan`);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('bài 1: hóa đơn bán ra sinh đúng một bản ghi trong cùng giao dịch; thiếu ánh xạ vào LOI mà nghiệp vụ gốc vẫn thành công; bổ sung ánh xạ, kiểm lại thì về CHO_XUAT', async () => {
    const invoice = await post(accountant, `/hop-dong/${mainId}/hoa-don`, { so: uniq('00001'), kyHieu: '1C26TGL', ngay: '2026-10-10', giaTriTruocThue: '9007199254740993', thueSuatPhanVan: 1000 });
    const rows = await outboxOf(invoice.id);
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r).toMatchObject({ projectId, sourceType: 'HOA_DON_RA', revision: 1, businessKey: `HOA_DON_RA:${invoice.id}:1`, status: 'LOI' });
    expect(r.voucherDate.toISOString().slice(0, 10)).toBe('2026-10-10');
    // Tiền là chuỗi số nguyên đồng, số lớn không mất đồng nào.
    expect(r.content).toMatchObject({ loai: 'HOA_DON_RA', kyHieu: '1C26TGL', truocThue: '9007199254740993', thue: '900719925474099', tong: '9907919180215092', doiTuong: { id: investorId } });
    expect(r.errors).toEqual([
      'Đối tác "Chủ đầu tư giả lập (M15-1)" chưa có mã đối tượng bên kế toán.',
      expect.stringMatching(/^Dự án ".*Dự án giả lập \(kết nối kế toán\)" chưa có mã công trình bên kế toán\.$/),
      'Loại chứng từ "Hóa đơn bán ra" chưa có mã loại chứng từ bên kế toán.',
    ]);
    // Hàng đợi lỗi nhóm theo nguyên nhân; người dự án khác không thấy; người không có quyền kế toán bị từ chối.
    const errors = await get(accountant, '/ke-toan/hop-thu-di/loi');
    expect(errors.nhom.find((g: { loi: string }) => g.loi.startsWith('Đối tác "Chủ đầu tư giả lập (M15-1)"')).chungTu.map((c: { id: string }) => c.id)).toContain(r.id);
    expect((await get(outsider, '/ke-toan/hop-thu-di')).muc.some((m: { id: string }) => m.id === r.id)).toBe(false);
    await get(engineer, '/ke-toan/hop-thu-di', 403);
    await get(engineer, '/ke-toan/anh-xa', 403);

    // Ánh xạ: chỉ người có KE_TOAN_ANH_XA toàn công ty; mã nội bộ phải có thật; trùng ngày hiệu lực thì báo.
    await post(accountant, '/ke-toan/anh-xa', { loai: 'DOI_TUONG', maNoiBo: investorId, maKeToan: 'KH001', hieuLucTu: '2026-01-01' }, 403);
    await post(chiefAccountant, '/ke-toan/anh-xa', { loai: 'DOI_TUONG', maNoiBo: projectId, maKeToan: 'KH001', hieuLucTu: '2026-01-01' }, 400);
    await post(chiefAccountant, '/ke-toan/anh-xa', { loai: 'LOAI_CHUNG_TU', maNoiBo: 'KHONG_CO', maKeToan: 'X', hieuLucTu: '2026-01-01' }, 400);
    await map('DOI_TUONG', investorId, 'KH001');
    await post(chiefAccountant, '/ke-toan/anh-xa', { loai: 'DOI_TUONG', maNoiBo: investorId, maKeToan: 'KH002', hieuLucTu: '2026-01-01' }, 409);
    // Ánh xạ công trình chỉ có hiệu lực SAU ngày hóa đơn → vẫn thiếu ở ngày hóa đơn.
    const late = await map('CONG_TRINH', projectId, 'CT-SAU', '2026-12-01');
    let result = await post(accountant, '/ke-toan/hop-thu-di/kiem-lai', {});
    expect(result.hetLoi).toBe(0);
    expect((await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: r.id } })).errors).toHaveLength(2);
    await map('CONG_TRINH', projectId, 'CT368-01');
    await map('LOAI_CHUNG_TU', 'HOA_DON_RA', 'HDBR');
    result = await post(accountant, '/ke-toan/hop-thu-di/kiem-lai', { ids: [r.id] });
    expect(result).toMatchObject({ soBanGhi: 1, hetLoi: 1 });
    const fixed = await get(accountant, `/ke-toan/hop-thu-di/${r.id}`);
    expect(fixed).toMatchObject({ trangThai: 'CHO_XUAT', loi: [], khoaNghiepVu: `HOA_DON_RA:${invoice.id}:1` });
    expect(fixed.anhXa.ma).toEqual({ [`DOI_TUONG:${investorId}`]: { ma: 'KH001', ten: 'KH001 (giả lập)' }, [`CONG_TRINH:${projectId}`]: { ma: 'CT368-01', ten: 'CT368-01 (giả lập)' }, ['LOAI_CHUNG_TU:HOA_DON_RA']: { ma: 'HDBR', ten: 'HDBR (giả lập)' } });
    expect(fixed.anhXa.taiKhoan).toBeNull(); // phần mềm không đặt sẵn tài khoản
    // Sửa ánh xạ (đổi tên, mã) có nhật ký; danh sách ánh xạ hiện tên nội bộ.
    await put(chiefAccountant, `/ke-toan/anh-xa/${late.id}`, { maKeToan: 'CT-SAU-2', tenKeToan: null });
    const list = await get(accountant, `/ke-toan/anh-xa?loai=CONG_TRINH`);
    expect(list.muc.filter((m: { maNoiBo: string }) => m.maNoiBo === projectId).map((m: { maKeToan: string; hieuLucTu: string }) => [m.maKeToan, m.hieuLucTu])).toEqual([['CT-SAU-2', '2026-12-01'], ['CT368-01', '2026-01-01']]);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AccountingMapping', entityId: late.id } })).toBe(2);

    // Danh sách: số đếm theo trạng thái, lọc theo loại, tháng.
    const box = await get(accountant, `/ke-toan/hop-thu-di?loai=HOA_DON_RA&thang=2026-10`);
    expect(box.dem.CHO_XUAT).toBeGreaterThanOrEqual(1);
    expect(box.muc.map((m: { id: string }) => m.id)).toContain(r.id);
    expect((await get(accountant, `/ke-toan/hop-thu-di?loai=HOA_DON_RA&thang=2026-11`)).muc.some((m: { id: string }) => m.id === r.id)).toBe(false);

    // Hủy hóa đơn chưa xuất: bản ghi DA_HUY (không cần hủy bên kế toán), không sinh bản mới.
    await post(accountant, `/hoa-don/${invoice.id}/huy`, { lyDo: 'Nhập sai (giả lập)' });
    expect((await outboxOf(invoice.id)).map((x) => [x.revision, x.status])).toEqual([[1, 'DA_HUY']]);
  });

  it('bài 1: thu chi sinh THU / CHI; tài khoản mặc định do kế toán trưởng nhập đi kèm chứng từ; hủy thu chi đã xuất thì CAN_HUY', async () => {
    const accounts = await get(accountant, '/ke-toan/tai-khoan-mac-dinh');
    expect(accounts.muc.every((m: { no: null; co: null; thue: null }) => m.no === null && m.co === null && m.thue === null)).toBe(true);
    await put(accountant, '/ke-toan/tai-khoan-mac-dinh', { THU: { no: '1121', co: '131' } }, 403);
    await put(chiefAccountant, '/ke-toan/tai-khoan-mac-dinh', { THU: { no: '1121', co: '131', thue: null } });
    await map('LOAI_CHUNG_TU', 'THU', 'PT');
    const entry = await post(accountant, `/hop-dong/${mainId}/thu-chi`, { ngay: '2026-10-15', soTien: '500000000', chungTu: 'GBC giả lập 01' });
    const [row] = await outboxOf(entry.id);
    expect(row).toMatchObject({ sourceType: 'THU', status: 'CHO_XUAT', voucherNo: 'GBC giả lập 01' });
    expect(row!.mapped).toMatchObject({ taiKhoan: { no: '1121', co: '131', thue: null } });
    expect(row!.content).toMatchObject({ soTien: '500000000', doiTuong: { id: investorId } });
    // Giả lập đã xuất (xuất tệp: việc M15-2) rồi hủy lần thu: bản ghi chuyển CAN_HUY để kế toán hủy bên mình.
    await t.prisma.accountingOutbox.update({ where: { id: row!.id }, data: { status: 'DA_XUAT', exportCount: 1 } });
    await post(accountant, `/thu-chi/${entry.id}/huy`, { lyDo: 'Ghi nhầm (giả lập)' });
    const after = await outboxOf(entry.id);
    expect(after.map((x) => x.status)).toEqual(['CAN_HUY']);
    expect(after[0]!.cancelRequestedAt).not.toBeNull();
    expect((await get(accountant, '/ke-toan/hop-thu-di?trangThai=CAN_HUY')).muc.map((m: { id: string }) => m.id)).toContain(row!.id);
  });

  it('bài 3: kỳ thầu phụ chốt sinh bản ghi; đã xuất rồi hủy chốt thì bản cũ CAN_HUY; chốt lại sinh bản mới số lần thay đổi + 1 (khóa mới)', async () => {
    const periodId = (await post(editor, `/hop-dong/${subId}/thanh-toan/ky`, { tuNgay: '2026-10-01', denNgay: '2026-10-31' })).id as string;
    const step = (user: TestUser, buoc: string, b?: object) => post(user, `/thanh-toan/ky/${periodId}/${buoc}`, b);
    await step(editor, 'trinh-duyet');
    await step(director, 'duyet', { dongY: true });
    await step(editor, 'gui', { ngayGui: '2026-11-02' });
    await step(accountant, 'chap-nhan', { giaTriDuocChapNhan: '20000000' });
    expect(await outboxOf(periodId)).toEqual([]); // chưa chốt: chưa xuất
    await step(accountant, 'chot');
    let rows = await outboxOf(periodId);
    expect(rows.map((x) => [x.sourceType, x.revision, x.status, x.businessKey])).toEqual([['KY_THAU_PHU', 1, 'LOI', `KY_THAU_PHU:${periodId}:1`]]);
    expect(rows[0]!.content).toMatchObject({ kyThu: 1, giaTriKy: '20000000', denNgay: '2026-10-31', doiTuong: { id: subPartnerId } });
    expect(rows[0]!.errors).toContain('Đối tác "Thầu phụ giả lập (M15-1)" chưa có mã đối tượng bên kế toán.');
    await map('DOI_TUONG', subPartnerId, 'NCC-TP01');
    await map('LOAI_CHUNG_TU', 'KY_THAU_PHU', 'KTP');
    await post(chiefAccountant, '/ke-toan/hop-thu-di/kiem-lai', { duAnId: projectId });
    expect((await outboxOf(periodId))[0]!.status).toBe('CHO_XUAT');
    // Giả lập đã xuất và đã hạch toán bên kế toán (xuất, nhập kết quả: việc M15-2).
    await t.prisma.accountingOutbox.update({ where: { id: rows[0]!.id }, data: { status: 'DA_HACH_TOAN', accountingRef: 'KT-0001', exportCount: 1 } });
    await step(chiefAccountant, 'huy-chot', { lyDo: 'Tính lại (giả lập)' });
    rows = await outboxOf(periodId);
    expect(rows.map((x) => [x.revision, x.status])).toEqual([[1, 'CAN_HUY']]);
    await step(accountant, 'chot');
    rows = await outboxOf(periodId);
    expect(rows.map((x) => [x.revision, x.status, x.businessKey])).toEqual([
      [1, 'CAN_HUY', `KY_THAU_PHU:${periodId}:1`],
      [2, 'CHO_XUAT', `KY_THAU_PHU:${periodId}:2`],
    ]);
    expect(rows[0]!.accountingRef).toBe('KT-0001'); // bản cũ giữ mã hạch toán để kế toán tra và hủy
    // Gọi đồng bộ lại khi chứng từ không đổi: không sinh trùng.
    await post(chiefAccountant, '/ke-toan/hop-thu-di/kiem-lai', {});
    expect(await outboxOf(periodId)).toHaveLength(2);
  });

  it('bài 1: hóa đơn nhà cung cấp vào hộp thư đi khi duyệt trả (kèm mã vật tư), chưa duyệt trả thì chưa; M15-1b: phiếu nhập, xuất kho đã ghi sổ, chi trả nhà cung cấp', async () => {
    const supplier = await createPartner(t.prisma, 'Nhà cung cấp giả lập (M15-1)', ['NHA_CUNG_CAP']);
    const cement = (await post(supply, '/vat-tu', { ma: uniq('XM'), ten: 'Xi măng giả lập (M15-1)', donVi: 'tấn' })).id as string;
    const warehouseId = (await post(supply, '/kho', { ma: uniq('KCT'), ten: 'Kho công trình giả lập (M15-1)', loai: 'CONG_TRINH', projectId })).id as string;
    const requisition = await post(chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-10-01', dong: [{ vatTuId: cement, soLuong: '10' }] });
    await post(chief, `/de-xuat-vat-tu/${requisition.id}/gui`);
    await post(director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {});
    const order = await post(supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-10-02', nhaCungCapId: supplier.id, thueSuatPhanVan: 1000, dong: [{ dongDeXuatId: requisition.dong[0].id, soLuong: '10', donGia: '1500000' }] });
    await post(supply, `/don-mua/${order.id}/trinh`);
    const po = await post(director, `/don-mua/${order.id}/duyet`, {});
    const receipt = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-10-05', donMuaId: po.id, soChungTu: 'BBGN giả lập', dong: [{ dongDonMuaId: po.dong[0].id, soLuong: '10' }] });
    await post(keeper, `/phieu-kho/${receipt.id}/ghi-so`);
    const invoice = await post(accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, { donMuaId: po.id, so: uniq('0201'), kyHieu: 'GL/26E', ngay: '2026-10-11', thueSuatPhanVan: 1000, dong: [{ dongDonMuaId: po.dong[0].id, soLuong: '10', donGia: '1500000' }] });
    expect(invoice.trangThai).toBe('CHO_DUYET');
    expect(await outboxOf(invoice.id)).toEqual([]);
    await post(chiefAccountant, `/hoa-don-nha-cung-cap/${invoice.id}/duyet-tra`);
    const [row] = await outboxOf(invoice.id);
    expect(row).toMatchObject({ sourceType: 'HOA_DON_VAO', revision: 1, status: 'LOI' });
    expect(row!.content).toMatchObject({ truocThue: '15000000', thue: '1500000', tong: '16500000', dong: [{ vatTuId: cement, soLuong: '10', donGia: '1500000', thanhTien: '15000000' }] });
    expect(row!.errors).toEqual(expect.arrayContaining([expect.stringMatching(/^Vật tư ".*Xi măng giả lập \(M15-1\)" chưa có mã vật tư bên kế toán\.$/), 'Đối tác "Nhà cung cấp giả lập (M15-1)" chưa có mã đối tượng bên kế toán.']));
    // Quản trị (mọi quyền) xem được; danh sách lỗi nhóm có loại "Hóa đơn mua vào".
    const errors = await get(admin, '/ke-toan/hop-thu-di/loi');
    expect(errors.nhom.some((g: { chungTu: { loai: string }[] }) => g.chungTu.some((c) => c.loai === 'HOA_DON_VAO'))).toBe(true);

    // M15-1b: phiếu nhập kho công trình đã ghi sổ → NHAP_KHO (kho, vật tư, nhà cung cấp theo đơn mua); phiếu xuất → XUAT_KHO.
    const [receiptRow] = await outboxOf(receipt.id);
    expect(receiptRow).toMatchObject({ sourceType: 'NHAP_KHO', revision: 1, voucherNo: receipt.soPhieu });
    expect(receiptRow!.content).toMatchObject({ loaiPhieu: 'PHIEU_NHAP', kho: { id: warehouseId }, doiTuong: { id: supplier.id }, tongGiaTri: '15000000', dong: [{ vatTuId: cement, soLuong: '10', giaTri: '15000000' }] });
    expect(receiptRow!.errors).toEqual(expect.arrayContaining([expect.stringMatching(/^Kho ".*Kho công trình giả lập \(M15-1\)" chưa có mã kho bên kế toán\.$/)]));
    const wbs = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('M'), name: 'Mố giả lập (M15-1b)', kind: 'MO' } })).id;
    const issue = await post(keeper, `/kho/${warehouseId}/phieu`, { loai: 'PHIEU_XUAT', ngay: '2026-10-06', doiTuongXuat: 'HANG_MUC', hangMucId: wbs, dong: [{ vatTuId: cement, soLuong: '4' }] });
    expect(await outboxOf(issue.id)).toEqual([]); // phiếu nháp: chưa xuất
    await post(keeper, `/phieu-kho/${issue.id}/ghi-so`);
    const [issueRow] = await outboxOf(issue.id);
    expect(issueRow).toMatchObject({ sourceType: 'XUAT_KHO', businessKey: `XUAT_KHO:${issue.id}:1` });
    expect(issueRow!.content).toMatchObject({ loaiPhieu: 'PHIEU_XUAT', doiTuongXuat: 'HANG_MUC', hangMuc: { ten: 'Mố giả lập (M15-1b)' }, tongGiaTri: '6000000', doiTuong: null });
    await map('KHO', warehouseId, 'KHO-CT01');
    await map('VAT_TU', cement, 'VT-XM01');
    await map('DOI_TUONG', supplier.id, 'NCC001');
    await map('LOAI_CHUNG_TU', 'XUAT_KHO', 'PX');
    await post(chiefAccountant, '/ke-toan/hop-thu-di/kiem-lai', { ids: [issueRow!.id, receiptRow!.id] });
    expect((await outboxOf(issue.id))[0]!.status).toBe('CHO_XUAT');
    expect((await outboxOf(receipt.id))[0]!.errors).toEqual(['Loại chứng từ "Phiếu nhập kho" chưa có mã loại chứng từ bên kế toán.']);

    // M15-1b: chi trả nhà cung cấp → CHI_NCC kèm phân bổ vào hóa đơn; đổi phân bổ khi đã xuất thì bản cũ CAN_HUY, bản mới số lần + 1; hủy lần chi.
    const payment = await post(accountant, `/du-an/${projectId}/chi-nha-cung-cap`, { nhaCungCapId: supplier.id, donMuaId: po.id, ngay: '2026-10-20', soTien: '10000000', chungTu: 'UNC giả lập M15-1b' });
    let payRows = await outboxOf(payment.id);
    expect(payRows.map((x) => [x.sourceType, x.revision])).toEqual([['CHI_NCC', 1]]);
    expect(payRows[0]!.content).toMatchObject({ soTien: '10000000', hoaDon: [], traTruoc: '10000000', doiTuong: { id: supplier.id } });
    await t.prisma.accountingOutbox.update({ where: { id: payRows[0]!.id }, data: { status: 'DA_XUAT', exportCount: 1 } });
    await put(accountant, `/chi-nha-cung-cap/${payment.id}/phan-bo`, { phanBo: [{ hoaDonId: invoice.id, soTien: '10000000' }] });
    payRows = await outboxOf(payment.id);
    expect(payRows.map((x) => [x.revision, x.status])).toEqual([[1, 'CAN_HUY'], [2, 'LOI']]);
    expect(payRows[1]!.content).toMatchObject({ hoaDon: [{ hoaDonId: invoice.id, soTien: '10000000' }], traTruoc: '0' });
    await post(accountant, `/chi-nha-cung-cap/${payment.id}/huy`, { lyDo: 'Nhập nhầm (giả lập)' });
    expect((await outboxOf(payment.id)).map((x) => [x.revision, x.status])).toEqual([[1, 'CAN_HUY'], [2, 'DA_HUY']]);
  });

  it('M15-1b: chi phí ghi tay của sổ chi phí M12 → CHI_PHI_GHI_TAY kèm mã khoản mục; bút toán đảo là chứng từ riêng số âm', async () => {
    const codes = (await get(accountant, '/khoan-muc-chi-phi')) as { id: string; ma: string }[];
    const other = codes.find((c) => c.ma === 'CPC') ?? codes[0]!;
    const entry = await post(accountant, `/du-an/${projectId}/chi-phi/so`, { ngay: '2026-11-20', khoanMucId: other.id, soTien: '2500000', chungTu: 'PC giả lập 05', moTa: 'Chi phí chung ghi tay (giả lập)' });
    const [row] = await outboxOf(entry.id);
    expect(row).toMatchObject({ sourceType: 'CHI_PHI_GHI_TAY', voucherNo: 'PC giả lập 05', status: 'LOI' });
    expect(row!.content).toMatchObject({ soTien: '2500000', khoanMuc: { ma: other.ma }, dienGiai: 'Chi phí chung ghi tay (giả lập)', daoButToanId: null });
    expect(row!.errors).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^Khoản mục "${other.ma} – .*" chưa có mã khoản mục bên kế toán\\.$`))]));
    await map('KHOAN_MUC', other.ma, 'KM-627');
    await map('LOAI_CHUNG_TU', 'CHI_PHI_GHI_TAY', 'CPGT');
    await post(chiefAccountant, '/ke-toan/hop-thu-di/kiem-lai', { ids: [row!.id] });
    const fixed = await t.prisma.accountingOutbox.findUniqueOrThrow({ where: { id: row!.id } });
    expect(fixed.status).toBe('CHO_XUAT');
    expect((fixed.mapped as { ma: Record<string, { ma: string }> }).ma[`KHOAN_MUC:${other.ma}`]!.ma).toBe('KM-627');
    const reversal = await post(accountant, `/but-toan-chi-phi/${entry.id}/dao`, { lyDo: 'Ghi nhầm khoản mục (giả lập)' });
    const [revRow] = await outboxOf(reversal.id);
    expect(revRow).toMatchObject({ sourceType: 'CHI_PHI_GHI_TAY', revision: 1, status: 'CHO_XUAT' });
    expect(revRow!.content).toMatchObject({ soTien: '-2500000', daoButToanId: entry.id });
    expect((await outboxOf(entry.id)).map((x) => x.status)).toEqual(['CHO_XUAT']); // bút toán gốc giữ nguyên (sổ chỉ thêm)
  });
});

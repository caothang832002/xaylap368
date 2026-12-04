// M13-6 (docs/49 mục 3.3, 4.7; kiểm thử bắt buộc 10): máy thuê — hợp đồng thuê (đơn giá che với người không có DON_GIA_NOI_BO_XEM),
// nhắc trước ngày trả và quá hạn trả, máy thuê nằm không ≥ 3 ngày làm việc không có giờ chạy đã duyệt, ghi trả máy, đối chiếu hóa đơn
// thuê (hóa đơn nhà cung cấp M9-4 gắn hợp đồng thuê) áp mức tối thiểu — lệch thì cảnh báo, không chặn. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { idleCost, idleWorkingDays, invoiceMismatch, rentalValue, type DayUsage, type RentalTerms } from '../../app/server/src/machines/rental-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const day = (s: string) => Math.floor(d(s).getTime() / 86_400_000);
const q = (n: number) => BigInt(Math.round(n * 10_000));

describe('M13-6: hàm thuần máy thuê', () => {
  const terms = (extra: Partial<RentalTerms>): RentalTerms => ({ unit: 'GIO', unitPrice: 300_000n, minimum: null, receivedDate: d('2026-11-02'), returnedDate: null, ...extra });

  it('bài 10: giá trị theo chấm công áp mức tối thiểu theo ngày (8 giờ/ngày) và theo tháng (26 ngày/tháng, chỉ tháng trọn)', () => {
    const usage = new Map<number, DayUsage>([[day('2026-11-02'), { minutes: 600, shifts: 1 }], [day('2026-11-03'), { minutes: 240, shifts: 1 }]]);
    const byDay = rentalValue(terms({ minimum: { quantity: q(8), per: 'NGAY' } }), d('2026-11-01'), d('2026-11-04'), usage);
    expect(byDay).toMatchObject({ tuNgay: d('2026-11-02'), denNgay: d('2026-11-04'), soLuongThucTe: q(14), soLuongTinhTien: q(26), giaTri: 7_800_000n });
    expect(byDay.dienGiai).toEqual(['Áp mức tối thiểu 8 giờ/ngày cho 2 ngày.']);
    expect(rentalValue(terms({}), d('2026-11-01'), d('2026-11-04'), usage)).toMatchObject({ soLuongTinhTien: q(14), giaTri: 4_200_000n });
    // Thuê theo ngày, tối thiểu 26 ngày/tháng: tháng 11 trọn kỳ có 20 ngày chạy → tính 26; tháng 12 lẻ → không áp.
    const nov = new Map<number, DayUsage>();
    for (let i = 2; i <= 21; i++) nov.set(day(`2026-11-${String(i).padStart(2, '0')}`), { minutes: 480, shifts: 1 });
    nov.set(day('2026-12-01'), { minutes: 60, shifts: 1 });
    const monthly = rentalValue(terms({ unit: 'NGAY', unitPrice: 2_000_000n, minimum: { quantity: q(26), per: 'THANG' }, receivedDate: d('2026-10-20') }), d('2026-11-01'), d('2026-12-10'), nov);
    expect(monthly).toMatchObject({ soLuongThucTe: q(21), soLuongTinhTien: q(27), giaTri: 54_000_000n });
    expect(monthly.dienGiai).toEqual(['Tháng 11/2026: theo chấm công 20 ngày, áp mức tối thiểu 26.', 'Tháng 12/2026 không trọn trong kỳ nên không áp mức tối thiểu.']);
    // Theo ca; theo tháng tính theo số ngày thuê trong tháng; ngoài thời gian thuê thì 0; chưa có đơn giá thì giá trị null.
    expect(rentalValue(terms({ unit: 'CA', unitPrice: 2_500_000n }), d('2026-11-01'), d('2026-11-30'), usage)).toMatchObject({ soLuongTinhTien: q(2), giaTri: 5_000_000n });
    expect(rentalValue(terms({ unit: 'THANG', unitPrice: 30_000_000n, receivedDate: d('2026-11-16') }), d('2026-11-01'), d('2026-11-30'), new Map())).toMatchObject({ soLuongTinhTien: q(0.5), giaTri: 15_000_000n });
    expect(rentalValue(terms({ returnedDate: d('2026-11-03') }), d('2026-11-10'), d('2026-11-20'), usage)).toMatchObject({ soLuongTinhTien: 0n, giaTri: 0n });
    expect(rentalValue(terms({ unitPrice: null }), d('2026-11-01'), d('2026-11-04'), usage).giaTri).toBeNull();
  });

  it('bài 10: lệch hóa đơn chỉ cảnh báo; nằm không đếm ngày làm việc liên tiếp từ hôm qua (bỏ Chủ nhật); tiền ước tính chỉ với thuê theo ngày, tháng', () => {
    expect(invoiceMismatch(5_400_000n, 5_400_000n)).toBeNull();
    expect(invoiceMismatch(6_000_000n, 5_400_000n)).toBe('Số tiền hóa đơn trước thuế 6.000.000 đồng cao hơn giá trị theo chấm công 5.400.000 đồng (lệch 600.000 đồng). Chỉ cảnh báo, không chặn.');
    expect(invoiceMismatch(1n, null)).toContain('chưa có đơn giá');
    // Chạy thứ Sáu 20/11; xét ngày 28/11 (thứ Bảy): 27, 26, 25, 24, 23, (22 Chủ nhật bỏ), 21 → 6 ngày làm việc.
    expect(idleWorkingDays(d('2026-11-16'), d('2026-11-28'), new Set([day('2026-11-20')]))).toEqual({ soNgay: 6, tuNgay: d('2026-11-21') });
    expect(idleWorkingDays(d('2026-11-16'), d('2026-11-24'), new Set([day('2026-11-20')]))).toEqual({ soNgay: 2, tuNgay: d('2026-11-21') });
    expect(idleWorkingDays(d('2026-11-26'), d('2026-11-28'), new Set())).toEqual({ soNgay: 2, tuNgay: d('2026-11-26') }); // không đếm trước ngày nhận
    expect([idleCost('NGAY', 2_000_000n, 6), idleCost('THANG', 30_000_000n, 3), idleCost('GIO', 300_000n, 6), idleCost('NGAY', null, 6)]).toEqual([12_000_000n, 3_000_000n, null, null]);
  });
});

describe.skipIf(!hasDatabase)('M13-6: máy thuê qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let equipmentDept: TestUser;
  let accountant: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let supply: TestUser;
  let foreman: TestUser;
  let supplierId: string;
  let wbsId: string;

  const call = async (method: 'post' | 'patch' | 'get', user: TestUser, url: string, body: object | undefined, status: number) => {
    const req = api(t.app, user)[method](url);
    const res = body ? await req.send(body) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const rentedMachine = async () => call('post', equipmentDept, '/may', { ma: uniq('MTHUE'), ten: 'Máy đào thuê giả lập', loaiMay: 'Máy đào', soHuu: 'THUE', cachDo: 'GIO_MAY' }, 201);
  const board = async (user: TestUser, ngay = '2026-11-28') => (await call('get', user, `/nhac-han?ngay=${ngay}&loai=MAY_THI_CONG&duAnId=${projectId}`, undefined, 200)).muc as { id: string; moTa: string; muc: { kind: string } }[];
  const approvedSheet = async (machineId: string, date: string, runMinutes: number) => {
    const crew = await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ máy thuê giả lập', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const worker = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Lái máy giả lập (M13-6)', trade: 'Lái máy', kind: 'BIEN_CHE', crewId: crew.id } });
    // M23-6b: chứng chỉ vận hành máy ở bảng chứng chỉ chung (chủ thể công nhân).
    await t.prisma.employeeCertificate.create({ data: { workerId: worker.id, certType: 'VAN_HANH_MAY', machineType: 'Máy đào' } });
    const sheet = await call('post', engineer, `/du-an/${projectId}/cham-cong`, {
      khoaDongBo: uniq('khoa'), ngay: date, ca: 'CA_NGAY', toDoiId: crew.id,
      congNhan: [{ congNhanId: worker.id, coMat: 'CO_MAT', phutThuong: 480 }], phanBo: [{ congNhanId: worker.id, hangMucId: wbsId, phutThuong: 480 }],
      may: [{ mayId: machineId, nguoiVanHanhId: worker.id, hangMucId: wbsId, phutChay: runMinutes }],
    }, 201);
    await call('post', engineer, `/cham-cong/${sheet.id}/gui-duyet`, {}, 201);
    await call('post', chief, `/cham-cong/${sheet.id}/duyet`, {}, 201);
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (máy thuê)');
    equipmentDept = await createUser(t.prisma, [{ role: 'PHONG_THIET_BI', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    supplierId = (await createPartner(t.prisma, 'Đơn vị cho thuê máy giả lập', ['NHA_CUNG_CAP'])).id;
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('HM'), name: 'Nền đường giả lập', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('hợp đồng thuê: chỉ máy thuê; đơn giá chỉ người có đơn giá nội bộ ghi, xem; không trùng thời gian với hợp đồng chưa trả', async () => {
    const own = await call('post', equipmentDept, '/may', { ma: uniq('M368'), ten: 'Máy của 368 giả lập', loaiMay: 'Máy đào', soHuu: 'CUA_368' }, 201);
    const machine = await rentedMachine();
    const body = { mayId: machine.id, duAnId: projectId, nhaCungCapId: supplierId, soHopDong: 'HĐT-GL-01', ngayNhan: '2026-11-02', ngayTraDuKien: '2026-12-31', donViTinh: 'GIO', toiThieu: { soLuong: 8, theo: 'NGAY' } };
    expect((await call('post', equipmentDept, '/thue-may', { ...body, mayId: own.id }, 400)).chiTiet).toEqual(['Chỉ máy có sở hữu "thuê" mới lập hợp đồng thuê.']);
    await call('post', equipmentDept, '/thue-may', { ...body, donGia: '300000' }, 403);
    await call('post', chief, '/thue-may', body, 403);
    const rental = await call('post', equipmentDept, '/thue-may', body, 201);
    expect(rental).toMatchObject({ trangThai: 'DANG_THUE', donGia: null, coDonGia: false, donViTinh: 'GIO', toiThieu: { soLuong: '8.0000', theo: 'NGAY' } });
    await call('patch', equipmentDept, `/thue-may/${rental.id}`, { donGia: '300000' }, 403);
    expect(await call('patch', accountant, `/thue-may/${rental.id}`, { donGia: '300000' }, 200)).toMatchObject({ donGia: '300000', coDonGia: true });
    const hidden = await call('get', chief, `/thue-may/${rental.id}`, undefined, 200);
    expect(hidden).toMatchObject({ donGia: null, coDonGia: true, duocXemTien: false });
    expect(JSON.stringify(hidden)).not.toContain('300000');
    expect((await call('post', equipmentDept, '/thue-may', { ...body, ngayNhan: '2026-12-01', ngayTraDuKien: '2027-01-31' }, 400)).chiTiet).toEqual(['Máy đang có hợp đồng thuê khác trùng thời gian (chưa ghi trả).']);
    const outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: await createProject(t.prisma, 'Dự án khác giả lập (máy thuê)') }]);
    await call('get', outsider, `/thue-may/${rental.id}`, undefined, 404);
  });

  it('bài 10: nhắc trước ngày trả và quá hạn trả; nằm không ≥ 3 ngày làm việc thì cảnh báo kèm tiền ước tính (chỉ người xem được đơn giá); ghi trả thì hết nhắc, máy "đã trả"', async () => {
    const soon = await rentedMachine();
    const soonRental = await call('post', equipmentDept, '/thue-may', { mayId: soon.id, duAnId: projectId, nhaCungCapId: supplierId, ngayNhan: '2026-11-16', ngayTraDuKien: '2026-12-03', donViTinh: 'NGAY' }, 201);
    await call('patch', director, `/thue-may/${soonRental.id}`, { donGia: '2000000' }, 200);
    const late = await rentedMachine();
    const lateRental = await call('post', equipmentDept, '/thue-may', { mayId: late.id, duAnId: projectId, nhaCungCapId: supplierId, ngayNhan: '2026-11-01', ngayTraDuKien: '2026-11-25', donViTinh: 'GIO' }, 201);
    // Máy "sắp trả" có giờ chạy thứ Sáu 20/11; máy "quá hạn" chạy hôm qua 27/11 (không nằm không).
    await approvedSheet(soon.id, '2026-11-20', 480);
    await approvedSheet(late.id, '2026-11-27', 480);

    const items = await board(director); // xếp theo hạn: nằm không (từ 21/11) trước, ngày trả (03/12) sau
    expect(items.filter((i) => i.id === soonRental.id).map((i) => [i.moTa, i.muc.kind])).toEqual([
      [`Máy thuê nằm không: máy thuê ${soon.ma} – Máy đào thuê giả lập không có giờ chạy đã duyệt 6 ngày làm việc liên tiếp (từ 21/11/2026), tiền thuê ước tính 12.000.000 đồng`, 'QUA_HAN'],
      [`Sắp đến ngày trả máy thuê ${soon.ma} – Máy đào thuê giả lập (dự kiến 03/12/2026)`, 'MOC'],
    ]);
    expect(items.filter((i) => i.id === lateRental.id).map((i) => [i.moTa, i.muc.kind])).toEqual([[`Quá ngày trả máy thuê ${late.ma} – Máy đào thuê giả lập (dự kiến 25/11/2026) mà chưa ghi trả máy`, 'QUA_HAN']]);
    // Chỉ huy trưởng thấy cảnh báo nằm không nhưng không thấy tiền; đội trưởng không nhận nhắc máy thuê.
    const chiefIdle = (await board(chief)).find((i) => i.id === soonRental.id && i.moTa.startsWith('Máy thuê nằm không'))!;
    expect(chiefIdle.moTa).not.toContain('đồng');
    expect((await board(foreman)).some((i) => i.id === soonRental.id)).toBe(false);
    // Ngày 24/11 mới 2 ngày làm việc: chưa cảnh báo.
    expect((await board(director, '2026-11-24')).some((i) => i.id === soonRental.id && i.moTa.startsWith('Máy thuê nằm không'))).toBe(false);
    expect((await call('get', director, `/thue-may/${soonRental.id}`, undefined, 200)).namKhong).toMatchObject({ canhBao: expect.any(Boolean) });

    await call('post', foreman, `/thue-may/${lateRental.id}/tra`, { ngayTra: '2026-11-27' }, 403);
    await call('post', equipmentDept, `/thue-may/${lateRental.id}/tra`, { ngayTra: '2026-10-01' }, 400);
    const returned = await call('post', equipmentDept, `/thue-may/${lateRental.id}/tra`, { ngayTra: '2026-11-27', ghiChu: 'Trả máy tại bãi (giả lập)' }, 201);
    expect(returned).toMatchObject({ trangThai: 'DA_TRA', ngayTraThucTe: '2026-11-27', conNgayDenHanTra: null });
    expect((await t.prisma.machine.findUniqueOrThrow({ where: { id: late.id } })).status).toBe('DA_TRA');
    expect((await board(director)).some((i) => i.id === lateRental.id)).toBe(false);
    await call('post', equipmentDept, `/thue-may/${lateRental.id}/tra`, { ngayTra: '2026-11-27' }, 409);
    await call('patch', equipmentDept, `/thue-may/${lateRental.id}`, { ngayTraDuKien: '2026-12-31' }, 409);
  });

  it('bài 10: hóa đơn thuê máy gắn hợp đồng thuê — giá trị theo chấm công áp mức tối thiểu 8 giờ/ngày cạnh số tiền hóa đơn; lệch thì cảnh báo, vẫn nhập được', async () => {
    const machine = await rentedMachine();
    const rental = await call('post', equipmentDept, '/thue-may', { mayId: machine.id, duAnId: projectId, nhaCungCapId: supplierId, ngayNhan: '2026-11-02', ngayTraDuKien: '2026-12-31', donViTinh: 'GIO', toiThieu: { soLuong: '8', theo: 'NGAY' } }, 201);
    await call('patch', accountant, `/thue-may/${rental.id}`, { donGia: '300000' }, 200);
    await approvedSheet(machine.id, '2026-11-02', 600); // 10 giờ
    await approvedSheet(machine.id, '2026-11-03', 240); // 4 giờ → tính tối thiểu 8
    const value = await call('get', accountant, `/thue-may/${rental.id}/doi-chieu?tuNgay=2026-11-02&denNgay=2026-11-03`, undefined, 200);
    expect(value).toMatchObject({ soLuongThucTe: '14.0000', soLuongTinhTien: '18.0000', giaTri: '5400000' });
    expect((await call('get', chief, `/thue-may/${rental.id}/doi-chieu?tuNgay=2026-11-02&denNgay=2026-11-03`, undefined, 200)).giaTri).toBeNull();

    // Đơn mua dịch vụ thuê máy (đề xuất → duyệt → đơn mua → duyệt).
    const material = (await call('post', supply, '/vat-tu', { ma: uniq('TMAY'), ten: 'Thuê máy đào (giờ) giả lập', donVi: 'giờ' }, 201)).id;
    const requisition = await call('post', chief, `/du-an/${projectId}/de-xuat-vat-tu`, { ngay: '2026-11-01', dong: [{ vatTuId: material, soLuong: '500' }] }, 201);
    await call('post', chief, `/de-xuat-vat-tu/${requisition.id}/gui`, {}, 201);
    await call('post', director, `/de-xuat-vat-tu/${requisition.id}/duyet`, {}, 201);
    const order = await call('post', supply, `/du-an/${projectId}/don-mua`, { ngay: '2026-11-01', nhaCungCapId: supplierId, dong: [{ dongDeXuatId: requisition.dong[0].id, soLuong: '500', donGia: '300000' }] }, 201);
    await call('post', supply, `/don-mua/${order.id}/trinh`, {}, 201);
    const po = await call('post', director, `/don-mua/${order.id}/duyet`, {}, 201);
    const invoice = (so: string, soLuong: string, extra: object = {}) => ({ donMuaId: po.id, so, kyHieu: 'GL/26T', ngay: '2026-11-05', dong: [{ dongDonMuaId: po.dong[0].id, soLuong, donGia: '300000' }], thueMayId: rental.id, kyThueTu: '2026-11-02', kyThueDen: '2026-11-03', ...extra });

    await call('post', accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoice(uniq('T'), '18', { kyThueTu: null }), 400);
    const matched = await call('post', accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoice(uniq('T'), '18'), 201);
    expect(matched.doiChieuThueMay).toMatchObject({ thueMayId: rental.id, soLuongThucTe: '14.0000', soLuongTinhTien: '18.0000', giaTriTheoChamCong: '5400000', lech: false });
    expect(matched.canhBao.some((w: string) => w.includes('chấm công'))).toBe(false);
    const over = await call('post', accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoice(uniq('T'), '20'), 201);
    expect(over.doiChieuThueMay).toMatchObject({ giaTriTheoChamCong: '5400000', lech: true });
    expect(over.canhBao).toContain('Số tiền hóa đơn trước thuế 6.000.000 đồng cao hơn giá trị theo chấm công 5.400.000 đồng (lệch 600.000 đồng). Chỉ cảnh báo, không chặn.');
    // Hợp đồng thuê của nhà cung cấp khác không gắn được.
    const other = (await createPartner(t.prisma, 'Đơn vị cho thuê khác giả lập', ['NHA_CUNG_CAP'])).id;
    const otherMachine = await rentedMachine();
    const otherRental = await call('post', equipmentDept, '/thue-may', { mayId: otherMachine.id, duAnId: projectId, nhaCungCapId: other, ngayNhan: '2026-11-02', ngayTraDuKien: '2026-12-31', donViTinh: 'CA' }, 201);
    await call('post', accountant, `/du-an/${projectId}/hoa-don-nha-cung-cap`, invoice(uniq('T'), '18', { thueMayId: otherRental.id }), 400);
  });
});

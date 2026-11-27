// M11-3 (docs/47 mục 4.6, 4.7): mốc hợp đồng, dòng gia hạn theo mốc, ngày mốc hiện hành theo ngày, số ngày chậm, sự kiện căn cứ gợi ý
// (lệnh dừng, sự việc, hỏi đáp), hạn thông báo, nhắc hạn loại THAY_DOI và MOC_HOP_DONG.
// Mục 7: bài 8 (PL-27), bài 9 (sự kiện căn cứ), bài 10 (PL-30). Mọi quy tắc pháp lý ở đây chỉ cảnh báo (CHUA-DOI-CHIEU).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, checkChangeRules, dayDiff, milestoneDateAt, milestoneDelayDays, noticeDueDate, stopOrderDays } from '../../app/server/src/changes/changes-calc.js';
import type { LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);

describe('M11-3: hàm thuần', () => {
  it('PL-27, M11 bài 8 (phần tính): hai lần gia hạn 20 và 15 ngày — ngày hiện hành đúng; truy tại ngày giữa hai quyết định ra ngày sau lần một; số ngày chậm đúng', () => {
    const extensions = [{ decisionDate: day('2026-10-10'), days: 20 }, { decisionDate: day('2026-11-10'), days: 15 }];
    const base = day('2027-01-31');
    expect(milestoneDateAt(base, extensions, day('2026-10-09'))).toEqual({ date: base, extendedDays: 0 });
    expect(milestoneDateAt(base, extensions, day('2026-10-10'))).toEqual({ date: day('2027-02-20'), extendedDays: 20 }); // đúng ngày quyết định là đã tính
    expect(milestoneDateAt(base, extensions, day('2026-10-20'))).toEqual({ date: day('2027-02-20'), extendedDays: 20 });
    expect(milestoneDateAt(base, extensions, day('2026-11-27'))).toEqual({ date: day('2027-03-07'), extendedDays: 35 }); // tháng 2/2027 có 28 ngày
    expect(milestoneDateAt(base, [...extensions, { decisionDate: day('2026-11-20'), days: -5 }], day('2026-11-27')).date).toEqual(day('2027-03-02')); // rút ngắn
    expect(milestoneDelayDays(day('2026-11-01'), null, day('2026-11-11'))).toBe(10); // chưa đạt: tính đến hôm nay
    expect(milestoneDelayDays(day('2026-11-01'), day('2026-11-05'), day('2026-11-30'))).toBe(4); // đã đạt: theo ngày thực tế
    expect(milestoneDelayDays(day('2026-11-01'), day('2026-10-28'), day('2026-11-30'))).toBe(0);
    expect(milestoneDelayDays(day('2026-11-01'), null, day('2026-10-20'))).toBe(0);
    expect(iso(addDays(day('2026-08-01'), 180))).toBe('2027-01-28');
    expect(dayDiff(day('2026-12-31'), day('2027-01-02'))).toBe(2);
  });

  it('M11 bài 9 (phần tính): lệnh dừng đã cho thi công lại tính đúng số ngày dừng; lệnh đang dừng tính đến hôm nay', () => {
    expect(stopOrderDays(new Date('2026-10-01T02:00:00.000Z'), new Date('2026-10-11T09:30:00.000Z'), day('2026-11-27'))).toBe(10);
    expect(stopOrderDays(new Date('2026-11-20T01:00:00.000Z'), null, day('2026-11-26'))).toBe(6);
    expect(stopOrderDays(new Date('2026-11-20T23:00:00.000Z'), new Date('2026-11-20T23:30:00.000Z'), day('2026-11-26'))).toBe(0);
  });

  it('PL-30, M11 bài 10 (phần tính): hạn thông báo = ngày sự việc + số ngày của hợp đồng; hợp đồng chưa khai thì không có hạn; quá hạn chỉ cảnh báo', () => {
    expect(noticeDueDate(day('2026-10-05'), 28)).toEqual(day('2026-11-02'));
    expect(noticeDueDate(day('2026-10-05'), null)).toBeNull();
    const rule: LegalRuleRow = {
      id: 'r', code: 'PL-30-HAN-THONG-BAO', version: 1, description: '', basisDocument: 'NĐ 210/2026', basisArticle: 'Điều 21', basisClause: null, effectiveFrom: day('2026-01-01'), effectiveTo: null,
      fundingSources: [], directions: [], workTypes: [], params: {}, action: 'CANH_BAO', legalStatus: 'CHUA_DOI_CHIEU', supersededAt: null,
    };
    const check = (notifiedDate: Date | null, today: string, dueDate: Date | null = day('2026-11-02')) => checkChangeRules([rule], { date: day(today), fundingSource: null }, { kind: 'DIEU_CHINH_GIA', lines: [], sourceCount: 0, notice: { dueDate, notifiedDate, today: day(today) } }).map((c) => [c.ruleCode, c.outcome]);
    expect(check(null, '2026-11-02')).toEqual([['PL-30-HAN-THONG-BAO', 'DAT']]); // đúng ngày hạn: chưa quá
    expect(check(null, '2026-11-03')).toEqual([['PL-30-HAN-THONG-BAO', 'CANH_BAO']]);
    expect(check(day('2026-10-30'), '2026-11-27')).toEqual([['PL-30-HAN-THONG-BAO', 'DAT']]);
    expect(check(day('2026-11-05'), '2026-11-27')).toEqual([['PL-30-HAN-THONG-BAO', 'CANH_BAO']]); // thông báo trễ
    expect(check(null, '2026-11-27', null)).toEqual([]); // hợp đồng chưa khai: không xét, không lấy số ngày từ quy định
  });
});

describe.skipIf(!hasDatabase)('M11-3: mốc hợp đồng, gia hạn, hạn thông báo (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let lineA: string;
  let completion: string;
  let rfiId: string;

  type Milestone = { id: string; ma: string; ngayGoc: string; ngayHienHanh: string; soNgayDaGiaHan: number; ngayThucTe: string | null; daDat: boolean; soNgayCham: number; giaHan: { so: string; soNgay: number; daTinh: boolean }[] };
  type Item = { loai: string; id: string; moTa: string; hetHan: string; muc: { kind: string; moc?: number; daysLeft: number }; khoa: string };
  const post = async (user: TestUser, url: string, body?: object, status = 201) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const get = async (user: TestUser, url: string) => (await api(t.app, user).get(url).expect(200)).body;
  const milestones = async (ngay?: string) => (await get(chief, `/hop-dong/${contractId}/moc${ngay ? `?ngay=${ngay}` : ''}`)).moc as Milestone[];
  const board = async (user: TestUser, ngay: string, loai: string) => (await get(user, `/nhac-han?ngay=${ngay}&duAnId=${projectId}&loai=${loai}`)).muc as Item[];
  const extension = (soNgay: number, canCu: object[] = []) => post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: `Gia hạn ${soNgay} ngày (giả lập)`, nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: '2026-10-05', giaHan: [{ mocId: completion, soNgay }], canCu });
  /** Trình → giám đốc dự án duyệt → gửi bên giao thầu. */
  const send = async (id: string) => {
    const submitted = await post(editor, `/thay-doi/${id}/trinh-duyet`);
    await post(director, `/thay-doi/${id}/duyet`);
    return { submitted, sent: await post(editor, `/thay-doi/${id}/gui`) };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (mốc, gia hạn)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (mốc, gia hạn)');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (mốc)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    // Thời hạn 180 ngày kể từ ngày hiệu lực 01/08/2026 → mốc hoàn thành tạo sẵn 28/01/2027.
    const main = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-MOC-01', ngayKy: '2026-07-25', ngayHieuLuc: '2026-08-01', thoiHanNgay: 180, benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH', thuTu: 1 }],
    });
    contractId = main.id;
    lineA = (await api(t.app, editor).post(`/phien-ban/${main.versions[0].id}/boq`, { phanId: main.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' }).expect(201)).body.lineKey as string;
    await activateViaApi(t.app, editor, director, main.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    rfiId = (await t.prisma.rfi.create({ data: { projectId, seq: 1, number: 'HD-0001', subject: 'Chờ bản vẽ điều chỉnh mố M1 (giả lập)', assigneeName: 'Tư vấn thiết kế giả lập', dueDate: day('2026-10-20'), scheduleImpact: true, costImpact: false } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('PL-27, M11 bài 8: hai lần gia hạn 20 và 15 ngày cho mốc hoàn thành → ngày hiện hành đúng; truy tại ngày giữa hai quyết định ra ngày sau lần một; số ngày chậm đúng; gia hạn không căn cứ thì cảnh báo', async () => {
    const initial = await milestones();
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({ ma: 'HT', ngayGoc: '2027-01-28T00:00:00.000Z', ngayHienHanh: '2027-01-28T00:00:00.000Z', soNgayDaGiaHan: 0, daDat: false, giaHan: [] });
    completion = initial[0].id;
    await api(t.app, outsider).get(`/hop-dong/${contractId}/moc`).expect(404);

    // Lần 1: 20 ngày, không gắn căn cứ → PL-27 cảnh báo (không chặn); chấp thuận nguyên ngày 10/10/2026.
    await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: 'Thiếu mốc', nguonGoc: 'KHAC', ngaySuViec: '2026-10-05', giaHan: [{ mocId: lineA, soNgay: 5 }] }, 400); // không phải mốc của hợp đồng
    await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', tieuDe: 'Sai loại', nguonGoc: 'KHAC', ngaySuViec: '2026-10-05', giaHan: [{ mocId: completion, soNgay: 5 }] }, 400);
    const empty = await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'GIA_HAN', tieuDe: 'Chưa có dòng gia hạn', nguonGoc: 'KHAC', ngaySuViec: '2026-10-05' });
    await post(editor, `/thay-doi/${empty.id}/trinh-duyet`, undefined, 400);
    const first = await extension(20);
    expect(first).toMatchObject({ so: expect.stringMatching(/^GH-\d{3}$/), soNgayDeNghi: 20, giaHan: [{ mocId: completion, maMoc: 'HT', soNgay: 20, soNgayChapThuan: null }] });
    const firstFlow = await send(first.id);
    expect(firstFlow.submitted.kiemTraPhapLy).toEqual([expect.objectContaining({ maQuyTac: 'PL-27-CAN-CU-GIA-HAN', ketQua: 'CANH_BAO', phienBanQuyTac: 1 })]);
    expect(firstFlow.submitted.canhBao.join(' ')).toContain('chưa gắn căn cứ');
    // Đã gửi mà chưa có quyết định: chưa tính vào ngày hiện hành.
    expect((await milestones())[0]).toMatchObject({ soNgayDaGiaHan: 0, giaHan: [] });
    expect(await post(editor, `/thay-doi/${first.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: '2026-10-10', soVanBan: 'QĐ-GH-01' })).toMatchObject({ trangThai: 'CHAP_THUAN', soNgayChapThuan: 20, giaHan: [{ soNgay: 20, soNgayChapThuan: 20 }] });

    // Lần 2: đề nghị 25 ngày, có căn cứ (phiếu hỏi đáp) → không cảnh báo; chấp thuận một phần 15 ngày, ngày 10/11/2026.
    const second = await extension(25, [{ loai: 'RFI', banGhiId: rfiId }]);
    const secondFlow = await send(second.id);
    expect(secondFlow.submitted.kiemTraPhapLy).toEqual([expect.objectContaining({ maQuyTac: 'PL-27-CAN-CU-GIA-HAN', ketQua: 'DAT' })]);
    const partial = { ketQua: 'CHAP_THUAN_MOT_PHAN', ngay: '2026-11-10', soVanBan: 'QĐ-GH-02' };
    await post(editor, `/thay-doi/${second.id}/ket-qua`, partial, 400); // phải ghi số ngày của từng mốc
    expect(await post(editor, `/thay-doi/${second.id}/ket-qua`, { ...partial, giaHan: [{ mocId: completion, soNgay: 15 }] })).toMatchObject({ trangThai: 'CHAP_THUAN_MOT_PHAN', soNgayDeNghi: 25, soNgayChapThuan: 15 });

    // Ngày hiện hành: 28/01/2027 + 35 ngày = 04/03/2027. Truy tại ngày giữa hai quyết định: + 20 ngày = 17/02/2027. Trước cả hai: ngày gốc.
    expect((await milestones('2026-11-27'))[0]).toMatchObject({ ngayHienHanh: '2027-03-04T00:00:00.000Z', soNgayDaGiaHan: 35 });
    expect((await milestones('2026-10-20'))[0]).toMatchObject({ ngayHienHanh: '2027-02-17T00:00:00.000Z', soNgayDaGiaHan: 20, giaHan: [{ so: first.so, soNgay: 20, daTinh: true }, { so: second.so, soNgay: 15, daTinh: false }] });
    expect((await milestones('2026-10-09'))[0]).toMatchObject({ ngayHienHanh: '2027-01-28T00:00:00.000Z', soNgayDaGiaHan: 0 });
    expect((await milestones())[0]).toMatchObject({ ngayHienHanh: '2027-03-04T00:00:00.000Z', soNgayDaGiaHan: 35 }); // hôm nay: sau cả hai quyết định
    // Gia hạn bị từ chối hoặc hủy không tính.
    const refused = await extension(40, [{ loai: 'RFI', banGhiId: rfiId }]);
    await post(editor, `/thay-doi/${refused.id}/trinh-duyet`);
    expect((await get(editor, `/thay-doi/${refused.id}`)).capDuyet).toHaveLength(2); // 40 ngày > 30: cần thêm ban giám đốc
    await post(editor, `/thay-doi/${refused.id}/huy`, { lyDo: 'Rút đề nghị (giả lập)' });
    expect((await milestones())[0].soNgayDaGiaHan).toBe(35);

    // Số ngày chậm: mốc trung gian 01/10/2026 chưa đạt, xem tại 11/10/2026 → chậm 10 ngày; ghi ngày thực tế 05/10/2026 → chậm 4 ngày.
    await post(chief, `/hop-dong/${contractId}/moc`, { ma: 'M1', ten: 'Xong mố M1', loai: 'TRUNG_GIAN', ngayGoc: '2026-10-01' }, 403);
    const mid = await post(editor, `/hop-dong/${contractId}/moc`, { ma: 'M1', ten: 'Xong mố M1', loai: 'TRUNG_GIAN', ngayGoc: '2026-10-01', thuTu: 1 });
    await post(editor, `/hop-dong/${contractId}/moc`, { ma: 'M1', ten: 'Trùng mã', loai: 'TRUNG_GIAN', ngayGoc: '2026-10-01' }, 409);
    expect((await milestones('2026-10-11')).map((m) => [m.ma, m.soNgayCham])).toEqual([['M1', 10], ['HT', 0]]);
    await post(director, `/moc/${mid.id}/thuc-te`, { ngay: '2026-10-05' }, 403); // ghi ngày thực tế: quyền ghi kết quả
    expect(await post(editor, `/moc/${mid.id}/thuc-te`, { ngay: '2026-10-05' })).toMatchObject({ daDat: true, ngayThucTe: '2026-10-05T00:00:00.000Z', soNgayCham: 4 });
    expect((await milestones())[0]).toMatchObject({ ma: 'M1', soNgayCham: 4 }); // đã đạt: không tăng theo ngày
    expect((await api(t.app, editor).put(`/moc/${mid.id}`, { ma: 'M1', ten: 'Xong mố M1 (sửa)', loai: 'TRUNG_GIAN', ngayGoc: '2026-10-03', thuTu: 1 }).expect(200)).body).toMatchObject({ ten: 'Xong mố M1 (sửa)', soNgayCham: 2 });
    // M11-6: tra một mốc theo mã (trung tâm nhắc hạn bấm sang thẻ Mốc của đúng hợp đồng); người của dự án khác không thấy.
    expect(await get(chief, `/moc/${mid.id}`)).toMatchObject({ id: mid.id, hopDongId: contractId, ma: 'M1', ten: 'Xong mố M1 (sửa)', soNgayCham: 2 });
    await api(t.app, outsider).get(`/moc/${mid.id}`).expect(404);
    await api(t.app, chief).get('/moc/khong-phai-ma').expect(404);
  });

  it('M11 bài 9: sự kiện căn cứ gợi ý — lệnh dừng đã cho thi công lại tính đúng số ngày dừng, lệnh đang dừng tính đến hôm nay; đầu mối chưa gắn vào thay đổi', async () => {
    const resumed = await t.prisma.stopWorkOrder.create({ data: { projectId, reason: 'Sạt taluy hố móng (giả lập)', status: 'DA_CHO_THI_CONG_LAI', issuedAt: new Date('2026-10-01T02:00:00.000Z'), resumedAt: new Date('2026-10-11T09:30:00.000Z') } });
    const running = await t.prisma.stopWorkOrder.create({ data: { projectId, reason: 'Chờ kiểm định cẩu (giả lập)', status: 'DANG_DUNG', issuedAt: new Date('2026-11-20T01:00:00.000Z') } });
    const at = await get(chief, `/hop-dong/${contractId}/thay-doi/su-kien-can-cu?ngay=2026-11-26`);
    expect(at.lenhDung.map((o: { banGhiId: string; soNgayDung: number; dangDung: boolean }) => [o.banGhiId, o.soNgayDung, o.dangDung])).toEqual([[resumed.id, 10, false], [running.id, 6, true]]);
    expect(at.tongNgayDungThamKhao).toBe(16);
    // Không ghi ngày: lệnh đang dừng tính đến hôm nay.
    const now = await get(chief, `/hop-dong/${contractId}/thay-doi/su-kien-can-cu`);
    const today = day(new Date().toISOString().slice(0, 10));
    expect(now.lenhDung[1].soNgayDung).toBe(dayDiff(day('2026-11-20'), today));
    expect(now.lenhDung[0].soNgayDung).toBe(10);
    expect(now.hoiDap).toEqual([expect.objectContaining({ banGhiId: rfiId, so: 'HD-0001' })]);
    expect(now).not.toHaveProperty('soNgayGiaHanDeXuat'); // chỉ liệt kê để tham khảo, không tự đề xuất số ngày gia hạn

    // Đầu mối chưa xử lý: phiếu hỏi đáp đã gắn vào một thay đổi (bài 8) nên không còn; hai lệnh dừng chưa gắn thì còn.
    const leads = await get(chief, `/du-an/${projectId}/thay-doi/dau-moi`);
    expect(leads.hoiDap).toEqual([]);
    expect(leads.lenhDung.map((o: { banGhiId: string }) => o.banGhiId)).toEqual([resumed.id, running.id]);
    const fresh = await t.prisma.rfi.create({ data: { projectId, seq: 2, number: 'HD-0002', subject: 'Đổi mác bê tông (giả lập)', assigneeName: 'Tư vấn giả lập', dueDate: day('2026-11-30'), costImpact: true } });
    const withStop = await extension(10, [{ loai: 'LENH_DUNG', banGhiId: resumed.id }]);
    const after = await get(chief, `/du-an/${projectId}/thay-doi/dau-moi`);
    expect(after.hoiDap).toEqual([expect.objectContaining({ banGhiId: fresh.id, anhHuongChiPhi: true, anhHuongTienDo: false })]);
    expect(after.lenhDung.map((o: { banGhiId: string }) => o.banGhiId)).toEqual([running.id]);
    // Thay đổi bị hủy thì đầu mối quay lại danh sách chưa xử lý.
    await post(editor, `/thay-doi/${withStop.id}/huy`, { lyDo: 'Lập nhầm (giả lập)' });
    expect((await get(chief, `/du-an/${projectId}/thay-doi/dau-moi`)).lenhDung).toHaveLength(2);
    await api(t.app, outsider).get(`/du-an/${projectId}/thay-doi/dau-moi`).expect(404);
  });

  it('PL-30, M11 bài 10: hợp đồng chưa khai thời hạn thông báo thì cảnh báo và không sinh nhắc; đã khai → nhắc đúng mốc, không nhắc trùng trong cùng mốc, quá hạn có nhãn nhưng không chặn gửi; nhắc chờ phản hồi và mốc hợp đồng', async () => {
    const change = await post(editor, `/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông (giả lập)', nguonGoc: 'CDT_YEU_CAU', ngaySuViec: '2026-10-05', dong: [{ dongBoqKey: lineA, khoiLuong: '4' }] });
    expect(change).toMatchObject({ hanThongBao: null, quaHanThongBao: false, hopDongChuaKhaiHanThongBao: true });
    expect(change.canhBao).toContain('Hợp đồng chưa khai thời hạn thông báo với bên giao thầu nên chưa tính được hạn thông báo.');
    const mine = (items: Item[]) => items.filter((i) => i.id === change.id);
    expect(mine(await board(editor, '2026-11-20', 'THAY_DOI'))).toEqual([]); // chưa khai: không sinh nhắc

    // Khai 28 ngày cho hợp đồng (quyền cấu hình ở dự án: giám đốc dự án) → hạn thông báo 02/11/2026, tính lại cho thay đổi đã có.
    await api(t.app, editor).put(`/hop-dong/${contractId}/cau-hinh-thay-doi`, { soNgayThongBao: 28 }).expect(403);
    await api(t.app, director).put(`/hop-dong/${contractId}/cau-hinh-thay-doi`, { soNgayThongBao: 0 }).expect(400);
    expect((await api(t.app, director).put(`/hop-dong/${contractId}/cau-hinh-thay-doi`, { soNgayThongBao: 28 }).expect(200)).body).toEqual({ hopDongId: contractId, soNgayThongBao: 28, thanhToanTruocPhuLuc: null });
    expect((await get(editor, `/hop-dong/${contractId}/moc`)).soNgayThongBao).toBe(28);
    const dated = await get(editor, `/thay-doi/${change.id}`);
    expect(dated).toMatchObject({ hanThongBao: '2026-11-02T00:00:00.000Z', quaHanThongBao: true, hopDongChuaKhaiHanThongBao: false }); // hôm nay đã qua 02/11/2026
    expect(dated.canhBao).toContain('Quá hạn thông báo với bên giao thầu mà chưa ghi đã thông báo.');

    // Mốc nhắc mặc định 7, 3, 1 ngày trước hạn.
    expect(mine(await board(editor, '2026-10-25', 'THAY_DOI'))).toEqual([]); // còn 8 ngày: chưa nhắc
    const [d6] = mine(await board(editor, '2026-10-27', 'THAY_DOI'));
    expect(d6).toMatchObject({ loai: 'THAY_DOI', hetHan: '2026-11-02T00:00:00.000Z', muc: { kind: 'MOC', moc: 7, daysLeft: 6 } });
    expect(d6.moTa).toContain(change.so);
    const [d5] = mine(await board(chief, '2026-10-28', 'THAY_DOI'));
    expect(d5.khoa).toBe(d6.khoa); // cùng mốc 7 ngày: cùng khóa, không nhắc trùng
    const [d2] = mine(await board(editor, '2026-10-31', 'THAY_DOI'));
    expect(d2.muc).toMatchObject({ kind: 'MOC', moc: 3, daysLeft: 2 });
    expect(d2.khoa).not.toBe(d6.khoa);
    const [late] = mine(await board(editor, '2026-11-05', 'THAY_DOI'));
    expect(late.muc).toMatchObject({ kind: 'QUA_HAN', daysLeft: -3 });
    expect(mine(await board(outsider, '2026-11-05', 'THAY_DOI'))).toEqual([]);

    // Quá hạn thông báo KHÔNG chặn trình, duyệt, gửi; kết quả kiểm tra PL-30 lưu lại là cảnh báo.
    const { submitted, sent } = await send(change.id);
    expect(sent).toMatchObject({ trangThai: 'DA_GUI', quaHanThongBao: true });
    expect(submitted.kiemTraPhapLy).toEqual(expect.arrayContaining([expect.objectContaining({ maQuyTac: 'PL-30-HAN-THONG-BAO', ketQua: 'CANH_BAO', phienBanQuyTac: 1 })]));
    const saved = await t.prisma.legalCheckResult.findMany({ where: { entityType: 'ContractChange', entityId: change.id, ruleCode: 'PL-30-HAN-THONG-BAO' } });
    expect(saved.map((r) => r.outcome)).toEqual(['CANH_BAO', 'CANH_BAO']); // lúc trình và lúc gửi
    // Đã gửi quá số ngày chờ phản hồi (mặc định 30) mà chưa có quyết định → nhắc; trước đó thì chưa.
    const today = day(new Date().toISOString().slice(0, 10));
    const waiting = (items: Item[]) => mine(items).filter((i) => i.moTa.includes('chưa có quyết định'));
    expect(waiting(await board(editor, iso(addDays(today, 30)), 'THAY_DOI'))).toEqual([]);
    const [overdue] = waiting(await board(editor, iso(addDays(today, 31)), 'THAY_DOI'));
    expect(overdue.muc).toMatchObject({ kind: 'QUA_HAN', daysLeft: -1 });
    expect(mine(await board(editor, iso(addDays(today, 31)), 'THAY_DOI')).map((i) => i.khoa)).toHaveLength(2); // hai mục của cùng thay đổi có khóa riêng
    expect(new Set(mine(await board(editor, iso(addDays(today, 31)), 'THAY_DOI')).map((i) => i.khoa)).size).toBe(2);
    // Ghi đã thông báo → hết nhắc hạn thông báo, hết nhãn quá hạn.
    expect(await post(editor, `/thay-doi/${change.id}/da-thong-bao`, { ngay: '2026-10-30', vanBan: 'CV-GL-TB-01' })).toMatchObject({ quaHanThongBao: false, ngayThongBao: '2026-10-30T00:00:00.000Z' });
    expect(mine(await board(editor, '2026-11-05', 'THAY_DOI'))).toEqual([]);
    // Có quyết định → hết nhắc chờ phản hồi.
    await post(editor, `/thay-doi/${change.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: iso(today), soVanBan: 'QĐ-GL-31' });
    expect(mine(await board(editor, iso(addDays(today, 31)), 'THAY_DOI'))).toEqual([]);
    // Thay đổi lập sau khi hợp đồng đã khai: có hạn ngay.
    expect(await post(chief, `/hop-dong/${contractId}/thay-doi`, { loai: 'PHAT_SINH', tieuDe: 'Đề xuất từ công trường (giả lập)', nguonGoc: 'DIEU_KIEN_HIEN_TRUONG', ngaySuViec: iso(today) })).toMatchObject({ hanThongBao: addDays(today, 28).toISOString(), quaHanThongBao: false });

    // Mốc hợp đồng chưa đạt: mốc hoàn thành hiện hành 04/03/2027 → nhắc theo mốc chung 30, 15, 7 ngày; mốc M1 đã đạt thì không nhắc.
    expect(await board(chief, '2027-01-20', 'MOC_HOP_DONG')).toEqual([]); // còn 43 ngày
    const [soon] = await board(chief, '2027-02-22', 'MOC_HOP_DONG');
    expect(soon).toMatchObject({ loai: 'MOC_HOP_DONG', id: completion, hetHan: '2027-03-04T00:00:00.000Z', muc: { kind: 'MOC', moc: 15, daysLeft: 10 } });
    expect(soon.moTa).toContain('đã gia hạn 35 ngày');
    expect((await board(chief, '2027-03-10', 'MOC_HOP_DONG')).map((i) => [i.id, i.muc.kind])).toEqual([[completion, 'QUA_HAN']]);
    expect((await get(chief, `/nhac-han?ngay=2027-03-10&duAnId=${projectId}`)).cacLoai).toEqual(expect.arrayContaining(['THAY_DOI', 'MOC_HOP_DONG']));
  });
});

// M20-6d (docs/53 mục 3.3, 4.6; kiểm thử M20 số 10 phần chỉ tiêu M18 theo người): nhắc quá hạn bước đánh giá KPI cá nhân (loại CONG_VIEC,
// không tự chuyển bước, khóa chống trùng theo ngày), bảng so sánh điểm cá nhân với điểm đơn vị, ba chỉ tiêu M18 lọc theo người lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { kpiReviewReminders } from '../../app/server/src/kpi/kpi-review.js';
import { workReminders } from '../../app/server/src/work/work-reminders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('M20-6d: nhắc quá hạn bước, so sánh với đơn vị, chỉ tiêu M18 theo người (PostgreSQL)', () => {
  let t: TestApp;
  let staff: TestUser;
  let mid: TestUser;
  let head: TestUser;
  let peer: TestUser;
  let hr: TestUser;
  let other: TestUser;
  let projectId: string;
  const ids: Record<string, string> = {};
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const band = (nguong: number | string, diem: string) => ({ nguong: String(nguong), diem });
  const PERIOD = { loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31' };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  type LineView = { id: string; maChiTieu: string; giaTri: string | null };
  const lineOf = (card: { dong: LineView[] }, code: string) => card.dong.find((l) => l.maChiTieu === code)!;
  const remindersOf = async (user: TestUser, at: string) => kpiReviewReminders(t.prisma, (await loadUserContext(t.prisma, user.id))!, new Date(at));

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } }); // mặc định: có tự đánh giá; hạn 5, 10, 15 ngày sau cuối kỳ
    [staff, mid, peer, other] = await Promise.all([createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, []), createUser(t.prisma, [])]);
    head = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('PHG'), name: 'Phòng so sánh giả lập', type: 'PHONG', validFrom: day('2026-01-01') } });
    ids.unit = unit.id;
    const emp = (userId: string, extra: object = {}) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên giả lập 6d', orgUnitId: unit.id, userId, ...extra } });
    ids.headEmp = (await emp(head.id)).id;
    await t.prisma.orgUnit.update({ where: { id: unit.id }, data: { headEmployeeId: ids.headEmp } });
    ids.midEmp = (await emp(mid.id)).id;
    ids.staffEmp = (await emp(staff.id, { managerId: ids.midEmp })).id;
    ids.peerEmp = (await emp(peer.id)).id;

    // Số liệu gốc cho ba chỉ tiêu theo người (staff là người lập; một bản ghi của người khác để kiểm lọc theo người).
    projectId = await createProject(t.prisma, 'Dự án KPI cá nhân 6d giả lập');
    const diary = (authorId: string, date: string, status: 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN', submittedAt: string | null, confirmedAt: string | null) =>
      t.prisma.siteDiary.create({ data: { projectId, date: day(date), shift: 'CA_NGAY', authorId, status, syncKey: uniq('nk-6d'), submittedAt: submittedAt ? new Date(submittedAt) : null, confirmedAt: confirmedAt ? new Date(confirmedAt) : null } });
    ids.diaryOk = (await diary(staff.id, '2026-10-03', 'DA_XAC_NHAN', '2026-10-03T10:00:00Z', '2026-10-04T02:00:00Z')).id;
    ids.diaryLate = (await diary(staff.id, '2026-10-06', 'CHO_XAC_NHAN', '2026-10-06T10:00:00Z', null)).id;
    await diary(staff.id, '2026-10-08', 'NHAP', null, null); // nháp: không tính
    await diary(staff.id, '2026-11-02', 'DA_XAC_NHAN', '2026-11-02T10:00:00Z', '2026-11-02T12:00:00Z'); // ngoài kỳ
    await diary(other.id, '2026-10-09', 'CHO_XAC_NHAN', '2026-10-09T10:00:00Z', null); // người khác lập

    const issue = (seq: number, createdById: string, due: string, status: 'MO' | 'DONG' | 'HUY', closedAt: string | null) =>
      t.prisma.siteIssue.create({ data: { projectId, seq, number: `TT6D-${seq}`, kind: 'CHAT_LUONG', severity: 'NHE', title: `Tồn tại giả lập ${seq}`, location: 'Km 2', responsibleName: 'Tổ giả lập', dueDate: day(due), status, closedAt: closedAt ? new Date(closedAt) : null, createdById } });
    ids.issueOk = (await issue(1, staff.id, '2026-10-10', 'DONG', '2026-10-10T16:30:00Z')).id; // 23:30 giờ Việt Nam ngày hạn: vẫn đúng hạn
    ids.issueLate = (await issue(2, staff.id, '2026-10-12', 'DONG', '2026-10-12T17:30:00Z')).id; // 00:30 ngày 13/10 giờ Việt Nam: trễ
    await issue(3, staff.id, '2026-10-14', 'HUY', null);
    await issue(4, other.id, '2026-10-15', 'MO', null);

    const sub = await t.prisma.submittal.create({ data: { projectId, seq: 1, number: 'DT6D-1', kind: 'VAT_LIEU', title: 'Đề trình giả lập 6d', recipientName: 'Tư vấn giả lập', status: 'CHAP_THUAN' } });
    ids.submittal = sub.id;
    await t.prisma.submittalRound.create({ data: { projectId, submittalId: sub.id, round: 1, content: 'Nội dung giả lập', dueDate: day('2026-10-09'), result: 'CHAP_THUAN', respondedAt: new Date('2026-10-11T03:00:00Z'), submittedById: staff.id } });
    await t.prisma.submittalRound.create({ data: { projectId, submittalId: sub.id, round: 2, content: 'Nội dung giả lập', dueDate: day('2026-10-20'), result: 'CHAP_THUAN', respondedAt: new Date('2026-10-19T03:00:00Z'), submittedById: other.id } });
    const rfi = await t.prisma.rfi.create({ data: { projectId, seq: 1, number: 'HD6D-1', subject: 'Hỏi đáp giả lập 6d', assigneeName: 'Tư vấn giả lập', dueDate: day('2026-10-20'), status: 'DA_TRA_LOI', createdById: staff.id } });
    ids.rfi = rfi.id;
    await t.prisma.rfiEntry.create({ data: { projectId, rfiId: rfi.id, kind: 'TRA_LOI', content: 'Trả lời giả lập', createdAt: new Date('2026-10-19T03:00:00Z') } });
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    await t?.close();
  });

  it('kiểm thử M20 số 10 (phần chỉ tiêu M18 theo người): NHAT_KY, TON_TAI, DE_TRINH chỉ đếm bản ghi người này lập, khớp số tính tay, bấm ra đúng bản ghi', async () => {
    const created = await post(hr, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: ids.staffEmp, ...PERIOD });
    ids.card = created.id;
    const card = await put(head, `/chi-tieu/bo/${ids.card}/dong`, { dong: [
      { maChiTieu: 'NHAT_KY_DUNG_HAN_CA_NHAN', trongSoPhanVan: 4000, bac: [band(10000, '10'), band(0, '5')] },
      { maChiTieu: 'TON_TAI_DONG_DUNG_HAN_CA_NHAN', trongSoPhanVan: 3000, bac: [band(10000, '10'), band(0, '5')] },
      { maChiTieu: 'DE_TRINH_DUNG_HAN_CA_NHAN', trongSoPhanVan: 3000, bac: [band(10000, '10'), band(0, '5')] },
    ] });
    expect(lineOf(card, 'NHAT_KY_DUNG_HAN_CA_NHAN').giaTri).toBe('5000'); // 1/2 nhật ký đã gửi của staff (không tính nháp, ngoài kỳ, người khác)
    expect(lineOf(card, 'TON_TAI_DONG_DUNG_HAN_CA_NHAN').giaTri).toBe('5000'); // 1/2 (không tính đã hủy, tồn tại người khác mở)
    expect(lineOf(card, 'DE_TRINH_DUNG_HAN_CA_NHAN').giaTri).toBe('5000'); // lượt 1 trễ, hỏi đáp đúng hạn; lượt 2 do người khác trình
    const recs = async (code: string) => (await get(head, `/chi-tieu/bo/${ids.card}/dong/${lineOf(card, code).id}/ban-ghi`)).banGhi as { id: string; dat: boolean }[];
    expect((await recs('NHAT_KY_DUNG_HAN_CA_NHAN')).map((r) => [r.id, r.dat])).toEqual([[ids.diaryOk, true], [ids.diaryLate, false]]);
    expect((await recs('TON_TAI_DONG_DUNG_HAN_CA_NHAN')).map((r) => [r.id, r.dat])).toEqual([[ids.issueOk, true], [ids.issueLate, false]]);
    expect((await recs('DE_TRINH_DUNG_HAN_CA_NHAN')).map((r) => [r.id, r.dat])).toEqual([[ids.submittal, false], [ids.rfi, true]]);
    // Thư viện chỉ tiêu: ba chỉ tiêu mới chỉ áp cho cá nhân.
    const lib = await get(hr, '/chi-tieu/thu-vien');
    for (const code of ['NHAT_KY_DUNG_HAN_CA_NHAN', 'TON_TAI_DONG_DUNG_HAN_CA_NHAN', 'DE_TRINH_DUNG_HAN_CA_NHAN']) {
      expect(lib.chiTieu.find((k: { ma: string }) => k.ma === code)).toMatchObject({ apDung: ['CA_NHAN'], nguon: 'TU_DONG' });
    }
  });

  it('nhắc CONG_VIEC khi quá hạn bước: đúng người của bước, mỗi ngày một khóa, không tự chuyển bước, không tự chấm', async () => {
    await post(head, `/chi-tieu/bo/${ids.card}/theo-doi`);
    const closed = await post(head, `/chi-tieu/bo/${ids.card}/chot`);
    expect(closed).toMatchObject({ trangThai: 'CHO_DUYET', buocDangCho: 'TU_DANH_GIA' });

    // Hạn tự đánh giá: hết ngày 05/11 giờ Việt Nam. Trước hạn: không nhắc ai.
    expect(await remindersOf(staff, '2026-11-05T16:00:00Z')).toEqual([]);
    const late = await remindersOf(staff, '2026-11-06T02:00:00Z');
    expect(late).toEqual([expect.objectContaining({ loai: 'CONG_VIEC', id: ids.card, khoaId: `kpi:${ids.card}:v1:TU_DANH_GIA:2026-11-06`, duAnId: null, muc: expect.objectContaining({ kind: 'QUA_HAN' }) })]);
    expect(late[0]!.moTa).toContain('Nhân viên tự đánh giá');
    // Gọi lại trong cùng ngày: cùng khóa (trung tâm nhắc chống trùng theo khóa); ngày sau: khóa mới.
    expect((await remindersOf(staff, '2026-11-06T09:00:00Z')).map((r) => r.khoaId)).toEqual([late[0]!.khoaId]);
    expect((await remindersOf(staff, '2026-11-07T02:00:00Z')).map((r) => r.khoaId)).toEqual([`kpi:${ids.card}:v1:TU_DANH_GIA:2026-11-07`]);
    // Quản lý, trưởng đơn vị, đồng nghiệp: chưa đến lượt nên không nhắc.
    for (const u of [mid, head, peer]) expect(await remindersOf(u, '2026-11-06T02:00:00Z')).toEqual([]);
    // Đi qua trung tâm nhắc của M20 (workReminders) cùng loại CONG_VIEC.
    const viaWork = await workReminders(t.prisma, (await loadUserContext(t.prisma, staff.id))!, new Date('2026-11-06T02:00:00Z'));
    expect(viaWork.filter((r) => r.khoaId.startsWith(`kpi:${ids.card}:`))).toHaveLength(1);
    // Nhắc không tự chuyển bước, không tự chấm.
    expect(await t.prisma.kpiPersonalReview.count({ where: { scorecardId: ids.card } })).toBe(0);
    expect((await get(head, `/chi-tieu/bo/${ids.card}`)).buocDangCho).toBe('TU_DANH_GIA');

    // Nhân viên tự đánh giá → bước quản lý. Hạn quản lý hết ngày 10/11: sau hạn nhắc quản lý trực tiếp (và người được chỉ định thay).
    await post(staff, `/chi-tieu/bo/${ids.card}/tu-danh-gia`, { nhanXet: 'Tự đánh giá giả lập' });
    expect(await remindersOf(staff, '2026-11-11T02:00:00Z')).toEqual([]);
    expect(await remindersOf(mid, '2026-11-10T09:00:00Z')).toEqual([]);
    expect((await remindersOf(mid, '2026-11-11T02:00:00Z')).map((r) => r.khoaId)).toEqual([`kpi:${ids.card}:v1:QUAN_LY_DANH_GIA:2026-11-11`]);
    await post(hr, `/chi-tieu/bo/${ids.card}/chi-dinh-quan-ly`, { nguoiId: peer.id, lyDo: 'Quản lý trực tiếp đi công tác dài ngày' });
    expect((await remindersOf(peer, '2026-11-11T02:00:00Z')).map((r) => r.khoaId)).toEqual([`kpi:${ids.card}:v1:QUAN_LY_DANH_GIA:2026-11-11`]);

    // Quản lý đánh giá → bước duyệt, người duyệt theo quy tắc là trưởng đơn vị; hạn duyệt hết ngày 15/11.
    await post(mid, `/chi-tieu/bo/${ids.card}/quan-ly-danh-gia`, { nhanXet: 'Quản lý đánh giá giả lập' });
    expect(await remindersOf(mid, '2026-11-16T02:00:00Z')).toEqual([]);
    expect(await remindersOf(head, '2026-11-15T16:00:00Z')).toEqual([]);
    expect((await remindersOf(head, '2026-11-16T02:00:00Z')).map((r) => r.khoaId)).toEqual([`kpi:${ids.card}:v1:DUYET:2026-11-16`]);
    // Tài khoản không liên quan không nhận gì.
    expect(await remindersOf(other, '2026-11-16T02:00:00Z')).toEqual([]);
  });

  it('bảng so sánh điểm cá nhân trong đơn vị với điểm bộ của đơn vị: chỉ điểm đã chốt, theo quyền xem, ghi nhật ký khi xem bộ người khác', async () => {
    const url = `/chi-tieu/ca-nhan/so-sanh?donViId=${ids.unit}&tuNgay=2026-10-01&denNgay=2026-10-31`;
    await get(head, `/chi-tieu/ca-nhan/so-sanh?donViId=${ids.unit}`, 400);
    // Bộ của đồng nghiệp: chưa chốt — có dòng nhưng chưa có điểm.
    await post(hr, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: ids.peerEmp, ...PERIOD });

    const noUnit = await get(head, url);
    expect(noUnit.donVi).toMatchObject({ boId: null, tongDiem: null, ghiChu: expect.stringContaining('chưa có bộ chỉ tiêu') });

    // Bộ đơn vị đã chốt (giả lập trực tiếp): điểm 6.
    ids.unitCard = (await t.prisma.kpiScorecard.create({ data: { objectKind: 'DON_VI', orgUnitId: ids.unit, periodKind: 'THANG', fromDate: day('2026-10-01'), toDate: day('2026-10-31'), status: 'CHO_DUYET', totalScore: '6.0000' } })).id;
    const before = await t.prisma.accessLog.count({ where: { userId: head.id, path: 'chi-tieu/ca-nhan/so-sanh' } });
    const view = await get(head, url);
    expect(view.donVi).toMatchObject({ id: ids.unit, boId: ids.unitCard, tongDiem: '6.0000', ghiChu: null });
    const staffRow = view.dong.find((r: { nhanVienId: string }) => r.nhanVienId === ids.staffEmp);
    const peerRow = view.dong.find((r: { nhanVienId: string }) => r.nhanVienId === ids.peerEmp);
    expect(staffRow).toMatchObject({ boId: ids.card, trangThai: 'CHO_DUYET', tongDiem: '5.0000', chenhLechVoiDonVi: '-1.0000' });
    expect(peerRow).toMatchObject({ trangThai: 'NHAP', tongDiem: null, chenhLechVoiDonVi: null });
    expect(view.quyChe.chiDeThamKhao).toBe(true);
    expect(await t.prisma.accessLog.count({ where: { userId: head.id, path: 'chi-tieu/ca-nhan/so-sanh', category: 'HO_SO_NHAN_SU' } })).toBe(before + 1);

    // Nhân viên chỉ thấy dòng của mình (vẫn thấy điểm đơn vị của đơn vị mình); không ghi nhật ký vì chỉ xem bộ của mình.
    const mine = await get(staff, url);
    expect(mine.dong.map((r: { nhanVienId: string }) => r.nhanVienId)).toEqual([ids.staffEmp]);
    expect(mine.donVi.tongDiem).toBe('6.0000');
    expect(await t.prisma.accessLog.count({ where: { userId: staff.id, path: 'chi-tieu/ca-nhan/so-sanh' } })).toBe(0);
    // Người ngoài đơn vị: không thấy bộ cá nhân nào, không xem được bộ đơn vị.
    const outside = await get(other, url);
    expect(outside.dong).toEqual([]);
    expect(outside.donVi).toMatchObject({ boId: null, tongDiem: null, ghiChu: expect.stringContaining('không có quyền') });
  });
});

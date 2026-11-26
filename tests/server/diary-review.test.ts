// M2-2 (docs/41): xác nhận, đính chính, sự việc, lệnh dừng thi công (PL-08), lũy kế khối lượng, nhắc xác nhận.
// Mục 6: bài 3 (đính chính nhật ký đã xác nhận giữ nguyên bản cũ, bản mới cần xác nhận lại),
//        bài 4 (người lập không tự xác nhận), bài 5 (lũy kế vượt khối lượng hợp đồng thì cảnh báo, vẫn lưu được),
//        bài 6 (PL-08: sự việc an toàn mức nặng tạo lệnh dừng; chưa có điều kiện thi công lại thì hạng mục hiện trạng thái dừng).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  confirmationDueDate, cumulativeRows, overContractWarnings, requiresStopOrder, statusAfterDecisions, stoppedNodes,
} from '../../app/server/src/diary/diary-progress.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const Q = 10_000n; // 1 đơn vị khối lượng

describe('M2-2: hàm thuần', () => {
  it('M2 bài 4 (phần quy tắc): một từ chối là từ chối; đủ vai trò bắt buộc mới thành đã xác nhận', () => {
    expect(statusAfterDecisions(['CHI_HUY_TRUONG'], [])).toBe('CHO_XAC_NHAN');
    expect(statusAfterDecisions(['CHI_HUY_TRUONG'], [{ role: 'CHI_HUY_TRUONG', decision: 'XAC_NHAN' }])).toBe('DA_XAC_NHAN');
    expect(statusAfterDecisions(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], [{ role: 'CHI_HUY_TRUONG', decision: 'XAC_NHAN' }])).toBe('CHO_XAC_NHAN');
    expect(statusAfterDecisions(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], [{ role: 'CHI_HUY_TRUONG', decision: 'XAC_NHAN' }, { role: 'TU_VAN_GIAM_SAT', decision: 'TU_CHOI' }])).toBe('TU_CHOI');
    // Cấu hình rỗng thì dùng mặc định: chỉ huy trưởng.
    expect(statusAfterDecisions([], [{ role: 'TU_VAN_GIAM_SAT', decision: 'XAC_NHAN' }])).toBe('CHO_XAC_NHAN');
  });

  it('M2 bài 5 (phần tính): lũy kế theo dòng BOQ bằng số nguyên, vượt thì có lời cảnh báo', () => {
    const contract = [{ lineKey: 'a', quantity: 800n * Q, description: 'Bê tông thân trụ' }, { lineKey: 'b', quantity: 50n * Q, description: 'Cốt thép' }];
    const rows = cumulativeRows(contract, [{ lineKey: 'a', quantity: 500n * Q }, { lineKey: 'a', quantity: 3_005_000n }, { lineKey: 'x', quantity: Q }]);
    expect(rows).toEqual([
      { lineKey: 'a', contractQuantity: 800n * Q, cumulative: 8_005_000n, remaining: -5_000n, over: true },
      { lineKey: 'b', contractQuantity: 50n * Q, cumulative: 0n, remaining: 50n * Q, over: false },
    ]);
    expect(overContractWarnings(contract, [{ lineKey: 'a', quantity: 790n * Q }], [{ lineKey: 'a', quantity: 10n * Q }])).toEqual([]);
    expect(overContractWarnings(contract, [{ lineKey: 'a', quantity: 790n * Q }], [{ lineKey: 'a', quantity: 100_001n }])).toEqual([
      'Dòng BOQ "Bê tông thân trụ": lũy kế 800.0001 vượt khối lượng hợp đồng 800.0000 (có thể là phát sinh, cần xem xét).',
    ]);
    // Dòng nhật ký không đụng tới thì không cảnh báo dù trước đó đã vượt.
    expect(overContractWarnings(contract, [{ lineKey: 'b', quantity: 60n * Q }], [{ lineKey: 'a', quantity: Q }])).toEqual([]);
  });

  it('PL-08: lệnh dừng áp cho hạng mục và các hạng mục con; lệnh không gắn hạng mục dừng toàn dự án', () => {
    const nodes = [{ id: 'cau', parentId: null }, { id: 't2', parentId: 'cau' }, { id: 't2-than', parentId: 't2' }, { id: 't3', parentId: 'cau' }];
    expect([...stoppedNodes(nodes, [{ id: 'L1', wbsNodeId: 't2' }])]).toEqual([['t2', 'L1'], ['t2-than', 'L1']]);
    expect(stoppedNodes(nodes, []).size).toBe(0);
    const all = stoppedNodes(nodes, [{ id: 'L1', wbsNodeId: 't2' }, { id: 'L0', wbsNodeId: null }]);
    expect(all.size).toBe(4);
    expect(all.get('t2-than')).toBe('L1');
    expect(all.get('t3')).toBe('L0');
    expect(requiresStopOrder({ type: 'AN_TOAN', severity: 'NANG' })).toBe(true);
    expect(requiresStopOrder({ type: 'AN_TOAN', severity: 'TRUNG_BINH' })).toBe(false);
    expect(requiresStopOrder({ type: 'CHAT_LUONG', severity: 'NANG' })).toBe(false);
  });

  it('M2: nhật ký gửi quá số ngày cấu hình (mặc định 3) chưa xác nhận thì đến hạn nhắc', () => {
    const sent = new Date('2026-10-01T15:30:00.000Z');
    expect(confirmationDueDate(sent, d('2026-10-04'))).toBeNull();
    expect(confirmationDueDate(sent, d('2026-10-05'))).toEqual(d('2026-10-04'));
    expect(confirmationDueDate(sent, d('2026-10-03'), 1)).toEqual(d('2026-10-02'));
  });
});

describe.skipIf(!hasDatabase)('M2-2: xác nhận, đính chính, lệnh dừng, lũy kế (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let chief: TestUser;
  let both: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let lineA: string;
  let lineB: string;
  let wbsT2: string;
  let wbsT2Body: string;
  let wbsT3: string;

  const diaryBody = (ngay: string, extra: Record<string, unknown> = {}) => ({
    khoaDongBo: randomUUID(),
    ngay,
    ca: 'CA_NGAY',
    hopDongId: contractId,
    thoiTiet: { sang: 'Nắng' },
    congViec: [{ viTri: 'Trụ T3', moTa: 'Gia công cốt thép' }],
    nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }],
    thietBi: [{ ten: 'Cẩu 25 tấn', soLuong: '1' }],
    ...extra,
  });
  const work = (lineKey: string, khoiLuong: string, hangMucId?: string) => [{ dongBoqKey: lineKey, hangMucId, viTri: 'Trụ', moTa: 'Đổ bê tông', khoiLuong, donVi: 'm3' }];

  /** Lập và gửi xác nhận một nhật ký; trả kết quả của lần gửi. */
  async function submitDiary(user: TestUser, ngay: string, extra: Record<string, unknown> = {}) {
    const created = await api(t.app, user).post(`/du-an/${projectId}/nhat-ky`, diaryBody(ngay, extra)).expect(201);
    return (await api(t.app, user).post(`/nhat-ky/${created.body.id}/gui-xac-nhan`).expect(201)).body;
  }
  const cumulativeOf = async (lineKey: string) =>
    (await api(t.app, chief).get(`/hop-dong/${contractId}/nhat-ky/luy-ke?denNgay=2026-10-31`).expect(200)).body.dong.find((r: { lineKey: string }) => r.lineKey === lineKey);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (xác nhận nhật ký)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (xác nhận nhật ký)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    both = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }, { role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (xác nhận nhật ký)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-NK-02', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    const addLine = async (noiDung: string, khoiLuong: string) =>
      (await api(t.app, editor).post(`/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung, donVi: 'm3', khoiLuong, donGia: '2500000' }).expect(201)).body.lineKey as string;
    lineA = await addLine('Bê tông thân trụ C30', '800');
    lineB = await addLine('Bê tông bệ trụ C25', '300');
    await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });

    const cau = await t.prisma.wbsNode.create({ data: { projectId, code: 'CAU', name: 'Cầu giả lập', kind: 'CAU' } });
    wbsT2 = (await t.prisma.wbsNode.create({ data: { projectId, parentId: cau.id, code: 'T2', name: 'Trụ T2', kind: 'TRU' } })).id;
    wbsT2Body = (await t.prisma.wbsNode.create({ data: { projectId, parentId: wbsT2, code: 'THAN', name: 'Thân trụ T2', kind: 'CAU_KIEN' } })).id;
    wbsT3 = (await t.prisma.wbsNode.create({ data: { projectId, parentId: cau.id, code: 'T3', name: 'Trụ T3', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M2 bài 4: người lập không tự xác nhận; người không có quyền không xác nhận được; chỉ huy trưởng xác nhận một lần', async () => {
    const mine = await submitDiary(both, '2026-10-01');
    expect(mine).toMatchObject({ status: 'CHO_XAC_NHAN', round: 1 });
    const self = await api(t.app, both).post(`/nhat-ky/${mine.id}/xac-nhan`).expect(403);
    expect(self.body.message).toBe('Người lập không được tự xác nhận nhật ký của mình (IAM-02).');
    await api(t.app, both).post(`/nhat-ky/${mine.id}/tu-choi`, { yKien: 'Tự từ chối' }).expect(403);
    await api(t.app, engineer).post(`/nhat-ky/${mine.id}/xac-nhan`).expect(403);
    await api(t.app, outsider).post(`/nhat-ky/${mine.id}/xac-nhan`).expect(404);
    expect((await api(t.app, chief).get(`/nhat-ky/${mine.id}`).expect(200)).body.conThieuXacNhan).toEqual(['CHI_HUY_TRUONG']);

    const ok = await api(t.app, chief).post(`/nhat-ky/${mine.id}/xac-nhan`, { yKien: 'Đúng thực tế hiện trường' }).expect(201);
    expect(ok.body.status).toBe('DA_XAC_NHAN');
    expect(ok.body.confirmedAt).not.toBeNull();
    expect(ok.body.confirmations).toHaveLength(1);
    expect(ok.body.confirmations[0]).toMatchObject({ role: 'CHI_HUY_TRUONG', decision: 'XAC_NHAN', comment: 'Đúng thực tế hiện trường', userId: chief.id, round: 1 });
    await api(t.app, chief).post(`/nhat-ky/${mine.id}/xac-nhan`).expect(409);
    // Đã xác nhận thì không sửa đè.
    const edit = await api(t.app, both).put(`/nhat-ky/${mine.id}`, { congViec: [] }).expect(409);
    expect(edit.body.message).toBe('Nhật ký đã xác nhận không sửa đè được. Hãy lập bản đính chính.');
  });

  it('M2: từ chối phải có ý kiến; người lập sửa rồi gửi lại, xác nhận của lần gửi trước không tính, lịch sử còn nguyên', async () => {
    const sent = await submitDiary(engineer, '2026-10-02');
    await api(t.app, chief).post(`/nhat-ky/${sent.id}/tu-choi`, {}).expect(400);
    const rejected = await api(t.app, chief).post(`/nhat-ky/${sent.id}/tu-choi`, { yKien: 'Thiếu khối lượng đổ bê tông' }).expect(201);
    expect(rejected.body.status).toBe('TU_CHOI');
    await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(409);
    await api(t.app, engineer).delete(`/nhat-ky/${sent.id}`).expect(409);

    const edited = await api(t.app, engineer)
      .put(`/nhat-ky/${sent.id}`, { hopDongId: contractId, thoiTiet: { sang: 'Nắng' }, congViec: work(lineB, '20'), nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }], thietBi: [{ ten: 'Xe bơm', soLuong: '1' }] })
      .expect(200);
    expect(edited.body.status).toBe('NHAP');
    await api(t.app, engineer).delete(`/nhat-ky/${sent.id}`).expect(409); // đã có lịch sử từ chối
    const again = (await api(t.app, engineer).post(`/nhat-ky/${sent.id}/gui-xac-nhan`).expect(201)).body;
    expect(again).toMatchObject({ status: 'CHO_XAC_NHAN', round: 2 });
    const ok = await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(201);
    expect(ok.body.status).toBe('DA_XAC_NHAN');
    expect(ok.body.confirmations.map((c: { round: number; decision: string }) => [c.round, c.decision])).toEqual([[1, 'TU_CHOI'], [2, 'XAC_NHAN']]);
    expect((await cumulativeOf(lineB)).luyKe).toBe('20.0000');
  });

  it('M2 bài 3: đính chính nhật ký đã xác nhận giữ nguyên bản cũ, bản mới cần xác nhận lại; lũy kế chuyển sang bản mới khi được xác nhận', async () => {
    const original = await submitDiary(engineer, '2026-10-03', { congViec: work(lineA, '100') });
    // Chưa xác nhận thì không đính chính (sửa trực tiếp sau khi bị từ chối).
    await api(t.app, engineer).post(`/nhat-ky/${original.id}/dinh-chinh`, diaryBody('2026-10-03', { lyDo: 'Ghi nhầm' })).expect(409);
    await api(t.app, chief).post(`/nhat-ky/${original.id}/xac-nhan`).expect(201);
    expect((await cumulativeOf(lineA)).luyKe).toBe('100.0000');
    const before = await t.prisma.siteDiary.findUniqueOrThrow({ where: { id: original.id }, include: { workLines: true } });

    const payload = { ...diaryBody('2026-10-03', { congViec: work(lineA, '60') }), lyDo: 'Ghi nhầm khối lượng: thực tế đổ 60 m3' };
    await api(t.app, engineer).post(`/nhat-ky/${original.id}/dinh-chinh`, { ...payload, lyDo: ' ' }).expect(400);
    await api(t.app, both).post(`/nhat-ky/${original.id}/dinh-chinh`, payload).expect(403);
    const correction = await api(t.app, engineer).post(`/nhat-ky/${original.id}/dinh-chinh`, payload).expect(201);
    expect(correction.body).toMatchObject({ status: 'CHO_XAC_NHAN', correctsDiaryId: original.id, correctionReason: 'Ghi nhầm khối lượng: thực tế đổ 60 m3', round: 1, daCo: false });
    expect(correction.body.id).not.toBe(original.id);
    // Gửi lại cùng khóa đồng bộ không tạo bản đính chính thứ hai; đính chính lần nữa trên bản cũ thì bị từ chối.
    expect((await api(t.app, engineer).post(`/nhat-ky/${original.id}/dinh-chinh`, payload).expect(201)).body).toMatchObject({ id: correction.body.id, daCo: true });
    const second = await api(t.app, engineer).post(`/nhat-ky/${original.id}/dinh-chinh`, { ...payload, khoaDongBo: randomUUID() }).expect(409);
    expect(second.body.banDinhChinhId).toBe(correction.body.id);

    // Bản cũ giữ nguyên từng trường; lũy kế vẫn theo bản cũ cho tới khi bản mới được xác nhận.
    const after = await t.prisma.siteDiary.findUniqueOrThrow({ where: { id: original.id }, include: { workLines: true } });
    expect(after).toEqual(before);
    expect((await cumulativeOf(lineA)).luyKe).toBe('100.0000');
    const oldView = (await api(t.app, chief).get(`/nhat-ky/${original.id}`).expect(200)).body;
    expect(oldView.status).toBe('DA_XAC_NHAN');
    expect(oldView.dinhChinhBoi).toEqual([{ id: correction.body.id, status: 'CHO_XAC_NHAN', correctionReason: 'Ghi nhầm khối lượng: thực tế đổ 60 m3' }]);

    // Người lập không tự xác nhận bản đính chính; chỉ huy trưởng xác nhận thì lũy kế tính theo bản mới.
    await api(t.app, engineer).post(`/nhat-ky/${correction.body.id}/xac-nhan`).expect(403);
    await api(t.app, chief).post(`/nhat-ky/${correction.body.id}/xac-nhan`).expect(201);
    expect((await cumulativeOf(lineA)).luyKe).toBe('60.0000');
    expect((await t.prisma.siteDiary.findUniqueOrThrow({ where: { id: original.id } })).status).toBe('DA_XAC_NHAN');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'SiteDiary', entityId: original.id, action: 'CO_BAN_DINH_CHINH' } })).toBe(1);
  });

  it('M2 bài 5: lũy kế vượt khối lượng hợp đồng thì cảnh báo, vẫn lưu, vẫn gửi và xác nhận được', async () => {
    // Dòng A hợp đồng 800 m3; đã xác nhận 60 m3 (bài trên). Thêm 750 m3 → 810 > 800.
    const sent = await submitDiary(engineer, '2026-10-04', { congViec: work(lineA, '750') });
    expect(sent.status).toBe('CHO_XAC_NHAN');
    expect(sent.canhBao).toEqual(['Dòng BOQ "Bê tông thân trụ C30": lũy kế 810.0000 vượt khối lượng hợp đồng 800.0000 (có thể là phát sinh, cần xem xét).']);
    const confirmed = await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(201);
    expect(confirmed.body.status).toBe('DA_XAC_NHAN');
    expect(confirmed.body.canhBao).toHaveLength(1);

    const report = (await api(t.app, chief).get(`/hop-dong/${contractId}/nhat-ky/luy-ke?denNgay=2026-10-31`).expect(200)).body;
    expect(report.dong.find((r: { lineKey: string }) => r.lineKey === lineA)).toMatchObject({ noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKe: '810.0000', conLai: '-10.0000', vuot: true });
    expect(report.canhBao).toEqual(['Dòng BOQ "Bê tông thân trụ C30": lũy kế 810.0000 vượt khối lượng hợp đồng 800.0000.']);
    // Tra đến ngày trước nhật ký 750 m3 thì chưa vượt; báo cáo lũy kế không có đơn giá.
    const earlier = (await api(t.app, chief).get(`/hop-dong/${contractId}/nhat-ky/luy-ke?denNgay=2026-10-03`).expect(200)).body;
    expect(earlier.dong.find((r: { lineKey: string }) => r.lineKey === lineA)).toMatchObject({ luyKe: '60.0000', vuot: false });
    expect(JSON.stringify(report)).not.toMatch(/unitPrice|donGia|2500000/);
    // Người dự án khác không xem được lũy kế của hợp đồng này.
    await api(t.app, outsider).get(`/hop-dong/${contractId}/nhat-ky/luy-ke`).expect(404);
  });

  it('PL-08 bài 6: sự việc an toàn mức nặng tạo lệnh dừng; chưa có điều kiện thi công lại thì hạng mục hiện trạng thái dừng', async () => {
    const statusOf = async () => (await api(t.app, engineer).get(`/du-an/${projectId}/hang-muc/trang-thai-thi-cong`).expect(200)).body;
    const stateOf = (board: { hangMuc: { id: string; trangThai: string }[] }, id: string) => board.hangMuc.find((n) => n.id === id)!.trangThai;

    // Sự việc nhẹ hoặc không phải an toàn thì không sinh lệnh dừng.
    const light = await submitDiary(engineer, '2026-10-05', {
      suViec: [{ loai: 'AN_TOAN', mucDo: 'NHE', moTa: 'Công nhân quên cài quai mũ', hangMucId: wbsT3 }, { loai: 'CHAT_LUONG', mucDo: 'NANG', moTa: 'Rỗ bề mặt bê tông', hangMucId: wbsT3 }],
    });
    expect(light.lenhDungMoi).toEqual([]);
    expect(light.incidents).toHaveLength(2);

    // Sự việc an toàn mức nặng ở trụ T2: khi gửi nhật ký thì sinh lệnh dừng cho T2.
    const draft = await api(t.app, engineer)
      .post(`/du-an/${projectId}/nhat-ky`, diaryBody('2026-10-06', { suViec: [{ loai: 'AN_TOAN', mucDo: 'NANG', moTa: 'Sập giàn giáo thân trụ, không có người bị thương', nguoiLienQuan: 'Tổ giàn giáo giả lập', hangMucId: wbsT2 }] }))
      .expect(201);
    expect(await t.prisma.stopWorkOrder.count({ where: { projectId } })).toBe(0); // còn nháp thì chưa có lệnh
    const sent = (await api(t.app, engineer).post(`/nhat-ky/${draft.body.id}/gui-xac-nhan`).expect(201)).body;
    expect(sent.lenhDungMoi).toHaveLength(1);
    const order = sent.lenhDungMoi[0];
    expect(order).toMatchObject({ wbsNodeId: wbsT2, diaryId: draft.body.id, status: 'DANG_DUNG', resumeConditions: null });
    expect(order.reason).toBe('Sự việc an toàn mức nặng ngày 2026-10-06: Sập giàn giáo thân trụ, không có người bị thương');

    // Hạng mục T2 và hạng mục con hiện trạng thái dừng; T3 vẫn thi công.
    let board = await statusOf();
    expect(board.dungToanDuAn).toBe(false);
    expect([stateOf(board, wbsT2), stateOf(board, wbsT2Body), stateOf(board, wbsT3)]).toEqual(['DUNG_THI_CONG', 'DUNG_THI_CONG', 'DANG_THI_CONG']);
    expect(board.hangMuc.find((n: { id: string }) => n.id === wbsT2Body)).toMatchObject({ lenhDungId: order.id, dieuKienThiCongLai: null });

    // Nhật ký có công việc ở hạng mục đang dừng: cảnh báo, không chặn.
    const onStopped = await submitDiary(engineer, '2026-10-07', { congViec: [{ hangMucId: wbsT2Body, moTa: 'Tháo dỡ giàn giáo hỏng' }] });
    expect(onStopped.canhBao).toEqual(['Hạng mục đang có lệnh dừng thi công (PL-08): Thân trụ T2.']);

    // Chưa ghi điều kiện thì không cho thi công lại; kỹ thuật hiện trường không sửa được lệnh dừng.
    const noCondition = await api(t.app, chief).post(`/lenh-dung/${order.id}/cho-thi-cong-lai`, { chungCu: 'Biên bản kiểm tra giả lập' }).expect(409);
    expect(noCondition.body.message).toMatch(/chưa ghi điều kiện cho thi công lại \(PL-08\)/);
    await api(t.app, engineer).patch(`/lenh-dung/${order.id}`, { dieuKienThiCongLai: 'Tự cho qua' }).expect(403);
    await api(t.app, outsider).patch(`/lenh-dung/${order.id}`, { dieuKienThiCongLai: 'Người ngoài' }).expect(404);
    await api(t.app, chief).patch(`/lenh-dung/${order.id}`, { dieuKienThiCongLai: 'Lắp lại giàn giáo, kiểm định và huấn luyện lại tổ thi công' }).expect(200);
    board = await statusOf();
    expect(board.hangMuc.find((n: { id: string }) => n.id === wbsT2)).toMatchObject({ trangThai: 'DUNG_THI_CONG', dieuKienThiCongLai: 'Lắp lại giàn giáo, kiểm định và huấn luyện lại tổ thi công' });
    await api(t.app, chief).post(`/lenh-dung/${order.id}/cho-thi-cong-lai`, {}).expect(400);
    const resumed = await api(t.app, chief).post(`/lenh-dung/${order.id}/cho-thi-cong-lai`, { chungCu: 'Biên bản kiểm tra an toàn giả lập 05/BB-AT' }).expect(201);
    expect(resumed.body).toMatchObject({ status: 'DA_CHO_THI_CONG_LAI', resumeEvidence: 'Biên bản kiểm tra an toàn giả lập 05/BB-AT', resumedById: chief.id });
    board = await statusOf();
    expect([stateOf(board, wbsT2), stateOf(board, wbsT2Body)]).toEqual(['DANG_THI_CONG', 'DANG_THI_CONG']);
    await api(t.app, chief).post(`/lenh-dung/${order.id}/cho-thi-cong-lai`, { chungCu: 'Lần hai' }).expect(409);

    // Chỉ huy trưởng lập tay lệnh dừng toàn dự án (ví dụ theo yêu cầu cơ quan quản lý).
    await api(t.app, engineer).post(`/du-an/${projectId}/lenh-dung`, { lyDo: 'Không có quyền' }).expect(403);
    const whole = await api(t.app, chief).post(`/du-an/${projectId}/lenh-dung`, { lyDo: 'Dừng toàn công trường để tổng kiểm tra an toàn', dieuKienThiCongLai: 'Hoàn thành tổng kiểm tra' }).expect(201);
    board = await statusOf();
    expect(board.dungToanDuAn).toBe(true);
    expect(board.hangMuc.every((n: { trangThai: string }) => n.trangThai === 'DUNG_THI_CONG')).toBe(true);
    await api(t.app, chief).post(`/lenh-dung/${whole.body.id}/cho-thi-cong-lai`, { chungCu: 'Biên bản tổng kiểm tra giả lập' }).expect(201);
    const orders = (await api(t.app, engineer).get(`/du-an/${projectId}/lenh-dung`).expect(200)).body;
    expect(orders).toHaveLength(2);
    expect((await api(t.app, engineer).get(`/du-an/${projectId}/lenh-dung?trangThai=DANG_DUNG`).expect(200)).body).toEqual([]);
    await api(t.app, outsider).get(`/du-an/${projectId}/lenh-dung`).expect(404);
  });

  it('M2: nhật ký chưa xác nhận quá số ngày cấu hình thì vào bảng nhắc hạn, đúng phạm vi dự án; xác nhận xong thì hết nhắc', async () => {
    const sent = await submitDiary(both, '2026-10-08');
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const boardAt = async (user: TestUser, offset: number) => (await api(t.app, user).get(`/nhac-han?ngay=${day(offset)}`).expect(200)).body;
    const find = (board: { muc: { loai: string; id: string }[] }) => board.muc.find((m) => m.loai === 'NHAT_KY' && m.id === sent.id);

    // Dùng mốc cách hạn ít nhất một ngày để bài không lệch khi chạy sát nửa đêm.
    const soon = await boardAt(chief, 2);
    expect(soon.nhatKyChoXacNhanNgay).toBe(3);
    expect(find(soon)).toBeUndefined(); // mới 2 ngày: chưa quá hạn
    const late = find(await boardAt(chief, 5)) as { muc: { daysLeft: number } } | undefined;
    expect(late).toMatchObject({ duAnId: projectId, moTa: 'Nhật ký thi công ngày 08/10/2026 chưa được xác nhận', muc: { kind: 'QUA_HAN' } });
    expect(late!.muc.daysLeft).toBeLessThanOrEqual(-2);
    expect(find(await boardAt(outsider, 5))).toBeUndefined();

    await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(201);
    expect(find(await boardAt(chief, 5))).toBeUndefined();
  });

  it('M2: dự án cấu hình thêm vai trò xác nhận thì chỉ huy trưởng xác nhận xong nhật ký vẫn chờ vai trò còn lại', async () => {
    const saved = await api(t.app, chief)
      .put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['thoiTiet', 'congViec'], vaiTroXacNhan: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] })
      .expect(200);
    expect(saved.body.vaiTroXacNhan).toEqual(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT']);
    const sent = await submitDiary(engineer, '2026-10-09');
    const partly = await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(201);
    expect(partly.body.status).toBe('CHO_XAC_NHAN');
    expect((await api(t.app, chief).get(`/nhat-ky/${sent.id}`).expect(200)).body.conThieuXacNhan).toEqual(['TU_VAN_GIAM_SAT']);
    const twice = await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(409);
    expect(twice.body.message).toBe('Lần gửi này đã có ý kiến của chỉ huy trưởng.');
    // Sửa mẫu mà không gửi vaiTroXacNhan thì giữ nguyên cấu hình vai trò.
    const kept = await api(t.app, chief).put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['thoiTiet'] }).expect(200);
    expect(kept.body.vaiTroXacNhan).toEqual(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT']);
  });
});

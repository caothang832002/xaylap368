// M3-1 (docs/42): nghiệm thu — dữ liệu, API yêu cầu và biên bản, kéo khối lượng từ nhật ký.
// Mục 6: bài 3 (lũy kế nghiệm thu vượt nhật ký thì cảnh báo), phần tính của bài 2 (khối lượng không đạt không tính),
// phần phạm vi dự án của bài 7 (người ngoài dự án không thấy; không lộ đơn giá). Luồng ký (bài 1, 4, 5, 6): việc M3-2.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkAcceptanceLines, countsAsAccepted, isInProgress, suggestionRows } from '../../app/server/src/acceptance/acceptance-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n; // 1 đơn vị khối lượng

describe('M3-1: hàm thuần', () => {
  it('M3 bài 2 (phần tính): chỉ biên bản đã ký, đạt hoặc đạt có điều kiện, không phải nội bộ mới tính vào lũy kế; không đạt không tính', () => {
    expect(countsAsAccepted({ status: 'DA_KY', conclusion: 'DAT', type: 'CONG_VIEC' })).toBe(true);
    expect(countsAsAccepted({ status: 'DA_KY', conclusion: 'DAT_CO_DIEU_KIEN', type: 'GIAI_DOAN' })).toBe(true);
    expect(countsAsAccepted({ status: 'DA_KY', conclusion: 'KHONG_DAT', type: 'CONG_VIEC' })).toBe(false);
    expect(countsAsAccepted({ status: 'CHO_KY', conclusion: 'DAT', type: 'CONG_VIEC' })).toBe(false);
    expect(countsAsAccepted({ status: 'HUY', conclusion: 'DAT', type: 'CONG_VIEC' })).toBe(false);
    expect(countsAsAccepted({ status: 'DA_KY', conclusion: 'DAT', type: 'NOI_BO' })).toBe(false);
    expect(isInProgress({ status: 'NHAP', type: 'CONG_VIEC' })).toBe(true);
    expect(isInProgress({ status: 'CHO_KY', type: 'HOAN_THANH' })).toBe(true);
    expect(isInProgress({ status: 'DA_KY', type: 'CONG_VIEC' })).toBe(false);
    expect(isInProgress({ status: 'NHAP', type: 'NOI_BO' })).toBe(false);
  });

  it('kéo khối lượng từ nhật ký: gợi ý = nhật ký đã xác nhận − đã nghiệm thu − đang nghiệm thu, không âm, bằng số nguyên', () => {
    const rows = suggestionRows(
      [{ lineKey: 'a', quantity: 800n * Q }, { lineKey: 'b', quantity: 300n * Q }, { lineKey: 'c', quantity: 10n * Q }],
      [{ lineKey: 'a', quantity: 100n * Q }, { lineKey: 'a', quantity: 505_000n }, { lineKey: 'b', quantity: 20n * Q }],
      [{ lineKey: 'a', quantity: 60n * Q }, { lineKey: 'b', quantity: 25n * Q }],
      [{ lineKey: 'a', quantity: 30n * Q }],
    );
    expect(rows).toEqual([
      { lineKey: 'a', contractQuantity: 800n * Q, diaryCumulative: 1_505_000n, accepted: 60n * Q, inProgress: 30n * Q, suggested: 605_000n },
      { lineKey: 'b', contractQuantity: 300n * Q, diaryCumulative: 20n * Q, accepted: 25n * Q, inProgress: 0n, suggested: 0n },
      { lineKey: 'c', contractQuantity: 10n * Q, diaryCumulative: 0n, accepted: 0n, inProgress: 0n, suggested: 0n },
    ]);
  });

  it('M3 bài 3 (phần tính): lũy kế nghiệm thu vượt nhật ký thì cảnh báo; vượt hợp đồng thì đánh dấu chờ phát sinh', () => {
    const contract = [{ lineKey: 'a', quantity: 800n * Q, description: 'Bê tông thân trụ' }, { lineKey: 'b', quantity: 300n * Q, description: 'Bê tông bệ trụ' }];
    const diary = [{ lineKey: 'a', quantity: 150n * Q }, { lineKey: 'b', quantity: 400n * Q }];
    expect(checkAcceptanceLines(contract, diary, [{ lineKey: 'a', quantity: 100n * Q }], [{ lineKey: 'a', quantity: 50n * Q }])).toEqual([
      { lineKey: 'a', cumulative: 150n * Q, overDiary: false, pendingVariation: false, warnings: [] },
    ]);
    const over = checkAcceptanceLines(contract, diary, [{ lineKey: 'a', quantity: 100n * Q }], [{ lineKey: 'a', quantity: 500_001n }, { lineKey: 'b', quantity: 350n * Q }]);
    expect(over[0]).toMatchObject({ lineKey: 'a', overDiary: true, pendingVariation: false });
    expect(over[0].warnings).toEqual(['Dòng BOQ "Bê tông thân trụ": lũy kế nghiệm thu 150.0001 vượt lũy kế nhật ký đã xác nhận 150.0000.']);
    expect(over[1]).toMatchObject({ lineKey: 'b', overDiary: false, pendingVariation: true });
    expect(over[1].warnings).toEqual(['Dòng BOQ "Bê tông bệ trụ": lũy kế nghiệm thu 350.0000 vượt khối lượng hợp đồng 300.0000: chờ phát sinh.']);
    // Dòng không có trong phiên bản hợp đồng hiệu lực: chờ phát sinh.
    expect(checkAcceptanceLines(contract, diary, [], [{ lineKey: 'x', quantity: Q }])[0]).toMatchObject({ pendingVariation: true, overDiary: true });
  });
});

describe.skipIf(!hasDatabase)('M3-1: yêu cầu, biên bản nghiệm thu, kéo khối lượng từ nhật ký (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let engineer2: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let otherContractLine: string;
  let lineA: string;
  let lineB: string;
  let wbsId: string;
  let confirmedDiaryId: string;
  let pendingDiaryId: string;

  const suggestionOf = async (lineKey: string) =>
    (await api(t.app, engineer).get(`/hop-dong/${contractId}/nghiem-thu/goi-y?denNgay=2026-10-31`).expect(200)).body.dong.find((r: { lineKey: string }) => r.lineKey === lineKey);
  const record = (so: string, dong: { dongBoqKey: string; khoiLuong: string }[], extra: Record<string, unknown> = {}) => ({ hopDongId: contractId, loai: 'CONG_VIEC', so, ngay: '2026-10-10', viTri: 'Trụ T2', dong, ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (nghiệm thu)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (nghiệm thu)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (nghiệm thu)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const makeContract = async (so: string) => {
      const contract = await createContractViaApi(t.app, editor, projectId, {
        chieu: 'NHAN_THAU', so, ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
        phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
      });
      const addLine = async (noiDung: string, khoiLuong: string) =>
        (await api(t.app, editor).post(`/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung, donVi: 'm3', khoiLuong, donGia: '2500000' }).expect(201)).body.lineKey as string;
      const keys = [await addLine('Bê tông thân trụ C30', '800'), await addLine('Bê tông bệ trụ C25', '300')];
      await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
      return { id: contract.id, keys };
    };
    const main = await makeContract('HĐ-NT-01');
    contractId = main.id;
    [lineA, lineB] = main.keys;
    otherContractLine = (await makeContract('HĐ-NT-02')).keys[0];
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T2', name: 'Trụ T2', kind: 'TRU' } })).id;

    // Nhật ký: dòng A 100 + 50 đã xác nhận; dòng B 20 mới gửi, chưa xác nhận.
    const diary = async (ngay: string, lineKey: string, khoiLuong: string, confirm: boolean) => {
      const created = await api(t.app, engineer)
        .post(`/du-an/${projectId}/nhat-ky`, {
          khoaDongBo: randomUUID(), ngay, ca: 'CA_NGAY', hopDongId: contractId, thoiTiet: { sang: 'Nắng' },
          congViec: [{ dongBoqKey: lineKey, viTri: 'Trụ T2', moTa: 'Đổ bê tông', khoiLuong, donVi: 'm3' }],
          nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }], thietBi: [{ ten: 'Cẩu', soLuong: '1' }],
        })
        .expect(201);
      await api(t.app, engineer).post(`/nhat-ky/${created.body.id}/gui-xac-nhan`).expect(201);
      if (confirm) await api(t.app, chief).post(`/nhat-ky/${created.body.id}/xac-nhan`).expect(201);
      return created.body.id as string;
    };
    confirmedDiaryId = await diary('2026-10-01', lineA, '100', true);
    await diary('2026-10-02', lineA, '50', true);
    pendingDiaryId = await diary('2026-10-03', lineB, '20', false);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('yêu cầu nghiệm thu: lập, phải có đối tượng, người khác không hủy được, hủy thì còn vết', async () => {
    await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/yeu-cau`, { hopDongId: contractId, loai: 'CONG_VIEC', ngayDeNghi: '2026-10-08' }).expect(400);
    await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/yeu-cau`, { hopDongId: contractId, loai: 'CONG_VIEC', hangMucId: wbsId, ngayDeNghi: '2026-10-08', ngayHen: '2026-10-07' }).expect(400);
    await api(t.app, chief).post(`/du-an/${projectId}/nghiem-thu/yeu-cau`, { hopDongId: contractId, loai: 'CONG_VIEC', hangMucId: wbsId, ngayDeNghi: '2026-10-08' }).expect(403);
    const created = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/yeu-cau`, { hopDongId: contractId, loai: 'GIAI_DOAN', hangMucId: wbsId, viTri: 'Thân trụ', ngayDeNghi: '2026-10-08', ngayHen: '2026-10-10' }).expect(201);
    await api(t.app, engineer2).post(`/nghiem-thu/yeu-cau/${created.body.id}/huy`, { lyDo: 'Không phải của tôi' }).expect(403);
    await api(t.app, engineer).post(`/nghiem-thu/yeu-cau/${created.body.id}/huy`, {}).expect(400);
    await api(t.app, engineer).post(`/nghiem-thu/yeu-cau/${created.body.id}/huy`, { lyDo: 'Chưa đủ điều kiện nghiệm thu' }).expect(201);
    const list = (await api(t.app, chief).get(`/du-an/${projectId}/nghiem-thu/yeu-cau`).expect(200)).body;
    expect(list.find((r: { id: string }) => r.id === created.body.id)).toMatchObject({ trangThai: 'HUY', cancelReason: 'Chưa đủ điều kiện nghiệm thu', type: 'GIAI_DOAN' });
    // Yêu cầu đã hủy không dùng để lập biên bản.
    await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, record('BB-HUY', [], { yeuCauId: created.body.id })).expect(400);
  });

  it('kéo khối lượng từ nhật ký: chỉ tính nhật ký đã xác nhận; khối lượng đã đưa vào biên bản nháp không gợi ý lần nữa; không lộ đơn giá', async () => {
    expect(await suggestionOf(lineA)).toMatchObject({ noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNhatKy: '150.0000', luyKeNghiemThu: '0.0000', dangNghiemThu: '0.0000', goiY: '150.0000' });
    expect(await suggestionOf(lineB)).toMatchObject({ luyKeNhatKy: '0.0000', goiY: '0.0000' }); // nhật ký dòng B chưa xác nhận

    const request = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/yeu-cau`, { hopDongId: contractId, loai: 'CONG_VIEC', hangMucId: wbsId, ngayDeNghi: '2026-10-09', ngayHen: '2026-10-10' }).expect(201);
    const created = await api(t.app, engineer)
      .post(`/du-an/${projectId}/nghiem-thu/bien-ban`, record('BB-01', [{ dongBoqKey: lineA, khoiLuong: '120' }], {
        yeuCauId: request.body.id, hangMucId: wbsId, ketLuan: 'DAT',
        canCu: { banVe: 'BV-T2-01 (giả lập)', tieuChuan: 'Tiêu chuẩn giả lập', thiNghiem: 'Phiếu nén mẫu giả lập', nhatKyIds: [confirmedDiaryId] },
      }))
      .expect(201);
    expect(created.body).toMatchObject({ status: 'NHAP', number: 'BB-01', type: 'CONG_VIEC', conclusion: 'DAT', requestId: request.body.id, authorId: engineer.id, diaryIds: [confirmedDiaryId], canhBao: [], tinhVaoLuyKe: false });
    expect(created.body.lines).toEqual([expect.objectContaining({ boqLineKey: lineA, quantity: '120', noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuongHopDong: '800.0000', luyKeNghiemThu: '120.0000', vuotNhatKy: false, choPhatSinh: false })]);
    expect(await suggestionOf(lineA)).toMatchObject({ dangNghiemThu: '120.0000', goiY: '30.0000' });
    const requests = (await api(t.app, engineer).get(`/du-an/${projectId}/nghiem-thu/yeu-cau`).expect(200)).body;
    expect(requests.find((r: { id: string }) => r.id === request.body.id)).toMatchObject({ trangThai: 'DA_LAP_BIEN_BAN', records: [{ number: 'BB-01', status: 'NHAP' }] });

    // Không có đơn giá, thành tiền ở biên bản, danh sách, gợi ý.
    const texts = JSON.stringify([created.body, (await api(t.app, engineer).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(200)).body, (await api(t.app, engineer).get(`/hop-dong/${contractId}/nghiem-thu/goi-y`).expect(200)).body]);
    expect(texts).not.toContain('2500000');
    expect(texts).not.toMatch(/unitPrice|donGia|amount/);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'AcceptanceRecord', entityId: created.body.id } });
    expect(audit.map((a) => a.action)).toEqual(['TAO']);
  });

  it('M3 bài 3: lũy kế nghiệm thu vượt lũy kế nhật ký đã xác nhận thì cảnh báo, vẫn lưu được; vượt hợp đồng thì đánh dấu chờ phát sinh', async () => {
    const over = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, record('BB-02', [{ dongBoqKey: lineA, khoiLuong: '150.0001' }, { dongBoqKey: lineB, khoiLuong: '350' }])).expect(201);
    expect(over.body.status).toBe('NHAP');
    expect(over.body.canhBao).toEqual([
      'Dòng BOQ "Bê tông thân trụ C30": lũy kế nghiệm thu 150.0001 vượt lũy kế nhật ký đã xác nhận 150.0000.',
      'Dòng BOQ "Bê tông bệ trụ C25": lũy kế nghiệm thu 350.0000 vượt lũy kế nhật ký đã xác nhận 0.0000.',
      'Dòng BOQ "Bê tông bệ trụ C25": lũy kế nghiệm thu 350.0000 vượt khối lượng hợp đồng 300.0000: chờ phát sinh.',
    ]);
    expect(over.body.lines.map((l: { vuotNhatKy: boolean; choPhatSinh: boolean }) => [l.vuotNhatKy, l.choPhatSinh])).toEqual([[true, false], [true, true]]);

    // Sửa về đúng bằng lũy kế nhật ký thì hết cảnh báo ở dòng A.
    const fixed = await api(t.app, engineer).put(`/nghiem-thu/bien-ban/${over.body.id}`, { loai: 'CONG_VIEC', so: 'BB-02', ngay: '2026-10-10', viTri: 'Trụ T2', dong: [{ dongBoqKey: lineA, khoiLuong: '150' }] }).expect(200);
    expect(fixed.body.canhBao).toEqual([]);
    await api(t.app, engineer).delete(`/nghiem-thu/bien-ban/${over.body.id}`).expect(200);
    await api(t.app, engineer).get(`/nghiem-thu/bien-ban/${over.body.id}`).expect(404);
  });

  it('M3 bài 2 (phần tính trên dữ liệu): biên bản đã ký đạt mới vào lũy kế nghiệm thu; không đạt và nội bộ không tính', async () => {
    const make = async (so: string, khoiLuong: string, loai = 'CONG_VIEC') => (await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, record(so, [{ dongBoqKey: lineA, khoiLuong }], { loai })).expect(201)).body.id as string;
    const bb01 = (await api(t.app, engineer).get(`/du-an/${projectId}/nghiem-thu/bien-ban?hopDongId=${contractId}`).expect(200)).body.find((r: { number: string }) => r.number === 'BB-01').id as string;
    const failed = await make('BB-03', '10');
    const internal = await make('BB-04-NB', '15', 'NOI_BO');
    // Luồng ký làm ở việc M3-2; ở đây đặt trạng thái thẳng trong cơ sở dữ liệu để kiểm phép tính lũy kế.
    await t.prisma.acceptanceRecord.update({ where: { id: bb01 }, data: { status: 'DA_KY', conclusion: 'DAT' } });
    await t.prisma.acceptanceRecord.update({ where: { id: failed }, data: { status: 'DA_KY', conclusion: 'KHONG_DAT' } });
    await t.prisma.acceptanceRecord.update({ where: { id: internal }, data: { status: 'DA_KY', conclusion: 'DAT' } });
    expect(await suggestionOf(lineA)).toMatchObject({ luyKeNhatKy: '150.0000', luyKeNghiemThu: '120.0000', dangNghiemThu: '0.0000', goiY: '30.0000' });
    expect((await api(t.app, engineer).get(`/nghiem-thu/bien-ban/${bb01}`).expect(200)).body.tinhVaoLuyKe).toBe(true);
    expect((await api(t.app, engineer).get(`/nghiem-thu/bien-ban/${failed}`).expect(200)).body.tinhVaoLuyKe).toBe(false);

    // Biên bản mới: lũy kế = 120 đã nghiệm thu + đợt này; 31 thì vượt nhật ký 150.
    const next = await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, record('BB-05', [{ dongBoqKey: lineA, khoiLuong: '31' }])).expect(201);
    expect(next.body.lines[0]).toMatchObject({ luyKeNghiemThu: '151.0000', vuotNhatKy: true, choPhatSinh: false });
    expect(next.body.canhBao).toEqual(['Dòng BOQ "Bê tông thân trụ C30": lũy kế nghiệm thu 151.0000 vượt lũy kế nhật ký đã xác nhận 150.0000.']);

    // Biên bản đã ký không sửa đè, không xóa.
    await api(t.app, engineer).put(`/nghiem-thu/bien-ban/${bb01}`, { loai: 'CONG_VIEC', so: 'BB-01', ngay: '2026-10-10', viTri: 'Trụ T2', dong: [] }).expect(409);
    await api(t.app, engineer).delete(`/nghiem-thu/bien-ban/${bb01}`).expect(409);
  });

  it('ràng buộc nội dung và quyền: số trùng, dòng BOQ lạ hoặc lặp, ngày chưa đến, nhật ký căn cứ chưa xác nhận, người khác không sửa', async () => {
    const post = (body: Record<string, unknown>, user = engineer) => api(t.app, user).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, body);
    expect((await post(record('BB-01', [])).expect(409)).body.message).toBe('Hợp đồng này đã có biên bản nghiệm thu số "BB-01".');
    expect((await post(record('BB-90', [{ dongBoqKey: otherContractLine, khoiLuong: '1' }])).expect(400)).body.message).toBe('Có dòng BOQ không thuộc hợp đồng của biên bản.');
    expect((await post(record('BB-91', [{ dongBoqKey: lineA, khoiLuong: '1' }, { dongBoqKey: lineA, khoiLuong: '2' }])).expect(400)).body.message).toBe('Mỗi dòng BOQ chỉ ghi một lần trong một biên bản.');
    await post(record('BB-92', [{ dongBoqKey: lineA, khoiLuong: '0' }])).expect(400);
    await post(record('BB-92', [{ dongBoqKey: lineA, khoiLuong: 12.5 as unknown as string }])).expect(400); // không nhận số thực
    await post(record('BB-93', [], { ngay: '2999-01-01' })).expect(400);
    expect((await post(record('BB-94', [], { canCu: { nhatKyIds: [pendingDiaryId] } })).expect(400)).body.message).toBe('Nhật ký làm căn cứ phải là nhật ký đã xác nhận của hợp đồng này.');
    await post(record('BB-95', [], { tonTai: null, hanSuaTonTai: '2026-11-01' })).expect(400);
    await post(record('BB-96', []), chief).expect(403);

    const mine = await post(record('BB-97', [{ dongBoqKey: lineB, khoiLuong: '5' }], { ketLuan: 'DAT_CO_DIEU_KIEN', tonTai: 'Sửa bề mặt rỗ', hanSuaTonTai: '2026-10-20' })).expect(201);
    expect(mine.body).toMatchObject({ conclusion: 'DAT_CO_DIEU_KIEN', defects: 'Sửa bề mặt rỗ' });
    await api(t.app, engineer2).put(`/nghiem-thu/bien-ban/${mine.body.id}`, { loai: 'CONG_VIEC', so: 'BB-97', ngay: '2026-10-10', dong: [] }).expect(403);
    await api(t.app, engineer2).delete(`/nghiem-thu/bien-ban/${mine.body.id}`).expect(403);
    // Trong dự án thì xem được (chỉ huy trưởng, kỹ thuật khác).
    await api(t.app, chief).get(`/nghiem-thu/bien-ban/${mine.body.id}`).expect(200);
    const filtered = (await api(t.app, chief).get(`/du-an/${projectId}/nghiem-thu/bien-ban?trangThai=NHAP&loai=CONG_VIEC`).expect(200)).body;
    expect(filtered.every((r: { status: string; type: string }) => r.status === 'NHAP' && r.type === 'CONG_VIEC')).toBe(true);
    expect(filtered.find((r: { id: string }) => r.id === mine.body.id)).toMatchObject({ soDong: 1 });
  });

  it('M3 bài 7 (phần phạm vi dự án): người ngoài dự án không thấy yêu cầu, biên bản, gợi ý của dự án này', async () => {
    const anyRecord = (await api(t.app, engineer).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(200)).body[0];
    await api(t.app, outsider).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/nghiem-thu/yeu-cau`).expect(404);
    await api(t.app, outsider).get(`/nghiem-thu/bien-ban/${anyRecord.id}`).expect(404);
    await api(t.app, outsider).get(`/hop-dong/${contractId}/nghiem-thu/goi-y`).expect(404);
    await api(t.app, outsider).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, record('BB-NGOAI', [])).expect(404);
    await api(t.app).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(401);
  });
});

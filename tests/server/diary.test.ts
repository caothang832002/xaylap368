// M2-1 (docs/41): nhật ký thi công — dữ liệu, API, mẫu trường bắt buộc.
// Mục 6: bài 1 (PL-01: thiếu trường bắt buộc theo mẫu của dự án thì không gửi xác nhận được),
//        bài 2 (gửi lại cùng khóa đồng bộ không tạo nhật ký trùng),
//        bài 8 phần phạm vi (người dự án khác không thấy nhật ký; nhật ký không lộ đơn giá).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { DEFAULT_REQUIRED_FIELDS, DIARY_TEMPLATE_STATUS, missingRequiredFields, type DiaryContent } from '../../app/server/src/diary/diary-template.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

const empty: DiaryContent = { contractId: null, weatherMorning: null, weatherAfternoon: null, weatherNight: null, generalNote: null, workLines: [], resources: [], materials: [] };
const line = { wbsNodeId: null, location: 'Trụ T2', chainageFromM: null, quantity: '12.5000', unit: 'm3' };

describe('PL-01: trường bắt buộc của mẫu nhật ký (hàm thuần)', () => {
  it('PL-01: bộ mặc định đánh dấu chưa đối chiếu; nhật ký trống thiếu đủ các trường mặc định trừ vị trí', () => {
    expect(DIARY_TEMPLATE_STATUS).toBe('CHUA-DOI-CHIEU');
    const missing = missingRequiredFields(DEFAULT_REQUIRED_FIELDS, empty);
    expect(missing).toEqual(['Thiếu: Thời tiết (ít nhất một buổi).', 'Thiếu: Ít nhất một dòng công việc.', 'Thiếu: Nhân lực trong ngày.', 'Thiếu: Thiết bị trong ngày.']);
  });

  it('PL-01: từng trường bắt buộc theo cấu hình; trường lạ trong cấu hình bị bỏ qua', () => {
    const full: DiaryContent = {
      contractId: 'c', weatherMorning: ' ', weatherAfternoon: 'Nắng', weatherNight: null, generalNote: 'Thi công bình thường',
      workLines: [line], resources: [{ kind: 'NHAN_LUC' }, { kind: 'THIET_BI' }], materials: [{}],
    };
    const all = ['thoiTiet', 'congViec', 'viTri', 'khoiLuong', 'nhanLuc', 'thietBi', 'vatTu', 'hopDong', 'ghiChu', 'truongLa'];
    expect(missingRequiredFields(all, full)).toEqual([]);
    expect(missingRequiredFields(['viTri'], { ...full, workLines: [{ ...line, location: ' ' }] })).toHaveLength(1);
    expect(missingRequiredFields(['viTri'], { ...full, workLines: [{ ...line, location: null, chainageFromM: 1250 }] })).toEqual([]);
    expect(missingRequiredFields(['khoiLuong'], { ...full, workLines: [{ ...line, unit: null }] })).toHaveLength(1);
    expect(missingRequiredFields(['khoiLuong'], { ...full, workLines: [{ ...line, quantity: null }] })).toHaveLength(1);
    expect(missingRequiredFields(['thietBi'], { ...full, resources: [{ kind: 'NHAN_LUC' }] })).toEqual(['Thiếu: Thiết bị trong ngày.']);
    expect(missingRequiredFields(['hopDong', 'vatTu', 'ghiChu'], empty)).toHaveLength(3);
    // Dự án bỏ hết trường bắt buộc thì nhật ký trống cũng đủ.
    expect(missingRequiredFields([], empty)).toEqual([]);
  });

  it('M2: kỹ thuật hiện trường lập nhật ký nhưng không có quyền xem đơn giá giao thầu hay sửa hợp đồng', () => {
    // M3-1 thêm quyền lập nghiệm thu; M10-1 thêm lập đề trình, hỏi đáp và mở, báo sửa tồn tại (không ghi nhận trả lời, không đóng
    // tồn tại); M6-1 thêm lập, cập nhật danh mục hồ sơ hoàn thành; M6-2 thêm lập hồ sơ vật liệu, bản vẽ (không ghi nhận duyệt bản vẽ); M7-1 thêm lập thiết bị, ghi kiểm định; M13-1 thêm lập thẻ chấm công, báo hỏng máy (docs/49 mục 5). Vẫn không có quyền xem đơn giá giao thầu hay sửa hợp đồng.
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).toEqual([/* SX-3 */ 'BAN_GIAO_DO_DANG_LAP', /* M31-1 */ 'CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'AN_TOAN_XEM', 'SU_CO_BAO', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'KIEM_TRA_AN_TOAN_LAP', 'DU_AN_XEM', 'CAMERA_XEM', 'NHAT_KY_LAP', 'NGHIEM_THU_LAP', 'KIEM_NHAN_LAP', 'DE_TRINH_LAP', 'TON_TAI_MO', 'TON_TAI_SUA', 'HO_SO_HOAN_THANH_SUA', 'HO_SO_VAT_LIEU_SUA', 'BAN_VE_SUA', 'THIET_BI_SUA', 'CHAM_CONG_LAP', 'MAY_BAO_HONG', 'TRAM_TRON_NHAN', 'CHUYEN_XE_GHI', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'BAN_VE_THEO_DOI_SUA']); // M28-1: kho hồ sơ, soạn văn bản, theo dõi bản vẽ. M16-1: xác nhận nhận vé giao, ghi chuyến xe. M20-1: giao việc. M27-1: tải hồ sơ dự án. M29-1: nhắn tin. M30-8: lập cuộc họp. M9-10: lập biên bản kiểm nhận. M23-1: xem an toàn, báo sự cố, lập họp đầu ca, phân tích rủi ro, phiếu kiểm tra an toàn.
    for (const p of ['XEM_DON_GIA_GIAO_THAU', 'DON_GIA_NOI_BO_XEM', 'HOP_DONG_SUA', 'DE_TRINH_TRA_LOI', 'TON_TAI_DONG', 'BAN_VE_DUYET', 'BAO_HANH_XAC_NHAN'] as const) expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).not.toContain(p);
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('NHAT_KY_LAP');
  });
});

describe.skipIf(!hasDatabase)('M2-1: API nhật ký thi công (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let engineer2: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let editor: TestUser;
  let contractId: string;
  let lineKey: string;
  let wbsId: string;
  let subcontractorId: string;

  const body = (extra: Record<string, unknown> = {}) => ({
    khoaDongBo: randomUUID(),
    ngay: '2026-11-20',
    ca: 'CA_NGAY',
    hopDongId: contractId,
    thoiTiet: { sang: 'Nắng', chieu: 'Mưa rào' },
    ghiChu: 'Thi công bình thường',
    congViec: [{ hangMucId: wbsId, dongBoqKey: lineKey, viTri: 'Trụ T2', lyTrinhTu: 'Km1+250', lyTrinhDen: 'Km1+300', moTa: 'Đổ bê tông thân trụ', khoiLuong: '12,5', donVi: 'm3' }],
    nhanLuc: [{ ten: 'Công nhân bê tông', soLuong: '8', donVi: 'người' }],
    thietBi: [{ ten: 'Xe bơm bê tông', soLuong: '1', donVi: 'ca', donViThiCongId: subcontractorId }],
    vatTu: [{ ten: 'Bê tông thương phẩm C30', soLuong: '12.75', donVi: 'm3', lo: 'LÔ-GL-01' }],
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (nhật ký)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (nhật ký)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (nhật ký)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    subcontractorId = (await createPartner(t.prisma, 'Thầu phụ giả lập (nhật ký)', ['THAU_PHU'])).id;
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-NK-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    const boq = await api(t.app, editor)
      .post(`/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' })
      .expect(201);
    lineKey = boq.body.lineKey;
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T2', name: 'Trụ T2', kind: 'TRU' } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M2: lập nhật ký đủ các phần; khối lượng giữ 4 chữ số lẻ không qua số thực; nhật ký không chứa đơn giá', async () => {
    const res = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body()).expect(201);
    expect(res.body).toMatchObject({ status: 'NHAP', shift: 'CA_NGAY', contractId, weatherMorning: 'Nắng', weatherAfternoon: 'Mưa rào', weatherNight: null, daCo: false });
    expect(res.body.workLines).toHaveLength(1);
    expect(res.body.workLines[0]).toMatchObject({ wbsNodeId: wbsId, boqLineKey: lineKey, location: 'Trụ T2', chainageFromM: 1250, chainageToM: 1300, quantity: '12.5', unit: 'm3' });
    expect(res.body.resources.map((r: { kind: string; partnerId: string | null }) => [r.kind, r.partnerId])).toEqual([['NHAN_LUC', null], ['THIET_BI', subcontractorId]]);
    expect(res.body.materials[0]).toMatchObject({ name: 'Bê tông thương phẩm C30', quantity: '12.75', lotNumber: 'LÔ-GL-01' });
    expect(JSON.stringify(res.body)).not.toMatch(/unitPrice|2500000/);

    const detail = (await api(t.app, engineer).get(`/nhat-ky/${res.body.id}`).expect(200)).body;
    expect(detail.nguoiLap).toBe('Người dùng giả lập');
    expect(detail.thieuTruongBatBuoc).toEqual([]);
    // Lịch sử thay đổi có ghi việc lập.
    expect(await t.prisma.auditLog.count({ where: { entityType: 'SiteDiary', entityId: res.body.id, action: 'TAO' } })).toBe(1);
  });

  it('M2 bài 2: gửi lại cùng khóa đồng bộ không tạo nhật ký trùng', async () => {
    const payload = body({ ngay: '2026-11-21' });
    const first = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, payload).expect(201);
    const again = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, payload).expect(201);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.daCo).toBe(true);
    // Hai lần gửi gần như đồng thời cũng chỉ ra một nhật ký.
    const racing = body({ ngay: '2026-11-22' });
    const both = await Promise.all([api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, racing), api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, racing)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(both[0].body.id).toBe(both[1].body.id);
    expect(await t.prisma.siteDiary.count({ where: { projectId, authorId: engineer.id, date: { in: [new Date('2026-11-21'), new Date('2026-11-22')] } } })).toBe(2);
    expect(await t.prisma.siteDiaryWorkLine.count({ where: { diaryId: first.body.id } })).toBe(1);

    // Khóa đồng bộ của người khác không dùng lại được.
    const stolen = await api(t.app, engineer2).post(`/du-an/${projectId}/nhat-ky`, payload).expect(409);
    expect(stolen.body.message).toBe('Khóa đồng bộ đã được dùng cho một nhật ký khác.');
  });

  it('M2: mỗi dự án, ngày, ca, người lập chỉ một nhật ký; người khác hoặc ca khác thì lập được', async () => {
    const first = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-23' })).expect(201);
    const dup = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-23' })).expect(409);
    expect(dup.body).toMatchObject({ message: 'Bạn đã có nhật ký cho ngày và ca này. Hãy mở nhật ký đã có để sửa.', nhatKyDaCoId: first.body.id });
    await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-23', ca: 'CA_DEM' })).expect(201);
    await api(t.app, engineer2).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-23' })).expect(201);
  });

  it('PL-01 bài 1: thiếu trường bắt buộc theo mẫu của dự án thì không gửi xác nhận được; bổ sung đủ thì gửi được', async () => {
    // Dự án chưa cấu hình: dùng bộ mặc định, đánh dấu chưa đối chiếu.
    const template = (await api(t.app, engineer).get(`/du-an/${projectId}/nhat-ky/mau`).expect(200)).body;
    expect(template).toMatchObject({ laMacDinh: true, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', truongBatBuoc: ['thoiTiet', 'congViec', 'viTri', 'nhanLuc', 'thietBi'] });

    const draft = await api(t.app, engineer)
      .post(`/du-an/${projectId}/nhat-ky`, { khoaDongBo: randomUUID(), ngay: '2026-11-24', ca: 'CA_NGAY', congViec: [{ moTa: 'Gia công cốt thép' }] })
      .expect(201);
    const refused = await api(t.app, engineer).post(`/nhat-ky/${draft.body.id}/gui-xac-nhan`).expect(400);
    expect(refused.body.message).toMatch(/thiếu trường bắt buộc theo mẫu của dự án \(PL-01\)/);
    expect(refused.body.chiTiet).toEqual([
      'Thiếu: Thời tiết (ít nhất một buổi).',
      'Thiếu: Vị trí của từng dòng công việc (hạng mục, cấu kiện hoặc lý trình).',
      'Thiếu: Nhân lực trong ngày.',
      'Thiếu: Thiết bị trong ngày.',
    ]);
    expect((await api(t.app, engineer).get(`/nhat-ky/${draft.body.id}`).expect(200)).body.status).toBe('NHAP');

    // Chỉ huy trưởng cấu hình mẫu của dự án: thêm vật tư bắt buộc, bỏ thiết bị. Kỹ thuật hiện trường không sửa được mẫu.
    await api(t.app, engineer).put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: [] }).expect(403);
    await api(t.app, chief).put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['thoiTiet', 'khongCoTruongNay'] }).expect(400);
    const saved = await api(t.app, chief)
      .put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['thoiTiet', 'congViec', 'nhanLuc', 'vatTu'], canCu: 'Biên bản thống nhất mẫu nhật ký giả lập 01/BB' })
      .expect(200);
    expect(saved.body).toMatchObject({ laMacDinh: false, truongBatBuoc: ['thoiTiet', 'congViec', 'nhanLuc', 'vatTu'], canCu: 'Biên bản thống nhất mẫu nhật ký giả lập 01/BB', trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });

    await api(t.app, engineer)
      .put(`/nhat-ky/${draft.body.id}`, { thoiTiet: { sang: 'Nắng' }, congViec: [{ moTa: 'Gia công cốt thép' }], nhanLuc: [{ ten: 'Thợ sắt', soLuong: '6' }] })
      .expect(200);
    const stillMissing = await api(t.app, engineer).post(`/nhat-ky/${draft.body.id}/gui-xac-nhan`).expect(400);
    expect(stillMissing.body.chiTiet).toEqual(['Thiếu: Vật tư đưa vào sử dụng.']);

    await api(t.app, engineer)
      .put(`/nhat-ky/${draft.body.id}`, {
        thoiTiet: { sang: 'Nắng' }, congViec: [{ moTa: 'Gia công cốt thép' }], nhanLuc: [{ ten: 'Thợ sắt', soLuong: '6' }], vatTu: [{ ten: 'Thép D16', soLuong: '1.25', donVi: 'tấn' }],
      })
      .expect(200);
    const sent = await api(t.app, engineer).post(`/nhat-ky/${draft.body.id}/gui-xac-nhan`).expect(201);
    expect(sent.body.status).toBe('CHO_XAC_NHAN');
    expect(sent.body.submittedAt).not.toBeNull();

    // Đã gửi thì không sửa đè, không xóa, không gửi lại.
    await api(t.app, engineer).put(`/nhat-ky/${draft.body.id}`, { congViec: [] }).expect(409);
    await api(t.app, engineer).delete(`/nhat-ky/${draft.body.id}`).expect(409);
    await api(t.app, engineer).post(`/nhat-ky/${draft.body.id}/gui-xac-nhan`).expect(409);
  });

  it('M2: nháp chỉ người lập thấy và sửa; nhật ký đã gửi thì người trong dự án thấy, người lập khác không sửa được', async () => {
    const draft = await api(t.app, engineer2).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-25' })).expect(201);
    await api(t.app, chief).get(`/nhat-ky/${draft.body.id}`).expect(404);
    await api(t.app, engineer).put(`/nhat-ky/${draft.body.id}`, { congViec: [] }).expect(404);
    const listBefore = (await api(t.app, chief).get(`/du-an/${projectId}/nhat-ky?tuNgay=2026-11-25&denNgay=2026-11-25`).expect(200)).body;
    expect(listBefore.map((d: { id: string }) => d.id)).not.toContain(draft.body.id);

    // Mẫu của dự án (bài trước) cần vật tư: nhật ký này có đủ.
    await api(t.app, engineer2).post(`/nhat-ky/${draft.body.id}/gui-xac-nhan`).expect(201);
    const listAfter = (await api(t.app, chief).get(`/du-an/${projectId}/nhat-ky?tuNgay=2026-11-25&denNgay=2026-11-25`).expect(200)).body;
    expect(listAfter).toHaveLength(1);
    expect(listAfter[0]).toMatchObject({ id: draft.body.id, status: 'CHO_XAC_NHAN', nguoiLap: 'Người dùng giả lập', soDong: { congViec: 1, nhanLucThietBi: 2, vatTu: 1 } });
    await api(t.app, chief).get(`/nhat-ky/${draft.body.id}`).expect(200);
    // Chỉ huy trưởng không có quyền lập nhật ký (xác nhận làm ở việc M2-2).
    await api(t.app, chief).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-19' })).expect(403);

    // Xóa nháp của mình thì được, có ghi lịch sử.
    const mine = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-18' })).expect(201);
    await api(t.app, engineer).delete(`/nhat-ky/${mine.body.id}`).expect(200);
    await api(t.app, engineer).get(`/nhat-ky/${mine.body.id}`).expect(404);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'SiteDiary', entityId: mine.body.id, action: 'XOA_NHAP' } })).toBe(1);
  });

  it('M2 bài 8 (phạm vi): người của dự án khác không thấy, không lập được nhật ký của dự án này', async () => {
    const sent = (await api(t.app, chief).get(`/du-an/${projectId}/nhat-ky?trangThai=CHO_XAC_NHAN`).expect(200)).body;
    expect(sent.length).toBeGreaterThan(0);
    await api(t.app, outsider).get(`/nhat-ky/${sent[0].id}`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/nhat-ky`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/nhat-ky/mau`).expect(404);
    await api(t.app, outsider).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-17' })).expect(404);
    expect((await api(t.app, outsider).get(`/du-an/${otherProjectId}/nhat-ky`).expect(200)).body).toEqual([]);
  });

  it('M2: kiểm tra dữ liệu vào — ngày chưa đến, khối lượng âm hoặc số thực, hạng mục và dòng BOQ ngoài dự án', async () => {
    const post = (extra: Record<string, unknown>) => api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-16', ...extra }));
    expect((await post({ ngay: '2099-01-01' }).expect(400)).body.message).toBe('Không lập nhật ký cho ngày chưa đến.');
    await post({ congViec: [{ moTa: 'Đắp nền', khoiLuong: '-1' }] }).expect(400);
    await post({ congViec: [{ moTa: 'Đắp nền', khoiLuong: 12.5 }] }).expect(400);
    await post({ congViec: [{ moTa: 'Đắp nền', lyTrinhTu: 'Km1+300', lyTrinhDen: 'Km1+250' }] }).expect(400);
    await post({ congViec: [{ moTa: 'Đắp nền', lyTrinhTu: '1250' }] }).expect(400);
    const foreignWbs = await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'T9', name: 'Trụ T9', kind: 'TRU' } });
    expect((await post({ congViec: [{ moTa: 'Đắp nền', hangMucId: foreignWbs.id }] }).expect(400)).body.message).toBe('Có hạng mục không thuộc dự án này.');
    expect((await post({ congViec: [{ moTa: 'Đắp nền', dongBoqKey: randomUUID() }] }).expect(400)).body.message).toBe('Có dòng BOQ không thuộc hợp đồng của nhật ký.');
    expect((await post({ hopDongId: null, congViec: [{ moTa: 'Đắp nền', dongBoqKey: lineKey }] }).expect(400)).body.message).toBe('Chọn dòng BOQ thì nhật ký phải gắn hợp đồng.');
    expect((await post({ thietBi: [{ ten: 'Máy đào', soLuong: '1', donViThiCongId: randomUUID() }] }).expect(400)).body.message).toBe('Có đơn vị thi công không có trong danh mục đối tác.');
    // Không lần nào ở trên tạo ra nhật ký.
    expect(await t.prisma.siteDiary.count({ where: { projectId, date: new Date('2026-11-16') } })).toBe(0);
  });

  it('M2: ảnh hiện trường đính vào nhật ký có mã băm, thời điểm chụp và tọa độ', async () => {
    const diary = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, body({ ngay: '2026-11-15' })).expect(201);
    const photo = await api(t.app, engineer)
      .upload('/tep', Buffer.from('anh-gia-lap'), 'tru-t2.jpg', { doiTuong: 'SiteDiary', doiTuongId: diary.body.id, thoiDiemChup: '2026-11-15T08:30:00+07:00', viDo: '21.028511', kinhDo: '105.804817' })
      .expect(201);
    expect(photo.body).toMatchObject({ fileName: 'tru-t2.jpg', latitude: '21.028511', longitude: '105.804817', capturedAt: '2026-11-15T01:30:00.000Z' });
    expect(photo.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    await api(t.app, engineer).upload('/tep', Buffer.from('x'), 'x.jpg', { doiTuong: 'SiteDiary', doiTuongId: diary.body.id, viDo: 'abc' }).expect(400);
    // Người không có quyền lập nhật ký không đính được ảnh; người dự án khác không thấy tệp.
    await api(t.app, chief).upload('/tep', Buffer.from('x'), 'x.jpg', { doiTuong: 'SiteDiary', doiTuongId: diary.body.id }).expect(403);
    await api(t.app, outsider).get(`/tep/${photo.body.id}`).expect(404);
  });
});

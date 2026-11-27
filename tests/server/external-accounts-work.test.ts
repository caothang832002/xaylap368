// M8-4 (docs/46 mục M8, ghi chú M8-2): mở thêm phần việc cho tài khoản ngoài — tệp đính kèm của đúng mục mình được xem, BOQ của
// hợp đồng mình, ký biên bản nghiệm thu bằng tài khoản, tự đổi mật khẩu. Mỗi phần mở thêm đều kiểm "không thấy phần của bên khác".
// Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { externalAttachmentAllowed } from '../../app/server/src/access/external-access.js';
import { INTERNAL_SIGN_ROLES, SIGN_ROLE_OF_SYSTEM_ROLE } from '../../app/server/src/acceptance/acceptance-signing.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const ctx = (role: 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU' | 'THAU_PHU'): UserContext => ({ userId: 'u', username: 'u', fullName: 'U', roles: [{ role, projectId: 'p1' }], grants: [], external: true, partnerId: null });

describe('M8-4: cấu hình tệp và vai trò ký của tài khoản ngoài (hàm thuần)', () => {
  it('tệp: mỗi vai trò ngoài chỉ chạm tới loại đối tượng mở cho mình; không vai trò nào chạm tới hồ sơ nhân sự, bảo lãnh, tạm ứng, kho', () => {
    expect(externalAttachmentAllowed(ctx('TU_VAN_GIAM_SAT'), 'SiteDiary', 'read')).toBe(true);
    expect(externalAttachmentAllowed(ctx('TU_VAN_GIAM_SAT'), 'Contract', 'read')).toBe(false);
    expect(externalAttachmentAllowed(ctx('CHU_DAU_TU'), 'Contract', 'read')).toBe(true);
    expect(externalAttachmentAllowed(ctx('THAU_PHU'), 'Contract', 'read')).toBe(true);
    expect(externalAttachmentAllowed(ctx('THAU_PHU'), 'SiteDiary', 'read')).toBe(false);
    expect(externalAttachmentAllowed(ctx('TU_VAN_GIAM_SAT'), 'SubmittalRound', 'write')).toBe(true);
    expect(externalAttachmentAllowed(ctx('TU_VAN_GIAM_SAT'), 'SiteDiary', 'write')).toBe(false);
    expect(externalAttachmentAllowed(ctx('THAU_PHU'), 'Contract', 'write')).toBe(false);
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'] as const) {
      for (const type of ['KeyPersonnel', 'Guarantee', 'Advance', 'InsurancePolicy', 'CompletionItem', 'DrawingRevision', 'KhongCo']) {
        expect(externalAttachmentAllowed(ctx(role), type, 'read'), `${role} ${type}`).toBe(false);
        expect(externalAttachmentAllowed(ctx(role), type, 'write'), `${role} ${type}`).toBe(false);
      }
    }
    // Tài khoản trong công ty không bị lớp này chặn.
    expect(externalAttachmentAllowed({ ...ctx('THAU_PHU'), external: false }, 'KeyPersonnel', 'write')).toBe(true);
  });

  it('ký nghiệm thu: tư vấn giám sát, chủ đầu tư ký với tư cách của mình; chỉ chỉ huy trưởng là vai trò không ai ghi nhận thay', () => {
    expect(SIGN_ROLE_OF_SYSTEM_ROLE).toEqual({ CHI_HUY_TRUONG: 'CHI_HUY_TRUONG', TU_VAN_GIAM_SAT: 'TU_VAN_GIAM_SAT', CHU_DAU_TU: 'CHU_DAU_TU' });
    expect(INTERNAL_SIGN_ROLES).toEqual(['CHI_HUY_TRUONG']);
  });
});

describe.skipIf(!hasDatabase)('M8-4: phần việc mở thêm cho tài khoản ngoài (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let admin: TestUser;
  let editor: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let tvgs: TestUser;
  let owner: TestUser;
  let sub: TestUser;
  let subUsername: string;
  let mainContract: ContractFixture;
  let subContract: ContractFixture;
  let otherSubContract: ContractFixture;
  let lineKey: string;
  const PASSWORD = 'mat-khau-gia-lap-ngoai';

  const inviteAndLogin = async (body: Record<string, unknown>) => {
    const username = uniq('ngoai');
    const created = (await api(t.app, admin).post('/tai-khoan-ngoai', { tenDangNhap: username, hoTen: `Người ngoài giả lập ${body.vaiTro as string}`, matKhau: PASSWORD, duAnId: projectId, ...body }).expect(201)).body;
    const token = (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD }).expect(200)).body.token as string;
    return { user: { id: created.id as string, token }, username };
  };
  const upload = (user: TestUser, doiTuong: string, doiTuongId: string, name: string) => api(t.app, user).upload('/tep', Buffer.from(`tệp giả lập ${name} ${Math.random()}`), name, { doiTuong, doiTuongId });
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (phần việc tài khoản ngoài)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (phần việc ngoài)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const sub1 = await createPartner(t.prisma, 'Thầu phụ giả lập A', ['THAU_PHU']);
    const sub2 = await createPartner(t.prisma, 'Thầu phụ giả lập B', ['THAU_PHU']);
    mainContract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-PVN-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '9000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    lineKey = (await api(t.app, editor).post(`/phien-ban/${mainContract.versions[0].id}/boq`, { phanId: mainContract.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' }).expect(201)).body.lineKey;
    await activateViaApi(t.app, editor, director, mainContract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const subBody = (so: string, benNhanId: string) => ({ chieu: 'GIAO_THAU', so, ngayKy: '2026-08-10', benGiaoId: self.id, benNhanId, giaTri: '900000000', hopDongChaId: mainContract.id, phan: [{ ma: 'P1', ten: 'Thi công thân trụ', loaiGia: 'DON_GIA_CO_DINH' }] });
    subContract = await createContractViaApi(t.app, editor, projectId, subBody('HĐTP-PVN-01', sub1.id));
    otherSubContract = await createContractViaApi(t.app, editor, projectId, subBody('HĐTP-PVN-02', sub2.id));
    for (const c of [subContract, otherSubContract]) {
      await api(t.app, editor).post(`/phien-ban/${c.versions[0].id}/boq`, { phanId: c.parts[0].id, noiDung: 'Bê tông thân trụ C30 (giao thầu)', donVi: 'm3', khoiLuong: '100', donGia: '2000000' }).expect(201);
    }

    tvgs = (await inviteAndLogin({ vaiTro: 'TU_VAN_GIAM_SAT' })).user;
    owner = (await inviteAndLogin({ vaiTro: 'CHU_DAU_TU', doiTacId: investor.id })).user;
    const s = await inviteAndLogin({ vaiTro: 'THAU_PHU', doiTacId: sub1.id });
    sub = s.user;
    subUsername = s.username;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('BOQ: thầu phụ chỉ xem BOQ đã hiệu lực của hợp đồng mình, đơn giá vẫn bị che; chủ đầu tư xem BOQ hợp đồng nhận thầu; không ai xem BOQ của bên khác', async () => {
    // Phiên bản giao thầu còn nháp: thầu phụ chưa thấy gì.
    expect((await api(t.app, sub).get(`/hop-dong/${subContract.id}/boq`).expect(200)).body).toMatchObject({ phienBan: null, dong: [] });
    await api(t.app, sub).get(`/hop-dong/${subContract.id}/boq?phienBanId=${subContract.versions[0].id}`).expect(404);
    expect((await api(t.app, sub).get(`/hop-dong/${subContract.id}`).expect(200)).body.versions).toEqual([]);
    await activateViaApi(t.app, editor, director, subContract.versions[0].id, { ngayHieuLuc: '2026-08-10' });
    await activateViaApi(t.app, editor, director, otherSubContract.versions[0].id, { ngayHieuLuc: '2026-08-10' });

    const own = (await api(t.app, sub).get(`/hop-dong/${subContract.id}/boq`).expect(200)).body;
    expect(own.phienBan.id).toBe(subContract.versions[0].id);
    expect(own.dong).toHaveLength(1);
    expect(own.dong[0]).toMatchObject({ description: 'Bê tông thân trụ C30 (giao thầu)', unitPrice: null, amount: null, daCheDonGia: true });
    expect(own.tong).toBeNull();
    expect((await api(t.app, sub).get(`/hop-dong/${subContract.id}`).expect(200)).body.versions).toHaveLength(1);
    await api(t.app, sub).get(`/hop-dong/${mainContract.id}/boq`).expect(404);
    await api(t.app, sub).get(`/hop-dong/${otherSubContract.id}/boq`).expect(404);
    // Không mượn mã phiên bản của hợp đồng khác để xem.
    await api(t.app, sub).get(`/hop-dong/${subContract.id}/boq?phienBanId=${otherSubContract.versions[0].id}`).expect(404);
    await api(t.app, sub).get(`/hop-dong/${subContract.id}/boq?phienBanId=${mainContract.versions[0].id}`).expect(404);

    const main = (await api(t.app, owner).get(`/hop-dong/${mainContract.id}/boq`).expect(200)).body;
    expect(main.dong[0]).toMatchObject({ unitPrice: '2500000', amount: '2000000000' });
    await api(t.app, owner).get(`/hop-dong/${subContract.id}/boq`).expect(404);
    await api(t.app, tvgs).get(`/hop-dong/${mainContract.id}/boq`).expect(403);

    // Nhật ký truy cập ghi cả lượt xem của tài khoản ngoài.
    const logged = (await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${sub.id}&loai=XEM_NHAY_CAM`).expect(200)).body;
    expect(logged.tong).toBe(2); // hai lần gọi thành công BOQ của chính mình; các lần 404 không ghi
    expect(logged.dong[0]).toMatchObject({ nhom: 'DON_GIA', duAnId: projectId, taiKhoanNgoai: true, chiTiet: { taiKhoanNgoai: true, duocXemDonGiaGiaoThau: false } });
  });

  it('tệp đính kèm: tài khoản ngoài chỉ lấy được tệp của mục mình được xem; tệp hợp đồng, hồ sơ nhân sự của bên khác thì không', async () => {
    const mainFile = (await upload(editor, 'Contract', mainContract.id, 'hop-dong-chinh.pdf').expect(201)).body;
    const subFile = (await upload(editor, 'Contract', subContract.id, 'hop-dong-thau-phu-a.pdf').expect(201)).body;
    const otherSubFile = (await upload(editor, 'Contract', otherSubContract.id, 'hop-dong-thau-phu-b.pdf').expect(201)).body;
    const person = await t.prisma.keyPersonnel.create({ data: { projectId, personName: 'Nhân sự giả lập', role: 'CHI_HUY_TRUONG' } });
    const personFile = (await upload(editor, 'KeyPersonnel', person.id, 'chung-chi.pdf').expect(201)).body;
    const diaryBody = { khoaDongBo: randomUUID(), ngay: '2026-10-05', ca: 'CA_NGAY', hopDongId: mainContract.id, thoiTiet: { sang: 'Nắng' }, congViec: [{ viTri: 'Trụ T2', moTa: 'Đổ bê tông' }], nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }], thietBi: [{ ten: 'Cẩu', soLuong: '1' }] };
    const diary = (await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, diaryBody).expect(201)).body;
    const diaryFile = (await upload(engineer, 'SiteDiary', diary.id, 'anh-hien-truong.jpg').expect(201)).body;

    // Nhật ký còn nháp: tư vấn giám sát chưa thấy nhật ký nên chưa lấy được ảnh.
    await api(t.app, tvgs).get(`/tep/${diaryFile.id}`).expect(404);
    await api(t.app, tvgs).get(`/tep?doiTuong=SiteDiary&doiTuongId=${diary.id}`).expect(404);
    await api(t.app, engineer).post(`/nhat-ky/${diary.id}/gui-xac-nhan`).expect(201);
    expect(ids((await api(t.app, tvgs).get(`/tep?doiTuong=SiteDiary&doiTuongId=${diary.id}`).expect(200)).body)).toEqual([diaryFile.id]);
    await api(t.app, tvgs).get(`/tep/${diaryFile.id}`).expect(200);
    expect((await api(t.app, owner).get(`/tep/${diaryFile.id}/kiem-tra`).expect(200)).body.toanVen).toBe(true);

    // Tệp hợp đồng: tư vấn giám sát không; chủ đầu tư chỉ hợp đồng nhận thầu; thầu phụ chỉ hợp đồng của mình.
    await api(t.app, tvgs).get(`/tep/${mainFile.id}`).expect(403);
    await api(t.app, owner).get(`/tep/${mainFile.id}`).expect(200);
    await api(t.app, owner).get(`/tep/${subFile.id}`).expect(404);
    await api(t.app, owner).get(`/tep?doiTuong=Contract&doiTuongId=${subContract.id}`).expect(404);
    await api(t.app, sub).get(`/tep/${subFile.id}`).expect(200);
    expect(ids((await api(t.app, sub).get(`/tep?doiTuong=Contract&doiTuongId=${subContract.id}`).expect(200)).body)).toEqual([subFile.id]);
    await api(t.app, sub).get(`/tep/${mainFile.id}`).expect(404);
    await api(t.app, sub).get(`/tep/${otherSubFile.id}`).expect(404);
    await api(t.app, sub).get(`/tep/${otherSubFile.id}/kiem-tra`).expect(404);
    await api(t.app, sub).get(`/tep/${diaryFile.id}`).expect(403);
    // Hồ sơ nhân sự: không tài khoản ngoài nào lấy được, dù cùng dự án.
    for (const user of [tvgs, owner, sub]) {
      await api(t.app, user).get(`/tep/${personFile.id}`).expect(403);
      await api(t.app, user).get(`/tep?doiTuong=KeyPersonnel&doiTuongId=${person.id}`).expect(403);
    }

    // Đính kèm: bên giám sát kèm văn bản trả lời vào đề trình; không kèm được vào nhật ký, hợp đồng; thầu phụ không đính kèm.
    const submittal = (await api(t.app, engineer).post(`/du-an/${projectId}/de-trinh`, { loai: 'VAT_LIEU', tieuDe: 'Thép D16 lô 05 (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập' }).expect(201)).body;
    await upload(tvgs, 'Submittal', submittal.id, 'tra-loi.pdf').expect(404); // đề trình còn nháp
    await api(t.app, engineer).post(`/de-trinh/${submittal.id}/gui`, { noiDung: 'Trình chứng chỉ', hanTraLoi: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) }).expect(201);
    const reply = (await upload(tvgs, 'Submittal', submittal.id, 'tra-loi.pdf').expect(201)).body;
    expect(reply).toMatchObject({ entityType: 'Submittal', uploadedById: tvgs.id });
    await upload(tvgs, 'SiteDiary', diary.id, 'chen-anh.jpg').expect(403);
    await upload(owner, 'Contract', mainContract.id, 'chen-hop-dong.pdf').expect(403);
    await upload(sub, 'Contract', subContract.id, 'chen-hop-dong.pdf').expect(403);
    // Người trong công ty vẫn lấy tệp như cũ.
    await api(t.app, editor).get(`/tep/${personFile.id}`).expect(200);
    await api(t.app, chief).get(`/tep/${reply.id}`).expect(200);
  });

  it('ký nghiệm thu bằng tài khoản ngoài: đúng tư cách của mình, bắt buộc kèm tệp đã ký, không "duyệt nội bộ", không ký thay bên khác', async () => {
    const path = (id: string, action: string) => `/nghiem-thu/bien-ban/${id}/${action}`;
    const draft = async (so: string) => (await api(t.app, engineer).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, { hopDongId: mainContract.id, loai: 'CONG_VIEC', so, ngay: '2026-10-10', viTri: 'Trụ T2', ketLuan: 'DAT', dong: [{ dongBoqKey: lineKey, khoiLuong: '10' }] }).expect(201)).body as { id: string };
    const record = await draft('BB-PVN-01');
    // Biên bản còn nháp: tài khoản ngoài chưa thấy, chưa ký được.
    await api(t.app, tvgs).post(path(record.id, 'ky'), { hinhThuc: 'KY_DIEN_TU' }).expect(404);
    await api(t.app, engineer).post(path(record.id, 'trinh-ky')).expect(201);
    expect((await api(t.app, chief).post(path(record.id, 'ky'), { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('CHO_KY'); // mặc định còn cần tư vấn giám sát

    await api(t.app, sub).post(path(record.id, 'ky'), { hinhThuc: 'KY_DIEN_TU' }).expect(403);
    const noInternal = await api(t.app, tvgs).post(path(record.id, 'ky'), { hinhThuc: 'DUYET_NOI_BO' }).expect(400);
    expect(noInternal.body.message).toMatch(/Tài khoản ngoài ký bằng hình thức ký điện tử hoặc bản giấy quét/);
    await api(t.app, tvgs).post(path(record.id, 'ky'), { hinhThuc: 'KY_DIEN_TU' }).expect(400); // thiếu tệp (PL-16)
    await api(t.app, tvgs).post(path(record.id, 'ky'), { hinhThuc: 'KY_DIEN_TU', vaiTro: 'CHU_DAU_TU', nguoiKy: 'Ký thay' }).expect(403); // không ký thay chủ đầu tư
    const file = (await upload(tvgs, 'AcceptanceRecord', record.id, 'bien-ban-da-ky.pdf').expect(201)).body;
    const signed = (await api(t.app, tvgs).post(path(record.id, 'ky'), { hinhThuc: 'BAN_GIAY_QUET', tepDinhKemId: file.id, yKien: 'Đồng ý nghiệm thu (giả lập)' }).expect(201)).body;
    expect(signed.status).toBe('DA_KY');
    const signature = signed.signatures.find((s: { role: string }) => s.role === 'TU_VAN_GIAM_SAT');
    expect(signature).toMatchObject({ userId: tvgs.id, onBehalf: false, form: 'BAN_GIAY_QUET', attachmentId: file.id, signerName: 'Người ngoài giả lập TU_VAN_GIAM_SAT', decision: 'KY' });
    await api(t.app, tvgs).post(path(record.id, 'ky'), { hinhThuc: 'BAN_GIAY_QUET', tepDinhKemId: file.id }).expect(409);
    // Ký xong vẫn sinh nghĩa vụ lập hóa đơn như khi người trong công ty ghi nhận (PL-10).
    expect(await t.prisma.invoiceObligation.count({ where: { contractId: mainContract.id } })).toBeGreaterThanOrEqual(1);

    // Chủ đầu tư trả lại một biên bản khác, phải ghi lý do; biên bản về nháp nên họ không còn thấy.
    const second = await draft('BB-PVN-02');
    await api(t.app, engineer).post(path(second.id, 'trinh-ky')).expect(201);
    await api(t.app, owner).post(path(second.id, 'tra-lai'), {}).expect(400);
    const returned = (await api(t.app, owner).post(path(second.id, 'tra-lai'), { yKien: 'Thiếu kết quả thí nghiệm (giả lập)' }).expect(201)).body;
    expect(returned.status).toBe('NHAP');
    expect(returned.signatures.at(-1)).toMatchObject({ role: 'CHU_DAU_TU', decision: 'TRA_LAI', userId: owner.id, onBehalf: false });
    await api(t.app, owner).get(`/nghiem-thu/bien-ban/${second.id}`).expect(404);

    // Dự án chưa mời tài khoản, hoặc bên ngoài ký giấy: người trong công ty vẫn ghi nhận thay theo tệp như trước (M3-2).
    const third = await draft('BB-PVN-03');
    await api(t.app, engineer).post(path(third.id, 'trinh-ky')).expect(201);
    const scan = (await upload(chief, 'AcceptanceRecord', third.id, 'ban-quet.pdf').expect(201)).body;
    const onBehalf = (await api(t.app, chief).post(path(third.id, 'ky'), { hinhThuc: 'BAN_GIAY_QUET', vaiTro: 'TU_VAN_GIAM_SAT', nguoiKy: 'Kỹ sư giám sát giả lập', tepDinhKemId: scan.id }).expect(201)).body;
    expect(onBehalf.signatures.at(-1)).toMatchObject({ role: 'TU_VAN_GIAM_SAT', onBehalf: true, userId: chief.id });
  });

  // M8-8: mở thêm đúng một đường dẫn chỉ đọc cho bên giám sát.
  it('M8-8 cây hạng mục: tư vấn giám sát, chủ đầu tư đọc được cây hạng mục của dự án được mời; không đọc được của dự án khác; thầu phụ không đọc được; không ai thêm, sửa được', async () => {
    const bridge = (await api(t.app, editor).post(`/du-an/${projectId}/hang-muc`, { ma: 'C1', ten: 'Cầu giả lập số 1', loai: 'CAU' }).expect(201)).body;
    await api(t.app, editor).post(`/du-an/${projectId}/hang-muc`, { nutChaId: bridge.id, ma: 'T2', ten: 'Trụ T2 giả lập', loai: 'TRU' }).expect(201);
    const otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (không mời tài khoản ngoài)');
    const otherEditor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: otherProjectId }]);
    await api(t.app, otherEditor).post(`/du-an/${otherProjectId}/hang-muc`, { ma: 'K1', ten: 'Hạng mục của dự án khác', loai: 'CAU' }).expect(201);

    for (const user of [tvgs, owner]) {
      const tree = (await api(t.app, user).get(`/du-an/${projectId}/hang-muc`).expect(200)).body;
      expect(tree).toHaveLength(1);
      expect(tree[0]).toMatchObject({ code: 'C1', name: 'Cầu giả lập số 1' });
      expect(tree[0].children.map((n: { name: string }) => n.name)).toEqual(['Trụ T2 giả lập']);
      // Cây chỉ có mã, tên, loại, lý trình: không có khối lượng, đơn giá, số tiền.
      expect(JSON.stringify(tree)).not.toMatch(/unitPrice|amount|quantity|donGia|giaTri/);
      // Không thấy phần của bên khác: dự án không được mời.
      await api(t.app, user).get(`/du-an/${otherProjectId}/hang-muc`).expect(404);
      // Chỉ đọc: thêm, sửa vẫn đóng với tài khoản ngoài.
      await api(t.app, user).post(`/du-an/${projectId}/hang-muc`, { ma: 'X', ten: 'Không được thêm', loai: 'CAU' }).expect(403);
      await api(t.app, user).patch(`/hang-muc/${bridge.id}`, { ten: 'Không được sửa' }).expect(403);
    }
    await api(t.app, sub).get(`/du-an/${projectId}/hang-muc`).expect(403);
    expect((await api(t.app, editor).get(`/du-an/${projectId}/hang-muc`).expect(200)).body[0].name).toBe('Cầu giả lập số 1');
  });

  it('đổi mật khẩu: tự đổi phải đúng mật khẩu cũ; quản trị đặt lại cho người khác; đều ghi nhật ký, không ghi mật khẩu', async () => {
    await api(t.app, sub).post('/toi/doi-mat-khau', { matKhauCu: 'sai-mat-khau-cu', matKhauMoi: 'mat-khau-moi-gia-lap' }).expect(400);
    await api(t.app, sub).post('/toi/doi-mat-khau', { matKhauCu: PASSWORD, matKhauMoi: 'ngan' }).expect(400);
    await api(t.app, sub).post('/toi/doi-mat-khau', { matKhauCu: PASSWORD, matKhauMoi: PASSWORD }).expect(400);
    await api(t.app).post('/toi/doi-mat-khau', { matKhauCu: PASSWORD, matKhauMoi: 'mat-khau-moi-gia-lap' }).expect(401);
    expect((await api(t.app, sub).post('/toi/doi-mat-khau', { matKhauCu: PASSWORD, matKhauMoi: 'mat-khau-moi-gia-lap' }).expect(200)).body).toEqual({ daDoi: true });
    await api(t.app).post('/dang-nhap', { tenDangNhap: subUsername, matKhau: PASSWORD }).expect(401);
    await api(t.app).post('/dang-nhap', { tenDangNhap: subUsername, matKhau: 'mat-khau-moi-gia-lap' }).expect(200);

    await api(t.app, chief).post(`/nguoi-dung/${sub.id}/dat-lai-mat-khau`, { matKhauMoi: 'mat-khau-dat-lai-1' }).expect(403);
    await api(t.app, admin).post(`/nguoi-dung/${admin.id}/dat-lai-mat-khau`, { matKhauMoi: 'mat-khau-dat-lai-1' }).expect(403);
    await api(t.app, admin).post(`/nguoi-dung/${sub.id}/dat-lai-mat-khau`, { matKhauMoi: 'ngan' }).expect(400);
    await api(t.app, admin).post(`/nguoi-dung/${sub.id}/dat-lai-mat-khau`, { matKhauMoi: 'mat-khau-dat-lai-1' }).expect(201);
    await api(t.app).post('/dang-nhap', { tenDangNhap: subUsername, matKhau: 'mat-khau-moi-gia-lap' }).expect(401);
    await api(t.app).post('/dang-nhap', { tenDangNhap: subUsername, matKhau: 'mat-khau-dat-lai-1' }).expect(200);

    const own = (await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${sub.id}&loai=DOI_MAT_KHAU`).expect(200)).body;
    expect(own.tong).toBe(1);
    expect(own.dong[0]).toMatchObject({ tenLoai: 'Tự đổi mật khẩu', chiTiet: { taiKhoanNgoai: true } });
    const resets = ((await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${admin.id}&loai=DOI_QUYEN&soDong=200`).expect(200)).body.dong as { chiTiet: { thaoTac: string; doiTuong: { id: string } } }[]).filter((r) => r.chiTiet.thaoTac === 'DAT_LAI_MAT_KHAU' && r.chiTiet.doiTuong.id === sub.id);
    expect(resets).toHaveLength(1);
    const all = (await api(t.app, admin).get(`/nhat-ky-truy-cap?tenDangNhap=${subUsername}&soDong=200`).expect(200)).body;
    expect(JSON.stringify([all, resets])).not.toMatch(/mat-khau-moi-gia-lap|mat-khau-dat-lai-1|mat-khau-gia-lap-ngoai/);
  });
});

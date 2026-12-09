// M8-3 (docs/46 mục M8): dữ liệu cá nhân (PL-17) và sổ đăng ký chức năng AI (PL-18). Cả hai yêu cầu đều CHUA-DOI-CHIEU.
// Bài bắt buộc của đặc tả:
// - TC-PL-016: dự án chưa bật cờ thì lời gọi AI ngoài bị chặn.
// - Xóa dữ liệu cá nhân theo yêu cầu giữ lại phần pháp luật buộc lưu (đánh dấu, không xóa chứng từ).
// Dữ liệu trong tệp này đều là giả lập.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerAiProvider, type AiProvider } from '../../app/server/src/ai/ai-provider.js';
import { AI_FUNCTIONS, AI_RISK_LEVELS, findAiFunction, registrationGaps } from '../../app/server/src/ai/ai-registry.js';
import {
  ERASED_USER_NAME, KEY_PERSONNEL_ERASED_FIELDS, mayAnonymizeUser, NOT_USER_REFERENCES, PERSONAL_DATA_INVENTORY, RETENTION_UNDETERMINED, splitReference, subjectLabel, USER_DOCUMENT_REFERENCES,
  USER_REFERENCES_APPEND_ONLY, USER_REFERENCES_DELETED,
} from '../../app/server/src/privacy/personal-data.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

/** "Bảng.cột" của mọi cột trong schema.prisma. */
function schemaFields(): Set<string> {
  const schema = readFileSync(new URL('../../app/server/prisma/schema.prisma', import.meta.url), 'utf8');
  const out = new Set<string>();
  for (const match of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    for (const line of match[2].split('\n').map((l) => l.trim())) {
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
      out.add(`${match[1]}.${line.split(/\s+/)[0]}`);
    }
  }
  return out;
}

describe('M8-3, PL-17: bảng kê dữ liệu cá nhân (cấu hình)', () => {
  const fields = schemaFields();

  it('mọi cột trỏ tới người dùng trong lược đồ đều đã phân loại: giữ (chứng từ, vết), xóa, sổ chỉ thêm, hoặc không phải người dùng', () => {
    const classified = new Set([...USER_DOCUMENT_REFERENCES, ...USER_REFERENCES_DELETED, ...USER_REFERENCES_APPEND_ONLY, ...Object.keys(NOT_USER_REFERENCES)]);
    const userLike = [...fields].filter((f) => /\.(userId|authorId|[A-Za-z]+ById)$/.test(f));
    expect(userLike.length).toBeGreaterThan(80);
    // Thêm bảng có cột trỏ tới người dùng mà quên khai báo ở src/privacy/personal-data.ts thì bài này hỏng.
    expect(userLike.filter((f) => !classified.has(f))).toEqual([]);
    // Không khai báo cột không còn trong lược đồ; không cột nào nằm ở hai nhóm.
    expect([...classified].filter((f) => !fields.has(f))).toEqual([]);
    expect(classified.size).toBe(USER_DOCUMENT_REFERENCES.length + USER_REFERENCES_DELETED.length + USER_REFERENCES_APPEND_ONLY.length + Object.keys(NOT_USER_REFERENCES).length);
    expect(splitReference('SiteDiaryConfirmation.userId')).toEqual({ model: 'SiteDiaryConfirmation', delegate: 'siteDiaryConfirmation', field: 'userId' });
  });

  it('bảng kê: mọi cột nêu tên đều có thật; đủ ba loại chủ thể; thời hạn lưu KHÔNG tự đặt con số (chờ pháp chế)', () => {
    const listed = PERSONAL_DATA_INVENTORY.flatMap((e) => e.truong);
    expect(listed.filter((f) => !fields.has(f))).toEqual([]);
    expect(new Set(PERSONAL_DATA_INVENTORY.map((e) => e.chuThe))).toEqual(new Set(['NGUOI_DUNG', 'NHAN_SU_CHU_CHOT', 'NHAN_VIEN', 'NGUOI_KHAC']));
    expect(new Set(PERSONAL_DATA_INVENTORY.map((e) => e.ma)).size).toBe(PERSONAL_DATA_INVENTORY.length);
    for (const e of PERSONAL_DATA_INVENTORY) {
      expect(e.thoiHanLuu, e.ma).toBe(RETENTION_UNDETERMINED);
      expect(e.thoiHanLuu, e.ma).not.toMatch(/\d+\s*(năm|tháng|ngày)/);
      expect(e.mucDich.length, e.ma).toBeGreaterThan(10);
    }
    // Phần lý lịch bị xóa của nhân sự chủ chốt khớp với nhóm khai "xóa" trong bảng kê.
    expect(PERSONAL_DATA_INVENTORY.find((e) => e.ma === 'NHAN_SU_LY_LICH')).toMatchObject({ khiXoa: 'XOA', truong: KEY_PERSONNEL_ERASED_FIELDS.map((f) => `KeyPersonnel.${f}`) });
    expect(PERSONAL_DATA_INVENTORY.find((e) => e.ma === 'NHAT_KY_TRUY_CAP')?.khiXoa).toBe('GIU_VA_DANH_DAU');
  });

  it('họ tên chỉ được ẩn danh khi người đó không còn gắn với chứng từ, vết thao tác nào; nhãn chủ thể không chứa họ tên', () => {
    expect(mayAnonymizeUser([{ bang: 'Contract', truong: 'createdById', soDong: 0 }])).toBe(true);
    expect(mayAnonymizeUser([{ bang: 'Contract', truong: 'createdById', soDong: 0 }, { bang: 'SiteDiary', truong: 'authorId', soDong: 1 }])).toBe(false);
    expect(subjectLabel('NGUOI_DUNG', '12345678-aaaa-bbbb-cccc-123456789012')).toBe('Người dùng #12345678');
    expect(subjectLabel('NHAN_SU_CHU_CHOT', '12345678-aaaa-bbbb-cccc-123456789012')).toBe('Nhân sự chủ chốt #12345678');
  });
});

describe('M8-3, PL-18: sổ đăng ký chức năng AI (cấu hình)', () => {
  it('mọi mã chức năng AI khai trong mã nguồn đều có trong sổ, đủ mục đích, dữ liệu đầu vào, người quyết định, nơi lưu vết', () => {
    const root = new URL('../../app/server/src/', import.meta.url);
    const used = new Set<string>();
    for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!entry.endsWith('.ts') || entry.startsWith('generated')) continue;
      for (const m of readFileSync(new URL(entry, root), 'utf8').matchAll(/AI_FEATURE_[A-Z_]+ = '([A-Z_]+)'/g)) used.add(m[1]);
    }
    expect([...used].sort()).toEqual(['NHAT_KY_GOI_GIAY', 'NHAT_KY_TACH_LOI_NOI']);
    expect([...used].filter((code) => !findAiFunction(code))).toEqual([]);
    for (const f of AI_FUNCTIONS) for (const key of ['ten', 'phanHe', 'mucDich', 'duLieuDauVao', 'nguoiQuyetDinh', 'luuVet'] as const) expect(f[key].length, `${f.ma}.${key}`).toBeGreaterThan(10);
    expect(findAiFunction('KHONG_CO')).toBeNull();
  });

  it('thiếu mức rủi ro tự đánh giá, thiếu người giám sát thì chỉ nhắc (không có mức nào tự chặn chức năng)', () => {
    expect(AI_RISK_LEVELS[0]).toBe('CHUA_PHAN_LOAI');
    expect(registrationGaps(null)).toEqual(['Chưa tự đánh giá mức rủi ro.', 'Chưa ghi người giám sát chức năng.']);
    expect(registrationGaps({ riskLevel: 'THAP', supervisorId: null })).toEqual(['Chưa ghi người giám sát chức năng.']);
    expect(registrationGaps({ riskLevel: 'CAO', supervisorId: 'u1' })).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M8-3: dữ liệu cá nhân và sổ đăng ký AI (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let legal: TestUser; // pháp chế TOÀN CÔNG TY
  let projectLegal: TestUser; // pháp chế chỉ gán theo dự án: không có quyền toàn công ty
  let director: TestUser;
  let otherDirector: TestUser;
  let editor: TestUser;
  let engineer: TestUser;
  let outside: TestUser;
  const BASIS = 'Thư yêu cầu giả lập số 01/YC-GL ngày 27/11/2026';
  const subject = (loaiChuThe: string, chuTheId: string) => ({ loaiChuThe, chuTheId, canCu: BASIS });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (dữ liệu cá nhân, sổ AI)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (sổ AI)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    projectLegal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    otherDirector = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const username = uniq('ngoai');
    const invited = (await api(t.app, admin).post('/tai-khoan-ngoai', { tenDangNhap: username, hoTen: 'Tư vấn giám sát giả lập', matKhau: 'mat-khau-gia-lap-ngoai', duAnId: projectId, vaiTro: 'TU_VAN_GIAM_SAT' }).expect(201)).body;
    outside = { id: invited.id, token: (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'mat-khau-gia-lap-ngoai' }).expect(200)).body.token };
  });

  afterAll(async () => {
    await t?.close();
  });

  it('PL-17 (TC-PL-016): dự án chưa bật cờ thì lời gọi AI ngoài bị chặn — nhà cung cấp ngoài không được gọi; bật cờ rồi mới gọi, và lần nào cũng ghi rõ vào nhật ký AI', async () => {
    const calls: string[] = [];
    const external: AiProvider = {
      code: 'ngoai-gia-lap', name: 'Dịch vụ AI ngoài giả lập', external: true,
      proposeDiary: async (text) => {
        calls.push(text);
        return { congViec: [], suViec: [], khongTach: [text] };
      },
    };
    const unregister = registerAiProvider(external);
    try {
      const propose = async (vanBan: string) => (await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan }).expect(201)).body;
      // Mặc định (chưa có cấu hình) và khi tắt hẳn: không một ký tự nào đi ra dịch vụ ngoài.
      const blocked = await propose('Sáng đổ 12 m3 bê tông bệ trụ giả lập');
      expect(blocked.nhaCungCap).toMatchObject({ ma: 'quy-tac-noi-bo', goiRaNgoai: false });
      await api(t.app, director).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: false }).expect(200);
      expect((await propose('Chiều lắp 2 tấn cốt thép giả lập')).nhaCungCap.goiRaNgoai).toBe(false);
      expect(calls).toEqual([]);
      // Cờ của dự án khác không mở dự án này.
      await api(t.app, otherDirector).put(`/du-an/${otherProjectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true }).expect(200);
      await propose('Tối bảo dưỡng bê tông giả lập');
      expect(calls).toEqual([]);

      await api(t.app, director).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true }).expect(200);
      const allowed = await propose('Đào 30 m3 đất hố móng giả lập');
      expect(allowed.nhaCungCap).toMatchObject({ ma: 'ngoai-gia-lap', goiRaNgoai: true });
      expect(calls).toEqual(['Đào 30 m3 đất hố móng giả lập']);

      // Nhật ký AI của dự án: mỗi lần đề xuất một dòng, ghi người yêu cầu, có gửi ra ngoài hay không, đã có người duyệt chưa.
      const log = (await api(t.app, director).get(`/du-an/${projectId}/ai/nhat-ky`).expect(200)).body;
      expect(log.tong).toBe(4);
      expect(log.dong.map((r: { goiRaNgoai: boolean }) => r.goiRaNgoai)).toEqual([true, false, false, false]);
      expect(log.dong[0]).toMatchObject({ chucNang: 'NHAT_KY_TACH_LOI_NOI', nhaCungCap: 'ngoai-gia-lap', nguoiYeuCau: 'Người dùng giả lập', vanBanDauVao: 'Đào 30 m3 đất hố móng giả lập', daDuyet: false, nguoiDuyet: null });
      expect(log.dong[0].tenChucNang).toMatch(/Tách lời nói/);
      expect((await api(t.app, legal).get(`/du-an/${projectId}/ai/nhat-ky?chucNang=KHONG_CO`).expect(200)).body.tong).toBe(0);
      // Người lập nhật ký, người của dự án khác, tài khoản ngoài không xem được nhật ký AI của dự án.
      await api(t.app, engineer).get(`/du-an/${projectId}/ai/nhat-ky`).expect(403);
      await api(t.app, otherDirector).get(`/du-an/${projectId}/ai/nhat-ky`).expect(404);
      await api(t.app, outside).get(`/du-an/${projectId}/ai/nhat-ky`).expect(403);
    } finally {
      unregister();
      await api(t.app, director).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: false }).expect(200);
    }
  });

  it('PL-18: sổ đăng ký chức năng AI — ai trong công ty cũng xem được; chỉ người có quyền toàn công ty ghi mức rủi ro tự đánh giá và người giám sát; có ghi vết', async () => {
    const before = (await api(t.app, engineer).get('/ai/so-dang-ky').expect(200)).body;
    expect(before).toMatchObject({ trangThaiDoiChieu: 'CHUA-DOI-CHIEU', duocSua: false });
    expect(before.ungVienGiamSat).toEqual([]); // M8-9: người không được sửa không nhận danh sách người trong công ty
    expect(before.chucNang).toHaveLength(AI_FUNCTIONS.length);
    const fn = before.chucNang.find((f: { ma: string }) => f.ma === 'NHAT_KY_TACH_LOI_NOI');
    expect(fn.nguoiQuyetDinh).toMatch(/chấp nhận hoặc sửa/);
    await api(t.app, outside).get('/ai/so-dang-ky').expect(403);

    const body = { mucRuiRo: 'THAP', ghiChuRuiRo: 'Tự đánh giá giả lập: AI chỉ đề xuất, người lập duyệt từng dòng.', nguoiGiamSatId: director.id };
    for (const user of [engineer, director, projectLegal]) await api(t.app, user).put('/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI', body).expect(403);
    await api(t.app, legal).put('/ai/so-dang-ky/KHONG_CO', body).expect(404);
    await api(t.app, legal).put('/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI', { ...body, mucRuiRo: 'RAT_CAO' }).expect(400);
    await api(t.app, legal).put('/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI', { ...body, nguoiGiamSatId: outside.id }).expect(400); // người giám sát phải là người trong công ty

    const saved = (await api(t.app, legal).put('/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI', body).expect(200)).body;
    expect(saved).toMatchObject({ ma: 'NHAT_KY_TACH_LOI_NOI', mucRuiRo: 'THAP', tenMucRuiRo: 'Thấp', nguoiGiamSat: { id: director.id, hoTen: 'Người dùng giả lập' }, canhBao: [] });
    const after = (await api(t.app, legal).get('/ai/so-dang-ky').expect(200)).body;
    expect(after.duocSua).toBe(true);
    // M8-9: người được sửa nhận danh sách để chọn người giám sát — chỉ người trong công ty đang dùng, chỉ mã và họ tên.
    const candidates = after.ungVienGiamSat as { id: string; hoTen: string }[];
    expect(candidates.map((u) => u.id)).toEqual(expect.arrayContaining([director.id, engineer.id]));
    expect(candidates.some((u) => u.id === outside.id)).toBe(false);
    expect(Object.keys(candidates[0]).sort()).toEqual(['hoTen', 'id']);
    const row = await t.prisma.aiFunctionRegistration.findUniqueOrThrow({ where: { code: 'NHAT_KY_TACH_LOI_NOI' } });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'AiFunctionRegistration', entityId: row.id } })).toBeGreaterThanOrEqual(1);
    // Bỏ người giám sát: chức năng vẫn chạy, sổ chỉ nhắc.
    const cleared = (await api(t.app, admin).put('/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI', { mucRuiRo: 'CHUA_PHAN_LOAI', nguoiGiamSatId: null }).expect(200)).body;
    expect(cleared.canhBao).toEqual(['Chưa tự đánh giá mức rủi ro.', 'Chưa ghi người giám sát chức năng.']);
    await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: 'Sáng đổ 5 m3 bê tông giả lập' }).expect(201);
  });

  it('PL-17: bảng kê và yêu cầu dữ liệu cá nhân chỉ mở cho người có quyền TOÀN CÔNG TY; tài khoản ngoài bị chặn', async () => {
    const inventory = (await api(t.app, legal).get('/du-lieu-ca-nhan/bang-ke').expect(200)).body;
    expect(inventory.trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');
    expect(inventory.nhom.map((g: { ma: string }) => g.ma)).toEqual(PERSONAL_DATA_INVENTORY.map((e) => e.ma));
    expect(inventory.nhom[0]).toMatchObject({ ma: 'TAI_KHOAN', tenChuThe: 'Người dùng phần mềm (kể cả tài khoản ngoài)', thoiHanLuu: RETENTION_UNDETERMINED });
    await api(t.app, admin).get('/du-lieu-ca-nhan/bang-ke').expect(200);
    for (const user of [director, projectLegal, engineer, outside]) {
      await api(t.app, user).get('/du-lieu-ca-nhan/bang-ke').expect(403);
      await api(t.app, user).get('/du-lieu-ca-nhan/yeu-cau').expect(403);
      await api(t.app, user).post('/du-lieu-ca-nhan/xuat', subject('NGUOI_DUNG', engineer.id)).expect(403);
      await api(t.app, user).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', engineer.id)).expect(403);
    }
    await api(t.app).get('/du-lieu-ca-nhan/bang-ke').expect(401);
    // Thiếu căn cứ, sai loại chủ thể, không có chủ thể.
    await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', { loaiChuThe: 'NGUOI_DUNG', chuTheId: engineer.id, canCu: '' }).expect(400);
    await api(t.app, legal).post('/du-lieu-ca-nhan/xuat', subject('DOI_TAC', engineer.id)).expect(400);
    await api(t.app, legal).post('/du-lieu-ca-nhan/xuat', subject('NGUOI_DUNG', projectId)).expect(404);
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: engineer.id } })).personalDataErasedAt).toBeNull();
  });

  it('PL-17: xuất dữ liệu cá nhân của một người dùng — hồ sơ tài khoản, quyền, nhật ký truy cập, số chứng từ theo bảng; lượt xuất vào sổ yêu cầu và nhật ký truy cập', async () => {
    const partnerA = await createPartner(t.prisma, 'Chủ đầu tư giả lập (dữ liệu cá nhân)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập, dữ liệu cá nhân)', ['THANH_VIEN_LIEN_DANH'], true);
    await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-DLCN'), ngayKy: '2026-08-01', benGiaoId: partnerA.id, benNhanId: self.id, giaTri: '1000000000', phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    await api(t.app, editor).get(`/du-an/${projectId}/nhan-su`).expect(200); // một lượt xem hồ sơ nhân sự → một dòng nhật ký truy cập

    const out = (await api(t.app, legal).post('/du-lieu-ca-nhan/xuat', subject('NGUOI_DUNG', editor.id)).expect(201)).body;
    const group = (ma: string) => out.duLieu.find((g: { nhom: string }) => g.nhom === ma).noiDung;
    expect(group('TAI_KHOAN')).toMatchObject({ hoTen: 'Người dùng giả lập', dangHoatDong: true, taiKhoanNgoai: false, daXuLyXoaLuc: null });
    expect(group('PHAN_QUYEN').vaiTro).toEqual([{ vaiTro: 'PHONG_HOP_DONG', duAnId: projectId }]);
    expect(group('NHAT_KY_TRUY_CAP').soDong).toBe(1);
    expect(group('VET_VA_CHUNG_TU').thamChieu).toEqual(expect.arrayContaining([expect.objectContaining({ bang: 'Contract', truong: 'createdById', soDong: 1 })]));
    // Không trả mật khẩu (kể cả dạng băm), không trả nội dung chứng từ.
    expect(JSON.stringify(out)).not.toMatch(/passwordHash|khong-dang-nhap-bang-mat-khau|1000000000/);

    const request = await t.prisma.personalDataRequest.findUniqueOrThrow({ where: { id: out.yeuCauId } });
    expect(request).toMatchObject({ kind: 'XUAT', subjectType: 'NGUOI_DUNG', subjectId: editor.id, basis: BASIS, handledById: legal.id });
    const logged = (await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${legal.id}&loai=XUAT_NHAY_CAM`).expect(200)).body;
    expect(logged.dong[0]).toMatchObject({ nhom: 'HO_SO_NHAN_SU' });
  });

  it('PL-17 (bài bắt buộc): xóa theo yêu cầu GIỮ LẠI phần buộc lưu — chứng từ còn nguyên và được đánh dấu; quyền, mật khẩu bị xóa; tài khoản khóa vĩnh viễn', async () => {
    const contract = await t.prisma.contract.findFirstOrThrow({ where: { projectId, createdById: editor.id } });
    await api(t.app, editor).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', editor.id)).expect(403);
    await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', legal.id)).expect(403); // không tự xử lý cho chính mình

    const result = (await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', editor.id)).expect(201)).body;
    expect(result).toMatchObject({ loaiChuThe: 'NGUOI_DUNG', chuTheId: editor.id, daAnDanhHoTen: false, trangThaiDoiChieu: 'CHUA-DOI-CHIEU' });
    expect(result.chuThe).toBe(`Người dùng #${editor.id.slice(0, 8)}`);
    expect(result.daXoa.map((x: { nhom: string }) => x.nhom)).toEqual(['TAI_KHOAN', 'PHAN_QUYEN']);
    // Đánh dấu giữ lại: họ tên (vì đã lập chứng từ), hợp đồng đã lập, vết thao tác, nhật ký truy cập — mỗi mục có lý do.
    const kept = (bang: string, truong: string) => result.giuLai.find((g: { bang: string; truong: string }) => g.bang === bang && g.truong === truong);
    expect(kept('User', 'fullName, username')).toBeTruthy();
    expect(kept('Contract', 'createdById')).toMatchObject({ soDong: 1 });
    expect(kept('AuditLog', 'userId').soDong).toBeGreaterThanOrEqual(1);
    expect(kept('AccessLog', 'userId')).toMatchObject({ soDong: 1 });
    for (const g of result.giuLai) expect(g.lyDo.length, g.bang).toBeGreaterThan(20);

    // Chứng từ KHÔNG bị xóa, vẫn ghi đúng người lập; người có quyền vẫn xem được.
    expect(await t.prisma.contract.findUniqueOrThrow({ where: { id: contract.id } })).toMatchObject({ createdById: editor.id, number: contract.number });
    await api(t.app, director).get(`/hop-dong/${contract.id}`).expect(200);
    expect(await t.prisma.accessLog.count({ where: { userId: editor.id } })).toBe(1);
    // Phần không buộc lưu đã mất: vai trò, mật khẩu cũ; tài khoản khóa, phiên đang mở mất quyền ngay.
    const user = await t.prisma.user.findUniqueOrThrow({ where: { id: editor.id }, include: { roles: true, grants: true } });
    expect(user).toMatchObject({ active: false, fullName: 'Người dùng giả lập', roles: [], grants: [] });
    expect(user.personalDataErasedAt).not.toBeNull();
    expect(user.passwordHash).not.toBe('khong-dang-nhap-bang-mat-khau');
    await api(t.app, editor).get('/toi').expect(401);
    // Không mở lại, không đặt lại mật khẩu, không gán quyền; không xử lý xóa lần hai.
    await api(t.app, admin).post(`/nguoi-dung/${editor.id}/mo-khoa`).expect(409);
    await api(t.app, admin).post(`/nguoi-dung/${editor.id}/dat-lai-mat-khau`, { matKhauMoi: 'mat-khau-gia-lap-moi' }).expect(409);
    await api(t.app, admin).post(`/nguoi-dung/${editor.id}/vai-tro`, { vaiTro: 'KE_TOAN', duAnId: projectId }).expect(409);
    await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', editor.id)).expect(409);

    // Sổ yêu cầu: có dòng xóa, không chứa họ tên; nhật ký truy cập có dòng thay đổi quyền của người xử lý.
    const requests = (await api(t.app, legal).get('/du-lieu-ca-nhan/yeu-cau').expect(200)).body;
    const mine = requests.find((r: { id: string }) => r.id === result.yeuCauId);
    expect(mine).toMatchObject({ loai: 'XOA', loaiChuThe: 'NGUOI_DUNG', chuTheId: editor.id, canCu: BASIS, nguoiXuLy: 'Người dùng giả lập' });
    const changes = ((await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${legal.id}&loai=DOI_QUYEN&soDong=200`).expect(200)).body.dong as { chiTiet: { thaoTac: string; yeuCauId?: string } }[]).filter((r) => r.chiTiet.thaoTac === 'XOA_DU_LIEU_CA_NHAN');
    expect(changes.map((c) => c.chiTiet.yeuCauId)).toContain(result.yeuCauId);
    // Sổ yêu cầu chỉ thêm: cơ sở dữ liệu chặn sửa, xóa.
    await expect(t.prisma.personalDataRequest.update({ where: { id: result.yeuCauId }, data: { basis: 'sửa lại' } })).rejects.toThrow();
    await expect(t.prisma.personalDataRequest.delete({ where: { id: result.yeuCauId } })).rejects.toThrow();
  });

  it('PL-17: người dùng chưa lập, duyệt, ký chứng từ nào thì họ tên và tên đăng nhập được ẩn danh', async () => {
    const idle = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    const result = (await api(t.app, admin).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', idle.id)).expect(201)).body;
    expect(result.daAnDanhHoTen).toBe(true);
    expect(result.giuLai).toEqual([]);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { id: idle.id }, include: { roles: true } });
    expect(user).toMatchObject({ fullName: ERASED_USER_NAME, active: false, roles: [] });
    expect(user.username).toMatch(/^da-xoa-/);
    expect(JSON.stringify(await t.prisma.personalDataRequest.findUniqueOrThrow({ where: { id: result.yeuCauId } }))).not.toMatch(/Người dùng giả lập|nguoi-dung-/);
  });

  it('PL-17: nhân sự chủ chốt — xóa phần lý lịch, GIỮ hồ sơ năng lực gắn với dự án và tệp đính kèm (đánh dấu, không xóa)', async () => {
    const manager = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const person = (await api(t.app, manager).post(`/du-an/${projectId}/nhan-su`, {
      hoTen: 'Nguyễn Văn Giả Lập', vaiTro: 'CHI_HUY_TRUONG', quyetDinhGiao: 'QĐ-GL-01', trinhDo: 'DAI_HOC', chuyenNganh: 'Xây dựng cầu đường (giả lập)', soThangKinhNghiem: 96,
      congTrinhDaLam: [{ ten: 'Cầu giả lập số 1', vaiTro: 'Chỉ huy trưởng' }], linhVucChungChi: 'Giám sát (giả lập)', soChungChi: 'CC-GL-0001', nguoiTrongHoSoDuThau: 'Nguyễn Văn Giả Lập',
    }).expect(201)).body;
    await api(t.app, manager).upload('/tep', Buffer.from('chứng chỉ giả lập'), 'chung-chi-gia-lap.pdf', { doiTuong: 'KeyPersonnel', doiTuongId: person.id }).expect(201);

    const exported = (await api(t.app, legal).post('/du-lieu-ca-nhan/xuat', subject('NHAN_SU_CHU_CHOT', person.id)).expect(201)).body;
    expect(exported.duLieu.map((g: { nhom: string }) => g.nhom)).toEqual(['NHAN_SU_HO_SO', 'NHAN_SU_LY_LICH', 'TEP_DINH_KEM']);
    expect(exported.duLieu[1].noiDung).toMatchObject({ trinhDo: 'DAI_HOC', soThangKinhNghiem: 96 });
    expect(exported.duLieu[2].noiDung.tep).toHaveLength(1);

    const result = (await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', subject('NHAN_SU_CHU_CHOT', person.id)).expect(201)).body;
    expect(result.daXoa.map((x: { nhom: string }) => x.nhom)).toEqual(['NHAN_SU_LY_LICH']);
    expect(result.giuLai.map((g: { bang: string }) => g.bang)).toEqual(['KeyPersonnel', 'Attachment', 'AuditLog']);
    const row = await t.prisma.keyPersonnel.findUniqueOrThrow({ where: { id: person.id } });
    expect(row).toMatchObject({ education: null, major: null, experienceMonths: null, pastProjects: null, personName: 'Nguyễn Văn Giả Lập', certNumber: 'CC-GL-0001', assignmentDecision: 'QĐ-GL-01', bidPersonName: 'Nguyễn Văn Giả Lập' });
    expect(row.personalDataErasedAt).not.toBeNull();
    expect(await t.prisma.attachment.count({ where: { entityType: 'KeyPersonnel', entityId: person.id } })).toBe(1);
    // Hồ sơ vẫn nằm trong danh sách nhân sự của dự án; vết xóa không chép lại phần lý lịch vừa xóa.
    expect(((await api(t.app, director).get(`/du-an/${projectId}/nhan-su`).expect(200)).body as { id: string }[]).some((p) => p.id === person.id)).toBe(true);
    const trail = await t.prisma.auditLog.findFirstOrThrow({ where: { entityType: 'KeyPersonnel', entityId: person.id, action: 'XOA_DU_LIEU_CA_NHAN' } });
    expect(JSON.stringify(trail.after)).not.toMatch(/DAI_HOC|Xây dựng cầu đường|Cầu giả lập số 1/);
    await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', subject('NHAN_SU_CHU_CHOT', person.id)).expect(409);
    await api(t.app, legal).post('/du-lieu-ca-nhan/xoa', subject('NHAN_SU_CHU_CHOT', editor.id)).expect(404);
  });

  it('M8-9, PL-17: danh sách chủ thể để chọn khi xử lý yêu cầu — chỉ người có quyền toàn công ty; chỉ đủ để nhận ra đúng người; bảng người dùng có cờ đã xử lý xóa', async () => {
    const manager = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const person = (await api(t.app, manager).post(`/du-an/${projectId}/nhan-su`, { hoTen: 'Trần Thị Giả Lập', vaiTro: 'CHI_HUY_TRUONG', trinhDo: 'DAI_HOC', chuyenNganh: 'Xây dựng (giả lập)', soThangKinhNghiem: 60 }).expect(201)).body;
    const gone = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    await api(t.app, admin).post('/du-lieu-ca-nhan/xoa', subject('NGUOI_DUNG', gone.id)).expect(201);

    // Pháp chế toàn công ty không có quyền quản lý người dùng nhưng vẫn chọn được chủ thể.
    await api(t.app, legal).get('/nguoi-dung').expect(403);
    const list = (await api(t.app, legal).get('/du-lieu-ca-nhan/chu-the').expect(200)).body;
    const projectCode = (await t.prisma.project.findUniqueOrThrow({ where: { id: projectId } })).code;
    expect(list.nhanSuChuChot.find((p: { id: string }) => p.id === person.id)).toEqual({ id: person.id, hoTen: 'Trần Thị Giả Lập', viTri: 'CHI_HUY_TRUONG', duAnId: projectId, maDuAn: projectCode, daXuLyXoaLuc: null });
    expect(list.nguoiDung.find((u: { id: string }) => u.id === engineer.id)).toMatchObject({ dangHoatDong: true, taiKhoanNgoai: false, daXuLyXoaLuc: null });
    expect(list.nguoiDung.find((u: { id: string }) => u.id === outside.id)).toMatchObject({ taiKhoanNgoai: true });
    const erased = list.nguoiDung.find((u: { id: string }) => u.id === gone.id);
    expect(erased).toMatchObject({ hoTen: ERASED_USER_NAME, dangHoatDong: false });
    expect(erased.daXuLyXoaLuc).not.toBeNull();
    // Không trả lý lịch, quyền, mật khẩu.
    expect(Object.keys(list.nguoiDung[0]).sort()).toEqual(['daXuLyXoaLuc', 'dangHoatDong', 'hoTen', 'id', 'taiKhoanNgoai', 'tenDangNhap']);
    expect(JSON.stringify(list)).not.toMatch(/passwordHash|DAI_HOC|Xây dựng \(giả lập\)|experienceMonths/);
    // Người không có quyền toàn công ty, tài khoản ngoài: bị chặn.
    for (const user of [director, projectLegal, engineer, outside]) await api(t.app, user).get('/du-lieu-ca-nhan/chu-the').expect(403);
    await api(t.app).get('/du-lieu-ca-nhan/chu-the').expect(401);
    // Lượt xem danh sách vào nhật ký truy cập, nhóm hồ sơ nhân sự.
    const logged = (await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${legal.id}&loai=XEM_NHAY_CAM`).expect(200)).body;
    expect(logged.dong[0]).toMatchObject({ nhom: 'HO_SO_NHAN_SU' });
    // Bảng người dùng của quản trị có cờ "đã xử lý xóa dữ liệu".
    const users = (await api(t.app, admin).get('/nguoi-dung').expect(200)).body as { id: string; personalDataErasedAt: string | null }[];
    expect(users.find((u) => u.id === gone.id)?.personalDataErasedAt).not.toBeNull();
    expect(users.find((u) => u.id === engineer.id)?.personalDataErasedAt).toBeNull();
  });
});

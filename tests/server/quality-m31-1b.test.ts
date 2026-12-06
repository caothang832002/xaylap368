// M31-1b (docs/64 mục 3.1, 4.1, 5; kiểm thử M31 số 1 phần duyệt; PL-77 chỉ CANH_BAO, CHUA-DOI-CHIEU): phần còn lại của kế hoạch kiểm tra –
// thử nghiệm — trình duyệt M14 loại KE_HOACH_CHAT_LUONG (chỉ huy trưởng/cán bộ chất lượng lập → giám đốc dự án duyệt), kế hoạch HIEU_LUC sửa
// được và chỉ phải duyệt lại khi cấu hình chatLuong.duyetLaiKhiSua bật, chấp thuận điểm dừng (tư vấn giám sát tự ghi hoặc ghi nhận hộ kèm tên và
// tệp), đánh dấu đã đối chiếu tham chiếu tiêu chuẩn khi gắn văn bản gốc kho M28, bộ mẫu ví dụ không có số liệu kỹ thuật. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIERS, DOC_TYPE_DEFS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import { DEFAULT_QUALITY_CONFIG, holdLocationKey, holdReleased } from '../../app/server/src/quality/quality-config.js';
import { loadQualitySamples, QUALITY_SAMPLE_NOTE, readQualitySamples } from '../../app/server/src/seed/quality-plan-samples.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M31-1b: phần không cần cơ sở dữ liệu', () => {
  it('loại chứng từ M14 KE_HOACH_CHAT_LUONG: một cấp giám đốc dự án theo dự án, không có số tiền (chưa phải quy chế của 368)', () => {
    expect(DOC_TYPES).toContain('KE_HOACH_CHAT_LUONG');
    expect(DEFAULT_TIERS.KE_HOACH_CHAT_LUONG).toEqual([{ bac: 1, dieuKien: [], cap: [expect.objectContaining({ cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN' })] }]);
    expect(DOC_TYPE_DEFS.KE_HOACH_CHAT_LUONG).toMatchObject({ soTien: 'KHONG', quyenXemTien: null });
  });

  it('cấu hình chatLuong mặc định: không duyệt lại khi sửa, không tự mở NCR, có nhóm nguyên nhân', () => {
    expect(DEFAULT_QUALITY_CONFIG.duyetLaiKhiSua).toBe(false);
    expect(DEFAULT_QUALITY_CONFIG.tuMoNcrKhiKhongDat).toBe(false);
    expect(DEFAULT_QUALITY_CONFIG.nhomNguyenNhan).toContain('Vật liệu');
  });

  it('điểm dừng: so vị trí không phân biệt hoa thường, khoảng trắng; lần ghi mới nhất của vị trí quyết định', () => {
    expect(holdLocationKey('  Trụ  T3 — đợt 2 ')).toBe(holdLocationKey('trụ t3 — Đợt 2'));
    const at = (iso: string) => new Date(iso);
    const rows = [
      { locationKey: holdLocationKey('Trụ T3'), result: 'KHONG_CHAP_THUAN', decidedAt: at('2026-12-01T01:00:00Z'), createdAt: at('2026-12-01T01:00:00Z') },
      { locationKey: holdLocationKey('Trụ T3'), result: 'CHAP_THUAN', decidedAt: at('2026-12-02T01:00:00Z'), createdAt: at('2026-12-02T01:00:00Z') },
      { locationKey: holdLocationKey('Trụ T4'), result: 'KHONG_CHAP_THUAN', decidedAt: at('2026-12-02T01:00:00Z'), createdAt: at('2026-12-02T01:00:00Z') },
    ];
    expect(holdReleased(rows, 'trụ t3')).toBe(true);
    expect(holdReleased(rows, 'Trụ T4')).toBe(false);
    expect(holdReleased(rows, 'Trụ T5')).toBe(false);
  });

  it('bộ mẫu ví dụ: 3 mẫu (bê tông bệ trụ, nền đắp, bê tông nhựa), ghi rõ chưa đối chiếu, không có số liệu kỹ thuật', () => {
    const spec = readQualitySamples();
    expect(spec.mau).toHaveLength(3);
    expect(spec.mau.map((m: { loaiCongViec: string }) => m.loaiCongViec)).toEqual(['bê tông bệ trụ', 'nền đường đắp', 'bê tông nhựa']);
    for (const m of spec.mau) {
      expect(m.ten.toLowerCase()).toContain(QUALITY_SAMPLE_NOTE);
      for (const l of m.cacDong) {
        expect(l.khoiLuongMoiLan ?? null).toBeNull();
        expect(l.soLanCoDinh ?? null).toBeNull();
        // Không có con số nào trong tham chiếu tiêu chuẩn (phần mềm không nạp số hiệu tiêu chuẩn).
        expect(String(l.thamChieuTieuChuan ?? '')).not.toMatch(/\d/);
      }
    }
    expect(spec.moTa).toMatch(/chưa đối chiếu tiêu chuẩn, 368 nhập mẫu thật/);
  });
});

type Item = { id: string; loaiDiem: string; trangThaiDoiChieu: string; taiLieuGocId: string | null; diemDung: { viTri: string; ketQua: string; ghiNhanHo: boolean; tenNguoiTvgs: string }[] | null };
type Plan = { id: string; trangThai: string; nguoiDuyetId: string | null; nguoiTrinhId: string | null; lyDoTraLai: string | null; cacMuc: Item[] };

describe.skipIf(!hasDatabase)('M31-1b: duyệt kế hoạch, điểm dừng, đối chiếu tiêu chuẩn qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let accountant: TestUser;
  let supervisor: TestUser; // tài khoản ngoài tư vấn giám sát của dự án
  let otherSupervisor: TestUser; // tư vấn giám sát dự án khác
  let pierId: string;
  let tplId: string;
  let lineId: string;
  let planId: string;

  const call = async (method: 'get' | 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' || method === 'delete' ? await api(t.app, user)[method](url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const externalSupervisor = async (project: string): Promise<TestUser> => {
    const user = await t.prisma.user.create({
      data: { username: uniq('tvgs'), fullName: 'Tư vấn giám sát giả lập', passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId: project }] } },
    });
    return { id: user.id, token: issueToken(user.id) };
  };
  const setConfig = (duyetLaiKhiSua: boolean) => call('put', director, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG, duyetLaiKhiSua }, 200);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (chất lượng M31-1b)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M31-1b)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    supervisor = await externalSupervisor(projectId);
    otherSupervisor = await externalSupervisor(otherProjectId);
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'TRU' } })).id;
    const tpl = await call('post', director, '/chat-luong/mau-ke-hoach', {
      ma: uniq('M31B'), ten: 'Bệ trụ (mẫu giả lập M31-1b)', loaiCongViec: 'bê tông bệ trụ',
      cacDong: [
        { noiDung: 'Kiểm tra cốt thép trước khi đổ bê tông', loai: 'KIEM_TRA_HIEN_TRUONG', thamChieuTieuChuan: 'Chỉ dẫn kỹ thuật dự án (giả lập)', tanSuat: 'MOI_LAN', loaiDiem: 'DIEM_DUNG', benThucHien: 'NHA_THAU' },
        { noiDung: 'Nghiệm thu công việc', loai: 'NGHIEM_THU_CONG_VIEC', tanSuat: 'MOI_LAN', loaiDiem: 'XEM_HO_SO', benThucHien: 'TU_VAN_GIAM_SAT', canNghiemThu: true },
      ],
    }, 201);
    tplId = tpl.id;
    lineId = tpl.cacDong[0].id;
    await call('post', director, `/chat-luong/mau-ke-hoach/${tplId}/hieu-luc`, undefined, 201);
  });

  afterAll(async () => {
    if (t) await setConfig(false).catch(() => undefined);
    await t?.app.close();
  });

  it('TC M31 số 1 — trình duyệt M14 KE_HOACH_CHAT_LUONG: lập → trình → giám đốc dự án duyệt → HIEU_LUC; chờ duyệt không sửa; trả lại, rút trình về nháp', async () => {
    const plan = await call('post', officer, `/du-an/${projectId}/chat-luong/ke-hoach`, { ten: 'Kế hoạch bệ trụ (giả lập)' }, 201) as Plan;
    planId = plan.id;
    // Chưa có mục thì chưa trình được.
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/trinh-duyet`, undefined, 409);
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: tplId, hangMucIds: [pierId] }, 201);
    await call('post', accountant, `/chat-luong/ke-hoach/${planId}/trinh-duyet`, undefined, 403);
    const submitted = await call('post', officer, `/chat-luong/ke-hoach/${planId}/trinh-duyet`, undefined, 201) as Plan;
    expect(submitted).toMatchObject({ trangThai: 'CHO_DUYET', nguoiTrinhId: officer.id });
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'KE_HOACH_CHAT_LUONG', docId: planId, status: 'DANG_DUYET' } })).toBe(1);
    // Đang chờ duyệt: không sửa, không áp thêm mẫu.
    const locked = await call('put', officer, `/chat-luong/ke-hoach/${planId}`, { ten: 'Đổi tên' }, 409);
    expect(locked.message).toMatch(/đang chờ duyệt/);
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: tplId, hangMucIds: [pierId] }, 409);
    // Người trình không tự duyệt; chỉ huy trưởng không phải người duyệt theo bảng mặc định.
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/duyet`, {}, 403);
    await call('post', chief, `/chat-luong/ke-hoach/${planId}/duyet`, {}, 403);
    // Trả lại phải ghi lý do → về nháp.
    await call('post', director, `/chat-luong/ke-hoach/${planId}/tra-lai`, {}, 400);
    const returned = await call('post', director, `/chat-luong/ke-hoach/${planId}/tra-lai`, { lyDo: 'Bổ sung mục thí nghiệm (giả lập)' }, 201) as Plan;
    expect(returned).toMatchObject({ trangThai: 'NHAP', lyDoTraLai: 'Bổ sung mục thí nghiệm (giả lập)' });
    // Trình lại rồi rút trình.
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/trinh-duyet`, undefined, 201);
    const withdrawn = await call('post', officer, `/chat-luong/ke-hoach/${planId}/rut-trinh`, { lyDo: 'Rút để sửa (giả lập)' }, 201) as Plan;
    expect(withdrawn.trangThai).toBe('NHAP');
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'KE_HOACH_CHAT_LUONG', docId: planId, status: 'DANG_DUYET' } })).toBe(0);
    // Trình lần ba, giám đốc dự án duyệt.
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/trinh-duyet`, undefined, 201);
    const approved = await call('post', director, `/chat-luong/ke-hoach/${planId}/duyet`, {}, 201) as Plan;
    expect(approved).toMatchObject({ trangThai: 'HIEU_LUC', nguoiDuyetId: director.id });
    await call('post', director, `/chat-luong/ke-hoach/${planId}/duyet`, {}, 409);
    expect(await t.prisma.approvalRequest.count({ where: { docType: 'KE_HOACH_CHAT_LUONG', docId: planId, status: 'DA_DUYET' } })).toBe(1);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'QualityPlan', entityId: planId }, select: { action: true } });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['TRINH_DUYET', 'TRA_LAI', 'RUT_TRINH', 'DUYET']));
  });

  it('kế hoạch HIEU_LUC sửa được và ghi AuditLog; chỉ khi bật chatLuong.duyetLaiKhiSua thì lần sửa đưa về NHAP để duyệt lại', async () => {
    await call('get', officer, '/chat-luong/cau-hinh', undefined, 200);
    await call('put', officer, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG, duyetLaiKhiSua: true }, 403);
    await call('put', director, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG, nhomNguyenNhan: ['Vật liệu', 'vật liệu'] }, 400);
    await setConfig(false);
    const kept = await call('put', officer, `/chat-luong/ke-hoach/${planId}`, { ten: 'Kế hoạch bệ trụ — sửa 1 (giả lập)' }, 200) as Plan;
    expect(kept.trangThai).toBe('HIEU_LUC');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'QualityPlan', entityId: planId, action: 'SUA' } })).toBeGreaterThanOrEqual(1);

    const cfg = await setConfig(true);
    expect(cfg.duyetLaiKhiSua).toBe(true);
    const reopened = await call('put', officer, `/chat-luong/ke-hoach/${planId}`, { ten: 'Kế hoạch bệ trụ — sửa 2 (giả lập)' }, 200) as Plan;
    expect(reopened).toMatchObject({ trangThai: 'NHAP', nguoiDuyetId: null });
    expect(await t.prisma.auditLog.count({ where: { entityType: 'QualityPlan', entityId: planId, action: 'MO_LAI_DE_DUYET' } })).toBe(1);
    await setConfig(false);
    // Duyệt lại để các bài sau dùng kế hoạch hiệu lực.
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/trinh-duyet`, undefined, 201);
    expect((await call('post', director, `/chat-luong/ke-hoach/${planId}/duyet`, {}, 201) as Plan).trangThai).toBe('HIEU_LUC');
  });

  it('chấp thuận điểm dừng: ghi nhận hộ bắt buộc tên người tư vấn giám sát và tệp của mục; tư vấn giám sát của dự án tự ghi; chỉ mục DIEM_DUNG', async () => {
    const plan = await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200) as Plan;
    const hold = plan.cacMuc.find((i) => i.loaiDiem === 'DIEM_DUNG')!;
    const other = plan.cacMuc.find((i) => i.loaiDiem !== 'DIEM_DUNG')!;
    expect(hold.diemDung).toEqual([]);
    expect(other.diemDung).toBeNull();
    const url = `/chat-luong/ke-hoach-muc/${hold.id}/diem-dung`;

    await call('post', officer, `/chat-luong/ke-hoach-muc/${other.id}/diem-dung`, { viTri: 'Trụ T3', ketQua: 'CHAP_THUAN', tenNguoiTvgs: 'TVGS giả lập', tepId: null }, 400);
    await call('post', accountant, url, { viTri: 'Trụ T3', ketQua: 'CHAP_THUAN' }, 403);
    expect((await call('post', officer, url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'CHAP_THUAN' }, 400)).message).toMatch(/tên người của tư vấn giám sát/);
    expect((await call('post', officer, url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'CHAP_THUAN', tenNguoiTvgs: 'Nguyễn Giả Lập' }, 400)).message).toMatch(/tệp bằng chứng/);
    // Tệp phải đính vào đúng mục kế hoạch.
    const wrong = await api(t.app, officer).upload('/tep', Buffer.from('tep muc khac gia lap'), 'muc-khac.pdf', { doiTuong: 'QualityPlanItem', doiTuongId: other.id });
    expect(wrong.status, JSON.stringify(wrong.body)).toBe(201);
    await call('post', officer, url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'CHAP_THUAN', tenNguoiTvgs: 'Nguyễn Giả Lập', tepId: wrong.body.id }, 400);
    const up = await api(t.app, officer).upload('/tep', Buffer.from('van ban chap thuan diem dung gia lap'), 'chap-thuan-gia-lap.pdf', { doiTuong: 'QualityPlanItem', doiTuongId: hold.id });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    // Không chấp thuận phải có lý do; thời điểm không ở tương lai.
    await call('post', officer, url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'KHONG_CHAP_THUAN', tenNguoiTvgs: 'Nguyễn Giả Lập', tepId: up.body.id }, 400);
    await call('post', officer, url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'CHAP_THUAN', tenNguoiTvgs: 'Nguyễn Giả Lập', tepId: up.body.id, thoiDiem: '2099-01-01T00:00:00+07:00' }, 400);
    const refused = await call('post', officer, url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'KHONG_CHAP_THUAN', lyDo: 'Cốt thép chưa đủ lớp bảo vệ (giả lập)', tenNguoiTvgs: 'Nguyễn Giả Lập', tepId: up.body.id, thoiDiem: '2026-12-01T08:00:00+07:00' }, 201);
    expect(refused).toMatchObject({ ketQua: 'KHONG_CHAP_THUAN', ghiNhanHo: true, tenNguoiTvgs: 'Nguyễn Giả Lập', nguoiChapThuanId: null, nguoiGhiId: officer.id });

    // Tư vấn giám sát dự án khác không ghi được; tư vấn giám sát của dự án tự ghi (không cần tệp), cùng vị trí viết khác hoa thường.
    const outsiderRes = await api(t.app, otherSupervisor).post(url, { viTri: 'Trụ T3 — đợt 1', ketQua: 'CHAP_THUAN' });
    expect([403, 404]).toContain(outsiderRes.status);
    const self = await call('post', supervisor, url, { viTri: 'trụ t3 —  đợt 1', ketQua: 'CHAP_THUAN', thoiDiem: '2026-12-02T08:00:00+07:00' }, 201);
    expect(self).toMatchObject({ ketQua: 'CHAP_THUAN', ghiNhanHo: false, nguoiChapThuanId: supervisor.id, tenNguoiTvgs: 'Tư vấn giám sát giả lập' });
    // Tài khoản ngoài không gọi được đường dẫn nội bộ của kế hoạch.
    const blocked = await api(t.app, supervisor).get(`/chat-luong/ke-hoach/${planId}`);
    expect(blocked.status).toBe(403);

    const list = await call('get', supervisor, url, undefined, 200);
    expect(list.cacLan).toHaveLength(2);
    expect(list.hienHanh).toEqual([expect.objectContaining({ ketQua: 'CHAP_THUAN', ghiNhanHo: false })]);
    const after = await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200) as Plan;
    expect(after.cacMuc.find((i) => i.id === hold.id)!.diemDung).toEqual([expect.objectContaining({ ketQua: 'CHAP_THUAN' })]);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'QualityPlanItem', entityId: hold.id, action: { in: ['GHI_NHAN_HO_DIEM_DUNG', 'CHAP_THUAN_DIEM_DUNG'] } } })).toBe(2);
    // Mục đã có chấp thuận điểm dừng không xóa được.
    await call('delete', officer, `/chat-luong/ke-hoach-muc/${hold.id}`, undefined, 409);
  });

  it('đánh dấu đã đối chiếu tham chiếu tiêu chuẩn khi gắn văn bản gốc kho M28 (chỉ CHAT_LUONG_MAU); phiên bản mới giữ dấu; mục kế hoạch hiện theo dòng mẫu', async () => {
    const folder = await t.prisma.projectFolder.create({ data: { projectId, name: 'Văn bản gốc giả lập (M31-1b)' } });
    const doc = await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Chỉ dẫn kỹ thuật dự án (giả lập)', createdById: director.id } });
    const cancelled = await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Văn bản đã hủy (giả lập)', createdById: director.id, status: 'HUY' } });
    const url = `/chat-luong/mau-ke-hoach-dong/${lineId}/doi-chieu`;
    await call('post', officer, url, { taiLieuGocId: doc.id }, 403);
    await call('post', director, url, { taiLieuGocId: cancelled.id }, 400);
    const tpl = await call('post', director, url, { taiLieuGocId: doc.id }, 201);
    const line = tpl.cacDong.find((l: { id: string }) => l.id === lineId);
    expect(line).toMatchObject({ trangThaiDoiChieu: 'DA-DOI-CHIEU', taiLieuGocId: doc.id, nguoiDoiChieuId: director.id });
    // Dòng không có tham chiếu thì không có gì để đối chiếu.
    await call('post', director, `/chat-luong/mau-ke-hoach-dong/${tpl.cacDong[1].id}/doi-chieu`, { taiLieuGocId: doc.id }, 400);

    const plan = await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200) as Plan;
    const item = plan.cacMuc.find((i) => i.loaiDiem === 'DIEM_DUNG')!;
    expect(item).toMatchObject({ trangThaiDoiChieu: 'DA-DOI-CHIEU', taiLieuGocId: doc.id });

    // Phiên bản mới giữ dấu; sửa nháp đổi tham chiếu thì về CHUA-DOI-CHIEU, giữ nguyên thì vẫn giữ.
    const v2 = await call('post', director, `/chat-luong/mau-ke-hoach/${tplId}/phien-ban-moi`, undefined, 201);
    expect(v2.cacDong[0].trangThaiDoiChieu).toBe('DA-DOI-CHIEU');
    const body = (ref: string) => ({
      ten: v2.ten, loaiCongViec: v2.loaiCongViec,
      cacDong: v2.cacDong.map((l: Record<string, unknown>, i: number) => ({
        noiDung: l.noiDung, loai: l.loai, thamChieuTieuChuan: i === 0 ? ref : l.thamChieuTieuChuan, taiLieuGocId: l.taiLieuGocId, tanSuat: l.tanSuat, loaiDiem: l.loaiDiem, benThucHien: l.benThucHien, canNghiemThu: l.canNghiemThu,
      })),
    });
    const same = await call('put', director, `/chat-luong/mau-ke-hoach/${v2.id}`, body('Chỉ dẫn kỹ thuật dự án (giả lập)'), 200);
    expect(same.cacDong[0].trangThaiDoiChieu).toBe('DA-DOI-CHIEU');
    const changed = await call('put', director, `/chat-luong/mau-ke-hoach/${v2.id}`, body('Chỉ dẫn kỹ thuật khác (giả lập)'), 200);
    expect(changed.cacDong[0].trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');

    const undone = await call('post', director, `/chat-luong/mau-ke-hoach-dong/${lineId}/bo-doi-chieu`, undefined, 201);
    expect(undone.cacDong.find((l: { id: string }) => l.id === lineId).trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');
    await call('post', director, `/chat-luong/mau-ke-hoach-dong/${lineId}/bo-doi-chieu`, undefined, 409);
  });

  it('bộ mẫu ví dụ nạp qua API: 3 mẫu hiệu lực, 3 loại thí nghiệm; chạy lại không nạp trùng; mọi dòng CHUA-DOI-CHIEU', async () => {
    const client = {
      call: async (method: string, path: string, body: unknown) => {
        const a = api(t.app, admin);
        const res = method === 'GET' ? await a.get(path) : await a.post(path, body as object);
        if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(res.body)}`);
        return res.body;
      },
    };
    const first = await loadQualitySamples(client, admin.token);
    const second = await loadQualitySamples(client, admin.token);
    expect(second.nap).toEqual([]);
    expect([...first.nap, ...first.boQua].sort()).toEqual(['VD-BT-BE-TRU', 'VD-BT-NHUA', 'VD-NEN-DAP']);
    const rows = await t.prisma.qualityPlanTemplate.findMany({ where: { code: { in: ['VD-BT-BE-TRU', 'VD-BT-NHUA', 'VD-NEN-DAP'] } }, include: { lines: true } });
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.status).toBe('HIEU_LUC');
      for (const l of r.lines) {
        expect(l.standardStatus).toBe('CHUA-DOI-CHIEU');
        expect(l.qtyPerCheck).toBeNull();
        expect(l.fixedCount).toBeNull();
      }
    }
    expect(await t.prisma.qualityTestType.count({ where: { code: { startsWith: 'VD-TN-' } } })).toBe(3);
  });
});

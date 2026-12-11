// M8-2 (docs/46 mục M8): tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ) chỉ thấy đúng phần việc được mời.
// Bài bắt buộc: "thầu phụ không thấy hợp đồng nhận thầu" (M8); "tài khoản ngoài không thấy dự án khác" (M10);
// "tài khoản ngoài chỉ thấy biên bản dự án mình, không thấy đơn giá giao thầu" (M3 bài 7, phần còn lại).
// Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXTERNAL_ROLES, externalMayCall, externalRowCondition } from '../../app/server/src/access/external-access.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const ctx = (role: 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU' | 'THAU_PHU', projectId: string, partnerId: string | null = null): UserContext => ({ userId: 'u', username: 'u', fullName: 'U', roles: [{ role, projectId }], grants: [], external: true, partnerId });

/** Các đường dẫn đang mở cho tài khoản ngoài, đọc từ mã nguồn: "PHƯƠNG_THỨC đường-dẫn" → vai trò khai báo. */
function openedRoutes(): Record<string, string> {
  const root = new URL('../../app/server/src/', import.meta.url);
  const opened: Record<string, string> = {};
  for (const entry of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!entry.endsWith('.controller.ts')) continue;
    const source = readFileSync(new URL(entry, root), 'utf8');
    for (const m of source.matchAll(/@ExternalAllowed\(([^)]*)\)\s*\n\s*@(Get|Post|Put|Patch|Delete)\('([^']*)'\)/g)) opened[`${m[2].toUpperCase()} ${m[3]}`] = m[1];
    // Mọi @ExternalAllowed phải đứng ngay trên khai báo đường dẫn để bài này đọc được.
    expect(source.match(/@ExternalAllowed\(/g)?.length ?? 0, entry).toBe([...source.matchAll(/@ExternalAllowed\(([^)]*)\)\s*\n\s*@(Get|Post|Put|Patch|Delete)\('([^']*)'\)/g)].length);
  }
  return opened;
}

describe('M8-2: quy tắc tài khoản ngoài (hàm thuần, cấu hình)', () => {
  it('đóng theo mặc định: đường dẫn không khai báo thì tài khoản ngoài bị chặn; khai báo cho vai trò nào thì chỉ vai trò đó gọi được', () => {
    const tvgs = ctx('TU_VAN_GIAM_SAT', 'p1');
    expect(externalMayCall(tvgs, undefined)).toBe(false);
    expect(externalMayCall(tvgs, [])).toBe(false);
    expect(externalMayCall(tvgs, ['THAU_PHU'])).toBe(false);
    expect(externalMayCall(tvgs, ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'])).toBe(true);
    // Tài khoản trong công ty không bị lớp này chặn (quyền của họ kiểm ở tầng nghiệp vụ như cũ).
    expect(externalMayCall({ ...tvgs, external: false }, undefined)).toBe(true);
  });

  it('danh sách đường dẫn đang mở cho tài khoản ngoài đúng như đã duyệt (thêm, bớt phải sửa bài này)', () => {
    expect(openedRoutes()).toEqual({
      'GET toi': '...MOI_TAI_KHOAN_NGOAI',
      // M26-1: tài khoản ngoài đọc trang đầu để được đưa về trang dự án rút gọn. Đổi trang và trang Hôm nay vẫn đóng.
      'GET trang-dau': '...MOI_TAI_KHOAN_NGOAI',
      'POST toi/doi-mat-khau': '...MOI_TAI_KHOAN_NGOAI',
      // VC-4 (docs/74): tài khoản ngoài tự cài, tắt xác thực hai lớp và tạo lại mã khôi phục của chính mình.
      'GET toi/hai-lop': '...MOI_TAI_KHOAN_NGOAI',
      'POST toi/hai-lop/bat-dau': '...MOI_TAI_KHOAN_NGOAI',
      'POST toi/hai-lop/xac-nhan': '...MOI_TAI_KHOAN_NGOAI',
      'POST toi/hai-lop/tat': '...MOI_TAI_KHOAN_NGOAI',
      'POST toi/hai-lop/ma-khoi-phuc': '...MOI_TAI_KHOAN_NGOAI',
      // VC-4c: máy đã ghi nhớ của chính mình.
      'GET toi/hai-lop/may': '...MOI_TAI_KHOAN_NGOAI',
      'DELETE toi/hai-lop/may/:id': '...MOI_TAI_KHOAN_NGOAI',
      'POST toi/hai-lop/may/quen-tat-ca': '...MOI_TAI_KHOAN_NGOAI',
      'GET du-an': '...MOI_TAI_KHOAN_NGOAI',
      // M8-6: tư vấn giám sát vào được khi dự án bật cờ `tuVanGiamSatXemHopDong` (mặc định tắt).
      // M8-8: bên giám sát đọc cây hạng mục (chỉ mã, tên, lý trình) để các trang nhật ký, nghiệm thu, đề trình hiện tên hạng mục.
      'GET du-an/:projectId/hang-muc': '...BEN_GIAM_SAT',
      'GET du-an/:projectId/hop-dong': "'THAU_PHU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT'",
      'GET hop-dong/:id': "'THAU_PHU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT'",
      'GET hop-dong/:id/boq': "'THAU_PHU', 'CHU_DAU_TU', 'TU_VAN_GIAM_SAT'",
      // M8-6: cổng của thầu phụ, mỗi đường dẫn một cờ theo dự án (mặc định tắt).
      'GET hop-dong/:id/thau-phu/thanh-toan': "'THAU_PHU'",
      'GET thau-phu/thanh-toan/:id': "'THAU_PHU'",
      'GET hop-dong/:id/thau-phu/cap-ho': "'THAU_PHU'",
      // M25-4: cổng xem báo cáo tuần đã gửi cho chủ đầu tư (chỉ khi dự án bật cờ ownerReports, mặc định tắt).
      'GET du-an/:projectId/chu-dau-tu/bao-cao-tuan': "'CHU_DAU_TU'",
      'GET chu-dau-tu/bao-cao-tuan/:id': "'CHU_DAU_TU'",
      'GET chu-dau-tu/bao-cao-tuan/:id/tep': "'CHU_DAU_TU'",
      // M8-10: thầu phụ đính kèm được ảnh sau sửa của tồn tại giao cho mình (chỉ loại SiteIssueFix, kiểm ở attachments.controller).
      'POST tep': "...BEN_GIAM_SAT, 'THAU_PHU'",
      'GET tep': '...BEN_THI_CONG_NGOAI',
      'GET tep/:id': '...BEN_THI_CONG_NGOAI',
      'GET tep/:id/kiem-tra': '...BEN_THI_CONG_NGOAI',
      'GET tep/:id/ban-xem': '...BEN_THI_CONG_NGOAI', // M22-6: bản in dấu, cùng kiểm tra như tải tệp.
      // TQ-4: thư viện ảnh hiện trường. Tài khoản ngoài chỉ nhận ảnh của chứng từ họ được xem (lọc trong controller).
      'GET anh-hien-truong': '...BEN_THI_CONG_NGOAI',
      'GET anh-hien-truong/:id/thu-nho': '...BEN_THI_CONG_NGOAI',
      'GET anh-hien-truong/:id/anh': '...BEN_THI_CONG_NGOAI',
      'POST anh-hien-truong/tai-nen': '...BEN_THI_CONG_NGOAI',
      'POST nghiem-thu/bien-ban/:id/ky': '...BEN_GIAM_SAT',
      'POST nghiem-thu/bien-ban/:id/tra-lai': '...BEN_GIAM_SAT',
      'GET du-an/:projectId/nhat-ky': '...BEN_GIAM_SAT',
      'GET nhat-ky/:id': '...BEN_GIAM_SAT',
      'POST nhat-ky/:id/xac-nhan': '...BEN_GIAM_SAT',
      'POST nhat-ky/:id/tu-choi': '...BEN_GIAM_SAT',
      'GET du-an/:projectId/nghiem-thu/bien-ban': '...BEN_GIAM_SAT',
      'GET nghiem-thu/bien-ban/:id': '...BEN_GIAM_SAT',
      'GET du-an/:projectId/de-trinh': '...BEN_GIAM_SAT',
      'GET de-trinh/:id': '...BEN_GIAM_SAT',
      'POST de-trinh/:id/tra-loi': '...BEN_GIAM_SAT',
      'GET du-an/:projectId/hoi-dap': '...BEN_GIAM_SAT',
      'GET hoi-dap/:id': '...BEN_GIAM_SAT',
      'POST hoi-dap/:id/tra-loi': '...BEN_GIAM_SAT',
      // M8-6: thầu phụ vào được khi dự án bật cờ `thauPhuXemTonTai`, chỉ thấy tồn tại giao cho đối tác mình.
      'GET du-an/:projectId/ton-tai': '...BEN_THI_CONG_NGOAI',
      'GET ton-tai/:id': '...BEN_THI_CONG_NGOAI',
      // M27-3: bên giám sát đọc và cập nhật trạng thái của bên mình. Thầu phụ không mở (việc M8-10).
      'GET ton-tai/:id/trang-thai-ben': '...BEN_GIAM_SAT',
      'POST ton-tai/:id/trang-thai-ben': '...BEN_GIAM_SAT',
      'GET hoi-dap/:id/trang-thai-ben': '...BEN_GIAM_SAT',
      'POST hoi-dap/:id/trang-thai-ben': '...BEN_GIAM_SAT',
      'GET de-trinh/:id/trang-thai-ben': '...BEN_GIAM_SAT',
      'POST de-trinh/:id/trang-thai-ben': '...BEN_GIAM_SAT',
      // M27-4: danh sách trạng thái hiện tại theo loại. Cùng cửa bên giám sát; thầu phụ không mở.
      'GET du-an/:projectId/trang-thai-ben': '...BEN_GIAM_SAT',
      // M27-1: hồ sơ dự án — xem cây, thư mục, tài liệu, tìm, gói nén và tải tệp khi dự án mở cờ.
      'GET du-an/:projectId/ho-so/thu-muc': '...BEN_THI_CONG_NGOAI',
      'GET du-an/:projectId/ho-so/thu-muc/:folderId': '...BEN_THI_CONG_NGOAI',
      'GET du-an/:projectId/ho-so/thu-muc/:folderId/goi': '...BEN_THI_CONG_NGOAI',
      'GET du-an/:projectId/ho-so/tai-lieu/:documentId': '...BEN_THI_CONG_NGOAI',
      'GET du-an/:projectId/ho-so/tim': '...BEN_THI_CONG_NGOAI',
      'POST du-an/:projectId/ho-so/tai-lieu': '...BEN_THI_CONG_NGOAI',
      'POST du-an/:projectId/ho-so/tai-lieu/:documentId/phien-ban': '...BEN_THI_CONG_NGOAI',
      // M28-8 (docs/61 mục 3.9, 4.9): tài liệu kho được chia sẻ có hạn cho CHÍNH tài khoản ngoài đó (DocumentShare); mọi đường dẫn khác của kho,
      // sổ văn thư, tìm hồ sơ vẫn đóng.
      'GET kho-ho-so/duoc-chia-se': '...BEN_THI_CONG_NGOAI',
      'GET kho-ho-so/duoc-chia-se/:shareId': '...BEN_THI_CONG_NGOAI',
      'GET kho-ho-so/duoc-chia-se/:shareId/phien-ban/:versionId/tep': '...BEN_THI_CONG_NGOAI',
      // VC-3 (docs/74): phiếu chuyển giao gửi cho CHÍNH tài khoản ngoài đó — xem và xác nhận đã nhận; lập, hủy phiếu vẫn đóng.
      'GET kho-ho-so/phieu-chuyen-giao-den': '...BEN_THI_CONG_NGOAI',
      'GET kho-ho-so/phieu-chuyen-giao-den/:id': '...BEN_THI_CONG_NGOAI',
      'POST kho-ho-so/phieu-chuyen-giao-den/:id/xac-nhan': '...BEN_THI_CONG_NGOAI',
      // SX-5 (docs/73): album ảnh được chia sẻ có hạn cho CHÍNH chủ đầu tư, tư vấn giám sát đó (PhotoAlbumShare); lập, sửa album vẫn đóng.
      'GET album-anh/duoc-chia-se': '...BEN_GIAM_SAT',
      'GET album-anh/duoc-chia-se/:shareId': '...BEN_GIAM_SAT',
      'GET album-anh/duoc-chia-se/:shareId/anh/:itemId/tep': '...BEN_GIAM_SAT',
      // M23-5b: thầu phụ báo và xem sự cố của mình; tư vấn giám sát xem khi dự án bật cờ `tuVanGiamSatXemAnToan` (mặc định tắt).
      // Bản rút gọn: không chi tiết nhạy cảm, tên người báo ẩn. Các đường dẫn khác của an toàn vẫn đóng.
      'GET du-an/:projectId/an-toan/su-co': "'THAU_PHU', 'TU_VAN_GIAM_SAT'",
      'GET an-toan/su-co/:id': "'THAU_PHU', 'TU_VAN_GIAM_SAT'",
      'POST du-an/:projectId/an-toan/su-co': "'THAU_PHU'",
      // M12-12 (docs/58 mục A.4.4): tiến độ chỉ đọc khi dự án bật `chuDauTuXemTienDo` / `tuVanGiamSatXemTienDo` (mặc định tắt).
      // Không tiền, không dòng BOQ, không lịch sử chỉnh. Các đường dẫn tiến độ khác vẫn đóng.
      'GET du-an/:projectId/tien-do/chia-se': "'CHU_DAU_TU', 'TU_VAN_GIAM_SAT'",
      // M8-10 (docs/58 mục G.2): thầu phụ tự báo đã sửa tồn tại giao cho đối tác mình (cờ `thauPhuXemTonTai`); không đóng được.
      'POST thau-phu/ton-tai/:id/bao-da-sua': "'THAU_PHU'",
      // M31-1b (docs/64 mục 3.1): tư vấn giám sát của dự án tự ghi và xem chấp thuận điểm dừng của mục kế hoạch chất lượng (kiểm vai trò ở dự án
      // trong controller). Các đường dẫn chất lượng khác vẫn đóng.
      'POST chat-luong/ke-hoach-muc/:id/diem-dung': "'TU_VAN_GIAM_SAT'",
      'GET chat-luong/ke-hoach-muc/:id/diem-dung': "'TU_VAN_GIAM_SAT'",
      // M31-3 (docs/64 mục 4.4, 5): NCR — thầu phụ xem NCR giao cho đối tác mình (cờ thauPhuXemTonTai) và ghi phân tích; tư vấn giám sát xem
      // và cập nhật trạng thái bên mình khi dự án bật `tuVanGiamSatXemChatLuong` (mặc định tắt). Chủ đầu tư không mở.
      'GET du-an/:projectId/chat-luong/ncr': "'THAU_PHU', 'TU_VAN_GIAM_SAT'",
      'GET chat-luong/ncr/:id': "'THAU_PHU', 'TU_VAN_GIAM_SAT'",
      'PUT thau-phu/ncr/:id/phan-tich': "'THAU_PHU'",
      'GET chat-luong/ncr/:id/trang-thai-ben': "'TU_VAN_GIAM_SAT'",
      'POST chat-luong/ncr/:id/trang-thai-ben': "'TU_VAN_GIAM_SAT'",
      // M31-3b (docs/64 mục 4.2, 5): tư vấn giám sát xem kế hoạch (đã trình trở đi), phiếu kiểm tra chất lượng đã gửi, thí nghiệm khi dự án bật
      // `tuVanGiamSatXemChatLuong` (mặc định tắt). Chỉ đọc; thầu phụ, chủ đầu tư không mở.
      'GET du-an/:projectId/chat-luong/ke-hoach': "'TU_VAN_GIAM_SAT'",
      'GET chat-luong/ke-hoach/:id': "'TU_VAN_GIAM_SAT'",
      'GET du-an/:projectId/chat-luong/kiem-tra': "'TU_VAN_GIAM_SAT'",
      'GET chat-luong/kiem-tra/:id': "'TU_VAN_GIAM_SAT'",
      'GET du-an/:projectId/chat-luong/thi-nghiem': "'TU_VAN_GIAM_SAT'",
      'GET chat-luong/thi-nghiem/:id': "'TU_VAN_GIAM_SAT'",
      // M8-10: cổng nhà cung cấp — chỉ đúng các đường dẫn này. Nhà cung cấp KHÔNG được hưởng các đường dẫn BEN_THI_CONG_NGOAI ở trên;
      // chỉ bốn đường dẫn chung (toi, trang-dau, doi-mat-khau, du-an) mở cho MOI_TAI_KHOAN_NGOAI.
      'GET nha-cung-cap/yeu-cau-bao-gia': "'NHA_CUNG_CAP'",
      'GET nha-cung-cap/yeu-cau-bao-gia/:id': "'NHA_CUNG_CAP'",
      'POST nha-cung-cap/yeu-cau-bao-gia/:id/bao-gia': "'NHA_CUNG_CAP'",
      'GET nha-cung-cap/don-mua': "'NHA_CUNG_CAP'",
      'GET nha-cung-cap/don-mua/:id': "'NHA_CUNG_CAP'",
      'POST nha-cung-cap/don-mua/:id/xac-nhan': "'NHA_CUNG_CAP'",
      'POST nha-cung-cap/don-mua/:id/lich-giao': "'NHA_CUNG_CAP'",
      'GET nha-cung-cap/don-mua/:id/hoa-don': "'NHA_CUNG_CAP'",
      // M8-10b (docs/58 mục G.3): nhà cung cấp đính kèm và tải lại tệp báo giá của chính mình; đường dẫn tệp chung /tep vẫn đóng.
      'POST nha-cung-cap/bao-gia/:id/tep': "'NHA_CUNG_CAP'",
      'GET nha-cung-cap/bao-gia/:id/tep/:tepId': "'NHA_CUNG_CAP'",
    });
  });

  it('vai trò ngoài không có quyền xem đơn giá giao thầu, dòng tiền, kho, quản lý người dùng', () => {
    for (const role of EXTERNAL_ROLES) {
      for (const forbidden of ['XEM_DON_GIA_GIAO_THAU', 'DONG_TIEN_XEM', 'KHO_XEM', 'KHO_XEM_GIA', 'NGUOI_DUNG_QUAN_LY', 'NHAT_KY_TRUY_CAP_XEM', 'CONG_NO_NCC_XEM', 'DON_MUA_XEM'] as const) {
        expect(ROLE_PERMISSIONS[role], `${role} ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it('lọc dòng: thầu phụ chỉ hợp đồng giao thầu của đối tác mình; bên giám sát chỉ hợp đồng nhận thầu; không thấy bản nháp', () => {
    expect(externalRowCondition(ctx('THAU_PHU', 'p1', 'dt1'), 'Contract')).toEqual({ OR: [{ projectId: 'p1', direction: 'GIAO_THAU', partyBId: 'dt1' }] });
    // Thầu phụ chưa gắn đối tác: điều kiện không bao giờ khớp.
    expect(externalRowCondition(ctx('THAU_PHU', 'p1'), 'Contract')).toEqual({ OR: [{ projectId: 'p1', direction: 'GIAO_THAU', partyBId: '00000000-0000-0000-0000-000000000000' }] });
    expect(externalRowCondition(ctx('CHU_DAU_TU', 'p1'), 'Contract')).toEqual({ OR: [{ projectId: 'p1', direction: 'NHAN_THAU' }] });
    // Phiên bản hợp đồng và dòng BOQ: chỉ của phiên bản đã hiệu lực (M8-4).
    expect(externalRowCondition(ctx('TU_VAN_GIAM_SAT', 'p1'), 'BoqLine')).toEqual({ contract: { OR: [{ projectId: 'p1', direction: 'NHAN_THAU' }] }, version: { status: 'HIEU_LUC' } });
    expect(externalRowCondition(ctx('THAU_PHU', 'p1', 'dt1'), 'ContractVersion')).toEqual({ status: 'HIEU_LUC', contract: { OR: [{ projectId: 'p1', direction: 'GIAO_THAU', partyBId: 'dt1' }] } });
    expect(externalRowCondition(ctx('TU_VAN_GIAM_SAT', 'p1'), 'SiteDiary')).toEqual({ status: { not: 'NHAP' } });
    expect(externalRowCondition(ctx('TU_VAN_GIAM_SAT', 'p1'), 'AcceptanceRecord')).toEqual({ status: { not: 'NHAP' }, type: { not: 'NOI_BO' } });
    expect(externalRowCondition(ctx('TU_VAN_GIAM_SAT', 'p1'), 'Rfi')).toBeNull();
    expect(externalRowCondition({ ...ctx('THAU_PHU', 'p1', 'dt1'), external: false }, 'Contract')).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M8-2: tài khoản ngoài (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let editor: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let chief: TestUser;
  let tvgs: TestUser; // tư vấn giám sát của dự án
  let owner: TestUser; // chủ đầu tư của dự án
  let sub: TestUser; // thầu phụ 1 của dự án
  let mainContract: ContractFixture;
  let subContract: ContractFixture;
  let otherSubContract: ContractFixture;
  let lineKey: string;
  let sub1Id: string;
  let sub2Id: string;
  const PASSWORD = 'mat-khau-gia-lap-ngoai';

  const invite = async (body: Record<string, unknown>, status = 201) => {
    const res = await api(t.app, admin).post('/tai-khoan-ngoai', { tenDangNhap: uniq('ngoai'), hoTen: 'Người ngoài giả lập', matKhau: PASSWORD, duAnId: projectId, ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as { id: string; username: string; external: boolean; partnerId: string | null; expiresAt: string | null; message?: string };
  };
  const login = async (username: string, id: string): Promise<TestUser> => ({ id, token: (await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: PASSWORD }).expect(200)).body.token });
  const inviteAndLogin = async (body: Record<string, unknown>) => {
    const user = await invite(body);
    return login(user.username, user.id);
  };
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (tài khoản ngoài)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (tài khoản ngoài)');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (tài khoản ngoài)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    sub1Id = (await createPartner(t.prisma, 'Thầu phụ giả lập số 1', ['THAU_PHU'])).id;
    sub2Id = (await createPartner(t.prisma, 'Thầu phụ giả lập số 2', ['THAU_PHU'])).id;
    mainContract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-TKN-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '9000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    lineKey = (await api(t.app, editor).post(`/phien-ban/${mainContract.versions[0].id}/boq`, { phanId: mainContract.parts[0].id, noiDung: 'Bê tông thân trụ C30', donVi: 'm3', khoiLuong: '800', donGia: '2500000' }).expect(201)).body.lineKey;
    await activateViaApi(t.app, editor, director, mainContract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    const subBody = (so: string, benNhanId: string) => ({ chieu: 'GIAO_THAU', so, ngayKy: '2026-08-10', benGiaoId: self.id, benNhanId, giaTri: '900000000', hopDongChaId: mainContract.id, phan: [{ ma: 'P1', ten: 'Thi công cọc', loaiGia: 'DON_GIA_CO_DINH' }] });
    subContract = await createContractViaApi(t.app, editor, projectId, subBody('HĐTP-TKN-01', sub1Id));
    otherSubContract = await createContractViaApi(t.app, editor, projectId, subBody('HĐTP-TKN-02', sub2Id));

    tvgs = await inviteAndLogin({ vaiTro: 'TU_VAN_GIAM_SAT' });
    owner = await inviteAndLogin({ vaiTro: 'CHU_DAU_TU', doiTacId: investor.id });
    sub = await inviteAndLogin({ vaiTro: 'THAU_PHU', doiTacId: sub1Id });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('mời tài khoản ngoài: luôn theo một dự án và một vai trò ngoài; thầu phụ phải gắn đối tác; không lẫn với tài khoản trong công ty', async () => {
    await invite({ vaiTro: 'THAU_PHU' }, 400); // thiếu đối tác
    await invite({ vaiTro: 'CHI_HUY_TRUONG' }, 400); // không phải vai trò ngoài
    await invite({ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: randomUUID() }, 404);
    await invite({ vaiTro: 'TU_VAN_GIAM_SAT', hetHan: '2026-01-01' }, 400); // hạn mời đã qua
    await api(t.app, chief).post('/tai-khoan-ngoai', { tenDangNhap: uniq('ngoai'), hoTen: 'X', matKhau: PASSWORD, duAnId: projectId, vaiTro: 'TU_VAN_GIAM_SAT' }).expect(403);

    // Tài khoản ngoài không nhận vai trò trong công ty, không nhận vai trò toàn công ty, không được cấp quyền riêng xem đơn giá.
    await api(t.app, admin).post(`/nguoi-dung/${tvgs.id}/vai-tro`, { vaiTro: 'CHI_HUY_TRUONG', duAnId: projectId }).expect(400);
    await api(t.app, admin).post(`/nguoi-dung/${tvgs.id}/vai-tro`, { vaiTro: 'TU_VAN_GIAM_SAT', duAnId: null }).expect(400);
    await api(t.app, admin).post(`/nguoi-dung/${tvgs.id}/vai-tro`, { vaiTro: 'THAU_PHU', duAnId: projectId }).expect(400); // chưa gắn đối tác
    await api(t.app, admin).post(`/nguoi-dung/${tvgs.id}/quyen-cap-rieng`, { duAnId: projectId, quyen: 'XEM_DON_GIA_GIAO_THAU' }).expect(400);
    // Tài khoản trong công ty không nhận vai trò ngoài.
    await api(t.app, admin).post(`/nguoi-dung/${chief.id}/vai-tro`, { vaiTro: 'THAU_PHU', duAnId: projectId }).expect(400);

    const list = (await api(t.app, admin).get(`/tai-khoan-ngoai?duAnId=${projectId}`).expect(200)).body as { id: string; external: boolean; tenDoiTac: string | null; daHetHan: boolean; roles: { role: string; projectId: string }[] }[];
    expect(ids(list).sort()).toEqual([tvgs.id, owner.id, sub.id].sort());
    expect(list.find((u) => u.id === sub.id)).toMatchObject({ external: true, tenDoiTac: 'Thầu phụ giả lập số 1', daHetHan: false, roles: [{ role: 'THAU_PHU', projectId }] });
    expect((await api(t.app, admin).get(`/tai-khoan-ngoai?duAnId=${otherProjectId}`).expect(200)).body).toEqual([]);
    expect((await api(t.app, tvgs).get('/toi').expect(200)).body).toMatchObject({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: projectId }] });
    expect((await api(t.app, chief).get('/toi').expect(200)).body.taiKhoanNgoai).toBe(false);
    // Việc mời được ghi vào nhật ký truy cập.
    const logged = (await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${admin.id}&loai=DOI_QUYEN&duAnId=${projectId}`).expect(200)).body.dong as { chiTiet: { thaoTac: string; vaiTro: string; doiTuong: { id: string } } }[];
    expect(logged.filter((r) => r.chiTiet.thaoTac === 'MOI_TAI_KHOAN_NGOAI').map((r) => [r.chiTiet.doiTuong.id, r.chiTiet.vaiTro]).sort()).toEqual([[tvgs.id, 'TU_VAN_GIAM_SAT'], [owner.id, 'CHU_DAU_TU'], [sub.id, 'THAU_PHU']].sort());
  });

  it('M8 bài bắt buộc: thầu phụ không thấy hợp đồng nhận thầu, không thấy hợp đồng của thầu phụ khác; chỉ thấy hợp đồng giao thầu của mình', async () => {
    const list = (await api(t.app, sub).get(`/du-an/${projectId}/hop-dong`).expect(200)).body as { id: string; direction: string }[];
    expect(list.map((c) => [c.id, c.direction])).toEqual([[subContract.id, 'GIAO_THAU']]);
    await api(t.app, sub).get(`/hop-dong/${mainContract.id}`).expect(404);
    await api(t.app, sub).get(`/hop-dong/${otherSubContract.id}`).expect(404);
    const own = (await api(t.app, sub).get(`/hop-dong/${subContract.id}`).expect(200)).body;
    expect(own).toMatchObject({ id: subContract.id, number: 'HĐTP-TKN-01', parentContract: null, parentContractId: null, bidPackage: null, subcontracts: [] });
    expect(JSON.stringify(own)).not.toContain(mainContract.id);
    expect(JSON.stringify(own)).not.toContain('HĐ-TKN-01');
    // Người trong công ty vẫn thấy đủ như cũ.
    expect(ids((await api(t.app, editor).get(`/du-an/${projectId}/hop-dong`).expect(200)).body).sort()).toEqual([mainContract.id, subContract.id, otherSubContract.id].sort());
    expect((await api(t.app, editor).get(`/hop-dong/${subContract.id}`).expect(200)).body.parentContract).toMatchObject({ id: mainContract.id });
    // Đổi tài khoản sang đối tác khác thì thấy theo đối tác mới (lọc theo đối tác, không theo người).
    await api(t.app, admin).put(`/tai-khoan-ngoai/${sub.id}`, { doiTacId: null }).expect(400);
    await api(t.app, admin).put(`/tai-khoan-ngoai/${sub.id}`, { doiTacId: sub2Id }).expect(200);
    expect(ids((await api(t.app, sub).get(`/du-an/${projectId}/hop-dong`).expect(200)).body)).toEqual([otherSubContract.id]);
    await api(t.app, admin).put(`/tai-khoan-ngoai/${sub.id}`, { doiTacId: sub1Id }).expect(200);
    // Chủ đầu tư thấy hợp đồng nhận thầu của chính họ với 368, không thấy hợp đồng giao thầu (M8-4); tư vấn giám sát chưa mở.
    expect(ids((await api(t.app, owner).get(`/du-an/${projectId}/hop-dong`).expect(200)).body)).toEqual([mainContract.id]);
    expect((await api(t.app, owner).get(`/hop-dong/${mainContract.id}`).expect(200)).body).toMatchObject({ number: 'HĐ-TKN-01', subcontracts: [] });
    await api(t.app, owner).get(`/hop-dong/${subContract.id}`).expect(404);
    await api(t.app, tvgs).get(`/du-an/${projectId}/hop-dong`).expect(403);
  });

  it('đóng theo mặc định: tài khoản ngoài bị từ chối mọi chức năng không mở đích danh, kể cả trong dự án của mình', async () => {
    const blocked = [
      '/tong-quan', '/nhac-han', '/thong-bao', '/nguoi-dung', '/tai-khoan-ngoai', '/nhat-ky-truy-cap', '/doi-tac', '/bao-lanh', '/cong-no', '/kho', '/vat-tu',
      `/du-an/${projectId}`, `/du-an/${projectId}/cong-no`, `/du-an/${projectId}/nhan-su`, `/du-an/${projectId}/ton-kho`, `/du-an/${projectId}/don-mua`, `/du-an/${projectId}/bao-hiem`,
      `/hop-dong/${subContract.id}/boq/xuat-excel`, `/hop-dong/${subContract.id}/nhat-ky/luy-ke`, `/hop-dong/${subContract.id}/thanh-toan/ky`, `/hop-dong/${subContract.id}/tam-ung`, `/hop-dong/${subContract.id}/lich-su`,
      `/hop-dong/${mainContract.id}/boq/xuat-excel`, `/hop-dong/${mainContract.id}/cong-no`, `/du-an/${projectId}/ho-so-hoan-thanh/goi`,
    ];
    for (const user of [tvgs, owner, sub]) {
      for (const url of blocked) {
        const res = await api(t.app, user).get(url);
        expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBe(403);
        expect(res.body.message).toBe('Tài khoản ngoài không được dùng chức năng này.');
      }
      await api(t.app, user).post(`/du-an/${projectId}/nhat-ky`, {}).expect(403);
      await api(t.app, user).post(`/du-an/${projectId}/de-trinh`, {}).expect(403);
    }
    // M8-10: POST /tep mở cho thầu phụ (chỉ ảnh sau sửa tồn tại của mình — bài tests/server/supplier-portal-m8-10.test.ts).
    // Thiếu tệp thì báo thiếu tệp, không còn bị chặn ở cổng.
    await api(t.app, sub).post('/tep', {}).expect(400);
    // Thầu phụ không vào phần của bên giám sát.
    await api(t.app, sub).get(`/du-an/${projectId}/nhat-ky`).expect(403);
    await api(t.app, sub).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(403);
    await api(t.app, sub).get(`/du-an/${projectId}/de-trinh`).expect(403);
    // Bị chặn thì không để lại dòng "đã xem dữ liệu nhạy cảm".
    expect((await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${sub.id}&loai=XEM_NHAY_CAM`).expect(200)).body.tong).toBe(0);
  });

  it('M10 bài bắt buộc: tài khoản ngoài không thấy dự án khác', async () => {
    const otherChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }, { role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    const foreign = (await api(t.app, otherChief).post(`/du-an/${otherProjectId}/hoi-dap`, { tieuDe: 'Câu hỏi của dự án khác (giả lập)', cauHoi: 'Nội dung', nguoiTraLoi: 'Tư vấn dự án khác', hanTraLoi: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10) }).expect(201)).body;
    for (const user of [tvgs, owner, sub]) {
      expect(ids((await api(t.app, user).get('/du-an').expect(200)).body)).toEqual([projectId]);
    }
    for (const user of [tvgs, owner]) {
      await api(t.app, user).get(`/du-an/${otherProjectId}/nhat-ky`).expect(404);
      await api(t.app, user).get(`/du-an/${otherProjectId}/de-trinh`).expect(404);
      await api(t.app, user).get(`/du-an/${otherProjectId}/hoi-dap`).expect(404);
      await api(t.app, user).get(`/du-an/${otherProjectId}/ton-tai`).expect(404);
      await api(t.app, user).get(`/du-an/${otherProjectId}/nghiem-thu/bien-ban`).expect(404);
      await api(t.app, user).get(`/hoi-dap/${foreign.id}`).expect(404);
      await api(t.app, user).post(`/hoi-dap/${foreign.id}/tra-loi`, { noiDung: 'Trả lời chui' }).expect(404);
    }
    await api(t.app, sub).get(`/du-an/${otherProjectId}/hop-dong`).expect(404);
  });

  it('tư vấn giám sát xác nhận nhật ký bằng tài khoản của mình, đúng tư cách; không thấy nhật ký nháp', async () => {
    await api(t.app, chief).put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['congViec'], vaiTroXacNhan: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] }).expect(200);
    const diary = (date: string) => ({ khoaDongBo: randomUUID(), ngay: date, ca: 'CA_NGAY', hopDongId: mainContract.id, thoiTiet: { sang: 'Nắng' }, congViec: [{ viTri: 'Trụ T2', moTa: 'Đổ bê tông thân trụ' }], nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }], thietBi: [{ ten: 'Cẩu 25 tấn', soLuong: '1' }] });
    const draft = (await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, diary('2026-10-01')).expect(201)).body;
    const sent = (await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, diary('2026-10-02')).expect(201)).body;
    await api(t.app, engineer).post(`/nhat-ky/${sent.id}/gui-xac-nhan`).expect(201);

    expect(ids((await api(t.app, tvgs).get(`/du-an/${projectId}/nhat-ky`).expect(200)).body)).toEqual([sent.id]);
    await api(t.app, tvgs).get(`/nhat-ky/${draft.id}`).expect(404);
    expect((await api(t.app, tvgs).get(`/nhat-ky/${sent.id}`).expect(200)).body.conThieuXacNhan).toEqual(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT']);
    // Tài khoản ngoài không sửa, không xóa, không đính chính nhật ký.
    await api(t.app, tvgs).put(`/nhat-ky/${sent.id}`, diary('2026-10-02')).expect(403);
    await api(t.app, tvgs).delete(`/nhat-ky/${sent.id}`).expect(403);

    const afterChief = (await api(t.app, chief).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(201)).body;
    expect(afterChief.status).toBe('CHO_XAC_NHAN'); // còn thiếu tư vấn giám sát
    const afterTvgs = (await api(t.app, tvgs).post(`/nhat-ky/${sent.id}/xac-nhan`, { yKien: 'Đồng ý (giả lập)' }).expect(201)).body;
    expect(afterTvgs.status).toBe('DA_XAC_NHAN');
    expect(afterTvgs.confirmations.map((c: { role: string; userId: string; decision: string }) => [c.role, c.userId, c.decision])).toEqual(expect.arrayContaining([['CHI_HUY_TRUONG', chief.id, 'XAC_NHAN'], ['TU_VAN_GIAM_SAT', tvgs.id, 'XAC_NHAN']]));
    await api(t.app, tvgs).post(`/nhat-ky/${sent.id}/xac-nhan`).expect(409);

    // Từ chối phải có lý do; chủ đầu tư từ chối với tư cách chủ đầu tư.
    const second = (await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, diary('2026-10-03')).expect(201)).body;
    await api(t.app, engineer).post(`/nhat-ky/${second.id}/gui-xac-nhan`).expect(201);
    await api(t.app, owner).post(`/nhat-ky/${second.id}/tu-choi`, {}).expect(400);
    const rejected = (await api(t.app, owner).post(`/nhat-ky/${second.id}/tu-choi`, { yKien: 'Thiếu khối lượng (giả lập)' }).expect(201)).body;
    expect(rejected.status).toBe('TU_CHOI');
    expect(rejected.confirmations.at(-1)).toMatchObject({ role: 'CHU_DAU_TU', userId: owner.id, decision: 'TU_CHOI' });
    await api(t.app, chief).put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: ['congViec'], vaiTroXacNhan: ['CHI_HUY_TRUONG'] }).expect(200);
  });

  it('tư vấn giám sát, chủ đầu tư tự trả lời đề trình và hỏi đáp của dự án mình; không thấy đề trình nháp; không lập, không hủy', async () => {
    const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const base = { loai: 'BIEN_PHAP_THI_CONG', tieuDe: 'Biện pháp thi công thân trụ (giả lập)', nguoiNhan: 'Tư vấn giám sát giả lập' };
    const draft = (await api(t.app, engineer).post(`/du-an/${projectId}/de-trinh`, { ...base, tieuDe: 'Bản nháp chưa trình (giả lập)' }).expect(201)).body;
    const submittal = (await api(t.app, engineer).post(`/du-an/${projectId}/de-trinh`, base).expect(201)).body;
    await api(t.app, engineer).post(`/de-trinh/${submittal.id}/gui`, { noiDung: 'Trình biện pháp', hanTraLoi: due }).expect(201);

    expect(ids((await api(t.app, tvgs).get(`/du-an/${projectId}/de-trinh`).expect(200)).body)).toEqual([submittal.id]);
    await api(t.app, tvgs).get(`/de-trinh/${draft.id}`).expect(404);
    await api(t.app, tvgs).post(`/de-trinh/${submittal.id}/huy`, { lyDo: 'Không được' }).expect(403);
    const answered = (await api(t.app, tvgs).post(`/de-trinh/${submittal.id}/tra-loi`, { ketQua: 'CHAP_THUAN_CO_Y_KIEN', yKien: 'Bổ sung bản tính ván khuôn (giả lập)' }).expect(201)).body;
    expect(answered).toMatchObject({ trangThai: 'CHAP_THUAN_CO_Y_KIEN' });
    expect((await t.prisma.submittalRound.findFirstOrThrow({ where: { submittalId: submittal.id } })).respondedById).toBe(tvgs.id);

    const rfi = (await api(t.app, engineer).post(`/du-an/${projectId}/hoi-dap`, { tieuDe: 'Cao độ đỉnh bệ trụ T2 (giả lập)', cauHoi: 'Bản vẽ ghi hai cao độ khác nhau', nguoiTraLoi: 'Chủ đầu tư giả lập', hanTraLoi: due }).expect(201)).body;
    expect(ids((await api(t.app, owner).get(`/du-an/${projectId}/hoi-dap`).expect(200)).body)).toContain(rfi.id);
    const reply = (await api(t.app, owner).post(`/hoi-dap/${rfi.id}/tra-loi`, { noiDung: 'Lấy theo bản vẽ KC-05 (giả lập)' }).expect(201)).body;
    expect(reply.trangThai).toBe('DA_TRA_LOI');
    await api(t.app, owner).post(`/hoi-dap/${rfi.id}/dong`, {}).expect(403);
    expect(Array.isArray((await api(t.app, owner).get(`/du-an/${projectId}/ton-tai`).expect(200)).body)).toBe(true);
  });

  it('M3 bài 7: tài khoản ngoài chỉ thấy biên bản đã trình ký của hợp đồng nhận thầu dự án mình; không thấy nháp, nội bộ, biên bản và đơn giá giao thầu', async () => {
    const record = (contractId: string, number: string, extra: Record<string, unknown> = {}) =>
      t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type: 'CONG_VIEC', number, date: new Date('2026-10-10T00:00:00.000Z'), conclusion: 'DAT', status: 'CHO_KY', authorId: engineer.id, round: 1, lines: { create: [{ projectId, boqLineKey: lineKey, quantity: '10', sortOrder: 0 }] }, ...extra } });
    const visible = await record(mainContract.id, 'BB-TKN-01');
    const draft = await record(mainContract.id, 'BB-TKN-02', { status: 'NHAP', round: 0 });
    const internal = await record(mainContract.id, 'BB-TKN-03', { type: 'NOI_BO' });
    const ofSub = await record(subContract.id, 'BB-TKN-04');

    for (const user of [tvgs, owner]) {
      expect(ids((await api(t.app, user).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(200)).body)).toEqual([visible.id]);
      const detail = (await api(t.app, user).get(`/nghiem-thu/bien-ban/${visible.id}`).expect(200)).body;
      expect(detail).toMatchObject({ id: visible.id, number: 'BB-TKN-01' });
      expect(detail.lines).toHaveLength(1);
      for (const hidden of [draft, internal, ofSub]) await api(t.app, user).get(`/nghiem-thu/bien-ban/${hidden.id}`).expect(404);
      // Không ký, không trả lại được biên bản mình không thấy.
      await api(t.app, user).post(`/nghiem-thu/bien-ban/${ofSub.id}/ky`, { hinhThuc: 'KY_DIEN_TU' }).expect(404);
      await api(t.app, user).post(`/nghiem-thu/bien-ban/${internal.id}/tra-lai`, { yKien: 'Trả lại chui' }).expect(404);
    }
    // Người trong công ty vẫn thấy đủ bốn biên bản.
    expect(ids((await api(t.app, chief).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(200)).body).sort()).toEqual([visible.id, draft.id, internal.id, ofSub.id].sort());
  });

  it('hết hạn mời hoặc bị khóa thì mất quyền ngay; gia hạn thì dùng lại được; lần đăng nhập bị từ chối được ghi', async () => {
    const guest = await invite({ vaiTro: 'CHU_DAU_TU', hetHan: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) });
    expect(guest.expiresAt).not.toBeNull();
    const session = await login(guest.username, guest.id);
    await api(t.app, session).get('/du-an').expect(200);
    // Lùi hạn mời về quá khứ trực tiếp trong cơ sở dữ liệu (API không cho đặt hạn đã qua khi mời).
    await t.prisma.user.update({ where: { id: guest.id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await api(t.app, session).get('/du-an').expect(401);
    await api(t.app).post('/dang-nhap', { tenDangNhap: guest.username, matKhau: PASSWORD }).expect(401);
    expect((await api(t.app, admin).get(`/tai-khoan-ngoai?duAnId=${projectId}`).expect(200)).body.find((u: { id: string }) => u.id === guest.id).daHetHan).toBe(true);
    const failed = (await api(t.app, admin).get(`/nhat-ky-truy-cap?tenDangNhap=${guest.username}&loai=DANG_NHAP_THAT_BAI`).expect(200)).body.dong;
    expect(failed.map((r: { chiTiet: { lyDo: string } }) => r.chiTiet.lyDo)).toEqual(['HET_HAN_MOI']);

    await api(t.app, admin).put(`/tai-khoan-ngoai/${guest.id}`, { hetHan: null }).expect(200);
    await api(t.app, session).get('/du-an').expect(200);
    await api(t.app, admin).post(`/nguoi-dung/${guest.id}/khoa`, { lyDo: 'Hết nhiệm vụ ở dự án (giả lập)' }).expect(201);
    await api(t.app, session).get('/du-an').expect(401);
    // Không sửa tài khoản trong công ty bằng đường dẫn của tài khoản ngoài.
    await api(t.app, admin).put(`/tai-khoan-ngoai/${chief.id}`, { hoTen: 'Đổi tên' }).expect(400);
  });
});

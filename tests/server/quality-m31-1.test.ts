// M31-1 (docs/64 mục 3.1, 4.1, 5; kiểm thử M31 số 1; PL-77 chỉ là phép đếm, CHUA-DOI-CHIEU): kế hoạch kiểm tra – thử nghiệm —
// áp mẫu cho hai hạng mục sinh đúng mục; THEO_KHOI_LUONG làm tròn lên theo khối lượng nhật ký đã xác nhận (nhật ký chưa xác nhận không
// tính), trống thì theo nghiệm thu; đã làm đếm đúng biên bản đã ký; sửa mẫu hiệu lực tạo phiên bản mới và kế hoạch đã áp giữ phiên bản cũ.
// Phần đếm phiếu kiểm tra và thí nghiệm có kết luận thuộc M31-2. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  builtQuantity, ceilDiv, designCount, frequencyProblem, missingCount, qty, requiredCount, sameUnit,
} from '../../app/server/src/quality/quality-plan-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

const has = (role: keyof typeof ROLE_PERMISSIONS, p: string) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(p);
const q = (s: string) => qty(s)!;

describe('M31-1: hàm thuần của kế hoạch kiểm tra – thử nghiệm', () => {
  it('TC M31 số 1 — THEO_KHOI_LUONG làm tròn LÊN (đã thi công ÷ mỗi lần), số thập phân cố định không qua số thực', () => {
    expect(ceilDiv(q('100'), q('50'))).toBe(2);
    expect(ceilDiv(q('100.0001'), q('50'))).toBe(3);
    expect(ceilDiv(q('60.5'), q('50'))).toBe(2);
    expect(ceilDiv(q('0'), q('50'))).toBe(0);
    expect(ceilDiv(q('10'), q('0'))).toBeNull();
    // 0,1 + 0,2 = 0,3 đúng tuyệt đối (số thực sẽ ra 0,30000000000000004 → làm tròn lên thành 2 lần).
    expect(ceilDiv(q('0.1') + q('0.2'), q('0.3'))).toBe(1);
    expect(requiredCount({ frequency: 'THEO_KHOI_LUONG', qtyPerCheck: q('50'), fixedCount: null, builtQty: q('120'), batches: 4 })).toBe(3);
    expect(requiredCount({ frequency: 'THEO_KHOI_LUONG', qtyPerCheck: q('50'), fixedCount: null, builtQty: null, batches: 0 })).toBe(0);
  });

  it('TC M31 số 1 — MOI_LAN = số đợt (chỉ tham khảo, không báo thiếu); THEO_SO_LAN = số cố định; KHI_CAN không tính', () => {
    expect(requiredCount({ frequency: 'MOI_LAN', qtyPerCheck: null, fixedCount: null, builtQty: q('5'), batches: 4 })).toBe(4);
    expect(missingCount('MOI_LAN', 4, 1)).toBeNull();
    expect(requiredCount({ frequency: 'THEO_SO_LAN', qtyPerCheck: null, fixedCount: 3, builtQty: null, batches: 0 })).toBe(3);
    expect(missingCount('THEO_SO_LAN', 3, 1)).toBe(2);
    expect(missingCount('THEO_SO_LAN', 3, 5)).toBe(0); // làm nhiều hơn không âm
    expect(requiredCount({ frequency: 'KHI_CAN', qtyPerCheck: null, fixedCount: null, builtQty: q('5'), batches: 2 })).toBeNull();
    expect(missingCount('KHI_CAN', null, 0)).toBeNull();
  });

  it('khối lượng đã thi công: nhật ký đã xác nhận, trống thì theo nghiệm thu; số theo khối lượng thiết kế hiện riêng', () => {
    expect(builtQuantity(q('60'), q('75'))).toEqual({ qty: q('60'), nguon: 'NHAT_KY' });
    expect(builtQuantity(null, q('75'))).toEqual({ qty: q('75'), nguon: 'NGHIEM_THU' });
    expect(builtQuantity(q('0'), null)).toEqual({ qty: 0n, nguon: 'CHUA_CO' });
    expect(designCount('THEO_KHOI_LUONG', q('50'), q('120'))).toBe(3);
    expect(designCount('THEO_SO_LAN', q('50'), q('120'))).toBeNull();
    expect(sameUnit('m³', ' M³ ')).toBe(true);
    expect(sameUnit('m3', 'tấn')).toBe(false);
    expect(sameUnit(null, 'tấn')).toBe(true);
    expect(frequencyProblem({ frequency: 'THEO_KHOI_LUONG', qtyPerCheck: null, fixedCount: null })).toMatch(/khối lượng mỗi lần/);
    expect(frequencyProblem({ frequency: 'THEO_SO_LAN', qtyPerCheck: null, fixedCount: 0 })).toMatch(/số lần/);
    expect(frequencyProblem({ frequency: 'MOI_LAN', qtyPerCheck: null, fixedCount: null })).toBeNull();
  });

  it('vai trò CAN_BO_CHAT_LUONG và quyền chia đúng bảng docs/64 mục 5; tài khoản ngoài không có quyền chất lượng', () => {
    for (const p of ['CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'CHAT_LUONG_KE_HOACH', 'CHAT_LUONG_KET_LUAN', 'DU_AN_XEM', 'TON_TAI_DONG']) expect(has('CAN_BO_CHAT_LUONG', p), p).toBe(true);
    expect(has('CAN_BO_CHAT_LUONG', 'CHAT_LUONG_MAU')).toBe(false);
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      expect(has(role, 'CHAT_LUONG_LAP'), role).toBe(['QUAN_TRI', 'KY_THUAT_HIEN_TRUONG', 'CAN_BO_CHAT_LUONG', 'CHI_HUY_TRUONG'].includes(role));
      expect(has(role, 'CHAT_LUONG_KE_HOACH'), role).toBe(['QUAN_TRI', 'CAN_BO_CHAT_LUONG', 'CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'PHO_GIAM_DOC_KHU_VUC', 'PHO_GIAM_DOC_THUONG_TRUC'].includes(role)); // M32-3: PGĐ khu vực, thường trực có quyền của GĐDA
      expect(has(role, 'CHAT_LUONG_KET_LUAN'), role).toBe(['QUAN_TRI', 'CAN_BO_CHAT_LUONG', 'CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'PHO_GIAM_DOC_KHU_VUC', 'PHO_GIAM_DOC_THUONG_TRUC'].includes(role));
      expect(has(role, 'CHAT_LUONG_MAU'), role).toBe(['QUAN_TRI', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'PHO_GIAM_DOC_KHU_VUC', 'PHO_GIAM_DOC_THUONG_TRUC'].includes(role));
    }
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP'] as const) expect(ROLE_PERMISSIONS[role].filter((p) => p.startsWith('CHAT_LUONG'))).toEqual([]);
    for (const role of ['KE_TOAN', 'THU_KHO', 'DOI_TRUONG', 'CAN_BO_AN_TOAN']) expect(has(role as keyof typeof ROLE_PERMISSIONS, 'CHAT_LUONG_XEM'), role).toBe(true);
  });
});

type Item = {
  id: string; noiDung: string; loai: string; hangMucId: string | null; dongBoqKey: string | null; tanSuat: string; khoiLuongMoiLan: string | null;
  mau: { ma: string; phienBan: number } | null; khoiLuongThietKe: string | null; nguonKhoiLuongThietKe: string | null; soLanTheoThietKe: number | null;
  khoiLuongDaThiCong: string; nguonKhoiLuong: string; soLanYeuCau: number | null; daLam: number; conThieu: number | null; trangThaiDoiChieu: string;
};
type Plan = { id: string; ten: string; cacMuc: Item[]; tongConThieu: number };

describe.skipIf(!hasDatabase)('M31-1: kế hoạch kiểm tra – thử nghiệm qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let director: TestUser; // giám đốc dự án: CHAT_LUONG_MAU, CHAT_LUONG_KE_HOACH
  let officer: TestUser; // cán bộ chất lượng của dự án
  let chief: TestUser;
  let accountant: TestUser; // chỉ xem
  let outsider: TestUser;
  let engineer: TestUser;
  let pierId: string;
  let roadId: string;
  let contractId: string;
  let boqKey: string;
  let tplId: string;
  let testTypeId: string;
  let planId: string;
  let code: string;

  const call = async (method: 'get' | 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' || method === 'delete' ? await api(t.app, user)[method](url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const find = (p: Plan, nodeId: string, loai: string, version = 1) => p.cacMuc.find((i) => i.hangMucId === nodeId && i.loai === loai && i.mau?.phienBan === version)!;
  const diary = (status: 'DA_XAC_NHAN' | 'CHO_XAC_NHAN', wbsNodeId: string, quantity: string, unit = 'm3', extra: object = {}) =>
    t.prisma.siteDiary.create({
      data: {
        projectId, date: day('2026-11-20'), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('nk-cl'), ...extra,
        workLines: { create: [{ projectId, wbsNodeId, description: 'Đổ bê tông (giả lập)', quantity, unit }] },
      },
    });
  const lineBody = (over: object = {}) => ({ noiDung: 'Kiểm tra cốt thép trước khi đổ bê tông', loai: 'KIEM_TRA_HIEN_TRUONG', tanSuat: 'THEO_KHOI_LUONG', khoiLuongMoiLan: '50', donVi: 'm3', loaiDiem: 'DIEM_DUNG', benThucHien: 'NHA_THAU', thamChieuTieuChuan: 'Chỉ dẫn kỹ thuật dự án (giả lập)', ...over });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (chất lượng M31-1)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M31-1)');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId: otherProjectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'TRU' } })).id;
    roadId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'ND', name: 'Nền đường đắp (giả lập)', kind: 'HANG_MUC', sortOrder: 2 } })).id;
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M31-1)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Công ty giả lập (M31-1)', ['THANH_VIEN_LIEN_DANH'], true);
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-CL'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', phan: [{ ma: 'P1', ten: 'Phần giả lập', loaiGia: 'DON_GIA_CO_DINH' }] });
    contractId = c.id;
    boqKey = randomUUID();
    await t.prisma.boqLine.create({
      data: { projectId, contractId, versionId: c.versions[0]!.id, partId: c.parts[0]!.id, lineKey: boqKey, description: 'Đắp nền K95 (giả lập)', unit: 'm3', quantity: '120', unitPrice: 0n, amount: 0n, wbsNodeId: roadId, isSubcontract: false },
    });
    code = uniq('BTBT');
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('cấu hình: chỉ CHAT_LUONG_MAU lập loại thí nghiệm, mẫu; báo lỗi theo dòng; tham chiếu tiêu chuẩn luôn CHUA-DOI-CHIEU', async () => {
    const tt = { ma: uniq('NEN-BT'), ten: 'Nén mẫu bê tông (giả lập)', donViKetQua: 'MPa', cacTuoi: [28, 7, 7] };
    await call('post', chief, '/chat-luong/loai-thi-nghiem', tt, 403);
    const created = await call('post', director, '/chat-luong/loai-thi-nghiem', tt, 201);
    expect(created).toMatchObject({ cacTuoi: [7, 28], dangDung: true });
    await call('post', director, '/chat-luong/loai-thi-nghiem', tt, 409);
    testTypeId = created.id;

    const body = {
      ma: code, ten: 'Bê tông bệ trụ (mẫu ví dụ giả lập)', loaiCongViec: 'bê tông bệ trụ',
      cacDong: [
        lineBody(),
        lineBody({ noiDung: 'Nghiệm thu công việc bê tông', loai: 'NGHIEM_THU_CONG_VIEC', tanSuat: 'THEO_SO_LAN', soLanCoDinh: 1, khoiLuongMoiLan: null, loaiDiem: 'NOI_BO', canNghiemThu: true }),
        lineBody({ noiDung: 'Lấy mẫu nén bê tông', loai: 'THI_NGHIEM_VAT_LIEU', tanSuat: 'KHI_CAN', khoiLuongMoiLan: null, loaiDiem: 'CHUNG_KIEN', benThucHien: 'PHONG_THI_NGHIEM' }),
      ],
    };
    await call('post', officer, '/chat-luong/mau-ke-hoach', body, 403);
    const bad = await call('post', director, '/chat-luong/mau-ke-hoach', { ...body, cacDong: [lineBody({ khoiLuongMoiLan: null }), body.cacDong[2]] }, 400);
    expect(bad.message).toMatch(/Dòng 1: .*khối lượng mỗi lần.*Dòng 2: mục thí nghiệm phải chọn loại thí nghiệm/);
    body.cacDong[2] = { ...body.cacDong[2], loaiThiNghiemId: testTypeId } as typeof body.cacDong[2];
    const tpl = await call('post', director, '/chat-luong/mau-ke-hoach', body, 201);
    expect(tpl).toMatchObject({ phienBan: 1, trangThai: 'NHAP' });
    expect(tpl.cacDong.map((l: { trangThaiDoiChieu: string }) => l.trangThaiDoiChieu)).toEqual(['CHUA-DOI-CHIEU', 'CHUA-DOI-CHIEU', 'CHUA-DOI-CHIEU']);
    expect(tpl.cacDong[0].khoiLuongMoiLan).toBe('50.0000');
    expect((await call('post', director, `/chat-luong/mau-ke-hoach/${tpl.id}/hieu-luc`, {}, 201)).trangThai).toBe('HIEU_LUC');
    await call('put', director, `/chat-luong/mau-ke-hoach/${tpl.id}`, { ten: 'x', cacDong: [] }, 409); // đang hiệu lực không sửa đè
    tplId = tpl.id;
    // Người có quyền xem chất lượng xem được danh sách mẫu đang hiệu lực.
    const list = await call('get', accountant, '/chat-luong/mau-ke-hoach', undefined, 200);
    expect(list.some((x: { id: string }) => x.id === tplId)).toBe(true);
  });

  it('TC M31 số 1 — áp mẫu cho hai hạng mục sinh đúng mục (dòng mẫu × hạng mục), giữ mã và phiên bản mẫu; đúng quyền và phạm vi', async () => {
    await call('post', accountant, `/du-an/${projectId}/chat-luong/ke-hoach`, { ten: 'Kế hoạch giả lập' }, 403);
    await call('post', outsider, `/du-an/${projectId}/chat-luong/ke-hoach`, { ten: 'Kế hoạch giả lập' }, 404);
    const plan = (await call('post', officer, `/du-an/${projectId}/chat-luong/ke-hoach`, { ten: 'Kế hoạch kiểm tra – thử nghiệm (giả lập)' }, 201)) as Plan;
    planId = plan.id;
    const foreignNode = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'X', name: 'Hạng mục dự án khác', kind: 'HANG_MUC' } })).id;
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: tplId, hangMucIds: [pierId, foreignNode] }, 400);
    const applied = (await call('post', officer, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: tplId, hangMucIds: [pierId, roadId] }, 201)) as Plan;
    expect(applied.cacMuc).toHaveLength(6);
    expect(applied.cacMuc.filter((i) => i.hangMucId === pierId)).toHaveLength(3);
    expect(applied.cacMuc.filter((i) => i.hangMucId === roadId)).toHaveLength(3);
    expect(new Set(applied.cacMuc.map((i) => `${i.mau?.ma}@${i.mau?.phienBan}`))).toEqual(new Set([`${code}@1`]));
    expect(applied.cacMuc.every((i) => i.trangThaiDoiChieu === 'CHUA-DOI-CHIEU')).toBe(true);
    // Chưa có số liệu: theo khối lượng = 0 lần, nghiệm thu thiếu 1 ở mỗi hạng mục, khi cần không tính.
    expect(find(applied, pierId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ soLanYeuCau: 0, daLam: 0, conThieu: 0, nguonKhoiLuong: 'CHUA_CO' });
    expect(find(applied, pierId, 'THI_NGHIEM_VAT_LIEU')).toMatchObject({ soLanYeuCau: null, conThieu: null });
    expect(applied.tongConThieu).toBe(2);
    // Người chỉ xem: đọc được, không sửa được; người ngoài phạm vi không thấy.
    await call('get', accountant, `/chat-luong/ke-hoach/${planId}`, undefined, 200);
    await call('get', outsider, `/chat-luong/ke-hoach/${planId}`, undefined, 404);
    await call('post', accountant, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: tplId, hangMucIds: [pierId] }, 403);
    expect((await call('get', chief, `/du-an/${projectId}/chat-luong/ke-hoach`, undefined, 200))[0]).toMatchObject({ id: planId, soMuc: 6 });
  });

  it('TC M31 số 1 — THEO_KHOI_LUONG làm tròn lên theo nhật ký ĐÃ XÁC NHẬN (chưa xác nhận, bản bị đính chính, khác đơn vị không tính)', async () => {
    const first = await diary('DA_XAC_NHAN', pierId, '40');
    await diary('DA_XAC_NHAN', pierId, '20.5');
    await diary('CHO_XAC_NHAN', pierId, '500'); // chưa xác nhận: không tính
    await diary('DA_XAC_NHAN', pierId, '9', 'tấn'); // khác đơn vị của mục (m3): không cộng lẫn
    let plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, pierId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongDaThiCong: '60.5000', nguonKhoiLuong: 'NHAT_KY', soLanYeuCau: 2, daLam: 0, conThieu: 2 });
    // Đính chính: bản mới đã xác nhận thay bản 40 → 45; bản cũ không còn tính.
    await diary('DA_XAC_NHAN', pierId, '45', 'm3', { correctsDiaryId: first.id, correctionReason: 'Đo lại (giả lập)' });
    plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, pierId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongDaThiCong: '65.5000', soLanYeuCau: 2 });
    await diary('DA_XAC_NHAN', pierId, '34.5'); // 100,0 → đúng 2 lần, chưa sang lần 3
    plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, pierId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongDaThiCong: '100.0000', soLanYeuCau: 2 });
    await diary('DA_XAC_NHAN', pierId, '0.0001');
    plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, pierId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongDaThiCong: '100.0001', soLanYeuCau: 3, conThieu: 3 });
  });

  it('TC M31 số 1 — gắn dòng BOQ: khối lượng thiết kế lấy từ BOQ, số theo thiết kế hiện riêng; không có nhật ký thì theo nghiệm thu đã ký; đã làm đếm biên bản đã ký', async () => {
    let plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    const roadCheck = find(plan, roadId, 'KIEM_TRA_HIEN_TRUONG');
    await call('put', officer, `/chat-luong/ke-hoach-muc/${roadCheck.id}`, { dongBoqKey: randomUUID() }, 400); // dòng BOQ không thuộc dự án
    plan = (await call('put', officer, `/chat-luong/ke-hoach-muc/${roadCheck.id}`, { dongBoqKey: boqKey }, 200)) as Plan;
    expect(find(plan, roadId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongThietKe: '120.0000', nguonKhoiLuongThietKe: 'BOQ', soLanTheoThietKe: 3, soLanYeuCau: 0 });
    // Biên bản nghiệm thu đã ký có dòng khối lượng 75 của dòng BOQ; bản nháp không tính; bản cũ đã có phiên bản mới đã ký không tính.
    const record = (number: string, status: 'DA_KY' | 'NHAP', quantity: string, extra: object = {}) =>
      t.prisma.acceptanceRecord.create({
        data: {
          projectId, contractId, type: 'CONG_VIEC', number, date: day('2026-11-25'), wbsNodeId: roadId, status, conclusion: 'DAT', authorId: engineer.id, signedAt: status === 'DA_KY' ? new Date() : null, ...extra,
          lines: { create: [{ projectId, boqLineKey: boqKey, quantity }] },
        },
      });
    const old = await record(uniq('NT'), 'DA_KY', '30');
    await record(old.number, 'DA_KY', '75', { version: 2, previousVersionId: old.id, revisionReason: 'Sửa khối lượng (giả lập)' });
    await record(uniq('NT'), 'NHAP', '999');
    plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, roadId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongDaThiCong: '75.0000', nguonKhoiLuong: 'NGHIEM_THU', soLanYeuCau: 2 });
    // Mục nghiệm thu: hạng mục nền đường có 1 biên bản đã ký (phiên bản hiện hành) → đủ; trụ T3 chưa có → thiếu 1.
    expect(find(plan, roadId, 'NGHIEM_THU_CONG_VIEC')).toMatchObject({ soLanYeuCau: 1, daLam: 1, conThieu: 0 });
    expect(find(plan, pierId, 'NGHIEM_THU_CONG_VIEC')).toMatchObject({ soLanYeuCau: 1, daLam: 0, conThieu: 1 });
    // Có nhật ký đã xác nhận của dòng BOQ thì lấy nhật ký, không lấy nghiệm thu.
    await t.prisma.siteDiary.create({
      data: { projectId, date: day('2026-11-26'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk-cl'), workLines: { create: [{ projectId, boqLineKey: boqKey, description: 'Đắp nền (giả lập)', quantity: '101', unit: 'm3' }] } },
    });
    plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, roadId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongDaThiCong: '101.0000', nguonKhoiLuong: 'NHAT_KY', soLanYeuCau: 3 });
    // Nhập tay khối lượng thiết kế: nguồn NHAP_TAY; sửa nội dung khác giữ nguyên khối lượng đã nhập.
    plan = (await call('put', officer, `/chat-luong/ke-hoach-muc/${roadCheck.id}`, { khoiLuongThietKe: '200' }, 200)) as Plan;
    plan = (await call('put', officer, `/chat-luong/ke-hoach-muc/${roadCheck.id}`, { ghiChu: 'Ghi chú giả lập' }, 200)) as Plan;
    expect(find(plan, roadId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongThietKe: '200.0000', nguonKhoiLuongThietKe: 'NHAP_TAY', soLanTheoThietKe: 4 });
    await call('put', officer, `/chat-luong/ke-hoach-muc/${roadCheck.id}`, { tanSuat: 'THEO_SO_LAN' }, 400); // đổi sang số lần mà không ghi số lần
  });

  it('TC M31 số 1 — sửa mẫu đang hiệu lực tạo phiên bản mới; kế hoạch đã áp giữ phiên bản cũ; áp lại sinh mục theo phiên bản mới', async () => {
    const v2 = await call('post', director, `/chat-luong/mau-ke-hoach/${tplId}/phien-ban-moi`, {}, 201);
    expect(v2).toMatchObject({ phienBan: 2, trangThai: 'NHAP', phienBanTruocId: tplId });
    await call('post', director, `/chat-luong/mau-ke-hoach/${tplId}/phien-ban-moi`, {}, 409); // mỗi mã một bản nháp
    const lines = v2.cacDong.map((l: Record<string, unknown>) => {
      const { id: _id, thuTu: _t, trangThaiDoiChieu: _s, ...rest } = l;
      return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null));
    });
    lines[0].khoiLuongMoiLan = '100';
    await call('put', director, `/chat-luong/mau-ke-hoach/${v2.id}`, { ten: v2.ten, loaiCongViec: v2.loaiCongViec, cacDong: lines }, 200);
    await call('post', director, `/chat-luong/mau-ke-hoach/${v2.id}/hieu-luc`, {}, 201);
    const detail = await call('get', director, `/chat-luong/mau-ke-hoach/${v2.id}`, undefined, 200);
    expect(detail.cacPhienBan.map((v: { phienBan: number; trangThai: string }) => `${v.phienBan}:${v.trangThai}`)).toEqual(['2:HIEU_LUC', '1:NGUNG']);
    // Kế hoạch đã áp vẫn giữ phiên bản 1 (50 m3 mỗi lần) → trụ T3 vẫn 3 lần.
    let plan = (await call('get', officer, `/chat-luong/ke-hoach/${planId}`, undefined, 200)) as Plan;
    expect(find(plan, pierId, 'KIEM_TRA_HIEN_TRUONG')).toMatchObject({ khoiLuongMoiLan: '50.0000', soLanYeuCau: 3, mau: { ma: code, phienBan: 1 } });
    await call('post', officer, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: tplId, hangMucIds: [pierId] }, 409); // phiên bản đã ngừng
    plan = (await call('post', officer, `/chat-luong/ke-hoach/${planId}/ap-mau`, { mauId: v2.id, hangMucIds: [pierId] }, 201)) as Plan;
    expect(plan.cacMuc).toHaveLength(9);
    expect(find(plan, pierId, 'KIEM_TRA_HIEN_TRUONG', 2)).toMatchObject({ khoiLuongMoiLan: '100.0000', soLanYeuCau: 2 }); // 100,0001 ÷ 100 → 2
  });

  it('mục tự thêm, sửa, xóa: ghi AuditLog; mục tự thêm không có mẫu', async () => {
    const plan = (await call('post', officer, `/chat-luong/ke-hoach/${planId}/muc`, {
      noiDung: 'Kiểm tra hồ sơ vật liệu đầu vào (giả lập)', loai: 'XEM_HO_SO', tanSuat: 'THEO_SO_LAN', soLanCoDinh: 2, loaiDiem: 'XEM_HO_SO', benThucHien: 'NHA_THAU', hangMucId: pierId,
    }, 201)) as Plan;
    const own = plan.cacMuc.find((i) => i.loai === 'XEM_HO_SO')!;
    expect(own).toMatchObject({ mau: null, soLanYeuCau: 2, daLam: 0, conThieu: 2 });
    const after = (await call('delete', officer, `/chat-luong/ke-hoach-muc/${own.id}`, undefined, 200)) as Plan;
    expect(after.cacMuc.some((i) => i.id === own.id)).toBe(false);
    const logs = await t.prisma.auditLog.findMany({ where: { projectId, entityType: { in: ['QualityPlan', 'QualityPlanItem'] } }, select: { action: true } });
    expect(new Set(logs.map((l) => l.action))).toEqual(new Set(['TAO', 'AP_MAU', 'SUA', 'XOA']));
  });
});

// VC-1d (docs/74; PL-85 CHUA-DOI-CHIEU): vòng đời thông tin bốn trạng thái cho hồ sơ thiết kế trong kho hồ sơ M28 — nối trạng thái sẵn có
// (chưa ban hành = Đang soạn / Chia sẻ, ban hành = Phát hành, thay thế, hủy = Lưu trữ) bằng cdeState và cấu hình vongDoiThongTin của VC-1.
// Chỉ áp cho loại hồ sơ trong vongDoiThongTin.loaiHoSoThietKe (mặc định BAN_VE). Dữ liệu đều giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cdeConfigFrom, DEFAULT_CDE_CONFIG, documentUseStatus } from '../../app/server/src/completion/records-calc.js';
import { documentLifecycle, isDesignDocument } from '../../app/server/src/doc-store/doc-store.controller.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);

describe('VC-1d: hàm thuần', () => {
  const doc = (over: Partial<Parameters<typeof documentLifecycle>[0]> = {}) => ({ docTypeCode: 'BAN_VE', status: 'HIEN_HANH' as const, issuedAt: null, sharedAt: null, shareNote: null, ...over });

  it('cấu hình: mặc định loại BAN_VE; chỉ nhận mã hợp lệ; tài liệu loại khác không áp vòng đời', () => {
    expect(DEFAULT_CDE_CONFIG.loaiHoSoThietKe).toEqual(['BAN_VE']);
    expect(cdeConfigFrom({ loaiHoSoThietKe: ['BAN_VE', 'THUYET_MINH_TK', 'sai ma', 3, 'BAN_VE'] }).loaiHoSoThietKe).toEqual(['BAN_VE', 'THUYET_MINH_TK']);
    expect(cdeConfigFrom({ loaiHoSoThietKe: [] }).loaiHoSoThietKe).toEqual([]);
    expect(isDesignDocument({ docTypeCode: 'QUYET_DINH' }, DEFAULT_CDE_CONFIG)).toBe(false);
    expect(isDesignDocument({ docTypeCode: null }, DEFAULT_CDE_CONFIG)).toBe(false);
    expect(documentLifecycle(doc({ docTypeCode: 'HOP_DONG' }), DEFAULT_CDE_CONFIG)).toBeNull();
  });

  it('bốn trạng thái suy ra từ trạng thái kho; chỉ bản ban hành còn hiện hành được dùng thi công', () => {
    const at = new Date('2026-12-01T00:00:00.000Z');
    expect(documentUseStatus({ status: 'HIEN_HANH', issuedAt: null })).toBe('NHAP');
    const state = (over: Partial<Parameters<typeof documentLifecycle>[0]>) => documentLifecycle(doc(over), DEFAULT_CDE_CONFIG)!;
    expect(state({})).toMatchObject({ trangThai: 'DANG_SOAN', nhan: 'Đang soạn', duocDungThiCong: false });
    expect(state({ sharedAt: at })).toMatchObject({ trangThai: 'CHIA_SE', duocDungThiCong: false });
    // VC-1f: trả mã người chia sẻ để màn hình biết ai được tự rút về.
    expect(state({ sharedAt: at, sharedById: 'u-gia-lap' })).toMatchObject({ trangThai: 'CHIA_SE', nguoiChiaSeId: 'u-gia-lap' });
    expect(state({}).nguoiChiaSeId).toBeNull();
    expect(state({ issuedAt: at, sharedAt: at })).toMatchObject({ trangThai: 'PHAT_HANH', nhan: 'Phát hành', duocDungThiCong: true });
    expect(state({ status: 'THAY_THE', issuedAt: at })).toMatchObject({ trangThai: 'LUU_TRU', duocDungThiCong: false });
    expect(state({ status: 'HUY' })).toMatchObject({ trangThai: 'LUU_TRU', nhan: 'Lưu trữ' });
  });
});

describe.skipIf(!hasDatabase)('VC-1d: vòng đời hồ sơ thiết kế trong kho hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser; // ban giám đốc: ban hành (Phát hành), trả lại
  let clerk: TestUser; // văn thư: tải lên, chia sẻ
  let folder: string;

  const call = async (user: TestUser, method: 'get' | 'post' | 'put' | 'patch', url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const created = async (loai: string) => {
    const res = await api(t.app, clerk).upload('/kho-ho-so/tai-lieu', pdf(`ban-ve-${loai}`), `${loai}.pdf`, { thuMucId: folder, ten: `Hồ sơ ${loai} giả lập`, loai });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; vongDoi: { trangThai: string; duocDungThiCong: boolean } | null };
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    folder = (await call(clerk, 'post', '/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Hồ sơ thiết kế giả lập ${uniq('vc1d')}` }, 201)).id;
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'vongDoiThongTin' } });
    await t?.close();
  });

  it('bản vẽ trong kho: Đang soạn → Chia sẻ (khóa sửa, khóa thêm phiên bản) → trả lại có lý do → Chia sẻ → ban hành = Phát hành; thay thế = Lưu trữ', async () => {
    const doc = await created('BAN_VE');
    expect(doc.vongDoi).toMatchObject({ trangThai: 'DANG_SOAN', duocDungThiCong: false });
    const shared = await call(clerk, 'post', `/kho-ho-so/tai-lieu/${doc.id}/chia-se`, { ghiChu: 'Gửi tư vấn xem' }, 201);
    expect(shared.vongDoi).toMatchObject({ trangThai: 'CHIA_SE', ghiChuChiaSe: 'Gửi tư vấn xem' });
    await call(clerk, 'post', `/kho-ho-so/tai-lieu/${doc.id}/chia-se`, {}, 409);
    await call(clerk, 'patch', `/kho-ho-so/tai-lieu/${doc.id}`, { moTa: 'Sửa khi đang chia sẻ' }, 409);
    const more = await api(t.app, clerk).upload(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban`, pdf('ban-ve-v2'), 'ban-ve-v2.pdf', {});
    expect(more.status, JSON.stringify(more.body)).toBe(409);

    await call(director, 'post', `/kho-ho-so/tai-lieu/${doc.id}/tra-ve-dang-soan`, {}, 400); // thiếu lý do
    const back = await call(director, 'post', `/kho-ho-so/tai-lieu/${doc.id}/tra-ve-dang-soan`, { lyDo: 'Thiếu khung tên' }, 201);
    expect(back.vongDoi.trangThai).toBe('DANG_SOAN');
    expect(await t.prisma.auditLog.count({ where: { entityType: 'ProjectDocument', entityId: doc.id, action: 'TRA_LAI_DANG_SOAN' } })).toBe(1);
    await call(clerk, 'patch', `/kho-ho-so/tai-lieu/${doc.id}`, { moTa: 'Đã bổ sung khung tên' }, 200);

    await call(clerk, 'post', `/kho-ho-so/tai-lieu/${doc.id}/chia-se`, {}, 201);
    const issued = await call(director, 'post', `/kho-ho-so/tai-lieu/${doc.id}/ban-hanh`, {}, 201);
    expect(issued.vongDoi).toMatchObject({ trangThai: 'PHAT_HANH', duocDungThiCong: true });
    await call(clerk, 'post', `/kho-ho-so/tai-lieu/${doc.id}/tra-ve-dang-soan`, { lyDo: 'Muộn rồi' }, 409);

    const newer = await created('BAN_VE');
    const replaced = await call(director, 'post', `/kho-ho-so/tai-lieu/${doc.id}/thay-the`, { taiLieuMoiId: newer.id }, 201);
    expect(replaced.vongDoi).toMatchObject({ trangThai: 'LUU_TRU', duocDungThiCong: false });
  });

  it('loại hồ sơ khác không có vòng đời, không chia sẻ được; cấu hình bắt buộc chia sẻ trước ban hành; quản trị thêm loại mà không mất công tắc cũ', async () => {
    const other = await created('BAO_CAO');
    expect(other.vongDoi).toBeNull();
    await call(clerk, 'post', `/kho-ho-so/tai-lieu/${other.id}/chia-se`, {}, 400);

    await call(admin, 'put', '/cau-hinh/vong-doi-thong-tin', { batBuocChiaSeTruocPhatHanh: true }, 200);
    const draft = await created('BAN_VE');
    await call(director, 'post', `/kho-ho-so/tai-lieu/${draft.id}/ban-hanh`, {}, 409);
    // Loại khác không bị cấu hình này chặn.
    await call(clerk, 'patch', `/kho-ho-so/tai-lieu/${other.id}`, { trichYeu: 'Báo cáo giả lập', ngayVanBan: '2026-12-01' }, 200);
    await call(director, 'post', `/kho-ho-so/tai-lieu/${other.id}/ban-hanh`, {}, 201);

    await call(admin, 'put', '/cau-hinh/vong-doi-thong-tin', { loaiHoSoThietKe: ['sai ma'] }, 400);
    const saved = await call(admin, 'put', '/cau-hinh/vong-doi-thong-tin', { loaiHoSoThietKe: ['BAN_VE', 'BAO_CAO'] }, 200);
    expect(saved).toEqual({ batBuocChiaSeTruocPhatHanh: true, loaiHoSoThietKe: ['BAN_VE', 'BAO_CAO'] });
    expect((await call(clerk, 'get', `/kho-ho-so/tai-lieu/${other.id}`, undefined, 200)).vongDoi).toMatchObject({ trangThai: 'PHAT_HANH' });
  });
});

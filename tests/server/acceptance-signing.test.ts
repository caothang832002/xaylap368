// M3-2 (docs/42): nghiệm thu — luồng ký, vai trò ký bắt buộc, nghiệm thu lại, phiên bản, sự kiện cho M5.
// Mục 6: bài 1 (PL-15, TC-PL-012), bài 2 (nghiệm thu lại), bài 4 (PL-16, TC-PL-014), bài 5 (nội bộ đạt trước), bài 6 (sự kiện
// cho M5 đúng giá trị), phần luồng ký của bài 7 (người ngoài dự án). Tài khoản ngoài của tư vấn, chủ đầu tư: việc M8-2.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptanceEventValue,
  DEFAULT_REQUIRED_SIGN_ROLES,
  missingRoles,
  requiredRolesFrom,
  signedSnapshotOf,
  snapshotHash,
  statusAfterSignatures,
  submitProblems,
  type SnapshotSource,
} from '../../app/server/src/acceptance/acceptance-signing.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const Q = 10_000n; // 1 đơn vị khối lượng

describe('M3-2: hàm thuần', () => {
  it('PL-15 (TC-PL-012): thiếu vai trò ký bắt buộc thì không sang đã ký; đủ mới sang; trả lại thì về nháp', () => {
    const required = DEFAULT_REQUIRED_SIGN_ROLES.GIAI_DOAN;
    expect(required).toEqual(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU']);
    expect(statusAfterSignatures(required, [])).toBe('CHO_KY');
    expect(statusAfterSignatures(required, [{ role: 'CHI_HUY_TRUONG', decision: 'KY' }, { role: 'CHU_DAU_TU', decision: 'KY' }])).toBe('CHO_KY');
    expect(missingRoles(required, [{ role: 'CHI_HUY_TRUONG', decision: 'KY' }, { role: 'CHU_DAU_TU', decision: 'KY' }])).toEqual(['TU_VAN_GIAM_SAT']);
    expect(statusAfterSignatures(required, [{ role: 'CHI_HUY_TRUONG', decision: 'KY' }, { role: 'CHU_DAU_TU', decision: 'KY' }, { role: 'TU_VAN_GIAM_SAT', decision: 'KY' }])).toBe('DA_KY');
    expect(statusAfterSignatures(required, [{ role: 'CHI_HUY_TRUONG', decision: 'KY' }, { role: 'TU_VAN_GIAM_SAT', decision: 'TRA_LAI' }])).toBe('NHAP');
    // Chữ ký ngoài danh sách bắt buộc không thay cho vai trò còn thiếu; danh sách rỗng không bao giờ coi là đủ.
    expect(statusAfterSignatures(['CHI_HUY_TRUONG'], [{ role: 'CHU_DAU_TU', decision: 'KY' }])).toBe('CHO_KY');
    expect(statusAfterSignatures([], [{ role: 'CHI_HUY_TRUONG', decision: 'KY' }])).toBe('CHO_KY');
  });

  it('PL-15: vai trò ký theo loại nghiệm thu là cấu hình; loại thiếu hoặc sai thì dùng mặc định của loại đó', () => {
    expect(requiredRolesFrom(null)).toEqual(DEFAULT_REQUIRED_SIGN_ROLES);
    const custom = requiredRolesFrom({ CONG_VIEC: ['CHI_HUY_TRUONG'], GIAI_DOAN: ['KHONG_CO', 'CHU_DAU_TU'], HOAN_THANH: [], NOI_BO: 'sai' });
    expect(custom).toEqual({ CONG_VIEC: ['CHI_HUY_TRUONG'], GIAI_DOAN: ['CHU_DAU_TU'], HOAN_THANH: DEFAULT_REQUIRED_SIGN_ROLES.HOAN_THANH, NOI_BO: ['CHI_HUY_TRUONG'] });
  });

  it('điều kiện trình ký: phải có kết luận; không đạt, đạt có điều kiện phải ghi tồn tại; phải có dòng khối lượng (trừ hoàn thành)', () => {
    expect(submitProblems({ conclusion: 'DAT', defects: null, type: 'CONG_VIEC', lineCount: 1 })).toEqual([]);
    expect(submitProblems({ conclusion: null, defects: null, type: 'CONG_VIEC', lineCount: 0 })).toHaveLength(2);
    expect(submitProblems({ conclusion: 'KHONG_DAT', defects: null, type: 'CONG_VIEC', lineCount: 1 })).toHaveLength(1);
    expect(submitProblems({ conclusion: 'DAT', defects: null, type: 'HOAN_THANH', lineCount: 0 })).toEqual([]);
  });

  it('M3 bài 6 (phần tính): giá trị = khối lượng × đơn giá, làm tròn theo từng dòng bằng quy tắc của hợp đồng, bằng số nguyên đồng', () => {
    const boq = [{ lineKey: 'a', quantity: 800n * Q, unitPrice: 1_234_567n }, { lineKey: 'b', quantity: 300n * Q, unitPrice: 999n }];
    const accepted = [{ lineKey: 'a', quantity: 123_456n }, { lineKey: 'b', quantity: 5_005n }, { lineKey: 'x', quantity: Q }];
    // a: 12,3456 × 1.234.567 = 15.241.470,3552 ; b: 0,5005 × 999 = 499,9995
    const halfUp = acceptanceEventValue(accepted, boq, { mode: 'HALF_UP', unit: 1n });
    expect(halfUp.lines.map((l) => l.amount)).toEqual([15_241_470n, 500n, 0n]);
    expect(halfUp.amount).toBe(15_241_970n);
    expect(halfUp.hasMissingLine).toBe(true);
    expect(halfUp.lines[2]).toMatchObject({ unitPrice: null, missingFromVersion: true });
    const down = acceptanceEventValue(accepted.slice(0, 2), boq, { mode: 'DOWN', unit: 1000n });
    expect(down.lines.map((l) => l.amount)).toEqual([15_241_000n, 0n]);
    expect(down).toMatchObject({ amount: 15_241_000n, hasMissingLine: false });
  });

  it('PL-16 (TC-PL-014, phần tính): mã băm bản đã ký ổn định, đổi khi nội dung hoặc chữ ký đổi; chỉ lấy chữ ký của lần trình ký hiện tại', () => {
    const at = new Date('2026-10-10T03:00:00.000Z');
    const base: SnapshotSource = {
      id: 'r1', contractId: 'c1', type: 'CONG_VIEC', number: 'BB-01', version: 1, date: new Date('2026-10-10T00:00:00.000Z'), wbsNodeId: null, location: 'Trụ T2',
      basisDrawings: null, basisStandards: null, basisTests: null, basisMaterialCerts: null, diaryIds: [], internalRecordId: null, reacceptsId: null, previousVersionId: null,
      conclusion: 'DAT', defects: null, defectsDueDate: null, authorId: 'u1', round: 2,
      lines: [{ boqLineKey: 'b', quantity: { toFixed: () => '5.0000' }, note: null, sortOrder: 1 }, { boqLineKey: 'a', quantity: { toFixed: () => '120.0000' }, note: null, sortOrder: 0 }],
      signatures: [
        { round: 1, role: 'CHI_HUY_TRUONG', decision: 'TRA_LAI', form: null, signerName: 'A', userId: 'u2', onBehalf: false, attachmentId: null, comment: 'Sửa lại', at },
        { round: 2, role: 'CHI_HUY_TRUONG', decision: 'KY', form: 'DUYET_NOI_BO', signerName: 'A', userId: 'u2', onBehalf: false, attachmentId: null, comment: null, at },
      ],
    };
    const snapshot = signedSnapshotOf(base);
    expect(snapshot.dong.map((d) => d.dongBoqKey)).toEqual(['a', 'b']);
    expect(snapshot.chuKy).toEqual([expect.objectContaining({ vaiTro: 'CHI_HUY_TRUONG', hinhThuc: 'DUYET_NOI_BO' })]);
    expect(JSON.stringify(snapshot)).not.toMatch(/unitPrice|donGia|amount/);
    const hash = snapshotHash(snapshot);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(snapshotHash(signedSnapshotOf({ ...base, lines: [...base.lines].reverse() }))).toBe(hash);
    expect(snapshotHash(signedSnapshotOf({ ...base, conclusion: 'KHONG_DAT' }))).not.toBe(hash);
    expect(snapshotHash(signedSnapshotOf({ ...base, lines: [base.lines[0], { ...base.lines[1], quantity: { toFixed: () => '121.0000' } }] }))).not.toBe(hash);
    expect(snapshotHash(signedSnapshotOf({ ...base, signatures: [{ ...base.signatures[1], signerName: 'B' }] }))).not.toBe(hash);
  });
});

describe.skipIf(!hasDatabase)('M3-2: luồng ký nghiệm thu (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let engineer2: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let editor: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let lineA: string;
  let lineB: string;
  let counter = 0;

  const path = (id: string, action = '') => `/nghiem-thu/bien-ban/${id}${action ? `/${action}` : ''}`;
  const body = (so: string, dong: { dongBoqKey: string; khoiLuong: string }[], extra: Record<string, unknown> = {}) => ({ hopDongId: contractId, loai: 'CONG_VIEC', so, ngay: '2026-10-10', viTri: 'Trụ T2', ketLuan: 'DAT', dong, ...extra });
  const draft = async (dong: { dongBoqKey: string; khoiLuong: string }[], extra: Record<string, unknown> = {}, user = engineer) => {
    const so = (extra.so as string | undefined) ?? `BB-KY-${++counter}`;
    return (await api(t.app, user).post(`/du-an/${projectId}/nghiem-thu/bien-ban`, body(so, dong, extra)).expect(201)).body as { id: string; number: string };
  };
  const submit = (id: string, user = engineer) => api(t.app, user).post(path(id, 'trinh-ky'));
  const sign = (id: string, user: TestUser, input: Record<string, unknown> = { hinhThuc: 'DUYET_NOI_BO' }) => api(t.app, user).post(path(id, 'ky'), input);
  const view = async (id: string, user = engineer) => (await api(t.app, user).get(path(id)).expect(200)).body;
  const scan = async (id: string, user = engineer) =>
    (await api(t.app, user).upload('/tep', Buffer.from(`ban-quet-gia-lap-${id}`), 'bien-ban-da-ky.pdf', { doiTuong: 'AcceptanceRecord', doiTuongId: id }).expect(201)).body.id as string;
  /** Ghi nhận chữ ký của một vai trò bên ngoài theo bản giấy quét (tài khoản ngoài: việc M8-2). */
  const signOutside = async (id: string, vaiTro: string, status = 201) =>
    sign(id, chief, { vaiTro, hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Người ký giả lập', tepDinhKemId: await scan(id) }).expect(status);
  /** Trình ký và ký đủ thành phần mặc định của loại công việc: chỉ huy trưởng + tư vấn giám sát. */
  const signFully = async (id: string) => {
    await submit(id).expect(201);
    expect((await sign(id, chief).expect(201)).body.status).toBe('CHO_KY');
    const done = await signOutside(id, 'TU_VAN_GIAM_SAT');
    expect(done.body.status).toBe('DA_KY');
    return done.body;
  };
  const suggestionOf = async (lineKey: string) =>
    (await api(t.app, engineer).get(`/hop-dong/${contractId}/nghiem-thu/goi-y?denNgay=2026-10-31`).expect(200)).body.dong.find((r: { lineKey: string }) => r.lineKey === lineKey);
  const eventsOf = async (user = director) => (await api(t.app, user).get(`/hop-dong/${contractId}/nghiem-thu/su-kien`).expect(200)).body as { recordId: string; amount: string | null; conHieuLuc: boolean; [k: string]: unknown }[];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (ký nghiệm thu)');
    const otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (ký nghiệm thu)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (ký nghiệm thu)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-KY-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    const addLine = async (noiDung: string, khoiLuong: string, donGia: string) =>
      (await api(t.app, editor).post(`/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung, donVi: 'm3', khoiLuong, donGia }).expect(201)).body.lineKey as string;
    lineA = await addLine('Bê tông thân trụ C30', '800', '2500000');
    lineB = await addLine('Bê tông bệ trụ C25', '300', '1234567');
    await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    // Phụ lục có hiệu lực từ 05/10/2026: đơn giá dòng A đổi từ 2.500.000 thành 2.600.000 (để kiểm giá trị theo ngày nghiệm thu).
    const amendment = await api(t.app, editor).post(`/hop-dong/${contractId}/phu-luc`, { so: 'PL01', ngayKy: '2026-10-05', ngayHieuLuc: '2026-10-05', giaTri: '5000000000' }).expect(201);
    const copied = await t.prisma.boqLine.findFirstOrThrow({ where: { versionId: amendment.body.id, lineKey: lineA } });
    await api(t.app, editor).patch(`/boq/${copied.id}`, { donGia: '2600000' }).expect(200);
    await activateViaApi(t.app, editor, director, amendment.body.id);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('cấu hình theo dự án: mặc định ghi CHUA-DOI-CHIEU, "nội bộ đạt trước" tắt; chỉ người có quyền sửa; vai trò lạ bị từ chối', async () => {
    const initial = (await api(t.app, engineer).get(`/du-an/${projectId}/nghiem-thu/cau-hinh`).expect(200)).body;
    expect(initial).toMatchObject({ laMacDinh: true, noiBoDatTruoc: false, trangThaiDoiChieu: 'CHUA-DOI-CHIEU', vaiTroKy: DEFAULT_REQUIRED_SIGN_ROLES });
    expect(initial.vaiTroCoThe).toEqual([
      { ma: 'CHI_HUY_TRUONG', ten: 'chỉ huy trưởng', coTaiKhoan: true },
      { ma: 'TU_VAN_GIAM_SAT', ten: 'tư vấn giám sát', coTaiKhoan: false },
      { ma: 'CHU_DAU_TU', ten: 'chủ đầu tư', coTaiKhoan: false },
    ]);
    await api(t.app, engineer).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { noiBoDatTruoc: true }).expect(403);
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['GIAM_DOC'] } }).expect(400);
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: [] } }).expect(400);
    const saved = (await api(t.app, director).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { HOAN_THANH: ['CHU_DAU_TU', 'CHI_HUY_TRUONG', 'CHU_DAU_TU'] }, canCu: 'Văn bản thống nhất giả lập số 01' }).expect(200)).body;
    expect(saved).toMatchObject({ laMacDinh: false, noiBoDatTruoc: false, canCu: 'Văn bản thống nhất giả lập số 01' });
    expect(saved.vaiTroKy).toEqual({ ...DEFAULT_REQUIRED_SIGN_ROLES, HOAN_THANH: ['CHI_HUY_TRUONG', 'CHU_DAU_TU'] }); // lưu theo thứ tự chuẩn, bỏ trùng
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'AcceptanceSetting', projectId } });
    expect(audit.map((a) => a.action)).toEqual(['CAU_HINH']);
  });

  it('PL-15 (TC-PL-012), M3 bài 1: thiếu vai trò ký bắt buộc thì không sang đã ký; đủ mới sang; người lập không tự ký', async () => {
    const record = await draft([{ dongBoqKey: lineA, khoiLuong: '100' }]);
    // Chưa trình ký thì chưa ký được; người khác không trình ký thay người lập.
    await sign(record.id, chief).expect(409);
    await submit(record.id, engineer2).expect(403);
    const submitted = (await submit(record.id).expect(201)).body;
    expect(submitted).toMatchObject({ status: 'CHO_KY', round: 1, vaiTroKyBatBuoc: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'], conThieuChuKy: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] });
    await submit(record.id).expect(409);
    // Đã trình ký thì không sửa đè.
    await api(t.app, engineer).put(path(record.id), { loai: 'CONG_VIEC', so: record.number, ngay: '2026-10-10', dong: [] }).expect(409);

    // Người lập không ký; kỹ thuật khác không có quyền ký; giám đốc dự án không có vai trò ký của mình.
    await sign(record.id, engineer).expect(403);
    await sign(record.id, engineer2).expect(403);
    expect((await sign(record.id, director).expect(403)).body.message).toContain('không thuộc thành phần ký');

    // Chỉ huy trưởng duyệt nội bộ: MỚI CÓ 1/2 vai trò bắt buộc → vẫn chờ ký, chưa tính vào lũy kế nghiệm thu.
    const first = (await sign(record.id, chief, { hinhThuc: 'DUYET_NOI_BO', yKien: 'Đồng ý nghiệm thu' }).expect(201)).body;
    expect(first).toMatchObject({ status: 'CHO_KY', conThieuChuKy: ['TU_VAN_GIAM_SAT'], tinhVaoLuyKe: false, signedAt: null, signedHash: null });
    expect(first.signatures).toEqual([expect.objectContaining({ role: 'CHI_HUY_TRUONG', decision: 'KY', form: 'DUYET_NOI_BO', onBehalf: false, userId: chief.id, round: 1, comment: 'Đồng ý nghiệm thu' })]);
    expect(await suggestionOf(lineA)).toMatchObject({ luyKeNghiemThu: '0.0000', dangNghiemThu: '100.0000' });
    expect((await sign(record.id, chief).expect(409)).body.message).toBe('Lần trình ký này đã có chữ ký của chỉ huy trưởng.');
    expect(await eventsOf()).toEqual([]);

    // Ghi nhận chữ ký tư vấn giám sát: không dùng duyệt nội bộ, phải có họ tên và tệp của chính biên bản này; không ký thay vai trò có tài khoản.
    const file = await scan(record.id);
    const other = await draft([{ dongBoqKey: lineB, khoiLuong: '1' }]);
    const otherFile = await scan(other.id);
    await sign(record.id, chief, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'DUYET_NOI_BO', nguoiKy: 'Người ký giả lập' }).expect(400);
    await sign(record.id, chief, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Người ký giả lập' }).expect(400);
    await sign(record.id, chief, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'BAN_GIAY_QUET', tepDinhKemId: file }).expect(400);
    await sign(record.id, chief, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Người ký giả lập', tepDinhKemId: otherFile }).expect(400);
    await sign(record.id, director, { vaiTro: 'CHI_HUY_TRUONG', hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Người ký giả lập', tepDinhKemId: file }).expect(403);
    await sign(record.id, engineer, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Người ký giả lập', tepDinhKemId: file }).expect(403);
    expect((await view(record.id)).status).toBe('CHO_KY');

    const done = (await sign(record.id, director, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'BAN_GIAY_QUET', nguoiKy: 'Người ký giả lập', tepDinhKemId: file }).expect(201)).body;
    expect(done).toMatchObject({ status: 'DA_KY', conThieuChuKy: [], tinhVaoLuyKe: true, banDaKyNguyenVen: true });
    expect(done.signedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(done.ghiChuPhapLy).toContain('không tự khẳng định giá trị pháp lý');
    expect(done.signatures[1]).toMatchObject({ role: 'TU_VAN_GIAM_SAT', form: 'BAN_GIAY_QUET', onBehalf: true, signerName: 'Người ký giả lập', attachmentId: file, userId: director.id });
    expect(await suggestionOf(lineA)).toMatchObject({ luyKeNghiemThu: '100.0000', dangNghiemThu: '0.0000' });
    await sign(record.id, chief).expect(409); // đã ký xong
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'AcceptanceRecord', entityId: record.id }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['TAO', 'TRINH_KY', 'KY', 'DINH_KEM_TEP', 'KY']);
    await api(t.app, engineer).post(path(other.id, 'huy'), { lyDo: 'Lập thử' }).expect(201);
  });

  it('trả lại: về nháp có lý do, người lập sửa rồi trình lại; chữ ký của lần trình trước không tính; hủy giữ lại vết', async () => {
    const record = await draft([{ dongBoqKey: lineB, khoiLuong: '10' }]);
    await api(t.app, engineer).post(path(record.id, 'trinh-ky')).expect(201);
    await api(t.app, chief).post(path(record.id, 'tra-lai'), {}).expect(400);
    await api(t.app, engineer).post(path(record.id, 'tra-lai'), { yKien: 'Tự trả' }).expect(403);
    await signOutside(record.id, 'TU_VAN_GIAM_SAT');
    const returned = (await api(t.app, chief).post(path(record.id, 'tra-lai'), { yKien: 'Khối lượng chưa khớp bản vẽ' }).expect(201)).body;
    expect(returned).toMatchObject({ status: 'NHAP', round: 1, conThieuChuKy: [] });
    await api(t.app, engineer).put(path(record.id), { loai: 'CONG_VIEC', so: record.number, ngay: '2026-10-10', viTri: 'Trụ T2', ketLuan: 'DAT', dong: [{ dongBoqKey: lineB, khoiLuong: '9' }] }).expect(200);
    const again = (await submit(record.id).expect(201)).body;
    expect(again).toMatchObject({ status: 'CHO_KY', round: 2, conThieuChuKy: ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT'] });
    expect(again.signatures.map((s: { round: number; decision: string }) => [s.round, s.decision])).toEqual([[1, 'KY'], [1, 'TRA_LAI']]);
    // Chỉ huy trưởng ký lần 2: chữ ký tư vấn của lần 1 không tính → vẫn chờ ký.
    expect((await sign(record.id, chief).expect(201)).body).toMatchObject({ status: 'CHO_KY', conThieuChuKy: ['TU_VAN_GIAM_SAT'] });

    await api(t.app, engineer2).post(path(record.id, 'huy'), { lyDo: 'Không phải của tôi' }).expect(403);
    await api(t.app, engineer).post(path(record.id, 'huy'), {}).expect(400);
    const cancelled = (await api(t.app, engineer).post(path(record.id, 'huy'), { lyDo: 'Gộp vào biên bản khác' }).expect(201)).body;
    expect(cancelled).toMatchObject({ status: 'HUY', cancelReason: 'Gộp vào biên bản khác' });
    await submit(record.id).expect(409);
    await signOutside(record.id, 'TU_VAN_GIAM_SAT', 409);
    expect(await suggestionOf(lineB)).toMatchObject({ dangNghiemThu: '0.0000' });
  });

  it('trình ký cần đủ nội dung: thiếu kết luận, thiếu tồn tại khi không đạt, thiếu dòng khối lượng thì bị từ chối', async () => {
    const record = await draft([], { ketLuan: null });
    const res = await submit(record.id).expect(400);
    expect(res.body.chiTiet).toHaveLength(2);
    const failed = await draft([{ dongBoqKey: lineB, khoiLuong: '1' }], { ketLuan: 'KHONG_DAT' });
    expect((await submit(failed.id).expect(400)).body.chiTiet).toEqual(['Kết luận không đạt hoặc đạt có điều kiện thì cần ghi tồn tại cần sửa.']);
    await api(t.app, engineer).delete(path(record.id)).expect(200);
    await api(t.app, engineer).delete(path(failed.id)).expect(200);
  });

  it('M3 bài 2: không đạt → nghiệm thu lại liên kết đúng biên bản không đạt; khối lượng không đạt không tính, nghiệm thu lại đạt mới tính', async () => {
    const before = (await suggestionOf(lineB)).luyKeNghiemThu as string;
    expect(before).toBe('0.0000');
    const failed = await draft([{ dongBoqKey: lineB, khoiLuong: '40' }], { ketLuan: 'KHONG_DAT', tonTai: 'Bê tông rỗ, phải xử lý', hanSuaTonTai: '2026-10-20', canCu: { banVe: 'BV-T2-01 (giả lập)' } });
    // Chưa ký không đạt thì chưa nghiệm thu lại.
    await api(t.app, engineer).post(path(failed.id, 'nghiem-thu-lai'), { so: 'BB-NTL-01', ngay: '2026-10-15' }).expect(409);
    const signedFailed = await signFully(failed.id);
    expect(signedFailed).toMatchObject({ status: 'DA_KY', conclusion: 'KHONG_DAT', tinhVaoLuyKe: false });
    expect(await suggestionOf(lineB)).toMatchObject({ luyKeNghiemThu: '0.0000', dangNghiemThu: '0.0000' });

    await api(t.app, chief).post(path(failed.id, 'nghiem-thu-lai'), { so: 'BB-NTL-01', ngay: '2026-10-15' }).expect(403);
    await api(t.app, engineer).post(path(failed.id, 'nghiem-thu-lai'), { so: 'BB-NTL-01', ngay: '2026-10-09' }).expect(400); // trước ngày biên bản không đạt
    await api(t.app, engineer).post(path(failed.id, 'nghiem-thu-lai'), { so: failed.number, ngay: '2026-10-15' }).expect(409); // trùng số
    const again = (await api(t.app, engineer2).post(path(failed.id, 'nghiem-thu-lai'), { so: 'BB-NTL-01', ngay: '2026-10-15' }).expect(201)).body;
    expect(again).toMatchObject({ status: 'NHAP', number: 'BB-NTL-01', reacceptsId: failed.id, conclusion: null, authorId: engineer2.id, type: 'CONG_VIEC', location: 'Trụ T2', basisDrawings: 'BV-T2-01 (giả lập)', version: 1 });
    expect(again.lines).toEqual([expect.objectContaining({ boqLineKey: lineB, quantity: '40' })]);
    expect((await api(t.app, engineer).post(path(failed.id, 'nghiem-thu-lai'), { so: 'BB-NTL-02', ngay: '2026-10-15' }).expect(409)).body.bienBanDaCoId).toBe(again.id);
    expect((await view(failed.id)).nghiemThuLai).toEqual([{ id: again.id, number: 'BB-NTL-01', status: 'NHAP', conclusion: null }]);

    // Nghiệm thu lại đạt 38: chỉ 38 này vào lũy kế, 40 không đạt không cộng.
    await api(t.app, engineer2).put(path(again.id), { loai: 'CONG_VIEC', so: 'BB-NTL-01', ngay: '2026-10-15', viTri: 'Trụ T2', ketLuan: 'DAT', dong: [{ dongBoqKey: lineB, khoiLuong: '38' }] }).expect(200);
    await submit(again.id, engineer2).expect(201);
    await sign(again.id, chief).expect(201);
    const done = (await signOutside(again.id, 'TU_VAN_GIAM_SAT')).body;
    expect(done).toMatchObject({ status: 'DA_KY', reacceptsId: failed.id, tinhVaoLuyKe: true });
    expect(await suggestionOf(lineB)).toMatchObject({ luyKeNghiemThu: '38.0000' });
    expect((await view(failed.id)).nghiemThuLai).toEqual([{ id: again.id, number: 'BB-NTL-01', status: 'DA_KY', conclusion: 'DAT' }]);
    // Biên bản đạt thì không "nghiệm thu lại".
    await api(t.app, engineer).post(path(again.id, 'nghiem-thu-lai'), { so: 'BB-NTL-03', ngay: '2026-10-16' }).expect(409);
    // Không đạt không sinh sự kiện cho M5; nghiệm thu lại đạt thì có.
    const events = await eventsOf();
    expect(events.find((e) => e.recordId === failed.id)).toBeUndefined();
    expect(events.find((e) => e.recordId === again.id)).toMatchObject({ amount: String(38n * 1_234_567n), conHieuLuc: true });
  });

  it('PL-16 (TC-PL-014), M3 bài 4: sửa biên bản đã ký tạo phiên bản mới, bản cũ còn nguyên cùng chứng cứ', async () => {
    const original = await draft([{ dongBoqKey: lineA, khoiLuong: '60' }], { so: 'BB-PB-01' });
    await api(t.app, engineer).post(path(original.id, 'phien-ban-moi'), { lyDo: 'Sửa khối lượng' }).expect(409); // chưa ký thì sửa trực tiếp
    const signed = await signFully(original.id);
    const evidence = { signedHash: signed.signedHash, signedAt: signed.signedAt, signedSnapshot: signed.signedSnapshot };
    expect(signed.signedSnapshot).toMatchObject({ so: 'BB-PB-01', phienBan: 1, ketLuan: 'DAT', dong: [{ dongBoqKey: lineA, khoiLuong: '60.0000', ghiChu: null }] });
    expect(signed.signedSnapshot.chuKy.map((c: { vaiTro: string }) => c.vaiTro)).toEqual(['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT']);
    const acceptedBefore = (await suggestionOf(lineA)).luyKeNghiemThu as string;

    // Không sửa đè, không xóa, không hủy biên bản đã ký.
    await api(t.app, engineer).put(path(original.id), { loai: 'CONG_VIEC', so: 'BB-PB-01', ngay: '2026-10-10', dong: [{ dongBoqKey: lineA, khoiLuong: '55' }] }).expect(409);
    await api(t.app, engineer).delete(path(original.id)).expect(409);
    await api(t.app, engineer).post(path(original.id, 'huy'), { lyDo: 'Sai' }).expect(409);

    await api(t.app, engineer).post(path(original.id, 'phien-ban-moi'), {}).expect(400);
    await api(t.app, chief).post(path(original.id, 'phien-ban-moi'), { lyDo: 'Sửa khối lượng' }).expect(403);
    const v2 = (await api(t.app, engineer).post(path(original.id, 'phien-ban-moi'), { lyDo: 'Đo lại khối lượng thực tế' }).expect(201)).body;
    expect(v2).toMatchObject({ status: 'NHAP', number: 'BB-PB-01', version: 2, previousVersionId: original.id, revisionReason: 'Đo lại khối lượng thực tế', round: 0, signedHash: null, signatures: [], conclusion: 'DAT' });
    expect(v2.lines).toEqual([expect.objectContaining({ boqLineKey: lineA, quantity: '60', luyKeNghiemThu: acceptedBefore })]); // không cộng trùng với bản trước
    expect((await api(t.app, engineer).post(path(original.id, 'phien-ban-moi'), { lyDo: 'Lần nữa' }).expect(409)).body.bienBanDaCoId).toBe(v2.id);
    // Phiên bản mới giữ nguyên số biên bản; sửa nội dung trên phiên bản mới.
    await api(t.app, engineer).put(path(v2.id), { loai: 'CONG_VIEC', so: 'BB-PB-01b', ngay: '2026-10-10', dong: [{ dongBoqKey: lineA, khoiLuong: '55' }] }).expect(400);
    await api(t.app, engineer).put(path(v2.id), { loai: 'CONG_VIEC', so: 'BB-PB-01', ngay: '2026-10-10', viTri: 'Trụ T2', ketLuan: 'DAT', dong: [{ dongBoqKey: lineA, khoiLuong: '55' }] }).expect(200);

    // Bản cũ còn nguyên: nội dung, chữ ký, mã băm; vẫn là bản có hiệu lực khi phiên bản mới còn làm dở.
    const oldNow = await view(original.id);
    expect(oldNow).toMatchObject({ status: 'DA_KY', version: 1, ...evidence, banDaKyNguyenVen: true, tinhVaoLuyKe: true, biThayTheBoiId: null, phienBanMoi: [{ id: v2.id, version: 2, status: 'NHAP' }] });
    expect(oldNow.lines).toEqual([expect.objectContaining({ quantity: '60' })]);
    expect(oldNow.signatures).toHaveLength(2);
    expect((await suggestionOf(lineA)).luyKeNghiemThu).toBe(acceptedBefore);

    // Ký phiên bản mới: bản mới thay bản cũ trong lũy kế (60 → 55); bản cũ vẫn giữ nguyên chứng cứ.
    const v2Signed = await signFully(v2.id);
    expect(v2Signed).toMatchObject({ status: 'DA_KY', version: 2, tinhVaoLuyKe: true, banDaKyNguyenVen: true });
    expect(v2Signed.signedHash).not.toBe(evidence.signedHash);
    const oldAfter = await view(original.id);
    expect(oldAfter).toMatchObject({ status: 'DA_KY', ...evidence, banDaKyNguyenVen: true, tinhVaoLuyKe: false, biThayTheBoiId: v2.id });
    const scaled = (text: string) => BigInt(Math.round(Number(text) * 10_000));
    expect(scaled((await suggestionOf(lineA)).luyKeNghiemThu)).toBe(scaled(acceptedBefore) - 5n * Q);
    const versions = (await api(t.app, chief).get(path(original.id, 'phien-ban')).expect(200)).body;
    expect(versions.map((v: { version: number; status: string; dangHieuLuc: boolean }) => [v.version, v.status, v.dangHieuLuc])).toEqual([[1, 'DA_KY', false], [2, 'DA_KY', true]]);
    // Đã có phiên bản mới được ký thì sửa tiếp từ phiên bản mới nhất.
    await api(t.app, engineer).post(path(original.id, 'phien-ban-moi'), { lyDo: 'Sửa bản cũ' }).expect(409);

    // Sự kiện cho M5: sự kiện của bản cũ hết hiệu lực, bản mới thay (55 × 2.600.000).
    const events = await eventsOf();
    const oldEvent = events.find((e) => e.recordId === original.id)!;
    const newEvent = events.find((e) => e.recordId === v2.id)!;
    expect(oldEvent).toMatchObject({ amount: String(60n * 2_600_000n), conHieuLuc: false });
    expect(newEvent).toMatchObject({ amount: String(55n * 2_600_000n), conHieuLuc: true, replacesEventId: oldEvent.id });

    // Chứng cứ: nếu dữ liệu bản đã ký bị sửa ngoài luồng (ở đây sửa thẳng cơ sở dữ liệu) thì kiểm tra toàn vẹn báo sai.
    await t.prisma.acceptanceLine.updateMany({ where: { recordId: original.id }, data: { quantity: '61' } });
    expect((await view(original.id)).banDaKyNguyenVen).toBe(false);
    await t.prisma.acceptanceLine.updateMany({ where: { recordId: original.id }, data: { quantity: '60' } });
    expect((await view(original.id)).banDaKyNguyenVen).toBe(true);
  });

  it('M3 bài 6: biên bản đã ký sinh sự kiện cho M5 đúng giá trị = khối lượng × đơn giá theo phiên bản hợp đồng tại ngày nghiệm thu', async () => {
    // Ngày 02/10/2026: phiên bản gốc (đơn giá A 2.500.000). Ngày 10/10/2026: phụ lục PL01 (đơn giá A 2.600.000).
    const early = await draft([{ dongBoqKey: lineA, khoiLuong: '12.3456' }, { dongBoqKey: lineB, khoiLuong: '0.5005' }], { ngay: '2026-10-02', ketLuan: 'DAT_CO_DIEU_KIEN', tonTai: 'Sửa bề mặt', hanSuaTonTai: '2026-10-20' });
    const late = await draft([{ dongBoqKey: lineA, khoiLuong: '12.3456' }], { ngay: '2026-10-10' });
    const internal = await draft([{ dongBoqKey: lineA, khoiLuong: '5' }], { loai: 'NOI_BO' });
    await submit(early.id).expect(201);
    await sign(early.id, chief).expect(201);
    expect((await eventsOf()).find((e) => e.recordId === early.id)).toBeUndefined(); // chưa đủ chữ ký thì chưa có sự kiện
    const earlyView = (await signOutside(early.id, 'TU_VAN_GIAM_SAT')).body;
    await signFully(late.id);
    await submit(internal.id).expect(201);
    expect((await sign(internal.id, chief).expect(201)).body.status).toBe('DA_KY'); // nội bộ: chỉ cần chỉ huy trưởng

    const events = await eventsOf();
    const earlyEvent = events.find((e) => e.recordId === early.id)!;
    const lateEvent = events.find((e) => e.recordId === late.id)!;
    // 12,3456 × 2.500.000 = 30.864.000 ; 0,5005 × 1.234.567 = 617.900,78… → 617.901 (làm tròn nửa lên theo dòng)
    expect(earlyEvent).toMatchObject({ amount: String(30_864_000n + 617_901n), acceptedDate: '2026-10-02T00:00:00.000Z', conHieuLuc: true, contractId, projectId });
    expect(earlyEvent.lines).toEqual([
      expect.objectContaining({ lineKey: lineA, quantity: '12.3456', unitPrice: '2500000', amount: '30864000', isSubcontract: false }),
      expect.objectContaining({ lineKey: lineB, quantity: '0.5005', unitPrice: '1234567', amount: '617901', isSubcontract: false }),
    ]);
    // 12,3456 × 2.600.000 = 32.098.560 (đơn giá của phụ lục có hiệu lực tại ngày nghiệm thu)
    expect(lateEvent).toMatchObject({ amount: '32098560' });
    expect(lateEvent.contractVersionId).not.toBe(earlyEvent.contractVersionId);
    expect(events.find((e) => e.recordId === internal.id)).toBeUndefined(); // nghiệm thu nội bộ không sinh sự kiện
    expect(await t.prisma.acceptanceEvent.count({ where: { recordId: early.id } })).toBe(1);

    // Biên bản, danh sách biên bản không chứa đơn giá, thành tiền.
    const texts = JSON.stringify([earlyView, await view(late.id), (await api(t.app, engineer).get(`/du-an/${projectId}/nghiem-thu/bien-ban`).expect(200)).body]);
    expect(texts).not.toMatch(/unitPrice|donGia|amount|2500000|2600000|1234567/);
  });

  it('M3 bài 5: bật "nội bộ đạt trước" thì nghiệm thu nội bộ chưa đạt không mời được nghiệm thu chính thức', async () => {
    const formal = await draft([{ dongBoqKey: lineB, khoiLuong: '2' }]);
    await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { noiBoDatTruoc: true }).expect(200);
    try {
      expect((await submit(formal.id).expect(409)).body.message).toContain('chưa chỉ ra biên bản nghiệm thu nội bộ');
      const internal = await draft([{ dongBoqKey: lineB, khoiLuong: '2' }], { loai: 'NOI_BO', ketLuan: 'KHONG_DAT', tonTai: 'Chưa vệ sinh cốt thép' });
      const put = (noiBoId: string) => api(t.app, engineer).put(path(formal.id), { loai: 'CONG_VIEC', so: formal.number, ngay: '2026-10-10', viTri: 'Trụ T2', ketLuan: 'DAT', dong: [{ dongBoqKey: lineB, khoiLuong: '2' }], canCu: { bienBanNoiBoId: noiBoId } });
      // Biên bản làm căn cứ phải là biên bản nội bộ.
      await put(formal.id).expect(400);
      expect((await put(internal.id).expect(200)).body.internalRecordId).toBe(internal.id);
      // Nội bộ còn nháp → chưa mời được.
      expect((await submit(formal.id).expect(409)).body.message).toContain('chưa được ký với kết luận đạt');
      // Nội bộ đã ký nhưng KHÔNG ĐẠT → vẫn chưa mời được. (Biên bản nội bộ tự nó thì trình ký được.)
      await submit(internal.id).expect(201);
      expect((await sign(internal.id, chief).expect(201)).body).toMatchObject({ status: 'DA_KY', conclusion: 'KHONG_DAT' });
      expect((await submit(formal.id).expect(409)).body.message).toContain('chưa được ký với kết luận đạt');
      expect((await view(formal.id)).status).toBe('NHAP');
      // Nghiệm thu nội bộ lại, đạt → mời được nghiệm thu chính thức.
      const internalAgain = (await api(t.app, engineer).post(path(internal.id, 'nghiem-thu-lai'), { so: `${formal.number}-NB2`, ngay: '2026-10-10' }).expect(201)).body;
      await api(t.app, engineer).put(path(internalAgain.id), { loai: 'NOI_BO', so: internalAgain.number, ngay: '2026-10-10', viTri: 'Trụ T2', ketLuan: 'DAT', dong: [{ dongBoqKey: lineB, khoiLuong: '2' }] }).expect(200);
      await submit(internalAgain.id).expect(201);
      await sign(internalAgain.id, chief).expect(201);
      await put(internalAgain.id).expect(200);
      expect((await submit(formal.id).expect(201)).body).toMatchObject({ status: 'CHO_KY', internalRecordId: internalAgain.id });
    } finally {
      await api(t.app, chief).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { noiBoDatTruoc: false }).expect(200);
    }
    // Tắt cấu hình thì không cần biên bản nội bộ.
    const free = await draft([{ dongBoqKey: lineB, khoiLuong: '1' }]);
    await submit(free.id).expect(201);
    await api(t.app, engineer).post(path(free.id, 'huy'), { lyDo: 'Lập thử' }).expect(201);
    await api(t.app, engineer).post(path(formal.id, 'huy'), { lyDo: 'Lập thử' }).expect(201);
  });

  it('M3-3: người ký tự đính kèm được bản quét của biên bản (PL-16); người chỉ xem thì không; biên bản trả kèm họ tên người lập', async () => {
    const record = await draft([{ dongBoqKey: lineB, khoiLuong: '1' }]);
    await submit(record.id).expect(201);
    expect((await view(record.id, chief)).nguoiLap).toBe('Người dùng giả lập');
    const upload = (user: TestUser) => api(t.app, user).upload('/tep', Buffer.from('ban-quet-gia-lap'), 'bien-ban-da-ky.pdf', { doiTuong: 'AcceptanceRecord', doiTuongId: record.id });
    await upload(editor).expect(403); // phòng hợp đồng: xem được dự án nhưng không lập, không ký nghiệm thu
    await upload(outsider).expect(404);
    const byChief = (await upload(chief).expect(201)).body.id as string;
    const byDirector = (await upload(director).expect(201)).body.id as string;
    await sign(record.id, chief).expect(201);
    const done = (await sign(record.id, director, { vaiTro: 'TU_VAN_GIAM_SAT', hinhThuc: 'KY_DIEN_TU', nguoiKy: 'Người ký giả lập', tepDinhKemId: byDirector }).expect(201)).body;
    expect(done).toMatchObject({ status: 'DA_KY' });
    expect(done.signatures[1]).toMatchObject({ form: 'KY_DIEN_TU', attachmentId: byDirector, onBehalf: true });
    expect((await api(t.app, engineer).get(`/tep?doiTuong=AcceptanceRecord&doiTuongId=${record.id}`).expect(200)).body.map((f: { id: string }) => f.id).sort()).toEqual([byChief, byDirector].sort());
  });

  it('M3 bài 7 (phần luồng ký): người ngoài dự án không thấy, không ký, không xem cấu hình và sự kiện của dự án này', async () => {
    const record = await draft([{ dongBoqKey: lineB, khoiLuong: '1' }]);
    await submit(record.id).expect(201);
    await sign(record.id, outsider).expect(404);
    await api(t.app, outsider).post(path(record.id, 'tra-lai'), { yKien: 'x' }).expect(404);
    await api(t.app, outsider).post(path(record.id, 'phien-ban-moi'), { lyDo: 'x' }).expect(404);
    await api(t.app, outsider).get(path(record.id, 'phien-ban')).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/nghiem-thu/cau-hinh`).expect(404);
    await api(t.app, outsider).put(`/du-an/${projectId}/nghiem-thu/cau-hinh`, { noiBoDatTruoc: true }).expect(404);
    await api(t.app, outsider).get(`/hop-dong/${contractId}/nghiem-thu/su-kien`).expect(404);
    await api(t.app).post(path(record.id, 'ky'), { hinhThuc: 'DUYET_NOI_BO' }).expect(401);
    await api(t.app, engineer).post(path(record.id, 'huy'), { lyDo: 'Lập thử' }).expect(201);
  });
});

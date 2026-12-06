// M31-4 (docs/64 mục 3.5, 4.5; kiểm thử M31 số 7; PL-05): hồ sơ chất lượng theo hạng mục — gom đúng các nhóm bản ghi của hạng mục
// (kể cả hạng mục con), cây có số đếm và cờ, tải gói chỉ gồm bản ghi người tải xem được và ghi AccessLog, mục hồ sơ hoàn thành nguồn
// HO_SO_CHAT_LUONG nhận "có tài liệu" đúng theo nhóm cấu hình, nguồn việc Hôm nay (NCR, thí nghiệm). Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SENSITIVE_CATEGORY_LABELS } from '../../app/server/src/access/sensitive-routes.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import { COMPLETION_SOURCES } from '../../app/server/src/completion/completion-calc.js';
import { DEFAULT_QUALITY_CONFIG, qualityConfigFrom } from '../../app/server/src/quality/quality-config.js';
import { countsOf, DEFAULT_COMPLETION_GROUPS, holdStateOf, recordsOfNode, testStateOf, type DossierRecord } from '../../app/server/src/quality/quality-dossier.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

const at = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('M31-4: hàm thuần của hồ sơ chất lượng (không cần cơ sở dữ liệu)', () => {
  it('điểm dừng: lần ghi mới nhất của từng vị trí quyết định; chưa có lần ghi hoặc còn vị trí không chấp thuận là chưa chấp thuận', () => {
    expect(holdStateOf([])).toBe('CHUA_CO');
    const r = (locationKey: string, result: string, day: string) => ({ locationKey, result, decidedAt: at(day), createdAt: at(day) });
    expect(holdStateOf([r('a', 'KHONG_CHAP_THUAN', '2026-12-01'), r('a', 'CHAP_THUAN', '2026-12-02')])).toBe('CHAP_THUAN');
    expect(holdStateOf([r('a', 'CHAP_THUAN', '2026-12-01'), r('b', 'KHONG_CHAP_THUAN', '2026-12-02')])).toBe('CO_KHONG_CHAP_THUAN');
  });

  it('thí nghiệm: còn dòng chưa kết luận → chờ kết quả; có KHONG_DAT → không đạt', () => {
    expect(testStateOf([])).toBe('CHO_KET_QUA');
    expect(testStateOf([{ conclusion: 'DAT' }, { conclusion: null }])).toBe('CHO_KET_QUA');
    expect(testStateOf([{ conclusion: 'DAT' }, { conclusion: 'KHONG_DAT' }])).toBe('KHONG_DAT');
    expect(testStateOf([{ conclusion: 'DAT' }])).toBe('DAT');
  });

  it('TC M31 số 7 — bản ghi của hạng mục gồm hạng mục con cháu; số đếm theo nhóm và cờ', () => {
    const rec = (nhom: DossierRecord['nhom'], hangMucId: string | null, extra: Partial<DossierRecord> = {}): DossierRecord => ({ nhom, id: randomUUID(), so: null, ten: 'x', ngay: null, trangThai: 'x', hangMucId, lienKet: 'x', tepTu: [], ...extra });
    const data = {
      wbs: [{ id: 'T3', parentId: null, code: 'T3', name: 'Trụ' }, { id: 'B', parentId: 'T3', code: 'B', name: 'Bệ' }, { id: 'T4', parentId: null, code: 'T4', name: 'Trụ 4' }],
      records: [rec('PHIEU_KIEM_TRA', 'B'), rec('NCR', 'B', { mo: true }), rec('THI_NGHIEM', 'T3', { choKetQua: true }), rec('KE_HOACH', 'B', { mucKeHoachId: 'm1', diemDungChuaChapThuan: true }), rec('PHIEU_KIEM_TRA', 'T4'), rec('NCR', null)],
    };
    expect(recordsOfNode(data, 'T3')).toHaveLength(4);
    expect(recordsOfNode(data, 'B')).toHaveLength(3);
    expect(recordsOfNode(data, null)).toHaveLength(6);
    const { dem, co } = countsOf(recordsOfNode(data, 'T3'), (id) => (id === 'm1' ? 2 : null));
    expect(dem).toMatchObject({ PHIEU_KIEM_TRA: 1, NCR: 1, THI_NGHIEM: 1, KE_HOACH: 1, BIEN_BAN_NGHIEM_THU: 0 });
    expect(co).toEqual({ conThieuTheoKeHoach: 2, diemDungChuaChapThuan: 1, ncrMo: 1, thiNghiemChoKetQua: 1 });
  });

  it('nguồn HO_SO_CHAT_LUONG; cấu hình nhóm tính "có tài liệu" có mặc định và kiểm giá trị; AccessLog có nhóm gói hồ sơ chất lượng', () => {
    expect(COMPLETION_SOURCES).toContain('HO_SO_CHAT_LUONG');
    expect(DEFAULT_QUALITY_CONFIG.nhomHoSoHoanThanh).toEqual([...DEFAULT_COMPLETION_GROUPS]);
    expect(qualityConfigFrom({ nhomHoSoHoanThanh: ['BAN_VE_HOAN_CONG'] }).nhomHoSoHoanThanh).toEqual(['BAN_VE_HOAN_CONG']);
    expect(qualityConfigFrom({ nhomHoSoHoanThanh: ['KHONG_CO'] }).nhomHoSoHoanThanh).toEqual([...DEFAULT_COMPLETION_GROUPS]);
    expect(qualityConfigFrom({ duyetLaiKhiSua: true }).nhomHoSoHoanThanh).toEqual([...DEFAULT_COMPLETION_GROUPS]);
    expect(SENSITIVE_CATEGORY_LABELS.HO_SO_CHAT_LUONG).toBe('Gói hồ sơ chất lượng');
  });
});

type Row = { nhom: string; id: string; so: string | null; lienKet: string; conThieu?: number | null };
type Dossier = { hangMuc: { id: string }; dem: Record<string, number>; co: Record<string, number>; nhom: { ma: string; soDong: number; dong: Row[] }[] };
type Task = { maNguon: string; loai: string; doiTuongId: string; nhom: string; duongDan: string };

describe.skipIf(!hasDatabase)('M31-4: hồ sơ chất lượng theo hạng mục qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let director: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let engineer: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let tvgs: TestUser;
  let pierId: string; // T3 (gốc)
  let capId: string; // bệ T3 (con của T3)
  let otherPierId: string; // T4
  let foreignWbsId: string;
  let ids: Record<string, string>;
  const contents = new Map<string, Buffer>();

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body ?? {});
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body;
  };
  const upload = async (user: TestUser, doiTuong: string, doiTuongId: string, name: string) => {
    const content = Buffer.from(`tệp giả lập ${name} ${Math.random()}`);
    const res = await api(t.app, user).upload('/tep', content, name, { doiTuong, doiTuongId });
    expect(res.status, `tải ${name}: ${JSON.stringify(res.body)}`).toBe(201);
    contents.set(name, content);
  };
  const download = async (url: string, user: TestUser, status = 200) => {
    const res = await api(t.app, user).get(url).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(status);
    return res.body as Buffer;
  };
  const inspection = (seq: number, wbsNodeId: string, status: 'NHAP' | 'DA_GUI', planItemId: string | null = null) =>
    t.prisma.fieldInspection.create({
      data: {
        projectId, seq, number: `KTCL-${String(seq).padStart(4, '0')}`, templateId: randomUUID(), templateVersion: 1, group: 'CHAT_LUONG', inspectedAt: new Date('2026-12-02T02:00:00.000Z'),
        inspectorId: officer.id, area: 'Bệ T3 đợt 1', wbsNodeId, status, outcome: status === 'DA_GUI' ? 'DAT' : null, syncKey: uniq('ktcl'), createdById: officer.id, domain: 'CHAT_LUONG',
        qualityPlanItemId: planItemId, submittedAt: status === 'DA_GUI' ? new Date() : null,
      },
    });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập (hồ sơ chất lượng M31-4)');
    otherProjectId = await createProject(t.prisma, 'Dự án giả lập khác (M31-4)');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CAN_BO_CHAT_LUONG', projectId: otherProjectId }]);
    const ext = await t.prisma.user.create({ data: { username: uniq('tvgs'), fullName: 'Tư vấn giám sát giả lập', passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId }] } } });
    tvgs = { id: ext.id, token: issueToken(ext.id) };
    pierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T3', name: 'Trụ T3 (giả lập)', kind: 'TRU' } })).id;
    capId = (await t.prisma.wbsNode.create({ data: { projectId, parentId: pierId, code: 'T3-B', name: 'Bệ trụ T3 (giả lập)', kind: 'TRU' } })).id;
    otherPierId = (await t.prisma.wbsNode.create({ data: { projectId, code: 'T4', name: 'Trụ T4 (giả lập)', kind: 'TRU' } })).id;
    foreignWbsId = (await t.prisma.wbsNode.create({ data: { projectId: otherProjectId, code: 'X1', name: 'Hạng mục dự án khác (giả lập)', kind: 'TRU' } })).id;

    // Kế hoạch: một điểm dừng (chưa chấp thuận), một mục kiểm tra 2 lần (mới làm 1 → còn thiếu 1).
    const plan = await t.prisma.qualityPlan.create({ data: { projectId, name: 'Kế hoạch giả lập M31-4', status: 'HIEU_LUC', createdById: officer.id } });
    const hold = await t.prisma.qualityPlanItem.create({ data: { projectId, planId: plan.id, wbsNodeId: capId, sortOrder: 0, content: 'Nghiệm thu cốt thép bệ trước khi đổ bê tông', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'KHI_CAN', pointType: 'DIEM_DUNG', performer: 'NHA_THAU' } });
    const check = await t.prisma.qualityPlanItem.create({ data: { projectId, planId: plan.id, wbsNodeId: capId, sortOrder: 1, content: 'Kiểm tra ván khuôn', kind: 'KIEM_TRA_HIEN_TRUONG', frequency: 'THEO_SO_LAN', fixedCount: 2, pointType: 'NOI_BO', performer: 'NHA_THAU' } });
    await t.prisma.qualityHoldRelease.create({ data: { projectId, planItemId: hold.id, location: 'Bệ T3 đợt 1', locationKey: 'bệ t3 đợt 1', result: 'KHONG_CHAP_THUAN', reason: 'Thiếu con kê (giả lập)', decidedAt: new Date('2026-12-01T03:00:00.000Z'), onBehalf: true, approverName: 'Kỹ sư TVGS giả lập', recordedById: officer.id } });
    await upload(officer, 'QualityPlanItem', hold.id, 'bang-chung-diem-dung.pdf');

    // Phiếu kiểm tra: một đã gửi (vào hồ sơ), một nháp (không vào), một ở T4 (không thuộc T3).
    const sent = await inspection(1, capId, 'NHAP', check.id);
    await inspection(2, capId, 'NHAP');
    const t4 = await inspection(3, otherPierId, 'NHAP');
    await upload(officer, 'QualityInspection', sent.id, 'anh-kiem-tra-van-khuon.jpg');
    await upload(officer, 'QualityInspection', t4.id, 'anh-tru-t4.jpg');
    await t.prisma.fieldInspection.updateMany({ where: { id: { in: [sent.id, t4.id] } }, data: { status: 'DA_GUI', outcome: 'DAT', submittedAt: new Date() } });

    // Thí nghiệm: một chờ kết quả (gắn hạng mục qua mục kế hoạch), một đã hủy (không vào).
    const type = await t.prisma.qualityTestType.create({ data: { code: uniq('NEN'), name: 'Nén mẫu bê tông (giả lập)', agesDays: [7], createdById: director.id } });
    const test = await t.prisma.qualityTest.create({
      data: {
        projectId, seq: 1, number: 'TN-0001', planItemId: check.id, testTypeId: type.id, sampleCode: 'M-01', sampledOn: at('2026-11-20'), sampleLocation: 'Bệ T3', createdById: officer.id, status: 'DA_GUI',
        results: { create: [{ projectId, ageDays: 7, expectedDate: at('2026-11-27') }] },
      },
    });
    await t.prisma.qualityTest.create({ data: { projectId, seq: 2, number: 'TN-0002', wbsNodeId: capId, testTypeId: type.id, sampleCode: 'M-02', sampledOn: at('2026-11-20'), sampleLocation: 'Bệ T3', createdById: officer.id, status: 'HUY', cancelReason: 'Lấy nhầm (giả lập)' } });
    await upload(officer, 'QualityTest', test.id, 'phieu-ket-qua-tn.pdf');
    // Tệp hỏng (không có trên đĩa): không vào gói, ghi TEP-LOI.txt.
    await t.prisma.attachment.create({ data: { projectId, entityType: 'QualityTest', entityId: test.id, fileName: 'tep-hong.pdf', mimeType: 'application/pdf', size: 10, sha256: 'a'.repeat(64), storageKey: uniq('khong-co'), uploadedById: officer.id } });

    // NCR (qua API) ở bệ T3; người xử lý là kỹ thuật hiện trường.
    const ncr = await call('post', officer, `/du-an/${projectId}/chat-luong/ncr`, { tieuDe: 'Rỗ mặt bê tông bệ (giả lập)', viTri: 'Bệ T3', hangMucId: capId, mucDo: 'NGHIEM_TRONG', hanSua: '2026-12-20', nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: engineer.id }, 201);

    // Biên bản nghiệm thu đã ký, hồ sơ vật liệu, bản vẽ hoàn công đã duyệt, nhật ký đã xác nhận có sự việc chất lượng.
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (M31-4)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Công ty giả lập (M31-4)', ['THANH_VIEN_LIEN_DANH'], true);
    const c = await createContractViaApi(t.app, editor, projectId, { chieu: 'NHAN_THAU', so: uniq('HĐ-M314'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000', phan: [{ ma: 'P1', ten: 'Phần giả lập', loaiGia: 'DON_GIA_CO_DINH' }] });
    const record = await t.prisma.acceptanceRecord.create({ data: { projectId, contractId: c.id, type: 'CONG_VIEC', number: 'BB-T3-01', date: at('2026-12-03'), wbsNodeId: capId, status: 'DA_KY', conclusion: 'DAT', authorId: engineer.id, signedAt: new Date() } });
    await upload(chief, 'AcceptanceRecord', record.id, 'bien-ban-nghiem-thu.pdf');
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Thép D16 giả lập', unit: 'kg' } });
    const lot = await t.prisma.materialDossier.create({ data: { projectId, seq: 1, number: 'VL-0001', materialId: material.id, lotNumber: 'LO-01', wbsNodeId: capId } });
    const drawing = await t.prisma.drawing.create({ data: { projectId, number: 'HC-T3-01', title: 'Hoàn công bệ T3 (giả lập)', wbsNodeId: capId } });
    await t.prisma.drawingRevision.create({ data: { projectId, drawingId: drawing.id, seq: 1, label: 'HC1', kind: 'HOAN_CONG', status: 'DA_DUYET', approvedDate: at('2026-12-04') } });
    const diary = await t.prisma.siteDiary.create({ data: { projectId, date: at('2026-12-02'), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk-m314') } });
    await t.prisma.siteDiaryIncident.create({ data: { projectId, diaryId: diary.id, type: 'CHAT_LUONG', severity: 'TRUNG_BINH', description: 'Phát hiện rỗ mặt bệ (giả lập)', wbsNodeId: capId } });
    ids = { hold: hold.id, check: check.id, sent: sent.id, t4: t4.id, test: test.id, ncr: ncr.id, ncrIssue: ncr.tonTaiId, record: record.id, lot: lot.id, drawing: drawing.id, diary: diary.id };
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('TC M31 số 7 — hồ sơ hạng mục gom đúng các nhóm (kể cả hạng mục con), bỏ nháp và mẫu đã hủy, có đường dẫn về bản ghi gốc và cờ', async () => {
    const d = (await call('get', officer, `/du-an/${projectId}/chat-luong/ho-so/${pierId}`, undefined, 200)) as Dossier;
    expect(d.dem).toEqual({ KE_HOACH: 2, DIEM_DUNG: 1, PHIEU_KIEM_TRA: 1, THI_NGHIEM: 1, NCR: 1, BIEN_BAN_NGHIEM_THU: 1, HO_SO_VAT_LIEU: 1, BAN_VE_HOAN_CONG: 1, NHAT_KY: 1 });
    expect(d.co).toEqual({ conThieuTheoKeHoach: 1, diemDungChuaChapThuan: 1, ncrMo: 1, thiNghiemChoKetQua: 1 });
    const rows = d.nhom.flatMap((g) => g.dong);
    const of = (nhom: string) => rows.find((r) => r.nhom === nhom)!;
    expect(of('PHIEU_KIEM_TRA')).toMatchObject({ id: ids.sent, so: 'KTCL-0001', lienKet: `du-an/${projectId}/chat-luong/kiem-tra/${ids.sent}` });
    expect(of('THI_NGHIEM')).toMatchObject({ id: ids.test, lienKet: `du-an/${projectId}/chat-luong/thi-nghiem/${ids.test}` });
    expect(of('NCR')).toMatchObject({ id: ids.ncr, lienKet: `du-an/${projectId}/chat-luong/ncr/${ids.ncr}` });
    expect(of('BIEN_BAN_NGHIEM_THU')).toMatchObject({ id: ids.record, lienKet: `nghiem-thu/${ids.record}` });
    expect(of('HO_SO_VAT_LIEU').id).toBe(ids.lot);
    expect(of('BAN_VE_HOAN_CONG').id).toBe(ids.drawing);
    expect(of('NHAT_KY')).toMatchObject({ id: ids.diary, lienKet: `nhat-ky/${ids.diary}` });
    expect(rows.find((r) => r.id === ids.check)).toMatchObject({ nhom: 'KE_HOACH', conThieu: 1 });
    expect(rows.some((r) => r.id === ids.t4)).toBe(false);
    // Hạng mục T4 chỉ có phiếu của nó.
    const t4 = (await call('get', officer, `/du-an/${projectId}/chat-luong/ho-so/${otherPierId}`, undefined, 200)) as Dossier;
    expect(t4.nhom.flatMap((g) => g.dong).map((r) => r.id)).toEqual([ids.t4]);
  });

  it('TC M31 số 7 — cây hạng mục có số đếm theo hạng mục (gộp con cháu); quyền xem: CHAT_LUONG_XEM ở dự án, tài khoản ngoài bị chặn', async () => {
    const tree = (await call('get', accountant, `/du-an/${projectId}/chat-luong/ho-so`, undefined, 200)) as { hangMuc: { id: string; dem: Record<string, number>; co: Record<string, number> }[]; tong: { dem: Record<string, number> } };
    const node = (id: string) => tree.hangMuc.find((h) => h.id === id)!;
    expect(node(pierId).dem.PHIEU_KIEM_TRA).toBe(1);
    expect(node(capId).dem).toEqual(node(pierId).dem);
    expect(node(otherPierId).dem.PHIEU_KIEM_TRA).toBe(1);
    expect(node(otherPierId).co.ncrMo).toBe(0);
    expect(tree.tong.dem.PHIEU_KIEM_TRA).toBe(2);
    await call('get', outsider, `/du-an/${projectId}/chat-luong/ho-so`, undefined, 403);
    await call('get', outsider, `/du-an/${projectId}/chat-luong/ho-so/${pierId}`, undefined, 403);
    await call('get', tvgs, `/du-an/${projectId}/chat-luong/ho-so/${pierId}`, undefined, 403);
    await call('get', officer, `/du-an/${projectId}/chat-luong/ho-so/${foreignWbsId}`, undefined, 404);
    await call('get', officer, `/du-an/${projectId}/chat-luong/ho-so/khong-phai-ma`, undefined, 404);
  });

  it('TC M31 số 7 — tải gói: bảng kê + tệp theo hạng mục/nhóm, chỉ bản ghi của hạng mục người tải xem được, tệp hỏng không vào gói, ghi AccessLog', async () => {
    await download(`/du-an/${projectId}/chat-luong/ho-so/goi`, officer, 400);
    await download(`/du-an/${projectId}/chat-luong/ho-so/goi?hangMucIds=khong-phai-ma`, officer, 400);
    await download(`/du-an/${projectId}/chat-luong/ho-so/goi?hangMucIds=${foreignWbsId}`, officer, 404);
    const logsBefore = await t.prisma.accessLog.count({ where: { category: 'HO_SO_CHAT_LUONG' } });
    await download(`/du-an/${projectId}/chat-luong/ho-so/goi?hangMucIds=${pierId}`, outsider, 403);
    expect(await t.prisma.accessLog.count({ where: { category: 'HO_SO_CHAT_LUONG' } })).toBe(logsBefore);

    const zip = await JSZip.loadAsync(await download(`/du-an/${projectId}/chat-luong/ho-so/goi?hangMucIds=${pierId}`, accountant));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir);
    const base = 'T3 Trụ T3 (giả lập)';
    expect(names).toEqual(expect.arrayContaining([
      'BANG-KE.xlsx', 'TEP-LOI.txt',
      `${base}/02 Chap thuan diem dung/Nghiệm thu cốt thép bệ trước khi đổ bê tông — Bệ T3 đợt 1/bang-chung-diem-dung.pdf`,
      `${base}/03 Phieu kiem tra/KTCL-0001/anh-kiem-tra-van-khuon.jpg`,
      `${base}/04 Thi nghiem/TN-0001/phieu-ket-qua-tn.pdf`,
      `${base}/06 Bien ban nghiem thu/BB-T3-01/bien-ban-nghiem-thu.pdf`,
    ]));
    expect(names.some((n) => n.includes('anh-tru-t4'))).toBe(false);
    expect(names.some((n) => n.endsWith('tep-hong.pdf'))).toBe(false);
    expect(await zip.file(`${base}/03 Phieu kiem tra/KTCL-0001/anh-kiem-tra-van-khuon.jpg`)!.async('nodebuffer')).toEqual(contents.get('anh-kiem-tra-van-khuon.jpg'));
    expect(await zip.file('TEP-LOI.txt')!.async('string')).toMatch(/tep-hong\.pdf/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await zip.file('BANG-KE.xlsx')!.async('nodebuffer')) as unknown as ArrayBuffer);
    const text = JSON.stringify(wb.worksheets[0]!.getSheetValues());
    for (const s of ['KTCL-0001', 'TN-0001', 'BB-T3-01', 'VL-0001', 'HC-T3-01', 'Phát hiện rỗ mặt bệ', 'KHÔNG CÓ TRONG GÓI']) expect(text).toContain(s);
    expect(text).not.toContain('KTCL-0002');
    expect(text).not.toContain('TN-0002');

    const log = await t.prisma.accessLog.findFirstOrThrow({ where: { category: 'HO_SO_CHAT_LUONG', userId: accountant.id }, orderBy: { at: 'desc' } });
    expect(log).toMatchObject({ kind: 'XUAT_NHAY_CAM', projectId });
    expect(log.detail).toMatchObject({ hangMucIds: [pierId], soTep: 4, soTepLoi: 1 });

    // Nhiều hạng mục một lần: mỗi hạng mục một thư mục.
    const both = await JSZip.loadAsync(await download(`/du-an/${projectId}/chat-luong/ho-so/goi?hangMucIds=${pierId},${otherPierId}`, officer));
    expect(Object.keys(both.files).some((n) => n.startsWith('T4 Trụ T4 (giả lập)/03 Phieu kiem tra/KTCL-0003/anh-tru-t4.jpg'))).toBe(true);
  });

  it('TC M31 số 7 — mục hồ sơ hoàn thành nguồn HO_SO_CHAT_LUONG gắn hạng mục nhận "có tài liệu" theo nhóm cấu hình; trạng thái DU vẫn do người ghi', async () => {
    const mk = (code: string, wbsNodeId: string) => t.prisma.completionItem.create({ data: { projectId, code, name: `Hồ sơ chất lượng ${code}`, autoSource: 'HO_SO_CHAT_LUONG', wbsNodeId, createdById: director.id } });
    const a = await mk('Q.T3', pierId);
    const b = await mk('Q.T4', otherPierId);
    const view = async () => {
      const tree = (await call('get', chief, `/du-an/${projectId}/ho-so-hoan-thanh`, undefined, 200)) as { muc: { id: string; trangThai: string; soTaiLieuTuGom: number }[] };
      return (id: string) => tree.muc.find((m) => m.id === id)!;
    };
    let item = await view();
    // Mặc định: điểm dừng, phiếu kiểm tra, thí nghiệm, NCR.
    expect(item(a.id)).toMatchObject({ trangThai: 'DANG_LAP', soTaiLieuTuGom: 4 });
    expect(item(b.id)).toMatchObject({ trangThai: 'DANG_LAP', soTaiLieuTuGom: 1 });
    // Đổi cấu hình: chỉ tính bản vẽ hoàn công → T3 có, T4 không.
    await call('put', director, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG, nhomHoSoHoanThanh: ['BAN_VE_HOAN_CONG'] }, 200);
    await call('put', director, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG, nhomHoSoHoanThanh: ['KHONG_CO'] }, 400);
    item = await view();
    expect(item(a.id)).toMatchObject({ trangThai: 'DANG_LAP', soTaiLieuTuGom: 1 });
    expect(item(b.id)).toMatchObject({ trangThai: 'CHUA_CO', soTaiLieuTuGom: 0 });
    // Gói hồ sơ hoàn thành có tệp của bản ghi chất lượng tự gom.
    await call('put', director, '/chat-luong/cau-hinh', { ...DEFAULT_QUALITY_CONFIG }, 200);
    const zip = await JSZip.loadAsync(await download(`/du-an/${projectId}/ho-so-hoan-thanh/goi`, chief));
    expect(Object.keys(zip.files).some((n) => n.endsWith('anh-kiem-tra-van-khuon.jpg'))).toBe(true);
  });

  it('nguồn việc Hôm nay: NCR tôi xử lý, NCR chờ tôi kiểm tra lại (không tự đóng, không lặp ở "Tồn tại chờ đóng"), thí nghiệm chờ kết quả', async () => {
    const tasks = async (user: TestUser) => ((await call('get', user, '/hom-nay', undefined, 200)) as { muc: Task[] }).muc;
    const handle = (await tasks(engineer)).find((m) => m.loai === 'NCR_XU_LY' && m.doiTuongId === ids.ncr);
    expect(handle).toMatchObject({ nhom: 'TOI_LAM', duongDan: `du-an/${projectId}/chat-luong/ncr/${ids.ncr}` });
    expect((await tasks(officer)).some((m) => m.loai === 'THI_NGHIEM' && m.doiTuongId === ids.test)).toBe(true);
    expect((await tasks(accountant)).some((m) => m.loai === 'THI_NGHIEM')).toBe(false);
    // Kỹ thuật phân tích, báo đã sửa → NCR rời việc của người xử lý, sang việc kiểm tra lại của người khác có quyền.
    await call('put', engineer, `/chat-luong/ncr/${ids.ncr}/phan-tich`, { nhomNguyenNhan: ['Tay nghề'], moTaNguyenNhan: 'Đầm chưa kỹ (giả lập)', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: 'Trát vữa không co ngót' }, 200);
    await t.prisma.attachment.create({ data: { projectId, entityType: 'SiteIssueFix', entityId: ids.ncrIssue, fileName: 'sau-sua.jpg', mimeType: 'image/jpeg', size: 10, sha256: uniq('sha'), storageKey: uniq('key'), uploadedById: engineer.id } });
    await call('post', engineer, `/ton-tai/${ids.ncrIssue}/da-sua`, { ghiChu: 'Đã sửa (giả lập)' }, 201);
    expect((await tasks(engineer)).some((m) => m.loai === 'NCR_XU_LY' && m.doiTuongId === ids.ncr)).toBe(false);
    const forDirector = await tasks(director);
    expect(forDirector.find((m) => m.loai === 'NCR_KIEM_TRA_LAI' && m.doiTuongId === ids.ncr)).toMatchObject({ nhom: 'TOI_DUYET' });
    expect(forDirector.some((m) => m.loai === 'TON_TAI' && m.doiTuongId === ids.ncrIssue)).toBe(false);
    // Người mở NCR không tự đóng nên không có việc kiểm tra lại.
    expect((await tasks(officer)).some((m) => m.loai === 'NCR_KIEM_TRA_LAI')).toBe(false);
  });
});

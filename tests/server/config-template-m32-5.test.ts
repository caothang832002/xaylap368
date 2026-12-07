// M32-5 (docs/67 mục 3.3, 3.3.1, 4.3, 5; mục 11 trả lời của 368 ngày 04/12/2026; kiểm thử bắt buộc M32 số 8 phần CHIEU_HOP_DONG, số 9, 10,
// 11, 17 phần cấu hình mẫu): bộ cấu hình mẫu — lược đồ, tệp mau-368.json, xem trước không ghi gì, nạp tạo bảng hạn mức NHAP, không ghi đè,
// nạp lần hai, nhật ký nạp; điều kiện bậc CHIEU_HOP_DONG; quy ước mã công trình. Dữ liệu đều là giả lập.
// Lưu ý chạy song song: bài này KHÔNG duyệt bảng mẫu (bảng HIEU_LUC sẽ đổi cách duyệt của các tệp kiểm thử khác) — chọn bậc của bảng nháp
// kiểm bằng xem trước có `bangHanMucId`; quy ước mã công trình chỉ đặt biểu thức không ảnh hưởng mã của tệp khác, xong thì trả về mặc định.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conditionMatches, policyProblems, selectTier, type DocValues, type LevelSpec, type TierSpec } from '../../app/server/src/approvals/approval-calc.js';
import { DEFAULT_TIERS } from '../../app/server/src/approvals/approval-doc-types.js';
import { tiersFrom } from '../../app/server/src/approvals/approval-policies.controller.js';
import { planTemplate } from '../../app/server/src/config-templates/config-templates.controller.js';
import { compilePattern, ProjectCodeConventionInput, projectCodeConventionOf, projectCodeWarning } from '../../app/server/src/config-templates/project-code.js';
import { loadTemplates, parseTemplate, partsOf, TEMPLATE_DIR, type ConfigTemplateData } from '../../app/server/src/config-templates/template-schema.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const values = (extra: Partial<DocValues>): DocValues => ({ amount: 1n, contractValue: null, days: null, fundingSource: null, unitId: null, ...extra });
const tpl368 = (): ConfigTemplateData => loadTemplates().find((t) => t.ma === '368')!;
const tiersOf = (t: ConfigTemplateData, loai: string): TierSpec[] => tiersFrom(t.hanMuc!.find((p) => p.loai === loai)!.bac);

describe('M32-5: tệp mẫu 368 và hàm thuần', () => {
  it('mau-368.json hợp lệ, đủ năm phần, nguồn ghi rõ, không có thuế vãng lai, không dùng chỉ huy trưởng (mục 11 điểm 1, 2)', () => {
    const t = tpl368();
    expect(t).toBeTruthy();
    expect(partsOf(t)).toEqual(['TO_CHUC', 'HAN_MUC', 'MA_CONG_TRINH', 'VAT_TU', 'BAO_CAO']);
    expect(t.nguon).toContain('docs/66');
    expect(t.nguon).toContain('chưa có quyết định ban hành');
    const raw = readFileSync(join(TEMPLATE_DIR, 'mau-368.json'), 'utf8');
    expect(raw).not.toContain('THUE_VANG_LAI');
    expect(raw).not.toContain('CHI_HUY_TRUONG');
    expect(t.hanMuc!.map((p) => p.loai).sort()).toEqual(['DE_NGHI_CHI', 'DE_NGHI_HOAN_UNG', 'DE_XUAT_VAT_TU', 'DON_MUA', 'HOA_DON_NCC_TRA', 'KY_THANH_TOAN']);
    for (const p of t.hanMuc!) expect(policyProblems(tiersFrom(p.bac)), p.loai).toEqual([]);
  });

  it('cây tổ chức mẫu: hai khu vực, đội 01–05 thuộc miền Nam, 06–10 thuộc miền Bắc (mục 11 điểm 7)', () => {
    const units = tpl368().toChuc!;
    expect(units.filter((u) => u.loai === 'KHU_VUC')).toHaveLength(2);
    const teams = units.filter((u) => u.loai === 'DOI_THI_CONG');
    expect(teams).toHaveLength(10);
    expect(teams.slice(0, 5).every((u) => u.maCha === 'BDH-NAM')).toBe(true);
    expect(teams.slice(5).every((u) => u.maCha === 'BDH-BAC')).toBe(true);
  });

  it('bài 9 (hàm thuần): đơn mua tính cả mức — 10.000.000 → Đội, 10.000.001 → BĐH, 20.000.000 → BĐH, 20.000.001 → bậc 3 có PGĐ KV ∥ PTC', () => {
    const t = tpl368();
    const tiers = tiersOf(t, 'DON_MUA');
    const pick = (amount: bigint) => selectTier(tiers, values({ amount }))!;
    // M32-15 (docs/67 mục 11 điểm 3): bậc 1 là "đội tự quyết" — đội trưởng của dự án lập thì tự quyết; người khác lập đi bậc 2 (BĐH).
    const pickTeam = (amount: bigint) => selectTier(tiers, values({ amount, tuQuyet: true }))!;
    expect(pickTeam(9_999_999n)).toMatchObject({ bac: 1, kieu: 'TU_QUYET', cap: [] });
    expect(pickTeam(10_000_000n).bac).toBe(1);
    expect(pickTeam(10_000_001n).bac).toBe(2);
    expect(pick(10_000_000n).bac).toBe(2);
    expect(pick(10_000_000n).cap[0]!.vaiTro).toEqual(['BAN_DIEU_HANH_KV']);
    expect(pick(10_000_001n).bac).toBe(2);
    expect(pick(10_000_001n).cap[0]!.vaiTro).toEqual(['BAN_DIEU_HANH_KV']);
    expect(pick(20_000_000n).bac).toBe(2);
    const top = pick(20_000_001n);
    expect(top.bac).toBe(3);
    expect(top.cap.map((c) => (c.nhanh ? c.nhanh.map((b) => b.ma).join('∥') : c.vaiTro.join('|')))).toEqual(['BAN_DIEU_HANH_KV', 'PHONG_TONG_HOP', 'PGD_KV∥PTC', 'PHO_GIAM_DOC_THUONG_TRUC|BAN_GIAM_DOC']);
    // Bước cuối = PGĐ thường trực HOẶC Giám đốc, một người là đủ (mục 11 điểm 5).
    expect(top.cap[3]).toMatchObject({ cach: 'MOT_NGUOI', phamVi: 'TOAN_CONG_TY' });
    // Nhánh PTC kiểm tạm ứng, có liên kết số liệu dư tạm ứng.
    expect(top.cap[2]!.nhanh![1]!.viecKiem.find((v) => v.lienKet === 'TAM_UNG_HOP_DONG')).toBeTruthy();
    const chi = tiersOf(t, 'DE_NGHI_CHI');
    expect(selectTier(chi, values({ amount: 5_000_000n, tuQuyet: true }))!.bac).toBe(1);
    expect(selectTier(chi, values({ amount: 5_000_001n, tuQuyet: true }))!.bac).toBe(2);
    expect(selectTier(chi, values({ amount: 5_000_000n }))!.bac).toBe(2);
  });

  it('bài 8 (CHIEU_HOP_DONG): kỳ nhận thầu đi QC-04 (không có PGĐ thường trực), kỳ giao thầu đi QC-05; điều kiện rỗng bị từ chối', () => {
    expect(conditionMatches({ loai: 'CHIEU_HOP_DONG', thuoc: ['NHAN_THAU'] }, values({ direction: 'NHAN_THAU' }))).toBe(true);
    expect(conditionMatches({ loai: 'CHIEU_HOP_DONG', thuoc: ['NHAN_THAU'] }, values({ direction: 'GIAO_THAU' }))).toBe(false);
    expect(conditionMatches({ loai: 'CHIEU_HOP_DONG', thuoc: ['NHAN_THAU'] }, values({}))).toBe(false);
    const tiers = tiersOf(tpl368(), 'KY_THANH_TOAN');
    const nhan = selectTier(tiers, values({ direction: 'NHAN_THAU' }))!;
    expect(nhan.bac).toBe(1);
    expect(nhan.cap).toHaveLength(2);
    expect(nhan.cap.every((c) => (c.nhanh?.length ?? 0) === 2)).toBe(true);
    expect(JSON.stringify(nhan)).not.toContain('PHO_GIAM_DOC_THUONG_TRUC');
    const giao = selectTier(tiers, values({ direction: 'GIAO_THAU' }))!;
    expect(giao.bac).toBe(2);
    expect(giao.cap.at(-1)!.vaiTro).toContain('PHO_GIAM_DOC_THUONG_TRUC');
    const level: LevelSpec = { cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 };
    expect(policyProblems([{ bac: 1, dieuKien: [{ loai: 'CHIEU_HOP_DONG', thuoc: [] }], cap: [level] }, { bac: 2, dieuKien: [], cap: [level] }])).toContain('Bậc 1: điều kiện chiều hợp đồng phải chọn ít nhất một giá trị.');
  });

  it('bài 10: không viết cứng — bảng mặc định không có vai trò mới; mã nguồn không có số 10.000.000, 20.000.000, 5.000.000 của hạn mức', () => {
    const newRoles = ['PHO_GIAM_DOC_KHU_VUC', 'PHO_GIAM_DOC_THUONG_TRUC', 'BAN_DIEU_HANH_KV', 'PHONG_TONG_HOP', 'DOI_TRUONG'];
    const json = JSON.stringify(DEFAULT_TIERS);
    for (const r of newRoles) expect(json).not.toContain(r);
    const root = join(TEMPLATE_DIR, '../src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) {
          if (f !== 'generated') walk(p);
        } else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(root);
    // Hai chỗ không liên quan đến hạn mức duyệt (giới hạn số ký tự trích văn bản, giới hạn đếm sự kiện camera).
    const allowed = new Set(['doc-store/text-extract/extractors.ts:MAX_FILE_CHARS', 'camera/camera-event-schema.ts:suKienDangCho']);
    const re = /(^|[^0-9_.])(10[._]?000[._]?000|20[._]?000[._]?000|5[._]?000[._]?000)n?(?![0-9_])/;
    const hits: string[] = [];
    for (const f of files) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (!re.test(line)) return;
        const rel = relative(root, f).replaceAll('\\', '/');
        if ([...allowed].some((a) => a.startsWith(`${rel}:`) && line.includes(a.split(':')[1]!))) return;
        hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('bài 11 (hàm thuần): quy ước mã công trình — so trọn mã, câu cảnh báo, biểu thức sai và ví dụ sai bị từ chối', () => {
    const conv = projectCodeConventionOf(tpl368().maCongTrinh);
    expect(projectCodeWarning(conv, 'GXL01')).toBeNull();
    expect(projectCodeWarning(conv, 'XGL01')).toContain('Mã không theo quy ước: bắt đầu bằng chữ G');
    expect(projectCodeWarning(conv, 'XGL01')).toContain('ví dụ GXL01');
    expect(projectCodeWarning(conv, 'G')).not.toBeNull(); // tổng 2–20 ký tự
    expect(projectCodeWarning(projectCodeConventionOf(undefined), 'bất kỳ')).toBeNull();
    expect(compilePattern('G[')).toBeNull();
    expect(ProjectCodeConventionInput.safeParse({ mauRegex: 'G[' }).success).toBe(false);
    expect(ProjectCodeConventionInput.safeParse({ mauRegex: 'G.*', viDu: 'X1' }).success).toBe(false);
    expect(ProjectCodeConventionInput.safeParse({ mauRegex: 'a'.repeat(201) }).success).toBe(false);
    expect(ProjectCodeConventionInput.safeParse({ batBuoc: true }).success).toBe(false);
    // Cấu hình hỏng đã lưu thì coi như không kiểm (không chặn lập dự án).
    expect(projectCodeConventionOf({ mauRegex: 'G[' }).mauRegex).toBeNull();
  });

  it('lược đồ mẫu: mã đơn vị trùng, hai bảng cùng loại, vai trò lạ bị từ chối', () => {
    const base = { ma: 'X', ten: 'Mẫu giả lập', phienBan: '1', nguon: 'Giả lập' };
    expect(() => parseTemplate({ ...base, toChuc: [{ ma: 'A', ten: 'A', loai: 'PHONG' }, { ma: 'A', ten: 'B', loai: 'PHONG' }] })).toThrow(/bị trùng/);
    const policy = { loai: 'DON_MUA', bac: [{ dieuKien: [], cap: [{ vaiTro: ['BAN_GIAM_DOC'] }] }] };
    expect(() => parseTemplate({ ...base, hanMuc: [policy, policy] })).toThrow(/hai bảng/);
    expect(() => parseTemplate({ ...base, hanMuc: [{ loai: 'DON_MUA', bac: [{ dieuKien: [], cap: [{ vaiTro: ['GIAM_DOC_LA'] }] }] }] })).toThrow();
    expect(() => parseTemplate({ ...base, truongLa: 1 })).toThrow();
  });
});

describe.skipIf(!hasDatabase)('M32-5: xem trước, nạp bộ cấu hình mẫu (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let board: TestUser;
  let plain: TestUser;
  let outsider: TestUser;
  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  type Item = { phan: string; ma: string; viec: string; lyDo: string | null };
  type Result = { phan: string; ma: string; ketQua: string };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    plain = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const ext = await t.prisma.user.create({ data: { username: uniq('ngoai'), fullName: 'Tư vấn giả lập', passwordHash: 'x', external: true } });
    outsider = { id: ext.id, token: issueToken(ext.id) };
    // Cấu hình mã công trình đã có giá trị khác (biểu thức khớp mọi mã: không ảnh hưởng tệp kiểm thử khác) — nạp không được ghi đè.
    await t.prisma.appSetting.upsert({ where: { key: 'maCongTrinh' }, create: { key: 'maCongTrinh', value: { batBuoc: false, mauRegex: '.*', moTa: 'mọi mã (giả lập)', viDu: '' } }, update: { value: { batBuoc: false, mauRegex: '.*', moTa: 'mọi mã (giả lập)', viDu: '' } } });
    await t.prisma.appSetting.deleteMany({ where: { key: 'nhomVatTuKyThuat' } });
    // Vật tư thép của mẫu tạo sẵn với tên lạ: nạp phải bỏ qua theo mã; đồng thời không thêm vật tư tên "Thép D16" vào CSDL dùng chung
    // (tệp kiểm thử đọc phiếu M22-9 ghép vật tư theo tên, theo mã nằm trong tên hàng).
    for (const s of tpl368().vatTu!.thepTheoDuongKinh) {
      await t.prisma.material.upsert({ where: { code: s.ma }, create: { code: s.ma, name: `Vật tư giả lập M32-5 ${uniq('X')}`, unit: 'kg' }, update: {} });
    }
  });

  afterAll(async () => {
    await t?.prisma.appSetting.deleteMany({ where: { key: 'maCongTrinh' } });
    await t?.close();
  });

  it('bài 17: tài khoản ngoài và người không có quyền không gọi được API cấu hình mẫu', async () => {
    await call('get', outsider, '/cau-hinh-mau', undefined, 403);
    await call('post', outsider, '/cau-hinh-mau/368/xem-truoc', {}, 403);
    await call('post', plain, '/cau-hinh-mau/368/nap', {}, 403);
    await call('get', plain, '/cau-hinh/ma-cong-trinh', undefined, 403);
    await call('post', admin, '/cau-hinh-mau/khong-co/xem-truoc', {}, 404);
    const list = (await call('get', admin, '/cau-hinh-mau', undefined, 200)) as { ma: string; loiNhac: string }[];
    expect(list.find((x) => x.ma === '368')?.loiNhac).toContain('bản nháp');
  });

  it('bài 9: xem trước không ghi gì', async () => {
    // Chỉ đếm dữ liệu của người nạp này và mã của mẫu (các tệp kiểm thử khác chạy song song trên cùng CSDL).
    const unitCodes = tpl368().toChuc!.map((u) => u.ma);
    const count = async () => [
      await t.prisma.approvalPolicy.count({ where: { createdById: admin.id } }),
      await t.prisma.orgUnit.count({ where: { code: { in: unitCodes } } }),
      await t.prisma.configTemplateLoad.count({ where: { loadedById: admin.id } }),
      await t.prisma.material.count({ where: { code: { startsWith: 'VT-THEP-D' } } }),
      JSON.stringify((await t.prisma.appSetting.findMany({ where: { key: { in: ['maCongTrinh', 'nhomVatTuKyThuat', 'baoCao'] } }, orderBy: { key: 'asc' } })).map((r) => r.value)),
    ];
    const before = await count();
    const res = await call('post', admin, '/cau-hinh-mau/368/xem-truoc', {}, 201);
    expect(await count()).toEqual(before);
    const items = res.viec as Item[];
    expect(items.filter((i) => i.phan === 'HAN_MUC')).toHaveLength(6);
    expect(items.find((i) => i.phan === 'MA_CONG_TRINH')?.viec).toBe('CAN_GHI_DE');
    await call('post', admin, '/cau-hinh-mau/368/xem-truoc', { phan: ['KHONG_CO'] }, 400);
  });

  it('bài 9: nạp tạo bảng hạn mức NHAP, không ghi đè cấu hình đã có, người nạp không duyệt được; nạp lần hai tạo phiên bản nháp mới', async () => {
    const first = await call('post', admin, '/cau-hinh-mau/368/nap', {}, 201);
    const ids = first.bangHanMucNhap as string[];
    expect(ids).toHaveLength(6);
    const policies = await t.prisma.approvalPolicy.findMany({ where: { id: { in: ids } } });
    expect(policies.every((p) => p.status === 'NHAP' && p.createdById === admin.id)).toBe(true);
    const results = first.ketQua as Result[];
    expect(results.find((r) => r.phan === 'MA_CONG_TRINH')?.ketQua).toBe('BO_QUA_DA_CO');
    expect((await t.prisma.appSetting.findUnique({ where: { key: 'maCongTrinh' } }))?.value).toMatchObject({ mauRegex: '.*' });
    expect(results.find((r) => r.ma === 'nhomVatTuKyThuat')?.ketQua).toBe('DA_TAO');
    // Đơn vị: đã có thì bỏ qua; có thì gắn đúng cây (đội 06 thuộc BĐH miền Bắc).
    const d06 = await t.prisma.orgUnit.findUnique({ where: { code: 'DOI06' }, include: { parent: true } });
    expect(d06?.parent?.code).toBe('BDH-BAC');
    expect(results.filter((r) => r.ma.startsWith('VT-THEP-D')).map((r) => r.ketQua)).toEqual(Array(10).fill('BO_QUA_DA_CO'));
    // Vật tư chưa có mã thì tạo (kiểm bằng lập kế hoạch với mẫu giả lập, không ghi).
    const code = uniq('THEP-GL');
    const fake = parseTemplate({ ma: 'GL', ten: 'Mẫu giả lập', phienBan: '1', nguon: 'Giả lập', vatTu: { thepTheoDuongKinh: [{ ma: code, ten: 'Thép giả lập', donVi: 'kg', duongKinh: 10 }] } });
    expect((await planTemplate(t.prisma, fake, ['VAT_TU'], false)).find((i) => i.ma === code)).toMatchObject({ viec: 'TAO', moi: { nhom: 'Thép', duongKinh: 10 } });
    // Bố cục báo cáo: báo cáo chưa có trong phần mềm thì bỏ qua, không lỗi.
    // M32-9: báo cáo đã có thì tạo bố cục, hoặc bỏ qua nếu bố cục đã được bài khác nạp trước trên cùng CSDL (không ghi đè) — không phụ thuộc thứ tự chạy.
    for (const r of results.filter((x) => x.phan === 'BAO_CAO')) expect(findReport(r.ma) ? ['DA_TAO', 'BO_QUA_DA_CO'] : ['BO_QUA_DA_CO']).toContain(r.ketQua);
    expect(results.some((r) => r.ketQua === 'LOI')).toBe(false);

    // Người nạp không tự duyệt bảng mình nạp; người khác có HAN_MUC_DUYET xử lý như mọi bảng M14 (ở đây trả lại để không đổi cách duyệt chung).
    const don = policies.find((p) => p.docType === 'DON_MUA')!;
    await call('post', admin, `/han-muc/${don.id}/trinh`, {}, 201);
    await call('post', admin, `/han-muc/${don.id}/duyet`, {}, 403);
    await call('post', board, `/han-muc/${don.id}/tra-lai`, { lyDo: 'Kiểm thử giả lập' }, 201);

    // Chọn bậc của bảng nháp QC-02: tính cả mức 10 triệu, 20 triệu; bậc 3 có cấp song song PGĐ KV ∥ PTC.
    const tierOf = async (soTien: string) => call('post', admin, '/han-muc/xem-truoc', { loai: 'DON_MUA', soTien, bangHanMucId: don.id }, 201);
    // M32-15: bậc 1 là "đội tự quyết" — xem trước không ghi người lập là đội trưởng thì 10 triệu đi bậc 2 (BĐH), kiểu bậc ghi rõ.
    expect(await tierOf('10000000')).toMatchObject({ bac: 2, kieu: 'THUONG' });
    expect((await tierOf('10000001')).bac).toBe(2);
    const top = await tierOf('20000001');
    expect(top.bac).toBe(3);
    expect(top.cap[2].nhanh.map((b: { ma: string }) => b.ma)).toEqual(['PGD_KV', 'PTC']);

    // Nạp lần hai: cảnh báo đã nạp, đơn vị và vật tư bỏ qua, thêm phiên bản nháp mới (không trùng).
    const preview = await call('post', admin, '/cau-hinh-mau/368/xem-truoc', { phan: ['TO_CHUC', 'HAN_MUC', 'VAT_TU'] }, 201);
    expect(preview.canhBao).toContain('đã nạp lúc');
    expect((preview.viec as Item[]).filter((i) => i.phan === 'TO_CHUC').every((i) => i.viec === 'BO_QUA_DA_CO')).toBe(true);
    const second = await call('post', admin, '/cau-hinh-mau/368/nap', { phan: ['HAN_MUC', 'VAT_TU'] }, 201);
    expect(second.canhBao).toContain('đã nạp lúc');
    const again = await t.prisma.approvalPolicy.findMany({ where: { id: { in: second.bangHanMucNhap as string[] } } });
    const newDon = again.find((p) => p.docType === 'DON_MUA')!;
    expect(newDon.version).toBeGreaterThan(don.version);
    expect(newDon.status).toBe('NHAP');
    expect((second.ketQua as Result[]).filter((r) => r.ma.startsWith('VT-THEP-D')).every((r) => r.ketQua === 'BO_QUA_DA_CO')).toBe(true);
    expect((second.ketQua as Result[]).find((r) => r.ma === 'nhomVatTuKyThuat')?.ketQua).toBe('BO_QUA_DA_CO');
  });

  it('bài 9: cấu hình khác mẫu chỉ ghi khi chọn ghi đè, có AuditLog giá trị cũ; nhật ký nạp chỉ thêm', async () => {
    await t.prisma.appSetting.update({ where: { key: 'nhomVatTuKyThuat' }, data: { value: { nhom: ['Nhóm giả lập'] } } });
    const keep = await call('post', admin, '/cau-hinh-mau/368/nap', { phan: ['VAT_TU'] }, 201);
    expect((keep.ketQua as Result[]).find((r) => r.ma === 'nhomVatTuKyThuat')?.ketQua).toBe('BO_QUA_DA_CO');
    expect((await t.prisma.appSetting.findUnique({ where: { key: 'nhomVatTuKyThuat' } }))?.value).toEqual({ nhom: ['Nhóm giả lập'] });
    const over = await call('post', admin, '/cau-hinh-mau/368/nap', { phan: ['VAT_TU'], ghiDe: true }, 201);
    expect((over.ketQua as Result[]).find((r) => r.ma === 'nhomVatTuKyThuat')?.ketQua).toBe('GHI_DE');
    expect(((await t.prisma.appSetting.findUnique({ where: { key: 'nhomVatTuKyThuat' } }))?.value as { nhom: string[] }).nhom).toContain('Cáp dự ứng lực');
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: 'nhomVatTuKyThuat' }, orderBy: { at: 'desc' } });
    expect(audit?.before).toEqual(['Nhóm giả lập']);
    const history = (await call('get', admin, '/cau-hinh-mau-lich-su', undefined, 200)) as { id: string; ghiDe: boolean; mau: string }[];
    expect(history[0]).toMatchObject({ id: over.id, ghiDe: true, mau: '368' });
    await expect(t.prisma.configTemplateLoad.update({ where: { id: over.id }, data: { overwrite: false } })).rejects.toThrow();
    await expect(t.prisma.configTemplateLoad.delete({ where: { id: over.id } })).rejects.toThrow();
  });

  it('bài 11: mã công trình — chỉ cảnh báo thì lưu được kèm cảnh báo; bắt buộc thì 400; biểu thức sai không lưu được cấu hình', async () => {
    await call('put', admin, '/cau-hinh/ma-cong-trinh', { mauRegex: 'G[', moTa: 'sai' }, 400);
    await call('put', plain, '/cau-hinh/ma-cong-trinh', { mauRegex: '.*' }, 403);
    // Biểu thức chỉ loại mã bắt đầu bằng KHONGHOPLE — mã của tệp kiểm thử khác vẫn khớp.
    await call('put', admin, '/cau-hinh/ma-cong-trinh', { batBuoc: false, mauRegex: '(?!KHONGHOPLE).*', moTa: 'không bắt đầu bằng KHONGHOPLE (giả lập)', viDu: 'DA01' }, 200);
    const warn = await call('post', admin, '/du-an', { ma: uniq('KHONGHOPLE'), ten: 'Dự án giả lập mã sai quy ước' }, 201);
    expect(warn.canhBaoMa).toContain('Mã không theo quy ước: không bắt đầu bằng KHONGHOPLE');
    const ok = await call('post', admin, '/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập mã đúng' }, 201);
    expect(ok.canhBaoMa).toBeNull();
    const listed = await call('get', admin, '/cau-hinh/ma-cong-trinh', undefined, 200);
    expect(listed.duAnChuaTheoQuyUoc.map((p: { id: string }) => p.id)).toContain(warn.id);
    await call('put', admin, '/cau-hinh/ma-cong-trinh', { batBuoc: true, mauRegex: '(?!KHONGHOPLE).*', moTa: 'không bắt đầu bằng KHONGHOPLE (giả lập)', viDu: 'DA01' }, 200);
    const res = await api(t.app, admin).post('/du-an', { ma: uniq('KHONGHOPLE'), ten: 'Dự án giả lập bị chặn' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('Mã không theo quy ước');
    await call('put', admin, '/cau-hinh/ma-cong-trinh', { batBuoc: false, mauRegex: '.*', moTa: 'mọi mã (giả lập)' }, 200);
  });
});

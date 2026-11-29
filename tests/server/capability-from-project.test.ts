// M17-1b (docs/51 mục M17.3 "dự án trong phần mềm", M17.4 gạch thứ hai; BID-04; PL-42 — đề xuất, CHUA-DOI-CHIEU): gợi ý "đưa vào kho" từ hợp
// đồng nhận thầu đã có biên bản nghiệm thu hoàn thành đã ký (M3), số liệu điền sẵn; công trình gắn dự án lấy giá trị hợp đồng, phần 368, năm
// từ M1, M3 (không gõ lại). Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CAPABILITY_CONFIG } from '../../app/server/src/bidding/capability-calc.js';
import { deriveReferenceFacts, effectiveCompletionRecords, matchWorkType, type CompletionRecordLike, type ContractFactsInput } from '../../app/server/src/bidding/capability-from-project.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const TY = 1_000_000_000n;

describe('M17-1b: hàm thuần lấy số liệu công trình từ hợp đồng và nghiệm thu', () => {
  const rec = (id: string, extra: Partial<CompletionRecordLike> = {}): CompletionRecordLike => ({ id, type: 'HOAN_THANH', status: 'DA_KY', conclusion: 'DAT', date: d('2024-06-20'), previousVersionId: null, cancelledAt: null, ...extra });
  const base: ContractFactsInput = {
    contractValue: 150n * TY,
    members: [],
    partyBIsInternal: true,
    partyAId: 'cdt',
    projectInvestorId: 'cdt',
    signedDate: d('2020-12-15'),
    effectiveDate: d('2021-01-05'),
    startMilestone: null,
    records: [],
  };

  it('M17.4: chỉ biên bản hoàn thành đã ký, đạt / đạt có điều kiện, chưa hủy, không bị phiên bản mới đã ký thay thế mới là căn cứ hoàn thành', () => {
    const records = [
      rec('nhap', { status: 'NHAP' }),
      rec('khong-dat', { conclusion: 'KHONG_DAT' }),
      rec('noi-bo', { type: 'NOI_BO' }),
      rec('huy', { cancelledAt: d('2024-07-01') }),
      rec('v1', { date: d('2024-05-10') }),
      rec('v2', { previousVersionId: 'v1', date: d('2024-05-12'), conclusion: 'DAT_CO_DIEU_KIEN' }),
    ];
    expect(effectiveCompletionRecords(records).map((r) => r.id)).toEqual(['v2']);
    // Phiên bản mới còn nháp thì bản đã ký trước vẫn là căn cứ.
    expect(effectiveCompletionRecords([rec('v1'), rec('v2', { previousVersionId: 'v1', status: 'NHAP' })]).map((r) => r.id)).toEqual(['v1']);
  });

  it('M17.3: giá trị, phần 368 (liên danh chỉ cộng thành viên 368), năm khởi công theo mốc rồi ngày hiệu lực, năm hoàn thành, tình trạng, vai trò gợi ý', () => {
    const noDone = deriveReferenceFacts({ ...base, records: [rec('a', { status: 'CHO_KY' })] });
    expect(noDone).toMatchObject({ giaTriHopDong: 150n * TY, giaTriPhan368: 150n * TY, namKhoiCong: 2021, namHoanThanh: null, tinhTrang: 'DANG_THI_CONG', vaiTro: 'THAU_CHINH', bienBanHoanThanhId: null });
    const jv = deriveReferenceFacts({
      ...base,
      members: [{ id: 'm1', role: 'DUNG_DAU', value: 90n * TY, isInternal: true }, { id: 'm2', role: 'THANH_VIEN', value: 60n * TY, isInternal: false }],
      startMilestone: { baseDate: d('2021-02-01'), actualDate: d('2022-01-10') },
      records: [rec('cu', { date: d('2023-12-30') }), rec('moi', { date: d('2024-06-20') })],
    });
    expect(jv).toMatchObject({ giaTriPhan368: 90n * TY, namKhoiCong: 2022, namHoanThanh: 2024, tinhTrang: 'HOAN_THANH', vaiTro: 'THANH_VIEN_LIEN_DANH', bienBanHoanThanhId: 'moi' });
    expect(deriveReferenceFacts({ ...base, startMilestone: { baseDate: d('2021-02-01'), actualDate: null } }).namKhoiCong).toBe(2021);
    expect(deriveReferenceFacts({ ...base, effectiveDate: null }).namKhoiCong).toBe(2020);
    // Bên giao không phải chủ đầu tư của dự án → 368 là thầu phụ; bên nhận không phải pháp nhân 368, không liên danh → phần 368 bằng 0.
    expect(deriveReferenceFacts({ ...base, partyAId: 'tong-thau' }).vaiTro).toBe('THAU_PHU');
    expect(deriveReferenceFacts({ ...base, projectInvestorId: null, partyAId: 'x' }).vaiTro).toBe('THAU_CHINH');
    expect(deriveReferenceFacts({ ...base, partyBIsInternal: false }).giaTriPhan368).toBe(0n);
  });

  it('M17-1b: loại công trình của dự án (chữ tự do) khớp cấu hình theo mã hoặc tên, không khớp thì để người lập chọn', () => {
    expect(matchWorkType('Cầu', DEFAULT_CAPABILITY_CONFIG)).toBe('CAU');
    expect(matchWorkType(' nut_giao ', DEFAULT_CAPABILITY_CONFIG)).toBe('NUT_GIAO');
    expect(matchWorkType('Sân bay', DEFAULT_CAPABILITY_CONFIG)).toBeNull();
    expect(matchWorkType(null, DEFAULT_CAPABILITY_CONFIG)).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M17-1b: gợi ý đưa vào kho và số liệu từ M1, M3 qua API (PostgreSQL)', () => {
  let t: TestApp;
  let planning: TestUser;
  let contractsDept: TestUser;
  let author: TestUser;
  const ids: Record<string, string> = {};

  const record = async (key: string, contractKey: string, extra: { status?: 'NHAP' | 'CHO_KY' | 'DA_KY'; conclusion?: 'DAT' | 'KHONG_DAT'; date?: string } = {}) => {
    const r = await t.prisma.acceptanceRecord.create({
      data: { projectId: ids[`project-${contractKey}`], contractId: ids[contractKey], type: 'HOAN_THANH', number: uniq(`BB-HT-${key}`), date: d(extra.date ?? '2024-06-20'), status: extra.status ?? 'DA_KY', conclusion: extra.conclusion ?? 'DAT', authorId: author.id },
    });
    ids[key] = r.id;
    return r;
  };

  beforeAll(async () => {
    t = await createTestApp();
    planning = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    author = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: null }]);
    const investor = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Ban quản lý dự án giả lập M17-1b', roles: ['CHU_DAU_TU'] } });
    const self = await t.prisma.partner.create({ data: { code: uniq('368'), name: 'Pháp nhân 368 giả lập', roles: ['THANH_VIEN_LIEN_DANH'], isInternal: true } });
    const partner = await t.prisma.partner.create({ data: { code: uniq('LD'), name: 'Thành viên liên danh giả lập', roles: ['THANH_VIEN_LIEN_DANH'] } });
    // Dự án A: một hợp đồng nhận thầu liên danh, đã nghiệm thu hoàn thành. Dự án B: một hợp đồng chưa hoàn thành. Dự án C: hai hợp đồng.
    const project = async (key: string, workType: string) => {
      ids[key] = (await t.prisma.project.create({ data: { code: uniq('DA-NL'), name: `Cầu giả lập ${key}`, location: 'Tỉnh giả lập', workType, workGrade: 'I', investorId: investor.id } })).id;
    };
    await project('pA', 'Cầu');
    await project('pB', 'Sân bay');
    await project('pC', 'Đường');
    const contract = async (key: string, projectKey: string, value: bigint, partyB: string, signed: string) => {
      ids[key] = (await t.prisma.contract.create({ data: { projectId: ids[projectKey], direction: 'NHAN_THAU', number: uniq(`HD-${key}`), signedDate: d(signed), effectiveDate: d(signed), partyAId: investor.id, partyBId: partyB, value } })).id;
      ids[`project-${key}`] = ids[projectKey];
    };
    await contract('A', 'pA', 140n * TY, partner.id, '2020-11-20');
    await contract('B', 'pB', 80n * TY, self.id, '2023-03-01');
    await contract('C1', 'pC', 50n * TY, self.id, '2022-01-01');
    await contract('C2', 'pC', 60n * TY, self.id, '2022-02-01');
    // Hợp đồng A: phụ lục hiệu lực nâng giá lên 150 tỷ; liên danh 368 có 90 tỷ; mốc khởi công thực tế 2021; nghiệm thu hoàn thành ký 2024.
    await t.prisma.contractVersion.create({ data: { projectId: ids.pA, contractId: ids.A, seq: 1, kind: 'GOC', status: 'HIEU_LUC', effectiveDate: d('2020-11-20'), value: 140n * TY } });
    await t.prisma.contractVersion.create({ data: { projectId: ids.pA, contractId: ids.A, seq: 2, kind: 'PHU_LUC', status: 'HIEU_LUC', effectiveDate: d('2023-05-01'), value: 150n * TY } });
    await t.prisma.jvMember.create({ data: { projectId: ids.pA, contractId: ids.A, partnerId: self.id, role: 'DUNG_DAU', value: 90n * TY } });
    await t.prisma.jvMember.create({ data: { projectId: ids.pA, contractId: ids.A, partnerId: partner.id, role: 'THANH_VIEN', value: 60n * TY } });
    await t.prisma.contractMilestone.create({ data: { projectId: ids.pA, contractId: ids.A, code: 'KC', name: 'Khởi công', kind: 'KHOI_CONG', baseDate: d('2020-12-15'), actualDate: d('2021-03-01') } });
    await record('bbA-nhap', 'A', { status: 'NHAP', date: '2024-07-01' });
    await record('bbA', 'A');
    // Hợp đồng B: biên bản hoàn thành còn chờ ký; hợp đồng C1: biên bản hoàn thành đã ký nhưng không đạt.
    await record('bbB', 'B', { status: 'CHO_KY', date: '2025-09-10' });
    await record('bbC1', 'C1', { conclusion: 'KHONG_DAT' });
    contractsDept = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: ids.pA }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  const mineSuggestions = async (user: TestUser) => {
    const res = await api(t.app, user).get('/nang-luc/goi-y');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.filter((s: { hopDongId: string }) => [ids.A, ids.B, ids.C1, ids.C2].includes(s.hopDongId));
  };

  it('M17.4 (gạch thứ hai): gợi ý chỉ hợp đồng đã có biên bản nghiệm thu hoàn thành đã ký, đạt; số liệu điền sẵn từ M1, M3; người có NANG_LUC_SUA xác nhận đưa vào kho một lần', async () => {
    const list = await mineSuggestions(planning);
    expect(list.map((s: { hopDongId: string }) => s.hopDongId)).toEqual([ids.A]);
    expect(list[0]).toMatchObject({
      duAnId: ids.pA,
      bienBanHoanThanhId: ids.bbA,
      ngayNghiemThuHoanThanh: '2024-06-20',
      dienSan: {
        ten: 'Cầu giả lập pA',
        tenChuDauTu: 'Ban quản lý dự án giả lập M17-1b',
        loaiCongTrinh: 'CAU',
        capCongTrinh: 'I',
        diaDiem: 'Tỉnh giả lập',
        vaiTro: 'THANH_VIEN_LIEN_DANH',
        giaTriHopDong: (150n * TY).toString(),
        giaTriPhan368: (90n * TY).toString(),
        namKhoiCong: 2021,
        namHoanThanh: 2024,
        tinhTrang: 'HOAN_THANH',
      },
    });
    // Phòng hợp đồng (chỉ NANG_LUC_XEM) xem được gợi ý nhưng không xác nhận được.
    expect((await mineSuggestions(contractsDept)).length).toBe(1);
    const denied = await api(t.app, contractsDept).post(`/nang-luc/goi-y/${ids.A}/dua-vao-kho`, { ma: uniq('NL-A') });
    expect(denied.status).toBe(403);
    // Hợp đồng chưa có biên bản hoàn thành đã ký thì không đưa vào kho được.
    expect((await api(t.app, planning).post(`/nang-luc/goi-y/${ids.B}/dua-vao-kho`, { ma: uniq('NL-B'), loaiCongTrinh: 'KHAC' })).status).toBe(400);

    const ma = uniq('NL-A');
    const ok = await api(t.app, planning).post(`/nang-luc/goi-y/${ids.A}/dua-vao-kho`, { ma, ghiChu: 'Đưa vào từ dự án' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body).toMatchObject({ ma, duAnId: ids.pA, hopDongId: ids.A, nguonSoLieu: 'HOP_DONG', loaiCongTrinh: 'CAU', vaiTro: 'THANH_VIEN_LIEN_DANH', giaTriHopDong: (150n * TY).toString(), giaTriPhan368: (90n * TY).toString(), namKhoiCong: 2021, namHoanThanh: 2024, tinhTrang: 'HOAN_THANH', duocDung: false });
    ids.refA = ok.body.id;
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'ReferenceProject', entityId: ids.refA } });
    expect(audit).toMatchObject({ action: 'DUA_VAO_KHO_TU_HOP_DONG', userId: planning.id });
    // Gửi lại lệnh: không tạo công trình thứ hai; gợi ý biến mất.
    expect((await api(t.app, planning).post(`/nang-luc/goi-y/${ids.A}/dua-vao-kho`, { ma: uniq('NL-A2') })).status).toBe(409);
    expect(await t.prisma.referenceProject.count({ where: { contractId: ids.A } })).toBe(1);
    expect(await mineSuggestions(planning)).toEqual([]);
  });

  it('M17.3: công trình gắn dự án lấy giá trị, phần 368, năm, tình trạng từ M1, M3 — không nhập tay được; phụ lục, nghiệm thu sau này tự cập nhật vào kho và bộ lọc', async () => {
    // Dự án B có đúng một hợp đồng nhận thầu: tự gắn hợp đồng, chưa nghiệm thu hoàn thành nên đang thi công.
    const body = { ma: uniq('NL-B'), ten: 'Cầu giả lập B', loaiCongTrinh: 'KHAC', vaiTro: 'THAU_CHINH', duAnId: ids.pB };
    const typed = await api(t.app, planning).post('/nang-luc/cong-trinh', { ...body, giaTriHopDong: (99n * TY).toString() });
    expect(typed.status).toBe(400);
    expect(typed.body.message).toContain('không nhập tay');
    const b = await api(t.app, planning).post('/nang-luc/cong-trinh', body);
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    expect(b.body).toMatchObject({ hopDongId: ids.B, nguonSoLieu: 'HOP_DONG', giaTriHopDong: (80n * TY).toString(), giaTriPhan368: (80n * TY).toString(), namKhoiCong: 2023, namHoanThanh: null, tinhTrang: 'DANG_THI_CONG' });
    ids.refB = b.body.id;
    expect((await api(t.app, planning).patch(`/nang-luc/cong-trinh/${ids.refB}`, { namHoanThanh: 2025, tinhTrang: 'HOAN_THANH' })).status).toBe(400);
    expect((await api(t.app, planning).patch(`/nang-luc/cong-trinh/${ids.refB}`, { ten: 'Cầu giả lập B (đổi tên)' })).status).toBe(200);
    // Dự án C có hai hợp đồng nhận thầu: phải chọn hợp đồng; hợp đồng không thuộc dự án bị từ chối.
    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', { ...body, ma: uniq('NL-C'), duAnId: ids.pC })).status).toBe(400);
    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', { ...body, ma: uniq('NL-C'), duAnId: ids.pC, hopDongId: ids.A })).status).toBe(400);
    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', { ...body, ma: uniq('NL-C'), duAnId: ids.pC, hopDongId: ids.C2 })).status).toBe(201);
    // Hợp đồng đã có trong kho thì không gắn công trình thứ hai.
    expect((await api(t.app, planning).post('/nang-luc/cong-trinh', { ...body, ma: uniq('NL-A3'), duAnId: undefined, hopDongId: ids.A })).status).toBe(409);

    // Biên bản hoàn thành của B được ký (năm 2025), A có thêm phụ lục 160 tỷ: kho đọc số liệu mới, không cần sửa tay.
    await t.prisma.acceptanceRecord.update({ where: { id: ids.bbB }, data: { status: 'DA_KY', signedAt: new Date() } });
    await t.prisma.contractVersion.create({ data: { projectId: ids.pA, contractId: ids.A, seq: 3, kind: 'PHU_LUC', status: 'HIEU_LUC', effectiveDate: d('2024-01-10'), value: 160n * TY } });
    const detailB = await api(t.app, planning).get(`/nang-luc/cong-trinh/${ids.refB}`);
    expect(detailB.body).toMatchObject({ ten: 'Cầu giả lập B (đổi tên)', tinhTrang: 'HOAN_THANH', namHoanThanh: 2025 });
    const detailA = await api(t.app, planning).get(`/nang-luc/cong-trinh/${ids.refA}`);
    expect(detailA.body).toMatchObject({ giaTriHopDong: (160n * TY).toString(), giaTriPhan368: (90n * TY).toString() });
    // Bộ lọc dùng số liệu mới: B (hoàn thành 2025) khớp tiêu chí nên vào "không đạt" vì chưa được phép dùng, thiếu tệp.
    const filtered = await api(t.app, planning).get('/nang-luc/loc?loaiCongTrinh=KHAC&soNam=5&ngayLoc=2026-11-30');
    expect(filtered.status).toBe(200);
    expect(filtered.body.congTrinhKhongDat.map((x: { id: string }) => x.id)).toContain(ids.refB);
    // Bỏ gắn dự án: công trình thành nhập tay, giữ số liệu đã lưu lúc gắn.
    const unlinked = await api(t.app, planning).patch(`/nang-luc/cong-trinh/${ids.refB}`, { duAnId: null });
    expect(unlinked.status, JSON.stringify(unlinked.body)).toBe(200);
    expect(unlinked.body).toMatchObject({ duAnId: null, hopDongId: null, nguonSoLieu: 'NHAP_TAY', giaTriHopDong: (80n * TY).toString() });
  });
});

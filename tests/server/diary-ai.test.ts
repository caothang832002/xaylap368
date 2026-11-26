// M2-4 (docs/41 mục 3 "AI", mục 6 bài 7): lớp AI đề xuất và lưu vết.
// PL-18 (TC-PL-015): nội dung AI đề xuất chưa duyệt thì không vào nhật ký đã xác nhận nếu chưa được người lập chấp nhận.
// PL-17: dự án chưa bật cấu hình cho phép thì không gửi dữ liệu ra dịch vụ ngoài.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOCAL_RULE_PROVIDER, proposeByRules, registerAiProvider, resolveAiProvider, splitSentences, type AiProvider } from '../../app/server/src/ai/ai-provider.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const CONTEXT = {
  boqLines: [
    { lineKey: 'k-be', code: 'AF.1', description: 'Bê tông bệ trụ C25', unit: 'm3' },
    { lineKey: 'k-than', code: 'AF.2', description: 'Bê tông thân trụ C30', unit: 'm3' },
  ],
  wbsNodes: [
    { id: 'w-t2', name: 'Trụ T2' },
    { id: 'w-t2-than', name: 'Thân trụ T2' },
  ],
};

function fakeExternal(calls: string[]): AiProvider {
  return {
    code: 'ngoai-gia-lap',
    name: 'Dịch vụ AI ngoài (giả lập trong bài kiểm thử)',
    external: true,
    proposeDiary: async (text) => {
      calls.push(text);
      return { congViec: [{ moTa: 'Dòng do dịch vụ ngoài giả lập đề xuất', khoiLuong: null, donVi: null, dongBoqKey: null, hangMucId: null, cauGoc: text }], suViec: [], khongTach: [] };
    },
  };
}

describe('M2-4: bản AI mặc định tách câu theo quy tắc, không gọi dịch vụ ngoài', () => {
  it('tách lời nói không dấu câu theo buổi; "chiều dài" không bị coi là buổi chiều', () => {
    expect(splitSentences('sáng đổ bê tông bệ trụ 12,5 khối chiều lắp cốt thép chiều dài 20m. Tối nghỉ\nbuổi đêm bảo dưỡng bê tông')).toEqual([
      'sáng đổ bê tông bệ trụ 12,5 khối',
      'chiều lắp cốt thép chiều dài 20m',
      'Tối nghỉ',
      'buổi đêm bảo dưỡng bê tông',
    ]);
  });

  it('đề xuất dòng công việc kèm khối lượng (chuỗi thập phân, không qua số thực), đơn vị, dòng BOQ và hạng mục khi đủ chắc', () => {
    const p = proposeByRules('sáng đổ bê tông bệ trụ C25 12,5 khối. chiều lắp cốt thép thân trụ T2 dài 20m; trời nổi gió to', CONTEXT);
    expect(p.congViec).toEqual([
      { moTa: 'Sáng đổ bê tông bệ trụ C25 12,5 khối', khoiLuong: '12.5', donVi: 'm3', dongBoqKey: 'k-be', hangMucId: null, cauGoc: 'sáng đổ bê tông bệ trụ C25 12,5 khối' },
      // "thân trụ" chỉ trùng 2 trong 5 từ của dòng BOQ bê tông thân trụ: không đủ chắc nên không gắn dòng BOQ.
      { moTa: 'Chiều lắp cốt thép thân trụ T2 dài 20m', khoiLuong: '20', donVi: 'm', dongBoqKey: null, hangMucId: 'w-t2-than', cauGoc: 'chiều lắp cốt thép thân trụ T2 dài 20m' },
    ]);
    // Câu không tách được trả lại nguyên văn, không bịa thành công việc. "nổi" không bị nhận nhầm thành "nổ".
    expect(p.khongTach).toEqual(['trời nổi gió to']);
    expect(p.suViec).toEqual([]);
  });

  it('đề xuất sự việc theo từ khóa; mức nặng chỉ khi lời nói nêu rõ', () => {
    const p = proposeByRules('Một công nhân ngã giàn giáo ở Trụ T2 bị thương nặng phải cấp cứu. Giám sát yêu cầu bổ sung lan can. Bề mặt bê tông bị rỗ nhẹ', CONTEXT);
    expect(p.suViec.map((e) => [e.loai, e.mucDo, e.hangMucId])).toEqual([
      ['AN_TOAN', 'NANG', 'w-t2'],
      ['Y_KIEN_GIAM_SAT', 'TRUNG_BINH', null],
      ['CHAT_LUONG', 'NHE', null],
    ]);
    expect(p.congViec).toEqual([]);
  });

  it('PL-17: dự án chưa bật thì luôn dùng bản nội bộ, kể cả khi đã đăng ký nhà cung cấp ngoài', () => {
    expect(LOCAL_RULE_PROVIDER.external).toBe(false);
    expect(resolveAiProvider(true)).toBe(LOCAL_RULE_PROVIDER); // chưa đăng ký nhà cung cấp ngoài nào
    const unregister = registerAiProvider(fakeExternal([]));
    try {
      expect(resolveAiProvider(false)).toBe(LOCAL_RULE_PROVIDER);
      expect(resolveAiProvider(true).code).toBe('ngoai-gia-lap');
    } finally {
      unregister();
    }
    expect(resolveAiProvider(true)).toBe(LOCAL_RULE_PROVIDER);
    expect(() => registerAiProvider(LOCAL_RULE_PROVIDER)).toThrow(/Chỉ đăng ký nhà cung cấp gọi dịch vụ ngoài/);
  });
});

describe.skipIf(!hasDatabase)('M2-4: AI đề xuất trong nhật ký và lưu vết (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let engineer: TestUser;
  let engineer2: TestUser;
  let chief: TestUser;
  let director: TestUser;
  let outsider: TestUser;
  let contractId: string;
  let lineKey: string;

  const SPOKEN = 'sáng đổ bê tông bệ trụ C25 12,5 khối. chiều lắp cốt thép thân trụ. Một công nhân bị ngã xây xát nhẹ';
  const base = (ngay: string, extra: Record<string, unknown> = {}) => ({
    khoaDongBo: randomUUID(), ngay, ca: 'CA_NGAY', hopDongId: contractId, thoiTiet: { sang: 'Nắng' },
    nhanLuc: [{ ten: 'Công nhân', soLuong: '8' }], thietBi: [{ ten: 'Máy trộn', soLuong: '1' }], ...extra,
  });
  const propose = async (user: TestUser, vanBan = SPOKEN) => (await api(t.app, user).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan, hopDongId: contractId, ngay: '2026-10-05' }).expect(201)).body;
  type Mark = 'DE_XUAT' | 'DA_CHAP_NHAN' | 'DA_SUA';
  const workFrom = (p: { deXuatId: string; congViec: Record<string, unknown>[] }, i: number, trangThai: Mark, change: Record<string, unknown> = {}) => {
    const { cauGoc: _cauGoc, ...line } = p.congViec[i];
    return { ...line, viTri: 'Trụ T1', ...change, ai: { deXuatId: p.deXuatId, trangThai } };
  };
  const incidentFrom = (p: { deXuatId: string; suViec: Record<string, unknown>[] }, i: number, trangThai: Mark) => {
    const { cauGoc: _cauGoc, ...incident } = p.suViec[i];
    return { ...incident, ai: { deXuatId: p.deXuatId, trangThai } };
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu giả lập (AI nhật ký)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (AI nhật ký)');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    engineer2 = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (AI nhật ký)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: 'HĐ-AI-01', ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    lineKey = (await api(t.app, editor).post(`/phien-ban/${contract.versions[0].id}/boq`, { phanId: contract.parts[0].id, noiDung: 'Bê tông bệ trụ C25', donVi: 'm3', khoiLuong: '300', donGia: '2500000' }).expect(201)).body.lineKey;
    await activateViaApi(t.app, editor, director, contract.versions[0].id, { ngayHieuLuc: '2026-08-01' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('AI chỉ đề xuất: trả kết quả có nhãn, ghi vết lần đề xuất, không tạo hay sửa nhật ký nào; không lộ đơn giá', async () => {
    const before = await t.prisma.siteDiary.count({ where: { projectId } });
    const p = await propose(engineer);
    expect(p).toMatchObject({ nhan: 'AI đề xuất', nhaCungCap: { ma: 'quy-tac-noi-bo', goiRaNgoai: false }, ghiChu: null });
    expect(p.congViec).toHaveLength(2);
    expect(p.congViec[0]).toMatchObject({ khoiLuong: '12.5', donVi: 'm3', dongBoqKey: lineKey });
    expect(p.suViec).toEqual([expect.objectContaining({ loai: 'AN_TOAN', mucDo: 'NHE' })]);
    expect(JSON.stringify(p)).not.toContain('2500000');
    expect(await t.prisma.siteDiary.count({ where: { projectId } })).toBe(before);
    const saved = await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: p.deXuatId } });
    expect(saved).toMatchObject({ projectId, feature: 'NHAT_KY_TACH_LOI_NOI', providerCode: 'quy-tac-noi-bo', external: false, requestedById: engineer.id, inputText: SPOKEN, diaryId: null, reviewed: null });

    // Quyền và phạm vi dự án.
    await api(t.app, chief).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: SPOKEN }).expect(403);
    await api(t.app, outsider).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: SPOKEN }).expect(404);
    await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky/ai/de-xuat`, { vanBan: '  ' }).expect(400);
  });

  it('PL-18 (TC-PL-015): dòng AI đề xuất chưa được người lập chấp nhận thì không gửi xác nhận được; duyệt xong mới gửi và xác nhận được, có lưu vết hai bản', async () => {
    const p = await propose(engineer);
    const created = await api(t.app, engineer)
      .post(`/du-an/${projectId}/nhat-ky`, base('2026-10-05', { congViec: [workFrom(p, 0, 'DE_XUAT'), workFrom(p, 1, 'DE_XUAT')], suViec: [incidentFrom(p, 0, 'DE_XUAT')] }))
      .expect(201);
    const id = created.body.id as string;
    // Trong nháp thì lưu được, mỗi dòng mang nhãn AI đề xuất.
    expect(created.body.workLines.map((l: { aiStatus: string; aiProposalId: string }) => [l.aiStatus, l.aiProposalId])).toEqual([['DE_XUAT', p.deXuatId], ['DE_XUAT', p.deXuatId]]);
    expect((await api(t.app, engineer).get(`/nhat-ky/${id}`).expect(200)).body.aiChoDuyet).toBe(3);

    const blocked = await api(t.app, engineer).post(`/nhat-ky/${id}/gui-xac-nhan`).expect(400);
    expect(blocked.body.message).toBe('Nhật ký còn nội dung AI đề xuất chưa được người lập chấp nhận hoặc sửa (PL-18), chưa gửi xác nhận được.');
    expect(blocked.body.chiTiet).toHaveLength(3);
    expect((await t.prisma.siteDiary.findUniqueOrThrow({ where: { id } })).status).toBe('NHAP');

    // Duyệt một phần vẫn chưa gửi được.
    await api(t.app, engineer).put(`/nhat-ky/${id}`, base('2026-10-05', { congViec: [workFrom(p, 0, 'DA_CHAP_NHAN'), workFrom(p, 1, 'DE_XUAT')], suViec: [] })).expect(200);
    expect((await api(t.app, engineer).post(`/nhat-ky/${id}/gui-xac-nhan`).expect(400)).body.chiTiet).toEqual(['Công việc "Chiều lắp cốt thép thân trụ" còn nhãn AI đề xuất.']);

    // Người lập chấp nhận dòng 1, sửa dòng 2, bỏ sự việc; thêm một dòng tự nhập.
    await api(t.app, engineer)
      .put(`/nhat-ky/${id}`, base('2026-10-05', {
        congViec: [workFrom(p, 0, 'DA_CHAP_NHAN'), workFrom(p, 1, 'DA_SUA', { moTa: 'Lắp dựng cốt thép thân trụ T1', khoiLuong: '1.2', donVi: 'tấn' }), { viTri: 'Bãi đúc', moTa: 'Dọn mặt bằng' }],
        suViec: [],
      }))
      .expect(200);
    const sent = await api(t.app, engineer).post(`/nhat-ky/${id}/gui-xac-nhan`).expect(201);
    expect(sent.body.status).toBe('CHO_XAC_NHAN');
    const confirmed = await api(t.app, chief).post(`/nhat-ky/${id}/xac-nhan`).expect(201);
    expect(confirmed.body.status).toBe('DA_XAC_NHAN');
    expect(confirmed.body.workLines.map((l: { aiStatus: string | null }) => l.aiStatus)).toEqual(['DA_CHAP_NHAN', 'DA_SUA', null]);

    // Lưu vết: bản AI đề xuất còn nguyên, bản người duyệt ghi quyết định từng dòng và nội dung cuối cùng.
    const trail = (await api(t.app, chief).get(`/nhat-ky/${id}/ai`).expect(200)).body;
    expect(trail).toHaveLength(1);
    expect(trail[0]).toMatchObject({ deXuatId: p.deXuatId, chucNang: 'NHAT_KY_TACH_LOI_NOI', goiRaNgoai: false, vanBanDauVao: SPOKEN, nguoiDuyetId: engineer.id });
    expect(trail[0].banAiDeXuat.congViec.map((l: { moTa: string }) => l.moTa)).toEqual(['Sáng đổ bê tông bệ trụ C25 12,5 khối', 'Chiều lắp cốt thép thân trụ']);
    expect(trail[0].banAiDeXuat.suViec).toHaveLength(1);
    expect(trail[0].banNguoiDuyet.congViec).toEqual([
      { quyetDinh: 'DA_CHAP_NHAN', moTa: 'Sáng đổ bê tông bệ trụ C25 12,5 khối', khoiLuong: '12.5', donVi: 'm3', dongBoqKey: lineKey, hangMucId: null },
      { quyetDinh: 'DA_SUA', moTa: 'Lắp dựng cốt thép thân trụ T1', khoiLuong: '1.2', donVi: 'tấn', dongBoqKey: null, hangMucId: null },
    ]);
    expect(trail[0].banNguoiDuyet.suViec).toEqual([]); // sự việc AI đề xuất đã bị người lập bỏ
    expect(trail[0].duyetLuc).toBeTruthy();
    await api(t.app, outsider).get(`/nhat-ky/${id}/ai`).expect(404);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'AiProposal', entityId: p.deXuatId }, orderBy: { at: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['AI_DE_XUAT', 'NGUOI_LAP_DUYET']);
  });

  it('PL-18: dù dữ liệu bị đưa vào bằng đường khác, nhật ký còn dòng AI chưa duyệt vẫn không xác nhận được', async () => {
    const p = await propose(engineer);
    const created = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, base('2026-10-06', { congViec: [workFrom(p, 0, 'DA_CHAP_NHAN')] })).expect(201);
    await api(t.app, engineer).post(`/nhat-ky/${created.body.id}/gui-xac-nhan`).expect(201);
    await t.prisma.siteDiaryWorkLine.updateMany({ where: { diaryId: created.body.id }, data: { aiStatus: 'DE_XUAT' } });
    const res = await api(t.app, chief).post(`/nhat-ky/${created.body.id}/xac-nhan`).expect(400);
    expect(res.body.message).toContain('PL-18');
    expect((await t.prisma.siteDiary.findUniqueOrThrow({ where: { id: created.body.id } })).status).toBe('CHO_XAC_NHAN');
  });

  it('bản đính chính (gửi thẳng chờ xác nhận) cũng không nhận dòng AI chưa duyệt; không gắn được lần đề xuất của người khác', async () => {
    const mine = await propose(engineer);
    const created = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, base('2026-10-07', { congViec: [{ viTri: 'Trụ T1', moTa: 'Đổ bê tông' }] })).expect(201);
    await api(t.app, engineer).post(`/nhat-ky/${created.body.id}/gui-xac-nhan`).expect(201);
    await api(t.app, chief).post(`/nhat-ky/${created.body.id}/xac-nhan`).expect(201);
    const { khoaDongBo: _k, ngay: _n, ca: _c, ...content } = base('2026-10-07', { congViec: [workFrom(mine, 0, 'DE_XUAT')] });
    const res = await api(t.app, engineer).post(`/nhat-ky/${created.body.id}/dinh-chinh`, { khoaDongBo: randomUUID(), lyDo: 'Bổ sung khối lượng', ...content }).expect(400);
    expect(res.body.message).toContain('PL-18');
    expect(await t.prisma.siteDiary.count({ where: { correctsDiaryId: created.body.id } })).toBe(0);

    const theirs = await propose(engineer2);
    const stolen = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky`, base('2026-10-08', { congViec: [workFrom(theirs, 0, 'DA_CHAP_NHAN')] })).expect(400);
    expect(stolen.body.message).toBe('Có dòng gắn với lần AI đề xuất không phải của bạn hoặc không thuộc dự án này.');
  });

  it('PL-17: dự án chưa bật thì không gửi dữ liệu ra dịch vụ ngoài; chỉ người có quyền mới bật được, có ghi vết', async () => {
    const calls: string[] = [];
    const unregister = registerAiProvider(fakeExternal(calls));
    try {
      // Mặc định tắt: dù đã có nhà cung cấp ngoài, dữ liệu không ra ngoài.
      expect((await api(t.app, engineer).get(`/du-an/${projectId}/ai/cau-hinh`).expect(200)).body).toMatchObject({ choPhepGuiRaNgoai: false, nhaCungCapDangDung: { ma: 'quy-tac-noi-bo', goiRaNgoai: false }, nhaCungCapNgoaiDaDangKy: [{ ma: 'ngoai-gia-lap' }] });
      const local = await propose(engineer);
      expect(local.nhaCungCap).toMatchObject({ ma: 'quy-tac-noi-bo', goiRaNgoai: false });
      expect(calls).toEqual([]);

      await api(t.app, engineer).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true }).expect(403);
      await api(t.app, chief).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true }).expect(403);
      await api(t.app, outsider).get(`/du-an/${projectId}/ai/cau-hinh`).expect(404);
      expect(calls).toEqual([]);

      const on = await api(t.app, director).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: true }).expect(200);
      expect(on.body).toMatchObject({ choPhepGuiRaNgoai: true, nhaCungCapDangDung: { ma: 'ngoai-gia-lap', goiRaNgoai: true } });
      const external = await propose(engineer, 'chiều đổ bê tông');
      expect(external.nhaCungCap).toMatchObject({ ma: 'ngoai-gia-lap', goiRaNgoai: true });
      expect(calls).toEqual(['chiều đổ bê tông']);
      expect((await t.prisma.aiProposal.findUniqueOrThrow({ where: { id: external.deXuatId } })).external).toBe(true);

      await api(t.app, director).put(`/du-an/${projectId}/ai/cau-hinh`, { choPhepGuiRaNgoai: false }).expect(200);
      expect((await propose(engineer)).nhaCungCap.goiRaNgoai).toBe(false);
      expect(calls).toHaveLength(1);
      const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'ProjectAiSetting', projectId }, orderBy: { at: 'asc' } });
      expect(audit.map((a) => a.action)).toEqual(['TAO', 'SUA']);
    } finally {
      unregister();
    }
  });
});

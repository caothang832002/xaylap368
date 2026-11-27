// PL-50 (đề xuất), docs/40 mục 4.11 — bộ quy tắc pháp lý; PL-13 (mục 4.1) — quy định áp dụng cho hợp đồng.
// Mục 8: bài 8 (PL-13 chưa xác định thì chặn phát hành hồ sơ thanh toán), bài 17 (vẫn lập được yêu cầu hóa đơn).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { contractGates, suggestRegime } from '../../app/server/src/legal/regime.js';
import { effectiveAction, pickRule, validateRuleAction, type LegalRuleRow } from '../../app/server/src/legal/rules.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function rule(partial: Partial<LegalRuleRow>): LegalRuleRow {
  return {
    id: 'r',
    code: 'X',
    version: 1,
    description: '',
    basisDocument: 'NĐ giả',
    basisArticle: null,
    basisClause: null,
    effectiveFrom: d('2026-07-01'),
    effectiveTo: null,
    fundingSources: [],
    directions: [],
    workTypes: [],
    params: {},
    action: 'CANH_BAO',
    legalStatus: 'GPT_DE_XUAT',
    supersededAt: null,
    ...partial,
  };
}

describe('PL-50: bộ quy tắc pháp lý (hàm thuần)', () => {
  it('tra theo ngày và điều kiện nguồn vốn; bản bị thay thế không được dùng', () => {
    const rules = [
      rule({ id: 'v1', version: 1, supersededAt: d('2026-09-01') }),
      rule({ id: 'v2', version: 2, fundingSources: ['DAU_TU_CONG', 'PPP'] }),
    ];
    expect(pickRule(rules, 'X', { date: d('2026-08-01'), fundingSource: 'DAU_TU_CONG' })?.id).toBe('v2');
    expect(pickRule(rules, 'X', { date: d('2026-08-01'), fundingSource: 'TU_NHAN' })).toBeNull();
    expect(pickRule(rules, 'X', { date: d('2026-06-30'), fundingSource: 'DAU_TU_CONG' })).toBeNull();
  });

  it('CHAN chỉ có hiệu lực khi PHAP_CHE_XAC_NHAN; chưa xác nhận thì chỉ cảnh báo', () => {
    expect(validateRuleAction('CHAN', 'GPT_DE_XUAT')).toMatch(/PHAP_CHE_XAC_NHAN/);
    expect(validateRuleAction('CHAN', 'PHAP_CHE_XAC_NHAN')).toBeNull();
    expect(effectiveAction({ action: 'CHAN', legalStatus: 'DA_DOI_CHIEU' })).toBe('CANH_BAO');
    expect(effectiveAction({ action: 'CHAN', legalStatus: 'PHAP_CHE_XAC_NHAN' })).toBe('CHAN');
  });
});

describe('PL-13: gợi ý quy định áp dụng (hàm thuần)', () => {
  const cutoff = d('2026-07-01');
  it('TC-PL-001: hợp đồng đầu tư công ký trước 1/7/2026 không tự áp quy định mới', () => {
    const r = suggestRegime({ fundingSource: 'DAU_TU_CONG', hsmtApprovedDate: d('2026-01-10'), hsmtIssuedDate: d('2026-02-01'), bidClosingDate: d('2026-03-01'), signedDate: d('2026-05-20') }, cutoff);
    expect(r.goiY).toBe('QUY_DINH_TRUOC_MOC_CHUYEN_TIEP');
  });
  it('TC-PL-002: ký sau 1/7 nhưng đóng thầu trước đó thì cần xem xét, không tự quyết', () => {
    const r = suggestRegime({ fundingSource: 'DAU_TU_CONG', hsmtApprovedDate: d('2026-04-01'), hsmtIssuedDate: d('2026-05-01'), bidClosingDate: d('2026-06-15'), signedDate: d('2026-08-01') }, cutoff);
    expect(r.goiY).toBe('CAN_XEM_XET');
    expect(r.lyDo.join(' ')).toMatch(/đóng thầu 15\/06\/2026 trước/);
  });
  it('mọi mốc từ 1/7 thì gợi ý quy định từ mốc chuyển tiếp; thiếu mốc thì cần xem xét', () => {
    const all = { fundingSource: 'TU_NHAN' as const, hsmtApprovedDate: d('2026-07-05'), hsmtIssuedDate: d('2026-07-10'), bidClosingDate: d('2026-08-01'), signedDate: d('2026-09-01') };
    expect(suggestRegime(all, cutoff).goiY).toBe('QUY_DINH_TU_MOC_CHUYEN_TIEP');
    expect(suggestRegime({ ...all, bidClosingDate: null }, cutoff).goiY).toBe('CAN_XEM_XET');
  });
  it('PL-13: chưa xác nhận thì chặn phát hành hồ sơ thanh toán, không chặn hóa đơn', () => {
    for (const status of ['CHUA_XAC_DINH', 'DANG_XEM_XET'] as const) {
      const gates = contractGates({ regimeStatus: status });
      expect(gates.phatHanhHoSoThanhToan.choPhep).toBe(false);
      expect(gates.lapHoaDon.choPhep).toBe(true);
      expect(gates.ghiNhanSuCoAnToan.choPhep).toBe(true);
    }
    expect(contractGates({ regimeStatus: 'DA_XAC_NHAN' }).phatHanhHoSoThanhToan.choPhep).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('PL-50, PL-13: quy tắc và quy định áp dụng qua API', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;
  let director: TestUser;
  let legal: TestUser;
  let admin: TestUser;
  let contract: ContractFixture;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án đường giả lập');
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'DAU_TU_CONG' } });
    const pkg = await t.prisma.bidPackage.create({
      data: { projectId, code: 'XL-01', name: 'Gói xây lắp', hsmtApprovedDate: d('2026-04-01'), hsmtIssuedDate: d('2026-05-01'), bidClosingDate: d('2026-06-15') },
    });
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 (giả lập)', ['THANH_VIEN_LIEN_DANH'], true);
    contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU',
      so: 'HĐ-PL13',
      goiThauId: pkg.id,
      ngayKy: '2026-08-01',
      benGiaoId: investor.id,
      benNhanId: self.id,
      giaTri: '20000000000',
      phan: [{ ma: 'P1', ten: 'Toàn bộ', loaiGia: 'TRON_GOI' }],
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('PL-50: dữ liệu ban đầu đã nạp, tất cả chỉ cảnh báo và chưa đối chiếu', async () => {
    const rules = (await api(t.app, editor).get('/quy-tac-phap-ly').expect(200)).body as LegalRuleRow[];
    const codes = rules.map((r) => r.code);
    expect(codes).toEqual(expect.arrayContaining(INITIAL_RULES.map((r) => r.code)));
    // Phiên bản 1 (dữ liệu ban đầu) của mọi quy tắc: chỉ cảnh báo, theo GPT, chưa đối chiếu.
    const firstVersions = await t.prisma.legalRule.findMany({ where: { code: { in: INITIAL_RULES.map((r) => r.code) }, version: 1 } });
    expect(firstVersions).toHaveLength(INITIAL_RULES.length);
    // M11-1 (docs/47 mục 4.9): quy tắc của M11 ghi CHUA_DOI_CHIEU; không quy tắc ban đầu nào ở mức cao hơn GPT_DE_XUAT.
    expect(firstVersions.every((r) => r.action === 'CANH_BAO' && (r.legalStatus === 'GPT_DE_XUAT' || r.legalStatus === 'CHUA_DOI_CHIEU'))).toBe(true);
    // Không quy tắc hiện hành nào dùng CHAN khi chưa được pháp chế xác nhận.
    expect(rules.filter((r) => r.action === 'CHAN' && r.legalStatus !== 'PHAP_CHE_XAC_NHAN')).toEqual([]);
  });

  it('PL-50: không bật được CHAN cho quy tắc chưa được pháp chế xác nhận (API và CSDL đều chặn)', async () => {
    const current = (await api(t.app, admin).get('/quy-tac-phap-ly/PL-21-TAM-UNG-TOI-DA/lich-su').expect(200)).body[0];
    const body = {
      moTa: current.description,
      canCuVanBan: current.basisDocument,
      hieuLucTu: '2026-07-01',
      nguonVon: ['DAU_TU_CONG', 'PPP'],
      thamSo: current.params,
      cachXuLy: 'CHAN',
      trangThaiPhapLy: 'GPT_DE_XUAT',
    };
    const res = await api(t.app, admin).post('/quy-tac-phap-ly/PL-21-TAM-UNG-TOI-DA/phien-ban-moi', body).expect(400);
    expect(res.body.message).toMatch(/PHAP_CHE_XAC_NHAN/);
    // Quản trị không tự đặt được trạng thái "pháp chế xác nhận".
    await api(t.app, admin).post('/quy-tac-phap-ly/PL-21-TAM-UNG-TOI-DA/phien-ban-moi', { ...body, trangThaiPhapLy: 'PHAP_CHE_XAC_NHAN' }).expect(403);
    // Ghi thẳng vào CSDL cũng bị ràng buộc CHECK chặn.
    await expect(
      t.prisma.legalRule.create({
        data: { code: 'THU-CHAN', version: 1, description: 'x', basisDocument: 'x', effectiveFrom: d('2026-01-01'), params: {}, action: 'CHAN', legalStatus: 'DA_DOI_CHIEU' },
      }),
    ).rejects.toThrow();
  });

  it('PL-50: sửa quy tắc tạo phiên bản mới, giữ phiên bản cũ để giải thích kết quả cũ', async () => {
    const before = (await api(t.app, legal).get('/quy-tac-phap-ly/PL-21-THU-HOI-HET/lich-su').expect(200)).body;
    const res = await api(t.app, legal)
      .post('/quy-tac-phap-ly/PL-21-THU-HOI-HET/phien-ban-moi', {
        moTa: before[0].description,
        canCuVanBan: before[0].basisDocument,
        canCuDieu: 'Điều 12',
        hieuLucTu: '2026-07-01',
        nguonVon: ['DAU_TU_CONG', 'PPP'],
        thamSo: { tyLeThanhToanThuHoiHetPhanVan: 8000 },
        cachXuLy: 'CANH_BAO',
        trangThaiPhapLy: 'DA_DOI_CHIEU',
        ghiChu: 'Thử tạo phiên bản mới trong kiểm thử',
      })
      .expect(201);
    expect(res.body.version).toBe(before[0].version + 1);
    const history = (await api(t.app, legal).get('/quy-tac-phap-ly/PL-21-THU-HOI-HET/lich-su').expect(200)).body;
    expect(history).toHaveLength(before.length + 1);
    expect(history[1].supersededAt).not.toBeNull();
  });

  it('PL-13: hợp đồng CHUA_XAC_DINH bị đánh dấu chặn phát hành hồ sơ thanh toán', async () => {
    const gates = (await api(t.app, editor).get(`/hop-dong/${contract.id}/rang-buoc`).expect(200)).body;
    expect(gates.phatHanhHoSoThanhToan).toEqual({ choPhep: false, lyDo: 'Chưa xác nhận quy định áp dụng cho hợp đồng (PL-13).' });
  });

  it('PL-13: hợp đồng chưa xác nhận quy định áp dụng vẫn được tạo yêu cầu lập hóa đơn (không bị chặn)', async () => {
    const accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    const res = await api(t.app, accountant)
      .post(`/hop-dong/${contract.id}/yeu-cau-hoa-don`, { noiDung: 'Hóa đơn đợt 1 theo biên bản nghiệm thu giả lập', soTien: '1500000000' })
      .expect(201);
    expect(res.body.amount).toBe('1500000000');
  });

  it('PL-13: gợi ý theo nguồn vốn và mốc, người đề xuất không tự xác nhận; xác nhận xong mới cho phát hành hồ sơ', async () => {
    const block = (await api(t.app, editor).get(`/hop-dong/${contract.id}/quy-dinh-ap-dung`).expect(200)).body;
    expect(block.nguonVon).toBe('DAU_TU_CONG');
    expect(block.goiY.goiY).toBe('CAN_XEM_XET'); // đóng thầu 15/6, ký 1/8
    expect(block.quyTacDaDung).toMatchObject({ ma: 'PL-13-MOC-CHUYEN-TIEP' });

    await api(t.app, director)
      .put(`/hop-dong/${contract.id}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TRUOC_MOC_CHUYEN_TIEP', canCu: 'Biên bản thỏa thuận giả lập số 01 về điều khoản chuyển tiếp' })
      .expect(200);
    const self = await api(t.app, director).post(`/hop-dong/${contract.id}/quy-dinh-ap-dung/xac-nhan`).expect(403);
    expect(self.body.message).toMatch(/không được tự duyệt/);
    await api(t.app, editor).post(`/hop-dong/${contract.id}/quy-dinh-ap-dung/xac-nhan`).expect(403); // không có quyền xác nhận
    await api(t.app, legal).post(`/hop-dong/${contract.id}/quy-dinh-ap-dung/xac-nhan`).expect(201);
    const gates = (await api(t.app, editor).get(`/hop-dong/${contract.id}/rang-buoc`).expect(200)).body;
    expect(gates.phatHanhHoSoThanhToan.choPhep).toBe(true);
  });
});

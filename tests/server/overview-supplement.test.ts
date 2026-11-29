// TQ-3 (docs/58 mục D.2, kiểm thử D.6 số 1–4 và 6): tổng quan bổ sung.
// 1 lưới nhật ký (bản gốc, ngày nghỉ, đính chính không tính thêm, nhắc một lần khi thiếu ≥ 2 ngày làm việc).
// 2 điểm chú ý theo trọng số; cờ phân hệ không có thì không tính; người không xem được tiền không vào xếp hạng tiền.
// 3 tỷ lệ đề nghị/sản lượng đúng tử số M4 và mẫu số M3, phần 368 trong liên danh; mẫu 0 thì "chưa có sản lượng".
// 4 nhãn "chưa đủ dữ liệu chi phí"; chốt tháng thì hiện lãi; dòng tổng "chưa gồm N dự án".
// 6 dòng tiền 12 tháng cộng lại bằng sổ quỹ trong kỳ; không có DONG_TIEN_XEM thì null.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COST_INCOMPLETE_LABEL, judgeCostCompleteness } from '../../app/server/src/cost/cost-completeness.js';
import { ownShare } from '../../app/server/src/cashflow/debt-calc.js';
import { roundMoney } from '../../app/server/src/money/money.js';
import { DEFAULT_OVERVIEW_CONFIG } from '../../app/server/src/overview/overview-config.js';
import {
  attentionScore, buildCashSeries, diaryCellStatus, missingDiaryStreak, rankByAmount, requestToOutputRatio,
} from '../../app/server/src/overview/overview-supplement-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateViaApi, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const AT = '2026-12-15';

describe('TQ-3: hàm thuần', () => {
  it('D.6 số 1: ô nhật ký lấy bản gốc; từ chối coi như nháp; ngày nghỉ đè trạng thái; đính chính không đưa vào danh sách gốc', () => {
    expect(diaryCellStatus({ ngayNghi: false, trangThaiGoc: ['NHAP', 'DA_XAC_NHAN'] })).toBe('DA_XAC_NHAN');
    expect(diaryCellStatus({ ngayNghi: false, trangThaiGoc: ['CHO_XAC_NHAN', 'NHAP'] })).toBe('CHO_XAC_NHAN');
    expect(diaryCellStatus({ ngayNghi: false, trangThaiGoc: ['TU_CHOI'] })).toBe('NHAP');
    expect(diaryCellStatus({ ngayNghi: false, trangThaiGoc: [] })).toBe('KHONG_CO');
    expect(diaryCellStatus({ ngayNghi: true, trangThaiGoc: ['DA_XAC_NHAN'] })).toBe('NGAY_NGHI');
    // Bản đính chính không nằm trong trangThaiGoc: ô vẫn là trạng thái bản gốc.
    expect(diaryCellStatus({ ngayNghi: false, trangThaiGoc: ['DA_XAC_NHAN'] })).toBe('DA_XAC_NHAN');
  });

  it('D.6 số 1: thiếu ngày làm việc liên tiếp, ngày nghỉ không cắt chuỗi; đủ ngưỡng thì cảnh báo', () => {
    expect(missingDiaryStreak(['KHONG_CO', 'NGAY_NGHI', 'KHONG_CO'], 2)).toEqual({ daiNhat: 2, canhBao: true });
    expect(missingDiaryStreak(['KHONG_CO', 'DA_XAC_NHAN', 'KHONG_CO'], 2)).toEqual({ daiNhat: 1, canhBao: false });
    expect(missingDiaryStreak(['KHONG_CO', 'KHONG_CO', 'CHO_XAC_NHAN', 'KHONG_CO'], 2).canhBao).toBe(true);
  });

  it('D.6 số 2: điểm là tổng trọng số các cờ đang bật; cờ không nằm trong tập phân hệ đang dùng thì bỏ', () => {
    const weights = DEFAULT_OVERVIEW_CONFIG.chuY;
    const all = attentionScore(
      { noPhaiThuQuaHan: true, mocNguyCoTre: true, chamTienDoDo: false, chiPhiVuotDo: true, baoLanhQuaHan: false, thayDoiChoQua30Ngay: false, nhatKyThieu: true },
      weights,
      ['noPhaiThuQuaHan', 'mocNguyCoTre', 'chamTienDoDo', 'chiPhiVuotDo', 'baoLanhQuaHan', 'thayDoiChoQua30Ngay', 'nhatKyThieu'],
    );
    expect(all.diem).toBe(weights.noPhaiThuQuaHan + weights.mocNguyCoTre + weights.chiPhiVuotDo + weights.nhatKyThieu);
    expect(all.co).toEqual(['noPhaiThuQuaHan', 'mocNguyCoTre', 'chiPhiVuotDo', 'nhatKyThieu']);
    // Phân hệ nợ chưa có (không nằm trong tập): cờ bật vẫn không được cộng.
    const partial = attentionScore({ noPhaiThuQuaHan: true, nhatKyThieu: true }, weights, ['nhatKyThieu']);
    expect(partial).toEqual({ diem: weights.nhatKyThieu, co: ['nhatKyThieu'] });
  });

  it('D.6 số 2: xếp hạng tiền bỏ dự án không xem được số', () => {
    const rows = [
      { ma: 'B', soTien: 5n },
      { ma: 'A', soTien: 5n },
      { ma: 'C', soTien: null as bigint | null },
    ];
    expect(rankByAmount(rows, (row) => row.soTien, 5).map((row) => row.ma)).toEqual(['A', 'B']);
  });

  it('D.6 số 3: tỷ lệ phần vạn; mẫu bằng 0 thì chưa có sản lượng', () => {
    expect(requestToOutputRatio(1n, 0n)).toEqual({ tyLePhanVan: null, nhan: 'chưa có sản lượng' });
    expect(requestToOutputRatio(50n, 200n).tyLePhanVan).toBe(2500);
    expect(requestToOutputRatio(50n, 200n).nhan).toBeNull();
  });

  it('D.6 số 4: thiếu khoản mục thì không đủ; chốt tháng thì đủ; không có dự toán thì luôn chưa đủ', () => {
    const missing = judgeCostCompleteness({
      coDuToanDaDuyet: true, daChotThang: false,
      khoanMuc: [{ ma: 'VL', ten: 'Vật liệu', coDuToan: true, coButToan: true }, { ma: 'NC', ten: 'Nhân công', coDuToan: true, coButToan: false }, { ma: 'MTC', ten: 'Máy', coDuToan: false, coButToan: false }],
    });
    expect(missing.du).toBe(false);
    expect(missing.nhan).toBe(COST_INCOMPLETE_LABEL);
    expect(missing.khoanMucThieu).toEqual([{ ma: 'NC', ten: 'Nhân công' }]);
    const closed = judgeCostCompleteness({ coDuToanDaDuyet: true, daChotThang: true, khoanMuc: [{ ma: 'NC', ten: 'Nhân công', coDuToan: true, coButToan: false }] });
    expect(closed).toMatchObject({ du: true, lyDo: 'DA_CHOT', nhan: null, khoanMucThieu: [] });
    const noBudget = judgeCostCompleteness({ coDuToanDaDuyet: false, daChotThang: true, khoanMuc: [] });
    expect(noBudget).toMatchObject({ du: false, lyDo: 'CHUA_CO_DU_TOAN', nhan: COST_INCOMPLETE_LABEL });
  });

  it('D.6 số 6: cộng thu chi các tháng bằng các bút toán đưa vào; lũy kế chạy tiếp', () => {
    const series = buildCashSeries(['2026-11', '2026-12'], new Map([['2026-12', { thu: 10n, chi: 4n }]]), 0n);
    expect(series[0]).toEqual({ thang: '2026-11', thu: 0n, chi: 0n, thuan: 0n, luyKe: 0n });
    expect(series[1]).toEqual({ thang: '2026-12', thu: 10n, chi: 4n, thuan: 6n, luyKe: 6n });
    const next = buildCashSeries(['2027-01'], new Map([['2027-01', { thu: 1n, chi: 0n }]]), series[1]!.luyKe);
    expect(next[0]!.luyKe).toBe(7n);
    expect(series.reduce((sum, month) => sum + month.thu, 0n)).toBe(10n);
  });
});

describe.skipIf(!hasDatabase)('TQ-3: API tổng quan bổ sung (PostgreSQL)', () => {
  let t: TestApp;
  let pMain: string;
  let pBare: string;
  let pCostA: string;
  let pCostB: string;
  let director: TestUser;
  let chief: TestUser;
  let costLead: TestUser;
  let periodOwn = '';
  let periodJv = '';
  const TR = 1_000_000n;

  const supplement = (user: TestUser, query = '') => api(t.app, user).get(`/tong-quan/bo-sung?ngay=${AT}${query ? `&${query}` : ''}`);

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'tongQuan' } });
    pMain = await createProject(t.prisma, 'Dự án cầu giả lập (tổng quan bổ sung)');
    pBare = await createProject(t.prisma, 'Dự án trống giả lập (tổng quan bổ sung)');
    pCostA = await createProject(t.prisma, 'Dự án chi phí A giả lập (tổng quan bổ sung)');
    pCostB = await createProject(t.prisma, 'Dự án chi phí B giả lập (tổng quan bổ sung)');
    await t.prisma.project.update({ where: { id: pMain }, data: { fundingSource: 'DAU_TU_CONG' } });
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: pMain }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: pMain }, { role: 'GIAM_DOC_DU_AN', projectId: pBare }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: pMain }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: pMain }]);
    const legal = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: pMain }]);
    costLead = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: pCostA }, { role: 'GIAM_DOC_DU_AN', projectId: pCostB }]);
    const investorId = (await createPartner(t.prisma, 'Chủ đầu tư giả lập (tổng quan bổ sung)', ['CHU_DAU_TU'])).id;
    const selfId = (await createPartner(t.prisma, 'Xây lắp 368 giả lập (tổng quan bổ sung)', ['THANH_VIEN_LIEN_DANH'], true)).id;
    const leadId = (await createPartner(t.prisma, 'Đứng đầu liên danh giả lập (tổng quan bổ sung)', ['THANH_VIEN_LIEN_DANH'])).id;
    await api(t.app, chief).put(`/du-an/${pMain}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } }).expect(200);

    const addLine = async (versionId: string, phanId: string, noiDung: string, khoiLuong: string) =>
      (await api(t.app, editor).post(`/phien-ban/${versionId}/boq`, { phanId, noiDung, donVi: 'm3', khoiLuong, donGia: '2000000' }).expect(201)).body.lineKey as string;
    const newContract = (so: string, giaTri: string) =>
      createContractViaApi(t.app, editor, pMain, { chieu: 'NHAN_THAU', so, ngayKy: '2026-08-01', benGiaoId: investorId, benNhanId: selfId, giaTri, thueGtgtPhanVan: 1000, phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }] });
    const confirmRegime = async (hopDongId: string) => {
      await api(t.app, director).put(`/hop-dong/${hopDongId}/quy-dinh-ap-dung`, { quyDinhChon: 'QUY_DINH_TU_MOC_CHUYEN_TIEP', canCu: 'Biên bản thống nhất giả lập về quy định áp dụng' }).expect(200);
      await api(t.app, legal).post(`/hop-dong/${hopDongId}/quy-dinh-ap-dung/xac-nhan`).expect(201);
    };
    let counter = 0;
    const accept = async (hopDongId: string, ngay: string, dong: { dongBoqKey: string; khoiLuong: string }[]) => {
      const record = (await api(t.app, engineer).post(`/du-an/${pMain}/nghiem-thu/bien-ban`, { hopDongId, loai: 'CONG_VIEC', so: `BB-BS-${++counter}`, ngay, viTri: 'Trụ T5', ketLuan: 'DAT', tonTai: null, dong }).expect(201)).body;
      await api(t.app, engineer).post(`/nghiem-thu/bien-ban/${record.id}/trinh-ky`).expect(201);
      expect((await api(t.app, chief).post(`/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' }).expect(201)).body.status).toBe('DA_KY');
    };
    const sendPeriod = async (hopDongId: string, ngayGui: string) => {
      const id = (await api(t.app, editor).post(`/hop-dong/${hopDongId}/thanh-toan/ky`, { tuNgay: '2026-09-01', denNgay: '2026-09-30' }).expect(201)).body.id as string;
      await api(t.app, editor).post(`/thanh-toan/ky/${id}/trinh-duyet`).expect(201);
      await api(t.app, director).post(`/thanh-toan/ky/${id}/duyet`, { dongY: true }).expect(201);
      expect((await api(t.app, editor).post(`/thanh-toan/ky/${id}/gui`, { ngayGui }).expect(201)).body.status).toBe('DA_GUI');
      return id;
    };

    const c1 = await newContract('HĐ-BS-01', '1000000000');
    const line = await addLine(c1.versions[0].id, c1.parts[0].id, 'Bê tông thân trụ giả lập', '500');
    await activateViaApi(t.app, editor, director, c1.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await confirmRegime(c1.id);
    await accept(c1.id, '2026-09-20', [{ dongBoqKey: line, khoiLuong: '100' }]);
    periodOwn = await sendPeriod(c1.id, '2026-10-01');

    const cj = await newContract('HĐ-BS-LD', '1000000000');
    const l1 = await addLine(cj.versions[0].id, cj.parts[0].id, 'Kết cấu nhịp giả lập — thành viên đứng đầu', '300');
    const l2 = await addLine(cj.versions[0].id, cj.parts[0].id, 'Mố trụ giả lập — 368', '200');
    const leadMember = (await api(t.app, editor).post(`/hop-dong/${cj.id}/lien-danh/thanh-vien`, { doiTacId: leadId, vaiTro: 'DUNG_DAU', giaTri: '600000000' }).expect(201)).body.id;
    const selfMember = (await api(t.app, editor).post(`/hop-dong/${cj.id}/lien-danh/thanh-vien`, { doiTacId: selfId, vaiTro: 'THANH_VIEN', giaTri: '400000000' }).expect(201)).body.id;
    await api(t.app, editor).put(`/phien-ban/${cj.versions[0].id}/lien-danh/pham-vi`, { thanhVienId: leadMember, dongBoq: [l1] }).expect(200);
    await api(t.app, editor).put(`/phien-ban/${cj.versions[0].id}/lien-danh/pham-vi`, { thanhVienId: selfMember, dongBoq: [l2] }).expect(200);
    await activateViaApi(t.app, editor, director, cj.versions[0].id, { ngayHieuLuc: '2026-08-01' });
    await confirmRegime(cj.id);
    await accept(cj.id, '2026-09-25', [{ dongBoqKey: l1, khoiLuong: '100' }, { dongBoqKey: l2, khoiLuong: '50' }]);
    periodJv = await sendPeriod(cj.id, '2026-10-05');

    const diary = (date: string, status: 'DA_XAC_NHAN' | 'CHO_XAC_NHAN' | 'NHAP', correctsDiaryId?: string) =>
      t.prisma.siteDiary.create({ data: { projectId: pMain, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('nk-bs'), ...(correctsDiaryId ? { correctsDiaryId, correctionReason: 'Đính chính giả lập' } : {}) } });
    for (const date of ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-07']) await diary(date, 'DA_XAC_NHAN');
    await diary('2026-12-10', 'CHO_XAC_NHAN');
    await diary('2026-12-11', 'NHAP');
    const confirmed = await diary('2026-12-15', 'DA_XAC_NHAN');
    await diary('2026-12-15', 'CHO_XAC_NHAN', confirmed.id);
    await t.prisma.stopWorkOrder.create({ data: { projectId: pMain, reason: 'Dừng giả lập TQ-3', status: 'DA_CHO_THI_CONG_LAI', issuedAt: day('2026-12-12'), resumedAt: day('2026-12-13') } });
    await t.prisma.scheduleSetting.create({ data: { projectId: pMain, holidays: ['2026-12-14'] } });

    const cash = (date: string, direction: 'THU' | 'CHI', amount: bigint, cancelled = false) =>
      t.prisma.cashEntry.create({ data: { projectId: pMain, contractId: c1.id, partnerId: investorId, direction, date: day(date), amount, documentRef: uniq('CT-BS'), ...(cancelled ? { cancelledAt: new Date() } : {}) } });
    await cash('2026-03-10', 'THU', 10n * TR);
    await cash('2026-12-15', 'CHI', 4n * TR);
    await cash('2026-12-20', 'THU', 99n * TR);
    await cash('2025-12-01', 'THU', 77n * TR);
    await cash('2026-06-01', 'THU', 3n * TR, true);

    const codes = await t.prisma.costCode.findMany({ where: { code: { in: ['VL', 'NC'] } }, select: { id: true, code: true } });
    const codeId = Object.fromEntries(codes.map((code) => [code.code, code.id]));
    if (!codeId.VL || !codeId.NC) throw new Error('Thiếu khoản mục VL hoặc NC trong danh mục chi phí.');
    const budget = await t.prisma.costBudget.create({ data: { projectId: pCostA, version: 0, status: 'DA_DUYET', effectiveDate: day('2026-10-01'), createdById: costLead.id } });
    await t.prisma.costBudgetLine.createMany({ data: [
      { projectId: pCostA, budgetId: budget.id, costCodeId: codeId.VL, amount: 50n * TR },
      { projectId: pCostA, budgetId: budget.id, costCodeId: codeId.NC, amount: 20n * TR },
    ] });
    await t.prisma.costEntry.create({ data: { projectId: pCostA, entryDate: day('2026-12-05'), costCodeId: codeId.VL, amount: 8n * TR, source: 'NHAP_TAY', description: 'Vật liệu giả lập TQ-3', reference: 'PC-TQ3' } });
  }, 180_000);

  afterAll(async () => {
    if (t) await t.prisma.appSetting.deleteMany({ where: { key: 'tongQuan' } });
    await t?.close();
  });

  it('D.6 số 1: lưới 14 ngày — nghỉ, dừng, bản gốc; đính chính không đổi ô; nhắc chỉ huy trưởng đúng một lần', async () => {
    const first = (await supplement(director, 'soNgay=14').expect(200)).body;
    const grid = first.nhatKy.duAn.find((row: { duAnId: string }) => row.duAnId === pMain);
    expect(grid.o).toHaveLength(14);
    const cell = (iso: string) => grid.o.find((item: { ngay: string }) => String(item.ngay).startsWith(iso)).trangThai;
    expect(cell('2026-12-07')).toBe('DA_XAC_NHAN');
    expect(cell('2026-12-08')).toBe('KHONG_CO');
    expect(cell('2026-12-09')).toBe('KHONG_CO');
    expect(cell('2026-12-10')).toBe('CHO_XAC_NHAN');
    expect(cell('2026-12-11')).toBe('NHAP');
    expect(cell('2026-12-12')).toBe('NGAY_NGHI');
    expect(cell('2026-12-13')).toBe('NGAY_NGHI');
    expect(cell('2026-12-14')).toBe('NGAY_NGHI');
    expect(cell('2026-12-15')).toBe('DA_XAC_NHAN');
    expect(grid).toMatchObject({ canhBao: true, soNgayThieuLienTiep: 2 });
    const bare = first.nhatKy.duAn.find((row: { duAnId: string }) => row.duAnId === pBare);
    expect(bare.canhBao).toBe(true);

    const reminders = () => t.prisma.reminderNotification.count({ where: { userId: chief.id, key: { startsWith: 'NHAT_KY:thieu-' } } });
    expect(await reminders()).toBe(1);
    await supplement(director, 'soNgay=14').expect(200);
    expect(await reminders()).toBe(1);
    const note = await t.prisma.reminderNotification.findFirst({ where: { userId: chief.id, kind: 'NHAT_KY' } });
    expect(note?.message).toMatch(/thiếu nhật ký/);
    expect(note?.projectId).toBe(pMain);
  }, 60_000);

  it('D.6 số 2: điểm theo trọng số cấu hình; chỉ huy trưởng không vào xếp hạng phải thu', async () => {
    const body = (await supplement(director, 'soNgay=14').expect(200)).body;
    const row = body.chuY.find((item: { duAnId: string }) => item.duAnId === pMain);
    expect(row.diem).toBe(row.co.reduce((sum: number, flag: { trongSo: number }) => sum + flag.trongSo, 0));
    expect(row.co.map((flag: { ma: string }) => flag.ma)).toContain('nhatKyThieu');
    const diaryWeight = row.co.find((flag: { ma: string }) => flag.ma === 'nhatKyThieu').trongSo as number;
    await t.prisma.appSetting.upsert({ where: { key: 'tongQuan' }, create: { key: 'tongQuan', value: { chuY: { nhatKyThieu: 9 } } }, update: { value: { chuY: { nhatKyThieu: 9 } } } });
    try {
      const again = (await supplement(director, 'soNgay=14').expect(200)).body;
      const next = again.chuY.find((item: { duAnId: string }) => item.duAnId === pMain);
      expect(next.diem - row.diem).toBe(9 - diaryWeight);
      expect(again.cauHinh.trongSo.nhatKyThieu).toBe(9);
    } finally {
      await t.prisma.appSetting.deleteMany({ where: { key: 'tongQuan' } });
    }

    const chiefBody = (await supplement(chief).expect(200)).body;
    expect(chiefBody.xepHang.phaiThu.find((item: { duAnId: string }) => item.duAnId === pMain)).toBeUndefined();
    expect(chiefBody.xepHang.giaTriHopDong.some((item: { duAnId: string }) => item.duAnId === pMain)).toBe(true);
    expect(chiefBody.cauHinh.coKhongDung.map((flag: { ma: string }) => flag.ma)).toEqual(expect.arrayContaining(['noPhaiThuQuaHan', 'chiPhiVuotDo']));
    expect(body.xepHang.phaiThu.some((item: { duAnId: string }) => item.duAnId === pMain)).toBe(true);
  }, 60_000);

  it('D.6 số 3: tử số bằng đề nghị + thu hồi + giữ lại của M4, mẫu số bằng đã nghiệm thu; liên danh chỉ phần 368; dự án chưa có sản lượng', async () => {
    const read = async (id: string) => (await api(t.app, director).get(`/thanh-toan/ky/${id}`).expect(200)).body as { tongHop: { giaTriDeNghi: string; tamUng: { thuHoi: string }; giuLai: { giuLai: string } } };
    const before = (view: { tongHop: { giaTriDeNghi: string; tamUng: { thuHoi: string }; giuLai: { giuLai: string } } }) =>
      BigInt(view.tongHop.giaTriDeNghi) + BigInt(view.tongHop.tamUng.thuHoi) + BigInt(view.tongHop.giuLai.giuLai);
    const ownBefore = before(await read(periodOwn));
    const jvBefore = before(await read(periodJv));
    const jvShare = ownShare(jvBefore, {
      direction: 'NHAN_THAU', partyBIsInternal: true,
      members: [
        { id: 'lead', role: 'DUNG_DAU', value: 600_000_000n, isInternal: false },
        { id: 'self', role: 'THANH_VIEN', value: 400_000_000n, isInternal: true },
      ],
    }, null);
    const expectedTu = ownBefore + jvShare;

    const body = (await supplement(director).expect(200)).body;
    const row = body.tyLeDeNghi.duAn.find((item: { duAnId: string }) => item.duAnId === pMain);
    const overview = (await api(t.app, director).get(`/tong-quan?ngay=${AT}`).expect(200)).body;
    const overviewRow = overview.duAn.find((item: { duAnId: string }) => item.duAnId === pMain);
    expect(row.tuSo).toBe(expectedTu.toString());
    expect(row.mauSo).toBe(overviewRow.daNghiemThu368);
    expect(row.tyLePhanVan).toBe(Number(roundMoney(expectedTu * 10_000n, BigInt(row.mauSo))));
    expect(row.nhan).toBeNull();
    expect(jvShare).toBeLessThan(jvBefore);
    const bare = body.tyLeDeNghi.duAn.find((item: { duAnId: string }) => item.duAnId === pBare);
    expect(bare).toMatchObject({ tuSo: '0', mauSo: '0', tyLePhanVan: null, nhan: 'chưa có sản lượng' });
    expect(body.tyLeDeNghi.yNghia).toMatch(/dưới 100%/);
    const accepted = body.chuoiGiaTri.thu.find((item: { ma: string }) => item.ma === 'DA_NGHIEM_THU');
    const contractValue = body.chuoiGiaTri.thu.find((item: { ma: string }) => item.ma === 'GIA_TRI_HOP_DONG');
    expect(accepted.soTien).toBe(overview.tong.daNghiemThu368);
    expect(contractValue.soTien).toBe(overview.tong.giaTriHopDong368);
    // Nghiệm thu nằm ở tháng 9; ô sản lượng tháng của ngày xem (tháng 12) bằng 0.
    expect(body.oSo.sanLuongNghiemThuThang).toBe('0');
  }, 60_000);

  it('D.6 số 4: thiếu nhân công thì không hiện lãi; chốt tháng thì hiện; không dự toán vẫn chưa đủ; tổng chưa gồm N dự án', async () => {
    const read = async () => (await supplement(costLead).expect(200)).body;
    const first = await read();
    const rowA = first.duLieuChiPhi.duAn.find((item: { duAnId: string }) => item.duAnId === pCostA);
    const rowB = first.duLieuChiPhi.duAn.find((item: { duAnId: string }) => item.duAnId === pCostB);
    expect(rowA).toMatchObject({ du: false, lyDo: 'THIEU_KHOAN_MUC', nhan: COST_INCOMPLETE_LABEL, lai: null });
    expect(rowA.khoanMucThieu.map((item: { ma: string }) => item.ma)).toContain('NC');
    expect(rowB).toMatchObject({ du: false, lyDo: 'CHUA_CO_DU_TOAN', nhan: COST_INCOMPLETE_LABEL, lai: null });
    expect(first.duLieuChiPhi.tong).toEqual({ laiGop: null, chuaGom: 2, ghiChu: 'chưa gồm 2 dự án' });

    await t.prisma.profitSnapshot.createMany({ data: [
      { projectId: pCostA, month: day('2026-12-01'), status: 'DA_CHOT' },
      { projectId: pCostB, month: day('2026-12-01'), status: 'DA_CHOT' },
    ] });
    const second = await read();
    const closedA = second.duLieuChiPhi.duAn.find((item: { duAnId: string }) => item.duAnId === pCostA);
    const closedB = second.duLieuChiPhi.duAn.find((item: { duAnId: string }) => item.duAnId === pCostB);
    expect(closedA).toMatchObject({ du: true, lyDo: 'DA_CHOT', nhan: null, lai: '-8000000', khoanMucThieu: [] });
    expect(closedB).toMatchObject({ du: false, lyDo: 'CHUA_CO_DU_TOAN', nhan: COST_INCOMPLETE_LABEL, lai: null });
    expect(second.duLieuChiPhi.tong).toEqual({ laiGop: '-8000000', chuaGom: 1, ghiChu: 'chưa gồm 1 dự án' });
  }, 60_000);

  it('D.6 số 6: tổng 12 tháng bằng sổ quỹ trong kỳ; chỉ huy trưởng nhận null', async () => {
    const body = (await supplement(director).expect(200)).body;
    expect(body.dongTien.thucTe).toHaveLength(12);
    expect(body.dongTien.duBao).toHaveLength(3);
    expect(body.dongTien.thucTe[11].thang).toBe('2026-12');
    expect(body.dongTien.duBao[0].thang).toBe('2027-01');
    const thu = body.dongTien.thucTe.reduce((sum: bigint, month: { thu: string }) => sum + BigInt(month.thu), 0n);
    const chi = body.dongTien.thucTe.reduce((sum: bigint, month: { chi: string }) => sum + BigInt(month.chi), 0n);
    const book = await t.prisma.cashEntry.findMany({ where: { projectId: pMain, cancelledAt: null, date: { gte: day('2026-01-01'), lte: day(AT) } } });
    expect(thu).toBe(book.filter((entry) => entry.direction === 'THU').reduce((sum, entry) => sum + entry.amount, 0n));
    expect(chi).toBe(book.filter((entry) => entry.direction === 'CHI').reduce((sum, entry) => sum + entry.amount, 0n));
    expect(thu).toBe(10n * TR);
    expect(chi).toBe(4n * TR);
    expect((await supplement(chief).expect(200)).body.dongTien).toBeNull();
  }, 60_000);

  it('số ngày lưới không thuộc 7, 14, 30 thì từ chối', async () => {
    await api(t.app, director).get(`/tong-quan/bo-sung?ngay=${AT}&soNgay=10`).expect(400);
  }, 30_000);
});

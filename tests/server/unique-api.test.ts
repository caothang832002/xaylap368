// docs/72: lưu nháp từ lời nói và kế hoạch vốn năm trên PostgreSQL. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('docs/72: API hồ sơ thông minh', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let accountant: TestUser;
  let contractId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Cầu giả lập hồ sơ thông minh');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    const editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập hồ sơ', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập hồ sơ', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, editor, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HD-HS'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    await t.prisma.project.update({ where: { id: projectId }, data: { fundingSource: 'DAU_TU_CONG' } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('soạn giấy không tạo nhật ký; lưu nháp thì có nhật ký và phiếu, dòng còn nhãn đề xuất', async () => {
    const spoken = 'Sáng nắng. 8 công nhân, 1 máy lu. Đổ bê tông mố 4 khối xong, xin nghiệm thu. Không có sự cố. Kiến nghị thêm biển báo.';
    const proposed = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky/goi-giay`, { vanBan: spoken, hopDongId: contractId }).expect(201);
    expect(proposed.body.goi.nhanLuc[0].soLuong).toBe('8');
    expect(proposed.body.goi.phieuYeuCauNghiemThu).toBeTruthy();
    expect(proposed.body.nhaCungCap.goiRaNgoai).toBe(false);
    expect(await t.prisma.siteDiary.count({ where: { projectId } })).toBe(0);

    const saved = await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky/goi-giay/luu`, {
      deXuatId: proposed.body.deXuatId,
      khoaDongBo: `khoa-${proposed.body.deXuatId}`,
      ngay: '2026-12-08',
      ca: 'CA_NGAY',
      hopDongId: contractId,
      luuPhieu: true,
      dieuKienThiCong: proposed.body.goi.dieuKienThiCong,
      thoiTiet: proposed.body.goi.thoiTiet,
      nhanLuc: proposed.body.goi.nhanLuc,
      thietBi: proposed.body.goi.thietBi,
      congViec: proposed.body.goi.congViec,
      suCo: proposed.body.goi.suCo,
      kienNghi: proposed.body.goi.kienNghi,
    }).expect(201);
    const diary = await t.prisma.siteDiary.findUniqueOrThrow({ where: { id: saved.body.nhatKyId }, include: { workLines: true } });
    expect(diary.status).toBe('NHAP');
    expect(diary.workLines[0]?.aiStatus).toBe('DE_XUAT');
    const request = await t.prisma.acceptanceRequest.findUniqueOrThrow({ where: { id: saved.body.yeuCauId } });
    expect(request.note).toMatch(/CHUA-DOI-CHIEU/);
    await api(t.app, engineer).post(`/du-an/${projectId}/nhat-ky/goi-giay`, {}).expect(201);
  });

  it('kế toán lưu kế hoạch vốn và thấy cảnh báo khi nghiệm thu vượt kế hoạch', async () => {
    await api(t.app, engineer).put(`/du-an/${projectId}/von-nam`, { nam: 2026, soTienVnd: '1000000' }).expect(403);
    await api(t.app, accountant).put(`/du-an/${projectId}/von-nam`, { nam: 2026, soTienVnd: '1000000', soNgayCoQuan: null, ghiChu: 'Số giả lập' }).expect(200);
    await t.prisma.acceptanceEvent.create({
      data: { projectId, contractId, recordId: (await t.prisma.acceptanceRecord.create({ data: { projectId, contractId, type: 'CONG_VIEC', number: uniq('BB'), date: new Date('2026-11-01'), status: 'DA_KY', authorId: engineer.id } })).id, acceptedDate: new Date('2026-11-01'), amount: 5_000_000n, lines: [] },
    });
    const view = await api(t.app, accountant).get(`/du-an/${projectId}/von-nam?nam=2026`).expect(200);
    expect(view.body.den).toBe('DO');
    expect(view.body.vuot).toBe(true);
    expect(view.body.keHoachVnd).toBe('1000000');
    expect(view.body.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);
  });

  it('đèn kiểm tra và sổ luật trả lời được, kỹ thuật không xem vốn', async () => {
    const light = await api(t.app, engineer).get(`/du-an/${projectId}/san-sang-kiem-tra`).expect(200);
    expect(['XANH', 'VANG', 'DO', 'CHUA_RO']).toContain(light.body.den);
    expect(light.body.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);
    await api(t.app, engineer).get(`/du-an/${projectId}/von-nam`).expect(403);
    const laws = await api(t.app, engineer).get(`/chuyen-tiep-luat?duAnId=${projectId}`).expect(200);
    expect(laws.body.vanBan.map((row: { ma: string }) => row.ma)).toEqual(expect.arrayContaining(['ND-207-2026', 'ND-254-2025']));
  });
});

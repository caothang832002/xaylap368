// Việc 10 — nghiệm thu M1 trên bộ dữ liệu giả lập (data/gia-lap/m1-du-an-cau-duong.json, docs/40 mục 7).
// Dữ liệu được nạp QUA API bằng đúng vai trò cho từng bước, rồi kiểm lại các kịch bản chính của mục 8
// trên dữ liệu đó. Từng bài 1–20 của mục 8 có bài kiểm thử riêng, tên mang mã yêu cầu:
//   1 CON-01 ........ contracts-boq.test.ts       11 IAM-01 / T01 .. contracts-boq.test.ts, iam-project-scope.test.ts
//   2 CON-03 ........ versions-ceiling.test.ts    12 Tiền ........... money.test.ts
//   3 CON-02 / T02 .. jv-subcontract.test.ts      13 CON-03 ......... versions-ceiling.test.ts
//   4 SUB-01 ........ jv-subcontract.test.ts      14 BOQ phiên bản .. versions-ceiling.test.ts
//   5 Tạm ứng ....... advances-retention.test.ts  15 Làm tròn ....... money.test.ts
//   6 Giữ lại ....... advances-retention.test.ts  16 IAM che giá .... contracts-boq.test.ts
//   7 CASH-03 ....... guarantees-personnel.test.ts 17 PL-13 hóa đơn .. legal-rules-pl13.test.ts
//   8 PL-13 ......... legal-rules-pl13.test.ts    18 PL-21 TC-PL-005  advances-retention.test.ts
//   9 PL-09 ......... guarantees-personnel.test.ts 19 PL-21 TC-PL-006  advances-retention.test.ts
//  10 ORG-03 ........ org-wbs.test.ts             20 PL-09 TC-PL-010  guarantees-personnel.test.ts
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { httpApiClient, loadFakeData, resolveDate, type LoadResult } from '../../app/server/src/seed/fake-data-loader.js';
import { api, createTestApp, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const data = JSON.parse(readFileSync(new URL('../../data/gia-lap/m1-du-an-cau-duong.json', import.meta.url), 'utf8'));

describe('Dữ liệu giả lập M1 (mục 7) đúng kịch bản', () => {
  it('một dự án cầu đường, gói 100 tỷ, 368 nhận 40 tỷ, hai phần, khoảng 50 dòng BOQ có lý trình và trụ, 2 giao thầu, 1 tạm ứng, 4 bảo lãnh', () => {
    expect(data.hopDongNhanThau.giaTri).toBe('100000000000');
    const self = data.hopDongNhanThau.lienDanh.find((m: { doiTac: string }) => m.doiTac === 'xl368');
    expect(self.giaTri).toBe('40000000000');
    expect(data.hopDongNhanThau.phan.map((p: { loaiGia: string }) => p.loaiGia)).toEqual(['TRON_GOI', 'DON_GIA_DIEU_CHINH']);
    expect(data.hopDongNhanThau.boq).toHaveLength(50);
    expect(data.hangMuc.filter((w: { loai: string }) => w.loai === 'TRU').length).toBeGreaterThanOrEqual(8);
    expect(data.hangMuc.every((w: { lyTrinhTu?: string }) => /^Km\d+\+\d{3}$/.test(w.lyTrinhTu ?? ''))).toBe(true);
    expect(data.hopDongGiaoThau).toHaveLength(2);
    expect(data.baoLanh).toHaveLength(4);
    expect(data.baoLanh.filter((g: { ngayHetHan: string }) => g.ngayHetHan === 'HOM_NAY+10')).toHaveLength(1);
    // Không có dữ liệu thật: mã số thuế giả bắt đầu bằng "00" (không có mã tỉnh 00).
    expect(data.doiTac.every((p: { maSoThue: string }) => p.maSoThue.startsWith('00'))).toBe(true);
  });

  it('ngày tương đối HOM_NAY+n', () => {
    expect(resolveDate('HOM_NAY+10', new Date('2026-11-26T08:00:00Z'))).toBe('2026-12-06');
    expect(resolveDate('2026-08-01', new Date())).toBe('2026-08-01');
  });
});

describe.skipIf(!hasDatabase)('Nghiệm thu M1 trên dữ liệu giả lập', () => {
  let t: TestApp;
  let result: LoadResult;
  const tokens: Record<string, TestUser> = {};
  const today = new Date();
  const todayText = today.toISOString().slice(0, 10);

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    const port = (t.app.getHttpServer().address() as AddressInfo).port;
    const client = httpApiClient(`http://127.0.0.1:${port}/api`);
    const password = 'mat-khau-kiem-thu';
    const adminName = uniq('nap-du-lieu');
    await t.prisma.user.create({
      data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } },
    });
    const suffix = `.${uniq('kt')}`;
    result = await loadFakeData(client, await client.login(adminName, password), data, { today, suffix, password });
    for (const [role, username] of Object.entries(result.taiKhoan)) {
      tokens[role] = { id: '', token: await client.login(username, password) };
    }
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('CON-01: hợp đồng hai phần (trọn gói, đơn giá điều chỉnh), 50 dòng BOQ đã hiệu lực, gắn hạng mục có lý trình', async () => {
    const boq = (await api(t.app, tokens.PHONG_HOP_DONG).get(`/hop-dong/${result.hopDongNhanThauId}/boq?ngay=${todayText}`).expect(200)).body;
    expect(boq.phienBan.status).toBe('HIEU_LUC');
    expect(boq.dong).toHaveLength(50);
    expect(new Set(boq.dong.map((l: { part: { priceType: string } }) => l.part.priceType))).toEqual(new Set(['TRON_GOI', 'DON_GIA_DIEU_CHINH']));
    expect(boq.dong.every((l: { wbsNodeId: string | null }) => l.wbsNodeId)).toBe(true);
    const tree = (await api(t.app, tokens.CHI_HUY_TRUONG).get(`/du-an/${result.duAnId}/hang-muc`).expect(200)).body;
    const bridge = tree.find((n: { code: string }) => n.code === 'CAU-1');
    expect(bridge.children.map((c: { code: string }) => c.code)).toEqual(expect.arrayContaining(['M1', 'T1', 'T5', 'M2']));
    expect(bridge.children.find((c: { code: string }) => c.code === 'T1').lyTrinh).toMatch(/^Km1\+\d{3}$/);
  });

  it('CON-02 / T02: báo cáo chỉ hiện 40 tỷ của 368; liên danh đối chiếu hợp lệ', async () => {
    const report = (await api(t.app, tokens.BAN_GIAM_DOC).get(`/du-an/${result.duAnId}/bao-cao/gia-tri`).expect(200)).body;
    expect(report.tongGiaTri368).toBe('40000000000');
    const jv = (await api(t.app, tokens.PHONG_HOP_DONG).get(`/hop-dong/${result.hopDongNhanThauId}/lien-danh`).expect(200)).body;
    expect(jv.doiChieu.hopLe).toBe(true);
  });

  it('SUB-01: hai hợp đồng giao thầu đã hiệu lực, không dòng nào vượt khối lượng của 368', async () => {
    const summary = (await api(t.app, tokens.PHONG_HOP_DONG).get(`/hop-dong/${result.hopDongNhanThauId}/giao-thau`).expect(200)).body;
    expect(summary.hopDongGiaoThau).toHaveLength(2);
    expect(summary.dong.some((d: { daGiaoThau: string }) => d.daGiaoThau !== '0.0000')).toBe(true);
    expect(summary.dong.every((d: { vuot: boolean }) => !d.vuot)).toBe(true);
    // Giao thêm vượt phần của 368 thì bị chặn.
    const sub = (await api(t.app, tokens.PHONG_HOP_DONG).get(`/hop-dong/${result.hopDongGiaoThauIds[0]}`).expect(200)).body;
    const line = (await api(t.app, tokens.PHONG_HOP_DONG).get(`/hop-dong/${sub.id}/boq`).expect(200)).body.dong[0];
    const amendment = await api(t.app, tokens.PHONG_HOP_DONG).post(`/hop-dong/${sub.id}/phu-luc`, { so: 'PL-vuot', giaTri: '1' }).expect(201);
    const copied = (await api(t.app, tokens.PHONG_HOP_DONG).get(`/hop-dong/${sub.id}/boq?phienBanId=${amendment.body.id}`).expect(200)).body.dong;
    const same = copied.find((l: { lineKey: string }) => l.lineKey === line.lineKey);
    await api(t.app, tokens.PHONG_HOP_DONG).patch(`/boq/${same.id}`, { khoiLuong: '241' }).expect(400);
  });

  it('Tạm ứng, PL-21: tạm ứng 15% có bảo lãnh tạm ứng còn hiệu lực, các kiểm tra đều đạt; số dư 15 tỷ', async () => {
    const advances = (await api(t.app, tokens.KE_TOAN).get(`/hop-dong/${result.hopDongNhanThauId}/tam-ung`).expect(200)).body;
    expect(advances).toHaveLength(1);
    expect(advances[0]).toMatchObject({ daCap: '15000000000', soDu: '15000000000' });
    expect(advances[0].kiemTraPhapLy.every((c: { outcome: string }) => c.outcome === 'DAT')).toBe(true);
  });

  it('CASH-03: bốn bảo lãnh; đúng một bảo lãnh còn 10 ngày hết hạn được nhắc ở mốc 15 ngày; hạn mức tính đúng', async () => {
    const book = (await api(t.app, tokens.KE_TOAN).get(`/bao-lanh?duAnId=${result.duAnId}`).expect(200)).body;
    expect(book).toHaveLength(4);
    const board = (await api(t.app, tokens.KE_TOAN).get(`/nhac-han?ngay=${todayText}`).expect(200)).body;
    const guaranteeItems = board.muc.filter((m: { loai: string; duAnId: string }) => m.loai === 'BAO_LANH' && m.duAnId === result.duAnId);
    expect(guaranteeItems).toHaveLength(1);
    expect(guaranteeItems[0].muc).toEqual({ kind: 'MOC', moc: 15, daysLeft: 10 });
    expect(book.find((g: { type: string }) => g.type === 'DU_THAU').trangThaiThucTe).toBe('DA_THU_HOI');
  });

  it('IAM-01 / T01, mục 5: chỉ huy trưởng không thấy đơn giá giao thầu, không thấy dự án khác', async () => {
    const sub = (await api(t.app, tokens.CHI_HUY_TRUONG).get(`/hop-dong/${result.hopDongGiaoThauIds[0]}/boq`).expect(200)).body;
    expect(sub.dong.every((l: { unitPrice: unknown; daCheDonGia: boolean }) => l.unitPrice === null && l.daCheDonGia)).toBe(true);
    expect(sub.tong).toBeNull();
    const main = (await api(t.app, tokens.CHI_HUY_TRUONG).get(`/hop-dong/${result.hopDongNhanThauId}/boq`).expect(200)).body;
    expect(main.dong[0].unitPrice).not.toBeNull();
    const projects = (await api(t.app, tokens.CHI_HUY_TRUONG).get('/du-an').expect(200)).body;
    expect(projects.map((p: { id: string }) => p.id)).toEqual([result.duAnId]);
  });

  it('PL-13: hợp đồng ký sau mốc nhưng đóng thầu trước mốc → gợi ý cần xem xét; chưa xác nhận thì chặn phát hành hồ sơ thanh toán', async () => {
    const block = (await api(t.app, tokens.GIAM_DOC_DU_AN).get(`/hop-dong/${result.hopDongNhanThauId}/quy-dinh-ap-dung`).expect(200)).body;
    expect(block.goiY.goiY).toBe('CAN_XEM_XET');
    const gates = (await api(t.app, tokens.GIAM_DOC_DU_AN).get(`/hop-dong/${result.hopDongNhanThauId}/rang-buoc`).expect(200)).body;
    expect(gates.phatHanhHoSoThanhToan.choPhep).toBe(false);
    expect(gates.lapHoaDon.choPhep).toBe(true);
  });

  it('PL-09: chỉ huy trưởng giả lập đủ điều kiện hạng II; chờ người có trách nhiệm kết luận', async () => {
    const people = (await api(t.app, tokens.GIAM_DOC_DU_AN).get(`/du-an/${result.duAnId}/nhan-su`).expect(200)).body;
    const cht = people.find((p: { role: string }) => p.role === 'CHI_HUY_TRUONG');
    expect(cht.assessment).toBe('CHO_DANH_GIA');
    expect(cht.canhBao.filter((c: { outcome: string }) => c.outcome === 'CANH_BAO')).toEqual([]);
  });
});

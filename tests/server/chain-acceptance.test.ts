// TQ-2 (docs/46, mục "Tổng quan lãnh đạo và bản chạy thử"): bài nghiệm thu TOÀN CHUỖI trên bộ dữ liệu giả lập — bộ M1 rồi
// data/gia-lap/chuoi-toan-trinh.json, nạp QUA API bằng đúng vai trò từng bước (người lập không tự duyệt). Kiểm lại cả chuỗi:
// 30 ngày nhật ký → 3 đợt nghiệm thu → 2 kỳ thanh toán (trừ tạm ứng, giữ lại) → hóa đơn → thu tiền một phần → công nợ phần 368;
// đề xuất vật tư → đơn mua → nhập kho → đối chiếu ba chiều → xuất kho có một lần vượt định mức; và màn hình tổng quan cộng đúng.
// Mỗi phân hệ đã có bài kiểm thử riêng mang mã yêu cầu; bài này kiểm các phân hệ NỐI với nhau đúng trên cùng một bộ dữ liệu.
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { dayAt, loadChainData, workOfDay, type ChainResult } from '../../app/server/src/seed/fake-chain-loader.js';
import { httpApiClient, loadFakeData, type LoadResult } from '../../app/server/src/seed/fake-data-loader.js';
import { api, createTestApp, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const m1Data = JSON.parse(readFileSync(new URL('../../data/gia-lap/m1-du-an-cau-duong.json', import.meta.url), 'utf8'));
const data = JSON.parse(readFileSync(new URL('../../data/gia-lap/chuoi-toan-trinh.json', import.meta.url), 'utf8'));

describe('TQ-2: bộ dữ liệu giả lập toàn chuỗi đúng kịch bản của docs/46', () => {
  it('30 ngày nhật ký, 3 đợt nghiệm thu, 2 kỳ thanh toán, hóa đơn, thu tiền một phần, một trường hợp vượt định mức; chỉ có dữ liệu giả', () => {
    expect(data.nhatKy.soNgay).toBe(30);
    expect([dayAt(data.nhatKy.tuNgay, 1), dayAt(data.nhatKy.tuNgay, 30)]).toEqual(['2026-09-01', '2026-09-30']);
    expect([1, 11, 21, 30].map((n) => workOfDay(data.nhatKy.congViec, n).map((w) => w.dong))).toEqual([['DAP_D1'], ['DAP_D1', 'BT_MO_M1'], ['BT_MO_M1', 'CPDD_D1'], ['BT_MO_M1', 'CPDD_D1']]);
    expect(data.nghiemThu).toHaveLength(3);
    expect(data.thanhToan).toHaveLength(2);
    expect(data.thuTien.phanTramCuaKy).toBeGreaterThan(0);
    expect(data.thuTien.phanTramCuaKy).toBeLessThan(100); // thu một phần
    expect(data.kho.xuat).toHaveLength(2);
    // Mọi dòng BOQ dùng trong chuỗi đều có trong hợp đồng của bộ M1.
    for (const spec of Object.values<{ maHieu: string; chua: string }>(data.dongBoq)) {
      expect(m1Data.hopDongNhanThau.boq.filter((l: { maHieu: string; noiDung: string }) => l.maHieu === spec.maHieu && l.noiDung.includes(spec.chua))).toHaveLength(1);
    }
    // Không có dữ liệu thật: tài khoản, kho, vật tư đều ghi rõ là giả lập; không có chuỗi nào giống số điện thoại, số căn cước, số tài khoản.
    expect(data.nguoiDung.every((u: { tenDangNhap: string; hoTen: string }) => u.tenDangNhap.endsWith('.gialap') && u.hoTen.includes('giả lập'))).toBe(true);
    expect([data.kho.ten, ...data.kho.vatTu.map((m: { ten: string }) => m.ten)].every((name: string) => name.includes('giả lập'))).toBe(true);
    const text = readFileSync(new URL('../../data/gia-lap/chuoi-toan-trinh.json', import.meta.url), 'utf8');
    expect(text).not.toMatch(/\b0\d{9,11}\b/);
    expect(text).not.toMatch(/"[^"]*\b\d{12,}\b[^"]*"/);
    // M13-9b: tổ đội, công nhân, máy đều ghi rõ là giả lập; công nhân không có trường căn cước, điện thoại, tài khoản (PL-17).
    const nc = data.nhanCongMay;
    expect([...nc.toDoi.map((x: { ten: string }) => x.ten), ...nc.congNhan.map((x: { hoTen: string }) => x.hoTen), ...nc.may.map((x: { ten: string }) => x.ten)].every((n: string) => n.includes('giả lập'))).toBe(true);
    expect(nc.congNhan.every((w: Record<string, unknown>) => Object.keys(w).every((k) => ['khoa', 'ma', 'hoTen', 'toDoi', 'nghe', 'bac', 'loai', 'chungChi'].includes(k)))).toBe(true);
    for (const sh of nc.theChamCong) expect(Object.keys(data.dongBoq)).toContain(sh.dong);
    // M12-7e: phần tiến độ – chi phí chỉ dùng các dòng BOQ đã khai; dự toán và bút toán ghi rõ là giả lập.
    const sc = data.tienDoChiPhi;
    for (const t of sc.tienDo.congViec) for (const k of t.dongBoq ?? []) expect(Object.keys(data.dongBoq)).toContain(k);
    expect([...sc.duToan.dong.map((d: { ghiChu: string }) => d.ghiChu), ...sc.soChiPhi.map((e: { moTa: string }) => e.moTa)].every((s: string) => s.includes('giả lập'))).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('TQ-2: nghiệm thu toàn chuỗi trên dữ liệu giả lập (PostgreSQL)', () => {
  let t: TestApp;
  let m1: LoadResult;
  let chain: ChainResult;
  const tokens: Record<string, TestUser> = {};
  const today = new Date().toISOString().slice(0, 10);
  const get = async (role: string, url: string) => (await api(t.app, tokens[role]).get(url).expect(200)).body;

  beforeAll(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    const port = (t.app.getHttpServer().address() as AddressInfo).port;
    const client = httpApiClient(`http://127.0.0.1:${port}/api`);
    const password = 'mat-khau-kiem-thu';
    const adminName = uniq('nap-chuoi');
    await t.prisma.user.create({ data: { username: adminName, fullName: 'Nạp dữ liệu', passwordHash: await hashPassword(password), roles: { create: { role: 'QUAN_TRI', projectId: null } } } });
    const adminToken = await client.login(adminName, password);
    const suffix = `.${uniq('ch')}`;
    m1 = await loadFakeData(client, adminToken, m1Data, { today: new Date(), suffix, password });
    chain = await loadChainData(client, adminToken, m1, m1Data, data, { suffix, password });
    for (const [role, username] of Object.entries({ ...m1.taiKhoan, ...chain.taiKhoan })) tokens[role] = { id: '', token: await client.login(username, password) };
  }, 300_000);

  afterAll(async () => {
    await t?.close();
  });

  it('nhật ký: 30 bản của 30 ngày liên tục, 28 bản chỉ huy trưởng đã xác nhận, 2 bản cuối còn chờ; bản đã xác nhận không sửa được', async () => {
    expect(chain.nhatKyIds).toHaveLength(30);
    const list = (await get('GIAM_DOC_DU_AN', `/du-an/${m1.duAnId}/nhat-ky`)) as { id: string; status: string; date: string }[];
    expect(list).toHaveLength(30);
    expect(list.filter((d) => d.status === 'DA_XAC_NHAN')).toHaveLength(28);
    expect(list.filter((d) => d.status === 'CHO_XAC_NHAN').map((d) => d.id).sort()).toEqual([...chain.nhatKyChoXacNhanIds].sort());
    expect(new Set(list.map((d) => d.date.slice(0, 10))).size).toBe(30);
    await api(t.app, tokens.KY_THUAT_HIEN_TRUONG).put(`/nhat-ky/${chain.nhatKyIds[0]}`, { congViec: [] }).expect(409);
    // Người lập không tự xác nhận nhật ký của mình.
    await api(t.app, tokens.KY_THUAT_HIEN_TRUONG).post(`/nhat-ky/${chain.nhatKyChoXacNhanIds[0]}/xac-nhan`).expect(403);
  });

  it('nghiệm thu → ba mốc: 3 biên bản đã ký; đã nghiệm thu 882.120.000 đồng, sinh 3 nghĩa vụ lập hóa đơn (PL-10)', async () => {
    for (const id of chain.bienBanIds) expect((await get('CHI_HUY_TRUONG', `/nghiem-thu/bien-ban/${id}`)).status).toBe('DA_KY');
    const summary = await get('KE_TOAN', `/hop-dong/${m1.hopDongNhanThauId}/dong-tien/tong-hop`);
    // 4.000 m3 đắp nền × 128.500 + 400 m3 cấp phối × 462.300 + 80 m3 bê tông mố × 2.290.000.
    expect(summary.daNghiemThu).toBe('882120000');
    expect(summary.nghiaVuHoaDon).toMatchObject({ soChoLap: 3, giaTriChoLap: '882120000' });
    expect(summary.hoaDon).toMatchObject({ soHoaDon: 1, truocThue: '257000000', thue: '20560000', tong: '277560000' });
    expect(summary.thuChi).toMatchObject({ soLan: 1, tong: chain.soTienDaThu, chuaPhanBo: '0' });
    expect(chain.soTienDaThu).toBe('115650000'); // 60% của 192.750.000
  });

  it('thanh toán: kỳ 1 đã chốt, kỳ 2 đã gửi; phần mềm trừ thu hồi tạm ứng 20% và giữ lại 5%; phần trọn gói theo tỷ lệ; tạm ứng giảm đúng số đã thu hồi', async () => {
    const [p1, p2] = await Promise.all(chain.kyThanhToanIds.map((id) => get('PHONG_HOP_DONG', `/thanh-toan/ky/${id}`)));
    expect(p1).toMatchObject({ periodNo: 1, status: 'DA_CHOT' });
    expect(p1.tongHop).toMatchObject({ giaTriThucHien: '257000000', giaTriDeNghi: '192750000', giaTriDuocChapNhan: '192750000', vuotTran: false, loi: [] });
    expect(p1.tongHop.tamUng).toMatchObject({ soDuTruocKy: '15000000000', thuHoi: '51400000', soDuSauKy: '14948600000' });
    expect(p1.tongHop.giuLai).toMatchObject({ daGiuLaiTruocKy: '0', giuLai: '12850000' });
    expect(p2).toMatchObject({ periodNo: 2, status: 'DA_GUI' });
    // 2.000 m3 đắp nền (257.000.000) + 400 m3 cấp phối (184.920.000) + 50% dòng trọn gói bê tông mố (174.383.500).
    expect(p2.tongHop).toMatchObject({ giaTriThucHien: '616303500', giaTriDeNghi: '462227625', giaTriDuocChapNhan: null, loi: [] });
    expect(p2.tongHop.tamUng).toMatchObject({ soDuTruocKy: '14948600000', thuHoi: '123260700' });
    expect(p2.tongHop.giuLai).toMatchObject({ daGiuLaiTruocKy: '12850000', giuLai: '30815175' });
    expect(p2.tongHop.luyKe).toMatchObject({ giaTriSauThueDenKyNay: '873303500', deNghiDenKyNay: '654977625' });
    const lump = p2.dong.find((r: { lineKey: string }) => r.lineKey === chain.dongBoq.BT_MO_M1);
    expect(lump).toMatchObject({ cachTinh: 'TY_LE', tyLeLuyKe: 5000, amount: '174383500' });
    // Sổ tạm ứng chỉ ghi thu hồi của kỳ ĐÃ CHỐT (kỳ 2 mới gửi, chưa ghi).
    const advances = await get('KE_TOAN', `/hop-dong/${m1.hopDongNhanThauId}/tam-ung`);
    expect(advances[0]).toMatchObject({ daCap: '15000000000', daThuHoi: '51400000', soDu: '14948600000' });
    // Kỳ đã chốt không sửa được.
    await api(t.app, tokens.PHONG_HOP_DONG).put(`/thanh-toan/ky/${chain.kyThanhToanIds[0]}`, { dong: [] }).expect(409);
  });

  it('công nợ: còn phải thu cả hợp đồng 539.327.625; phần của 368 chỉ là phần việc của 368 trong từng kỳ (CON-02), không cộng phần thành viên đứng đầu', async () => {
    const debt = await get('KE_TOAN', `/hop-dong/${m1.hopDongNhanThauId}/cong-no?ngay=2026-11-27`);
    expect(debt).toMatchObject({ loaiCongNo: 'PHAI_THU', laLienDanh: true });
    expect(debt.tong).toMatchObject({ giaTri: '654977625', daThuChi: '115650000', conLai: '539327625' });
    // Kỳ 1 chỉ có việc của thành viên đứng đầu (đường dẫn) nên phần 368 là 0; kỳ 2 có phần cầu của 368 (dòng trọn gói).
    expect(debt.khoan.map((k: { conLai: string; conLai368: string }) => [k.conLai, k.conLai368])).toEqual([['77100000', '0'], ['462227625', '130787625']]);
    expect(debt.phan368).toMatchObject({ conLai: '130787625' });
    await api(t.app, tokens.CHI_HUY_TRUONG).get(`/hop-dong/${m1.hopDongNhanThauId}/cong-no`).expect(403); // chỉ huy trưởng không thấy công nợ
  });

  it('vật tư: đề xuất → đơn mua → nhập kho → hóa đơn khớp ba chiều; tồn đúng; xuất lần 2 vượt định mức ở mức cảnh báo; truy vết ra đơn mua và đề xuất; thủ kho không thấy giá', async () => {
    const order = await get('PHONG_VAT_TU', `/don-mua/${chain.donMuaId}`);
    expect(order).toMatchObject({ trangThai: 'DA_DUYET', tongTruocThue: '75000000', tienThue: '6000000', tong: '81000000' });
    expect(order.dong[0]).toMatchObject({ soLuong: '50.0000', daNhan: '50.0000', conNhan: '0.0000' });
    const invoice = await get('KE_TOAN', `/hoa-don-nha-cung-cap/${chain.hoaDonNhaCungCapId}`);
    expect(invoice).toMatchObject({ trangThai: 'CHO_DUYET', tong: '81000000', doiChieu: { khop: true } });
    // Tồn: nhập 50 tấn, xuất 24 + 13 tấn → còn 13 tấn; giá bình quân bằng giá đơn mua.
    const stock = await get('PHONG_VAT_TU', `/kho/${chain.khoId}/ton`);
    expect(stock.dong).toMatchObject([{ vatTuId: chain.vatTu.ximang, soLuong: '13.0000', giaBinhQuan: '1500000', giaTri: '19500000' }]);
    // Bài kiểm thử 8 của docs/45: thủ kho thấy số lượng, không thấy giá.
    const keeper = await get('THU_KHO', `/kho/${chain.khoId}/ton`);
    expect(keeper).toMatchObject({ daCheGia: true, dong: [{ soLuong: '13.0000', giaBinhQuan: null, giaTri: null }] });
    await api(t.app, tokens.THU_KHO).get(`/don-mua/${chain.donMuaId}`).expect(403);
    // Lần xuất 1 trong định mức, lần xuất 2 làm lũy kế 37 tấn vượt mức được phép 36 tấn (0,4 × 90 m3 nhật ký đã xác nhận): cảnh báo, vẫn ghi sổ.
    const [first, second] = await Promise.all(chain.phieuXuatIds.map((id) => get('THU_KHO', `/phieu-kho/${id}`)));
    expect(first).toMatchObject({ trangThai: 'DA_GHI_SO', dong: [{ soLuong: '24.0000', mucVuotDinhMuc: 0 }] });
    expect(second).toMatchObject({ trangThai: 'DA_GHI_SO', dong: [{ soLuong: '13.0000', mucVuotDinhMuc: 1, duocPhepLucGhiSo: '36.0000', luyKeXuatLucGhiSo: '37.0000' }] });
    const norms = await get('CHI_HUY_TRUONG', `/hop-dong/${m1.hopDongNhanThauId}/dinh-muc/doi-chieu?ngay=2026-11-27`);
    expect(norms.dong).toMatchObject([{ dongBoqKey: chain.dongBoq.BT_MO_M1, dinhMuc: '0.400000', khoiLuongDaXacNhan: '90.0000', duocPhep: '36.0000', daXuat: '37.0000', conDuocDung: '-1.0000', mucVuot: 1 }]);
    // Đề xuất thứ hai (20 tấn) cộng với 50 tấn đã đề xuất vượt nhu cầu 60,92 tấn theo định mức: có cảnh báo và giải trình, đang chờ giám đốc dự án duyệt.
    const pending = await get('GIAM_DOC_DU_AN', `/de-xuat-vat-tu/${chain.deXuatChoDuyetId}`);
    expect(pending).toMatchObject({ trangThai: 'CHO_DUYET', vuotNhuCau: true });
    expect(pending.giaiTrinh).toMatch(/Hao hụt/);
    expect(pending.dong[0].dinhMuc).toMatchObject({ vuot: true, nhuCau: '60.9200', luyKe: '70.0000' });
    await api(t.app, tokens.CHI_HUY_TRUONG).post(`/de-xuat-vat-tu/${chain.deXuatChoDuyetId}/duyet`, {}).expect(403); // người đề xuất không có quyền duyệt
    // Truy vết (bài kiểm thử 7 của docs/45): phiếu xuất → phiếu nhập → đơn mua → đề xuất gốc.
    const trace = await get('THU_KHO', `/phieu-kho/${chain.phieuXuatIds[1]}/truy-vet`);
    expect(trace.dong[0].nguon[0]).toMatchObject({ loai: 'PHIEU_NHAP', phieuNhap: { id: chain.phieuNhapId }, donMua: { id: chain.donMuaId }, deXuat: { id: chain.deXuatId } });
  });

  it('M11-7 (docs/47 mục 10; TC-PL-018, PL-27): thay đổi hợp đồng của bộ giả lập — phát sinh và gia hạn đã gửi, chờ chấp thuận, chưa được thanh toán và chưa đổi ngày mốc; điều chỉnh giá đã chấp thuận; số ở tổng quan bằng số của sổ thay đổi', async () => {
    const detail = (id: string) => get('PHONG_HOP_DONG', `/thay-doi/${id}`);
    const [variation, extension, price] = await Promise.all([chain.thayDoi.phatSinhId, chain.thayDoi.giaHanId, chain.thayDoi.dieuChinhGiaId].map(detail));
    expect(variation).toMatchObject({ loai: 'PHAT_SINH', trangThai: 'DA_GUI', giaTriDeNghi: '44975000', giaTriChapThuan: null, duocThanhToan: false, quaHanThongBao: false });
    expect(variation.dong).toMatchObject([{ dongBoqKey: chain.dongBoq.DAP_D1, khoiLuong: '350.0000', unitPrice: '128500', canCuDonGia: 'DON_GIA_HOP_DONG', amount: '44975000' }]);
    expect(variation.capDuyet).toMatchObject([{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: true }]); // dưới hạn mức: chỉ một cấp
    // Gia hạn: hạn thông báo 25/9 + 28 ngày đã qua mà chưa ghi đã thông báo → nhãn quá hạn (PL-30, chỉ cảnh báo); chưa gắn căn cứ → cảnh báo PL-27.
    expect(extension).toMatchObject({ loai: 'GIA_HAN', trangThai: 'DA_GUI', soNgayDeNghi: 12, soNgayChapThuan: null, hanThongBao: '2026-10-23T00:00:00.000Z', quaHanThongBao: true });
    expect(extension.kiemTraPhapLy.map((k: { maQuyTac: string; ketQua: string }) => [k.maQuyTac, k.ketQua])).toContainEqual(['PL-27-CAN-CU-GIA-HAN', 'CANH_BAO']);
    expect([...variation.kiemTraPhapLy, ...extension.kiemTraPhapLy, ...price.kiemTraPhapLy].every((k: { ketQua: string }) => k.ketQua !== 'CHAN')).toBe(true);
    expect(price).toMatchObject({ loai: 'DIEU_CHINH_GIA', trangThai: 'CHAP_THUAN', giaTriDeNghi: '18500000', giaTriChapThuan: '18500000', duocThanhToan: true });
    // TC-PL-018: chỉ thay đổi đã chấp thuận mới nằm trong danh sách được thanh toán.
    const payable = (await get('PHONG_HOP_DONG', `/hop-dong/${m1.hopDongNhanThauId}/thay-doi/duoc-thanh-toan`)) as { id: string }[];
    expect(payable.map((c) => c.id)).toEqual([chain.thayDoi.dieuChinhGiaId]);
    // PL-27: gia hạn chưa được chấp thuận thì ngày hiện hành của mốc chưa đổi; mốc đã qua ngày nên đang chậm.
    const board = await get('CHI_HUY_TRUONG', `/hop-dong/${m1.hopDongNhanThauId}/moc`);
    const mid = board.moc.find((m: { id: string }) => m.id === chain.thayDoi.mocId);
    expect(mid).toMatchObject({ ma: 'TG-01', ngayGoc: '2026-10-31T00:00:00.000Z', ngayHienHanh: '2026-10-31T00:00:00.000Z', soNgayDaGiaHan: 0, daDat: false, giaHan: [] });
    expect(mid.soNgayCham).toBeGreaterThan(0);
    expect(board).toMatchObject({ soNgayThongBao: 28 });
    expect(board.moc.filter((m: { daDat: boolean; soNgayCham: number }) => !m.daDat && m.soNgayCham > 0)).toHaveLength(1); // mốc hoàn thành hợp đồng (540 ngày) chưa đến hạn
    // Số của tổng quan lấy đúng từ sổ thay đổi: cùng các thay đổi, cùng giá trị đề nghị.
    const register = (await get('BAN_GIAM_DOC', `/du-an/${m1.duAnId}/thay-doi`)) as { loai: string; trangThai: string; giaTriDeNghi: string; soNgayDeNghi: number }[];
    const waiting = register.filter((c) => ['CHO_DUYET', 'DA_DUYET', 'DA_GUI'].includes(c.trangThai));
    const row = ((await get('BAN_GIAM_DOC', '/tong-quan')).duAn as Record<string, unknown>[]).find((r) => r.duAnId === m1.duAnId)!;
    expect(row.phatSinhChoChapThuan).toBe(waiting.filter((c) => c.loai === 'PHAT_SINH').reduce((sum, c) => sum + BigInt(c.giaTriDeNghi), 0n).toString());
    expect(row.soNgayGiaHanChoChapThuan).toBe(waiting.filter((c) => c.loai === 'GIA_HAN').reduce((sum, c) => sum + c.soNgayDeNghi, 0));
    // Các kỳ thanh toán đã lập không đổi vì thay đổi: kỳ 2 vẫn chưa có khoản nào theo thay đổi.
    const p2 = await get('PHONG_HOP_DONG', `/thanh-toan/ky/${chain.kyThanhToanIds[1]}`);
    expect(p2.tongHop).toMatchObject({ giaTriDeNghi: '462227625', phatSinhDaDuyet: '0', dieuChinhGia: '0' });
  }, 60_000);

  it('M12-7e (docs/48 mục 6.4–6.6): tiến độ của bộ giả lập — bản đang dùng có baseline 0 đã duyệt, % thực tế lấy từ nhật ký đã xác nhận, một việc lệch baseline, mốc gắn mốc hợp đồng', async () => {
    const sc = chain.tienDoChiPhi!;
    expect(sc).not.toBeNull();
    const list = (await get('CHI_HUY_TRUONG', `/du-an/${m1.duAnId}/tien-do`)) as { id: string; trangThai: string }[];
    expect(list.map((s) => [s.id, s.trangThai])).toEqual([[sc.tienDoId, 'DANG_DUNG']]);
    const baseline = await get('GIAM_DOC_DU_AN', `/baseline-tien-do/${sc.baselineId}`);
    expect(baseline).toMatchObject({ trangThai: 'DA_DUYET', tienDoId: sc.tienDoId });
    expect(baseline.dong).toHaveLength(data.tienDoChiPhi.tienDo.congViec.length);
    type Row = { id: string; loai: string; tyLeThucTePhanVan: number; baselineKetThuc: string | null; ketThuc: string; lechKetThucNgay: number | null; quaHan: boolean; mocHopDong: { id: string } | null; khoiLuong: { daXacNhan: string }[] };
    const p = (await get('CHI_HUY_TRUONG', `/tien-do/${sc.tienDoId}/tinh-hinh?ngay=2026-11-27`)) as { soVoi: { loai: string; baseline: { id: string; so: number } | null }; congViec: Row[]; tongHop: { soViecCham: number } };
    expect(p.soVoi.baseline).toMatchObject({ id: sc.baselineId, so: 0 });
    const row = (key: string) => p.congViec.find((c) => c.id === sc.congViec[key])!;
    // Nhật ký đã xác nhận (28 ngày đầu): 4.000 m3 đắp nền / 6.250,5; 480 m3 cấp phối / 1.125,75; 90 m3 bê tông mố / 152,3 — làm tròn xuống phần vạn.
    expect(row('DAP_D1')).toMatchObject({ tyLeThucTePhanVan: 6399, quaHan: true, khoiLuong: [{ daXacNhan: '4000.0000' }] });
    expect(row('CPDD_D1')).toMatchObject({ tyLeThucTePhanVan: 4263, baselineKetThuc: '2026-12-10T00:00:00.000Z', ketThuc: '2026-12-20T00:00:00.000Z', lechKetThucNgay: 10 });
    expect(row('BT_MO_M1')).toMatchObject({ tyLeThucTePhanVan: 5909 });
    expect(row('MOC_D1')).toMatchObject({ loai: 'MOC', mocHopDong: { id: chain.thayDoi.mocId } });
    expect(row('DUONG').loai).toBe('TOM_TAT');
    expect(p.tongHop.soViecCham).toBeGreaterThan(0); // cố ý có việc chậm để trình diễn cảnh báo
  });

  it('M12-7e (docs/48 mục 6.4–6.6): chi phí của bộ giả lập — dự toán đã duyệt, sổ có bút toán kho xuất tự gom và bút toán ghi tay, một ô sắp vượt, một ô vượt; tổng quan có % tiến độ và % chi phí', async () => {
    const sc = chain.tienDoChiPhi!;
    const budget = await get('GIAM_DOC_DU_AN', `/du-toan-chi-phi/${sc.duToanId}`);
    expect(budget).toMatchObject({ trangThai: 'DA_DUYET' });
    const report = await get('GIAM_DOC_DU_AN', `/du-an/${m1.duAnId}/chi-phi/bao-cao?ngay=2026-11-27`);
    // Dự toán 12.255.000.000; thực tế = 37 tấn xi măng xuất kho × 1.500.000 (tự gom từ phiếu xuất) + 227.000.000 ghi tay
    // + 12.340.000 nhân công, ca máy từ hai thẻ chấm công đã duyệt (M13-9b).
    expect(report.tongHop).toMatchObject({ duToan: '12255000000', thucTe: '294840000', tyLeThucHienPhanVan: 241, muc: null });
    const codes = (await get('KE_TOAN', '/khoan-muc-chi-phi')) as { id: string; ma: string }[];
    const code = (ma: string) => codes.find((c) => c.ma === ma)!.id;
    const m1Node = ((await get('KE_TOAN', `/du-an/${m1.duAnId}/chi-phi/so?nguon=KHO_XUAT`)) as { dong: { hangMucId: string; maHangMuc: string; soTien: string }[] }).dong;
    expect(m1Node.every((e) => e.maHangMuc === 'M1')).toBe(true);
    expect(m1Node.map((e) => e.soTien).sort()).toEqual(['19500000', '36000000']);
    const cell = (hangMucId: string | null, ma: string) => report.o.find((x: { hangMucId: string | null; khoanMucId: string }) => x.hangMucId === hangMucId && x.khoanMucId === code(ma));
    expect(cell(m1Node[0].hangMucId, 'VL')).toMatchObject({ duToan: '60000000', thucTe: '55500000', tyLeThucHienPhanVan: 9250, muc: 'VANG' });
    // Hai hợp đồng giao thầu của bộ M1 (9,5 tỷ + 1,05 tỷ) là cam kết ở dòng thầu phụ chung, nằm trong dự toán 11 tỷ.
    expect(cell(null, 'TP')).toMatchObject({ duToan: '11000000000', camKet: '10550000000', muc: null });
    expect(cell(null, 'TC')).toMatchObject({ duToan: '20000000', thucTe: '22500000', tyLeThucHienPhanVan: 11250, muc: 'DO' });
    // Chỉ huy trưởng không xem được số tiền chi phí.
    expect((await get('CHI_HUY_TRUONG', `/du-an/${m1.duAnId}/chi-phi/bao-cao?ngay=2026-11-27`)).tongHop.thucTe).toBeNull();
    // Tổng quan lãnh đạo: dự án giả lập có % tiến độ và % thực hiện chi phí (2,41%); chỉ huy trưởng thấy % tiến độ, % chi phí là null.
    type Row = { duAnId: string; tienDoThucTePhanVan: number | null; tienDoSoViecCham: number | null; chiPhiThucHienPhanVan: number | null };
    const rowOf = async (role: string) => ((await get(role, '/tong-quan?ngay=2026-11-27')).duAn as Row[]).find((r) => r.duAnId === m1.duAnId)!;
    const director = await rowOf('GIAM_DOC_DU_AN');
    expect(director.tienDoThucTePhanVan).toBeGreaterThan(0);
    expect(director.tienDoSoViecCham).toBeGreaterThan(0);
    expect(director.chiPhiThucHienPhanVan).toBe(241);
    const chief = await rowOf('CHI_HUY_TRUONG');
    expect(chief).toMatchObject({ tienDoThucTePhanVan: director.tienDoThucTePhanVan, chiPhiThucHienPhanVan: null });
  });

  it('M13-9b (docs/49 mục 4.9): nhân công và máy của bộ giả lập — duyệt thẻ chấm công tự ghi sổ chi phí; tổ khoán, máy thuê, thẻ chưa duyệt không ghi; nhật ký lấy được từ chấm công', async () => {
    const lab = chain.nhanCongMay!;
    expect(lab).not.toBeNull();
    expect([lab.theChamCongIds.length, lab.theDaDuyetIds.length]).toEqual([4, 3]);
    type Entry = { soTien: string; maNguon: string };
    const ledger = async (nguon: string) => ((await get('KE_TOAN', `/du-an/${m1.duAnId}/chi-phi/so?nguon=${nguon}`)) as { dong: Entry[] }).dong;
    const total = (rows: Entry[]) => rows.reduce((s, r) => s + BigInt(r.soTien), 0n).toString();
    // Mỗi ngày đã duyệt: 2 thợ bê tông × 420.000 + 300.000 + 480.000 = 1.620.000; máy đào 7 giờ × 650.000 = 4.550.000 (giờ chờ không tính).
    const labor = await ledger('CHAM_CONG');
    const machine = await ledger('CA_MAY');
    expect([labor.length, total(labor)]).toEqual([8, '3240000']);
    expect([machine.length, total(machine)]).toEqual([2, '9100000']);
    const sheetOf = (r: Entry) => r.maNguon.split('/')[0];
    expect(new Set([...labor, ...machine].map(sheetOf))).toEqual(new Set([lab.theDaDuyetIds[0], lab.theDaDuyetIds[1]])); // không có thẻ tổ khoán, thẻ chưa duyệt
    expect(await get('KE_TOAN', `/du-an/${m1.duAnId}/chi-phi/thieu-don-gia`)).toEqual([]);
    expect((await api(t.app, tokens.KE_TOAN).post(`/du-an/${m1.duAnId}/chi-phi/so/dung-lai`).expect(201)).body.khop).toBe(true);
    const s = await get('KY_THUAT_HIEN_TRUONG', `/du-an/${m1.duAnId}/nhat-ky/tu-cham-cong?ngay=2026-09-29&ca=CA_NGAY`);
    expect(s.nhanLuc.map((r: { ten: string; soLuong: string }) => [r.ten, r.soLuong])).toEqual([['Tổ khoán rãnh dọc giả lập', '2'], ['Tổ nền đường giả lập', '4']]);
    expect(s.thietBi.map((r: { soLuong: string }) => r.soLuong)).toEqual(['7', '7']);
  });

  it('tổng quan lãnh đạo cộng đúng cả chuỗi cho dự án giả lập: chỉ phần của 368; chỉ huy trưởng không thấy số dòng tiền', async () => {
    const rowOf = async (role: string) => ((await get(role, '/tong-quan')).duAn as Record<string, unknown>[]).find((r) => r.duAnId === m1.duAnId)!;
    const expected = {
      giaTriHopDong368: '40000000000', // 40 tỷ của 368 trong gói 100 tỷ
      daNghiemThu368: '352848000', // 40% của 882.120.000
      daXuatHoaDon368: '111024000', // 40% của 277.560.000
      daThu368: '46260000', // 40% của 115.650.000
      conPhaiThu368: '130787625', // theo phần việc của từng kỳ, khớp báo cáo công nợ
      phaiThuQuaHan368: '130787625', // hạn thanh toán của cả hai kỳ đều đã qua
      tamUngNhanChuaThuHoi368: '5979440000', // 40% của 14.948.600.000
      baoLanhSapHetHan: 1, baoLanhQuaHan: 0, nhatKyChoXacNhan: 2, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 0, coLienDanh: true,
      // M11-7: 350 m3 đắp bù × 128.500 chờ chấp thuận; một gia hạn 12 ngày chờ chấp thuận; mốc thông xe kỹ thuật 31/10/2026 chưa đạt.
      phatSinhChoChapThuan: '44975000', soPhatSinhChoChapThuan: 1, giaHanChoChapThuan: 1, soNgayGiaHanChoChapThuan: 12, mocQuaHan: 1,
    };
    expect(await rowOf('GIAM_DOC_DU_AN')).toMatchObject(expected);
    expect(await rowOf('BAN_GIAM_DOC')).toMatchObject(expected);
    const debt = await get('GIAM_DOC_DU_AN', `/du-an/${m1.duAnId}/cong-no?ngay=${today}`);
    expect(debt.phaiThu).toMatchObject({ conLai368: expected.conPhaiThu368, quaHan368: expected.phaiThuQuaHan368 });
    expect(await rowOf('CHI_HUY_TRUONG')).toMatchObject({ giaTriHopDong368: '40000000000', daNghiemThu368: null, daThu368: null, conPhaiThu368: null, phaiThuQuaHan368: null, tamUngGiaoChuaThuHoi: null, nhatKyChoXacNhan: 2, vuotDinhMucCanhBao: 1, phatSinhChoChapThuan: '44975000', giaHanChoChapThuan: 1, mocQuaHan: 1 });
  }, 60_000);
});

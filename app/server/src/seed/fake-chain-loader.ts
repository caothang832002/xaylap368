// TQ-2 (docs/46): nạp bộ dữ liệu giả lập TOÀN CHUỖI (data/gia-lap/chuoi-toan-trinh.json) nối tiếp bộ M1, QUA API của máy chủ bằng
// tài khoản đúng vai trò cho từng bước — nhật ký (kỹ thuật lập, chỉ huy trưởng xác nhận) → nghiệm thu (kỹ thuật lập, chỉ huy
// trưởng ký) → kỳ thanh toán (phòng hợp đồng lập, giám đốc dự án duyệt, kế toán chốt) → hóa đơn → thu tiền một phần; đề xuất vật
// tư → đơn mua → nhập kho → hóa đơn nhà cung cấp → xuất kho có một lần vượt định mức. Nên mọi quy tắc nghiệp vụ, phân quyền,
// người lập không tự duyệt đều được áp như khi người dùng thật thao tác; KHÔNG ghi thẳng vào cơ sở dữ liệu.
// M11-7 (docs/47 mục 10): thêm thay đổi hợp đồng — một phát sinh và một gia hạn đã gửi, chờ chấp thuận; một điều chỉnh giá đã được
// chấp thuận; một mốc trung gian đã quá hạn. Cũng đi qua API bằng đúng vai trò (phòng hợp đồng lập, giám đốc dự án duyệt).
// Không bật quy tắc pháp lý nào, không đổi trạng thái đối chiếu pháp lý: chỉ là dữ liệu giả của một dự án giả.
// M12-7e (docs/48 mục 6.4–6.6): thêm tiến độ (baseline đã duyệt), dự toán nội bộ đã duyệt, vài bút toán ghi tay — fake-schedule-cost-loader.ts.
import type { ApiClient, LoadResult } from './fake-data-loader.js';
import { loadLaborAndMachines, type LaborSeedResult } from './fake-labor-loader.js';
import { loadScheduleAndCost, type ScheduleCostResult } from './fake-schedule-cost-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface ChainOptions {
  /** Hậu tố thêm vào mã và tên đăng nhập (phải trùng hậu tố đã dùng khi nạp bộ M1). */
  suffix: string;
  password: string;
}

export interface ChainResult {
  nhatKyIds: string[];
  nhatKyChoXacNhanIds: string[];
  bienBanIds: string[];
  kyThanhToanIds: string[];
  hoaDonId: string;
  thuTienId: string;
  soTienDaThu: string;
  khoId: string;
  deXuatId: string;
  deXuatChoDuyetId: string;
  donMuaId: string;
  phieuNhapId: string;
  phieuXuatIds: string[];
  hoaDonNhaCungCapId: string;
  dongBoq: Record<string, string>;
  vatTu: Record<string, string>;
  taiKhoan: Record<string, string>;
  /** M11-7: thay đổi hợp đồng của bộ dữ liệu giả lập và mốc trung gian. */
  thayDoi: { phatSinhId: string; giaHanId: string; dieuChinhGiaId: string; mocId: string };
  /** M12-7e: tiến độ và chi phí của bộ giả lập (null khi bộ dữ liệu không có khóa `tienDoChiPhi`). */
  tienDoChiPhi: ScheduleCostResult | null;
  /** M13-9b: nhân công và máy của bộ giả lập (null khi bộ dữ liệu không có khóa `nhanCongMay`). */
  nhanCongMay: LaborSeedResult | null;
}

const DAY_MS = 86_400_000;
/** Ngày thứ `n` (tính từ 1) kể từ `from` (YYYY-MM-DD). */
export function dayAt(from: string, n: number): string {
  return new Date(Date.parse(`${from}T00:00:00.000Z`) + (n - 1) * DAY_MS).toISOString().slice(0, 10);
}

/** Các dòng công việc của nhật ký ngày thứ `n` theo kế hoạch trong bộ dữ liệu. */
export function workOfDay(plan: readonly { dong: string; tuNgayThu: number; denNgayThu: number; khoiLuong: string; donVi: string; moTa: string }[], n: number) {
  return plan.filter((w) => n >= w.tuNgayThu && n <= w.denNgayThu);
}

export async function loadChainData(api: ApiClient, adminToken: string, m1: LoadResult, m1Data: Json, data: Json, opts: ChainOptions): Promise<ChainResult> {
  const sfx = opts.suffix;
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const projectId = m1.duAnId;
  const contractId = m1.hopDongNhanThauId;

  // 1. Tài khoản: dùng lại tài khoản của bộ M1, thêm kỹ thuật hiện trường, thủ kho, phòng vật tư.
  const tokens: Record<string, string> = {};
  for (const [role, username] of Object.entries(m1.taiKhoan)) tokens[role] = await api.login(username, opts.password);
  const accounts: Record<string, string> = {};
  for (const u of data.nguoiDung) {
    const username = `${u.tenDangNhap}${sfx}`;
    const created = await call(adminToken, 'POST', '/nguoi-dung', { tenDangNhap: username, hoTen: u.hoTen, matKhau: opts.password });
    await call(adminToken, 'POST', `/nguoi-dung/${created.id}/vai-tro`, { vaiTro: u.vaiTro, duAnId: projectId });
    tokens[u.vaiTro] = await api.login(username, opts.password);
    accounts[u.vaiTro] = username;
  }
  const tok = (role: string) => {
    if (!tokens[role]) throw new Error(`Bộ dữ liệu giả lập thiếu tài khoản vai trò ${role}.`);
    return tokens[role];
  };

  // 2. Các dòng BOQ dùng trong chuỗi (tìm theo mã hiệu và đoạn mô tả), kèm hạng mục của dòng.
  const boq = await call(tok('PHONG_HOP_DONG'), 'GET', `/hop-dong/${contractId}/boq`);
  const lines: Record<string, { lineKey: string; wbsNodeId: string | null; spec: Json }> = {};
  for (const [key, spec] of Object.entries<Json>(data.dongBoq)) {
    const found = boq.dong.find((l: Json) => l.code === spec.maHieu && String(l.description).includes(spec.chua));
    if (!found) throw new Error(`Không tìm thấy dòng BOQ ${spec.maHieu} "${spec.chua}" trong hợp đồng giả lập.`);
    lines[key] = { lineKey: found.lineKey, wbsNodeId: found.wbsNodeId ?? null, spec };
  }
  const line = (key: string) => {
    if (!lines[key]) throw new Error(`Bộ dữ liệu giả lập chưa khai dòng BOQ "${key}".`);
    return lines[key];
  };

  // 3. Quy định áp dụng của hợp đồng (PL-13): giám đốc dự án chọn, pháp chế xác nhận — có xác nhận thì mới gửi được hồ sơ thanh toán.
  await call(tok('GIAM_DOC_DU_AN'), 'PUT', `/hop-dong/${contractId}/quy-dinh-ap-dung`, data.quyDinhApDung);
  await call(tok('PHAP_CHE'), 'POST', `/hop-dong/${contractId}/quy-dinh-ap-dung/xac-nhan`);
  // Thành phần ký nghiệm thu của dự án giả lập: chỉ huy trưởng duyệt nội bộ (tư vấn, chủ đầu tư chưa có tài khoản — việc M8-2).
  await call(tok('CHI_HUY_TRUONG'), 'PUT', `/du-an/${projectId}/nghiem-thu/cau-hinh`, data.nghiemThuCauHinh);

  // 4. Kho, vật tư, định mức; đề xuất → duyệt → đơn mua → duyệt → nhập kho → hóa đơn nhà cung cấp (đối chiếu ba chiều).
  const k = data.kho;
  const warehouse = await call(tok('PHONG_VAT_TU'), 'POST', '/kho', { ma: `${k.ma}${sfx}`, ten: k.ten, loai: 'CONG_TRINH', projectId, diaDiem: k.diaDiem });
  const materials: Record<string, string> = {};
  for (const m of k.vatTu) materials[m.khoa] = (await call(tok('PHONG_VAT_TU'), 'POST', '/vat-tu', { ma: `${m.ma}${sfx}`, ten: m.ten, donVi: m.donVi, nhom: m.nhom })).id;
  const versionId: string = boq.phienBan.id;
  await call(tok('PHONG_VAT_TU'), 'PUT', `/phien-ban/${versionId}/dinh-muc`, { nguon: 'Dữ liệu giả lập', dong: k.dinhMuc.map((n: Json) => ({ dongBoqKey: line(n.dong).lineKey, vatTuId: materials[n.vatTu], dinhMuc: n.dinhMuc })) });

  const requisition = await call(tok('CHI_HUY_TRUONG'), 'POST', `/du-an/${projectId}/de-xuat-vat-tu`, {
    ngay: k.deXuat.ngay, ghiChu: k.deXuat.ghiChu,
    dong: k.deXuat.dong.map((d: Json) => ({ vatTuId: materials[d.vatTu], soLuong: d.soLuong, ngayCan: d.ngayCan, dongBoqKey: line(d.dong).lineKey, hangMucId: line(d.dong).wbsNodeId })),
  });
  await call(tok('CHI_HUY_TRUONG'), 'POST', `/de-xuat-vat-tu/${requisition.id}/gui`);
  await call(tok('GIAM_DOC_DU_AN'), 'POST', `/de-xuat-vat-tu/${requisition.id}/duyet`, {});

  const supplierSpec = m1Data.doiTac.find((p: Json) => p.khoa === k.donMua.nhaCungCap);
  const suppliers = await call(tok('PHONG_VAT_TU'), 'GET', '/nha-cung-cap');
  const supplier = suppliers.find((s: Json) => s.ma === `${supplierSpec?.ma}${sfx}`);
  if (!supplier) throw new Error(`Không tìm thấy nhà cung cấp giả lập "${k.donMua.nhaCungCap}".`);
  const order = await call(tok('PHONG_VAT_TU'), 'POST', `/du-an/${projectId}/don-mua`, {
    ngay: k.donMua.ngay, nhaCungCapId: supplier.id, thueSuatPhanVan: k.donMua.thueSuatPhanVan, ngayGiaoDuKien: k.donMua.ngayGiaoDuKien, dieuKhoanThanhToan: k.donMua.dieuKhoanThanhToan,
    dong: requisition.dong.map((d: Json) => ({ dongDeXuatId: d.id, soLuong: d.soLuong, donGia: k.donMua.donGia })),
  });
  await call(tok('PHONG_VAT_TU'), 'POST', `/don-mua/${order.id}/trinh`);
  await call(tok('GIAM_DOC_DU_AN'), 'POST', `/don-mua/${order.id}/duyet`, {});

  const receipt = await call(tok('THU_KHO'), 'POST', `/kho/${warehouse.id}/phieu`, {
    loai: 'PHIEU_NHAP', ngay: k.nhap.ngay, donMuaId: order.id, soChungTu: k.nhap.soChungTu,
    dong: order.dong.map((d: Json) => ({ dongDonMuaId: d.id, soLuong: d.soLuong, soLo: k.nhap.soLo })),
  });
  await call(tok('THU_KHO'), 'POST', `/phieu-kho/${receipt.id}/ghi-so`);
  const supplierInvoice = await call(tok('KE_TOAN'), 'POST', `/du-an/${projectId}/hoa-don-nha-cung-cap`, {
    donMuaId: order.id, so: k.hoaDonNhaCungCap.so, kyHieu: k.hoaDonNhaCungCap.kyHieu, ngay: k.hoaDonNhaCungCap.ngay, hanThanhToan: k.hoaDonNhaCungCap.hanThanhToan, thueSuatPhanVan: k.donMua.thueSuatPhanVan,
    dong: order.dong.map((d: Json) => ({ dongDonMuaId: d.id, soLuong: d.soLuong, donGia: k.donMua.donGia })),
  });

  // 5. Nhật ký thi công: kỹ thuật hiện trường lập và gửi từng ngày; chỉ huy trưởng xác nhận (trừ mấy ngày cuối để còn việc chờ xác nhận).
  const nk = data.nhatKy;
  const diaryIds: string[] = [];
  const waitingIds: string[] = [];
  for (let n = 1; n <= nk.soNgay; n++) {
    const date = dayAt(nk.tuNgay, n);
    const diary = await call(tok('KY_THUAT_HIEN_TRUONG'), 'POST', `/du-an/${projectId}/nhat-ky`, {
      khoaDongBo: `gia-lap-chuoi${sfx}-${date}`, ngay: date, ca: 'CA_NGAY', hopDongId: contractId, thoiTiet: nk.thoiTiet[(n - 1) % nk.thoiTiet.length], ghiChu: nk.ghiChu,
      congViec: workOfDay(nk.congViec, n).map((w) => {
        const l = line(w.dong);
        return { hangMucId: l.wbsNodeId, dongBoqKey: l.lineKey, viTri: l.spec.viTri, lyTrinhTu: l.spec.lyTrinhTu, lyTrinhDen: l.spec.lyTrinhDen, moTa: w.moTa, khoiLuong: w.khoiLuong, donVi: w.donVi };
      }),
      nhanLuc: nk.nhanLuc, thietBi: nk.thietBi,
    });
    await call(tok('KY_THUAT_HIEN_TRUONG'), 'POST', `/nhat-ky/${diary.id}/gui-xac-nhan`);
    diaryIds.push(diary.id);
    if (n > nk.soNgay - nk.soNgayCuoiChuaXacNhan) waitingIds.push(diary.id);
    else await call(tok('CHI_HUY_TRUONG'), 'POST', `/nhat-ky/${diary.id}/xac-nhan`, { yKien: nk.yKienXacNhan });
  }

  // 6. Xuất kho cho hạng mục (sau khi nhật ký đã xác nhận, để "được phép dùng" tính đúng): lần cuối làm lũy kế vượt định mức ở mức cảnh báo.
  const issueIds: string[] = [];
  const normLine = line(k.dinhMuc[0].dong);
  for (const x of k.xuat) {
    const issue = await call(tok('THU_KHO'), 'POST', `/kho/${warehouse.id}/phieu`, {
      loai: 'PHIEU_XUAT', ngay: x.ngay, doiTuongXuat: 'HANG_MUC', hangMucId: normLine.wbsNodeId, lyDo: x.lyDo,
      dong: [{ vatTuId: materials[k.dinhMuc[0].vatTu], soLuong: x.soLuong, dongBoqKey: normLine.lineKey }],
    });
    await call(tok('THU_KHO'), 'POST', `/phieu-kho/${issue.id}/ghi-so`);
    issueIds.push(issue.id);
  }

  // Đề xuất thứ hai còn CHỜ DUYỆT: cộng với đề xuất trước thì vượt nhu cầu theo định mức nên phải có giải trình (để trình diễn duyệt ít hơn số đề xuất).
  const pending = await call(tok('CHI_HUY_TRUONG'), 'POST', `/du-an/${projectId}/de-xuat-vat-tu`, {
    ngay: k.deXuatChoDuyet.ngay, ghiChu: k.deXuatChoDuyet.ghiChu, giaiTrinh: k.deXuatChoDuyet.giaiTrinh,
    dong: k.deXuatChoDuyet.dong.map((d: Json) => ({ vatTuId: materials[d.vatTu], soLuong: d.soLuong, ngayCan: d.ngayCan, dongBoqKey: line(d.dong).lineKey, hangMucId: line(d.dong).wbsNodeId })),
  });
  await call(tok('CHI_HUY_TRUONG'), 'POST', `/de-xuat-vat-tu/${pending.id}/gui`);

  // 7. Nghiệm thu và kỳ thanh toán xen kẽ: kỳ lập sau đợt nghiệm thu nào thì gồm khối lượng đã nghiệm thu chưa thanh toán đến lúc đó.
  const recordIds: string[] = [];
  const periodIds: string[] = [];
  const periodBodies: Json[] = [];
  for (const [i, nt] of data.nghiemThu.entries()) {
    const record = await call(tok('KY_THUAT_HIEN_TRUONG'), 'POST', `/du-an/${projectId}/nghiem-thu/bien-ban`, {
      hopDongId: contractId, loai: 'CONG_VIEC', so: `${nt.so}${sfx}`, ngay: nt.ngay, viTri: nt.viTri, ketLuan: 'DAT', tonTai: null,
      dong: nt.dong.map((d: Json) => ({ dongBoqKey: line(d.dong).lineKey, khoiLuong: d.khoiLuong })),
    });
    await call(tok('KY_THUAT_HIEN_TRUONG'), 'POST', `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
    await call(tok('CHI_HUY_TRUONG'), 'POST', `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' });
    recordIds.push(record.id);

    for (const p of data.thanhToan.filter((x: Json) => x.sauNghiemThu === i + 1)) {
      const period = await call(tok('PHONG_HOP_DONG'), 'POST', `/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: p.tuNgay, denNgay: p.denNgay });
      // Phần trọn gói thanh toán theo tỷ lệ hoàn thành lũy kế do người lập nhập: gửi kèm các dòng khối lượng máy chủ đã lấy sẵn.
      if (p.tronGoi?.length) {
        const lump = new Map<string, number>(p.tronGoi.map((t: Json) => [line(t.dong).lineKey, t.tyLeLuyKePhanVan]));
        const rows = (period.dong as Json[]).filter((r) => r.coTrongKy && r.cachTinh === 'KHOI_LUONG' && !lump.has(r.lineKey)).map((r) => ({ dongBoqKey: r.lineKey, khoiLuong: r.khoiLuongKyNay }));
        await call(tok('PHONG_HOP_DONG'), 'PUT', `/thanh-toan/ky/${period.id}`, { dong: [...rows, ...[...lump].map(([dongBoqKey, tyLeLuyKe]) => ({ dongBoqKey, tyLeLuyKe }))] });
      }
      await call(tok('PHONG_HOP_DONG'), 'POST', `/thanh-toan/ky/${period.id}/trinh-duyet`);
      await call(tok('GIAM_DOC_DU_AN'), 'POST', `/thanh-toan/ky/${period.id}/duyet`, { dongY: true });
      let latest = await call(tok('PHONG_HOP_DONG'), 'POST', `/thanh-toan/ky/${period.id}/gui`, { ngayGui: p.ngayGui });
      if (p.chot) {
        // Chủ đầu tư chấp nhận đủ giá trị đề nghị (giả lập); kế toán ghi nhận rồi chốt kỳ: thu hồi tạm ứng và tiền giữ lại vào sổ.
        await call(tok('KE_TOAN'), 'POST', `/thanh-toan/ky/${period.id}/chap-nhan`, { giaTriDuocChapNhan: latest.tongHop.giaTriDeNghi });
        latest = await call(tok('KE_TOAN'), 'POST', `/thanh-toan/ky/${period.id}/chot`);
      }
      periodIds.push(period.id);
      periodBodies.push(latest);
    }
  }

  // 8. Hóa đơn cho kỳ đã chốt và thu tiền một phần (phân bổ vào kỳ).
  const hd = data.hoaDon;
  const invoice = await call(tok('KE_TOAN'), 'POST', `/hop-dong/${contractId}/hoa-don`, { so: hd.so, kyHieu: hd.kyHieu, ngay: hd.ngay, giaTriTruocThue: hd.giaTriTruocThue, thueSuatPhanVan: hd.thueSuatPhanVan, kyThanhToanId: periodIds[hd.ky - 1] });
  const tt = data.thuTien;
  // Thu một phần: lấy số phần trăm (nguyên) của giá trị kỳ; chia số nguyên đồng, bỏ phần lẻ.
  const periodValue = BigInt(periodBodies[tt.ky - 1].tongHop.giaTriDuocChapNhan ?? periodBodies[tt.ky - 1].tongHop.giaTriDeNghi);
  const received = ((periodValue * BigInt(tt.phanTramCuaKy)) / 100n).toString();
  const receiptEntry = await call(tok('KE_TOAN'), 'POST', `/hop-dong/${contractId}/thu-chi`, { ngay: tt.ngay, soTien: received, chungTu: tt.chungTu, phanBo: [{ kyThanhToanId: periodIds[tt.ky - 1], soTien: received }] });

  // 9. Thay đổi hợp đồng (M11-7): làm SAU các kỳ thanh toán để số của các kỳ đã lập không đổi. Phòng hợp đồng lập và trình, giám đốc
  // dự án duyệt (giá trị nhỏ nên chỉ một cấp theo hạn mức mặc định), phòng hợp đồng gửi. Phát sinh và gia hạn dừng ở "đã gửi" (chờ
  // chấp thuận — chưa được thanh toán, TC-PL-018); điều chỉnh giá theo số tiền được ghi quyết định chấp thuận, chưa đưa vào kỳ nào.
  const changes = await loadContractChanges(api, adminToken, { contractId, editorToken: tok('PHONG_HOP_DONG'), approverToken: tok('GIAM_DOC_DU_AN'), lineKeyOf: (key) => line(key).lineKey }, data.thayDoi);

  // 10. Tiến độ và chi phí (M12-7e): làm cuối, sau nhật ký (để % thực tế có số) và sau mốc trung gian của M11 (để mốc tiến độ gắn vào).
  const scheduleCost = data.tienDoChiPhi
    ? await loadScheduleAndCost(api, {
        projectId, contractId, milestoneId: changes.mocId, lineKeyOf: (key) => line(key).lineKey,
        tokens: { siteManager: tok('CHI_HUY_TRUONG'), projectDirector: tok('GIAM_DOC_DU_AN'), contracts: tok('PHONG_HOP_DONG'), accountant: tok('KE_TOAN') },
      }, data.tienDoChiPhi)
    : null;

  // 11. Nhân công và máy (M13-9b): sau tiến độ – chi phí; duyệt thẻ chấm công thì sổ chi phí tự có bút toán nhân công, ca máy.
  const labor = data.nhanCongMay
    ? await loadLaborAndMachines(api, { projectId, lineOf: (key) => line(key), suffix: sfx, tokens: { admin: adminToken, engineer: tok('KY_THUAT_HIEN_TRUONG'), siteManager: tok('CHI_HUY_TRUONG') } }, data.nhanCongMay)
    : null;

  return {
    thayDoi: changes,
    tienDoChiPhi: scheduleCost,
    nhanCongMay: labor,
    nhatKyIds: diaryIds, nhatKyChoXacNhanIds: waitingIds, bienBanIds: recordIds, kyThanhToanIds: periodIds, hoaDonId: invoice.id, thuTienId: receiptEntry.id, soTienDaThu: received,
    khoId: warehouse.id, deXuatId: requisition.id, deXuatChoDuyetId: pending.id, donMuaId: order.id, phieuNhapId: receipt.id, phieuXuatIds: issueIds, hoaDonNhaCungCapId: supplierInvoice.id,
    dongBoq: Object.fromEntries(Object.entries(lines).map(([key, l]) => [key, l.lineKey])), vatTu: materials, taiKhoan: accounts,
  };
}

export interface ChangeSeedContext {
  contractId: string;
  /** Phòng hợp đồng: lập, trình, gửi, ghi quyết định. */
  editorToken: string;
  /** Giám đốc dự án: duyệt nội bộ (không phải người lập). */
  approverToken: string;
  /** Khóa dòng BOQ theo tên khóa trong bộ dữ liệu. */
  lineKeyOf: (key: string) => string;
}

/**
 * M11-7 (docs/47 mục 10): nạp phần thay đổi hợp đồng của bộ giả lập — tách riêng để cơ sở dữ liệu chạy thử ĐÃ nạp bộ toàn chuỗi từ
 * trước vẫn nạp thêm được phần này (seed/cli.ts). Phát sinh và gia hạn dừng ở "đã gửi" (chờ chấp thuận — chưa được thanh toán,
 * TC-PL-018; chưa đổi ngày mốc, PL-27); điều chỉnh giá theo số tiền được ghi quyết định chấp thuận, chưa đưa vào kỳ nào.
 */
export async function loadContractChanges(api: ApiClient, adminToken: string, ctx: ChangeSeedContext, td: Json): Promise<ChainResult['thayDoi']> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const { contractId } = ctx;
  await call(adminToken, 'PUT', `/hop-dong/${contractId}/cau-hinh-thay-doi`, { soNgayThongBao: td.soNgayThongBao });
  const milestone = await call(ctx.editorToken, 'POST', `/hop-dong/${contractId}/moc`, { ma: td.mocTrungGian.ma, ten: td.mocTrungGian.ten, loai: 'TRUNG_GIAN', ngayGoc: td.mocTrungGian.ngayGoc, thuTu: 10 });
  const createChange = (loai: string, spec: Json, extra: Json) => call(ctx.editorToken, 'POST', `/hop-dong/${contractId}/thay-doi`, { loai, tieuDe: spec.tieuDe, moTa: spec.moTa, nguonGoc: spec.nguonGoc, ngaySuViec: spec.ngaySuViec, ...extra });
  const sendChange = async (id: string) => {
    await call(ctx.editorToken, 'POST', `/thay-doi/${id}/trinh-duyet`);
    await call(ctx.approverToken, 'POST', `/thay-doi/${id}/duyet`, {});
    await call(ctx.editorToken, 'POST', `/thay-doi/${id}/gui`);
  };
  const variation = await createChange('PHAT_SINH', td.phatSinh, { dong: td.phatSinh.dong.map((d: Json) => ({ dongBoqKey: ctx.lineKeyOf(d.dong), khoiLuong: d.khoiLuong })) });
  await call(ctx.editorToken, 'POST', `/thay-doi/${variation.id}/da-thong-bao`, { ngay: td.phatSinh.ngayThongBao, vanBan: td.phatSinh.vanBanThongBao });
  await sendChange(variation.id);
  const extension = await createChange('GIA_HAN', td.giaHan, { giaHan: [{ mocId: milestone.id, soNgay: td.giaHan.soNgay }] });
  await sendChange(extension.id);
  const priceChange = await createChange('DIEU_CHINH_GIA', td.dieuChinhGia, { dieuChinhGia: [{ cach: 'SO_TIEN', soTien: td.dieuChinhGia.soTien, dienGiai: td.dieuChinhGia.dienGiai }] });
  await sendChange(priceChange.id);
  await call(ctx.editorToken, 'POST', `/thay-doi/${priceChange.id}/ket-qua`, { ketQua: 'CHAP_THUAN', ngay: td.dieuChinhGia.quyetDinh.ngay, soVanBan: td.dieuChinhGia.quyetDinh.soVanBan });
  return { phatSinhId: variation.id, giaHanId: extension.id, dieuChinhGiaId: priceChange.id, mocId: milestone.id };
}

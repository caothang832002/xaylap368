// GL-8a (docs/59 mục 3, 4; docs/45): chuỗi mua hàng đầy đủ của bộ công ty giả lập, cho dự án có kho công trình và nhật ký.
// Nạp QUA API bằng đúng vai trò từng bước, nên mọi quy tắc nghiệp vụ và phân quyền đều được áp. Chỉ dữ liệu GIẢ.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-8a):
// - Mỗi dự án một ngành hàng theo thứ tự trong tệp (thép, xi măng, đá – cát, nhựa đường): chỉ huy trưởng đề xuất 2–3 vật tư của ngành
//   đó (6 ngày trước), giám đốc dự án duyệt; phòng vật tư lập yêu cầu báo giá (5 ngày trước), mời ba nhà cung cấp CÙNG NGÀNH HÀNG
//   (theo tên công ty giả lập), gửi. Hạn nhận báo giá là lúc nạp cộng vài phút: phần mềm không cho nhập báo giá sau hạn, nên đợt mua
//   này luôn là đợt "vừa chốt hôm nay".
// - Ba báo giá nhập thay nhà cung cấp (kênh ngoài phần mềm), nhận 4, 3, 2 ngày trước: đơn giá bằng giá gốc của nhóm vật tư × 98%,
//   100%, 103%; công nợ 30, 30, 15 ngày. Hôm nay đóng nhận, chọn báo giá; phần mềm tự lập đơn mua; phòng vật tư trình, giám đốc dự án duyệt.
// - Dự án thứ chẵn (hàng có sẵn, giao trong ngày): thứ 0, 4, 8 báo giá rẻ nhất cũng giao ngay; thứ 2, 6, 10 chọn báo giá giao ngay
//   dù không rẻ nhất, có ghi lý do. Thủ kho nhập kho theo đơn mua, lập biên bản kiểm nhận (dự án thứ 4, 8 có một phần không đạt)
//   rồi ghi sổ; kế toán nhập hóa đơn GTGT đúng số đã nhập (khớp ba chiều), kế toán trưởng duyệt trả, chưa đến hạn nên chưa chi;
//   phòng vật tư đánh giá nhà cung cấp theo đơn mua.
// - Dự án thứ lẻ: chọn giá thấp nhất, đơn mua đã duyệt đang CHỜ GIAO (hẹn 5 ngày nữa); thêm một yêu cầu báo giá ĐANG NHẬN: đã gửi,
//   mới có hai báo giá, hạn nhận ba ngày nữa.
// Số lượng nhỏ để giá trị đơn mua dưới hạn mức duyệt một cấp. Đơn giá, điểm đánh giá là số giả.
import type { ApiClient } from './fake-data-loader.js';
import { GD25B_REQUISITION_NOTE } from './fake-company-gd25b.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface ProcurementTrade {
  /** Từ khóa trong tên nhà cung cấp giả lập. */
  nhaCungCap: string[];
  /** Nhóm vật tư thuộc ngành hàng. */
  nhom: string[];
  /** Số lượng đề xuất cho mỗi vật tư (đơn vị của vật tư). */
  soLuong: string[];
}

/** Ghi chú của các đề xuất vật tư GL-8a (bài kiểm thử phần GL-4d dùng để tách đề xuất của GL-8a ra). */
/** GD-25b: thêm ghi chú đề xuất của yêu cầu báo giá đang nhận cho cổng nhà cung cấp (fake-company-gd25b.ts) — cũng thuộc đường hỏi giá. */
export const PROCUREMENT_REQUISITION_NOTES = ['Đề xuất vật tư cho đợt thi công hai tuần tới (giả lập)', 'Đề xuất bổ sung cho tháng tới (giả lập)', GD25B_REQUISITION_NOTE] as const;

/** Bốn ngành hàng; dự án thứ i dùng ngành i % 4. */
export const PROCUREMENT_TRADES: ProcurementTrade[] = [
  { nhaCungCap: ['Thép'], nhom: ['THEP'], soLuong: ['6', '4', '3'] },
  { nhaCungCap: ['Xi măng'], nhom: ['XI_MANG'], soLuong: ['60', '45', '30'] },
  { nhaCungCap: ['Đá xây dựng', 'Vật liệu xây dựng'], nhom: ['DA', 'CAT'], soLuong: ['250', '180', '150'] },
  { nhaCungCap: ['Nhựa đường'], nhom: ['NHUA'], soLuong: ['8', '6', '4'] },
];

/** Ba báo giá: hệ số giá (phần nghìn), số ngày nợ, điều khoản. Báo giá đầu rẻ nhất. */
export const QUOTE_PLAN = [
  { gia: 980n, no: 30, thanhToan: 'Thanh toán trong 30 ngày kể từ ngày giao đủ hàng (giả lập)' },
  { gia: 1000n, no: 30, thanhToan: 'Thanh toán trong 30 ngày kể từ ngày nhận hóa đơn (giả lập)' },
  { gia: 1030n, no: 15, thanhToan: 'Thanh toán trong 15 ngày, giao hàng tận chân công trình (giả lập)' },
] as const;

/** Đơn giá báo (đồng, số nguyên): giá gốc × hệ số, làm tròn xuống đến 100 đồng (cách làm tròn của dữ liệu giả). */
export function quotePrice(base: bigint, perMille: bigint): bigint {
  return ((base * perMille) / 1000n / 100n) * 100n;
}

/**
 * Kịch bản của dự án thứ `index`: số ngày giao của ba báo giá, báo giá được chọn, lý do (bắt buộc khi không chọn giá thấp nhất),
 * và hàng đã về trong ngày hay đơn còn chờ giao.
 */
export function procurementScenario(index: number): { giao: [number, number, number]; quote: number; lyDo: string | null; daGiao: boolean } {
  if (index % 2 === 1) return { giao: [5, 4, 3], quote: 0, lyDo: null, daGiao: false };
  if (index % 4 === 0) return { giao: [0, 2, 1], quote: 0, lyDo: null, daGiao: true };
  return { giao: [3, 2, 0], quote: 2, lyDo: 'Chọn nhà cung cấp có sẵn hàng, giao trong ngày để kịp đợt thi công theo tiến độ tuần; chênh giá trong mức chấp nhận (giả lập).', daGiao: true };
}

export interface ProcurementTokens {
  manager: string;
  director: string;
  purchasing: string;
  keeper: string;
  accountant: string;
  chief: string;
}

export interface ProcurementSpec {
  code: string;
  /** Thứ tự dự án trong danh sách dự án có chuỗi mua hàng. */
  index: number;
  projectId: string;
  siteStoreId: string;
  today: string;
  /** Vật tư của ngành hàng: id, tên, giá gốc theo nhóm. */
  materials: { id: string; ten: string; gia: bigint }[];
  /** Ba nhà cung cấp cùng ngành hàng. */
  suppliers: { id: string; ten: string }[];
  trade: ProcurementTrade;
  sfx: string;
  addDays: (iso: string, n: number) => string;
}

export async function loadProjectProcurement(api: ApiClient, t: ProcurementTokens, s: ProcurementSpec): Promise<{ donMua: number }> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? null, token);
  const day = (n: number) => s.addDays(s.today, n);

  // 1. Đề xuất vật tư → duyệt.
  const req = await call(t.manager, 'POST', `/du-an/${s.projectId}/de-xuat-vat-tu`, {
    ngay: day(-6),
    ghiChu: PROCUREMENT_REQUISITION_NOTES[0],
    dong: s.materials.map((m, i) => ({ vatTuId: m.id, soLuong: s.trade.soLuong[i], ngayCan: day(1) })),
  });
  await call(t.manager, 'POST', `/de-xuat-vat-tu/${req.id}/gui`);
  const approved = await call(t.director, 'POST', `/de-xuat-vat-tu/${req.id}/duyet`, {});
  const reqLines = approved.dong as { id: string; vatTuId: string; soLuong: string; soLuongDuyet?: string }[];
  const qtyOf = (d: { soLuong: string; soLuongDuyet?: string }) => d.soLuongDuyet ?? d.soLuong;
  const baseOf = new Map(s.materials.map((m) => [m.id, m.gia]));

  // 2. Yêu cầu báo giá, mời ba nhà cung cấp, gửi.
  const rfq = await call(t.purchasing, 'POST', `/du-an/${s.projectId}/yeu-cau-bao-gia`, {
    ngay: day(-5),
    hanNhan: new Date(Date.now() + 10 * 60_000).toISOString(),
    noiGiao: `Kho công trình ${s.code} (giả lập)`,
    dieuKienGiao: 'Giao tại chân công trình, bên bán chịu phí vận chuyển và bốc xếp (giả lập)',
    ghiChu: 'Hỏi giá theo đề xuất vật tư đã duyệt (giả lập)',
    dong: reqLines.map((d) => ({ dongDeXuatId: d.id, soLuong: qtyOf(d), ngayCan: day(1), donGiaUocTinh: String(baseOf.get(d.vatTuId) ?? 0n) })),
    moiNhaCungCap: s.suppliers.map((x) => ({ nhaCungCapId: x.id, kenh: 'NGOAI_PHAN_MEM', ghiChu: 'Gửi qua thư điện tử (giả lập)' })),
  });
  await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq.id}/gui`);
  const sent = await call(t.purchasing, 'GET', `/yeu-cau-bao-gia/${rfq.id}`);
  const rfqLines = sent.dong as { id: string; vatTuId: string; soLuong: string }[];

  // 3. Ba báo giá.
  const scenario = procurementScenario(s.index);
  const quoteIds: string[] = [];
  for (const [i, sup] of s.suppliers.entries()) {
    const plan = QUOTE_PLAN[i]!;
    const q = await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq.id}/bao-gia`, {
      nhaCungCapId: sup.id,
      ngayNhan: day(-4 + i),
      hieuLucDen: day(20),
      thueSuatPhanVan: 800,
      dieuKhoanThanhToan: plan.thanhToan,
      soNgayNo: plan.no,
      thoiGianGiaoNgay: scenario.giao[i],
      ghiChu: scenario.giao[i] === 0 ? `Báo giá của ${sup.ten}; hàng có sẵn, giao trong ngày` : `Báo giá của ${sup.ten}`,
      dong: rfqLines.map((l) => ({ dongYeuCauId: l.id, donGia: String(quotePrice(baseOf.get(l.vatTuId) ?? 100_000n, plan.gia)), soLuongCungCap: l.soLuong })),
    });
    quoteIds.push(q.id ?? q.baoGia?.id);
  }

  // 4. Chọn báo giá → phần mềm lập đơn mua; trình, duyệt.
  const choice = scenario;
  await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq.id}/dong-nhan`, {});
  const awarded = await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq.id}/chon`, { cachChon: 'CA_YEU_CAU', baoGiaId: quoteIds[choice.quote], ngayDonMua: s.today, lyDo: choice.lyDo });
  const orderIds: string[] = ((awarded.donMua ?? awarded.donMuaDaLap ?? []) as { id: string }[]).map((o) => o.id);
  if (!orderIds.length) throw new Error(`Dự án ${s.code}: chọn báo giá xong mà không thấy đơn mua (${Object.keys(awarded).join(', ')}).`);
  const winner = s.suppliers[choice.quote]!;
  const plan = QUOTE_PLAN[choice.quote]!;
  for (const orderId of orderIds) {
    let order = await call(t.purchasing, 'GET', `/don-mua/${orderId}`);
    if (order.trangThai === 'NHAP') await call(t.purchasing, 'POST', `/don-mua/${orderId}/trinh`);
    order = await call(t.purchasing, 'GET', `/don-mua/${orderId}`);
    if (order.trangThai !== 'DA_DUYET') await call(t.director, 'POST', `/don-mua/${orderId}/duyet`, {});
    order = await call(t.purchasing, 'GET', `/don-mua/${orderId}`);
    const lines = order.dong as { id: string; soLuong: string; donGia: string }[];
    if (!scenario.daGiao) continue; // đơn đã duyệt, chờ nhà cung cấp giao

    // 5. Nhập kho theo đơn mua, kiểm nhận, ghi sổ.
    const partial = s.index % 4 === 0 && s.index > 0;
    const receiptDay = s.today;
    const receipt = await call(t.keeper, 'POST', `/kho/${s.siteStoreId}/phieu`, {
      loai: 'PHIEU_NHAP', ngay: receiptDay, donMuaId: orderId, soChungTu: `BBGN-MH-${s.code}${s.sfx} (giả lập)`,
      dong: lines.map((d) => ({ dongDonMuaId: d.id, soLuong: d.soLuong })),
    });
    const voucher = await call(t.keeper, 'GET', `/phieu-kho/${receipt.id}`);
    const vLines = voucher.dong as { id: string; soLuong: string }[];
    await call(t.keeper, 'POST', `/phieu-kho/${receipt.id}/kiem-nhan`, {
      diaDiem: `Kho công trình ${s.code} (giả lập)`,
      daiDienNhaCungCap: `Nhân viên giao hàng của ${winner.ten}`,
      tuVanGiamSat: 'Tư vấn giám sát hiện trường (giả lập)',
      ghiChu: partial ? 'Một phần hàng bao bì rách, để riêng chờ nhà cung cấp đổi (giả lập).' : 'Hàng đủ số lượng, đúng quy cách theo đơn mua (giả lập).',
      dong: vLines.map((d, i) => {
        const bad = partial && i === 0 ? '1' : '0';
        return {
          dongPhieuNhapId: d.id, soLuongGiao: d.soLuong, soLuongDat: bad === '0' ? d.soLuong : String(Number(d.soLuong) - 1), soLuongKhongDat: bad,
          ...(bad !== '0' ? { lyDoKhongDat: 'HU_HONG', ghiChuKhongDat: 'Bao bì rách, hàng dính nước (giả lập)' } : {}),
          tinhTrangBaoBi: bad !== '0' ? 'Một kiện rách bao' : 'Nguyên đai nguyên kiện', chatLuong: 'DAT',
        };
      }),
    });
    await call(t.keeper, 'POST', `/phieu-kho/${receipt.id}/ghi-so`);

    // 6. Hóa đơn nhà cung cấp (khớp ba chiều), duyệt trả, chi trả (dự án thứ chẵn).
    const received = (await call(t.accountant, 'GET', `/don-mua/${orderId}`)).dong as { id: string; daNhan: string; donGia: string }[];
    const invoice = await call(t.accountant, 'POST', `/du-an/${s.projectId}/hoa-don-nha-cung-cap`, {
      donMuaId: orderId, so: String(500 + s.index).padStart(7, '0'), kyHieu: `1C26T${String.fromCharCode(65 + (s.index % 26))}M`, ngay: receiptDay, hanThanhToan: s.addDays(receiptDay, plan.no),
      thueSuatPhanVan: order.thueSuatPhanVan ?? 800,
      dong: received.filter((d) => Number(d.daNhan) > 0).map((d) => ({ dongDonMuaId: d.id, soLuong: d.daNhan, donGia: d.donGia })),
    });
    if (invoice.trangThai === 'CHO_DUYET') {
      await call(t.chief, 'POST', `/hoa-don-nha-cung-cap/${invoice.id}/duyet-tra`, {});
    }

    // 7. Hàng đã về đủ: phòng vật tư đóng đơn, rồi đánh giá nhà cung cấp theo đơn mua (tiêu chí lấy từ cấu hình).
    const current = await call(t.purchasing, 'GET', `/don-mua/${orderId}`);
    if (current.trangThai === 'DA_DUYET') await call(t.purchasing, 'POST', `/don-mua/${orderId}/dong`, { lyDo: 'Đã nhận đủ hàng và hóa đơn (giả lập).' });
    const config = await call(t.purchasing, 'GET', '/cau-hinh/mua-sam');
    const criteria = (config.tieuChiDanhGiaNcc ?? []) as { ma: string }[];
    if (criteria.length) {
      await call(t.purchasing, 'POST', `/nha-cung-cap/${order.nhaCungCapId}/danh-gia`, {
        phamVi: 'THEO_DON_MUA', projectId: s.projectId, donMuaId: orderId,
        diem: criteria.map((c, i) => ({ ma: c.ma, diem: partial && i === 0 ? 3 : 4 + ((s.index + i) % 2) })),
        nhanXet: partial ? 'Giao đúng hẹn, một kiện bao bì rách phải đổi (giả lập).' : 'Giao đúng hẹn, đủ số lượng, chứng từ đầy đủ (giả lập).',
      });
    }
  }

  // 8. Dự án thứ lẻ: thêm một yêu cầu báo giá đang nhận (đã gửi, mới có hai báo giá).
  if (s.index % 2 === 1) {
    const req2 = await call(t.manager, 'POST', `/du-an/${s.projectId}/de-xuat-vat-tu`, {
      ngay: day(-2), ghiChu: PROCUREMENT_REQUISITION_NOTES[1],
      dong: s.materials.slice(0, 2).map((m, i) => ({ vatTuId: m.id, soLuong: s.trade.soLuong[i + 1] ?? s.trade.soLuong[0], ngayCan: day(10) })),
    });
    await call(t.manager, 'POST', `/de-xuat-vat-tu/${req2.id}/gui`);
    const ok2 = await call(t.director, 'POST', `/de-xuat-vat-tu/${req2.id}/duyet`, {});
    const lines2 = ok2.dong as { id: string; vatTuId: string; soLuong: string; soLuongDuyet?: string }[];
    const rfq2 = await call(t.purchasing, 'POST', `/du-an/${s.projectId}/yeu-cau-bao-gia`, {
      ngay: day(-1), hanNhan: day(3), noiGiao: `Kho công trình ${s.code} (giả lập)`, ghiChu: 'Đang chờ báo giá của nhà cung cấp thứ ba (giả lập)',
      dong: lines2.map((d) => ({ dongDeXuatId: d.id, soLuong: qtyOf(d), ngayCan: day(10), donGiaUocTinh: String(baseOf.get(d.vatTuId) ?? 0n) })),
      moiNhaCungCap: s.suppliers.map((x) => ({ nhaCungCapId: x.id, kenh: 'NGOAI_PHAN_MEM' })),
    });
    await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq2.id}/gui`);
    const sent2 = await call(t.purchasing, 'GET', `/yeu-cau-bao-gia/${rfq2.id}`);
    for (const [i, sup] of s.suppliers.slice(0, 2).entries()) {
      const p = { ...QUOTE_PLAN[i]!, giao: [6, 4][i]! };
      await call(t.purchasing, 'POST', `/yeu-cau-bao-gia/${rfq2.id}/bao-gia`, {
        nhaCungCapId: sup.id, ngayNhan: s.today, hieuLucDen: day(30), thueSuatPhanVan: 800, dieuKhoanThanhToan: p.thanhToan, soNgayNo: p.no, thoiGianGiaoNgay: p.giao,
        dong: (sent2.dong as { id: string; vatTuId: string; soLuong: string }[]).map((l) => ({ dongYeuCauId: l.id, donGia: String(quotePrice(baseOf.get(l.vatTuId) ?? 100_000n, p.gia)), soLuongCungCap: l.soLuong })),
      });
    }
  }
  return { donMua: orderIds.length };
}

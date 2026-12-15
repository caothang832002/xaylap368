// GL-8e (docs/59 mục 3, 4): dữ liệu giả lập kế toán, dự thầu, bảo hành, bảo hiểm, thiết bị, công cụ dụng cụ của bộ công ty giả lập.
// Nạp QUA API bằng đúng vai trò từng bước (như GL-5, GL-8a), nên mọi quy tắc nghiệp vụ và phân quyền đều được áp. Chỉ dữ liệu GIẢ:
// tên, số hiệu, số tiền đều tự đặt, ghi rõ "giả lập". Không bật quy tắc pháp lý nào, không đổi cấu hình tiền, hạn mức của 368.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-8e):
// - Phần toàn công ty `tai-chinh:cong-ty` (phòng kế hoạch, kế toán trưởng, ban giám đốc):
//   - kho năng lực: 4 chứng chỉ doanh nghiệp (một chứng chỉ sắp hết hạn), báo cáo tài chính 3 năm gần nhất (số giả, đồng);
//   - dự thầu: làm rõ hồ sơ mời thầu ở cơ hội đang tham gia và đã nộp; giá dự thầu (dòng, phân tích hao phí, bảng giá phương án) —
//     cơ hội đang tham gia có phương án A đã duyệt, cơ hội chờ quyết định và một cơ hội đang theo dõi có phương án A nháp;
//   - kế toán: ánh xạ mã công trình, đối tượng (chủ đầu tư, nhà cung cấp, thầu phụ), khoản mục sang mã bên kế toán giả lập; tệp số dư
//     phải trả do "bên kế toán" xuất (khớp phần mềm trừ một dòng lệch 1.500.000 đồng); khóa kỳ quản trị hai tháng cách đây 6 và 5
//     tháng (không đụng các tháng còn nhập liệu) rồi chốt hiệu quả hai tháng đó cho các dự án đã có hợp đồng — CHỈ khi lệnh nạp bật
//     `khoaKyQuanTri` (kỳ quản trị là của toàn công ty; bài kiểm thử dùng chung cơ sở dữ liệu nên không khóa);
//   - cơ hội dự thầu giả lập (GD-10) và loại công cụ giả lập (M31-12c) chưa có thì nạp trước, cùng tệp, cùng cách (lệnh nạp chạy hai bộ
//     đó sau bộ công ty).
// - Mỗi dự án có phần tiền `tai-chinh:<mã>` (kế toán, kỹ thuật hiện trường, chỉ huy trưởng, phòng thiết bị):
//   - bảo hiểm: người lao động và bên thứ ba (nhà thầu mua), công trình (chủ đầu tư mua, gắn hợp đồng); dự án thứ 2 có bảo hiểm sắp hết hạn;
//   - thiết bị cần kiểm định (cân điện tử, bình khí nén, tời điện) có kết quả kiểm định; dự án thứ 1, 4, 7… có thiết bị sắp hết hạn kiểm định;
//   - sửa đổi bảo lãnh thực hiện hợp đồng (gia hạn 60 ngày) ở dự án thứ 1, 4, 7…;
//   - đề nghị xuất hóa đơn cho kỳ thanh toán đã gửi chủ đầu tư (đúng giá trị đề nghị của kỳ);
//   - hóa đơn điện tử đầu vào (XML giả lập theo mẫu TT78) cho mỗi hóa đơn nhà cung cấp đã duyệt trả của dự án — đúng số, ký hiệu,
//     người bán, dòng hàng, tiền của hóa đơn trong phần mềm;
//   - kiểm kê vật tư hiện trường: tồn kho công trình × 97% (3% hao hụt — số giả), làm tròn xuống 3 chữ số lẻ;
//   - công cụ dụng cụ: nhập đầu kỳ (không ghi giá trị — 368 nhập), cấp máy toàn đạc cho kỹ thuật hiện trường (ký nhận trên ứng
//     dụng), hiệu chuẩn máy toàn đạc; dự án thứ 2, 5, 8… có biên bản hỏng máy khoan đã xác nhận đưa đi sửa; dự án thứ 1, 5, 9… có kiểm kê
//     đã duyệt; dự án thứ chẵn (trừ dự án đầu) nhận điều chuyển 5 xẻng từ dự án đứng trước;
//   - bàn giao dở dang giữa hai tổ đội của dự án (dự án thứ 1, 3, 5…), hai bên đã xác nhận;
//   - liên danh (NA-01, HT-01, TH-01): phân bổ lần thu đầu cho các thành viên, kế toán trưởng duyệt, đã chuyển phần của thành viên.
// - Dự án hoàn thành, đang bảo hành `tai-chinh:<mã>` (NA-05, NB-01): đợt bảo hành từ ngày hết thời hạn hợp đồng, có yêu
//   cầu sửa chữa (cầu 24 tháng, đường 12 tháng); còn hạn thì có một yêu cầu đang mở đã quá hạn sửa; hết hạn thì giám đốc dự án
//   xác nhận hoàn thành bảo hành.
// Tiền đều là số nguyên đồng; phép chia làm tròn xuống đến đồng (hoặc đến 1.000 đồng khi ghi rõ).
import { fakeSitePhoto } from './fake-site-photos.js';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { loadBidOpportunities } from './fake-bids-loader.js';
import type { ApiClient } from './fake-data-loader.js';
import { readToolSamples } from './tool-samples.js';

const BID_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../data/gia-lap/co-hoi-du-thau.json');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface FinanceContext {
  api: ApiClient;
  /** Đăng nhập (có bộ nhớ đệm) bằng tên đăng nhập đã gắn hậu tố. */
  login: (username: string) => Promise<string>;
  admin: string;
  data: Json;
  sfx: string;
  today: string;
  password: string;
  /** Khóa kỳ quản trị, chốt hiệu quả (chỉ lệnh nạp; xem `CompanyLoadOptions.khoaKyQuanTri`). */
  lockPeriods: boolean;
}

const DAY_MS = 86_400_000;
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
}
/** Tháng YYYY-MM cách tháng của `day` `back` tháng về trước. */
export function monthBack(day: string, back: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
  return m.toISOString().slice(0, 7);
}

/** Dự án hoàn thành đang bảo hành (có đợt bảo hành). */
export function warrantyProjects(data: Json): Json[] {
  return data.duAn.filter((p: Json) => p.giaiDoan === 'HOAN_THANH_BAO_HANH');
}

/** Các phần nạp GL-8e: phần toàn công ty, rồi mỗi dự án có phần tiền, rồi dự án đang bảo hành. */
export function financeUnits(data: Json, moneyCodes: string[]): string[] {
  return ['tai-chinh:cong-ty', ...moneyCodes.map((c) => `tai-chinh:${c}`), ...warrantyProjects(data).map((p: Json) => `tai-chinh:${p.ma}`)];
}

/** Số lượng × phần trăm, làm tròn xuống 3 chữ số lẻ (số lượng dạng chuỗi thập phân). */
export function scaleQuantity(qty: string, percent: number): string {
  const [i, f = ''] = qty.split('.');
  const milli = BigInt(i!) * 1000n + BigInt((f + '000').slice(0, 3));
  const out = (milli * BigInt(percent)) / 100n;
  return `${out / 1000n}.${String(out % 1000n).padStart(3, '0')}`;
}

/** Hóa đơn điện tử đầu vào giả lập theo cấu trúc TT78 (không có chữ ký số thật). */
export function einvoiceXml(inv: { kyHieu: string; so: string; ngay: string; tenBan: string; mstBan: string; thueSuatPhanVan: number; truocThue: string; tienThue: string; tong: string; maCqt: string; dong: { ten: string; donVi: string; soLuong: string; donGia: string; thanhTien: string }[] }): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rate = `${inv.thueSuatPhanVan / 100}%`;
  const lines = inv.dong.map((d, i) => `<HHDVu><STT>${i + 1}</STT><THHDVu>${esc(d.ten)}</THHDVu><DVTinh>${esc(d.donVi)}</DVTinh><SLuong>${d.soLuong}</SLuong><DGia>${d.donGia}</DGia><ThTien>${d.thanhTien}</ThTien><TSuat>${rate}</TSuat></HHDVu>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<HDon><DLHDon Id="DL-GL"><TTChung><PBan>2.0.1</PBan><KHMSHDon>${inv.kyHieu.slice(0, 1)}</KHMSHDon><KHHDon>${esc(inv.kyHieu.slice(1))}</KHHDon><SHDon>${inv.so}</SHDon><NLap>${inv.ngay}</NLap><DVTTe>VND</DVTTe></TTChung>
<NDHDon><NBan><Ten>${esc(inv.tenBan)}</Ten><MST>${inv.mstBan}</MST><DChi>Địa chỉ giả lập</DChi></NBan><NMua><Ten>Công ty CP Xây lắp 368 (giả lập)</Ten><MST>0000000368</MST></NMua>
<DSHHDVu>${lines}</DSHHDVu><TToan><TgTCThue>${inv.truocThue}</TgTCThue><TgTThue>${inv.tienThue}</TgTThue><TgTTTBSo>${inv.tong}</TgTTTBSo><TgTTTBChu>Số tiền bằng chữ giả lập</TgTTTBChu></TToan></NDHDon></DLHDon>
<DSCKS></DSCKS><MCCQT>${inv.maCqt}</MCCQT></HDon>`;
}

/** Băm FNV-1a 32 bit (số giả ổn định theo chuỗi). */
function fnv(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

class Finance {
  constructor(private readonly c: FinanceContext) {}

  private call(token: string, method: string, path: string, body?: unknown): Promise<Json> {
    return this.c.api.call(method, path, body ?? null, token);
  }

  /** Người giữ vai trò ở dự án (hoặc toàn công ty), như `actor` của bộ nạp công ty. */
  private user(role: string, code: string | null): Json | null {
    const users = this.c.data.nguoiDung.filter((u: Json) => u.vaiTro === role && !u.taiKhoanNgoai);
    return (code ? users.find((u: Json) => u.duAn.includes(code)) : null) ?? users.find((u: Json) => u.toanCongTy) ?? null;
  }

  private async as(role: string, code: string | null): Promise<string> {
    const u = this.user(role, code);
    if (!u) throw new Error(`Bộ dữ liệu giả lập thiếu tài khoản ${role}${code ? ` cho dự án ${code}` : ''}.`);
    return this.c.login(`${u.tenDangNhap}${this.c.sfx}`);
  }

  private async userId(role: string, code: string): Promise<string> {
    const u = this.user(role, code)!;
    const rows = (await this.call(this.c.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
    return rows.find((r) => r.username === `${u.tenDangNhap}${this.c.sfx}`)!.id;
  }

  /** Mã của bộ này (có hậu tố) → mã gốc; mã của lần nạp khác (hậu tố khác) → null. */
  private own(code: string): string | null {
    if (!this.c.sfx) return code;
    return code.endsWith(this.c.sfx) ? code.slice(0, code.length - this.c.sfx.length) : null;
  }

  private async projects(): Promise<Map<string, string>> {
    const rows = (await this.call(this.c.admin, 'GET', '/du-an')) as { id: string; code: string }[];
    return new Map(rows.flatMap((r) => { const code = this.own(r.code); return code ? [[code, r.id] as [string, string]] : []; }));
  }

  private async mainContract(token: string, projectId: string): Promise<Json> {
    const rows = (await this.call(token, 'GET', `/du-an/${projectId}/hop-dong`)) as Json[];
    const main = rows.find((c) => c.direction === 'NHAN_THAU');
    if (!main) throw new Error('Dự án giả lập chưa có hợp đồng nhận thầu.');
    return main;
  }

  // ================================================================ Toàn công ty

  async company(): Promise<'XONG' | 'DANG_DO'> {
    const planner = await this.as('PHONG_KE_HOACH', null);
    const certs = (await this.call(planner, 'GET', '/nang-luc/chung-chi')) as { so: string }[];
    if (certs.some((x) => x.so === `GLC-CC-01${this.c.sfx}`)) return 'DANG_DO';
    const t = this.c.today;

    // 1. Kho năng lực: chứng chỉ doanh nghiệp, báo cáo tài chính năm.
    const certSpecs = [
      { loai: 'NANG_LUC_HOAT_DONG_XAY_DUNG', linhVuc: 'Thi công xây dựng công trình giao thông (cầu, đường bộ)', hang: 'I', so: 'GLC-CC-01', coQuanCap: 'Cục Quản lý hoạt động xây dựng (giả lập)', ngayCap: addDays(t, -900), ngayHetHan: addDays(t, 925) },
      { loai: 'NANG_LUC_HOAT_DONG_XAY_DUNG', linhVuc: 'Thi công xây dựng công trình hạ tầng kỹ thuật', hang: 'II', so: 'GLC-CC-02', coQuanCap: 'Sở Xây dựng (giả lập)', ngayCap: addDays(t, -1800), ngayHetHan: addDays(t, 25) },
      { loai: 'HE_THONG_QUAN_LY', linhVuc: 'Hệ thống quản lý chất lượng ISO 9001', hang: null, so: 'GLC-CC-03', coQuanCap: 'Tổ chức chứng nhận giả lập', ngayCap: addDays(t, -400), ngayHetHan: addDays(t, 695) },
      { loai: 'HE_THONG_QUAN_LY', linhVuc: 'Hệ thống quản lý an toàn, sức khỏe nghề nghiệp ISO 45001', hang: null, so: 'GLC-CC-04', coQuanCap: 'Tổ chức chứng nhận giả lập', ngayCap: addDays(t, -200), ngayHetHan: addDays(t, 895) },
    ];
    for (const s of certSpecs) await this.call(planner, 'POST', '/nang-luc/chung-chi', { ...s, so: `${s.so}${this.c.sfx}`, ghiChu: 'Chứng chỉ giả lập, không phải chứng chỉ thật.' });
    const year = Number(t.slice(0, 4));
    // Số giả (đồng). Doanh thu tăng dần; lợi nhuận sau thuế ≈ 3% doanh thu.
    const fin = [
      { nam: year - 3, doanhThu: 1_085_000_000_000n },
      { nam: year - 2, doanhThu: 1_212_000_000_000n },
      { nam: year - 1, doanhThu: 1_368_000_000_000n },
    ];
    for (const f of fin) {
      const assets = (f.doanhThu * 11n) / 10n;
      const debt = (assets * 62n) / 100n;
      await this.call(planner, 'PUT', `/nang-luc/tai-chinh/${f.nam}`, {
        daKiemToan: f.nam < year - 1, doanhThu: String(f.doanhThu), loiNhuanSauThue: String((f.doanhThu * 3n) / 100n), tongTaiSan: String(assets),
        noPhaiTra: String(debt), vonChuSoHuu: String(assets - debt), taiSanNganHan: String((assets * 70n) / 100n), noNganHan: String((debt * 80n) / 100n),
        ghiChu: f.nam < year - 1 ? 'Báo cáo tài chính đã kiểm toán (số giả lập).' : 'Báo cáo tài chính chưa kiểm toán (số giả lập).',
      });
    }

    // 2. Dự thầu: cơ hội dự thầu giả lập (GD-10) nạp trước nếu chưa có — lệnh nạp chạy bộ cơ hội SAU bộ công ty, nên trên máy sạch
    // phần này tự nạp (cùng tệp, cùng cách); lệnh nạp sau đó thấy đã có thì bỏ qua. Rồi làm rõ, giá dự thầu.
    await this.ensureBidOpportunities(planner);
    await this.bids(planner);
    // Loại công cụ dụng cụ giả lập (M31-12c) cho phần công cụ của từng dự án: tạo loại còn thiếu theo cùng tệp.
    await this.ensureToolTypes();

    // 3. Kế toán: ánh xạ, kỳ quản trị, chốt hiệu quả.
    await this.accounting();
    return 'XONG';
  }

  private async ensureBidOpportunities(planner: string): Promise<void> {
    const bidData = JSON.parse(readFileSync(BID_FILE, 'utf8'));
    const opps = (await this.call(planner, 'GET', '/dau-thau/co-hoi')) as { ma: string }[];
    if (opps.some((o) => o.ma === `${bidData.coHoi[0].ma}${this.c.sfx}`)) return;
    await loadBidOpportunities(this.c.api, { today: new Date(`${this.c.today}T00:00:00.000Z`), suffix: this.c.sfx, password: this.c.password, adminToken: this.c.admin }, bidData);
  }

  private async ensureToolTypes(): Promise<void> {
    const equipment = await this.as('PHONG_THIET_BI', null);
    const have = new Set(((await this.call(equipment, 'GET', '/cong-cu/loai')) as { ma: string }[]).map((x) => x.ma));
    for (const t of readToolSamples().loai as Json[]) {
      if (have.has(t.ma)) continue;
      try {
        await this.call(equipment, 'POST', '/cong-cu/loai', { ma: t.ma, ten: t.ten, nhom: t.nhom, donVi: t.donVi, theoDoi: t.theoDoi, canHieuChuan: t.canHieuChuan ?? false, ghiChu: 'Bộ giả lập' });
      } catch (e) {
        // Loại công cụ là danh mục dùng chung: lần nạp khác vừa tạo cùng mã thì dùng loại đó.
        if (!/→ 409/.test((e as Error).message)) throw e;
      }
    }
  }

  private async bids(planner: string): Promise<void> {
    const opps = (await this.call(planner, 'GET', '/dau-thau/co-hoi')) as { id: string; ma: string; trangThai: string }[];
    const byCode = new Map(opps.flatMap((o) => { const code = this.own(o.ma); return code ? [[code, o] as [string, typeof o]] : []; }));
    const board = await this.as('BAN_GIAM_DOC', null);
    const t = this.c.today;
    const clarify = async (code: string, items: { chieu: string; noiDung: string; han: string | null; traLoi: string | null }[]) => {
      const o = byCode.get(code);
      if (!o) return;
      for (const [i, it] of items.entries()) {
        const row = await this.call(planner, 'POST', `/dau-thau/co-hoi/${o.id}/lam-ro`, { ngay: addDays(t, -12 + i * 3), chieu: it.chieu, noiDung: it.noiDung, han: it.han });
        if (it.traLoi) await this.call(planner, 'POST', `/dau-thau/lam-ro/${row.id}/tra-loi`, { traLoi: it.traLoi });
      }
    };
    await clarify('GLC-CH-05', [
      { chieu: '368_HOI', noiDung: 'Đề nghị bên mời thầu làm rõ chủng loại gối cầu cao su cốt bản thép tại chương V hồ sơ mời thầu (giả lập).', han: addDays(t, -6), traLoi: 'Bên mời thầu trả lời: dùng gối cao su cốt bản thép tương đương, không chỉ định nhãn hiệu (giả lập).' },
      { chieu: 'BEN_MOI_HOI', noiDung: 'Bên mời thầu đề nghị nhà thầu bổ sung bản sao hợp đồng tương tự đã hoàn thành (giả lập).', han: addDays(t, 3), traLoi: null },
    ]);
    await clarify('GLC-CH-06', [
      { chieu: 'BEN_MOI_HOI', noiDung: 'Đề nghị làm rõ đơn giá dòng 12 (bê tông nhựa chặt C12,5) trong bảng giá dự thầu (giả lập).', han: addDays(t, -2), traLoi: 'Nhà thầu đã gửi văn bản làm rõ: đơn giá đã gồm vận chuyển đến chân công trình (giả lập).' },
    ]);
    await clarify('GLC-CH-04', [
      { chieu: '368_HOI', noiDung: 'Đề nghị cung cấp hồ sơ khảo sát địa chất tại vị trí mố M1, M2 (giả lập).', han: addDays(t, 4), traLoi: null },
    ]);

    // Giá dự thầu: dòng theo hạng mục cầu – đường, mỗi dòng phân tích vật liệu (theo bảng giá phương án), nhân công, máy.
    const materials = (await this.call(this.c.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[];
    const mat = (ma: string) => materials.find((m) => m.ma === `${ma}${this.c.sfx}`)?.id ?? null;
    const lines = [
      { ma: '1', noiDung: 'Đào nền đường đất cấp III (giả lập)', donVi: 'm3', khoiLuong: '12500', hangMuc: 'Nền đường', vt: null, hpVt: '0', nc: '0.0520', may: '0.0310' },
      { ma: '2', noiDung: 'Đắp nền đường K95 (giả lập)', donVi: 'm3', khoiLuong: '18400', hangMuc: 'Nền đường', vt: null, hpVt: '0', nc: '0.0410', may: '0.0280' },
      { ma: '3', noiDung: 'Móng cấp phối đá dăm loại I (giả lập)', donVi: 'm3', khoiLuong: '3650', hangMuc: 'Mặt đường', vt: 'GLC-VT-024', hpVt: '1.4200', nc: '0.0650', may: '0.0420' },
      { ma: '4', noiDung: 'Bê tông thân mố C30 (giả lập)', donVi: 'm3', khoiLuong: '840', hangMuc: 'Cầu — mố', vt: 'GLC-VT-002', hpVt: '0.4150', nc: '1.8500', may: '0.0950' },
      { ma: '5', noiDung: 'Cốt thép thân mố D>18 (giả lập)', donVi: 'tấn', khoiLuong: '96.5', hangMuc: 'Cầu — mố', vt: 'GLC-VT-011', hpVt: '1.0200', nc: '9.6000', may: '0.4100' },
    ];
    const priceOf: Record<string, bigint> = { 'GLC-VT-024': 285_000n, 'GLC-VT-002': 1_620_000n, 'GLC-VT-011': 15_650_000n };
    const lineBody = lines.map((l) => ({
      ma: l.ma, noiDung: l.noiDung, donVi: l.donVi, khoiLuong: l.khoiLuong, hangMuc: l.hangMuc,
      phanTich: [
        ...(l.vt && mat(l.vt) ? [{ loai: 'VAT_LIEU', ma: l.vt, ten: `Vật liệu ${l.vt} (giả lập)`, vatTuId: mat(l.vt), haoPhi: l.hpVt, nguon: 'BANG_GIA_PHUONG_AN' }] : []),
        { loai: 'NHAN_CONG', ma: 'NC-3.5', ten: 'Nhân công bậc 3,5/7 (giả lập)', haoPhi: l.nc, nguon: 'BANG_GIA_PHUONG_AN' },
        { loai: 'MAY', ma: 'MAY-TH', ten: 'Máy thi công tổng hợp (giả lập)', haoPhi: l.may, nguon: 'BANG_GIA_PHUONG_AN' },
      ],
    }));
    const sheet = [
      ...Object.entries(priceOf).map(([ma, gia]) => ({ loai: 'VAT_LIEU', ma, ten: `Vật liệu ${ma} (giả lập)`, donVi: ma === 'GLC-VT-011' ? 'tấn' : ma === 'GLC-VT-002' ? 'tấn' : 'm3', donGia: String(gia) })),
      { loai: 'NHAN_CONG', ma: 'NC-3.5', ten: 'Nhân công bậc 3,5/7 (giả lập)', donVi: 'công', donGia: '320000' },
      { loai: 'MAY', ma: 'MAY-TH', ten: 'Máy thi công tổng hợp (giả lập)', donVi: 'ca', donGia: '2850000' },
    ];
    const estimate = async (code: string, approve: boolean, profitBp: number) => {
      const o = byCode.get(code);
      if (!o) return;
      const e = await this.call(planner, 'POST', `/dau-thau/co-hoi/${o.id}/gia-du-thau`, { phuongAn: 'A', ghiChu: 'Giả định: thi công hai mũi, nguồn vật liệu mỏ trong tỉnh (giả lập).' });
      await this.call(planner, 'PUT', `/dau-thau/gia-du-thau/${e.id}`, { tyLeChiPhiChung: 650, tyLeDuPhong: 300, tyLeLoiNhuan: profitBp, tinhThue: true });
      await this.call(planner, 'PUT', `/dau-thau/gia-du-thau/${e.id}/bang-gia`, { bangGia: sheet });
      await this.call(planner, 'PUT', `/dau-thau/gia-du-thau/${e.id}/dong`, { dong: lineBody });
      if (!approve) return;
      await this.call(planner, 'POST', `/dau-thau/gia-du-thau/${e.id}/trinh`);
      for (let i = 0; i < 4; i++) {
        const now = await this.call(planner, 'GET', `/dau-thau/gia-du-thau/${e.id}`);
        if (now.trangThai !== 'CHO_DUYET') break;
        await this.call(board, 'POST', `/dau-thau/gia-du-thau/${e.id}/quyet-dinh`, { quyetDinh: 'DUYET', yKien: 'Đồng ý giá dự thầu phương án A (giả lập).' });
      }
    };
    await estimate('GLC-CH-05', true, 500);
    await estimate('GLC-CH-04', false, 450);
    await estimate('GLC-CH-01', false, 600);
  }

  private async accounting(): Promise<void> {
    const chief = await this.as('KE_TOAN_TRUONG', null);
    const projects = await this.projects();
    const from = `${this.c.today.slice(0, 4)}-01-01`;
    const existing = (await this.call(chief, 'GET', '/ke-toan/anh-xa')) as Json;
    const mapped = new Set(((existing.muc ?? []) as Json[]).map((m) => `${m.loai}|${m.maNoiBo}`));
    const map = async (loai: string, maNoiBo: string, maKeToan: string, tenKeToan: string) => {
      if (mapped.has(`${loai}|${maNoiBo}`)) return; // danh mục dùng chung (khoản mục) đã ánh xạ ở lần nạp khác
      mapped.add(`${loai}|${maNoiBo}`);
      await this.call(chief, 'POST', '/ke-toan/anh-xa', { loai, maNoiBo, maKeToan, tenKeToan, hieuLucTu: from });
    };
    // Ánh xạ sang mã bên kế toán giả lập: công trình "CT.<mã>", đối tượng "DT.<mã>", khoản mục "KM.<mã>".
    for (const [code, id] of projects) {
      if (!code.startsWith('GLC-')) continue;
      await map('CONG_TRINH', id, `CT.${code.slice(4)}${this.c.sfx}`, `Công trình ${code} (giả lập)`);
    }
    const partners = (await this.call(this.c.admin, 'GET', '/doi-tac')) as { id: string; code: string; name: string; roles: string[] }[];
    for (const p of partners.filter((x) => x.code.startsWith('GLC-') && this.own(x.code) && (x.roles.includes('CHU_DAU_TU') || x.roles.includes('NHA_CUNG_CAP') || x.roles.includes('THAU_PHU')))) {
      await map('DOI_TUONG', p.id, `DT.${p.code.slice(4)}`, p.name);
    }
    const candidates = (await this.call(chief, 'GET', '/ke-toan/anh-xa/ung-vien?loai=KHOAN_MUC')) as { maNoiBo: string; ten: string }[];
    for (const k of candidates.slice(0, 12)) {
      await map('KHOAN_MUC', k.maNoiBo, `KM.${k.maNoiBo}`, k.ten);
    }

    // Số dư công nợ phải trả nhà cung cấp do bên kế toán giả lập xuất ra (mã đối tượng, mã công trình theo ánh xạ vừa ghi), để đối
    // chiếu với phần mềm: khớp mọi dòng trừ một dòng lệch 1.500.000 đồng (bút toán chi chưa ghi bên kế toán — tình huống giả lập).
    await this.balanceImport(chief, projects, partners);

    // Kỳ quản trị: khóa hai tháng cách đây 6 và 5 tháng (các tháng gần đây còn nhập nhật ký, chấm công, kho nên không khóa).
    if (!this.c.lockPeriods) return;
    const months = [monthBack(this.c.today, 6), monthBack(this.c.today, 5)];
    for (const m of months) {
      const cal = await this.call(chief, 'GET', `/ke-toan/ky-quan-tri?nam=${m.slice(0, 4)}`);
      if (((cal.thang ?? []) as Json[]).some((x) => x.thang === m && x.trangThai === 'KHOA')) continue;
      await this.call(chief, 'POST', `/ke-toan/ky-quan-tri/${m}/khoa`);
    }
    // Chốt hiệu quả hai tháng đó cho các dự án đã có hợp đồng nhận thầu (kể cả dự án đã đóng).
    const stages = new Set(['DANG_THI_CONG', 'TAM_DUNG', 'HOAN_THANH_BAO_HANH', 'QUYET_TOAN']);
    for (const p of this.c.data.duAn.filter((x: Json) => stages.has(x.giaiDoan))) {
      const id = projects.get(p.ma);
      if (!id) continue;
      for (const m of months) await this.call(chief, 'POST', `/du-an/${id}/hieu-qua/chot`, { thang: m });
    }
  }

  private async balanceImport(chief: string, projects: Map<string, string>, partners: { id: string; code: string }[]): Promise<void> {
    if (!this.c.api.upload) throw new Error('Lệnh nạp cần gửi được tệp (số dư kế toán).');
    const rows: [string, string, number][] = [];
    for (const [code, id] of projects) {
      if (!code.startsWith('GLC-')) continue;
      const debt = await this.call(chief, 'GET', `/du-an/${id}/cong-no-nha-cung-cap`);
      for (const r of (debt.nhaCungCap ?? []) as Json[]) {
        const partner = partners.find((p) => p.id === r.nhaCungCapId);
        if (!partner || BigInt(r.conPhaiTra ?? 0) <= 0n) continue;
        rows.push([`DT.${partner.code.slice(4)}`, `CT.${code.slice(4)}${this.c.sfx}`, Number(r.conPhaiTra)]);
      }
      // Thầu phụ: phần mềm tính phải trả = hóa đơn mua vào − tiền đã chi theo hợp đồng giao thầu; bộ giả lập chưa có hóa đơn của thầu
      // phụ nên số dư âm (đã trả trước khi nhận hóa đơn) — bên kế toán ghi đúng số đó.
      const contracts = (await this.call(chief, 'GET', `/du-an/${id}/hop-dong`)) as Json[];
      const owed = new Map<string, bigint>();
      for (const c of contracts.filter((x) => x.direction === 'GIAO_THAU')) {
        for (const e of (await this.call(chief, 'GET', `/hop-dong/${c.id}/thu-chi`)) as Json[]) {
          if (e.direction === 'CHI' && !e.cancelledAt && String(e.date).slice(0, 10) <= this.c.today) owed.set(e.partnerId, (owed.get(e.partnerId) ?? 0n) - BigInt(e.amount));
        }
      }
      for (const [partnerId, amount] of owed) {
        const partner = partners.find((p) => p.id === partnerId);
        if (partner && amount !== 0n) rows.push([`DT.${partner.code.slice(4)}`, `CT.${code.slice(4)}${this.c.sfx}`, Number(amount)]);
      }
    }
    if (!rows.length) return;
    rows[0]![2] -= 1_500_000;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('So du');
    ws.addRow(['Số dư công nợ phải trả xuất từ phần mềm kế toán (giả lập)']);
    ws.addRow(['Mã đối tượng', 'Mã công trình', 'Số dư']);
    for (const r of rows) ws.addRow(r);
    const buffer = new Uint8Array(await wb.xlsx.writeBuffer());
    await this.c.api.upload!('/ke-toan/so-du', { ngay: this.c.today, loai: 'CONG_NO_PHAI_TRA' }, {
      name: `so-du-phai-tra-${this.c.today}-gia-lap.xlsx`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: buffer,
    }, chief);
  }

  // ================================================================ Dự án có phần tiền

  async project(code: string, index: number, moneyCodes: string[]): Promise<'XONG' | 'DANG_DO'> {
    const projects = await this.projects();
    const projectId = projects.get(code);
    if (!projectId) throw new Error(`Dự án giả lập ${code} chưa có trong cơ sở dữ liệu.`);
    const p = this.c.data.duAn.find((x: Json) => x.ma === code);
    if (p.giaiDoan === 'HOAN_THANH_BAO_HANH') return this.warranty(code, projectId);
    const accountant = await this.as('KE_TOAN', code);
    if (((await this.call(accountant, 'GET', `/du-an/${projectId}/bao-hiem`)) as unknown[]).length > 0) return 'DANG_DO';
    const t = this.c.today;
    const main = await this.mainContract(accountant, projectId);
    const start = String(main.effectiveDate ?? main.signedDate).slice(0, 10);
    const end = addDays(start, Number(main.durationDays ?? 540));

    // 1. Bảo hiểm.
    const owner = this.c.data.doiTac.find((x: Json) => x.ma === p.chuDauTu);
    const insurer = 'Tổng công ty Bảo hiểm giả lập';
    const policies = [
      { loai: 'CONG_TRINH', hopDongId: main.id, benCoNghiaVu: 'CHU_DAU_TU', tenBenMua: owner?.ten ?? 'Chủ đầu tư (giả lập)', soTienBaoHiem: String(main.value), hieuLucTu: start, hieuLucDen: addDays(end, 30) },
      { loai: 'NGUOI_LAO_DONG', hopDongId: main.id, benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Công ty CP Xây lắp 368 (giả lập)', soTienBaoHiem: null, hieuLucTu: start, hieuLucDen: index === 1 ? addDays(t, 12) : addDays(end, 30) },
      { loai: 'BEN_THU_BA', hopDongId: main.id, benCoNghiaVu: 'NHA_THAU', tenBenMua: 'Công ty CP Xây lắp 368 (giả lập)', soTienBaoHiem: '5000000000', hieuLucTu: start, hieuLucDen: addDays(end, 30) },
    ];
    for (const [i, x] of policies.entries()) {
      await this.call(accountant, 'POST', `/du-an/${projectId}/bao-hiem`, { ...x, doanhNghiepBaoHiem: insurer, soHopDong: `BH-${code.slice(4)}-${i + 1} (giả lập)`, ghiChu: 'Hợp đồng bảo hiểm giả lập.' });
    }

    // 2. Thiết bị cần kiểm định.
    const engineer = await this.as('KY_THUAT_HIEN_TRUONG', code);
    const devices = [
      { ma: `TB-${code.slice(4)}-01`, ten: 'Cân điện tử trạm trộn bê tông (giả lập)', loai: 'Cân điện tử', loaiKiemDinh: 'Kiểm định phương tiện đo' },
      { ma: `TB-${code.slice(4)}-02`, ten: 'Bình khí nén trạm trộn 500 lít (giả lập)', loai: 'Bình chịu áp lực', loaiKiemDinh: 'Kiểm định kỹ thuật an toàn' },
      { ma: `TB-${code.slice(4)}-03`, ten: 'Tời điện 2 tấn (giả lập)', loai: 'Thiết bị nâng', loaiKiemDinh: 'Kiểm định kỹ thuật an toàn' },
    ];
    for (const [i, d] of devices.entries()) {
      const eq = await this.call(engineer, 'POST', `/du-an/${projectId}/thiet-bi`, { ma: d.ma, ten: d.ten, loai: d.loai, chuSoHuu: 'Công ty CP Xây lắp 368', canKiemDinh: true, ghiChu: 'Thiết bị giả lập.' });
      const soon = i === 2 && index % 3 === 0;
      await this.call(engineer, 'POST', `/thiet-bi/${eq.id}/kiem-dinh`, {
        loaiKiemDinh: d.loaiKiemDinh, soGiayChungNhan: `KD-${code.slice(4)}-${i + 1} (giả lập)`, toChucKiemDinh: 'Trung tâm kiểm định giả lập',
        ngayKiemDinh: soon ? addDays(t, -355) : addDays(t, -40 - i * 20), hanKiemDinh: soon ? addDays(t, 10) : addDays(t, 325 - i * 20), ketQua: 'DAT',
      });
    }

    // 3. Sửa đổi bảo lãnh thực hiện hợp đồng (gia hạn 60 ngày).
    if (index % 3 === 0) {
      const gs = (await this.call(accountant, 'GET', `/bao-lanh?duAnId=${projectId}`)) as Json[];
      const perf = gs.find((g) => g.contractId === main.id && String(g.type).startsWith('THUC_HIEN') && g.status === 'HIEU_LUC');
      if (perf) {
        await this.call(accountant, 'POST', `/bao-lanh/${perf.id}/dieu-chinh`, {
          ngay: addDays(t, -7), ngayHetHanMoi: addDays(String(perf.expiryDate).slice(0, 10), 60), vanBan: `Thư sửa đổi bảo lãnh ${perf.letterNumber} — gia hạn 60 ngày theo phụ lục gia hạn hợp đồng (giả lập)`,
        });
      }
    }

    // 4. Đề nghị xuất hóa đơn cho kỳ thanh toán đã gửi chủ đầu tư.
    const periods = (await this.call(accountant, 'GET', `/hop-dong/${main.id}/thanh-toan/ky`)) as Json[];
    const sent = periods.find((k) => k.status === 'DA_GUI') ?? periods.filter((k) => k.status === 'DA_CHOT').at(-1);
    if (sent && BigInt(sent.giaTriDeNghi ?? 0) > 0n) {
      await this.call(accountant, 'POST', `/hop-dong/${main.id}/yeu-cau-hoa-don`, { noiDung: `Đề nghị xuất hóa đơn GTGT kỳ thanh toán số ${sent.periodNo} (giả lập)`, soTien: String(sent.giaTriDeNghi) });
    }

    // 5. Hóa đơn điện tử đầu vào cho các hóa đơn nhà cung cấp đã duyệt trả.
    const invoices = (await this.call(accountant, 'GET', `/du-an/${projectId}/hoa-don-nha-cung-cap`)) as Json[];
    for (const [i, head] of invoices.filter((x) => x.trangThai === 'DA_DUYET').entries()) {
      const inv = await this.call(accountant, 'GET', `/hoa-don-nha-cung-cap/${head.id}`);
      const seller = this.c.data.doiTac.find((x: Json) => x.ten === inv.nhaCungCap);
      // Hóa đơn điện tử là duy nhất theo (mã số thuế người bán, ký hiệu, số) trên toàn hệ thống. Lần nạp có hậu tố (bài kiểm thử)
      // dùng mã số thuế giả riêng theo hậu tố để không trùng hóa đơn của lần nạp khác; lệnh nạp thật dùng mã số thuế giả trong tệp.
      const tax = this.c.sfx ? `00${String(fnv(`${this.c.sfx}|${seller?.ma ?? inv.nhaCungCap}`) % 100_000_000).padStart(8, '0')}` : (seller?.maSoThue ?? `00${String(index).padStart(8, '0')}`);
      const xml = einvoiceXml({
        kyHieu: inv.kyHieu, so: inv.so, ngay: String(inv.ngay).slice(0, 10), tenBan: inv.nhaCungCap, mstBan: tax,
        thueSuatPhanVan: inv.thueSuatPhanVan ?? 800, truocThue: inv.truocThue, tienThue: inv.tienThue, tong: inv.tong, maCqt: `M1-${t.slice(2, 4)}-GL-${code.slice(4)}-${String(i + 1).padStart(4, '0')}`,
        dong: (inv.dong as Json[]).map((d) => ({ ten: d.tenVatTu, donVi: d.donVi, soLuong: d.soLuong, donGia: d.donGia, thanhTien: d.thanhTien })),
      });
      try {
        await this.call(accountant, 'POST', `/du-an/${projectId}/hoa-don-dien-tu`, { noiDungXml: xml, xacNhan: true });
      } catch (e) {
        if (!/→ 409/.test((e as Error).message)) throw e; // hóa đơn này đã nhập (chạy lại lệnh nạp)
      }
    }

    // 6. Kiểm kê vật tư hiện trường: tồn kho công trình × 97%.
    const manager = await this.as('CHI_HUY_TRUONG', code);
    const store = ((await this.call(this.c.admin, 'GET', '/kho')) as Json[]).find((k) => (k.projectId ?? k.duAnId) === projectId);
    if (store) {
      const stock = await this.call(this.c.admin, 'GET', `/kho/${store.id}/ton`);
      const rows = ((stock.dong ?? []) as Json[]).filter((r) => Number(r.soLuong ?? r.ton ?? 0) > 0).slice(0, 6);
      if (rows.length) {
        await this.call(manager, 'POST', `/du-an/${projectId}/kiem-ke-hien-truong`, {
          ngay: addDays(t, -1), ghiChu: 'Kiểm kê vật tư ở bãi công trường cuối tuần (giả lập).',
          dong: rows.map((r) => ({ vatTuId: r.vatTuId, soLuong: scaleQuantity(String(r.soLuong ?? r.ton), 97) })),
        });
      }
    }

    // 7. Công cụ dụng cụ.
    await this.tools(code, index, projectId, moneyCodes, projects);

    // 8. Bàn giao dở dang giữa hai tổ đội.
    if (index % 2 === 0) await this.wipHandover(code, projectId, main.id, manager);

    // 9. Phân bổ tiền thu liên danh.
    if ((p.hopDongNhanThau?.lienDanh ?? []).length > 0) await this.jvDistribution(code, main.id, accountant);
    return 'XONG';
  }

  private async tools(code: string, index: number, projectId: string, moneyCodes: string[], projects: Map<string, string>): Promise<void> {
    const equipment = await this.as('PHONG_THIET_BI', null);
    const manager = await this.as('CHI_HUY_TRUONG', code);
    const types = (await this.call(equipment, 'GET', '/cong-cu/loai')) as { id: string; ma: string }[];
    const type = (ma: string) => types.find((x) => x.ma === ma)?.id;
    if (!type('GL-MAY-TOAN-DAC') || !type('GL-XENG')) return; // bộ công cụ giả lập M31-12c chưa nạp
    const t = this.c.today;
    await this.call(equipment, 'POST', '/cong-cu/nhap-dau-ky', {
      projectId, ghiChu: 'Công cụ dụng cụ đang có ở công trường khi chuyển sang phần mềm (giả lập).',
      dong: [
        { loaiId: type('GL-MAY-TOAN-DAC'), soLuong: 1, tinhTrang: 'TOT', ngayDuaVaoDung: addDays(t, -400), ghiChu: 'Giả lập' },
        { loaiId: type('GL-MAY-KHOAN'), soLuong: 2, tinhTrang: 'TOT', ghiChu: 'Giả lập' },
        { loaiId: type('GL-DAY-AN-TOAN'), soLuong: 4, tinhTrang: 'TOT', ghiChu: 'Giả lập' },
        { loaiId: type('GL-XENG'), soLuong: 15, tinhTrang: 'TOT', ghiChu: 'Giả lập' },
      ],
    });
    const items = (await this.call(equipment, 'GET', `/cong-cu/cai?projectId=${projectId}`)) as Json[];
    const here = items.filter((x) => x.duAnViTriId === projectId);
    const station = here.find((x) => x.maLoai === 'GL-MAY-TOAN-DAC');
    const drill = here.find((x) => x.maLoai === 'GL-MAY-KHOAN');

    // Hiệu chuẩn máy toàn đạc (đạt, hạn 12 tháng).
    if (station) {
      await this.call(equipment, 'POST', `/cong-cu/cai/${station.id}/hieu-chuan`, {
        ngay: addDays(t, -20), ketQua: 'DAT', hanTiepTheo: addDays(t, 345), donViThucHien: 'Trung tâm đo lường giả lập', soGiayChungNhan: `HC-${code.slice(4)} (giả lập)`, ghiChu: 'Hiệu chuẩn định kỳ (giả lập).',
      });
      // Cấp máy toàn đạc cho kỹ thuật hiện trường; người nhận xác nhận trên ứng dụng.
      const engineerId = await this.userId('KY_THUAT_HIEN_TRUONG', code);
      const slip = await this.call(manager, 'POST', '/cong-cu/phieu', { loai: 'CAP_PHAT', projectId, nguoiNhanId: engineerId, ngay: addDays(t, -15), ghiChu: 'Cấp máy toàn đạc để đo đạc cắm cọc (giả lập).', dong: [{ caiId: station.id }] });
      await this.call(manager, 'POST', `/cong-cu/phieu/${slip.id}/gui-ky`);
      await this.call(await this.as('KY_THUAT_HIEN_TRUONG', code), 'POST', `/cong-cu/phieu/${slip.id}/ky-nhan`, { phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG', ghiChu: 'Đã nhận đủ máy và phụ kiện (giả lập).' });
    }
    // Biên bản hỏng máy khoan, phòng thiết bị xác nhận đưa đi sửa.
    if (drill && index % 3 === 1) {
      const inc = await this.call(manager, 'POST', '/cong-cu/bien-ban', { loai: 'HONG', caiId: drill.id, ngayPhatHien: addDays(t, -5), moTa: 'Máy khoan cháy chổi than, không chạy (giả lập).', nguyenNhan: 'Dùng liên tục quá thời gian khuyến nghị (giả lập).' });
      await this.call(equipment, 'POST', `/cong-cu/bien-ban/${inc.id}/xac-nhan`, { huongXuLy: 'SUA', ghiChu: 'Đưa về xưởng sửa (giả lập).' });
    }
    // Kiểm kê công cụ, phòng thiết bị duyệt.
    if (index % 4 === 0) {
      const st = await this.call(manager, 'POST', '/cong-cu/kiem-ke', { projectId, ngay: addDays(t, -2), ghiChu: 'Kiểm kê công cụ định kỳ 6 tháng (giả lập).' });
      const detail = await this.call(manager, 'GET', `/cong-cu/kiem-ke/${st.id}`);
      const lines = (detail.dong ?? []) as Json[];
      await this.call(manager, 'POST', `/cong-cu/kiem-ke/${st.id}/dem`, {
        dong: lines.map((l) => (l.caiId ? { dongId: l.id, coMat: true, tinhTrang: 'TOT' } : { dongId: l.id, soDem: String(l.soLuongSo ?? l.soSo ?? l.soLuong ?? '0') })),
      });
      await this.call(manager, 'POST', `/cong-cu/kiem-ke/${st.id}/trinh`);
      await this.call(equipment, 'POST', `/cong-cu/kiem-ke/${st.id}/duyet`, {});
    }
    // Nhận điều chuyển 5 xẻng từ dự án đứng trước.
    if (index > 0 && index % 2 === 0) {
      const fromCode = moneyCodes[index - 1]!;
      const fromId = projects.get(fromCode)!;
      const sender = await this.as('CHI_HUY_TRUONG', fromCode);
      const tr = await this.call(sender, 'POST', '/cong-cu/dieu-chuyen', { tuDuAnId: fromId, denDuAnId: projectId, ngay: addDays(t, -3), ghiChu: `Điều chuyển xẻng sang ${code} (giả lập).`, dong: [{ loaiId: type('GL-XENG'), soLuong: 5 }] });
      await this.call(sender, 'POST', `/cong-cu/dieu-chuyen/${tr.id}/gui`);
      await this.call(manager, 'POST', `/cong-cu/dieu-chuyen/${tr.id}/nhan`, { ghiChu: 'Nhận đủ 5 xẻng (giả lập).' });
    }
  }

  private async wipHandover(code: string, projectId: string, contractId: string, manager: string): Promise<void> {
    const crews = (this.c.data.dieuDong as Json[]).filter((d) => d.loai === 'TO_DOI' && d.duAn === code).map((d) => d.ma);
    if (crews.length < 2) return;
    const all = (await this.call(manager, 'GET', '/to-doi')) as { id: string; ma: string }[];
    const id = (ma: string) => all.find((x) => x.ma === `${ma}${this.c.sfx}`)?.id;
    const [a, b] = [id(crews[0]), id(crews[1])];
    if (!a || !b) return;
    const boq = await this.call(this.c.admin, 'GET', `/hop-dong/${contractId}/boq`);
    const line = ((boq.dong ?? []) as Json[]).find((l) => l.lineKey && Number(l.quantity ?? l.khoiLuong ?? 0) > 0);
    const qty = String(line?.quantity ?? line?.khoiLuong ?? '0');
    const h = await this.call(manager, 'POST', `/du-an/${projectId}/ban-giao-do-dang`, {
      ngayBanGiao: addDays(this.c.today, -4), benGiao: { loai: 'TO_DOI', toDoiId: a }, benNhan: { loai: 'TO_DOI', toDoiId: b }, viTri: 'Đoạn tuyến đầu dự án (giả lập)',
      lyDo: 'Điều tổ giao sang mũi thi công khác, tổ nhận làm tiếp phần dở dang (giả lập).',
      dong: line ? [{ dongBoqLineKey: line.lineKey, khoiLuongGiao: qty, khoiLuongDaLam: scaleQuantity(qty, 35), ghiChu: 'Đã làm khoảng 35% (giả lập).' }] : [{ noiDung: 'Phần việc dở dang (giả lập)', donVi: 'm3', khoiLuongDaLam: '120.000' }],
      vatTuThietBi: [
        { loai: 'VAT_TU', ten: 'Đá dăm còn tại bãi (giả lập)', donVi: 'm3', soLuong: '35', tinhTrang: 'Còn tốt' },
        { loai: 'THIET_BI', ten: 'Máy đầm cóc (giả lập)', donVi: 'cái', soLuong: '1', tinhTrang: 'Hoạt động bình thường' },
      ],
    });
    // Ảnh hiện trường bắt buộc trước khi trình: ảnh giả lập PNG ghi rõ "ẢNH GIẢ LẬP".
    if (!this.c.api.upload) throw new Error('Lệnh nạp cần gửi được tệp (ảnh hiện trường bàn giao dở dang).');
    for (const label of ['Hiện trạng phần việc dở dang', 'Vật tư, thiết bị bàn giao']) {
      // GD-21: ảnh giống ảnh chụp thật (data/gia-lap/anh-cong-truong), có nhãn ẢNH GIẢ LẬP – AI.
      const f = fakeSitePhoto('ban-giao', `ban-giao:${h.id}:${label}`, label, 'anh-ban-giao-gia-lap');
      await this.c.api.upload('/tep', { doiTuong: 'WipHandover', doiTuongId: h.id }, { name: f.name, type: f.type, content: new Uint8Array(f.content) }, manager);
    }
    await this.call(manager, 'POST', `/ban-giao-do-dang/${h.id}/trinh`);
    const director = await this.as('GIAM_DOC_DU_AN', code);
    await this.call(manager, 'POST', `/ban-giao-do-dang/${h.id}/xac-nhan`, { ben: 'GIAO', nguoiDaiDien: 'Tổ trưởng tổ giao (giả lập)' });
    await this.call(director, 'POST', `/ban-giao-do-dang/${h.id}/xac-nhan`, { ben: 'NHAN', nguoiDaiDien: 'Tổ trưởng tổ nhận (giả lập)' });
  }

  private async jvDistribution(code: string, contractId: string, accountant: string): Promise<void> {
    const entries = (await this.call(accountant, 'GET', `/hop-dong/${contractId}/thu-chi`)) as Json[];
    const receipt = entries.find((e) => e.direction === 'THU' && !e.cancelledAt);
    if (!receipt) return;
    const proposed = await this.call(accountant, 'POST', `/thu-chi/${receipt.id}/lien-danh/phan-bo`, { ghiChu: `Phân bổ lần thu ${receipt.documentRef ?? ''} cho thành viên liên danh (giả lập).` });
    const chief = await this.as('KE_TOAN_TRUONG', code);
    const decided = await this.call(chief, 'POST', `/phan-bo-lien-danh/${proposed.id}/quyet-dinh`, { dongY: true });
    const members = ((decided.dong ?? proposed.dong ?? []) as Json[]).filter((d) => !d.la368 && BigInt(d.soTien ?? 0) > 0n);
    for (const m of members) {
      await this.call(accountant, 'POST', `/phan-bo-lien-danh/${proposed.id}/chuyen`, { thanhVienId: m.thanhVienId, ngay: this.c.today, chungTu: `UNC chuyển phần liên danh ${code} (giả lập)` });
    }
  }

  // ================================================================ Dự án đang bảo hành

  private async warranty(code: string, projectId: string): Promise<'XONG' | 'DANG_DO'> {
    const editor = await this.as('PHONG_HOP_DONG', code);
    if (((await this.call(editor, 'GET', `/du-an/${projectId}/bao-hanh`)) as unknown[]).length > 0) return 'DANG_DO';
    const main = await this.mainContract(editor, projectId);
    const t = this.c.today;
    const start = addDays(String(main.effectiveDate ?? main.signedDate).slice(0, 10), Number(main.durationDays ?? 365));
    // Thời hạn bảo hành theo hợp đồng giả lập: công trình cầu 24 tháng, đường 12 tháng (số giả, không phải quy định).
    const months = /cầu/i.test(String(main.title ?? '')) ? 24 : 12;
    const endDay = addDays(start, months === 24 ? 730 : 365);
    const w = await this.call(editor, 'POST', `/du-an/${projectId}/bao-hanh`, {
      hopDongId: main.id, phamVi: 'Toàn bộ công trình theo hợp đồng (giả lập)', batDau: start, ketThuc: endDay, ghiChu: `Bảo hành ${months} tháng kể từ ngày nghiệm thu hoàn thành (giả lập).`,
    });
    const claims = [
      { noiDung: 'Nứt chân chim mặt bê tông bản mặt cầu nhịp 2 (giả lập)', viTri: 'Nhịp 2', ngayYeuCau: addDays(start, 60), hanSua: addDays(start, 90), suaXong: addDays(start, 82) },
      { noiDung: 'Lún cục bộ đường đầu cầu phía mố M2 (giả lập)', viTri: 'Đường đầu cầu mố M2', ngayYeuCau: addDays(t, -25), hanSua: addDays(t, -5), suaXong: null },
    ];
    const ended = endDay < t;
    for (const [i, c] of claims.entries()) {
      if (ended && i === 1) continue; // hết hạn bảo hành: không còn yêu cầu mở
      if (c.ngayYeuCau > t) continue;
      const res = await this.call(editor, 'POST', `/bao-hanh/${w.id}/yeu-cau-sua-chua`, { noiDung: c.noiDung, viTri: c.viTri, ngayYeuCau: c.ngayYeuCau, hanSua: c.hanSua });
      const claim = ((res.yeuCauSuaChua ?? []) as Json[]).at(-1);
      if (c.suaXong && claim && c.suaXong <= t) await this.call(editor, 'POST', `/yeu-cau-sua-chua/${claim.id}/da-sua`, { ngaySuaXong: c.suaXong, ghiChu: 'Đã trám vá, chủ đầu tư kiểm tra đạt (giả lập).' });
    }
    if (ended) {
      const director = await this.as('GIAM_DOC_DU_AN', code);
      await this.call(director, 'POST', `/bao-hanh/${w.id}/xac-nhan-hoan-thanh`, { vanBan: `Biên bản xác nhận hoàn thành bảo hành ${code} (giả lập)`, ngay: addDays(endDay, 5) < t ? addDays(endDay, 5) : t });
    }
    return 'XONG';
  }
}

/** Nạp một phần GL-8e. `moneyCodes`: mã các dự án có phần tiền, theo thứ tự (để biết dự án đứng trước khi điều chuyển công cụ). */
export async function loadFinanceUnit(ctx: FinanceContext, part: string, moneyCodes: string[]): Promise<'XONG' | 'DANG_DO'> {
  const f = new Finance(ctx);
  if (part === 'cong-ty') return f.company();
  return f.project(part, moneyCodes.indexOf(part), moneyCodes);
}

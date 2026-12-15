/**
 * GD-22c: lấp các mục demo còn trống — kho hồ sơ năng lực (#/ho-so-nang-luc) và vận chuyển, trạm trộn cho các dự án Nghệ An.
 *
 * Phần `nang-luc:cong-ty` (toàn công ty):
 * - Công trình đã làm: các công trình cũ (trước khi dùng phần mềm) nhập tay theo khối `nangLucVanChuyen.congTrinhDaLam` của tệp, cộng các
 *   hợp đồng đã nghiệm thu hoàn thành mà phần mềm gợi ý (GET /nang-luc/goi-y → đưa vào kho, số liệu lấy từ M1, M3). Tệp minh chứng (hợp
 *   đồng, biên bản nghiệm thu hoàn thành) là tệp văn bản ghi "TÀI LIỆU GIẢ LẬP"; cho phép dùng cho dự thầu trừ công trình `duocDung: false`.
 * - Trạm trộn thứ hai (Nghệ An): kho nguyên liệu, tồn đầu, trạm, cấp phối đã duyệt, đơn giá chuyển nội bộ (cùng cấp phối giả GL-8c).
 * Phần `nang-luc:<mã dự án>` (các dự án ở `tramTron.duAn`): mẻ trộn, vé giao bê tông (vé cuối còn đang đến để thấy ở "Nhận vé giao"),
 * kỹ thuật dự án nhận vé; dự án chưa có chuyến xe nào thì thêm chuyến chở đất đắp, đất thải bằng xe `xeChoDat` (xe chưa điều động, coi như xe
 * công ty tăng cường), chỉ huy trưởng xác nhận.
 *
 * Chỉ gọi API như các phần GL-8. Chạy lại không tạo trùng: mỗi bước kiểm mã đã có; dự án đã có vé giao của trạm này thì coi là dở dang.
 * Mọi chữ hiển thị ghi "(giả lập)"; tiền là số nguyên đồng. Không có thông tin thật.
 */
import type { ApiClient } from './fake-data-loader.js';
import { MIX_DESIGNS, PLANT_STOCK, chainageM, chainageText } from './fake-company-site-ops.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface CapabilityContext {
  api: ApiClient;
  admin: string;
  today: string;
  sfx: string;
  data: Json;
  addDays: (iso: string, n: number) => string;
  /** Token của tài khoản toàn công ty có vai trò (như phần công trường GL-8c). */
  companyToken: (role: string) => Promise<string>;
  /** Token của tài khoản vai trò ở dự án. */
  projectToken: (role: string, code: string) => Promise<string>;
  log?: (message: string) => void;
}

/** Mã đã kèm hậu tố (bài kiểm thử dùng hậu tố để không trùng). Mã trạm, kho, công trình đã làm theo cùng cách các phần GL-8. */
const withSfx = (ma: string, sfx: string) => `${ma}${sfx}`;

/** Các dự án được trạm thứ hai cấp bê tông (theo tệp). */
export function capabilityProjects(data: Json): string[] {
  const codes = new Set((data.duAn as Json[]).map((p) => p.ma));
  return ((data.nangLucVanChuyen?.tramTron?.duAn ?? []) as string[]).filter((c) => codes.has(c));
}

/** Các phần nạp GD-22c (nối sau cùng). */
export function capabilityUnits(data: Json): string[] {
  if (!data.nangLucVanChuyen) return [];
  return ['nang-luc:cong-ty', ...capabilityProjects(data).map((c) => `nang-luc:${c}`)];
}

/** Loại công trình (cấu hình nangLuc mặc định) đoán theo tên dự án cho công trình gợi ý từ hợp đồng. */
export function workTypeOfName(name: string): string {
  if (/^cầu/i.test(name.trim())) return 'CAU';
  if (/nút giao/i.test(name)) return 'NUT_GIAO';
  if (/hạ tầng/i.test(name)) return 'HA_TANG_KY_THUAT';
  return 'DUONG';
}

const evidence = (title: string, lines: string[]) => ({ name: 'tai-lieu-gia-lap.txt', type: 'text/plain', content: `${title} — TÀI LIỆU GIẢ LẬP, không phải văn bản thật.\n${lines.join('\n')}\n` });

export interface CapabilityCompanyResult {
  congTrinh: number;
  tramTron: number;
}

/** Phần toàn công ty. Trả 'DANG_DO' khi cả kho năng lực và trạm thứ hai đều đã có (lần trước đã làm). */
export async function loadCapabilityCompany(c: CapabilityContext): Promise<{ outcome: 'XONG' | 'DANG_DO'; result: CapabilityCompanyResult }> {
  const call = (token: string, method: string, path: string, body?: unknown) => c.api.call(method, path, body ?? {}, token);
  const spec = c.data.nangLucVanChuyen;
  const result: CapabilityCompanyResult = { congTrinh: 0, tramTron: 0 };
  const planner = await c.companyToken('PHONG_KE_HOACH');
  const plantToken = await c.companyToken('TRAM_TRUONG');
  const existingRefs = new Set(((await call(planner, 'GET', '/nang-luc/cong-trinh')) as { ma: string }[]).map((r) => r.ma));
  const plants = (await call(plantToken, 'GET', '/tram-tron')) as { ma: string }[];
  const refsDone = existingRefs.has(withSfx(spec.congTrinhDaLam[0].ma, c.sfx));
  const plantDone = plants.some((p) => p.ma === withSfx(spec.tramTron.ma, c.sfx));
  if (refsDone && plantDone) return { outcome: 'DANG_DO', result };

  // ---------------------------------------------------------------- 1. Kho hồ sơ năng lực
  if (!refsDone) {
    const created: { id: string; duocDung: boolean; ten: string }[] = [];
    for (const r of spec.congTrinhDaLam as Json[]) {
      const ma = withSfx(r.ma, c.sfx);
      if (existingRefs.has(ma)) continue;
      const row = await call(planner, 'POST', '/nang-luc/cong-trinh', {
        ma, ten: r.ten, tenChuDauTu: r.tenChuDauTu, loaiCongTrinh: r.loaiCongTrinh, capCongTrinh: r.capCongTrinh, diaDiem: r.diaDiem, vaiTro: r.vaiTro,
        giaTriHopDong: r.giaTriHopDong, giaTriPhan368: r.giaTriPhan368, namKhoiCong: r.namKhoiCong, namHoanThanh: r.namHoanThanh, tinhTrang: 'HOAN_THANH', ghiChu: r.ghiChu,
      });
      created.push({ id: row.id, duocDung: r.duocDung !== false, ten: r.ten });
    }
    // Hợp đồng nhận thầu đã nghiệm thu hoàn thành (dự án giả lập đã đóng) → đưa vào kho, số liệu lấy từ phần mềm. Chỉ hợp đồng của bộ này.
    const projects = new Map(((await call(c.admin, 'GET', '/du-an')) as { id: string; code: string; name: string }[]).map((p) => [p.id, p]));
    const own = (code: string | undefined) => (code && (!c.sfx || code.endsWith(c.sfx)) ? code.slice(0, code.length - c.sfx.length) : null);
    const suggestions = (await call(planner, 'GET', '/nang-luc/goi-y')) as Json[];
    for (const s of suggestions) {
      const hopDongId: string | undefined = s.hopDongId;
      const project = s.duAnId ? projects.get(s.duAnId) : undefined;
      const base = own(project?.code ?? s.maDuAn);
      if (!hopDongId || !base || !(c.data.duAn as Json[]).some((p) => p.ma === base)) continue;
      const ten = s.dienSan?.ten ?? project?.name ?? base;
      const row = await call(planner, 'POST', `/nang-luc/goi-y/${hopDongId}/dua-vao-kho`, {
        ma: withSfx(`NL-${base}`, c.sfx), loaiCongTrinh: s.dienSan?.loaiCongTrinh ?? workTypeOfName(ten),
        ghiChu: 'Đưa vào kho từ hợp đồng đã nghiệm thu hoàn thành trong phần mềm (giả lập).',
      });
      created.push({ id: row.id, duocDung: true, ten });
    }
    for (const r of created) {
      if (c.api.upload) {
        await c.api.upload('/nang-luc/tep', { doiTuong: 'ReferenceProject', doiTuongId: r.id, nhom: 'HOP_DONG' }, evidence('Hợp đồng thi công', [r.ten]), planner);
        if (r.duocDung) await c.api.upload('/nang-luc/tep', { doiTuong: 'ReferenceProject', doiTuongId: r.id, nhom: 'BIEN_BAN_NGHIEM_THU_HOAN_THANH' }, evidence('Biên bản nghiệm thu hoàn thành', [r.ten]), planner);
      }
      if (r.duocDung) await call(planner, 'POST', `/nang-luc/cong-trinh/${r.id}/cho-phep-dung`, { duocDung: true, ghiChu: 'Đủ hợp đồng và biên bản nghiệm thu hoàn thành (giả lập).' });
      result.congTrinh += 1;
    }
  }

  // ---------------------------------------------------------------- 2. Trạm trộn thứ hai (Nghệ An)
  if (!plantDone) {
    const t = spec.tramTron;
    const day = (n: number) => c.addDays(c.today, n);
    const chiefAccountant = await c.companyToken('KE_TOAN_TRUONG');
    const materials = new Map(((await call(c.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
    const mat = (ma: string) => {
      const id = materials.get(withSfx(ma, c.sfx));
      if (!id) throw new Error(`Vật tư giả lập ${ma} chưa có (phần khung:vat-tu chưa nạp).`);
      return id;
    };
    const stores = (await call(c.admin, 'GET', '/kho')) as { id: string; ma: string }[];
    let storeId = stores.find((w) => w.ma === withSfx(t.kho, c.sfx))?.id;
    if (!storeId) {
      storeId = (await call(c.admin, 'POST', '/kho', { ma: withSfx(t.kho, c.sfx), ten: t.tenKho, loai: 'CONG_TY', diaDiem: t.diaDiem })).id as string;
      const stockIn = await call(c.admin, 'POST', `/kho/${storeId}/phieu`, {
        loai: 'PHIEU_NHAP', ngay: day(-20), soChungTu: `TDK-TRAM-NA${c.sfx} (giả lập)`, lyDo: 'Tồn nguyên liệu trạm trộn Nghệ An chuyển sang phần mềm (giả lập)',
        dong: PLANT_STOCK.map(([ma, q, gia]) => ({ vatTuId: mat(ma), soLuong: q, donGia: gia.toString() })),
      });
      await call(c.admin, 'POST', `/phieu-kho/${stockIn.id}/ghi-so`);
    }
    const users = (await call(c.admin, 'GET', '/nguoi-dung')) as { id: string; username: string }[];
    const chief = (c.data.nguoiDung as Json[]).find((u) => u.vaiTro === 'TRAM_TRUONG');
    const plant = await call(plantToken, 'POST', '/tram-tron', {
      ma: withSfx(t.ma, c.sfx), ten: t.ten, loaiSanPham: 'BE_TONG_XI_MANG', diaDiem: t.diaDiem, khoId: storeId, canMayId: null,
      truongTramId: chief ? users.find((u) => u.username === withSfx(chief.tenDangNhap, c.sfx))?.id ?? null : null,
    });
    for (const d of MIX_DESIGNS) {
      const design = await call(plantToken, 'POST', `/tram-tron/${plant.id}/cap-phoi`, {
        ma: d.ma, tenSanPham: d.ten, donVi: 'M3', hieuLucTu: day(-60), ghiChu: 'Cấp phối giả lập — không phải cấp phối thiết kế thật (CHUA-DOI-CHIEU).',
        thanhPhan: d.thanhPhan.map(([ma, kl]) => ({ vatTuId: mat(ma), khoiLuong: kl, saiSoChoPhep: 300 })),
      });
      await call(plantToken, 'POST', `/cap-phoi/${design.id}/duyet`, { soVanBan: `TKCP-NA-${d.ma}/2026 (giả lập)`, ngayVanBan: day(-58), benDuyet: 'Phòng thí nghiệm hiện trường và tư vấn giám sát (giả lập)' });
      await call(chiefAccountant, 'POST', `/tram-tron/${plant.id}/don-gia-chuyen-noi-bo`, { maCapPhoi: d.ma, tuNgay: day(-60), donGia: d.donGia.toString(), ghiChu: 'Đơn giá chuyển nội bộ giả lập' });
    }
    result.tramTron += 1;
  }
  return { outcome: 'XONG', result };
}

export interface CapabilityProjectResult {
  meTron: number;
  veGiao: number;
  chuyenXe: number;
}

/** Hạng mục lá (không có hạng mục con) theo thứ tự cây. */
function leaves(tree: Json[]): Json[] {
  const out: Json[] = [];
  const walk = (n: Json) => (n.children?.length ? n.children.forEach(walk) : out.push(n));
  tree.forEach(walk);
  return out;
}

/** Phần của một dự án Nghệ An. 'DANG_DO' khi dự án đã có vé giao của trạm thứ hai (lần trước đã làm). */
export async function loadCapabilityProject(c: CapabilityContext, code: string, projectId: string): Promise<{ outcome: 'XONG' | 'DANG_DO'; result: CapabilityProjectResult }> {
  const call = (token: string, method: string, path: string, body?: unknown) => c.api.call(method, path, body ?? {}, token);
  const spec = c.data.nangLucVanChuyen;
  const index = capabilityProjects(c.data).indexOf(code);
  const result: CapabilityProjectResult = { meTron: 0, veGiao: 0, chuyenXe: 0 };
  const day = (n: number) => c.addDays(c.today, n);
  const hour = 3_600_000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const plantToken = await c.companyToken('TRAM_TRUONG');
  const equipment = await c.companyToken('PHONG_THIET_BI');
  const engineer = await c.projectToken('KY_THUAT_HIEN_TRUONG', code);
  const manager = await c.projectToken('CHI_HUY_TRUONG', code);
  const plant = ((await call(plantToken, 'GET', '/tram-tron')) as { id: string; ma: string }[]).find((x) => x.ma === withSfx(spec.tramTron.ma, c.sfx));
  if (!plant) throw new Error(`Trạm trộn giả lập ${spec.tramTron.ma} chưa có (phần nang-luc:cong-ty chưa nạp).`);
  const tickets = (await call(engineer, 'GET', `/du-an/${projectId}/ve-giao`)) as { tramId: string }[];
  if (tickets.some((v) => v.tramId === plant.id)) return { outcome: 'DANG_DO', result };

  const p = (c.data.duAn as Json[]).find((x) => x.ma === code);
  const machines = (await call(c.admin, 'GET', '/may')) as { id: string; ma: string }[];
  const machineOf = (ma: string) => machines.find((m) => m.ma === withSfx(ma, c.sfx))?.id ?? null;
  const materials = new Map(((await call(c.admin, 'GET', '/vat-tu?tatCa=1')) as { id: string; ma: string }[]).map((r) => [r.ma, r.id]));
  const mat = (ma: string) => materials.get(withSfx(ma, c.sfx))!;
  const leafs = leaves((await call(c.admin, 'GET', `/du-an/${projectId}/hang-muc`)) as Json[]);
  const lyTrinh = chainageM(p?.lyTrinh?.tu);

  // ---------------------------------------------------------------- Mẻ trộn, vé giao bê tông
  const design = MIX_DESIGNS[index % 2 === 0 ? 0 : 1];
  const batches: { id: string; qty: string }[] = [];
  for (const back of [2, 1]) {
    for (let k = 0; k < 3; k++) {
      const qty = '3';
      const at = new Date(`${day(-back)}T00:00:00.000Z`).getTime() + (0.5 + index * 0.1 + k * 0.4) * hour; // từ 07:30 giờ Việt Nam
      const r = await call(plantToken, 'POST', `/tram-tron/${plant.id}/me-tron`, {
        so: `NA${index + 1}-${day(-back).replace(/-/g, '').slice(2)}-${k + 1}${c.sfx}`.slice(0, 50), thoiDiemTron: iso(at), maCapPhoi: design.ma, khoiLuong: qty, doAm: '3.0',
        thanhPhan: design.thanhPhan.map(([ma, per]) => ({ vatTuId: mat(ma), thucCan: (Number(per) * Number(qty) * (1 + (k % 2 ? 0.003 : -0.002))).toFixed(3), soLo: `LO-TTNA-${ma.slice(-3)}-${day(-back)}` })),
      });
      if (r.trangThai === 'CAN_XU_LY') await call(plantToken, 'POST', `/me-tron/${r.id}/xu-ly`, { cachXuLy: 'Đã kiểm tra lại cân, mẻ đạt (giả lập).' });
      batches.push({ id: r.id, qty });
      result.meTron += 1;
    }
  }
  const mixer = machineOf('GLC-MAY-054');
  for (let v = 0; v < 3; v++) {
    const pair = batches.slice(v * 2, v * 2 + 2);
    const back = v < 2 ? 2 - v : 1;
    const out = new Date(`${day(-back)}T00:00:00.000Z`).getTime() + (2.5 + index * 0.1 + v * 0.5) * hour;
    const leaf = leafs.length ? leafs[(index + v) % leafs.length] : null;
    const ticket = await call(plantToken, 'POST', `/tram-tron/${plant.id}/ve-giao`, {
      maYeuCau: `gd22c-vg-${code}-${v + 1}${c.sfx}`, me: pair.map((b) => ({ meId: b.id, khoiLuong: b.qty })), xeMayId: mixer, tenTaiXe: `Lái xe bồn ${v + 1} (giả lập)`,
      gioDi: iso(out), duAnId: projectId, hangMucId: leaf?.id ?? null, viTri: `${leaf?.name ?? 'Kết cấu'}, ${chainageText(lyTrinh + 200 * (v + 1))} (giả lập)`,
      ghiChu: `${design.ten} cấp từ ${spec.tramTron.ten}`,
    });
    result.veGiao += 1;
    if (v === 2) continue; // vé cuối còn đang đến (thấy ở "Nhận vé giao")
    await call(engineer, 'POST', `/ve-giao/${ticket.id}/nhan`, v === 1
      ? { khoiLuongNhan: '5.5', khoiLuongLoai: '0.5', lyDoLoai: 'HONG', ghiChuLoai: 'Độ sụt không đạt, trả lại phần cuối (giả lập).', gioDen: iso(out + 0.9 * hour) }
      : { khoiLuongNhan: '6', gioDen: iso(out + 0.7 * hour) });
  }

  // ---------------------------------------------------------------- Chuyến xe chở đất (dự án chưa có chuyến nào)
  const trips = (await call(manager, 'GET', `/chuyen-xe?duAnId=${projectId}`)) as unknown[];
  const truck = machineOf(spec.xeChoDat);
  if (!trips.length && truck) {
    const locations = (await call(equipment, 'GET', '/dia-diem-van-chuyen')) as { id: string; ma: string }[];
    const loc = async (ma: string, body: Json) => locations.find((l) => l.ma === withSfx(ma, c.sfx))?.id ?? ((await call(equipment, 'POST', '/dia-diem-van-chuyen', { ma: withSfx(ma, c.sfx), ...body })).id as string);
    const toa = p?.toaDo ?? { viDo: 19.2, kinhDo: 105.6 };
    const site = await loc(`GLC-DD-${code}`, { ten: `Công trường ${p?.ten ?? code}`, loai: 'CONG_TRUONG', duAnId: projectId, lyTrinh: p?.lyTrinh?.tu ?? null, viDo: toa.viDo.toFixed(4), kinhDo: toa.kinhDo.toFixed(4) });
    const pit = await loc(`GLC-MO-${code}`, { ten: `Mỏ đất đắp ${p?.tinh ?? ''} (giả lập)`.trim(), loai: 'MO', viDo: (toa.viDo + 0.05).toFixed(4), kinhDo: (toa.kinhDo + 0.03).toFixed(4) });
    const dump = await loc(`GLC-BT-${code}`, { ten: `Bãi thải được chấp thuận ${p?.tinh ?? ''} (giả lập)`.trim(), loai: 'BAI_THAI', viDo: (toa.viDo - 0.02).toFixed(4), kinhDo: (toa.kinhDo + 0.02).toFixed(4) });
    const routes = (await call(equipment, 'GET', `/tuyen-van-chuyen?diemId=${site}`)) as { diemDiId?: string; diemDenId?: string }[];
    if (!routes.length) {
      await call(equipment, 'POST', '/tuyen-van-chuyen', { diemDiId: pit, diemDenId: site, cuLyKm: (6.5 + index).toFixed(1), hieuLucTu: day(-60), coChieuVe: true, ghiChu: 'Đo theo đồng hồ xe (giả lập).' });
      await call(equipment, 'POST', '/tuyen-van-chuyen', { diemDiId: site, diemDenId: dump, cuLyKm: '3.8', hieuLucTu: day(-60), coChieuVe: true, ghiChu: 'Đo theo đồng hồ xe (giả lập).' });
    }
    const soil = materials.get(withSfx('GLC-VT-048', c.sfx)) ?? null;
    const ids: string[] = [];
    let n = 0;
    for (const back of [3, 2, 1]) {
      for (const leg of [0, 1, 0]) {
        n += 1;
        const start = new Date(`${day(-back)}T00:00:00.000Z`).getTime() + (1 + n * 0.6 + index * 0.05) * hour;
        const r = await call(engineer, 'POST', '/chuyen-xe', {
          maYeuCau: `gd22c-cx-${code}-${n}${c.sfx}`, xeMayId: truck, tenTaiXe: 'Lái xe tăng cường (giả lập)', ngay: day(-back), gioNhan: iso(start), gioDo: iso(start + 0.5 * hour),
          diemNhanId: leg === 0 ? pit : site, diemDoId: leg === 0 ? site : dump, vatTuId: leg === 0 ? soil : null, cachTinh: 'THUNG_XE', heSoDay: '0.9',
          ghiChu: leg === 0 ? 'Chở đất đắp nền đường (giả lập)' : 'Chở đất thải hữu cơ ra bãi thải (giả lập)',
        });
        ids.push(r.id ?? r.chuyen?.id);
        result.chuyenXe += 1;
      }
    }
    // Chỉ huy trưởng xác nhận các chuyến của hai ngày trước; chuyến hôm qua còn nháp chờ xác nhận.
    for (const id of ids.slice(0, 6)) await call(manager, 'POST', `/chuyen-xe/${id}/xac-nhan`);
  }
  return { outcome: 'XONG', result };
}

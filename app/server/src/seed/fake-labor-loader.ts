// M13-9b (docs/49 mục 4.9, 21): nạp phần NHÂN CÔNG VÀ MÁY THI CÔNG của bộ dữ liệu giả lập toàn chuỗi (khóa `nhanCongMay` trong
// data/gia-lap/chuoi-toan-trinh.json), QUA API bằng đúng vai trò từng bước:
// - danh mục tổ đội, công nhân, đơn giá công nội bộ, máy thi công, đơn giá giờ máy (tài khoản quản trị nạp dữ liệu);
// - điều động tổ, máy về dự án giả lập (đã xác nhận);
// - thẻ chấm công: kỹ thuật hiện trường lập và gửi, chỉ huy trưởng duyệt (người lập không tự duyệt). Duyệt thẻ thì sổ chi phí M12 tự ghi
//   bút toán nhân công (CHAM_CONG) và ca máy (CA_MAY) — việc M13-9; không ghi thẳng sổ ở đây.
// Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào. Tách riêng để máy chạy thử đã nạp bộ toàn chuỗi từ trước vẫn nạp thêm được.
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface LaborSeedContext {
  projectId: string;
  /** Dòng BOQ theo tên khóa trong bộ dữ liệu → khóa dòng và hạng mục. */
  lineOf: (key: string) => { lineKey: string; wbsNodeId: string | null };
  /** Hậu tố mã (bài kiểm thử dùng để mã không trùng giữa các lần chạy); lệnh nạp thật để trống. */
  suffix: string;
  tokens: {
    /** Quản trị nạp dữ liệu: danh mục, đơn giá nội bộ, máy, điều động. */
    admin: string;
    /** Kỹ thuật hiện trường: lập, gửi thẻ chấm công. */
    engineer: string;
    /** Chỉ huy trưởng: duyệt thẻ chấm công. */
    siteManager: string;
  };
}

export interface LaborSeedResult {
  toDoi: Record<string, string>;
  congNhan: Record<string, string>;
  may: Record<string, string>;
  theChamCongIds: string[];
  theDaDuyetIds: string[];
}

export async function loadLaborAndMachines(api: ApiClient, ctx: LaborSeedContext, spec: Json): Promise<LaborSeedResult> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const { admin, engineer, siteManager } = ctx.tokens;
  const sfx = ctx.suffix;
  const pick = (map: Record<string, string>, key: string, what: string) => {
    if (!map[key]) throw new Error(`Bộ dữ liệu giả lập chưa khai ${what} "${key}".`);
    return map[key];
  };

  // 1. Danh mục: tổ đội, công nhân (không có số căn cước, điện thoại, tài khoản — PL-17), đơn giá công nội bộ.
  const crews: Record<string, string> = {};
  for (const c of spec.toDoi) crews[c.khoa] = (await call(admin, 'POST', '/to-doi', { ma: `${c.ma}${sfx}`, ten: c.ten, loai: c.loai })).id;
  const workers: Record<string, string> = {};
  for (const w of spec.congNhan) {
    workers[w.khoa] = (await call(admin, 'POST', '/cong-nhan', { ma: `${w.ma}${sfx}`, hoTen: w.hoTen, toDoiId: pick(crews, w.toDoi, 'tổ đội'), nghe: w.nghe, bac: w.bac ?? null, loai: w.loai, ...(w.chungChi ? { chungChi: w.chungChi } : {}) })).id;
  }
  for (const r of spec.donGiaCong) await call(admin, 'POST', '/don-gia-cong', { nghe: r.nghe, bac: r.bac ?? null, tuNgay: r.tuNgay, soTien: r.soTien, ghiChu: r.ghiChu });

  // 2. Máy thi công và đơn giá giờ máy nội bộ (chỉ máy của 368; máy thuê tính tiền qua hóa đơn nhà cung cấp).
  const machines: Record<string, string> = {};
  for (const m of spec.may) {
    machines[m.khoa] = (await call(admin, 'POST', '/may', { ma: `${m.ma}${sfx}`, ten: m.ten, loaiMay: m.loaiMay, soHuu: m.soHuu, cachDo: m.cachDo })).id;
    if (m.donGia) await call(admin, 'POST', `/may/${machines[m.khoa]}/don-gia`, m.donGia);
  }

  // 3. Điều động về dự án giả lập, xác nhận luôn.
  for (const d of spec.dieuDong) {
    const target = d.may ? { loai: 'MAY', mayId: pick(machines, d.may, 'máy') } : { loai: 'TO_DOI', toDoiId: pick(crews, d.toDoi, 'tổ đội') };
    await call(admin, 'POST', '/dieu-dong', { ...target, duAnId: ctx.projectId, tuNgay: d.tuNgay, trangThai: 'XAC_NHAN', ghiChu: d.ghiChu });
  }

  // 4. Thẻ chấm công: cả tổ cùng một dòng công việc (hạng mục và dòng BOQ của dòng khai trong bộ dữ liệu).
  const sheetIds: string[] = [];
  const approvedIds: string[] = [];
  for (const [i, s] of spec.theChamCong.entries()) {
    const line = ctx.lineOf(s.dong);
    const work = { hangMucId: line.wbsNodeId, dongBoqKey: line.lineKey };
    const people = s.congNhan.map((k: string) => pick(workers, k, 'công nhân'));
    const sheet = await call(engineer, 'POST', `/du-an/${ctx.projectId}/cham-cong`, {
      khoaDongBo: `gia-lap-cham-cong-${i + 1}${sfx}`, ngay: s.ngay, ca: 'CA_NGAY', toDoiId: pick(crews, s.toDoi, 'tổ đội'),
      congNhan: people.map((id: string) => ({ congNhanId: id, coMat: 'CO_MAT', gioVao: '07:00', gioRa: '17:00', phutThuong: s.phut })),
      phanBo: people.map((id: string) => ({ congNhanId: id, ...work, moTa: 'Đắp nền đoạn D1 (giả lập)', phutThuong: s.phut })),
      may: s.may.map((m: Json) => ({ mayId: pick(machines, m.may, 'máy'), nguoiVanHanhId: m.nguoiVanHanh ? pick(workers, m.nguoiVanHanh, 'công nhân') : null, ...work, phutChay: m.phutChay, phutCho: m.phutCho ?? 0, lyDoCho: m.lyDoCho ?? null })),
    });
    await call(engineer, 'POST', `/cham-cong/${sheet.id}/gui-duyet`);
    sheetIds.push(sheet.id);
    if (s.duyet) {
      await call(siteManager, 'POST', `/cham-cong/${sheet.id}/duyet`);
      approvedIds.push(sheet.id);
    }
  }
  return { toDoi: crews, congNhan: workers, may: machines, theChamCongIds: sheetIds, theDaDuyetIds: approvedIds };
}

// GD-22b: hồ sơ kỹ thuật giả lập cho các mục demo còn trống — Mô hình BIM, ghim lỗi trên ảnh 360 đang hiện mặc định, Hồ sơ hoàn thành.
// Nạp QUA API bằng đúng vai trò của dự án (như GL-8b). Chỉ dữ liệu GIẢ: mô hình là tệp IFC mẫu tự sinh (data/gia-lap/mau-bim-360, cầu dầm
// 3 nhịp, không phải hồ sơ thiết kế thật); tài liệu hồ sơ hoàn thành là PDF tự dựng ghi "GIẢ LẬP"; số văn bản, tên người duyệt là giả.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GD-22b):
// - Mô hình BIM: kỹ thuật hiện trường tải bản A, chia sẻ; giám đốc dự án ghi nhận duyệt theo văn bản giả lập; kỹ thuật tải bản B (điều
//   chỉnh, còn đang soạn) để thấy chuỗi phiên bản. Trên bản A: ghim một tồn tại đang mở của dự án (nếu có), ghim một phiếu hỏi đáp (nếu
//   có), gắn vài cấu kiện với công việc tiến độ (nếu dự án có tiến độ).
// - Ảnh 360: trang Ảnh 360 mở mặc định ảnh đầu tiên (điểm theo tên, ngày cũ nhất) mà GL-8b chỉ ghim ảnh mới nhất, nên trang trống. Ảnh
//   đầu của mỗi điểm chụp (tối đa 3 điểm) chưa có ghim thì thêm một ghim lỗi (an toàn, chất lượng, vệ sinh) mở phiếu khắc phục mới.
// - Hồ sơ hoàn thành: kỹ thuật khởi tạo danh mục từ bộ mục mặc định (CHUA-DOI-CHIEU Phụ lục VII), mục chưa có tài liệu tự gom thì đính
//   kèm bản PDF giả lập cho khoảng một nửa và ghi "đủ"; một số mục "đang lập"; một mục "không áp dụng" có lý do.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTextPdf } from '../signature/pdf-text.js';
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const here = dirname(fileURLToPath(import.meta.url));
/** Tệp IFC mẫu tự sinh (tools/sinh-mau-bim-360). SEED_MAU_BIM_FILE để trỏ nơi khác (kiểm thử). */
export function sampleIfcPath(): string {
  return process.env.SEED_MAU_BIM_FILE ?? resolve(here, '../../../../data/gia-lap/mau-bim-360/cau-mau-3-nhip-gia-lap.ifc');
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
const viDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export interface TechDocsActors {
  /** Kỹ thuật hiện trường: tải mô hình, ghim, gắn tiến độ, ghim ảnh 360, lập hồ sơ hoàn thành. */
  engineer: string;
  /** Giám đốc dự án: ghi nhận duyệt mô hình. */
  director: string;
}

export interface TechDocsSpec {
  code: string;
  projectName: string;
  projectId: string;
  today: string;
  ownerName: string;
  /** Id người dùng chỉ huy trưởng (người xử lý ghim). */
  siteManagerId: string | null;
  seed: number;
}

export interface TechDocsCount {
  moHinh: number;
  ghimMoHinh: number;
  ganTienDo: number;
  ghim360: number;
  mucHoanThanh: number;
  mucDu: number;
  tepHoanThanh: number;
}

/** Ba ghim lỗi cho ảnh đầu của mỗi điểm chụp 360. */
export const PINS_360 = [
  { loai: 'AN_TOAN', mucDo: 'TRUNG_BINH', tieuDe: 'Thiếu rào chắn mép hố đào cạnh đường công vụ (giả lập)', x: 4200, y: 6100, han: 3 },
  { loai: 'CHAT_LUONG', mucDo: 'NHE', tieuDe: 'Cốt thép chờ để lâu ngoài trời, gỉ bề mặt, cần vệ sinh trước khi đổ bê tông (giả lập)', x: 6100, y: 5600, han: 7 },
  { loai: 'VE_SINH', mucDo: 'NHE', tieuDe: 'Đất đá rơi vãi trên đường dân sinh, chưa có người quét dọn (giả lập)', x: 2500, y: 6800, han: -2 },
] as const;

/** Chọn mục lá cho hồ sơ hoàn thành theo vị trí (đều, ổn định): ~1/2 đính kèm và ghi đủ, ~1/4 đang lập, 1 không áp dụng. */
export function completionPlan(leafIds: readonly string[]): { du: string[]; dangLap: string[]; khongApDung: string | null } {
  const du: string[] = [];
  const dangLap: string[] = [];
  let khongApDung: string | null = null;
  leafIds.forEach((id, i) => {
    if (i === leafIds.length - 1 && leafIds.length >= 4) khongApDung = id;
    else if (i % 4 === 0 || i % 4 === 2) du.push(id);
    else if (i % 4 === 1) dangLap.push(id);
  });
  return { du, dangLap, khongApDung };
}

export async function loadProjectTechDocs(api: ApiClient, a: TechDocsActors, s: TechDocsSpec): Promise<TechDocsCount> {
  if (!api.upload) throw new Error('Lệnh nạp cần gửi được tệp (mô hình IFC, tài liệu giả lập).');
  const upload = api.upload.bind(api);
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const day = (n: number) => addDays(s.today, n);
  const count: TechDocsCount = { moHinh: 0, ghimMoHinh: 0, ganTienDo: 0, ghim360: 0, mucHoanThanh: 0, mucDu: 0, tepHoanThanh: 0 };

  // ---------------------------------------------------------------- 1. Mô hình BIM
  const ifc = readFileSync(sampleIfcPath());
  const modelA = await upload(`/du-an/${s.projectId}/mo-hinh`, { ten: `Mô hình kết cấu ${s.code} (giả lập)`, kyHieu: 'A' }, { name: `${s.code}-KC-A.ifc`, type: 'application/octet-stream', content: new Uint8Array(ifc) }, a.engineer);
  count.moHinh++;
  await call(a.engineer, 'POST', `/mo-hinh/${modelA.id}/chia-se`, { ghiChu: 'Chia sẻ để ban chỉ huy và tư vấn xem xét (giả lập).' });
  await call(a.director, 'POST', `/mo-hinh/${modelA.id}/ghi-nhan-duyet`, {
    nguoiDuyet: `${s.ownerName}`, vanBanDuyet: `Văn bản số ${200 + (s.seed % 700)}/BQLDA-KT (giả lập)`, ngayDuyet: day(-20),
  });
  await upload(`/du-an/${s.projectId}/mo-hinh`, { thayChoId: modelA.id, kyHieu: 'B', noiDungThayDoi: 'Điều chỉnh cao độ đáy dầm nhịp 2 theo ý kiến tư vấn thiết kế (giả lập).' },
    { name: `${s.code}-KC-B.ifc`, type: 'application/octet-stream', content: new Uint8Array(ifc) }, a.engineer);
  count.moHinh++;

  const detail = (await call(a.engineer, 'GET', `/mo-hinh/${modelA.id}`)) as { phanTu: { expressId: number; globalId: string | null; type: string; name: string | null }[] };
  const elements = detail.phanTu.filter((e) => /BEAM|COLUMN|SLAB|FOOTING|PILE|MEMBER|WALL|RAILING|PLATE/i.test(e.type));
  const pick = (i: number) => elements[(s.seed + i * 7) % Math.max(1, elements.length)];
  const issues = (await call(a.engineer, 'GET', `/du-an/${s.projectId}/ton-tai`)) as { id: string; trangThai: string }[];
  const openIssue = issues.find((x) => x.trangThai === 'MO') ?? issues[0];
  if (openIssue && pick(0)) {
    await call(a.engineer, 'POST', `/mo-hinh/${modelA.id}/ghim`, {
      loai: 'TON_TAI', expressId: pick(0)!.expressId, globalId: pick(0)!.globalId, tonTaiId: openIssue.id,
      ghiChu: 'Vị trí tồn tại trên mô hình (giả lập).', nguoiXuLyId: s.siteManagerId,
    });
    count.ghimMoHinh++;
  }
  const rfis = (await call(a.engineer, 'GET', `/du-an/${s.projectId}/hoi-dap`)) as { id: string }[];
  if (rfis[0] && pick(1)) {
    await call(a.engineer, 'POST', `/mo-hinh/${modelA.id}/ghim`, {
      loai: 'HOI_DAP', expressId: pick(1)!.expressId, globalId: pick(1)!.globalId, hoiDapId: rfis[0].id, ghiChu: 'Câu hỏi về cấu kiện này (giả lập).',
    });
    count.ghimMoHinh++;
  }
  const schedules = (await call(a.engineer, 'GET', `/du-an/${s.projectId}/tien-do`)) as { id: string; trangThai: string }[];
  const schedule = schedules.find((x) => x.trangThai !== 'HUY') ?? schedules[0];
  if (schedule) {
    const tasks = (((await call(a.engineer, 'GET', `/tien-do/${schedule.id}`)) as Json).congViec ?? []) as { id: string; loai?: string }[];
    const leafTasks = tasks.filter((t) => t.loai !== 'TOM_TAT' && t.loai !== 'NHOM');
    const pool = leafTasks.length ? leafTasks : tasks;
    for (let i = 0; i < Math.min(3, pool.length, elements.length); i++) {
      const el = pick(i + 2)!;
      await call(a.engineer, 'POST', `/mo-hinh/${modelA.id}/gan-tien-do`, { expressId: el.expressId, globalId: el.globalId, congViecId: pool[(s.seed + i) % pool.length]!.id });
      count.ganTienDo++;
    }
  }

  // ---------------------------------------------------------------- 2. Ghim lỗi trên ảnh 360 đang hiện mặc định
  const board = (await call(a.engineer, 'GET', `/du-an/${s.projectId}/anh-360`)) as { diem: { ten: string; anh: { id: string; soGhim: number }[] }[] };
  for (const [i, group] of (board.diem ?? []).slice(0, PINS_360.length).entries()) {
    const first = group.anh[0];
    if (!first || first.soGhim > 0) continue;
    const p = PINS_360[i]!;
    await call(a.engineer, 'POST', `/anh-360/${first.id}/ghim`, {
      loai: p.loai, xPhanVan: p.x, yPhanVan: p.y, mucDo: p.mucDo, tieuDe: p.tieuDe, moTa: 'Phát hiện khi xem lại ảnh 360 lần chụp đầu (giả lập).',
      nguoiXuLyId: s.siteManagerId, hanSua: day(p.han),
    });
    count.ghim360++;
  }

  // ---------------------------------------------------------------- 3. Hồ sơ hoàn thành
  const tree = (await call(a.engineer, 'POST', `/du-an/${s.projectId}/ho-so-hoan-thanh/khoi-tao`)) as { muc: { id: string; ten: string; laNhom: boolean; soTaiLieuTuGom: number; soTep: number }[] };
  const leaves = tree.muc.filter((m) => !m.laNhom);
  count.mucHoanThanh = leaves.length;
  const withoutDocs = leaves.filter((m) => m.soTaiLieuTuGom === 0 && m.soTep === 0);
  const plan = completionPlan(withoutDocs.map((m) => m.id));
  const nameOf = new Map(leaves.map((m) => [m.id, m.ten]));
  for (const [i, id] of plan.du.entries()) {
    const ten = nameOf.get(id) ?? 'Tài liệu';
    const pdf = await renderTextPdf(`${ten} — ${s.code} (GIẢ LẬP)`, [
      `Dự án: ${s.projectName}`, `Bản quét lưu hồ sơ hoàn thành công trình, ngày ${viDay(day(-10 + (i % 7)))}.`, 'Tài liệu giả lập, không có giá trị pháp lý.',
    ]);
    await upload('/tep', { doiTuong: 'CompletionItem', doiTuongId: id }, { name: `HSHT-${s.code}-${String(i + 1).padStart(2, '0')}.pdf`, type: 'application/pdf', content: pdf }, a.engineer);
    count.tepHoanThanh++;
    await call(a.engineer, 'POST', `/ho-so-hoan-thanh/muc/${id}/trang-thai`, { trangThai: 'DU', ghiChu: 'Đã đủ bản gốc và bản quét (giả lập).' });
    count.mucDu++;
  }
  for (const id of plan.dangLap) {
    await call(a.engineer, 'POST', `/ho-so-hoan-thanh/muc/${id}/trang-thai`, { trangThai: 'DANG_LAP', ghiChu: 'Đang tập hợp, chờ bên liên quan ký (giả lập).' });
  }
  if (plan.khongApDung) {
    await call(a.engineer, 'POST', `/ho-so-hoan-thanh/muc/${plan.khongApDung}/trang-thai`, { trangThai: 'KHONG_AP_DUNG', lyDo: 'Công trình không có hạng mục này (giả lập).' });
  }
  return count;
}

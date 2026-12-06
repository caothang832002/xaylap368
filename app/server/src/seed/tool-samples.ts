// M31-12c (docs/64 mục 3.7, 4.7; PL-79 — đề xuất, CHUA-DOI-CHIEU): nạp bộ công cụ dụng cụ giả lập (data/gia-lap/m31-cong-cu.json) QUA API bằng tài khoản có
// CONG_CU_DANH_MUC. Chỉ dữ liệu tự tạo: không giá trị tiền, không chu kỳ hiệu chuẩn, không số seri. Loại đã có mã thì bỏ qua; dự án đã có công cụ nào
// thì không nhập đầu kỳ lần nữa (chạy lại lệnh nạp không nhân đôi).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL_SAMPLE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../data/gia-lap/m31-cong-cu.json');
export const TOOL_SAMPLE_NOTE = 'giả lập';
const CONDITIONS = ['TOT', 'CAN_SUA', 'DANG_SUA', 'HONG'];

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface ToolSampleApi {
  call(method: string, path: string, body: unknown, token: string): Promise<unknown>;
}

/** Đọc và kiểm tệp: mỗi tên loại ghi rõ "giả lập"; không có giá trị tiền, chu kỳ, số seri, mã cái; mỗi dòng nhập đầu kỳ trỏ tới loại có trong tệp. */
export function readToolSamples(file = TOOL_SAMPLE_FILE): Json {
  const spec = JSON.parse(readFileSync(file, 'utf8')) as Json;
  if (!Array.isArray(spec?.loai) || !Array.isArray(spec?.nhapDauKy)) throw new Error(`${file}: thiếu danh sách loại hoặc nhập đầu kỳ.`);
  const codes = new Set<string>();
  for (const t of spec.loai) {
    if (typeof t.ten !== 'string' || !t.ten.toLowerCase().includes(TOOL_SAMPLE_NOTE)) throw new Error(`${file}: tên loại ${t.ma} phải có chữ "${TOOL_SAMPLE_NOTE}".`);
    for (const k of ['giaTriThamKhao', 'soThangPhanBo', 'chuKyHieuChuanThang']) if (t[k] !== undefined && t[k] !== null) throw new Error(`${file}: loại ${t.ma} không được ghi ${k} (368 nhập).`);
    if (!['THEO_CAI', 'THEO_LO'].includes(t.theoDoi)) throw new Error(`${file}: loại ${t.ma} có cách theo dõi sai.`);
    codes.add(t.ma);
  }
  for (const l of spec.nhapDauKy) {
    if (!codes.has(l.loai)) throw new Error(`${file}: dòng nhập đầu kỳ trỏ tới loại "${l.loai}" không có trong tệp.`);
    for (const k of ['giaTriGhiNhan', 'soSeri', 'maCai']) if (l[k] !== undefined && l[k] !== null) throw new Error(`${file}: dòng nhập đầu kỳ không được ghi ${k}.`);
    if (l.tinhTrang !== undefined && !CONDITIONS.includes(l.tinhTrang)) throw new Error(`${file}: tình trạng "${l.tinhTrang}" không hợp lệ.`);
    if (!Number.isInteger(l.soLuong) || l.soLuong < 1) throw new Error(`${file}: số lượng của dòng "${l.loai}" phải là số nguyên dương.`);
  }
  return spec;
}

export async function loadToolSamples(
  api: ToolSampleApi,
  token: string,
  projectId: string,
  spec: Json = readToolSamples(),
): Promise<{ loaiNap: string[]; loaiBoQua: string[]; soDongNhap: number; boQuaNhapDauKy: boolean }> {
  const have = (await api.call('GET', '/cong-cu/loai?tatCa=1', {}, token)) as { id: string; ma: string }[];
  const typeId = new Map(have.map((t) => [t.ma, t.id]));
  const loaiNap: string[] = [];
  const loaiBoQua: string[] = [];
  for (const t of spec.loai) {
    if (typeId.has(t.ma)) {
      loaiBoQua.push(t.ma);
      continue;
    }
    const created = (await api.call('POST', '/cong-cu/loai', { ma: t.ma, ten: t.ten, nhom: t.nhom, donVi: t.donVi, theoDoi: t.theoDoi, canHieuChuan: t.canHieuChuan ?? false, ghiChu: 'Bộ giả lập' }, token)) as { id: string };
    typeId.set(t.ma, created.id);
    loaiNap.push(t.ma);
  }
  const items = (await api.call('GET', `/cong-cu/cai?projectId=${projectId}`, {}, token)) as unknown[];
  const lots = (await api.call('GET', `/cong-cu/lo?projectId=${projectId}`, {}, token)) as unknown[];
  if (items.length > 0 || lots.length > 0) return { loaiNap, loaiBoQua, soDongNhap: 0, boQuaNhapDauKy: true };
  const dong = spec.nhapDauKy.map((l: Json) => ({ loaiId: typeId.get(l.loai), soLuong: l.soLuong, tinhTrang: l.tinhTrang ?? 'TOT', ghiChu: l.ghiChu ?? null }));
  await api.call('POST', '/cong-cu/nhap-dau-ky', { projectId, ghiChu: 'Nhập đầu kỳ bộ giả lập', dong }, token);
  return { loaiNap, loaiBoQua, soDongNhap: dong.length, boQuaNhapDauKy: false };
}

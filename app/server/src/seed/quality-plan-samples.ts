// M31-1b (docs/64 mục 3.1): nạp bộ mẫu ví dụ kế hoạch kiểm tra – thử nghiệm (data/gia-lap/m31-mau-ke-hoach-chat-luong.json) QUA API bằng
// tài khoản có CHAT_LUONG_MAU. Mẫu ví dụ — chưa đối chiếu tiêu chuẩn, 368 nhập mẫu thật. Mã đã có thì bỏ qua, không ghi đè mẫu người dùng đã
// sửa. Tệp có số liệu kỹ thuật (khối lượng mỗi lần, số lần cố định, tuổi thí nghiệm) thì dừng, không nạp dở.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const QUALITY_SAMPLE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../data/gia-lap/m31-mau-ke-hoach-chat-luong.json');
export const QUALITY_SAMPLE_NOTE = 'mẫu ví dụ — chưa đối chiếu tiêu chuẩn, 368 nhập mẫu thật';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface QualitySampleApi {
  call(method: string, path: string, body: unknown, token: string): Promise<unknown>;
}

/** Đọc và kiểm tệp mẫu ví dụ: mỗi mẫu ghi rõ "mẫu ví dụ", không có trường số liệu kỹ thuật. */
export function readQualitySamples(file = QUALITY_SAMPLE_FILE): Json {
  const spec = JSON.parse(readFileSync(file, 'utf8')) as Json;
  if (!Array.isArray(spec?.mau) || !Array.isArray(spec?.loaiThiNghiem)) throw new Error(`${file}: thiếu danh sách mẫu hoặc loại thí nghiệm.`);
  for (const m of spec.mau) {
    if (typeof m.ten !== 'string' || !m.ten.toLowerCase().includes(QUALITY_SAMPLE_NOTE)) throw new Error(`${file}: tên mẫu ${m.ma} phải có câu "${QUALITY_SAMPLE_NOTE}".`);
    for (const l of m.cacDong) {
      for (const k of ['khoiLuongMoiLan', 'soLanCoDinh']) if (l[k] !== undefined && l[k] !== null) throw new Error(`${file}: mẫu ví dụ ${m.ma} không được ghi số liệu kỹ thuật (${k}).`);
      if (!['MOI_LAN', 'KHI_CAN'].includes(l.tanSuat)) throw new Error(`${file}: mẫu ví dụ ${m.ma} chỉ dùng tần suất MOI_LAN hoặc KHI_CAN.`);
    }
  }
  for (const t of spec.loaiThiNghiem) if (t.cacTuoi?.length || t.soMauMotTo) throw new Error(`${file}: loại thí nghiệm ví dụ ${t.ma} không được ghi tuổi, số mẫu (368 nhập).`);
  return spec;
}

export async function loadQualitySamples(api: QualitySampleApi, token: string, spec: Json = readQualitySamples()): Promise<{ nap: string[]; boQua: string[] }> {
  const nap: string[] = [];
  const boQua: string[] = [];
  const types = (await api.call('GET', '/chat-luong/loai-thi-nghiem?tatCa=1', {}, token)) as { id: string; ma: string }[];
  const typeId = new Map(types.map((t) => [t.ma, t.id]));
  for (const t of spec.loaiThiNghiem) {
    if (typeId.has(t.ma)) continue;
    const created = (await api.call('POST', '/chat-luong/loai-thi-nghiem', { ma: t.ma, ten: t.ten, donViKetQua: t.donViKetQua ?? null }, token)) as { id: string };
    typeId.set(t.ma, created.id);
  }
  const have = new Set(((await api.call('GET', '/chat-luong/mau-ke-hoach?tatCa=1', {}, token)) as { ma: string }[]).map((m) => m.ma));
  for (const m of spec.mau) {
    if (have.has(m.ma)) {
      boQua.push(m.ma);
      continue;
    }
    const cacDong = m.cacDong.map(({ loaiThiNghiem, ...l }: Json) => ({ ...l, loaiThiNghiemId: loaiThiNghiem ? typeId.get(loaiThiNghiem) : null }));
    const created = (await api.call('POST', '/chat-luong/mau-ke-hoach', { ma: m.ma, ten: m.ten, loaiCongViec: m.loaiCongViec, cacDong }, token)) as { id: string };
    await api.call('POST', `/chat-luong/mau-ke-hoach/${created.id}/hieu-luc`, {}, token);
    nap.push(m.ma);
  }
  return { nap, boQua };
}

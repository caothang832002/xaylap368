// M26-5 (docs/58 mục C.3): đọc hai mẫu giả lập cầu và đường trong data/gia-lap/du-an-mau rồi nạp qua API.
// Mã đã có thì bỏ qua, không ghi đè mẫu người dùng đã sửa. Mẫu mới ở trạng thái nháp, rồi chuyển sang đang dùng.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { forbiddenContentKeys, ProjectTemplateContent, type TemplateContent } from '../projects/template-content.js';

export const SAMPLE_DISCLAIMER = 'Mẫu minh họa, không phải định mức hay tiến độ chuẩn';

const directory = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../data/gia-lap/du-an-mau');

export interface SampleTemplateFile {
  ma: string;
  ten: string;
  moTa: string;
  linhVuc: string;
  noiDung: TemplateContent;
}

export interface TemplateSeedApi {
  call(method: string, path: string, body: unknown, token: string): Promise<unknown>;
}

function textOf(value: unknown, file: string, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${file}: thiếu ${field}.`);
  return value.trim();
}

/** Đọc mọi tệp JSON trong thư mục mẫu. Lược đồ sai hoặc còn khóa cấm thì dừng, không nạp dở. */
export function readSampleTemplates(): SampleTemplateFile[] {
  const files = readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
  return files.map((file) => {
    const path = resolve(directory, file);
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${path}: ${message}`);
    }
    if (!raw || typeof raw !== 'object') throw new Error(`${path}: không phải đối tượng JSON.`);
    const row = raw as Record<string, unknown>;
    const moTa = textOf(row.moTa, path, 'mô tả');
    if (!moTa.includes(SAMPLE_DISCLAIMER)) throw new Error(`${path}: mô tả phải có câu "${SAMPLE_DISCLAIMER}".`);
    const parsed = ProjectTemplateContent.safeParse(row.noiDung);
    if (!parsed.success) throw new Error(`${path}: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
    const leaked = forbiddenContentKeys(parsed.data);
    if (leaked.length) throw new Error(`${path}: nội dung có khóa cấm ${leaked.join(', ')}.`);
    return { ma: textOf(row.ma, path, 'mã'), ten: textOf(row.ten, path, 'tên'), moTa, linhVuc: textOf(row.linhVuc, path, 'lĩnh vực'), noiDung: parsed.data };
  });
}

function codesOf(value: unknown): Set<string> {
  if (!Array.isArray(value)) throw new Error('Danh sách dự án mẫu không đúng dạng.');
  return new Set(value.map((row) => {
    if (!row || typeof row !== 'object' || typeof (row as { ma?: unknown }).ma !== 'string') throw new Error('Dòng dự án mẫu thiếu mã.');
    return (row as { ma: string }).ma;
  }));
}

function idOf(value: unknown): string {
  if (!value || typeof value !== 'object' || typeof (value as { id?: unknown }).id !== 'string') throw new Error('Máy chủ không trả mã mẫu vừa tạo.');
  return (value as { id: string }).id;
}

/**
 * Nạp mẫu còn thiếu. Không sửa mẫu đã có (kể cả khi nội dung tệp đổi), để lần chạy sau không đè bản người dùng đã sửa.
 * Trả về mã vừa nạp và mã bỏ qua.
 */
export async function loadSampleTemplates(api: TemplateSeedApi, token: string): Promise<{ nap: string[]; boQua: string[] }> {
  const samples = readSampleTemplates();
  const have = codesOf(await api.call('GET', '/du-an-mau', {}, token));
  const nap: string[] = [];
  const boQua: string[] = [];
  for (const sample of samples) {
    if (have.has(sample.ma)) {
      boQua.push(sample.ma);
      continue;
    }
    const created = await api.call('POST', '/du-an-mau', {
      ma: sample.ma, ten: sample.ten, moTa: sample.moTa, linhVuc: sample.linhVuc, noiDung: sample.noiDung,
    }, token);
    await api.call('POST', `/du-an-mau/${idOf(created)}/bat-dau-dung`, {}, token);
    nap.push(sample.ma);
  }
  return { nap, boQua };
}

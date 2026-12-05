// M28-7 (docs/61 mục 3.8): từ điển tìm `khoHoSo.tuDienTim` — từ viết tắt, đồng nghĩa hay dùng trong ngành.
// Bộ mặc định nhỏ do phần mềm đặt, 368 bổ sung qua PUT /cau-hinh/kho-ho-so/tu-dien-tim (quyền KHO_HO_SO_CAU_HINH).
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { parseInput } from '../../common/validation.js';

export const SEARCH_DICTIONARY_KEY = 'khoHoSo.tuDienTim';

export interface SearchDictionaryEntry {
  /** Từ viết tắt hoặc từ đồng nghĩa người dùng hay gõ, ví dụ "BBNT". */
  vietTat: string;
  /** Cụm đầy đủ, ví dụ "biên bản nghiệm thu". */
  dayDu: string;
}

const EntryInput = z.object({
  vietTat: z.string().trim().min(1, 'Thiếu từ viết tắt.').max(40),
  dayDu: z.string().trim().min(2, 'Thiếu cụm đầy đủ.').max(120),
});
export const SearchDictionaryBody = z.object({ muc: z.array(EntryInput).max(500) });

export function defaultSearchDictionary(): SearchDictionaryEntry[] {
  const e = (vietTat: string, dayDu: string): SearchDictionaryEntry => ({ vietTat, dayDu });
  return [
    e('BBNT', 'biên bản nghiệm thu'),
    e('HĐ', 'hợp đồng'),
    e('CV', 'công văn'),
    e('QĐ', 'quyết định'),
    e('NQ', 'nghị quyết'),
    e('TTr', 'tờ trình'),
    e('BC', 'báo cáo'),
    e('PL', 'phụ lục'),
    e('BV', 'bản vẽ'),
    e('BVTC', 'bản vẽ thi công'),
    e('HSHC', 'hồ sơ hoàn công'),
  ];
}

type SettingReader = { appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: unknown } | null> } };

export async function searchDictionary(db: SettingReader): Promise<SearchDictionaryEntry[]> {
  const row = await db.appSetting.findUnique({ where: { key: SEARCH_DICTIONARY_KEY } });
  if (!row) return defaultSearchDictionary();
  const parsed = SearchDictionaryBody.safeParse(row.value);
  return parsed.success ? parsed.data.muc : defaultSearchDictionary();
}

export function acceptedSearchDictionary(value: unknown): Prisma.InputJsonValue {
  const body = parseInput(SearchDictionaryBody, value);
  const seen = new Set<string>();
  for (const entry of body.muc) {
    const key = entry.vietTat.toLowerCase();
    if (seen.has(key)) throw new BadRequestException(`Từ viết tắt "${entry.vietTat}" bị lặp.`);
    seen.add(key);
  }
  return body as unknown as Prisma.InputJsonValue;
}

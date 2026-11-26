// Sổ đăng ký plugin đọc BOQ. Thêm phần mềm mới: registerBoqPlugin(plugin) hoặc thêm vào BUILTIN_PLUGINS.
import { detectHeader } from './header-detection.js';
import { BUILTIN_PLUGINS, GENERIC_PLUGIN } from './plugins.js';
import type { BoqReaderPlugin, BoqSheet, HeaderMatch } from './types.js';

const plugins: BoqReaderPlugin[] = [...BUILTIN_PLUGINS];

export function registerBoqPlugin(plugin: BoqReaderPlugin): void {
  if (plugins.some((p) => p.id === plugin.id)) throw new Error(`Plugin "${plugin.id}" đã được đăng ký.`);
  plugins.unshift(plugin);
}

export function listBoqPlugins(): readonly BoqReaderPlugin[] {
  return plugins;
}

export function getBoqPlugin(id: string): BoqReaderPlugin | undefined {
  return plugins.find((p) => p.id === id);
}

export interface SheetDetection {
  sheet: BoqSheet;
  plugin: BoqReaderPlugin;
  header: HeaderMatch | null;
}

/**
 * Tự chọn trang tính, plugin và dòng tiêu đề, không bắt người dùng chọn phần mềm.
 * Ưu tiên trang có tiêu đề khớp tốt nhất; trong trang đó, plugin có dấu hiệu nhận dạng rõ nhất.
 */
export function detectBoqLayout(sheets: BoqSheet[], sheetName?: string): SheetDetection | null {
  const candidates = sheetName ? sheets.filter((s) => s.name === sheetName) : sheets;
  let best: (SheetDetection & { rank: number }) | null = null;
  for (const sheet of candidates) {
    for (const plugin of plugins) {
      const signature = plugin.detect(sheet, null);
      if (signature <= 0) continue;
      const header = detectHeader(sheet, plugin.synonyms);
      const rank = (header?.score ?? 0) * 1000 + signature;
      if (!best || rank > best.rank) best = { sheet, plugin, header, rank };
    }
  }
  if (!best) return null;
  return { sheet: best.sheet, plugin: best.plugin ?? GENERIC_PLUGIN, header: best.header };
}

// ORG-03: lý trình cầu đường. Lưu bằng số nguyên mét; hiển thị dạng "Km1+250".

const CHAINAGE_PATTERN = /^\s*km\s*(\d+)\s*\+\s*(\d{1,3}(?:[.,]\d+)?)\s*$/i;

/** "Km1+250" → 1250; "Km0+050" → 50. Phần lẻ dưới 1 mét bị bỏ (lý trình ghi đến mét). Trả null nếu sai dạng. */
export function parseChainage(text: string): number | null {
  const match = CHAINAGE_PATTERN.exec(text);
  if (!match) return null;
  const metres = Number.parseInt(match[2].split(/[.,]/)[0], 10);
  if (metres >= 1000) return null;
  return Number.parseInt(match[1], 10) * 1000 + metres;
}

export function formatChainage(metres: number): string {
  const km = Math.floor(metres / 1000);
  const rest = metres % 1000;
  return `Km${km}+${String(rest).padStart(3, '0')}`;
}

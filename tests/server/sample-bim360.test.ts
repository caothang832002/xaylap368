// Tệp mẫu BIM và ảnh 360 giả lập (data/gia-lap/mau-bim-360) dùng cho máy chạy thử: đọc được, đủ cấu kiện, ảnh đúng tỷ lệ 2:1.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isIfcBytes, readIfcElements } from '../../app/server/src/bim/ifc-elements.js';
import { imageSize, ratioNote } from '../../app/server/src/photos/equirect.js';

const DIR = join(__dirname, '../../data/gia-lap/mau-bim-360');

describe('tệp mẫu BIM và ảnh 360 (giả lập)', () => {
  it('mô hình cầu mẫu là IFC, đủ 32 cấu kiện, tên tiếng Việt đọc đúng', () => {
    const bytes = readFileSync(join(DIR, 'cau-mau-3-nhip-gia-lap.ifc'));
    expect(isIfcBytes(bytes)).toBe(true);
    const { elements } = readIfcElements(bytes.toString('utf8'));
    const parts = elements.filter((e) => ['IFCCOLUMN', 'IFCBEAM', 'IFCSLAB', 'IFCFOOTING', 'IFCRAILING', 'IFCBUILDINGELEMENTPROXY'].includes(e.type));
    expect(parts).toHaveLength(32);
    expect(parts.map((e) => e.name)).toContain('Thân trụ T1');
    expect(parts.map((e) => e.name)).toContain('Dầm Super-T nhịp 2 dầm 3');
  });

  it('hai ảnh 360 cùng điểm là JPEG 4096×2048, không bị cảnh báo tỷ lệ', () => {
    for (const file of ['diem-1-ngay-2026-11-20-gia-lap.jpg', 'diem-1-ngay-2026-12-08-gia-lap.jpg']) {
      const size = imageSize(readFileSync(join(DIR, file)));
      expect(size).toEqual({ width: 4096, height: 2048 });
      expect(ratioNote(size!.width, size!.height)).toBeNull();
    }
  });
});

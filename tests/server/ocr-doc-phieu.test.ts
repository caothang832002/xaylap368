// M22-8 (docs/55 mục 4.6, 7 số 14; PL-16): gói chạy tiến trình OCR tách rời — phần đổi kết quả của PaddleOCR sang dạng máy chủ phần mềm đọc được.
// Chạy bài kiểm thử Python (chỉ thư viện chuẩn, không cần PaddleOCR). Máy không có python3 (máy Windows của làn C, D) thì bỏ qua bài này.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'tools/ocr-doc-phieu');
const hasPython = spawnSync('python3', ['--version']).status === 0;

describe('M22-8: gói tiến trình OCR tách rời', () => {
  it.skipIf(!hasPython)('bài kiểm thử đổi kết quả đạt (tỉ lệ khung, bỏ chữ rỗng, giới hạn độ tin cậy, không biết kích thước thì không khoanh)', () => {
    const run = spawnSync('python3', ['-B', '-m', 'unittest', '-v'], { cwd: dir, encoding: 'utf8' });
    expect(run.stderr + run.stdout).toContain('OK');
    expect(run.status).toBe(0);
  });

  it('chỉ lắng nghe 127.0.0.1 mặc định, không ghi nội dung phiếu vào nhật ký, xóa tệp tạm, không gọi ra ngoài lúc xử lý; giấy phép ghi trong README', () => {
    const server = readFileSync(join(dir, 'server.py'), 'utf8');
    expect(server).toContain('"OCR_HOST", "127.0.0.1"');
    expect(server).toMatch(/def log_message[\s\S]*return/);
    expect(server).toContain('os.remove(path)');
    expect(server).not.toMatch(/requests|urllib|httpx|http\.client/);
    const readme = readFileSync(join(dir, 'README.md'), 'utf8');
    expect(readme).toContain('Apache-2.0');
    expect(readme).toContain('CHUA-DOI-CHIEU');
    expect(readme).toContain('Cấu hình máy tối thiểu');
  });
});

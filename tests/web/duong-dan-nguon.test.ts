// Rà soát 23/12: bấm một dòng nhắc hạn, một nguồn số liệu mà rơi về trang Dự án vì đường dẫn không còn khớp bộ định tuyến. Bài này đối chiếu
// mọi loại nhắc của máy chủ và các mẫu đường dẫn viết trong mã máy chủ với parseRoute, để đổi tên trang mà quên một bên thì biết ngay.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REMINDER_KINDS } from '../../app/server/src/reminders/reminder-center.service';
import { KIND_LABELS, sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';

const ID = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';

/** Đường dẫn không có trang: bộ định tuyến trả về danh sách dự án, hoặc trang dự án dù đường dẫn còn phần phía sau. */
function broken(path: string): boolean {
  const parts = path.replace(/^#?\/?/, '').split('/');
  const route = parseRoute(`#/${parts.join('/')}`);
  if (route.page === 'du-an') return parts[0] !== 'du-an';
  if (route.page === 'chi-tiet-du-an') return parts.length > 2 && parts[2] !== 'hop-dong';
  // Mã trên đường dẫn phải tới được trang (trước đây `nghiem-thu/bien-ban/<mã>` mở biên bản có mã "bien-ban").
  return 'id' in route && typeof route.id === 'string' && !route.id.includes('-1111-') && !route.id.includes('-2222-');
}

describe('đường dẫn tới trang gốc', () => {
  it.each([...REMINDER_KINDS])('nhắc hạn loại %s: có tên tiếng Việt, đường dẫn mở đúng trang', (kind) => {
    expect(KIND_LABELS[kind as keyof typeof KIND_LABELS], kind).toBeTruthy();
    const path = sourcePath(kind as never, ID, PROJECT, `${kind}:${ID}`);
    if (path) expect(broken(path), path).toBe(false);
  });

  it('năm loại từng thiếu tên và đường dẫn; tóm tắt công việc và bản vẽ từng dẫn sai', () => {
    expect(sourcePath('CUOC_HOP', ID)).toBe(`cuoc-hop/${ID}`);
    expect(sourcePath('KHO_HO_SO', 'cong-ty')).toBe('kho-ho-so/den-han');
    expect(sourcePath('THI_NGHIEM', ID, PROJECT)).toBe(`du-an/${PROJECT}/chat-luong/thi-nghiem/${ID}`);
    expect(parseRoute(`#/${sourcePath('CONG_VIEC', 'tom-tat')}`).page).toBe('viec-cua-toi');
    // Nhắc "quá hạn bước tự đánh giá" chỉ tiêu cá nhân: mã là bộ chỉ tiêu, trước đây mở chi tiết việc và báo không tìm thấy.
    expect(parseRoute(`#/${sourcePath('CONG_VIEC', ID, null, `CONG_VIEC:kpi:${ID}:v1:TU_DANH_GIA`)}`)).toMatchObject({ page: 'bo-chi-tieu', id: ID });
    expect(parseRoute(`#/${sourcePath('BAN_VE', ID, PROJECT)}`)).toMatchObject({ page: 'ho-so-du-an', tab: 'ban-ve' });
  });

  it.each(['dossiers/collect.ts', 'reports/catalog/weekly-project.report.ts', 'today/builtin-sources.ts', 'quality/quality-sources.ts'])('mẫu đường dẫn trong %s mở được trang', (file) => {
    const source = readFileSync(resolve(__dirname, '../../app/server/src', file), 'utf8');
    const templates = [...source.matchAll(/`((?:du-an|hop-dong|nghiem-thu|thay-doi|nhat-ky|phieu-kho|thanh-toan|cong-viec|cuoc-hop|de-trinh|hoi-dap|ton-tai)\/\$?[^`\s]+)`/g)].map((m) => m[1]!);
    expect(templates.length).toBeGreaterThan(0);
    const paths = templates.map((x) => x.replace(/\$\{[^}]*[pP]rojectId[^}]*\}/g, PROJECT).replace(/\$\{[^}]*\}/g, ID));
    expect(paths.filter(broken)).toEqual([]);
  });
});

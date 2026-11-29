// GL-6b (docs/59 mục 5): tổng quan lãnh đạo tính các dự án song song theo nhóm nhỏ để trả lời dưới 2 giây với bộ công ty giả lập.
// Bài này kiểm hàm chạy song song có giới hạn: giữ đúng thứ tự dự án, không vượt số việc cùng lúc, lỗi thì báo lỗi.
import { describe, expect, it } from 'vitest';
import { mapLimited } from '../../app/server/src/overview/overview.controller.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('GL-6b tổng quan: chạy song song có giới hạn', () => {
  it('GL-6b giữ đúng thứ tự đầu vào dù việc xong không theo thứ tự, và không quá giới hạn việc cùng lúc', async () => {
    let running = 0;
    let peak = 0;
    const items = Array.from({ length: 20 }, (_, i) => i);
    const out = await mapLimited(items, 4, async (i) => {
      running += 1;
      peak = Math.max(peak, running);
      await wait((20 - i) % 7);
      running -= 1;
      return `GLC-${i}`;
    });
    expect(out).toEqual(items.map((i) => `GLC-${i}`));
    expect(peak).toBe(4);
  });

  it('GL-6b danh sách rỗng trả rỗng; một việc lỗi thì cả lời gọi báo lỗi', async () => {
    expect(await mapLimited([], 4, async (x: number) => x)).toEqual([]);
    await expect(mapLimited([1, 2, 3], 2, async (x) => { if (x === 2) throw new Error('hỏng'); return x; })).rejects.toThrow('hỏng');
  });
});

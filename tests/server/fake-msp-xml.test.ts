// GL-4f (docs/59 mục 3, docs/48 mục M12-2): tệp XML Microsoft Project giả lập dựng theo hạng mục – BOQ của dự án giả lập phải đọc
// được bằng ĐÚNG bộ đọc của chức năng nhập tiến độ, không lỗi chặn, đúng cấu trúc cây.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMspXml } from '../../app/server/src/schedule/schedule-import-files.js';
import { companyUnits, mspProjects } from '../../app/server/src/seed/fake-company-loader.js';
import { buildMspXml, splitRange, type MspBuildInput } from '../../app/server/src/seed/fake-msp-xml.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;
const data: Json = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8'));

const input: MspBuildInput = {
  title: 'Tiến độ <thử> & giả lập',
  tree: [
    { id: 'a', code: 'P1', name: 'Cầu 1', children: [{ id: 'a1', code: 'M1', name: 'Mố M1' }, { id: 'a2', code: 'T1', name: 'Trụ T1 (không có dòng BOQ)' }] },
    { id: 'b', code: 'P2', name: 'Cầu 2', children: [{ id: 'b1', code: 'M1', name: 'Mố M1' }] },
    { id: 'c', code: 'P3', name: 'Hạng mục trống' },
  ],
  lines: [
    { wbsNodeId: 'a1', code: 'AB.11', description: 'Đào móng' },
    { wbsNodeId: 'a1', code: 'AF.11', description: 'Bê tông móng' },
    { wbsNodeId: 'a1', code: null, description: 'Cốt thép "móng"' },
    { wbsNodeId: 'b1', code: 'AF.22', description: 'Bê tông mố cầu 2' },
  ],
  ranges: new Map([['a1', { start: '2026-11-01', end: '2026-11-09' }]]),
  fallback: { start: '2026-10-01', end: '2026-12-31' },
};

describe('GL-4f: tệp XML Microsoft Project giả lập theo hạng mục – BOQ', () => {
  it('GL-4f: phần nạp tien-do-msp chỉ cho dự án đang thi công có nhapTienDoTuMsp (GLC-NA-01, GLC-HT-01), nối sau cùng', () => {
    expect(mspProjects(data).map((p: Json) => p.ma)).toEqual(['GLC-NA-01', 'GLC-HT-01']);
    const units = companyUnits(data);
    expect(units.filter((u) => u.startsWith('tien-do-msp:'))).toEqual(['tien-do-msp:GLC-NA-01', 'tien-do-msp:GLC-HT-01']);
    expect(units.indexOf('tien-do-msp:GLC-NA-01')).toBe(87); // nối sau các phần GL-4e
  });

  it('GL-4f: chia khoảng ngày liền nhau, đủ cả hai đầu; khoảng ngắn hơn số đoạn thì dồn vào ngày cuối', () => {
    expect(splitRange({ start: '2026-11-01', end: '2026-11-09' }, 3)).toEqual([
      { start: '2026-11-01', end: '2026-11-03' }, { start: '2026-11-04', end: '2026-11-06' }, { start: '2026-11-07', end: '2026-11-09' },
    ]);
    const short = splitRange({ start: '2026-11-01', end: '2026-11-02' }, 3);
    expect(short.every((r) => r.start <= r.end && r.end <= '2026-11-02')).toBe(true);
    expect(short[0].start).toBe('2026-11-01');
  });

  it('GL-4f: bộ đọc nhập tiến độ đọc được tệp — không lỗi, việc tóm tắt theo hạng mục, việc con theo dòng BOQ nối FS, có baseline 0', () => {
    const { xml, tasks } = buildMspXml(input);
    expect(xml).not.toMatch(/<!DOCTYPE|<!ENTITY/);
    const parsed = parseMspXml(Buffer.from(xml, 'utf8'));
    expect(parsed.errors).toEqual([]);
    // Hạng mục không có dòng BOQ (trực tiếp hay ở cấp dưới) không thành công việc; mã trùng ở hai cầu vẫn ra mã WBS khác nhau.
    expect(parsed.tasks.map((t) => [t.wbs, t.level])).toEqual([
      ['P1', 1], ['P1.M1', 2], ['P1.M1.1', 3], ['P1.M1.2', 3], ['P1.M1.3', 3], ['P2', 1], ['P2.M1', 2], ['P2.M1.1', 3],
    ]);
    expect(parsed.tasks.map((t) => t.name)).toContain('Cốt thép "móng"');
    expect(parsed.tasks[2].name).toBe('AB.11 Đào móng');
    // Việc con của Mố M1 chia đều khoảng ngày của hạng mục, nối tiếp nhau.
    const leaf = parsed.tasks.filter((t) => t.wbs?.startsWith('P1.M1.'));
    expect(leaf.map((t) => [t.start!.toISOString().slice(0, 10), t.end!.toISOString().slice(0, 10)])).toEqual([
      ['2026-11-01', '2026-11-03'], ['2026-11-04', '2026-11-06'], ['2026-11-07', '2026-11-09'],
    ]);
    expect(leaf[0].links).toEqual([]);
    expect(leaf[1].links).toEqual([{ ref: leaf[0].uid, kind: 'FS', lagDays: 0 }]);
    // Hạng mục không có khoảng ngày trong bản đang dùng: lấy khoảng của cả bản; việc tóm tắt bao các việc con.
    const other = parsed.tasks.find((t) => t.wbs === 'P2.M1.1')!;
    expect([other.start!.toISOString().slice(0, 10), other.end!.toISOString().slice(0, 10)]).toEqual(['2026-10-01', '2026-12-31']);
    expect(tasks[0]).toMatchObject({ summary: true, start: '2026-11-01', end: '2026-11-09' });
    expect(parsed.tasks.every((t) => t.baseline !== null)).toBe(true);
  });
});

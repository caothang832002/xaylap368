// M31-12c (docs/64 mục 3.7, 4.7; PL-79 — đề xuất, CHUA-DOI-CHIEU): bộ công cụ dụng cụ giả lập — kiểm tệp và bộ nạp bằng máy chủ giả, không cần cơ sở dữ liệu.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadToolSamples, readToolSamples, TOOL_SAMPLE_NOTE, type ToolSampleApi } from '../../app/server/src/seed/tool-samples.js';

function fakeApi(existing: { types?: string[]; items?: number } = {}) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const api: ToolSampleApi = {
    async call(method, path, body) {
      calls.push({ method, path, body });
      if (method === 'GET' && path.startsWith('/cong-cu/loai')) return (existing.types ?? []).map((ma, i) => ({ id: `old-${i}`, ma }));
      if (method === 'GET' && path.startsWith('/cong-cu/cai')) return Array.from({ length: existing.items ?? 0 }, (_, i) => ({ id: `i${i}` }));
      if (method === 'GET' && path.startsWith('/cong-cu/lo')) return [];
      if (method === 'POST' && path === '/cong-cu/loai') return { id: `new-${(body as { ma: string }).ma}` };
      return {};
    },
  };
  return { api, calls };
}

function writeSpec(spec: unknown): string {
  const file = join(mkdtempSync(join(tmpdir(), 'cc-')), 'cong-cu.json');
  writeFileSync(file, JSON.stringify(spec));
  return file;
}

describe('M31-12c: bộ công cụ dụng cụ giả lập', () => {
  it('tệp: tên loại đều ghi "giả lập", không có tiền, chu kỳ, số seri hay mã cái', () => {
    const spec = readToolSamples();
    expect(spec.loai.length).toBeGreaterThanOrEqual(4);
    for (const t of spec.loai) {
      expect(t.ten.toLowerCase()).toContain(TOOL_SAMPLE_NOTE);
      expect(t.giaTriThamKhao ?? null).toBeNull();
      expect(t.chuKyHieuChuanThang ?? null).toBeNull();
    }
    for (const l of spec.nhapDauKy) {
      expect(l.giaTriGhiNhan ?? null).toBeNull();
      expect(l.soSeri ?? null).toBeNull();
      expect(l.maCai ?? null).toBeNull();
    }
    expect(spec.loai.some((t: { theoDoi: string }) => t.theoDoi === 'THEO_LO')).toBe(true);
    expect(spec.loai.some((t: { canHieuChuan: boolean }) => t.canHieuChuan)).toBe(true);
  });
  it('tệp có giá trị tiền, chu kỳ hoặc mã cái thì dừng, không nạp dở', () => {
    const ok = { loai: [{ ma: 'A', ten: 'A (giả lập)', nhom: 'Khác', donVi: 'cái', theoDoi: 'THEO_CAI' }], nhapDauKy: [{ loai: 'A', soLuong: 1 }] };
    expect(() => readToolSamples(writeSpec(ok))).not.toThrow();
    expect(() => readToolSamples(writeSpec({ ...ok, loai: [{ ...ok.loai[0], giaTriThamKhao: 1000 }] }))).toThrow(/giaTriThamKhao/);
    expect(() => readToolSamples(writeSpec({ ...ok, loai: [{ ...ok.loai[0], chuKyHieuChuanThang: 12 }] }))).toThrow(/chuKyHieuChuanThang/);
    expect(() => readToolSamples(writeSpec({ ...ok, loai: [{ ...ok.loai[0], ten: 'A' }] }))).toThrow(/giả lập/);
    expect(() => readToolSamples(writeSpec({ ...ok, nhapDauKy: [{ loai: 'A', soLuong: 1, maCai: 'X1' }] }))).toThrow(/maCai/);
    expect(() => readToolSamples(writeSpec({ ...ok, nhapDauKy: [{ loai: 'B', soLuong: 1 }] }))).toThrow(/không có trong tệp/);
    expect(() => readToolSamples(writeSpec({ ...ok, nhapDauKy: [{ loai: 'A', soLuong: 0 }] }))).toThrow(/số nguyên dương/);
  });
  it('nạp lần đầu: tạo mọi loại rồi nhập đầu kỳ một lần vào dự án giả lập', async () => {
    const { api, calls } = fakeApi();
    const spec = readToolSamples();
    const out = await loadToolSamples(api, 'tok', 'p1', spec);
    expect(out.loaiNap).toHaveLength(spec.loai.length);
    expect(out.boQuaNhapDauKy).toBe(false);
    const opening = calls.filter((c) => c.path === '/cong-cu/nhap-dau-ky');
    expect(opening).toHaveLength(1);
    const body = opening[0].body as { projectId: string; dong: { loaiId: string }[] };
    expect(body.projectId).toBe('p1');
    expect(body.dong).toHaveLength(spec.nhapDauKy.length);
    expect(body.dong.every((d) => d.loaiId.startsWith('new-GL-'))).toBe(true);
  });
  it('chạy lại không nhân đôi: loại đã có bị bỏ qua, dự án đã có công cụ thì không nhập đầu kỳ nữa', async () => {
    const spec = readToolSamples();
    const { api, calls } = fakeApi({ types: spec.loai.map((t: { ma: string }) => t.ma), items: 3 });
    const out = await loadToolSamples(api, 'tok', 'p1', spec);
    expect(out.loaiNap).toEqual([]);
    expect(out.loaiBoQua).toHaveLength(spec.loai.length);
    expect(out.boQuaNhapDauKy).toBe(true);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

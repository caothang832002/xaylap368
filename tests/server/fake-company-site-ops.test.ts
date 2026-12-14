// GL-8c (docs/59): dữ liệu giả lập công trường của bộ công ty — an toàn, chất lượng, vận chuyển, trạm trộn. Phần tính thuần (không cần
// cơ sở dữ liệu); phần nạp qua API chạy trong các bài nạp cả bộ công ty (fake-company-load, fake-company-supplement).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lateUnits, companyUnits, moneyProjects } from '../../app/server/src/seed/fake-company-loader';
import {
  chainageM, chainageText, HAZARDS, haulTrucksOf, MIX_DESIGNS, PLANT_PROJECT, PLANT_STOCK, SITE_OPS_COMPANY_UNIT, TEST_TYPES, testPlan, WORK_TYPES,
} from '../../app/server/src/seed/fake-company-site-ops';

/* eslint-disable @typescript-eslint/no-explicit-any */
const data = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8')) as any;

describe('GL-8c: công trường giả lập', () => {
  it('phần toàn công ty đứng trước, rồi mỗi dự án có phần tiền một phần cong-truong, nối sau cùng', () => {
    const units = companyUnits(data);
    const site = units.filter((u) => u.startsWith('cong-truong:'));
    expect(site).toEqual([SITE_OPS_COMPANY_UNIT, ...moneyProjects(data).map((p: any) => `cong-truong:${p.ma}`)]);
    // Nằm liền một khối trong nhóm GL-8 (nối sau tài khoản kiêm nhiệm); các đợt GL-8 khác có thể đứng sau.
    const late = lateUnits(units);
    expect(late.slice(late.indexOf(site[0]!), late.indexOf(site[0]!) + site.length)).toEqual(site);
  });

  it('dự án có ô tô tự đổ được điều động thì có chuyến vận chuyển; trạm trộn cấp cho dự án có máy trạm trộn', () => {
    const haul = moneyProjects(data).filter((p: any) => haulTrucksOf(data, p.ma).length > 0).map((p: any) => p.ma);
    expect(haul.length).toBeGreaterThanOrEqual(3);
    for (const code of haul) for (const ma of haulTrucksOf(data, code)) expect(data.may.find((m: any) => m.ma === ma).loai).toBe('O_TO_TU_DO');
    expect(moneyProjects(data).map((p: any) => p.ma)).toContain(PLANT_PROJECT);
    const plantMachines = data.dieuDong.filter((d: any) => d.duAn === PLANT_PROJECT).map((d: any) => data.may.find((m: any) => m.ma === d.ma)?.loai);
    expect(plantMachines).toContain('TRAM_TRON');
    expect(plantMachines).toContain('XE_BON');
  });

  it('cấp phối, tồn đầu kho trạm chỉ dùng vật tư có trong tệp; đơn giá là số nguyên đồng', () => {
    const codes = new Set(data.vatTu.map((v: any) => v.ma));
    for (const d of MIX_DESIGNS) {
      for (const [ma] of d.thanhPhan) expect(codes.has(ma)).toBe(true);
      expect(typeof d.donGia).toBe('bigint');
    }
    // Đủ nguyên liệu cho tám mẻ 2,5 m3 (cấp phối lớn nhất, thêm 6% lệch).
    for (const [ma, q] of PLANT_STOCK) {
      expect(codes.has(ma)).toBe(true);
      const need = Math.max(...MIX_DESIGNS.map((d) => Number(d.thanhPhan.find((c) => c[0] === ma)?.[1] ?? 0))) * 2.5 * 8 * 1.06;
      expect(Number(q)).toBeGreaterThan(need);
    }
  });

  it('danh mục ví dụ có mã không trùng; loại việc chỉ dùng mối nguy đã khai', () => {
    const hz = new Set(HAZARDS.map((h) => h.ma));
    expect(hz.size).toBe(HAZARDS.length);
    for (const w of WORK_TYPES) for (const m of w.moiNguy) expect(hz.has(m)).toBe(true);
    expect(new Set(TEST_TYPES.map((x) => x.ma)).size).toBe(TEST_TYPES.length);
  });

  it('kết quả thí nghiệm: dự án thứ 3, 6, 9 (chỉ số 2, 5, 8) không đạt ở tuổi 28 ngày (yêu cầu ≥ 30 MPa), các dự án khác đạt', () => {
    for (let i = 0; i < 11; i++) {
      const t = testPlan(i);
      expect(t.fail).toBe(i % 3 === 2);
      expect(Number(t.strength[1]) >= 30).toBe(!t.fail);
      expect(Number(t.compaction)).toBeGreaterThanOrEqual(95);
    }
  });

  it('lý trình: đọc "Km13+400", viết lại cùng dạng', () => {
    expect(chainageM('Km13+400')).toBe(13400);
    expect(chainageText(13520)).toBe('Km13+520');
    expect(chainageText(chainageM('Km0+005'))).toBe('Km0+005');
    expect(chainageM(undefined)).toBe(0);
  });
});

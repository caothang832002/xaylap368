// GL-8a (docs/59): chuỗi mua hàng đầy đủ của bộ công ty giả lập — phần tính thuần (không cần cơ sở dữ liệu).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { companyUnits, supplierProjects } from '../../app/server/src/seed/fake-company-loader';
import { PROCUREMENT_TRADES, procurementScenario, QUOTE_PLAN, quotePrice } from '../../app/server/src/seed/fake-company-procurement';

/* eslint-disable @typescript-eslint/no-explicit-any */
const data = JSON.parse(readFileSync(new URL('../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url), 'utf8')) as any;

describe('GL-8a: chuỗi mua hàng giả lập', () => {
  it('mỗi dự án có kho và nhật ký có một phần mua-hang, nối sau cùng', () => {
    const units = companyUnits(data);
    const buy = units.filter((u) => u.startsWith('mua-hang:'));
    expect(buy).toEqual(supplierProjects(data).map((p: any) => `mua-hang:${p.ma}`));
    expect(buy.length).toBeGreaterThan(0);
    // GL-8e (kế toán, dự thầu, bảo hành) nối sau chuỗi mua hàng.
    const rest = units.slice(units.indexOf(buy[0]!));
    expect(rest.slice(0, buy.length)).toEqual(buy);
    expect(rest.slice(buy.length).every((u) => u.startsWith('tai-chinh:'))).toBe(true);
  });

  it('mỗi ngành hàng có ít nhất ba nhà cung cấp cùng ngành và hai vật tư', () => {
    for (const trade of PROCUREMENT_TRADES) {
      const suppliers = data.doiTac.filter((x: any) => [x.vaiTro].flat().includes('NHA_CUNG_CAP') && trade.nhaCungCap.some((k) => String(x.ten).includes(k)));
      const materials = data.vatTu.filter((m: any) => trade.nhom.includes(m.nhom));
      expect(suppliers.length, trade.nhaCungCap.join(', ')).toBeGreaterThanOrEqual(3);
      expect(materials.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('đơn giá báo là số nguyên đồng, làm tròn xuống đến 100 đồng; báo giá đầu rẻ nhất', () => {
    expect(quotePrice(15_800_000n, 980n)).toBe(15_484_000n);
    expect(quotePrice(1_650_000n, 1030n)).toBe(1_699_500n);
    expect(quotePrice(290_000n, 980n)).toBe(284_200n);
    const prices = QUOTE_PLAN.map((q) => quotePrice(1_000_000n, q.gia));
    expect(prices[0]).toBeLessThan(prices[1]!);
    expect(prices[1]).toBeLessThan(prices[2]!);
  });

  it('kịch bản: chọn giá cao hơn thì bắt buộc có lý do; dự án thứ lẻ đơn còn chờ giao', () => {
    for (let i = 0; i < 12; i++) {
      const s = procurementScenario(i);
      if (s.quote !== 0) expect(s.lyDo).toBeTruthy();
      expect(s.daGiao).toBe(i % 2 === 0);
      // Hàng đã về trong ngày thì báo giá được chọn phải giao ngay (0 ngày).
      if (s.daGiao) expect(s.giao[s.quote]).toBe(0);
    }
    expect(procurementScenario(2).quote).toBe(2);
  });
});

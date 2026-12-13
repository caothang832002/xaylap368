// KT-VT (issue #53, 13/12/2026): menu và thẻ mở đầu của 5 mục bị báo "không có quyền" ở 8 vai trò (Công cụ dụng cụ, Vật tư kho,
// Hợp đồng lao động, Kết nối kế toán, Bảng lương). Đối chiếu trên toàn bộ tài khoản nội bộ của data/gia-lap/cong-ty-gia-lap.json với
// bảng quyền máy chủ (app/server/src/access/permissions.ts): mục nào hiện trên menu thì thẻ mở đầu phải là thẻ máy chủ cho xem
// (điều kiện xem của máy chủ ghi lại độc lập ở dưới, theo các controller), và người có quyền thật vẫn thấy mục.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import type { Me } from '../../app/web/src/components/common';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { chooseTab } from '../../app/web/src/layout/tab-choice';
import { visibleToolTabs } from '../../app/web/src/tools/model';
import { visibleStockTabs } from '../../app/web/src/stock/model';
import { visibleAccountingTabs } from '../../app/web/src/accounting/model';

interface SimUser { tenDangNhap: string; vaiTro: string; toanCongTy: boolean; duAn: string[] }
const DATA = JSON.parse(readFileSync(resolve(process.cwd(), 'data/gia-lap/cong-ty-gia-lap.json'), 'utf-8')) as { nguoiDung: SimUser[]; duAn: { ma: string }[] };
const EXTERNAL = new Set(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP']);
const USERS = DATA.nguoiDung.filter((u) => !EXTERNAL.has(u.vaiTro));
const SAMPLE_PROJECT = DATA.duAn[0].ma;

function meOf(u: SimUser): Me {
  const quyen = [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[u.vaiTro]];
  return { vaiTro: u.toanCongTy ? [{ vaiTro: u.vaiTro, duAnId: null, quyen }] : u.duAn.map((p) => ({ vaiTro: u.vaiTro, duAnId: p, quyen })), quyenCapRieng: [] };
}
/** Dự án dùng để thử: dự án được giao (người theo dự án) hoặc một dự án mẫu (người toàn công ty). */
const projectsOf = (u: SimUser) => (u.toanCongTy ? [SAMPLE_PROJECT] : u.duAn);

// Điều kiện xem của máy chủ (ghi độc lập với giao diện), theo quy tắc của access/user-context.ts.
const has = (me: Me, p: string, projectId: string | null) => (me.vaiTro ?? []).some((r) => r.quyen.includes(p) && (r.duAnId === null || (projectId !== null && r.duAnId === projectId)));
const anywhere = (me: Me, p: string) => (me.vaiTro ?? []).some((r) => r.quyen.includes(p));
const SERVER = {
  // tools/tool-queries.ts assertCanViewPool; tool-calibration-value.controller.ts `cong-cu/gia-tri`.
  tool: (me: Me, projectId: string, tab: string) => (tab === 'gia-tri' ? has(me, 'CONG_CU_XEM_GIA', projectId) : has(me, 'CONG_CU_XEM', projectId)),
  // stock/warehouses.controller.ts (tồn kho), purchasing/team-reimbursements.controller.ts, purchasing/supplier-evaluations.controller.ts.
  stock: (me: Me, projectId: string, tab: string) => {
    if (tab === 'ton-kho' || tab === 'phieu' || tab === 'dinh-muc') return has(me, 'KHO_XEM', projectId);
    if (tab === 'hoan-ung') return ['HOAN_UNG_LAP', 'DON_MUA_XEM', 'DONG_TIEN_XEM'].some((p) => has(me, p, projectId));
    if (tab === 'nha-cung-cap') return ['NCC_DANH_GIA', 'BAO_GIA_LAP', 'BAO_GIA_CHON', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'KHO_XEM_GIA', 'KHO_XEM', 'KIEM_NHAN_LAP'].some((p) => has(me, p, projectId));
    return true; // các thẻ khác không phải thẻ mở đầu của tài khoản nào trong bộ giả lập (kiểm ở bài dưới)
  },
  // personnel/labor-contracts.controller.ts canViewAll.
  laborContracts: (me: Me) => ['NHAN_SU_HO_SO_XEM', 'NHAN_SU_HO_SO_SUA', 'HOP_DONG_LD_SUA'].some((p) => has(me, p, null)),
  // payroll/payroll.controller.ts: quyền lương toàn công ty.
  payroll: (me: Me) => ['LUONG_XEM', 'LUONG_LAP', 'LUONG_CHOT'].some((p) => has(me, p, null)),
  // accounting-link.controller.ts requireOutbox; accounting-period.controller.ts `ke-toan/ky-quan-tri` (không kiểm quyền riêng).
  accounting: (me: Me, tab: string) => (tab === 'hop-thu-di' || tab === 'loi' ? anywhere(me, 'KE_TOAN_KET_NOI') : tab === 'ky-quan-tri' ? true : tab === 'anh-xa' ? anywhere(me, 'KE_TOAN_ANH_XA') || anywhere(me, 'KE_TOAN_KET_NOI') : has(me, tab === 'doi-chieu' ? 'DOI_CHIEU_KE_TOAN' : 'KE_TOAN_KET_NOI', null)),
};

const menuIds = (me: Me) => new Set(visibleMenu(me).flatMap((g) => g.items.map((i) => i.id)));

describe('KT-VT #53: chọn thẻ mở đầu', () => {
  it('giữ thẻ đang chọn nếu được thấy, không thì thẻ đầu tiên được thấy, không có thẻ nào thì null', () => {
    expect(chooseTab('a', ['a', 'b'])).toBe('a');
    expect(chooseTab('c', ['a', 'b'])).toBe('a');
    expect(chooseTab('c', [])).toBeNull();
  });
});

describe('KT-VT #53: mục hiện trên menu thì mở được, trên mọi tài khoản giả lập nội bộ', () => {
  for (const u of USERS) {
    it(`${u.tenDangNhap} (${u.vaiTro})`, () => {
      const me = meOf(u);
      const ids = menuIds(me);
      if (ids.has('cong-cu')) {
        for (const p of projectsOf(u)) {
          const tab = chooseTab('dang-o-dau', visibleToolTabs(me, p));
          expect(tab, `Công cụ dụng cụ ở ${p}`).not.toBeNull();
          expect(SERVER.tool(me, p, tab!), `Công cụ dụng cụ ở ${p}, thẻ ${tab}`).toBe(true);
        }
      }
      if (ids.has('vat-tu-kho')) {
        for (const p of projectsOf(u)) {
          const tab = chooseTab('ton-kho', visibleStockTabs(me, p).map(([c]) => c));
          expect(tab, `Vật tư kho ở ${p}`).not.toBeNull();
          expect(SERVER.stock(me, p, tab!), `Vật tư kho ở ${p}, thẻ ${tab}`).toBe(true);
        }
      }
      if (ids.has('hop-dong-lao-dong')) expect(SERVER.laborContracts(me), 'Hợp đồng lao động').toBe(true);
      if (ids.has('bang-luong')) expect(SERVER.payroll(me), 'Bảng lương').toBe(true);
      if (ids.has('ke-toan')) {
        const tab = chooseTab('hop-thu-di', visibleAccountingTabs(me));
        expect(tab, 'Kết nối kế toán').not.toBeNull();
        expect(SERVER.accounting(me, tab!), `Kết nối kế toán, thẻ ${tab}`).toBe(true);
      }
      // Người có quyền thật vẫn thấy mục (không ẩn quá tay).
      if (SERVER.laborContracts(me)) expect(ids.has('hop-dong-lao-dong')).toBe(true);
      if (SERVER.payroll(me)) expect(ids.has('bang-luong')).toBe(true);
      if (anywhere(me, 'KE_TOAN_KET_NOI') || anywhere(me, 'KY_QUAN_TRI_MO')) expect(ids.has('ke-toan')).toBe(true);
      if (anywhere(me, 'CONG_CU_XEM') || anywhere(me, 'CONG_CU_XEM_GIA')) expect(ids.has('cong-cu')).toBe(true);
    });
  }
});

describe('KT-VT #53: các ca có ảnh lỗi trên GitHub Actions', () => {
  const user = (name: string) => meOf(USERS.find((u) => u.tenDangNhap === name)!);
  const firstProject = (name: string) => projectsOf(USERS.find((u) => u.tenDangNhap === name)!)[0];

  it('ban giám đốc, kế toán, kế toán trưởng, giám đốc dự án, phó giám đốc khu vực, thường trực (chỉ có CONG_CU_XEM_GIA): Công cụ dụng cụ mở thẻ Giá trị', () => {
    for (const name of ['tgd.cty.gialap', 'pgd.thicong.gialap', 'ketoan.na.gialap', 'ketoan.congno.gialap', 'ktt.cty.gialap', 'gdda.cum1.gialap', 'gdda.cum3.gialap', 'pgd.khuvuc.gialap', 'pgd.thuongtruc.gialap']) {
      expect(chooseTab('dang-o-dau', visibleToolTabs(user(name), firstProject(name))), name).toBe('gia-tri');
    }
  });

  it('ban điều hành khu vực, chỉ huy trưởng, thủ kho có CONG_CU_XEM: vẫn mở Đang ở đâu', () => {
    for (const name of ['bdh.khuvuc.gialap', 'cht.na01.gialap', 'thukho.na01.gialap']) {
      expect(chooseTab('dang-o-dau', visibleToolTabs(user(name), firstProject(name))), name).toBe('dang-o-dau');
    }
  });

  it('đội trưởng mở Hoàn ứng đội, kỹ thuật hiện trường mở Nhà cung cấp (không gọi tồn kho)', () => {
    for (const name of ['doitruong.1.gialap', 'doitruong.2.gialap', 'doitruong.3.gialap']) {
      expect(chooseTab('ton-kho', visibleStockTabs(user(name), firstProject(name)).map(([c]) => c)), name).toBe('hoan-ung');
    }
    for (const name of ['kt.na01.gialap', 'kt.na02.gialap', 'kt.hn01.gialap', 'kt.th02.gialap']) {
      expect(chooseTab('ton-kho', visibleStockTabs(user(name), firstProject(name)).map(([c]) => c)), name).toBe('nha-cung-cap');
    }
    // Thủ kho có KHO_XEM: vẫn mở Tồn kho.
    expect(chooseTab('ton-kho', visibleStockTabs(user('thukho.na01.gialap'), firstProject('thukho.na01.gialap')).map(([c]) => c))).toBe('ton-kho');
  });

  it('Kết nối kế toán: ban giám đốc mở Kỳ quản trị, kế toán vẫn mở Hộp thư đi', () => {
    expect(chooseTab('hop-thu-di', visibleAccountingTabs(user('tgd.cty.gialap')))).toBe('ky-quan-tri');
    expect(visibleAccountingTabs(user('tgd.cty.gialap'))).toEqual(['ky-quan-tri']);
    expect(chooseTab('hop-thu-di', visibleAccountingTabs(user('ketoan.tonghop.gialap')))).toBe('hop-thu-di');
  });

  it('quyền chỉ ở dự án: không hiện Hợp đồng lao động, Bảng lương; quyền toàn công ty: vẫn hiện', () => {
    for (const name of ['gdda.cum1.gialap', 'gdda.cum3.gialap', 'pgd.khuvuc.gialap']) expect(menuIds(user(name)).has('hop-dong-lao-dong'), name).toBe(false);
    expect(menuIds(user('ketoan.na.gialap')).has('bang-luong')).toBe(false);
    expect(menuIds(user('ketoan.tonghop.gialap')).has('bang-luong')).toBe(true);
    expect(menuIds(user('nhansu.tp.gialap')).has('hop-dong-lao-dong')).toBe(true);
    expect(menuIds(user('ktt.cty.gialap')).has('hop-dong-lao-dong')).toBe(true);
    // Mục "Nhân viên" giữ nguyên với người chỉ có quyền ở dự án (máy chủ trả hồ sơ của chính họ).
    expect(menuIds(user('gdda.cum3.gialap')).has('nhan-su')).toBe(true);
  });
});

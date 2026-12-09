// UX mục A: menu theo vai trò, tìm chung, chữ viết tắt, thanh dưới.
import { describe, expect, it } from 'vitest';
import { MENU, mobileBarItems, visibleMenu } from '../../app/web/src/layout/menu';
import { glossaryHits } from '../../app/web/src/ux/glossary';
import { primaryMenu, roleFamily } from '../../app/web/src/ux/role-menu';
import { commandHit, exactProject, foldVi, projectHits } from '../../app/web/src/ux/search';
import { parseRoute } from '../../app/web/src/router';

const all = MENU.flatMap((group) => group.items);

describe('UX: menu theo vai trò', () => {
  it('bốn vai trò thấy 6 đến 8 mục, có Hôm nay và Hồ sơ, không dồn sáu cửa việc vào menu ngắn', () => {
    for (const family of ['giam-doc', 'chi-huy', 'ke-toan', 'doi-truong'] as const) {
      const labels = primaryMenu(family, all).map((item) => item.label);
      expect(labels.length).toBeGreaterThanOrEqual(6);
      expect(labels.length).toBeLessThanOrEqual(8);
      expect(labels).toContain('Hôm nay');
      expect(labels).toContain('Hồ sơ');
      expect(labels).not.toContain('Điều hành');
      expect(labels).not.toContain('Của tôi');
      expect(labels).not.toContain('Chờ tôi duyệt');
    }
  });

  it('nhận vai trò; người khác và tài khoản ngoài giữ menu đầy đủ theo quyền', () => {
    expect(roleFamily({ vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: [] }] })).toBe('chi-huy');
    expect(roleFamily({ vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: null, quyen: [] }] })).toBe('ke-toan');
    expect(roleFamily({ vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: 'p1', quyen: [] }] })).toBe('doi-truong');
    expect(roleFamily({ vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: [] }] })).toBe('giam-doc');
    expect(roleFamily({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: [] }] })).toBeNull();
    expect(roleFamily({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: [] }] })).toBeNull();
    expect(visibleMenu({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] }).flatMap((group) => group.items.map((item) => item.id))).toContain('hom-nay');
  });

  it('thanh dưới của chỉ huy trưởng giữ Nghiệm thu; không truyền vai trò thì vẫn bỏ Nhắc hạn trước', () => {
    const items = visibleMenu({ vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'KHO_XEM', 'LIEN_LAC_DUNG', 'CHAM_CONG_LAP'] }] }).flatMap((group) => group.items);
    const chief = mobileBarItems(items, { preferIds: ['hom-nay', 'nhat-ky', 'nghiem-thu', 'cham-cong', 'tin-nhan'] }).map((item) => item.id);
    expect(chief).toContain('nghiem-thu');
    expect(chief).toHaveLength(5);
    const pinned = mobileBarItems(items, { pins: ['cham-cong'] }).map((item) => item.id);
    expect(pinned[0]).toBe('cham-cong');
    expect(mobileBarItems(items).map((item) => item.mobileLabel ?? item.label)).toEqual(['Hôm nay', 'Nhật ký', 'Nghiệm thu', 'Kho', 'Tin nhắn']);
  });
});

describe('UX: tìm và chữ viết tắt', () => {
  it('gõ lập nhật ký thì mở thẳng, tìm dự án theo tên không dấu, chữ viết tắt có lời giải', () => {
    expect(commandHit('Lập nhật ký', 'p1')).toMatchObject({ path: 'du-an/p1/nhat-ky/lap' });
    const projects = [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' }];
    expect(projectHits('cau', projects)[0]).toMatchObject({ path: 'du-an/p1' });
    expect(exactProject('cau', projects)).toBeNull();
    expect(exactProject('DA-GL-01', projects)?.id).toBe('p1');
    expect(foldVi('Đề xuất vật tư')).toBe('de xuat vat tu');
    expect(glossaryHits('Dòng khối lượng (BOQ)').map((term) => term.ten)).toEqual(['Bảng khối lượng']);
    expect(glossaryHits('Phiếu không đạt (NCR)')[0].ma).toBe('NCR');
    expect(parseRoute('#/ho-so-tap-trung')).toEqual({ page: 'ho-so-chung' });
    expect(parseRoute('#/hom-nay')).toEqual({ page: 'hom-nay' });
    expect(parseRoute('#/cho-toi-duyet')).toEqual({ page: 'cho-toi-duyet' });
  });
});

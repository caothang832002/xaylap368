// GD-14 (docs/60 mục 15.8, đợt 3): hàm thuần xếp hạng tỉnh của Tổng quan — đọc tỉnh từ ô Địa điểm, cộng giá trị hợp đồng 368 theo
// tỉnh bằng số nguyên đồng, nhóm "Chưa rõ tỉnh" luôn ở cuối.
import { describe, expect, it } from 'vitest';
import { provinceFromLocation, rankProvinces } from '../../app/server/src/overview/province-ranking.js';

describe('GD-14: đọc tỉnh từ địa điểm dự án', () => {
  it('lấy cụm "tỉnh …", "thành phố …", "TP …" cuối cùng, cắt ở dấu phẩy; không đọc được thì null', () => {
    expect(provinceFromLocation('Khu vực Quỳnh Lưu, tỉnh Nghệ An, lý trình Km1+200 – Km3+000')).toBe('Nghệ An');
    expect(provinceFromLocation('Quận Long Biên, thành phố Hà Nội')).toBe('Hà Nội');
    expect(provinceFromLocation('TP. Hải Phòng')).toBe('Hải Phòng');
    expect(provinceFromLocation('Phường Giả, thành phố Vinh, Tỉnh  Nghệ   An.')).toBe('Nghệ An');
    expect(provinceFromLocation('Xã Giả Lập (tỉnh Hà Tĩnh)')).toBe('Hà Tĩnh');
    // Tên đường có chữ "tỉnh" không phải tên tỉnh.
    expect(provinceFromLocation('Tỉnh lộ 537, tỉnh Nghệ An')).toBe('Nghệ An');
    expect(provinceFromLocation('Đường tỉnh 537 đoạn Km5')).toBeNull();
    expect(provinceFromLocation('Bản Khe Giả')).toBeNull();
    expect(provinceFromLocation('')).toBeNull();
    expect(provinceFromLocation(null)).toBeNull();
  });
});

describe('GD-14: xếp hạng tỉnh theo giá trị hợp đồng 368', () => {
  it('cộng số nguyên đồng (không mất chữ số), gộp khác chữ hoa/thường, xếp giảm dần, bằng nhau theo tên, "Chưa rõ tỉnh" ở cuối', () => {
    const big = 9_007_199_254_740_993n;
    const result = rankProvinces([
      { duAnId: 'a', tinh: 'Nghệ An', giaTriHopDong368: big },
      { duAnId: 'b', tinh: 'nghệ an', giaTriHopDong368: 7n },
      { duAnId: 'c', tinh: null, giaTriHopDong368: big * 3n },
      { duAnId: 'd', tinh: 'Hà Tĩnh', giaTriHopDong368: 100n },
      { duAnId: 'e', tinh: 'Bắc Giang', giaTriHopDong368: 100n },
    ]);
    expect(result.dong.map((r) => [r.tinh, r.soDuAn, r.giaTriHopDong368, r.duAnIds])).toEqual([
      ['Nghệ An', 2, big + 7n, ['a', 'b']],
      ['Bắc Giang', 1, 100n, ['e']],
      ['Hà Tĩnh', 1, 100n, ['d']],
      [null, 1, big * 3n, ['c']],
    ]);
    expect(result.tongGiaTriHopDong368).toBe(big * 4n + 207n);
    expect(result.soDuAnChuaRoTinh).toBe(1);
    expect(result.dong[0]!.tyTrongPhanVan).toBe(2499); // làm tròn xuống
  });

  it('không có dự án: danh sách rỗng; tổng bằng 0 thì tỷ trọng là null', () => {
    expect(rankProvinces([])).toEqual({ dong: [], tongGiaTriHopDong368: 0n, soDuAnChuaRoTinh: 0, soDuAnDocTuDiaDiem: 0 }); // GD-14b thêm số đọc từ Địa điểm
    expect(rankProvinces([{ duAnId: 'a', tinh: 'Sơn La', giaTriHopDong368: 0n }]).dong[0]!.tyTrongPhanVan).toBeNull();
  });
});

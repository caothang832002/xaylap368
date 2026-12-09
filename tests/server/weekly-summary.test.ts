// Bản nháp tóm tắt tuần: câu mẫu chỉ dùng số có trong báo cáo tuần (PL-71, chưa đối chiếu).
import { describe, expect, it } from 'vitest';
import type { WeeklyProjectBlocks } from '../../app/server/src/reports/catalog/weekly-project-calc.js';
import { draftWeeklyNarrative } from '../../app/server/src/reports/weekly-summary.js';

const blocks: WeeklyProjectBlocks = {
  tuan: { maKy: '2026-W45', tuNgay: '2026-11-02', denNgay: '2026-11-08' },
  ketQuaTuan: {
    soNhatKyXacNhan: 2,
    coKeHoachTuan: true,
    keHoachTuanId: null,
    dong: [{ hangMucId: null, maHangMuc: null, tenHangMuc: 'Mố M1', dongBoqKey: null, noiDung: 'Đổ bê tông', donVi: 'm3', keHoach: '10.0000', thucHien: '4.0000', tyLeDatPhanVan: 4000 }],
  },
  tienDo: { coTienDo: true, tenBanTienDo: 'Tiến độ giả', tyLeThucTePhanVan: 2500, tyLeKeHoachPhanVan: 4000, chenhLechPhanVan: -1500, soViecCham: 1, viecCham: [{ id: '1', ma: '1.1', ten: 'Đào đất', tyLeThucTePhanVan: 0, tyLeKeHoachPhanVan: 5000, chenhLechPhanVan: -5000, mucCham: 'DO', quaHan: false }], ghiChu: null },
  nghiemThu: { tongSo: 1, daKy: 1, dat: 1, datCoDieuKien: 0, khongDat: 0, danhSach: [] },
  deTrinhHoiDapTonTai: { deTrinhMo: 0, deTrinhQuaHan: 0, hoiDapMo: 1, hoiDapQuaHan: 0, tonTaiMo: 2, tonTaiQuaHan: 1 },
  suViecLenhDung: { soSuViec: 0, soLenhDungDangHieuLuc: 0, suViec: [], lenhDung: [] },
  anToan: { coDuLieu: false, soHopDauCa: null, soSuCoAnToan: null, ghiChu: 'Chưa có số liệu an toàn.' },
  vatTuNhapChinh: { coQuyenXemGia: false, daCheGiaTri: true, soPhieuNhap: 1, tongGiaTri: null, vatTu: [{ vatTuId: 'v', ma: 'XM', ten: 'Xi măng', donVi: 'tấn', soLuong: '12.0000', giaTri: null }], ghiChu: null },
  anhTieuBieu: { tongSoAnhTrongTuan: 3, soAnhDaChon: 1, danhSach: [] },
  keHoachTuanToi: { maKy: '2026-W46', tuNgay: '2026-11-09', denNgay: '2026-11-15', nguon: 'CHUA_CO', keHoachTuanId: null, dong: [], ghiChu: 'Chưa có kế hoạch tuần tới.' },
};

describe('tóm tắt báo cáo tuần', () => {
  it('câu mẫu nhắc đúng số nhật ký, khối lượng, ảnh và không tự gửi', () => {
    const text = draftWeeklyNarrative(blocks, 'Dự án cầu giả lập');
    expect(text).toContain('2 nhật ký');
    expect(text).toContain('4.0000');
    expect(text).toContain('3 ảnh');
    expect(text).toContain('Xi măng');
    expect(text).toContain('không tự gửi');
    expect(text).toContain('PL-71');
    expect(text).not.toContain('5 nhật ký');
  });
});

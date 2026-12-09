// docs/72: quy tắc thuần của hồ sơ thông minh. PL-01, PL-81, PL-83, PL-84, PL-78 — CHUA-DOI-CHIEU.
import { describe, expect, it } from 'vitest';
import { forecastCapital, fiscalYearEnd } from '../../app/server/src/unique/capital.js';
import { crossCheck, isConcretePour, isHeavyRainText } from '../../app/server/src/unique/cross-check.js';
import { draftExtensionLetter } from '../../app/server/src/unique/extension-letter.js';
import { handbookGap, mergeHandbookTests } from '../../app/server/src/unique/handbook.js';
import { mapLawChanges } from '../../app/server/src/unique/law-map.js';
import { forecastDaysFromHourly, isHeavyRainCode, rainWarnings, suggestRainCode, taskFearsRain } from '../../app/server/src/unique/rain-schedule.js';
import { inspectionReadiness } from '../../app/server/src/unique/readiness.js';
import { SPEECH_FAILED, SPEECH_MISSING, speechConfig, transcribeVietnamese } from '../../app/server/src/unique/speech.js';
import { composeVoicePack } from '../../app/server/src/unique/voice-pack.js';

const SPOKEN = 'Sáng trời mưa to. Có 12 công nhân và 1 máy xúc. Đổ bê tông bệ trụ 12,5 khối xong, xin nghiệm thu. Kiến nghị bổ sung đèn. Không có sự cố.';

describe('docs/72: nói một lần ra các mục nhật ký', () => {
  it('tách điều kiện, nhân lực, thiết bị, công việc, kiến nghị, sự cố và phiếu yêu cầu', () => {
    const pack = composeVoicePack(SPOKEN, { boqLines: [], wbsNodes: [] });
    expect(pack.trangThaiDoiChieu).toBe('CHUA-DOI-CHIEU');
    expect(pack.dieuKienThiCong).toMatch(/mưa to/);
    expect(pack.thoiTiet.sang).toMatch(/mưa to/);
    const twoMornings = composeVoicePack('Sáng nắng. Sáng mưa to.', { boqLines: [], wbsNodes: [] });
    expect(twoMornings.thoiTiet.sang).toMatch(/nắng/);
    expect(twoMornings.thoiTiet.sang).toMatch(/mưa to/);
    expect(pack.nhanLuc).toEqual([{ ten: 'Công nhân', soLuong: '12' }]);
    expect(pack.thietBi).toEqual([{ ten: 'Máy xúc', soLuong: '1' }]);
    expect(pack.congViec[0]).toMatchObject({ khoiLuong: '12.5', donVi: 'm3' });
    expect(pack.kienNghi.map((row) => row.loai)).toEqual(['KIEN_NGHI']);
    expect(pack.suCo).toEqual([]);
    expect(pack.khongCoSuCo).toBe(true);
    expect(pack.phieuYeuCauNghiemThu?.moTa).toMatch(/Đổ bê tông/);
    expect(pack.khoiLuongTienDo).toEqual([expect.objectContaining({ khoiLuong: '12.5' })]);
    expect(pack.thieu).toEqual([]);
  });
});

describe('docs/72: nhận dạng giọng nói chỉ khi có khóa', () => {
  it('không có địa chỉ hoặc khóa thì không gọi mạng', async () => {
    expect(speechConfig({})).toBeNull();
    expect(speechConfig({ NHAN_DANG_GIONG_NOI_URL: 'https://vi-du.local/nhan-dang' })).toBeNull();
    let called = 0;
    const result = await transcribeVietnamese('AAAA', 'audio/webm', {}, { fetch: async () => { called += 1; return { ok: true, status: 200, json: async () => ({ text: 'không được gọi' }) }; } });
    expect(called).toBe(0);
    expect(result).toEqual({ vanBan: null, loi: SPEECH_MISSING, daGoiDichVu: false });
  });

  it('có khóa thì gọi, lỗi thì trả lời tiếng Việt và không lộ khóa', async () => {
    const env = { NHAN_DANG_GIONG_NOI_URL: 'https://vi-du.local/nhan-dang', NHAN_DANG_GIONG_NOI_KHOA: 'khoa-bi-mat' };
    const headers: Record<string, string>[] = [];
    const ok = await transcribeVietnamese('AAAA', 'audio/webm', env, { fetch: async (_url, init) => { headers.push(init.headers); return { ok: true, status: 200, json: async () => ({ text: 'mưa to' }) }; } });
    expect(ok).toEqual({ vanBan: 'mưa to', loi: null, daGoiDichVu: true });
    expect(headers[0]?.Authorization).toBe('Bearer khoa-bi-mat');
    const failed = await transcribeVietnamese('AAAA', 'audio/webm', env, { fetch: async () => { throw new Error('mất mạng'); } });
    expect(failed.loi).toBe(SPEECH_FAILED);
    expect(failed.loi).not.toContain('khoa-bi-mat');
  });
});

describe('docs/72: soi hồ sơ khớp ngày', () => {
  const record = { id: 'bb1', so: 'BB-01', ngay: '2026-12-12', daHuy: false, laNhap: false, hangMucId: 'hm1', laLopVatLieu: true, nguoiTuKy: [{ userId: 'u1', ten: 'Chỉ huy giả lập' }] };

  it('bắt thiếu nhật ký, thí nghiệm sau nghiệm thu, đổ bê tông ngày mưa, người ký vắng, chưa có vé giao', () => {
    expect(isHeavyRainText('Mưa rào lúc 14 giờ')).toBe(true);
    expect(isHeavyRainText('Mưa phùn')).toBe(false);
    expect(isHeavyRainText('không mưa to')).toBe(false);
    expect(isHeavyRainText('không mưa to nhưng chiều mưa rào')).toBe(true);
    expect(isConcretePour('Đổ bê tông mố M1')).toBe(true);
    const result = crossCheck({
      bienBan: [record],
      nhatKy: [{ id: 'nk1', ngay: '2026-12-11', thoiTiet: 'Mưa to cả ngày', doBeTong: true }],
      thiNghiem: [{ id: 'tn1', so: 'TN-01', ngay: '2026-12-13', hangMucId: 'hm1' }],
      coMat: [],
      coChamCongViTri: true,
      ngayCoGiao: ['2026-12-20'],
    });
    expect(result.phatHien.map((row) => row.ma).sort()).toEqual(['DO_BE_TONG_NGAY_MUA', 'KHONG_CO_NHAT_KY', 'NGHIEM_THU_CHUA_CO_VE_GIAO', 'NGUOI_KY_KHONG_CO_MAT', 'THI_NGHIEM_SAU_NGHIEM_THU']);
  });

  it('chưa có chấm công vị trí thì không kết luận ai vắng mặt', () => {
    const result = crossCheck({ bienBan: [record], nhatKy: [{ id: 'nk', ngay: '2026-12-12', thoiTiet: 'Nắng', doBeTong: false }], thiNghiem: [], coMat: [], coChamCongViTri: false, ngayCoGiao: ['2026-12-01'] });
    expect(result.phatHien).toEqual([]);
    expect(result.ghiChu.join(' ')).toMatch(/Chưa có chấm công/);
  });
});

describe('docs/72: đèn sẵn sàng kiểm tra', () => {
  it('đỏ khi thiếu hồ sơ, chỉ huy hoặc bảo hiểm; xanh khi đủ', () => {
    const red = inspectionReadiness({ hoSoBatBuoc: 4, hoSoThieu: 1, coChiHuy: false, canhBaoChiHuy: [], thietBiKhongDu: [], thietBiSapHetHan: [], baoHiemThieu: ['Bảo hiểm công trình'], soiDo: 0, soiVang: 0 });
    expect(red.den).toBe('DO');
    expect(red.hangMuc.find((row) => row.ma === 'PL-09')?.den).toBe('DO');
    const green = inspectionReadiness({ hoSoBatBuoc: 2, hoSoThieu: 0, coChiHuy: true, canhBaoChiHuy: [], thietBiKhongDu: [], thietBiSapHetHan: [], baoHiemThieu: [], soiDo: 0, soiVang: 0 });
    expect(green.den).toBe('XANH');
  });

  it('chưa khởi tạo hồ sơ thì vàng, không đỏ', () => {
    const light = inspectionReadiness({ hoSoBatBuoc: 0, hoSoThieu: 0, coChiHuy: true, canhBaoChiHuy: [], thietBiKhongDu: [], thietBiSapHetHan: [], baoHiemThieu: [], soiDo: 0, soiVang: 0 });
    expect(light.hangMuc.find((row) => row.ma === 'PL-05')?.den).toBe('VANG');
    expect(light.den).toBe('VANG');
  });
});

describe('docs/72: vốn nhà nước', () => {
  it('chưa có kế hoạch thì chưa rõ; nghiệm thu vượt kế hoạch thì đỏ', () => {
    expect(fiscalYearEnd(2026)).toBe('2026-12-31');
    const empty = forecastCapital({ nam: 2026, keHoachVnd: null, daNghiemThuVnd: 0n, daLapHoSoVnd: 0n, daGuiCoQuanVnd: 0n, daVeVnd: 0n, hoSoChoTienVe: 0, homNay: '2026-12-01', soNgayCoQuan: null });
    expect(empty.den).toBe('CHUA_RO');
    const over = forecastCapital({ nam: 2026, keHoachVnd: 1000n, daNghiemThuVnd: 1500n, daLapHoSoVnd: 1500n, daGuiCoQuanVnd: 0n, daVeVnd: 200n, hoSoChoTienVe: 0, homNay: '2026-06-01', soNgayCoQuan: null });
    expect(over.vuot).toBe(true);
    expect(over.den).toBe('DO');
    expect(over.conLaiVnd).toBe('800');
    expect(over.ghiChuPhapLy).toMatch(/CHUA-DOI-CHIEU/);
    expect(over.canhBao.join(' ')).toMatch(/không lấy từ nghị định/);
  });
});

describe('docs/72: gia hạn, luật đổi, lịch mưa, sổ tay', () => {
  it('văn bản gia hạn là nháp và kể chứng cứ', () => {
    const letter = draftExtensionLetter({
      lyDo: 'MUA', tuNgay: '2026-12-01', denNgay: '2026-12-03', tenDuAn: 'Cầu giả lập', soHopDong: 'HĐ-GL',
      nhatKy: [{ ngay: '2026-12-01', tomTat: 'Mưa' }], ngayMua: ['2026-12-01'], soAnh: 2, vanThu: [], hoiDapChuaTraLoi: [], viecGang: [{ ten: 'Đổ bê tông', batDau: '2026-12-01', ketThuc: '2026-12-04' }],
    });
    expect(letter.soNgayLich).toBe(3);
    expect(letter.vanBan).toMatch(/BẢN NHÁP/);
    expect(letter.vanBan).toMatch(/Đổ bê tông/);
  });

  it('hợp đồng chưa xác nhận quy định thì vào nhóm cần xem xét', () => {
    const map = mapLawChanges(
      [{ ma: 'ND-207-2026', ten: 'Nghị định 207/2026', thayCho: '06/2021', hieuLuc: '2026-07-01', mauBieu: 'Nhật ký', dieuKhoanChuyenTiep: null }],
      [{ hopDongId: 'c1', soHopDong: 'HĐ-1', ngayKy: '2026-05-01', nguonVon: 'DAU_TU_CONG', trangThai: 'CHUA_XAC_DINH', quyDinh: null }],
    );
    expect(map.vanBan[0]?.canXemXet).toHaveLength(1);
    expect(map.ghiChuPhapLy).toMatch(/PL-13/);
  });

  it('việc sợ mưa chỉ gợi ý, không có ngày khô thì nói rõ', () => {
    expect(suggestRainCode('Đổ bê tông mố')).toBe('BE_TONG');
    expect(taskFearsRain({ ten: 'Đổ bê tông', soMua: false })).toBe(false);
    expect(isHeavyRainCode(61)).toBe(true);
    expect(isHeavyRainCode(1)).toBe(false);
    const days = forecastDaysFromHourly({ time: ['2026-12-10T08:00', '2026-12-11T08:00'], weather_code: [65, 0] }, '2026-12-10', '2026-12-11');
    expect(days).toEqual([{ ngay: '2026-12-10', muaNang: true }, { ngay: '2026-12-11', muaNang: false }]);
    const warnings = rainWarnings([{ id: 'v1', ten: 'Thảm nhựa', batDau: '2026-12-10', ketThuc: '2026-12-12', soMua: true }], [{ ngay: '2026-12-10', muaNang: true }]);
    expect(warnings[0]?.goiYNgay).toBeNull();
    expect(warnings[0]?.goiY).toMatch(/không tự dời/);
  });

  it('sổ tay không có dòng thì không kết luận; có dòng thì đếm phiếu theo tên', () => {
    expect(handbookGap(null, []).du).toBeNull();
    const gap = handbookGap([{ ten: 'Đầm nén', soLanToiThieu: 2, saiSoGhiChu: 'Xem chỉ dẫn' }], [{ ten: 'Phiếu đầm nén hiện trường' }]);
    expect(gap.du).toBe(false);
    expect(gap.dong[0]).toMatchObject({ can: 2, co: 1, saiSoGhiChu: 'Xem chỉ dẫn' });
    expect(mergeHandbookTests(
      [{ ten: 'Đầm nén', soLanToiThieu: 2, saiSoGhiChu: null }, { ten: 'Cường độ', soLanToiThieu: 1, saiSoGhiChu: null }],
      [{ ten: 'Độ chặt', soLanToiThieu: 1, saiSoGhiChu: 'Xem chỉ dẫn' }],
    ).map((row) => row.ten)).toEqual(['Đầm nén', 'Cường độ', 'Độ chặt']);
  });
});

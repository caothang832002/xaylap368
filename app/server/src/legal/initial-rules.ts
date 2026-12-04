// Dữ liệu ban đầu của bộ quy tắc pháp lý (docs/40 mục 4.6, 4.9, 4.1; docs/10).
// TẤT CẢ theo GPT ngày 26/11/2026, CHƯA ĐỐI CHIẾU bản gốc: trạng thái GPT_DE_XUAT, cách xử lý CANH_BAO.
// Không quy tắc nào được để CHAN; chỉ pháp chế 368 xác nhận rồi mới đổi qua API (tạo phiên bản mới).
// Ngày hiệu lực 01/07/2026 là mốc chuyển tiếp nêu trong đặc tả, cũng chưa đối chiếu.

export interface InitialRule {
  code: string;
  description: string;
  basisDocument: string;
  basisArticle?: string;
  basisClause?: string;
  basisAppendix?: string;
  effectiveFrom: string;
  fundingSources: ('DAU_TU_CONG' | 'PPP' | 'TU_NHAN' | 'HON_HOP')[];
  params: Record<string, unknown>;
  note: string;
  /** Mặc định GPT_DE_XUAT. Quy tắc M11 (docs/47 mục 4.9) ghi CHUA_DOI_CHIEU. Không có giá trị nào cao hơn ở dữ liệu ban đầu. */
  legalStatus?: 'CHUA_DOI_CHIEU' | 'GPT_DE_XUAT';
}

const NOTE = 'Theo GPT 26/11/2026, chưa đối chiếu bản gốc. Chỉ cảnh báo cho đến khi pháp chế 368 xác nhận.';

export const INITIAL_RULES: InitialRule[] = [
  {
    code: 'PL-13-MOC-CHUYEN-TIEP',
    description:
      'Gợi ý quy định áp dụng cho hợp đồng theo nguồn vốn và các mốc (duyệt, phát hành hồ sơ mời thầu, đóng thầu, ký) so với mốc chuyển tiếp.',
    basisDocument: 'NĐ 210/2026; Luật Xây dựng 135/2025; NĐ 349/2026',
    basisArticle: 'Điều 33 NĐ 210/2026; Điều 94–95 Luật Xây dựng',
    basisClause: 'Khoản 1, 2',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: { mocChuyenTiep: '2026-07-01' },
    note: NOTE,
  },
  {
    code: 'PL-21-TAM-UNG-TOI-DA',
    description: 'Mức tạm ứng thông thường tối đa so với giá hợp đồng; vượt cần quyết định của người có thẩm quyền.',
    basisDocument: 'NĐ 210/2026',
    basisArticle: 'Điều 12',
    effectiveFrom: '2026-07-01',
    fundingSources: ['DAU_TU_CONG', 'PPP'],
    params: { tyLeToiDaPhanVan: 3000 },
    note: NOTE,
  },
  {
    code: 'PL-21-TAM-UNG-TOI-THIEU',
    description: 'Mức tạm ứng tối thiểu theo giá hợp đồng.',
    basisDocument: 'NĐ 210/2026',
    basisArticle: 'Điều 12',
    effectiveFrom: '2026-07-01',
    fundingSources: ['DAU_TU_CONG', 'PPP'],
    params: {
      bac: [
        { giaTriHopDongDuoi: '10000000000', tyLeToiThieuPhanVan: 2000 },
        { giaTriHopDongDuoi: '50000000000', tyLeToiThieuPhanVan: 1500 },
        { giaTriHopDongDuoi: null, tyLeToiThieuPhanVan: 1000 },
      ],
    },
    note: `${NOTE} Bậc "từ 10 đến 50 tỷ" hiểu là 10 tỷ ≤ giá < 50 tỷ; "trên 50 tỷ" gồm cả 50 tỷ — cần pháp chế xác nhận cách hiểu biên.`,
  },
  {
    code: 'PL-21-BAO-LANH-TAM-UNG',
    description: 'Tạm ứng trên ngưỡng phải có bảo lãnh tạm ứng (trừ trường hợp được miễn).',
    basisDocument: 'NĐ 210/2026',
    basisArticle: 'Điều 12',
    effectiveFrom: '2026-07-01',
    fundingSources: ['DAU_TU_CONG', 'PPP'],
    params: { nguongPhaiBaoLanh: '1000000000' },
    note: NOTE,
  },
  {
    code: 'PL-21-THU-HOI-HET',
    description: 'Thu hồi hết tạm ứng khi tổng giá trị thanh toán (kể cả tạm ứng) đạt tỷ lệ giá hợp đồng.',
    basisDocument: 'NĐ 210/2026',
    basisArticle: 'Điều 12',
    effectiveFrom: '2026-07-01',
    fundingSources: ['DAU_TU_CONG', 'PPP'],
    params: { tyLeThanhToanThuHoiHetPhanVan: 8000 },
    note: NOTE,
  },
  {
    code: 'PL-09-DIEU-KIEN-HANG',
    description: 'Điều kiện trình độ và số năm kinh nghiệm theo hạng năng lực chỉ huy trưởng; nhắc chứng chỉ sắp hết hạn.',
    basisDocument: 'NĐ 212/2026',
    basisArticle: 'Điều 38',
    basisClause: 'Khoản 1, 2',
    basisAppendix: 'Mục 6 Phụ lục I',
    effectiveFrom: '2026-07-01',
    fundingSources: [],
    params: {
      hang: {
        I: [{ trinhDo: 'DAI_HOC', soNamKinhNghiem: 7 }],
        II: [{ trinhDo: 'DAI_HOC', soNamKinhNghiem: 4 }],
        III: [
          { trinhDo: 'DAI_HOC', soNamKinhNghiem: 2 },
          { trinhDo: 'CAO_DANG', soNamKinhNghiem: 3 },
        ],
      },
      canhBaoChungChiSapHetHanNgay: 60,
    },
    note: `${NOTE} Kinh nghiệm công trình tương ứng chưa có tiêu chí cụ thể, chỉ liệt kê để người đánh giá xem.`,
  },
  {
    // M5-1 (docs/44 mục 3): hạn lập hóa đơn xây lắp tính từ ngày nghiệm thu. Quá hạn chỉ cảnh báo.
    code: 'PL-10-HAN-LAP-HOA-DON',
    description: 'Hóa đơn xây lắp lập tại thời điểm nghiệm thu, bàn giao, không phụ thuộc đã thu tiền hay chưa; hạn lập tính bằng số ngày sau ngày nghiệm thu.',
    basisDocument: 'NĐ 254/2026; TT 91/2026/TT-BTC',
    basisArticle: 'Điều 9 NĐ 254/2026',
    basisClause: 'Khoản 4 điểm c',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: { soNgayToiDaSauNghiemThu: 0 },
    note: `${NOTE} Số ngày 0 (lập ngay trong ngày nghiệm thu) và ngày hiệu lực là cách hiểu tạm, CHUA-DOI-CHIEU: cần kế toán, pháp chế 368 xác nhận (Issue #32).`,
  },
  {
    // M7-1 (docs/46 mục M7; TC-PL-013): hết thời hạn bảo hành không tự coi là hoàn thành bảo hành.
    code: 'PL-19-XAC-NHAN-BAO-HANH',
    description: 'Hoàn trả tiền giữ lại bảo hành, giải tỏa bảo lãnh bảo hành cần có xác nhận hoàn thành bảo hành; không tự hoàn trả chỉ vì hết thời hạn bảo hành.',
    basisDocument: 'NĐ 207/2026; NĐ 210/2026',
    basisArticle: 'Điều 32–33 NĐ 207/2026; Điều 20 NĐ 210/2026',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: {},
    note: `${NOTE} Ngày hiệu lực là mốc tạm, CHUA-DOI-CHIEU.`,
  },
  // M11-1 (docs/47 mục 4.9): năm quy tắc của phân hệ thay đổi hợp đồng. Tất cả CANH_BAO, CHUA_DOI_CHIEU, tham số trống
  // (không đặt ngưỡng, công thức theo trí nhớ — Issue #35). Căn cứ ghi theo docs/10; ngày hiệu lực là mốc tạm.
  ...(
    [
      ['PL-25-CAN-CU-DON-GIA', 'Phát sinh có công việc mới hoặc đơn giá không lấy theo hợp đồng: kiểm tra căn cứ xác định đơn giá theo hợp đồng và quy định.', 'Điều 22–23'],
      ['PL-25-TRON-GOI', 'Phát sinh thuộc phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh.', 'Điều 22–23'],
      ['PL-26-LOAI-GIA', 'Điều chỉnh giá cho phần không theo đơn giá điều chỉnh: kiểm tra điều khoản điều chỉnh giá của hợp đồng.', 'Điều 24'],
      ['PL-27-CAN-CU-GIA-HAN', 'Đề nghị gia hạn tiến độ cần có căn cứ (lệnh dừng, sự việc, hỏi đáp, phát sinh).', 'Điều 10, Điều 25'],
      ['PL-30-HAN-THONG-BAO', 'Thời hạn thông báo với bên giao thầu kể từ ngày xảy ra sự việc: theo hợp đồng và quy định.', 'Điều 21'],
    ] as const
  ).map(
    ([code, description, basisArticle]): InitialRule => ({
      code,
      description,
      basisDocument: 'NĐ 210/2026',
      basisArticle,
      effectiveFrom: '2026-01-01',
      fundingSources: [],
      params: {},
      note: 'Theo đề xuất của GPT trong docs/10, CHUA-DOI-CHIEU bản gốc (Issue #35). Chỉ cảnh báo; tham số trống cho đến khi có văn bản gốc. Ngày hiệu lực là mốc tạm.',
      legalStatus: 'CHUA_DOI_CHIEU',
    }),
  ),
  {
    // M13-2 (docs/49 mục 4.3; đề xuất PL-52 trong docs/10): giờ làm thêm của người lao động trên công trường. Phần mềm KHÔNG tự đặt
    // giới hạn theo trí nhớ: tham số để trống thì quy tắc không đánh giá; pháp chế nhập ngưỡng (giờ) kèm căn cứ thì thẻ chấm công
    // cảnh báo người vượt. Luôn CANH_BAO, không chặn.
    code: 'PL-52-GIO-LAM-THEM',
    description: 'Giờ làm thêm của người lao động trên công trường không vượt giới hạn theo ngày, tháng, năm (ghi nhận, cảnh báo).',
    basisDocument: 'Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: { gioiHanGioNgay: null, gioiHanGioThang: null, gioiHanGioNam: null },
    note: 'Đề xuất PL-52 (docs/49 mục 4.12), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập ngưỡng có căn cứ; chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M13-4 (docs/49 mục 4.2, 4.12; PL-11 trong docs/10): máy thi công thuộc diện kiểm định mà chưa có, không đạt hoặc hết hạn kiểm
    // định vẫn có giờ chạy trên thẻ chấm công. Chỉ cảnh báo (PL-11 chưa được pháp chế xác nhận; không bật CHAN).
    code: 'PL-11-KIEM-DINH-MAY',
    description: 'Máy thi công thuộc diện kiểm định phải còn hạn kiểm định khi sử dụng (cảnh báo khi có giờ chạy trên thẻ chấm công).',
    basisDocument: 'Luật ATVSLĐ 84/2015',
    basisArticle: 'Điều 31',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: {},
    note: `${NOTE} Căn cứ ghi theo docs/10 (PL-11). Ngày hiệu lực là mốc tạm.`,
  },
  {
    // M23-3b (docs/56 mục 4.3, 4.9; PL-08 trong docs/10): kiểm khi cấp giấy phép làm việc — người làm chưa được phổ biến nội quy dự án,
    // hạng mục đang có lệnh dừng thi công. Căn cứ ghi theo docs/10 (GPT đề xuất, chưa đối chiếu bản gốc). Chỉ cảnh báo, không bật CHAN.
    code: 'PL-08-AN-TOAN-CONG-TRUONG',
    description: 'An toàn công trường: người làm phải được phổ biến nội quy, không cấp phép làm việc ở hạng mục đang có lệnh dừng thi công (cảnh báo khi cấp giấy phép).',
    basisDocument: 'NĐ 207/2026',
    basisArticle: 'Điều 15',
    basisClause: 'Khoản 2, điểm b khoản 3, khoản 18',
    basisAppendix: 'Phụ lục III',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: {},
    note: `${NOTE} Căn cứ ghi theo docs/10 (PL-08). Ngày hiệu lực là mốc tạm.`,
  },
  {
    // M13-4 (docs/49 mục 4.2, 4.12; đề xuất PL-54): người vận hành máy không có chứng chỉ cho loại máy hoặc chứng chỉ hết hạn.
    // Phần mềm không tự kết luận loại máy nào cần chứng chỉ gì; chỉ so với chứng chỉ đã ghi ở hồ sơ công nhân. Chỉ cảnh báo.
    code: 'PL-54-CHUNG-CHI-VAN-HANH',
    description: 'Người vận hành máy, thiết bị thi công phải có chứng chỉ, giấy phép còn hạn cho loại máy (ghi nhận, cảnh báo).',
    basisDocument: 'Văn bản hiện hành về an toàn lao động và xe máy chuyên dùng — chưa xác định số hiệu',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: {},
    note: 'Đề xuất PL-54 (docs/49 mục 4.12), CHUA-DOI-CHIEU. Chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M19-2 (docs/52 mục 4.2; đề xuất PL-57 trong docs/10): hợp đồng lao động — số lần ký có thời hạn liên tiếp, thời hạn tối đa,
    // thử việc tối đa theo nhóm chức danh. Tham số ĐỂ TRỐNG (không đặt theo trí nhớ); trống thì không đánh giá. Luôn CANH_BAO.
    code: 'PL-57-HOP-DONG-LAO-DONG',
    description: 'Hợp đồng lao động: số lần ký hợp đồng có thời hạn liên tiếp, thời hạn tối đa của hợp đồng có thời hạn, thời gian thử việc tối đa theo nhóm chức danh (cảnh báo, không chặn).',
    basisDocument: 'Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // thuViecToiDaNgayTheoNhom: { QUAN_LY?: số ngày, KY_THUAT?, NGHIEP_VU?, CONG_NHAN? }.
    params: { soLanCoThoiHanLienTiepToiDa: null, thoiHanToiDaThang: null, thuViecToiDaNgayTheoNhom: null },
    note: 'Đề xuất PL-57 (docs/52 mục 4.11), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M19-2 (docs/52 mục 4.2; đề xuất PL-61): lương theo hợp đồng quy ra tháng không thấp hơn mức tối thiểu của vùng nơi làm việc.
    // Mức theo vùng, vùng của trụ sở và từng dự án, số ngày/giờ quy đổi ra tháng đều là tham số ĐỂ TRỐNG. Luôn CANH_BAO.
    code: 'PL-61-LUONG-TOI-THIEU-VUNG',
    description: 'Mức lương theo hợp đồng (quy ra tháng) không thấp hơn mức lương tối thiểu của vùng nơi làm việc (cảnh báo, không chặn).',
    basisDocument: 'Nghị định quy định mức lương tối thiểu hiện hành — chưa xác định số hiệu',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // mucTheoVung: { "<vùng>": số đồng/tháng }; apDungTuNgay: "YYYY-MM-DD"; vungTruSo: "<vùng>"; vungTheoDuAn: { "<mã dự án (uuid)>": "<vùng>" };
    // soNgayCongThang, soGioCongThang: quy đổi lương ngày, lương giờ ra tháng.
    params: { mucTheoVung: null, apDungTuNgay: null, vungTruSo: null, vungTheoDuAn: null, soNgayCongThang: null, soGioCongThang: null },
    note: 'Đề xuất PL-61 (docs/52 mục 4.11), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập mức, vùng kèm căn cứ; chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M19-5 (docs/52 mục 4.6; đề xuất PL-59): bảo hiểm bắt buộc phần người lao động và phần công ty. Tỷ lệ theo phần, mức trần căn cứ
    // đóng là tham số ĐỂ TRỐNG (không đặt theo trí nhớ). Chưa PHAP_CHE_XAC_NHAN thì bảng lương chỉ hiện gợi ý, không tự điền số tiền.
    code: 'PL-59-BAO-HIEM-BAT-BUOC',
    description: 'Bảo hiểm xã hội, y tế, thất nghiệp bắt buộc: tỷ lệ đóng của người lao động và công ty, mức trần căn cứ đóng (bảng lương chỉ gợi ý khi chưa được pháp chế xác nhận).',
    basisDocument: 'Luật Bảo hiểm xã hội, Luật Bảo hiểm y tế, Luật Việc làm và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // tyLePhanVanTheoPhan: { "<phần>": phần vạn } — phần là khóa ghi ở thành phần lương (ví dụ NGUOI_LAO_DONG, CONG_TY);
    // mucTranCanCuDong: "<số đồng>" hoặc null (không trần).
    params: { tyLePhanVanTheoPhan: null, mucTranCanCuDong: null },
    note: 'Đề xuất PL-59 (docs/52 mục 4.11), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; chỉ gợi ý, không tự tính tiền. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M19-5 (docs/52 mục 4.6; đề xuất PL-60): thuế thu nhập cá nhân khấu trừ từ tiền lương. Giảm trừ, biểu thuế là tham số ĐỂ TRỐNG.
    code: 'PL-60-THUE-TNCN',
    description: 'Thuế thu nhập cá nhân từ tiền lương, tiền công: giảm trừ bản thân, người phụ thuộc, biểu thuế lũy tiến (bảng lương chỉ gợi ý khi chưa được pháp chế xác nhận).',
    basisDocument: 'Luật Thuế thu nhập cá nhân và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // giamTruBanThan, giamTruMoiNguoiPhuThuoc: "<số đồng>"; bieuThue: [{ den: "<số đồng>" | null, tyLePhanVan }].
    params: { giamTruBanThan: null, giamTruMoiNguoiPhuThuoc: null, bieuThue: null },
    note: 'Đề xuất PL-60 (docs/52 mục 4.11), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; chỉ gợi ý, không tự tính tiền. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M23-1 (docs/56 mục 3.6, 4.6, 4.9; đề xuất PL-67): huấn luyện an toàn, vệ sinh lao động. Nhóm đối tượng, chu kỳ huấn luyện lại, loại thẻ
    // là tham số ĐỂ TRỐNG (không đặt theo trí nhớ); trống thì không cảnh báo, không nhắc. Luôn CANH_BAO.
    code: 'PL-67-HUAN-LUYEN-AN-TOAN',
    description: 'Huấn luyện an toàn, vệ sinh lao động: nhóm đối tượng, nội dung, thời gian, chu kỳ huấn luyện lại, thẻ an toàn và giấy chứng nhận huấn luyện (cảnh báo, không chặn).',
    basisDocument: 'Luật An toàn, vệ sinh lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // nhomDoiTuong: [{ ma, ten }]; chuKyHuanLuyenLaiThangTheoNhom: { "<mã nhóm>": số tháng }; loaiTheTheoNhom: { "<mã nhóm>": "<mã loại chứng chỉ>" }.
    params: { nhomDoiTuong: null, chuKyHuanLuyenLaiThangTheoNhom: null, loaiTheTheoNhom: null },
    note: 'Đề xuất PL-67 (docs/56 mục 4.9; Issue #39), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M23-1 (docs/56 mục 3.3, 4.3, 4.9; đề xuất PL-68): danh mục công việc, máy – thiết bị có yêu cầu nghiêm ngặt và điều kiện người làm.
    // Phần mềm không tự suy: cờ "yêu cầu nghiêm ngặt" trên loại việc nguy hiểm do người có quyền sửa quy tắc pháp lý đặt. Luôn CANH_BAO.
    code: 'PL-68-CONG-VIEC-NGHIEM-NGAT',
    description: 'Công việc, máy, thiết bị, vật tư có yêu cầu nghiêm ngặt về an toàn, vệ sinh lao động và điều kiện người làm các công việc đó (cảnh báo, không chặn).',
    basisDocument: 'Luật An toàn, vệ sinh lao động và văn bản ban hành danh mục hiện hành — chưa xác định số hiệu',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // danhMucCongViec, danhMucMayThietBi: [chữ]; dieuKienNguoiLam: chữ.
    params: { danhMucCongViec: null, danhMucMayThietBi: null, dieuKienNguoiLam: null },
    note: 'Đề xuất PL-68 (docs/56 mục 4.9; Issue #39), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M23-1 (docs/56 mục 3.5, 4.7, 4.9; đề xuất PL-69, liên quan PL-36): khai báo, điều tra, thống kê, báo cáo tai nạn lao động và sự cố kỹ
    // thuật gây mất an toàn; báo cáo định kỳ. Phân loại và thời hạn ĐỂ TRỐNG: trống thì không có nghĩa vụ, không tính hạn. Luôn CANH_BAO.
    code: 'PL-69-KHAI-BAO-TAI-NAN',
    description: 'Khai báo, điều tra, thống kê, báo cáo tai nạn lao động và sự cố kỹ thuật gây mất an toàn, vệ sinh lao động; báo cáo định kỳ công tác an toàn (phần mềm chỉ nhắc, không gửi thay).',
    basisDocument: 'Luật An toàn, vệ sinh lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // phanLoaiSuCo: [{ ma, ten }]; nghiaVuBaoCao: [{ ten, coQuanNhan, soGioKeTuKhiXayRa, apChoPhanLoai: [mã] }]; baoCaoDinhKy: [{ ten, ky }].
    params: { phanLoaiSuCo: null, nghiaVuBaoCao: null, baoCaoDinhKy: null },
    note: 'Đề xuất PL-69 (docs/56 mục 4.9; Issue #39), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; mẫu biên bản, báo cáo là chỗ cắm. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M22-6 (docs/55 mục 4.5, 4.10; PL-16): độ tin cậy ảnh hiện trường (ảnh không chụp trong ứng dụng, giờ điện thoại lệch, gửi muộn, ngoài công
    // trường, không có vị trí). Ghi khi chứng từ chủ được trình, xác nhận. Ngưỡng nằm ở cấu hình `anhHienTruong`, không ở quy tắc. Luôn CANH_BAO.
    code: 'PL-16-ANH-HIEN-TRUONG',
    description: 'Ảnh hiện trường làm chứng cứ điện tử nội bộ: toàn vẹn (mã băm, khóa) và độ tin cậy (nguồn chụp, giờ, vị trí). Dấu thời gian do phần mềm ghi, không phải dấu thời gian của tổ chức cung cấp dịch vụ chứng thực (cảnh báo, không chặn).',
    basisDocument: 'Luật Giao dịch điện tử và văn bản hướng dẫn về lưu trữ, giá trị chứng cứ của thông điệp dữ liệu — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    params: {},
    note: 'PL-16 (docs/55 mục 4.10), CHUA-DOI-CHIEU. Giá trị pháp lý của ảnh khi tranh chấp chờ pháp chế 368; phần mềm chỉ bảo đảm toàn vẹn và cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
  {
    // M24-5 (docs/57 mục 4.9; đề xuất PL-70, liên quan PL-17, PL-44): giám sát bằng camera tại nơi làm việc. Phần mềm chỉ có chỗ ghi ngày
    // thông báo, quy chế, biển báo theo dự án (CameraProjectLegal, M24-8); thiếu thì cảnh báo vàng trên cấu hình camera, KHÔNG chặn bật camera.
    // Nội dung bắt buộc của thông báo, quy chế ĐỂ TRỐNG cho đến khi pháp chế 368 nhập kèm căn cứ. Luôn CANH_BAO.
    code: 'PL-70-GIAM-SAT-CAMERA',
    description: 'Giám sát bằng camera tại nơi làm việc: thông báo cho người lao động, nội quy hoặc quy chế về giám sát, biển báo khu vực có camera, mục đích và giới hạn sử dụng hình ảnh (cảnh báo, không chặn).',
    basisDocument: 'Bộ luật Lao động, Luật Bảo vệ dữ liệu cá nhân và văn bản hướng dẫn hiện hành — chưa xác định điều khoản',
    effectiveFrom: '2026-01-01',
    fundingSources: [],
    // noiDungThongBao: [chữ]; noiDungQuyChe: [chữ]; yeuCauBienBao: chữ.
    params: { noiDungThongBao: null, noiDungQuyChe: null, yeuCauBienBao: null },
    note: 'Đề xuất PL-70 (docs/57 mục 4.9), CHUA-DOI-CHIEU. Tham số trống cho đến khi pháp chế 368 nhập kèm căn cứ; chỉ cảnh báo. Ngày hiệu lực là mốc tạm.',
    legalStatus: 'CHUA_DOI_CHIEU',
  },
];

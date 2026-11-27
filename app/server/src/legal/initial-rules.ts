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
];

// M8-3 (docs/46 mục M8; PL-18 — CHUA-DOI-CHIEU: yêu cầu mới ở mức GPT-DE-XUAT trong docs/10, chưa đối chiếu văn bản gốc).
// SỔ ĐĂNG KÝ CHỨC NĂNG AI. Danh mục dưới đây là MỌI chức năng AI có trong mã nguồn; thêm chức năng AI mới thì thêm một dòng ở
// đây (bài kiểm thử tests/server/personal-data.test.ts soát mã chức năng ghi vào bảng AiProposal đều có trong danh mục).
// Phần 368 tự khai cho từng chức năng — mức rủi ro tự đánh giá, người giám sát — lưu ở bảng AiFunctionRegistration.
// Nguyên tắc chung: AI CHỈ ĐỀ XUẤT; người có trách nhiệm chấp nhận hoặc sửa rồi mới thành dữ liệu.

export interface AiFunction {
  ma: string;
  ten: string;
  phanHe: string;
  mucDich: string;
  duLieuDauVao: string;
  /** Con người quyết định ở bước nào. */
  nguoiQuyetDinh: string;
  /** Nơi lưu vết mỗi lần AI đề xuất và người duyệt. */
  luuVet: string;
}

export const AI_FUNCTIONS: readonly AiFunction[] = [
  {
    ma: 'NHAT_KY_GOI_GIAY',
    ten: 'Nói một lần, soạn nhật ký đủ mục và phiếu yêu cầu nghiệm thu',
    phanHe: 'M2 — Nhật ký thi công',
    mucDich: 'Từ một đoạn lời nói tiếng Việt, đề xuất nhật ký theo các mục mô tả ở Phụ lục IIa Nghị định 207/2026 (điều kiện thi công, nhân lực, thiết bị, công việc và khối lượng, sự cố, kiến nghị) và phiếu yêu cầu nghiệm thu nháp. CHUA-DOI-CHIEU: cần luật sư đối chiếu mẫu.',
    duLieuDauVao: 'Đoạn chữ người lập đọc hoặc dán. Nếu đã cấu hình dịch vụ nhận dạng thì có thể gửi âm thanh; không có khóa thì không gửi đi đâu. Không gửi đơn giá.',
    nguoiQuyetDinh: 'Người lập xem lại từng ô rồi mới bấm lưu nháp. Dòng còn nhãn AI đề xuất thì chưa gửi xác nhận được (PL-18). Phiếu yêu cầu chỉ tạo khi người lập chọn lưu phiếu.',
    luuVet: 'Bảng AiProposal chức năng NHAT_KY_GOI_GIAY: chữ đầu vào (không lưu file âm thanh), bản máy soạn, người yêu cầu, có gọi dịch vụ ngoài không.',
  },
  {
    ma: 'NHAT_KY_TACH_LOI_NOI',
    ten: 'Tách lời nói, ghi chú thành dòng công việc và sự việc của nhật ký thi công',
    phanHe: 'M2 — Nhật ký thi công',
    mucDich: 'Giúp người lập nhật ký nhập nhanh: từ đoạn lời nói hoặc ghi chú, đề xuất các dòng công việc (khối lượng, đơn vị, dòng BOQ, hạng mục) và sự việc.',
    duLieuDauVao: 'Đoạn văn người lập đọc hoặc gõ; mã, nội dung, đơn vị của dòng BOQ (không có đơn giá); tên hạng mục.',
    nguoiQuyetDinh: 'Người lập nhật ký chấp nhận hoặc sửa TỪNG dòng có nhãn "AI đề xuất"; còn dòng chưa duyệt thì không gửi xác nhận được (TC-PL-015). Sau đó nhật ký vẫn phải được người có thẩm quyền xác nhận.',
    luuVet: 'Bảng AiProposal: văn bản đầu vào, bản AI đề xuất, bản người lập đã duyệt, người yêu cầu, người duyệt, thời điểm, có gửi ra dịch vụ ngoài không.',
  },
  {
    ma: 'DOC_PHIEU_GIAO',
    ten: 'Đọc phiếu giao hàng bằng ảnh',
    phanHe: 'M22 — Đọc phiếu',
    mucDich: 'Đọc ảnh hoặc PDF phiếu giao hàng để điền sẵn phiếu nhập kho hoặc hóa đơn nhà cung cấp nháp, ghép với đơn mua và vật tư; chỉ là đề xuất.',
    duLieuDauVao: 'Ảnh hoặc PDF phiếu do người dùng gửi (có thể có tên người giao hàng, biển số xe); danh mục nhà cung cấp, vật tư, đơn mua đã duyệt của dự án.',
    nguoiQuyetDinh: 'Người kiểm (thủ kho, phòng vật tư, kế toán) sửa từng trường, chọn vật tư, đơn mua rồi mới tạo phiếu nháp; thủ kho xác nhận số lượng thực nhận; ghi sổ, duyệt trả vẫn theo luồng M9.',
    luuVet: 'Bảng DocumentExtraction (văn bản đọc, trường trích) và AiProposal: đầu ra AI gốc, các trường người kiểm đã sửa, người kiểm, nhà cung cấp đọc, có gửi ra dịch vụ ngoài không.',
  },
  {
    ma: 'DOC_PHIEU_CAN',
    ten: 'Đọc phiếu cân bằng ảnh',
    phanHe: 'M22 — Đọc phiếu',
    mucDich: 'Đọc ảnh hoặc PDF phiếu cân để điền sẵn phiếu nhập kho hoặc hóa đơn nhà cung cấp nháp, ghép với đơn mua và vật tư; chỉ là đề xuất.',
    duLieuDauVao: 'Ảnh hoặc PDF phiếu do người dùng gửi (có thể có tên người giao hàng, biển số xe); danh mục nhà cung cấp, vật tư, đơn mua đã duyệt của dự án.',
    nguoiQuyetDinh: 'Người kiểm (thủ kho, phòng vật tư, kế toán) sửa từng trường, chọn vật tư, đơn mua rồi mới tạo phiếu nháp; thủ kho xác nhận số lượng thực nhận; ghi sổ, duyệt trả vẫn theo luồng M9.',
    luuVet: 'Bảng DocumentExtraction (văn bản đọc, trường trích) và AiProposal: đầu ra AI gốc, các trường người kiểm đã sửa, người kiểm, nhà cung cấp đọc, có gửi ra dịch vụ ngoài không.',
  },
  {
    ma: 'DOC_HOA_DON',
    ten: 'Đọc hóa đơn bằng ảnh',
    phanHe: 'M22 — Đọc phiếu',
    mucDich: 'Đọc ảnh hoặc PDF hóa đơn để điền sẵn phiếu nhập kho hoặc hóa đơn nhà cung cấp nháp, ghép với đơn mua và vật tư; chỉ là đề xuất.',
    duLieuDauVao: 'Ảnh hoặc PDF phiếu do người dùng gửi (có thể có tên người giao hàng, biển số xe); danh mục nhà cung cấp, vật tư, đơn mua đã duyệt của dự án.',
    nguoiQuyetDinh: 'Người kiểm (thủ kho, phòng vật tư, kế toán) sửa từng trường, chọn vật tư, đơn mua rồi mới tạo phiếu nháp; thủ kho xác nhận số lượng thực nhận; ghi sổ, duyệt trả vẫn theo luồng M9.',
    luuVet: 'Bảng DocumentExtraction (văn bản đọc, trường trích) và AiProposal: đầu ra AI gốc, các trường người kiểm đã sửa, người kiểm, nhà cung cấp đọc, có gửi ra dịch vụ ngoài không.',
  },
  // M22-9 (docs/58 mục H; PL-17, PL-18 — CHUA-DOI-CHIEU).
  {
    ma: 'DOC_DE_NGHI_VAT_TU',
    ten: 'Đọc phiếu đề nghị vật tư bằng giấy',
    phanHe: 'M22 — Đọc phiếu',
    mucDich: 'Đọc ảnh hoặc PDF phiếu đề nghị mua/cấp vật tư (viết tay hoặc in) của công trường để điền sẵn đề xuất vật tư NHÁP (M9-3): ghép vật tư, gợi ý hạng mục, cảnh báo thiếu định mức và vượt được phép dùng; chỉ là đề xuất.',
    duLieuDauVao: 'Ảnh hoặc PDF phiếu do người dùng gửi (có thể có họ tên, chữ ký người đề nghị — không trích ra trường nào, chỉ còn trong ảnh gốc); danh mục vật tư, bí danh, hạng mục, định mức của dự án.',
    nguoiQuyetDinh: 'Người kiểm (người lập đề xuất) chọn lại từng ô đọc kém (ô đỏ), chọn vật tư, hạng mục rồi mới tạo đề xuất NHÁP; gửi và duyệt đề xuất vẫn theo luồng M9-3/M14.',
    luuVet: 'Bảng DocumentExtraction (văn bản đọc, dòng trích) và AiProposal: đầu ra AI gốc, các ô người kiểm đã sửa, người kiểm, nhà cung cấp đọc, có gửi ra dịch vụ ngoài không.',
  },
  // M28-6 (docs/61 mục 4.7; PL-17, PL-18 — CHUA-DOI-CHIEU): trích chữ, nhận dạng chữ và trích thông tin tài liệu kho hồ sơ. Không gửi ra ngoài.
  {
    ma: 'KHO_HO_SO_NHAN_DANG_CHU',
    ten: 'Nhận dạng chữ (OCR) bản quét, ảnh trong kho hồ sơ',
    phanHe: 'M28 — Kho hồ sơ',
    mucDich: 'Đọc chữ tiếng Việt trong bản quét (PDF không có lớp chữ) và ảnh tài liệu của kho hồ sơ để tìm được theo nội dung; chữ chỉ để tìm và điền sẵn bản nháp, không thay hồ sơ gốc.',
    duLieuDauVao: 'Tệp ảnh hoặc PDF quét do người dùng tải lên kho hồ sơ (có thể có họ tên, số điện thoại, số căn cước in trên văn bản); không kèm thông tin người dùng, dự án. Chỉ gửi tới tiến trình OCR tách rời trong mạng của 368, không bao giờ ra dịch vụ ngoài.',
    nguoiQuyetDinh: 'Không có quyết định tự động: chữ nhận dạng chỉ phục vụ tìm kiếm; người dùng luôn mở được tệp gốc để đối chiếu. Chữ chỉ tìm thấy với người có quyền xem tài liệu (ba lớp quyền của kho).',
    luuVet: 'Bảng TextExtractionJob (trạng thái, số lần thử, nhà cung cấp, external luôn false), FileTextPage (chữ theo trang, độ tin cậy) và AiProposal (chức năng KHO_HO_SO_NHAN_DANG_CHU: tệp, số trang, độ tin cậy trung bình).',
  },
  {
    ma: 'KHO_HO_SO_TRICH_THONG_TIN',
    ten: 'Trích số, ngày, trích yếu của tài liệu kho hồ sơ thành bản nháp',
    phanHe: 'M28 — Kho hồ sơ',
    mucDich: 'Từ chữ trang đầu của tài liệu, đề xuất số, ký hiệu, ngày, nơi ban hành, trích yếu, người ký, loại hồ sơ theo quy tắc cấu hình (không học máy) để điền sẵn; chỉ là bản nháp.',
    duLieuDauVao: 'Chữ trang đầu của tệp tài liệu (có thể có họ tên người ký, nơi nhận); mẫu nhận dạng và từ khóa loại hồ sơ trong cấu hình.',
    nguoiQuyetDinh: 'Người kiểm chấp nhận hoặc sửa TỪNG trường; chưa kiểm thì tài liệu giữ trường trống, phần mềm không tự điền vào bản ghi chính thức (TC-PL-015).',
    luuVet: 'Bảng AiProposal (chức năng KHO_HO_SO_TRICH_THONG_TIN): chữ trang đầu, bản nháp từng trường kèm độ tin cậy và câu gốc, bản người kiểm đã duyệt (reviewed), người kiểm, thời điểm; external luôn false.',
  },
  {
    ma: 'KHO_HO_SO_TIM_BANG_LOI',
    ten: 'Tìm hồ sơ bằng câu hỏi thường (phân tích câu hỏi thành bộ lọc)',
    phanHe: 'M28 — Kho hồ sơ',
    mucDich: 'Người dùng hỏi bằng lời; phần mềm tách thành bộ lọc (loại hồ sơ, hạng mục, thời gian, từ khóa) rồi tìm trong phạm vi quyền của chính người hỏi. Nhà cung cấp mặc định MAU_CAU chạy trong máy chủ (quy tắc, không học máy), không gửi ra ngoài.',
    duLieuDauVao: 'Câu hỏi của người dùng; danh mục tên loại hồ sơ, hạng mục, đơn vị trong phạm vi người hỏi được xem. Không có đường cho bộ phân tích đọc tài liệu theo mã.',
    nguoiQuyetDinh: 'Kết quả chỉ là danh sách tệp, trang để người hỏi mở; người hỏi đánh dấu đúng hoặc không đúng. AI không quyết định ai được xem gì.',
    luuVet: 'Bảng DocumentSearchLog: câu hỏi, danh mục tên đã đưa cho bộ phân tích, bộ lọc, nhà cung cấp, danh sách mã tài liệu đã trả, đánh giá.',
  },
  // AI-1 (docs/75; PL-18 — CHUA-DOI-CHIEU): hỏi đáp tiêu chuẩn theo văn bản gốc trong kho Văn bản kỹ thuật.
  {
    ma: 'VAN_BAN_KY_THUAT_HOI_DAP',
    ten: 'Hỏi đáp tiêu chuẩn theo văn bản gốc (chỉ trích nguyên văn điều, khoản, trang)',
    phanHe: 'M28 — Kho hồ sơ (Văn bản kỹ thuật)',
    mucDich: 'Người dùng hỏi về tiêu chuẩn, quy chuẩn, định mức; phần mềm trả các đoạn trích NGUYÊN VĂN từ văn bản còn hiệu lực trong kho của 368, kèm số hiệu, điều, khoản, trang. Không có thì trả "Chưa có văn bản trong kho cho câu hỏi này". Bản mặc định TRICH_NGUYEN_VAN chạy trong máy chủ (so từ khóa), không gọi mô hình ngôn ngữ, không gửi ra ngoài.',
    duLieuDauVao: 'Câu hỏi; chữ đã trích theo trang của văn bản kỹ thuật người hỏi xem được (lọc quyền trước khi xếp hạng).',
    nguoiQuyetDinh: 'Kết quả chỉ là đoạn trích để người hỏi đọc và mở văn bản gốc; người hỏi tự đối chiếu trước khi áp dụng. Phần mềm không tự kết luận đúng, sai.',
    luuVet: 'Bảng TechnicalStandardQuery: câu hỏi, có gồm văn bản hết hiệu lực không, nhà cung cấp, các văn bản, điều, khoản, trang đã trích.',
  },
  // M28-13 (docs/61 mục 4.8; PL-17, PL-18 — CHUA-DOI-CHIEU): tìm theo nghĩa. Mặc định tắt (cấu hình khoHoSo.timTheoNghia).
  {
    ma: 'KHO_HO_SO_TIM_THEO_NGHIA',
    ten: 'Tìm hồ sơ theo nghĩa (câu mô tả → ảnh, trang bản scan, đoạn ghi âm, cảnh video)',
    phanHe: 'M28 — Kho hồ sơ',
    mucDich: 'Biến câu tìm và tệp kho hồ sơ thành véc-tơ để tìm ảnh, trang scan, bản vẽ PDF, đoạn ghi âm (đúng phút), cảnh video (đúng giây) theo câu mô tả. Mô hình nhúng chạy trên chính máy chủ của 368 (tiến trình tách rời, địa chỉ chỉ nhận localhost), không gửi tệp ra ngoài.',
    duLieuDauVao: 'Từ khóa của câu tìm; tệp phiên bản mới nhất của tài liệu kho (chưa hủy) và chữ đã trích theo trang. So khớp chỉ trên tập tài liệu người tìm được xem (lọc quyền trước khi xếp hạng).',
    nguoiQuyetDinh: 'Kết quả chỉ là danh sách tệp, trang, mốc thời gian để người tìm mở và đánh dấu đúng/không đúng. AI không quyết định ai được xem gì.',
    luuVet: 'Bảng DocumentSearchLog (cột semanticProvider), EmbeddingJob (việc lập chỉ mục), FileEmbedding (đoạn đã nhúng, mô hình, số chiều).',
  },
  // M30-13 (docs/63 mục 3.6, 4.9, 4.10; PL-17, PL-18 — CHUA-DOI-CHIEU): giao việc bằng giọng nói. Mức rủi ro do pháp chế 368 ghi (để trống).
  {
    ma: 'GIAO_VIEC_GIONG_NOI',
    ten: 'Giao việc bằng giọng nói (điền sẵn hộp thoại Giao việc)',
    phanHe: 'M30 — Giao việc',
    mucDich: 'Từ câu nói (đã thành chữ) hoặc câu gõ của người giao, điền sẵn tiêu đề, người thực hiện, hạn, ưu tiên, dự án, người phối hợp, danh mục kiểm của hộp thoại Giao việc; chỗ mơ hồ để trống cho người giao chọn.',
    duLieuDauVao: 'Câu nói đã thành chữ (có tên người; không lưu âm thanh ở máy chủ); danh sách người người nói được giao việc và dự án người nói xem được — chỉ dùng trong máy chủ. Nhà cung cấp ngoài (mặc định tắt) chỉ nhận câu nói, không nhận danh sách người dùng.',
    nguoiQuyetDinh: 'Chính người giao việc xem lại, sửa từng ô có nhãn "AI điền" rồi bấm "Giao việc"; trợ lý và bộ soạn KHÔNG BAO GIỜ tự tạo việc. Máy chủ kiểm quyền, kiểm dữ liệu như giao tay.',
    luuVet: 'Bảng AiProposal (chức năng GIAO_VIEC_GIONG_NOI): câu nói, nhà cung cấp, có gửi ra ngoài không, bản nháp từng trường kèm độ chắc chắn và chỗ mơ hồ; khi giao: các trường người giao đã sửa (giá trị AI → giá trị người) và mã việc; đóng không giao: "bỏ qua". WorkTask.aiProposalId.',
  },
  // M22-4 (docs/55 mục 4.7): trợ lý hỏi đáp và hai dự báo theo quy tắc (không phải học máy — vẫn đăng ký để minh bạch).
  {
    ma: 'TRO_LY_HOI_DAP',
    ten: 'Trợ lý hỏi đáp trên số liệu của phần mềm',
    phanHe: 'M22 — Trợ lý',
    mucDich: 'Lãnh đạo hỏi bằng câu thường; phần mềm chọn công cụ đọc số liệu chỉ đọc, chạy theo quyền của chính người hỏi, trả lời kèm bảng số liệu và nguồn. Không có nguồn thì không trả lời bằng số.',
    duLieuDauVao: 'Câu hỏi của người dùng (có thể có tên người); kết quả công cụ đọc số liệu đã che theo quyền. Nhà cung cấp mặc định MAU_CAU chạy trong máy chủ; nhà cung cấp ngoài chỉ khi cấu hình công ty và mọi dự án liên quan đều cho phép, dữ liệu cá nhân đã lọc.',
    nguoiQuyetDinh: 'Câu trả lời chỉ để tham khảo, không ghi sổ, không duyệt, không gửi gì; người hỏi tự mở nguồn để kiểm và đánh dấu đúng/sai; quản trị AI xem các câu bị đánh dấu sai để sửa câu hỏi mẫu, từ điển.',
    luuVet: 'Bảng AssistantTurn (câu hỏi, nhà cung cấp, kế hoạch gọi công cụ, kết quả đã che, câu trả lời, nguồn, kết quả kiểm số, đánh giá) và AiProposal (chức năng TRO_LY_HOI_DAP).',
  },
  {
    ma: 'DU_BAO_TIEN_DO',
    ten: 'Dự báo tiến độ theo quy tắc',
    phanHe: 'M22 — Điều hành',
    mucDich: 'Dự báo ngày kết thúc công việc, mốc hợp đồng theo năng suất các ngày làm việc gần nhất (quy tắc ghi rõ trên màn hình, không học máy) để cảnh báo sớm nguy cơ trễ.',
    duLieuDauVao: 'Khối lượng nhật ký đã xác nhận, kế hoạch tiến độ, lịch làm việc, mốc hợp đồng sau gia hạn đã chấp thuận. Không có dữ liệu cá nhân.',
    nguoiQuyetDinh: 'Chỉ là cảnh báo tham khảo; lãnh đạo, chỉ huy trưởng quyết định biện pháp. Không tự đổi tiến độ hay hợp đồng.',
    luuVet: 'Bảng ForecastSnapshot (chụp mỗi thứ Hai, đầu vào chính dạng JSON).',
  },
  {
    ma: 'DU_BAO_CHI_PHI',
    ten: 'Dự báo chi phí theo quy tắc',
    phanHe: 'M22 — Điều hành',
    mucDich: 'Dự báo chi phí từng ô hạng mục × khoản mục (số lớn hơn của dự báo M12 và dự báo theo đơn giá thực tế 30 ngày) để cảnh báo nguy cơ vượt dự toán.',
    duLieuDauVao: 'Dự toán đã duyệt, chi phí thực tế và cam kết, khối lượng còn lại, sổ chi phí 30 ngày gần nhất. Không có dữ liệu cá nhân.',
    nguoiQuyetDinh: 'Chỉ là cảnh báo tham khảo cho người có quyền xem chi phí; không tự đổi dự toán.',
    luuVet: 'Bảng ForecastSnapshot (chụp mỗi thứ Hai, đầu vào chính dạng JSON).',
  },
  // M24-5 (docs/57 mục 4.9; PL-18, PL-46 — CHUA-DOI-CHIEU): năm chức năng nhận dạng của máy phân tích camera. Mô hình, phiên bản, giấy phép
  // lấy từ khai báo của máy phân tích; tỷ lệ báo sai đo được tính từ quan sát M23 (src/camera/camera-safety.ts, cameraAiMeasurements).
  // Mức rủi ro do pháp chế 368 chọn ở phần tự khai.
  {
    ma: 'CAMERA_DEM_XE',
    ten: 'Đếm xe qua vạch cổng bằng camera',
    phanHe: 'M24 — Camera công trường',
    mucDich: 'Đếm lượt xe vào/ra theo loại xe để đối chiếu với phiếu nhập kho và vé giao (số camera chỉ để tham khảo).',
    duLieuDauVao: 'Ảnh hoặc luồng phụ của camera công trường xử lý NGAY TRÊN MÁY PHÂN TÍCH đặt tại trụ sở 368; phần mềm chỉ nhận sự kiện (loại, giờ, vùng, số đếm, độ tin cậy) và ảnh minh chứng cắt nhỏ. Không nhận diện khuôn mặt, không gắn người với danh tính.',
    nguoiQuyetDinh: 'Thủ kho, chỉ huy trưởng xem dòng đối chiếu lệch và giải thích; phần mềm không sửa phiếu kho, không kết luận gian lận.',
    luuVet: 'Bảng CameraEvent (sự kiện thô có thời hạn lưu), CameraHourlyCount, CameraReconciliation (người giải thích, thời điểm).',
  },
  {
    ma: 'CAMERA_DEM_NGUOI',
    ten: 'Đếm người theo vùng bằng camera (kể cả xét người ngoài giờ)',
    phanHe: 'M24 — Camera công trường',
    mucDich: 'Đếm số người trong vùng làm việc theo khung giờ để đối chiếu chấm công; máy chủ xét người có mặt ngoài giờ làm việc để cảnh báo an toàn.',
    duLieuDauVao: 'Ảnh hoặc luồng phụ của camera công trường xử lý NGAY TRÊN MÁY PHÂN TÍCH đặt tại trụ sở 368; phần mềm chỉ nhận sự kiện (loại, giờ, vùng, số đếm, độ tin cậy) và ảnh minh chứng cắt nhỏ. Không nhận diện khuôn mặt, không gắn người với danh tính.',
    nguoiQuyetDinh: 'Chỉ huy trưởng xem đối chiếu; cảnh báo người ngoài giờ là đề xuất chờ người phụ trách an toàn xác nhận hoặc báo sai.',
    luuVet: 'Bảng CameraEvent, CameraHourlyCount, CameraReconciliation; SafetyObservation (người xác nhận, kết quả).',
  },
  {
    ma: 'CAMERA_TRANG_THAI_MAY',
    ten: 'Nhận trạng thái máy thi công (chạy, đứng yên) bằng camera',
    phanHe: 'M24 — Camera công trường',
    mucDich: 'Ghép đoạn máy chạy/đứng yên theo vùng để đối chiếu giờ máy trên thẻ chấm công (số camera chỉ để tham khảo).',
    duLieuDauVao: 'Ảnh hoặc luồng phụ của camera công trường xử lý NGAY TRÊN MÁY PHÂN TÍCH đặt tại trụ sở 368; phần mềm chỉ nhận sự kiện (loại, giờ, vùng, số đếm, độ tin cậy) và ảnh minh chứng cắt nhỏ. Không nhận diện khuôn mặt, không gắn người với danh tính.',
    nguoiQuyetDinh: 'Chỉ huy trưởng, phòng thiết bị xem dòng đối chiếu lệch và giải thích; phần mềm không sửa ca máy.',
    luuVet: 'Bảng CameraEvent, CameraMachineSegment, CameraReconciliation.',
  },
  {
    ma: 'CAMERA_THIEU_MU_AO',
    ten: 'Phát hiện người thiếu mũ bảo hộ hoặc áo phản quang',
    phanHe: 'M24 — Camera công trường',
    mucDich: 'Cảnh báo sớm vi phạm trang bị bảo hộ để người phụ trách an toàn kiểm tra; không thay thế kiểm tra hiện trường.',
    duLieuDauVao: 'Ảnh hoặc luồng phụ của camera công trường xử lý NGAY TRÊN MÁY PHÂN TÍCH đặt tại trụ sở 368; phần mềm chỉ nhận sự kiện (loại, giờ, vùng, số đếm, độ tin cậy) và ảnh minh chứng cắt nhỏ. Không nhận diện khuôn mặt, không gắn người với danh tính.',
    nguoiQuyetDinh: 'Cán bộ an toàn, chỉ huy trưởng xác nhận (tạo tồn tại, ghi suýt xảy ra, hoặc chỉ ghi nhận) hoặc báo sai; chưa xác nhận thì không vào chỉ số, không sinh tồn tại.',
    luuVet: 'Bảng CameraEvent và SafetyObservation (khóa nguồn là mã sự kiện, người xác nhận, kết quả, thời điểm); nhật ký truy cập mỗi lần mở ảnh minh chứng.',
  },
  {
    ma: 'CAMERA_VAO_VUNG_CAM',
    ten: 'Phát hiện người vào vùng cấm',
    phanHe: 'M24 — Camera công trường',
    mucDich: 'Cảnh báo người vào vùng cấm vẽ trên ảnh camera, gửi thông báo ngay tới người nhận cấu hình.',
    duLieuDauVao: 'Ảnh hoặc luồng phụ của camera công trường xử lý NGAY TRÊN MÁY PHÂN TÍCH đặt tại trụ sở 368; phần mềm chỉ nhận sự kiện (loại, giờ, vùng, số đếm, độ tin cậy) và ảnh minh chứng cắt nhỏ. Không nhận diện khuôn mặt, không gắn người với danh tính.',
    nguoiQuyetDinh: 'Cán bộ an toàn, chỉ huy trưởng xác nhận hoặc báo sai; thông báo chỉ có camera, vùng, giờ, số người.',
    luuVet: 'Bảng CameraEvent, SafetyObservation, ReminderNotification (thông báo ngay); nhật ký truy cập ảnh minh chứng.',
  },
];

/**
 * Thang mức rủi ro TỰ ĐÁNH GIÁ của 368 (nội bộ). Đây KHÔNG phải kết luận phân loại theo quy định pháp luật về AI — việc phân loại
 * theo luật do pháp chế 368 thực hiện và ghi ở ô ghi chú. CHUA-DOI-CHIEU.
 */
export const AI_RISK_LEVELS = ['CHUA_PHAN_LOAI', 'THAP', 'TRUNG_BINH', 'CAO'] as const;
export type AiRiskLevel = (typeof AI_RISK_LEVELS)[number];
export const AI_RISK_LABELS: Record<AiRiskLevel, string> = { CHUA_PHAN_LOAI: 'Chưa tự đánh giá', THAP: 'Thấp', TRUNG_BINH: 'Trung bình', CAO: 'Cao' };
export const AI_REGISTRY_LEGAL_STATUS = 'CHUA-DOI-CHIEU';

export function findAiFunction(code: string): AiFunction | null {
  return AI_FUNCTIONS.find((f) => f.ma === code) ?? null;
}

/** Điều còn thiếu trong phần 368 tự khai của một chức năng. Chỉ để nhắc; không chặn chức năng (không tự bật quy tắc chặn). */
export function registrationGaps(registration: { riskLevel: string; supervisorId: string | null } | null): string[] {
  const gaps: string[] = [];
  if (!registration || registration.riskLevel === 'CHUA_PHAN_LOAI') gaps.push('Chưa tự đánh giá mức rủi ro.');
  if (!registration?.supervisorId) gaps.push('Chưa ghi người giám sát chức năng.');
  return gaps;
}

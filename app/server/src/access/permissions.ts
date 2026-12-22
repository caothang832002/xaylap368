// IAM-01 (bản tối thiểu), docs/40 mục 5: ma trận quyền theo vai trò.
// Đây là dữ liệu cấu hình tập trung một chỗ; đổi quyền của một vai trò chỉ cần sửa bảng dưới.

import type { Role } from '../generated/prisma/enums.js';

export const PERMISSIONS = [
  'DU_AN_XEM', // xem dữ liệu dự án được giao
  'DU_AN_SUA', // lập, sửa dự án, gói thầu, hạng mục
  'DANH_MUC_SUA', // đơn vị, đối tác
  'HOP_DONG_SUA', // hợp đồng, phần hợp đồng, BOQ, phụ lục, liên danh, giao thầu
  'PHU_LUC_DUYET', // duyệt phụ lục (người lập không tự duyệt)
  'QUY_DINH_AP_DUNG_XAC_NHAN', // xác nhận quy định áp dụng (PL-13)
  'GIAO_THAU_VUOT_DUYET', // duyệt giao thầu vượt khối lượng (SUB-01)
  'TAM_UNG_SUA',
  'TAM_UNG_DUYET', // duyệt cấp tạm ứng
  'BAO_LANH_SUA',
  'NHAN_SU_SUA',
  'NHAN_SU_DANH_GIA', // ghi kết luận DAT / KHONG_DAT (PL-09)
  'QUY_TAC_PHAP_LY_SUA', // bộ quy tắc pháp lý (PL-50)
  'NGUOI_DUNG_QUAN_LY',
  'XEM_DON_GIA_GIAO_THAU', // che trường ở máy chủ (mục 5)
  'NHAT_KY_LAP', // M2: lập, sửa nháp nhật ký thi công của mình, gửi xác nhận
  'NHAT_KY_MAU_SUA', // M2, PL-01: cấu hình trường bắt buộc của mẫu nhật ký theo dự án
  'NHAT_KY_XAC_NHAN', // M2: xác nhận, từ chối nhật ký (người lập không tự xác nhận)
  'LENH_DUNG_SUA', // M2, PL-08: lập lệnh dừng thi công, ghi điều kiện và cho thi công lại
  'AI_CAU_HINH_SUA', // M2-4, PL-17: bật, tắt cho phép gửi dữ liệu của dự án ra dịch vụ AI ngoài (mặc định tắt)
  'NGHIEM_THU_LAP', // M3: lập yêu cầu nghiệm thu, lập và sửa biên bản nghiệm thu khi còn nháp
  'NGHIEM_THU_KY', // M3-2, PL-15: duyệt nội bộ, ký biên bản nghiệm thu theo vai trò của mình; trả lại
  'NGHIEM_THU_GHI_NHAN_KY_NGOAI', // M3-2, PL-16: ghi nhận chữ ký của bên ngoài (tư vấn giám sát, chủ đầu tư) theo tệp đính kèm
  'NGHIEM_THU_CAU_HINH_SUA', // M3-2, PL-15: cấu hình vai trò ký bắt buộc, bật tắt "nội bộ đạt trước" theo dự án
  'THANH_TOAN_LAP', // M4: lập, sửa kỳ thanh toán khi còn nháp; trình duyệt; gửi hồ sơ sau khi được duyệt
  'THANH_TOAN_DUYET', // M4-2: duyệt hoặc trả lại kỳ thanh toán (người lập không tự duyệt)
  'THANH_TOAN_CHOT', // M4-2: ghi giá trị được chấp nhận, chốt kỳ (ghi thu hồi tạm ứng, giữ lại thật vào sổ)
  'THANH_TOAN_HUY_CHOT', // M4-2: hủy chốt kỳ (quyền riêng, phải ghi lý do; hoàn lại sổ tạm ứng, giữ lại)
  'DONG_TIEN_XEM', // M5 (docs/44 mục 4): xem nghĩa vụ hóa đơn, hóa đơn, thu chi, công nợ. Chỉ huy trưởng KHÔNG có.
  'DONG_TIEN_SUA', // M5-1: lập, hủy hóa đơn; ghi thu chi; phân bổ
  'NGHIA_VU_HOA_DON_MIEN', // M5-1, PL-10: ghi miễn (có lý do) hoặc bỏ miễn một nghĩa vụ lập hóa đơn
  'LIEN_DANH_PHAN_BO_DUYET', // M5-2, CON-04 (docs/44 mục 4): duyệt phân bổ tiền thu hộ liên danh (người lập không tự duyệt)
  'KHO_XEM', // M9 (docs/45 mục 4): xem kho, tồn kho, sổ kho, phiếu kho của dự án (kho công ty: cần vai trò toàn công ty)
  'KHO_NHAP_XUAT', // M9-1: lập và ghi sổ phiếu nhập, xuất, hoàn, điều chuyển; lập phiếu kiểm kê, điều chỉnh
  'KHO_DIEU_CHINH_DUYET', // M9-1: duyệt ghi sổ phiếu kiểm kê, phiếu điều chỉnh (người lập không tự duyệt, IAM-02)
  'KHO_DANH_MUC_SUA', // M9-1: danh mục vật tư, lập và sửa kho
  'KHO_XEM_GIA', // M9 (docs/45 mục 4): xem và ghi đơn giá, giá trị tồn. Thủ kho KHÔNG có nếu không được cấp riêng.
  'KHO_DINH_MUC_SUA', // M9-2: nhập, sửa định mức vật tư theo dòng BOQ
  'KHO_VUOT_DINH_MUC_DUYET', // M9-2 (docs/45 mục 3): duyệt cho xuất vượt định mức mức 2; sửa ngưỡng cảnh báo của dự án
  'VAT_TU_DE_XUAT', // M9-3 (docs/45 mục 3, 4): lập, gửi đề xuất vật tư của công trường
  'VAT_TU_DE_XUAT_DUYET', // M9-3: duyệt hoặc từ chối đề xuất vật tư (người lập không tự duyệt)
  'DON_MUA_LAP', // M9-3: lập, sửa, trình duyệt, đóng, hủy đơn mua
  'DON_MUA_XEM', // M9-3: xem đơn mua (có giá mua). Thủ kho chỉ thấy số lượng chờ nhập, không có quyền này.
  'HOAN_UNG_LAP', // M32-15b (docs/67 mục 11 điểm 3): đội trưởng lập, trình, hủy đề nghị hoàn ứng gom các khoản mình tự quyết ở dự án
  'SO_DAU_KY_NHAP', // M32-16 (docs/66 mục 7): nhập, sửa số liệu đầu kỳ của dự án khi chuyển sang phần mềm (kế toán, kế toán trưởng)
  'SO_DAU_KY_DUYET', // M32-16: kế toán trưởng duyệt (khóa), mở khóa số liệu đầu kỳ; người nhập không tự duyệt
  'CONG_NO_NCC_XEM', // M9-4 (docs/45 mục 4): xem hóa đơn nhà cung cấp, đối chiếu ba chiều, tiền đã chi, công nợ nhà cung cấp
  'CONG_NO_NCC_SUA', // M9-4: nhập, hủy hóa đơn nhà cung cấp; ghi chi tiền cho nhà cung cấp; phân bổ
  'HOA_DON_NCC_DUYET_TRA', // M9-4 (docs/45 mục 3): duyệt trả hóa đơn nhà cung cấp đã khớp ba chiều (người nhập không tự duyệt)
  'DE_TRINH_LAP', // M10-1 (docs/46): lập, trình, trình lại đề trình hồ sơ; lập, hỏi lại, đóng phiếu hỏi đáp kỹ thuật
  'DE_TRINH_TRA_LOI', // M10-1: trả lời đề trình, hỏi đáp (hoặc ghi nhận hộ câu trả lời của tư vấn, chủ đầu tư khi chưa có tài khoản ngoài)
  'TON_TAI_MO', // M10-1: mở tồn tại hiện trường, sửa nội dung khi còn mở, hủy tồn tại mở nhầm
  'TON_TAI_SUA', // M10-1: báo đã sửa xong tồn tại (kèm ảnh sau sửa)
  'TON_TAI_DONG', // M10-1: kiểm tra và đóng tồn tại, hoặc trả lại vì sửa chưa đạt (người mở không tự đóng tồn tại chất lượng)
  'HO_SO_HOAN_THANH_SUA', // M6-1 (docs/46; PL-05): khởi tạo, sửa danh mục hồ sơ hoàn thành của dự án; ghi trạng thái từng mục; đính kèm tệp
  'HO_SO_VAT_LIEU_SUA', // M6-2 (docs/46; PL-06): lập, sửa, hủy hồ sơ lô vật liệu; đính kèm chứng từ xuất xứ, chất lượng, thí nghiệm, hợp quy
  'BAN_VE_SUA', // M6-2 (docs/46; PL-07): lập bản vẽ, thêm phiên bản (thiết kế, điều chỉnh, hoàn công), đính kèm tệp bản vẽ
  'BAN_VE_DUYET', // M6-2, PL-07: ghi nhận duyệt một phiên bản bản vẽ theo văn bản duyệt (người lập bản điều chỉnh, hoàn công không tự ghi nhận)
  'BAO_HIEM_SUA', // M7-1 (docs/46; PL-12): lập, sửa, gia hạn, kết thúc, hủy hợp đồng bảo hiểm của dự án
  'THIET_BI_SUA', // M7-1 (docs/46; PL-11): lập, sửa thiết bị của công trường; ghi kết quả kiểm định; ngừng dùng
  'BAO_HANH_SUA', // M7-1 (docs/46; PL-19): lập, sửa đợt bảo hành; ghi và đóng yêu cầu sửa chữa bảo hành
  'BAO_HANH_XAC_NHAN', // M7-1, PL-19: ghi nhận xác nhận hoàn thành bảo hành theo văn bản (người lập không tự ghi nhận)
  'NHAT_KY_TRUY_CAP_XEM', // M8-2 (docs/46 mục M8): tra nhật ký truy cập toàn công ty (đăng nhập, xem và xuất dữ liệu nhạy cảm, đổi quyền)
  'DU_LIEU_CA_NHAN_QUAN_LY', // M8-3 (docs/46 mục M8; PL-17): xem bảng kê dữ liệu cá nhân; xuất, xóa dữ liệu cá nhân theo yêu cầu của chủ thể (toàn công ty)
  'AI_SO_DANG_KY_SUA', // M8-3 (PL-18): ghi mức rủi ro tự đánh giá và người giám sát của từng chức năng AI; xem nhật ký AI mọi dự án (toàn công ty)
  'THAY_DOI_LAP', // M11-1 (docs/47 mục 5; PL-25, PL-27): lập, sửa nháp, trình duyệt, gửi, hủy thay đổi hợp đồng; ghi đã thông báo
  'THAY_DOI_LAP_NHAP', // M11-1 (docs/47 mục 5, 6.5): CHỈ lập và sửa nháp của mình loại phát sinh, gia hạn (chỉ huy trưởng từ công trường); không trình, không gửi
  'THAY_DOI_DUYET', // M11-1 (docs/47 mục 4.2): duyệt, trả lại một cấp nội bộ theo vai trò của cấp đó (người lập không tự duyệt, IAM-02)
  'THAY_DOI_GHI_KET_QUA', // M11-1 (docs/47 mục 4.1): ghi quyết định của bên giao thầu
  'THAY_DOI_CAU_HINH', // M11-1 (docs/47 mục 3): sửa cấu hình thay đổi hợp đồng (tiền tố số hiệu, hạn mức duyệt) — cần vai trò toàn công ty
  'TIEN_DO_SUA', // M12-1 (docs/48 mục 5): lập, sửa bản tiến độ, công việc, phụ thuộc, dòng khối lượng, ghi % tay, chụp baseline
  'TIEN_DO_DUYET', // M12-1 (docs/48 mục 5): duyệt baseline (người chụp không tự duyệt), đặt bản đang dùng, lưu trữ, ngày nghỉ riêng của dự án
  'CHI_PHI_CAU_HINH', // M12-1 (docs/48 mục 5): lịch làm việc và ngưỡng cảnh báo tiến độ; về sau khoản mục, ánh xạ nguồn, ngưỡng chi phí (M12-5) — cần vai trò toàn công ty
  'CHI_PHI_XEM', // M12-5 (docs/48 mục 4.8, 5): xem số tiền dự toán nội bộ, sổ chi phí, báo cáo dự toán – thực tế. Chỉ huy trưởng KHÔNG có.
  'CHI_PHI_DU_TOAN_SUA', // M12-5 (docs/48 mục 4.7): lập, nhập, điều chỉnh, trình duyệt, hủy dự toán nội bộ
  'CHI_PHI_DU_TOAN_DUYET', // M12-5 (docs/48 mục 4.7): duyệt, trả lại phiên bản dự toán (người lập không tự duyệt, IAM-02)
  'CHI_PHI_GHI', // M12-5 (docs/48 mục 4.5): ghi tay, đảo bút toán, nhập Excel sổ chi phí
  'CHAM_CONG_LAP', // M13-1 (docs/49 mục 5): lập, sửa nháp, gửi duyệt thẻ chấm công (đội trưởng chỉ tổ mình là tổ trưởng) — dùng từ M13-2
  'CHAM_CONG_DUYET', // M13-1 (docs/49 mục 5): duyệt, từ chối thẻ chấm công (người lập không tự duyệt) — dùng từ M13-2
  'CHAM_CONG_XEM', // M13-1 (docs/49 mục 5): xem thẻ, bảng công tháng của dự án, xuất Excel — dùng từ M13-2
  'NHAN_CONG_DANH_MUC_SUA', // M13-1 (docs/49 mục 5): tổ đội, công nhân; điều động tổ và người (M13-8)
  'DON_GIA_NOI_BO_XEM', // M13-1 (docs/49 mục 4.11, 5): xem và sửa đơn giá công, giờ máy, thuê; xem mọi số tiền của M13
  'MAY_SUA', // M13-1 (docs/49 mục 5): hồ sơ máy, định mức tiêu hao, bảo dưỡng, thuê máy, kiểm định của máy — dùng từ M13-4
  'MAY_BAO_HONG', // M13-1 (docs/49 mục 5): báo hỏng máy, ghi nhiên liệu đổ ngoài, ghi số đồng hồ — dùng từ M13-4
  'MAY_SUA_CHUA_XU_LY', // M13-1 (docs/49 mục 5): duyệt, giao, cập nhật, đóng lệnh sửa chữa và bảo dưỡng — dùng từ M13-5
  'DIEU_PHOI_SUA', // M13-1 (docs/49 mục 5): lập, xác nhận, kết thúc điều động máy (và tổ đội giữa dự án) — dùng từ M13-8
  'MAY_CAU_HINH', // M13-1 (docs/49 mục 5): cấu hình chamCong, mayThiCong, danh mục nghề, loại máy — cần vai trò toàn công ty
  'HAN_MUC_CAU_HINH', // M14-1 (docs/51 mục M14.5): lập, sửa bảng hạn mức duyệt nháp, trình duyệt bảng — cần vai trò toàn công ty
  'HAN_MUC_DUYET', // M14-1 (docs/51 mục M14.5): duyệt bảng hạn mức (người lập bảng không tự duyệt) — cần vai trò toàn công ty
  'UY_QUYEN_LAP', // M14-1 (docs/51 mục M14.5): lập, thu hồi ủy quyền duyệt của chính mình (chỉ phần quyền duyệt mình đang có)
  'KE_TOAN_ANH_XA', // M15-1 (docs/51 mục M15.5): sửa bảng ánh xạ sang mã bên kế toán, tài khoản mặc định theo loại chứng từ — vai trò toàn công ty
  'KE_TOAN_KET_NOI', // M15-1 (docs/51 mục M15.5): xem hộp thư đi chứng từ, kiểm lại; xuất, nhập kết quả, phát lại (M15-2)
  'KY_QUAN_TRI_KHOA', // M15-3 (docs/51 mục M15.4, M15.5; FIN-03): khóa tháng của kỳ quản trị — vai trò toàn công ty
  'KY_QUAN_TRI_MO', // M15-3 (docs/51 mục M15.5): mở lại tháng đã khóa, bắt buộc ghi lý do — vai trò toàn công ty
  'DOI_CHIEU_KE_TOAN', // M15-3 (docs/51 mục M15.4, M15.5): nhập tệp số dư công nợ từ kế toán, xem đối chiếu — vai trò toàn công ty
  // M16-1 (docs/51 mục M16.5): trạm trộn, chấm chuyến xe. Đơn giá chuyển nội bộ chỉ người có DON_GIA_NOI_BO_XEM thấy.
  'TRAM_TRON_XEM', // xem trạm, cấp phối, mẻ, vé, đối chiếu (không đơn giá chuyển nội bộ)
  'CAP_PHOI_SUA', // lập cấp phối, ghi căn cứ duyệt; đặt đơn giá chuyển nội bộ (kèm DON_GIA_NOI_BO_XEM)
  'TRAM_TRON_GHI', // ghi mẻ, nhập tệp trạm, lập vé giao, phiếu cân, xử lý mẻ cần xử lý, gom tiêu hao
  'TRAM_TRON_NHAN', // xác nhận khối lượng nhận, loại ở công trường (M16-2)
  'CHUYEN_XE_GHI', // ghi chuyến xe, phiếu cân ngoài trạm (M16-3)
  'CHUYEN_XE_XAC_NHAN', // xác nhận chuyến (người ghi không tự xác nhận), sửa địa điểm, tuyến, cự ly (M16-3)
  'UY_QUYEN_QUAN_LY', // M14-1 (docs/51 mục M14.5): lập hộ (có văn bản), thu hồi ủy quyền của người khác; xem mọi ủy quyền — cần vai trò toàn công ty
  // M17-1 (docs/51 mục M17.5; BID-01–04): đấu thầu và hồ sơ năng lực. Kho năng lực là danh mục toàn công ty: quyền có tác dụng khi vai
  // trò gán toàn công ty. DAU_THAU_*, GIA_DU_THAU_* dùng từ việc M17-2, M17-3.
  'NANG_LUC_XEM', // xem, lọc, xuất kho hồ sơ năng lực (tài chính năm: chỉ vai trò toàn công ty)
  'NANG_LUC_SUA', // lập, sửa công trình đã làm, chứng chỉ doanh nghiệp, báo cáo tài chính năm; cho phép dùng cho dự thầu
  'DAU_THAU_XEM', // xem cơ hội, hồ sơ nộp, kết quả (không giá dự thầu chi tiết)
  'DAU_THAU_SUA', // lập, sửa cơ hội, làm rõ, hồ sơ nộp, kết quả; trình quyết định tham gia
  'GIA_DU_THAU_SUA', // lập, sửa giá dự thầu, phương án, bảng giá; trình duyệt giá
  'GIA_DU_THAU_XEM', // xem giá dự thầu chi tiết (đơn giá, phân tích)
  'DAU_THAU_CHUYEN_DU_AN', // chuyển cơ hội trúng thành dự án
  // M26-4 (docs/58 mục C.4): lưu dự án thành mẫu, sửa mẫu, lưu trữ mẫu. Tạo dự án từ mẫu dùng DU_AN_SUA toàn công ty.
  'DU_AN_MAU_SUA',
  // M27-1 (docs/58 mục F.5): hồ sơ dự án. Mặc định chờ 368 chốt. Không cấp cho tài khoản ngoài và thủ kho.
  'HO_SO_DU_AN_SUA', // tải tài liệu, thêm phiên bản, thêm thư mục thường, đánh dấu đã thay thế
  'HO_SO_DU_AN_QUAN_LY', // đặt quyền thư mục, mở cho tài khoản ngoài, hủy tài liệu, bổ sung cây từ mẫu
  'HO_SO_MAU_SUA', // sửa cây mẫu hoSoDuAn.cayMau — chỉ có tác dụng khi vai trò gán toàn công ty
  // M20-1 (docs/53 mục 5): giao việc. Không cấp cho tài khoản ngoài. Phòng nhân sự chưa có vai trò (M19-1) nên
  // GIAO_VIEC_XEM_DON_VI và các quyền KPI, mẫu báo cáo của phòng nhân sự chỉ quản trị có sẵn; trưởng đơn vị xem theo headEmployeeId.
  'GIAO_VIEC', 'CUOC_HOP_LAP',
  'GIAO_VIEC_XEM_DON_VI',
  'GIAO_VIEC_XEM_TOAN_CONG_TY', 'CUOC_HOP_XEM_TOAN_CONG_TY',
  'VIEC_DINH_KY_SUA',
  // M30-1 (docs/63 mục 5): tạo, sửa, ngừng nhãn phạm vi đơn vị, dự án, công ty. Nhãn cá nhân ai có GIAO_VIEC cũng tạo được.
  'VIEC_NHAN_SUA',
  // M30-5 (docs/63 mục 5): cấu hình `khoiLuongViec` (ngưỡng quá tải, giờ mặc định). Quản trị, phòng nhân sự.
  'KHOI_LUONG_VIEC_CAU_HINH',
  // M30-6 (docs/63 mục 4.5, 5): chuyển giao hàng loạt việc của người khác trong đơn vị mình. Ban giám đốc (toàn công ty).
  // Trưởng đơn vị (OrgUnit.headEmployeeId, "gán theo người") chuyển được trong cây đơn vị mình làm trưởng, không cần quyền này.
  'GIAO_VIEC_CHUYEN_HANG_LOAT',
  'BAO_CAO_MAU_SUA',
  'BAO_CAO_XEM_TAT_CA',
  'KPI_CA_NHAN_XEM_TOAN_BO',
  'KPI_CA_NHAN_CAU_HINH',
  // M21-1 (docs/54 mục 5): sản lượng, hiệu quả kinh doanh, định mức hao phí nội bộ và năng suất.
  'SAN_LUONG_XEM', // xem giá trị sản lượng kế hoạch và thực hiện (theo đơn giá nhận thầu) trong phạm vi
  'SAN_LUONG_KE_HOACH_SUA', // lập, nhập, khởi tạo, điều chỉnh kế hoạch sản lượng dự án
  'SAN_LUONG_KE_HOACH_DUYET', // duyệt kế hoạch sản lượng dự án (người lập không tự duyệt); mục tiêu công ty (Ban giám đốc)
  'HIEU_QUA_XEM', // xem doanh thu, chi phí, lãi gộp, dự báo cuối, bản chốt. Chỉ huy trưởng và kế toán KHÔNG có.
  'HIEU_QUA_CHOT', // chốt, hủy chốt hiệu quả tháng; nhập cấu hình thuế của hợp đồng
  'NANG_SUAT_SUA', // loại công việc, gắn dòng BOQ, định mức hao phí nội bộ, kết thúc hạng mục, lập bộ số liệu tham khảo
  'NANG_SUAT_DUYET', // duyệt định mức hao phí nội bộ và bộ số liệu tham khảo (người lập không tự duyệt)
  'SAN_LUONG_CAU_HINH', // cấu hình sanLuong, hao hụt cho phép — cần vai trò toàn công ty
  // M18-1 (docs/51 mục M18.5): bộ chỉ tiêu KPI dự án và đơn vị. Trưởng đơn vị xem bộ của đơn vị mình theo headEmployeeId (không cần quyền).
  'KPI_XEM', // xem bộ chỉ tiêu trong phạm vi
  'KPI_LAP', // lập bộ chỉ tiêu, mẫu, chỉ tiêu nhập tay, nhập giá trị tay, chốt kỳ
  'KPI_DIEU_CHINH', // điều chỉnh giá trị có lý do (không với đối tượng mình thuộc)
  // M19-1 (docs/52 mục 5): nhân sự văn phòng và công trường. Hồ sơ là danh mục toàn công ty: quyền có tác dụng khi vai trò gán
  // toàn công ty. NHAN_SU_SUA, NHAN_SU_DANH_GIA của M1 giữ nghĩa cũ (nhân sự chủ chốt của dự án).
  'NHAN_SU_HO_SO_XEM', // xem hồ sơ nhân viên toàn công ty (không riêng tư, không lương)
  'NHAN_SU_HO_SO_SUA', // lập, sửa hồ sơ, tệp hồ sơ, chức danh của nhân viên; nối tài khoản, công nhân M13
  'NHAN_SU_RIENG_TU_XEM', // xem, sửa dữ liệu riêng tư (PL-17); xuất hồ sơ nhân sự
  'HOP_DONG_LD_SUA', // hợp đồng lao động và phụ lục (dùng từ M19-2)
  'DIEU_DONG_NHAN_VIEN', // điều động nhân viên (dùng từ M19-3)
  'CHAM_CONG_VP_LAP', // chấm công văn phòng (dùng từ M19-4)
  'CHAM_CONG_VP_DUYET', // chốt, mở lại bảng công tháng; ngày lễ, số ngày phép (dùng từ M19-4)
  'NGHI_PHEP_DUYET', // duyệt đơn nghỉ của người không có quản lý trực tiếp (dùng từ M19-4)
  'LUONG_XEM', // xem lương của người khác (dùng từ M19-2, M19-5)
  'LUONG_LAP', // lập kỳ lương; thấy 4 số cuối số tài khoản, số định danh để đối chiếu chuyển khoản
  'LUONG_CHOT', // chốt, hủy chốt kỳ lương; xuất danh sách chuyển khoản (dùng từ M19-5, M19-6)
  'NANG_LUC_DANH_GIA', // đánh giá năng lực có thực chứng (dùng từ M19-7)
  'DAO_TAO_SUA', // đào tạo (dùng từ M19-7)
  'NHAN_SU_CAU_HINH', // cấu hình nhanSu, luong, khung năng lực — cần vai trò toàn công ty
  // M31-10 (docs/64 mục 5): công cụ dụng cụ. M31-11: CONG_CU_XEM_GIA (giá trị ghi nhận, phân bổ tham khảo).
  // M31-1 (docs/64 mục 5): chất lượng thi công — kế hoạch kiểm tra – thử nghiệm (phiếu, thí nghiệm, NCR dùng từ M31-2, M31-3).
  'CHAT_LUONG_XEM', // xem kế hoạch, phiếu, thí nghiệm, NCR, hồ sơ chất lượng của dự án (không có tiền)
  'CHAT_LUONG_LAP', // lập phiếu kiểm tra chất lượng, mẫu thí nghiệm, nhập kết quả, mở NCR
  'CHAT_LUONG_KE_HOACH', // lập, sửa kế hoạch kiểm tra – thử nghiệm của dự án; ghi nhận hộ chấp thuận điểm dừng
  'CHAT_LUONG_KET_LUAN', // kết luận kết quả thí nghiệm, kiểm tra lại và đóng NCR
  'CHAT_LUONG_MAU', // mẫu kế hoạch, loại thí nghiệm, mẫu phiếu nhóm CHAT_LUONG, cấu hình chatLuong
  // M31-8 (docs/64 mục 4.6, 5): đánh giá nhà thầu phụ — quy chế nội bộ 368.
  'THAU_PHU_DANH_GIA', // lập, trình bản đánh giá thầu phụ của dự án
  'THAU_PHU_DANH_GIA_XEM', // xem bản đánh giá và điểm đối tác của mọi dự án
  'THAU_PHU_DANH_GIA_CAU_HINH', // cấu hình danhGiaThauPhu (tiêu chí, trọng số, quy đổi, xếp loại)
  'CONG_CU_XEM', // xem công cụ ở kho, dự án mình (đội trưởng chỉ xem đồ của tổ mình)
  'CONG_CU_CAP_PHAT', // lập phiếu cấp phát, thu hồi, điều chuyển, biên bản hỏng – mất, kiểm kê
  'CONG_CU_KIEM_KE_DUYET', // duyệt kiểm kê, xác nhận biên bản hỏng – mất (dùng từ M31-11)
  'CONG_CU_DANH_MUC', // danh mục loại công cụ, nhập đầu kỳ, thanh lý, hiệu chuẩn, cấu hình congCu
  'CONG_CU_XEM_GIA', // M31-11: xem giá trị ghi nhận và phân bổ tham khảo công cụ (người khác nhận null)
  // M29-1 (docs/62 mục 5): liên lạc nội bộ. Mặc định chờ 368 chốt. Không cấp cho tài khoản ngoài.
  'LIEN_LAC_DUNG', // nhắn tin 1–1, tham gia nhóm, gửi tệp, vị trí, thu hồi tin của mình
  'LIEN_LAC_NHOM_TAO', // tạo nhóm, tạo cuộc trò chuyện gắn đối tượng (đối tượng: việc M29-2)
  'LIEN_LAC_GOI', // gọi thoại, video, họp nhanh — khi đã cấu hình máy chủ gọi (việc M29-9)
  'LIEN_LAC_GHI_AM', // bật, dừng ghi âm – ghi hình (việc M29-11, khi công ty cho phép)
  'LIEN_LAC_CAU_HINH', // cấu hình lienLac — cần vai trò toàn công ty
  // M30-8 (docs/63 mục 5, 6.6): cấu hình cuocHop — cần vai trò toàn công ty. Chỉ quản trị.
  'LICH_CAU_HINH',
  // M24-1 (docs/57 mục 5): phân tích camera công trường. Máy phân tích không phải người dùng, không có quyền ở đây.
  'CAMERA_CAU_HINH', // máy phân tích, camera, thời kỳ dự án, vùng, lịch chụp, ngưỡng, thời hạn lưu — cần vai trò toàn công ty
  'CAMERA_XEM', // xem trạng thái camera, ảnh tiến độ, số đếm, đối chiếu của dự án
  'CAMERA_ANH_XEM', // mở ảnh minh chứng cảnh báo an toàn và ảnh có người, mỗi lần mở có nhật ký truy cập nhóm ANH_CAMERA. M24-5 (docs/57 mục 5; PL-17): mặc định cán bộ an toàn, chỉ huy trưởng, giám đốc dự án, ban giám đốc.
  'CAMERA_DOI_CHIEU_XU_LY', // giải thích, bỏ qua dòng đối chiếu (dùng từ M24-4)
  // M25-3 (docs/58 mục B.5, B.6): lập, sửa, bỏ bảng ghép dòng BOQ giao thầu ↔ nhận thầu kèm hệ số quy đổi (mặc định phòng hợp đồng, giám đốc dự án).
  'GHEP_GIAO_NHAN_SUA',
  // M9-9 (docs/58 mục E.4): yêu cầu báo giá, nhập báo giá hộ (mặc định phòng vật tư); chọn báo giá tạo đơn mua nháp (mặc định phòng vật tư, giám đốc dự án).
  'BAO_GIA_LAP',
  'BAO_GIA_CHON',
  // M9-10 (docs/58 mục E.4): lập biên bản kiểm nhận (mặc định thủ kho, kỹ thuật hiện trường, chỉ huy trưởng); đánh giá nhà cung cấp (mặc định phòng vật tư, chỉ huy trưởng, giám đốc dự án).
  'KIEM_NHAN_LAP',
  'NCC_DANH_GIA',
  // M22-1 (docs/55 mục 5): trung tâm điều hành, trợ lý hỏi đáp, quản trị AI, đọc phiếu. Không cấp cho tài khoản ngoài. Mặc định chờ 368 chốt (mục 9).
  'DIEU_HANH_XEM', // mở trung tâm điều hành (việc cần xử lý, dự báo) trong phạm vi; nhận bản tin sáng
  'TRO_LY_HOI', // dùng trợ lý hỏi đáp (trả lời theo quyền của chính người hỏi)
  'AI_QUAN_TRI', // câu hỏi mẫu, thứ tự ưu tiên việc, cấu hình troLyAi, docPhieu, anhHienTruong; vết hỏi đáp; sổ AI
  // M23-1 (docs/56 mục 5): an toàn lao động và vệ sinh môi trường. Mặc định theo bảng của đặc tả, chờ 368 chốt (mục 9).
  'AN_TOAN_XEM', // xem tài liệu, họp, phân tích, giấy phép, kiểm tra, sự cố (không chi tiết nhạy cảm), chỉ số của dự án
  'AN_TOAN_TAI_LIEU_SUA', // lập, sửa, duyệt tài liệu an toàn; ghi nhận chấp thuận bên ngoài
  'HOP_AN_TOAN_LAP', // lập, ghi, đính chính buổi họp đầu ca (M23-2)
  'PHAN_TICH_RUI_RO_LAP', // lập, gửi phân tích rủi ro; đề nghị giấy phép (M23-3)
  'PHAN_TICH_RUI_RO_DUYET', // duyệt, trả lại phân tích rủi ro — không tự duyệt bản mình lập (M23-3)
  'GIAY_PHEP_CAP', // cấp, từ chối, tạm dừng, mở lại, gia hạn, đóng giấy phép (M23-3)
  'KIEM_TRA_AN_TOAN_LAP', // lập, gửi phiếu kiểm tra; ghi chất thải, quan trắc (M23-4)
  'SU_CO_BAO', // báo sự cố, suýt xảy ra (M23-5)
  'SU_CO_XU_LY', // tiếp nhận, phân loại, điều tra, kết luận, đóng sự cố; thấy tên người báo ẩn danh (M23-5)
  'SU_CO_NHAY_CAM_XEM', // đọc chi tiết thương tích, số ngày nghỉ — có nhật ký truy cập (M23-5)
  'HUAN_LUYEN_AT_SUA', // yêu cầu huấn luyện, hồ sơ an toàn người lao động, thẻ an toàn, thu hồi QR (M23-6)
  'AN_TOAN_CAU_HINH', // cấu hình anToan, thư viện chủ đề, mối nguy, loại việc nguy hiểm, mẫu danh mục — cần vai trò toàn công ty
  'DOC_PHIEU', // gửi ảnh phiếu để đọc, kiểm, tạo phiếu nhập nháp hoặc hóa đơn nháp (tạo nháp còn cần quyền của M9)
  // M28-1 (docs/61 mục 5): kho hồ sơ toàn công ty và văn thư. Mặc định do luồng B đặt, chờ 368 chốt (docs/61 mục 9).
  'KHO_HO_SO_XEM', // xem kho phạm vi công ty (và đơn vị nếu là vai trò toàn công ty) — ba lớp quyền docs/61 mục 4.9
  'KHO_HO_SO_SUA', // tải lên, thư mục mới, phiên bản, nhãn, mô tả trước ban hành ở phạm vi công ty, đơn vị mình
  'KHO_HO_SO_BAN_HANH', // ban hành, khóa tài liệu; đánh dấu thay thế (dùng từ M28-2)
  'KHO_HO_SO_XEM_HAN_CHE', // xem tài liệu độ mật nội bộ HAN_CHE trong phạm vi được xem
  'KHO_HO_SO_QUAN_LY', // quyền thư mục, chỉ định người xem, chuyển khác phạm vi, sửa mô tả sau ban hành, giữ hồ sơ, hủy tệp
  'KHO_HO_SO_CAU_HINH', // cây mẫu, loại hồ sơ, nhóm thời hạn lưu, cấu hình khoHoSo — cần vai trò toàn công ty
  'KHO_HO_SO_CHIA_SE', // chia sẻ tài liệu BINH_THUONG cho tài khoản ngoài của dự án (dùng từ M28-8)
  'VAN_THU_SO', // lập, cấu hình sổ; vào sổ đến; cấp số, phát hành; chuyển xử lý (dùng từ M28-3)
  'VAN_THU_CHI_DAO', // ý kiến chỉ đạo, giao xử lý, lưu tham khảo (dùng từ M28-4)
  'VAN_THU_SOAN', // lập văn bản đi, nội bộ ở trạng thái nháp, trình duyệt (dùng từ M28-4)
  'BAN_VE_THEO_DOI_SUA', // sửa danh sách người theo dõi bản vẽ của dự án, nhắc xác nhận (docs/61 mục 3.6)
  // SX-5 (docs/73): lập album ảnh theo đợt, chia sẻ có hạn cho chủ đầu tư, tư vấn giám sát của dự án, xem lượt xem. Người có KHO_HO_SO_CHIA_SE
  // cũng làm được (cùng loại việc đưa hồ sơ ra ngoài). Mặc định: chỉ huy trưởng; chờ 368 chốt.
  'ALBUM_ANH_CHIA_SE',
  // M32-5 (docs/67 mục 5): xem trước, nạp bộ cấu hình mẫu; sửa quy ước mã công trình — cần vai trò toàn công ty. Mặc định chỉ Quản trị.
  'CAU_HINH_MAU_NAP',
  // M33-1 (docs/68 mục 5): đọc mọi phiếu góp ý, trả lời, ghi chú nội bộ, đổi trạng thái — cần vai trò toàn công ty. Mặc định chỉ Quản trị.
  'GOP_Y_XU_LY',
  // SX-3 (docs/73): biên bản bàn giao dở dang giữa tổ đội, thầu phụ — lập, sửa nháp, trình, hủy; ghi nhận xác nhận của một bên, trả lại;
  // sửa cấu hình mẫu biên bản (toàn công ty).
  'BAN_GIAO_DO_DANG_LAP',
  'BAN_GIAO_DO_DANG_XAC_NHAN',
  'BAN_GIAO_DO_DANG_CAU_HINH',
  // SX-7 (docs/73): lập, sửa định nghĩa biểu mẫu và sổ theo dõi nội bộ (trường, bắt buộc, vai trò được nhập) — toàn công ty.
  'BIEU_MAU_NOI_BO_CAU_HINH',
  // SX-12 (docs/73): xem kho tệp đang dùng (thư mục hay kho S3 tại máy chủ của khách), thử kết nối — toàn công ty. Mặc định chỉ Quản trị.
  'LUU_TEP_CAU_HINH',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** M32-3 (docs/67 mục 3.2): bốn vai trò mới — quyền suy ra từ vai trò sẵn có (mục 4.2 điểm 7, mục 11 điểm 6), khai sau bảng gốc. */
type DerivedRole = 'PHO_GIAM_DOC_KHU_VUC' | 'PHO_GIAM_DOC_THUONG_TRUC' | 'BAN_DIEU_HANH_KV' | 'PHONG_TONG_HOP';

const BASE_ROLE_PERMISSIONS: Record<Exclude<Role, DerivedRole>, readonly Permission[]> = {
  QUAN_TRI: PERMISSIONS,
  PHONG_HOP_DONG: [/* M31-8 (docs/64 mục 5) */ 'THAU_PHU_DANH_GIA_XEM', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 
    'DU_AN_XEM',
    'DU_AN_SUA',
    // M26-4 (docs/58 mục C.4): phòng hợp đồng lưu, sửa, lưu trữ mẫu. Tạo dự án từ mẫu nhờ DU_AN_SUA toàn công ty.
    'DU_AN_MAU_SUA',
    // M27-1 (docs/58 mục F.5): phòng hợp đồng tải hồ sơ và quản lý thư mục, mở cho tài khoản ngoài. Mặc định, chờ 368 chốt.
    'HO_SO_DU_AN_SUA',
    'HO_SO_DU_AN_QUAN_LY',
    'DANH_MUC_SUA',
    'HOP_DONG_SUA',
    'NHAN_SU_SUA',
    'XEM_DON_GIA_GIAO_THAU',
    'THANH_TOAN_LAP', // M4 (docs/43 mục 4): phòng hợp đồng lập kỳ thanh toán. Vai trò "kỹ thuật thanh toán" riêng chưa có.
    'KHO_DINH_MUC_SUA', // M9-2: định mức lấy từ dự toán của hợp đồng
    // M7-1 (docs/46): phòng hợp đồng theo dõi bảo hiểm và bảo hành theo hợp đồng. Mặc định do phiên tự động đặt, chờ 368 chốt.
    'BAO_HIEM_SUA',
    'BAO_HANH_SUA',
    // M11-1 (docs/47 mục 5): phòng hợp đồng lập, trình, gửi thay đổi và ghi quyết định của bên giao thầu. Mặc định, chờ 368 chốt.
    'THAY_DOI_LAP',
    'THAY_DOI_GHI_KET_QUA',
    'CHI_PHI_DU_TOAN_SUA', // M12-5 (docs/48 mục 5): phòng hợp đồng lập dự toán nội bộ. Mặc định, chờ 368 chốt.
    // M17-1 (docs/51 mục M17.5): phòng hợp đồng xem kho năng lực, cơ hội dự thầu; chuyển gói trúng thành dự án.
    'NANG_LUC_XEM',
    'DAU_THAU_XEM',
    'DAU_THAU_CHUYEN_DU_AN',
    'GIAO_VIEC', 'CUOC_HOP_LAP', // M20-1 (docs/53 mục 5): mọi vai trò nội bộ giao được việc
    // M21-1 (docs/54 mục 5): phòng hợp đồng xem sản lượng; sửa danh mục loại công việc, gắn dòng BOQ, định mức hao phí nội bộ.
    'SAN_LUONG_XEM',
    'NANG_SUAT_SUA',
    // M25-3 (docs/58 mục B.5, B.6): phòng hợp đồng sửa bảng ghép nhận – giao.
    'GHEP_GIAO_NHAN_SUA',
    // M29-1 (docs/62 mục 5): mọi vai trò nội bộ nhắn tin, tạo nhóm, gọi. Mặc định, chờ 368 chốt.
    'LIEN_LAC_DUNG',
    'LIEN_LAC_NHOM_TAO',
    'LIEN_LAC_GOI',
    'TRO_LY_HOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'KHO_HO_SO_BAN_HANH', 'KHO_HO_SO_CHIA_SE', // M22-1 (docs/55 mục 5)
  ],
  // M19-1 (docs/52 mục 5; docs/53 mục 5): phòng nhân sự. Gán toàn công ty. Không có DU_AN_XEM (giống phòng kế hoạch). Mặc định, chờ 368 chốt.
  PHONG_NHAN_SU: [/* M23-1 (docs/56 mục 5) */ 'SU_CO_NHAY_CAM_XEM', 'HUAN_LUYEN_AT_SUA', 
    'NHAN_SU_HO_SO_XEM',
    'NHAN_SU_HO_SO_SUA',
    'NHAN_SU_RIENG_TU_XEM',
    'HOP_DONG_LD_SUA',
    'DIEU_DONG_NHAN_VIEN',
    'CHAM_CONG_VP_LAP',
    'CHAM_CONG_VP_DUYET',
    'NGHI_PHEP_DUYET',
    'KHOI_LUONG_VIEC_CAU_HINH', // M30-5 (docs/63 mục 5): cấu hình khoiLuongViec
    'LUONG_XEM',
    'NANG_LUC_DANH_GIA',
    'DAO_TAO_SUA',
    'NHAN_SU_CAU_HINH',
    'GIAO_VIEC', 'CUOC_HOP_LAP',
    'GIAO_VIEC_XEM_DON_VI',
    'BAO_CAO_MAU_SUA',
    'KPI_CA_NHAN_XEM_TOAN_BO',
    'KPI_CA_NHAN_CAU_HINH',
    'LIEN_LAC_DUNG',
    'LIEN_LAC_NHOM_TAO',
    'LIEN_LAC_GOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'
  ],
  // M9 (docs/45 mục 4): thủ kho nhập, xuất, kiểm kê kho mình (kho của dự án được giao); không thấy giá mua.
  // M31-10 (docs/64 mục 5): thủ kho xem và cấp phát, thu hồi, điều chuyển công cụ.
  THU_KHO: [/* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_DOI_CHIEU_XU_LY', 'KHO_XEM', 'KHO_NHAP_XUAT', 'KIEM_NHAN_LAP', 'MAY_BAO_HONG', 'CHUYEN_XE_GHI', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'DOC_PHIEU' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM'], // M13-1 (docs/49 mục 5): thủ kho báo hỏng máy, ghi nhiên liệu, số đồng hồ. M20-1: giao việc. M29-1: nhắn tin. M9-10: lập biên bản kiểm nhận.
  // M9 (docs/45 mục 4): phòng vật tư quản lý danh mục, kho, giá; duyệt kiểm kê, điều chỉnh. Đơn mua: việc M9-3.
  // M31-10 (docs/64 mục 5): phòng vật tư xem công cụ, quản lý danh mục loại công cụ và cấu hình congCu.
  PHONG_VAT_TU: [/* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'DU_AN_XEM', 'KHO_XEM', 'KHO_DANH_MUC_SUA', 'KHO_XEM_GIA', 'KHO_DIEU_CHINH_DUYET', 'KHO_DINH_MUC_SUA', 'DON_MUA_LAP', 'DON_MUA_XEM', 'BAO_GIA_LAP', 'BAO_GIA_CHON', 'NCC_DANH_GIA', 'CONG_NO_NCC_XEM', 'HO_SO_VAT_LIEU_SUA', 'THIET_BI_SUA', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'CONG_CU_XEM', 'CONG_CU_DANH_MUC', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'DOC_PHIEU' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'],
  // M4-2 (docs/43 mục 4): kế toán chốt kỳ, ghi giá trị được chấp nhận; hủy chốt là quyền riêng của kế toán trưởng.
  // M5 (docs/44 mục 4): kế toán lập hóa đơn, ghi thu chi, phân bổ; miễn nghĩa vụ lập hóa đơn là quyền riêng của kế toán trưởng.
  // M9-4 (docs/45 mục 4): kế toán nhập hóa đơn nhà cung cấp, ghi chi; duyệt trả là quyền của kế toán trưởng (mặc định, chờ 368 chốt).
  KE_TOAN: [/* M32-16 */ 'SO_DAU_KY_NHAP', /* M31-11 (docs/64 mục 5) */ 'CONG_CU_XEM_GIA', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'DU_AN_XEM', 'TAM_UNG_SUA', 'BAO_LANH_SUA', 'XEM_DON_GIA_GIAO_THAU', 'THANH_TOAN_CHOT', 'DONG_TIEN_XEM', 'DONG_TIEN_SUA', 'KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA', 'BAO_HIEM_SUA', 'CHI_PHI_XEM', 'CHI_PHI_GHI', 'CHAM_CONG_XEM', 'DON_GIA_NOI_BO_XEM', 'KE_TOAN_ANH_XA', 'KE_TOAN_KET_NOI', 'DOI_CHIEU_KE_TOAN', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'SAN_LUONG_XEM', 'LUONG_XEM', 'LUONG_LAP', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'DOC_PHIEU' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'], // M27-1: tải hồ sơ dự án. M19-1 (docs/52 mục 5): kế toán lương xem, lập lương. M15-3: đối chiếu công nợ. M15-1 (docs/51 mục M15.5): ánh xạ, hộp thư đi chứng từ kế toán. M12-5 (docs/48 mục 5): kế toán xem chi phí, ghi sổ chi phí; M13-1 (docs/49 mục 5): xem chấm công, đơn giá nội bộ. M20-1: giao việc. M29-1: nhắn tin.
  KE_TOAN_TRUONG: [/* M32-16 */ 'SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET', /* M31-11 (docs/64 mục 5) */ 'CONG_CU_XEM_GIA', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'DU_AN_XEM', 'TAM_UNG_SUA', 'TAM_UNG_DUYET', 'BAO_LANH_SUA', 'XEM_DON_GIA_GIAO_THAU', 'THANH_TOAN_CHOT', 'THANH_TOAN_HUY_CHOT', 'DONG_TIEN_XEM', 'DONG_TIEN_SUA', 'NGHIA_VU_HOA_DON_MIEN', 'LIEN_DANH_PHAN_BO_DUYET', 'KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA', 'HOA_DON_NCC_DUYET_TRA', 'BAO_HIEM_SUA', 'CHI_PHI_XEM', 'CHI_PHI_GHI', 'CHAM_CONG_XEM', 'DON_GIA_NOI_BO_XEM', 'UY_QUYEN_LAP', 'KE_TOAN_ANH_XA', 'KE_TOAN_KET_NOI', 'KY_QUAN_TRI_KHOA', 'KY_QUAN_TRI_MO', 'DOI_CHIEU_KE_TOAN', 'CAP_PHOI_SUA', 'GIA_DU_THAU_XEM', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'SAN_LUONG_XEM', 'HIEU_QUA_XEM', 'HIEU_QUA_CHOT', 'NHAN_SU_HO_SO_XEM', 'LUONG_XEM', 'LUONG_CHOT', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'DIEU_HANH_XEM', 'TRO_LY_HOI' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'KHO_HO_SO_XEM_HAN_CHE'], // M27-1: tải hồ sơ dự án. M19-1 (docs/52 mục 5): xem hồ sơ, lương; chốt lương. M15-3 (docs/51 mục M15.5): khóa, mở lại kỳ quản trị; đối chiếu công nợ. M15-1: ánh xạ, hộp thư đi chứng từ kế toán. M14-1: kế toán trưởng duyệt trả hóa đơn nhà cung cấp nên được ủy quyền duyệt M17-1 (docs/51 mục M17.5): kế toán trưởng xem giá dự thầu chi tiết. M20-1: giao việc. M29-1: nhắn tin.
  // M21-1 (docs/54 mục 5): kế toán xem sản lượng; mặc định KHÔNG có HIEU_QUA_XEM.
  GIAM_DOC_DU_AN: [/* SX-3 (docs/73) */ 'BAN_GIAO_DO_DANG_LAP', 'BAN_GIAO_DO_DANG_XAC_NHAN', /* M31-8 (docs/64 mục 5) */ 'THAU_PHU_DANH_GIA', 'THAU_PHU_DANH_GIA_XEM', /* M31-11 (docs/64 mục 5) */ 'CONG_CU_XEM_GIA', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', 'CHAT_LUONG_KE_HOACH', 'CHAT_LUONG_KET_LUAN', 'CHAT_LUONG_MAU', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'PHAN_TICH_RUI_RO_DUYET', 'SU_CO_XU_LY', 
    'DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_ANH_XEM' /* M24-5 */,
    // M26-4 (docs/58 mục C.4): giám đốc dự án lưu dự án của mình thành mẫu, sửa và lưu trữ mẫu. Không có DU_AN_SUA nên không tạo được dự án từ mẫu.
    'DU_AN_MAU_SUA',
    // M27-1 (docs/58 mục F.5): giám đốc dự án tải hồ sơ, quản lý thư mục và mở cho tài khoản ngoài. Mặc định, chờ 368 chốt.
    'HO_SO_DU_AN_SUA',
    'HO_SO_DU_AN_QUAN_LY',
    'PHU_LUC_DUYET',
    'QUY_DINH_AP_DUNG_XAC_NHAN',
    'GIAO_THAU_VUOT_DUYET',
    'TAM_UNG_DUYET',
    'NHAN_SU_DANH_GIA',
    'XEM_DON_GIA_GIAO_THAU',
    'NHAT_KY_MAU_SUA',
    'AI_CAU_HINH_SUA',
    'NGHIEM_THU_GHI_NHAN_KY_NGOAI',
    'NGHIEM_THU_CAU_HINH_SUA',
    'THANH_TOAN_DUYET', // M4-2 (docs/43 mục 4): giám đốc dự án duyệt kỳ thanh toán
    'DONG_TIEN_XEM', // M5 (docs/44 mục 4): giám đốc dự án, ban giám đốc xem
    'KHO_XEM', // M9: xem tồn, sổ kho, giá; duyệt kiểm kê và điều chỉnh
    'KHO_XEM_GIA',
    'KHO_DIEU_CHINH_DUYET',
    'KHO_VUOT_DINH_MUC_DUYET', // M9-2 (docs/45 mục 3): giám đốc dự án duyệt xuất vượt định mức mức 2
    'VAT_TU_DE_XUAT_DUYET', // M9-3 (docs/45 mục 3): giám đốc dự án duyệt đề xuất vật tư
    'DON_MUA_XEM',
    'BAO_GIA_CHON', // M9-9 (docs/58 mục E.4): giám đốc dự án chọn báo giá (người chọn không duyệt được đơn mua sinh ra)
    'NCC_DANH_GIA', // M9-10 (docs/58 mục E.4): giám đốc dự án đánh giá nhà cung cấp
    'CONG_NO_NCC_XEM', // M9-4: xem hóa đơn và công nợ nhà cung cấp của dự án
    // M10-1 (docs/46): giám đốc dự án ghi nhận trả lời đề trình, hỏi đáp; mở, kiểm tra và đóng tồn tại. Mặc định do phiên tự động đặt, chờ 368 chốt.
    'DE_TRINH_TRA_LOI',
    'TON_TAI_MO',
    'TON_TAI_DONG',
    'HO_SO_HOAN_THANH_SUA', // M6-1 (docs/46): mặc định do phiên tự động đặt, chờ 368 chốt
    'BAN_VE_DUYET', // M6-2 (PL-07): giám đốc dự án ghi nhận duyệt bản vẽ theo văn bản duyệt (mặc định, chờ 368 chốt)
    'BAO_HANH_XAC_NHAN', // M7-1 (PL-19): giám đốc dự án ghi nhận xác nhận hoàn thành bảo hành (mặc định, chờ 368 chốt)
    // M11-1 (docs/47 mục 4.2, 5): giám đốc dự án duyệt cấp 1 thay đổi hợp đồng; sửa mục cấu hình của hợp đồng (việc M11-3, M11-4).
    'THAY_DOI_DUYET',
    'THAY_DOI_CAU_HINH',
    // M12-1 (docs/48 mục 5): giám đốc dự án lập, sửa tiến độ; duyệt baseline và đặt bản đang dùng. Mặc định, chờ 368 chốt.
    'TIEN_DO_SUA',
    'TIEN_DO_DUYET',
    // M12-5 (docs/48 mục 5): giám đốc dự án xem chi phí, lập và duyệt dự toán nội bộ (không tự duyệt bản mình lập). Mặc định, chờ 368 chốt.
    'CHI_PHI_XEM',
    'CHI_PHI_DU_TOAN_SUA',
    'CHI_PHI_DU_TOAN_DUYET',
    // M13-1 (docs/49 mục 5): giám đốc dự án duyệt thẻ chấm công, sửa danh mục nhân công, xem và sửa đơn giá nội bộ. Mặc định, chờ 368 chốt.
    'CHAM_CONG_DUYET',
    'CHAM_CONG_XEM',
    'NHAN_CONG_DANH_MUC_SUA',
    'DON_GIA_NOI_BO_XEM',
    'UY_QUYEN_LAP', // M14-1 (docs/51 mục M14.5): người có quyền duyệt lập, thu hồi ủy quyền của mình
    'TRAM_TRON_XEM', // M16-1 (docs/51 mục M16.5): xem trạm trộn (vé của dự án mình — M16-2)
    'GIAO_VIEC', 'CUOC_HOP_LAP', // M20-1 (docs/53 mục 5)
    'VIEC_DINH_KY_SUA', // M20-1: giám đốc dự án lập mẫu việc định kỳ (dùng từ M20-2)
    'VIEC_NHAN_SUA', // M30-1 (docs/63 mục 5): nhãn việc của dự án mình
    // M21-1 (docs/54 mục 5): giám đốc dự án xem/lập/duyệt kế hoạch sản lượng, xem hiệu quả, duyệt định mức hao phí và bộ tham khảo.
    'SAN_LUONG_XEM',
    'SAN_LUONG_KE_HOACH_SUA',
    'SAN_LUONG_KE_HOACH_DUYET',
    'HIEU_QUA_XEM',
    'NANG_SUAT_DUYET',
    'KPI_XEM', // M18-1 (docs/51 mục M18.5): xem bộ chỉ tiêu dự án mình
    // M19-1 (docs/52 mục 5): xem hồ sơ nhân viên toàn công ty (khi gán toàn công ty); điều động về dự án mình (M19-3).
    'NHAN_SU_HO_SO_XEM',
    'DIEU_DONG_NHAN_VIEN',
    // M25-3 (docs/58 mục B.5, B.6): giám đốc dự án sửa bảng ghép nhận – giao.
    'GHEP_GIAO_NHAN_SUA',
    // M29-1 (docs/62 mục 5): giám đốc dự án nhắn tin và được bật ghi âm khi công ty cho phép.
    'LIEN_LAC_DUNG',
    'LIEN_LAC_NHOM_TAO',
    'LIEN_LAC_GOI',
    'LIEN_LAC_GHI_AM',
    'DIEU_HANH_XEM', 'TRO_LY_HOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'KHO_HO_SO_BAN_HANH', 'KHO_HO_SO_CHIA_SE', 'VAN_THU_CHI_DAO', 'BAN_VE_THEO_DOI_SUA', // M22-1 (docs/55 mục 5)
  ],
  // M8-2: ban giám đốc tra được nhật ký truy cập (mặc định do phiên tự động đặt, chờ 368 chốt); quản trị có sẵn mọi quyền.
  BAN_GIAM_DOC: [/* SX-7 (docs/73) */ 'BIEU_MAU_NOI_BO_CAU_HINH', /* SX-3 (docs/73) */ 'BAN_GIAO_DO_DANG_CAU_HINH', /* M31-8 (docs/64 mục 5) */ 'THAU_PHU_DANH_GIA_XEM', 'THAU_PHU_DANH_GIA_CAU_HINH', /* M31-11 (docs/64 mục 5) */ 'CONG_CU_XEM_GIA', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', 'CHAT_LUONG_MAU', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'SU_CO_NHAY_CAM_XEM', 'DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_ANH_XEM' /* M24-5 */, 'XEM_DON_GIA_GIAO_THAU', 'DONG_TIEN_XEM', 'KHO_XEM', 'KHO_XEM_GIA', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'NHAT_KY_TRUY_CAP_XEM', 'THAY_DOI_DUYET', 'CHI_PHI_XEM', 'CHI_PHI_DU_TOAN_DUYET', 'CHAM_CONG_XEM', 'DON_GIA_NOI_BO_XEM', 'DIEU_PHOI_SUA', 'HAN_MUC_DUYET', 'UY_QUYEN_LAP', 'UY_QUYEN_QUAN_LY', 'KY_QUAN_TRI_MO', 'TRAM_TRON_XEM', 'NANG_LUC_XEM', 'DAU_THAU_XEM', 'GIA_DU_THAU_XEM', 'DAU_THAU_CHUYEN_DU_AN', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'GIAO_VIEC_XEM_TOAN_CONG_TY', 'CUOC_HOP_XEM_TOAN_CONG_TY', 'GIAO_VIEC_CHUYEN_HANG_LOAT' /* M30-6 */, 'VIEC_DINH_KY_SUA', 'VIEC_NHAN_SUA', 'BAO_CAO_MAU_SUA', 'BAO_CAO_XEM_TAT_CA', 'KPI_CA_NHAN_XEM_TOAN_BO', 'SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_DUYET', 'HIEU_QUA_XEM', 'NANG_SUAT_DUYET', 'KPI_XEM', 'KPI_LAP', 'KPI_DIEU_CHINH', 'NHAN_SU_HO_SO_XEM', 'DIEU_DONG_NHAN_VIEN', 'NGHI_PHEP_DUYET', 'LUONG_XEM', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'LIEN_LAC_GHI_AM', 'DIEU_HANH_XEM', 'TRO_LY_HOI' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'KHO_HO_SO_BAN_HANH', 'KHO_HO_SO_XEM_HAN_CHE', 'VAN_THU_CHI_DAO'], // M27-1: tải hồ sơ dự án. M19-1 (docs/52 mục 5): hồ sơ, điều động, đơn nghỉ, xem lương. M17-1 (docs/51 mục M17.5): xem kho năng lực, cơ hội, giá dự thầu chi tiết; chuyển gói trúng thành dự án. // M15-3 (docs/51 mục M15.5): ban giám đốc mở lại kỳ quản trị. M14-1 (docs/51 mục M14.5): ban giám đốc duyệt bảng hạn mức, quản lý ủy quyền. M13-1 (docs/49 mục 5): xem chấm công, đơn giá nội bộ, điều phối máy giữa công trường. M11-1 (docs/47 mục 4.2): ban giám đốc duyệt cấp 2 thay đổi hợp đồng. M20-1 (docs/53 mục 5): xem mọi việc kể cả riêng tư; mẫu việc định kỳ, mẫu báo cáo, xem báo cáo và KPI cá nhân toàn công ty. M29-1: nhắn tin và ghi âm.
  // Chỉ huy trưởng: xem hợp đồng, BOQ dự án mình; đơn giá giao thầu chỉ khi được cấp riêng.
  // M3-2 (docs/42 mục 4): chỉ huy trưởng duyệt nội bộ, ký biên bản nghiệm thu.
  // M9 (docs/45 mục 4): chỉ huy trưởng xem tồn kho công trình (không thấy giá), lập đề xuất vật tư.
  // M10-1 (docs/46): chỉ huy trưởng lập và ghi nhận trả lời đề trình, hỏi đáp; mở, báo sửa, đóng tồn tại (mặc định, chờ 368 chốt).
  CHI_HUY_TRUONG: [/* SX-3 (docs/73) */ 'BAN_GIAO_DO_DANG_LAP', 'BAN_GIAO_DO_DANG_XAC_NHAN', /* SX-5 */ 'ALBUM_ANH_CHIA_SE', /* M31-8 (docs/64 mục 5) */ 'THAU_PHU_DANH_GIA', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'CHAT_LUONG_KE_HOACH', 'CHAT_LUONG_KET_LUAN', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'AN_TOAN_TAI_LIEU_SUA', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'PHAN_TICH_RUI_RO_DUYET', 'GIAY_PHEP_CAP', 'KIEM_TRA_AN_TOAN_LAP', 'SU_CO_XU_LY', 'DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_ANH_XEM' /* M24-5 */, 'CAMERA_DOI_CHIEU_XU_LY', 'NHAT_KY_MAU_SUA', 'NHAT_KY_XAC_NHAN', 'LENH_DUNG_SUA', 'NGHIEM_THU_KY', 'NGHIEM_THU_GHI_NHAN_KY_NGOAI', 'NGHIEM_THU_CAU_HINH_SUA', 'KHO_XEM', 'VAT_TU_DE_XUAT', 'KIEM_NHAN_LAP', 'NCC_DANH_GIA', 'DE_TRINH_LAP', 'DE_TRINH_TRA_LOI', 'TON_TAI_MO', 'TON_TAI_SUA', 'TON_TAI_DONG', 'HO_SO_HOAN_THANH_SUA', 'HO_SO_VAT_LIEU_SUA', 'BAN_VE_SUA', 'BAN_VE_DUYET', 'THIET_BI_SUA', 'BAO_HANH_SUA', 'THAY_DOI_LAP_NHAP', 'TIEN_DO_SUA', 'CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'NHAN_CONG_DANH_MUC_SUA', 'MAY_BAO_HONG', 'UY_QUYEN_LAP', 'TRAM_TRON_XEM', 'TRAM_TRON_NHAN', 'CHUYEN_XE_XAC_NHAN', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'VIEC_DINH_KY_SUA', 'VIEC_NHAN_SUA', 'SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA', 'NANG_SUAT_SUA', 'KPI_XEM', 'CHAM_CONG_VP_LAP', 'DAO_TAO_SUA', 'HO_SO_DU_AN_SUA', 'CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'CONG_CU_KIEM_KE_DUYET', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'DIEU_HANH_XEM', 'TRO_LY_HOI' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'BAN_VE_THEO_DOI_SUA'], // M31-10: công cụ dụng cụ. M27-1: tải hồ sơ dự án. M19-1 (docs/52 mục 5): chấm công ban chỉ huy, buổi đào tạo tại dự án mình (dùng từ M19-4, M19-7). M14-1: chỉ huy trưởng có quyền duyệt (chấm công…) nên lập được ủy quyền của mình. M13-1 (docs/49 mục 5): chỉ huy trưởng lập, duyệt chấm công; KHÔNG xem đơn giá nội bộ. // M11-1 (docs/47 mục 5): chỉ huy trưởng chỉ lập nháp phát sinh, gia hạn. M20-1: giao việc, mẫu việc định kỳ. M29-1: nhắn tin, không ghi âm, không cấu hình liên lạc. M9-10: kiểm nhận, đánh giá nhà cung cấp.
  // M21-1 (docs/54 mục 5): chỉ huy trưởng xem sản lượng, lập kế hoạch sản lượng, gắn dòng BOQ và lập định mức; KHÔNG có HIEU_QUA_XEM.
  // M8-3 (PL-17, PL-18): pháp chế quản lý yêu cầu dữ liệu cá nhân và sổ đăng ký AI — chỉ có tác dụng khi vai trò gán TOÀN CÔNG TY.
  // Mặc định do phiên tự động đặt, chờ 368 chốt.
  PHAP_CHE: [/* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'DU_AN_XEM', 'QUY_DINH_AP_DUNG_XAC_NHAN', 'QUY_TAC_PHAP_LY_SUA', 'DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'KHO_HO_SO_XEM_HAN_CHE'],
  // M2 (docs/41 mục 4): kỹ thuật hiện trường lập, sửa nháp nhật ký của mình; không thấy đơn giá giao thầu.
  // M3 (docs/42 mục 4): kỹ thuật lập yêu cầu và biên bản nghiệm thu. Vai trò QA/QC riêng chưa có, bổ sung khi 368 cần.
  // M10-1 (docs/46): kỹ thuật hiện trường lập đề trình, hỏi đáp; mở tồn tại và báo đã sửa. Không tự ghi nhận trả lời, không đóng tồn tại.
  // M6-1 (docs/46; PL-05): kỹ thuật hiện trường, chỉ huy trưởng, giám đốc dự án lập và cập nhật danh mục hồ sơ hoàn thành (mặc định, chờ 368 chốt).
  // M6-2 (PL-06, PL-07): kỹ thuật hiện trường, chỉ huy trưởng lập hồ sơ vật liệu và bản vẽ (phòng vật tư cũng lập hồ sơ vật liệu);
  // ghi nhận duyệt bản vẽ: chỉ huy trưởng, giám đốc dự án — kỹ thuật hiện trường KHÔNG có (mặc định, chờ 368 chốt).
  // M7-1 (PL-11): kỹ thuật hiện trường, chỉ huy trưởng, phòng vật tư lập thiết bị và ghi kiểm định (mặc định, chờ 368 chốt).
  // M8-2 (docs/46 mục M8): ba vai trò của tài khoản ngoài. Quyền dưới đây CHỈ có tác dụng ở các đường dẫn đã khai báo cho
  // tài khoản ngoài (src/access/external-access.ts) — mọi đường dẫn khác bị chặn từ cổng. Không có quyền xem đơn giá giao thầu,
  // dòng tiền, kho. Mặc định do phiên tự động đặt, chờ 368 chốt.
  // M8-4: tư vấn giám sát, chủ đầu tư ký (hoặc trả lại) biên bản nghiệm thu bằng tài khoản của mình, kèm tệp đã ký (PL-16).
  TU_VAN_GIAM_SAT: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'DE_TRINH_TRA_LOI', 'NGHIEM_THU_KY'],
  CHU_DAU_TU: ['DU_AN_XEM', 'NHAT_KY_XAC_NHAN', 'DE_TRINH_TRA_LOI', 'NGHIEM_THU_KY'],
  THAU_PHU: [/* M23-1 (docs/56 mục 5) */ 'SU_CO_BAO', 'DU_AN_XEM'],
  // M8-10 (docs/58 mục G.2): nhà cung cấp chỉ thấy danh sách dự án được mời; phần việc của họ nằm ở cổng nhà cung cấp (kiểm đối tác, không theo quyền).
  NHA_CUNG_CAP: ['DU_AN_XEM'],
  KY_THUAT_HIEN_TRUONG: [/* SX-3 (docs/73) */ 'BAN_GIAO_DO_DANG_LAP', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'KIEM_TRA_AN_TOAN_LAP', 'DU_AN_XEM', 'CAMERA_XEM', 'NHAT_KY_LAP', 'NGHIEM_THU_LAP', 'KIEM_NHAN_LAP', 'DE_TRINH_LAP', 'TON_TAI_MO', 'TON_TAI_SUA', 'HO_SO_HOAN_THANH_SUA', 'HO_SO_VAT_LIEU_SUA', 'BAN_VE_SUA', 'THIET_BI_SUA', 'CHAM_CONG_LAP', 'MAY_BAO_HONG', 'TRAM_TRON_NHAN', 'CHUYEN_XE_GHI', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN', 'BAN_VE_THEO_DOI_SUA'], // M13-1: lập thẻ chấm công, báo hỏng máy. M20-1: giao việc. M27-1: tải hồ sơ dự án. M29-1: nhắn tin. M9-10: lập biên bản kiểm nhận.
  // M13-1 (docs/49 mục 5): đội trưởng chỉ lập thẻ chấm công (tổ mình), báo hỏng máy; KHÔNG xem đơn giá. Gán theo dự án.
  // M31-10 (docs/64 mục 5): đội trưởng xem công cụ của tổ mình (CONG_CU_XEM).
  DOI_TRUONG: [/* SX-3 (docs/73) */ 'BAN_GIAO_DO_DANG_XAC_NHAN', /* M32-15b (docs/67 mục 11 điểm 3) */ 'HOAN_UNG_LAP', /* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'DU_AN_XEM', 'CHAM_CONG_LAP', 'MAY_BAO_HONG', 'CHUYEN_XE_GHI', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'CONG_CU_XEM', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM'], // M16-1: ghi chuyến xe. M20-1: giao việc. M27-1: tải hồ sơ dự án. M29-1: nhắn tin.
  // M13-1 (docs/49 mục 5): phòng thiết bị — hồ sơ máy, bảo dưỡng, sửa chữa, máy thuê, điều phối máy. Mặc định, chờ 368 chốt.
  // M31-10 (docs/64 mục 5): phòng thiết bị quản lý danh mục, cấp phát, duyệt kiểm kê công cụ dụng cụ.
  PHONG_THIET_BI: [/* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', /* M23-1 (docs/56 mục 5) */ 'AN_TOAN_XEM', 'SU_CO_BAO', 'DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_DOI_CHIEU_XU_LY', 'MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA', 'CHUYEN_XE_XAC_NHAN', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'CONG_CU_KIEM_KE_DUYET', 'CONG_CU_DANH_MUC', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'], // M16-1: xác nhận chuyến xe. M20-1: giao việc. M27-1: tải hồ sơ dự án. M29-1: nhắn tin.
  // M16-1 (docs/51 mục M16.5): trưởng trạm — cấp phối, mẻ, vé giao, phiếu cân, chuyến xe. Không có DU_AN_XEM (gán toàn công ty mà có
  // DU_AN_XEM thì thấy mọi dự án); không xem đơn giá chuyển nội bộ. Mặc định do phiên tự động đặt, chờ 368 chốt.
  TRAM_TRUONG: ['TRAM_TRON_XEM', 'CAP_PHOI_SUA', 'TRAM_TRON_GHI', 'CHUYEN_XE_GHI', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'],
  // M17-1 (docs/51 mục M17.5): phòng kế hoạch – đấu thầu. Không có DU_AN_XEM (giống trưởng trạm: gán toàn công ty mà có DU_AN_XEM thì
  // thấy mọi dự án). Mặc định theo bảng của đặc tả, chờ 368 chốt.
  PHONG_KE_HOACH: [/* M31-8 (docs/64 mục 5) */ 'THAU_PHU_DANH_GIA_XEM', 'NANG_LUC_XEM', 'NANG_LUC_SUA', 'DAU_THAU_XEM', 'DAU_THAU_SUA', 'GIA_DU_THAU_SUA', 'GIA_DU_THAU_XEM', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA', 'NANG_SUAT_SUA', 'NHAN_SU_HO_SO_XEM', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'TRO_LY_HOI' /* M22-1 */, /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'], // M19-1 (docs/52 mục 5): xem hồ sơ nhân viên (hồ sơ năng lực dự thầu). M29-1: nhắn tin.
  // thấy mọi dự án). M21-1 (docs/54 mục 5): thêm SAN_LUONG_XEM, SAN_LUONG_KE_HOACH_SUA, NANG_SUAT_SUA. Mặc định theo bảng của đặc tả, chờ 368 chốt.
  // M23-1 (docs/56 mục 5): cán bộ an toàn. Gán theo dự án (người phụ trách an toàn ở công trường) hoặc toàn công ty (phòng an toàn —
  // khi đó mới dùng được AN_TOAN_CAU_HINH). Thêm xem dự án, mở và sửa tồn tại hiện trường (an toàn, môi trường), xem chấm công
  // (đối chiếu người chưa họp đầu ca), giao việc, cuộc họp, liên lạc, tải hồ sơ dự án. Mặc định, chờ 368 chốt (docs/56 mục 9).
  CAN_BO_AN_TOAN: [/* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', 
    'DU_AN_XEM', 'TON_TAI_MO', 'TON_TAI_SUA', 'CHAM_CONG_XEM', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'HO_SO_DU_AN_SUA', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI',
    'AN_TOAN_XEM', 'AN_TOAN_TAI_LIEU_SUA', 'HOP_AN_TOAN_LAP', 'PHAN_TICH_RUI_RO_LAP', 'PHAN_TICH_RUI_RO_DUYET', 'GIAY_PHEP_CAP', 'KIEM_TRA_AN_TOAN_LAP',
    'CAMERA_XEM', 'CAMERA_ANH_XEM' /* M24-5: docs/57 mục 5 */, 'SU_CO_BAO', 'SU_CO_XU_LY', 'SU_CO_NHAY_CAM_XEM', 'HUAN_LUYEN_AT_SUA', 'AN_TOAN_CAU_HINH', /* M28-1 (docs/61 mục 5) */ 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'VAN_THU_SOAN'
  ],
  // M31-1 (docs/64 mục 5): cán bộ chất lượng (QA/QC) của dự án hoặc phòng kỹ thuật – chất lượng; gán theo dự án. Thêm xem dự án,
  // mở – sửa – đóng tồn tại (NCR mở rộng tồn tại chất lượng ở M31-3), hồ sơ vật liệu, giao việc, cuộc họp, liên lạc, kho hồ sơ. Mặc định, chờ 368 chốt (docs/64 mục 9).
  CAN_BO_CHAT_LUONG: [
    'DU_AN_XEM', 'TON_TAI_MO', 'TON_TAI_SUA', 'TON_TAI_DONG', 'HO_SO_VAT_LIEU_SUA', 'HO_SO_DU_AN_SUA', 'GIAO_VIEC', 'CUOC_HOP_LAP', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI',
    'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'CHAT_LUONG_XEM', 'CHAT_LUONG_LAP', 'CHAT_LUONG_KE_HOACH', 'CHAT_LUONG_KET_LUAN',
  ],
  // M28-1 (docs/61 mục 5): văn thư — gán toàn công ty (văn thư công ty) hoặc theo dự án (có DU_AN_XEM của dự án đó).
  // Không có quyền xem tiền nào, không có KHO_HO_SO_XEM_HAN_CHE. Mặc định chờ 368 chốt (docs/61 mục 9).
  VAN_THU: [/* M31-1 (docs/64 mục 5) */ 'CHAT_LUONG_XEM', 
    'DU_AN_XEM', 'KHO_HO_SO_XEM', 'KHO_HO_SO_SUA', 'KHO_HO_SO_BAN_HANH', 'KHO_HO_SO_QUAN_LY', 'KHO_HO_SO_CHIA_SE', 'VAN_THU_SO', 'VAN_THU_SOAN',
    'GIAO_VIEC', 'CUOC_HOP_LAP', 'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI',
  ],
};

const union = (...lists: (readonly Permission[])[]): readonly Permission[] => [...new Set(lists.flat())];
/**
 * Quyền xem của BAN_GIAM_DOC KHÔNG chuyển cho PGĐ thường trực: dữ liệu riêng tư, nhạy cảm, nhật ký truy cập, lương, đơn giá nội bộ (giữ ở Ban
 * giám đốc, phòng chuyên môn — docs/52, docs/56 mục 5).
 */
const PGD_TT_PRIVATE_VIEWS: readonly Permission[] = ['SU_CO_NHAY_CAM_XEM', 'NHAT_KY_TRUY_CAP_XEM', 'NHAN_SU_HO_SO_XEM', 'LUONG_XEM', 'KHO_HO_SO_XEM_HAN_CHE', 'DON_GIA_NOI_BO_XEM', 'KPI_CA_NHAN_XEM_TOAN_BO'];
const isViewPermission = (p: Permission) => (p.endsWith('_XEM') || p.startsWith('XEM_') || p.includes('_XEM_')) && !PGD_TT_PRIVATE_VIEWS.includes(p);

/**
 * M32-3 (docs/67 mục 4.2 điểm 7; mục 11 điểm 6). Quyền chỉ cho biết ai được mở, làm việc gì; ai duyệt chứng từ cụ thể do bảng hạn mức quyết định.
 * - PHO_GIAM_DOC_KHU_VUC = quyền của GIAM_DOC_DU_AN (gán theo khu vực nên chỉ ở các dự án của khu vực).
 * - PHO_GIAM_DOC_THUONG_TRUC = GIAM_DOC_DU_AN + các quyền xem của BAN_GIAM_DOC (tên có XEM, kể cả xem toàn công ty) trừ nhóm riêng tư,
 *   nhạy cảm PGD_TT_PRIVATE_VIEWS; trừ HAN_MUC_DUYET, UY_QUYEN_QUAN_LY, KY_QUAN_TRI_MO.
 * - BAN_DIEU_HANH_KV = xem dự án (gồm nhật ký, nghiệm thu, kỳ thanh toán, tiến độ), kho không giá, đơn mua, sản lượng, cộng VAT_TU_DE_XUAT_DUYET,
 *   UY_QUYEN_LAP, GIAO_VIEC (và các quyền dùng chung mọi vai trò nội bộ: an toàn, chất lượng xem, nhắn tin, kho hồ sơ xem, họp).
 * - PHONG_TONG_HOP = hợp quyền PHONG_HOP_DONG, PHONG_VAT_TU, PHONG_KE_HOACH (kế hoạch và hồ sơ đấu thầu M17). Không có vai trò "KY_THUAT" riêng
 *   trong hệ thống (KY_THUAT_HIEN_TRUONG là cán bộ hiện trường lập nhật ký, không phải phòng kỹ thuật) nên không gộp.
 */
const PGD_TT_EXCLUDED: readonly Permission[] = ['HAN_MUC_DUYET', 'UY_QUYEN_QUAN_LY', 'KY_QUAN_TRI_MO'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ...BASE_ROLE_PERMISSIONS,
  PHO_GIAM_DOC_KHU_VUC: BASE_ROLE_PERMISSIONS.GIAM_DOC_DU_AN,
  PHO_GIAM_DOC_THUONG_TRUC: union(BASE_ROLE_PERMISSIONS.GIAM_DOC_DU_AN, BASE_ROLE_PERMISSIONS.BAN_GIAM_DOC.filter(isViewPermission)).filter((p) => !PGD_TT_EXCLUDED.includes(p)),
  BAN_DIEU_HANH_KV: [
    'DU_AN_XEM', 'KHO_XEM', 'DON_MUA_XEM', 'SAN_LUONG_XEM', 'VAT_TU_DE_XUAT_DUYET', 'UY_QUYEN_LAP', 'GIAO_VIEC',
    'CHAT_LUONG_XEM', 'AN_TOAN_XEM', 'SU_CO_BAO', 'CAMERA_XEM', 'CONG_CU_XEM', 'DIEU_HANH_XEM', 'CUOC_HOP_LAP',
    'LIEN_LAC_DUNG', 'LIEN_LAC_NHOM_TAO', 'LIEN_LAC_GOI', 'KHO_HO_SO_XEM',
  ],
  PHONG_TONG_HOP: union(BASE_ROLE_PERMISSIONS.PHONG_HOP_DONG, BASE_ROLE_PERMISSIONS.PHONG_VAT_TU, BASE_ROLE_PERMISSIONS.PHONG_KE_HOACH),
};

/** Vai trò được thấy toàn bộ dữ liệu dùng chung (đối tác, ngân hàng, sổ bảo lãnh) — mục 5. */
export const COMPANY_WIDE_SHARED_DATA_ROLES: readonly Role[] = ['QUAN_TRI', 'BAN_GIAM_DOC', 'KE_TOAN_TRUONG'];

/**
 * Quyền được phép cấp riêng cho một người trên một dự án. M32-15c (docs/67 mục 11 điểm 3): thêm DON_MUA_LAP — chỉ cấp cho đội trưởng của
 * chính dự án đó, để đội tự quyết đơn mua trong hạn mức; không đổi quyền gốc của vai trò DOI_TRUONG.
 */
export const GRANTABLE_PERMISSIONS: readonly Permission[] = ['XEM_DON_GIA_GIAO_THAU', 'KHO_XEM_GIA', 'DON_MUA_LAP'];

/** M32-15c: quyền đi kèm, cấp và thu cùng lúc (lập đơn mua mà không xem được đơn thì không dùng được). */
export const GRANT_COMPANIONS: Partial<Record<Permission, readonly Permission[]>> = { DON_MUA_LAP: ['DON_MUA_XEM'] };

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

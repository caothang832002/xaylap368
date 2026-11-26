# Đặc tả M5 — Nghiệm thu, hóa đơn, thu tiền và công nợ hợp đồng

Bản 0.1 — 26/11/2026. Căn cứ: PL-10, PL-03, CON-04 (chưa đối chiếu bản gốc). Chưa kết nối phần mềm kế toán và hóa đơn điện tử; để sẵn lớp kết nối, bản này nhập tay hoặc nhập từ Excel.

## 1. Mục tiêu
Một bảng nối ba mốc cho từng kỳ: đã nghiệm thu – đã xuất hóa đơn – đã thu tiền; biết ai đang nợ ai bao nhiêu, quá hạn bao lâu; xử lý thu hộ, chi hộ trong liên danh.

## 2. Dữ liệu
- **Nghĩa vụ hóa đơn**: sinh từ biên bản nghiệm thu đã ký (PL-10): giá trị, ngày phát sinh, hạn lập, trạng thái (`CHO_LAP`, `DA_LAP`, `MIEN` có lý do).
- **Hóa đơn**: chiều (bán ra, mua vào), số, ký hiệu, ngày, đối tác, giá trị trước thuế, thuế suất (phần vạn), thuế, liên kết kỳ thanh toán và nghĩa vụ; hóa đơn điều chỉnh, thay thế trỏ về hóa đơn gốc.
- **Thu, chi**: ngày, số tiền, đối tác, hợp đồng, kỳ, chứng từ, phân bổ vào hóa đơn hoặc kỳ.
- **Công nợ**: phải thu chủ đầu tư, phải trả thầu phụ theo hợp đồng và kỳ; tuổi nợ theo hạn thanh toán.
- **Thu hộ, chi hộ liên danh**: tiền về đầu mối, phân bổ cho thành viên theo phần việc của kỳ (bảng phân bổ M1 đã chừa); phần lẻ dồn dòng chỉ định.

## 3. Quy tắc
- TC-PL-008: đã nghiệm thu mà chưa thu tiền vẫn sinh nghĩa vụ lập hóa đơn. TC-PL-003: nghĩa vụ hóa đơn theo quy định tại ngày phát sinh, không phụ thuộc quy định áp dụng cho hợp đồng.
- Hạn lập hóa đơn lấy từ bộ quy tắc pháp lý; quá hạn chỉ cảnh báo.
- Tiền thu phân bổ không vượt giá trị hóa đơn hoặc kỳ; thừa thành "thu trước chưa phân bổ".
- Báo cáo doanh thu, công nợ của 368 chỉ tính phần việc của 368 trong liên danh.
- Nhắc hạn thanh toán trước và sau hạn theo mốc cấu hình; bảng tuổi nợ 0–30, 31–60, 61–90, trên 90 ngày.
- Lớp kết nối kế toán: giao diện `AccountingConnector` với bản mặc định xuất, nhập Excel.

## 4. Quyền
Kế toán: lập hóa đơn, thu chi, phân bổ. Kế toán trưởng: duyệt phân bổ liên danh. Giám đốc dự án, ban giám đốc: xem. Chỉ huy trưởng: không thấy công nợ.

## 5. Màn hình
Bảng ba mốc theo hợp đồng; sổ hóa đơn; sổ thu chi; công nợ và tuổi nợ; phân bổ liên danh; dự báo dòng tiền 90 ngày từ hạn thanh toán các kỳ.

## 6. Kiểm thử bắt buộc
1. PL-10 (TC-PL-008): nghiệm thu ký xong sinh nghĩa vụ hóa đơn dù chưa thu tiền.
2. TC-PL-003: hợp đồng theo quy định cũ vẫn sinh nghĩa vụ hóa đơn theo quy tắc hiện hành.
3. Thu một phần, nhiều lần: công nợ và tuổi nợ đúng.
4. Thu hộ liên danh 100 tỷ chia 40/60 có số lẻ: tổng phân bổ bằng số thu.
5. Hóa đơn điều chỉnh giảm làm công nợ giảm đúng.
6. Báo cáo của 368 không cộng phần của thành viên khác.
7. Quyền: chỉ huy trưởng gọi API công nợ bị từ chối.

## 7. Chia việc
M5-1 nghĩa vụ hóa đơn, hóa đơn, thu chi, phân bổ · M5-2 công nợ, tuổi nợ, nhắc hạn, thu chi hộ liên danh · M5-3 màn hình, dự báo dòng tiền, xuất nhập Excel.

## 8. Ghi chú triển khai M5-1 (quyết định của phiên tự động, 27/11/2026)
Các điểm dưới đây là cách phiên tự động hiểu đặc tả khi chưa có văn bản gốc và tài liệu của 368; **cần kế toán và pháp chế 368 xem lại** (Issue #32).
- **Nghĩa vụ lập hóa đơn (PL-10, TC-PL-008)**: sinh ngay trong lúc ký xong biên bản nghiệm thu chính thức đạt (từ "sự kiện đã nghiệm thu" của M3), cho hợp đồng **nhận thầu**; không xét đã thu tiền hay chưa, không xét đã có kỳ thanh toán hay chưa. Biên bản ký trước khi có phân hệ này được sinh bù khi mở danh sách. Sự kiện giá trị 0 không sinh nghĩa vụ. Hợp đồng giao thầu không sinh nghĩa vụ (hóa đơn do thầu phụ lập), chỉ ghi hóa đơn mua vào.
- **Không phụ thuộc quy định áp dụng của hợp đồng (TC-PL-003)**: hợp đồng theo quy định cũ hoặc chưa xác nhận quy định áp dụng (PL-13) vẫn sinh nghĩa vụ và vẫn lập được hóa đơn. Hạn lập lấy từ quy tắc `PL-10-HAN-LAP-HOA-DON` **hiệu lực tại ngày nghiệm thu**; nghĩa vụ lưu mã và phiên bản quy tắc đã dùng.
- **Quy tắc `PL-10-HAN-LAP-HOA-DON`** (mới thêm vào bộ quy tắc ban đầu): tham số "số ngày tối đa sau ngày nghiệm thu", giá trị tạm **0 ngày** (lập ngay trong ngày nghiệm thu), hiệu lực tạm từ 01/01/2026 — đều là cách hiểu theo GPT, `CHUA-DOI-CHIEU`, trạng thái `GPT_DE_XUAT`, chỉ `CANH_BAO`. Pháp chế sửa qua màn hình bộ quy tắc (tạo phiên bản mới), không sửa mã.
- **Quá hạn chỉ cảnh báo**: nghĩa vụ còn chờ lập mà đã qua hạn thì hiện cảnh báo và số ngày quá hạn. Lập hóa đơn sau hạn vẫn cho lập, lưu kết quả kiểm tra kèm mã và phiên bản quy tắc. Phần mềm không chặn việc lập hóa đơn trong mọi trường hợp (chặn chỉ làm trễ thêm).
- **Biên bản có phiên bản mới**: phiên bản mới được ký thì **cùng nghĩa vụ đó** đổi sang giá trị mới, giữ ngày phát sinh và hạn ban đầu (không sinh trùng). Phiên bản mới không còn tính là đã nghiệm thu thì nghĩa vụ ghi "hết căn cứ"; hóa đơn đã lập trước đó vẫn còn trên sổ để kế toán lập hóa đơn điều chỉnh.
- **Miễn nghĩa vụ**: phải ghi lý do; quyền riêng `NGHIA_VU_HOA_DON_MIEN`, mặc định chỉ **kế toán trưởng** (đặc tả chưa nói ai được miễn). Bỏ miễn được.
- **Hóa đơn**: nhập tay (chưa nối hóa đơn điện tử). Chiều suy từ hợp đồng: nhận thầu → bán ra, giao thầu → mua vào; đối tác mặc định là bên kia của hợp đồng. Ký hiệu + số không trùng trong một hợp đồng. Tiền thuế mặc định = giá trị trước thuế × thuế suất, tính trên tổng hóa đơn, làm tròn một lần theo cách làm tròn của hợp đồng; người nhập ghi số thuế khác thì **giữ số trên hóa đơn** và cảnh báo. Không sửa, không xóa: nhập sai thì hủy có lý do.
- **Hóa đơn điều chỉnh, thay thế**: điều chỉnh (âm = giảm) cộng dồn vào hóa đơn gốc, theo nghĩa vụ và kỳ của hóa đơn gốc; không giảm quá giá trị còn hiệu lực, không giảm xuống dưới số tiền đã phân bổ (phải giảm phân bổ trước). Thay thế làm hóa đơn cũ hết hiệu lực, phần đã phân bổ chuyển sang hóa đơn mới; hủy hóa đơn thay thế thì hóa đơn cũ có hiệu lực lại.
- **Chưa kết luận đủ hay thiếu hóa đơn**: nghĩa vụ hiện giá trị nghiệm thu và tổng hóa đơn đã lập (trước thuế, thuế, sau thuế) nhưng phần mềm không tự kết luận "lập thiếu", vì chưa rõ đơn giá hợp đồng đã gồm thuế hay chưa (câu hỏi mở ở docs/43 mục 9).
- **Thu chi**: hợp đồng nhận thầu ghi thu, hợp đồng giao thầu ghi chi; số tiền dương, phải có số chứng từ (chỉ là số tham chiếu, không lưu số tài khoản). Không sửa, không xóa: hủy có lý do, phân bổ được gỡ.
- **Phân bổ**: mỗi dòng vào **một** hóa đơn hoặc **một** kỳ thanh toán. Không vượt số tiền lần thu chi, không vượt giá trị còn hiệu lực của hóa đơn (sau thuế), không vượt giá trị của kỳ (giá trị được chấp nhận, chưa có thì giá trị đề nghị; kỳ còn nháp hoặc đã hủy thì chưa phân bổ được). Tiền phân bổ vào hóa đơn gắn với một kỳ cũng tính là đã thu của kỳ đó. Phần không phân bổ được là **thu trước chưa phân bổ**, vẫn nằm trên sổ. Khi hai người cùng phân bổ, máy chủ xếp hàng theo hợp đồng để không vượt.
- **Tổng hợp theo hợp đồng** (`dong-tien/tong-hop`): ba mốc đã nghiệm thu – đã xuất hóa đơn – đã thu (chi), và từng kỳ còn phải thu (trả). Là số của **cả hợp đồng**; phần riêng của 368 trong liên danh làm ở M5-2.
- **Quyền**: `DONG_TIEN_XEM` (kế toán, kế toán trưởng, giám đốc dự án, ban giám đốc), `DONG_TIEN_SUA` (kế toán, kế toán trưởng). Chỉ huy trưởng, kỹ thuật hiện trường, phòng hợp đồng không xem được. Hợp đồng giao thầu cần thêm quyền xem đơn giá giao thầu.
- **Chưa làm ở M5-1**: công nợ, tuổi nợ, hạn thanh toán và nhắc hạn, thu chi hộ liên danh, báo cáo riêng phần 368 (M5-2); màn hình, dự báo dòng tiền, xuất nhập Excel và lớp `AccountingConnector` (M5-3); hoàn trả tiền cho bên giao thầu (thu âm); tiền tạm ứng và tiền giữ lại vẫn nằm ở sổ của M1, M4, chưa nối vào sổ thu chi; yêu cầu lập hóa đơn cũ của M1 (`yeu-cau-hoa-don`) giữ nguyên, chưa gộp.

## 9. Ghi chú triển khai M5-2 (quyết định của phiên tự động, 27/11/2026)
Cách phiên tự động hiểu đặc tả khi chưa có tài liệu của 368; **cần kế toán 368 xem lại** (Issue #32).
- **Khoản công nợ**: (1) mỗi kỳ thanh toán đã trình duyệt trở đi và chưa hủy — giá trị là giá trị được chấp nhận, chưa có thì giá trị đề nghị; (2) mỗi hóa đơn còn hiệu lực **chưa gắn kỳ**. Hợp đồng nhận thầu là phải thu bên giao thầu, hợp đồng giao thầu là phải trả thầu phụ. Hóa đơn chưa gắn kỳ trong hợp đồng đã có kỳ thì hiện cảnh báo có thể tính trùng (chưa có chức năng gắn lại hóa đơn vào kỳ: phải lập hóa đơn thay thế).
- **Công nợ một kỳ** = giá trị kỳ + hóa đơn điều chỉnh của các hóa đơn gắn với kỳ (âm là giảm) − tiền đã thu (chi) của kỳ. Âm nghĩa là thu thừa, hiện cảnh báo cần hoàn trả hoặc bù trừ. Tiền về chưa phân bổ hiện riêng ("thu trước chưa phân bổ") và trừ vào **công nợ ròng**, không tự gán vào khoản nào.
- **Hạn thanh toán**: hạn ghi tay của kỳ (kế toán ghi, có ghi chú) → nếu không có thì ngày gửi hồ sơ + số ngày thanh toán riêng của hợp đồng → nếu hợp đồng không khai thì + số ngày mặc định của cấu hình (**tạm 30 ngày**, là thỏa thuận hợp đồng, không phải ngưỡng pháp lý). Kỳ chưa gửi hồ sơ thì chưa có hạn. Hóa đơn chưa gắn kỳ tính từ ngày hóa đơn.
- **Tuổi nợ** theo hạn thanh toán: chưa có hạn, chưa đến hạn, 0–30, 31–60, 61–90, trên 90 ngày quá hạn (mốc là cấu hình). Đúng ngày đến hạn tính 0 ngày, chưa cộng vào số "quá hạn". Khoản đã trả đủ không vào bảng.
- **Phần của 368 trong liên danh**: mỗi số tiền của một kỳ chia cho thành viên **theo phần việc của kỳ** — giá trị các dòng kỳ thuộc phạm vi việc của từng thành viên (gắn theo dòng BOQ, không có thì theo đúng hạng mục của dòng; chưa xét hạng mục cha); phần chưa gắn cho ai chia theo giá trị phần việc trong hợp đồng. Các phần làm tròn xuống đến đồng, **phần lẻ dồn vào thành viên đứng đầu**, nên tổng luôn bằng số gốc. Báo cáo công nợ (theo hợp đồng, theo dự án, toàn công ty) có hai cột: cả hợp đồng và **phần của 368**; số tổng của 368 chỉ cộng phần của 368. Hợp đồng không liên danh: tính cả khi 368 là bên nhận thầu. Hợp đồng giao thầu: tính cả (368 là bên trả).
- **Thu hộ liên danh (CON-04)**: kế toán lập phân bổ cho một lần thu — máy chia theo phần việc của kỳ mà lần thu gắn tới (không có kỳ thì theo giá trị phần việc của thành viên), hoặc nhập tay từng thành viên với tổng **đúng bằng** số thu. **Kế toán trưởng duyệt** hoặc từ chối có lý do (quyền `LIEN_DANH_PHAN_BO_DUYET`); người lập không tự duyệt. Mỗi lần thu chỉ có một phân bổ đang chờ hoặc đã duyệt. Sau khi duyệt, ghi nhận từng lần chuyển trả cho thành viên khác (ngày, số chứng từ) và xem được còn phải chuyển bao nhiêu.
- **Nhắc hạn**: bảng nhắc hạn có thêm hai loại, **chỉ hiện với người có quyền xem dòng tiền** của dự án: khoản còn phải thu, phải trả (nhắc trước hạn theo mốc cấu hình, tạm 7 và 3 ngày; quá hạn thì luôn hiện) và nghĩa vụ lập hóa đơn còn chờ lập (PL-10, chỉ cảnh báo).
- **Cấu hình dòng tiền** (`cau-hinh/dong-tien`): số ngày thanh toán mặc định, mốc nhắc trước hạn, mốc tuổi nợ. Ai cũng đọc được, chỉ quản trị sửa.
- **Quyền**: xem công nợ cần `DONG_TIEN_XEM` — chỉ huy trưởng, kỹ thuật hiện trường, phòng hợp đồng bị từ chối; báo cáo toàn công ty chỉ gồm dự án người gọi có quyền đó. Sửa số ngày thanh toán, hạn ghi tay, lập phân bổ liên danh, ghi chuyển tiền: `DONG_TIEN_SUA`.
- **Chưa làm ở M5-2**: trường hợp 368 **không** phải đầu mối nhận tiền (phải thu thành viên đứng đầu); chi hộ (đầu mối trả thầu phụ thay thành viên); nhắc sau hạn theo nhiều mốc và lớp gửi nhắc (M7-2); lãi chậm trả; công nợ theo tiền tạm ứng, tiền giữ lại (đang ở sổ của M1, M4); bù trừ công nợ giữa các hợp đồng; gắn lại hóa đơn vào kỳ; màn hình (M5-3).

## 10. Ghi chú triển khai M5-3 (quyết định của phiên tự động, 27/11/2026)
- **Lối vào**: mục "Dòng tiền" của menu (hết nhãn "Sắp có"; chỉ hiện với người có quyền xem dòng tiền) mở trang dòng tiền của dự án đang chọn. Trang có sáu thẻ; năm thẻ đầu theo hợp đồng đang chọn, thẻ "Dự báo" là của cả dự án. Đổi hợp đồng thì giữ nguyên thẻ.
- **Ba mốc**: bốn ô số liệu — đã nghiệm thu, đã xuất hóa đơn, đã thu (chi), thu trước chưa phân bổ; dòng nhắc khi còn giá trị nghiệm thu chưa lập hóa đơn; bảng các kỳ thanh toán với giá trị, đã thu chi, còn lại.
- **Hóa đơn**: bảng nghĩa vụ lập hóa đơn (quá hạn tô đỏ, ghi rõ chỉ cảnh báo; nút ghi miễn, bỏ miễn chỉ kế toán trưởng thấy), form lập hóa đơn (gốc, điều chỉnh, thay thế; tiền thuế bỏ trống thì máy chủ tính), sổ hóa đơn có cột "còn hiệu lực" sau điều chỉnh và "còn phải thu"; hủy hóa đơn phải ghi lý do.
- **Thu chi**: form ghi một lần thu (chi) có thể phân bổ ngay vào một hóa đơn hoặc một kỳ; form phân bổ tiếp phần chưa phân bổ; sổ thu chi làm nổi dòng còn tiền chưa phân bổ. Phân bổ một lần thu vào nhiều đích làm bằng cách phân bổ nhiều lượt.
- **Công nợ**: ô số liệu (còn phải thu hoặc phải trả, quá hạn, phần của 368 khi là liên danh, thu trước chưa phân bổ và công nợ ròng), bảng từng khoản, bảng tuổi nợ, form sửa số ngày thanh toán của hợp đồng và hạn ghi tay của kỳ.
- **Liên danh**: số tổng theo thành viên, từng lần phân bổ với các phần; kế toán lập phân bổ (máy chia), kế toán trưởng duyệt hoặc từ chối, kế toán ghi đã chuyển cho thành viên khác. Nhập tay từng phần mới có ở API, chưa có trên màn hình.
- **Dự báo dòng tiền**: 90 ngày chia 13 tuần từ ngày xem, theo **hạn thanh toán** của các khoản còn phải thu (chỉ phần của 368) và phải trả. Khoản đã quá hạn, khoản đến hạn sau 90 ngày và khoản chưa có hạn để riêng, không đoán ngày tiền về. Không phải cam kết. Có thêm API dự báo toàn công ty (`dong-tien/du-bao`), chưa có màn hình riêng (chờ màn hình tổng quan TQ-1).
- **Lớp kết nối kế toán**: giao diện `AccountingConnector` (xuất, nhập); bản mặc định `ExcelAccountingConnector` **không gửi dữ liệu ra ngoài**. Tệp xuất ba trang: sổ hóa đơn, sổ thu chi, công nợ — bố cục riêng của phần mềm, **không phải mẫu sổ nhà nước** hay của phần mềm kế toán nào. Tiền là số nguyên đồng; số quá lớn ghi dạng chữ để không mất đồng nào.
- **Nhập Excel**: dùng chính tệp xuất làm mẫu. Luôn đọc thử trước; có lỗi ở bất kỳ dòng nào thì không ghi dòng nào. Chỉ nhập hóa đơn gốc và lần thu chi (chưa phân bổ); hóa đơn điều chỉnh, thay thế và phân bổ phải làm trên màn hình. Dòng đã có trên sổ (trùng ký hiệu + số; hoặc trùng ngày + số tiền + chứng từ) được bỏ qua nên nhập lại không ghi trùng. Mỗi dòng ghi qua đúng luồng nhập tay (cùng kiểm tra, cùng lưu vết).
- **Giao diện không tự tính tiền**: thuế, công nợ, tuổi nợ, phần của 368 đều là số máy chủ trả về; màn hình chỉ kiểm dạng nhập. Người không có quyền (ví dụ chỉ huy trưởng) nếu mở thẳng đường dẫn thì máy chủ từ chối và màn hình hiện đúng thông báo đó.
- **Chưa làm**: màn hình công nợ và dự báo toàn công ty; màn hình cấu hình dòng tiền (số ngày mặc định, mốc nhắc, mốc tuổi nợ — mới có API cho quản trị); nhập tay phần liên danh và phân bổ nhiều đích trong một lần trên màn hình; biểu đồ dự báo (mới là bảng); nối phần mềm kế toán, hóa đơn điện tử thật; làm khi mất mạng.

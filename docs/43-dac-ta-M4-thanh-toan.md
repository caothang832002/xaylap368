# Đặc tả M4 — Hồ sơ thanh toán

Bản 0.1 — 26/11/2026. Căn cứ: PL-03, PL-04, PL-13, PL-21 (chưa đối chiếu bản gốc). Biểu mẫu dựng theo quy định; cột và bố cục là cấu hình để sửa khi đối chiếu văn bản gốc hoặc khi chủ đầu tư yêu cầu mẫu riêng.

## 1. Mục tiêu
Lập kỳ thanh toán với chủ đầu tư và với thầu phụ từ khối lượng đã nghiệm thu, trừ tạm ứng và tiền giữ lại đúng hợp đồng, xuất bộ hồ sơ theo loại giá hợp đồng.

## 2. Dữ liệu
- **Kỳ thanh toán**: hợp đồng, số kỳ, từ ngày – đến ngày, trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `DA_GUI`, `DUOC_CHAP_NHAN`, `DA_CHOT`, `HUY`), phiên bản hợp đồng áp dụng.
- **Dòng kỳ**: dòng BOQ, khối lượng hợp đồng, lũy kế kỳ trước, kỳ này, lũy kế đến kỳ này, đơn giá, thành tiền; với phần `TRON_GOI`: tỷ lệ hoặc mốc hoàn thành thay cho khối lượng chi tiết (TC-PL-009); `THEO_THOI_GIAN`: công, ngày.
- **Tổng hợp kỳ**: giá trị thực hiện kỳ này, phát sinh đã duyệt, điều chỉnh giá (nhập tay ở bản này), thuế GTGT, thu hồi tạm ứng, giữ lại, khấu trừ khác (phạt, vật tư cấp hộ: danh mục cấu hình), giá trị đề nghị, giá trị được chấp nhận.
- **Bộ hồ sơ**: danh mục tài liệu theo loại giá và nguồn vốn (cấu hình, PL-03), tệp, trạng thái đủ hay thiếu.
- **Biểu mẫu xuất**: bảng xác định giá trị khối lượng hoàn thành (bố cục theo Mẫu 03.a/TT cho vốn đầu tư công, PL-04, `CHUA-DOI-CHIEU`), giấy đề nghị thanh toán; định nghĩa cột là cấu hình có phiên bản.

## 3. Quy tắc
- Khối lượng kỳ này mặc định = đã nghiệm thu (biên bản đã ký) chưa thanh toán; sửa được trong giới hạn đó.
- Thành tiền theo từng dòng rồi cộng; mọi phép tính dùng module tiền của M1 (mục 4.2 docs/40).
- Thu hồi tạm ứng và giữ lại **thật** ghi vào sổ của M1 khi kỳ `DA_CHOT`; hủy chốt (có quyền riêng, có lý do) hoàn lại. Dùng hàm dự kiến của M1, cho sửa tay có lý do.
- Lũy kế giá trị đề nghị không vượt trần thanh toán tại ngày lập (M1 4.3): chặn, vì đây là quy tắc hợp đồng chứ không phải ngưỡng pháp lý.
- Hợp đồng chưa xác nhận quy định áp dụng (PL-13): không cho chuyển `DA_GUI`.
- PL-21 (TC-PL-007): đến mốc thu hồi hết theo bộ quy tắc mà còn dư tạm ứng thì cảnh báo.
- Thời hạn thanh toán: tính hạn theo điều khoản hợp đồng (số ngày cấu hình); mốc theo quy định đặt trong bộ quy tắc pháp lý, chỉ cảnh báo. Sinh nhắc hạn cho M5.
- Kỳ với thầu phụ: cùng cơ chế, chiều `GIAO_THAU`; tổng thanh toán thầu phụ theo dòng không vượt khối lượng 368 được chủ đầu tư nghiệm thu: cảnh báo.
- Phụ lục ký lùi ngày ảnh hưởng kỳ đã chốt: tạo dòng điều chỉnh ở kỳ sau (nối với cờ "cần điều chỉnh" của M1).
- Người lập không tự duyệt.

## 4. Quyền
Phòng hợp đồng, kỹ thuật thanh toán: lập. Giám đốc dự án: duyệt. Kế toán: chốt, ghi giá trị được chấp nhận. Chỉ huy trưởng: xem khối lượng, không thấy đơn giá giao thầu.

## 5. Màn hình
Danh sách kỳ theo hợp đồng; lập kỳ (bảng khối lượng, tổng hợp, bộ hồ sơ); xem trước và xuất Excel, bản in; bảng theo dõi lũy kế thanh toán và tạm ứng còn lại.

## 6. Kiểm thử bắt buộc
1. Kỳ 1 và kỳ 2 nối lũy kế đúng; thành tiền từng dòng rồi cộng.
2. Thu hồi tạm ứng theo tỷ lệ và giữ lại có trần ghi vào sổ khi chốt; hủy chốt hoàn lại đúng.
3. Vượt trần thanh toán thì chặn; có phụ lục tăng giá hiệu lực thì qua.
4. PL-03 (TC-PL-009): phần trọn gói không đòi khối lượng chi tiết.
5. PL-13: chưa xác nhận quy định áp dụng thì không gửi được.
6. PL-21 (TC-PL-007): còn dư tạm ứng ở mốc thu hồi hết thì cảnh báo.
7. TC-PL-018: phát sinh chưa duyệt không vào giá trị đề nghị.
8. PL-04: xuất Excel đúng định nghĩa cột cấu hình; tổng trong tệp bằng tổng trên hệ thống.
9. Chỉ huy trưởng xuất kỳ thầu phụ không thấy đơn giá giao thầu.
10. Giá trị lớn và làm tròn: tổng dòng bằng tổng kỳ đến từng đồng.

## 7. Chia việc
M4-1 kỳ thanh toán, dòng kỳ theo loại giá, lũy kế · M4-2 tổng hợp, trừ tạm ứng và giữ lại thật, trần, chốt và hủy chốt · M4-3 bộ hồ sơ theo cấu hình, xuất Excel và bản in, kỳ thầu phụ · M4-4 màn hình.

## 8. Ghi chú triển khai M4-1 (quyết định của phiên tự động, 27/11/2026)
- **Dòng kỳ chỉ lưu phần kỳ này**; lũy kế kỳ trước tính từ các kỳ trước (không tính kỳ đã hủy). Vì vậy chỉ sửa, xóa được kỳ mới nhất của hợp đồng.
- **Loại giá → cách tính**: `TRON_GOI` nhập tỷ lệ hoàn thành lũy kế (phần vạn), không nhận khối lượng chi tiết (PL-03, TC-PL-009); `DON_GIA_CO_DINH`, `DON_GIA_DIEU_CHINH`, `THEO_THOI_GIAN` nhập khối lượng (công, ngày) kỳ này. "Mốc hoàn thành" của phần trọn gói hiện nhập bằng tỷ lệ; danh mục mốc đặt tên chưa làm.
- **Làm tròn** theo quy tắc ghi trong hợp đồng: dòng theo khối lượng làm tròn thành tiền kỳ này theo từng dòng; dòng trọn gói làm tròn một lần trên giá trị lũy kế rồi trừ phần đã tính, nên ở 100% tổng các kỳ đúng bằng giá trị dòng.
- **Giới hạn theo nghiệm thu**: lũy kế thanh toán của dòng theo khối lượng không vượt lũy kế đã nghiệm thu đến ngày cuối kỳ (biên bản chính thức đã ký, đạt hoặc đạt có điều kiện): từ chối lưu. Đây là quy tắc nghiệp vụ của đặc tả, không phải quy tắc pháp lý `CHAN`. Dòng trọn gói không ràng theo khối lượng nghiệm thu.
- **Phiên bản hợp đồng áp dụng**: phiên bản hiệu lực tại ngày cuối kỳ; đơn giá kỳ này lấy theo phiên bản đó, các kỳ trước giữ số đã tính.
- **Quyền**: `THANH_TOAN_LAP` cấp cho phòng hợp đồng. Kỳ của hợp đồng giao thầu: đơn giá, thành tiền, số tổng bị che với người không có quyền xem đơn giá giao thầu.


## 9. Ghi chú triển khai M4-2 (quyết định của phiên tự động, 27/11/2026)
Các điểm dưới đây là cách phiên tự động hiểu đặc tả khi chưa có tài liệu của 368; **cần kế toán và phòng hợp đồng 368 xem lại**.
- **Cách tính một kỳ**: giá trị kỳ = giá trị thực hiện (cộng các dòng) + phát sinh đã duyệt ngoài BOQ + điều chỉnh giá; giá trị đề nghị = giá trị kỳ + thuế GTGT − thu hồi tạm ứng − giữ lại − khấu trừ khác. Thuế, thu hồi, giữ lại tính trên tổng kỳ rồi làm tròn một lần theo quy tắc làm tròn của hợp đồng.
- **Sửa theo M11-4 (docs/47 mục 4.5, 10)**: "phát sinh đã duyệt" không còn nhập tự do — lấy từ thay đổi hợp đồng loại phát sinh đã chấp thuận (chỉ khi hợp đồng bật cờ thanh toán trước phụ lục; tổng các kỳ không vượt giá trị chấp thuận); "điều chỉnh giá" = chênh đơn giá điều chỉnh đã chấp thuận tính theo từng dòng kỳ + dòng điều chỉnh cách số tiền + khoản cần điều chỉnh của kỳ trước + số nhập tay (số nhập tay khác 0 phải chọn thay đổi làm căn cứ). Số nhập tay của dữ liệu cũ vẫn giữ. Bảng "cần điều chỉnh" (`PendingAdjustment`) dùng chung cho phụ lục lùi ngày và đơn giá điều chỉnh chấp thuận sau khi kỳ đã chụp số. Kỳ đã trình duyệt dùng số đã chụp. Dòng đã có phần trả trước phụ lục: lũy kế thành tiền không vượt giá trị dòng.
- **Thuế GTGT**: mặc định **không cộng** (coi đơn giá BOQ đã gồm thuế). Người lập bật "cộng thuế" cho kỳ thì cộng theo thuế suất khai trong hợp đồng. Chưa có cờ "đơn giá đã gồm thuế" ở mức hợp đồng.
- **Thu hồi tạm ứng, giữ lại**: dùng hàm dự kiến của M1 (thu hồi theo tỷ lệ, theo mốc, nhập tay; giữ lại theo tỷ lệ có trần), tính trên giá trị kỳ trước thuế. Sửa tay được, bắt buộc ghi lý do; số dự kiến vẫn hiện để so. Hợp đồng có nhiều tạm ứng: mỗi tạm ứng tính riêng; số sửa tay chia theo thứ tự lập tạm ứng.
- **Chụp số khi trình duyệt**: thuế, thu hồi, giữ lại của kỳ được chụp lại lúc trình duyệt; sau đó đổi điều khoản tạm ứng, giữ lại không làm đổi kỳ đã trình. Trả lại về nháp thì tính lại.
- **Ghi sổ thật**: chốt kỳ ghi dòng thu hồi vào sổ tạm ứng của M1 (gắn mã kỳ) và dòng vào sổ giữ lại; hủy chốt xóa đúng các dòng đó, lịch sử giữ vết. Phải trình và chốt theo thứ tự kỳ; chỉ hủy chốt kỳ chốt sau cùng.
- **Trần thanh toán**: so lũy kế (giá trị kỳ + thuế, **trước** khi trừ tạm ứng, giữ lại) với giá trị của phiên bản hợp đồng hiệu lực tại **ngày cuối kỳ**; vượt thì không trình duyệt, không duyệt, không gửi, không chốt được.
- **Phát sinh chưa duyệt (TC-PL-018)**: phần đã nghiệm thu vượt khối lượng hợp đồng không được đưa vào kỳ cho đến khi có phụ lục hiệu lực nâng khối lượng; phát sinh ngoài BOQ nhập tay phải ghi văn bản duyệt. Phân hệ phát sinh riêng (PL-25) chưa có, chờ việc DS-1.
- **Luồng và quyền**: phòng hợp đồng lập, trình, gửi; giám đốc dự án duyệt hoặc trả lại (người lập, người trình không tự duyệt); kế toán ghi giá trị được chấp nhận và chốt; **kế toán trưởng** hủy chốt (quyền riêng `THANH_TOAN_HUY_CHOT`). Hủy kỳ chưa chốt: giữ bản ghi, không tính vào lũy kế.
- **PL-21 (TC-PL-007)**: mốc thu hồi hết lấy từ bộ quy tắc pháp lý (chưa đối chiếu bản gốc), chỉ cảnh báo, lưu kết quả kèm mã và phiên bản quy tắc khi trình duyệt và khi gửi.
- **Chưa làm ở M4-2**: hạn thanh toán theo điều khoản hợp đồng và nhắc hạn (làm cùng M5-2); dòng điều chỉnh tự động khi phụ lục ký lùi ngày ảnh hưởng kỳ đã chốt (mới hiện danh sách "cần điều chỉnh" trong tổng hợp để người lập nhập điều chỉnh tay); cảnh báo tổng thanh toán thầu phụ vượt khối lượng chủ đầu tư nghiệm thu (M4-3); màn hình (M4-4).

## 10. Ghi chú triển khai M4-3 (quyết định của phiên tự động, 27/11/2026)
Các điểm dưới đây là cách phiên tự động hiểu đặc tả khi chưa có văn bản gốc và tài liệu của 368; **cần phòng hợp đồng, kế toán và pháp chế 368 xem lại** (Issue #31).
- **Bộ hồ sơ (PL-03)**: danh mục tài liệu là cấu hình chung của công ty, mỗi tài liệu có thể giới hạn theo loại giá của các phần hợp đồng, nguồn vốn, chiều hợp đồng, hoặc chỉ áp khi kỳ có phát sinh, có điều chỉnh giá. Bộ mặc định 7 mục ghi `CHUA-DOI-CHIEU`. Hợp đồng chỉ có phần trọn gói thì không đòi biên bản nghiệm thu khối lượng chi tiết, thay bằng biên bản xác nhận tỷ lệ hoặc mốc hoàn thành (TC-PL-009). Bảng giá trị khối lượng và giấy đề nghị do phần mềm xuất nên luôn tính là đã có.
- **Trạng thái đủ hay thiếu**: người lập tải tệp lên cho chính kỳ đó rồi gắn vào từng tài liệu, hoặc ghi "không áp dụng" (tài liệu bắt buộc thì phải ghi lý do). Bộ hồ sơ "đủ" khi mọi tài liệu bắt buộc đã có hoặc được ghi không áp dụng. **Thiếu hồ sơ chỉ hiển thị, không chặn** trình duyệt, gửi, chốt (đặc tả không yêu cầu chặn; danh mục chưa đối chiếu). Kỳ đã chốt hoặc đã hủy thì không sửa bộ hồ sơ.
- **Biểu mẫu xuất (PL-04)**: định nghĩa cột của bảng giá trị khối lượng và các dòng của giấy đề nghị là cấu hình có phiên bản (mỗi lần quản trị sửa tăng một phiên bản, bản trước nằm trong lịch sử thay đổi). Bộ cột mặc định là 14 cột của "dòng kỳ" ở mục 2, **không phải bản chép Mẫu 03.a/TT**; bản in và tệp Excel đều ghi "chưa đối chiếu với mẫu nhà nước (CHUA-DOI-CHIEU)". Trạng thái đối chiếu không đổi được qua màn hình cấu hình. Chưa tách mẫu riêng theo nguồn vốn (một bộ cột cho mọi hợp đồng); chưa có phần chữ ký trong tệp.
- **Tệp Excel**: hai trang tính (bảng giá trị khối lượng, giấy đề nghị). Số tổng lấy từ số tổng của hệ thống nên tổng trong tệp bằng tổng trên hệ thống đến từng đồng. Tiền ghi dạng số nguyên; số vượt 9.007.199.254.740.991 đồng ghi dạng chữ để không mất đồng nào. Phần trọn gói để trống các cột khối lượng và đơn giá, có cột tỷ lệ hoàn thành lũy kế.
- **Bản in**: máy chủ trả dữ liệu bản in (cùng bảng với tệp Excel); màn hình in làm ở M4-4. Chưa xuất PDF riêng.
- **Che đơn giá giao thầu**: bản in và tệp Excel đi qua cùng lớp che trường với API. Người không có quyền xem đơn giá giao thầu xuất kỳ thầu phụ thì các ô đơn giá, thành tiền, số tổng và giấy đề nghị ghi "(không có quyền xem)"; khối lượng vẫn thấy.
- **Kỳ thầu phụ**: dùng chung cơ chế kỳ thanh toán (hợp đồng chiều `GIAO_THAU`). Thêm phép đối chiếu: lũy kế khối lượng đã đưa vào kỳ thanh toán của **mọi** hợp đồng giao thầu thuộc cùng hợp đồng cha, tính đến ngày cuối kỳ, so với khối lượng của 368 đã được chủ đầu tư nghiệm thu trên dòng cha; vượt thì **cảnh báo**, không chặn. Dòng giao thầu không gắn với dòng của hợp đồng cha thì không đối chiếu được.
- **Quyền**: xem bộ hồ sơ, bản in, tệp Excel theo phạm vi dự án; gắn tệp, sửa bộ hồ sơ cần quyền lập kỳ thanh toán; sửa danh mục và định nghĩa biểu mẫu chỉ quản trị.
- **Chưa làm**: màn hình (M4-4); danh mục hồ sơ quyết toán, thanh lý (PL-03 còn hai quy trình này); hạn thanh toán và nhắc hạn (M5-2); mẫu riêng theo từng chủ đầu tư hoặc từng dự án (hiện một cấu hình cho cả công ty).

## 11. Ghi chú triển khai M4-4 (quyết định của phiên tự động, 27/11/2026)
- **Lối vào**: mục "Thanh toán" của menu (hiện với người có quyền lập, duyệt hoặc chốt kỳ) mở trang thanh toán của dự án đang chọn — chọn hợp đồng rồi xem các kỳ. Trang chi tiết hợp đồng có thêm thẻ "Thanh toán" với cùng danh sách kỳ, nên người chỉ có quyền xem (ví dụ chỉ huy trưởng) vẫn vào được.
- **Danh sách kỳ và bảng theo dõi**: bốn ô số liệu (lũy kế giá trị thực hiện, lũy kế giá trị đề nghị, tạm ứng còn lại theo sổ, trần thanh toán hôm nay) và bảng các kỳ; kỳ đã hủy vẫn hiện để tra cứu, không tính vào lũy kế. Lập kỳ mới chỉ cần khoảng ngày.
- **Một kỳ** có bốn thẻ: *Khối lượng* (dòng theo đơn giá nhập khối lượng kỳ này, dòng trọn gói nhập tỷ lệ hoàn thành lũy kế — PL-03, TC-PL-009), *Tổng hợp* (các khoản máy chủ tính; khi còn nháp sửa được phát sinh đã duyệt, điều chỉnh giá, cộng thuế, sửa tay thu hồi tạm ứng và giữ lại kèm lý do, khấu trừ khác theo danh mục cấu hình), *Bộ hồ sơ* (đủ, thiếu, không áp dụng; tải tệp lên và gắn; với kỳ thầu phụ có bảng đối chiếu khối lượng chủ đầu tư đã nghiệm thu), *Bản in* (bảng theo định nghĩa cột cấu hình, cùng bảng với tệp Excel, ghi rõ `CHUA-DOI-CHIEU`). Nút "Xuất Excel" ở đầu trang.
- **Luồng duyệt** nằm ngay dưới ô số liệu, chỉ hiện nút của bước làm được theo trạng thái và quyền: trình duyệt, duyệt, trả lại, gửi hồ sơ, ghi giá trị được chấp nhận, chốt, hủy chốt, xóa nháp, hủy kỳ. Lý do (trả lại, hủy, hủy chốt, không áp dụng) hỏi bằng hộp nhập của trình duyệt. Lỗi của máy chủ (vượt trần thanh toán, chưa xác nhận quy định áp dụng theo PL-13, người lập tự duyệt…) hiện ngay cạnh nút.
- **Giao diện không tự tính tiền**: chỉ gửi khối lượng, tỷ lệ và số nhập tay, rồi hiện lại số máy chủ tính. Số tiền của hợp đồng giao thầu bị che ở máy chủ; màn hình ghi "(không có quyền xem)".
- **Chưa làm**: lập và sửa kỳ khi mất mạng; chọn mốc thu hồi tạm ứng đạt trong kỳ (cách thu hồi theo mốc) trên màn hình; màn hình sửa danh mục hồ sơ, định nghĩa cột biểu mẫu và danh mục khấu trừ (mới có API cho quản trị); xuất PDF riêng (đang dùng chức năng in của trình duyệt, bảng rộng nên in khổ ngang); trang tổng hợp thanh toán của mọi dự án.

## SX-6. Bảng mức sẵn sàng hồ sơ thanh toán (docs/73, luồng A2, 10/12/2026)

- **API** `GET /muc-san-sang-ho-so[?duAnId=]` (máy chủ tính, giao diện chỉ hiện; mã `payments/dossier-readiness.ts`, `dossier-readiness.controller.ts`). Mỗi kỳ thanh toán đang mở (Nháp, Chờ duyệt, Đã duyệt, Đã gửi, Được chấp nhận; kỳ đã chốt, đã hủy không hiện): dự án, hợp đồng, số kỳ, khâu, **thiếu gì** (tài liệu bắt buộc còn thiếu theo bộ hồ sơ M4-3, đúng hàm của trang kỳ), **ai đang giữ** (đang lập, đã duyệt chờ gửi: người lập kỳ; chờ duyệt: người duyệt cấp hiện tại và người được ủy quyền hợp lệ, người có vai trò ở dự án đứng trước, tối đa 5 tên kèm số người khác; đã gửi: bên giao thầu của hợp đồng; được chấp nhận: kế toán chốt), giữ từ lúc nào, bao nhiêu ngày, hạn và **quá hạn bao nhiêu ngày**. Xếp quá hạn nhiều nhất lên đầu, rồi thiếu nhiều tài liệu, rồi giữ lâu. Kèm tổng hợp (số kỳ, đủ, thiếu, quá hạn) và **thời gian trung bình** (trình → duyệt, gửi → được chấp nhận, ngày cuối kỳ → gửi; ngày, một chữ số lẻ, chỉ tham khảo) của các kỳ kết thúc khâu trong cửa sổ cấu hình. Không có số tiền nào.
- **Mốc tính giữ:** đang lập tính từ ngày cuối kỳ (hoặc ngày tạo kỳ nếu muộn hơn); chờ duyệt từ lúc cấp hiện tại bắt đầu chờ; các khâu sau từ lúc chuyển khâu. Đã gửi mà kế toán đã ghi hạn thanh toán (M5-2) thì quá hạn tính theo hạn đó.
- **Ngưỡng là cấu hình** `mucSanSangHoSo` (`GET/PUT /cau-hinh-muc-san-sang-ho-so`, sửa cần `DU_AN_SUA` toàn công ty, có vết). Mặc định hợp lý, **không phải quy định**: lập hồ sơ 10 ngày, chờ duyệt 3, đã duyệt chờ gửi 3, bên giao thầu xem xét 30, chờ chốt 7; trung bình tính trên 180 ngày gần nhất. Đặt 0 là không xét quá hạn khâu đó.
- **Quyền xem:** kỳ của dự án mà người xem có một trong `THANH_TOAN_LAP`, `THANH_TOAN_DUYET`, `THANH_TOAN_CHOT`, `DONG_TIEN_XEM`, `DIEU_HANH_XEM` (qua lớp lọc phạm vi dự án). Danh mục hồ sơ vẫn CHUA-DOI-CHIEU (PL-03); bảng chỉ để xem, không chặn, không đổi trạng thái kỳ.
- **Màn hình** (SX-6b, luồng A, 10/12/2026): mục menu Hợp đồng và tiền → *Mức sẵn sàng hồ sơ* (trang toàn công ty `muc-san-sang-ho-so`, ô lọc dự án), hiện với người có một trong các quyền đọc ở trên. Bốn số tổng hợp, bảng kỳ theo đúng thứ tự máy chủ trả; dòng quá hạn tô đỏ và có chữ "Quá hạn N ngày"; bấm "Kỳ N — HĐ …" mở trang kỳ thanh toán; thời gian trung bình ghi "chỉ để tham khảo"; ghi chú của máy chủ hiện nguyên văn. Giao diện không tự tính gì.
- **Gói hồ sơ nghiệm thu** (SX-6c, luồng A, 10/12/2026): cùng API trả thêm `nghiemThu` — các biên bản nghiệm thu M3 đang chờ ký (lần trình ký hiện tại) mà người xem được xem theo quyền xem nghiệm thu của dự án (lớp lọc phạm vi dự án): đã ký, **còn thiếu vai trò nào** (theo cấu hình vai trò ký của dự án, PL-15, CHUA-DOI-CHIEU), **ai giữ** (tài khoản có vai trò ký đó ở chính dự án, tối đa 5 tên), chờ từ lúc trình ký bao lâu, quá hạn theo ngưỡng cấu hình mới `soNgayChoKyNghiemThu` (mặc định hợp lý 5 ngày, không phải quy định; cấu hình cũ thiếu khóa này thì dùng mặc định; 0 là không xét). Xếp như bảng kỳ (quá hạn nhiều nhất, thiếu nhiều chữ ký, chờ lâu). Màn hình thêm thẻ *Biên bản nghiệm thu chờ ký*: dòng quá hạn tô đỏ kèm chữ, bấm số biên bản mở trang biên bản.

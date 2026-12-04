# Một ngày làm việc trên phần mềm — theo vai trò

Phiên bản 0.1 — 26/11/2026. Dùng làm: kịch bản bản chạy thử trình 368, tài liệu để Claude Code hiểu luồng dữ liệu giữa các phân hệ, khung đào tạo sau này. Vai trò đang đặt theo thông lệ nhà thầu cầu đường; sẽ đổi theo sơ đồ tổ chức của 368 khi nhận QC-01, QC-02.

Ký hiệu: **[AI]** là việc phần mềm làm thay, người chỉ xác nhận. **[Tự động]** là quy tắc chạy sẵn. Mã trong ngoặc là phân hệ (`20-pham-vi-giai-doan-1.md`).

## 1. Chỉ huy trưởng, kỹ sư hiện trường

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Đầu ca | Mở điện thoại xem việc hôm nay theo hạng mục, lý trình | Hiện kế hoạch ngày, vật tư còn được dùng theo định mức, tồn tại chưa xử lý (M2, M9, M10). Dùng được khi mất mạng |
| Trong ca | Thiếu vật tư: nói hoặc bấm đề xuất | **[AI]** chuyển lời nói thành đề xuất có mã vật tư, số lượng, hạng mục. **[Tự động]** báo ngay nếu vượt định mức còn lại (M9) |
| Trong ca | Phát hiện sai khác bản vẽ, vấn đề chất lượng | Chụp ảnh, ghi vị trí; tạo câu hỏi kỹ thuật hoặc tồn tại có hạn xử lý (M10) |
| Cuối ca | Đọc nhật ký bằng giọng nói: thời tiết, nhân lực, máy, khối lượng từng hạng mục, sự cố | **[AI]** điền nhật ký đúng mẫu đã thống nhất với chủ đầu tư, hiện khối lượng hợp đồng, lũy kế, còn lại; đánh dấu chỗ nghe chưa chắc để người sửa. Chỉ huy trưởng xác nhận (M2) |
| Cuối ca | Ký xác nhận | Nhật ký đã ký không sửa được; đính chính bằng bản mới có lý do (M2) |

## 2. Vật tư, mua hàng, thủ kho

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Xem đề xuất từ công trường | Xếp theo mức gấp; hiện định mức, đã nhập, đã xuất, tồn, nhà cung cấp và giá kỳ trước (M9) |
| Sáng | Lập đơn mua | Luồng duyệt và hạn mức theo quy chế 368 (cấu hình, chờ QC-02) |
| Khi hàng về | Chụp phiếu giao, phiếu cân (Vật tư kho → thẻ Đọc phiếu: "Chụp phiếu để đọc" từng trang, hoặc "Tải ảnh/PDF phiếu") | **[AI]** đọc phiếu, tô màu ô theo độ tin cậy (xanh, vàng, đỏ) và khoanh vùng chữ trên ảnh, ghép nhà cung cấp, đơn mua, vật tư; người kiểm sửa, tích "thủ kho đã xác nhận số thực nhận" rồi mới tạo **phiếu nhập nháp** (chưa ghi sổ; cảnh báo trùng, lệch chỉ nhắc, không chặn) (M9, M22-8) |
| Khi có hóa đơn | Tải tệp hóa đơn điện tử | **[Tự động]** đối chiếu ba chiều đơn mua – phiếu nhập – hóa đơn; lệch ngoài dung sai thì giữ lại, chưa cho đề nghị chi (M9) |
| Cuối ngày | Xuất, hoàn vật tư | Tồn kho công trường cập nhật ngay; cảnh báo hai mức khi gần và khi vượt định mức |

## 3. Hợp đồng, khối lượng, hồ sơ thanh toán

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Soát khối lượng hôm qua | **[Tự động]** so khối lượng nhật ký với BOQ, phần việc của 368 trong liên danh, khối lượng đã giao thầu; tô chỗ vượt (M1, M2) |
| Trong ngày | Lập nghiệm thu công việc, giai đoạn | Lấy khối lượng từ nhật ký đã ký; kèm hồ sơ chất lượng của hạng mục; đúng thành phần ký (M3) |
| Cuối kỳ | Lập hồ sơ thanh toán | **[Tự động]** chọn bộ hồ sơ theo loại giá hợp đồng và chế độ áp dụng; tính thu hồi tạm ứng, giữ lại, khấu trừ; in đủ mẫu để nộp, có Mẫu 03.a/TT khi là vốn đầu tư công (M4) |
| Cuối kỳ | Soát trước khi trình | **[AI]** soát chéo số liệu giữa các biểu, số học, chữ ký còn thiếu, hồ sơ kèm còn thiếu; liệt kê từng lỗi kèm vị trí (M4) |
| Thường xuyên | Theo dõi đề trình, câu hỏi kỹ thuật | Nhắc khi sắp quá hạn trả lời (M10) |

## 4. Kế toán dự án

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Xem các khoản đến hạn | Ba mốc nghiệm thu – hóa đơn – thu tiền của từng kỳ; nhắc hạn xuất hóa đơn và hạn chủ đầu tư phải trả (M5) |
| Trong ngày | Ghi nhận tiền về, chi trả | Với liên danh: tách phần của 368 và phần thu hộ; công nợ chủ đầu tư, thầu phụ, nhà cung cấp cập nhật (M5) |
| Trong ngày | Theo dõi bảo lãnh, tạm ứng | Cảnh báo bảo lãnh sắp hết hạn, bảo lãnh tạm ứng thấp hơn số dư chưa thu hồi (M1, M7) |
| Cuối ngày | Chuyển số liệu sang phần mềm kế toán | Xuất chứng từ theo định dạng phần mềm 368 đang dùng (chờ QC-06) |

## 5. Giám đốc dự án, ban giám đốc

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Hỏi bằng câu thường: "Dự án Hà Nội tuần này chậm ở đâu, còn bao nhiêu tiền chưa thu?" | **[AI]** trả lời kèm số liệu và đường dẫn tới chứng từ gốc; chỉ trả lời trong phạm vi quyền của người hỏi (M8) |
| Sáng | Xem việc chờ duyệt | Xếp theo số ngày chờ; nhắc khi quá hạn theo quy chế |
| Trong ngày | Duyệt phụ lục, vượt định mức, thanh toán | Người lập không tự duyệt; lưu vết đầy đủ (M8) |
| Cuối tuần | Xem tổng hợp | Chỉ cộng phần việc của 368; sản lượng, nghiệm thu, đã thu, còn nợ; vật tư vượt định mức; bảo lãnh và bảo hiểm sắp hết hạn (M1, M5, M7, M9) |

## 6. Dòng dữ liệu giữa các vai trò

Nhật ký đã ký (1) → khối lượng đủ điều kiện nghiệm thu (3) → hồ sơ thanh toán (3) → hóa đơn và công nợ (4) → tổng hợp (5).
Đề xuất vật tư (1) → đơn mua, phiếu nhập (2) → hóa đơn đối chiếu ba chiều (2) → đề nghị chi (4) → duyệt (5).
Tồn tại, câu hỏi kỹ thuật (1) → theo dõi hạn (3) → nhắc quá hạn (5).

## 7. Kịch bản bản chạy thử (15 phút)

Cập nhật 28/11/2026 (việc M11-7): bộ dữ liệu có thêm thay đổi hợp đồng — một phát sinh và một gia hạn đã gửi chờ chủ đầu tư chấp thuận, một điều chỉnh giá đã được chấp thuận, một mốc trung gian đã quá hạn; kịch bản thêm bước 13–15, các bước sau gọn lại để vẫn trong 15 phút.

Cập nhật 27/11/2026 (việc TQ-2): kịch bản dưới đây chạy được ngay trên **bộ dữ liệu giả lập toàn chuỗi** (`data/gia-lap/README.md`), chỉ dùng những gì phần mềm đã làm được. Mọi tên, số liệu là giả.

**Chuẩn bị (một lần):** nạp dữ liệu bằng `npm run seed:gia-lap -w app/server` (hoặc `docker compose exec server node dist/seed/cli.js`), mở phần mềm, chọn dự án `GL-CAU-01`. Mật khẩu các tài khoản `*.gialap` theo biến `SEED_PASSWORD`. Nên mở sẵn hai cửa sổ: máy tính cho văn phòng, điện thoại (hoặc cửa sổ hẹp) cho công trường.

| Phút | Đăng nhập | Làm gì | Người xem thấy gì |
|---|---|---|---|
| 0–2 | `bgd.gialap` (ban giám đốc) | Mở **Tổng quan** | Giá trị hợp đồng phần 368 là 40 tỷ (không phải 100 tỷ của cả liên danh); đã nghiệm thu, đã xuất hóa đơn, đã thu; phải thu quá hạn; 1 bảo lãnh sắp hết hạn; 1 cảnh báo vượt định mức; 2 nhật ký chờ xác nhận. Ba ô mới: phát sinh chờ chấp thuận 44.975.000 đồng (1 thay đổi), 1 gia hạn chờ chấp thuận (12 ngày), 1 mốc hợp đồng quá hạn. Bấm vào số "phải thu quá hạn" → ra đúng bảng công nợ |
| 2–4 | `kythuat.gialap` (kỹ thuật, trên điện thoại) | **Nhật ký** → lập nhật ký hôm nay: chọn hạng mục, dòng BOQ, nhập hoặc đọc khối lượng; thử tắt mạng rồi lưu | Nhật ký lưu nháp khi mất mạng, tự gửi khi có mạng; lịch tháng 9/2026 có đủ 30 ngày |
| 4–5 | `cht.gialap` (chỉ huy trưởng) | Xác nhận một trong hai nhật ký đang chờ (29/9, 30/9) | Nhật ký đã xác nhận không sửa được; người lập không tự xác nhận |
| 5–7 | `gdda.gialap` (giám đốc dự án) | **Vật tư kho → Định mức**: dòng bê tông mố M1 đang vượt (đã xuất 37 tấn xi măng, được phép 36). Sang **Đề xuất**: mở đề xuất 20 tấn đang chờ duyệt, duyệt 10 tấn | Phần mềm báo đề xuất vượt nhu cầu theo định mức kèm giải trình của chỉ huy trưởng; giám đốc dự án duyệt ít hơn số đề xuất; phòng vật tư chỉ mua được trong số đã duyệt |
| 7–9 | `thukho.gialap` (thủ kho, trên điện thoại) | **Nhập, xuất**: mở phiếu xuất ngày 28/9 có cảnh báo vượt định mức; bấm **Truy vết** | Từ phiếu xuất ra phiếu nhập, đơn mua, đề xuất gốc. Thủ kho không thấy đơn giá ở bất kỳ đâu |
| 9–10 | `ktt.gialap` (kế toán trưởng) | **Đối chiếu ba chiều**: hóa đơn xi măng khớp đơn mua và phiếu nhập → **Duyệt trả** | Hóa đơn khớp mới duyệt trả được; hóa đơn lệch thì bị giữ lại |
| 10–12 | `hopdong.gialap` rồi `ketoan.gialap` | **Thanh toán**: mở kỳ 2 (đã gửi chủ đầu tư) — bảng khối lượng, phần trọn gói theo tỷ lệ, tổng hợp. Kế toán ghi giá trị được chấp nhận rồi **chốt** | Phần mềm tự trừ thu hồi tạm ứng 20% và giữ lại 5%; chốt xong số dư tạm ứng giảm; bộ hồ sơ, bản in, xuất Excel |
| 12–13 | `ketoan.gialap` rồi `bgd.gialap` | **Dòng tiền**: ghi thu thêm một khoản cho kỳ 1; mở lại **Tổng quan** | Công nợ giảm đúng số vừa thu; phần của 368 trong liên danh tính theo phần việc từng kỳ; tổng quan đổi theo |
| 13–15 | `hopdong.gialap` rồi `bgd.gialap` | **Thay đổi hợp đồng**: sổ thay đổi có phát sinh PS (đắp bù nền đoạn D1) và gia hạn GH đang "Đã gửi bên giao thầu", điều chỉnh giá DCG đã "Chấp thuận". Mở gia hạn → thẻ Dòng; mở hợp đồng → thẻ **Mốc**. Mở kỳ thanh toán 2 → thẻ Tổng hợp | Gia hạn bị cảnh báo quá hạn thông báo (28 ngày theo hợp đồng) và chưa gắn căn cứ — chỉ cảnh báo, không chặn; mốc "Thông xe kỹ thuật" 31/10/2026 đang chậm, ngày hiện hành chưa đổi vì gia hạn chưa được chấp thuận; phát sinh chưa chấp thuận không có trong danh sách đưa vào kỳ thanh toán, khoản bù giá đã chấp thuận 18.500.000 đồng thì chọn được (kỳ 2 đã gửi nên chỉ xem; lập kỳ 3 mới đưa vào được) |

**Điểm nên nhấn mạnh:** một số liệu nhập một lần ở công trường đi suốt tới hồ sơ thanh toán và công nợ; người lập không tự duyệt; mỗi người chỉ thấy phần mình được xem; báo cáo của 368 chỉ tính phần việc của 368. Với thay đổi hợp đồng: chưa được chấp thuận thì chưa thanh toán, chưa đổi ngày mốc; phần mềm không tự chọn đơn giá, không tự đề xuất số ngày gia hạn, không tính công thức điều chỉnh giá — các quy tắc pháp lý liên quan (PL-25, 26, 27, 30) đang `CHUA-DOI-CHIEU`, chỉ cảnh báo.

**Phần của kịch bản ban đầu chưa trình diễn được** (chưa làm hoặc mới có chỗ cắm):
- AI đọc phiếu cân để lập phiếu nhập nháp — hiện thủ kho chụp ảnh phiếu cân đính kèm, số lượng nhập tay theo đơn mua.
- AI soát chéo hồ sơ thanh toán — chưa có.
- (Đã bổ sung ở việc M22-5) Giám đốc hỏi bằng câu thường: đăng nhập `bgd.gialap`, bấm biểu tượng **Hỏi trợ lý** ở thanh trên (máy tính mở ngăn bên phải, điện thoại mở trang Trợ lý) hoặc nút "Hỏi trợ lý" ở **Điều hành**; bấm câu gợi ý "Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?" hoặc nói bằng giọng. Câu trả lời có bảng số liệu, nguồn bấm ra đúng chứng từ, nhãn "Trả lời theo mẫu câu, không gửi ra ngoài", nút Đúng/Sai. Đăng nhập `cht.gialap` hỏi cùng câu: phần tiền ghi "không được xem". Hỏi câu ngoài phạm vi (ví dụ "thời tiết mai thế nào"): trợ lý nói chưa trả lời được bằng số liệu trong phần mềm và gợi ý câu gần nhất, không đoán. Quản trị xem vết và câu bị đánh dấu sai ở **Quản trị → Trợ lý AI**. Chưa nối mô hình ngôn ngữ nào: trả lời theo mẫu câu.
- (Đã bổ sung ở việc M9-8) Lập đề xuất vật tư và phiếu xuất kho trên màn hình nay chọn được dòng BOQ ở từng dòng, nên được đối chiếu định mức ngay khi trình diễn; bỏ trống dòng BOQ thì không đối chiếu.
- Nhật ký bằng giọng nói: có nút đọc dùng tính năng của trình duyệt và bộ tách câu theo quy tắc; chưa nối dịch vụ AI nào.

## 8. Tài khoản trình diễn bộ công ty giả lập (việc GL-6)

Bộ công ty giả lập (`data/gia-lap/cong-ty-gia-lap.json`, `docs/59`) có 49 tài khoản `*.gialap` theo 16 vai trò. Mật khẩu chung lấy từ biến `SEED_PASSWORD` (không ghi trong kho). Tên đăng nhập, dự án là giả lập; dự án ghi "toàn công ty" là tài khoản không gắn dự án riêng. Bảng sinh từ tệp dữ liệu — tệp đổi thì sinh lại.

| Vai trò | Tài khoản | Dự án | Nên xem |
|---|---|---|---|
| Quản trị | `qt.cty.gialap` | toàn công ty | Người dùng, cấu hình, nhật ký truy cập |
| Ban giám đốc | `tgd.cty.gialap`; `pgd.thicong.gialap` | toàn công ty | Tổng quan: 20 dự án, nợ quá hạn (NA-02, HP-01, LC-01, HT-02), phát sinh chờ chấp thuận (HT-01), vượt chi phí (NA-03) |
| Kế toán trưởng | `ktt.cty.gialap` | toàn công ty | Duyệt trả hóa đơn nhà cung cấp; NA-01 có hóa đơn đến hạn chưa trả |
| Kế toán | `ketoan.tonghop.gialap`; `ketoan.congno.gialap`; `ketoan.na.gialap` (NA-01, NA-02, NA-03, NA-04) | toàn công ty và theo dự án | Dòng tiền, công nợ, hóa đơn, chi phí chung công trường |
| Pháp chế | `phapche.cty.gialap` | toàn công ty | Quy định áp dụng của hợp đồng (PL-13), bảng yêu cầu pháp lý |
| Phòng hợp đồng | `hopdong.tp.gialap`; `hopdong.cv.gialap` (NA-01, NA-02, NA-03, NA-04, NA-05, HT-01, HT-02, QB-01, QT-01) | toàn công ty và theo dự án | Kỳ thanh toán nhiều trạng thái, sổ thay đổi hợp đồng |
| Phòng vật tư | `vattu.tp.gialap`; `vattu.cv.gialap` (TH-01, TH-02, NB-01, HN-01, HP-01, QN-01, BG-01) | toàn công ty và theo dự án | Đơn mua, định mức, đề xuất chờ duyệt (NA-04) |
| Phòng thiết bị | `thietbi.ks1.gialap`; `thietbi.ks2.gialap` (NA-01, NA-02, NA-03, NA-04, NA-05, HT-01, HT-02, QB-01, QT-01) | toàn công ty và theo dự án | Bảng điều phối (2 ô trùng lịch), máy đang sửa, bảo dưỡng quá chu kỳ, máy thuê nằm không |
| Giám đốc dự án | `gdda.cum1.gialap` (NA-01, NA-02, NA-03, NA-04, NA-05); `gdda.cum2.gialap` (HT-01, HT-02, QB-01, QT-01); `gdda.cum3.gialap` (TH-01, TH-02, NB-01, HN-01, HP-01, QN-01, BG-01); `gdda.cum4.gialap` (LC-01, SL-01, DB-01, DL-01) | theo dự án | Duyệt kỳ thanh toán, đề xuất vật tư, phiếu xuất vượt định mức (LC-01) |
| Chỉ huy trưởng | `cht.na01.gialap` (NA-01); `cht.na02.gialap` (NA-02, NA-04); `cht.na03.gialap` (NA-03); `cht.ht01.gialap` (HT-01); `cht.th01.gialap` (TH-01); `cht.th02.gialap` (TH-02); `cht.hn01.gialap` (HN-01); `cht.hp01.gialap` (HP-01, BG-01); `cht.qn01.gialap` (QN-01); `cht.lc01.gialap` (LC-01, DB-01) | theo dự án | Xác nhận nhật ký, duyệt thẻ chấm công (TH-01 còn thẻ chờ duyệt), đóng tồn tại |
| Kỹ thuật hiện trường | `kt.na01.gialap` (NA-01); `kt.na02.gialap` (NA-02); `kt.na03.gialap` (NA-03); `kt.na04.gialap` (NA-04); `kt.ht01.gialap` (HT-01); `kt.th01.gialap` (TH-01); `kt.th02.gialap` (TH-02); `kt.hn01.gialap` (HN-01); `kt.hp01.gialap` (HP-01); `kt.qn01.gialap` (QN-01); `kt.lc01.gialap` (LC-01) | theo dự án | Nhật ký theo ca, thẻ chấm công, đề trình, tồn tại, hồ sơ vật liệu (lô thiếu chứng chỉ) |
| Thủ kho | `thukho.na01.gialap` (NA-01); `thukho.na02.gialap` (NA-02, NA-04); `thukho.th01.gialap` (TH-01); `thukho.lc01.gialap` (LC-01) | theo dự án | Nhập, xuất, tồn kho công trình (không thấy giá) |
| Đội trưởng | `doitruong.1.gialap` (NA-01); `doitruong.2.gialap` (NA-02); `doitruong.3.gialap` (NA-03) | theo dự án | Thẻ chấm công của tổ mình |
| Tư vấn giám sát (tài khoản ngoài) | `tvgs.na01.gialap` (NA-01) | theo dự án | Cổng tài khoản ngoài của NA-01 (chỉ thấy dự án được mời) |
| Chủ đầu tư (tài khoản ngoài) | `cdt.na01.gialap` (NA-01) | theo dự án | Cổng tài khoản ngoài của NA-01 |
| Thầu phụ (tài khoản ngoài) | `thauphu.na01.gialap` (NA-01) | theo dự án | Cổng tài khoản ngoài của NA-01 |

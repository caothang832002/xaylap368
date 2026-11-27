# Khảo sát FastCons lần 2 — 27/11/2026

Nguồn: tài khoản dùng thử tại cổng dùng chung (bấm trực tiếp từng phân hệ, chỉ xem, không lưu, không sửa dữ liệu) và rà lại bộ slide giới thiệu 68 trang. Bổ sung cho `31-khao-sat-fastcons.md`; chỗ nào hai tệp khác nhau thì theo tệp này. Tài liệu nội bộ, không gửi 368.

**Nguyên tắc:** chỉ học cách giải quyết nghiệp vụ. Không chép giao diện, câu chữ, bố cục, biểu tượng, màu sắc. Mọi màn hình của mình theo `docs/60`.

## 1. Sửa lại nhận định cũ

| Nhận định ở docs/31 | Thực tế thấy lần này |
|---|---|
| "AI: không có mục nào" | Có. Bảng phụ bên phải có thẻ **Chat AI**; slide nêu AI đọc **phiếu đề nghị mua vật tư bằng giấy** thành đề xuất trên phần mềm. Chưa thử được chất lượng. Vậy "có AI" không còn là khác biệt; khác biệt phải là AI làm được việc gì, có trích nguồn, theo quyền |
| Không thấy BIM | Trong dự án có mục **Mô hình BIM** (dự án mẫu để trống) |
| Máy thi công: chỉ có định mức | Trong dự án chỉ có định mức và theo dõi sử dụng so định mức. Nhưng slide cho thấy một ứng dụng riêng về **thiết bị, phương tiện**: danh mục thiết bị, người vận hành, nhật ký nhiên liệu, bảo trì, điều chuyển, chấm chuyến, chấm ca |
| Không thấy đấu thầu | Slide có **quy trình đấu thầu dạng bảng các bước** (tiếp nhận thông tin → nghiên cứu hồ sơ mời thầu → quyết định tham dự → lập hồ sơ → đánh giá chất lượng → hoàn thiện), làm bằng công cụ quy trình công việc chung, không phải phân hệ đấu thầu riêng |
| Không thấy cổng cho bên ngoài | Slide tình huống khách hàng nêu **cổng cộng tác cho thầu phụ, nhà cung cấp, tư vấn giám sát, ban quản lý dự án**. Trong phần Issues có cột trạng thái riêng của tư vấn giám sát và của ban quản lý dự án |

## 2. Những thứ mới thấy, đáng học

### 2.1 Mỗi công việc trong tiến độ là một "ô" gom đủ mọi thứ
Mở một công việc trong bảng tiến độ ra có: người thực hiện, người theo dõi, người phối hợp phía chủ đầu tư; công việc phụ thuộc (kiểu kết thúc–bắt đầu); trao đổi; đánh giá kết quả giao việc (khối lượng, tiến độ). Có các thẻ:
- **Dự trù:** khối lượng, đơn giá, rồi vật liệu – nhân công – máy theo định mức × hệ số × số lượng.
- **Thống kê:** từng ngày, định mức – thực tế – % vượt định mức của khối lượng, vật liệu, nhân công, máy.
- **Thu chi** và **Nhật ký thi công** của riêng công việc đó.
- Từ công việc lập thẳng được phiếu xuất, phiếu hoàn, phiếu thu, phiếu chi, nhật ký, công việc con.

Mã công việc dùng mã định mức dự toán nhà nước (dạng AB.xxxxx, AD.xxxxx). Thanh trên sơ đồ **không kéo thả được** (bấm vào là mở chi tiết).

→ Mình: M12 (tiến độ, chi phí) và DS-7 (giá thành theo ngày) cần cho phép **xem một công việc như một trung tâm chi phí**: dự trù, thực tế theo ngày, vật tư – công – máy đã dùng, tiền đã chi. Cải tiến: cho kéo thả thanh tiến độ có xác nhận và ghi lịch sử; tự cảnh báo khi kéo làm trễ mốc hợp đồng.

### 2.2 Bảng tiến độ có đủ cột "giá trị thu được"
Thời gian kế hoạch, bắt đầu/kết thúc kế hoạch và thực tế, số ngày đã trôi qua, tiến độ kế hoạch, khối lượng kế hoạch cần đạt đến hôm nay, khối lượng thực tế, tiến độ thực tế, số ngày đạt theo khối lượng thực tế, chênh lệch khối lượng – tiến độ – số ngày so kế hoạch, tình trạng, đơn giá, thành tiền kế hoạch – thực tế – còn lại.
Tiện ích: giai đoạn; ba kiểu so baseline (hiện tại–thực tế, hiện tại–ban đầu, ban đầu–thực tế); tùy chỉnh cột; điều chỉnh kế hoạch; tính lại tiến độ; đọc tệp Excel dự toán; **chia sẻ bảng tiến độ**; nhập công việc, dự trù công việc, dự trù vật liệu từ Excel; xuất Excel và XML; sao chép thành dự án mẫu.
→ Mình (M12-3, M12-4): bổ sung các cột "cần đạt đến hôm nay" và "chênh lệch ngày"; chia sẻ bảng tiến độ chỉ đọc cho chủ đầu tư; lưu dự án thành mẫu.

### 2.3 Kế hoạch nhiều tầng
Ngoài tiến độ tổng còn: **kế hoạch thi công theo tháng** (chọn công việc), **kế hoạch tháng theo hợp đồng** (nhận thầu và giao thầu riêng), báo cáo **nhận thầu theo tuần**. → Mình: thêm kế hoạch tháng/tuần sinh từ tiến độ tổng, so thực hiện với kế hoạch kỳ.

### 2.4 Bộ báo cáo dựng sẵn: 48 báo cáo, 7 nhóm
- **Tiến độ (6):** báo cáo thi công (gộp nhật ký theo khoảng ngày), tiến độ công việc trong kỳ, tiến độ theo ngày, đánh giá tiến độ theo kế hoạch, báo cáo tuần (kết quả tuần và kế hoạch tuần tới), sản lượng thi công tháng.
- **Khối lượng (7):** theo dõi kế hoạch tháng; **so sánh bảng khối lượng giao – nhận** (đơn giá, khối lượng, thực hiện, nghiệm thu, thanh toán giữa nhận thầu và giao thầu); bảng phân giao khối lượng theo nhà thầu; sản lượng giao thầu theo tháng; theo dõi tiến độ nhận thầu (thi công – nghiệm thu – thanh toán với chủ đầu tư); **nhận thầu phát sinh** (so hợp đồng ban đầu và phụ lục); nhận thầu theo tuần.
- **Vật liệu (23):** tồn kho trong kỳ; vật liệu dùng theo công việc (theo ngày, trong kỳ), theo dự án, theo nhật ký khối lượng; tiến độ mua; chi tiết mua, nhập từng vật liệu; mua theo hạng mục; …
- **Nhân công (3), máy (2):** tình hình sử dụng; cần dùng theo dự trù; theo công việc.
- **Thu chi (2):** thu chi từng công việc; công việc phát sinh thu chi trong kỳ.
- **Đề xuất (6):** đề xuất mua/cấp vật tư và thiết bị, theo dõi tiến độ mua – nhập.

→ Mình: lập **danh mục báo cáo dựng sẵn** theo cùng các nhóm, mỗi báo cáo có xuất Excel. Ưu tiên: báo cáo tuần, sản lượng tháng, so sánh giao – nhận, phát sinh so hợp đồng, tồn kho trong kỳ. Cải tiến: mỗi số bấm ra chứng từ gốc; báo cáo tuần tự soạn nháp, người duyệt rồi gửi.

### 2.5 Màn hình cho lãnh đạo (toàn công ty)
- Ô số: giá trị hợp đồng, doanh thu, lợi nhuận, chi phí; số dự án, rủi ro, chậm tiến độ; **phát sinh**, sản lượng thực hiện, sản lượng nghiệm thu; **% đề nghị thanh toán trên sản lượng**.
- Biểu đồ doanh thu – chi phí và dòng tiền 12 tháng; **sơ đồ dòng chảy tiền** thu và chi (hợp đồng → nghiệm thu → đề nghị → tạm ứng → thu; chi → thầu phụ, nhà cung cấp → từng đối tác); nợ phải thu, phải trả tách quá hạn – trong hạn.
- 5 dự án giá trị cao nhất, 5 dự án phát sinh cao nhất, dự án công nợ lớn.
- Vật tư: ngân sách – đã mua – còn lại; xu hướng nhập – xuất; 10 vật tư ngân sách lớn nhất; giá trị mua theo nhà cung cấp.
- Tiến độ từng dự án dạng đồng hồ; **thư viện ảnh hiện trường theo ngày của mọi dự án**.
- Bảng tổng: mỗi dự án một dòng, ba khối chủ đầu tư – nhà thầu – nhà cung cấp.
- **Giám sát báo cáo nhật ký thi công** (dự án nào đã nộp, chưa nộp), tiến độ thanh toán chủ đầu tư, dự án theo quy trình.
- Trang đầu của mỗi người: việc hôm nay và quá hạn, lịch họp, đề xuất cần duyệt, phiếu thu chi cần duyệt, văn bản cần xử lý.

→ Mình (TQ, DS-8): thêm bảng theo dõi nộp nhật ký hằng ngày, thư viện ảnh hiện trường toàn công ty, nhóm "5 dự án cần chú ý", tỷ lệ đề nghị thanh toán trên sản lượng, biểu đồ dòng tiền. Số liệu mẫu của họ lộ điểm yếu (lợi nhuận gần bằng doanh thu vì chi phí không nhập đủ): mình phải ghi rõ "chưa đủ dữ liệu chi phí" thay vì hiện lợi nhuận ảo.

### 2.6 Việc khởi đầu dự án
- Trang dự án có **danh sách 5 bước khởi tạo** có đánh dấu (hợp đồng BOQ nhận thầu → bảng tiến độ → định mức vật tư → hợp đồng giao thầu → quỹ dự án) và khối **truy cập nhanh** (thêm nhật ký, phiếu nhập, phiếu xuất, nghiệm thu, thanh toán, phiếu thu, phiếu chi, đề xuất).
- Có dự án mẫu theo lĩnh vực (giao thông, nội thất, cơ điện), sao chép thành dự án thật.
- Thông tin dự án có vị trí trên bản đồ, nhóm dự án, lĩnh vực, giai đoạn, thành viên, người theo dõi.

→ Mình: thêm bước dẫn khởi tạo dự án và nút làm nhanh theo vai trò; dự án mẫu cầu và đường để 368 thử.

### 2.7 Vật tư, mua sắm (từ slide)
Quy trình: đề nghị mua → yêu cầu báo giá → chọn nhà cung cấp (giá, điều khoản, thời gian giao) → đơn mua → duyệt → giao hàng → **biên bản kiểm nhận** (số lượng, tình trạng, chất lượng; không đạt thì trả lại) → thanh toán. Có nhật ký **bàn giao vật tư** của chủ đầu tư theo lịch. Kiểm soát chứng từ, hóa đơn theo hợp đồng và tiến độ thanh toán.
→ Mình (M9): bổ sung so sánh báo giá, đánh giá nhà cung cấp, biên bản kiểm nhận khi nhập.

### 2.8 Hồ sơ dự án và trao đổi
Kho hồ sơ theo cây thư mục mẫu: pháp lý, hợp đồng, tiến độ, chi phí, tiêu chuẩn kỹ thuật, chất lượng, bản vẽ, làm rõ thiết kế, thay đổi, báo cáo, an toàn, hoàn công. Slide nêu ký số hồ sơ. Issues có xem dạng danh sách và dạng thẻ, lọc, cột trạng thái theo từng bên. Bảng phụ có ghi chú nhanh kèm ảnh, tệp.

## 3. Những thứ vẫn không thấy (khác biệt của mình còn nguyên)
Loại giá hợp đồng chi phối hồ sơ thanh toán; chế độ áp dụng theo ngày ký; liên danh; biểu mẫu thanh toán đủ để nộp; hồ sơ chất lượng, thí nghiệm, hồ sơ hoàn thành lập dần; trạm trộn, phiếu cân; an toàn lao động thành phân hệ; nối camera công trường; dùng khi mất mạng; che đơn giá theo vai trò; quy tắc pháp lý có mã, có trạng thái đối chiếu.

## 4. Việc cho hai luồng

Luồng B: khi soạn các đặc tả còn lại (DS-3, DS-5 đến DS-10), đọc tệp này và đưa các ý liên quan vào. Sau đó thêm vào cuối hàng đợi các việc lập trình sau (đặt mã theo phân hệ tương ứng, mỗi việc đủ nhỏ), kèm đoạn bổ sung ngắn vào đặc tả của phân hệ đó (docs/46, 47, 48 là đặc tả đã có: chỉ ghi ở mục "Điểm cần sửa ở đặc tả khác" của đặc tả mới và thêm việc cho luồng A):

1. Tiến độ: trang chi tiết công việc dạng trung tâm chi phí (2.1); kéo thả thanh có xác nhận, lịch sử, cảnh báo trễ mốc; cột "cần đạt đến hôm nay", "chênh lệch ngày"; chia sẻ chỉ đọc; lưu thành dự án mẫu (2.2).
2. Kế hoạch tháng, tuần sinh từ tiến độ tổng; so thực hiện với kế hoạch kỳ (2.3).
3. Danh mục báo cáo dựng sẵn, đợt 1 gồm 5 báo cáo ưu tiên (2.4).
4. Tổng quan lãnh đạo: theo dõi nộp nhật ký, thư viện ảnh toàn công ty, 5 dự án cần chú ý, tỷ lệ đề nghị thanh toán trên sản lượng, biểu đồ dòng tiền; nhãn "chưa đủ dữ liệu chi phí" (2.5).
5. Trang cá nhân "việc của tôi hôm nay": việc quá hạn, chờ tôi duyệt, nhắc hạn (2.5).
6. Bước dẫn khởi tạo dự án, nút làm nhanh theo vai trò, dự án mẫu cầu – đường (2.6).
7. Mua sắm: so sánh báo giá, đánh giá nhà cung cấp, biên bản kiểm nhận (2.7).
8. Hồ sơ dự án: cây thư mục mẫu là cấu hình; trạng thái theo từng bên ở đề trình và tồn tại (2.8).
9. Cổng cho bên ngoài (thầu phụ, nhà cung cấp, tư vấn giám sát, chủ đầu tư): nối với tài khoản ngoài M8-2.
10. AI đọc phiếu giấy (đề nghị mua vật tư, phiếu giao hàng) thành bản nháp trên phần mềm: gộp vào DS-8.

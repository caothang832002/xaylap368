# Đặc tả M21 — Sản lượng, giá thành theo ngày, năng suất, hao hụt vật tư và hiệu quả kinh doanh dự án

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-7). Nguồn: yêu cầu DS-7 (kế hoạch sản lượng, phân khai, thực tế từ nhật ký và nghiệm thu, hiệu quả kinh doanh từng dự án, hao hụt vật tư, kế hoạch huy động nguồn lực); bổ sung 27/11 sau khi học chức năng phần mềm cầu đường của Mỹ (giá thành theo ngày từ khối lượng, giờ công, giờ máy, vật tư trong ngày; năng suất thực tế lưu thành bộ số liệu tham khảo cho đấu thầu). Chỉ học chức năng, không chép giao diện hay câu chữ. Đây là **số liệu quản trị nội bộ** của 368, không phải sổ kế toán hay báo cáo nhà nước; chỗ nào chạm quy định thì gắn mã và để `CHUA-DOI-CHIEU`.

**Dùng lại, không làm lại**: khối lượng nhật ký đã xác nhận và hàm lũy kế của M2 (`diary-progress.ts`); giá trị nghiệm thu của M3 (`acceptance-calc.ts`, như bảng lũy kế M3 và ô "đã nghiệm thu phần 368" của tổng quan TQ-1); kỳ thanh toán chốt của M4; phần của 368 trong liên danh (`selfShare`, `jvAllocate` của `jv/joint-venture.ts`); thay đổi hợp đồng đã chấp thuận của M11; tiến độ, dự toán nội bộ, sổ chi phí của M12 (`docs/48`) — **M21 không tạo sổ chi phí thứ hai**; thẻ chấm công, giờ máy, tổ đội, điều động của M13 (`docs/49`); định mức vật tư, phiếu xuất, kiểm kê của M9 (`docs/45`); thư viện chỉ tiêu M18 (`docs/51`); module tiền `app/server/src/money`; lớp lọc phạm vi dự án và cách che trường đang có.

## 1. Mục tiêu
- Có **kế hoạch sản lượng** của từng dự án theo năm, quý, tháng, phân khai đến hạng mục (và dòng BOQ nếu muốn), có phiên bản và duyệt; cộng lên thành kế hoạch sản lượng của công ty. So **thực hiện** với kế hoạch theo ba thước đo rõ ràng: theo nhật ký đã xác nhận, theo nghiệm thu đã ký, theo thanh toán đã chốt — luôn tách **phần của 368**.
- Có **hiệu quả kinh doanh từng dự án**: doanh thu phần 368 trừ chi phí (vật tư, nhân công, máy, thầu phụ, chi phí chung, tài chính — lấy đúng từ sổ chi phí M12), ra lãi gộp và tỷ suất theo dự án, hạng mục, tháng; có dự báo đến cuối dự án; chốt số hằng tháng.
- Có **giá thành theo ngày**: mỗi tối, từ khối lượng nhật ký đã xác nhận, giờ công, giờ máy đã duyệt và vật tư xuất trong ngày, ra hao phí và đơn giá thực tế cho mỗi đơn vị khối lượng của từng dòng công việc, so với dự toán nội bộ và định mức hao phí; lệch thì báo chỉ huy trưởng ngay trong ngày (chỉ huy trưởng thấy hao phí, không thấy tiền nếu không có quyền).
- Có **năng suất thực tế** theo loại công việc, tổ đội, loại máy; khi kết thúc một hạng mục thì lưu thành **bộ số liệu tham khảo** đã duyệt để phòng kế hoạch dùng khi lập giá dự thầu (M17-3).
- Có **hao hụt vật tư** theo vật tư, hạng mục, tháng (đã xuất ròng so với được phép theo định mức, cộng chênh lệch kiểm kê), có ngưỡng và cảnh báo.
- Có **kế hoạch huy động nguồn lực**: từ kế hoạch sản lượng và năng suất ra nhu cầu công, ca máy, vật tư theo tháng, tuần; so với điều động của M13 để thấy thiếu, thừa.

## 2. Phạm vi
- Có: danh mục loại công việc và gắn dòng BOQ; định mức hao phí nội bộ (giờ công, giờ máy trên một đơn vị khối lượng); kế hoạch sản lượng có phiên bản, duyệt, phân khai, khởi tạo từ tiến độ M12; mục tiêu sản lượng năm của công ty; sản lượng thực hiện theo ba thước đo, phần 368; báo cáo kế hoạch – thực hiện; hiệu quả kinh doanh theo dự án, hạng mục, khoản mục, tháng, dự báo cuối, chốt kỳ; giá thành theo ngày và cảnh báo; năng suất thực tế; bộ số liệu tham khảo và hàm tra cứu cho M17-3; hao hụt vật tư; kế hoạch huy động nguồn lực và kế hoạch vật tư tháng (gợi ý); xuất Excel; thêm chỉ tiêu vào thư viện M18.
- Không có ở bản này: ghi nhận doanh thu theo chuẩn mực kế toán (M21 là số quản trị; đối chiếu với sổ kế toán qua M15, đề xuất PL-64); báo cáo thống kê sản lượng xây dựng gửi cơ quan thống kê (đề xuất PL-65, chưa làm biểu); năng suất **từng người** (chỉ đến tổ đội — mục 4.6, PL-17); tự tạo đề xuất vật tư hay điều động từ kế hoạch huy động (chỉ gợi ý, người lập bấm tạo ở M9, M13); phân bổ chi phí chung công ty về dự án (chỉ chi phí đã ghi vào sổ của dự án); tối ưu hóa nguồn lực tự động; dự báo bằng AI (DS-8).

## 3. Dữ liệu
Tên gợi ý; tiền `BigInt` đồng, khối lượng và giờ `Decimal(20,4)`, hao phí trên một đơn vị `Decimal(20,6)` như định mức M9 (`NORM_SCALE`), tỷ lệ phần vạn (mục 4.2 `docs/40`). Mọi bảng có `projectId` khi thuộc dự án.

### 3.1 Loại công việc và định mức hao phí nội bộ
- **Loại công việc** (`WorkType`): cây dùng chung toàn công ty, cấu hình; mã, tên, đơn vị chuẩn (m³, m², tấn, m, cái…), nhóm (ví dụ nền đường, mặt đường, cầu — mố trụ, cầu — kết cấu nhịp, cống, an toàn giao thông, khác), trạng thái. Phần mềm nạp **một bộ khung rỗng chỉ có các nhóm** làm ví dụ; danh sách loại công việc do phòng kỹ thuật, phòng kế hoạch 368 nhập (không tự đặt theo trí nhớ danh mục định mức nhà nước).
- **Gắn dòng BOQ với loại công việc** (`BoqLineWorkType`): hợp đồng, `boqLineKey`, loại công việc, hệ số quy đổi đơn vị (mặc định 1 — khi đơn vị dòng BOQ khác đơn vị chuẩn của loại công việc, người gắn nhập hệ số), người gắn. Một dòng BOQ một loại công việc. Gợi ý gắn theo tên và mã trùng với các dòng đã gắn ở dự án khác (chỉ gợi ý, người xác nhận).
- **Định mức hao phí nội bộ** (`ProductivityNorm`, có hiệu lực từ ngày): phạm vi (loại công việc toàn công ty, hoặc riêng một dòng BOQ của một hợp đồng — ghi đè), hao phí nhân công (giờ công trên một đơn vị chuẩn), hao phí máy theo **loại máy** (giờ máy hoặc ca trên một đơn vị — nhiều dòng), nguồn số liệu (`NHAP_TAY`, `BO_THAM_KHAO` + mã bộ số liệu mục 3.5), ghi chú, người lập, người duyệt. Hao phí vật tư **không** lưu ở đây: dùng định mức vật tư của M9 (`MaterialNorm`).

### 3.2 Kế hoạch sản lượng
- **Kế hoạch sản lượng** (`OutputPlan`): dự án, hợp đồng (hợp đồng nhận thầu; tùy chọn khi dự án chỉ có một), năm, phiên bản (0 = ban đầu, các bản điều chỉnh), trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `HUY`), ngày hiệu lực, lý do điều chỉnh (bắt buộc từ phiên bản 1; chọn được thay đổi M11 làm căn cứ), người lập, người duyệt.
- **Dòng kế hoạch** (`OutputPlanLine`): kế hoạch, tháng (1–12), hạng mục WBS (`WbsNode`; trống = chung toàn dự án), dòng BOQ (`boqLineKey`, tùy chọn), khối lượng kế hoạch (tùy chọn, bắt buộc khi có dòng BOQ), **giá trị kế hoạch** (đồng, theo đơn giá hợp đồng nhận thầu; khi có dòng BOQ thì máy chủ tự tính = khối lượng × đơn giá của phiên bản hợp đồng hiệu lực ngày đầu tháng, làm tròn theo quy tắc làm tròn của hợp đồng `roundingRuleOf`; khi chỉ có hạng mục thì người lập nhập), tổ đội dự kiến (tùy chọn, `Crew` của M13), ghi chú. Quý và năm là phép cộng các tháng, không lưu.
- **Mục tiêu sản lượng công ty** (`CompanyOutputTarget`): năm, tháng (tùy chọn — trống là cả năm), giá trị mục tiêu, người lập, người duyệt (ban giám đốc). Không bắt buộc bằng tổng kế hoạch các dự án; báo cáo hiện cả hai và phần chênh.

### 3.3 Hiệu quả kinh doanh
- **Không lưu số trong kỳ**: doanh thu, chi phí, lãi tính khi xem từ phân hệ gốc (mục 4.3).
- **Chốt hiệu quả tháng** (`ProfitSnapshot`): dự án, tháng, cơ sở doanh thu dùng khi chốt (mục 4.3), trạng thái (`DA_CHOT`, `HUY_CHOT`), người chốt, thời điểm, lý do hủy chốt. **Dòng chốt** (`ProfitSnapshotLine`): hạng mục WBS (trống = chung), khoản mục chi phí (`CostCode` của M12; trống = dòng doanh thu), số trong tháng, lũy kế đến cuối tháng. Sau khi chốt, số liệu gốc có đổi cũng không đổi bản chốt (hiện chú thích "số gốc đã đổi sau khi chốt", như M18).
- **Cấu hình theo hợp đồng** (`ContractRevenueSetting`): hợp đồng nhận thầu, đơn giá hợp đồng **đã gồm thuế GTGT hay chưa** (mặc định: theo cờ thuế của kỳ thanh toán M4 — xem mục 9 điểm 1), thuế suất để tách (phần vạn, **không có mặc định**, kế toán nhập theo hợp đồng), người sửa. Chưa nhập thì báo cáo hiện doanh thu theo đơn giá hợp đồng kèm nhãn "chưa tách thuế GTGT — không so được trực tiếp với chi phí trước thuế".

### 3.4 Giá thành theo ngày
- **Bảng giá thành ngày** (`DailyUnitCost`, bảng tính sẵn, dựng lại được từ nguồn): dự án, ngày, dòng BOQ (hoặc hạng mục khi nguồn không có dòng BOQ), loại công việc, khối lượng ngày (nhật ký đã xác nhận, quy đổi đơn vị chuẩn), giờ công, công, giờ máy theo loại máy, vật tư xuất ròng theo vật tư (lượng), tiền nhân công, tiền máy, tiền vật tư (đều lấy từ bút toán sổ chi phí M12 của ngày đó gắn dòng đó), hao phí thực tế trên một đơn vị (giờ công/đv, giờ máy/đv theo loại máy, vật tư/đv), đơn giá trực tiếp thực tế (đồng/đv), dự toán nội bộ trên một đơn vị (từ `CostBudgetLine` có `boqLineKey` của M12), định mức hao phí (mục 3.1 và M9), mức lệch, cờ thiếu số liệu (`THIEU_KHOI_LUONG` — có giờ, có vật tư mà chưa có khối lượng xác nhận; `THIEU_GIO` — có khối lượng mà không có giờ công đã duyệt), thời điểm tính.
- Cần thêm cột `boqLineKey` (tùy chọn) vào `CostEntry` của M12 để bút toán nhân công, máy, kho xuất mang theo dòng BOQ của nguồn (thẻ chấm công và dòng phiếu xuất đã có dòng BOQ) — xem mục 10.

### 3.5 Năng suất và bộ số liệu tham khảo
- **Năng suất không lưu riêng** trong kỳ: tính khi xem từ bảng giá thành ngày và thẻ chấm công (mục 4.6).
- **Bộ số liệu tham khảo** (`ProductivityReferenceSet`): mã, loại công việc, dự án nguồn, hạng mục nguồn (tùy chọn), khoảng ngày số liệu, trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `NGUNG_DUNG`), điều kiện thi công (chữ: địa chất, mùa, biện pháp, cự ly — người lập ghi), người lập, người duyệt. **Số liệu của bộ** (`ProductivityReferenceValue`): loại chỉ số (`GIO_CONG_TREN_DV`, `GIO_MAY_TREN_DV` + loại máy, `VAT_TU_TREN_DV` + vật tư, `DON_GIA_TRUC_TIEP` — đồng/đv kèm tháng giá), giá trị, tổng khối lượng làm căn cứ, **số ngày có số liệu** (độ tin cậy), số ngày bị loại và lý do. Bộ đã duyệt không sửa; sai thì ngừng dùng và lập bộ mới.

### 3.6 Hao hụt vật tư
- **Hao hụt cho phép** (`MaterialLossAllowance`, cấu hình, có hiệu lực từ ngày): vật tư hoặc nhóm vật tư, tỷ lệ cho phép (phần vạn), cờ "định mức M9 đã gồm hao hụt" (mặc định **có** — tức không cộng thêm; 368 xác nhận, mục 9). Trống thì dùng ngưỡng vượt định mức của M9 (mức 1, mức 2) để tô màu.
- Số hao hụt không lưu: tính khi xem từ M9 (mục 4.7). Chốt hiệu quả tháng không chụp hao hụt; kỳ chốt riêng của hao hụt không có ở bản này.

### 3.7 Kế hoạch huy động nguồn lực
- **Không lưu nhu cầu**: tính khi xem từ kế hoạch sản lượng đã duyệt × định mức hao phí (mục 4.8).
- **Ghi chú điều phối** (`ResourcePlanNote`, tùy chọn): dự án, tháng hoặc tuần, đối tượng (nghề, loại máy, vật tư), nội dung (ví dụ "cần thêm 1 máy lu từ tuần 2"), người ghi, trạng thái (`MO`, `DA_XU_LY` + liên kết điều động M13 hoặc đề xuất vật tư M9 đã tạo).

### 3.8 Cấu hình
`AppSetting` khóa `sanLuong`:
- cơ sở doanh thu mặc định cho hiệu quả kinh doanh (`NGHIEM_THU` mặc định, `THANH_TOAN_CHOT`, `NHAT_KY_XAC_NHAN`);
- giờ tính giá thành ngày (mặc định 20:00 giờ Việt Nam) và tính lại khi có sự kiện (nhật ký được xác nhận, thẻ chấm công được duyệt, phiếu xuất ghi sổ) — mặc định bật;
- ngưỡng lệch giá thành ngày (mặc định vàng khi hao phí hoặc đơn giá thực tế vượt định mức, dự toán từ 10%, đỏ từ 20%), số ngày lệch liên tiếp mới báo (mặc định 1), khối lượng tối thiểu để đánh giá (mặc định: bỏ qua ngày có khối lượng dưới 5% khối lượng bình quân ngày của dòng đó, tránh báo nhầm khi mới làm thử);
- ngưỡng sản lượng tháng dưới kế hoạch (mặc định nhắc khi đến ngày 20 mà thực hiện theo nhật ký dưới 50% kế hoạch tháng);
- tỷ suất lãi gộp tối thiểu để tô màu (mặc định **trống** — không tô; 368 nhập);
- tầm nhìn kế hoạch huy động (mặc định 3 tháng; chia tuần cho 4 tuần đầu).

## 4. Quy tắc

### 4.1 Kế hoạch sản lượng
- Lập tay, nhập Excel (mẫu tải về: tháng, mã hạng mục, mã dòng BOQ, khối lượng, giá trị, mã tổ đội; dùng bộ đọc Excel của M1 `boq/readers`, lỗi theo dòng bằng tiếng Việt), hoặc **khởi tạo từ tiến độ M12**: với mỗi dòng khối lượng của công việc tiến độ (`ScheduleTaskQuantity`), chia khối lượng kế hoạch cho các tháng theo **số ngày làm việc** của công việc rơi vào từng tháng (cùng lịch làm việc và cách tuyến tính của M12 mục 4.2), hạng mục theo công việc. Phần chia lẻ dồn vào tháng cuối của công việc. Đây là cách chia do phần mềm chọn, chỉ là điểm khởi đầu, người lập sửa.
- Kiểm tra (cảnh báo, không chặn): tổng khối lượng kế hoạch của một dòng BOQ (lũy kế các năm, cộng khối lượng đã thực hiện các năm trước) vượt khối lượng hợp đồng hiện hành; tháng kế hoạch ngoài thời hạn hợp đồng (ngày mốc hiện hành M11); dòng BOQ đang bị lệnh dừng thi công (M2).
- Người lập không tự duyệt; duyệt theo luồng duyệt chung M14 (loại mới `KE_HOACH_SAN_LUONG`) khi có, tạm thời giám đốc dự án duyệt. Phiên bản đã duyệt không sửa; điều chỉnh = phiên bản mới có lý do. So sánh luôn ghi rõ đang so với phiên bản nào (mặc định bản đã duyệt hiệu lực mới nhất; chọn được phiên bản 0 để so với kế hoạch gốc).
- Kế hoạch công ty = Σ kế hoạch đã duyệt của các dự án theo tháng (phần 368 — mục 4.2), cạnh mục tiêu công ty.

### 4.2 Sản lượng thực hiện (ba thước đo, không công thức mới ngoài phép nhân khối lượng × đơn giá)
- **Theo nhật ký** (`NHAT_KY`): Σ khối lượng các dòng nhật ký **đã xác nhận** có ngày trong kỳ × đơn giá dòng BOQ của **phiên bản hợp đồng hiệu lực tại ngày nhật ký** (cùng cách chọn phiên bản như M9 mục "ngày xét"), mỗi dòng nhật ký làm tròn một lần theo quy tắc làm tròn của hợp đồng (`lineAmount`, `roundingRuleOf`). Dòng nhật ký không gắn dòng BOQ: không có giá trị, đếm vào "khối lượng chưa gắn dòng BOQ".
- **Theo nghiệm thu** (`NGHIEM_THU`): giá trị các biên bản nghiệm thu được tính là đạt (`countsAsAccepted`) có ngày ký trong kỳ, cùng cách tính với bảng lũy kế M3 và ô "đã nghiệm thu" của TQ-1 — dùng chung một hàm, không viết lại.
- **Theo thanh toán** (`THANH_TOAN_CHOT`): giá trị được chấp nhận của các kỳ thanh toán hợp đồng nhận thầu `DA_CHOT` có ngày chốt trong kỳ (M4), trước thu hồi tạm ứng và giữ lại; phát sinh, điều chỉnh giá của kỳ (M11) tính vào.
- **Phần 368**: hợp đồng liên danh thì mỗi thước đo lấy phần của 368 bằng hàm phân chia liên danh có sẵn (`selfShare`/`jvAllocate`, như TQ-1 và M18 `THU_TIEN_KY`); hợp đồng không liên danh thì bằng toàn bộ. Màn hình luôn ghi "phần 368".
- **Trong đó giao thầu phụ** (chỉ để hiện, không trừ): giá trị kỳ thầu phụ chốt trong kỳ (M4, đơn giá giao thầu), dưới quyền `XEM_DON_GIA_GIAO_THAU`. Sản lượng tự làm theo đơn giá nhận thầu không tính ở bản này vì dòng giao thầu chưa nối dòng BOQ nhận thầu (mục 9 điểm 4).
- Thuế: cả ba thước đo theo đơn giá hợp đồng như M3, M4 đang tính; tách thuế chỉ ở hiệu quả kinh doanh (mục 4.3).
- Báo cáo kế hoạch – thực hiện: theo tháng, quý, năm; theo dự án, hạng mục, dòng BOQ; cột kế hoạch (phiên bản đang so), ba thước đo thực hiện, % hoàn thành kế hoạch = thực hiện ÷ kế hoạch (phần vạn, làm tròn một lần), lũy kế từ đầu năm và từ đầu dự án. Thước đo dùng để tính % mặc định là `NHAT_KY` (cấu hình được). Ô thực hiện bấm ra danh sách nhật ký, biên bản, kỳ thanh toán gốc.
- Nhắc: đến ngày cấu hình (mặc định 20) mà % hoàn thành kế hoạch tháng theo nhật ký dưới ngưỡng → nhắc loại mới `SAN_LUONG` cho giám đốc dự án, chỉ huy trưởng (một lần mỗi tháng mỗi dự án).

### 4.3 Hiệu quả kinh doanh
- **Doanh thu phần 368** trong kỳ = sản lượng theo **cơ sở doanh thu** của cấu hình (mặc định `NGHIEM_THU`), phần 368 (mục 4.2). Khi hợp đồng có cấu hình thuế (mục 3.3) với đơn giá đã gồm thuế thì doanh thu trước thuế = giá trị × 10.000 ÷ (10.000 + thuế suất), làm tròn một lần mỗi kỳ mỗi hợp đồng, nửa lên đến đồng (`roundMoney`, ghi rõ trong mã). Thuế suất do kế toán nhập, phần mềm không có mặc định.
- **Chi phí** trong kỳ = tổng sổ chi phí M12 (`CostEntry`) của dự án có ngày trong kỳ, theo khoản mục và hạng mục — đúng số của báo cáo dự toán – thực tế M12, không công thức mới. Chi phí chung công ty không phân bổ về dự án ở bản này.
- **Lãi gộp** = doanh thu − chi phí; **tỷ suất lãi gộp** = lãi gộp ÷ doanh thu (phần vạn, làm tròn một lần; doanh thu bằng 0 thì để trống). Theo tháng, lũy kế năm, lũy kế từ đầu dự án; theo hạng mục (doanh thu theo hạng mục của dòng BOQ, chi phí theo hạng mục của bút toán; bút toán không có hạng mục vào dòng "Chung toàn dự án" — tổng các hạng mục luôn bằng tổng dự án).
- Vì doanh thu theo nghiệm thu thường đi sau chi phí, màn hình luôn hiện thêm cột **"sản lượng theo nhật ký"** cạnh doanh thu và ghi rõ cơ sở đang dùng. Phần mềm không tự ghi doanh thu dở dang.
- **Dự báo cuối dự án** (chỉ để tham khảo, ghi rõ cách tính): doanh thu dự kiến = giá trị hợp đồng phần 368 hiện hành (phiên bản hiệu lực) + phát sinh đã chấp thuận chưa vào phụ lục (M11) (tách thuế như trên); chi phí dự kiến hiện **hai cột**: theo dự toán nội bộ đã duyệt hiện hành và theo dự báo cuối của M12 (thực tế + cam kết); lãi dự kiến theo từng cột.
- **Chốt tháng**: người có `HIEU_QUA_CHOT` chốt từng dự án từng tháng sau khi khóa kỳ quản trị M15-3 (khi có; chưa có thì chốt tự do); chụp số mục 3.3. Hủy chốt có lý do. Báo cáo tháng đã chốt đọc từ bản chốt, tháng chưa chốt tính trực tiếp và ghi "chưa chốt".
- Cảnh báo (chỉ hiện ở màn hình hiệu quả, cho người có quyền): lãi gộp lũy kế âm; tỷ suất dưới ngưỡng cấu hình (khi 368 nhập); chi phí lũy kế vượt doanh thu dự kiến theo dự báo.

### 4.4 Giá thành theo ngày
- Phạm vi: chi phí **trực tiếp tự làm** — nhân công (`CHAM_CONG`), máy của 368 (`CA_MAY`), vật tư xuất kho (`KHO_XUAT`) gắn dòng BOQ. Thầu phụ, máy thuê (đi qua hóa đơn, không theo ngày), chi phí chung không vào giá thành ngày; màn hình ghi rõ "giá thành trực tiếp tự làm".
- Mỗi dự án, mỗi ngày, mỗi dòng BOQ có hoạt động:
  - khối lượng ngày = Σ dòng nhật ký **đã xác nhận** của ngày đó gắn dòng BOQ (mọi ca), quy đổi đơn vị chuẩn theo hệ số mục 3.1;
  - giờ công, giờ máy = Σ phân bổ trên thẻ chấm công **đã duyệt** của ngày đó gắn dòng BOQ (M13);
  - vật tư = Σ dòng phiếu xuất đã ghi sổ có ngày chứng từ là ngày đó gắn dòng BOQ, trừ phiếu hoàn (M9); không tính xuất cấp hộ thầu phụ (như M12 mục 4.5);
  - tiền = Σ bút toán sổ chi phí M12 của các nguồn trên có ngày đó và `boqLineKey` đó (cùng số tiền với sổ, không tính lại);
  - hao phí trên đơn vị = lượng ÷ khối lượng ngày (6 chữ số lẻ, làm tròn một lần); đơn giá trực tiếp thực tế = tiền ÷ khối lượng ngày (làm tròn một lần đến đồng, nửa lên).
- So sánh: hao phí nhân công, máy với **định mức hao phí nội bộ** hiệu lực tại ngày (mục 3.1, riêng dòng BOQ ưu tiên hơn loại công việc); vật tư với **định mức vật tư M9** (cộng hao hụt cho phép nếu cờ mục 3.6 là "chưa gồm"); đơn giá trực tiếp với **dự toán nội bộ trên một đơn vị** của dòng (M12, chỉ khi dòng dự toán có `boqLineKey` và khối lượng). Không có định mức, dự toán thì không đánh giá, hiện "chưa có định mức" hoặc "chưa có dự toán theo dòng".
- **Lũy kế đến ngày**: cùng phép tính trên tổng từ ngày đầu tiên của dòng — dùng để đánh giá ổn định hơn một ngày lẻ; màn hình hiện cả ngày và lũy kế.
- **Ngày có cờ thiếu số liệu** không đánh giá lệch, hiện cờ để chỉ huy trưởng nhắc người nhập (ví dụ có giờ công mà nhật ký chưa xác nhận). Khi nhật ký được xác nhận hoặc thẻ được duyệt muộn, ngày đó được tính lại; đính chính nhật ký, thẻ chấm công, phiếu kho cũng tính lại các ngày liên quan.
- **Báo lệch trong ngày**: sau lần tính lúc giờ cấu hình (và khi có sự kiện), dòng lệch đỏ (hoặc vàng liên tiếp đủ số ngày cấu hình) tạo nhắc loại `SAN_LUONG` cho chỉ huy trưởng và giám đốc dự án của dự án: nội dung **chỉ có hao phí** (ví dụ "Bê tông mố M1: 1,9 giờ công/m³, định mức 1,4 — vượt 36%") cho người không có `CHI_PHI_XEM`; người có `CHI_PHI_XEM` thấy thêm đơn giá và tiền lệch. Một dòng một ngày một nhắc.
- Bảng `DailyUnitCost` là bảng tính sẵn: có lệnh dựng lại cho một dự án, một khoảng ngày; kết quả dựng lại phải trùng bảng đang có (kiểm thử 9).

### 4.5 Định mức hao phí nội bộ
- Lập tay; nhập Excel (mẫu: mã loại công việc hoặc mã dòng BOQ, giờ công/đv, loại máy, giờ máy/đv); hoặc **lấy từ bộ số liệu tham khảo** đã duyệt (ghi nguồn). Người lập không tự duyệt (`NANG_SUAT_DUYET`). Bản đã duyệt không sửa; thay đổi = bản mới có hiệu lực từ ngày.
- Đây là định mức quản trị nội bộ của 368, không phải định mức dự toán của nhà nước (PL-51 nếu sau này cần đối chiếu).

### 4.6 Năng suất thực tế
- Theo **loại công việc** (gộp mọi dòng BOQ gắn loại đó, quy đổi đơn vị chuẩn), theo **dự án**, khoảng ngày chọn: năng suất nhân công = khối lượng ÷ công (đv/công) và nghịch đảo hao phí (giờ công/đv); năng suất máy theo loại máy = khối lượng ÷ giờ máy chạy (đv/giờ máy); tỷ lệ giờ máy chờ trên giờ máy có mặt (M13). Chỉ dùng ngày không có cờ thiếu số liệu.
- Theo **tổ đội**: chỉ tính khi xác định được khối lượng của tổ — (a) thẻ chấm công của tổ có ghi khối lượng trong ngày (`TimesheetQuantity` của M13), hoặc (b) trong ngày chỉ một tổ có giờ trên dòng BOQ đó thì toàn bộ khối lượng nhật ký của dòng tính cho tổ. Nhiều tổ cùng làm mà không ghi khối lượng tổ thì **không chia** (không tự chia theo giờ), hiện "không tách được theo tổ".
- Theo **máy**: tương tự, máy chạy một mình trên dòng trong ngày thì tính cho máy đó; không thì chỉ tính theo loại máy.
- **Không tính năng suất từng người** ở bản này (PL-17; đánh giá cá nhân là việc của M20 theo quy chế của 368, PL-63).
- Màn hình so năng suất thực tế với định mức hao phí nội bộ và với các bộ số liệu tham khảo cùng loại công việc.

### 4.7 Bộ số liệu tham khảo
- **Khi kết thúc một hạng mục** (tiến độ M12 đạt 100% với mọi công việc của hạng mục, hoặc người có `NANG_SUAT_SUA` bấm "kết thúc hạng mục"): phần mềm **đề xuất** bộ số liệu nháp cho mỗi loại công việc có trong hạng mục, từ toàn bộ ngày có số liệu đầy đủ của hạng mục: tổng khối lượng, hao phí giờ công/đv, giờ máy/đv theo loại máy, vật tư/đv, đơn giá trực tiếp (kèm tháng giá — tháng giữa của khoảng số liệu), số ngày có số liệu.
- Người lập xem từng ngày, **loại ngày bất thường có lý do** (ví dụ "ngày mưa, máy chờ"), ghi điều kiện thi công, trình duyệt; người duyệt (`NANG_SUAT_DUYET`) khác người lập. Chỉ bộ `DA_DUYET` mới xuất hiện cho đấu thầu.
- **Hàm tra cứu cho M17-3** (`referenceFor(workTypeId, kind, materialId?/machineType?)`): trả danh sách bộ đã duyệt cùng loại công việc (tên công trình, khoảng ngày, giá trị, số ngày có số liệu, điều kiện thi công), mới nhất trước. Giá trị tiền chỉ trả cho người có `CHI_PHI_XEM`; người lập giá dự thầu nên dùng **hao phí** × giá hiện tại của bảng giá phương án (M17) — màn hình M17 ghi nhắc này. Chưa có bộ nào thì trả rỗng và M17 hiện "chưa có số liệu thực tế" (đúng như `docs/51` M17.4).
- Bộ của dự án liên danh hay thầu phụ làm: chỉ lấy phần tự làm của 368 (tổ `CUA_368` và tổ khoán có thẻ chấm công); tổ thầu phụ có chấm công vẫn tính năng suất nhưng bộ số liệu ghi rõ "có tổ thầu phụ".

### 4.8 Hao hụt vật tư
- Theo dự án, vật tư, hạng mục, tháng (hoặc khoảng ngày): **được phép** = định mức vật tư M9 × khối lượng nhật ký đã xác nhận (đúng hàm của M9-2 `norm-queries`, không viết lại), cộng hao hụt cho phép khi cờ mục 3.6 là "chưa gồm"; **đã xuất ròng** = xuất − hoàn (M9, không tính cấp hộ thầu phụ); **hao hụt thi công** = đã xuất ròng − được phép − tồn hiện trường chưa dùng (khi có kiểm kê hiện trường gần nhất; không có thì bỏ qua số tồn và ghi "chưa trừ tồn hiện trường"); **tỷ lệ** = hao hụt ÷ được phép (phần vạn).
- **Hao hụt kho** = chênh lệch kiểm kê (phiếu `KIEM_KE` của M9: thực tế − sổ) theo kho của dự án trong kỳ, tách riêng với hao hụt thi công.
- Giá trị hao hụt (theo giá xuất của sổ kho M9) chỉ cho người có `CHI_PHI_XEM`; thủ kho, chỉ huy trưởng thấy lượng và tỷ lệ.
- Dòng vật tư không gắn dòng BOQ hoặc chưa có định mức: hiện lượng xuất, không tính tỷ lệ (như bảng đối chiếu M9).
- Cảnh báo: tỷ lệ hao hụt vượt hao hụt cho phép (hoặc vượt ngưỡng mức 2 của M9 nếu chưa cấu hình) theo tháng → nhắc `SAN_LUONG` cho chỉ huy trưởng, phòng vật tư; chênh lệch kiểm kê âm vượt hao hụt cho phép → nhắc cho phòng vật tư, kế toán. Không chặn gì (chặn xuất vượt định mức đã có ở M9).
- Bảng này **không thay** bảng đối chiếu định mức của M9 (theo từng cặp dòng BOQ – vật tư, để duyệt xuất); M21 là bảng tổng hợp theo tháng, hạng mục, có tồn hiện trường và kiểm kê, để xem xu hướng.

### 4.9 Kế hoạch huy động nguồn lực
- Từ kế hoạch sản lượng đã duyệt của tầm nhìn (mặc định 3 tháng, 4 tuần đầu chia tuần theo số ngày làm việc như mục 4.1): với mỗi dòng có dòng BOQ (hoặc loại công việc), **nhu cầu công** = khối lượng kế hoạch × giờ công/đv ÷ số giờ một công (cấu hình M13); **nhu cầu giờ máy theo loại máy** = khối lượng × giờ máy/đv; **nhu cầu vật tư** = khối lượng × định mức vật tư M9. Nguồn hao phí chọn được: định mức nội bộ (mặc định), năng suất thực tế 30 ngày gần nhất của dự án, hoặc một bộ tham khảo. Dòng kế hoạch chỉ có giá trị, không có khối lượng: không tính, hiện "kế hoạch chưa có khối lượng".
- **Khả năng đáp ứng**: số công có thể = Σ công nhân được điều động ở dự án (M13, theo nghề nếu định mức có nghề — bản này gộp) × số ngày làm việc × số giờ một ca ÷ số giờ một công; giờ máy có thể theo loại máy = số máy được điều động × ngày làm việc × giờ chạy bình quân một ngày (cấu hình, mặc định 8). Phần chênh = có thể − nhu cầu; âm thì tô đỏ "thiếu".
- **Kế hoạch vật tư tháng** (bổ sung chỗ M9-2 ghi "chưa làm"): nhu cầu vật tư theo tháng cạnh tồn kho dự án và đề xuất đang chờ (M9-3); nút "Tạo đề xuất vật tư" mở form đề xuất M9 điền sẵn (người lập sửa và gửi theo luồng M9; không tự gửi).
- Bảng điều phối M13 có thêm hàng **"nhu cầu"** theo loại máy và tổ (đọc từ hàm của M21), để phòng thiết bị thấy tuần nào thiếu máy.

### 4.10 Che và phạm vi
- Mọi truy vấn qua lớp lọc phạm vi dự án có sẵn. Báo cáo công ty (tổng các dự án) chỉ cho vai trò toàn công ty.
- Khối lượng, hao phí, năng suất, tỷ lệ hao hụt: `DU_AN_XEM`. Giá trị sản lượng và kế hoạch theo đơn giá nhận thầu: `SAN_LUONG_XEM`. Doanh thu, chi phí, lãi, giá thành bằng tiền, giá trị hao hụt, tiền trong bộ tham khảo: `HIEU_QUA_XEM` hoặc `CHI_PHI_XEM` như ghi ở từng mục. Người không có quyền: máy chủ trả `null`, màn hình ghi "không được xem" (như TQ-1, M12, M13). Giá trị giao thầu: thêm `XEM_DON_GIA_GIAO_THAU`.
- Xuất Excel đi qua cùng lớp che; truy cập báo cáo hiệu quả và xuất Excel ghi vào nhật ký truy cập (M8-2).

### 4.11 Pháp lý
- M21 không có quy tắc chặn; không có quy tắc nào ở `CHAN`.
- PL-17 (dữ liệu cá nhân): không tính năng suất từng người; năng suất tổ không gắn tên người trong bộ số liệu tham khảo.
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, đều `CHUA-DOI-CHIEU`):
  - **PL-64** Ghi nhận doanh thu, chi phí của hợp đồng xây dựng theo chuẩn mực và chế độ kế toán doanh nghiệp (khi đối chiếu số quản trị của M21 với sổ kế toán, qua M15) — căn cứ: chuẩn mực kế toán về hợp đồng xây dựng và chế độ kế toán doanh nghiệp hiện hành, **chưa xác định số hiệu**. M21 ghi rõ trên mọi màn hình hiệu quả: "số quản trị, không phải số kế toán".
  - **PL-65** Báo cáo thống kê định kỳ của doanh nghiệp xây dựng (giá trị sản xuất, sản lượng) gửi cơ quan thống kê — căn cứ: Luật Thống kê và chế độ báo cáo thống kê hiện hành, **chưa xác định số hiệu**. M21 chưa làm biểu báo cáo; khi có văn bản gốc trong `docs/van-ban-goc/` mới thêm việc.

## 5. Quyền
Không thêm vai trò mới (vai trò `PHONG_KE_HOACH` do M17-1 thêm; nếu M17-1 chưa xong khi làm M21-1 thì M21-1 thêm vai trò này đúng như `docs/51`). Quyền mới trong `permissions.ts`:

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `SAN_LUONG_XEM` | Xem giá trị sản lượng kế hoạch và thực hiện (theo đơn giá nhận thầu) trong phạm vi | Chỉ huy trưởng, Giám đốc dự án, Phòng kế hoạch, Phòng hợp đồng, Kế toán, Kế toán trưởng, Ban giám đốc |
| `SAN_LUONG_KE_HOACH_SUA` | Lập, nhập, khởi tạo, điều chỉnh kế hoạch sản lượng dự án | Chỉ huy trưởng, Giám đốc dự án, Phòng kế hoạch |
| `SAN_LUONG_KE_HOACH_DUYET` | Duyệt kế hoạch sản lượng dự án (người lập không tự duyệt); lập, duyệt mục tiêu công ty (chỉ Ban giám đốc) | Giám đốc dự án, Ban giám đốc |
| `HIEU_QUA_XEM` | Xem doanh thu, chi phí, lãi gộp, dự báo cuối, bản chốt | Giám đốc dự án, Kế toán trưởng, Ban giám đốc |
| `HIEU_QUA_CHOT` | Chốt, hủy chốt hiệu quả tháng; nhập cấu hình thuế của hợp đồng | Kế toán trưởng |
| `NANG_SUAT_SUA` | Loại công việc, gắn dòng BOQ, định mức hao phí nội bộ, kết thúc hạng mục, lập bộ số liệu tham khảo | Chỉ huy trưởng, Phòng kế hoạch, Phòng hợp đồng |
| `NANG_SUAT_DUYET` | Duyệt định mức hao phí nội bộ và bộ số liệu tham khảo | Giám đốc dự án, Ban giám đốc |
| `SAN_LUONG_CAU_HINH` | Cấu hình `sanLuong`, hao hụt cho phép | Quản trị |

Xem khối lượng, hao phí, năng suất, hao hụt (không tiền), kế hoạch huy động: `DU_AN_XEM`. Ghi chú điều phối: `SAN_LUONG_KE_HOACH_SUA` hoặc `DIEU_PHOI_SUA` (M13). Kế toán (không phải kế toán trưởng) mặc định **không** có `HIEU_QUA_XEM` (368 xác nhận, mục 9).

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **Sản lượng** — mục menu mới "Sản lượng" (nhóm thi công, cần dự án đang chọn; có ở menu điện thoại phần "Thêm"), `Tabs`:
   - *Kế hoạch – thực hiện*: `PageHeader` (chọn năm, phiên bản kế hoạch đang so, thước đo chính, nút "Lập kế hoạch", "Xuất Excel"); `KpiRow` (kế hoạch năm, thực hiện lũy kế theo nhật ký, % hoàn thành, tháng này); bảng tháng × (kế hoạch, nhật ký, nghiệm thu, thanh toán, %) có dòng cộng quý; biểu đồ cột kế hoạch – thực hiện theo tháng (SVG trong mã của mình như Gantt M12); bảng theo hạng mục. Ô bấm ra bản ghi gốc.
   - *Kế hoạch*: các phiên bản, lập theo lưới hạng mục/dòng BOQ × tháng (ô nhập trong `Table`), khởi tạo từ tiến độ, nhập Excel, trình duyệt, duyệt; cảnh báo vượt khối lượng hợp đồng.
   - *Giá thành ngày*: chọn ngày (mặc định hôm nay), bảng dòng công việc có hoạt động: khối lượng, giờ công/đv, giờ máy/đv, vật tư chính/đv, so định mức (tô màu), đơn giá trực tiếp và so dự toán (chỉ khi có quyền), cờ thiếu số liệu; bấm dòng ra chi tiết ngày (thẻ chấm công, nhật ký, phiếu xuất gốc) và biểu đồ đường hao phí theo ngày của dòng đó. Trên điện thoại: danh sách thẻ gọn mỗi dòng công việc một thẻ, đỏ/vàng/xanh, không tràn ngang ở 390px.
   - *Năng suất*: lọc loại công việc, khoảng ngày; bảng theo loại công việc (đv/công, đv/giờ máy theo loại máy, tỷ lệ máy chờ, so định mức, so bộ tham khảo); thẻ phụ theo tổ đội, theo máy; nút "Kết thúc hạng mục", danh sách bộ số liệu tham khảo của dự án.
   - *Hao hụt*: bảng vật tư × (được phép, đã xuất ròng, tồn hiện trường, hao hụt, tỷ lệ, cho phép) theo tháng, lọc hạng mục; thẻ "Hao hụt kho" (kiểm kê).
   - *Huy động nguồn lực*: lưới tháng/tuần × (nghề hoặc tổng công, loại máy, vật tư chính): nhu cầu, có thể, chênh (đỏ khi thiếu); chọn nguồn hao phí; ghi chú điều phối; nút "Tạo đề xuất vật tư".
2. **Hiệu quả** — mục menu mới "Hiệu quả" (nhóm tài chính, chỉ hiện với `HIEU_QUA_XEM`): *danh sách dự án* (doanh thu lũy kế phần 368, chi phí, lãi gộp, tỷ suất, dự báo lãi cuối, trạng thái chốt tháng gần nhất); *một dự án* (`KpiRow`; bảng tháng: sản lượng nhật ký, doanh thu theo cơ sở, chi phí theo từng khoản mục, lãi, tỷ suất, chốt; bảng theo hạng mục; khối dự báo cuối hai cột; nút "Chốt tháng", "Xuất Excel"; nhãn cố định "Số quản trị, không phải số kế toán"); *cấu hình thuế của hợp đồng* (cho `HIEU_QUA_CHOT`).
3. **Năng suất – danh mục** (trong Quản trị hoặc nhóm kỹ thuật, cho `NANG_SUAT_SUA`): loại công việc (cây), gắn dòng BOQ của hợp đồng (bảng dòng BOQ có ô chọn loại công việc, gợi ý), định mức hao phí nội bộ (phiên bản, duyệt), **thư viện bộ số liệu tham khảo** toàn công ty (lọc loại công việc; chi tiết bộ: số liệu, ngày bị loại, điều kiện).
4. **Tổng quan lãnh đạo** (TQ-1): thêm cột sản lượng tháng này / kế hoạch tháng (%) và lãi gộp lũy kế (che theo `HIEU_QUA_XEM`); khối "Sản lượng công ty năm" (mục tiêu, kế hoạch, thực hiện).
5. **Cấu hình** (quản trị): `sanLuong`, hao hụt cho phép.
6. Trung tâm nhắc hạn có thêm loại "Sản lượng" (`SAN_LUONG` — sản lượng tháng dưới kế hoạch, lệch giá thành ngày, hao hụt vượt).

## 7. Kiểm thử bắt buộc
1. Kế hoạch sản lượng: khởi tạo từ tiến độ M12 chia khối lượng theo số ngày làm việc từng tháng, phần lẻ vào tháng cuối, tổng bằng đúng khối lượng công việc; giá trị dòng = khối lượng × đơn giá phiên bản hiệu lực đầu tháng, làm tròn theo hợp đồng.
2. Người lập không tự duyệt; phiên bản đã duyệt không sửa; phiên bản sau bắt buộc lý do; báo cáo so đúng phiên bản được chọn; tổng kế hoạch vượt khối lượng hợp đồng thì cảnh báo, vẫn lưu.
3. Sản lượng theo nhật ký chỉ tính nhật ký đã xác nhận (nháp, chờ xác nhận, từ chối không tính), đơn giá theo phiên bản hợp đồng hiệu lực tại ngày nhật ký (dòng làm trước và sau phụ lục ra hai đơn giá khác nhau).
4. Sản lượng theo nghiệm thu bằng đúng số của bảng lũy kế M3 và ô "đã nghiệm thu phần 368" của TQ-1 trên cùng bộ dữ liệu giả lập; theo thanh toán chỉ lấy kỳ `DA_CHOT`; hủy chốt kỳ thì số giảm theo.
5. Liên danh: cả ba thước đo và doanh thu chỉ lấy phần 368 theo hàm phân chia có sẵn; hợp đồng không liên danh lấy toàn bộ.
6. Hiệu quả: chi phí bằng đúng tổng sổ chi phí M12 của dự án trong kỳ (đến từng đồng, theo từng khoản mục); tổng các hạng mục cộng dòng "chung" bằng tổng dự án; tách thuế chỉ khi kế toán nhập thuế suất, làm tròn một lần mỗi kỳ mỗi hợp đồng; chưa nhập thì có nhãn "chưa tách thuế".
7. Chốt tháng chụp số; sửa số gốc sau khi chốt không đổi bản chốt và hiện chú thích; hủy chốt bắt buộc lý do.
8. Giá thành ngày: khối lượng chỉ từ nhật ký đã xác nhận, giờ chỉ từ thẻ đã duyệt, tiền bằng đúng bút toán sổ chi phí cùng ngày cùng dòng; xuất cấp hộ thầu phụ không tính; ngày thiếu khối lượng hoặc thiếu giờ có cờ và không báo lệch; ngày khối lượng dưới ngưỡng tối thiểu không báo lệch.
9. Dựng lại bảng giá thành ngày cho dự án giả lập ra đúng bằng bảng đang có; đính chính nhật ký hoặc thẻ chấm công làm các ngày liên quan được tính lại.
10. Báo lệch: dòng vượt định mức hao phí từ 20% tạo đúng một nhắc `SAN_LUONG` cho chỉ huy trưởng trong ngày; nội dung với chỉ huy trưởng (không có `CHI_PHI_XEM`) không chứa số tiền nào; người có `CHI_PHI_XEM` thấy đơn giá và tiền lệch.
11. Năng suất theo tổ: chỉ tính khi thẻ có khối lượng tổ hoặc chỉ một tổ làm dòng đó trong ngày; hai tổ cùng làm không ghi khối lượng tổ thì không chia; không có API nào trả năng suất từng người.
12. Bộ số liệu tham khảo: đề xuất từ ngày có số liệu đầy đủ của hạng mục, loại ngày bất thường bắt buộc lý do, người lập không tự duyệt, bộ đã duyệt không sửa; hàm tra cứu chỉ trả bộ `DA_DUYET`, trả rỗng khi chưa có; giá trị tiền là `null` với người không có `CHI_PHI_XEM`.
13. Hao hụt: được phép bằng đúng số của bảng đối chiếu định mức M9 cùng ngày; xuất ròng trừ hoàn, không tính cấp hộ; có kiểm kê hiện trường thì trừ tồn, không có thì ghi "chưa trừ tồn"; chênh lệch kiểm kê tách riêng; vượt hao hụt cho phép thì nhắc; thủ kho thấy lượng nhưng giá trị là `null`.
14. Huy động: nhu cầu công, giờ máy, vật tư đúng phép nhân trên bộ giả lập; khả năng đáp ứng theo điều động M13; thiếu thì tô đỏ; "Tạo đề xuất vật tư" chỉ điền sẵn form, không tạo đề xuất khi chưa bấm gửi.
15. Quyền và phạm vi: người ngoài dự án không thấy gì; chỉ huy trưởng xem được sản lượng nhưng doanh thu, chi phí, lãi là `null` (API và Excel); kế toán không có `HIEU_QUA_XEM`; báo cáo công ty chỉ cho vai trò toàn công ty.

## 8. Chia việc
M21-1 danh mục loại công việc, gắn dòng BOQ, định mức hao phí nội bộ có phiên bản và duyệt, quyền mới, cấu hình `sanLuong` · M21-2 kế hoạch sản lượng: dữ liệu, API, phiên bản, duyệt, nhập Excel, khởi tạo từ tiến độ M12, mục tiêu công ty · M21-3 sản lượng thực hiện ba thước đo, phần 368, báo cáo kế hoạch – thực hiện, nhắc sản lượng tháng, xuất Excel · M21-4 hiệu quả kinh doanh: cấu hình thuế hợp đồng, doanh thu theo cơ sở, chi phí từ sổ M12, lãi theo tháng và hạng mục, dự báo cuối, chốt và hủy chốt tháng · M21-5 giá thành theo ngày: thêm `boqLineKey` vào sổ chi phí M12, bảng giá thành ngày, tính theo giờ và theo sự kiện, so định mức và dự toán, cờ thiếu số liệu, báo lệch, dựng lại · M21-6 năng suất thực tế theo loại công việc, tổ, máy; bộ số liệu tham khảo khi kết thúc hạng mục, duyệt; hàm tra cứu cho M17-3 · M21-7 hao hụt vật tư: hao hụt cho phép, hao hụt thi công và hao hụt kho theo tháng, cảnh báo · M21-8 kế hoạch huy động nguồn lực: nhu cầu công, giờ máy, vật tư; khả năng đáp ứng theo điều động M13; kế hoạch vật tư tháng; ghi chú điều phối; hàng "nhu cầu" cho bảng điều phối M13 · M21-9 màn hình Sản lượng: kế hoạch – thực hiện, kế hoạch, giá thành ngày (có điện thoại) · M21-10 màn hình Sản lượng: năng suất, hao hụt, huy động nguồn lực; màn hình danh mục năng suất và thư viện bộ tham khảo · M21-11 màn hình Hiệu quả, cột mới ở tổng quan lãnh đạo, chỉ tiêu mới ở M18, cấu hình, dữ liệu giả lập.

Thứ tự: M21-1 → M21-2 → M21-3; M21-2 phần khởi tạo cần M12-1 (làm được không có: khởi tạo báo "chưa có tiến độ"); M21-4 cần M12-6; M21-5 cần M12-6 và M13-9; M21-6 cần M21-5 và M13-2; M21-7 dùng M9 (đã xong); M21-8 cần M21-2 và M13-8; M21-9 sau M21-3 và M21-5; M21-10 sau M21-6, M21-7, M21-8; M21-11 sau M21-4.

## 9. Điểm cần 368 xác nhận
1. **Thuế GTGT trong doanh thu**: đơn giá hợp đồng nhận thầu của 368 thường đã gồm thuế GTGT chưa; doanh thu để tính hiệu quả lấy trước thuế (mặc định, kế toán nhập thuế suất theo hợp đồng) có đúng cách 368 đang làm không.
2. **Cơ sở doanh thu** để tính hiệu quả: theo giá trị nghiệm thu (mặc định), theo kỳ thanh toán được chủ đầu tư chấp nhận, hay theo sản lượng thực hiện.
3. Kế hoạch sản lượng do ai lập (chỉ huy trưởng, phòng kế hoạch), lập theo hạng mục hay đến từng dòng BOQ; có cần phân khai theo tổ đội không; ai duyệt; mục tiêu sản lượng công ty có giao theo tháng không.
4. Sản lượng phần giao thầu phụ: có cần tách "sản lượng tự làm" theo đơn giá nhận thầu không (cần nối dòng hợp đồng giao thầu với dòng BOQ nhận thầu — chưa có).
5. **Định mức hao phí nội bộ** (giờ công, giờ máy trên một đơn vị): 368 có sẵn số liệu theo loại công việc không; ai giữ; danh sách loại công việc thường dùng.
6. Ngưỡng lệch giá thành ngày (10%, 20%), giờ gửi báo lệch (20:00), có muốn báo khi lệch một ngày hay chỉ khi lệch nhiều ngày liền.
7. Định mức vật tư nhập ở M9 đã gồm hao hụt thi công chưa; hao hụt cho phép từng loại vật tư (thép, xi măng, cát, đá, nhựa đường…) do ai quy định.
8. Ai được xem hiệu quả kinh doanh (lãi gộp) của dự án: mặc định giám đốc dự án, kế toán trưởng, ban giám đốc; chỉ huy trưởng và kế toán không.
9. Bộ số liệu tham khảo cho đấu thầu: ai duyệt (mặc định giám đốc dự án hoặc ban giám đốc); có được dùng số của công trình liên danh không.
10. Có cần lập báo cáo thống kê sản lượng gửi cơ quan thống kê từ phần mềm không (PL-65) — nếu có cần biểu mẫu bản gốc.

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/48` M12: `CostEntry` thêm cột `boqLineKey` (tùy chọn); các nguồn `KHO_XUAT` (dòng phiếu xuất có dòng BOQ), `CHAM_CONG`, `CA_MAY` (phân bổ trên thẻ có dòng BOQ) ghi kèm; lệnh dựng lại sổ dựng cả cột này — làm trong M21-5. Dòng dự toán `CostBudgetLine` đã có `boqLineKey`, khối lượng, đơn giá nội bộ — giá thành ngày dùng đúng các cột đó. `docs/48` ghi "DS-7 đọc tiến độ và sổ chi phí của M12, không tạo sổ chi phí thứ hai": M21 tuân thủ.
- `docs/49` M13: bảng điều phối thêm hàng "nhu cầu" đọc từ hàm của M21 — M21-8; `TimesheetQuantity` (khối lượng tổ trong ngày) là nguồn năng suất theo tổ — không đổi luật của M13.
- `docs/45` M9: kế hoạch vật tư theo tháng (M9-2 ghi "chưa làm") do M21-8 làm dạng gợi ý, form đề xuất M9 nhận tham số điền sẵn; hao hụt cho phép riêng từng vật tư (M9-2 ghi "chưa làm") do M21-7 làm ở cấu hình `MaterialLossAllowance`, **không** đổi ngưỡng chặn xuất vượt định mức của M9.
- `docs/51` M17: hàm tra cứu `referenceFor` của M21-6 là nguồn "THUC_TE_CONG_TRINH"; nhắc trên màn hình M17-3 "dùng hao phí × giá hiện tại". M18: thêm chỉ tiêu tự động `SAN_LUONG_KY` (sản lượng theo nhật ký phần 368 trong kỳ), `HOAN_THANH_KE_HOACH_SAN_LUONG` (% hoàn thành kế hoạch), `TY_SUAT_LAI_GOP` (che theo `HIEU_QUA_XEM`), `HAO_HUT_VUOT` (số vật tư vượt hao hụt cho phép) — làm trong M21-11; M14: thêm loại duyệt `KE_HOACH_SAN_LUONG` — M21-2 (khi M14 chưa có thì giám đốc dự án duyệt).
- `docs/46` tổng quan lãnh đạo: cột sản lượng tháng / kế hoạch và lãi gộp lũy kế, khối sản lượng công ty — M21-11.
- DS-8 (trung tâm điều hành, trợ lý AI): đọc số sản lượng, giá thành ngày, hiệu quả của M21 qua các hàm đã có, theo quyền; dự báo chậm tiến độ, vượt chi phí dùng giá thành ngày và năng suất làm đầu vào.
- `docs/10`: thêm đề xuất PL-64, PL-65 (đã thêm trong việc DS-7).

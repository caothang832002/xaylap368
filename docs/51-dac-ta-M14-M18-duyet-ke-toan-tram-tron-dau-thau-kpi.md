# Đặc tả M14–M18 — Luồng duyệt theo hạn mức, kết nối kế toán, trạm trộn và chấm chuyến, đấu thầu và hồ sơ năng lực, bộ chỉ tiêu KPI

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-4). Nguồn: ma trận yêu cầu v1.3 (`Ma_tran_yeu_cau_Xay_lap_368_v1.3.xlsx` trên Drive): IAM-02 (ủy quyền và hạn mức), FIN-01 (xuất chứng từ sang kế toán), FIN-03 (khóa kỳ quản trị và đối chiếu), INT-01, INT-03 (kết nối bên ngoài, theo dõi giao tiếp), MIX-01, MIX-02 (cấp phối, mẻ trộn, vé giao, phiếu cân), EQP-04 (chấm chuyến xe vận chuyển), BID-01–04 (cơ hội, giá dự thầu có phiên bản, nộp thầu và bàn giao, kho hồ sơ năng lực), GOV-04 (KPI lấy số liệu từ phần mềm); `docs/20` mục "Làm dạng cấu hình, chờ tài liệu 368" (QC-02 luồng duyệt và hạn mức, QC-06 kết nối kế toán); bổ sung 27/11: kho đơn giá và năng suất thực tế (DS-7) để tham khảo khi lập giá dự thầu. Chỉ học chức năng của phần mềm khác, không chép giao diện hay câu chữ.

Năm phân hệ độc lập nhau, viết chung một tệp vì cùng một việc DS. Mỗi phân hệ có mục tiêu – phạm vi – dữ liệu – quy tắc – quyền – màn hình – kiểm thử riêng; mục 6–9 ở cuối là chung.

Quy ước chung (như `docs/40` mục 4.2): tiền `BigInt` đồng, khối lượng `Decimal(20,4)`, tỷ lệ phần vạn; mọi bảng thuộc dự án đi qua lớp lọc phạm vi dự án; mọi thay đổi ghi `AuditLog`; cấu hình riêng của 368 để trong `AppSetting` hoặc bảng cấu hình, có giá trị mặc định do phiên tự động đặt và **ghi rõ "chưa phải quy chế của 368"** trên màn hình cấu hình.

---

## M14 — Luồng duyệt theo hạn mức và ủy quyền (IAM-02, QC-02)

### M14.1 Mục tiêu
Một **bộ luồng duyệt dùng chung** cho mọi loại chứng từ cần duyệt: chọn đúng cấp duyệt theo loại chứng từ, số tiền, tỷ lệ so với giá hợp đồng và điều kiện khác; có bảng hạn mức có phiên bản và ngày hiệu lực; có ủy quyền khi vắng mặt có thời hạn; tách người lập – người duyệt – người phát lệnh chi. Thay các cấu hình hạn mức rời rạc đang có (đơn mua M9-3 `cau-hinh/mua-hang`, thay đổi hợp đồng M11 mục 4.2, dự toán nội bộ M12 mục 4.7) bằng một chỗ, **không đổi hành vi hiện tại** khi chưa có quy chế của 368.

### M14.2 Phạm vi
- Có: loại chứng từ đăng ký trong mã; bảng hạn mức có phiên bản (lập, duyệt bảng, hiệu lực từ ngày); điều kiện theo số tiền, theo tỷ lệ so với giá hợp đồng hiệu lực, theo số ngày (gia hạn), theo nguồn vốn của dự án, theo đơn vị; nhiều cấp tuần tự; mỗi cấp một hoặc nhiều vai trò, cần một người hoặc tất cả; phiên duyệt của từng chứng từ chụp lại bảng hạn mức đã dùng; ủy quyền có thời hạn và trần số tiền; hộp "Chờ tôi duyệt" chung; nhắc bước chờ quá hạn.
- Không có: người dùng tự vẽ luồng tùy ý (rẽ nhánh lồng nhau, nhánh có nhiều cấp bên trong) — cấp tuần tự, và **cấp song song nhiều nhánh nhập lại** (một cấp có 2–6 nhánh, mọi nhánh duyệt mới sang cấp sau; `docs/67` mục 3.1, 4.1, làm ở M32-1); ký số (PL-16 làm riêng); tự duyệt khi quá hạn (không bao giờ).

### M14.3 Dữ liệu
- **Loại chứng từ** (hằng trong mã, không phải bảng): `DE_XUAT_VAT_TU`, `DON_MUA`, `HOA_DON_NCC_TRA`, `KY_THANH_TOAN`, `THAY_DOI_HOP_DONG`, `DU_TOAN_NOI_BO`, `BASELINE_TIEN_DO`, `LENH_SUA_CHUA_MAY` (M13), `HOP_DONG_THUE_MAY` (M13), `GIA_DU_THAU` (M17), `QUYET_DINH_DU_THAU` (M17), `DE_NGHI_CHI` (dành sẵn cho lệnh chi khi có), `KHAC`. Mỗi loại khai trong mã: hàm lấy số tiền, dự án, hợp đồng, người lập của chứng từ.
- **Bảng hạn mức** (`ApprovalPolicy`): loại chứng từ, phiên bản, hiệu lực từ ngày, trạng thái (`NHAP`, `CHO_DUYET`, `HIEU_LUC`, `HET_HIEU_LUC`), người lập, người duyệt bảng, căn cứ (số quyết định, quy chế của 368 — tùy chọn, tệp).
- **Bậc** (`ApprovalPolicyTier`): bảng hạn mức, thứ tự, điều kiện (một hoặc nhiều, kết hợp "hoặc"): số tiền từ – đến (đồng, sau thuế hay trước thuế theo khai báo của loại chứng từ), tỷ lệ so với giá hợp đồng vượt (phần vạn), số ngày vượt, nguồn vốn thuộc, đơn vị thuộc; và **danh sách cấp phải duyệt** khi điều kiện đúng.
- **Cấp** (`ApprovalPolicyLevel`): bậc, thứ tự cấp, vai trò được duyệt (một hoặc nhiều `Role`), phạm vi vai trò (`THEO_DU_AN` — người có vai trò đó **ở dự án của chứng từ**; `TOAN_CONG_TY`), cách (`MOT_NGUOI`, `TAT_CA`), số giờ chờ trước khi nhắc (mặc định 24). M32-1: `branches` (trống = cấp thường; có giá trị = cấp song song, mỗi nhánh có mã, tên, vai trò, phạm vi, cách, số giờ nhắc, việc kiểm — khi đó vai trò của cấp để trống); bước (`ApprovalStep`) thêm `branchCode`, `checklistResult` (`docs/67` mục 3.1). Điều kiện `CHIEU_HOP_DONG`, `KHU_VUC`: M32-3, M32-5.
- **Phiên duyệt** (`ApprovalRequest`): loại chứng từ, mã chứng từ, lần trình (`round`), dự án, số tiền và các giá trị điều kiện **chụp lúc trình**, bảng hạn mức và bậc đã chọn, trạng thái (`DANG_DUYET`, `DA_DUYET`, `TRA_LAI`, `HUY`). **Bước** (`ApprovalStep`): phiên, cấp, quyết định (`DUYET`, `TRA_LAI`), người, **duyệt thay cho** (người ủy quyền, nếu có) và mã ủy quyền, thời điểm, ý kiến. Không sửa, không xóa.
- **Ủy quyền** (`ApprovalDelegation`): người ủy quyền, người được ủy quyền, loại chứng từ (danh sách hoặc tất cả), dự án (danh sách hoặc tất cả), trần số tiền mỗi chứng từ (tùy chọn), từ thời điểm – đến thời điểm, lý do, văn bản (tùy chọn), trạng thái (`HIEU_LUC`, `THU_HOI`, `HET_HAN`), người lập, thời điểm thu hồi.

### M14.4 Quy tắc
- **Chọn bậc**: lấy bảng hạn mức `HIEU_LUC` của loại chứng từ có hiệu lực ≤ ngày trình, muộn nhất (cùng cách chọn phiên bản hiệu lực như `effectiveVersionAt` của M1); xét các bậc theo thứ tự, lấy **bậc đầu tiên** có điều kiện đúng; bậc cuối luôn là "mọi trường hợp còn lại". Tỷ lệ so với giá hợp đồng tính theo giá phiên bản hợp đồng hiệu lực tại ngày trình. Giá trị điều kiện chụp lúc trình; trả lại rồi sửa và trình lại thì chọn lại bậc.
- **Tách nhiệm vụ** (luôn bật, không cấu hình tắt được): người lập và người trình không duyệt chứng từ của mình **dù có vai trò duyệt**; một người không duyệt hai cấp của cùng phiên; người được ủy quyền không duyệt chứng từ do chính mình lập; với `DE_NGHI_CHI`: người duyệt không phải người ghi chi.
- **Ủy quyền**: chỉ ủy quyền phần quyền duyệt mình đang có; người được ủy quyền **không ủy quyền tiếp**; trần số tiền vượt thì không dùng được ủy quyền cho chứng từ đó; bước duyệt ghi rõ "duyệt thay cho …"; hết hạn hoặc thu hồi có hiệu lực ngay ở lần duyệt tiếp theo. Liên quan đề xuất PL-49 (ủy quyền ký, đại diện doanh nghiệp) — ủy quyền ở đây là **ủy quyền duyệt nội bộ trong phần mềm**, không thay giấy ủy quyền pháp lý; màn hình ghi rõ.
- **Bảng hạn mức**: quản trị lập, người có `HAN_MUC_DUYET` (ban giám đốc) duyệt bảng — người lập bảng không tự duyệt. Bảng đã hiệu lực không sửa; đổi = phiên bản mới. Phiên duyệt đang dở giữ bảng cũ đã chụp.
- **Mặc định giữ hành vi hiện tại** (do phiên tự động đặt, chưa phải quy chế của 368): `DON_MUA` — đến 500.000.000 đồng giám đốc dự án, trên thì ban giám đốc (như M9-3); `THAY_DOI_HOP_DONG` — cấp 1 giám đốc dự án, thêm cấp 2 ban giám đốc khi vượt 5% giá hợp đồng hoặc 2.000.000.000 đồng hoặc gia hạn trên 30 ngày (như M11 mục 4.2); `DE_XUAT_VAT_TU` — giám đốc dự án (M9-3); `HOA_DON_NCC_TRA` — người có `HOA_DON_NCC_DUYET_TRA` hiện nay (kế toán trưởng); `KY_THANH_TOAN` — giám đốc dự án (M4-2); `DU_TOAN_NOI_BO`, `BASELINE_TIEN_DO` — giám đốc dự án (M12); các loại mới — giám đốc dự án một cấp. Quyền thao tác hiện có (`THANH_TOAN_DUYET`, `DON_MUA_LAP`…) vẫn giữ để biết ai được làm việc gì; bộ luồng duyệt quyết định **ai được duyệt chứng từ cụ thể này**.
- **Nối các phân hệ**: mỗi phân hệ khi trình gọi `approvals.submit(loai, id)`, khi duyệt gọi `approvals.decide(...)`; phân hệ chỉ đổi trạng thái chứng từ của mình khi phiên duyệt `DA_DUYET` hoặc `TRA_LAI`. Bảng bước duyệt riêng đang có (ví dụ `ContractChangeApproval` của M11 nếu đã làm) chuyển sang đọc từ `ApprovalStep`; giữ dữ liệu cũ bằng migration chép sang.
- **Nhắc**: bước chờ quá số giờ của cấp → trung tâm nhắc hạn loại mới `CHO_DUYET` cho những người duyệt được (kể cả người được ủy quyền). Không tự chuyển cấp, không tự duyệt.
- **Truy vết** (IAM-03): xem được bảng hạn mức nào, bậc nào, ủy quyền nào đã áp cho một chứng từ tại ngày trình.

### M14.5 Quyền
| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `HAN_MUC_CAU_HINH` | Lập, sửa bảng hạn mức nháp, trình duyệt bảng | Quản trị |
| `HAN_MUC_DUYET` | Duyệt bảng hạn mức (người lập không tự duyệt) | Ban giám đốc |
| `UY_QUYEN_LAP` | Lập, thu hồi ủy quyền của chính mình | Mọi vai trò có quyền duyệt |
| `UY_QUYEN_QUAN_LY` | Lập hộ, thu hồi ủy quyền của người khác (có văn bản) | Quản trị, Ban giám đốc |

### M14.6 Màn hình
1. **Chờ tôi duyệt** — mục menu mới (nhóm chung, có số trên biểu tượng; trên điện thoại ở phần "Thêm" và một ô trên trang chủ): danh sách mọi chứng từ đang chờ đúng tôi (hoặc người tôi được ủy quyền thay), lọc theo loại, dự án; mỗi dòng: loại, số, dự án, số tiền (theo quyền xem của phân hệ gốc — máy chủ che như phân hệ gốc), người trình, chờ bao lâu, cấp mấy/mấy; bấm mở trang chứng từ gốc để duyệt (phân hệ gốc giữ nút duyệt; bộ chung chỉ hiện khung "Luồng duyệt" dùng chung: các cấp, ai đã duyệt, thay cho ai, đang chờ ai).
2. **Cấu hình hạn mức** (quản trị): theo loại chứng từ, các phiên bản, bậc và cấp dạng bảng; xem trước "với chứng từ X đồng, dự án Y thì cần ai duyệt"; trình duyệt bảng; ghi chú "mặc định do phần mềm đặt, chưa phải quy chế của 368".
3. **Ủy quyền**: ủy quyền của tôi (lập, thu hồi), ủy quyền tôi đang nhận; quản trị xem tất cả.
4. Khung "Luồng duyệt" là thành phần dùng chung đặt vào trang chi tiết của đơn mua, kỳ thanh toán, thay đổi hợp đồng, dự toán… (thay khung riêng từng nơi).

### M14.7 Kiểm thử bắt buộc
1. Đúng ngưỡng: chứng từ bằng đúng hạn mức bậc 1 vào bậc 1, hơn 1 đồng vào bậc 2; bảng có phiên bản mới hiệu lực từ ngày D thì chứng từ trình trước D dùng bảng cũ.
2. Người lập có vai trò duyệt vẫn không duyệt được; một người không duyệt hai cấp; người được ủy quyền không duyệt chứng từ mình lập.
3. Ủy quyền: trong hạn dùng được và ghi "duyệt thay cho"; quá trần, hết hạn, thu hồi thì không dùng được ở lần gọi tiếp theo; không ủy quyền tiếp được.
4. Sau khi chuyển các luồng đang có sang bộ chung với bảng mặc định, **toàn bộ bài kiểm thử cũ** của M4, M9-3, M9-4, M11, M12 về duyệt vẫn đạt (không đổi hành vi).
5. Bảng hạn mức: người lập bảng không tự duyệt; bảng đã hiệu lực không sửa; phiên đang dở giữ bảng đã chụp.
6. Cấp `TAT_CA` cần đủ mọi người có vai trò ở dự án; cấp `THEO_DU_AN` không nhận người cùng vai trò ở dự án khác.
7. Bước chờ quá số giờ vào nhắc `CHO_DUYET` đúng người, không nhắc trùng trong cùng mốc.

---

## M15 — Kết nối phần mềm kế toán (FIN-01, FIN-03, INT-01, INT-03, QC-06)

### M15.1 Mục tiêu
Phần mềm kế toán đang dùng của 368 là **sổ chính thức**; phần mềm này **không hạch toán, không kết chuyển**. Phần mềm giữ bảng ánh xạ (đối tượng, công trình, khoản mục, vật tư, kho → mã bên kế toán) và **xuất chứng từ** sang kế toán đúng một lần, nhận lại mã hạch toán bên kế toán, có hàng đợi lỗi để sửa; khóa kỳ quản trị và đối chiếu công nợ với số liệu xuất từ kế toán.

### M15.2 Phạm vi
- Có: bảng ánh xạ; hộp thư đi chứng từ (outbox) với khóa nghiệp vụ chống trùng; bộ kết nối Excel mở rộng (xuất chứng từ, nhập lại kết quả hạch toán); khung bộ kết nối cho phần mềm cụ thể (chưa gọi API nào); nhật ký giao tiếp và phát lại có quyền; khóa kỳ quản trị theo tháng; đối chiếu công nợ theo đối tượng với tệp số dư xuất từ kế toán.
- Không có: hạch toán, sổ cái, bảng cân đối, kết chuyển, khấu hao, phân bổ chi phí chung (kế toán làm); hóa đơn điện tử (đợt sau, qua cùng khung kết nối); kết nối ngân hàng (đợt sau). Bộ kết nối cho một phần mềm kế toán cụ thể chỉ làm khi 368 cho biết phần mềm và tài liệu kết nối (mục 9).

### M15.3 Dữ liệu
- **Ánh xạ** (`AccountingMapping`): loại (`DOI_TUONG` ← `Partner`, `CONG_TRINH` ← `Project` hoặc `WbsNode`, `KHOAN_MUC` ← `CostCode` của M12, `VAT_TU` ← `Material`, `KHO` ← `Warehouse`, `LOAI_CHUNG_TU` ← loại chứng từ xuất), mã nội bộ, mã bên kế toán, tên bên kế toán, hiệu lực từ ngày, người sửa. **Tài khoản kế toán mặc định theo loại chứng từ** (nợ, có, thuế) là cấu hình kế toán trưởng nhập, **phần mềm không có giá trị mặc định** (phụ thuộc chế độ kế toán 368 áp dụng — mục 9).
- **Chứng từ xuất** (`AccountingOutbox`): loại nguồn (`HOA_DON_RA` ← `Invoice` chiều ra, `HOA_DON_VAO` ← `SupplierInvoice`, `THU` / `CHI` ← `CashEntry`, `CHI_NCC` ← `SupplierPayment`, `NHAP_KHO` / `XUAT_KHO` ← `StockVoucher` đã ghi sổ, `KY_THAU_PHU` ← `PaymentPeriod` giao thầu đã chốt, `CHI_PHI_GHI_TAY` ← `CostEntry` nguồn `NHAP_TAY` của M12), mã nguồn, **khóa nghiệp vụ** = loại nguồn + mã nguồn + số lần thay đổi (duy nhất), nội dung chụp (JSON: ngày, số, đối tượng, dòng, số tiền, thuế, mã đã ánh xạ), trạng thái (`CHO_XUAT`, `LOI` — kèm danh sách lỗi như "đối tác X chưa có mã đối tượng", `DA_XUAT`, `DA_HACH_TOAN` — kèm mã chứng từ bên kế toán, `CAN_HUY` — chứng từ gốc bị hủy sau khi đã xuất, `DA_HUY`), lần xuất (tệp nào, lúc nào), người.
- **Lần giao tiếp** (`AccountingExchange`): chiều (`XUAT`, `NHAP`), bộ kết nối, tệp (`Attachment`, mã băm), số chứng từ, số lỗi, người, thời điểm, kết quả. Nhật ký **không chứa bí mật** (khóa API, mật khẩu để ở biến môi trường, INT-03).
- **Kỳ quản trị** (`ManagementPeriod`): tháng, trạng thái (`MO`, `KHOA`), người khóa, thời điểm, người mở lại, lý do mở lại.
- **Số dư từ kế toán** (`AccountingBalanceImport` + dòng): ngày số dư, loại (`CONG_NO_PHAI_THU`, `CONG_NO_PHAI_TRA`), dòng: mã đối tượng bên kế toán, mã công trình (tùy chọn), số dư (đồng, có dấu).

### M15.4 Quy tắc
- **Sinh chứng từ xuất**: khi chứng từ nguồn đạt trạng thái đủ điều kiện (hóa đơn đã lập, thu chi đã ghi, phiếu kho đã ghi sổ, kỳ thầu phụ đã chốt, hóa đơn nhà cung cấp đã duyệt trả…), phân hệ gốc gọi hàm ghi outbox **trong cùng giao dịch** (như cách ghi sổ chi phí của M12). Thiếu ánh xạ thì vào `LOI`, không chặn nghiệp vụ gốc. Bổ sung ánh xạ thì có lệnh "kiểm lại" đưa về `CHO_XUAT`.
- **Chống trùng**: một khóa nghiệp vụ chỉ một bản ghi; xuất lại tệp có chứng từ đã `DA_XUAT` thì tệp ghi cùng khóa (bên kế toán dùng khóa này để bỏ qua bản trùng); nhập kết quả mà một khóa đã có mã hạch toán khác thì **không ghi đè**, đưa vào danh sách "chênh mã" để kế toán xử lý. Chứng từ gốc sửa sau khi xuất (ví dụ hủy chốt kỳ, hủy hóa đơn): bản cũ chuyển `CAN_HUY`, sinh bản mới với số lần thay đổi + 1; tệp xuất có trang "chứng từ cần hủy".
- **Bộ kết nối**: giao diện `AccountingConnector` có sẵn (M5-3) thêm hai phương thức: xuất chứng từ (`exportVouchers`), nhập kết quả (`importResults`). Bản mặc định `ExcelAccountingConnector` vẫn **không gọi ra ngoài**: tệp xuất có trang chứng từ (một dòng một dòng chứng từ, có khóa nghiệp vụ, mã đã ánh xạ) theo **bố cục riêng của phần mềm**, không phải mẫu của phần mềm kế toán nào; tệp kết quả kế toán điền cột "mã chứng từ bên kế toán" rồi nhập lại. Khung cho bộ kết nối phần mềm cụ thể: lớp rỗng có tên cấu hình, chọn trong cấu hình; chỉ viết khi có tài liệu kết nối chính thức của phần mềm đó.
- **Phát lại** (INT-03): người có `KE_TOAN_KET_NOI` phát lại một lần giao tiếp lỗi; phát lại dùng đúng khóa nghiệp vụ nên không sinh trùng.
- **Khóa kỳ quản trị** (FIN-03): kế toán trưởng khóa tháng; chứng từ có ngày trong tháng đã khóa **không lập mới, không sửa, không hủy, không chốt, không hủy chốt** ở các phân hệ tiền (M4, M5, M9 phiếu kho và hóa đơn, M12 sổ chi phí, M13 thẻ chấm công đã duyệt) — sửa bằng chứng từ điều chỉnh ngày trong kỳ đang mở; mở lại kỳ cần quyền riêng và lý do, ghi nhật ký. Đây là kiểm soát nội bộ, không phải quy định pháp luật, nên **được chặn** (không thuộc quy tắc pháp lý); kiểm thử các phân hệ cũ phải dùng ngày trong kỳ mở.
- **Đối chiếu công nợ**: nhập tệp số dư từ kế toán; phần mềm tính công nợ cùng ngày từ M5 (phải thu theo hợp đồng nhận thầu, phần 368) và M9-4 (phải trả nhà cung cấp) theo đối tượng đã ánh xạ; hiện chênh từng đối tượng và bấm ra danh sách chứng từ (chứng từ chưa xuất, đã xuất chưa hạch toán, chênh mã). Không tự điều chỉnh số nào.
- Pháp lý: lưu trữ chứng từ và thời hạn lưu theo PL-16 (Luật Kế toán, `GPT-DE-XUAT`); hóa đơn điều chỉnh, thay thế theo PL-41 (đề xuất). M15 không thêm quy tắc pháp lý mới.

### M15.5 Quyền
| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `KE_TOAN_ANH_XA` | Sửa bảng ánh xạ, tài khoản mặc định theo loại chứng từ | Kế toán trưởng, Kế toán |
| `KE_TOAN_KET_NOI` | Xuất chứng từ, nhập kết quả, phát lại, đánh dấu đã hủy bên kế toán | Kế toán, Kế toán trưởng |
| `KY_QUAN_TRI_KHOA` | Khóa kỳ | Kế toán trưởng |
| `KY_QUAN_TRI_MO` | Mở lại kỳ đã khóa (có lý do) | Kế toán trưởng, Ban giám đốc |
| `DOI_CHIEU_KE_TOAN` | Nhập số dư từ kế toán, xem đối chiếu | Kế toán, Kế toán trưởng |

### M15.6 Màn hình
Mục menu mới "Kết nối kế toán" (nhóm tài chính, chỉ kế toán, kế toán trưởng, quản trị): thẻ *Hộp thư đi* (`KpiRow`: chờ xuất, lỗi, đã xuất chưa hạch toán, cần hủy; bảng lọc theo loại, trạng thái, dự án, tháng; nút "Xuất tệp", "Nhập kết quả", "Kiểm lại"); thẻ *Lỗi* (nhóm theo nguyên nhân, bấm sửa ánh xạ ngay); thẻ *Ánh xạ* (theo loại, ô tìm, nhập Excel); thẻ *Giao tiếp* (các lần xuất nhập, tải lại tệp, phát lại); thẻ *Kỳ quản trị* (lịch 12 tháng, khóa, mở lại); thẻ *Đối chiếu* (nhập số dư, bảng chênh theo đối tượng). Trang chứng từ gốc ở các phân hệ hiện nhãn trạng thái kế toán (chưa xuất, đã xuất, đã hạch toán + mã).

### M15.7 Kiểm thử bắt buộc
1. Chứng từ nguồn đủ điều kiện sinh đúng một bản ghi xuất trong cùng giao dịch; thiếu ánh xạ vào `LOI` mà nghiệp vụ gốc vẫn thành công; bổ sung ánh xạ rồi "kiểm lại" thì về `CHO_XUAT`.
2. Xuất hai lần cùng chứng từ: hai tệp mang cùng khóa nghiệp vụ; nhập kết quả hai lần chỉ có một mã hạch toán; mã khác vào danh sách chênh mã, không ghi đè.
3. Hủy chốt kỳ thầu phụ đã xuất: bản cũ `CAN_HUY`, bản mới có số lần thay đổi + 1.
4. Tệp Excel: tiền là số nguyên đồng, số lớn không mất đồng (như M5-3); không có lời gọi mạng nào trong bộ kết nối mặc định.
5. Khóa kỳ: ghi thu chi, ghi sổ phiếu kho, chốt kỳ thanh toán, ghi tay sổ chi phí có ngày trong tháng khóa đều bị từ chối với thông báo tiếng Việt; mở lại cần quyền và lý do.
6. Đối chiếu: tệp số dư giả lập có hai đối tượng lệch thì hiện đúng hai dòng chênh và đúng chứng từ gây chênh.
7. Nhật ký giao tiếp không chứa khóa, mật khẩu; phát lại không sinh bản ghi trùng.

---

## M16 — Trạm trộn, vé giao, phiếu cân và chấm chuyến xe (MIX-01, MIX-02, EQP-04)

### M16.1 Mục tiêu
Theo dõi **từ mẻ trộn đến chỗ đổ**: cấp phối được duyệt có phiên bản, mẻ trộn với khối lượng thực cân và sai số, vé giao gắn xe – công trường – cấu kiện, phiếu cân vào ra, khối lượng nhận và loại ở công trường, đối chiếu trạm – công trường. Chấm **chuyến xe vận chuyển** (cả ngoài trạm trộn: đất, đá, cấp phối) theo xe, tài xế, điểm nhận – đổ, khối lượng theo phiếu cân hoặc thùng xe, cự ly; đối chiếu nhiên liệu và bảng kê xe thuê trước khi duyệt trả tiền.

### M16.2 Phạm vi
- Có: trạm; cấp phối có phiên bản và duyệt; mẻ trộn (nhập tay hoặc nhập tệp xuất từ máy tính điều khiển trạm theo mẫu ghép cột); sai số cân; tiêu hao nguyên liệu thành phiếu xuất kho nháp (M9); vé giao duy nhất; phiếu cân; xác nhận nhận ở công trường trên điện thoại; đối chiếu trạm – công trường; giá chuyển nội bộ vào sổ chi phí dự án (M12); địa điểm, tuyến, cự ly; chuyến xe; bảng kê tháng xe thuê; kiểm tra khi duyệt trả hóa đơn thuê xe.
- Không có: đọc trực tiếp máy tính điều khiển trạm, đầu cân điện tử (đợt sau, cùng bảng dữ liệu với nguồn `THIET_BI`); bán bê tông, cấp phối cho khách ngoài (đợt sau); nguồn mỏ, đơn giá chân công trình, hao hụt theo tuyến (MIX-03, đợt sau); thí nghiệm mẫu (kết quả ở hồ sơ vật liệu M6, M16 chỉ gắn mã mẫu); AI ghép mẻ – xe – mẫu (AI-MIX, đợt sau qua lớp AI; bản này ghép theo quy tắc).

### M16.3 Dữ liệu
- **Trạm** (`MixingPlant`): mã, tên, loại sản phẩm (`BE_TONG_XI_MANG`, `BE_TONG_NHUA`, `CAP_PHOI`, `KHAC` — cấu hình), địa điểm (mục dưới), kho nguyên liệu (`Warehouse` của M9, thường là kho công ty), cân (đăng ký như máy ở M13 loại "cân" để dùng lại kiểm định — liên quan đề xuất PL-55), trưởng trạm, trạng thái. Trạm có thể không thuộc dự án nào.
- **Cấp phối** (`MixDesign`): trạm, mã, tên sản phẩm (ví dụ mác bê tông — chữ do người lập ghi), phiên bản, hiệu lực từ – đến, căn cứ duyệt (số văn bản, ngày, bên duyệt, tệp), trạng thái (`NHAP`, `DA_DUYET`, `HET_HIEU_LUC`), đơn vị sản phẩm (`M3`, `TAN`). **Thành phần** (`MixDesignComponent`): vật tư (`Material`), khối lượng cho một đơn vị sản phẩm, sai số cân cho phép (± phần vạn) — **do 368 hoặc tư vấn nhập theo cấp phối được duyệt; phần mềm không có sai số mặc định** (để trống thì không đánh giá thành phần đó). Đơn giá chuyển nội bộ của sản phẩm (đồng/đơn vị, có hiệu lực từ ngày, cấu hình của 368).
- **Mẻ trộn** (`MixBatch`): trạm, số mẻ, thời điểm trộn, cấp phối và phiên bản (tự chọn phiên bản hiệu lực tại thời điểm trộn, không cho chọn phiên bản khác), khối lượng sản phẩm, độ ẩm cốt liệu (nhập, tùy chọn), nguồn (`NHAP_TAY`, `TEP_TRAM`), trạng thái (`BINH_THUONG`, `CAN_XU_LY`, `DA_XU_LY` — có người, cách xử lý). **Thành phần thực cân** (`MixBatchComponent`): vật tư, khối lượng đặt, khối lượng thực cân, số lô (xi măng, nhựa, phụ gia — liên kết lô của M9 và hồ sơ vật liệu M6).
- **Địa điểm** (`HaulLocation`): mã, tên, loại (`TRAM`, `MO`, `BAI_THAI`, `KHO`, `CONG_TRUONG`), dự án và lý trình (nếu là công trường), tọa độ (tùy chọn). **Tuyến** (`HaulRoute`): điểm đi, điểm đến, cự ly (km, `Decimal`), hiệu lực từ ngày — cự ly do người có quyền nhập.
- **Phiếu cân** (`WeighTicket`): số phiếu (duy nhất theo cân), cân, xe (máy M13 hoặc biển số xe ngoài + đơn vị vận tải `Partner`), vật tư, khối lượng cân vào (tổng), cân ra (bì), khối lượng hàng = tổng − bì (tính, `Decimal`), thời điểm vào, ra, ảnh phiếu, nguồn (`NHAP_TAY`, `TEP_CAN`).
- **Vé giao** (`DeliveryTicket`): số vé (duy nhất theo trạm, số tự tăng hoặc số in sẵn), trạm, mẻ trộn (một hoặc nhiều, kèm khối lượng lấy từ mỗi mẻ), sản phẩm (cấp phối), xe, tài xế (công nhân M13 hoặc tên tài xế xe ngoài), phiếu cân (tùy chọn), giờ đi, giờ đến, địa điểm nhận (công trường), dự án, hạng mục WBS, cấu kiện hoặc vị trí, dòng BOQ (tùy chọn), khối lượng xuất, **khối lượng nhận**, **khối lượng loại** và lý do (trả về, hỏng, quá giờ), người nhận xác nhận, thời điểm xác nhận, mã mẫu thí nghiệm (tùy chọn), giao cho thầu phụ (hợp đồng giao thầu — cấp hộ, tùy chọn), trạng thái (`DA_XUAT`, `DA_NHAN`, `NHAN_THIEU`, `HUY`).
- **Chuyến xe** (`HaulTrip`): xe, tài xế, ngày, thời điểm nhận, đổ, điểm nhận, điểm đổ, tuyến (tự chọn theo hai điểm, cự ly lấy từ tuyến hiệu lực), vật tư, cách tính khối lượng (`PHIEU_CAN` — gắn phiếu cân; `THUNG_XE` — dung tích thùng của xe × hệ số đầy nhập trên chuyến), khối lượng, đơn vị, vé giao (nếu là chuyến chở từ trạm), dự án nhận (nếu đổ ở công trường), người ghi, trạng thái (`NHAP`, `DA_XAC_NHAN`, `HUY`). Dung tích thùng là thuộc tính của xe (thêm vào hồ sơ máy M13).
- **Cấu hình** `AppSetting` khóa `tramTron`: số vé tự tăng hay in sẵn, giờ tối đa từ trạm đến công trường để cảnh báo (mặc định trống — không đánh giá), cho phép giờ chờ; khóa `chamChuyen`: hệ số đầy thùng mặc định (trống — bắt buộc nhập trên chuyến), ngưỡng lệch nhiên liệu theo km (dùng chung ngưỡng tiêu hao của M13).

### M16.4 Quy tắc
- **Cấp phối**: chỉ phiên bản `DA_DUYET` mới dùng được cho mẻ; phiên bản đã duyệt không sửa; mẻ luôn giữ phiên bản đúng tại thời điểm trộn (MIX-01).
- **Sai số**: với mỗi thành phần có sai số cho phép, |thực cân − đặt| ÷ đặt > sai số → mẻ `CAN_XU_LY`, nhắc trưởng trạm (trung tâm nhắc hạn loại mới `TRAM_TRON`). Khối lượng đặt = khối lượng thành phần của cấp phối × khối lượng sản phẩm của mẻ (khi tệp trạm không ghi sẵn). Phép tính dùng `Decimal`, không làm tròn giữa chừng.
- **Nhập tệp trạm**: theo mẫu ghép cột như nhập BOQ (`boq/readers`), xem trước rồi mới ghi; mẻ trùng số trong cùng trạm, cùng ngày bị bỏ qua và báo.
- **Tiêu hao nguyên liệu**: cuối ngày (hoặc khi người dùng bấm) gom thành phần thực cân của các mẻ theo vật tư → **phiếu xuất kho nháp** ở kho nguyên liệu của trạm (đối tượng xuất `TO_DOI`/bộ phận = trạm, theo M9), thủ kho kiểm rồi ghi sổ. Không ghi sổ tự động.
- **Vé giao duy nhất** (MIX-02): một số vé chỉ một bản ghi; gửi lại cùng số vé (kể cả từ điện thoại khi mạng chập chờn) không sinh chuyến thứ hai. Một phiếu cân chỉ gắn **một** vé giao hoặc một chuyến xe (chặn, EQP-04).
- **Nhận ở công trường**: người ở dự án nhận (quyền `TRAM_TRON_NHAN`) xác nhận khối lượng nhận và loại trên điện thoại; nhận < xuất − loại thì vé `NHAN_THIEU`, hiện ở đối chiếu. Màn hình nhật ký M2 có nút "Lấy từ vé giao" điền phần vật tư đưa vào sử dụng (`SiteDiaryMaterial`) từ vé đã nhận cùng ngày (gợi ý, sửa được).
- **Đối chiếu trạm – công trường**: theo ngày, trạm, dự án, sản phẩm: tổng sản xuất (mẻ), tổng xuất (vé), tổng nhận, tổng loại, chênh; vé chưa xác nhận nhận sau N giờ (mặc định 24) vào nhắc.
- **Chi phí** (nối M12): vé `DA_NHAN` hoặc `NHAN_THIEU` → bút toán sổ chi phí của dự án nhận, nguồn mới `TRAM_TRON`, khoản mục theo ánh xạ (mặc định `VL`), tiền = khối lượng nhận × đơn giá chuyển nội bộ hiệu lực tại ngày nhận, làm tròn một lần mỗi vé, nửa lên đến đồng (module tiền, ghi rõ trong mã). Nguyên liệu xuất từ kho trạm **không** ghi vào chi phí dự án (kho trạm không thuộc dự án) để không tính hai lần. Vé giao cho thầu phụ: không ghi chi phí dự án mà sinh khoản cấp hộ khấu trừ ở kỳ thầu phụ như phiếu xuất cấp hộ (M9-4), cùng hàm.
- **Chuyến xe**: khối lượng theo phiếu cân lấy từ phiếu (không gõ lại); theo thùng xe thì bắt buộc hệ số đầy. Đối chiếu **nhiên liệu**: tổng km (số chuyến × cự ly × 2 nếu có chiều về, cấu hình theo tuyến) và tổng lít đổ (FuelLog M13) của xe trong khoảng ngày → lít/100 km so định mức của xe (M13); lệch quá ngưỡng thì nhắc. Phép tính do phần mềm chọn, ghi rõ trên màn hình.
- **Bảng kê tháng xe thuê** (EQP-04): xe thuê có hợp đồng thuê (M13 `MachineRental`) với đơn vị tính mới `CHUYEN`, `M3`, `TAN`, `TAN_KM` (thêm vào M13) — bảng kê = số chuyến / khối lượng / tấn × km đã xác nhận trong tháng × đơn giá. Khi duyệt trả hóa đơn nhà cung cấp (M9-4) gắn hợp đồng thuê xe, nếu số tiền hóa đơn khác bảng kê thì **người duyệt phải ghi giải trình** mới duyệt được (kiểm soát nội bộ, không phải quy tắc pháp lý).
- Pháp lý: đề xuất **PL-55** (thêm vào bảng đề xuất `docs/10`, `CHUA-DOI-CHIEU`): "Phương tiện đo (cân) dùng trong giao nhận vật liệu phải được kiểm định, hiệu chuẩn theo quy định về đo lường" — căn cứ: Luật Đo lường và văn bản hướng dẫn hiện hành, chưa xác định điều khoản. Cân hết hạn kiểm định thì **cảnh báo** trên phiếu cân, không chặn. Không quy tắc nào của M16 ở `CHAN`.

### M16.5 Quyền và vai trò
Thêm vai trò **`TRAM_TRUONG`** (trưởng trạm, nhân viên trạm) vào enum `Role`.

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `TRAM_TRON_XEM` | Xem trạm, cấp phối, mẻ, vé, đối chiếu (không đơn giá chuyển nội bộ) | Trưởng trạm, Chỉ huy trưởng và Giám đốc dự án (vé của dự án mình), Ban giám đốc |
| `CAP_PHOI_SUA` | Lập cấp phối, ghi căn cứ duyệt, đặt đơn giá chuyển nội bộ | Trưởng trạm (cấp phối), Kế toán trưởng (đơn giá) |
| `TRAM_TRON_GHI` | Ghi mẻ, nhập tệp trạm, lập vé giao, phiếu cân, xử lý mẻ cần xử lý | Trưởng trạm |
| `TRAM_TRON_NHAN` | Xác nhận khối lượng nhận, loại ở công trường | Kỹ thuật hiện trường, Chỉ huy trưởng |
| `CHUYEN_XE_GHI` | Ghi chuyến xe, phiếu cân ngoài trạm | Trưởng trạm, Đội trưởng, Kỹ thuật hiện trường, Thủ kho |
| `CHUYEN_XE_XAC_NHAN` | Xác nhận chuyến (người ghi không tự xác nhận), sửa địa điểm, tuyến, cự ly | Chỉ huy trưởng, Phòng thiết bị |

Đơn giá chuyển nội bộ và tiền bảng kê: chỉ người có `DON_GIA_NOI_BO_XEM` (M13) thấy; người khác nhận `null`.

### M16.6 Màn hình
Mục menu mới "Trạm trộn" (nhóm thi công, cho người có `TRAM_TRON_XEM`): thẻ *Hôm nay* (`KpiRow`: số mẻ, khối lượng sản xuất, đã xuất, đã nhận, mẻ cần xử lý; danh sách vé theo xe); thẻ *Mẻ trộn* (danh sách, nhập tệp, chi tiết thành phần đặt – thực cân – sai số tô màu); thẻ *Vé giao* (lập vé — trên điện thoại cho trạm; danh sách; in vé bằng chức năng in của trình duyệt theo mẫu của phần mềm); thẻ *Cấp phối* (phiên bản, thành phần, căn cứ duyệt); thẻ *Đối chiếu* (bảng trạm – công trường theo ngày). **Điện thoại công trường**: danh sách "vé đang đến dự án mình", bấm xác nhận nhận, nhập khối lượng loại và lý do, chụp ảnh. Mục menu mới "Chuyến xe" (nhóm thi công): ghi chuyến trên điện thoại (chọn xe, điểm nhận – đổ, chụp phiếu cân); bảng chuyến theo xe, ngày; bảng kê tháng xe thuê có cột hóa đơn và chênh; cấu hình địa điểm, tuyến. Không tràn ngang ở 390px.

### M16.7 Kiểm thử bắt buộc
1. Mẻ trộn tự lấy phiên bản cấp phối hiệu lực tại thời điểm trộn; phiên bản đã duyệt không sửa; cấp phối chưa duyệt không dùng được.
2. Sai số vượt giới hạn cấu hình đánh dấu mẻ `CAN_XU_LY` và nhắc; thành phần chưa có sai số không đánh giá.
3. Gửi hai lần cùng số vé chỉ có một vé; một phiếu cân không gắn được cho hai vé hoặc hai chuyến.
4. Nhận thiếu hiện trên đối chiếu trạm – công trường với đúng số chênh; vé chưa nhận quá 24 giờ vào nhắc.
5. Vé đã nhận ghi sổ chi phí dự án đúng tiền (khối lượng nhận × đơn giá hiệu lực, làm tròn một lần); vé giao thầu phụ sinh khoản cấp hộ, không ghi chi phí; phiếu xuất nguyên liệu từ kho trạm không vào chi phí dự án.
6. Tiêu hao nguyên liệu gom đúng tổng thực cân theo vật tư thành phiếu xuất **nháp**, không tự ghi sổ.
7. Chuyến theo thùng xe thiếu hệ số đầy thì không lưu; theo phiếu cân lấy đúng khối lượng phiếu.
8. Bảng kê tháng xe thuê khác số tiền hóa đơn thì duyệt trả phải có giải trình; khớp thì duyệt bình thường.
9. Che: chỉ huy trưởng thấy vé, khối lượng nhưng đơn giá chuyển nội bộ và tiền là `null`.

---

## M17 — Đấu thầu và hồ sơ năng lực (BID-01–04)

### M17.1 Mục tiêu
- **Kho hồ sơ năng lực** dùng ngay (BID-04): hợp đồng tương tự kèm biên bản nghiệm thu và xác nhận giá trị, chứng chỉ năng lực doanh nghiệp có hạn, nhân sự chủ chốt và chứng chỉ, máy thi công, báo cáo tài chính theo năm; lọc theo tiêu chí của hồ sơ mời thầu và loại ra tài liệu hết hạn.
- **Theo dõi cơ hội dự thầu** đến quyết định tham gia, nộp thầu, kết quả; khi trúng tạo dự án đúng một lần (BID-01, BID-03).
- **Giá dự thầu có phiên bản và phương án** (BID-02), tham khảo **đơn giá, năng suất thực tế** rút từ các công trình đã làm (DS-7) và giá mua gần nhất (M9).

### M17.2 Phạm vi
- Có: các mục trên; nhắc hạn chứng chỉ doanh nghiệp, hạn nộp thầu, hạn bảo lãnh dự thầu; chuyển giá dự thầu phương án được chọn thành BOQ hợp đồng nháp và dự toán nội bộ nháp (M12).
- Không có: nộp thầu qua hệ thống mạng đấu thầu quốc gia (người dùng nộp ở đó, phần mềm chỉ lưu bản đã nộp); đọc hồ sơ mời thầu bằng AI (AI-BID — đợt sau, qua lớp AI của DS-8, mặc định không gửi dữ liệu ra ngoài); dự toán theo cấu trúc nhà nước (đề xuất PL-51); kế hoạch năm và dự báo bán hàng (GOV-01, đợt sau).

### M17.3 Dữ liệu
- **Công trình đã làm** (`ReferenceProject`): tên, chủ đầu tư (`Partner`, tùy chọn) hoặc tên ghi chữ, loại công trình (cấu hình: cầu, đường, nút giao…), cấp công trình (`WorkGrade` có sẵn), địa điểm, vai trò của 368 (`THAU_CHINH`, `THANH_VIEN_LIEN_DANH`, `THAU_PHU`), giá trị hợp đồng, **giá trị phần 368**, năm khởi công, năm hoàn thành, tình trạng (`DANG_THI_CONG`, `HOAN_THANH`), dự án trong phần mềm (`Project`, tùy chọn — nếu có thì số liệu lấy từ M1, M3, không gõ lại), tệp minh chứng theo nhóm (`HOP_DONG`, `BIEN_BAN_NGHIEM_THU_HOAN_THANH`, `XAC_NHAN_GIA_TRI`, `KHAC`), **được phép dùng cho hồ sơ dự thầu** (cờ, người cho phép, ghi chú hạn chế).
- **Chứng chỉ năng lực doanh nghiệp** (`CompanyCertificate`): loại (cấu hình), lĩnh vực, hạng, số, cơ quan cấp, ngày cấp, ngày hết hạn, tệp. Liên quan PL-42 (đề xuất).
- **Báo cáo tài chính năm** (`FinancialYear`): năm, đã kiểm toán chưa, tệp báo cáo, các chỉ số nhập tay theo báo cáo (doanh thu, lợi nhuận sau thuế, tổng tài sản, nợ phải trả, vốn chủ sở hữu, tài sản ngắn hạn, nợ ngắn hạn — đồng). Chỉ số phái sinh (nếu hồ sơ mời thầu yêu cầu) người lập tự tính trong bảng của mình; phần mềm chỉ hiện số gốc.
- **Nhân sự** và **thiết bị** cho hồ sơ năng lực: **không lập bảng mới** — nhân sự đọc từ hồ sơ nhân sự của DS-5 (`docs/52`) khi có, tạm thời đọc `KeyPersonnel` của M1 (gộp theo tên, chỉ đọc); thiết bị đọc `Machine` của M13 (máy của 368, kiểm định còn hạn).
- **Cơ hội dự thầu** (`BidOpportunity`): mã, tên gói thầu, tên dự án, bên mời thầu (`Partner`), nguồn tin, nguồn vốn (`FundingSource`), hình thức lựa chọn (chữ hoặc cấu hình), loại hợp đồng dự kiến, giá gói thầu, ngày phát hành, **hạn nộp**, ngày mở thầu, hiệu lực hồ sơ dự thầu (ngày), bảo đảm dự thầu yêu cầu (số tiền, số ngày hiệu lực), yêu cầu năng lực tóm tắt (hợp đồng tương tự: loại, số lượng, giá trị tối thiểu, số năm; doanh thu bình quân; nhân sự; thiết bị — ô có cấu trúc để lọc kho), dự kiến liên danh (thành viên `Partner`, tỷ lệ phần vạn, vai trò), người phụ trách, trạng thái (`THEO_DOI`, `CHO_QUYET_DINH`, `THAM_GIA`, `KHONG_THAM_GIA`, `DA_NOP`, `TRUNG`, `TRUOT`, `HUY`), quyết định tham gia (phiên duyệt M14 loại `QUYET_DINH_DU_THAU`).
- **Bảo lãnh dự thầu**: dùng bảng `Guarantee` có sẵn loại `DU_THAU` — sửa để `projectId` thành tùy chọn và thêm `bidOpportunityId` (mục 9), để sổ bảo lãnh và hạn mức ngân hàng (M1) tính cả bảo lãnh dự thầu.
- **Hồ sơ nộp** (`BidSubmission`): cơ hội, ngày giờ nộp, giá dự thầu đã nộp (phương án và phiên bản), giảm giá (nếu có), tệp bản nộp (mã băm, **không sửa, không xóa**), biên nhận. **Làm rõ** (`BidClarification`): ngày, chiều (`BEN_MOI_HOI`, `368_HOI`), nội dung, trả lời, hạn, tệp. **Kết quả**: trúng/trượt, giá trúng, ngày quyết định, lý do trượt (cấu hình nhóm lý do + ghi chú), nhà thầu trúng và giá (nếu công khai).
- **Giá dự thầu** (`BidEstimate`): cơ hội, phương án (A, B, C…), phiên bản, trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET` — qua M14 loại `GIA_DU_THAU`), ghi chú giả định. **Dòng** (`BidEstimateLine`): mã, nội dung, đơn vị, khối lượng mời thầu (nhập Excel theo `boq/readers`), hạng mục. **Phân tích đơn giá** (`BidEstimateCost`): dòng, loại (`VAT_LIEU`, `NHAN_CONG`, `MAY`, `VAN_CHUYEN`, `THAU_PHU`, `KHAC`), đối tượng (vật tư `Material`, nghề, loại máy, chữ), hao phí cho một đơn vị (`Decimal`), đơn giá (đồng), nguồn số liệu (`NHAP_TAY`, `GIA_MUA_GAN_NHAT`, `THUC_TE_CONG_TRINH` + mã bộ số liệu DS-7, `BANG_GIA_PHUONG_AN`). **Bảng giá phương án** (`BidPriceSheet`): giá vật tư, đơn giá công, đơn giá máy dùng chung cho cả phương án (đổi một chỗ, mọi dòng cùng phương án đổi theo). **Tỷ lệ** của phương án: chi phí chung, dự phòng, lợi nhuận dự kiến (phần vạn, người lập nhập; không có mặc định).

### M17.4 Quy tắc
- **Kho năng lực — lọc** (BID-04): theo loại công trình, cấp, tình trạng `HOAN_THANH`, năm hoàn thành trong N năm gần nhất (tính từ ngày lọc), giá trị phần 368 ≥ X (hoặc giá trị hợp đồng ≥ X, chọn được), chỉ hồ sơ "được phép dùng" và đủ tệp minh chứng bắt buộc (cấu hình nhóm tệp bắt buộc, mặc định: hợp đồng + biên bản nghiệm thu hoàn thành). Trả danh sách kèm tệp, xuất Excel và tải tệp gộp (zip). Chứng chỉ doanh nghiệp, chứng chỉ nhân sự hết hạn tại **ngày đóng thầu** của cơ hội bị loại khỏi danh sách đề xuất (hiện riêng mục "hết hạn, cần thay").
- Dự án trong phần mềm có hợp đồng nhận thầu đã có biên bản nghiệm thu hoàn thành (M3) thì gợi ý "đưa vào kho" với số liệu điền sẵn; người có quyền xác nhận.
- **Cơ hội**: trình quyết định tham gia → kiểm tra và **cảnh báo** (không chặn): thiếu chứng chỉ yêu cầu hoặc hết hạn trước ngày đóng thầu; kho không đủ số hợp đồng tương tự theo yêu cầu đã khai; bảo lãnh dự thầu chưa có hoặc hết hạn trước (ngày đóng thầu + số ngày hiệu lực yêu cầu); hạn mức tín dụng còn lại của ngân hàng (M1) không đủ cho bảo lãnh dự thầu. Nhắc trung tâm nhắc hạn loại mới `DAU_THAU`: hạn nộp (mặc định trước 7, 3, 1 ngày), hạn làm rõ, chứng chỉ doanh nghiệp sắp hết hạn (30, 15, 7 ngày như M7).
- **Chuyển trúng thành dự án** (BID-03): một lệnh, chạy trong một giao dịch, **khóa theo cơ hội**: gửi lại lệnh không tạo dự án thứ hai (trả về dự án đã tạo). Tạo: dự án (`Project`), gói thầu (`BidPackage`, ngày phát hành, đóng thầu lấy từ cơ hội), hợp đồng nhận thầu nháp (giá = giá trúng, liên danh theo dự kiến), BOQ phiên bản 0 nháp từ giá dự thầu phương án đã nộp (khối lượng, đơn giá), dự toán nội bộ nháp (M12) từ phân tích chi phí của phương án (khoản mục theo loại: vật liệu → `VL`, nhân công → `NC`, máy → `MTC`, thầu phụ → `TP`, khác → `K`; ánh xạ là cấu hình). Hồ sơ dự thầu gốc (bản nộp, giá dự thầu) giữ nguyên, liên kết sang dự án. Quy định áp dụng cho hợp đồng (PL-13) vẫn do người có quyền xác nhận ở M1 như cũ — mốc phát hành hồ sơ mời thầu, đóng thầu được chuyển sang để phục vụ PL-13.
- **Giá dự thầu** (BID-02): đơn giá một dòng = Σ (hao phí × đơn giá) các thành phần; thành tiền dòng = khối lượng × đơn giá dòng, làm tròn theo dòng nửa lên đến đồng; chi phí chung, dự phòng, lợi nhuận = tỷ lệ × tổng chi phí trực tiếp (làm tròn một lần); tổng giá = tổng trực tiếp + các khoản trên (+ thuế GTGT nếu người lập bật, thuế suất nhập tay). Cách cộng này là **cấu trúc nội bộ đơn giản do phần mềm chọn** để so phương án, ghi rõ trên màn hình; không phải cấu trúc dự toán của nhà nước (PL-51).
- **Phương án độc lập**: phương án là bản riêng (chép toàn bộ dòng, phân tích, bảng giá khi tạo từ phương án khác); đổi giá thép ở phương án B không đổi phương án A. **So sánh phương án**: theo tổng, theo loại chi phí, theo từng dòng — xuất được phần chênh tới dòng (Excel). Phiên bản đã duyệt không sửa; sửa = phiên bản mới.
- **Tham khảo thực tế** (bổ sung 27/11): khi nhập hao phí một thành phần, màn hình hiện số tham khảo — năng suất, đơn giá thực tế theo loại công việc của các công trình đã làm (bộ số liệu DS-7 lưu khi kết thúc hạng mục, có tên công trình, thời gian, độ tin cậy = số ngày số liệu), giá mua gần nhất của vật tư (đơn mua M9-3 đã duyệt, kèm ngày và nhà cung cấp, chỉ cho người có `DON_MUA_XEM`). Người lập bấm "dùng số này" thì ghi nguồn; không tự điền. Khi chưa có DS-7, ô tham khảo năng suất hiện "chưa có số liệu thực tế".
- Pháp lý: PL-13 (quy định áp dụng — mốc đấu thầu), PL-29 (cấm chuyển nhượng thầu — liên danh, thầu phụ dự kiến chỉ cảnh báo ở M1 như cũ), PL-42 (hồ sơ năng lực doanh nghiệp — chứng chỉ có hạn). Đề xuất **PL-56** (thêm vào `docs/10`, `CHUA-DOI-CHIEU`): "Hồ sơ dự thầu: hiệu lực hồ sơ, bảo đảm dự thầu (giá trị, thời hạn), làm rõ hồ sơ" — căn cứ: Luật Đấu thầu và nghị định hướng dẫn hiện hành, chưa đối chiếu. M17 không tự kiểm tra giá trị bảo đảm dự thầu theo tỷ lệ luật định; chỉ so với số yêu cầu người dùng nhập từ hồ sơ mời thầu. Không quy tắc nào ở `CHAN`.

### M17.5 Quyền và vai trò
Thêm vai trò **`PHONG_KE_HOACH`** (phòng kế hoạch – đấu thầu) vào enum `Role`.

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `NANG_LUC_XEM` | Xem, lọc, xuất kho hồ sơ năng lực | Phòng kế hoạch, Phòng hợp đồng, Ban giám đốc |
| `NANG_LUC_SUA` | Lập, sửa công trình đã làm, chứng chỉ doanh nghiệp, báo cáo tài chính năm; cho phép dùng cho dự thầu | Phòng kế hoạch |
| `DAU_THAU_XEM` | Xem cơ hội, hồ sơ nộp, kết quả (không giá dự thầu chi tiết) | Phòng kế hoạch, Phòng hợp đồng, Ban giám đốc |
| `DAU_THAU_SUA` | Lập, sửa cơ hội, làm rõ, hồ sơ nộp, kết quả; trình quyết định tham gia | Phòng kế hoạch |
| `GIA_DU_THAU_SUA` | Lập, sửa giá dự thầu, phương án, bảng giá; trình duyệt giá | Phòng kế hoạch |
| `GIA_DU_THAU_XEM` | Xem giá dự thầu chi tiết (đơn giá, phân tích) | Phòng kế hoạch, Ban giám đốc, Kế toán trưởng |
| `DAU_THAU_CHUYEN_DU_AN` | Chuyển cơ hội trúng thành dự án | Phòng hợp đồng, Ban giám đốc |

Duyệt quyết định tham gia, duyệt giá dự thầu: theo bảng hạn mức M14 (mặc định ban giám đốc). Tài chính năm chỉ người có `NANG_LUC_XEM` và vai trò toàn công ty.

### M17.6 Màn hình
Mục menu mới "Đấu thầu" (nhóm kinh doanh, không cần chọn dự án): thẻ *Cơ hội* (`KpiRow`: đang theo dõi, sắp hạn nộp 7 ngày, đã nộp chờ kết quả, tỷ lệ trúng năm nay theo số gói; bảng có hạn nộp tô màu; dạng cột theo trạng thái trên máy tính); *chi tiết cơ hội* (thông tin, yêu cầu năng lực, khung "đối chiếu năng lực" chạy lọc kho theo yêu cầu đã khai và cảnh báo, liên danh, bảo lãnh, giá dự thầu, làm rõ, hồ sơ nộp, kết quả, nút "Chuyển thành dự án"); *giá dự thầu* (bảng dòng có cột đơn giá, thành tiền; ngăn bên phân tích đơn giá của dòng chọn có ô tham khảo thực tế; bảng giá phương án; so sánh phương án tô chênh; xuất Excel). Mục menu mới "Hồ sơ năng lực": thẻ công trình đã làm, chứng chỉ doanh nghiệp (hạn tô màu), nhân sự (đọc), thiết bị (đọc), tài chính năm; ô lọc theo tiêu chí; nút "Xuất danh sách" và "Tải tệp minh chứng".

### M17.7 Kiểm thử bắt buộc
1. Lọc kho: hợp đồng cầu đường hoàn thành trong 5 năm, giá trị phần 368 từ 90 tỷ đồng trả đúng danh sách giả lập kèm tệp; hồ sơ không được phép dùng hoặc thiếu tệp bắt buộc không vào danh sách; chứng chỉ hết hạn trước ngày đóng thầu bị loại và hiện ở mục "cần thay".
2. Trình quyết định tham gia khi thiếu chứng chỉ hoặc bảo lãnh dự thầu hết hạn trước hạn yêu cầu thì có cảnh báo, vẫn trình được.
3. Gửi lại lệnh chuyển gói trúng chỉ tạo **một** dự án; BOQ nháp và dự toán nháp đúng số của phương án đã nộp; hồ sơ dự thầu gốc không đổi.
4. Tăng giá thép ở phương án B không đổi phương án A; so sánh xuất đúng phần chênh tới dòng.
5. Đơn giá, thành tiền làm tròn theo dòng đến đồng; tổng giá đúng với bộ số giả lập tính tay.
6. Bản nộp đã lưu không sửa, không xóa được qua API.
7. Che: người có `DAU_THAU_XEM` không có `GIA_DU_THAU_XEM` nhận `null` ở đơn giá, phân tích; giá mua gần nhất chỉ hiện cho người có `DON_MUA_XEM`.
8. Bảo lãnh dự thầu không có dự án vẫn vào sổ bảo lãnh và trừ hạn mức ngân hàng; nhắc hạn nộp đúng mốc 7, 3, 1 ngày.

---

## M18 — Bộ chỉ tiêu hiệu quả lấy số liệu từ phần mềm (GOV-04)

### M18.1 Mục tiêu
Một **thư viện chỉ tiêu** tính tự động từ số liệu đã có (tiến độ, giá trị nghiệm thu, thu tiền thực về, vượt định mức, an toàn, đúng hạn hồ sơ…), gán thành **bộ chỉ tiêu** cho ban chỉ huy (dự án) và phòng ban theo kỳ, có mục tiêu, trọng số, chốt kỳ, duyệt kết quả; truy được từ số về chứng từ gốc. KPI cá nhân, giao việc, đánh giá cá nhân và nối lương thưởng là DS-6 (`docs/53`), dùng lại thư viện này.

### M18.2 Phạm vi
- Có: thư viện chỉ tiêu khai trong mã (mỗi chỉ tiêu một hàm tính có kiểm thử); chỉ tiêu nhập tay có minh chứng; bộ chỉ tiêu theo đối tượng (dự án, đơn vị `OrgUnit`) và kỳ (tháng, quý, năm); mục tiêu, trọng số, cách chấm điểm theo bậc thang cấu hình; chốt kỳ (chụp số), duyệt, điều chỉnh có lý do; bảng xếp hạng và xu hướng.
- Không có: người dùng tự viết công thức (bản này không có ngôn ngữ công thức); KPI cá nhân và lương thưởng (DS-6, chờ quy chế lương thưởng QC-13 của 368).

### M18.3 Dữ liệu
- **Chỉ tiêu** (`KpiDefinition`): mã, tên, đơn vị (`PHAN_VAN`, `DONG`, `SO_LUONG`, `NGAY`), chiều tốt (`CAO_TOT`, `THAP_TOT`), đối tượng áp được (`DU_AN`, `DON_VI`), nguồn (`TU_DONG` + mã hàm tính, `NHAP_TAY`), mô tả cách tính hiển thị cho người dùng. Bộ tự động ban đầu (mỗi cái một hàm, chỉ đọc số của phân hệ gốc, không công thức mới ngoài phép đếm, cộng, chia ghi trong mô tả):
  - `THU_TIEN_KY` — tổng tiền **thực thu** (bút toán thu M5 có ngày trong kỳ, phần 368, không lấy số đề nghị thanh toán);
  - `GIA_TRI_NGHIEM_THU_KY` — giá trị biên bản nghiệm thu đạt đã ký trong kỳ (M3, theo đơn giá hợp đồng hiệu lực như bảng lũy kế M3);
  - `GIA_TRI_THANH_TOAN_CHOT_KY` — giá trị kỳ thanh toán nhận thầu được chốt trong kỳ (M4);
  - `TIEN_DO_CHENH` — chênh lệch % thực tế − % kế hoạch của dự án tại ngày cuối kỳ (M12, cần M12-3);
  - `CHI_PHI_THUC_HIEN` — % thực hiện chi phí so dự toán tại ngày cuối kỳ (M12, cần M12-6);
  - `VUOT_DINH_MUC` — số phiếu xuất vượt định mức mức 2 trong kỳ và giá trị vượt (M9-2);
  - `NHAT_KY_DUNG_HAN` — tỷ lệ nhật ký được xác nhận trong số ngày quy định (M2, ngưỡng nhắc của M2);
  - `TON_TAI_DONG_DUNG_HAN` — tỷ lệ tồn tại hiện trường đóng trước hạn (M10);
  - `DE_TRINH_DUNG_HAN` — tỷ lệ đề trình, hỏi đáp được trả lời trong hạn (M10);
  - `SU_CO_AN_TOAN` — số sự việc an toàn theo mức trong kỳ (M2; thêm số liệu của DS-9 khi có);
  - `NO_QUA_HAN` — công nợ phải thu quá hạn tại ngày cuối kỳ (M5).
- **Bộ chỉ tiêu** (`KpiScorecard`): đối tượng (dự án hoặc đơn vị), kỳ (loại, từ ngày – đến ngày), trạng thái (`NHAP`, `DANG_THEO_DOI`, `CHO_DUYET`, `DA_DUYET`), người lập, người duyệt. **Dòng** (`KpiScorecardLine`): chỉ tiêu, mục tiêu, trọng số (phần vạn, tổng các dòng = 10.000), bảng bậc chấm điểm (danh sách ngưỡng → điểm, cấu hình theo dòng hoặc lấy mẫu của chỉ tiêu; **không có bảng mặc định của phần mềm** — người lập nhập), giá trị tính được (chụp khi chốt), thời điểm tính, giá trị điều chỉnh và lý do, người điều chỉnh, điểm, minh chứng (với chỉ tiêu nhập tay).
- **Mẫu bộ chỉ tiêu** (`KpiTemplate`): bộ chỉ tiêu mẫu cho ban chỉ huy, cho phòng ban, để tạo nhanh mỗi kỳ.

### M18.4 Quy tắc
- Trong kỳ: giá trị chỉ tiêu tự động tính khi xem (không lưu), có ghi "tính lúc …". Khi **chốt kỳ**: chụp giá trị của mọi dòng, sau đó số liệu gốc có thay đổi cũng không đổi kết quả đã chốt (hiện chú thích "số liệu gốc đã đổi sau khi chốt: …").
- Mỗi giá trị tự động **truy được về danh sách bản ghi gốc** (bấm số ra danh sách bút toán thu, biên bản, phiếu xuất… có liên kết).
- Điểm dòng = điểm của bậc chứa giá trị (so theo chiều tốt); tổng điểm = Σ điểm × trọng số ÷ 10.000, làm tròn hai chữ số lẻ khi hiển thị (lưu `Decimal`). Đây là cách tổng hợp do phần mềm chọn, ghi rõ trên màn hình; 368 có quy chế riêng thì sửa bảng bậc.
- **Người được đánh giá không tự sửa kết quả**: chỉ huy trưởng, giám đốc dự án của dự án được đánh giá không điều chỉnh, không duyệt bộ chỉ tiêu của dự án mình; người điều chỉnh phải ghi lý do, giữ nguyên số máy tính bên cạnh. Duyệt theo M14 (loại `KHAC` hoặc loại mới `KPI`, mặc định ban giám đốc).
- Chỉ tiêu nhập tay: người nhập khác người duyệt; bắt buộc minh chứng (tệp hoặc ghi chú).
- Phạm vi: người theo dự án chỉ thấy bộ chỉ tiêu của dự án mình; bộ của đơn vị chỉ người thuộc đơn vị đó và vai trò toàn công ty. Chỉ tiêu tiền (`THU_TIEN_KY`, `NO_QUA_HAN`, `CHI_PHI_THUC_HIEN`) che theo quyền xem tiền của phân hệ gốc (`DONG_TIEN_XEM`, `CHI_PHI_XEM`) — người không có quyền thấy điểm nhưng giá trị là `null`.
- Pháp lý: không có. KPI đơn vị không xử lý dữ liệu cá nhân; KPI cá nhân (DS-6) sẽ gắn PL-17.

### M18.5 Quyền
| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `KPI_XEM` | Xem bộ chỉ tiêu trong phạm vi | Ban giám đốc, Giám đốc dự án, Chỉ huy trưởng (dự án mình), trưởng đơn vị |
| `KPI_LAP` | Lập bộ chỉ tiêu, mẫu, nhập chỉ tiêu tay, chốt kỳ | Ban giám đốc, Quản trị |
| `KPI_DIEU_CHINH` | Điều chỉnh giá trị có lý do (không với đối tượng mình thuộc) | Ban giám đốc |

### M18.6 Màn hình
Mục menu mới "Chỉ tiêu" (nhóm quản trị): bảng bộ chỉ tiêu theo kỳ (đối tượng, tổng điểm, xếp hạng, trạng thái); chi tiết bộ (dòng: chỉ tiêu, mục tiêu, giá trị, điểm, trọng số, thanh tiến độ; bấm giá trị ra bản ghi gốc; khối điều chỉnh có lý do); biểu đồ xu hướng 6 kỳ (theo bộ thành phần, SVG nhẹ như M12); mẫu bộ chỉ tiêu; thư viện chỉ tiêu (chỉ đọc mô tả cách tính). Tổng quan lãnh đạo có ô "Chỉ tiêu kỳ này" theo dự án.

### M18.7 Kiểm thử bắt buộc
1. `THU_TIEN_KY` lấy đúng số đã về tài khoản trong kỳ (bút toán thu), không lấy số đề nghị thanh toán; phần thu hộ liên danh chỉ tính phần 368.
2. Mỗi chỉ tiêu tự động khớp bộ số giả lập tính tay; bấm số ra đúng danh sách bản ghi gốc.
3. Chốt kỳ chụp giá trị; sửa số liệu gốc sau khi chốt không đổi kết quả.
4. Chỉ huy trưởng của dự án được đánh giá không điều chỉnh, không duyệt được kết quả của dự án mình; điều chỉnh bắt buộc lý do và giữ số máy tính.
5. Trọng số không đủ 10.000 thì không chuyển `DANG_THEO_DOI` được; điểm theo bậc đúng chiều tốt.
6. Che: người không có `DONG_TIEN_XEM` thấy điểm nhưng giá trị chỉ tiêu tiền là `null`.

---

## 6. Chia việc (chung)
Thứ tự gợi ý: **M14 trước** (các phân hệ sau dùng luồng duyệt chung), M15 sau M14-2, M16 sau M13-4 và M13-6, M17-3 sau M12-5 (tham khảo năng suất chờ DS-7, làm được không có), M18 sau M12-6.
- M14-1 dữ liệu và API bộ luồng duyệt (bảng hạn mức có phiên bản, bậc, cấp, phiên duyệt, bước, ủy quyền, tách nhiệm vụ, nhắc `CHO_DUYET`) · M14-2 chuyển các luồng đang có sang bộ chung với bảng mặc định giữ nguyên hành vi (mọi kiểm thử cũ vẫn đạt) · M14-3 màn hình Chờ tôi duyệt, cấu hình hạn mức có xem trước, ủy quyền, khung Luồng duyệt dùng chung.
- M15-1 ánh xạ, hộp thư đi chứng từ với khóa nghiệp vụ, hàng đợi lỗi, nối các phân hệ nguồn · M15-2 bộ kết nối Excel mở rộng (xuất chứng từ, nhập kết quả, chênh mã), nhật ký giao tiếp, phát lại, khung bộ kết nối phần mềm cụ thể · M15-3 khóa kỳ quản trị ở các phân hệ tiền, đối chiếu công nợ với tệp số dư từ kế toán · M15-4 màn hình Kết nối kế toán và nhãn trạng thái kế toán ở chứng từ gốc.
- M16-1 trạm, cấp phối có phiên bản, mẻ trộn, sai số, nhập tệp trạm, phiếu xuất nguyên liệu nháp · M16-2 vé giao, phiếu cân, nhận ở công trường, đối chiếu trạm – công trường, chi phí nguồn `TRAM_TRON`, cấp hộ thầu phụ, "Lấy từ vé giao" ở nhật ký · M16-3 địa điểm, tuyến, chuyến xe, đối chiếu nhiên liệu theo km, bảng kê tháng xe thuê, giải trình khi duyệt trả hóa đơn · M16-4 màn hình Trạm trộn và Chuyến xe (có điện thoại).
- M17-1 kho hồ sơ năng lực (công trình đã làm, chứng chỉ doanh nghiệp và nhắc, tài chính năm, đọc nhân sự và máy, lọc, xuất, tải tệp) · M17-2 cơ hội dự thầu, bảo lãnh dự thầu không cần dự án, cảnh báo khi trình quyết định, hồ sơ nộp, làm rõ, kết quả, chuyển trúng thành dự án một lần · M17-3 giá dự thầu có phương án và phiên bản, phân tích đơn giá, bảng giá phương án, so sánh, tham khảo thực tế và giá mua gần nhất · M17-4 màn hình Đấu thầu và Hồ sơ năng lực.
- M18-1 thư viện chỉ tiêu tự động, bộ chỉ tiêu, mẫu, chốt kỳ, điều chỉnh, duyệt · M18-2 màn hình Chỉ tiêu và ô ở tổng quan lãnh đạo.

## 7. Điểm cần 368 xác nhận
1. **Ma trận duyệt** (khảo sát D08): hạn mức tiền và cấp duyệt thực tế của từng loại chứng từ; ai được thay người vắng; có cần ký nháy nhiều người cùng cấp không. Mặc định hiện là bảng phiên tự động đặt (mục M14.4).
2. **Phần mềm kế toán** 368 đang dùng là gì, phiên bản nào, có nhập được tệp Excel/XML hay có giao diện kết nối không; **chế độ kế toán** áp dụng (khảo sát D14) để kế toán trưởng nhập tài khoản mặc định; chứng từ nào cần đẩy sang (mặc định: hóa đơn ra vào, thu chi, phiếu kho, kỳ thầu phụ).
3. Có khóa kỳ quản trị theo tháng không; ngày khóa thường là ngày nào của tháng sau.
4. **Trạm trộn**: 368 có mấy trạm, loại gì (bê tông xi măng, bê tông nhựa, cấp phối); máy tính điều khiển trạm xuất được tệp gì; vé giao đang in sẵn số hay tự đánh; có bán ra ngoài không; đơn giá chuyển nội bộ do ai đặt.
5. Sai số cân cho phép của từng thành phần lấy theo cấp phối được duyệt hay quy định nội bộ — ai nhập.
6. **Xe vận chuyển thuê** tính theo chuyến, m3, tấn hay tấn × km; bảng kê tháng do ai lập, ai đối chiếu.
7. **Đấu thầu**: phòng nào phụ trách (mặc định "phòng kế hoạch"); danh sách loại chứng chỉ năng lực đang có; cách lập giá dự thầu hiện nay (Excel, phần mềm dự toán nào) để làm mẫu nhập.
8. **KPI**: bộ chỉ tiêu hiện dùng cho ban chỉ huy và phòng ban (nếu có), kỳ đánh giá, bảng chấm điểm; quy chế lương thưởng (QC-13) cho phần cá nhân ở DS-6.

## 8. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/45` M9-3, `docs/47` M11 mục 4.2, `docs/48` M12 mục 4.4, 4.7, `docs/43` M4-2, `docs/45` M9-4: cấu hình hạn mức và luồng duyệt riêng chuyển sang bộ chung M14 — làm trong M14-2, giữ nguyên hành vi mặc định.
- `docs/44` M5-3: giao diện `AccountingConnector` thêm `exportVouchers`, `importResults`; tệp Excel hiện có (hóa đơn, thu chi, công nợ) giữ nguyên — M15-2. Các phân hệ tiền thêm kiểm tra kỳ quản trị đã khóa — M15-3.
- `docs/40` M1: `Guarantee.projectId` thành tùy chọn, thêm `bidOpportunityId`; sổ bảo lãnh và hạn mức ngân hàng tính cả bảo lãnh dự thầu chưa có dự án — M17-2. Mục 5 vai trò: thêm `TRAM_TRUONG` (M16-1), `PHONG_KE_HOACH` (M17-1).
- `docs/49` M13: hồ sơ máy thêm dung tích thùng; hợp đồng thuê máy thêm đơn vị tính `CHUYEN`, `M3`, `TAN`, `TAN_KM` — làm trong M16-3. Cân của trạm đăng ký như máy để dùng kiểm định.
- `docs/48` M12: sổ chi phí thêm nguồn `TRAM_TRON` — M16-2; khởi tạo dự toán nội bộ từ giá dự thầu — M17-2.
- `docs/41` M2: nút "Lấy từ vé giao" ở phần vật tư — M16-2.
- `docs/46` M7: trung tâm nhắc hạn thêm loại `CHO_DUYET` (M14-1), `TRAM_TRON` (M16-1), `DAU_THAU` (M17-1); tổng quan lãnh đạo thêm ô chỉ tiêu (M18-2).
- DS-5 (nhân sự): kho năng lực đọc hồ sơ nhân sự và chứng chỉ của DS-5 thay cho `KeyPersonnel`. DS-6 (giao việc, KPI cá nhân): dùng thư viện chỉ tiêu và cách chốt kỳ của M18, không tạo thư viện thứ hai. DS-7: lưu bộ số liệu năng suất, đơn giá thực tế theo loại công việc khi kết thúc hạng mục, có hàm tra cứu cho M17-3. DS-8: AI đọc hồ sơ mời thầu (AI-BID) và ghép mẻ – xe – mẫu (AI-MIX) qua lớp AI.
- `docs/10`: thêm đề xuất PL-55, PL-56 (đã thêm trong việc DS-4).

## 9. Ghi chú lập trình (luồng A)

### 9.1 Việc M14-1 (28/11/2026) — bộ luồng duyệt chung: dữ liệu và API
Mã: `app/server/src/approvals/` (hàm thuần `approval-calc.ts`, loại chứng từ và bảng mặc định `approval-doc-types.ts`, trình/duyệt/nhắc `approval-service.ts`, ba bộ điều khiển). Bảng: `ApprovalPolicy`, `ApprovalPolicyTier`, `ApprovalPolicyLevel`, `ApprovalRequest`, `ApprovalStep`, `ApprovalDelegation`. Kiểm thử: `tests/server/approvals.test.ts` (bài bắt buộc 1, 2, 3, 5, 6, 7; bài 4 thuộc M14-2).

API: `GET/POST /han-muc`, `GET/PUT /han-muc/:id`, `POST /han-muc/:id/trinh|duyet|tra-lai|het-hieu-luc`, `POST /han-muc/xem-truoc`; `GET /cho-toi-duyet`, `GET /luong-duyet?loai=&chungTuId=`, `GET /luong-duyet/phien/:id`, `POST /luong-duyet/trinh`, `POST /luong-duyet/phien/:id/quyet-dinh|huy`; `GET/POST /uy-quyen`, `POST /uy-quyen/:id/thu-hoi`. Nhắc loại `CHO_DUYET` trong trung tâm nhắc hạn.

Phiên tự động tự quyết (chưa phải quy chế của 368, cần 368 xác nhận cùng mục 7.1):
1. So hạn mức theo **giá trị tuyệt đối** của số tiền (thay đổi giảm trừ cũng cần cấp trên), như M11. "Từ – đến" tính cả hai đầu; "vượt tỷ lệ", "vượt số ngày" là lớn hơn hẳn. Thiếu giá trị cần so thì điều kiện sai (rơi xuống bậc sau).
2. Cấp `THEO_DU_AN` nhận cả người có vai trò đó gán **toàn công ty**; `TOAN_CONG_TY` chỉ nhận người gán toàn công ty.
3. Cấp `TAT_CA`: phải đủ mọi người có vai trò ở phạm vi, **trừ** người lập, người trình và người đã duyệt cấp khác của cùng phiên (nếu không, cấp không bao giờ xong). Lúc trình, cấp nào không có ai duyệt được thì trả cảnh báo (không chặn).
4. Ủy quyền: người lập ủy quyền phải tự có vai trò xuất hiện trong bảng hạn mức (hiệu lực hoặc mặc định) của các loại chứng từ ủy quyền; lúc duyệt thay chỉ tính vai trò của chính người ủy quyền (không ủy quyền tiếp). Duyệt thay tính là người ủy quyền đã duyệt (cấp `TAT_CA`). Thời điểm ủy quyền theo giờ (ISO 8601), không chỉ theo ngày.
5. Trả lại bắt buộc ghi ý kiến. Một người không duyệt hai cấp của cùng phiên kể cả khi một lần là duyệt thay.
6. Thêm thao tác "thôi dùng" bảng đã hiệu lực (`HET_HIEU_LUC`, quyền `HAN_MUC_DUYET`, có lý do) để quay về phiên bản trước hoặc bảng mặc định.
7. Chỉ loại `KHAC` (tờ trình khác) trình, duyệt qua API chung; các loại có trang chứng từ riêng trình, duyệt ở trang gốc (nối ở M14-2) để trạng thái chứng từ luôn khớp phiên duyệt. Loại `DON_VI` của điều kiện đã có nhưng dự án chưa gắn đơn vị nên hiện luôn sai.
8. Nhắc `CHO_DUYET` tính theo giờ từ lúc bắt đầu chờ cấp hiện tại; khóa nhắc theo phiên + cấp; dòng nhắc không ghi số tiền. Phiên không thuộc dự án không vào nhắc.
9. Quyền mặc định: `HAN_MUC_DUYET` — ban giám đốc; `UY_QUYEN_LAP` — giám đốc dự án, ban giám đốc, kế toán trưởng, chỉ huy trưởng; `UY_QUYEN_QUAN_LY` — ban giám đốc (quản trị có mọi quyền).

Chưa có (việc sau): nối các phân hệ và chép bước duyệt cũ (M14-2); màn hình Chờ tôi duyệt, cấu hình hạn mức, ủy quyền, khung Luồng duyệt (M14-3).

### 9.2 Việc M14-2 (28/11/2026) — nối phân hệ vào bộ chung: phần lõi (đề xuất vật tư, đơn mua)
Việc M14-2 lớn hơn một lần chạy nên làm phần lõi và tách phần còn lại thành M14-2b (hóa đơn nhà cung cấp, kỳ thanh toán), M14-2c (thay đổi hợp đồng, chép bước duyệt cũ `ContractChangeApproval`), M14-2d (dự toán nội bộ, baseline tiến độ).

Đã làm: lớp nối `app/server/src/approvals/module-link.ts` (trình trong cùng giao dịch, quyết định rồi chỉ đổi trạng thái chứng từ khi phiên DA_DUYET hoặc TRA_LAI, hủy phiên khi hủy chứng từ); đề xuất vật tư (gửi, duyệt, từ chối = trả lại, hủy) và đơn mua (trình, duyệt, trả lại, hủy) đi qua bộ chung. Kiểm thử cũ `tests/server/purchasing.test.ts` giữ nguyên và vẫn đạt; thêm `tests/server/approvals-purchasing.test.ts` (3 bài).

Phiên tự động tự quyết:
1. Bảng mặc định của loại chứng từ đọc cấu hình riêng đang có của phân hệ (`defaultTiers`): đơn mua lấy bậc duyệt ở `cau-hinh/mua-hang`; loại duyệt theo QUYỀN (đề xuất vật tư) lấy mọi vai trò đang có quyền duyệt đó (gồm quản trị) — để "ai duyệt được" không đổi.
2. Không chép dữ liệu bằng migration cho đề xuất, đơn mua (không có bảng bước duyệt cũ): chứng từ đang "chờ duyệt" từ trước khi nối thì lần quyết định đầu tiên tự dựng phiên theo bảng đang áp, người trình là người lập gốc, thời điểm trình gốc.
3. Thông báo khi không thuộc cấp duyệt giữ câu "… thuộc bậc duyệt của: <vai trò>. Bạn không thuộc bậc duyệt này." như M9-3. Quyền thao tác của phân hệ (`DON_MUA_XEM`, `VAT_TU_DE_XUAT_DUYET`) vẫn kiểm trước; bộ chung quyết định ai duyệt được chứng từ cụ thể.
4. Tách nhiệm vụ của bộ chung chặt hơn bản cũ một điểm: người TRÌNH (không chỉ người lập) cũng không duyệt được; người lập không tự trả lại chứng từ của mình.

### 9.3 Việc M14-2b (28/11/2026) — duyệt trả hóa đơn nhà cung cấp, duyệt kỳ thanh toán qua bộ chung
- Hóa đơn nhà cung cấp (M9-4): không có bước "trình" riêng — người nhập hóa đơn là người trình, phiên duyệt dựng ở lần duyệt trả đầu tiên. Duyệt trả chỉ ghi quyết định khi hóa đơn khớp ba chiều tại lúc duyệt (lệch thì giữ lại như cũ, không ghi bước duyệt); còn cấp sau thì hóa đơn giữ "chờ duyệt". Hủy hóa đơn thì hủy phiên đang dở.
- Kỳ thanh toán (M4-2): trình duyệt mở phiên trong cùng giao dịch (số tiền so hạn mức: giá trị đề nghị của kỳ, gắn hợp đồng để tính tỷ lệ); duyệt, trả lại khi kỳ đang chờ duyệt là quyết định của cấp đang chờ; trả lại sau khi đã duyệt / đã gửi (bên giao thầu không chấp nhận) không phải quyết định duyệt nên không đụng phiên; hủy kỳ thì hủy phiên đang dở.
- Bảng mặc định: mọi vai trò đang có quyền `HOA_DON_NCC_DUYET_TRA` / `THANH_TOAN_DUYET` (gồm quản trị) — giữ đúng "ai duyệt được". Thông báo tách nhiệm vụ giữ cụm "không được tự duyệt" như bản cũ.
- Kiểm thử cũ M4, M9-4 giữ nguyên; chỉ thêm vài dòng kiểm tra truy vết phiên duyệt vào `payments-summary.test.ts` và `supplier-invoices.test.ts`.

### 9.4 Việc M14-2c (28/11/2026) — duyệt thay đổi hợp đồng (M11) qua bộ chung
- Trình duyệt thay đổi mở phiên duyệt `THAY_DOI_HOP_DONG` trong cùng giao dịch (số tiền so hạn mức: giá trị đề nghị, điều chỉnh giá dùng giá trị ước tính như cũ; số ngày: tổng ngày gia hạn; tỷ lệ theo giá hợp đồng hiệu lực hôm nay). Duyệt, trả lại là quyết định của cấp đang chờ; thay đổi chỉ sang "đã duyệt" (hoặc ghi quyết định của 368 với hợp đồng giao thầu) khi phiên DA_DUYET; hủy thay đổi thì hủy phiên đang dở. Duyệt, trả lại nhận thêm `thayCho` (duyệt thay người ủy quyền).
- Bảng mặc định đọc cấu hình `capDuyet` (AppSetting `thayDoi`). Phiên tự động tự quyết: cấu hình M11 cho phép nhiều cấp có ngưỡng độc lập mà bậc chỉ kết hợp "hoặc" nên không diễn đạt chính xác được; vì vậy lúc trình (và lúc xem trước) bảng mặc định được dựng **theo giá trị của chứng từ**: một bậc gồm đúng các cấp `requiredApprovalLevels` chọn (`defaultTiers(prisma, values)`, `changeTiers`). Khi không có giá trị (danh sách bảng, ủy quyền) hiện hai bậc — chính xác khi chỉ có một cấp có điều kiện như mặc định.
- Khung các cấp (`capDuyet`) và lịch sử (`lichSuDuyet`, thêm `thayCho` khi duyệt thay) của trang thay đổi đọc từ `ApprovalRequest`/`ApprovalStep`. Không ghi `ContractChangeApproval`, `approvalPlan` nữa (giữ để tra); `approvalRound` = số lần trình của phiên.
- Migration `20261128170000_viec_m14_2c_duyet_thay_doi` chép bước cũ sang phiên duyệt (mỗi lần trình một phiên, bảng mặc định, bậc 1; lần trình hiện tại theo `approvalPlan`, lần cũ theo các bước có sẵn; trạng thái TRA_LAI / DANG_DUYET / DA_DUYET / HUY suy từ bước và trạng thái thay đổi) và thêm trigger chặn sửa, xóa `ApprovalStep` (như bảng cũ của M11).
- Tách nhiệm vụ của bộ chung chặt hơn bản cũ: người lập, người trình cũng không tự trả lại thay đổi của mình.
- Kiểm thử: cũ M11 giữ nguyên, trừ một bài đổi chỗ kiểm "bước duyệt không sửa, không xóa" từ bảng cũ sang `ApprovalStep`; thêm `tests/server/approvals-changes.test.ts` (5 bài: bảng mặc định theo cấu hình, hai cấp và trình lại, ủy quyền, hủy, chép bước cũ bằng migration).

### 9.5 Việc M14-2d (28/11/2026) — duyệt dự toán nội bộ, baseline tiến độ (M12) qua bộ chung
- Dự toán nội bộ (M12-5): trình mở phiên `DU_TOAN_NOI_BO` trong cùng giao dịch; duyệt, trả lại là quyết định của cấp đang chờ (nhận thêm `thayCho`); phiên bản chỉ sang "đã duyệt" khi xong mọi cấp; hủy thì hủy phiên đang dở. Kiểm tra "ngày hiệu lực không trước phiên bản đã duyệt gần nhất" chạy sau khi bộ chung kiểm người duyệt, trong cùng giao dịch (lỗi thì không ghi bước duyệt). Đổi trạng thái có chặn hai người bấm cùng lúc.
- Baseline tiến độ (M12-1): không có bước trình — người chụp là người trình, phiên `BASELINE_TIEN_DO` dựng ở lần duyệt đầu (như hóa đơn nhà cung cấp ở M14-2b); còn cấp sau thì baseline vẫn nháp; xóa baseline nháp thì hủy phiên đang dở.
- Bảng mặc định: mọi vai trò đang có `CHI_PHI_DU_TOAN_DUYET` / `TIEN_DO_DUYET` (gồm quản trị) thay cho "giám đốc dự án" ghi ở mục M14.4 — để không đổi "ai duyệt được" (ban giám đốc hiện duyệt được dự toán). Phiên bản trình trước khi nối bộ chung: lần quyết định đầu dựng phiên với người trình, thời điểm trình gốc (không có bảng bước duyệt cũ nên không cần migration).
- Kiểm thử: cũ M12 giữ nguyên và vẫn đạt; thêm `tests/server/approvals-cost-schedule.test.ts` (4 bài). Với M14-2d, phần nối các luồng đang có sang bộ chung (M14-2…M14-2d) đã đủ; còn màn hình (M14-3).

### 9.6 Việc M14-3 (28/11/2026) — màn hình: phần lõi (Chờ tôi duyệt, khung Luồng duyệt)
Việc M14-3 lớn hơn một lần chạy nên làm phần lõi và tách phần còn lại thành M14-3b (cấu hình hạn mức, ủy quyền, khung ở các trang còn lại, ô trên trang chủ điện thoại).
- **Chờ tôi duyệt** (`#/cho-toi-duyet`, `pages/ApprovalInboxPage.tsx`): mục menu ở nhóm Chung, có số đếm (khung bố cục gọi `GET /cho-toi-duyet` như chuông nhắc hạn); lọc loại, dự án (máy chủ lọc); ba ô số liệu (đang chờ tôi, của chính tôi / duyệt thay, chờ quá 1 ngày); bảng: loại, chứng từ, dự án, số tiền (máy chủ che như phân hệ gốc → "—"), người trình, chờ bao lâu, cấp mấy/mấy, tư cách (của tôi / thay ai); "Mở" sang trang chứng từ gốc. API `/cho-toi-duyet` trả thêm `maDuAn`, `tenDuAn`.
- **Khung Luồng duyệt** dùng chung (`approvals/ApprovalFlow.tsx`): lần trình mới nhất — từng cấp, vai trò, trạng thái, ai đã duyệt, "duyệt thay cho", ý kiến, đang chờ ai (gồm người được ủy quyền), bảng hạn mức đã áp (ghi rõ "mặc định do phần mềm đặt, chưa phải quy chế của 368"); các lần trước gập lại; chưa trình thì không hiện. Đã đặt vào: chi tiết thay đổi hợp đồng (thẻ duyệt), kỳ thanh toán (thẻ Tổng hợp), dự toán nội bộ (hộp chi tiết phiên bản).
- Phiên tự động tự quyết: mục menu hiện với mọi tài khoản nội bộ (ai không có gì chờ thì danh sách trống), tài khoản ngoài không có; trên điện thoại mở từ "Thêm" (thanh dưới đã đủ năm mục). Tô màu "chờ" khi quá 24 giờ chỉ để dễ nhìn — mốc nhắc thật theo từng cấp vẫn do máy chủ tính ở trung tâm nhắc hạn. Đường dẫn trang gốc: thay đổi, kỳ thanh toán theo mã; đơn mua, đề xuất, hóa đơn nhà cung cấp mở đúng mục ở thẻ kho; dự toán mở thẻ Dự toán; baseline mở trang tiến độ; tờ trình khác chưa có trang riêng.
- Kiểm thử: `tests/web/approvals.test.tsx` (6 bài); hai bài liệt kê mục menu (`ui.test.tsx`, `admin.test.tsx`) thêm mục mới; một dòng kiểm `maDuAn` ở `tests/server/approvals-changes.test.ts`. Ảnh `cho-toi-duyet-*`; kiểm tra tràn ngang chạy bằng Playwright tại máy làm việc: không trang nào tràn.

### 9.7 Việc M14-3b (28/11/2026) — màn hình còn lại: hạn mức, ủy quyền, khung Luồng duyệt ở các trang còn lại
- **Hạn mức duyệt** (`#/han-muc`, `pages/ApprovalPoliciesPage.tsx`): chọn loại chứng từ; thẻ "Đang áp dụng" (bảng mặc định có ghi chú "chưa phải quy chế của 368", hoặc phiên bản đang hiệu lực) với bậc – cấp dạng bảng; danh sách phiên bản (bấm để xem bậc, cấp); lập phiên bản mới (chép từ bảng đang áp dụng), sửa nháp, trình duyệt bảng, duyệt / trả lại (có lý do), thôi dùng (có lý do); xem trước "chứng từ X đồng, dự án Y, số ngày gia hạn, ngày trình, theo bảng đang áp dụng hoặc một bản nháp/chờ duyệt" — hiện bậc, các cấp và người duyệt được. Hàm thuần soạn và đọc bảng ở `approvals/settings-model.ts`.
- **Ủy quyền duyệt** (`#/uy-quyen`, `pages/ApprovalDelegationsPage.tsx`): ủy quyền của tôi (thu hồi), tôi đang nhận; người có `UY_QUYEN_QUAN_LY` (toàn công ty) xem tất cả, lập hộ (phải ghi văn bản), thu hồi; ghi rõ "không thay giấy ủy quyền pháp lý". Thêm API `GET /uy-quyen/nguoi-dung` (chỉ mã và họ tên của tài khoản nội bộ đang hoạt động; cần `UY_QUYEN_LAP` hoặc `UY_QUYEN_QUAN_LY`) để chọn người.
- Hai trang là thẻ của mục menu "Chờ tôi duyệt" (thanh thẻ chung `approvals/ApprovalTabs.tsx`); thẻ Hạn mức duyệt chỉ hiện với người có `HAN_MUC_CAU_HINH` hoặc `HAN_MUC_DUYET`.
- **Khung Luồng duyệt** đặt thêm vào: đề xuất vật tư, đơn mua, hóa đơn nhà cung cấp ("Luồng duyệt trả"), từng baseline tiến độ ("Luồng duyệt — <tên baseline>"; baseline chưa có lần duyệt nào thì không hiện).
- **Ô Chờ tôi duyệt trên trang chủ điện thoại** (`approvals/ApprovalInboxTile.tsx`, đặt ở trang Dự án): số chứng từ đang chờ, bấm mở danh sách; chỉ hiện trên màn hình hẹp; máy chủ từ chối (tài khoản ngoài) thì không hiện.
- Phiên tự động tự quyết: thời điểm ủy quyền nhập theo giờ máy người dùng, gửi ISO 8601; mặc định từ đầu giờ tới, kéo dài 7 ngày. Xem trước chưa chọn hợp đồng nên điều kiện "vượt tỷ lệ giá hợp đồng" không đúng ở xem trước (rơi xuống bậc sau) — chứng từ thật vẫn tính theo hợp đồng của chứng từ. Form soạn bảng chưa có điều kiện "đơn vị" (dự án chưa gắn đơn vị). Lý do trả lại / thôi dùng bảng hỏi bằng hộp nhập của trình duyệt như các trang cũ.
- Kiểm thử: `tests/web/approvals-settings.test.tsx` (11 bài), một bài máy chủ trong `tests/server/approvals.test.ts` (danh sách người chọn ủy quyền).

### 9.8 Việc M15-1 (28/11/2026) — kết nối kế toán: ánh xạ, hộp thư đi chứng từ, hàng đợi lỗi, nối nguồn (phần lõi)
Mã: `app/server/src/accounting/` (hàm thuần `accounting-calc.ts`, sinh và đồng bộ chứng từ xuất `accounting-outbox.ts`, API `accounting-link.controller.ts`). Bảng `AccountingMapping`, `AccountingOutbox` (migration `20261128180000_viec_m15_1_ket_noi_ke_toan`). Quyền `KE_TOAN_ANH_XA`, `KE_TOAN_KET_NOI` (kế toán, kế toán trưởng; quản trị có mọi quyền). Kiểm thử `tests/server/accounting-outbox.test.ts` (bài bắt buộc 1 và 3).

API: `GET/POST /ke-toan/anh-xa`, `PUT /ke-toan/anh-xa/:id`; `GET/PUT /ke-toan/tai-khoan-mac-dinh`; `GET /ke-toan/hop-thu-di` (lọc trạng thái, loại, dự án, tháng; số đếm theo trạng thái), `GET /ke-toan/hop-thu-di/loi` (nhóm theo câu lỗi), `GET /ke-toan/hop-thu-di/:id`, `POST /ke-toan/hop-thu-di/kiem-lai`.

Nguồn đã nối (gọi trong cùng giao dịch với sự kiện gốc): hóa đơn bán ra (lập, hủy, thay thế), thu chi (ghi, hủy), hóa đơn nhà cung cấp (duyệt trả, hủy), kỳ thanh toán hợp đồng giao thầu (chốt, hủy chốt). Các nguồn còn lại làm ở M15-1b (mục 9.9).

Phiên tự động tự quyết (chưa phải yêu cầu của 368, cần xác nhận cùng mục 7.2):
1. Cách ghi một kiểu cho mọi nguồn (như sổ chi phí M12-6): tính nội dung lẽ ra phải xuất theo trạng thái hiện tại của chứng từ gốc rồi so với bản ghi còn hiệu lực. Nội dung đổi khi **chưa xuất** thì thay tại chỗ (cùng khóa); khi **đã xuất** thì bản cũ `CAN_HUY`, bản mới số lần thay đổi + 1. Chứng từ gốc hết đủ điều kiện (hủy, hủy chốt): đã xuất → `CAN_HUY`; **chưa xuất → `DA_HUY` ngay** (không có gì phải hủy bên kế toán). Chốt lại sau hủy chốt sinh bản mới số lần + 1.
2. Mã loại chứng từ (`LOAI_CHUNG_TU`) là ánh xạ bắt buộc như đối tượng, công trình: chưa có thì chứng từ vào `LOI`. Hóa đơn nhà cung cấp cần thêm mã vật tư của từng dòng.
3. Ánh xạ có hiệu lực từ ngày; chứng từ dùng dòng hiệu lực muộn nhất có ngày ≤ ngày chứng từ. Đổi mã từ một ngày = thêm dòng mới; sửa dòng đang có (mã, tên) có nhật ký. Chứng từ đã xuất giữ mã đã gửi; "kiểm lại" chỉ tra lại bản ghi chưa xuất.
4. Tài khoản mặc định theo loại chứng từ: phần mềm không đặt sẵn; chưa nhập không phải lỗi; PUT chỉ thay các loại có gửi lên.
5. Hóa đơn bán ra: chỉ hóa đơn chiều bán ra còn hiệu lực (chưa hủy, chưa bị thay thế); hóa đơn bị thay thế cần hủy bên kế toán, hóa đơn thay thế là chứng từ mới. Hóa đơn chiều mua vào của hợp đồng giao thầu chưa xuất (đặc tả chỉ nêu hóa đơn nhà cung cấp cho `HOA_DON_VAO`).
6. Kỳ thầu phụ: số liệu lấy từ số đã chụp khi trình duyệt (giá trị kỳ, thuế, thu hồi tạm ứng, giữ lại, khấu trừ khác, đề nghị thanh toán), đối tượng là bên nhận thầu của hợp đồng giao thầu, ngày chứng từ là ngày cuối kỳ.
7. Chưa có xuất tệp, nhập kết quả, phát lại, nhật ký giao tiếp (M15-2): bài kiểm thử giả lập trạng thái "đã xuất" bằng cách ghi thẳng vào bảng.

### 9.9 Việc M15-1b (28/11/2026) — kết nối kế toán: nối các nguồn còn lại
- **Chi trả nhà cung cấp** (`CHI_NCC`): ghi lần chi, đặt lại phân bổ, hủy lần chi — trong cùng giao dịch. Nội dung gồm phân bổ vào từng hóa đơn và phần trả trước; đổi phân bổ khi chứng từ đã xuất thì bản cũ `CAN_HUY`, bản mới số lần thay đổi + 1 (kế toán trừ công nợ theo hóa đơn nên phân bổ là một phần của chứng từ).
- **Phiếu kho** (`NHAP_KHO`, `XUAT_KHO`): khi ghi sổ. Phiếu nhập và **phiếu hoàn** → `NHAP_KHO` (hoàn kho là nhập lại, ghi số phiếu xuất gốc); phiếu xuất → `XUAT_KHO`. Giá trị lấy theo sổ kho lúc ghi sổ. Cần mã kho, mã vật tư từng dòng, mã công trình; phiếu nhập theo đơn mua thêm mã đối tượng của nhà cung cấp. Phiếu đã ghi sổ không sửa, không xóa nên mỗi phiếu chỉ sinh một bản ghi.
- **Chi phí ghi tay** (`CHI_PHI_GHI_TAY`): ghi tay, đảo, nhập từ tệp Excel (mỗi bút toán một chứng từ). Cần mã khoản mục (ánh xạ theo **mã** khoản mục M12, ví dụ `CPC`) và mã công trình. Sổ chi phí chỉ thêm nên **bút toán đảo là chứng từ riêng số âm** (ghi mã bút toán gốc), bút toán gốc giữ nguyên trạng thái.
- Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7.2): phiếu **điều chuyển, kiểm kê, điều chỉnh** và phiếu của **kho công ty** (không thuộc dự án) chưa xuất sang kế toán — điều chuyển nội bộ không đổi giá trị, kiểm kê/điều chỉnh và kho công ty cần 368 cho biết kế toán có theo dõi ở phần mềm kế toán không. Bút toán sổ chi phí tự gom (kho xuất, thầu phụ, hóa đơn nhà cung cấp, chấm công, ca máy) không xuất riêng vì chứng từ gốc của chúng đã xuất hoặc là số quản trị nội bộ.
- Kiểm thử: thêm vào `tests/server/accounting-outbox.test.ts` (phần phiếu kho, chi trả nhà cung cấp trong bài hóa đơn nhà cung cấp; một bài chi phí ghi tay).

### 9.10 Việc M15-2 (29/11/2026) — kết nối kế toán: xuất tệp chứng từ, nhập kết quả, nhật ký giao tiếp, phát lại
Mã: `app/server/src/accounting/accounting-exchange.controller.ts`; hàm thuần `voucherExportRow`, `voucherExportLines`, `planResultRow`, `exchangeOutcome` trong `accounting-calc.ts`; bộ kết nối `app/server/src/cashflow/accounting-connector.ts` thêm `exportVouchers`, `importResults` và khung `SoftwareAccountingConnectorFrame`. Bảng `AccountingExchange`, `AccountingRefMismatch` (migration `20261129100000_viec_m15_2_giao_tiep_ke_toan`). Kiểm thử `tests/server/accounting-exchange.test.ts` (bài bắt buộc 2, 4, 7).

API: `POST /ke-toan/xuat` (mặc định mọi chứng từ chờ xuất và cần hủy trong phạm vi, lọc `duAnId`; hoặc đúng danh sách `ids` — xuất lại được), `POST /ke-toan/nhap-ket-qua` (tệp, trường `tep`), `GET /ke-toan/giao-tiep` (lọc `chieu`), `GET /ke-toan/giao-tiep/:id`, `GET /ke-toan/giao-tiep/:id/tep`, `POST /ke-toan/giao-tiep/:id/phat-lai`, `GET /ke-toan/chenh-ma`, `POST /ke-toan/chenh-ma/:id/xu-ly` (`dungMa`: `HIEN_TAI` | `NHAP_VE`, ghi chú bắt buộc), `POST /ke-toan/hop-thu-di/:id/da-huy`.

Tệp Excel (bố cục riêng của phần mềm): trang "Chung tu" một dòng một chứng từ — khóa nghiệp vụ, loại, mã loại chứng từ, lần thay đổi, ngày, số, diễn giải, dự án, mã đối tượng, mã công trình, mã khác (kho, vật tư, khoản mục), trước thuế, thuế, số tiền, tài khoản nợ/có/thuế, cột "Mã chứng từ bên kế toán" để kế toán điền rồi nhập lại; trang "Dong chung tu" (dòng vật tư của phiếu kho, hóa đơn nhà cung cấp); trang "Chung tu can huy".

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7.2):
1. Xuất, nhập, phát lại, nhật ký giao tiếp cần `KE_TOAN_KET_NOI` **toàn công ty** (nhật ký giao tiếp là của cả công ty); chứng từ chọn để xuất vẫn qua lớp lọc phạm vi. Kế toán theo dự án vẫn xem hộp thư đi, chênh mã của dự án mình.
2. Số tiền của dòng: `tong` (hóa đơn, kỳ thầu phụ), `soTien` (thu chi, chi trả nhà cung cấp, chi phí ghi tay), `tongGiaTri` (phiếu kho). Mã đã ánh xạ lấy từ bản chụp lúc sinh chứng từ (đã xuất thì giữ mã đã gửi).
3. Chứng từ cần hủy nằm ở trang riêng của mọi lần xuất cho tới khi kế toán bấm "đã hủy bên kế toán" (`CAN_HUY` → `DA_HUY`).
4. Nhập kết quả: dòng lỗi (khóa không có, chứng từ chưa xuất) không chặn dòng khác — kết quả `CO_LOI`, phát lại được; tệp không đọc được thì không ghi gì (`LOI`). Mã khác mã đã có → danh sách chênh mã (mỗi cặp mã chỉ một dòng mở); kế toán chọn giữ mã hiện tại hoặc lấy mã nhập về, có nhật ký.
5. Phát lại chỉ cho lần giao tiếp có lỗi: nhập — đọc lại đúng tệp đã lưu; xuất — xuất lại đúng các chứng từ của lần đó. Không sinh bản ghi chứng từ.
6. Bộ kết nối chọn bằng biến môi trường `KE_TOAN_BO_KET_NOI` (mặc định `EXCEL`); khung cho phần mềm cụ thể chỉ báo "chưa viết, cần tài liệu kết nối chính thức". Khóa, mật khẩu (nếu sau này có) chỉ ở biến môi trường, không vào nhật ký.
7. Chưa có: màn hình (M15-4), nhập ánh xạ từ Excel (thẻ Ánh xạ, M15-4).

### 9.11 Việc M15-3 (29/11/2026) — kết nối kế toán: khóa kỳ quản trị, đối chiếu công nợ
Mã: kiểm tra chặn `app/server/src/accounting/management-period.ts` (`assertPeriodsOpen`, `lockedPeriodProblem`, hàm thuần `lockedPeriodMessage`), API `accounting-period.controller.ts`, hàm thuần đối chiếu `balance-reconcile-calc.ts` (`parseBalanceSheets`, `reconcileBalances`). Bảng `ManagementPeriod`, `AccountingBalanceImport`, `AccountingBalanceLine` (migration `20261129130000_viec_m15_3_ky_quan_tri_doi_chieu`). Quyền `KY_QUAN_TRI_KHOA` (kế toán trưởng), `KY_QUAN_TRI_MO` (kế toán trưởng, ban giám đốc), `DOI_CHIEU_KE_TOAN` (kế toán, kế toán trưởng) — đều cần vai trò toàn công ty. Kiểm thử `tests/server/accounting-period.test.ts` (bài bắt buộc 5, 6).

API: `GET /ke-toan/ky-quan-tri?nam=` (lịch 12 tháng), `POST /ke-toan/ky-quan-tri/:thang/khoa`, `POST /ke-toan/ky-quan-tri/:thang/mo-lai` (`lyDo` bắt buộc), `GET /ke-toan/ky-quan-tri/:thang/nhat-ky`; `GET /ke-toan/so-du/mau` (tệp mẫu), `POST /ke-toan/so-du` (tệp `tep`, `ngay`, `loai` = `CONG_NO_PHAI_THU` | `CONG_NO_PHAI_TRA`), `GET /ke-toan/so-du`, `GET /ke-toan/so-du/:id/doi-chieu`.

Chỗ chặn khi ngày chứng từ thuộc tháng đã khóa (trả 409, câu tiếng Việt, kèm `kyQuanTriKhoa`): M4 kỳ thanh toán — lập, sửa, ghi giá trị chấp nhận, chốt, hủy chốt, hủy (theo ngày cuối kỳ); M5 thu chi — ghi, sửa phân bổ, hủy; hóa đơn — lập (và thay thế hóa đơn của tháng khóa), hủy; M9 phiếu kho — ghi sổ; hóa đơn nhà cung cấp — nhập, duyệt trả, hủy; chi trả nhà cung cấp — ghi, sửa phân bổ, hủy; M12 sổ chi phí — ghi tay, bút toán đảo (theo ngày đảo), nhập Excel (báo ngay ở lần đọc thử); M13 — duyệt thẻ chấm công (theo ngày của thẻ).

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7.2):
1. Chỉ khóa được tháng đã kết thúc; tháng đã mở lại thì khóa lại được. Lịch kỳ quản trị ai đăng nhập cũng xem (không có số tiền).
2. Phiếu kho nháp, kỳ thanh toán nháp bị xóa, nghĩa vụ hóa đơn (miễn, bỏ miễn), chấm công nháp không bị chặn: chưa vào sổ. Thẻ chấm công chỉ chặn bước duyệt.
3. Số dư phần mềm tính theo chứng từ đến hết ngày số dư, cùng cách kế toán ghi sổ công nợ (không theo giá trị kỳ thanh toán): phải thu = hóa đơn bán ra còn hiệu lực − tiền đã thu (hợp đồng nhận thầu, phần 368 theo hàm liên danh có sẵn); phải trả = hóa đơn mua vào còn hiệu lực − tiền đã chi (hợp đồng giao thầu) + hóa đơn nhà cung cấp đã duyệt trả − tiền đã chi cho nhà cung cấp (kể cả trả trước). Hóa đơn, thu chi đã hủy thì không tính (theo trạng thái hiện tại). Đối tác lấy theo chứng từ, mã đối tượng theo ánh xạ hiệu lực tại ngày số dư.
4. Tệp số dư theo bố cục riêng của phần mềm (trang "So du", cột "Mã đối tượng", "Mã công trình" tùy chọn, "Số dư"); có lỗi ở một dòng thì không ghi dòng nào. Dòng có mã công trình so với phần của dự án đó; dòng không có mã công trình nhận phần còn lại của đối tác. Đối tác có số dư mà tệp không có dòng cũng thành dòng chênh.
5. Chứng từ gây chênh nêu theo chứng từ xuất của đối tác đến ngày số dư: chưa xuất (chờ xuất, lỗi), đã xuất chưa hạch toán, chênh mã còn mở.
6. Chưa có: màn hình (M15-4, thẻ Kỳ quản trị và Đối chiếu).

### 9.12 Việc M15-4 (29/11/2026) — kết nối kế toán: màn hình và nhãn trạng thái ở trang chứng từ gốc
Mã: trang `app/web/src/pages/AccountingPage.tsx` (đường dẫn `#/ke-toan/<thẻ>`, mục menu "Kết nối kế toán" nhóm Hợp đồng và tiền), kiểu và hàm thuần `app/web/src/accounting/model.ts`, nhãn `app/web/src/accounting/AccountingStatus.tsx` (`AccountingStatusBadge`, `useAccountingStatuses`). Máy chủ thêm: `GET /ke-toan/anh-xa/ung-vien?loai=&q=` (ứng viên mã nội bộ, kèm mã kế toán đang có), `GET /ke-toan/trang-thai?nguon=&ids=` (nhãn ở trang gốc, qua lớp lọc phạm vi dự án, không có tiền), nhóm lỗi `GET /ke-toan/hop-thu-di/loi` kèm `anhXa` (mã nội bộ còn thiếu); hàm thuần `missingRefOf`, `currentOutboxRecord` ở `accounting-calc.ts`. Kiểm thử `tests/server/accounting-screens.test.ts`, `tests/web/accounting.test.tsx`.

Nhãn trạng thái kế toán đặt ở: hóa đơn bán ra và sổ thu chi (dòng tiền), bút toán ghi tay (sổ chi phí), phiếu kho, kỳ thanh toán (chỉ kỳ thầu phụ có bản ghi), hóa đơn nhà cung cấp. Chi trả nhà cung cấp chưa có trang chi tiết nên chưa có nhãn.

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7.2):
1. Nhãn ở trang chứng từ gốc ai xem được chứng từ của dự án thì xem được (chỉ trạng thái và mã hạch toán, không có nội dung, số tiền); lỗi ánh xạ hiện là "chưa xuất (thiếu ánh xạ)".
2. Mục menu hiện với người có một trong các quyền KE_TOAN_KET_NOI, KE_TOAN_ANH_XA, KY_QUAN_TRI_KHOA, KY_QUAN_TRI_MO, DOI_CHIEU_KE_TOAN (ban giám đốc thấy để mở lại kỳ).
3. "Xuất tệp" xuất mọi chứng từ chờ xuất và cần hủy (theo dự án đang lọc nếu có) rồi tải ngay tệp vừa xuất; dòng đã xuất có nút "Xuất lại". Thêm ánh xạ từ thẻ Lỗi mặc định hiệu lực từ 01/01/2000 (sửa được) rồi tự "kiểm lại".
4. Chưa có: nhập ánh xạ từ Excel, màn hình tài khoản mặc định theo loại chứng từ (việc M15-4b).

### 9.13 Việc M15-4b (29/11/2026) — kết nối kế toán: nhập ánh xạ từ Excel, màn hình tài khoản mặc định
Mã: hàm thuần `app/server/src/accounting/mapping-import-calc.ts` (`parseMappingSheets`, `parseMappingKind`, `parseMappingDate`, `planMappingLine`), API `GET /ke-toan/anh-xa/mau` (tệp mẫu: trang "Anh xa" và trang "Danh muc"), `POST /ke-toan/anh-xa/nhap` (tệp `tep`; `xemTruoc` = `1` thì chỉ xem trước) ở `accounting-link.controller.ts`; thẻ Ánh xạ thêm hộp "Nhập từ Excel" và khung "Tài khoản mặc định theo loại chứng từ" (API `GET/PUT /ke-toan/tai-khoan-mac-dinh` có từ M15-1). Kiểm thử thêm ở `tests/server/accounting-screens.test.ts`, `tests/web/accounting.test.tsx`.

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7.2):
1. Cột "Mã nội bộ" ghi mã nghiệp vụ (mã đối tác, dự án, vật tư, kho, khoản mục, loại chứng từ), máy chủ tra ra bản ghi; cột "Loại" ghi mã hoặc tên tiếng Việt; "Hiệu lực từ" dạng dd/mm/yyyy, để trống là 01/01/2000.
2. Cùng loại + mã nội bộ + ngày hiệu lực đã có thì sửa mã, tên bên kế toán (giống nút Sửa, có nhật ký); khác ngày thì thêm dòng mới; y hệt thì giữ nguyên. Tệp không có cột "Tên bên kế toán" thì giữ tên đang có.
3. Lỗi ở bất kỳ dòng nào (loại lạ, thiếu mã, ngày sai, mã nội bộ không có, dòng lặp) thì không ghi dòng nào. Nhập xong không tự "kiểm lại"; màn hình nhắc bấm "Kiểm lại" ở thẻ Lỗi.

### 9.14 Việc M17-1 (30/11/2026) — kho hồ sơ năng lực: dữ liệu và API
Mã: bảng `ReferenceProject`, `CompanyCertificate`, `FinancialYear`, `CapabilityFile` (migration `20261130000000_viec_m17_1_ho_so_nang_luc`), vai trò `PHONG_KE_HOACH` và bảy quyền của mục M17.5 (`permissions.ts`); hàm thuần `app/server/src/bidding/capability-calc.ts` (cấu hình `nangLuc`, lọc, tách còn hạn / cần thay, gộp nhân sự), API `app/server/src/bidding/capability.controller.ts`, nhắc `capability-reminders.ts`. Kiểm thử `tests/server/capability.test.ts`.

API: `GET/PUT /cau-hinh-nang-luc`; `GET/POST /nang-luc/cong-trinh`, `GET/PATCH /nang-luc/cong-trinh/:id`, `POST /nang-luc/cong-trinh/:id/cho-phep-dung`; `GET/POST /nang-luc/chung-chi`, `PATCH /nang-luc/chung-chi/:id`; `GET /nang-luc/tai-chinh`, `PUT /nang-luc/tai-chinh/:nam`; `POST /nang-luc/tep`, `GET/DELETE /nang-luc/tep/:id`; `GET /nang-luc/nhan-su`, `GET /nang-luc/thiet-bi`; `GET /nang-luc/loc`, `/nang-luc/loc/xuat-excel`, `/nang-luc/loc/goi` (tham số `loaiCongTrinh`, `capCongTrinh`, `soNam`, `giaTriToiThieu`, `theoGiaTri` = `PHAN_368`/`HOP_DONG`, `ngayLoc`, `ngayDongThau`).

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. Kho là danh mục toàn công ty (không lọc phạm vi dự án). Xem, lọc, xuất: `NANG_LUC_XEM` ở bất kỳ phạm vi nào; lập, sửa, cho phép dùng, tải tệp: `NANG_LUC_SUA` ở vai trò toàn công ty; báo cáo tài chính năm: vai trò toàn công ty (người khác nhận `taiChinh: null` khi lọc, 403 khi mở thẳng).
2. "Năm hoàn thành trong N năm gần nhất" = từ năm (năm của ngày lọc − N) trở đi; ví dụ lọc năm 2026 với N = 5 thì từ năm 2021.
3. Còn hạn tại ngày đóng thầu: hết hạn đúng ngày đóng thầu vẫn tính còn hạn; không ghi ngày hết hạn là không thời hạn. Không truyền ngày đóng thầu thì tính tại ngày lọc (M17-2 sẽ truyền ngày đóng thầu của cơ hội).
4. Công trình khớp tiêu chí nhưng chưa được phép dùng hoặc thiếu tệp bắt buộc không vào danh sách, trả riêng ở `congTrinhKhongDat` kèm lý do để người lập biết cần bổ sung gì.
5. Tệp minh chứng lưu bảng riêng `CapabilityFile` (bảng `Attachment` bắt buộc có dự án). Gỡ tệp tải nhầm có nhật ký; tệp trên đĩa giữ lại. Tệp gộp gồm tệp của công trình đạt và chứng chỉ doanh nghiệp còn hạn.
6. Nhân sự đọc `KeyPersonnel` mọi dự án (không qua lớp lọc), gộp theo tên (bỏ khoảng trắng thừa, không phân biệt hoa thường), lấy chứng chỉ có hạn xa nhất; bỏ người đã xử lý yêu cầu xóa dữ liệu cá nhân. Thiết bị: máy `CUA_368` chưa ngừng dùng, chưa trả; máy cần kiểm định lấy hạn của lần kiểm định đạt xa nhất, chưa kiểm định thì vào "cần thay".
7. Xem lọc, xem nhân sự, xuất Excel ghi nhật ký truy cập nhóm hồ sơ nhân sự; tệp gộp ghi nhóm đơn giá (có hợp đồng).
8. Nhắc `DAU_THAU`: chứng chỉ doanh nghiệp đang dùng có hạn, theo mốc chung của trung tâm nhắc hạn (mặc định 30, 15, 7 ngày), gửi người có `NANG_LUC_SUA` toàn công ty; không thuộc dự án.
9. Cấu hình mặc định: loại công trình Cầu, Đường, Nút giao, Hạ tầng kỹ thuật, Khác; loại chứng chỉ Chứng chỉ năng lực hoạt động xây dựng, Chứng nhận hệ thống quản lý, Giấy phép, Khác; nhóm tệp bắt buộc: hợp đồng + biên bản nghiệm thu hoàn thành. Giá trị phần 368 không được lớn hơn giá trị hợp đồng; công trình hoàn thành phải ghi năm hoàn thành.
10. Chưa có: gợi ý "đưa vào kho" từ dự án có biên bản nghiệm thu hoàn thành và lấy số liệu từ M1, M3 khi công trình gắn dự án (việc M17-1b); màn hình (M17-4).

### 9.15 Việc M17-1b (30/11/2026) — gợi ý "đưa vào kho" từ dự án, số liệu lấy từ M1, M3
Mã: cột `ReferenceProject.contractId` (duy nhất; migration `20261130020000_viec_m17_1b_nang_luc_tu_du_an`), hàm `app/server/src/bidding/capability-from-project.ts` (hàm thuần `deriveReferenceFacts`, `effectiveCompletionRecords`, `matchWorkType`; đọc `loadContractContexts`), API trong `capability.controller.ts`. Kiểm thử `tests/server/capability-from-project.test.ts`.

API: `GET /nang-luc/goi-y` (NANG_LUC_XEM); `POST /nang-luc/goi-y/:hopDongId/dua-vao-kho` (NANG_LUC_SUA toàn công ty; thân: `ma` bắt buộc; `ten`, `loaiCongTrinh`, `capCongTrinh`, `diaDiem`, `vaiTro`, `tenChuDauTu`, `ghiChu` tùy chọn, không ghi thì lấy số điền sẵn). `POST/PATCH /nang-luc/cong-trinh` nhận thêm `hopDongId`; công trình trả thêm `hopDongId`, `nguonSoLieu` (`HOP_DONG`/`NHAP_TAY`).

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. Gợi ý theo **từng hợp đồng nhận thầu** (một dự án nhiều hợp đồng thì nhiều gợi ý); mỗi hợp đồng vào kho một lần (gửi lại lệnh trả 409, không tạo công trình thứ hai). Gợi ý chỉ hiện hợp đồng chưa có trong kho.
2. Căn cứ "đã nghiệm thu hoàn thành": biên bản loại `HOAN_THANH` đã ký, kết luận đạt hoặc đạt có điều kiện, chưa hủy, không bị phiên bản mới đã ký thay thế; năm hoàn thành = năm của biên bản muộn nhất. Chưa có thì tình trạng `DANG_THI_CONG`.
3. Giá trị hợp đồng = giá trị phiên bản hiệu lực hôm nay (chưa có thì giá ban đầu); phần 368 = cách tính phần 368 của liên danh (CON-02). Năm khởi công = mốc `KHOI_CONG` (ngày thực tế, không có thì ngày theo hợp đồng), không có mốc thì ngày hiệu lực, rồi ngày ký.
4. Năm trường giá trị hợp đồng, phần 368, năm khởi công, năm hoàn thành, tình trạng của công trình gắn hợp đồng **không nhập tay**: gửi kèm là lỗi 400. Khi xem, lọc, xuất, số liệu đọc lại từ M1, M3 tại lúc đó (phụ lục, biên bản ký sau tự cập nhật); bản lưu trong bảng là bản chụp lúc lập/sửa gần nhất.
5. Gắn dự án mà không chọn hợp đồng: dự án có đúng một hợp đồng nhận thầu thì tự gắn; nhiều hợp đồng thì phải chọn; không có hợp đồng nào thì nhập tay như M17-1. Bỏ gắn dự án (`duAnId: null`) → công trình thành nhập tay, giữ số đã lưu.
6. Điền sẵn: tên = tên dự án, chủ đầu tư = chủ đầu tư của dự án, cấp, địa điểm theo dự án; loại công trình khớp cấu hình `nangLuc.loaiCongTrinh` theo mã hoặc tên (không khớp thì người lập phải chọn); vai trò của 368: có liên danh → thành viên liên danh, bên giao là chủ đầu tư (hoặc dự án chưa ghi chủ đầu tư) → thầu chính, còn lại → thầu phụ (sửa được).
7. Xác nhận đưa vào kho **không** tự bật "được phép dùng cho hồ sơ dự thầu" và không tự chép tệp minh chứng: người lập vẫn cho phép dùng và tải tệp như M17-1. Nhật ký ghi `DUA_VAO_KHO_TU_HOP_DONG` kèm mã biên bản hoàn thành làm căn cứ.

### 9.16 Việc M17-2 (30/11/2026) — cơ hội dự thầu, bảo lãnh dự thầu không cần dự án, hồ sơ nộp, kết quả, chuyển trúng thành dự án
Mã: `app/server/src/bidding/bid-calc.ts` (hàm thuần: lược đồ yêu cầu năng lực và liên danh dự kiến, cảnh báo `decisionWarnings`, ngày đóng thầu, mốc nhắc, chuyển trạng thái), `bids.controller.ts` (API), `bid-convert.ts` (chuyển trúng thành dự án), `bid-reminders.ts` (nhắc `DAU_THAU`). Bảng `BidOpportunity`, `BidSubmission`, `BidClarification`; `Guarantee.projectId`, `GuaranteeAmendment.projectId` thành tùy chọn, thêm `Guarantee.bidOpportunityId` (migration `20261130140000_viec_m17_2_co_hoi_du_thau`, có trigger chặn sửa, xóa `BidSubmission`). Kiểm thử `tests/server/bids.test.ts` (bài bắt buộc M17 số 2, 6, 8 và phần dự án – gói thầu – hợp đồng nháp của số 3).

API: `GET/PUT /cau-hinh-dau-thau` (mốc nhắc hạn nộp, nhóm lý do trượt); `GET/POST /dau-thau/co-hoi`, `GET/PUT /dau-thau/co-hoi/:id`, `GET /dau-thau/co-hoi/:id/doi-chieu-nang-luc`, `POST /dau-thau/co-hoi/:id/trinh-quyet-dinh|quyet-dinh|khong-tham-gia|huy|bao-lanh|lam-ro|ho-so-nop|ket-qua|chuyen-du-an`; `POST /dau-thau/lam-ro/:id/tra-loi|tep`, `GET /dau-thau/lam-ro/tep/:id`; `GET /dau-thau/ho-so-nop/:id/tep`. Không có đường sửa, xóa hồ sơ nộp.

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. Quyết định tham gia đi qua bộ luồng duyệt M14 loại `QUYET_DINH_DU_THAU` (chứng từ không thuộc dự án, số tiền so hạn mức = giá gói thầu); bảng mặc định một cấp ban giám đốc toàn công ty (đổi từ "giám đốc dự án" đặt tạm ở M14-1, theo mục M17.5). Trả lại → về "đang theo dõi", sửa và trình lại được; "không tham gia" khi đang chờ thì hủy phiên duyệt.
2. Ngày đóng thầu = ngày theo giờ Việt Nam của hạn nộp; chứng chỉ, bảo lãnh xét hạn tại ngày đó. Bảo lãnh dự thầu phải còn hạn tới ngày đóng thầu + số ngày hiệu lực bảo đảm yêu cầu (không ghi số ngày thì chính ngày đóng thầu). Cảnh báo hạn mức: đã có bảo lãnh thì báo khi ngân hàng phát hành bị vượt hạn mức; chưa có thì báo khi không ngân hàng nào còn đủ hạn mức (ngân hàng chưa đặt hạn mức không tính là đủ). Cảnh báo hợp đồng tương tự dùng đúng bộ lọc kho M17-1 với yêu cầu đã khai.
3. Yêu cầu năng lực có thêm ô "loại chứng chỉ yêu cầu" (mã trong `nangLuc.loaiChungChi`) để cảnh báo thiếu chứng chỉ; nhân sự, thiết bị yêu cầu chỉ lưu để xem (chưa đối chiếu tự động).
4. Bảo lãnh dự thầu lập ở cơ hội (DAU_THAU_SUA hoặc BAO_LANH_SUA toàn công ty); bên nhận mặc định là bên mời thầu. Chưa có dự án thì chỉ người thấy toàn công ty (ban giám đốc, kế toán trưởng, quản trị) thấy trong sổ bảo lãnh và nhắc `BAO_LANH`; phòng kế hoạch xem ở trang cơ hội. Khi chuyển dự án, bảo lãnh dự thầu của cơ hội gắn sang dự án mới.
5. Nhắc `DAU_THAU`: hạn nộp của cơ hội chưa nộp (theo dõi, chờ quyết định, tham gia) và hạn làm rõ chưa trả lời, cùng mốc `dauThau.mocNhacHanNop` (mặc định 7, 3, 1 ngày); người nhận: DAU_THAU_SUA toàn công ty hoặc người phụ trách cơ hội.
6. Hồ sơ nộp lưu được nhiều lần (nộp lại trước hạn), mỗi bản không sửa, không xóa; lần đầu chuyển cơ hội sang "đã nộp". Phương án, phiên bản giá dự thầu đã nộp tạm ghi chữ; việc M17-3 nối sang bảng giá dự thầu (`BidSubmission.estimateId`).
7. Chuyển trúng thành dự án: khóa dòng cơ hội trong giao dịch; mã dự án mặc định = mã cơ hội (ghi mã khác được); chủ đầu tư, bên giao thầu = bên mời thầu (bắt buộc có); bên nhận thầu = thành viên đứng đầu liên danh dự kiến, không liên danh thì pháp nhân 368; giá trị thành viên chia giá trúng theo tỷ lệ phần vạn, phần lẻ cho thành viên đứng đầu; ngày ký hợp đồng nháp tạm lấy ngày quyết định trúng (phiên bản gốc `NHAP`). Quy định áp dụng (PL-13) vẫn do người có quyền xác nhận ở M1; gói thầu mang ngày phát hành hồ sơ mời thầu và ngày đóng thầu từ cơ hội.

Chưa có (việc sau): BOQ phiên bản gốc và dự toán nội bộ nháp từ giá dự thầu phương án đã nộp — cần bảng giá dự thầu của M17-3, tách thành việc M17-2b; màn hình (M17-4).

### 9.17 Việc M17-3 (30/11/2026) — giá dự thầu có phương án và phiên bản (phần lõi)
Việc M17-3 lớn hơn một lần chạy nên làm phần lõi và tách phần còn lại thành M17-3b (nhập BOQ mời thầu từ Excel, xuất Excel bảng giá và phần chênh, ô tham khảo năng suất thực tế và giá mua gần nhất).

Mã: `app/server/src/bidding/estimate-calc.ts` (hàm thuần: đơn giá, thành tiền, tổng, chia theo loại chi phí, so sánh), `estimates.controller.ts` (API). Bảng `BidEstimate`, `BidEstimateLine`, `BidEstimateCost`, `BidPriceItem` (migration `20261130160000_viec_m17_3_gia_du_thau`). Kiểm thử `tests/server/estimates.test.ts` (bài bắt buộc M17 số 4 — so sánh dạng dữ liệu, số 5, số 7 phần che đơn giá – phân tích).

API: `GET/POST /dau-thau/co-hoi/:id/gia-du-thau` (tạo phương án trống hoặc chép từ `tuGiaDuThauId`), `GET/PUT /dau-thau/gia-du-thau/:id` (ghi chú giả định, tỷ lệ chi phí chung – dự phòng – lợi nhuận, thuế), `PUT /dau-thau/gia-du-thau/:id/dong` (thay toàn bộ dòng và phân tích), `PUT /dau-thau/gia-du-thau/:id/bang-gia`, `POST /dau-thau/gia-du-thau/:id/phien-ban-moi|trinh|quyet-dinh|rut-lai`, `GET /dau-thau/co-hoi/:id/so-sanh-gia?a=&b=`.

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. Đơn giá dòng làm tròn nửa lên đến đồng TRƯỚC khi nhân khối lượng; thành tiền dòng làm tròn nửa lên đến đồng. Hao phí lưu 6 chữ số lẻ, khối lượng 4 chữ số lẻ; nhập quá số chữ số lẻ thì báo lỗi (không tự làm tròn).
2. Thành phần lấy nguồn "bảng giá phương án" tra bảng giá theo (loại, mã đối tượng); chưa có trong bảng thì tính 0 và đếm "thành phần thiếu giá" (trình duyệt vẫn được, có cảnh báo).
3. Chi phí theo loại (vật liệu, nhân công, máy…) chia thành tiền mỗi dòng theo tỷ trọng hao phí × đơn giá, phần lẻ dồn loại lớn nhất — để các loại cộng đúng bằng tổng trực tiếp.
4. Duyệt giá qua bộ luồng duyệt M14 loại `GIA_DU_THAU`, mặc định ban giám đốc toàn công ty; số tiền so hạn mức = tổng giá trước thuế. Trả lại hoặc rút lại → về nháp. Phương án mới chỉ lập khi cơ hội chưa nộp, chưa kết thúc.
5. Che: người chỉ có `DAU_THAU_XEM` xem danh sách phương án và dòng (mã, nội dung, đơn vị, khối lượng) nhưng nhận `null` ở đơn giá, thành tiền, tổng, phân tích, bảng giá, tỷ lệ; không gọi được so sánh.


### 9.18 Việc M17-3b (30/11/2026) — giá dự thầu: nhập BOQ mời thầu từ Excel, xuất Excel, ô tham khảo
Mã: `app/server/src/bidding/estimate-io.ts` (hàm thuần: dòng mời thầu, ghép giữ phân tích, gói "dùng số này", tệp Excel), thêm API trong `estimates.controller.ts`; bộ đọc chung `boq/boq-parser.ts` có thêm chế độ `quantityOnly` (mặc định tắt, BOQ hợp đồng không đổi). Hai đường xuất khai báo nhạy cảm (`DON_GIA`) trong `access/sensitive-routes.ts`. Kiểm thử `tests/server/estimates-io.test.ts` (bài bắt buộc M17 số 4 — phần xuất, số 7 — phần giá mua gần nhất).

API: `POST /dau-thau/gia-du-thau/:id/nhap-excel` (multipart `tep`; `trangTinh`, `dongTieuDe`, `banGhep` {code, description, unit, quantity}, `docThu=true` chỉ đọc thử), `GET /dau-thau/gia-du-thau/:id/xuat-excel`, `GET /dau-thau/co-hoi/:id/so-sanh-gia/xuat-excel?a=&b=`, `GET /dau-thau/gia-du-thau-tham-khao?loai=&vatTuId=&loaiCongViec=`.

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. Nhập BOQ mời thầu chỉ đọc mã, nội dung, đơn vị, khối lượng; cột đơn giá, thành tiền trong tệp bị bỏ qua. Dòng nhóm (không khối lượng) thành hạng mục của các dòng sau. Dòng không có mã hiệu nhận mã `D<số dòng Excel>`; mã trùng thêm `#2`, `#3`… Dòng thiếu đơn vị là lỗi; còn lỗi thì không nhận cả tệp.
2. Nhập thay toàn bộ danh sách dòng của bản nháp; dòng cùng mã với dòng cũ **giữ nguyên phân tích đơn giá** (nhập lại tệp sửa khối lượng không mất công phân tích); dòng cũ không còn trong tệp bị bỏ (trả danh sách mã bị bỏ khi đọc thử).
3. Xuất Excel bảng giá: bốn trang Tổng hợp, Dòng, Phân tích (đơn giá dùng thực tế, nguồn), Bảng giá; xuất so sánh: trang Tổng (cả theo loại chi phí) và trang Chênh theo dòng (chỉ dòng khác nhau hoặc chỉ có ở một bên). Số tiền ghi dạng số nguyên đồng do máy chủ tính; mọi trang có dòng ghi chú "không phải cấu trúc dự toán của nhà nước". Chỉ người có `GIA_DU_THAU_XEM`/`GIA_DU_THAU_SUA`; ghi nhật ký truy cập.
4. Ô tham khảo: năng suất, đơn giá thực tế theo loại công việc chưa có (hàm `referenceFor` thuộc M21-6) nên luôn trả "Chưa có số liệu thực tế" kèm nhắc "dùng hao phí × giá hiện tại của bảng giá phương án". Giá mua gần nhất: tối đa 5 dòng đơn mua trạng thái đã duyệt hoặc đã đóng, mới nhất theo ngày đơn, chỉ ở các dự án người xem có `DON_MUA_XEM` (toàn công ty thì mọi dự án); không có quyền ở đâu thì không trả số nào. Đơn giá là giá mua chưa thuế theo đơn vị chính của vật tư.
5. "Dùng số này": phần mềm không tự điền; mỗi dòng tham khảo kèm gói `{nguon, maNguon, donGia}` để màn hình gửi vào thành phần. Thành phần nguồn `GIA_MUA_GAN_NHAT` bắt buộc có vật tư và mã nguồn (`DON_MUA:<số đơn>:<mã dòng>`); nguồn `THUC_TE_CONG_TRINH` bắt buộc có mã bộ số liệu. Người lập vẫn sửa được đơn giá sau khi bấm (nguồn giữ để truy vết).

### 9.19 Việc M17-2b (30/11/2026) — chuyển trúng thành dự án: BOQ gốc nháp và dự toán nội bộ nháp từ giá dự thầu
Mã: hàm thuần `app/server/src/bidding/bid-handover-calc.ts` (đơn giá BOQ, kế hoạch BOQ – dự toán), `bid-convert.ts` (dựng trong cùng giao dịch chuyển trúng), hồ sơ nộp nhận `giaDuThauId` trong `bids.controller.ts`; cấu hình `dauThau.khoanMucTheoLoai` trong `bid-calc.ts`. Không đổi lược đồ (cột `BidSubmission.estimateId` đã có từ M17-2). Kiểm thử `tests/server/bid-handover.test.ts` (bài bắt buộc M17 số 3 — phần BOQ, dự toán).

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. Hồ sơ nộp ghi `giaDuThauId` (tùy chọn): phải là giá dự thầu của chính cơ hội và đã duyệt; không ghi chữ phương án thì tự ghi "Phương án X, phiên bản N"; lần nộp đầu ghi thời điểm nộp vào giá dự thầu.
2. Chuyển trúng lấy giá dự thầu của **bản nộp mới nhất**. Bản nộp mới nhất không ghi giá dự thầu thì vẫn tạo dự án, gói thầu, hợp đồng như M17-2 nhưng không dựng BOQ, dự toán (trả lý do).
3. BOQ phiên bản gốc (NHÁP) của hợp đồng nháp, một phần `P1` "Phần chính (từ giá dự thầu)", loại giá theo loại hợp đồng của cơ hội nếu trùng mã loại giá, không thì đơn giá cố định. Mỗi dòng giá dự thầu thành một dòng BOQ: mã, nội dung, đơn vị, khối lượng, hạng mục (ghi vào mục `section`, chưa tạo cây hạng mục). Đơn giá BOQ = đơn giá trực tiếp + chi phí chung + dự phòng + lợi nhuận theo tỷ lệ của phương án (trước thuế), làm tròn nửa lên đến đồng theo dòng; thành tiền = khối lượng × đơn giá, làm tròn theo dòng. Giảm giá khi nộp và thuế không chia vào dòng: tổng BOQ có thể lệch giá trúng, người lập xử lý trước khi ký (hợp đồng còn nháp).
4. Dự toán nội bộ phiên bản 0 (NHÁP), ngày hiệu lực = ngày quyết định trúng: chỉ chi phí trực tiếp theo phân tích đơn giá; mỗi dòng giá dự thầu × mỗi loại chi phí có tiền là một dòng dự toán (khoản mục theo cấu hình, gắn `boqLineKey`, khối lượng của dòng), không gắn hạng mục.
5. Ánh xạ loại → khoản mục là cấu hình `dauThau.khoanMucTheoLoai`, mặc định VL, NC, MTC, TP, K; **vận chuyển → VL** (đặc tả không ghi; cước đưa vật liệu tới công trình tính vào vật liệu). Khoản mục cần dùng chưa có hoặc đã ngừng trong danh mục thì từ chối cả lệnh chuyển (không tạo nửa chừng), báo mã thiếu.

### 9.20 Việc M17-4 (30/11/2026) — màn hình Đấu thầu: danh sách cơ hội và chi tiết cơ hội (phần lõi)
Mã: `app/web/src/bidding/model.ts` (hàm thuần: tô màu hạn nộp, ô số, gom theo trạng thái, nút theo trạng thái, biểu mẫu → nội dung gửi), `app/web/src/pages/BidsPage.tsx` (danh sách, chi tiết, hộp thoại thao tác); nhóm menu mới "Kinh doanh" trong `layout/menu.ts`; đường dẫn `#/dau-thau`, `#/dau-thau/cot`, `#/dau-thau/co-hoi/<mã>`. Máy chủ chỉ thêm `ngayQuyetDinh` vào dòng danh sách cơ hội. Kiểm thử `tests/web/bids.test.tsx`.

Phiên tự động tự quyết:
1. Việc quá lớn cho một lần chạy nên tách: M17-4 (danh sách, chi tiết cơ hội), **M17-4b** (màn hình giá dự thầu: bảng dòng, ngăn phân tích đơn giá có ô tham khảo, bảng giá phương án, so sánh tô chênh, nhập/xuất Excel), **M17-4c** (mục menu Hồ sơ năng lực). Trong chi tiết cơ hội, khung "Giá dự thầu" tạm chỉ liệt kê phương án, phiên bản, trạng thái, tổng giá (che khi không có GIA_DU_THAU_XEM).
2. Mục menu "Đấu thầu" nằm trong nhóm mới "Kinh doanh" (đặc tả ghi "nhóm kinh doanh" mà menu chưa có), hiện với người có DAU_THAU_XEM hoặc DAU_THAU_SUA; không cần chọn dự án; điện thoại mở từ nút "Thêm".
3. Ô số: "đang theo dõi" = cơ hội chưa nộp, chưa kết thúc (theo dõi, chờ quyết định, tham gia); "sắp hạn nộp" = các cơ hội đó có ngày đóng thầu từ hôm nay đến 7 ngày nữa (giờ Việt Nam); "tỷ lệ trúng năm nay" = trúng / (trúng + trượt) có ngày quyết định trong năm nay, theo số gói.
4. Tô màu hạn nộp (chỉ cơ hội chưa nộp): quá hạn hoặc còn ≤ 3 ngày đỏ, còn ≤ 7 ngày vàng (theo mốc nhắc mặc định 7, 3, 1). Dạng cột theo trạng thái là một thẻ riêng ("Theo trạng thái") chỉ trên máy tính; điện thoại luôn là danh sách thẻ.
5. Hạn nộp, giờ nộp nhập theo giờ Việt Nam, gửi máy chủ thời điểm ISO. Biểu mẫu lập/sửa cơ hội chỉ có ô hợp đồng tương tự, chứng chỉ và ghi chú yêu cầu; doanh thu bình quân, nhân sự, thiết bị, liên danh dự kiến, người phụ trách đã khai qua API được giữ nguyên khi sửa (chưa có ô nhập — làm cùng M17-4c nếu 368 cần).
6. Khung "đối chiếu năng lực" gọi API của máy chủ; người không có NANG_LUC_XEM thấy lý do, trang vẫn mở. Cảnh báo chỉ hiện, không chặn; sau khi trình hiện lại cảnh báo máy chủ trả.
7. Khung duyệt quyết định tham gia hiện nút "Duyệt tham gia", "Trả lại" cho mọi người xem khi cơ hội đang chờ; máy chủ (bộ luồng duyệt M14) từ chối người không phải cấp đang chờ. Kèm khung "Luồng duyệt" dùng chung.
8. Dòng nhắc DAU_THAU: hạn nộp mở đúng cơ hội; hạn làm rõ mở danh sách cơ hội (mã dòng nhắc là mã làm rõ); chứng chỉ doanh nghiệp chưa có trang mở (chờ M17-4c).

### 9.21 Việc M17-4b (30/11/2026) — màn hình giá dự thầu
Mã: `app/web/src/bidding/estimate-model.ts` (hàm thuần: số thập phân dạng chuỗi, dựng nội dung gửi dòng – phân tích – bảng giá, "dùng số này", nút theo trạng thái, tô chênh), `app/web/src/pages/BidEstimatePage.tsx`; đường dẫn `#/dau-thau/gia-du-thau/<mã>`; khung "Giá dự thầu" ở chi tiết cơ hội có liên kết sang trang và nút "Lập phương án" (trống hoặc chép). Không đổi máy chủ. Kiểm thử `tests/web/bid-estimates.test.tsx`.

Phiên tự động tự quyết:
1. Một trang cho một phương án – phiên bản; so sánh đặt ngay trên trang đó (bản đang xem là A, chọn B trong các bản khác của cùng cơ hội), chênh = B − A: vàng khi B cao hơn, xanh khi B thấp hơn; nút "Xuất phần chênh" tải Excel của máy chủ.
2. Ngăn phân tích đơn giá mở khi bấm ô "Phân tích" của dòng; trên máy tính rộng đặt cạnh bảng dòng, màn hình hẹp xếp dưới (lớp `ui-luoi-gia-du-thau`). Lưu phân tích gửi lại toàn bộ dòng (API thay cả danh sách) — các dòng khác giữ nguyên.
3. Ô "Tham khảo" của từng thành phần gọi API tham khảo: năng suất thực tế hiện thông báo của máy chủ ("chưa có số liệu thực tế" tới khi có M21-6); giá mua gần nhất chỉ khi thành phần là vật liệu đã chọn vật tư trong danh mục. "Dùng số này" điền đơn giá và ghi nguồn, mã nguồn; người lập sửa tay đơn giá sau đó thì nguồn trở về "Nhập tay".
4. Tỷ lệ nhập theo phần trăm (tối đa 2 chữ số lẻ), gửi phần vạn; không có mặc định. Tắt "tính thuế" thì gửi thuế suất trống.
5. Nhập BOQ mời thầu luôn đọc thử trước; còn dòng lỗi thì không có nút nhận; nhận sẽ bỏ dòng cũ không có trong tệp thì hỏi xác nhận, nêu mã dòng.
6. Người không có GIA_DU_THAU_XEM: thấy dòng (mã, nội dung, đơn vị, khối lượng), không có cột giá, phân tích, bảng giá, so sánh, xuất Excel (máy chủ đã trả null).

### 9.22 Việc M17-4c (30/11/2026) — màn hình Hồ sơ năng lực
Mã: `app/web/src/bidding/capability-model.ts` (hàm thuần: thẻ, tô màu hạn, nhóm tệp còn thiếu, biểu mẫu → nội dung gửi, tham số lọc, đường dẫn), `app/web/src/pages/CapabilityPage.tsx`; mục menu "Hồ sơ năng lực" trong nhóm "Kinh doanh" (`layout/menu.ts`); đường dẫn `#/ho-so-nang-luc/<thẻ>[/<mã>]` với thẻ `cong-trinh`, `chung-chi`, `nhan-su`, `thiet-bi`, `tai-chinh`, `loc`. Dòng nhắc DAU_THAU về chứng chỉ doanh nghiệp (`bidReminderPath`) mở `#/ho-so-nang-luc/chung-chi/<mã>`. Không đổi máy chủ. Kiểm thử `tests/web/capability.test.tsx`.

Phiên tự động tự quyết (cần 368 xác nhận cùng mục 7):
1. "Ô lọc theo tiêu chí" là một thẻ riêng ("Lọc theo tiêu chí"); nút "Xuất danh sách" và "Tải tệp minh chứng" chỉ hiện sau khi đã lọc và dùng đúng tiêu chí vừa lọc (máy chủ quyết định danh sách, còn hạn tại ngày đóng thầu). Không ghi ngày đóng thầu thì tính tại hôm nay.
2. Tô màu hạn (chứng chỉ doanh nghiệp, chứng chỉ nhân sự, kiểm định máy): đã hết hạn hoặc hết hạn hôm nay đỏ, còn ≤ 30 ngày (mốc nhắc lớn nhất mặc định) vàng; không thời hạn không tô; máy chưa kiểm định đỏ. Chứng chỉ thôi dùng không tô dòng.
3. Công trình mở bằng hộp thoại theo đường dẫn (`cong-trinh/<mã>`), chứng chỉ cũng vậy (`chung-chi/<mã>`) để dòng nhắc, kết quả lọc bấm vào mở đúng chỗ. Bảng công trình có cột "Dùng cho dự thầu": chưa cho phép / thiếu tệp bắt buộc / được dùng (chỉ để nhắc; máy chủ quyết định khi lọc).
4. Lập công trình trên màn hình là nhập tay; gắn dự án trong phần mềm đi qua khung "Gợi ý đưa vào kho" (hợp đồng đã nghiệm thu hoàn thành). Công trình gắn hợp đồng khi sửa không có ô giá trị, năm, tình trạng (không gửi — ghi chú 9.15 số 4).
5. Thẻ "Tài chính năm" chỉ hiện với vai trò toàn công ty có NANG_LUC_XEM hoặc NANG_LUC_SUA. Lợi nhuận sau thuế được nhập số âm (lỗ); các chỉ số khác không âm; ô trống gửi null. Sửa một năm không đổi được năm.
6. Nhân sự, thiết bị chỉ đọc, ghi rõ nơi sửa (trang dự án, mục Máy thi công). Chưa có: ô nhập doanh thu bình quân, nhân sự, thiết bị, liên danh dự kiến ở biểu mẫu cơ hội (ghi chú 9.20 số 5) — chờ 368 cần mới làm; sửa cấu hình `nangLuc` trên màn hình (đang qua API).

### 9.23 Việc M32-1 (06/12/2026) — duyệt song song (máy chủ)
1. Cấp song song lưu ở `ApprovalPolicyLevel.branches` (JSON, CHECK vai trò của cấp rỗng); phiên duyệt chụp nguyên danh sách nhánh và việc kiểm vào `levels[].nhanh`. Bảng, phiên cũ không có nhánh chạy như trước (mọi kiểm thử duyệt cũ đạt không sửa).
2. Quyết định ở cấp song song nhận `nhanh` (mã) và `viecKiem` (`[{ma, ketQua, ghiChu}]`): API chung `luong-duyet/phien/:id/quyet-dinh` và trang gốc của đề xuất vật tư, đơn mua, hóa đơn nhà cung cấp (duyệt trả), kỳ thanh toán (duyệt, trả lại). Các phân hệ khác chưa nhận hai trường này: ở cấp song song vẫn duyệt được khi người dùng chỉ thuộc một nhánh và nhánh không có việc kiểm bắt buộc; nối thêm bằng `parseBranchDecision(body)` của `module-link.ts`.
3. Người thuộc nhánh vẫn phải có quyền duyệt của phân hệ gốc (ví dụ `THANH_TOAN_DUYET`) mới bấm được ở trang gốc — như cấp thường.
4. Nhắc `CHO_DUYET` theo nhánh: khóa `<phiên>:cap-<k>:nhanh-<mã>`, mốc theo số giờ của nhánh. Chờ tôi duyệt thêm `songSong`, `nhanh`, `conNhanh`, `tongNhanh`, `moTaCap`. Truy vết thêm `cap[].songSong`, `cap[].nhanh[]` (trạng thái nhánh, bước, kết quả việc kiểm, đang chờ ai). Ủy quyền tính cả vai trò của nhánh.
5. Mã `lienKet` của việc kiểm chỉ được lưu (lạ thì bỏ); khối số liệu đọc sẵn cho người kiểm làm ở M32-2.

### 9.24 Việc M32-2 (06/12/2026) — duyệt song song (màn hình, phần lõi)
1. Khung Luồng duyệt: cấp song song hiện thành hàng thẻ nhánh (màn hẹp tự xếp dọc), nhãn "song song", "đã xong x/y nhánh"; mỗi thẻ có trạng thái, vai trò, người, thời điểm, "duyệt thay cho …", ý kiến, nút "Xem việc kiểm" (kết quả từng mục, mục chưa ghi hiện "chưa ghi"); nhánh trả lại viền đỏ.
2. Hộp duyệt theo nhánh (`approvals/BranchDecision.tsx`): trang gốc bọc nút duyệt bằng `BranchDecisionGate`; khi `GET /cho-toi-duyet` cho biết chứng từ đang chờ tôi ở cấp song song thì nút đó đổi thành "Duyệt / trả lại theo nhánh". Đã gắn: đơn mua (duyệt, trả lại), đề xuất vật tư (duyệt đủ, từ chối), hóa đơn nhà cung cấp (chỉ duyệt trả), kỳ thanh toán (duyệt, trả lại). Các nút trả lại cũ vẫn giữ (máy chủ tự chọn nhánh khi người dùng chỉ thuộc một nhánh; trả lại không cần việc kiểm).
3. Kiểm trước trên màn hình cùng quy tắc với máy chủ (`branchDecisionProblem`); máy chủ vẫn kiểm lại.
4. Chờ tôi duyệt: cột Cấp ghi "k/n — nhánh … (song song, còn x/y nhánh)".
5. Chưa làm (M32-2b): soạn cấp song song ở Cấu hình hạn mức và xem trước theo nhánh; khối số liệu đọc sẵn theo `lienKet` (hiện chỉ ghi "Đối chiếu với … ở trang chứng từ"); form "Duyệt theo số lượng từng dòng" của đề xuất vật tư chưa qua hộp nhánh.

### 9.25 Việc M32-2b (06/12/2026) — duyệt song song (màn hình, phần còn lại)
1. Cấu hình hạn mức → soạn bảng: mỗi cấp có ô "Kiểu cấp" (Thường / Song song). Chọn Song song thì tạo sẵn 2 nhánh (nhánh 1 lấy vai trò đang chọn của cấp); bảng nhánh thêm, bỏ (tối thiểu 2, tối đa 6), đổi thứ tự; mỗi nhánh có mã, tên, người duyệt (vai trò hoặc trưởng đơn vị của nhân viên), vai trò, phạm vi, cách duyệt, giờ nhắc và bảng việc kiểm (mã, nội dung, bắt buộc, số liệu đọc sẵn chọn trong danh sách cố định; thêm, bỏ, đổi thứ tự; tối đa 20 mục).
2. Kiểm trước trên màn hình cùng quy tắc với máy chủ (mã chữ in hoa/số/gạch dưới, không trùng; nhánh có tên và vai trò; việc kiểm có nội dung); máy chủ vẫn kiểm lại. Cấp song song gửi `vaiTro` rỗng và `nhanh`.
3. Bảng bậc – cấp (đang áp dụng, các phiên bản) đọc được cấp song song: "Cấp k: song song n nhánh, mọi nhánh duyệt mới sang cấp sau — nhánh A (…) ∥ nhánh B (…)".
4. Xem trước: cấp song song hiện từng nhánh, người duyệt được của nhánh; nhánh không ai duyệt được hiện cảnh báo vàng (không chặn).
5. Đề xuất vật tư: form "Duyệt theo số lượng từng dòng" đi qua hộp nhánh khi cấp đang chờ là song song (nút "Duyệt theo số đã ghi (theo nhánh)", gửi số lượng từng dòng kèm nhánh và việc kiểm). Hộp nhánh nhận thêm `label`, `note`.
6. Việc M32-2c (đã làm, xem 9.26): khối số liệu đọc sẵn theo `lienKet` trong hộp duyệt theo nhánh (cần API máy chủ đọc công nợ nhà cung cấp, dư tạm ứng hợp đồng, hóa đơn gắn chứng từ, bộ hồ sơ kỳ — che tiền theo quyền). Hiện hộp vẫn ghi "Đối chiếu với … ở trang chứng từ".

### 9.26 Việc M32-2c (06/12/2026) — số liệu đọc sẵn theo `lienKet` trong hộp duyệt theo nhánh
1. API `GET /luong-duyet/phien/:id/so-lieu?nhanh=<mã nhánh>&viecKiem=<mã việc kiểm>`: chỉ người thuộc nhánh đang chờ của phiên (kể cả duyệt thay theo ủy quyền) gọi được, ngược lại 403; việc kiểm không thuộc nhánh 404; việc kiểm không có `lienKet` hoặc thiếu tham số 400. Chỉ đọc, không ghi gì. Mã nguồn: `app/server/src/approvals/checklist-data.ts`.
2. Số lấy từ đúng hàm gốc: `CONG_NO_NCC` — `supplierLedgers` + `supplierDebt` (M9-4) của nhà cung cấp trong dự án của đơn mua / hóa đơn nhà cung cấp; `TAM_UNG_HOP_DONG` — đã cấp (đã duyệt) − đã thu hồi của mọi khoản tạm ứng của hợp đồng (hợp đồng lấy từ kỳ thanh toán, hoặc hợp đồng chụp trong phiên duyệt); `HOA_DON` — hóa đơn nhà cung cấp của đơn mua (đánh dấu hóa đơn đang duyệt, hóa đơn hủy không cộng) hoặc hóa đơn còn hiệu lực gắn kỳ thanh toán; `HO_SO_THANH_TOAN` — `loadPeriodDossier` (M4-3, `CHUA-DOI-CHIEU`). Loại chứng từ không có số liệu đó thì trả `apDung: false` kèm ghi chú (không lỗi).
3. Che tiền: số tiền chỉ hiện khi người hỏi xem được tiền của chứng từ đang duyệt (như hộp Chờ tôi duyệt) **và** có quyền xem tiền của phân hệ nguồn (công nợ, hóa đơn nhà cung cấp: `CONG_NO_NCC_XEM`; hóa đơn của hợp đồng: `DONG_TIEN_XEM`; tạm ứng: `DONG_TIEN_XEM` với hợp đồng nhận thầu, `XEM_DON_GIA_GIAO_THAU` với hợp đồng giao thầu). Thiếu quyền thì dòng tiền là `null`, giao diện ghi "(không có quyền xem)".
4. Hộp duyệt theo nhánh: mục có `lienKet` hiện khối số liệu (dòng cần chú ý — còn nợ quá hạn, dư tạm ứng, thiếu hồ sơ — tô màu cam); tải lỗi thì quay về dòng "Đối chiếu với … ở trang chứng từ". `THUE_VANG_LAI` chưa có trong danh sách cố định (chờ M32-7).

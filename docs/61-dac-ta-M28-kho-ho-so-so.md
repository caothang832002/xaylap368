# Đặc tả M28 — Kho hồ sơ số toàn công ty, văn thư số, bản vẽ số, quét và nhận dạng chữ, AI tìm hồ sơ

Bản 0.1 — 29/11/2026 (luồng B soạn, việc DS-12). Nguồn: yêu cầu anh Cao Thắng 29/11 ghi ở dòng DS-12 của `docs/01` (tám ý a–h); `docs/11` (ma trận yêu cầu); `docs/32` (thư viện chạy tại chỗ, quy tắc giấy phép, PaddleOCR); `docs/34` mục 2.8 (kho hồ sơ theo cây thư mục mẫu; slide nêu ký số hồ sơ). Chỉ học chức năng của phần mềm khác, không chép giao diện hay câu chữ.

**Dùng lại, không làm lại** (đọc mã và đặc tả trước khi soạn):
- **M27 hồ sơ dự án** (`docs/58` mục F; việc M27-1, M27-2): `ProjectFolder`, `ProjectDocument`, `ProjectDocumentVersion`, cây mẫu `hoSoDuAn.cayMau`, thư mục tự gom chỉ đọc, quyền thư mục cho tài khoản ngoài, gói nén có mục lục. **Kho hồ sơ số là M27 mở rộng ra ngoài phạm vi dự án** — không tạo bảng thư mục, bảng tài liệu thứ hai (mục 3.1).
- **Bảng `Attachment`** (`app/server/src/attachments/attachments.controller.ts`): tệp lưu ở `UPLOAD_DIR`, mã băm SHA-256, giới hạn kích thước, danh sách `ATTACHABLE`; phần mở rộng của M22-6 (nguồn ảnh, khóa chứng cứ).
- **M6** (`docs/46`, `app/server/src/completion/`): `Drawing`, `DrawingRevision` (loại thiết kế – điều chỉnh – hoàn công, trạng thái nháp – đã duyệt – hủy, ghi nhận duyệt theo văn bản, quyền `BAN_VE_SUA`, `BAN_VE_DUYET`); hồ sơ hoàn thành, hồ sơ vật liệu. **Bản vẽ số dùng đúng hai bảng này**, chỉ thêm phần theo dõi và thông báo (mục 3.6).
- **M10** (`app/server/src/fieldwork/`): đề trình, hỏi đáp, tồn tại — chỉ tự gom tệp, không chép.
- **M22 lớp AI** (`app/server/src/ai/`, `docs/55` mục 4.6): giao diện `DocumentReader` và tiến trình PaddleOCR tách rời (việc M22-7), `AiProposal`, sổ đăng ký chức năng AI (`ai-registry.ts`), nguyên tắc AI chỉ đề xuất, mặc định không gửi ra ngoài; trợ lý hỏi đáp kiểm kế hoạch theo quyền người hỏi (`docs/55` mục 4.3) — tìm hồ sơ bằng lời theo cùng cách.
- **M20 giao việc** (`docs/53`): giao người xử lý văn bản đến có hạn là một **việc M20** có liên kết đối tượng, không làm luồng giao việc thứ hai.
- **M14 luồng duyệt chung** (`docs/51`, `app/server/src/approvals/approval-doc-types.ts`): trình duyệt văn bản đi, đề nghị hủy tài liệu hết hạn lưu.
- **M7-2** trung tâm nhắc hạn và lớp gửi nhắc; **M8-2** nhật ký truy cập (`AccessLog`, `sensitive-routes.ts`), tài khoản ngoài và hai lớp chặn (`external-access.ts`); **M8-3** bảng kê dữ liệu cá nhân; **M19** `Employee.userId`, `Employee.orgUnitId` (nhân viên thuộc đơn vị nào); `OrgUnit` (ORG-01) cho phòng ban.
- Bộ thành phần giao diện `app/web/src/components/ui`, khung menu `app/web/src/layout/menu.ts` (`docs/60`).

## 1. Mục tiêu
1. **Một kho hồ sơ cho cả công ty**: mọi bản mềm và bản quét (PDF, Word, Excel, ảnh, bản vẽ DWG/PDF, tệp nén) nằm trong một cây thư mục công ty – phòng ban – dự án – loại hồ sơ; cây và loại hồ sơ là cấu hình; có phiên bản, khóa khi đã ban hành, chống trùng, thời hạn lưu theo loại.
2. **Văn thư số**: sổ văn bản đến, đi, nội bộ có số tự tăng không trùng; vào sổ từ bản quét với thông tin điền sẵn; chuyển lãnh đạo cho ý kiến, giao người xử lý có hạn, theo dõi đến khi xử lý xong.
3. **Bản vẽ số**: danh mục bản vẽ theo hạng mục, biết ngay bản nào đang dùng để thi công, bản nào đã bị thay thế; bản mới thì người liên quan được báo và xác nhận đã xem.
4. **Quét và nhận dạng chữ tiếng Việt chạy trên máy chủ của 368**: chữ trong bản quét tìm được; số – ngày – trích yếu được điền sẵn thành bản nháp để người kiểm.
5. **Hỏi bằng lời để tìm hồ sơ** ("biên bản nghiệm thu cọc trụ T3 tháng 9"): chỉ trả về hồ sơ người hỏi được xem, chỉ đúng tệp và trang, có nhật ký.

## 2. Phạm vi
- **Có**: thư mục và tài liệu ở ba phạm vi (công ty, đơn vị, dự án); cây mẫu công ty và đơn vị (dự án dùng cây mẫu M27); loại hồ sơ, nhóm thời hạn lưu, độ mật nội bộ; tải mọi loại tệp cho phép, chống trùng theo mã băm, liệt kê tên tệp trong tệp nén; ban hành và khóa; đến hạn lưu trữ, đề nghị hủy có duyệt, giữ hồ sơ khi có tranh chấp; sổ văn bản đến – đi – nội bộ, số tự tăng, chuyển xử lý, ý kiến chỉ đạo, giao việc M20, liên kết văn bản trả lời; theo dõi và thông báo bản vẽ, trạng thái bản vẽ suy ra; xem trực tuyến PDF và ảnh; trích chữ (PDF có lớp chữ, Word, Excel) và nhận dạng chữ ảnh quét qua `DocumentReader`; trích số – ngày – trích yếu thành bản nháp; tìm toàn văn có dấu và không dấu; tìm bằng lời theo quy tắc; chia sẻ có hạn cho tài khoản ngoài; nhật ký truy cập tài liệu hạn chế, mật.
- **Không có ở bản này**: ký số tài liệu và kiểm chữ ký số (PL-16 chưa đối chiếu — để lớp ký số riêng, chỉ ghi nhận "bản đã ký" bằng tệp quét hoặc tệp ký số do bên ngoài tạo); trình xem DWG trên trình duyệt (DWG chỉ tải về — mục 4.6); soạn thảo trực tuyến; liên kết công khai không cần đăng nhập; tìm theo nghĩa bằng vector (để đợt sau, mục 4.8); quét vi-rút (mục 9 điểm 9); lưu tài liệu **bí mật nhà nước** (PL-74 — độ mật trong phần mềm là phân loại nội bộ); gửi văn bản điện tử liên thông với cơ quan nhà nước.
- **Không trùng**: hồ sơ hoàn thành (PL-05) vẫn ở M6; hồ sơ nhân sự riêng tư vẫn ở M19 (bảng tách, che theo quyền) — kho chỉ có thư mục tự gom trỏ sang; đề trình, hỏi đáp vẫn ở M10; cây hồ sơ dự án của M27 là **nhánh dự án** của kho.

## 3. Dữ liệu
Tên gợi ý. Mọi bảng thuộc dự án có `projectId`; bảng thuộc công ty, đơn vị có `projectId` trống và đi qua hàm lọc quyền mục 4.9 (lớp lọc phạm vi dự án hiện có không đủ cho bản ghi không có dự án).

### 3.1 Phạm vi và thư mục (mở rộng bảng M27)
- `ProjectFolder` và `ProjectDocument` của M27 thêm `scope` (`CONG_TY`, `DON_VI`, `DU_AN`; bản ghi M27 là `DU_AN`), `orgUnitId` (bắt buộc khi `DON_VI`), `projectId` thành **tùy chọn** (bắt buộc khi `DU_AN`, trống khi khác). Ràng buộc kiểm ở tầng nghiệp vụ và bằng ràng buộc CHECK. **Giữ tên bảng** để không phá M27; trong mã dùng tên gọi chung "kho hồ sơ" (`doc-store/`). Quyết định ghi lại: không đổi tên bảng vì M27 có thể đã chạy trước.
- Thư mục thêm: `defaultDocType` (loại hồ sơ mặc định khi tải vào), `defaultConfidentiality`, `requiredPermission` (đã có ở M27), `uploadRoles` (vai trò được tải vào — trống = mọi người có quyền sửa kho của phạm vi đó).
- **Cây mẫu**: `AppSetting` khóa `khoHoSo.cayMauCongTy` và `khoHoSo.cayMauDonVi` (cùng cấu trúc với `hoSoDuAn.cayMau`: mã, tên, cha, thứ tự, tự gom loại nào, loại hồ sơ mặc định, độ mật mặc định, quyền cần có). Bộ mặc định (phần mềm tự đặt, sửa được):
  - Công ty: 01 Pháp lý doanh nghiệp (đăng ký doanh nghiệp, điều lệ, chứng chỉ năng lực); 02 Nghị quyết, quyết định của công ty; 03 Văn bản đến (tự gom sổ đến phạm vi công ty); 04 Văn bản đi (tự gom sổ đi); 05 Quy chế, quy trình nội bộ; 06 Tổ chức – nhân sự (tự gom M19, chỉ người có quyền xem hồ sơ nhân sự); 07 Tài chính – kế toán (độ mật mặc định `HAN_CHE`); 08 Hồ sơ năng lực, đấu thầu (tự gom M17); 09 Thiết bị, xe máy (tự gom M13); 10 An toàn, môi trường chung (tự gom M23 phần công ty); 11 Hợp đồng chung của công ty (thuê văn phòng, dịch vụ, bảo hiểm chung); 12 Lưu trữ dự án đã kết thúc (thư mục trỏ tới nhánh dự án có trạng thái kết thúc).
  - Đơn vị (sinh cho mỗi `OrgUnit` loại `PHONG`, `CHI_NHANH` khi bật kho cho đơn vị): Văn bản của đơn vị; Biên bản họp; Báo cáo; Tài liệu làm việc.
- **Thành viên đơn vị**: lấy từ `Employee.orgUnitId` qua `Employee.userId` (M19-1). Chưa có M19-1 thì kho đơn vị chỉ mở cho vai trò toàn công ty và người được chỉ định (mục 3.3) — ghi rõ trong ghi chú triển khai, không tạo bảng thành viên thứ hai.

### 3.2 Loại hồ sơ, thời hạn lưu, độ mật (cấu hình)
- `AppSetting` khóa `khoHoSo.loaiHoSo`: danh sách loại — mã, tên, nhóm thời hạn lưu, độ mật mặc định, trường mô tả bắt buộc (số văn bản, ngày văn bản, nơi ban hành, trích yếu, người ký), có khóa khi ban hành không, có cần OCR không, từ khóa nhận biết (dùng cho tìm bằng lời, mục 4.8). Bộ mặc định: công văn đến, công văn đi, quyết định, nghị quyết, tờ trình, báo cáo, biên bản họp, biên bản nghiệm thu, hợp đồng, phụ lục, bản vẽ, chứng chỉ – chứng nhận, hồ sơ năng lực, quy chế – quy trình, sổ sách (bản quét sổ giấy theo kỳ), tài liệu khác.
- `AppSetting` khóa `khoHoSo.thoiHanLuu`: danh sách nhóm — mã, tên, số năm (hoặc `VINH_VIEN`), mốc tính (`NGAY_VAN_BAN`, `KET_THUC_NAM`, `KET_THUC_DU_AN`, `KET_THUC_HOP_DONG`), căn cứ (văn bản, điều). **Bộ mặc định chỉ có tên nhóm, số năm để trống** (hồ sơ kế toán, hồ sơ xây dựng công trình, hồ sơ lao động, văn bản hành chính, tài liệu làm việc) — thời hạn lưu là nội dung pháp lý (PL-73, PL-16), không tự đặt theo trí nhớ. Nhóm chưa có số năm thì tài liệu **không bao giờ đến hạn**.
- **Độ mật nội bộ** (`confidentiality`): `BINH_THUONG`, `HAN_CHE`, `MAT`. Đây là phân loại nội bộ của 368, **không phải** độ mật bí mật nhà nước (PL-74); màn hình ghi rõ "độ mật nội bộ".

### 3.3 Tài liệu (mở rộng `ProjectDocument`)
Thêm: `docTypeCode`, `confidentiality`, `summary` (trích yếu), `signerName`, `issuedAt` + `issuedById` (thời điểm ban hành – khóa), `retentionGroup`, `retentionUntil` (tính khi ban hành hoặc khi đủ mốc; trống = không đến hạn), `legalHold` (giữ hồ sơ: đang tranh chấp, thanh tra — có lý do, người đặt), `disposalStatus` (`KHONG`, `DEN_HAN`, `DE_NGHI_HUY`, `DA_HUY_TEP`), `textStatus` (`CHUA`, `DANG_XU_LY`, `XONG`, `LOI`, `KHONG_AP_DUNG`), `correspondenceId` (nếu là tệp của một mục sổ văn thư). Các trường số văn bản, ngày văn bản, nơi ban hành, chiều, nhãn, trạng thái đã có ở M27.
- **Chỉ định người xem** (`DocumentAccessGrant`): tài liệu hoặc thư mục, người dùng, quyền (`XEM`, `XEM_TAI`), người cấp, lý do, hết hạn (tùy chọn), thu hồi lúc. Dùng cho `HAN_CHE`, `MAT` và kho đơn vị.
- **Lưu tệp một lần**: `Attachment` thêm `blobSha256` dùng chung — hai lần tải cùng mã băm trỏ cùng `storageKey` (mỗi lần vẫn là một dòng `Attachment` riêng với người tải, thời điểm riêng). Xóa tệp vật lý chỉ khi không còn dòng nào trỏ tới.
- **Mục lục tệp nén** (`ArchiveEntry`): tệp đính kèm, đường dẫn trong gói, kích thước — chỉ đọc mục lục ZIP bằng `jszip` (đã có trong `app/server/package.json`); RAR, 7z chỉ lưu, không đọc mục lục. **Không tự giải nén** ra kho.

### 3.4 Văn thư
- **Sổ** (`CorrespondenceBook`): mã, tên, chiều (`DEN`, `DI`, `NOI_BO`), phạm vi (công ty, đơn vị, dự án) + mã phạm vi, năm, mẫu số và ký hiệu (cấu hình, ví dụ `{so}/{nam}/CV-368` cho sổ đi; sổ đến chỉ số thứ tự), số hiện tại, loại văn bản áp dụng (sổ quyết định, sổ công văn đi…), đang dùng. Mặc định sinh: Sổ văn bản đến công ty, Sổ công văn đi công ty, Sổ quyết định công ty; mỗi dự án đang thi công một sổ đến và một sổ đi (bật được tắt được). Mẫu số và ký hiệu mặc định do phần mềm đặt, **chờ 368 xác nhận** (mục 9); thể thức theo quy định văn thư là PL-72 `CHUA-DOI-CHIEU`.
- **Mục sổ** (`Correspondence`): sổ, số (đến/đi/nội bộ — cấp theo mục 4.5), ký hiệu đầy đủ, chiều, loại văn bản (`docTypeCode`), ngày văn bản, ngày đến (sổ đến) hoặc ngày phát hành (sổ đi), nơi gửi (sổ đến) hoặc nơi nhận (sổ đi — nhiều nơi: `Partner` hoặc chữ tự do, đơn vị trong công ty), trích yếu, người ký, độ mật nội bộ, độ khẩn (danh sách cấu hình `vanThu.doKhan`, mặc định Thường – Khẩn – Hỏa tốc, mỗi mức có hạn xử lý mặc định), số trang, số bản, cách nhận/gửi (giấy, thư điện tử, hệ thống của bên gửi, trực tiếp — cấu hình), dự án liên quan, hợp đồng liên quan (tùy chọn), hạn xử lý, trạng thái, tài liệu trong kho (`ProjectDocument` — tệp nằm ở kho, mục sổ trỏ tới), mục trả lời cho (liên kết sổ đi ↔ sổ đến), người vào sổ, lý do hủy.
  - Trạng thái sổ đến: `MOI_VAO_SO` → `CHO_Y_KIEN` → `DANG_XU_LY` → `DA_XU_LY` (hoặc `LUU_THAM_KHAO` khi chỉ để biết) · `HUY` (giữ số).
  - Trạng thái sổ đi: `NHAP` → `CHO_DUYET` (M14) → `DA_DUYET` → `DA_PHAT_HANH` (đã cấp số, đính bản đã ký, khóa) · `HUY`.
  - Sổ nội bộ (quyết định, biên bản, nghị quyết nội bộ): như sổ đi nhưng nơi nhận là đơn vị, người trong công ty.
- **Chuyển xử lý** (`CorrespondenceRouting`, **chỉ thêm**): mục sổ, người chuyển, người hoặc đơn vị nhận, vai trò (`CHO_Y_KIEN`, `XU_LY_CHINH`, `PHOI_HOP`, `DE_BIET`), ý kiến chỉ đạo, hạn, thời điểm, mã việc M20 sinh ra (với `XU_LY_CHINH`, `PHOI_HOP`), đã xem lúc.
- **Kết quả xử lý**: lấy từ việc M20 (báo xong, duyệt kết quả); ghi thêm văn bản đi trả lời (nếu có) và ghi chú kết quả trên mục sổ.

### 3.5 Sổ sách, biên bản, quyết định nội bộ
Không thêm bảng: quyết định, nghị quyết, biên bản nội bộ là mục của **sổ `NOI_BO`** (có số) kèm tài liệu trong kho; sổ sách giấy quét theo kỳ là tài liệu loại "sổ sách" có thêm nhãn kỳ (từ ngày – đến ngày) — dùng cột nhãn của M27 và trường mô tả cấu hình.

### 3.6 Bản vẽ số (thêm vào bảng M6)
- **Trạng thái sử dụng suy ra, không lưu** (hàm `drawingUseStatus`): phiên bản đã duyệt mới nhất loại thiết kế hoặc điều chỉnh = `DANG_THI_CONG`; phiên bản đã duyệt cũ hơn = `BI_THAY_THE` (kèm phiên bản thay); phiên bản hoàn công đã duyệt = `HOAN_CONG`; nháp = `NHAP`; hủy = `HUY`. Không thêm cột trạng thái để tránh hai nguồn sự thật.
- **Người theo dõi** (`DrawingWatcher`): người dùng, theo bản vẽ hoặc theo hạng mục (`wbsNodeId`) hoặc cả dự án, nguồn (`TU_THEO_DOI`, `MAC_DINH_VAI_TRO`, `DA_TAI_BAN_CU`). Mặc định theo vai trò trong dự án: chỉ huy trưởng, kỹ thuật hiện trường, giám đốc dự án (cấu hình `banVe.nguoiNhanMacDinh`).
- **Xác nhận đã xem** (`DrawingRevisionAck`): phiên bản, người dùng, thời điểm thông báo, thời điểm xác nhận.
- Bộ môn (`discipline`) và hạng mục (`wbsNodeId`) đã có trên `Drawing`; danh mục bản vẽ theo hạng mục dựng từ đó.

### 3.7 Trích chữ và nhận dạng chữ
- **Việc trích chữ** (`TextExtractionJob`): tệp đính kèm, cách trích (`LOP_CHU_PDF`, `WORD`, `EXCEL`, `OCR`), trạng thái (`CHO`, `DANG_CHAY`, `XONG`, `LOI`), số lần thử, lỗi, nhà cung cấp (`providerCode`, `external` luôn `false` ở bản này), bắt đầu, xong.
- **Chữ theo trang** (`FileTextPage`): tệp đính kèm, số trang (ảnh = 1; Excel = mỗi trang tính một "trang"), chữ, độ tin cậy trung bình (0–10.000, chỉ với OCR), cột tìm kiếm `tsvector` sinh tự động trên chữ đã bỏ dấu (mục 4.8), khối chữ có tọa độ (JSON, để khoanh vùng khi mở đúng trang — tùy chọn).
- **Bản nháp thông tin** của tài liệu: một dòng `AiProposal` feature `KHO_HO_SO_TRICH_THONG_TIN` (đầu vào: chữ trang đầu; đầu ra: số, ký hiệu, ngày, nơi ban hành, trích yếu, người ký, loại hồ sơ đoán, kèm độ tin cậy và câu gốc từng trường); khi người kiểm lưu thì ghi `reviewed`. `AiProposal.projectId` cần thành tùy chọn (mục 10).
- **Cấu hình** `AppSetting` khóa `khoHoSo.trichChu`: bật trích chữ (mặc định bật), dịch vụ OCR (dùng chung địa chỉ tiến trình PaddleOCR của `docPhieu` M22 — trống = chỉ trích chữ có sẵn, không OCR), số trang OCR tối đa mỗi tệp (mặc định 200), mẫu nhận số – ngày – trích yếu (danh sách biểu thức: dòng bắt đầu "Số", cụm "V/v", dạng ngày tháng năm tiếng Việt… — cấu hình, có mặc định), giờ chạy hàng đợi lớn (mặc định 19:00–06:00 cho tệp trên 50 trang).

### 3.8 Tìm hồ sơ
- **Nhật ký tìm** (`DocumentSearchLog`, chỉ thêm): người tìm, câu hỏi, bộ lọc đã phân tích (JSON), nhà cung cấp phân tích (`MAU_CAU` hoặc mã nhà cung cấp tại chỗ), số kết quả trả về, danh sách mã tài liệu và trang đã trả (tối đa 50), thời điểm, đánh giá của người tìm (đúng/không đúng).
- **Từ điển tìm** (cấu hình `khoHoSo.tuDienTim`): từ đồng nghĩa và viết tắt hay dùng trong ngành (ví dụ "BBNT" ↔ "biên bản nghiệm thu", "HĐ" ↔ "hợp đồng", "CV" ↔ "công văn") — bộ mặc định nhỏ, 368 bổ sung.

### 3.9 Chia sẻ cho tài khoản ngoài
`DocumentShare`: tài liệu hoặc thư mục, tài khoản ngoài (người dùng `external = true` đã có của M8-2), cho tải hay chỉ xem, hết hạn (bắt buộc, tối đa theo cấu hình `khoHoSo.chiaSeToiDaNgay`, mặc định 30 ngày), người chia sẻ, lý do, thu hồi lúc, số lần mở. Không có liên kết công khai.

### 3.10 Cấu hình chung `khoHoSo`
Kích thước tối đa một tệp (mặc định 200 MB cho kho; `Attachment` của các phân hệ giữ 50 MB), đuôi tệp cho phép (mặc định: pdf, doc, docx, xls, xlsx, ppt, pptx, jpg, jpeg, png, tif, tiff, heic, dwg, dxf, zip, rar, 7z, txt, csv), kiểm loại tệp theo nội dung (chữ ký đầu tệp) chứ không chỉ theo đuôi, bật kho đơn vị cho những đơn vị nào, người được xem tài liệu `MAT` theo mặc định (danh sách vai trò, mặc định `BAN_GIAM_DOC`), hạn chia sẻ tối đa.

## 4. Quy tắc

### 4.1 Cây thư mục theo phạm vi
- Bật kho lần đầu thì sinh cây công ty từ `khoHoSo.cayMauCongTy`; bật kho cho một đơn vị thì sinh cây đơn vị; dự án đã sinh cây theo M27. Sửa mẫu không đổi cây đã sinh; có nút "bổ sung thư mục còn thiếu từ mẫu" (như M27).
- Thư mục gốc của mỗi phạm vi không xóa, không đổi phạm vi. Chuyển tài liệu giữa thư mục chỉ trong cùng phạm vi; chuyển khác phạm vi (ví dụ từ đơn vị lên công ty) cần `KHO_HO_SO_QUAN_LY` và ghi vết.
- Thư mục tự gom chỉ đọc, gọi hàm kiểm quyền của phân hệ gốc (như M27 F.4). Thêm loại tự gom: `VAN_BAN_DEN`, `VAN_BAN_DI`, `NOI_BO` (theo sổ của phạm vi), `NHAN_SU` (M19, quyền M19), `DAU_THAU` (M17), `MAY` (M13), `AN_TOAN` (M23).

### 4.2 Tải lên, loại tệp, chống trùng
- Kiểm đuôi và chữ ký đầu tệp theo cấu hình; sai → báo "Loại tệp không được phép" (không lưu). Tệp chạy được (exe, bat, js, msi…) luôn bị từ chối dù cấu hình có ghi.
- Tính SHA-256 khi nhận. **Trùng trong kho** (cùng mã băm, ở tài liệu người tải được xem): hiện "Tệp này đã có ở: <thư mục / tài liệu>" và cho chọn "Mở tài liệu đã có", "Thêm làm phiên bản của tài liệu đó" hoặc "Vẫn lưu thành tài liệu mới" (ghi lý do). Trùng ở tài liệu người tải **không** được xem: chỉ lưu bình thường, không báo (không để lộ tài liệu khác qua thông báo trùng). Lưu tệp vật lý một lần (mục 3.3).
- Trùng theo thông tin (cùng loại, số văn bản, ngày văn bản, nơi ban hành trong cùng phạm vi): cảnh báo, không chặn.
- Tệp ZIP: đọc mục lục để tìm theo tên tệp bên trong; gói hỏng hoặc có mật khẩu → ghi "không đọc được mục lục", vẫn lưu.

### 4.3 Phiên bản, ban hành, khóa
- Trước ban hành: thêm phiên bản tự do (bản cũ giữ nguyên, như M27). **Ban hành** (`KHO_HO_SO_BAN_HANH` hoặc tự động khi mục sổ đi/nội bộ phát hành): kiểm trường mô tả bắt buộc của loại; ghi `issuedAt`; với loại có khóa thì **không thêm phiên bản, không sửa mô tả, không chuyển thư mục khác phạm vi, không hủy**. Muốn thay thì lập tài liệu mới và đánh dấu "thay thế cho" tài liệu cũ (cũ chuyển `THAY_THE`, vẫn xem được, có nhãn).
- Sửa lỗi mô tả sau ban hành: chỉ `KHO_HO_SO_QUAN_LY`, bắt buộc lý do, ghi lịch sử (giá trị cũ – mới); tệp không bao giờ đổi.
- Tải về luôn kiểm lại mã băm; lệch → lỗi toàn vẹn, ghi nhật ký truy cập (như M22-6).

### 4.4 Thời hạn lưu, hủy, giữ hồ sơ
- `retentionUntil` = mốc tính của nhóm + số năm; nhóm không có số năm hoặc `VINH_VIEN` → trống. Mốc `KET_THUC_DU_AN`, `KET_THUC_HOP_DONG` chưa xảy ra → trống, tính lại khi dự án hoặc hợp đồng kết thúc.
- Tiến trình hằng ngày: tài liệu qua `retentionUntil` chuyển `DEN_HAN` và vào danh sách "Đến hạn xem xét" của người có `KHO_HO_SO_QUAN_LY`. **Không bao giờ tự xóa.**
- Đề nghị hủy: chọn nhiều tài liệu đến hạn → lập đề nghị (loại chứng từ M14 mới `HUY_TAI_LIEU`, luồng mặc định: trưởng đơn vị giữ hồ sơ → ban giám đốc; chờ 368 chốt) → duyệt xong mới được bấm "Hủy tệp" kèm biên bản hủy (tệp đính kèm bắt buộc). Hủy tệp: xóa tệp vật lý khi không còn chỗ khác trỏ tới; **giữ bản ghi tài liệu, mô tả, mã băm, biên bản hủy**; trạng thái `DA_HUY_TEP`.
- `legalHold = true` → không đến hạn, không đề nghị hủy được; đặt và gỡ cần `KHO_HO_SO_QUAN_LY` và lý do.
- Tài liệu đã ban hành của dự án đang thi công, hồ sơ chứng cứ khóa (M22-6), biên bản đã ký M3 không vào đề nghị hủy khi dự án chưa kết thúc.

### 4.5 Văn thư
- **Cấp số**: trong một giao dịch, khóa dòng sổ (`SELECT … FOR UPDATE`), lấy số hiện tại + 1, ghi vào mục sổ, cập nhật sổ. Số không trùng trong sổ – năm (ràng buộc duy nhất); hủy mục **giữ số** (không dùng lại), ghi lý do. Sang năm mới dùng sổ năm mới (tự sinh khi cấp số đầu tiên của năm), số bắt đầu lại từ 1 — chờ 368 xác nhận (mục 9).
- **Văn bản đến**: văn thư quét hoặc tải tệp → tạo tài liệu trong thư mục "Văn bản đến" của phạm vi → trích chữ và **bản nháp** số, ký hiệu, ngày, nơi gửi, trích yếu (mục 4.7) → văn thư kiểm, sửa, bấm "Vào sổ" (cấp số đến, `MOI_VAO_SO`). Hạn xử lý mặc định theo độ khẩn (cấu hình, mặc định Hỏa tốc 1 ngày làm việc, Khẩn 3, Thường 7 — quy định nội bộ do phần mềm đặt, chờ 368 chốt), sửa được.
- **Chuyển xử lý**: văn thư chuyển lãnh đạo cho ý kiến (`CHO_Y_KIEN`) → lãnh đạo ghi ý kiến chỉ đạo, giao xử lý chính (một người hoặc một đơn vị — giao đơn vị thì trưởng đơn vị nhận rồi giao tiếp), phối hợp, để biết → hệ thống **tạo việc M20** cho người xử lý chính và người phối hợp (liên kết đối tượng loại mới `VAN_BAN_DEN`, hạn = hạn xử lý, tệp văn bản xem được trong việc) → mục sổ `DANG_XU_LY`. Chuyển tiếp nhiều lần được; mỗi lần một dòng `CorrespondenceRouting`.
- **Theo dõi**: việc M20 của người xử lý chính được duyệt xong → mục sổ `DA_XU_LY` (ghi kết quả). Nhắc hạn và quá hạn đi qua nhắc việc của M20 và trung tâm nhắc hạn M7-2 (không làm bộ nhắc thứ hai). Văn bản chỉ để biết: lãnh đạo chọn "Lưu tham khảo".
- **Văn bản đi, nội bộ**: người soạn lập mục `NHAP` và tải dự thảo → trình duyệt qua M14 (loại chứng từ mới `VAN_BAN_DI`, luồng mặc định: trưởng đơn vị soạn → người ký theo cấu hình loại văn bản; không có điều kiện tiền) → `DA_DUYET` → văn thư **cấp số khi phát hành** (không cấp số trước để tránh số bỏ trống), tải bản đã ký (quét hoặc tệp ký số do bên ngoài tạo), ghi nơi nhận, cách gửi → `DA_PHAT_HANH`, tài liệu ban hành và khóa. Mục trả lời một văn bản đến thì liên kết hai chiều; trả lời xong có thể đóng văn bản đến.
- **Dự án**: mục sổ có dự án hiện trong thư mục "15 Thư từ, công văn đi – đến" của cây M27 (đổi thư mục này thành tự gom loại `VAN_BAN_DEN` + `VAN_BAN_DI` của dự án — mục 10).
- Không thay luồng của M11 (thông báo thay đổi hợp đồng có "ghi đã thông báo"): khi M11 ghi đã thông báo, cho chọn mục sổ đi tương ứng làm căn cứ (liên kết, không bắt buộc).

### 4.6 Bản vẽ số
- Danh mục bản vẽ của dự án hiển thị theo hạng mục → bộ môn → số hiệu; mỗi dòng có phiên bản đang thi công, ngày duyệt, số văn bản duyệt, số phiên bản bị thay thế.
- Ghi nhận duyệt một phiên bản (M6-2 `BAN_VE_DUYET`) → bản đã duyệt trước đó cùng bản vẽ thành `BI_THAY_THE` (suy ra) → gửi thông báo trong ứng dụng (lớp gửi M7-2) tới người theo dõi bản vẽ, hạng mục, dự án và người đã tải phiên bản cũ; tạo dòng `DrawingRevisionAck` chờ xác nhận. Danh sách "chưa xác nhận đã xem bản mới" cho giám đốc dự án; quá số ngày cấu hình (mặc định 2) thì vào nhắc hạn.
- Mở hoặc tải một phiên bản `BI_THAY_THE`: hiện băng đỏ "Bản vẽ đã bị thay thế bởi <nhãn phiên bản> ngày …", bản xem trực tuyến có chữ "ĐÃ BỊ THAY THẾ" chồng lên (chỉ trên bản xem, tệp gốc không đổi); tải tệp gốc cần bấm xác nhận thêm.
- Xem trực tuyến: PDF bằng `pdfjs-dist` (Apache-2.0 — luồng A kiểm LICENSE đúng phiên bản và ghi `docs/33`), ảnh bằng thẻ ảnh của trình duyệt. **DWG, DXF chỉ tải về**: thư viện đọc DWG mã nguồn mở phổ biến (LibreDWG) là GPL, không đưa vào sản phẩm (`docs/32`); khi tải phiên bản bản vẽ có DWG, khuyến nghị tải kèm PDF cùng phiên bản (cảnh báo khi phiên bản chỉ có DWG, không chặn).
- So sánh hai phiên bản: bản này chỉ đặt hai bản PDF cạnh nhau, cuộn cùng nhau; không tự tìm chỗ khác.

### 4.7 Trích chữ và nhận dạng chữ
- Khi tài liệu kho, mục sổ văn thư, phiên bản bản vẽ (PDF) có tệp mới → tạo `TextExtractionJob`. Thứ tự cách trích: PDF có lớp chữ → lấy chữ bằng `pdfjs-dist` (không OCR); PDF quét, ảnh → OCR qua `DocumentReader` của M22-7 (cùng tiến trình PaddleOCR, cùng bộ giả lập cho kiểm thử); Word (docx) → trích chữ bằng thư viện giấy phép cho phép (ứng viên `mammoth`, BSD-2 — kiểm lại; doc đời cũ không trích, ghi `KHONG_AP_DUNG`); Excel → chữ các ô bằng `exceljs` (đã có); DWG, tệp nén → không trích (tên tệp trong ZIP vẫn tìm được).
- Hàng đợi chạy nền trong máy chủ (bảng việc + vòng lặp định kỳ, một việc một lúc theo mặc định), thử lại tối đa 3 lần; tệp lớn chạy theo khung giờ cấu hình. Dịch vụ OCR chưa cấu hình → bỏ qua OCR, tài liệu vẫn tìm được theo mô tả; màn hình ghi "chưa nhận dạng chữ".
- **Không gửi ra ngoài**: kho hồ sơ không dùng nhà cung cấp ngoài ở bản này (`external` luôn `false`), kể cả khi dự án bật `ProjectAiSetting.allowExternal` — vì tài liệu công ty không có dự án và có thể có độ mật. Muốn mở sau này phải là quyết định riêng của 368 (mục 9).
- **Trích thông tin thành bản nháp**: quy tắc trên chữ trang đầu (mẫu cấu hình mục 3.7) → số, ký hiệu, ngày, nơi ban hành, trích yếu, người ký, loại đoán theo từ khóa của loại hồ sơ; mỗi trường có độ tin cậy và câu gốc. Màn hình kiểm hiện ảnh trang đầu cạnh các ô (vàng/đỏ theo ngưỡng như `docPhieu`). Người kiểm chấp nhận hoặc sửa **từng trường**; chưa kiểm thì tài liệu vẫn lưu với trường trống, **không tự điền vào bản ghi chính thức**. Mỗi lần trích ghi `AiProposal`; khi lưu ghi `reviewed`.
- Đăng ký chức năng AI mới trong `ai-registry.ts`: `KHO_HO_SO_NHAN_DANG_CHU` (OCR), `KHO_HO_SO_TRICH_THONG_TIN`, `KHO_HO_SO_TIM_BANG_LOI`.

### 4.8 Tìm hồ sơ
- **Tìm toàn văn**: PostgreSQL có sẵn (không thêm máy tìm kiếm riêng). Cột `tsvector` dùng cấu hình `simple` trên chữ đã **bỏ dấu và chữ thường** (hàm `unaccent` của PostgreSQL — phần mở rộng đi kèm PostgreSQL, giấy phép PostgreSQL), để gõ có dấu hay không dấu đều ra. Tìm trên: chữ theo trang, tên tài liệu, số văn bản, trích yếu, nơi ban hành, nhãn, tên tệp, tên tệp trong ZIP, tên thư mục. Xếp hạng: khớp số văn bản trước, rồi trích yếu – tên, rồi chữ trong trang (`ts_rank`); trích đoạn có tô từ khóa (`ts_headline` trên chữ gốc có dấu).
- **Lọc quyền trước, không lọc sau**: mọi truy vấn tìm (cả tìm thường lẫn tìm bằng lời) ghép mệnh đề quyền do hàm `visibleDocumentsWhere(user)` sinh (mục 4.9) **vào chính câu truy vấn**, trước khi xếp hạng và cắt số lượng. Không lấy kết quả rồi mới lọc (tránh lộ số lượng và lộ qua phân trang). Tệp ở thư mục tự gom tìm qua hàm quyền của phân hệ gốc, cùng nguyên tắc. Không hiện "có N tài liệu bạn không được xem".
- **Tìm bằng lời** (nhà cung cấp mặc định `MAU_CAU`, chạy trong máy chủ, không gọi ra ngoài): câu hỏi → **bộ phân tích** tách: loại hồ sơ (theo từ khóa của `khoHoSo.loaiHoSo` và từ điển tìm), dự án (theo tên, mã, tên viết tắt **trong danh sách dự án người hỏi được xem**), hạng mục (tên nút WBS của dự án đó, ví dụ "trụ T3", "mố M1"), đơn vị, chiều đến/đi, thời gian ("tháng 9", "tháng 9 năm 2026", "quý 3", "năm ngoái", "tuần trước" — giờ Việt Nam; tháng không nói năm thì lấy lần gần nhất đã qua), nơi gửi (theo tên đối tác), từ khóa còn lại ("cọc") → bộ lọc có cấu trúc + từ khóa → truy vấn đã lọc quyền → kết quả: tên tài liệu, thư mục, số – ngày, **tệp và số trang** chứa đoạn khớp, trích đoạn, nút "Mở đúng trang". Màn hình hiện lại bộ lọc đã hiểu ("Loại: biên bản nghiệm thu · Hạng mục: Trụ T3 · Thời gian: 01/09–30/09/2026 · Từ khóa: cọc") để người tìm sửa bằng tay.
- **AI không quyết quyền**: nhà cung cấp phân tích (kể cả mô hình ngôn ngữ chạy tại chỗ cắm sau này qua `AiProvider`) **chỉ nhận câu hỏi và danh mục tên loại hồ sơ, tên dự án, hạng mục người hỏi được xem**, chỉ trả bộ lọc; không có công cụ nào cho AI đọc tài liệu theo mã tùy ý. Nếu sau này cho AI viết tóm tắt kết quả thì chỉ đưa các đoạn **đã lọc quyền** của chính lượt đó. Kết quả luôn là danh sách tài liệu có nguồn; không trả lời bằng hiểu biết chung.
- **Lọc theo loại (GY-0020)**: tài liệu chưa gắn loại vẫn ra nếu tên loại hoặc từ khóa nhận biết của loại nằm ở tên, trích yếu, tên tệp hoặc đầu trang 1 (chỉ nhắc tới ở trang sau thì không tính). Biên bản lập ở mục Nghiệm thu (M3) trả ở mục riêng `bienBanNghiemThu` (tối đa 20 biên bản mới nhất, kèm tổng số), lọc theo đúng các dự án người tìm được xem ngay trong câu truy vấn, không có tiền, không tính vào số tài liệu kho.
- Không ra kết quả → "Không tìm thấy hồ sơ phù hợp trong phạm vi anh/chị được xem" + gợi ý bỏ bớt điều kiện.
- **Nhật ký**: mỗi lượt tìm ghi `DocumentSearchLog`; mỗi lần mở, tải tài liệu `HAN_CHE`, `MAT` ghi `AccessLog` (mục 4.10).
- Để đợt sau (ghi hướng, không xếp việc): tìm theo nghĩa bằng vector (`pgvector`, giấy phép PostgreSQL — kiểm lại; mô hình nhúng chạy tại chỗ, giấy phép cho phép), cùng nguyên tắc lọc quyền trong câu truy vấn.

### 4.9 Quyền xem tài liệu (hàm dùng chung `visibleDocumentsWhere`, `canViewDocument`)
Một người **xem được** tài liệu khi đủ ba lớp:
1. **Phạm vi**: `CONG_TY` — người nội bộ có `KHO_HO_SO_XEM`; `DON_VI` — thành viên đơn vị đó (M19) hoặc vai trò toàn công ty có `KHO_HO_SO_XEM` hoặc được chỉ định; `DU_AN` — `DU_AN_XEM` của dự án (lớp lọc phạm vi dự án hiện có).
2. **Thư mục**: điều kiện `requiredPermission` của thư mục và các thư mục cha (như M27).
3. **Độ mật**: `BINH_THUONG` — qua lớp 1, 2 là xem; `HAN_CHE` — thêm `KHO_HO_SO_XEM_HAN_CHE` **hoặc** được chỉ định; `MAT` — chỉ người tạo, người được chỉ định còn hạn, và vai trò trong `khoHoSo.matMacDinhXem` (mặc định `BAN_GIAM_DOC`). Vai trò `QUAN_TRI` **không** tự xem được nội dung tài liệu `MAT` (quản trị hệ thống khác người được biết nội dung); quản trị chỉ thấy số lượng tài liệu mật theo thư mục ở trang quản trị.
- Tài liệu `MAT` không hiện tên trong danh sách của người không xem được (không hiện dòng nào). Thư mục có toàn tài liệu không xem được vẫn hiện thư mục (nếu qua lớp 1, 2) nhưng trống.
- **Tài khoản ngoài**: chỉ qua M27 (thư mục dự án mở cho vai trò ngoài, cờ `externalFolders`) hoặc `DocumentShare` còn hạn; hai lớp chặn như M8-2 (đường dẫn khai báo cho phép + lọc dòng). Tài liệu `MAT` không chia sẻ ra ngoài được; `HAN_CHE` chia sẻ cần `KHO_HO_SO_QUAN_LY`. Tài khoản ngoài không dùng được tìm bằng lời, sổ văn thư.
- Quyền với **sổ văn thư**: xem mục sổ = xem được tài liệu của mục đó **hoặc** là người trong `CorrespondenceRouting` của mục đó; văn thư (`VAN_THU_SO`) xem mọi mục của sổ mình phụ trách trừ mục `MAT` (chỉ thấy số, ngày, "văn bản mật" — để giữ liên tục sổ).

### 4.10 Nhật ký truy cập
- Thêm nhóm nhạy cảm `HO_SO_MAT` ("Hồ sơ hạn chế, mật") vào `sensitive-routes.ts`; mọi lần xem trực tuyến, tải, xuất gói chứa tài liệu `HAN_CHE`/`MAT` ghi `AccessLog` (`XEM_NHAY_CAM`/`XUAT_NHAY_CAM`, có mã tài liệu trong `detail`). Vì nhóm phụ thuộc độ mật của từng tài liệu (không chỉ theo đường dẫn), máy chủ ghi trực tiếp bằng hàm ghi nhật ký của M8-2 thay vì chỉ khai đường dẫn.
- Cấp, thu hồi chỉ định người xem; chia sẻ, thu hồi chia sẻ; đặt, gỡ giữ hồ sơ; hủy tệp; sửa mô tả sau ban hành → ghi `writeAudit` (nhật ký thay đổi đã có).
- Tài khoản ngoài mở tài liệu được chia sẻ → ghi `AccessLog` và tăng số lần mở.

### 4.11 Nối với phần đã có
- **M27**: nhánh dự án của kho; M28-1 mở rộng chính các bảng của M27 (mục 3.1). Nếu M27-1 chưa xong khi luồng A tới M28-1 thì làm M27-1 trước (thứ tự trong bảng đã sắp).
- **M6**: bản vẽ dùng `Drawing`, `DrawingRevision`; hồ sơ hoàn thành, hồ sơ vật liệu chỉ tự gom. **M10**: tự gom. **M3**: biên bản nghiệm thu tự gom vào thư mục 10 của M27 (đã có) và tìm được.
- **M22**: `DocumentReader`, `AiProposal`, sổ đăng ký AI; ảnh có dấu M22-6 giữ nguyên khóa chứng cứ khi xuất hiện trong kho.
- **M20**: liên kết đối tượng mới `VAN_BAN_DEN`, `VAN_BAN_DI`, `TAI_LIEU_KHO` (giao việc có kèm tài liệu kho). **M14**: loại chứng từ `VAN_BAN_DI`, `HUY_TAI_LIEU`. **M7-2**: thông báo bản vẽ mới, đến hạn lưu trữ, chia sẻ sắp hết hạn.
- **M8-3**: thêm vào bảng kê dữ liệu cá nhân: chữ nhận dạng từ bản quét (có thể chứa họ tên, số điện thoại, số căn cước trên văn bản), nhật ký tìm, danh sách chỉ định người xem, nơi gửi là cá nhân. Xuất/xóa dữ liệu cá nhân của một người: nhật ký tìm của người đó xóa được; chữ trong văn bản **không** tự xóa (là nội dung hồ sơ — ghi lý do giữ lại theo PL-17).
- **M19**: thư mục tự gom `NHAN_SU` trỏ sang hồ sơ nhân viên với đúng quyền M19 (che theo quyền của M19); không chép tệp hồ sơ nhân sự vào kho.

### 4.12 Pháp lý
- Không có quy tắc nào của M28 ở `CHAN`. Mọi quy tắc dưới đây ở mức `CANH_BAO` hoặc chỉ ghi chú trên màn hình; tham số để trống chờ đối chiếu.
- **PL-16** (ký điện tử, lưu trữ, thời hạn lưu): phân biệt "đã duyệt trong phần mềm" với "đã ký số có giá trị pháp lý" — màn hình ghi rõ phần mềm chưa kiểm chữ ký số; thời hạn lưu theo nhóm là cấu hình để trống.
- **PL-02** (hồ sơ điện tử, bản giấy khi cơ quan yêu cầu): mỗi tài liệu có thể đánh dấu "có bản giấy gốc" và nơi giữ bản giấy (tủ, hộp — trường chữ), để tìm bản giấy khi cần.
- **PL-17, PL-44, PL-45** (dữ liệu cá nhân): mục 4.11 M8-3; không gửi tài liệu ra dịch vụ ngoài (mục 4.7).
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, `CHUA-DOI-CHIEU`, Issue #40 xin văn bản gốc):
  - **PL-72** Công tác văn thư: đăng ký, quản lý văn bản đến – đi, số và ký hiệu văn bản, thể thức và kỹ thuật trình bày, quản lý văn bản điện tử, độ khẩn — văn bản hiện hành về công tác văn thư (chưa xác định số hiệu; cần xác định doanh nghiệp cổ phần áp dụng bắt buộc hay tham khảo).
  - **PL-73** Lưu trữ tài liệu: thời hạn bảo quản theo nhóm hồ sơ (kế toán, đầu tư xây dựng, lao động, hành chính), lưu trữ tài liệu điện tử, thủ tục tiêu hủy tài liệu hết giá trị — Luật Lưu trữ và văn bản hướng dẫn, Luật Kế toán (lưu trữ chứng từ), văn bản về lưu trữ hồ sơ công trình (chưa xác định điều khoản).
  - **PL-74** Bảo vệ bí mật nhà nước: tài liệu thuộc bí mật nhà nước không được lưu, truyền trên hệ thống thông tin không đủ điều kiện; phần mềm chỉ có độ mật nội bộ và phải có cảnh báo không tải tài liệu mật nhà nước — Luật Bảo vệ bí mật nhà nước và văn bản hướng dẫn (chưa xác định điều khoản). Màn hình tải lên ghi một dòng nhắc cố định.

## 5. Quyền
Quyền mới (thêm vào `PERMISSIONS`, mặc định do luồng B đặt, chờ 368 chốt):

| Quyền | Việc | Mặc định |
|---|---|---|
| `KHO_HO_SO_XEM` | Xem kho phạm vi công ty (và đơn vị nếu là vai trò toàn công ty) theo mục 4.9 | Mọi vai trò nội bộ |
| `KHO_HO_SO_SUA` | Tải lên, thư mục mới, phiên bản, nhãn, mô tả trước ban hành ở phạm vi công ty, đơn vị mình | Mọi vai trò nội bộ trừ thủ kho, đội trưởng (phạm vi dự án dùng `HO_SO_DU_AN_SUA` của M27) |
| `KHO_HO_SO_BAN_HANH` | Ban hành, khóa tài liệu; đánh dấu thay thế | Ban giám đốc, văn thư, giám đốc dự án (dự án mình), phòng hợp đồng |
| `KHO_HO_SO_XEM_HAN_CHE` | Xem tài liệu `HAN_CHE` trong phạm vi được xem | Ban giám đốc, kế toán trưởng, pháp chế |
| `KHO_HO_SO_QUAN_LY` | Sửa cây, quyền thư mục, chỉ định người xem, chuyển khác phạm vi, sửa mô tả sau ban hành, giữ hồ sơ, đến hạn lưu trữ, đề nghị và hủy tệp, chia sẻ tài liệu `HAN_CHE` | Quản trị, văn thư (phạm vi công ty), trưởng đơn vị (đơn vị mình — qua cấp quyền) |
| `KHO_HO_SO_CAU_HINH` | Cây mẫu, loại hồ sơ, nhóm thời hạn lưu, cấu hình `khoHoSo`, từ điển tìm — cần vai trò toàn công ty | Quản trị |
| `KHO_HO_SO_CHIA_SE` | Chia sẻ tài liệu `BINH_THUONG` mình xem được cho tài khoản ngoài của dự án | Giám đốc dự án, phòng hợp đồng, văn thư |
| `VAN_THU_SO` | Lập, cấu hình sổ; vào sổ đến; cấp số, phát hành văn bản đi, nội bộ; chuyển xử lý | Văn thư; ban chỉ huy dự án cho sổ của dự án (qua cấp quyền) |
| `VAN_THU_CHI_DAO` | Ghi ý kiến chỉ đạo, giao xử lý, lưu tham khảo | Ban giám đốc, giám đốc dự án (sổ dự án), trưởng đơn vị (văn bản chuyển tới đơn vị) |
| `VAN_THU_SOAN` | Lập văn bản đi, nội bộ ở trạng thái nháp, trình duyệt | Mọi vai trò nội bộ trừ thủ kho, đội trưởng |
| `BAN_VE_THEO_DOI_SUA` | Sửa danh sách người theo dõi bản vẽ của dự án, nhắc xác nhận | Giám đốc dự án, chỉ huy trưởng, người có `BAN_VE_SUA` |

- **Vai trò mới `VAN_THU`** (thêm vào enum `Role`, vai trò toàn công ty hoặc theo dự án): `DU_AN_XEM` (khi theo dự án), `KHO_HO_SO_XEM`, `KHO_HO_SO_SUA`, `KHO_HO_SO_BAN_HANH`, `KHO_HO_SO_QUAN_LY`, `KHO_HO_SO_CHIA_SE`, `VAN_THU_SO`, `VAN_THU_SOAN`. Không có quyền xem tiền nào, không có `KHO_HO_SO_XEM_HAN_CHE`.
- Người tạo luôn xem được tài liệu mình tạo (kể cả `MAT`); người nhận việc M20 từ văn bản đến xem được tệp văn bản đó trong thời gian việc còn mở và sau khi xong (theo `CorrespondenceRouting`).
- Tìm bằng lời: mọi người nội bộ có `KHO_HO_SO_XEM` hoặc `DU_AN_XEM`. Tài khoản ngoài không.

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
Menu thêm **nhóm "Văn phòng"** (sau nhóm Thi công): Kho hồ sơ, Văn thư, Tìm hồ sơ. Mục "Hồ sơ dự án" của M27 giữ ở nhóm Thi công và mở đúng nhánh dự án của kho. Bản vẽ số nằm trong mục "Hồ sơ hoàn thành" hiện có (thẻ Bản vẽ của M6-3) — đổi tên thẻ thành "Bản vẽ".

1. **Kho hồ sơ**: chọn phạm vi ở đầu trang (Công ty · Đơn vị … · Dự án …); cây thư mục bên trái (điện thoại: đường dẫn phía trên, danh sách bên dưới); bảng tài liệu (tên, loại, số – ngày, trích yếu, độ mật bằng nhãn màu, trạng thái ban hành, phiên bản, người, ngày); lọc theo loại, độ mật, trạng thái, nhãn; nút Tải lên (kéo thả nhiều tệp; mỗi tệp chọn loại; hiện cảnh báo trùng ngay sau khi tải), Thư mục mới, Tải gói. **Chi tiết tài liệu**: xem trực tuyến (PDF, ảnh) có thanh trang; khối thông tin (sửa được trước ban hành); khối "Thông tin đọc được từ bản quét" (bản nháp, chấp nhận/sửa từng trường); các phiên bản; người được chỉ định; chia sẻ; lịch sử; nút Ban hành, Thay thế, Giữ hồ sơ. Nhãn "Chưa nhận dạng chữ"/"Đang nhận dạng"/"Đã nhận dạng".
2. **Văn thư**: thẻ Sổ đến · Sổ đi · Nội bộ · Việc của tôi (văn bản đang chờ tôi cho ý kiến hoặc xử lý). Bảng sổ: số, ngày đến/phát hành, ký hiệu, nơi gửi/nhận, trích yếu, độ khẩn (nhãn), hạn xử lý (đỏ khi quá), người xử lý chính, trạng thái; lọc theo sổ, năm, trạng thái, dự án, quá hạn. **Vào sổ đến** (điện thoại dùng được: chụp nhiều trang bằng máy ảnh trong ứng dụng): tải/quét → chờ trích → form điền sẵn có ô tô vàng/đỏ → Vào sổ. **Chi tiết mục sổ**: văn bản (xem trực tuyến), thông tin, dòng thời gian chuyển xử lý và ý kiến chỉ đạo, việc M20 liên kết (trạng thái), văn bản trả lời; nút theo vai trò: Chuyển cho ý kiến, Giao xử lý, Lưu tham khảo, Soạn văn bản trả lời. **Văn bản đi**: form soạn, trình duyệt (khối duyệt của M14), Phát hành (cấp số, tải bản đã ký, nơi nhận).
3. **Bản vẽ** (thẻ trong Hồ sơ hoàn thành): danh mục theo hạng mục (cây có thể gập) → bộ môn → bản vẽ; cột phiên bản đang thi công, ngày duyệt, văn bản duyệt, nhãn trạng thái (Đang thi công xanh, Bị thay thế xám gạch, Hoàn công xanh đậm); chi tiết bản vẽ: các phiên bản, xem trực tuyến PDF, đặt hai phiên bản cạnh nhau, người theo dõi, danh sách chưa xác nhận đã xem; thông báo "Có bản vẽ mới" với nút "Đã xem".
4. **Tìm hồ sơ**: một ô hỏi lớn (gõ hoặc đọc bằng giọng nói dùng lại thành phần giọng nói của nhật ký); dưới ô là các thẻ bộ lọc đã hiểu (bấm để sửa, bỏ); danh sách kết quả: tên, thư mục, số – ngày, trích đoạn có tô từ khóa, "trang 3 / tệp X.pdf", nút Mở đúng trang; nút đúng/không đúng. Ô tìm nhanh ở thanh trên của khung bố cục dẫn tới trang này.
5. **Quản trị → Kho hồ sơ**: cây mẫu công ty, đơn vị; loại hồ sơ; nhóm thời hạn lưu (cột "căn cứ" và nhãn `CHUA-DOI-CHIEU` khi trống); sổ văn thư và mẫu số; độ khẩn và hạn mặc định; từ điển tìm; cấu hình trích chữ; số tài liệu mật theo thư mục (không tên).
6. **Đến hạn lưu trữ** (trong Kho hồ sơ, người có `KHO_HO_SO_QUAN_LY`): danh sách đến hạn, chọn nhiều → Đề nghị hủy; trạng thái đề nghị; Hủy tệp (bắt buộc biên bản).

## 7. Kiểm thử bắt buộc
Tên bài mang mã yêu cầu; dữ liệu chỉ trong `data/gia-lap/` (văn bản mẫu tự soạn, không dùng văn bản thật).
1. **Phạm vi**: bật kho sinh cây công ty từ mẫu; bật đơn vị sinh cây đơn vị; tài liệu `DON_VI` thiếu `orgUnitId` hoặc `DU_AN` thiếu `projectId` bị từ chối; sửa mẫu không đổi cây đã sinh.
2. **Quyền ba lớp** (`visibleDocumentsWhere`): người ngoài đơn vị không thấy tài liệu đơn vị; người không có `KHO_HO_SO_XEM_HAN_CHE` không thấy `HAN_CHE` trừ khi được chỉ định; `MAT` chỉ người tạo, người được chỉ định còn hạn và vai trò mặc định; `QUAN_TRI` không mở được nội dung `MAT`; chỉ định hết hạn thì mất quyền.
3. **Lọc quyền trước** (tìm thường và tìm bằng lời): với cùng một từ khóa, người A và người B nhận đúng tập tài liệu mình được xem; số lượng, phân trang, trích đoạn không chứa tài liệu không được xem; bài kiểm có tài liệu `MAT` khớp từ khóa tốt nhất mà không lọt vào trang đầu của người không có quyền.
4. **AI không quyết quyền**: bộ phân tích chỉ nhận câu hỏi và danh mục tên trong phạm vi người hỏi (soát đầu vào ghi trong `AiProposal`/nhật ký tìm không chứa tên dự án người hỏi không được xem); không có đường dẫn nào cho nhà cung cấp đọc tài liệu theo mã.
5. **Tìm bằng lời** — "biên bản nghiệm thu cọc trụ T3 tháng 9" trên dữ liệu giả lập: bộ lọc ra loại biên bản nghiệm thu, hạng mục Trụ T3, 01/09–30/09 năm gần nhất đã qua, từ khóa "cọc"; kết quả đúng tệp và đúng trang; gõ không dấu cho cùng kết quả.
6. **Chống trùng**: tải lại cùng tệp báo trùng kèm chỗ đã có (khi người tải xem được); không báo khi tài liệu trùng nằm ở chỗ người tải không xem được; tệp vật lý lưu một lần; xóa một dòng không làm mất tệp của dòng khác.
7. **Loại tệp**: đuôi hợp lệ nhưng nội dung là tệp chạy được → từ chối; quá kích thước → từ chối; ZIP đọc được mục lục, tên tệp bên trong tìm được; ZIP có mật khẩu vẫn lưu.
8. **Ban hành – khóa** (PL-16): sau ban hành không thêm phiên bản, không sửa mô tả (trừ `KHO_HO_SO_QUAN_LY` có lý do và lịch sử), không hủy; tải về kiểm lại mã băm, lệch thì báo lỗi toàn vẹn và ghi nhật ký.
9. **Thời hạn lưu** (PL-73): nhóm để trống số năm thì không đến hạn; nhóm có số năm tính đúng theo mốc; tiến trình hằng ngày không xóa gì; hủy tệp chỉ sau đề nghị đã duyệt (M14) và có biên bản; bản ghi, mã băm còn sau hủy; `legalHold` chặn đề nghị hủy.
10. **Cấp số văn thư** (PL-72): 20 lượt vào sổ đồng thời cho cùng sổ ra 20 số liên tiếp không trùng; hủy giữ số; văn bản đi chỉ có số khi phát hành; sổ năm mới bắt đầu từ 1.
11. **Chuyển xử lý**: giao xử lý chính tạo đúng việc M20 có liên kết `VAN_BAN_DEN` và hạn = hạn xử lý; việc được duyệt xong thì mục sổ `DA_XU_LY`; người nhận việc xem được tệp văn bản dù không có quyền thư mục; dòng chuyển xử lý chỉ thêm (không có API sửa, xóa).
12. **Bản vẽ**: duyệt phiên bản mới thì phiên bản cũ suy ra `BI_THAY_THE`, người theo dõi và người đã tải bản cũ nhận thông báo, có dòng chờ xác nhận; mở bản cũ có cờ "đã bị thay thế" trong phản hồi API; không có cột trạng thái lưu riêng.
13. **Trích chữ** (bộ giả lập `DocumentReader`): PDF có lớp chữ không gọi OCR; ảnh quét gọi OCR; dịch vụ OCR trống thì không lỗi, tài liệu vẫn tìm theo mô tả; trích số – ngày – trích yếu ra bản nháp có độ tin cậy; **không tự ghi** vào trường chính thức khi chưa kiểm (TC-PL-015); `external` luôn `false` kể cả khi dự án bật cho phép gửi ra ngoài (TC-PL-016).
14. **Tài khoản ngoài**: không có chia sẻ → 403; chia sẻ còn hạn → mở được đúng tài liệu, hết hạn hoặc thu hồi → 403; tài liệu `MAT` không chia sẻ được; tài khoản ngoài không gọi được tìm bằng lời, sổ văn thư; mỗi lần mở ghi `AccessLog`.
15. **Nhật ký truy cập**: xem, tải tài liệu `HAN_CHE`/`MAT` ghi `AccessLog` nhóm `HO_SO_MAT` có mã tài liệu; tài liệu `BINH_THUONG` không ghi; bài soát đường dẫn xuất của M8-2 vẫn đạt với đường dẫn gói tệp của kho.
16. **Sổ đăng ký AI** (PL-18): ba chức năng mới có trong `AI_FUNCTIONS`; bài soát của M8-3 (mã chức năng trong `AiProposal` đều có trong danh mục) vẫn đạt.

## 8. Chia việc
Mỗi việc làm xong trong một lần; việc màn hình tách khỏi việc dữ liệu – API. Thứ tự và điều kiện:

- **M28-1** Kho — dữ liệu và quyền: mở rộng bảng M27 (`scope`, `orgUnitId`, `projectId` tùy chọn, CHECK), cây mẫu công ty và đơn vị, loại hồ sơ, độ mật, `DocumentAccessGrant`, hàm `visibleDocumentsWhere`/`canViewDocument`, vai trò `VAN_THU` và các quyền `KHO_HO_SO_*` — API thư mục, tài liệu theo phạm vi (sau M27-1). Kiểm thử 1, 2.
- **M28-2** Kho — tải lên và vòng đời: loại tệp theo chữ ký đầu tệp, kích thước, chống trùng theo mã băm (báo theo quyền), lưu tệp một lần, mục lục ZIP, ban hành – khóa – thay thế, sửa mô tả có lịch sử, thời hạn lưu, tiến trình đến hạn, đề nghị hủy (loại chứng từ M14 `HUY_TAI_LIEU`), hủy tệp có biên bản, giữ hồ sơ, gói nén (sau M28-1, M14-1). Kiểm thử 6–9.
- **M28-3** Văn thư — sổ và mục sổ: `CorrespondenceBook`, `Correspondence`, cấp số trong giao dịch, sổ năm mới, hủy giữ số, văn bản đến – đi – nội bộ, liên kết trả lời, tự gom vào thư mục văn bản đến/đi của công ty và thư mục 15 của dự án — API (sau M28-1). Kiểm thử 10.
- **M28-4** Văn thư — chuyển xử lý và phát hành: `CorrespondenceRouting`, ý kiến chỉ đạo, tạo việc M20 (liên kết `VAN_BAN_DEN`), cập nhật trạng thái khi việc xong, quyền xem tệp của người nhận việc, văn bản đi trình duyệt M14 (`VAN_BAN_DI`), cấp số khi phát hành, ban hành tài liệu — API (sau M28-3, M20-1, M14-1). Kiểm thử 11.
- **M28-5** Bản vẽ số — API: `drawingUseStatus`, danh mục theo hạng mục, `DrawingWatcher` (mặc định theo vai trò), `DrawingRevisionAck`, thông báo qua M7-2 khi duyệt phiên bản, nhắc chưa xác nhận, cờ "đã bị thay thế" khi mở/tải, đường dẫn xem trực tuyến PDF/ảnh có kiểm mã băm (sau M6-2, M7-2). Kiểm thử 12.
- **M28-6** Trích chữ và nhận dạng chữ — máy chủ: `TextExtractionJob`, `FileTextPage` (cột tìm kiếm bỏ dấu), hàng đợi nền, PDF lớp chữ (`pdfjs-dist`), docx (thư viện kiểm giấy phép), Excel, OCR qua `DocumentReader` + bộ giả lập, trích số – ngày – trích yếu thành bản nháp `AiProposal` (`projectId` thành tùy chọn), ba chức năng mới trong sổ đăng ký AI (sau M22-7, M28-1). Kiểm thử 13, 16.
- **M28-7** Tìm hồ sơ — máy chủ: tìm toàn văn có/không dấu, xếp hạng, trích đoạn, lọc quyền trong câu truy vấn (cả thư mục tự gom), bộ phân tích câu hỏi `MAU_CAU` (loại, dự án, hạng mục, đơn vị, thời gian, nơi gửi, từ khóa, từ điển tìm), `DocumentSearchLog` (sau M28-6). Kiểm thử 3, 4, 5.
- **M28-8** Chia sẻ và nhật ký: `DocumentShare` có hạn cho tài khoản ngoài (khai báo đường dẫn cho phép ở `external-access.ts`), nhóm nhạy cảm `HO_SO_MAT` và ghi `AccessLog` theo độ mật, ghi `writeAudit` các thao tác mục 4.10, bổ sung bảng kê dữ liệu cá nhân M8-3 (sau M28-1). Kiểm thử 14, 15.
- **M28-9** Màn hình Kho hồ sơ: chọn phạm vi, cây, bảng, lọc, tải lên nhiều tệp có cảnh báo trùng, chi tiết tài liệu (xem trực tuyến PDF bằng `pdfjs-dist`, thông tin, phiên bản, chỉ định, chia sẻ, lịch sử, ban hành), Đến hạn lưu trữ, nhóm menu "Văn phòng"; điện thoại (sau M28-2, M28-8).
- **M28-10** Màn hình Văn thư: sổ đến – đi – nội bộ, Việc của tôi, vào sổ từ bản quét có bản nháp điền sẵn (chụp nhiều trang trên điện thoại), chi tiết mục sổ, chuyển xử lý, soạn – trình – phát hành văn bản đi (sau M28-4, M28-6).
- **M28-11** Màn hình Bản vẽ (thẻ trong Hồ sơ hoàn thành): danh mục theo hạng mục, nhãn trạng thái, chi tiết, hai phiên bản cạnh nhau, người theo dõi, chưa xác nhận, thông báo "Đã xem" (sau M28-5, M6-3).
- **M28-12** Màn hình Tìm hồ sơ và Quản trị → Kho hồ sơ: ô hỏi (gõ, giọng nói), thẻ bộ lọc đã hiểu, kết quả có trích đoạn, mở đúng trang, đúng/không đúng, ô tìm nhanh ở thanh trên; trang quản trị cây mẫu, loại hồ sơ, thời hạn lưu, sổ, độ khẩn, từ điển, trích chữ (sau M28-7, M28-9).

## 9. Điểm cần 368 xác nhận
1. **Cây thư mục công ty và đơn vị** mặc định (mục 3.1) có hợp cách 368 đang lưu không; những phòng nào bật kho riêng.
2. **Loại hồ sơ** mặc định và **trường bắt buộc** từng loại; loại nào khóa khi ban hành.
3. **Thời hạn lưu** từng nhóm hồ sơ: 368 (pháp chế, kế toán) cung cấp danh mục thời hạn đang áp dụng; trong lúc chờ, phần mềm để trống = không bao giờ đến hạn, không hủy.
4. **Độ mật nội bộ** ba mức: ai được xem tài liệu `MAT` theo mặc định (đề xuất chỉ ban giám đốc); quản trị hệ thống không xem được nội dung mật — 368 có đồng ý không.
5. **Sổ văn thư**: 368 dùng mấy sổ (đến, công văn đi, quyết định…), mẫu ký hiệu văn bản đi đang dùng (phần mềm tạm đặt `{so}/{nam}/CV-368`), số có bắt đầu lại mỗi năm không; dự án có sổ riêng không hay ban chỉ huy dùng sổ công ty.
6. **Luồng văn bản đến**: văn thư chuyển cho ai cho ý kiến (giám đốc, phó giám đốc phụ trách); trưởng phòng có được tự giao tiếp không; hạn xử lý mặc định theo độ khẩn (1 – 3 – 7 ngày làm việc).
7. **Luồng duyệt văn bản đi** và **đề nghị hủy tài liệu**: ai duyệt, ai ký theo loại văn bản (mặc định mục 4.5, 4.4).
8. **Người nhận thông báo bản vẽ mới** mặc định (chỉ huy trưởng, kỹ thuật hiện trường, giám đốc dự án) và số ngày phải xác nhận đã xem (mặc định 2).
9. **Quét vi-rút tệp tải lên**: bộ quét mã nguồn mở phổ biến (ClamAV) là GPL — chỉ dùng được như dịch vụ tách rời nếu 368 chấp nhận; hay dùng phần mềm diệt vi-rút sẵn có trên máy chủ của 368. Bản này chỉ chặn tệp chạy được theo chữ ký đầu tệp.
10. **Máy chủ OCR**: kho hồ sơ dùng chung tiến trình PaddleOCR với đọc phiếu (M22); nếu số trang quét nhiều (hàng nghìn trang đầu kỳ) cần máy riêng — 368 cho biết khối lượng hồ sơ cũ cần số hóa.
11. **Không gửi tài liệu ra dịch vụ AI ngoài** (cố định ở bản này) — 368 có muốn giữ như vậy lâu dài không.
12. **Chia sẻ ra ngoài**: hạn tối đa 30 ngày; có cần liên kết công khai không đăng nhập (bản này không làm).
13. **Bản giấy gốc**: có cần quản lý vị trí tủ, hộp lưu bản giấy không (bản này chỉ có trường chữ).
14. **Tìm theo nghĩa (M28-13)** — cấu hình máy tối thiểu và thời gian lập chỉ mục là **ước tính, chưa đo** (đo thật khi cài việc M28-13c): mô hình EmbeddingGemma 2 (740 triệu tham số, ~1,5 GB ở dạng bfloat16) chạy bằng CPU cần thêm khoảng 4 nhân và 6–8 GB bộ nhớ ngoài phần đang dùng; có card đồ họa thì nhanh hơn nhiều. Thời gian ước chừng vài trang mỗi giây với PDF và ảnh, âm thanh – video lâu hơn nhiều (tùy độ dài). Mặc định chỉ chạy 19:00–06:00, tệp tối đa 500 MB; 368 cho biết khối lượng ảnh, ghi âm, video cần lập chỉ mục và có muốn chạy ban ngày không. Tìm theo nghĩa mặc định **tắt** cho tới khi cài xong. **Đo thật 07/12/2026 trên máy demo** (Intel i5-12400F 6 nhân, RAM 16 GB, không dùng card đồ họa; mô hình thử CLIP đa ngôn ngữ 512 chiều, xem docs/32): nạp mô hình 21–22 giây; 112 câu (đoạn chữ) mỗi giây; 29 ảnh mỗi giây; một câu tìm trả kết quả khoảng 0,4 giây kể cả máy chủ. Tiến trình mô hình chiếm khoảng 1–1,5 GB bộ nhớ. Ghi âm (faster-whisper small, CPU) chưa đo.

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/58` mục F (M27): `ProjectFolder`, `ProjectDocument` thêm `scope`, `orgUnitId`, `projectId` thành tùy chọn và các trường mục 3.1, 3.3 — làm trong M28-1 (M27-1 làm trước, theo đúng đặc tả F). Thư mục "15 Thư từ, công văn đi – đến" đổi thành tự gom `VAN_BAN_DEN` + `VAN_BAN_DI` của dự án — M28-3. F.2 ghi "không có nhận dạng chữ trong tài liệu": nay có qua M28-6 cho cả tài liệu dự án.
- `docs/46` M6: bản vẽ thêm trạng thái sử dụng suy ra, người theo dõi, xác nhận đã xem, xem trực tuyến — M28-5, M28-11; thẻ "Bản vẽ" của M6-3.
- `docs/55` M22: `AiProposal.projectId` thành tùy chọn (tài liệu công ty không có dự án) — M28-6; `DocumentReader` dùng chung cho kho hồ sơ; sổ đăng ký AI thêm ba chức năng — M28-6.
- `docs/46` M8: nhóm nhạy cảm `HO_SO_MAT`; đường dẫn chia sẻ tài liệu cho tài khoản ngoài; bảng kê dữ liệu cá nhân thêm dòng — M28-8.
- `docs/53` M20: liên kết đối tượng thêm `VAN_BAN_DEN`, `VAN_BAN_DI`, `TAI_LIEU_KHO` — M28-4 (thêm vào hằng và hàm quyền của M20).
- `docs/51` M14: loại chứng từ thêm `VAN_BAN_DI`, `HUY_TAI_LIEU` (không có điều kiện tiền) — M28-4, M28-2.
- `docs/40` (vai trò): enum `Role` thêm `VAN_THU` — M28-1.
- `docs/60`: menu thêm nhóm "Văn phòng" (Kho hồ sơ, Văn thư, Tìm hồ sơ), ô tìm nhanh ở thanh trên — luồng A ghi vào ghi chú triển khai `docs/60` khi làm M28-9, M28-12.
- `docs/10`: thêm đề xuất PL-72, PL-73, PL-74 (đã thêm trong việc DS-12).
- `docs/33`: luồng A ghi `pdfjs-dist`, thư viện trích docx, phần mở rộng `unaccent` khi dùng (kiểm LICENSE đúng phiên bản).

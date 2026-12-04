# Đặc tả M32 — Cấu hình mẫu 368, duyệt song song, Ban điều hành khu vực, báo cáo theo bố cục 368, thép quy đổi

Bản 0.1 — 03/12/2026 (luồng B soạn, việc DS-15). Nguồn: `docs/66` (tóm tắt cách làm việc trong tài liệu 368 gửi đợt 1: QC-01 sơ đồ tổ chức, QC-02 phân cấp tài chính, QC-03, QC-04, QC-05, QC-07, cấu trúc tệp Excel "Danh sách dự án" — **không có số liệu, tên công trình, tên người**); `docs/51` M14 (bộ luồng duyệt chung) và ghi chú lập trình 9.1–9.5; `docs/58` mục B (M25 báo cáo dựng sẵn), mục C.2 (danh mục giai đoạn dự án); `docs/54` (M21 kế hoạch và thực hiện sản lượng); `docs/45` (M9 kho); `docs/10` (bảng đề xuất PL); `docs/34` mục 2.5, 4 (trang "việc của tôi", đề xuất cần duyệt; danh mục báo cáo có xuất Excel).

**Dùng lại, không làm lại**: bộ luồng duyệt M14 (`ApprovalPolicy`/`Tier`/`Level`, `ApprovalRequest`, `ApprovalStep`, `ApprovalDelegation`, `approval-calc.ts`, `approval-people.ts`, lớp nối `module-link.ts`, nhắc `CHO_DUYET`, khung "Luồng duyệt" và màn hình Chờ tôi duyệt của M14-3/M14-3b); cây đơn vị `OrgUnit` (ORG-01, có hiệu lực, trưởng đơn vị M20-1); vai trò gán theo dự án `RoleAssignment` và lớp lọc phạm vi `project-scope.ts`, `user-context.ts`; bộ quy tắc pháp lý (`legal/rules.ts`, `initial-rules.ts` — không bao giờ `CHAN`); khung báo cáo M25 (`reports/report-types.ts`, `report-excel.ts`, `report-config.ts`, danh mục `reports/catalog/*`); kế hoạch sản lượng M21 (`OutputPlan`, `OutputPlanLine`) và hàm thực hiện M21-3 (`output-actual-*`); tạm ứng (`Advance`, `AdvanceDisbursement`, `AdvanceRecovery`), kỳ thanh toán M4 (`PaymentPeriod`, `PaymentDeduction`), tiền thu chi M5 (`CashEntry`, `CashAllocation`); cơ hội dự thầu M17 (`BidOpportunity`); danh mục vật tư và sổ kho M9 (`Material`, `stock-calc.ts` — bình quân gia quyền, `roundMoney`); danh mục giai đoạn dự án `khoiTaoDuAn.danhMuc` (giai đoạn `THI_CONG`). Tiền `BigInt` đồng, khối lượng `Decimal(20,4)`, tỷ lệ phần vạn, mọi thay đổi ghi `AuditLog` (như `docs/40` mục 4.2).

**Nguyên tắc riêng của việc này**: mọi thứ riêng của 368 (cấp duyệt, hạn mức, vai trò trong từng bước, việc kiểm của từng nhánh, cây tổ chức, quy ước mã công trình, bố cục báo cáo) nằm trong **một tệp cấu hình mẫu** nạp bằng một nút, nạp xong là **bản nháp sửa được**, không viết cứng vào mã. Phần mềm vẫn chạy đúng như hiện nay với công ty chưa nạp mẫu.

---

## 1. Mục tiêu
1. **Duyệt song song**: một bước duyệt có nhiều nhánh (ví dụ Phó giám đốc khu vực ∥ Phòng Tài chính); mọi nhánh duyệt xong mới sang bước sau; một nhánh trả lại thì cả hồ sơ trả về; mỗi nhánh có danh mục việc phải kiểm riêng (ví dụ Phòng Tài chính kiểm công nợ, hóa đơn, tạm ứng). Khớp các quy trình QC-02, 03, 04, 05, 07 của 368.
2. **Ban điều hành khu vực**: cấp tổ chức giữa đội thi công và phòng; dự án thuộc một khu vực và một đội; vai trò gán theo khu vực thấy và duyệt được mọi dự án của khu vực; có hai vai Phó giám đốc khu vực và Phó giám đốc thường trực.
3. **Bộ cấu hình mẫu "368"**: nạp bằng một nút các luồng duyệt QC-02, 03, 04, 05, 07 với hạn mức theo cấp (`docs/66` mục 2), cây tổ chức mẫu, quy ước mã công trình, bố cục báo cáo — tất cả ở trạng thái nháp, xem trước được, sửa được.
4. **Cảnh báo thuế vãng lai**: khi trình kỳ thanh toán nhận thầu hoặc lập hóa đơn cho công trình ở tỉnh khác tỉnh trụ sở, hiện cảnh báo để Phòng Tài chính kiểm; phần mềm **không tự tính** thuế.
5. **Bốn báo cáo theo bố cục Excel của 368**: tổng hợp sản xuất kinh doanh năm; thanh toán và tạm ứng – hoàn ứng theo tháng; kế hoạch sản xuất kinh doanh năm; tồn kho vật tư kỹ thuật theo công trình — dựng từ số liệu phần mềm, xuất Excel cùng bố cục, **không có ô lỗi**, dòng tổng tự cộng đúng.
6. **Thép quy đổi**: thép theo đường kính có đơn trọng (kg/m); phiếu kho nhập theo mét dài ra kg/tấn; báo cáo tồn kho hiện mét dài, đơn trọng, khối lượng.

## 2. Phạm vi
- **Có**: cấp song song trong bảng hạn mức M14 (nhánh, việc kiểm, kết quả kiểm từng nhánh, trả lại toàn bộ); điều kiện bậc mới `CHIEU_HOP_DONG`, `KHU_VUC`; loại đơn vị `KHU_VUC`, `DOI_THI_CONG`; dự án gắn khu vực và đội; vai trò gán theo khu vực (mở rộng phạm vi dự án lúc đăng nhập); bốn vai trò mới; tệp cấu hình mẫu 368 và API xem trước – nạp; kiểm quy ước mã công trình (cảnh báo); danh mục tỉnh, tỉnh của dự án, tỉnh trụ sở, quy tắc cảnh báo PL-80; bộ ghi Excel theo bố cục (tiêu đề nhiều tầng, nhóm dòng, dòng tổng là công thức có giá trị sẵn, khối ký); bốn báo cáo mới trong danh mục M25; kế hoạch nghiệm thu tháng trong kế hoạch sản lượng M21; kế hoạch năm cho gói thầu dự kiến trúng; đường kính và đơn trọng ở danh mục vật tư, nhập phiếu kho theo mét dài.
- **Không có ở bản này**: người dùng tự vẽ luồng rẽ nhánh tùy ý (chỉ "một bước nhiều nhánh nhập lại", không lồng nhánh trong nhánh, không nhánh có nhiều cấp tuần tự bên trong); tự duyệt khi quá hạn (không bao giờ); tính số thuế vãng lai, lập tờ khai thuế; biểu mẫu nhà nước; ký hợp đồng giao khoán trong phần mềm (QC-05 bước "ký hợp đồng giao khoán" — chờ biểu mẫu, mục 9); QC-06 (chưa nhận); hạn mức của Phó giám đốc và Giám đốc (chưa có, mục 9); chép số liệu thật của 368 vào kho.

## 3. Dữ liệu

### 3.1 Cấp song song trong bảng hạn mức (mở rộng M14)
- `ApprovalPolicyLevel` thêm `branches Json?` — **trống = cấp thường** (như hiện nay, không đổi gì). Có giá trị = **cấp song song**: danh sách 2–6 nhánh, mỗi nhánh `{ ma, ten, vaiTro: Role[], phamVi, cach, nguoiDuyet?, soGioNhac, viecKiem: [{ ma, noiDung, batBuoc, lienKet? }] }`. Khi có `branches` thì `roles` của cấp để trống (kiểm bằng zod và CHECK mảng rỗng). `ma` nhánh duy nhất trong cấp (chữ in hoa, số, gạch dưới, ≤ 20 ký tự).
- `lienKet` (tùy chọn) là mã trong một danh sách **cố định trong mã** để khung duyệt hiện kèm số liệu đọc sẵn cho người kiểm: `CONG_NO_NCC` (công nợ nhà cung cấp M9-4), `TAM_UNG_HOP_DONG` (dư tạm ứng của hợp đồng), `HOA_DON` (hóa đơn gắn chứng từ), `THUE_VANG_LAI` (kết quả cảnh báo mục 3.4), `HO_SO_THANH_TOAN` (bộ hồ sơ kỳ M4-3). Mã lạ thì bỏ qua, không lỗi.
- Bản chụp cấp trong `ApprovalRequest.levels` thêm `nhanh` (chép nguyên danh sách nhánh lúc trình, kể cả việc kiểm); với nhánh `nguoiDuyet = TRUONG_DON_VI_NHAN_VIEN` chụp `nguoiCuThe` như cấp thường.
- `ApprovalStep` thêm `branchCode String?` (bước của cấp thường để trống) và `checklistResult Json?` — `[{ ma, ketQua: DAT | KHONG_DAT | KHONG_AP_DUNG, ghiChu }]`. Bảng vẫn chỉ thêm, không sửa, không xóa (trigger M14-2c giữ nguyên).
- Không thêm bảng mới. Kiểu dữ liệu chung trong `approval-calc.ts`: `BranchSpec`, `ChecklistItemSpec`, `LevelSpec.nhanh?: BranchSpec[]`.

### 3.2 Khu vực, đội thi công, vai trò mới
- `OrgUnitType` thêm `KHU_VUC` (Ban điều hành khu vực) và `DOI_THI_CONG`. Ràng buộc cây (kiểm ở API, không CHECK): đội thuộc một khu vực; khu vực thuộc pháp nhân hoặc chi nhánh.
- `Project` thêm `regionUnitId String? @db.Uuid` (đơn vị loại `KHU_VUC`) và `teamUnitId String? @db.Uuid` (đơn vị loại `DOI_THI_CONG`, phải thuộc khu vực đã chọn nếu có cả hai). Đổi khu vực, đội của dự án ghi `AuditLog` kèm lý do.
- `RoleAssignment` thêm `orgUnitId String? @db.Uuid` — vai trò gán **theo khu vực hoặc đội**. CHECK: `projectId` và `orgUnitId` không cùng có giá trị. Hai cùng trống = toàn công ty (như hiện nay).
- `Role` thêm bốn vai trò:
  - `PHO_GIAM_DOC_KHU_VUC` — thường gán theo khu vực;
  - `PHO_GIAM_DOC_THUONG_TRUC` — gán toàn công ty;
  - `BAN_DIEU_HANH_KV` — cán bộ Ban điều hành khu vực, gán theo khu vực;
  - `PHONG_TONG_HOP` — phòng tổng hợp (kế hoạch – kỹ thuật – hợp đồng gộp, theo cách 368 tổ chức), gán toàn công ty.
  Phòng Tài chính của 368 dùng vai trò sẵn có `KE_TOAN`, `KE_TOAN_TRUONG`; "Đội" dùng `CHI_HUY_TRUONG` (và `DOI_TRUONG` nếu 368 muốn — mục 9). Không tạo vai trò "Giám đốc" riêng: dùng `BAN_GIAM_DOC`.
- `DocValues` (giá trị chụp lúc trình) thêm `regionUnitId`, `direction` (`NHAN_THAU` | `GIAO_THAU` | null). `unitId` (đã có, đang luôn trống) lấy `teamUnitId ?? regionUnitId` của dự án chứng từ.
- `TierCondition` thêm `{ loai: 'KHU_VUC', thuoc: string[] }` và `{ loai: 'CHIEU_HOP_DONG', thuoc: ('NHAN_THAU'|'GIAO_THAU')[] }`. Điều kiện `DON_VI` hiện có đổi thành so **cả đơn vị cha** (dự án thuộc đội D03 thì đúng với điều kiện "thuộc BĐH miền Bắc").

### 3.3 Tệp cấu hình mẫu
- Tệp dữ liệu (không phải mã): `app/server/config-templates/mau-368.json`, lược đồ zod `ConfigTemplate` trong `app/server/src/config-templates/template-schema.ts`. Gồm: `ma`, `ten`, `phienBan`, `nguon` (ghi "Tóm tắt tài liệu 368 gửi 03/12/2026 — docs/66; chưa có quyết định ban hành"), và các phần (mỗi phần tùy chọn):
  - `toChuc`: cây đơn vị mẫu `[{ ma, ten, loai, maCha }]` — pháp nhân; Phòng Tổng hợp (`PHONG`); Phòng Tài chính (`PHONG`); BĐH miền Bắc, BĐH miền Nam (`KHU_VUC`); đội 01–05 thuộc miền Bắc, đội 06–10 thuộc miền Nam (`DOI_THI_CONG`). Tên đội để dạng "Đội thi công số NN"; 368 sửa sau.
  - `hanMuc`: bảng hạn mức theo loại chứng từ (mục 4.3).
  - `maCongTrinh`: quy ước mã (mục 3.3.1).
  - `congTy`: `tinhTruSo` (mã tỉnh trong danh mục tỉnh, mục 3.4).
  - `vatTu`: `nhomVatTuKyThuat` (danh sách nhóm vật tư đưa vào báo cáo tồn kho kỹ thuật) và `thepTheoDuongKinh` (D10, D12, D14, D16, D18, D20, D22, D25, D28, D32 — mã, tên, đơn vị `kg`, đường kính; **đơn trọng để trống**).
  - `baoCao.boCuc`: bố cục Excel của bốn báo cáo (mục 3.5).
- `ConfigTemplateLoad` (bảng mới, nhật ký nạp): mẫu, phiên bản mẫu, người nạp, thời điểm, kết quả từng phần (`DA_TAO`, `BO_QUA_DA_CO`, `LOI` kèm lý do), mã các bảng hạn mức nháp đã tạo.

#### 3.3.1 Quy ước mã công trình
- `AppSetting` khóa `maCongTrinh`: `{ batBuoc: boolean (mặc định false), mauRegex: string | null, moTa: string, viDu: string }`. Mặc định trống = không kiểm (như hiện nay).
- Mẫu 368: `mauRegex` = "bắt đầu bằng chữ G, tiếp theo là chữ in hoa hoặc số, tổng 2–20 ký tự", `batBuoc: false` (chỉ cảnh báo) — **chờ 368 xác nhận quy ước đầy đủ** (mục 9).

### 3.4 Tỉnh và thuế vãng lai
- `AppSetting` khóa `danhMucTinh`: `[{ ma, ten, hieuLucTu, hieuLucDen }]` — **không viết danh sách tỉnh vào mã**; đơn vị hành chính cấp tỉnh đã thay đổi năm 2025 nên danh mục có hiệu lực theo ngày, quản trị nhập theo văn bản gốc (`CHUA-DOI-CHIEU`). Bộ giả lập `data/gia-lap/` có vài tỉnh mẫu ghi rõ "giả lập".
- `AppSetting` khóa `congTy`: thêm `tinhTruSo` (mã tỉnh; trống = không cảnh báo).
- `Project` thêm `provinceCode String?` (tỉnh nơi xây dựng; công trình đi qua nhiều tỉnh: chọn tỉnh chính, ghi chú các tỉnh khác ở `location`) — mục 9 hỏi 368 cách xử lý công trình liên tỉnh.
- Quy tắc pháp lý mới trong `initial-rules.ts`: mã `PL-80-THUE-VANG-LAI`, `CANH_BAO`, `CHUA_DOI_CHIEU`, `params: {}` (không tham số tỷ lệ — phần mềm không tính), áp chiều `NHAN_THAU`.

### 3.5 Báo cáo theo bố cục
- Không có bảng báo cáo mới (theo M25 mục B.3). Bốn báo cáo khai trong `reports/catalog/`, nhóm mới `MAU_CONG_TY` ("Báo cáo theo mẫu công ty") thêm vào `REPORT_GROUPS`:
  - `TONG_HOP_SXKD_NAM`, `THANH_TOAN_TAM_UNG_THANG`, `KE_HOACH_SXKD_NAM`, `TON_KHO_VAT_TU_CONG_TRINH` (mã chung, không có chữ "368").
- Cấu hình `baoCao` thêm `boCuc: Record<maBaoCao, BoCucExcel>`; `BoCucExcel` = `{ tieuDe: string (có chỗ thay {nam}, {denNgay}), dongPhu: string[], tangTieuDe: [{ nhan, gomCot: maCot[] }][] (tối đa 3 tầng), thuTuCot: maCot[], anCot: maCot[], nhanCot: Record<maCot, string>, nhomDong: [{ ma, nhan, dieuKien }], khoiKy: [{ chucDanh, ghiChu }] }`. Không có bố cục thì dùng bố cục mặc định của báo cáo (mọi cột, tiêu đề một tầng, không khối ký). Mã cột lạ trong bố cục bị loại khi lưu (zod), không làm hỏng tệp.
- `OutputPlanLine` (M21) thêm `plannedAcceptanceAmount BigInt @default(0)` — **kế hoạch nghiệm thu (doanh thu) tháng**, nhập ở dòng "chung toàn dự án" hoặc theo hạng mục; dùng chung phiên bản, duyệt của kế hoạch sản lượng (không tạo luồng thứ hai).
- `BidOpportunity` (M17) thêm `planYear Int?`, `plannedOutputAmount BigInt?`, `plannedAcceptanceAmount BigInt?` — kế hoạch năm cho gói thầu dự kiến trúng; người có `DAU_THAU_SUA` (hoặc quyền sửa cơ hội đang có) nhập.
- Cấu hình `baoCao.keHoachSxkd`: `trangThaiCoHoiDuKien` (mặc định `['DA_NOP']`) — trạng thái cơ hội dự thầu được tính là "gói thầu dự kiến trúng".
- Cấu hình `baoCao.tongHopSxkd`: `cotTyLe` = `{ nguon: 'AN' | 'NHAP_TAY' | 'TY_LE_GIU_LAI_HOP_DONG', nhan }` (cột phần trăm "BHQT" của 368 — mặc định `AN`; mẫu 368 đặt `NHAP_TAY` với nhãn "BHQT" cho đến khi 368 xác nhận ý nghĩa, mục 9). Giá trị nhập tay: `AppSetting` không phù hợp vì theo dự án → bảng nhỏ `ProjectReportValue` (`projectId`, `ma`, `giaTriPhanVan`, `ghiChu`, người sửa, thời điểm; duy nhất theo dự án + mã).

### 3.6 Thép quy đổi
- `Material` thêm `diameterMm Int?` (đường kính danh nghĩa) và `unitWeightKgPerM Decimal(20,4)?` (đơn trọng kg/m). Có đơn trọng thì đơn vị chính của vật tư phải là `kg` hoặc `tấn` (kiểm ở API; danh sách hai chữ này là hằng trong mã vì là đơn vị đo, không phải cấu hình của 368).
- Dòng phiếu kho (nhập, xuất, hoàn, điều chuyển, kiểm kê — các bảng dòng phiếu hiện có của M9-1) thêm `inputLengthM Decimal(20,4)?` (số mét dài người nhập) và `unitWeightUsed Decimal(20,4)?` (đơn trọng **chụp** lúc lập phiếu). Số lượng theo đơn vị chính vẫn là cột `quantity` hiện có (sổ kho không đổi cách tính).
- Không có bảng đơn trọng mặc định trong mã: giá trị đơn trọng theo tiêu chuẩn thép cốt bê tông hoặc bảng của nhà sản xuất là **tiêu chuẩn kỹ thuật chưa có văn bản gốc** (`CHUA-DOI-CHIEU`); phòng vật tư nhập theo bảng 368 đang dùng. Bộ giả lập có giá trị ghi "giả lập, không dùng làm tham chiếu".

## 4. Quy tắc

### 4.1 Cấp song song
1. **Đi tiếp**: phiên đang chờ cấp song song k; cấp k xong khi **mọi nhánh** xong; mỗi nhánh xong theo `cach` của nhánh (`MOT_NGUOI` — một người duyệt; `TAT_CA` — đủ mọi người theo cách tính hiện có của M14 ghi chú 9.1 điểm 3). Các nhánh duyệt **theo bất kỳ thứ tự nào**, không chờ nhau. Cấp k xong thì sang cấp k+1 (thường hoặc song song); hết cấp thì phiên `DA_DUYET`.
2. **Trả lại**: một người của một nhánh trả lại (bắt buộc ý kiến) → **cả phiên `TRA_LAI` ngay**; các nhánh khác chưa quyết định không quyết định được nữa (API trả lỗi "Hồ sơ đã bị trả lại ở nhánh …"); bước đã duyệt của nhánh khác giữ trong lịch sử. Trình lại = lần trình mới (`round + 1`), chọn lại bậc, **làm lại từ cấp 1 mọi nhánh** (như M14 hiện nay).
3. **Việc kiểm**: người duyệt nhánh có việc kiểm phải ghi kết quả từng mục bắt buộc (`DAT` hoặc `KHONG_AP_DUNG` kèm ghi chú) mới được **duyệt**; có mục `KHONG_DAT` thì **chỉ được trả lại** (nút duyệt khóa, máy chủ cũng chặn). Mục không bắt buộc có thể để trống. Trả lại không bắt buộc ghi đủ việc kiểm. Kết quả kiểm lưu vào `checklistResult` của bước.
4. **Tách nhiệm vụ** (giữ nguyên, áp thêm cho nhánh): người lập, người trình không duyệt nhánh nào; **một người không duyệt hai nhánh của cùng cấp**, cũng không duyệt một nhánh và một cấp khác của cùng phiên (kể cả khi duyệt thay theo ủy quyền). Người có vai trò thuộc hai nhánh: được chọn nhánh khi duyệt (API nhận `nhanh`; chỉ thuộc một nhánh thì tự chọn).
5. **Ủy quyền**: dùng ủy quyền M14 như cấp thường; bước ghi "duyệt thay cho …" và mã nhánh.
6. **Nhắc** `CHO_DUYET`: tính **theo từng nhánh** chưa xong, từ lúc cấp song song bắt đầu chờ; khóa nhắc theo phiên + cấp + nhánh; không nhắc nhánh đã xong. **Không bao giờ tự duyệt hoặc tự chuyển** khi quá hạn.
7. **Chờ tôi duyệt**: một chứng từ hiện với người thuộc nhánh chưa xong; dòng ghi "Cấp k/n — nhánh <tên> (song song, còn x/y nhánh)".
8. **Kiểm bảng hạn mức** (`approval-calc.ts` phần kiểm bảng): cấp song song cần ít nhất 2 nhánh; mỗi nhánh ít nhất một vai trò (hoặc `nguoiDuyet` khác `VAI_TRO`); việc kiểm ≤ 20 mục mỗi nhánh; mã nhánh, mã việc kiểm không trùng. Xem trước ("với chứng từ X đồng, dự án Y cần ai duyệt") hiện nhánh và người có thể duyệt từng nhánh; nhánh không có ai duyệt được thì cảnh báo (không chặn, như M14).
9. **Truy vết**: khung Luồng duyệt hiện mỗi cấp song song thành các cột nhánh: ai duyệt, lúc nào, thay cho ai, kết quả việc kiểm (bấm xem chi tiết), nhánh nào trả lại.
10. **Tương thích**: bảng hạn mức, phiên duyệt cũ không có `branches`/`branchCode` chạy đúng như cũ; mọi kiểm thử M14, M4, M9-3, M9-4, M11, M12, M20 về duyệt vẫn đạt.

### 4.2 Khu vực và phạm vi dữ liệu
1. **Mở rộng phạm vi khi đăng nhập**: lớp nạp `UserContext` (auth guard) đổi mỗi `RoleAssignment` có `orgUnitId` thành các `RoleScope { role, projectId }` cho **mọi dự án** có `regionUnitId` hoặc `teamUnitId` là đơn vị đó hoặc đơn vị con (đơn vị còn hiệu lực hôm nay). Hàm `projectsWith`, `can`, lớp lọc phạm vi không phải đổi. Dự án mới gắn vào khu vực có hiệu lực ở yêu cầu tiếp theo.
2. **Người duyệt theo khu vực**: hàm tìm người duyệt được (`approval-people.ts` và chỗ tìm người có vai trò ở dự án của phiên) tính cả gán theo khu vực/đội của dự án. Phạm vi cấp `THEO_DU_AN` nhận người gán ở dự án, ở khu vực/đội chứa dự án, hoặc toàn công ty; `TOAN_CONG_TY` chỉ nhận gán toàn công ty (giữ nguyên).
3. **Gán sai loại**: gán vai trò theo đơn vị không phải `KHU_VUC`/`DOI_THI_CONG` → lỗi "Chỉ gán vai trò theo khu vực hoặc đội thi công". Vai trò tài khoản ngoài không gán theo khu vực.
4. **Dự án chưa gắn khu vực**: người gán theo khu vực không thấy dự án đó; trang Quản trị → Tổ chức hiện danh sách "dự án chưa gắn khu vực" để quản trị gắn.
5. **Đổi khu vực của dự án**: phiên duyệt đang dở giữ nguyên bản chụp cấp; người duyệt được tính tại lúc quyết định (như M14 hiện nay) — có thể đổi; màn hình ghi rõ khi khu vực đổi sau lúc trình.
6. **Bộ lọc khu vực**: danh sách Dự án, Tổng quan lãnh đạo, Chờ tôi duyệt, các báo cáo M25 có tham số dự án thêm bộ lọc "Khu vực" và "Đội" (chỉ lọc trong phạm vi người xem đã có, không cấp thêm quyền).
7. **Quyền mặc định của vai trò mới** (khai trong `permissions.ts`; luồng A ghi danh sách đầy đủ trong ghi chú lập trình): `PHO_GIAM_DOC_KHU_VUC` = quyền của `GIAM_DOC_DU_AN`; `PHO_GIAM_DOC_THUONG_TRUC` = quyền của `GIAM_DOC_DU_AN` cộng các quyền xem toàn công ty của `BAN_GIAM_DOC` **trừ** `HAN_MUC_DUYET`, `UY_QUYEN_QUAN_LY`, `KY_QUAN_TRI_MO`; `BAN_DIEU_HANH_KV` = quyền xem dự án, nhật ký, nghiệm thu, kho (không giá), đơn mua, kỳ thanh toán, tiến độ, sản lượng, cộng `VAT_TU_DE_XUAT_DUYET`, `UY_QUYEN_LAP`, `GIAO_VIEC`; `PHONG_TONG_HOP` = hợp của `PHONG_HOP_DONG` và `PHONG_VAT_TU`. Quyền chỉ cho biết **ai được mở, làm việc gì**; **ai duyệt chứng từ cụ thể** do bảng hạn mức quyết định (nguyên tắc M14).

### 4.3 Bộ cấu hình mẫu 368
1. **Xem trước** (`POST /cau-hinh-mau/:ma/xem-truoc`): trả danh sách việc sẽ làm theo từng phần — đơn vị sẽ tạo / đã có (theo mã), bảng hạn mức nháp sẽ tạo (loại chứng từ, phiên bản kế tiếp, các bậc, cấp, nhánh), cấu hình sẽ ghi (giá trị cũ → mới), vật tư sẽ tạo / đã có. Không ghi gì.
2. **Nạp** (`POST /cau-hinh-mau/:ma/nap`, chọn phần nào nạp): trong một giao dịch; **không ghi đè** dữ liệu đã có — đơn vị, vật tư trùng mã thì bỏ qua (`BO_QUA_DA_CO`); cấu hình `AppSetting` đã có giá trị khác mặc định thì hỏi lại (tham số `ghiDe: true` mới ghi, ghi `AuditLog` giá trị cũ); bảng hạn mức luôn tạo **phiên bản mới trạng thái `NHAP`** (không bao giờ tự `HIEU_LUC`) — người có `HAN_MUC_CAU_HINH` xem, sửa, trình; người có `HAN_MUC_DUYET` (khác người nạp) duyệt như mọi bảng M14. Ghi `ConfigTemplateLoad`. Nạp lại lần hai tạo thêm phiên bản nháp mới (không trùng), có cảnh báo "đã nạp lúc …".
3. **Luồng duyệt trong mẫu 368** (theo `docs/66` mục 2–6; tiền là số nguyên đồng; "dưới X" ghi `den = X − 1` vì điều kiện `SO_TIEN` của M14 tính cả hai đầu; số tiền so **sau thuế** theo khai báo hiện có của loại chứng từ — mục 9 hỏi 368 trước hay sau thuế). Ký hiệu: `Đội` = `CHI_HUY_TRUONG` theo dự án; `BĐH` = `BAN_DIEU_HANH_KV` theo dự án (gán theo khu vực); `PTH` = `PHONG_TONG_HOP` toàn công ty; `PGĐ KV` = `PHO_GIAM_DOC_KHU_VUC` theo dự án; `PTC` = `KE_TOAN_TRUONG`, `KE_TOAN` toàn công ty; `PGĐ TT` = `PHO_GIAM_DOC_THUONG_TRUC` toàn công ty; `[A ∥ B]` = cấp song song; mọi cấp, nhánh `MOT_NGUOI`, nhắc sau 24 giờ.

| Loại chứng từ | Quy trình 368 | Bậc và cấp trong mẫu |
|---|---|---|
| `DON_MUA` | QC-02, QC-07 | Bậc 1 (`SO_TIEN` đến 9.999.999): Đội. Bậc 2 (đến 19.999.999): BĐH. Bậc 3 (còn lại): BĐH → PTH (việc kiểm: nội dung hợp đồng, đơn giá, khối lượng, giá trị) → [PGĐ KV ∥ PTC (việc kiểm: tạm ứng `TAM_UNG_HOP_DONG`, hồ sơ thanh toán)] → PGĐ TT. |
| `DE_XUAT_VAT_TU` | QC-07 (đội đề nghị) | Một bậc: BĐH (kiểm nhu cầu). Đề xuất chưa có giá nên không xét hạn mức tiền — mục 9. |
| `DE_NGHI_CHI` | QC-02 | Bậc 1 (đến 4.999.999): Đội. Bậc 2 (còn lại): BĐH → PTH → [PGĐ KV ∥ PTC] → PGĐ TT (**phiên tự động đặt bậc 2** theo cùng khuôn QC-02, chờ 368 xác nhận). Loại này đã dành sẵn ở M14, chưa có phân hệ dùng — bảng nạp sẵn, dùng khi có. |
| `HOA_DON_NCC_TRA` | QC-03 | Một bậc: BĐH → PTH → [PGĐ KV ∥ PTC (việc kiểm: công nợ `CONG_NO_NCC`, hồ sơ tài chính phù hợp, nội dung hóa đơn `HOA_DON`)] → PGĐ TT. |
| `KY_THANH_TOAN` | QC-04 (nhận thầu) | Bậc 1 (`CHIEU_HOP_DONG` = `NHAN_THAU`): [BĐH ∥ PTH (kiểm tra, phê duyệt)] → [PGĐ KV (kiểm tra, phê duyệt, ký hồ sơ) ∥ PTC (việc kiểm: giá trị, nội dung hóa đơn, giá trị trừ tạm ứng `TAM_UNG_HOP_DONG`, thuế vãng lai `THUE_VANG_LAI`, xuất hóa đơn)]. Không có bước PGĐ TT. |
| `KY_THANH_TOAN` | QC-05 (giao thầu, tổ đội) | Bậc 2 (còn lại): BĐH (kiểm khối lượng) → PTH (việc kiểm: hợp đồng, đơn giá giao khoán, khối lượng, bảng giá trị hoàn thành, giá trị hoàn ứng; `HO_SO_THANH_TOAN`) → [PGĐ KV (hợp đồng, khối lượng, giá trị hoàn thành, đề nghị thanh toán) ∥ PTC (giá trị tạm ứng, hồ sơ thanh toán)] → PGĐ TT. |

   Các loại chứng từ khác không có trong mẫu thì giữ bảng đang dùng. Bước "lập" của Đội (lập hồ sơ, nhận vật tư, nghiệm thu khối lượng tổ đội) là người lập, không phải cấp duyệt. Nội dung việc kiểm là cách gọi trong quy trình 368, không phải biểu mẫu nhà nước.
4. **Tách nhiệm vụ với bậc "Đội tự quyết"**: nếu chính chỉ huy trưởng lập chứng từ bậc 1 thì cấp "Đội" không còn ai duyệt (người lập không tự duyệt — luôn bật, M14). Xem trước và lúc trình hiện cảnh báo sẵn có "cấp không có ai duyệt được"; mẫu **không** nới tách nhiệm vụ. 368 chọn: người lập là thủ kho/kỹ thuật, hoặc thêm `DOI_TRUONG` vào cấp Đội (mục 9).
5. **Mã công trình**: khi lập, sửa mã dự án, nếu `maCongTrinh.mauRegex` có giá trị mà mã không khớp → `batBuoc=false`: cảnh báo vàng "Mã không theo quy ước: <moTa>, ví dụ <viDu>", vẫn lưu; `batBuoc=true`: lỗi 400 cùng câu. Mã cũ không khớp không bị sửa; trang Quản trị liệt kê mã chưa theo quy ước. `mauRegex` kiểm hợp lệ khi lưu cấu hình (biểu thức sai → lỗi, không lưu); giới hạn độ dài 200 ký tự để tránh biểu thức quá nặng.

### 4.4 Thuế vãng lai (PL-80, `CHUA-DOI-CHIEU`)
1. **Khi nào cảnh báo**: dự án có `provinceCode` và `congTy.tinhTruSo` đều có giá trị và **khác nhau** (so theo danh mục tỉnh có hiệu lực tại ngày chứng từ) → quy tắc `PL-80-THUE-VANG-LAI` trả `CANH_BAO` ở: (a) trình kỳ thanh toán hợp đồng **nhận thầu** (M4); (b) lập nghĩa vụ hóa đơn và hóa đơn ra (M5); (c) việc kiểm `THUE_VANG_LAI` của nhánh PTC hiện kết quả này. Câu cảnh báo: "Công trình ở <tỉnh>, khác tỉnh trụ sở <tỉnh>: kiểm tra nghĩa vụ kê khai, nộp thuế vãng lai trước khi xuất hóa đơn (PL-80, chưa đối chiếu văn bản gốc)."
2. **Thiếu dữ liệu**: dự án chưa có tỉnh, hoặc chưa đặt tỉnh trụ sở → cảnh báo xám "Chưa xác định được tỉnh của công trình / tỉnh trụ sở — không kiểm được thuế vãng lai". Không chặn.
3. **Không bao giờ chặn, không tự tính**: không có tỷ lệ, không có số tiền thuế, không sinh bút toán; quy tắc chỉ được `PHAP_CHE_XAC_NHAN` qua API như mọi quy tắc, và kể cả khi đó vẫn **không bật `CHAN`** trong việc này. Liên danh: cảnh báo theo phần của 368 nếu 368 là bên xuất hóa đơn — chỉ hiện, không phân tích.
4. Tạo Issue xin văn bản gốc (Luật Quản lý thuế và văn bản hướng dẫn về khai thuế đối với hoạt động xây dựng ngoại tỉnh; văn bản sắp xếp đơn vị hành chính cấp tỉnh) — Issue #43.

### 4.5 Bốn báo cáo theo bố cục (mỗi số lấy từ đúng hàm gốc, như M25 mục B.4)
Chung: tham số `nam` (bắt buộc), `denNgay` (mặc định hôm nay, không quá 31/12 của năm), bộ lọc khu vực/đội; chỉ dự án người chạy được xem; cột tiền che theo quyền của phân hệ gốc (sản lượng `SAN_LUONG_XEM`, doanh thu – thanh toán `DONG_TIEN_XEM`, giá kho `KHO_XEM_GIA`); liên danh chỉ lấy phần của 368 theo hàm sẵn có (M5, M21); mỗi ô số có liên kết nguồn (M25 mục B.5). Ranh giới năm theo **ngày Việt Nam** của chứng từ.

1. **Tổng hợp sản xuất kinh doanh năm** (`TONG_HOP_SXKD_NAM`) — mỗi dòng một dự án (gộp các hợp đồng nhận thầu của dự án): mã công trình, tên, chủ đầu tư, ngày bắt đầu, ngày kết thúc (ngày hợp đồng hiện hành M1/M11), giá trị xây lắp hợp đồng (giá phiên bản hiệu lực tại `denNgay`); **sản lượng** (hàm M21-3, thước đo theo cấu hình `sanLuong` của M21): đến hết năm trước, lũy kế năm đến `denNgay`, tích lũy công trình; **doanh thu nghiệm thu với chủ đầu tư**: tổng giá trị kỳ thanh toán nhận thầu đã được chấp nhận (`DUOC_CHAP_NHAN`, `DA_CHOT`; giá trị gồm thuế theo số đã chụp; xếp năm theo ngày cuối kỳ) — đến hết năm trước, trong năm, tích lũy; **tạm ứng**: dư ứng đầu kỳ (đã nhận đến hết năm trước − đã hoàn đến hết năm trước), hoàn ứng trong kỳ (`AdvanceRecovery` trong năm), còn lại; giá trị còn lại chưa thi công = giá hợp đồng − sản lượng tích lũy; **dở dang** = sản lượng tích lũy − doanh thu tích lũy (không âm thì hiện số, âm thì hiện số âm và tô vàng "doanh thu vượt sản lượng"); **nợ trên phiếu giá** = doanh thu tích lũy − tiền đã thu phân bổ vào các kỳ đó (M5 `CashAllocation`); **khấu trừ khác** = tổng khoản khấu trừ khác của các kỳ (`PaymentDeduction` loại khác thu hồi tạm ứng, giữ lại); cột tỷ lệ theo cấu hình `cotTyLe`; ghi chú (trống). Nhóm dòng mặc định theo giai đoạn dự án (`THI_CONG` = "Các công trình đang thi công", còn lại "Công trình khác"), mỗi nhóm có dòng tổng, cuối có tổng cộng. Định nghĩa dở dang, nợ trên phiếu giá, doanh thu là **phiên tự động đặt** — mục 9.
2. **Thanh toán và tạm ứng – hoàn ứng theo tháng** (`THANH_TOAN_TAM_UNG_THANG`) — phần A mỗi dòng một dự án: thanh toán lũy kế hết năm trước, **thanh toán tháng 1…12** (tiền thu M5 của hợp đồng nhận thầu theo ngày thu, gồm cả tiền tạm ứng; tháng sau `denNgay` để trống), lũy kế năm, tích lũy công trình; phần B: tổng tạm ứng theo hợp đồng (`Advance.agreedAmount`), đã trừ đến hết năm trước, **hoàn ứng tháng 1…12** (`AdvanceRecovery.date`), lũy kế hoàn ứng, còn lại. Không cộng tiền tạm ứng hai lần (chỉ lấy `CashEntry` thu, không cộng thêm `AdvanceDisbursement`).
3. **Kế hoạch sản xuất kinh doanh năm** (`KE_HOACH_SXKD_NAM`) — nhóm I: dự án có kế hoạch sản lượng `nam` đã duyệt (phiên bản hiệu lực M21) hoặc đang thi công: giá trị hợp đồng; sản lượng (thực hiện đến hết năm trước, còn lại chưa thi công đầu năm, kế hoạch thi công năm = tổng `amount` các tháng, lũy kế thực hiện năm đến `denNgay`, còn lại so kế hoạch); doanh thu (thực hiện đến hết năm trước, dở dang đầu năm, kế hoạch nghiệm thu năm = tổng `plannedAcceptanceAmount`, lũy kế, còn lại). Nhóm II "Công trình dự kiến thực hiện trong năm": dự án mới có kế hoạch năm nhưng chưa có thực hiện, và **gói thầu dự kiến trúng** (cơ hội có trạng thái trong `trangThaiCoHoiDuKien`, `planYear = nam`; giá trị = giá trúng nếu có, không thì giá gói thầu; kế hoạch lấy hai trường mới của cơ hội; cột thực hiện để trống). Khối ký theo bố cục (mẫu 368: Phòng Tổng hợp lập, Giám đốc duyệt) — chỉ là dòng chữ trong tệp, không phải chữ ký số.
4. **Tồn kho vật tư kỹ thuật theo công trình** (`TON_KHO_VAT_TU_CONG_TRINH`) — tham số `denNgay`, dự án (một hoặc tất cả được xem); mỗi nhóm dòng một công trình (gộp các kho công trình của dự án), mỗi dòng một vật tư thuộc `nhomVatTuKyThuat` (cấu hình trống = mọi vật tư): mã, tên, đơn vị, khối lượng tồn (sổ kho M9 tại `denNgay`), đơn giá bình quân, thành tiền (`KHO_XEM_GIA`); vật tư có đơn trọng thêm cột **mét dài quy đổi** (khối lượng ÷ đơn trọng, làm tròn hiển thị 2 chữ số, chỉ để xem), **đơn trọng**, **khối lượng tấn** (khi đơn vị chính là kg). Tổng mỗi công trình và tổng chung chỉ cộng **thành tiền**; khối lượng chỉ cộng trong cùng đơn vị (dòng tổng "thép (tấn)" cộng các dòng thép).

### 4.6 Bộ ghi Excel theo bố cục
1. Dùng ExcelJS như `writeTableXlsx`; thêm hàm `writeLayoutXlsx(result, boCuc)` trong `reports/report-layout-excel.ts`. Dòng đầu vẫn ghi tham số, người chạy, thời điểm, câu "Số liệu quản trị, không phải báo cáo theo mẫu nhà nước" (M25).
2. **Tiền ghi dạng số** (không phải chuỗi như `writeTableXlsx`) để công thức cộng được; mọi số nguyên đồng có trị tuyệt đối ≤ 9.007.199.254.740.991 ghi chính xác; vượt thì ghi chuỗi và báo lỗi xuất (không lặng lẽ làm tròn). Định dạng số `#,##0`; khối lượng `#,##0.0000` (hoặc theo đơn vị); phần vạn đổi ra phần trăm 2 chữ số khi ghi.
3. **Dòng tổng là công thức `SUM` có giá trị sẵn**: mỗi dòng tổng nhóm là `SUM` trên đúng dải dòng chi tiết của nhóm; dòng tổng cộng là tổng các ô tổng nhóm (không cộng chồng); ExcelJS ghi `{ formula, result }` với `result` = tổng do máy chủ tính bằng `bigint`. Không có công thức tham chiếu ra ngoài trang, không tham chiếu trang khác, không dùng `INDIRECT`, `OFFSET`.
4. **Không ô lỗi**: trước khi trả tệp, đọc lại sổ bằng ExcelJS và kiểm: không ô nào có giá trị lỗi (`#REF!`, `#VALUE!`, `#DIV/0!`, `#N/A`, `#NAME?`), mọi công thức chỉ dẫn tới ô trong trang và trong vùng dữ liệu, `result` của dòng tổng bằng tổng máy chủ. Sai → lỗi 500 có mã, ghi nhật ký, không trả tệp hỏng. Tỷ lệ chia cho 0 ghi ô trống, không ghi công thức chia.
5. Tiêu đề nhiều tầng dùng gộp ô; cột bị che theo quyền **bị loại khỏi bố cục** và các nhóm tiêu đề co lại theo (không để cột trống mang tiêu đề tiền); nhóm tiêu đề mất hết cột thì bỏ. Chiều rộng cột, cố định dòng tiêu đề, khổ in ngang A3 — giá trị mặc định trong mã, không cần cấu hình.
6. Báo cáo có tiền: nhóm nhạy cảm, ghi nhật ký truy cập trước khi trả tệp (M25 mục B.5, M8-2).

### 4.7 Thép quy đổi
1. **Nhập theo mét dài**: dòng phiếu của vật tư có đơn trọng cho nhập `inputLengthM` thay cho số lượng. Máy chủ tính: kg = mét × đơn trọng; nếu đơn vị chính là tấn thì tấn = kg ÷ 1.000. **Làm tròn một lần ở cuối**, nửa lên, 4 chữ số thập phân (thang `QUANTITY_SCALE` của khối lượng), phép tính trên số nguyên đã nhân thang — không dùng số thực. Ghi `quantity` (đơn vị chính) và chụp `unitWeightUsed`.
2. **Thành tiền** = khối lượng đơn vị chính × đơn giá (đồng/kg hoặc đồng/tấn), làm tròn **một lần** đến đồng, nửa lên (`roundMoney`, cùng quy tắc kho M9 — kho không gắn một hợp đồng nên dùng quy tắc mặc định). Giá xuất kho vẫn bình quân gia quyền theo kho, không đổi.
3. **Đổi đơn trọng** của vật tư không đổi phiếu cũ (đã chụp); đổi được bất cứ lúc nào bởi người có quyền danh mục, ghi `AuditLog` giá trị cũ – mới. Vật tư đã có phiếu thì **không đổi đơn vị chính** (giữ quy tắc M9 hiện có nếu có; nếu chưa có thì thêm).
4. **Kiểm**: đơn trọng > 0, ≤ 100 kg/m; đường kính 1–100 mm; có đơn trọng mà đơn vị chính không phải kg/tấn → lỗi "Vật tư có đơn trọng phải dùng đơn vị kg hoặc tấn".
5. Báo cáo, màn hình hiện mét dài quy đổi ngược (khối lượng ÷ đơn trọng) chỉ để xem; sổ kho vẫn theo đơn vị chính.

### 4.8 Pháp lý
- Đề xuất **PL-80** (thêm vào bảng đề xuất `docs/10`): "Khai, nộp thuế đối với hoạt động xây dựng ở địa bàn cấp tỉnh khác nơi đóng trụ sở (thuế vãng lai ngoại tỉnh): đối tượng, tỷ lệ, thời điểm, nơi khai; xác định 'khác tỉnh' theo đơn vị hành chính hiện hành" — căn cứ: Luật Quản lý thuế và văn bản hướng dẫn hiện hành; văn bản sắp xếp đơn vị hành chính cấp tỉnh — **chưa xác định điều khoản**, `CHUA-DOI-CHIEU`, Issue #43. Phần mềm chỉ cảnh báo.
- Ủy quyền duyệt trong phần mềm vẫn là ủy quyền nội bộ, không thay giấy ủy quyền pháp lý (PL-49, như M14). Khối ký trong Excel là dòng chữ, không phải chữ ký số (PL-16 làm riêng).
- Đơn trọng thép theo tiêu chuẩn kỹ thuật: chưa có văn bản gốc, `CHUA-DOI-CHIEU`, không phải yêu cầu pháp lý nên không có mã PL; số do 368 nhập.

## 5. Quyền và vai trò
| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `CAU_HINH_MAU_NAP` (mới) | Xem trước, nạp bộ cấu hình mẫu — cần vai trò toàn công ty | Quản trị |
| `HAN_MUC_CAU_HINH`, `HAN_MUC_DUYET` (có) | Sửa, trình, duyệt bảng hạn mức nháp do mẫu tạo (người nạp không tự duyệt bảng) | như M14 |
| `TO_CHUC_SUA` (mới, hoặc quyền sửa đơn vị đang dùng ở `org-units.controller.ts` nếu đã có — luồng A dùng lại) | Sửa cây tổ chức, gắn dự án vào khu vực/đội, gán vai trò theo khu vực | Quản trị |
| `TINH_DU_AN_SUA` (mới) | Đặt tỉnh của dự án | Quản trị, Phòng hợp đồng, Phòng tổng hợp |
| `BAO_CAO_GIA_TRI_NHAP` (mới) | Nhập cột tỷ lệ nhập tay của báo cáo tổng hợp (`ProjectReportValue`) | Phòng tổng hợp, Kế toán trưởng |
| quyền danh mục vật tư hiện có | Đường kính, đơn trọng | Phòng vật tư (như M9) |
| quyền sửa cơ hội dự thầu hiện có | Kế hoạch năm của gói dự kiến trúng | Phòng kế hoạch (như M17) |
Bốn vai trò mới: mục 3.2, quyền mặc định mục 4.2 điểm 7. Tài khoản ngoài không gọi được API cấu hình mẫu, tổ chức, bốn báo cáo mới.

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **Khung Luồng duyệt** (thành phần dùng chung M14-3): cấp song song hiện thành một hàng các thẻ nhánh cạnh nhau (điện thoại: xếp dọc, có nhãn "song song"); mỗi thẻ: tên nhánh, vai trò, `StatusBadge` (chờ / đã duyệt / trả lại), người, thời điểm, "thay cho …", nút "Xem việc kiểm". Nhánh trả lại tô đỏ, ý kiến hiện ngay dưới.
2. **Hộp duyệt theo nhánh**: khi người dùng bấm Duyệt/Trả lại ở trang chứng từ gốc mà cấp hiện tại là song song → `Dialog` có chọn nhánh (nếu thuộc nhiều nhánh), danh sách việc kiểm dạng thẻ (`CheckInput` ba lựa chọn Đạt / Không đạt / Không áp dụng, ô ghi chú; mục có `lienKet` hiện khối số liệu đọc sẵn, ví dụ "Dư tạm ứng: … đồng" theo quyền xem tiền), nút Duyệt chỉ bật khi đủ mục bắt buộc và không có "Không đạt"; Trả lại bắt buộc ý kiến.
3. **Cấu hình hạn mức** (M14-3b): soạn cấp chọn kiểu "Thường" hoặc "Song song"; song song có bảng nhánh (thêm, xóa, đổi thứ tự) và bảng việc kiểm của nhánh; điều kiện bậc thêm "Chiều hợp đồng", "Khu vực"; xem trước hiện nhánh và người duyệt được từng nhánh.
4. **Chờ tôi duyệt**: dòng ghi nhánh và "còn x/y nhánh"; bộ lọc Khu vực.
5. **Quản trị → Tổ chức**: cây đơn vị (thêm loại Khu vực, Đội thi công, biểu tượng khác nhau), chọn đơn vị → danh sách dự án của đơn vị, gán dự án; khối "Dự án chưa gắn khu vực"; thẻ "Vai trò theo khu vực" (gán, gỡ vai trò cho người theo khu vực/đội, có xem trước "người này sẽ thấy N dự án").
6. **Form dự án** (M8-1/M26): thêm Khu vực, Đội (đội lọc theo khu vực), Tỉnh (từ danh mục tỉnh có hiệu lực); ô mã dự án hiện cảnh báo vàng khi không theo quy ước. Danh sách Dự án, Tổng quan: bộ lọc Khu vực, Đội.
7. **Quản trị → Cấu hình mẫu**: danh sách mẫu có sẵn (hiện có một: "368 — theo tài liệu gửi 03/12/2026"), dòng nguồn và câu "Nạp xong là bản nháp — bảng hạn mức cần trình và duyệt mới có hiệu lực"; chọn phần; nút "Xem trước" → bảng khác biệt theo phần (tạo mới / đã có, bỏ qua / sẽ ghi đè — ô chọn ghi đè); nút "Nạp"; kết quả có liên kết tới từng bảng hạn mức nháp vừa tạo; lịch sử nạp.
8. **Quản trị → Công ty**: tỉnh trụ sở; **Quản trị → Danh mục tỉnh** (bảng, hiệu lực, nhập từ Excel, dòng "Danh mục theo văn bản gốc — chưa đối chiếu"); **Quản trị → Mã công trình** (mẫu, mô tả, ví dụ, bắt buộc hay chỉ cảnh báo; ô thử mã).
9. **Cảnh báo thuế vãng lai**: khối `Notice` vàng ở trang kỳ thanh toán nhận thầu (khi trình và khi xem), trang lập nghĩa vụ hóa đơn/hóa đơn ra; xám khi thiếu tỉnh.
10. **Báo cáo** (M25-5): nhóm "Báo cáo theo mẫu công ty" với bốn báo cáo; bảng trên màn hình có tiêu đề nhiều tầng như Excel (máy tính), điện thoại hiện thẻ theo dự án và khuyên xem trên máy tính; nút "Xuất Excel theo mẫu"; ở báo cáo tổng hợp, người có `BAO_CAO_GIA_TRI_NHAP` sửa trực tiếp ô cột tỷ lệ nhập tay. **Quản trị → Bố cục báo cáo**: chọn báo cáo, sửa tiêu đề, thứ tự, ẩn cột, nhãn, nhóm tiêu đề, khối ký; xem trước bằng số liệu giả lập.
11. **Kế hoạch sản lượng** (M21): thêm cột "Kế hoạch nghiệm thu" theo tháng ở dòng chung dự án. **Cơ hội dự thầu** (M17): khối "Kế hoạch năm" (năm, sản lượng, nghiệm thu) khi trạng thái thuộc danh sách dự kiến trúng.
12. **Danh mục vật tư** (M9-5): cột Đường kính, Đơn trọng (kg/m), dòng nhắc "đơn trọng theo bảng công ty dùng — phần mềm không có giá trị mặc định"; **phiếu kho**: vật tư có đơn trọng hiện công tắc "Nhập theo mét dài", nhập mét thì hiện ngay "= … kg (… tấn), đơn trọng …" trước khi lưu.

## 7. Kiểm thử bắt buộc
1. **Song song đi tiếp**: cấp 2 có nhánh A, B: A duyệt → phiên vẫn chờ cấp 2; B duyệt → sang cấp 3; thứ tự B rồi A cho cùng kết quả.
2. **Song song trả lại**: A duyệt, B trả lại → phiên `TRA_LAI`, chứng từ gốc về trạng thái trả lại, A không còn quyết định được; trình lại → `round + 1`, bắt đầu từ cấp 1, cấp 2 cần cả A và B duyệt lại.
3. **Việc kiểm**: thiếu mục bắt buộc → không duyệt được (API 400); có mục "Không đạt" → chỉ trả lại được; `checklistResult` lưu đúng; mục không bắt buộc để trống vẫn duyệt được.
4. **Tách nhiệm vụ nhánh**: người lập có vai trò nhánh A không duyệt được; một người có vai trò cả A và B duyệt A rồi không duyệt được B; người đã duyệt cấp 1 không duyệt nhánh nào ở cấp 2; duyệt thay theo ủy quyền tính như chính người ủy quyền.
5. **Nhắc theo nhánh**: quá giờ, chỉ người của nhánh chưa xong nhận nhắc `CHO_DUYET`, không nhắc trùng cùng mốc, không tự duyệt.
6. **Tương thích**: toàn bộ kiểm thử cũ về duyệt (M14, M4, M9-3, M9-4, M11, M12, M20) đạt không sửa.
7. **Khu vực**: người gán `BAN_DIEU_HANH_KV` theo khu vực Bắc thấy mọi dự án gắn khu vực Bắc (và đội thuộc khu vực Bắc), không thấy dự án khu vực Nam hay dự án chưa gắn khu vực; gắn thêm một dự án vào khu vực Bắc thì yêu cầu kế tiếp thấy; cấp duyệt `THEO_DU_AN` vai trò `PHO_GIAM_DOC_KHU_VUC` nhận đúng PGĐ của khu vực dự án, không nhận PGĐ khu vực khác.
8. **Điều kiện bậc**: `CHIEU_HOP_DONG` chọn đúng bậc cho kỳ nhận thầu và giao thầu; `DON_VI` đúng với đơn vị cha; `KHU_VUC` đúng.
9. **Cấu hình mẫu**: xem trước không ghi gì; nạp tạo bảng hạn mức `NHAP` (không `HIEU_LUC`), đơn vị trùng mã bỏ qua, cấu hình đã có không ghi đè khi không chọn ghi đè; người nạp không duyệt được bảng mình nạp; nạp lần hai tạo phiên bản nháp mới; sau khi duyệt bảng mẫu QC-02: đơn mua 9.999.999 đồng → bậc Đội, 10.000.000 → bậc BĐH, 20.000.000 → bậc 3 có cấp song song PGĐ KV ∥ PTC.
10. **Không viết cứng**: công ty chưa nạp mẫu chạy đúng như hiện nay (không có vai trò mới nào trong bảng mặc định); tìm trong mã nguồn (`app/server/src`) không có số 10.000.000, 20.000.000, 5.000.000 gắn với hạn mức duyệt (bài kiểm thử quét chuỗi).
11. **Mã công trình**: chỉ cảnh báo thì lưu được kèm cảnh báo; bắt buộc thì 400; biểu thức sai không lưu được cấu hình.
12. **Thuế vãng lai**: dự án khác tỉnh trụ sở → cảnh báo `PL-80-THUE-VANG-LAI` khi trình kỳ nhận thầu và lập hóa đơn ra; cùng tỉnh → không cảnh báo; thiếu tỉnh → cảnh báo xám; kỳ giao thầu → không cảnh báo; không có chỗ nào chặn; quy tắc không thể ở `CHAN` (CSDL và hàm thuần như PL-50).
13. **Báo cáo đúng số**: trên bộ giả lập, tổng sản lượng của `TONG_HOP_SXKD_NAM` bằng hàm M21-3; doanh thu bằng tổng kỳ được chấp nhận; hoàn ứng tháng của `THANH_TOAN_TAM_UNG_THANG` cộng 12 tháng bằng tổng `AdvanceRecovery` trong năm; thanh toán tháng bằng tổng thu M5; kế hoạch năm bằng tổng dòng kế hoạch hiệu lực; tồn kho bằng sổ kho tại `denNgay`; tiền tạm ứng không bị cộng hai lần.
14. **Excel không lỗi**: tệp xuất của cả bốn báo cáo đọc lại bằng ExcelJS: không ô lỗi; mọi `SUM` đúng dải dòng chi tiết của nhóm; `result` dòng tổng bằng tổng `bigint` của máy chủ; tiền là ô số; giá trị lớn (ví dụ 900.000.000.000.000 đồng) ghi đúng từng đồng; nhóm rỗng không sinh `SUM` sai dải.
15. **Che và bố cục**: người không có `KHO_XEM_GIA` xuất tồn kho không có cột giá, nhóm tiêu đề co lại; người không có `DONG_TIEN_XEM` không có cột doanh thu – thanh toán; mã cột lạ trong bố cục bị loại khi lưu; xuất có tiền ghi nhật ký truy cập.
16. **Thép**: nhập 1.234,5 m thép đơn trọng 0,888 kg/m → 1.096,2360 kg (và 1,0962 tấn nếu đơn vị chính là tấn), làm tròn một lần nửa lên; thành tiền làm tròn đến đồng một lần; đổi đơn trọng sau đó không đổi phiếu cũ; đơn vị chính không phải kg/tấn mà có đơn trọng → lỗi.
17. Tài khoản ngoài không gọi được API cấu hình mẫu, tổ chức, danh mục tỉnh, bốn báo cáo mới.

## 8. Chia việc
Thứ tự gợi ý: M32-1 → M32-2; M32-3 → M32-4; M32-5 cần M32-1, M32-3; M32-6 sau M32-5; M32-7 độc lập; M32-8 trước M32-9…M32-11, M32-14; M32-12 trước M32-14.
- **M32-1** Duyệt song song (máy chủ): `branches`, `branchCode`, `checklistResult`, hàm thuần đi tiếp – trả lại – việc kiểm – tách nhiệm vụ nhánh, nhắc theo nhánh, kiểm bảng, xem trước, Chờ tôi duyệt; sửa câu "chỉ cấp tuần tự" ở `docs/51` M14.2 — kiểm thử 1–6.
- **M32-2** Duyệt song song (màn hình): khung Luồng duyệt có nhánh, hộp duyệt theo nhánh với việc kiểm và số liệu liên kết, soạn cấp song song ở Cấu hình hạn mức, dòng nhánh ở Chờ tôi duyệt.
- **M32-3** Khu vực (máy chủ): `KHU_VUC`, `DOI_THI_CONG`, `Project.regionUnitId/teamUnitId`, `RoleAssignment.orgUnitId`, mở rộng phạm vi lúc nạp `UserContext`, người duyệt theo khu vực, bốn vai trò mới và quyền mặc định, điều kiện `KHU_VUC`, `DON_VI` theo đơn vị cha, bộ lọc khu vực ở API danh sách dự án, tổng quan, Chờ tôi duyệt — kiểm thử 7, 8 (phần khu vực).
- **M32-4** Khu vực (màn hình): Quản trị → Tổ chức (cây, gán dự án, dự án chưa gắn khu vực, vai trò theo khu vực có xem trước), Khu vực – Đội ở form dự án, bộ lọc ở Dự án, Tổng quan, Chờ tôi duyệt.
- **M32-5** Bộ cấu hình mẫu (máy chủ): lược đồ `ConfigTemplate`, tệp `mau-368.json` (mục 3.3, bảng 4.3), `ConfigTemplateLoad`, API xem trước – nạp, điều kiện `CHIEU_HOP_DONG` và `direction` trong giá trị chụp, cấu hình `maCongTrinh` và kiểm mã dự án — kiểm thử 8 (phần chiều hợp đồng), 9, 10, 11.
- **M32-6** Bộ cấu hình mẫu (màn hình): Quản trị → Cấu hình mẫu (chọn phần, xem trước khác biệt, ghi đè, nạp, lịch sử), Quản trị → Mã công trình, cảnh báo mã ở form dự án.
- **M32-7** Thuế vãng lai: danh mục tỉnh có hiệu lực, `Project.provinceCode`, `congTy.tinhTruSo`, quy tắc `PL-80-THUE-VANG-LAI` (CANH_BAO, CHUA_DOI_CHIEU), cảnh báo khi trình kỳ nhận thầu và lập hóa đơn ra, số liệu cho việc kiểm `THUE_VANG_LAI`, trường tỉnh ở form dự án và khối cảnh báo — kiểm thử 12.
- **M32-8** Bộ ghi Excel theo bố cục: `writeLayoutXlsx` (tiền dạng số, tiêu đề nhiều tầng, nhóm dòng, `SUM` có giá trị sẵn, khối ký, kiểm lại không ô lỗi trước khi trả), cấu hình `baoCao.boCuc` có zod, nhóm `MAU_CONG_TY`, `ProjectReportValue` và quyền `BAO_CAO_GIA_TRI_NHAP`; màn hình Quản trị → Bố cục báo cáo — kiểm thử 14 (bằng một báo cáo thử), 15 (phần bố cục).
- **M32-9** Báo cáo tổng hợp sản xuất kinh doanh năm (`TONG_HOP_SXKD_NAM`): truy vấn từ M21-3, M4, M5, tạm ứng; nhóm theo giai đoạn; cột tỷ lệ theo cấu hình; liên kết nguồn; bố cục mẫu 368 — kiểm thử 13, 14, 15 (phần này).
- **M32-10** Báo cáo thanh toán và tạm ứng – hoàn ứng theo tháng (`THANH_TOAN_TAM_UNG_THANG`) — kiểm thử 13, 14 (phần này).
- **M32-11** Kế hoạch sản xuất kinh doanh năm: `OutputPlanLine.plannedAcceptanceAmount` (API và ô nhập ở màn hình kế hoạch M21), ba trường kế hoạch năm của `BidOpportunity` (API và khối nhập ở màn hình cơ hội), cấu hình `trangThaiCoHoiDuKien`, báo cáo `KE_HOACH_SXKD_NAM` hai nhóm và khối ký — kiểm thử 13, 14 (phần này).
- **M32-12** Thép quy đổi (máy chủ): `Material.diameterMm/unitWeightKgPerM`, dòng phiếu `inputLengthM/unitWeightUsed`, tính quy đổi và làm tròn, kiểm đơn vị, chặn đổi đơn vị chính khi đã có phiếu — kiểm thử 16.
- **M32-13** Thép quy đổi (màn hình): cột đường kính, đơn trọng ở danh mục vật tư; công tắc nhập theo mét và dòng quy đổi tức thời ở các phiếu kho; nhập đơn trọng từ Excel danh mục.
- **M32-14** Báo cáo tồn kho vật tư kỹ thuật theo công trình (`TON_KHO_VAT_TU_CONG_TRINH`): nhóm theo công trình, cột thép (mét quy đổi, đơn trọng, tấn), tổng chỉ cộng thành tiền và cùng đơn vị, che giá — kiểm thử 13, 14, 15 (phần này).

Gợi ý làn (luồng B không tự gắn nhãn): M32-1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 14 dính duyệt tiền, phân quyền, pháp lý hoặc số tiền → **Claude**; M32-6, M32-13 chỉ màn hình, máy chủ đã kiểm → có thể Làn C hoặc D.

## 9. Điểm cần 368 xác nhận (câu hỏi gửi 368) — 368 đã trả lời 04/12/2026, xem mục 11
1. **QC-06** còn thiếu: là quy trình gì, gửi bổ sung.
2. **Biểu mẫu từng quy trình**: giấy đề nghị thanh toán; phiếu nhận vật tư; biên bản nghiệm thu khối lượng tổ đội; bảng giá trị hoàn thành; hợp đồng giao khoán mẫu; tờ trình chọn nhà cung cấp (để làm bản in và việc kiểm cho đúng).
3. **Hạn mức của Phó giám đốc và Giám đốc**: chứng từ trên mức nào thì phải lên Giám đốc; PGĐ thường trực có hạn mức trần không. Mẫu hiện không có bước Giám đốc.
4. **Cột phần trăm "BHQT"** trong bảng tổng hợp: ý nghĩa (giữ lại bảo hành? quyết toán? tỷ lệ khác?), lấy từ đâu; hiện để nhập tay.
5. **Số tiền so hạn mức** trước hay sau thuế GTGT; "dưới 10 triệu" là nhỏ hơn hẳn (mẫu đang hiểu vậy) hay "đến 10 triệu".
6. **"Đội tự quyết"**: người duyệt ở đội là ai (đội trưởng, chỉ huy trưởng?), khi chính đội trưởng lập chứng từ thì ai duyệt (phần mềm luôn tách người lập – người duyệt).
7. **Đề nghị chi trên 5 triệu đồng** đi luồng nào (mẫu đang theo khuôn QC-02 đầy đủ); có hạn mức riêng cho BĐH với khoản chi không.
8. **Đề xuất vật tư** (chưa có giá) cần ai duyệt; BĐH có hạn mức duyệt đề xuất không.
9. **Định nghĩa trong báo cáo tổng hợp**: doanh thu là giá trị nghiệm thu được chủ đầu tư chấp nhận gồm thuế (mẫu đang hiểu vậy) hay giá trị hóa đơn; "dở dang" = sản lượng − doanh thu?; "nợ trên phiếu giá" = giá trị đã nghiệm thu chưa thu tiền?; "khấu trừ khác" gồm những khoản nào; năm tính theo ngày nghiệm thu hay ngày phiếu giá.
10. **Sản lượng** lấy theo nhật ký đã xác nhận hay khối lượng nghiệm thu nội bộ (cấu hình M21 đã có, cần 368 chọn).
11. **Quy ước mã công trình** đầy đủ (chữ G + viết tắt gì, độ dài, có năm không); có bắt buộc với công trình mới không.
12. **Công trình liên tỉnh** (cầu, đường qua hai tỉnh): khai thuế vãng lai theo tỉnh nào; tỉnh trụ sở để kiểm.
13. **Phân công khu vực**: mỗi Phó giám đốc khu vực phụ trách khu vực nào; ai là PGĐ thường trực; Phòng Tổng hợp gồm những bộ phận nào (để gán quyền mặc định cho đúng).
14. **Đơn trọng thép** 368 đang dùng theo bảng nào (tiêu chuẩn hay nhà sản xuất); có cần thêm thép hình, thép tấm không.
15. **Nhóm vật tư kỹ thuật** đưa vào báo cáo tồn kho (danh sách trong `docs/66` mục 7 đã đủ chưa).

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/51` M14.2: bỏ "chỉ cấp tuần tự", thêm "cấp song song nhiều nhánh nhập lại (docs/67)"; M14.3 thêm `branches`, `branchCode`, `checklistResult`, điều kiện `CHIEU_HOP_DONG`, `KHU_VUC`; ghi chú 9.1 điểm 7 "dự án chưa gắn đơn vị nên DON_VI luôn sai" hết đúng — làm trong M32-1, M32-3, M32-5.
- `docs/40` mục 5 (vai trò) và ORG-01: thêm bốn vai trò, loại đơn vị `KHU_VUC`, `DOI_THI_CONG`, vai trò gán theo khu vực; `Project` thêm khu vực, đội, tỉnh — M32-3, M32-7.
- `docs/45` M9: `Material` thêm đường kính, đơn trọng; dòng phiếu nhập theo mét — M32-12.
- `docs/58` mục B (M25): thêm nhóm `MAU_CONG_TY`, cấu hình `baoCao.boCuc`; bộ ghi Excel theo bố cục ghi tiền dạng số (khác `writeTableXlsx` ghi chuỗi) — M32-8.
- `docs/54` M21: `OutputPlanLine` thêm kế hoạch nghiệm thu tháng — M32-11.
- `docs/51` M17: `BidOpportunity` thêm kế hoạch năm của gói dự kiến trúng — M32-11.
- `docs/43` M4, `docs/44` M5: cảnh báo PL-80 khi trình kỳ nhận thầu, lập hóa đơn ra — M32-7.
- `docs/10`: thêm đề xuất PL-80 (đã thêm trong việc DS-15).

## 11. Trả lời của 368 ngày 04/12/2026 — THAY THẾ các chỗ tương ứng ở mục 3–9

Nguồn: `docs/66` mục "Trả lời của 368 ngày 04/12/2026". Khi mục này khác các mục trên, **làm theo mục này**.

1. **Bỏ thuế vãng lai.** Không làm mục 3.4 (tỉnh, `provinceCode`, `danhMucTinh`, `tinhTruSo`), mục 4.4, cảnh báo ở màn hình mục 6 điểm 9, kiểm thử mục 7 điểm 12, việc kiểm `THUE_VANG_LAI`, mã liên kết `THUE_VANG_LAI`. Không thêm quy tắc PL-80. Việc **M32-7 đã bỏ** khỏi hàng đợi. Nhánh PTC của QC-04 còn: giá trị, nội dung hóa đơn, giá trị trừ tạm ứng, xuất hóa đơn.
2. **Đội = `DOI_TRUONG`** (vai trò đã có), gán theo đội thi công. 368 không có chức chỉ huy trưởng: mẫu 368 không dùng `CHI_HUY_TRUONG` ở luồng duyệt.
3. **Bậc "đội tự quyết" = ghi nhận ngay, kiểm sau** (thay mục 4.3 điểm 4 và bậc 1 của `DON_MUA`, `DE_NGHI_CHI`): bảng hạn mức thêm kiểu bậc `TU_QUYET` (không có cấp duyệt). Chứng từ thuộc bậc này do đội trưởng lập được **ghi nhận ngay** (phiên `DA_DUYET` với một bước "Tự quyết theo hạn mức" ghi người lập, không phải người duyệt), đồng thời **gửi thông báo "báo cáo"** tới PTH và PGĐ khu vực của dự án (không cần họ bấm gì). Khoản đó vào đề nghị hoàn ứng của đội; đề nghị hoàn ứng đi luồng duyệt thường, người duyệt thấy danh sách khoản tự quyết kèm chứng từ. Chỉ người có vai trò `DOI_TRUONG` của dự án được dùng bậc `TU_QUYET`; người khác lập chứng từ cùng số tiền thì đi bậc kế tiếp. Không áp bậc `TU_QUYET` cho bất kỳ loại chứng từ nào khác ngoài `DON_MUA`, `DE_NGHI_CHI`. Kiểm thử bắt buộc: đúng ngưỡng 10.000.000 / 5.000.000 thì tự quyết, 10.000.001 thì lên BĐH; người không phải đội trưởng không tự quyết được; thông báo tới đúng PTH, PGĐ khu vực.
4. **Ngưỡng tính cả thuế và tính cả mức** (thay mục 4.3 điểm 3): `DON_MUA` bậc 1 `den = 10.000.000`, bậc 2 `den = 20.000.000`; `DE_NGHI_CHI` bậc 1 `den = 5.000.000`; số so là **giá trị gồm thuế GTGT**. Đề nghị chi trên 5 triệu đồng đi thẳng khuôn đầy đủ (giữ như mục 4.3).
5. **Bước cuối = PGĐ thường trực HOẶC Giám đốc** (thay "PGĐ TT" ở mọi dòng mục 4.3): cấp thường, `roles = [PHO_GIAM_DOC_THUONG_TRUC, BAN_GIAM_DOC]`, `MOT_NGUOI` — một trong hai người duyệt là đủ. 368 chưa có hạn mức riêng cho PGĐ, Giám đốc; không thêm bậc theo số tiền.
6. **Phòng Tổng hợp** làm kỹ thuật, kế hoạch, mua bán vật tư thiết bị, hồ sơ đấu thầu (mọi việc trừ tài chính và nhân sự): quyền mặc định `PHONG_TONG_HOP` (mục 4.2 điểm 7) = hợp quyền của `PHONG_HOP_DONG`, `PHONG_VAT_TU`, `KY_THUAT`, `KE_HOACH`, và quyền hồ sơ đấu thầu (M17), nếu các vai trò đó có trong `permissions.ts` (vai trò nào không có thì bỏ qua và ghi chú). **Phòng Tài chính** = `KE_TOAN_TRUONG`, `KE_TOAN` cộng quyền nhân sự (M20) — chỉ ở mẫu 368, không đổi quyền gốc của các vai trò.
7. **Khu vực**: một PGĐ khu vực miền Nam, một PGĐ khu vực miền Bắc (gán `PHO_GIAM_DOC_KHU_VUC` theo khu vực); PGĐ thường trực là thủ trưởng cơ quan. **Sửa cây tổ chức mẫu (mục 3.3)**: đội 01–05 thuộc BĐH **miền Nam**, đội 06–10 thuộc BĐH **miền Bắc** (theo sơ đồ QC-01). Không ghi tên người vào tệp mẫu.
8. **BHQT = bảo hành quyết toán**: tỷ lệ chủ đầu tư tạm giữ theo từng hợp đồng. Cột tỷ lệ "BHQT" của báo cáo tổng hợp lấy từ **tỷ lệ giữ lại của hợp đồng nhận thầu** (`Retention` của hợp đồng M1; nhiều hợp đồng trong một dự án có tỷ lệ khác nhau thì hiện "nhiều mức" và liên kết từng hợp đồng). Không nhập tay.
9. **Báo cáo tổng hợp sản xuất kinh doanh năm** (thay mục 4.5 điểm 1): mọi cột tiền là **giá trị sau thuế** (gồm thuế GTGT); dở dang = sản lượng tích lũy − doanh thu tích lũy (định nghĩa đã được 368 xác nhận, bỏ chữ "phiên tự động đặt"); **bỏ cột "khấu trừ khác"**; sản lượng lấy theo **nhật ký đã xác nhận nội bộ** (đặt `sanLuong` của M21 trong mẫu 368 theo cách tính từ nhật ký đã xác nhận).
10. **QC-06 = phần mềm kế toán** của 368, không phải quy trình. Không thêm luồng duyệt. Kết nối kế toán theo đặc tả hiện có; tên phần mềm kế toán còn chờ 368.
11. **Chọn nhà cung cấp**: 368 không có tờ trình, chỉ báo cáo trong nhóm Zalo. Mẫu 368 **không bắt buộc** tờ trình hay so sánh báo giá trước khi lập đơn mua; đơn mua có ô "Căn cứ chọn nhà cung cấp" (chữ tự do, không bắt buộc) và đính kèm ảnh chụp trao đổi nếu có.
12. **Câu hỏi còn mở** (thay mục 9): tên phần mềm kế toán; biểu mẫu từng quy trình (368 sẽ gửi); đề xuất vật tư chưa có giá ai duyệt (mẫu giữ BĐH); quy ước mã công trình đầy đủ; bảng đơn trọng thép; danh sách nhóm vật tư kỹ thuật.


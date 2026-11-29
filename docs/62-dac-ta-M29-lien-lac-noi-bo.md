# Đặc tả M29 — Liên lạc nội bộ: nhắn tin, gọi thoại – video, họp nhanh từ hồ sơ

Bản 0.1 — 29/11/2026 (luồng B soạn, việc DS-13). Nguồn: yêu cầu anh Cao Thắng 29/11 ghi ở dòng DS-13 của `docs/01`; `docs/32` mục "Liên lạc nội bộ" (LiveKit, Apache-2.0, tự đặt máy chủ, không chạy qua đường hầm Cloudflare hiện tại); `docs/34` mục 2.8 (bảng phụ có ghi chú nhanh kèm ảnh, tệp; trao đổi gắn với hồ sơ dự án). Chỉ học chức năng của các ứng dụng nhắn tin, họp trực tuyến phổ biến, không chép giao diện hay câu chữ.

**Dùng lại, không làm lại**: bảng `Attachment` (mã băm, `UPLOAD_DIR`, danh sách `ATTACHABLE`) và phần mở rộng ảnh có dấu của M22-6; hàng đợi khi mất mạng của nhật ký (`app/web/src/diary/queue.ts`: khóa đồng bộ do máy sinh, gửi lại không nhân đôi, ảnh trong IndexedDB) và service worker sẵn có (`app/web/public/sw.js`, đăng ký ở `main.tsx`); thành phần giọng nói của nhật ký (`diary/voice.tsx`); lớp gửi nhắc và thông báo trong ứng dụng M7-2 (`reminders/notifier.ts`, giao diện `Notifier` để thêm kênh); giao việc M20 (dòng thời gian sự kiện của việc); đề trình, hỏi đáp, tồn tại M10; nhật ký M2; thay đổi hợp đồng M11; **kho hồ sơ số M28** (`docs/61`: lưu bản ghi âm, ghi hình theo quyền; tài liệu kho làm đối tượng họp nhanh); tài khoản ngoài và hai lớp chặn M8-2 (`external-access.ts`, `ExternalAccessSetting`); nhật ký truy cập M8-2; bảng kê dữ liệu cá nhân M8-3; `Employee.orgUnitId` của M19 (thành viên phòng); `RoleAssignment` theo dự án (thành viên dự án).

## 1. Mục tiêu
1. Người trong công ty nhắn tin 1–1 và theo nhóm **ngay trong phần mềm**, có nhóm tự tạo theo dự án và theo phòng; gửi ảnh, tệp, vị trí; trả lời trích dẫn, thu hồi, biết ai đã xem, nhắc tên.
2. Ở công trường sóng yếu vẫn soạn và "gửi" được: tin nhắn nằm trong hàng đợi và tự gửi khi có sóng, không mất, không nhân đôi.
3. Gọi thoại, gọi video 1–1 và nhóm, chia sẻ màn hình; **họp nhanh ngay từ một tồn tại, hỏi đáp, việc, tài liệu** — cuộc họp gắn với đối tượng đó.
4. Một tin nhắn có thể **gắn thành căn cứ** của nhật ký, tồn tại, phát sinh — để trao đổi trên điện thoại không bị thất lạc khi cần chứng minh.
5. Dữ liệu thoại – video **không ra khỏi máy chủ của 368** theo mặc định; ghi âm, ghi hình mặc định tắt và khi bật thì mọi người trong cuộc gọi đều được báo.

## 2. Phạm vi
- **Có**: cuộc trò chuyện 1–1, nhóm tự lập, nhóm dự án và nhóm phòng tự gom thành viên, cuộc trò chuyện gắn đối tượng; tin văn bản, ảnh, tệp, vị trí, tin hệ thống; trả lời trích dẫn; nhắc tên (một người, `@tất cả`); thu hồi trong thời hạn; đã xem; tắt tiếng; ghim; tìm trong cuộc trò chuyện; thông báo đẩy (Web Push); hàng đợi khi mất mạng; kênh thời gian thực (WebSocket) và dự phòng hỏi định kỳ; gắn tin nhắn làm căn cứ; gọi thoại, video, chia sẻ màn hình qua LiveKit tự đặt máy chủ; bộ giả lập cuộc gọi để kiểm thử; họp nhanh từ đối tượng; ghi âm, ghi hình có thông báo, lưu vào kho M28; thời hạn lưu tin nhắn là cấu hình.
- **Không có ở bản này**: mã hóa đầu cuối (máy chủ của 368 đọc được tin để tìm, gắn căn cứ và đáp ứng thời hạn lưu — ghi rõ cho người dùng); gọi ra số điện thoại thường; nhắn tin với người ngoài không có tài khoản; bot, tự trả lời; sửa tin nhắn đã gửi (chỉ thu hồi rồi gửi lại); dịch, tóm tắt cuộc họp bằng AI (để đợt sau, qua lớp AI M22, mặc định không gửi ra ngoài); ứng dụng cài riêng trên kho ứng dụng (dùng ứng dụng web cài lên màn hình chính như hiện nay); triển khai máy chủ LiveKit (luồng A chỉ viết mã và bộ giả lập; hạ tầng ở mục 8 là **đề xuất**).
- **Không trùng**: bình luận trong việc M20 và dòng thời gian của tồn tại, đề trình vẫn ở phân hệ gốc. Cuộc trò chuyện gắn đối tượng là nơi **trao đổi nhanh**; muốn thành hồ sơ thì gắn căn cứ (mục 4.6) sang dòng thời gian của đối tượng. Thông báo hệ thống (nhắc hạn) vẫn đi qua M7-2, không thành tin nhắn.

## 3. Dữ liệu
Tên gợi ý. Bảng thuộc dự án có `projectId`; cuộc trò chuyện không thuộc dự án đi qua kiểm thành viên (mục 4.8), không qua lớp lọc phạm vi dự án.

### 3.1 Cuộc trò chuyện và thành viên
- **Cuộc trò chuyện** (`ChatConversation`): loại (`MOT_MOT`, `NHOM`, `DU_AN`, `DON_VI`, `DOI_TUONG`), tên (trống với `MOT_MOT`), ảnh đại diện (tùy chọn), `projectId` (bắt buộc với `DU_AN`, tùy chọn với `NHOM`, `DOI_TUONG`), `orgUnitId` (với `DON_VI`), đối tượng gắn (`objectType` + `objectId`, với `DOI_TUONG` — cùng bộ loại liên kết đối tượng của M20 cộng `TAI_LIEU_KHO`, `VAN_BAN_DEN` của M28), cho tài khoản ngoài tham gia (mặc định không), người tạo, đã lưu trữ, số tin cuối (`lastSeq`), tin cuối lúc. `MOT_MOT` duy nhất theo cặp người (khóa sắp xếp hai mã người dùng).
- **Thành viên** (`ChatMember`): cuộc trò chuyện, người dùng, vai trò (`QUAN_TRI_NHOM`, `THANH_VIEN`), nguồn (`TU_THEM`, `TU_GOM`), vào lúc, rời lúc (rời rồi thì không đọc tin sau thời điểm rời; tin trước đó vẫn xem được theo cấu hình mục 4.8), số tin đã đọc đến (`lastReadSeq`), tắt tiếng đến, ghim cuộc trò chuyện.
- **Nhóm tự gom**: `DU_AN` — mỗi dự án đang thi công một nhóm "<mã dự án> — Điều hành" gồm người nội bộ có vai trò gán theo dự án đó (`RoleAssignment.projectId`); `DON_VI` — mỗi đơn vị bật nhóm gồm nhân viên có `Employee.orgUnitId` là đơn vị đó (M19; chưa có M19-1 thì không sinh nhóm phòng). Đồng bộ khi gán, gỡ vai trò hoặc điều động; thành viên `TU_GOM` không tự rời được (tắt tiếng được); quản trị nhóm thêm người ngoài danh sách tự gom được (`TU_THEM`). Cấu hình `lienLac.nhomTuGom`: bật nhóm dự án (mặc định bật), bật nhóm phòng (mặc định bật), vai trò dự án nào được gom (mặc định mọi vai trò nội bộ trừ thủ kho — chờ 368).

### 3.2 Tin nhắn
- **Tin nhắn** (`ChatMessage`): cuộc trò chuyện, số thứ tự trong cuộc trò chuyện (`seq`, máy chủ cấp tăng dần), người gửi, **mã tin do máy khách sinh** (`clientMessageId`, UUID; duy nhất theo người gửi — gửi lại từ hàng đợi bao nhiêu lần cũng chỉ một tin), loại (`VAN_BAN`, `ANH`, `TEP`, `VI_TRI`, `HE_THONG`, `CUOC_GOI`), nội dung chữ (tối đa 4.000 ký tự), trả lời cho (`replyToId`, kèm bản chụp ngắn nội dung được trích lúc trả lời để vẫn hiện khi tin gốc bị thu hồi — bản chụp cũng ẩn nếu tin gốc thu hồi), nhắc tên (`mentions`: danh sách mã người, cờ `@tất cả`), vị trí (vĩ độ, kinh độ, độ chính xác, nhãn tùy chọn), tệp (`Attachment` entityType `ChatMessage`), giờ máy khách lúc soạn (`clientCreatedAt`), giờ máy chủ nhận (`createdAt` — dùng để sắp xếp và làm căn cứ), gửi khi mất mạng (`queuedOffline`), thu hồi lúc, người thu hồi, đã gắn căn cứ (khóa thu hồi).
- **Đã xem**: không lưu từng tin; suy ra từ `ChatMember.lastReadSeq` (người có `lastReadSeq ≥ seq` là đã xem). Nhóm trên 50 người chỉ hiện số người đã xem, bấm để xem danh sách.
- **Tin hệ thống** (`HE_THONG`): thêm/bớt thành viên, đổi tên nhóm, bắt đầu/kết thúc cuộc gọi, **bắt đầu/dừng ghi âm – ghi hình**, gắn căn cứ. Không thu hồi được.

### 3.3 Căn cứ từ tin nhắn
**Liên kết căn cứ** (`ChatEvidenceLink`): tin nhắn, đối tượng đích (`NHAT_KY`, `TON_TAI`, `HOI_DAP`, `DE_TRINH`, `THAY_DOI_HOP_DONG`, `CONG_VIEC` M20, `TAI_LIEU_KHO` M28), mã đối tượng, **bản chụp bất biến** (JSON: cuộc trò chuyện, người gửi, giờ máy chủ, nội dung, vị trí, danh sách tệp kèm mã băm; với tin trả lời thì kèm tin được trích), mã băm của bản chụp, người gắn, thời điểm, ghi chú. Tệp của tin được thêm vào đối tượng đích dưới dạng `Attachment` mới **trỏ cùng tệp** (cùng `blobSha256` theo M28 mục 3.3; nếu M28-2 chưa có thì chép tệp và kiểm cùng mã băm).

### 3.4 Cuộc gọi
- **Phiên gọi** (`CallSession`): cuộc trò chuyện, đối tượng gắn (khi họp nhanh từ đối tượng), loại (`THOAI`, `VIDEO` — video có thể tắt camera giữa chừng), nhà cung cấp (`providerCode`: `GIA_LAP`, `LIVEKIT_TU_DAT`, `LIVEKIT_CLOUD`), tên phòng phía nhà cung cấp (sinh ngẫu nhiên, không chứa tên người hay dự án), người gọi, bắt đầu, kết thúc, trạng thái (`DANG_GOI_CHUONG`, `DANG_DIEN_RA`, `DA_KET_THUC`, `NHO`, `TU_CHOI`, `LOI`), có chia sẻ màn hình không.
- **Người tham gia** (`CallParticipant`): phiên, người dùng, được mời lúc, vào lúc, ra lúc (một người vào ra nhiều lần là nhiều dòng), từ chối lúc.
- **Ghi âm, ghi hình** (`CallRecording`): phiên, loại (`AM_THANH`, `HINH_VA_TIENG`), người bật, bật lúc, dừng lúc, người dừng, trạng thái (`DANG_GHI`, `DANG_XU_LY`, `DA_LUU`, `LOI`), tài liệu trong kho M28 (`ProjectDocument` — phạm vi dự án nếu cuộc trò chuyện có dự án, không thì phạm vi công ty), thời lượng, mã băm, danh sách người có mặt trong lúc ghi (suy từ `CallParticipant`).
- **Sự kiện từ nhà cung cấp** (`CallProviderEvent`, chỉ thêm): phiên, loại sự kiện, dữ liệu (JSON), đã kiểm chữ ký, nhận lúc — để đối soát khi máy chủ gọi báo về.

### 3.5 Thông báo đẩy
- **Đăng ký nhận đẩy** (`PushSubscription`): người dùng, địa chỉ nhận của trình duyệt (`endpoint`), khóa của trình duyệt, nhãn thiết bị (người dùng tự đặt, mặc định theo trình duyệt), tạo lúc, dùng lần cuối, thu hồi lúc (tự thu hồi khi dịch vụ đẩy báo địa chỉ hết hiệu lực).
- **Cài đặt thông báo của người dùng** (`ChatNotificationPref`): mức (`TAT_CA`, `CHI_NHAC_TEN`, `TAT`) mặc định và theo từng cuộc trò chuyện; giờ yên lặng (mặc định 22:00–06:00, trừ cuộc gọi đến và nhắc tên — chờ 368).

### 3.6 Cấu hình `lienLac` (`AppSetting`)
Bật phân hệ (mặc định bật nhắn tin, **tắt gọi** cho tới khi có máy chủ gọi); thời hạn thu hồi (mặc định 24 giờ); thời hạn lưu tin nhắn theo loại cuộc trò chuyện (mặc định **để trống = giữ**, mục 4.9); kích thước tệp tối đa trong tin (mặc định 25 MB; tệp lớn hơn đưa vào kho M28 rồi gửi liên kết); nén ảnh trước khi gửi (mặc định cạnh dài 1.600 điểm ảnh, chất lượng 80%; gửi ảnh gốc khi người gửi chọn — ảnh chụp bằng máy ảnh trong ứng dụng để làm chứng cứ luôn giữ bản gốc theo M22-6); nội dung thông báo đẩy (mặc định **ẩn nội dung**: chỉ "Có tin nhắn mới từ <tên>" hoặc "Có tin nhắn mới" — mục 4.5); nhà cung cấp gọi (`TAT` mặc định, `GIA_LAP`, `LIVEKIT_TU_DAT`, `LIVEKIT_CLOUD`); địa chỉ máy chủ LiveKit (khóa API và khóa bí mật **chỉ trong biến môi trường** của máy chủ, không trong cơ sở dữ liệu hay kho mã); số người tối đa một cuộc gọi (mặc định 16 video, 50 thoại); cho phép ghi âm – ghi hình (mặc định **tắt**); `LIVEKIT_CLOUD` chỉ chọn được khi có **văn bản đồng ý của 368** ghi vào cấu hình (số, ngày, người ký, tệp) — mục 4.7.

## 4. Quy tắc

### 4.1 Cuộc trò chuyện
- Người nội bộ có `LIEN_LAC_DUNG` nhắn 1–1 được với mọi người nội bộ đang hoạt động; tài khoản bị khóa thì cuộc trò chuyện còn, không gửi thêm được.
- Tạo nhóm: người có `LIEN_LAC_NHOM_TAO`; người tạo là quản trị nhóm; quản trị nhóm thêm, bớt người, đổi tên, chuyển quyền quản trị; nhóm tự gom do hệ thống quản lý danh sách gốc.
- Cuộc trò chuyện gắn đối tượng: sinh khi bấm "Trao đổi" hoặc "Họp nhanh" trên đối tượng; thành viên mời được chỉ gồm người **xem được đối tượng đó** (gọi hàm kiểm quyền của phân hệ gốc, như liên kết đối tượng M20); người mất quyền xem đối tượng thì bị đưa ra khỏi cuộc trò chuyện (tin hệ thống ghi lại). Một đối tượng có tối đa một cuộc trò chuyện `DOI_TUONG` đang mở.
- Lưu trữ nhóm: chỉ đọc, không gửi thêm; nhóm dự án tự lưu trữ khi dự án kết thúc.

### 4.2 Gửi, nhận, thứ tự, không nhân đôi
- Máy khách sinh `clientMessageId` khi bấm gửi; máy chủ nhận → nếu đã có tin cùng người gửi và mã đó thì trả lại tin cũ (không tạo mới) → không thì cấp `seq` trong giao dịch (khóa dòng cuộc trò chuyện, cập nhật `lastSeq`) → phát sự kiện thời gian thực cho thành viên → gửi đẩy cho người không đang mở cuộc trò chuyện (mục 4.5).
- Thứ tự hiển thị theo `seq` của máy chủ, không theo giờ máy khách. Tin gửi từ hàng đợi hiện thêm "soạn lúc HH:MM, gửi lúc HH:MM" khi lệch trên 5 phút.
- Nhắc tên: chỉ nhắc được thành viên của cuộc trò chuyện; `@tất cả` chỉ quản trị nhóm dùng được ở nhóm trên 20 người (mặc định, cấu hình). Người được nhắc nhận đẩy kể cả khi tắt tiếng mức `CHI_NHAC_TEN`.
- Trả lời trích dẫn: tin được trích phải cùng cuộc trò chuyện.
- Vị trí: lấy từ trình duyệt khi người dùng bấm "Gửi vị trí" (cho phép một lần, không theo dõi liên tục); hiện bản đồ tĩnh dạng tọa độ + liên kết mở ứng dụng bản đồ của máy; **không** gửi tọa độ cho dịch vụ bản đồ ngoài để vẽ trong phần mềm ở bản này (chờ 368 chọn dịch vụ bản đồ — mục 9).
- Tệp, ảnh: kiểm loại tệp như M28 mục 4.2 (chữ ký đầu tệp, chặn tệp chạy được); ảnh có ảnh thu nhỏ do máy chủ tạo; tệp vượt kích thước tin thì gợi ý "Đưa vào kho hồ sơ và gửi liên kết" (liên kết chỉ mở được với người có quyền xem tài liệu kho — không tự cấp quyền).

### 4.3 Thu hồi, đã xem
- Người gửi thu hồi được tin của mình trong thời hạn cấu hình (mặc định 24 giờ); tin đã gắn căn cứ hoặc tin hệ thống không thu hồi được. Thu hồi: mọi người thấy "Tin nhắn đã được thu hồi"; **nội dung chữ, vị trí, liên kết tệp bị xóa khỏi tin** và khỏi chỉ mục tìm; tệp xóa khi không còn chỗ khác trỏ tới. Bản bị thu hồi không giữ lại ở nơi nào khác (quyết định mặc định, chờ 368 — mục 9 điểm 4).
- Mở cuộc trò chuyện và cuộn tới tin mới nhất → máy khách báo `lastReadSeq`; máy chủ chỉ cho tăng, không giảm. Bản này **không** có tùy chọn ẩn "đã xem" (giữ đơn giản, đúng yêu cầu).

### 4.4 Thời gian thực và dự phòng
- Kênh **WebSocket** của máy chủ NestJS (gói `@nestjs/websockets` với bộ chuyển `ws`, MIT — luồng A kiểm LICENSE và ghi `docs/33`), xác thực bằng cùng mã đăng nhập của API; tài khoản ngoài theo hai lớp chặn (mục 4.8). Sự kiện: tin mới, thu hồi, đã xem, thành viên đổi, cuộc gọi đến/kết thúc, ghi âm bắt đầu/dừng.
- **Dự phòng**: `GET /lien-lac/cap-nhat?sau=<con trỏ>` trả mọi thay đổi sau con trỏ (hỏi mỗi 15 giây khi WebSocket không nối được). Mất kết nối rồi nối lại: máy khách gọi cập nhật theo con trỏ trước, rồi mới nhận sự kiện tiếp — không sót tin.
- WebSocket qua đường hầm Cloudflare hiện tại: đường hầm có hỗ trợ WebSocket theo tài liệu của nhà cung cấp, **chưa thử trên máy thật** — luồng A thêm bài kiểm thử trơn qua địa chỉ thử nghiệm khi có và ghi kết quả vào ghi chú triển khai; không được thì dự phòng hỏi định kỳ vẫn chạy.

### 4.5 Thông báo đẩy và khi sóng yếu
- **Web Push** chuẩn trình duyệt qua service worker sẵn có: máy chủ ký bằng cặp khóa VAPID (khóa riêng trong biến môi trường); thư viện ứng viên `web-push` (MPL-2.0 — kiểm lại). Lưu ý cho 368: thông báo đẩy đi qua dịch vụ đẩy của hãng trình duyệt, điện thoại (máy chủ ở nước ngoài) — vì vậy **mặc định không đưa nội dung tin vào thông báo** (PL-45); bật hiện nội dung là quyết định của 368 (mục 9). Trên iPhone, đẩy chỉ chạy khi ứng dụng đã được thêm vào màn hình chính (ghi trong hướng dẫn dùng).
- Không gửi đẩy cho người đang mở đúng cuộc trò chuyện; gộp nhiều tin của một cuộc trò chuyện trong 30 giây thành một thông báo; tôn trọng tắt tiếng và giờ yên lặng (trừ nhắc tên, cuộc gọi đến).
- **Hàng đợi khi sóng yếu** (theo cách của `diary/queue.ts`, không viết cơ chế thứ hai — tách phần chung thành mô-đun dùng chung nếu cần): tin soạn khi mất mạng lưu trong máy (IndexedDB) với `clientMessageId` và trạng thái `CHO_GUI`; ảnh, tệp lưu kèm; có mạng thì gửi lần lượt theo thứ tự soạn, thử lại giãn dần (5 giây, 15, 60, 300); hiện biểu tượng đồng hồ "chờ gửi", lỗi hẳn (máy chủ từ chối, ví dụ đã bị đưa ra khỏi nhóm) thì hiện "không gửi được" + nút xóa/sao chép. Hàng đợi gắn với người dùng đang đăng nhập (dùng chung điện thoại không gửi nhầm). Tải tin cũ theo trang 30 tin, ảnh thu nhỏ trước, ảnh gốc khi bấm; 50 tin cuối mỗi cuộc trò chuyện gần đây lưu trong máy để xem khi mất mạng.

### 4.6 Gắn tin nhắn làm căn cứ
- Trên một tin (hoặc chọn nhiều tin liên tiếp), người có quyền ghi ở đối tượng đích bấm "Gắn làm căn cứ" → chọn loại và đối tượng (danh sách đối tượng của dự án của cuộc trò chuyện mà người gắn **có quyền sửa/ghi**: nhật ký còn nháp của mình — `NHAT_KY_LAP`; tồn tại — `TON_TAI_MO`/`TON_TAI_SUA`; thay đổi hợp đồng còn nháp — `THAY_DOI_LAP`/`THAY_DOI_LAP_NHAP`; hỏi đáp, đề trình — `DE_TRINH_LAP`; việc M20 — người liên quan của việc; tài liệu kho — `KHO_HO_SO_SUA`/`HO_SO_DU_AN_SUA`).
- Tạo `ChatEvidenceLink` với bản chụp bất biến và mã băm; thêm tệp vào đối tượng đích; ghi một dòng vào dòng thời gian/phần đính kèm của đối tượng đích ("Căn cứ từ tin nhắn của <người> lúc <giờ máy chủ>"); tin gốc **khóa thu hồi**; tin hệ thống trong cuộc trò chuyện báo đã gắn.
- **Không tự tạo** nhật ký, tồn tại, phát sinh từ tin nhắn; chỉ gắn vào đối tượng đã có hoặc mở form lập mới có điền sẵn nội dung và tệp (người lập kiểm rồi lưu theo luồng của phân hệ). Nhật ký đã xác nhận, thay đổi hợp đồng đã trình thì không gắn thêm (theo khóa của phân hệ gốc).
- Bản chụp ghi rõ "giờ do máy chủ phần mềm ghi" — giá trị chứng cứ khi tranh chấp `CHUA-DOI-CHIEU` (PL-16, như M22-6).

### 4.7 Gọi thoại, video, chia sẻ màn hình
- **Giao diện nhà cung cấp** `CallProvider` (máy chủ): `createRoom(session)`, `issueJoinToken(session, user, quyền phát/nhận, hết hạn ngắn — mặc định 10 phút để vào phòng)`, `endRoom`, `startRecording`, `stopRecording`, `verifyWebhook(chữ ký)`. Hai bản:
  - `LiveKitCallProvider`: dùng gói SDK máy chủ của LiveKit (Apache-2.0 — kiểm lại), máy chủ LiveKit **do 368 tự đặt**; máy khách dùng SDK trình duyệt của LiveKit (Apache-2.0). Sự kiện vào/ra phòng, kết thúc phòng, ghi xong nhận qua webhook có ký → `CallProviderEvent`.
  - `FakeCallProvider` (bộ giả lập, mặc định trong kiểm thử và khi cấu hình `GIA_LAP`): cấp mã vào phòng giả, phát sự kiện vào/ra/kết thúc/ghi xong theo lệnh của bài kiểm thử, tạo tệp ghi âm mẫu nhỏ tự sinh; màn hình gọi chạy được ở chế độ "giả lập" (hiện khung người tham gia, không có tiếng) để kiểm giao diện.
- Cấu hình `TAT` → nút gọi ẩn, chỉ còn nhắn tin; màn hình quản trị ghi "Chưa cấu hình máy chủ gọi — xem docs/62 mục 8".
- **Gọi 1–1, nhóm**: người gọi bấm Gọi thoại/Gọi video → tạo `CallSession` `DANG_GOI_CHUONG`, gửi sự kiện chuông và đẩy cho thành viên → người nhận Nghe/Từ chối; không ai nghe trong 45 giây → `NHO`, tin hệ thống "Cuộc gọi nhỡ". Gọi nhóm: thành viên vào bất cứ lúc nào khi cuộc gọi đang diễn ra; thanh "Đang có cuộc gọi — Tham gia" trên cuộc trò chuyện.
- **Chia sẻ màn hình**: trên máy tính (trình duyệt hỗ trợ); điện thoại chỉ xem.
- **Họp nhanh từ đối tượng**: nút "Họp nhanh" trên tồn tại, hỏi đáp, đề trình, việc M20, tài liệu kho, văn bản đến M28 → mở (hoặc tạo) cuộc trò chuyện `DOI_TUONG`, chọn người (mặc định những người liên quan của đối tượng mà xem được đối tượng: người mở/được giao tồn tại, người trình/trả lời đề trình, người giao/thực hiện việc…), gọi; kết thúc thì ghi vào dòng thời gian của đối tượng: "Họp nhanh <giờ bắt đầu>–<giờ kết thúc>, <người tham gia>" kèm liên kết bản ghi (nếu có và người xem có quyền).
- **Không gửi dữ liệu ra ngoài**: `LIVEKIT_TU_DAT` là mặc định duy nhất khi bật gọi. `LIVEKIT_CLOUD` (dịch vụ của hãng, máy chủ có thể ở nước ngoài) chỉ là **phương án dự phòng**: chỉ chọn được khi cấu hình có văn bản đồng ý của 368; màn hình gọi hiện dòng "Cuộc gọi đang đi qua máy chủ của nhà cung cấp bên ngoài" suốt cuộc gọi (PL-45, PL-76). Tên phòng, tên hiển thị gửi cho nhà cung cấp chỉ là mã ngẫu nhiên và tên viết tắt (cấu hình), không gửi tên dự án.

### 4.8 Quyền đọc và tài khoản ngoài
- Đọc tin = là thành viên (chưa rời, hoặc tin trước thời điểm rời khi cấu hình `lienLac.xemTinTruocKhiRoi` bật — mặc định bật với nhóm, tắt với nhóm tự gom khi người đó bị gỡ khỏi dự án/đơn vị). **Không có API nào cho quản trị hay lãnh đạo đọc cuộc trò chuyện mình không phải thành viên.** Trang quản trị chỉ thấy số liệu chung (số cuộc trò chuyện, dung lượng) và cấu hình.
- Đối tượng gắn: thành viên phải xem được đối tượng (mục 4.1); nội dung đối tượng không hiện trong cuộc trò chuyện ngoài tiêu đề và liên kết (bấm thì phân hệ gốc kiểm quyền).
- **Tài khoản ngoài** (tư vấn giám sát, chủ đầu tư, thầu phụ, nhà cung cấp): mặc định **không** dùng được liên lạc. Cờ mới `externalChat` trong `ExternalAccessSetting` của dự án (mặc định tắt) → tài khoản ngoài của dự án đó chỉ tham gia cuộc trò chuyện `NHOM`/`DOI_TUONG` có cờ cho tài khoản ngoài **và** có `projectId` là dự án đó, khi được người nội bộ thêm vào; không nhắn 1–1 với người nội bộ trừ khi cờ thứ hai `externalDirectChat` bật; không thấy danh bạ công ty (chỉ thấy thành viên các cuộc trò chuyện mình có mặt); không thấy nhóm dự án tự gom. Hai lớp chặn như M8-2 (khai báo đường dẫn và sự kiện WebSocket cho phép + lọc dòng). Cuộc trò chuyện có tài khoản ngoài hiện nhãn "Có người ngoài công ty".
- Nhật ký truy cập M8-2: ghi khi xuất dữ liệu liên lạc của chính mình, khi tải bản ghi âm – ghi hình, khi đổi cấu hình liên lạc, khi bật nhà cung cấp gọi bên ngoài.

### 4.9 Ghi âm, ghi hình, thời hạn lưu, dữ liệu cá nhân
- **Ghi âm, ghi hình**: chỉ khi cấu hình công ty cho phép **và** người bật có `LIEN_LAC_GHI_AM`. Bấm "Ghi" → máy chủ gửi sự kiện và tin hệ thống "**<Tên> đã bắt đầu ghi âm/ghi hình cuộc gọi**" tới mọi người đang trong cuộc gọi **trước khi** bắt đầu ghi; giao diện của mọi người hiện dấu chấm đỏ và dòng "Cuộc gọi đang được ghi" suốt thời gian ghi; người vào sau thấy thông báo ngay khi vào (trước khi tiếng, hình của họ được phát). Ai cũng thấy nút "Rời cuộc gọi". Dừng ghi → tin hệ thống. Không ghi lén: máy khách không có nút ghi cục bộ; ghi chỉ chạy phía máy chủ qua nhà cung cấp (LiveKit Egress, Apache-2.0 — kiểm lại; cần thêm tài nguyên máy, mục 8).
- Bản ghi lưu thành tài liệu trong kho M28 (thư mục "Ghi âm, ghi hình cuộc họp" của dự án hoặc công ty — thêm vào cây mẫu), độ mật mặc định `HAN_CHE`, **người có mặt lúc ghi được chỉ định xem** (`DocumentAccessGrant`); người khác xem theo quyền kho. Thời hạn lưu theo nhóm thời hạn lưu của M28 (mặc định để trống).
- **Thời hạn lưu tin nhắn**: cấu hình theo loại cuộc trò chuyện (số ngày, để trống = giữ); khi có giá trị, tiến trình hằng ngày xóa tin quá hạn **trừ tin đã gắn căn cứ** (bản chụp ở đối tượng đích không bị xóa); ghi số lượng đã xóa vào nhật ký hệ thống. Mặc định để trống vì thời hạn lưu là nội dung pháp lý chưa đối chiếu (PL-76, PL-16).
- **Bảng kê dữ liệu cá nhân M8-3** thêm: tin nhắn, tệp, vị trí trong tin, đã xem, đăng ký đẩy, lịch sử cuộc gọi, bản ghi âm – ghi hình. Xuất dữ liệu của một người: tin người đó **gửi** và danh sách cuộc gọi; không xuất tin của người khác. Xóa theo yêu cầu: tin người đó gửi đổi thành "Tin nhắn của người dùng đã xóa" trừ tin đã gắn căn cứ (giữ lại có lý do theo PL-17), đăng ký đẩy xóa hết.
- Lần đầu mở phân hệ: hiện **thông báo về xử lý dữ liệu** (nội dung cấu hình do 368 soạn; bản mặc định chỉ liệt kê: dữ liệu nào được lưu, ở đâu, ai xem được, thời hạn lưu, ghi âm có báo trước) và nút "Đã đọc" (ghi thời điểm). Nội dung pháp lý của thông báo `CHUA-DOI-CHIEU`.

### 4.10 Pháp lý
- Không có quy tắc nào của M29 ở `CHAN`.
- **PL-17, PL-44, PL-45** (dữ liệu cá nhân, đánh giá tác động, chuyển dữ liệu ra nước ngoài): mục 4.9; thông báo đẩy ẩn nội dung; `LIVEKIT_CLOUD` cần văn bản đồng ý; tọa độ không gửi dịch vụ bản đồ ngoài.
- **PL-16**: giờ máy chủ của tin nhắn, bản chụp căn cứ là chứng cứ nội bộ, giá trị pháp lý `CHUA-DOI-CHIEU`.
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, `CHUA-DOI-CHIEU`, Issue #41 xin văn bản gốc):
  - **PL-75** Ghi âm, ghi hình cuộc gọi và cuộc họp: thông báo, sự đồng ý của người tham gia, quyền đối với hình ảnh và giọng nói, mục đích và thời hạn sử dụng bản ghi — Bộ luật Dân sự (quyền của cá nhân đối với hình ảnh, bí mật đời tư), Luật Bảo vệ dữ liệu cá nhân và văn bản hướng dẫn (chưa xác định điều khoản).
  - **PL-76** Lưu trữ dữ liệu trao đổi nội bộ và dữ liệu người dùng: thời hạn lưu tin nhắn, cuộc gọi; yêu cầu lưu trữ dữ liệu tại Việt Nam khi dùng dịch vụ ngoài; cung cấp dữ liệu khi cơ quan có thẩm quyền yêu cầu — Luật An ninh mạng, Luật Dữ liệu và văn bản hướng dẫn (chưa xác định điều khoản; cần xác định một hệ thống nội bộ doanh nghiệp có thuộc đối tượng áp dụng không).

## 5. Quyền
Quyền mới (mặc định do luồng B đặt, chờ 368 chốt):

| Quyền | Việc | Mặc định |
|---|---|---|
| `LIEN_LAC_DUNG` | Nhắn tin 1–1, tham gia nhóm, gửi tệp, vị trí, thu hồi tin của mình | Mọi vai trò nội bộ |
| `LIEN_LAC_NHOM_TAO` | Tạo nhóm, tạo cuộc trò chuyện gắn đối tượng | Mọi vai trò nội bộ |
| `LIEN_LAC_GOI` | Gọi thoại, video, chia sẻ màn hình, họp nhanh (khi đã cấu hình máy chủ gọi) | Mọi vai trò nội bộ |
| `LIEN_LAC_GHI_AM` | Bật, dừng ghi âm – ghi hình cuộc gọi (khi công ty cho phép) | Ban giám đốc, giám đốc dự án |
| `LIEN_LAC_CAU_HINH` | Cấu hình `lienLac`, nhóm tự gom, thời hạn lưu, nhà cung cấp gọi, thông báo xử lý dữ liệu — cần vai trò toàn công ty | Quản trị |

- Quản trị nhóm là vai trò **trong** cuộc trò chuyện (`ChatMember.role`), không phải quyền hệ thống.
- Gắn căn cứ dùng quyền ghi của phân hệ đích (mục 4.6), không thêm quyền riêng.
- Tài khoản ngoài: không có quyền nào ở trên trừ khi cờ dự án bật (mục 4.8); khi bật, chỉ `LIEN_LAC_DUNG` trong phạm vi được thêm vào, và `LIEN_LAC_GOI` nếu cờ `externalCalls` bật (mặc định tắt).

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
Menu thêm mục **"Tin nhắn"** (nhóm "Văn phòng" của M28, đặt đầu nhóm) có số tin chưa đọc (`countKey` như M14-3); thanh dưới điện thoại thêm "Tin nhắn" (luồng A cân lại năm ô của thanh dưới cùng ghi chú `docs/58` C.5 — mục 10).

1. **Tin nhắn — máy tính**: cột trái danh sách cuộc trò chuyện (ảnh, tên, tin cuối, giờ, số chưa đọc, biểu tượng tắt tiếng, nhãn "Dự án"/"Phòng"/"Có người ngoài"), ô tìm theo tên, nút "Tin nhắn mới"/"Nhóm mới"; cột giữa khung trò chuyện (tin theo ngày, bong bóng của mình bên phải, trích dẫn, ảnh lưới, tệp có tên – cỡ, vị trí dạng thẻ, tin hệ thống chữ nhỏ giữa khung, dấu đã xem, đồng hồ "chờ gửi"); ô soạn (đính kèm, ảnh, máy ảnh, vị trí, đọc bằng giọng nói dùng lại `voice.tsx`, gợi ý nhắc tên khi gõ @); thanh trên khung: tên, số thành viên, nút gọi thoại, gọi video, thông tin; cột phải (mở khi bấm thông tin): thành viên, tệp và ảnh đã gửi, đối tượng gắn, cài đặt thông báo. Menu của một tin: Trả lời, Sao chép, Thu hồi, Gắn làm căn cứ, Xem ai đã xem.
2. **Tin nhắn — điện thoại**: danh sách toàn màn hình → bấm mở khung trò chuyện toàn màn hình; giữ lâu một tin mở menu; ô soạn cố định cuối màn hình; khung "Đang mất mạng — tin sẽ tự gửi khi có sóng".
3. **Gắn làm căn cứ** (hộp thoại): chọn loại đối tượng → danh sách đối tượng hợp lệ (tìm theo tên, số) hoặc "Lập mới…" → xem trước bản chụp → Gắn.
4. **Cuộc gọi**: màn hình chuông (tên, nút Nghe/Từ chối); trong cuộc gọi: lưới người tham gia (tiếng: ảnh đại diện có vòng sáng khi nói), nút tắt tiếng, tắt camera, đổi camera trước/sau (điện thoại), chia sẻ màn hình (máy tính), ghi (khi có quyền), rời; dấu chấm đỏ và dòng "Cuộc gọi đang được ghi"; dòng cảnh báo khi đi qua nhà cung cấp ngoài; nhãn "Chế độ giả lập" khi `GIA_LAP`.
5. **Nút "Trao đổi" và "Họp nhanh"** trên chi tiết tồn tại, hỏi đáp, đề trình (M10-2), chi tiết việc M20, chi tiết tài liệu kho và mục văn thư M28.
6. **Quản trị → Liên lạc**: bật/tắt, nhóm tự gom, thời hạn thu hồi, thời hạn lưu (nhãn `CHUA-DOI-CHIEU` khi trống), nén ảnh, nội dung thông báo đẩy, nhà cung cấp gọi và trạng thái kết nối máy chủ gọi (nút "Kiểm tra kết nối"), cho phép ghi, văn bản đồng ý khi chọn nhà cung cấp ngoài, nội dung thông báo xử lý dữ liệu; số liệu chung.
7. **Trang cá nhân → Thông báo**: thiết bị đã đăng ký nhận đẩy (thu hồi), mức thông báo mặc định, giờ yên lặng.

## 7. Kiểm thử bắt buộc
Dữ liệu chỉ trong `data/gia-lap/` (tên người, số điện thoại giả lập).
1. **Không nhân đôi**: gửi cùng `clientMessageId` ba lần (mô phỏng mất mạng giữa chừng) chỉ có một tin; 30 tin gửi đồng thời vào một cuộc trò chuyện có `seq` liên tiếp không trùng.
2. **Hàng đợi khi mất mạng** (giao diện): soạn 3 tin và 1 ảnh khi mất mạng → hiện "chờ gửi" → có mạng gửi đúng thứ tự, mỗi tin một lần; máy chủ từ chối một tin thì các tin sau vẫn gửi và tin lỗi hiện "không gửi được"; đổi người đăng nhập không gửi tin của người trước.
3. **Quyền đọc**: người không là thành viên (kể cả `QUAN_TRI`, `BAN_GIAM_DOC`) gọi mọi đường dẫn đọc tin, tệp, cập nhật, WebSocket của cuộc trò chuyện đó → 403/không nhận sự kiện; người rời nhóm không nhận tin sau thời điểm rời.
4. **Nhóm tự gom**: gán vai trò dự án thêm vào nhóm dự án; gỡ vai trò thì đưa ra; thành viên tự gom không tự rời được; thủ kho không được gom theo mặc định.
5. **Cuộc trò chuyện gắn đối tượng**: không mời được người không xem được đối tượng; người mất quyền xem đối tượng bị đưa ra (có tin hệ thống).
6. **Thu hồi**: trong hạn thu hồi được, nội dung biến mất khỏi API và khỏi tìm kiếm với mọi thành viên; quá hạn → từ chối; tin đã gắn căn cứ → từ chối; trích dẫn của tin bị thu hồi cũng ẩn.
7. **Đã xem**: `lastReadSeq` chỉ tăng; danh sách đã xem đúng theo thành viên.
8. **Nhắc tên**: chỉ nhắc được thành viên; người được nhắc nhận đẩy kể cả khi ở mức `CHI_NHAC_TEN`; `@tất cả` bị từ chối với người không phải quản trị nhóm ở nhóm lớn.
9. **Thông báo đẩy** (bộ giả lập dịch vụ đẩy): mặc định nội dung đẩy không chứa chữ của tin (PL-45); không đẩy cho người đang mở cuộc trò chuyện; tắt tiếng và giờ yên lặng được tôn trọng; địa chỉ hết hiệu lực thì tự thu hồi.
10. **Căn cứ** (PL-16): gắn tin vào tồn tại tạo bản chụp có mã băm khớp, thêm tệp cùng mã băm, ghi dòng thời gian; người không có quyền ghi đối tượng đích → 403; nhật ký đã xác nhận → từ chối; tin gốc không thu hồi được nữa; không tự tạo đối tượng mới.
11. **Tài khoản ngoài**: cờ `externalChat` tắt → mọi đường dẫn và sự kiện liên lạc bị chặn; bật → chỉ thấy cuộc trò chuyện được thêm vào của đúng dự án, không thấy danh bạ, không nhắn 1–1 người nội bộ khi `externalDirectChat` tắt, không thấy nhóm tự gom.
12. **Cuộc gọi với bộ giả lập** (`FakeCallProvider`): gọi 1–1 không nghe 45 giây → `NHO` và tin hệ thống; gọi nhóm vào – ra ghi đúng `CallParticipant`; mã vào phòng hết hạn sau thời gian cấu hình; webhook sai chữ ký bị từ chối và không đổi trạng thái; cấu hình `TAT` thì đường dẫn gọi trả lỗi "chưa cấu hình máy chủ gọi".
13. **Nhà cung cấp ngoài** (PL-45, PL-76): không chọn được `LIVEKIT_CLOUD` khi thiếu văn bản đồng ý; khi chọn, phản hồi phiên gọi có cờ để giao diện hiện cảnh báo; tên phòng gửi nhà cung cấp không chứa tên dự án, tên người.
14. **Ghi âm, ghi hình** (PL-75): cấu hình công ty tắt hoặc thiếu `LIEN_LAC_GHI_AM` → từ chối; bật ghi → sự kiện và tin hệ thống tới mọi người trong cuộc **trước** lệnh ghi gửi nhà cung cấp (kiểm thứ tự trong bộ giả lập); người vào sau nhận cờ "đang ghi" trong phản hồi vào phòng; bản ghi lưu thành tài liệu kho `HAN_CHE`, người có mặt được chỉ định xem, người khác không có quyền kho không xem được.
15. **Thời hạn lưu**: để trống không xóa gì; đặt 30 ngày thì tin quá hạn bị xóa trừ tin đã gắn căn cứ; bản chụp ở đối tượng đích còn nguyên.
16. **Dữ liệu cá nhân** (PL-17): xuất của một người chỉ gồm tin người đó gửi; xóa theo yêu cầu thay nội dung tin đã gửi, giữ tin đã gắn căn cứ, xóa đăng ký đẩy; các bảng mới có trong bảng kê M8-3.

## 8. Yêu cầu hạ tầng cho phần gọi (đề xuất — luồng A **không** tự triển khai)
- **Nhắn tin** chạy được trên máy chủ hiện tại và qua đường hầm Cloudflare (HTTP + WebSocket; nếu WebSocket không qua được thì dùng dự phòng hỏi định kỳ). Không cần gì thêm.
- **Gọi thoại – video không chạy qua đường hầm Cloudflare hiện tại**: đường hầm chỉ chuyển HTTP/WebSocket (TCP), còn luồng tiếng – hình của cuộc gọi (WebRTC) cần đường UDP hoặc máy chủ chuyển tiếp TURN. Máy chủ LiveKit cần, theo tài liệu của LiveKit (luồng A kiểm lại số cổng với phiên bản dùng):
  - một **địa chỉ IP công khai** và tên miền riêng có chứng chỉ TLS (ví dụ `goi.<tên miền của 368>`);
  - cổng TCP 443 (hoặc 7880 sau bộ chuyển tiếp TLS) cho kết nối điều khiển qua WebSocket bảo mật;
  - dải cổng **UDP** cho luồng tiếng – hình (mặc định 50000–60000, hoặc một cổng UDP gộp) và cổng TCP 7881 dự phòng;
  - **TURN** sẵn có trong LiveKit: TURN/UDP 3478 và **TURN qua TLS cổng 443** (cần tên miền riêng cho TURN, ví dụ `turn.<tên miền>`) để máy ở mạng chặn UDP (mạng công ty, một số mạng di động) vẫn gọi được;
  - ghi âm – ghi hình (LiveKit Egress) là tiến trình riêng, tốn CPU (mỗi bản ghi hình đang chạy cần khoảng vài lõi) — chỉ cài khi 368 bật ghi.
- **Phương án cho bản chạy thử** (chọn một, chờ 368 — mục 9):
  1. **Thuê máy chủ ảo đặt tại Việt Nam có IP công khai** (đề xuất: 4 lõi, 8 GB bộ nhớ, băng thông tối thiểu 100 Mbit/s cho khoảng 20–30 người gọi cùng lúc — ước lượng, cần đo thử) chạy LiveKit + TURN; phần mềm chính vẫn ở chỗ cũ, chỉ cần máy chủ phần mềm gọi được API của LiveKit và LiveKit gọi được webhook về (qua đường hầm). Dữ liệu ở trong nước, dễ nhất.
  2. **Máy tại trụ sở 368** với IP tĩnh từ nhà mạng và mở (chuyển tiếp) các cổng trên ở bộ định tuyến — rẻ nhưng phụ thuộc đường truyền và IP tĩnh.
  3. **LiveKit Cloud** của hãng — nhanh nhất nhưng dữ liệu đi qua máy chủ bên ngoài: **chỉ làm khi 368 đồng ý bằng văn bản** (PL-45, PL-76).
- Khóa API của LiveKit và khóa VAPID chỉ đặt trong biến môi trường của máy chủ (tệp cấu hình ngoài kho mã), không đưa vào kho.

## 9. Chia việc
Mỗi việc làm xong trong một lần; phần nhắn tin chạy được trước, phần gọi có bộ giả lập nên làm và kiểm thử được khi chưa có máy chủ LiveKit.

- **M29-1** Nhắn tin — dữ liệu và API: `ChatConversation`, `ChatMember`, `ChatMessage` (`seq` cấp trong giao dịch, `clientMessageId` không nhân đôi), 1–1, nhóm, trả lời trích dẫn, nhắc tên, thu hồi, đã xem, tắt tiếng, ghim, quyền đọc theo thành viên, quyền `LIEN_LAC_*`, cấu hình `lienLac`, thông báo xử lý dữ liệu (đã đọc). Kiểm thử 1, 3, 6, 7, 8.
- **M29-2** Nhắn tin — nhóm tự gom và cuộc trò chuyện gắn đối tượng: nhóm dự án theo `RoleAssignment`, nhóm phòng theo M19 (bỏ qua khi chưa có M19-1), đồng bộ khi gán/gỡ, tự lưu trữ khi dự án kết thúc; `DOI_TUONG` với kiểm quyền phân hệ gốc, đưa ra khi mất quyền (sau M29-1). Kiểm thử 4, 5.
- **M29-3** Nhắn tin — tệp, ảnh, vị trí, tìm: `Attachment` entityType `ChatMessage`, kiểm loại tệp, ảnh thu nhỏ, giới hạn kích thước và gợi ý đưa vào kho, vị trí, tìm chữ trong cuộc trò chuyện (bỏ dấu), tải tin theo trang (sau M29-1).
- **M29-4** Kênh thời gian thực: WebSocket (`@nestjs/websockets` + `ws`), xác thực, sự kiện, đường dẫn cập nhật theo con trỏ làm dự phòng, chặn tài khoản ngoài ở sự kiện; ghi chú thử qua đường hầm (sau M29-1). Kiểm thử 3 (phần WebSocket).
- **M29-5** Thông báo đẩy: `PushSubscription`, `ChatNotificationPref`, Web Push VAPID qua service worker sẵn có, nội dung ẩn mặc định, gộp, tắt tiếng, giờ yên lặng, tự thu hồi địa chỉ hết hiệu lực, bộ giả lập dịch vụ đẩy (sau M29-1). Kiểm thử 9.
- **M29-6** Màn hình Tin nhắn trên máy tính: danh sách, khung trò chuyện, ô soạn (tệp, ảnh, vị trí, giọng nói, nhắc tên), menu tin, cột thông tin, tạo nhóm, mục menu có số chưa đọc (sau M29-3, M29-4).
- **M29-7** Màn hình Tin nhắn trên điện thoại và hàng đợi khi sóng yếu: hàng đợi IndexedDB theo cách `diary/queue.ts` (tách phần chung nếu cần), gửi lại giãn dần, trạng thái chờ gửi/không gửi được, nén ảnh, 50 tin gần đây trong máy, thanh dưới, đăng ký đẩy, Trang cá nhân → Thông báo (sau M29-5, M29-6). Kiểm thử 2.
- **M29-8** Gắn tin nhắn làm căn cứ — API và hộp thoại: `ChatEvidenceLink`, bản chụp bất biến có mã băm, tệp cùng mã băm sang đối tượng đích, dòng thời gian đối tượng, khóa thu hồi, kiểm quyền ghi phân hệ đích, mở form lập mới điền sẵn (sau M29-3, M20-1). Kiểm thử 10.
- **M29-9** Gọi — máy chủ: giao diện `CallProvider`, `FakeCallProvider` (mặc định trong kiểm thử), `LiveKitCallProvider` (SDK máy chủ, mã vào phòng ngắn hạn, webhook có ký), `CallSession`, `CallParticipant`, `CallProviderEvent`, chuông – nhỡ – từ chối, họp nhanh từ đối tượng, cấu hình nhà cung cấp (`TAT` mặc định, `LIVEKIT_CLOUD` cần văn bản đồng ý), cờ tài khoản ngoài `externalChat`, `externalDirectChat`, `externalCalls` (sau M29-2, M29-4). Kiểm thử 11, 12, 13.
- **M29-10** Gọi — màn hình: chuông, trong cuộc gọi (lưới, tắt tiếng, camera, chia sẻ màn hình trên máy tính, rời), thanh "đang có cuộc gọi", nút "Trao đổi", "Họp nhanh" trên các đối tượng, chế độ giả lập, cảnh báo nhà cung cấp ngoài, Quản trị → Liên lạc (kiểm tra kết nối) (sau M29-9, M29-6).
- **M29-11** Ghi âm, ghi hình và lưu trữ: thông báo trước khi ghi, cờ đang ghi cho người vào sau, ghi qua nhà cung cấp (giả lập + Egress), lưu vào kho M28 `HAN_CHE` với chỉ định người có mặt, thư mục mẫu mới; thời hạn lưu tin nhắn (tiến trình hằng ngày, giữ tin đã gắn căn cứ); bảng kê dữ liệu cá nhân M8-3, xuất và xóa theo yêu cầu; nhật ký truy cập (sau M29-9, M28-1). Kiểm thử 14, 15, 16.

## 10. Điểm cần 368 xác nhận
1. **Phương án máy chủ gọi** cho bản chạy thử (mục 8: máy chủ ảo tại Việt Nam, máy tại trụ sở có IP tĩnh, hay LiveKit Cloud có văn bản đồng ý); ai chịu chi phí và quản lý máy.
2. **Nhóm tự gom**: mỗi dự án một nhóm điều hành, mỗi phòng một nhóm — có đúng nhu cầu không; vai trò nào vào nhóm dự án (đề xuất mọi vai trò nội bộ trừ thủ kho; đội trưởng có vào không).
3. **Tài khoản ngoài** (tư vấn giám sát, chủ đầu tư, thầu phụ) có được nhắn tin, gọi trong phần mềm không (mặc định tắt cả ba cờ).
4. **Thu hồi tin nhắn**: thời hạn (mặc định 24 giờ); thu hồi là xóa hẳn nội dung (mặc định) hay công ty cần giữ bản gốc để đối chiếu.
5. **Thời hạn lưu tin nhắn** (mặc định giữ mãi) — 368 có quy định nội bộ không.
6. **Ghi âm, ghi hình**: có cho phép không (mặc định tắt); ai được bật (mặc định ban giám đốc, giám đốc dự án); bản ghi giữ bao lâu.
7. **Thông báo đẩy có hiện nội dung tin không** (mặc định không, vì đi qua dịch vụ đẩy của hãng điện thoại ở nước ngoài).
8. **Giờ yên lặng** mặc định 22:00–06:00 có hợp không.
9. **Bản đồ** cho tin vị trí: bản này chỉ hiện tọa độ và mở ứng dụng bản đồ của máy; có muốn hiện bản đồ trong phần mềm (cần chọn dịch vụ bản đồ, có thể gửi tọa độ ra ngoài) không.
10. **Nội dung thông báo xử lý dữ liệu** hiện khi mở phân hệ lần đầu: pháp chế 368 soạn.
11. **Số người tối đa** một cuộc gọi (mặc định 16 video, 50 thoại) và băng thông thực tế ở công trường để đo thử.

## 11. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/46` M8: `ExternalAccessSetting` thêm `externalChat`, `externalDirectChat`, `externalCalls` (mặc định tắt); đường dẫn và sự kiện WebSocket cho phép tài khoản ngoài khai báo ở `external-access.ts`; bảng kê dữ liệu cá nhân M8-3 thêm các bảng liên lạc — M29-9, M29-11.
- `docs/41` M2: hàng đợi khi mất mạng của nhật ký có thể tách phần chung (khóa đồng bộ, lưu ảnh IndexedDB, gửi lại) thành mô-đun dùng chung với tin nhắn — M29-7 (không đổi hành vi của nhật ký; bài kiểm thử cũ của nhật ký phải vẫn đạt).
- `docs/61` M28: cây mẫu thêm thư mục "Ghi âm, ghi hình cuộc họp" (công ty và dự án); tài liệu kho và mục văn thư có nút "Trao đổi", "Họp nhanh" — M29-11, M29-10.
- `docs/46` M10, `docs/53` M20: chi tiết tồn tại, hỏi đáp, đề trình, việc thêm nút "Trao đổi", "Họp nhanh" và dòng thời gian nhận "Căn cứ từ tin nhắn", "Họp nhanh" — M29-8, M29-10 (dùng loại sự kiện có sẵn của dòng thời gian nếu có, không thì thêm loại mới).
- `docs/60`: menu thêm mục "Tin nhắn" đầu nhóm "Văn phòng" có số chưa đọc; thanh dưới điện thoại thêm "Tin nhắn" (cân lại cùng ghi chú của M26-2 về ô "Hôm nay") — luồng A ghi vào ghi chú triển khai `docs/60` khi làm M29-6, M29-7.
- `docs/10`: thêm đề xuất PL-75, PL-76 (đã thêm trong việc DS-13).
- `docs/33`: luồng A ghi `@nestjs/websockets`, `ws`, `web-push`, SDK máy chủ và SDK trình duyệt của LiveKit khi dùng (kiểm LICENSE đúng phiên bản).

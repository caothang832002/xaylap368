# 73. Đề xuất tính năng sau khi xem trang giới thiệu SIGNAX (10/12/2026)

Chủ dự án gửi trang signax.io (bộ sản phẩm DOCS, FORMS, INSPECTION, TOOLS, DASHBOARD và các dịch vụ số). Tài liệu này chỉ ghi Ý TƯỞNG chức năng rút ra từ phần giới thiệu công khai của họ, đối chiếu với cái ta đã có. Không chép chữ, hình, bố cục hay nhận diện của họ (quy tắc chung của dự án).

## Đã có sẵn trong phần mềm 368

Kho hồ sơ có phiên bản, phân quyền, chia sẻ có hạn (M28); luồng duyệt và ký số (TN-7); nhật ký, biên bản nghiệm thu, hồ sơ hoàn thành (M3, M4, M25); nói để nhập (HS-1); ảnh 360 (TN-15); xem mô hình IFC (TN-8); tem QR (TN); đường găng và nhập tiến độ XER/XML; bảng điều hành trên điện thoại; trợ lý AI; cài tại máy chủ của khách.

## Việc đề xuất làm thêm (mã SX-)

| Mã | Ý tưởng | Vì sao hợp với 368 |
|---|---|---|
| SX-1 | Ghim lỗi an toàn, vệ sinh, chất lượng ngay trên ảnh 360, tạo phiếu khắc phục giao người và hạn | Cán bộ an toàn soát công trường từ văn phòng |
| SX-2 | Điểm chụp cố định gắn trên mặt bằng; xem ảnh 360 theo ngày; đặt hai ngày cạnh nhau để so trước và sau | Chứng minh công việc bị che khuất, giải trình gia hạn, phát sinh |
| SX-3 | Biên bản bàn giao dở dang giữa tổ đội hoặc thầu phụ: chốt khối lượng đã làm, còn lại, vật tư thiết bị để lại, kèm ảnh | Tránh tranh chấp khối lượng khi đổi đội |
| SX-4 | Tem QR vị trí (trụ, nhịp, lý trình): quét mở ảnh, bản vẽ, hồ sơ, lỗi đang mở của đúng vị trí đó | Tra nhanh ngoài hiện trường |
| SX-5 | Album chia sẻ cho chủ đầu tư, tư vấn giám sát: chọn ảnh 360 và ảnh thường theo đợt, gửi đường dẫn có hạn, không cần tài khoản | Họp giao ban, xác nhận khối lượng thanh toán |
| SX-6 | Bảng "mức sẵn sàng hồ sơ" theo gói nghiệm thu, thanh toán: thiếu gì, ai đang giữ, quá hạn bao lâu, thời gian duyệt trung bình | Lãnh đạo thấy hồ sơ tắc ở đâu trước khi chậm thanh toán |
| SX-7 | Trình tạo biểu mẫu và sổ theo dõi riêng của 368 không cần lập trình (trường, bắt buộc, luồng duyệt), dùng lại danh mục gốc | Biểu mẫu nội bộ 368 là cấu hình, không viết cứng |
| SX-8 | So sánh hai phiên bản bản vẽ PDF (chồng lớp, tô chỗ khác), ghi chú và đánh dấu ngay trên bản vẽ | Kiểm bản vẽ thi công đổi gì giữa các lần phát hành |
| SX-9 | Tô màu tiến độ trên mô hình IFC theo trạng thái cấu kiện (chưa làm, đang làm, đã nghiệm thu), bóc khối lượng đã nghiệm thu từ mô hình để đối chiếu thanh toán | Chỉ làm khi 368 có mô hình BIM |
| SX-10 | Báo cáo tuần 15 phút: kỹ sư hiện trường điền nhanh khối lượng theo hạng mục trên điện thoại, tự cộng vào kế hoạch so với thực tế và dự báo ngày xong | Số liệu tiến độ đến từ hiện trường, không gõ lại |
| SX-11 | Nhận ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt | Công trình tuyến dài của 368 |
| SX-12 | Lưu tệp trên kho kiểu S3 đặt tại máy chủ của khách (tùy chọn cấu hình) | 368 muốn giữ dữ liệu tại chỗ |
| SX-13 | Nhật ký không sửa lùi ngày: mọi sửa, duyệt, ký có dấu vết; báo cáo ai sửa gì khi nào cho từng hồ sơ | Phần lớn đã có ở nhật ký hệ thống; bổ sung màn hình xem theo hồ sơ |

GY-0023b (SX-4, phiếu góp ý GY-0023): tem vị trí gắn thẳng được biên bản nghiệm thu lập ở mục Nghiệm thu (loại mục `NGHIEM_THU`). Chỉ gắn tay, không tự ghép theo hạng mục. Quyền xem như khi mở biên bản; biên bản đã hủy không hiện khi quét; bản đã ký bị phiên bản mới đã ký thay thì vẫn hiện, ghi rõ đã bị thay (PL-16).

Không làm: bộ cài thêm cho Revit, Navisworks, AutoCAD; dịch vụ quét laser. Đó là phần mềm và dịch vụ khác loại, 368 chưa cần.

## Giao diện

Chủ dự án thích phong cách trang đó (nền tối xanh đêm, nút bo tròn hẳn, viền bo lớn, chuyển động mượt). Ta KHÔNG sao chép giao diện của họ; việc GD-16 làm chế độ tối và bộ bo góc, nút, hiệu ứng theo tinh thần hiện đại đó bằng bảng màu và thành phần riêng của 368.

## SX-3 — biên bản bàn giao dở dang (phần máy chủ đã làm 10/12/2026)

Quyết định của luồng A khi làm (đặc tả chỉ có một dòng ý tưởng, chủ dự án dặn không hỏi lại):

- **Hai bên**: mỗi bên là một tổ đội (danh mục tổ đội M13) hoặc một hợp đồng giao thầu của dự án; bên giao khác bên nhận.
- **Dòng khối lượng**: chọn dòng BOQ hoặc nhập tay nội dung. Bên giao là hợp đồng giao thầu và dòng có mã dòng BOQ thì *khối lượng giao* lấy từ phiên bản hiệu lực của hợp đồng đó (khớp mã dòng hoặc dòng cha), không cho nhập tay số khác. Bên giao là tổ đội thì khối lượng giao nhập tay (có thể bỏ trống). *Còn lại = giao − đã làm*. Đã làm vượt khối lượng giao thì **cảnh báo, không chặn** (có thể có phụ lục, phát sinh chưa vào hợp đồng). Khối lượng 4 chữ số lẻ, không dùng số thực. Không hiện đơn giá, tiền.
- **Vật tư, thiết bị để lại**: loại, tên, đơn vị, số lượng, tình trạng.
- **Ảnh**: đính kèm tệp loại `WipHandover`; chỉ thêm khi biên bản chưa khóa. Số ảnh tối thiểu khi trình là cấu hình (mặc định 1).
- **Luồng**: Nháp → Trình → Chờ xác nhận → bên giao và bên nhận xác nhận (người trong phần mềm ghi nhận, kèm tên người đại diện của bên; **hai bên do hai người khác nhau ghi nhận**) → Đã xác nhận, khóa (không sửa, không hủy, không thêm ảnh). Trả lại (bắt buộc lý do) về nháp và xóa các xác nhận đã có. Hủy (bắt buộc lý do) khi chưa xác nhận xong. Mọi bước ghi nhật ký hệ thống.
- **Quyền mới**: `BAN_GIAO_DO_DANG_LAP` (chỉ huy trưởng, giám đốc dự án, kỹ thuật hiện trường), `BAN_GIAO_DO_DANG_XAC_NHAN` (chỉ huy trưởng, giám đốc dự án, đội trưởng), `BAN_GIAO_DO_DANG_CAU_HINH` (ban giám đốc, quản trị). Xem theo quyền xem dự án. Tài khoản ngoài (thầu phụ) chưa tự xác nhận được.
- **Mẫu biên bản**: tiêu đề, câu cuối là cấu hình `banGiaoDoDang`, ghi `CHUA-DOI-CHIEU` cho đến khi có mẫu của 368.
- **Không làm**: biên bản đã xác nhận KHÔNG tự sửa kỳ thanh toán, hợp đồng hay khối lượng giao của tổ đội mới; chỉ là căn cứ đối chiếu khi quyết toán với thầu phụ.
- **API**: `GET/POST du-an/:id/ban-giao-do-dang` (lọc `?hopDongId=`), `GET/PUT ban-giao-do-dang/:id`, `POST ban-giao-do-dang/:id/trinh | xac-nhan {ben: GIAO|NHAN, nguoiDaiDien} | tra-lai {lyDo} | huy {lyDo}`, `GET/PUT cau-hinh/ban-giao-do-dang`.
- **Màn hình** (SX-3b, xong 10/12/2026): mục menu Hợp đồng và tiền → *Bàn giao dở dang* (theo dự án) và thẻ *Bàn giao dở dang* trong hợp đồng giao thầu (lọc theo hợp đồng; lập mới thì bên giao điền sẵn là hợp đồng đó). Form chọn bên giao, bên nhận; bên giao là hợp đồng giao thầu thì chọn dòng BOQ của hợp đồng (ô khối lượng giao ẩn, máy chủ tự lấy), bên giao là tổ đội thì nhập tay (không có BOQ riêng của tổ đội để chọn). Còn lại, cảnh báo vượt do máy chủ trả. Nút theo `thaoTac`; xác nhận một bên hỏi tên người đại diện. Bản in theo cấu hình (tiêu đề, câu cuối), ghi rõ mẫu `CHUA-DOI-CHIEU`. Quản trị → *Bàn giao dở dang* sửa cấu hình mẫu (`BAN_GIAO_DO_DANG_CAU_HINH`).

## SX-5 — album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát (phần máy chủ đã làm 10/12/2026)

Quyết định của luồng A2 khi làm (đặc tả chỉ có một dòng ý tưởng, chủ dự án dặn không hỏi lại):

- **Không có đường dẫn công khai.** Dòng ý tưởng ghi "không cần tài khoản", nhưng M28-8 (docs/61 mục 3.9) đã chốt "không có liên kết công khai", và ảnh hiện trường có thể có hình người (PL-17, CHUA-DOI-CHIEU). Vì vậy album chỉ chia sẻ cho **tài khoản ngoài** là chủ đầu tư, tư vấn giám sát **của đúng dự án**, có hạn, thu hồi được. Muốn đường dẫn không cần tài khoản thì chờ anh Cao Thắng quyết (đã ghi ở docs/01).
- **Album theo đợt**: tên, từ ngày – đến ngày, ghi chú. Ảnh ứng viên lọc theo đợt: ảnh 360 (TN-15, theo ngày chụp) và ảnh hiện trường (ảnh đính kèm nhật ký thi công, biên bản nghiệm thu, tồn tại và ảnh khắc phục; chia ngày theo giờ Việt Nam như TQ-4). Tệp khác loại (hợp đồng, báo giá, nhân sự), ảnh camera, ảnh dự án khác không vào album. Album không chép tệp, chỉ trỏ tới ảnh gốc; tối đa 300 ảnh.
- **Chia sẻ**: hạn bắt buộc, không quá `khoHoSo.chiaSeToiDaNgay` (cấu hình M28, mặc định 30 ngày); lý do bắt buộc; chọn "chỉ xem" hoặc "cho tải". Ảnh có bản in dấu (M22-6) thì người ngoài nhận bản in dấu; không trả tọa độ, người chụp, mã ảnh gốc.
- **Lưu vết ai xem**: mỗi lần tài khoản ngoài mở album, xem hoặc tải một ảnh ghi một dòng nhật ký truy cập nhóm `ALBUM_ANH_CHIA_SE_NGOAI` và tăng số lần mở; người quản lý album xem danh sách lượt xem. Lập album, thêm bớt ảnh, chia sẻ, thu hồi ghi nhật ký hệ thống.
- **Quyền mới** `ALBUM_ANH_CHIA_SE` (mặc định chỉ huy trưởng; người có `KHO_HO_SO_CHIA_SE` cũng làm được). Người xem được dự án thì xem album trong phần mềm.
- **API**: `GET/POST du-an/:id/album-anh`, `GET du-an/:id/album-anh/anh-ung-vien?tu=&den=`, `GET album-anh/:id`, `POST album-anh/:id/anh`, `DELETE album-anh/:id/anh/:itemId`, `GET album-anh/:id/anh/:itemId/tep`, `GET album-anh/:id/nguoi-nhan`, `POST album-anh/:id/chia-se`, `POST album-anh/chia-se/:shareId/thu-hoi`, `GET album-anh/:id/luot-xem`; phía tài khoản ngoài: `GET album-anh/duoc-chia-se`, `GET album-anh/duoc-chia-se/:shareId`, `GET album-anh/duoc-chia-se/:shareId/anh/:itemId/tep[?xem=1]`.
- **Màn hình** (việc SX-5b, 10/12/2026): mục menu "Album ảnh" (theo dự án, cạnh Ảnh 360; ai xem được dự án thì thấy, nút lập, thêm ảnh, chia sẻ chỉ hiện khi máy chủ báo `duocQuanLy`): danh sách album, lập album theo đợt, trang một album (lưới ảnh, ảnh gốc đã xóa có chữ báo, bỏ ảnh), hộp chọn ảnh theo đợt (mặc định khoảng ngày của album, ảnh thu nhỏ, ẩn ảnh đã có, chú thích từng ảnh), hộp chia sẻ (người nhận do máy chủ lọc, hạn chọn theo ngày = hết ngày giờ Việt Nam, lý do, chỉ xem / cho tải), bảng chia sẻ (trạng thái bằng chữ, thu hồi), bảng lượt xem. Tài khoản ngoài: mục riêng "Album được chia sẻ" (chỉ chủ đầu tư, tư vấn giám sát): danh sách, lưới ảnh, nút tải chỉ khi được cho tải.

## SX-7 — trình tạo biểu mẫu và sổ theo dõi nội bộ (phần máy chủ lõi đã làm 10/12/2026)

Quyết định của luồng A khi làm (đặc tả chỉ có một dòng ý tưởng, chủ dự án dặn không hỏi lại):

- **Phạm vi**: chỉ biểu mẫu, sổ theo dõi **nội bộ** của 368 (sổ theo dõi đổ bê tông, phiếu kiểm tra nội bộ…). Biểu mẫu pháp định (docs/10) **không** dựng bằng trình này và không cho tự sửa.
- **Định nghĩa** (toàn công ty): mã (chữ in hoa, số, gạch ngang; làm tiền tố số bản ghi `<MÃ>-0001`), tên, loại *Biểu mẫu* hoặc *Sổ theo dõi*, mô tả, đang dùng / ngừng dùng (không xóa). Mỗi trường: mã, tên, loại, bắt buộc, gợi ý. Loại trường: chữ, số (khối lượng 4 chữ số lẻ, lưu chuỗi, không số thực, có đơn vị), ngày, có/không, chọn một trong danh sách, **danh mục gốc** (hạng mục WBS của đúng dự án, tổ đội, đối tác — chọn từ danh mục có sẵn, máy chủ kiểm có thật). **Không có trường tiền**: chứng từ tiền đi qua phân hệ riêng.
- **Phiên bản**: đổi bộ trường hoặc vai trò được nhập thì lập phiên bản mới; bản ghi cũ giữ và được kiểm theo phiên bản lúc lập (không đổi nghĩa lùi). Đổi tên, ngừng dùng không lập phiên bản.
- **Quyền**: `BIEU_MAU_NOI_BO_CAU_HINH` (ban giám đốc, quản trị) lập, sửa định nghĩa. Ai được lập, sửa, hủy bản ghi là **cấu hình của từng biểu mẫu** (danh sách vai trò, áp ở dự án hoặc toàn công ty). Xem sổ theo quyền xem dự án. Tài khoản ngoài không dùng.
- **Bản ghi**: Nháp → Hủy (bắt buộc lý do; sổ mặc định ẩn bản ghi đã hủy, `?huy=1` để xem). Mọi thay đổi định nghĩa và bản ghi ghi nhật ký hệ thống.
- **API**: `GET/POST bieu-mau-noi-bo`, `GET/PUT bieu-mau-noi-bo/:id`, `GET/POST du-an/:id/bieu-mau-noi-bo/:bieuMauId/ban-ghi`, `GET/PUT ban-ghi-bieu-mau/:id`, `POST ban-ghi-bieu-mau/:id/huy {lyDo}`.
- **Luồng duyệt** (việc SX-7b, 10/12/2026): cờ `canDuyet` trên định nghĩa (cấu hình của từng biểu mẫu, mặc định tắt; đổi không lập phiên bản mới). Bật thì bản ghi đi luồng duyệt chung M14, loại chứng từ `BIEU_MAU_NOI_BO` (không có số tiền): Nháp → *Chờ duyệt* (người giữ vai trò được nhập trình) → *Đã duyệt* (duyệt xong mọi cấp); trả lại (bắt buộc lý do) hoặc rút trình (bắt buộc lý do) về Nháp. Bản ghi chờ duyệt, đã duyệt bị khóa: không sửa, không hủy. Bảng hạn mức mặc định một cấp chỉ huy trưởng hoặc giám đốc dự án của dự án (người lập, người trình bị loại) — chưa phải quy chế của 368, sửa ở bảng hạn mức. Tắt cờ sau đó: bản ghi đã duyệt vẫn khóa, bản nháp không trình được nữa. API: `POST ban-ghi-bieu-mau/:id/trinh-duyet`, `…/duyet {thayCho?, yKien?, nhanh?, viecKiem?}`, `…/tra-lai {lyDo, thayCho?}`, `…/rut-trinh {lyDo}`.
- **Màn hình thiết kế** (việc SX-7c, 10/12/2026): Quản trị → thẻ *Biểu mẫu nội bộ* (quyền `BIEU_MAU_NOI_BO_CAU_HINH`): danh sách (mã, tên, loại, phiên bản, số trường, cần duyệt, đang dùng), lập, sửa, ngừng dùng / dùng lại (không xóa). Soạn trường: tên (gợi ý mã không dấu từ tên), mã, loại, bắt buộc, đơn vị (loại số), lựa chọn mỗi dòng một mục (loại chọn), danh mục gốc (loại danh mục), gợi ý; thêm, xóa, lên, xuống. Vai trò được nhập chọn trong các vai trò nội bộ. Mã và loại biểu mẫu không đổi sau khi lập. Đổi bộ trường hoặc vai trò thì màn hình báo trước sẽ lập phiên bản mới; danh sách các phiên bản (ngày lập, số trường). Chưa xem được bộ trường của phiên bản cũ (máy chủ chưa có API).
- **Sổ theo dõi theo dự án** (việc SX-7d, 11/12/2026): mục menu *Sổ nội bộ* (theo dự án, ai xem được dự án thì thấy; trên điện thoại mở từ "Thêm"): chọn biểu mẫu đang dùng → bảng bản ghi (số, ngày lập, ba trường đầu, trạng thái), lập, sửa, hủy có lý do, *Xem cả bản ghi đã hủy*. Ô nhập theo loại trường (số gửi dạng chuỗi, không số thực; có/không; chọn; danh mục gốc chọn từ hạng mục của dự án, tổ đội, đối tác — không tải được danh mục thì báo). Nút lập, sửa, hủy, trình, rút trình theo `coTheLap`, `thaoTac` máy chủ trả. Biểu mẫu cần duyệt: Trình duyệt, Rút trình (lý do), Duyệt / Trả lại qua hộp nhánh và luồng duyệt chung, hiện lý do trả lại; Chờ tôi duyệt mở thẳng bản ghi. **Xuất Excel** `GET du-an/:id/bieu-mau-noi-bo/:bieuMauId/ban-ghi/xuat-excel[?huy=1]`: cột số, ngày lập (giờ Việt Nam), trạng thái, phiên bản, các trường của phiên bản hiện hành rồi trường chỉ có ở phiên bản cũ (ô trống khi bản ghi lập theo phiên bản không có trường đó), lý do hủy / trả lại; số giữ chuỗi 4 chữ số lẻ; danh mục ra tên; ghi rõ không phải biểu mẫu pháp định; ghi nhật ký hệ thống. Không coi là xuất nhạy cảm (không có trường tiền).

## SX-8 — so sánh chồng lớp hai phiên bản PDF và ghi chú trên bản vẽ (đã làm 10/12/2026)

Quyết định của làn C khi làm (đặc tả chỉ có một dòng ý tưởng, chủ dự án dặn không hỏi lại):

- **Chồng lớp theo lớp chữ, không tô theo điểm ảnh.** pdfjs-dist 4.10.38 (Apache-2.0, đã ghi ở docs/33) chỉ đọc `getTextContent`. Không vẽ trang PDF vì `@napi-rs/canvas` còn `CHUA-DOI-CHIEU` (docs/33). Không thêm thư viện. Không OCR. Không chép chữ, hình hay giao diện của trang giới thiệu SIGNAX.
- **Tọa độ** là phần vạn của trang (0 = mép trái / mép trên, 10000 = mép phải / mép dưới), số nguyên, cùng quy ước với ghim bản vẽ. Gốc PDF (góc dưới-trái) được đổi sang gốc trên-trái.
- **Chỗ khác**: cùng một chuỗi chữ (gộp khoảng trắng, phân biệt hoa thường). Cách nhau không quá 200 phần vạn thì coi là cùng chỗ. Xa hơn là *dời* (tô ở vị trí bản mới, kèm chỗ cũ). Chữ chỉ có ở bản cũ là *mất*, chỉ có ở bản mới là *thêm*. Trang thừa không có chữ thì tô cả trang. Chỉ so 30 trang đầu và 2000 mảnh chữ đầu mỗi trang.
- **Nói thẳng giới hạn**: PDF không có lớp chữ (bản quét) thì không tô chỗ khác. Có chữ nhưng không thấy khác thì nói rõ nét vẽ ngoài lớp chữ không được tô. Khác khổ giấy thì vị trí tính theo phần trăm từng trang. Luôn ghi tệp gốc không bị sửa.
- **Không lưu kết quả so sánh, không ghi nhật ký** khi xem. Không sửa byte của PDF (PL-07).
- **Ai xem được dự án thì so được** (kể cả thủ kho). Hai phiên bản phải thuộc đúng bản vẽ; chọn cùng một phiên bản thì từ chối. Thiếu tệp PDF (kể cả chỉ có DWG) thì từ chối, không so. PDF hỏng thì báo không đọc được lớp chữ. Dự án khác thì 404.
- **Ghi chú và đánh dấu là lớp riêng** (`DrawingMarkup`), không dùng ghim (ghim bắt buộc gắn tồn tại hoặc hỏi đáp). Loại: ghi chú (bắt buộc chữ), khung, tô vùng (cạnh ít nhất 50 phần vạn, không tràn trang), mũi tên (hai đầu, dài ít nhất 50 phần vạn). Màu: đỏ, vàng, xanh, xanh đậm. Nằm trên bản vẽ, kể cả bản đã duyệt; không đổi mã băm tệp.
- **Quyền**: thêm giống ghim (`BAN_VE_SUA` hoặc `TON_TAI_MO` hoặc `DE_TRINH_LAP`). Xóa: người tạo hoặc người có `BAN_VE_DUYET`. Không thêm quyền mới. Tài khoản ngoài không được gọi các đường dẫn này.
- **API**: `GET ban-ve/:id/so-sanh-pdf?phienA=&phienB=`, `GET/POST ban-ve/phien-ban/:revisionId/danh-dau`, `DELETE danh-dau-ban-ve/:id`. Thêm và xóa đánh dấu ghi nhật ký hệ thống.
- **Màn hình**: trong chi tiết bản vẽ, thêm mục *So sánh chồng lớp (tô chỗ khác)* bên cạnh mục đặt cạnh nhau đã có. Ghi chú mở khi bấm *Ghi chú và đánh dấu* trên từng phiên bản. Chưa mở thì không gọi API. Người chỉ xem thì thấy danh sách, không thấy công cụ vẽ.

## SX-12 — lưu tệp trên kho kiểu S3 đặt tại máy chủ của khách (phần lõi đã làm 11/12/2026)

Quyết định của luồng A khi làm (đặc tả chỉ có một dòng ý tưởng, chủ dự án dặn không hỏi lại):

- **Bật bằng biến môi trường của máy chủ**, không viết cứng, không lưu ở CSDL: `FILE_STORE=s3`, `S3_ENDPOINT` (ví dụ `http://10.0.0.5:9000`), `S3_BUCKET`, `S3_REGION` (mặc định `us-east-1`), `S3_PREFIX` (tùy chọn, để dùng chung thùng), `S3_PATH_STYLE` (mặc định `true` như MinIO; `false` thì dùng kiểu tên miền), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. Để trống `FILE_STORE` (hoặc `local`) thì như cũ: tệp chỉ ở thư mục `UPLOAD_DIR`.
- **Khóa truy cập** chỉ nằm ở biến môi trường của máy chủ 368: không vào kho mã, không vào CSDL, không trả qua API, thông báo lỗi chỉ nêu tên biến hoặc mã lỗi của kho.
- **Cách lưu khi bật S3**: mỗi tệp ghi vào thư mục (bản đệm, đọc nhanh) và kho S3 (bản giữ lâu dài tại máy chủ của công ty). Ghi S3 hỏng thì bỏ bản vừa ghi ở thư mục và báo lỗi — không nhận tệp chỉ nằm một nơi. Đọc: có ở thư mục thì dùng; mất (cài lại máy, hỏng đĩa) thì lấy từ S3 và ghi lại bản đệm. Xóa: xóa cả hai nơi.
- **Không thêm thư viện**: ký yêu cầu theo chuẩn AWS Signature Version 4 bằng `node:crypto` (kiểm bằng ví dụ chuẩn công bố của AWS), gửi bằng `fetch` có sẵn của Node. Chỉ dùng bốn thao tác ghi, đọc, xóa một đối tượng nên chạy được với MinIO, Ceph, Garage hay dịch vụ S3 thương mại.
- **Phạm vi phần lõi**: tệp đính kèm chung (`/tep`: tải lên, tải về, bản in dấu, xóa) và hàm lưu tệp hồ sơ `storeUpload`. Các phân hệ khác còn đọc, ghi thẳng thư mục (kho hồ sơ M28, ghi âm, camera, góp ý…) — chuyển dần ở việc SX-12b, cùng lệnh chép tệp cũ sang S3 và màn hình Quản trị.
- **Quyền mới** `LUU_TEP_CAU_HINH` (toàn công ty, mặc định chỉ Quản trị). API: `GET quan-tri/luu-tep` (kiểu kho, địa chỉ, thùng, đã đặt khóa hay chưa, lỗi cấu hình — không có khóa), `POST quan-tri/luu-tep/kiem-tra` (ghi, đọc lại, xóa một tệp thử ở `_kiem-tra/`; ghi nhật ký hệ thống).

### SX-12b — các phân hệ còn lại, chép tệp cũ, màn hình (làm 11/12/2026, luồng A2)

- **Mọi phân hệ đi qua lớp kho tệp**: kho hồ sơ M28 (lưu một lần, hủy tệp, chia sẻ, trích chữ, tìm theo nghĩa), trò chuyện, góp ý (kể cả lệnh xuất hộp thư), camera (ảnh sự kiện, xóa ảnh hết hạn), ảnh 360, ảnh flycam, album, mô hình IFC, báo cáo xuất, báo cáo định kỳ, ký số, nhân sự, đào tạo, đấu thầu, năng lực, kế toán, nhập tiến độ, cổng nhà cung cấp, cổng tài khoản ngoài, hồ sơ hoàn công, chất lượng, an toàn, công cụ. Hàm dùng chung: `storeFile`, `readStoredFile` (không có tệp thì lỗi mã ENOENT như đọc thư mục, để các chỗ cũ giữ nguyên thông báo), `deleteStoredFile`. Bài kiểm thử chặn mã mới gọi thẳng `uploadDir()`.
- **Ngoại lệ**: ảnh thu nhỏ (`thu-nho/`) là bản suy ra, tạo lại được từ ảnh gốc, chỉ để ở thư mục.
- **Lệnh chép tệp cũ**: `npm run luu-tep:chep-len-s3 -w app/server` (sau khi build; cần `FILE_STORE=s3` và các biến `S3_*`, không cần CSDL). Đi theo thứ tự tên, mỗi lô (mặc định 50, `--lo`) ghi tiến độ vào `<UPLOAD_DIR>/.chep-len-s3.json`; `--toi-da N` dừng sau N tệp; `--tiep` đi tiếp từ chỗ dừng. Tệp đã có trên S3 (hỏi bằng HEAD) thì bỏ qua, nên chạy lại không chép trùng; tệp lỗi lần trước được chép khi chạy lại từ đầu. Bỏ qua `thu-nho/`, `_kiem-tra/` và tệp tên lạ.
- **Màn hình** Quản trị → **Lưu tệp** (quyền `LUU_TEP_CAU_HINH`): kiểu lưu, địa chỉ, thùng, vùng, tiền tố, khóa đã đặt hay chưa (không bao giờ hiện khóa), lỗi cấu hình, tiến độ lần chép gần nhất (tối đa 10 tệp lỗi), nút *Kiểm tra kết nối*. `GET quan-tri/luu-tep` trả thêm `chepLenS3`. Màn hình chỉ xem; đổi cấu hình là việc của người cài máy chủ.

## SX-9 — tô màu tiến độ trên mô hình IFC, bóc khối lượng đã nghiệm thu để đối chiếu (làm 11/12/2026, luồng A2)

Quyết định của luồng A2 khi làm (đặc tả chỉ có một dòng ý tưởng, chủ dự án dặn không hỏi lại). Tính năng chỉ có tác dụng khi dự án có mô hình IFC (TN-8) và đã gắn cấu kiện với công việc tiến độ; không có mô hình thì không hiện gì.

- **Trạng thái cấu kiện** lấy từ các công việc tiến độ đã gắn (TN-8): *Đã nghiệm thu* > *Làm xong, chưa nghiệm thu* (100% hoặc có ngày kết thúc thực tế) > *Đang làm* (có % thực tế hoặc ngày bắt đầu thực tế) > *Chưa làm*; cấu kiện không gắn việc nào là *Chưa gắn tiến độ*. Cấu kiện gắn nhiều việc: mọi việc đã nghiệm thu mới là đã nghiệm thu; mọi việc xong trở lên là xong; mọi việc chưa làm là chưa làm; còn lại là đang làm.
- **% thực tế** lấy bằng đúng hàm tình hình thực hiện của M12-3 (không có cách tính thứ hai). **Đã nghiệm thu** lấy bằng hàm lũy kế của M3: biên bản đã ký, đạt hoặc đạt có điều kiện, không tính nghiệm thu nội bộ, bản cũ đã có phiên bản mới được ký thì không tính, chỉ biên bản có ngày đến ngày xem. Việc có dòng BOQ: lũy kế nghiệm thu của hợp đồng phủ đủ khối lượng kế hoạch của mọi dòng; một dòng BOQ gắn nhiều việc thì chia cho việc bắt đầu sớm hơn trước (quy ước, vì biên bản không ghi công việc tiến độ; ghi rõ trên màn hình). Việc không có dòng BOQ: có biên bản được tính của đúng hạng mục (và đúng hợp đồng của bản tiến độ). Việc tóm tắt: mọi việc con đã nghiệm thu.
- **Màu** cố định trong mã (xám nhạt mờ: chưa gắn; xám: chưa làm; vàng: đang làm; xanh dương: làm xong; xanh lá: đã nghiệm thu). Không phải quy chế của 368 nên không làm cấu hình.
- **Bóc khối lượng** đọc bộ khối lượng của cấu kiện trong tệp IFC (IfcElementQuantity: dài, diện tích, thể tích, trọng lượng, số lượng — các phần mềm thiết kế xuất khi bật "base quantities"), đổi về m, m², m³, kg theo đơn vị của dự án IFC (ví dụ mm của Revit). Đơn vị không phải hệ mét (foot, inch) thì bỏ qua và báo số khối lượng bỏ qua. Không qua số thực: cộng bằng số nguyên rồi làm tròn 4 chữ số lẻ (nửa lên). Hai bộ khối lượng của cùng cấu kiện trùng tên khối lượng thì chỉ lấy một.
- **Hiện**: nhóm theo loại cấu kiện và tên khối lượng — toàn mô hình, đã gắn tiến độ, đã nghiệm thu; và theo từng công việc — khối lượng mô hình của các cấu kiện gắn việc đó cạnh khối lượng BOQ kế hoạch và đã nghiệm thu (chia về việc). **Chỉ để đối chiếu**: không thay số nghiệm thu, không tự sửa nghiệm thu, thanh toán, tiến độ; không có đơn giá, tiền.
- **Quyền**: ai xem được dự án thì xem được (chỉ đọc, không ghi nhật ký). Dự án khác 404.
- **API**: `GET mo-hinh/:id/tien-do?ngay=` (trạng thái, màu từng cấu kiện đã gắn, chú thích và số cấu kiện theo trạng thái), `GET mo-hinh/:id/boc-khoi-luong?ngay=` (đọc tệp IFC khi gọi).
- **Màn hình**: trang chi tiết mô hình có khối *Tiến độ trên mô hình* (xem tại ngày, chú thích màu, ô *Tô màu theo tiến độ trên bộ xem 3D*, bảng cấu kiện đã gắn) và *Bóc khối lượng từ mô hình (để đối chiếu)* (bấm nút mới đọc tệp). Bộ xem 3D tô lại khối theo màu, khối chưa gắn xám nhạt mờ; bỏ chọn thì trả màu theo tệp.
- **Chưa làm**: ghép tự động cấu kiện với dòng BOQ (không có mã chung giữa mô hình và BOQ); khối lượng của cấu kiện ngoài 400 khối đầu bộ xem vẽ vẫn có trong bảng nhưng không tô trên bộ xem (giới hạn cũ của TN-8).

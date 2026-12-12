# Thư viện mã nguồn mở có thể dùng lại

Lập 27/11/2026 sau khi khảo sát. Mục đích: không tự viết lại thứ đã có sẵn và tốt, nhưng không để giấy phép của thư viện ràng buộc phần mềm của mình.

## Quy tắc giấy phép (bắt buộc với cả hai luồng)
- **Được dùng:** MIT, Apache-2.0, BSD, ISC, MPL-2.0 (MPL: không sửa trực tiếp tệp của thư viện).
- **Không đưa vào sản phẩm:** GPL, AGPL, SSPL và các giấy phép "phi thương mại". Chỉ được đọc để học ý tưởng chức năng, không chép mã.
- **LGPL:** chỉ dùng dạng dịch vụ hoặc tiến trình tách rời, không sửa mã thư viện; ghi rõ trong đặc tả.
- Trước khi thêm một thư viện: mở tệp LICENSE của đúng phiên bản định dùng để kiểm lại (giấy phép có thể đổi giữa các phiên bản), ghi tên, phiên bản, giấy phép vào `docs/33-danh-sach-thu-vien.md` (tạo khi cần). Chưa kiểm được thì ghi `CHUA-DOI-CHIEU` và không dùng.
- Mọi thư viện AI/OCR chạy trong máy chủ của mình, mặc định không gửi dữ liệu ra ngoài (theo lớp AI đã có).

## Ứng viên theo phân hệ (cần kiểm lại giấy phép khi dùng)
| Nhu cầu | Ứng viên | Giấy phép ghi nhận 27/11 | Ghi chú |
|---|---|---|---|
| Biểu đồ Gantt (M12-4) | SVAR React Gantt (bản mã nguồn mở), Frappe Gantt, gantt-task-react | MIT | SVAR hợp React, có phụ thuộc và kéo thả; tính năng tự xếp lịch nằm ở bản trả tiền, không dùng |
| Đọc tệp Microsoft Project .mpp, Primavera .xer (M12) | MPXJ (joniles/mpxj) | LGPL theo trang dự án — phải kiểm lại | Thư viện Java, có gói Python và .NET; nếu dùng thì chạy thành tiến trình chuyển đổi tách rời. Tệp XML của Microsoft Project (MSPDI) tự đọc được, không cần thư viện |
| Đọc phiếu giao hàng, hóa đơn bằng ảnh (DS-8) | PaddleOCR; mô hình tiếng Việt SenOCR-Vi | Apache-2.0 | Chạy tại chỗ; kết quả chỉ là đề xuất, người kiểm rồi mới ghi sổ |
| Đọc tệp mô hình IFC (BIM, việc TN-8) | web-ifc 0.0.81 (That Open Company) | MPL-2.0: dùng nguyên bản, không sửa mã của thư viện thì không phải công bố mã của mình; tệp WASM chép lúc dựng | xeokit là AGPL: không dùng nếu không mua giấy phép |
| Bộ xem 3D mô hình IFC và ảnh 360 (TN-8, TN-15) | three 0.187 | MIT | Chỉ tải khi bấm mở bộ xem |
| Tạo và đọc PDF để ký (TN-7, PL-16) | pdf-lib 1.17, @pdf-lib/fontkit 1.1 | MIT | |
| Kiểm chữ ký PAdES/CMS (TN-7, PL-16) | pkijs 4.0, asn1js 4.1 | BSD-3-Clause | Không kết luận giá trị pháp lý của chữ ký |
| Hỏi đáp bằng lời trên số liệu (DS-8) | Vanna | MIT, nhưng kho đã ngừng phát triển (lưu trữ 29/3/2026) | Không phụ thuộc; chỉ học cách làm: câu hỏi → truy vấn chỉ đọc qua lớp quyền của mình |
| Excel | ExcelJS (đang dùng hay chưa: xem package.json) | MIT | |
| Xem bản vẽ DXF trên trình duyệt (VC-6) | dxf-parser 1.1.2 | MIT (đã kiểm 11/12/2026, ghi docs/33) | Chỉ tải khi mở xem tệp DXF. DWG là định dạng đóng: không dùng thư viện đọc DWG (LibreDWG là GPL), DWG chỉ tải về |

## Tìm hồ sơ theo nghĩa (M28-13, 30/11)
- Ứng viên mô hình: **EmbeddingGemma 2** (Google DeepMind, mã trên Hugging Face `google/embeddinggemma-2`) — một mô hình đặt chữ, ảnh, âm thanh, video vào chung không gian véc-tơ, chạy tại chỗ.
- **Kết quả kiểm giấy phép (BƯỚC 0 của M28-13, luồng A, 06/12/2026):**
  - Thẻ mô hình chính thức (ai.google.dev/gemma/docs/embeddinggemma/model_card_2.md.txt) ghi **"License: Apache 2.0"**, liên kết tới tệp giấy phép Apache 2.0; điều kiện dùng kèm theo duy nhất là **"Deployments must adhere to the Gemma Prohibited Use Policy"** (chính sách cấm dùng vào mục đích xấu — không cấm thương mại, không đòi mở mã). Tin bài 05/12/2026 (mixed-news.com) xác nhận bản 2 bỏ "Gemma Terms of Use" của bản 1 và không còn khóa truy cập trên Hugging Face.
  - Bản 1 (`google/embeddinggemma-300m`) dùng **Gemma Terms of Use** — không phải giấy phép trong danh sách "Được dùng" ở trên → **không dùng bản 1**.
  - Kích thước 740 triệu tham số (chữ 270M, ảnh 170M, âm thanh 300M), véc-tơ 768 chiều (cắt được 512/256/128). Thẻ mô hình hướng dẫn chạy bằng sentence-transformers (Python, Apache-2.0); **không nói có bản ONNX** — tiến trình mô hình (việc M28-13c) dùng sentence-transformers, chạy tách rời.
  - Còn phải làm khi cài (việc M28-13c): mở tệp LICENSE trong kho `google/embeddinggemma-2` đúng bản tải về và ghi mã phiên bản vào `docs/33`; máy chạy tự động không tải được Hugging Face nên mục này còn `CHUA-DOI-CHIEU` cho đến lúc đó.
  - Kết luận: đạt quy tắc giấy phép ở trên (Apache-2.0) với điều kiện tuân thủ chính sách cấm dùng sai — ghi vào sổ chức năng AI `KHO_HO_SO_TIM_THEO_NGHIA`.
- Mã M28-13 không phụ thuộc mô hình cụ thể: giao diện `EmbeddingProvider` (`app/server/src/doc-store/semantic/provider.ts`), tiến trình mô hình gọi qua HTTP chỉ trên localhost. Đổi mô hình khác (ví dụ mô hình chữ – ảnh giấy phép MIT/Apache) không phải sửa phần tìm.
- Lưu véc-tơ: **pgvector** (giấy phép PostgreSQL) — máy chủ kiểm thử và bản chạy thử **chưa có** phần mở rộng này, nên bản M28-13 lưu véc-tơ mảng số thực và so bằng hàm SQL `xl_dot`; chuyển sang pgvector (chỉ mục HNSW) ở việc M28-13c khi máy chủ 368 cài được.
- Tham khảo chức năng (không lấy mã khi chưa kiểm giấy phép): DigUp (digup.arahim.dev), Semantra.
- **Bản cài thử trên máy demo (M28-13c, 07/12/2026, chủ dự án yêu cầu):** dùng phương án dự phòng, không dùng EmbeddingGemma 2 ở lần thử này (đổi sau được, không sửa phần tìm). Đối chiếu tệp tải về thật trên máy (thư mục log `tim-theo-nghia-giay-phep`):
  - `sentence-transformers/clip-ViT-B-32-multilingual-v1` bản `58edf8cada9e398793dca955574a48cbb7f18be2`: thẻ mô hình ghi `license: apache-2.0` — **đạt**.
  - `clip-ViT-B-32` (sentence-transformers) bản `327ab6726d33c0e22f920c83f2ff9e4bd38ca37f`: thẻ mô hình **không ghi giấy phép**; trọng số gốc OpenAI CLIP công bố giấy phép MIT trong kho github.com/openai/CLIP — **CHUA-DOI-CHIEU** (chưa mở tệp LICENSE của kho gốc đúng bản), cần đối chiếu trước khi cài cho 368. Ngày 12/12/2026 đã đọc tệp LICENSE của kho gốc github.com/openai/CLIP (nhánh main): "MIT License", "Copyright (c) 2021 OpenAI". Bản đóng gói lại của sentence-transformers vẫn không kèm tệp giấy phép riêng, nên giữ CHUA-DOI-CHIEU cho tới khi người cài trên máy chủ 368 đối chiếu bản tải về với kho gốc.
  - Ghi âm: `faster-whisper` 1.2.1 (MIT), `ctranslate2` 4.9.2 (MIT), mô hình `small` của faster-whisper (Systran, thẻ ghi MIT — CHUA-DOI-CHIEU, chưa chép thẻ về).
  - Thư viện: torch 2.15.0+cpu (BSD-3-Clause), sentence-transformers 5.7.0 (Apache-2.0), transformers 5.26.0 (Apache 2.0), opencv-python-headless 5.1.0.95 (Apache 2.0), pillow 13.0.0 (MIT-CMU). Python 3.12 (PSF) có sẵn trên máy.


## Gợi ý loại lỗi từ ảnh (AI-3b, 11/12/2026)
- Mã AI-3b chỉ gọi tiến trình mô hình trên chính máy chủ qua HTTP (`POST {diaChi}/phan-loai-anh`, chỉ nhận localhost; giao thức ở `app/server/src/ai/photo-label.ts`). Không thêm thư viện, không thêm mô hình vào kho.
- Ứng viên cho tiến trình mô hình (việc AI-3c): so ảnh với mô tả chữ của từng nhãn bằng cặp mô hình chữ – ảnh đang thử cho tìm theo nghĩa ở mục trên (`clip-ViT-B-32` cho ảnh, `clip-ViT-B-32-multilingual-v1` cho chữ tiếng Việt). Giấy phép: bản chữ đã đạt (apache-2.0); bản ảnh **CHUA-DOI-CHIEU** như ghi ở trên — phải mở tệp LICENSE đúng bản tải về trước khi bật cho 368.

## Phân tích camera công trường (DS-10) — đầu ghi Hikvision
368 dùng đầu ghi Hikvision (anh Cao Thắng báo 27/11; còn thiếu mã máy và số camera). Ba đường lấy dữ liệu, dùng theo thứ tự từ dễ đến khó:

1. **Sự kiện có sẵn của đầu ghi/camera qua ISAPI** (vượt vạch, vào vùng, đếm người, đọc biển số nếu máy hỗ trợ): máy phân tích nghe luồng sự kiện rồi chuyển về phần mềm. Không cần card đồ họa. Tùy đời máy và bản phần mềm của thiết bị — phải thử trên máy thật.
2. **Ảnh chụp theo giờ** qua ISAPI hoặc cắt từ luồng RTSP: cho ảnh tiến độ và ảnh tua nhanh.
3. **Tự phân tích luồng RTSP** (dùng luồng phụ độ phân giải thấp để nhận dạng): cho mũ, áo phản quang, máy hoạt động, đếm xe khi thiết bị không tự làm được.

| Nhu cầu | Ứng viên | Giấy phép ghi nhận 27/11 | Ghi chú |
|---|---|---|---|
| Bộ khung nhận luồng camera, vùng, phát sự kiện | Frigate (blakeblackshear/frigate) | MIT (tên và biểu trưng là nhãn hiệu, không dùng) | Chạy tách rời tại trụ sở, phát sự kiện qua MQTT/API; phần mềm 368 chỉ nhận sự kiện. Vốn làm cho nhà ở, cần thử với số camera lớn |
| Đếm theo vùng, đếm qua vạch, theo vết | Roboflow Supervision | MIT | Dùng khi tự viết bộ phân tích |
| Mô hình nhận dạng | RF-DETR (kiểm lại giấy phép từng cỡ mô hình), D-FINE, RT-DETR | Apache-2.0 — kiểm lại | **Không dùng** Ultralytics YOLO và các mô hình huấn luyện/xuất từ nó (AGPL-3.0) |
| Dữ liệu mũ, áo phản quang | Các bộ trên Roboflow Universe ghi CC BY 4.0 | CC BY 4.0 (ghi nguồn) | Phải tự huấn luyện lại bằng mô hình giấy phép thoáng và bổ sung ảnh công trường Việt Nam; bộ Construction-PPE của Ultralytics: kiểm giấy phép trước khi dùng |
| Chuyển tiếp luồng | go2rtc, MediaMTX | MIT | Giảm số kết nối vào đầu ghi |

Mật khẩu đầu ghi chỉ nằm trên máy phân tích tại trụ sở, không đưa vào kho mã hay phần mềm.

## Liên lạc nội bộ (DS-13)
| Nhu cầu | Ứng viên | Giấy phép ghi nhận 29/11 | Ghi chú |
|---|---|---|---|
| Gọi thoại, video, chia sẻ màn hình | LiveKit server và SDK (livekit/livekit, client-sdk-js, components-react) | Apache-2.0 — kiểm lại từng gói | Tự đặt máy chủ; có TURN sẵn; cần cổng UDP hoặc TURN/TLS 443; không chạy qua đường hầm Cloudflare hiện tại |

## Bản đồ Việt Nam theo tỉnh (GD-14b, 08/12/2026)
| Nhu cầu | Dùng | Giấy phép đã kiểm | Ghi chú |
|---|---|---|---|
| Ranh giới tỉnh và lãnh thổ có quần đảo Hoàng Sa, Trường Sa cho thẻ "Dự án theo tỉnh" | **Natural Earth** (kho nvkelso/natural-earth-vector, bản `5.2.0-pre`, commit `ca96624a`): `ne_10m_admin_1_states_provinces` (63 tỉnh cũ) và `ne_10m_admin_0_countries_vnm` (lãnh thổ theo quan điểm Việt Nam, có các đảo Hoàng Sa, Trường Sa) | **Phạm vi công cộng** (public domain) — đã đọc tệp `LICENSE.md` đúng bản tải về: dùng, sửa, phát hành kể cả thương mại, không cần xin phép | Tập lệnh `scripts/tao-ban-do-tinh.cjs` gộp 63 tỉnh cũ thành 34 đơn vị (bảng gộp theo Nghị quyết 202/2025/QH15, **CHUA-DOI-CHIEU**), gắn Hoàng Sa vào Đà Nẵng, Trường Sa vào Khánh Hòa, ghi kết quả vào `app/web/src/overview/vn-map-data.ts` (~17 KB). Phần mềm không cần thư viện bản đồ khi chạy |
| Gộp ranh giới, làm đơn giản đường (chỉ khi dựng lại dữ liệu) | mapshaper 0.6.102 | MPL-2.0 | Chạy một lần qua `npx`, **không** thêm vào package.json, không đi vào sản phẩm |
| Không dùng | Bộ `vn-all.geo.json` của Highcharts, dữ liệu GADM, các gói npm "vietnam-map-34-provinces" dựng từ hai nguồn đó | Highsoft giữ bản quyền; GADM cấm dùng thương mại | Gói ghi MIT nhưng dữ liệu gốc không phải MIT |

## Chỉ tham khảo chức năng, không lấy mã
ERPNext (GPL-3.0), OpenProject và bản BIM (GPL-3.0), OpenConstructionERP (AGPL-3.0), xeokit (AGPL-3.0).

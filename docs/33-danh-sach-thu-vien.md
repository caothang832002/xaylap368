# Danh sách thư viện đã thêm (theo `docs/32-thu-vien-ma-nguon-mo.md`)

Mỗi dòng: thư viện, đúng phiên bản đã cài, giấy phép đã đọc ở đâu, dùng vào việc gì. Thêm thư viện mới thì thêm dòng ở cuối.

| Thư viện | Phiên bản | Giấy phép | Đã kiểm ở đâu | Dùng cho | Việc |
|---|---|---|---|---|---|
| fast-xml-parser | 5.12.1 | MIT | tệp `LICENSE` trong gói | Đọc tệp XML tiến độ của Microsoft Project (chỉ ở máy chủ). Không nạp thực thể ngoài; phần mềm còn từ chối tệp có DOCTYPE, ENTITY trước khi đọc | M12-2 |
| strnum (đi kèm fast-xml-parser) | 2.5.1 | MIT | tệp `LICENSE` trong gói | Phụ thuộc gián tiếp | M12-2 |
| is-unsafe (đi kèm) | 2.0.3 | MIT | tệp `LICENSE` trong gói | Phụ thuộc gián tiếp | M12-2 |
| xml-naming (đi kèm) | 0.3.1 | MIT | tệp `LICENSE` trong gói | Phụ thuộc gián tiếp | M12-2 |
| fast-xml-builder (đi kèm) | 1.3.2 | MIT | tệp `LICENSE` trong gói | Phụ thuộc gián tiếp (phần ghi XML, phần mềm không dùng) | M12-2 |
| path-expression-matcher (đi kèm) | 1.6.2 | MIT | tệp `LICENSE` trong gói | Phụ thuộc gián tiếp | M12-2 |
| @nodable/entities (đi kèm) | 3.1.0 | MIT | gói **không có tệp LICENSE riêng**; giấy phép ghi ở `package.json` và mục "License" của `README.md` trong gói | Phụ thuộc gián tiếp (giải mã thực thể chuẩn như `&amp;`) | M12-2 |
| jpeg-js | 0.4.4 | BSD-3-Clause | tệp `node_modules/jpeg-js/LICENSE` (Copyright (c) 2014, Eugene Ware) | Đọc và ghi JPEG để tạo ảnh thu nhỏ thư viện ảnh hiện trường. Không phụ thuộc lúc chạy | TQ-4 |
| pngjs | 7.0.0 | MIT | tệp `node_modules/pngjs/LICENSE` (Copyright (c) 2015 Luke Page & Original Contributors; phần dẫn xuất Copyright (c) 2012 Kuba Niegowski) | Đọc PNG để tạo ảnh thu nhỏ. Không phụ thuộc lúc chạy | TQ-4 |
| @nestjs/websockets | 12.6.2 | MIT | tệp `node_modules/@nestjs/websockets/LICENSE` (Copyright (c) 2017-present Kamil Mysliwiec) | Kênh WebSocket nhắn tin nội bộ | M29-4 |
| @nestjs/platform-ws | 12.6.2 | MIT | tệp `node_modules/@nestjs/platform-ws/LICENSE` (Copyright (c) 2017-present Kamil Mysliwiec) | Gắn kênh WebSocket vào máy chủ HTTP của NestJS | M29-4 |
| ws | 8.23.0 | MIT | tệp `node_modules/ws/LICENSE` (Copyright (c) 2011 Einar Otto Stangvik; Copyright (c) 2013 Arnout Kazemier and contributors; Copyright (c) 2016 Luigi Pinca and contributors) | Thư viện WebSocket mà `@nestjs/platform-ws` dùng, và máy khách trong bài kiểm thử | M29-4 |
| @types/ws | 8.18.2 | MIT | tệp `node_modules/@types/ws/LICENSE` (Copyright (c) Microsoft Corporation) | Kiểu TypeScript cho `ws` (gói `ws` 8.23.0 không kèm tệp khai báo) | M29-4 |
| web-push | 4.0.0 | MPL-2.0 | tệp `node_modules/web-push/LICENSE` (Copyright 2015 Marco Castelluccio) | Gửi thông báo đẩy Web Push (M29-5). Khóa riêng chỉ ở biến môi trường | M29-5 |
| asn1.js (đi kèm web-push) | 5.4.1 | MIT | tệp `node_modules/asn1.js/LICENSE` (Copyright (c) 2017 Fedor Indutny) | Phụ thuộc gián tiếp | M29-5 |
| http_ece (đi kèm web-push) | 1.2.1 | MIT | gói npm không có tệp LICENSE; `package.json` ghi MIT; LICENSE gốc trên kho `encrypted-content-encoding` là MIT, Copyright (c) 2015 Martin Thomson | Phụ thuộc gián tiếp (mã hóa nội dung đẩy) | M29-5 |
| https-proxy-agent (đi kèm web-push) | 9.1.0 | MIT | tệp `node_modules/https-proxy-agent/LICENSE` (Copyright (c) 2013 Nathan Rajlich) | Phụ thuộc gián tiếp | M29-5 |
| agent-base (đi kèm) | 9.0.0 | MIT | tệp `node_modules/agent-base/LICENSE` (Copyright (c) 2013 Nathan Rajlich) | Phụ thuộc gián tiếp | M29-5 |
| proxy-agent-negotiate (đi kèm) | 1.1.0 | MIT | gói không có tệp LICENSE; `package.json` ghi MIT; cùng kho proxy-agents với https-proxy-agent | Phụ thuộc gián tiếp | M29-5 |
| jws (đi kèm web-push) | 4.0.1 | MIT | tệp `node_modules/jws/LICENSE` (Copyright (c) 2013 Brian J. Brennan) | Phụ thuộc gián tiếp (ký VAPID) | M29-5 |
| jwa (đi kèm) | 2.0.1 | MIT | tệp `node_modules/jwa/LICENSE` (Copyright (c) 2013 Brian J. Brennan) | Phụ thuộc gián tiếp | M29-5 |
| ecdsa-sig-formatter (đi kèm) | 1.0.11 | Apache-2.0 | tệp `node_modules/ecdsa-sig-formatter/LICENSE` (Copyright 2015 D2L Corporation) | Phụ thuộc gián tiếp | M29-5 |
| buffer-equal-constant-time (đi kèm) | 1.0.1 | BSD-3-Clause | gói không có tệp LICENSE riêng; `package.json` ghi BSD-3-Clause; README mục Legal ghi BSD 3-clause, © 2013 GoInstant Inc. | Phụ thuộc gián tiếp | M29-5 |
| PaddleOCR (chỉ trong `tools/ocr-doc-phieu`, Python, không vào gói Node) | 3.8.0 | Apache-2.0 | tệp `LICENSE` trong gói wheel `paddleocr-3.8.0` (Apache License 2.0), mục License của METADATA | Đọc chữ phiếu giao hàng, phiếu cân, hóa đơn ở tiến trình tách rời trong mạng nội bộ. **Chưa đối chiếu**: giấy phép tệp mô hình tiếng Việt tải về và phụ thuộc gián tiếp (paddlex, opencv…) — kiểm trước khi triển khai (CHUA-DOI-CHIEU). Mô hình SenOCR-Vi (docs/32) chưa kiểm được giấy phép nên không dùng | M22-8 |
| PaddlePaddle (đi kèm, cùng gói OCR) | 3.3.1 | Apache-2.0 | tệp `LICENSE` trong gói wheel `paddlepaddle-3.3.1` (METADATA ghi Apache Software License) | Phụ thuộc chạy của PaddleOCR | M22-8 |
| livekit-server-sdk | 2.20.1 | Apache-2.0 | tệp `node_modules/livekit-server-sdk/LICENSE` (Apache License 2.0) | Cấp mã vào phòng và kiểm chữ ký webhook cuộc gọi. Khóa chỉ ở biến môi trường. Không triển khai máy chủ LiveKit | M29-9 |
| @livekit/protocol (đi kèm livekit-server-sdk) | 1.54.1 | Apache-2.0 | tệp `node_modules/@livekit/protocol/LICENSE` (Apache License 2.0) | Phụ thuộc trực tiếp | M29-9 |
| @bufbuild/protobuf (đi kèm livekit-server-sdk) | 1.10.1 | Apache-2.0 AND BSD-3-Clause | gói không có tệp LICENSE riêng; `package.json` ghi `(Apache-2.0 AND BSD-3-Clause)` | Phụ thuộc trực tiếp | M29-9 |
| jose (đi kèm livekit-server-sdk) | 5.10.0 | MIT | tệp `node_modules/jose/LICENSE.md` (Copyright (c) 2018 Filip Skokan) | Phụ thuộc trực tiếp (ký mã vào phòng) | M29-9 |

Ghi chú: các thư viện có từ trước (ExcelJS, JSZip, NestJS, Prisma, zod…) được thêm trước khi có tệp này, xem `package.json`.
| qrcode-generator | 2.0.4 | MIT | gói npm **không có tệp LICENSE riêng**; `package.json` ghi MIT; đầu tệp `dist/qrcode.mjs` và `dist/qrcode.d.ts` ghi "Copyright (c) 2009 Kazuhiko Arase — Licensed under the MIT license". Không có phụ thuộc. ("QR Code" là nhãn hiệu của DENSO WAVE — không dùng làm tên sản phẩm) | Vẽ mã QR trên thẻ an toàn để in (chỉ ở giao diện, mã hóa chuỗi mã thẻ ngẫu nhiên) | M23-10b |
| pdfjs-dist | 4.10.38 (bản `legacy`, chạy trên Node) | Apache-2.0 | tệp `node_modules/pdfjs-dist/LICENSE` (Apache License 2.0) và `package.json` ghi Apache-2.0. Có phụ thuộc tùy chọn `@napi-rs/canvas` (chỉ để vẽ trang, phần mềm không dùng; không cài thì vẫn chạy) — **chưa kiểm LICENSE của gói này** vì không cài vào máy chạy tự động, kiểm trước khi bật vẽ trang (CHUA-DOI-CHIEU) | Lấy lớp chữ của PDF để trích chữ và tìm kiếm (ở máy chủ, không vẽ trang); từ GY-0033 dùng thêm ở trình duyệt để vẽ trang bản vẽ làm nền so sánh chồng lớp (canvas của trình duyệt, không cần `@napi-rs/canvas`, tải lười). Không chạy mã trong PDF: `isEvalSupported=false` | M28-6, GY-0033 |
| Đọc Word .docx (không thêm thư viện) | — | — | dùng `jszip` (đã có) đọc `word/document.xml`; ứng viên `mammoth` (BSD-2) chưa dùng vì chưa cần | Trích chữ tệp Word | M28-6 |
| dxf-parser | 1.1.2 | MIT | tệp `node_modules/dxf-parser/LICENSE` (The MIT License, Copyright (c) 2015 GDS Storefront Estimating) và `package.json` ghi MIT; đọc 11/12/2026 | Đọc tệp bản vẽ DXF trên trình duyệt (bộ xem tải lười `app/web/src/docstore/DxfViewer.tsx`); chỉ đọc, không gửi tệp đi đâu | VC-6 |
| loglevel (đi kèm dxf-parser) | 1.9.2 | MIT | tệp `node_modules/loglevel/LICENSE-MIT` (Copyright (c) 2013 Tim Perry) | Phụ thuộc gián tiếp | VC-6 |

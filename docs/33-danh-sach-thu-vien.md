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

Ghi chú: các thư viện có từ trước (ExcelJS, JSZip, NestJS, Prisma, zod…) được thêm trước khi có tệp này, xem `package.json`.

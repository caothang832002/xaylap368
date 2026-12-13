# Dựng từ thư mục gốc của kho: docker build -f app/web/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY app/server/package.json app/server/
COPY app/web/package.json app/web/
RUN npm ci -w app/web --include-workspace-root=false
COPY app/web app/web
# Giao diện dùng chung hai tệp hàm thuần của máy chủ (không phụ thuộc gì): quy tắc tên tệp, tiến độ theo mô hình BIM.
COPY app/server/src/completion/file-naming.ts app/server/src/completion/file-naming.ts
COPY app/server/src/bim/bim-progress.ts app/server/src/bim/bim-progress.ts
# prebuild của app/web đọc scripts/bao-cao-tien-do và docs/01-hang-doi-viec.md để sinh public/tien-do.html.
COPY scripts/bao-cao-tien-do scripts/bao-cao-tien-do
COPY docs/01-hang-doi-viec.md docs/01-hang-doi-viec.md
RUN npm run build -w app/web

FROM nginx:1.27-alpine
COPY app/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/app/web/dist /usr/share/nginx/html
EXPOSE 80

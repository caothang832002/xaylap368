# Dựng từ thư mục gốc của kho: docker build -f app/web/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY app/server/package.json app/server/
COPY app/web/package.json app/web/
RUN npm ci -w app/web --include-workspace-root=false
COPY app/web app/web
RUN npm run build -w app/web

FROM nginx:1.27-alpine
COPY app/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/app/web/dist /usr/share/nginx/html
EXPOSE 80

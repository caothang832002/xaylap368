# Dựng từ thư mục gốc của kho: docker build -f app/server/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY app/server/package.json app/server/
COPY app/web/package.json app/web/
RUN npm ci -w app/server --include-workspace-root=false
COPY app/server app/server
RUN npm run build -w app/server

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/node_modules node_modules
COPY --from=build /repo/package.json ./
COPY --from=build /repo/app/server app/server
# Dữ liệu giả lập để chạy thử (node dist/seed/cli.js); không chứa dữ liệu thật.
COPY data/gia-lap data/gia-lap
WORKDIR /repo/app/server
EXPOSE 3000
# Áp dụng migration (nếu có) rồi khởi động máy chủ.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]

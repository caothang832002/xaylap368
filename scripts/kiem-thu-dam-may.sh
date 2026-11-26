#!/bin/bash
# Chạy toàn bộ kiểm thử tại máy làm việc đám mây (không tải được lõi Prisma, không có Docker).
set -e
pg_ctlcluster 16 main start 2>/dev/null || true
sleep 2
su postgres -c "psql -q -c \"DO \\\$\\\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='xl368') THEN CREATE ROLE xl368 LOGIN PASSWORD 'xl368' CREATEDB; END IF; END \\\$\\\$;\"" 
su postgres -c "psql -q -c 'DROP DATABASE IF EXISTS xl368;' -c 'CREATE DATABASE xl368 OWNER xl368;'"
export DATABASE_URL='postgresql://xl368:xl368@localhost:5432/xl368' AUTH_SECRET=chi-dung-cho-kiem-thu PRISMA_SCHEMA_ENGINE_BINARY=/bin/true
for f in app/server/prisma/migrations/*/migration.sql; do PGPASSWORD=xl368 psql -q -h localhost -U xl368 -d xl368 -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done
npm run typecheck
npm run build
npm test

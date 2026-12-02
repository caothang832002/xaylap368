// M24-2: chạy bộ giả lập từ dòng lệnh, gửi qua HTTP tới máy chủ đang chạy.
//   CAMERA_SECRET=<bí mật hiện một lần khi tạo máy phân tích> BASE_URL=http://localhost:3000 npm run camera:gia-lap -w app/server [tệp kịch bản]
// Chỉ dùng với dữ liệu giả; không dùng bí mật của máy phân tích thật ở môi trường thử.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScenarioRequests, type Scenario } from './camera-simulator.js';

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] ?? resolve(here, '../../../../data/gia-lap/m24-kich-ban-su-kien-camera.json');
const secret = process.env.CAMERA_SECRET;
const base = process.env.BASE_URL ?? 'http://localhost:3000';
if (!secret) {
  console.error('Thiếu CAMERA_SECRET (bí mật của máy phân tích giả lập).');
  process.exit(1);
}
const scenario = JSON.parse(readFileSync(file, 'utf8')) as Scenario;
for (const request of buildScenarioRequests(scenario, secret, new Date())) {
  const response = await fetch(`${base}${request.path}`, { method: request.method, headers: request.headers, body: request.method === 'GET' ? undefined : new Uint8Array(request.body) });
  console.log(`${request.method} ${request.path} -> ${response.status} ${await response.text()}`);
}

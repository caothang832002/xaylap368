// Chạy tsc với heap đủ lớn. Cờ --max-old-space-size trên dòng lệnh bị cờ
// --max-old-space-size-percentage (nếu có trong NODE_OPTIONS của máy chạy) ghi đè
// xuống khoảng 4 GB, và bước kiểm kiểu giao diện bị tràn. Gán lại NODE_OPTIONS
// thành một cỡ tuyệt đối rồi chạy lại một lần.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const v8 = require('node:v8');

const args = process.argv.slice(2);
const mb = /^\d+$/.test(args[0] ?? '') ? Number(args.shift()) : 4096;
const wanted = mb * 1024 * 1024;
if (process.env.TSC_HEAP_READY !== '1' && v8.getHeapStatistics().heap_size_limit < wanted * 0.9) {
  const env = { ...process.env, NODE_OPTIONS: `--max-old-space-size=${mb}`, TSC_HEAP_READY: '1' };
  const result = spawnSync(process.execPath, [__filename, String(mb), ...args], { stdio: 'inherit', env });
  process.exit(result.status === null ? 1 : result.status);
}

process.argv = [process.argv[0], path.resolve(__dirname, '../node_modules/typescript/bin/tsc'), ...args];
require(path.resolve(__dirname, '../node_modules/typescript/lib/tsc.js'));

// M33-2 (docs/68 mục 9): lệnh trên máy chủ cho hộp thư góp ý của trợ lý AI (luồng G). Máy anh gọi qua deploy/windows/gop-y-ai.ps1.
//   node dist/feedback/bridge-cli.js nhap --thu-muc D:\xaylap368-hop-thu-gop-y   (ghi các tệp tra-loi/*.json vào phiếu)
//   node dist/feedback/bridge-cli.js xuat --thu-muc D:\xaylap368-hop-thu-gop-y   (ghi lại phieu/, tong-hop.json)
// Cần DATABASE_URL và UPLOAD_DIR như máy chủ đang chạy. Không in mật khẩu, không gọi mạng.
import 'reflect-metadata';
import { resolve } from 'node:path';
import { PrismaService } from '../prisma/prisma.service.js';
import { exportInbox, importReplies } from './feedback-bridge.js';

function arg(name: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? '') : '';
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const dir = arg('--thu-muc');
  if (!dir || (command !== 'nhap' && command !== 'xuat')) {
    console.error('Cách dùng: bridge-cli.js nhap|xuat --thu-muc <thư mục hộp thư>');
    process.exitCode = 2;
    return;
  }
  const prisma = new PrismaService();
  try {
    if (command === 'nhap') {
      const results = await importReplies(prisma, resolve(dir));
      for (const r of results) console.log(`${r.ketQua} ${r.tep}${r.ma ? ` ${r.ma}` : ''}${r.loi ? ` — ${r.loi}` : ''}`);
      if (results.some((r) => r.ketQua === 'LOI')) process.exitCode = 1;
    } else {
      const summary = await exportInbox(prisma, resolve(dir));
      console.log(`Xuat ${summary.soPhieu} phieu, can tra loi: ${summary.canTraLoi.join(', ') || 'khong co'}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

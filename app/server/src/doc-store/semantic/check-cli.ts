// M28-13c (docs/61 mục 4.8): lệnh tự kiểm tìm theo nghĩa trên máy chủ. deploy/windows/tim-theo-nghia.ps1 gọi định kỳ:
//   node dist/doc-store/semantic/check-cli.js [--sua-cau-hinh-demo]
// In MỘT dòng JSON (báo cáo của health-check.ts) ra stdout. Cần DATABASE_URL như máy chủ đang chạy. Không in chuỗi kết nối, mật khẩu.
// --sua-cau-hinh-demo: chỉ chạy khi CHO_PHEP_NAP_GIA_LAP=co (máy chạy thử) — bật đúng cấu hình khi tiến trình mô hình đã trả lời.
import 'reflect-metadata';
import { PrismaService } from '../../prisma/prisma.service.js';
import { timTheoNghiaConfig } from './config.js';
import { DEMO_ADDRESS, fixDemoConfig, processHealth, semanticHealthReport } from './health-check.js';
import { createLocalEmbeddingProvider } from './provider.js';

/** Bỏ chuỗi kết nối (có mật khẩu) khỏi thông báo lỗi trước khi in. */
function scrub(message: string): string {
  let out = message;
  const url = process.env.DATABASE_URL;
  if (url) out = out.split(url).join('[DATABASE_URL]');
  return out.replace(/postgres(ql)?:\/\/[^\s'"]+/gi, '[DATABASE_URL]').slice(0, 500);
}

async function main(): Promise<void> {
  // Không để lệnh treo vòng cập nhật 15 phút của máy demo.
  setTimeout(() => {
    console.log(JSON.stringify({ luc: new Date().toISOString(), loi: 'Quá 3 phút, dừng tự kiểm.' }));
    process.exit(3);
  }, 180_000).unref();
  const prisma = new PrismaService();
  try {
    let config = await timTheoNghiaConfig(prisma);
    let health = await processHealth(config.diaChi || DEMO_ADDRESS);
    let suaCauHinh: string[] = [];
    if (process.argv.includes('--sua-cau-hinh-demo') && process.env.CHO_PHEP_NAP_GIA_LAP === 'co') {
      suaCauHinh = await fixDemoConfig(prisma, health);
      if (suaCauHinh.length) {
        config = await timTheoNghiaConfig(prisma);
        health = await processHealth(config.diaChi);
      }
    }
    const provider = config.bat && config.diaChi && health.traLoi ? createLocalEmbeddingProvider(config.diaChi, config.moHinh) : null;
    const report = await semanticHealthReport(prisma, { provider, health });
    console.log(JSON.stringify({ ...report, suaCauHinh }));
  } finally {
    await prisma.$disconnect();
  }
}

void main().then(
  () => process.exit(process.exitCode ?? 0),
  (err: unknown) => {
    console.log(JSON.stringify({ luc: new Date().toISOString(), loi: scrub(err instanceof Error ? err.message : String(err)) }));
    process.exit(1);
  },
);

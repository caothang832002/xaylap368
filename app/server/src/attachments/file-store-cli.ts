// SX-12b (docs/73 mục SX-12): lệnh chép tệp cũ đang nằm ở thư mục UPLOAD_DIR lên kho S3 tại máy chủ của công ty.
//   npm run luu-tep:chep-len-s3 -w app/server                 (chép từ đầu; tệp đã có trên S3 thì bỏ qua — chạy lại không chép trùng)
//   npm run luu-tep:chep-len-s3 -w app/server -- --tiep       (đi tiếp từ chỗ lần trước dừng, đọc tệp tiến độ)
//   thêm --lo 50 (số tệp mỗi lô, ghi tiến độ sau mỗi lô), --toi-da 1000 (dừng sau ngần ấy tệp)
// Cần FILE_STORE=s3 và các biến S3_* như máy chủ đang chạy. Không cần CSDL. Không in khóa truy cập.
// Tiến độ ghi ở <UPLOAD_DIR>/.chep-len-s3.json (tên bắt đầu bằng dấu chấm nên không bị chép lên S3).
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { copyLocalFilesToS3, readFileStoreConfig, S3ObjectClient, uploadDir, type CopyProgress } from './file-store.js';

export const PROGRESS_FILE = '.chep-len-s3.json';

/** Tiến độ lần chép gần nhất (cho màn hình Quản trị → Lưu tệp); chưa chạy lần nào thì null. Chỉ trả tối đa 10 lỗi. */
export async function readCopyProgress(): Promise<{ daXet: number; daChep: number; daCoSan: number; loi: number; xong: boolean; capNhatLuc: string | null; cacLoi: { key: string; loi: string }[] } | null> {
  try {
    const p = JSON.parse(await readFile(join(uploadDir(), PROGRESS_FILE), 'utf8')) as Partial<CopyProgress> & { capNhatLuc?: string };
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    return {
      daXet: n(p.scanned), daChep: n(p.copied), daCoSan: n(p.skipped), loi: n(p.failed), xong: Boolean(p.done),
      capNhatLuc: typeof p.capNhatLuc === 'string' ? p.capNhatLuc : null,
      cacLoi: Array.isArray(p.errors) ? p.errors.slice(0, 10).map((e) => ({ key: String(e.key), loi: String(e.loi) })) : [],
    };
  } catch {
    return null;
  }
}

export async function runCopyCommand(argv: string[], log: (line: string) => void = console.log): Promise<number> {
  const has = (n: string) => argv.includes(n);
  const num = (n: string) => {
    const i = argv.indexOf(n);
    const v = i >= 0 ? Number(argv[i + 1]) : NaN;
    return Number.isInteger(v) && v > 0 ? v : undefined;
  };
  const config = readFileStoreConfig();
  if (config.kind !== 'S3') {
    log('Chua bat kho S3 (FILE_STORE=s3). Khong chep gi.');
    return 2;
  }
  if (!config.s3) {
    log(`Cau hinh kho S3 chua dung: ${config.errors.join(' ')}`);
    return 2;
  }
  const progressPath = join(uploadDir(), PROGRESS_FILE);
  let from: string | null = null;
  if (has('--tiep')) {
    try {
      const prev = JSON.parse(await readFile(progressPath, 'utf8')) as Partial<CopyProgress>;
      from = prev.done ? null : (prev.lastKey ?? null);
    } catch {
      from = null;
    }
  }
  const client = new S3ObjectClient(config.s3);
  const save = async (p: CopyProgress) => {
    await writeFile(progressPath, JSON.stringify({ ...p, capNhatLuc: new Date().toISOString() }, null, 2)).catch(() => undefined);
    log(`Da xet ${p.scanned} tep: chep ${p.copied}, da co san ${p.skipped}, loi ${p.failed}.`);
  };
  const result = await copyLocalFilesToS3(client, { from, batchSize: num('--lo'), maxFiles: num('--toi-da'), onBatch: save });
  await save(result);
  for (const e of result.errors.slice(0, 20)) log(`LOI ${e.key}: ${e.loi}`);
  log(result.done ? 'Xong: da xet het tep trong thu muc.' : 'Dung theo --toi-da; chay lai voi --tiep de di tiep.');
  return result.failed > 0 ? 1 : 0;
}

if (process.argv[1] && /file-store-cli\.(js|ts)$/.test(process.argv[1])) {
  void runCopyCommand(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}

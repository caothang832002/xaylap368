// KT-VT-6: che thông tin nhạy cảm trong nhật ký và báo cáo văn bản của bộ kiểm thử vai trò TRƯỚC khi đưa lên GitHub Actions
// (để GPT và người đánh giá tải về đọc mà không lộ gì). Chạy trước scripts/e2e-quet-mat-khau.mjs.
// Che: mã phiên dạng JWT, chuỗi "Bearer ...", chuỗi kết nối cơ sở dữ liệu có mật khẩu, khóa AUTH_SECRET và mật khẩu E2E nếu
// có trong biến môi trường. Chỉ sửa tệp văn bản (.log, .json, .jsonl, .md, .txt, .html); ảnh và tệp nhị phân giữ nguyên
// (bước quét mật khẩu vẫn kiểm cả các tệp đó).
// Dùng: node scripts/e2e-lam-sach-nhat-ky.mjs [thư mục]   (mặc định bao-cao-e2e). In số chỗ đã che theo loại, không in nội dung.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const root = process.argv[2] ?? 'bao-cao-e2e';
const TEXT = new Set(['.log', '.json', '.jsonl', '.md', '.txt', '.html', '.csv']);
const CHE = '[đã che]';

/** Quy tắc che: tên loại → biểu thức. Thứ tự: chuỗi dài trước. */
export const QUY_TAC = [
  ['chuoi-ket-noi-csdl', /\b(postgres(?:ql)?:\/\/[^:\s/@]+:)[^@\s]+@/gi, `$1${CHE}@`],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, `Bearer ${CHE}`],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, CHE],
  ['tham-so-token', /([?&](?:token|access_token|maPhien)=)[^&\s"']+/gi, `$1${CHE}`],
];

/** Che một đoạn văn bản; trả văn bản mới và số chỗ đã che theo loại. */
export function lamSach(text, bimat = []) {
  const dem = {};
  let out = text;
  for (const [ten, re, thay] of QUY_TAC) {
    out = out.replace(re, (...m) => {
      dem[ten] = (dem[ten] ?? 0) + 1;
      return thay.replace(/\$1/g, m[1] ?? '');
    });
  }
  for (const s of bimat.filter((x) => x && x.length >= 6)) {
    const parts = out.split(s);
    if (parts.length > 1) {
      dem['bi-mat-moi-truong'] = (dem['bi-mat-moi-truong'] ?? 0) + parts.length - 1;
      out = parts.join(CHE);
    }
  }
  return { out, dem };
}

function walk(dir, tong) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, tong);
    else if (TEXT.has(extname(name).toLowerCase())) {
      const text = readFileSync(p, 'utf8');
      const { out, dem } = lamSach(text, [process.env.E2E_MAT_KHAU, process.env.AUTH_SECRET]);
      tong.tep += 1;
      if (out !== text) {
        writeFileSync(p, out);
        tong.daSua += 1;
        for (const [k, v] of Object.entries(dem)) tong.loai[k] = (tong.loai[k] ?? 0) + v;
      }
    }
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const tong = { tep: 0, daSua: 0, loai: {} };
  try {
    walk(root, tong);
  } catch (e) {
    console.error(`Không đọc được thư mục ${root}: ${e.message}`);
    process.exit(1);
  }
  console.log(`Đã đọc ${tong.tep} tệp văn bản trong ${root}; che ở ${tong.daSua} tệp: ${JSON.stringify(tong.loai)}.`);
}

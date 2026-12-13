// Bộ ghi báo cáo theo vai trò cho bộ kiểm thử Playwright (docs/60 mục 15.15).
// Viết ra thư mục báo cáo (mặc định bao-cao-e2e/):
//   tong-hop.md          bảng tổng hợp đọc bằng mắt (tiếng Việt)
//   tong-hop.json        cùng nội dung, dạng máy đọc (để một công cụ đánh giá độc lập như ChatGPT đối chiếu)
//   vai-tro/<VAI_TRO>.json  chi tiết từng vai trò: mọi phép kiểm (đạt/không đạt, mong đợi/thực tế), dữ liệu quan sát, ảnh
//   anh/<VAI_TRO>/...    ảnh chụp (trang đầu, menu, Tổng quan, và mọi chỗ lỗi)
//   HUONG-DAN-DANH-GIA.md  mô tả cấu trúc dữ liệu và cách đối chiếu
// Không ghi mật khẩu: bộ kiểm thử không đưa mật khẩu vào bất kỳ đính kèm nào; scripts/e2e-quet-mat-khau.mjs kiểm lại sau cùng.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';

interface Dong {
  kiemTra: string;
  dat: boolean;
  chiTiet?: string;
  anh?: string;
  daBiet?: string;
  loiDaBietDaHet?: boolean;
}
interface KetQua {
  vaiTro: string;
  taiKhoan: string;
  hangMuc: string;
  khung: string;
  dong: Dong[];
  quanSat: Record<string, unknown>;
}
interface Bai {
  tieuDe: string;
  khung: string;
  trangThai: string;
  lanChay: number;
  thoiGianGiay: number;
  loi: string[];
  ketQua: KetQua[];
  anh: string[];
}

const ANSI = /\u001b\[[0-9;]*m/g;
const strip = (s: string | undefined) => (s ?? '').replace(ANSI, '');
const safe = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 90);

export default class BaoCaoVaiTro implements Reporter {
  private readonly out: string;
  private readonly bai = new Map<string, Bai>();
  private batDau = Date.now();
  private tongSoBai = 0;

  constructor(options: { outputDir?: string } = {}) {
    this.out = options.outputDir ?? 'bao-cao-e2e';
  }

  onBegin(_config: FullConfig, suite: Suite): void {
    this.batDau = Date.now();
    this.tongSoBai = suite.allTests().length;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const titles = test.titlePath().filter(Boolean);
    const khung = test.parent.project()?.name ?? '';
    const nhom = titles.find((t) => /^[A-Z_]+ · /.test(t)) ?? (titles.includes('Bảo mật chung') ? 'CHUNG · Bảo mật chung' : 'KHAC · Khác');
    const vaiTro = nhom.split(' · ')[0];
    const key = `${vaiTro}|${khung}|${test.title}`;
    const ketQua: KetQua[] = [];
    const anh: string[] = [];
    let n = 0;
    for (const a of result.attachments) {
      if (a.name === 'ket-qua-vai-tro.json' && a.body) {
        try {
          ketQua.push(JSON.parse(a.body.toString('utf8')) as KetQua);
        } catch {
          // bỏ đính kèm hỏng
        }
      } else if (a.contentType.startsWith('image/')) {
        const dir = join(this.out, 'anh', vaiTro);
        mkdirSync(dir, { recursive: true });
        const ext = a.contentType.includes('png') ? 'png' : 'jpg';
        const file = `${khung}-${safe(test.title).slice(0, 40)}-${String(++n).padStart(2, '0')}-${safe(a.name.replace(/\.(png|jpe?g)$/, ''))}.${ext}`;
        try {
          if (a.body) writeFileSync(join(dir, file), a.body);
          else if (a.path) copyFileSync(a.path, join(dir, file));
          anh.push(`anh/${vaiTro}/${file}`);
        } catch {
          // không chép được ảnh thì bỏ qua
        }
      }
    }
    // Lần chạy lại (retry) ghi đè lần trước: báo cáo lấy kết quả cuối cùng.
    this.bai.set(key, {
      tieuDe: test.title,
      khung,
      trangThai: result.status === 'passed' && result.retry > 0 ? 'passed-sau-chay-lai' : result.status,
      lanChay: result.retry + 1,
      thoiGianGiay: Math.round(result.duration / 100) / 10,
      loi: result.errors.map((e) => strip(e.message).split('\n').slice(0, 6).join('\n')),
      ketQua,
      anh,
    });
  }

  async onEnd(result: FullResult): Promise<void> {
    // Một bài có thể ghi kết quả cho nhiều vai trò (quy trình nhiều người): chia kết quả về đúng vai trò đã ghi.
    // Bài chưa kịp ghi gì (lỗi sớm) thì tính cho vai trò của nhóm bài.
    const theoVaiTro = new Map<string, Bai[]>();
    const add = (vaiTro: string, b: Bai) => {
      if (!theoVaiTro.has(vaiTro)) theoVaiTro.set(vaiTro, []);
      theoVaiTro.get(vaiTro)!.push(b);
    };
    for (const [key, b] of this.bai) {
      const roles = [...new Set(b.ketQua.map((k) => k.vaiTro))];
      if (roles.length === 0 && b.trangThai === 'skipped') continue; // bài bỏ qua có chủ đích (chạy ở khung kia)
      if (roles.length === 0) add(key.split('|')[0], b);
      for (const r of roles) add(r, { ...b, ketQua: b.ketQua.filter((k) => k.vaiTro === r), loi: roles.length > 1 && b.ketQua.filter((k) => k.vaiTro === r).every((k) => k.dong.every((d) => d.dat)) ? [] : b.loi });
    }
    mkdirSync(join(this.out, 'vai-tro'), { recursive: true });
    const tongHop: Record<string, unknown>[] = [];
    for (const [vaiTro, list] of [...theoVaiTro].sort((a, b) => a[0].localeCompare(b[0]))) {
      const dong = list.flatMap((b) => b.ketQua.flatMap((k) => k.dong.map((d) => ({ ...d, khung: b.khung, hangMuc: k.hangMuc, taiKhoan: k.taiKhoan }))));
      const khongDat = dong.filter((d) => !d.dat && !d.daBiet);
      const loiDaBiet = dong.filter((d) => !d.dat && d.daBiet);
      const daSua = dong.filter((d) => d.loiDaBietDaHet);
      const taiKhoan = [...new Set(list.flatMap((b) => b.ketQua.map((k) => k.taiKhoan)))];
      const theoKhung = (k: string) => {
        const bs = list.filter((b) => b.khung === k);
        return { soBai: bs.length, dat: bs.filter((b) => b.trangThai.startsWith('passed')).length, boQua: bs.filter((b) => b.trangThai === 'skipped').length };
      };
      const chiTiet = {
        vaiTro,
        taiKhoan,
        tongKet: {
          phepKiem: dong.length,
          dat: dong.filter((d) => d.dat).length,
          khongDat: khongDat.length,
          loiDaBiet: loiDaBiet.length,
          mayTinh: theoKhung('may-tinh'),
          dienThoai: theoKhung('dien-thoai'),
        },
        khongDat,
        loiDaBiet,
        loiDaBietNayDaDat: daSua,
        bai: list,
      };
      writeFileSync(join(this.out, 'vai-tro', `${vaiTro}.json`), JSON.stringify(chiTiet, null, 2));
      tongHop.push({
        vaiTro,
        taiKhoan,
        ...chiTiet.tongKet,
        loiChinh: khongDat.slice(0, 5).map((d) => `[${d.khung}] ${d.kiemTra}${d.chiTiet ? ` — ${d.chiTiet}` : ''}`),
        loiDaBietChiTiet: [...new Set(loiDaBiet.map((d) => `${d.kiemTra} — ${d.daBiet}`))],
        loiDaBietNayDaDat: [...new Set(daSua.map((d) => d.kiemTra))],
      });
    }

    const meta = {
      thoiDiem: new Date().toISOString(),
      thoiGianChayPhut: Math.round((Date.now() - this.batDau) / 6000) / 10,
      ketQuaChung: result.status,
      commit: process.env.GITHUB_SHA ?? null,
      nhanh: process.env.GITHUB_REF_NAME ?? null,
      lanChayGithub: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
      moiTruong: 'Môi trường kiểm thử riêng, cơ sở dữ liệu trống nạp bộ dữ liệu giả lập (data/gia-lap). Không có dữ liệu thật.',
      soBai: this.tongSoBai,
      soVaiTro: tongHop.filter((r) => r.vaiTro !== 'CHUNG').length,
    };
    writeFileSync(join(this.out, 'tong-hop.json'), JSON.stringify({ ...meta, vaiTro: tongHop }, null, 2));

    const md: string[] = [];
    md.push('# Báo cáo kiểm thử tự động theo vai trò — Xây lắp 368', '');
    md.push(`- Thời điểm: ${meta.thoiDiem}`);
    if (meta.commit) md.push(`- Commit: \`${meta.commit}\`${meta.nhanh ? ` (nhánh ${meta.nhanh})` : ''}`);
    if (meta.lanChayGithub) md.push(`- Lần chạy: ${meta.lanChayGithub}`);
    md.push(`- Kết quả chung: **${meta.ketQuaChung === 'passed' ? 'ĐẠT' : 'CÓ LỖI'}**, ${meta.soVaiTro} vai trò, ${meta.soBai} bài, ${meta.thoiGianChayPhut} phút`);
    md.push(`- ${meta.moiTruong}`, '');
    md.push('| Vai trò | Tài khoản đã thử | Phép kiểm đạt | Không đạt (mới) | Lỗi đã biết | Máy tính (bài đạt) | Điện thoại (bài đạt) |');
    md.push('|---|---|---|---|---|---|---|');
    for (const r of tongHop as { vaiTro: string; taiKhoan: string[]; phepKiem: number; dat: number; khongDat: number; loiDaBiet: number; mayTinh: { soBai: number; dat: number; boQua: number }; dienThoai: { soBai: number; dat: number; boQua: number } }[]) {
      const k = (x: { soBai: number; dat: number; boQua: number }) => (x.soBai ? `${x.dat}/${x.soBai - x.boQua}` : '—');
      md.push(`| ${r.vaiTro} | ${r.taiKhoan.length} | ${r.dat}/${r.phepKiem} | ${r.khongDat ? `**${r.khongDat}**` : 0} | ${r.loiDaBiet || 0} | ${k(r.mayTinh)} | ${k(r.dienThoai)} |`);
    }
    const loi = tongHop.filter((r) => (r.loiChinh as string[]).length);
    if (loi.length) {
      md.push('', '## Phép kiểm không đạt (tối đa 5 dòng mỗi vai trò; đủ trong vai-tro/<VAI_TRO>.json)', '');
      for (const r of loi) {
        md.push(`### ${r.vaiTro}`, '');
        for (const l of r.loiChinh as string[]) md.push(`- ${l.replace(/\n/g, ' ')}`);
        md.push('');
      }
    }
    const known = tongHop.filter((r) => (r.loiDaBietChiTiet as string[]).length);
    if (known.length) {
      md.push('', '## Lỗi đã biết, chưa sửa (tests/e2e/ky-vong/loi-da-biet.json — không làm bài đỏ)', '');
      for (const r of known) for (const l of r.loiDaBietChiTiet as string[]) md.push(`- ${r.vaiTro}: ${l}`);
    }
    const fixed = tongHop.filter((r) => (r.loiDaBietNayDaDat as string[]).length);
    if (fixed.length) {
      md.push('', '## Lỗi đã biết nay đã đạt (bỏ khỏi loi-da-biet.json)', '');
      for (const r of fixed) for (const l of r.loiDaBietNayDaDat as string[]) md.push(`- ${r.vaiTro}: ${l}`);
    }
    writeFileSync(join(this.out, 'tong-hop.md'), md.join('\n') + '\n');
    writeFileSync(join(this.out, 'HUONG-DAN-DANH-GIA.md'), HUONG_DAN);
  }
}

const HUONG_DAN = `# Hướng dẫn đọc và đánh giá báo cáo

Báo cáo này do bộ kiểm thử Playwright \`tests/e2e/\` của kho xaylap368 tạo ra. Dùng để một người hoặc một công cụ
khác (ví dụ ChatGPT) đối chiếu và đánh giá độc lập.

## Cấu trúc
- \`tong-hop.json\` / \`tong-hop.md\`: một dòng mỗi vai trò (27 vai trò + nhóm CHUNG là phép kiểm bảo mật chung).
- \`vai-tro/<VAI_TRO>.json\`:
  - \`taiKhoan\`: các tài khoản giả lập đã dùng (vai trò có nhiều tài khoản thì phần phân quyền máy chủ thử MỌI tài khoản).
  - \`loiDaBiet\`: không đạt nhưng là lỗi phần mềm đã biết, đã báo (\`tests/e2e/ky-vong/loi-da-biet.json\`); không làm bài đỏ.
  - \`loiDaBietNayDaDat\`: lỗi đã biết nay đã đạt (đã được sửa), cần bỏ khỏi danh sách.
  - \`khongDat\`: các phép kiểm không đạt (lỗi mới), kèm \`khung\` (may-tinh 1440×900 / dien-thoai 390×844), \`hangMuc\`, \`chiTiet\` (mong đợi / thực tế), \`anh\`.
  - \`bai[]\`: từng bài Playwright; \`ketQua[].dong[]\` là từng phép kiểm; \`ketQua[].quanSat\` là dữ liệu quan sát được
    (menu thấy được, thanh dưới điện thoại, dự án thấy được, trang đã mở, việc làm nhanh, quyền theo GET /api/toi).
- \`anh/<VAI_TRO>/\`: ảnh trang đầu, menu, Tổng quan và ảnh mọi chỗ lỗi.
- \`html/\`: báo cáo HTML gốc của Playwright. \`ket-qua.json\`: kết quả gốc của Playwright.
- \`quan-sat/menu-<VAI_TRO>-<khung>.json\`: menu quan sát được, dùng để cập nhật bảng kỳ vọng sau khi người duyệt đồng ý.

## Hạng mục (hangMuc)
- \`dang-nhap-giao-dien\`: đăng nhập bằng biểu mẫu, đầu trang đúng họ tên và vai trò, đăng xuất xóa mã phiên.
- \`phan-quyen-may-chu\`: mọi tài khoản của vai trò; vai trò đúng, phạm vi dự án đúng, mã 200/403 của các đường gọi khớp
  bảng quyền máy chủ tự công bố (GET /api/toi), chặn đọc dự án không được giao.
- \`menu\`: menu khớp bảng kỳ vọng đã duyệt \`tests/e2e/ky-vong/menu.json\`; tài khoản ngoài không thấy mục nội bộ.
- \`trang-trong-menu\`: mở từng trang trong menu; không lỗi chạy trang, không lỗi 5xx, không câu "Bạn không có quyền",
  nút và đường dẫn đều có tên, không tràn ngang trên điện thoại.
- \`du-an-so-lieu\`: ô chọn dự án khớp danh sách máy chủ, đổi dự án đổi trang, việc làm nhanh đúng quyền, mở thẳng địa chỉ
  dự án không được giao không lộ dữ liệu, số Tổng quan và "Chờ tôi duyệt" khớp máy chủ.
- \`quy-trinh\`: quy trình nghiệp vụ nhiều vai trò (lập → gửi → xác nhận/duyệt) trên dữ liệu giả lập.

## Gợi ý đánh giá
1. Đối chiếu \`quanSat.menu\` của từng vai trò với ma trận quyền trong \`docs/40\` và \`app/server/src/access/permissions.ts\`.
2. Kiểm tra mọi dòng \`khongDat\`: lỗi thật của phần mềm hay kỳ vọng của bài kiểm cần sửa.
3. Xem các vai trò có \`boQua\` (bài bỏ qua) và lý do trong \`bai[].loi\`.
`;

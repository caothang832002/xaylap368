// Sinh trang "Tiến độ xây dựng phần mềm" từ hàng đợi việc docs/01-hang-doi-viec.md.
// Chạy tự động trước khi dựng giao diện (app/web "prebuild"), nên bản chạy thử luôn có số liệu mới nhất.
//   node scripts/bao-cao-tien-do/tao.mjs                 → app/web/public/tien-do.html (trang xem trực tiếp)
//   node scripts/bao-cao-tien-do/tao.mjs --doc <tệp>     → bản HTML để nhập vào Google Docs
// Chỉ đọc tệp trong kho; không đọc cơ sở dữ liệu, không có dữ liệu thật.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const cauHinh = JSON.parse(readFileSync(join(here, 'phan-he.json'), 'utf8'));

export function docHangDoi(text) {
  const viec = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('| ') || line.startsWith('| Mã') || line.startsWith('|---')) continue;
    const c = line.split('|').map((x) => x.trim());
    if (c.length < 7) continue;
    const [, ma, ten, , trangThai, nhanLuc] = c;
    if (!['CHO', 'DANG-LAM', 'XONG', 'VUONG'].includes(trangThai)) continue;
    const m = /^([A-Z]+[0-9]*)-/.exec(ma);
    if (!m) continue;
    viec.push({ ma, phanHe: m[1], ten, trangThai, nhanLuc });
  }
  return viec;
}

export function tongHop(viec) {
  const theoPhanHe = new Map();
  for (const ph of cauHinh.phanHe) theoPhanHe.set(ph.ma, { ...ph, xong: ph.xongTruocHangDoi ? 1 : 0, dangLam: 0, cho: 0 });
  for (const v of viec) {
    const ph = theoPhanHe.get(v.phanHe);
    if (!ph) continue; // việc soạn đặc tả (DS) và mã khác không tính vào tiến độ phần mềm
    if (v.trangThai === 'XONG') ph.xong++;
    else if (v.trangThai === 'DANG-LAM') ph.dangLam++;
    else ph.cho++;
  }
  const ds = [...theoPhanHe.values()].map((p) => {
    const tong = p.xong + p.dangLam + p.cho;
    const phanTram = tong ? Math.round((p.xong * 100) / tong) : 0;
    const nhan = phanTram === 100 ? 'Đã chạy được' : p.xong > 0 || p.dangLam > 0 ? 'Đang làm' : 'Chưa bắt đầu';
    return { ...p, tong, phanTram, nhan };
  });
  const tong = ds.reduce((a, p) => ({ xong: a.xong + p.xong, dangLam: a.dangLam + p.dangLam, cho: a.cho + p.cho }), { xong: 0, dangLam: 0, cho: 0 });
  const tongViec = tong.xong + tong.dangLam + tong.cho;
  return { ds, ...tong, tongViec, phanTram: tongViec ? Math.round((tong.xong * 100) / tongViec) : 0 };
}

function tenGon(t) {
  // Bỏ phần kỹ thuật cho người đọc không làm IT: ngoặc giải thích, tên bảng/biến (chữ hoa xen kẽ, CHU_HOA), chữ API.
  const s = t
    .replace(/\(Làn [A-Z]\)\s*/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/\([^()]*\)/g, '')
    .replace(/\b[A-Za-z]*[a-z][A-Z][A-Za-z.]*\b|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g, '')
    .replace(/\bAPI\b/g, 'máy chủ')
    .split(':')[0]
    .replace(/\s+([,;.])/g, '$1')
    .replace(/[,;\s—-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > 110 ? s.slice(0, 107).trimEnd() + '…' : s;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function gioVietNam(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.hour}:${p.minute} ngày ${p.day}/${p.month}/${p.year}`;
}

function soBaiKiemThu(text) {
  const so = [...text.matchAll(/toàn bộ ([0-9.]+) (?:bài )?đạt/g)].map((m) => Number(m[1].replace(/\./g, '')));
  return so.length ? Math.max(...so) : null;
}

function ganDay(viec, n) {
  return viec
    .filter((v) => v.trangThai === 'XONG' && /^\d{4}-\d{2}-\d{2}/.test(v.nhanLuc) && cauHinh.phanHe.some((p) => p.ma === v.phanHe))
    .sort((a, b) => b.nhanLuc.localeCompare(a.nhanLuc))
    .slice(0, n);
}

const mauNhan = { 'Đã chạy được': '#1f8a4c', 'Đang làm': '#c77700', 'Chưa bắt đầu': '#7a7f87' };

export function trangTrucTiep(text) {
  const viec = docHangDoi(text);
  const th = tongHop(viec);
  const kt = soBaiKiemThu(text);
  const tenPhanHe = new Map(cauHinh.phanHe.map((p) => [p.ma, p.ten]));
  const nhomHtml = cauHinh.nhom
    .map((n) => {
      const ph = th.ds.filter((p) => p.nhom === n.ma);
      if (!ph.length) return '';
      return `<section><h2>${esc(n.ten)}</h2><div class="luoi">${ph
        .map(
          (p) => `<article class="the">
  <div class="dau"><h3>${esc(p.ten)}</h3><span class="nhan" style="background:${mauNhan[p.nhan]}">${p.nhan}</span></div>
  <p>${esc(p.moTa)}</p>
  <div class="thanh"><i style="width:${p.phanTram}%"></i></div>
  <div class="so"><b>${p.phanTram}%</b><span>${p.xong}/${p.tong} việc xong${p.dangLam ? ` · ${p.dangLam} đang làm` : ''}</span></div>
</article>`,
        )
        .join('\n')}</div></section>`;
    })
    .join('\n');
  const moi = ganDay(viec, 12)
    .map((v) => `<li><time>${esc(v.nhanLuc)}</time><b>${esc(tenPhanHe.get(v.phanHe))}</b> — ${esc(tenGon(v.ten))}</li>`)
    .join('\n');
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="refresh" content="600">
<title>Tiến độ xây dựng phần mềm — Xây lắp 368</title>
<style>
:root{--nen:#f5f6f8;--chu:#1d2430;--phu:#5b6472;--vien:#e3e6eb;--xanh:#1f6feb}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;background:var(--nen);color:var(--chu);line-height:1.5}
header{background:#14213d;color:#fff;padding:28px 20px}header .trong,main{max-width:1100px;margin:0 auto}
header h1{margin:0 0 4px;font-size:24px}header p{margin:0;opacity:.85}
.tong{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-top:18px}
.o{background:rgba(255,255,255,.1);border-radius:10px;padding:12px 14px}.o b{display:block;font-size:26px}.o span{opacity:.85;font-size:13px}
.thanh-lon{height:14px;background:rgba(255,255,255,.2);border-radius:7px;overflow:hidden;margin-top:16px}.thanh-lon i{display:block;height:100%;background:#4cc38a}
main{padding:8px 20px 40px}h2{font-size:18px;margin:28px 0 12px}
.luoi{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.the{background:#fff;border:1px solid var(--vien);border-radius:12px;padding:14px 16px}
.dau{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}.dau h3{margin:0;font-size:15px}
.nhan{color:#fff;font-size:12px;border-radius:999px;padding:2px 10px;white-space:nowrap}
.the p{color:var(--phu);font-size:13px;margin:6px 0 10px}
.thanh{height:8px;background:#eceff3;border-radius:4px;overflow:hidden}.thanh i{display:block;height:100%;background:var(--xanh)}
.so{display:flex;justify-content:space-between;font-size:13px;margin-top:6px;color:var(--phu)}.so b{color:var(--chu)}
ul.moi{list-style:none;padding:0;margin:0;background:#fff;border:1px solid var(--vien);border-radius:12px}
ul.moi li{padding:10px 14px;border-top:1px solid var(--vien);font-size:14px}ul.moi li:first-child{border-top:0}
ul.moi time{display:inline-block;min-width:140px;color:var(--phu)}
footer{color:var(--phu);font-size:13px;text-align:center;padding:20px}
</style></head><body>
<header><div class="trong">
<h1>Phần mềm quản trị Công ty Cổ phần Xây lắp 368 — Tiến độ xây dựng</h1>
<p>Số liệu tự cập nhật mỗi khi có phần mới được đưa vào phần mềm. Lần cập nhật gần nhất: <b>${gioVietNam()}</b></p>
<div class="tong">
<div class="o"><b>${th.phanTram}%</b><span>tổng tiến độ</span></div>
<div class="o"><b>${th.xong}</b><span>việc đã hoàn thành</span></div>
<div class="o"><b>${th.dangLam}</b><span>việc đang làm</span></div>
<div class="o"><b>${th.cho}</b><span>việc đã lên kế hoạch</span></div>
<div class="o"><b>${th.ds.filter((p) => p.nhan === 'Đã chạy được').length}/${th.ds.length}</b><span>phân hệ đã chạy được</span></div>
${kt ? `<div class="o"><b>${kt.toLocaleString('vi-VN')}</b><span>bài kiểm thử tự động, đều đạt</span></div>` : ''}
</div>
<div class="thanh-lon"><i style="width:${th.phanTram}%"></i></div>
</div></header>
<main>
${nhomHtml}
<h2>Phần mới hoàn thành gần đây</h2>
<ul class="moi">${moi}</ul>
</main>
<footer>Tiến độ tính theo số việc đã hoàn thành trên tổng số việc đã lên kế hoạch của từng phân hệ. Mỗi việc chỉ tính xong khi đã qua toàn bộ kiểm thử tự động.</footer>
</body></html>
`;
}

function thanhChu(phanTram) {
  const day = Math.round(phanTram / 10);
  return `<span style="color:#1f6feb">${'█'.repeat(day)}</span><span style="color:#c9ced6">${'█'.repeat(10 - day)}</span>`;
}

export function banGoogleDoc(text, lienKetTrucTiep) {
  const viec = docHangDoi(text);
  const th = tongHop(viec);
  const kt = soBaiKiemThu(text);
  const td = 'style="border:1px solid #d0d5dc;padding:6px 8px;vertical-align:top"';
  const tdDau = 'style="border:1px solid #d0d5dc;padding:6px 8px;background:#14213d;color:#ffffff;font-weight:bold"';
  const bang = cauHinh.nhom
    .map((n) => {
      const ph = th.ds.filter((p) => p.nhom === n.ma);
      if (!ph.length) return '';
      return `<h3>${esc(n.ten)}</h3><table style="border-collapse:collapse;width:100%"><tr><td ${tdDau}>Phân hệ</td><td ${tdDau}>Phần mềm làm được gì</td><td ${tdDau}>Tiến độ</td><td ${tdDau}>Trạng thái</td></tr>${ph
        .map(
          (p) =>
            `<tr><td ${td}><b>${esc(p.ten)}</b></td><td ${td}>${esc(p.moTa)}</td><td ${td}>${thanhChu(p.phanTram)}<br><b>${p.phanTram}%</b> (${p.xong}/${p.tong} việc)</td><td ${td}><span style="color:${mauNhan[p.nhan]};font-weight:bold">${p.nhan}</span></td></tr>`,
        )
        .join('')}</table>`;
    })
    .join('');
  return `<html><head><meta charset="utf-8"></head><body style="font-family:Arial">
<h1>Phần mềm quản trị Công ty Cổ phần Xây lắp 368</h1>
<p style="color:#5b6472">Báo cáo tiến độ xây dựng — lập lúc ${gioVietNam()}</p>
<p><b>Xem tiến độ cập nhật trực tiếp:</b> <a href="${lienKetTrucTiep}">${lienKetTrucTiep}</a><br>
<b>Dùng thử phần mềm:</b> <a href="https://368.bonben.us">https://368.bonben.us</a> (dữ liệu giả lập, không có dữ liệu thật của 368)</p>
<h2>1. Tóm tắt</h2>
<table style="border-collapse:collapse;width:100%"><tr>
<td ${td}><span style="font-size:20pt;font-weight:bold;color:#1f6feb">${th.phanTram}%</span><br>tổng tiến độ</td>
<td ${td}><span style="font-size:20pt;font-weight:bold">${th.xong}</span><br>việc đã hoàn thành</td>
<td ${td}><span style="font-size:20pt;font-weight:bold">${th.cho + th.dangLam}</span><br>việc còn lại đã lên kế hoạch</td>
<td ${td}><span style="font-size:20pt;font-weight:bold">${th.ds.filter((p) => p.nhan === 'Đã chạy được').length}/${th.ds.length}</span><br>phân hệ đã chạy được</td>
${kt ? `<td ${td}><span style="font-size:20pt;font-weight:bold">${kt.toLocaleString('vi-VN')}</span><br>bài kiểm thử tự động, đều đạt</td>` : ''}
</tr></table>
<p>${thanhChu(th.phanTram)} <b>${th.phanTram}%</b></p>
<h2>2. Tiến độ theo phân hệ</h2>
${bang}
<h2>3. Cách làm</h2>
<ul>
<li>Làm theo quy định pháp luật hiện hành trước, mỗi yêu cầu pháp lý có mã riêng để tra ngược chức năng nào làm theo quy định nào. Quy trình, hạn mức duyệt, biểu mẫu riêng của 368 là phần cấu hình, chỉnh được khi 368 gửi tài liệu mà không phải viết lại phần mềm.</li>
<li>Mỗi phần mới chỉ được đưa vào khi đã qua toàn bộ kiểm thử tự động; bản dùng thử tự cập nhật trong vòng 15 phút.</li>
<li>Dữ liệu và hồ sơ đặt trên máy chủ của 368; AI chỉ đưa thông tin cho người có quyền xem, mọi con số AI trả lời đều phải khớp số liệu gốc.</li>
<li>Học chức năng của các phần mềm trong nước và quốc tế (FastCons, 1Office, Cleeksy, phần mềm cầu đường Mỹ, Trung Quốc) để không thiếu tính năng, không sao chép giao diện hay nội dung của họ.</li>
</ul>
<p style="color:#5b6472">Bản này là ảnh chụp tại thời điểm lập. Số liệu mới nhất luôn ở đường dẫn tiến độ trực tiếp phía trên.</p>
</body></html>`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = readFileSync(join(root, 'docs', '01-hang-doi-viec.md'), 'utf8');
  const i = process.argv.indexOf('--doc');
  if (i > 0) {
    writeFileSync(process.argv[i + 1], banGoogleDoc(text, 'https://368.bonben.us/tien-do.html'));
  } else {
    const ra = join(root, 'app', 'web', 'public', 'tien-do.html');
    mkdirSync(dirname(ra), { recursive: true });
    writeFileSync(ra, trangTrucTiep(text));
  }
}

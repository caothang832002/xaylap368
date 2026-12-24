# Tự cập nhật bản chạy thử trên máy Windows của chủ dự án (368.bonben.us).
# Được gọi mỗi 15 phút bởi D:\xaylap368-demo-cau-hinh\cap-nhat.ps1 (tệp mồi), sau khi kho D:\xaylap368-repo đã lấy main mới nhất.
# Chỉ thay bản đang chạy khi bản mới dựng thành công; lỗi thì quay về bản cũ. Không sửa tệp này nếu không phải việc triển khai.
$ErrorActionPreference = 'Continue'
$Repo = 'D:\xaylap368-repo'; $Dir = 'D:\xaylap368-demo'; $New = 'D:\xaylap368-demo-moi'; $Old = 'D:\xaylap368-demo-cu'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $log = "$Cfg\log\cap-nhat.txt"; $npmLog = "$Cfg\log\cap-nhat-chi-tiet.txt"
$node = 'C:\Program Files\nodejs\node.exe'; $npm = 'C:\Program Files\nodejs\npm.cmd'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
Set-Location $Cfg
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }
# -GiuDuongHam: chỉ dừng máy chủ và web, để nguyên đường hầm Cloudflare. Trước 22/12/2026 mỗi lần lên bản mới dừng cả đường hầm rồi nạp dữ liệu
# giả lập mới chạy lại, nên người dùng thấy "Error 1033" vài phút, ngày hơn chục lần.
function DungTienTrinh([switch]$GiuDuongHam) { $loc = if ($GiuDuongHam) { "Name='node.exe'" } else { "Name='node.exe' OR Name='cloudflared.exe'" }; Get-CimInstance Win32_Process -Filter $loc | Where-Object { $_.CommandLine -like '*xaylap368-demo*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 3 }
function KhoiDong { & powershell -NoProfile -ExecutionPolicy Bypass -File "$Cfg\chay-demo.ps1" }
function DoiTen($tu, $den) {
  for ($i = 0; $i -lt 10; $i++) {
    try { Rename-Item $tu (Split-Path $den -Leaf) -ErrorAction Stop; return $true } catch { Start-Sleep 3 }
  }
  Ghi "Khong doi ten duoc $tu -> $den"; return $false
}
function DangChay { try { (Invoke-WebRequest 'http://127.0.0.1:8080/api/suc-khoe' -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200 } catch { $false } }
# 15/12/2026 (GD-21c): bộ dữ liệu giả lập nạp theo lượt khoảng 3 phút, chỉ khi có bản mới nên nhiều ngày chưa đủ. Lệnh nạp ghi tệp này khi
# còn phần chưa nạp; lượt 15 phút không có bản mới thì nạp tiếp (tối đa 10 phút, bản đang chạy vẫn chạy), nạp đủ thì lệnh nạp xóa tệp.
$conNap = "$Cfg\nap-gia-lap-con-lai.txt"
function NapThem($S) {
  $khoa = "$Cfg\kiem-thu-chung.lock"
  if ((Test-Path $khoa) -and (((Get-Date) - (Get-Item $khoa).LastWriteTime).TotalMinutes -lt 90)) { return }
  Set-Content -Path $khoa -Value "Nap them gia lap $(Get-Date -Format s)"
  try {
    Ghi "Nap them du lieu gia lap ($(Get-Content $conNap -ErrorAction SilentlyContinue))."
    MoiTruong $S
    $env:NODE_ENV = 'production'; $env:SEED_CONG_TY_GIAY = '600'; $env:SEED_TRANG_THAI_FILE = $conNap
    "===== $(Get-Date) nap them =====" | Add-Content "$Cfg\log\nap-them.txt" -Encoding UTF8
    Push-Location "$Dir\app\server"; & $node dist/seed/cli.js *>> "$Cfg\log\nap-them.txt"; Pop-Location
    if (Test-Path $conNap) { Ghi "Nap them xong luot: $(Get-Content $conNap -ErrorAction SilentlyContinue)" } else { Ghi 'Da nap du bo du lieu gia lap.' }
  } finally {
    $env:SEED_CONG_TY_GIAY = $null; $env:SEED_TRANG_THAI_FILE = $null
    if ((Get-Content $khoa -ErrorAction SilentlyContinue) -like 'Nap them gia lap*') { Remove-Item $khoa -ErrorAction SilentlyContinue }
  }
}
# 11/12/2026: đường hầm Cloudflare (368.bonben.us) có thể tự tắt khi mạng lỗi lúc khởi động; máy chủ trong vẫn chạy nên DangChay không thấy.
function DuongHamChay { @(Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Where-Object { $_.CommandLine -like '*xaylap368-demo*' }).Count -gt 0 }
function DsDuongHam { @(Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Where-Object { $_.CommandLine -like '*xaylap368-demo*' } | Sort-Object CreationDate -Descending) }
# chay-demo.ps1 bật thêm một đường hầm trong khi đường hầm cũ còn chạy (hai cái cùng phục vụ được): chờ cái mới nối xong rồi tắt cái cũ.
function DonDuongHam { if ((DsDuongHam).Count -gt 1) { Start-Sleep 15; DsDuongHam | Select-Object -Skip 1 | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } } }
# Trang chờ tiếng Việt ở cổng 8080 trong lúc đổi bản (deploy/windows/trang-cho.cjs).
$script:trangCho = $null
function BatTrangCho { try { $script:trangCho = Start-Process $node -ArgumentList "`"$PSScriptRoot\trang-cho.cjs`"", '8080', 'xaylap368-demo-trang-cho' -WindowStyle Hidden -PassThru } catch { Ghi "Trang cho khong bat duoc: $_" } }
function TatTrangCho { if ($script:trangCho) { Stop-Process -Id $script:trangCho.Id -Force -ErrorAction SilentlyContinue; $script:trangCho = $null; Start-Sleep 1 } }
# Chạy lại demo sau khi đổi bản: tắt trang chờ, chạy, dọn đường hầm thừa.
function ChayLai { TatTrangCho; KhoiDong; DonDuongHam }
function MoiTruong($S) {
  $env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/xaylap368"
  $env:AUTH_SECRET = $S.auth; $env:CHO_PHEP_NAP_GIA_LAP = 'co'; $env:SEED_PASSWORD = $S.seed
  $env:INITIAL_ADMIN_USERNAME = 'quantri'; $env:INITIAL_ADMIN_PASSWORD = $S.admin; $env:UPLOAD_DIR = "$Cfg\uploads"
}

# DEMO-2: nạp lại dữ liệu giả lập gốc theo yêu cầu (nap-lai-yeu-cau.txt). Tệp hỏng cũng không chặn việc cập nhật.
function NapLaiDuLieu($S) {}
try { . "$PSScriptRoot\nap-lai-du-lieu.ps1" } catch { Ghi "Khong nap duoc nap-lai-du-lieu.ps1: $_" }

$lock = "$Cfg\cap-nhat.lock"
if ((Test-Path $lock) -and (((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes -lt 40)) { exit }
Set-Content $lock (Get-Date)
try {
  $S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json

  # 0. Gỡ khóa git bị kẹt (tệp .lock cũ hơn 10 phút) để lần lấy mã sau không đứng mãi.
  Get-ChildItem "$Repo\.git" -Recurse -Filter '*.lock' -ErrorAction SilentlyContinue | Where-Object { ((Get-Date) - $_.LastWriteTime).TotalMinutes -gt 10 } | ForEach-Object { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue; Ghi "Go khoa git ket: $($_.Name)" }

  # 1. Tự chữa: nếu thư mục đang chạy bị mất (lần cập nhật trước dở dang) thì khôi phục.
  if (-not (Test-Path "$Dir\app\server\dist\main.js")) {
    DungTienTrinh
    if (Test-Path $Dir) { Remove-Item $Dir -Recurse -Force }
    if (Test-Path "$New\.da-dung") { if (DoiTen $New $Dir) { Copy-Item "$Dir\.da-dung" "$Cfg\phien-ban.txt" -Force; Ghi 'Khoi phuc: dung ban moi da dung xong.' } }
    elseif (Test-Path "$Old\app\server\dist\main.js") { if (DoiTen $Old $Dir) { Ghi 'Khoi phuc: quay ve ban cu.' } }
    KhoiDong; Start-Sleep 20
  } elseif (-not (DangChay)) { Ghi 'Ban dang chay khong tra loi, khoi dong lai.'; DungTienTrinh -GiuDuongHam; ChayLai; Start-Sleep 20 } elseif (-not (DuongHamChay)) { Ghi 'Duong ham Cloudflare khong chay, khoi dong lai demo.'; DungTienTrinh; KhoiDong; Start-Sleep 20 }

  # M33-2 (docs/68 mục 9): đồng bộ hộp thư góp ý cho trợ lý AI (luồng G). Lỗi ở đây không ảnh hưởng việc cập nhật demo.
  try { & powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\gop-y-ai.ps1" } catch { Ghi "Dong bo gop y loi: $_" }
  # M28-13c: bản cài thử tìm theo nghĩa (chủ dự án yêu cầu 07/12/2026) — giữ tiến trình mô hình chạy; lần đầu thì cài ở cửa sổ ẩn.
  try { & powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\tim-theo-nghia.ps1" } catch { Ghi "Tim theo nghia loi: $_" }
  # 07/12/2026: nhập công trình thật của 368 từ tệp nằm ngoài kho (log\nhap-cong-trinh.json) khi có tệp mới.
  try { & powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\nhap-cong-trinh.ps1" } catch { Ghi "Nhap cong trinh loi: $_" }
  # 10/12/2026: nạp tệp mẫu BIM và ảnh 360 (giả lập) vào dự án GL-CAU-01 một lần để xem thử chức năng.
  try { & powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\nap-mau-bim-360.ps1" } catch { Ghi "Nap mau BIM loi: $_" }

  # 2. Có bản mới trên GitHub không?
  $remote = "$(git -C $Repo rev-parse origin/main)".Trim()
  $cur = "$(Get-Content "$Cfg\phien-ban.txt" -ErrorAction SilentlyContinue)".Trim()
  # 10/12/2026: cờ nhường máy (docs/02 mục "Nhường máy cho demo"). Demo đã đúng bản mới nhất thì gỡ cờ.
  $hoan = "$Cfg\demo-bi-hoan.txt"; $nhuong = "$Cfg\demo-cho-cap-nhat.flag"
  if (-not $remote -or $remote -eq $cur) {
    Remove-Item $hoan, $nhuong -ErrorAction SilentlyContinue
    if ((Test-Path $conNap) -and (DangChay)) { NapThem $S }
    elseif (DangChay) { NapLaiDuLieu $S }   # DEMO-2: chỉ làm khi có yêu cầu nạp lại dữ liệu gốc
    return
  }
  # 22/12/2026: bản mới chỉ đổi tài liệu, bài kiểm thử, tệp triển khai (chạy thẳng từ kho) thì không dựng lại, web không phải dừng.
  if ($cur) {
    $doi = @(git -C $Repo diff --name-only $cur $remote 2>$null); $docDuoc = $LASTEXITCODE -eq 0
    if ($docDuoc -and -not ($doi | Where-Object { $_ -notmatch '^"?(docs/|tests/|deploy/|\.github/|[^/]*\.md$)' })) {
      Set-Content "$Cfg\phien-ban.txt" $remote; Ghi "Ban $remote chi doi tai lieu, kiem thu, trien khai: khong dung lai demo."
      Remove-Item $hoan, $nhuong -ErrorAction SilentlyContinue
      return
    }
  }
  Ghi "Co ban moi $remote (dang chay '$cur'). Bat dau dung ban moi."

  # 06/12: Grok/Antigravity đang chạy kiểm thử thì không dựng (cùng lúc làm máy hết bộ nhớ, sập cả PostgreSQL); để lượt 15 phút sau.
  $khoaKt = "$Cfg\kiem-thu-chung.lock"
  if ((Test-Path $khoaKt) -and (((Get-Date) - (Get-Item $khoaKt).LastWriteTime).TotalMinutes -lt 90)) {
    Ghi "Co ban moi nhung may dang chay kiem thu ($(Get-Content $khoaKt -ErrorAction SilentlyContinue)), de luot sau."
    # 10/12/2026 (chủ dự án duyệt): hai làn chạy liền nhau nên demo bị hoãn mãi. Hoãn quá 1 giờ thì đặt cờ để Grok, Antigravity
    # không nhận việc mới cho tới khi demo lên xong. Không dựng chen ngang vì dựng cùng lúc kiểm thử làm máy hết bộ nhớ (06/12).
    if (-not (Test-Path $hoan)) { Set-Content $hoan (Get-Date -Format s) }
    elseif ((((Get-Date) - (Get-Item $hoan).LastWriteTime).TotalMinutes -ge 60) -and -not (Test-Path $nhuong)) {
      Set-Content $nhuong "Demo hoan tu $(Get-Content $hoan)"; Ghi 'Demo da hoan qua 1 gio: dat co de Grok, Antigravity nhuong may luot toi.'
    }
    return
  }
  Set-Content -Path $khoaKt -Value "Cap nhat demo $(Get-Date -Format s)"
  $daGiuMay = $true

  # 3. Dựng bản mới ở thư mục riêng, bản đang chạy vẫn chạy.
  if (Test-Path $New) { Remove-Item $New -Recurse -Force }
  robocopy $Repo $New /MIR /XD .git node_modules /NFL /NDL /NJH /NJS /NP | Out-Null
  "===== $(Get-Date) $remote =====" | Set-Content $npmLog -Encoding UTF8
  MoiTruong $S
  $env:NODE_ENV = $null
  Push-Location $New
  & $npm ci --no-audit --no-fund *>> $npmLog; $ok = $LASTEXITCODE -eq 0
  if ($ok) { & $npm run build *>> $npmLog; $ok = $LASTEXITCODE -eq 0 }
  Pop-Location
  if (-not $ok) { Ghi 'Dung ban moi loi, giu nguyen ban dang chay.'; return }
  Set-Content "$New\.da-dung" $remote

  # 4. Đổi bản: dừng máy chủ và web (đường hầm vẫn chạy, người dùng thấy trang chờ), cập nhật bảng dữ liệu, đổi thư mục, chạy.
  # Xóa bản cũ hơn (vài trăm nghìn tệp node_modules, hơn một phút) TRƯỚC khi dừng web: lượt 22/12 12:58 web dừng 125 giây chủ yếu vì bước này.
  if (Test-Path $Old) { Remove-Item $Old -Recurse -Force }
  $tDung = Get-Date
  DungTienTrinh -GiuDuongHam
  BatTrangCho
  Push-Location "$New\app\server"; & $npm run db:deploy *>> $npmLog; $ok = $LASTEXITCODE -eq 0; Pop-Location
  if (-not $ok) { Ghi 'Cap nhat bang du lieu loi, chay lai ban cu.'; ChayLai; return }
  if (-not (DoiTen $Dir $Old)) { ChayLai; return }
  if (-not (DoiTen $New $Dir)) { DoiTen $Old $Dir | Out-Null; ChayLai; return }
  $env:NODE_ENV = 'production'
  ChayLai
  # 11/12/2026: máy bận thì bản mới mở chậm hơn 20 giây (13:45 và 18:56 bị quay về bản cũ oan); chờ tối đa khoảng 2 phút rưỡi.
  for ($i = 0; $i -lt 50 -and -not (DangChay); $i++) { Start-Sleep 3 }
  if (DangChay) {
    Set-Content "$Cfg\phien-ban.txt" $remote; Ghi "Da len ban $remote, chay binh thuong. Web dung $([int]((Get-Date) - $tDung).TotalSeconds) giay."
    # Nạp dữ liệu giả lập mới SAU khi web đã chạy lại (như NapThem): bước này mất vài phút, trước đây web phải chờ.
    $env:SEED_TRANG_THAI_FILE = $conNap
    Push-Location "$Dir\app\server"; & $node dist/seed/cli.js *>> $npmLog; Pop-Location
    $env:SEED_TRANG_THAI_FILE = $null
  }
  else {
    Ghi 'Ban moi khong chay, quay lai ban cu.'
    DungTienTrinh -GiuDuongHam
    BatTrangCho
    if (DoiTen $Dir 'D:\xaylap368-demo-hong') { DoiTen $Old $Dir | Out-Null }
    ChayLai
    Remove-Item 'D:\xaylap368-demo-hong' -Recurse -Force -ErrorAction SilentlyContinue
    Set-Content "$Cfg\phien-ban.txt" $remote   # không thử lại bản hỏng này; chờ bản sau
  }
} finally {
  # Đã giữ máy để dựng (thành hay hỏng) thì gỡ cờ nhường máy, để hai làn làm tiếp.
  if ($daGiuMay) { Remove-Item "$Cfg\demo-bi-hoan.txt", "$Cfg\demo-cho-cap-nhat.flag" -ErrorAction SilentlyContinue }
  if ((Get-Content "$Cfg\kiem-thu-chung.lock" -ErrorAction SilentlyContinue) -like 'Cap nhat demo*') { Remove-Item "$Cfg\kiem-thu-chung.lock" -ErrorAction SilentlyContinue }
  Set-Location $Cfg; Remove-Item $lock -ErrorAction SilentlyContinue }

# Làn D: Antigravity CLI (agy, gói Google AI Ultra) làm một việc mỗi lần chạy trên máy Windows của chủ dự án (docs/02 mục "Làn D").
# Được lịch Windows "Xay lap 368 - Antigravity lam viec" gọi mỗi giờ (phút 42). Chỉ đẩy lên nhánh agy/<mã>; KHÔNG bao giờ đẩy lên main.
# Sao từ grok-lan-c.ps1 (làn C), chỉ khác tên công cụ, thư mục, cơ sở dữ liệu kiểm thử, nhãn và tiền tố nhánh.
# Luồng A (Claude) kiểm tra nhánh đó, chạy toàn bộ kiểm thử, đạt mới gộp. Không sửa tệp này nếu không phải việc triển khai.
$ErrorActionPreference = 'Continue'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $W = 'D:\xaylap368-agy'; $Repo = 'D:\xaylap368-repo'
$log = "$Cfg\log\agy.txt"; $chiTiet = "$Cfg\log\agy-chi-tiet.txt"; $boQua = "$Cfg\agy-dem-loi.txt"
$npm = 'C:\Program Files\nodejs\npm.cmd'; $psql = 'C:\Program Files\PostgreSQL\16\bin\psql.exe'
$agy = @((Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'), (Join-Path $env:USERPROFILE '.local\bin\agy.exe'), (Join-Path $env:LOCALAPPDATA 'Programs\agy\agy.exe')) | Where-Object { Test-Path $_ } | Select-Object -First 1
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
if (-not $agy) { $g = Get-Command agy -ErrorAction SilentlyContinue; if ($g) { $agy = $g.Source } }
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }

$lock = "$Cfg\agy.lock"
if ((Test-Path $lock) -and (((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes -lt 75)) { exit }
Set-Content $lock (Get-Date)
try {
  if (-not $agy) { Ghi 'Chua cai Antigravity CLI (agy).'; return }
  # 10/12/2026: demo bị hoãn quá 1 giờ vì máy luôn bận kiểm thử (cap-nhat.ps1 đặt cờ) thì nhường máy lượt này.
  $nhuong = "$Cfg\demo-cho-cap-nhat.flag"
  if ((Test-Path $nhuong) -and (((Get-Date) - (Get-Item $nhuong).LastWriteTime).TotalHours -lt 3)) { Ghi 'Nhuong may cho cap nhat demo, de luot sau.'; return }
  if (-not (Test-Path "$W\.git")) {
    $url = git -C $Repo remote get-url origin
    git clone -q $url $W 2>&1 | Out-Null
    if (-not (Test-Path "$W\.git")) { Ghi 'Khong tai duoc kho.'; return }
  }
  Set-Location $W
  git fetch -q --prune origin 2>&1 | Out-Null
  git checkout -q -f main 2>&1 | Out-Null; git reset -q --hard origin/main; git clean -q -fd

  # Kiểm chéo (docs/02 mục "Kiểm chéo", anh Cao Thắng đồng ý 03/12): kiểm tối đa 1 nhánh của làn kia trước.
  . (Join-Path $PSScriptRoot 'kiem-cheo.ps1')
  $goiAI = { param($tep)
    $p = Start-Process -FilePath $agy -ArgumentList @('-p', '"Read the file .kiem-cheo-nhiem-vu.md in the current directory (Vietnamese) and carry out exactly what it says."', '--dangerously-skip-permissions') -WorkingDirectory $W -NoNewWindow -PassThru -RedirectStandardOutput "$Cfg\log\agy-kiem-cheo.txt" -RedirectStandardError "$Cfg\log\agy-kiem-cheo-loi.txt"
    if (-not $p.WaitForExit(20 * 60 * 1000)) { Stop-Process -Id $p.Id -Force }
  }
  $daKiem = @(KiemCheo -Toi 'Antigravity' -Ban 'Grok' -TienToBan 'grok' -NhanLoiBan 'Grok' -BaoCaoBan 'GROK-BAO-CAO.md' -CoSoDuLieu 'xaylap368_agy_kt' -GoiAI $goiAI)[-1]
  if ($daKiem -eq $true) { return }
  git checkout -q -f main 2>&1 | Out-Null; git reset -q --hard origin/main; git clean -q -fd

  $hangDoi = Get-Content 'docs\01-hang-doi-viec.md' -Encoding UTF8
  # Số lần Claude đã ghi "Agy lần N không đạt" trong dòng của một việc.
  function SoLanKhongDat([string]$dongViec) { ([regex]::Matches($dongViec, 'Agy lần \d+ không đạt')).Count }

  # Dọn nhánh agy mà Claude đã xử lý xong (anh Cao Thắng đồng ý 29/11): việc đã XONG, hoặc lần làm đó đã bị ghi không đạt.
  # Máy chủ của Claude không xóa được nhánh trên GitHub nên máy này xóa thay. Nhánh chưa kiểm thì giữ nguyên.
  # Lần làm thứ k của một việc nằm trên nhánh agy/<mã> (k = 1) hoặc agy/<mã>-l<k>.
  $dangCho = @()
  foreach ($r in @(git ls-remote --heads origin 'agy/*')) {
    $tenNhanh = $r -replace '.*refs/heads/',''
    if ($tenNhanh -notmatch '^agy/([A-Z0-9]+-[0-9a-z]+?)(?:-l(\d+))?$') { $dangCho += $tenNhanh; continue }
    $maNhanh = $Matches[1]; $lan = if ($Matches[2]) { [int]$Matches[2] } else { 1 }
    $dongNhanh = $hangDoi | Where-Object { $_ -match "^\| *$([regex]::Escape($maNhanh)) *\|" } | Select-Object -First 1
    $daXuLy = $dongNhanh -and (($dongNhanh -match '\| *XONG *\|') -or ($lan -le (SoLanKhongDat $dongNhanh)))
    if ($daXuLy) {
      git push -q origin --delete $tenNhanh 2>&1 | Add-Content $chiTiet
      if ($LASTEXITCODE -eq 0) { Ghi "Da xoa nhanh da xu ly: $tenNhanh" } else { Ghi "Khong xoa duoc nhanh $tenNhanh"; $dangCho += $tenNhanh }
    } else { $dangCho += $tenNhanh }
  }
  # Còn nhánh chờ Claude kiểm thì chưa làm việc mới (việc sau có thể dựa vào việc trước).
  if ($dangCho.Count) { Ghi "Con nhanh cho kiem: $($dangCho -join ', ')"; return }

  # Việc đầu tiên trong hàng đợi có nhãn (Làn D) và trạng thái CHO, chưa quá 2 lần không đạt.
  $dem = @{}; if (Test-Path $boQua) { Get-Content $boQua | ForEach-Object { $p = $_ -split '\s+'; if ($p.Count -ge 2) { $dem[$p[0]] = [int]$p[1] } } }
  $viec = $null
  # Bỏ qua việc mà các việc ghi sau chữ "Cần"/"sau" ở cột Ghi chú chưa XONG (05/12: cho phép giao trước việc phụ thuộc).
  $trangThai = @{}; foreach ($d in $hangDoi) { $c = $d -split '\|'; if ($c.Count -ge 7 -and $c[1].Trim() -match '^[A-Z0-9]+-[0-9a-z]+$') { $trangThai[$c[1].Trim()] = $c[4].Trim() } }
  $chuaXong = { param($dong) $c = $dong -split '\|'; if ($c.Count -lt 7) { return @() }; $m = [regex]::Match($c[6], '(Cần|sau)\s+([^.;]*)'); if (-not $m.Success) { return @() }; @([regex]::Matches($m.Groups[2].Value, '[A-Z]+[0-9]*-[0-9]+[a-z]?') | ForEach-Object { $_.Value } | Where-Object { $trangThai.ContainsKey($_) -and $trangThai[$_] -notmatch '^XONG' }) }
  foreach ($d in $hangDoi) {
    if ($d -match '^\| *([A-Z0-9]+-[0-9a-z]+) *\|(.*)\(Làn D\)(.*)\| *CHO *\|') {
      $ma = $Matches[1]; $doi = @(& $chuaXong $d); if ($doi.Count) { Ghi "Viec $ma con cho: $($doi -join ', ')"; continue }
      if (-not $dem.ContainsKey($ma) -or $dem[$ma] -lt 2) { $viec = $ma; $dong = $d; break }
    }
  }
  if (-not $viec) { Ghi 'Lan D het viec.'; return }
  Ghi "Bat dau viec $viec"

  # Lần làm lại dùng tên nhánh có số lần (agy/<mã>-l2, -l3) để biết nhánh nào đã được Claude xét.
  $soLoi = SoLanKhongDat $dong
  $nhanh = if ($soLoi -gt 0) { "agy/$viec-l$($soLoi + 1)" } else { "agy/$viec" }
  git checkout -q -b $nhanh
  & $npm ci *>> $chiTiet

  # Cơ sở dữ liệu kiểm thử riêng, không đụng cơ sở dữ liệu của bản chạy thử.
  $S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json
  $env:PGPASSWORD = $S.pg
  & $psql -q -h localhost -U postgres -c 'DROP DATABASE IF EXISTS xaylap368_agy_kt;' -c 'CREATE DATABASE xaylap368_agy_kt;' *>> $chiTiet
  $env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/xaylap368_agy_kt"
  $env:AUTH_SECRET = 'chi-dung-cho-kiem-thu'; Remove-Item Env:PGPASSWORD
  Push-Location 'app\server'; & $npm run db:deploy *>> $chiTiet; Pop-Location

  $loiTruoc = if ($dong -match 'Agy lần [0-9]+ không đạt[^|]*') { "Lần trước Claude kiểm không đạt: $($Matches[0]). Sửa đúng chỗ đó." } else { '' }
  $loiNhac = @"
Bạn là LÀN D (Antigravity) của dự án phần mềm quản trị Công ty Cổ phần Xây lắp 368, thư mục hiện tại là kho mã. Không có người trực, không hỏi lại.
Làm DUY NHẤT việc $viec trong docs/01-hang-doi-viec.md. Trước khi viết mã, đọc CLAUDE.md, docs/02-quy-trinh-tu-dong.md (ràng buộc kỹ thuật, ràng buộc nội dung, mục "Làn C" và "Làn D"), docs/60-giao-dien.md và đặc tả ghi ở cột Đặc tả của việc đó; đọc mã đang có để dùng lại bảng, quyền, bộ thành phần giao diện, không làm trùng.
Bắt buộc: viết bài kiểm thử cho phần mới; chạy "npm run typecheck" và "npm test -- --maxWorkers=2" (máy chỉ đủ bộ nhớ cho 2 luồng kiểm thử; cơ sở dữ liệu kiểm thử đã đặt sẵn trong biến DATABASE_URL) cho đến khi đạt hết; tiếng Việt cho chữ trên giao diện, tên biến tiếng Anh; tiền là số nguyên đồng.
Cấm: sửa deploy/, .github/, docs/01-hang-doi-viec.md, các tệp đặc tả docs/40–62; chạy git commit, git push, đổi nhánh; xóa tệp ngoài thư mục kho; đưa dữ liệu thật hay mật khẩu vào kho; bật quy tắc pháp lý CHAN.
$loiTruoc
Xong thì ghi tóm tắt ngắn bằng tiếng Việt vào tệp AGY-BAO-CAO.md (bắt buộc, Claude đọc tệp này khi kiểm) ở gốc kho: đã làm gì, bài kiểm thử nào, kết quả typecheck và test.
"@
  # Nhiệm vụ ghi ra tệp (tránh lỗi trích dẫn dòng lệnh), xóa trước khi ghi git.
  Set-Content "$W\.agy-nhiem-vu.md" $loiNhac -Encoding UTF8
  # 06/12: giữ khóa chung khi AI làm việc (AI tự chạy kiểm thử) để bản demo không dựng cùng lúc làm máy hết bộ nhớ.
  Set-Content -Path "$Cfg\kiem-thu-chung.lock" -Value "Antigravity viec $viec $(Get-Date -Format s)"
  $p = Start-Process -FilePath $agy -ArgumentList @('-p', '"Read the file .agy-nhiem-vu.md in the current directory (Vietnamese) and carry out exactly what it says."', '--dangerously-skip-permissions') -WorkingDirectory $W -NoNewWindow -PassThru -RedirectStandardOutput "$Cfg\log\agy-phien.txt" -RedirectStandardError "$Cfg\log\agy-phien-loi.txt"
  if (-not $p.WaitForExit(55 * 60 * 1000)) { Stop-Process -Id $p.Id -Force; Ghi "Viec ${viec} qua 55 phut, dung." }
  Remove-Item "$Cfg\kiem-thu-chung.lock" -ErrorAction SilentlyContinue

  # Bỏ mọi thay đổi ở vùng cấm rồi mới ghi.
  Remove-Item "$W\.agy-nhiem-vu.md" -ErrorAction SilentlyContinue
  git checkout -q origin/main -- deploy .github docs/01-hang-doi-viec.md 2>&1 | Out-Null
  git clean -q -fd -- deploy .github
  git add -A
  if (-not (git diff --cached --name-only)) {
    $dem[$viec] = 1 + [int]$dem[$viec]; $dem.GetEnumerator() | ForEach-Object { "$($_.Key) $($_.Value)" } | Set-Content $boQua
    Ghi "Viec ${viec}: Antigravity khong tao thay doi nao (lan $($dem[$viec]))."; return
  }
  git -c user.name='Antigravity (lan D)' -c user.email='agy-lan-d@xaylap368.invalid' commit -q -m "Làn D (Antigravity): việc $viec — chờ Claude kiểm" 2>&1 | Out-Null
  git push -q origin $nhanh 2>&1 | Add-Content $chiTiet
  if ($LASTEXITCODE -eq 0) { Ghi "Da day nhanh $nhanh, cho Claude kiem." } else { Ghi "Day nhanh $nhanh loi (xem agy-chi-tiet.txt)." }
} finally {
  Set-Location $Cfg
  git -C $W checkout -q -f main 2>&1 | Out-Null
  Remove-Item $lock -ErrorAction SilentlyContinue
}

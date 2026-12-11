# Kiểm chéo giữa làn C (Grok) và làn D (Antigravity) — anh Cao Thắng đồng ý 03/12/2026 (docs/02 mục "Kiểm chéo").
# Được grok-lan-c.ps1 và agy-lan-d.ps1 nạp (dot-source). Mỗi lượt, trước khi làm việc của mình, làn này kiểm
# tối đa 1 nhánh của làn kia: chính TỆP NÀY chạy typecheck + toàn bộ kiểm thử (không tin lời AI), rồi mới nhờ AI
# của làn này đọc đặc tả và phần thay đổi để cho ý kiến ĐẠT / KHÔNG ĐẠT. Đạt thì gộp gọn vào main; không đạt thì
# ghi lý do vào docs/01 để làn kia làm lại. Việc có chữ "(Claude kiểm)" thì để luồng A (Claude) kiểm.
# Trả về $true nếu lượt này đã dùng để kiểm chéo (gộp hoặc ghi không đạt), khi đó làn không làm việc mới nữa.

function KiemCheo {
  param(
    [string]$Toi,          # tên làn đang chạy, ví dụ 'Grok' hoặc 'Antigravity'
    [string]$Ban,          # tên làn được kiểm
    [string]$TienToBan,    # tiền tố nhánh của làn được kiểm: 'agy' hoặc 'grok'
    [string]$NhanLoiBan,   # chữ trong ghi chú không đạt của làn được kiểm: 'Agy' hoặc 'Grok'
    [string]$BaoCaoBan,    # tệp báo cáo làn được kiểm để lại: 'AGY-BAO-CAO.md' hoặc 'GROK-BAO-CAO.md'
    [string]$CoSoDuLieu,   # cơ sở dữ liệu kiểm thử riêng của làn đang chạy
    [scriptblock]$GoiAI    # nhận đường dẫn tệp nhiệm vụ, chạy AI của làn đang chạy, trả về khi xong
  )
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  function DemKhongDat([string]$dong) { ([regex]::Matches($dong, "$NhanLoiBan lần \d+ không đạt")).Count }
  function DocHangDoi { [IO.File]::ReadAllText((Join-Path (Get-Location) 'docs\01-hang-doi-viec.md'), $utf8) }
  function SuaDong([string]$ma, [scriptblock]$sua) {
    $p = Join-Path (Get-Location) 'docs\01-hang-doi-viec.md'
    $dong = [IO.File]::ReadAllText($p, $utf8) -split "`n"
    for ($i = 0; $i -lt $dong.Count; $i++) {
      if ($dong[$i] -match "^\| *$([regex]::Escape($ma)) *\|") {
        $cuoi = if ($dong[$i].EndsWith("`r")) { "`r" } else { '' }
        $c = $dong[$i].TrimEnd("`r") -split '\|'
        & $sua $c
        $dong[$i] = ($c -join '|') + $cuoi
        break
      }
    }
    [IO.File]::WriteAllText($p, ($dong -join "`n"), $utf8)
  }
  function DayMain([string]$thongDiep) {
    git add docs/01-hang-doi-viec.md
    git -c user.name="Kiem cheo ($Toi)" -c user.email='kiem-cheo@xaylap368.invalid' commit -q -m $thongDiep 2>&1 | Out-Null
    for ($k = 0; $k -lt 3; $k++) {
      git push -q origin HEAD:main 2>&1 | Add-Content $chiTiet
      if ($LASTEXITCODE -eq 0) { return $true }
      git pull -q --rebase origin main 2>&1 | Add-Content $chiTiet
    }
    return $false
  }

  # 1. Chọn nhánh chờ kiểm của làn kia.
  $hd = (DocHangDoi) -split "`n"
  $chon = $null
  foreach ($r in @(git ls-remote --heads origin "$TienToBan/*")) {
    $ten = $r -replace '.*refs/heads/', ''
    if ($ten -notmatch "^$TienToBan/([A-Z0-9]+-[0-9a-z]+?)(?:-l(\d+))?$") { continue }
    $ma = $Matches[1]; $lan = if ($Matches[2]) { [int]$Matches[2] } else { 1 }
    $dong = $hd | Where-Object { $_ -match "^\| *$([regex]::Escape($ma)) *\|" } | Select-Object -First 1
    if (-not $dong -or $dong -match '\(Claude kiểm\)') { continue }
    if ($dong -match '\| *(CHO|DANG-LAM) *\|' -and $lan -gt (DemKhongDat $dong)) { $chon = @{ Nhanh = $ten; Ma = $ma; Dong = $dong }; break }
  }
  if (-not $chon) { return $false }
  $ma = $chon.Ma; $nhanh = $chon.Nhanh
  Ghi "Kiem cheo: $Toi kiem nhanh $nhanh"

  # 2. Đưa nhánh lên trên main mới nhất; xung đột thì làn đang kiểm tự gỡ (từ 11/12/2026).
  # Kho riêng của làn chưa đặt tên người ghi nên git rebase báo lỗi "Please tell me who you are" (sửa 03/12).
  git config user.name "Kiem cheo ($Toi)"; git config user.email 'kiem-cheo@xaylap368.invalid'
  git fetch -q origin "+refs/heads/${nhanh}:refs/remotes/origin/$nhanh" 2>&1 | Out-Null
  git checkout -q -f -B kiem-cheo "origin/$nhanh" 2>&1 | Out-Null
  $raRebase = @(git rebase -q origin/main 2>&1)
  $okRebase = ($LASTEXITCODE -eq 0)
  $raRebase | Add-Content $chiTiet
  $ketQua = $null; $lyDo = ''
  if (-not $okRebase) {
    git rebase --abort 2>&1 | Out-Null
    # 11/12/2026 (chủ dự án duyệt): xung đột không đẩy về Claude nữa vì nhánh nằm chờ nhiều giờ. Gộp main mới nhất vào
    # nhánh; AI của làn đang kiểm gỡ xung đột (giữ thay đổi của cả hai phía), rồi typecheck và toàn bộ kiểm thử quyết định.
    # Không gỡ được thì ghi không đạt để làn kia làm lại trên main mới nhất.
    git checkout -q -f -B kiem-cheo "origin/$nhanh" 2>&1 | Out-Null
    @(git merge -q --no-edit origin/main 2>&1) | Add-Content $chiTiet
    if ($LASTEXITCODE -ne 0) {
      $xd = @(git diff --name-only --diff-filter=U)
      $xdCam = @($xd | Where-Object { $_ -match '^(deploy/|\.github/|docs/01-hang-doi-viec\.md$|docs/(4[0-9]|5[0-9]|6[0-9])-)' })
      $daGo = $false
      if ($xd.Count -and -not $xdCam.Count) {
        Ghi "Kiem cheo ${ma}: xung dot voi main o $($xd -join ', '), $Toi tu go."
        $nvXd = @"
Bạn là người KIỂM CHÉO ($Toi) của dự án phần mềm quản trị Công ty Cổ phần Xây lắp 368. Thư mục hiện tại là kho mã, đang gộp main mới nhất vào nhánh $nhanh (việc $ma) và có xung đột. Không có người trực, không hỏi lại.
Chỉ làm một việc: gỡ xung đột trong đúng các tệp sau: $($xd -join ', ').
Quy tắc: giữ thay đổi của CẢ HAI phía (thường là cả hai cùng thêm mục menu, đường dẫn trang, mô-đun, bài kiểm thử: giữ đủ cả hai, đúng thứ tự hợp lý). Không bỏ phần nào của main. Không sửa gì khác ngoài chỗ xung đột. Xóa hết dấu <<<<<<<, =======, >>>>>>>.
Xong thì chạy git add cho từng tệp trên. CẤM git commit, git push, đổi nhánh, sửa tệp khác.
"@
        $tepNvXd = Join-Path (Get-Location) '.kiem-cheo-go-xung-dot.md'
        [IO.File]::WriteAllText($tepNvXd, $nvXd, $utf8)
        & $GoiAI $tepNvXd | Out-Null
        Remove-Item $tepNvXd -ErrorAction SilentlyContinue
        $conXd = @(git diff --name-only --diff-filter=U)
        $conDau = @(git grep -l -E '^(<<<<<<<|>>>>>>>) ' -- $xd 2>$null)
        if (-not $conXd.Count -and -not $conDau.Count) {
          git -c core.editor=true commit -q --no-edit 2>&1 | Add-Content $chiTiet
          $daGo = ($LASTEXITCODE -eq 0)
        }
      }
      if (-not $daGo) {
        git merge --abort 2>&1 | Out-Null
        $ketQua = 'KHONG-DAT'
        $lyDo = "xung đột với main mới nhất ở $($xd -join ', ') chưa gỡ được; làm lại việc trên main mới nhất"
      }
    }
  }

  # 3. Vùng cấm: tệp này tự kiểm, không cần AI.
  $tep = @(git diff --name-only origin/main...HEAD)
  $cam = @($tep | Where-Object { $_ -match '^(deploy/|\.github/|docs/01-hang-doi-viec\.md$|docs/(4[0-9]|5[0-9]|6[0-9])-)' })
  if (-not $ketQua -and $cam.Count) { $ketQua = 'KHONG-DAT'; $lyDo = "sửa vùng cấm ($($cam -join ', '))" }

  # 4. Typecheck và toàn bộ kiểm thử trên cơ sở dữ liệu kiểm thử riêng.
  if (-not $ketQua) {
    & $npm ci *>> $chiTiet
    $S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json
    $env:PGPASSWORD = $S.pg
    & $psql -q -h localhost -U postgres -c "DROP DATABASE IF EXISTS $CoSoDuLieu;" -c "CREATE DATABASE $CoSoDuLieu;" *>> $chiTiet
    Remove-Item Env:PGPASSWORD
    $env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/$CoSoDuLieu"
    $env:AUTH_SECRET = 'chi-dung-cho-kiem-thu'
    Push-Location 'app\server'; & $npm run db:deploy *>> $chiTiet; $okDb = ($LASTEXITCODE -eq 0); Pop-Location
    & $npm run typecheck *>> $chiTiet; $okTc = ($LASTEXITCODE -eq 0)
    # 04/12: hai làn chạy kiểm thử cùng lúc trên một PostgreSQL làm máy hết bộ nhớ ("out of memory"), mọi bài đều trượt oan.
    # Nay: chờ tới lượt (khóa chung cho cả hai làn), chạy 2 luồng kiểm thử; nếu vẫn hết bộ nhớ thì không tính là không đạt.
    $khoa = "$Cfg\kiem-thu-chung.lock"
    for ($w = 0; $w -lt 90 -and (Test-Path $khoa) -and ((Get-Date) - (Get-Item $khoa).LastWriteTime).TotalMinutes -lt 90; $w++) { Start-Sleep -Seconds 30 }
    Set-Content -Path $khoa -Value "$Toi $(Get-Date -Format s)"
    try {
      $raTest = @(& $npm test -- --maxWorkers=2 2>&1); $okTest = ($LASTEXITCODE -eq 0)
    } finally { Remove-Item $khoa -ErrorAction SilentlyContinue }
    $raTest | Add-Content $chiTiet
    if ($okDb -and $okTc -and -not $okTest -and (@($raTest | Where-Object { "$_" -match 'out of memory|Timeout waiting for worker' }).Count -gt 0)) {
      Ghi "Kiem cheo ${ma}: may het bo nho khi chay kiem thu, khong tinh la khong dat, de luot sau kiem lai."
      git checkout -q -f main 2>&1 | Out-Null; git reset -q --hard origin/main
      return $true
    }
    if (-not ($okDb -and $okTc -and $okTest)) {
      $ketQua = 'KHONG-DAT'
      $lyDo = (@(if (-not $okDb) { 'tạo bảng lỗi' }; if (-not $okTc) { 'typecheck lỗi' }; if (-not $okTest) { 'có bài kiểm thử không qua' }) -join ', ') + ' khi chạy trên nhánh đã đưa lên main mới nhất'
    }
  }

  # 5. AI của làn này đọc đặc tả và phần thay đổi, chỉ cho ý kiến, không sửa mã.
  if (-not $ketQua) {
    $nv = @"
Bạn là người KIỂM CHÉO ($Toi) của dự án phần mềm quản trị Công ty Cổ phần Xây lắp 368. Thư mục hiện tại là kho mã, đang ở nhánh $Ban vừa làm cho việc $ma. Không có người trực, không hỏi lại.
Typecheck và toàn bộ kiểm thử ĐÃ ĐẠT (máy đã tự chạy). Việc của bạn chỉ là đọc và cho ý kiến:
1. Đọc dòng việc $ma trong docs/01-hang-doi-viec.md, CLAUDE.md, docs/02-quy-trinh-tu-dong.md (ràng buộc nội dung) và đặc tả ở cột Đặc tả của việc đó.
2. Xem phần thay đổi: git diff origin/main...HEAD (chỉ đọc), và tệp $BaoCaoBan nếu có.
3. Kết luận KHONG-DAT nếu có một trong các lỗi: làm thiếu phần chính của việc theo đặc tả; phần mới không có bài kiểm thử thật sự kiểm nó; bài kiểm thử bị nới lỏng hay bỏ qua cho dễ qua; có dữ liệu thật, số căn cước, tài khoản ngân hàng, số điện thoại thật, mật khẩu hay khóa bí mật; đụng tới cách tính tiền, thanh toán, quy tắc pháp lý mà việc không yêu cầu; bật quy tắc CHAN; chữ trên giao diện không phải tiếng Việt; tiền dùng số thực thay vì số nguyên đồng; chép giao diện hay chữ của phần mềm khác. Lỗi nhỏ về cách viết thì vẫn ĐẠT.
CẤM sửa, tạo hay xóa bất kỳ tệp nào khác, cấm git commit, git push, đổi nhánh.
Cuối cùng ghi tệp .ket-qua-kiem-cheo.txt ở gốc kho đúng 2 dòng: dòng 1 là DAT hoặc KHONG-DAT; dòng 2 là lý do một câu tiếng Việt.
"@
    $tepNv = Join-Path (Get-Location) '.kiem-cheo-nhiem-vu.md'
    [IO.File]::WriteAllText($tepNv, $nv, $utf8)
    & $GoiAI $tepNv | Out-Null
    $tepKq = Join-Path (Get-Location) '.ket-qua-kiem-cheo.txt'
    if (Test-Path $tepKq) {
      $kq = @([IO.File]::ReadAllLines($tepKq, $utf8))
      if ($kq.Count -ge 1 -and $kq[0].Trim() -eq 'DAT') { $ketQua = 'DAT'; $lyDo = if ($kq.Count -ge 2) { $kq[1].Trim() } else { '' } }
      elseif ($kq.Count -ge 1 -and $kq[0].Trim() -eq 'KHONG-DAT') { $ketQua = 'KHONG-DAT'; $lyDo = if ($kq.Count -ge 2) { $kq[1].Trim() } else { 'không ghi lý do' } }
    }
    Remove-Item $tepNv, $tepKq -ErrorAction SilentlyContinue
    git checkout -q -f -- . 2>&1 | Out-Null; git clean -q -fd 2>&1 | Out-Null   # bỏ mọi thứ AI lỡ sửa
    if (-not $ketQua) {
      Ghi "Kiem cheo ${ma}: AI khong cho ket qua, de Claude kiem."
      git checkout -q -f main 2>&1 | Out-Null; git reset -q --hard origin/main
      return $true   # đã tốn thời gian chạy kiểm thử, không làm việc mới trong lượt này
    }
  }
  $lyDo = ($lyDo -replace '\|', '/').Trim()
  $luc = Get-Date -Format 'dd/MM HH:mm'

  # 6. Ghi kết quả lên main.
  git fetch -q origin 2>&1 | Out-Null
  if ($ketQua -eq 'DAT') {
    git checkout -q -f -B main origin/main 2>&1 | Out-Null
    git merge -q --squash kiem-cheo 2>&1 | Add-Content $chiTiet
    if ($LASTEXITCODE -ne 0) {
      git reset -q --hard origin/main; Ghi "Kiem cheo ${ma}: gop loi, de Claude kiem."; return $true
    }
    foreach ($bc in @('AGY-BAO-CAO.md', 'GROK-BAO-CAO.md')) { if (Test-Path $bc) { git rm -q -f $bc 2>&1 | Out-Null } }
    SuaDong $ma { param($c) $c[4] = ' XONG '; $c[6] = $c[6].TrimEnd() + " Kiểm chéo $luc`: $Ban làm, $Toi kiểm — typecheck và toàn bộ kiểm thử đạt; $lyDo " }
    $tenViec = (($chon.Dong -split '\|')[2] -replace '\(Làn [A-Z]\)\s*', '' -replace '`', '').Trim()
    if ($tenViec.Length -gt 90) { $tenViec = $tenViec.Substring(0, 87) + '…' }
    git add -A
    $ok = DayMain "Việc $ma ($Ban làm, $Toi kiểm chéo): $tenViec"
    if ($ok) { git push -q origin --delete $nhanh 2>&1 | Add-Content $chiTiet; Ghi "Kiem cheo ${ma}: DAT, da gop vao main." }
    else { Ghi "Kiem cheo ${ma}: DAT nhung day main loi (xem chi tiet)." }
  } else {
    git checkout -q -f -B main origin/main 2>&1 | Out-Null
    $n = 1 + (DemKhongDat $chon.Dong)
    SuaDong $ma { param($c) $c[6] = $c[6].TrimEnd() + " $NhanLoiBan lần $n không đạt: $lyDo (kiểm chéo bởi $Toi, $luc). " }
    $ok = DayMain "Kiểm chéo: việc $ma chưa đạt lần $n — $Toi ghi lý do"
    if ($ok) { git push -q origin --delete $nhanh 2>&1 | Add-Content $chiTiet; Ghi "Kiem cheo ${ma}: KHONG DAT ($lyDo)." }
    else { Ghi "Kiem cheo ${ma}: KHONG DAT nhung day main loi." }
  }
  git checkout -q -f main 2>&1 | Out-Null; git reset -q --hard origin/main 2>&1 | Out-Null
  git branch -q -D kiem-cheo 2>&1 | Out-Null
  return $true
}

# DEMO-2 (anh Cao Thắng duyệt 24/12/2026): nạp lại dữ liệu giả lập gốc cho bản chạy thử trước buổi trình chiếu.
# cap-nhat.ps1 nạp tệp này (dot-source) rồi gọi NapLaiDuLieu ở lượt 15 phút không có bản mới. Chỉ chạy khi tệp nap-lai-yeu-cau.txt cạnh đây có
# một mã yêu cầu chưa làm (đưa mã lên nhánh main là ra lệnh); mã đã làm xong thì ghi ở $Cfg\nap-lai.da-xong và không làm lại.
# Cách làm: tạo cơ sở dữ liệu xaylap368_moi bên cạnh, nạp sạch từng lượt (web vẫn chạy dữ liệu cũ), đủ rồi mới dừng web khoảng một phút để chép
# phiếu góp ý, tài khoản, cấu hình sang và đổi tên. Cơ sở dữ liệu cũ KHÔNG bị xóa: cất tên xaylap368_truoc_<giờ>. Web không lên thì tự quay về.
# Bỏ một yêu cầu đang làm dở: xóa mã trong nap-lai-yeu-cau.txt.
$nlLog = "$Cfg\log\nap-lai.txt"; $nlXong = "$Cfg\nap-lai.da-xong"; $nlDang = "$Cfg\nap-lai.dang-lam"; $nlCon = "$Cfg\nap-lai-con-lai.txt"; $nlLoi = "$Cfg\nap-lai.so-loi"; $nlSan = "$Cfg\nap-lai.da-nap-du"
function GhiNL($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $nlLog -Encoding UTF8 }
function MaYeuCau {
  $tep = "$PSScriptRoot\nap-lai-yeu-cau.txt"
  if (-not (Test-Path $tep)) { return '' }
  $dong = @(Get-Content $tep | ForEach-Object { "$_".Trim() } | Where-Object { $_ -match '^[0-9A-Za-z-]+$' })
  if ($dong.Count) { return $dong[0] }
  return ''
}
# Chạy một lệnh node ở app\server, ghi kết quả ra nhật ký; trả $true khi mã thoát là 0. Không để kết quả lệnh lẫn vào giá trị trả về.
function ChayNode($thamSo) {
  try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
  Push-Location "$Dir\app\server"
  try { & $node @thamSo 2>&1 | ForEach-Object { "$_" } | Add-Content $nlLog -Encoding UTF8; $ma = $LASTEXITCODE } finally { Pop-Location }
  return ($ma -eq 0)
}
function HongNL($m) {
  $n = [int]"0$(Get-Content $nlLoi -ErrorAction SilentlyContinue)" + 1
  Set-Content $nlLoi $n
  GhiNL "$m (lan hong thu $n)."
  if ($n -ge 3) { Set-Content $nlXong $script:nlMa; Remove-Item $nlDang, $nlCon, $nlLoi, $nlSan -ErrorAction SilentlyContinue; GhiNL 'Hong 3 lan: dung lai, ban chay thu giu nguyen du lieu cu. Muon lam lai thi doi ma yeu cau.' }
}

function NapLaiDuLieu($S) {
  $script:nlMa = MaYeuCau
  if (-not $script:nlMa -or "$(Get-Content $nlXong -ErrorAction SilentlyContinue)".Trim() -eq $script:nlMa) { return }
  if (-not (Test-Path "$Dir\app\server\dist\seed\reset-cli.js")) { return }
  $khoa = "$Cfg\kiem-thu-chung.lock"
  if ((Test-Path $khoa) -and (((Get-Date) - (Get-Item $khoa).LastWriteTime).TotalMinutes -lt 90)) { GhiNL 'May dang chay viec khac, de luot sau.'; return }
  Set-Content -Path $khoa -Value "Nap lai du lieu goc $(Get-Date -Format s)"
  try {
    MoiTruong $S
    $env:NODE_ENV = 'production'
    $cu = $env:DATABASE_URL; $moi = "${cu}_moi"
    if ("$(Get-Content $nlDang -ErrorAction SilentlyContinue)".Trim() -ne $script:nlMa) {
      GhiNL "Yeu cau $($script:nlMa): tao co so du lieu moi ben canh."
      if (-not (ChayNode @('dist/seed/reset-cli.js', 'tao'))) { HongNL 'Khong tao duoc co so du lieu moi'; return }
      Remove-Item $nlLoi, $nlSan, $nlCon -ErrorAction SilentlyContinue
      Set-Content $nlDang $script:nlMa
    }

    # Bản chạy thử có thể vừa lên bản mới giữa hai lượt nên lượt nào cũng cập nhật bảng dữ liệu.
    $env:DATABASE_URL = $moi
    Push-Location "$Dir\app\server"; & $npm run db:deploy 2>&1 | ForEach-Object { "$_" } | Add-Content $nlLog -Encoding UTF8; $ok = $LASTEXITCODE -eq 0; Pop-Location
    if (-not $ok) { HongNL 'Cap nhat bang du lieu cho ban moi loi'; return }
    # Dấu $nlSan chỉ ghi khi MỌI phần đã nạp xong. Không suy từ $nlCon: lệnh nạp xóa tệp đó khi xong bộ công ty, trong khi phía sau còn nhân sự,
    # an toàn, camera… Đã có dấu thì không nạp lại, vì lần đổi dở có thể đã chép mật khẩu của bản cũ sang nên lệnh nạp không đăng nhập được nữa.
    if ("$(Get-Content $nlSan -ErrorAction SilentlyContinue)".Trim() -ne $script:nlMa) {
      GhiNL 'Nap du lieu goc (toi da khoang 10 phut moi luot).'
      $env:SEED_CONG_TY_GIAY = '600'; $env:SEED_TRANG_THAI_FILE = $nlCon
      if (-not (ChayNode @('dist/seed/cli.js'))) { HongNL 'Nap du lieu goc loi'; return }
      if (Test-Path $nlCon) { GhiNL "Con lai: $(Get-Content $nlCon -ErrorAction SilentlyContinue)"; return }
      # Công trình thật của 368 và mẫu BIM, ảnh 360: nạp lại như lúc đầu. Tệp số liệu thật chỉ nằm ở máy này.
      $tepCt = "$Cfg\log\nhap-cong-trinh.json"
      if (Test-Path $tepCt) { $env:NHAP_CONG_TRINH_FILE = $tepCt; if (-not (ChayNode @('dist/seed/import-projects-cli.js'))) { HongNL 'Nhap cong trinh loi'; return } }
      if (-not (ChayNode @('dist/seed/sample-bim360-cli.js'))) { HongNL 'Nap mau BIM, anh 360 loi'; return }
      Set-Content $nlSan $script:nlMa
      GhiNL 'Da nap du bo du lieu goc.'
    }

    # Đổi: dừng máy chủ để không ai ghi thêm vào bản cũ, chép phần phải giữ, đổi tên, chạy lại.
    $env:DATABASE_URL = $cu
    $t = Get-Date
    # Tệp ghi tên bản cất của RIÊNG lần đổi này (tên tệp mới mỗi lần): không bao giờ đọc nhầm tên bản cất của lần trước.
    $nlCat = "$Cfg\nap-lai.ban-cat-$([guid]::NewGuid().ToString('N')).txt"
    DungTienTrinh -GiuDuongHam; BatTrangCho
    $daDoi = ChayNode @('dist/seed/reset-cli.js', 'doi', $nlCat)
    # Lệnh báo hỏng sau khi đã đổi tên (hiếm): đưa đúng bản cũ về chỗ. Chưa đổi thì lệnh này không làm gì.
    if (-not $daDoi -and (Test-Path $nlCat)) { ChayNode @('dist/seed/reset-cli.js', 'tra-lai', $nlCat) | Out-Null }
    ChayLai
    for ($i = 0; $i -lt 50 -and -not (DangChay); $i++) { Start-Sleep 3 }
    if (-not $daDoi) { HongNL 'Doi du lieu loi, web chay lai voi du lieu cu'; return }
    if (-not (DangChay)) {
      GhiNL 'Web khong len voi du lieu moi, quay ve du lieu cu.'
      DungTienTrinh -GiuDuongHam; BatTrangCho
      $daVe = $false
      for ($i = 0; $i -lt 3 -and -not $daVe; $i++) { if ($i) { Start-Sleep 5 }; $daVe = ChayNode @('dist/seed/reset-cli.js', 'tra-lai', $nlCat) }
      ChayLai
      # Dù quay về được hay không cũng không tự làm lại yêu cầu này: phải có người xem vì sao dữ liệu mới không chạy.
      if ($daVe) { GhiNL 'Da quay ve du lieu cu.' } else { GhiNL 'CAN XEM TAY: khong quay ve duoc du lieu cu (ban cat xaylap368_truoc_... van con trong PostgreSQL).'; Ghi 'CAN XEM TAY: nap lai du lieu goc loi va khong tu quay ve duoc, xem log nap-lai.txt.' }
      Set-Content $nlXong $script:nlMa; Remove-Item $nlDang, $nlSan, $nlLoi -ErrorAction SilentlyContinue
      return
    }
    Set-Content $nlXong $script:nlMa; Remove-Item $nlDang, $nlLoi, $nlSan -ErrorAction SilentlyContinue
    GhiNL "Xong yeu cau $($script:nlMa). Web dung $([int]((Get-Date) - $t).TotalSeconds) giay. Du lieu cu con cat trong PostgreSQL (xaylap368_truoc_...)."
    Ghi "Da nap lai du lieu goc theo yeu cau $($script:nlMa)."
  } catch { HongNL "Loi: $_"; if (-not (DangChay)) { ChayLai } } finally {
    if ($nlCat) { Remove-Item $nlCat -ErrorAction SilentlyContinue }
    $env:SEED_CONG_TY_GIAY = $null; $env:SEED_TRANG_THAI_FILE = $null; $env:NHAP_CONG_TRINH_FILE = $null; $env:DATABASE_URL = $null
    if ((Get-Content $khoa -ErrorAction SilentlyContinue) -like 'Nap lai du lieu goc*') { Remove-Item $khoa -ErrorAction SilentlyContinue }
  }
}

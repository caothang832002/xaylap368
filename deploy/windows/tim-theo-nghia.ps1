# M28-13c: giữ tiến trình mô hình "tìm theo nghĩa" chạy trên máy Windows của chủ dự án — máy này là MÁY CHỦ 368 cho việc M28-13c theo quyết
# định của chủ dự án ngày 20/12/2026 ("Cài trên máy tôi như lần trước. Xem máy tôi là máy chủ"). Cài thử từ 07/12/2026.
# cap-nhat.ps1 gọi tệp này mỗi 15 phút: chép bản may-nhung.py mới nhất; chưa cài thì mở cai-dat.ps1 ở cửa sổ ẩn (chạy riêng, không chặn
# việc cập nhật demo); đã cài bản cũ (thiếu bước card đồ họa) thì mở cai-dat.ps1 -NangCap ở cửa sổ ẩn; đã cài thì bảo đảm tiến trình đang
# trả lời ở http://127.0.0.1:8765 (chỉ máy này gọi được). Cuối cùng tự kiểm định kỳ (mỗi 6 giờ, mỗi giờ khi còn việc lập chỉ mục, và
# ngay khi đổi bản demo hoặc bản cài) → D:\xaylap368-demo-cau-hinh\log\tim-theo-nghia-kiem-tra.json (không có mật khẩu, tên tệp).
# Tắt hẳn: tạo tệp D:\xaylap368-tim-theo-nghia\TAT (tiến trình bị dừng, không bật lại).
# Chỉ cú pháp Windows PowerShell 5.1. Lỗi ở đây không làm hỏng cap-nhat.ps1 (gọi trong try/catch ở tiến trình riêng).
$ErrorActionPreference = 'Continue'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $Base = 'D:\xaylap368-tim-theo-nghia'; $Dir = 'D:\xaylap368-demo'; $log = "$Cfg\log\tim-theo-nghia.txt"
$Src = Join-Path $PSScriptRoot 'tim-theo-nghia'
$CanBanCai = '2'   # khớp $CaiDatBan trong cai-dat.ps1
$node = 'C:\Program Files\nodejs\node.exe'
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }
function TienTrinh { Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*may-nhung.py*' -and $_.CommandLine -notlike '*--do-thoi-gian*' -and $_.CommandLine -notlike '*--kiem-thiet-bi*' } }
function DangTraLoi { try { (Invoke-WebRequest 'http://127.0.0.1:8765/suc-khoe' -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { $false } }
function DangCai { $k = "$Base\cai-dat.lock"; (Test-Path $k) -and (((Get-Date) - (Get-Item $k).LastWriteTime).TotalMinutes -lt 120) }

function GiuTienTrinh {
  # Bản chương trình mới thì chép đè và khởi động lại tiến trình.
  $moi = Get-FileHash "$Src\may-nhung.py" -ErrorAction SilentlyContinue
  $cu = Get-FileHash "$Base\may-nhung.py" -ErrorAction SilentlyContinue
  $doiBan = $moi -and (-not $cu -or $moi.Hash -ne $cu.Hash)
  if ($doiBan) { Copy-Item "$Src\may-nhung.py" "$Base\may-nhung.py" -Force }

  if (-not (Test-Path "$Base\.da-cai")) {
    if (DangCai) { return }
    Ghi 'Chua cai: mo cai-dat.ps1 o cua so an.'
    Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$Src\cai-dat.ps1`""
    return
  }
  if (DangCai) { return }   # đang cài hoặc nâng cấp (đổi torch): không bật tiến trình chen vào
  $banCai = "$(Get-Content "$Base\.phien-ban-cai" -ErrorAction SilentlyContinue)".Trim()
  if ($banCai -ne $CanBanCai) {
    Ghi "Ban cai '$banCai' cu hon $CanBanCai (buoc card do hoa): mo cai-dat.ps1 -NangCap o cua so an."
    Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$Src\cai-dat.ps1`"",'-NangCap'
    return
  }

  if ($doiBan) { TienTrinh | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Ghi 'Co ban may-nhung.py moi, khoi dong lai.'; Start-Sleep 3 }
  if (DangTraLoi) { return }
  if (TienTrinh) { return }  # đang nạp mô hình (20 giây tới vài phút khi máy bận), lượt sau kiểm lại
  $env:HF_HOME = "$Base\mo-hinh"; $env:HF_HUB_OFFLINE = '1'; $env:NHAT_KY_MO_HINH = "$Cfg\log\tim-theo-nghia-tien-trinh.txt"
  Start-Process "$Base\venv\Scripts\pythonw.exe" -ArgumentList "`"$Base\may-nhung.py`"" -WorkingDirectory $Base -WindowStyle Hidden
  Ghi 'Da khoi dong tien trinh mo hinh (127.0.0.1:8765).'
}

# Tự kiểm (đọc là chính): node check-cli.js của bản demo đang chạy. --sua-cau-hinh-demo chỉ bật đúng cấu hình khi tiến trình đã trả lời
# (máy chạy thử, CHO_PHEP_NAP_GIA_LAP=co). Lệnh tự dừng sau 3 phút. Mật khẩu CSDL chỉ nằm trong biến môi trường, không ghi ra tệp.
function KiemTra {
  $out = "$Cfg\log\tim-theo-nghia-kiem-tra.json"; $moc = "$Base\kiem-tra.moc"
  $cli = "$Dir\app\server\dist\doc-store\semantic\check-cli.js"
  if (-not (Test-Path $cli) -or -not (Test-Path $node)) { return }
  $ban = "$(Get-Content "$Cfg\phien-ban.txt" -ErrorAction SilentlyContinue)".Trim() + '|' + "$(Get-Content "$Base\.phien-ban-cai" -ErrorAction SilentlyContinue)".Trim()
  $hanGio = 6
  if (Test-Path $out) {
    try { $truoc = Get-Content $out -Raw | ConvertFrom-Json; if ($truoc.viec -and (($truoc.viec.cho -gt 0) -or ($truoc.viec.dangChay -gt 0))) { $hanGio = 1 } } catch {}
  }
  $can = $true
  if ((Test-Path $out) -and ("$(Get-Content $moc -ErrorAction SilentlyContinue)".Trim() -eq $ban) -and (((Get-Date) - (Get-Item $out).LastWriteTime).TotalHours -lt $hanGio)) { $can = $false }
  if (-not $can) { return }
  $S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json
  $env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/xaylap368"
  $env:CHO_PHEP_NAP_GIA_LAP = 'co'; $env:NODE_ENV = 'production'
  # node in UTF-8: đọc đúng chữ tiếng Việt trong kết quả (mặc định PowerShell 5.1 đọc theo bảng mã OEM).
  try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
  Push-Location "$Dir\app\server"
  try {
    $kq = & $node $cli --sua-cau-hinh-demo 2>$null | Select-Object -Last 1
  } finally {
    Pop-Location
    $env:DATABASE_URL = $null
  }
  if ("$kq".StartsWith('{')) {
    Set-Content $out "$kq" -Encoding UTF8
    Set-Content $moc $ban
    $tom = ''
    try { $j = "$kq" | ConvertFrom-Json; if ($j.loi) { $tom = " loi: $($j.loi)" } elseif ($j.suaCauHinh -and @($j.suaCauHinh).Count -gt 0) { $tom = " (da sua cau hinh: $(@($j.suaCauHinh) -join '; '))" } } catch {}
    Ghi "Tu kiem tim theo nghia: da ghi tim-theo-nghia-kiem-tra.json$tom"
  } else {
    Ghi 'Tu kiem tim theo nghia: lenh khong tra ket qua.'
  }
}

New-Item -ItemType Directory -Force $Base | Out-Null
if (Test-Path "$Base\TAT") { TienTrinh | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; return }
try { GiuTienTrinh } catch { Ghi "Giu tien trinh loi: $_" }
try { KiemTra } catch { Ghi "Tu kiem loi: $_" }

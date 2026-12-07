# M28-13c: giữ tiến trình mô hình "tìm theo nghĩa" chạy trên máy Windows của chủ dự án (bản cài thử 07/12/2026).
# cap-nhat.ps1 gọi tệp này mỗi 15 phút: chép bản may-nhung.py mới nhất; chưa cài thì mở cai-dat.ps1 ở cửa sổ ẩn (chạy riêng, không chặn
# việc cập nhật demo); đã cài thì bảo đảm tiến trình đang trả lời ở http://127.0.0.1:8765 (chỉ máy này gọi được).
# Tắt hẳn: tạo tệp D:\xaylap368-tim-theo-nghia\TAT (tiến trình bị dừng, không bật lại).
$ErrorActionPreference = 'Continue'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $Base = 'D:\xaylap368-tim-theo-nghia'; $log = "$Cfg\log\tim-theo-nghia.txt"
$Src = Join-Path $PSScriptRoot 'tim-theo-nghia'
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }
function TienTrinh { Get-CimInstance Win32_Process -Filter "Name='python.exe' OR Name='pythonw.exe'" | Where-Object { $_.CommandLine -like '*may-nhung.py*' -and $_.CommandLine -notlike '*--do-thoi-gian*' } }
function DangTraLoi { try { (Invoke-WebRequest 'http://127.0.0.1:8765/suc-khoe' -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { $false } }

New-Item -ItemType Directory -Force $Base | Out-Null
if (Test-Path "$Base\TAT") { TienTrinh | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; return }

# Bản chương trình mới thì chép đè và khởi động lại tiến trình.
$moi = Get-FileHash "$Src\may-nhung.py" -ErrorAction SilentlyContinue
$cu = Get-FileHash "$Base\may-nhung.py" -ErrorAction SilentlyContinue
$doiBan = $moi -and (-not $cu -or $moi.Hash -ne $cu.Hash)
if ($doiBan) { Copy-Item "$Src\may-nhung.py" "$Base\may-nhung.py" -Force }

if (-not (Test-Path "$Base\.da-cai")) {
  $khoa = "$Base\cai-dat.lock"
  if ((Test-Path $khoa) -and (((Get-Date) - (Get-Item $khoa).LastWriteTime).TotalMinutes -lt 120)) { return }
  Ghi 'Chua cai: mo cai-dat.ps1 o cua so an.'
  Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$Src\cai-dat.ps1`""
  return
}

if ($doiBan) { TienTrinh | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Ghi 'Co ban may-nhung.py moi, khoi dong lai.'; Start-Sleep 3 }
if (DangTraLoi) { return }
if (TienTrinh) { return }  # đang nạp mô hình (mất khoảng 1 phút), lượt sau kiểm lại
$env:HF_HOME = "$Base\mo-hinh"; $env:HF_HUB_OFFLINE = '1'; $env:NHAT_KY_MO_HINH = "$Cfg\log\tim-theo-nghia-tien-trinh.txt"
Start-Process "$Base\venv\Scripts\pythonw.exe" -ArgumentList "`"$Base\may-nhung.py`"" -WorkingDirectory $Base -WindowStyle Hidden
Ghi 'Da khoi dong tien trinh mo hinh (127.0.0.1:8765).'

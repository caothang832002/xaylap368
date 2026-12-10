# Nạp tệp mẫu BIM và ảnh 360 (giả lập, data\gia-lap\mau-bim-360) vào dự án giả lập GL-CAU-01 của bản demo, một lần
# (chủ dự án yêu cầu 10/12/2026 để xem thử chức năng). cap-nhat.ps1 gọi mỗi 15 phút; đã nạp xong thì bỏ qua.
# Chạy lại không tạo trùng. Đổi $Ban khi thay bộ tệp mẫu để máy nạp lại.
$ErrorActionPreference = 'Continue'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $Dir = 'D:\xaylap368-demo'; $log = "$Cfg\log\nap-mau-bim-360.txt"
$mark = "$Cfg\nap-mau-bim-360.da-nap"; $Ban = 'v1'
$cli = "$Dir\app\server\dist\seed\sample-bim360-cli.js"
$node = 'C:\Program Files\nodejs\node.exe'
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }

if (-not (Test-Path $cli)) { return }
if ((Get-Content $mark -ErrorAction SilentlyContinue) -eq $Ban) { return }

$S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json
$env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/xaylap368"
$env:AUTH_SECRET = $S.auth; $env:CHO_PHEP_NAP_GIA_LAP = 'co'; $env:SEED_PASSWORD = $S.seed; $env:UPLOAD_DIR = "$Cfg\uploads"
$env:NODE_ENV = 'production'
Ghi 'Bat dau nap mau BIM va anh 360.'
Set-Location "$Dir\app\server"
$out = & $node $cli 2>&1
$code = $LASTEXITCODE
$out | ForEach-Object { Ghi "$_" }
if ($code -eq 0) { Set-Content $mark $Ban; Ghi 'Nap xong.' } else { Ghi "Nap loi (ma $code), lan sau thu lai." }

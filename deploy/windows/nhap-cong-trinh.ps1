# Nhập công trình thật của 368 vào bản demo từ tệp nằm ngoài kho (07/12/2026, chủ dự án yêu cầu; 368 đã đồng ý dùng số liệu trong phần
# mềm thử). cap-nhat.ps1 gọi mỗi 15 phút: khi có tệp D:\xaylap368-demo-cau-hinh\log\nhap-cong-trinh.json mới (khác lần đã nhập) và bản
# demo đã có lệnh nhập thì chạy app\server\dist\seed\import-projects-cli.js. Chạy lại không tạo trùng (công trình đã có thì bỏ qua).
# Số liệu thật chỉ nằm ở máy này, không bao giờ đưa vào kho mã.
$ErrorActionPreference = 'Continue'
$Cfg = 'D:\xaylap368-demo-cau-hinh'; $Dir = 'D:\xaylap368-demo'; $log = "$Cfg\log\nhap-cong-trinh.txt"
$file = "$Cfg\log\nhap-cong-trinh.json"; $mark = "$Cfg\nhap-cong-trinh.da-nhap"
$cli = "$Dir\app\server\dist\seed\import-projects-cli.js"
$node = 'C:\Program Files\nodejs\node.exe'
function Ghi($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content $log -Encoding UTF8 }

if (-not (Test-Path $file) -or -not (Test-Path $cli)) { return }
$hash = (Get-FileHash $file).Hash
if ((Get-Content $mark -ErrorAction SilentlyContinue) -eq $hash) { return }

$S = Get-Content "$Cfg\bi-mat.json" -Raw | ConvertFrom-Json
$env:DATABASE_URL = "postgresql://postgres:$($S.pg)@localhost:5432/xaylap368"
$env:AUTH_SECRET = $S.auth; $env:CHO_PHEP_NAP_GIA_LAP = 'co'; $env:SEED_PASSWORD = $S.seed; $env:UPLOAD_DIR = "$Cfg\uploads"
$env:NODE_ENV = 'production'; $env:NHAP_CONG_TRINH_FILE = $file
Ghi 'Bat dau nhap cong trinh.'
Set-Location "$Dir\app\server"
$out = & $node $cli 2>&1
$code = $LASTEXITCODE
$out | ForEach-Object { Ghi "$_" }
if ($code -eq 0) { Set-Content $mark $hash; Ghi 'Nhap xong.' } else { Ghi "Nhap loi (ma $code), lan sau thu lai." }
